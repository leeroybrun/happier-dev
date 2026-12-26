import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  InteractionTransientApprovalAuthorRequestV1,
  InteractionTransientApprovalResultV1,
} from '@happier-dev/plugin-sdk/interactions';

import {
  buildOpenCodePermissionApprovalRequest,
  mapOpenCodeApprovalResultToReply,
  readOpenCodeApprovalReplyMessage,
  readOpenCodePermissionAsk,
  readOpenCodePermissionRequestId,
} from './permissionBridge.js';
import { normalizeOpenCodeV2PermissionRequest } from './openCodeV2Wire.js';
import { buildOpenCodeSessionMcpProjection } from './mcpRegistration.js';
import { formatPermissionRequestSummary } from '@happier-dev/protocol/activity/agentRequestSummary';

const ASK = {
  requestId: 'permission-1',
  providerSessionId: 'provider-session-1',
  permission: 'bash',
  patterns: ['git status'],
  metadata: { command: 'git status' },
} as const;

describe('OpenCode native tool approval bridge', () => {
  it('presents native tool operands through the shared permission summary', () => {
    const request = buildOpenCodePermissionApprovalRequest(ASK, '/work/a');
    if (request.subject.kind !== 'tool') throw new Error('Expected a tool approval subject');
    expect(formatPermissionRequestSummary({ toolName: request.subject.name, toolInput: request.subject.input }))
      .toBe('Run: git status');
  });
  it.each([
    ['v1', { filePath: 'notes/a.md' }],
    ['v2', { path: '/work/a/notes/a.md' }],
    // OpenCode ignores fields it does not know, so they must not name the file the host checks.
    ['v1', { filePath: 'notes/a.md', path: '/other', file_path: '/other' }],
    ['v2', { path: 'notes/a.md', filePath: '/other', file_path: '/other' }],
  ] as const)('names the file a %s read will open from %o', (dialect, toolInput) => {
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, permission: 'read', patterns: ['a.md'], metadata: {}, toolInput },
      '/work/a', undefined, undefined, undefined, dialect).subject).toMatchObject({ name: 'read', input: { file_path: '/work/a/notes/a.md' } });
  });
  it.each([['v2', join(homedir(), 'shared/a.md')], ['v1', '/work/a/~/shared/a.md']] as const)('expands the home folder as a %s read does', (dialect, file_path) => {
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, permission: 'read', patterns: ['a.md'], metadata: {},
      toolInput: { [dialect === 'v1' ? 'filePath' : 'path']: '~/shared/a.md' } },
      '/work/a', undefined, undefined, undefined, dialect).subject).toMatchObject({ input: { file_path } });
  });
  it('names the files of a change from its own request, not from an extra input field', () => {
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, permission: 'edit', patterns: ['src/a.ts'], metadata: {},
      toolInput: { path: 'src/a.ts', file_path: 'src/other.ts' } }, '/work/a').subject).toMatchObject({ input: { file_path: 'src/a.ts' } });
  });
  it('carries the exact prepared Edit patch alongside the correlated call operands', () => {
    const diff = 'Index: /work/a/src/a.ts\n===================================================================\n--- /work/a/src/a.ts\n+++ /work/a/src/a.ts\n@@ -1,1 +1,1 @@\n-old()\n+new()\n';
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, permission: 'edit', patterns: ['src/a.ts'],
      metadata: { filepath: '/work/a/src/a.ts', diff }, asksForCall: true, toolCallId: 'call',
      toolInput: { filePath: '/work/a/src/a.ts', oldString: 'old()', newString: 'new()' },
    }, '/work/a').subject).toMatchObject({ name: 'edit', toolCallId: 'call', input: { file_path: 'src/a.ts', diff } });
  });
  it('translates native MCP aliases to the exact open-request server key', () => {
    const projection = buildOpenCodeSessionMcpProjection('session-a', {
      'docs.team__prod': { command: '/fixture/mcp' },
    });
    const alias = projection.registrations[0]!.projectedName;
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, permission: `${alias}_search` }, '/work/a', projection).subject)
      .toMatchObject({ kind: 'tool', name: 'mcp__docs.team__prod__search' });
  });
  it('does not turn a host MCP session grant into a vendor grant that bypasses future policy edits', () => {
    expect(mapOpenCodeApprovalResultToReply({ requestId: 'approval', kind: 'approval', status: 'approved', persistence: 'session' }, true)).toBe('once');
  });
  it('recovers named MCP tools from native sanitized spellings and refuses ambiguous aliases', () => {
    const projection = buildOpenCodeSessionMcpProjection('session-a', { docs: { command: '/fixture/mcp' } });
    const ask = { ...ASK, permission: `${projection.registrations[0]!.projectedName}_file_read` };
    expect(buildOpenCodePermissionApprovalRequest(ask, '/work/a', projection, { docs: { unlisted: 'ask', tools: { 'file.read': 'off' } } }).subject)
      .toMatchObject({ name: 'mcp__docs__file.read' });
    expect(buildOpenCodePermissionApprovalRequest(ask, '/work/a', projection, { docs: { unlisted: 'ask', tools: { 'file.read': 'off', 'file/read': 'allow' } } }).subject)
      .toMatchObject({ name: ask.permission });
  });
  it('offers the supported native replies with occurrence-owned canonical payloads', () => {
    expect(buildOpenCodePermissionApprovalRequest({ ...ASK, sessionPatterns: ['git status *'] }, '/work/a')).toEqual({
      kind: 'approval',
      title: 'Allow OpenCode to use bash?',
      description: 'OpenCode requested permission to use bash.',
      subject: {
        kind: 'tool',
        name: 'bash',
        input: { command: 'git status' },
      },
      allowSessionPersistence: true,
      nativeChoices: {
        requirementId: ASK.requestId,
        source: 'opencode',
        choices: [
          { id: 'allow', label: 'Allow once', decision: 'approved', scope: 'once', response: { approved: true, decision: 'approved' } },
          { id: 'allow_session', label: 'Allow for this session', decision: 'approved_for_session', scope: 'session',
            response: { approved: true, decision: 'approved_for_session', allowedTools: ['bash(git status *) in /work/a'] } },
          { id: 'deny', label: 'Deny', decision: 'denied', scope: 'once', response: { approved: false, decision: 'denied' } },
          { id: 'stop', label: 'Stop', decision: 'abort', scope: 'once', response: { approved: false, decision: 'abort' } },
        ],
      },
    } satisfies InteractionTransientApprovalAuthorRequestV1);
  });

  it.each([
    ['nothing to keep', ['git status'], undefined],
    ['a pattern that misses one of the resources', ['git status', 'npm  publish'], ['git status *', 'npm publish *']],
  ])('names no extent for a Session answer with %s', (_case, patterns, sessionPatterns) => {
    const { nativeChoices } = buildOpenCodePermissionApprovalRequest({ ...ASK, patterns, ...(sessionPatterns ? { sessionPatterns } : {}) }, '/work/a');
    expect(nativeChoices?.choices.find(choice => choice.id === 'allow_session')?.response)
      .toEqual({ approved: true, decision: 'approved_for_session' });
  });

  it.each([
    [{ requestId: 'approval-1', kind: 'approval', status: 'approved', persistence: 'once' }, 'once'],
    [{ requestId: 'approval-2', kind: 'approval', status: 'approved', persistence: 'session' }, 'once'],
    [{ requestId: 'approval-3', kind: 'approval', status: 'declined' }, 'reject'],
    [{ requestId: 'approval-4', kind: 'approval', status: 'userCancelled' }, 'reject'],
    [{ requestId: 'approval-5', kind: 'approval', status: 'unavailable' }, 'reject'],
  ] satisfies readonly (readonly [InteractionTransientApprovalResultV1, 'once' | 'reject'])[])(
    'maps %o to the fail-closed OpenCode reply %s',
    (result, expected) => {
      expect(mapOpenCodeApprovalResultToReply(result)).toBe(expected);
    },
  );

  it('gives a denial a message, so OpenCode answers the call and goes on, and a Stop none, so it ends the turn', () => {
    const read = (result: Readonly<{ status: 'declined' | 'userCancelled' | 'unavailable'; reasonCode?: string }>) =>
      readOpenCodeApprovalReplyMessage({ requestId: 'approval-1', kind: 'approval', ...result });
    expect(read({ status: 'declined' })).toEqual(expect.stringMatching(/\S/u));
    expect(read({ status: 'declined', reasonCode: 'policy_denied' })).toBe('policy_denied');
    expect(read({ status: 'userCancelled' })).toBeNull();
    expect(read({ status: 'unavailable' })).toBeNull();
  });
});
/**
 * Bytes OpenCode minted. The request id is replied to at the provider and the
 * session id routes that reply, so the bridge decides presence only.
 */
