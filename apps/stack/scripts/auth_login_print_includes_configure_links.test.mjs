import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAuthStackFixture, getStackRootFromMeta, hstackBinPath, runNodeCapture } from './testkit/auth_testkit.mjs';
import { ensureMinimalMonorepoLayout } from './testkit/core/minimal_monorepo_layout.mjs';
import { writeStubHappierCliFiles } from './testkit/core/stub_happier_cli_files.mjs';

const BASE_ENV_LINES = [
  'HAPPIER_STACK_STACK=main',
  'HAPPIER_STACK_SERVER_PORT=4102',
  'HAPPIER_STACK_TAILSCALE_PREFER_PUBLIC_URL=0',
  'HAPPIER_STACK_TAILSCALE_SERVE=0',
];

async function buildPrintAuthEnv(fixture, extraEnv) {
  const monoRoot = join(fixture.tmpDir, 'happier');
  await ensureMinimalMonorepoLayout(monoRoot);
  await writeStubHappierCliFiles(monoRoot, { distIndexScript: 'export {};\n', binHappierScript: 'export {};\n' });
  // The printed command needs an entrypoint without building the checkout's CLI.
  return fixture.buildEnv({ HAPPIER_STACK_REPO_DIR: monoRoot, HAPPIER_STACK_RUNTIME_MODE: 'source', ...extraEnv });
}

async function runAuthLoginPrintJson({ rootDir, prefix, stackEnvLines, extraEnv = {}, args = [] }) {
  const fixture = await createAuthStackFixture({
    prefix,
    stackEnvLines,
  });
  try {
    const env = await buildPrintAuthEnv(fixture, extraEnv);
    const res = await runNodeCapture(
      [hstackBinPath(rootDir), 'auth', 'login', '--print', '--no-open', '--json', ...args],
      { cwd: rootDir, env }
    );
    assert.equal(res.code, 0, `expected exit 0, got ${res.code}\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    return JSON.parse(res.stdout.trim());
  } finally {
    await fixture.cleanup();
  }
}

test('hstack auth login --print --json includes configure-server links and public server URL env export', async () => {
  const rootDir = getStackRootFromMeta(import.meta.url);
  const parsed = await runAuthLoginPrintJson({
    rootDir,
    prefix: 'hstack-auth-links-',
    stackEnvLines: BASE_ENV_LINES,
  });

  assert.equal(parsed.internalServerUrl, 'http://127.0.0.1:4102');
  assert.equal(parsed.publicServerUrl, 'http://localhost:4102');
  assert.equal(parsed.webappUrl, 'http://localhost:4102');
  assert.match(parsed.cmd, /HAPPIER_PUBLIC_SERVER_URL="http:\/\/localhost:4102"/);

  assert.ok(parsed.configureServer, 'expected configureServer field');
  const configureUrl = new URL(parsed.configureServer.webUrl);
  assert.equal(configureUrl.origin, 'http://localhost:4102');
  assert.equal(configureUrl.pathname, '/');
  assert.equal(configureUrl.searchParams.get('server'), parsed.publicServerUrl);
  assert.equal(
    parsed.configureServer.mobileUrl,
    `happier://server`
  );
});

