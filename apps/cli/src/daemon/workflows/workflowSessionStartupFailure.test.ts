import { it, expect } from 'vitest';
import { machineIsolationMetadataFieldV1 } from '@happier-dev/protocol/machines/machineIsolationPolicyV1';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { resolveSessionSpawnIsolation } from '@/session/creation/resolveSessionSpawnManagedDefaults';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { readWorkflowSessionStartupError } from './workflowSessionStartupFailure';

it('keeps the Windows Terminal launch refusal when the Workflow reads the Session result', () => {
 const message = 'Windows could not start Windows Terminal: the file cannot be accessed by the system.';
 const result = projectSessionSpawnFailure({ errorCode: 'SPAWN_FAILED', errorMessage: message,
  errorDetail: { kind: 'spawn_failure', reason: 'other', errno: 'ERROR_CANT_ACCESS_FILE', nativeErrno: 1920 } });
 const failure = readWorkflowSessionStartupError({ version: 1, operationId: 'op', revision: 1,
  actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'a', machineId: 'm' }, title: 'Spawn',
  createdAt: 1, settledAt: 2, cancellation: 'supported', result });

 expect(failure).toMatchObject({ code: 'ERROR_CANT_ACCESS_FILE', message });
});
it('keeps why a step could not start when the sandbox its Workflow names was removed from the Machine', () => {
 const removed = { kind: 'sandbox' as const, configuredSandboxId: 'removed', lifecycle: 'fresh' as const, provisioner: { pluginId: 'acme.compute', localId: 'vm' }, presetId: 'preset' };
 let refusal: unknown;
 try {
  resolveSessionSpawnIsolation({}, { isolationPolicyV1: machineIsolationMetadataFieldV1.defaultValue() }, undefined, { kind: 'machine', target: { serverId: 'home', machineId: 'm' }, configuredSandbox: removed });
 } catch (error) { refusal = error; }
 const { errorCode, error, failureCause } = normalizeActionExecutorThrownError(refusal, 'session.spawn_new');
 const result = readWorkflowSessionStartupError({ version: 1, operationId: 'op', revision: 1, actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'a', machineId: 'm' }, title: 'Spawn', createdAt: 1, settledAt: 2, cancellation: 'supported', error: { errorCode, error, ...(failureCause ? { failureCause } : {}) } });
 expect(result).toMatchObject({ code: 'target_unavailable', failureCause: { errorCode: 'machine_isolation_sandbox_unavailable' } });
});
it('CC3 retains provider catalog Action cause in startup refusal', () => {
 const failureCause = { phase: 'providers.catalog', errorClass: 'Error', errorCode: 'ECONNREFUSED', httpStatus: null } as const;
 const result = readWorkflowSessionStartupError({ version: 1, operationId: 'op', revision: 1, actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'a', machineId: 'm' }, title: 'Spawn', createdAt: 1, settledAt: 2, cancellation: 'supported', result: { type: 'error', code: 'spawn_failed', retryable: true, providerError: { v: 1, code: 'provider_catalog_unavailable', action: 'retry', retryable: true, failureCause } } });
 expect(result).toMatchObject({ runtimeIssueV1: { failureCause: { providerErrorCode: 'ECONNREFUSED' } }, failureCause });
});
it.each([['rpc.admission.machine', 'machine_access_withdrawn'], ['session.target_preparation', 'access_denied']] as const)(
 'says that the computer was taken away only when the Home refused the computer (%s)', (phase, code) => {
 const failureCause = { phase, errorClass: 'RpcError', errorCode: 'access_denied', httpStatus: 404 } as const;
 const result = readWorkflowSessionStartupError({ version: 1, operationId: 'op', revision: 1, actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'a', machineId: 'm' }, title: 'Spawn', createdAt: 1, settledAt: 2, cancellation: 'supported', result: { type: 'error', code: 'spawn_failed', retryable: true, failureCause, launchError: { kind: 'launch_error', code: 'access_denied', message: 'Session target preparation was refused.' } } });
 expect(result).toMatchObject({ code, failureCause });
});
it("keeps the Agent's runtime issue beside the installer's reason", () => {
 const failureCause = { phase: 'session.creation.agent_readiness', errorClass: 'Error', errorCode: 'install_failed', httpStatus: null } as const;
 const result = readWorkflowSessionStartupError({ version: 1, operationId: 'op', revision: 1, actionId: 'session.spawn_new', state: 'failed', scope: { accountId: 'a', machineId: 'm' }, title: 'Spawn', createdAt: 1, settledAt: 2, cancellation: 'supported', result: { type: 'error', code: 'agent_cli_not_ready', agentId: 'claude', retryable: false, failureCause } });
 expect(result).toMatchObject({ code: 'agent_cli_not_ready', failureCause,
  runtimeIssueV1: { code: 'agent_cli_not_ready', agentId: 'claude', failureCause: { retryable: false } } });
});
