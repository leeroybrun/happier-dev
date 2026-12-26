import { asWebHTMLElement } from '@happier-dev/plugin-ui/presentation/webFocusableElements';
import { readDiffLineFromDomNode } from '../diff/diffTextSelection';

/** Where a reader is in the code view: the line the caret should land on and the row at the top of the view. */
export type CodeViewReadingLine = Readonly<{
  /** The selected line when the selection starts in this view, else the top row's line. */
  line: number;
  /** The first visible row and how far its top sits below the viewport's top edge (negative when cut off). */
  top: Readonly<{ line: number; offset: number }>;
}>;

/** Binary-searches vertically ordered DOM rows for the first row intersecting the viewport. */
export function findFirstVisibleDomRow(
  rows: readonly HTMLElement[],
  viewportTop: number,
  viewportBottom?: number,
): Readonly<{ row: HTMLElement; rect: DOMRect }> | null {
  const count = rows.length;
  if (count === 0) return null;
  const firstRect = rows[0]!.getBoundingClientRect();
  if (firstRect.bottom > viewportTop) {
    if (viewportBottom === undefined || firstRect.top < viewportBottom) {
      return { row: rows[0]!, rect: firstRect };
    }
    return null;
  }
  if (count === 1) return null;
  const lastRect = rows[count - 1]!.getBoundingClientRect();
  if (lastRect.bottom <= viewportTop && lastRect.bottom >= firstRect.bottom) {
    return null;
  }
  let lo = 1;
  let hi = count - 1;
  let foundIndex = -1;
  let foundRect: DOMRect | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const rect = rows[mid]!.getBoundingClientRect();
    if (rect.bottom > viewportTop) {
      foundIndex = mid;
      foundRect = rect;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (foundIndex < 0 || !foundRect) return null;
  if (viewportBottom !== undefined && foundRect.top >= viewportBottom) return null;
  return { row: rows[foundIndex]!, rect: foundRect };
}

/** The nearest ancestor that scrolls vertically (the code view's own scroller or the page's). */
export function findVerticalScroller(element: HTMLElement): HTMLElement | null {
  let scroller: HTMLElement | null = element;
  while (scroller) {
    const overflow = getComputedStyle(scroller).overflowY;
    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      scroller.scrollHeight > scroller.clientHeight
    )
      return scroller;
    const root = scroller.getRootNode();
    scroller = scroller.parentElement ?? (root instanceof ShadowRoot && root.host instanceof HTMLElement ? root.host : null);
  }
  return null;
}

/**
 * Reads the code view's reading position from its rendered rows (`data-code-line-*`, CodeLinesViewCore) so
 * Edit opens on the same top line, with the caret on the selection (P4-R10). Web only; elsewhere `null`.
 */
export function readCodeViewReadingLine(
  host: unknown,
): CodeViewReadingLine | null {
  const root = asWebHTMLElement(host);
  if (!root) return null;
  const rows = Array.from(
    root.querySelectorAll<HTMLElement>('[data-code-line-new]'),
  );
  if (rows.length === 0) return null;
  const scroller = findVerticalScroller(rows[0]!);
  const viewport = (scroller ?? root).getBoundingClientRect();
  const hit = findFirstVisibleDomRow(rows, viewport.top);
  const first = hit?.row ?? rows[0]!;
  const firstRect = hit?.rect ?? first.getBoundingClientRect();
  const topLine = readDiffLineFromDomNode(first)?.newLine;
  if (!topLine) return null;
  const top = {
    line: topLine,
    offset: firstRect.top - viewport.top,
  };
  const selection =
    typeof window !== 'undefined' ? window.getSelection?.() : null;
  const anchor =
    selection &&
    !selection.isCollapsed &&
    selection.anchorNode &&
    root.contains(selection.anchorNode)
      ? (readDiffLineFromDomNode(
          selection.anchorNode as unknown as Parameters<
            typeof readDiffLineFromDomNode
          >[0],
        )?.newLine ?? null)
      : null;
  return { line: anchor ?? topLine, top };
}
