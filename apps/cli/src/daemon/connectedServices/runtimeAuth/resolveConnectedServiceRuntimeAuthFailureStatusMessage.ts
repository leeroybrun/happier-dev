function readRecord(value: unknown): Record<string, unknown> | null {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export type ConnectedServiceRuntimeAuthFailureStatusNote = Readonly<{
  code: string;
  message: string | null;
}>;

function toStatusNote(code: string, message: string | null): ConnectedServiceRuntimeAuthFailureStatusNote {
  return { code, message };
}

export function isRetryableConnectedServiceRuntimeAuthFailureReportDelivery(value: unknown): boolean {
  const envelope = readRecord(value);
  if (!envelope) return false;
  if (envelope.ok === false || envelope.success === false) return true;
  if (typeof envelope.error === 'string' && envelope.error.trim().length > 0) return true;
  if (
    typeof envelope.errorCode === 'string'
    && envelope.errorCode.trim().length > 0
    && envelope.ok !== true
  ) {
    return true;
  }
  const result = readRecord(envelope.result);
  return envelope.ok === true
    && result?.status === 'daemon_lifecycle_unavailable'
    && result.reason === 'recovery_deferred_shutdown';
}

export function resolveConnectedServiceRuntimeAuthFailureStatusMessage(
  value: unknown,
): ConnectedServiceRuntimeAuthFailureStatusNote | null {
  const envelope = readRecord(value);
  if (!envelope || envelope.ok !== true) return null;
  const outerResult = readRecord(envelope.result);
  if (outerResult?.status === 'credential_refreshed') {
    return outerResult.restartRequested === true
      ? toStatusNote(
        'credential_refreshed_restart_requested',
        'Connected-service credential refreshed; restarting session.',
      )
      : toStatusNote(
        'credential_refreshed_awaiting_provider_outcome',
        'Connected-service credential refreshed; waiting for provider confirmation.',
      );
  }
  if (outerResult?.status === 'recovery_action_required') {
    const action = readRecord(outerResult.action);
    // Typed Session issues and recovery state already present account attention.
    // Keep delivery acknowledgement without duplicating it as an anonymous transcript row.
    if (action?.kind === 'reconnect_profile') {
      return toStatusNote(
        'recovery_action_reconnect_profile',
        null,
      );
    }
    if (action?.kind === 'profile_action_required') {
      return toStatusNote(
        'recovery_action_profile_action_required',
        null,
      );
    }
    if (action?.kind === 'provider_state_sharing_required') {
      return toStatusNote(
        'recovery_action_provider_state_sharing_required',
        'Connected-service recovery requires provider state sharing before this session can continue.',
      );
    }
    if (action?.kind === 'connected_service_required') {
      return toStatusNote(
        'recovery_action_connected_service_required',
        'Connected-service recovery is not available for this native session.',
      );
    }
    return null;
  }
  if (outerResult?.status === 'session_not_found') {
    return toStatusNote(
      'session_not_found',
      'Connected-service recovery could not find the active session.',
    );
  }
  if (outerResult?.status === 'selection_mismatch') {
    return toStatusNote(
      'selection_mismatch',
      'Connected-service recovery could not continue because the active account binding changed.',
    );
  }
  if (outerResult?.status === 'switch_coordinator_unavailable') {
    return toStatusNote(
      'switch_coordinator_unavailable',
      'Connected-service account switching is not available in this daemon.',
    );
  }
  if (outerResult?.status === 'recovery_handler_failed') {
    return toStatusNote(
      'recovery_handler_failed',
      'Connected-service recovery failed before account switching could complete.',
    );
  }
  if (outerResult?.status === 'recovery_retry_scheduled') {
    return toStatusNote(
      'recovery_retry_scheduled',
      'Connected-service recovery hit a temporary provider failure; retry scheduled.',
    );
  }
  if (
    outerResult?.status === 'recovery_superseded'
    && outerResult.reason === 'source_tuple_mismatch'
  ) {
    return toStatusNote(
      'recovery_superseded_source_tuple_mismatch',
      'Connected-service account already updated; the old turn was interrupted.',
    );
  }
  if (outerResult?.status === 'temporary_retry_armed') {
    return toStatusNote('temporary_retry_armed', null);
  }
  if (outerResult?.status === 'temporary_retry_unavailable') {
    const reason = readNonEmptyString(outerResult.reason);
    if (reason === 'manual_retry_required') {
      return toStatusNote(
        'temporary_retry_manual_retry_required',
        'Connected-service provider reported a temporary throttle; manual retry is required.',
      );
    }
    if (reason === 'session_id_missing') {
      return toStatusNote(
        'temporary_retry_session_id_missing',
        'Connected-service temporary-throttle recovery could not find the active provider session.',
      );
    }
    return toStatusNote(
      'temporary_retry_unavailable',
      'Connected-service temporary-throttle recovery is unavailable; manual retry may be required.',
    );
  }
  if (outerResult?.status !== 'switch_attempted') return null;
  const switchResult = readRecord(outerResult.result);
  if (switchResult?.status === 'quota_proof_unavailable') {
    return toStatusNote(
      'switch_attempted_quota_proof_unavailable',
      'Connected-service current account quota is not yet verified; retry scheduled.',
    );
  }
  if (switchResult?.status === 'no_eligible_member') {
    const excluded = Array.isArray(switchResult.excluded) ? switchResult.excluded.map(readRecord) : [];
    // The pool's own setting kept it on this account; the others weren't even looked at.
    if (excluded.length > 0 && excluded.every(member => member?.reason === 'policy_wait_until_reset')) {
      return toStatusNote(
        'switch_attempted_pool_waits_for_reset',
        'This account reached its limit, and its pool does not switch accounts by itself. Waiting for the reset; you can switch the account yourself.',
      );
    }
    return toStatusNote(
      'switch_attempted_no_eligible_member',
      'No other account in this pool can be used right now. Waiting for one to become available.',
    );
  }
  if (switchResult?.status === 'generation_apply_failed') {
    const errorCode = readNonEmptyString(switchResult.errorCode) || 'unknown';
    if (errorCode === 'provider_account_adoption_mismatch') {
      return toStatusNote(
        'switch_attempted_provider_account_adoption_mismatch',
        'Connected-service provider did not adopt the selected account; retrying verification.',
      );
    }
    if (errorCode === 'post_switch_verification_failed') {
      return toStatusNote(
        'switch_attempted_post_switch_verification_failed',
        'Connected-service provider account could not verify after switching.',
      );
    }
    return toStatusNote(
      'switch_attempted_generation_apply_failed',
      `Connected-service account switch could not be applied: ${errorCode}.`,
    );
  }
  if (switchResult?.status !== 'switched') return null;
  const switchedAccount = 'Connected-service account switched';
  const mode = readNonEmptyString(switchResult.mode);
  const message = mode === 'restart_resume'
    ? `${switchedAccount}; restarting session.`
    : mode === 'hot_apply'
      ? `${switchedAccount}; current session updated.`
      : mode === 'spawn_next_turn'
        ? `${switchedAccount}; the new account will apply on the next turn.`
        : `${switchedAccount}.`;
  return toStatusNote(
    'switch_attempted_switched',
    message,
  );
}
