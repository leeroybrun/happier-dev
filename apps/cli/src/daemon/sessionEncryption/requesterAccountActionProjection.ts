import type { WorkspaceSyncRequestRowsV1 } from '@happier-dev/protocol/workspaces/workspaceSyncRequestRowsV1';
import { isManagedControllerCodecActionV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { isOriginalExternalActionCustody, isOriginalSessionInputAccountActionCustody, readRetainedSessionActionCustodyIdV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { readRetainedSessionActionRpcMethodV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import type { WorkflowRunSignInsV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { WorkflowRunStartRequestV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import { requesterProviderConnectionReaderV1 } from '@happier-dev/protocol/providers/providerActionOwnershipV1';
import { createActionExecuteFailureError, parseActionExecuteFailure, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { prepareRequesterCredentials } from '@/api/accountSignInForOtherComputer';
import { isAuthenticationError } from '@/api/client/httpStatusError';
import type { ScopedRequesterSessionCustody } from '@/daemon/sessionEncryption/requesterSessionAccountContextCustody';
import { requesterTelemetryArtifact, type RequesterAccountActionContext, type TelemetryArtifactAuthorization } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import axios from '@/api/client/credentialAxios';
import { AccountApiTokenEncryptionAccessResponseV1Schema, AccountApiTokensServerErrorV1Schema,
  ACCOUNT_API_TOKEN_ENCRYPTION_ACCESS_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { hasApiTokenEncryptedContentConsentV1, isApiTokenGrantRestrictedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { openApiTokenEncryptionAccessV1, openApiTokenEncryptionAccessV2 } from '@happier-dev/protocol/crypto/apiTokenEncryptionAccess';
import { apiTokenEncryptionAccessRequired, readApiTokenDeploymentContentAccess } from '@/auth/apiTokenDeploymentCustody';
import { isAcceptedWorkflowRunAuthorization } from './acceptedWorkflowRunAuthorization';
import { createAccountArtifactStore, type AccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { fetchServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { isProjectWorkspaceSyncPreparationActionV1 } from '@happier-dev/protocol/actions/projectActionFamily';
import { usesRecipientSealedExternalActionTransportV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { ACTION_INVOKE_ACTION_ID_V1, ACTION_OPTIONS_RESOLVE_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, ActionIdSchema, isClientCommandOrFileActionId, SESSION_OPEN_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { LOCAL_HISTORY_READ_ACTION_IDS } from '@happier-dev/protocol/actions/specs/localHistoryActionIdsV1';
import { EXTERNAL_LINK_ACTION_IDS } from '@happier-dev/protocol/actions/externalLinkActionIdsV1';
import { doesExternalActionConsumeRequesterAccountContentV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { createWithheldRequesterAccountSettings } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { personalSavedSecretMutationRequiresAccountContentV1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionIdsV1';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { TELEMETRY_FUNNEL_READ_ACTION_ID_V1, TELEMETRY_FUNNEL_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { isDeploymentTelemetryCompareAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { requesterAccountEncryptionMode, requesterActionContext, rebindRequesterAccountActionContext, createAdmittedRequesterAccountActionContext, createRequesterAccountContextRetiredError, createRequesterEncryptionResolver, readRequesterAccountActionTransportContext, type RequesterAccountActionTransportContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';

import { createHash, randomBytes } from 'node:crypto';
import tweetnacl from 'tweetnacl';
import { EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, ExternalActionExecutionAuthorizationV1Schema,
  deploymentPreparationOperationForActionV1,
  type ExternalActionExecutionAuthorizationV1,
  type ExternalActionExecutionAuthorizationBindingV1,
  type ExternalActionRequesterAccountProjectionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createProjectAccountRowCipherV1, createProjectAccountRowReaderV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { acquireRequesterAccountEncryptionCurrentness, onlySwitchedWriteRule, peekObservedAccountEncryptionCurrentness, readRequesterAccountEncryptionCurrentness, readRequesterAccountEncryptionCurrentnessAgain, sameRequesterAccountEncryptionCurrentness, isRequesterAccountEncryptionCurrentnessObserved } from '@/api/client/accountEncryptionCurrentnessObservation';
import { normalizeServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { isServerProfileHomeIdentity } from '@/server/serverProfiles';
import { recordRequesterCurrentnessRefusal, rethrowRequesterHomeReadFailure } from "@/daemon/sessionEncryption/requesterCurrentness";
import { type AdmittedRequesterSessionBootstrap } from "./requesterSessionCredentials";
import { configuration } from '@/configuration';
import { admitCliReportedAccountMode, readOwnSignInForEncryptedRequest } from '@/api/client/accountModeAdmission';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { isAccountModeDowngradeUnverifiedError } from '@happier-dev/sync-client/account/accountModeAdmission';
import type { ProvenRequesterRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { admitOwnMachineAccount, admitRotatedAccountContent, attachOwnMachineAccountKeys, holdsCurrentAccountKeys, installedSignInCarriesAccount, readOlderSourceCredentials, requireOwnMachineAccountKeyProof, type ProvenOwnLimitedToken } from './ownMachineAccountKeys';
import { createOwnMachineAccountKeysFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { bindHeldWorkflowRun, bindRequesterSessionCredentialScope, decodeStoredCredentials,
  withoutHistoricalAccountKeys, type Credentials, type StoredCredentials, type TokenOnlyCredentials } from '@/persistence';
import { fetchAccountProfile } from '@/api/accountProfile';
import { createAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { resolveAccountSettingsCachePath } from '@/settings/accountSettings/accountSettingsCache';
import { assertAccountEncryptionModeAllowedByEffectiveClientRequirement } from '@/settings/accountSettings/resolveEffectiveClientEncryptionRequirement';
import { deriveSettingsSecretsReadKeysForCredentials } from '@/settings/secrets/settingsSecretsKey';
import { bootstrapAccountSettingsContext, type AccountSettingsContext } from "@/settings/accountSettings/bootstrapAccountSettingsContext";
import { MachineContentKeyUnavailableError, resolvePublishedMachineEncryptionContext } from '@/api/machine/machineDataEncryptionKey';
import { admitAccountWritePolicy, type AccountScopedCryptoMaterial,
  type AccountScopedCryptoMaterialSnapshotV1 } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readReviewedMachineRpcChildFamilyV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/reviewedChildFamilyV1';
import { isReviewedChildRecipientPurposeV1, readTelemetryEnvironmentContentV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { isPlainDeploymentReadInvocationTransportV1, isReviewedMachineSetupCodecV1, readRequesterAccountContextTargetOwnerAccountIdV1, sealExternalActionRequesterAccountContextV1,
  type ExternalActionRequesterAccountContextPurposeV1,
  type ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { verifyRemoteAssistantConsentProofV1 } from '@happier-dev/protocol/crypto/remoteAssistantConsentProof';
import { createCliAccountScopedCryptoMaterialSnapshot, resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { resolveCliAccountContentStorageContext, resolveCliAccountContentStorageForIdentity } from '@/api/client/accountKvJsonTransport';
import type { PrepareExternalActionRequesterAccountContext, ResolveExternalActionEncryption } from '../externalActions/executeExternalAction';
import type { createDaemonExternalActionTargetResolver } from '../externalActions/daemonExternalActionTargetResolver';

type RequesterTargetResolutionHost = Omit<Parameters<typeof createDaemonExternalActionTargetResolver>[0], 'credentials' | 'serverApiUrl'>;
import { createRequesterSettingsUnavailableError, createInvocationSavedSecretOperationContextV1, type SavedSecretOperationContextV1 } from "@/settings/secrets/savedSecretOperationContext";
import { createRequesterAccountSettingsPublication } from '@/settings/accountSettings/requesterAccountSettingsPublication';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { decodeBase64 } from '@/api/encryption';
import { requireOwnAccountSealRecipient } from '@/api/encryption/resourceDataKey';
import { requireAccountSealCurrentnessProofV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import type { CurrentMachineExecutionOriginContext } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { openInstalledRequesterAccountContext } from '../externalActions/openInstalledControllerCodec';
import { isExternalActionRequestAbort, readSessionInputAdmissionDiagnostic, refuseExternalActionPhase, runTracedExternalActionStage } from '../externalActions/externalActionPhase';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { isSessionStopChildRootV1, isSessionStopChildV1, readSessionStopChildTargetV1 } from '@happier-dev/protocol/actions/sessionFolders';
import { readDeploymentChildRpcV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { deploymentChildEffectActionIdForRootV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { isManagedEnrollmentPolicyChildActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import type { RequesterWorkAttributionV1 } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import { PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { PROJECT_SETUP_SET_ACTION_ID_V1, PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/projectActionIdsV1';
import type { DeploymentArtifactDocumentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';

/** Captured Account ports, not a private Session birth or an admission grant. */
export type RequesterAccountActionCustody = Readonly<{
  credentials: StoredCredentials;
  attribution: RequesterWorkAttributionV1;
  serverHttpBaseUrl: string;
  isCurrent(): Promise<boolean>;
  getBoundSessionId?(): string | null;
}> & Pick<RequesterAccountActionTransportContext, 'readAccountSettings'>;

const requesterDeploymentArtifacts = Symbol('requesterDeploymentArtifacts');
const requesterTokenStorage = Symbol('admittedRequesterTokenStorage');
const requesterAccountMaterial = Symbol('requesterAccountMaterial');
const requesterTokenContentAdmitted = Symbol('requesterTokenContentAdmitted');
const requesterLimitedTokenRecipient = Symbol('requesterLimitedTokenRecipient');
async function readTelemetryEnvironmentArtifactViaHttp(input: Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  artifactId: string;
  encryption: StoredCredentials['encryption'];
  contentKey?: Uint8Array;
  signal?: AbortSignal;
}>): Promise<DeploymentArtifactDocumentV1 | null> {
  const { binding, requesterHttpProjection: http } = input.authorization;
  const mode = binding.accountEncryptionMode;
  if (!http || !mode || (mode === 'e2ee' && !input.encryption && !input.contentKey)) return null;
  const store = createAccountArtifactStore({ accountContent: { accountId: binding.accountId, encryption: input.encryption },
    getAccountEncryptionMode: async () => mode });
  const artifact = await runWithServerHttpBaseUrl(http.serverHttpBaseUrl, () => store.readKeyholdingContent(input.artifactId, {
    signal: input.signal, scopedContentKey: input.contentKey,
    authorizationHeaders: async request => {
      const headers = await http.createRequestHeaders({ ...request, effectActionId: binding.actionId, signal: input.signal });
      if (!headers) throw createActionExecuteFailureError({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' });
      return { ...headers };
    },
  }));
  return artifact && { artifactId: artifact.artifactId, header: artifact.header, body: artifact.body, revision: artifact.revision };
}

/** Attach the exact admitted Artifact read to the verified collector invocation. */
export function projectRequesterTelemetryArtifact(authorization: ExternalActionExecutionAuthorizationV1, contentKey?: Uint8Array) {
  const { binding, requesterHttpProjection: http } = authorization;
  const reference = readTelemetryEnvironmentContentV1(binding)?.environmentContent;
  const mode = binding.accountEncryptionMode;
  if (!reference || !http || !mode) return authorization;
  const carrier: TelemetryArtifactAuthorization = Object.defineProperties({ ...authorization }, Object.getOwnPropertyDescriptors(authorization));
  const read: NonNullable<TelemetryArtifactAuthorization[typeof requesterTelemetryArtifact]> = (current, signal) =>
    readTelemetryEnvironmentArtifactViaHttp({
      authorization: current, artifactId: reference.contentArtifactId, encryption: null, contentKey, signal,
    });
  Object.defineProperty(carrier, requesterTelemetryArtifact, { value: read, enumerable: false });
  return carrier;
}

export function hasRequesterTelemetryArtifact(authorization?: ExternalActionExecutionAuthorizationV1): boolean {
  return typeof (authorization as TelemetryArtifactAuthorization | undefined)?.[requesterTelemetryArtifact] === 'function';
}

export function readRequesterTelemetryArtifact(authorization?: ExternalActionExecutionAuthorizationV1, signal?: AbortSignal) {
  const carrier: TelemetryArtifactAuthorization | undefined = authorization;
  return carrier?.[requesterTelemetryArtifact]?.(carrier, signal);
}

/** Read an admitted own-Account collector Environment Artifact when no scoped codec was used. */
export function readOwnAccountTelemetryArtifact(input: Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  artifactId: string;
  encryption: StoredCredentials['encryption'];
  signal?: AbortSignal;
}>): Promise<DeploymentArtifactDocumentV1 | null> {
  return readTelemetryEnvironmentArtifactViaHttp(input);
}

const requesterTokenSessionKey = Symbol('requesterTokenSessionKey');
const retainRequesterTokenProjection = Symbol('retainRequesterTokenProjection');
const requesterTokenHttpProjection = Symbol('requesterTokenHttpProjection');
const readRequesterTokenCurrentness = Symbol('readRequesterTokenCurrentness');

export type RequesterAccountProjectionCurrentness = Readonly<{
  custodyCurrent: boolean;
  transportCurrent: boolean;
}>;

type TokenProjection = ExternalActionRequesterAccountProjectionV1 & {
  [requesterDeploymentArtifacts]?: AccountArtifactStore;
  [requesterAccountMaterial]?: AccountScopedCryptoMaterialSnapshotV1;
  [requesterTokenStorage]?: StoredCredentials;
  [requesterTokenSessionKey]?: Uint8Array;
  [retainRequesterTokenProjection]?: () => (() => Promise<void>) | undefined;
  [requesterTokenHttpProjection]?: NonNullable<ExternalActionExecutionAuthorizationV1['requesterHttpProjection']>;
  [readRequesterTokenCurrentness]?: () => Promise<RequesterAccountProjectionCurrentness>;
  /** Decided once at admission; work the call admitted keeps it after the call returns. */
  [requesterTokenContentAdmitted]?: boolean;
  [requesterLimitedTokenRecipient]?: Readonly<{ tokenId: string; recipientPublicKey: string }>;
};

const E2EE_MACHINE_REQUIRED = { ok: false, errorCode: 'e2ee_machine_required', error: 'e2ee_machine_required', effectAttempted: false } as const;

async function createRequesterAuthoringMemoryRowCipher(
  accountMode: 'plain' | 'e2ee',
  material: ReturnType<typeof resolveCliAccountScopedCryptoMaterial>,
  resolveStorage?: () => ReturnType<typeof resolveCliAccountContentStorageContext>,
): Promise<ExternalActionRequesterAccountProjectionV1['authoringMemoryRowCipher']> {
  const input = accountMode === 'plain'
    ? { accountMode, material: null } as const
    : material ? { accountMode, material, resolveStorage } as const : undefined;
  if (!input) return undefined;
  const { createAuthoringMemoryRowCipher } = await import('@/settings/authoringMemory/createAuthoringMemoryClient');
  return createAuthoringMemoryRowCipher(input);
}

/** Whether the signed grant records the person's consent for this remote assistant, on their own Machine.
 * Home can't forge the consent: with this Machine's Account key, `hasRemoteAssistantContentConsent` also
 * recomputes the proof only the person's app could write for this token. */
function hasRecordedRemoteAssistantContentConsent(root: ExternalActionExecutionAuthorizationBindingV1) {
  return 'grant' in root && root.accountId === root.custodianAccountId && hasApiTokenEncryptedContentConsentV1(root.grant);
}

function hasRemoteAssistantContentConsent(root: ExternalActionExecutionAuthorizationBindingV1,
  encryption: NonNullable<StoredCredentials['encryption']>) {
  if (!hasRecordedRemoteAssistantContentConsent(root) || !('credentialId' in root) || !('grant' in root)) return false;
  const accountContentRoot = resolveCliAccountScopedCryptoMaterial({ encryption })?.contentRoot;
  return accountContentRoot !== undefined && verifyRemoteAssistantConsentProofV1({ accountContentRoot,
    serverIdentityId: root.serverIdentityId, accountId: root.accountId, tokenId: root.credentialId,
    proof: root.grant.oauth?.encryptedContentProof });
}

/** Remote assistants can use Plain Session custody with an admitted token.
 * Encrypted content still needs the person's consent and their own Machine's proof. */
function readRemoteAssistantContentRefusal(authorization: ExternalActionExecutionAuthorizationV1) {
  const root = authorization.binding;
  if (!('homeMcp' in root && root.homeMcp)) return undefined;
  if (root.accountEncryptionMode === 'plain' && (root.accountId === root.custodianAccountId
    || isOriginalSessionInputAccountActionCustody(root) && hasAdmittedRequesterApiTokenContentCustody(authorization))) return undefined;
  return hasRecordedRemoteAssistantContentConsent(root) && hasAdmittedRequesterApiTokenContentCustody(authorization)
    ? undefined : E2EE_MACHINE_REQUIRED;
}

/** A copy of this Machine's own Account keys, for a remote assistant the same person connected and allowed.
 * The daemon must prove it is signed in as that person; nothing here lends its sign-in. */
async function openOwnAccountEncryptionForConsentedMcp(authorization: ExternalActionExecutionAuthorizationV1,
  resolveEncryption: ResolveExternalActionEncryption | undefined, signal?: AbortSignal): Promise<StoredCredentials['encryption']> {
  const root = authorization.binding;
  const own = await resolveEncryption?.(signal, authorization);
  if (!own?.accountContentEncryption || own.serverIdentityId !== root.serverIdentityId
    || await own.resolveAuthenticatedOwnAccountId?.(signal) !== root.accountId
    || !hasRemoteAssistantContentConsent(root, own.accountContentEncryption)) return null;
  return structuredClone(own.accountContentEncryption);
}

type OpenedOwnApiTokenAccountRoot = Readonly<{ encryption: NonNullable<StoredCredentials['encryption']> }>;

/** Opening the frame with this daemon's own Account keys is the proof: only a full token holds them. An Account that
 * still waits for an older computer uses the older frame, sealed with the Account's content key. */
export async function admitOwnApiTokenAccountRoot(input: Readonly<{
  binding: ExternalActionExecutionAuthorizationBindingV1 | undefined;
  requesterAccountId?: string;
  installedAccountId?: string | null;
  admitPlainOwnAccount?: (accountId: string) => Promise<void>;
  opened?: Readonly<{ encryption: NonNullable<Awaited<ReturnType<ResolveExternalActionEncryption>>> }>;
  /** A limited token proved this call and gets no Account root. */
  limitedToken?: ProvenOwnLimitedToken;
  /** A Runner opened the call into its one Session with its own key. It holds no Account root to give. */
  openedByRunnerSession?: true;
  signal?: AbortSignal;
}>): Promise<OpenedOwnApiTokenAccountRoot | null | undefined> {
  const { binding, installedAccountId, opened } = input;
  if (!binding) {
    const accountId = input.requesterAccountId;
    if (accountId && accountId === installedAccountId) await input.admitPlainOwnAccount?.(accountId);
    return undefined;
  }
  if (!('credentialId' in binding)) return undefined;
  const ownAccount = binding.accountId === (installedAccountId ?? binding.custodianAccountId);
  if (!ownAccount || binding.homeMcp || binding.sessionActionOrigin || binding.workflowActionOrigin) return undefined;
  if (binding.accountEncryptionMode === 'plain') {
    await input.admitPlainOwnAccount?.(binding.accountId);
    return undefined;
  }
  if (input.limitedToken) return undefined;
  // A Runner seals its key only to the Account, so a sender who has it holds the Account's keys: a full token.
  if (input.openedByRunnerSession && binding.custodianAccountId === binding.accountId && !isApiTokenGrantRestrictedV1(binding.grant)) return undefined;
  if (binding.custodianAccountId !== binding.accountId || binding.accountEncryptionMode !== 'e2ee'
    || isApiTokenGrantRestrictedV1(binding.grant) || !opened?.encryption.accountContentEncryption
    || opened.encryption.serverIdentityId !== binding.serverIdentityId) return null;
  const accountId = installedAccountId ?? await opened.encryption.resolveAuthenticatedOwnAccountId?.(input.signal);
  return accountId === binding.accountId ? { encryption: opened.encryption.accountContentEncryption } : null;
}

/** An API token opens an encrypted Account's content only with its own key, which a sealed
 * request proves when the call is admitted. Without that proof the call, and work it admitted,
 * never gets the Machine's keys. */
function readApiTokenContentRefusal(authorization: ExternalActionExecutionAuthorizationV1) {
  const root = authorization.binding;
  return 'credentialId' in root && root.accountEncryptionMode === 'e2ee'
    && !root.sessionActionOrigin && !root.workflowActionOrigin && !isAcceptedWorkflowRunAuthorization(authorization)
    && !(authorization.requesterAccountProjection as TokenProjection | undefined)?.[requesterTokenContentAdmitted]
    ? apiTokenEncryptionAccessRequired() : undefined;
}

/** Why an admitted call may not open its Account's encrypted content, decided once at admission. */
export function readSignedRequesterContentRefusal(authorization: ExternalActionExecutionAuthorizationV1) {
  return readRemoteAssistantContentRefusal(authorization) ?? readApiTokenContentRefusal(authorization);
}

/** The installed sign-in as one admitted call may use it. A refused call keeps the
 * Account's identity without its keys, so readers written later refuse as well. */
export function projectInstalledCredentialsForCall(credentials: StoredCredentials,
  authorization?: ExternalActionExecutionAuthorizationV1): StoredCredentials {
  const encryptionUnavailable = authorization && readSignedRequesterContentRefusal(authorization);
  if (!encryptionUnavailable) return credentials;
  const withCustody: StoredCredentials & Pick<Credentials, 'accountE2eeCustody'> = credentials;
  const { accountE2eeCustody: _custody, ...signIn } = withCustody;
  return { ...signIn, encryption: null, encryptionUnavailable };
}

/** The person's open app answers with its own keys. A call refused the Account's keys
 * never reaches it, except for Actions that only act on a computer's commands or files. */
export function requireAccountKeysForClientActions({ encryptionUnavailable }: StoredCredentials,
  execute: ActionExecutorDeps['clientActionExecute']): ActionExecutorDeps['clientActionExecute'] {
  return encryptionUnavailable && execute
    ? async request => isClientCommandOrFileActionId(request.actionId) ? await execute(request) : encryptionUnavailable
    : execute;
}

/** A limited token's proven call for a Workflow its person saved, not for steps it sends itself. This computer
 * opens that Workflow and seals its Run with its own sign-in, so the call needs no Account keys. */
export function isProvenStartOfSavedWorkflow(authorization: ExternalActionExecutionAuthorizationV1 | undefined, actionId: string, input: unknown): boolean {
  if (actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 || !readProvenLimitedApiToken(authorization)) return false;
  const start = WorkflowRunStartRequestV1Schema.safeParse(input);
  return start.success && start.data.source.kind !== 'inline';
}

/** Approval can authorize an effect. It cannot change the requester's Account key custody. */
export function readRequesterActionCredentialRefusal({ encryptionUnavailable }: StoredCredentials, actionId: string, input: unknown,
  authorization?: ExternalActionExecutionAuthorizationV1) {
  if (!encryptionUnavailable || isProvenStartOfSavedWorkflow(authorization, actionId, input)) return undefined;
  // The Action owner refuses this Review and says why.
  if (actionId === REVIEW_START_ACTION_ID_V1 && readProvenLimitedApiToken(authorization)) return undefined;
  // Saved Secret content effects and external link delivery need requester keys.
  if (personalSavedSecretMutationRequiresAccountContentV1(actionId) || EXTERNAL_LINK_ACTION_IDS.some(id => id === actionId)) {
    return encryptionUnavailable;
  }
  // The spec's input-derived content demand, without the target: it is known
  // before an approval card. Target-derived demand only delegates custody.
  if (doesExternalActionConsumeRequesterAccountContentV1({ actionId, input })) return encryptionUnavailable;
  // Plugin code can read Account content itself. Finding an Action stays available.
  const options: { actionId?: unknown; consumer?: unknown } = actionId === ACTION_OPTIONS_RESOLVE_ACTION_ID_V1 && input ? input : {};
  return actionId === ACTION_INVOKE_ACTION_ID_V1 || options.consumer !== undefined
    || !ActionIdSchema.safeParse(options.actionId ?? actionId).success ? encryptionUnavailable : undefined;
}

/** The scoped key is held only by this admitted executor and can address only its signed Session. */
export function readRequesterApiTokenExactSessionMaterial(
  authorization: ExternalActionExecutionAuthorizationV1 | undefined, sessionId: string,
): Parameters<typeof import('@/session/services/resolveSessionTransportContext').resolveSessionTransportContext>[0]['exactSessionMaterial'] {
  const target = authorization?.binding.target;
  const dataEncryptionKey = (authorization?.requesterAccountProjection as TokenProjection | undefined)?.[requesterTokenSessionKey];
  return target?.kind === 'session' && target.sessionId === sessionId && dataEncryptionKey
    ? { sessionId, material: { mode: 'e2ee', dataEncryptionKey }, proof: 'stored_metadata' } : undefined;
}

/** Set only for a proven limited token: who receives copies of its Sessions' keys, itself or the Embed that made it. */
export function readProvenLimitedApiToken(authorization: ExternalActionExecutionAuthorizationV1 | undefined) {
  return (authorization?.requesterAccountProjection as TokenProjection | undefined)?.[requesterLimitedTokenRecipient];
}

/** Exact token content custody uses the incumbent signed HTTP and Artifact codecs.
 * No Account credential, Session bootstrap or general delegation is invented. */
export async function prepareApiTokenDeploymentAccountProjection(authorization: ExternalActionExecutionAuthorizationV1,
  signal?: AbortSignal, options?: Readonly<{
    metadataOnly?: true; resolveEncryption?: ResolveExternalActionEncryption; exactSessionKey?: Uint8Array;
    openedOwnAccountRoot?: OpenedOwnApiTokenAccountRoot;
    limitedToken?: ProvenOwnLimitedToken;
  }>,
): Promise<Readonly<{ dispose(): void }> | null> {
  const root = authorization.binding;
  const http = authorization.requesterHttpProjection;
  const plainController = root.accountEncryptionMode === 'plain'
    && (isManagedControllerCodecActionV1(root)
      || root.actionId === REVIEW_START_ACTION_ID_V1 && 'restrictedTarget' in root && root.restrictedTarget === true);
  if (!('credentialId' in root) && !plainController
    || !http || http.accountId !== root.accountId
    || http.serverIdentityId !== root.serverIdentityId || !root.accountEncryptionMode) return null;
  const mode = root.accountEncryptionMode;
  // A remote assistant through Home gets metadata custody only, unless the person allowed this
  // connection their encrypted content; then this Machine proves and copies its own keys.
  const encryptedMcp = 'homeMcp' in root && root.homeMcp === true && mode === 'e2ee';
  const consentedMcp = encryptedMcp && hasRecordedRemoteAssistantContentConsent(root);
  if (root.sessionActionOrigin || root.workflowActionOrigin) {
    if (encryptedMcp && !consentedMcp && !options?.metadataOnly) throw createActionExecuteFailureError(E2EE_MACHINE_REQUIRED);
    return null;
  }
  let live = true;
  let key: Uint8Array | null = null;
  let contentRoot: Uint8Array | undefined;
  let encryption: StoredCredentials['encryption'] = null;
  let material: ReturnType<typeof resolveCliAccountScopedCryptoMaterial> | null = null;
  let snapshot: AccountScopedCryptoMaterialSnapshotV1 | undefined;
  let retained = false;
  let exactSessionKey: Uint8Array | undefined;
  // Every key here is this invocation's own copy.
  const dispose = () => {
    live = false;
    key?.fill(0);
    contentRoot?.fill(0);
    exactSessionKey?.fill(0);
    for (const owned of [encryption, material, snapshot?.material]) {
      for (const value of Object.values(owned ?? {})) if (value instanceof Uint8Array) value.fill(0);
    }
  };
  let references = 0;
  const retain = () => {
    references++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--references === 0) dispose();
    };
  };
  const readCurrentness = async (): Promise<RequesterAccountProjectionCurrentness> => {
    if (!live || signal?.aborted) return { custodyCurrent: false, transportCurrent: false };
    const transportCurrent = await http.isCurrent();
    return { custodyCurrent: live && !signal?.aborted, transportCurrent };
  };
  const isCurrent = async () => {
    const currentness = await readCurrentness();
    return currentness.custodyCurrent && currentness.transportCurrent;
  };
  const request = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    if (!await isCurrent()) throw new Error('action_forbidden');
    const headers = await http.createRequestHeaders({ method, path, ...(body === undefined ? {} : { body }),
      effectActionId: root.actionId, ...(signal ? { signal } : {}) });
    if (!headers) throw new Error('action_forbidden');
    const response = await axios.request<unknown>({ url: `${http.serverHttpBaseUrl}${path}`, method, headers,
      ...(body === undefined ? {} : { data: body }), ...(signal ? { signal } : {}), validateStatus: () => true });
    if (response.status !== 200) {
      // Home's typed refusal (rate limit, stale or unavailable access) reaches the caller unchanged.
      const typed = response.status === 429 ? 'rate_limited'
        : AccountApiTokensServerErrorV1Schema.safeParse(response.data).data?.error;
      throw typed ? createActionExecuteFailureError({ ok: false, errorCode: typed, error: typed }) : new Error('action_forbidden');
    }
    return response.data;
  };
  try {
    if (options?.openedOwnAccountRoot) {
      encryption = structuredClone(options.openedOwnAccountRoot.encryption);
    } else if (consentedMcp) {
      // Content reads declare no content demand of their own, so the consent opens custody for every call.
      // A failed proof counts as none: content stays refused below and other calls still answer.
      encryption = await openOwnAccountEncryptionForConsentedMcp(authorization, options?.resolveEncryption, signal).catch(() => null);
    } else if ('credentialId' in root && mode === 'e2ee' && !encryptedMcp && !options?.metadataOnly) {
      const access = readApiTokenDeploymentContentAccess(authorization);
      if (!access) return null;
      const wrapped = AccountApiTokenEncryptionAccessResponseV1Schema.parse(await request('POST', ACCOUNT_API_TOKEN_ENCRYPTION_ACCESS_HTTP_PATH_V1, {}));
      if (wrapped.accountId !== root.accountId || wrapped.tokenId !== root.credentialId) return null;
      const context = { accountId: root.accountId, serverIdentityId: root.serverIdentityId,
        tokenId: root.credentialId, contentPublicKey: access.contentPublicKey };
      if (wrapped.encryptionAccess.v === 2) {
        if (isApiTokenGrantRestrictedV1(root.grant)) return null;
        const accountXWingPublicKey = await access.readOwnAccountXWingPublicKey?.();
        if (!accountXWingPublicKey || !await isCurrent()) return null;
        const opened = await openApiTokenEncryptionAccessV2({
          context: { ...context, accountXWingPublicKey }, wrappingSecret: access.wrappingSecret,
          encryptionAccess: wrapped.encryptionAccess,
        });
        if (!opened) return null;
        key = opened.contentPrivateKey;
        contentRoot = opened.contentRoot;
        if (!await isCurrent()) return null;
      } else {
        key = openApiTokenEncryptionAccessV1({ context, wrappingSecret: access.wrappingSecret,
          encryptionAccess: wrapped.encryptionAccess });
        if (!key) return null;
      }
    }
    if (key) encryption = { type: 'dataKey', machineKey: key, ...(contentRoot ? { contentRoot } : {}),
      publicKey: tweetnacl.box.keyPair.fromSecretKey(key).publicKey };
    // Refused where content is opened, so a call that needs none still answers.
    const contentRefusal = encryptedMcp && !encryption ? E2EE_MACHINE_REQUIRED : undefined;
    const storage = { token: authorization.token, encryption } satisfies StoredCredentials;
    material = resolveCliAccountScopedCryptoMaterial(storage);
    const { createAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
    const artifacts = createAccountArtifactStore({ serverIdentityId: root.serverIdentityId,
      accountContent: { accountId: root.accountId, encryption,
      ...(contentRefusal ? { encryptionUnavailable: contentRefusal } : {}) },
      resolveServerFeaturesSnapshot: async () => {
        const path = '/v1/features/authenticated';
        const headers = await http.createRequestHeaders({ method: 'GET', path, effectActionId: root.actionId,
          ...(signal ? { signal } : {}) });
        return fetchServerFeaturesSnapshot({ serverUrl: http.serverHttpBaseUrl, projection: 'authenticated',
          resolveAuthorizationHeaders: request => request.method === 'GET' && request.path === path && headers ? headers : null,
          ...(signal ? { signal } : {}) });
      },
      getAccountEncryptionMode: async () => {
        if (!await isCurrent()) throw new Error('action_forbidden');
        return mode;
      } });
    const projection: TokenProjection = {
      accountId: root.accountId, serverId: http.serverId, accountEncryptionMode: mode, isCurrent,
      authoringMemoryRowCipher: await createRequesterAuthoringMemoryRowCipher(mode, material),
      projectAccountRowCipher: mode === 'e2ee' && !material ? {
        open: (rowKey, content) => {
          if (contentRefusal) throw createActionExecuteFailureError(contentRefusal);
          return createProjectAccountRowReaderV1({ mode, material }).open(rowKey, content);
        },
      } : createProjectAccountRowReaderV1({ mode, material }),
      resolveMachineContentEncryptionContext: async row => {
        if (!live || !await isCurrent()) throw new MachineContentKeyUnavailableError(row.id);
        const context = await resolvePublishedMachineEncryptionContext({
          credentials: { token: '', encryption },
          viewerAccountId: root.accountId,
          machineId: row.id,
          expectedAccountMode: row.access?.resourceMode ?? row.storageMode ?? mode,
          access: row.access,
          publishedDataEncryptionKey: row.dataEncryptionKey,
          machineKind: row.kind,
          installationId: row.installationId,
          runnerContentKeyBinding: row.runnerContentKeyBinding,
        });
        return context.encryptionMode === 'plain' ? { encryptionMode: 'plain' as const }
          : { ...context, encryptionMode: 'e2ee' as const };
      },
      readArtifact: async (ref, options) => {
        if (ref.serverId !== root.serverIdentityId && ref.serverId !== http.serverId || !await isCurrent()
          || options?.authorization?.token !== authorization.token
          || !sameStrictJsonValue(options.authorization.binding, root)) return null;
        const artifact = await runWithServerHttpBaseUrl(http.serverHttpBaseUrl, () => artifacts.read(ref.artifactId, {
          includeSharedAudience: false,
          prepareRecipients: root.actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1 && options.projectSourceId !== undefined,
          ...(options.projectSourceId ? { projectSourceId: options.projectSourceId } : {}),
          ...(options.projectSourcePatch ? { projectSourcePatch: options.projectSourcePatch } : {}),
          ...(options.bodyVersion === undefined ? {} : { bodyVersion: options.bodyVersion }),
          ...(options.signal ? { signal: options.signal } : {}),
          authorizationHeaders: async req => {
            const headers = await http.createRequestHeaders({ ...req,
              effectActionId: root.actionId === PROJECT_SETUP_SET_ACTION_ID_V1 ? PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1.artifactRead : root.actionId,
              ...(options.signal ? { signal: options.signal } : {}) });
            if (!headers) throw new Error('action_forbidden');
            return { ...headers };
          },
        }));
        return artifact ? { artifactId: artifact.artifactId, header: artifact.header,
          document: { artifactId: artifact.artifactId, header: artifact.header, body: artifact.body, revision: artifact.revision } } : null;
      },
    };
    snapshot = createCliAccountScopedCryptoMaterialSnapshot(storage, true) ?? undefined;
    Object.defineProperty(projection, requesterAccountMaterial, { get: () => live ? snapshot : undefined, enumerable: false });
    // The execution token keys the storage identity read. The KV transport must
    // authorize every request with the bound signature instead of a bearer.
    Object.defineProperty(projection, requesterTokenStorage, {
      get: () => live && (mode === 'plain' || encryption) ? storage : undefined, enumerable: false,
    });
    Object.defineProperty(projection, requesterTokenContentAdmitted, { value: mode === 'plain' || encryption !== null, enumerable: false });
    if (options?.limitedToken) {
      const { recipientTokenId: tokenId, recipientPublicKey } = options.limitedToken;
      const recipient = Object.freeze({ tokenId, recipientPublicKey });
      Object.defineProperty(projection, requesterLimitedTokenRecipient, { get: () => live ? recipient : undefined, enumerable: false });
    }
    if (options?.exactSessionKey) {
      exactSessionKey = options.exactSessionKey.slice();
      Object.defineProperty(projection, requesterTokenSessionKey, { get: () => live ? exactSessionKey : undefined, enumerable: false });
    }
    Object.defineProperty(projection, retainRequesterTokenProjection, { value: () => {
      if (!live || signal?.aborted) return undefined;
      const release = retain();
      return async () => release();
    }, enumerable: false });
    Object.defineProperty(projection, requesterTokenHttpProjection, { value: http, enumerable: false });
    Object.defineProperty(projection, readRequesterTokenCurrentness, { value: readCurrentness, enumerable: false });
    Object.defineProperty(projection, requesterDeploymentArtifacts, { get: () => live ? artifacts : undefined, enumerable: false });
    Object.defineProperty(authorization, 'requesterAccountProjection', { value: Object.freeze(projection), enumerable: false });
    retained = true;
    return { dispose: retain() };
  } catch (error) {
    if (parseActionExecuteFailure(error)) throw error;
    return null;
  } finally {
    if (!retained) dispose();
  }
}

/** Keep the same admitted token's private ports until its finite effect settles. */
export function retainRequesterTokenAccountProjection(authorization?: ExternalActionExecutionAuthorizationV1) {
  return (authorization?.requesterAccountProjection as TokenProjection | undefined)?.[retainRequesterTokenProjection]?.();
}

/** Read both custody and transport currentness without repeating a shared HTTP projection check. */
export async function readRequesterAccountProjectionCurrentness(
  authorization: ExternalActionExecutionAuthorizationV1,
  signal?: AbortSignal,
): Promise<RequesterAccountProjectionCurrentness> {
  const account = authorization.requesterAccountProjection as TokenProjection | undefined;
  const http = authorization.requesterHttpProjection;
  if (!account) return { custodyCurrent: false, transportCurrent: false };
  const tokenCurrentness = account[readRequesterTokenCurrentness];
  if (tokenCurrentness && http && http === account[requesterTokenHttpProjection]) {
    return await tokenCurrentness();
  }
  const custodyCurrent = await account.isCurrent();
  if (!custodyCurrent || signal?.aborted || !http) {
    return { custodyCurrent, transportCurrent: false };
  }
  const transportCurrent = await http.isCurrent();
  return { custodyCurrent, transportCurrent };
}

export function readRequesterTokenAccountKvCredentials(authorization: ExternalActionExecutionAuthorizationV1): StoredCredentials | undefined {
  return (authorization.requesterAccountProjection as TokenProjection | undefined)?.[requesterTokenStorage];
}

/** A signed action that opens private Account content can only use the admitted requester's custody. */
export function requireSignedRequesterAccountContentCredentials(authorization: ExternalActionExecutionAuthorizationV1) {
  const apiToken = 'credentialId' in authorization.binding;
  const credentials = apiToken
    ? readRequesterTokenAccountKvCredentials(authorization)
    : readRequesterAccountActionTransportContext(authorization)?.credentials;
  if (credentials) return { ok: true as const, credentials };
  const errorCode = apiToken ? 'credential_scope_denied' : 'requester_account_context_unavailable';
  return { ok: false as const, errorCode, error: errorCode };
}

/** Whether an admitted API-token requester projection carries live Account content custody. */
export function hasAdmittedRequesterApiTokenContentCustody(authorization?: ExternalActionExecutionAuthorizationV1): boolean {
  return authorization !== undefined && readRequesterTokenAccountKvCredentials(authorization) !== undefined;
}

/** Only an admitted requester projection publishes its captured Account store. */
export function readRequesterDeploymentArtifactStore(authorization?: ExternalActionExecutionAuthorizationV1): AccountArtifactStore | null {
  return (authorization?.requesterAccountProjection as TokenProjection | undefined)?.[requesterDeploymentArtifacts] ?? null;
}

/** Run content uses admitted requester material, which may belong to the receiver
 * for an ordinary Session. Receiver credentials are never substituted as a fallback. */
export function readRequesterAccountEncryptionMaterialSnapshot(authorization?: ExternalActionExecutionAuthorizationV1) {
  return (authorization?.requesterAccountProjection as TokenProjection | undefined)?.[requesterAccountMaterial] ?? null;
}

export type RequesterAccountActionAuthorizationInput = Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  invocation?: ExternalActionRequesterInvocationV1;
  /** Observed stable identity for the captured custody's exact Home. */
  serverIdentityId: string;
  /** Existing port name; an admitted private bootstrap or qualified ordinary
   * owner supplies the same Account ports without fabricating Session birth. */
  bootstrap: RequesterAccountActionCustody;
  /** Admission's D1 decision: another person's installation holds no Account key, so private Account ports stay closed. */
  accountMaterialWithheld?: true;
  signal?: AbortSignal;
}>;

/** Projects already-admitted custody; it neither mints authority nor reads a global Account snapshot. */
export async function projectRequesterAccountActionAuthorization(
  input: RequesterAccountActionAuthorizationInput,
): Promise<ExternalActionExecutionAuthorizationV1 | null> {
  if (!isRequesterAccountActionAuthorizationBound(input)) return null;
  return await projectAdmittedAccountCustody(input);
}

function isRequesterAccountActionAuthorizationBound(
  input: RequesterAccountActionAuthorizationInput,
  custody: 'origin' | 'effect' = 'origin',
): boolean {
  const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
  const { bootstrap } = input;
  const stamp = bootstrap.attribution;
  if (!parsed.success || input.signal?.aborted || parsed.data.binding.accountId !== stamp.accountId
    || parsed.data.binding.serverIdentityId !== input.serverIdentityId) return false;
  const binding = parsed.data.binding;
  const exactInstallation = binding.machineId === stamp.machineId && binding.installationId === stamp.installationId;
  if (custody === 'effect' && isForeignRetainedSessionAction(binding)) {
    const targetSession = readRetainedSessionActionCustodyIdV1(binding);
    return targetSession !== null && exactInstallation && bootstrap.getBoundSessionId?.() === targetSession;
  }
  const source = binding.sessionActionSource;
  const origin = binding.sessionActionOrigin;
  const exactSource = source?.machineId === stamp.machineId && source.installationId === stamp.installationId
    && origin?.caller.kind === 'session' && bootstrap.getBoundSessionId?.() === origin.caller.sessionId;
  const handoff = binding.handoffAdmission;
  const exactHandoffTarget = (binding.handoffContinuation !== undefined || binding.handoffPreflight !== undefined) && handoff !== undefined
    && handoff.targetMachineId === stamp.machineId && handoff.targetInstallationId === stamp.installationId
    && exactInstallation
    && bootstrap.getBoundSessionId?.() === handoff.sessionId;
  // The admitted SOURCE's custody of the handed-off Session signs that handoff's
  // TARGET-addressed child, whether a person or a Session started it.
  const exactHandoffSource = (binding.handoffContinuation !== undefined || binding.handoffPreflight !== undefined) && handoff !== undefined
    && handoff.sourceMachineId === stamp.machineId && handoff.sourceInstallationId === stamp.installationId
    && binding.machineId === handoff.targetMachineId && binding.installationId === handoff.targetInstallationId
    && bootstrap.getBoundSessionId?.() === handoff.sessionId;
  return exactHandoffSource || (source || origin ? exactSource || exactHandoffTarget : exactInstallation);
}

/** Projects the bootstrap's already-admitted Account facts for the borrowing operation. */
export async function projectRetainedRequesterSessionActionAccountContext(input: RequesterAccountActionAuthorizationInput & Readonly<{
  currentness: AccountEncryptionCurrentnessResponse;
  accountSettingsContext: Awaited<ReturnType<typeof bootstrapAccountSettingsContext>>;
  savedSecretOperationContext: SavedSecretOperationContextV1;
  settingsPublication: ReturnType<typeof createRequesterAccountSettingsPublication>;
  settingsWithheld?: boolean;
  observation: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>;
  release?: () => Promise<void>;
}>): Promise<RequesterAccountActionContext | null> {
  // The issuer's projection follows the signed caller. An effect borrows only
  // the retained bootstrap of the signed target Session.
  if (!isRequesterAccountActionAuthorizationBound(input, 'effect')) return null;
  const authorization = await projectAdmittedAccountCustody(input, () => true, undefined, input.currentness);
  if (!authorization) return null;
  // The runner's withheld defaults are not private Account Settings. In
  // particular, they must not seed a new Settings publication on a borrow.
  const accountSettingsContext = input.settingsWithheld && isForeignRetainedSessionAction(authorization.binding)
    ? null : input.accountSettingsContext;
  return createAdmittedRequesterAccountActionContext({ ...input, authorization,
    accountSettingsContext,
    input: { credentials: input.bootstrap.credentials,
      serverIdentityId: input.serverIdentityId,
      serverHttpBaseUrl: input.bootstrap.serverHttpBaseUrl, isCurrent: () => input.bootstrap.isCurrent(),
      isRetainedCustodyCurrent: () => input.bootstrap.isCurrent() },
    // The bootstrap owns observation and publication. A borrowed hold ends with this facet.
    onRetire: input.release ?? (async () => undefined),
  });
}

/** Both admitted owners use these same Account ports; Session provenance stays in its caller guard. */
async function projectAdmittedAccountCustody(
  input: RequesterAccountActionAuthorizationInput,
  isCustodyLive: () => boolean = () => true,
  isPreparationCurrent = () => input.bootstrap.isCurrent(),
  admittedCurrentness?: AccountEncryptionCurrentnessResponse,
): Promise<ExternalActionExecutionAuthorizationV1 | null> {
  const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
  const { bootstrap } = input;
  const stamp = bootstrap.attribution;
  const refused = (phase: string) => { refuseExternalActionPhase(phase, stamp.machineId, undefined, parsed.success ? {
    ...readSessionInputAdmissionDiagnostic(parsed.data.binding), refusalBranch: phase,
  } : undefined); return null; };
  if (!parsed.success) return refused('requester_projection_root');
  let phase = 'requester_projection_currentness';
  try {
    if (!await isPreparationCurrent()) return refused('requester_projection_custody');
    if (input.signal?.aborted) return refused('requester_projection_cancelled');
    const currentness = admittedCurrentness ?? await readRequesterAccountEncryptionCurrentness({ accountId: stamp.accountId, token: bootstrap.credentials.token,
      serverBaseUrl: bootstrap.serverHttpBaseUrl, ...(input.signal ? { signal: input.signal } : {}) });
    if (parsed.data.binding.accountEncryptionMode !== undefined
      && parsed.data.binding.accountEncryptionMode !== currentness.mode) return refused('requester_projection_mode');
    const materialSnapshot = currentness.mode === 'plain' ? null : createCliAccountScopedCryptoMaterialSnapshot(bootstrap.credentials);
    // After rotation the rows open with the current root the canonical owner admits;
    // custody holding only predecessor material (an API-token grant) keeps that material.
    const rotatedContent = currentness.mode === 'e2ee' && currentness.rotatedContentKeyFingerprint
      ? await admitRotatedAccountContent(currentness, bootstrap.credentials, 'read', input.signal) : null;
    const material = currentness.rotatedContentKeyFingerprint ? rotatedContent?.material ?? null : materialSnapshot?.material ?? null;
    if (currentness.mode === 'e2ee' && !material && !input.accountMaterialWithheld) return refused('requester_projection_material');
    if (!await isPreparationCurrent()) return refused('requester_projection_custody');
    if (input.signal?.aborted) return refused('requester_projection_cancelled');
    phase = 'requester_projection_cipher';
    // Withheld custody keeps the requester's Project rows closed: a read names the missing input.
    const cipher = currentness.mode === 'e2ee' && !material ? { open: (): never => {
      throw createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_material_unavailable',
        error: 'requester_account_material_unavailable', effectAttempted: false });
    } } : createProjectAccountRowCipherV1({ mode: currentness.mode,
      material,
      writePolicy: admitAccountWritePolicy({ mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null }),
      randomBytes: length => new Uint8Array(randomBytes(length)) });
    const isCurrent = async (): Promise<boolean> => {
      const diagnose = (phase: 'requester_projection_cancelled' | 'requester_projection_custody'
        | 'requester_projection_observation' | 'requester_projection_encryption_currentness') => {
        recordRequesterCurrentnessRefusal(phase === 'requester_projection_cancelled' ? 'local_abort_signal'
          : phase === 'requester_projection_custody' ? 'installation_custody' : 'observed_account_encryption_currentness');
        if (parsed.data.binding.actionId === 'session.message.send') refused(phase);
      };
      try {
        if (input.signal?.aborted) { diagnose('requester_projection_cancelled'); return false; }
        if (!isCustodyLive()) { diagnose('requester_projection_custody'); return false; }
        const scope = { accountId: stamp.accountId, token: bootstrap.credentials.token,
          serverBaseUrl: bootstrap.serverHttpBaseUrl, ...(input.signal ? { signal: input.signal } : {}) };
        const isLocalCustodyCurrent = async () => {
          if (input.signal?.aborted) { diagnose('requester_projection_cancelled'); return false; }
          if (!await bootstrap.isCurrent()) { diagnose('requester_projection_custody'); return false; }
          if (input.signal?.aborted) { diagnose('requester_projection_cancelled'); return false; }
          if (!isCustodyLive()) { diagnose('requester_projection_custody'); return false; }
          return true;
        };
        if (!admittedCurrentness) {
          // The reader fences an exact credential's borrowed observation; an independent
          // Session instead retains its own fresh authenticated HTTP currentness.
          return await readRequesterAccountEncryptionCurrentness(scope, async next => {
            if (!sameRequesterAccountEncryptionCurrentness(next, currentness) && !onlySwitchedWriteRule(currentness, next)) {
              diagnose('requester_projection_encryption_currentness'); return false;
            }
            return await isLocalCustodyCurrent();
          });
        }
        // Content sealed under the older rule is still refused by the Home; the admitted person and keys did not change.
        let latest = isRequesterAccountEncryptionCurrentnessObserved(scope, currentness) ? currentness
          : peekObservedAccountEncryptionCurrentness(scope)
            // Missing live evidence is not revocation: another Session of this person may just have ended.
            ?? await readRequesterAccountEncryptionCurrentnessAgain(scope);
        for (;;) {
          if (!latest || !sameRequesterAccountEncryptionCurrentness(currentness, latest) && !onlySwitchedWriteRule(currentness, latest)) {
            diagnose('requester_projection_observation'); return false;
          }
          if (!await isLocalCustodyCurrent()) return false;
          if (isRequesterAccountEncryptionCurrentnessObserved(scope, latest)) return true;
          // The connection changed hands during the check above. Each further turn needs another such change.
          latest = await readRequesterAccountEncryptionCurrentnessAgain(scope);
        }
      } catch (error) { refuseExternalActionPhase('requester_projection_currentness', stamp.machineId, error, {
        ...readSessionInputAdmissionDiagnostic(parsed.data.binding), refusalBranch: 'exception',
      }); rethrowRequesterHomeReadFailure(error); return recordRequesterCurrentnessRefusal('currentness_exception'); }
    };
    // Loaded only when a real admitted invocation asks for private Account ports.
    phase = 'requester_projection_ports';
    const { createCredentialedAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
    const artifacts = createCredentialedAccountArtifactStore(bootstrap.credentials, { serverIdentityId: input.serverIdentityId });
    const { projectAccountArtifactToPromptLibraryStoredArtifact } = await import('@/session/actions/approvals/artifactStore');
    const sentRows = input.invocation?.requesterPolicy?.projectRows;
    const projection: ExternalActionRequesterAccountProjectionV1 = {
      accountId: stamp.accountId, serverId: stamp.serverId,
      accountEncryptionMode: currentness.mode, projectAccountRowCipher: cipher, isCurrent,
      ...(currentness.mode === 'e2ee' && !material ? { projectRequestRows: sentRows ? { sent: sentRows, current: sentRows.workspaceRefs } : null } : {}),
      resolveProjectTrustRowCipher: async () => {
        const { createProjectSetupTrustRowCipher } = await import('@/workspaces/projectSetup/projectSetupTrust');
        const { resolveCliAccountContentStorageForIdentity } = await import('@/api/client/accountKvJsonTransport');
        const admitted = await resolveCliAccountContentStorageForIdentity({ currentness, credentials: bootstrap.credentials,
          signal: input.signal, shouldContinue: isCustodyLive, predecessor: 'read' });
        return createProjectSetupTrustRowCipher({ mode: admitted.mode, material: admitted.material,
          writePolicy: admitted.admittedWritePolicy });
      },
      authoringMemoryRowCipher: await createRequesterAuthoringMemoryRowCipher(currentness.mode, material,
        () => resolveCliAccountContentStorageContext({
          credentials: bootstrap.credentials, serverBaseUrl: bootstrap.serverHttpBaseUrl,
          signal: input.signal, shouldContinue: isCustodyLive,
        })),
      // Signed retained effects use the target Session custody at the next hop.
      sealRequesterAccountContext: isForeignRetainedSessionAction(parsed.data.binding) ? undefined : async request => {
        if (request.authorization.binding.accountId !== stamp.accountId
          || request.authorization.binding.serverIdentityId !== input.serverIdentityId || !await isCurrent()) return null;
        try {
          const { purpose, authorization: { binding } } = request;
          const recipient = purpose.kind === 'machine_rpc' ? purpose.recipient
            : purpose.kind === 'workspace_sync_prepare' ? purpose.controller : undefined;
          const credentials = await prepareRequesterCredentials(bootstrap.credentials, {
            machineId: recipient?.machineId ?? binding.machineId,
            ownMachine: (readRequesterAccountContextTargetOwnerAccountIdV1(request.authorization, purpose)
              ?? request.destinationCustodianAccountId) === stamp.accountId,
            serverHttpBaseUrl: bootstrap.serverHttpBaseUrl, signal: input.signal });
          const sealed = sealExternalActionRequesterAccountContextV1({ ...request, credentials,
            accountProofKeys: resolveAccountProofKeys(bootstrap.credentials),
            ...(input.invocation ? { invocation: input.invocation } : {}),
            randomBytes: length => new Uint8Array(randomBytes(length)) });
          return await isCurrent() ? sealed : null;
        } catch (error) {
          refuseExternalActionPhase('requester_custody_seal', stamp.machineId, error);
          rethrowRequesterHomeReadFailure(error);
          if (parseActionExecuteFailure(error) || error instanceof PairingContentRelinkRequiredError) throw error;
          const code = 'requester_account_custody_seal_failed';
          throw createActionExecuteFailureError({
            ok: false, errorCode: code, error: code, effectAttempted: false,
            failureCause: { ...projectActionFailureCauseV1(error, 'requester.custody_seal'), errorCode: code },
          });
        }
      },
      resolveMachineContentEncryptionContext: async row => {
        const context = await resolvePublishedMachineEncryptionContext({ credentials: bootstrap.credentials,
          machineId: row.id, expectedAccountMode: row.access?.resourceMode ?? row.storageMode ?? currentness.mode,
          access: row.access, publishedDataEncryptionKey: row.dataEncryptionKey, machineKind: row.kind,
          installationId: row.installationId, runnerContentKeyBinding: row.runnerContentKeyBinding });
        return context.encryptionMode === 'plain' ? { encryptionMode: 'plain' as const }
          : { ...context, encryptionMode: 'e2ee' as const };
      },
      readOwnSessionWorkspace: async request => {
        if (request.machineId !== stamp.machineId || request.signal?.aborted || !await isCurrent()) return null;
        try {
          const { readOwnSessionMachineWorkspace } = await import('@/session/machineControlLocality');
          return await readOwnSessionMachineWorkspace({ ...request, credentials: bootstrap.credentials,
            serverHttpBaseUrl: bootstrap.serverHttpBaseUrl });
        } catch (error) { refuseExternalActionPhase('requester_workspace_read', stamp.machineId, error); rethrowRequesterHomeReadFailure(error); return null; }
      },
      readArtifact: async (ref, options) => {
        if (!await isServerProfileHomeIdentity(stamp.serverId, ref.serverId) || options?.signal?.aborted || !await isCurrent()) return null;
        try {
          const root = parsed.data.binding;
          const appUpdate = root.actionId === 'registries.updates.check' && root.registryAppUpdateAdmission !== undefined;
          const preparation = root.deploymentPreparationAdmission;
          const setup = deploymentPreparationOperationForActionV1(root.actionId) === 'setup' && preparation?.operation === 'setup';
          const sourcePublication = root.actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1 && options?.projectSourceId !== undefined;
          const acceptedSetup = root.actionId === PROJECT_SETUP_SET_ACTION_ID_V1;
          const read = root.deploymentReadAdmission;
          const telemetryActionId = read !== undefined && 'telemetryCollector' in read
            ? formatQualifiedPluginActionId(read.action) : undefined;
          const telemetryReadDocument = isDeploymentTelemetryCompareAdmissionV1(read)
            || root.actionId === ACTION_INVOKE_ACTION_ID_V1 && root.deploymentTelemetryRead !== undefined
                && (telemetryActionId === TELEMETRY_FUNNEL_READ_ACTION_ID_V1 || telemetryActionId === TELEMETRY_FUNNEL_SET_ACTION_ID_V1);
          const signedDocument = appUpdate || setup || sourcePublication || acceptedSetup || telemetryReadDocument;
          const supplied = ExternalActionExecutionAuthorizationV1Schema.safeParse(options?.authorization);
          const http = options?.authorization?.requesterHttpProjection;
          if (signedDocument && (!supplied.success || supplied.data.token !== parsed.data.token || !sameStrictJsonValue(supplied.data.binding, root)
            || !http || http.accountId !== stamp.accountId || http.serverId !== stamp.serverId
            || http.serverIdentityId !== input.serverIdentityId
            || normalizeServerHttpBaseUrl(http.serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(bootstrap.serverHttpBaseUrl)
            || !await http.isCurrent())) return null;
          const authorizationHeaders: import('@/api/artifacts/accountArtifactStore').ArtifactRequestAuthorizationHeaders | undefined = signedDocument
            ? async request => {
              const headers = http && await http.createRequestHeaders({ ...request,
                effectActionId: acceptedSetup ? PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1.artifactRead : root.actionId,
                ...(options?.signal ? { signal: options.signal } : {}) });
              if (!headers || headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER] !== parsed.data.token)
                throw Object.assign(new Error('project_requester_authority_unavailable'), { code: 'project_requester_authority_unavailable' });
              return { ...headers, [requesterAccountEncryptionMode]: currentness.mode };
            } : undefined;
          const artifact = await runWithServerHttpBaseUrl(bootstrap.serverHttpBaseUrl,
            () => artifacts.read(ref.artifactId, { ...(options?.signal ? { signal: options.signal } : {}), includeSharedAudience: false,
              ...(options?.projectSourceId ? { projectSourceId: options.projectSourceId } : {}),
              ...(options?.projectSourcePatch ? { projectSourcePatch: options.projectSourcePatch } : {}),
              ...(options?.bodyVersion === undefined ? {} : { bodyVersion: options.bodyVersion }),
              ...(authorizationHeaders ? { authorizationHeaders, prepareRecipients: sourcePublication } : {}) }));
          if (!artifact || artifact.artifactId !== ref.artifactId) return null;
          const promptLibraryArtifact = projectAccountArtifactToPromptLibraryStoredArtifact(artifact);
          return { artifactId: artifact.artifactId, header: artifact.header,
            ...(signedDocument ? { document: { artifactId: artifact.artifactId, header: artifact.header,
              body: artifact.body, revision: artifact.revision } } : {}),
            ...(promptLibraryArtifact ? { promptLibraryArtifact } : {}) };
        } catch (error) { refuseExternalActionPhase('requester_artifact_read', stamp.machineId, error); rethrowRequesterHomeReadFailure(error); return null; }
      },
    };
    // Session custody already owns this material. Keep it host-private, just
    // like its existing ciphers; signed HTTP still owns each resource read.
    Object.defineProperty(projection, requesterAccountMaterial, { enumerable: false,
      value: materialSnapshot ?? undefined });
    Object.defineProperty(projection, requesterDeploymentArtifacts, { value: artifacts, enumerable: false });
    const carrier: ExternalActionExecutionAuthorizationV1 = { ...parsed.data };
    const requesterHttpProjection = input.authorization.requesterHttpProjection;
    if (requesterHttpProjection) {
      Object.defineProperty(carrier, 'requesterHttpProjection', {
        value: requesterHttpProjection, enumerable: false,
      });
    }
    // Private ports must not enter JSON, signed wire bodies, approval records,
    // logs, or RPC forwarding. Strict wire parsing also drops this local facet.
    Object.defineProperty(carrier, 'requesterAccountProjection', { value: projection, enumerable: false });
    Object.defineProperty(projection, requesterActionContext, { enumerable: false, value: Object.freeze({
      authorization: carrier, credentials: bootstrap.credentials, serverHttpBaseUrl: bootstrap.serverHttpBaseUrl, isCurrent,
      resolveEncryption: createRequesterEncryptionResolver(bootstrap.credentials, input.serverIdentityId, isCurrent),
      ...(bootstrap.readAccountSettings ? { readAccountSettings: bootstrap.readAccountSettings } : {}),
    } satisfies RequesterAccountActionTransportContext) });
    Object.freeze(projection);
    return Object.freeze(carrier);
  } catch (error) { refuseExternalActionPhase(phase, stamp.machineId, error, {
    ...readSessionInputAdmissionDiagnostic(input.authorization.binding), refusalBranch: 'exception',
  }); rethrowRequesterHomeReadFailure(error); return null; }
}

/** Consumes already-admitted ports at the exact installed receiver; never opens installed credentials. */
export type AdmittedRequesterAccountReadRuntime = Readonly<{
  serverId: string; machineId: string; accountId: string; serverHttpBaseUrl: string;
  accountAuthorization: ExternalActionExecutionAuthorizationV1; isCurrent(): Promise<boolean>;
}>;

/** Structural custody binding; the receiving Home still authorizes each read. */
export function readAdmittedRequesterAccountReadRuntime(input: Readonly<{
  ingress: RpcHandlerContext; serverId: string; machineId: string; installationId: string;
  isInstalledCurrent(): boolean | Promise<boolean>;
}>): AdmittedRequesterAccountReadRuntime | null {
  const { ingress } = input;
  const admission = ingress.machineAdmission;
  const authorization = ingress.callerInputAuthorization;
  const account = authorization?.requesterAccountProjection;
  const http = authorization?.requesterHttpProjection;
  const packet = ingress.workspaceSyncSourceExecution;
  // RpcHandlerManager already matched this signed projection to the decrypted
  // job before opening requester custody. The retained packet keeps E2EE bytes.
  const deploymentChild = packet?.externalActionExecution.deploymentChildRouting;
  // The one cross-Machine child owner names the family; each keeps its operand facts here.
  const childFamily = packet?.method.startsWith(`${input.machineId}:`) ? readReviewedMachineRpcChildFamilyV1({
    binding: authorization?.binding, effectActionId: packet.externalActionExecution.effectActionId,
    method: packet.method.slice(packet.method.indexOf(':') + 1), target: { machineId: input.machineId, installationId: input.installationId },
    reviewedChild: packet.externalActionExecution.reviewedChild }) : null;
  const forwardedMove = (childFamily === 'stop' ? isSessionStopChildV1({ rootActionId: authorization?.binding.actionId ?? '',
      effectActionId: packet?.externalActionExecution.effectActionId ?? '', method: RPC_METHODS.STOP_SESSION,
      target: packet?.externalActionExecution.target, params: packet?.params })
    : childFamily === 'setup_plan' || childFamily === 'backup_receiver_setup' ? admission?.role === 'manage'
    : childFamily === 'deployment' ? deploymentChild?.machineId === input.machineId && deploymentChild.installationId === input.installationId
      && deploymentChild.actionId === packet?.externalActionExecution.effectActionId
    : childFamily !== null) && packet?.originalActionEnvelope
    && ingress.originalActionEnvelope && sameStrictJsonValue(packet.originalActionEnvelope, ingress.originalActionEnvelope)
    && authorization !== undefined && packet.externalActionExecution.authorization.token === authorization.token
    && sameStrictJsonValue(packet.externalActionExecution.authorization.binding, authorization.binding)
    && packet.method.startsWith(`${input.machineId}:`);
  if (!admission || !authorization || !account || !http || !ingress.verifyMachineAdmissionCurrent
    || admission.machineId !== input.machineId || admission.installationId !== input.installationId
    || !forwardedMove && (authorization.binding.machineId !== input.machineId || authorization.binding.installationId !== input.installationId
        || authorization.binding.custodianAccountId !== admission.custodianAccountId)
    || authorization.binding.accountId !== admission.actorAccountId
    || account.accountId !== admission.actorAccountId || http.accountId !== account.accountId
    || account.serverId !== input.serverId || http.serverId !== input.serverId
    || http.serverIdentityId !== authorization.binding.serverIdentityId
    || account.accountEncryptionMode !== authorization.binding.accountEncryptionMode
    || http.accountEncryptionMode !== account.accountEncryptionMode) return null;
  const isCurrent = async () => {
    try { return !ingress.signal.aborted && await input.isInstalledCurrent()
      && await ingress.verifyMachineAdmissionCurrent!() && await account.isCurrent() && await http.isCurrent()
      && !ingress.signal.aborted && await input.isInstalledCurrent(); }
    catch (error) { refuseExternalActionPhase('requester_read_runtime_currentness', input.machineId, error); return false; }
  };
  return { serverId: input.serverId, machineId: input.machineId, accountId: account.accountId,
    accountAuthorization: authorization, serverHttpBaseUrl: http.serverHttpBaseUrl, isCurrent };
}

export async function resolveAdmittedRequesterAccountReadRuntime(input: Parameters<typeof readAdmittedRequesterAccountReadRuntime>[0]): Promise<AdmittedRequesterAccountReadRuntime | null> {
  const runtime = readAdmittedRequesterAccountReadRuntime(input);
  return runtime && await runtime.isCurrent() ? runtime : null;
}

type RequesterAccountActionAdmissionInput = Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  deploymentChildExecution?: import('@happier-dev/protocol/socketRpc').WorkspaceSyncSourceExecutionV1;
  deploymentChild?: import('@happier-dev/protocol').DeploymentChildRpcV1;
  purpose?: ExternalActionRequesterAccountContextPurposeV1;
  invocation?: ExternalActionRequesterInvocationV1;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
  runSignIns?: WorkflowRunSignInsV1;
  /** The person's Allow settled this stored Ask; its replay consumes that decision and carries no device policy. */
  approvedAskReplay?: true;
  credentials: StoredCredentials;
  serverId: string;
  serverIdentityId: string;
  serverHttpBaseUrl: string;
  isCurrent(): Promise<boolean>;
  /** Supplied by the installed owner after root admission; never a transported fact. */
  isCustodyCurrent?: () => Promise<boolean>;
  /** Installed host lifetime only; excludes finite request cancellation and Home root verification. */
  isRetainedCustodyCurrent?: () => Promise<boolean>;
  /** Transferred only after successful admission; runs at final retained retirement. */
  onRetire?: () => Promise<void>;
  signal?: AbortSignal;
}>;

const MAX_VERIFIED_REQUESTER_ACCOUNT_SETTINGS_CACHE_ENTRIES = 64;

type VerifiedRequesterAccountSettingsCacheEntry = Readonly<{
  baseKey: string;
  settingsVersion: number;
  context: AccountSettingsContext;
}>;

const verifiedRequesterAccountSettingsCache = new Map<string, VerifiedRequesterAccountSettingsCacheEntry>();

function computeSettingsSecretsReadKeysFingerprint(keys: readonly Uint8Array[]): string {
  const hash = createHash('sha256');
  hash.update(String(keys.length), 'utf8');
  for (const key of keys) {
    hash.update(':', 'utf8');
    hash.update(String(key.byteLength), 'utf8');
    hash.update(':', 'utf8');
    hash.update(key);
  }
  return hash.digest('hex');
}

function buildVerifiedRequesterAccountSettingsBaseKey(input: Readonly<{
  scopeKey: string;
  serverHttpBaseUrl: string;
  token: string;
  mode: 'plain' | 'e2ee';
  settingsSecretsReadKeys: readonly Uint8Array[];
}>): string {
  const tokenFingerprint = createHash('sha256').update(input.token, 'utf8').digest('hex');
  const keysFingerprint = computeSettingsSecretsReadKeysFingerprint(input.settingsSecretsReadKeys);
  return JSON.stringify([
    input.scopeKey,
    normalizeServerHttpBaseUrl(input.serverHttpBaseUrl),
    tokenFingerprint,
    input.mode,
    keysFingerprint,
  ]);
}

function buildVerifiedRequesterAccountSettingsCacheKey(baseKey: string, settingsVersion: number): string {
  return `${baseKey}\0${settingsVersion}`;
}

export function assertRequesterActionPolicy(
  policy: ExternalActionRequesterInvocationV1['requesterPolicy'],
  invocationRoot: ExternalActionExecutionAuthorizationV1['binding'],
): void {
  // This receiver cannot read the requester's Settings. The choice sealed for this request counts for it;
  // a Settings change made meanwhile counts from the person's next request.
  if (policy?.actionId !== invocationRoot.actionId || policy.requestId !== invocationRoot.requestId) {
    throw createRequesterSettingsUnavailableError('requester_actions_policy');
  }
}

function isValidAttestedSettingsVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function hasWarmVerifiedRequesterAccountSettings(baseKey: string): boolean {
  for (const entry of verifiedRequesterAccountSettingsCache.values()) {
    if (entry.baseKey === baseKey) return true;
  }
  return false;
}

function readVerifiedRequesterAccountSettings(baseKey: string, settingsVersion: number): AccountSettingsContext | null {
  const cacheKey = buildVerifiedRequesterAccountSettingsCacheKey(baseKey, settingsVersion);
  const entry = verifiedRequesterAccountSettingsCache.get(cacheKey);
  if (
    !entry
    || entry.settingsVersion !== settingsVersion
    || entry.context.settingsVersion !== settingsVersion
    || entry.context.source !== 'network'
  ) {
    return null;
  }
  verifiedRequesterAccountSettingsCache.delete(cacheKey);
  verifiedRequesterAccountSettingsCache.set(cacheKey, entry);
  return entry.context;
}

function writeVerifiedRequesterAccountSettings(baseKey: string, context: AccountSettingsContext): void {
  if (context.source !== 'network' || !isValidAttestedSettingsVersion(context.settingsVersion)) return;
  const cacheKey = buildVerifiedRequesterAccountSettingsCacheKey(baseKey, context.settingsVersion);
  for (const [existingKey, existingEntry] of verifiedRequesterAccountSettingsCache.entries()) {
    if (existingEntry.baseKey === baseKey) {
      verifiedRequesterAccountSettingsCache.delete(existingKey);
    }
  }
  while (verifiedRequesterAccountSettingsCache.size >= MAX_VERIFIED_REQUESTER_ACCOUNT_SETTINGS_CACHE_ENTRIES) {
    const oldestKey = verifiedRequesterAccountSettingsCache.keys().next().value;
    if (oldestKey === undefined) break;
    verifiedRequesterAccountSettingsCache.delete(oldestKey);
  }
  verifiedRequesterAccountSettingsCache.set(cacheKey, Object.freeze({
    baseKey,
    settingsVersion: context.settingsVersion,
    context: Object.freeze({ ...context, whenRefreshed: null }),
  }));
}

export function resetVerifiedRequesterAccountSettingsCacheForTests(): void {
  verifiedRequesterAccountSettingsCache.clear();
}

type ReceivingMachineAdmission = Pick<NonNullable<RpcHandlerContext['machineAdmission']>, 'custodianAccountId' | 'role'>;

export async function admitRequesterAccountActionContext(input: RequesterAccountActionAdmissionInput): Promise<RequesterAccountActionContext | null> {
  return await admitRequesterAccountActionContextForAccount(input);
}

async function admitRequesterAccountActionContextForAccount(
  input: RequesterAccountActionAdmissionInput & Readonly<{
    /** Own work wakes another person's controller or runs a deploy step on their computer, which needs no Account content.
     * Other forwarded work does and is refused. */
    foreignReceiver?: true;
    /** Work forwarded here runs with this computer's admission, not that of the computer that sent it. */
    receivingAdmission?: ReceivingMachineAdmission;
  }>,
  resolveAuthenticatedAccountId?: (signal?: AbortSignal) => Promise<string | null | undefined>,
  ownCustody?: Pick<PrepareRequesterAccountActionContextInput, 'ownCredentials'> & Readonly<{ provenRequest: ProvenRequesterRequestV1 }>,
): Promise<RequesterAccountActionContext | null> {
  let credentials = input.credentials;
  const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
  const refuseAdmission = (phase: string, refusalBranch: string, error?: unknown, observedAccountEncryptionMode?: 'plain' | 'e2ee') => {
    refuseExternalActionPhase(phase, parsed.success ? parsed.data.binding.machineId : 'unavailable', error, parsed.success ? {
      ...readSessionInputAdmissionDiagnostic(parsed.data.binding), observedAccountEncryptionMode, refusalBranch,
    } : undefined); return null;
  };
  if (!parsed.success) return refuseAdmission('requester_admission', 'schema');
  if (parsed.data.binding.serverIdentityId !== input.serverIdentityId) return refuseAdmission('requester_admission', 'home');
  if (input.signal?.aborted) return refuseAdmission('requester_admission', 'cancelled');
  if (!await input.isCurrent()) return refuseAdmission('requester_admission', 'currentness');
  let observation: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness> | undefined;
  let admitted = false;
  let live = true;
  let settingsPublication: ReturnType<typeof createRequesterAccountSettingsPublication> | undefined;
  let savedSecrets: SavedSecretOperationContextV1 | undefined;
  const isCurrent = async () => {
    if (!live) return recordRequesterCurrentnessRefusal('installation_custody');
    if (input.signal?.aborted) return recordRequesterCurrentnessRefusal('local_abort_signal');
    if (!await (input.isCustodyCurrent ?? input.isCurrent)()) return recordRequesterCurrentnessRefusal('installation_custody');
    if (!live) return recordRequesterCurrentnessRefusal('installation_custody');
    if (input.signal?.aborted) return recordRequesterCurrentnessRefusal('local_abort_signal');
    return true;
  };
  const sourcePreparation = input.purpose?.kind === 'workspace_sync_prepare' && input.isCustodyCurrent !== undefined;
  // SOURCE constructors consume installed custody, but retained ports and Settings
  // refresh keep the exact signed request's full currentness owner.
  const isProjectionCurrent = sourcePreparation
    ? input.isCurrent
    : isCurrent;
  let phase = 'requester_profile';
  const refused = (branch = phase, observedMode?: 'plain' | 'e2ee') => refuseAdmission(phase, branch, undefined, observedMode);
  try {
    const trace = <T>(stage: string, operation: () => T | Promise<T>) => runTracedExternalActionStage(
      parsed.data.binding.actionId, parsed.data.binding.requestId, stage, operation);
    // Admit the requester identity before opening its observation. One witness
    // then supplies both encryption identity and this admission's Settings floor.
    const authenticatedAccountId = await resolveAuthenticatedAccountId?.(input.signal);
    const accountId = authenticatedAccountId === undefined
      ? (await trace('requester.profile', () => runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () =>
        fetchAccountProfile({ token: credentials.token, projection: 'self', ...(input.signal ? { signal: input.signal } : {}) })))).id
      : authenticatedAccountId;
    if (accountId !== parsed.data.binding.accountId) return refused('profile_identity');
    if (ownCustody) {
      phase = 'requester_own_machine_keys';
      // This computer's own keys decide whether a reported Plain mode applies.
      const reportedMode = parsed.data.binding.accountEncryptionMode;
      if (reportedMode === undefined) return refused('mode');
      const mode = await admitCliReportedAccountMode(reportedMode, ownCustody.ownCredentials ?? { encryption: null });
      if (mode === 'e2ee') {
        const installed = ownCustody.ownCredentials && await readOwnSignInForEncryptedRequest(ownCustody.ownCredentials, input.serverHttpBaseUrl);
        // Anybody can seal a deployment step to this computer, so its owner proves the step with every kind of sign-in.
        if (input.purpose?.kind === 'machine_rpc' && input.purpose.method === RPC_METHODS.DAEMON_DEPLOYMENT_CHILD) {
          if (!installed) throw createActionExecuteFailureError(createOwnMachineAccountKeysFailure());
          requireOwnMachineAccountKeyProof(installed, ownCustody.provenRequest);
        }
        credentials = await attachOwnMachineAccountKeys({ requester: credentials, requesterAccountId: accountId, installed,
          evidence: { kind: 'request', proven: ownCustody.provenRequest } });
      }
    }
    if (input.signal?.aborted) return refused('cancelled');
    if (parsed.data.binding.accountEncryptionMode === 'plain') credentials = withoutHistoricalAccountKeys(credentials);
    phase = 'requester_encryption_currentness';
    bindRequesterSessionCredentialScope(credentials, { serverId: input.serverId, serverHttpBaseUrl: input.serverHttpBaseUrl });
    const olderSourceCredentials = ownCustody && parsed.data.binding.accountEncryptionMode === 'plain'
      && parsed.data.binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
      ? readOlderSourceCredentials({ requester: credentials, installed: ownCustody.ownCredentials, proven: ownCustody.provenRequest })
      : undefined;
    observation = acquireRequesterAccountEncryptionCurrentness({ accountId: parsed.data.binding.accountId,
      token: credentials.token, serverBaseUrl: input.serverHttpBaseUrl });
    const settingsSecretsReadKeys = deriveSettingsSecretsReadKeysForCredentials(credentials);
    const settingsScopeKey = runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () => createAccountSettingsScopeKey({
      cachePath: resolveAccountSettingsCachePath(credentials),
      token: credentials.token,
    }));
    const expectedMode = parsed.data.binding.accountEncryptionMode;
    const expectedSettingsBaseKey = expectedMode !== undefined
      ? buildVerifiedRequesterAccountSettingsBaseKey({
        scopeKey: settingsScopeKey,
        serverHttpBaseUrl: input.serverHttpBaseUrl,
        token: credentials.token,
        mode: expectedMode,
        settingsSecretsReadKeys,
      })
      : null;
    const hasWarmSettingsCandidate = expectedSettingsBaseKey !== null
      && hasWarmVerifiedRequesterAccountSettings(expectedSettingsBaseKey);
    const invocationRoot = parsed.data.binding;
    const selectedProviderConnection = input.invocation?.selectedProviderConnection;
    const foreignRequester = input.purpose?.kind === 'external_action'
      && invocationRoot.accountId !== invocationRoot.custodianAccountId;
    if (selectedProviderConnection && (!foreignRequester || !requesterProviderConnectionReaderV1(invocationRoot.actionId)
      || invocationRoot.target.kind !== 'machine' || invocationRoot.target.machineId !== selectedProviderConnection.machineId)) {
      return refused('selected_provider_connection');
    }
    const plainDeploymentRead = isPlainDeploymentReadInvocationTransportV1(invocationRoot);
    const foreignInvocation = foreignRequester && (selectedProviderConnection !== undefined
      || parsed.data.invocationTransportKey !== undefined
        && (expectedMode === 'e2ee' || plainDeploymentRead));
    // D1: another person's Machine receives the requester's sign-in and no Account key.
    const accountMaterialWithheld = (input.foreignReceiver === true || invocationRoot.accountId !== invocationRoot.custodianAccountId)
      && expectedMode === 'e2ee' && credentials.encryption === null;
    const canPrefetchSettingsInParallel = !foreignInvocation && !accountMaterialWithheld && !hasWarmSettingsCandidate
      && expectedMode !== undefined
      && (expectedMode === 'plain' ? credentials.encryption === null : credentials.encryption !== null);
    // The guest's Machine RPC can come online ahead of its Account observation.
    // Keep an admitted enrollment child attached to its own cancellation lifetime.
    const waitForReconnect = input.signal && input.purpose?.kind === 'external_action'
      && parsed.data.binding.managedContinuation !== undefined
      && isManagedEnrollmentPolicyChildActionIdV1(parsed.data.binding.actionId);
    const readCurrentness = () => trace('requester.encryption_currentness', () => observation!.readWitness(input.signal, {
      refresh: true, ...(waitForReconnect ? { waitForReconnect: true } : {}),
    }));
    const readAccountSettings = (mode: 'plain' | 'e2ee', minSettingsVersion?: number | null, signal = input.signal) =>
      trace('requester.settings', () => runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () => bootstrapAccountSettingsContext({
        credentials, mode: 'blocking', refresh: 'force', publication: 'invocation',
        caller: 'requester_action_admission',
        allowCacheFallback: false,
        ...(signal ? { signal } : {}),
        expectedAccountEncryptionMode: mode, honorAccountSettingsModeEnv: false,
        ...(typeof minSettingsVersion === 'number' ? { minSettingsVersion } : {}),
        shouldCommit: () => live && !input.signal?.aborted,
      })));
    let currentnessOutcome: PromiseSettledResult<Awaited<ReturnType<NonNullable<typeof observation>['readWitness']>>>;
    let prefetchedSettingsOutcome: PromiseSettledResult<AccountSettingsContext | undefined>;
    if (canPrefetchSettingsInParallel) {
      const prefetchAbort = new AbortController();
      const onInputAbort = () => prefetchAbort.abort(input.signal?.reason);
      if (input.signal?.aborted) prefetchAbort.abort(input.signal.reason);
      else input.signal?.addEventListener('abort', onInputAbort, { once: true });
      const currentnessPromise = readCurrentness();
      void currentnessPromise.catch(() => { prefetchAbort.abort(); });
      try {
        [currentnessOutcome, prefetchedSettingsOutcome] = await Promise.allSettled([
          currentnessPromise,
          readAccountSettings(expectedMode, undefined, prefetchAbort.signal),
        ]);
      } finally {
        input.signal?.removeEventListener('abort', onInputAbort);
      }
    } else {
      [currentnessOutcome, prefetchedSettingsOutcome] = await Promise.allSettled([
        readCurrentness(),
        Promise.resolve(undefined),
      ]);
    }
    if (currentnessOutcome.status === 'rejected') throw currentnessOutcome.reason;
    const currentness = currentnessOutcome.value;
    phase = 'requester_account_mode';
    if (parsed.data.binding.accountEncryptionMode !== currentness.mode) return refused('mode', currentness.mode);
    if (currentness.mode === 'plain' ? credentials.encryption !== null
      : credentials.encryption === null && !accountMaterialWithheld) return refused('mode_material', currentness.mode);
    if (!await isCurrent()) return refused('custody', currentness.mode);
    phase = 'requester_content_key';
    if (currentness.mode === 'e2ee' && credentials.encryption && !await holdsCurrentAccountKeys(currentness, credentials, input.signal)) {
      if (ownCustody) throw createActionExecuteFailureError(createOwnMachineAccountKeysFailure());
      return refused();
    }
    // The sealed start named the guest's key. The key Home names must be that one and never replaces it.
    if (credentials.heldWorkflowRun) await requireOwnAccountSealRecipient({ credentials, homeId: input.serverIdentityId, accountId,
      signedXWingRecipient: requireAccountSealCurrentnessProofV1(currentness) });
    phase = 'requester_settings';
    if (!observation.isCurrent(currentness)) {
      const again = await readRequesterAccountEncryptionCurrentnessAgain({ accountId, token: credentials.token,
        serverBaseUrl: input.serverHttpBaseUrl, ...(input.signal ? { signal: input.signal } : {}) });
      if (!again || !sameRequesterAccountEncryptionCurrentness(currentness, again)) return refused('settings_identity');
    }
    const verifiedSettingsBaseKey = buildVerifiedRequesterAccountSettingsBaseKey({
      scopeKey: settingsScopeKey,
      serverHttpBaseUrl: input.serverHttpBaseUrl,
      token: credentials.token,
      mode: currentness.mode,
      settingsSecretsReadKeys,
    });
    const attestedSettingsVersion = isValidAttestedSettingsVersion(currentness.settingsVersion)
      ? currentness.settingsVersion
      : null;
    const cachedAccountSettings = attestedSettingsVersion !== null
      ? readVerifiedRequesterAccountSettings(verifiedSettingsBaseKey, attestedSettingsVersion)
      : null;
    // The content root never leaves the requester's own Machines, so account-scoped Settings stay closed here.
    const foreignCustodySettingsWithheld = accountMaterialWithheld && !foreignInvocation;
    let accountSettingsContext: AccountSettingsContext | null;
    if (foreignInvocation) {
      // A stored Ask's replay consumes the person's Allow, so it skips the device-policy check.
      if (!input.approvedAskReplay && (!plainDeploymentRead || invocationRoot.actionId === ACTION_INVOKE_ACTION_ID_V1)) {
        assertRequesterActionPolicy(input.invocation?.requesterPolicy, invocationRoot);
      }
      accountSettingsContext = null;
    } else if (foreignCustodySettingsWithheld) {
      if (input.invocation?.requesterPolicy?.sessionApproval || input.invocation?.requesterPolicy?.approvedAsk) {
        assertRequesterActionPolicy(input.invocation.requesterPolicy, invocationRoot);
      }
      accountSettingsContext = null;
    } else if (cachedAccountSettings) {
      assertAccountEncryptionModeAllowedByEffectiveClientRequirement(currentness.mode, cachedAccountSettings.settings);
      accountSettingsContext = cachedAccountSettings;
    } else if (canPrefetchSettingsInParallel) {
      if (prefetchedSettingsOutcome.status === 'rejected') throw prefetchedSettingsOutcome.reason;
      const prefetched = prefetchedSettingsOutcome.value!;
      // If a concurrent Settings write advanced currentness.settingsVersion past our parallel read,
      // re-read once with the authoritative version floor.
      accountSettingsContext = attestedSettingsVersion !== null
        && prefetched.settingsVersion < attestedSettingsVersion
        ? await readAccountSettings(currentness.mode, attestedSettingsVersion)
        : prefetched;
      if (accountSettingsContext.source !== 'network') return refused('settings_source');
      assertAccountEncryptionModeAllowedByEffectiveClientRequirement(currentness.mode, accountSettingsContext.settings);
      if (attestedSettingsVersion !== null) {
        writeVerifiedRequesterAccountSettings(verifiedSettingsBaseKey, accountSettingsContext);
      }
    } else {
      accountSettingsContext = await readAccountSettings(currentness.mode, currentness.settingsVersion);
      if (accountSettingsContext.source !== 'network') return refused('settings_source');
      assertAccountEncryptionModeAllowedByEffectiveClientRequirement(currentness.mode, accountSettingsContext.settings);
      if (attestedSettingsVersion !== null) {
        writeVerifiedRequesterAccountSettings(verifiedSettingsBaseKey, accountSettingsContext);
      }
    }
    if (!await isCurrent()) return refused('custody');
    const { requesterAccountContext: _sealed, managedFiniteWake, ...root } = parsed.data;
    const wakeFacts = managedFiniteWake ? (() => {
      const { requesterAccountContext: _controllerSealed, ...facts } = managedFiniteWake;
      return facts;
    })() : undefined;
    // Predecessor Workflow approvals reopen the original box. Switched foreign
    // approvals retain only their installation-sealed invocation key.
    const wire = { ...root, ...(wakeFacts ? { managedFiniteWake: wakeFacts } : {}),
      ...(root.binding.workflowActionOrigin && !root.invocationTransportKey && parsed.data.requesterAccountContext
        ? { requesterAccountContext: parsed.data.requesterAccountContext } : {}) };
    phase = 'requester_account_projection';
    const authorization = await trace('requester.account_projection', () => projectAdmittedAccountCustody({ authorization: wire,
      ...(input.invocation ? { invocation: input.invocation } : {}),
      ...(accountMaterialWithheld ? { accountMaterialWithheld: true as const } : {}),
      serverIdentityId: input.serverIdentityId, bootstrap: {
      credentials, serverHttpBaseUrl: input.serverHttpBaseUrl, isCurrent: isProjectionCurrent,
      attribution: { serverId: input.serverId, accountId, machineId: wire.binding.machineId,
        installationId: wire.binding.installationId },
    }, ...(input.signal ? { signal: input.signal } : {}) }, () => live, sourcePreparation ? isCurrent : undefined, currentness));
    if (!authorization) return refused('null_projection');
    if (!await isCurrent()) return refused('custody');
    // All asynchronous passive preparation is complete. Refuse and retire its
    // observation before constructing subscriptions or publishing private ports.
    if (sourcePreparation && !await authorization.requesterAccountProjection!.isCurrent()) return refused('currentness');
    phase = 'requester_saved_secret_context';
    const binding = parsed.data.binding;
    const savedSecretOperationContext = createInvocationSavedSecretOperationContextV1({ credentials,
      // Keep the Home-signed actor and custodian for the forge's native sign-in decision.
      machineAdmission: { actorAccountId: binding.accountId, ...(input.receivingAdmission
        ? { custodianAccountId: input.receivingAdmission.custodianAccountId, role: input.receivingAdmission.role }
        : { custodianAccountId: binding.custodianAccountId, role: binding.admittedMachineRole }) },
      snapshot: accountSettingsContext, serverHttpBaseUrl: input.serverHttpBaseUrl,
      settingsWithheld: foreignInvocation || foreignCustodySettingsWithheld,
      ...(accountMaterialWithheld ? { accountMaterialWithheld: true as const } : {}),
      ...(selectedProviderConnection ? { selectedProviderConnection } : {}),
      isCurrent: authorization.requesterAccountProjection!.isCurrent,
      captureLaunchCatalogRead: observation.captureLaunchCatalogRead,
      retainLaunchCatalogObservation: observation.retainLaunchCatalogObservation });
    savedSecrets = savedSecretOperationContext;
    if (accountSettingsContext) {
      settingsPublication = createRequesterAccountSettingsPublication({ observation, currentness, operationContext: savedSecretOperationContext });
    }
    // Admitted work keeps its authority even when this host may not read the person's private Settings.
    const context = createAdmittedRequesterAccountActionContext({ input: { ...input, credentials,
      ...(olderSourceCredentials ? { olderSourceCredentials } : {}) }, authorization, currentness,
      accountSettingsContext, savedSecretOperationContext, settingsPublication, observation,
      onRetire: async () => { live = false;
        try { settingsPublication?.dispose(); await savedSecrets?.isCurrent(); await observation?.dispose(); }
        finally { await input.onRetire?.(); } },
    });
    admitted = true;
    return context;
  } catch (error) {
    if (isExternalActionRequestAbort(error, input.signal)) throw error;
    refuseAdmission(phase, 'exception', error);
    rethrowRequesterHomeReadFailure(error);
    if (parseActionExecuteFailure(error) || isAccountModeDowngradeUnverifiedError(error)) throw error;
    if (phase === 'requester_profile' && !isAuthenticationError(error)) throw createActionExecuteFailureError({ ok: false,
      errorCode: 'internal_error', error: 'Requester Account profile could not be read.',
      failureCause: projectActionFailureCauseV1(error, 'requester.profile') });
    return null;
  }
  finally { if (!admitted) { live = false; settingsPublication?.dispose(); await observation?.dispose(); } }
}

/** A Workflow child can reuse the Account's custody when Home admitted that Account as the requester. */
export function isOriginalAccountActionCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return 'authentication' in binding
    && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    && !binding.sessionActionOrigin
    && (!binding.workflowActionOrigin || binding.accountId === binding.custodianAccountId);
}

/** Original own custody additionally requires the Machine's Account. */
export function isOriginalOwnAccountActionCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return isOriginalAccountActionCustody(binding) && binding.accountId === binding.custodianAccountId;
}

/**
 * A Session the person starts from a full sign-in on their own computer runs on that computer's
 * stored sign-in, which the computer renews, instead of the app's token, which nothing renews.
 * Only when the stored sign-in is the same Account and holds the keys Home currently publishes;
 * otherwise the start keeps the custody it was admitted with. Admission already bound the start
 * to this computer's Home and installation.
 */
export async function startsOnComputerSignIn(
  requester: Pick<RequesterAccountActionContext, 'authorization' | 'accountEncryptionCurrentness'>,
  stored: StoredCredentials, signal?: AbortSignal,
): Promise<boolean> {
  const { binding } = requester.authorization;
  return isOriginalOwnAccountActionCustody(binding)
    && await installedSignInCarriesAccount(stored, binding.accountId, { published: requester.accountEncryptionCurrentness }, signal);
}

/** An admitted Session-origin enrollment child consumes the enrolled guest's own Account custody.
 * A terminal-paired controller signs it with the same Account, as original custody accepts. */
export function isManagedEnrollmentPolicyChildAccountCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return 'authentication' in binding && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    && binding.sessionActionOrigin !== undefined && binding.managedContinuation?.controller !== undefined
    && binding.accountId === binding.custodianAccountId && isManagedEnrollmentPolicyChildActionIdV1(binding.actionId);
}

/**
 * A managing Session's Resume, forwarded from another of the same Account's Machines,
 * consumes that Account's own custody on the Session's Machine. The forwarder relays a
 * Session-origin root only between one Account's Machines (deliverAdmittedExternalActionRoot),
 * and the launch owner still rechecks the direct manager and its hold.
 */
export function isForwardedOwnAccountSessionResumeCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return 'authentication' in binding
    && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    && binding.actionId === SESSION_OPEN_ACTION_ID_V1 && binding.accountId === binding.custodianAccountId
    && !binding.workflowActionOrigin && binding.sessionActionOrigin?.caller.kind === 'session'
    && binding.sessionActionSource !== undefined && binding.sessionActionSource.machineId !== binding.machineId
    && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId;
}

export { isOriginalSessionInputAccountActionCustody };

function isForeignRetainedSessionAction(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return binding.accountId !== binding.custodianAccountId && readRetainedSessionActionRpcMethodV1(binding.actionId) !== undefined;
}

/** Eligibility for an exact retained requester without a transported Account box. */
export function isRetainedSessionAccountActionCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return isOriginalSessionInputAccountActionCustody(binding)
    || isForeignRetainedSessionAction(binding) && readRetainedSessionActionCustodyIdV1(binding) !== null;
}

/**
 * A person's own API key on a Machine somebody else owns. The key brings no sign-in and no Account key, so the
 * call runs on Home's signed permission alone and Home judges every read and write as that person.
 */
export function isGuestApiTokenActionCustody(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  if (!('credentialId' in binding) || binding.homeMcp || !binding.custodianAccountId
    || binding.accountId === binding.custodianAccountId || !isOriginalExternalActionCustody(binding)
    || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId) return false;
  // Every other Action's local work chooses its folder and system user from the sign-in, which a key doesn't bring.
  return binding.actionId === ACTION_INVOKE_ACTION_ID_V1;
}

/** A Local History read by an API key of somebody who doesn't own the Machine. It uses no Account, only this Machine's store. */
export function isGuestApiTokenLocalHistoryRead(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
  return 'credentialId' in binding && Boolean(binding.custodianAccountId) && binding.accountId !== binding.custodianAccountId
    && LOCAL_HISTORY_READ_ACTION_IDS.some(actionId => actionId === binding.actionId);
}

/** Original Session custody is available only at its signed source installation. */
export function readOriginalRequesterSessionCustodyId(binding: ExternalActionExecutionAuthorizationBindingV1): string | null {
  if (isForeignRetainedSessionAction(binding)) return readRetainedSessionActionCustodyIdV1(binding);
  if (isOriginalSessionInputAccountActionCustody(binding) && binding.target.kind === 'session') return binding.target.sessionId;
  const origin = binding.sessionActionOrigin;
  const source = binding.sessionActionSource;
  return 'authentication' in binding
    && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    && !binding.workflowActionOrigin && origin?.caller.kind === 'session'
    && source?.machineId === binding.machineId && source.installationId === binding.installationId
    ? origin.caller.sessionId : null;
}

/**
 * A member's reviewed Setup leaf on another person's Machine carries only its
 * invocation codec. The Run that dispatched it already retains the member's
 * sign-in on the installation hosting it, so that custody is the requester's.
 */
export function readWorkflowSetupRequesterRunId(binding: ExternalActionExecutionAuthorizationBindingV1): string | null {
  return 'authentication' in binding
    && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    && binding.accountId !== binding.custodianAccountId && isReviewedMachineSetupCodecV1(binding)
    && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
    ? binding.workflowActionOrigin!.runId : null;
}

type RequesterInputCustody = Pick<RequesterAccountActionCustody, 'credentials' | 'isCurrent'> & Readonly<{
  release(): Promise<void>;
}>;

type RequesterSessionInputCustody = RequesterInputCustody & Pick<AdmittedRequesterSessionBootstrap,
  'attribution' | 'serverHttpBaseUrl' | 'getBoundSessionId'> & Partial<Pick<AdmittedRequesterSessionBootstrap,
  'homeServerIdentityId' | 'accountEncryptionMode' | 'savedSecretOperationContext' | 'projectRetainedActionAccountContext'>>;

/** One installed ingress for both existing Action and Machine-RPC authorization carriers. */
export async function prepareInstalledRequesterAccountActionContext(input: Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  purpose: ExternalActionRequesterAccountContextPurposeV1;
  ownExternalSessionCloudRead?: true;
  machineId: string;
  serverId: string;
  serverHttpBaseUrl: string;
  ownCredentials?: StoredCredentials;
  /** Identity already authenticated by the installed Home owner for ownCredentials. */
  resolveAuthenticatedOwnAccountId?: (signal?: AbortSignal) => Promise<string | null | undefined>;
  /** Local host custody beyond finite ingress; never a signed root recheck. */
  isRetainedCustodyCurrent?: () => Promise<boolean>;
  /** Existing installed Session owner; never resolves custody by Account alone. */
  resolveRequesterSessionBootstrap?: (sessionId: string, attribution: AdmittedRequesterSessionBootstrap['attribution']) => Promise<RequesterSessionInputCustody | null>;
  /** The exact scoped Session's signed requester, for that person's own token input only. */
  resolveScopedRequesterSession?: (sessionId: string, attribution: AdmittedRequesterSessionBootstrap['attribution']) => Promise<ScopedRequesterSessionCustody | null>;
  /** Borrows the exact Run's requester custody already matched by the installed Workflow owner. */
  resolveWorkflowRunRequesterCustody?: (runId: string, attribution: RequesterWorkAttributionV1) => Promise<RequesterInputCustody | null>;
  /** Manager-owned recheck of the exact Home-verified signed SOURCE request, private to preparation. */
  verifyWorkspaceSyncPrepareCurrent?: () => Promise<boolean>;
  /** Manager-owned admission of the exact forwarded finite child. */
  verifyServiceMoveChildCurrent?: () => Promise<boolean>;
  deploymentChildExecution?: import('@happier-dev/protocol/socketRpc').WorkspaceSyncSourceExecutionV1;
  /** The receiving Machine's own Home-verified admission for a forwarded cross-Machine child RPC. */
  receivingAdmission?: ReceivingMachineAdmission;
  /** The daemon's name for this Home in its Session custody records. */
  requesterSessionCustodyServerId?: string;
  /** A stored Ask the person already allowed: its replay carries no device policy. */
  approvedAskReplay?: true;
  resolveCurrentMachineExecutionOriginContext(signal?: AbortSignal): Promise<CurrentMachineExecutionOriginContext | null>;
  /** Host facts for the requester's own target resolver; never a credential. */
  targetResolution?: RequesterTargetResolutionHost;
  createExecutor(context: RequesterAccountActionContext, installation: NonNullable<ReturnType<typeof readInstallationIdentityIfExistsSync>>):
    NonNullable<ExternalActionExecutionAuthorizationV1['requesterAccountExecutor']>;
  createApiTokenSessionExecutor?: (credentials: TokenOnlyCredentials) =>
    NonNullable<ExternalActionExecutionAuthorizationV1['requesterAccountExecutor']>;
  createSessionStopEffect?: (context: RequesterAccountActionContext, installation: NonNullable<ReturnType<typeof readInstallationIdentityIfExistsSync>>) =>
    NonNullable<RequesterAccountActionContext['sessionStop']>;
  signal?: AbortSignal;
}>): ReturnType<PrepareExternalActionRequesterAccountContext> {
  const installation = readInstallationIdentityIfExistsSync();
  const trace = <T>(stage: string, operation: () => T | Promise<T>) => runTracedExternalActionStage(
    input.authorization.binding.actionId, input.authorization.binding.requestId, stage, operation);
  const origin = await trace('requester.initial_origin', () => input.resolveCurrentMachineExecutionOriginContext(input.signal));
  if (!installation || !origin || origin.machineId !== input.machineId) {
    const phase = !installation ? 'requester_installation_missing'
      : !origin ? 'requester_origin_unavailable' : 'requester_origin_machine_mismatch';
    refuseExternalActionPhase(phase, input.machineId, undefined, {
      ...readSessionInputAdmissionDiagnostic(input.authorization.binding), refusalBranch: phase,
    });
    return null;
  }
  const binding = input.authorization.binding;
  const sessionId = readOriginalRequesterSessionCustodyId(binding);
  const runId = input.purpose.kind === 'external_action' ? readWorkflowSetupRequesterRunId(binding) : null;
  const custodyKey = input.purpose.kind !== 'external_action' ? null
    : !input.authorization.requesterAccountContext && sessionId !== null ? { kind: 'session' as const, sessionId }
    : runId !== null ? { kind: 'run' as const, runId } : null;
  if (custodyKey && (binding.serverIdentityId !== origin.serverIdentityId
    || binding.machineId !== input.machineId || binding.installationId !== installation.installationId)) {
    refuseExternalActionPhase('requester_session_custody', input.machineId, undefined, {
      ...readSessionInputAdmissionDiagnostic(binding),
      refusalBranch: 'session_custody',
    });
    return null;
  }
  const createSessionStopEffect = input.createSessionStopEffect;
  const installationPrivateKey = decodeBase64(installation.privateKey, 'base64url');
  const custodyAttribution = { serverId: input.serverId, accountId: binding.accountId, machineId: input.machineId,
    installationId: installation.installationId };
  const requesterSessionBootstrap = custodyKey?.kind === 'session'
    ? await input.resolveRequesterSessionBootstrap?.(custodyKey.sessionId, custodyAttribution) ?? null : null;
  // A scoped Session keeps no requester sign-in here. Its person's own token input still names
  // that exact Session, and seals the Session key itself.
  const scopedRequesterSession = custodyKey?.kind === 'session' && !requesterSessionBootstrap
    && 'credentialId' in binding && isOriginalSessionInputAccountActionCustody(binding)
    ? await input.resolveScopedRequesterSession?.(custodyKey.sessionId, custodyAttribution) ?? null : null;
  // Neither exists for a guest's stopped scoped Session: this Machine has nobody to reopen it for.
  if (custodyKey?.kind === 'session' && !requesterSessionBootstrap && !scopedRequesterSession && !input.signal?.aborted
    && 'credentialId' in binding && isOriginalSessionInputAccountActionCustody(binding)) {
    throw createActionExecuteFailureError(refuseActionOnSessionWithoutRequesterSignInV1());
  }
  const runCustody = custodyKey?.kind === 'run'
    ? await input.resolveWorkflowRunRequesterCustody?.(custodyKey.runId, custodyAttribution) ?? null : null;
  if (custodyKey?.kind === 'run' && !runCustody) {
    refuseExternalActionPhase('requester_workflow_run_custody', input.machineId, undefined, {
      ...readSessionInputAdmissionDiagnostic(binding), refusalBranch: 'workflow_run_custody',
    });
    return null;
  }
  const custody = runCustody ?? requesterSessionBootstrap ?? scopedRequesterSession;
  const isCustodyCurrent = async () => {
    const refused = (refusalBranch: string) => {
      recordRequesterCurrentnessRefusal(refusalBranch === 'cancelled' ? 'local_abort_signal' : 'installation_custody');
      if (binding.actionId === 'session.message.send') refuseExternalActionPhase('requester_installed_custody', input.machineId, undefined, {
        ...readSessionInputAdmissionDiagnostic(binding), refusalBranch,
      }); return false;
    };
    if (input.signal?.aborted) return refused('cancelled');
    if (custody && !await custody.isCurrent()) return refused('session_currentness');
    if (input.signal?.aborted) return refused('cancelled');
    return true;
  };
  return await prepareRequesterAccountActionContextWithCustody({ ...input, installationId: installation.installationId,
    ...(requesterSessionBootstrap ? { requesterSessionBootstrap } : {}),
    ...(scopedRequesterSession ? { scopedRequesterSession } : {}),
    serverIdentityId: origin.serverIdentityId, installationPrivateKey,
    // SOURCE admission brackets passive preparation with its manager-owned
    // fresh proof; its retained ports keep that full proof, not installed custody.
    // The installed Stop receiver has the same split as external Actions:
    // HTTP destinations admit signed effects; native Stop consumes the local
    // custody of the already-admitted invocation.
    // Do not repeat Home root admission while opening its private read ports.
    // An admitted finite wake likewise runs on local custody and cancellation.
    ...(input.purpose.kind === 'external_action'
      || input.purpose.kind === 'managed_finite_wake'
      || input.purpose.kind === 'workspace_sync_prepare'
      || input.purpose.kind === 'machine_rpc' && input.purpose.method === RPC_METHODS.STOP_SESSION
        && binding.actionId === 'session.stop'
      || input.purpose.kind === 'machine_rpc' && (input.purpose.recipient || input.verifyServiceMoveChildCurrent) ? { isCustodyCurrent } : {}),
    isCurrent: async () => {
      if (!await isCustodyCurrent()) return false;
      const current = await trace('requester.fresh_origin', () => input.resolveCurrentMachineExecutionOriginContext(input.signal));
      if (current?.machineId !== input.machineId || current.serverIdentityId !== origin.serverIdentityId) return false;
      if (input.purpose.kind === 'workspace_sync_prepare') {
        return input.verifyWorkspaceSyncPrepareCurrent !== undefined && await input.verifyWorkspaceSyncPrepareCurrent();
      }
      if (input.purpose.kind === 'machine_rpc' && (input.purpose.recipient || input.verifyServiceMoveChildCurrent)) {
        return input.verifyServiceMoveChildCurrent !== undefined && await input.verifyServiceMoveChildCurrent();
      }
      return await trace('requester.root_verification', () => verifyExternalActionExecutionAuthorizationCurrent({ authorization: input.authorization,
        effectActionId: input.authorization.binding.actionId, target: input.authorization.binding.target,
        installationId: installation.installationId, privateKey: installation.privateKey,
        serverHttpBaseUrl: input.serverHttpBaseUrl,
        // A replayed Ask uses the check that admitted the replay; another purpose would ask the Home again.
        ...(input.approvedAskReplay ? { approvedAskReplay: input.approvedAskReplay } : {}),
        ...(input.purpose.kind === 'managed_finite_wake' ? { managedFiniteWakeTarget: input.purpose.target } : {}),
        ...(input.signal ? { signal: input.signal } : {}) }));
    }, createExecutor: admitted => input.createExecutor(admitted, installation),
    ...(createSessionStopEffect ? { bindSessionStop: admitted => createSessionStopEffect(admitted, installation) } : {}),
  }, runCustody);
}

type PrepareRequesterAccountActionContextInput = Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  deploymentChildExecution?: import('@happier-dev/protocol/socketRpc').WorkspaceSyncSourceExecutionV1;
  receivingAdmission?: ReceivingMachineAdmission;
  requesterSessionCustodyServerId?: string;
  approvedAskReplay?: true;
  purpose: ExternalActionRequesterAccountContextPurposeV1;
  ownExternalSessionCloudRead?: true;
  machineId: string;
  installationId: string;
  installationPrivateKey: Uint8Array;
  serverId: string;
  serverIdentityId: string;
  serverHttpBaseUrl: string;
  /** Host-owned custody only; never admitted from a public request or selected by Account id. */
  ownCredentials?: StoredCredentials;
  /** Identity already authenticated by the installed Home owner for ownCredentials. */
  resolveAuthenticatedOwnAccountId?: (signal?: AbortSignal) => Promise<string | null | undefined>;
  requesterSessionBootstrap?: RequesterSessionInputCustody;
  /** Consumed only by an original token Session input; it carries no credentials. */
  scopedRequesterSession?: ScopedRequesterSessionCustody;
  isCurrent(): Promise<boolean>;
  isCustodyCurrent?: () => Promise<boolean>;
  isRetainedCustodyCurrent?: () => Promise<boolean>;
  createExecutor(context: RequesterAccountActionContext): NonNullable<ExternalActionExecutionAuthorizationV1['requesterAccountExecutor']>;
  bindSessionStop?: (context: RequesterAccountActionContext) => NonNullable<RequesterAccountActionContext['sessionStop']>;
  createApiTokenSessionExecutor?: (credentials: TokenOnlyCredentials) =>
    NonNullable<ExternalActionExecutionAuthorizationV1['requesterAccountExecutor']>;
  /** Host facts for the requester's own target resolver; never a credential. */
  targetResolution?: RequesterTargetResolutionHost;
  signal?: AbortSignal;
}>;

export async function prepareRequesterAccountActionContext(
  input: PrepareRequesterAccountActionContextInput,
): ReturnType<PrepareExternalActionRequesterAccountContext> {
  return await prepareRequesterAccountActionContextWithCustody(input, null);
}

async function prepareRequesterAccountActionContextWithCustody(
  input: PrepareRequesterAccountActionContextInput,
  runCustody: RequesterInputCustody | null,
): ReturnType<PrepareExternalActionRequesterAccountContext> {
  const sessionCustody = input.requesterSessionBootstrap;
  const custody = runCustody ?? sessionCustody;
  // Who the exact Session runs for: retained sign-in, or a scoped Session's signed requester.
  const sessionRequester = sessionCustody ?? input.scopedRequesterSession;
  let custodyTransferred = false;
  try {
    const root = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
    const refused = (phase: string, error?: unknown) => { refuseExternalActionPhase(phase, input.machineId, error, root.success ? {
      ...readSessionInputAdmissionDiagnostic(root.data.binding), refusalBranch: phase,
    } : undefined); return null; };
    // Reject a different root/Session before consulting retained private custody.
    // admitRequesterAccountActionContext owns the fresh Home admission below.
    if (!root.success || root.data.binding.serverIdentityId !== input.serverIdentityId) return refused('requester_preparation_root');
    const trace = <T>(stage: string, operation: () => T | Promise<T>) => runTracedExternalActionStage(
      root.data.binding.actionId, root.data.binding.requestId, stage, operation);
    const finiteWake = input.purpose.kind === 'managed_finite_wake' ? root.data.managedFiniteWake : undefined;
    const preparation = input.purpose.kind === 'workspace_sync_prepare' ? input.purpose : undefined;
    const moveRecipient = input.purpose.kind === 'machine_rpc' ? input.purpose.recipient : undefined;
    const stopChildTarget = isSessionStopChildRootV1(root.data.binding.actionId) && input.purpose.kind === 'machine_rpc'
      && input.purpose.method === RPC_METHODS.STOP_SESSION ? readSessionStopChildTargetV1(input.purpose.params) : null;
    const deploymentChild = input.purpose.kind === 'machine_rpc' ? readDeploymentChildRpcV1({ deploymentChildRoot: input.authorization.binding.deploymentChildRoot,
      rootActionId: root.data.binding.actionId, rootPreparationAdmission: root.data.binding.deploymentPreparationAdmission,
      effectActionId: input.deploymentChildExecution?.externalActionExecution.effectActionId
        ?? deploymentChildEffectActionIdForRootV1(root.data.binding.actionId, root.data.binding.deploymentPreparationAdmission) ?? '',
      reviewedChild: input.deploymentChildExecution?.externalActionExecution.reviewedChild,
      method: input.purpose.method, params: input.purpose.params }) : null;
    // The seal owner decides which reviewed child may take custody to another recipient.
    if (moveRecipient && !isReviewedChildRecipientPurposeV1(root.data, input.purpose)) return refused('requester_move_root');
    if (preparation && (!isProjectWorkspaceSyncPreparationActionV1(root.data.binding.actionId)
      || root.data.binding.target.kind !== 'machine' || root.data.binding.target.machineId !== root.data.binding.machineId)) return refused('requester_workspace_preparation_root');
    if (input.purpose.kind === 'managed_finite_wake' && (!finiteWake
      || !sameStrictJsonValue(finiteWake.target, input.purpose.target))) return refused('requester_finite_wake_target');
    const recipient = moveRecipient ?? preparation?.controller ?? finiteWake?.target.controller ?? { machineId: root.data.binding.machineId,
      installationId: root.data.binding.installationId };
    if (recipient.machineId !== input.machineId || recipient.installationId !== input.installationId) return refused('requester_preparation_recipient');
    const receivingAdmission = moveRecipient || preparation ? input.receivingAdmission : undefined;
    const targetOwnerAccountId = readRequesterAccountContextTargetOwnerAccountIdV1(root.data, input.purpose)
      ?? receivingAdmission?.custodianAccountId;
    const requesterIsOwner = admitOwnMachineAccount(input.ownCredentials, root.data.binding.accountId, targetOwnerAccountId);
    const ownAccount = requesterIsOwner && (input.ownExternalSessionCloudRead === true || isOriginalOwnAccountActionCustody(root.data.binding)
      || (input.purpose.kind === 'external_action' && (isManagedEnrollmentPolicyChildAccountCustody(root.data.binding)
        || isForwardedOwnAccountSessionResumeCustody(root.data.binding))));
    const retainedSessionAction = isForeignRetainedSessionAction(root.data.binding);
    const custodySessionId = readOriginalRequesterSessionCustodyId(root.data.binding);
    if (retainedSessionAction && (!sessionCustody || root.data.requesterAccountContext)) return refused('requester_session_custody');
    if (sessionRequester && (custodySessionId === null
      || input.purpose.kind !== 'external_action'
      || sessionRequester.getBoundSessionId() !== custodySessionId
      || sessionRequester.attribution.accountId !== root.data.binding.accountId
      || sessionRequester.attribution.serverId !== input.serverId
      || sessionRequester.attribution.machineId !== input.machineId
      || sessionRequester.attribution.installationId !== input.installationId
      || normalizeServerHttpBaseUrl(sessionRequester.serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(input.serverHttpBaseUrl))) return refused('requester_session_custody');
    if (input.signal?.aborted) return refused('requester_preparation_cancelled');
    if (!await (input.isCustodyCurrent ?? input.isCurrent)()) return refused(input.isCustodyCurrent
      ? 'requester_preparation_custody' : 'requester_preparation_currentness');
    if (sessionRequester && !await sessionRequester.isCurrent()) return refused('requester_session_currentness');
    const binding = root.data.binding;
    if ('credentialId' in binding && isOriginalSessionInputAccountActionCustody(binding)) {
      // A scoped Session holds no Account mode of its own: the signed root's mode decides, and
      // protected content opens only with the Session key the token sealed to this installation.
      if (!sessionRequester || custodySessionId === null || !input.createApiTokenSessionExecutor
        || root.data.requesterAccountContext || sessionRequester.homeServerIdentityId !== binding.serverIdentityId
        || sessionCustody && sessionCustody.accountEncryptionMode !== binding.accountEncryptionMode) return refused('requester_session_custody');
      // This verifies the scoped root before the Action ingress consumes its
      // target and builds the usual signed HTTP and token content projections.
      if (input.isCustodyCurrent && !await input.isCurrent()) return refused('requester_preparation_currentness');
      const executor = input.createApiTokenSessionExecutor({ token: root.data.token, encryption: null });
      const actionsSettings = sessionCustody?.savedSecretOperationContext?.readSnapshot()?.settings.actionsSettingsV1;
      custodyTransferred = true;
      return {
        authorization: root.data,
        executor,
        ...(root.data.invocationTransportKey ? { recipientTransport: {
          machineId: input.machineId, installationId: input.installationId, serverIdentityId: input.serverIdentityId,
          installationPrivateKey: input.installationPrivateKey, isCurrent: input.isCurrent,
        } } : {}),
        ...(actionsSettings ? { actionsSettings } : {}),
        resolveTarget: async ({ target, currentMachineId, onAdmittedSessionMachine, signal }) => {
          if (signal?.aborted || target?.kind !== 'session' || target.sessionId !== custodySessionId
            || currentMachineId !== binding.machineId) return null;
          onAdmittedSessionMachine?.(binding.machineId);
          return target;
        },
        dispose: sessionRequester.release,
      };
    }
    if (input.purpose.kind === 'external_action' && isGuestApiTokenActionCustody(binding)) {
      if (!input.createApiTokenSessionExecutor || custody || root.data.requesterAccountContext) return refused('requester_token_custody');
      if (input.isCustodyCurrent && !await input.isCurrent()) return refused('requester_preparation_currentness');
      const credentials: TokenOnlyCredentials = { token: root.data.token, encryption: null };
      return {
        authorization: root.data,
        executor: input.createApiTokenSessionExecutor(credentials),
        actionsSettings: createWithheldRequesterAccountSettings(credentials, 0).settings.actionsSettingsV1,
        resolveTarget: async ({ target, currentMachineId, signal }) => signal?.aborted || target?.kind !== 'machine'
          || target.machineId !== binding.machineId || currentMachineId !== binding.machineId ? null : target,
        dispose: async () => {},
      };
    }
    // A reviewed Setup leaf's box is its controller codec, which carries no credentials.
    const hasBox = finiteWake ? Boolean(finiteWake.requesterAccountContext)
      : !runCustody && readWorkflowSetupRequesterRunId(root.data.binding) === null && Boolean(root.data.requesterAccountContext);
    const encoded = hasBox ? await openInstalledRequesterAccountContext({ ...input, authorization: root.data }) : null;
    const retainedCredentials = custody?.credentials ?? (ownAccount ? input.ownCredentials : undefined);
    const credentials = hasBox
      ? encoded ? decodeStoredCredentials(encoded.credentials) : null
      : retainedSessionAction ? sessionCustody?.credentials
      : !moveRecipient && !preparation && !finiteWake && retainedCredentials
        // Admission binds invocation scope in place. Borrow a private copy so
        // installed custody stays current, preserving any existing private scope.
        ? Object.defineProperties({ ...retainedCredentials }, Object.getOwnPropertyDescriptors(retainedCredentials))
        : null;
    if (!credentials) return refused('requester_credentials_open');
    const workflowRunId = root.data.binding.workflowRequesterConfirmation?.runId;
    if (encoded?.workflowRunBirth && workflowRunId) bindHeldWorkflowRun(credentials, { runId: workflowRunId, birth: encoded.workflowRunBirth,
      ...(encoded.workflowRunSources ? { savedSources: encoded.workflowRunSources } : {}),
      ...(encoded.workflowReplaySourceKey ? { replaySourceKey: encoded.workflowReplaySourceKey } : {}) });
    // Home verifies the signed root and the ordinary bearer independently.
    // Only borrow identity from custody for the exact bearer opened above.
    const resolveAuthenticatedAccountId = !hasBox && sessionCustody
      ? async () => sessionCustody.attribution.accountId
      : credentials.token === input.ownCredentials?.token ? input.resolveAuthenticatedOwnAccountId : undefined;
    const ownCustody = encoded && requesterIsOwner
      ? { ownCredentials: input.ownCredentials, provenRequest: encoded.provenRequest } : undefined;
    const foreignReceiver = hasBox && !ownCustody && (input.purpose.kind === 'managed_finite_wake' || deploymentChild !== null);
    const admitted = retainedSessionAction
      ? sessionCustody && await sessionCustody.projectRetainedActionAccountContext?.(root.data, input.serverIdentityId, input.signal,
        () => sessionCustody.release())
      : await admitRequesterAccountActionContextForAccount({ ...input, credentials, receivingAdmission,
        ...(foreignReceiver ? { foreignReceiver } : {}),
        ...(deploymentChild ? { deploymentChild } : {}),
        ...(custody ? { onRetire: () => custody.release() } : {}),
        ...(encoded?.workspaceSyncRows ? { workspaceSyncRows: encoded.workspaceSyncRows } : {}),
        ...(encoded?.runSignIns ? { runSignIns: encoded.runSignIns } : {}),
        ...(encoded?.invocation ? { invocation: encoded.invocation } : {}) }, resolveAuthenticatedAccountId, ownCustody);
    if (!admitted) return refused('requester_account_admission');
    custodyTransferred = true;
    let phase = 'requester_http_projection';
    try {
      if (encoded?.invocation?.requesterPolicy?.actionChoices && input.requesterSessionCustodyServerId) {
        const { retainActionChoicesOfRequest } = await import('./requesterSessionCredentials');
        await retainActionChoicesOfRequest({ happyHomeDir: configuration.happyHomeDir,
          serverId: input.requesterSessionCustodyServerId, binding, invocation: encoded.invocation });
      }
      const prepareAuthorization = async (context: RequesterAccountActionContext, signal?: AbortSignal, rootAdmitted = false) => {
        const bound = rebindRequesterAccountActionContext(context.authorization, context.authorization, context);
        // Native preparation proves controller custody, not a generic HTTP grant.
        // Retaining that custody must preserve the same restriction.
        const projected = finiteWake || preparation ? bound : await trace('requester.http_projection', () => projectExternalActionRequesterHttpAuthorization({ authorization: bound,
          serverId: input.serverId, serverIdentityId: input.serverIdentityId, serverHttpBaseUrl: input.serverHttpBaseUrl,
          target: stopChildTarget ?? bound.binding.target, installationId: input.installationId,
          privateKey: input.installationPrivateKey, isCurrent: context.isCustodyCurrent ?? context.isCurrent,
          ...(rootAdmitted ? { rootAdmitted: true } : {}),
          ...(moveRecipient ? { forwardedMove: { credentials: context.credentials, isCurrent: context.isCurrent,
            machineId: input.machineId,
            ...(input.purpose.kind === 'machine_rpc' ? { method: input.purpose.method,
              reviewedChild: input.purpose.reviewedChild } : {}) } } : {}),
          ...(deploymentChild ? { forwardedDeploymentChild: deploymentChild } : {}),
          ...(input.deploymentChildExecution && (deploymentChild || moveRecipient)
            ? { deploymentChildExecution: input.deploymentChildExecution } : {}),
          ...(signal ? { signal } : {}) }));
        if (!projected) return null;
        phase = 'requester_executor';
        const requester = { ...context, authorization: projected };
        const sessionStop = input.bindSessionStop?.(requester);
        const executionContext = Object.freeze(sessionStop ? { ...requester, sessionStop } : requester);
        const executor = input.createExecutor(executionContext);
        const authorization: ExternalActionExecutionAuthorizationV1 = { ...projected };
        for (const [key, value] of Object.entries({ requesterAccountProjection: projected.requesterAccountProjection,
          requesterHttpProjection: projected.requesterHttpProjection, requesterAccountExecutor: executor })) {
          if (value) Object.defineProperty(authorization, key, { value, enumerable: false });
        }
        // Target reads use the requester's own admitted Account, never the installed one.
        // Loaded at the first such request: every Session host loads this file at its start.
        const { createDaemonExternalActionTargetResolver: createTargetResolver } = await import('../externalActions/daemonExternalActionTargetResolver');
        const resolveTarget = createTargetResolver({ ...input.targetResolution,
          credentials: context.credentials, serverApiUrl: context.serverHttpBaseUrl });
        return { authorization: rebindRequesterAccountActionContext(authorization, projected, executionContext), executor, resolveTarget };
      };
      const retainOperation = async (source: RequesterAccountActionContext, signal?: AbortSignal):
        ReturnType<NonNullable<RequesterAccountActionContext['retainForOperation']>> => {
        const custody = source.retainCustody!(signal);
        try {
          if (!await custody.prepareForOperation()) {
            signal?.throwIfAborted();
            throw createRequesterAccountContextRetiredError(false);
          }
          // Reuse the admitted encryption witness and retained installed lifetime;
          // neither the original transport nor a second Home admission owns this work.
          const authorization = await projectAdmittedAccountCustody({ authorization: source.authorization,
            ...((foreignReceiver || root.data.binding.accountId !== root.data.binding.custodianAccountId) && source.credentials.encryption === null ? { accountMaterialWithheld: true as const } : {}),
            ...(source.invocation ? { invocation: source.invocation } : {}),
            serverIdentityId: input.serverIdentityId, signal, bootstrap: {
              credentials: source.credentials, serverHttpBaseUrl: input.serverHttpBaseUrl, isCurrent: custody.isCurrent,
              attribution: { serverId: input.serverId, accountId: root.data.binding.accountId,
                machineId: root.data.binding.machineId, installationId: root.data.binding.installationId },
            } }, undefined, custody.isCurrent, source.accountEncryptionCurrentness);
          if (!authorization) throw createRequesterAccountContextRetiredError(false);
          const isCurrent = authorization.requesterAccountProjection!.isCurrent;
          const context: RequesterAccountActionContext = Object.freeze({ ...source, authorization, isCurrent,
            ...(source.isCustodyCurrent ? { isCustodyCurrent: isCurrent } : {}),
            savedSecretOperationContext: custody.savedSecretOperationContext,
            refreshAccountSettings: custody.refreshAccountSettings,
            resolveEncryption: createRequesterEncryptionResolver(source.credentials, input.serverIdentityId, isCurrent),
            retainCustody: custody.retainCustody,
            retainForOperation: signal => retainOperation(context, signal), dispose: custody.release });
          const prepared = await prepareAuthorization(context, signal, true);
          if (!prepared) throw createRequesterAccountContextRetiredError(false);
          return { authorization: prepared.authorization, dispose: custody.release };
        } catch (error) { await custody.release(); throw error; }
      };
      const retainForOperation: RequesterAccountActionContext['retainForOperation'] = admitted.retainCustody
        ? signal => retainOperation(admitted, signal) : undefined;
      const prepared = await prepareAuthorization(Object.freeze({ ...admitted,
        ...(encoded?.reviewRunKey ? { reviewRunKey: encoded.reviewRunKey } : {}),
        ...(encoded?.secretAnswer ? { secretAnswer: encoded.secretAnswer } : {}),
        ...(retainForOperation ? { retainForOperation } : {}) }), input.signal);
      if (!prepared) { await admitted.dispose(); return refused(phase); }
      const { mode } = admitted.accountEncryptionCurrentness;
      const recipientTransport = input.purpose.kind === 'external_action'
        && (root.data.invocationTransportKey && isPlainDeploymentReadInvocationTransportV1(binding)
          || hasBox && usesRecipientSealedExternalActionTransportV2({
            foreignCustodian: binding.accountId !== binding.custodianAccountId, accountEncryptionMode: mode,
          }));
      return { ...prepared, dispose: admitted.dispose, resolveEncryption: admitted.resolveEncryption,
        ...(recipientTransport ? { recipientTransport: {
          machineId: input.machineId, installationId: input.installationId, serverIdentityId: input.serverIdentityId,
          installationPrivateKey: input.installationPrivateKey, isCurrent: admitted.isCurrent,
        } } : {}),
        actionsSettings: admitted.accountSettingsContext?.settings.actionsSettingsV1,
        ...(encoded?.invocation ? { invocation: encoded.invocation } : {}) };
    } catch (error) { await admitted.dispose(); rethrowRequesterHomeReadFailure(error); return refused(phase, error); }
  } finally { if (!custodyTransferred) await custody?.release(); }
}

export type { RequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
export { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
