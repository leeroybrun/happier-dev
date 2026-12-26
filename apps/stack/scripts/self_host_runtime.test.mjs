import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import * as selfHostRuntimeModule from './self_host_runtime.mjs';

import {
  parseSelfHostInvocation,
  pickReleaseAsset,
  resolveSelfHostReleaseTargets,
  resolveMinisignPublicKeyText,
  resolveSelfHostAutoUpdateDefault,
  resolveSelfHostAutoUpdateIntervalMinutes,
  resolveSelfHostHealthTimeoutMs,
  probeSelfHostHealth,
  resolveSelfHostDefaults,
  renderUpdaterLaunchdPlistXml,
  renderUpdaterScheduledTaskWrapperPs1,
  renderUpdaterSystemdUnit,
  renderUpdaterSystemdTimerUnit,
  buildUpdaterScheduledTaskCreateArgs,
  planUpdaterScheduledTaskCreate,
  renderServerEnvFile,
  renderServerServiceUnit,
  renderSelfHostStatusText,
  buildSelfHostDoctorChecks,
  normalizeSelfHostAutoUpdateState,
  decideSelfHostAutoUpdateReconcile,
  mergeEnvTextWithDefaults,
  installBinaryAtomically,
  installSelfHostBinaryFromLocalPath,
  installUiWebFromEmbeddedRuntime,
} from './self_host_runtime.mjs';
import { buildServiceDefinition, resolveServiceBackend } from './utils/service/service_manager.mjs';

import { buildStackHarnessEnv, writeFakeBin } from './testkit/core/fake_bin_harness.mjs';
import { runNodeCaptureSync } from './testkit/core/run_node_capture.mjs';
import { createTempFixture } from './testkit/core/temp_fixture.mjs';

for (const failureTarget of ['service', 'updater']) {
test(`self-host uninstall preserves payload and retained data when ${failureTarget} teardown fails`, async (t) => {
  const fixture = await createTempFixture(t, { prefix: 'happier-self-host-uninstall-refusal-' });
  const installRoot = fixture.path('install');
  const configDir = fixture.path('config');
  const dataDir = fixture.path('data');
  const logDir = fixture.path('logs');
  const serverBinaryName = process.platform === 'win32' ? 'happier-server.exe' : 'happier-server';
  const statePath = join(installRoot, 'self-host-state.json');
  const stateText = `${JSON.stringify({ channel: 'stable', mode: 'user', version: '0.3.0', purpose: { kind: 'generic' } })}\n`;
  const retainedFiles = [
    join(installRoot, 'bin', serverBinaryName),
    statePath,
    join(configDir, 'server.env'),
    join(dataDir, 'retained-data'),
    join(logDir, 'server.err.log'),
  ];
  for (const file of retainedFiles) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, file === statePath ? stateText : 'retained\n', 'utf8');
  }
  const command = process.platform === 'win32' ? 'powershell.exe' : process.platform === 'darwin' ? 'launchctl' : 'systemctl';
  const { binDir } = writeFakeBin({ root: fixture.path('commands'), name: command, content: '' });
  const serviceName = 'happier-self-host-uninstall-refusal';
  const refusedLabel = failureTarget === 'updater' ? `${serviceName}-updater` : serviceName;
  const moduleUrl = new URL('./self_host_runtime.mjs', import.meta.url).href;
  const result = runNodeCaptureSync(['--input-type=module', '--eval', [
    'import childProcess from "node:child_process";',
    'import os from "node:os";',
    'import { syncBuiltinESMExports } from "node:module";',
    // Only OS command execution and the OS home-directory adapter are replaced.
    // The CLI dispatcher, service registration inspection, teardown and filesystem stay real.
    'os.homedir = () => process.env.HAPPIER_TEST_SELF_HOST_HOME;',
    'const spawnSync = childProcess.spawnSync;',
    'childProcess.spawnSync = (command, args, options) => {',
    '  if (command === "sh" && args[0] === "-lc" && args[1]?.startsWith("command -v ")) return spawnSync(command, args, options);',
    `  if (command !== ${JSON.stringify(command)} && command !== "schtasks") throw new Error("Unexpected OS command: " + command);`,
    '  const raw = args.join(" ");',
    `  const serverTarget = args.includes(${JSON.stringify(`${refusedLabel}.service`)}) || args.includes(${JSON.stringify(`${refusedLabel}.timer`)}) || raw.includes(${JSON.stringify(`/${refusedLabel}`)}) || raw.includes(${JSON.stringify(`$taskName = "${refusedLabel}"`)});`,
    '  const inspecting = args.includes("show") || args[0] === "print" || (raw.includes("Get-ScheduledTaskInfo") && !raw.includes("Stop-ScheduledTask"));',
    '  if (serverTarget && !inspecting) return { status: 1, stdout: "", stderr: "self-host teardown denied sentinel" };',
    '  return { status: 0, stdout: command === "powershell.exe" ? JSON.stringify({ exists: true }) : "loaded", stderr: "" };',
    '};',
    'syncBuiltinESMExports();',
    `const { runSelfHostCli } = await import(${JSON.stringify(moduleUrl)});`,
    'await runSelfHostCli(["uninstall", "--mode=user", "--yes", "--json"]);',
  ].join('\n')], {
    env: buildStackHarnessEnv({
      binDirs: [binDir],
      extraEnv: {
        HAPPIER_TEST_SELF_HOST_HOME: fixture.path('home'),
        HAPPIER_STACK_SELF_HOST_FORWARD: '0',
        HAPPIER_SELF_HOST_INSTALL_ROOT: installRoot,
        HAPPIER_SELF_HOST_BIN_DIR: fixture.path('exposed-bin'),
        HAPPIER_SELF_HOST_CONFIG_DIR: configDir,
        HAPPIER_SELF_HOST_DATA_DIR: dataDir,
        HAPPIER_SELF_HOST_LOG_DIR: logDir,
        HAPPIER_SELF_HOST_SERVICE_NAME: serviceName,
      },
    }),
  });

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /self-host teardown denied sentinel/);
  assert.doesNotMatch(result.stdout, /"ok"\s*:\s*true/);
  for (const file of retainedFiles) {
    assert.equal(await readFile(file, 'utf8'), file === statePath ? stateText : 'retained\n');
  }
});
}

test('self-host forwarding hides both the capability probe and forwarded child windows', async () => {
  const moduleUrl = new URL('./self_host_runtime.mjs', import.meta.url).href;
  const result = runNodeCaptureSync(['--input-type=module', '--eval', [
    'import childProcess from "node:child_process";',
    'import { syncBuiltinESMExports } from "node:module";',
    'const observed = [];',
    'childProcess.spawnSync = (command, args, options) => { observed.push({ command, args, windowsHide: options.windowsHide }); return { status: 0 }; };',
    'syncBuiltinESMExports();',
    `const { runSelfHostCli } = await import(${JSON.stringify(moduleUrl)});`,
    'await runSelfHostCli(["status"]);',
    'console.log(JSON.stringify(observed));',
  ].join('\n')], { env: buildStackHarnessEnv({ extraEnv: { HAPPIER_STACK_SELF_HOST_FORWARD: '1' } }) });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const commands = JSON.parse(result.stdout.trim());
  assert.deepEqual(commands.map(({ windowsHide }) => windowsHide), [true, true]);
});

function b64(buf) {
  return Buffer.from(buf).toString('base64');
}

function base64UrlToBuffer(value) {
  const s = String(value ?? '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(String(value ?? '').length / 4) * 4, '=');
  return Buffer.from(s, 'base64');
}

function createMinisignKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  const rawPublicKey = base64UrlToBuffer(jwk.x);
  assert.equal(rawPublicKey.length, 32);

  const keyId = Buffer.from('0123456789abcdef', 'hex');
  const publicKeyBytes = Buffer.concat([Buffer.from('Ed'), keyId, rawPublicKey]);
  const pubkeyFile = `untrusted comment: minisign public key\n${b64(publicKeyBytes)}\n`;
  return { pubkeyFile, keyId, privateKey };
}

function signMinisignMessage({ message, keyId, privateKey }) {
  const signature = sign(null, message, privateKey);
  const sigLineBytes = Buffer.concat([Buffer.from('Ed'), keyId, signature]);
  const trustedComment = 'trusted comment: test';
  const trustedSuffix = Buffer.from(trustedComment.slice('trusted comment: '.length), 'utf-8');
  const globalSignature = sign(null, Buffer.concat([signature, trustedSuffix]), privateKey);
  return [
    'untrusted comment: signature from happier stack test',
    b64(sigLineBytes),
    trustedComment,
    b64(globalSignature),
    '',
  ].join('\n');
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function createLocalSelfHostRuntimePayloadRoot({ rootDir, binaryName, binaryText = '#!/bin/sh\necho ok\n' }) {
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'ok', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'client', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = {};\n', 'utf-8');
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, binaryText, 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  return binaryPath;
}

test('local self-host runtime promotion exposes the server-embedded UI to the post-promote owner', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-embedded-ui-test-'));
  t.after(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const binaryName = 'happier-server';
  const payloadRoot = join(tmp, 'payload');
  const sourceBinaryPath = await createLocalSelfHostRuntimePayloadRoot({ rootDir: payloadRoot, binaryName });
  await mkdir(join(payloadRoot, 'ui-web', 'current'), { recursive: true });
  await writeFile(join(payloadRoot, 'ui-web', 'current', 'index.html'), '<!doctype html><title>embedded</title>', 'utf-8');

  const installRoot = join(tmp, 'install');
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };
  let observedEmbeddedUi = '';

  await selfHostRuntimeModule.installSelfHostBinaryFromLocalPath({
    sourceBinaryPath,
    binaryName,
    config,
    afterPromote: async ({ embeddedUiDir }) => {
      observedEmbeddedUi = await readFile(join(embeddedUiDir, 'index.html'), 'utf-8');
    },
  });

  assert.equal(observedEmbeddedUi, '<!doctype html><title>embedded</title>');
});

