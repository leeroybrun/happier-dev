/** React Native also defines HTMLElement for its host views. */
export function asWebHTMLElement(value: unknown): HTMLElement | null {
  return typeof document !== 'undefined' && typeof HTMLElement !== 'undefined' && value instanceof HTMLElement
    ? value
    : null;
}

type WebFocusableElement = HTMLElement | SVGElement;
type CheckVisibilityElement = Element & {
  checkVisibility?: (options?: { checkVisibilityCSS?: boolean }) => boolean;
};

const WEB_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]',
].map(selector => `${selector}:not([tabindex="-1"])`).join(',');

function hasHiddenOrInertAttribute(element: Element): boolean {
  return element.hasAttribute('hidden')
    || element.hasAttribute('inert')
    || element.getAttribute('aria-hidden') === 'true';
}

function hasHiddenOrInertAncestor(
  start: Element | null,
  stopAt: Element | null,
  knownClear?: Set<Element>,
  knownBlocked?: Set<Element>,
): boolean {
  let node: Element | null = start;
  while (node !== null && node !== stopAt) {
    if (knownClear !== undefined && knownClear.has(node)) break;
    if (knownBlocked !== undefined && knownBlocked.has(node)) return true;
    if (hasHiddenOrInertAttribute(node)) {
      knownBlocked?.add(node);
      return true;
    }
    node = node.parentElement;
  }
  if (knownClear !== undefined) {
    let mark: Element | null = start;
    while (mark !== null && mark !== node && mark !== stopAt) {
      knownClear.add(mark);
      mark = mark.parentElement;
    }
  }
  return false;
}

function isCssVisibleFocusTarget(target: WebFocusableElement): boolean {
  const inlineStyle = (target as { style?: CSSStyleDeclaration }).style;
  if (inlineStyle !== undefined && (inlineStyle.display === 'none' || inlineStyle.visibility === 'hidden')) {
    return false;
  }
  const checkVisibility = (target as CheckVisibilityElement).checkVisibility;
  if (typeof checkVisibility === 'function') {
    return checkVisibility.call(target, { checkVisibilityCSS: true });
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(target);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

function isContainerBlocked(container: HTMLElement): boolean {
  if (container.isConnected === false) return true;
  if (container.style?.display === 'none') return true;
  return hasHiddenOrInertAncestor(container, null);
}

function isEligibleCandidateWithinContainer(
  target: WebFocusableElement,
  container: HTMLElement,
  knownClear?: Set<Element>,
  knownBlocked?: Set<Element>,
): boolean {
  if (typeof target.focus !== 'function' || target.isConnected === false) return false;
  if (target.getAttribute('aria-disabled') === 'true' || target.hasAttribute('disabled')) return false;
  if (hasHiddenOrInertAttribute(target)) return false;
  if (hasHiddenOrInertAncestor(target.parentElement, container, knownClear, knownBlocked)) return false;
  return isCssVisibleFocusTarget(target);
}

/** Shared web focus eligibility for panels, containment and focus return. */
export function listWebFocusableElements(container: HTMLElement): WebFocusableElement[] {
  if (isContainerBlocked(container)) return [];
  const candidates = container.querySelectorAll<WebFocusableElement>(WEB_FOCUSABLE_SELECTOR);
  const count = candidates.length;
  if (count === 0) return [];
  const knownClear = count > 1 ? new Set<Element>() : undefined;
  const knownBlocked = count > 1 ? new Set<Element>() : undefined;
  const result: WebFocusableElement[] = [];
  for (let i = 0; i < count; i += 1) {
    const target = candidates[i]!;
    if (isEligibleCandidateWithinContainer(target, container, knownClear, knownBlocked)) {
      result.push(target);
    }
  }
  return result;
}

export function findFirstWebFocusableElement(container: HTMLElement): WebFocusableElement | null {
  if (isContainerBlocked(container)) return null;
  const candidates = container.querySelectorAll<WebFocusableElement>(WEB_FOCUSABLE_SELECTOR);
  const count = candidates.length;
  if (count === 0) return null;
  const knownClear = count > 1 ? new Set<Element>() : undefined;
  const knownBlocked = count > 1 ? new Set<Element>() : undefined;
  for (let i = 0; i < count; i += 1) {
    const target = candidates[i]!;
    if (isEligibleCandidateWithinContainer(target, container, knownClear, knownBlocked)) {
      return target;
    }
  }
  return null;
}

/** Panels only need the first reachable target to establish their Tab stop. */
export function hasWebFocusableElement(container: HTMLElement): boolean {
  return findFirstWebFocusableElement(container) !== null;
}

export function isEligibleFocusTarget(target: unknown): target is WebFocusableElement {
  const isHtmlElement = typeof HTMLElement !== 'undefined' && target instanceof HTMLElement;
  const isSvgElement = typeof SVGElement !== 'undefined' && target instanceof SVGElement;
  if (!isHtmlElement && !isSvgElement) return false;
  if (typeof target.focus !== 'function' || target.isConnected === false) return false;
  if (target.getAttribute('aria-disabled') === 'true' || target.hasAttribute('disabled')) return false;
  if (hasHiddenOrInertAncestor(target, null)) return false;
  return isCssVisibleFocusTarget(target);
}
