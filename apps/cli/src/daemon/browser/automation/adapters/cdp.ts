import { isBrowserAutomationMutatingActionKind } from '@happier-dev/protocol/browser/automation/v1';
import type { BrowserAutomationActionKindV1, BrowserAutomationActionRequestV1, BrowserAutomationErrorCodeV1, BrowserCommandDispatchResultV1, BrowserCommandV1, BrowserInteractionResultV1 } from '@happier-dev/protocol';

import type { BrowserAutomationViewRef } from '../owners';
import { classifyBrowserCommandCompletion } from '../../control/types';
import type { BrowserAutomationSecretFillRequestV1 } from '@happier-dev/protocol/browser/automation/v1';
import type { BrowserFocusedCredentialTargetV1 } from '@happier-dev/protocol/browser/context/v1';
import type {
  BrowserAutomationAdapter,
  BrowserAutomationAdapterExecutionContext,
  BrowserAutomationAdapterExecuteResult,
  BrowserAutomationExecutionRequest,
  BrowserConfidentialFillPreparation,
} from './types';

export type BrowserAutomationCdpPageQueryInput = BrowserAutomationViewRef & BrowserAutomationAdapterExecutionContext & Readonly<{
  actionKind: BrowserAutomationActionKindV1;
  navigationGeneration: number;
  payload: Readonly<Record<string, unknown>>;
}>;

export type BrowserAutomationCdpPageQueryResult =
  | Readonly<{ ok: true; data?: Readonly<Record<string, unknown>>; interactionResult?: BrowserInteractionResultV1 }>
  | Readonly<{ ok: false; errorCode?: BrowserAutomationErrorCodeV1 }>;

export type BrowserAutomationCdpInputInput = BrowserAutomationViewRef & BrowserAutomationAdapterExecutionContext & Readonly<{
  actionKind: BrowserAutomationActionKindV1;
  navigationGeneration: number;
  payload: Readonly<Record<string, unknown>>;
}>;

export type BrowserAutomationCdpInputResult =
  | Readonly<{ ok: true; data?: Readonly<Record<string, unknown>>; interactionResult?: BrowserInteractionResultV1 }>
  | Readonly<{ ok: false; errorCode?: BrowserAutomationErrorCodeV1; interruptionCompletion?: 'stopped' | 'uncertain'; interactionResult?: BrowserInteractionResultV1; data?: Readonly<Record<string, unknown>> }>;

/**
 * The CDP boundary the automation adapter drives. Navigation maps onto the existing
 * chromiumSidecar control command surface; read-only queries map onto a CDP page
 * query. This is the only seam that touches Chromium — lease/timeline/redaction stay
 * in the daemon service and are tested for real.
 */
export type BrowserAutomationCdpTransport = Readonly<{
  ownsView(view: BrowserAutomationViewRef): boolean;
  releaseInput?(view: BrowserAutomationViewRef): Promise<void>;
  getNavigationGeneration?(view: BrowserAutomationViewRef): number | null;
  prepareConfidentialFill?(request: BrowserAutomationSecretFillRequestV1): Promise<BrowserConfidentialFillPreparation>;
  readFocusedCredentialTarget?(view: BrowserAutomationViewRef): Promise<BrowserFocusedCredentialTargetV1 | undefined>;
  /** Apply actor-aware page-dialog handling for the entire action, including navigation and queries. */
  executePageOperation?(
    input: BrowserAutomationViewRef & BrowserAutomationAdapterExecutionContext & Pick<BrowserAutomationActionRequestV1, 'dialogResponse' | 'requestedBy'>,
    execute: () => Promise<BrowserAutomationAdapterExecuteResult>,
  ): Promise<BrowserAutomationAdapterExecuteResult>;
  dispatchControlCommand(command: BrowserCommandV1, context?: BrowserAutomationAdapterExecutionContext): Promise<BrowserCommandDispatchResultV1>;
  dispatchPageQuery(
    input: BrowserAutomationCdpPageQueryInput,
  ): Promise<BrowserAutomationCdpPageQueryResult>;
  /**
   * Mutating-input transport (MCH-4): click/tap/type/press/scroll/hover/focus/select/setValue
   * dispatch over the SAME live CDP transport via `Input.dispatch*`/DOM commands. Optional so an
   * adapter without a live CDP surface (in-memory/QA) leaves mutating-input fail-closed.
   */
  dispatchInputCommand?(
    input: BrowserAutomationCdpInputInput,
  ): Promise<BrowserAutomationCdpInputResult>;
}>;

