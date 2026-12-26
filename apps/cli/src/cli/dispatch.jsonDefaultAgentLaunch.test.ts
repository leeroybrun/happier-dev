import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureConsoleJsonOutput, captureConsoleText } from '@/testkit/logger/captureOutput';
import { createTempDirSync, removeTempDirSync } from '@/testkit/fs/tempDir';

// The default Agent launch starts a long-lived Session runner; it is the process
// boundary this test observes, as in the provider fail-closed dispatch test.
const { defaultHandlerSpy, resolveMergedContributionRegistryMock } = vi.hoisted(
  () => ({
    defaultHandlerSpy: vi.fn(async () => {}),
    resolveMergedContributionRegistryMock: vi.fn(async () => ({
      actions: [],
      agents: [],
      backends: [],
      runtimeAdaptersByBackendId: new Map(),
      catalogEntriesById: {},
      agentDefinitionsById: new Map(),
      backendDefinitionsById: new Map(),
      pluginDiagnosticsByPluginId: {},
    })),
  }),
);

vi.mock('@/agent/catalog/registry', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/agent/catalog/registry')>();
  return {
    ...actual,
    requireCatalogEntry: vi.fn(() => ({
      getCliCommandHandler: async () => defaultHandlerSpy,
    })),
  };
});

vi.mock(
  '@/plugins/projection/registry/createResolvedContributionRegistry',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@/plugins/projection/registry/createResolvedContributionRegistry')
      >();
    return {
      ...actual,
      resolveMergedContributionRegistry: resolveMergedContributionRegistryMock,
    };
  },
);

import { dispatchCli } from './dispatch';

function withTerminal(interactive: boolean): () => void {
  const stdin = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  const stdout = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: interactive });
  Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value: interactive });
  return () => {
    if (stdin) Object.defineProperty(process.stdin, 'isTTY', stdin); else Reflect.deleteProperty(process.stdin, 'isTTY');
    if (stdout) Object.defineProperty(process.stdout, 'isTTY', stdout); else Reflect.deleteProperty(process.stdout, 'isTTY');
  };
}

describe('dispatchCli invocation that names no command', () => {
  let restoreTerminal: () => void = () => {};

  beforeEach(() => {
    defaultHandlerSpy.mockClear();
    process.exitCode = undefined;
    restoreTerminal = withTerminal(false);
  });

  afterEach(() => {
    restoreTerminal();
    process.exitCode = undefined;
    vi.unstubAllEnvs();
  });

  // Argv of one-shot calls that stayed alive for hours on nl3 (2026-11-18): none
  // reaches a command, so each started a default Agent Session runner.
  it.each([
    [['--json']],
    [['info', '--json']],
    [['logs', '--component=server', '--lines', '100', '--json']],
  ])('refuses %j with a JSON envelope instead of starting a Session', async (args) => {
    const output = captureConsoleJsonOutput<{ ok: boolean; kind: string; error?: { code?: string; command?: string } }>();
    try {
      await dispatchCli({ args: [...args], rawArgv: ['happier', ...args], terminalRuntime: null });
      expect(output.json()).toMatchObject({ ok: false, kind: 'cli_dispatch', error: { code: 'unknown_command', command: args[0] } });
    } finally {
      output.restore();
    }

    expect(defaultHandlerSpy).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([
    [['--json', 'provider', '--help']],
    [['--json', '--server-id', 'srv_selected', 'provider', '--help']],
  ])('dispatches %j to the command its leading flags precede', async (args) => {
    const output = captureConsoleJsonOutput<{ ok: boolean; kind: string }>();
    try {
      await dispatchCli({ args: [...args], rawArgv: ['happier', ...args], terminalRuntime: null });
      expect(output.json()).toMatchObject({ ok: true, kind: 'providers_help' });
    } finally {
      output.restore();
    }

    expect(defaultHandlerSpy).not.toHaveBeenCalled();
  });

  it('refuses a non-interactive prompt that names no command', async () => {
    await dispatchCli({ args: ['info'], rawArgv: ['happier', 'info'], terminalRuntime: null });

    expect(defaultHandlerSpy).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('passes a flag-shaped Claude prompt operand through an explicit terminal start', async () => {
    const args = ['--system-prompt', '--json', '--started-by', 'terminal'];
    await dispatchCli({ args, rawArgv: ['happier', ...args], terminalRuntime: null });
    expect(defaultHandlerSpy).toHaveBeenCalledWith(expect.objectContaining({ args }));
  });

  it('refuses a single unknown word in an interactive terminal', async () => {
    restoreTerminal();
    restoreTerminal = withTerminal(true);
    const output = captureConsoleText();
    try {
      await dispatchCli({ args: ['sessoin'], rawArgv: ['happier', 'sessoin'], terminalRuntime: null });

      expect(defaultHandlerSpy).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
      expect(output.text()).toMatch(/Unknown command.*sessoin/);
    } finally {
      output.restore();
    }
  });

  it.each([
    ['a bare interactive launch', [], true],
    ['a quoted prompt', ['explain these changes'], true],
    ['an explicit terminal start', ['info', '--started-by', 'terminal'], false],
    ['a prompt after the option terminator', ['--', 'hello'], true],
    ['a default Agent option', ['--system-prompt', 'hello'], true],
  ] as const)('starts the default Agent from %s', async (_name, args, interactive) => {
    restoreTerminal();
    restoreTerminal = withTerminal(interactive);

    await dispatchCli({ args: [...args], rawArgv: ['happier', ...args], terminalRuntime: null });

    expect(defaultHandlerSpy).toHaveBeenCalledWith(expect.objectContaining({ args }));
  });

  it('records the command name and omits prompts from startup debug logs on disk', async () => {
    vi.stubEnv('DEBUG', '1');
    vi.stubEnv('HAPPIER_LOG_LEVEL', undefined);
    const { Logger, bindProcessLogger } = await import('@/ui/logger');
    const directory = createTempDirSync('happier-cli-startup-log-');
    const log = new Logger({ logFilePath: join(directory, 'startup.log'), pruneCurrentProcessLogs: false });
    const restoreLogger = bindProcessLogger(log);
    const output = captureConsoleText();
    const exited = new Error('spawn exited');
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => { throw exited; });
    try {
      const prompt = 'private project details';
      // Invalid timeout usage stops spawn before any Account or Session work.
      const args = ['spawn', '--prompt', prompt, '--timeout', '1'];
      await expect(dispatchCli({
        args, rawArgv: ['node', '/fixture/happier', ...args], terminalRuntime: null,
      })).rejects.toBe(exited);
      expect(exit).toHaveBeenCalledWith(1);

      restoreTerminal();
      restoreTerminal = withTerminal(true);
      const positionalPrompt = 'another private message';
      await dispatchCli({ args: [positionalPrompt], rawArgv: ['happier', positionalPrompt], terminalRuntime: null });
      await vi.dynamicImportSettled();
      log.flushSync();
      const contents = readFileSync(log.logFilePath, 'utf8');
      expect(contents).not.toContain(prompt);
      expect(contents).not.toContain(positionalPrompt);
      expect(contents).not.toContain('--prompt');
      expect(contents).toMatch(/Starting happy CLI.*spawn/);
    } finally {
      output.restore();
      exit.mockRestore();
      restoreLogger();
      removeTempDirSync(directory);
    }
  });
});
