/// <reference lib="dom" />
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { BrowserAutomationActionKindV1 } from '@happier-dev/protocol/browser/automation/v1';

import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import type { ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';

import { createActionExecutorBoundaryFixture } from '../../../../../../../packages/tests/src/testkit/actionExecutorBoundary';
import { createBrowserAutomationRoutes } from '../routes';
import { createBrowserAutomationDaemonService } from '../service';
import { createReviewedFormPage } from './reviewedForm.testkit';

const DRAFT = `
  <form action="https://mail.example.test/send?session=private">
    <label>To <input id="to" name="to" type="email" required></label>
    <label for="subject">Subject</label><input id="subject" name="elements">
    <textarea aria-label="Body"></textarea>
    <label><input type="checkbox" name="copy"> Send me a copy</label>
    <input type="hidden" name="token" value="hidden-value">
    <label>Password <input type="password" value="hunter2"></label>
    <button id="send">Send</button>
  </form>`;

const pages: Awaited<ReturnType<typeof createReviewedFormPage>>[] = [];
afterEach(() => { pages.splice(0).forEach(page => page.dispose()); document.body.innerHTML = ''; });

async function draftPage(submitted: (event: SubmitEvent) => void) {
  const page = await createReviewedFormPage();
  pages.push(page);
  document.body.innerHTML = DRAFT;
  document.querySelector('form')!.addEventListener('submit', event => { event.preventDefault(); submitted(event); });
  let request = 0;
  const execute = (actionKind: BrowserAutomationActionKindV1, payload: Record<string, unknown>, timeoutMs = 2_000) => page.execute({
    v: 1, browserSessionId: page.browserSessionId, viewId: page.viewId, automationRequestId: `request:${++request}`,
    requestedBy: 'agent', requesterRef: { kind: 'account', id: 'requester' },
    navigationGeneration: page.readGeneration(), actionKind, payload, timeoutMs,
  });
  const inspect = async () => {
    const result = await execute('queryElements', { locator: '#send', form: true });
    if (result.interactionResult?.kind !== 'form') throw new Error('Expected the page to read its form');
    return { form: result.interactionResult.form, formReviewId: result.resultSummary.formReviewId };
  };
  const read = async () => (await inspect()).form;
  const send = (form: unknown, timeoutMs?: number, formReviewId?: unknown) => execute('click', {
    reviewedClick: { locator: '#send', field: { locator: '#to', value: 'proposed by the model' }, form,
      ...(formReviewId === undefined ? {} : { formReviewId }) },
  }, timeoutMs);
  return { page, execute, read, inspect, send };
}

/** A new document starts with an empty isolated world, so nothing the click remembered is left. */
function openedPage(html: string) {
  Reflect.deleteProperty(globalThis, 'happierReviewedForm');
  document.body.innerHTML = html;
}

function emptyDraft() {
  for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('#to, #subject, textarea, [type="password"]')) {
    field.value = '';
  }
}

