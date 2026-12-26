import { chmod, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';

// Load the real dynamic Machine API graph during collection, not the test deadline.
import '@/api/api';
import { registerMachineSessionHandoffRpcHandlers } from '@/api/machine/sessionHandoff/handlers';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { withTempDir } from '@/testkit/fs/tempDir';
import { createWorkspaceSyncHandoffAdapter } from '@/workspaces/sync/workspaceSyncHandoffAdapter';

import { createTrackedSessionHandoffCoordinator } from './createTrackedSessionHandoffCoordinator';

const sessionId = `c${'v'.repeat(24)}`;

describe('a move to a computer whose Agent version cannot open the conversation', () => {
  let fixture: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | null = null;
  beforeAll(async () => {
    fixture = await createAdmittedPluginRuntimeFixture({
      controller: pluginReloadController, runtimeOptions: { pluginIds: ['happier.agent.opencode'] },
    });
  });
  afterAll(async () => { await fixture?.dispose(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  // Outputs of `opencode --version` from the released 1.19.6 and 2.6.7 binaries.
  it.each([
    { source: '1.19.6', target: 'opencode v2.6.7', names: /OpenCode 1\b.*OpenCode 2\b/u },
    { source: 'opencode v2.6.7', target: '1.19.6', names: /OpenCode 2\b.*OpenCode 1\b/u },
    { source: '1.14.41', target: '1.19.6', names: null },
    { source: '1.19.6', target: null, names: null },
  ])('from $source to $target is decided before the source starts', async ({ source, target, names }) => {
    await withTempDir('handoff-agent-version-', async root => {
      const executable = join(root, 'opencode');
      const install = async (version: string) => {
        await writeFile(executable, `#!/bin/sh\necho '${version}'\n`);
        await chmod(executable, 0o755);
      };
      vi.stubEnv('HAPPIER_OPENCODE_PATH', executable);
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        const path = new URL(String(url)).pathname;
        if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
        if (path === `/v2/sessions/${sessionId}`) return { status: 200, data: { session: createSessionRecordFixture({ id: sessionId,
          encryptionMode: 'plain', dataEncryptionKey: null, share: null,
          metadata: JSON.stringify({ machineId: 'source', path: root, runtimeDescriptorV1: { v: 1, agentId: 'opencode',
            agent: { backendMode: 'server', providerSessionId: 'ses_0199b7a4c3f0AbCdEfGhIjKlMn' } },
            opencodeSessionId: 'ses_0199b7a4c3f0AbCdEfGhIjKlMn' }) }) } };
        throw new Error(`Unexpected Home read ${path}`);
      });
      vi.spyOn(axios, 'request').mockImplementation(async config => await axios.get(config.url!, config));

      const receiving = new RpcHandlerManager({ scopePrefix: 'target', localMachineId: 'target', encryptionMode: 'plain',
        authorizeRequest: async () => ({ ok: true }), logger: () => undefined });
      registerMachineSessionHandoffRpcHandlers({ rpcHandlerManager: receiving, localMachineId: 'target',
        runtimeConfig: { activeServerDir: root },
        readHandoffTargetMachineMetadata: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }) });
      const coordinate = createTrackedSessionHandoffCoordinator({ expectedAccountServerId: 'server-1',
        readCredentials: async () => ({ token: 'owner-token', encryption: null }),
        callMachine: async ({ method, request }) => {
          expect(method).toBe(RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET);
          // The same process stands in for the other computer, which has its own OpenCode.
          if (target === null) await unlink(executable);
          else await install(target);
          return await receiving.invokeLocal(method, request, { rpcContext: { machineAdmission: {
            actorAccountId: 'alice', custodianAccountId: 'alice', machineId: 'target',
            installationId: 'target-installation', role: 'manage', encryptionMode: 'plain' } } });
        },
        workspaceSyncAdapter: createWorkspaceSyncHandoffAdapter({ sync: {} as never,
          bootstrap: async () => { throw new Error('Unexpected workspace bootstrap'); } }),
      });
      await install(source);
      const start = vi.fn(async () => ({ ok: false as const, errorCode: 'source_started', error: 'source_started' }));

      const result = await coordinate({ operationId: 'version-check',
        actionInput: { sessionId, targetMachineId: 'target', targetPath: '/target', stateTransfer: 'transfer' },
        start, signal: new AbortController().signal, publishOwnerUpdate: vi.fn() });

      // Another Account's own question gets no answer about this computer's Agent.
      expect(await receiving.invokeLocal(RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET, {
        sessionId, sourceMachineId: 'source', targetMachineId: 'target', targetPath: '/target', sourceSessionStorageMode: 'persisted',
        agentBundle: { agentId: 'opencode', format: 'v1' },
      }, { rpcContext: { machineAdmission: { actorAccountId: 'mallory', custodianAccountId: 'alice', machineId: 'target',
        installationId: 'target-installation', role: 'use', encryptionMode: 'plain' } } })).toMatchObject({ protocolVersion: 3 });
      if (target === null) {
        expect(result).toMatchObject({ ok: false, errorCode: 'agent_cli_missing' });
        expect(start).not.toHaveBeenCalled();
      } else if (names) {
        expect(result).toMatchObject({ ok: false, errorCode: 'handoff_target_agent_version_unsupported', error: expect.stringMatching(names) });
        expect(start).not.toHaveBeenCalled();
      } else {
        expect(result).toMatchObject({ errorCode: 'source_started' });
      }
    });
  });
});
