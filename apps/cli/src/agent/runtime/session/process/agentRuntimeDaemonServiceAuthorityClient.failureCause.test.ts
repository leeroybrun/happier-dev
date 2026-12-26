import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAgentRuntimeDaemonServiceAuthorityFixture as createTestAuthority } from './agentRuntimeDaemonServiceAuthority.testkit';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { hashProcessCommand } from '@/daemon/sessionRegistry';
import { publishAgentRuntimeDaemonServiceAuthority } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { sanitizeNativeAgentSessionBoundaryError } from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionBoundaryError';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { readSessionStartupFailurePreview } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { dispatchCurrentRunnerDaemonPluginService, openCurrentRunnerTeamCredentialProviderBinding } from './agentRuntimeDaemonServiceAuthorityClient';
import { prepareRunnerDaemonPluginServices } from './runnerDaemonPluginServices';

const roots: string[] = [];
const servers: Server[] = [];
const processIdentityMock = vi.hoisted(() => vi.fn());
const runnerIdentityMock = vi.hoisted(() => vi.fn());
// Only OS process identity is substituted; daemon HTTP uses a real loopback server.
vi.mock('@/daemon/processIdentity', () => ({
  readProcessIdentityByPid: processIdentityMock,
}));
vi.mock(
  '@/daemon/sessionRunnerRuntime/resolveRunnerEntrypointIdentity',
  () => ({
    resolveSessionRunnerEntrypointIdentityFromProcessCommand:
      runnerIdentityMock,
  }),
);
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        }),
    ),
  );
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe('daemon service refusal cause', () => {
  it.each(['unparsed 500', 'typed daemon result', 'connect refused', 'Team effort refusal', 'lent key gone', 'runner service preparation 500'] as const)(
    'keeps the typed cause across the daemon boundary (%s)',
    async (scenario) => {
      const happyHomeDir = await mkdtemp(
        join(tmpdir(), 'happier-daemon-boundary-cause-'),
      );
      roots.push(happyHomeDir);
      const command = `${process.execPath} /fixture/.runner-snapshots/boundary-cause/index.mjs daemon start-sync`;
      const runner = {
        pid: process.pid,
        processStartTimeMs: 1_717_171_717_000,
        processCommandHash: hashProcessCommand(command),
        snapshotIdentity: 'snapshot:boundary-cause',
      };
      processIdentityMock.mockResolvedValue({
        pid: runner.pid,
        processStartTimeMs: runner.processStartTimeMs,
        command,
      });
      const { resolveSessionRunnerEntrypointIdentityFromProcessCommand } =
        await vi.importActual<
          typeof import('@/daemon/sessionRunnerRuntime/resolveRunnerEntrypointIdentity')
        >('@/daemon/sessionRunnerRuntime/resolveRunnerEntrypointIdentity');
      runnerIdentityMock.mockImplementation(
        resolveSessionRunnerEntrypointIdentityFromProcessCommand,
      );
      const authority = await createTestAuthority({ happyHomeDir, runner });
      const effortCause = { phase: 'providers.team_credential.binding', errorClass: 'Error',
        errorCode: 'reasoning_effort_not_allowed', httpStatus: 403,
        reasoningEffort: { allowedValues: ['minimal'], runnableValues: ['low', 'medium'] } };
      // The daemon control route is the HTTP boundary; the runner client is real.
      const server = createServer((_request, response) => {
        response.setHeader('content-type', 'application/json');
        if (scenario === 'unparsed 500' || scenario === 'runner service preparation 500') {
          response.statusCode = 500;
          response.end(
            JSON.stringify({
              statusCode: 500,
              error: 'Internal Server Error',
              message: 'private-response-body',
            }),
          );
        } else if (scenario === 'Team effort refusal') {
          response.end(JSON.stringify({ ok: false, error: {
            code: 'reasoning_effort_not_allowed', message: 'Team effort refused', failureCause: effortCause,
          } }));
        } else if (scenario === 'lent key gone') {
          response.end(JSON.stringify({ ok: false, error: {
            code: 'lent_accounts_session_restart_required', message: 'Happier restarted on this computer.',
          } }));
        } else
          response.end(
            JSON.stringify({
              ok: false,
              error: {
                code: 'agent_runtime_daemon_service_generation_not_current',
                message: 'private-response-body',
              },
            }),
          );
      });
      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Missing fixture HTTP port');
      await publishAgentRuntimeDaemonServiceAuthority({
        ...authority,
        httpPort: address.port,
        capability: 'A'.repeat(43),
      });
      // A departed daemon leaves its published port refusing connections.
      if (scenario === 'connect refused') {
        servers.splice(servers.indexOf(server), 1);
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      if (scenario === 'runner service preparation 500') {
        const failure = await prepareRunnerDaemonPluginServices({ invocationId: 'invocation-1',
          local: createUnavailablePluginServices(),
          dispatch: (operation, options) => dispatchCurrentRunnerDaemonPluginService({ authority, operation, ...options }),
        }).then(() => null, (error: unknown) => sanitizeNativeAgentSessionBoundaryError(error, true));
        const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failure, startupPhase: 'client_start' });
        expect(issue).toMatchObject({ code: 'native_agent_privileged_effect_authority_unavailable',
          sanitizedPreview: readSessionStartupFailurePreview('native_agent_privileged_effect_authority_unavailable'),
          failureCause: { phase: 'client_start', httpStatus: 500, actionCause: {
            phase: 'agent_runtime.daemon_response', errorClass: 'HttpStatusError', errorCode: null, httpStatus: 500,
          } },
        });
        expect(JSON.stringify(issue)).not.toContain('private-response-body');
        return;
      }
      const expected =
        scenario === 'unparsed 500'
          ? {
              phase: 'agent_runtime.daemon_response',
              errorClass: 'HttpStatusError',
              errorCode: null,
              httpStatus: 500,
            }
          : scenario === 'typed daemon result'
            ? {
                phase: 'agent_runtime.daemon_result',
                errorCode:
                  'agent_runtime_daemon_service_generation_not_current',
              }
            : {
                phase: 'agent_runtime.daemon_connect',
                errorClass: 'TypeError',
                errorCode: 'ECONNREFUSED',
              };
      const error = await openCurrentRunnerTeamCredentialProviderBinding({
        authority,
        operation: {
          kind: 'provider_broker.binding.open',
          resourceId: 'resource-1',
          expectedResourceRevision: 3,
          agentTargetKey: 'agent:acme.plugin/acme-agent',
          modelId: 'model',
        },
      }).then(
        () => null,
        (failure: unknown) => failure,
      );
      if (scenario === 'Team effort refusal') {
        expect(error).toMatchObject({ code: 'reasoning_effort_not_allowed', failureCause: {
          code: 'reasoning_effort_not_allowed', actionCause: effortCause,
        } });
        const publishedIssue = classifyPrimarySessionRuntimeIssue({
          cause: 'session_error', error, startupPhase: 'client_start',
        });
        expect(publishedIssue.code).toBe('reasoning_effort_not_allowed');
        expect(publishedIssue.failureCause?.actionCause?.errorCode).toBe('reasoning_effort_not_allowed');
        expect(JSON.stringify(publishedIssue)).not.toContain('minimal');
        return;
      }
      if (scenario === 'lent key gone') {
        const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error, startupPhase: 'client_start' });
        expect(issue).toMatchObject({ code: 'lent_accounts_session_restart_required',
          sanitizedPreview: 'Stop this Session and send a message to continue it.' });
        return;
      }
      expect(error).toMatchObject({
        code: 'native_agent_privileged_effect_authority_unavailable',
        failureCause: { phase: 'turn_start', actionCause: expected },
      });
      expect(JSON.stringify(error)).not.toContain('private-response-body');
    },
  );
});
