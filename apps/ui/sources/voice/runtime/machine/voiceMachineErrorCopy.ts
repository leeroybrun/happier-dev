import type { VoiceMachineError, VoiceMachineErrorKind } from './voiceConversationRuntimeTypes';
import { HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE, isHostedVoiceConversationStopCause } from '@happier-dev/protocol/voice/hostedVoice';
import { t } from '@/text';
import { formatMoment } from '@/utils/datetime/formatMoment';
import { readLegacyExecutionRunFailureMessage } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { SERVER_UNREACHABLE_ERROR_CODE } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { redactVoicePathLikeString } from '@/voice/shared/redactVoicePathLikeData';
import { HOSTED_VOICE_START_COPY } from '@/voice/minutes/hostedVoiceStartCopy';
import { HOSTED_VOICE_STOP_COPY } from '@/voice/minutes/hostedVoiceStopCopy';

/** The daemon owns retry scheduling; a provider reset alone promises no automatic retry. */
export function presentVoiceUsageLimitMessage(usageLimit: VoiceMachineError['usageLimit']): string {
    const title = t('session.usageLimitRecovery.banner.title');
    const retryAtMs = usageLimit?.usageLimitRecovery?.nextCheckAtMs;
    const resetAtMs = usageLimit?.usageLimitResetAtMs ?? usageLimit?.usageLimitRecovery?.resetAtMs;
    const notice = retryAtMs != null
        ? t('session.usageLimitRecovery.banner.retryAt', { time: formatMoment(retryAtMs, Date.now()) })
        : resetAtMs != null ? t('message.agentQuotaWait', { time: formatMoment(resetAtMs, Date.now()) }) : null;
    return notice ? `${title} ${notice}` : title;
}

/** Only a typed Agent turn failure admits provider prose into the shared presenter. */
export function readSafeVoiceProviderFailureMessage(reason: string, cause: unknown): string | undefined {
    const message = readLegacyExecutionRunFailureMessage(reason, cause);
    return message ? redactVoicePathLikeString(message).trim() || undefined : undefined;
}

export const VOICE_MACHINE_ERROR_TRANSLATION_KEYS = {
    mic_permission_denied: 'settingsVoice.local.machineErrors.mic_permission_denied',
    mic_unavailable: 'settingsVoice.local.machineErrors.mic_unavailable',
    speech_recognition_unavailable: 'settingsVoice.local.machineErrors.speech_recognition_unavailable',
    mic_ended: 'settingsVoice.local.machineErrors.mic_ended',
    mic_plateau: 'settingsVoice.local.machineErrors.mic_plateau',
    transport_disconnect: 'settingsVoice.local.machineErrors.transport_disconnect',
    provider_error: 'settingsVoice.local.machineErrors.provider_error',
    provider_auth_invalid: 'settingsVoice.local.machineErrors.provider_auth_invalid',
    provider_setup_required: 'voice.readiness.settings_missing_required_setting',
    execution_machine_unavailable: 'voice.readiness.execution_machine_missing',
    audio_context_suspended: 'settingsVoice.local.machineErrors.audio_context_suspended',
    stt_timeout: 'settingsVoice.local.machineErrors.stt_timeout',
    tts_failed: 'settingsVoice.local.machineErrors.tts_failed',
    turn_aborted: 'settingsVoice.local.machineErrors.turn_aborted',
    authentication_required: 'settingsVoice.local.machineErrors.authentication_required',
    session_unavailable: 'settingsVoice.local.machineErrors.session_unavailable',
    unsupported_runtime: 'settingsVoice.local.machineErrors.unsupported_runtime',
    update_required: 'settingsVoice.local.machineErrors.update_required',
    feature_unavailable: 'settingsVoice.local.machineErrors.feature_unavailable',
    service_temporarily_unavailable: 'errors.voiceServiceUnavailable',
} as const;

/**
 * A machine error kind is a family; some of its safe reasons carry their own sentence because the
 * next step differs from the family's generic copy. Any other reason keeps the kind's copy, so a
 * raw reason code or transport text is never shown.
 */
