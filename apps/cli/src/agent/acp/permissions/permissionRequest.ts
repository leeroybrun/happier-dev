import type { RequestPermissionRequest } from '@agentclientprotocol/sdk/unstable';

import { canonicalizeToolNameV2 } from '@/agent/tools/normalization';
import { normalizeEditInput } from '@/agent/tools/normalization/families/edit';
import { normalizeBashInput } from '@/agent/tools/normalization/families/execute';
import { normalizeReadInput } from '@/agent/tools/normalization/families/read';
import { normalizeWriteInput } from '@/agent/tools/normalization/families/write';

export type PermissionToolCallLike = {
  kind?: unknown;
  toolName?: unknown;
  title?: unknown;
  rawInput?: unknown;
  input?: unknown;
  arguments?: unknown;
  content?: unknown;
  locations?: unknown;
};

export type PermissionRequestLike = {
  toolCall?: PermissionToolCallLike | null;
  kind?: unknown;
  rawInput?: unknown;
  input?: unknown;
  arguments?: unknown;
  content?: unknown;
  options?: unknown;
};

const ALLOWED_TITLE_TOOL_INFERENCES = new Set(
  [
    'read',
    'write',
    'edit',
    'delete',
    'search',
    'execute',
    'bash',
    'glob',
    'grep',
    'fetch',
    'task',
    'websearch',
    'webfetch',
    'change_title',
  ].map(normalizeInferenceKey)
);

const TOOL_INFERENCE_RISK: Record<string, number> = {
  // Read-ish
  read: 1,
  search: 1,
  glob: 1,
  grep: 1,
  fetch: 1,
  websearch: 1,
  webfetch: 1,
  change_title: 1,

  // Mutations
  edit: 2,
  write: 2,
  delete: 3,

  // Execution
  execute: 4,
  bash: 4,

  // Task can encompass arbitrary actions depending on provider.
  task: 5,
};

function inferenceRisk(toolLower: string): number | null {
  const v = TOOL_INFERENCE_RISK[toolLower];
  return typeof v === 'number' ? v : null;
}

function normalizeInferenceKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function inferenceSpecificity(toolLower: string): number {
  if (!toolLower || toolLower === 'unknown' || toolLower === 'unknowntool' || toolLower === 'other') return 0;
  if (toolLower === 'webfetch' || toolLower === 'websearch') return 2;
  return 1;
}

function inferToolTokenFromLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^([A-Za-z][A-Za-z0-9_-]*)\b/);
  const inferred = match?.[1] ?? null;
  if (!inferred) return null;
  return ALLOWED_TITLE_TOOL_INFERENCES.has(normalizeInferenceKey(inferred)) ? inferred : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isMetadataOnlyRecord(value: Record<string, unknown>): boolean {
  const keys = Object.keys(value);
  if (keys.length === 0) return true;

  return keys.every((key) => key === 'title' || key === 'description' || key === '_acp' || key === 'locations');
}

function readAcpTextContent(item: unknown): string | null {
  const record = asRecord(item);
  const content = asRecord(record?.content);
  return record?.type === 'content' && content?.type === 'text' && typeof content.text === 'string'
    ? content.text
    : null;
}

function extractExecuteDisplay(content: unknown): { command: string; cwd?: string } | null {
  // Kimi Code 2.9.0 sends an exact command block, an optional cwd block and an action summary.
  if (!Array.isArray(content) || (content.length !== 2 && content.length !== 3)) return null;
  const command = readAcpTextContent(content[0]);
  const summary = readAcpTextContent(content.at(-1));
  if (!command?.trim() || !summary?.startsWith('Requesting approval to ')) return null;
  if (content.length === 2) return { command };

  const directoryLabel = 'Working directory\n';
  const directoryBlock = readAcpTextContent(content[1]);
  if (!directoryBlock?.startsWith(directoryLabel)) return null;
  const cwd = directoryBlock.slice(directoryLabel.length);
  return cwd.trim() ? { command, cwd } : { command };
}

