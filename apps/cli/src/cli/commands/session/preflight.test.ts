import axios, { AxiosError, AxiosHeaders } from 'axios';
import { io } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { socketRpcCodec } from '@happier-dev/sync-client';

import { decodeStoredCredentials } from '@/persistence';
import { bindApiSessionSocketMock, createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';

import { captureConsoleText } from '@/testkit/logger/captureOutput';
import { handleSessionCommand } from './handleSessionCommand';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const target = ['--machine-id', 'private-machine-id', '--path', '/private/project', '--agent', 'codex'];

const inaccessibleMachineChecks = {
  remoteMachine: { status: 'not_ready', code: 'access_denied' },
  workspacePath: { status: 'unknown' },
  agent: { status: 'unknown', code: 'access_denied' },
};

describe('session preflight', () => {
  it('reports the signed-out state without disclosing the target or guessing remote readiness', async () => {
    const output = captureConsoleText();
    const exitCode = process.exitCode;
    try {
      await handleSessionCommand(['preflight', ...target, '--json'], { readCredentialsFn: async () => null });

      expect(JSON.parse(output.text())).toEqual({
        v: 1, kind: 'session_preflight', ok: false, error: { code: 'session_preflight_not_ready', checks: {
          relayAuth: { status: 'not_ready', code: 'not_authenticated' },
          localDaemon: { status: expect.stringMatching(/^(ready|not_ready|unknown)$/u) },
          remoteMachine: { status: 'unknown' },
          workspacePath: { status: 'unknown' },
          agent: { status: 'unknown', code: 'machine_agent_inventory_unavailable' },
        } },
      });
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = exitCode;
      output.restore();
    }
  });

  it.each([
    { scenario: 'missing Machine', requestedMachineId: 'private-missing-machine-id', directory: 'timeout', inventory: 'timeout',
      expected: inaccessibleMachineChecks },
    { scenario: 'inaccessible Machine', requestedMachineId: 'private-shared-machine-id', directory: 'timeout', inventory: 'timeout',
      expected: inaccessibleMachineChecks },
    { scenario: 'ready Machine, directory and Agent', directory: 'ready', inventory: 'ready', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'ready' },
      agent: { status: 'ready' },
    } },
    { scenario: 'ready shared Machine while the local daemon is stopped', requestedMachineId: 'private-shared-machine-id',
      hasSharedGrant: true, agentId: 'opencode', directory: 'ready', inventory: 'unknownSignIn', expected: {
        remoteMachine: { status: 'ready' },
        workspacePath: { status: 'ready' },
        agent: { status: 'ready' },
      } },
    { scenario: 'runnable OpenCode with unknown native sign-in', agentId: 'opencode', directory: 'ready', inventory: 'unknownSignIn', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'ready' },
      agent: { status: 'ready' },
    } },
    { scenario: 'runnable Agent with known signed-out status', directory: 'ready', inventory: 'signedOut', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'ready' },
      agent: { status: 'not_ready', code: 'needsSignIn' },
    } },
    { scenario: 'missing directory and uninstalled Agent', directory: 'missing', inventory: 'notInstalled', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'not_ready', code: 'directory_creation_required' },
      agent: { status: 'not_ready', code: 'notInstalled' },
    } },
    { scenario: 'malformed directory and unsupported Agent', directory: 'malformed', inventory: 'unsupported', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'unknown' },
      agent: { status: 'unknown', code: 'unsupported' },
    } },
    { scenario: 'Agent probe without a result', agentId: 'opencode', directory: 'ready', inventory: 'missingResult', expected: {
      remoteMachine: { status: 'ready' },
      workspacePath: { status: 'ready' },
      agent: { status: 'unknown', code: 'missing_result' },
    } },
    { scenario: 'RPC deadlines', directory: 'timeout', inventory: 'timeout', expected: {
      remoteMachine: { status: 'unknown' },
      workspacePath: { status: 'unknown' },
      agent: { status: 'unknown', code: 'machine_agent_inventory_unavailable' },
    } },
    { scenario: 'explicit Machine unavailability', directory: 'unavailable', inventory: 'timeout', expected: {
      remoteMachine: { status: 'not_ready', code: 'machine_unavailable' },
      workspacePath: { status: 'unknown' },
      agent: { status: 'unknown', code: 'machine_agent_inventory_unavailable' },
    } },
  ])('reports $scenario without preparing a Session', async ({ requestedMachineId = 'private-machine-id',
    hasSharedGrant = false, directory, inventory, expected, agentId = 'codex' }) => {
    const machineId = requestedMachineId;
    const accountId = 'requester';
    const machineOwners = new Map([
      ['private-machine-id', accountId],
      ['private-shared-machine-id', 'another-account'],
    ]);
    const visibleMachine = machineOwners.get(machineId) === accountId
      || (hasSharedGrant && machineId === 'private-shared-machine-id');
    const subject = Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url');
    const credentials = decodeStoredCredentials({ token: `e30.${subject}.signature` });
    if (!credentials) throw new Error('Invalid stored credential fixture');
    const content = { mode: 'plain' as const };
    const methods: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      if (new URL(url).pathname === '/v1/account/profile') return Response.json({ id: accountId });
      throw new Error('Unexpected Home request');
    });
    vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (new URL(String(url)).pathname !== `/v1/machines/${machineId}`) throw new Error('Unexpected Home read');
      if (!visibleMachine) {
        const headers = new AxiosHeaders();
        const config = { headers };
        throw new AxiosError('Request failed with status code 404', AxiosError.ERR_BAD_REQUEST, config, undefined, {
          status: 404, statusText: 'Not Found', data: { error: 'Machine not found' }, headers, config,
        });
      }
      return { status: 200, data: { machine: { id: machineId, active: true, kind: 'persistent', storageMode: 'plain',
        installationId: 'installation-1', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
        revokedAt: null, replacedByMachineId: null } } };
    });
    bindApiSessionSocketMock(vi.mocked(io), createApiSessionSocketStub({ emitWithAck: async (event, raw) => {
      if (event !== SOCKET_RPC_EVENTS.CALL || !raw || typeof raw !== 'object'
        || !('method' in raw) || typeof raw.method !== 'string' || !('params' in raw)) throw new Error('Unexpected RPC');
      expect(raw.method).toMatch(new RegExp(`^${machineId}:`, 'u'));
      const method = raw.method.slice(machineId.length + 1);
      const decoded = await socketRpcCodec.decodeRequestParams(content, raw.params, raw.method);
      methods.push(method);
      let result: unknown;
      switch (method) {
        case RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT:
          expect(decoded.params).toEqual({ directory: { kind: 'path', path: '/private/project' } });
          if (directory === 'timeout') throw new Error('operation has timed out');
          if (directory === 'unavailable') return { ok: false, error: 'private raw diagnostic', errorCode: 'machine_unavailable' };
          result = directory === 'malformed' ? { ok: true, directory: '/private/invalid-reply' }
            : { ok: true, directory: '/private/project', directoryKind: 'path', directoryCreationRequired: directory === 'missing', checkout: null };
          break;
        case RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE:
          result = { protocolVersion: 1, projection: { v: 2, generation: 1, familiesById: {}, agentsById: {
            [agentId]: { id: agentId, title: agentId, capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } },
          } } };
          break;
        case RPC_METHODS.CAPABILITIES_DETECT:
          expect(decoded.params).toEqual({ requests: [{ id: `cli.${agentId}`, params: { includeLoginStatus: true } }] });
          if (inventory === 'timeout') throw new Error('operation has timed out');
          result = { protocolVersion: 1, results: inventory === 'missingResult' ? {} : { [`cli.${agentId}`]: { ok: true, checkedAt: 1, data: {
            installed: inventory !== 'notInstalled', version: '1.2.3', latestVersion: '1.2.4', update: { supported: false, command: null },
            signIn: { status: inventory === 'unknownSignIn' ? 'unknown' : inventory === 'signedOut' ? 'signedOut' : 'signedIn', loginSupport: 'unsupported' },
            platform: inventory === 'unsupported' ? { supported: false, reason: 'os' } : { supported: true },
            install: { available: true, mode: 'managed', sizeBytes: null, guideUrl: null }, dependencies: [],
          } } } };
          break;
        default: throw new Error(`Unexpected RPC ${method}`);
      }
      return { ok: true, result: await socketRpcCodec.encodeResponse(content, result, decoded.callId) };
    } }));

    const output = captureConsoleText();
    const exitCode = process.exitCode;
    try {
      await handleSessionCommand(['preflight', '--machine-id', machineId, ...target.slice(2, -1), agentId, '--json'],
        { readCredentialsFn: async () => credentials });
      expect(methods.sort()).toEqual(visibleMachine ? [
        RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT,
        RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE,
        RPC_METHODS.CAPABILITIES_DETECT,
      ].sort() : []);
      const envelope = JSON.parse(output.text());
      const checks = envelope.ok ? envelope.data : envelope.error.checks;
      expect(envelope).toMatchObject({ v: 1, kind: 'session_preflight' });
      expect(checks).toEqual({ relayAuth: { status: 'ready' },
        localDaemon: { status: expect.stringMatching(/^(ready|not_ready|unknown)$/u) }, ...expected });
      if (hasSharedGrant) {
        expect(envelope).toMatchObject({ ok: true, data: { localDaemon: { status: 'not_ready' }, ...expected } });
        expect(process.exitCode).toBe(0);
      } else if (directory !== 'ready') {
        expect(envelope).toMatchObject({ ok: false, error: { code: 'session_preflight_not_ready' } });
        expect(process.exitCode).toBe(1);
      }
      expect(output.text()).not.toMatch(/\/private\/|private raw diagnostic|private-(?:missing-|shared-)?machine-id/u);
    } finally {
      process.exitCode = exitCode;
      output.restore();
    }
  });

  it('refuses a missing path before reading credentials', async () => {
    const output = captureConsoleText();
    const exitCode = process.exitCode;
    const readCredentialsFn = vi.fn(async () => null);
    try {
      await handleSessionCommand(['preflight', '--machine-id', 'remote', '--agent', 'codex', '--json'], { readCredentialsFn });
      expect(JSON.parse(output.text())).toMatchObject({
        v: 1, kind: 'session_preflight', ok: false, error: { code: 'invalid_arguments' },
      });
      expect(readCredentialsFn).not.toHaveBeenCalled();
    } finally {
      process.exitCode = exitCode;
      output.restore();
    }
  });
});
