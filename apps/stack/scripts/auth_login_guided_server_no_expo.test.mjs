// @happier-test-preparation source-condition
import test from 'node:test';
import { sanitizeStackTestRunnerEnv } from './utils/test/test_env.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { authScriptPath, runNodeCapture } from './testkit/auth_testkit.mjs';
import { ensureMinimalMonorepoLayout } from './testkit/core/minimal_monorepo_layout.mjs';
import { writeRuntimeSnapshotLayout } from './testkit/core/runtime_snapshot_layout.mjs';
import { writeStubHappierCliFiles } from './testkit/core/stub_happier_cli_files.mjs';
import { getExpoStatePaths, writePidState } from './utils/expo/expo.mjs';
import { resolveStackCredentialPaths } from './utils/auth/credentials_paths.mjs';
import { applyStackActiveServerScopeEnv } from './utils/auth/stable_scope_id.mjs';
import { resolveCliHomeDirForIdentity } from './utils/stack/cli_identities.mjs';
import {
  assertExpoWebappBundlesOrThrow,
  resolveBestExpoWebappUrlForAuth,
  resolveStackWebappTargetForAuth,
} from './utils/auth/stack_guided_login.mjs';
import { prepareGuidedLoginWebapp } from './utils/auth/orchestrated_stack_auth_flow.mjs';
import { withPatchedProcessEnv } from './testkit/core/env_scope.mjs';
import { resolveStackRuntimeLaunchContext } from './runtime/launch/resolveStackRuntimeLaunchContext.mjs';

test('guided login requests pairing from a configured Home before the named Stack starts', async (t) => {
  const publicHome = 'https://public-home.example.test';
  const requests = [];
  const fixture = await buildGuidedNoExpoFixture({
    stackName: 'external-home-auth',
    includeSourceCli: false,
    successfulLoginWritesCredentials: false,
    onAuthRequest: ({ req, res }) => {
      requests.push({ method: req.method, publicHome: req.headers['x-test-public-home'] });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ approvalUrl: `${publicHome}/approve` }));
    },
  });
  t.after(() => fixture.cleanup());
  const homeUrl = `http://127.0.0.1:${fixture.port}`;
  const localPort = await reserveUnusedPort();
  const envPath = fixture.env.HAPPIER_STACK_ENV_FILE;
  const stackEnv = (await readFile(envPath, 'utf8')).replace(
    `HAPPIER_STACK_SERVER_PORT=${fixture.port}`, `HAPPIER_STACK_SERVER_PORT=${localPort}`,
  );
  await writeFile(envPath, `${stackEnv}HAPPIER_SERVER_URL=${homeUrl}\nHAPPIER_PUBLIC_SERVER_URL=${publicHome}\n`);
  await rm(fixture.env.HAPPIER_STACK_RUNTIME_STATE_PATH);
  // The CLI is the process boundary. Stop after requesting pairing, before approval.
  const cli = `
    const response = await fetch(process.env.HAPPIER_SERVER_URL + '/v1/auth/request', {
      method: 'POST', headers: { 'x-test-public-home': process.env.HAPPIER_PUBLIC_SERVER_URL },
    });
    console.log((await response.json()).approvalUrl);
  `;
  await writeStubHappierCliFiles(fixture.env.HAPPIER_STACK_REPO_DIR, {
    distIndexScript: cli, binHappierScript: cli,
  });
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const login = await runNodeCapture([authScriptPath(rootDir), 'login', '--method=mobile', '--no-open'], {
    cwd: rootDir,
    env: { ...fixture.env, HAPPIER_STACK_SERVER_PORT: String(localPort), HAPPIER_STACK_TEST_TTY: '0' },
  });
  assert.deepEqual(requests, [{ method: 'POST', publicHome }], login.stderr);
  assert.ok(login.stdout.includes(`${publicHome}/approve`), login.stdout);
  assert.notEqual(login.code, 0, 'an unapproved request must not report completed login');
});

async function createHealthyServer({
  rootBody = 'ok',
  rootContentType = 'text/plain',
  onHealthRequest = null,
  onProfileRequest = null,
  onAuthRequest = null,
} = {}) {
  const server = createServer((req, res) => {
    if (req.url === '/v1/auth/request' && onAuthRequest) {
      onAuthRequest({ req, res });
      return;
    }
    if (req.url === '/v1/account/profile') {
      if (typeof onProfileRequest === 'function') {
        onProfileRequest({ req, res, server });
        return;
      }
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ account: { id: 'acct_test' } }));
      return;
    }
    if (req.url === '/health') {
      if (typeof onHealthRequest === 'function') {
        onHealthRequest({ req, res, server });
        return;
      }
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ status: 'ok', service: 'happier-server' }));
      return;
    }
    res.statusCode = 200;
    res.setHeader('content-type', rootContentType);
    res.end(rootBody);
  });
  await new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const port = server.address()?.port;
  assert.ok(Number.isFinite(port) && port > 0, `expected listening port, got ${String(port)}`);
  return { server, port };
}

async function reserveUnusedPort() {
  const server = createServer((_, res) => {
    res.statusCode = 204;
    res.end();
  });
  await new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const port = server.address()?.port;
  assert.ok(Number.isFinite(port) && port > 0, `expected reserved port, got ${String(port)}`);
  await new Promise((resolvePromise) => server.close(resolvePromise));
  return port;
}

async function spawnMetroLikeExpoWebServer({
  projectDir,
  rootHtml = '<!doctype html><html><body>expo ui</body></html>\n',
  bundleFailuresBeforeReady = 0,
  bundleUnavailableForMs = 0,
  bundleReadyDelayMs = 0,
  failAfterBundleAbort = false,
} = {}) {
  const script = `
    const http = require('node:http');
    const projectDir = ${JSON.stringify(String(projectDir ?? ''))};
    const rootHtml = process.argv[1] || '<!doctype html><html><body>expo ui</body></html>\\n';
    let remainingBundleFailures = Number(process.argv[2] || '0');
    const bundleUnavailableForMs = Number(process.argv[3] || '0');
    const bundleReadyDelayMs = Number(process.argv[4] || '0');
    const failAfterBundleAbort = process.argv[5] === '1';
    let bundleWasAborted = false;
    let firstBundleRequestAt = 0;
    const server = http.createServer((req, res) => {
      if (req.url === '/status') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('packager-status:running');
        return;
      }
      if (req.url === '/bundle.js') {
        if (!firstBundleRequestAt) firstBundleRequestAt = Date.now();
        if (Date.now() - firstBundleRequestAt < bundleUnavailableForMs) {
          res.writeHead(503, { 'content-type': 'text/plain' });
          res.end('bundle warming');
          return;
        }
        if (bundleWasAborted) {
          res.writeHead(503, { 'content-type': 'text/plain' });
          res.end('bundle compilation was cancelled');
          return;
        }
        if (remainingBundleFailures > 0) {
          remainingBundleFailures -= 1;
          res.writeHead(503, { 'content-type': 'text/plain' });
          res.end('bundle warming');
          return;
        }
        let completed = false;
        const finish = () => {
          completed = true;
          res.writeHead(200, { 'content-type': 'application/javascript' });
          res.end('globalThis.__bundleReady = true;');
        };
        const timer = setTimeout(finish, bundleReadyDelayMs);
        req.once('close', () => {
          if (completed || !failAfterBundleAbort) return;
          clearTimeout(timer);
          bundleWasAborted = true;
        });
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(rootHtml);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      console.log(JSON.stringify({ pid: process.pid, port: address && typeof address === 'object' ? address.port : 0, projectDir }));
    });
    setInterval(() => {}, 1000);
  `.trim();

  const child = spawn(
    process.execPath,
    [
      '-e',
      script,
      rootHtml,
      String(bundleFailuresBeforeReady),
      String(bundleUnavailableForMs),
      String(bundleReadyDelayMs),
      failAfterBundleAbort ? '1' : '0',
    ],
    {
      stdio: ['ignore', 'pipe', 'ignore'],
    }
  );
  const line = await new Promise((resolve, reject) => {
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const newlineIndex = buffer.indexOf('\n');
      if (newlineIndex >= 0) {
        resolve(buffer.slice(0, newlineIndex));
      }
    });
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`[test] metro-like Expo child exited unexpectedly (code=${code ?? 'unknown'})`)));
  });
  const parsed = JSON.parse(String(line ?? '').trim());
  const port = Number(parsed?.port);
  assert.ok(Number.isFinite(port) && port > 0, `expected metro-like Expo child port, got ${String(parsed?.port)}`);

  return {
    pid: Number(parsed?.pid),
    port,
    async kill() {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    },
  };
}

async function spawnStackOwnedRuntimeOwner({ stackName, envPath, cliHomeDir }) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    env: {
      ...process.env,
      HAPPIER_STACK_STACK: stackName,
      HAPPIER_STACK_ENV_FILE: envPath,
      HAPPIER_STACK_CLI_HOME_DIR: cliHomeDir,
      HAPPIER_STACK_PROCESS_KIND: 'orchestrator',
    },
    stdio: 'ignore',
  });
  await new Promise((resolvePromise, rejectPromise) => {
    child.once('error', rejectPromise);
    setTimeout(resolvePromise, 25);
  });
  return child;
}

