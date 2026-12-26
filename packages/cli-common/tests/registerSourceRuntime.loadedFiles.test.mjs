import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoDir = await realpath(fileURLToPath(new URL('../../../', import.meta.url)));
const loader = pathToFileURL(join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs')).href;
const helper = join(repoDir, 'apps/server/sources/utils/runtime/uptime.ts');
const inWorker = join(repoDir, 'apps/server/sources/utils/runtime/isBunRuntime.ts');

test('a source Home reports the checkout files it and its Workers load', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loaded-files-'));
  try {
    const list = join(root, 'loaded.txt');
    const preload = join(root, 'worker.mjs');
    await writeFile(preload, `import { Worker, isMainThread } from 'node:worker_threads';
if (isMainThread) await new Promise((done, fail) => new Worker(${JSON.stringify(inWorker)}).on('error', fail).on('exit', done));\n`);
    const run = entry => execFileSync(process.execPath, ['--conditions=happier-source', '--import', loader,
      '--import', pathToFileURL(preload).href, entry],
    { env: { ...process.env, HAPPIER_SOURCE_RUNTIME_LOADED_FILES: list }, stdio: 'pipe' });
    run(helper);
    const files = new Set((await readFile(list, 'utf8')).trim().split('\n'));
    assert.equal(files.has(helper), true);
    assert.equal(files.has(inWorker), true);
    assert.equal([...files].some(path => path.includes('/node_modules/')), false);

    // Tools a daemon's agents start inherit the variable; what they load says nothing about the daemon.
    const tool = join(root, 'tool.mjs');
    await writeFile(tool, `await import(${JSON.stringify(pathToFileURL(helper).href)});\n`);
    await rm(list);
    run(tool);
    await assert.rejects(readFile(list), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a direct source Session host adds its runtime modules to its Computer load list', async () => {
  const root = await mkdtemp(join(tmpdir(), 'loaded-files-'));
  try {
    const list = join(root, 'loaded.txt');
    const preload = join(root, 'session-host.mjs');
    const runtime = join(repoDir, 'apps/cli/src/agent/runtime/session/loop/runHostSessionRuntime.ts');
    await writeFile(preload, `import ${JSON.stringify(pathToFileURL(runtime).href)}; process.exit(0);`);
    execFileSync(process.execPath, ['--conditions=happier-source', '--import', loader,
      '--import', pathToFileURL(preload).href, join(repoDir, 'apps/cli/src/index.ts'), 'session-host'],
    { env: { ...process.env, HAPPIER_SOURCE_RUNTIME_LOADED_FILES: list }, stdio: 'pipe' });
    const files = new Set((await readFile(list, 'utf8')).trim().split('\n'));
    assert.equal(files.has(runtime), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
