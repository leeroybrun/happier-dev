import type { CliActionDepsParams } from '../actions/cliActionDeps/types';
import { openSessionInputWaitDeadline } from './sessionInputWaitDeadline';
import type { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { isActionOutcomeUnknownErrorCodeV1, type ActionExecuteResult, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isScmDiffSummaryRunAction } from '@happier-dev/protocol/actions/actionSpecs';
import { isScmRefineInputPurposeV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { randomUUID } from 'node:crypto';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { readAgentStartCallerWorkDepthV1, AgentStartSessionCallerV1Schema } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import { isHostApprovalResultInputV1 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { isActionRefusedWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { isPermissionModeGrantedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { SessionBridgeLifecycleHookEventIdV1, ActionExecutorDeps, ActionExecutorContext, ComposerAttachmentInputV1, SessionMessageSendResultV1 } from '@happier-dev/protocol';
import { rejectUnavailableSessionInputV1, derivePluginSessionInputLocalIdV1, deriveWorkflowSessionInputLocalIdV2, buildTrustedHostSessionInputAdmissionV1, SessionInputSourceSessionV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SessionInputAdmissionRejectionCodeV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1, RawIngressStructuredInputV1Schema, hasRawSessionAttachmentSelectionV1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { readSessionInputForgeEvidenceV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { SessionPendingMessageComposerAdmissionPrepareResponseV1Schema } from '@happier-dev/protocol/sessions/userMessageRpc';
import { buildUploadedAttachment } from '@happier-dev/protocol/messages/structured/sessionAttachmentsInputV1';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import type { projectSessionAttachmentInputV1 } from '@/session/attachments/projectRawIngressSessionAttachmentsV1';
import { parseAgentPermissionIntentV1Alias } from '@happier-dev/protocol/runtime/permissionIntentV1';
import { configuration } from '@/configuration';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { isWithdrawnTeamTurnPublication } from '@/api/session/client/transport/mutations/deliverSessionTurnMutation';
import type { hasStoredSessionCredentialProvenance } from '@/persistence';
import { dispatchOriginalAccountAction } from '@/api/externalActionExecutionAuthorization';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { admitPluginSessionInputAttachmentsV1, buildPluginSessionInputAttachmentDraftsV1 } from '@/session/composer/admitPluginSessionInputAttachmentsV1';
import type { notifyComposerAttachmentsAfterMessageAccepted } from '@/session/composer/notifyComposerAttachmentsAfterMessageAccepted';
import type { sendSessionMessage, waitForSessionInputResult, SendSessionMessageResult } from '@/session/services/sendSessionMessage';
import type { mutateSessionMessageReplyObservation } from '@/session/services/sessionMessageReply';
import { SessionMessageReplyObservationRequestV1Schema, SessionMessageReplyMutationResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import type { resolveSessionMessageAdmissionTimeoutMs } from '@/session/transport/shared/sessionTimeouts';
import type { findPersistedSessionUserMessageAdmission } from '@/api/session/client/transcript/sessionUserMessageAdmissionRejoin';
import type { validateComposerAttachmentRejoinCorrespondenceV1 } from '@/session/services/admitSessionStructuredInputV1';
import type { buildCausalSessionInputAdmissionV1, buildPluginSessionInputAdmissionV1, resolveSessionInputTargetMachineId, resolveProtectedSessionInputActionTarget } from '@/session/services/sessionInputAdmissionIdentity';
import type { getExecutionRun } from '@/session/services/executionRuns';
import type { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { readProvenLimitedApiToken, readRequesterApiTokenExactSessionMaterial } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { ACCOUNT_KEY_NOT_HERE } from '@/api/encryption/resourceDataKey';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { isAuthenticationError, NOT_AUTHENTICATED_MESSAGE } from '@/api/client/httpStatusError';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import type { CliSessionActionTransport } from '@/session/transport/cliActionTransport';
type ResolvedSessionTransport = Extract<Awaited<ReturnType<typeof resolveSessionTransportContext>>, Readonly<{ ok: true }>>;
type LifecycleHookSessionContext = Readonly<{
    machineId?: string;
    cwd?: string;
    workspaceId?: string;
  }>;
/** Home refused this sign-in, in general or because a Team requires another one. */
const isSignInRefusal = (code: string) => code === 'not_authenticated' || code === 'team_authentication_required';
type MessageActionDeps = Required<Pick<ActionExecutorDeps, 'sessionSendMessage'>> & Pick<ActionExecutorDeps, 'sessionMessageReply' | 'sessionNoticeAdd'>;


/**
 * Projects the low-level send wrapper onto the one public Action result.
 * Waiting outcomes preserve admitted custody separately from the failure.
 * Admission evidence remains authoritative after an ambiguous acknowledgement.
 * A successful unprotected send predates the
 * admission envelope, so its resolved local id is projected as accepted.
 */
function projectSessionMessageSendActionResult(
  result: SendSessionMessageResult,
): SessionMessageSendResultV1 | null {
  if (!result.ok && result.settlementResult) {
    // Home's exact withdrawal settles the wait even if Pending cannot establish native effects.
    if (result.admissionResult?.status === 'outcomeUnknown'
      && result.settlementResult.code === 'session_input_turn_failed'
      && !isWithdrawnTeamTurnPublication(result.settlementResult.runtimeIssueV1?.failureCause)) {
      return { ...result.admissionResult, settlementResult: result.settlementResult };
    }
    return result.settlementResult;
  }
  // An admitted input remains in custody when observation times out, but its
  // receipt must not hide the waiting caller's timeout or cancellation.
  if (!result.ok && (result.code === 'timeout' || result.code === 'cancelled')
    && (result.admissionResult?.status === 'accepted' || result.admissionResult?.status === 'alreadyAccepted')) return null;
  if (!result.ok && result.startFailure
    && (result.admissionResult?.status === 'accepted' || result.admissionResult?.status === 'alreadyAccepted')) {
    return { ...result.admissionResult, startFailure: result.startFailure };
  }
  if (result.admissionResult) return result.admissionResult;
  if (result.ok) return { status: 'accepted', localId: result.localId };
  return null;
}
/** A host without Account keys opens and seals with the key it holds for its one Session. */
function readHostExactSessionMaterial(params: CliActionDepsParams, sessionId: string) {
  const material = params.credentials?.encryption ? null : params.resolveExactSessionEncryptionMaterial?.(sessionId);
  return material ? { sessionId, material } : undefined;
}

export function createCliMessageActionDeps(
  params: CliActionDepsParams,
  { assertProjectRequesterCurrent, callSessionActionRpc, callSessionRpcForTransport, dispatchSessionLifecycleHookEvent, projectAccountAdmission, readServerFeaturesSnapshot, resolveServerRequestHeaders, resolveTransportForSession, resumeInactiveSessionTransport, withProjectHome }: Readonly<{
    assertProjectRequesterCurrent: (context?: ActionExecutorContext) => Promise<void>;
    callSessionActionRpc: (transport: ResolvedSessionTransport, method: string, input: unknown, context: ActionExecutorContext) => Promise<unknown>;
    callSessionRpcForTransport: CliSessionActionTransport['callSessionRpcForTransport'];
    dispatchSessionLifecycleHookEvent: (event: Readonly<{
    eventId: SessionBridgeLifecycleHookEventIdV1;
    happySessionId: string;
    backendTarget?: string;
    exactSessionContext?: LifecycleHookSessionContext;
    payload: Record<string, unknown>;
  }>) => Promise<void>;
    projectAccountAdmission: (serverId?: string, context?: ActionExecutorContext) => Promise<Readonly<{ ok: false; errorCode: string; error: string; details?: unknown }> | null>;
    readServerFeaturesSnapshot: () => Promise<CliServerFeaturesSnapshot | undefined>;
    resolveServerRequestHeaders: (context: ActionExecutorContext | undefined, effectActionId: string, request: Readonly<{ method: string; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
    resolveTransportForSession: CliSessionActionTransport['resolveTransportForSession'];
    resumeInactiveSessionTransport: CliSessionActionTransport['resumeInactiveSessionTransport'];
    withProjectHome: <T>(operation: () => Promise<T>) => Promise<T>;
  }>,
): MessageActionDeps {
  return {
    sessionNoticeAdd: async (note) => {
      if (!params.credentials) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      return await (await import('@/session/services/addSessionNotice')).addSessionNotice({ ...note, credentials: params.credentials });
    },
    sessionSendMessage: async ({
      callerInputConstraints,
      inputAdmission,
      context,
      sessionId,
      message,
      recipient,
      displayText,
      messageMeta,
      requestedAction,
      actionCaller,
      authoredInput,
      idempotencyKey,
      localId,
      source,
      attachments,
      reply,
      returnToSessionId,
      timeoutSeconds,
      permissionModeOverride,
      modelOverride,
      providerConnectionId,
      modelSelection,
      sessionInputSource,
      callerSurface,
      serverId,
      signal,
    }) => {
      const pluginCaller = actionCaller?.kind === 'plugin' ? actionCaller : null;
      if (callerInputConstraints && typeof permissionModeOverride === 'string' && permissionModeOverride.trim()) {
        const requestedMode = parseAgentPermissionIntentV1Alias(permissionModeOverride.trim());
        if (!requestedMode || !isPermissionModeGrantedV1(callerInputConstraints, requestedMode)) {
          return { status: 'rejected' as const, code: 'session_input_invalid' as const };
        }
      }
      if (pluginCaller && typeof permissionModeOverride === 'string' && permissionModeOverride.trim().length > 0) {
        return {
          status: 'rejected' as const,
          code: 'session_input_invalid' as const,
        };
      }
      const credentials = params.credentials;
      if (!credentials) {
        return pluginCaller
          ? { status: 'rejected' as const, code: 'session_input_unauthorized' as const }
          : { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      }

      const normalizedTimeoutSeconds =
        typeof timeoutSeconds === 'number' && Number.isFinite(timeoutSeconds) && timeoutSeconds > 0
          ? timeoutSeconds
          : 300;
      const normalizedPermissionModeOverride = typeof permissionModeOverride === 'string' && permissionModeOverride.trim().length > 0
        ? permissionModeOverride.trim()
        : undefined;
      const normalizedProviderConnectionId = providerConnectionId === null
        ? null
        : providerConnectionId === undefined
          ? undefined
          : ProviderConnectionIdSchema.parse(providerConnectionId);
      const normalizedModelOverride = modelOverride === null
        ? null
        : typeof modelOverride === 'string' && modelOverride.trim().length > 0
          ? modelOverride.trim()
          : undefined;
      if (normalizedProviderConnectionId !== undefined
        && normalizedProviderConnectionId !== null
        && (normalizedModelOverride === undefined || normalizedModelOverride === null)) {
        return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      }
      const modelSelectionInput = modelSelection?.ref ?? (normalizedModelOverride === undefined
        ? undefined
        : {
            ...(normalizedProviderConnectionId !== undefined
              ? { providerConnectionId: normalizedProviderConnectionId }
              : {}),
            modelId: normalizedModelOverride,
          });

      const externalActionRequest = context?.externalActionCredential !== undefined
        || context?.externalActionExecutionAuthorization !== undefined;
      const signedRootActionId = context?.externalActionExecutionAuthorization?.binding.actionId;
      const preparationActionId = signedRootActionId && isScmDiffSummaryRunAction(signedRootActionId)
        ? signedRootActionId : 'session.message.send';
      // Home minted a Machine placement for opaque input. The canonical target
      // resolver has now selected this receiver; sign its exact Session reads
      // under the same root so Home can enforce Session/Machine access. SCM
      // preparation retains its admitted Machine root, not the child send's target.
      const messageContext = context?.externalActionExecutionAuthorization
        && preparationActionId === 'session.message.send'
        ? { ...context, externalActionTarget: { kind: 'session' as const, sessionId } }
        : context;
      const resolveAuthorizationHeaders = externalActionRequest
        ? (request: Readonly<{ method: string; path: string; body?: unknown }>) =>
            resolveServerRequestHeaders(messageContext, preparationActionId, request)
        : undefined;
      if (resolveAuthorizationHeaders && !resolveAuthorizationHeaders({
          method: 'GET',
          path: '/v1/account/encryption/currentness',
        })) {
        return {
          status: 'rejected' as const,
          code: 'session_input_unauthorized' as const,
        };
      }

      if (
        pluginCaller
        && (
          typeof pluginCaller.contributionLocalId !== 'string'
          || typeof idempotencyKey !== 'string'
        )
      ) {
        return {
          status: 'rejected' as const,
          code: 'session_input_untrusted_assertion' as const,
        };
      }
      const pluginLocalId = pluginCaller
        ? derivePluginSessionInputLocalIdV1({
            caller: pluginCaller,
            sessionId,
            idempotencyKey: idempotencyKey!,
          })
        : undefined;
      const [{ readAgentRequestToSharedSession, buildPluginSessionInputAdmissionV1, buildCausalSessionInputAdmissionV1, buildWorkflowSessionInputAdmissionV2 }, { sendSessionMessage }, { isOriginalSessionInputExternalActionCustody, isOriginalSessionInputAccountActionCustody }, { resolveSessionMessageAdmissionTimeoutMs }, { hasStoredSessionCredentialProvenance }] = await Promise.all([import("@/session/services/sessionInputAdmissionIdentity"), import("@/session/services/sendSessionMessage"), import("@happier-dev/protocol/actions/externalActionBindingAuthority"), import("@/session/transport/shared/sessionTimeouts"), import("@/persistence")]);
      const pluginInputAdmission = pluginCaller
        ? buildPluginSessionInputAdmissionV1({
            caller: pluginCaller,
            surface: callerSurface,
            ...(source ? { source } : {}),
            ...(context?.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}),
          })
        : undefined;
      const admittedCaller = sessionInputSource && actionCaller?.kind === 'session'
        ? AgentStartSessionCallerV1Schema.safeParse(actionCaller) : null;
      if (admittedCaller && (!admittedCaller.success || admittedCaller.data.sessionId !== sessionInputSource?.sourceSessionId)) {
        return { status: 'rejected' as const, code: 'session_input_untrusted_assertion' as const };
      }
      // An approved replay consumes the depths its original admission stamped;
      // the source Turn's live witness has ended by the time a person decides.
      const replayedCaller = admittedCaller?.success
        && sameStrictJsonValue(context?.approvedActionReplay?.origin?.caller, actionCaller) ? admittedCaller.data : undefined;
      const turnDepth = replayedCaller ? replayedCaller.turnDepth
        : sessionInputSource ? params.getCurrentTurnWorkDepth?.(sessionInputSource.sourceTurnId) : undefined;
      // Credentialed daemon execution has an exact-turn reader but no bound
      // Session starter-depth getter. Agent admission consumes this same caller.
      const starterDepth = replayedCaller ? replayedCaller.starterDepth
        : sessionInputSource
        ? params.getCurrentSessionWorkDepth ? params.getCurrentSessionWorkDepth()
          : admittedCaller?.success ? admittedCaller.data.starterDepth : undefined
        : undefined;
      if (sessionInputSource && (turnDepth === undefined || starterDepth === undefined)) {
        return { status: 'rejected' as const, code: 'session_input_untrusted_assertion' as const };
      }
      // A user turn resets turn depth to zero, but cannot reset the Session or
      // background Run's immutable starter depth when it sends to another Session.
      const callerDepth = sessionInputSource && turnDepth !== undefined && starterDepth !== undefined
        ? readAgentStartCallerWorkDepthV1({ kind: 'session', sessionId: sessionInputSource.sourceSessionId, starterDepth, turnDepth })
        : undefined;
      const causalSessionInputAdmission = sessionInputSource && callerDepth !== undefined
        ? buildCausalSessionInputAdmissionV1({ ...sessionInputSource, callerDepth,
            ...(context?.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}) })
        : undefined;
      if (returnToSessionId !== undefined && (reply !== 'return' || context?.authority !== 'present_user'
        || actionCaller && actionCaller.kind !== 'host' || sessionInputSource
        || callerSurface !== 'ui' && callerSurface !== 'voice' && callerSurface !== 'cli')) {
        return { status: 'rejected' as const, code: 'session_input_untrusted_assertion' as const };
      }
      const humanOrigin = returnToSessionId === undefined ? undefined : { sessionId: returnToSessionId };
      const canonicalReplyIntent = reply === 'wait' || reply === 'return'
        ? { mode: reply, ...(humanOrigin ? { humanOrigin } : {}) } : undefined;
      if (reply === 'return' && !causalSessionInputAdmission && !humanOrigin) {
        return { status: 'rejected' as const, code: 'session_input_untrusted_assertion' as const };
      }
      const needsSourceReplyRpc = (reply === 'wait' || reply === 'return') && sessionInputSource !== undefined
        && params.sessionMessageReplyPublisher?.sessionId !== sessionInputSource.sourceSessionId;
      if (needsSourceReplyRpc && (!params.sessionActionRpcTransport || !context)) {
        return { ok: false, errorCode: 'session_reply_source_unavailable', error: 'session_reply_source_unavailable' };
      }
      const sourceReplyTransport = needsSourceReplyRpc && sessionInputSource
        ? await resolveTransportForSession(sessionInputSource.sourceSessionId, signal) : null;
      if (sourceReplyTransport && !sourceReplyTransport.ok) {
        return { ok: false, errorCode: 'session_reply_source_unavailable', error: 'session_reply_source_unavailable' };
      }

      const canRouteOriginalAccountInput = hasStoredSessionCredentialProvenance(credentials)
        && !externalActionRequest && !context?.rpcSessionAuthorization && !sessionInputSource;
      const dispatchOriginalInput = async (input: Readonly<Record<string, unknown>>): Promise<ActionExecuteResult> => {
        if (signal?.aborted) return { ok: false, errorCode: 'cancelled', error: 'cancelled', effectAttempted: false };
        const transport = await resolveTransportForSession(sessionId, signal, undefined, context?.expectedSessionAddress);
        if (!transport.ok) return { ok: false, errorCode: transport.code, error: transport.code, effectAttempted: false };
        const { resolveSessionInputTargetMachineId, resolveProtectedSessionInputActionTarget } = await import('@/session/services/sessionInputAdmissionIdentity');
        const machineId = resolveSessionInputTargetMachineId({ rawSession: transport.rawSession,
          decryptedMetadata: tryDecryptSessionOwnerMetadataView({ credentials, rawSession: transport.rawSession,
            accountEncryptionMode: transport.accountEncryptionCurrentness.mode }) });
        const selectedTarget = context?.externalActionTarget;
        if (!machineId || selectedTarget && (selectedTarget.kind === 'machine'
          ? selectedTarget.machineId !== machineId : selectedTarget.sessionId !== transport.sessionId)) {
          return { ok: true, result: rejectUnavailableSessionInputV1('session.message.requester_machine_target') };
        }
        const { projectExternalActionRequesterInvocationV1 } = await import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1');
        const accountId = readAccountIdFromToken(credentials.token);
        const homeId = context?.serverId ?? params.serverId ?? configuration.activeServerId;
        const serverIdentityId = context?.serverIdentityId ?? params.serverIdentityId ?? transport.homeServerIdentityId ?? undefined;
        const invocation = accountId ? projectExternalActionRequesterInvocationV1({
          actionId: 'session.message.send',
          context: { ...context, surface: callerSurface ?? context?.surface ?? 'cli', actionCaller: actionCaller ?? { kind: 'host' } },
          account: { accountId, serverId: homeId, serverIdentityId },
          target: { kind: 'machine', machineId },
        }) : null;
        if (!invocation) return { ok: true, result: { status: 'rejected', code: 'session_input_unauthorized' } };
        return await dispatchOriginalAccountAction({
          actionId: 'session.message.send',
          input: { ...input, sessionId: transport.sessionId },
          requestId: pluginCaller ? randomUUID() : context?.actionRequestId ?? randomUUID(),
          target: resolveProtectedSessionInputActionTarget({ sessionId: transport.sessionId, machineId,
            active: transport.rawSession.active !== false, privateInvocation: invocation }),
          invocation, credentials, authority: invocation.authority,
          serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
          serverIdentityId,
          ...(params.isCredentialCurrent ? { isCurrent: params.isCredentialCurrent } : {}),
          ...(signal ? { signal } : {}),
        });
      };

      const needsMcpInputRelay = callerSurface === 'mcp' && actionCaller?.kind === 'host'
        && messageMeta !== undefined;
      if ((pluginLocalId || needsMcpInputRelay) && authoredInput && !params.machineAdmissionTransport && canRouteOriginalAccountInput) {
        // The selected daemon admits the original Action input and prepares its
        // metadata. The MCP schema accepts authored context, not prepared metadata.
        const execution = await dispatchOriginalInput(authoredInput);
        if (execution.ok) return execution.result;
        if (!pluginLocalId) return execution;
        if (execution.effectAttempted === false) {
          const rejection = SessionInputAdmissionRejectionCodeV1Schema.safeParse(execution.errorCode);
          if (rejection.success && rejection.data !== 'session_input_target_unavailable') {
            return { status: 'rejected' as const, code: rejection.data };
          }
          if (execution.errorCode === 'cancelled') return { status: 'rejected' as const, code: 'session_input_cancelled' as const };
          if (execution.errorCode === 'credential_scope_denied' || isSignInRefusal(execution.errorCode)) {
            return { status: 'rejected' as const, code: 'session_input_unauthorized' as const };
          }
          return rejectUnavailableSessionInputV1('session.message.requester_dispatch', execution);
        }
        if (isActionOutcomeUnknownErrorCodeV1(execution.errorCode)) {
          return { status: 'outcomeUnknown' as const, localId: pluginLocalId, code: execution.errorCode };
        }
        return execution;
      }

      const authoredMessageText = String(message ?? '');

      // Declared attachments reach the canonical structured-input admission
      // owner before the Session writer, exactly as a Composer-authored draft
      // does. A retry first consults the durable Pending/transcript owner: the
      // plugin preparation callback is not an idempotent boundary and must not
      // run again after an outcome-unknown write.
      let admittedAttachmentMeta: Record<string, unknown> | undefined;
      let admittedComposerAttachments: readonly ComposerAttachmentInputV1[] = [];
      let admittedMessageText = authoredMessageText;
      let rejoinedMessageMeta: Record<string, unknown> | undefined;
      const prepareAttachmentTransport = async () => {
        const transport = await resolveTransportForSession(sessionId, signal,
          externalActionRequest && messageContext ? { context: messageContext, actionId: preparationActionId } : undefined,
          context?.expectedSessionAddress);
        if (transport.ok) return transport;
        if (isSignInRefusal(transport.code)) return { status: 'rejected' as const, code: 'session_input_unauthorized' as const };
        return rejectUnavailableSessionInputV1('session.message.attachment_target_lookup', { code: transport.code });
      };
      const composerAttachmentRegistry = params.resolveComposerAttachmentSendPreparation?.() ?? null;
      const prepareAttachmentsOnSession = params.composerAttachmentPreparationTarget === 'session';
      // A person's approval of a plugin Action grants no Session input. When the
      // root's requester is the installed Account, its input is ordinary Session
      // input; another requester keeps the root and Home refuses it, typed.
      const callerRoot = context?.externalActionExecutionAuthorization;
      const inputRoot = pluginCaller && callerRoot && callerRoot.binding.actionId !== 'session.message.send'
        && callerRoot.binding.accountId === callerRoot.binding.custodianAccountId ? undefined : callerRoot;
      let notifySessionAttachmentAcceptance: (() => Promise<unknown>) | undefined;
      if (attachments && attachments.length > 0) {
        if (!pluginCaller || !pluginLocalId) {
          return {
            status: 'rejected' as const,
            code: 'session_input_untrusted_assertion' as const,
          };
        }
        const transport = await prepareAttachmentTransport();
        if ('status' in transport) return transport;
        const { buildPluginSessionInputAttachmentDraftsV1 } = await import("@/session/composer/admitPluginSessionInputAttachmentsV1");
        let attachmentDrafts: ReturnType<typeof buildPluginSessionInputAttachmentDraftsV1>;
        try {
          attachmentDrafts = buildPluginSessionInputAttachmentDraftsV1({
            caller: pluginCaller,
            attachments: composerAttachmentRegistry,
            messageLocalId: pluginLocalId,
            authored: attachments,
          });
        } catch {
          return composerAttachmentRegistry
            ? { status: 'rejected' as const, code: 'session_input_invalid' as const }
            : rejectUnavailableSessionInputV1('session.message.attachment_registry');
        }
        const structuredInput = { v: 1 as const, composerAttachments: attachmentDrafts };
        const rawAttachmentMeta = { [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: structuredInput };
        let persisted: Awaited<ReturnType<typeof findPersistedSessionUserMessageAdmission>>;
        try {
          const { findPersistedSessionUserMessageAdmission } = await import("@/api/session/client/transcript/sessionUserMessageAdmissionRejoin");
          persisted = await findPersistedSessionUserMessageAdmission({
            token: params.credentials.token,
            sessionId: transport.sessionId,
            localId: pluginLocalId,
            ...(signal ? { signal } : {}),
            ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
            queryContext: transport.mode === 'plain'
              ? { encryptionMode: 'plain' }
              : {
                  encryptionMode: 'e2ee',
                  encryptionKey: transport.ctx.encryptionKey,
                  encryptionVariant: transport.ctx.encryptionVariant,
                },
          });
        } catch (error) {
          if (isAuthenticationError(error)) {
            return { status: 'rejected' as const, code: 'session_input_unauthorized' as const };
          }
          return {
            status: 'outcomeUnknown' as const,
            localId: pluginLocalId,
            code: 'session_input_rejoin_unavailable',
          };
        }
        if (persisted) {
          try {
            const { validateComposerAttachmentRejoinCorrespondenceV1 } = await import("@/session/services/admitSessionStructuredInputV1");
            validateComposerAttachmentRejoinCorrespondenceV1({
              meta: rawAttachmentMeta,
              preparedComposerAttachments: persisted.composerAttachments,
            });
          } catch {
            return {
              status: 'rejected' as const,
              code: 'session_input_idempotency_conflict' as const,
            };
          }
          admittedMessageText = persisted.text;
          rejoinedMessageMeta = persisted.meta;
          admittedComposerAttachments = persisted.composerAttachments;
        } else if (prepareAttachmentsOnSession) {
          // The Session prepares its own attachments before the message that would wake it.
          const resumed = await resumeInactiveSessionTransport({ transport, localId: pluginLocalId,
            effectActionId: 'session.message.send', waitForReady: true,
            // The wake belongs to this input, so it carries the same root, or none.
            ...(context ? { context: { ...context, externalActionExecutionAuthorization: inputRoot } } : {}), ...(signal ? { signal } : {}) });
          if (!resumed.ok) return rejectUnavailableSessionInputV1('session.message.attachment_resume', resumed);
          const rawResponse = await callSessionRpcForTransport(transport,
            SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_PREPARE_V1,
            { localId: pluginLocalId, text: authoredMessageText, structuredInput }, signal, null, { authorityCeiling: 'account_automation' });
          const response = SessionPendingMessageComposerAdmissionPrepareResponseV1Schema.safeParse(rawResponse);
          if (!response.success || !response.data.ok) {
            const code = response.success && !response.data.ok ? response.data.errorCode : readRpcErrorCode(rawResponse);
            if (code === 'composer_attachment_admission_failed') {
              return { status: 'rejected' as const, code: 'session_input_invalid' as const };
            }
            return code === 'not_authenticated'
              ? { status: 'rejected' as const, code: 'session_input_unauthorized' as const }
              : rejectUnavailableSessionInputV1('session.message.attachment_prepare', { code });
          }
          const prepared = response.data;
          try {
            const { admitSessionStructuredInputV1 } = await import("@/session/services/admitSessionStructuredInputV1");
            // Check the Session's response against the qualified drafts at the transport boundary.
            // The Session's daemon has already run the plugin callback.
            const admitted = admitSessionStructuredInputV1({
              text: prepared.text,
              meta: {
                [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: {
                  ...prepared.structuredInput, composerAttachments: attachmentDrafts,
                },
                ...(prepared.sessionMediaMetadata
                  ? { [prepared.sessionMediaMetadata.key]: prepared.sessionMediaMetadata.envelope } : {}),
              },
              preparedComposerAttachments: prepared.structuredInput.composerAttachments ?? [],
            });
            admittedMessageText = admitted.text;
            admittedAttachmentMeta = admitted.meta;
          } catch {
            return { status: 'rejected' as const, code: 'session_input_invalid' as const };
          }
          notifySessionAttachmentAcceptance = () => callSessionRpcForTransport(transport,
            SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_ACCEPTED_V1, {
              sessionId: transport.sessionId, localId: pluginLocalId,
              structuredInput: prepared.structuredInput, stagedMediaHandles: prepared.stagedMediaHandles,
              ...(prepared.stagedMediaReleaseIntents
                ? { stagedMediaReleaseIntents: prepared.stagedMediaReleaseIntents } : {}),
              ...(prepared.sessionMediaMetadata ? { sessionMediaMetadata: prepared.sessionMediaMetadata } : {}),
            }, undefined, undefined, { authorityCeiling: 'account_automation' });
        } else {
          const { admitPluginSessionInputAttachmentsV1 } = await import("@/session/composer/admitPluginSessionInputAttachmentsV1");
          const attachmentAdmission = await admitPluginSessionInputAttachmentsV1({
            attachments: composerAttachmentRegistry,
            caller: pluginCaller,
            sessionId: transport.sessionId,
            messageLocalId: pluginLocalId,
            text: authoredMessageText,
            authored: attachments,
            ...(signal ? { signal } : {}),
          });
          if (attachmentAdmission.status === 'rejected') {
            return attachmentAdmission;
          }
          admittedAttachmentMeta = attachmentAdmission.meta;
          admittedComposerAttachments = attachmentAdmission.attachments;
        }
      }

      if (hasRawSessionAttachmentSelectionV1(messageMeta)) {
        const ingress = RawIngressStructuredInputV1Schema.safeParse(messageMeta?.[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]);
        const preparationLocalId = pluginLocalId ?? (localId === undefined ? randomUUID() : readPendingLocalId(localId));
        if (!ingress.success || !preparationLocalId) {
          return { status: 'rejected' as const, code: 'session_input_invalid' as const };
        }
        localId = preparationLocalId;
        const transport = await prepareAttachmentTransport();
        if ('status' in transport) return transport;
        const legacyMeta = { [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: {
          v: 1 as const, sessionAttachments: ingress.data.sessionAttachments,
        } };
        const rawResponse = await callSessionRpcForTransport(transport,
          SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_PREPARE_V1,
          { localId: preparationLocalId, text: authoredMessageText,
            structuredInput: legacyMeta[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1] }, signal, null);
        const response = SessionPendingMessageComposerAdmissionPrepareResponseV1Schema.safeParse(rawResponse);
        if (rawResponse && typeof rawResponse === 'object' && 'ok' in rawResponse && rawResponse.ok === false) {
          const errorCode = response.success && !response.data.ok
            && response.data.errorCode === 'session_attachment_upload_checkpoint_stale'
            ? response.data.errorCode : readRpcErrorCode(rawResponse) ?? 'session_rpc_failed';
          return { ok: false, errorCode, error: errorCode };
        }
        const unsupported = { ok: false as const, errorCode: 'session_input_target_update_required', error: 'session_input_target_update_required' };
        if (!response.success || !response.data.ok || !response.data.sessionAttachmentMetadata) return unsupported;
        const descriptors = response.data.sessionAttachmentMetadata.envelope.payload.attachments;
        if (descriptors.some(descriptor => !descriptor.sha256)) return unsupported;
        try {
          const { validateComposerAttachmentRejoinCorrespondenceV1 } = await import("@/session/services/admitSessionStructuredInputV1");
          validateComposerAttachmentRejoinCorrespondenceV1({ meta: legacyMeta,
            preparedComposerAttachments: [], preparedSessionAttachments: descriptors });
        } catch { return unsupported; }
        const { projectSessionAttachmentInputV1 } = await import("@/session/attachments/projectRawIngressSessionAttachmentsV1");
        const projected = projectSessionAttachmentInputV1({ text: authoredMessageText,
          meta: { ...(messageMeta ?? {}), ...(admittedAttachmentMeta ?? {}) },
          uploaded: descriptors.map(descriptor => buildUploadedAttachment(descriptor)) });
        if (projected.text !== response.data.text) return unsupported;
        admittedAttachmentMeta = projected.meta;
        admittedMessageText = projected.text;
      }

      const dispatchMessageHook = async (canonicalSessionId: string, source: 'plugin' | 'user') => {
        try {
          await dispatchSessionLifecycleHookEvent({
            eventId: 'session.message.send',
            happySessionId: canonicalSessionId,
            payload: {
              sessionId: canonicalSessionId,
              text: admittedMessageText,
              source,
            },
          });
        } catch {
          // Hook dispatch is best-effort so a misbehaving plugin cannot break message send.
        }
      };

      // Both admissions resolve the Session again inside the send service, so
      // the exact Home's feature snapshot this dependency is already bound to
      // must travel with them; without it that second resolution decides
      // `sharing.session` for a Home it never observed.
      const sendServerFeaturesSnapshot = await readServerFeaturesSnapshot();
      const sendModelSelection = {
        serverIdentityId: context?.serverIdentityId ?? params.serverIdentityId,
        ...(sendServerFeaturesSnapshot ? { serverFeaturesSnapshot: sendServerFeaturesSnapshot } : {}),
        ...(modelSelectionInput ? { modelSelectionInput } : {}),
        // Full selections spent admission in the Action executor. Flat aliases
        // consume the same membership owner once their receiver identity is known.
        ...(!modelSelection && normalizedModelOverride !== undefined ? { modelInputConstraints: [
          context?.callerInputConstraints, callerInputConstraints ?? context?.externalActionCredential?.grant,
        ] } : {}),
        ...(normalizedPermissionModeOverride ? { permissionModeOverride: normalizedPermissionModeOverride } : {}),
        ...(modelSelection ? { modelSelectionUpdatedAt: modelSelection.updatedAt } : {}),
      } as const;
      const explicitForgeEvidence = readSessionInputForgeEvidenceV1(messageMeta);
      const sendMessageMeta = messageMeta || admittedAttachmentMeta || displayText ? {
        ...(messageMeta ?? {}),
        ...(admittedAttachmentMeta ?? {}),
        ...(displayText ? { displayText } : {}),
        // Explicit authored evidence already crossed the canonical Action
        // schema. Preserve it while prepared structured input keeps precedence.
        ...(explicitForgeEvidence ? { forgeEvidence: explicitForgeEvidence } : {}),
      } : undefined;

      const workflowCaller = actionCaller?.kind === 'workflowRun' ? actionCaller : null;
      const workflow = workflowCaller ? context?.workflowSessionInput : undefined;
      if (workflowCaller && (!workflow || workflow.runId !== workflowCaller.runId)) {
        return { status: 'rejected' as const, code: 'session_input_untrusted_assertion' as const };
      }
      const workflowPermissionCeiling = normalizedPermissionModeOverride
        ? parseAgentPermissionIntentV1Alias(normalizedPermissionModeOverride) : workflowCaller?.authorization.admittedPermissionCeiling;
      if (workflowCaller && !workflowPermissionCeiling) {
        return { status: 'rejected' as const, code: 'session_input_invalid' as const };
      }
      const workflowInputAdmission = workflow && workflowCaller && workflowPermissionCeiling
        ? buildWorkflowSessionInputAdmissionV2(workflow, { requestedPermissionCeiling: workflowPermissionCeiling,
            ...(canonicalReplyIntent ? { replyIntent: canonicalReplyIntent } : {}),
            ...(workflowCaller.authorization.sourceAuthority ? { sourceAuthority: workflowCaller.authorization.sourceAuthority } : {}),
            ...(context?.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}),
          }) : undefined;
      const workflowLocalId = workflow ? deriveWorkflowSessionInputLocalIdV2(workflow) : undefined;
      const protectedInputAdmission = pluginInputAdmission ?? causalSessionInputAdmission ?? workflowInputAdmission;
      const replyCredentials = params.credentials;
      const sentAtMs = Date.now();
      let resolvedSendSessionTarget: import('@/session/services/sendSessionMessage').ResolvedSessionTransportTarget | undefined;
      const settleCanonicalReply = async (sent: Extract<SendSessionMessageResult, { ok: true }>, admission: SessionMessageSendResultV1) => {
        if ((reply !== 'wait' && reply !== 'return') || (admission.status !== 'accepted' && admission.status !== 'alreadyAccepted')) return admission;
        // The Home holds this answer for the person whose message it was, not for the Session that asked.
        const sentAsPerson = resolvedSendSessionTarget !== undefined
          && readAgentRequestToSharedSession(resolvedSendSessionTarget.rawSession, protectedInputAdmission?.request) !== null;
        const address = { credentials: replyCredentials, sessionId: sent.sessionId, localId: admission.localId,
          ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
          ...(sessionInputSource && !sentAsPerson && params.sessionMessageReplyPublisher ? { sourceSession: params.sessionMessageReplyPublisher } : {}) };
        const observe = async (operation: 'inline' | 'release', observationSignal?: AbortSignal) => {
          observationSignal?.throwIfAborted();
          if (sourceReplyTransport?.ok && context && !sentAsPerson) {
            const { signal: _observerSignal, ...sourceContext } = context;
            const input = SessionMessageReplyObservationRequestV1Schema.parse({
              requestSessionId: sent.sessionId, requestLocalId: admission.localId, operation,
            });
            return SessionMessageReplyMutationResultV1Schema.parse(await callSessionActionRpc(sourceReplyTransport,
              SESSION_RPC_METHODS.SESSION_MESSAGE_REPLY_OBSERVE_V1, input,
              { ...sourceContext, ...(observationSignal ? { signal: observationSignal } : {}) }));
          }
          const { mutateSessionMessageReplyObservation } = await import("@/session/services/sessionMessageReply");
          return mutateSessionMessageReplyObservation({ ...address, operation, ...(observationSignal ? { signal: observationSignal } : {}) });
        };
        if (reply === 'return') {
          try {
            const released = await observe('release');
            if (released.ok) return admission;
          } catch { /* The original admitted work is retained for a safe observation retry. */ }
          return { ok: false as const, errorCode: 'session_reply_return_unavailable', error: 'session_reply_return_unavailable',
            details: { admission } };
        }
        const deadlineMs = timeoutSeconds === undefined ? undefined : Date.now() + timeoutSeconds * 1000;
        const { projectTurnFailureSettlement, waitForSessionInputResult } = await import("@/session/services/sendSessionMessage");
        // The reply wait starts at admission and includes Pending delivery.
        // Observer mutations share the budget. The admitted input has its own lifetime.
        const deadline = deadlineMs === undefined ? undefined : openSessionInputWaitDeadline(deadlineMs, signal);
        const observationSignal = deadline?.signal ?? signal;
        const release = async () => {
          try { await observe('release', observationSignal); }
          catch { /* Accepted input and original progress survive an unavailable observer. */ }
        };
        const failObservation = async (code: string, runtimeIssueV1?: SessionRuntimeIssueV1,
          failureCause?: ActionFailureCauseV1) => {
          const errorCode = code === 'cancelled' && deadline?.expired() && !signal?.aborted
            ? 'session_reply_timeout' : code;
          if (errorCode !== 'session_not_found') await release();
          const error = errorCode === 'permission_mode_not_granted'
            ? 'Choose an allowed permission mode or ask the session owner for permission to approve prompts.'
            : errorCode === 'not_authenticated' ? NOT_AUTHENTICATED_MESSAGE : errorCode;
          return { ok: false as const, errorCode, error, ...(failureCause ? { failureCause } : {}),
            details: { admission, ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}) } };
        };
        const accountPending = sentAsPerson || context?.accountPendingSessionId === sent.sessionId;
        const executionBinding = context?.externalActionExecutionAuthorization?.binding;
        try {
          const observed = await waitForSessionInputResult({ credentials: replyCredentials,
            idOrPrefix: sent.sessionId, localId: admission.localId, observeReply: true,
            observePendingSendToolOutcome: recipient?.kind !== 'execution_run',
            ...(resolvedSendSessionTarget && replyCredentials === params.credentials
              ? { resolvedSessionTarget: resolvedSendSessionTarget } : {}),
            ...(recipient?.kind === 'execution_run' ? { recipient } : {}),
            ...(accountPending ? { scope: 'user' as const } : {}),
            ...((serverId ?? params.serverId) ? { serverId: serverId ?? params.serverId } : {}),
            ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
            // The API-token executor is the one projection with no Session socket; Home holds its wait.
            ...(executionBinding && 'credentialId' in executionBinding && isOriginalSessionInputAccountActionCustody(executionBinding)
              ? { observeThroughHomeReplyWait: true } : {}),
            observation: { kind: 'no_deadline' },
            ...(sendServerFeaturesSnapshot ? { serverFeaturesSnapshot: sendServerFeaturesSnapshot } : {}),
            ...(observationSignal ? { signal: observationSignal } : {}),
          });
          if (!observed.ok) return await failObservation(observed.code, undefined, observed.failureCause);
          const blocked = observed.blockedSend && projectSessionMessageSendActionResult(observed.blockedSend);
          if (blocked) {
            await release();
            return blocked;
          }
          if (observed.blockedReason) {
            return await failObservation(observed.blockedReason,
              observed.result.kind === 'failed' ? observed.result.runtimeIssueV1 : undefined);
          }
          if (observed.pendingSendToolOutcome) {
            await release();
            return { status: 'replied', localId: admission.localId, outcome: observed.pendingSendToolOutcome,
              ...(observed.inputMessageRef ? { inputMessageRef: observed.inputMessageRef } : {}) };
          }
          const result = observed.result;
          const saved = observed.replyOutcome;
          const outcome = result.kind === 'final_text' && result.messageRef
            && saved?.kind === 'answer' && 'result' in saved
            && saved.result.sessionId === result.messageRef.session.sessionId
            && saved.result.messageId === result.messageRef.messageId
            ? { kind: 'answer' as const, text: result.text, messageRef: result.messageRef }
            : result.kind === 'cancelled' && result.partialText !== undefined && result.messageRef
              && saved?.kind === 'cancelled' && 'result' in saved
              && saved.result.sessionId === result.messageRef.session.sessionId && saved.result.messageId === result.messageRef.messageId
              ? { kind: 'cancelled' as const, partialText: result.partialText, messageRef: result.messageRef }
            : result.kind === 'failed' && saved?.kind === 'failed'
              ? { ...saved, ...(result.runtimeIssueV1 ? { runtimeIssueV1: result.runtimeIssueV1 } : {}) }
            : result.kind === 'fulfilled' && !('result' in result.outcome)
              ? result.outcome : null;
          if (!outcome) return await failObservation('session_reply_unavailable');
          const consumed = await observe('inline', observationSignal);
          if (!consumed.ok) return await failObservation(consumed.error);
          if (outcome.kind === 'failed') {
            return projectTurnFailureSettlement(outcome, admission.localId);
          }
          const outsideText = outcome.kind === 'terminal_no_result' && recipient?.kind !== 'execution_run'
            && resolvedSendSessionTarget?.rawSession.currentStorageState === 'machine_only'
            ? await import('@/session/services/readOutsideReplyText').then(({ readOutsideReplyText }) => readOutsideReplyText({
              token: replyCredentials.token, target: resolvedSendSessionTarget!, localId: admission.localId, sentAtMs,
              ...(observationSignal ? { signal: observationSignal } : {}) })) : null;
          return { status: 'replied', localId: admission.localId,
            outcome: outsideText === null ? outcome : { kind: 'answer', text: outsideText },
            ...(observed.inputMessageRef ? { inputMessageRef: observed.inputMessageRef } : {}) };
        } catch (error) {
          if (error instanceof SignedHomeAuthorizationHttpError) {
            await release();
            const { failure } = error;
            return { ...failure, details: { ...(isRecord(failure.details) ? failure.details : {}), admission } };
          }
          return await failObservation(observationSignal?.aborted ? 'cancelled' : 'session_reply_unavailable');
        } finally {
          deadline?.dispose();
        }
      };
      // Local authority stays bound to its own Session. Standalone/other-Session
      // callers spend their admitted original requester's read custody instead.
      const invokeBoundSessionRpc = params.invokeBoundSessionRpc;
      const { readRequesterAccountActionContext, resolveReceivedSessionRequester } = await import('@/daemon/sessionEncryption/requesterAccountActionContext');
      const requester = readRequesterAccountActionContext(context?.externalActionExecutionAuthorization);
      // A signed request of this computer's own Account (its API token) reads the Run as that Account.
      const installedReader = context?.externalActionExecutionAuthorization && resolveReceivedSessionRequester(context) === null
        ? params.credentials : undefined;
      const runReader = requester ?? (installedReader ? { credentials: installedReader, isCurrent: async () => true,
        serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl() } : null);
      const readExecutionRun: Parameters<typeof sendSessionMessage>[0]['readExecutionRun'] = invokeBoundSessionRpc && sessionId === params.sessionId
        ? async (request: Readonly<{ sessionId: string; runId: string; signal?: AbortSignal }>) => (
            request.sessionId === params.sessionId
              ? invokeBoundSessionRpc(SESSION_RPC_METHODS.EXECUTION_RUN_GET, { runId: request.runId }, request.signal)
              : { ok: false, errorCode: 'execution_run_scope_mismatch' }
          )
        : runReader ? async request => {
            if (request.sessionId !== sessionId) return { ok: false, errorCode: 'execution_run_scope_mismatch' };
            if (!await runReader.isCurrent()) return { ok: false, errorCode: 'not_authenticated' };
            const { getExecutionRun } = await import('@/session/services/executionRuns');
            const result = await runWithServerHttpBaseUrl(runReader.serverHttpBaseUrl, () => getExecutionRun({
              ...request.crypto,
              token: runReader.credentials.token,
              sessionId: request.sessionId,
              request: { runId: request.runId },
              ...(context?.authority === 'account_automation' ? { authorityCeiling: 'account_automation' as const } : {}),
              ...(request.signal ? { signal: request.signal } : {}),
            }));
            if (!await runReader.isCurrent()) return { ok: false, errorCode: 'not_authenticated' };
            return result.ok ? result.data : { ok: false, errorCode: result.code };
          } : undefined;
      // A caller's Session key can support Ask. Write-only encrypted Send keeps its existing content refusal,
      // unless the owner's own computer proved the token and compared the key.
      const provenLimitedToken = readProvenLimitedApiToken(context?.externalActionExecutionAuthorization);
      const provenSender = provenLimitedToken && params.installedCredentials ? { provenSenderCredentials: params.installedCredentials } : {};
      const usesRequesterKey = reply === 'wait' || provenLimitedToken;
      const hostSessionMaterial = usesRequesterKey ? undefined : readHostExactSessionMaterial(params, sessionId);
      const exactSessionMaterial = usesRequesterKey
        ? readRequesterApiTokenExactSessionMaterial(context?.externalActionExecutionAuthorization, sessionId) : hostSessionMaterial;
      // Such a host can't open the owner metadata that names this Session's Machine; it is that Machine.
      // The same holds for an encrypted guest's Run: its key opens only the Sessions its own steps started here.
      const hostTargetMachine = (hostSessionMaterial || params.credentials.heldWorkflowRun) && params.explicitMachineId ? { targetMachineId: params.explicitMachineId } : {};
      const directTarget = params.machineActionDirectTargetTransport;
      const machineResumeTransport: Parameters<typeof sendSessionMessage>[0]['machineResumeTransport'] = directTarget
        ? (method, request, options) => directTarget.invoke(method, request, context?.authority === 'present_user'
          ? { ...options, localActionContext: context }
          : options)
        : undefined;
      if (protectedInputAdmission) {
        const [{ sendSessionMessage }, { resolveSessionMessageAdmissionTimeoutMs }] = await Promise.all([import("@/session/services/sendSessionMessage"), import("@/session/transport/shared/sessionTimeouts")]);
        // Another person's Agent here has no Account key. Their other Session on this computer opens with that Session's own key.
        const ownSessionHere = provenLimitedToken || hostSessionMaterial || params.credentials.encryption ? undefined
          : await params.openRequesterSessionHere?.(sessionId, signal);
        const protectedResult = await sendSessionMessage({
          onResolvedSessionTarget: target => { resolvedSendSessionTarget = target; },
          ...(readExecutionRun ? { readExecutionRun } : {}),
          explicitMessageSend: source?.recovery?.kind !== 'emptyReply',
          ...(actionCaller?.kind === 'session' ? { callerSessionId: actionCaller.sessionId } : {}),
          ...(source?.recovery ? { recovery: source.recovery } : {}),
          ...(source?.recovery?.kind === 'emptyReply' ? { resumeInactiveSession: false } : {}),
          executionAuthority: context?.presentUserSessionSend ? 'present_user' : context?.authority,
          ...(inputRoot ? { callerInputAuthorization: inputRoot } : {}),
          credentials: params.credentials,
          idOrPrefix: sessionId,
          serverId: context?.serverId ?? params.serverId ?? configuration.activeServerId,
          ...(context?.expectedSessionAddress ? { expectedSessionAddress: context.expectedSessionAddress } : {}),
          ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
          ...provenSender,
          ...hostTargetMachine,
          ...(ownSessionHere ? { exactSessionMaterial: { sessionId, material: ownSessionHere.material }, targetRunsHere: ownSessionHere,
            ...(params.explicitMachineId ? { targetMachineId: params.explicitMachineId } : {}) } : {}),
          message: admittedMessageText,
          ...(recipient ? { recipient } : {}),
          requestedAction,
          wait: false,
          timeoutMs: reply === undefined ? normalizedTimeoutSeconds * 1000 : resolveSessionMessageAdmissionTimeoutMs(),
          ...(reply === 'wait' ? { startTimeoutMs: normalizedTimeoutSeconds * 1000 } : {}),
          ...(canonicalReplyIntent ? { replyIntent: canonicalReplyIntent } : {}),
          ...(pluginLocalId ?? workflowLocalId
            ? { localId: pluginLocalId ?? workflowLocalId }
            : typeof localId === 'string' && localId.trim().length > 0
              ? { localId }
              : {}),
          inputAdmission: protectedInputAdmission,
          ...(rejoinedMessageMeta
            ? { messageMeta: rejoinedMessageMeta }
            : sendMessageMeta
            ? { messageMeta: sendMessageMeta }
            : {}),
          ...(params.machineAdmissionTransport
            ? { machineAdmissionTransport: params.machineAdmissionTransport }
            : {}),
          ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
          ...(machineResumeTransport && directTarget ? { machineResumeTransport, machineResumeTransportMachineId: directTarget.machineId } : {}),
          ...sendModelSelection,
          ...(signal ? { signal } : {}),
        }).finally(() => ownSessionHere?.material.dataEncryptionKey.fill(0));
        if (!protectedResult.ok && (protectedResult.code === 'machine_admission_transport_unavailable'
          || protectedResult.code === 'session_reply_return_unavailable'
          || protectedResult.code === 'credential_scope_denied' || protectedResult.code === 'encryption_material_unavailable'
          || protectedResult.code === 'timeout' && protectedResult.failureCause)) {
          return {
            ok: false,
            errorCode: protectedResult.code,
            error: protectedResult.message ?? (protectedResult.code === 'encryption_material_unavailable'
              ? ACCOUNT_KEY_NOT_HERE.error : protectedResult.code),
            ...(protectedResult.failureCause ? { failureCause: protectedResult.failureCause } : {}),
            ...(protectedResult.admissionResult ? { details: { admission: protectedResult.admissionResult } } : {}),
          };
        }
        const admissionResult = projectSessionMessageSendActionResult(protectedResult);
        if (!admissionResult) {
          return rejectUnavailableSessionInputV1('session.message.protected_admission_result', { code: protectedResult.ok ? undefined : protectedResult.code });
        }
        if (!protectedResult.ok || protectedResult.suppressed) return admissionResult;
        const canonicalSessionId = typeof protectedResult.sessionId === 'string'
          && protectedResult.sessionId.trim().length > 0
          ? protectedResult.sessionId
          : sessionId;
        if (
          composerAttachmentRegistry
          && !prepareAttachmentsOnSession
          && (admissionResult.status === 'accepted' || admissionResult.status === 'alreadyAccepted')
        ) {
          const { notifyComposerAttachmentsAfterMessageAccepted } = await import("@/session/composer/notifyComposerAttachmentsAfterMessageAccepted");
          notifyComposerAttachmentsAfterMessageAccepted({
            sessionId: canonicalSessionId,
            localId: admissionResult.localId,
            attachments: admittedComposerAttachments,
            notify: ({ attachment, event, signal: notificationSignal }) => (
              composerAttachmentRegistry.afterMessageAccepted({
                attachment,
                event,
                signal: notificationSignal,
              })
            ),
            signal: signal ?? new AbortController().signal,
          });
        }
        if (admissionResult.status === 'accepted' || admissionResult.status === 'alreadyAccepted') {
          void notifySessionAttachmentAcceptance?.().catch(() => undefined);
        }
        await dispatchMessageHook(canonicalSessionId, pluginCaller ? 'plugin' : 'user');
        return settleCanonicalReply(protectedResult, admissionResult);
      }

      const executionRunLocalId = recipient?.kind === 'execution_run'
        ? (typeof localId === 'string' && localId.trim().length > 0 ? localId : randomUUID())
        : undefined;
      // The person's own message also brings their saved mode and Action choices to a computer that missed them.
      const bringsChoices = callerSurface === 'cli' && context?.authority === 'present_user' && !externalActionRequest
        && !sessionInputSource && (!actionCaller || actionCaller.kind === 'host');
      let choicesTold = false;
      const pinnedPendingMachineId = context?.accountPendingSessionId === sessionId
        ? params.explicitMachineId ?? (context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.machineId : undefined)
        : undefined;
      const sendInput = (waitsAtHome?: true) => sendSessionMessage({
        ...(pinnedPendingMachineId ? { waitsAtHome: true, targetMachineId: pinnedPendingMachineId }
          : waitsAtHome ? { waitsAtHome } : {}),
        onResolvedSessionTarget: target => {
          resolvedSendSessionTarget = target;
          if (!bringsChoices || choicesTold) return;
          choicesTold = true;
          void import('@/session/services/tellSessionsElsewhere')
            .then(({ tellSessionElsewhere }) => tellSessionElsewhere({ credentials: replyCredentials }, target));
        },
        ...(readExecutionRun ? { readExecutionRun } : {}),
        explicitMessageSend: true,
        ...(context?.authority ? { executionAuthority: context.authority } : {}),
        ...(actionCaller?.kind === 'session' ? { callerSessionId: actionCaller.sessionId } : {}),
        ...(context?.externalActionExecutionAuthorization ? { callerInputAuthorization: context.externalActionExecutionAuthorization } : {}),
        credentials: replyCredentials,
        idOrPrefix: sessionId,
        serverId: context?.serverId ?? params.serverId ?? configuration.activeServerId,
        ...(context?.expectedSessionAddress ? { expectedSessionAddress: context.expectedSessionAddress } : {}),
        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
        ...provenSender,
        ...hostTargetMachine,
        message: admittedMessageText,
        ...(recipient ? { recipient } : {}),
        ...(sendMessageMeta ? { messageMeta: sendMessageMeta } : {}),
        requestedAction,
        // Original Session input and the shared root-bounded Refine child are
        // protected host producers regardless of their original surface.
        // Session/plugin callers retain their causal proofs above.
        ...(inputAdmission ? { inputAdmission } : (reply !== undefined || callerSurface === 'cli' || callerSurface === 'ui' || callerSurface === 'voice' || context?.externalActionExecutionAuthorization
          && (isOriginalSessionInputExternalActionCustody(context.externalActionExecutionAuthorization.binding)
            || isScmRefineInputPurposeV1({ authorization: context.externalActionExecutionAuthorization,
              effectActionId: 'session.message.send', sessionId, localId, requestedAction, recipient,
              machineId: context.defaultSessionMachineId
                ?? (context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.machineId : undefined) })))
          && (!actionCaller || actionCaller.kind === 'host')
          ? { inputAdmission: buildTrustedHostSessionInputAdmissionV1(callerSurface, context?.actionRequestAttributionV1) }
          : {}),
        wait: false,
        timeoutMs: reply === undefined ? normalizedTimeoutSeconds * 1000 : resolveSessionMessageAdmissionTimeoutMs(),
        ...(reply === 'wait' ? { startTimeoutMs: normalizedTimeoutSeconds * 1000 } : {}),
        ...(canonicalReplyIntent ? { replyIntent: canonicalReplyIntent } : {}),
        ...(context?.authority ? { executionAuthority: context.authority } : {}),
        // A caller-retained localId makes an ambiguous send retryable: the
        // durable pending queue is keyed by it, so resubmitting rejoins the
        // existing input instead of enqueuing a second message.
        ...(executionRunLocalId
          ? { localId: executionRunLocalId }
          : typeof localId === 'string' && localId.trim().length > 0
            ? { localId }
            : {}),
        ...sendModelSelection,
        ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
        ...(params.machineAdmissionTransport
          ? { machineAdmissionTransport: params.machineAdmissionTransport }
          : {}),
        ...(machineResumeTransport && directTarget ? { machineResumeTransport, machineResumeTransportMachineId: directTarget.machineId } : {}),
        ...(signal ? { signal } : {}),
      });
      let result = await sendInput();
      if (!result.ok && result.code === 'machine_admission_transport_unavailable'
        && (!actionCaller || actionCaller.kind === 'host')
        && canRouteOriginalAccountInput) {
        // Standalone host children use the same ingress as a top-level
        // protected Send when no authenticated Machine socket is available.
        const execution = await dispatchOriginalInput({ message: admittedMessageText, requestedAction,
          ...(recipient ? { recipient } : {}), ...(executionRunLocalId ? { localId: executionRunLocalId } : localId ? { localId } : {}),
          ...(messageMeta || admittedAttachmentMeta ? { messageMeta: { ...(messageMeta ?? {}), ...(admittedAttachmentMeta ?? {}) } } : {}),
          ...(displayText ? { displayText } : {}),
          ...(permissionModeOverride ? { permissionModeOverride } : {}),
          ...(modelOverride !== undefined ? { modelOverride } : {}), ...(providerConnectionId !== undefined ? { providerConnectionId } : {}),
          ...(reply === undefined ? { timeoutSeconds: normalizedTimeoutSeconds }
            : { reply, ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }) }) });
        // As in the App: an approved request's answer reaches such a Session through the Home, like its person's messages.
        if (!isActionRefusedWithoutRequesterSignInV1(execution)
          || !isHostApprovalResultInputV1({ authority: context?.authority, actionCaller, localId })) return execution.ok ? execution.result : execution;
        result = await sendInput(true);
      }
      const admissionResult = projectSessionMessageSendActionResult(result);
      if (!result.ok) {
        if (admissionResult) return admissionResult;
        return {
          ok: false,
          errorCode: result.code,
          error: result.code,
          ...(result.candidates ? { candidates: result.candidates } : {}),
          ...(result.message ? { message: result.message } : {}),
          ...(result.failureCause ? { failureCause: result.failureCause } : {}),
          ...(result.providerError ? { details: result.providerError }
            : result.failureCause && result.admissionResult ? { details: { admission: result.admissionResult } } : {}),
        };
      }
      const canonicalSessionId = typeof result.sessionId === 'string' && result.sessionId.trim().length > 0
        ? result.sessionId
        : sessionId;
      await dispatchMessageHook(canonicalSessionId, 'user');
      // A successful send always projects an accepted admission from its
      // resolved local id, even for the legacy unprotected writer response.
      if (!admissionResult) throw new Error('Successful Session send is missing its admission projection');
      return settleCanonicalReply(result, admissionResult);
    },

    sessionMessageReply: async ({ sessionId, requestLocalId, reply, reviewDecision, context, serverId, signal }) => {
      if (reviewDecision) {
        if (context.externalActionExecutionAuthorization
          && !context.externalActionExecutionAuthorization.binding.approvalDecisionAdmission) {
          return { v: 1 as const, ok: false as const, error: 'forbidden' as const };
        }
        if (context.authority !== 'present_user' || await projectAccountAdmission(serverId ?? undefined, context)) {
          return { v: 1 as const, ok: false as const, error: 'forbidden' as const };
        }
        const credentials = params.credentials;
        if (!credentials) return { v: 1 as const, ok: false as const, error: 'unavailable' as const };
        await assertProjectRequesterCurrent(context);
        const { mutateSessionMessageReplyObservation } = await import("@/session/services/sessionMessageReply");
        return withProjectHome(() => mutateSessionMessageReplyObservation({ credentials,
          sessionId, localId: requestLocalId, operation: reviewDecision,
          resolveAuthorizationHeaders: request => resolveServerRequestHeaders(context, 'approval.request.decide', request),
          ...(signal ? { signal } : {}) }));
      }
      if (!params.sessionMessageReplyPublisher) {
        // Credentialed daemon/CLI executors route back to the receiving
        // Session's existing publisher; only that owner can fulfill its input.
        const transport = await resolveTransportForSession(sessionId, signal, { context, actionId: 'session.message.reply' });
        if (!transport.ok) return { v: 1 as const, ok: false as const, error: 'unavailable' as const };
        return SessionMessageReplyMutationResultV1Schema.parse(await callSessionActionRpc(transport,
          'session.message.reply', { sessionId, requestLocalId, reply }, { ...context, ...(signal ? { signal } : {}) }));
      }
      if (sessionId !== params.sessionMessageReplyPublisher.sessionId) return { v: 1 as const, ok: false as const, error: 'forbidden' as const };
      const source = context.sessionInputSource === undefined ? undefined
        : SessionInputSourceSessionV1Schema.safeParse(context.sessionInputSource);
      if (source && (!source.success || source.data.sourceSessionId !== sessionId)) {
        return { v: 1 as const, ok: false as const, error: 'forbidden' as const };
      }
      return params.sessionMessageReplyPublisher.publishSessionMessageReply({ requestLocalId, reply,
        ...(source?.success ? { sourceTurnId: source.data.sourceTurnId } : {}) },
        signal ? { signal } : undefined);
    },
  };
}
