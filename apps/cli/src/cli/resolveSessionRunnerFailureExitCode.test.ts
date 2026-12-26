import { expect, it, vi } from 'vitest';
import { SessionModelSelectionResolutionError } from '@happier-dev/protocol/providers/model-selection';

import { reportSessionRunnerFailure } from './resolveSessionRunnerFailureExitCode';
import { readHostedSessionScope, runAddedHostedSession } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { readSessionRunnerFailureCause } from '@/session/shared/spawnSessionContract';
import { logger } from '@/ui/logger';
import { PluginError } from '@happier-dev/plugin-sdk';
import { subscribeSessionRuntimePublicationToMetadata } from '@/agent/runtime/identity/metadata/subscription';

it.each(['plugin_mcp_preparation_unavailable', 'agent_runtime_daemon_service_generation_not_current',
  'native_agent_privileged_effect_authority_unavailable', 'native_agent_privileged_effect_outcome_unknown',
  'skills_unavailable', 'team_credential_provider_selection_not_current', 'provider_compatibility_unverified',
  'provider_endpoint_unavailable', 'agent_startup_model_reconciliation_failed'])('retains only the closed startup refusal %s', code => {
  const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
  const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
  try {
    expect(reportSessionRunnerFailure(new PluginError({ code, message: 'PRIVATE_BODY', details: { secret: 'PRIVATE_TOKEN' } })))
      .toBe(code === 'provider_compatibility_unverified' ? 79 : 1);
    expect(log).toHaveBeenLastCalledWith('[Session] Runner failed', expect.objectContaining({ errorCode: code }));
    reportSessionRunnerFailure(new PluginError({ code: `${code}_PRIVATE`, message: 'PRIVATE_BODY' }));
    expect(log).toHaveBeenLastCalledWith('[Session] Runner failed', expect.objectContaining({ errorCode: null }));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE/);
  } finally { log.mockRestore(); fatal.mockRestore(); }
});

it('records code-only phase evidence for a refused continuation before exit 78', () => {
  const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
  const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
  const error = Object.assign(new Error('private-body\n    at /PRIVATE_SENTINEL.js:1:2'), {
    name: 'AgentSessionContinuationUnreachableError',
    response: { status: 503, data: 'private-response', headers: { Authorization: 'private-token' } },
  });
  try {
    expect(reportSessionRunnerFailure(error)).toBe(78);
    expect(log).toHaveBeenCalledWith('[Session] Runner failed', expect.objectContaining({
      phase: 'runner_exit', exitCode: 78, errorClass: 'Error', httpStatus: 503,
      stackFrames: expect.arrayContaining([expect.objectContaining({
        file: expect.stringContaining('resolveSessionRunnerFailureExitCode.test.ts'),
      })]),
    }));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-|PRIVATE_SENTINEL/);
  } finally { log.mockRestore(); fatal.mockRestore(); }
});

it('preserves the typed model-selection refusal on hosted and process runner exits', () => {
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
  const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
  const error = new SessionModelSelectionResolutionError('model_selection_agent_target_mismatch');
  const expected = {
    code: error.code,
    phase: 'client_start',
    failureReason: 'model_selection_invalid',
  };
  try {
    runAddedHostedSession({ environment: {}, workingDirectory: process.cwd(), end: () => {} }, () => {
      expect(reportSessionRunnerFailure(error)).toBe(1);
      expect(readHostedSessionScope()?.failureCause).toMatchObject(expected);
    });
    stderr.mockClear();
    expect(reportSessionRunnerFailure(error)).toBe(1);
    expect(readSessionRunnerFailureCause(stderr.mock.calls.flat().join('\n'))).toMatchObject(expected);
  } finally {
    stderr.mockRestore();
    log.mockRestore();
    fatal.mockRestore();
  }
});

it('preserves a native identity publication failure on hosted and process runner exits', async () => {
  const publication = subscribeSessionRuntimePublicationToMetadata({
    session: { sessionId: 'native-fork-child', updateMetadata: async () => {} },
    sessionState: { writeHappierField: async () => ({ ok: false, reason: 'unknown_error' }) },
    runtime: { readSessionIdentity: () => ({ sessionId: null }) },
  });
  publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'native-child',
    sessionId: 'native-fork-child', sequence: 1, emittedAtMs: 1 });
  const failure = await publication.waitForProviderSessionIdPublication('native-child', new AbortController().signal)
    .catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: 'native_agent_identity_publication_unavailable' });

  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
  const fatal = vi.spyOn(logger, 'fatal').mockImplementation(() => {});
  const expected = { code: 'native_agent_identity_publication_unavailable', phase: 'client_start' };
  try {
    runAddedHostedSession({ environment: {}, workingDirectory: process.cwd(), end: () => {} }, () => {
      expect(reportSessionRunnerFailure(failure)).toBe(1);
      expect(readHostedSessionScope()?.failureCause).toMatchObject(expected);
    });
    stderr.mockClear();
    expect(reportSessionRunnerFailure(failure)).toBe(1);
    expect(readSessionRunnerFailureCause(stderr.mock.calls.flat().join('\n'))).toMatchObject(expected);
  } finally {
    publication();
    stderr.mockRestore();
    log.mockRestore();
    fatal.mockRestore();
  }
});