function normalizePermissionInputCandidate(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every((item) => typeof item === 'string') ? { command: value } : null;
  }
  if (typeof value === 'string') {
    const command = value.trim();
    return command ? { command } : null;
  }
  const record = asRecord(value);
  return record && !isMetadataOnlyRecord(record) ? record : null;
}

const SHELL_LIKE_PERMISSION_TOOL_NAMES = new Set(['bash', 'execute', 'shell']);

function isExecuteLikeToolCall(toolCall: PermissionToolCallLike | null | undefined, toolNameHint: string): boolean {
  const kind = typeof toolCall?.kind === 'string' ? toolCall.kind.trim().toLowerCase() : '';
  if (kind === 'execute') return true;
  const toolName = typeof toolCall?.toolName === 'string' ? toolCall.toolName.trim().toLowerCase() : '';
  return SHELL_LIKE_PERMISSION_TOOL_NAMES.has(toolName || (kind ? '' : toolNameHint.toLowerCase()));
}

/**
 * What this call will run: the request's own input, else the input the same call showed earlier. A title or a sentence
 * is never an input: it is the Agent's account of the call, not the call.
 */
function extractPermissionInput(
  params: PermissionRequestLike,
  fallbackInput: unknown,
): Record<string, unknown> {
  const toolCall = params.toolCall ?? undefined;
  const inputs = [
    toolCall?.rawInput,
    toolCall?.input,
    toolCall?.arguments,
    params.rawInput,
    params.input,
    params.arguments,
    fallbackInput,
  ].flatMap<Record<string, unknown>>((candidate) => normalizePermissionInputCandidate(candidate) ?? []);
  return inputs[0] ?? {};
}

/** The transcript's canonical input normalizers for the families whose permission cards read canonical keys. */
const CANONICAL_PERMISSION_INPUT_FAMILIES: Readonly<Record<string, (input: unknown) => Record<string, unknown>>> = {
  Read: normalizeReadInput,
  Edit: normalizeEditInput,
  Write: normalizeWriteInput,
};

