// @happier-test-preparation source
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createTempFixture } from '../testkit/core/temp_fixture.mjs';
import { computersLoadChange } from './app-seat-computers.mjs';

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

test('a seat restarts its computers only for a change they load', async t => {
  const fixture = await createTempFixture(t, { prefix: 'app-seat-computers-' });
  const loadChange = (...changed) => computersLoadChange({ repoDir, stackBaseDir: fixture.root, changed });
  assert.equal(await loadChange('apps/cli/src/index.ts'), true, 'no list yet: the computer restarts');
  const list = fixture.path('cache/direct-source-loaded/daemon/direct-1.txt');
  await mkdir(dirname(list), { recursive: true });
  await writeFile(list, `${join(repoDir, 'apps/cli/src/index.ts')}\n`);
  assert.equal(await loadChange('apps/cli/src/index.ts'), true);
  assert.equal(await loadChange('apps/cli/native/processcustody/main.go'), true);
  assert.equal(await loadChange('packages/iroh-native/rust/happier-session-holder/src/main.rs'), true);
  assert.equal(await loadChange('packages/iroh-native/scripts/build-node-addon.mjs'), true);
  assert.equal(await loadChange('apps/server/sources/main.light.ts', 'apps/ui/sources/app/index.tsx', 'docs/testing.md'), false);
  assert.equal(await loadChange('apps/cli/src/index.test.ts', 'apps/cli/src/ui/logger.ts'), false, 'not loaded by it');
});
