import { randomUUID } from 'node:crypto';

import type { BrowserReviewedFormV1 } from '@happier-dev/protocol/browser/automation/v1';
import { browserContextSensitiveElementPredicate } from '@happier-dev/protocol/browser/context/privacy';
import { parseLocator, type ParsedLocator } from '@happier-dev/protocol/browser/automation/locators';

import { SYNTHESIZE_SELECTOR } from '../../context/cdp/snapshotEvaluators';
import { synthesizeLocatorElementsExpression } from '../locators';

/**
 * Page expressions behind a reviewed submit: read what a submit control would send, click it only while the page
 * still holds exactly that, then look at the page again. All run in one isolated world per document, so page script
 * can neither answer for the DOM nor see the remembered form.
 */
const PAGE = `
  const text = value => String(value ?? '').replace(/\\s+/g, ' ').trim();
  const attribute = (element, name) => Element.prototype.getAttribute.call(element, name);
  const shown = element => element.isConnected && element.getClientRects().length > 0;
  const isSensitive = ${browserContextSensitiveElementPredicate};
  const sendsForm = control => (control instanceof HTMLButtonElement || control instanceof HTMLInputElement)
    && (control.type === 'submit' || control.type === 'image') && !!control.form;
  const isSubmit = control => sendsForm(control) && control.isConnected && !control.matches(':disabled') && shown(control);
  // A field may be named "elements"; the form's own tree lists the controls instead of the form.
  const controlsOf = form => Array.from(Node.prototype.getRootNode.call(form).querySelectorAll('input,select,textarea')).filter(field => field.form === form
    && !field.matches(':disabled') && !['hidden', 'submit', 'button', 'reset', 'image'].includes(field.type));
  const sendButton = form => Array.from(Node.prototype.getRootNode.call(form).querySelectorAll('button,input')).find(control => control.form === form && sendsForm(control));
  // Enter in a field presses the form's first send button. Without one it sends a form with a single line to fill.
  const enterSends = field => {
    if (!(field instanceof HTMLInputElement) || !field.form || ['submit', 'button', 'reset', 'image', 'file', 'color'].includes(field.type)) return null;
    const button = sendButton(field.form);
    if (button) return button.matches(':disabled') ? null : shown(button) ? button : field;
    return controlsOf(field.form).filter(other => other instanceof HTMLInputElement
      && !['checkbox', 'radio', 'range', 'color', 'file'].includes(other.type)).length <= 1 ? field : null;
  };
  // A field stands for its form only where no send button is on screen.
  const mayReview = control => isSubmit(control) || shown(control) && enterSends(control) === control;
  const describedIds = field => ['aria-errormessage', 'aria-describedby'].flatMap(name => (attribute(field, name) ?? '').split(/\\s+/)).filter(Boolean);
  const labelOf = field => {
    const labels = Array.from(field.labels ?? []).map(label => {
      const copy = label.cloneNode(true);
      // A wrapping label may also hold the control and its error; neither names the field.
      copy.querySelectorAll('*').forEach(nested => {
        if (nested.matches('input,select,textarea,button,[role="alert"]') || describedIds(field).includes(nested.id)) nested.remove();
      });
      return text(copy.textContent);
    }).filter(Boolean).join(' ');
    return labels || text(attribute(field, 'aria-label')) || text(attribute(field, 'placeholder')) || text(attribute(field, 'name'));
  };
  const valueOf = field => {
    if (isSensitive(field)) return null;
    if (field instanceof HTMLSelectElement) return Array.from(field.selectedOptions).map(option => text(option.textContent)).join(', ');
    if (field.type === 'checkbox' || field.type === 'radio') return field.checked;
    if (field.type === 'file') return Array.from(field.files ?? []).map(file => file.name).join(', ');
    return field.value;
  };
  const submitButton = control => sendsForm(control) ? control : sendButton(control.form);
  const submitAction = (control, button) => {
    const override = button ? attribute(button, 'formaction') : null;
    return new URL((override ?? attribute(control.form, 'action')) || location.href, document.baseURI);
  };
  const readForm = (control, button, action) => {
    return {
      destination: /^https?:$/.test(action.protocol) ? action.origin + action.pathname : action.protocol,
      control: !button ? labelOf(control) : text(attribute(button, 'aria-label'))
        || text(button instanceof HTMLInputElement ? button.value || button.alt : button.textContent),
      fields: controlsOf(control.form).filter(field => field.type !== 'radio' || field.checked)
        .map(field => ({ label: labelOf(field), value: valueOf(field) })),
    };
  };
  const rememberProposal = (control, id) => {
    const button = submitButton(control);
    const action = submitAction(control, button);
    const previous = globalThis.happierFormProposal;
    const formReviewId = previous?.action === action.href ? previous.id : id;
    // Keep the full URL inside this document's isolated world. Only an opaque reference leaves it.
    globalThis.happierFormProposal = { action: action.href, id: formReviewId };
    return { form: readForm(control, button, action), formReviewId };
  };
  const described = field => describedIds(field)
    .map(id => text(field.getRootNode().getElementById(id)?.textContent)).filter(Boolean).join(' ');
  const fieldErrors = form => controlsOf(form).filter(field => attribute(field, 'aria-invalid') === 'true')
    .map(field => [labelOf(field), described(field)].filter(Boolean).join(': '));
  const ALERTS = '[role="alert"],[aria-live="assertive"]';
  const notices = (selector = ALERTS + ',[role="status"]') => Array.from(document.querySelectorAll(selector))
    .filter(shown).map(notice => text(notice.textContent)).filter(Boolean);
`;

