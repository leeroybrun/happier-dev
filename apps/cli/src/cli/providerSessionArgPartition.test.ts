import { describe, expect, it, vi } from 'vitest';
import { serializeSessionModelSelectionV1, SessionModelSelectionV1Schema } from '@happier-dev/protocol';
import { resolveAcpToolPermissionPolicy } from '@happier-dev/plugin-sdk/agents/runtime';

import { partitionProviderSessionArgs } from './providerSessionArgPartition';
import { resolveSessionStartModelSelection } from './resolveSessionStartModelSelection';

const nativeForkSource = {
  sessionId: 'source-session',
  providerSessionId: 'provider-session',
  cwd: '/tmp/source-project',
  target: {
    turnId: 'source-turn',
    providerCheckpoint: {
      providerCursor: 'checkpoint-1',
    },
  },
} as const;

function encodeNativeForkSourceTestVector(): string {
  return `nfs1:${Buffer.from(JSON.stringify(nativeForkSource), 'utf8').toString('base64url')}`;
}

describe('partitionProviderSessionArgs', () => {
  it('consumes an explicit public command whose spelling differs from the Agent routing id', () => {
    expect(partitionProviderSessionArgs({
      args: ['ohmypi', '--permission-mode', 'yolo'],
      providerSubcommand: 'ohMyPi',
      explicitProviderSubcommand: true,
    })).toMatchObject({ providerArgs: [], permissionMode: 'yolo' });
  });

  it('keeps flag-shaped Claude prompt operands out of Happier session controls', () => {
    const native = ['--system-prompt', '--yolo', '--append-system-prompt', '--help', '--debug-file', '--happy-starting-mode'];
    expect(partitionProviderSessionArgs({ args: ['claude', ...native], providerSubcommand: 'claude' })).toMatchObject({
      providerArgs: native, helpRequested: false, permissionMode: undefined, startingMode: undefined,
    });
  });

  it.each([
    { flags: ['--auto', '--native-option'], permissionMode: 'safe-yolo', providerArgs: ['--native-option'] },
    { flags: ['--auto', '--permission-mode', 'read_only'], permissionMode: 'read-only', providerArgs: [] },
    { flags: ['--permission-mode', 'read_only', '--auto'], permissionMode: 'safe-yolo', providerArgs: [] },
  ])('consumes automatic-edit intent and preserves ordering for $flags', ({ flags, permissionMode, providerArgs }) => {
    const result = partitionProviderSessionArgs({ args: ['opencode', ...flags], providerSubcommand: 'opencode' });
    expect(result.permissionMode).toBe(permissionMode);
    expect(result.providerArgs).toEqual(providerArgs);
    if (permissionMode === 'safe-yolo') {
      expect(resolveAcpToolPermissionPolicy(result.permissionMode)).toMatchObject({
        '*': 'ask', read: 'allow', edit: 'allow', write: 'allow', bash: 'ask',
      });
      expect(result.permissionMode).toBe(partitionProviderSessionArgs({
        args: ['opencode', '--permission-mode', 'auto'], providerSubcommand: 'opencode',
      }).permissionMode);
    }
  });

  it.each([
    ['--permission-mode-updated-at', 'permissionModeUpdatedAt'],
    ['--agent-mode-updated-at', 'sessionModeUpdatedAt'],
    ['--model-updated-at', 'modelUpdatedAt'],
  ] as const)('reads zero in %s as never chosen and refuses what is no time', (flag, field) => {
    expect(partitionProviderSessionArgs({ args: ['codex', flag, '0'], providerSubcommand: 'codex' })[field]).toBe(0);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    try {
      for (const value of ['', '-1', 'soon']) {
        expect(() => partitionProviderSessionArgs({ args: ['codex', `${flag}=${value}`], providerSubcommand: 'codex' }))
          .toThrow('exit:1');
      }
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('presents the cross-provider permission vocabulary when input is invalid', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    try {
      expect(() => partitionProviderSessionArgs({
        args: ['pi', '--permission-mode', 'not-a-mode'],
        providerSubcommand: 'pi',
      })).toThrow('exit:1');

      const message = String(errorSpy.mock.calls[0]?.[0] ?? '');
      expect(message).toContain('Valid values: read_only, default, auto, yolo');
      expect(message).toContain('--permission-mode auto');
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('keeps the one-shot initial-access file in host startup custody, including paths with spaces', () => {
    const filePath = 'C:\\Users\\Alice Example\\.happier\\session-initial-access\\draft.json';
    expect(partitionProviderSessionArgs({
      args: ['codex', '--started-by', 'daemon', '--session-initial-access-file-v1', filePath, '--resume', 'vendor-session', '--sandbox', 'workspace-write'],
      providerSubcommand: 'codex',
    })).toMatchObject({
      initialAccessFilePath: filePath,
      resume: 'vendor-session',
      providerArgs: ['--sandbox', 'workspace-write'],
    });
  });

  it('refuses initial-access carriers outside fresh daemon startup', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const extraArgs of [[], ['--started-by', 'daemon', '--existing-session', 'existing']]) {
        expect(() => partitionProviderSessionArgs({
          args: ['codex', '--session-initial-access-file-v1', '/private/draft.json', ...extraArgs],
          providerSubcommand: 'codex',
        })).toThrow('exit:1');
      }
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('strips Happier-owned session flags while preserving provider-native arguments', () => {
    expect(partitionProviderSessionArgs({
      args: [
        'codex',
        'exec',
        '--profile',
        'work',
        '--permission-mode',
        'plan',
        '--permission-mode-updated-at',
        '123',
        '--agent-mode',
        'ask',
        '--agent-mode-updated-at',
        '456',
        '--model',
        'gpt-5.1-codex-max',
        '--model-updated-at',
        '789',
        '--existing-session',
        'session-1',
        '--resume',
        'vendor-1',
        '--happy-starting-mode',
        'remote',
        '-C',
        '/repo',
        '--sandbox',
        'workspace-write',
        '--config',
        'model_reasoning_effort=high',
      ],
      providerSubcommand: 'codex',
      directoryFlags: ['-C', '--cd'],
      forwardModelFlag: true,
    })).toMatchObject({
      profileQuery: 'work',
      permissionMode: 'plan',
      permissionModeUpdatedAt: 123,
      sessionModeId: 'ask',
      sessionModeUpdatedAt: 456,
      modelId: 'gpt-5.1-codex-max',
      modelUpdatedAt: 789,
      existingSessionId: 'session-1',
      resume: 'vendor-1',
      startingMode: 'remote',
      directory: '/repo',
      providerArgs: [
        'exec',
        '--model',
        'gpt-5.1-codex-max',
        '--sandbox',
        'workspace-write',
        '--config',
        'model_reasoning_effort=high',
      ],
    });
  });

  it('preserves provider help subcommand context and detects provider-specific version flags', () => {
    const help = partitionProviderSessionArgs({
      args: ['codex', 'exec', '--help'],
      providerSubcommand: 'codex',
      versionFlags: ['-v', '-V', '--version'],
    });
    expect(help.helpRequested).toBe(true);
    expect(help.providerArgs).toEqual(['exec', '--help']);

    const codexVersion = partitionProviderSessionArgs({
      args: ['codex', '-V'],
      providerSubcommand: 'codex',
      versionFlags: ['-v', '-V', '--version'],
    });
    expect(codexVersion.versionRequested).toBe(true);
    expect(codexVersion.versionFlag).toBe('-V');

    const genericVersion = partitionProviderSessionArgs({
      args: ['claude', '-V'],
      providerSubcommand: 'claude',
      versionFlags: ['-v', '--version'],
    });
    expect(genericVersion.versionRequested).toBe(false);
    expect(genericVersion.providerArgs).toEqual(['-V']);
  });

  it.each([
    { agent: 'claude', args: ['do', 'this'], typedText: 'do this', unsupportedOptions: [] },
    { agent: 'claude', args: ['--model', 'model-a', 'do this', '--resume', 'vendor-1'], typedText: 'do this', unsupportedOptions: [] },
    { agent: 'claude', args: ['--system-prompt', 'Be brief', 'do this'], typedText: 'do this', unsupportedOptions: ['--system-prompt'] },
    { agent: 'claude', args: ['--allowedTools', 'Read', 'do this'], typedText: 'do this', unsupportedOptions: ['--allowedTools'] },
    { agent: 'claude', args: ['--dangerously-skip-permissions', 'do this'], typedText: 'do this', unsupportedOptions: [], permissionMode: 'yolo' },
    { agent: 'codex', args: ['--sandbox=read-only', 'do this'], typedText: 'do this', unsupportedOptions: ['--sandbox'] },
    { agent: 'opencode', args: ['--', '--yolo', 'is text here'], typedText: '--yolo is text here', unsupportedOptions: [] },
    { agent: 'codex', args: ['--resume'], typedText: undefined, unsupportedOptions: ['--resume'] },
    { agent: 'codex', args: [], typedText: undefined, unsupportedOptions: [] },
  ])('says what a person typed for $agent and which options nobody reads: $args', ({ agent, args, permissionMode, ...expected }) => {
    expect(partitionProviderSessionArgs({ args: [agent, ...args], providerSubcommand: agent, forwardModelFlag: true,
    })).toMatchObject({ ...expected, permissionMode });
  });

  it('maps --yolo to provider-specific arguments without leaking it as a Happier flag', () => {
    expect(partitionProviderSessionArgs({
      args: ['claude', '--yolo'],
      providerSubcommand: 'claude',
      yoloProviderArgs: ['--dangerously-skip-permissions'],
    }).providerArgs).toEqual(['--dangerously-skip-permissions']);
  });

  it('parses canonical structured model selection without forwarding it to the provider CLI', () => {
    const selection = SessionModelSelectionV1Schema.parse({
      v: 1,
      updatedAt: 789,
      ref: {
        agentTargetKey: 'backend:review-bot:configured:review-bot',
        providerConnectionId: 'pc_work',
        modelId: 'default',
      },
    });
    expect(partitionProviderSessionArgs({
      args: ['acp-catalog', '--model-selection-v1', serializeSessionModelSelectionV1(selection), '--sandbox'],
      providerSubcommand: 'acp-catalog',
    })).toMatchObject({
      modelSelection: selection,
      providerArgs: ['--sandbox'],
    });
  });

  it.each(['native', 'pc_work'])('normalizes direct command provider connection %s', value => {
    const parsed = partitionProviderSessionArgs({
      args: ['codex', '--model', 'model-a', '--provider-connection', value, '--sandbox'],
      providerSubcommand: 'codex',
    });
    expect(parsed.providerConnectionId).toBe(value === 'native' ? undefined : value);
    expect(parsed.providerArgs).toEqual(['--sandbox']);
  });

  it('parses separate provider connection and model identity without forwarding connection identity', () => {
    expect(partitionProviderSessionArgs({
      args: ['codex', '--model', 'model-a', '--provider-connection', 'pc_work', '--sandbox'],
      providerSubcommand: 'codex',
      forwardModelFlag: true,
    })).toMatchObject({
      modelId: 'model-a',
      providerConnectionId: 'pc_work',
      providerArgs: ['--model', 'model-a', '--sandbox'],
    });
  });

  it('rejects a padded Provider model id on direct Agent launch', () => {
    const parsed = partitionProviderSessionArgs({
      args: ['codex', '--model', 'Vendor/Model With Space\r\n', '--provider-connection', 'pc_work'],
      providerSubcommand: 'codex',
    });
    expect(() => resolveSessionStartModelSelection({
      backendTarget: { kind: 'backend', backendId: 'codex', sourceKind: 'built_in' },
      legacyModelId: parsed.modelId,
      providerConnectionId: parsed.providerConnectionId,
    })).toThrow();
  });

  it('does not leak negative account settings version hints into provider arguments', () => {
    expect(partitionProviderSessionArgs({
      args: ['claude', '--account-settings-version-hint', '-1', 'agents'],
      providerSubcommand: 'claude',
    }).providerArgs).toEqual(['agents']);
  });

  it('treats option-like required flag values as missing', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() => partitionProviderSessionArgs({
        args: ['codex', '--model', '--help'],
        providerSubcommand: 'codex',
        forwardModelFlag: true,
      })).toThrow('exit:1');
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Missing value for --model'));
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('refuses malformed canonical model-selection payloads', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() => partitionProviderSessionArgs({
        args: ['codex', '--model-selection-v1', 'sms1:not-valid-base64url'],
        providerSubcommand: 'codex',
      })).toThrow('exit:1');
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Invalid --model-selection-v1 value'));
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('consumes a canonical native fork source without forwarding it to the provider CLI', () => {
    expect(partitionProviderSessionArgs({
      args: ['grok', '--native-fork-source-v1', encodeNativeForkSourceTestVector(), '--provider-arg'],
      providerSubcommand: 'grok',
    })).toMatchObject({
      nativeForkSource,
      providerArgs: ['--provider-arg'],
    });
  });

  it('rejects malformed native fork source carriers and resume coexistence', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() => partitionProviderSessionArgs({
        args: ['grok', '--native-fork-source-v1', 'nfs1:not-canonical'],
        providerSubcommand: 'grok',
      })).toThrow('exit:1');
      expect(() => partitionProviderSessionArgs({
        args: [
          'grok',
          '--native-fork-source-v1',
          encodeNativeForkSourceTestVector(),
          '--resume',
          'provider-session',
        ],
        providerSubcommand: 'grok',
      })).toThrow('exit:1');
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('cannot be combined with --resume'));
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });

  it('keeps launch profile and connected-services auth in Happier ownership', () => {
    expect(partitionProviderSessionArgs({
      args: [
        'claude',
        '--launch-profile=work',
        '--connected-services', 'cs:team',
        '--print',
      ],
      providerSubcommand: 'claude',
    })).toMatchObject({
      profileQuery: 'work',
      connectedServicesAuthRaw: 'cs:team',
      providerArgs: ['--print'],
    });
  });

  it('rejects competing shorthand and JSON connected-services auth inputs', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null): never => {
      throw new Error(`exit:${code ?? 0}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => partitionProviderSessionArgs({
        args: ['claude', '--auth', 'default', '--connected-services-json', '{"v":1,"bindingsByServiceId":{}}'],
        providerSubcommand: 'claude',
      })).toThrow('exit:1');
    } finally {
      errorSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });
});
