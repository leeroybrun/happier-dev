import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { reloadConfiguration } from '@/configuration';
import { withCodexEngine } from './codex';
import { startRun } from './host';

const disk = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  return { opened: [] as string[], writeDelayMs: 0, checkpointProbe: new AsyncLocalStorage<true>() };
});

// The real files, counted at the disk. A protected write can be made as slow as it is on Windows.
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, open: async (...args: Parameters<typeof actual.open>) => {
    const path = String(args[0]);
    if (!disk.checkpointProbe.getStore()) disk.opened.push(path);
    if (disk.writeDelayMs && basename(path).startsWith('state-')) await new Promise(resolve => setTimeout(resolve, disk.writeDelayMs));
    return actual.open(...args);
  } };
});
// Isolate only the OS-user startup lock of the Codex client.
vi.mock('node:os', async importOriginal => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, userInfo: () => ({ ...actual.userInfo(), homedir: process.env.TMPDIR || actual.userInfo().homedir }) };
});

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'happier-run-access-'));
  vi.stubEnv('HAPPIER_HOME_DIR', home);
  reloadConfiguration();
  disk.opened.length = 0;
});
afterEach(() => {
  disk.writeDelayMs = 0;
  vi.unstubAllEnvs();
  reloadConfiguration();
  rmSync(home, { recursive: true, force: true });
});

const count = (prefix: string, kind: 'read' | 'write') => disk.opened
  .filter(path => basename(path).startsWith(prefix) && path.endsWith('.tmp') === (kind === 'write')).length;

it.each([
  // Seven checkpoints differ. While one is being written, the later ones become a single write.
  { disk: 'a fast disk', writeDelayMs: 0, stateWrites: 7 },
  { disk: 'slow protected writes', writeDelayMs: 150, stateWrites: 6 },
])('a background Run with one message reads neither its key nor its own state back, on $disk', async ({ writeDelayMs, stateWrites }) => {
  disk.writeDelayMs = writeDelayMs;
  await withCodexEngine(async engine => {
    const conversation = await startRun(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1), { timeout: 5_000 });
      await engine.vendor.say('Hello');
      await engine.vendor.finishTurn();
      expect((await conversation.outcome()).status).toBe('completed');
      // Verify the retained answer without attributing this explicit observation to the host.
      const { readRetainedExecutionRunRecord } = await import('@/daemon/executionRunRegistry');
      const runId = JSON.parse(conversation.shown())[1].runId;
      await disk.checkpointProbe.run(true, () => vi.waitFor(async () => {
        expect((await readRetainedExecutionRunRecord(runId))?.state.summary).toBe('Hello');
      }, { timeout: 5_000 }));
      // The first use of a Home creates its key.
      expect(count('device-local-secret-key', 'write') + count('device-local-secret-key', 'read')).toBe(1);
      expect(count('state-', 'read')).toBe(0);
      expect(count('state-', 'write')).toBeLessThanOrEqual(stateWrites);
    } finally { await conversation.dispose(); }
  });
});
