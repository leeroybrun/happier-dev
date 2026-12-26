import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { isHappierTextEntryTarget } from '../presentation/interaction/textEntryTarget.js';

export const FILTER_MENU_KEY = 'F';
export const SEARCH_FOCUS_KEY = '/';
type CollectionKey = typeof FILTER_MENU_KEY | typeof SEARCH_FOCUS_KEY;
type Entry = { key: CollectionKey; node: () => unknown; run: () => boolean };
const entries = new Set<Entry>();

function sharedDepth(a: Node, b: Node): number {
  const chain = new Set<Node>();
  for (let at: Node | null = a; at !== null; at = at.parentNode) chain.add(at);
  let depth = 0;
  let shared: Node | null = b;
  while (shared !== null && !chain.has(shared)) shared = shared.parentNode;
  for (let at = shared; at !== null; at = at.parentNode) depth += 1;
  return depth;
}

/** The page regions a focused element belongs to: ARIA landmark roles and their native elements, plus dialogs. */
const FOCUS_REGION = '[role="region"],[role="main"],[role="navigation"],[role="complementary"],[role="dialog"],main,nav,aside,dialog';

function focusRegion(from: Node): Element | null {
  const element = from instanceof Element ? from : from.parentElement;
  return element?.closest(FOCUS_REGION) ?? null;
}

function isPresented(node: HTMLElement): boolean {
  if (!node.isConnected || node.closest('[aria-hidden="true"]') !== null) return false;
  for (let at: HTMLElement | null = node; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).display === 'none') return false;
  }
  return true;
}

/** Prefer the closest visible list in the focused region, breaking ties by latest mount. */
function onCollectionKey(event: KeyboardEvent): void {
  const key = event.key.toUpperCase();
  if ((key !== FILTER_MENU_KEY && key !== SEARCH_FOCUS_KEY) || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.defaultPrevented) return;
  const target = event.composedPath()[0];
  if (isHappierTextEntryTarget(target)) return;
  const from = target instanceof Node ? target : document.body;
  const region = focusRegion(from);
  let best: Readonly<{ entry: Entry; depth: number }> | null = null;
  for (const entry of entries) {
    if (entry.key !== key) continue;
    const node = entry.node();
    if (!(node instanceof HTMLElement) || !isPresented(node)) continue;
    if (region !== null && !region.contains(node)) continue;
    const depth = sharedDepth(node, from);
    if (best === null || depth >= best.depth) best = { entry, depth };
  }
  if (best?.entry.run()) event.preventDefault();
}

export function useCollectionShortcut(key: CollectionKey, enabled: boolean, node: () => unknown, run: () => boolean): void {
  const latest = useRef({ node, run });
  latest.current = { node, run };
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const entry: Entry = { key, node: () => latest.current.node(), run: () => latest.current.run() };
    entries.add(entry);
    if (entries.size === 1) document.addEventListener('keydown', onCollectionKey);
    return () => {
      entries.delete(entry);
      if (entries.size === 0) document.removeEventListener('keydown', onCollectionKey);
    };
  }, [enabled, key]);
}
