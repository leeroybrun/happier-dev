import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function provisionRelayHostServiceCommands(fixtureRoot: string): Promise<string> {
  const bin = join(fixtureRoot, 'bin');
  await mkdir(bin, { recursive: true });
  for (const command of ['systemctl', 'launchctl', 'schtasks.exe', 'powershell.exe']) {
    // The test intercepts the subprocess. These entries supply command discovery.
    await writeFile(join(bin, command), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return bin;
}
