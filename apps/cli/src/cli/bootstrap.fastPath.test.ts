import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureConsoleText } from '@/testkit/logger/captureOutput';

const loadedHeavyModules = vi.hoisted(() => new Set<string>());

const {
  dispatchCliMock,
  initToolTraceIfEnabledMock,
  installAxiosProxySupportMock,
  maybeAutoUpdateNoticeMock,
  maybeReexecToRuntimeMock,
  parseCliArgsMock,
  loggerFatalMock,
  loggerDebugMock,
  handleSessionHostCliCommandMock,
  joinWindowsCustodyMock,
  ensureWindowsUtf8CodePageMock,
} = vi.hoisted(() => ({
  dispatchCliMock: vi.fn(async () => undefined),
  initToolTraceIfEnabledMock: vi.fn(),
  installAxiosProxySupportMock: vi.fn(),
  maybeAutoUpdateNoticeMock: vi.fn(),
  maybeReexecToRuntimeMock: vi.fn(async () => undefined),
  parseCliArgsMock: vi.fn((argv: string[]) => ({ args: argv, terminalRuntime: { mode: 'tmux' } })),
  loggerFatalMock: vi.fn(),
  loggerDebugMock: vi.fn(),
  handleSessionHostCliCommandMock: vi.fn(async () => undefined),
  joinWindowsCustodyMock: vi.fn(async () => null),
  ensureWindowsUtf8CodePageMock: vi.fn(),
}));

vi.mock('../configureZodLocale', () => {
  loadedHeavyModules.add('configureZodLocale');
  return {};
});

vi.mock('@/api/client/credentialAxios', () => {
  loadedHeavyModules.add('credentialAxios');
  return { default: {} };
});

vi.mock('@/utils/proxy/axiosProxy', () => {
  loadedHeavyModules.add('axiosProxy');
  return { installAxiosProxySupport: installAxiosProxySupportMock };
});

vi.mock('@/configuration', () => {
  loadedHeavyModules.add('configuration');
  return {
    configuration: {
      happyHomeDir: '/tmp/happier-bootstrap-test',
      publicReleaseRing: 'stable',
      organizationPolicy: { status: 'absent' },
    },
  };
});

vi.mock('@/ui/logger', () => {
  loadedHeavyModules.add('logger');
  return {
    logger: {
      debug: loggerDebugMock,
      fatal: loggerFatalMock,
    },
  };
});

vi.mock('@/agent/tools/trace/toolTrace', () => {
  loadedHeavyModules.add('toolTrace');
  return {
    initToolTraceIfEnabled: initToolTraceIfEnabledMock,
  };
});

vi.mock('@/subprocess/supervision/processCustody', () => {
  loadedHeavyModules.add('processCustody');
  return {
    joinCurrentWindowsSessionProcessCustody: joinWindowsCustodyMock,
  };
});

vi.mock('@/utils/platform/windows/ensureWindowsUtf8CodePage', () => {
  loadedHeavyModules.add('ensureWindowsUtf8CodePage');
  return {
    ensureWindowsUtf8CodePage: ensureWindowsUtf8CodePageMock,
  };
});

vi.mock('@/cli/runtime/update/runtimeReexec', () => ({
  maybeReexecToRuntime: maybeReexecToRuntimeMock,
}));

vi.mock('@/cli/runtime/update/autoUpdateNotice', () => ({
  maybeAutoUpdateNotice: maybeAutoUpdateNoticeMock,
}));

vi.mock('@/cli/parseArgs', () => {
  loadedHeavyModules.add('parseArgs');
  return {
    parseCliArgs: parseCliArgsMock,
  };
});

vi.mock('@/cli/dispatch', () => {
  loadedHeavyModules.add('dispatch');
  return {
    dispatchCli: dispatchCliMock,
  };
});

vi.mock('@/cli/commands/sessionHost', () => ({
  handleSessionHostCliCommand: handleSessionHostCliCommandMock,
}));

const cliEntryUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.ts')).href;