function buildSuccessfulAuthBinScript() {
  return [
    `import { mkdirSync, writeFileSync } from 'node:fs';`,
    `import { dirname } from 'node:path';`,
    // The auth stand-in does not launch a daemon. Its exit settles startup immediately.
    `if (process.argv[2] === 'daemon' && process.argv[3] === 'start') process.exit(1);`,
    `const credentialPath = process.env.HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH || '';`,
    `if (credentialPath) {`,
    `  mkdirSync(dirname(credentialPath), { recursive: true });`,
    `  writeFileSync(credentialPath, \`\${process.env.HAPPIER_TEST_AUTH_SUCCESS_TOKEN || 'test-token'}\\n\`, 'utf-8');`,
    `}`,
    `process.exit(0);`,
    '',
  ].join('\n');
}

function wrapSuccessfulAuthRuntimeCliScript(runtimeCliScript) {
  const raw = String(runtimeCliScript ?? '');
  const normalizedBody = raw.startsWith('#!') ? raw.replace(/^#![^\n]*\n?/, '') : raw;
  return [
    '#!/bin/sh',
    'if [ "$1" = daemon ] && [ "$2" = start ]; then exit 1; fi',
    'if [ -n "${HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH-}" ]; then',
    '  mkdir -p "$(dirname "$HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH")"',
    '  printf "%s\\n" "${HAPPIER_TEST_AUTH_SUCCESS_TOKEN-test-token}" > "$HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH"',
    'fi',
    normalizedBody,
  ].join('\n');
}

async function buildGuidedNoExpoFixture({
  publicServerUrl = '',
  runtimeSnapshot = false,
  sourceSnapshot = false,
  runtimeOwnerAlive = false,
  startServer = true,
  stackName = 'main',
  rootBody = 'ok',
  rootContentType = 'text/plain',
  includeSourceCli = true,
  runtimeCliScript = '#!/bin/sh\nexit 0\n',
  successfulLoginWritesCredentials = true,
  onHealthRequest = null,
  onProfileRequest = null,
  onAuthRequest = null,
} = {}) {
  const tmp = await mkdtemp(join(tmpdir(), 'hstack-auth-guided-no-expo-'));
  const storageDir = join(tmp, 'storage');
  const monoRoot = join(tmp, 'happier');
  const cliHomeDir = join(storageDir, stackName, 'cli');
  await ensureMinimalMonorepoLayout(monoRoot);
  const serverFixture = startServer
    ? await createHealthyServer({ rootBody, rootContentType, onHealthRequest, onProfileRequest, onAuthRequest })
    : null;
  const server = serverFixture?.server ?? null;
  const port = serverFixture?.port ?? (await reserveUnusedPort());
  const serverUrl = `http://127.0.0.1:${port}`;
  const authEnv = {
    ...sanitizeStackTestRunnerEnv(process.env, { isolatedStackRoot: tmp }),
    HAPPIER_STACK_STACK: stackName,
    HAPPIER_ACTIVE_SERVER_ID: `stack_${stackName}__id_default`,
  };
  const credentialPaths = resolveStackCredentialPaths({
    cliHomeDir,
    serverUrl,
    env: authEnv,
  });
  if (includeSourceCli) {
    const sourceCliScript = buildSuccessfulAuthBinScript();
    await writeStubHappierCliFiles(monoRoot, {
      distIndexScript: sourceCliScript,
      binHappierScript: sourceCliScript,
    });
  }

  await mkdir(join(storageDir, stackName), { recursive: true });
  const sourceCliDir = join(storageDir, stackName, 'source-runtime', 'bundle', 'cli');
  const sourceEntrypoint = join(sourceCliDir, 'src', 'index.mjs');
  if (sourceSnapshot) {
    await mkdir(join(sourceCliDir, 'src'), { recursive: true });
    await writeFile(sourceEntrypoint, buildSuccessfulAuthBinScript());
  }
  const envPath = join(storageDir, stackName, 'env');
  await writeFile(
    envPath,
    [
      `HAPPIER_STACK_STACK=${stackName}`,
      `HAPPIER_STACK_REPO_DIR=${monoRoot}`,
      `HAPPIER_STACK_SERVER_PORT=${port}`,
      ...(publicServerUrl ? [`HAPPIER_STACK_SERVER_URL=${publicServerUrl}`] : []),
      'HAPPIER_STACK_TAILSCALE_PREFER_PUBLIC_URL=0',
      'HAPPIER_STACK_TAILSCALE_SERVE=0',
      '',
    ].join('\n'),
    'utf-8'
  );

  await writeFile(
    join(storageDir, stackName, 'stack.runtime.json'),
    JSON.stringify({
      version: 1,
      stackName,
      ownerPid: runtimeOwnerAlive ? process.pid : undefined,
      ports: { server: port },
      ...(sourceSnapshot ? { sourceRuntimeLaunch: { cliDir: sourceCliDir, entrypoint: sourceEntrypoint,
        env: { HAPPIER_STACK_CLI_ROOT_DIR: sourceCliDir } } } : {}),
    }) + '\n',
    'utf-8'
  );
  let daemonDistClosureFingerprint = null;
  if (runtimeSnapshot) {
    const layout = await writeRuntimeSnapshotLayout({
      stackDir: join(storageDir, stackName),
      snapshotId: 'snap-auth',
      sourceFingerprint: 'src-auth',
      web: {
        content: '<!doctype html><html><body>runtime ui</body></html>\n',
        artifactFingerprint: 'web-auth',
      },
      server: {
        content: '#!/bin/sh\nexit 0\n',
        artifactFingerprint: 'srv-auth',
      },
      daemon: {
        content: wrapSuccessfulAuthRuntimeCliScript(runtimeCliScript),
        artifactFingerprint: 'cli-auth',
        nodeEntrypoint: 'cli/package-dist/index.mjs',
        nodeContent: 'export {};\n',
      },
    });
    daemonDistClosureFingerprint = layout.daemonDistClosureFingerprint;
  }

  return {
    tmp,
    daemonDistClosureFingerprint,
    storageDir,
    stackName,
    server,
    port,
    sourceCliDir,
    sourceEntrypoint,
    env: {
      ...sanitizeStackTestRunnerEnv(process.env, { isolatedStackRoot: tmp }),
      HAPPIER_STACK_STORAGE_DIR: storageDir,
      HAPPIER_STACK_STACK: stackName,
      HAPPIER_STACK_ENV_FILE: envPath,
      HAPPIER_STACK_REPO_DIR: monoRoot,
      HAPPIER_STACK_SERVER_PORT: String(port),
      HAPPIER_STACK_CLI_HOME_DIR: cliHomeDir,
      HAPPIER_STACK_RUNTIME_STATE_PATH: join(storageDir, stackName, 'stack.runtime.json'),
      HAPPIER_STACK_RUNTIME_MODE: sourceSnapshot ? 'source-snapshot' : runtimeSnapshot ? 'prefer' : 'source',
      HAPPIER_STACK_TEST_TTY: '1',
      HAPPIER_STACK_AUTH_FLOW: '0',
      HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '1',
      HAPPIER_STACK_AUTH_EXPO_SOFT_TIMEOUT_MS: '1',
      HAPPIER_STACK_AUTH_EXPO_BUNDLE_READY_TIMEOUT_MS: '100',
      HAPPIER_NO_BROWSER_OPEN: '1',
      ...(successfulLoginWritesCredentials
        ? {
            HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH: credentialPaths.serverScopedPath,
            HAPPIER_TEST_AUTH_SUCCESS_TOKEN: 'test-token',
          }
        : {}),
    },
    async cleanup() {
      if (server) {
        await new Promise((resolvePromise) => server.close(resolvePromise));
      }
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
    },
  };
}

function applyProcessEnv(patch) {
  const previous = {};
  for (const [key, value] of Object.entries(patch ?? {})) {
    previous[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
    if (value === undefined || value === null) {
      delete process.env[key];
    } else {
      process.env[key] = String(value);
    }
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

test('recovery-key stdin bootstraps the auth-safe source listener before native CLI login', async t => {
  let ready = false;
  const fixture = await buildGuidedNoExpoFixture({ sourceSnapshot: true, includeSourceCli: false,
    onHealthRequest: ({ res }) => {
      ready ||= existsSync(join(fixture.tmp, 'bootstrap.json'));
      res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: ready ? 'ok' : 'starting', service: 'happier-server' }));
    } });
  t.after(() => fixture.cleanup());
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const bootstrapPath = join(fixture.tmp, 'bootstrap.json');
  const loginPath = join(fixture.tmp, 'login.json');
  const realProcUrl = pathToFileURL(join(rootDir, 'scripts/utils/proc/proc.mjs')).href;
  const loaderPath = join(fixture.tmp, 'bootstrap-process-loader.mjs');
  const registerPath = join(fixture.tmp, 'register-bootstrap-process-loader.mjs');
  // Only the external Stack-start process is replaced; auth orchestration,
  // health readiness, CLI selection and stdin inheritance remain real.
  const processBoundary = `
    export * from ${JSON.stringify(realProcUrl)};
    import {run as realRun} from ${JSON.stringify(realProcUrl)};
    import {writeFileSync} from 'node:fs';
    export async function run(command,args,options) {
      if (args[0]?.endsWith('/scripts/stack.mjs') && args[1] === 'start') {
        writeFileSync(${JSON.stringify(bootstrapPath)},JSON.stringify({args,authFlow:options.env.HAPPIER_STACK_AUTH_FLOW}));
        return '';
      }
      return realRun(command,args,options);
    }`;
  await writeFile(loaderPath, `export async function resolve(specifier,context,next) {
    if (specifier === './utils/proc/proc.mjs') return {url:${JSON.stringify(`data:text/javascript,${encodeURIComponent(processBoundary)}`)},shortCircuit:true};
    return next(specifier,context);
  }`);
  await writeFile(registerPath, `import {register} from 'node:module';register(${JSON.stringify(pathToFileURL(loaderPath).href)},import.meta.url);`);
  await writeFile(fixture.sourceEntrypoint, `
    import {readFileSync} from 'node:fs';
    import {createHash} from 'node:crypto';
    const args=process.argv.slice(2);
    if (args.includes('recovery-key')) {
      const input=readFileSync(0,'utf8');
      writeFileSync(${JSON.stringify(loginPath)},JSON.stringify({args,inputDigest:createHash('sha256').update(input).digest('hex')}));
    } else if (args.includes('auth') && args.includes('login')) process.exit(42);
    ${buildSuccessfulAuthBinScript()}
  `);
  const input = JSON.stringify({ v: 1, secrets: { recoveryKey: 'synthetic-stdin-only-fixture' } });
  const result = await runNodeCapture(['--import', registerPath, authScriptPath(rootDir), 'login',
    '--start-if-needed', '--recovery-key-stdin', '--keep-encryption-keys'], { cwd: rootDir,
    env: { ...fixture.env, HAPPIER_STACK_TEST_TTY: '0',
      HAPPIER_STACK_DAEMON_START_VERIFY_TIMEOUT_MS: '1', HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS: '1' }, input });
  assert.equal(result.code, 0, 'stdin-only recovery must complete after starting the source listener');
  const bootstrap = JSON.parse(await readFile(bootstrapPath, 'utf8'));
  assert.equal(bootstrap.authFlow, '1');
  assert.ok(bootstrap.args.includes('--runtime=source'));
  assert.ok(bootstrap.args.includes('--no-daemon'));
  const login = JSON.parse(await readFile(loginPath, 'utf8'));
  assert.deepEqual(login.args.slice(-6), ['auth', 'recovery-key', 'login', '--secrets-json-stdin', '--json', '--keep-encryption-keys']);
  const { createHash } = await import('node:crypto');
  assert.equal(login.inputDigest, createHash('sha256').update(input).digest('hex'), 'stdin reaches only the native CLI unchanged');
  assert.equal(login.args.includes('--key'), false);
  assert.equal(result.stdout.includes(input), false);
  assert.equal(result.stderr.includes(input), false);
});

async function writeOrchestratedAuthStubLoader({ dir, markerPath }) {
  const loaderPath = join(dir, 'orchestrated-auth-loader.mjs');
  const registerPath = join(dir, 'register-orchestrated-auth-loader.mjs');
  const stubUrl = `data:text/javascript,${encodeURIComponent(`
import { appendFileSync } from 'node:fs';

export async function runOrchestratedGuidedAuthFlow() {
  throw new Error('runOrchestratedGuidedAuthFlow should not be called in this test');
}

export async function startDaemonPostAuth() {
  appendFileSync(${JSON.stringify(markerPath)}, 'startDaemonPostAuth\\n', 'utf-8');
  return { ok: true };
}
`)}`;

  await writeFile(
    loaderPath,
    [
      `const targetSpecifier = './utils/auth/orchestrated_stack_auth_flow.mjs';`,
      `const stubUrl = ${JSON.stringify(stubUrl)};`,
      '',
      'export async function resolve(specifier, context, defaultResolve) {',
      '  if (specifier === targetSpecifier) {',
      '    return { url: stubUrl, shortCircuit: true };',
      '  }',
      '  return defaultResolve(specifier, context, defaultResolve);',
      '}',
      '',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    registerPath,
    [
      `import { register } from 'node:module';`,
      `register(${JSON.stringify(pathToFileURL(loaderPath).href)}, import.meta.url);`,
      '',
    ].join('\n'),
    'utf-8',
  );
  return registerPath;
}

async function writeProcRunStubLoader({ dir, markerPath, daemonModulePath, stopFailure }) {
  const loaderPath = join(dir, 'proc-run-loader.mjs');
  const registerPath = join(dir, 'register-proc-run-loader.mjs');
  const procStubUrl = `data:text/javascript,${encodeURIComponent(`
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export async function run(command, args = [], options = {}) {
  appendFileSync(
    ${JSON.stringify(markerPath)},
    JSON.stringify({
      kind: 'proc.run',
      command,
      args: Array.isArray(args) ? args.map((value) => String(value)) : [],
      env: {
        HAPPIER_STACK_AUTH_FLOW: String(options?.env?.HAPPIER_STACK_AUTH_FLOW ?? ''),
        HAPPIER_STACK_DAEMON_WAIT_FOR_AUTH: String(options?.env?.HAPPIER_STACK_DAEMON_WAIT_FOR_AUTH ?? ''),
        HAPPIER_STACK_SKIP_REFRESH_DEPS: String(options?.env?.HAPPIER_STACK_SKIP_REFRESH_DEPS ?? ''),
      },
    }) + '\\n',
    'utf-8',
  );

  const env = options?.env && typeof options.env === 'object' ? options.env : process.env;
  const argList = Array.isArray(args) ? args.map((value) => String(value)) : [];
  if (argList.includes('auth') && argList.includes('login')) {
    const credentialPath = String(env.HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH ?? '').trim();
    if (credentialPath) {
      mkdirSync(dirname(credentialPath), { recursive: true });
      writeFileSync(credentialPath, String(env.HAPPIER_TEST_AUTH_SUCCESS_TOKEN ?? 'test-token') + '\\n', 'utf-8');
    }
  }
  return '';
}

export function spawnProc() {
  return {
    pid: 999999,
    exitCode: 0,
    stdout: { on() {} },
    stderr: { on() {} },
    on() {},
    kill() {},
  };
}

export async function runCapture() {
  return '';
}
`)}`;
  const daemonStubUrl = `data:text/javascript,${encodeURIComponent(`
import { appendFileSync } from 'node:fs';

export function checkDaemonState() {
  return { status: 'running', pid: 12345 };
}

export async function checkDaemonStatePingAware() {
  return { status: 'running', pid: 12345 };
}

export async function startLocalDaemonWithAuth({ cliIdentity, cliHomeDir }) {
  appendFileSync(${JSON.stringify(markerPath)}, JSON.stringify({ kind: 'daemon.start', cliIdentity, cliHomeDir }) + '\\n');
  return { pid: 999999 };
}

export async function daemonStatusSummary() {
  return '';
}

export async function stopLocalDaemon(options = {}) {
  appendFileSync(
    ${JSON.stringify(markerPath)},
    JSON.stringify({
      kind: 'daemon.stop',
      cliHomeDir: String(options?.cliHomeDir ?? ''),
      internalServerUrl: String(options?.internalServerUrl ?? ''),
      publicServerUrl: String(options?.publicServerUrl ?? ''),
      runtimeStatePath: String(options?.runtimeStatePath ?? ''),
      stackName: String(options?.stackName ?? ''),
      cliIdentity: String(options?.cliIdentity ?? ''),
      env: {
        HAPPIER_STACK_AUTH_FLOW: String(options?.env?.HAPPIER_STACK_AUTH_FLOW ?? ''),
        HAPPIER_STACK_SKIP_REFRESH_DEPS: String(options?.env?.HAPPIER_STACK_SKIP_REFRESH_DEPS ?? ''),
      },
    }) + '\\n',
    'utf-8',
  );
  const failure = ${JSON.stringify(stopFailure ?? null)};
  if (failure) throw Object.assign(new Error('Fixture daemon did not retire'), failure);
}
`)}`;

  await writeFile(
    loaderPath,
    [
      `const targetSpecifier = './utils/proc/proc.mjs';`,
      `const daemonModuleUrl = ${JSON.stringify(pathToFileURL(daemonModulePath).href)};`,
      `const procStubUrl = ${JSON.stringify(procStubUrl)};`,
      `const daemonStubUrl = ${JSON.stringify(daemonStubUrl)};`,
      '',
      'export async function resolve(specifier, context, defaultResolve) {',
      '  if (specifier === targetSpecifier) {',
      '    return { url: procStubUrl, shortCircuit: true };',
      '  }',
      '  const resolved = await defaultResolve(specifier, context, defaultResolve);',
      '  if (resolved.url === daemonModuleUrl) {',
      '    return { url: daemonStubUrl, shortCircuit: true };',
      '  }',
      '  return resolved;',
      '}',
      '',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    registerPath,
    [
      `import { register } from 'node:module';`,
      `register(${JSON.stringify(pathToFileURL(loaderPath).href)}, import.meta.url);`,
      '',
    ].join('\n'),
    'utf-8',
  );
  return registerPath;
}

test('hstack auth login --webapp=expo fails closed when Expo web UI is not ready (does not fall back to server URL)', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web', '--webapp=expo'], {
      cwd: rootDir,
      env: fixture.env,
      input: '\n\n',
    });
    assert.notStrictEqual(res.code, 0, `expected non-zero exit when Expo is unavailable\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.match(res.stderr, /attempted to start stack UI in background/i, `stderr:\n${res.stderr}`);
    assert.match(
      res.stderr,
      /guid(ed)? login web UI is still not ready|stack-served web UI did not become ready|startup failed/i,
      `stderr:\n${res.stderr}`
    );
    assert.match(res.stderr, /Stack runtime path:|Stack runtime state unavailable:/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stdout, new RegExp(`URL: http://localhost:${fixture.port}\\b`), `stdout:\n${res.stdout}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login (auto) prefers the runtime-backed stack UI over Expo when a runtime snapshot is active', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
        fixture = await buildGuidedNoExpoFixture({
          stackName: 'dev-built',
          runtimeSnapshot: true,
          rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
          rootContentType: 'text/html',
        });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web', '--webapp=stack'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
      },
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 for runtime-backed auth without Expo\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.doesNotMatch(res.stderr, /Expo web UI/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /attempted to start stack UI in background/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('resolveStackWebappTargetForAuth skips Expo probing when a runtime snapshot is active and no Expo UI is running', async (t) => {
  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'runtime-webapp-target-no-expo',
        runtimeSnapshot: true,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const restoreEnv = applyProcessEnv({
      HAPPIER_STACK_STORAGE_DIR: fixture.storageDir,
      HAPPIER_STACK_STACK: fixture.stackName,
      HAPPIER_STACK_ENV_FILE: join(fixture.storageDir, fixture.stackName, 'env'),
    });
    t.after(restoreEnv);

    const startedAt = Date.now();
    const resolved = await resolveStackWebappTargetForAuth({
      rootDir: join(fixture.tmp, 'happier'),
      stackName: fixture.stackName,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '2000',
      },
    });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(resolved.kind, 'server');
    assert.match(resolved.webappUrl, new RegExp(`:${fixture.port}$`));
    assert.ok(elapsedMs < 1000, `expected runtime-backed auth target to resolve without waiting for Expo timeout (elapsed=${elapsedMs}ms)`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

for (const runtimeSnapshot of [false, true]) {
  test(`guided auth uses the borrowed Expo consumer origin (${runtimeSnapshot ? 'runtime snapshot' : 'source'})`, async (t) => {
    const fixture = await buildGuidedNoExpoFixture({
      stackName: 'guided-borrowed-expo',
      runtimeSnapshot,
    });
    t.after(() => fixture.cleanup());
    const metro = await createHealthyServer({ rootBody: 'packager-status:running' });
    t.after(() => new Promise((resolvePromise) => metro.server.close(resolvePromise)));
    const producerStackName = 'repo-guided-expo-producer';
    const producerDir = join(fixture.storageDir, producerStackName);
    await mkdir(producerDir, { recursive: true });
    await writeFile(join(producerDir, 'stack.runtime.json'), JSON.stringify({
      expo: { webPort: metro.port, mobilePort: metro.port },
      placement: { expo: 'mac-host' },
      remoteTargets: { 'mac-host': { status: 'running', services: { expo: true } } },
      processes: { expoPid: null },
    }) + '\n');
    const consumerDir = join(fixture.storageDir, fixture.stackName);
    const envPath = join(consumerDir, 'env');
    await writeFile(envPath, (await readFile(envPath, 'utf8')) +
      `HAPPIER_STACK_EXPO_SOURCE_STACK=${producerStackName}\n`);
    await writeFile(join(consumerDir, 'stack.runtime.json'), JSON.stringify({
      stackName: fixture.stackName,
      ports: { server: fixture.port },
      expo: null,
    }) + '\n');
    withPatchedProcessEnv(t, {
      ...fixture.env,
      HAPPIER_STACK_BIND_MODE: 'loopback',
      HAPPIER_STACK_LOCALHOST_SUBDOMAIN_PREFIX: 'happier',
      HAPPIER_STACK_LOCALHOST_SUBDOMAINS: '1',
      HAPPIER_STACK_EXPO_SOURCE_STACK: undefined,
    });
    const rootDir = join(fixture.tmp, 'happier');
    const serverUrl = `http://happier-${fixture.stackName}.localhost:${fixture.port}`;
    // Match auth.mjs auto selection: an empty Expo result falls back to the server origin.
    const expoUrl = await resolveBestExpoWebappUrlForAuth({
      rootDir, stackName: fixture.stackName, env: fixture.env, timeoutMs: 1,
    });
    const selectedUrl = new URL(expoUrl || serverUrl);
    assert.equal(selectedUrl.origin, `http://happier-${fixture.stackName}.localhost:${metro.port}`);
    assert.equal(selectedUrl.search, '');

    const target = await resolveStackWebappTargetForAuth({
      rootDir, stackName: fixture.stackName, env: { ...fixture.env, HAPPIER_STACK_AUTH_FLOW: '1' },
    });
    assert.equal(target.kind, 'expo');
    assert.equal(target.webappUrl, expoUrl);
  });
}

test('resolveStackWebappTargetForAuth prefers Expo declared by the active runtime snapshot', async (t) => {
  let fixture;
  let runtimeExpo;
  let runtimeOwner;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'runtime-webapp-target-owned-expo',
        runtimeSnapshot: true,
        runtimeOwnerAlive: true,
      });
      runtimeExpo = await spawnMetroLikeExpoWebServer({
        projectDir: join(fixture.tmp, 'runtime-ui'),
      });
      runtimeOwner = await spawnStackOwnedRuntimeOwner({
        stackName: fixture.stackName,
        envPath: join(fixture.storageDir, fixture.stackName, 'env'),
        cliHomeDir: join(fixture.storageDir, fixture.stackName, 'cli'),
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const restoreEnv = applyProcessEnv({
      HAPPIER_STACK_STORAGE_DIR: fixture.storageDir,
      HAPPIER_STACK_STACK: fixture.stackName,
      HAPPIER_STACK_ENV_FILE: join(fixture.storageDir, fixture.stackName, 'env'),
    });
    t.after(restoreEnv);

    await writeFile(
      join(fixture.storageDir, fixture.stackName, 'stack.runtime.json'),
      JSON.stringify({
        version: 1,
        stackName: fixture.stackName,
        ownerPid: runtimeOwner.pid,
        ports: { server: fixture.port },
        expo: {
          port: runtimeExpo.port,
          webPort: runtimeExpo.port,
          webEnabled: true,
          remoteTarget: 'mac-host',
        },
      }) + '\n',
      'utf-8',
    );

    const resolved = await resolveStackWebappTargetForAuth({
      rootDir: join(fixture.tmp, 'happier'),
      stackName: fixture.stackName,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '2000',
      },
    });

    assert.equal(resolved.kind, 'expo');
    assert.match(resolved.webappUrl, new RegExp(`:${runtimeExpo.port}$`));
    assert.doesNotMatch(resolved.webappUrl, new RegExp(`:${fixture.port}$`));
    assert.equal(new URL(resolved.webappUrl).search, '');
    assert.equal(await resolveBestExpoWebappUrlForAuth({
      rootDir: join(fixture.tmp, 'happier'),
      stackName: fixture.stackName,
      env: fixture.env,
      timeoutMs: 1,
    }), resolved.webappUrl);
  } finally {
    if (runtimeOwner) runtimeOwner.kill('SIGKILL');
    if (runtimeExpo) await runtimeExpo.kill();
    if (fixture) await fixture.cleanup();
  }
});

test('resolveStackWebappTargetForAuth ignores stray Expo state when a runtime snapshot is active', async (t) => {
  let fixture;
  let strayExpo;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'runtime-webapp-target-stray-expo',
        runtimeSnapshot: true,
      });
      strayExpo = await spawnMetroLikeExpoWebServer({
        projectDir: join(fixture.tmp, 'stray-ui'),
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const restoreEnv = applyProcessEnv({
      HAPPIER_STACK_STORAGE_DIR: fixture.storageDir,
      HAPPIER_STACK_STACK: fixture.stackName,
      HAPPIER_STACK_ENV_FILE: join(fixture.storageDir, fixture.stackName, 'env'),
    });
    t.after(restoreEnv);

    const expoPaths = getExpoStatePaths({
      baseDir: join(fixture.storageDir, fixture.stackName),
      kind: 'expo-dev',
      projectDir: join(fixture.tmp, 'stray-ui'),
      stateFileName: 'expo.state.json',
    });
    await writePidState(expoPaths.statePath, {
      pid: strayExpo.pid,
      port: strayExpo.port,
      projectDir: join(fixture.tmp, 'stray-ui'),
      uiDir: join(fixture.tmp, 'stray-ui'),
      webEnabled: true,
      startedAt: new Date().toISOString(),
    });

    const resolved = await resolveStackWebappTargetForAuth({
      rootDir: join(fixture.tmp, 'happier'),
      stackName: fixture.stackName,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '2000',
      },
    });

    assert.equal(resolved.kind, 'server');
    assert.match(resolved.webappUrl, new RegExp(`:${fixture.port}$`));
    assert.doesNotMatch(resolved.webappUrl, new RegExp(`:${strayExpo.port}$`));
  } finally {
    if (strayExpo) await strayExpo.kill();
    if (fixture) await fixture.cleanup();
  }
});

test('prepareGuidedLoginWebapp gives a resolved running Expo server one finite readiness budget', async (t) => {
  let expo;
  let resolutionCalls = 0;
  try {
    try {
      expo = await spawnMetroLikeExpoWebServer({
        rootHtml: '<!doctype html><html><body><script src="/bundle.js"></script></body></html>\n',
        bundleUnavailableForMs: 75,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    await assert.rejects(
      prepareGuidedLoginWebapp({
        rootDir: process.cwd(),
        stackName: 'guided-auth-warming-expo',
        env: {
          HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '2000',
          HAPPIER_STACK_AUTH_EXPO_BUNDLE_READY_TIMEOUT_MS: '100',
          HAPPIER_STACK_AUTH_EXPO_PROGRESS_INTERVAL_MS: '0',
        },
        resolveWebappTargetForAuth: async () => {
          resolutionCalls += 1;
          return {
            webappUrl: `http://127.0.0.1:${expo.port}`,
            kind: 'expo',
          };
        },
      }),
      /Expo dev server is running, but the guided login web UI is still not ready/i
    );
    assert.equal(resolutionCalls, 1);
  } finally {
    if (expo) await expo.kill();
  }
});

test('Expo guided-login readiness allows one cold bundle request to use the readiness deadline', async (t) => {
  let expo;
  try {
    try {
      expo = await spawnMetroLikeExpoWebServer({
        rootHtml: '<!doctype html><html><body><script src="/bundle.js"></script></body></html>\n',
        bundleReadyDelayMs: 8_200,
        failAfterBundleAbort: true,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    await assertExpoWebappBundlesOrThrow({
      rootDir: process.cwd(),
      stackName: 'guided-auth-slow-first-bundle',
      webappUrl: `http://127.0.0.1:${expo.port}`,
      timeoutMs: 9_000,
    });
  } finally {
    if (expo) await expo.kill();
  }
});

test('hstack auth login uses the active runtime snapshot cli for the actual login flow', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      const markerPath = join(await mkdtemp(join(tmpdir(), 'hstack-auth-runtime-cli-marker-')), 'runtime-cli-args.log');
        fixture = await buildGuidedNoExpoFixture({
          stackName: 'dev-built',
          runtimeSnapshot: true,
          includeSourceCli: false,
          rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
          rootContentType: 'text/html',
          runtimeCliScript:
          '#!/bin/sh\n' +
          'if [ -n "$RUNTIME_AUTH_MARKER" ]; then\n' +
          '  printf "%s\\n" "$@" >> "$RUNTIME_AUTH_MARKER"\n' +
          '  printf "runtime=%s\\nentrypoint=%s\\nfingerprint=%s\\n" "$HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED" "$HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT" "$HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT" >> "$RUNTIME_AUTH_MARKER"\n' +
          'fi\n' +
          'exit 0\n',
      });
      fixture.markerPath = markerPath;
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web', '--no-open'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        RUNTIME_AUTH_MARKER: fixture.markerPath,
      },
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 for runtime-backed auth\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    const markerRaw = await readFile(fixture.markerPath, 'utf-8');
    assert.match(markerRaw, /^auth$/m, `expected runtime cli to receive auth command\n${markerRaw}`);
    assert.match(markerRaw, /^login$/m, `expected runtime cli to receive login command\n${markerRaw}`);
    assert.match(markerRaw, /^--no-open$/m, `expected runtime cli to receive --no-open\n${markerRaw}`);
    assert.match(markerRaw, /^--method$/m, `expected runtime cli to receive --method flag\n${markerRaw}`);
    assert.match(markerRaw, /^web$/m, `expected runtime cli to receive web method\n${markerRaw}`);
    assert.match(markerRaw, /^runtime=1$/m, `expected runtime login to retain admitted provenance\n${markerRaw}`);
    assert.match(markerRaw, /entrypoint=.*\/runtime\/builds\/snap-auth\/cli\/package-dist\/index\.mjs$/m);
    assert.ok(markerRaw.split('\n').includes(`fingerprint=${fixture.daemonDistClosureFingerprint}`));
  } finally {
    if (fixture?.markerPath) {
      await rm(dirname(fixture.markerPath), { recursive: true, force: true }).catch(() => {});
    }
    if (fixture) await fixture.cleanup();
  }
});

test('printed runtime stack login preserves admitted subprocess identity', async (t) => {
  const fixture = await buildGuidedNoExpoFixture({ runtimeSnapshot: true, includeSourceCli: false });
  t.after(() => fixture.cleanup());
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--print', '--json'], {
    cwd: rootDir,
    env: { ...fixture.env, HAPPIER_STACK_RUNTIME_MODE: 'require' },
  });
  assert.equal(result.code, 0, result.stderr);
  const { cmd } = JSON.parse(result.stdout);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED="1"/);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT="[^"\n]+\/cli\/package-dist\/index\.mjs"/);
  assert.ok(cmd.includes(`HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT="${fixture.daemonDistClosureFingerprint}"`));
});