export const VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS = {
    ...HOSTED_VOICE_START_COPY,
    ...HOSTED_VOICE_STOP_COPY,
    voice_context_limit: 'settingsVoice.local.machineErrors.conversation_full',
    voice_audio_buffer_limit: 'settingsVoice.local.machineErrors.audio_buffer_limit',
    voice_provider_token_limit: 'session.usageLimitRecovery.banner.title',
    voice_provider_dollar_limit: 'session.usageLimitRecovery.banner.title',
    [HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE]: 'errors.voiceServiceUnavailable',
    // The Home's speech service refused it: only whoever runs the Home can repair that.
    voice_tts_provider_payment_required: 'settingsVoice.local.machineErrors.hosted_out_of_credit',
    voice_tts_provider_unauthorized: 'voice.readiness.hosted_voice_unconfigured',
    voice_tts_provider_configuration_invalid: 'voice.readiness.hosted_voice_unconfigured',
    voice_capture_recovered: 'voice.readiness.voice_capture_recovered',
    empty_transcript: 'voiceAssistant.dictationNoSpeech',
    audio_user_gesture_required: 'settingsVoice.local.machineErrors.audio_user_gesture_required',
    voice_agent_target_session_inactive: 'settingsVoice.local.machineErrors.target_session_inactive',
    voice_agent_target_session_offline: 'settingsVoice.local.machineErrors.target_session_offline',
    voice_agent_target_machine_offline: 'voice.readiness.execution_machine_incompatible',
    execution_machine_incompatible: 'voice.readiness.execution_machine_incompatible',
    execution_machine_missing: 'voice.readiness.execution_machine_missing',
    execution_machine_unknown: 'voice.readiness.execution_machine_unknown',
    usage_limit: 'session.usageLimitRecovery.banner.title',
    scoped_session_encryption_unavailable: 'session.sharing.failedToDecrypt',
    session_encryption_not_found: 'session.sharing.failedToDecrypt',
    daemon_streaming_stt_runtime_unavailable: 'settingsVoice.local.daemonInference.states.runtimeUnavailable',
    voice_previous_session_stop_failed: 'settingsVoice.local.machineErrors.previous_session_stop_failed',
    too_many_sessions: 'settingsVoice.local.machineErrors.voice_in_use',
    rate_limited: 'settingsAccount.nativePassword.rateLimited',
    voice_agent_selection_unavailable: 'settingsVoice.local.machineErrors.agent_selection_unavailable',
    voice_provider_agent_unavailable: 'settingsVoice.local.machineErrors.provider_agent_unavailable',
    voice_session_config_rejected: 'settingsVoice.local.machineErrors.session_config_rejected',
    voice_webrtc_unavailable: 'voice.readiness.platform_unsupported',
    voice_agent_startup_instructions_unsupported: 'settingsVoice.local.machineErrors.agent_selection_unavailable',
    execution_run_protocol_unsupported: 'settingsVoice.local.machineErrors.agent_selection_unavailable',
    [SERVER_UNREACHABLE_ERROR_CODE]: 'settingsPlugins.targetSelection.unreachableThisHome',
    provider_response_invalid: 'settingsVoice.local.machineErrors.provider_response_invalid',
    voice_response_incomplete: 'settingsVoice.local.machineErrors.voice_response_incomplete',
    plugin_voice_provider_operation_failed: 'settingsVoice.local.machineErrors.provider_response_invalid',
    source_runtime_reload_required: 'session.startFailure.cause.SOURCE_RUNTIME_RELOAD_REQUIRED',
    observation_unavailable: 'hunkReview.imageUnreadable',
} as const;

export type VoiceMachineErrorTranslationKey =
    | (typeof VOICE_MACHINE_ERROR_TRANSLATION_KEYS)[keyof typeof VOICE_MACHINE_ERROR_TRANSLATION_KEYS]
    | (typeof VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS)[keyof typeof VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS];

function isVoiceMachineErrorReasonWithCopy(
    reason: string | undefined,
): reason is keyof typeof VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS {
    return reason !== undefined
        && Object.prototype.hasOwnProperty.call(VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS, reason);
}

export function resolveVoiceMachineErrorTranslationKey(
    kind: VoiceMachineErrorKind,
    reason?: string,
): VoiceMachineErrorTranslationKey {
    // Capture retains the public error code; Send retains the safe message.
    const copyReason = reason?.toLowerCase();
    if (copyReason === 'observation_unavailable') return VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS[copyReason];
    if ((kind === 'session_unavailable' || kind === 'execution_machine_unavailable'
        || kind === 'service_temporarily_unavailable' || kind === 'provider_setup_required'
        || (kind === 'transport_disconnect' && copyReason === 'voice_capture_recovered')
        || (kind === 'provider_error' && (copyReason === 'empty_transcript' || copyReason === 'daemon_streaming_stt_runtime_unavailable' || copyReason === 'usage_limit' || copyReason === 'too_many_sessions' || copyReason === 'rate_limited'
            || copyReason === SERVER_UNREACHABLE_ERROR_CODE
            || copyReason === 'voice_response_incomplete'
            || copyReason === 'provider_response_invalid' || copyReason === 'plugin_voice_provider_operation_failed'
            || copyReason === 'source_runtime_reload_required'
            || isHostedVoiceConversationStopCause(copyReason))))
        && isVoiceMachineErrorReasonWithCopy(copyReason)) {
        return VOICE_MACHINE_ERROR_REASON_TRANSLATION_KEYS[copyReason];
    }
    switch (kind) {
        case 'mic_permission_revoked':
            return VOICE_MACHINE_ERROR_TRANSLATION_KEYS.mic_permission_denied;
        default:
            return VOICE_MACHINE_ERROR_TRANSLATION_KEYS[kind];
    }
}
