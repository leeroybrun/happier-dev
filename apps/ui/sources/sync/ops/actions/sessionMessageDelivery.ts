import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { SESSION_MESSAGE_SEND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import type { SessionAttachmentHandleV1 } from '@happier-dev/protocol/transfers/sessions/sessionAttachmentHandleV1';
import { ActionExecuteFailureSchema, projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { supportsMachineOperationProtocolCapabilityV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { supportsSessionMessageInputJsonSchema } from '@happier-dev/protocol/actions/actionInputJsonSchemaValidation';
import { withSessionMessageModelSelectionV1 } from '@happier-dev/protocol/providers/model-selection';
import { buildTrustedHostSessionInputAdmissionV1, buildUnavailableSessionInputTargetFailureV1, rejectUnavailableSessionInputV1, supportsAccountPendingForSessionInput } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { isApprovalResultRouteAwayV1 } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { isHostApprovalResultInputV1 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { readConflictingSessionMessageArrival } from '@/sync/api/session/sessionMessageInvocationApi';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { isSessionAccessRecipient } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { resolveMachineReachability } from '@/sync/domains/machines/reachability/machineReachability';
import { isActionRefusedWithoutRequesterSignInV1, refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { MachineAvailabilityDiagnosticV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { isSessionMachineNotSharedV1, refuseSessionMachineNotSharedV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { isMachineAwayUntilOwnDeviceStartsIt, isMachineStartedByWaitingInput } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import type { HomeResumeIntent } from '@/sync/domains/session/input/types';
import { storage } from '@/sync/domains/state/storage';
import { renewLentConnectedAccountsInContext } from '@/sync/ops/connectedAccounts/renewLentConnectedAccounts';
import { resolveSessionMessageMachineId, type readMachineControlTargetForSessionAuthority } from '@/sync/ops/sessionMachineTarget';
import { SessionSnapshotReadError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { projectServerScopedSessionSendMessageResult, sendSessionMessageWithServerScope, STALE_SESSION_ATTACHMENTS } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionSendMessage';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { captureLazyActionAccountContext, withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';
import { executeAccountHomeCloudAction, isActionMachineMissingAtHome, readActionMachineAtHome } from '@/sync/api/externalActionAccountTransport';
import { randomUUID } from '@/platform/randomUUID';
import { readSessionExplicitStopV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { endSessionStopHold } from './endSessionStopHold';
import { tellSessionElsewhere } from '@/sync/ops/sessions/tellSessionsElsewhere';
import { createUiAccountAction } from './accountActionDeps';
import { readSessionMessageInputSchema } from './sessionMessageInputSchema';

export type SessionMessageDelivery = (
  args: Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0],
  homeResume?: HomeResumeIntent,
) => ReturnType<NonNullable<ActionExecutorDeps['sessionSendMessage']>>;

export function projectSessionMessageTarget({ session, target }: Awaited<ReturnType<typeof readMachineControlTargetForSessionAuthority>>) {
  const metadata = readSessionOwnerMetadataView(session);
  const processStartTime = metadata?.hostProcessStartTimeMs;
  const processFingerprint = metadata?.hostProcessInstanceFingerprint;
  const machineId = resolveSessionMessageMachineId(session, target);
  return { sessionId: session.id, machineId, runtimePlacement: session.runtimePlacement, encryptionMode: session.encryptionMode, archived: session.archivedAt != null,
    stopped: session.active === false, start: session[SESSION_OWNER_METADATA_PROJECTION],
    stopHold: metadata ? readSessionExplicitStopV1FromMetadata(metadata) : null,
    isRecipient: isSessionAccessRecipient(session.access, session.accessLevel),
    hostOccurrence: [metadata?.hostPid ?? null, typeof processStartTime === 'number' ? processStartTime : null,
      typeof processFingerprint === 'string' ? processFingerprint : null] as const };
}

type AuthoredStructuredInput = Extract<Parameters<SessionMessageDelivery>[0]['authoredInput'], { message: string }>['structuredInput'];

export const preparedSessionMessageTarget = Symbol('preparedSessionMessageTarget');
export type SessionMessageTargetContext = ActionExecutorContext & {
  readonly [preparedSessionMessageTarget]?: Readonly<{
    serverId: string;
    accountId: string;
    endpointUrl: string;
    credentialAuthorityKind: LazyActionAccountContext['credentialAuthorityKind'];
    facts: ReturnType<typeof projectSessionMessageTarget>;
  }>;
};

export async function deliverSessionMessageToAccountPending(
  args: Parameters<SessionMessageDelivery>[0],
  resumeWhenAvailable?: boolean,
) {
  const { sessionId, message, serverId, recipient, requestedAction, displayText, messageMeta, permissionModeOverride, localId, signal } = args;
  const hostAdmissionOrigin = args.inputAdmission
    ? { kind: 'action' as const, admission: args.inputAdmission }
    : args.callerSurface === 'voice' ? 'voice' as const : undefined;
  const metaOverrides = permissionModeOverride ? { ...messageMeta, permissionMode: permissionModeOverride } : messageMeta;
  return projectServerScopedSessionSendMessageResult(await sendSessionMessageWithServerScope({
    sessionId, message, messageLocalId: localId, serverId, recipient, requestedAction, displayText,
    metaOverrides: args.modelSelection ? withSessionMessageModelSelectionV1(metaOverrides, args.modelSelection) : metaOverrides,
    hostAdmissionOrigin, signal, resumeWhenAvailable,
  }));
}

export type SessionMessageComposerSubmission = Readonly<{
    sourceComposerRef: import('@happier-dev/protocol/plugins/ui/composerRef').ComposerRefV1;
    isCurrent: () => boolean;
    /** What is attached, in the host's own words, when the approval is the only place the person sees it. */
    reviewLabel?: string;
    legacyAttachments?: Readonly<{
      drafts: readonly import('@/components/sessions/attachments/attachmentDraftModel').AttachmentDraft[];
      config: import('@/sync/domains/transfers/ops/uploadSessionAttachment').AttachmentsUploadConfig;
      originalMessage: string;
      onUploadedDraftCheckpoint: (checkpoint: import('@/components/sessions/attachments/uploadAttachmentDraftsToSession').AttachmentTargetUploadedDraftCheckpoint) => Promise<void> | void;
      onUploadedDraftCheckpointStale: (attempt: Readonly<Pick<import('@/components/sessions/attachments/uploadAttachmentDraftsToSession').AttachmentTargetUploadedDraftCheckpoint,
        'target' | 'executionTarget' | 'messageLocalId'>> & Readonly<{
          handles: readonly import('@happier-dev/protocol/transfers/sessions/sessionAttachmentHandleV1').SessionAttachmentHandleV1[];
        }>) => void;
    }>;
  }>;

/** One Home transport owns delivery, target schema admission and Composer attachment custody. */
export function createSessionMessageDelivery(params: Readonly<{
  account?: LazyActionAccountContext;
  composerSubmission?: SessionMessageComposerSubmission;
  /** A person wrote this message in the App. */
  authoredInApp?: boolean;
  readTarget: (account: LazyActionAccountContext, sessionId: string, signal?: AbortSignal)
    => ReturnType<typeof readMachineControlTargetForSessionAuthority>;
  assertExpectedAccount: (account: Pick<LazyActionAccountContext, 'accountId'>, context?: ActionExecutorContext) => void;
  /** Starts a stopped Session and waits until it answers; what it returns says why it didn't. */
  startStoppedSession: (account: LazyActionAccountContext, stopped: Awaited<ReturnType<typeof readMachineControlTargetForSessionAuthority>>,
    context: ActionExecutorContext) => Promise<ActionExecuteFailure | null>;
  /** The message goes out now, and this call then lasts until the Session answers it. */
  onReplyAwaited?: (signal?: AbortSignal) => void;
}>): SessionMessageDelivery {
  const accountContext = params.account;
  const composerSubmission = params.composerSubmission;
  const readAccountSessionControlTarget = params.readTarget;
  const assertExpectedActionAccount = params.assertExpectedAccount;
  return async (args, homeResume) => {
    const { sessionId, serverId, localId, signal } = args;
    const requiresReplyCustody = args.reply === 'wait' || args.reply === 'return';
    if (composerSubmission && (!composerSubmission.isCurrent() || signal?.aborted)) {
      return { ok: false, errorCode: 'session_account_scope_retired', error: 'session_account_scope_retired' };
    }
    if (!args.authoredInput) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
    // Dispatch has resolved the exact Home. Borrow its Account for
    // reply/input custody; the remote Action still authorizes the
    // resolved target and requester.
    const ownedAccount = !accountContext && serverId
      ? await captureLazyActionAccountContext(serverId, signal) : null;
    const account = accountContext ?? ownedAccount;
    if (!account) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
    try {
      if (ownedAccount) assertExpectedActionAccount(account, args.context);
      account.assertCurrent();
      throwIfAborted(signal);
      const { [preparedSessionMessageTarget]: prepared, ...actionContext } = args.context as SessionMessageTargetContext;
      const currentPreparation = prepared?.facts.sessionId === sessionId
        && prepared.serverId === account.serverId && prepared.accountId === account.accountId
        && prepared.endpointUrl === account.endpointUrl && prepared.credentialAuthorityKind === account.credentialAuthorityKind
        ? prepared : undefined;
      let target: ReturnType<typeof projectSessionMessageTarget>;
      try {
        target = currentPreparation?.facts ?? projectSessionMessageTarget(await readAccountSessionControlTarget(account, sessionId, signal));
      } catch (error) {
        if (error instanceof SessionSnapshotReadError && error.errorCode === 'not_found') {
          return buildUnavailableSessionInputTargetFailureV1();
        }
        throw error;
      }
      // The Session's own host stores the message, so what the person reads travels with it.
      const authoredInput = args.displayText !== undefined && 'message' in args.authoredInput
        ? { ...args.authoredInput, messageMeta: { ...args.authoredInput.messageMeta, displayText: args.displayText } }
        : args.authoredInput;
      if (target.archived) return { ok: false, errorCode: 'session_input_archived', error: 'session_input_archived', effectAttempted: false };
      if (target.runtimePlacement?.kind === 'home') {
        if (args.sessionInputSource || composerSubmission?.legacyAttachments) {
          return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.message.send' };
        }
        const execution = await executeAccountHomeCloudAction({
          account, actionId: SESSION_MESSAGE_SEND_ACTION_ID_V1, input: { ...authoredInput, sessionId },
          sessionEncryptionMode: target.encryptionMode, requestId: actionContext.actionRequestId ?? randomUUID(),
          context: { ...actionContext, actionCaller: args.actionCaller ?? actionContext.actionCaller }, signal,
        });
        return execution.ok ? execution.result : execution;
      }
      const { machineId, isRecipient, hostOccurrence } = target;
      const machine = !isRecipient && machineId !== null
        ? resolveServerScopedMachine(storage.getState(), account.serverId, machineId) : null;
      // The Home keeps the message and starts the computer for it, so this request need not stay open meanwhile.
      const pendingForManagedStart = (machine?.managedInputRuntime?.state === 'starting'
          || machine?.managedInputRuntime?.wakeState === 'asleep'
          || machine != null && isMachineAwayUntilOwnDeviceStartsIt(account.accountLifetime.scope, machine))
        && args.requestedAction?.kind !== 'reset_start';
      const reachability = machine ? resolveMachineReachability(account.accountLifetime.scope, machine) : 'unknown';
      // An ordinary message waits for a Machine that is away, unless the Home itself starts that Machine.
      const mayWaitForMachine = args.requestedAction?.kind === 'enqueue' && machine?.managedMachineRef === null;
      const pendingWhileOffline = mayWaitForMachine && reachability === 'unreachable';
      // That Machine runs the Session without the person's sign-in, and the Action below would carry it there.
      const startsWithoutSignIn = isMachineStartedByWaitingInput(machine);
      const pendingWithoutSignIn = startsWithoutSignIn && args.requestedAction?.kind !== 'reset_start';
      // While the Session runs, it takes its person's files itself and names them in the message before that waits.
      const takesFiles = (pendingWithoutSignIn || mayWaitForMachine) && !target.stopped;
      // Ordinary Send can use the transport's exact Machine read. Input with a target-schema or upload step
      // still needs to know whether the Home shows the Machine before contacting it.
      const requiresTargetInputSchema = requiresReplyCustody || !('message' in authoredInput)
        || authoredInput.structuredInput !== undefined || authoredInput.recipient !== undefined
        || authoredInput.idempotencyKey !== undefined || authoredInput.forgeEvidence !== undefined
        || args.actionCaller?.kind === 'plugin' || args.sessionInputSource !== undefined
        || args.context.authority === 'account_automation' || composerSubmission?.legacyAttachments !== undefined;
      const authoredByPerson = params.authoredInApp === true && args.context.surface === 'ui';
      const checksStoppedMachineVisibility = authoredByPerson && target.stopped && !isRecipient && machineId !== null;
      const hiddenByHome = checksStoppedMachineVisibility
        && (requiresTargetInputSchema || startsWithoutSignIn)
        && (await readActionMachineAtHome(account, machineId, signal)).notFound;
      const pendingForHiddenMachine = hiddenByHome && args.requestedAction?.kind === 'enqueue';
      // A message to a Session that isn't running asks for its start; one that is only queued follows its sender's setting.
      // A guest rarely sees the owner's computer, so the Home decides for them whether it answers.
      const asksForStart = pendingForManagedStart ? homeResume !== 'queue_only'
        : args.requestedAction?.kind === 'enqueue'
        ? homeResume === 'when_available' || homeResume === 'while_reachable' && (isRecipient || reachability === 'reachable')
        : target.stopped && args.requestedAction?.kind !== 'reset_start';
      // The Machine starts a stopped Session for any message it is handed, so one that is only queued isn't handed to it.
      const onlyQueued = homeResume === 'queue_only' && target.stopped;
      // A finished approval's answer may wait at its own Home for an away computer, a cloud computer included.
      const isApprovalResult = isHostApprovalResultInputV1({ authority: args.context.authority,
        actionCaller: args.actionCaller, localId });
      // The Home derives the queued sender from the Account, so its envelope carries no requester of its own.
      const approvalResultAdmission = isApprovalResult ? buildTrustedHostSessionInputAdmissionV1('mcp') : undefined;
      const requester = args.context.actionRequestAttributionV1?.requester;
      const approvalResultMayWait = isApprovalResult && args.requestedAction?.kind === 'enqueue'
        && machine !== null
        && (!args.context.actionRequestAttributionV1
          || requester != null && requester.accountId === account.accountId && requester.serverId === account.serverIdentityId);
      const allowsForgeEvidence = isApprovalResult ? !(pendingForManagedStart || pendingWhileOffline || pendingForHiddenMachine)
        : isRecipient && !pendingForHiddenMachine;
      const canWaitAtHome = account.credentialAuthorityKind === 'account'
        && (!args.actionCaller || args.actionCaller.kind === 'host')
        && (isApprovalResult ? approvalResultMayWait
          : args.context.authority !== 'account_automation' && !args.context.actionRequestAttributionV1)
        && args.context.externalActionTarget?.kind !== 'machine'
        && !args.context.externalActionExecutionAuthorization
        && !args.sessionInputSource && (takesFiles || !composerSubmission?.legacyAttachments)
        && 'message' in args.authoredInput
        && (allowsForgeEvidence || args.authoredInput.forgeEvidence === undefined)
        && supportsAccountPendingForSessionInput({ ...args.authoredInput,
          // The Home is a guest's only way to the Session, and it can't wait: the answer arrives there like any other.
          ...(isRecipient && args.reply !== 'return' ? { reply: undefined, wait: undefined } : {}),
          ...(takesFiles && args.authoredInput.structuredInput
            ? { structuredInput: { ...args.authoredInput.structuredInput, sessionAttachments: undefined } } : {}),
          request: (approvalResultAdmission ?? args.inputAdmission)?.request });
      const waitAtHome = async (resumeWhenAvailable?: true, withFiles?: Pick<typeof args, 'message' | 'messageMeta'>) => {
        if (resumeWhenAvailable && target.stopped && !isRecipient && !isApprovalResult) {
          await renewLentConnectedAccountsInContext(account, target, signal);
        }
        const waiting = await withActionAccountRequestSignal(account, signal, pendingSignal =>
          deliverSessionMessageToAccountPending({ ...args, ...withFiles, serverId: account.serverId, signal: pendingSignal,
            ...(approvalResultAdmission ? { inputAdmission: approvalResultAdmission } : {}) },
          resumeWhenAvailable ?? (homeResume === 'queue_only' ? false : undefined)));
        if (resumeWhenAvailable && authoredByPerson && 'status' in waiting && waiting.status === 'accepted') {
          endSessionStopHold({ accountLifetime: account.accountOnlyLifetime, sessionId, seen: target.stopHold });
        }
        if (authoredByPerson && pendingWithoutSignIn) tellSessionElsewhere(account.accountOnlyLifetime, sessionId);
        return waiting;
      };
      // The Session takes the person's files; the message then names each by the handle it got for it.
      const uploadFiles = async (executionMachineId: string, structuredInput: AuthoredStructuredInput) => {
        const files = composerSubmission?.legacyAttachments;
        if (!files) return null;
        if (!localId) return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        const { uploadSessionMessageAttachmentDrafts } = await import('@/components/sessions/attachments/uploadSessionMessageAttachmentDrafts');
        const uploaded = await uploadSessionMessageAttachmentDrafts({
          target: { serverId: account.serverId, accountId: account.accountId, sessionId },
          executionTarget: { serverId: account.serverId, machineId: executionMachineId },
          drafts: files.drafts, config: files.config,
          onUploadedDraftCheckpoint: files.onUploadedDraftCheckpoint,
          messageLocalId: localId, ...(signal ? { signal } : {}),
          isCurrent: () => account.accountLifetime.isCurrent() && composerSubmission.isCurrent(),
        });
        if (!uploaded) return rejectUnavailableSessionInputV1('session.message.composer_attachment_upload');
        if ('ok' in uploaded) return uploaded;
        const { reconcileBrowserContextPictures } = await import('@/sync/domains/session/input/browserContext');
        const { appendPictureStepNotes } = await import('@/components/sessions/attachments/pictureStepNotes');
        return { message: appendPictureStepNotes(files.originalMessage, files.drafts),
          structuredInput: { v: 1 as const, ...structuredInput, sessionAttachments: uploaded.map(attachment => attachment.attachmentHandle),
            ...(structuredInput?.browserContext ? { browserContext: reconcileBrowserContextPictures(structuredInput.browserContext, uploaded) } : {}) } };
      };
      const forgetStaleFiles = (executionMachineId: string, handles: readonly SessionAttachmentHandleV1[]) => {
        if (localId) composerSubmission?.legacyAttachments?.onUploadedDraftCheckpointStale({
          target: { serverId: account.serverId, accountId: account.accountId, sessionId },
          executionTarget: { serverId: account.serverId, machineId: executionMachineId }, messageLocalId: localId, handles,
        });
      };
      // The running Session takes the files first, so the waiting message no longer depends on their upload.
      const waitWithFiles = async (executionMachineId: string, resumeWhenAvailable?: true, taken?: Awaited<ReturnType<typeof uploadFiles>>) => {
        const structuredInput = args.authoredInput && 'message' in args.authoredInput ? args.authoredInput.structuredInput : undefined;
        const files = taken ?? await uploadFiles(executionMachineId, structuredInput);
        if (files && !('message' in files)) return files;
        const waiting = await waitAtHome(resumeWhenAvailable, files ? { message: files.message,
          messageMeta: { ...args.messageMeta, [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: files.structuredInput } } : undefined);
        if (files && 'ok' in waiting && waiting.errorCode === STALE_SESSION_ATTACHMENTS) {
          forgetStaleFiles(executionMachineId, files.structuredInput.sessionAttachments);
        }
        return waiting;
      };
      const queueApprovalResult = async () => {
        // A cloud computer's own route would have started it for this message; the Home does so instead.
        const queued = await waitAtHome(machine?.managedMachineRef && !pendingWithoutSignIn && target.stopped ? true : undefined);
        if (!('ok' in queued) || queued.errorCode !== 'session_input_idempotency_conflict' || !localId) return queued;
        const arrival = await readConflictingSessionMessageArrival({ scope: account.accountLifetime.scope, sessionId, localId,
          message: args.message, isCurrent: account.accountLifetime.isCurrent });
        return arrival === 'arrived' ? { status: 'alreadyAccepted' as const, localId }
          : arrival === 'absent' ? { status: 'outcomeUnknown' as const, localId, code: queued.errorCode } : queued;
      };
      if (isApprovalResult && canWaitAtHome && (pendingWhileOffline || pendingWithoutSignIn)) return await queueApprovalResult();
      const queueIfAway = (errorCode: string | null | undefined) => isApprovalResult && canWaitAtHome
        && isApprovalResultRouteAwayV1(errorCode) ? queueApprovalResult() : null;
      if (!isApprovalResult && canWaitAtHome
        && (isRecipient || pendingForManagedStart || pendingWhileOffline || pendingForHiddenMachine || pendingWithoutSignIn || onlyQueued)) {
        // Home owns exact placement and activation for a managed computer that starts or
        // sleeps and for ordinary offline enqueue. Other immediate input keeps its Action route.
        if (takesFiles && machineId) return await waitWithFiles(machineId, asksForStart ? true : undefined);
        if (pendingWithoutSignIn) return await waitAtHome(asksForStart ? true : undefined);
        const waiting = await waitAtHome((isRecipient || pendingForManagedStart || pendingWhileOffline) && asksForStart ? true : undefined);
        const start = args.context.hostReviewedChild?.preparedChildren?.find(child => child.role === 'managed-wake');
        if (start && pendingForManagedStart && asksForStart && 'status' in waiting && waiting.status === 'accepted') {
          // The Home has the message. A start that fails here leaves it waiting, and the computer's page says why.
          await args.context.hostReviewedChild?.invoke(start).catch(() => undefined);
        }
        // The Home keeps it. Whether the Session starts for a guest is up to its owner's computer, so nobody can call it sent yet.
        return isRecipient && target.stopped && 'status' in waiting && waiting.status === 'accepted'
          ? { status: 'held' as const, localId: waiting.localId, code: 'session_input_target_unavailable' as const } : waiting;
      }
      // The Home knew before the app that this Machine is away. It handed the message to nobody, so it waits there.
      const waitsAfterRefusal = (refusal: Pick<ActionExecuteFailure, 'errorCode' | 'details'>) => !isApprovalResult && canWaitAtHome && mayWaitForMachine
        && refusal.errorCode === 'target_unavailable'
        && MachineAvailabilityDiagnosticV1Schema.safeParse(refusal.details).data?.reason === 'machine_offline';
      if (!isApprovalResult && isSessionMachineNotSharedV1({ role: isRecipient ? 'recipient' : 'owner', machineId })) return refuseSessionMachineNotSharedV1();
      const unavailableMachine = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' } as const;
      if (!machineId || hiddenByHome) return unavailableMachine;
      // The Home didn't take it, and the transport would refuse it. Say so before anything is read or uploaded there.
      if (startsWithoutSignIn) return refuseActionOnSessionWithoutRequesterSignInV1();
      // Relay the validated authored variant, not its local text/metadata projection.
      const authoredTargetInput = { ...authoredInput, sessionId };
      let input = authoredTargetInput;
      const context: ActionExecutorContext = { ...actionContext, actionCaller: args.actionCaller ?? args.context.actionCaller,
        serverId: account.serverId, runtimeAccountId: account.accountId,
        externalActionTarget: { kind: 'machine', machineId } };
      const execute = createUiAccountAction({ account });
      let advertisedInputSchema: object | undefined;
      if (requiresReplyCustody) {
        // Overlap independent machine capability HTTP read and target input-schema RPC while keeping capability refusal precedence first.
        const [machinesOutcome, schemaOutcome] = await Promise.allSettled([
          withActionAccountRequestSignal(account, signal, ownedSignal => readMachineRows({
            readTransport: account.readTransport, request: (path, init) => account.request(path, { ...init, signal: ownedSignal }),
            machineIds: [machineId], signal: ownedSignal })),
          readSessionMessageInputSchema({ account, sessionId, hostOccurrence, machineId, context, signal }),
        ]);
        if (machinesOutcome.status === 'rejected') throw machinesOutcome.reason;
        account.assertCurrent();
        throwIfAborted(signal);
        const row = machinesOutcome.value.get(machineId);
        const machine = row?.revokedAt === null && row.replacedByMachineId === null ? row : null;
        if (!supportsMachineOperationProtocolCapabilityV1(machine?.operationProtocolCapabilities, 'sessionMessageReply')) {
          return { ok: false, errorCode: 'session_input_target_update_required', error: 'session_input_target_update_required' };
        }
        if (schemaOutcome.status === 'rejected') {
          throwIfAborted(signal);
          account.assertCurrent();
          return { ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable',
            failureCause: projectActionFailureCauseV1(schemaOutcome.reason, 'session.message.input_schema') };
        }
        advertisedInputSchema = schemaOutcome.value;
        account.assertCurrent();
        throwIfAborted(signal);
        if (!supportsSessionMessageInputJsonSchema(advertisedInputSchema, input)) {
          return { ok: false, errorCode: 'session_input_target_update_required', error: 'session_input_target_update_required' };
        }
      } else if (requiresTargetInputSchema) {
        try {
          advertisedInputSchema = await readSessionMessageInputSchema({ account, sessionId, hostOccurrence, machineId, context, signal });
        } catch (error) {
          throwIfAborted(signal);
          account.assertCurrent();
          const refusal = normalizeActionExecutorThrownError(error);
          const queued = isApprovalResult ? await queueIfAway(refusal.errorCode) : null;
          if (queued) return queued;
          if (waitsAfterRefusal(refusal)) return await waitWithFiles(machineId, asksForStart ? true : undefined);
          const failureCause = projectActionFailureCauseV1(error, 'session.message.input_schema');
          return { ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable', failureCause };
        }
        account.assertCurrent();
        throwIfAborted(signal);
        if (!supportsSessionMessageInputJsonSchema(advertisedInputSchema, input)) {
          return { ok: false, errorCode: 'session_input_target_update_required', error: 'session_input_target_update_required' };
        }
      }
      // Only a running Session takes files; the message alone would start it, but the files go first.
      if (localId && composerSubmission?.legacyAttachments && 'message' in input && target.stopped) {
        const refused = await params.startStoppedSession(account, await readAccountSessionControlTarget(account, sessionId, signal),
          { ...context, ...(signal ? { signal } : {}) });
        if (refused) return refused;
      }
      let files: Awaited<ReturnType<typeof uploadFiles>> = null;
      if ('message' in input) {
        files = await uploadFiles(machineId, input.structuredInput);
        if (files && !('message' in files)) return files;
        if (files) input = { ...input, ...files };
      }
      let preparedAttachments: Awaited<ReturnType<typeof import('@/sync/domains/transfers/ops/prepareTargetComposerAttachments').prepareTargetComposerAttachments>> = null;
      if (composerSubmission && 'message' in input && input.structuredInput?.composerAttachments?.length) {
        if (!localId || !composerSubmission.isCurrent() || signal?.aborted) {
          return { ok: false, errorCode: 'session_account_scope_retired', error: 'session_account_scope_retired' };
        }
        const { prepareTargetComposerAttachments } = await import('@/sync/domains/transfers/ops/prepareTargetComposerAttachments');
        preparedAttachments = await prepareTargetComposerAttachments({
          attachments: input.structuredInput.composerAttachments,
          sourceComposerRef: composerSubmission.sourceComposerRef,
          targetComposerRef: { kind: 'session', sessionId },
          executionTarget: { serverId: account.serverId, machineId },
          messageLocalId: localId, signal, isCurrent: () => account.accountLifetime.isCurrent() && composerSubmission.isCurrent(),
        });
        if (!preparedAttachments) return rejectUnavailableSessionInputV1('session.message.composer_attachment_prepare');
        const { RawIngressStructuredInputV1Schema } = await import('@happier-dev/protocol/runtime/input/structuredInputV1');
        input = { ...input, structuredInput: RawIngressStructuredInputV1Schema.parse({
          ...input.structuredInput, composerAttachments: preparedAttachments.attachments,
        }) };
        if (!composerSubmission.isCurrent() || !account.accountLifetime.isCurrent() || signal?.aborted) {
          await preparedAttachments.releaseOnRejection();
          return { ok: false, errorCode: 'session_account_scope_retired', error: 'session_account_scope_retired' };
        }
      }
      if (input !== authoredTargetInput && advertisedInputSchema && !supportsSessionMessageInputJsonSchema(advertisedInputSchema, input)) {
        await preparedAttachments?.releaseOnRejection();
        return { ok: false, errorCode: 'session_input_target_update_required', error: 'session_input_target_update_required' };
      }
      if (args.reply === 'wait') params.onReplyAwaited?.(signal);
      let result: Awaited<ReturnType<typeof execute>>;
      try {
        result = await execute({ actionId: 'session.message.send', input, context, ...(signal ? { signal } : {}) });
      } catch (error) {
        const queued = isApprovalResult ? await queueIfAway(normalizeActionExecutorThrownError(error).errorCode) : null;
        if (queued) return queued;
        throw error;
      }
      if (checksStoppedMachineVisibility && !requiresTargetInputSchema && isActionMachineMissingAtHome(result)) {
        // An exact miss leaves the message untouched. Home's waiting-input admission can say whether it may wait.
        return canWaitAtHome && args.requestedAction?.kind === 'enqueue' ? await waitAtHome() : unavailableMachine;
      }
      const failure = ActionExecuteFailureSchema.safeParse(result);
      const queued = failure.success ? await queueIfAway(failure.data.errorCode) : null;
      if (queued) return queued;
      if (failure.success && waitsAfterRefusal(failure.data)) return await waitWithFiles(machineId, asksForStart ? true : undefined, files);
      // The app's Machine list didn't say yet that this Machine runs the Session without the person's sign-in. Nothing was sent.
      if (failure.success && isActionRefusedWithoutRequesterSignInV1(failure.data)) {
        if (canWaitAtHome && args.requestedAction?.kind !== 'reset_start') {
          if (isApprovalResult) return await queueApprovalResult();
          return files ? await waitWithFiles(machineId, asksForStart ? true : undefined, files)
            : await waitAtHome(asksForStart ? true : undefined);
        }
      }
      if (failure.success && failure.data.errorCode === STALE_SESSION_ATTACHMENTS
        && composerSubmission?.legacyAttachments && localId && 'message' in input) {
        forgetStaleFiles(machineId, input.structuredInput?.sessionAttachments ?? []);
        await preparedAttachments?.releaseOnRejection();
        return result;
      }
      const { SessionMessageSendResultV1Schema } = await import('@happier-dev/protocol/sessions/messages/sessionInputAdmission');
      const receipt = SessionMessageSendResultV1Schema.safeParse(result);
      if (preparedAttachments && receipt.success && (receipt.data.status === 'rejected'
        || receipt.data.status === 'alreadyAccepted' || receipt.data.status === 'replied')) {
        await preparedAttachments.releaseOnRejection();
      }
      return result;
    } finally {
      ownedAccount?.dispose();
    }
  };
}