test('source snapshot auth suggests source recovery while its server is still starting', async (t) => {
  const fixture = await buildGuidedNoExpoFixture({ stackName: 'agent-qa-source', sourceSnapshot: true,
    includeSourceCli: false, runtimeOwnerAlive: true, startServer: false });
  t.after(() => fixture.cleanup());
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = await runNodeCapture([authScriptPath(rootDir), 'login', '--method=web', '--webapp=hosted'], {
    cwd: rootDir, env: { ...fixture.env, HAPPIER_STACK_AUTH_SERVER_READY_TIMEOUT_MS: '1000' }, input: '\n\n',
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /hstack stack start agent-qa-source --background --runtime=source/);
  assert.doesNotMatch(result.stderr, /hstack stack dev agent-qa-source/);
});

test('printed source snapshot auth preserves the projected CLI root and clears native provenance', async (t) => {
  const fixture = await buildGuidedNoExpoFixture({ sourceSnapshot: true, includeSourceCli: false });
  t.after(() => fixture.cleanup());
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--print', '--json'], {
    cwd: rootDir, env: { ...fixture.env, HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED: '1',
      HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT: '/moving/native/index.mjs',
      HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT: 'ffffffffffffffff' },
  });
  assert.equal(result.code, 0, result.stderr);
  const { cmd } = JSON.parse(result.stdout);
  assert.ok(cmd.includes(`HAPPIER_CLI_ROOT_DIR="${fixture.sourceCliDir}"`));
  assert.ok(cmd.includes(`HAPPIER_STACK_CLI_ROOT_DIR="${fixture.sourceCliDir}"`));
  assert.ok(cmd.includes(`HAPPIER_CLI_SUBPROCESS_ENTRYPOINT="${fixture.sourceEntrypoint}"`));
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_PREFER_TSX="0"/);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_ALLOW_TSX_FALLBACK="0"/);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED=""/);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT=""/);
  assert.match(cmd, /HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT=""/);
  assert.ok(cmd.includes(`"${fixture.sourceEntrypoint}" "auth" "login"`));
});

