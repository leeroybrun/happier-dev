import { randomUUID } from 'node:crypto';
import { readSessionHostHomeFeatures } from '@/features/sessionHostHomeFeatures';
import { sealMachineInstallationKeySelfBindingV1, verifyMachineInstallationKeySelfBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { AccountRecipientKeyUnavailableError, requireAccountSealCurrentnessProofV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { readAuthenticatedHomeServerIdentityId } from '@/features/authenticatedHomeServerIdentity';
import { fetchAccountSealEncryptionCurrentness } from './client/accountEncryptionCurrentness';
import { waitForObservation } from './client/accountEncryptionCurrentnessObservation';
import { AccountRecipientKeyUnavailableResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { requireOwnAccountSealRecipient, requireOwnAccountSelfBirthRoot, type ResourceDataKeyHistory } from './encryption/resourceDataKey';

import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { createRecoverySelectedResealHistoryReader } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { readSessionProjectKeyProjection } from '@/session/metadata/readSessionProjectKeyProjection';
import type { RequestOriginDeclaration } from '@happier-dev/protocol/telemetryRequestOrigin';
import { requestOriginHeaders } from './client/requestOrigin';
import { lazyZodSchema } from '@happier-dev/protocol/lazyZodSchema';
import { bindToHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { holdSessionSignIn, sessionSignInToken } from './client/sessionSignInToken';
import { SessionCreationCorrespondenceV1ReadSchema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { resolvePublishedMachineEncryptionContext, MachineContentKeyUnavailableError } from './machine/machineDataEncryptionKey';
import { createInstalledMachineKeyAdmission, MachineKeyUnconfirmedError, proposeInstalledMachineKey, recordInstalledMachineKey } from './machine/installedMachineKey';
import { readPublishedMachineRow } from './machine/readPublishedMachineRow';
import { readRestrictedMachineStartup } from './machine/readRestrictedMachineStartup';
import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { AccessibleMachineAccessV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { MACHINE_INSTALLATION_BINDING_STALE, MACHINE_REGISTRATION_SIGN_IN_CONFLICT, MACHINE_REGISTRATION_SIGN_IN_REQUIRED, MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE, type MachineInstallationIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { MachineRegistrationReplacementResultSchema } from '@happier-dev/protocol/machines/identity/machineReplacement';
import { MachineKeyBasisV1Schema, MachinePublishedRowV1Schema, MachineContentKeyTransitionResultV1Schema, MachineContentKeyTransitionSnapshotV1Schema, prepareMachineContentKeyV1, MachineContentKeyPreparationErrorV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { decodeJwtPayload, readAccountIdFromToken, sameAccountSignIn } from '@/cloud/decodeJwtPayload';
import { renewStoredCredentialsForActiveHome, storedSignInNeedsRenewal } from '@/auth/refreshStoredCredentials';
import { join } from 'node:path';
import { createMachineContentCodec, type MachineContentEncryptionContext } from './machine/machineStoredContent';
import { parseMachinePublishedMetadataV1, parseMachinePublishedDaemonStateV1, StoredMachinePublishedMetadataV1Schema, StoredMachinePublishedDaemonStateV1Schema, projectMachinePublishedMetadataFromRowV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import axios from '@/api/client/credentialAxios';
import { MachineEnrollmentCorrelationV1Schema, isDeploymentAppEnrollmentCorrelationV1, type MachineEnrollmentCorrelationV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { deriveManagedDevcontainerChildProjectionV1 } from '@happier-dev/protocol/machines/managed/devcontainerV1';
import { ManagedEnrollmentFullCorrelationV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { readSessionCreationInitialTriggerError } from './session/sessionCreationInitialTriggerError';
import { pickSessionCreateOriginFields } from '@/session/shared/sessionCreateOrigin';
import { SessionBirthLaunchWitnessV1Schema } from '@happier-dev/protocol/sessions/creation/sessionBirthLaunchWitnessV1';
import { V2SessionRecordSchema } from '@happier-dev/protocol/sessions/control/contract';
import { RESTRICTED_SESSION_TRANSPORT_SCOPE_MISMATCH } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol';
import { postSessionCreationRequest } from '@/session/transport/http/sessionsHttp';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { PROVIDER_BROKER_MODEL_CATALOG_AUTHORIZE_HTTP_PATH_V1, PROVIDER_BROKER_READINESS_AUTHORIZE_HTTP_PATH_V1, PROVIDER_BROKER_REQUEST_ADMISSION_HTTP_PATH_V1, ProviderBrokerModelCatalogAuthorizationV1Schema, ProviderBrokerModelCatalogAuthorizationResponseV1Schema, ProviderBrokerRequestAdmissionV1Schema, ProviderBrokerRequestAdmissionResponseV1Schema } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { ProviderBrokerOpenRequestV1, ProviderBrokerOpenResponseV1, ProviderBrokerModelCatalogAuthorizationV1, ProviderBrokerModelCatalogAuthorizationResponseV1, ProviderBrokerRequestAdmissionV1, ProviderBrokerRequestAdmissionResponseV1 } from '@happier-dev/protocol';
import { RunnerBrokerReadinessResponseV1Schema } from '@happier-dev/protocol/teams/credentials/readinessV1';
import { TEAM_CREDENTIAL_EXTERNAL_PROVIDER_ADMISSION_HTTP_PATH_V1, TEAM_CREDENTIAL_EXTERNAL_PROVIDER_TERMINAL_USAGE_HTTP_PATH_V1, TEAM_CREDENTIAL_RESOURCE_TEST_ADMISSION_HTTP_PATH_V1, TeamCredentialExternalProviderAdmissionResponseV1Schema, TeamCredentialExternalProviderAdmissionV1Schema, TeamCredentialExternalProviderTerminalUsageResponseV1Schema, TeamCredentialExternalProviderTerminalUsageV1Schema, TeamCredentialExternalProviderModelCatalogAuthorizationV1Schema, TeamCredentialResourceTestAdmissionResponseV1Schema, TeamCredentialResourceTestAdmissionV1Schema } from '@happier-dev/protocol/teams/credentials/externalProviderApiV1';
import { TEAM_CREDENTIAL_ACTION_PATHS_V1 } from '@happier-dev/protocol/teams/credentials/actionsV1';
import { TeamCredentialResourceSummaryV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import type { RunnerBrokerReadinessRequestV1, RunnerBrokerReadinessResponseV1, TeamCredentialExternalProviderAdmissionResponseV1, TeamCredentialExternalProviderAdmissionV1, TeamCredentialExternalProviderTerminalUsageResponseV1, TeamCredentialExternalProviderTerminalUsageV1, TeamCredentialExternalProviderModelCatalogAuthorizationV1, TeamCredentialResourceTestAdmissionResponseV1, TeamCredentialResourceTestAdmissionV1, TeamCredentialResourceSummaryV1 } from '@happier-dev/protocol/teams';
import {
  buildCurrentAccountStoredContentCompatibilityHttpHeaders,
  readCliClientUpgradeRequired,
} from '@/api/clientCompatibility/cliClientCompatibility';
import { z } from 'zod/mini';
import { logger } from '@/ui/logger'
import type {
  AgentState,
  CreateSessionResponse,
  DaemonState,
  Machine,
  MachineMetadata,
  MachineRegistrationIdentity,
  Metadata,
  Session,
  SessionCreateOrLoadResult,
} from '@/api/types'
import { MachineRegistrationIdentitySchema } from '@/api/types'
import type { ApiSessionClient, ApiSessionClientOptions } from './session/sessionClient';
import { createAccountSessionClientTransport } from './client/createAccountSessionClientTransport';
import { createSessionSocketTransport } from './session/connection/createSessionSocketTransport';
import type { SessionClientTransport } from './session/client/transport/sessionClientTransport';
import { readRestrictedSessionLaunchPrincipal, readRestrictedSessionRuntime } from '@/agent/runtime/sessionAttachPayload';
import { HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY } from '@/agent/runtime/session/process/agentRuntimeRunnerEnvironment';
import { readRunnerAgentSessionBootstrap } from '@/agent/runtime/session/process/runnerAgentSessionBootstrap';
import type { SessionAttachmentRequester } from '@/rpc/handlers/fileSystem/sessionAttachmentIntake';
import { addRestrictedSessionRuntimeCallProof } from './session/client/transport/restrictedSessionRuntimeCallProof';
import { ensureSessionMachineAccessKeyBinding } from './session/ensureSessionMachineAccessKeyBinding';
import { openTeamCredentialProviderBroker } from './client/providerBrokerApi';
import {
  ProviderBrokerActionAdmissionV3Schema, ProviderBrokerActionAdmissionResponseV3Schema,
  ProviderBrokerQuotaAdmissionV4Schema, ProviderBrokerQuotaAdmissionResponseV4Schema,
  type ProviderBrokerQuotaAdmissionV4, type ProviderBrokerQuotaAdmissionResponseV4,
  type ProviderBrokerActionAdmissionResponseV3, type SignedProviderBrokerActionRouteGrantV3,
  type ProviderBrokerActionOpenRequestV3, type ProviderBrokerActionOpenResponseV3,
  PROVIDER_BROKER_ACCOUNT_OPEN_HTTP_PATH_V2, PROVIDER_BROKER_ACCOUNT_ADMIT_HTTP_PATH_V2,
  ProviderBrokerAccountOpenRequestV2Schema, ProviderBrokerAccountOpenResponseV2Schema,
  ProviderBrokerAccountAdmissionV2Schema, ProviderBrokerAccountAdmissionResponseV2Schema,
  type ProviderBrokerAccountOpenRequestV2, type ProviderBrokerAccountOpenResponseV2,
  type ProviderBrokerAccountAdmissionV2, type ProviderBrokerAccountAdmissionResponseV2,
} from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { ApiMachineClient, ApiMachineClientLifecycleDependencies } from './apiMachine';
import type { BrowserDaemonControlRoutes } from '@/daemon/browser/control/routes';
import type { BrowserContextRoutes } from '@/daemon/browser/context/routes';
import type { ComputerRoutes } from '@/daemon/computer/routes';
import { createConfidentialActionInputsExecutor, createConfidentialSecretFillExecutor } from '@/daemon/surfaces/confidentialSecretFill';
import type { CurrentMachineExecutionOriginContext } from './machine/resolveCurrentMachineExecutionOriginContext';
import { fetchAccountEncryptionCurrentness } from './client/connectedServiceCredentialApi';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import type { BrowserAutomationRoutes } from '@/daemon/browser/automation/routes';
import type { ProvisionBrowserAutomationRuntime } from '@/daemon/browser/actions/runtimeActionExecutor';
import type { BrowserDiagnosticsActionRoutes } from '@/daemon/browser/diagnostics/actionRoutes';
import type { BrowserRecordingRoutes } from '@/daemon/browser/recording/routes';
import { createDaemonRuntimeActionExecutor, type BrowserUiAutomationRouteOwner, type CreateDaemonRuntimeActionExecutorInput, type DaemonRuntimeActionExecutor } from '@/daemon/runtimeActionExecutor';
import type { DaemonDesignRenderRoute } from '@/daemon/browser/sidecar/designRenderRoute';
import type {
  BrowserRecordingComposerAttachInput,
  BrowserRecordingComposerAttachResult,
} from '../daemon/recording/attachToComposer';
import type { LocalServicesRuntimeActionRoutes } from '@/daemon/local/services/actions/runtimeActionExecutor';
import type { DaemonPeerMediationObservabilityRuntimeActionContext } from '@/daemon/peer/mediation/observability/runtimeActionExecutor';
import type { SimulatorPreviewRoutes } from '@/daemon/devices/simulator/previewRoutes.types';
import {
  readServerIdentityIdFromFeaturesSnapshot,
  refreshServerFeaturesSnapshot,
  type CliServerFeaturesSnapshot,
  observeServerFeaturesSnapshot,
  isOlderHome,
  OLDER_HOME_CODE,
  OLDER_HOME_MESSAGE,
} from '@/features/serverFeaturesClient';
import { decodeBase64, encodeBase64, encrypt, decrypt, getRandomBytes } from './encryption';
import { PushNotificationClient } from './pushNotifications';
import { configuration } from '@/configuration';
import { assertSessionEncryptionModeAllowedByEffectiveClientRequirement } from '@/settings/accountSettings/resolveEffectiveClientEncryptionRequirement';
import { readAccountE2eeCustody, readStoredCredentialCustodyForServerId, readStoredCredentials, sameStoredCredentials, type Credentials, type StoredCredentials } from '@/persistence';
import {
  readSessionMetadataLayoutVersion,
  tryReadApiSessionMetadataForLayout,
} from '@/session/metadata/sessionMetadataLayout';

import {
  AccountEncryptionMaterialUnavailableError,
  requireAccountEncryptionCredentials,
  resolveMachineEncryptionContext,
  resolveSessionEncryptionContext,
} from './client/encryptionKey';
import { serializeAxiosErrorForLog } from './client/serializeAxiosErrorForLog';
import { logServerEndpointFailure } from './client/serverEndpointFailureLog';
import { classifyServerEndpointError } from './client/classifyServerEndpointError';
import { normalizeServerHttpBaseUrl, readVerifiedServerHttpRuntimeHomeIdentityId, resolveServerHttpBaseUrl } from './client/serverHttpBaseUrl';
import { hashCommittedLaunchBearer } from '@/agent/runtime/sessionAttachPayload';
import { createDiscussionAutonomousCheckInReader } from '@/discussions/discussionActionDeps';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { readAccountEncryptionModeOnce } from './client/accountEncryptionMode';
import { isAccountModeDowngradeUnverifiedError } from '@happier-dev/sync-client';
import { resolveConnectedServicesServerApiTimeoutMs } from './client/connectedServicesServerApiTimeout';
import { SessionCreationPlacementError } from './session/sessionCreationPlacementError';
import {
  addSessionInitialAccessShareStatement,
  buildSessionInitialAccessCreateFields,
  materializeSessionInitialAccessCreateFields,
  prepareSessionInitialAccessDataKeyEnvelopes,
  readSessionInitialAccessServerError,
} from './session/sessionCreationInitialAccess';
import {
  SessionCreationCorrespondenceConflictError,
} from './session/sessionCreationCorrespondenceConflictError';
import { readSessionCreationTerminalSpawnErrorDetail } from './session/sessionCreationTerminalSpawnErrorDetail';
import { SPAWN_SESSION_ERROR_DETAIL_KINDS } from '@happier-dev/protocol/spawnSession';
import { transformSessionInputThroughPluginHooks } from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import { publishSessionFollowWakeInvalidation } from '@/agent/runtime/session/follow/sessionFollowWakeSignal';
import {
  createConnectedServiceCredentialApi,
  type ConnectedServiceAccountEncryptionMode,
  type ConnectedServiceCredentialApi,
  type ConnectedServiceCredentialPlainResponse,
  type ConnectedServiceCredentialSealedResponse,
  type ConnectedServiceProfileListResult,
} from './client/connectedServiceCredentialApi';
export { ConnectedServiceCredentialUnsupportedFormatError } from './client/connectedServiceCredentialApi';
import { createAuthenticationHttpStatusError, createHttpStatusError, HttpStatusError, readHomeRefusalCode, readHttpStatus, readServerRefusalCode } from './client/httpStatusError';
import { readHomeDomainConfirmedRollbackV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import {
  createConnectedServiceQuotaApiError,
  createConnectedServiceQuotaHttpStatusError,
  createConnectedServiceQuotaProtocolError,
} from './connectedServices/connectedServiceQuotaApiError';
import {
  shouldTreatGetOrCreateMachineErrorAsOffline,
  shouldTreatGetOrCreateSessionErrorAsOffline,
} from './client/offlineErrors';
import {
  MachineContentPublicKeyMismatchError,
  MachineIdConflictError,
  MachineReplacedError,
  MachineRevokedError,
  MachineSignInRePairRequiredError,
  MachineSignInRePairUnavailableError,
} from './machine/machineRegistrationErrors';
import {
  readMachineOperationProtocolCapabilitiesProjectionV1,
} from './machine/machineOperationProtocolCapabilities';
export {
  MachineContentPublicKeyMismatchError,
  MachineIdConflictError,
  MachineReplacedError,
  MachineRevokedError,
  isMachineContentPublicKeyMismatchError,
  isMachineIdConflictError,
  isMachineReplacedError,
  isMachineRevokedError,
} from './machine/machineRegistrationErrors';
import { ConnectedServiceCredentialHealthV1Schema, ConnectedServiceCredentialCompatibleMutationResponseV1Schema, ConnectedServiceCredentialMutationResponseV1Schema, ConnectedServiceCredentialRevisionV1Schema, SealedConnectedServiceQuotaSnapshotV1Schema } from '@happier-dev/protocol/connect/connected-service-schemas';
import { parseBuiltInLegacyConnectedServiceQuotaSnapshotV1, projectBuiltInLegacyConnectedServiceCredentialRecordV1 } from '@happier-dev/protocol/connect/legacyConnectedServiceCompatibility';
import { StoredJsonContentEnvelopeSchema } from '@happier-dev/protocol/storage/storedJsonContentEnvelope';
import { MACHINE_PLAIN_DATA_KEY_MARKER, isLocalAccountKeyUsedAsMachineKeyV1, isPlainMachineDataKeyMarker, decodePlainMachineStoredContent, encodePlainMachineStoredContent, resolvePublishedMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { SESSION_METADATA_LAYOUT_VERSION_V1, StoredSessionOwnerMetadataEnvelopeV1Schema, StoredSessionSharedMetadataV1Schema, projectSessionOwnerCompatibilityViewV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { SessionOrganizationPlacementV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { sessionCreationCorrespondenceMatchesV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import type {
  ConnectedServiceCredentialHealthV1,
  ConnectedServiceCredentialCompatibleMutationResponseV1,
  ConnectedServiceCredentialMutationResponseV1,
  ConnectedServiceCredentialRecordV1,
  ConnectedServiceCredentialRevisionV1,
  ConnectedServiceId,
  ConnectedServiceQuotaSnapshotV1,
  ProviderAccountUsageSnapshotV1,
  SealedConnectedServiceCredentialV1,
  SealedConnectedServiceQuotaSnapshotV1,
  SealedProviderAccountUsageSnapshotV1,
  SessionMetadata,
  SessionOwnerMetadataV1,
} from '@happier-dev/protocol';
import { resolveSessionCreateEncryptionMode } from '@/api/session/resolveSessionCreateEncryptionMode';
import { createSessionContentRootUpgradePendingError, readOlderSessionFormatRefusal, resolveSessionBirthEncryption, type OlderSessionFormatRefusal } from '@/api/session/rotatedSessionBirth';
import { readCliAccountPredecessorHistory, resolveCliAccountContentStorageContext, resolveCliAccountContentStorageForIdentity } from '@/api/client/accountKvJsonTransport';
import { consumeMachineReplacementCandidateAfterRegistration } from '@/daemon/machineIdentity/machineReplacementCandidates';
import { resolveMachineRegistrationIdentity } from '@/daemon/machineIdentity/resolveMachineRegistrationIdentity';
import { forgetStalePairedInstallationBinding, readConfirmedRestrictedMachineInstallation } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { openSessionEncryptionContextFromCredentials, tryDecryptSessionOwnerMetadata } from '@/session/transport/encryption/sessionEncryptionContext';
import {
  buildSessionMetadataEnvelopeFields,
  SESSION_METADATA_PRIVACY_UPGRADE_REQUIRED_CODE,
  SessionMetadataPrivacyUpgradeRequiredError,
} from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
export { SessionMetadataPrivacyUpgradeRequiredError } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { SessionManagerV1Schema } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { SessionAwarenessOriginV1Schema } from '@happier-dev/protocol/sessions/awareness/projectionV1';

type PublishedMachineRow = import('@happier-dev/protocol/machines/machineContentKeyTransitionV1').MachinePublishedRowV1;

export class MachineContentKeyOutcomeUnknownError extends Error {
  readonly code = 'machine_content_key_outcome_unknown' as const;
  constructor(readonly machineId: string) {
    super(`The content key transition for Machine ${machineId} could not be confirmed`);
    this.name = 'MachineContentKeyOutcomeUnknownError';
  }
}

export class MachineContentKeyTransitionRefusedError extends Error {
  constructor(readonly machineId: string, readonly code: 'forbidden' | 'machine_unavailable' | 'machine_storage_mode_mismatch' | 'encryption_material_unavailable') {
    super(`The content key transition for Machine ${machineId} was refused (${code})`);
    this.name = 'MachineContentKeyTransitionRefusedError';
  }
}

function assertSessionCreationCorrespondenceMatches(
  requested: unknown,
  ownerMetadata: SessionOwnerMetadataV1 | null | undefined,
): void {
  if (requested === undefined) return;
  if (sessionCreationCorrespondenceMatchesV1(
    requested,
    ownerMetadata?.system?.sessionCreationCorrespondenceV1,
  )) {
    return;
  }
  throw new SessionCreationCorrespondenceConflictError();
}

function didServerAcknowledgeMachineReplacement(
  data: unknown,
  expectedReplacesMachineId: string,
): boolean {
  const object = typeof data === 'object' && data !== null ? data as Record<string, unknown> : null;
  const replacement = object && typeof object.machineReplacement === 'object' && object.machineReplacement !== null
    ? object.machineReplacement as Record<string, unknown>
    : null;
  if (!replacement) return false;

  const status = replacement.status;
  if (status !== 'applied' && status !== 'alreadyApplied') return false;

  const acknowledgedMachineId = replacement.replacesMachineId ?? replacement.replacedMachineId;
  if (acknowledgedMachineId === undefined || acknowledgedMachineId === null) return true;
  return typeof acknowledgedMachineId === 'string' && acknowledgedMachineId.trim() === expectedReplacesMachineId;
}

function doesMachineRowPointAtReplacement(
  data: unknown,
  expectedMachineId: string,
): boolean {
  const object = typeof data === 'object' && data !== null ? data as Record<string, unknown> : null;
  const machine = object && typeof object.machine === 'object' && object.machine !== null
    ? object.machine as Record<string, unknown>
    : null;
  return typeof machine?.replacedByMachineId === 'string'
    && machine.replacedByMachineId.trim() === expectedMachineId;
}

function readReplacementMachineId(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const candidate = record.replacementMachineId ?? record.replacedByMachineId;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeLocalMachineId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// Only a structured refusal code is exposed; response bodies and Axios
// configuration can contain private material and must not enter broker errors.
const PeerMediationRouteGrantRefusalSchema = lazyZodSchema(() => z.object({
  ok: z.literal(false),
  reasonCode: z.string().check(z.regex(/^[a-z][a-z0-9_]*$/u)),
}));

const RUNNER_BROKER_ORIGIN = {
  owner: 'runner-broker', purpose: 'authorize-readiness',
  callSite: 'api/api.ts#authorizeRunnerBrokerReadiness',
} satisfies RequestOriginDeclaration;

function restrictedSessionTransportScopeMismatch() {
  const code = RESTRICTED_SESSION_TRANSPORT_SCOPE_MISMATCH;
  return Object.assign(new Error(code), {
    code,
    failureCause: {
      code, phase: 'client_start', failureReason: 'permission_denied', retryable: false,
    } satisfies NonNullable<SessionRuntimeIssueV1['failureCause']>,
  });
}

/** The person this Session was started for on somebody else's computer, unless the daemon gave this launch an
 * operating-system user of its own to keep files under. */
async function readStartAttachmentRequester(sessionId: string, homeServerIdentityId: string,
  person: Readonly<{ serverId: string; accountId: string; machineId: string }>): Promise<SessionAttachmentRequester | undefined> {
  const bootstrapFile = sessionProcessEnvironment()[HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY];
  const launch = bootstrapFile ? (await readRunnerAgentSessionBootstrap(bootstrapFile)).launch : undefined;
  const installation = readInstallationIdentityIfExistsSync();
  if (!installation || launch?.agentIsolationRuntimeHome || launch?.agentIsolationMemberIdentity) return undefined;
  return { sessionId, homeServerIdentityId, identity: { kind: 'isolated', separationRequired: true,
    requester: { serverId: person.serverId, accountId: person.accountId, machineId: person.machineId, installationId: installation.installationId } } };
}

export class ApiClient {

  static async create(credential: StoredCredentials) {
    if (storedSignInNeedsRenewal(credential) && !credential.requesterSessionCredentialScope) {
      const current = await readStoredCredentials().catch(() => null);
      if (sameStoredCredentials(credential, current)) {
        const renewed = await renewStoredCredentialsForActiveHome().catch(() => null);
        if (renewed && sameAccountSignIn(credential.token, renewed.token)) return new ApiClient(renewed);
      }
    }
    return new ApiClient(credential);
  }

  /** Reuse the installed client only for the operation's exact credential custody. */
  async forCredentials(credential: StoredCredentials): Promise<ApiClient> {
    if (this.credential.requesterSessionCredentialScope === credential.requesterSessionCredentialScope
      && sameStoredCredentials(this.credential, credential)) return this;
    return ApiClient.create(credential);
  }

  private readonly credential: StoredCredentials;
  private readonly pushClient: PushNotificationClient;
  private readonly connectedServiceCredentialApi: ReturnType<typeof createConnectedServiceCredentialApi>;
  private getBrowserDaemonControlRoutes: (() => BrowserDaemonControlRoutes | null) | null = null;
  private getBrowserDaemonContextRoutes: (() => BrowserContextRoutes | null) | null = null;
  private getBrowserDaemonAutomationRoutes: (() => BrowserAutomationRoutes | null) | null = null;
  private getComputerRoutes: (() => ComputerRoutes | null) | null = null;
  private getBrowserUiAutomation: (() => BrowserUiAutomationRouteOwner | null) | null = null;
  private getProvisionBrowserAutomationRuntime: (() => ProvisionBrowserAutomationRuntime | null) | null = null;
  private getBrowserDiagnosticsActionRoutes: (() => BrowserDiagnosticsActionRoutes | null) | null = null;
  private getBrowserRecordingRoutes: (() => BrowserRecordingRoutes | null) | null = null;
  private getDesignRenderRoute: (() => DaemonDesignRenderRoute | null) | null = null;
  private attachBrowserRecordingToComposer: ((
    input: BrowserRecordingComposerAttachInput,
  ) => Promise<BrowserRecordingComposerAttachResult>) | undefined;
  private getLocalServicesRuntimeActionRoutes: (() => LocalServicesRuntimeActionRoutes | null) | null = null;
  private getSimulatorPreviewRoutes: (() => SimulatorPreviewRoutes | null) | null = null;
  private getPeerMediationObservabilityRuntimeActionContext:
    (() => DaemonPeerMediationObservabilityRuntimeActionContext | null) | null = null;
  // G9-E: the daemon-wide cached server-features snapshot accessor. Wired at daemon startup so the
  // runtime-action front door's feature gate reads the LIVE server bits cold instead of failing
  // closed for lack of a daemon-wide source.
  private getCachedServerFeaturesSnapshot: (() => CliServerFeaturesSnapshot | undefined) | null = null;
  private refreshCachedServerFeaturesSnapshot: (() => Promise<CliServerFeaturesSnapshot | undefined>) | null = null;
  private localMachineId: string | null = null;
  private ownMachineClient: ApiMachineClient | null = null;

  private constructor(credential: StoredCredentials) {
    this.credential = credential
    this.pushClient = new PushNotificationClient(credential.token, { encryption: credential.encryption })
    this.connectedServiceCredentialApi = createConnectedServiceCredentialApi(credential)
  }

  setSimulatorPreviewRoutesProvider(provider: (() => SimulatorPreviewRoutes | null) | null): void {
    this.getSimulatorPreviewRoutes = provider;
  }

  setBrowserDaemonControlRoutesProvider(provider: (() => BrowserDaemonControlRoutes | null) | null): void {
    this.getBrowserDaemonControlRoutes = provider;
  }

  setBrowserDaemonContextRoutesProvider(provider: (() => BrowserContextRoutes | null) | null): void {
    this.getBrowserDaemonContextRoutes = provider;
  }

  setBrowserDaemonAutomationRoutesProvider(provider: (() => BrowserAutomationRoutes | null) | null): void {
    this.getBrowserDaemonAutomationRoutes = provider;
  }

  setComputerRoutesProvider(provider: (() => ComputerRoutes | null) | null): void {
    this.getComputerRoutes = provider;
  }

  setBrowserUiAutomationProvider(provider: (() => BrowserUiAutomationRouteOwner | null) | null): void {
    this.getBrowserUiAutomation = provider;
  }

  // Install-on-first-automation-attempt (user ruling, 2026-08-23). The daemon startup owner
  // publishes its provisioner here so a `browser.automation.*` dispatch that finds no route can
  // start the managed-Chromium fetch. Kept beside the route providers because it is resolved on
  // the same per-dispatch path and must never be captured at construction time.
  setBrowserAutomationRuntimeProvisionerProvider(
    provider: (() => ProvisionBrowserAutomationRuntime | null) | null,
  ): void {
    this.getProvisionBrowserAutomationRuntime = provider;
  }

  setBrowserDiagnosticsActionRoutesProvider(provider: (() => BrowserDiagnosticsActionRoutes | null) | null): void {
    this.getBrowserDiagnosticsActionRoutes = provider;
  }

  setBrowserRecordingRoutesProvider(provider: (() => BrowserRecordingRoutes | null) | null): void {
    this.getBrowserRecordingRoutes = provider;
  }

  setDesignRenderRouteProvider(provider: (() => DaemonDesignRenderRoute | null) | null): void {
    this.getDesignRenderRoute = provider;
  }

  setBrowserRecordingComposerAttachHandler(handler: ((
    input: BrowserRecordingComposerAttachInput,
  ) => Promise<BrowserRecordingComposerAttachResult>) | undefined): void {
    this.attachBrowserRecordingToComposer = handler;
  }

  setLocalServicesRuntimeActionRoutesProvider(provider: (() => LocalServicesRuntimeActionRoutes | null) | null): void {
    this.getLocalServicesRuntimeActionRoutes = provider;
  }

  // PMS-WIRE: the machine-sync bootstrap (write-path owner) publishes the single observability store
  // + daemon scope here so the runtime-action dispatch (read-path owner) reads back the SAME store.
  setPeerMediationObservabilityRuntimeActionContextProvider(
    provider: (() => DaemonPeerMediationObservabilityRuntimeActionContext | null) | null,
  ): void {
    this.getPeerMediationObservabilityRuntimeActionContext = provider;
  }

  // G9-E: the machine-sync bootstrap publishes the daemon-wide cached server-features snapshot
  // accessor here so the runtime-action dispatch (read-path owner) reads the same live bits the
  // daemon already fetches/caches.
  setServerFeaturesSnapshotProvider(
    provider: (() => CliServerFeaturesSnapshot | undefined) | null,
    refresh?: (() => Promise<CliServerFeaturesSnapshot | undefined>) | null,
  ): void {
    this.getCachedServerFeaturesSnapshot = provider;
    this.refreshCachedServerFeaturesSnapshot = refresh ?? null;
  }

  /**
   * Returns the daemon-owned runtime Action executor with current route owners resolved at each
   * invocation. Plugin registries survive route replacement and plugin reloads, so capturing a
   * route object here would make the Plugin action surface stale.
   */
  createBrowserRuntimeActionExecutor(options: Pick<CreateDaemonRuntimeActionExecutorInput, 'observeExecution'> = {}): DaemonRuntimeActionExecutor {
    return createDaemonRuntimeActionExecutor({
      ...options,
      env: process.env,
      resolveRouteOwners: () => ({
        computer: this.getComputerRoutes?.() ?? null,
        browserControl: this.getBrowserDaemonControlRoutes?.() ?? null,
        browserContext: this.getBrowserDaemonContextRoutes?.() ?? null,
        browserAutomation: this.getBrowserDaemonAutomationRoutes?.() ?? null,
        browserUiAutomation: this.getBrowserUiAutomation?.() ?? null,
        provisionBrowserAutomationRuntime: this.getProvisionBrowserAutomationRuntime?.() ?? null,
        browserDiagnostics: this.getBrowserDiagnosticsActionRoutes?.() ?? null,
        browserRecording: this.getBrowserRecordingRoutes?.() ?? null,
        designRender: this.getDesignRenderRoute?.() ?? null,
        attachBrowserRecordingToComposer: this.attachBrowserRecordingToComposer,
        localServices: this.getLocalServicesRuntimeActionRoutes?.() ?? null,
        simulatorPreview: this.getSimulatorPreviewRoutes?.() ?? null,
        peerMediationObservability: this.getPeerMediationObservabilityRuntimeActionContext?.() ?? null,
      }),
      resolveServerFeaturesSnapshot: () => this.getCachedServerFeaturesSnapshot?.(),
    });
  }

  createConfidentialActionInputsExecutor(input: Readonly<{
    machineId(): string | null;
    secretSources?: import('@/plugins/runtime/lifecycle/contributions/targetSecretSources').TargetSecretSourcesV1;
    readHostIdentity(signal?: AbortSignal): Promise<CurrentMachineExecutionOriginContext | null>;
  }>) {
    return createConfidentialActionInputsExecutor({
      ...(input.secretSources ? { secretSources: input.secretSources } : {}),
      expectedScopeKey: resolveAccountSettingsScopeKeyForToken(this.credential.token),
      expectedAccountId: readAccountIdFromToken(this.credential.token),
      serverId: configuration.activeServerId,
      machineId: input.machineId,
      readHostIdentity: input.readHostIdentity,
      readAccountMode: async (signal) => (await fetchAccountEncryptionCurrentness({
        token: this.credential.token, ...(signal ? { signal } : {}),
      })).mode,
    });
  }

  createConfidentialSecretFillExecutor(input: Readonly<{
    machineId(): string | null;
    secretSources?: import('@/plugins/runtime/lifecycle/contributions/targetSecretSources').TargetSecretSourcesV1;
    readHostIdentity(signal?: AbortSignal): Promise<CurrentMachineExecutionOriginContext | null>;
  }>) {
    return createConfidentialSecretFillExecutor({
      ...(input.secretSources ? { secretSources: input.secretSources } : {}),
      expectedScopeKey: resolveAccountSettingsScopeKeyForToken(this.credential.token),
      expectedAccountId: readAccountIdFromToken(this.credential.token),
      serverId: configuration.activeServerId,
      machineId: input.machineId,
      readHostIdentity: input.readHostIdentity,
      readAccountMode: async (signal) => (await fetchAccountEncryptionCurrentness({
        token: this.credential.token, ...(signal ? { signal } : {}),
      })).mode,
      prepareTarget: async (args) => {
        const routes = this.getBrowserDaemonAutomationRoutes?.();
        if (!routes) return { status: 'refused', code: 'target_unavailable' };
        // Browser owns its observation hold and actual-launch qualification. The consumer
        // refuses missing qualification before materialization; headless needs no native embargo.
        return routes.prepareConfidentialFill(args.request, args.context);
      },
    });
  }

  async getServerFeaturesSnapshot(
    options?: Readonly<{ refresh?: boolean; signal?: AbortSignal }>,
  ): Promise<CliServerFeaturesSnapshot | undefined> {
    const held = readSessionHostHomeFeatures(resolveServerHttpBaseUrl());
    if (held) return held;
    if (options?.refresh === true) {
      const sharedRefresh = this.refreshCachedServerFeaturesSnapshot;
      if (sharedRefresh) {
        const request = sharedRefresh();
        const signal = options.signal;
        if (!signal) return await request;
        signal.throwIfAborted();
        return await new Promise<CliServerFeaturesSnapshot | undefined>((resolve, reject) => {
          const onAbort = () => {
            signal.removeEventListener('abort', onAbort);
            reject(signal.reason);
          };
          signal.addEventListener('abort', onAbort, { once: true });
          void request.then(
            (snapshot) => {
              signal.removeEventListener('abort', onAbort);
              resolve(snapshot);
            },
            (error) => {
              signal.removeEventListener('abort', onAbort);
              reject(error);
            },
          );
        });
      }
      return await refreshServerFeaturesSnapshot({
        serverUrl: resolveServerHttpBaseUrl(),
        signal: options.signal,
      });
    }
    return this.getCachedServerFeaturesSnapshot?.();
  }

  /** Home remains the credential custodian; this forwards only the signed, content-free proof envelope. */
  async authorizeRunnerBrokerReadiness(
    request: RunnerBrokerReadinessRequestV1,
    signal: AbortSignal,
  ): Promise<RunnerBrokerReadinessResponseV1> {
    signal.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${PROVIDER_BROKER_READINESS_AUTHORIZE_HTTP_PATH_V1.replace(':resourceId', encodeURIComponent(request.resourceId))}`,
      request,
      {
        headers: {
          ...requestOriginHeaders(RUNNER_BROKER_ORIGIN),
          Authorization: `Bearer ${this.credential.token}`,
          'Content-Type': 'application/json',
        },
        signal,
      },
    );
    return RunnerBrokerReadinessResponseV1Schema.parse(response.data);
  }

  setLocalMachineId(machineId: string | null | undefined): void {
    this.localMachineId = normalizeLocalMachineId(machineId);
  }

  /**
   * Create a new session or load existing one with the given tag. Creation
   * accepts the canonical protocol metadata shape because a pre-committed
   * Session may not have runtime-owned workspace identity until attach.
   */
  async getOrCreateSession(opts: import('@happier-dev/protocol').SessionCreateOriginFieldsV1 & {
    tag: string,
    metadata: SessionMetadata,
    state: AgentState | null,
    organizationPlacement?: import('@happier-dev/protocol').SessionOrganizationPlacementV1,
    initialAccess?: import('@happier-dev/protocol').SessionInitialAccessDraftV1,
    initialTriggers?: readonly import('@happier-dev/protocol').SessionInitialTriggerAdmissionV1[],
    preparedFinalSessionId?: string,
    manager?: import('@happier-dev/protocol').SessionManagerV1,
    primaryTeamId?: string | null,
    teamCredentialBindings?: import('@happier-dev/protocol/teams').SessionTeamCredentialBindingIntentListV1,
    /** The Agent's own computer keeps the messages; the Home stores none. */
    currentStorageState?: 'machine_only',
    /** A daemon launch can consume the authenticated fresh-only attach projection. */
    requestLaunchWitness?: boolean,
    initialProjectKey?: string | null,
    /** The admitted Action's creation token and, for Action-child births, its body-proof signer. */
    creationAuthorization?: import('@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1').SessionCreationAuthorizationV1,
    /** Machine chosen by admitted requester custody for the daemon's installation proof. */
    localBirthMachineId?: string,
    signal?: AbortSignal,
  }, olderFormatRefusal?: OlderSessionFormatRefusal): Promise<SessionCreateOrLoadResult | null> {
    const environment = sessionProcessEnvironment();
    opts.signal?.throwIfAborted();
    const correspondence = SessionCreationCorrespondenceV1ReadSchema.safeParse(opts.metadata.sessionCreationCorrespondenceV1);
    const recipe = correspondence.success ? correspondence.data.recipe : undefined;
    const inPlace = recipe?.managedCreation ? undefined : recipe?.inPlaceWorkspace;
    const managedCreation = recipe?.managedCreation ?? (inPlace ? {
      homeId: inPlace.serverId, managedId: inPlace.managedId, controller: inPlace.controller, inPlace: true,
    } : undefined);
    const sessionsUrl = `${resolveServerHttpBaseUrl()}/v1/sessions`;
    const localBirthMachineId = inPlace?.controller.machineId ?? opts.localBirthMachineId ?? this.localMachineId
      ?? (managedCreation ? recipe?.execution.machineId : undefined);

    // One terminal classification for every failure this call can meet on its
    // way to a Session: the Account currentness preflight and the sessions
    // request share transport, credentials and the offline/auth contract.
    const settleGetOrCreateSessionFailure = (error: unknown): null => {
      // Never log raw Axios errors: they can contain bearer tokens or vendor keys.
      logger.debug('[API] [ERROR] Failed to get or create session:', serializeAxiosErrorForLog(error));

      // The canonical status reader: the currentness preflight's cause is an
      // HttpStatusError (a minimal Axios-like carrier, not an Axios error), so
      // branding is not a reliable discriminator here.
      const terminalAuthStatus = readHttpStatus(error);
      if (terminalAuthStatus === 401 || terminalAuthStatus === 403) {
        // The creation transport and currentness preflight already classified this refusal.
        if (error instanceof HttpStatusError) throw error;
        // Preserve status and the typed refusal without leaking request config.
        throw createAuthenticationHttpStatusError(terminalAuthStatus, 'Authentication failed',
          axios.isAxiosError(error) ? error.response?.data : undefined);
      }

      if (
        axios.isAxiosError(error)
        && error.response?.status === 400
        && error.response.data
        && typeof error.response.data === 'object'
        && !Array.isArray(error.response.data)
        && (error.response.data as Readonly<Record<string, unknown>>).error === 'invalid-params'
        && (error.response.data as Readonly<Record<string, unknown>>).code
          === 'invalid-session-organization-placement'
      ) {
        // This is the sole server-originated creation-placement result. Do
        // not broaden it to generic 4xx/network failures: callers use the
        // bounded code as an actionable final outcome.
        throw new SessionCreationPlacementError();
      }

      if (shouldTreatGetOrCreateSessionErrorAsOffline(error, { url: sessionsUrl })) {
        return null;
      }

      if (terminalAuthStatus !== null && terminalAuthStatus >= 500) {
        // The creation transport has already classified and sanitized this error.
        if (error instanceof HttpStatusError) throw error;
        const rollback = axios.isAxiosError(error)
          ? readHomeDomainConfirmedRollbackV1(terminalAuthStatus, error.response?.data)
          : null;
        // A responding Home is a server failure. Preserve only its bounded
        // rollback receipt and status, never Axios request credentials.
        throw createHttpStatusError(terminalAuthStatus,
          'Failed to get or create session: Happier server could not complete Session creation', rollback?.code);
      }

      const message = `Failed to get or create session: ${error instanceof Error ? error.message : 'Unknown error'}`;
      // Home answered with a refusal: keep its status and its reason, so the failed start can say why.
      if (terminalAuthStatus !== null) {
        const refusal: unknown = axios.isAxiosError(error) ? error.response?.data : undefined;
        const reason = refusal && typeof refusal === 'object' && 'code' in refusal
          ? readServerRefusalCode({ error: refusal.code }) : readServerRefusalCode(refusal);
        // A bare `invalid-params` names no reason. Other requests use the same word, so name this one here.
        throw createHttpStatusError(terminalAuthStatus, message,
          (reason === 'invalid-params' ? 'home_refused_session_request' : reason) ?? readHomeRefusalCode(error) ?? undefined);
      }
      throw new Error(message);
    };

    const serverBaseUrl = resolveServerHttpBaseUrl();
    const birthServerId = configuration.activeServerId;
    const encryptionModeResolution = await resolveSessionCreateEncryptionMode({
      token: this.credential.token,
      serverBaseUrl,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (encryptionModeResolution.status === 'currentness_unavailable') {
      const { error } = encryptionModeResolution;
      // Keep the stable authentication contract, but do not erase the phase of
      // an unavailable observation or turn it into proof that the Home is offline.
      const status = readHttpStatus(error.cause ?? error);
      if (status === 401 || status === 403) return settleGetOrCreateSessionFailure(error.cause ?? error);
      throw error;
    }
    const {
      desiredSessionEncryptionMode,
      accountEncryptionCurrentness,
      accountWritePolicy,
      serverSupportsFeatureSnapshot,
      serverFeaturesSnapshot,
    } = encryptionModeResolution;
    const initialAccessCreateFields = buildSessionInitialAccessCreateFields(opts, serverFeaturesSnapshot);
    const creationMetadata = addSessionInitialAccessShareStatement(opts.metadata, initialAccessCreateFields, desiredSessionEncryptionMode);
    const preparedFinalSessionId = opts.preparedFinalSessionId
      ?? (desiredSessionEncryptionMode === 'e2ee' ? randomUUID() : undefined);
    const requesterEncryption = this.credential.encryption;
    // The requester runtime supplies this Machine only after own-Account custody is admitted.
    const usesRequesterAccountRoot = opts.localBirthMachineId !== undefined
      && opts.localBirthMachineId === localBirthMachineId
      && (requesterEncryption?.type === 'rotatedContent'
        || (requesterEncryption?.type === 'dataKey' && requesterEncryption.contentRoot !== undefined));
    // Signed Session creation authorization is independent of the installed Machine's custody.
    const usesLocalMachineAccountRoot = this.localMachineId != null && localBirthMachineId === this.localMachineId
      && !this.credential.requesterSessionCredentialScope;
    const holdsAccountContentRoot = requesterEncryption !== null && requesterEncryption !== undefined
      && (requesterEncryption.type !== 'dataKey' || requesterEncryption.contentRoot !== undefined);
    const { format, credentials: resourceCredentials } = await resolveSessionBirthEncryption({
      credentials: this.credential, mode: desiredSessionEncryptionMode, currentness: accountEncryptionCurrentness,
      homeId: readServerIdentityIdFromFeaturesSnapshot(serverFeaturesSnapshot),
      // The controller runs the Agent for managed files and for its own sandbox. It holds the Account's secret, as for any Session.
      custody: managedCreation && !(managedCreation.controller?.machineId === this.localMachineId && usesLocalMachineAccountRoot && holdsAccountContentRoot) ? 'public-recipient' : 'local-root',
      predecessorRejoinCandidate: !usesLocalMachineAccountRoot && !usesRequesterAccountRoot,
      ...(olderFormatRefusal ? { olderFormatRefusal } : {}), signal: opts.signal,
    });
    const launchInstallationId = format === 'self' ? readInstallationIdentityIfExistsSync()?.installationId : undefined;
    if (format === 'self' && (!localBirthMachineId || !launchInstallationId)) throw createSessionContentRootUpgradePendingError();
    if (format === 'self' && usesRequesterAccountRoot && !accountEncryptionCurrentness.rotatedContentKeyFingerprint) {
      // Predecessor owner metadata uses the Account's separate classical key.
      if (accountWritePolicy.writeRule === 'predecessor') {
        await resolveCliAccountContentStorageForIdentity({
          currentness: accountEncryptionCurrentness, credentials: this.credential, signal: opts.signal,
        });
      }
      opts.signal?.throwIfAborted();
    }
    const sessionOwnerAccountId = managedCreation ? readAccountIdFromToken(this.credential.token) : null;
    if (format === 'other' && (!managedCreation || !sessionOwnerAccountId || !localBirthMachineId)) {
      throw createHttpStatusError(403, 'Managed Session birth requires the committing installation');
    }
    const encryptionContext = format === 'other' && managedCreation && sessionOwnerAccountId
      ? await resolveSessionEncryptionContext(resourceCredentials, { accountRecipient: await requireOwnAccountSealRecipient({
          credentials: resourceCredentials,
          signedXWingRecipient: requireAccountSealCurrentnessProofV1(accountEncryptionCurrentness),
          homeId: managedCreation.homeId,
          accountId: sessionOwnerAccountId,
        }) })
      : format === 'self' || format === 'legacy'
        ? await resolveSessionEncryptionContext(resourceCredentials, { suite: format })
        : null;
    const submittedDataEncryptionKey = encryptionContext?.dataEncryptionKey
      ? encodeBase64(encryptionContext.dataEncryptionKey) : null;
    const ownerRecipientFingerprint = encryptionContext?.recipientFingerprint;
    const materializedInitialAccessCreateFields = await materializeSessionInitialAccessCreateFields({
      recipientHomeId: readServerIdentityIdFromFeaturesSnapshot(serverFeaturesSnapshot),
      fields: initialAccessCreateFields,
      sessionEncryptionMode: desiredSessionEncryptionMode,
      sessionDataKey: encryptionContext?.encryptionVariant === 'dataKey'
        ? encryptionContext.encryptionKey
        : null,
      token: this.credential.token,
      serverHttpBaseUrl: serverBaseUrl,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });

    const resolvePositiveIntEnv = (raw: string | undefined, fallback: number, bounds: { min: number; max: number }): number => {
      const value = (raw ?? '').trim();
      if (!value) return fallback;
      const parsed = Number.parseInt(value, 10);
      if (!Number.isFinite(parsed)) return fallback;
      return Math.min(bounds.max, Math.max(bounds.min, Math.trunc(parsed)));
    };

    const retryMaxAttempts = resolvePositiveIntEnv(environment.HAPPIER_API_CREATE_SESSION_RETRY_MAX_ATTEMPTS, 10, { min: 1, max: 50 });
    const retryBaseDelayMs = resolvePositiveIntEnv(environment.HAPPIER_API_CREATE_SESSION_RETRY_BASE_DELAY_MS, 250, { min: 0, max: 30_000 });
    const retryMaxDelayMs = resolvePositiveIntEnv(environment.HAPPIER_API_CREATE_SESSION_RETRY_MAX_DELAY_MS, 2_000, { min: 0, max: 30_000 });

    const sleep = async (ms: number): Promise<void> => {
      if (ms <= 0) return;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          opts.signal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = () => {
          clearTimeout(timer);
          reject(opts.signal?.reason ?? new Error('Session creation cancelled'));
        };
        if (opts.signal?.aborted) {
          onAbort();
          return;
        }
        opts.signal?.addEventListener('abort', onAbort, { once: true });
      });
    };

    const e2eCreateSessionDelayMs = resolvePositiveIntEnv(
      environment.HAPPIER_E2E_DELAY_CREATE_SESSION_MS,
      0,
      { min: 0, max: 30_000 },
    );
    if (e2eCreateSessionDelayMs > 0) {
      await sleep(e2eCreateSessionDelayMs);
    }

    // The same creation tag reconciles a lost receipt as well as transient 5xx.
    // A later failed attempt cannot prove that an earlier ambiguous birth rolled back.
    let unresolvedCreationError: Error | null = null;
    let awaitedOwnKeyConfirmation = false;
    for (let attempt = 1; attempt <= retryMaxAttempts; attempt += 1) {
      if (opts.signal?.aborted && unresolvedCreationError) throw unresolvedCreationError;
      opts.signal?.throwIfAborted();
      let preparingMachineAccess = false;
      try {
        const { ownerMetadataValue: submittedOwnerMetadata, ...metadataEnvelopeFields } = desiredSessionEncryptionMode === 'plain'
          ? buildSessionMetadataEnvelopeFields({
              credentials: resourceCredentials,
              accountEncryptionMode: accountEncryptionCurrentness.mode,
              writePolicy: accountWritePolicy,
              metadata: creationMetadata,
              agentState: opts.state,
              storedContentMode: 'plain',
            })
          : (() => {
              if (!encryptionContext) {
                throw new Error('Session encryption context is unavailable');
              }
              return buildSessionMetadataEnvelopeFields({
                credentials: resourceCredentials,
                accountEncryptionMode: accountEncryptionCurrentness.mode,
                writePolicy: accountWritePolicy,
                metadata: creationMetadata,
                agentState: opts.state,
                preparedFinalSessionId,
                storedContentMode: 'e2ee',
                encryptionKey: encryptionContext.encryptionKey,
                encryptionVariant: encryptionContext.encryptionVariant,
              });
            })();

        const response = await postSessionCreationRequest<CreateSessionResponse>({
          serverUrl: serverBaseUrl,
          token: this.credential.token,
          ...((!recipe?.managedCreation || ownerRecipientFingerprint !== undefined) && localBirthMachineId && 'sharedMetadata' in metadataEnvelopeFields
            ? { localBirthMachineId } : {}),
          ...(launchInstallationId && localBirthMachineId ? { launchMachineId: localBirthMachineId, launchInstallationId } : {}),
          ...('sharedMetadata' in metadataEnvelopeFields && typeof creationMetadata.profileId === 'string'
            ? { launchProfileId: creationMetadata.profileId } : {}),
          body: {
            tag: opts.tag,
            ...(recipe?.recordAssociationKey === undefined ? {} : { recordAssociationKey: recipe.recordAssociationKey }),
            ...pickSessionCreateOriginFields(opts),
            ...(managedCreation ? { managedCreation } : {}),
            ...(opts.manager !== undefined ? { manager: opts.manager } : {}),
            ...(opts.currentStorageState ? { currentStorageState: opts.currentStorageState } : {}),
            ...materializedInitialAccessCreateFields,
            ...(opts.initialTriggers !== undefined ? { initialTriggers: opts.initialTriggers } : {}),
            ...(preparedFinalSessionId !== undefined ? { preparedFinalSessionId } : {}),
            ...metadataEnvelopeFields,
            dataEncryptionKey: submittedDataEncryptionKey,
            ...(ownerRecipientFingerprint !== undefined
              ? { ownerRecipientContentPublicKeyFingerprint: ownerRecipientFingerprint } : {}),
            ...(serverSupportsFeatureSnapshot ? { encryptionMode: desiredSessionEncryptionMode } : {}),
            ...(opts.organizationPlacement ? { organizationPlacement: opts.organizationPlacement } : {}),
            ...(opts.teamCredentialBindings !== undefined ? { teamCredentialBindings: opts.teamCredentialBindings } : {}),
          },
          ...(opts.requestLaunchWitness ? { requestLaunchWitness: true } : {}),
          ...('sharedMetadata' in metadataEnvelopeFields && opts.initialProjectKey !== undefined
            ? { initialProjectKey: opts.initialProjectKey } : {}),
          ...(opts.creationAuthorization ? { creationAuthorizationToken: opts.creationAuthorization.token } : {}),
          ...(opts.creationAuthorization?.prepareRequestProof
            ? { prepareCreationAuthorizationProof: opts.creationAuthorization.prepareRequestProof } : {}),
          ...(opts.signal ? { signal: opts.signal } : {}),
        });

        logger.debug(`Session created/loaded: ${response.data.session.id} (tag: ${opts.tag})`)
        const raw = response.data.session;
        const manager = SessionManagerV1Schema.safeParse(raw.manager);
        const origin = SessionAwarenessOriginV1Schema.safeParse(raw.origin);
        const parsedOrganizationPlacement = SessionOrganizationPlacementV1Schema.safeParse(
          response.data.organizationPlacement,
        );
        const sessionCreationOutcome = typeof response.data.created === 'boolean'
          && parsedOrganizationPlacement.success
          ? {
              disposition: response.data.created ? 'created' as const : 'rejoined' as const,
              organizationPlacement: parsedOrganizationPlacement.data,
            }
          : undefined;
        let launchWitness: SessionCreateOrLoadResult['launchWitness'];
        if (opts.requestLaunchWitness && sessionCreationOutcome?.disposition === 'created'
          && response.data.launchWitness !== undefined) {
          const { accountEncryptionMode, acceptedTeamCredentialBinding, pendingExecutionRunIds, projectKey } =
            SessionBirthLaunchWitnessV1Schema.parse(response.data.launchWitness);
          launchWitness = {
            accountEncryptionMode,
            ownerReadAuthority: { serverHttpBaseUrl: serverBaseUrl, tokenHash: hashCommittedLaunchBearer(this.credential.token) },
            ...(accountEncryptionCurrentness.mode === accountEncryptionMode ? { accountEncryptionCurrentness } : {}),
            rawSession: V2SessionRecordSchema.parse({ ...raw, acceptedTeamCredentialBinding, pendingExecutionRunIds, projectKey }),
          };
        }
        const machineAccessBindingCommittedFor = response.data.created === true
          && typeof response.data.machineAccessBindingCommittedFor === 'string'
          ? response.data.machineAccessBindingCommittedFor : undefined;
        const ensureLocalMachineAccess = async () => {
          if (!this.localMachineId || machineAccessBindingCommittedFor === this.localMachineId) return;
          // Machine admission may begin as soon as creation settles. The
          // Session socket also ensures this binding, but can connect later.
          preparingMachineAccess = true;
          await ensureSessionMachineAccessKeyBinding({
            serverUrl: serverBaseUrl,
            token: this.credential.token,
            sessionId: raw.id,
            machineId: this.localMachineId,
            sessionCreatedByCaller: response.data.created === true,
          });
          preparingMachineAccess = false;
        };

        const sessionEncryptionMode: 'e2ee' | 'plain' =
          raw.encryptionMode === 'plain' ? 'plain' : 'e2ee';
        assertSessionEncryptionModeAllowedByEffectiveClientRequirement(sessionEncryptionMode);
        const metadataLayoutVersion = readSessionMetadataLayoutVersion(raw.metadataLayoutVersion);
        const rawOwnerMetadata = raw.ownerMetadata;
        const parsedOwnerMetadataEnvelope =
          StoredSessionOwnerMetadataEnvelopeV1Schema.safeParse(
            rawOwnerMetadata,
          );
        const resolveReturnedMetadata = (decodedMetadata: unknown): Readonly<{
          metadata: Metadata;
          ownerMetadata: SessionOwnerMetadataV1 | null;
        }> => {
          const metadata = tryReadApiSessionMetadataForLayout(
            decodedMetadata,
            metadataLayoutVersion,
          );
          if (!metadata) {
            throw new Error('Session metadata does not match its declared privacy layout');
          }
          if (metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1) {
            return { metadata, ownerMetadata: null };
          }
          // The authenticated Home accepted the ciphertext this operation just
          // sealed. Rejoins and changed envelopes must open the returned owner data.
          const submittedEnvelope = metadataEnvelopeFields.ownerMetadata;
          const returnedEnvelope = parsedOwnerMetadataEnvelope.success ? parsedOwnerMetadataEnvelope.data : null;
          const ownerMetadata = response.data.created === true
            && submittedEnvelope.t === 'encrypted'
            && returnedEnvelope?.t === 'encrypted'
            && returnedEnvelope.c === submittedEnvelope.c
            ? submittedOwnerMetadata
            : tryDecryptSessionOwnerMetadata({
                credentials: resourceCredentials,
                accountEncryptionMode: accountEncryptionCurrentness.mode,
                rawSession: { metadataLayoutVersion: raw.metadataLayoutVersion, ownerMetadata: rawOwnerMetadata },
              });
          if (!ownerMetadata) {
            throw new SessionMetadataPrivacyUpgradeRequiredError([]);
          }
          return {
            metadata: projectSessionOwnerCompatibilityViewV1({
              sharedMetadata: StoredSessionSharedMetadataV1Schema.parse(decodedMetadata),
              ownerMetadata,
            }) as Metadata,
            ownerMetadata,
          };
        };

        const projectKey = readSessionProjectKeyProjection(raw);
        if (sessionEncryptionMode === 'plain') {
          const decodedMetadata = JSON.parse(String(raw.metadata ?? 'null'));
          const { metadata: runtimeMetadata, ownerMetadata } = resolveReturnedMetadata(decodedMetadata);
          assertSessionCreationCorrespondenceMatches(
            opts.metadata.sessionCreationCorrespondenceV1,
            ownerMetadata,
          );
          await ensureLocalMachineAccess();
          opts.signal?.throwIfAborted();
          return {
            id: raw.id,
            ...(projectKey !== undefined ? { projectKey } : {}),
            seq: raw.seq,
            ...(raw.archivedAt === undefined ? {} : { archivedAt: raw.archivedAt }),
            ...(raw.currentStorageState ? { currentStorageState: raw.currentStorageState } : {}),
            workDepth: typeof raw.workDepth === 'number' ? raw.workDepth : 0,
            ...(manager.success ? { manager: manager.data } : {}),
            ...(origin.success ? { origin: origin.data } : {}),
            encryptionMode: 'plain' as const,
            metadata: runtimeMetadata,
            metadataLayoutVersion,
            ...(ownerMetadata && parsedOwnerMetadataEnvelope.success
              ? {
                  ownerMetadata,
                  ownerMetadataEnvelope:
                    parsedOwnerMetadataEnvelope.data,
                }
              : {}),
            metadataVersion: raw.metadataVersion,
            agentState: raw.agentState
              ? JSON.parse(String(raw.agentState))
              : null,
            agentStateVersion: raw.agentStateVersion,
            ...(sessionCreationOutcome ? { sessionCreationOutcome } : {}),
            ...(launchWitness ? { launchWitness } : {}),
            ...(machineAccessBindingCommittedFor ? { machineAccessBindingCommittedFor } : {}),
          };
        }

        const keyedCredential = requireAccountEncryptionCredentials(resourceCredentials);
        const responseEncryptionContext = response.data.created === true && encryptionContext
          && submittedDataEncryptionKey !== null && raw.dataEncryptionKey === submittedDataEncryptionKey
          ? encryptionContext
          : await openSessionEncryptionContextFromCredentials(keyedCredential, raw);
        if (!responseEncryptionContext) throw new Error('Failed to open session dataEncryptionKey');
        const sessionEncryptionKey = responseEncryptionContext.encryptionKey;
        const decodedMetadata = decrypt(
          sessionEncryptionKey,
          responseEncryptionContext.encryptionVariant,
          decodeBase64(raw.metadata),
        );
        const { metadata: runtimeMetadata, ownerMetadata } = resolveReturnedMetadata(decodedMetadata);
        assertSessionCreationCorrespondenceMatches(
          opts.metadata.sessionCreationCorrespondenceV1,
          ownerMetadata,
        );
        await prepareSessionInitialAccessDataKeyEnvelopes({
          fields: initialAccessCreateFields,
          sessionId: raw.id,
          sessionEncryptionMode,
          credentials: this.credential,
          session: raw,
          token: this.credential.token,
          serverHttpBaseUrl: serverBaseUrl,
          ...(opts.signal ? { signal: opts.signal } : {}),
        });
        await ensureLocalMachineAccess();
        opts.signal?.throwIfAborted();
        const agentState = raw.agentState
          ? decrypt(
              sessionEncryptionKey,
              responseEncryptionContext.encryptionVariant,
              decodeBase64(raw.agentState),
            )
          : null;

        return {
          id: raw.id,
          ...(projectKey !== undefined ? { projectKey } : {}),
          seq: raw.seq,
          ...(raw.archivedAt === undefined ? {} : { archivedAt: raw.archivedAt }),
          ...(raw.currentStorageState ? { currentStorageState: raw.currentStorageState } : {}),
          workDepth: typeof raw.workDepth === 'number' ? raw.workDepth : 0,
          ...(manager.success ? { manager: manager.data } : {}),
          ...(origin.success ? { origin: origin.data } : {}),
          encryptionMode: 'e2ee' as const,
          encryptionKey: sessionEncryptionKey,
          encryptionVariant: responseEncryptionContext.encryptionVariant,
          metadata: runtimeMetadata,
          metadataLayoutVersion,
          ...(ownerMetadata && parsedOwnerMetadataEnvelope.success
            ? {
                ownerMetadata,
                ownerMetadataEnvelope:
                  parsedOwnerMetadataEnvelope.data,
              }
            : {}),
          metadataVersion: raw.metadataVersion,
          agentState,
          agentStateVersion: raw.agentStateVersion,
          ...(sessionCreationOutcome ? { sessionCreationOutcome } : {}),
          ...(launchWitness ? {
            launchWitness: {
              ...launchWitness,
              openedBirth: { metadata: decodedMetadata, ownerMetadata, agentState, crypto: responseEncryptionContext },
            },
          } : {}),
          ...(machineAccessBindingCommittedFor ? { machineAccessBindingCommittedFor } : {}),
        };
      } catch (error) {
        const outcomeUnknown = error instanceof Error && 'code' in error && error.code === 'outcome_unknown';
        if (outcomeUnknown) unresolvedCreationError ??= error;
        if (opts.signal?.aborted) {
          throw unresolvedCreationError ?? opts.signal.reason ?? error;
        }
        const formatRefusal = unresolvedCreationError ? null
          : readOlderSessionFormatRefusal({ format, writePolicy: accountWritePolicy, previous: olderFormatRefusal }, error);
        if (formatRefusal) return await this.getOrCreateSession(opts, formatRefusal);
        // A new Account's first start can arrive before this computer has confirmed its key to Home.
        if (!awaitedOwnKeyConfirmation && !unresolvedCreationError && usesLocalMachineAccountRoot && this.ownMachineClient
          && error instanceof HttpStatusError && 'code' in error && error.code === SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE) {
          awaitedOwnKeyConfirmation = true;
          const confirmation = this.ownMachineClient.confirmOwnContentRoot();
          await (opts.signal ? waitForObservation(confirmation, opts.signal) : confirmation);
          attempt -= 1; // Home stored nothing, so this isn't one of the lost-receipt retries.
          continue;
        }
        if (error instanceof HttpStatusError && 'code' in error && (error.code === SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE
          || error.code === SESSION_METADATA_PRIVACY_UPGRADE_REQUIRED_CODE)) {
          throw unresolvedCreationError ?? error;
        }
        const terminalCreationDetail = readSessionCreationTerminalSpawnErrorDetail(error);
        if (error instanceof SessionCreationCorrespondenceConflictError
          || terminalCreationDetail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_MANAGED_TARGET_BUSY) {
          throw error;
        }
        if (terminalCreationDetail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_TEAM_CREDENTIAL_REFUSED) {
          throw unresolvedCreationError ?? error;
        }
        const upgradeRequired = readCliClientUpgradeRequired(error);
        if (
          upgradeRequired?.requirement
          && 'kind' in upgradeRequired.requirement
          && upgradeRequired.requirement.kind
            === 'account-stored-content'
        ) {
          if (unresolvedCreationError) throw unresolvedCreationError;
          throw Object.assign(
            new Error(
              'Session creation requires a stored-content-compatible server',
            ),
            {
              code: 'client-upgrade-required' as const,
              retryable: false as const,
              requirement: upgradeRequired.requirement,
            },
          );
        }
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        const initialTriggerError = axios.isAxiosError(error) && typeof status === 'number'
          ? readSessionCreationInitialTriggerError(error.response?.data, status)
          : null;
        if (initialTriggerError) throw unresolvedCreationError ?? initialTriggerError;
        const initialAccessServerError = axios.isAxiosError(error) && typeof status === 'number'
          ? readSessionInitialAccessServerError(error.response?.data, status)
          : null;
        if (initialAccessServerError) throw unresolvedCreationError ?? initialAccessServerError;
        const isRetryable5xx = typeof status === 'number' && status >= 500 && status < 600;
        // A Session already exists here. An access-key receipt can be lost
        // after commit; the same Session/Machine tuple is reconciled by the
        // incumbent creation retry owner, never the generic offline/null path.
        const retryableMachineAccessFailure = preparingMachineAccess && classifyServerEndpointError(error).retryable;
        if ((outcomeUnknown || isRetryable5xx || retryableMachineAccessFailure) && attempt < retryMaxAttempts) {
          // Do not log raw Axios errors: they can contain bearer tokens or vendor keys.
          logger.debug('[API] [WARN] getOrCreateSession creation receipt unavailable, retrying the same tag:', serializeAxiosErrorForLog(error));
          const delayMs = Math.min(retryMaxDelayMs, retryBaseDelayMs * Math.pow(2, attempt - 1));
          await sleep(delayMs).catch((cause: unknown) => { throw unresolvedCreationError ?? cause; });
          continue;
        }

        if (unresolvedCreationError) throw unresolvedCreationError;
        if (retryableMachineAccessFailure) throw error;
        return settleGetOrCreateSessionFailure(error);
      }
    }

    // Unreachable (retryMaxAttempts is min 1); keep TS happy.
    return null;
  }

  /**
   * Register or update machine with the server
   * Returns the current machine state from the server with decrypted metadata and daemonState
   */
  async getMachine(machineId: string, options?: Readonly<{ signal?: AbortSignal;
    authorization?: ExternalActionExecutionAuthorizationV1;
    effectActionId?: string }>): Promise<Machine | null> {
    if (options?.authorization) return ApiClient.getRequesterMachine(machineId, { ...options, authorization: options.authorization });
    return this.getOwnMachine(machineId, options);
  }

  /**
   * Reads non-secret machine operation capabilities without decrypting E2EE metadata or daemonState.
   */
  async getMachineOperationCapabilities(machineId: string, options?: Readonly<{ signal?: AbortSignal }>): Promise<Readonly<{
    id: string;
    operationProtocolCapabilities?: unknown;
    operationProtocolCapabilitiesRevision?: unknown;
  }> | null> {
    options?.signal?.throwIfAborted();
    const raw = await this.readPublishedMachineRow(machineId, options);
    if (!raw || raw.id !== machineId) return null;
    return {
      id: raw.id,
      operationProtocolCapabilities: raw.operationProtocolCapabilities,
      operationProtocolCapabilitiesRevision: raw.operationProtocolCapabilitiesRevision,
    };
  }

  private async getOwnMachine(
    machineId: string,
    options?: Readonly<{ signal?: AbortSignal }>,
    daemonServerId?: string,
  ): Promise<Machine | null> {
    options?.signal?.throwIfAborted();
    const restrictedScope = readRestrictedMachineCredentialScope(this.credential.token);
    if (restrictedScope !== undefined) {
      return this.getRestrictedMachine(machineId, restrictedScope, options?.signal, daemonServerId);
    }
    const accountMode = await this.getAccountEncryptionMode({ signal: options?.signal });
    const raw = await this.readPublishedMachineRow(machineId, options);
    if (!raw) return null;
    try {
      const machine = await this.decodePublishedMachine(machineId, raw, accountMode);
      options?.signal?.throwIfAborted();
      return machine;
    } catch (error) {
      if (daemonServerId === undefined || !isAccountModeDowngradeUnverifiedError(error)) throw error;
      // A running daemon can observe the owner's local keep-keys decision without
      // changing its authenticated Home identity or issuing another Home read.
      const stored = await readStoredCredentialCustodyForServerId(daemonServerId).catch(() => null);
      options?.signal?.throwIfAborted();
      if (stored?.token !== this.credential.token || readAccountE2eeCustody(stored) !== 'historical') throw error;
      const machine = await ApiClient.decodePublishedMachineForAuthority(machineId, raw, accountMode, stored);
      options?.signal?.throwIfAborted();
      return machine;
    }
  }

  private async getRestrictedMachine(
    machineId: string,
    scope: Exclude<ReturnType<typeof readRestrictedMachineCredentialScope>, undefined>,
    signal?: AbortSignal,
    serverId?: string,
  ): Promise<Machine> {
    const { row, dataKey } = await readRestrictedMachineStartup({ credentials: this.credential, scope, machineId, signal, serverId });
    try {
      signal?.throwIfAborted();
      const machine = await ApiClient.decodePublishedMachineForAuthority(machineId, row, dataKey ? 'e2ee' : 'plain', this.credential, undefined, dataKey ?? undefined);
      signal?.throwIfAborted();
      return machine;
    } catch (error) {
      dataKey?.fill(0);
      throw error;
    }
  }

  /** A private projection supplies crypto; the original carrier supplies every outward request. */
  static async getRequesterMachine(machineId: string, options: Readonly<{ authorization: ExternalActionExecutionAuthorizationV1;
    signal?: AbortSignal; effectActionId?: string }>): Promise<Machine | null> {
    options.signal?.throwIfAborted();
    const account = options.authorization.requesterAccountProjection;
    const http = options.authorization.requesterHttpProjection;
    if (!account || !http || account.accountId !== options.authorization.binding.accountId
      || account.accountId !== http.accountId || account.serverId !== http.serverId
      || !await account.isCurrent() || !await http.isCurrent()) throw new MachineContentKeyUnavailableError(machineId);
    const raw = await readPublishedMachineRow(machineId, undefined, options);
    options.signal?.throwIfAborted();
    const machine = raw
      ? await ApiClient.decodePublishedMachineForAuthority(machineId, raw, account.accountEncryptionMode, undefined, options.authorization)
      : null;
    if (!await account.isCurrent() || !await http.isCurrent()) throw new MachineContentKeyUnavailableError(machineId);
    options.signal?.throwIfAborted();
    return machine;
  }

  private async readPublishedMachineRow(machineId: string, options?: Readonly<{ signal?: AbortSignal;
    authorization?: ExternalActionExecutionAuthorizationV1;
    effectActionId?: string }>): Promise<PublishedMachineRow | null> {
    return readPublishedMachineRow(machineId, this.credential, options);
  }

  private decodePublishedMachine(machineId: string, raw: PublishedMachineRow, accountMode: ConnectedServiceAccountEncryptionMode,
    history?: ResourceDataKeyHistory): Promise<Machine & { encryptionMode: 'plain' | 'e2ee' }> {
      return ApiClient.decodePublishedMachineForAuthority(machineId, raw, accountMode, this.credential, undefined, undefined, history);
  }

  private static async decodePublishedMachineForAuthority(machineId: string, raw: PublishedMachineRow,
    accountMode: ConnectedServiceAccountEncryptionMode, credentials?: StoredCredentials, authorization?: ExternalActionExecutionAuthorizationV1,
    installationDataKey?: Uint8Array, history?: ResourceDataKeyHistory): Promise<Machine & { encryptionMode: 'plain' | 'e2ee' }> {
      if (raw.id !== machineId) throw new MachineContentKeyUnavailableError(machineId);
      const access = raw.access === undefined ? undefined : AccessibleMachineAccessV1Schema.parse(raw.access);
      if (access && access.accessState !== 'ready') throw new MachineContentKeyUnavailableError(machineId);
      const account = authorization?.requesterAccountProjection;
      const foreign = access !== undefined && access.custodian.accountId !== (account?.accountId ?? readAccountIdFromToken(credentials!.token));
      const keyBasis = raw.keyBasis === undefined ? undefined : MachineKeyBasisV1Schema.parse(raw.keyBasis);
      if (keyBasis && (keyBasis.metadataVersion !== raw.metadataVersion || keyBasis.daemonStateVersion !== raw.daemonStateVersion
        || (!foreign && keyBasis.dataEncryptionKey !== (raw.dataEncryptionKey ?? null)))) {
        throw new MachineContentKeyUnavailableError(machineId);
      }
      const expectedAccountMode = access?.resourceMode ?? raw.storageMode ?? accountMode;
      if (authorization && !account?.resolveMachineContentEncryptionContext) throw new MachineContentKeyUnavailableError(machineId);
      const encryptionContext: MachineContentEncryptionContext = installationDataKey
        ? { encryptionMode: 'e2ee' as const, encryptionVariant: 'dataKey' as const, encryptionKey: installationDataKey }
        : await (account?.resolveMachineContentEncryptionContext?.(raw) ?? resolvePublishedMachineEncryptionContext({
        credentials: credentials!,
        machineId,
        expectedAccountMode,
        access: raw.access,
        publishedDataEncryptionKey: raw.dataEncryptionKey,
        machineKind: raw.kind,
        installationId: raw.installationId,
        runnerContentKeyBinding: raw.runnerContentKeyBinding,
        history,
      }));
      const machineCodec = createMachineContentCodec(encryptionContext);
      const openedMetadata = raw.metadata ? machineCodec.decodeStored(raw.metadata) : null;
      const openedDaemonState = raw.daemonState ? machineCodec.decodeStored(raw.daemonState) : null;
      if ((raw.metadata && openedMetadata === null) || (raw.daemonState && openedDaemonState === null)) {
        throw new MachineContentKeyUnavailableError(machineId);
      }
      const operationProtocolCapabilities = readMachineOperationProtocolCapabilitiesProjectionV1({
        machineId,
        value: raw,
      });

      const common = {
        id: raw.id,
        installationId: raw.installationId,
        ...(raw.installationPublicKey ? { installationPublicKey: raw.installationPublicKey } : {}),
        active: raw.active,
        activeAt: raw.activeAt,
        revokedAt: raw.revokedAt,
        replacedByMachineId: raw.replacedByMachineId,
        dataEncryptionKey: raw.dataEncryptionKey ?? null,
        ...(keyBasis ? { keyBasis } : {}),
        ...(access ? { access } : {}),
        ...(raw.deploymentApp === undefined ? {} : { deploymentApp: raw.deploymentApp }),
        metadata: projectMachinePublishedMetadataFromRowV1(raw.metadata ? StoredMachinePublishedMetadataV1Schema.parse(openedMetadata) : null, raw.devcontainerChild),
        metadataVersion: raw.metadataVersion || 0,
        daemonState: raw.daemonState ? StoredMachinePublishedDaemonStateV1Schema.parse(openedDaemonState) : null,
        daemonStateVersion: raw.daemonStateVersion || 0,
        operationProtocolCapabilities: operationProtocolCapabilities?.capabilities ?? null,
        operationProtocolCapabilitiesRevision: operationProtocolCapabilities?.revision ?? null,
      };
      return encryptionContext.encryptionMode === 'plain'
        ? { ...common, encryptionMode: 'plain' }
        : {
            ...common,
            encryptionMode: 'e2ee',
            encryptionKey: encryptionContext.encryptionKey,
            encryptionVariant: encryptionContext.encryptionVariant,
            ...(encryptionContext.historical ? { historical: true as const } : {}),
          };
  }

  /** Owner preparation converts historical content once; an ambiguous POST is never replayed. */
  async prepareMachineContentKey(machineId: string, options?: Readonly<{
    serverIdentityId?: string;
    signal?: AbortSignal;
    /** A captured Home/Account transport, including private Action continuation authority. */
    request?: (request: Readonly<{ method: 'GET' | 'POST'; path: string; body?: unknown; signal?: AbortSignal }>) => Promise<Readonly<{ status: number; data: unknown }>>;
    serverHttpBaseUrl?: string;
    /** The first authenticated observation from this same preparation pass. */
    initialMachineRow?: PublishedMachineRow;
    /** Move the content to a new key made here, whatever the current key is. */
    replaceKey?: true;
    onKeyProposed?: (key: Uint8Array) => Promise<void>;
    isCurrent?: () => boolean | Promise<boolean>;
    /** The caller's recovery history for this same pass; the caller disposes it. */
    history?: ResourceDataKeyHistory;
  }>): Promise<Machine> {
    const profileId = configuration.activeServerId;
    const serverBaseUrl = resolveServerHttpBaseUrl();
    const assertCurrent = async () => {
      if (await options?.isCurrent?.() === false || (!options?.request
        && (configuration.activeServerId !== profileId || resolveServerHttpBaseUrl() !== serverBaseUrl))) {
        throw new MachineContentKeyUnavailableError(machineId);
      }
    };
    const request = async (method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal) => {
      await assertCurrent();
      if (method === 'POST') {
        // Observe authority after asynchronous custody/preparation and before
        // transmitting the revision-fenced proposal. A refusal here is known
        // to be unsent, so it must not enter unknown-outcome reconciliation.
        try {
          const currentMode = options?.request
            ? await readAccountEncryptionModeOnce({ credentials: this.credential, request: () => options.request!({
                method: 'GET', path: '/v1/account/encryption', ...(signal ? { signal } : {}),
              }) })
            : null;
          const mode = currentMode
            ? currentMode.kind === 'resolved' ? currentMode.mode : 'unknown'
            : await this.getAccountEncryptionMode({ usage: 'fresh-authority', signal });
          if (mode !== accountMode) throw new MachineContentKeyPreparationErrorV1('machine_unavailable');
          signal?.throwIfAborted();
        } catch {
          throw new MachineContentKeyPreparationErrorV1('machine_unavailable');
        }
      }
      const response = options?.request
        ? await options.request({ method, path, ...(body === undefined ? {} : { body }), ...(signal ? { signal } : {}) })
        : method === 'GET'
          ? await axios.get<unknown>(`${serverBaseUrl}${path}`, {
              headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), Authorization: `Bearer ${this.credential.token}` },
              ...(signal ? { signal } : {}),
            })
          : await axios.post<unknown>(`${serverBaseUrl}${path}`, body, {
              headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), Authorization: `Bearer ${this.credential.token}` },
              ...(signal ? { signal } : {}),
            });
      await assertCurrent();
      return response;
    };
    options?.signal?.throwIfAborted();
    const boundAccountMode = options?.request ? await readAccountEncryptionModeOnce({
      credentials: this.credential,
      usage: 'identity',
      ...(options.serverHttpBaseUrl ? { scope: { token: this.credential.token, serverBaseUrl: options.serverHttpBaseUrl, signal: options.signal } } : {}),
      request: () => request('GET', '/v1/account/encryption', undefined, options.signal),
    }) : null;
    const accountMode = boundAccountMode
      ? boundAccountMode.kind === 'resolved' ? boundAccountMode.mode : 'unknown'
      : await this.getAccountEncryptionMode({ signal: options?.signal });
    if (accountMode === 'unknown') throw new MachineContentKeyUnavailableError(machineId);
    let initialMachineRow = options?.initialMachineRow;
    const observe = async (signal?: AbortSignal): Promise<PublishedMachineRow> => {
      const firstObservation = initialMachineRow;
      initialMachineRow = undefined;
      if (firstObservation && accountMode === 'e2ee') return firstObservation;
      // Ordinary plain readers lock historical ciphertext. Only its custodian
      // recovery snapshot may open it with genuinely retained predecessor material.
      const path = `/v1/machines/${encodeURIComponent(machineId)}`
        + (accountMode === 'plain' ? '/content-key/transition' : '');
      const response = await request('GET', path, undefined, signal);
      if (response.status !== 200) throw new MachineContentKeyUnavailableError(machineId);
      if (!response.data || typeof response.data !== 'object' || !('machine' in response.data)) throw new MachineContentKeyUnavailableError(machineId);
      return MachinePublishedRowV1Schema.parse(response.data.machine);
    };
    const custodianAccountId = readAccountIdFromToken(this.credential.token);
    if (!custodianAccountId) throw new MachineContentKeyUnavailableError(machineId);
    const material = resolveCliAccountScopedCryptoMaterial(this.credential);
    const credential = this.credential.encryption;
    const canBorrowHistory = !options?.request && accountMode === 'e2ee'
      && (credential?.type === 'rotatedContent' || (credential?.type === 'legacy' && !!credential.recoveryLocator));
    const ownHistory = options?.history ? null : createRecoverySelectedResealHistoryReader(async () => {
      const current = await resolveCliAccountContentStorageContext({
        credentials: this.credential, serverBaseUrl, signal: options?.signal,
      });
      return await current.readPredecessorHistory?.(options?.signal) ?? null;
    });
    const history = options?.history ?? ownHistory!;
    type Opened = Awaited<ReturnType<ApiClient['decodePublishedMachine']>>
      | Readonly<{ encryptionMode: 'e2ee'; decodeHistorical: (ciphertext: string) => unknown }>;
    try {
      const homeId = options?.request ? options.serverIdentityId : await resolveServerProfileHomeIdentityId(profileId);
      const prepared = await prepareMachineContentKeyV1<Opened>({ machineId,
        ...(homeId ? { accountRecipient: { homeId, read: async (signal?: AbortSignal) => {
          const response = await request('GET', `/v1/machines/${encodeURIComponent(machineId)}/content-key/transition`, undefined, signal);
          const snapshot = MachineContentKeyTransitionSnapshotV1Schema.safeParse(response.data);
          return response.status === 200 && snapshot.success ? snapshot.data.accountRecipient ?? null : null;
        } } } : {}),
        custodianAccountId, targetMode: accountMode, material, ...(options?.replaceKey ? { replaceKey: true as const } : {}),
        onKeyProposed: options?.onKeyProposed,
        ...(this.credential.encryption?.type === 'dataKey' ? { dataKeyPublicKey: this.credential.encryption.publicKey } : {}),
        randomBytes: getRandomBytes, observe, signal: options?.signal, isCurrent: options?.isCurrent,
        open: async raw => {
          const mode = raw.access?.resourceMode ?? raw.storageMode ?? accountMode;
          if (!canBorrowHistory || mode !== 'e2ee' || raw.metadata === null
            || resolvePublishedMachineDataEncryptionKeyV1({ machine: raw, openedDataEncryptionKey: null,
              expectedAccountMode: mode, viewerAccountId: custodianAccountId }).status !== 'legacy') {
            return await this.decodePublishedMachine(machineId, raw, accountMode, options?.request ? undefined : history);
          }
          await assertCurrent();
          const predecessor = await history.read();
          await assertCurrent();
          options?.signal?.throwIfAborted();
          if (!predecessor) throw new MachineContentKeyUnavailableError(machineId);
          const dataKeyCodec = createMachineContentCodec({ encryptionKey: predecessor.legacyContentKey, encryptionVariant: 'dataKey' });
          const secretboxCodec = predecessor.legacySecretboxKey && createMachineContentCodec({
            encryptionKey: predecessor.legacySecretboxKey, encryptionVariant: 'legacy',
          });
          return { encryptionMode: 'e2ee', decodeHistorical: ciphertext =>
            dataKeyCodec.decodeStored(ciphertext) ?? secretboxCodec?.decodeStored(ciphertext) ?? null };
        },
        decodeStored: (machine, ciphertext) => 'decodeHistorical' in machine
          ? machine.decodeHistorical(ciphertext) : createMachineContentCodec(machine).decodeStored(ciphertext),
        encodeStored: (encryptionKey, value) => createMachineContentCodec({ encryptionMode: 'e2ee', encryptionKey, encryptionVariant: 'dataKey' }).encodeStored(value),
        transition: async (input, signal) => {
          try {
            const response = await request('POST', `/v1/machines/${encodeURIComponent(machineId)}/content-key/transition`, input, signal);
            return MachineContentKeyTransitionResultV1Schema.parse(response.data);
          } catch (error) {
            const refusal = axios.isAxiosError(error) && error.response
              ? MachineContentKeyTransitionResultV1Schema.safeParse(error.response.data) : null;
            if (refusal?.success && refusal.data.kind === 'refused') throw new MachineContentKeyPreparationErrorV1(refusal.data.code, true);
            throw error;
          }
        },
      });
      if ('decodeHistorical' in prepared) throw new MachineContentKeyUnavailableError(machineId);
      return prepared;
    } catch (error) {
      if (error instanceof MachineContentKeyPreparationErrorV1) {
        if (error.code === 'machine_content_key_outcome_unknown') throw new MachineContentKeyOutcomeUnknownError(machineId);
        if (error.refusal) throw new MachineContentKeyTransitionRefusedError(machineId, error.code);
        if (error.code === 'machine_unavailable') throw new MachineContentKeyUnavailableError(machineId);
        if (error.code === 'encryption_material_unavailable') throw new AccountEncryptionMaterialUnavailableError();
        throw new MachineContentKeyTransitionRefusedError(machineId, error.code);
      }
      throw error;
    } finally {
      ownHistory?.dispose();
    }
  }

  async mintPeerMediationRouteGrantWithTargetEndpoint(request: unknown, options?: Readonly<{
    signal?: AbortSignal; authorizationHeaders?: Readonly<Record<string, string>>;
  }>): Promise<Readonly<{ grant: unknown; targetEndpoint?: unknown }>> {
    options?.signal?.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}/v1/machines/peer/mediation/route-grants`,
      request,
      {
        headers: { ...(options?.authorizationHeaders ?? { Authorization: `Bearer ${this.credential.token}` }), 'Content-Type': 'application/json' },
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    ).catch((error: unknown) => {
      if (axios.isAxiosError(error) && error.response
        && PeerMediationRouteGrantRefusalSchema.safeParse(error.response.data).success) {
        return error.response;
      }
      throw error;
    });
    if (response.data?.ok !== true || response.data.grant === undefined) {
      const refusal = PeerMediationRouteGrantRefusalSchema.safeParse(response.data);
      const reasonCode = refusal.success ? refusal.data.reasonCode : undefined;
      throw Object.assign(new Error(`Peer mediation route grant is unavailable${reasonCode ? `: ${reasonCode}` : ''}`), {
        code: 'peer_unavailable' as const,
        ...(reasonCode ? { reasonCode } : {}),
      });
    }
    return {
      grant: response.data.grant,
      ...(response.data.targetEndpoint !== undefined ? { targetEndpoint: response.data.targetEndpoint } : {}),
    };
  }

  async mintPeerMediationRouteGrant(request: unknown, options?: Readonly<{
    signal?: AbortSignal; authorizationHeaders?: Readonly<Record<string, string>>;
  }>): Promise<unknown> {
    const result = await this.mintPeerMediationRouteGrantWithTargetEndpoint(request, options);
    return result.grant;
  }

  async openTeamCredentialProviderBroker(
    request: ProviderBrokerActionOpenRequestV3,
    options: Readonly<{ signal?: AbortSignal; requestHeaders: Readonly<Record<string, string>> }>,
  ): Promise<ProviderBrokerActionOpenResponseV3>;
  async openTeamCredentialProviderBroker(
    request: ProviderBrokerOpenRequestV1,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerOpenResponseV1>;
  async openTeamCredentialProviderBroker(
    request: ProviderBrokerOpenRequestV1 | ProviderBrokerActionOpenRequestV3,
    options?: Readonly<{ signal?: AbortSignal; requestHeaders?: Readonly<Record<string, string>> }>,
  ): Promise<ProviderBrokerOpenResponseV1 | ProviderBrokerActionOpenResponseV3> {
    const common = { token: this.credential.token, ...(options?.signal ? { signal: options.signal } : {}) };
    return request.v === 3
      ? await openTeamCredentialProviderBroker({ ...common, request, requestHeaders: options?.requestHeaders })
      : await openTeamCredentialProviderBroker({ ...common, request });
  }

  async openAccountConnectionProviderBroker(request: ProviderBrokerAccountOpenRequestV2,
    options?: Readonly<{ signal?: AbortSignal }>): Promise<ProviderBrokerAccountOpenResponseV2> {
    options?.signal?.throwIfAborted();
    try {
      const response = await axios.post(`${resolveServerHttpBaseUrl()}${PROVIDER_BROKER_ACCOUNT_OPEN_HTTP_PATH_V2}`,
        ProviderBrokerAccountOpenRequestV2Schema.parse(request), {
          headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
          ...(options?.signal ? { signal: options.signal } : {}),
        });
      return ProviderBrokerAccountOpenResponseV2Schema.parse(response.data);
    } catch (error) {
      options?.signal?.throwIfAborted();
      return { ok: false, reasonCode: axios.isAxiosError(error) && error.response?.status === 404 ? 'update_required' : 'broker_unavailable' };
    }
  }

  async admitAccountConnectionProviderBroker(request: ProviderBrokerAccountAdmissionV2,
    options?: Readonly<{ signal?: AbortSignal }>): Promise<ProviderBrokerAccountAdmissionResponseV2> {
    options?.signal?.throwIfAborted();
    try {
      const response = await axios.post(`${resolveServerHttpBaseUrl()}${PROVIDER_BROKER_ACCOUNT_ADMIT_HTTP_PATH_V2}`,
        ProviderBrokerAccountAdmissionV2Schema.parse(request), {
          headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
          ...(options?.signal ? { signal: options.signal } : {}),
        });
      return ProviderBrokerAccountAdmissionResponseV2Schema.parse(response.data);
    } catch (error) {
      options?.signal?.throwIfAborted();
      return { ok: false, reasonCode: axios.isAxiosError(error) && error.response?.status === 404 ? 'update_required' : 'broker_unavailable' };
    }
  }

  async getTeamCredentialResource(
    resourceId: string,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<TeamCredentialResourceSummaryV1> {
    options?.signal?.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${TEAM_CREDENTIAL_ACTION_PATHS_V1['teams.credentials.get']}`,
      { resourceId },
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    );
    return TeamCredentialResourceSummaryV1Schema.parse(response.data);
  }

  async admitTeamCredentialProviderBrokerRequest(
    request: ProviderBrokerQuotaAdmissionV4,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerQuotaAdmissionResponseV4>;
  async admitTeamCredentialProviderBrokerRequest(
    request: Readonly<{ v: 3; authority: SignedProviderBrokerActionRouteGrantV3 }>,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerActionAdmissionResponseV3>;
  async admitTeamCredentialProviderBrokerRequest(
    request: ProviderBrokerRequestAdmissionV1,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerRequestAdmissionResponseV1>;
  async admitTeamCredentialProviderBrokerRequest(
    request: ProviderBrokerRequestAdmissionV1 | Readonly<{ v: 3; authority: SignedProviderBrokerActionRouteGrantV3 }> | ProviderBrokerQuotaAdmissionV4,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerRequestAdmissionResponseV1 | ProviderBrokerActionAdmissionResponseV3 | ProviderBrokerQuotaAdmissionResponseV4> {
    options?.signal?.throwIfAborted();
    const [requestSchema, responseSchema] = request.v === 4
      ? [ProviderBrokerQuotaAdmissionV4Schema, ProviderBrokerQuotaAdmissionResponseV4Schema] as const
      : request.v === 3
        ? [ProviderBrokerActionAdmissionV3Schema, ProviderBrokerActionAdmissionResponseV3Schema] as const
        : [ProviderBrokerRequestAdmissionV1Schema, ProviderBrokerRequestAdmissionResponseV1Schema] as const;
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${PROVIDER_BROKER_REQUEST_ADMISSION_HTTP_PATH_V1}`,
      requestSchema.parse(request),
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        // Home returns its typed invalid_request result with HTTP 400.
        validateStatus: status => (status >= 200 && status < 300) || status === 400,
        // The native Provider request owns this admission's lifetime. An
        // independent HTTP cutoff can abandon a Home transaction that still
        // commits usage, and must not pre-empt the containing request.
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    );
    return responseSchema.parse(response.data);
  }

  async authorizeTeamCredentialProviderModelCatalog(
    request: ProviderBrokerModelCatalogAuthorizationV1 | TeamCredentialExternalProviderModelCatalogAuthorizationV1,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<ProviderBrokerModelCatalogAuthorizationResponseV1> {
    options?.signal?.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${PROVIDER_BROKER_MODEL_CATALOG_AUTHORIZE_HTTP_PATH_V1}`,
      ('authority' in request
        ? ProviderBrokerModelCatalogAuthorizationV1Schema
        : TeamCredentialExternalProviderModelCatalogAuthorizationV1Schema).parse(request),
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    );
    return ProviderBrokerModelCatalogAuthorizationResponseV1Schema.parse(response.data);
  }

  async admitTeamCredentialExternalProviderRequest(
    request: TeamCredentialExternalProviderAdmissionV1,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<TeamCredentialExternalProviderAdmissionResponseV1> {
    options?.signal?.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${TEAM_CREDENTIAL_EXTERNAL_PROVIDER_ADMISSION_HTTP_PATH_V1}`,
      TeamCredentialExternalProviderAdmissionV1Schema.parse(request),
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    );
    return TeamCredentialExternalProviderAdmissionResponseV1Schema.parse(response.data);
  }

  async recordTeamCredentialExternalProviderTerminalUsage(
    request: TeamCredentialExternalProviderTerminalUsageV1,
  ): Promise<TeamCredentialExternalProviderTerminalUsageResponseV1> {
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${TEAM_CREDENTIAL_EXTERNAL_PROVIDER_TERMINAL_USAGE_HTTP_PATH_V1}`,
      TeamCredentialExternalProviderTerminalUsageV1Schema.parse(request),
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        timeout: 10_000,
      },
    );
    return TeamCredentialExternalProviderTerminalUsageResponseV1Schema.parse(response.data);
  }

  async admitTeamCredentialResourceTestRequest(
    request: TeamCredentialResourceTestAdmissionV1,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<TeamCredentialResourceTestAdmissionResponseV1> {
    options?.signal?.throwIfAborted();
    const response = await axios.post(
      `${resolveServerHttpBaseUrl()}${TEAM_CREDENTIAL_RESOURCE_TEST_ADMISSION_HTTP_PATH_V1}`,
      TeamCredentialResourceTestAdmissionV1Schema.parse(request),
      {
        headers: { Authorization: `Bearer ${this.credential.token}`, 'Content-Type': 'application/json' },
        ...(options?.signal ? { signal: options.signal } : {}),
      },
    );
    return TeamCredentialResourceTestAdmissionResponseV1Schema.parse(response.data);
  }

  async getOrCreateMachine(opts: {
    machineId: string,
    metadata: MachineMetadata,
    daemonState?: DaemonState,
    timeoutMs?: number,
    registrationIdentity?: MachineRegistrationIdentity,
    managedEnrollment?: MachineEnrollmentCorrelationV1,
    rePairInstallation?: MachineInstallationIdentityV1,
    publishInstallationKeySelfBinding?: true,
  }): Promise<Machine> {
    // Registration reads this Machine's own row before and after the write; a row still sealed to a replaced key
    // borrows the recovery history once for both.
    const history = createRecoverySelectedResealHistoryReader(() => readCliAccountPredecessorHistory({ credentials: this.credential }));
    try { return await this.registerMachine(opts, history); }
    finally { history.dispose(); }
  }

  private async registerMachine(opts: Parameters<ApiClient['getOrCreateMachine']>[0], history: ResourceDataKeyHistory): Promise<Machine> {
    const timeoutMs = typeof opts.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? Math.floor(opts.timeoutMs)
      : 60_000;
    const restrictedScope = readRestrictedMachineCredentialScope(this.credential.token);
    if (restrictedScope !== undefined) {
      if (opts.managedEnrollment || opts.rePairInstallation) throw new MachineContentKeyUnavailableError(opts.machineId);
      return this.getRestrictedMachine(opts.machineId, restrictedScope, AbortSignal.timeout(timeoutMs));
    }
    const managedEnrollment = opts.managedEnrollment
      ? MachineEnrollmentCorrelationV1Schema.parse(opts.managedEnrollment) : undefined;
    const devcontainerChild = managedEnrollment && !isDeploymentAppEnrollmentCorrelationV1(managedEnrollment) ? deriveManagedDevcontainerChildProjectionV1({
      managedMachineId: managedEnrollment.managedId, controllerMachineId: managedEnrollment.controller?.machineId,
      enrolledMachineId: opts.machineId, resource: ManagedEnrollmentFullCorrelationV1Schema.safeParse(managedEnrollment).data?.resource,
    }) : undefined;
    // The managed claim only routes the CLI to the enrollment reads. Home
    // verifies and binds it when registration commits.
    const managedBootstrap = managedEnrollment !== undefined
      && Boolean(decodeJwtPayload(this.credential.token)?.managedEnrollment);
    const accountMode = managedBootstrap
      ? (await fetchAccountEncryptionCurrentness({
          token: this.credential.token,
          credentials: this.credential,
          allowCredentialRecovery: false,
        })).mode
      : await this.getAccountEncryptionMode({ throwOnTransportError: true });
    if (accountMode === 'unknown') throw new MachineContentKeyUnavailableError(opts.machineId);
    const machineStorageMode = accountMode === 'plain' ? 'plain' : 'e2ee';
    const registrationServerId = configuration.activeServerId;
    const registrationServerDir = configuration.activeServerDir;
    const registrationServerUrl = resolveServerHttpBaseUrl();
    const registrationCredentials = this.credential;
    let incumbentRow = managedBootstrap ? null : await this.readPublishedMachineRow(opts.machineId);
    if (incumbentRow && accountMode === 'plain'
      && !isPlainMachineDataKeyMarker(incumbentRow.dataEncryptionKey)) {
      if (!this.credential.encryption) throw new MachineContentKeyUnavailableError(opts.machineId);
      const recovered = await this.prepareMachineContentKey(opts.machineId);
      if (recovered.encryptionMode !== 'plain') throw new MachineContentKeyUnavailableError(opts.machineId);
      incumbentRow = await this.readPublishedMachineRow(opts.machineId);
    }
    const incumbent = incumbentRow ? await ApiClient.decodePublishedMachineForAuthority(
      opts.machineId, incumbentRow, accountMode, registrationCredentials, undefined, undefined, history,
    ) : null;
    if (incumbent?.access && incumbent.access.custodian.accountId !== readAccountIdFromToken(this.credential.token)) {
      throw new MachineContentKeyUnavailableError(opts.machineId);
    }
    const recipientCurrentness = machineStorageMode === 'e2ee' && (!incumbentRow || opts.rePairInstallation)
      ? await fetchAccountSealEncryptionCurrentness({ token: registrationCredentials.token, serverBaseUrl: registrationServerUrl, timeoutMs })
      : null;
    const needsCurrentRePairPin = incumbentRow && opts.rePairInstallation && (recipientCurrentness?.signedXWingRecipient?.binding.v === 2
      || recipientCurrentness?.rotatedContentKeyFingerprint !== undefined);
    const homeId = recipientCurrentness?.signedXWingRecipient && (!incumbentRow || needsCurrentRePairPin)
      ? await this.readRegistrationHomeId(registrationServerId, registrationServerUrl, registrationCredentials.token)
      : undefined;
    const encryptionContext = !incumbentRow && recipientCurrentness
      ? await resolveMachineEncryptionContext(registrationCredentials, { currentness: recipientCurrentness, homeId })
      : null;
    const repairedRecipient = needsCurrentRePairPin && recipientCurrentness
      ? await requireOwnAccountSelfBirthRoot({ credentials: registrationCredentials, currentness: recipientCurrentness, homeId })
      : null;
    const pin = repairedRecipient ? computeContentPublicKeyFingerprint(repairedRecipient.recipient.publicKey)
      : incumbentRow ? incumbentRow.contentPublicKeyFingerprint ?? undefined : encryptionContext?.recipientFingerprint;
    const incumbentClassical = incumbentRow && registrationCredentials.encryption?.type === 'dataKey'
      && computeContentPublicKeyFingerprint(registrationCredentials.encryption.publicKey) === pin
      ? registrationCredentials.encryption.publicKey : undefined;
    const classicalPublicKey = encryptionContext?.classicalPublicKey ?? incumbentClassical;
    const encodeMachineContent = (value: unknown): string => {
      if (machineStorageMode === 'plain') {
        return encodePlainMachineStoredContent(value);
      }
      if (!encryptionContext) {
        throw new Error('Machine encryption context is unavailable for encrypted storage');
      }
      return encodeBase64(encrypt(
        encryptionContext.encryptionKey,
        encryptionContext.encryptionVariant,
        value,
      ));
    };
    const registrationIdentity = opts.registrationIdentity && !opts.rePairInstallation
      ? MachineRegistrationIdentitySchema.parse(opts.registrationIdentity)
      : await this.resolveMachineRegistrationIdentity(opts.machineId, pin, opts.rePairInstallation);
    const initialMetadata = devcontainerChild ? { ...(incumbent?.metadata ?? opts.metadata), devcontainerChild } : opts.metadata;
    const metadata = parseMachinePublishedMetadataV1({
      ...initialMetadata,
      ...(registrationIdentity ? { installationPublicKey: registrationIdentity.installationPublicKey } : {}),
    });
    const machinesUrl = `${resolveServerHttpBaseUrl()}/v1/machines`;
    const installationKeySelfBindingV1 = opts.publishInstallationKeySelfBinding
      && machineStorageMode === 'e2ee' && registrationIdentity && !opts.registrationIdentity && !opts.rePairInstallation
      ? await this.prepareOwnMachineInstallationKeySelfBinding({
        machineId: opts.machineId, registrationIdentity, incumbent: incumbentRow?.installationKeySelfBindingV1,
        serverId: registrationServerId, serverUrl: registrationServerUrl,
      }) : undefined;

    // Registration material is prepared against the earlier Account mode. Recheck
    // current Home authority before transmitting it, even with live socket custody.
    if (!managedBootstrap) {
      let registrationMode: ConnectedServiceAccountEncryptionMode;
      try {
        registrationMode = await this.getAccountEncryptionMode({ usage: 'fresh-authority', throwOnTransportError: true });
      } catch (error) {
        if (isAccountModeDowngradeUnverifiedError(error)) throw new MachineContentKeyUnavailableError(opts.machineId);
        throw error;
      }
      if (registrationMode !== accountMode) throw new MachineContentKeyUnavailableError(opts.machineId);
    }
    if ((recipientCurrentness || opts.publishInstallationKeySelfBinding)
      && (configuration.activeServerId !== registrationServerId || resolveServerHttpBaseUrl() !== registrationServerUrl)) {
      throw new MachineContentKeyUnavailableError(opts.machineId);
    }

    const ownAccountId = readAccountIdFromToken(registrationCredentials.token);
    if (encryptionContext && ownAccountId) await recordInstalledMachineKey({ activeServerDir: registrationServerDir,
      accountId: ownAccountId, machineId: opts.machineId, key: encryptionContext.encryptionKey });

    // Create machine
    try {
      const response = await axios.post(
        machinesUrl,
        {
          id: opts.machineId,
          ...(managedEnrollment ? { managedEnrollment } : {}),
          ...(opts.rePairInstallation ? { rePairSignIn: true } : {}),
          metadata: incumbentRow
            ? incumbentRow.metadata ?? createMachineContentCodec(incumbent!).encodeStored(metadata)
            : encodeMachineContent(metadata),
          daemonState: incumbentRow ? incumbentRow.daemonState ?? undefined : opts.daemonState
            ? encodeMachineContent(parseMachinePublishedDaemonStateV1(opts.daemonState))
            : undefined,
          dataEncryptionKey: incumbentRow ? incumbentRow.dataEncryptionKey ?? null : machineStorageMode === 'plain'
            ? MACHINE_PLAIN_DATA_KEY_MARKER
            : encryptionContext?.dataEncryptionKey
              ? encodeBase64(encryptionContext.dataEncryptionKey)
              : undefined,
          ...(classicalPublicKey ? { contentPublicKey: encodeBase64(classicalPublicKey) } : null),
          ...(registrationIdentity
            ? {
                installationId: registrationIdentity.installationId,
                installationPublicKey: registrationIdentity.installationPublicKey,
                installationXWingPublicKey: registrationIdentity.installationXWingPublicKey,
                installationXWingKeySignature: registrationIdentity.installationXWingKeySignature,
                installationProof: registrationIdentity.installationProof,
                replacesMachineId: registrationIdentity.replacesMachineId,
                replacementReason: registrationIdentity.replacementReason,
                contentPublicKeyFingerprint: registrationIdentity.contentPublicKeyFingerprint,
                installationBinding: registrationIdentity.installationBinding,
                ...(installationKeySelfBindingV1 ? { installationKeySelfBindingV1 } : {}),
              }
            : null),
        },
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json'
          },
          timeout: timeoutMs
        }
      );


      if (opts.rePairInstallation && response.data.machineSignInRePair !== true) {
        throw new MachineSignInRePairUnavailableError('The Home did not confirm re-pairing this Machine.');
      }
      const raw = response.data.machine;
      const replacementMachineId = readReplacementMachineId(raw);
      if (replacementMachineId) {
        throw new MachineReplacedError(opts.machineId, replacementMachineId);
      }
      if (response.data.installationBindingStatus === MACHINE_INSTALLATION_BINDING_STALE && registrationIdentity?.installationBinding) {
        await forgetStalePairedInstallationBinding(registrationIdentity.installationBinding);
        logger.warnLocalFile('[API] Re-pair from a recovery-key device to restore the Machine installation binding', {
          code: MACHINE_INSTALLATION_BINDING_STALE,
          phase: 'machine_registration',
        });
      }
      logger.debug(`[API] Machine ${opts.machineId} registered/updated with server`);
      const replacement = MachineRegistrationReplacementResultSchema.safeParse(response.data.machineReplacement);
      if (replacement.success && replacement.data.status === 'skipped') {
        logger.warnLocalFile('[API] Machine replacement skipped', {
          code: 'machine_replacement_skipped', phase: 'machine_registration', reason: replacement.data.reason,
        });
      }
      const shouldConsumeReplacementCandidate = registrationIdentity?.replacementCandidateAccountId
        && registrationIdentity.replacesMachineId
        && (
          didServerAcknowledgeMachineReplacement(response.data, registrationIdentity.replacesMachineId)
          || await this.didServerAlreadyApplyMachineReplacement({
            replacesMachineId: registrationIdentity.replacesMachineId,
            replacementMachineId: opts.machineId,
            timeoutMs,
          })
        );

      if (shouldConsumeReplacementCandidate) {
        await consumeMachineReplacementCandidateAfterRegistration({
          accountId: registrationIdentity.replacementCandidateAccountId,
          didRegister: true,
          replacesMachineId: registrationIdentity.replacesMachineId,
        });
      }

      // Registration may return an incumbent/winning row, never the proposed context.
      const registered = await ApiClient.decodePublishedMachineForAuthority(opts.machineId, MachinePublishedRowV1Schema.parse(raw),
        accountMode, registrationCredentials, undefined, undefined, history);
      // At its start the daemon moves a Machine key only the recovery history opens to the current recipient.
      // Registration already succeeded; a failed move leaves the key on the history and is reported beside it.
      if (registered.encryptionMode !== 'e2ee' || !registered.historical
        || !ownAccountId || !opts.publishInstallationKeySelfBinding) return registered;
      const moveKeyToCurrentRecipient = async (): Promise<Machine> => {
        if (!await this.confirmOwnAccountKey(opts.machineId, registrationServerId, registrationServerUrl, registrationCredentials)) {
          throw new AccountEncryptionMaterialUnavailableError();
        }
        return await this.prepareMachineContentKey(opts.machineId, { history, onKeyProposed: key => proposeInstalledMachineKey({
          activeServerDir: registrationServerDir, accountId: ownAccountId, machineId: opts.machineId, key }) });
      };
      return await moveKeyToCurrentRecipient().catch((error: unknown) => {
        logger.warnLocalFile('[API] Machine content key still needs the recovery history', {
          code: error instanceof Error && 'code' in error ? String(error.code) : 'unknown' });
        return registered;
      });
    } catch (error) {
      if (axios.isAxiosError<Record<string, unknown>>(error) && error.response) {
        const { data: body, status } = error.response;
        const recipientRefusal = status === 409 ? AccountRecipientKeyUnavailableResponseSchema.safeParse(body) : undefined;
        if ((body?.error === 'invalid-params' && body.reason === MACHINE_REGISTRATION_SIGN_IN_REQUIRED)
          || (recipientRefusal?.success && recipientRefusal.data.reason === 'encryption_inconsistent')) {
          throw new MachineSignInRePairRequiredError();
        }
        if (status === 409 && body?.error === 'invalid-params' && body.reason === MACHINE_REGISTRATION_SIGN_IN_CONFLICT) {
          throw new MachineSignInRePairRequiredError(body.reason);
        }
        if (status === 409 && body?.error === 'invalid-params' && body.reason === MACHINE_SIGN_IN_RE_PAIR_UNAVAILABLE) {
          throw new MachineSignInRePairUnavailableError('The Home could not re-pair this sign-in to the existing Machine.');
        }
      }
      if (
        axios.isAxiosError(error)
        && error.response?.status === 409
        && (error.response.data as any)?.error === 'machine_id_conflict'
      ) {
        throw new MachineIdConflictError(opts.machineId);
      }

      if (
        axios.isAxiosError(error)
        && error.response?.status === 410
        && (error.response.data as any)?.error === 'machine_revoked'
      ) {
        throw new MachineRevokedError(opts.machineId);
      }

      if (axios.isAxiosError(error) && error.response?.status === 410) {
        const body = error.response.data as any;
        if (body?.error === 'machine_replaced' || body?.error === 'machine-replaced') {
          const replacementMachineId = readReplacementMachineId(body);
          if (replacementMachineId) {
            throw new MachineReplacedError(opts.machineId, replacementMachineId);
          }
        }
      }

      if (axios.isAxiosError(error) && error.response?.status === 400) {
        const body = error.response.data as any;
        const reason = typeof body?.reason === 'string' ? body.reason : '';
        if (body?.error === 'invalid-params'
          && (reason === 'content_public_key_mismatch' || reason === 'content_public_key_fingerprint_mismatch')) {
          // Do not retry: this indicates a credentials/key mismatch, not a transient network failure.
          throw new MachineContentPublicKeyMismatchError(opts.machineId, reason);
        }
        // An older Home refuses what this version registers with one of several codes, so its own declaration decides.
        if (isOlderHome(await observeServerFeaturesSnapshot({ serverUrl: resolveServerHttpBaseUrl(), timeoutMs }))) {
          throw createHttpStatusError(400, OLDER_HOME_MESSAGE, OLDER_HOME_CODE);
        }
      }

      if (shouldTreatGetOrCreateMachineErrorAsOffline(error, { url: machinesUrl })) {
        // Fail closed: callers must not treat a registration failure as a usable machine identity.
        throw error;
      }

      // For other errors, rethrow
      throw error;
    }
  }

  private async didServerAlreadyApplyMachineReplacement(params: Readonly<{
    replacesMachineId: string;
    replacementMachineId: string;
    timeoutMs: number;
  }>): Promise<boolean> {
    try {
      const response = await axios.get(
        `${resolveServerHttpBaseUrl()}/v1/machines/${encodeURIComponent(params.replacesMachineId)}`,
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
          },
          timeout: params.timeoutMs,
        },
      );
      return doesMachineRowPointAtReplacement(response.data, params.replacementMachineId);
    } catch {
      return false;
    }
  }

  /** The Home's identity. A profile saved for a Home that tells no address of its own names none, so the Home itself is asked then. */
  private async readRegistrationHomeId(serverId: string, serverUrl: string, token: string): Promise<string | null> {
    return readVerifiedServerHttpRuntimeHomeIdentityId(serverId, serverUrl)
      ?? (serverUrl === normalizeServerHttpBaseUrl(configuration.apiServerUrl) ? await resolveServerProfileHomeIdentityId(serverId) : null)
      ?? await readAuthenticatedHomeServerIdentityId({ serverUrl, token });
  }

  private async prepareOwnMachineInstallationKeySelfBinding(input: Readonly<{
    machineId: string;
    registrationIdentity: MachineRegistrationIdentity;
    incumbent?: string;
    serverId: string;
    serverUrl: string;
  }>): Promise<string | undefined> {
    const installationXWingPublicKey = input.registrationIdentity.installationXWingPublicKey;
    if (!installationXWingPublicKey) return undefined;
    const matchesServer = () => input.serverId === configuration.activeServerId
      && input.serverUrl === resolveServerHttpBaseUrl();
    if (!matchesServer()) return undefined;
    const credential = this.credential;
    if (readAccountE2eeCustody(credential) !== 'active' || credential.requesterSessionCredentialScope) return undefined;
    const warnUnpublished = (missing: string, code: string) => logger.warnLocalFile(
      `[API] Machine installation key binding could not be published: ${missing} unavailable`, { code, phase: 'machine_registration' });
    const contentRoot = resolveCliAccountScopedCryptoMaterial(credential, 'exclude')?.contentRoot;
    const accountId = readAccountIdFromToken(credential.token);
    if (!accountId || !contentRoot) warnUnpublished('Account key', 'machine_installation_key_binding_account_key_unavailable');
    if (!accountId || !contentRoot || !matchesServer()) return undefined;
    const homeId = await this.readRegistrationHomeId(input.serverId, input.serverUrl, credential.token);
    if (!homeId) warnUnpublished('Home identity', 'machine_installation_key_binding_home_identity_unavailable');
    if (!homeId || !matchesServer()) return undefined;
    const target = {
      homeId, accountId, machineId: input.machineId, installationId: input.registrationIdentity.installationId,
      installationPublicKey: decodeBase64(input.registrationIdentity.installationPublicKey, 'base64url'),
      installationXWingPublicKey: decodeBase64(installationXWingPublicKey, 'base64url'),
    };
    if (verifyMachineInstallationKeySelfBindingV1({ binding: input.incumbent, expected: target, contentRoot })) return undefined;
    return sealMachineInstallationKeySelfBindingV1({ target, contentRoot, randomBytes: getRandomBytes });
  }

  private async resolveMachineRegistrationIdentity(
    machineId: string,
    contentPublicKeyFingerprint: string | undefined,
    rePairInstallation?: MachineInstallationIdentityV1,
  ): Promise<MachineRegistrationIdentity | undefined> {
    if (!rePairInstallation && !configuration.installationIdentityFile) return undefined;
    const identity = await resolveMachineRegistrationIdentity({
      machineId,
      token: this.credential.token,
      rePairInstallation,
      contentPublicKeyFingerprint,
    });
    return {
      installationId: identity.installationId,
      installationPublicKey: identity.installationPublicKey,
      installationXWingPublicKey: identity.installationXWingPublicKey,
      installationXWingKeySignature: identity.installationXWingKeySignature,
      installationProof: identity.installationProof,
      ...(identity.replacesMachineId ? { replacesMachineId: identity.replacesMachineId } : null),
      ...(identity.replacementReason ? { replacementReason: identity.replacementReason } : null),
      ...(identity.contentPublicKeyFingerprint ? { contentPublicKeyFingerprint: identity.contentPublicKeyFingerprint } : null),
      ...(identity.replacementCandidateAccountId ? { replacementCandidateAccountId: identity.replacementCandidateAccountId } : null),
      ...(identity.installationBinding ? { installationBinding: identity.installationBinding } : null),
    };
  }

  async sessionSyncClient(
    session: Session,
    sessionOptions: Pick<
      ApiSessionClientOptions,
      | 'workingDirectory'
      | 'initialRegisteredSessionStateFieldMutations'
      | 'durableMutationDeliveryInitiallyActive'
      | 'transformSessionInputBeforeCommit'
      | 'afterComposerAttachmentMessageAccepted'
      | 'pendingMessageComposerAdmissionControls'
      | 'machineAdmissionTransport'
      | 'actionsSettingsProvider'
    > & Partial<Pick<ApiSessionClientOptions, 'metadataAuthority'>> = {},
  ): Promise<ApiSessionClient> {
    const serverId = configuration.activeServerId;
    const serverHttpBaseUrl = resolveServerHttpBaseUrl();
    const capturedHomeIdentity = resolveServerProfileHomeIdentityId(serverId);
    const restrictedRuntime = readRestrictedSessionRuntime(session);
    const { token, runtimePrincipalAccountId } = readRestrictedSessionLaunchPrincipal(session, this.credential.token);
    if (restrictedRuntime) {
      const verifiedHomeIdentityId = readVerifiedServerHttpRuntimeHomeIdentityId(serverId, serverHttpBaseUrl);
      // A released URL-only runner can still use the exact route on which its birth was authorized.
      const matchesHome = verifiedHomeIdentityId === undefined
        ? normalizeServerHttpBaseUrl(restrictedRuntime.serverUrl) === serverHttpBaseUrl
        : restrictedRuntime.serverIdentityId === verifiedHomeIdentityId;
      if (!matchesHome || restrictedRuntime.serverId !== serverId
        || restrictedRuntime.machineId !== this.localMachineId || restrictedRuntime.sessionId !== session.id) {
        throw restrictedSessionTransportScopeMismatch();
      }
      addRestrictedSessionRuntimeCallProof({ sessionId: session.id, serverUrl: serverHttpBaseUrl, token, proof: restrictedRuntime.proof });
    }
    // A guest's process may not open the owner's sign-in file; the daemon tells it the computer's current sign-in.
    const resolveMachineSignIn = bindToHostedSessionScope(async () => {
      const { readCurrentMachineSignInForRunner } = await import('@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient');
      const current = await readCurrentMachineSignInForRunner(session.id).catch(() => null);
      return current && sameAccountSignIn(token, current) ? current : token;
    });
    const readServerUrl = () => serverHttpBaseUrl;
    const transport: SessionClientTransport = restrictedRuntime ? {
      serverId,
      serverUrl: serverHttpBaseUrl,
      createSessionSocketTransport: ({ sessionId, machineId }) => {
        if (sessionId !== restrictedRuntime.sessionId || machineId !== restrictedRuntime.machineId) {
          throw restrictedSessionTransportScopeMismatch();
        }
        return createSessionSocketTransport({ token, serverUrl: serverHttpBaseUrl, sessionId, machineId,
          resolveToken: async () => await sessionSignInToken(token, readServerUrl),
          restrictedSessionExecution: restrictedRuntime.proof });
      },
      // It offers no Account token: the computer's sign-in only names this Session's Home requests.
      resolveToken: async () => null,
      holdSignIn: () => holdSessionSignIn({ token, readServerUrl, resolveToken: resolveMachineSignIn }),
      sessionDetailProof: restrictedRuntime.detailProof,
    } : createAccountSessionClientTransport(token);
    const requesterScope = this.credential.requesterSessionCredentialScope;
    const requester = requesterScope?.requesterSession;
    const authenticatedAccountId = requester?.sessionId === session.id && requesterScope?.serverId === serverId
      && requesterScope.serverHttpBaseUrl === serverHttpBaseUrl
      && readAccountIdFromToken(this.credential.token) === requester.attribution.accountId
      ? requester.attribution.accountId
      : undefined;
    // A scoped start names its person itself; otherwise the sign-in this computer keeps for the Session does, beside its owner.
    const custodianAccountId = requester?.machineAdmission?.custodianAccountId;
    const startAttachmentRequester = restrictedRuntime
      ? await readStartAttachmentRequester(session.id, restrictedRuntime.serverIdentityId, restrictedRuntime)
      : authenticatedAccountId !== undefined && requester?.homeServerIdentityId && custodianAccountId && custodianAccountId !== authenticatedAccountId
        ? await readStartAttachmentRequester(session.id, requester.homeServerIdentityId, requester.attribution) : undefined;
    const { readHostedSessionScope } = await import('@/agent/runtime/lifecycle/hostedSessionScopeStore');
    const protectedLaunch = readHostedSessionScope()?.protectedRequesterLaunch;
    const projection = protectedLaunch?.projection;
    const admittedLaunch = projection?.sessionId === session.id && projection.serverId === serverId
      && projection.accountId === authenticatedAccountId && projection.homeServerIdentityId === requester?.homeServerIdentityId
      ? projection : undefined;
    const rootlessRequester = authenticatedAccountId !== undefined && this.credential.encryption?.type === 'dataKey'
      && this.credential.encryption.contentRoot === undefined;
    const { ApiSessionClient } = await import('./session/sessionClient');
    const readDiscussionAutonomousCheckIn = createDiscussionAutonomousCheckInReader({
      credentials: this.credential,
      serverId,
      serverHttpBaseUrl,
      capturedHomeIdentity,
      // Ordinary runners own their connection snapshot; daemon clients may inject theirs.
      resolveServerFeaturesSnapshot: () => client.getServerFeaturesSnapshot(),
    });
    const client: ApiSessionClient = new ApiSessionClient(token, session, {
      transport,
      authenticatedAccountId,
      ...(startAttachmentRequester ? { startAttachmentRequester } : {}),
      ...(admittedLaunch || rootlessRequester ? { protectedLaunchPlacement: admittedLaunch?.launchPlacement ?? null } : {}),
      ...(admittedLaunch ? {
        readProtectedSessionSettings: async (minimumVersion: number | null, signal: AbortSignal) =>
          await protectedLaunch?.readLiveSettings?.(minimumVersion, signal) ?? null,
        initialProtectedSessionSettings: protectedLaunch?.initialLiveSettings,
        observeProtectedSessionSettings: protectedLaunch?.observeLiveSettings,
      } : {}),
      workingDirectory: sessionOptions.workingDirectory,
      metadataAuthority: restrictedRuntime ? { kind: 'shared_editor' } : sessionOptions.metadataAuthority
        ?? { kind: 'owner', credentials: this.credential, readCurrentCredentials: readStoredCredentials },
      ...(sessionOptions.actionsSettingsProvider ? { actionsSettingsProvider: sessionOptions.actionsSettingsProvider } : {}),
      ...(runtimePrincipalAccountId ? { runtimePrincipalAccountId } : {}),
      // With Full access the process also holds the sign-in of the person its signed start runs for.
      ...(restrictedRuntime && authenticatedAccountId && authenticatedAccountId === runtimePrincipalAccountId
        ? { runtimePrincipalCredentials: this.credential } : {}),
      getBrowserDaemonControlRoutes: this.getBrowserDaemonControlRoutes,
      getBrowserDaemonContextRoutes: this.getBrowserDaemonContextRoutes,
      getBrowserDaemonAutomationRoutes: this.getBrowserDaemonAutomationRoutes,
      getBrowserUiAutomation: () => this.getBrowserUiAutomation?.() ?? null,
      getBrowserDiagnosticsActionRoutes: this.getBrowserDiagnosticsActionRoutes,
      getBrowserRecordingRoutes: this.getBrowserRecordingRoutes,
      attachBrowserRecordingToComposer: this.attachBrowserRecordingToComposer,
      getLocalServicesRuntimeActionRoutes: this.getLocalServicesRuntimeActionRoutes,
      getSimulatorPreviewRoutes: this.getSimulatorPreviewRoutes,
      getPeerMediationObservabilityRuntimeActionContext: this.getPeerMediationObservabilityRuntimeActionContext,
      getServerFeaturesSnapshot: this.getCachedServerFeaturesSnapshot,
      createCapabilitiesApiClient: async (credentials) => await ApiClient.create(credentials),
      transformSessionInputBeforeCommit:
        sessionOptions.transformSessionInputBeforeCommit
        ?? transformSessionInputThroughPluginHooks,
      afterComposerAttachmentMessageAccepted:
        sessionOptions.afterComposerAttachmentMessageAccepted,
      pendingMessageComposerAdmissionControls:
        sessionOptions.pendingMessageComposerAdmissionControls,
      machineAdmissionTransport:
        sessionOptions.machineAdmissionTransport,
      localMachineId: this.localMachineId,
      onSessionFollowInvalidated: publishSessionFollowWakeInvalidation,
      readDiscussionAutonomousCheckIn,
      initialRegisteredSessionStateFieldMutations: sessionOptions.initialRegisteredSessionStateFieldMutations,
      durableMutationDeliveryInitiallyActive: sessionOptions.durableMutationDeliveryInitiallyActive,
    });
    return client;
  }

  async machineSyncClient(
    machine: Machine,
    ownershipMetadata?: Readonly<{
      runtimeId?: string;
      cliVersion?: string;
      publicReleaseChannel?: string;
      startupSource?: string;
      serviceManaged?: boolean;
      serviceLabel?: string;
    }>,
    lifecycleDependencies?: ApiMachineClientLifecycleDependencies,
  ): Promise<ApiMachineClient> {
    const serverId = configuration.activeServerId;
    // Only the daemon creates Machine clients; session runners must not load this tree.
    const { ApiMachineClient } = await import('./apiMachine');
    const { prepareProjectOpenReceiptPersistence } = await import('@/daemon/actionOperations/projectOpenReceiptPersistence');
    const accountId = readAccountIdFromToken(this.credential.token);
    const activeServerDir = configuration.activeServerDir;
    const projectOpenReceiptPersistence = accountId ? await prepareProjectOpenReceiptPersistence({
      directory: join(configuration.activeServerDir, 'action-operations'), keyPath: configuration.deviceLocalSecretKeyFile,
      accountId, machineId: machine.id,
    }).catch(() => {
      logger.warn('Action operation receipt storage is unavailable; new Open and recovery operations will be refused before execution');
      return null;
    }) : null;
    const loadMachine = lifecycleDependencies?.loadMachine
      ?? ((options?: Readonly<{ signal?: AbortSignal }>) => this.getOwnMachine(machine.id, options, serverId));
    // The Home makes a hosted computer's key and can know it, so that computer has no key of its own to compare.
    // The Account accepted this when it armed the enrollment (`delegate.kind: 'home'`).
    const restrictedScope = readRestrictedMachineCredentialScope(this.credential.token);
    const homeMadeKey = Boolean(restrictedScope && (await readConfirmedRestrictedMachineInstallation({
      scope: restrictedScope, token: this.credential.token, serverId }))?.hostedDelegation?.delegate.kind === 'home');
    const keyAdmission = accountId && !homeMadeKey
      ? createInstalledMachineKeyAdmission({ activeServerDir, accountId, machineId: machine.id,
        isOwnAccountKey: row => {
          const material = resolveCliAccountScopedCryptoMaterial(this.credential, 'exclude');
          return material !== null && isLocalAccountKeyUsedAsMachineKeyV1(material, row.encryptionKey);
        },
        replaceKey: onKeyProposed => this.replaceInstalledMachineKey(machine.id, serverId, onKeyProposed) }) : null;
    let keyRefusal: MachineKeyUnconfirmedError | undefined;
    const admittedMachine = keyAdmission ? await keyAdmission.admit(machine).catch((error: unknown) => {
      logger.warnLocalFile('[API] The Machine key is not confirmed; remote calls stay closed until it is', {
        code: error instanceof Error && 'code' in error ? String(error.code) : 'unknown', machineId: machine.id });
      keyRefusal = error instanceof MachineKeyUnconfirmedError ? error : new MachineKeyUnconfirmedError({ cause: error });
      return null;
    }) : machine;
    const machineClient = new ApiMachineClient(
      this.credential.token,
      admittedMachine ?? machine,
      ownershipMetadata,
      {
        ...lifecycleDependencies,
        ...(keyRefusal ? { machineKeyUnconfirmed: keyRefusal } : {}),
        projectOpenReceiptPersistence,
        installedCredentials: this.credential,
        getServerFeaturesSnapshot: lifecycleDependencies?.getServerFeaturesSnapshot
          ?? (this.getCachedServerFeaturesSnapshot ? () => this.getCachedServerFeaturesSnapshot?.() : undefined),
        resolveCurrentServerIdentityId: lifecycleDependencies?.resolveCurrentServerIdentityId ?? (() => {
          return readServerIdentityIdFromFeaturesSnapshot(this.getCachedServerFeaturesSnapshot?.()) ?? null;
        }),
        loadMachine: keyAdmission ? keyAdmission.admitLoaded(loadMachine) : loadMachine,
        readWorkspaceSyncParentMachine: async (credentials, machineId, options) =>
          (await this.forCredentials(credentials)).getMachine(machineId, options),
        createCapabilitiesApiClient:
          lifecycleDependencies?.createCapabilitiesApiClient
          ?? (async (credentials) => await ApiClient.create(credentials)),
      },
    );
    this.ownMachineClient = machineClient;
    return machineClient;
  }

  /**
   * The Home accepts a new Machine key only after this computer confirmed the current Account key under this sign-in,
   * so that goes first.
   */
  private async confirmOwnAccountKey(machineId: string, serverId: string, serverHttpBaseUrl: string,
    credentials: StoredCredentials): Promise<boolean> {
    const [{ readCurrentMachineInstallation }, { upgradeOwnMachineContentRoot }] = await Promise.all([
      import('@/daemon/identity/currentMachineInstallation'),
      import('@/daemon/identity/upgradeMachineContentRoot'),
    ]);
    const installation = await readCurrentMachineInstallation();
    const homeId = await this.readRegistrationHomeId(serverId, serverHttpBaseUrl, credentials.token);
    if (installation?.machineId !== machineId || !homeId) return false;
    return await upgradeOwnMachineContentRoot({
      installation, homeId, serverId, serverHttpBaseUrl, credentials, signal: new AbortController().signal,
    });
  }

  private async replaceInstalledMachineKey(machineId: string, serverId: string, onKeyProposed: (key: Uint8Array) => Promise<void>): Promise<Machine> {
    const serverBaseUrl = resolveServerHttpBaseUrl();
    const isCurrent = () => configuration.activeServerId === serverId && resolveServerHttpBaseUrl() === serverBaseUrl;
    const credential = this.credential;
    if (!resolveCliAccountScopedCryptoMaterial(credential, 'exclude')?.contentRoot) throw new PairingContentRelinkRequiredError();
    try {
      await this.confirmOwnAccountKey(machineId, serverId, serverBaseUrl, credential);
      return await (await this.forCredentials(credential)).prepareMachineContentKey(machineId, { replaceKey: true, isCurrent, onKeyProposed });
    } catch (error) {
      if (!(error instanceof AccountEncryptionMaterialUnavailableError) || !isCurrent()) throw error;
      const currentness = await fetchAccountSealEncryptionCurrentness({ token: credential.token, serverBaseUrl }).catch(() => null);
      if (currentness?.recipientEnvelopeReadiness?.status === 'unavailable'
        && currentness.recipientEnvelopeReadiness.reason === 'encryption_setup_required') {
        throw new AccountRecipientKeyUnavailableError('encryption_setup_required');
      }
      throw error;
    }
  }

  push(): PushNotificationClient {
    return this.pushClient;
  }

  /**
   * Register a sealed connected service credential (v2).
   *
   * The server stores the ciphertext as-is and only keeps non-secret metadata for UX.
   */
  async registerConnectedServiceCredentialSealed(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    sealed: SealedConnectedServiceCredentialV1;
    metadata?: {
      kind: 'oauth' | 'token';
      providerEmail?: string | null;
      providerAccountId?: string | null;
      expiresAt?: number | null;
    };
    expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
    refreshLeaseOwnerId?: string;
  }): Promise<ConnectedServiceCredentialCompatibleMutationResponseV1> {
    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);

    try {
      const response = await axios.post(
        `${serverUrl}/v2/connect/${serviceId}/profiles/${profileId}/credential`,
        {
          sealed: params.sealed,
          ...(params.metadata ? { metadata: params.metadata } : {}),
          ...(params.expectedCredentialRevision !== undefined
            ? { expectedCredentialRevision: params.expectedCredentialRevision }
            : {}),
          ...(params.refreshLeaseOwnerId ? { refreshLeaseOwnerId: params.refreshLeaseOwnerId } : {}),
        },
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json',
          },
          timeout: resolveConnectedServicesServerApiTimeoutMs(),
        },
      );

      if (response.status !== 200 && response.status !== 201) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const parsed = ConnectedServiceCredentialCompatibleMutationResponseV1Schema.safeParse(response.data);
      if (!parsed.success) throw new Error('Invalid connected service credential mutation response');

      this.connectedServiceCredentialApi.invalidateConnectedServiceProfileListCache(params.serviceId);
      logger.debug(`[API] Connected service credential registered`, {
        serviceId: params.serviceId,
        profileId: params.profileId,
      });
      return parsed.data;
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 409 && axios.isAxiosError(error)) {
        const superseded = ConnectedServiceCredentialMutationResponseV1Schema.safeParse(error.response?.data);
        if (superseded.success && 'error' in superseded.data) return superseded.data;
      }
      // Never log raw Axios errors: they can contain bearer tokens or provider secrets.
      logServerEndpointFailure({
        logger,
        operation: 'Failed to register connected service credential',
        error,
      });
      if (typeof status === 'number' && Number.isFinite(status)) {
        throw createHttpStatusError(status, 'Failed to register connected service credential');
      }
      throw new Error(`Failed to register connected service credential: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async getConnectedServiceCredentialSealed(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    signal?: AbortSignal;
  }): Promise<ConnectedServiceCredentialSealedResponse | null> {
    return await this.connectedServiceCredentialApi.getConnectedServiceCredentialSealed(params);
  }

  async listConnectedServiceProfiles(params: {
    serviceId: ConnectedServiceId;
    forceRefresh?: boolean;
    signal?: AbortSignal;
  }): Promise<ConnectedServiceProfileListResult> {
    return await this.connectedServiceCredentialApi.listConnectedServiceProfiles(params);
  }

  async getAccountEncryptionMode(options?: Parameters<ConnectedServiceCredentialApi['getAccountEncryptionMode']>[0]): Promise<ConnectedServiceAccountEncryptionMode> {
    const mode = await this.connectedServiceCredentialApi.getAccountEncryptionMode(options);
    if (mode === 'plain') options?.signal?.throwIfAborted();
    return mode;
  }

  async getAccountEncryptionCurrentness(options?: Parameters<ConnectedServiceCredentialApi['getAccountEncryptionCurrentness']>[0]) {
    return await this.connectedServiceCredentialApi.getAccountEncryptionCurrentness(options);
  }

  async getConnectedServiceCredentialPlain(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    signal?: AbortSignal;
  }): Promise<ConnectedServiceCredentialPlainResponse | null> {
    return await this.connectedServiceCredentialApi.getConnectedServiceCredentialPlain(params);
  }

  async deleteConnectedServiceCredentialRevisioned(params: Parameters<
    ConnectedServiceCredentialApi['deleteConnectedServiceCredentialRevisioned']
  >[0]): Promise<void> {
    await this.connectedServiceCredentialApi
      .deleteConnectedServiceCredentialRevisioned(params);
  }

  async registerConnectedServiceCredentialPlain(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    content: { t: 'plain'; v: ConnectedServiceCredentialRecordV1 };
    expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
    refreshLeaseOwnerId?: string;
  }): Promise<ConnectedServiceCredentialCompatibleMutationResponseV1> {
    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);
    const record =
      projectBuiltInLegacyConnectedServiceCredentialRecordV1(
        params.content.v,
      );

    try {
      const response = await axios.post(
        `${serverUrl}/v3/connect/${serviceId}/profiles/${profileId}/credential`,
        {
          content: { t: 'plain', v: record },
          ...(params.expectedCredentialRevision !== undefined
            ? { expectedCredentialRevision: params.expectedCredentialRevision }
            : {}),
          ...(params.refreshLeaseOwnerId ? { refreshLeaseOwnerId: params.refreshLeaseOwnerId } : {}),
        },
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json',
          },
          timeout: resolveConnectedServicesServerApiTimeoutMs(),
        },
      );

      if (response.status !== 200 && response.status !== 201) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const parsed = ConnectedServiceCredentialCompatibleMutationResponseV1Schema.safeParse(response.data);
      if (!parsed.success) throw new Error('Invalid connected service credential mutation response');

      this.connectedServiceCredentialApi.invalidateConnectedServiceProfileListCache(params.serviceId);
      logger.debug(`[API] Connected service credential registered (v3)`, {
        serviceId: params.serviceId,
        profileId: params.profileId,
      });
      return parsed.data;
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 409 && axios.isAxiosError(error)) {
        const superseded = ConnectedServiceCredentialMutationResponseV1Schema.safeParse(error.response?.data);
        if (superseded.success && 'error' in superseded.data) return superseded.data;
      }
      logServerEndpointFailure({
        logger,
        operation: 'Failed to register connected service credential',
        error,
      });
      if (typeof status === 'number' && Number.isFinite(status)) {
        throw createHttpStatusError(status, 'Failed to register connected service credential');
      }
      throw new Error(`Failed to register connected service credential: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async updateConnectedServiceCredentialHealth(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    health: ConnectedServiceCredentialHealthV1;
    expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
  }): Promise<void> {
    const healthParsed = ConnectedServiceCredentialHealthV1Schema.safeParse(params.health);
    if (!healthParsed.success) {
      throw new Error('Invalid connected service credential health');
    }

    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);
    try {
      const response = await axios.patch(
        `${serverUrl}/v3/connect/${serviceId}/profiles/${profileId}/credential/health`,
        {
          health: healthParsed.data,
          ...(params.expectedCredentialRevision
            ? { expectedCredentialRevision: params.expectedCredentialRevision }
            : {}),
        },
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json',
          },
          timeout: resolveConnectedServicesServerApiTimeoutMs(),
        },
      );
      if (response.status !== 200) {
        throw new Error(`Server returned status ${response.status}`);
      }
      this.connectedServiceCredentialApi.invalidateConnectedServiceProfileListCache(params.serviceId);
    } catch (error: unknown) {
      logServerEndpointFailure({
        logger,
        operation: 'Failed to update connected service credential health',
        error,
      });
      throw new Error(`Failed to update connected service credential health: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async getConnectedServiceQuotaSnapshotSealed(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
  }): Promise<{
    sealed: SealedConnectedServiceQuotaSnapshotV1;
    metadata: {
      fetchedAt: number;
      staleAfterMs: number;
      status: 'ok' | 'unavailable' | 'estimated' | 'error';
    };
  } | null> {
    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);

    try {
      const response = await axios.get(
        `${serverUrl}/v2/connect/${serviceId}/profiles/${profileId}/quotas`,
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json',
          },
          timeout: resolveConnectedServicesServerApiTimeoutMs(),
        },
      );
      if (response.status !== 200) {
        throw new Error(`Server returned status ${response.status}`);
      }
      const raw = response.data;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Invalid connected service quota snapshot response');
      }

      const sealedParsed = SealedConnectedServiceQuotaSnapshotV1Schema.safeParse((raw as any).sealed);
      if (!sealedParsed.success) {
        throw new Error('Invalid connected service quota snapshot response');
      }

      const metadataParsed = z.object({
        fetchedAt: z.number(),
        staleAfterMs: z.number(),
        status: z.enum(['ok', 'unavailable', 'estimated', 'error']),
        refreshRequestedAt: z.optional(z.number()),
        materialFingerprint: z.optional(z.string()),
      }).safeParse((raw as any).metadata);

      if (!metadataParsed.success) {
        throw createConnectedServiceQuotaProtocolError('Invalid connected service quota snapshot response');
      }

      return { sealed: sealedParsed.data, metadata: metadataParsed.data };
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 404) return null;

      logServerEndpointFailure({
        logger,
        operation: 'Failed to get connected service quota snapshot',
        error,
      });
      throw createConnectedServiceQuotaApiError({
        message: 'Failed to get connected service quota snapshot',
        cause: error,
      });
    }
  }

  async getConnectedServiceQuotaSnapshotPlain(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
  }): Promise<{
    content: { t: 'plain'; v: ConnectedServiceQuotaSnapshotV1 };
    metadata: {
      fetchedAt: number;
      staleAfterMs: number;
      status: 'ok' | 'unavailable' | 'estimated' | 'error';
      refreshRequestedAt?: number;
      materialFingerprint?: string;
    };
  } | null> {
    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);

    try {
      const response = await axios.get(
        `${serverUrl}/v3/connect/${serviceId}/profiles/${profileId}/quotas`,
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            'Authorization': `Bearer ${this.credential.token}`,
            'Content-Type': 'application/json',
          },
          timeout: resolveConnectedServicesServerApiTimeoutMs(),
        },
      );
      if (response.status !== 200) {
        throw new Error(`Server returned status ${response.status}`);
      }
      const raw = response.data;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Invalid connected service quota snapshot response');
      }

      const contentParsed = StoredJsonContentEnvelopeSchema.safeParse((raw as any).content);
      if (!contentParsed.success || contentParsed.data.t !== 'plain') {
        throw new Error('Invalid connected service quota snapshot response');
      }

      let snapshot: ConnectedServiceQuotaSnapshotV1;
      try {
        snapshot =
          parseBuiltInLegacyConnectedServiceQuotaSnapshotV1(
            contentParsed.data.v,
          );
      } catch {
        throw new Error('Invalid connected service quota snapshot response');
      }

      const metadataParsed = z.object({
        fetchedAt: z.number(),
        staleAfterMs: z.number(),
        status: z.enum(['ok', 'unavailable', 'estimated', 'error']),
        refreshRequestedAt: z.optional(z.number()),
        materialFingerprint: z.optional(z.string()),
      }).safeParse((raw as any).metadata);

      if (!metadataParsed.success) {
        throw createConnectedServiceQuotaProtocolError('Invalid connected service quota snapshot response');
      }

      return { content: { t: 'plain', v: snapshot }, metadata: metadataParsed.data };
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 404) return null;

      logServerEndpointFailure({
        logger,
        operation: 'Failed to get connected service quota snapshot (v3)',
        error,
      });
      throw createConnectedServiceQuotaApiError({
        message: 'Failed to get connected service quota snapshot',
        cause: error,
      });
    }
  }

  async acquireConnectedServiceRefreshLease(params: {
    serviceId: ConnectedServiceId;
    profileId: string;
    machineId: string;
    ownerId?: string;
    leaseMs: number;
    expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
  }): Promise<{
    acquired: boolean;
    leaseUntil: number;
    credentialRevision: ConnectedServiceCredentialRevisionV1;
    ownerId: string;
  }> {
    const serverUrl = resolveServerHttpBaseUrl();
    const serviceId = encodeURIComponent(params.serviceId);
    const profileId = encodeURIComponent(params.profileId);
    const response = await axios.post(
      `${serverUrl}/v3/connect/${serviceId}/profiles/${profileId}/refresh-lease`,
      {
        machineId: params.machineId,
        ...(params.ownerId ? { ownerId: params.ownerId } : {}),
        leaseMs: params.leaseMs,
        ...(params.expectedCredentialRevision
          ? { expectedCredentialRevision: params.expectedCredentialRevision }
          : {}),
      },
      {
        headers: {
          ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
          'Authorization': `Bearer ${this.credential.token}`,
          'Content-Type': 'application/json',
        },
        timeout: resolveConnectedServicesServerApiTimeoutMs(),
      },
    );
    if (response.status !== 200) {
      throw new Error(`Server returned status ${response.status}`);
    }
    const schema = z.object({
      acquired: z.boolean(),
      leaseUntil: z.number(),
      credentialRevision: ConnectedServiceCredentialRevisionV1Schema,
      ownerId: z.string().check(z.trim(), z.minLength(1)),
    });
    const parsed = schema.safeParse(response.data);
    if (!parsed.success) {
      throw new Error('Invalid connected service refresh lease response');
    }
    return parsed.data;
  }
}
