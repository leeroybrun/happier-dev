import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { BrowserActiveTargetV1Schema, normalizeBrowserActiveTargetRect, readBrowserActiveTargetLabel } from '@happier-dev/protocol/browser/events/activeTarget';
import { browserViewContextId, browserViewKey } from '@happier-dev/protocol/browser/view/key';
import { normalizeBrowserAutomationLocator, parseLocator, type ParsedLocator } from '@happier-dev/protocol/browser/automation/locators';
import { synthesizeBrowserWaitMatcher } from '@happier-dev/protocol/browser/automation/waitFor';
import type { BrowserAutomationSecretFillRequestV1, BrowserAutomationActionRequestV1, BrowserAutomationJavaScriptDialogSummaryV1 } from '@happier-dev/protocol/browser/automation/v1';
import type { SecretFillSettlementV1 } from '@happier-dev/protocol/computer/v1';
import type { ConfidentialSecretFillTarget } from '../../../surfaces/confidentialSecretFill';

import type {
  BrowserSidecarCdpPageHandle,
  BrowserSidecarContextCaptureSurface,
} from '../../sidecar/controlAdapter';
import type { BrowserContextRoutes } from '../../context/routes';
import type { BrowserDaemonControlAdapter } from '../../control/types';
import { BrowserSidecarCdpTransportError, isBrowserSidecarCdpCommandNotDispatched } from '../../sidecar/cdpTransport';
import { browserCdpOperationFailure } from '../cdpOperationFailure';
import { redactSidecarContextUrl } from '../../sidecar/diagnostics/redaction';
import type { BrowserAutomationAdapterExecuteResult, BrowserAutomationAdapterExecutionContext } from './types';
import { BrowserInteractionResultV1Schema, BrowserReviewedFormV1Schema, type BrowserReviewedFormV1 } from '@happier-dev/protocol/browser/automation/v1';
import type { BrowserAutomationViewRef } from '../owners';
import { readReviewedFormExpression, readSentFormExpression, reviewedClickExpression, reviewedOutcomeExpression } from './reviewedForm';
import {
  synthesizeLocatorElementExpression,
  synthesizeLocatorElementsExpression,
  synthesizeLocatorNameExpression,
} from '../locators';
import type {
  BrowserAutomationCdpInputInput,
  BrowserAutomationCdpInputResult,
  BrowserAutomationCdpPageQueryInput,
  BrowserAutomationCdpPageQueryResult,
  BrowserAutomationCdpTransport,
} from './cdp';

const CDP_NAMED_KEY_CODES: Readonly<Record<string, number>> = { Backspace: 8, Tab: 9, Enter: 13, Shift: 16,
  Control: 17, Alt: 18, Escape: 27, ' ': 32, PageUp: 33, PageDown: 34, End: 35, Home: 36,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, Meta: 91 };

function cdpModifiers(value: unknown): number | null {
  if (!Array.isArray(value)) return 0;
  let mask = 0;
  for (const modifier of value) {
    if (modifier === 'alt') mask |= 1;
    else if (modifier === 'control') mask |= 2;
    else if (modifier === 'meta') mask |= 4;
    else if (modifier === 'shift') mask |= 8;
    else return null; // CDP has no Fn modifier bit.
  }
  return mask;
}

function pressText(key: string, modifiers: number): string {
  return modifiers & ~8 ? '' : key === 'Enter' ? '\r' : key.length === 1 ? key : '';
}