for (const { action, failRegistration } of [
  { action: 'install', failRegistration: false },
  { action: 'rollback', failRegistration: false },
  { action: 'rollback', failRegistration: true },
]) {
  const scenario = failRegistration ? 'rollback after failed registration' : action;
  test(`self-host ${scenario} activates the selected systemd runtime once before checking health`, {
    skip: process.platform !== 'linux',
  }, async (t) => {
    const fixture = await createTempFixture(t, { prefix: 'happier-self-host-activation-' });
    const serviceName = 'happier-self-host-activation';
    const installRoot = fixture.path('install');
    const binaryPath = join(installRoot, 'bin', 'happier-server');
    const binaryText = '#!/bin/sh\nexit 0\n';
    const sourcePath = await createLocalSelfHostRuntimePayloadRoot({
      rootDir: fixture.path('payload'), binaryName: 'happier-server', binaryText,
    });
    if (action === 'rollback') {
      await mkdir(dirname(binaryPath), { recursive: true });
      await writeFile(`${binaryPath}.previous`, binaryText);
    }
    const { binDir } = writeFakeBin({ root: fixture.path('commands'), name: 'systemctl', content: '' });
    const moduleUrl = new URL('./self_host_runtime.mjs', import.meta.url).href;
    const result = runNodeCaptureSync(['--input-type=module', '--eval', [
      'import assert from "node:assert/strict";',
      'import childProcess from "node:child_process";',
      'import { readFileSync } from "node:fs";',
      'import { syncBuiltinESMExports } from "node:module";',
      'const events = [];',
      'const spawnSync = childProcess.spawnSync;',
      'childProcess.spawnSync = (command, args, options) => {',
      '  if (command !== "systemctl") return spawnSync(command, args, options);',
      `  if (args.includes("restart") && args.includes(${JSON.stringify(`${serviceName}.service`)})) {`,
      `    assert.equal(readFileSync(${JSON.stringify(binaryPath)}, "utf8"), ${JSON.stringify(binaryText)});`,
      '    events.push("activation");',
      '  }',
      `  if (${failRegistration} && args.includes("daemon-reload")) return { status: 1, stderr: "registration refused" };`,
      '  return { status: 0, stdout: "not-found", stderr: "" };',
      '};',
      'syncBuiltinESMExports();',
      'globalThis.fetch = async (url) => {',
      '  assert.equal(new URL(url).pathname, "/health");',
      '  events.push("health");',
      '  return new Response(JSON.stringify({ status: "ok" }));',
      '};',
      `const { runSelfHostCli } = await import(${JSON.stringify(moduleUrl)});`,
      `await runSelfHostCli([${JSON.stringify(action)}, "--mode=user", "--non-interactive", "--without-cli", "--without-ui", "--no-auto-update", "--json"]);`,
      'assert.deepEqual(events, ["activation", "health"]);',
    ].join('\n')], {
      env: buildStackHarnessEnv({ binDirs: [binDir], extraEnv: {
        HOME: fixture.path('home'),
        HAPPIER_STACK_SELF_HOST_FORWARD: '0',
        HAPPIER_SELF_HOST_SERVER_BINARY: sourcePath,
        HAPPIER_SELF_HOST_INSTALL_ROOT: installRoot,
        HAPPIER_SELF_HOST_BIN_DIR: fixture.path('bin'),
        HAPPIER_SELF_HOST_CONFIG_DIR: fixture.path('config'),
        HAPPIER_SELF_HOST_DATA_DIR: fixture.path('data'),
        HAPPIER_SELF_HOST_LOG_DIR: fixture.path('logs'),
        HAPPIER_SELF_HOST_SERVICE_NAME: serviceName,
      } }),
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
}

test('local self-host runtime promotion keeps the complete migration closure beside the installed server', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-migration-closure-test-'));
  t.after(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const binaryName = 'happier-server';
  const payloadRoot = join(tmp, 'payload');
  const sourceBinaryPath = await createLocalSelfHostRuntimePayloadRoot({ rootDir: payloadRoot, binaryName });
  await mkdir(join(payloadRoot, 'runtime'), { recursive: true });
  await mkdir(join(payloadRoot, 'prisma', 'migrations'), { recursive: true });
  await writeFile(join(payloadRoot, 'runtime', 'prisma-migrate'), 'runner\n', 'utf8');
  await writeFile(join(payloadRoot, 'prisma', 'migrations', 'migration.sql'), '-- migration\n', 'utf8');
  await writeFile(join(payloadRoot, 'happier-server-migrate'), '#!/bin/sh\nexit 0\n', 'utf8');
  await chmod(join(payloadRoot, 'happier-server-migrate'), 0o755);

  const installRoot = join(tmp, 'install');
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  await installSelfHostBinaryFromLocalPath({ sourceBinaryPath, binaryName, config });

  assert.equal(await readFile(join(installRoot, 'bin', 'runtime', 'prisma-migrate'), 'utf8'), 'runner\n');
  assert.equal(await readFile(join(installRoot, 'bin', 'prisma', 'migrations', 'migration.sql'), 'utf8'), '-- migration\n');
  assert.match(await readFile(join(installRoot, 'bin', 'happier-server-migrate'), 'utf8'), /exit 0/);
});

test('managed UI activation fails closed when the server payload has no embedded UI', async () => {
  await assert.rejects(
    installUiWebFromEmbeddedRuntime({
      config: {},
      embeddedUiDir: '',
      version: '0.2.10-test.1',
    }),
    /missing its embedded UI/i,
  );
});

test('parseSelfHostInvocation accepts optional self-host prefix', () => {
  const parsed = parseSelfHostInvocation(['self-host', 'install', '--channel=preview']);
  assert.equal(parsed.subcommand, 'install');
  assert.deepEqual(parsed.rest, ['--channel=preview']);
});

test('parseSelfHostInvocation supports direct command invocation', () => {
  const parsed = parseSelfHostInvocation(['status', '--json']);
  assert.equal(parsed.subcommand, 'status');
  assert.deepEqual(parsed.rest, ['--json']);
});

test('self-host uninstall rejects the retired purge flag before touching Home data', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-purge-rejected-'));
  t.after(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const paths = {
    installRoot: join(tmp, 'install'),
    binDir: join(tmp, 'bin'),
    configDir: join(tmp, 'config'),
    dataDir: join(tmp, 'data'),
    logDir: join(tmp, 'logs'),
  };
  for (const path of Object.values(paths)) {
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'must-survive.txt'), path, 'utf8');
  }

  const envKeys = {
    HAPPIER_STACK_SELF_HOST_FORWARD: '0',
    HAPPIER_SELF_HOST_INSTALL_ROOT: paths.installRoot,
    HAPPIER_SELF_HOST_BIN_DIR: paths.binDir,
    HAPPIER_SELF_HOST_CONFIG_DIR: paths.configDir,
    HAPPIER_SELF_HOST_DATA_DIR: paths.dataDir,
    HAPPIER_SELF_HOST_LOG_DIR: paths.logDir,
    HAPPIER_SELF_HOST_SERVICE_NAME: `happier-purge-rejected-${process.pid}`,
  };
  const previous = Object.fromEntries(Object.keys(envKeys).map((key) => [key, process.env[key]]));
  Object.assign(process.env, envKeys);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  await assert.rejects(
    selfHostRuntimeModule.runSelfHostCli(['uninstall', '--mode=user', '--yes', '--purge-data']),
    /happier home erase/i,
  );
  for (const path of Object.values(paths)) {
    assert.equal(await readFile(join(path, 'must-survive.txt'), 'utf8'), path);
  }
});

test('self-host help never advertises data purge through uninstall', () => {
  assert.doesNotMatch(selfHostRuntimeModule.usageText(), /--purge-data|data purged/i);
  assert.match(selfHostRuntimeModule.usageText(), /happier home erase/i);
});

test('relay-host forwarding maps legacy HStack update onto the canonical idempotent install command', () => {
  assert.deepEqual(
    selfHostRuntimeModule.resolveRelayHostForwardedArgv(['update', '--channel=preview', '--json']),
    ['install', '--channel=preview', '--json'],
  );
  assert.deepEqual(
    selfHostRuntimeModule.resolveRelayHostForwardedArgv(['status', '--channel=preview', '--json']),
    ['status', '--channel=preview', '--json'],
  );
});

test('self-host fallback refuses to mutate a persisted Personal Home when canonical forwarding is unavailable', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-personal-home-owner-'));
  t.after(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const installRoot = join(tmp, 'install');
  const statePath = join(installRoot, 'self-host-state.json');
  await mkdir(installRoot, { recursive: true });
  const initialState = {
    channel: 'stable',
    mode: 'user',
    version: '0.3.0',
    purpose: {
      kind: 'personal-home',
      canonicalServerUrl: 'http://127.0.0.1:3005',
    },
  };
  await writeFile(statePath, `${JSON.stringify(initialState, null, 2)}\n`, 'utf8');

  const env = {
    HAPPIER_STACK_SELF_HOST_FORWARD: '0',
    HAPPIER_SELF_HOST_INSTALL_ROOT: installRoot,
    HAPPIER_SELF_HOST_CONFIG_DIR: join(tmp, 'config'),
    HAPPIER_SELF_HOST_DATA_DIR: join(tmp, 'data'),
    HAPPIER_SELF_HOST_LOG_DIR: join(tmp, 'logs'),
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  await assert.rejects(
    selfHostRuntimeModule.runSelfHostCli(['config', 'set', '--no-apply', '--auto-update']),
    /Personal Home.*canonical.*happier relay host/i,
  );
  await assert.rejects(
    selfHostRuntimeModule.runSelfHostCli(['rollback', '--mode=user']),
    /Personal Home.*canonical.*happier relay host/i,
  );
  assert.deepEqual(JSON.parse(await readFile(statePath, 'utf8')), initialState);
});

test('self-host fallback cannot create Personal Home ownership through a generic environment override', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-purpose-override-'));
  t.after(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  const env = {
    HAPPIER_STACK_SELF_HOST_FORWARD: '0',
    HAPPIER_SELF_HOST_INSTALL_ROOT: join(tmp, 'install'),
    HAPPIER_SELF_HOST_CONFIG_DIR: join(tmp, 'config'),
    HAPPIER_SELF_HOST_DATA_DIR: join(tmp, 'data'),
    HAPPIER_SELF_HOST_LOG_DIR: join(tmp, 'logs'),
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  await assert.rejects(
    selfHostRuntimeModule.runSelfHostCli([
      'config',
      'set',
      '--no-apply',
      '--env',
      'HAPPIER_MANAGED_RELAY_PURPOSE=personal-home',
    ]),
    /managed.*purpose.*canonical.*relay host/i,
  );
  assert.equal(existsSync(join(tmp, 'config', 'server.env')), false);

  await selfHostRuntimeModule.runSelfHostCli([
    'config',
    'set',
    '--no-apply',
    '--env',
    'PORT=3444',
  ]);
  assert.match(await readFile(join(tmp, 'config', 'server.env'), 'utf8'), /^PORT=3444$/m);
});

test('self-host install-time migration delegates to the canonical provider migration plan', async () => {
  assert.equal(typeof selfHostRuntimeModule.applySelfHostServerMigrationsAtInstallTime, 'function');
  const calls = [];
  const env = {
    HAPPIER_SQLITE_AUTO_MIGRATE: '0',
    HAPPIER_DB_PROVIDER: 'sqlite',
    HAPPIER_SQLITE_MIGRATIONS_DIR: '/var/lib/happier/migrations/sqlite',
    DATABASE_URL: 'file:/var/lib/happier/happier-server-light.sqlite',
  };
  const config = {
    installRoot: '/opt/happier',
    dataDir: '/var/lib/happier',
    serverBinaryPath: '/opt/happier/bin/happier-server',
  };

  await selfHostRuntimeModule.applySelfHostServerMigrationsAtInstallTime({
    config,
    env,
    runCommandImpl: (cmd, args, options) => {
      calls.push({ cmd, args, options });
      return { status: 0 };
    },
  });

  assert.deepEqual(calls, [
    {
      cmd: config.serverBinaryPath,
      args: ['--migrate-only'],
      options: {
        cwd: config.installRoot,
        env,
        stdio: 'inherit',
      },
    },
  ]);
});

test('self-host install-time migration preserves canonical binary failure', async () => {
  const failure = new Error('canonical migration exit 23');
  await assert.rejects(
    selfHostRuntimeModule.applySelfHostServerMigrationsAtInstallTime({
      config: {
        installRoot: '/opt/happier',
        serverBinaryPath: '/opt/happier/bin/happier-server',
      },
      env: { HAPPIER_DB_PROVIDER: 'sqlite', HAPPIER_SQLITE_AUTO_MIGRATE: '0' },
      runCommandImpl: () => {
        throw failure;
      },
    }),
    (error) => error === failure,
  );
});

test('self-host rollback admission permits pre-boundary rollback and blocks applied or unreadable boundaries', async () => {
  const config = {
    installRoot: '/opt/happier',
    dataDir: '/var/lib/happier',
    serverBinaryPath: '/opt/happier/bin/happier-server',
    platform: 'linux',
  };
  const env = { HAPPIER_DB_PROVIDER: 'sqlite', DATABASE_URL: 'file:/var/lib/happier/home.sqlite' };

  await selfHostRuntimeModule.assertSelfHostServerRollbackAllowed({
    config,
    env,
    candidateContainsBoundaryMigration: true,
    runCommandImpl: () => ({ status: 3, signal: null }),
  });
  await assert.rejects(
    selfHostRuntimeModule.assertSelfHostServerRollbackAllowed({
      config,
      env,
      candidateContainsBoundaryMigration: true,
      runCommandImpl: () => ({ status: 0, signal: null }),
    }),
    /Qualified Connected Accounts V4.*applied.*rollback.*prohibited/i,
  );
  await assert.rejects(
    selfHostRuntimeModule.assertSelfHostServerRollbackAllowed({
      config,
      env,
      candidateContainsBoundaryMigration: true,
      runCommandImpl: () => ({ status: 1, signal: null, stderr: 'database unavailable' }),
    }),
    /cannot determine.*Qualified Connected Accounts V4/i,
  );
});

test('automatic installer recovery keeps the candidate selected after the irreversible boundary', async () => {
  const config = {
    installRoot: '/opt/happier',
    serverBinaryPath: '/opt/happier/bin/happier-server',
    platform: 'linux',
  };
  const env = { HAPPIER_DB_PROVIDER: 'sqlite', DATABASE_URL: 'file:/var/lib/happier/home.sqlite' };

  await assert.rejects(
    selfHostRuntimeModule.runSelfHostPostMigrationStepWithRollbackProtection({
      config,
      env,
      candidateContainsBoundaryMigration: true,
      operation: async () => { throw new Error('candidate health failed'); },
      runCommandImpl: () => ({ status: 0, signal: null }),
    }),
    (error) => error?.code === 'SELF_HOST_SERVER_ROLLBACK_PROHIBITED'
      && error?.rollbackProhibited === true,
  );
  await assert.rejects(
    selfHostRuntimeModule.runSelfHostPostMigrationStepWithRollbackProtection({
      config,
      env,
      candidateContainsBoundaryMigration: true,
      operation: async () => { throw new Error('pre-boundary install failed'); },
      runCommandImpl: () => ({ status: 3, signal: null }),
    }),
    /pre-boundary install failed/,
  );
});

test('pickReleaseAsset returns matching archive and checksum assets', () => {
  const assets = [
    { name: 'happier-server-v1.2.3-linux-x64.tar.gz', browser_download_url: 'https://example.test/server.tar.gz' },
    { name: 'checksums-happier-server-v1.2.3.txt', browser_download_url: 'https://example.test/checksums.txt' },
    { name: 'checksums-happier-server-v1.2.3.txt.minisig', browser_download_url: 'https://example.test/checksums.txt.minisig' },
  ];
  const picked = pickReleaseAsset({
    assets,
    product: 'happier-server',
    os: 'linux',
    arch: 'x64',
  });
  assert.equal(picked.archiveUrl, 'https://example.test/server.tar.gz');
  assert.equal(picked.checksumsUrl, 'https://example.test/checksums.txt');
  assert.equal(picked.signatureUrl, 'https://example.test/checksums.txt.minisig');
});

test('self-host release installer reports archive source url', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.3-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'ok', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'client', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = {};\n', 'utf-8');

  const binaryName = 'happier-server';
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho ok\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await (await import('node:fs/promises')).readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const archiveUrl = `data:application/octet-stream;base64,${archiveBytes.toString('base64')}`;
  const checksumsUrl = `data:text/plain,${encodeURIComponent(checksumsText)}`;
  const sigUrl = `data:text/plain,${encodeURIComponent(sigFile)}`;

  const bundle = {
    version: '1.2.3-preview.1',
    archive: { name: archiveName, url: archiveUrl },
    checksums: { name: `checksums-happier-server-v1.2.3-preview.1.txt`, url: checksumsUrl },
    checksumsSig: { name: `checksums-happier-server-v1.2.3-preview.1.txt.minisig`, url: sigUrl },
  };

  const installRoot = join(tmp, 'install');
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  const mod = await import('./self_host_runtime.mjs');
  assert.equal(typeof mod.installSelfHostBinaryFromBundle, 'function');

  const result = await mod.installSelfHostBinaryFromBundle({
    bundle,
    binaryName,
    config,
    pubkeyFile,
  });

  assert.equal(result.version, '1.2.3-preview.1');
  assert.equal(result.source, archiveUrl);
  const packagedGeneratedPrismaClient = join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js');
  const packagedPrismaClient = join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js');
  const packagedPrismaCheck = spawnSync(
    'bash',
    [
      '-lc',
      `test -f "${packagedGeneratedPrismaClient.replaceAll('"', '\\"')}" && test -f "${packagedPrismaClient.replaceAll('"', '\\"')}"`,
    ],
    { encoding: 'utf-8' }
  );
  assert.equal(packagedPrismaCheck.status, 0, packagedPrismaCheck.stderr || packagedPrismaCheck.stdout);
});

test('self-host release installer fails closed when packaged node_modules sidecars are missing', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-missing-sidecars-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.3-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'ok', 'utf-8');

  const binaryName = 'happier-server';
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho ok\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await (await import('node:fs/promises')).readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const archiveUrl = `data:application/octet-stream;base64,${archiveBytes.toString('base64')}`;
  const checksumsUrl = `data:text/plain,${encodeURIComponent(checksumsText)}`;
  const sigUrl = `data:text/plain,${encodeURIComponent(sigFile)}`;

  const bundle = {
    version: '1.2.3-preview.1',
    archive: { name: archiveName, url: archiveUrl },
    checksums: { name: `checksums-happier-server-v1.2.3-preview.1.txt`, url: checksumsUrl },
    checksumsSig: { name: `checksums-happier-server-v1.2.3-preview.1.txt.minisig`, url: sigUrl },
  };

  const installRoot = join(tmp, 'install');
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  const mod = await import('./self_host_runtime.mjs');
  assert.equal(typeof mod.installSelfHostBinaryFromBundle, 'function');

  await assert.rejects(
    mod.installSelfHostBinaryFromBundle({
      bundle,
      binaryName,
      config,
      pubkeyFile,
    }),
    /node_modules sidecars/i
  );
});

test('self-host release installer fails closed when packaged Prisma sidecar set is incomplete', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const cases = [
    {
      name: 'only packaged .prisma sidecar is present',
      setup: async (rootDir) => {
        await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
        await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'client', 'utf-8');
      },
    },
    {
      name: 'only packaged @prisma sidecar is present',
      setup: async (rootDir) => {
        await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
        await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = {}\n', 'utf-8');
      },
    },
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async () => {
      const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-incomplete-prisma-sidecars-test-'));
      t.after(async () => {
        await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
      });

      const staging = join(tmp, 'staging');
      const rootName = 'happier-server-v1.2.3-preview.1-linux-x64';
      const rootDir = join(staging, rootName);
      await mkdir(join(rootDir, 'generated'), { recursive: true });
      await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'ok', 'utf-8');
      await testCase.setup(rootDir);

      const binaryName = 'happier-server';
      const binaryPath = join(rootDir, binaryName);
      await writeFile(binaryPath, '#!/bin/sh\necho ok\n', 'utf-8');
      spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

      const archiveName = `${rootName}.tar.gz`;
      const archivePath = join(tmp, archiveName);
      const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
      assert.equal(tar.status, 0, tar.stderr || tar.stdout);

      const archiveBytes = await readFile(archivePath);
      const archiveSha = sha256Hex(archiveBytes);
      const checksumsText = `${archiveSha} ${archiveName}\n`;
      const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
      const sigFile = signMinisignMessage({
        message: Buffer.from(checksumsText, 'utf-8'),
        keyId,
        privateKey,
      });

      const bundle = {
        version: '1.2.3-preview.1',
        archive: { name: archiveName, url: `data:application/octet-stream;base64,${archiveBytes.toString('base64')}` },
        checksums: { name: `checksums-happier-server-v1.2.3-preview.1.txt`, url: `data:text/plain,${encodeURIComponent(checksumsText)}` },
        checksumsSig: { name: `checksums-happier-server-v1.2.3-preview.1.txt.minisig`, url: `data:text/plain,${encodeURIComponent(sigFile)}` },
      };

      const installRoot = join(tmp, 'install');
      const config = {
        platform: process.platform,
        dataDir: join(installRoot, 'data'),
        versionsDir: join(installRoot, 'versions'),
        serverBinaryPath: join(installRoot, 'bin', binaryName),
        serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
      };

      const mod = await import('./self_host_runtime.mjs');
      await assert.rejects(
        mod.installSelfHostBinaryFromBundle({
          bundle,
          binaryName,
          config,
          pubkeyFile,
        }),
        /node_modules sidecars/i
      );
    });
  }
});