const READ_ONLY_QUERY_ACTIONS = new Set<BrowserAutomationActionKindV1>([
  'getStatus',
  'snapshot',
  'semanticSnapshot',
  'queryElements',
  'getDiagnosticsSummary',
  'waitFor',
  'clipboardRead',
  'download',
  'getInteractionState',
]);

const NAVIGATION_ACTIONS: readonly BrowserAutomationActionKindV1[] = [
  'navigate',
  'reload',
  'goBack',
  'goForward',
];

// Mutating-input verbs that ride the CDP `Input.dispatch*`/DOM transport (MCH-4). The adapter only
// advertises these in `supportedOperations` when the live input transport is bound, so a host whose
// CDP surface lacks the input transport negotiates them away (engine-skew fail-closed) instead of
// mis-routing the verb.
const CDP_INPUT_ACTIONS: readonly BrowserAutomationActionKindV1[] = [
  'click',
  'tap',
  'type',
  'press',
  'scroll',
  'hover',
  'focus',
  'select',
  'setValue',
  'upload',
  'drag',
  'clipboardWrite',
  'clipboardCut',
  'answerDialog',
];

function resolveCdpSupportedOperations(
  transport: BrowserAutomationCdpTransport,
): ReadonlySet<BrowserAutomationActionKindV1> {
  const operations = new Set<BrowserAutomationActionKindV1>([
    ...READ_ONLY_QUERY_ACTIONS,
    ...NAVIGATION_ACTIONS,
  ]);
  if (transport.dispatchInputCommand) {
    for (const actionKind of CDP_INPUT_ACTIONS) {
      operations.add(actionKind);
    }
  }
  return operations;
}

function navigationCommand(
  request: BrowserAutomationExecutionRequest,
): BrowserCommandV1 | null {
  const base = {
    commandId: `automation_${request.automationRequestId}`,
    browserSessionId: request.browserSessionId,
    viewId: request.viewId,
  } as const;
  switch (request.actionKind) {
    case 'navigate': {
      const url = request.payload.url;
      if (typeof url !== 'string' || url.length === 0) return null;
      return { kind: 'navigate', ...base, url };
    }
    case 'reload':
      return { kind: 'reload', ...base };
    case 'goBack':
      return { kind: 'goBack', ...base };
    case 'goForward':
      return { kind: 'goForward', ...base };
    default:
      return null;
  }
}

function controlErrorToAutomationError(
  result: Extract<BrowserCommandDispatchResultV1, { status: 'failed' }>,
): BrowserAutomationErrorCodeV1 {
  switch (result.error.code) {
    case 'view_not_found':
      return 'view_closed';
    case 'permission_denied':
      return 'policy_denied';
    case 'unsupported_command':
      return 'unsupported_action';
    case 'user_revoked':
    case 'debugger_detached':
    case 'cdp_method_blocked':
    case 'url_scheme_blocked':
      return result.error.code;
    default:
      return 'runtime_unavailable';
  }
}

