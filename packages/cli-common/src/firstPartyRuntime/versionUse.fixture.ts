import { mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

/** A complete native observation of an idle payload root, with real shell and retention logic. */
export async function makeIdleVersionUseFixturePath(root: string): Promise<string> {
  const tools = join(root, 'version-use-tools');
  await mkdir(tools);
  await Promise.all([
    writeFile(join(tools, 'ps'), '#!/bin/sh\nprintf "%s\\n" "$(id -u) fixture-process"\n', { mode: 0o755 }),
    writeFile(join(tools, 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 }),
  ]);
  return [tools, process.env.PATH].filter(Boolean).join(delimiter);
}
