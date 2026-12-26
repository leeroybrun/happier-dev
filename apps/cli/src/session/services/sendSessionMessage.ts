import { isActionRefusedWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import type { SpawnSessionErrorDetail } from '@happier-dev/protocol/spawnSession';
import { isPendingDeliveryProviderEffectPossibleV1, projectPendingDeliveryFailureCauseV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { ActionFailureCauseV1Schema, createActionExecuteFailureError, parseActionExecuteFailure, projectActionFailureCauseV1,
  type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { randomUUID } from 'node:crypto';
import { isApiTokenGrantRestrictedV1, isModelRefGrantedByConstraintsV1, type CallerInputConstraintsV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { isOriginalSessionInputExternalActionCustody } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { projectUsageSessionMessageTimingV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { matchesInstalledRestrictedSpawnScope, readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { apiTokenEncryptionAccessRequired } from '@/auth/apiTokenDeploymentCustody';
import { MachineAvailabilityDiagnosticV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { materializeActionRequestAttributionV1, readAuthenticatedActionRequesterAccountIdV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { mergeAbortSignals } from '@happier-dev/protocol/abortSignal';
import type { ActionSessionAddressV1 } from '@happier-dev/protocol/actions/sessionTargetV1';
import { FILE_REVIEW_NOTE_KIND, readFileReviewNoteV1 } from '@happier-dev/protocol/messages/structured/fileReviewNoteV1';

import {
  parsePermissionIntentAlias,
  resolvePermissionIntentFromSessionMetadata,
  type PermissionIntent,
} from '@happier-dev/agents';
import { readSessionMessageChoices } from '@happier-dev/agents/session/state/metadataWriters';
import { projectSessionWakeLaunchFromMetadata } from '@happier-dev/agents/session/controls/vendorResumePolicy';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { PENDING_SESSION_WAKE_PROOF_META_KEY, buildPendingSessionWakeBindingV1, withPendingSessionWakeProofV1, type SessionInputResultGetResultV1,
    type SessionInputResultV1, type SessionInputUsageV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
export type { SessionInputResultV1, SessionInputUsageV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { isExternalSessionTakeoverRequiredV1 } from '@happier-dev/protocol/sessions/external/linked-metadata';
import { SESSION_MESSAGE_PROVENANCE_META_KEY, SessionInputRequestSchema, SessionMessageProvenanceSchema, stripSessionInputProtectedMeta, readSessionInputAuthority, readSessionInputSenderSessionIdV1, deriveWorkflowSessionInputLocalIdV2, buildProtectedSessionInputTextRecordV1, buildTrustedHostSessionInputAdmissionV1, type SessionInputReplyIntentV1, type SessionInputEnqueueResultV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { withSessionMessageModelSelectionV1 } from '@happier-dev/protocol/providers/model-selection';
import type { ProviderErrorV1, SessionInputRequest, SessionMessageProvenance, SessionInputAdmissionRejectionCodeV1, SessionMessageSendResultV1, SessionPendingEnqueueByMachineRequestV1, SessionPendingExecutionRunEnqueueByMachineRequestV2, PendingRequestedActionV1, ParticipantRecipientV1, ExecutionRunPublicState } from '@happier-dev/protocol';
import type { PendingDeliveryStatusV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { isPreDispatchInputRejectionCodeV1, SESSION_INPUT_PERMISSION_CEILING_REJECTED_CODE, SessionInputAdmissionRejectionCodeV1Schema, type PreDispatchInputRejectionCodeV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import { normalizeParticipantRecipientRoutingIdentityV1, withParticipantRecipientV1 } from '@happier-dev/protocol/messages/structured/participantMessageV1';
import { ExecutionRunGetResponseSchema, ExecutionRunInputTurnV1Schema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { isExecutionRunTerminalStatus, isExecutionRunWaitingForReopen } from '@happier-dev/protocol/execution/runs/waitForTerminal';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { SessionTurnWorkflowInvocationV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { WORKFLOW_ANSWER_META_KEY_V1 } from '@happier-dev/protocol/sessions/messages/sessionMessageMeta';
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1, sanitizeSessionInputForgeEvidenceMetaV1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { readWorkflowSessionInputPermissionRefusalV2, rejectMachineReachDeniedSessionInputV1, rejectUnavailableSessionInputV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { MachineReachDenialDetailsV1Schema } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { readAuthenticationStatus } from '@/api/client/httpStatusError';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { SessionMessageRefV1Schema, type SessionMessageRefV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageRefV1';
import { EXECUTION_RUN_REPLY_REFUSALS_META_KEY, readExecutionRunReplyRefusal } from '@/agent/runtime/bridges/executionRun/messages/sessionMessageReply';
import { SessionPendingSendToolOutcomeV1Schema, type SessionPendingSendToolOutcomeV1, type SessionMessageReplyMutationResultV1, type SessionMessageReplyOutcomeV1, type SessionMessageReplyProgressV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { SESSION_OPEN_ACTION_ID_V1, SESSION_PENDING_SEND_NOW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readHappierActionToolResultCandidates } from '@happier-dev/protocol/actions/happierActionToolResult';
import { formatMcpToolWireNameV1 } from '@happier-dev/protocol/mcp/servers/tools/mcpToolIdentityV1';
import { resolveToolEnvelopeMeta } from '@happier-dev/protocol/tools/v2/meta';
import { resolveHappierActionForMcpToolName } from '@/agent/tools/happierTools/resolveHappierActionForMcpToolName';
import { fetchEncryptedTranscriptMessagesPage } from '@/session/replay/fetchEncryptedTranscriptMessages';
import { resolveSessionReceiverDeliveryV1, type SessionReceiverDeliveryDecisionV1 } from '@happier-dev/protocol/sessions/follow/sessionReceiverDeliveryV1';
import {
  readSessionExplicitStopV1FromMetadata,
  readSessionStopHoldCauseV1,
} from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { isFollowDeliveryMutedV1 } from '@happier-dev/protocol/sessions/follow/sessionDeliveryMuteV1';

import { fetchEncryptedTranscriptPageAfterSeq } from '@/api/session/fetchEncryptedTranscriptWindow';
import { readHttpAdmissionRejectionCode } from '@/api/client/readAxiosResponseErrorCode';
import type { prepareOriginalAccountPendingSessionResume } from '@/api/externalActionExecutionAuthorization';
import { readSessionDeliveryMutedScopes } from '@/api/sessionDeliveryMuteTransport';
import {
  enqueuePendingQueueV2MessageViaHttp,
  enqueuePendingExecutionRunMessageViaHttp,
  listPendingQueueV2DeliveryStatusesFromServer,
  readPendingQueueV2DeliveryStatusByLocalIdFromServer,
  settlePendingQueueV2ResumeFailure,
  type PendingQueueDeliveryBlockedReason,
  type PendingQueueWriteBody,
} from '@/api/session/pendingQueueV2Transport';
import {
  findTranscriptEncryptedMessageByLocalId,
  findTranscriptEncryptedMessageByLocalIdV2,
  waitForTranscriptEncryptedMessageByLocalId,
  type TranscriptMessageLookupResult,
} from '@/api/session/transcriptMessageLookup';
import { isMachineCliSignIn, type StoredCredentials } from '@/persistence';
import { normalizeSpawnSessionErrorDetail, SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { fetchServerFeaturesSnapshot, readServerIdentityIdFromFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { PENDING_INPUT_PROTOCOL_VERSION_V5 } from '@happier-dev/protocol/clientCompatibility/primitives';
import {
  detectSessionTurnActivity,
  detectSessionTurnActivityFromProjection,
  isSessionAgentThreadTextUserMessage,
  readSessionProjectedTurnStatus,
  type SessionTurnActivity,
} from '@/session/query/detectSessionTurnInFlight';
import { fetchSessionById, fetchSessionTurnsProjection, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import type { SessionTurnV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import type { SessionMessageReplyKnownPendingRequestsV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS, retryHomeOperation } from '@/api/client/retryHomeOperation';
import { createSessionInputAttentionObserver, createSessionInputAttentionPublisher, type SessionInputAttention } from './sessionInputAttention';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { openSessionEventSource, waitForIdleViaSocket, type SessionEventSource, type SessionEventSourceWatch } from '@/session/transport/socket/sessionSocketAgentState';
import {
  decryptSessionPayload,
  deriveSessionInputEqualityTagV1,
  sealSessionStoredContent,
  resolveSessionTransportContextFromMaterial,
  type SessionStoredContentCryptoContext,
  type SessionTransportEncryptionMaterial,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { getExecutionRun } from '@/session/services/executionRuns';
import {
  detectSessionTurnLifecycleEvent,
  isSessionContextOnlyHostInput,
} from '@/session/shared/sessionTurnLifecycle';

import {
    ASSISTANT_TURN_SCAN_PAGE_LIMIT, formatStructuredTurnFailureMessage, isAssistantTurnCompletionProof,
    formatBlockedPromptDeliveryFailure, projectBlockedInputResult, readSessionInputResult as readInputResult,
    readAssistantTurnFailure, readRuntimeIssueV1, readStructuredIssuePreview, resultFromAssistantTurnOutcome,
    isWorkflowSessionTurnForInput, readAssistantTurnOutcomeAfterCurrentUserTurn as readAssistantTurnOutcome,
    scanAssistantTurnAfterCurrentUserTurn, type AssistantTurnFailure, type AssistantTurnOutcome, type AssistantTurnTranscriptReader,
} from '@happier-dev/session-core/transcript';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import { resolveSessionTransportContext, type ResolvedSessionTransportTarget, type ResolveSessionTransportContextResult } from './resolveSessionTransportContext';
import { rejectMissingOrArchivedSessionInputV1, requiresMachineAdmissionForSessionInput, readAgentRequestToSharedSession, resolveSessionInputTargetMachineId, supportsAccountPendingForCliSessionInput } from './sessionInputAdmissionIdentity';
import { MachineAdmissionTransportUnavailableError } from '@/daemon/machineAdmissionTransport';
import { readSessionOwnerMetadata } from '@/daemon/workflows/heldWorkflowStepSession';
import { resolveSessionRuntimePermission } from '@/daemon/sessions/runtimeSnapshot/resolveSessionRuntimeSnapshot';
import {
  resolveSessionMessageModel,
  type SessionMessageModelSelectionInput,
} from './resolveSessionMessageModel';
import { requestInactiveSessionResume, type InactiveSessionResumeResult } from './requestInactiveSessionResume';
import { readProtectedSessionDataKeyScope } from '@/api/client/openSessionDataEncryptionKey';
import { prepareUnattendedOwnSessionStart } from '@/daemon/sessions/ownSessionWakeEvidence';
import { resolveSessionUserMessageRequestedAction } from './resolveSessionUserMessageRequestedAction';
import { buildImmutableSessionInputEqualityEnvelopeV1 } from './sessionInputEqualityEnvelope';
import { decodeTranscriptBody } from './transcript/transcriptBodyDecoder';
import { configuration } from '@/configuration';
import { resolveSessionIdOrPrefix } from '@/session/query/resolveSessionId';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { getRandomBytes } from '@/api/encryption';
import { SessionGitIdentityKeyV1Schema } from '@happier-dev/protocol/scm/gitIdentity';
import { sealSessionGitIdentityV1 } from '@happier-dev/protocol/scm/sessionGitIdentityV1';

export type { ResolvedSessionTransportTarget };

export type SendSessionMessageResult =
  | Readonly<{
      ok: true;
      sessionId: string;
      localId: string;
      waited: boolean;
      suppressed?: true;
      /** The exact localId is already terminal, so there is no Pending work to start. */
      terminal?: true;
      admissionResult?: SessionInputEnqueueResultV1;
      /** Admission intent only: Pending custody does not prove provider consumption. */
      receiverDelivery?: SessionReceiverDeliveryDecisionV1;
      receiverResumeFailure?: Extract<InactiveSessionResumeResult, { ok: false }>;
    }>
  | (Readonly<{
      ok: false;
      /**
       * `resume_failed` comes from the inactive-session resume seam and means the
       * machine's resume attempt failed. It is distinct
       * from `unsupported`, which claims this Session or daemon cannot do it at
       * all — see `InactiveSessionResumeResult`.
       */
      code: Extract<InactiveSessionResumeResult, { ok: false }>['code'];
      candidates?: string[];
      message?: string;
      providerError?: ProviderErrorV1;
      admissionResult?: SessionInputEnqueueResultV1;
      /** Delivery settled; admission separately records retained Pending custody. */
      settlementResult?: Extract<SessionMessageSendResultV1, { status: 'failed' | 'cancelled' | 'held' }>;
      /** Why the Session did not start for an accepted input that stays in Pending. */
      startFailure?: SpawnSessionErrorDetail;
    }> & Pick<Extract<InactiveSessionResumeResult, { ok: false }>, 'errorDetail' | 'failureCause' | 'spawnErrorCode' | 'runtimeFailureReason'>);

/**
 * The terminal outcome for one already-admitted Session input. This Session
 * service returns the canonical final text and does not invent a
 * consumer-specific result ceiling.
 */
export type WaitForSessionInputResult =
  | Readonly<{
      ok: true;
      sessionId: string;
      localId: string;
      result: SessionInputResultV1;
      /** Actual committed input identity; absent while the input remains Pending. */
      inputMessageRef?: SessionMessageRefV1;
    }>
  | Readonly<{
      ok: false;
      code:
        | 'session_not_found'
        | 'session_id_ambiguous'
        | 'session_lookup_timeout'
        | 'unsupported'
        | 'encryption_material_unavailable'
        | 'invalid_local_id'
        | 'cancelled'
        | 'not_authenticated'
        | PreDispatchInputRejectionCodeV1
        | 'session_reply_timeout'
        | Extract<SessionMessageReplyMutationResultV1, { ok: false }>['error']
        | 'result_read_failed';
      candidates?: string[];
      /** The typed cause of an observation that could not be read, such as an ended Home reply wait. */
      failureCause?: ActionFailureCauseV1;
    }>;

export type WaitForSessionInputReplyResult = Exclude<WaitForSessionInputResult, { ok: true }> | Readonly<{
  ok: true; sessionId: string; localId: string; inputMessageRef?: SessionMessageRefV1;
  result: SessionInputResultV1 | Readonly<{ kind: 'fulfilled'; outcome: SessionMessageReplyOutcomeV1 }>;
  blockedSend?: Extract<SendSessionMessageResult, { ok: false }>;
  blockedReason?: PendingQueueDeliveryBlockedReason;
  replyOutcome?: SessionMessageReplyOutcomeV1;
  replyObservation?: 'no_obligation';
  pendingSendToolOutcome?: SessionPendingSendToolOutcomeV1;
}>;

export type SessionInputResultObservationV1 =
  | Readonly<{ kind: 'no_deadline' }>
  | Readonly<{ kind: 'snapshot'; atMs: number }>
  | Readonly<{ kind: 'after_input'; timeoutMs: number }>
  | Readonly<{ kind: 'absolute_deadline'; deadlineMs: number }>;

type ResolveSessionMessageAuthorizationHeaders = (request: Readonly<{
  method: string;
  path: string;
  body?: unknown;
}>) => Readonly<Record<string, string>> | null;

export type WaitForSessionInputResultParams = Readonly<{
  credentials: StoredCredentials;
  /** Captured qualified Home of the authorized transport, not a message-authored value. */
  serverId?: string;
  idOrPrefix: string;
  localId: string;
  signal?: AbortSignal;
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
  /** Canonical ask waits on this original input's immutable fulfillment, not just text. */
  observeReply?: boolean;
  observePendingSendToolOutcome?: boolean;
  /** Account Pending admits the submitting Account, including shared Session recipients. */
  scope?: 'user';
  recipient?: Extract<ParticipantRecipientV1, { kind: 'execution_run' }>;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  /**
   * An API-token invocation's executor has no Session socket: Home holds the reply read
   * (`?wait=settled`) and wakes it when this input's reply custody settles.
   */
  observeThroughHomeReplyWait?: boolean;
  /**
   * `resolvedSessionTarget` was opened through a signed start, which gives no Account connection: Home holds the reply
   * read as above. The reader checks by itself that the sealed answer belongs to this input, because Home only names a row.
   */
  throughSignedStart?: true;
  /** Workflow custody may close while this exact input waits for host dispatch. */
  beforeInputObservation?: () => Promise<void>;
  /** The input owner's committed transcript timestamp is the accepted fact. */
  onInputMaterialized?: (acceptedAtMs: number) => Promise<void>;
  onObservedWorkflowTurn?: (turnId: string) => void;
  /** Live Session request attention while observing this admitted input. */
  onAttentionRequired?: (attention: SessionInputAttention) => Promise<void>;
  /** Same-invocation transport target already resolved by `sendSessionMessage` for this exact Session. */
  resolvedSessionTarget?: ResolvedSessionTransportTarget;
}> & (
  | Readonly<{
      /** Incumbent bounded observer contract retained for Automation V1. */
      timeoutMs: number;
      observation?: never;
    }>
  | Readonly<{
      /** Workflow budgets are absolute, absent, or anchored on the committed input. */
      observation: SessionInputResultObservationV1;
      timeoutMs?: never;
    }>
);

type SendSessionMessageParams = Readonly<{
  /** Verified host-only root proof; never read from authored message metadata. */
  callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1;
  credentials: StoredCredentials;
  idOrPrefix: string;
  /** Captured sending Home; direct local callers retain the active Home default. */
  /** Optional observer receiving this invocation's resolved transport target for same-call reply waiting. */
  onResolvedSessionTarget?: (target: ResolvedSessionTransportTarget & Readonly<{ accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse }>) => void;
  serverId?: string;
  /** Already observed portable Home identity; null is a ready legacy Home. */
  serverIdentityId?: string | null;
  /** Existing host-admitted routing tuple; never message metadata or a wire option. */
  expectedSessionAddress?: ActionSessionAddressV1;
  /** This computer's own sign-in, only for a limited API token's call it has proven. It wakes a stopped Session. */
  provenSenderCredentials?: StoredCredentials;
  /**
   * Another Session of the asking person, which this computer runs without their sign-in. Its Stop isn't readable here,
   * so the computer's own mark says it, and the Home is asked for the start.
   */
  targetRunsHere?: Readonly<{ stoppedByPerson: boolean }>;
  /** Content authority already bound to the exact hosting Session. */
  exactSessionMaterial?: Parameters<typeof resolveSessionTransportContext>[0]['exactSessionMaterial'];
  /**
   * Another person's Session, opened through the signed Start in `callerInputAuthorization`.
   * It replaces every read the installed Machine owner's credential would otherwise make.
   */
  signedStartSession?: Readonly<{ rawSession: RawSessionRecord; material: SessionTransportEncryptionMaterial }>;
  message: string;
  wait: boolean;
  timeoutMs: number;
  /** Time for starting a stopped Session, when it differs from the time for admitting the message. */
  startTimeoutMs?: number;
  localId?: string;
  /** Host-admitted exact Session reader, bound locally or to the original requester. */
  readExecutionRun?: (request: Readonly<{ sessionId: string; runId: string;
    crypto: SessionStoredContentCryptoContext; signal?: AbortSignal }>) => Promise<unknown>;
  recipient?: ParticipantRecipientV1;
  /** The Run host sends the first message of the Run it is starting, so nobody has to ask whether that Run has finished. */
  startsExecutionRun?: true;
  resumeInactiveSession?: boolean;
  /** Host result owner only. Never populated from authored Action or message metadata. */
  informationDelivery?: 'returned_answer' | 'session_follow' | 'file_review_note';
  /** Follow and returned answers: nobody sent this, so starting a stopped receiver needs the receiver's own evidence. */
  unattendedStart?: true;
  /** Source host match proof; native admission custody only, never encrypted message metadata. */
  followSources?: readonly import('@happier-dev/protocol/sessions/follow/sessionFollowSourceOccurrenceV1').SessionFollowSourceOccurrenceWitnessV1[];
  followRelations?: SessionPendingEnqueueByMachineRequestV1['followRelations'];
  /** Non-ignorable host intent; authored message metadata never supplies it. */
  replyIntent?: SessionInputReplyIntentV1;
  /** An explicit message send; only a present person's send crosses a Stop hold. Automatic deliveries omit this. */
  explicitMessageSend?: boolean;
  /** Host-admitted calling Session, never authored metadata; names the Resume of its own manager hold. */
  callerSessionId?: string;
  /** Captured Action authority; automatic callers cannot clear a person's Stop. */
  executionAuthority?: import('@happier-dev/protocol').ActionExecutorContext['authority'];
  /** The Session's computer runs it without this sign-in, so the input waits at the Home, where that computer takes it. */
  waitsAtHome?: boolean;
  permissionModeOverride?: string;
  modelSelectionInput?: SessionMessageModelSelectionInput;
  modelSelectionUpdatedAt?: number;
  /** Flat Action aliases need exact receiver Agent/Provider resolution before model admission. */
  modelInputConstraints?: readonly (CallerInputConstraintsV1 | undefined)[];
  incomingResumeOptions?: Parameters<typeof requestInactiveSessionResume>[0]['incomingOptions'];
  pendingAdmissionMode?: PendingQueueWriteBody['deliveryMode'];
  recovery?: SessionPendingEnqueueByMachineRequestV1['recovery'];
  /** Host recovery qualification against the fresh Session used for authoring. */
  canAdmitPendingInput?: (input: Readonly<{
    rawSession: RawSessionRecord;
    metadata: Record<string, unknown> | null;
  }>) => boolean | Promise<boolean>;
  /** Deployed CLI compatibility only; new action callers pass modelSelectionInput. */
  modelOverride?: string | null;
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  machineResumeTransport?: (
    method: string,
    request: unknown,
    options?: Readonly<{ signal?: AbortSignal }>,
  ) => Promise<unknown>;
  /** Set when `machineResumeTransport` reaches only the Machine it is installed on. */
  machineResumeTransportMachineId?: string;
  /** Hosting daemon only; automatic delivery still passes the common resume admission. */
  spawnSession?: Parameters<typeof requestInactiveSessionResume>[0]['spawnSession'];
  /**
   * Already-sanitized presentation/attachment metadata for this host-built
   * human input. Admission metadata is stripped and recreated below.
   */
  messageMeta?: Record<string, unknown>;
  /** Ordinary custody preserves this action; runtime bootstrap resolves to send-now. */
  requestedAction?: PendingRequestedActionV1;
  /** Host-built protected facts. Never populated from caller-controlled message metadata. */
  inputAdmission?: Readonly<{
    provenance: SessionMessageProvenance;
    request: SessionInputRequest;
  }>;
  /** Authenticated daemon transport. Machine-only assertions never fall back to Account admission. */
  machineAdmissionTransport?: (
    request: SessionPendingEnqueueByMachineRequestV1 | SessionPendingExecutionRunEnqueueByMachineRequestV2,
    options?: Readonly<{ signal?: AbortSignal; timeoutMs?: number; callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1 }>,
  ) => Promise<SessionInputEnqueueResultV1>;
  /** Exact creation target when admission precedes the Session metadata projection. */
  targetMachineId?: string;
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
}>;

type SendProtectedSessionMessageParams = SendSessionMessageParams & Readonly<{
  inputAdmission: NonNullable<SendSessionMessageParams['inputAdmission']>;
}>;

type SendProtectedSessionMessageResult = SendSessionMessageResult & Readonly<{
  admissionResult: SessionInputEnqueueResultV1;
}>;

function parsePermissionIntentOrThrow(raw: string): PermissionIntent {
  const parsed = parsePermissionIntentAlias(raw);
  if (!parsed) {
    const err = new Error(`Invalid permission mode: ${raw}`);
    (err as any).code = 'invalid_arguments';
    throw err;
  }
  return parsed;
}

function cancelledBeforeAdmission(
  signal: AbortSignal | undefined,
  protectedInput: boolean,
): SendSessionMessageResult | null {
  return signal?.aborted
    ? {
        ok: false,
        code: 'cancelled',
        message: 'Session send was cancelled before admission',
        ...(protectedInput
          ? { admissionResult: { status: 'rejected' as const, code: 'session_input_cancelled' as const } }
          : {}),
      }
    : null;
}

function resolveSignedStartTarget(session: NonNullable<SendSessionMessageParams['signedStartSession']>):
  ResolveSessionTransportContextResult<null> {
  const crypto = resolveSessionTransportContextFromMaterial(session);
  return crypto.ok ? { ...crypto, sessionId: session.rawSession.id, rawSession: session.rawSession, accountEncryptionCurrentness: null }
    : { ...crypto, sessionId: session.rawSession.id };
}

function rejectedProtectedInputBeforeAdmission(
  code: Extract<SendSessionMessageResult, Readonly<{ ok: false }>>['code'],
  phase = 'session.message.target_lookup',
): SessionInputEnqueueResultV1 {
  if (code === 'session_archived' || code === 'session_not_found') {
    return rejectMissingOrArchivedSessionInputV1();
  }
  if (code === 'unsupported') {
    return { status: 'rejected', code: 'session_input_target_update_required' };
  }
  return rejectUnavailableSessionInputV1(phase, { ok: false, errorCode: code, error: code });
}

function readHttpResponseStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const response = (error as { response?: unknown }).response;
  if (!response || typeof response !== 'object') return null;
  const status = (response as { status?: unknown }).status;
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

/** Home's typed Machine reach refusal (`{ error: 'machine_reach_denied', details }`), else null. */
function readHttpMachineReachDenial(error: unknown) {
  const response = error && typeof error === 'object' && 'response' in error ? error.response : undefined;
  const data = response && typeof response === 'object' && 'data' in response ? response.data : undefined;
  if (!data || typeof data !== 'object' || !('error' in data) || data.error !== 'machine_reach_denied') return null;
  const details = MachineReachDenialDetailsV1Schema.safeParse('details' in data ? data.details : undefined);
  return details.success ? details.data : null;
}

function readHttpAdmissionFailureCause(error: unknown) {
  const response = error && typeof error === 'object' && 'response' in error ? error.response : undefined;
  const data = response && typeof response === 'object' && 'data' in response ? response.data : undefined;
  const failure = ActionFailureCauseV1Schema.safeParse(data && typeof data === 'object' && 'failureCause' in data
    ? data.failureCause : undefined);
  return failure.success ? failure.data : undefined;
}

function isExactRequestedActionConflictHttpResponse(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const response = (error as { response?: unknown }).response;
  if (!response || typeof response !== 'object') return false;
  const data = (response as { data?: unknown }).data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const record = data as Record<string, unknown>;
  return Object.keys(record).length === 1
    && record.error === 'requested-action-conflict';
}

function readProvenPreWriteHttpAdmissionRejectionCode(
  error: unknown,
  status: number,
): SessionInputAdmissionRejectionCodeV1 | null {
  const exactCode = readHttpAdmissionRejectionCode(error);
  if (status === 400) return exactCode ?? 'session_input_invalid';
  if (status === 401 || status === 403) return exactCode ?? 'session_input_unauthorized';
  if (status === 404) return exactCode ?? 'session_input_target_unavailable';
  if (status === 405 || status === 501) return exactCode;
  if (status === 409 && isExactRequestedActionConflictHttpResponse(error)) {
    return 'session_input_idempotency_conflict';
  }
  return null;
}

function resolvePermissionIntent(params: Readonly<{
  permissionModeOverride?: string;
  decryptedMetadata: unknown;
}>): PermissionIntent {
  if (params.permissionModeOverride) {
    return parsePermissionIntentOrThrow(params.permissionModeOverride);
  }
  const resolved = resolvePermissionIntentFromSessionMetadata(params.decryptedMetadata);
  return resolved?.intent ?? 'default';
}

async function resolveCurrentTurnAfterSeqExclusive(params: Readonly<{
  token: string;
  sessionId: string;
  localId: string;
  materializedSeq: number;
  ctx: Readonly<{
    encryptionKey: Uint8Array;
    encryptionVariant: 'legacy' | 'dataKey';
  }> | null;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>): Promise<number> {
  const materializedSeq = Math.max(0, Math.trunc(params.materializedSeq));
  const fallbackAfterSeqExclusive = Math.max(0, materializedSeq - 1);

  try {
    const windowSize = 50;
    const rows = await fetchEncryptedTranscriptPageAfterSeq({
      token: params.token,
      sessionId: params.sessionId,
      afterSeq: Math.max(0, materializedSeq - windowSize),
      limit: windowSize + 1,
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });
    const orderedRows = [...rows].sort((a, b) => a.seq - b.seq);
    for (let index = orderedRows.length - 1; index >= 0; index -= 1) {
      const row = orderedRows[index];
      if (row?.localId === params.localId) {
        return Math.max(0, row.seq - 1);
      }
    }

    for (let index = orderedRows.length - 1; index >= 0; index -= 1) {
      const row = orderedRows[index];
      if (!row) {
        continue;
      }
      if (row.content.t === 'plain') {
        if (isSessionAgentThreadTextUserMessage(row.content.v)) {
          return Math.max(0, row.seq - 1);
        }
        continue;
      }
      try {
        if (!params.ctx) {
          continue;
        }
        if (isSessionAgentThreadTextUserMessage(decryptSessionPayload({
          ctx: params.ctx,
          ciphertextBase64: row.content.c,
        }))) {
          return Math.max(0, row.seq - 1);
        }
      } catch {
        continue;
      }
    }

    return fallbackAfterSeqExclusive;
  } catch {
    return fallbackAfterSeqExclusive;
  }
}


function decryptTranscriptRowContent(params: Readonly<{
  content: { t: 'encrypted'; c: string } | { t: 'plain'; v: unknown };
  ctx: Readonly<{
    encryptionKey: Uint8Array;
    encryptionVariant: 'legacy' | 'dataKey';
  }> | null;
}>): unknown | null {
  if (params.content.t === 'plain') {
    return params.content.v;
  }
  if (!params.ctx) return null;
  try {
    return decryptSessionPayload({
      ctx: params.ctx,
      ciphertextBase64: params.content.c,
    });
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readNonnegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function readProjectedCurrentTurnFailure(params: Readonly<{
  session: unknown;
  currentUserCreatedAt: number | null;
}>): AssistantTurnFailure | null {
  const latestTurnStatus = readProjectedCurrentTurnStatus(params);
  if (latestTurnStatus !== 'failed' && latestTurnStatus !== 'cancelled') {
    return null;
  }
  const record = asRecord(params.session);
  return { kind: latestTurnStatus, message: formatStructuredTurnFailureMessage(
    latestTurnStatus, readStructuredIssuePreview(record?.lastRuntimeIssue),
  ), ...(latestTurnStatus === 'failed' ? readRuntimeIssueV1(record?.lastRuntimeIssue) : {}) };
}

function readProjectedCurrentTurnStatus(params: Readonly<{
  session: unknown;
  currentUserCreatedAt: number | null;
}>): ReturnType<typeof readSessionProjectedTurnStatus> {
  if (params.currentUserCreatedAt === null) return null;
  const record = asRecord(params.session);
  if (!record) return null;
  const latestTurnStatus = readSessionProjectedTurnStatus(record.latestTurnStatus);
  if (!latestTurnStatus) return null;
  const observedAt = readNonnegativeInteger(record.latestTurnStatusObservedAt);
  if (
    observedAt === null
    || observedAt < params.currentUserCreatedAt
    || (observedAt === params.currentUserCreatedAt && latestTurnStatus !== 'in_progress')
  ) {
    return null;
  }
  return latestTurnStatus;
}

function turnActivityFromProjectedCurrentTurnStatus(
  status: NonNullable<ReturnType<typeof readSessionProjectedTurnStatus>>,
): SessionTurnActivity {
  const activeTaskInFlight = status === 'in_progress';
  return {
    pendingUserTurns: 0,
    activeTaskInFlight,
    turnInFlight: activeTaskInFlight,
  };
}

type CurrentPromptDeliveryOutcome =
  | Readonly<{ kind: 'missing' }>
  | Readonly<{ kind: 'materialized'; message: TranscriptMessageLookupResult }>
  | Readonly<{
      kind: 'blocked';
      reason: PendingQueueDeliveryBlockedReason;
      inputDeliveryIssue?: SessionRuntimeIssueV1;
      runtimeIssueV1?: SessionRuntimeIssueV1;
    }>
  | Readonly<{ kind: 'rejected'; code: PreDispatchInputRejectionCodeV1 }>
  | Readonly<{ kind: 'cancelled' }>;

type FulfilledReplyObservation = Readonly<{ kind: 'fulfilled'; outcome: SessionMessageReplyOutcomeV1 }>;

function isPublishedWorkflowDiscussionAnswer(progress: SessionMessageReplyProgressV1): boolean {
  return Boolean(progress.workflow && progress.discussion
    && progress.outcome?.kind === 'answer' && 'publicationRef' in progress.outcome);
}

async function readOriginalReply(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  localId: string;
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>) {
  const { readSessionMessageReply } = await import('./sessionMessageReply');
  return readSessionMessageReply(params);
}

function projectBlockedPromptDeliveryAdmissionResult(reason: PendingQueueDeliveryBlockedReason, localId: string): SessionInputEnqueueResultV1 {
  // Pending owns whether the provider may have acted. Publication refusal after
  // native acceptance cannot turn that uncertainty into a no-effect rejection.
  if (isPendingDeliveryProviderEffectPossibleV1({ status: 'blocked', reason })) {
    return { status: 'outcomeUnknown', localId, code: 'session_input_turn_outcome_unknown' };
  }
  const rejection = SessionInputAdmissionRejectionCodeV1Schema.safeParse(reason);
  return !rejection.success || rejection.data === 'session_input_target_unavailable'
    ? rejectUnavailableSessionInputV1('session.message.pending_delivery', { code: reason })
    : { status: 'rejected', code: rejection.data };
}

export function projectTurnFailureSettlement(
  failure: Readonly<{ kind: 'cancelled' }> | Readonly<{ kind: 'failed'; runtimeIssueV1?: SessionRuntimeIssueV1 }>,
  localId: string,
): Extract<SessionMessageSendResultV1, { status: 'failed' | 'cancelled' }> {
  if (failure.kind === 'cancelled') return { status: 'cancelled', localId, code: 'session_input_turn_cancelled' };
  return {
    status: 'failed', localId, code: 'session_input_turn_failed',
    ...(failure.runtimeIssueV1 ? { runtimeIssueV1: failure.runtimeIssueV1 } : {}),
  };
}

function projectBlockedPromptDelivery(
  delivery: Extract<CurrentPromptDeliveryOutcome, { kind: 'blocked' }>,
  localId: string,
) {
  const { reason, inputDeliveryIssue } = delivery;
  const admissionResult = projectBlockedPromptDeliveryAdmissionResult(reason, localId);
  const message = formatBlockedPromptDeliveryFailure(reason);
  const result = projectBlockedInputResult(reason, inputDeliveryIssue ?? delivery.runtimeIssueV1);
  const sendResult: Extract<SendSessionMessageResult, { ok: false }> = {
    ok: false,
    code: 'wait_failed',
    message,
    admissionResult,
    ...(inputDeliveryIssue ? {
      settlementResult: projectTurnFailureSettlement({ kind: 'failed', runtimeIssueV1: inputDeliveryIssue }, localId),
    } : {}),
  };
  return { result, sendResult };
}

/** A Run that has finished hands its input back: the sender hears that cause instead of only that the target is unavailable. */
function refuseFinishedExecutionRunInput(localId: string): Extract<SendSessionMessageResult, { ok: false }> {
  const { sendResult } = projectBlockedPromptDelivery({ kind: 'blocked', reason: 'session_input_target_unavailable' }, localId);
  return { ...sendResult, admissionResult: rejectUnavailableSessionInputV1('session.message.pending_delivery', { failureCause: {
    phase: 'session.message.pending_delivery', errorClass: 'Error', errorCode: 'execution_run_not_running', httpStatus: null,
  } }) };
}

function isReplyWaitSignInRefusal(error: unknown): boolean {
  return readAuthenticationStatus(error) === 401;
}

type CurrentPromptDeliveryObservationParams = Readonly<{
  token: string;
  sessionId: string;
  localId: string;
  scope?: 'user';
  recipient?: Readonly<{ kind: 'execution_run'; runId: string }>;
  deadlineMs: number | null;
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  beforeInputObservation?: () => Promise<void>;
  events?: SessionEventSource;
}>;
function buildPromptDeliveryWatch(sessionId: string, localId: string): SessionEventSourceWatch {
  return {
    sessionUpdates: false,
    pendingChanges: true,
    messages: body => body.message.localId === localId,
    ephemerals: event => event.type === 'session-message-reply-pending-v1'
      && event.sessionId === sessionId && event.requestLocalId === localId,
  };
}
function waitForCurrentPromptDelivery(params: CurrentPromptDeliveryObservationParams & { replyCredentials: StoredCredentials }): Promise<CurrentPromptDeliveryOutcome | FulfilledReplyObservation>;
function waitForCurrentPromptDelivery(params: CurrentPromptDeliveryObservationParams): Promise<CurrentPromptDeliveryOutcome>;
async function waitForCurrentPromptDelivery(params: CurrentPromptDeliveryObservationParams & { replyCredentials?: StoredCredentials }): Promise<CurrentPromptDeliveryOutcome | FulfilledReplyObservation> {
  const watch = buildPromptDeliveryWatch(params.sessionId, params.localId);
  const ownsEvents = !params.events;
  const events = params.events ?? openSessionEventSource({ ...params, watch });
  if (!ownsEvents) events.setWatch(watch);
  const readPromptDeliveryStatus = async (): Promise<PendingDeliveryStatusV1 | null> => {
    try {
      return await readPendingQueueV2DeliveryStatusByLocalIdFromServer(params);
    } catch (error) {
      if (params.replyCredentials && isReplyWaitSignInRefusal(error)) throw error;
      return null;
    }
  };
  const readTerminalReply = async () => {
    if (!params.replyCredentials) return undefined;
    try {
      const original = await readOriginalReply({ ...params, credentials: params.replyCredentials });
      params.signal?.throwIfAborted();
      if (original.status !== 'available' || isPublishedWorkflowDiscussionAnswer(original.progress)) return undefined;
      const { outcome, acceptedTurnId } = original.progress;
      if (outcome && !('result' in outcome)) {
        return { observation: { kind: 'fulfilled', outcome } as const, acceptedTurnId };
      }
    } catch (error) {
      // Unavailable custody is not completion; the original input remains observable.
      params.signal?.throwIfAborted();
      if (isReplyWaitSignInRefusal(error)) throw error;
    }
    return undefined;
  };
  try {
    while (!params.signal?.aborted) {
      const revision = events.currentRevision();
      await params.beforeInputObservation?.();
      params.signal?.throwIfAborted();
      let terminalReply = await readTerminalReply();
      // Read custody after reply progress so a concurrent pre-provider refusal
      // cannot be observed as a generic failed reply before its discard reason.
      let deliveryStatus = await readPromptDeliveryStatus();
      params.signal?.throwIfAborted();
      // Home commits the refusal and the blocked state together. Read the
      // exact original after Pending so a newer blocked state cannot hide it.
      const remainingMs = params.deadlineMs === null ? null : params.deadlineMs - Date.now();
      const materialized = await findTranscriptEncryptedMessageByLocalId({
        token: params.token, sessionId: params.sessionId, localId: params.localId,
        // Preserve the one baseline read even when transport resolution consumed the deadline.
        timeoutMs: remainingMs !== null && remainingMs > 0
          ? Math.min(configuration.transcriptLookupRequestTimeoutMs, remainingMs)
          : configuration.transcriptLookupRequestTimeoutMs,
        ...(params.signal ? { signal: params.signal } : {}),
        ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
      });
      params.signal?.throwIfAborted();
      const inputDeliveryIssue = materialized?.inputDeliveryIssue;
      if (inputDeliveryIssue && deliveryStatus?.status !== 'blocked') {
        // The committed diagnostic may be newer than the Pending observation.
        deliveryStatus = await readPromptDeliveryStatus();
        params.signal?.throwIfAborted();
      }
      if (inputDeliveryIssue && deliveryStatus?.status === 'blocked' && deliveryStatus.reason === 'team_access_removed') {
        return { kind: 'blocked', reason: deliveryStatus.reason, inputDeliveryIssue };
      }
      if (deliveryStatus?.status === 'discarded' && isPreDispatchInputRejectionCodeV1(deliveryStatus.reason)) {
        if (deliveryStatus.reason === 'attachment_unavailable') {
          // A verified attachment can fail after Send admitted its Reply obligation.
          terminalReply ??= await readTerminalReply();
          if (terminalReply?.observation.outcome.kind === 'failed') return terminalReply.observation;
        }
        return { kind: 'rejected', code: deliveryStatus.reason };
      }
      if (!terminalReply && deliveryStatus?.status === 'blocked'
        && deliveryStatus.reason === 'provider_rejected_before_acceptance') {
        // Home stores the diagnostic with the refusal. The first Reply read can precede that commit.
        terminalReply = await readTerminalReply();
      }
      if (terminalReply) {
        // An accepted turn owns the input ref and transcript diagnostic. A pre-dispatch failure owns only its original Reply.
        return materialized && (terminalReply.acceptedTurnId || deliveryStatus?.status !== 'blocked')
          ? { kind: 'materialized', message: materialized } : terminalReply.observation;
      }
      if (deliveryStatus?.status === 'discarded' && deliveryStatus.reason === 'session_input_cancelled') return { kind: 'cancelled' };
      if (deliveryStatus?.status === 'blocked') {
        const { reason, runtimeIssueV1 } = deliveryStatus;
        return { kind: 'blocked', reason, ...(inputDeliveryIssue ? { inputDeliveryIssue } : {}),
          ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}) };
      }
      // Host transcript custody precedes provider acceptance. Keep observing
      // the same Pending original until its owner settles it; a committed user
      // row alone must not bypass a later final delivery refusal.
      if (materialized && (!deliveryStatus || deliveryStatus.status === 'discarded')) {
        return { kind: 'materialized', message: materialized };
      }
      if (!(await events.waitForChange(revision, params))) break;
    }
    return { kind: 'missing' };
  } finally {
    if (ownsEvents) await events.close();
  }
}

type CliAssistantTurnTranscript = Readonly<{
    token: string;
    sessionId: string;
    sidechainId?: string;
    /** Set when the sealed answer itself must name this Workflow input. */
    answerOfInput?: string;
    ctx: Parameters<typeof decryptTranscriptRowContent>[0]['ctx'];
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>;

/** The Agent's process sealed into its answer which Workflow input it worked on. */
function isWorkflowInputAnswer(content: unknown, localId: string): boolean {
    const invocation = createStoredReadSchema(SessionTurnWorkflowInvocationV1Schema)
        .safeParse(asRecord(asRecord(content)?.meta)?.[WORKFLOW_ANSWER_META_KEY_V1]);
    return invocation.success && deriveWorkflowSessionInputLocalIdV2({ purpose: 'invocation', ...invocation.data }) === localId;
}

async function readOriginalReplyAnswer(params: CliAssistantTurnTranscript, messageId: string): Promise<AssistantTurnOutcome> {
    const { token, sessionId, sidechainId, ctx, signal, resolveAuthorizationHeaders } = params;
    const page = await fetchEncryptedTranscriptMessagesPage({
        token, sessionId, signal, resolveAuthorizationHeaders, messageId, limit: 1,
        ...(sidechainId !== undefined ? { scope: 'sidechain', sidechainId } : {}),
    });
    const message = page.messages.find(row => row.id === messageId);
    const content = message && decryptTranscriptRowContent({ content: message.content, ctx });
    // In an encrypted Session only a row that opened with its key says who answered; Home can write a plain one itself.
    if (content && params.answerOfInput !== undefined
        && ((ctx && message.content.t === 'plain') || !isWorkflowInputAnswer(content, params.answerOfInput))) {
        return { kind: 'failed', message: 'The answer belongs to another input' };
    }
    const decoded = content ? decodeTranscriptBody(content) : null;
    return decoded?.semanticRole === 'assistant' && decoded.text
        ? { kind: 'completed', finalAssistantText: decoded.text, finalAssistantMessageId: messageId }
        : { kind: 'missing' };
}

function assistantTurnTranscript(params: CliAssistantTurnTranscript): AssistantTurnTranscriptReader {
    const { token, sessionId, sidechainId, ctx, signal, resolveAuthorizationHeaders } = params;
    return {
        openContent: content => decryptTranscriptRowContent({ content, ctx }),
        readPage: ({ afterSeq, limit }) => fetchEncryptedTranscriptPageAfterSeq({
            token, sessionId, sidechainId, signal, resolveAuthorizationHeaders, afterSeq, limit,
        }),
    };
}

async function readAssistantTurnOutcomeAfterCurrentUserTurn(
    params: Omit<Parameters<typeof readAssistantTurnOutcome>[0], 'transcript'> & CliAssistantTurnTranscript,
): Promise<AssistantTurnOutcome> {
    return readAssistantTurnOutcome({ ...params, transcript: assistantTurnTranscript(params),
      readTurns: params.readTurns ?? (() => fetchSessionTurnsProjection(params)) });
}

async function findAssistantFailureAfterCurrentUserTurn(params: Readonly<{
  token: string;
  sessionId: string;
  localId: string;
  materializedSeq: number;
  ctx: Readonly<{
    encryptionKey: Uint8Array;
    encryptionVariant: 'legacy' | 'dataKey';
  }> | null;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>): Promise<AssistantTurnFailure | null> {
  return (await scanAssistantTurnAfterCurrentUserTurn({ ...params, transcript: assistantTurnTranscript(params) })).failure;
}

type AssistantCompletionObservationParams = Readonly<{
  token: string;
  sessionId: string;
  localId: string;
  scope?: 'user';
  materializedSeq: number;
  materializedContent?: TranscriptMessageLookupResult['content'];
  sidechainId?: string;
  answerOfInput?: string;
  ctx: Readonly<{
    encryptionKey: Uint8Array;
    encryptionVariant: 'legacy' | 'dataKey';
  }> | null;
  deadlineMs: number | null;
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
  onAttentionRequired?: (attention: SessionInputAttention) => Promise<void>;
  events?: SessionEventSource;
  readTurns?: Parameters<typeof readAssistantTurnOutcome>[0]['readTurns'];
}>;
type RunReplyRefusal = NonNullable<ReturnType<typeof readExecutionRunReplyRefusal>>;
type ReplyObservation = Readonly<{
  credentials: StoredCredentials;
  onRead: (original: Awaited<ReturnType<typeof readOriginalReply>>) => void;
  observePendingSendToolOutcome?: boolean;
}>;
type PendingSendToolObservation = Readonly<{ kind: 'pending_send_tool'; outcome: SessionPendingSendToolOutcomeV1 }>;

function createPendingSendToolObserver(params: AssistantCompletionObservationParams) {
  let afterSeq = params.materializedSeq;
  let observedTurnId: string | undefined;
  const calls = new Map<string, unknown>();
  return async (turnId: string): Promise<PendingSendToolObservation | null> => {
    if (observedTurnId !== turnId) {
      observedTurnId = turnId;
      afterSeq = params.materializedSeq;
      calls.clear();
    }
    while (!params.signal?.aborted) {
      const page = await fetchEncryptedTranscriptMessagesPage({
        token: params.token, sessionId: params.sessionId, resolveAuthorizationHeaders: params.resolveAuthorizationHeaders,
        signal: params.signal, deadlineAtMs: params.deadlineMs ?? undefined, scope: 'main', role: 'event',
        afterSeq, limit: ASSISTANT_TURN_SCAN_PAGE_LIMIT,
      });
      const previousSeq = afterSeq;
      for (const row of page.messages) {
        if (row.seq <= afterSeq) continue;
        const content = asRecord(decryptTranscriptRowContent({ content: row.content, ctx: params.ctx }));
        // A later wake can retry a row whose content has not materialized.
        if (!content) return null;
        afterSeq = row.seq;
        const meta = asRecord(content.meta);
        const body = asRecord(content.content);
        const data = body?.type === 'acp' ? asRecord(body.data) : null;
        if (row.sidechainId || content.role !== 'agent' || meta?.source !== 'runtime' || meta.runtimeTurnId !== turnId
          || !data || meta.runtimeEventKind !== data.type || typeof data.callId !== 'string') continue;
        if (data.type === 'tool-call') {
          const toolName = resolveToolEnvelopeMeta(data.input)?.rawToolName ?? data.name;
          if (typeof toolName === 'string' && toolName.startsWith(formatMcpToolWireNameV1('happier', ''))
            && resolveHappierActionForMcpToolName({ toolName, input: data.input }) === SESSION_PENDING_SEND_NOW_ACTION_ID_V1) {
            calls.set(data.callId, data.input);
          }
          continue;
        }
        if (data.type !== 'tool-result' || !calls.has(data.callId)) continue;
        const input = calls.get(data.callId);
        for (const candidate of readHappierActionToolResultCandidates(data.output, input)) {
          const value = asRecord(candidate);
          if (data.isError === true && value?.ok !== true) {
            const parsed = SessionPendingSendToolOutcomeV1Schema.safeParse({
              kind: 'action_refused', actionId: SESSION_PENDING_SEND_NOW_ACTION_ID_V1, code: value?.errorCode,
            });
            if (parsed.success) return { kind: 'pending_send_tool', outcome: parsed.data };
          }
          if (data.isError !== true) {
            const receipt = value?.ok === true ? value.result : candidate;
            const parsed = SessionPendingSendToolOutcomeV1Schema.safeParse({ kind: 'waiting_for_approval', approval: receipt });
            if (parsed.success) return { kind: 'pending_send_tool', outcome: parsed.data };
          }
        }
        calls.delete(data.callId);
      }
      if (!page.hasMore || afterSeq === previousSeq) break;
    }
    return null;
  };
}

function buildAssistantCompletionWatch(sessionId: string, localId: string, hasAttention: boolean): SessionEventSourceWatch {
  return {
    pendingChanges: false,
    messages: true,
    sessionUpdates: body => (body.latestTurnStatus !== undefined && body.latestTurnStatus !== 'in_progress')
      || (hasAttention && (
        body.pendingPermissionRequestCount !== undefined
        || body.pendingUserActionRequestCount !== undefined
        || body.agentState !== undefined
      )),
    ephemerals: event => event.type === 'session-message-reply-pending-v1'
      && event.sessionId === sessionId && event.requestLocalId === localId,
  };
}
function waitForAssistantCompletionAfterCurrentUserTurn(params: AssistantCompletionObservationParams & { reply: ReplyObservation }): Promise<AssistantTurnOutcome | FulfilledReplyObservation | RunReplyRefusal | PendingSendToolObservation>;
function waitForAssistantCompletionAfterCurrentUserTurn(params: AssistantCompletionObservationParams): Promise<AssistantTurnOutcome>;
async function waitForAssistantCompletionAfterCurrentUserTurn(params: AssistantCompletionObservationParams & { reply?: ReplyObservation }): Promise<AssistantTurnOutcome | FulfilledReplyObservation | RunReplyRefusal | PendingSendToolObservation> {
  const attention = params.onAttentionRequired
    ? createSessionInputAttentionObserver({ ...params, onAttentionRequired: params.onAttentionRequired }) : undefined;
  const watch = buildAssistantCompletionWatch(params.sessionId, params.localId, attention !== undefined);
  const readPendingSendToolOutcome = params.reply?.observePendingSendToolOutcome && !params.sidechainId
    ? createPendingSendToolObserver(params) : undefined;
  const ownsEvents = !params.events;
  const events = params.events ?? openSessionEventSource({ ...params, watch, ...(attention ? {
    onSessionUpdate: attention.onSessionUpdate, onConnected: attention.onConnected,
  } : {}) });
  if (!ownsEvents) {
    events.setWatch(watch);
    events.setHandlers(attention ? { onSessionUpdate: attention.onSessionUpdate, onConnected: attention.onConnected } : {});
  }
  try {
    while (!params.signal?.aborted) {
      const revision = events.currentRevision();
      if (attention) await attention.publish();
      try {
        let replyOutcome: SessionMessageReplyOutcomeV1 | undefined;
        let originalHasNoReply = false;
        let publishedDiscussionAnswer = false;
        let acceptedTurnId: string | undefined;
        if (params.reply) {
          const original = await readOriginalReply({ credentials: params.reply.credentials,
            sessionId: params.sessionId, localId: params.localId, ...(params.signal ? { signal: params.signal } : {}),
            ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}) });
          // Historical inputs have no obligation; unavailable custody never
          // authorizes falling back to an unrelated or merely later final.
          originalHasNoReply = original.status === 'none';
          params.reply.onRead(original);
          replyOutcome = original.status === 'available' ? original.progress.outcome : undefined;
          publishedDiscussionAnswer = original.status === 'available' && isPublishedWorkflowDiscussionAnswer(original.progress);
          acceptedTurnId = original.status === 'available' && (!replyOutcome || replyOutcome.kind === 'failed' || publishedDiscussionAnswer)
            ? original.progress.acceptedTurnId : undefined;
          if (readPendingSendToolOutcome && original.status === 'available' && original.progress.mode === 'wait'
            && !original.progress.discussion && !original.progress.workflow && original.progress.acceptedTurnId
            && (!replyOutcome || replyOutcome.kind === 'answer' || replyOutcome.kind === 'terminal_no_result')) {
            const pendingSendOutcome = await readPendingSendToolOutcome(original.progress.acceptedTurnId).catch(error => {
              if (replyOutcome) return null;
              throw error;
            });
            if (pendingSendOutcome) return pendingSendOutcome;
          }
          if (params.sidechainId && acceptedTurnId && !replyOutcome) {
            const marker = await findTranscriptEncryptedMessageByLocalId({ ...params, localId: `${acceptedTurnId}:task_complete` });
            if (marker?.sidechainId === params.sidechainId && marker.seq > params.materializedSeq
              && marker.messageRole === 'event') {
              const content = decryptTranscriptRowContent({ content: marker.content, ctx: params.ctx });
              const meta = asRecord(asRecord(content)?.meta);
              const refusals = asRecord(meta?.[EXECUTION_RUN_REPLY_REFUSALS_META_KEY]);
              const turn = createStoredReadSchema(ExecutionRunInputTurnV1Schema).safeParse(meta?.happierExecutionRunInputTurnV1);
              const refusal = turn.success && turn.data.turnId === acceptedTurnId && turn.data.inputIds.includes(params.localId)
                && detectSessionTurnLifecycleEvent(content) === 'task_complete'
                ? readExecutionRunReplyRefusal(refusals?.[params.localId]) : undefined;
              if (refusal) return refusal;
            }
          }
          if (replyOutcome && !('result' in replyOutcome) && replyOutcome.kind !== 'failed' && !publishedDiscussionAnswer) {
            return { kind: 'fulfilled', outcome: replyOutcome };
          }
        }
        if (replyOutcome?.kind === 'failed' && params.sidechainId && acceptedTurnId) {
          // Run turns are recorded in the sidechain. The Session Turn projection owns only the primary Session.
          const runTurn = await readExecutionRunInputTranscriptOutcome({
            ...params, sidechainId: params.sidechainId, acceptedTurnId, deadlineMs: null,
          }).catch(() => null);
          return runTurn && typeof runTurn === 'object' && runTurn.kind === 'failed'
            ? runTurn
            : { kind: 'fulfilled', outcome: replyOutcome };
        }
        // While an obligated reply is still unsettled, neither Session turns nor
        // transcript rows can satisfy this wait; wait for reply progress instead.
        const awaitingUnsettledReply = Boolean(params.reply) && !replyOutcome && !originalHasNoReply && !publishedDiscussionAnswer;
        const replyMessageId = replyOutcome && 'result' in replyOutcome && replyOutcome.result.sessionId === params.sessionId
          ? replyOutcome.result.messageId : undefined;
        const outcome = awaitingUnsettledReply ? { kind: 'missing' } as const : await (replyMessageId
          ? readOriginalReplyAnswer(params, replyMessageId)
          : readAssistantTurnOutcomeAfterCurrentUserTurn({ ...params, ...(acceptedTurnId ? { acceptedTurnId } : {}) })).catch(error => {
          // Failed custody is definitive even when its optional diagnostic is unavailable.
          if (replyOutcome?.kind === 'failed') return { kind: 'missing' } as const;
          throw error;
        });
        // A failed reply has no result reference, but its exact accepted turn
        // still owns the typed cause. Never replace it with a later success.
        if (replyOutcome?.kind === 'failed') {
          return outcome.kind === 'failed' ? outcome : { kind: 'fulfilled', outcome: replyOutcome };
        }
        const checksAnswer = params.answerOfInput !== undefined;
        // Only the row Home names is checked; a scan of later turns can't say which input they answer.
        if ((!params.reply || originalHasNoReply) && outcome.kind !== 'missing' && !(checksAnswer && outcome.kind === 'completed')) return outcome;
        // The named row opened, but it answers something else. Waiting longer can't change that.
        if (checksAnswer && outcome.kind === 'failed') return outcome;
        // A reclaimed Discussion answer already has custody. Its publication
        // reference points outside the Session, so read prose from its accepted turn.
        if (publishedDiscussionAnswer && acceptedTurnId && !checksAnswer
          && outcome.kind === 'completed' && outcome.finalAssistantText !== null) return outcome;
        if (replyOutcome && 'result' in replyOutcome
          && replyOutcome.result.sessionId === params.sessionId
          && outcome.kind === 'completed' && outcome.finalAssistantMessageId === replyOutcome.result.messageId) {
          return replyOutcome.kind === 'cancelled' ? { kind: 'cancelled', message: formatStructuredTurnFailureMessage('cancelled'),
            ...(outcome.finalAssistantText !== null ? { partialText: outcome.finalAssistantText } : {}),
            finalAssistantMessageId: outcome.finalAssistantMessageId, ...(outcome.usage ? { usage: outcome.usage } : {}) } : outcome;
        }
      } catch (error) {
        if (params.reply && isReplyWaitSignInRefusal(error)) throw error;
        // An unavailable transcript is not completion. Reobserve on change or reconnect.
      }
      if (!(await events.waitForChange(revision, params))) break;
    }
    return { kind: 'missing' };
  } finally {
    if (ownsEvents) await events.close();
    else events.setHandlers({});
  }
}

/** One nonblocking read of an original input; unavailable proof never means completion. */
export async function readSessionInputResult(params: Readonly<{
  credentials: StoredCredentials; serverId?: string; idOrPrefix: string; localId: string;
  projection?: 'reply';
  callerPluginId?: string; signal?: AbortSignal; resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
  exactSessionMaterial?: Parameters<typeof resolveSessionTransportContext>[0]['exactSessionMaterial'];
}>): Promise<SessionInputResultGetResultV1> {
  const { credentials, signal, resolveAuthorizationHeaders } = params;
  const address = (sessionId: string) => ({ serverId: params.serverId ?? configuration.activeServerId, sessionId });
  const common = { ...(signal ? { signal } : {}), ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}) };
  return readInputResult(params, {
    resolveSession: async needsTranscript => {
      if (!needsTranscript) {
        const target = await resolveSessionIdOrPrefix({ ...params, reason: 'session-query' });
        return target.ok ? { ok: true, address: address(target.sessionId) }
          : { ok: false, code: target.code, ...(target.candidates ? { candidates: target.candidates } : {}) };
      }
      const target = await resolveSessionTransportContext({ ...params, reason: 'session-query' });
      return target.ok ? { ok: true, address: address(target.sessionId),
        transcript: assistantTurnTranscript({ token: credentials.token, sessionId: target.sessionId, ctx: target.ctx, ...common }) }
        : { ok: false, code: target.code, ...(target.candidates ? { candidates: target.candidates } : {}) };
    },
    readOriginal: (sessionId, localId) => findTranscriptEncryptedMessageByLocalIdV2({
      serverUrl: resolveServerHttpBaseUrl(), token: credentials.token, sessionId, localId, ...common,
    }),
    readReply: (sessionId, localId) => readOriginalReply({ credentials, sessionId, localId, ...common }),
  });
}

type ExecutionRunInputTurnOutcome = 'active' | 'completed' | AssistantTurnFailure;

/**
 * Reads one admitted input's exact retained-runtime turn state from the run's
 * public projection. The projection exposes only the current occurrence's
 * current/last native turn witness, so a terminal state on a turn whose
 * `inputIds` contain this exact localId is settle evidence; a sibling turn's
 * terminal state (or the run's generic status) is never evidence for this
 * input and returns null.
 */
function readExecutionRunInputTurnOutcome(params: Readonly<{
  run: ExecutionRunPublicState;
  localId: string;
}>): ExecutionRunInputTurnOutcome | null {
  const current = params.run.inputTurns?.current;
  const last = params.run.inputTurns?.last;
  const turn = current?.inputIds.includes(params.localId) ? current
    : last?.inputIds.includes(params.localId) ? last : null;
  if (!turn) return null;
  if (turn.state === 'failed') {
    return {
      kind: 'failed', message: 'Execution Run turn failed',
      ...(turn.error?.runtimeIssueV1 ? { runtimeIssueV1: turn.error.runtimeIssueV1 } : {}),
    };
  }
  if (turn.state === 'cancelled') return { kind: 'cancelled', message: 'Execution Run turn cancelled' };
  return turn.state;
}

async function readExecutionRunInputTranscriptOutcome(params: Readonly<{
  token: string;
  sessionId: string;
  localId: string;
  sidechainId: string;
  acceptedTurnId: string | null;
  materializedSeq: number;
  ctx: Readonly<{
    encryptionKey: Uint8Array;
    encryptionVariant: 'legacy' | 'dataKey';
  }> | null;
  deadlineMs: number | null;
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>): Promise<ExecutionRunInputTurnOutcome | null> {
  let afterSeq = Math.max(0, Math.trunc(params.materializedSeq) - 1);
  while (true) {
    if (params.signal?.aborted) return null;
    const remainingMs = params.deadlineMs === null ? null : params.deadlineMs - Date.now();
    if (remainingMs !== null && remainingMs <= 0) return null;
    const rows = await fetchEncryptedTranscriptPageAfterSeq({
      token: params.token,
      sessionId: params.sessionId,
      afterSeq,
      limit: ASSISTANT_TURN_SCAN_PAGE_LIMIT,
      sidechainId: params.sidechainId,
      ...(remainingMs === null ? {} : { timeoutMs: Math.max(1, Math.trunc(remainingMs)) }),
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });
    const orderedRows = [...rows].sort((left, right) => left.seq - right.seq);
    for (const row of orderedRows) {
      if (row.seq <= params.materializedSeq) continue;
      const decrypted = decryptTranscriptRowContent({ content: row.content, ctx: params.ctx });
      const decoded = decodeTranscriptBody(decrypted);
      if (decoded?.sidechainId !== params.sidechainId) continue;
      const record = asRecord(decrypted);
      const meta = asRecord(record?.meta);
      const inputTurn = createStoredReadSchema(ExecutionRunInputTurnV1Schema).safeParse(meta?.happierExecutionRunInputTurnV1);
      if (!inputTurn.success || !inputTurn.data.inputIds.includes(params.localId)) continue;
      if (params.acceptedTurnId !== null && inputTurn.data.turnId !== params.acceptedTurnId) continue;
      const failure = readAssistantTurnFailure(decrypted);
      if (failure) return failure;
      // Streaming text carries the current (active) input identity too. It is
      // not terminal unless the owner marks completion or emits task_complete.
      if (isAssistantTurnCompletionProof(decrypted)
        && (inputTurn.data.state === 'completed' || detectSessionTurnLifecycleEvent(decrypted) === 'task_complete')) {
        return 'completed';
      }
    }
    if (orderedRows.length < ASSISTANT_TURN_SCAN_PAGE_LIMIT) return null;
    const lastSeq = orderedRows[orderedRows.length - 1]?.seq;
    if (!Number.isSafeInteger(lastSeq) || (lastSeq ?? 0) <= afterSeq) return null;
    afterSeq = lastSeq!;
  }
}

/** The target Run's own public state, or null while it cannot be read. */
async function readTargetExecutionRun(params: Readonly<{
  credentials: StoredCredentials;
  crypto: SessionStoredContentCryptoContext;
  sessionId: string;
  runId: string;
  readExecutionRun?: SendSessionMessageParams['readExecutionRun'];
  signal?: AbortSignal;
}>) {
  const request = { sessionId: params.sessionId, ...(params.signal ? { signal: params.signal } : {}) };
  const result = params.readExecutionRun
    ? { ok: true as const, data: await params.readExecutionRun({ ...request, runId: params.runId, crypto: params.crypto }) }
    : await getExecutionRun({ ...params.crypto, ...request, token: params.credentials.token, request: { runId: params.runId } });
  const parsed = result.ok ? ExecutionRunGetResponseSchema.safeParse(result.data) : null;
  return parsed?.success ? parsed.data.run : null;
}

/**
 * Observes one admitted Execution Run input's exact retained-runtime turn by
 * its durable `(sessionId, runId, localId)` identity through the existing run
 * read owner. Completion means that exact turn completed, failed, or was
 * cancelled — never parent-Session idle, a sibling target's queue, or the
 * run's generic terminal status. Missing, unavailable, or unmatchable run
 * evidence is not success: observation waits until the wait budget expires and
 * the caller then reports the existing typed outcome-unknown result. The wait
 * never retries or cancels the admitted input itself.
 */
async function waitForExecutionRunInputTurnOutcome(params: Readonly<{
  credentials: StoredCredentials;
  crypto: SessionStoredContentCryptoContext;
  sessionId: string;
  runId: string;
  localId: string;
  timeoutMs: number;
  readExecutionRun?: SendSessionMessageParams['readExecutionRun'];
  signal?: AbortSignal;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
}>): Promise<Exclude<ExecutionRunInputTurnOutcome, 'active'> | 'observation_cancelled' | Extract<CurrentPromptDeliveryOutcome, { kind: 'blocked' }> | null> {
  const deadlineMs = Date.now() + Math.max(1, Math.trunc(params.timeoutMs));
  // The accepted transcript anchor is shared Session storage, but Pending
  // status is target-scoped. Do not call the main Pending reader here: a
  // nested wait must never borrow main-Session blocked/settled evidence.
  const delivery = await waitForCurrentPromptDelivery({
    token: params.credentials.token,
    sessionId: params.sessionId,
    localId: params.localId,
    recipient: { kind: 'execution_run', runId: params.runId },
    deadlineMs,
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.resolveAuthorizationHeaders
      ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
      : {}),
  }).catch((error: unknown) => {
    if (params.signal?.aborted) return { kind: 'missing' as const };
    throw error;
  });
  if (params.signal?.aborted) return 'observation_cancelled';
  if (delivery.kind === 'blocked') return delivery;
  if (delivery.kind === 'cancelled') return { kind: 'cancelled', message: 'Execution Run turn cancelled' };
  if (delivery.kind !== 'materialized') return null;
  const materialized = delivery.message;
  const events = openSessionEventSource({
    token: params.credentials.token,
    sessionId: params.sessionId,
    executionRun: { runId: params.runId, sidechainId: materialized.sidechainId ?? null },
  });
  try {
    while (true) {
      const revision = events.currentRevision();
      if (params.signal?.aborted) return 'observation_cancelled';
      let turnState: ExecutionRunInputTurnOutcome | null = null;
      try {
        if (params.resolveAuthorizationHeaders && !params.readExecutionRun) {
          turnState = materialized.sidechainId
            ? await readExecutionRunInputTranscriptOutcome({
                token: params.credentials.token,
                sessionId: params.sessionId,
                localId: params.localId,
                sidechainId: materialized.sidechainId,
                acceptedTurnId: null,
                materializedSeq: materialized.seq,
                ctx: params.crypto.ctx,
                deadlineMs,
                ...(params.signal ? { signal: params.signal } : {}),
                resolveAuthorizationHeaders: params.resolveAuthorizationHeaders,
              })
            : null;
        } else {
          const run = await readTargetExecutionRun(params);
          if (run) {
            turnState = readExecutionRunInputTurnOutcome({ run, localId: params.localId });
            if (
              turnState === null
              && materialized.sidechainId === run.sidechainId
            ) {
              turnState = await readExecutionRunInputTranscriptOutcome({
                token: params.credentials.token,
                sessionId: params.sessionId,
                localId: params.localId,
                sidechainId: run.sidechainId,
                acceptedTurnId: null,
                materializedSeq: materialized.seq,
                ctx: params.crypto.ctx,
                deadlineMs,
                ...(params.signal ? { signal: params.signal } : {}),
                ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
              });
            }
          }
        }
      } catch {
        if (params.signal?.aborted) return 'observation_cancelled';
        // Missing run evidence is not success. Re-observe on change or reconnect.
      }
      if (params.signal?.aborted) return 'observation_cancelled';
      if (turnState !== null && turnState !== 'active') return turnState;
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        return null;
      }
      if (!(await events.waitForChange(revision, { deadlineMs, signal: params.signal }))) {
        return params.signal?.aborted ? 'observation_cancelled' : null;
      }
    }
  } finally {
    await events.close();
  }
}

/** Ends a Home-held reply wait with a typed cause the Send result carries unchanged. */
function createHomeReplyWaitEndedError(errorCode: 'session_archived' | 'server_shutdown' | 'reply_wait_unsupported'): Error {
  return Object.assign(new Error(`Session reply wait ended: ${errorCode}`), {
    failureCause: { phase: 'session.message.send', errorClass: 'Error', errorCode, httpStatus: null },
  });
}

/**
 * Change source for an input observed through Home's held reply read. Each wait is one held
 * request; the existing readers re-read and keep every decision. Reading changes nothing, so a
 * lost connection only opens the same read again. Once custody has settled there
 * is no further change to wait for, so the source never re-requests an answered read.
 */
function openHomeReplyWaitEventSource(params: Readonly<{
  credentials: StoredCredentials; sessionId: string; localId: string; onSessionDeleted: () => void;
  resolveAuthorizationHeaders?: ResolveSessionMessageAuthorizationHeaders;
  onAttentionRequired?: (attention: SessionInputAttention) => Promise<void>;
  /** A signed start waits as long as its Agent does, also for a person. An API token's caller is gone with the Home. */
  outlivesHomeRestart: boolean;
}>): SessionEventSource {
  const publishAttention = params.onAttentionRequired && createSessionInputAttentionPublisher(params.onAttentionRequired);
  let knownPendingRequests: SessionMessageReplyKnownPendingRequestsV1 = 'unknown';
  let revision = 0;
  let settled = false;
  const closed = new AbortController();
  return {
    currentRevision: () => revision,
    setWatch: () => {},
    setHandlers: () => {},
    waitForChange: async (observedRevision, wait) => {
      if (revision !== observedRevision) return true;
      if (settled || closed.signal.aborted || wait.signal?.aborted) return false;
      if (wait.deadlineMs !== null && Date.now() >= wait.deadlineMs) return false;
      const deadline = wait.deadlineMs === null ? undefined : AbortSignal.timeout(Math.max(1, wait.deadlineMs - Date.now()));
      const signal = AbortSignal.any([closed.signal, ...(wait.signal ? [wait.signal] : []), ...(deadline ? [deadline] : [])]);
      const { waitForSessionMessageReplySettled } = await import('./sessionMessageReply');
      while (!signal.aborted) {
        let held: Awaited<ReturnType<typeof waitForSessionMessageReplySettled>>;
        try {
          held = await retryHomeOperation({ signal, pollIntervalMs: REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS }, async () => {
            const answer = await waitForSessionMessageReplySettled({ credentials: params.credentials, sessionId: params.sessionId,
              localId: params.localId, signal,
              ...(publishAttention ? { knownPendingRequests } : {}),
              ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}) });
            if (params.outlivesHomeRestart && answer !== 'unsupported' && answer.settled === 'server_shutdown') {
              throw Object.assign(createHomeReplyWaitEndedError(answer.settled), { retryable: true });
            }
            return answer;
          });
        } catch (error) {
          if (signal.aborted) return false;
          throw error;
        }
        if (signal.aborted) return false;
        if (held === 'unsupported') throw createHomeReplyWaitEndedError('reply_wait_unsupported');
        if (held.settled === 'pending_requests_changed') {
          knownPendingRequests = held.pendingRequests;
          await publishAttention?.(knownPendingRequests);
          continue;
        }
        // Pending blocked the queued input: the readers re-read its delivery and decide.
        if (held.settled !== 'delivery_blocked') {
          if (held.settled !== 'reply') throw createHomeReplyWaitEndedError(held.settled);
          settled = true;
          if (held.reply.status === 'unavailable') params.onSessionDeleted();
        }
        revision += 1;
        return true;
      }
      return false;
    },
    close: async () => { closed.abort(); },
  };
}

/**
 * Rejoins one durable input by its stable localId and waits only for that
 * input's terminal transcript evidence. It never enqueues or redispatches a
 * prompt, so callers can safely retry after a daemon restart or wait budget.
 */
export function waitForSessionInputResult(params: WaitForSessionInputResultParams & { observeReply: true }): Promise<WaitForSessionInputReplyResult>;
export function waitForSessionInputResult(params: WaitForSessionInputResultParams): Promise<WaitForSessionInputResult>;
export async function waitForSessionInputResult(params: WaitForSessionInputResultParams): Promise<WaitForSessionInputReplyResult> {
  const serverId = params.serverId ?? configuration.activeServerId;
  const localId = readPendingLocalId(params.localId);
  if (localId === null) {
    return { ok: false, code: 'invalid_local_id' };
  }
  const observation = params.observation;
  const deadlineMs = observation !== undefined
    ? observation.kind === 'absolute_deadline'
      ? observation.deadlineMs
      : observation.kind === 'snapshot' ? observation.atMs
        // Home's held read wakes only at the answer, so nothing tells when the Agent took the input: the time runs from now.
        : params.throughSignedStart && observation.kind === 'after_input' ? Date.now() + observation.timeoutMs : null
    : Date.now() + (Number.isFinite(params.timeoutMs)
        ? Math.max(1, Math.trunc(params.timeoutMs))
        : 1);

  const removed = new AbortController();
  const { signal, dispose } = mergeAbortSignals([params.signal, removed.signal]);
  let events: SessionEventSource | undefined;
  try {
    const sessionTarget = params.resolvedSessionTarget && params.resolvedSessionTarget.sessionId === params.idOrPrefix
      ? params.resolvedSessionTarget
      : await resolveSessionTransportContext({
          reason: 'session-control',
          usage: 'read',
          credentials: params.credentials,
          idOrPrefix: params.idOrPrefix,
          ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
          ...(signal ? { signal } : {}),
          ...(params.serverFeaturesSnapshot ? { serverFeaturesSnapshot: params.serverFeaturesSnapshot } : {}),
        });
    if (!sessionTarget.ok) {
      return {
        ok: false,
        code: sessionTarget.code,
        ...(sessionTarget.candidates ? { candidates: sessionTarget.candidates } : {}),
      };
    }

    const usesHomeReplyWait = params.observeThroughHomeReplyWait || params.throughSignedStart;
    events = usesHomeReplyWait
      ? openHomeReplyWaitEventSource({ credentials: params.credentials, sessionId: sessionTarget.sessionId, localId,
          outlivesHomeRestart: params.throughSignedStart === true,
          onSessionDeleted: () => removed.abort(),
          ...(params.onAttentionRequired ? { onAttentionRequired: params.onAttentionRequired } : {}),
          ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}) })
      : openSessionEventSource({
          token: params.credentials.token,
          sessionId: sessionTarget.sessionId,
          scope: params.scope,
          onSessionDeleted: () => removed.abort(),
          watch: buildPromptDeliveryWatch(sessionTarget.sessionId, localId),
        });
    const deliveryParams = {
      token: params.credentials.token,
      sessionId: sessionTarget.sessionId,
      localId,
      deadlineMs,
      scope: params.scope,
      events,
      ...(params.recipient ? { recipient: params.recipient } : {}),
      ...(params.beforeInputObservation ? { beforeInputObservation: params.beforeInputObservation } : {}),
      ...(signal ? { signal } : {}),
      ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
    };
    const onObservedWorkflowTurn = params.onObservedWorkflowTurn;
    let readWorkflowTurns = false;
    const readTurns = onObservedWorkflowTurn ? async () => {
      const projection = await fetchSessionTurnsProjection(deliveryParams);
      readWorkflowTurns = projection !== null;
      for (const turn of projection?.turns ?? []) {
        if (isWorkflowSessionTurnForInput(turn, localId)) onObservedWorkflowTurn(turn.turnId);
      }
      return projection;
    } : undefined;
    // Some original replies settle without reading the turn projection. Use the
    // same metadata read in that case, keeping the already-settled reply intact.
    const observeSettledWorkflowTurn = async () => {
      if (!readWorkflowTurns) await readTurns?.().catch(() => undefined);
    };
    const promptDelivery = params.observeReply
      ? await waitForCurrentPromptDelivery({ ...deliveryParams, replyCredentials: params.credentials })
      : await waitForCurrentPromptDelivery(deliveryParams);
    if (removed.signal.aborted) return { ok: false, code: 'session_not_found' };
    if (params.signal?.aborted) return { ok: false, code: 'cancelled' };
    if (promptDelivery.kind === 'rejected') return { ok: false, code: promptDelivery.code };
    if (promptDelivery.kind === 'fulfilled') {
      await observeSettledWorkflowTurn();
      return { ok: true, sessionId: sessionTarget.sessionId, localId,
        result: promptDelivery, replyOutcome: promptDelivery.outcome };
    }
    if (promptDelivery.kind === 'cancelled') {
      return { ok: true, sessionId: sessionTarget.sessionId, localId,
        result: { kind: 'cancelled', message: formatStructuredTurnFailureMessage('cancelled') } };
    }
    if (promptDelivery.kind === 'blocked') {
      const { result, sendResult } = projectBlockedPromptDelivery(promptDelivery, localId);
      return {
        ok: true,
        sessionId: sessionTarget.sessionId,
        localId,
        // A definitive Home publication refusal settles this observation even
        // though it cannot establish what the native Agent did with the input.
        result,
        ...(params.observeReply ? sendResult.settlementResult
          ? { blockedSend: sendResult } : { blockedReason: promptDelivery.reason } : {}),
      };
    }
    if (promptDelivery.kind === 'missing') {
      if (observation?.kind !== 'snapshot' && params.scope === 'user' && deadlineMs !== null && Date.now() >= deadlineMs) {
        return { ok: false, code: 'session_reply_timeout' };
      }
      return {
        ok: true,
        sessionId: sessionTarget.sessionId,
        localId,
        result: { kind: 'pending' },
      };
    }

    await params.onInputMaterialized?.(promptDelivery.message.createdAt);
    const acceptedDeadlineMs = observation?.kind === 'after_input' && !params.throughSignedStart
      ? promptDelivery.message.createdAt + observation.timeoutMs : deadlineMs;

    const completionParams = {
      token: params.credentials.token,
      sessionId: sessionTarget.sessionId,
      localId,
      materializedSeq: promptDelivery.message.seq,
      materializedContent: promptDelivery.message.content,
      ...(params.observeReply && promptDelivery.message.sidechainId ? { sidechainId: promptDelivery.message.sidechainId } : {}),
      ctx: sessionTarget.ctx,
      ...(params.throughSignedStart ? { answerOfInput: localId } : {}),
      deadlineMs: acceptedDeadlineMs,
      scope: params.scope,
      events,
      ...(readTurns ? { readTurns } : {}),
      serverFeaturesSnapshot: params.serverFeaturesSnapshot,
      ...(params.onAttentionRequired && !usesHomeReplyWait ? { onAttentionRequired: params.onAttentionRequired } : {}),
      ...(signal ? { signal } : {}),
      ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
    };
    let originalReply: Awaited<ReturnType<typeof readOriginalReply>> | undefined;
    const outcome = params.observeReply
      ? await waitForAssistantCompletionAfterCurrentUserTurn({ ...completionParams,
          reply: { credentials: params.credentials, observePendingSendToolOutcome: params.observePendingSendToolOutcome,
            onRead: value => { originalReply = value; } } })
      : await waitForAssistantCompletionAfterCurrentUserTurn(completionParams);
    if (removed.signal.aborted) return { ok: false, code: 'session_not_found' };
    if ('ok' in outcome) return { ok: false, code: outcome.error };
    if (outcome.kind !== 'missing') await observeSettledWorkflowTurn();
    const replyOutcome = originalReply?.status === 'available' ? originalReply.progress.outcome : undefined;
    if (outcome.kind === 'missing') {
      if (params.signal?.aborted) return { ok: false, code: 'cancelled' };
      const awaitingReply = originalReply?.status === 'available' && !replyOutcome;
      if (observation?.kind !== 'snapshot' && (awaitingReply || params.scope === 'user')
        && acceptedDeadlineMs !== null && Date.now() >= acceptedDeadlineMs) {
        return { ok: false, code: 'session_reply_timeout' };
      }
    }
    return {
      ok: true,
      sessionId: sessionTarget.sessionId,
      localId,
      inputMessageRef: SessionMessageRefV1Schema.parse({ kind: 'session',
        session: { serverId, sessionId: sessionTarget.sessionId }, messageId: promptDelivery.message.id }),
      ...(originalReply?.status === 'none' ? { replyObservation: 'no_obligation' as const } : {}),
      ...(replyOutcome ? { replyOutcome } : {}),
      ...(outcome.kind === 'pending_send_tool' ? { pendingSendToolOutcome: outcome.outcome } : {}),
      result: outcome.kind === 'fulfilled' ? outcome
        : resultFromAssistantTurnOutcome(outcome.kind === 'pending_send_tool' ? { kind: 'missing' } : outcome,
          { serverId, sessionId: sessionTarget.sessionId }),
    };
  } catch (error) {
    if (removed.signal.aborted) return { ok: false, code: 'session_not_found' };
    if (params.signal?.aborted) return { ok: false, code: 'cancelled' };
    if (parseActionExecuteFailure(error)) throw error;
    return { ok: false, code: params.observeReply && isReplyWaitSignInRefusal(error) ? 'not_authenticated' : 'result_read_failed',
      failureCause: projectActionFailureCauseV1(error, 'session.message.send') };
  } finally {
    dispose();
    await events?.close();
  }
}

/** The Home answered that the Session's computer is off. Only a message waits for it. */
function isOfflineRefusal(refusal: Readonly<{ details?: unknown }>): boolean {
  return MachineAvailabilityDiagnosticV1Schema.safeParse(refusal.details).data?.reason === 'machine_offline';
}

/** The own computer a sender's proof names. Without it the message still goes out, unproven, as in the App. */
async function resolveOwnAccountPendingWakeTarget(params: Readonly<{
  credentials: StoredCredentials; accountId: string; sessionId: string; machineId: unknown; homeId: string | null | undefined; signal?: AbortSignal;
}>): Promise<Parameters<typeof buildPendingSessionWakeBindingV1>[0]['target'] | null> {
  const { accountId, sessionId, machineId, homeId } = params;
  if (!homeId || typeof machineId !== 'string' || !machineId) return null;
  const { listCurrentAccountMachines } = await import('@/api/machine/resolveCurrentAccountMachineTarget');
  // The full row: Home's host facts don't name the installation.
  const [machine] = await listCurrentAccountMachines({ token: params.credentials.token, credentials: params.credentials,
    machineIds: [machineId], ...(params.signal ? { signal: params.signal } : {}) }).catch(() => []);
  return machine?.installationId && machine.access?.custodian.accountId === accountId
    ? { homeId, accountId, sessionId, machineId, installationId: machine.installationId } : null;
}

export function sendSessionMessage(
  params: SendProtectedSessionMessageParams,
): Promise<SendProtectedSessionMessageResult>;
export function sendSessionMessage(
  params: SendSessionMessageParams,
): Promise<SendSessionMessageResult>;
export async function sendSessionMessage(
  params: SendSessionMessageParams,
): Promise<SendSessionMessageResult> {
  const cancelledAtStart = cancelledBeforeAdmission(params.signal, params.inputAdmission !== undefined);
  if (cancelledAtStart) return cancelledAtStart;
  let sessionTarget: ResolveSessionTransportContextResult<AccountEncryptionCurrentnessResponse | null>;
  try {
    sessionTarget = params.signedStartSession ? resolveSignedStartTarget(params.signedStartSession) : await resolveSessionTransportContext({
      reason: 'session-control',
      credentials: params.credentials,
      idOrPrefix: params.idOrPrefix,
      ...(params.expectedSessionAddress ? { expectedSessionAddress: params.expectedSessionAddress } : {}),
      ...(params.exactSessionMaterial ? { exactSessionMaterial: params.exactSessionMaterial } : {}),
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
      ...(params.serverFeaturesSnapshot ? { serverFeaturesSnapshot: params.serverFeaturesSnapshot } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
    });
  } catch (error) {
    const cancelled = cancelledBeforeAdmission(params.signal, params.inputAdmission !== undefined);
    if (cancelled) return cancelled;
    if (error instanceof SignedHomeAuthorizationHttpError && error.failure.failureCause?.errorCode === 'session_access_forbidden') {
      // The Agent's sign-in is fine: its person may read this Session, but not write to it.
      return { ok: false, code: 'admission_rejected', admissionResult: { status: 'rejected', code: 'session_access_forbidden', failureCause: {
        phase: 'session.message.send', errorClass: 'Error', errorCode: 'session_access_forbidden', nativeErrorReason: 'session_shared_view_only', httpStatus: null } } };
    }
    const asked = params.callerInputAuthorization?.binding;
    if (error instanceof SignedHomeAuthorizationHttpError && error.authorizationRefusal === 'original_target'
      && asked && asked.accountId !== asked.custodianAccountId) {
      // Home lets another person's Agent reach only Sessions on the computer that signs for it.
      throw createActionExecuteFailureError({ ...error.failure, error: 'Nothing was sent. On somebody else\u2019s computer, an Agent can message only Sessions that run on that same computer. Send it from your App.' });
    }
    throw error;
  }
  const cancelledAfterResolution = cancelledBeforeAdmission(params.signal, params.inputAdmission !== undefined);
  if (cancelledAfterResolution) return cancelledAfterResolution;
  if (!sessionTarget.ok) {
    return {
      ok: false,
      code: sessionTarget.code,
      ...(sessionTarget.candidates ? { candidates: sessionTarget.candidates } : {}),
      ...(params.inputAdmission
        ? { admissionResult: rejectedProtectedInputBeforeAdmission(sessionTarget.code, 'session.message.target_lookup') }
        : {}),
    };
  }
  const { accountEncryptionCurrentness } = sessionTarget;
  if (accountEncryptionCurrentness) params.onResolvedSessionTarget?.({ ...sessionTarget, accountEncryptionCurrentness });
  const sessionId = sessionTarget.sessionId;
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    throw new Error('Resolved session transport context is missing session id');
  }
  const archivedAt = (sessionTarget.rawSession as { archivedAt?: unknown }).archivedAt;
  if (archivedAt !== null && archivedAt !== undefined) {
    return {
      ok: false,
      code: 'session_archived',
      ...(params.inputAdmission
        ? { admissionResult: rejectedProtectedInputBeforeAdmission('session_archived', 'session.message.target_lookup') }
        : {}),
    };
  }
  if (params.localId !== undefined && readPendingLocalId(params.localId) === null) {
    throw new Error('Pending localId must not be blank');
  }
  let localId = readPendingLocalId(params.localId) ?? randomUUID();
  const recipient = params.recipient === undefined
    ? undefined : normalizeParticipantRecipientRoutingIdentityV1(params.recipient);
  const executionRunRecipient = recipient?.kind === 'execution_run' ? recipient : undefined;
  const nextTurnNote = params.informationDelivery === 'file_review_note' ? FILE_REVIEW_NOTE_KIND : undefined;
  if (nextTurnNote && (executionRunRecipient || !readFileReviewNoteV1(params.messageMeta))) {
    return { ok: false, code: 'unsupported', message: 'Invalid file review note' };
  }
  let serverFeaturesSnapshot = params.serverFeaturesSnapshot;
  const readServerFeatures = async () => {
    serverFeaturesSnapshot ??= await fetchServerFeaturesSnapshot({
      serverUrl: resolveServerHttpBaseUrl(), token: params.credentials.token, timeoutMs: params.timeoutMs,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
    });
    return serverFeaturesSnapshot;
  };
  if (nextTurnNote) {
    const snapshot = await readServerFeatures();
    if (snapshot.status !== 'ready'
      || (snapshot.features.capabilities.session.pendingInput?.protocolVersion ?? 0) < PENDING_INPUT_PROTOCOL_VERSION_V5) {
      return { ok: false, code: 'unsupported', message: 'File review notes require current Pending input support' };
    }
  }
  const participantMeta = params.messageMeta?.happier;
  if (!executionRunRecipient && (recipient !== undefined || participantMeta !== null
    && typeof participantMeta === 'object' && 'kind' in participantMeta
    && participantMeta.kind === 'participant_message.v1')) {
    // Native Session input has no team-recipient transport. Metadata cannot
    // turn that route into primary input; exact Run input uses its own Pending target.
    return {
      ok: false,
      code: 'unsupported',
      message: 'This runtime does not support the selected native recipient',
      admissionResult: rejectedProtectedInputBeforeAdmission('unsupported'),
    };
  }
  if (executionRunRecipient) {
    if (params.pendingAdmissionMode) {
      return { ok: false, code: 'admission_rejected', admissionResult: { status: 'rejected', code: 'session_input_invalid' } };
    }
  }
  const usesScopedSessionKey = params.exactSessionMaterial?.proof === 'stored_metadata';
  // No step is named here: the Session's key was opened above, and for an encrypted guest's Run only
  // a Session of that Run has a key that follows from the Run key.
  // A stopped Session's own computer can open them for a limited token whose call it has proven.
  const ownerCredentials = !usesScopedSessionKey ? params.credentials
    : sessionTarget.rawSession.active !== true ? params.provenSenderCredentials : undefined;
  const decryptedMetadata = !ownerCredentials || !(accountEncryptionCurrentness || ownerCredentials.heldWorkflowRun) ? null : await readSessionOwnerMetadata({
    credentials: ownerCredentials,
    sessionId,
    rawSession: sessionTarget.rawSession,
    accountEncryptionMode: accountEncryptionCurrentness?.mode ?? sessionTarget.mode,
    ...(sessionTarget.ctx ? { ctx: sessionTarget.ctx } : {}),
  });
  // A conversation begun outside Happier receives Agent-visible input only after
  // External Sessions takeover. This is the canonical pre-admission refusal for every
  // caller — plugin `sessions.current.send`, `session.message.send`, CLI/MCP
  // send, and contributed Actions — so admission happens at this owner rather
  // than as a per-Action UI gate. Unlinked inactive sessions keep the
  // canonical enqueue-then-resume behavior below.
  if (sessionTarget.rawSession.active !== true) {
    // A scoped Session key cannot supply the private owner facts required to wake this Session.
    if (usesScopedSessionKey && !decryptedMetadata) {
      throw createActionExecuteFailureError(apiTokenEncryptionAccessRequired());
    }
    if (isExternalSessionTakeoverRequiredV1(
      decryptedMetadata && typeof decryptedMetadata === 'object' && !Array.isArray(decryptedMetadata)
        ? decryptedMetadata
        : {},
    )) {
      return {
        ok: false,
        code: 'takeover_required',
        message: 'This session is linked to an external agent; complete External Sessions takeover before sending input',
        ...(params.inputAdmission
          ? { admissionResult: rejectedProtectedInputBeforeAdmission('takeover_required', 'session.message.target_takeover') }
          : {}),
      };
    }
  }
  const originalAdmission = params.inputAdmission ?? (params.replyIntent ? buildTrustedHostSessionInputAdmissionV1('cli') : undefined);
  let protectedAdmission: NonNullable<typeof originalAdmission> | null;
  try {
    protectedAdmission = originalAdmission ? {
      provenance: SessionMessageProvenanceSchema.parse(originalAdmission.provenance),
      request: SessionInputRequestSchema.parse({ ...originalAdmission.request,
        ...(params.replyIntent ? { replyIntent: params.replyIntent } : {}) }),
    } : null;
  } catch {
    return { ok: false, code: 'admission_rejected', admissionResult: { status: 'rejected', code: 'session_input_invalid' } };
  }
  const sessionRole = readSessionAccessProjectionRoleV1(sessionTarget.rawSession);
  const agentRequest = readAgentRequestToSharedSession(sessionTarget.rawSession, protectedAdmission?.request);
  if (agentRequest?.replyIntent?.mode === 'return') {
    // A later answer goes to the Session that asked, and this message can't name it.
    return { ok: false, code: 'session_reply_return_unavailable',
      message: 'Nothing was sent. A Session of another person can\u2019t send its answer back later. Ask again with reply "wait".' };
  }
  if (agentRequest) {
    const admission = buildTrustedHostSessionInputAdmissionV1(agentRequest.producer === 'happierMcp' ? 'mcp' : 'agent',
      undefined, agentRequest.permission.requestedPermissionCeiling);
    protectedAdmission = { ...admission, request: { ...admission.request,
      ...(agentRequest.replyIntent ? { replyIntent: agentRequest.replyIntent } : {}) } };
  }
  const usesAccountPending = protectedAdmission?.request.v === 1 && protectedAdmission.request.caller?.kind === 'host'
    && (params.waitsAtHome || !params.targetMachineId
      && (agentRequest !== null || params.executionAuthority !== 'account_automation' && !params.callerInputAuthorization))
    && supportsAccountPendingForCliSessionInput({
      request: protectedAdmission.request, wait: params.wait, recipient,
      ...(params.waitsAtHome ? {}
        : { cliSession: { role: sessionRole, pairedTerminal: sessionRole === 'owner' && isMachineCliSignIn(params.credentials) } }),
      structuredInput: params.messageMeta?.[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1],
    });
  const usesSharedAccountPending = usesAccountPending && sessionRole === 'recipient';
  const requiresMachineAdmission = !usesAccountPending && requiresMachineAdmissionForSessionInput({
    request: protectedAdmission?.request ?? null,
    mode: sessionTarget.mode,
    ...(params.callerInputAuthorization ? { callerInputAuthorization: params.callerInputAuthorization } : {}),
  });
  // The computer's connection acts for its own Account. Without a signed start only this answer of Home names the person.
  if (requiresMachineAdmission && !params.callerInputAuthorization
    && sessionTarget.rawSession.effectiveAccess?.capabilities.submitAgentInput === false) {
    return { ok: false, code: 'admission_rejected', admissionResult: { status: 'rejected', code: 'session_access_forbidden' } };
  }
  if (params.recovery && (!requiresMachineAdmission || executionRunRecipient)) {
    return { ok: false, code: 'admission_rejected', admissionResult: { status: 'rejected', code: 'session_input_invalid' } };
  }
  const hostOnboarding = protectedAdmission?.request.v === 1
    && protectedAdmission.request.producer === 'hostOnboarding';
  if (requiresMachineAdmission
    && protectedAdmission?.request.v === 1
    && (protectedAdmission.request.producer === 'cli' || protectedAdmission.request.producer === 'happierApp'
      || protectedAdmission.request.producer === 'voiceInput'
      // Only a Send from the plugin's own active UI, or an Action the person confirmed, carries present-user execution.
      || (protectedAdmission.request.producer === 'pluginSession' && params.executionAuthority === 'present_user'
        && !protectedAdmission.request.actionRequestAttributionV1)
      || (protectedAdmission.request.producer === 'sessionAction' && params.executionAuthority === 'present_user'
        && protectedAdmission.request.caller?.kind === 'host' && !protectedAdmission.request.sourceSession
        && !protectedAdmission.request.actionRequestAttributionV1))) {
    // The preceding Home reads authenticate this credential. A routed send also
    // retains Home's admitted Account binding; the Machine custodian is never
    // the requester. This includes UI/voice first input handed off by Session
    // creation, including present-person RPC creation, whose encrypted content
    // also requires Machine admission. Automatic host Actions cannot establish
    // a new human requester from the host's credential.
    // Paired terminals retain that Account identity without
    // upgrading their automation authority; API-token roots do not establish it.
    const credentialAccountId = readAccountIdFromToken(params.credentials.token);
    const callerInputAuthorization = params.callerInputAuthorization;
    const binding = callerInputAuthorization?.binding;
    const accountId = binding ? readAuthenticatedActionRequesterAccountIdV1(binding) : credentialAccountId;
    const serverId = binding?.serverIdentityId ?? (params.serverIdentityId === undefined
      ? readServerIdentityIdFromFeaturesSnapshot(accountId ? await readServerFeatures() : serverFeaturesSnapshot) : params.serverIdentityId);
    if (accountId && serverId === undefined) return { ok: false, code: 'authority_unavailable',
      admissionResult: { status: 'outcomeUnknown', localId, code: 'authority_unavailable' } };
    const attribution = accountId && serverId ? materializeActionRequestAttributionV1({
      requestRef: localId, requester: { serverId, accountId }, persona: { serverId, sessionId }, origin: null,
    }) : undefined;
    const callerDiffersFromInstalledAccount = binding && credentialAccountId && binding.accountId !== credentialAccountId;
    const installedRestrictedStartCustody = callerDiffersFromInstalledAccount && callerInputAuthorization
      && binding?.verifiedPresentSessionSpawnCreationTag
      && binding.custodianAccountId === credentialAccountId
      && matchesInstalledRestrictedSpawnScope(readRestrictedMachineCredentialScope(params.credentials.token), callerInputAuthorization);
    if (callerDiffersFromInstalledAccount && !installedRestrictedStartCustody
      || protectedAdmission.request.actionRequestAttributionV1 && (!attribution
        || !sameStrictJsonValue(protectedAdmission.request.actionRequestAttributionV1, attribution))) {
      return { ok: false, code: 'admission_rejected',
        admissionResult: { status: 'rejected', code: 'session_input_untrusted_assertion' } };
    }
    if (attribution) protectedAdmission = { ...protectedAdmission,
      request: { ...protectedAdmission.request, actionRequestAttributionV1: attribution } };
  }
  const replyIntent = protectedAdmission?.request.replyIntent;
  if (replyIntent) {
    const { readSessionMessageReplyCapability } = await import('./sessionMessageReply');
    const capability = await readSessionMessageReplyCapability({ credentials: params.credentials, sessionId,
      ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
      ...(params.signal ? { signal: params.signal } : {}) });
    const cancelled = cancelledBeforeAdmission(params.signal, protectedAdmission !== null);
    if (cancelled) return cancelled;
    if (capability === 'unavailable') return { ok: false, code: 'authority_unavailable',
      admissionResult: { status: 'outcomeUnknown', localId, code: 'session_input_reply_capability_unavailable' } };
    if (capability === 'unsupported') return { ok: false, code: 'unsupported',
        admissionResult: { status: 'rejected', code: 'session_input_target_update_required' } };
  }
  const replyAdmission = replyIntent ? { ...replyIntent,
    ...(protectedAdmission?.request.discussionAddressing
      ? { discussion: protectedAdmission.request.discussionAddressing } : {}),
    ...(protectedAdmission?.request.v === 2
      ? { workflow: protectedAdmission.request.workflow } : {}),
    ...(protectedAdmission?.request.actionRequestAttributionV1
      ? { actionRequestAttributionV1: protectedAdmission.request.actionRequestAttributionV1 } : {}),
    ...(protectedAdmission?.request.sourceSession ? { sourceSession: protectedAdmission.request.sourceSession } : {}) } : undefined;
  // Completed returns carry an actual protected sender without inventing a live
  // causal turn. Display-only answer attribution never selects receiver policy.
  const senderSessionId = protectedAdmission ? readSessionInputSenderSessionIdV1(protectedAdmission.request) : undefined;
  const discussionAddressing = protectedAdmission?.request.discussionAddressing;
  const informationDelivery = params.informationDelivery !== undefined;
  // Exact Execution Runs retain their own lifecycle and turn availability.
  const receiverControlled = executionRunRecipient === undefined
    && (informationDelivery || senderSessionId !== undefined || discussionAddressing !== undefined);
  if (receiverControlled && params.requestedAction?.kind === 'steer_now') {
    // Receiver-controlled delivery may wait for a new turn. An exact steer cannot.
    return { ok: false, code: 'admission_rejected', admissionResult: {
      status: 'rejected', code: 'session_input_invalid', effectAttempted: false,
      failureCause: { phase: 'session.message.send', errorClass: 'UnknownThrownValue', errorCode: 'unsupported_action',
        nativeErrorCode: 'steering_unavailable', httpStatus: null },
    } };
  }
  const followOriginal = protectedAdmission?.request.v === 1
    && (discussionAddressing !== undefined || protectedAdmission.request.followDeliveryV1 !== undefined);
  let receiverPolicyAvailable = true;
  if (senderSessionId || discussionAddressing) {
    const scopes = await readSessionDeliveryMutedScopes({
      receiver: { kind: 'session', sessionId }, token: params.credentials.token,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders ? { authorizeRequest: params.resolveAuthorizationHeaders } : {}),
    });
    // A source runtime need not have access to the receiver's private scopes.
    // It can still create original Pending custody, but cannot wake from an
    // unknown policy. The target owner rechecks after opening protected input.
    receiverPolicyAvailable = scopes !== null;
    if (!followOriginal && scopes !== null && isFollowDeliveryMutedV1(scopes, { ...(senderSessionId ? { senderSessionId } : {}),
      source: discussionAddressing ? { kind: 'discussion', discussionId: discussionAddressing.discussionId }
        : { kind: 'session', sessionId: senderSessionId! } })) {
      return { ok: true, sessionId, localId, waited: false, suppressed: true,
        receiverDelivery: { disposition: 'drop', reason: 'muted' },
        admissionResult: { status: 'rejected', code: 'session_input_muted' } };
    }
  }
  // CLI admission adds immutable authority without changing the ordinary
  // human-send contract: absent overrides still inherit the target defaults.
  const shouldProjectTargetDefaults = !usesScopedSessionKey
    && (protectedAdmission === null || protectedAdmission.request.producer === 'cli')
    && executionRunRecipient === undefined;
  const hasExplicitPermissionMode = typeof params.permissionModeOverride === 'string'
    && params.permissionModeOverride.trim().length > 0;
  const hasExplicitModelSelection = params.modelSelectionInput !== undefined
    || params.modelOverride !== undefined;
  const permissionIntent = shouldProjectTargetDefaults || hasExplicitPermissionMode
    ? resolvePermissionIntent({
        permissionModeOverride: params.permissionModeOverride,
        decryptedMetadata,
      })
    : null;
  const modelResolution = shouldProjectTargetDefaults || hasExplicitModelSelection
    ? resolveSessionMessageModel({
        metadata: decryptedMetadata,
        sessionActive: sessionTarget.rawSession.active === true,
        ...(params.modelSelectionInput !== undefined
          ? { modelSelectionInput: params.modelSelectionInput }
          : params.modelOverride !== undefined
            ? { legacyModelOverride: params.modelOverride }
            : {}),
        // A structured override under a caller-supplied localId is part of one
        // retryable transport identity. Keep that authored payload stable;
        // sends whose identity is minted here retain a meaningful timestamp.
        nowMs: params.modelSelectionUpdatedAt ?? (params.localId !== undefined && params.modelSelectionInput !== undefined
          ? 0
          : Date.now()),
      })
    : { modelId: '', selection: null };
  if (params.modelInputConstraints && !isModelRefGrantedByConstraintsV1(
    params.modelInputConstraints, modelResolution.selection?.ref ?? 'automatic',
  )) return { ok: false, code: 'credential_scope_denied' };
  const callerMeta = stripSessionInputProtectedMeta(sanitizeSessionInputForgeEvidenceMetaV1(params.messageMeta ?? {}));
  delete callerMeta[SESSION_MESSAGE_PROVENANCE_META_KEY];
  const baseMeta = {
    ...callerMeta,
    // Important: `source: 'cli'` is reserved for CLI-authored transcript traffic that
    // the running agent runtime should treat as "self-sent" (e.g. local provider echoes).
    // A `happier session send` prompt is user intent and must be delivered to the runtime
    // queue even when it is committed by the daemon via session RPC.
    source: 'ui',
    ...(permissionIntent ? { permissionMode: permissionIntent } : {}),
    ...(modelResolution.modelId ? { model: modelResolution.modelId } : {}),
    ...(shouldProjectTargetDefaults && !params.modelInputConstraints ? readSessionMessageChoices(decryptedMetadata) : {}),
  } as const;
  const inputRecord = protectedAdmission
    ? buildProtectedSessionInputTextRecordV1({ text: params.message, admission: protectedAdmission, meta: baseMeta })
    : { role: 'user', content: { type: 'text', text: params.message }, meta: { ...baseMeta, sentFrom: 'cli' } } as const;
  const record = {
    ...inputRecord,
    meta: withParticipantRecipientV1(modelResolution.selection
      ? withSessionMessageModelSelectionV1(inputRecord.meta, modelResolution.selection)
      : inputRecord.meta, recipient),
  } as const;

  const explicitSessionSend = executionRunRecipient === undefined && params.explicitMessageSend === true;
  const stop = !receiverControlled && !explicitSessionSend ? null
    : params.targetRunsHere ? params.targetRunsHere.stoppedByPerson ? { managerSessionId: undefined } : null
    : readSessionExplicitStopV1FromMetadata(decryptedMetadata);
  const explicitSendHasHold = explicitSessionSend && stop !== null && !('status' in stop);
  const crossesStopHold = explicitSendHasHold && params.executionAuthority === 'present_user';
  const heldExplicitSend = explicitSendHasHold && !crossesStopHold;
  const activity = receiverControlled ? detectSessionTurnActivityFromProjection(sessionTarget.rawSession) : null;
  const receiverDelivery = receiverControlled ? resolveSessionReceiverDeliveryV1({
    facts: {
      archived: false,
      explicitStop: stop === null || crossesStopHold ? 'clear' : 'status' in stop ? 'unavailable' : 'held',
      // An inactive runtime needs an exact-machine resume attempt. Its success
      // is not inferred from this projection; the existing resume owner decides.
      availability: !receiverPolicyAvailable ? 'unavailable' : sessionTarget.rawSession.active !== true ? 'idle'
        : activity === null ? 'unavailable' : activity.turnInFlight ? 'busy' : 'idle',
      // Transport resolution already opened current mode/key material; the
      // exact sender's mute policy was checked above. Root check-in authority
      // is rechecked by protected Pending admission immediately before effect.
      sourceMaterial: 'available', muted: false, exchange: 'open',
    },
    intent: nextTurnNote || params.resumeInactiveSession === false ? 'next_turn' : 'wake',
    returnedAnswer: params.informationDelivery === 'returned_answer',
  }) : undefined;
  const messageStartsInactiveSession = executionRunRecipient === undefined
    && sessionTarget.rawSession.active !== true
    && params.resumeInactiveSession !== false
    && !heldExplicitSend
    && (receiverDelivery === undefined || receiverDelivery.disposition === 'wake');
  // Home owns activation for shared Account Pending input: a guest's message only asks it for the start.
  const shouldResumeInactiveSession = !usesSharedAccountPending && !params.targetRunsHere && messageStartsInactiveSession;
  if (protectedAdmission?.request.v === 2 && !executionRunRecipient && decryptedMetadata) {
    // When this send starts the owner's Session, use the same permission selection as resume.
    const launchPermission = shouldResumeInactiveSession && !params.recovery && sessionRole === 'owner'
      && params.incomingResumeOptions?.permissionMode !== undefined
      ? resolveSessionRuntimePermission({ persistedMetadata: decryptedMetadata, incomingOptions: params.incomingResumeOptions })
      : null;
    const permissionCeiling = resolvePermissionIntent({ permissionModeOverride: launchPermission?.value, decryptedMetadata });
    if (readWorkflowSessionInputPermissionRefusalV2(protectedAdmission.request, permissionCeiling)) {
      return { ok: false, code: 'admission_rejected',
        admissionResult: { status: 'rejected', code: SESSION_INPUT_PERMISSION_CEILING_REJECTED_CODE } };
    }
  }
  // Without the owner's keys the model stays with the message, and the started Session switches to it.
  const namedModel = messageStartsInactiveSession && hasExplicitModelSelection && modelResolution.selection
    && sessionRole === 'owner' && ownerCredentials && decryptedMetadata
    ? await (await import('./saveNamedModelForStart')).saveNamedModelForStart({
        target: { token: params.credentials.token, credentials: ownerCredentials, sessionId, rawSession: sessionTarget.rawSession,
          ...(accountEncryptionCurrentness ? { accountEncryptionCurrentness } : {}),
          ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
          ...(params.signal ? { currentness: { signal: params.signal } } : {}) },
        metadata: decryptedMetadata, named: modelResolution.selection.ref,
      }) : null;
  const startMetadata = namedModel?.metadata ?? decryptedMetadata;
  const authoredRequestedAction = resolveSessionUserMessageRequestedAction({
    ...(params.recovery || receiverControlled || heldExplicitSend ? { requestedAction: { v: 1, kind: 'enqueue' } as const }
      : params.requestedAction ? { requestedAction: params.requestedAction } : {}),
  });
  const requestedAction = shouldResumeInactiveSession && !params.recovery
    ? resolveSessionUserMessageRequestedAction({ deliveryIntent: 'runtime_bootstrap', requestedAction: authoredRequestedAction })
    : authoredRequestedAction;
  // A message that keeps its turn in the queue doesn't start the Session by its action, so it asks for the start itself.
  // Neither does any message to somebody else's Session.
  const queuedMessageStartsSession = messageStartsInactiveSession && !params.recovery
    && (requestedAction.kind === 'enqueue' || usesSharedAccountPending && requestedAction.kind !== 'reset_start');
  const requestEqualityEvidenceV1 = requiresMachineAdmission && sessionTarget.mode === 'e2ee'
    ? {
        kind: 'e2eeTag' as const,
        tag: deriveSessionInputEqualityTagV1({
          ctx: sessionTarget.ctx,
          sessionId,
          requestEnvelope: buildImmutableSessionInputEqualityEnvelopeV1({
            localId,
            record,
            ...(params.pendingAdmissionMode ? { pendingAdmissionMode: params.pendingAdmissionMode } : {}),
            ...(params.recovery ? { recovery: params.recovery } : {}),
          }),
          // A first delivery can bootstrap an idle runtime. That decision must
          // not change the identity of the same authored input on a retry.
          requestedAction: authoredRequestedAction,
        }),
      }
    : undefined;

  const usageTimingV1 = projectUsageSessionMessageTimingV1({ sessionId,
    message: { id: localId, localId, content: record } });
  const binding = params.callerInputAuthorization?.binding;
  const credentialAccountId = readAccountIdFromToken(params.credentials.token);
  // An own full API token has these keys only after its request opened under the Account root of this computer.
  // A limited one never has them: this computer checked its person's statement and its signature, and signs for it.
  const sentByOwnAccount = binding && ('credentialId' in binding
    ? isOriginalSessionInputExternalActionCustody(binding) && !binding.homeMcp
      && (!isApiTokenGrantRestrictedV1(binding.grant) || params.provenSenderCredentials !== undefined)
    : params.executionAuthority === 'present_user' && readAuthenticatedActionRequesterAccountIdV1(binding) !== null);
  // A person in somebody else's Session: commits of this turn carry their name, which only its computer can open. Unreadable Settings say nothing.
  const gitIdentityKey = sessionRole === 'recipient' && explicitSessionSend && params.executionAuthority === 'present_user' && credentialAccountId
    ? SessionGitIdentityKeyV1Schema.safeParse(decryptedMetadata?.gitIdentityKeyV1).data : undefined;
  const gitIdentity = gitIdentityKey && (await bootstrapAccountSettingsContext({ credentials: params.credentials, publication: 'invocation',
    refresh: 'force', allowCacheFallback: false, honorAccountSettingsModeEnv: false, ...(params.signal ? { signal: params.signal } : {}) }).catch(() => null))?.settings.scmGitIdentity;
  const mayProveSender = decryptedMetadata && accountEncryptionCurrentness?.mode === 'e2ee'
    && !executionRunRecipient && !nextTurnNote && sessionRole === 'owner'
    && sessionTarget.rawSession.runtimePlacement?.kind !== 'home';
  const wakeTarget = !mayProveSender ? null
    : sentByOwnAccount && binding.accountId === credentialAccountId && binding.accountId === binding.custodianAccountId
      && decryptedMetadata.machineId === binding.machineId
      ? { homeId: binding.serverIdentityId, accountId: binding.accountId, sessionId,
          machineId: binding.machineId, installationId: binding.installationId }
    // This process holds the person's own keys and sends straight to Home, so no signed Action names the computer.
    : usesAccountPending && params.executionAuthority === 'present_user' && credentialAccountId
      ? await resolveOwnAccountPendingWakeTarget({ credentials: params.credentials, accountId: credentialAccountId, sessionId,
          machineId: decryptedMetadata.machineId, ...(params.signal ? { signal: params.signal } : {}),
          homeId: params.serverIdentityId ?? readServerIdentityIdFromFeaturesSnapshot(await readServerFeatures()) })
      : null;
  // A message sent again keeps the values Home already holds; other ones would read as a different message.
  const sentBefore = (gitIdentityKey || wakeTarget) && params.localId ? await (await import('@/api/session/client/transcript/sessionUserMessageAdmissionRejoin')).findPersistedSessionUserMessageAdmission({ token: params.credentials.token, sessionId, localId,
    queryContext: sessionTarget.mode === 'plain' ? { encryptionMode: 'plain' } : { encryptionMode: 'e2ee', ...sessionTarget.ctx },
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
  }).catch(() => ({ meta: {} as Record<string, unknown> })) : null;
  const sealedBefore = sentBefore?.meta.sealedGitIdentityV1;
  const sealedGitIdentityV1 = sentBefore ? typeof sealedBefore === 'string' ? sealedBefore : null
    : gitIdentityKey && gitIdentity && credentialAccountId
      ? sealSessionGitIdentityV1({ key: gitIdentityKey, sessionId, accountId: credentialAccountId, messageId: localId, identity: gitIdentity,
          randomBytes: getRandomBytes }) : null;
  const provedBefore = sentBefore?.meta[PENDING_SESSION_WAKE_PROOF_META_KEY];
  const payload = wakeTarget && decryptedMetadata
    ? provedBefore ? { ...record, meta: { ...record.meta, [PENDING_SESSION_WAKE_PROOF_META_KEY]: provedBefore } } : withPendingSessionWakeProofV1(record, buildPendingSessionWakeBindingV1({
        target: wakeTarget,
        localId,
        sessionKey: sessionTarget.ctx?.encryptionKey ?? null,
        launch: projectSessionWakeLaunchFromMetadata(startMetadata ?? decryptedMetadata),
      }), resolveAccountProofKeys(params.provenSenderCredentials ?? params.credentials))
    : sealedGitIdentityV1 ? { ...record, meta: { ...record.meta, sealedGitIdentityV1 } } : record;
  // An answer carries another Session's text, so a stopped receiver is checked before anything is sealed to its key.
  if (params.unattendedStart && params.informationDelivery === 'returned_answer' && sessionTarget.rawSession.active !== true
    && accountEncryptionCurrentness?.mode === 'e2ee' && !readProtectedSessionDataKeyScope(params.credentials)
    && !(await prepareUnattendedOwnSessionStart({ credentials: params.credentials, sessionId, rawSession: sessionTarget.rawSession,
      accountEncryptionMode: 'e2ee', buildOptions: () => null })).admitted) {
    return { ok: false, code: 'resume_failed', runtimeFailureReason: 'encryption_material_unavailable',
      message: 'This Session can only be started by its owner',
      admissionResult: rejectedProtectedInputBeforeAdmission('encryption_material_unavailable') };
  }
  const content = sealSessionStoredContent({
    ...sessionTarget,
    payload,
    // Protected E2EE machine admission carries the purpose-separated equality
    // tag above, so its ciphertext remains randomized. Routes without that
    // equality evidence retain byte-stable ciphertext for Pending replay.
    ...(requestEqualityEvidenceV1
      ? {}
      : { idempotencyKey: `session-input:v1:${sessionId}:${localId}` }),
  });

  if (params.canAdmitPendingInput && !(await params.canAdmitPendingInput({
    rawSession: sessionTarget.rawSession,
    metadata: decryptedMetadata,
  }))) {
    return { ok: true, sessionId, localId, waited: false, suppressed: true };
  }

  let enqueueResult: Awaited<ReturnType<typeof enqueuePendingQueueV2MessageViaHttp>>;
  let admissionResult: SessionInputEnqueueResultV1 | undefined;
  let machineAdmissionInvoked = false;
  let resumeOnRequesterMachine: Extract<Awaited<ReturnType<typeof prepareOriginalAccountPendingSessionResume>>, { deliver: unknown }> | null = null;
  let resumeThroughPendingActivation = false;
  let offlineRequesterMachine = false;
  let startsWithoutRequesterSignIn = false;
  try {
    if (requiresMachineAdmission || hostOnboarding) {
      const admissionTransport = params.machineAdmissionTransport;
      // The exact scoped key comes with an admitted Session placement.
      const admittedMachineId = usesScopedSessionKey ? params.callerInputAuthorization?.binding.machineId : params.targetMachineId;
      const targetMachineId = resolveSessionInputTargetMachineId({
        decryptedMetadata,
        rawSession: sessionTarget.rawSession as Readonly<Record<string, unknown>>,
        ...(admittedMachineId ? { targetMachineId: admittedMachineId } : {}),
      });
      if (params.signal?.aborted) {
        return {
          ok: false,
          code: 'cancelled',
          message: 'Session send was cancelled before admission',
          admissionResult: { status: 'rejected', code: 'session_input_cancelled' },
        };
      }
      if (!admissionTransport || !targetMachineId) {
        const transportError = !admissionTransport
          ? new MachineAdmissionTransportUnavailableError()
          : null;
        return {
          ok: false,
          code: transportError?.code ?? 'admission_rejected',
          message: transportError?.message ?? 'Protected Session input target is unavailable',
          admissionResult: transportError
            ? rejectUnavailableSessionInputV1('session.message.machine_admission_transport', transportError)
            : rejectUnavailableSessionInputV1('session.message.machine_target'),
        };
      }
      machineAdmissionInvoked = true;
      const machineAdmissionRequest = {
        ...(executionRunRecipient ? { v: 2 as const, recipient: executionRunRecipient }
          : { v: 1 as const, ...(params.recovery ? { recovery: params.recovery } : {}),
            ...(queuedMessageStartsSession ? { resumeWhenAvailable: true } : {}) }),
        sessionId,
        targetMachineId,
        localId,
        content,
        usageTimingV1,
        requestedAction,
        ...(nextTurnNote ? { nextTurnNote } : {}),
        ...(replyAdmission ? { reply: replyAdmission } : {}),
        ...(protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1
          ? { followDeliveryV1: protectedAdmission.request.followDeliveryV1,
            ...(params.followSources ? { followSources: [...params.followSources] } : {}) } : {}),
        ...(protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1 && params.followRelations
          ? { followRelations: params.followRelations } : {}),
        ...(requestEqualityEvidenceV1 ? { requestEqualityEvidenceV1 } : {}),
      } satisfies SessionPendingEnqueueByMachineRequestV1 | SessionPendingExecutionRunEnqueueByMachineRequestV2;
      const result = await admissionTransport(machineAdmissionRequest, {
        timeoutMs: params.timeoutMs,
        ...(params.signal ? { signal: params.signal } : {}),
        ...(params.callerInputAuthorization ? { callerInputAuthorization: params.callerInputAuthorization } : {}),
      });
      if (result.status === 'rejected') {
        return {
          ok: false,
          code: 'admission_rejected',
          message: 'Protected Session input was rejected before durable admission',
          admissionResult: result.code === 'session_input_archived' || result.code === 'session_input_target_unavailable'
            && result.failureCause?.errorCode === 'session_not_found'
            ? rejectMissingOrArchivedSessionInputV1() : result,
        };
      }
      if (result.status === 'outcomeUnknown') {
        return {
          ok: false,
          code: 'timeout',
          message: result.code,
          admissionResult: result,
        };
      }
      if (result.localId !== localId && result.status === 'alreadyAccepted'
        && protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1) {
        // The accepted-input owner rejoined this original's earlier input.
        localId = result.localId;
      }
      if (result.localId !== localId) {
        return {
          ok: false,
          code: 'timeout',
          message: 'Machine admission returned a mismatched Session input identity',
          admissionResult: {
            status: 'outcomeUnknown',
            localId,
            code: 'session_input_admission_identity_mismatch',
          },
        };
      }
      let terminal = false;
      // Home answered for the requester; the Machine owner's credential cannot read their queue.
      if (result.status === 'alreadyAccepted' && !executionRunRecipient && !params.signedStartSession) {
        try {
          const pendingStatuses = await listPendingQueueV2DeliveryStatusesFromServer({
            token: params.credentials.token,
            sessionId,
            ...(params.resolveAuthorizationHeaders
              ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
              : {}),
          });
          terminal = !pendingStatuses.some((entry) => entry.localId === localId);
        } catch {
          return {
            ok: false,
            code: 'timeout',
            message: 'Could not confirm whether the exact pending Session input remains in custody',
            admissionResult: {
              status: 'outcomeUnknown',
              localId,
              code: 'machine_admission_pending_custody_unconfirmed',
            },
          };
        }
      }
      admissionResult = result;
      enqueueResult = {
        didWrite: result.status === 'accepted',
        terminal,
        suppressed: false,
      };
    } else if (executionRunRecipient) {
      const targetMachineId = resolveSessionInputTargetMachineId({
        decryptedMetadata,
        rawSession: sessionTarget.rawSession as Readonly<Record<string, unknown>>,
        ...(params.targetMachineId ? { targetMachineId: params.targetMachineId } : {}),
      });
      if (!targetMachineId) {
        return { ok: false, code: 'admission_rejected',
          admissionResult: rejectUnavailableSessionInputV1('session.message.run_machine_target') };
      }
      enqueueResult = await enqueuePendingExecutionRunMessageViaHttp({
        executionAuthority: params.executionAuthority,
        token: params.credentials.token, sessionId, recipient: executionRunRecipient,
        timeoutMs: params.timeoutMs,
        body: { v: 1, localId, targetMachineId, content, usageTimingV1, messageRole: 'user', requestedAction,
          ...(replyAdmission ? { reply: replyAdmission } : {}) },
        ...(params.resolveAuthorizationHeaders
          ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
          : {}),
        ...(params.signal ? { signal: params.signal } : {}),
      });
    } else {
      const targetMachineId = usesSharedAccountPending ? null : resolveSessionInputTargetMachineId({ decryptedMetadata,
        rawSession: sessionTarget.rawSession as Readonly<Record<string, unknown>>,
        ...(params.targetMachineId ? { targetMachineId: params.targetMachineId } : {}) });
      if (!targetMachineId && usesAccountPending && sessionRole === 'owner') return { ok: false, code: 'admission_rejected',
        admissionResult: { status: 'rejected', code: 'session_input_machine_binding_unavailable' } };
      if (!targetMachineId && params.targetMachineId) return { ok: false, code: 'admission_rejected',
        admissionResult: rejectUnavailableSessionInputV1('session.message.account_pending_target') };
      if (targetMachineId && usesAccountPending && shouldResumeInactiveSession && params.explicitMessageSend === true
        && !params.machineResumeTransport && !params.spawnSession) {
        const { prepareOriginalAccountPendingSessionResume } = await import('@/api/externalActionExecutionAuthorization');
        const resume = await prepareOriginalAccountPendingSessionResume({
          credentials: params.credentials,
          sessionId, machineId: targetMachineId, requestId: localId,
          serverHttpBaseUrl: resolveServerHttpBaseUrl(),
          serverIdentityId: params.serverIdentityId ?? readServerIdentityIdFromFeaturesSnapshot(serverFeaturesSnapshot) ?? undefined,
          personStopHeld: crossesStopHold,
          ...(params.executionAuthority ? { authority: params.executionAuthority } : {}),
          ...(params.signal ? { signal: params.signal } : {}),
        }).catch(() => ({ ok: false as const }));
        const cancelled = cancelledBeforeAdmission(params.signal, true);
        if (cancelled) return cancelled;
        if (resume === 'pending-activation') {
          resumeThroughPendingActivation = true;
        } else if (resume && !('deliver' in resume) && 'errorCode' in resume && isActionRefusedWithoutRequesterSignInV1(resume)) {
          // That Machine starts their Session for the message itself, without this sign-in.
          resumeThroughPendingActivation = startsWithoutRequesterSignIn = true;
        } else if (resume && 'errorCode' in resume && isOfflineRefusal(resume)) {
          // As in the App, their message waits at the Home until that computer is back.
          offlineRequesterMachine = true;
        } else if (resume) {
          if (!('deliver' in resume)) return { ok: false, code: 'admission_rejected',
            // Nothing was accepted: the sender hears why the Session can't start.
            admissionResult: rejectUnavailableSessionInputV1('session.message.requester_resume',
              'errorCode' in resume ? resume : { ok: false, errorCode: 'admission_rejected', error: 'admission_rejected' }) };
          resumeOnRequesterMachine = resume;
        }
      }
      enqueueResult = await enqueuePendingQueueV2MessageViaHttp({
        executionAuthority: params.executionAuthority,
        token: params.credentials.token,
        sessionId,
        timeoutMs: params.timeoutMs,
        body: content.t === 'encrypted'
          ? {
              localId,
              ciphertext: content.c,
              usageTimingV1,
              ...(targetMachineId ? { targetMachineId } : {}),
              messageRole: 'user',
              requestedAction,
              ...(queuedMessageStartsSession || resumeThroughPendingActivation && crossesStopHold ? { resumeWhenAvailable: true } : {}),
              ...(nextTurnNote ? { nextTurnNote } : {}),
              ...(protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1 ? {
                followDeliveryV1: protectedAdmission.request.followDeliveryV1,
                ...(params.followSources ? { followSources: [...params.followSources] } : {}),
                ...(params.followRelations ? { followRelations: params.followRelations } : {}),
              } : {}),
              ...(replyAdmission ? { reply: replyAdmission } : {}),
              ...(requestEqualityEvidenceV1 ? { requestEqualityEvidenceV1 } : {}),
              ...(params.pendingAdmissionMode ? { deliveryMode: params.pendingAdmissionMode } : {}),
            }
          : {
              localId,
              content,
              usageTimingV1,
              ...(targetMachineId ? { targetMachineId } : {}),
              messageRole: 'user',
              requestedAction,
              ...(queuedMessageStartsSession || resumeThroughPendingActivation && crossesStopHold ? { resumeWhenAvailable: true } : {}),
              ...(nextTurnNote ? { nextTurnNote } : {}),
              ...(protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1 ? {
                followDeliveryV1: protectedAdmission.request.followDeliveryV1,
                ...(params.followSources ? { followSources: [...params.followSources] } : {}),
                ...(params.followRelations ? { followRelations: params.followRelations } : {}),
              } : {}),
              ...(replyAdmission ? { reply: replyAdmission } : {}),
              ...(params.pendingAdmissionMode ? { deliveryMode: params.pendingAdmissionMode } : {}),
            },
        ...(params.resolveAuthorizationHeaders
          ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
          : {}),
        ...(params.signal ? { signal: params.signal } : {}),
      });
    }
  } catch (error) {
    const status = readHttpResponseStatus(error);
    const admissionRejectionCode = status !== null && !machineAdmissionInvoked
      ? readProvenPreWriteHttpAdmissionRejectionCode(error, status)
      : null;
    const reachDenial = status === 403 && !machineAdmissionInvoked ? readHttpMachineReachDenial(error) : null;
    if (reachDenial) return {
      ok: false,
      code: 'admission_rejected',
      message: 'Pending enqueue was refused by Machine reach before admission (HTTP 403)',
      admissionResult: rejectMachineReachDeniedSessionInputV1(reachDenial),
    };
    if (admissionRejectionCode !== null) {
      const failureCause = readHttpAdmissionFailureCause(error);
      if (followOriginal && admissionRejectionCode === 'session_input_muted') return {
        ok: true, sessionId, localId, waited: false, suppressed: true,
        receiverDelivery: { disposition: 'drop', reason: 'muted' },
        admissionResult: { status: 'rejected', code: admissionRejectionCode },
      };
      return {
        ok: false,
        code: 'admission_rejected',
        message: `Pending enqueue was rejected before admission (HTTP ${status})`,
        admissionResult: admissionRejectionCode === 'session_input_archived'
          || admissionRejectionCode === 'session_input_target_unavailable' && status === 404
          ? rejectMissingOrArchivedSessionInputV1()
          : admissionRejectionCode === 'session_input_target_unavailable'
            ? rejectUnavailableSessionInputV1('session.message.pending_http_admission', {
                failureCause: failureCause
                  ?? projectActionFailureCauseV1(error, 'session.message.pending_http_admission'),
              })
            : { status: 'rejected', code: admissionRejectionCode, ...(failureCause ? { failureCause } : {}) },
      };
    }
    const errorMessage = error instanceof Error ? error.message : String(error ?? '');
    return {
      ok: false,
      code: 'timeout',
      message: status !== null
        ? `Pending enqueue acknowledgement was not confirmed (HTTP ${status})`
        : errorMessage || 'Pending enqueue acknowledgement was not confirmed',
      admissionResult: machineAdmissionInvoked
              ? {
                  status: 'outcomeUnknown' as const,
                  localId,
                  code: 'machine_admission_acknowledgement_failed',
                }
              : params.signal?.aborted
                ? { status: 'outcomeUnknown' as const, localId, code: 'account_admission_cancelled_after_request' }
                : { status: 'outcomeUnknown' as const, localId, code: 'account_admission_acknowledgement_failed' },
    };
  }

  if (enqueueResult.didWrite === null) {
    return {
      ok: false,
      code: 'timeout',
      message: 'Pending enqueue returned an invalid admission acknowledgement',
      admissionResult: { status: 'outcomeUnknown', localId, code: 'account_admission_result_malformed' },
    };
  }

  if (!admissionResult) {
    if (enqueueResult.didWrite === false && enqueueResult.terminal && enqueueResult.acceptedLocalId
      && protectedAdmission?.request.v === 1 && protectedAdmission.request.followDeliveryV1) {
      localId = enqueueResult.acceptedLocalId;
    }
    admissionResult = {
      status: enqueueResult.didWrite === false ? 'alreadyAccepted' : 'accepted',
      localId,
    };
  }

  if (enqueueResult?.suppressed === true) {
    return {
      ok: true,
      sessionId,
      localId,
      waited: false,
      suppressed: true,
      ...(admissionResult ? { admissionResult } : {}),
    };
  }

  const terminalAdmissionReplay = enqueueResult?.terminal === true;
  // A terminal replay proves the exact input is already committed; it does not
  // report the outcome of the turn that carries it. When the caller asked to
  // wait and the input names an exact Execution Run target, the exact-turn
  // observer below rejoins by the committed local-id anchor and settles it, so
  // only a caller that did not ask to wait takes the shortcut.
  const observesTerminalTargetTurn = params.wait === true && executionRunRecipient !== undefined;
  // A replay whose exact Pending row is already gone has reached a terminal
  // owner state. Resuming an inactive parent Session cannot redeliver that
  // exact input and would create an unrelated lifecycle effect on retry — and
  // the exact-turn observer is never reached for an untargeted send, so that
  // shortcut stays unconditional there.
  if (terminalAdmissionReplay && !observesTerminalTargetTurn) {
    return {
      ok: true,
      sessionId,
      localId,
      waited: false,
      terminal: true,
      ...(admissionResult ? { admissionResult } : {}),
    };
  }

  if (heldExplicitSend && params.targetRunsHere) {
    const message = 'Its person stopped this Session. The message is read when they resume it or write to it';
    return { ok: false, code: 'held_by_person', message, ...(admissionResult ? { admissionResult } : {}),
      startFailure: { kind: 'launch_error', code: 'held_by_person', message } };
  }
  if (heldExplicitSend) {
    // A managing Session's Stop holds the Session for that manager, not a person.
    // Only its Resume restarts it (resolveSessionResumeControlIntent); a send never does.
    const managerSessionId = stop !== null && !('status' in stop) ? stop.managerSessionId : undefined;
    const code = readSessionStopHoldCauseV1(decryptedMetadata) ?? 'held_by_person';
    return { ok: false, code, admissionResult,
      settlementResult: { status: 'held', code: 'session_input_target_unavailable', localId,
        failureCause: projectActionFailureCauseV1({ code }, 'session.message.send', { allowUnknownErrorCode: true }),
        ...(managerSessionId !== undefined && managerSessionId === params.callerSessionId ? { recovery: {
          actionId: SESSION_OPEN_ACTION_ID_V1, input: { sessionId, intent: 'resume' as const } } } : {}) } };
  }

  if (receiverDelivery?.disposition === 'hold' || receiverDelivery?.disposition === 'next_turn') {
    return { ok: true, sessionId, localId, waited: false, admissionResult, receiverDelivery };
  }

  // A computer that is off refused nothing. The Home keeps the message once, and that computer starts the Session when it is back.
  const describeOfflineMachine = async () => {
    const machineId = resolveSessionInputTargetMachineId({ decryptedMetadata, rawSession: sessionTarget.rawSession as Readonly<Record<string, unknown>> });
    return machineId ? await (await import('@/api/machine/resolveCurrentAccountMachineTarget')).describeOfflineSessionMachine({
      credentials: params.credentials, machineId, ...(params.signal ? { signal: params.signal } : {}) }) : null;
  };
  const waitsForOfflineMachine = (message: string): SendSessionMessageResult => ({ ok: false, code: 'machine_offline', message,
    ...(admissionResult ? { admissionResult } : {}), startFailure: { kind: 'launch_error', code: 'machine_offline', message },
    ...(receiverDelivery ? { receiverDelivery } : {}) });
  if (startsWithoutRequesterSignIn) {
    const offline = await describeOfflineMachine();
    if (offline) return waitsForOfflineMachine(offline);
  }

  // Pending retains parked guests and Home-owned wakes. A person-Stop hold needs explicit Resume authority.
  if (shouldResumeInactiveSession && !resumeThroughPendingActivation
    && (crossesStopHold || enqueueResult.managedActivationLocalId === undefined)) {
    const offlineResume = { ok: false, code: 'machine_offline', message: 'Machine offline', effectAttempted: false } as const;
    const resumeResult: InactiveSessionResumeResult = offlineRequesterMachine ? offlineResume : resumeOnRequesterMachine
      ? await resumeOnRequesterMachine.deliver().then(result => result.ok ? { ok: true } : isOfflineRefusal(result) ? offlineResume : {
        // The Session's Machine refused the start: this settles the accepted message and tells the sender why.
        ok: false, code: result.errorCode, message: result.error, spawnErrorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
        errorDetail: normalizeSpawnSessionErrorDetail(
          result.details && typeof result.details === 'object' ? Reflect.get(result.details, 'errorDetail') : undefined,
        )
          ?? { kind: 'launch_error', code: result.errorCode, message: result.error },
        ...(result.failureCause ? { failureCause: result.failureCause } : {}),
      })
      : await requestInactiveSessionResume({
        credentials: params.credentials,
        sessionId,
        localId,
        rawSession: sessionTarget.rawSession,
        // Automatic admission unless this send crosses a stopped Session's hold.
        executionAuthority: 'account_automation',
        crossesStopHold,
        ...(params.unattendedStart ? { unattendedStart: { accountEncryptionMode: sessionTarget.accountEncryptionCurrentness?.mode ?? 'e2ee' } } : {}),
        ...(params.wait === true ? { waitForReady: true } : {}),
        ...(params.incomingResumeOptions || namedModel ? { incomingOptions: { ...params.incomingResumeOptions,
          ...(namedModel ? { modelSelection: namedModel.selection } : {}) } } : {}),
        metadata: startMetadata && typeof startMetadata === 'object' && !Array.isArray(startMetadata)
          ? startMetadata as Record<string, unknown>
          : {},
        timeoutMs: params.startTimeoutMs ?? params.timeoutMs,
        ...(params.signal ? { signal: params.signal } : {}),
        ...(params.machineResumeTransport
          ? { machineRpcTransport: params.machineResumeTransport,
            ...(params.machineResumeTransportMachineId ? { machineRpcTransportMachineId: params.machineResumeTransportMachineId } : {}) }
          : {}),
        ...(params.spawnSession ? { spawnSession: params.spawnSession } : {}),
      });
    // When the computer has yet to register, the Home's accepted wake can deliver this same message.
    const waitsForPendingActivation = resumeOnRequesterMachine !== null && !resumeResult.ok
      && resumeResult.code === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE && enqueueResult.pendingActivationLocalId === localId;
    if (!resumeResult.ok && !waitsForPendingActivation) {
      // A person Send without reply observation reports its durable admission.
      // The issued wake can finish independently of its lost acknowledgement.
      if (crossesStopHold && !params.wait && !params.replyIntent && resumeResult.code === 'timeout'
        && resumeResult.requestDisposition === 'outcomeUnknown') {
        return { ok: true, sessionId, localId, waited: false, admissionResult };
      }
      // This daemon is being replaced or stopped. Home keeps the accepted input, and the next daemon starts its Session.
      if (!params.wait && (resumeResult.code === 'daemon_draining' || resumeResult.code === 'daemon_shutting_down')) {
        return { ok: true, sessionId, localId, waited: false, ...(admissionResult ? { admissionResult } : {}),
          ...(receiverDelivery ? { receiverDelivery } : {}) };
      }
      if (!informationDelivery && resumeResult.spawnErrorCode === undefined && resumeResult.effectAttempted !== true) {
        const offline = await describeOfflineMachine()
          ?? (resumeResult === offlineResume || isOfflineRefusal(resumeResult) ? 'The computer of this Session is offline' : null);
        if (offline) return waitsForOfflineMachine(offline);
      }
      // A settled launch failure closes the Pending delivery using its existing failure reason.
      // Keep holds, a Stop during the start, access refusals and timeouts on their own lifecycle paths.
      const authorityRefused = resumeResult.code === 'authority_unavailable'
        || resumeResult.failureCause?.phase === 'execution_authorization';
      const spawnRefused = resumeResult.spawnErrorCode !== undefined && !authorityRefused
        && resumeResult.code !== 'held_by_person' && resumeResult.code !== 'intent_changed' && resumeResult.code !== 'plugin_disabled' && resumeResult.code !== 'timeout';
      // The Session's earlier runner is still ending or can't be reached: nothing refused this input.
      const earlierRunnerUnresolved = resumeResult.runtimeFailureReason === 'runner_presence_unproven'
        || resumeResult.runtimeFailureReason === 'rpc_failed' || resumeResult.runtimeFailureReason === 'rpc_method_unavailable';
      const refusedResume = !informationDelivery && spawnRefused && !earlierRunnerUnresolved;
      if ((spawnRefused || authorityRefused) && !earlierRunnerUnresolved) await namedModel?.undo();
      if (refusedResume || authorityRefused) {
        await settlePendingQueueV2ResumeFailure({
          token: params.credentials.token, sessionId, localId, ...(params.signal ? { signal: params.signal } : {}),
          ...(refusedResume ? {
            reason: 'resume_failed',
            ...(resumeResult.errorDetail
              // The server stores this cause in plaintext: only the typed projection leaves the CLI.
              ? { errorDetail: projectPendingDeliveryFailureCauseV1(resumeResult.errorDetail) } : {}),
            ...(params.resolveAuthorizationHeaders ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders } : {}),
          } : { reason: 'session_input_target_unavailable' }),
        });
      }
      if (informationDelivery) {
        return { ok: true, sessionId, localId, waited: false, admissionResult,
          receiverDelivery: { disposition: 'hold', reason: resumeResult.code === 'held_by_person' ? 'explicit_stop' : 'receiver_unavailable' },
          receiverResumeFailure: resumeResult };
      }
      const startFailure = resumeResult.errorDetail
        ?? { kind: 'launch_error' as const, code: resumeResult.code, message: resumeResult.message };
      return {
        ...resumeResult,
        ...(admissionResult ? { admissionResult } : {}),
        ...((params.wait === true || refusedResume)
          && (spawnRefused || resumeResult.code === 'resume_failed')
          && admissionResult && (admissionResult.status === 'accepted' || admissionResult.status === 'alreadyAccepted')
          ? { settlementResult: { status: 'failed' as const, code: 'resume_failed' as const, localId, admissionResult,
            errorDetail: startFailure } }
          : { startFailure }),
        ...(receiverDelivery ? { receiverDelivery } : {}),
      };
    }
    if (!params.wait) {
      return {
        ok: true,
        sessionId,
        localId,
        waited: false,
        ...(terminalAdmissionReplay ? { terminal: true } : {}),
        ...(admissionResult ? { admissionResult } : {}),
        ...(receiverDelivery ? { receiverDelivery } : {}),
      };
    }
  }

  // Run reads share the Session's already-resolved encryption context.
  const crypto: SessionStoredContentCryptoContext = sessionTarget.mode === 'plain'
    ? { mode: 'plain', ctx: null }
    : { mode: 'e2ee', ctx: sessionTarget.ctx };

  if (!params.wait) {
    // The host of a finished Run returns the message, so a sender who watches for no answer hears it here.
    if (executionRunRecipient && !params.startsExecutionRun && !params.replyIntent && requestedAction.kind !== 'recover_execution_run'
      && (params.readExecutionRun || !params.resolveAuthorizationHeaders)) {
      const run = await readTargetExecutionRun({ ...params, sessionId, runId: executionRunRecipient.runId, crypto }).catch(() => null);
      // It may also have taken this message first and finished with it.
      const reopens = run?.lifecycle?.state === 'recoverable' && isExecutionRunWaitingForReopen(run);
      if (run && !reopens && isExecutionRunTerminalStatus(run.status) && readExecutionRunInputTurnOutcome({ run, localId }) === null) {
        return refuseFinishedExecutionRunInput(localId);
      }
    }
    return {
      ok: true,
      sessionId,
      localId,
      waited: false,
      ...(admissionResult ? { admissionResult } : {}),
      ...(receiverDelivery ? { receiverDelivery } : {}),
    };
  }

  if (executionRunRecipient) {
    // The exact-turn observation never re-resolves transport or falls back to
    // main-Session reads. The target Run owns turn settlement through its
    // public input-turn projection, so a parent Session's idle state cannot
    // settle a nested turn.
    const turnOutcome = await waitForExecutionRunInputTurnOutcome({
      credentials: params.credentials,
      crypto,
      sessionId,
      runId: executionRunRecipient.runId,
      localId,
      timeoutMs: params.timeoutMs,
      ...(params.readExecutionRun ? { readExecutionRun: params.readExecutionRun } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });
    if (turnOutcome === 'observation_cancelled') {
      return {
        ok: false,
        code: 'cancelled',
        message: 'Execution Run turn observation was cancelled after admission',
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    if (turnOutcome === 'completed') {
      return {
        ok: true,
        sessionId,
        localId,
        waited: true,
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    if (typeof turnOutcome === 'object' && turnOutcome?.kind === 'blocked') {
      return projectBlockedPromptDelivery(turnOutcome, localId).sendResult;
    }
    if (turnOutcome) {
      // A proven exact-turn failure is a wait outcome, not an admission
      // result. No admissionResult is attached so a known failed/cancelled
      // turn can never be projected as an accepted input.
      return {
        ok: false,
        code: 'wait_failed',
        message: turnOutcome.kind === 'failed'
          ? 'Execution Run turn failed'
          : 'Execution Run turn cancelled',
        settlementResult: projectTurnFailureSettlement(turnOutcome, localId),
      };
    }
    return {
      ok: false,
      code: 'wait_failed',
      admissionResult: { status: 'outcomeUnknown', localId, code: 'session_input_turn_outcome_unknown' },
    };
  }

  const deadlineMs = Date.now() + params.timeoutMs;
  const remainingTimeoutMs = () => Math.max(1, deadlineMs - Date.now());
  let waitSessionSnapshot = sessionTarget.rawSession;
  let currentTurnAfterSeqExclusive: number | null = null;

  try {
    const promptDelivery = await waitForCurrentPromptDelivery({
      token: params.credentials.token,
      sessionId,
      localId,
      ...(usesSharedAccountPending ? { scope: 'user' as const } : {}),
      deadlineMs,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });
    if (promptDelivery.kind === 'cancelled') {
      return { ok: false, code: 'cancelled', message: formatStructuredTurnFailureMessage('cancelled'),
        ...(admissionResult ? { admissionResult } : {}) };
    }
    if (promptDelivery.kind === 'blocked') {
      return projectBlockedPromptDelivery(promptDelivery, localId).sendResult;
    }
    if (promptDelivery.kind === 'rejected') {
      return { ok: false, code: 'wait_failed', admissionResult: { status: 'rejected', code: promptDelivery.code } };
    }
    if (promptDelivery.kind === 'missing') {
      return {
        ok: false,
        code: 'timeout',
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    const materialized = promptDelivery.message;
    const currentUserCreatedAt = readNonnegativeInteger(materialized.createdAt);

    if (params.resolveAuthorizationHeaders) {
      const assistantTurnOutcome = await waitForAssistantCompletionAfterCurrentUserTurn({
        token: params.credentials.token,
        sessionId,
        localId,
        ...(usesSharedAccountPending ? { scope: 'user' as const } : {}),
        materializedSeq: materialized.seq,
        materializedContent: materialized.content,
        ctx: sessionTarget.ctx,
        deadlineMs,
        ...(params.signal ? { signal: params.signal } : {}),
        resolveAuthorizationHeaders: params.resolveAuthorizationHeaders,
      });
      if (assistantTurnOutcome.kind === 'failed' || assistantTurnOutcome.kind === 'cancelled') {
        return {
          ok: false,
          code: 'wait_failed',
          message: assistantTurnOutcome.message,
          settlementResult: projectTurnFailureSettlement(assistantTurnOutcome, localId),
          ...(admissionResult ? { admissionResult } : {}),
        };
      }
      return assistantTurnOutcome.kind === 'completed'
        ? { ok: true, sessionId, localId, waited: true, ...(admissionResult ? { admissionResult } : {}) }
        : { ok: false, code: 'timeout', ...(admissionResult ? { admissionResult } : {}) };
    }

    currentTurnAfterSeqExclusive = await resolveCurrentTurnAfterSeqExclusive({
      token: params.credentials.token,
      sessionId,
      localId,
      materializedSeq: materialized.seq,
      ctx: sessionTarget.ctx,
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });

    try {
      const refreshedSession = await fetchSessionById({
        reason: 'session-control',
        token: params.credentials.token,
        sessionId,
        serverFeaturesSnapshot,
      });
      if (refreshedSession) {
        waitSessionSnapshot = refreshedSession;
      }
    } catch {
      waitSessionSnapshot = sessionTarget.rawSession;
    }

    const initialProjectedCurrentTurnStatus = readProjectedCurrentTurnStatus({
      session: waitSessionSnapshot,
      currentUserCreatedAt,
    });
    const initialTurnActivity = initialProjectedCurrentTurnStatus
      ? turnActivityFromProjectedCurrentTurnStatus(initialProjectedCurrentTurnStatus)
      : await detectSessionTurnActivity({
          token: params.credentials.token,
          sessionId,
          encryptionMode: sessionTarget.mode,
          encryptionKey: sessionTarget.ctx?.encryptionKey ?? null,
          encryptionVariant: sessionTarget.ctx?.encryptionVariant ?? null,
          ...(typeof currentTurnAfterSeqExclusive === 'number' ? { afterSeqExclusive: currentTurnAfterSeqExclusive } : {}),
          readyCompletesPendingUserTurns: false,
          transcriptFetchTimeoutMs: remainingTimeoutMs(),
        });

    const agentStateCiphertext =
      typeof waitSessionSnapshot.agentState === 'string' ? String(waitSessionSnapshot.agentState).trim() : null;

    await waitForIdleViaSocket({
      token: params.credentials.token,
      sessionId,
      ...(usesSharedAccountPending ? { scope: 'user' as const } : {}),
      ctx: sessionTarget.ctx,
      sessionEncryptionMode: sessionTarget.mode,
      timeoutMs: remainingTimeoutMs(),
      initialTurnActivity,
      recheckTurnActivity: async () => {
        try {
          const refreshedSession = await fetchSessionById({
            reason: 'session-control',
            token: params.credentials.token,
            sessionId,
            serverFeaturesSnapshot,
          });
          const projectedCurrentTurnStatus = readProjectedCurrentTurnStatus({
            session: refreshedSession,
            currentUserCreatedAt,
          });
          if (projectedCurrentTurnStatus) {
            return turnActivityFromProjectedCurrentTurnStatus(projectedCurrentTurnStatus);
          }
        } catch {
          // Fall through to transcript evidence when the current projection is unavailable.
        }
        return detectSessionTurnActivity({
          token: params.credentials.token,
          sessionId,
          encryptionMode: sessionTarget.mode,
          encryptionKey: sessionTarget.ctx?.encryptionKey ?? null,
          encryptionVariant: sessionTarget.ctx?.encryptionVariant ?? null,
          ...(typeof currentTurnAfterSeqExclusive === 'number' ? { afterSeqExclusive: currentTurnAfterSeqExclusive } : {}),
          readyCompletesPendingUserTurns: false,
          transcriptFetchTimeoutMs: remainingTimeoutMs(),
        });
      },
      preferProjectionUpdates: false,
      readyCompletesPendingUserTurns: false,
      initialAgentStateCiphertextBase64:
        agentStateCiphertext && agentStateCiphertext.length > 0 ? agentStateCiphertext : null,
    });
    let finalSessionSnapshot = waitSessionSnapshot;
    try {
      const refreshedSession = await fetchSessionById({
        reason: 'session-control',
        token: params.credentials.token,
        sessionId,
        serverFeaturesSnapshot,
      });
      if (refreshedSession) {
        finalSessionSnapshot = refreshedSession;
      }
    } catch {
      finalSessionSnapshot = waitSessionSnapshot;
    }
    const projectedFailure = readProjectedCurrentTurnFailure({
      session: finalSessionSnapshot,
      currentUserCreatedAt,
    });
    if (projectedFailure) {
      return {
        ok: false,
        code: 'wait_failed',
        message: projectedFailure.message,
        settlementResult: projectTurnFailureSettlement(projectedFailure, localId),
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    const transcriptFailure = await findAssistantFailureAfterCurrentUserTurn({
      token: params.credentials.token,
      sessionId,
      localId,
      materializedSeq: materialized.seq,
      ctx: sessionTarget.ctx,
    });
    if (transcriptFailure) {
      return {
        ok: false,
        code: 'wait_failed',
        message: transcriptFailure.message,
        settlementResult: projectTurnFailureSettlement(transcriptFailure, localId),
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    if (readProjectedCurrentTurnStatus({
      session: finalSessionSnapshot,
      currentUserCreatedAt,
    }) === 'completed') {
      return {
        ok: true,
        sessionId,
        localId,
        waited: true,
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    const assistantTurnOutcome = await waitForAssistantCompletionAfterCurrentUserTurn({
      token: params.credentials.token,
      sessionId,
      localId,
      ...(usesSharedAccountPending ? { scope: 'user' as const } : {}),
      materializedSeq: materialized.seq,
      materializedContent: materialized.content,
      ctx: sessionTarget.ctx,
      deadlineMs,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.resolveAuthorizationHeaders
        ? { resolveAuthorizationHeaders: params.resolveAuthorizationHeaders }
        : {}),
    });
    if (assistantTurnOutcome.kind === 'failed' || assistantTurnOutcome.kind === 'cancelled') {
      return {
        ok: false,
        code: 'wait_failed',
        message: assistantTurnOutcome.message,
        settlementResult: projectTurnFailureSettlement(assistantTurnOutcome, localId),
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    if (assistantTurnOutcome.kind !== 'completed') {
      return {
        ok: false,
        code: 'timeout',
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    return {
      ok: true,
      sessionId,
      localId,
      waited: true,
      ...(admissionResult ? { admissionResult } : {}),
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error ?? '');
    if (errorMessage === 'timeout') {
      return {
        ok: false,
        code: 'timeout',
        ...(admissionResult ? { admissionResult } : {}),
      };
    }
    return {
      ok: false,
      code: 'wait_failed',
      message: errorMessage || 'Wait for idle failed',
      ...(admissionResult ? { admissionResult } : {}),
    };
  }
}
