import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  AgentRuntimeJsonValueSchema,
  resolveListedOpenCodeStyleToolName,
} from '@happier-dev/plugin-sdk/agents/runtime';
import {
  describeToolPermissionRefusalV1,
  type InteractionTransientApprovalAuthorRequestV1,
  type InteractionTransientApprovalResultV1,
} from '@happier-dev/plugin-sdk/interactions';

import type { OpenCodeToolPolicy } from '../../permissions/policy.js';
import type { OpenCodeServerDialect } from './dialect.js';
import type { OpenCodeServerPermissionReply } from './openCodeServerClient.js';
import { asRecord, readNonBlankOpaqueIdentifier } from './openCodeParsing.js';
import { canonicalizeOpenCodeProjectedMcpToolName, type OpenCodeSessionMcpProjection } from './mcpRegistration.js';
import type { AgentSessionOpenRequest } from '@happier-dev/plugin-sdk/agents/runtime';

export type OpenCodePermissionAsk = Readonly<{
  requestId: string;
  providerSessionId: string | null;
  permission: string;
  patterns: readonly string[];
  /** What OpenCode itself would keep for an "always" reply. */
  sessionPatterns?: readonly string[];
  metadata?: Readonly<Record<string, unknown>>;
  /** The tool call the request is about, when OpenCode names it. */
  toolCallId?: string;
  /** That call's own input (the exact command, path or URL), when the runtime has observed it. */
  toolInput?: Readonly<Record<string, unknown>>;
  /** The request is about that call itself, not about something else it needs first, such as directory access. */
  asksForCall?: true;
  /** The call that needs this other permission first. */
  neededBy?: Readonly<{ tool: string; input?: Readonly<Record<string, unknown>> }>;
}>;

/** Tools that change files and ask for it as `edit`. Others that ask for `edit` do so besides a request of their own. */
const FILE_TOOLS: ReadonlySet<string> = new Set(['write', 'patch', 'apply_patch', 'worktree_remove']);

export const isOpenCodePermissionOfTool = (permission: string, tool: string): boolean =>
  permission === tool || (permission === 'edit' && FILE_TOOLS.has(tool));

/**
 * The one value every alias of a provider-authored field agrees on.
 *
 * Every field read through here -- the request id, the owning session id, the
 * permission name and its patterns -- is authored by OpenCode and handed back
 * to OpenCode, so agreement is decided on exact bytes and the accepted value is
 * never re-minted. Two aliases that differ only in whitespace are a genuine
 * disagreement, and the caller fails closed on it.
 */
function readUniqueNonBlankString(values: readonly unknown[]): string | null {
  const defined = values.filter((value) => value !== undefined);
  if (defined.length === 0) return null;
  const admitted = defined.map((value) => readNonBlankOpaqueIdentifier(value));
  if (admitted.some((value) => value === null)) return null;
  const unique = [...new Set(admitted)];
  return unique.length === 1 ? unique[0] ?? null : null;
}

export function readOpenCodePermissionRequestId(
  properties: Readonly<Record<string, unknown>>,
): string | null {
  return readUniqueNonBlankString([
    properties.id,
    properties.requestID,
    properties.requestId,
  ]);
}