/**
 * Bridges the chromiumSidecar control adapter into the automation CDP transport seam (MCH-3).
 *
 * Navigation/mutation rides the real control-command producer. Read-only page queries
 * (snapshot/semanticSnapshot/queryElements/getStatus/getDiagnosticsSummary/waitFor) ride the SAME
 * live CDP transport the control adapter already opened — exposed via the optional
 * `BrowserSidecarContextCaptureSurface` (page handle + `dispatchPageCommand`). No second Chromium
 * connection is opened. When no context-capture surface is present (in-memory/QA adapters), queries
 * fail closed honestly (`runtime_unavailable`) — the navigation bit stays real either way.
 */

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(value: unknown, field: string): string | undefined {
  const r = record(value);
  const v = r?.[field];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function evaluateValue(result: unknown): unknown {
  const r = record(result);
  const evalResult = record(r?.result);
  if (!evalResult) return undefined;
  return evalResult.value;
}

function readCurrentHistoryEntry(history: unknown): Record<string, unknown> | null {
  const r = record(history);
  const currentIndex = r?.currentIndex;
  const entries = r?.entries;
  if (typeof currentIndex !== 'number' || !Number.isInteger(currentIndex) || !Array.isArray(entries)) {
    return null;
  }
  return record(entries[currentIndex]);
}

function queryLocatorExpression(selector: string | ParsedLocator): string {
  const locator = parseLocator(selector);
  return `(() => {
    const nodes = ${synthesizeLocatorElementsExpression(locator)};
    const elements = nodes.map(el => ({ tag: el.tagName.toLowerCase(), name: ${synthesizeLocatorNameExpression('el')} }));
    return { count: elements.length, elements, truncated: false };
  })()`;
}

function waitForLocatorExpression(selector: string | ParsedLocator, condition: unknown): string {
  const locator = parseLocator(selector);
  const elementExpression = synthesizeLocatorElementExpression(locator);
  if (condition === undefined) return `(() => !!(${elementExpression}))()`;
  return `(${synthesizeBrowserWaitMatcher()})(${elementExpression}, ${JSON.stringify(condition)})`;
}

// Resolves a selector to a rendered fragment's center + focuses it (so keyboard verbs target it).
// Returns null when the selector is invalid/absent. Read+focus only; never carries field values.
function elementCenterExpression(selector: string | ParsedLocator, prepareInput = true, requireFocus = false): string {
  const locator = parseLocator(selector);
  const locatorLabel = locator.strategy === 'role' ? locator.name : locator.strategy === 'text' ? locator.text : undefined;
  return `(() => {
    const el = ${synthesizeLocatorElementExpression(locator)};
    if (!el) return null;
    ${prepareInput ? "el.scrollIntoView({ block: 'center', inline: 'center' });" : ''}
    const r = el.getBoundingClientRect();
    // An inline element can wrap: its union rectangle's center may hit empty
    // space between lines. Pointer input belongs inside an actual fragment.
    const pointRect = el.getClientRects()[0] ?? r;
    ${prepareInput ? "if (typeof el.focus === 'function') { try { el.focus(); } catch {} }" : ''}
    ${requireFocus ? 'if (document.activeElement !== el) return null;' : ''}
    const w = typeof innerWidth === 'number' ? innerWidth : 0;
    const h = typeof innerHeight === 'number' ? innerHeight : 0;
    const activeTarget = (${normalizeBrowserActiveTargetRect.toString()})({ x: r.left, y: r.top, width: r.width, height: r.height }, { width: w, height: h });
    const label = (${readBrowserActiveTargetLabel.toString()})(el, 512, ${JSON.stringify(locatorLabel ?? '')});
    return { x: pointRect.left + pointRect.width / 2, y: pointRect.top + pointRect.height / 2,
      ...(activeTarget ? { activeTarget: { ...activeTarget, ...(label ? { label } : {}) } } : {}) };
  })()`;
}

function setValueExpression(selector: string | ParsedLocator, value: string): string {
  const safeValue = JSON.stringify(value);
  return `(() => {
    const el = ${synthesizeLocatorElementExpression(parseLocator(selector))};
    if (!el) return false;
    if (el.value === ${safeValue}) return true;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) { desc.set.call(el, ${safeValue}); } else { el.value = ${safeValue}; }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`;
}

function selectOptionExpression(selector: string | ParsedLocator, value: string): string {
  const safeValue = JSON.stringify(value);
  return `(() => {
    const el = ${synthesizeLocatorElementExpression(parseLocator(selector))};
    if (!el || !(el instanceof HTMLSelectElement)) return false;
    if (!el.multiple && el.value === ${safeValue}) return true;
    el.value = ${safeValue};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`;
}

function readPoint(value: unknown): Readonly<{ x: number; y: number }> | null {
  const r = record(value);
  if (!r) return null;
  const x = r.x;
  const y = r.y;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return { x, y };
}

export function createControlAdapterAutomationTransport(input: Readonly<{
  adapter: BrowserDaemonControlAdapter;
  /**
   * Optional rich browser-context route. Production startup passes the canonical context route when
   * `browser.context` is enabled, so agent snapshot verbs consume the same producer as context
   * attach/capture instead of rebuilding a parallel snapshot path in automation.
   */
  browserContext?: Pick<BrowserContextRoutes, 'captureSnapshot'>;
  /**
   * Optional live CDP read surface (MCH-3). When present, read-only page queries dispatch over the
   * SAME transport + view bindings the control adapter opened. Absent ⇒ queries fail closed.
   */
  contextCapture?: BrowserSidecarContextCaptureSurface;
  /**
   * Optional diagnostics summarizer for `getDiagnosticsSummary` queries. Reads the redacted
   * diagnostics ring; never a live DOM query.
   */
  summarizeDiagnostics?: (input: Readonly<{
    browserSessionId: string;
    viewId: string;
    navigationGeneration: number;
  }>) => Readonly<{ summary: string; truncated?: boolean }> | null;
}>): BrowserAutomationCdpTransport {
  const contextCapture = input.contextCapture;
  // A viewer's held pointer spans admitted commands; its custody owner releases this on yield/close.
  const viewerPointers = new Map<string, { handle: BrowserSidecarCdpPageHandle; mouse: Record<string, unknown> }>();
  const releaseInput = async (view: BrowserAutomationViewRef): Promise<void> => {
    const key = browserViewKey(view);
    const held = viewerPointers.get(key);
    if (!held) return;
    await dispatchPageCommand(held.handle, 'Input.dispatchMouseEvent', { ...held.mouse, type: 'mouseReleased', buttons: 0 });
    viewerPointers.delete(key);
  };

  type CredentialTarget = Pick<BrowserAutomationSecretFillRequestV1,
    'browserSessionId' | 'viewId' | 'tabId' | 'frameId' | 'documentId' | 'navigationGeneration' | 'origin' | 'field'>;
  type Refusal = Extract<SecretFillSettlementV1, { status: 'refused' }>;

  function currentCredentialHandle(target: CredentialTarget): BrowserSidecarCdpPageHandle | null {
    if (!contextCapture || !input.adapter.ownsView(target)) return null;
    const handle = contextCapture.resolvePageHandle(target);
    const navigation = contextCapture.getNavigationState?.(target);
    return handle?.targetId === target.tabId && navigation?.navigationGeneration === target.navigationGeneration
      && navigation.loadingState === 'ready' ? handle : null;
  }

  function findFrame(tree: unknown, frameId: string): Record<string, unknown> | null {
    const node = record(tree);
    const frame = record(node?.frame);
    if (frame?.id === frameId) return frame;
    for (const child of Array.isArray(node?.childFrames) ? node.childFrames : []) {
      const found = findFrame(child, frameId);
      if (found) return found;
    }
    return null;
  }

  async function releaseCredentialObjects(handle: BrowserSidecarCdpPageHandle, objects: string[]): Promise<void> {
    for (const objectId of objects.splice(0)) {
      try { await dispatchPageCommand(handle, 'Runtime.releaseObject', { objectId }); } catch { /* No private error escapes cleanup. */ }
    }
  }

  async function proveCredentialTarget(target: CredentialTarget, objects: string[], signal?: AbortSignal,
    focus: 'require' | 'acquire' | 'ignore' = 'require'): Promise<Readonly<{
    handle: BrowserSidecarCdpPageHandle; fieldObjectId: string; executionContextId: number;
  }> | null> {
    const handle = currentCredentialHandle(target);
    if (!handle || signal?.aborted || !/^[1-9]\d*$/u.test(target.field.fieldId)
      || target.field.focusId !== target.field.fieldId) return null;
    const isCurrent = () => {
      const current = currentCredentialHandle(target);
      return !signal?.aborted && current?.targetId === handle.targetId && current?.sessionId === handle.sessionId;
    };
    const read = async (method: string, params?: Record<string, unknown>) => {
      if (!isCurrent()) return undefined;
      const result = await dispatchPageCommand(handle, method, params);
      return isCurrent() ? result : undefined;
    };
    const frame = findFrame(record(await read('Page.getFrameTree'))?.frameTree, target.frameId);
    if (frame?.loaderId !== target.documentId || frame?.securityOrigin !== target.origin) return null;
    // Isolated-world DOM bindings prevent page-defined getters/methods from supplying the proof.
    const world = record(await read('Page.createIsolatedWorld', { frameId: target.frameId, worldName: 'happier-confidential-input' }));
    const executionContextId = world?.executionContextId;
    if (typeof executionContextId !== 'number') return null;
    const elementExpression = synthesizeLocatorElementExpression(parseLocator(target.field.locator));
    const resolve = async (expression: string) => {
      const remote = record(await read('Runtime.evaluate', { expression, contextId: executionContextId,
        returnByValue: false, awaitPromise: false, silent: true }));
      const objectId = stringField(remote?.result, 'objectId');
      if (objectId) objects.push(objectId);
      return objectId;
    };
    const fieldObjectId = await resolve(elementExpression);
    if (!fieldObjectId || !isCurrent()) return null;
    const matchesField = async (objectId: string) => {
      const node = record(record(await read('DOM.describeNode', { objectId, depth: 0 }))?.node);
      return String(node?.backendNodeId) === target.field.fieldId;
    };
    if (!await matchesField(fieldObjectId)) return null;
    if (focus === 'acquire') {
      // Query discovery can identify an unfocused input. Focus only that proven node,
      // through isolated-world native bindings, before the final delivery proof.
      await read('Runtime.callFunctionOn', { objectId: fieldObjectId, returnByValue: true, silent: true,
        functionDeclaration: 'function() { HTMLElement.prototype.focus.call(this); }' });
    }
    if (focus !== 'ignore') {
      const activeObjectId = await resolve('document.activeElement');
      if (!activeObjectId || !await matchesField(activeObjectId)) return null;
    }
    const finalFrame = findFrame(record(await read('Page.getFrameTree'))?.frameTree, target.frameId);
    if (finalFrame?.loaderId !== target.documentId || finalFrame?.securityOrigin !== target.origin) return null;
    const valid = evaluateValue(await read('Runtime.callFunctionOn', {
      objectId: fieldObjectId, returnByValue: true, silent: true,
      functionDeclaration: `function() { return this.isConnected && this.ownerDocument === document
        ${focus !== 'ignore' ? '&& document.hasFocus() && document.activeElement === this' : ''} && (${elementExpression}) === this
        && location.origin === ${JSON.stringify(target.origin)} && !this.disabled && !this.readOnly
        && (this instanceof HTMLTextAreaElement || (this instanceof HTMLInputElement
          && ['text','password','email','search','tel','url','number'].includes(this.type))); }`,
    }));
    return valid === true && isCurrent() ? { handle, fieldObjectId, executionContextId } : null;
  }

  async function prepareConfidentialFill(request: BrowserAutomationSecretFillRequestV1): Promise<ConfidentialSecretFillTarget | Refusal> {
    if (!contextCapture?.getNavigationState) return { status: 'refused', code: 'field_verification_unsupported' };
    const handle = contextCapture.resolvePageHandle(request);
    if (!handle) return { status: 'refused', code: 'target_unavailable' };
    const objects: string[] = [];
    let finished = false;
    let fillStarted = false;
    let settlement: SecretFillSettlementV1 | undefined;
    let submitStarted = false;
    let submitSettlement: NonNullable<Extract<SecretFillSettlementV1, { status: 'filled' }>['submit']> | undefined;
    return {
      ...(contextCapture.resolveNativeObservation?.(request) === 'not_observable'
        ? { nativeObservation: 'not_observable' as const } : {}),
      async isSafe() {
        // A live invocation still needs its hold. Clearing a field or changing loaders cannot
        // establish safety after delivery: page script and Chromium's back/forward cache can retain it.
        return finished && settlement?.status !== 'filled' && settlement?.status !== 'unknown';
      },
      async fill(value, signal) {
        let text: string | undefined;
        let parameters: Record<string, unknown> | undefined;
        let issued = false;
        try {
          if (fillStarted) return settlement ?? { status: 'unknown', code: 'delivery_unknown' };
          fillStarted = true;
          if (signal?.aborted) return settlement = { status: 'canceled', code: 'canceled' };
          if (finished) return settlement = { status: 'refused', code: 'target_changed' };
          if (!await proveCredentialTarget(request, objects, signal, 'acquire')) {
            return settlement = signal?.aborted ? { status: 'canceled', code: 'canceled' }
              : { status: 'refused', code: 'target_changed' };
          }
          // The service's input owner serializes this CDP sequence. D46 accepts the residual
          // verify→insert micro-race; no await or page script carrying material intervenes here.
          text = new TextDecoder('utf-8', { fatal: true }).decode(value);
          parameters = { text };
          issued = true;
          await dispatchPageCommand(handle, 'Input.insertText', parameters);
          return settlement = { status: 'filled', code: 'filled' };
        } catch (error) {
          return settlement = issued && !isBrowserSidecarCdpCommandNotDispatched(error) ? { status: 'unknown', code: 'delivery_unknown' }
            : signal?.aborted ? { status: 'canceled', code: 'canceled' }
              : { status: 'refused', code: 'target_changed' };
        } finally {
          value.fill(0);
          if (parameters) delete parameters.text;
          parameters = undefined;
          text = undefined;
        }
      },
      ...(request.submit ? { async submit(signal?: AbortSignal) {
        if (submitStarted) return submitSettlement ?? { status: 'unknown' as const, code: 'submit_unknown' as const };
        if (finished || settlement?.status !== 'filled' || signal?.aborted) {
          return { status: 'refused' as const, code: 'submit_refused' as const };
        }
        const submit = request.submit!;
        let issued = false;
        try {
          const proof = await proveCredentialTarget(request, objects, signal);
          if (!proof || !/^[1-9]\d*$/u.test(submit.controlId)) return { status: 'refused' as const, code: 'submit_refused' as const };
          const controlExpression = synthesizeLocatorElementExpression(parseLocator(submit.locator));
          const remote = await dispatchPageCommand(handle, 'Runtime.evaluate', { expression: controlExpression,
            contextId: proof.executionContextId, returnByValue: false, awaitPromise: false, silent: true });
          const objectId = stringField(record(remote)?.result, 'objectId');
          if (objectId) objects.push(objectId);
          if (!objectId || !currentCredentialHandle(request) || signal?.aborted) return { status: 'refused' as const, code: 'submit_refused' as const };
          const node = record(record(await dispatchPageCommand(handle, 'DOM.describeNode', { objectId, depth: 0 }))?.node);
          if (String(node?.backendNodeId) !== submit.controlId || !currentCredentialHandle(request) || signal?.aborted) {
            return { status: 'refused' as const, code: 'submit_refused' as const };
          }
          const finalProof = await proveCredentialTarget(request, objects, signal);
          if (!finalProof) return { status: 'refused' as const, code: 'submit_refused' as const };
          submitStarted = true;
          issued = true;
          // Only the separately reviewed exact control is activated. There is no generic Enter
          // fallback, coordinate click, caller script or credential argument in this step.
          const response = await dispatchPageCommand(handle, 'Runtime.callFunctionOn', {
            objectId, arguments: [{ objectId: finalProof.fieldObjectId }], returnByValue: true, silent: true,
            functionDeclaration: `function(field) {
              if (!this.isConnected || this.ownerDocument !== document || !field.isConnected
                || field.ownerDocument !== document || !document.hasFocus() || document.activeElement !== field
                || (${synthesizeLocatorElementExpression(parseLocator(request.field.locator))}) !== field
                || (${controlExpression}) !== this || location.origin !== ${JSON.stringify(request.origin)}
                || this.disabled || !(this instanceof HTMLButtonElement || (this instanceof HTMLInputElement
                  && ['submit','button'].includes(this.type)))) return false;
              HTMLElement.prototype.click.call(this); return true;
            }`,
          });
          const clicked = record(response)?.exceptionDetails ? undefined : evaluateValue(response);
          return submitSettlement = clicked === true ? { status: 'submitted', code: 'submitted' }
            : clicked === false ? { status: 'refused', code: 'submit_refused' }
              : { status: 'unknown', code: 'submit_unknown' };
        } catch (error) {
          return submitSettlement = issued && !isBrowserSidecarCdpCommandNotDispatched(error) ? { status: 'unknown', code: 'submit_unknown' }
            : { status: 'refused', code: 'submit_refused' };
        }
      } } : {}),
      async finish() {
        finished = true;
        await releaseCredentialObjects(handle, objects);
      },
    };
  }

  async function readFocusedCredentialTarget(view: BrowserAutomationViewRef, requestedLocator?: ParsedLocator): Promise<CredentialTarget | undefined> {
    const handle = contextCapture?.resolvePageHandle(view);
    const navigation = contextCapture?.getNavigationState?.(view);
    if (!handle || !navigation || navigation.loadingState !== 'ready' || !input.adapter.ownsView(view)) return undefined;
    const objects: string[] = [];
    const current = () => {
      const bound = contextCapture?.resolvePageHandle(view);
      const state = contextCapture?.getNavigationState?.(view);
      return input.adapter.ownsView(view) && bound?.targetId === handle.targetId && bound?.sessionId === handle.sessionId
        && state?.navigationGeneration === navigation.navigationGeneration && state.loadingState === 'ready';
    };
    try {
      const tree = record(await dispatchPageCommand(handle, 'Page.getFrameTree'));
      if (!current()) return undefined;
      const frame = record(record(tree?.frameTree)?.frame);
      const frameId = stringField(frame, 'id');
      const documentId = stringField(frame, 'loaderId');
      const origin = stringField(frame, 'securityOrigin');
      if (!frameId || !documentId || !origin || !/^https?:\/\//u.test(origin)) return undefined;
      const world = record(await dispatchPageCommand(handle, 'Page.createIsolatedWorld', { frameId, worldName: 'happier-confidential-input' }));
      if (!current() || typeof world?.executionContextId !== 'number') return undefined;
      const remote = await dispatchPageCommand(handle, 'Runtime.evaluate', {
        expression: requestedLocator ? synthesizeLocatorElementExpression(requestedLocator) : 'document.activeElement',
        contextId: world.executionContextId, returnByValue: false, awaitPromise: false, silent: true });
      const objectId = stringField(record(remote)?.result, 'objectId');
      if (objectId) objects.push(objectId);
      if (!objectId || !current()) return undefined;
      const node = record(record(await dispatchPageCommand(handle, 'DOM.describeNode', { objectId, depth: 0 }))?.node);
      if (!current() || typeof node?.backendNodeId !== 'number' || !Number.isSafeInteger(node.backendNodeId) || node.backendNodeId < 1) return undefined;
      const locator = evaluateValue(await dispatchPageCommand(handle, 'Runtime.callFunctionOn', {
        objectId, returnByValue: true, silent: true,
        functionDeclaration: `function() {
          if (this.id) { const selector = '#' + CSS.escape(this.id); if (document.querySelectorAll(selector).length === 1) return selector; }
          const id = Element.prototype.getAttribute.call(this, 'data-testid');
          if (id) { const selector = '[data-testid="' + CSS.escape(id) + '"]'; if (document.querySelectorAll(selector).length === 1) return selector; }
          return null;
        }`,
      }));
      if (!current() || typeof locator !== 'string' || !locator || locator.length > 256) return undefined;
      const target: CredentialTarget = { browserSessionId: view.browserSessionId, viewId: view.viewId,
        tabId: handle.targetId, frameId, documentId,
        navigationGeneration: navigation.navigationGeneration, origin,
        field: { fieldId: String(node.backendNodeId), focusId: String(node.backendNodeId), locator } };
      // Query discovery identifies the requested field without moving focus. Delivery still
      // proves the exact focused node after the person's confidential choice.
      return await proveCredentialTarget(target, objects, undefined, requestedLocator === undefined ? 'require' : 'ignore') ? target : undefined;
    } catch { return undefined; }
    finally { await releaseCredentialObjects(handle, objects); }
  }

  async function dispatchRichSnapshot(
    query: BrowserAutomationCdpPageQueryInput,
  ): Promise<BrowserAutomationCdpPageQueryResult> {
    if (!input.browserContext?.captureSnapshot) return { ok: false, errorCode: 'runtime_unavailable' };
    const snapshot = await input.browserContext.captureSnapshot({
      browserSessionId: query.browserSessionId,
      viewId: query.viewId,
      navigationGeneration: query.navigationGeneration,
      contextId: browserViewContextId(query),
    }, { signal: query.signal, deadlineMs: query.deadlineMs });
    const payload = record(snapshot);
    if (!payload) {
      return { ok: false, errorCode: 'runtime_unavailable' };
    }
    if (payload.ok === false) {
      return {
        ok: false,
        errorCode: payload.errorCode === 'invalid_parameters' ? 'unsupported_action' : 'runtime_unavailable',
      };
    }
    return { ok: true, data: payload };
  }

  async function dispatchPageCommand(
    handle: BrowserSidecarCdpPageHandle,
    method: string,
    params?: Record<string, unknown>,
    context: BrowserAutomationAdapterExecutionContext = {},
  ): Promise<unknown> {
    if (!contextCapture) return undefined;
    if (context.signal?.aborted) throw new DOMException('Browser automation canceled', 'AbortError');
    if (context.deadlineMs !== undefined && Date.now() >= context.deadlineMs) {
      throw new BrowserSidecarCdpTransportError('cdp_request_timeout', 'Browser automation deadline elapsed before dispatch.', 'not_dispatched');
    }
    return contextCapture.transport.dispatchPageCommand({
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.deadlineMs !== undefined ? { deadlineMs: context.deadlineMs } : {}),
      ...(context.requester ? { requester: context.requester } : {}),
      ...(context.sessionBrowserAccess ? { sessionBrowserAccess: context.sessionBrowserAccess } : {}),
      ...(context.sessionBrowserPolicy ? { sessionBrowserPolicy: context.sessionBrowserPolicy } : {}),
      targetId: handle.targetId,
      ...(handle.sessionId ? { sessionId: handle.sessionId } : {}),
      method,
      ...(params ? { params } : {}),
    });
  }

  async function evaluate(handle: BrowserSidecarCdpPageHandle, expression: string, context: BrowserAutomationAdapterExecutionContext = {}, contextId?: number): Promise<unknown> {
    return dispatchPageCommand(handle, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: false,
      ...(contextId === undefined ? {} : { contextId }),
    }, context);
  }

  /** The main frame's isolated world for reviewed submits; Chromium keeps one per document and name. */
  async function reviewedWorld(handle: BrowserSidecarCdpPageHandle, context: BrowserAutomationAdapterExecutionContext): Promise<number | null> {
    const tree = record(await dispatchPageCommand(handle, 'Page.getFrameTree', undefined, context));
    const frameId = stringField(record(tree?.frameTree)?.frame, 'id');
    if (!frameId) return null;
    const world = record(await dispatchPageCommand(handle, 'Page.createIsolatedWorld', {
      frameId, worldName: 'happier-reviewed-click',
    }, context));
    return typeof world?.executionContextId === 'number' ? world.executionContextId : null;
  }

  /** Look at the page until it answers the reviewed click. The action's own deadline ends the look, never the click. */
  async function observeReviewedOutcome(
    handle: BrowserSidecarCdpPageHandle, locator: string, form: BrowserReviewedFormV1, context: BrowserAutomationAdapterExecutionContext,
  ): Promise<BrowserAutomationCdpInputResult> {
    let last = BrowserInteractionResultV1Schema.parse({ kind: 'submission', outcome: 'unconfirmed', messages: [] });
    let formEmptied = false;
    // An acknowledged activation gets one look even if Take over stopped further observation.
    const { signal, ...scope } = context;
    const look = signal?.aborted ? scope : context;
    do {
      if (context.deadlineMs !== undefined && Date.now() >= context.deadlineMs) break;
      try {
        const contextId = await reviewedWorld(handle, look);
        const seen = contextId === null ? null
          : record(evaluateValue(await evaluate(handle, reviewedOutcomeExpression(locator, form), look, contextId)));
        const parsed = BrowserInteractionResultV1Schema.safeParse({ kind: 'submission', outcome: seen?.outcome, messages: seen?.messages });
        if (parsed.success) {
          last = parsed.data;
          formEmptied = seen?.formEmptied === true;
        }
        if (seen?.settled === true) break;
      } catch {
        // A navigation replaces the document mid-look; the next look reads the new one.
      }
      // Direct seam callers have no containing action; they get a single look.
      if (signal?.aborted || context.deadlineMs === undefined) break;
      await delay(Math.min(100, Math.max(0, context.deadlineMs - Date.now())));
    } while (!signal?.aborted);
    return { ok: true, interactionResult: last, ...(formEmptied ? { data: { formEmptied } } : {}) };
  }

  async function withHandledDialogs(
    handle: BrowserSidecarCdpPageHandle,
    context: BrowserAutomationAdapterExecutionContext,
    execute: () => Promise<BrowserAutomationAdapterExecuteResult>,
    response?: BrowserAutomationActionRequestV1['dialogResponse'],
  ): Promise<BrowserAutomationAdapterExecuteResult> {
    type Dialog = NonNullable<BrowserAutomationJavaScriptDialogSummaryV1['dialogs']>[number];
    const handlings: Promise<Dialog | null>[] = [];
    let responseUsed = false;
    let failed = false;
    let uncertainHandling = false;
    const unsubscribe = contextCapture?.subscribeCdpEvents?.(event => {
      if (event.method !== 'Page.javascriptDialogOpening' || event.sessionId !== handle.sessionId) return;
      const type = event.params?.type;
      const kind = type === 'alert' || type === 'confirm' || type === 'prompt' || type === 'beforeunload' ? type : 'unknown';
      const message = typeof event.params?.message === 'string' ? event.params.message : '';
      const matches = typeof event.params?.message === 'string' && !context.signal?.aborted
        && !responseUsed && response?.kind === kind && response.message === message;
      // Claim synchronously: resuming this page can open another dialog before the CDP ack arrives.
      if (matches) responseUsed = true;
      const accept = matches && response?.accept === true;
      const dialog: Dialog = { kind, message, handling: accept ? 'accepted' : 'dismissed' };
      const handling = dispatchPageCommand(handle, 'Page.handleJavaScriptDialog', { accept,
        ...(accept && kind === 'prompt' && response?.promptText !== undefined ? { promptText: response.promptText } : {}),
      }, { ...context, signal: undefined })
        .then(() => dialog, error => {
          failed = true;
          if (!isBrowserSidecarCdpCommandNotDispatched(error)) uncertainHandling = true;
          return null;
        });
      handlings.push(handling);
    });
    try {
      const result = await execute();
      const dialogs: Dialog[] = [];
      // Handling can resume page script which immediately opens another dialog.
      for (let index = 0; index < handlings.length; index += 1) {
        const dialog = await handlings[index];
        if (dialog) dialogs.push(dialog);
      }
      if (failed) {
        const error = browserCdpOperationFailure(context);
        return { ...result, status: context.signal?.aborted ? 'canceled' : error.ok === false && error.errorCode === 'timed_out' ? 'timed_out' : 'failed', errorCode: error.ok === false ? error.errorCode : 'runtime_unavailable',
          interruptionCompletion: uncertainHandling || result.interruptionCompletion === 'uncertain' ? 'uncertain' : 'stopped' };
      }
      if (dialogs.length === 0) return result;
      const handling = dialogs.every(dialog => dialog.handling === dialogs[0].handling) ? dialogs[0].handling : 'mixed';
      return { ...result, resultSummary: { ...result.resultSummary, javascriptDialogs: {
        count: dialogs.length, kinds: [...new Set(dialogs.map(dialog => dialog.kind))], handling, dialogs,
      } } };
    } finally {
      unsubscribe?.();
      for (const handling of handlings) await handling;
    }
  }

  async function inspectSentForm(
    handle: BrowserSidecarCdpPageHandle,
    context: BrowserAutomationAdapterExecutionContext,
    step: Parameters<typeof readSentFormExpression>[0],
    locator?: ParsedLocator,
  ): Promise<BrowserAutomationCdpPageQueryResult> {
    const contextId = await reviewedWorld(handle, context);
    if (contextId === null) return { ok: false, errorCode: 'view_closed' };
    const sent = evaluateValue(await evaluate(handle, readSentFormExpression(step, locator), context, contextId));
    if (sent === false) return { ok: true, data: {} };
    const snapshot = record(sent);
    const review = BrowserInteractionResultV1Schema.safeParse({ kind: 'form', form: snapshot?.form, locator: snapshot?.locator });
    const formReviewId = stringField(snapshot, 'formReviewId');
    return review.success && formReviewId
      ? { ok: true, interactionResult: review.data, data: { formReviewId } }
      : { ok: false, errorCode: 'policy_denied' };
  }

  async function dispatchPageQuery(
    query: BrowserAutomationCdpPageQueryInput,
  ): Promise<BrowserAutomationCdpPageQueryResult> {
    if (query.actionKind === 'clipboardRead' || query.actionKind === 'download' || query.actionKind === 'getInteractionState') {
      return contextCapture?.interactions?.execute(query) ?? { ok: false, errorCode: 'runtime_unavailable' };
    }
    if (query.actionKind === 'snapshot') {
      return dispatchRichSnapshot(query);
    }
    if (query.actionKind === 'semanticSnapshot') {
      const richSnapshot = await dispatchRichSnapshot(query);
      if (!richSnapshot.ok) return richSnapshot;
      const snapshot = record(richSnapshot.data) ?? {};
      return { ok: true, data: { ...snapshot,
        elements: Array.isArray(snapshot.interactiveElements) ? snapshot.interactiveElements : [],
      } };
    }

    if (!contextCapture) {
      return { ok: false, errorCode: 'runtime_unavailable' };
    }
    const handle = contextCapture.resolvePageHandle({
      browserSessionId: query.browserSessionId,
      viewId: query.viewId,
    });
    if (!handle) {
      return { ok: false, errorCode: 'view_closed' };
    }

    try {
      switch (query.actionKind) {
        case 'getStatus': {
          const history = await dispatchPageCommand(handle, 'Page.getNavigationHistory', undefined, query);
          const entry = readCurrentHistoryEntry(history);
          const url = redactSidecarContextUrl(stringField(entry, 'url'));
          return {
            ok: true,
            data: {
              ...(url ? { url } : {}),
              ...(stringField(entry, 'title') ? { title: stringField(entry, 'title') } : {}),
              navigationGeneration: query.navigationGeneration,
            },
          };
        }
        case 'queryElements': {
          const selector = normalizeBrowserAutomationLocator(query.payload);
          if (query.payload.reviewForm === 'tap' || query.payload.reviewForm === 'press') {
            const mask = cdpModifiers(query.payload.modifiers);
            if (mask === null) return { ok: false, errorCode: 'unsupported_action' };
            if (query.payload.reviewForm === 'press') {
              const text = pressText(typeof query.payload.key === 'string' ? query.payload.key : '', mask);
              if (text === '\r' || text === ' ') return inspectSentForm(handle, query, text === '\r' ? 'Enter' : 'Space', selector ?? undefined);
            } else if (query.payload.button !== 'right' && query.payload.button !== 'middle') {
              const coordinates = query.payload.x !== undefined || query.payload.y !== undefined;
              const point = coordinates ? readPoint(query.payload) : null;
              if (point) return inspectSentForm(handle, query, point);
              if (!coordinates && selector) return inspectSentForm(handle, query, 'tap', selector);
            }
            return { ok: true, data: {} };
          }
          if (!selector) {
            return { ok: false, errorCode: 'unsupported_action' };
          }
          if (query.payload.form === true) {
            const contextId = await reviewedWorld(handle, query);
            const form = contextId === null ? null
              : evaluateValue(await evaluate(handle, readReviewedFormExpression(selector), query, contextId));
            const snapshot = record(form);
            const parsed = BrowserReviewedFormV1Schema.safeParse(snapshot?.form);
            const formReviewId = stringField(snapshot, 'formReviewId');
            if (parsed.success && formReviewId) return { ok: true, interactionResult: { kind: 'form', form: parsed.data }, data: { formReviewId } };
            return { ok: false, errorCode: form === 'selector_not_found' || form === 'policy_denied' || form === 'unsupported_action'
              ? form : 'runtime_unavailable' };
          }
          const result = evaluateValue(await evaluate(handle, queryLocatorExpression(selector), query));
          const r = record(result);
          if (r?.error === 'invalid_selector') {
            return { ok: false, errorCode: 'selector_not_found' };
          }
          // Reuse snapshot's isolated-world identity producer for the exact queried input.
          // Discovery proves the node, frame and document; focus is proved at delivery.
          const focusedCredentialTarget = r?.count === 1 && Array.isArray(r.elements)
            && r.elements.some(element => ['input', 'textarea'].includes(String(record(element)?.tag)))
            ? await readFocusedCredentialTarget(query, selector) : undefined;
          return {
            ok: true,
            data: {
              count: typeof r?.count === 'number' ? r.count : 0,
              elements: Array.isArray(r?.elements) ? r.elements : [],
              ...(focusedCredentialTarget ? { focusedCredentialTarget } : {}),
              truncated: r?.truncated === true || typeof r?.count === 'number' && Array.isArray(r.elements) && r.count > r.elements.length,
            },
          };
        }
        case 'getDiagnosticsSummary': {
          if (!input.summarizeDiagnostics) {
            return { ok: false, errorCode: 'runtime_unavailable' };
          }
          const summary = input.summarizeDiagnostics({
            browserSessionId: query.browserSessionId,
            viewId: query.viewId,
            navigationGeneration: query.navigationGeneration,
          });
          if (!summary) {
            return { ok: false, errorCode: 'runtime_unavailable' };
          }
          return {
            ok: true,
            data: { summary: summary.summary, ...(summary.truncated ? { truncated: true } : {}) },
          };
        }
        case 'waitFor': {
          const selector = normalizeBrowserAutomationLocator(query.payload);
          if (!selector) {
            return { ok: false, errorCode: 'unsupported_action' };
          }
          const expression = waitForLocatorExpression(selector, query.payload.condition);
          while (true) {
            const value = evaluateValue(await evaluate(handle, expression, query));
            if (query.signal?.aborted || query.deadlineMs !== undefined && Date.now() >= query.deadlineMs) return browserCdpOperationFailure(query);
            const match = value === true ? { present: true } : record(value);
            if (match) return { ok: true, data: match };
            // Direct seam callers have no containing action; they can only request a single probe.
            if (query.deadlineMs === undefined) return { ok: false, errorCode: 'timed_out' };
            await delay(Math.min(100, Math.max(0, query.deadlineMs - Date.now())), undefined, { signal: query.signal });
          }
        }
        default:
          return { ok: false, errorCode: 'unsupported_action' };
      }
    } catch (error) {
      return browserCdpOperationFailure(query, error);
    }
  }

  async function dispatchInputCommand(
    command: BrowserAutomationCdpInputInput,
  ): Promise<BrowserAutomationCdpInputResult> {
    if (command.actionKind === 'clipboardWrite' || command.actionKind === 'clipboardCut' || command.actionKind === 'answerDialog'
      || (command.actionKind === 'upload' && (typeof command.payload.chooserId === 'string' || 'x' in command.payload))) {
      return contextCapture?.interactions?.execute(command) ?? { ok: false, errorCode: 'runtime_unavailable' };
    }
    if (!contextCapture) {
      return { ok: false, errorCode: 'runtime_unavailable' };
    }
    const handle = contextCapture.resolvePageHandle({
      browserSessionId: command.browserSessionId,
      viewId: command.viewId,
    });
    if (!handle) {
      return { ok: false, errorCode: 'view_closed' };
    }
    const selector = normalizeBrowserAutomationLocator(command.payload) ?? '';
    const pointerKey = browserViewKey(command);
    const pointerPhase = command.actionKind === 'drag' && typeof command.payload.phase === 'string' ? command.payload.phase : null;
    const priorPointer = pointerPhase ? viewerPointers.get(pointerKey) : undefined;
    // Await dispatched input across abort, retaining custody for all resulting commands.
    const { requester, sessionBrowserAccess, sessionBrowserPolicy, deadlineMs } = command;
    const custody = { requester, sessionBrowserAccess, sessionBrowserPolicy };
    const effectScope = { ...custody, deadlineMs };
    const heldInput: { mouse: Record<string, unknown> | null; key: Record<string, unknown> | null } = { mouse: priorPointer?.mouse ?? null, key: null };
    let uncertainEffect = false;
    let cleanupFailed = false;
    const send = async (method: string, params?: Record<string, unknown>) => {
      command.signal?.throwIfAborted();
      const previousMouse = heldInput.mouse;
      const previousKey = heldInput.key;
      if (method === 'Input.dispatchMouseEvent' && params?.type === 'mousePressed') heldInput.mouse = { ...params };
      if (method === 'Input.dispatchMouseEvent' && params?.type === 'mouseMoved' && heldInput.mouse) heldInput.mouse = { ...heldInput.mouse, x: params.x, y: params.y };
      if (method === 'Input.dispatchKeyEvent' && params?.type === 'keyDown' && typeof params.key === 'string') {
        heldInput.key = { ...params };
      }
      try {
        // Once sent, an abort cannot retract CDP input. Await its acknowledgement, then stop at
        // the next checkpoint. Dropping this promise on abort would free admission too early.
        const result = await dispatchPageCommand(handle, method, params, effectScope);
        if (method === 'Input.dispatchMouseEvent' && params?.type === 'mouseReleased') heldInput.mouse = null;
        if (method === 'Input.dispatchKeyEvent' && params?.type === 'keyUp') heldInput.key = null;
        return result;
      } catch (error) {
        if (isBrowserSidecarCdpCommandNotDispatched(error)) {
          heldInput.mouse = previousMouse;
          heldInput.key = previousKey;
        } else if (method.startsWith('Input.') || method === 'DOM.setFileInputFiles') {
          uncertainEffect = true;
        }
        throw error;
      }
    };
    const read = async (expression: string, affectsPage = false, contextId?: number) => {
      command.signal?.throwIfAborted();
      try {
        return await evaluate(handle, expression, effectScope, contextId);
      } catch (error) {
        if (affectsPage && !isBrowserSidecarCdpCommandNotDispatched(error)) {
          uncertainEffect = true;
        }
        throw error;
      }
    };

    const readAndCheck = async (expression: string, affectsPage = false) => {
      const result = await read(expression, affectsPage);
      command.signal?.throwIfAborted();
      return result;
    };

    const targetPoint = async (locator: string | ParsedLocator = selector, prepareInput = true, requireFocus = false) => {
      const value = evaluateValue(await readAndCheck(elementCenterExpression(locator, prepareInput, requireFocus), prepareInput));
      const target = BrowserActiveTargetV1Schema.safeParse(record(value)?.activeTarget);
      if (target.success) command.onActiveTarget?.(target.data);
      return readPoint(value);
    };

    /**
     * With `payload.reviewForm`, a tap or key that would send a form is not delivered: its form comes back for the
     * person's review, and `reviewedClick` sends it. Null when the step sends none.
     */
    const stopBeforeSending = async (step: Readonly<{ x: number; y: number }> | 'Enter' | 'Space'): Promise<BrowserAutomationCdpInputResult | null> => {
      if (command.payload.reviewForm !== true) return null;
      const review = await inspectSentForm(handle, { ...effectScope, signal: command.signal }, step);
      if (!review.ok) return review;
      return review.interactionResult ? { ...review, ok: false, errorCode: 'policy_denied' } : null;
    };

    // Arrow const (not a hoisted `function` declaration) so the narrowed non-null `handle` const is
    // preserved inside the closure; a hoisted declaration is lifted above the `if (!handle)` guard
    // and loses the narrowing.
    const clickAtSelector = async (): Promise<BrowserAutomationCdpInputResult> => {
      const hasCoordinates = command.payload.x !== undefined || command.payload.y !== undefined;
      if (!selector && !hasCoordinates) return { ok: false, errorCode: 'unsupported_action' };
      const point = hasCoordinates ? readPoint(command.payload)
        : await targetPoint();
      if (!point) return { ok: false, errorCode: 'selector_not_found' };
      const mask = cdpModifiers(command.payload.modifiers);
      if (mask === null) return { ok: false, errorCode: 'unsupported_action' };
      const modifiers = Array.isArray(command.payload.modifiers) ? { modifiers: mask } : {};
      const button = command.payload.button === 'right' || command.payload.button === 'middle' ? command.payload.button : 'left';
      const stopped = button === 'left' ? await stopBeforeSending(point) : null;
      if (stopped) return stopped;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      for (let clickCount = 1; clickCount <= (command.payload.clickCount === 2 ? 2 : 1); clickCount += 1) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button, clickCount, ...modifiers });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button, clickCount, ...modifiers });
      }
      return { ok: true };
    };

    const clickReviewedSubmit = async (): Promise<BrowserAutomationCdpInputResult> => {
      const click = record(command.payload.reviewedClick);
      const field = record(click?.field);
      const form = click?.form === undefined ? null : BrowserReviewedFormV1Schema.safeParse(click.form);
      const formReviewId = stringField(click, 'formReviewId');
      const filled = typeof field?.locator === 'string' && field.locator.trim() && typeof field.value === 'string'
        ? { field: { locator: field.locator, value: field.value } } : null;
      const reviewed = form ? form.success ? { form: form.data, formReviewId } : null : filled;
      if (Object.keys(command.payload).length !== 1 || typeof click?.locator !== 'string' || !click.locator.trim() || !reviewed) {
        return { ok: false, errorCode: 'policy_denied' };
      }
      const contextId = await reviewedWorld(handle, effectScope);
      if (contextCapture.getNavigationState?.(command)?.navigationGeneration !== command.navigationGeneration) {
        return { ok: false, errorCode: 'stale_navigation' };
      }
      if (contextId === null) return { ok: false, errorCode: 'view_closed' };
      // Check and activate in the same document turn. A later navigation invalidates the CDP world.
      const result = evaluateValue(await read(reviewedClickExpression(click.locator, reviewed), true, contextId));
      if (result === 'activated') {
        return 'form' in reviewed ? observeReviewedOutcome(handle, click.locator, reviewed.form, { ...effectScope, signal: command.signal }) : { ok: true };
      }
      if (result === 'selector_not_found' || result === 'policy_denied' || result === 'reviewed_form_changed') {
        return { ok: false, errorCode: result };
      }
      return { ok: false, errorCode: 'runtime_unavailable', interruptionCompletion: 'uncertain' };
    };

    const executeInput = async (): Promise<BrowserAutomationCdpInputResult> => { try {
      switch (command.actionKind) {
        case 'click':
          return await ('reviewedClick' in command.payload ? clickReviewedSubmit() : clickAtSelector());
        case 'tap':
          return await clickAtSelector();
        case 'hover': {
          const hasCoordinates = command.payload.x !== undefined || command.payload.y !== undefined;
          if (!selector && !hasCoordinates) return { ok: false, errorCode: 'unsupported_action' };
          const point = hasCoordinates ? readPoint(command.payload) : await targetPoint();
          if (!point) return { ok: false, errorCode: 'selector_not_found' };
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
          return { ok: true };
        }
        case 'focus': {
          if (!selector) return { ok: false, errorCode: 'unsupported_action' };
          const point = await targetPoint(selector, true, true);
          if (!point) return { ok: false, errorCode: 'selector_not_found' };
          return { ok: true };
        }
        case 'type': {
          // Optionally focus a target selector first, then insert text at the focused element.
          if (selector) {
            const point = await targetPoint(selector, true, true);
            if (!point) return { ok: false, errorCode: 'selector_not_found' };
          }
          const text = typeof command.payload.text === 'string' ? command.payload.text : '';
          await send('Input.insertText', { text });
          return { ok: true };
        }
        case 'setValue': {
          if (!selector) return { ok: false, errorCode: 'unsupported_action' };
          await targetPoint(selector, false);
          const value = typeof command.payload.value === 'string' ? command.payload.value : '';
          const ok = evaluateValue(await read(setValueExpression(selector, value), true));
          return ok === true ? { ok: true } : { ok: false, errorCode: 'selector_not_found' };
        }
        case 'select': {
          if (!selector) return { ok: false, errorCode: 'unsupported_action' };
          await targetPoint(selector, false);
          const value = typeof command.payload.value === 'string' ? command.payload.value : '';
          const ok = evaluateValue(await read(selectOptionExpression(selector, value), true));
          return ok === true ? { ok: true } : { ok: false, errorCode: 'selector_not_found' };
        }
        case 'upload': {
          if (!selector || !Array.isArray(command.payload.files)) return { ok: false, errorCode: 'unsupported_action' };
          if (!contextCapture.interactions) return { ok: false, errorCode: 'runtime_unavailable' };
          await targetPoint(selector, false);
          const files = command.payload.files.map(record);
          if (files.some(file => {
            if (!file || typeof file.name !== 'string' || typeof file.text !== 'string') return true;
            const name = basename(file.name.replaceAll('\\', '/'));
            return !name || name === '.' || name === '..' || name !== file.name;
          })) return { ok: false, errorCode: 'unsupported_action' };
          const expression = `(() => { const el = ${synthesizeLocatorElementExpression(parseLocator(selector))}; return el && el.tagName === 'INPUT' && el.type === 'file' ? el : null; })()`;
          const remote = await send('Runtime.evaluate', { expression, returnByValue: false, awaitPromise: false });
          const objectId = stringField(record(remote)?.result, 'objectId');
          if (!objectId) return { ok: false, errorCode: 'selector_not_found' };
          try {
            const paths = await contextCapture.interactions.stageUpload(command, files.map(file => ({
              name: String(file?.name), bytes: Buffer.from(String(file?.text), file?.base64 === true ? 'base64' : 'utf8'),
            })));
            await send('DOM.setFileInputFiles', { objectId, files: paths });
            return { ok: true, data: { fileCount: paths.length } };
          } finally {
            // Chrome reads native File paths later when a form submits. The live interaction
            // owner retains their bytes until this view closes; only the remote object is done.
            await contextCapture.transport.dispatchPageCommand({ targetId: handle.targetId, ...(handle.sessionId ? { sessionId: handle.sessionId } : {}), method: 'Runtime.releaseObject', params: { objectId } });
          }
        }
        case 'drag': {
          if (pointerPhase) {
            const point = readPoint(command.payload);
            if (!point || !['down', 'move', 'up', 'cancel'].includes(pointerPhase)) return { ok: false, errorCode: 'unsupported_action' };
            if (pointerPhase === 'down') {
              if (priorPointer) await releaseInput(command);
              await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
            } else if (pointerPhase === 'move') {
              if (!priorPointer) return { ok: false, errorCode: 'unsupported_action' };
              await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, button: 'left', buttons: 1 });
            } else {
              if (priorPointer) await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
              viewerPointers.delete(pointerKey);
            }
            if (heldInput.mouse && !command.signal?.aborted) {
              viewerPointers.set(pointerKey, { handle, mouse: heldInput.mouse });
              heldInput.mouse = null;
            }
            return { ok: true };
          }
          const source = normalizeBrowserAutomationLocator({ locator: command.payload.from ?? command.payload.source ?? command.payload.locator });
          const target = normalizeBrowserAutomationLocator({ locator: command.payload.to ?? command.payload.target ?? command.payload.destination });
          const fromCoordinates = readPoint(command.payload.from);
          const toCoordinates = readPoint(command.payload.to);
          if ((!fromCoordinates && !source) || (!toCoordinates && !target)) return { ok: false, errorCode: 'unsupported_action' };
          const from = fromCoordinates ?? (source ? await targetPoint(source) : null);
          const to = toCoordinates ?? (target ? await targetPoint(target) : null);
          if (!from || !to) return { ok: false, errorCode: 'selector_not_found' };
          // Locator drag is a page drag-and-drop operation. Raw pointer events do not create the
          // HTML5 DataTransfer that drop targets consume, so deliver the CDP drag lifecycle directly.
          const data = { items: [], dragOperationsMask: 1 };
          await send('Input.dispatchDragEvent', { type: 'dragEnter', ...to, data });
          await send('Input.dispatchDragEvent', { type: 'dragOver', ...to, data });
          await send('Input.dispatchDragEvent', { type: 'drop', ...to, data });
          return { ok: true };
        }
        case 'press': {
          if (selector && !await targetPoint(selector, true, true)) return { ok: false, errorCode: 'selector_not_found' };
          const key = typeof command.payload.key === 'string' ? command.payload.key : '';
          if (!key) return { ok: false, errorCode: 'unsupported_action' };
          const mask = cdpModifiers(command.payload.modifiers);
          if (mask === null) return { ok: false, errorCode: 'unsupported_action' };
          const modifiers = Array.isArray(command.payload.modifiers) ? { modifiers: mask } : {};
          // Chromium's editor/accelerator path uses the virtual code, not only DOM `key`.
          const virtualCode = /^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0)
            : /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(key) ? 111 + Number(key.slice(1)) : CDP_NAMED_KEY_CODES[key];
          const keyParams = { key, ...modifiers, ...(virtualCode === undefined ? {} : { windowsVirtualKeyCode: virtualCode }) };
          // CDP needs the character on keyDown to run the keypress/default-action
          // path (Enter activation/submission and Space activation/editing).
          const text = pressText(key, mask);
          const stopped = text === '\r' ? await stopBeforeSending('Enter') : text === ' ' ? await stopBeforeSending('Space') : null;
          if (stopped) return stopped;
          await send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyParams, ...(text ? { text } : {}) });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyParams });
          return { ok: true };
        }
        case 'scroll': {
          const deltaX = typeof command.payload.deltaX === 'number' ? command.payload.deltaX : 0;
          const deltaY = typeof command.payload.deltaY === 'number' ? command.payload.deltaY : 0;
          const coordinates = readPoint(command.payload);
          let x = coordinates?.x ?? 0;
          let y = coordinates?.y ?? 0;
          if (selector) {
            const point = await targetPoint();
            if (point) {
              x = point.x;
              y = point.y;
            }
          }
          await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY });
          return { ok: true };
        }
        default:
          return { ok: false, errorCode: 'unsupported_action' };
      }
    } catch (error) {
      return browserCdpOperationFailure(command, error);
    } };
    let result: BrowserAutomationCdpInputResult;
    try {
      result = await executeInput();
    } finally {
      // Cleanup is not another action phase: it must release held input even after the containing
      // action's abort/deadline. A failed acknowledgement is reported as uncertain, never stopped.
      if (heldInput.mouse) {
        try {
          await dispatchPageCommand(handle, 'Input.dispatchMouseEvent', { ...heldInput.mouse, type: 'mouseReleased', buttons: 0 }, custody);
          if (pointerPhase) viewerPointers.delete(pointerKey);
        } catch {
          cleanupFailed = true;
          if (pointerPhase) viewerPointers.set(pointerKey, { handle, mouse: heldInput.mouse });
        }
      }
      if (heldInput.key) {
        try { await dispatchPageCommand(handle, 'Input.dispatchKeyEvent', { ...heldInput.key, type: 'keyUp' }, custody); }
        catch { cleanupFailed = true; }
      }
    }
    if (command.signal?.aborted && result.interactionResult?.kind !== 'submission') {
      return { ok: false, errorCode: 'user_canceled', interruptionCompletion: uncertainEffect || cleanupFailed ? 'uncertain' : 'stopped' };
    }
    return uncertainEffect || cleanupFailed
      ? { ok: false, errorCode: 'runtime_unavailable', interruptionCompletion: 'uncertain' }
      : result;
  }

  return {
    ownsView: (view) => input.adapter.ownsView(view),
    releaseInput,
    getNavigationGeneration: (view) => contextCapture?.getNavigationState?.(view)?.navigationGeneration ?? null,
    dispatchControlCommand: async (command, context) => await input.adapter.dispatchCommand(command, context),
    dispatchPageQuery,
    prepareConfidentialFill,
    readFocusedCredentialTarget,
    ...(contextCapture ? {
      dispatchInputCommand,
      executePageOperation: (context: BrowserAutomationViewRef & BrowserAutomationAdapterExecutionContext & Pick<BrowserAutomationActionRequestV1, 'dialogResponse' | 'requestedBy'>,
        execute: () => Promise<BrowserAutomationAdapterExecuteResult>) => {
        const handle = contextCapture.resolvePageHandle(context);
        if (context.dialogResponse && !contextCapture.subscribeCdpEvents) {
          return Promise.resolve({ status: 'unsupported', fidelity: 'cdp', trustedInput: false, errorCode: 'unsupported_action' });
        }
        // Human input leaves the page's dialog pending for the streamed answer UI. Agent Actions
        // retain bounded automatic handling, including an explicitly approved response.
        return handle && (context.requestedBy !== 'user' || context.dialogResponse)
          ? withHandledDialogs(handle, context, execute, context.dialogResponse) : execute();
      },
    } : {}),
  };
}
