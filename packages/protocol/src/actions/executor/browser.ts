import {
  ACTION_ID_FAMILIES_V1,
  RuntimeActionIdV1Schema,
  type RuntimeActionIdV1,
} from '../actionIds.js';
import { BROWSER_BRIDGE_CAPTURE_TO_TARGET_ACTION_ID } from '../actionIdsBrowser.js';
import type { RuntimeActionDispatchArgs } from './types.js';
import { BrowserCommandDispatchResultV1Schema } from '../../browser/control/v1.js';
import { BrowserAutomationActionRequestV1Schema, BrowserAutomationActionResultV1Schema, BrowserReviewedClickPayloadV1Schema } from '../../browser/automation/v1.js';
import type { ActionExecuteResult } from '../actionExecutionResult.js';
import { isActionExecuteFailure, readActionFailureCauseV1 } from '../actionExecutionResult.js';

export const BROWSER_RUNTIME_ACTION_IDS = [
  ...ACTION_ID_FAMILIES_V1.browser_control,
  ...ACTION_ID_FAMILIES_V1.browser_diagnostics,
  ...ACTION_ID_FAMILIES_V1.browser_context,
  ...ACTION_ID_FAMILIES_V1.browser_automation,
  ...ACTION_ID_FAMILIES_V1.browser_recording,
] as const satisfies readonly RuntimeActionIdV1[];

export type BrowserRuntimeActionId = (typeof BROWSER_RUNTIME_ACTION_IDS)[number];

const BROWSER_RUNTIME_ACTION_ID_SET: ReadonlySet<RuntimeActionIdV1> = new Set(BROWSER_RUNTIME_ACTION_IDS);

export function isBrowserRuntimeActionId(actionId: RuntimeActionIdV1): actionId is BrowserRuntimeActionId {
  return BROWSER_RUNTIME_ACTION_ID_SET.has(actionId);
}

/** Non-content Session routing, shared by sealed transport and Home admission. */
export function projectExternalActionBrowserSessionIdV1(actionId: string, input: unknown): string | undefined {
  const action = RuntimeActionIdV1Schema.safeParse(actionId);
  if (!action.success || !isBrowserRuntimeActionId(action.data)
    || !input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const record = input as Readonly<Record<string, unknown>>;
  const sessionId = action.data === BROWSER_BRIDGE_CAPTURE_TO_TARGET_ACTION_ID ? record.sessionId : record.browserSessionId;
  return typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : undefined;
}

/** Before an Ask for ordinary input, read the form the Browser already recognizes, without dispatching input. */
export async function readBrowserFormBeforeInputApproval(
  args: RuntimeActionDispatchArgs<'browser.automation.tap' | 'browser.automation.press'>,
  requestId: string,
): Promise<ActionExecuteResult | null> {
  const request = BrowserAutomationActionRequestV1Schema.parse(args.input);
  const context = { ...args.context, actionRequestId: requestId };
  const result = await executeBrowserRuntimeAction({
    actionId: 'browser.automation.queryElements',
    input: { ...request, automationRequestId: requestId, actionKind: 'queryElements',
      payload: { ...request.payload, reviewForm: request.actionKind } },
    context,
    runtimeActionExecute: args.runtimeActionExecute,
  });
  const inspected = BrowserAutomationActionResultV1Schema.safeParse(result);
  if (inspected.success) {
    const details = inspected.data;
    const form = details.interactionResult;
    if (form?.kind === 'form' && form.locator) {
      return { ok: false, errorCode: 'policy_denied', error: 'policy_denied', details };
    }
    // Nothing is sent by this step, or the computer is older and can't tell: the ordinary question follows.
    if (details.status === 'succeeded' || details.errorCode === 'unsupported_action') return null;
    if (details.errorCode) return { ok: false, errorCode: details.errorCode, error: details.errorCode, details };
  }
  return isActionExecuteFailure(result) ? result : { ok: false, errorCode: 'runtime_unavailable', error: 'runtime_unavailable' };
}

export async function prepareBrowserReviewedClick(
  args: RuntimeActionDispatchArgs<'browser.automation.click'>,
): Promise<{ input: unknown } | ActionExecuteResult | null> {
  const request = BrowserAutomationActionRequestV1Schema.parse(args.input);
  if (!request.payload || !('reviewedClick' in request.payload)) return null;
  const click = BrowserReviewedClickPayloadV1Schema.safeParse(request.payload);
  if (!click.success) return { ok: false, errorCode: 'invalid_parameters', error: 'Provide the Send button and a filled field for review.' };
  const locator = click.data.reviewedClick.locator;
  const requestId = `${request.automationRequestId}:review`;
  const result = await executeBrowserRuntimeAction({
    actionId: 'browser.automation.queryElements',
    input: { ...request, automationRequestId: requestId, actionKind: 'queryElements', payload: { locator, form: true } },
    context: { ...args.context, actionRequestId: requestId },
    runtimeActionExecute: args.runtimeActionExecute,
  });
  args.context.signal?.throwIfAborted();
  if (isActionExecuteFailure(result)) return result;
  const inspected = BrowserAutomationActionResultV1Schema.safeParse(result);
  if (inspected.success) {
    const { interactionResult, resultSummary, errorCode } = inspected.data;
    const formReviewId = resultSummary.formReviewId;
    if (inspected.data.status === 'succeeded' && interactionResult?.kind === 'form'
      && typeof formReviewId === 'string' && formReviewId) {
      return { input: { ...request, payload: { reviewedClick: { locator, form: interactionResult.form, formReviewId } } } };
    }
    if (errorCode) return { ok: false, errorCode, error: errorCode };
  }
  return { ok: false, errorCode: 'runtime_unavailable', error: 'Could not read the form for approval.' };
}

export async function executeBrowserRuntimeAction(args: RuntimeActionDispatchArgs<BrowserRuntimeActionId>): Promise<unknown> {
  const result = await args.runtimeActionExecute({
    actionId: args.actionId,
    input: args.input,
    context: args.context,
  });
  // Control transports return the Browser protocol outcome. Project its failure
  // once here so every Action caller and durable approval records the same result.
  const command = BrowserCommandDispatchResultV1Schema.safeParse(result);
  if (command.success && command.data.status === 'failed') {
    return { ok: false, errorCode: command.data.error.code, error: command.data.error.message, details: command.data,
      failureCause: readActionFailureCauseV1({ phase: args.actionId, errorClass: 'Error', errorCode: command.data.error.code, httpStatus: null }) };
  }
  if (args.actionId === 'browser.automation.click') {
    const automation = BrowserAutomationActionResultV1Schema.safeParse(result);
    if (automation.success && automation.data.errorCode === 'reviewed_form_changed') {
      return { ok: false, errorCode: automation.data.errorCode,
        error: 'The form changed since it was shown for approval. Nothing was sent. Read the form again and ask before sending.',
        details: automation.data };
    }
  }
  return result;
}
