import { UiBrowserAutomationDispatchRequestV1Schema, UiBrowserAutomationDispatchResultV1Schema, uiBrowserAutomationDispatchMethod, MOUNTED_BROWSER_DIAGNOSTICS_ACTION_IDS, EXISTING_VIEW_BROWSER_CONTROL_ACTION_IDS } from '@happier-dev/protocol/browser/automation/reverseDispatchV1';
import { BrowserAutomationActionKindV1Schema, isBrowserAutomationMutatingActionKind } from '@happier-dev/protocol/browser/automation/v1';
import type { RuntimeActionExecute } from '@happier-dev/protocol';
import { RPC_ERROR_CODES, isRpcMethodNotFoundResult } from '@happier-dev/protocol/rpcErrors';
import { clientActionAmbiguous, withoutClientActionInput } from '@happier-dev/protocol/actions/clientDispatchV1';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';

import type { ReverseCaptureMachineRpcClient } from '../recording/reverseChannel/desktopReverseCaptureUiCall';
import { browserCommandDispatchFailure } from '../control/types';
import { readActionPrincipalAccountId, readContributorClientActionRefusal } from '@/session/actions/actionPrincipalAccount';
import {
  MountedRenderResponseV1Schema,
  mountedRenderMethodV1,
  type MountedRenderRequestV1,
  type MountedRenderResponseV1,
} from '@happier-dev/protocol/plugins/ui/mountedRenderV1';