const locate = (locator: ParsedLocator): string => synthesizeLocatorElementsExpression(locator);

export function readReviewedFormExpression(locator: ParsedLocator): string {
  return `(() => {
    ${PAGE}
    const controls = ${locate(locator)};
    if (controls.length !== 1) return 'selector_not_found';
    return mayReview(controls[0]) ? rememberProposal(controls[0], ${JSON.stringify(randomUUID())})
      : sendsForm(controls[0]) ? 'policy_denied' : 'unsupported_action';
  })()`;
}

/**
 * What a tap at this point, or Enter or Space on the focused element, would send: its form and what sends it. `false`
 * when it sends none. Only the page's own form controls tell: a script behind another button, or a page embedded in
 * this one, does not.
 */
export function readSentFormExpression(
  step: Readonly<{ x: number; y: number }> | 'tap' | 'Enter' | 'Space',
  locator?: ParsedLocator,
): string {
  const key = step === 'Enter' || step === 'Space';
  const hit = locator ? `(${locate(locator)})[0]` : 'find(document)';
  const find = typeof step === 'string' ? 'root.activeElement' : `root.elementFromPoint(${step.x}, ${step.y})`;
  return `(() => {
    ${PAGE}
    ${SYNTHESIZE_SELECTOR}
    const find = root => ${find};
    let hit = ${hit};
    ${locator ? '' : 'while (hit?.shadowRoot && find(hit.shadowRoot) && find(hit.shadowRoot) !== hit) hit = find(hit.shadowRoot);'}
    if (!hit) return false;
    const control = ${key
      ? `isSubmit(hit) ? hit : ${step === 'Enter' ? 'enterSends(hit)' : 'null'}`
      : `[hit.closest('button,input'), hit.closest('label')?.control].find(isSubmit)`};
    return control ? { ...rememberProposal(control, ${JSON.stringify(randomUUID())}), locator: synth(control) } : false;
  })()`;
}

/** Check and activate in the same document turn. */
export function reviewedClickExpression(
  locator: string,
  reviewed: Readonly<{ form: BrowserReviewedFormV1; formReviewId?: string }> | Readonly<{ field: Readonly<{ locator: string; value: string }> }>,
): string {
  const check = 'form' in reviewed
    ? `const proposal = globalThis.happierFormProposal;
    const button = submitButton(control);
    const action = submitAction(control, button);
    if (proposal?.action !== action.href) return 'policy_denied';
    ${reviewed.formReviewId === undefined ? '' : `if (proposal.id !== ${JSON.stringify(reviewed.formReviewId)}) return 'policy_denied';`}
    if (JSON.stringify(readForm(control, button, action)) !== ${JSON.stringify(JSON.stringify(canonicalForm(reviewed.form)))}) return 'policy_denied';`
    : `const fields = ${locate(parseLocator(reviewed.field.locator))};
    if (fields.length !== 1) return 'selector_not_found';
    const [input] = fields;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)
      || input.form !== control.form
      || input.type === 'password' || !input.isConnected || input.matches(':disabled')
      || input.value !== ${JSON.stringify(reviewed.field.value)}) return 'policy_denied';`;
  return `(() => {
    ${PAGE}
    const controls = ${locate(parseLocator(locator))};
    if (controls.length !== 1) return 'selector_not_found';
    const [control] = controls;
    if (!mayReview(control)) return 'policy_denied';
    ${check}
    ${'form' in reviewed ? 'globalThis.happierReviewedForm = { form: control.form, seen: [...fieldErrors(control.form), ...notices()] };' : ''}
    if (isSubmit(control)) HTMLElement.prototype.click.call(control);
    else HTMLFormElement.prototype.requestSubmit.call(control.form, sendButton(control.form));
    return 'activated';
  })()`;
}

