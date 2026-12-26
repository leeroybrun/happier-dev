import { useCallback, useEffect, useRef, useState } from 'react';
import { projectPluginActionRejectionV1, usePluginTranslation, type PluginActionExecution } from '@happier-dev/plugin-ui';
import type { SeoWords } from './words.js';

/** What a screen hands to `ActionFailure`: the App says the code in the person's language. */
export type SeoFailure = Extract<PluginActionExecution, { status: 'error' | 'outcomeUnknown' }>;

export type Read<T> =
  | Readonly<{ kind: 'loading' }>
  | Readonly<{ kind: 'ready'; value: T }>
  | Readonly<{ kind: 'failed'; code: string; failure: SeoFailure }>;

export const errorCode = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof error.code === 'string'
    ? error.code
    : 'seo_read_failed';
export function seoFailure(error: unknown, text: SeoWords['text']): SeoFailure {
  const settled = projectPluginActionRejectionV1(error, text);
  return settled.status === 'error' || settled.status === 'outcomeUnknown' ? settled
    : seoSentence(errorCode(error), text('plugins.seo.ui.theReadFailed', 'The read failed.'));
}

/** A refusal this page words itself. */
export const seoSentence = (code: string, message: string): SeoFailure =>
  ({ status: 'error', code, message, authoredMessage: message, retryable: false });

/** One read per dependency change, abandoned when the inputs change or the page leaves. */
export function useSeoRead<T>(
  read: ((signal: AbortSignal) => Promise<T>) | null,
  deps: readonly unknown[],
  resetOnRead = false,
): [Read<T>, () => void, (value: T) => void] {
  const text = usePluginTranslation();
  const [state, setState] = useState<Read<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!read) return;
    if (resetOnRead) setState({ kind: 'loading' });
    const controller = new AbortController();
    read(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ kind: 'ready', value });
      },
      (error) => {
        if (!controller.signal.aborted)
          setState({ kind: 'failed', code: errorCode(error), failure: seoFailure(error, text) });
      },
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names the read's inputs.
  }, [...deps, attempt, read === null, resetOnRead]);
  return [state, useCallback(() => setAttempt((value) => value + 1), []),
    useCallback((value: T) => setState({ kind: 'ready', value }), [])];
}

/** A continuation belongs to the first page that supplied it. Keep prior rows visible during retries. */
export function useSeoPagedRead<T extends { nextCursor: C | null }, C>(
  read: ((cursor: C | null, signal: AbortSignal) => Promise<T>) | null,
  merge: (previous: T, next: T) => T,
  deps: readonly unknown[],
) {
  const text = usePluginTranslation();
  const [first, retry] = useSeoRead(read && (signal => read(null, signal)), deps, true);
  const [continuation, setContinuation] = useState<{
    first: T; page: T; busy?: boolean; failure?: SeoFailure;
  }>();
  const inFlight = useRef<AbortController | null>(null);
  const firstPage = first.kind === 'ready' ? first.value : undefined;
  useEffect(() => {
    return () => {
      inFlight.current?.abort();
      inFlight.current = null;
    };
  }, [firstPage, read === null]);
  const current = continuation && continuation.first === firstPage ? continuation : undefined;
  const page = current?.page ?? firstPage;
  async function loadMore() {
    if (!read || !firstPage || !page || page.nextCursor === null || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setContinuation({ first: firstPage, page, busy: true });
    try {
      const next = await read(page.nextCursor, controller.signal);
      if (!controller.signal.aborted) setContinuation({ first: firstPage, page: merge(page, next) });
    } catch (error) {
      if (!controller.signal.aborted) setContinuation({
        first: firstPage, page, failure: seoFailure(error, text),
      });
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
    }
  }
  const result = page && read ? { kind: 'ready' as const, value: page } : first;
  return {
    result, retry, loadMore,
    hasMore: read !== null && page !== undefined && page.nextCursor !== null,
    busy: current?.busy ?? false,
    failure: current?.failure,
  };
}