test('hstack stack auth login --print --json keeps the stable stack scope when a matching settings alias exists', async () => {
  const rootDir = getStackRootFromMeta(import.meta.url);
  // QA names select the real source-bundle producer. This case exercises server scope.
  const stackName = 'external-mcp-fixture';
  const fixture = await createAuthStackFixture({
    prefix: 'hstack-auth-canonical-server-id-',
    stackName,
    stackEnvLines: [
      `HAPPIER_STACK_STACK=${stackName}`,
      'HAPPIER_STACK_SERVER_PORT=4102',
      'HAPPIER_STACK_TAILSCALE_PREFER_PUBLIC_URL=0',
      'HAPPIER_STACK_TAILSCALE_SERVE=0',
    ],
  });

  try {
    const env = await buildPrintAuthEnv(fixture);
    const cliHomeDir = join(fixture.storageDir, stackName, 'cli');
    const canonicalServerId = 'stack-external-mcp';
    await mkdir(cliHomeDir, { recursive: true });
    await writeFile(
      join(cliHomeDir, 'settings.json'),
      JSON.stringify(
        {
          schemaVersion: 6,
          activeServerId: canonicalServerId,
          servers: {
            [canonicalServerId]: {
              id: canonicalServerId,
              name: canonicalServerId,
              serverUrl: 'http://127.0.0.1:4102',
              webappUrl: `http://happier-${stackName}.localhost:4102`,
              createdAt: 1,
              updatedAt: 1,
              lastUsedAt: 1,
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf-8',
    );

    const res = await runNodeCapture(
      [hstackBinPath(rootDir), 'stack', 'auth', stackName, 'login', '--print', '--no-open', '--json'],
      { cwd: rootDir, env }
    );
    assert.equal(res.code, 0, `expected exit 0, got ${res.code}\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);

    const parsed = JSON.parse(res.stdout.trim());
    assert.match(parsed.cmd, /HAPPIER_ACTIVE_SERVER_ID="stack_external-mcp-fixture__id_default"/);
    assert.doesNotMatch(parsed.cmd, /HAPPIER_ACTIVE_SERVER_ID="stack-external-mcp"/);
  } finally {
    await fixture.cleanup();
  }
});

test('hstack auth login --print --json webapp precedence variants', async (t) => {
  const rootDir = getStackRootFromMeta(import.meta.url);
  const matrix = [
    {
      name: '--webapp-url overrides computed webappUrl',
      prefix: 'hstack-auth-webapp-url-',
      stackEnvLines: BASE_ENV_LINES,
      args: ['--webapp-url=http://example.test:1234'],
      assertParsed(parsed) {
        assert.equal(parsed.webappUrl, 'http://example.test:1234');
        assert.match(parsed.cmd, /HAPPIER_WEBAPP_URL="http:\/\/example\.test:1234"/);
      },
    },
    {
      name: '--webapp=hosted uses the preferred hosted client',
      prefix: 'hstack-auth-webapp-hosted-',
      stackEnvLines: BASE_ENV_LINES,
      args: ['--webapp=hosted'],
      assertParsed(parsed) {
        assert.equal(parsed.webappUrl, 'https://cloud.happier.dev');
      },
    },
    {
      name: '--webapp=public overrides stack-env hosted webapp',
      prefix: 'hstack-auth-webapp-public-',
      stackEnvLines: [...BASE_ENV_LINES, 'HAPPIER_WEBAPP_URL=https://app.happier.dev'],
      args: ['--webapp=public'],
      assertParsed(parsed) {
        assert.equal(parsed.webappUrl, 'http://localhost:4102');
      },
    },
    {
      name: 'main stack ignores global HAPPIER_WEBAPP_URL when stack env does not define it',
      prefix: 'hstack-auth-main-webapp-',
      stackEnvLines: ['HAPPIER_STACK_STACK=main', 'HAPPIER_STACK_TAILSCALE_PREFER_PUBLIC_URL=0', 'HAPPIER_STACK_TAILSCALE_SERVE=0'],
      extraEnv: { HAPPIER_WEBAPP_URL: 'https://app.happier.dev' },
      assertParsed(parsed) {
        assert.ok(parsed.webappUrl, 'expected webappUrl in output');
        assert.notEqual(parsed.webappUrl, 'https://app.happier.dev');
      },
    },
    {
      name: 'auto mode in tty falls back to the server webapp when Expo is not running',
      prefix: 'hstack-auth-webapp-auto-tty-server-',
      stackEnvLines: BASE_ENV_LINES,
      extraEnv: { HAPPIER_STACK_TEST_TTY: '1' },
      assertParsed(parsed) {
        assert.equal(parsed.webappUrl, 'http://localhost:4102');
        assert.equal(parsed.webappUrlSource, 'server');
      },
    },
  ];

  for (const scenario of matrix) {
    await t.test(scenario.name, async () => {
      const parsed = await runAuthLoginPrintJson({
        rootDir,
        prefix: scenario.prefix,
        stackEnvLines: scenario.stackEnvLines,
        extraEnv: scenario.extraEnv,
        args: scenario.args,
      });
      scenario.assertParsed(parsed);
    });
  }
});