test('self-host release update preserves the last known-good runtime when bundle sidecars are missing', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-preserve-runtime-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const installRoot = join(tmp, 'install');
  const binaryName = 'happier-server';
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  await mkdir(join(dirname(config.serverBinaryPath), 'generated'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(config.serverBinaryPath, '#!/bin/sh\necho old-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${config.serverBinaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  await writeFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'old-generated', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'old-client', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { old: true };\n', 'utf-8');
  await mkdir(config.versionsDir, { recursive: true });
  await writeFile(join(config.versionsDir, `${binaryName}-last-known-good`), 'old-version', 'utf-8');

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.4-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'new-generated', 'utf-8');
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho new-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const bundle = {
    version: '1.2.4-preview.1',
    archive: { name: archiveName, url: `data:application/octet-stream;base64,${archiveBytes.toString('base64')}` },
    checksums: { name: `checksums-happier-server-v1.2.4-preview.1.txt`, url: `data:text/plain,${encodeURIComponent(checksumsText)}` },
    checksumsSig: { name: `checksums-happier-server-v1.2.4-preview.1.txt.minisig`, url: `data:text/plain,${encodeURIComponent(sigFile)}` },
  };

  const mod = await import('./self_host_runtime.mjs');
  await assert.rejects(
    mod.installSelfHostBinaryFromBundle({
      bundle,
      binaryName,
      config,
      pubkeyFile,
    }),
    /node_modules sidecars/i
  );

  const installedBinary = spawnSync(config.serverBinaryPath, [], { encoding: 'utf-8' });
  assert.equal(installedBinary.status, 0, installedBinary.stderr || installedBinary.stdout);
  assert.equal(String(installedBinary.stdout ?? '').trim(), 'old-runtime');
  assert.equal(await readFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'utf-8'), 'old-generated');
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'utf-8'),
    'old-client'
  );
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'utf-8'),
    'module.exports = { old: true };\n'
  );
  const versionEntries = spawnSync('bash', ['-lc', `ls -1 "${config.versionsDir.replaceAll('"', '\\"')}"`], { encoding: 'utf-8' });
  assert.equal(versionEntries.status, 0, versionEntries.stderr || versionEntries.stdout);
  assert.deepEqual(
    String(versionEntries.stdout ?? '').split(/\r?\n/).filter(Boolean),
    [`${binaryName}-last-known-good`]
  );
});

