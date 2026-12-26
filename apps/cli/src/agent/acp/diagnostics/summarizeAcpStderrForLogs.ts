import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';

const MAX_DEBUG_CHARS = 500;
const MARKER_WINDOW_CHARS = 64;

const OPEN_SENSITIVE_MARKERS: ReadonlyArray<string> = [
  '<permissions instructions',
  '<app-context',
  '<INSTRUCTIONS>',
];

const CLOSE_SENSITIVE_MARKERS: ReadonlyArray<string> = [
  '</permissions instructions>',
  '</app-context>',
  '</INSTRUCTIONS>',
];

const ALL_SENSITIVE_MARKERS: ReadonlyArray<string> = [
  ...OPEN_SENSITIVE_MARKERS,
  ...CLOSE_SENSITIVE_MARKERS,
];

type AcpStderrLogSummarizerState = {
  insideHarnessContext: boolean;
  trailingText: string;
};

const DEFAULT_SUMMARIZER_STATE: AcpStderrLogSummarizerState = {
  insideHarnessContext: false,
  trailingText: '',
};

function trimTrailingMarkerWindow(text: string): string {
  if (text.length <= MARKER_WINDOW_CHARS) return text;
  return text.slice(-MARKER_WINDOW_CHARS);
}

function hasTrailingSensitiveMarkerPrefix(text: string): boolean {
  const window = trimTrailingMarkerWindow(text);
  const openingAngleIndex = window.lastIndexOf('<');
  if (openingAngleIndex === -1) return false;
  const suffix = window.slice(openingAngleIndex);
  return ALL_SENSITIVE_MARKERS.some((marker) => marker.startsWith(suffix));
}

function normalizeForSingleLineLog(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type AcpStderrLogSummary = Readonly<{
  summary: string | null;
  lastErrorLine?: string;
}>;

function summarizeWithState(raw: string, state: AcpStderrLogSummarizerState): AcpStderrLogSummary & {
  nextState: AcpStderrLogSummarizerState;
} {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { summary: null, nextState: state };
  }

  const searchText = `${state.trailingText}${trimmed}`;
  const openedHarnessContext = OPEN_SENSITIVE_MARKERS.some((marker) => searchText.includes(marker));
  const insideHarnessContext = state.insideHarnessContext || openedHarnessContext;
  const closedHarnessContext = insideHarnessContext
    && CLOSE_SENSITIVE_MARKERS.some((marker) => searchText.includes(marker));

  if (insideHarnessContext) {
    return {
      summary: '[redacted harness context]',
      nextState: {
        insideHarnessContext: !closedHarnessContext,
        trailingText: trimTrailingMarkerWindow(searchText),
      },
    };
  }

  if (hasTrailingSensitiveMarkerPrefix(trimTrailingMarkerWindow(searchText))) {
    return {
      summary: null,
      nextState: {
        insideHarnessContext: false,
        trailingText: trimTrailingMarkerWindow(searchText),
      },
    };
  }

  const redacted = redactBugReportSensitiveText(trimmed);
  const normalized = normalizeForSingleLineLog(redacted);
  if (!normalized) {
    return {
      summary: null,
      nextState: {
        insideHarnessContext: false,
        trailingText: trimTrailingMarkerWindow(searchText),
      },
    };
  }

  let lastErrorLine: string | undefined;
  for (const [line] of redacted.matchAll(/^[ \t]*[\w.]*(?:Error|Exception):[^\r\n]*/gimu)) {
    lastErrorLine = normalizeForSingleLineLog(line);
  }
  return {
    ...(lastErrorLine ? { lastErrorLine } : {}),
    summary: normalized.length <= MAX_DEBUG_CHARS ? normalized : `${normalized.slice(0, MAX_DEBUG_CHARS)}…`,
    nextState: {
      insideHarnessContext: false,
      trailingText: trimTrailingMarkerWindow(searchText),
    },
  };
}

export function createAcpStderrLogSummarizer(): (raw: string) => AcpStderrLogSummary {
  let state = DEFAULT_SUMMARIZER_STATE;
  return (raw) => {
    const { nextState, ...diagnostic } = summarizeWithState(raw, state);
    state = nextState;
    return diagnostic;
  };
}

export function summarizeAcpStderrForLogs(raw: string): string | null {
  return summarizeWithState(raw, DEFAULT_SUMMARIZER_STATE).summary;
}
