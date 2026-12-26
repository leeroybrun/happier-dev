import { DECISION_ACTION_IDS, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { SETTINGS_DECLARATION_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/settingsDeclarationActionIdsV1';
import { VOICE_BRIEF_REQUEST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/voiceConversationActionIdsV1';
import { SettingsDeclarationActionOutputSchemasV1 } from '@happier-dev/protocol/actions/settingsDeclarationActionFamily';
import { ActionApprovalRequestCreatedResultSchema, isActionOutcomeUnknownErrorCodeV1, parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ScmOperationOutcomeSchema } from '@happier-dev/protocol/scm/operationOutcome';
import { ApprovalRequestStatusSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { SessionMessageSendActionResultV1Schema, SessionMessageSendResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SessionSpawnNewActionResultV1Schema, type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';

import { t } from '@/text';
import { describeActionExecutionPrerequisite, resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { splitVoiceApprovalAsk } from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { resolveSessionSpawnNewResultFailureMessage } from '@/sync/ops/actions/sessionSpawnFailurePresentation';
import { resolveVoiceExecutionSpec, VOICE_ACTION_EXECUTE_TOOL_NAME } from '@/voice/tools/voiceActionExecution';
import { summarizeReviewedForm } from '@/voice/visual/voiceReviewedForm';
import type { LocalVoiceAgentToolResultEntry } from '@/voice/tools/localVoiceEffectOutcomeCustody';

const [, , settingsSetActionId] = SETTINGS_DECLARATION_ACTION_IDS_V1;
const [approvalRequestDecideActionId] = DECISION_ACTION_IDS;

export type SpokenActionOutcome = string | Readonly<{ kind: 'delegated_reply' }>;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function isHeldApprovalToolResult(value: unknown): boolean {
  const envelope = record(value);
  return envelope?.ok === false && envelope.errorCode === 'approval_result_held';
}

export function resolveSessionMemoryOffSpokenOutcome(result: unknown): string | null {
  const envelope = record(result);
  return envelope?.ok === false && envelope.errorCode === 'action_disabled'
    && record(envelope.details)?.reason === 'session_memory_off'
    ? t('voiceSurface.sessionMemoryOff') : null;
}

/** These Actions have an owner-produced disposition, rather than a model-authored answer. */
export function readSpokenActionOutcomeOwner(toolName: string, input: unknown) {
  const requestedActionId = resolveVoiceExecutionSpec(toolName, input)?.id;
  const owner = ([settingsSetActionId, approvalRequestDecideActionId, SESSION_MESSAGE_SEND_ACTION_ID_V1,
    SESSION_SPAWN_NEW_ACTION_ID_V1, VOICE_BRIEF_REQUEST_ACTION_ID_V1] as const)
    .find(actionId => requestedActionId === actionId) ?? null;
  if (owner === SESSION_MESSAGE_SEND_ACTION_ID_V1) {
    const args = record(toolName === VOICE_ACTION_EXECUTE_TOOL_NAME ? record(input)?.input : input);
    // An explicit answer belongs to the existing wait/return lifecycle.
    if (args?.reply === 'wait' || args?.reply === 'return' || args?.wait === true) return null;
  }
  return owner;
}

/** Direct tools flatten the envelope; action_execute retains it. Transport metadata and a previous presentation are not owner output. */
function readOwnerOutput(envelope: Record<string, unknown>) {
  const { ok: _ok, summary: _summary, ...result } = record(envelope.result) ?? envelope;
  const { ask, body } = splitVoiceApprovalAsk(result);
  return { body, ask: ask.voiceApprovalGuidance ? ask : splitVoiceApprovalAsk(envelope).ask };
}

export function readDeliveredAnswerSessionId(result: unknown): string | undefined {
  const envelope = record(result);
  if (envelope?.ok !== true) return undefined;
  const { body } = readOwnerOutput(envelope);
  if (body.status !== 'replied') return undefined;
  const reply = SessionMessageSendResultV1Schema.safeParse(body).data;
  if (reply?.status !== 'replied' || reply.outcome.kind !== 'answer'
    || !('text' in reply.outcome) || !reply.outcome.text.trim()) return undefined;
  const messageRef = 'messageRef' in reply.outcome ? reply.outcome.messageRef : reply.inputMessageRef;
  return messageRef?.session.sessionId;
}

/** While its request is open, no Action has done anything: say so, and what the person has to do. */
export function resolveOpenRequestOutcome(result: unknown): string | null {
  const envelope = record(result);
  if (envelope?.ok !== true) return null;
  const { body, ask } = readOwnerOutput(envelope);
  const request = ActionApprovalRequestCreatedResultSchema.safeParse(body);
  if (!request.success) return null;
  if (ask.voiceApprovalGuidance === 'tap_required') return t('voiceSurface.approvalTapRequired');
  const { browserForm } = request.data;
  return [ask.voiceApprovalQuestion, browserForm && summarizeReviewedForm(browserForm), t('voiceSurface.approvalAnswerRequired')].filter(Boolean).join(' ');
}

/** The send worked as a call, yet no Agent has the message: it waits, was turned away, or nobody knows. Also behind a yes. */
export function isMessageNotDelivered(result: unknown): boolean {
  const envelope = record(result);
  if (envelope?.ok !== true) return false;
  const { body } = readOwnerOutput(envelope);
  const sent = SessionMessageSendActionResultV1Schema.safeParse(record(body.execution)?.result ?? body);
  if (!sent.success) return false;
  if ('kind' in sent.data) return sent.data.results.some(({ result }) => !result.ok || isWaitingOrRefused(result.result.status));
  return isWaitingOrRefused(sent.data.status);
}
const isWaitingOrRefused = (status: string) => status === 'held' || status === 'rejected' || status === 'outcomeUnknown';

/** What a Git Action reports beside its result, also behind a yes: files it kept, or why it did not work. */
export function readGitReport(result: unknown): Readonly<{ worked: boolean; says: string }> | null {
  const envelope = record(result);
  if (envelope?.ok !== true) return null;
  const { body } = readOwnerOutput(envelope);
  const outcome = ScmOperationOutcomeSchema.safeParse((record(record(body.execution)?.result) ?? body).outcome).data;
  if (!outcome?.message) return null;
  const worked = outcome.kind === 'succeeded';
  return { worked, says: worked ? `${t('common.done')}. ${outcome.message}` : outcome.message };
}

/** A message that was not sent; when the person's access is why, the App's own words for that refusal follow. */
function describeUnsentMessage(errorCode: unknown): string {
  const notSent = t('session.askRecord.notSent');
  const refusedAccess = errorCode === 'session_access_forbidden' || errorCode === 'session_input_unauthorized'
    || describeActionExecutionPrerequisite(errorCode)?.recovery === 'access';
  return refusedAccess ? `${notSent}. ${resolveActionExecutionFailureMessage({ ok: false, errorCode }, notSent)}` : notSent;
}

/** Present the saved value/decision disposition; an accepted or pending call is not completion. */
export function resolveSpokenActionOutcome(entry: LocalVoiceAgentToolResultEntry, options?: Readonly<{
  resolveSentToLabel?: (input: Readonly<Record<string, unknown>> | null) => string | null;
}>): SpokenActionOutcome | null {
  if (isHeldApprovalToolResult(entry.result)) return t('voiceSurface.approvalResultHeld');
  const memoryOff = resolveSessionMemoryOffSpokenOutcome(entry.result);
  if (memoryOff) return memoryOff;
  const envelope = record(entry.result);
  if (envelope?.ok === false && (envelope.errorCode ?? envelope.code) === 'human_interrupted') {
    const explanation = record(envelope.details)?.explanation;
    if (typeof explanation === 'string') return explanation;
  }
  if (envelope?.ok === false && (envelope.errorCode ?? envelope.code) === 'present_user_required') {
    return t('voiceSurface.approvalTapRequired');
  }
  if (envelope?.ok === false && (envelope.errorCode ?? envelope.code) === 'spoken_decision_required') {
    // The result carries the open question: Voice reads it out instead of asking the person to wait for it.
    if (typeof record(envelope.details)?.nextStep === 'string') return null;
    return t('voiceSurface.approvalAnsweredEarly');
  }
  if (envelope?.ok === false && (envelope.errorCode ?? envelope.code) === 'approval_rejected') return t('voiceSurface.requestDeclined');
  const unsure = `${t('session.askRecord.unsure')}. ${t('session.askRecord.unsureHint')}`;
  if (resolveVoiceExecutionSpec(entry.t, entry.args)?.id === SESSION_MESSAGE_SEND_ACTION_ID_V1) {
    // No answer follows these, so they are said whether or not Voice waited for one.
    const sent = envelope?.ok === true ? readOwnerOutput(envelope).body : null;
    if (sent ? sent.status === 'outcomeUnknown' : isActionOutcomeUnknownErrorCodeV1(envelope?.errorCode ?? envelope?.code)) return unsure;
    if (sent?.status === 'held') {
      const errorCode = record(sent.failureCause)?.errorCode;
      const queued = t('session.pendingActivation.queued.title');
      return errorCode ? resolveActionExecutionFailureMessage({ ok: false, errorCode }, queued) : queued;
    }
    const explanation = record(envelope?.details)?.explanation;
    if (envelope?.ok === false && typeof explanation === 'string') return explanation;
  }
  const gitReport = readGitReport(envelope);
  if (gitReport) return gitReport.says;
  const owner = readSpokenActionOutcomeOwner(entry.t, entry.args);
  const unknown = t('errors.scmOutcomeUnknown');
  const unconfirmed = envelope?.ok === false && isActionOutcomeUnknownErrorCodeV1(envelope.errorCode ?? envelope.code);
  if (!owner) return unconfirmed ? unknown : null;
  if (parseActionExecuteFailure(entry.result)?.errorCode === 'cancelled') {
    return t('voiceSurface.actionCanceled');
  }
  if (envelope?.ok !== true) {
    if (owner === SESSION_SPAWN_NEW_ACTION_ID_V1 && unconfirmed) return t('voiceSurface.sessionStartUnsure');
    if (owner === SESSION_SPAWN_NEW_ACTION_ID_V1
      && (envelope?.errorCode === 'provider_model_ambiguous' || envelope?.errorCode === 'provider_model_not_found')) {
      // The carrier reads the returned labels or directs the person to the device picker.
      return null;
    }
    if (owner === SESSION_MESSAGE_SEND_ACTION_ID_V1) return describeUnsentMessage(envelope?.errorCode ?? envelope?.code);
    if (owner === SESSION_SPAWN_NEW_ACTION_ID_V1 && typeof envelope?.errorMessage === 'string'
      && envelope.errorMessage.trim()) return envelope.errorMessage.trim();
    if (owner === approvalRequestDecideActionId && record(envelope?.details)?.status === 'not_sent') {
      return t('voicePresence.browserWork.notSent');
    }
    if (owner === approvalRequestDecideActionId && unconfirmed && record(envelope?.details)?.clicked === true) {
      if (record(envelope?.details)?.formEmptied === true) return t('voicePresence.browserWork.formEmptiedUnconfirmed');
      return `${t('browserTool.clickedPage')}. ${t('voicePresence.browserWork.unconfirmed')}`;
    }
    const message = resolveActionExecutionFailureMessage(entry.result, unknown) ?? unknown;
    if (owner !== approvalRequestDecideActionId || message !== unknown) return message;
    const { decision } = record(entry.t === VOICE_ACTION_EXECUTE_TOOL_NAME ? record(entry.args)?.input : entry.args) ?? {};
    // Only a yes starts anything, so after a no that could not be saved the request at most still waits.
    return decision === 'reject' || decision === 'cancel' ? t('voiceSurface.approvalTapRequired') : unknown;
  }
  const openRequest = resolveOpenRequestOutcome(envelope);
  if (openRequest) return openRequest;
  const { body } = readOwnerOutput(envelope);
  if (owner === VOICE_BRIEF_REQUEST_ACTION_ID_V1) {
    // Home may still be mounting Inbox. Its admitted delivery owns the answer;
    // a model tool-result follow-up would race that answer and speak twice.
    return body.status === 'waiting' || body.status === 'sent'
      ? { kind: 'delegated_reply' } : t('voiceMoments.briefNotSpoken');
  }
  if (owner === SESSION_SPAWN_NEW_ACTION_ID_V1) {
    // Creation is a validated domain settlement, not an Action { ok: false }
    // envelope. The host's presentation retains its bound Agent and alternative.
    switch (body.type) {
      case 'success': return t('voiceSurface.sessionCreated');
      case 'pending': return t('voiceSurface.sessionStartUnsure');
      case 'error': {
        if (body.code === 'cancelled') return t('voiceSurface.actionCanceled');
        const message = typeof envelope.errorMessage === 'string' ? envelope.errorMessage.trim() : '';
        return message || resolveSessionSpawnNewResultFailureMessage(body as Extract<SessionSpawnNewResultV1, { type: 'error' }>);
      }
    }
    return null;
  }
  if (owner === SESSION_MESSAGE_SEND_ACTION_ID_V1) {
    const parsed = SessionMessageSendActionResultV1Schema.safeParse(body);
    if (!parsed.success) return unknown;
    if ('kind' in parsed.data) {
      return parsed.data.results.every(({ result }) => result.ok
        && (result.result.status === 'accepted' || result.result.status === 'alreadyAccepted'))
        ? t('session.askRecord.sent') : unsure;
    }
    switch (parsed.data.status) {
      case 'accepted':
      case 'alreadyAccepted': {
        // Provider summaries call without presentation context and receive no
        // private target label. Local speech uses the existing disclosure owner.
        const args = record(entry.t === VOICE_ACTION_EXECUTE_TOOL_NAME ? record(entry.args)?.input : entry.args);
        const label = options?.resolveSentToLabel?.(args);
        return label ? `${t('session.askRecord.sentTo')} ${label}` : t('session.askRecord.sent');
      }
      case 'rejected': return describeUnsentMessage(parsed.data.code);
      case 'failed':
      case 'cancelled': return t('session.askRecord.notSent');
      case 'held':
      case 'outcomeUnknown':
      case 'replied': return unknown;
    }
  }
  if (owner === settingsSetActionId) {
    return SettingsDeclarationActionOutputSchemasV1['settings.set'].safeParse(body).success
      ? t('common.done') : unknown;
  }
  // A decision on a reviewed browser form settles with what the page did, not with a request's status.
  if (body.status === 'sent') return t('voiceSurface.browserFormSent');
  if (body.status === 'not_sent') return t('voicePresence.browserWork.notSent');
  // The yes is given; what counts now is how the start or the message itself ended.
  const executed = record(body.execution)?.result;
  const executedId = SessionSpawnNewActionResultV1Schema.safeParse(executed).success ? SESSION_SPAWN_NEW_ACTION_ID_V1
    : SessionMessageSendActionResultV1Schema.safeParse(executed).success ? SESSION_MESSAGE_SEND_ACTION_ID_V1 : null;
  if (executedId) return resolveSpokenActionOutcome({ ...entry, t: VOICE_ACTION_EXECUTE_TOOL_NAME,
    args: { actionId: executedId, input: {} }, result: { ok: true, result: executed } });
  const status = ApprovalRequestStatusSchema.safeParse(body.status);
  if (!status.success) return unknown;
  const decision = t(`approvals.status.${status.data}`);
  return typeof body.title === 'string' ? `${decision}: ${body.title}` : decision;
}