test('self-host release update rolls back promoted sidecars when binary install fails', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-rollback-runtime-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const installRoot = join(tmp, 'install');
  const binaryName = 'happier-server';
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  await mkdir(join(dirname(config.serverBinaryPath), 'generated'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(config.serverBinaryPath, '#!/bin/sh\necho old-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${config.serverBinaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  await writeFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'old-generated', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'old-client', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { old: true };\n', 'utf-8');

  await mkdir(dirname(config.versionsDir), { recursive: true });
  await writeFile(config.versionsDir, 'blocked by test', 'utf-8');

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.5-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'new-generated', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'new-engine', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { new: true };\n', 'utf-8');
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho new-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const bundle = {
    version: '1.2.5-preview.1',
    archive: { name: archiveName, url: `data:application/octet-stream;base64,${archiveBytes.toString('base64')}` },
    checksums: { name: `checksums-happier-server-v1.2.5-preview.1.txt`, url: `data:text/plain,${encodeURIComponent(checksumsText)}` },
    checksumsSig: { name: `checksums-happier-server-v1.2.5-preview.1.txt.minisig`, url: `data:text/plain,${encodeURIComponent(sigFile)}` },
  };

  const mod = await import('./self_host_runtime.mjs');
  await assert.rejects(
    mod.installSelfHostBinaryFromBundle({
      bundle,
      binaryName,
      config,
      pubkeyFile,
    }),
    /not a directory|eexist|enotdir/i
  );

  const installedBinary = spawnSync(config.serverBinaryPath, [], { encoding: 'utf-8' });
  assert.equal(installedBinary.status, 0, installedBinary.stderr || installedBinary.stdout);
  assert.equal(String(installedBinary.stdout ?? '').trim(), 'old-runtime');
  assert.equal(await readFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'utf-8'), 'old-generated');
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'utf-8'),
    'old-client'
  );
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'utf-8'),
    'module.exports = { old: true };\n'
  );
});

test('self-host release update fails closed if the process dies after sidecar promotion and before binary install', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-crash-window-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const installRoot = join(tmp, 'install');
  const binaryName = 'happier-server';
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  await mkdir(join(dirname(config.serverBinaryPath), 'generated'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(config.serverBinaryPath, '#!/bin/sh\necho old-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${config.serverBinaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  await writeFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'old-generated', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'old-client', 'utf-8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { old: true };\n', 'utf-8');

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.6-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'new-generated', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'new-engine', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { new: true };\n', 'utf-8');
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho new-runtime\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const bundle = {
    version: '1.2.6-preview.1',
    archive: { name: archiveName, url: `data:application/octet-stream;base64,${archiveBytes.toString('base64')}` },
    checksums: { name: `checksums-happier-server-v1.2.6-preview.1.txt`, url: `data:text/plain,${encodeURIComponent(checksumsText)}` },
    checksumsSig: { name: `checksums-happier-server-v1.2.6-preview.1.txt.minisig`, url: `data:text/plain,${encodeURIComponent(sigFile)}` },
  };

  const runtimeModuleUrl = new URL('./self_host_runtime.mjs', import.meta.url).href;
  const child = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    [
      `import { installSelfHostBinaryFromBundle } from ${JSON.stringify(runtimeModuleUrl)};`,
      'const bundle = JSON.parse(process.env.HAPPIER_TEST_SELF_HOST_BUNDLE_JSON ?? "null");',
      'const config = JSON.parse(process.env.HAPPIER_TEST_SELF_HOST_CONFIG_JSON ?? "null");',
      'const pubkeyFile = process.env.HAPPIER_TEST_SELF_HOST_PUBKEY ?? "";',
      'await installSelfHostBinaryFromBundle({',
      '  bundle,',
      '  binaryName: "happier-server",',
      '  config,',
      '  pubkeyFile,',
      '  beforeBinaryInstall: async () => { process.exit(17); },',
      '});',
    ].join('\n'),
  ], {
    env: {
      ...process.env,
      HAPPIER_TEST_SELF_HOST_BUNDLE_JSON: JSON.stringify(bundle),
      HAPPIER_TEST_SELF_HOST_CONFIG_JSON: JSON.stringify(config),
      HAPPIER_TEST_SELF_HOST_PUBKEY: pubkeyFile,
    },
    encoding: 'utf-8',
  });

  assert.equal(child.status, 17, child.stderr || child.stdout);
  assert.equal(existsSync(config.serverBinaryPath), false);
  assert.equal(await readFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'utf-8'), 'new-generated');
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'utf-8'),
    'new-engine'
  );
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'utf-8'),
    'module.exports = { new: true };\n'
  );
  const previousBinary = spawnSync(config.serverPreviousBinaryPath, [], { encoding: 'utf-8' });
  assert.equal(previousBinary.status, 0, previousBinary.stderr || previousBinary.stdout);
  assert.equal(String(previousBinary.stdout ?? '').trim(), 'old-runtime');
  assert.equal(existsSync(join(config.versionsDir, `${binaryName}-1.2.6-preview.1`)), false);
});

