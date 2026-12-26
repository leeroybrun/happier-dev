import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const { spawnSyncMock, state } = vi.hoisted(() => ({ spawnSyncMock: vi.fn(), state: { home: '' } }));
// These are the local OS boundaries; relay discovery and scheduled-task parsing stay real.
vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(), spawnSync: spawnSyncMock,
}));
vi.mock('node:os', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:os')>(), homedir: () => state.home,
}));

import { createRelayHostEngine } from './relayHostEngine';

describe('local Windows relay status consoles', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  afterEach(() => {
    Object.defineProperty(process, 'platform', platform);
    spawnSyncMock.mockReset();
  });

  it('asks the scheduler tool only when PowerShell gave no answer, and keeps both hidden', async () => {
    state.home = await mkdtemp(join(tmpdir(), 'happier-relay-console-'));
    try {
      Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' });
      let powerShellAnswers = true;
      spawnSyncMock.mockImplementation((command: string) => (command === 'powershell.exe' && powerShellAnswers
        ? { status: 0, stdout: '{"exists":false,"enabled":false,"active":false}', stderr: '' }
        : { status: 1, stdout: '', stderr: '' }));
      const unavailableRemote = async (): Promise<never> => { throw new Error('remote operation was not requested'); };
      const engine = createRelayHostEngine({
        resolveRemoteReleaseTarget: unavailableRemote, runRemoteText: unavailableRemote,
        copyLocalDirectoryToRemote: unavailableRemote, installRemoteComponent: unavailableRemote,
      });
      for (const answers of [true, false]) {
        powerShellAnswers = answers;
        spawnSyncMock.mockClear();
        expect(await engine.readStatus({ target: { kind: 'local' }, channel: 'stable', mode: 'user' })).toMatchObject({
          installed: false, service: { enabled: null, active: null },
        });
        expect(spawnSyncMock.mock.calls.some(([command]) => command === 'powershell.exe')).toBe(true);
        expect(spawnSyncMock.mock.calls.some(([command]) => command === 'schtasks')).toBe(!answers);
        for (const [, , options] of spawnSyncMock.mock.calls) expect(options.windowsHide).toBe(true);
      }
    } finally {
      await rm(state.home, { recursive: true, force: true });
    }
  });
});
