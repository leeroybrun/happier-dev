import { Platform } from 'react-native';

import { findVerticalScroller } from '@/components/ui/code/view/readCodeViewReadingLine';
import type { usePopoverScrollSourceRef } from './PopoverScrollSource';

type RevealHost = {
  scrollIntoView?: (
    options: Readonly<{ block: 'center' | 'start' | 'nearest'; behavior: 'instant' }>,
  ) => void;
  measureLayout?: (
    relativeTo: unknown,
    onSuccess: (x: number, y: number) => void,
    onFail: () => void,
  ) => void;
};

/**
 * Centres a host that fits its scroller; a taller one (a whole section on a phone) lands at the top of its scroller, so its
 * heading sits just under what is above it instead of above the screen.
 */
function revealWebBlock(host: unknown): 'center' | 'start' {
  if (typeof HTMLElement === 'undefined' || !(host instanceof HTMLElement))
    return 'center';
  const scroller = findVerticalScroller(host);
  return scroller && host.getBoundingClientRect().height > scroller.clientHeight
    ? 'start'
    : 'center';
}

/**
 * Brings a mounted host into view inside the scroller that holds it: the web scrolls the nearest scrolling ancestor; native
 * scrolls the published scroll source (a page's list, a modal card's body) to just above the host.
 */
export function revealInScrollSource(
  host: unknown,
  scrollSource: ReturnType<typeof usePopoverScrollSourceRef>,
  options: Readonly<{ reducedMotion: boolean; /** Web: move no further than it takes to show the host. */ nearest?: boolean }>,
): void {
  const node = host as RevealHost | null;
  if (!node) return;
  if (Platform.OS === 'web') {
    // Land at once: a long smooth scroll can outlast whatever the reveal is for.
    node.scrollIntoView?.({ block: options.nearest ? 'nearest' : revealWebBlock(host), behavior: 'instant' });
    return;
  }
  const scroll = scrollSource?.current as
    | {
        scrollTo?: (
          options: Readonly<{ y: number; animated: boolean }>,
        ) => void;
        getInnerViewNode?: () => unknown;
        getInnerViewRef?: () => unknown;
      }
    | null
    | undefined;
  node.measureLayout?.(
    // The inner node is a numeric handle, which native measuring refuses; the ref is the content view itself.
    scroll?.getInnerViewRef?.() ?? scroll?.getInnerViewNode?.() ?? scroll,
    (_x, y) => {
      scroll?.scrollTo?.({
        y: Math.max(0, y - 120),
        animated: !options.reducedMotion,
      });
    },
    () => {},
  );
}