test('source snapshot auth follows the running source basis instead of a stale built selection', async t => {
  let requested = false;
  const fixture = await buildGuidedNoExpoFixture({ stackName: 'qa-source-auth', sourceSnapshot: true,
    runtimeSnapshot: true, includeSourceCli: false, runtimeOwnerAlive: true,
    onAuthRequest: ({ req, res }) => {
      assert.equal(req.method, 'POST');
      requested = true;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ approvalUrl: 'https://approval.example.test/source-request' }));
    } });
  t.after(() => fixture.cleanup());
  const statePath = join(fixture.storageDir, fixture.stackName, 'stack.runtime.json');
  const state = { ...JSON.parse(await readFile(statePath, 'utf8')),
    runtimeSnapshotId: null, sourceRuntimeIdentities: { server: { selected: 'source-code', loaded: 'source-code' } } };
  await writeFile(statePath, JSON.stringify(state));
  const envPath = join(fixture.storageDir, fixture.stackName, 'env');
  await writeFile(envPath, `${await readFile(envPath, 'utf8')}HAPPIER_STACK_RUNTIME_MODE=require\n`);
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--print', '--json'], {
    cwd: rootDir, env: fixture.env,
  });
  assert.equal(result.code, 0, result.stderr);
  const { cmd } = JSON.parse(result.stdout);
  assert.ok(cmd.includes(`"${fixture.sourceEntrypoint}" "auth" "login"`), cmd);
  assert.doesNotMatch(cmd, /HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED="1"/);
  // CLI/network are genuine external boundaries. Stop after emitting the
  // request: approval and post-auth daemon startup are not this fixture's job.
  await writeFile(fixture.sourceEntrypoint, `
    if (!process.argv.includes('--no-open') || process.env.HAPPIER_NO_BROWSER_OPEN !== '1') throw new Error('browser-open requested');
    const response = await fetch(process.env.HAPPIER_SERVER_URL + '/v1/auth/request', { method: 'POST' });
    console.log((await response.json()).approvalUrl);
  `);
  const login = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open'], {
    cwd: rootDir, env: fixture.env,
  });
  assert.equal(requested, true, login.stderr);
  assert.match(login.stdout, /https:\/\/approval\.example\.test\/source-request/);
  assert.notEqual(login.code, 0, 'unapproved requests must not report completed login');
  assert.doesNotMatch(login.stderr, /daemon support artifact|invalid active runtime snapshot/);
  await rm(join(fixture.storageDir, fixture.stackName, 'runtime/builds/snap-auth/cli/happier'));
  await assert.rejects(resolveStackRuntimeLaunchContext({ argv: ['--runtime=built'], env: fixture.env,
    activeRuntimeState: state }), /missing daemon entrypoints/);
  await assert.rejects(resolveStackRuntimeLaunchContext({ argv: ['--runtime=built', '--no-dev-targets'],
    env: fixture.env, purpose: 'deployment' }), /missing daemon entrypoints/);
  const deployment = await resolveStackRuntimeLaunchContext({ argv: ['--no-dev-targets'],
    env: { ...fixture.env, HAPPIER_STACK_RUNTIME_MODE: 'require' }, purpose: 'deployment' });
  assert.equal(deployment.runtimeMode.mode, 'source-snapshot', 'a QA Stack starts from source unless the command asks for the built runtime');
  await writeFile(statePath, JSON.stringify({ ...state,
    sourceRuntimeIdentities: { ...state.sourceRuntimeIdentities, daemon: { selected: 'loaded-source', loaded: 'loaded-source' } },
  }));
  await rm(fixture.sourceEntrypoint);
  const missingLoadedSource = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--print', '--json'], {
    cwd: rootDir, env: fixture.env,
  });
  assert.notEqual(missingLoadedSource.code, 0, 'auth must not rebuild the missing code basis of a loaded source daemon');
  assert.match(missingLoadedSource.stderr, /loaded source CLI.*unavailable/i);
});