export function readOpenCodePermissionAsk(
  properties: Readonly<Record<string, unknown>>,
  fallbackProviderSessionId: string | null,
): OpenCodePermissionAsk | null {
  const requestId = readOpenCodePermissionRequestId(properties);
  if (!requestId) return null;

  const action = asRecord(properties.action);
  if (properties.action !== undefined && !action) return null;
  const permission = readUniqueNonBlankString([
    properties.permission,
    action?.permission,
  ]);
  if (!permission) return null;

  let patterns: readonly string[];
  if (properties.patterns !== undefined) {
    if (!Array.isArray(properties.patterns)) return null;
    const normalized = properties.patterns.map((value) => readNonBlankOpaqueIdentifier(value) ?? '');
    if (normalized.some((value) => value.length === 0)) return null;
    const legacyPatternValues = [properties.pattern, action?.pattern]
      .filter((value) => value !== undefined);
    if (legacyPatternValues.length > 0) {
      const legacyPattern = readUniqueNonBlankString(legacyPatternValues);
      if (!legacyPattern || normalized.length !== 1 || normalized[0] !== legacyPattern) return null;
    }
    patterns = normalized;
  } else {
    const rawPatternValues = [properties.pattern, action?.pattern]
      .filter((value) => value !== undefined);
    if (rawPatternValues.length === 0) {
      patterns = [];
    } else {
      const pattern = readUniqueNonBlankString(rawPatternValues);
      if (!pattern) return null;
      patterns = [pattern];
    }
  }

  const session = asRecord(properties.session);
  if (properties.session !== undefined && !session) return null;
  const explicitProviderSessionId = readUniqueNonBlankString([
    properties.sessionID,
    session?.id,
    ...(fallbackProviderSessionId === null ? [] : [fallbackProviderSessionId]),
  ]);
  if (
    (properties.sessionID !== undefined
      || session?.id !== undefined
      || fallbackProviderSessionId !== null)
    && !explicitProviderSessionId
  ) return null;
  const providerSessionId = explicitProviderSessionId ?? null;

  const metadata = properties.metadata === undefined
    ? undefined
    : asRecord(properties.metadata);
  if (properties.metadata !== undefined && !metadata) return null;
  const tool = asRecord(properties.tool);
  const toolCallId = readNonBlankOpaqueIdentifier(tool?.callID);
  const kept = properties.save ?? properties.always;
  const sessionPatterns = Array.isArray(kept) && kept.length > 0
    && kept.every((value): value is string => readNonBlankOpaqueIdentifier(value) !== null) ? kept : undefined;

  return {
    requestId,
    providerSessionId,
    permission,
    patterns,
    ...(sessionPatterns ? { sessionPatterns } : {}),
    ...(metadata ? { metadata } : {}),
    ...(toolCallId ? { toolCallId } : {}),
  };
}

function nonEmpty(value: Readonly<Record<string, unknown>> | undefined): Readonly<Record<string, unknown>> | undefined {
  return value && Object.keys(value).length > 0 ? value : undefined;
}

/** The file a read opens. OpenCode 2 reads a leading `~` as the home folder; version 1 takes it as a name. */
function resolveOpenCodeReadPath(directory: string, path: string, dialect: OpenCodeServerDialect): string {
  const inHome = path === '~' || path.startsWith('~/') || (process.platform === 'win32' && path.startsWith('~\\'));
  return resolve(directory, dialect === 'v2' && inHome ? join(homedir(), path.slice(1)) : path);
}

/** OpenCode's own pattern match: `*` is any text, `?` one character, and a final ` *` may be missing. */
function coversOpenCodeResource(pattern: string, resource: string): boolean {
  const source = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/ \.\*$/, '( .*)?');
  return new RegExp(`^${source}$`, 's').test(resource);
}

