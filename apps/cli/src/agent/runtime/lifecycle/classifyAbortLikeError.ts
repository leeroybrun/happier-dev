export function isAbortLikeError(error: unknown): boolean {
  return error !== null && typeof error === 'object' && !Array.isArray(error)
    && (error as { name?: unknown }).name === 'AbortError';
}