const unavailable = { ok: false, errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:browser:browser_ui_automation_unavailable' } as const;

type MountedRenderDispatchResult = MountedRenderResponseV1
  | Readonly<{ v: 1; status: 'transport_failure'; errorCode: string; error?: string; details?: JsonValue }>;

export function createMountedRenderReverseDispatcher(input: Readonly<{
  getMachineClient: () => ReverseCaptureMachineRpcClient | null | undefined;
}>) {
  return async ({ request, principalAccountId, clientId, signal }: Readonly<{
    request: MountedRenderRequestV1;
    /** From the admitted Action's requester context. */
    principalAccountId: string | undefined;
    clientId?: string;
    signal?: AbortSignal;
  }>): Promise<MountedRenderDispatchResult> => {
    if (principalAccountId !== request.requesterAccountId) {
      return { v: 1, status: 'refused', reason: 'requester_mismatch' };
    }
    const transportFailure = (errorCode: string): MountedRenderDispatchResult => ({
      v: 1, status: 'transport_failure', errorCode,
    });
    const noMount = { v: 1, status: 'unavailable', reason: 'mount_unavailable' } as const;
    if (signal?.aborted) return transportFailure('cancelled');
    const client = input.getMachineClient();
    if (!client) return clientId ? transportFailure(RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) : noMount;
    const method = mountedRenderMethodV1(request);
    try {
      const response = await client.callConnectedClientRpc(method, request, {
        answeringClient: { requireSingle: true, ...(clientId ? { clientId } : {}) }, principalAccountId, signal, timeoutMs: null,
      });
      if (signal?.aborted) return transportFailure('cancelled');
      if (!response.ok) {
        if (response.errorCode === RPC_ERROR_CODES.CLIENT_AMBIGUOUS) {
          const { errorCode, error, details } = clientActionAmbiguous(response.answeringClients);
          return { v: 1, status: 'transport_failure', errorCode, error, details };
        }
        if (response.errorCode === RPC_ERROR_CODES.METHOD_NOT_FOUND
          || response.errorCode === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE || response.errorCode === 'machine_socket_unavailable') {
          return clientId ? transportFailure(RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) : noMount;
        }
        return transportFailure(response.errorCode ?? 'outcome_unknown');
      }
      if (isRpcMethodNotFoundResult(response.result)) return clientId ? transportFailure(RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) : noMount;
      const parsed = MountedRenderResponseV1Schema.safeParse(response.result);
      if (!parsed.success) return transportFailure('invalid_render_response');
      if (parsed.data.status === 'rendered' && (mountedRenderMethodV1(parsed.data) !== method
        || parsed.data.observation.kind !== request.operation.kind)) return transportFailure('invalid_render_response');
      return parsed.data;
    } catch {
      return transportFailure(signal?.aborted ? 'cancelled' : 'outcome_unknown');
    }
  };
}

export function createBrowserAutomationReverseDispatcher(input: Readonly<{
  getMachineClient: () => ReverseCaptureMachineRpcClient | null | undefined;
}>): RuntimeActionExecute {
  return async (args) => {
    const requesterRefusal = readContributorClientActionRefusal(args.context);
    if (requesterRefusal) return requesterRefusal;
    const record = args.input && typeof args.input === 'object' ? args.input as Record<string, unknown> : {};
    if (typeof record.browserSessionId !== 'string' || typeof record.viewId !== 'string') return unavailable;
    const method = uiBrowserAutomationDispatchMethod({ browserSessionId: record.browserSessionId, viewId: record.viewId });
    const client = input.getMachineClient();
    // Registration hints are positive-only, not a complete census after reconnect.
    // The server's live RPC registry decides whether this exact view can answer.
    if (!client) return unavailable;
    const request = UiBrowserAutomationDispatchRequestV1Schema.safeParse({
      v: 1, sessionId: args.context.defaultSessionId, actionId: args.actionId, input: withoutClientActionInput(args.input),
      ...(args.context.authority ? { authority: args.context.authority } : {}),
    });
    if (!request.success) return unavailable;
    const actionKind = BrowserAutomationActionKindV1Schema.safeParse(record.actionKind);
    const diagnostics = (MOUNTED_BROWSER_DIAGNOSTICS_ACTION_IDS as readonly string[]).includes(args.actionId);
    const clientViewEffect = args.actionId === 'browser.view.openExternal' || args.actionId === 'browser.view.openDevtools'
      || (EXISTING_VIEW_BROWSER_CONTROL_ACTION_IDS as readonly string[]).includes(args.actionId);
    const effectBearing = diagnostics || clientViewEffect || args.actionId === 'browser.automation.cancelActive'
      || args.actionId === 'browser.control.takeControl' || args.actionId === 'browser.control.handBack'
      || (actionKind.success && isBrowserAutomationMutatingActionKind(actionKind.data));
    let issued = false;
    const interrupted = () => UiBrowserAutomationDispatchResultV1Schema.parse({
      v: 1, status: 'interrupted', completion: 'unknown',
      ...(typeof record.automationRequestId === 'string' ? { automationRequestId: record.automationRequestId } : {}),
    });
    const failedTransport = () => issued && effectBearing
      ? clientViewEffect || diagnostics
        ? { ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown' } as const
        : interrupted()
      : unavailable;
    if (args.context.signal?.aborted) return unavailable;
    const principalAccountId = readActionPrincipalAccountId(args.context);
    try {
      // Automation owns its execution budget; do not let the generic RPC default cut
      // a valid long-running page action off first.
      const response = await client.callConnectedClientRpc(method, request.data,
        { ...(typeof record.timeoutMs === 'number' ? { timeoutMs: record.timeoutMs } : {}),
          answeringClient: { requireSingle: true, ...(typeof record.clientId === 'string' ? { clientId: record.clientId } : {}) }, signal: args.context.signal,
          principalAccountId,
          onIssued: () => { issued = true; args.context.onTransportIssued?.(); } });
      if (!response.ok && response.errorCode === RPC_ERROR_CODES.CLIENT_AMBIGUOUS) {
        return clientActionAmbiguous(response.answeringClients);
      }
      if (!response.ok && response.errorCode === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE && typeof record.clientId === 'string') {
        return { ok: false, errorCode: 'client_not_available', error: 'The selected clientId is not eligible or is disconnected' };
      }
      // The Home lookup or the UI's decoded ACK can establish that this view has no handler.
      if ((!response.ok && (response.errorCode === RPC_ERROR_CODES.METHOD_NOT_FOUND
        || response.errorCode === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE))
        || (response.ok && isRpcMethodNotFoundResult(response.result))) {
        if ((EXISTING_VIEW_BROWSER_CONTROL_ACTION_IDS as readonly string[]).includes(args.actionId)
          && typeof record.commandId === 'string') {
          return browserCommandDispatchFailure({ commandId: record.commandId, code: 'view_not_found',
            message: 'No mounted Browser client owns this view.', completion: 'known' });
        }
        // The local client can also refuse access before sending a request to Home.
        const hasViewLookupResult = response.ok || response.errorCode !== RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE || issued;
        if (hasViewLookupResult && actionKind.success && args.context.surface === 'agent'
          && record.browserSessionId === args.context.defaultSessionId && typeof record.clientId !== 'string') {
          return {
            ok: false,
            errorCode: 'view_not_found',
            error: 'There is no open page with this ID in this Session. Open one with browser.view.open; if it answers that the browser is starting, wait for that operation to finish.',
          };
        }
        return unavailable;
      }
      if (!response.ok && response.errorCode === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE) {
        return { ok: false, errorCode: 'client_routing_update_required', error: 'Update the Home server to support answering-client routing' };
      }
      if (args.context.signal?.aborted || !response.ok) return failedTransport();
      const parsed = UiBrowserAutomationDispatchResultV1Schema.safeParse(response.result);
      return parsed.success ? parsed.data : failedTransport();
    } catch {
      return failedTransport();
    }
  };
}