test('self-host release installer ignores extra root entries when extracting bundles', async (t) => {
  if (process.platform === 'win32') {
    t.skip('tar-based bundle test does not run on windows');
    return;
  }
  if (spawnSync('bash', ['-lc', 'command -v tar >/dev/null 2>&1'], { stdio: 'ignore' }).status !== 0) {
    t.skip('tar is required for bundle installation test');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-bundle-appledouble-test-'));
  t.after(async () => {
    await spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const staging = join(tmp, 'staging');
  const rootName = 'happier-server-v1.2.3-preview.1-linux-x64';
  const rootDir = join(staging, rootName);
  await mkdir(join(rootDir, 'generated'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(rootDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(rootDir, 'generated', 'dummy.txt'), 'ok', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '.prisma', 'client', 'index.js'), 'client', 'utf-8');
  await writeFile(join(rootDir, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = {};\n', 'utf-8');

  // Simulate archives that include extra top-level entries (e.g. AppleDouble `._*` files, stray metadata files).
  await mkdir(staging, { recursive: true });
  const extraRootEntry = '000-root-metadata';
  await writeFile(join(staging, extraRootEntry), 'metadata', 'utf-8');

  const binaryName = 'happier-server';
  const binaryPath = join(rootDir, binaryName);
  await writeFile(binaryPath, '#!/bin/sh\necho ok\n', 'utf-8');
  spawnSync('bash', ['-lc', `chmod +x "${binaryPath.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });

  const archiveName = `${rootName}.tar.gz`;
  const archivePath = join(tmp, archiveName);
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', staging, extraRootEntry, rootName], { encoding: 'utf-8' });
  assert.equal(tar.status, 0, tar.stderr || tar.stdout);

  const archiveBytes = await (await import('node:fs/promises')).readFile(archivePath);
  const archiveSha = sha256Hex(archiveBytes);
  const checksumsText = `${archiveSha} ${archiveName}\n`;
  const { pubkeyFile, keyId, privateKey } = createMinisignKeyPair();
  const sigFile = signMinisignMessage({
    message: Buffer.from(checksumsText, 'utf-8'),
    keyId,
    privateKey,
  });

  const archiveUrl = `data:application/octet-stream;base64,${archiveBytes.toString('base64')}`;
  const checksumsUrl = `data:text/plain,${encodeURIComponent(checksumsText)}`;
  const sigUrl = `data:text/plain,${encodeURIComponent(sigFile)}`;

  const bundle = {
    version: '1.2.3-preview.1',
    archive: { name: archiveName, url: archiveUrl },
    checksums: { name: `checksums-happier-server-v1.2.3-preview.1.txt`, url: checksumsUrl },
    checksumsSig: { name: `checksums-happier-server-v1.2.3-preview.1.txt.minisig`, url: sigUrl },
  };

  const installRoot = join(tmp, 'install');
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  const mod = await import('./self_host_runtime.mjs');
  assert.equal(typeof mod.installSelfHostBinaryFromBundle, 'function');

  await mod.installSelfHostBinaryFromBundle({
    bundle,
    binaryName,
    config,
    pubkeyFile,
  });

  const installedDummy = join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt');
  const raw = spawnSync('bash', ['-lc', `test -f "${installedDummy.replaceAll('"', '\\"')}" && cat "${installedDummy.replaceAll('"', '\\"')}"`], {
    encoding: 'utf-8',
  });
  assert.equal(raw.status, 0, raw.stderr || raw.stdout);
  assert.equal(String(raw.stdout ?? '').trim(), 'ok');
});

test('installSelfHostBinaryFromLocalPath prunes older retained local versions after promotion', async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-local-retention-test-'));
  const previousDateNow = Date.now;
  t.after(async () => {
    Date.now = previousDateNow;
    await rm(tmp, { recursive: true, force: true });
  });

  const installRoot = join(tmp, 'install');
  const binaryName = 'happier-server';
  const config = {
    platform: process.platform,
    dataDir: join(installRoot, 'data'),
    versionsDir: join(installRoot, 'versions'),
    serverBinaryPath: join(installRoot, 'bin', binaryName),
    serverPreviousBinaryPath: join(installRoot, 'bin', `${binaryName}.previous`),
  };

  await mkdir(config.versionsDir, { recursive: true });
  await writeFile(join(config.versionsDir, `${binaryName}-local-500`), '#!/bin/sh\necho old\n', 'utf-8');

  Date.now = () => 1_000;
  const sourceOne = await createLocalSelfHostRuntimePayloadRoot({
    rootDir: join(tmp, 'payload-1'),
    binaryName,
    binaryText: '#!/bin/sh\necho local-one\n',
  });
  await installSelfHostBinaryFromLocalPath({
    sourceBinaryPath: sourceOne,
    binaryName,
    config,
  });

  Date.now = () => 2_000;
  const sourceTwo = await createLocalSelfHostRuntimePayloadRoot({
    rootDir: join(tmp, 'payload-2'),
    binaryName,
    binaryText: '#!/bin/sh\necho local-two\n',
  });
  await installSelfHostBinaryFromLocalPath({
    sourceBinaryPath: sourceTwo,
    binaryName,
    config,
  });

  assert.equal(existsSync(join(config.versionsDir, `${binaryName}-local-500`)), false);
  assert.equal(existsSync(join(config.versionsDir, `${binaryName}-local-1000`)), true);
  assert.equal(existsSync(join(config.versionsDir, `${binaryName}-local-2000`)), true);
});

test('runSelfHostRuntimeMutationWithServiceRecovery restores promoted runtime, ui, env, and service state after a later failure', async (t) => {
  assert.equal(typeof selfHostRuntimeModule.runSelfHostRuntimeMutationWithServiceRecovery, 'function');
  assert.equal(typeof selfHostRuntimeModule.runSelfHostUiWebMutationWithRollback, 'function');

  const tempRoot = await mkdtemp(join(tmpdir(), 'happier-self-host-runtime-rollback-'));
  const binDir = join(tempRoot, 'bin');
  const logPath = join(tempRoot, 'systemctl.log');
  const previousPath = process.env.PATH;
  const previousLogPath = process.env.HAPPIER_TEST_SYSTEMCTL_LOG_PATH;
  const previousHome = process.env.HOME;

  t.after(async () => {
    process.env.PATH = previousPath;
    if (previousHome == null) {
      delete process.env.HOME;
    } else {
      process.env.HOME = previousHome;
    }
    if (previousLogPath == null) {
      delete process.env.HAPPIER_TEST_SYSTEMCTL_LOG_PATH;
    } else {
      process.env.HAPPIER_TEST_SYSTEMCTL_LOG_PATH = previousLogPath;
    }
    await rm(tempRoot, { recursive: true, force: true });
  });

  await mkdir(binDir, { recursive: true });
  const systemctlPath = join(binDir, 'systemctl');
  await writeFile(
    systemctlPath,
    [
      '#!/usr/bin/env node',
      "const fs = require('node:fs');",
      "const logPath = process.env.HAPPIER_TEST_SYSTEMCTL_LOG_PATH;",
      "if (logPath) fs.appendFileSync(logPath, `${JSON.stringify(process.argv.slice(2))}\\n`, 'utf8');",
    ].join('\n'),
    'utf8',
  );
  await chmod(systemctlPath, 0o755);

  process.env.PATH = `${binDir}${process.platform === 'win32' ? ';' : ':'}${previousPath ?? ''}`;
  process.env.HAPPIER_TEST_SYSTEMCTL_LOG_PATH = logPath;
  process.env.HOME = tempRoot;

  const config = {
    platform: 'linux',
    mode: 'user',
    serviceName: 'happier-self-host-preview',
    installRoot: join(tempRoot, 'install'),
    versionsDir: join(tempRoot, 'install', 'versions'),
    configDir: join(tempRoot, 'install', 'config'),
    configEnvPath: join(tempRoot, 'install', 'config', 'server.env'),
    serverBinaryPath: join(tempRoot, 'install', 'bin', 'happier-server'),
    serverPreviousBinaryPath: join(tempRoot, 'install', 'bin', 'happier-server.previous'),
    dataDir: join(tempRoot, 'install', 'data'),
    uiWebRootDir: join(tempRoot, 'install', 'ui-web'),
    uiWebVersionsDir: join(tempRoot, 'install', 'ui-web', 'versions'),
    uiWebCurrentDir: join(tempRoot, 'install', 'ui-web', 'current'),
    serverStdoutLogPath: join(tempRoot, 'install', 'logs', 'server.out.log'),
    serverStderrLogPath: join(tempRoot, 'install', 'logs', 'server.err.log'),
  };

  await mkdir(join(dirname(config.serverBinaryPath), 'generated'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(config.serverBinaryPath, '#!/bin/sh\necho old-runtime\n', 'utf8');
  await chmod(config.serverBinaryPath, 0o755);
  await writeFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'old-generated', 'utf8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'old-client', 'utf8');
  await writeFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = { old: true };\n', 'utf8');

  await mkdir(dirname(config.configEnvPath), { recursive: true });
  const previousEnvText = 'PORT=4010\nCUSTOM_FLAG=previous\n';
  await writeFile(config.configEnvPath, previousEnvText, 'utf8');

  await mkdir(join(config.dataDir, 'migrations', 'sqlite'), { recursive: true });
  await writeFile(join(config.dataDir, 'migrations', 'sqlite', '0001-old.sql'), 'old-migration', 'utf8');

  const previousUiVersionDir = join(config.uiWebVersionsDir, 'ui-web-old');
  await mkdir(previousUiVersionDir, { recursive: true });
  await writeFile(join(previousUiVersionDir, 'index.html'), 'old-ui', 'utf8');
  await mkdir(dirname(config.uiWebCurrentDir), { recursive: true });
  await symlink(previousUiVersionDir, config.uiWebCurrentDir, 'dir');

  const backend = resolveServiceBackend({ platform: config.platform, mode: config.mode });
  const definition = buildServiceDefinition({
    backend,
    homeDir: tempRoot,
    spec: {
      label: config.serviceName,
      description: `Happier Self-Host (${config.serviceName})`,
      programArgs: [config.serverBinaryPath],
      workingDirectory: config.installRoot,
      env: {},
      stdoutPath: config.serverStdoutLogPath,
      stderrPath: config.serverStderrLogPath,
    },
  });
  await mkdir(dirname(definition.path), { recursive: true });
  await writeFile(definition.path, definition.contents, 'utf8');

  const sourceRoot = await mkdtemp(join(tempRoot, 'source-runtime-'));
  const sourceBinaryPath = await createLocalSelfHostRuntimePayloadRoot({
    rootDir: sourceRoot,
    binaryName: 'happier-server',
    binaryText: '#!/bin/sh\necho new-runtime\n',
  });

  await assert.rejects(
    selfHostRuntimeModule.runSelfHostRuntimeMutationWithServiceRecovery({
      config,
      mutateRuntime: async ({ beforeRuntimePromote }) => {
        await selfHostRuntimeModule.installSelfHostBinaryFromLocalPath({
          sourceBinaryPath,
          binaryName: 'happier-server',
          config,
          beforeRuntimePromote,
          afterPromote: async () => {
            await selfHostRuntimeModule.runSelfHostUiWebMutationWithRollback({
              config,
              mutateUi: async () => {
                const nextUiVersionDir = join(config.uiWebVersionsDir, 'ui-web-new');
                await mkdir(nextUiVersionDir, { recursive: true });
                await writeFile(join(nextUiVersionDir, 'index.html'), 'new-ui', 'utf8');
                await rm(config.uiWebCurrentDir, { recursive: true, force: true });
                await symlink(nextUiVersionDir, config.uiWebCurrentDir, 'dir');
                await writeFile(config.configEnvPath, 'PORT=9999\nCUSTOM_FLAG=new\n', 'utf8');
                throw new Error('simulated post-promotion failure');
              },
            });
          },
        });
      },
    }),
    /simulated post-promotion failure/,
  );

  assert.equal(await readFile(config.serverBinaryPath, 'utf8'), '#!/bin/sh\necho old-runtime\n');
  assert.equal(await readFile(join(dirname(config.serverBinaryPath), 'generated', 'dummy.txt'), 'utf8'), 'old-generated');
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '.prisma', 'client', 'index.js'), 'utf8'),
    'old-client'
  );
  assert.equal(
    await readFile(join(dirname(config.serverBinaryPath), 'node_modules', '@prisma', 'client', 'index.js'), 'utf8'),
    'module.exports = { old: true };\n'
  );
  assert.equal(await readFile(config.configEnvPath, 'utf8'), previousEnvText);
  assert.equal(await readlink(config.uiWebCurrentDir), previousUiVersionDir);
  assert.equal(await readFile(join(previousUiVersionDir, 'index.html'), 'utf8'), 'old-ui');

  const systemctlInvocations = (await readFile(logPath, 'utf8'))
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  assert.deepEqual(systemctlInvocations, [
    ['--user', 'disable', '--now', `${config.serviceName}.service`],
    ['--user', 'daemon-reload'],
    ['--user', 'enable', `${config.serviceName}.service`],
    ['--user', 'restart', `${config.serviceName}.service`],
  ]);
});

test('installBinaryAtomically swaps a running binary on Linux without ETXTBSY', async (t) => {
  if (process.platform !== 'linux') {
    t.skip('ETXTBSY behavior is Linux-specific');
    return;
  }

  const sleepPath = '/bin/sleep';
  const truePath = '/bin/true';
  if (spawnSync('bash', ['-lc', `test -x "${sleepPath}" && test -x "${truePath}"`], { stdio: 'ignore' }).status !== 0) {
    t.skip('requires /bin/sleep and /bin/true');
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), 'happier-self-host-etxtbsy-'));
  t.after(() => {
    spawnSync('bash', ['-lc', `rm -rf "${tmp.replaceAll('"', '\\"')}"`], { stdio: 'ignore' });
  });

  const targetBinaryPath = join(tmp, 'bin', 'happier-server');
  const previousBinaryPath = join(tmp, 'bin', 'happier-server.previous');
  const versioned1 = join(tmp, 'versions', 'happier-server-1');
  const versioned2 = join(tmp, 'versions', 'happier-server-2');

  await installBinaryAtomically({
    sourceBinaryPath: sleepPath,
    targetBinaryPath,
    previousBinaryPath,
    versionedTargetPath: versioned1,
  });

  const child = spawn(targetBinaryPath, ['30'], { stdio: 'ignore' });
  t.after(() => {
    try {
      child.kill('SIGKILL');
    } catch {
      // ignore
    }
  });

  // Wait briefly for the process to enter the running state.
  await new Promise((r) => setTimeout(r, 200));

  await installBinaryAtomically({
    sourceBinaryPath: truePath,
    targetBinaryPath,
    previousBinaryPath,
    versionedTargetPath: versioned2,
  });

  const ran = spawnSync(targetBinaryPath, [], { encoding: 'utf-8' });
  assert.equal(ran.status, 0, `expected swapped binary to run cleanly, got:\n${ran.stderr || ran.stdout || ''}`);
});

test('resolveSelfHostEffectiveServerPort prefers PORT override', async () => {
  const mod = await import('./self_host_runtime.mjs');
  assert.equal(typeof mod.resolveSelfHostEffectiveServerPort, 'function');

  assert.equal(
    mod.resolveSelfHostEffectiveServerPort({
      config: { serverPort: 3005 },
      env: { PORT: '3999' },
    }),
    3999,
  );
});

test('pickReleaseAsset rejects releases missing minisign signature assets', () => {
  assert.throws(() => {
    pickReleaseAsset({
      assets: [
        { name: 'happier-server-v1.2.3-linux-x64.tar.gz', browser_download_url: 'https://example.test/server.tar.gz' },
        { name: 'checksums-happier-server-v1.2.3.txt', browser_download_url: 'https://example.test/checksums.txt' },
      ],
      product: 'happier-server',
      os: 'linux',
      arch: 'x64',
    });
  }, /minisig|signature/i);
});

test('pickReleaseAsset supports windows zip artifacts', () => {
  const assets = [
    { name: 'happier-server-v1.2.3-windows-x64.zip', browser_download_url: 'https://example.test/server.zip' },
    { name: 'checksums-happier-server-v1.2.3.txt', browser_download_url: 'https://example.test/checksums.txt' },
    { name: 'checksums-happier-server-v1.2.3.txt.minisig', browser_download_url: 'https://example.test/checksums.txt.minisig' },
  ];
  const picked = pickReleaseAsset({
    assets,
    product: 'happier-server',
    os: 'windows',
    arch: 'x64',
  });
  assert.equal(picked.archiveUrl, 'https://example.test/server.zip');
});

test('pickReleaseAsset supports windows tar.gz artifacts', () => {
  const assets = [
    { name: 'happier-server-v1.2.3-windows-x64.tar.gz', browser_download_url: 'https://example.test/server.tgz' },
    { name: 'checksums-happier-server-v1.2.3.txt', browser_download_url: 'https://example.test/checksums.txt' },
    { name: 'checksums-happier-server-v1.2.3.txt.minisig', browser_download_url: 'https://example.test/checksums.txt.minisig' },
  ];
  const picked = pickReleaseAsset({
    assets,
    product: 'happier-server',
    os: 'windows',
    arch: 'x64',
  });
  assert.equal(picked.archiveUrl, 'https://example.test/server.tgz');
});

test('renderServerServiceUnit references configured binary and env file', () => {
  const unit = renderServerServiceUnit({
    serviceName: 'happier-server',
    binaryPath: '/opt/happier/bin/happier-server',
    envFilePath: '/etc/happier/server.env',
    workingDirectory: '/opt/happier',
    logPath: '/var/log/happier/server.log',
  });
  assert.match(unit, /ExecStart=\/opt\/happier\/bin\/happier-server/);
  assert.match(unit, /EnvironmentFile=\/etc\/happier\/server.env/);
  assert.match(unit, /WorkingDirectory=\/opt\/happier/);
  assert.match(unit, /StandardOutput=append:\/var\/log\/happier\/server.log/);
});

test('resolveSelfHostDefaults uses user-mode paths by default', () => {
  const cfg = resolveSelfHostDefaults({ platform: 'linux', mode: 'user', homeDir: '/home/me' });
  assert.equal(cfg.installRoot, '/home/me/.happier/self-host');
  assert.equal(cfg.binDir, '/home/me/.happier/bin');
  assert.equal(cfg.configDir, '/home/me/.happier/self-host/config');
});

test('resolveSelfHostDefaults isolates publicdev into a side-by-side self-host root and service name', () => {
  const cfg = resolveSelfHostDefaults({ platform: 'linux', mode: 'user', channel: 'publicdev', homeDir: '/home/me' });
  assert.equal(cfg.installRoot, '/home/me/.happier/self-host-dev');
  assert.equal(cfg.configDir, '/home/me/.happier/self-host-dev/config');
  assert.equal(cfg.dataDir, '/home/me/.happier/self-host-dev/data');
  assert.equal(cfg.logDir, '/home/me/.happier/self-host-dev/logs');
  assert.equal(cfg.serviceName, 'happier-server-dev');
});

test('resolveMinisignPublicKeyText prefers inline override and otherwise returns bundled key', () => {
  const bundled = resolveMinisignPublicKeyText({});
  assert.match(bundled, /minisign public key/i);
  assert.equal(resolveMinisignPublicKeyText({ HAPPIER_MINISIGN_PUBKEY: 'hello' }), 'hello');
});

test('renderServerEnvFile emits sqlite/local defaults for self-host mode', () => {
  const envText = renderServerEnvFile({
    port: 3005,
    host: '127.0.0.1',
    dataDir: '/var/lib/happier',
    filesDir: '/var/lib/happier/files',
    dbDir: '/var/lib/happier/pglite',
  });
  assert.match(envText, /PORT=3005/);
  assert.match(envText, /METRICS_ENABLED=false/);
  assert.match(envText, /HAPPIER_DB_PROVIDER=sqlite/);
  assert.match(envText, /DATABASE_URL=file:\/var\/lib\/happier\/happier-server-light\.sqlite/);
  assert.match(envText, /HAPPIER_FILES_BACKEND=local/);
  assert.match(envText, /HAPPIER_SQLITE_AUTO_MIGRATE=1/);
  assert.match(envText, /HAPPIER_SQLITE_MIGRATIONS_DIR=\/var\/lib\/happier\/migrations\/sqlite/);
  assert.match(envText, /HAPPIER_SERVER_LIGHT_DATA_DIR=\/var\/lib\/happier/);
  assert.match(envText, /HAPPIER_SERVER_LIGHT_FILES_DIR=\/var\/lib\/happier\/files/);
  assert.match(envText, /HAPPIER_SERVER_LIGHT_DB_DIR=\/var\/lib\/happier\/pglite/);
});

test('renderServerEnvFile includes ui bundle directory when provided', () => {
  const envText = renderServerEnvFile({
    port: 3005,
    host: '127.0.0.1',
    dataDir: '/var/lib/happier',
    filesDir: '/var/lib/happier/files',
    dbDir: '/var/lib/happier/pglite',
    uiDir: '/var/lib/happier/ui-web/current',
  });
  assert.match(envText, /HAPPIER_SERVER_UI_DIR=\/var\/lib\/happier\/ui-web\/current/);
});

test('renderServerEnvFile renders no Prisma engine settings beside a packaged runtime', async () => {
  const serverBinDir = await mkdtemp(join(tmpdir(), 'happier-self-host-bin-postgres-'));
  await mkdir(join(serverBinDir, 'node_modules', '.prisma', 'client'), { recursive: true });
  await mkdir(join(serverBinDir, 'node_modules', '@prisma', 'client'), { recursive: true });
  await writeFile(join(serverBinDir, 'node_modules', '.prisma', 'client', 'query_compiler_fast_bg.wasm-base64.js'), 'stub', 'utf-8');

  const envText = renderServerEnvFile({
    port: 3005,
    host: '127.0.0.1',
    platform: 'linux',
    serverBinDir,
    dataDir: '/var/lib/happier',
    filesDir: '/var/lib/happier/files',
    dbDir: '/var/lib/happier/pglite',
  });
  assert.doesNotMatch(envText, /^PRISMA_/m);
  assert.match(envText, new RegExp(`NODE_PATH=${join(serverBinDir, 'node_modules').replaceAll('\\\\', '\\\\\\\\')}`));
});

test('renderServerEnvFile preserves the native SQLite path on Windows', () => {
  const envText = renderServerEnvFile({
    port: 3005,
    host: '127.0.0.1',
    platform: 'win32',
    dataDir: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\data',
    filesDir: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\data\\\\files',
    dbDir: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\data\\\\pglite',
  });
  assert.ok(envText.includes('DATABASE_URL=file:C:\\Users\\me\\.happier\\self-host\\data\\happier-server-light.sqlite'));
});

test('resolveSelfHostHealthTimeoutMs defaults to a safe health timeout', () => {
  assert.equal(resolveSelfHostHealthTimeoutMs({}), 90_000);
});

test('probeSelfHostHealth queries /health and accepts healthy responses', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return {
      ok: true,
      async json() {
        return { status: 'ok' };
      },
    };
  };

  try {
    const healthy = await probeSelfHostHealth({ port: 53288 });
    assert.equal(healthy, true);
    assert.deepEqual(urls, ['http://127.0.0.1:53288/health']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolveSelfHostHealthTimeoutMs honors explicit timeout values >= 10s', () => {
  assert.equal(resolveSelfHostHealthTimeoutMs({ HAPPIER_SELF_HOST_HEALTH_TIMEOUT_MS: '120000' }), 120_000);
});

test('resolveSelfHostHealthTimeoutMs ignores invalid or too-small values', () => {
  assert.equal(resolveSelfHostHealthTimeoutMs({ HAPPIER_SELF_HOST_HEALTH_TIMEOUT_MS: 'abc' }), 90_000);
  assert.equal(resolveSelfHostHealthTimeoutMs({ HAPPIER_SELF_HOST_HEALTH_TIMEOUT_MS: '5000' }), 90_000);
});

test('resolveSelfHostAutoUpdateDefault is opt-in (disabled by default)', () => {
  assert.equal(resolveSelfHostAutoUpdateDefault({}), false);
  assert.equal(resolveSelfHostAutoUpdateDefault({ HAPPIER_SELF_HOST_AUTO_UPDATE: '1' }), true);
});

test('resolveSelfHostAutoUpdateIntervalMinutes provides a safe default and bounds invalid values', () => {
  assert.equal(resolveSelfHostAutoUpdateIntervalMinutes({}), 1440);
  assert.equal(resolveSelfHostAutoUpdateIntervalMinutes({ HAPPIER_SELF_HOST_AUTO_UPDATE_INTERVAL_MINUTES: '60' }), 60);
  assert.equal(resolveSelfHostAutoUpdateIntervalMinutes({ HAPPIER_SELF_HOST_AUTO_UPDATE_INTERVAL_MINUTES: '0' }), 1440);
  assert.equal(resolveSelfHostAutoUpdateIntervalMinutes({ HAPPIER_SELF_HOST_AUTO_UPDATE_INTERVAL_MINUTES: 'abc' }), 1440);
});

test('renderUpdaterSystemdUnit runs self-host update without restart loops', () => {
  const unit = renderUpdaterSystemdUnit({
    updaterLabel: 'happier-server-updater',
    hstackPath: '/home/me/.happier/bin/hstack',
    channel: 'publicdev',
    mode: 'user',
    workingDirectory: '/home/me/.happier/self-host',
    stdoutPath: '/home/me/.happier/self-host/logs/updater.out.log',
    stderrPath: '/home/me/.happier/self-host/logs/updater.err.log',
    wantedBy: 'default.target',
  });
  assert.match(unit, /ExecStart=\/home\/me\/\.happier\/bin\/hstack self-host update --channel=dev --mode=user --non-interactive/);
  assert.match(unit, /Restart=no/);
  assert.match(unit, /WantedBy=default\.target/);
});

test('renderUpdaterLaunchdPlistXml runs self-host update without keepalive loops', () => {
  const plist = renderUpdaterLaunchdPlistXml({
    updaterLabel: 'happier-server-updater',
    hstackPath: '/Users/me/.happier/bin/hstack',
    channel: 'preview',
    mode: 'user',
    intervalMinutes: 60,
    workingDirectory: '/Users/me/.happier/self-host',
    stdoutPath: '/Users/me/.happier/self-host/logs/updater.out.log',
    stderrPath: '/Users/me/.happier/self-host/logs/updater.err.log',
  });

  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>StartInterval<\/key>\s*<integer>3600<\/integer>/);
  assert.doesNotMatch(plist, /<key>StartCalendarInterval<\/key>/);
  assert.doesNotMatch(plist, /<key>KeepAlive<\/key>/);
  assert.match(plist, /<key>PATH<\/key>/);
  assert.match(plist, /<string>\/Users\/me\/\.happier\/bin\/hstack<\/string>/);
  assert.match(plist, /<string>self-host<\/string>/);
  assert.match(plist, /<string>update<\/string>/);
  assert.match(plist, /<string>--channel=preview<\/string>/);
  assert.match(plist, /<string>--mode=user<\/string>/);
  assert.match(plist, /<string>--non-interactive<\/string>/);
});

test('renderUpdaterLaunchdPlistXml supports daily time-of-day schedules', () => {
  const plist = renderUpdaterLaunchdPlistXml({
    updaterLabel: 'happier-server-updater',
    hstackPath: '/Users/me/.happier/bin/hstack',
    channel: 'stable',
    mode: 'user',
    at: '03:15',
    workingDirectory: '/Users/me/.happier/self-host',
    stdoutPath: '/Users/me/.happier/self-host/logs/updater.out.log',
    stderrPath: '/Users/me/.happier/self-host/logs/updater.err.log',
  });
  assert.match(plist, /<key>StartCalendarInterval<\/key>/);
  assert.match(plist, /<key>Hour<\/key>\s*<integer>3<\/integer>/);
  assert.match(plist, /<key>Minute<\/key>\s*<integer>15<\/integer>/);
  assert.doesNotMatch(plist, /<key>StartInterval<\/key>/);
});

test('renderUpdaterSystemdTimerUnit schedules periodic updater runs', () => {
  const timer = renderUpdaterSystemdTimerUnit({
    updaterLabel: 'happier-server-updater',
    intervalMinutes: 60,
  });
  assert.match(timer, /OnUnitActiveSec=60m/);
  assert.doesNotMatch(timer, /OnCalendar=/);
  assert.match(timer, /Unit=happier-server-updater\.service/);
  assert.match(timer, /WantedBy=timers\.target/);
});

test('renderUpdaterSystemdTimerUnit supports daily time-of-day schedules', () => {
  const timer = renderUpdaterSystemdTimerUnit({
    updaterLabel: 'happier-server-updater',
    at: '03:15',
  });
  assert.match(timer, /OnCalendar=\*-\*-\*\s+03:15:00/);
  assert.doesNotMatch(timer, /OnUnitActiveSec=/);
  assert.match(timer, /Unit=happier-server-updater\.service/);
});

test('renderUpdaterScheduledTaskWrapperPs1 runs self-host update without node dependencies', () => {
  const wrapper = renderUpdaterScheduledTaskWrapperPs1({
    updaterLabel: 'happier-server-updater',
    hstackPath: 'C:\\\\Users\\\\me\\\\.happier\\\\bin\\\\hstack.exe',
    channel: 'publicdev',
    mode: 'user',
    workingDirectory: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host',
    stdoutPath: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\logs\\\\updater.out.log',
    stderrPath: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\logs\\\\updater.err.log',
  });

  assert.match(
    wrapper,
    /hstack\.exe"\s+"self-host"\s+"update"\s+"--channel=dev"\s+"--mode=user"\s+"--non-interactive"/i
  );
});

test('renderSelfHostStatusText reports dev as the public channel label for the publicdev ring', () => {
  const text = renderSelfHostStatusText(
    {
      channel: 'publicdev',
      mode: 'user',
      serviceName: 'happier-server-dev',
      serverUrl: 'http://127.0.0.1:3005',
      healthy: true,
      service: { active: true, enabled: true },
      versions: { server: '1.2.3-dev.1', uiWeb: '9.9.9-dev.2' },
      autoUpdate: {
        label: 'happier-server-dev-updater',
        job: { active: true, enabled: true },
        configured: { enabled: true, intervalMinutes: 60 },
      },
      updatedAt: '2026-02-15T00:00:00.000Z',
    },
    { colors: false },
  );

  assert.match(text, /channel:\s*dev/);
  assert.match(text, /service:\s*happier-server-dev/);
});

test('resolveSelfHostReleaseTargets maps the publicdev ring to dev rolling tags', () => {
  const targets = resolveSelfHostReleaseTargets('publicdev');
  assert.equal(targets.serverTag, 'server-dev');
  assert.deepEqual(targets.serverTags, ['server-dev', 'server-preview', 'server-stable']);
});

test('resolveSelfHostReleaseTargets preserves stable release tags without fallback churn', () => {
  const targets = resolveSelfHostReleaseTargets('stable');
  assert.equal(targets.serverTag, 'server-stable');
  assert.deepEqual(targets.serverTags, ['server-stable']);
});

test('buildUpdaterScheduledTaskCreateArgs uses DAILY schedule when at is provided', () => {
  const args = buildUpdaterScheduledTaskCreateArgs({
    backend: 'schtasks-user',
    taskName: 'Happier\\\\happier-server-updater',
    definitionPath: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\services\\\\happier-server-updater.ps1',
    at: '03:15',
    windowsLauncher: { sourcePath: 'C:\\package\\happier-service-launcher.exe', version: 'test' },
  });
  assert.ok(args.includes('DAILY'));
  assert.ok(args.includes('03:15'));
  assert.equal(args.includes('MINUTE'), false);
});

test('buildUpdaterScheduledTaskCreateArgs uses the native windowless launcher for user tasks', () => {
  const plan = planUpdaterScheduledTaskCreate({
    backend: 'schtasks-user',
    taskName: 'Happier\\\\happier-server-updater',
    definitionPath: 'C:\\\\Users\\\\me\\\\.happier\\\\self-host\\\\services\\\\happier-server-updater.ps1',
    windowsLauncher: { sourcePath: 'C:\\package\\happier-service-launcher.exe', version: 'test' },
  });
  const args = plan.args;
  const action = args[args.indexOf('/TR') + 1];
  assert.equal(plan.copies.length, 1);
  assert.equal(plan.copies[0].validation, 'windows-service-launcher-x64-v1');
  assert.ok(action.includes(plan.copies[0].destinationPath));
  assert.match(action, /^".*happier-service-launcher\.exe" --wrapper /);
  assert.match(action, /--diagnostic-log /);
  assert.doesNotMatch(action, /powershell\.exe/);
});

test('mergeEnvTextWithDefaults preserves overrides while backfilling new default keys', () => {
  const defaults = renderServerEnvFile({
    port: 3005,
    host: '127.0.0.1',
    dataDir: '/var/lib/happier',
    filesDir: '/var/lib/happier/files',
    dbDir: '/var/lib/happier/pglite',
  });
  const existing = [
    ...defaults
      .split('\n')
      .filter((line) => !line.startsWith('HAPPIER_SQLITE_AUTO_MIGRATE=') && !line.startsWith('HAPPIER_SQLITE_MIGRATIONS_DIR=')),
    'PORT=7777',
    'FOO=bar',
    '',
  ].join('\n');

  const merged = mergeEnvTextWithDefaults(existing, defaults);
  assert.match(merged, /PORT=7777/);
  assert.match(merged, /HAPPIER_SQLITE_AUTO_MIGRATE=1/);
  assert.match(merged, /HAPPIER_SQLITE_MIGRATIONS_DIR=\/var\/lib\/happier\/migrations\/sqlite/);
  assert.match(merged, /FOO=bar/);
});

test('renderSelfHostStatusText reports versions, health, and auto-update config separately from job state', () => {
  const text = renderSelfHostStatusText(
    {
      channel: 'preview',
      mode: 'user',
      serviceName: 'happier-server',
      serverUrl: 'http://127.0.0.1:3005',
      healthy: true,
      service: { active: true, enabled: true },
      versions: { server: '1.2.3-preview.1', uiWeb: '9.9.9-preview.2' },
      autoUpdate: {
        label: 'happier-server-updater',
        job: { active: true, enabled: true },
        configured: { enabled: true, intervalMinutes: 60 },
      },
      updatedAt: '2026-02-15T00:00:00.000Z',
    },
    { colors: false },
  );

  assert.match(text, /channel:\s*preview/);
  assert.match(text, /mode:\s*user/);
  assert.match(text, /url:\s*http:\/\/127\.0\.0\.1:3005/);
  assert.match(text, /health:\s*ok/);
  assert.match(text, /server:\s*1\.2\.3-preview\.1/);
  assert.match(text, /ui-web:\s*9\.9\.9-preview\.2/);
  assert.match(text, /auto-update:\s*configured enabled \(every 60m\); job enabled, active/);
  assert.match(text, /updated:\s*2026-02-15T00:00:00\.000Z/);
});

test('renderSelfHostStatusText shows disabled auto-update config even if job state is unknown', () => {
  const text = renderSelfHostStatusText(
    {
      channel: 'stable',
      mode: 'user',
      serviceName: 'happier-server',
      serverUrl: 'http://127.0.0.1:3005',
      healthy: false,
      service: { active: null, enabled: null },
      versions: { server: null, uiWeb: null },
      autoUpdate: {
        label: 'happier-server-updater',
        job: { active: null, enabled: null },
        configured: { enabled: false, intervalMinutes: 1440 },
      },
      updatedAt: null,
    },
    { colors: false },
  );

  assert.match(text, /auto-update:\s*configured disabled; job unknown/);
  assert.match(text, /health:\s*failed/);
});

test('buildSelfHostDoctorChecks does not require external archive or minisign tools', () => {
  const checks = buildSelfHostDoctorChecks(
    {
      platform: 'linux',
      mode: 'user',
      serverBinaryPath: '/home/me/.happier/self-host/bin/happier-server',
      configEnvPath: '/home/me/.happier/self-host/config/server.env',
      uiWebCurrentDir: '/home/me/.happier/self-host/ui-web/current',
    },
    {
      state: { uiWeb: { installed: true } },
      commandExists: (name) => name === 'systemctl',
      pathExists: (p) => p.endsWith('happier-server') || p.endsWith('server.env') || p.endsWith('index.html'),
    },
  );

  assert.equal(checks.some((c) => c.name === 'tar'), false);
  assert.ok(checks.find((c) => c.name === 'systemctl')?.ok);
  assert.equal(checks.some((c) => c.name === 'minisign'), false);
  assert.ok(checks.find((c) => c.name === 'ui-web')?.ok);
});

test('buildSelfHostDoctorChecks flags missing ui-web bundle when state expects ui-web installed', () => {
  const checks = buildSelfHostDoctorChecks(
    {
      platform: 'linux',
      mode: 'user',
      serverBinaryPath: '/home/me/.happier/self-host/bin/happier-server',
      configEnvPath: '/home/me/.happier/self-host/config/server.env',
      uiWebCurrentDir: '/home/me/.happier/self-host/ui-web/current',
    },
    {
      state: { uiWeb: { installed: true } },
      commandExists: () => true,
      pathExists: (p) => !p.endsWith('index.html'),
    },
  );

  assert.equal(checks.find((c) => c.name === 'ui-web')?.ok, false);
});

test('normalizeSelfHostAutoUpdateState upgrades legacy boolean config to structured config', () => {
  assert.deepEqual(
    normalizeSelfHostAutoUpdateState({ autoUpdate: true }, { fallbackIntervalMinutes: 1440 }),
    { enabled: true, intervalMinutes: 1440, at: '' },
  );
  assert.deepEqual(
    normalizeSelfHostAutoUpdateState({ autoUpdate: false }, { fallbackIntervalMinutes: 1440 }),
    { enabled: false, intervalMinutes: 1440, at: '' },
  );
});

test('normalizeSelfHostAutoUpdateState preserves explicit interval and bounds invalid values', () => {
  assert.deepEqual(
    normalizeSelfHostAutoUpdateState({ autoUpdate: { enabled: true, intervalMinutes: 60 } }, { fallbackIntervalMinutes: 1440 }),
    { enabled: true, intervalMinutes: 60, at: '' },
  );
  assert.deepEqual(
    normalizeSelfHostAutoUpdateState({ autoUpdate: { enabled: true, intervalMinutes: 0 } }, { fallbackIntervalMinutes: 1440 }),
    { enabled: true, intervalMinutes: 1440, at: '' },
  );
  assert.deepEqual(
    normalizeSelfHostAutoUpdateState({}, { fallbackIntervalMinutes: 1440 }),
    { enabled: false, intervalMinutes: 1440, at: '' },
  );
});

test('decideSelfHostAutoUpdateReconcile maps configured state to an install/uninstall action', () => {
  assert.deepEqual(
    decideSelfHostAutoUpdateReconcile({ autoUpdate: true }, { fallbackIntervalMinutes: 1440 }),
    { action: 'install', enabled: true, intervalMinutes: 1440, at: '' },
  );
  assert.deepEqual(
    decideSelfHostAutoUpdateReconcile({ autoUpdate: false }, { fallbackIntervalMinutes: 1440 }),
    { action: 'uninstall', enabled: false, intervalMinutes: 1440, at: '' },
  );
  assert.deepEqual(
    decideSelfHostAutoUpdateReconcile({}, { fallbackIntervalMinutes: 1440 }),
    { action: 'uninstall', enabled: false, intervalMinutes: 1440, at: '' },
  );
});


test('self-host rejects a missing Windows task launcher before entering runtime mutation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'happier-self-host-launcher-preflight-'));
  const priorExecPath = process.execPath;
  try {
    // Process executable identity is the native asset filesystem boundary.
    process.execPath = join(root, 'hstack.exe');
    const config = {
      ...resolveSelfHostDefaults({ platform: 'win32', mode: 'user', channel: 'preview', homeDir: root }),
      platform: 'win32', mode: 'user', channel: 'preview',
      configEnvPath: join(root, 'config', 'server.env'),
      installRoot: join(root, 'runtime'),
      serverBinaryPath: join(root, 'runtime', 'happier-server.exe'),
      serverStdoutLogPath: join(root, 'server.out.log'),
      serverStderrLogPath: join(root, 'server.err.log'),
    };
    let mutationStarted = false;
    await assert.rejects(selfHostRuntimeModule.runSelfHostRuntimeMutationWithServiceRecovery({
      config,
      mutateRuntime: async () => { mutationStarted = true; return {}; },
    }), /launcher is unavailable/u);
    assert.equal(mutationStarted, false);
  } finally {
    process.execPath = priorExecPath;
    await rm(root, { recursive: true, force: true });
  }
});
