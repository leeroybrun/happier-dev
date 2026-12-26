import type { BrowserWaitCondition } from './v1.js';

function readWaitMatch(
  element: Element | null,
  condition: BrowserWaitCondition | undefined,
): { present: true } | { text: string; revision: number } | null {
  if (!element) return null;
  if (!condition) return { present: true };
  const text = 'innerText' in element && typeof element.innerText === 'string'
    ? element.innerText
    : element.textContent ?? '';
  // FNV-1a over the page's text code units. The Action result redacts text at egress.
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  }
  const revision = hash >>> 0;
  return revision === condition.since ? null : { text, revision };
}

/** Evaluated by both Browser Automation hosts, in the selected document. */
export function synthesizeBrowserWaitMatcher(): string {
  // The source loader can emit out-of-scope name helpers for nested declarations.
  return `(${readWaitMatch.toString()})`;
}