export function createBrowserAutomationCdpAdapter(input: Readonly<{
  transport: BrowserAutomationCdpTransport;
}>): BrowserAutomationAdapter {
  async function execute(
    request: BrowserAutomationExecutionRequest,
    context: BrowserAutomationAdapterExecutionContext = {},
  ): Promise<BrowserAutomationAdapterExecuteResult> {
    const executionContext = { ...context, deadlineMs: context.deadlineMs
      ?? (request.timeoutMs === undefined ? undefined : Date.now() + request.timeoutMs) };
    const view = { browserSessionId: request.browserSessionId, viewId: request.viewId };
    const trustedInput = !isBrowserAutomationMutatingActionKind(request.actionKind);

    if (context.signal?.aborted) {
      return { status: 'canceled', fidelity: 'cdp', trustedInput, errorCode: 'user_canceled', interruptionCompletion: 'stopped' };
    }

    if (!input.transport.ownsView(view)) {
      return { status: 'failed', fidelity: 'unavailable', trustedInput, errorCode: 'view_closed' };
    }

    if (request.dialogResponse && !input.transport.executePageOperation) {
      return { status: 'unsupported', fidelity: 'cdp', trustedInput, errorCode: 'unsupported_action' };
    }

    if (READ_ONLY_QUERY_ACTIONS.has(request.actionKind)) {
      const query = await input.transport.dispatchPageQuery({
        ...executionContext,
        ...view,
        actionKind: request.actionKind,
        navigationGeneration: request.navigationGeneration ?? input.transport.getNavigationGeneration?.(view) ?? 0,
        payload: request.payload,
      });
      if (!query.ok) {
        return {
          status: query.errorCode === 'timed_out' ? 'timed_out' : query.errorCode === 'user_canceled' ? 'canceled' : 'failed',
          fidelity: 'cdp',
          trustedInput,
          errorCode: query.errorCode ?? 'runtime_unavailable',
        };
      }
      return {
        status: 'succeeded',
        fidelity: 'cdp',
        trustedInput,
        ...(query.data ? { resultSummary: query.data } : {}),
        ...(query.interactionResult ? { interactionResult: query.interactionResult } : {}),
      };
    }

    const command = navigationCommand(request);
    if (!command) {
      // Mutating non-navigation verbs (click/tap/type/press/scroll/hover/focus/select/setValue)
      // ride the CDP Input transport (MCH-4). Absent ⇒ honestly unsupported.
      if (input.transport.dispatchInputCommand && request.navigationGeneration !== undefined) {
        const inputResult = await input.transport.dispatchInputCommand({
          ...executionContext,
          ...view,
          actionKind: request.actionKind,
          navigationGeneration: request.navigationGeneration,
          payload: request.payload,
        });
        if (!inputResult.ok) {
          return {
            status: inputResult.errorCode === 'user_canceled' ? 'canceled' : inputResult.errorCode === 'timed_out' ? 'timed_out' : 'failed',
            fidelity: 'cdp',
            trustedInput,
            errorCode: inputResult.errorCode ?? 'runtime_unavailable',
            ...(inputResult.interruptionCompletion ? { interruptionCompletion: inputResult.interruptionCompletion } : {}),
            ...(inputResult.interactionResult ? { interactionResult: inputResult.interactionResult } : {}),
            ...(inputResult.data ? { resultSummary: inputResult.data } : {}),
          };
        }
        return {
          status: 'succeeded',
          fidelity: 'cdp',
          trustedInput,
          ...(inputResult.data ? { resultSummary: inputResult.data } : {}),
          ...(inputResult.interactionResult ? { interactionResult: inputResult.interactionResult } : {}),
        };
      }
      return {
        status: 'unsupported',
        fidelity: 'cdp',
        trustedInput,
        errorCode: 'unsupported_action',
      };
    }

    const dispatch = await input.transport.dispatchControlCommand(command, executionContext);
    const interruptionCompletion = classifyBrowserCommandCompletion(dispatch) === 'known' ? 'stopped' : 'uncertain';
    if (executionContext.signal?.aborted
      || executionContext.deadlineMs !== undefined && Date.now() >= executionContext.deadlineMs) {
      // Navigation may already have started in Chromium; canceling its command response cannot
      // prove that the page effect was retracted.
      return { status: executionContext.signal?.aborted ? 'canceled' : 'timed_out', fidelity: 'cdp', trustedInput, errorCode: executionContext.signal?.aborted ? 'user_canceled' : 'timed_out',
        interruptionCompletion: dispatch.status === 'failed' ? interruptionCompletion : 'uncertain' };
    }
    if (dispatch.status === 'failed') {
      return {
        status: 'failed',
        fidelity: 'cdp',
        trustedInput,
        errorCode: controlErrorToAutomationError(dispatch),
        interruptionCompletion,
      };
    }
    return { status: 'succeeded', fidelity: 'cdp', trustedInput };
  }

  return {
    adapterKind: 'chromiumSidecar',
    ...(input.transport.releaseInput ? { releaseInput: input.transport.releaseInput } : {}),
    supportedOperations: resolveCdpSupportedOperations(input.transport),
    getNavigationGeneration: input.transport.getNavigationGeneration,
    ...(input.transport.prepareConfidentialFill ? { prepareConfidentialFill: input.transport.prepareConfidentialFill } : {}),
    execute: (request, context = {}) => {
      const executionContext = { ...context, deadlineMs: context.deadlineMs
        ?? (request.timeoutMs === undefined ? undefined : Date.now() + request.timeoutMs) };
      // Manual answers use the pending-dialog owner. Automatic handling remains scoped to
      // other running actions, so answering cannot also dismiss a dialog it immediately opens.
      return input.transport.executePageOperation && request.actionKind !== 'answerDialog'
        ? input.transport.executePageOperation({ browserSessionId: request.browserSessionId, viewId: request.viewId,
          requestedBy: request.requestedBy,
          ...(request.dialogResponse ? { dialogResponse: request.dialogResponse } : {}), ...executionContext }, () => execute(request, executionContext))
        : execute(request, executionContext);
    },
  };
}
