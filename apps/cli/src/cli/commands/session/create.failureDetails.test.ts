import { createServer } from 'node:http';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';

import { expect, it, vi } from 'vitest';
import { projectActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { SessionSpawnNewActionResultV1Schema, SessionSpawnNewResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { AccessibleMachineAccessV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { PluginAvailabilityActionHttpPathsV1 } from '@happier-dev/protocol/plugins/availability';

import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { captureConsoleJsonOutput, captureStdoutJsonOutput } from '@/testkit/logger/captureOutput';
import { configuration } from '@/configuration';
import { readStoredCredentials } from '@/persistence';

import { cmdSessionCreate } from './create';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { ConnectedServicesDefaultUnavailableError } from '@/session/services/spawnConnectedServicesDefaults';

it.each(['cs:explicit-account', 'cs:group:explicit-pool'])(
  'launches a Can-use member’s API-token Session with %s on the owner Machine', async auth => {
    const service = 'happier.agent.claude/claude-subscription';
    let selected: unknown;
    let spawnTarget: unknown;
    const inventoryRequests: unknown[] = [];
    const apiToken = 'hap_v1_11111111-1111-4111-8111-111111111111_' + 'A'.repeat(43);
    // Public Action HTTP only: real CLI parsing, Action input and auth resolution.
    const server = createServer(async (request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      if (request.method === 'GET' && request.url === '/v1/machines') {
        response.end(JSON.stringify([
          { id: 'owner-machine', role: 'use', accountId: 'owner' },
          { id: 'member-machine', role: 'manage', accountId: 'member' },
        ].map(({ id, role, accountId }) => ({ id, active: true, kind: 'persistent',
          revokedAt: null, replacedByMachineId: null,
          access: AccessibleMachineAccessV1Schema.parse({ custodian: { accountId, displayName: accountId },
            role, resourceMode: 'plain', accessState: 'ready' }),
        }))));
        return;
      }
      let body = '';
      for await (const chunk of request) body += String(chunk);
      const { requestId, input, target } = JSON.parse(body) as {
        requestId?: string; input?: Record<string, unknown>; target?: { kind: string; machineId?: string };
      };
      if (request.url === '/v1/actions/sessions.spawn.connected_services.list') {
        inventoryRequests.push({ target, bearer: request.headers.authorization, includeDefaults: input?.includeDefaults });
        response.end(JSON.stringify({ v: 1, actionId: 'sessions.spawn.connected_services.list', requestId,
          execution: target?.machineId === 'member-machine' && input?.includeDefaults === false ? { ok: true, result: {
            profileOptionsByServiceId: { [service]: [{ profileId: 'explicit-account', status: 'connected' }] },
            groupOptionsByServiceId: { [service]: [{ groupId: 'explicit-pool' }] },
          } } : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' } }));
        return;
      }
      selected = input?.connectedServices;
      spawnTarget = target;
      response.end(JSON.stringify({ v: 1, actionId: 'session.spawn_new', requestId, execution: { ok: true, result: {
        type: 'success', sessionId: 'explicit-auth-session', disposition: 'created',
        executionTarget: { serverId: configuration.activeServerId, machineId: 'owner-machine' },
        organizationPlacement: { sectionId: null, tagIds: [] }, initialInput: { status: 'notRequested' },
      } } }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected Action endpoint');
    const url = `http://127.0.0.1:${address.port}`;
    const previousExitCode = process.exitCode;
    try {
      process.exitCode = undefined;
      await withConfiguredDaemonTestHome({ prefix: 'session-explicit-auth-',
        env: { HAPPIER_SERVER_URL: url, HAPPIER_WEBAPP_URL: url } }, async () => {
        const output = captureStdoutJsonOutput();
        try {
          await cmdSessionCreate(['--machine-id', 'owner-machine', '--path', '/tmp/explicit-auth',
            '--agent', 'claude', '--auth', auth, '--json'], { readCredentialsFn: async () => ({
              token: apiToken, encryption: null, credentialProvenance: 'api_token',
            }) });
          expect(inventoryRequests).toEqual([{ target: { kind: 'machine', machineId: 'member-machine' },
            bearer: `Bearer ${apiToken}`, includeDefaults: false }]);
          expect(output.json()).toMatchObject({ ok: true, data: { session: { id: 'explicit-auth-session' } } });
          expect(selected).toMatchObject({ v: 2, bindingsByServiceId: { [service]: auth === 'cs:explicit-account'
            ? { source: 'connected', selection: 'profile', profileId: 'explicit-account' }
            : { source: 'connected', selection: 'group', groupId: 'explicit-pool' } } });
          expect(spawnTarget).toEqual({ kind: 'machine', machineId: 'owner-machine' });
        } finally { output.restore(); }
      });
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      process.exitCode = previousExitCode;
    }
  },
);

it('identifies Account purpose catalog unavailability in the exact FIN reload80 pool recipe', async () => {
  const refusal = new ConnectedServicesDefaultUnavailableError('connected_account_purpose_catalog_unavailable');
  const requests: string[] = [];
  // Only public Action HTTP is substituted. The canonical refusal producer,
  // auth parser, SDK transport and CLI error presenters remain real.
  const server = createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.writeHead(200, { 'content-type': 'application/json' });
    if (request.method === 'GET' && request.url === '/v1/machines') {
      response.end(JSON.stringify([{ id: '4af70cb8-88bb-4f41-86d7-94455e4f7e29', active: true, kind: 'persistent',
        revokedAt: null, replacedByMachineId: null,
        access: AccessibleMachineAccessV1Schema.parse({ custodian: { accountId: 'owner', displayName: 'Owner' },
          role: 'manage', resourceMode: 'plain', accessState: 'ready' }),
      }]));
      return;
    }
    let body = '';
    for await (const chunk of request) body += String(chunk);
    const { requestId } = JSON.parse(body) as { requestId?: string };
    if (request.url === '/v1/actions/session.spawn_new') {
      response.end(JSON.stringify({ v: 1, actionId: 'session.spawn_new', requestId,
        execution: { ok: true, result: { type: 'success', sessionId: 'fin-reload80-fixture', disposition: 'created',
          executionTarget: { serverId: configuration.activeServerId, machineId: '4af70cb8-88bb-4f41-86d7-94455e4f7e29' },
          organizationPlacement: { sectionId: null, tagIds: [] }, initialInput: { status: 'notRequested' } } } }));
      return;
    }
    response.end(JSON.stringify({ v: 1, actionId: 'sessions.spawn.connected_services.list', requestId,
      execution: { ok: false, errorCode: refusal.code, error: refusal.message, details: refusal.details } }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected Action endpoint');
  const url = `http://127.0.0.1:${address.port}`;
  const previousExitCode = process.exitCode;
  try {
    process.exitCode = undefined;
    await withConfiguredDaemonTestHome({ prefix: 'session-create-fin-reload80-',
      env: { HAPPIER_SERVER_URL: url, HAPPIER_WEBAPP_URL: url } }, async () => {
      const argv = ['--path', '/tmp/forge-qa-pr54-20261024',
        '--machine-id', '4af70cb8-88bb-4f41-86d7-94455e4f7e29', '--agent', 'codex',
        '--model', 'gpt-6-luna', '--reasoning-effort', 'low', '--permission-mode', 'read-only',
        '--auth', 'cs:group:codex-pool', '--spawn-attempt-id', '1a0de878-0af4-43b9-b74b-c400f519ddc5',
        '--title', 'CH-QA-NONMAC PR54 1a0de878-0af4-43b9-b74b-c400f519ddc5'];
      const deps = { readCredentialsFn: async () => ({
        token: 'hap_v1_11111111-1111-4111-8111-111111111111_' + 'A'.repeat(43),
        encryption: null, credentialProvenance: 'api_token' as const,
      }) };
      const expected = { code: 'connected_services_default_unavailable', details: {
        v: 1, source: 'account_default', reason: 'connected_account_purpose_catalog_unavailable', phase: 'purpose_binding',
      } };
      const output = captureStdoutJsonOutput();
      try {
        await cmdSessionCreate([...argv, '--json'], deps);
        expect(output.json()).toMatchObject({ ok: false, kind: 'session_create', error: expected });
        expect(process.exitCode).toBe(1);
        await expect(cmdSessionCreate(argv, deps)).rejects.toMatchObject(expected);
        process.exitCode = undefined;
        output.chunks.length = 0;
        await cmdSessionCreate([...argv.map(value => value === 'cs:group:codex-pool'
          ? 'cs:happier.agent.codex/openai-codex:group:codex-pool' : value), '--json'], deps);
        expect(output.json()).toMatchObject({ ok: true, kind: 'session_create',
          data: { session: { id: 'fin-reload80-fixture' } } });
        expect(requests).toEqual(['GET /v1/machines', 'POST /v1/actions/sessions.spawn.connected_services.list',
          'GET /v1/machines', 'POST /v1/actions/sessions.spawn.connected_services.list', 'POST /v1/actions/session.spawn_new']);
      } finally { output.restore(); }
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    process.exitCode = previousExitCode;
  }
});

it('names the mismatched serverId and allowed profile in the P0-DATA recipe refusal', async () => {
  const previousExitCode = process.exitCode;
  try {
    process.exitCode = undefined;
    await withConfiguredDaemonTestHome({ prefix: 'session-create-server-id-' }, async () => {
      const output = captureStdoutJsonOutput();
      try {
        const argv = [
          'create', '--path', '/tmp/forge-qa-pr54-20261024', '--agent', 'codex',
          '--model', 'gpt-5.6-luna', '--reasoning-effort', 'low',
          '--permission-mode', 'read-only', '--auth', 'default',
          '--machine-id', '3ca2700f-c0a8-440f-be06-cb4f3f51cb01',
          '--server-id', 'srv_niq7wbpMyJviL4EtO5YlTEd0Us0Ou0nN',
          '--title', 'P0-DATA — Investigate checkout recovery',
        ];
        const deps = { readCredentialsFn: async () => ({
          token: 'hap_v1_11111111-1111-4111-8111-111111111111_' + 'A'.repeat(43),
          encryption: null, credentialProvenance: 'api_token' as const,
        }) };
        await cmdSessionCreate([...argv, '--json'], deps);
        expect(output.json()).toMatchObject({ ok: false, kind: 'session_create',
          error: { code: 'invalid_arguments', details: {
            field: 'serverId', allowedValues: [configuration.activeServerId],
          } } });
        expect(process.exitCode).toBe(1);
        await expect(cmdSessionCreate(argv, deps)).rejects.toMatchObject({
          code: 'invalid_arguments', details: {
            field: 'serverId', allowedValues: [configuration.activeServerId],
          },
        });
      } finally { output.restore(); }
    });
  } finally { process.exitCode = previousExitCode; }
});

it('reports Account plugin census failure in Session-create JSON before dispatch', async () => {
  const censusPath = PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list'];
  const machinePath = '/v1/machines';
  const requestId = '0b54db2b-c37b-4cc0-9ad3-a8c54aab2616';
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.setHeader('content-type', 'application/json');
    if (request.method === 'GET' && request.url?.split('?')[0] === machinePath) {
      response.writeHead(200).end(JSON.stringify([{
        id: '4af70cb8-88bb-4f41-86d7-94455e4f7e29', active: true, kind: 'persistent',
        revokedAt: null, replacedByMachineId: null,
        access: AccessibleMachineAccessV1Schema.parse({
          custodian: { accountId: 'owner', displayName: 'Owner' },
          role: 'manage', resourceMode: 'plain', accessState: 'ready',
        }),
      }]));
      return;
    }
    if (request.method === 'POST' && request.url === censusPath) {
      response.writeHead(503).end(JSON.stringify({ error: 'unavailable', errorCode: 'database_connection_unavailable', requestId }));
      return;
    }
    response.writeHead(404).end(JSON.stringify({ error: 'not_found' }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected fixture Home');
  const url = `http://127.0.0.1:${address.port}`;
  const previousExitCode = process.exitCode;
  try {
    process.exitCode = undefined;
    await withConfiguredDaemonTestHome({ prefix: 'session-create-catalog-', env: {
      HAPPIER_SERVER_URL: url,
      HAPPIER_WEBAPP_URL: url,
      HAPPIER_TOKEN: 'hap_v1_11111111-1111-4111-8111-111111111111_' + 'A'.repeat(43),
    } }, async ({ homeDir }) => {
      const output = captureConsoleJsonOutput();
      try {
        await cmdSessionCreate(['--path', homeDir, '--agent', 'pi', '--json'], { readCredentialsFn: readStoredCredentials });
        expect(output.json()).toMatchObject({ ok: false, kind: 'session_create', error: {
          code: 'plugin_account_census_failed',
          requestId,
          details: { reason: 'plugin_account_census_failed' },
          failureCause: { phase: 'plugins.account_census', errorClass: 'AxiosError', errorCode: 'database_connection_unavailable', httpStatus: 503 },
        } });
        expect(() => JSON.parse(output.logs.join('\n'))).not.toThrow();
        expect(process.exitCode).toBe(1);
        expect(requests.filter(request => !request.startsWith(`GET ${machinePath}`))).toEqual([`POST ${censusPath}`]);
      } finally { output.restore(); }
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    process.exitCode = previousExitCode;
  }
});

it.each([
  { machineIds: [], explicit: false },
  { machineIds: ['offline-machine'], explicit: false },
  { machineIds: ['offline-machine'], explicit: true },
])('prints the typed no-active-Machine refusal and exits 1 for inventory $machineIds (explicit: $explicit)', async ({ machineIds, explicit }) => {
  const requests: string[] = [];
  // Only Home HTTP is substituted; CLI selection, Action placement and output stay real.
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    response.setHeader('content-type', 'application/json');
    const path = request.url?.split('?')[0];
    const rows = machineIds.map(id => ({ id, active: false, kind: 'persistent',
      revokedAt: null, replacedByMachineId: null,
      access: AccessibleMachineAccessV1Schema.parse({ custodian: { accountId: 'owner', displayName: 'Owner' },
        role: 'manage', resourceMode: 'plain', accessState: 'ready' }) }));
    if (request.method === 'GET' && path === '/v1/machines') {
      response.end(JSON.stringify(rows));
      return;
    }
    const named = rows.find(row => path === `/v1/machines/${row.id}`);
    if (request.method === 'GET' && named) {
      response.end(JSON.stringify({ machine: named }));
      return;
    }
    if (request.method === 'GET' && request.url === '/v1/account/encryption') {
      response.end(JSON.stringify({ mode: 'plain', updatedAt: 1 }));
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: 'not_found' }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected fixture Home');
  const url = `http://127.0.0.1:${address.port}`;
  const previousExitCode = process.exitCode;
  try {
    process.exitCode = undefined;
    await withConfiguredDaemonTestHome({ prefix: 'session-create-offline-cli-',
      env: { HAPPIER_SERVER_URL: url, HAPPIER_WEBAPP_URL: url } }, async () => {
      const token = `header.${Buffer.from(JSON.stringify({ sub: 'owner', tokenEpoch: 4,
        provenance: { v: 1, kind: 'account', authority: 'present_user' } })).toString('base64url')}.signature`;
      const output = captureStdoutJsonOutput();
      try {
        await cmdSessionCreate(['--path', '/tmp', '--json', ...(explicit ? ['--machine-id', 'offline-machine'] : [])], {
          readCredentialsFn: async () => ({ token, encryption: null, credentialProvenance: 'stored_session' }),
        });
        expect(output.json()).toMatchObject({ v: 1, ok: false, kind: 'session_create',
          error: { code: 'machine_offline', details: explicit ? { machineId: 'offline-machine' } : { machineIds } } });
        expect(process.exitCode).toBe(1);
        // Nothing was started; the Home's rules may be read first.
        expect(requests.filter(request => request.startsWith('POST ') && request !== 'POST /v1/home/governance/get')).toEqual([]);
      } finally { output.restore(); }
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    process.exitCode = previousExitCode;
  }
});

it.each(['provider', 'unknown_model', 'unoffered_model', 'agent_signed_out', 'child_exit', 'content_root_pending', 'home_unavailable', 'admission', 'wait_admission', 'wait_timeout', 'team_authentication', 'default_agent_unavailable'] as const)('preserves the typed %s cause through public Action transport and JSON or thrown Session-create errors', async (kind) => {
  const waitsAfterCreation = kind === 'wait_admission' || kind === 'wait_timeout';
  const sessionId = 'c123456789012345678901234';
  const providerError = createProviderErrorV1('provider_endpoint_unavailable', {
    connectionId: 'pc_gateway', machineId: 'machine-a',
  });
  const unknownModelError = createProviderErrorV1('provider_compatibility_unverified', {
    connectionId: 'pc_gateway', machineId: 'machine-a',
  });
  const unknownModelRefusal = projectActionExecuteFailure({ ok: false, errorCode: 'spawn_failed',
    error: unknownModelError.code, details: { providerError: unknownModelError } });
  const unofferedModel = { kind: 'launch_error', code: 'agent_startup_model_reconciliation_failed',
    message: 'The selected model could not be applied during startup.',
    failureCause: { code: 'native_model_not_selectable', phase: 'client_start',
      failureReason: 'model_selection_invalid', retryable: false } };
  const unofferedModelRefusal = projectActionExecuteFailure({ ok: false, errorCode: 'spawn_failed',
    error: unofferedModel.message, details: SessionSpawnNewResultV1Schema.parse({ type: 'error',
      code: 'spawn_failed', retryable: false, sessionId, launchError: unofferedModel }) });
  const contentRootRefusal = {
    kind: 'launch_error' as const,
    code: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE,
    message: 'Open the Happier app signed in to this Account, then try again.',
  };
  const homeUnavailable = {
    kind: 'launch_error' as const,
    code: 'server_unreachable',
    message: 'Requester Home is temporarily unavailable. Retry when it is available.',
  };
  const result = kind === 'content_root_pending'
    ? SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure({
        errorCode: 'SPAWN_VALIDATION_FAILED',
        errorMessage: contentRootRefusal.message,
        errorDetail: contentRootRefusal,
      }))
    : kind === 'home_unavailable'
    ? SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure({
        errorCode: 'SPAWN_FAILED', sessionId, errorMessage: homeUnavailable.message, errorDetail: homeUnavailable,
      }))
    : kind === 'team_authentication'
    ? SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'session_access_authentication_required', retryable: false })
    : kind === 'provider'
    ? SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'spawn_failed',
        retryable: providerError.retryable, providerError })
    : kind === 'child_exit'
      ? SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure({
          errorCode: 'CHILD_EXITED_BEFORE_WEBHOOK', errorMessage: 'Child process exited (code=1, signal=null); module_not_found: nacl-fast.js',
          errorDetail: { kind: 'launch_error', code: 'CHILD_EXITED_BEFORE_WEBHOOK',
            message: 'Child process exited (code=1, signal=null); module_not_found: nacl-fast.js',
            childExit: { code: 1, signal: null, cause: { kind: 'module_not_found', specifierBasename: 'nacl-fast.js' } } },
        }))
    : SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure({ errorCode: 'agent_signed_out',
        errorMessage: 'upstream-private-auth-diagnostic', agentId: 'custom-agent' }));
  const admissionFailure = projectActionExecuteFailure({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
    effectAttempted: false, failureCause: { phase: 'session.authorization.mint', errorClass: 'Error',
      errorCode: 'target_unavailable', httpStatus: 409 } });
  const defaultAgentRefusal = projectActionExecuteFailure({ ok: false,
    errorCode: 'target_unavailable', error: 'target_unavailable',
    details: { reason: 'agent_contribution_unavailable' }, effectAttempted: false });
  const requests: string[] = [];
  // Only the remote public Action HTTP boundary is substituted. The result uses
  // its canonical schema; the SDK client and CLI strict consumer stay real.
  const server = createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    let body = '';
    for await (const chunk of request) body += String(chunk);
    const { requestId } = JSON.parse(body) as { requestId?: string };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ v: 1, actionId: waitsAfterCreation && request.url !== '/v1/actions/session.spawn_new'
      ? 'session.wait.idle' : 'session.spawn_new', requestId,
      execution: waitsAfterCreation && request.url === '/v1/actions/session.spawn_new'
        ? { ok: true, result: SessionSpawnNewActionResultV1Schema.parse({ type: 'success', sessionId,
          disposition: 'created', executionTarget: { serverId: configuration.activeServerId, machineId: 'machine-a' },
          organizationPlacement: { sectionId: null, tagIds: [] }, initialInput: { status: 'notRequested' } }) }
        : kind === 'default_agent_unavailable' ? defaultAgentRefusal
        : kind === 'unknown_model' ? unknownModelRefusal
        : kind === 'unoffered_model' ? unofferedModelRefusal
        : kind === 'wait_timeout' ? { ok: false, errorCode: 'timeout', error: 'timeout' }
        : kind === 'admission' || kind === 'wait_admission' ? { ...admissionFailure, requestId } : { ok: true, result } }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected Action endpoint');
  const url = `http://127.0.0.1:${address.port}`;
  const previousExitCode = process.exitCode;
  try {
    await withConfiguredDaemonTestHome({ prefix: 'session-create-cause-',
      env: { HAPPIER_SERVER_URL: url, HAPPIER_WEBAPP_URL: url } }, async () => {
      const deps = { readCredentialsFn: async () => ({
        token: 'hap_v1_11111111-1111-4111-8111-111111111111_' + 'A'.repeat(43),
        encryption: null, credentialProvenance: 'api_token' as const,
      }) };
      const argv = ['--machine-id', 'machine-a', '--path', '/tmp',
        ...(kind === 'unknown_model' || kind === 'unoffered_model' ? ['--model', 'no-such-model'] : []), ...(waitsAfterCreation ? ['--wait'] : [])];
      const output = captureConsoleJsonOutput();
      try {
        await cmdSessionCreate([...argv, '--json'], deps);
        const expected = kind === 'admission' || kind === 'wait_admission'
          ? { code: admissionFailure.errorCode, failureCause: admissionFailure.failureCause, effectAttempted: false,
            ...(waitsAfterCreation ? { sessionId } : { requestId: expect.any(String) }) }
          : kind === 'default_agent_unavailable'
          ? { code: 'target_unavailable', details: { reason: 'agent_contribution_unavailable' }, effectAttempted: false }
          : kind === 'wait_timeout' ? { code: 'timeout', sessionId }
          : kind === 'content_root_pending' ? { code: 'spawn_failed', launchError: contentRootRefusal }
          : kind === 'home_unavailable' ? { code: 'spawn_failed', retryable: true, sessionId, launchError: homeUnavailable }
          : kind === 'child_exit' ? { code: 'spawn_failed', launchError: {
            code: 'CHILD_EXITED_BEFORE_WEBHOOK', childExit: { code: 1, signal: null },
          } }
          : kind === 'provider' ? { code: 'spawn_failed', retryable: true, providerError }
          : kind === 'unknown_model' ? { code: 'spawn_failed', details: { providerError: unknownModelError },
            message: expect.stringMatching(/out of date.*“no-such-model”/i) }
          : kind === 'unoffered_model' ? { code: 'spawn_failed',
            message: 'The Agent does not offer the model “no-such-model”. Choose another model, then try again.' }
          : kind === 'team_authentication' ? { code: 'session_access_authentication_required' }
          : { code: 'agent_signed_out', agentId: 'custom-agent', launchError: {
              kind: 'launch_error', code: 'agent_signed_out',
              message: expect.stringMatching(/select.*connected account profile.*configure.*default profile/i),
            } };
        expect.soft(output.json()).toMatchObject({ ok: false, kind: 'session_create', error: expected });
        const thrown = await cmdSessionCreate(argv, deps).catch(error => error);
        expect(thrown).toMatchObject({ ...expected,
          ...(kind === 'agent_signed_out' ? {
            message: expect.stringMatching(/select.*connected account profile.*configure.*default profile/i),
          } : kind === 'provider' ? { message: expect.stringMatching(/endpoint is unavailable/i) }
          : kind === 'unoffered_model' ? { message: expect.stringContaining('does not offer the model “no-such-model”') }
          : kind === 'child_exit' ? { message: expect.stringContaining('module_not_found: nacl-fast.js') }
          : kind === 'content_root_pending' ? { message: expect.stringContaining(contentRootRefusal.message) }
          : kind === 'home_unavailable' ? { message: expect.stringContaining(homeUnavailable.message) }
          : kind === 'team_authentication' ? { message: expect.stringMatching(/sign in.*method.*team/i) } : {}),
        });
        if (waitsAfterCreation) expect(thrown.message).toContain(sessionId);
        if (kind === 'admission' || kind === 'wait_admission') {
          expect(thrown).toMatchObject({ message: expect.stringContaining('Phase: session.authorization.mint') });
          expect(thrown).toMatchObject({ message: expect.stringContaining('HTTP 409') });
          expect(thrown).toMatchObject({ message: expect.stringContaining('No effect attempted') });
        }
        if (kind === 'admission') {
          expect(thrown).toMatchObject({ message: expect.stringContaining('requestId: ') });
        }
        expect(requests).toEqual(waitsAfterCreation
          ? ['POST /v1/actions/session.spawn_new', 'POST /v1/actions/session.wait.idle',
            'POST /v1/actions/session.spawn_new', 'POST /v1/actions/session.wait.idle']
          : ['POST /v1/actions/session.spawn_new', 'POST /v1/actions/session.spawn_new']);
      } finally { output.restore(); }
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    process.exitCode = previousExitCode;
  }
});
