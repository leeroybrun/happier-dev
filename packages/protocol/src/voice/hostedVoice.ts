import { z } from "../zodRuntimePolicy.js";

export const happierVoicePersonas = {
    clara: { displayName: "Clara", description: "Clear and steady" },
    nora: { displayName: "Nora", description: "Warm and conversational" },
    milo: { displayName: "Milo", description: "Bright and expressive" },
    lina: { displayName: "Lina", description: "Gentle and relaxed" },
    hugo: { displayName: "Hugo", description: "Grounded and measured" },
} as const;

export type HappierVoicePersonaId = keyof typeof happierVoicePersonas;
export const defaultHappierVoicePersonaId = "clara" satisfies HappierVoicePersonaId;
export const happierVoicePersonaIdSchema = z.custom<HappierVoicePersonaId>(
    (value) => typeof value === "string" && Object.hasOwn(happierVoicePersonas, value),
);

export const hostedVoicePurposeSchema = z.enum(["conversation", "dictation"]);
export type HostedVoicePurpose = z.infer<typeof hostedVoicePurposeSchema>;
export const defaultHostedVoicePurpose: HostedVoicePurpose = "conversation";
export const voiceHeartbeatIntervalMs = 15_000;
/** A Home update keeps the Home silent for 23 to 44 seconds (16 measured, one took 68), and the bridge reports only every 15. */
export const voiceHeartbeatGraceMs = 5 * voiceHeartbeatIntervalMs;

export const HOSTED_VOICE_PACK_OFFER_PREFIX_V1 = 'voice_pack:';

export function hostedVoicePackOfferIdV1(minutes: number): string {
    return `${HOSTED_VOICE_PACK_OFFER_PREFIX_V1}${minutes}`;
}

const usageCounter = z.int().check(z.minimum(0));
export const hostedVoiceProviderModalityUsageSchema = z.object({
    textInputTokens: z.optional(usageCounter),
    imageInputTokens: z.optional(usageCounter),
    audioInputTokens: z.optional(usageCounter),
    cachedTextInputTokens: z.optional(usageCounter),
    cachedImageInputTokens: z.optional(usageCounter),
    cachedAudioInputTokens: z.optional(usageCounter),
});

/** A bridge report can advance the aggregates even when its breakdown is unusable. */
export const hostedVoiceProviderUsageReportSchema = z.object({
    inputTokens: usageCounter,
    outputTokens: usageCounter,
    cachedInputTokens: usageCounter,
    ...hostedVoiceProviderModalityUsageSchema.shape,
    interruptedInputTokens: z.optional(usageCounter),
    interruptedOutputTokens: z.optional(usageCounter),
    sttAudioBytes: usageCounter,
    ttsCharacters: usageCounter,
    llmUsageIncomplete: z.boolean(),
}).check(z.refine(usage => usage.cachedInputTokens <= usage.inputTokens));

export const hostedVoiceProviderUsageSchema = hostedVoiceProviderUsageReportSchema.check(z.refine(usage =>
    (usage.textInputTokens ?? 0) + (usage.imageInputTokens ?? 0) + (usage.audioInputTokens ?? 0) <= usage.inputTokens &&
    (usage.cachedTextInputTokens ?? 0) + (usage.cachedImageInputTokens ?? 0) + (usage.cachedAudioInputTokens ?? 0) <= usage.cachedInputTokens &&
    (usage.imageInputTokens === undefined || (usage.cachedImageInputTokens ?? 0) <= usage.imageInputTokens) &&
    (usage.audioInputTokens === undefined || (usage.cachedAudioInputTokens ?? 0) <= usage.audioInputTokens)
));
export type HostedVoiceProviderUsage = z.infer<typeof hostedVoiceProviderUsageSchema>;

export const emptyHostedVoiceProviderUsage: HostedVoiceProviderUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    sttAudioBytes: 0,
    ttsCharacters: 0,
    llmUsageIncomplete: false,
};

export const hostedVoiceDeadlineCauseSchema = z.enum([
    "voice_balance_depleted",
    "voice_session_cap_reached",
    "voice_daily_cap_reached",
    "voice_global_cap_reached",
    "voice_lease_expired",
]);
export type HostedVoiceDeadlineCause = z.infer<typeof hostedVoiceDeadlineCauseSchema>;
export type HostedVoiceStopCause = "voice_no_allowance" | HostedVoiceDeadlineCause;

export function isHostedVoiceStopCause(value: unknown): value is HostedVoiceStopCause {
    return value === "voice_no_allowance" || hostedVoiceDeadlineCauseSchema.safeParse(value).success;
}

const hostedVoiceConversationLimitSchema = z.enum([
    "voice_context_limit",
    "voice_provider_usage_unavailable",
    "voice_provider_token_limit",
    "voice_provider_dollar_limit",
    "voice_tool_result_limit",
    "voice_user_message_limit",
    "voice_message_rate_limit",
    "voice_audio_rate_limit",
    "voice_audio_buffer_limit",
]);
const hostedVoiceTtsStopCauseSchema = z.enum([
    "voice_tts_provider_unauthorized",
    "voice_tts_provider_payment_required",
    "voice_tts_provider_configuration_invalid",
]);
export const HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE = 'voice_llm_provider_unavailable';
export type HostedVoiceTtsStopCause = z.infer<typeof hostedVoiceTtsStopCauseSchema>;
export type HostedVoiceConversationStopCause = HostedVoiceStopCause | HostedVoiceTtsStopCause
    | typeof HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE | z.infer<typeof hostedVoiceConversationLimitSchema>;

export function isHostedVoiceTtsStopCause(value: unknown): value is HostedVoiceTtsStopCause {
    return hostedVoiceTtsStopCauseSchema.safeParse(value).success;
}

export function isHostedVoiceConversationStopCause(value: unknown): value is HostedVoiceConversationStopCause {
    return value === HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE || isHostedVoiceStopCause(value)
        || isHostedVoiceTtsStopCause(value) || hostedVoiceConversationLimitSchema.safeParse(value).success;
}

const seconds = z.number().check(z.int(), z.minimum(0));
export const hostedVoicePackOfferSchema = z.object({
    minutes: z.int().check(z.positive()),
    amountMinor: z.int().check(z.positive()),
    currency: z.string().check(z.regex(/^[A-Z]{3}$/)),
});
/** Owned Voice seconds still available in the next expiring purchased lot(s). */
export const voicePackExpirySchema = z.object({
    at: z.iso.datetime(),
    amount: z.int().check(z.positive()),
});
export const hostedVoiceBalanceSchema = z.object({
    remainingSeconds: seconds,
    monthlyIncludedSeconds: seconds,
    /** A renewable self-hosted session limit, separate from monthly and pack credit. */
    sessionLimitSeconds: z.optional(seconds.check(z.positive())),
    /** The Home's concurrent conversation limit after applying allowances. */
    maxConcurrentSessions: z.optional(z.int().check(z.minimum(0))),
    packRemainingSeconds: seconds,
    packNextExpiry: z.optional(voicePackExpirySchema),
    resetsAt: z.iso.datetime(),
    planId: z.nullable(z.string()),
    canPurchaseTopUp: z.boolean(),
    packOffers: z.optional(z.array(hostedVoicePackOfferSchema)),
    status: z.enum(["ready", "low", "depleted", "no_minutes_on_plan"]),
    /** Why a self-hosted Home cannot admit another conversation until reset. */
    depletionCause: z.optional(z.literal("monthly_session_limit")),
});
export type HostedVoiceBalance = z.infer<typeof hostedVoiceBalanceSchema>;
