import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

import YAML from 'yaml';

const root = new URL('../../', import.meta.url);
const sharedCommands = JSON.parse(execFileSync(process.execPath, [
  '--experimental-strip-types',
  '--input-type=module',
  '-e',
  `import { SHARED_PACKAGE_TEST_COMMANDS } from ${JSON.stringify(new URL('../testing/runSharedPackageTests.ts', import.meta.url).href)}; process.stdout.write(JSON.stringify(SHARED_PACKAGE_TEST_COMMANDS));`,
], { encoding: 'utf8' }));
const checkoutAction = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const setupBunAction = 'oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6';

test('every CI and release Bun setup consumes the canonical provisioning version file', async () => {
  for (const file of await readdir(new URL('.github/workflows/', root))) {
    if (!/\.ya?ml$/.test(file)) continue;
    const workflow = YAML.parse(await readFile(new URL(`.github/workflows/${file}`, root), 'utf8'));
    for (const job of Object.values(workflow?.jobs ?? {})) {
      for (const step of job.steps ?? []) {
        if (!String(step.uses ?? '').startsWith('oven-sh/setup-bun@')) continue;
        assert.equal(step.uses, setupBunAction, file);
        assert.equal(step.with?.['bun-version-file'], 'apps/stack/scripts/provision/.bun-version', file);
        assert.equal(step.with?.['bun-version'], undefined, file);
      }
    }
  }
});
const stableDiscovery = Object.freeze({
  repository: 'happier-dev/happier',
  discoveryRef: 'cli-stable',
  path: '.ci/released-cli-stable',
});

test('root scripts own the shared workspace unit lane consumed by CI', async () => {
  const packageJson = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  const workflow = YAML.parse(await readFile(new URL('.github/workflows/tests.yml', root), 'utf8'));
  const sharedScript = String(packageJson?.scripts?.['test:shared-packages:local'] ?? '');
  const sharedJob = workflow?.jobs?.['shared-packages-unit'];
  const commands = (sharedJob?.steps ?? []).map((step) => String(step?.run ?? '')).join('\n');

  assert.ok(
    sharedJob?.['timeout-minutes'] >= 45,
    'the complete shared-package sweep measured 18m27s locally, so its hosted budget must include setup and runner variance',
  );
  const parts = sharedJob.strategy.matrix.part;
  const steps = sharedJob.steps;
  assert.ok(parts.length > 1);
  assert.deepEqual(parts, Array.from({ length: parts.length }, (_, index) => index + 1));
  assert.equal(sharedJob.strategy['fail-fast'], false);
  assert.equal(sharedJob.name, 'Shared Package Unit Tests / part ${{ matrix.part }}/' + parts.length);
  assert.ok(steps.some((step) =>
    step.run === 'pnpm run test:shared-packages --mode ci --part=${{ matrix.part }}/' + parts.length));
  for (const step of steps.slice(1)) assert.match(step.if ?? '', /^\$\{\{ !cancelled\(\)(?: && .*?)? \}\}$/);
  for (const command of [
    'pnpm run check:public-sdk:finite',
    'pnpm --filter @happier-dev/tests run test:plugin-platform:source',
  ]) {
    const matches = steps.filter((step) => step.run === command);
    assert.equal(matches.length, 1, command);
    assert.equal(matches[0].if, '${{ !cancelled() && matrix.part == 1 }}', command);
  }
  assert.equal(packageJson.scripts['test:shared-packages'], 'apps/stack/bin/hstack-exec --script=test:shared-packages:local');
  assert.equal(sharedScript, 'node --experimental-strip-types scripts/testing/runSharedPackageTests.ts');
  for (const workspace of [
    '@happier-dev/desktop',
    '@happier-dev/desktop-native',
    '@happier-dev/iroh-native',
    '@happier-dev/peer-transport',
    '@happier-dev/release-runtime',
    '@happier-dev/session-core',
    '@happier-dev/protocol',
    '@happier-dev/website',
  ]) {
    assert.ok(sharedCommands.some(({ args }) =>
      args[0] === '--filter' && args[1] === workspace && args[2] === '--silent' && args[3] === 'run' && args[4] === 'test'), `${workspace} must run through the canonical shared owner`);
  }
  assert.ok(sharedCommands.some(({ args }) =>
    args[0] === '--filter' && args[1] === '@happier-dev/tests' && args[2] === '--silent' && args[3] === 'run' && args[4] === 'test:scripts:self'));
  assert.doesNotMatch(commands, /pnpm[^\n]*test:shared-packages:local/);
  assert.doesNotMatch(commands, /pnpm --filter privacy-kit run test\n/,
    'the workflow must consume the root-owned list instead of maintaining a second package list');
});

test('shared package CI materializes the current stable agent discovery baseline for website claims', async () => {
  const workflow = YAML.parse(await readFile(new URL('.github/workflows/tests.yml', root), 'utf8'));
  const sharedJob = workflow?.jobs?.['shared-packages-unit'];
  const steps = sharedJob?.steps ?? [];
  const baselineCheckouts = steps.filter((step) => step?.with?.repository === stableDiscovery.repository);
  const baselineCheckout = baselineCheckouts[0];
  const bunSetup = steps.find((step) => String(step?.name ?? '').includes('Setup Bun'));
  const sharedPackageRun = steps.find((step) => String(step?.run ?? '').includes('test:shared-packages --mode ci'));

  assert.equal(sharedJob?.permissions?.contents, 'read');
  assert.equal(baselineCheckouts.length, 1, 'the shared-package job must materialize the released baseline once');
  assert.match(String(baselineCheckout?.name ?? ''), /stable discovery/i);
  assert.equal(baselineCheckout?.uses, checkoutAction);
  assert.equal(baselineCheckout?.with?.repository, stableDiscovery.repository);
  assert.equal(baselineCheckout?.with?.ref, stableDiscovery.discoveryRef);
  assert.doesNotMatch(String(baselineCheckout?.with?.ref ?? ''), /^[0-9a-f]{40}$/i);
  assert.doesNotMatch(String(baselineCheckout?.with?.ref ?? ''), /^cli-v\d/i);
  assert.equal(baselineCheckout?.with?.path, stableDiscovery.path);
  assert.doesNotMatch(String(baselineCheckout?.with?.path ?? ''), /(?:cli-v\d|[0-9a-f]{40})/i);
  assert.equal(baselineCheckout?.with?.['persist-credentials'], false);
  assert.match(String(baselineCheckout?.with?.['sparse-checkout'] ?? ''), /packages\/agents\/src/);
  assert.equal(bunSetup?.uses, setupBunAction);
  assert.equal(bunSetup?.with?.['bun-version-file'], 'apps/stack/scripts/provision/.bun-version');
  assert.equal(bunSetup?.with?.['bun-version'], undefined);
  assert.equal(
    sharedPackageRun?.env?.HAPPIER_SHIPPED_TREE,
    `\${{ github.workspace }}/${stableDiscovery.path}`,
  );
  assert.ok(
    steps.indexOf(baselineCheckout) < steps.indexOf(sharedPackageRun),
    'the released source must exist before the aggregate starts its website command',
  );
  assert.ok(
    steps.indexOf(bunSetup) < steps.indexOf(sharedPackageRun),
    'Bun must exist before the aggregate starts its privacy-kit runtime command',
  );
});