function resolveCanonicalPermissionInputNormalizer(
  input: Readonly<Record<string, unknown>>,
  params: PermissionRequestLike,
  toolNameHint: string,
  execute: boolean,
): ((input: unknown) => Record<string, unknown>) | null {
  if (execute) return normalizeBashInput;
  const toolName = [params.toolCall?.kind, params.toolCall?.toolName, toolNameHint]
    .find((candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0);
  if (!toolName) return null;
  return CANONICAL_PERMISSION_INPUT_FAMILIES[canonicalizeToolNameV2({ protocol: 'acp', toolName, toolInput: input })] ?? null;
}

function extractFileDisplay(toolCall: PermissionToolCallLike | null | undefined): Record<string, unknown> {
  const content = toolCall?.content;
  const diff = Array.isArray(content) ? content.find((item: unknown) => asRecord(item)?.type === 'diff') : undefined;
  return { locations: toolCall?.locations, ...(diff ? { items: [diff] } : {}) };
}

/** Publish canonical command and file fields for approval cards while preserving provider-supplied input. */
export function extractPermissionInputWithFallback(
  params: PermissionRequestLike,
  fallbackInput?: unknown,
  /** The tool the same call named earlier; a question may repeat only its id. */
  knownToolName?: string,
): Record<string, unknown> {
  const { kind, toolName } = params.toolCall ?? {};
  const toolNameHint = (!kind && !toolName && knownToolName) || extractPermissionToolNameHint(params);
  const execute = isExecuteLikeToolCall(params.toolCall, toolNameHint);
  const executeDisplay = execute ? extractExecuteDisplay(params.toolCall?.content) : null;
  const input = extractPermissionInput(params, fallbackInput);
  const normalize = resolveCanonicalPermissionInputNormalizer(input, params, toolNameHint, execute);
  if (!normalize) return { ...input };

  const commandIsKnown = execute && normalizeBashInput(input).command !== undefined;
  const display = !execute ? extractFileDisplay(params.toolCall)
    : commandIsKnown ? { cwd: executeDisplay?.cwd } : { ...executeDisplay };
  const canonical = normalize({ ...display, ...input });
  const added = Object.entries(canonical).filter(([key, value]) => !(key in input) && typeof value === 'string');
  return { ...input, ...Object.fromEntries(added) };
}

/**
 * The Agent's own words about a call whose input nobody named, in the transcript's `_acp` form. They are shown as words,
 * and no rule reads them as the command.
 */
export function describeUnstatedPermissionInput(
  params: PermissionRequestLike,
  toolName: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const { title, kind, content } = params.toolCall ?? {};
  const unstated = isMetadataOnlyRecord(input)
    || (SHELL_LIKE_PERMISSION_TOOL_NAMES.has(toolName.trim().toLowerCase()) && normalizeBashInput(input).command === undefined);
  if (!unstated) return input;
  const described = {
    ...(typeof title === 'string' && title.trim() ? { title: title.trim() } : {}),
    ...(typeof kind === 'string' ? { kind } : {}),
    ...(Array.isArray(content) && content.length > 0 ? { content } : {}),
  };
  return Object.keys(described).length === 0 ? input : { ...input, _acp: { ...asRecord(input._acp), ...described } };
}

export function projectStandardPlanReview(toolCall: RequestPermissionRequest['toolCall']): { plan: string } | null {
  if (toolCall?.kind !== 'switch_mode') return null;
  const rawPlan = asRecord(toolCall.rawInput)?.plan;
  if (typeof rawPlan === 'string' && rawPlan.trim()) return { plan: rawPlan };

  if (!Array.isArray(toolCall.content)) return null;
  const plan = toolCall.content.flatMap(block => {
    const item = asRecord(block);
    const content = item?.type === 'content' ? asRecord(item.content) : null;
    return content?.type === 'text' && typeof content.text === 'string' && content.text.trim() ? [content.text] : [];
  }).join('\n\n');
  return plan ? { plan } : null;
}

export function extractPermissionToolNameHint(params: PermissionRequestLike): string {
  const toolCall = params.toolCall ?? undefined;
  const kind = typeof toolCall?.kind === 'string' ? toolCall.kind.trim() : '';
  const toolName = typeof toolCall?.toolName === 'string' ? toolCall.toolName.trim() : '';
  const title = typeof toolCall?.title === 'string' ? toolCall.title.trim() : '';
  const paramsKind = typeof params.kind === 'string' ? params.kind.trim() : '';
  const metadataCandidates = [
    title,
    typeof asRecord(toolCall?.rawInput)?.title === 'string' ? String(asRecord(toolCall?.rawInput)?.title).trim() : '',
    typeof asRecord(toolCall?.input)?.title === 'string' ? String(asRecord(toolCall?.input)?.title).trim() : '',
    typeof asRecord(toolCall?.arguments)?.title === 'string' ? String(asRecord(toolCall?.arguments)?.title).trim() : '',
    typeof asRecord(toolCall?.content)?.title === 'string' ? String(asRecord(toolCall?.content)?.title).trim() : '',
    typeof asRecord(asRecord(toolCall?.rawInput)?._acp)?.title === 'string'
      ? String(asRecord(asRecord(toolCall?.rawInput)?._acp)?.title).trim()
      : '',
    typeof asRecord(asRecord(toolCall?.input)?._acp)?.title === 'string'
      ? String(asRecord(asRecord(toolCall?.input)?._acp)?.title).trim()
      : '',
    typeof asRecord(asRecord(toolCall?.arguments)?._acp)?.title === 'string'
      ? String(asRecord(asRecord(toolCall?.arguments)?._acp)?.title).trim()
      : '',
    typeof asRecord(params.rawInput)?.title === 'string' ? String(asRecord(params.rawInput)?.title).trim() : '',
    typeof asRecord(asRecord(params.rawInput)?._acp)?.title === 'string'
      ? String(asRecord(asRecord(params.rawInput)?._acp)?.title).trim()
      : '',
  ].filter((value) => value.length > 0);

  const inferredFromMetadata = (() => {
    for (const candidate of metadataCandidates) {
      const inferred = inferToolTokenFromLabel(candidate);
      if (!inferred) continue;
      return inferred;
    }
    return null;
  })();

  // ACP agents may send `kind: other` for permission prompts while also providing a more specific `toolName`.
  // Prefer the more specific name when kind is generic.
  const genericKind = kind.toLowerCase();
  if (kind && genericKind !== 'other' && genericKind !== 'unknown') {
    if (inferredFromMetadata && shouldReplaceCachedPermissionToolName(kind, inferredFromMetadata)) {
      return inferredFromMetadata;
    }
    return kind;
  }

  if (genericKind === 'other' || genericKind === 'unknown') {
    for (const candidate of metadataCandidates) {
      const inferred = inferToolTokenFromLabel(candidate);
      const inferredLower = normalizeInferenceKey(inferred ?? '');
      const toolLower = toolName.toLowerCase();
      const inferredRisk = inferenceRisk(inferredLower);
      const toolRisk = toolLower ? inferenceRisk(toolLower) : null;

      // Only override a real toolName when it cannot make permissions less strict.
      // If toolName is unknown/generic, allow inference from the title (used for many ACP permission prompts).
      const toolNameIsGeneric =
        toolLower === '' ||
        toolLower === 'unknown' ||
        toolLower === 'unknown tool' ||
        toolLower === 'other';
      const canOverride =
        toolNameIsGeneric ||
        (inferredRisk !== null && toolRisk !== null && inferredRisk >= toolRisk);

      if (inferred && inferredLower !== normalizeInferenceKey(toolLower) && canOverride) {
        return inferred;
      }
    }
  }

  if (toolName) return toolName;
  if (paramsKind) return paramsKind;
  if (!kind && inferredFromMetadata === title) return inferredFromMetadata;
  return 'Unknown tool';
}

export function shouldReplaceCachedPermissionToolName(currentToolName: string, nextToolName: string): boolean {
  const currentTrimmed = currentToolName.trim();
  const nextTrimmed = nextToolName.trim();
  if (!nextTrimmed) return false;
  if (!currentTrimmed) return true;

  const currentKey = normalizeInferenceKey(currentTrimmed);
  const nextKey = normalizeInferenceKey(nextTrimmed);
  if (currentKey === nextKey) return false;

  const currentRisk = inferenceRisk(currentKey);
  const nextRisk = inferenceRisk(nextKey);
  if (currentRisk !== null && nextRisk !== null && nextRisk < currentRisk) return false;

  // Always promote to a higher-risk classification, even if it isn't "more specific" by name.
  if (
    (currentRisk === null && nextRisk !== null)
    || (currentRisk !== null && nextRisk !== null && nextRisk > currentRisk)
  ) {
    return true;
  }

  return inferenceSpecificity(nextKey) > inferenceSpecificity(currentKey);
}

export function resolvePermissionToolName(opts: {
  toolNameHint: string;
  mappedToolName?: string;
}): string {
  const mapped = opts.mappedToolName;
  if (typeof mapped === 'string' && mapped.trim().length > 0) {
    if (shouldReplaceCachedPermissionToolName(mapped, opts.toolNameHint)) {
      return opts.toolNameHint;
    }
    return mapped.trim();
  }
  return opts.toolNameHint;
}

export function refinePermissionToolNameWithInput(toolNameHint: string, input: unknown): string {
  if (!toolNameHint.trim()) return toolNameHint;
  const inputDerivedHint = extractPermissionToolNameHint({
    toolCall: {
      kind: toolNameHint,
      rawInput: input,
    },
  });

  if (shouldReplaceCachedPermissionToolName(toolNameHint, inputDerivedHint)) {
    return inputDerivedHint;
  }

  return toolNameHint;
}
