import { projectRunStartEnvironmentSelectorV1, type RunStartEnvironmentV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { SecretReferenceOverlayV1Schema } from '@happier-dev/protocol/profiles/secretReferenceOverlayV1';
import type { Metadata } from '@happier-dev/session-core/state';
import { resolveExecutorActionsSettingsV1 } from '@/sync/domains/settings/actionsSettings';
import { isReviewArtifactHeaderV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { settingsParse } from '@/sync/domains/settings/settings';
import type { RequestOriginDeclaration } from '@happier-dev/protocol/telemetryRequestOrigin';
import { uiRequestOrigin } from '@/sync/http/requestOrigin';
import { dispatchDemoRpc } from '@/sync/runtime/demoDispatchSlots';
import { callSocketRpc, type AccountEncryptionIdentity } from '@happier-dev/sync-client';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { createEphemeralServerSocketClient } from '@/sync/runtime/orchestration/serverScopedRpc/createEphemeralServerSocketClient';
import { createScopedSocketConnectParams } from '@/sync/runtime/orchestration/serverScopedRpc/createScopedSocketConnectParams';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, ACTION_INVOKE_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_OPEN_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, SESSION_STOP_ACTION_ID_V1, WORKFLOW_DEFINITION_LIST_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { CONNECTED_SERVICES_QUOTA_RESET_ACTION_ID_V1 } from '@happier-dev/protocol/connect/configurationActionIdsV1';
import { isActionAccountScopeChangedError, isActionEffectResult } from '@/sync/domains/scope/actionAccountScopeError';
import { isMachineTerminalStreamActionIdV1 } from '@happier-dev/protocol/actions/specs/machineTerminalActionIdsV1';
import { readRequesterProviderMachineActionRoleV1 } from '@happier-dev/protocol/providers/providerActionsV1';
import { projectApiTokenSessionSpawnAdmissionV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { SessionSpawnNewMachineActionInputV2Schema, admitSessionSpawnNewTargetedAuthoringInputV2, projectPresentSessionSpawnFirstInputCreationTagV1, type SessionSpawnNewActionAuthoringInputV2, type SessionSpawnNewHomeActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionSpawnNewResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { projectRestrictedSpawnPublicationFailureV1, publishRestrictedSpawnSessionV1,
    projectSessionSentSecretsV1, readRestrictedSpawnConnectedServiceSelectionV1, readRestrictedSpawnSavedSecretSelectionV1, readRestrictedSpawnTeamSelectionV1,
    type RestrictedSpawnSelectedGrantV1, verifyRestrictedSpawnSessionRecipientV1,
    loadInstallationKeysV1, loadInstallationRecipientV1, readAuthorizationRecipientV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { createSessionOwnerMetadataV1, sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import type { SessionSentSecretsV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { buildScopedSessionBirthMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { sealOwnResourceDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { computeMachineInstallationKeyFingerprintV1 } from '@happier-dev/protocol/machines/identity/installationKeySchemas';
import { createResourceDataKey } from '@/sync/encryption/resourceDataKey';
import { createSessionDataKeyCipher } from '@/sync/encryption/sessionDataKeyCipher';
import { teamCredentialRefusalCodeV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { isDelegatedPresetStartV1, readRestrictedRequesterAccountRefusalV1, refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { getActionSpec, isActionAboutSessionV1, bringsPersonSignInToFullMachineV1, projectExternalActionMachineRuntimeDemandV1, projectSessionSpawnNewApiRequest } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { bindHomeDomainHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import { SHARED_HOSTED_CREDENTIAL_LIST_ACTION_V1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionIdsV1';
import { SharedHostedCredentialListOutputV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { resolveBundledAgentIdFromContributionIdentity, resolveHomeCloudBundledAgentId } from '@happier-dev/agents/runtime/identity/routing';
import { readCloudCredential } from '@/agents/registry/agentCloudDeclarationPresentation';
import { BUNDLED_CANONICAL_AGENT_DECLARATIONS } from '@/agents/registry/generatedBundledPluginEntries';
import { resolveAgentUiBehavior } from '@/agents/registry/registryUiBehavior';
import { createHomeDomainActionExecutorForScope } from '@/sync/api/home/homeDomainActions';
import { DeploymentEnvironmentListInputV1Schema, DeploymentEnvironmentListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readSavedHealthWatcherKeyPinV1, readTelemetryCollectorKeyPinsV1, type TelemetryCollectorKeyPinPortsV1 } from '@happier-dev/deployments/telemetry';
import { EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1, ExternalActionAccountAuthenticationV1Schema, ExternalActionHttpErrorSchema, ExternalActionMachineBootstrapV1Schema,
    ExternalActionRequestEnvelopeV1Schema, parseExternalActionResponseEnvelopeV1, readExternalActionResponseExecutionV1, projectExternalActionHttpFailureV1, ExternalActionExecutionAuthorizationV1Schema,
    ExternalActionExecutionAuthorizationRequestV1Schema, bindExternalActionExecutionAuthorizationHttpPathV1, startsEncryptedForeignRunV1,
    isExternalActionSubmittedUnknownHttpResponse, projectExternalActionManagedAdmissionV1, projectExternalActionWorkflowPreparationTargetV1,
    type ExternalActionExecutionAuthorizationRequestV1, type ExternalActionExecutionAuthorizationV1,
    type ExternalActionRequestEnvelopeV2, type ExternalActionWorkflowPreparationV1, type ReviewedActionChildHttpProofV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { isExternalActionAuthorizationBoundToEnvelope, encodeReviewedActionChildHttpProofV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { isDeploymentReadOnlyCarrierAdmissionV1, isRestrictedDeploymentCarrierCodecV1, readRestrictedDeploymentDatabaseWriteRefusalV1, sealExternalActionOwnInstallationInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { ReviewRunKeyV1Schema, attachSavedProviderDescribeV1, readManagedFiniteWakeControllerOwnerAccountIdV1, sealExternalActionRequesterAccountContextV1, sealManagedControllerActionCodecV1, isManagedControllerCodecActionV1, isTelemetryCollectorKeyPinRequiredV1, readExecutorKeyPinFromMachineContentV1, readTelemetryEnvironmentContentV1, ExternalActionRequesterInvocationV1Schema, projectExternalActionRequesterInvocationV1, savedProviderDescribeTargetV1,
    type InstallationKeyPinV1, type ExternalActionRequesterInvocationV1, type InstallationRecipientV1, type RequestedSecretAnswerV1, type RestrictedSessionBirthV1, type TelemetryCollectorKeyPinV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { computePluginUiSelectedActionInputDigestV1 } from '@happier-dev/protocol/plugins/ui/selectedActionInput';
import { projectPrivateMountedDatabaseReadInputV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { openExternalActionResponseV2, prepareRecipientSealedExternalActionTransportV2, projectExternalActionAccountMaterialV2, sealExternalActionRequestV2, splitExternalActionInvocationContentV1, type ExternalActionEncryptionBindingV2,
    type ExternalActionEncryptionMaterialV2, type ExternalActionInvocationMaterialV2, type ExternalActionRetainedWorkflowRootV1 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { readWorkflowFullReplayRequestV1, WorkflowDefinitionListRequestV1Schema, WorkflowRunStartRequestV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { readWorkflowRunNamedSessionIdsV1, readWorkflowRunSavedSourcesV1 } from '@happier-dev/protocol/workflows/workflowRunSourcesV1';
import { ReviewReviewerChangeV1Schema } from '@happier-dev/protocol/reviews/reviewStart';
import { readRequestPluginWorkV1 } from '@happier-dev/protocol/plugins/data/requestPluginWorkV1';
import type { RequestPluginDataExchange } from '@/sync/api/plugins/data/requestPluginData';
import { readWorkflowRunLaunchSelectionsV1 } from '@happier-dev/protocol/workflows/workflowRunLaunchProfilesV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readWorkflowRunSignInNeedsV1, sealWorkflowStartEnvironmentsV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { readReviewRunRequestV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { deriveExecutionRunIdFromActionRequestId, startsSessionRunOnPersonsAccountV1 } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { openRunStartChoicesReceiptV1, sealRunStartChoicesReceiptV1,
    type RunStartChoiceV1 } from '@happier-dev/protocol/execution/runs/runStartChoicesReceiptV1';
import { projectWorkflowMaterializationLaunchFacts } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import type { ActionExecuteFailure, ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createActionExecuteFailureError, isActionOutcomeUnknownErrorCodeV1, parseActionExecuteFailure, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { withActionFailureDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions';
import type { ActionRequiredAuthority } from '@happier-dev/protocol/actions/metadata';
import { deriveApprovalRequestSourceIdFromIdentityV1 } from '@happier-dev/protocol/approvals/creation';
import { deriveAccountScopedArtifactIdV1 } from '@happier-dev/protocol/artifacts/idScope';
import { REVIEW_ARTIFACT_KIND_V1, resolveArtifactDataKeyPurposeV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { readAuthTokenProvenance } from '@happier-dev/protocol/auth/authToken';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { PROVIDER_MODEL_PROJECTION_ACTION_ID_V1 } from '@happier-dev/protocol/providers/providerActionIdsV1';
import { requesterProviderConnectionReaderV1 } from '@happier-dev/protocol/providers/providerActionOwnershipV1';
import { openSelectedProviderCredentialsV1, selectProviderConnectionForActionV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import { deriveWorkflowRunQuestionKeyV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { readProviderCatalogForAction } from '@/sync/engine/settings/providerCatalogEngine';
import { captureLazyActionAccountContext, withActionAccountRequestSignal, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { parseTokenPayload } from '@/utils/auth/parseToken';
import { isLegacyHomeAccountToken } from '@/auth/context/credentialAuthority';
import { waitForAccountEncryptionObservation } from '@happier-dev/sync-client';
import { listRestrictedStartProviderSessionGrantsV1, prepareRestrictedSessionStartV1, prepareRestrictedRunStartEnvironmentV1, prepareRestrictedStartLaunchProfileV1, selectStartSkills, type RestrictedStartLaunchProfileV1, type RestrictedSessionStartValuesV1, type PreparedRestrictedSessionStartV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { deriveScopedStartSessionIdV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { createUiStartPromptPorts } from '@/sync/ops/actions/readUiStartPrompts';
import { FIRST_PARTY_SKILLS_V1 } from '@happier-dev/protocol/prompts/library/skills/firstPartySkillsV1';
import { prepareRestrictedStartPromptsV1 } from '@happier-dev/protocol/sessions/creation/restrictedStartPromptsV1';
import { getAgentCore } from '@happier-dev/agents';
import { agentReceivesUserMcpServersV1 } from '@happier-dev/protocol/plugins/contributions/v2';
import { readMcpServerCatalogInContext } from '@/sync/api/account/apiMcpServerCatalog';
import { readAcpCatalogInContext } from '@/sync/api/account/apiAcpCatalog';
import { ProfileRowOperationError, readSelectedProfileCatalogProfileInContext } from '@/sync/api/account/apiProfileCatalog';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { randomUUID } from '@/platform/randomUUID';
import type { CarriedAskV1 } from '@happier-dev/protocol/approvals/carriedAskV1';
import { readsProjectRequestRowsV1 } from '@happier-dev/protocol/projects/projectRequestRowsV1';
import { applyRepositoryWorkflowCatalogConsentOnDevice, readProjectRequestRowsOnDevice, readStartProjectOnDevice, saveProjectRequestRowsOnDevice } from '@/sync/api/projects/projectRequestDevice';
import { readsWorkspaceSyncRequestRowsV1, type PreparedWorkspaceSyncRequestV1, type WorkspaceSyncRequestRowsV1 } from '@happier-dev/protocol/workspaces/workspaceSyncRequestRowsV1';
import { executeRequesterActionOperationV1, readRequesterOperationRequestV1 } from '@happier-dev/protocol/actions/operations/requesterReadV1';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { isMachineReportedOfflineV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import { MachinePublishedRowV1Schema, type MachinePublishedRowV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { readOwnMachineExecutorKeyPinV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { holdsReplacedAccountKeys } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { readAccountE2eeCustody } from '@/auth/storage/tokenStorage';
import { getCachedServerFeaturesSnapshot, getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import { getQualifiedConnectedAccountGroupV4 } from '@/sync/api/account/apiQualifiedConnectedAccountsV4';
import { createSavedSecretComputerInContext, readSavedSecretContentsInContext, readSavedSecretReferenceInContext, readSavedSecretValuesInContext, readSelectedSavedSecretRevisionsInContext } from '@/sync/api/account/apiSavedSecretCatalog';
import { projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot } from '@happier-dev/cli-common/connectedAccounts/sessionPurposeBindingProjection';
import { createUiTeamDirectMaterialClient } from '@/sync/ops/connectedAccounts/teamDirectMaterial';
import { createPickedAccountStartReads } from '@/sync/ops/connectedAccounts/pickedAccountStartReads';
import { MACHINE_ACTION_BOOTSTRAP_PROJECTION_V1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { MachineTargetV1Schema, type MachineAccessRefusalCodeV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { prepareUiManagedWorkflowPlacement } from '@/sync/api/machines/managedPresetAcquireOrigin';
import { readMachineInstallationPublicKey } from '@/sync/domains/machines/machineInstallationPublicKey';
import { resolveFreshMachineAdministrationExecutionTarget } from '@/sync/domains/machines/administration/useTargetSelection';
import { areServerAccountScopesEqual, readServerAccountScopeOwnerLifetime, type ServerAccountScope, type ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { captureServerCredentialAccountScopeLifetime } from '@/sync/domains/scope/serverCredentialAccountScope';
import { storage } from '@/sync/domains/state/storageStore';
import { readSessionListRowForServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { hasSessionMachineAccountEnrollment, readSessionMachineEncryptionRefusal } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { readsAccountContentOnMachineV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { prepareRequesterAccountCredentials, resolveAccountProofKeys } from '@/sync/ops/actions/requesterSessionSpawnPreparation';
import { readUiRequesterRoles } from '@/sync/ops/roles/roleSources';
import { tellRequesterMachineUseOnce } from '@/sync/ops/account/requesterMachineNotice';
import { PROJECT_FINITE_ACTION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/projectActionFamily';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { AccountScopedContentRootRequiredError, admitAccountWritePolicy, createAccountScopedCryptoMaterialSnapshotV1, type AdmittedAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { fetchAccountEncryptionIdentity, fetchAccountEncryptionMode } from '@/sync/api/account/apiAccountEncryptionMode';
import { resolveAccountScopedCryptoMaterialFromCredentials, resolveCurrentAccountScopedCryptoMaterialSnapshot } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { resolveScopedAccountEncryption } from '@/sync/encryption/scopedAccountEncryption';
import { HappyError } from '@/utils/errors/errors';
import { ServerFetchWriteTimeoutError, type ServerFetch } from '@/sync/http/client';
import { readServerUnreachableFetchCode, SERVER_UNREACHABLE_ERROR_CODE } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { projectNativeJsonValueForTransport, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isDeploymentDatabaseStatementWriteAdmissionV1, isDeploymentReadCarrierAdmissionV1, isExactDeploymentBuildLogCarrierAdmissionV1,
    isDeploymentEnvironmentMachineReadAdmissionV1, projectDeploymentReadAdmissionV1, readDeploymentReadAdmissionHomeIdV1,
    type DeploymentEnvironmentMachineReadAdmissionV1, type DeploymentReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { EXTERNAL_ACTION_EFFECT_ACTION_HEADER, EXTERNAL_ACTION_REVIEWED_CHILD_HEADER,
} from '@happier-dev/protocol/actions/externalActionApi';

type MachineCustody = Readonly<{
    sessionReceiverMachineId?: string;
    /** The Home's word on how this person starts Sessions here; `scoped` hands over no Account credentials. */
    sessionStart?: import('@happier-dev/protocol/machines/machineAccessV1').AccessibleMachineAccessV1['sessionStart'];
    accessClass?: MachinePublishedRowV1['accessClass'];
    accountMode: 'plain' | 'e2ee'; installationId: string; installationPublicKey?: Uint8Array;
    custodian: Readonly<{ accountId: string; displayName?: string | null }>;
}>;

type HostResourceFrameReceiver = (value: unknown) => void;

/** One persisted manual Start can read its prior birth using this exact request's Account. */
export type RecoverScopedSessionStart = (account: LazyActionAccountContext) => Promise<ActionExecuteResult | null>;
type ScopedSessionStartRecovery = Readonly<{ recoverScopedSessionStart?: RecoverScopedSessionStart }>;

/** Retained by one UI press, only if its issued response was lost. */
export type UiActionResponseRecovery = {
    resume?: (ports: Readonly<{
        account: LazyActionAccountContext;
        signal?: AbortSignal;
        readApproval: (artifactId: string, requestId: string) => Promise<ActionExecuteResult | null>;
        readOperation?: (machineId: string, requestId: string, result: ActionExecuteFailure) => Promise<ActionExecuteResult>;
        onDeploymentCandidateAuthorized?: (token: string) => void;
    }>) => Promise<ActionExecuteResult>;
};
/**
 * One start's sealed request, kept in memory by the press that sent it. The Home accepts a Retry only as the exact
 * request it admitted, and sealing again changes its bytes. Never stored or logged.
 */
export type UiActionSentRequest = {
    sent?: Readonly<{
        binding: ExternalActionEncryptionBindingV2; input: unknown; envelope: ExternalActionRequestEnvelopeV2;
        /** The one-request key it was sealed with for another Account's Machine; never this Account's own key. */
        requestKey?: ExternalActionInvocationMaterialV2;
    }>;
};
type DeploymentReviewTransport = Readonly<{
    responseRecovery?: UiActionResponseRecovery;
    deploymentReview?: ExternalActionExecutionAuthorizationRequestV1['deploymentReview'];
    onDeploymentCandidateAuthorized?: (token: string) => void;
}>;
const failure = (errorCode: string): ActionExecuteFailure => ({ ok: false, errorCode, error: errorCode });

/** Portable transport placement keeps the prepared Machine selection on the same Home as its target. */
export function projectSessionSpawnHome(input: SessionSpawnNewActionAuthoringInputV2,
    executionTarget: { serverId: string; machineId: string }) {
    const placement = input.sessionPlacement;
    if (placement?.kind !== 'machine') return { ...input, executionTarget };
    const source = placement.projectFilesSource;
    const projectFilesSource = source && 'target' in source && source.target.serverId !== executionTarget.serverId
        && areServerProfileIdentifiersEquivalent(source.target.serverId, executionTarget.serverId)
        ? { ...source, target: { ...source.target, serverId: executionTarget.serverId } } : source;
    return { ...input, executionTarget, sessionPlacement: { ...placement,
        target: { ...placement.target, serverId: executionTarget.serverId },
        ...(projectFilesSource ? { projectFilesSource } : {}) } };
}

export function readOriginalAccountActionAuthentication(token: string) {
    const claims = parseTokenPayload(token);
    const provenance = readAuthTokenProvenance(claims, { allowLegacyHome: false });
    const extras = typeof claims.extras === 'object' && claims.extras !== null && !Array.isArray(claims.extras)
        ? claims.extras as Readonly<Record<string, unknown>> : {};
    const authentication = ExternalActionAccountAuthenticationV1Schema.safeParse({ kind: 'account', tokenEpoch: claims.tokenEpoch ?? extras.tokenEpoch });
    return provenance?.provenance.kind === 'account' && provenance.provenance.authority === 'present_user' && authentication.success
        ? authentication.data : null;
}

export async function executeOriginalAccountRequesterOperation(params: Readonly<{
    account: LazyActionAccountContext;
    actionId: string;
    input: unknown;
    requestId: string;
    authority?: ActionRequiredAuthority;
    context?: ActionExecutorContext;
    signal?: AbortSignal;
}>): Promise<ActionExecuteResult | null> {
    const { account } = params;
    if (!account.serverIdentityId || account.credentialAuthorityKind !== 'account') return null;
    const operation = readRequesterOperationRequestV1(params.actionId, params.input);
    if (!operation) return null;
    const { serverId } = operation.input;
    if (serverId !== account.serverIdentityId && !areServerProfileIdentifiersEquivalent(account.serverId, serverId)) {
        return failure('server_scope_mismatch');
    }
    const authentication = readOriginalAccountActionAuthentication(account.credentials.token);
    if (!authentication) return null;
    const serverIdentityId = account.serverIdentityId;
    // The reader's persisted Account mode decides whether the executor key must be pinned; Home's root only echoes it.
    const { accountMode } = await account.resolveAccountEncryption(params.signal);
    const waitForTerminal = operation.actionId === ACTION_OPERATION_GET_ACTION_ID_V1 && operation.input.waitForTerminal === true;
    const read = (request: ServerFetch, signal?: AbortSignal) => executeRequesterActionOperationV1({
        ...operation, accountId: account.accountId, accountEncryptionMode: accountMode, serverIdentityId, tokenEpoch: authentication.tokenEpoch,
        requestId: params.requestId, context: params.context, randomBytes: getRandomBytes,
        request: async (path, body) => {
            const response = await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json',
                ...(params.authority === 'account_automation' ? { [AUTHORITY_CEILING_HEADER_V1]: 'account_automation' } : {}) },
                body: JSON.stringify(body), ...(signal ? { signal } : {}) }, { includeAuth: true, retry: 'none' });
            const value: unknown = await response.json().catch(error => {
                if (waitForTerminal && readServerUnreachableFetchCode(error)) throw error;
                return undefined;
            });
            signal?.throwIfAborted();
            account.assertCurrent();
            return { status: response.status, value };
        },
        readExecutorKeyPin: async machineId => readOpenedExecutorKeyPin(account, machineId),
    });
    // Resume the admitted operation with a fresh read authorization and codec.
    return waitForTerminal
        ? account.withReconnectableReadRequest(params.signal, read)
        : withActionAccountRequestSignal(account, params.signal, signal => read(account.request, signal));
}

/** The reader's opened Machine content for the installation sealer; a Machine it cannot open stays Home-vouched. */
export function readOpenedExecutorKeyPin(account: LazyActionAccountContext, machineId: string) {
    return readOpenedExecutorKeyPinForScope(account.accountLifetime.scope, machineId);
}

export function readOpenedExecutorKeyPinForScope(scope: ServerAccountScope | null, machineId: string) {
    if (!areServerAccountScopesEqual(storage.getState().profileScope, scope)) return undefined;
    const machine = storage.getState().machines[machineId];
    if (!machine?.metadata || machine.availability?.kind === 'locked' || !machine.storageMode) return undefined;
    return readExecutorKeyPinFromMachineContentV1({ machineId, contentMode: machine.storageMode,
        installationPublicKey: machine.metadata.installationPublicKey });
}

function readActiveContentRoot(account: LazyActionAccountContext): Uint8Array | undefined {
    return readAccountE2eeCustody(account.credentials) === 'active'
        ? resolveAccountScopedCryptoMaterialFromCredentials(account.credentials, true, true).contentRoot : undefined;
}

/**
 * The key of the person's own computer that may receive their sign-in, confirmed by the binding their Account content
 * root sealed: null when nothing confirms it, undefined when this device holds no root and can't tell.
 */
export function readConfirmedOwnExecutorKeyPin(account: LazyActionAccountContext, machine: MachinePublishedRowV1 | null) {
    const contentRoot = readActiveContentRoot(account);
    if (!contentRoot) return undefined;
    if (!account.serverIdentityId) throw createActionExecuteFailureError({ ok: false, errorCode: 'home_identity_unavailable',
        error: 'home_identity_unavailable', effectAttempted: false });
    return machine && readOwnMachineExecutorKeyPinV1({ homeId: account.serverIdentityId, accountId: account.accountId, contentRoot, machine });
}

/**
 * The pin for a sign-in to the person's own computer. Until the Account is enrolled, a computer paired before 0.3 can't
 * have the binding yet, so the key its content names still counts there. A computer without one that is offline has to
 * come back first, so the person reads that.
 */
async function readOwnSignInExecutorKeyPin(
    account: LazyActionAccountContext, machineId: string, signal?: AbortSignal, admittedMachine?: MachinePublishedRowV1,
) {
    if (readActiveContentRoot(account)) {
        const machine = admittedMachine?.id === machineId
            ? admittedMachine : (await readPublishedMachineAtHome(account, machineId, signal)) ?? null;
        const confirmed = readConfirmedOwnExecutorKeyPin(account, machine);
        const pin = confirmed || holdsReplacedAccountKeys(account.credentials)
            || (await account.resolveAccountEncryption(signal)).identity?.pqEnrollmentAvailable ? confirmed : readOpenedExecutorKeyPin(account, machineId);
        if (!pin && machine && isMachineReportedOfflineV1(machine)) throw createActionExecuteFailureError({ ok: false,
            errorCode: 'target_unavailable', error: 'target_unavailable', effectAttempted: false,
            details: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' } });
        return pin;
    }
    return readOpenedExecutorKeyPin(account, machineId);
}

/** Whether this device lists the Session as encrypted. An older one stays encrypted after its Account moved to Plain. */
function isEncryptedSessionHere(account: LazyActionAccountContext, sessionId: string | undefined): boolean {
    if (!sessionId) return false;
    const { sessions, sessionListRowsByServerId } = storage.getState();
    const opened = sessions[sessionId];
    const session = opened && areServerProfileIdentifiersEquivalent(opened.serverId, account.serverId)
        ? opened : readSessionListRowForServerId(sessionListRowsByServerId, account.serverId, sessionId);
    return session !== null && session.encryptionMode !== 'plain';
}

function projectActionMachine(source: (Pick<MachinePublishedRowV1, 'id' | 'kind' | 'active' | 'revokedAt' | 'replacedByMachineId'
    | 'installationId' | 'dataEncryptionKey' | 'runnerContentKeyBinding' | 'access' | 'installationPublicKey'>
    & Partial<Pick<MachinePublishedRowV1, 'managedMachineRef' | 'accessClass'>>) | null | undefined) {
    const projection = ExternalActionMachineBootstrapV1Schema.safeParse(source && {
        id: source.id, kind: source.kind, active: source.active, revokedAt: source.revokedAt,
        managedMachineRef: source.managedMachineRef,
        replacedByMachineId: source.replacedByMachineId, installationId: source.installationId,
        dataEncryptionKey: source.dataEncryptionKey, runnerContentKeyBinding: source.runnerContentKeyBinding,
        ...(source.access ? { access: source.access } : {}),
    });
    return projection.success ? { ...projection.data, accessClass: source?.accessClass,
        installationPublicKey: readMachineInstallationPublicKey(source?.installationPublicKey) } : null;
}

/** The reader's own Home header read and Artifact opener supply Environment collector pins. */
function createTelemetryCollectorKeyPinPorts(account: LazyActionAccountContext, signal?: AbortSignal): TelemetryCollectorKeyPinPortsV1 {
    return {
        listEnvironments: async environmentIds => {
            const transport = getActionSpec('deployments.environments.list').serverTransport;
            if (!transport || !account.serverIdentityId) return [];
            const { path } = bindHomeDomainHttpRequestV1({ transport, inputSchema: DeploymentEnvironmentListInputV1Schema,
                input: { serverId: account.serverIdentityId, environmentIds: [...environmentIds] } });
            const response = await account.request(path, { method: 'GET', ...(signal ? { signal } : {}) },
                { includeAuth: true, retry: 'none' });
            const page = DeploymentEnvironmentListResultV1Schema.safeParse(await response.json().catch(() => undefined));
            account.assertCurrent();
            return response.ok && page.success && page.data.ok ? page.data.items : [];
        },
        readArtifacts: async artifactIds => (await account.readArtifactContents(artifactIds, { ...(signal ? { signal } : {}) }))
            .map(read => read.status === 'fulfilled' ? read.value : null),
        readSourceGrantArtifact: (artifactId, projectSourceId) =>
            account.workflowArtifacts.read(artifactId, { projectSourceId, signal, prepareRecipientKeys: false }),
        readArtifactWithKey: async artifactId => {
            const artifact = await account.readArtifactPublicLinkResource(artifactId, signal, { prepareRecipientKeys: false });
            return artifact?.revision
                ? { ...artifact, body: typeof artifact.body === 'string' ? artifact.body : null, revision: artifact.revision }
                : null;
        },
    };
}

type ScopedAccountReadFlight<T> = {
    promise: Promise<T>;
    controller: AbortController;
    waiters: number;
};
type ScopedAccountReadFlightMap<T> = WeakMap<ServerAccountScopeLifetime, Map<string, ScopedAccountReadFlight<T>>>;
const inFlightTelemetryCollectorKeyPins: ScopedAccountReadFlightMap<readonly TelemetryCollectorKeyPinV1[]> = new WeakMap();
const inFlightSavedHealthWatcherEnvironments: ScopedAccountReadFlightMap<Awaited<ReturnType<TelemetryCollectorKeyPinPortsV1['listEnvironments']>>> = new WeakMap();
const inFlightSavedHealthWatcherArtifacts: ScopedAccountReadFlightMap<Awaited<ReturnType<TelemetryCollectorKeyPinPortsV1['readArtifacts']>>> = new WeakMap();
const inFlightRequesterSettingsSnapshots: ScopedAccountReadFlightMap<Awaited<ReturnType<LazyActionAccountContext['readRawSettingsSnapshot']>>> = new WeakMap();
const inFlightLocalProviderDescribeCatalogs: ScopedAccountReadFlightMap<
    Awaited<ReturnType<typeof import('@happier-dev/protocol/providers/connections/providerConnectionsCatalogV1').loadProviderConnectionsCatalogV1>>
> = new WeakMap();

function resolveAccountReadOwnerLifetime(account: LazyActionAccountContext): Readonly<{
    lifetime: ServerAccountScopeLifetime;
    shared: boolean;
}> {
    // A restricted invocation (embed, api_token, or custom requestAuthorization) owns its exact request proof
    // and lifetime; keep it partitioned on its own accountLifetime.
    if (!account.readTransport || account.readTransport.scope) {
        return { lifetime: readServerAccountScopeOwnerLifetime(account.accountLifetime), shared: false };
    }
    // Neutral Account reads belong to the admitted credential, so concurrent Action invocations for the
    // same Account share one in-flight read without creating a TTL cache.
    return {
        lifetime: captureServerCredentialAccountScopeLifetime({
            kind: 'bound',
            scope: account.accountLifetime.scope,
            credentialKey: resolveAuthCredentialsScopeKey(account.credentials),
        }),
        shared: true,
    };
}

/** Join concurrent identical Account reads for the same Account lifetime; zero TTL cache. */
async function runScopedAccountReadSingleFlight<T>(
    flightsByLifetime: ScopedAccountReadFlightMap<T>,
    account: LazyActionAccountContext,
    key: string,
    signal: AbortSignal | undefined,
    execute: (targetAccount: LazyActionAccountContext, flightSignal: AbortSignal) => Promise<T>,
): Promise<T> {
    signal?.throwIfAborted();
    const { lifetime: ownerLifetime, shared } = resolveAccountReadOwnerLifetime(account);
    let flights = flightsByLifetime.get(ownerLifetime);
    if (!flights) {
        flights = new Map();
        flightsByLifetime.set(ownerLifetime, flights);
    }
    let flight = flights.get(key);
    if (flight?.controller.signal.aborted) {
        flights.delete(key);
        flight = undefined;
    }
    if (!flight) {
        const controller = new AbortController();
        const retirement = ownerLifetime.onRetire(() => controller.abort());
        const runFlight = async () => {
            if (shared && account.invocationSignal) {
                const flightAccount = await captureLazyActionAccountContext(
                    account.serverId,
                    controller.signal,
                    undefined,
                    account.accountLifetime.scope,
                );
                try {
                    return await execute(flightAccount, controller.signal);
                } finally {
                    flightAccount.dispose();
                }
            }
            return await execute(account, controller.signal);
        };
        const sharedPromise = runFlight().finally(() => {
            retirement.dispose();
            if (flights?.get(key)?.promise === sharedPromise) {
                flights.delete(key);
                if (flights.size === 0) flightsByLifetime.delete(ownerLifetime);
            }
        });
        flight = { promise: sharedPromise, controller, waiters: 0 };
        flights.set(key, flight);
    }
    flight.waiters += 1;
    let released = false;
    const releaseWaiter = () => {
        if (released) return;
        released = true;
        flight!.waiters -= 1;
        if (flight!.waiters <= 0) {
            if (flights?.get(key) === flight) {
                flights.delete(key);
                if (flights.size === 0) flightsByLifetime.delete(ownerLifetime);
            }
            flight!.controller.abort();
        }
    };
    const awaitFlight = (): Promise<T> => {
        if (!signal) return flight!.promise;
        return new Promise((resolve, reject) => {
            const onAbort = () => {
                releaseWaiter();
                reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            };
            if (signal.aborted) {
                onAbort();
                return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
            flight!.promise.then(
                (value) => {
                    signal.removeEventListener('abort', onAbort);
                    resolve(value);
                },
                (error) => {
                    signal.removeEventListener('abort', onAbort);
                    reject(error);
                },
            );
        });
    };
    try {
        const result = await awaitFlight();
        account.assertCurrent();
        signal?.throwIfAborted();
        return result;
    } finally {
        if (!released) {
            released = true;
            flight.waiters -= 1;
        }
    }
}

/** Join concurrent identical collector key-pin reads for the same Account lifetime; no TTL cache. */
export async function readAccountTelemetryCollectorKeyPins(
    account: LazyActionAccountContext,
    environmentIds: readonly string[],
    signal?: AbortSignal,
    admitted?: ReturnType<typeof readTelemetryEnvironmentContentV1>,
): Promise<TelemetryCollectorKeyPinV1[]> {
    const canonicalIds = [...new Set(environmentIds)].sort();
    const key = JSON.stringify([account.serverIdentityId ?? null, canonicalIds, admitted?.environmentContent]);
    const pins = await runScopedAccountReadSingleFlight(
        inFlightTelemetryCollectorKeyPins,
        account,
        key,
        signal,
        (targetAccount, flightSignal) => readTelemetryCollectorKeyPinsV1(
            canonicalIds,
            createTelemetryCollectorKeyPinPorts(targetAccount, flightSignal),
            admitted,
        ),
    );
    if (canonicalIds.length === environmentIds.length && canonicalIds.every((id, index) => id === environmentIds[index])) {
        return [...pins];
    }
    const byId = new Map(pins.map((pin) => [pin.environmentId, pin]));
    return environmentIds.map((id) => byId.get(id)!);
}

/** Join concurrent saved-health watcher key-pin reads for the same Environment and Account lifetime; no TTL cache. */
function readAccountSavedHealthWatcherKeyPin(
    account: LazyActionAccountContext,
    request: Readonly<{ environmentId: string; machineId: string; installationId: string }>,
    signal?: AbortSignal,
) {
    return readSavedHealthWatcherKeyPinV1(request, {
        listEnvironments: (environmentIds) => {
            const canonicalIds = [...new Set(environmentIds)].sort();
            const key = JSON.stringify([account.serverIdentityId ?? null, canonicalIds]);
            return runScopedAccountReadSingleFlight(
                inFlightSavedHealthWatcherEnvironments,
                account,
                key,
                signal,
                (targetAccount, flightSignal) => createTelemetryCollectorKeyPinPorts(targetAccount, flightSignal).listEnvironments(canonicalIds),
            );
        },
        readArtifacts: async (artifactIds) => {
            const canonicalIds = [...new Set(artifactIds)].sort();
            const key = JSON.stringify([account.serverIdentityId ?? null, canonicalIds]);
            const docs = await runScopedAccountReadSingleFlight(
                inFlightSavedHealthWatcherArtifacts,
                account,
                key,
                signal,
                (targetAccount, flightSignal) => createTelemetryCollectorKeyPinPorts(targetAccount, flightSignal).readArtifacts(canonicalIds),
            );
            if (canonicalIds.length === artifactIds.length && canonicalIds.every((id, index) => id === artifactIds[index])) {
                return [...docs];
            }
            const byId = new Map(canonicalIds.map((id, index) => [id, docs[index] ?? null] as const));
            return artifactIds.map((id) => byId.get(id) ?? null);
        },
    });
}

function readExternalActionRequesterSettingsSnapshot(
    account: LazyActionAccountContext,
    signal?: AbortSignal,
) {
    const key = JSON.stringify([account.serverIdentityId ?? null, account.endpointUrl, account.accountId]);
    return runScopedAccountReadSingleFlight(
        inFlightRequesterSettingsSnapshots,
        account,
        key,
        signal,
        (targetAccount) => targetAccount.readRawSettingsSnapshot(),
    );
}

function readLocalProviderDescribeCatalog(
    account: LazyActionAccountContext,
    identity: AccountEncryptionIdentity,
    signal?: AbortSignal,
) {
    const key = JSON.stringify([
        account.serverIdentityId ?? null,
        account.endpointUrl,
        account.accountId,
        identity.mode,
        identity.updatedAt,
        identity.signingKeyFingerprint ?? null,
        identity.contentKeyFingerprint ?? null,
        identity.rotatedContentKeyFingerprint ?? null,
        identity.pqEnrollmentAvailable ?? null,
        identity.accountScopedWriteV2At ?? null,
    ]);
    return runScopedAccountReadSingleFlight(
        inFlightLocalProviderDescribeCatalogs,
        account,
        key,
        signal,
        async (targetAccount, flightSignal) => {
            const [{ resolveAccountScopedStorageContext }, { loadProviderConnectionsCatalogV1 }, { readProviderCatalogRowInContext }] =
                await Promise.all([
                    import('@/sync/encryption/accountStorageContext'),
                    import('@happier-dev/protocol/providers/connections/providerConnectionsCatalogV1'),
                    import('@/sync/api/account/apiProviderCatalog'),
                ]);
            const storage = await resolveAccountScopedStorageContext(targetAccount.credentials, {
                serverId: targetAccount.serverId, serverUrl: targetAccount.endpointUrl, request: targetAccount.request, signal: flightSignal,
                usage: 'identity', readIdentity: async () => identity,
            });
            targetAccount.assertCurrent();
            const catalog = await loadProviderConnectionsCatalogV1({ ...storage, signal: flightSignal,
                readRow: () => readProviderCatalogRowInContext(targetAccount, flightSignal) });
            targetAccount.assertCurrent();
            flightSignal.throwIfAborted();
            return catalog;
        },
    );
}

async function readPublishedMachineAtHome(account: LazyActionAccountContext, machineId: string, signal?: AbortSignal) {
    const readTransport = account.readTransport;
    if (!readTransport) return undefined;
    const machines = await withActionAccountRequestSignal(account, signal, ownedSignal => readMachineRows({
        readTransport, machineIds: [machineId], signal: ownedSignal, projection: MACHINE_ACTION_BOOTSTRAP_PROJECTION_V1,
    }));
    account.assertCurrent();
    return machines.get(machineId);
}

/** Home's exact read; `notFound` is its answer that this Account sees no such Machine. */
export async function readActionMachineAtHome(account: LazyActionAccountContext, machineId: string, signal?: AbortSignal) {
    const machine = await readPublishedMachineAtHome(account, machineId, signal);
    return { row: projectActionMachine(machine), notFound: machine === null, machine };
}

const machineMissingAtHome = Symbol('machineMissingAtHome');

/** Only this transport's exact read can report a miss before dispatch. */
export function isActionMachineMissingAtHome(result: unknown): boolean {
    return typeof result === 'object' && result !== null && machineMissingAtHome in result;
}

/** Account discovery has content; validate the canonical identity projection. */
export async function readOriginalAccountActionMachine(account: LazyActionAccountContext, machineId: string, signal?: AbortSignal) {
    return (await readActionMachineAtHome(account, machineId, signal)).row;
}

export function readCurrentOwnActionMachine(account: LazyActionAccountContext, machineId: string) {
    if (!account.serverIdentityId || !areServerAccountScopesEqual(storage.getState().profileScope, account.accountLifetime.scope)) return null;
    // Reuse Administration's live, settled full-row admission, never a display
    // or warm snapshot. A stopped Machine remains a valid explicit target.
    const target = resolveFreshMachineAdministrationExecutionTarget({ serverIdentityId: account.serverIdentityId, machineId }, {
        intent: 'retry', accountScope: account.accountLifetime.scope,
    });
    const machine = target?.machine;
    const row = projectActionMachine(machine ? {
        ...machine,
        revokedAt: machine.revokedAt ?? null,
        replacedByMachineId: machine.replacedByMachineId ?? null,
        managedMachineRef: machine.managedMachineRef ?? null,
    } : null);
    return row?.access?.custodian.accountId === account.accountId ? row : null;
}

type ApprovedAskForForeignMachine = CarriedAskV1['approvedAsk'];

/** A scoped start that moves this person's own Session and keeps its id and, when encrypted, its key. */
export type MovedSessionStart = Readonly<{
    sessionId: string;
    dataKey: Uint8Array | null;
    recap: NonNullable<RestrictedSessionStartValuesV1['recap']>;
    /** Stops the Session where it runs now. The Home signs the start against its last message, so this comes just before. */
    leave(): Promise<ActionExecuteFailure | null>;
    /** The Saved Secrets this start sends. The Session's own record names them once it runs there. */
    onSecretsSent?(secrets: SessionSentSecretsV1): void;
}>;

/** An encrypted start of a new Session that goes on from a copy of this person's other Session there. It gets its own id and key. */
export type CopiedSessionStart = Readonly<{
    /** Absent when the copy starts before the first message: then there is nothing to go on from. */
    recap?: NonNullable<RestrictedSessionStartValuesV1['recap']>;
    /** Where the copy comes from, for its person's own devices alone. */
    ownerMetadata: Pick<Metadata, 'forkV1' | 'forkInitialPromptV1'>;
}>;

type OriginalAccountActionTransportParams = DeploymentReviewTransport & ScopedSessionStartRecovery & Readonly<{
    account: LazyActionAccountContext;
    accountMode: 'plain' | 'e2ee';
    binding: ExternalActionEncryptionBindingV2;
    input: unknown;
    authority?: ActionRequiredAuthority;
    workflowPlacement?: Readonly<{
        workflowPreparation: ExternalActionWorkflowPreparationV1;
        retainedRoot?: ExternalActionRetainedWorkflowRootV1;
    }>;
    sentRequest?: UiActionSentRequest;
    handoffAdmission?: ExternalActionRequestEnvelopeV2['handoffAdmission'];
    pluginInvocation?: ExternalActionRequestEnvelopeV2['pluginInvocation'];
    resourceContinuation?: Parameters<typeof sealExternalActionRequestV2>[0]['resourceContinuation'];
    managedContinuation?: ExternalActionExecutionAuthorizationRequestV1['managedContinuation'];
    /** The requester's evaluated Before rules; the Home signs them into an encrypted Restricted start. */
    restrictedSpawnBeforeActionSelection?: ExternalActionExecutionAuthorizationRequestV1['restrictedSpawnBeforeActionSelection'];
    movesSession?: MovedSessionStart;
    copiesSession?: CopiedSessionStart;
    machineServiceLogsGeneration?: Parameters<typeof sealExternalActionRequestV2>[0]['machineServiceLogsGeneration'];
    registryThemeContent?: Parameters<typeof sealExternalActionRequestV2>[0]['registryThemeContent'];
    /** The Discussion of the Run a new round continues; its request names only the Run. */
    reviewDiscussionId?: string;
    runResumeReceipt?: string;
    signal?: AbortSignal;
    /** The invoking Action owns its budget; other Actions retain caller lifetime. */
    timeoutMs?: number;
    invalidResponseCode?: string;
    requestFailureCode?: string;
    /** Fresh captured-Home identity only; inventory hints never select private custody. */
    machineCustody?: MachineCustody;
    executorKeyPin?: InstallationKeyPinV1;
    telemetryCollector?: Readonly<{ scope: DeploymentEnvironmentMachineReadAdmissionV1; accountMode: 'plain' | 'e2ee' }>;
    deploymentReadCarrier?: Readonly<{ scope: DeploymentReadAdmissionV1; accountMode: 'plain' | 'e2ee'; buildLogInstallationId?: string }>;
    invocation?: ExternalActionRequesterInvocationV1;
    /** The Ask a decide call approves on another person's Machine; this person's Settings decide its Action here. */
    approvedAsk?: ApprovedAskForForeignMachine;
    approvedAction?: CarriedAskV1['approvedAction'];
    /** The secret this person's Agent asked for, beside their signed approval; never part of the input. */
    secretAnswer?: RequestedSecretAnswerV1;
    requesterContext?: ActionExecutorContext;
    reviewedChild?: ReviewedActionChildHttpProofV1;
    /** The requester disclosure the person confirmed for this foreign Workflow start; sent on the mint, never recomputed. */
    workflowRequesterDisclosure?: NonNullable<ExternalActionExecutionAuthorizationRequestV1['workflowRequesterConfirmation']>['requesterDisclosure'];
    /** The Workflow files the person has just agreed to for this start, by path. */
    agreedWorkflowFiles?: Readonly<Record<string, string>>;
    onTransportIssued?: () => void;
    onHostResourceFrame?: HostResourceFrameReceiver;
}>;

/** Reuses the external Action codecs; caller admission and result schemas stay with their owners. */
export async function executeOriginalAccountActionTransport(params: OriginalAccountActionTransportParams): Promise<ActionExecuteResult> {
    return await executeAndSaveOnDevice(params);
}

/** Another person's computer can't write to this person's Account: what the work opened or changed of it is saved here. */
async function executeAndSaveOnDevice(params: OriginalAccountActionTransportParams,
    admitted?: Parameters<typeof executeOriginalAccountActionTransportWithAdmission>[1]): Promise<ActionExecuteResult> {
    const pluginData: RequestPluginDataExchange = { sent: [], changes: [] };
    const result = await saveOpenedProjects(params, await executeOriginalAccountActionTransportWithAdmission(params, admitted, pluginData));
    if (!pluginData.changes.length) return result;
    const { saveRequestPluginChanges } = await import('@/sync/api/plugins/data/requestPluginData');
    // The work is done there: this save outlives the screen that asked, never the Account.
    return await saveRequestPluginChanges({ accountLifetime: params.account.accountOnlyLifetime }, pluginData, result);
}

async function saveOpenedProjects({ account, binding, approvedAsk }: Pick<OriginalAccountActionTransportParams, 'account' | 'binding' | 'approvedAsk'>, result: ActionExecuteResult) {
    return result.ok && binding.target.kind === 'machine'
        ? await saveProjectRequestRowsOnDevice(account, binding.target.machineId, approvedAsk?.actionId ?? binding.actionId, result) : result;
}

/** The Account's own material, sealed under its admitted write policy. */
type ActionAccountOwnerCrypto = Readonly<{
    kind: 'account_owner'; material: ExternalActionEncryptionMaterialV2; writePolicy: AdmittedAccountWritePolicy;
}>;
/** A one-request key for another Account's installation. It carries no Account material. */
type ActionRecipientTransportCrypto = Readonly<{
    kind: 'recipient_transport'; material: ExternalActionInvocationMaterialV2; writePolicy: 'invocation';
    identity: Awaited<ReturnType<typeof readActionAccountWriteAuthority>>['identity'];
}>;

async function readActionAccountWriteAuthority(
    account: LazyActionAccountContext, signal: AbortSignal | undefined, usage: 'identity' | 'fresh-authority',
) {
    const { mode, identity } = await (async () => {
        try {
            const identity = await fetchAccountEncryptionIdentity(account.credentials, { request: account.request, signal, usage });
            return { mode: identity.mode, identity };
        } catch (error) {
            if (!(error instanceof HappyError && error.status === 404
                && error.code === 'account-encryption-currentness-unavailable')) throw error;
            return await fetchAccountEncryptionMode(account.credentials, { request: account.request, signal, usage: 'fresh-authority' });
        }
    })();
    const writePolicy = admitAccountWritePolicy({ mode, accountScopedWriteV2At: identity?.accountScopedWriteV2At ?? null });
    account.assertCurrent();
    signal?.throwIfAborted();
    if (mode !== 'e2ee') throw new AccountScopedContentRootRequiredError();
    return { identity, writePolicy };
}

/** Request transport: another Account's installation gets a one-request key, every other target the Account's own material. */
async function resolveActionTransportCrypto(
    account: LazyActionAccountContext, signal: AbortSignal | undefined, usage: 'identity' | 'fresh-authority',
    foreignCustodian: boolean | (() => Promise<boolean>),
): Promise<ActionRecipientTransportCrypto | ActionAccountOwnerCrypto> {
    const authority = await readActionAccountWriteAuthority(account, signal, usage);
    const recipientTransport = prepareRecipientSealedExternalActionTransportV2({
        foreignCustodian: typeof foreignCustodian === 'function' ? await foreignCustodian() : foreignCustodian,
        accountEncryptionMode: 'e2ee',
    }, getRandomBytes);
    if (recipientTransport) return { kind: 'recipient_transport', ...recipientTransport, identity: authority.identity };
    return await resolveActionAccountOwnerCrypto(account, signal, usage, authority);
}

async function resolveActionAccountOwnerCrypto(
    account: LazyActionAccountContext, signal: AbortSignal | undefined, usage: 'identity' | 'fresh-authority',
    authority?: Awaited<ReturnType<typeof readActionAccountWriteAuthority>>,
    options?: Readonly<{ includeContentRoot: true }>,
): Promise<ActionAccountOwnerCrypto> {
    const { identity, writePolicy } = authority ?? await readActionAccountWriteAuthority(account, signal, usage);
    if (identity?.rotatedContentKeyFingerprint) {
        const encryption = await resolveScopedAccountEncryption({ serverId: account.serverId, serverUrl: account.endpointUrl,
            credentials: account.credentials, observedIdentity: identity });
        const contentRoot = await encryption?.borrowAdmittedRotatedContentRoot(identity.rotatedContentKeyFingerprint);
        account.assertCurrent();
        signal?.throwIfAborted();
        if (!contentRoot || writePolicy.writeRule !== 'current') throw new AccountScopedContentRootRequiredError();
        if (usage === 'identity' && 'legacyContentKey' in account.credentials && account.credentials.legacyContentKey) {
            const predecessor = resolveAccountScopedCryptoMaterialFromCredentials(account.credentials);
            if (predecessor.type === 'dataKey' && predecessor.predecessorReadOnly) {
                return { kind: 'account_owner', writePolicy, material: { ...predecessor, contentRoot } };
            }
        }
        return { kind: 'account_owner', writePolicy, material: { type: 'contentRoot', contentRoot } };
    }
    const material = identity ? resolveCurrentAccountScopedCryptoMaterialSnapshot({ credentials: account.credentials,
        accountCurrentness: identity, serverId: account.serverId,
        includeContentRoot: options?.includeContentRoot === true || writePolicy.writeRule === 'current' })?.material
        : resolveAccountScopedCryptoMaterialFromCredentials(account.credentials);
    if (!material || writePolicy.writeRule === 'current' && !material.contentRoot) throw new AccountScopedContentRootRequiredError();
    return { kind: 'account_owner', writePolicy, material: projectExternalActionAccountMaterialV2(material) };
}

async function readRunStartChoicesContentRoot(account: LazyActionAccountContext, signal: AbortSignal | undefined): Promise<Uint8Array | undefined> {
    try {
        const { material } = await resolveActionAccountOwnerCrypto(account, signal, 'fresh-authority', undefined, { includeContentRoot: true });
        return material.contentRoot;
    } catch (error) {
        if (!(error instanceof AccountScopedContentRootRequiredError)) throw error;
        return undefined;
    }
}

const ACTION_REQUEST_ORIGIN = {
    owner: 'external-action', purpose: 'dispatch-action',
    callSite: 'sync/api/externalActionAccountTransport.ts#issue',
} satisfies RequestOriginDeclaration;
const ACTION_MINT_ORIGIN = {
    owner: 'external-action', purpose: 'mint-execution-proof',
    callSite: 'sync/api/externalActionAccountTransport.ts#executeOriginalAccountActionTransportWithAdmission',
} satisfies RequestOriginDeclaration;

function readPlainResponse(payload: unknown, actionId: string, requestId: string | undefined, invalid: string): ActionExecuteResult {
    const parsed = parseExternalActionResponseEnvelopeV1(payload);
    return parsed && parsed.actionId === actionId && parsed.requestId === requestId
        ? readExternalActionResponseExecutionV1(parsed) : failure(invalid);
}

function readHomeCloudStartCredentialRef({ agentTarget: { identity }, connectedServices }: SessionSpawnNewHomeActionInputV2) {
    const agentId = resolveHomeCloudBundledAgentId(identity);
    if (!agentId || !connectedServices) return null;
    const purpose = readCloudCredential(resolveAgentUiBehavior(agentId).cloud)?.purpose.purpose;
    const declaration = BUNDLED_CANONICAL_AGENT_DECLARATIONS[agentId]?.connectedAccounts.find(candidate =>
        candidate.purpose === purpose && candidate.materializationKinds?.includes('httpHeaders'));
    if (!declaration) return null;
    const snapshot = projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot({
        consumer: identity, declarations: [declaration], bindings: connectedServices,
    });
    const target = snapshot.bindings[0]?.target;
    return target?.kind === 'account' && !snapshot.directMaterialOrigins?.length ? target.account : null;
}

/** A person sends a Cloud Action to the addressed Home with the original Account authority. */
export async function executeAccountHomeCloudAction(params: Readonly<{
    account: LazyActionAccountContext;
    requestId: string;
    context?: ActionExecutorContext;
    signal?: AbortSignal;
}> & (
    | { actionId: typeof SESSION_SPAWN_NEW_ACTION_ID_V1;
        input: SessionSpawnNewHomeActionInputV2 }
    | { actionId: typeof SESSION_MESSAGE_SEND_ACTION_ID_V1 | typeof SESSION_OPEN_ACTION_ID_V1 | typeof SESSION_STOP_ACTION_ID_V1;
        input: Readonly<{ sessionId: string }>; sessionEncryptionMode: 'plain' | 'e2ee' | undefined }
)): Promise<ActionExecuteResult> {
    const { account, actionId, context, requestId, signal } = params;
    account.assertCurrent();
    signal?.throwIfAborted();
    const target = context?.externalActionTarget;
    if (account.credentialAuthorityKind !== 'account' || context?.authority === 'account_automation'
        || context?.actionCaller && context.actionCaller.kind !== 'host'
        || context?.externalActionExecutionAuthorization || context?.actionRequestAttributionV1
        || context?.admittedMachineTarget || target && (target.kind !== 'session'
            || !('sessionId' in params.input) || target.sessionId !== params.input.sessionId)) {
        return { ...failure('admission_unavailable'), effectAttempted: false };
    }
    let issued = false;
    try {
        if (params.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1) {
            if (await account.resolveAccountMode(signal) === 'e2ee') {
                // Read this Account's consent from Home before sending the Session draft there.
                const ref = readHomeCloudStartCredentialRef(params.input);
                if (!ref) return { ...failure('cloud_credential_missing'), effectAttempted: false };
                const read = createHomeDomainActionExecutorForScope({ serverId: account.serverId, accountId: account.accountId },
                    undefined, undefined, account);
                const consent = await read({ actionId: SHARED_HOSTED_CREDENTIAL_LIST_ACTION_V1,
                    input: { purpose: 'cloud_session', ref }, context: context ?? {}, signal });
                const refusal = parseActionExecuteFailure(consent);
                if (refusal) return { ...refusal, effectAttempted: false };
                if (SharedHostedCredentialListOutputV1Schema.parse(consent).cloudSelection !== 'ready') {
                    return { ...failure('cloud_credential_missing'), effectAttempted: false };
                }
            }
        } else if (params.sessionEncryptionMode !== 'plain') {
            // Existing Sessions use the mode of the addressed Session record.
            return { ...failure('encryption_material_unavailable'), effectAttempted: false };
        }
        account.assertCurrent();
        signal?.throwIfAborted();
        // The authored input can contain native optional fields. Use the same
        // JSON projection as the Machine Action carrier before strict parsing.
        const input = projectNativeJsonValueForTransport(params.input);
        const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId, input });
        return await account.requestEffectReceipt(`${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${actionId}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envelope), signal,
        }, { includeAuth: true, retry: 'none', requestOrigin: ACTION_REQUEST_ORIGIN, requestTraceId: requestId,
            onIssued: () => { issued = true; context?.onTransportIssued?.(); },
        }, async response => {
            const payload: unknown = await response.json();
            if (response.ok) return readPlainResponse(payload, actionId, requestId, 'outcome_unknown');
            const refusal = ExternalActionHttpErrorSchema.safeParse(payload);
            if (!refusal.success || 'requestId' in refusal.data && refusal.data.requestId !== undefined
                && refusal.data.requestId !== requestId) return failure('outcome_unknown');
            const result = projectExternalActionHttpFailureV1(refusal.data);
            return isActionOutcomeUnknownErrorCodeV1(result.errorCode) ? result : { ...result, effectAttempted: false };
        });
    } catch (error) {
        if (issued) return failure('outcome_unknown');
        const refusal = parseActionExecuteFailure(error);
        if (refusal) return { ...refusal, effectAttempted: false };
        signal?.throwIfAborted();
        const code = readServerUnreachableFetchCode(error);
        if (code) return { ...failure(code), effectAttempted: false };
        throw error;
    }
}

async function executeOriginalAccountActionTransportWithAdmission(params: OriginalAccountActionTransportParams,
    admitted?: Readonly<{ spawnInput?: SessionSpawnNewActionAuthoringInputV2; machine?: MachinePublishedRowV1 }>,
    pluginData?: RequestPluginDataExchange): Promise<ActionExecuteResult> {
    const { account, binding } = params;
    if (params.onHostResourceFrame && binding.target.kind === 'machine') {
        const local = dispatchDemoRpc<ActionExecuteResult>({ target: { kind: 'machine', id: binding.target.machineId },
            method: RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW, payload: params.input, signal: params.signal });
        if (local) return local;
    }
    const headers = { 'Content-Type': 'application/json',
        ...(params.reviewedChild ? { [EXTERNAL_ACTION_EFFECT_ACTION_HEADER]: binding.actionId,
            [EXTERNAL_ACTION_REVIEWED_CHILD_HEADER]: encodeReviewedActionChildHttpProofV1(params.reviewedChild) } : {}),
        ...(params.authority === 'account_automation' ? { [AUTHORITY_CEILING_HEADER_V1]: params.authority } : {}) };
    account.assertCurrent();
    let candidateAuthorization: string | undefined;
    let preparedSync: PreparedWorkspaceSyncRequestV1 | undefined;
    const settleSync = async (result: ActionExecuteResult) => preparedSync ? await preparedSync.settle(result) : result;
    /** The other computer opens none of this person's rows, so this device brings the ones of this link. */
    const prepareSyncRows = async (): Promise<Readonly<{ workspaceSyncRows?: WorkspaceSyncRequestRowsV1 }>> => {
        if (!foreignGuest || custody.accountMode !== 'e2ee' || !readsWorkspaceSyncRequestRowsV1(binding.actionId)) return {};
        const { prepareWorkspaceSyncRequestOnDevice } = await import('@/sync/api/projects/workspaceSyncRequestDevice');
        preparedSync = await prepareWorkspaceSyncRequestOnDevice({ account, actionId: binding.actionId,
            actionInput: params.input, requestId: binding.requestId, signal: params.signal });
        return { workspaceSyncRows: preparedSync.rows };
    };
    let spawnAuthorization: ExternalActionExecutionAuthorizationV1 | undefined;
    let restrictedSessionDataKey: Uint8Array | undefined;
    const lentConnectedServices: RestrictedSpawnSelectedGrantV1[] = [];
    const teamPicks: NonNullable<ReturnType<typeof readRestrictedSpawnTeamSelectionV1>> = [];
    const invalid = params.invalidResponseCode ?? 'invalid_action_output';
    const custody = params.machineCustody;
    const receivingMachineId = binding.target.kind === 'machine' ? binding.target.machineId : custody?.sessionReceiverMachineId;
    if (binding.actionId === 'session.agent.transition' && !params.invocation) return failure('admission_unavailable');
    if (!admitted && params.invocation && (account.credentialAuthorityKind !== 'account'
        || !ExternalActionRequesterInvocationV1Schema.safeParse(params.invocation).success)) return failure('admission_unavailable');
    const finite = Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, binding.actionId);
    const retainedResource = params.resourceContinuation !== undefined || params.machineServiceLogsGeneration !== undefined
        || params.managedContinuation !== undefined;
    const foreignGuest = custody !== undefined && custody.custodian.accountId !== account.accountId;
    if (params.executorKeyPin && (!foreignGuest || custody.accountMode !== 'e2ee')) return failure('present_user_required');
    // A plain move uses a Session-scoped start on the destination. Home signs its existing Session ID.
    const plainRecapMove = foreignGuest && custody.accountMode === 'plain' && params.movesSession?.dataKey === null;
    const foreignSessionSpawn = custody !== undefined && (custody.sessionStart === 'scoped' || plainRecapMove)
        && binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
    const encryptedRestrictedSpawn = foreignSessionSpawn && custody.accountMode === 'e2ee';
    if (params.movesSession && (!foreignSessionSpawn || (params.movesSession.dataKey !== null) !== encryptedRestrictedSpawn)
        || params.copiesSession && !encryptedRestrictedSpawn) return failure('target_unavailable');
    if (encryptedRestrictedSpawn && params.recoverScopedSessionStart) {
        const recovered = await params.recoverScopedSessionStart(account);
        if (recovered) return recovered;
    }
    const encryptedForeignReview = foreignGuest && custody.accountMode === 'e2ee' && binding.actionId === 'review.start';
    const telemetryRead = params.telemetryCollector?.scope;
    const deploymentReadCarrier = params.deploymentReadCarrier?.scope;
    const buildLogInstallationId = params.deploymentReadCarrier?.buildLogInstallationId;
    if (telemetryRead && (readDeploymentReadAdmissionHomeIdV1(telemetryRead, params.input) !== binding.serverIdentityId
        || params.pluginInvocation || account.credentialAuthorityKind !== 'account')) return failure('admission_unavailable');
    if (deploymentReadCarrier && (account.credentialAuthorityKind !== 'account' || binding.target.kind !== 'machine')) {
        return failure('admission_unavailable');
    }
    const prepareManagedControllerCodec = encryptedRestrictedSpawn || encryptedForeignReview || Boolean(telemetryRead) || foreignGuest && isManagedControllerCodecActionV1({ actionId: binding.actionId,
        managedAdmission: projectExternalActionManagedAdmissionV1(binding.actionId, params.input) });
    if ((finite || params.invocation || retainedResource) && !custody && !telemetryRead && !deploymentReadCarrier) return failure('admission_unavailable');
    if (custody) {
        if (account.credentialAuthorityKind !== 'account' || !receivingMachineId || !('authentication' in binding)
            || binding.serverIdentityId !== account.serverIdentityId || binding.accountId !== account.accountId) return failure('admission_unavailable');
    }
    if (!foreignSessionSpawn && (foreignGuest || params.invocation) && custody) {
        if (!custody.installationPublicKey) return failure('content_unavailable');
    }
    // App producers carry native optional object members. Project them once
    // before either strict envelope codec; non-JSON values still fail closed.
    let input: ReturnType<typeof projectNativeJsonValueForTransport>;
    try { input = projectNativeJsonValueForTransport(params.input); }
    catch { return failure('invalid_parameters'); }
    const kept = params.sentRequest?.sent;
    const resent = kept && sameStrictJsonValue(kept.binding, binding) && sameStrictJsonValue(kept.input, input) ? kept : undefined;
    if (params.sentRequest && !resent) params.sentRequest.sent = undefined;
    // This invocation key is independent of every Account key and credential.
    const codecMaterial = prepareManagedControllerCodec
        ? resent?.requestKey ?? { type: 'dataKey' as const, machineKey: getRandomBytes(32) } : undefined;
    // The other computer writes this Review into the person's Discussion, so its key goes along, and no Account key.
    const reviewRun = foreignGuest && custody.accountMode === 'e2ee' ? readReviewRunRequestV1(binding.actionId, input) : null;
    const reviewDiscussionId = reviewRun?.kind === 'start' ? reviewRun.discussionId : params.reviewDiscussionId;
    if (reviewRun && !reviewDiscussionId) return failure('review_record_unavailable');
    const selection = params.invocation?.selectedActionInput;
    if (selection) {
        const projected = projectPrivateMountedDatabaseReadInputV1(input);
        if (!projected || (!custody && !deploymentReadCarrier) || !params.pluginInvocation || binding.actionId !== ACTION_INVOKE_ACTION_ID_V1) {
            return failure('plugin_selected_action_input_unavailable');
        }
        input = projected;
    }
    const operands = {
        ...(selection ? { selectedActionInputDigest: computePluginUiSelectedActionInputDigestV1(selection) } : {}),
        ...(params.workflowPlacement ? { workflowPreparation: params.workflowPlacement.workflowPreparation } : {}),
        ...(params.registryThemeContent ? { registryThemeContent: params.registryThemeContent } : {}),
        ...(params.resourceContinuation ? { resourceContinuation: params.resourceContinuation } : {}),
        ...(params.machineServiceLogsGeneration ? { machineServiceLogsGeneration: params.machineServiceLogsGeneration } : {}),
    };
    let spawnInput = binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && binding.target.kind === 'machine'
        ? admitSessionSpawnNewTargetedAuthoringInputV2(admitted?.spawnInput ?? projectSessionSpawnHome(SessionSpawnNewMachineActionInputV2Schema.parse(input),
            { serverId: binding.serverIdentityId, machineId: binding.target.machineId })) : null;
    let restrictedStartValues: RestrictedSessionStartValuesV1 | undefined;
    let startSecrets: Readonly<Record<string, string>> | undefined;
    let startSkills: PreparedRestrictedSessionStartV1['startSkills'];
    let startProject: PreparedRestrictedSessionStartV1['startProject'];
    if (foreignSessionSpawn && spawnInput && binding.target.kind === 'machine') {
        const spawnMachineId = binding.target.machineId;
        const agentId = spawnInput.agentTarget ? resolveBundledAgentIdFromContributionIdentity(spawnInput.agentTarget.identity) : null;
        const computer = createSavedSecretComputerInContext(account, custody.custodian.accountId, params.signal);
        const prepared = await prepareRestrictedSessionStartV1({ spawnInput,
            admittedPreset: params.invocation?.admittedPresetSecretBindingsV1,
            toolServers: { machineId: spawnMachineId, agentId,
                // The Session gets the person's sign-in there, and with it their tool servers can start.
                canStart: encryptedRestrictedSpawn && foreignGuest && custody.accessClass === 'full',
                agentAcceptsUserMcp: agentId !== null && agentReceivesUserMcpServersV1(getAgentCore(agentId)?.tools.delivery),
                readCatalog: async () => {
                    const snapshot = await readMcpServerCatalogInContext(account, params.signal);
                    return snapshot.status === 'ready' ? { ...snapshot.catalog, strictMode: false } : null;
                } },
            readAgentDefinition: async definitionId => {
                const { catalog } = await readAcpCatalogInContext(account, params.signal);
                return catalog.status === 'ready' ? catalog.record.definitions.find(definition => definition.id === definitionId) ?? null : null;
            },
            readLaunchProfile: profileId => readSelectedProfileCatalogProfileInContext(account, profileId, { signal: params.signal }),
            readApprovalProfile: async id => {
                const { readBoundApprovalProfile } = await import('@/sync/engine/settings/approvalProfileCatalog');
                return (await readBoundApprovalProfile(account, id, params.signal)).profile;
            },
            selectProviderConnection: async connectionId => selectProviderConnectionForActionV1({ connectionId,
                machineId: spawnMachineId, snapshot: await readProviderCatalogForAction(account.accountLifetime.scope, params.signal) }),
            readAgentSignInDefault: async (agentTarget, sessionSource) => {
                const { readAgentSignInDefaultsInContext } = await import('@/sync/ops/connectedAccounts/lendConnectedAccounts');
                return Object.values(await readAgentSignInDefaultsInContext(account, [agentTarget], spawnMachineId, params.signal, sessionSource))[0] ?? null;
            },
            ...createPickedAccountStartReads(account, spawnMachineId, params.signal),
            readSavedSecretRevisions: resourceIds => readSelectedSavedSecretRevisionsInContext(account, resourceIds, params.signal),
            readSavedSecretValues: refs => readSavedSecretValuesInContext(account, refs, computer, params.signal),
            readSkillArtifact: skillId => account.workflowArtifacts.read(skillId, { signal: params.signal, prepareRecipientKeys: false }),
            readSkillRules: async () => {
                const { readUiStartSkillRules } = await import('@/sync/ops/actions/readUiStartSkillRules');
                return await readUiStartSkillRules(account, spawnMachineId, params.signal);
            },
            ...createUiStartPromptPorts(account, params.signal),
            readGitIdentity: async () => (await account.readSettings()).scmGitIdentity,
            readStartProject: directory => readStartProjectOnDevice(account, { machineId: spawnMachineId, computer }, directory, params.signal),
            readPoolAccount: async group => (await getQualifiedConnectedAccountGroupV4(account.credentials, { group,
                request: account.request, signal: params.signal, retry: 'none' })).group.activeConnectedAccountId ?? null,
        });
        account.assertCurrent();
        params.signal?.throwIfAborted();
        if (!prepared.ok) return prepared;
        const recap = encryptedRestrictedSpawn ? (params.movesSession ?? params.copiesSession)?.recap : undefined;
        restrictedStartValues = recap ? { ...prepared.startValues, recap } : prepared.startValues;
        startSecrets = prepared.secretEnvironment;
        startSkills = prepared.startSkills;
        startProject = prepared.startProject;
        // That Machine can't open this Account. An encrypted start seals its Roles further below.
        if (!encryptedRestrictedSpawn && spawnInput.roleId) {
            restrictedStartValues = { ...restrictedStartValues, roles: await readUiRequesterRoles(account, params.signal, spawnInput.roleId) };
        }
        // The Session's key and grants are published on the Machine's accepted receipt, so this start always asks for it.
        const plainBotMemory = !encryptedRestrictedSpawn && spawnInput.identity?.bot?.kind === 'bot' && spawnInput.memoryEnabled === undefined
            ? (await account.readSettings()).memoryUseInNewBots : undefined;
        const published = { observeSessionCommit: true as const,
            ...(plainBotMemory === undefined ? {} : { memoryEnabled: plainBotMemory }),
            ...(prepared.secretReferenceOverlay ? { secretReferenceOverlay: prepared.secretReferenceOverlay } : {}),
            ...(prepared.connectedServices ? { connectedServices: prepared.connectedServices } : {}) };
        spawnInput = { ...spawnInput, ...published };
        input = projectNativeJsonValueForTransport({ ...readRecord(input), ...published });
    }
    const presetAcquisition = spawnInput?.sessionPlacement?.kind === 'preset'
        ? params.invocation?.sessionCreationDefaults?.managedPresetAcquisition : undefined;
    const sessionSpawnAdmission = spawnInput && (spawnInput.machineSetupPlanInput !== undefined || presetAcquisition)
        ? projectApiTokenSessionSpawnAdmissionV1(spawnInput, { managedPresetAcquisition: presetAcquisition }) : undefined;
    const retainedRoot = params.workflowPlacement?.retainedRoot;
    const savedProviderDescribe = savedProviderDescribeTargetV1({ actionId: binding.actionId, target: binding.target, input });
    const readLocalProviderDescribe = savedProviderDescribe && !params.invocation?.requesterPolicy;
    const sourceConnectionId = foreignGuest ? requesterProviderConnectionReaderV1(binding.actionId)?.(input) : undefined;
    // Without a source the computer would list its owner's models. Other Actions need no connection for what stays with the owner.
    if (foreignGuest && !sourceConnectionId && binding.actionId === PROVIDER_MODEL_PROJECTION_ACTION_ID_V1
        && readRecord(input).connectedAccountTarget === undefined && readRecord(input).connectedServices === undefined) {
        return failure('provider_authorization_changed');
    }
    if (sourceConnectionId && !receivingMachineId) return failure('provider_catalog_unavailable');
    const needsRequesterPolicy = 'authentication' in binding && !params.invocation?.requesterPolicy;
    const settleRead = <T>(promise: Promise<T>): Promise<Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: unknown }>> =>
        promise.then((value) => ({ ok: true as const, value }), (error) => ({ ok: false as const, error }));
    const restrictedReadCandidate = custody?.accessClass === 'restricted' && isDeploymentReadOnlyCarrierAdmissionV1(deploymentReadCarrier);
    const cryptoPromise = !codecMaterial && params.accountMode === 'e2ee'
        ? settleRead((() => {
            // An exact build-log link can skip inventory for predecessor requests.
            // The installation's custodian and access class still determine the request key.
            const foreignCustodian = !retainedRoot && (buildLogInstallationId && receivingMachineId && !custody
                ? async () => {
                    const { row } = await readActionMachineAtHome(account, receivingMachineId, params.signal);
                    return row?.accessClass === 'restricted' || row?.access?.custodian.accountId !== account.accountId;
                }
                : foreignGuest || restrictedReadCandidate || Boolean(deploymentReadCarrier && !custody));
            return resolveActionTransportCrypto(account, params.signal, retainedRoot ? 'identity' : 'fresh-authority',
                foreignCustodian);
        })())
        : undefined;
    const providerCatalogPromise = sourceConnectionId && receivingMachineId
        ? settleRead(readProviderCatalogForAction(account.accountLifetime.scope, params.signal))
        : undefined;
    // Overlap independent Account settings reads with encryption currentness and
    // provider catalog reads whenever requester policy is already known to be required.
    const eagerSettingsPromise = needsRequesterPolicy
        && ((Boolean(savedProviderDescribe) && !codecMaterial && params.accountMode === 'e2ee' && foreignGuest)
            || Boolean(sourceConnectionId && receivingMachineId))
        ? settleRead(readExternalActionRequesterSettingsSnapshot(account, params.signal))
        : undefined;
    let accountCrypto: ActionRecipientTransportCrypto | ActionAccountOwnerCrypto | undefined;
    if (cryptoPromise) {
        const cryptoOutcome = await cryptoPromise;
        if (!cryptoOutcome.ok) {
            const error = cryptoOutcome.error;
            if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
            return parseActionExecuteFailure(error) ?? failure(error instanceof AccountScopedContentRootRequiredError
                ? error.code : 'content_unavailable');
        }
        accountCrypto = cryptoOutcome.value.kind === 'recipient_transport' && resent?.requestKey
            ? { ...cryptoOutcome.value, material: resent.requestKey } : cryptoOutcome.value;
    }
    const recipientTransport = accountCrypto?.kind === 'recipient_transport' ? accountCrypto : undefined;
    const plainDeploymentScope = params.accountMode === 'plain' && (foreignGuest || !custody)
        ? deploymentReadCarrier ?? projectDeploymentReadAdmissionV1(binding.actionId, input) : undefined;
    const plainDeploymentRead = params.accountMode === 'plain' && (restrictedReadCandidate
        || isDeploymentReadOnlyCarrierAdmissionV1(plainDeploymentScope) || isDeploymentDatabaseStatementWriteAdmissionV1(plainDeploymentScope));
    const transportMaterial = recipientTransport?.material ?? (plainDeploymentRead
        ? resent?.requestKey ?? { type: 'dataKey' as const, machineKey: getRandomBytes(32) } : undefined);
    let selectedProviderConnection: Extract<ReturnType<typeof selectProviderConnectionForActionV1>, { ok: true }>['selectedProviderConnection'] | undefined;
    let requesterSettings: ReturnType<typeof settingsParse> | undefined;
    if (providerCatalogPromise) {
        const catalogOutcome = await providerCatalogPromise;
        if (!catalogOutcome.ok) throw catalogOutcome.error;
        const providerSelection = selectProviderConnectionForActionV1({
            connectionId: sourceConnectionId!, machineId: receivingMachineId!, snapshot: catalogOutcome.value, input,
        });
        if (!providerSelection.ok) return { ...failure(providerSelection.error.code), failureCause: providerSelection.error.failureCause };
        selectedProviderConnection = await openSelectedProviderCredentialsV1(providerSelection, async ref => {
            const material = await readSavedSecretReferenceInContext(account, ref, params.signal);
            return material.ok ? material.value : null;
        });
    }
    const runs = params.approvedAction ?? { actionId: binding.actionId, input };
    const pluginWork = pluginData && foreignGuest && binding.target.kind === 'machine'
        && (recipientTransport || params.accountMode === 'plain')
        ? readRequestPluginWorkV1({ ...runs, resource: params.resourceContinuation?.params.resource }) : null;
    if (params.accountMode === 'plain' && pluginWork) {
        const { prepareRequestPluginCollectionWriters } = await import('@/sync/api/plugins/data/requestPluginData');
        await prepareRequestPluginCollectionWriters({ accountLifetime: account.accountOnlyLifetime }, pluginWork, params.signal);
    }

    // Captures this person's own Action settings for the receiving Machine to decide by.
    const attachRequesterPolicy = async (settingsWithheld = recipientTransport !== undefined, requireChoices = false): Promise<ActionExecuteResult | null> => {
        const decided = params.invocation?.requesterPolicy;
        if (!('authentication' in binding) || decided && (!requireChoices || decided.actionChoices)) return null;
        try {
            // The receiver takes this decision as sent, so read the Settings from the Home:
            // held Settings can be older, or carry a change the Home has not saved.
            const snapshotOutcome = eagerSettingsPromise
                ? await eagerSettingsPromise
                : await settleRead(readExternalActionRequesterSettingsSnapshot(account, params.signal));
            if (!snapshotOutcome.ok) throw snapshotOutcome.error;
            const snapshot = snapshotOutcome.value;
            requesterSettings = settingsParse(snapshot.raw);
            const settings = resolveExecutorActionsSettingsV1(requesterSettings);
            const context: ActionExecutorContext = params.requesterContext ?? {
                actionCaller: params.invocation?.caller ?? { kind: 'host' },
                surface: params.invocation?.surface ?? 'ui',
                authority: params.invocation?.authority ?? params.authority ?? 'present_user',
            };
            const projectRows = recipientTransport && foreignGuest && binding.target.kind === 'machine'
                && readsProjectRequestRowsV1(runs.actionId, runs.input)
                ? await readProjectRequestRowsOnDevice(account, binding.target.machineId, { ...runs, workspaceRefId: binding.target.project?.workspaceRefId,
                    agreedWorkflowFiles: params.agreedWorkflowFiles }, params.signal) : undefined;
            if (pluginData && recipientTransport && pluginWork && custody && binding.target.kind === 'machine') {
                const { readRequestPluginData } = await import('@/sync/api/plugins/data/requestPluginData');
                const data = await readRequestPluginData({ accountLifetime: account.accountOnlyLifetime }, pluginWork,
                    { computer: { machineId: binding.target.machineId, installationId: custody.installationId }, projectRows, signal: params.signal,
                        ...(params.approvedAction ? { approvedAsk: true } : {}),
                        caller: { ...context, ...params.approvedAction?.askedBy, actionsSettings: settings, signal: params.signal,
                            presentUserConfirmation: context.presentUserConfirmation ?? params.invocation?.presentUserConfirmation },
                        readSavedSecrets: refs => readSavedSecretValuesInContext(
                        account, refs, createSavedSecretComputerInContext(account, custody.custodian.accountId, params.signal), params.signal) });
                if ('ok' in data) return data;
                pluginData.sent = data;
            }
            account.assertCurrent();
            const invocation = projectExternalActionRequesterInvocationV1({ actionId: binding.actionId, account, target: binding.target,
                authentication: binding.authentication, context,
                requesterPolicy: { requestId: binding.requestId, input, settings, settingsVersion: snapshot.version,
                    settingsWithheld,
                    ...(projectRows ? { projectRows } : {}), ...(pluginData?.sent.length ? { pluginData: pluginData.sent } : {}),
                    invocation: params.invocation, ...(params.approvedAsk ? { approvedAsk: params.approvedAsk } : {}) },
            });
            if (!invocation) return failure('admission_unavailable');
            if ('ok' in invocation) return invocation;
            params = { ...params, invocation: decided && invocation.requesterPolicy
                ? { ...invocation, requesterPolicy: { ...decided, actionChoices: invocation.requesterPolicy.actionChoices } } : invocation };
        } catch (error) {
            if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
            return parseActionExecuteFailure(error) ?? failure('requester_account_material_unavailable');
        }
        return null;
    };
    // The Agent of a start on somebody else's computer follows this person's Off and Ask choices, so they go along.
    // Choices that can't be read don't stop the start.
    const startBringsChoices = encryptedRestrictedSpawn && foreignGuest;
    if (recipientTransport || selectedProviderConnection || encryptedForeignReview || startBringsChoices) {
        // Also what this device could answer without that computer.
        const settled = await attachRequesterPolicy(recipientTransport !== undefined || startBringsChoices);
        if (settled && (settled.ok || !startBringsChoices || settled.errorCode !== 'requester_account_material_unavailable')) return settled;
    }

    if (selectedProviderConnection) {
        account.assertCurrent();
        params.signal?.throwIfAborted();
        if (!params.invocation?.requesterPolicy) return failure('admission_unavailable');
        params = { ...params, invocation: { ...params.invocation, selectedProviderConnection } };
    }

    const material = codecMaterial && (telemetryRead || custody?.accountMode === 'e2ee') ? codecMaterial
        : transportMaterial ?? accountCrypto?.material;
    if (custody && !plainDeploymentRead && (custody.accountMode === 'e2ee') !== Boolean(material)) return failure('content_unavailable');
    const publicOperands = { ...operands, ...(sessionSpawnAdmission ? { sessionSpawnAdmission } : {}),
        ...(params.pluginInvocation ? { pluginInvocation: params.pluginInvocation } : {}) };
    const sessionSpawnFirstInputCreationTag = spawnInput && account.credentialAuthorityKind === 'account'
        && params.authority !== 'account_automation' && !params.pluginInvocation && !params.managedContinuation && !presetAcquisition
        ? projectPresentSessionSpawnFirstInputCreationTagV1(input, binding.requestId) : undefined;
    // Under the Account key only: a guest's or a controller's one-request key keeps the content in its own box.
    const invocationContent = params.invocation && !codecMaterial && !transportMaterial
        ? splitExternalActionInvocationContentV1(params.invocation).content : undefined;
    let sealed: ExternalActionRequestEnvelopeV2 | ReturnType<typeof ExternalActionRequestEnvelopeV1Schema.parse>;
    if (retainedRoot) sealed = retainedRoot.envelope;
    else if (resent && material) sealed = resent.envelope;
    else if (material) {
        try {
            sealed = sealExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
                binding, material, writePolicy: accountCrypto?.writePolicy ?? 'invocation', randomBytes: getRandomBytes, input,
                ...publicOperands, ...(sessionSpawnFirstInputCreationTag ? { sessionSpawnFirstInputCreationTag } : {}),
                ...(invocationContent ? { invocationContent } : {}) });
            const requestKey = codecMaterial ?? transportMaterial;
            if (params.sentRequest) params.sentRequest.sent = { binding, input, envelope: sealed, ...(requestKey ? { requestKey } : {}) };
        } catch (error) {
            if (error instanceof AccountScopedContentRootRequiredError) return failure(error.code);
            throw error;
        }
    } else sealed = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: binding.requestId, target: binding.target, input, ...publicOperands,
        ...(!encryptedRestrictedSpawn && restrictedStartValues ? { startValues: restrictedStartValues } : {}) });
    const envelope = { ...sealed, ...(params.handoffAdmission ? { handoffAdmission: params.handoffAdmission } : {}),
        ...(telemetryRead && sealed.v === 2 ? { telemetryCollectorCodec: true as const } : {}) };
    let request: unknown = envelope;
    if (custody || telemetryRead || deploymentReadCarrier) {
        if (!receivingMachineId || !('authentication' in binding)) return failure('admission_unavailable');
        // The confirmed disclosure binds the exact Run relayed here (GUARDS 16:09); the Home checks it against admission.
        const confirmedRun = params.workflowRequesterDisclosure && binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1
            ? WorkflowRunStartRequestV1Schema.safeParse(input) : undefined;
        if (confirmedRun && !confirmedRun.success) return failure('invalid_parameters');
        const mintRequest = ExternalActionExecutionAuthorizationRequestV1Schema.parse({ v: 1,
            machineId: receivingMachineId, envelope,
            ...(confirmedRun?.success && params.workflowRequesterDisclosure ? { workflowRequesterConfirmation: {
                runId: confirmedRun.data.runId,
                inputDigest: computeActionInputApprovalDigestV1(WORKFLOW_RUN_START_ACTION_ID_V1, confirmedRun.data),
                requesterDisclosure: params.workflowRequesterDisclosure,
            } } : {}),
            ...(params.deploymentReview ? { deploymentReview: params.deploymentReview } : {}),
            ...(encryptedRestrictedSpawn ? { restrictedSpawnBeforeActionSelection: params.restrictedSpawnBeforeActionSelection } : {}),
            ...(params.movesSession ? { movesSessionId: params.movesSession.sessionId } : {}),
            ...(plainRecapMove ? { startsWithoutSignIn: true as const } : {}),
            ...(params.managedContinuation ? { managedContinuation: params.managedContinuation } : {}) });
        const notLeft = await params.movesSession?.leave();
        if (notLeft) return notLeft;
        // Runs beside the Home's admission, so an own computer waits for no extra round trip.
        const ownSignInPin = custody && !foreignGuest && params.invocation && custody.accountMode === 'e2ee' && !codecMaterial && !deploymentReadCarrier
            ? settleRead(readOwnSignInExecutorKeyPin(account, receivingMachineId, params.signal, admitted?.machine)) : undefined;
        const mint = await account.request(bindExternalActionExecutionAuthorizationHttpPathV1(binding.actionId), {
            method: 'POST', headers, body: JSON.stringify(mintRequest),
            ...(params.signal ? { signal: params.signal } : {}),
        }, { includeAuth: true, retry: 'none', requestOrigin: ACTION_MINT_ORIGIN, requestTraceId: binding.requestId });
        let minted: unknown;
        try { minted = await mint.json(); } catch { return failure('admission_unavailable'); }
        account.assertCurrent();
        if (!mint.ok) {
            const refusal = ExternalActionHttpErrorSchema.safeParse(minted);
            if (!refusal.success || 'requestId' in refusal.data && refusal.data.requestId !== undefined
                && refusal.data.requestId !== envelope.requestId) return failure('admission_unavailable');
            const projected = projectExternalActionHttpFailureV1(refusal.data);
            if (params.deploymentReview && projected.errorCode === 'credential_scope_denied'
                && readRecord(projected.details).deploymentReview === 'stale') {
                return { ...failure('approval_stale'), effectAttempted: false };
            }
            return { ...projected, effectAttempted: false };
        }
        const authorization = ExternalActionExecutionAuthorizationV1Schema.safeParse(minted);
        if (!authorization.success) return failure('admission_unavailable');
        const root = authorization.data.binding;
        const signedForeign = root.custodianAccountId !== root.accountId;
        if (root.accountId !== account.accountId || root.serverIdentityId !== account.serverIdentityId
            || (transportMaterial && !plainDeploymentRead && !signedForeign && !isRestrictedDeploymentCarrierCodecV1(root))
            || (deploymentReadCarrier && !retainedRoot && accountCrypto?.kind === 'account_owner'
                && accountCrypto.writePolicy.writeRule === 'current' && signedForeign)
            || root.machineId !== receivingMachineId
            || (buildLogInstallationId !== undefined && root.installationId !== buildLogInstallationId)
            || (telemetryRead ? !root.telemetryCollectorCodec || ('telemetryCollector' in telemetryRead && !root.deploymentTelemetryRead)
                || !sameStrictJsonValue(root.deploymentReadAdmission, telemetryRead)
                : deploymentReadCarrier ? !sameStrictJsonValue(root.deploymentReadAdmission, deploymentReadCarrier)
                : !custody || root.installationId !== custody.installationId || root.custodianAccountId !== custody.custodian.accountId)
            || root.accountEncryptionMode !== (params.telemetryCollector?.accountMode ?? params.deploymentReadCarrier?.accountMode ?? custody?.accountMode)
            || !('authentication' in root)
            || root.authentication.tokenEpoch !== binding.authentication.tokenEpoch
            || !isExternalActionAuthorizationBoundToEnvelope(root, { actionId: binding.actionId,
                machineId: mintRequest.machineId, envelope: mintRequest.envelope })) return failure('admission_unavailable');
        const runInput = readRecord(params.input);
        const resumeRunId = binding.actionId === EXECUTION_RUN_SEND_ACTION_ID_V1 && runInput.resume === true
            && typeof runInput.runId === 'string' ? runInput.runId : undefined;
        const resumeReceipt = resumeRunId ? params.runResumeReceipt : undefined;
        const writeRefusal = readRestrictedDeploymentDatabaseWriteRefusalV1(root);
        if (writeRefusal) return { ...writeRefusal, effectAttempted: false };
        const { installationRecipient, ...signedAuthorization } = authorization.data;
        if (Boolean(root.restrictedSessionSpawnCodec) !== encryptedRestrictedSpawn
            || root.movesSession?.sessionId !== params.movesSession?.sessionId
            || plainRecapMove && root.restrictedTarget !== true
            || Boolean(root.restrictedReviewStartCodec) !== encryptedForeignReview
            || (reviewRun !== null || resumeReceipt || foreignGuest && custody.accountMode === 'e2ee' && startsSessionRunOnPersonsAccountV1(binding.actionId, input))
                && !startsEncryptedForeignRunV1(root)
            || encryptedRestrictedSpawn && !sameStrictJsonValue(root.restrictedSpawnBeforeActionSelection, params.restrictedSpawnBeforeActionSelection)) {
            return failure('admission_unavailable');
        }
        let restrictedSessionBirth: RestrictedSessionBirthV1 | undefined;
        let restrictedReviewBirth: Parameters<typeof sealManagedControllerActionCodecV1>[0]['restrictedReviewBirth'];
        let workflowRunBirth: Parameters<typeof sealExternalActionRequesterAccountContextV1>[0]['workflowRunBirth'];
        let workflowReplaySourceKey: Parameters<typeof sealExternalActionRequesterAccountContextV1>[0]['workflowReplaySourceKey'];
        let reviewRunKey: Parameters<typeof sealExternalActionRequesterAccountContextV1>[0]['reviewRunKey'];
        let workflowRunSources: Parameters<typeof sealExternalActionRequesterAccountContextV1>[0]['workflowRunSources'];
        let runSignIns: Parameters<typeof sealExternalActionRequesterAccountContextV1>[0]['runSignIns'];
        let startRecipient: InstallationRecipientV1 | undefined;
        // This device read its own Account mode; the signed start was already refused if the Home named another one.
        const encryptedForeignRun = foreignGuest && custody.accountMode === 'e2ee' && startsEncryptedForeignRunV1(root);
        const encryptedForeignWorkflow = foreignGuest && custody.accountMode === 'e2ee' && root.fullRequesterStart === true && !encryptedForeignRun;
        if (encryptedForeignReview || encryptedForeignWorkflow || encryptedForeignRun) {
            if (params.executorKeyPin) return failure('admission_unavailable');
            if (!installationRecipient || (encryptedForeignReview || reviewRun) && signedAuthorization.managedFiniteWake) return failure('admission_unavailable');
            const verified = await verifyRestrictedSpawnSessionRecipientV1({ binding: root, installation: installationRecipient });
            if (!verified) return failure('admission_unavailable');
            startRecipient = await loadInstallationRecipientV1(verified);
            const openReviewKey = async (id: string) => {
                const discussion = await account.openArtifactForCarriedAsk(id, params.signal);
                // The exact Review's own-purpose key is the only one this start may lend.
                if (!discussion || !isReviewArtifactHeaderV1(discussion.artifact.rawHeader, id)) return null;
                const key = ReviewRunKeyV1Schema.safeParse({ discussionId: id, reviewDataKey: encodeBase64(discussion.dataKey),
                    dataEncryptionKey: discussion.dataEncryptionKey });
                if (!key.success || !await (await account.resolveAccountEncryption(params.signal)).encryption?.decryptEncryptionKey(
                    key.data.dataEncryptionKey, { dataKeyPurpose: 'review', workClass: 'interactive' })) return null;
                account.assertCurrent();
                return key.data;
            };
            if (encryptedForeignRun) {
                try {
                    if (reviewRun && reviewDiscussionId) {
                        const key = await openReviewKey(reviewDiscussionId);
                        if (!key) return failure('review_record_unavailable');
                        reviewRunKey = key;
                    }
                    // The other computer opens none of this person's accounts, so the one this Run uses goes with the start.
                    const { readBackgroundRunSignInsInContext } = await import('@/sync/ops/connectedAccounts/lendConnectedAccounts');
                    runSignIns = await readBackgroundRunSignInsInContext(account, params.input,
                        { machineId: root.machineId, custodianAccountId: root.custodianAccountId }, params.signal);
                    const profileId = typeof runInput.launchProfileId === 'string' ? runInput.launchProfileId : undefined;
                    const secretReferenceOverlay = SecretReferenceOverlayV1Schema.safeParse(runInput.secretReferenceOverlay).data;
                    if (resumeRunId && resumeReceipt) {
                        const contentRoot = await readRunStartChoicesContentRoot(account, params.signal);
                        const choices = contentRoot ? openRunStartChoicesReceiptV1(contentRoot, { ...root, runId: resumeRunId }, resumeReceipt) : null;
                        const choice = choices?.length === 1 ? choices[0] : undefined;
                        if (choice && 'selector' in choice) {
                            const launch = await prepareForeignRunLaunch(account, choice.selector, params.signal, undefined, choice.sources);
                            if (!launch.ok) return launch;
                            runSignIns = { defaultsByAgentTargetKey: {}, accounts: [], ...runSignIns,
                                startEnvironments: [{ selection: launch.selection, values: launch.values, receipt: resumeReceipt }] };
                        }
                    } else if (binding.actionId === EXECUTION_RUN_START_ACTION_ID_V1 && (profileId || secretReferenceOverlay)) {
                        const launch = await prepareForeignRunLaunch(account, { profileId, secretReferenceOverlay }, params.signal);
                        if (!launch.ok) return launch;
                        const contentRoot = await readRunStartChoicesContentRoot(account, params.signal);
                        const receipt = contentRoot ? sealRunStartChoicesReceiptV1(contentRoot,
                            { ...root, runId: deriveExecutionRunIdFromActionRequestId(root.requestId) },
                            [{ selector: launch.selection, sources: launch.sources }], getRandomBytes) : undefined;
                        runSignIns = { defaultsByAgentTargetKey: {}, accounts: [], ...runSignIns,
                            startEnvironments: [{ selection: launch.selection, values: launch.values, ...(receipt ? { receipt } : {}),
                                ...(launch.launchProfile ? { launchProfile: launch.launchProfile } : {}) }] };
                    }
                    account.assertCurrent();
                } catch (error) {
                    if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                    return parseActionExecuteFailure(error) ?? failure('requester_account_material_unavailable');
                }
            } else try {
                const { material: { contentRoot } } = await resolveActionAccountOwnerCrypto(
                    account, params.signal, 'fresh-authority', undefined, { includeContentRoot: true },
                );
                if (!contentRoot) return failure('requester_account_material_unavailable');
                const dataKey = restrictedSessionDataKey ?? getRandomBytes(32);
                const dataEncryptionKey = encodeBase64(sealOwnResourceDataKeyEnvelopeV1({ purpose: encryptedForeignReview ? resolveArtifactDataKeyPurposeV1(REVIEW_ARTIFACT_KIND_V1) : 'workflow-run',
                    contentRoot, dataKey, randomBytes: getRandomBytes }));
                if (encryptedForeignReview) restrictedReviewBirth = { reviewDataKey: encodeBase64(dataKey), dataEncryptionKey };
                else {
                    // The other computer opens neither this person's Settings nor their saved Workflows, so this start brings both.
                    if (!confirmedRun?.success) return failure('invalid_parameters');
                    const replay = readWorkflowFullReplayRequestV1(confirmedRun.data.source);
                    const openReplay = async () => {
                        if (!replay || replay.runId === confirmedRun.data.runId) return undefined;
                        const { createWorkflowRunAccountStorage } = await import('./automations/apiWorkflowRunStorage');
                        const { prepareOwnedWorkflowReplaySourceV1 } = await import('@happier-dev/protocol/actions/executor/workflowRunActions');
                        return await prepareOwnedWorkflowReplaySourceV1({
                            accountId: account.accountId, runId: replay.runId, targetMachineId: root.machineId, request: confirmedRun.data,
                            storage: createWorkflowRunAccountStorage(account),
                            encryption: { witness: { mode: 'e2ee' }, material: createAccountScopedCryptoMaterialSnapshotV1({
                                accountEncryptionMode: 'e2ee', material: { type: 'contentRoot', contentRoot },
                            }) },
                            openOwnerKey: async envelope => (await (await account.resolveAccountEncryption(params.signal)).encryption
                                ?.decryptEncryptionKey(encodeBase64(envelope), {
                                    dataKeyPurpose: 'workflow-run', workClass: 'interactive', signal: params.signal,
                                })) ?? null,
                            signal: params.signal,
                        });
                    };
                    const replaySource = await openReplay();
                    workflowReplaySourceKey = replaySource?.key;
                    const reviewKey = reviewDiscussionId ? await openReviewKey(reviewDiscussionId) : undefined;
                    if (reviewDiscussionId && !reviewKey) return { ...failure('review_record_unavailable'), effectAttempted: false };
                    requesterSettings ??= settingsParse((await readExternalActionRequesterSettingsSnapshot(account, params.signal)).raw);
                    workflowRunSources = replay ? [] : await readWorkflowRunSavedSourcesV1(confirmedRun.data.source,
                        artifactId => account.workflowArtifacts.read(artifactId, { signal: params.signal, prepareRecipientKeys: false }), account.accountId);
                    const sources = { request: confirmedRun.data, savedSources: workflowRunSources };
                    const launchProfiles = new Map<string, RestrictedStartLaunchProfileV1>();
                    const startEnvironments: RunStartEnvironmentV1[] = [];
                    const cache = new Map<string, ReturnType<typeof readForeignRunLaunchProfile>>();
                    const replacements = replaySource && replay?.intent === 'another_round' && replay.reviewers
                        ? Object.values(replay.reviewers).map(reviewer => ReviewReviewerChangeV1Schema.parse(reviewer)) : [];
                    const originalChoices = replay?.intent === 'another_round' && !replacements.length
                        && reviewDiscussionId && replaySource?.startChoicesReceipt
                        ? openRunStartChoicesReceiptV1(contentRoot, { ...root, runId: replay.runId }, replaySource.startChoicesReceipt)
                        : null;
                    const receivedReview = originalChoices?.find(choice => 'reviewId' in choice);
                    const originalReview = receivedReview?.reviewId === reviewDiscussionId ? receivedReview : undefined;
                    const selections = replay ? replacements.flatMap(({ launchProfileId, secretReferenceOverlay }) =>
                        launchProfileId || secretReferenceOverlay ? [{ profileId: launchProfileId, secretReferenceOverlay }] : [])
                        : readWorkflowRunLaunchSelectionsV1(sources);
                    const launchChoices: RunStartChoiceV1[] = [];
                    const selectedLaunches = originalReview
                        ? (originalChoices ?? []).filter(choice => 'selector' in choice)
                        : selections.map(selector => ({ selector, sources: undefined }));
                    for (const { selector, sources: expectedSources } of selectedLaunches) {
                        const launch = await prepareForeignRunLaunch(account, selector, params.signal, cache, expectedSources);
                        if (!launch.ok) return launch;
                        launchChoices.push({ selector: launch.selection, sources: launch.sources });
                        if (launch.launchProfile) launchProfiles.set(launch.launchProfile.id, launch.launchProfile);
                        if (Object.keys(launch.values).length) startEnvironments.push({ selection: launch.selection, values: launch.values });
                    }
                    // A step starts when this device is no longer there, so its Roles and connected accounts go with the start.
                    const { readWorkflowRunSignInsInContext } = await import('@/sync/ops/connectedAccounts/lendConnectedAccounts');
                    const selectedProfiles = [...launchProfiles.values()];
                    const choices = { ...sources, request: replay ? { source: replacements } : sources.request, launchProfiles: selectedProfiles };
                    const selectedNeeds = readWorkflowRunSignInNeedsV1(choices);
                    const replayNeeds = originalReview ? {
                        agentTargets: new Map(originalReview.agentTargets.map(target => [buildBackendTargetKeyV2(target), target])),
                        connectedServices: originalReview.connectedServices,
                        providerConnectionIds: new Set(originalReview.providerConnectionIds),
                        roleIds: new Set(originalReview.roleIds),
                    } : undefined;
                    const roles = await readUiRequesterRoles(account, params.signal, (replayNeeds ?? selectedNeeds).roleIds);
                    const needs = replayNeeds ?? (replay ? selectedNeeds : readWorkflowRunSignInNeedsV1({ ...choices, roles }));
                    const lentSignIns = !replay || originalReview || replacements.length
                        ? await readWorkflowRunSignInsInContext(account, needs,
                            { machineId: root.machineId, custodianAccountId: root.custodianAccountId }, params.signal)
                        : undefined;
                    const signIns = startEnvironments.length
                        ? { defaultsByAgentTargetKey: {}, accounts: [], ...lentSignIns,
                            startEnvironments: await sealWorkflowStartEnvironmentsV1({ environments: startEnvironments,
                                scope: { homeId: root.serverIdentityId, accountId: account.accountId, runId: confirmedRun.data.runId,
                                    installationId: root.installationId },
                                recipientXWingPublicKey: startRecipient.installationXWing.publicKey, randomBytes: getRandomBytes }) }
                        : lentSignIns;
                    // Their conditions are sealed for this person's devices, and the rules run before every step's Session.
                    const { readOwnSessionStartRulesInContext } = await import('@/sync/ops/actions/actionAutomations');
                    const sessionStartRules = await readOwnSessionStartRulesInContext(account, params.signal);
                    // That computer already holds these Sessions; without their key this Run could not write to them.
                    const namedSessionIds = replay ? replaySource?.namedSessionIds ?? [] : readWorkflowRunNamedSessionIdsV1(sources);
                    const { readOwnSessionKeysOnMachine } = await import('./session/sessionDataKeyEnvelopesApi');
                    const namedSessions = namedSessionIds.length === 0 ? [] : await runWithServerRequestAuthorityForServerAccountScope({
                        scope: account.accountLifetime.scope, activeRequest: account.request,
                    }, authority => readOwnSessionKeysOnMachine({ authority, sessionIds: namedSessionIds, machineId: root.machineId,
                        signal: params.signal, assertCurrent: account.assertCurrent }));
                    const project = params.workflowPlacement?.workflowPreparation.project;
                    const projectFolder = project?.machineId === root.machineId ? { machineId: root.machineId, path: project.directory } : undefined;
                    const { readUiStartSkillRules } = await import('@/sync/ops/actions/readUiStartSkillRules');
                    const skillRules = readUiStartSkillRules(account, root.machineId, params.signal);
                    const { agentTargets } = replay && !replayNeeds ? readWorkflowRunSignInNeedsV1({ ...choices, roles }) : needs;
                    const [skills, promptsIncomplete] = await Promise.all([
                        Promise.all((agentTargets.size ? [...agentTargets.values()] : [undefined]).map(agentTarget => selectStartSkills({
                            spawnInput: { agentTarget, ...(projectFolder ? { directory: { kind: 'path', path: projectFolder.path } } : {}) },
                            readSkillRules: () => skillRules,
                        }))),
                        prepareRestrictedStartPromptsV1({ ...createUiStartPromptPorts(account, params.signal), projectFolder })
                            .then(prompts => prompts !== undefined, () => true),
                    ]);
                    params.signal?.throwIfAborted();
                    const startChoicesReceipt = reviewDiscussionId && (!replay || originalReview)
                        ? sealRunStartChoicesReceiptV1(contentRoot, { ...root, runId: confirmedRun.data.runId }, [...launchChoices, {
                            reviewId: reviewDiscussionId, agentTargets: [...agentTargets.values()], connectedServices: [...needs.connectedServices],
                            providerConnectionIds: [...needs.providerConnectionIds], roleIds: [...needs.roleIds],
                        }], getRandomBytes)
                        : undefined;
                    workflowRunBirth = { runDataKey: encodeBase64(dataKey), dataEncryptionKey,
                        ...(startChoicesReceipt ? { startChoicesReceipt } : {}),
                        launchFacts: { ...projectWorkflowMaterializationLaunchFacts(requesterSettings),
                            ...(skills.some(result => result.incomplete || result.selected.some(({ skillId }) =>
                                !FIRST_PARTY_SKILLS_V1.some(bundled => bundled.skillId === skillId))) ? { skillsIncomplete: true } : {}),
                            ...(promptsIncomplete ? { promptsIncomplete: true } : {}) },
                        roles, ...(signIns ? { signIns } : {}),
                        ...(launchProfiles.size ? { launchProfiles: choices.launchProfiles } : {}),
                        ...(reviewKey ? { reviewKey } : {}),
                        ...(sessionStartRules.length > 0 ? { sessionStartRules } : {}),
                        ...(namedSessions.length > 0 ? { namedSessions: namedSessions.map(named => ({ sessionId: named.sessionId,
                            dataKey: encodeBase64(named.dataKey) })) } : {}),
                        // Its steps ask this person under a key that only their own devices derive again.
                        questionKey: encodeBase64(deriveWorkflowRunQuestionKeyV1(contentRoot,
                            { homeId: root.serverIdentityId, runId: confirmedRun.data.runId })) };
                    account.assertCurrent();
                }
            } catch (error) {
                if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                return parseActionExecuteFailure(error) ?? failure(error instanceof AccountScopedContentRootRequiredError
                    ? error.code : 'requester_account_material_unavailable');
            }
        }
        if (foreignSessionSpawn) {
            if (!installationRecipient || installationRecipient.installationId !== root.installationId
                || signedAuthorization.managedFiniteWake) return failure('admission_unavailable');
            spawnAuthorization = authorization.data;
            if (encryptedRestrictedSpawn) {
                const verified = await verifyRestrictedSpawnSessionRecipientV1({ binding: root, installation: installationRecipient });
                if (!verified || !spawnInput?.directory) return failure('admission_unavailable');
                startRecipient = await loadInstallationRecipientV1(verified);
                try {
                    // The Account write policy selects the metadata format independently of the Session key wrap.
                    const { material: ownerMaterial, writePolicy } = await resolveActionAccountOwnerCrypto(
                        account, params.signal, 'fresh-authority', undefined, { includeContentRoot: true });
                    const contentRoot = ownerMaterial.contentRoot;
                    if (!contentRoot) return failure('requester_account_material_unavailable');
                    if (spawnInput.identity?.bot?.kind === 'bot' && spawnInput.memoryEnabled === undefined
                        && !params.movesSession && !params.copiesSession) {
                        requesterSettings ??= await account.readSettings();
                    }
                    const projection = createSessionOwnerMetadataV1({ metadata: { ...buildScopedSessionBirthMetadata(root.machineId, {
                        ...spawnInput, directory: spawnInput.directory, initialSessionRolesV1: params.invocation?.admittedSessionRolesV1,
                        ...(requesterSettings ? { accountSettings: requesterSettings } : {}),
                    }),
                        // Every pool is one account by now. The person's own devices read here which accounts to lend again.
                        ...(spawnInput.connectedServices ? { connectedServices: spawnInput.connectedServices } : {}),
                        ...params.copiesSession?.ownerMetadata } });
                    if (!projection.ok) return failure('invalid_parameters');
                    const sealOwnKey = async (dataKey: Uint8Array) =>
                        sealOwnResourceDataKeyEnvelopeV1({ purpose: 'session', contentRoot, dataKey, randomBytes: getRandomBytes });
                    const moved = params.movesSession;
                    const movedDataKey = moved?.dataKey;
                    const key = moved ? movedDataKey && { mode: 'e2ee' as const, dataKey: movedDataKey, dataEncryptionKey: encodeBase64(await sealOwnKey(movedDataKey)) }
                        : await createResourceDataKey({ mode: 'e2ee', encryptDataEncryptionKey: sealOwnKey });
                    if (key?.mode !== 'e2ee') return failure('requester_account_material_unavailable');
                    restrictedSessionDataKey = key.dataKey;
                    const sessionId = moved?.sessionId ?? deriveScopedStartSessionIdV1({ homeId: root.serverIdentityId,
                        accountId: root.accountId, machineId: root.machineId, requestId: root.requestId });
                    const projectedSecrets = projectSessionSentSecretsV1({ machineId: root.machineId, installationId: installationRecipient.installationId },
                        spawnInput.secretReferenceOverlay, listRestrictedStartProviderSessionGrantsV1(restrictedStartValues?.provider));
                    const sentSecrets = moved && !projectedSecrets?.resourceIds.length ? undefined : projectedSecrets;
                    if (sentSecrets) moved?.onSecretsSent?.(sentSecrets);
                    const scopedInstallation = !moved
                        ? { machineId: verified.expected.machineId, installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(startRecipient.installationPublicKey) }
                        : undefined;
                    restrictedSessionBirth = {
                        sessionId, sessionDataKey: encodeBase64(key.dataKey), dataEncryptionKey: key.dataEncryptionKey,
                        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ material: ownerMaterial, writePolicy,
                            ownerMetadata: { ...projection.ownerMetadata, sessionId, ...(sentSecrets ? { sentSecrets } : {}),
                                ...(scopedInstallation ? { scopedInstallation } : {}) }, randomBytes: getRandomBytes }),
                        // With Full access the Session acts at the Home as this person, so the sign-in made for that Machine lies in the same box as its key.
                        ...(root.sealsRequesterSignIn ? { credentials: await prepareRequesterAccountCredentials(account,
                            { machineId: root.machineId, ownMachine: false }, params.signal) } : {}),
                    };
                    // That Machine can't open this Account, so its Agent can use only the Roles this start brings:
                    // all of them beside the sign-in, else the one this Session starts with.
                    if (root.sealsRequesterSignIn || spawnInput.roleId) restrictedStartValues = { ...restrictedStartValues,
                        roles: await readUiRequesterRoles(account, params.signal, root.sealsRequesterSignIn ? undefined : spawnInput.roleId) };
                } catch (error) {
                    if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                    return parseActionExecuteFailure(error) ?? failure('requester_account_material_unavailable');
                }
            }
            if (!spawnInput) return failure('admission_unavailable');
            // Each account picked for this start, read once as this person and cut to what its mode may lend,
            // before anything starts on the other Machine.
            const picked = readRestrictedSpawnConnectedServiceSelectionV1({ connectedServices: spawnInput.connectedServices });
            if (!picked) return failure('invalid_parameters');
            const { lendConnectedAccountsInContext } = await import('@/sync/ops/connectedAccounts/lendConnectedAccounts');
            for (const { account: { service, accountId }, result: lent } of await lendConnectedAccountsInContext(account,
                picked.map(({ credential }) => credential), params.signal)) {
                if (!lent.ok) return failure(lent.code);
                const { content } = lent;
                lentConnectedServices.push({ credential: { kind: 'connectedService', service, accountId }, open: async () => content });
            }
            const pickedTeam = readRestrictedSpawnTeamSelectionV1({ connectedServices: spawnInput.connectedServices,
                teamCredentialBindings: spawnInput.teamCredentialBindings, modelSelection: spawnInput.modelSelection });
            if (!pickedTeam) return failure('invalid_parameters');
            teamPicks.push(...pickedTeam);
        }
        let executionAuthorization = signedAuthorization;
        if (root.deploymentCandidatePublication && !root.deploymentCandidatePublication.reviewed) {
            candidateAuthorization = executionAuthorization.token;
            params.onDeploymentCandidateAuthorized?.(candidateAuthorization);
        }
        const readSignInPin = async (machineId: string, own: boolean) => {
            if (!own || root.accountEncryptionMode !== 'e2ee') return readOpenedExecutorKeyPin(account, machineId);
            const read = machineId === receivingMachineId ? await ownSignInPin : undefined;
            if (read && !read.ok) throw read.error;
            return read ? read.value : await readOwnSignInExecutorKeyPin(account, machineId, params.signal);
        };
        const wake = executionAuthorization.managedFiniteWake;
        const readRecipient = async () => startRecipient ?? await readAuthorizationRecipientV1(authorization.data);
        if (wake) {
            // Home admitted the guest's exact installed controller and its keys.
            // Guest Use does not require a separate grant on that controller.
            if (!wake.target.controller) return failure('admission_unavailable');
        }
        const wakeDisclosure = wake?.requesterCredentialDisclosure;
        const workflowDisclosure = params.workflowPlacement && foreignGuest ? custody?.custodian : undefined;
        const restrictedDeploymentCarrier = isRestrictedDeploymentCarrierCodecV1(root);
        const deploymentReadDisclosure = deploymentReadCarrier && signedForeign && !restrictedDeploymentCarrier;
        // Account automation has no person's sign-in to carry to another person's Machine.
        if ((wakeDisclosure || workflowDisclosure || deploymentReadDisclosure) && (params.authority === 'account_automation'
            || (workflowDisclosure || deploymentReadDisclosure) && params.invocation?.authority === 'account_automation')) {
            return failure('requester_account_material_unavailable');
        }
        // A Team Preset's start on such a controller sends no sign-in: its invocation carries this person's Action
        // settings, captured Session defaults and references to secrets. Only the signed admission names one.
        const controllerCodecMaterial = codecMaterial
            ?? (restrictedDeploymentCarrier ? transportMaterial
                : isDelegatedPresetStartV1(root) ? { type: 'dataKey' as const, machineKey: getRandomBytes(32) } : undefined);
        const managedControllerCodec = restrictedDeploymentCarrier || encryptedRestrictedSpawn || encryptedForeignReview || root.telemetryCollectorCodec === true
            || foreignGuest && (isManagedControllerCodecActionV1(root) || isDelegatedPresetStartV1(root));
        if (managedControllerCodec !== Boolean(controllerCodecMaterial)) return failure('admission_unavailable');
        if (managedControllerCodec && controllerCodecMaterial) {
            if (!wake && !startRecipient && !installationRecipient) {
                return { ...failure('daemon_upgrade_required'), effectAttempted: false };
            }
            const recipient = await readRecipient();
            if (!recipient || wake) return failure('admission_unavailable');
            if (isDelegatedPresetStartV1(root) || restrictedDeploymentCarrier && binding.actionId === ACTION_INVOKE_ACTION_ID_V1) {
                const refused = await attachRequesterPolicy(true, restrictedDeploymentCarrier);
                if (refused) return refused;
            }
            try {
                // The sealing owner refuses a Home-delivered key its Environment content does not pin.
                const requiresPin = telemetryRead && isTelemetryCollectorKeyPinRequiredV1(root);
                const collectorKeyPins = requiresPin && 'telemetryCollector' in telemetryRead
                    ? await readAccountTelemetryCollectorKeyPins(account, telemetryRead.telemetryCollector.environmentIds, params.signal,
                        readTelemetryEnvironmentContentV1(root)) : undefined;
                const savedHealthWatcherPin = requiresPin && 'savedHealthWatcher' in telemetryRead
                    ? await readAccountSavedHealthWatcherKeyPin(account, { environmentId: telemetryRead.savedHealthWatcher.environmentId,
                        machineId: root.machineId, installationId: root.installationId }, params.signal)
                    : undefined;
                account.assertCurrent();
                executionAuthorization = sealManagedControllerActionCodecV1({ authorization: executionAuthorization,
                    material: controllerCodecMaterial, ...recipient, randomBytes: getRandomBytes,
                    ...await prepareSyncRows(),
                    executorKeyPin: restrictedDeploymentCarrier && !signedForeign
                        ? await readSignInPin(root.machineId, true)
                        : readOpenedExecutorKeyPin(account, root.machineId) ?? (encryptedForeignReview ? null : undefined),
                    ...(collectorKeyPins ? { collectorKeyPins } : {}),
                    ...(savedHealthWatcherPin ? { savedHealthWatcherPin } : {}),
                    ...(restrictedSessionBirth ? { restrictedSessionBirth } : {}),
                    ...(restrictedReviewBirth ? { restrictedReviewBirth } : {}),
                    ...(restrictedStartValues ? { startValues: restrictedStartValues } : {}),
                    ...(params.invocation ? { invocation: params.invocation } : {}) });
            } catch (error) {
                await settleSync({ ...failure('cancelled'), effectAttempted: false });
                const refused = parseActionExecuteFailure(error);
                if (refused) return refused;
                throw error;
            }
        } else if (plainDeploymentRead && transportMaterial && !signedForeign && !params.invocation) {
            const recipient = await readRecipient();
            if (!recipient) return failure('admission_unavailable');
            executionAuthorization = sealExternalActionOwnInstallationInvocationV1({ authorization: executionAuthorization,
                invocationSecret: transportMaterial.machineKey, randomBytes: getRandomBytes, ...recipient });
        } else if ((deploymentReadCarrier || plainDeploymentRead)
            && (buildLogInstallationId === undefined || params.invocation || signedForeign)) {
            const credentialRefusal = readRestrictedRequesterAccountRefusalV1(root, 'account_credentials');
            if (credentialRefusal) return credentialRefusal;
            if (plainDeploymentRead && signedForeign && binding.actionId === ACTION_INVOKE_ACTION_ID_V1) {
                const refused = await attachRequesterPolicy(true, true);
                if (refused) return refused;
            }
            const recipient = await readRecipient();
            if (!recipient) return failure('admission_unavailable');
            try {
                const credentials = await prepareRequesterAccountCredentials(account, { machineId: executionAuthorization.binding.machineId,
                    ownMachine: root.custodianAccountId === account.accountId }, params.signal);
                params.signal?.throwIfAborted();
                executionAuthorization = sealExternalActionRequesterAccountContextV1({ authorization: executionAuthorization,
                    credentials, purpose: { kind: 'external_action' }, ...(transportMaterial ? { transportMaterial } : {}),
                    ...recipient, randomBytes: getRandomBytes,
                    ...(root.custodianAccountId === account.accountId ? { accountProofKeys: resolveAccountProofKeys(account.credentials) } : {}),
                    executorKeyPin: await readSignInPin(executionAuthorization.binding.machineId, root.custodianAccountId === account.accountId),
                    ...(params.invocation ? { invocation: params.invocation } : {}) });
            } catch (error) {
                if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                const refused = parseActionExecuteFailure(error);
                if (refused) return refused;
                throw error;
            }
            if (root.custodianAccountId !== account.accountId) {
                tellRequesterMachineUseOnce(account, binding.serverIdentityId, receivingMachineId);
            }
        } else if (savedProviderDescribe && recipientTransport && custody) {
            const refusal = readRestrictedRequesterAccountRefusalV1(root, 'account_credentials');
            if (refusal) return refusal;
            let invocation = params.invocation;
            if (!invocation?.requesterPolicy) return failure('requester_account_material_unavailable');
            const recipient = await readRecipient();
            if (!recipient) return failure('content_unavailable');
            try {
                params.signal?.throwIfAborted();
                if (readLocalProviderDescribe) {
                    const { identity } = recipientTransport;
                    if (!identity) return failure('requester_account_material_unavailable');
                    const catalog = await readLocalProviderDescribeCatalog(account, identity, params.signal);
                    if (catalog.status !== 'ready') return { ...failure('provider_catalog_unavailable'),
                        details: { status: catalog.status, ...(catalog.status === 'unavailable' ? { reason: catalog.reason } : {}) } };
                    invocation = attachSavedProviderDescribeV1(invocation, catalog.catalog, savedProviderDescribe);
                }
            } catch (error) {
                if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                return parseActionExecuteFailure(error) ?? failure('requester_account_material_unavailable');
            }
            try {
                executionAuthorization = sealManagedControllerActionCodecV1({ authorization: executionAuthorization,
                    material: recipientTransport.material, invocation, ...recipient,
                    executorKeyPin: readOpenedExecutorKeyPin(account, executionAuthorization.binding.machineId),
                    randomBytes: getRandomBytes });
            } catch (error) {
                const refused = parseActionExecuteFailure(error);
                if (refused) return refused;
                throw error;
            }
        } else if (!foreignSessionSpawn && custody && (foreignGuest || wake || params.invocation)) {
            // The Home admitted it, but this work needs Account content there and no Account key leaves this device.
            if (foreignGuest && custody.accountMode === 'e2ee' && readsAccountContentOnMachineV1(binding.actionId)) {
                const identity = recipientTransport ? recipientTransport.identity
                    : (await readActionAccountWriteAuthority(account, params.signal, 'identity')).identity;
                const refusal = readSessionMachineEncryptionRefusal({ actorAccountId: account.accountId,
                    custodianAccountId: custody.custodian.accountId, accountEncryptionMode: custody.accountMode,
                    enrolled: hasSessionMachineAccountEnrollment(identity), scopedStart: workflowRunBirth !== undefined || encryptedForeignRun });
                if (refusal) return refusal;
            }
            const recipient = foreignGuest || params.invocation ? await readRecipient() : undefined;
            if (recipient === null) return failure('content_unavailable');
            try {
                // The installation sealer refuses a Home-delivered key that this Account's opened Machine content does not pin.
                if (recipient) {
                    // Where nothing takes the sign-in, the Home makes none and the person's device list names none.
                    const refusal = readRestrictedRequesterAccountRefusalV1(root, 'account_credentials');
                    if (refusal) return refusal;
                    const credentials = await prepareRequesterAccountCredentials(account,
                        { machineId: executionAuthorization.binding.machineId, ownMachine: !foreignGuest }, params.signal);
                    params.signal?.throwIfAborted();
                    executionAuthorization = sealExternalActionRequesterAccountContextV1({ authorization: executionAuthorization,
                        credentials, purpose: { kind: 'external_action' }, ...(transportMaterial ? { transportMaterial } : {}),
                        ...(workflowRunBirth ? { workflowRunBirth } : {}), ...(workflowRunSources ? { workflowRunSources } : {}), ...(runSignIns ? { runSignIns } : {}),
                        ...(workflowReplaySourceKey ? { workflowReplaySourceKey } : {}),
                        ...(reviewRunKey ? { reviewRunKey } : {}),
                        ...(params.secretAnswer ? { secretAnswer: params.secretAnswer } : {}),
                        ...await prepareSyncRows(),
                        ...recipient, randomBytes: getRandomBytes,
                        executorKeyPin: params.executorKeyPin ?? await readSignInPin(executionAuthorization.binding.machineId, !foreignGuest),
                        ...(foreignGuest ? {} : { accountProofKeys: resolveAccountProofKeys(account.credentials,
                            custody.accountMode === 'plain' && isEncryptedSessionHere(account, spawnInput?.sourceContext?.sourceSessionId)
                                ? 'historical' : 'active') }),
                        ...(params.invocation ? { invocation: params.invocation } : {}) });
                }
                if (wake?.target.controller) {
                    const controllerMachineId = wake.target.controller.machineId;
                    const ownController = readManagedFiniteWakeControllerOwnerAccountIdV1(executionAuthorization) === account.accountId;
                    const credentials = await prepareRequesterAccountCredentials(account,
                        { machineId: controllerMachineId, ownMachine: ownController }, params.signal);
                    params.signal?.throwIfAborted();
                    executionAuthorization = sealExternalActionRequesterAccountContextV1({ authorization: executionAuthorization,
                        credentials, purpose: { kind: 'managed_finite_wake', target: wake.target },
                        ...await loadInstallationKeysV1(wake), randomBytes: getRandomBytes,
                        ...(wakeDisclosure ? {} : { accountProofKeys: resolveAccountProofKeys(account.credentials) }),
                        executorKeyPin: await readSignInPin(controllerMachineId, ownController),
                        ...(params.invocation ? { invocation: params.invocation } : {}) });
                }
            } catch (error) {
                // Nothing left this device, so a link it already wrote down is taken back.
                await settleSync({ ...failure('cancelled'), effectAttempted: false });
                if (params.signal?.aborted || isActionAccountScopeChangedError(error)) throw error;
                const refused = parseActionExecuteFailure(error);
                if (refused) return refused;
                throw error;
            }
            if (foreignGuest) tellRequesterMachineUseOnce(
                account, binding.serverIdentityId, receivingMachineId,
            );
            if (wakeDisclosure && wake?.target.controller) {
                tellRequesterMachineUseOnce(account, binding.serverIdentityId, wake.target.controller.machineId);
            }
        }
        // Relay only the admitted envelope and authorization. Mint-only operands have already
        // served their request and would be rejected if carried into the relay.
        request = { v: 1, machineId: mintRequest.machineId, envelope: mintRequest.envelope, executionAuthorization } satisfies ExternalActionExecutionAuthorizationRequestV1;
        account.assertCurrent();
        params.signal?.throwIfAborted();
    }
    if (params.onHostResourceFrame && binding.target.kind === 'machine') {
        const receive = params.onHostResourceFrame;
        const machineId = binding.target.machineId;
        return await withActionAccountRequestSignal(account, params.signal, signal =>
            runWithServerRequestAuthorityForServerAccountScope<ActionExecuteResult>({ scope: account.accountLifetime.scope,
                activeRequest: account.request, ...(signal ? { signal } : {}) }, async authority => {
                const socket = await createEphemeralServerSocketClient({
                    ...createScopedSocketConnectParams(authority.context, authority.transferCarrierCustody), ...(signal ? { signal } : {}),
                });
                try {
                    account.assertCurrent();
                    const final = await callSocketRpc<unknown>({ origin: uiRequestOrigin(ACTION_REQUEST_ORIGIN, binding.requestId), socket, randomBytes: getRandomBytes,
                        target: { kind: 'machine', id: machineId }, method: RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW,
                        params: request, content: { mode: 'plain' }, timeoutMs: null, signal,
                        onContinuation: async raw => {
                            account.assertCurrent();
                            signal?.throwIfAborted();
                            const result = readSuccessfulResponse(raw);
                            if (!result.ok) throw new Error(result.errorCode);
                            receive(result.result);
                            return null;
                        } });
                    return readSuccessfulResponse(final);
                } catch (error) {
                    signal?.throwIfAborted();
                    return failure(readRpcErrorCode(error) ?? 'target_unavailable');
                } finally { socket.disconnect(); }
            }));
    }
    const retainsEffectReceipt = isActionEffectResult(getActionSpec(ActionIdSchema.parse(binding.actionId)).sideEffectClass);
    const path = `/v1/actions/${binding.actionId}`;
    const body = JSON.stringify(request);
    const initial = await settleSync(await issue(account, params.signal, params.onTransportIssued));
    const recovery = params.responseRecovery;
    if (recovery && !initial.ok && isActionOutcomeUnknownErrorCodeV1(initial.errorCode)) {
        const artifactId = deriveAccountScopedArtifactIdV1(binding.accountId, deriveApprovalRequestSourceIdFromIdentityV1({
            homeId: binding.serverIdentityId, accountId: binding.accountId, requesterId: binding.accountId,
            requestId: binding.requestId, actionId: binding.actionId, target: binding.target,
        }));
        recovery.resume = async ports => {
            const current = ports.account;
            current.assertCurrent();
            ports.signal?.throwIfAborted();
            if (current.accountId !== binding.accountId || current.serverIdentityId !== binding.serverIdentityId
                || current.credentialAuthorityKind !== 'account') return failure('action_account_scope_changed');
            // A lost response is no evidence that Home missed the press. Recover
            // the exact admitted Ask or native result before rejoining its request.
            const admitted = await ports.readApproval(artifactId, binding.requestId);
            if (admitted) return settleSync(await publishAcceptedSpawn(admitted, current, ports.signal));
            if (binding.target.kind === 'machine' && ports.readOperation) {
                const recorded = await ports.readOperation(binding.target.machineId, binding.requestId, initial);
                if (recorded !== initial) return settleSync(await publishAcceptedSpawn(recorded, current, ports.signal));
            }
            current.assertCurrent();
            ports.signal?.throwIfAborted();
            if (candidateAuthorization) ports.onDeploymentCandidateAuthorized?.(candidateAuthorization);
            return settleSync(await issue(current, ports.signal));
        };
    }
    return initial;

    async function publishAcceptedSpawn(result: ActionExecuteResult, current: LazyActionAccountContext, signal?: AbortSignal): Promise<ActionExecuteResult> {
        const authorization = spawnAuthorization;
        const installation = authorization?.installationRecipient;
        if (!authorization || !installation || !result.ok) return result;
        const receipt = SessionSpawnNewResultV1Schema.safeParse(result.result);
        if (!receipt.success || receipt.data.type !== 'pending' || receipt.data.outcome !== 'accepted' || !receipt.data.sessionId) return result;
        const { sessionId } = receipt.data;
        try {
            await withActionAccountRequestSignal(current, signal, async publishSignal => {
                current.assertCurrent();
                publishSignal?.throwIfAborted();
                const overlay = spawnInput?.secretReferenceOverlay;
                const selection = overlay ? readRestrictedSpawnSavedSecretSelectionV1(overlay) : [];
                if (!selection) throw new Error('Expected revision-pinned Saved Secrets for the installed Session');
                const values = startSecrets;
                const skills = startSkills;
                const project = startProject;
                await publishRestrictedSpawnSessionV1({
                    authorization, installation, sessionId,
                    dataKey: restrictedSessionDataKey, createSessionCipher: createSessionDataKeyCipher, randomBytes: getRandomBytes,
                    checkCurrent: () => { current.assertCurrent(); publishSignal?.throwIfAborted(); },
                    teamCredentialBindings: teamPicks.map(({ pick }) => pick),
                    selected: [...selection.map(({ ref, credential }) => ({ credential, open: async () => {
                        const revision = credential.resourceRevision;
                        const material = await readSavedSecretReferenceInContext(current, ref, publishSignal,
                            { expectedRevision: revision, requireManage: false });
                        return material.ok && material.revision === revision ? { kind: 'savedSecret' as const, value: material.value } : null;
                    } })), ...(values ? [{ credential: { kind: 'startEnvironment' as const },
                        open: async () => ({ kind: 'startEnvironment' as const, values }) }] : []),
                    ...(skills ? [{ credential: { kind: 'startSkills' as const },
                        open: async () => ({ kind: 'startSkills' as const, skills: [...skills] }) }] : []),
                    ...(project ? [{ credential: { kind: 'startProject' as const },
                        open: async () => ({ kind: 'startProject' as const, project }) }] : []),
                    ...lentConnectedServices, ...teamPicks.flatMap(({ direct }) => direct ? [direct] : []).map(({ credential, use }) => ({ credential, open: async () => {
                        const teamMaterial = createUiTeamDirectMaterialClient({ request: current.request, readOwnerMaterial: async () =>
                            // The Team seals to this Account's newest key even while one of its older computers still keeps it on the older writing format.
                            (await resolveActionAccountOwnerCrypto(current, publishSignal, 'fresh-authority', undefined, { includeContentRoot: true })).material });
                        const opened = await teamMaterial.open({ teamId: credential.teamId, resourceId: credential.resourceId,
                            consumer: { kind: 'session' as const, sessionId }, ...use,
                            ...(publishSignal ? { signal: publishSignal } : {}) });
                        if (opened.ok) return { kind: 'teamCredential' as const, payload: opened.payload };
                        throw new PluginError({ code: 'operationError' in opened ? opened.operationError.error : teamCredentialRefusalCodeV1(opened.reason),
                            message: 'Shared credential material is unavailable' });
                    } }))],
                    request: async (method, path, body, publicationHeaders) => {
                        const response = await current.request(path, { method, headers: { ...headers, ...publicationHeaders },
                            body: JSON.stringify(body), signal: publishSignal }, { includeAuth: true, retry: 'none' });
                        const responseBody: unknown = await response.json();
                        return { status: response.status, ok: response.ok, body: responseBody };
                    },
                });
            });
            return result;
        } catch (error) {
            if (isActionAccountScopeChangedError(error)) return failure('action_account_scope_changed');
            signal?.throwIfAborted();
            const publicationFailure = projectRestrictedSpawnPublicationFailureV1(error, sessionId);
            if (!isActionOutcomeUnknownErrorCodeV1(publicationFailure.errorCode)) return publicationFailure;
            return withActionFailureDiagnostic(publicationFailure,
                { phase: 'external_action.session_birth.publish', causeKind: 'incomplete', error });
        }
    }

    async function issue(current: LazyActionAccountContext, signal?: AbortSignal, onIssued?: () => void): Promise<ActionExecuteResult> {
        const init = { method: 'POST', headers, body, signal };
        let issued = false;
        // After the approved reset is sent, Cancel Wait detaches only the waiting screen.
        // The captured Account still owns the request and its eventual receipt.
        const waitSignal = binding.actionId === CONNECTED_SERVICES_QUOTA_RESET_ACTION_ID_V1
            && params.invocation?.surface === 'ui' && params.invocation.presentUserConfirmation ? signal : undefined;
        let stopWaiting: (() => void) | undefined;
        const stopped = waitSignal ? new Promise<ActionExecuteResult>(resolve => {
            stopWaiting = () => resolve(failure('outcome_unknown'));
        }) : undefined;
        const options = { includeAuth: true, retry: 'none' as const,
            requestOrigin: ACTION_REQUEST_ORIGIN, requestTraceId: binding.requestId,
            ...(params.timeoutMs === undefined ? {} : { timeoutMs: params.timeoutMs }),
            onIssued: () => {
                issued = true;
                if (stopWaiting && waitSignal) {
                    if (waitSignal.aborted) stopWaiting();
                    else waitSignal.addEventListener('abort', stopWaiting, { once: true });
                }
                onIssued?.();
            },
        };
        let result: ActionExecuteResult;
        try {
            const receipt = retainsEffectReceipt
                ? current.requestEffectReceipt(path, init, options, readResponse)
                : withActionAccountRequestSignal(current, signal, ownedSignal =>
                    current.request(path, { ...init, signal: ownedSignal }, options).then(readResponse));
            result = await (stopped ? Promise.race([receipt, stopped]) : receipt);
        } catch (error) {
            if (retainsEffectReceipt && !issued) {
                const refused = parseActionExecuteFailure(error);
                if (refused) return { ...refused, effectAttempted: false };
            }
            // The HTTP owner can confirm whether it dispatched the effect. Only a dispatched write needs reconciliation.
            const code = retainsEffectReceipt && issued ? 'outcome_unknown' : readServerUnreachableFetchCode(error);
            if (code) return withActionFailureDiagnostic({ ...failure(code),
                ...(retainsEffectReceipt && !issued ? { effectAttempted: false } : {}),
                failureCause: projectActionFailureCauseV1(error, 'external_action.http.execute'),
            }, { phase: 'external_action.http.execute', causeKind: 'incomplete', error });
            if (error instanceof ServerFetchWriteTimeoutError) return { ...failure('admission_unavailable'),
                ...(retainsEffectReceipt ? { effectAttempted: false } : {}) };
            throw error;
        } finally {
            if (stopWaiting) waitSignal?.removeEventListener('abort', stopWaiting);
        }
        if (foreignGuest && params.accountMode === 'e2ee' && binding.actionId === WORKFLOW_DEFINITION_LIST_ACTION_ID_V1
            && binding.target.kind === 'machine' && WorkflowDefinitionListRequestV1Schema.safeParse(input).data?.repositoryOnly) {
            const workspaceRefId = binding.target.project?.workspaceRefId;
            const folder = params.invocation?.requesterPolicy?.projectRows?.workspaceRefs.find(ref => ref.id === workspaceRefId);
            if (folder) return applyRepositoryWorkflowCatalogConsentOnDevice(current, folder, result, signal);
        }
        return publishAcceptedSpawn(result, current, signal);
    }

    async function readResponse(response: Response): Promise<ActionExecuteResult> {
        let payload: unknown;
        // The effect receipt is the complete body. Losing it after headers leaves issuance uncertain.
        const receiptBody = retainsEffectReceipt ? await response.text() : undefined;
        try {
            if (response.status === 502 || receiptBody !== undefined) {
                // The Home deliberately sends no envelope after losing the daemon's acknowledgement.
                const body = receiptBody ?? await response.text();
                if (isExternalActionSubmittedUnknownHttpResponse(response.status, body)) return failure('outcome_unknown');
                payload = JSON.parse(body);
            } else {
                payload = await response.json();
            }
        } catch (error) {
            const cause = projectActionFailureCauseV1(error, 'external_action.http.response');
            if (!response.ok) {
                // An intermediary can answer after Home dispatched the effect.
                const code = retainsEffectReceipt ? 'outcome_unknown' : SERVER_UNREACHABLE_ERROR_CODE;
                return { ...failure(code), failureCause: { ...cause, httpStatus: response.status } };
            }
            return withActionFailureDiagnostic({ ...failure(invalid), failureCause: cause },
                { phase: 'external_action.http.response', causeKind: 'incomplete', error });
        }
        if (!response.ok) {
            const refusal = ExternalActionHttpErrorSchema.safeParse(payload);
            // Only the authenticated pre-open error contract proves that no Action
            // ran. An invalid or differently bound reply cannot settle an issued request.
            if (!refusal.success || 'requestId' in refusal.data && refusal.data.requestId !== undefined
                && refusal.data.requestId !== envelope.requestId) return failure(invalid);
            const result = projectExternalActionHttpFailureV1(refusal.data);
            const classified = isActionOutcomeUnknownErrorCodeV1(result.errorCode) ? result : { ...result, effectAttempted: false };
            // Protected requests adopt diagnostic/managed receipts only when their
            // existing outer correlation binds them to this invocation.
            if (envelope.v === 2 && !('requestId' in refusal.data && refusal.data.requestId === envelope.requestId)
                && ('diagnostic' in refusal.data || 'managedAdmission' in refusal.data)) {
                const { details: _details, ...uncorrelated } = classified;
                return uncorrelated;
            }
            return classified;
        }
        return readSuccessfulResponse(payload);
    }

    function readSuccessfulResponse(payload: unknown): ActionExecuteResult {
        if (envelope.v === 2 && material) return openExternalActionResponseV2({ envelope: payload, binding, material, request: envelope,
            onPluginChanges: changes => { if (pluginData) pluginData.changes = changes; } }) ?? failure(invalid);
        return readPlainResponse(payload, binding.actionId, envelope.requestId, invalid);
    }
}

type OriginalAccountMachineActionParams = DeploymentReviewTransport & ScopedSessionStartRecovery & Readonly<{
    account: LazyActionAccountContext;
    actionId: ExternalActionEncryptionBindingV2['actionId'];
    requestId: string;
    machineId: string;
    machineTarget?: Extract<ExternalActionEncryptionBindingV2['target'], { kind: 'machine' }>;
    sessionTarget?: Extract<ExternalActionEncryptionBindingV2['target'], { kind: 'session' }>;
    input: unknown;
    authority?: ActionRequiredAuthority;
    handoffAdmission?: ExternalActionRequestEnvelopeV2['handoffAdmission'];
    actionCaller?: ActionExecutorContext['actionCaller'];
    /**
     * The full input when only another person's Machine needs more than `input`: asked for once custody is
     * known to be foreign, so that extra travels only in the box sealed to that Machine's installation.
     */
    foreignCustodyInput?: (signal: AbortSignal | undefined, custodianAccountId: string) => Promise<Readonly<{ input: unknown;
        approvedAsk?: ApprovedAskForForeignMachine; approvedAction?: CarriedAskV1['approvedAction']; secretAnswer?: RequestedSecretAnswerV1 }> | ActionExecuteFailure | null>;
    executorKeyPin?: InstallationKeyPinV1;
    /** The current mounted host retained this binding on the contributed dispatch. */
    pluginInvocation?: ExternalActionRequestEnvelopeV2['pluginInvocation'];
    signal?: AbortSignal;
    timeoutMs?: number;
    invocation?: ExternalActionRequesterInvocationV1;
    requesterContext?: ActionExecutorContext;
    reviewedChild?: ReviewedActionChildHttpProofV1;
    resourceContinuation?: Parameters<typeof sealExternalActionRequestV2>[0]['resourceContinuation'];
    managedContinuation?: ExternalActionExecutionAuthorizationRequestV1['managedContinuation'];
    /** The Discussion of the Run a new round continues; its request names only the Run. */
    reviewDiscussionId?: string;
    runResumeReceipt?: string;
    /** The requester's evaluated Before rules; the Home signs them into an encrypted Restricted start. */
    restrictedSpawnBeforeActionSelection?: ExternalActionExecutionAuthorizationRequestV1['restrictedSpawnBeforeActionSelection'];
    movesSession?: MovedSessionStart;
    copiesSession?: CopiedSessionStart;
    machineServiceLogsGeneration?: Parameters<typeof sealExternalActionRequestV2>[0]['machineServiceLogsGeneration'];
    registryThemeContent?: Parameters<typeof sealExternalActionRequestV2>[0]['registryThemeContent'];
    /** The requester disclosure the person confirmed for this foreign Workflow start; sent on the mint, never recomputed. */
    workflowRequesterDisclosure?: NonNullable<ExternalActionExecutionAuthorizationRequestV1['workflowRequesterConfirmation']>['requesterDisclosure'];
    /** The Workflow files the person has just agreed to for this start, by path. */
    agreedWorkflowFiles?: Readonly<Record<string, string>>;
    onTransportIssued?: () => void;
    onHostResourceFrame?: HostResourceFrameReceiver;
}>;

/** Every original Account Machine ingress carries the same mounted plugin provenance. */
export function resolveOriginalAccountPluginInvocation(caller: ActionExecutorContext['actionCaller']):
    Readonly<{ ok: true; pluginInvocation?: ExternalActionRequestEnvelopeV2['pluginInvocation'] }> | ActionExecuteFailure {
    if (caller?.kind !== 'plugin') return { ok: true };
    if (!caller.contributionLocalId || !caller.occurrenceId || !caller.sourceCustody) {
        return failure('plugin_mounted_caller_unavailable');
    }
    const binding = {
        pluginId: caller.pluginId, contributionLocalId: caller.contributionLocalId, occurrenceId: caller.occurrenceId,
        sourceCustody: caller.sourceCustody,
        ...(caller.pluginVersion === undefined ? {} : { pluginVersion: caller.pluginVersion }),
        ...(caller.materialization ? { materializationRef: caller.materialization } : {}),
    };
    return { ok: true, pluginInvocation: caller.mountedInvocationKind === 'clientPluginAction'
        ? { kind: 'clientPluginAction', clientActionBinding: binding }
        : { kind: 'mountedPluginSurface', mountedBinding: binding } };
}

/** Project a UI-local profile alias in an Action input to this Home's portable identity before wire sealing. */
export function projectPortableActionHomeInput(
    input: unknown,
    account: Readonly<{ serverId: string; serverIdentityId?: string }>,
): unknown {
    const { serverId, serverIdentityId } = account;
    if (!serverIdentityId || !input || typeof input !== 'object' || Array.isArray(input)) return input;
    const record = input as Readonly<Record<string, unknown>>;
    const needsPortableHome = (value: unknown) => typeof value === 'string' && value !== serverIdentityId
        && areServerProfileIdentifiersEquivalent(value, serverId);
    const rootHome = needsPortableHome(record.serverId);
    const machineTarget = record.machine === undefined ? undefined : MachineTargetV1Schema.safeParse(record.machine);
    const machine = machineTarget?.success && needsPortableHome(machineTarget.data.serverId)
        ? { ...machineTarget.data, serverId: serverIdentityId } : undefined;
    // Project Open names the Home again in the source checkout it selects; the protocol requires both to agree.
    const sourceRecord = record.source && typeof record.source === 'object' && !Array.isArray(record.source)
        ? record.source as Readonly<Record<string, unknown>> : undefined;
    const checkout = sourceRecord?.checkout && typeof sourceRecord.checkout === 'object' && !Array.isArray(sourceRecord.checkout)
        ? sourceRecord.checkout as Readonly<Record<string, unknown>> : undefined;
    const source = sourceRecord && checkout && needsPortableHome(checkout.serverId)
        ? { ...sourceRecord, checkout: { ...checkout, serverId: serverIdentityId } } : undefined;
    return rootHome || machine || source
        ? { ...record, ...(rootHome ? { serverId: serverIdentityId } : {}), ...(machine ? { machine } : {}), ...(source ? { source } : {}) }
        : input;
}

export function executeOriginalAccountMachineAction(params: OriginalAccountMachineActionParams & Readonly<{ foreignTargetOnly: true }>): Promise<ActionExecuteResult | null>;
export function executeOriginalAccountMachineAction(params: OriginalAccountMachineActionParams): Promise<ActionExecuteResult>;
/** A stopped Machine is valid; foreign custody uses the incumbent private requester carrier. */
export async function executeOriginalAccountMachineAction(params: OriginalAccountMachineActionParams & Readonly<{ foreignTargetOnly?: boolean }>): Promise<ActionExecuteResult | null> {
    const { account } = params;
    const invocation = resolveOriginalAccountPluginInvocation(params.actionCaller);
    if (!invocation.ok) return invocation;
    const pluginInvocation = params.pluginInvocation ?? invocation.pluginInvocation;
    account.assertCurrent();
    params.signal?.throwIfAborted();
    if (params.machineTarget && params.machineTarget.machineId !== params.machineId) return failure('target_not_local');
    if (params.actionId === 'session.agent.transition' && !params.invocation) return failure('admission_unavailable');
    if (params.invocation) {
        if (account.credentialAuthorityKind !== 'account') return failure('admission_unavailable');
        const requesterInvocation = ExternalActionRequesterInvocationV1Schema.safeParse(params.invocation);
        if (!requesterInvocation.success) return failure('admission_unavailable');
        params = { ...params, invocation: requesterInvocation.data };
    }
    let authentication = readOriginalAccountActionAuthentication(account.credentials.token);
    let workflowPlacement: Extract<Awaited<ReturnType<typeof prepareUiManagedWorkflowPlacement>>, { kind: 'bound' }> | undefined;
    let workflowMode: 'plain' | 'e2ee' | undefined;
    const project = params.machineTarget?.project;
    if (params.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && project?.sessionPlacement?.kind === 'preset') {
        const start = WorkflowRunStartRequestV1Schema.parse(params.input);
        if (!start.managedCreation) {
            if (!authentication || !account.serverIdentityId) return failure('admission_unavailable');
            if (project.sessionPlacement.homeId !== account.serverIdentityId) return failure('server_target_mismatch');
            const mode = await account.resolveAccountMode(params.signal);
            workflowMode = mode;
            const material = mode === 'e2ee'
                ? (await resolveActionAccountOwnerCrypto(account, params.signal, 'identity')).material : undefined;
            const prepared = await prepareUiManagedWorkflowPlacement({ account, start, project,
                accountId: account.accountId, authentication, accountEncryptionMode: mode,
                ...(material ? { material } : {}),
                ...(params.signal ? { signal: params.signal } : {}) });
            if (!prepared) return failure('managed_response_invalid');
            if (prepared.kind === 'refused') return failure(prepared.code);
            const target = prepared.retainedRoot?.binding.target
                ?? projectExternalActionWorkflowPreparationTargetV1(prepared.workflowPreparation);
            if (target?.kind !== 'machine') return failure('managed_response_invalid');
            workflowPlacement = prepared;
            const requestId = prepared.retainedRoot?.binding.requestId ?? params.requestId;
            const confirmation = params.invocation?.presentUserConfirmation;
            const originalInvocation = params.invocation;
            // The review names the authored Project. Bind that same review to
            // the controller selected for this exact preset and Run.
            const routedInvocation = originalInvocation && confirmation?.actionId === params.actionId
                && confirmation.requestId === params.requestId && sameStrictJsonValue(confirmation.target, params.machineTarget)
                ? { ...originalInvocation, presentUserConfirmation: { ...confirmation, requestId, target } } : originalInvocation;
            params = { ...params, requestId, machineId: target.machineId, machineTarget: target,
                ...(routedInvocation ? { invocation: routedInvocation } : {}) };
        }
    }
    const rawDeploymentReadAdmission = params.machineTarget?.project ? undefined : (() => {
        try { return projectDeploymentReadAdmissionV1(params.actionId, params.input); }
        catch { return undefined; }
    })();
    const telemetryRead = isDeploymentEnvironmentMachineReadAdmissionV1(rawDeploymentReadAdmission) ? rawDeploymentReadAdmission : undefined;
    const deploymentReadCarrier = !telemetryRead && isDeploymentReadCarrierAdmissionV1(rawDeploymentReadAdmission)
        ? rawDeploymentReadAdmission : undefined;
    // The stage reference names the exact installation. Its signed Home mint
    // selects the current sealing key, which can rotate under that same ID.
    const buildLogInstallationId = account.credentialAuthorityKind === 'account' && params.authority === 'present_user'
        && !pluginInvocation && isExactDeploymentBuildLogCarrierAdmissionV1(deploymentReadCarrier, params.machineId)
        ? deploymentReadCarrier.installationId : undefined;
    const finite = Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, params.actionId);
    const target = params.sessionTarget ?? params.machineTarget ?? { kind: 'machine' as const, machineId: params.machineId };
    const runtimeDemand = projectExternalActionMachineRuntimeDemandV1(params.actionId, params.input, target) === 'required';
    const retainedResource = params.resourceContinuation !== undefined || params.machineServiceLogsGeneration !== undefined
        || params.managedContinuation !== undefined;
    // This incumbent own-Machine transport carries no private requester box.
    // Runtime demand, finite placement and requester invocations still prove
    // their exact Home identity freshly before selecting private custody.
    const sessionInput = params.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
        ? params.invocation?.surface === 'ui' ? SessionSpawnNewMachineActionInputV2Schema.parse(params.input)
            : projectSessionSpawnNewApiRequest(params.input).input
        : null;
    const preset = sessionInput?.sessionPlacement?.kind === 'preset' ? params.invocation?.sessionCreationDefaults : undefined;
    const presetAcquisition = preset?.managedPresetAcquisition;
    const controller = workflowPlacement?.workflowPreparation.acquisition.controller
        ?? (presetAcquisition && 'controller' in presetAcquisition ? presetAcquisition.controller : undefined);
    const controllerAccess = workflowPlacement?.controllerAccess ?? preset?.managedPresetControllerAccess;
    const scopedController = controller && controllerAccess ? { controller, access: controllerAccess } : null;
    if (scopedController && scopedController.controller.machineId !== params.machineId) return failure('target_not_local');
    // Stream I/O on an admitted PTY carries no review; Home re-admits each own-Machine RPC.
    // Open/restart/close/list keep their requester invocation's Home custody.
    // Settled own-Machine targets reuse `readCurrentOwnActionMachine` (one owner for that read)
    // when complete ready custody is already present; live `/execution-authorization` remains
    // Home's authority and foreign/unknown/incomplete targets still read fresh from Home.
    const ownTargetIncumbent = params.foreignTargetOnly === true
        && isMachineTerminalStreamActionIdV1(params.actionId);
    const reviewedInvocation = params.invocation !== undefined && !ownTargetIncumbent;
    const settledOwnRow = !telemetryRead && !buildLogInstallationId && !scopedController && !finite
        && (!runtimeDemand || params.actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1)
        ? readCurrentOwnActionMachine(account, params.machineId) : null;
    // An answer may have to start the computer, but one of the person's own that nobody manages has nothing to start.
    const currentOwnRow = settledOwnRow && !(runtimeDemand && settledOwnRow.managedMachineRef) && (!(reviewedInvocation || retainedResource) || (
        settledOwnRow.kind === 'persistent'
        && settledOwnRow.revokedAt === null
        && settledOwnRow.replacedByMachineId === null
        && settledOwnRow.access?.accessState === 'ready'
        && Boolean(settledOwnRow.installationId)
        && settledOwnRow.installationPublicKey !== null
    )) ? settledOwnRow : null;
    let homeRead = telemetryRead || buildLogInstallationId || scopedController || currentOwnRow ? null
        : await readActionMachineAtHome(account, params.machineId, params.signal);
    const directSpawn = params.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && !scopedController;
    // Whether a Machine runs the person's Sessions without their sign-in is known only with its access class.
    const caller = params.requesterContext?.actionCaller ?? params.invocation?.caller ?? params.actionCaller;
    const surface = params.requesterContext?.surface ?? params.invocation?.surface ?? 'ui';
    const actsOnSession = !scopedController && isActionAboutSessionV1({ actionId: params.actionId, input: params.input, target, caller, surface })
        && !isManagedControllerCodecActionV1({ actionId: params.actionId,
            managedAdmission: projectExternalActionManagedAdmissionV1(params.actionId, params.input) });
    const needsAccessClass = directSpawn || actsOnSession;
    const isDeploymentCarrierRead = isDeploymentReadOnlyCarrierAdmissionV1(deploymentReadCarrier);
    let row = currentOwnRow ?? homeRead?.row ?? null;
    const machineAccess = row?.access;
    if (machineAccess && row?.accessClass === undefined
        && (machineAccess.custodian.accountId === account.accountId ? isDeploymentCarrierRead : needsAccessClass)
        && getCachedServerFeaturesSnapshot({ serverId: account.serverId })?.status !== 'ready') {
        const features = await withActionAccountRequestSignal(account, params.signal, signal =>
            getServerFeaturesSnapshot({ serverId: account.serverId, signal }));
        account.assertCurrent();
        if (features.status === 'ready' && readServerEnabledBit(features.features, 'machines.accessClassRead') === true) {
            homeRead = await readActionMachineAtHome(account, params.machineId, params.signal);
            row = homeRead.row;
        }
    }
    const custody = scopedController ? {
        installationId: scopedController.controller.installationId,
        installationPublicKey: decodeBase64(scopedController.access.installationPublicKey, 'base64url'),
        custodian: scopedController.access.custodian, resourceMode: undefined, managed: true, accessClass: undefined, sessionStart: undefined,
    } : row?.kind === 'persistent' && row.revokedAt === null && row.replacedByMachineId === null
        && row.access?.accessState === 'ready' ? {
            installationId: row.installationId, installationPublicKey: row.installationPublicKey,
            custodian: row.access.custodian, resourceMode: row.access.resourceMode, managed: Boolean(row.managedMachineRef), accessClass: row.accessClass,
            sessionStart: row.access.sessionStart,
        } : null;
    // The publication only selects framing. Home's signed binding selects the codec.
    const deploymentCarrierDispatch = Boolean(buildLogInstallationId || homeRead?.notFound && deploymentReadCarrier
        || custody?.accessClass === 'restricted' && isDeploymentCarrierRead);
    // Home shows this Account no such Machine: access was withdrawn or never existed, and the
    // answer cannot tell which. It is access loss, never an admission to retry.
    if (homeRead?.notFound && !deploymentCarrierDispatch) {
        const refusal = { ...failure('access_denied' satisfies MachineAccessRefusalCodeV1), effectAttempted: false,
            [machineMissingAtHome]: true };
        return refusal;
    }
    if (!custody && !telemetryRead && !deploymentCarrierDispatch) return { ...failure('admission_unavailable'), effectAttempted: false };
    const foreignCustody = custody !== null && custody.custodian.accountId !== account.accountId;
    if (needsAccessClass && foreignCustody && custody.accessClass === undefined) {
        const errorCode = 'requester_account_material_unavailable';
        return { ...failure(errorCode), effectAttempted: false, failureCause: {
            phase: 'execution_authorization', errorClass: 'Error', errorCode, httpStatus: null,
            nativeErrorReason: 'effective_machine_access_class_unavailable',
        } };
    }
    // This Action would carry the person's sign-in, and that Machine runs their Sessions without it.
    if (actsOnSession && foreignCustody && custody.sessionStart === 'scoped'
        && !bringsPersonSignInToFullMachineV1({ actionId: params.actionId, input: params.input, accessClass: custody.accessClass,
            credential: account.credentialAuthorityKind, authority: params.authority ?? params.invocation?.authority, caller, surface })) {
        return refuseActionOnSessionWithoutRequesterSignInV1();
    }
    const restrictedSpawn = custody?.sessionStart === 'scoped' && params.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
    // Another person's Machine receives a Session only through the handoff Home signed, also from one of this person's own.
    const handoffTargetId = foreignCustody ? undefined : params.handoffAdmission?.targetMachineId;
    const handoffTargetOwnerId = handoffTargetId && !readCurrentOwnActionMachine(account, handoffTargetId)
        ? (await readActionMachineAtHome(account, handoffTargetId, params.signal)).row?.access?.custodian.accountId : undefined;
    const foreignHandoffTarget = handoffTargetOwnerId !== undefined && handoffTargetOwnerId !== account.accountId;
    const needsCustody = Boolean(telemetryRead || deploymentCarrierDispatch || workflowPlacement) || foreignCustody || foreignHandoffTarget || restrictedSpawn || finite
        || custody?.managed && (runtimeDemand || readRequesterProviderMachineActionRoleV1(params.actionId))
        || reviewedInvocation || retainedResource || params.sessionTarget !== undefined;
    // Ordinary own targets retain their incumbent transport. Managed runtime
    // demand and finite placement need Home custody even for an own guest.
    if (params.foreignTargetOnly && !needsCustody) return null;
    if (!authentication && isLegacyHomeAccountToken(account.credentials.token)) {
        // Right after an upgrade the App is still exchanging the 0.2 sign-in: this Action goes out with the new one.
        const { exchangeOpenHomeLegacyCredentialOnce } = await import('@/auth/flows/legacyHomeCredentialExchange');
        // Cancel and sign-out end this wait; the shared exchange keeps running.
        const exchange = exchangeOpenHomeLegacyCredentialOnce(account.credentials);
        await withActionAccountRequestSignal(account, params.signal, signal =>
            signal ? waitForAccountEncryptionObservation(exchange, signal) : exchange);
        account.assertCurrent();
        params.signal?.throwIfAborted();
        authentication = readOriginalAccountActionAuthentication(account.credentials.token);
    }
    if (!authentication || !account.serverIdentityId) return failure('admission_unavailable');
    const accountMode = workflowMode ?? await account.resolveAccountMode(params.signal);
    if (custody && !scopedController && !foreignCustody && custody.resourceMode !== accountMode) return failure('admission_unavailable');
    if (!telemetryRead && !deploymentCarrierDispatch && needsCustody && !custody?.installationId) return failure('content_unavailable');
    if (!restrictedSpawn && !telemetryRead && !deploymentCarrierDispatch
        && (foreignCustody || params.invocation) && !custody?.installationPublicKey) return failure('content_unavailable');
    const foreignInput = foreignCustody && params.foreignCustodyInput ? await params.foreignCustodyInput(params.signal, custody.custodian.accountId) : null;
    if (foreignInput && 'ok' in foreignInput) return foreignInput;
    const preparedSpawnInput = sessionInput
        ? projectSessionSpawnHome(sessionInput, { serverId: account.serverIdentityId, machineId: params.machineId }) : undefined;
    const transport: OriginalAccountActionTransportParams = {
        account, accountMode, ...(params.executorKeyPin ? { executorKeyPin: params.executorKeyPin } : {}),
        input: preparedSpawnInput ?? projectPortableActionHomeInput(foreignInput ? foreignInput.input : params.input, account), authority: params.authority,
        ...(workflowPlacement ? { workflowPlacement } : {}),
        ...(params.deploymentReview ? { deploymentReview: params.deploymentReview } : {}),
        ...(params.responseRecovery ? { responseRecovery: params.responseRecovery } : {}),
        ...(params.recoverScopedSessionStart ? { recoverScopedSessionStart: params.recoverScopedSessionStart } : {}),
        ...(params.onDeploymentCandidateAuthorized ? { onDeploymentCandidateAuthorized: params.onDeploymentCandidateAuthorized } : {}),
        ...(params.onTransportIssued ? { onTransportIssued: params.onTransportIssued } : {}),
        ...(params.onHostResourceFrame ? { onHostResourceFrame: params.onHostResourceFrame } : {}),
        ...(params.timeoutMs === undefined ? {} : { timeoutMs: params.timeoutMs }),
        ...(pluginInvocation ? { pluginInvocation } : {}),
        ...(params.invocation ? { invocation: params.invocation } : {}),
        ...(foreignInput?.approvedAsk ? { approvedAsk: foreignInput.approvedAsk } : {}),
        ...(foreignInput?.approvedAction ? { approvedAction: foreignInput.approvedAction } : {}),
        ...(foreignInput?.secretAnswer ? { secretAnswer: foreignInput.secretAnswer } : {}),
        ...(params.requesterContext ? { requesterContext: params.requesterContext } : {}),
        ...(params.reviewedChild ? { reviewedChild: params.reviewedChild } : {}),
        ...(params.workflowRequesterDisclosure ? { workflowRequesterDisclosure: params.workflowRequesterDisclosure } : {}),
        ...(params.agreedWorkflowFiles ? { agreedWorkflowFiles: params.agreedWorkflowFiles } : {}),
        ...(params.reviewDiscussionId ? { reviewDiscussionId: params.reviewDiscussionId } : {}),
        ...(params.runResumeReceipt ? { runResumeReceipt: params.runResumeReceipt } : {}),
        ...(params.resourceContinuation ? { resourceContinuation: params.resourceContinuation } : {}),
        ...(params.managedContinuation ? { managedContinuation: params.managedContinuation } : {}),
        ...(params.restrictedSpawnBeforeActionSelection ? { restrictedSpawnBeforeActionSelection: params.restrictedSpawnBeforeActionSelection } : {}),
        ...(params.movesSession ? { movesSession: params.movesSession } : {}),
        ...(params.copiesSession ? { copiesSession: params.copiesSession } : {}),
        ...(params.machineServiceLogsGeneration ? { machineServiceLogsGeneration: params.machineServiceLogsGeneration } : {}),
        ...(params.registryThemeContent ? { registryThemeContent: params.registryThemeContent } : {}),
        // Open owns checkout effects; an untrusted post-dispatch response cannot
        // authorize a fresh materialization. Read Actions keep their output errors.
        ...(params.actionId === 'projects.open' ? { invalidResponseCode: 'outcome_unknown' } : {}),
        ...(params.handoffAdmission ? { handoffAdmission: params.handoffAdmission } : {}),
        binding: { serverIdentityId: account.serverIdentityId, accountId: account.accountId, authentication,
            actionId: params.actionId, requestId: params.requestId, target },
        ...(telemetryRead ? { telemetryCollector: { scope: telemetryRead, accountMode } } : {}),
        ...(deploymentCarrierDispatch && deploymentReadCarrier ? { deploymentReadCarrier: { scope: deploymentReadCarrier,
            accountMode, ...(buildLogInstallationId ? { buildLogInstallationId } : {}) } } : {}),
        ...(needsCustody && custody?.installationId ? { machineCustody: {
            ...(params.sessionTarget ? { sessionReceiverMachineId: params.machineId } : {}),
            accountMode, installationId: custody.installationId, ...(custody.installationPublicKey ? { installationPublicKey: custody.installationPublicKey } : {}),
            custodian: custody.custodian, ...(custody.sessionStart ? { sessionStart: custody.sessionStart } : {}),
            ...(custody.accessClass ? { accessClass: custody.accessClass } : {}),
        } } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
    };
    // Managed placement can change the invocation's target and request identity.
    return await executeAndSaveOnDevice(transport, workflowPlacement ? undefined
        : { spawnInput: params.invocation?.surface === 'ui' ? preparedSpawnInput : undefined, machine: homeRead?.machine ?? undefined });
}

async function readForeignRunLaunchProfile(account: LazyActionAccountContext, profileId: string, signal?: AbortSignal) {
    let reason: string | undefined;
    const profile = await prepareRestrictedStartLaunchProfileV1(profileId, async id => {
        try {
            return await readSelectedProfileCatalogProfileInContext(account, id, { signal, onUnavailable: value => { reason = value; } });
        } catch (error) {
            if (!(error instanceof ProfileRowOperationError)) throw error;
            reason = error.code;
            return null;
        }
    });
    return !profile.ok && reason ? { ...profile, details: { profileId, reason } } : profile;
}

async function prepareForeignRunLaunch(account: LazyActionAccountContext,
    input: Parameters<typeof projectRunStartEnvironmentSelectorV1>[0], signal?: AbortSignal,
    cache?: Map<string, ReturnType<typeof readForeignRunLaunchProfile>>, expectedSources?: RunStartChoiceV1['sources']) {
    const { profileId } = input;
    const read = profileId ? cache?.get(profileId) ?? readForeignRunLaunchProfile(account, profileId, signal) : undefined;
    if (profileId && read) cache?.set(profileId, read);
    const profile = await read;
    if (profile && !profile.ok) return profile;
    const prepared = await prepareRestrictedRunStartEnvironmentV1(input, profile, async ({ ref, revision }) => {
        const opened = await readSavedSecretContentsInContext(account, [ref], signal,
            expectedSources || revision === undefined ? undefined : { expectedRevision: revision });
        const row = opened.ok ? opened.contents.get(ref) : undefined;
        if (!row) return { reason: 'unavailable' };
        // A Session's Saved Secret grant is also limited to secrets the requester owns.
        if (row.entry.ownerAccountId !== account.accountId) return { reason: 'belongs_to_somebody_else' };
        return row.content.v === 1 ? { value: row.content.value } : { reason: 'linked_to_vault' };
    }, expectedSources);
    if (!prepared.ok) return prepared;
    return { ok: true as const, selection: projectRunStartEnvironmentSelectorV1(input), values: prepared.environment,
        sources: prepared.sources, launchProfile: profile?.launchProfile };
}
