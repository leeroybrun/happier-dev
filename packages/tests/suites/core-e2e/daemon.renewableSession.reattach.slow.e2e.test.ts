import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import {
  CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_RELATIVE_PATH,
  readConnectedAccountRequestAuthCapabilityFile,
} from '@happier-dev/agents/request-auth';

import { resolveConnectedServicesMaterializationBaseDir } from '../../../../apps/cli/src/daemon/connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { readEncryptedAccountWritePolicy, upsertEncryptedAccountSettingsV2 } from '../../src/testkit/accountSettings';
import { createTestAuth, createTestTerminalAuth } from '../../src/testkit/auth';
import { seedCliAuthForTestAccount } from '../../src/testkit/cliAuth';
import {
  CLAUDE_CODE_E2E_OAUTH_SCOPE,
  CLAUDE_SUBSCRIPTION_SERVICE_ID,
  createConnectedServiceProfile,
  spawnConnectedClaudeSession,
  startConnectedServiceRecoveryTokenServer,
} from '../../src/testkit/connectedServicesRecovery';
import { daemonControlPostJson } from '../../src/testkit/daemon/controlServerClient';
import { replaceTestDaemonWithoutStoppingSessions, startTestDaemon } from '../../src/testkit/daemon/daemon';
import { fakeClaudeFixturePath } from '../../src/testkit/fakeClaude';
import { fetchMachineIdentity } from '../../src/testkit/machineIdentity';
import { reserveAvailablePort } from '../../src/testkit/network/reserveAvailablePort';
import { repoRootDir } from '../../src/testkit/paths';
import { startServerLight } from '../../src/testkit/process/serverLight';
import { withWorkspaceSourceRuntime } from '../../src/testkit/process/tsxImportHook';
import { applyNoInstalledAgentsEnv } from '../../src/testkit/providers/harness/harnessEnv';
import { createRunDirs } from '../../src/testkit/runDir';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'core' });

