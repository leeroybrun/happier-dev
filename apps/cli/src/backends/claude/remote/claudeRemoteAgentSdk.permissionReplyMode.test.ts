import type { Options, PermissionMode as NativePermissionMode, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it, vi } from 'vitest';

import { claudeRemoteAgentSdk } from './claudeRemoteAgentSdk';
import { makeMode } from './claudeRemoteAgentSdk.testkit';
import { PermissionHandler } from '../utils/permissionHandler';
import { createPermissionHandlerSessionStub } from '../utils/permissionHandler.testkit';
import type { PermissionMode } from '@/api/types';

const ALLOW_ALL_EDITS = {
  approved: true,
  mode: 'acceptEdits',
  updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }],
} as const;

/** Runs one Claude query whose fake tracks the mode as Claude does: from controls and from replies. */
async function replyAcceptEdits(
  startMode: PermissionMode,
  { toolName = 'Edit', agentModeId = null, laterModes = [] }: Readonly<{
    toolName?: string; agentModeId?: string | null; laterModes?: readonly PermissionMode[];
  }> = {},
) {
  const { session, client } = createPermissionHandlerSessionStub('allow-all-edits');
  const permissionHandler = new PermissionHandler(session);
  const nativeModes: Array<NativePermissionMode | undefined> = [];
  let applyPermissionMode: ((mode: PermissionMode) => Promise<void>) | null = null;

  const createQuery = vi.fn(({ options }: { options?: Options }) => {
    let nativeMode = options!.permissionMode;
    return {
      async *[Symbol.asyncIterator]() {
        for (const toolUseID of ['toolu_reply_1', 'toolu_reply_2']) {
          const reply = options!.canUseTool!(toolName, { file_path: '/tmp/a.txt', old_string: 'a', new_string: 'b' }, {
            toolUseID, signal: new AbortController().signal,
          });
          await client.rpcHandlerManager.getHandler('permission')!({ id: toolUseID, ...ALLOW_ALL_EDITS });
          const result = await reply;
          expect(result?.behavior).toBe('allow');
          const updates: PermissionUpdate[] = result?.behavior === 'allow' ? result.updatedPermissions ?? [] : [];
          for (const update of updates) if (update.type === 'setMode') nativeMode = update.mode;
          nativeModes.push(nativeMode);
        }
        for (const mode of laterModes) {
          await applyPermissionMode!(mode);
          nativeModes.push(nativeMode);
        }
        yield { type: 'result' };
      },
      close: vi.fn(),
      setPermissionMode: vi.fn(async (mode: NativePermissionMode) => { nativeMode = mode; }),
      setModel: vi.fn(),
      setMaxThinkingTokens: vi.fn(),
      supportedCommands: vi.fn(async () => []),
      supportedModels: vi.fn(async () => []),
    };
  });

  let didSend = false;
  await claudeRemoteAgentSdk({
    sessionId: null,
    transcriptPath: null,
    path: '/tmp',
    claudeArgs: [],
    claudeExecutablePath: '/tmp/claude',
    canCallTool: permissionHandler.handleToolCall,
    setPermissionModeApplier: (apply: typeof applyPermissionMode) => { applyPermissionMode = apply ?? applyPermissionMode; },
    isAborted: () => false,
    nextMessage: async () => {
      if (didSend) return null;
      didSend = true;
      return { message: 'hello', mode: makeMode({ claudeRemoteAgentSdkEnabled: true, permissionMode: startMode, agentModeId }) };
    },
    onReady: () => {},
    onSessionFound: () => {},
    onMessage: () => {},
    createQuery,
  } as unknown as Parameters<typeof claudeRemoteAgentSdk>[0]);
  permissionHandler.dispose();
  return nativeModes;
}

describe('claudeRemoteAgentSdk (Allow all edits reply)', () => {
  it('keeps Claude in Auto', async () => {
    await expect(replyAcceptEdits('safe-yolo')).resolves.toEqual(['auto', 'auto']);
  });

  it('accepts edits from Ask and applies a mode chosen later, including the original one', async () => {
    await expect(replyAcceptEdits('default', { laterModes: ['default', 'safe-yolo'] }))
      .resolves.toEqual(['acceptEdits', 'acceptEdits', 'default', 'auto']);
  });

  it('keeps the mode chosen when approving a plan in Auto', async () => {
    await expect(replyAcceptEdits('safe-yolo', { toolName: 'ExitPlanMode', agentModeId: 'plan', laterModes: ['safe-yolo'] }))
      .resolves.toEqual(['acceptEdits', 'acceptEdits', 'auto']);
  });
});