const PROVIDER_MINTED_SESSION_ID = '  provider\nses/AB+cd==  ';
const PROVIDER_MINTED_REQUEST_ID = '  provider\nreq/AB+cd==  ';

describe('OpenCode permission request identity', () => {
  it('reads the permission request id as the exact bytes OpenCode minted', () => {
    expect(readOpenCodePermissionRequestId({ id: PROVIDER_MINTED_REQUEST_ID }))
      .toBe(PROVIDER_MINTED_REQUEST_ID);
    expect(readOpenCodePermissionRequestId({ id: '  \n ' })).toBeNull();
  });

  it('keeps the ask addressed to the exact request and session bytes', () => {
    expect(readOpenCodePermissionAsk({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      permission: 'bash',
    }, PROVIDER_MINTED_SESSION_ID)).toEqual({
      requestId: PROVIDER_MINTED_REQUEST_ID,
      providerSessionId: PROVIDER_MINTED_SESSION_ID,
      permission: 'bash',
      patterns: [],
    });
  });

  it('refuses an ask whose session id disagrees with the owning session by whitespace', () => {
    expect(readOpenCodePermissionAsk({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      permission: 'bash',
    }, PROVIDER_MINTED_SESSION_ID.trim())).toBeNull();
  });

  it('validates the whole byte-exact V2 resource list at the canonical permission bridge', () => {
    const valid = normalizeOpenCodeV2PermissionRequest({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      action: '  bash\n',
      resources: ['  src/file.ts\n', '\tcommand --flag  '],
    });
    expect(valid).toEqual({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      permission: '  bash\n',
      patterns: ['  src/file.ts\n', '\tcommand --flag  '],
    });
    expect(readOpenCodePermissionAsk(valid ?? {}, PROVIDER_MINTED_SESSION_ID)).toEqual({
      requestId: PROVIDER_MINTED_REQUEST_ID,
      providerSessionId: PROVIDER_MINTED_SESSION_ID,
      permission: '  bash\n',
      patterns: ['  src/file.ts\n', '\tcommand --flag  '],
    });

    const mixedInvalid = normalizeOpenCodeV2PermissionRequest({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      action: 'bash',
      resources: ['src/file.ts', 42, 'README.md'],
    });
    expect(mixedInvalid).toEqual({
      id: PROVIDER_MINTED_REQUEST_ID,
      sessionID: PROVIDER_MINTED_SESSION_ID,
      permission: 'bash',
      patterns: ['src/file.ts', 42, 'README.md'],
    });
    expect(readOpenCodePermissionAsk(mixedInvalid ?? {}, PROVIDER_MINTED_SESSION_ID)).toBeNull();
  });
});
