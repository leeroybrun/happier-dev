import { ChildProcess, spawn } from 'node:child_process';

import { expect, it, vi } from 'vitest';

import { focusWindowsConsoleWindow } from './windowsConsoleAttach';

vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawn: vi.fn(),
}));

it('delivers a parseable Add-Type here-string to PowerShell for the requested console PID', async () => {
  const pid = 43127;
  const child = new ChildProcess();
  const spawnMock = vi.mocked(spawn);
  spawnMock.mockReturnValueOnce(child);

  const pending = focusWindowsConsoleWindow({ pid });
  child.emit('exit', 0);
  await expect(pending).resolves.toBe(0);

  const [executable, args] = spawnMock.mock.lastCall ?? [];
  expect(executable).toBe('powershell.exe');
  const [mode, payload = ''] = args?.slice(-2) ?? [];
  const script = mode === '-EncodedCommand' ? Buffer.from(payload, 'base64').toString('utf16le') : payload;
  expect(script).toMatch(/Add-Type -TypeDefinition @"\r?\n[\s\S]*\r?\n"@(?:;|\r?\n)/);
  expect(script).toContain(`Get-Process -Id ${pid};`);
  expect(mode).toBe('-EncodedCommand');
});