test('remote-daemon source auth uses the controller CLI without changing the loaded remote identity', async t => {
  let requested = false;
  const fixture = await buildGuidedNoExpoFixture({ stackName: 'qa-remote-source-auth', sourceSnapshot: true,
    includeSourceCli: false, runtimeOwnerAlive: true, successfulLoginWritesCredentials: false,
    onAuthRequest: ({ req, res }) => {
      assert.equal(req.method, 'POST');
      requested = true;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ approvalUrl: 'https://approval.example.test/remote-request' }));
    } });
  t.after(() => fixture.cleanup());
  const stackDir = join(fixture.storageDir, fixture.stackName);
  const statePath = join(stackDir, 'stack.runtime.json');
  const state = { ...JSON.parse(await readFile(statePath, 'utf8')), sourceRuntimeLaunch: null,
    placement: { server: 'local', daemon: 'remote-host' },
    remoteTargets: { 'remote-host': { services: { daemon: true }, runtimeMode: 'source-snapshot' } },
    sourceRuntimeIdentities: { daemon: { selected: 'remote-code', loaded: 'remote-code' } } };
  await writeFile(statePath, JSON.stringify(state));
  // The emitted CLI process and HTTP server are system boundaries. Its retained
  // selection is controller-local; it is not the remote daemon's loaded code.
  await writeFile(join(stackDir, 'source-runtime/selected-daemon.json'), JSON.stringify({ entrypoint: fixture.sourceEntrypoint }));
  await writeFile(join(stackDir, 'source-runtime/source-bundle.json'), JSON.stringify({
    identity: 'controller-code', entrypoint: fixture.sourceEntrypoint, cliDir: fixture.sourceCliDir, env: {},
    runtimeDependencyClosure: { captured: true },
  }));
  await writeFile(fixture.sourceEntrypoint, `
    if (process.argv[2] !== 'auth' || process.argv[3] !== 'login') process.exit(0);
    if (!process.argv.includes('--no-open') || process.env.HAPPIER_NO_BROWSER_OPEN !== '1') throw new Error('browser-open requested');
    const response = await fetch(process.env.HAPPIER_SERVER_URL + '/v1/auth/request', { method: 'POST' });
    console.log((await response.json()).approvalUrl);
  `);
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const printed = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--force', '--print', '--json'], {
    cwd: rootDir, env: fixture.env,
  });
  assert.equal(printed.code, 0, printed.stderr);
  const { cmd } = JSON.parse(printed.stdout);
  assert.ok(cmd.includes(`"${fixture.sourceEntrypoint}" "auth" "login"`), cmd);
  const login = await runNodeCapture([authScriptPath(rootDir), 'login', '--no-open', '--force'], {
    cwd: rootDir, env: fixture.env,
  });
  assert.equal(requested, true, login.stderr);
  assert.match(login.stdout, /https:\/\/approval\.example\.test\/remote-request/);
  assert.notEqual(login.code, 0, 'unapproved requests must not report completed login');
  const after = JSON.parse(await readFile(statePath, 'utf8'));
  assert.deepEqual(after.sourceRuntimeIdentities, state.sourceRuntimeIdentities);
  assert.deepEqual(after.placement, state.placement);
  assert.equal(after.sourceRuntimeLaunch, null, 'the sign-in CLI is not recorded as the daemon that runs');
});