describe('reviewed submit on a managed page', () => {
  it.each(['edited', 'held', 'unchanged'] as const)('uses the ordinary Agent approval when the draft is %s', async mode => {
    const sent: string[] = [];
    const { page, execute } = await draftPage(() => {
      sent.push(document.querySelector<HTMLInputElement>('#subject')!.value);
      document.body.innerHTML = '<p role="status">Message sent</p>';
    });
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    await execute('setValue', { locator: '#subject', value: 'Original subject' });
    const view = { browserSessionId: page.browserSessionId, viewId: page.viewId };
    const service = createBrowserAutomationDaemonService({ adapter: page.adapter });
    const routes = createBrowserAutomationRoutes({ service });
    const records = new Map<string, ApprovalRequest>();
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({
      runtimeActionExecute: args => routes.dispatch(args.actionId, args.input, args.context),
      readActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1, actions: {
        'browser.automation.click': { approvalRequiredSurfaces: ['agent'] },
      } }),
      isApprovalExecutionOriginCurrent: async () => true,
      approvalsCreate: async ({ request }) => {
        const artifactId = `approval-${records.size + 1}`;
        records.set(artifactId, request);
        return { artifactId };
      },
      approvalsGet: async ({ artifactId }) => records.get(artifactId) ?? null,
      approvalsUpdate: async ({ artifactId, request }) => { records.set(artifactId, request); return { ok: true }; },
    }));
    const ask = (index: number) => executor.execute('browser.automation.click', {
      v: 1, ...view, automationRequestId: `send-${index}`, navigationGeneration: page.readGeneration(),
      requestedBy: 'agent', requesterRef: { kind: 'account', id: 'requester' }, actionKind: 'click',
      payload: { reviewedClick: { locator: '#send', field: { locator: '#to', value: 'nora@example.test' } } },
      timeoutMs: 2000,
    }, { surface: 'agent', authority: 'account_automation', serverId: 'home', defaultSessionId: view.browserSessionId,
      defaultSessionMachineId: 'machine', actionRequestId: `send-${index}`, actionCaller: { kind: 'host' } });
    const person = { authority: 'present_user' } as const;
    const approve = (index: number) => executor.execute('approval.request.decide', { artifactId: `approval-${index}`, decision: 'approve' },
      { ...person, surface: 'ui' });
    try {
      expect(await ask(1)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      expect(records.get('approval-1')?.preview).toMatchObject({ actionArgs: { payload: { reviewedClick: {
        form: { fields: expect.arrayContaining([{ label: 'Subject', value: 'Original subject' }]) },
      } } } });
      await service.recordHumanInput({ ...view, ...person });
      if (mode === 'edited') document.querySelector<HTMLInputElement>('#subject')!.value = 'Edited subject';
      if (mode !== 'held') expect(await service.handBack({ ...view, ...person })).toEqual({ ok: true });
      await approve(1);
      expect(sent).toEqual(mode === 'unchanged' ? ['Original subject'] : []);
      expect(records.get('approval-1')).toMatchObject(mode === 'unchanged'
        ? { status: 'executed', execution: { ok: true } }
        : { status: 'failed', execution: { ok: false, errorCode: mode === 'held' ? 'human_interrupted' : 'reviewed_form_changed' } });
      if (mode === 'edited') {
        expect(await ask(2)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
        await approve(2);
        expect(sent).toEqual(['Edited subject']);
      }
    } finally { service.dispose(); }
  });

  it('reads what the form would send, without hidden or secret values', async () => {
    const { page, execute, read } = await draftPage(() => {});
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    await execute('setValue', { locator: '#subject', value: 'Kickoff notes' });
    await expect(read()).resolves.toEqual({
      destination: 'https://mail.example.test/send', control: 'Send', fields: [
        { label: 'To', value: 'nora@example.test' }, { label: 'Subject', value: 'Kickoff notes' }, { label: 'Body', value: '' },
        { label: 'Send me a copy', value: false }, { label: 'Password', value: null },
      ],
    });
    expect(JSON.stringify(page.timeline)).not.toContain('nora@example.test');
  });

  it('says that a link sends no form, and refuses a send button that is off', async () => {
    const { execute } = await draftPage(() => {});
    document.body.insertAdjacentHTML('beforeend', '<a id="new" href="https://mail.example.test/new">New request</a>');
    await expect(execute('queryElements', { locator: '#new', form: true })).resolves.toMatchObject({ status: 'failed', errorCode: 'unsupported_action' });
    document.querySelector<HTMLButtonElement>('#send')!.disabled = true;
    await expect(execute('queryElements', { locator: '#send', form: true })).resolves.toMatchObject({ status: 'failed', errorCode: 'policy_denied' });
  });

  describe('a step that is to stop where it would send a form', () => {
    const step = async (actionKind: 'tap' | 'press', payload: Record<string, unknown>, html = DRAFT) => {
      let sent = 0;
      const { execute } = await draftPage(() => {});
      document.body.innerHTML = `${html}<button id="more" type="button"><b>More</b></button>`;
      let used = 0;
      document.querySelector('#more')!.addEventListener('click', () => { used += 1; });
      document.querySelector('form')!.addEventListener('submit', event => { event.preventDefault(); sent += 1; });
      document.querySelector<HTMLInputElement>('input[type="email"]')?.setAttribute('value', 'nora@example.test');
      const result = await execute(actionKind, { ...payload, reviewForm: true });
      return { result, execute, sent: () => sent, used: () => used };
    };
    const search = '<form action="https://mail.example.test/find"><label>Search <input id="query"></label></form>';

    it.each([
      ['a tap on the button', 'tap', { locator: '#send' }, DRAFT, '#send'],
      ['a tap on what the button holds', 'tap', { locator: '#label' }, DRAFT.replace('>Send<', '><span id="label">Send</span><'), '#send'],
      ['a picture that sends', 'tap', { locator: '#send' }, DRAFT.replace('<button id="send">Send</button>', '<input id="send" type="image" alt="Send">'), '#send'],
      ['Enter in a field', 'press', { key: 'Enter', locator: '#subject' }, DRAFT, '#send'],
      ['Enter on the button', 'press', { key: 'Enter', locator: '#send' }, DRAFT, '#send'],
      ['Space on the button', 'press', { key: ' ', locator: '#send' }, DRAFT, '#send'],
      ['Enter where the button is hidden', 'press', { key: 'Enter', locator: '#subject' }, DRAFT.replace('id="send"', 'id="send" hidden'), '#subject'],
      ['Enter in a form without a button', 'press', { key: 'Enter', locator: '#query' }, search, '#query'],
    ] as const)('reads the form for %s, and the approved review sends it', async (_name, kind, payload, html, locator) => {
      const { result, execute, sent } = await step(kind, payload, html);
      expect(result).toMatchObject({ status: 'failed', errorCode: 'policy_denied', interactionResult: { kind: 'form', locator } });
      expect(sent()).toBe(0);
      const form = result.interactionResult?.kind === 'form' ? result.interactionResult.form : null;
      expect(form?.control).toBe(html === search ? 'Search' : 'Send');
      await expect(execute('click', { reviewedClick: { locator, form } }, 50)).resolves.toMatchObject({ status: 'succeeded' });
      expect(sent()).toBe(1);
    });

    it.each([
      ['another button', 'tap', { locator: '#more' }],
      ['the send button with the right mouse button', 'tap', { locator: '#send', button: 'right' }],
      ['another key', 'press', { key: 'Tab', locator: '#subject' }],
      ['Enter in a text of several lines', 'press', { key: 'Enter', locator: 'textarea' }],
      ['Enter on another button', 'press', { key: 'Enter', locator: '#more' }],
    ] as const)('just does %s', async (_name, kind, payload) => {
      const { result, used } = await step(kind, payload);
      expect(result).toMatchObject({ status: 'succeeded' });
      expect(result.interactionResult).toBeUndefined();
      expect(used()).toBe(payload.locator === '#more' ? 1 : 0);
    });

    it('sends as before when nobody asked it to stop', async () => {
      const { execute, sent } = await step('tap', { locator: '#more' });
      await expect(execute('tap', { locator: '#send' })).resolves.toMatchObject({ status: 'succeeded' });
      expect(sent()).toBe(1);
    });
  });

  it('requires a new review after only the destination query changes', async () => {
    const sentTo: (string | null)[] = [];
    const { execute, inspect, send } = await draftPage(event => {
      if (!(event.currentTarget instanceof HTMLFormElement)) throw new Error('Expected the submitted form');
      sentTo.push(new URL(event.currentTarget.action).searchParams.get('queue'));
      event.currentTarget.outerHTML = '<p role="status">Message sent</p>';
    });
    const form = document.querySelector<HTMLFormElement>('form')!;
    form.setAttribute('action', 'https://mail.example.test/send?queue=drafts');
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    const original = await inspect();
    form.setAttribute('action', 'https://mail.example.test/send?queue=outgoing');
    await expect(send(original.form, undefined, original.formReviewId)).resolves.toMatchObject({ status: 'failed', errorCode: 'reviewed_form_changed' });
    expect(sentTo).toEqual([]);

    const fresh = await inspect();
    expect(fresh.form).toEqual(original.form);
    expect(JSON.stringify(fresh)).not.toContain('queue');
    await expect(send(original.form, undefined, original.formReviewId)).resolves.toMatchObject({ status: 'failed', errorCode: 'reviewed_form_changed' });
    form.querySelector<HTMLInputElement>('input[type="hidden"]')!.value = 'updated-token';
    await expect(send(fresh.form, undefined, fresh.formReviewId)).resolves.toMatchObject({ status: 'succeeded', interactionResult: { outcome: 'accepted' } });
    expect(sentTo).toEqual(['outgoing']);
  });

  it('refuses a changed draft or destination, then reports a form error, a corrected send and silence for what they are', async () => {
    const sent: string[] = [];
    let respond: () => void = () => {};
    const { page, execute, read, send } = await draftPage(() => {
      sent.push(document.querySelector<HTMLInputElement>('#to')!.value);
      respond();
    });
    const to = document.querySelector<HTMLInputElement>('#to')!;

    // The browser's own validation stops an incomplete form.
    await expect(send(await read())).resolves.toMatchObject({ status: 'succeeded',
      interactionResult: { kind: 'submission', outcome: 'refused', messages: [expect.stringContaining('To')] } });

    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    const reviewed = await read();
    await execute('setValue', { locator: '#to', value: 'other@example.test' });
    await expect(send(reviewed)).resolves.toMatchObject({ status: 'failed', errorCode: 'policy_denied' });
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    document.querySelector('form')!.setAttribute('action', 'https://elsewhere.example.test/send');
    await expect(send(reviewed)).resolves.toMatchObject({ status: 'failed', errorCode: 'policy_denied' });
    expect(sent).toEqual([]);

    respond = () => {
      to.setAttribute('aria-invalid', 'true');
      to.setAttribute('aria-describedby', 'to-error');
      to.insertAdjacentHTML('afterend', '<p id="to-error" role="alert">This address does not exist</p>');
    };
    await expect(send(await read())).resolves.toMatchObject({ status: 'succeeded',
      interactionResult: { kind: 'submission', outcome: 'refused', messages: ['To: This address does not exist'] } });
    expect(to.value).toBe('nora@example.test');

    // The page keeps its old error until it answers again; that error is not the answer to this send.
    await execute('setValue', { locator: '#to', value: 'nora.weiss@example.test' });
    respond = () => { setTimeout(() => { document.body.innerHTML = '<p role="status">Message sent</p>'; }, 150); };
    await expect(send(await read())).resolves.toMatchObject({ status: 'succeeded',
      interactionResult: { kind: 'submission', outcome: 'accepted', messages: ['Message sent'] } });
    expect(sent).toEqual(['nora@example.test', 'nora.weiss@example.test']);
    expect(JSON.stringify(page.timeline)).not.toContain('nora');
  });

  it('never calls a send accepted while the page still holds the draft or asks to sign in', async () => {
    let respond: () => void = () => {};
    const { execute, read, send } = await draftPage(() => respond());
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    respond = () => { document.querySelector('#send')!.textContent = 'Sending'; };
    await expect(send(await read(), 250)).resolves.toMatchObject({
      interactionResult: { kind: 'submission', outcome: 'unconfirmed', messages: [] } });
    respond = () => { document.body.innerHTML = '<h1>Sign in</h1><input type="password">'; };
    await expect(send(await read(), 250)).resolves.toMatchObject({
      interactionResult: { kind: 'submission', outcome: 'unconfirmed', messages: ['Sign in'] } });
  });

  const show = (html: string) => { document.body.innerHTML = html; };
  const FAILED = '<p role="alert">Something went wrong</p>';
  it.each([
    ['the page only empties the form', emptyDraft, 'unconfirmed', [], true],
    ['the page empties the form before a late receipt', () => {
      emptyDraft();
      setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<p role="status">Message sent</p>'), 150);
    }, 'accepted', ['Message sent']],
    ['an alert replaces the form', () => show(FAILED), 'unconfirmed', ['Something went wrong']],
    ['the page empties the form beside an alert', () => {
      emptyDraft();
      document.body.insertAdjacentHTML('beforeend', FAILED);
    }, 'unconfirmed', ['Something went wrong'], true],
    ['a sending view replaces the form before an alert', () => {
      show('<h1>Sending</h1>');
      setTimeout(() => show(FAILED), 150);
    }, 'unconfirmed', ['Something went wrong']],
    ['a sending view replaces the form before a notice', () => {
      show('<h1>Sending</h1>');
      setTimeout(() => show('<p role="status">Message sent</p>'), 150);
    }, 'accepted', ['Message sent']],
    ['the form goes away without a word', () => show('<h1>Inbox</h1>'), 'unconfirmed', ['Inbox']],
    ['another page opens', () => { openedPage('<h1>Thank you</h1>'); }, 'accepted', ['Thank you']],
    ['another page opens with an alert', () => { openedPage(FAILED); }, 'unconfirmed', ['Something went wrong']],
  ] as const)('reports what the page showed when %s', async (_case, respond, outcome, messages, formEmptied) => {
    const { execute, read, send } = await draftPage(respond);
    await execute('setValue', { locator: '#to', value: 'nora@example.test' });
    const result = await send(await read(), 600);
    expect(result).toMatchObject({ status: 'succeeded',
      interactionResult: { kind: 'submission', outcome, messages } });
    expect(result.resultSummary.formEmptied).toBe(formEmptied);
  });
});