it('publishes the replacement Machine while retained renewable Session authentication is still recovering', async () => {
  const testDir = run.testDir('daemon-reattach-renewable-session');
  const daemonHomeDir = join(testDir, 'daemon-home');
  const workspaceDir = join(testDir, 'workspace');
  const fakeClaudeLogPath = join(testDir, 'claude.jsonl');
  await mkdir(workspaceDir, { recursive: true });
  const port = await reserveAvailablePort();
  const server = await startServerLight({
    testDir, dbProvider: 'sqlite', port,
    extraEnv: { HAPPIER_CANONICAL_SERVER_URL: `http://127.0.0.1:${port}` },
  });
  const vendor = await startConnectedServiceRecoveryTokenServer({
    respond: () => ({ status: 503, body: {} }),
  });
  let original: Awaited<ReturnType<typeof startTestDaemon>> | undefined;
  let replacement: Awaited<ReturnType<typeof replaceTestDaemonWithoutStoppingSessions>> | undefined;
  const released = join(testDir, 'release-auth-read');
  const entered = join(testDir, 'auth-read-entered');
  const armed = join(testDir, 'arm-auth-read');
  const gateModule = join(testDir, 'hold-retained-auth-read.mjs');
  try {
    // The Daemon owns both the retained runner marker and its request-auth file.
    // Delay the replacement's filesystem read until Home sees the Machine.
    await writeFile(gateModule, `
      import fs from 'node:fs/promises';
      import { syncBuiltinESMExports } from 'node:module';
      import { setTimeout } from 'node:timers/promises';
      const open = fs.open;
      fs.open = async (path, ...args) => {
        if (typeof path === 'string' && path.endsWith(${JSON.stringify(sep + CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_RELATIVE_PATH)})
          && typeof args[0] === 'number' && (args[0] & 3) === 0
          && await fs.stat(${JSON.stringify(armed)}).catch(() => null)) {
          await fs.writeFile(${JSON.stringify(entered)}, '');
          while (!await fs.stat(${JSON.stringify(released)}).catch(() => null)) await setTimeout(50);
        }
        return open(path, ...args);
      };
      syncBuiltinESMExports();
    `);
    const auth = await createTestAuth(server.baseUrl);
    const terminal = await createTestTerminalAuth(server.baseUrl, auth);
    const { serverId, machineId } = await seedCliAuthForTestAccount({
      cliHome: daemonHomeDir, serverUrl: server.baseUrl, auth: terminal, mode: 'legacy',
    });
    const accountSecret = auth.accountSigningSeed;
    await upsertEncryptedAccountSettingsV2({
      baseUrl: server.baseUrl, token: auth.token, secret: accountSecret,
      writePolicy: await readEncryptedAccountWritePolicy({ baseUrl: server.baseUrl, token: auth.token }),
      settings: { claudeRemoteAgentSdkEnabled: true },
    });
    await createConnectedServiceProfile({
      fixture: { serverBaseUrl: server.baseUrl, auth, accountSecret },
      serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID, profileId: 'work',
      providerEmail: 'claude@example.test', idToken: null, scope: CLAUDE_CODE_E2E_OAUTH_SCOPE,
    });
    const env = {
      ...applyNoInstalledAgentsEnv({ home: join(testDir, 'agent-home'), env: process.env }),
      CI: '1', HAPPIER_VARIANT: 'dev', HAPPIER_DISABLE_CAFFEINATE: '1',
      HAPPIER_HOME_DIR: daemonHomeDir, HAPPIER_SERVER_URL: server.baseUrl, HAPPIER_WEBAPP_URL: server.baseUrl,
      HAPPIER_CLAUDE_PATH: fakeClaudeFixturePath(), HAPPIER_E2E_FAKE_CLAUDE_LOG: fakeClaudeLogPath,
      HAPPIER_E2E_FAKE_CLAUDE_REQUIRE_NATIVE_OAUTH: '1',
      HAPPIER_CONNECTED_SERVICES_CLAUDE_SUBSCRIPTION_OAUTH_TOKEN_URL: vendor.tokenUrl,
      HAPPIER_CONNECTED_SERVICES_CLAUDE_SUBSCRIPTION_USAGE_URL: new URL('/api/oauth/usage', vendor.tokenUrl).href,
      HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0',
      HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1',
      NODE_OPTIONS: `${withWorkspaceSourceRuntime(process.env).NODE_OPTIONS} --import ${pathToFileURL(
        resolve(repoRootDir(), 'packages/tests/src/fixtures/fake-claude-oauth-profile.mjs')).href} --import ${pathToFileURL(gateModule).href}`,
    };
    original = await startTestDaemon({
      testDir, happyHomeDir: daemonHomeDir, env, cleanupDescendantsOnExit: false, requireMachineControlReady: true,
    });
    const sessionId = await spawnConnectedClaudeSession({
      fixture: { server, serverBaseUrl: server.baseUrl, auth, accountSecret, daemon: original, daemonHomeDir, workspaceDir, serverId,
        daemonPort: original.state.httpPort, controlToken: original.state.controlToken, fakeClaudeLogPath, fakeClaudeScenario: null },
      sessionId: randomUUID(), profileId: 'work',
    });
    const runnerLogs = join(daemonHomeDir, 'logs');
    await waitFor(async () => {
      const names = await readdir(runnerLogs);
      const logs = await Promise.all(names.filter(name => /-pid-\d+\.log$/u.test(name))
        .map(name => readFile(join(runnerLogs, name), 'utf8')));
      return logs.some(log => log.includes('"phase":"runtime_controls"') && log.includes(sessionId));
    }, { timeoutMs: 20_000, context: 'the original Session finishes runner startup' });
    const materialized = resolveConnectedServicesMaterializationBaseDir(daemonHomeDir);
    const files = await readdir(materialized, { recursive: true });
    const capabilities = files.filter(path => path.endsWith(sep + CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_RELATIVE_PATH));
    expect(capabilities).toHaveLength(1);
    const capabilityPath = join(materialized, capabilities[0]!);
    const previous = await readConnectedAccountRequestAuthCapabilityFile(capabilityPath);
    expect(previous?.httpPort).toBe(original.state.httpPort);

    const replacementStartedAt = Date.now();
    replacement = await replaceTestDaemonWithoutStoppingSessions({
      testDir, happyHomeDir: daemonHomeDir, originalDaemon: original, requireMachineControlReady: true,
      env: { ...env, HAPPIER_E2E_DAEMON_STARTUP_PHASE_TIMEOUT_MS: '60000' },
      afterOriginalDaemonExit: () => writeFile(armed, ''),
    });
    await waitFor(async () => Boolean(await stat(entered).catch(() => null)), {
      timeoutMs: 20_000, context: 'replacement reads the retained request-auth capability',
    });
    await waitFor(async () => {
      const machine = await fetchMachineIdentity({ baseUrl: server.baseUrl, token: auth.token, machineId });
      return machine.active === true && (machine.activeAt ?? 0) >= replacementStartedAt;
    }, { timeoutMs: 20_000, context: 'Home sees the replacement Machine during retained auth recovery' });
    expect((await readConnectedAccountRequestAuthCapabilityFile(capabilityPath))?.capability === previous?.capability).toBe(true);

    await writeFile(released, '');
    await waitFor(async () => {
      const recovered = await readConnectedAccountRequestAuthCapabilityFile(capabilityPath);
      return recovered?.httpPort === replacement?.state.httpPort && recovered?.capability !== previous?.capability;
    }, { timeoutMs: 20_000, context: 'the retained Session receives its replacement request-auth capability' });
    const retained = await daemonControlPostJson<{ children: Array<{ happySessionId: string }> }>({
      port: replacement.state.httpPort, path: '/list', controlToken: replacement.state.controlToken,
    });
    expect(retained.data.children.some(child => child.happySessionId === sessionId)).toBe(true);
  } finally {
    await writeFile(released, '');
    try {
      await (replacement ?? original)?.stop();
    } finally {
      try { await original?.proc.stop(); }
      finally { await Promise.all([server.stop(), vendor.stop()]); }
    }
  }
}, 360_000);