describe('CLI bootstrap fast-path import deferral', () => {
  const originalArgv = process.argv;
  const originalExitCode = process.exitCode;
  const originalToolTrace = process.env.HAPPIER_STACK_TOOL_TRACE;

  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = originalExitCode;
    if (originalToolTrace === undefined) delete process.env.HAPPIER_STACK_TOOL_TRACE;
    else process.env.HAPPIER_STACK_TOOL_TRACE = originalToolTrace;
    loadedHeavyModules.clear();
    dispatchCliMock.mockReset().mockResolvedValue(undefined);
    initToolTraceIfEnabledMock.mockReset();
    installAxiosProxySupportMock.mockReset();
    maybeAutoUpdateNoticeMock.mockReset();
    maybeReexecToRuntimeMock.mockReset().mockResolvedValue(undefined);
    parseCliArgsMock.mockReset().mockImplementation((argv: string[]) => ({ args: argv, terminalRuntime: { mode: 'tmux' } }));
    loggerFatalMock.mockReset();
    loggerDebugMock.mockClear();
    handleSessionHostCliCommandMock.mockClear();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    joinWindowsCustodyMock.mockReset().mockResolvedValue(null);
    ensureWindowsUtf8CodePageMock.mockReset();
    vi.resetModules();
  });

  it('keeps heavy modules out of bootstrap.ts top-level static imports', () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'bootstrap.ts'), 'utf8');
    const staticImports = [...source.matchAll(/^\s*import\s+(?!type\b)[\s\S]*?['"]([^'"]+)['"]\s*;/gm)].map((m) => m[1]);

    for (const forbidden of [
      '../configureZodLocale',
      '@/api/client/credentialAxios',
      '@/utils/proxy/axiosProxy',
      '@/configuration',
      '@/ui/logger',
      '@/agent/tools/trace/toolTrace',
      '@/subprocess/supervision/processCustody',
      '@/cli/dispatch',
      '@/cli/commandRegistry',
      '@/cli/parseArgs',
      '@happier-dev/cli-common/output',
    ]) {
      expect(staticImports).not.toContain(forbidden);
    }
  });

  it('keeps heavy table renderer and protocol schemas out of sessionListPresentation top-level imports', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'commands', 'session', 'sessionListPresentation.ts'),
      'utf8',
    );
    const staticImports = [...source.matchAll(/^\s*import\s+(?!type\b)[\s\S]*?['"]([^'"]+)['"]\s*;/gm)].map((m) => m[1]);
    expect(staticImports).not.toContain('@/ui/renderSessionListTable');
    expect(staticImports).not.toContain('@happier-dev/protocol/sessions/awareness/action');
    expect(staticImports).not.toContain('@happier-dev/protocol/sessions/control/listResult');
  });

  it('defers heavy modules when importing bootstrap.ts and skips unused modules on normal commands', async () => {
    delete process.env.HAPPIER_STACK_TOOL_TRACE;
    process.argv = ['node', '/repo/apps/cli/dist/index.mjs', 'session', 'list', '--json'];

    const { runCliBootstrap } = await import('./bootstrap');
    expect([...loadedHeavyModules]).toEqual([]);

    await runCliBootstrap(cliEntryUrl);

    expect(maybeReexecToRuntimeMock).toHaveBeenCalledOnce();
    expect(maybeAutoUpdateNoticeMock).toHaveBeenCalledOnce();
    expect(dispatchCliMock).toHaveBeenCalledWith(expect.objectContaining({
      args: ['session', 'list', '--json'],
      terminalRuntime: null,
    }));
    expect(loadedHeavyModules.has('configureZodLocale')).toBe(true);
    expect(loadedHeavyModules.has('dispatch')).toBe(true);
    expect(loadedHeavyModules.has('credentialAxios')).toBe(false);
    expect(loadedHeavyModules.has('axiosProxy')).toBe(false);
    expect(loadedHeavyModules.has('configuration')).toBe(false);
    expect(loadedHeavyModules.has('logger')).toBe(false);
    expect(loadedHeavyModules.has('toolTrace')).toBe(false);
    expect(loadedHeavyModules.has('parseArgs')).toBe(false);
    if (process.platform !== 'win32') {
      expect(loadedHeavyModules.has('processCustody')).toBe(false);
      expect(loadedHeavyModules.has('ensureWindowsUtf8CodePage')).toBe(false);
    }
  });

  it('dynamically loads parseArgs when terminal runtime flags are present', async () => {
    delete process.env.HAPPIER_STACK_TOOL_TRACE;
    process.argv = ['node', '/repo/apps/cli/dist/index.mjs', 'claude', '--happy-terminal-mode', 'tmux'];

    const { runCliBootstrap } = await import('./bootstrap');
    await runCliBootstrap(cliEntryUrl);

    expect(loadedHeavyModules.has('parseArgs')).toBe(true);
    expect(parseCliArgsMock).toHaveBeenCalledWith(['claude', '--happy-terminal-mode', 'tmux']);
    expect(dispatchCliMock).toHaveBeenCalledWith(expect.objectContaining({
      terminalRuntime: { mode: 'tmux' },
    }));
  });

  it('dynamically loads toolTrace only when HAPPIER_STACK_TOOL_TRACE is enabled', async () => {
    process.env.HAPPIER_STACK_TOOL_TRACE = '1';
    process.argv = ['node', '/repo/apps/cli/dist/index.mjs', 'session', 'list', '--json'];

    const { runCliBootstrap } = await import('./bootstrap');
    await runCliBootstrap(cliEntryUrl);

    expect(loadedHeavyModules.has('toolTrace')).toBe(true);
    expect(initToolTraceIfEnabledMock).toHaveBeenCalledOnce();
  });

  it('loads logger and formats fatal errors lazily when bootstrap fails', async () => {
    const boom = new Error('deferred failure');
    dispatchCliMock.mockRejectedValueOnce(boom);
    process.argv = ['node', '/repo/apps/cli/dist/index.mjs', 'session', 'list'];
    const output = captureConsoleText();

    try {
      const { runCliBootstrap } = await import('./bootstrap');
      await runCliBootstrap(cliEntryUrl);

      expect(loadedHeavyModules.has('logger')).toBe(true);
      expect(loggerFatalMock).toHaveBeenCalledWith(boom);
      expect(output.lines.join('\n')).toContain('deferred failure');
      expect(process.exitCode).toBe(1);
    } finally {
      output.restore();
    }
  });

  it('logs only the command name for the direct Session host', async () => {
    vi.stubEnv('DEBUG', '1');
    vi.stubEnv('HAPPIER_TOKEN', undefined);
    vi.stubEnv('HAPPIER_CLI_API_TOKEN_HANDOFF_V1', undefined);
    const tty = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
    Object.defineProperty(process.stderr, 'isTTY', { configurable: true, value: false });
    process.argv = ['node', '/fixture/private-path/index.mjs', 'session-host'];

    const { runCliBootstrap } = await import('./bootstrap');
    try {
      await runCliBootstrap(cliEntryUrl);
    } finally {
      if (tty) Object.defineProperty(process.stderr, 'isTTY', tty);
      else Reflect.deleteProperty(process.stderr, 'isTTY');
    }

    expect(handleSessionHostCliCommandMock).toHaveBeenCalledOnce();
    expect(loggerDebugMock.mock.calls.flat().join(' ')).not.toContain('private-path');
    expect(loggerDebugMock.mock.calls.flat().join(' ')).toMatch(/Starting happy CLI.*session-host/);
  });
});