test('hstack auth login --force fails closed when guided login exits without usable credentials and skips post-auth daemon start', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-cancelled-auth',
        runtimeSnapshot: true,
        includeSourceCli: false,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        runtimeCliScript: '#!/bin/sh\nexit 0\n',
        successfulLoginWritesCredentials: false,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'post-auth-daemon.marker');
    const registerPath = await writeOrchestratedAuthStubLoader({
      dir: fixture.tmp,
      markerPath,
    });
    const cliHomeDir = join(fixture.storageDir, fixture.stackName, 'cli');
    const serverUrl = `http://127.0.0.1:${fixture.port}`;
    const env = {
      ...fixture.env,
      HAPPIER_STACK_RUNTIME_MODE: 'prefer',
      HAPPIER_ACTIVE_SERVER_ID: `stack_${fixture.stackName}__id_default`,
    };
    const credentialPaths = resolveStackCredentialPaths({
      cliHomeDir,
      serverUrl,
      env,
    });
    await mkdir(dirname(credentialPaths.serverScopedPath), { recursive: true });
    await writeFile(credentialPaths.serverScopedPath, 'stale-token\n', 'utf-8');

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env,
        input: '\n\n',
      },
    );

    assert.notStrictEqual(
      res.code,
      0,
      `expected non-zero exit when login leaves no usable credentials\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    assert.match(
      res.stderr,
      /did not produce usable credentials|usable credentials were not created/i,
      `stderr:\n${res.stderr}`,
    );
    assert.equal(
      existsSync(markerPath),
      false,
      `expected post-auth daemon start to be skipped when guided login does not leave credentials\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

for (const force of [false, true]) {
  test(`hstack auth login ${force ? '--force ' : ''}leaves named daemon startup explicit`, async (t) => {
    const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
    const identity = 'fixture-named';
    const fixture = await buildGuidedNoExpoFixture({
      runtimeSnapshot: true,
      stackName: 'named-auth-scope',
      rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
      rootContentType: 'text/html',
    });
    t.after(() => fixture.cleanup());

    const markerPath = join(fixture.tmp, 'named-auth-calls.jsonl');
    const registerPath = await writeProcRunStubLoader({ dir: fixture.tmp, markerPath,
      daemonModulePath: join(rootDir, 'scripts', 'daemon.mjs') });
    const cliHomeDir = resolveCliHomeDirForIdentity({ cliHomeDir: fixture.env.HAPPIER_STACK_CLI_HOME_DIR, identity });
    const credentialPaths = resolveStackCredentialPaths({ cliHomeDir, serverUrl: `http://127.0.0.1:${fixture.port}`,
      env: applyStackActiveServerScopeEnv({ env: fixture.env, stackName: fixture.stackName, cliIdentity: identity }) });
    const result = await runNodeCapture(['--import', registerPath, authScriptPath(rootDir), 'login',
      `--identity=${identity}`, ...(force ? ['--force'] : []), '--method=web', '--webapp=stack', '--no-open'], {
      cwd: rootDir,
      env: { ...fixture.env, HAPPIER_TEST_AUTH_SUCCESS_CREDENTIAL_PATH: credentialPaths.serverScopedPath },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.ok(existsSync(credentialPaths.serverScopedPath), 'the named login wrote credentials');
    const calls = (await readFile(markerPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const daemonCalls = calls.filter(call => call.kind.startsWith('daemon.'));
    assert.deepEqual(daemonCalls.map(({ kind, cliIdentity, cliHomeDir }) => ({ kind, cliIdentity, cliHomeDir })),
      force ? [{ kind: 'daemon.stop', cliIdentity: identity, cliHomeDir }] : []);
  });
}

test('hstack auth login --force retains named credentials and typed recovery when daemon stop fails', async (t) => {
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const identity = 'fixture-named';
  const fixture = await buildGuidedNoExpoFixture({ runtimeSnapshot: true, stackName: 'named-stop-failure',
    rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
    rootContentType: 'text/html' });
  t.after(() => fixture.cleanup());

  const markerPath = join(fixture.tmp, 'named-stop-failure.jsonl');
  const stopFailure = { code: 'daemon_stop_incomplete', reason: 'daemon_liveness_inconclusive' };
  const registerPath = await writeProcRunStubLoader({ dir: fixture.tmp, markerPath,
    daemonModulePath: join(rootDir, 'scripts', 'daemon.mjs'), stopFailure });
  const serverUrl = `http://127.0.0.1:${fixture.port}`;
  const credentials = cliIdentity => resolveStackCredentialPaths({
    cliHomeDir: resolveCliHomeDirForIdentity({ cliHomeDir: fixture.env.HAPPIER_STACK_CLI_HOME_DIR, identity: cliIdentity }),
    serverUrl, env: applyStackActiveServerScopeEnv({ env: fixture.env, stackName: fixture.stackName, cliIdentity }),
  }).serverScopedPath;
  const named = credentials(identity);
  const shared = credentials('default');
  for (const [file, contents] of [[named, 'named-test-token'], [shared, 'shared-test-token']]) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  const result = await runNodeCapture(['--import', registerPath, authScriptPath(rootDir), 'login',
    `--identity=${identity}`, '--force', '--method=web', '--webapp=stack', '--no-open'], { cwd: rootDir, env: fixture.env });

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /daemon_stop_incomplete/);
  assert.match(result.stderr, /daemon_liveness_inconclusive/);
  assert.match(result.stderr, /hstack stack daemon named-stop-failure stop --identity=fixture-named/);
  assert.equal(await readFile(named, 'utf8'), 'named-test-token');
  assert.equal(await readFile(shared, 'utf8'), 'shared-test-token');
  const calls = (await readFile(markerPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls.map(({ kind, cliIdentity }) => ({ kind, cliIdentity })), [{ kind: 'daemon.stop', cliIdentity: identity }]);
});

test('hstack auth login --force on a named identity leaves a starting shared stack running', async (t) => {
  const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const fixture = await buildGuidedNoExpoFixture({
    runtimeSnapshot: true,
    runtimeOwnerAlive: true,
    onHealthRequest: ({ res }) => { res.writeHead(503).end(); },
  });
  t.after(() => fixture.cleanup());

  const markerPath = join(fixture.tmp, 'starting-stack-calls.jsonl');
  await writeFile(markerPath, '');
  const registerPath = await writeProcRunStubLoader({ dir: fixture.tmp, markerPath,
    daemonModulePath: join(rootDir, 'scripts', 'daemon.mjs') });
  const result = await runNodeCapture(['--import', registerPath, authScriptPath(rootDir), 'login',
    '--identity=fixture-named', '--force', '--method=web', '--webapp=stack', '--no-open'], {
    cwd: rootDir,
    env: { ...fixture.env, HAPPIER_STACK_AUTH_SERVER_READY_TIMEOUT_MS: '1000' },
  });

  assert.notEqual(result.code, 0, 'the shared Home never became healthy');
  const calls = await readFile(markerPath, 'utf8');
  assert.equal(calls, '', 'the named login did not stop, restart, or authenticate through an unhealthy stack');
});

test('hstack auth login --force stops only the daemon when the running stack server is healthy', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'force-auth-runtime-daemon-stop',
        runtimeSnapshot: true,
        runtimeOwnerAlive: true,
        startServer: true,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        successfulLoginWritesCredentials: false,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'proc-run-calls.jsonl');
    const registerPath = await writeProcRunStubLoader({
      dir: fixture.tmp,
      markerPath,
      daemonModulePath: join(rootDir, 'scripts', 'daemon.mjs'),
    });

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env: {
          ...fixture.env,
          HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        },
        input: '\n\n',
      },
    );

    assert.equal(
      existsSync(markerPath),
      true,
      `expected proc run stub to capture invoked commands\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    const calls = (await readFile(markerPath, 'utf-8'))
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    const stackStopCall = calls.find((entry) => Array.isArray(entry.args) && entry.args.includes('stop') && entry.args.includes('force-auth-runtime-daemon-stop'));
    assert.equal(stackStopCall, undefined, `expected force login not to stop a healthy stack\n${JSON.stringify(calls, null, 2)}`);

    const stackStartCall = calls.find(
      (entry) =>
        Array.isArray(entry.args) &&
        (entry.args.includes('dev') || entry.args.includes('start')) &&
        entry.args.includes('force-auth-runtime-daemon-stop'),
    );
    assert.equal(stackStartCall, undefined, `expected force login not to cold-start a healthy stack\n${JSON.stringify(calls, null, 2)}`);

    const daemonStopCall = calls.find((entry) => entry.kind === 'daemon.stop');
    assert.ok(daemonStopCall, `expected force login to stop only the daemon before clearing auth\n${JSON.stringify(calls, null, 2)}`);
    assert.equal(daemonStopCall.stackName, 'force-auth-runtime-daemon-stop', JSON.stringify(daemonStopCall, null, 2));
    assert.equal(daemonStopCall.env?.HAPPIER_STACK_AUTH_FLOW, '1', JSON.stringify(daemonStopCall, null, 2));
    assert.equal(daemonStopCall.env?.HAPPIER_STACK_SKIP_REFRESH_DEPS, '1', JSON.stringify(daemonStopCall, null, 2));

    const coreLoginCall = calls.find((entry) => Array.isArray(entry.args) && entry.args.includes('auth') && entry.args.includes('login'));
    assert.ok(coreLoginCall, `expected core auth login invocation\n${JSON.stringify(calls, null, 2)}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --force fails closed when credential validation cannot reach the stack server and skips post-auth daemon start', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-auth-validation-offline',
        runtimeSnapshot: true,
        includeSourceCli: false,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        runtimeCliScript: '#!/bin/sh\nexit 0\n',
        successfulLoginWritesCredentials: true,
        onProfileRequest: ({ req }) => {
          req.socket.destroy();
        },
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'post-auth-daemon-validation.marker');
    const registerPath = await writeOrchestratedAuthStubLoader({
      dir: fixture.tmp,
      markerPath,
    });

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env: {
          ...fixture.env,
          HAPPIER_STACK_RUNTIME_MODE: 'prefer',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_ATTEMPTS: '2',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_RETRY_DELAY_MS: '1',
        },
        input: '\n\n',
      },
    );

    assert.notStrictEqual(
      res.code,
      0,
      `expected non-zero exit when login cannot validate credentials against the stack server\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    assert.match(
      res.stderr,
      /resulting credentials are not usable|request-error/i,
      `stderr:\n${res.stderr}`,
    );
    assert.equal(
      existsSync(markerPath),
      false,
      `expected post-auth daemon start to be skipped when credential validation cannot reach the stack server\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --force retries transient credential validation request errors before continuing with post-auth daemon start', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    let profileRequests = 0;
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-auth-validation-request-error-retry',
        runtimeSnapshot: true,
        includeSourceCli: false,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        runtimeCliScript: '#!/bin/sh\nexit 0\n',
        successfulLoginWritesCredentials: true,
        onProfileRequest: ({ req, res }) => {
          profileRequests += 1;
          if (profileRequests === 1) {
            req.socket.destroy();
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ account: { id: 'acct_test' } }));
        },
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'post-auth-daemon-validation-request-error-retry.marker');
    const registerPath = await writeOrchestratedAuthStubLoader({
      dir: fixture.tmp,
      markerPath,
    });

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env: {
          ...fixture.env,
          HAPPIER_STACK_RUNTIME_MODE: 'prefer',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_ATTEMPTS: '3',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_RETRY_DELAY_MS: '1',
        },
        input: '\n\n',
      },
    );

    assert.equal(res.code, 0, `expected exit 0 after transient request-error retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.ok(
      existsSync(markerPath),
      `expected post-auth daemon start after transient request-error retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    assert.equal(profileRequests, 2, `expected one retry after transient request error, got ${profileRequests} profile requests`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --force retries a transient 401 credential validation response before continuing with post-auth daemon start', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    let profileRequests = 0;
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-auth-validation-401-retry',
        runtimeSnapshot: true,
        includeSourceCli: false,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        runtimeCliScript: '#!/bin/sh\nexit 0\n',
        successfulLoginWritesCredentials: true,
        onProfileRequest: ({ res }) => {
          profileRequests += 1;
          if (profileRequests === 1) {
            res.statusCode = 401;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: 'token not ready yet', code: 'invalid-token' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ account: { id: 'acct_test' } }));
        },
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'post-auth-daemon-validation-401-retry.marker');
    const registerPath = await writeOrchestratedAuthStubLoader({
      dir: fixture.tmp,
      markerPath,
    });

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env: {
          ...fixture.env,
          HAPPIER_STACK_RUNTIME_MODE: 'prefer',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_ATTEMPTS: '3',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_RETRY_DELAY_MS: '1',
        },
        input: '\n\n',
      },
    );

    assert.equal(res.code, 0, `expected exit 0 after transient 401 retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.ok(
      existsSync(markerPath),
      `expected post-auth daemon start after transient 401 retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    assert.equal(profileRequests, 2, `expected one retry after transient 401, got ${profileRequests} profile requests`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --force retries a transient 503 credential validation response before continuing with post-auth daemon start', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    let profileRequests = 0;
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-auth-validation-503-retry',
        runtimeSnapshot: true,
        includeSourceCli: false,
        rootBody: '<!doctype html><html><body>runtime ui</body></html>\n<!-- Welcome to Happier Server! -->\n',
        rootContentType: 'text/html',
        runtimeCliScript: '#!/bin/sh\nexit 0\n',
        successfulLoginWritesCredentials: true,
        onProfileRequest: ({ res }) => {
          profileRequests += 1;
          if (profileRequests === 1) {
            res.statusCode = 503;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: 'server warming' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ account: { id: 'acct_test' } }));
        },
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const markerPath = join(fixture.tmp, 'post-auth-daemon-validation-503-retry.marker');
    const registerPath = await writeOrchestratedAuthStubLoader({
      dir: fixture.tmp,
      markerPath,
    });

    const res = await runNodeCapture(
      [
        '--import',
        registerPath,
        authScriptPath(rootDir),
        'login',
        '--force',
        '--method',
        'web',
        '--webapp=stack',
        '--no-open',
      ],
      {
        cwd: rootDir,
        env: {
          ...fixture.env,
          HAPPIER_STACK_RUNTIME_MODE: 'prefer',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_ATTEMPTS: '3',
          HAPPIER_STACK_AUTH_CREDENTIAL_VALIDATION_RETRY_DELAY_MS: '1',
        },
        input: '\n\n',
      },
    );

    assert.equal(res.code, 0, `expected exit 0 after transient 503 retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.ok(
      existsSync(markerPath),
      `expected post-auth daemon start after transient 503 retry\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`,
    );
    assert.equal(profileRequests, 2, `expected one retry after transient 503, got ${profileRequests} profile requests`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login suggests runtime-backed start when a runtime-backed stack is already starting but unhealthy', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-built',
        runtimeSnapshot: true,
        runtimeOwnerAlive: true,
        startServer: false,
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        HAPPIER_STACK_AUTH_SERVER_READY_TIMEOUT_MS: '1000',
      },
      input: '\n\n',
    });
    assert.notStrictEqual(res.code, 0, `expected non-zero exit when runtime-backed server stays unhealthy\nstderr:\n${res.stderr}`);
    assert.match(res.stderr, /stack runtime is already starting; waiting for health/i, `stderr:\n${res.stderr}`);
    assert.match(res.stderr, /hstack stack start dev-built --background --runtime/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /hstack stack dev dev-built --background/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login falls back to mobile when a runtime-backed stack stays unhealthy during auth startup', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      const markerPath = join(await mkdtemp(join(tmpdir(), 'hstack-auth-runtime-mobile-fallback-')), 'runtime-cli-args.log');
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-built',
        runtimeSnapshot: true,
        runtimeOwnerAlive: true,
        startServer: true,
        onHealthRequest: ({ res }) => {
          res.statusCode = 503;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ status: 'starting' }));
        },
        runtimeCliScript:
          '#!/bin/sh\n' +
          'set -eu\n' +
          'printf "%s\\n" "$@" >> "$RUNTIME_AUTH_MARKER"\n' +
          'printf "method=%s\\n" "${HAPPIER_AUTH_METHOD-}" >> "$RUNTIME_AUTH_MARKER"\n' +
          'printf "%s\\n" "--" >> "$RUNTIME_AUTH_MARKER"\n' +
          'exit 0\n',
      });
      fixture.markerPath = markerPath;
      const envFilePath = join(fixture.tmp, 'storage', 'dev-built', 'env');
      const envFileRaw = await readFile(envFilePath, 'utf-8');
      await writeFile(
        envFilePath,
        `${envFileRaw}HAPPIER_STACK_SERVICE_MODE=1\nHAPPIER_STACK_AUTH_SERVER_READY_TIMEOUT_MS=1000\n`,
        'utf-8'
      );
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_SERVICE_MODE: '1',
        HAPPIER_STACK_RUNTIME_MODE: 'prefer',
        RUNTIME_AUTH_MARKER: fixture.markerPath,
      },
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 after falling back to mobile auth\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    const markerRaw = await readFile(fixture.markerPath, 'utf-8');
    assert.match(markerRaw, /^auth$/m, `expected runtime cli to receive auth command\n${markerRaw}`);
    assert.match(markerRaw, /^login$/m, `expected runtime cli to receive login command\n${markerRaw}`);
    assert.match(markerRaw, /^method=mobile$/m, `expected runtime cli to fall back to mobile auth\n${markerRaw}`);
  } finally {
    if (fixture?.markerPath) {
      await rm(dirname(fixture.markerPath), { recursive: true, force: true }).catch(() => {});
    }
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login suggests stack start for non-Expo guided login when the stack is unhealthy', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({
        stackName: 'dev-public',
        startServer: false,
        runtimeOwnerAlive: true,
        publicServerUrl: 'https://example.invalid',
      });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }

    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web', '--webapp=stack'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_AUTH_SERVER_READY_TIMEOUT_MS: '1000',
      },
      input: '\n\n',
    });

    assert.notStrictEqual(res.code, 0, `expected non-zero exit when stack-backed server stays unhealthy\nstderr:\n${res.stderr}`);
    assert.match(res.stderr, /hstack stack start dev-public --background/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /hstack stack dev dev-public --background/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login (auto) falls back to the stack-served web UI in interactive mode when Expo is not ready', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web'], {
      cwd: rootDir,
      env: fixture.env,
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 when auto mode falls back to the stack-served web UI\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.doesNotMatch(res.stderr, /attempted to start stack UI in background/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /Expo web UI/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login (auto) does not attempt Expo in service mode', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web'], {
      cwd: rootDir,
      env: { ...fixture.env, HAPPIER_STACK_SERVICE_MODE: '1' },
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 for auto auth in service mode without Expo\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.doesNotMatch(res.stderr, /attempted to start stack UI in background/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /Expo web UI/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login (auto) keeps the stack-served web UI when Expo is not ready even if a public URL exists', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture({ publicServerUrl: 'https://example.invalid' });
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web'], {
      cwd: rootDir,
      env: fixture.env,
      input: '2\n',
    });
    assert.equal(res.code, 0, `expected exit 0 when auto auth keeps the stack-served web UI\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.doesNotMatch(res.stderr, /falling back to hosted/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stdout, /Pick \[1-\d+\]/i, `expected no interactive hosted fallback prompt\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --method=mobile succeeds even when Expo web UI is not running', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const leakedCliHomeDir = join(fixture.tmp, 'leaked-cli-home');
    await mkdir(leakedCliHomeDir, { recursive: true });
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'mobile'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        // Guard against shell-env leakage from other stack sessions.
        HAPPIER_HOME_DIR: leakedCliHomeDir,
      },
      input: '\n\n',
    });
    assert.equal(res.code, 0, `expected exit 0 for mobile auth without Expo\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.doesNotMatch(res.stderr, /Expo web UI/i, `stderr:\n${res.stderr}`);
    assert.doesNotMatch(res.stderr, /attempted to start stack UI in background/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('hstack auth login --webapp=expo prints progress messages while waiting for Expo to become ready', async (t) => {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptsDir);

  let fixture;
  try {
    try {
      fixture = await buildGuidedNoExpoFixture();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EPERM') {
        t.skip('sandbox disallows binding localhost test server (EPERM)');
        return;
      }
      throw e;
    }
    const res = await runNodeCapture([authScriptPath(rootDir), 'login', '--method', 'web', '--webapp=expo'], {
      cwd: rootDir,
      env: {
        ...fixture.env,
        HAPPIER_STACK_AUTH_UI_READY_TIMEOUT_MS: '50',
        HAPPIER_STACK_AUTH_EXPO_PROGRESS_INTERVAL_MS: '1',
        HAPPIER_STACK_AUTH_UI_START_TIMEOUT_MS: '10',
      },
      input: '\n\n',
    });
    assert.notStrictEqual(res.code, 0, `expected non-zero exit when Expo is unavailable\nstderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.match(res.stderr, /still starting|Expo dev server is running/i, `stderr:\n${res.stderr}`);
  } finally {
    if (fixture) await fixture.cleanup();
  }
});

test('stack auth login leaves named daemon starts to the explicit daemon command', async () => {
  const identity = 'account-b';
  const stackName = 'auth-daemon-identity';
  const stackRoot = dirname(dirname(fileURLToPath(import.meta.url)));
  const fixture = await buildGuidedNoExpoFixture({
    stackName,
    runtimeSnapshot: true,
    includeSourceCli: false,
    successfulLoginWritesCredentials: false,
    runtimeCliScript: [
      'set -eu',
      'scope="$HAPPIER_HOME_DIR/servers/$HAPPIER_ACTIVE_SERVER_ID"',
      'mkdir -p "$scope"',
      'printf "fixture-token\\n" > "$scope/access.key"',
      'printf "%s\\n" "$HAPPIER_SESSION_AUTOSTART_DAEMON" > "$HAPPIER_HOME_DIR/auth-autostart"',
    ].join('\n'),
  });
  try {
    const markerPath = join(fixture.tmp, 'daemon-launches.jsonl');
    const registerPath = join(fixture.tmp, 'register-daemon-boundary.mjs');
    const stub = `data:text/javascript,${encodeURIComponent(`
      import { appendFileSync } from 'node:fs';
      export async function startLocalDaemonWithAuth({ cliHomeDir, forceRestart }) {
        appendFileSync(${JSON.stringify(markerPath)}, JSON.stringify({ cliHomeDir, forceRestart }) + '\\n');
      }
      export async function checkDaemonStatePingAware() { return { status: 'running', pid: 12345 }; }
      export async function stopLocalDaemon() { throw new Error('unexpected daemon stop'); }
    `)}`;
    await writeFile(registerPath, `
      import { registerHooks } from 'node:module';
      registerHooks({ resolve(specifier, context, nextResolve) {
        if (specifier === './daemon.mjs' || specifier === '../../daemon.mjs') {
          return { url: ${JSON.stringify(stub)}, shortCircuit: true };
        }
        return nextResolve(specifier, context);
      } });
    `);
    const login = async (...flags) => {
      const result = await runNodeCapture([
        '--import', registerPath, authScriptPath(stackRoot), 'login', '--webapp=stack', '--no-open', ...flags,
      ], {
        cwd: stackRoot,
        env: { ...fixture.env, HAPPIER_SESSION_AUTOSTART_DAEMON: '1' },
      });
      assert.equal(result.code, 0, result.stderr);
    };

    await login();
    const defaultHome = join(fixture.storageDir, stackName, 'cli');
    const launches = await readFile(markerPath, 'utf8');
    assert.deepEqual(launches.trim().split('\n').map(line => JSON.parse(line)), [
      { cliHomeDir: defaultHome, forceRestart: true },
    ]);
    assert.equal((await readFile(join(defaultHome, 'auth-autostart'), 'utf8')).trim(), '1');

    await login(`--identity=${identity}`);
    const identityHome = join(fixture.storageDir, stackName, 'cli-identities', identity);
    assert.equal(await readFile(markerPath, 'utf8'), launches, 'named login issued no default or named daemon start');
    assert.equal((await readFile(join(identityHome, 'auth-autostart'), 'utf8')).trim(), '0',
      'the native auth subprocess also leaves daemon start to the explicit Stack command');
  } finally {
    await fixture.cleanup();
  }
});