export function buildOpenCodePermissionApprovalRequest(
  ask: OpenCodePermissionAsk,
  directory: string,
  mcpProjection?: OpenCodeSessionMcpProjection,
  policy?: AgentSessionOpenRequest['mcpToolPolicy'],
  resolvedToolName?: string,
  dialect: OpenCodeServerDialect = 'v1',
  toolPolicy?: OpenCodeToolPolicy,
): InteractionTransientApprovalAuthorRequestV1 {
  // A tool list names tools, not the directories they reach, so under one the call that needs the directory is asked for.
  const directoryCall = toolPolicy?.unlistedTools === 'deny' && ask.permission === 'external_directory' ? ask.neededBy : undefined;
  const nativeName = resolvedToolName ?? (mcpProjection ? canonicalizeOpenCodeProjectedMcpToolName(ask.permission, mcpProjection, policy) : ask.permission);
  const toolName = resolveListedOpenCodeStyleToolName(directoryCall?.tool ?? nativeName, toolPolicy);
  const toolInput = directoryCall?.input ?? ask.toolInput;
  const editDiff = ask.permission === 'edit' ? ask.metadata?.diff : undefined;
  // An MCP tool is its own extent. Otherwise it is what OpenCode would keep, when that covers this very request;
  // OpenCode asks again for anything its patterns miss. Its patterns count from the working folder, and a Run of
  // the same Session may work in another one.
  const kept = ask.sessionPatterns ?? [];
  // The host decides a folder scope from the full path of the file this version will open.
  const readPath = (directoryCall?.tool ?? ask.permission) === 'read' ? toolInput?.[dialect === 'v1' ? 'filePath' : 'path'] : undefined;
  const sessionExtent = toolName.startsWith('mcp__') ? [toolName]
    : kept.length > 0 && ask.patterns.every((resource) => kept.some((pattern) => coversOpenCodeResource(pattern, resource)))
      ? kept.map((pattern) => `${directoryCall ? nativeName : toolName}(${pattern}) in ${directory}`) : undefined;
  return {
    kind: 'approval',
    title: `Allow OpenCode to use ${toolName}?`,
    description: directoryCall ? `OpenCode needs access to ${ask.patterns.join(', ')} to use ${toolName}.`
      : `OpenCode requested permission to use ${toolName}.`,
    subject: {
      kind: 'tool',
      name: toolName,
      // Only the call's own request shares its transcript row. Another request of the same call, such as a
      // command's directory access, keeps its own id, because the host keeps one request per id.
      ...(ask.asksForCall && ask.toolCallId ? { toolCallId: ask.toolCallId } : {}),
      // The native permission envelope owns routing and reply identity. Host
      // tool policy and presentation consume its operands, not that envelope.
      // The call's own input is what will run. A shell request's resources are its parsed subcommands, and
      // V2 sends no metadata for them, so neither alone shows the command the person is approving.
      input: AgentRuntimeJsonValueSchema.parse({
        ...(nonEmpty(toolInput) ?? nonEmpty(ask.metadata) ?? { patterns: ask.patterns }),
        // The permission owns the prepared patch; the tool call only carries its operands.
        ...(typeof editDiff === 'string' ? { diff: editDiff } : {}),
        ...(directoryCall ? { patterns: ask.patterns } : {}),
        // Written last: OpenCode ignores an input field it does not know, so such a field must not name the file.
        // The resources of a file change are the files, so the question and its row can name them.
        ...(ask.permission === 'edit' && ask.patterns.length > 0 ? { file_path: ask.patterns.join(', ') } : {}),
        ...(typeof readPath === 'string' ? { file_path: resolveOpenCodeReadPath(directory, readPath, dialect) } : {}),
      }),
    },
    allowSessionPersistence: true,
    nativeChoices: {
      requirementId: ask.requestId,
      source: 'opencode',
      choices: [
        { id: 'allow', label: 'Allow once', decision: 'approved', scope: 'once', response: { approved: true, decision: 'approved' } },
        { id: 'allow_session', label: 'Allow for this session', decision: 'approved_for_session', scope: 'session',
          response: { approved: true, decision: 'approved_for_session', ...(sessionExtent ? { allowedTools: sessionExtent } : {}) } },
        { id: 'deny', label: 'Deny', decision: 'denied', scope: 'once', response: { approved: false, decision: 'denied' } },
        { id: 'stop', label: 'Stop', decision: 'abort', scope: 'once', response: { approved: false, decision: 'abort' } },
      ],
    },
  };
}

export function mapOpenCodeApprovalResultToReply(
  result: InteractionTransientApprovalResultV1,
): OpenCodeServerPermissionReply {
  // The host owns the Session answer. OpenCode keeps "always" for the whole project and stops asking.
  return result.status === 'approved' ? 'once' : 'reject';
}

/** OpenCode hands a refusal with a message to the model and goes on; one without a message ends its turn. */
export function readOpenCodeApprovalReplyMessage(
  result: InteractionTransientApprovalResultV1,
): string | null {
  if (result.status !== 'declined') return null;
  if (!result.reasonCode) return 'This request was refused.';
  return describeToolPermissionRefusalV1(result.reasonCode) ?? result.reasonCode;
}
