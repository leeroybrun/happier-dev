import { describe, expect, it } from 'vitest';

import { resolveConnectedServiceRuntimeAuthFailureStatusMessage } from './resolveConnectedServiceRuntimeAuthFailureStatusMessage';
import { normalizeConnectedServiceRuntimeAuthRecoveryProjection } from './projection/connectedServiceRuntimeAuthRecoveryProjection';

describe('resolveConnectedServiceRuntimeAuthFailureStatusMessage', () => {
  it.each(['reconnect_profile', 'profile_action_required'] as const)(
    'keeps %s actionable without adding an anonymous profile-attention transcript row', kind => {
      const report = { ok: true, result: { status: 'recovery_action_required',
        action: { kind, serviceId: 'happier.agent.codex/openai-codex',
          profileId: '705530f2-81e8-4ba2-bc7b-7929a4b95b5a', reason: 'auth_expired' } } };
      const statusNote = resolveConnectedServiceRuntimeAuthFailureStatusMessage(report);
      expect(normalizeConnectedServiceRuntimeAuthRecoveryProjection({ report, statusNote })).toMatchObject({
        handled: true, statusMessage: null,
      });
    },
  );
  it.each(['switched', 'generation_apply_failed'] as const)('keeps routing ids out of the %s fallback', status => {
    const accountId = '705530f2-81e8-4ba2-bc7b-7929a4b95b5a';
    const note = resolveConnectedServiceRuntimeAuthFailureStatusMessage({ ok: true,
      result: { status: 'switch_attempted', result: { status, activeProfileId: accountId } } });
    expect(note?.message).toBeTruthy();
    expect(note?.message).not.toContain(accountId);
  });
  it.each([
    [['policy_wait_until_reset', 'policy_wait_until_reset'], 'switch_attempted_pool_waits_for_reset'],
    [['policy_wait_until_reset', 'quota_exhausted'], 'switch_attempted_no_eligible_member'],
    [['quota_exhausted', 'disabled'], 'switch_attempted_no_eligible_member'],
  ] as const)('tells a pool that only waits from one whose accounts are used up (%o)', (reasons, code) => {
    const note = resolveConnectedServiceRuntimeAuthFailureStatusMessage({ ok: true, result: { status: 'switch_attempted',
      result: { status: 'no_eligible_member', generation: 1, excluded: reasons.map((reason, index) => ({ profileId: `account-${index}`, reason })) } } });
    expect(note?.code).toBe(code);
  });
  it('presents unavailable quota proof as a continuing recovery', () => {
    const report = { ok: true, result: { status: 'switch_attempted', result: {
      status: 'quota_proof_unavailable', activeProfileId: 'backup', generation: 2,
    } } };
    const statusNote = resolveConnectedServiceRuntimeAuthFailureStatusMessage(report);
    expect(statusNote?.code).toBe('switch_attempted_quota_proof_unavailable');
    expect(normalizeConnectedServiceRuntimeAuthRecoveryProjection({ report, statusNote })).toMatchObject({
      handled: true, statusCode: 'switch_attempted_quota_proof_unavailable',
    });
  });

  it.each([
    {
      mode: 'restart_resume',
      expectedMessage: 'Connected-service account switched; restarting session.',
    },
    {
      mode: 'hot_apply',
      expectedMessage: 'Connected-service account switched; current session updated.',
    },
    {
      mode: 'spawn_next_turn',
      expectedMessage: 'Connected-service account switched; the new account will apply on the next turn.',
    },
    {
      mode: undefined,
      expectedMessage: 'Connected-service account switched.',
    },
  ])('describes a switched account truthfully for $mode mode', ({ mode, expectedMessage }) => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'switch_attempted',
        result: {
          status: 'switched',
          activeProfileId: 'backup',
          generation: 2,
          ...(mode ? { mode } : {}),
        },
      },
    });

    expect(status).toEqual({
      code: 'switch_attempted_switched',
      message: expectedMessage,
    });
  });

  it('does not imply a restart when credential refresh is awaiting provider confirmation', () => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'credential_refreshed',
        restartRequested: false,
      },
    });

    expect(status).toMatchObject({
      code: 'credential_refreshed_awaiting_provider_outcome',
      message: expect.stringContaining('provider confirmation'),
    });
    expect(status?.message).not.toContain('restart');
  });

  it('returns the scheduling code for the typed receipt when a temporary-throttle retry is armed', () => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'temporary_retry_armed',
        serviceId: 'openai-codex',
        profileId: 'primary',
        groupId: 'main',
        retryAfterMs: 45_000,
        resetAtMs: 90_000,
        recovery: {
          status: 'waiting',
          nextRetryAtMs: 90_000,
          attemptCount: 0,
        },
      },
    });

    expect(status).toMatchObject({
      code: 'temporary_retry_armed',
      message: null,
    });
  });

  it('returns a visible manual-retry status note when temporary-throttle recovery is degraded', () => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'temporary_retry_unavailable',
        serviceId: 'openai-codex',
        profileId: 'primary',
        groupId: 'main',
        retryAfterMs: 45_000,
        resetAtMs: null,
        reason: 'manual_retry_required',
      },
    });

    expect(status).toMatchObject({
      code: 'temporary_retry_manual_retry_required',
      message: expect.stringContaining('manual'),
    });
  });

  it('reports an interrupted old turn when an account update superseded its exact source tuple', () => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'recovery_superseded',
        reason: 'source_tuple_mismatch',
        serviceId: 'openai-codex',
        groupId: 'main',
        profileId: 'previous-account',
      },
    });

    expect(status).toEqual({
      code: 'recovery_superseded_source_tuple_mismatch',
      message: 'Connected-service account already updated; the old turn was interrupted.',
    });
  });

  it('does not suppress a superseded receipt when the exact source tuple is unavailable', () => {
    const status = resolveConnectedServiceRuntimeAuthFailureStatusMessage({
      ok: true,
      result: {
        status: 'recovery_superseded',
        reason: 'source_tuple_unavailable',
        serviceId: 'openai-codex',
        groupId: 'main',
        profileId: 'previous-account',
      },
    });

    expect(status).toBeNull();
  });
});
