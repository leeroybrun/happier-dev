import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { accountSettingsParse } from '@happier-dev/protocol';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { configuration, reloadConfiguration } from '@/configuration';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { createAccountPluginSettingsRecordStorage } from '@/plugins/runtime/context/accountPluginSettingsRecordStorage';
import { writeExecutableShim } from '@/testkit/fs/executableShim';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAgentSessionRunnerFactoryBinding } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import {
  resetActiveAccountSettingsSnapshotForTests,
  setActiveAccountSettingsSnapshot,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import type { startDaemonControlServer } from '@/daemon/controlServer';
import { createDaemonSessionMutationCustody } from '../connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import { materializeConnectedServicesForSpawn } from '../connectedServices/materialize/materializeConnectedServicesForSpawn';
import { resolveConnectedServicesMaterializationBaseDir } from '../connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { resolveRequesterSessionRuntimeDirectories } from '../sessionEncryption/requesterSessionRuntimeDirectories';
import { startDaemonSessionControlRuntime } from './startDaemonSessionControlRuntime';

const boundary = vi.hoisted(() => ({ input: null as unknown }));
vi.mock('@/daemon/controlServer', () => ({
  startDaemonControlServer: async (input: unknown) => {
    boundary.input = input;
    return { port: 44124, stop: async () => {} };
  },
}));

const env = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_OPENCODE_PATH', 'XDG_DATA_HOME']);

afterEach(() => {
  vi.restoreAllMocks();
  resetActiveAccountSettingsSnapshotForTests();
  env.restore();
  reloadConfiguration();
  boundary.input = null;
});

describe('daemon own_conversation where Agents run as a separate user', () => {
  it.each([
    ['refuses a guest', 'guest', false, true, false, 'own_conversation_unavailable'],
    ['refuses a guest whose start the Home signed', 'guest', true, true, false, 'own_conversation_unavailable'],
    ['refuses a guest still running that way after the setting was switched off', 'guest', false, false, true, 'own_conversation_unavailable'],
    ['reads for the owner', 'owner', false, true, true, undefined],
    ['reads for a guest where Agents run as the owner', 'guest', false, false, false, undefined],
    ['reads the guest’s materialized native conversation', 'guest', false, false, false, undefined, true],
    ['reads the scoped guest’s native conversation by its Session ID', 'guest', true, false, false, undefined, true],
  ] as const)('%s', async (_case, requesterAccountId, scoped, isolated, startedSeparately, refusal, nativeGuest?: true) => {
    if (nativeGuest && process.platform === 'win32') return;
    const home = await mkdtemp(join(tmpdir(), 'happier-own-conversation-'));
    env.patch({ HAPPIER_HOME_DIR: home });
    reloadConfiguration();

    const credentials = {
      token: 'test-token',
      encryption: { type: 'legacy' as const, secret: new Uint8Array(32).fill(1) },
    };
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    setActiveAccountSettingsSnapshot({
      source: 'network',
      settings: accountSettingsParse({}),
      rawSettings: {},
      settingsSecretsReadKeys: [],
      settingsVersion: 1,
      loadedAtMs: Date.now(),
      scopeKey,
    });

    const sessionId = 'own-conversation-1';
    const attribution = { accountId: requesterAccountId, machineId: 'm1', serverId: configuration.activeServerId, installationId: 'inst-1' };
    const requesterRuntime = {
      credentials,
      bootstrap: {
        attribution,
        serverHttpBaseUrl: configuration.apiServerUrl,
        refreshAccountSettings: async () => true,
      },
      isCurrent: async () => true,
      readAccountSettingsSnapshot: () => ({
        source: 'network' as const,
        settings: accountSettingsParse({}),
        rawSettings: {},
        settingsSecretsReadKeys: [],
        settingsVersion: 1,
        loadedAtMs: Date.now(),
        scopeKey,
      }),
    };
    const trackedSession = { trackingKey: legacyPidSessionTrackingKey(process.pid), startedBy: 'daemon' as const, happySessionId: sessionId, pid: process.pid, ...(scoped ? { scopedSessionRequester: { attribution, homeServerIdentityId: 'home' } }
      : { requesterWorkAttributionV1: attribution }) };
    const trackedSessionsByKey = new Map([
      [trackedSession.trackingKey, trackedSession],
    ]);
    const materialization = scoped ? undefined : { v: 1 as const, id: 'guest-conversation-home' };
    const materializationBaseDir = resolveConnectedServicesMaterializationBaseDir(home);
    const retainedAgent = createAgentSessionRunnerFactoryBinding({
      v: 1,
      pluginId: 'acme.agent',
      pluginVersion: '1.0.0',
      agentId: 'codex',
      localAgentId: 'codex',
      sourceCustody: {
        kind: 'managed',
        immutableGenerationId: `sha256:${'2'.repeat(64)}`,
        installSource: 'npm',
      },
      locator: { module: './runtime.mjs', export: 'createRuntime', runtimeApiVersion: 1 },
      normalizedModulePath: '/immutable/runtime.mjs',
      loadMode: 'immutable-js',
    });

    const daemon = await startDaemonSessionControlRuntime({
      machineId: 'm1',
      serverId: configuration.activeServerId,
      serverBaseUrl: configuration.apiServerUrl,
      daemonSessionMutationCustody: createDaemonSessionMutationCustody({ credentials }),
      credentials,
      api: {} as never,
      externalActionAccountId: 'owner',
      agentIsolation: { read: () => ({ enabled: isolated, workspaceRoots: [], ...(isolated ? { memberProvisioning: 'linuxUsersV1' as const } : {}),
        status: isolated ? { kind: 'effective', platform: 'linux', agentUser: 'happier-agent', workspaceRoots: [] } : { kind: 'disabled' } }) },
      connectedServicesMaterializationBaseDir: materializationBaseDir,
      getConnectedServiceRefreshCoordinator: () => null,
      getConnectedServiceQuotasCoordinator: () => null,
      trackedSessionsByKey,
      spawnAwaiterByKey: new Map(),
      spawnResultResolverByKey: new Map(),
      spawnWebhookTimeoutByKey: new Map(),
      getApiMachineForSessions: () => null,
      spawnResourceCleanupByKey: new Map(),
      sessionAttachCleanupByKey: new Map(),
      connectedServicesRestartRequestedSessions: new Set(),
      beforeShutdown: async () => {},
      onHappySessionWebhook: async () => {},
      requestShutdown: () => {},
      resolveRequesterSessionRuntimeContext: async () => requesterRuntime as never,
      releaseRequesterSessionRuntimeContext: async () => {},
      processEnv: {},
    });

    let runtime: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
    try {
      if (nativeGuest) {
        const installedData = join(home, 'installed-data');
        await mkdir(installedData);
        const executable = await writeExecutableShim({ dir: home, fileName: 'opencode', contents: `#!${process.execPath}
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
if (process.argv.includes('--version')) { console.log('1.19.6'); process.exit(0); }
createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/global/health') return res.end(JSON.stringify({healthy:true, version:'1.19.6'}));
  const sessionId = 'ses_guest';
  let marker;
  try { marker = readFileSync(join(process.env.XDG_DATA_HOME, sessionId), 'utf8'); }
  catch { return res.writeHead(404).end('{}'); }
  const time = {created:1700000000000, updated:1700000000000};
  if (path === '/session/' + sessionId) return res.end(JSON.stringify({id:sessionId, directory:${JSON.stringify(home)}, time}));
  if (path === '/session/' + sessionId + '/message') return res.end(JSON.stringify([
    {info:{id:'msg_guest',role:'user',time},parts:[{id:'p1',type:'text',text:marker}]}
  ]));
  res.writeHead(404).end('{}');
}).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1');
` });
        env.patch({ HAPPIER_OPENCODE_PATH: executable, XDG_DATA_HOME: installedData });
        runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
          runtimeOptions: {
            pluginIds: ['happier.agent.opencode'],
            accountSettingsRecordAdapter: createAccountPluginSettingsRecordStorage({
              readCredentials: async () => ({ token: 'settings-fixture', encryption: null }),
              isCurrentAccount: () => true,
              http: {
                get: async url => {
                  const { pathname } = new URL(url);
                  if (pathname === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
                  if (pathname.startsWith('/v1/account/plugin-settings/')) return { status: 200, data: { status: 'absent' } };
                  throw new Error(`Unexpected fixture GET ${pathname}`);
                },
                post: async () => { throw new Error('Unexpected fixture write'); },
              },
            }),
          } });
        const directories = resolveRequesterSessionRuntimeDirectories({
          activeServerDir: configuration.activeServerDir, connectedServicesMaterializationBaseDir: materializationBaseDir,
          attribution: scoped ? { accountId: 'owner' } : attribution,
        });
        const launch = await materializeConnectedServicesForSpawn({
          agentId: 'opencode', materializationKey: materialization?.id ?? sessionId, retainedForSession: true,
          activeServerDir: directories.activeServerDir, baseDir: directories.connectedServicesMaterializationBaseDir,
          recordsByServiceId: new Map(), nativeHomeOnly: true, allowNativeAccountState: false,
        });
        if (!launch?.env.XDG_DATA_HOME) throw new Error('Expected the guest launch’s OpenCode data home');
        await writeFile(join(launch.env.XDG_DATA_HOME, 'ses_guest'), 'guest native message');
      }
      const control = boundary.input as Parameters<typeof startDaemonControlServer>[0];
      const dispatch = (operation: Parameters<NonNullable<typeof control.agentRuntimeDaemonServices>['dispatch']>[0]['operation']) =>
        control.agentRuntimeDaemonServices!.dispatch(
          { v: 1, context: { token: 'runner-token', sessionId }, operation },
          {
            sessionId,
            trackedSession: trackedSession as never,
            runner: { runnerId: 'runner-1', pid: process.pid, generationId: 'gen-1' } as never,
            retainedAgent,
            invocationContext: { cwd: home, environment: {}, providerBindingActive: false },
            isCurrent: async () => true,
          },
        );
      if (nativeGuest) {
        const request = {
          machineId: 'm1',
          agentId: 'opencode',
          remoteSessionId: 'ses_guest',
          source: { kind: 'opencodeServer', managedEndpoint: true, directory: home },
        } as const;
        const page = await dispatch({
          kind: 'own_conversation.page', materialization, request: { ...request, direction: 'older' },
        });
        expect(page, JSON.stringify(page)).toMatchObject({
          ok: true, result: { kind: 'own_conversation.page', answer: { ok: true } },
        });
        expect(JSON.stringify(page)).toContain('guest native message');

        const follow = await dispatch({
          kind: 'own_conversation.read_after', materialization, request: { ...request, cursor: 'tail' },
        });
        expect(follow, JSON.stringify(follow)).toMatchObject({
          ok: true, result: { kind: 'own_conversation.read_after', answer: { ok: true, nextCursor: expect.any(String) } },
        });
      } else {
        const answer = await dispatch({
          kind: 'own_conversation.page',
          ...(startedSeparately ? { agentRunsAsAnotherUser: true as const } : {}),
          request: {
            machineId: 'm1', agentId: 'codex', remoteSessionId: 'conversation-1',
            source: { kind: 'codexHome', home: 'user', homePath: join(home, 'codex') }, direction: 'older',
          },
        });
        // Past the refusal the reader answers for itself: no conversation lies in this folder.
        expect(answer.ok ? undefined : answer.error.code).toBe(refusal);
      }
    } finally {
      await daemon.stopControlServer();
      await runtime?.dispose();
      await rm(home, { recursive: true, force: true });
    }
  });
});
