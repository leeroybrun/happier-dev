import { ACTION_INVOKE_ACTION_ID_V1, APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, APPROVAL_REQUEST_GET_ACTION_ID_V1, APPROVAL_REQUEST_LIST_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { mayStartAgentOrChangeWorkflowV1 } from '@happier-dev/protocol/actions/agentStartActions';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import type { VoiceHostTextPlayback } from '@happier-dev/plugin-sdk/voice/client';

import type { FrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import type { UiActionExecutorContext } from '@/sync/ops/actions/defaultActionExecutor';
import {
  isVoiceActionApprovalPending,
  isVoiceSpokenDecisionAction,
  recordVoiceSpokenDecisionRequestsFromResult,
  resolveVoiceSpokenDecisionRequestKey,
  mayVoiceApproveBySpokenConsent,
  type VoiceApprovalAsk,
  type VoiceApprovalGuidance,
  type VoiceSpokenDecisionLedger,
} from '@/sync/ops/actions/voiceActionApprovalAuthority';
import { t } from '@/text';
import { isVoiceBrowserReviewId, type VoiceBrowserActionResult } from '@/voice/visual/voiceBrowserWork';
import { readVoicePrivacySettings } from '@/sync/domains/settings/readVoicePrivacySettings';
import { getStorage } from '@/sync/domains/state/storageStore';
import { selectVoiceCanApproveRequests } from '@/voice/context/voiceContextPrefs';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { getRegisteredVoiceVisualFeature, getVoiceSessionSpokenActionConfirmation } from '@/voice/session/voiceSessionStore';

export type SpokenActionTurnOrigin = 'person' | 'synthetic' | 'before_person_input';

export type SpokenActionDecisionTurn = Readonly<{
  ledger: VoiceSpokenDecisionLedger;
  personTurnSeq?: number;
  /** The approval names something the spoken words do not, so an Action that asks shows its card. */
  reviewOnCard?: boolean;
  /** The call is over here, so nobody hears the question of a new request and no spoken yes may count for it. */
  unasked?: boolean;
}>;

export function withSpokenActionAuthority(
  context: UiActionExecutorContext,
  turnOrigin?: SpokenActionTurnOrigin,
): UiActionExecutorContext {
  if (turnOrigin === undefined || turnOrigin === 'person') return context;
  return { ...context, authority: 'account_automation' };
}

/** Says why a tool still owes its result. The result doesn't wait for it, and its own reply follows once this is said. */
function announceWhileToolWaits(text: string, playHostText: VoiceHostTextPlayback | undefined, signal?: AbortSignal): void {
  if (!playHostText || signal?.aborted) return;
  fireAndForget(playHostText({ text, signal: signal ?? new AbortController().signal }),
    { tag: 'voice.toolWaitPlayback', logError: false });
}

/** The Action owner supplies the guidance. */
export function announceVoiceApprovalTap(
  guidance: VoiceApprovalGuidance | undefined,
  playHostText: VoiceHostTextPlayback | undefined,
  signal?: AbortSignal,
): void {
  if (guidance === 'tap_required') announceWhileToolWaits(t('voiceSurface.approvalTapRequired'), playHostText, signal);
}

/** A Session may answer only after minutes. This doesn't say "sent": the message can still be refused. */
export function announceVoiceReplyAwaited(playHostText: VoiceHostTextPlayback | undefined, signal?: AbortSignal): void {
  announceWhileToolWaits(t('voiceSurface.sessionReplyAwaited'), playHostText, signal);
}

/** A no only takes back, so it counts whether or not the question was read out. */
const isNo = (decision: unknown): boolean => decision === 'reject' || decision === 'cancel';

/** A form Voice wants to send lives with this call, not with an approval record; the ordinary spoken consent settles it. */
async function decideBrowserReview(input: unknown): Promise<VoiceBrowserActionResult | null> {
  const { artifactId, decision } = readRecord(input);
  if (!isVoiceBrowserReviewId(artifactId) || (decision !== 'approve' && !isNo(decision))) return null;
  if (decision === 'approve' && !mayVoiceApproveBySpokenConsent(selectVoiceCanApproveRequests(getStorage().getState().settings), 'present_user')) {
    return { ok: false, errorCode: 'present_user_required', error: 'present_user_required' };
  }
  const feature = await getRegisteredVoiceVisualFeature();
  return feature?.available ? feature.browserWork.decide(artifactId, decision === 'approve' ? 'approve' : 'reject', 'voice')
    : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
}

/** A form Voice wants to send waits like any other request, so a read of the open requests finds it too. */
export async function includeBrowserReview(actionId: ActionId, input: unknown, result: ActionExecuteResult & VoiceApprovalAsk): Promise<ActionExecuteResult & VoiceApprovalAsk> {
  if (actionId !== APPROVAL_REQUEST_LIST_ACTION_ID_V1 && actionId !== APPROVAL_REQUEST_GET_ACTION_ID_V1) return result;
  const feature = await getRegisteredVoiceVisualFeature();
  const open = feature?.available ? feature.browserWork.readRequest() : null;
  if (!open) return result;
  const { voiceApprovalGuidance, ...request } = open;
  const asked = readRecord(input);
  if (actionId === APPROVAL_REQUEST_GET_ACTION_ID_V1) {
    const { artifactId, ...read } = request;
    return asked.artifactId === artifactId ? { ok: true, result: { artifactId, request: read }, voiceApprovalGuidance } : result;
  }
  const listed = result.ok ? readRecord(result.result) : {};
  if (!result.ok || !Array.isArray(listed.items) || (asked.status ?? 'open') !== 'open' || (asked.actionId ?? open.actionId) !== open.actionId
    || asked.workflowRunId !== undefined || asked.cursor !== undefined) return result;
  return { ...result, result: { ...listed, items: [request, ...listed.items] }, voiceApprovalGuidance };
}

/** A request that needs the person's own tap takes no spoken yes. A spoken no takes it back. */
async function decideWaitingRequest(input: unknown): Promise<ActionExecuteResult | null> {
  const { artifactId, decision } = readRecord(input);
  const feature = await getRegisteredVoiceVisualFeature();
  if (feature?.waitingRequests.readAsked(artifactId)?.voiceApprovalGuidance !== 'tap_required') return null;
  if (decision === 'approve') return { ok: false, errorCode: 'present_user_required', error: 'present_user_required' };
  // The person may have tapped yes already: only the owner of the request knows whether it was still open.
  const taken = await feature.waitingRequests.withdraw(String(artifactId));
  return taken && !taken.ok ? taken : { ok: true, result: { artifactId, status: 'canceled' } };
}

/** The person began to answer before the question was heard. The request is still open, so it is asked again. */
async function askOpenRequestAgain(input: unknown): Promise<(ActionExecuteResult & VoiceApprovalAsk) | null> {
  const { artifactId } = readRecord(input);
  const feature = await getRegisteredVoiceVisualFeature();
  return isVoiceBrowserReviewId(artifactId) ? feature?.available ? feature.browserWork.askAgain() : null
    : feature?.waitingRequests.readAsked(artifactId) ?? null;
}

/** Consume shared admission facts; the live carrier owns only playback start. */
export async function executeSpokenAction(
  execute: FrontDoorActionExecute,
  actionId: ActionId,
  input: unknown,
  context: UiActionExecutorContext,
  turnOrigin?: SpokenActionTurnOrigin,
  playHostText?: VoiceHostTextPlayback,
  decisionTurn?: SpokenActionDecisionTurn,
): Promise<ActionExecuteResult & VoiceApprovalAsk> {
  // A reply the App opened, such as the greeting or the report of a Session's answer, sends no message and starts no
  // Agent, Workflow or watch by itself: these run without an approval, so Voice asks and the person's next words decide.
  // A plugin's Action says itself whether it asks, and may only open a page.
  const unasked = turnOrigin !== undefined && turnOrigin !== 'person' && decisionTurn?.personTurnSeq === undefined;
  if (unasked && (actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 || actionId === 'ui.voice_global.watch.start'
    || (actionId !== ACTION_INVOKE_ACTION_ID_V1 && mayStartAgentOrChangeWorkflowV1(actionId, input)))) {
    return { ok: false, errorCode: 'voice_tool_requires_user_input', error: 'voice_tool_requires_user_input',
      details: { nextStep: 'Nothing was done, because the person did not ask for it now. If it fits what they wanted, ask them, for example "Shall I tell it to run the tests?", and call this again only after they say yes. Otherwise leave it.' } };
  }
  const decisionKey = resolveVoiceSpokenDecisionRequestKey(actionId, input);
  const answeringReadQuestion = actionId === SESSION_USER_ACTION_ANSWER_ACTION_ID_V1
    && Array.isArray(readRecord(input).answers)
    && !!decisionKey && decisionTurn?.ledger.hasObservedRequest(decisionKey) === true;
  if (isVoiceSpokenDecisionAction(actionId, input) || answeringReadQuestion) {
    const waiting = actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 && turnOrigin === 'person' ? await decideWaitingRequest(input) : null;
    if (waiting) return waiting;
    const admitted = !!decisionKey && !!decisionTurn?.ledger.consumeDecision(decisionKey, turnOrigin, decisionTurn.personTurnSeq);
    const saidNo = !!decisionKey && actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 && turnOrigin === 'person' && isNo(readRecord(input).decision);
    if (!admitted && !saidNo) {
      // The person is speaking but hasn't answered this request yet: Voice should ask, not send them to tap.
      const mayAsk = decisionKey && decisionTurn && turnOrigin === 'person';
      const asked = mayAsk && actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 ? await askOpenRequestAgain(input) : null;
      if (asked) return asked;
      const errorCode = mayAsk ? 'spoken_decision_required' : 'present_user_required';
      return { ok: false, errorCode, error: errorCode };
    }
    if (actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1) {
      const reviewed = await decideBrowserReview(input);
      if (reviewed) return reviewed;
    }
  }
  const recordResult = (result: ActionExecuteResult): ActionExecuteResult => {
    if (decisionTurn && !(decisionTurn.unasked && isVoiceActionApprovalPending(result.ok ? result.result : null))) {
      recordVoiceSpokenDecisionRequestsFromResult(decisionTurn.ledger, actionId, result);
    }
    return result;
  };
  const invocationContext = withSpokenActionAuthority(context, turnOrigin);
  const carrier = getVoiceSessionSpokenActionConfirmation();
  if (!carrier || decisionTurn?.reviewOnCard) return recordResult(await execute(actionId, input, invocationContext));

  const prepared = await execute.prepare(actionId, input, invocationContext, { reviewOnly: true });
  if (prepared.kind === 'settled') return recordResult(prepared.result);
  if (carrier !== getVoiceSessionSpokenActionConfirmation()) {
    return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
  }
  const operation = prepared.operation;
  if (turnOrigin !== 'person' || !operation?.canConfirmInFlow || !context.actionRequestId) {
    return recordResult(await prepared.invocation.run());
  }
  if (operation.irreversible || operation.safety === 'danger') {
    // The question of an open request began playing before its answer could count.
    if (actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 || !playHostText) return recordResult(await prepared.invocation.run());
    const [{ readSpokenReadBack }, { resolveDefaultActionInvocationServerId }] = await Promise.all([
      import('@/voice/context/spokenApprovalQuestion'), import('@/sync/ops/actions/defaultActionExecutor'),
    ]);
    const text = await readSpokenReadBack(operation, resolveDefaultActionInvocationServerId(actionId, operation.normalizedInput, context),
      readVoicePrivacySettings(getStorage().getState().settings));
    if (context.signal?.aborted || carrier !== getVoiceSessionSpokenActionConfirmation()) return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
    // What may not be said in full is asked, with the rest on the screen.
    if (text === null) return recordResult(await prepared.invocation.run());
    carrier.prepare();
    const readBack = carrier.readPending();
    let playback: Awaited<ReturnType<VoiceHostTextPlayback>>;
    try {
      playback = await playHostText({ text, signal: context.signal ?? new AbortController().signal });
    } catch (error) {
      if (carrier.readPending() === readBack) carrier.clear();
      throw error;
    }
    if (context.signal?.aborted || carrier !== getVoiceSessionSpokenActionConfirmation()
      || carrier.readPending() !== readBack) {
      if (carrier.readPending() === readBack) carrier.clear();
      return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
    }
    if (playback.status !== 'completed') {
      carrier.clear();
      if (playback.status === 'unavailable') return recordResult(await prepared.invocation.run());
      return { ok: false, errorCode: 'approval_canceled', error: 'approval_canceled' };
    }
    if (!carrier.completeReadBack(readBack)) return { ok: false, errorCode: 'cancelled', error: 'cancelled' };
    return recordResult(await execute.confirmed(actionId, operation.normalizedInput, {
      ...context, sessionTargetsV1: operation.sessionTargetsV1,
    }));
  }
  return recordResult(await execute.confirmed(actionId, operation.normalizedInput, {
    ...context, sessionTargetsV1: operation.sessionTargetsV1,
  }));
}