function canonicalForm(form: BrowserReviewedFormV1): BrowserReviewedFormV1 {
  return { destination: form.destination, control: form.control, fields: form.fields.map(({ label, value }) => ({ label, value })) };
}

/**
 * What the page shows after the click. `settled: false` means keep looking; its outcome is what stands if time runs out.
 * An alert is quoted and never accepted, and neither is a form that still holds the draft. An emptied form
 * keeps waiting for a visible receipt. A form that is gone needs a new notice or another document.
 */
export function reviewedOutcomeExpression(locator: string, form: BrowserReviewedFormV1): string {
  const hadText = form.fields.some(field => typeof field.value === 'string' && field.value !== '');
  return `(() => {
    ${PAGE}
    const waiting = { settled: false, outcome: 'unconfirmed', messages: [] };
    if (document.readyState !== 'complete') return waiting;
    const held = globalThis.happierReviewedForm;
    const seen = held?.seen ?? [];
    const found = ${locate(parseLocator(locator))};
    const form = held && shown(held.form) ? held.form : found.length === 1 && found[0].form && shown(found[0].form) ? found[0].form : null;
    const unseen = notice => !seen.includes(notice);
    const fresh = notices().filter(unseen);
    const alerted = notices(ALERTS).some(unseen);
    if (form) {
      const typed = controlsOf(form).filter(field => field instanceof HTMLTextAreaElement
        || field instanceof HTMLInputElement && !['checkbox', 'radio', 'file'].includes(field.type));
      const emptied = ${hadText} && typed.length > 0 && typed.every(field => field.value === '');
      // Resetting after a send can make required fields invalid again.
      const blocked = emptied || form.noValidate ? [] : controlsOf(form).filter(field => field.matches(':invalid'))
        .map(field => [labelOf(field), text(field.validationMessage)].filter(Boolean).join(': '));
      const errors = fieldErrors(form);
      if (blocked.length > 0) return { settled: true, outcome: 'refused', messages: blocked };
      if (errors.some(error => !seen.includes(error))) return { settled: true, outcome: 'refused', messages: errors };
      if (emptied) {
        if (alerted) return { settled: true, outcome: 'unconfirmed', messages: fresh, formEmptied: true };
        if (fresh.length > 0) return { settled: true, outcome: 'accepted', messages: fresh };
        return { ...waiting, formEmptied: true };
      }
      if (fresh.length > 0) return { settled: true, outcome: 'unconfirmed', messages: fresh };
      return errors.length > 0 ? { settled: false, outcome: 'refused', messages: errors } : waiting;
    }
    if (alerted) return { settled: true, outcome: 'unconfirmed', messages: fresh };
    if (document.querySelector('[aria-busy="true"]')) return waiting;
    const evidence = fresh.length > 0 ? fresh : [text(document.querySelector('h1')?.textContent) || text(document.title)].filter(Boolean);
    // The remembered form is still known here, so this is the same document.
    if (held && fresh.length === 0) return { settled: false, outcome: 'unconfirmed', messages: evidence };
    const status = performance.getEntriesByType?.('navigation')[0]?.responseStatus ?? 0;
    // An error page or a sign-in page also replaces the form; neither shows that anything was sent.
    const accepted = status < 400 && !document.querySelector('input[type="password"]');
    return { settled: true, outcome: accepted ? 'accepted' : 'unconfirmed', messages: evidence };
  })()`;
}
