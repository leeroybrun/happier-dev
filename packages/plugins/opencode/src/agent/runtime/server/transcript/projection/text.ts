import { classifyOpenCodePartForProjection } from './part.js';
import type { OpenCodeTranscriptProjectionContext } from './types.js';

export const OPEN_CODE_TRANSCRIPT_PART_BREAK = '\n\n';

export function readOpenCodeTranscriptPartBreak(previous: string, next: string): string {
  const trailingNewline = previous.endsWith('\n');
  const leadingNewline = /^\r?\n/.test(next);
  if ((trailingNewline && /\n[\t ]*\r?\n$/.test(previous))
    || (leadingNewline && /^\r?\n[\t ]*\r?\n/.test(next))) return '';
  return OPEN_CODE_TRANSCRIPT_PART_BREAK.slice(Number(trailingNewline) + Number(leadingNewline));
}

export function extractOpenCodeProjectedText(
  parts: unknown[],
  opts: Readonly<{ context: Extract<OpenCodeTranscriptProjectionContext, 'history_import' | 'direct_transcript'> }>,
): string {
  if (!Array.isArray(parts)) return '';

  const chunks: string[] = [];
  for (const part of parts) {
    const projection = classifyOpenCodePartForProjection(part, opts);
    if (projection.kind !== 'transcript_text' || !projection.text) continue;
    chunks.push(projection.text);
  }
  return chunks.join(OPEN_CODE_TRANSCRIPT_PART_BREAK).trim();
}
