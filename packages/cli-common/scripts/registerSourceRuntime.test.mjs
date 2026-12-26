import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('registers the source runtime through Vitest SSR', async () => {
  await expect(import('../registerSourceRuntime.mjs')).resolves.toBeDefined();
});

it('loads source after a capture registers again with the same installed tsx', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-source-capture-'));
  try {
    const source = join(directory, 'source.cts');
    await writeFile(source, 'enum Value { Answer = 42 }; module.exports = Value.Answer;');
    const loader = new URL('../registerSourceRuntime.mjs', import.meta.url);
    const capturedLoader = new URL(loader);
    capturedLoader.search = 'capture=1';
    const env = { ...process.env, HAPPIER_STACK_TOOLING_PACKAGES: 'live' };
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--conditions=happier-source', '--import', loader.href, '--input-type=module', '-e',
      `await import(${JSON.stringify(capturedLoader.href)});
const { default: answer } = await import(${JSON.stringify(pathToFileURL(source).href)});
console.log(answer);`,
    ], { env });
    expect(stdout.trim()).toBe('42');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('loads the Home source migration entry with the inherited registrar', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-home-source-'));
  try {
    const entry = join(directory, 'entry.ts');
    await writeFile(entry, 'enum Value { Answer = 42 }; console.log(Value.Answer);');
    const loader = new URL('../registerSourceRuntime.mjs', import.meta.url);
    const server = new URL('../../../apps/server/', import.meta.url);
    const env = {
      ...process.env,
      HAPPIER_STACK_TOOLING_PACKAGES: 'live',
      NODE_OPTIONS: `--import=${loader.href}`,
    };
    const { stdout } = await promisify(execFile)(process.execPath, [
      fileURLToPath(new URL('scripts/runTsx.mjs', server)),
      '--tsconfig', fileURLToPath(new URL('tsconfig.exec.json', server)), entry,
    ], { env });
    expect(stdout.trim()).toBe('42');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('keeps application preloads out of the synchronous transform worker', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-source-preload-'));
  try {
    const source = join(directory, 'source.cts');
    const application = join(directory, 'application.cjs');
    const entry = join(directory, 'entry.cjs');
    await writeFile(source, 'enum Value { Answer = 42 }; module.exports = Value.Answer;');
    await writeFile(application, `
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { isMainThread } = require('node:worker_threads');
writeFileSync(join(__dirname, isMainThread ? 'application-preloaded' : 'unexpected-worker-preload'), '');
`);
    await writeFile(entry, `
const { equal } = require('node:assert/strict');
const nodeOptions = process.env.NODE_OPTIONS;
console.log('entry ready:', require('./source.cts'));
equal(process.env.NODE_OPTIONS, nodeOptions);
`);
    const loader = new URL('../registerSourceRuntime.mjs', import.meta.url);
    const env = {
      ...process.env,
      HAPPIER_STACK_TOOLING_PACKAGES: 'live',
      NODE_OPTIONS: `--require=${JSON.stringify(application)} --import=${loader.href}`,
    };
    delete env.ESBUILD_WORKER_THREADS;
    const { stdout } = await promisify(execFile)(process.execPath, [entry], { env });
    expect(stdout.trim()).toBe('entry ready: 42');
    const files = await readdir(directory);
    expect(files).toContain('application-preloaded');
    expect(files).not.toContain('unexpected-worker-preload');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
