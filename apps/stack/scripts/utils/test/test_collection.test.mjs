import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { createTempFixture } from '../../testkit/core/temp_fixture.mjs';

import {
  collectStackIntegrationTestFiles,
  collectStackIntegrationTestFilesFromDirs,
  collectStackUnitTestFiles,
} from './test_collection.mjs';

test('explicit files select only existing files of their kind and never fall back to discovery', async (t) => {
  const fixture = await createTempFixture(t);
  await mkdir(fixture.path('scripts'));
  await mkdir(fixture.path('tests'));
  for (const file of ['scripts/first.test.mjs', 'tests/second.test.mjs', 'tests/unselected.test.mjs', 'tests/flow.integration.test.mjs', 'tests/flow.real.integration.test.mjs', 'outside.test.mjs']) {
    await writeFile(fixture.path(file), '');
  }
  const entry = pathToFileURL(fixture.path('scripts/test_ci.mjs')).href;
  const selected = await collectStackUnitTestFiles(entry, {
    args: ['--', 'tests/second.test.mjs', fixture.path('scripts/first.test.mjs'), 'tests/second.test.mjs'],
    cwd: fixture.root,
  });
  assert.deepEqual(selected.testFiles, [fixture.path('tests/second.test.mjs'), fixture.path('scripts/first.test.mjs')]);
  for (const file of ['tests/missing.test.mjs', 'tests/flow.integration.test.mjs', 'outside.test.mjs', 'tests', '--unknown']) {
    await assert.rejects(collectStackUnitTestFiles(entry, { args: [file], cwd: fixture.root }), undefined, file);
  }
  const named = await collectStackIntegrationTestFiles(entry, { args: ['tests/flow.integration.test.mjs'], cwd: fixture.root });
  assert.deepEqual(named.testFiles, [fixture.path('tests/flow.integration.test.mjs')]);
  await assert.rejects(collectStackIntegrationTestFiles(entry, { args: ['tests/second.test.mjs'], cwd: fixture.root }), /integration test file/);
  const full = await collectStackUnitTestFiles(entry);
  assert.deepEqual(full.testFiles, [fixture.path('scripts/first.test.mjs'), fixture.path('tests/second.test.mjs'), fixture.path('tests/unselected.test.mjs')]);
});

test('collectStackIntegrationTestFilesFromDirs collects scripts and tests using integration suffix rules', async (t) => {
  const fixture = await createTempFixture(t);
  await mkdir(fixture.path('scripts', 'nested'), { recursive: true });
  await mkdir(fixture.path('tests'));
  for (const file of [
    'scripts/nested/flow.integration.test.mjs',
    'scripts/real.real.integration.test.mjs',
    'tests/flow.integration.test.mjs',
    'tests/real.real.integration.test.mjs',
    'scripts/unit.test.mjs',
    'tests/unit.test.mjs',
    'tests/not-a-test.mjs',
  ]) await writeFile(fixture.path(file), '');
  const files = await collectStackIntegrationTestFilesFromDirs({
    scriptsDir: fixture.path('scripts'),
    testsDir: fixture.path('tests'),
  });
  assert.deepEqual(files, [
    fixture.path('scripts/nested/flow.integration.test.mjs'),
    fixture.path('scripts/real.real.integration.test.mjs'),
    fixture.path('tests/flow.integration.test.mjs'),
    fixture.path('tests/real.real.integration.test.mjs'),
  ]);
});

test('Stack unit and integration shards each cover their full inventory exactly once', async (t) => {
  const fixture = await createTempFixture(t);
  await mkdir(fixture.path('scripts'));
  await mkdir(fixture.path('tests'));
  for (const dir of ['scripts', 'tests']) {
    for (const suffix of ['test.mjs', 'integration.test.mjs', 'real.integration.test.mjs']) {
      for (const name of ['alpha', 'beta', 'gamma']) {
        await writeFile(fixture.path(dir, `${name}.${suffix}`), '');
      }
    }
  }

  for (const collect of [collectStackUnitTestFiles, collectStackIntegrationTestFiles]) {
    const entry = pathToFileURL(fixture.path('scripts/test_ci.mjs')).href;
    const full = (await collect(entry)).testFiles;
    const shards = [];
    for (const part of [1, 2, 3, 4]) {
      const { testFiles } = await collect(entry, { args: [`--shard=${part}/4`] });
      assert.ok(testFiles.length > 0);
      shards.push(...testFiles);
    }
    assert.deepEqual(shards.sort(), [...full].sort());
    await assert.rejects(collect(entry, { args: ['--shard=5/4'] }), /shard/i);
    await assert.rejects(collect(entry, { args: ['--shard=1/4', '--shard=2/4'] }), /shard/i);
  }
});
