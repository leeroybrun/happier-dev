import { SessionIdSchema } from '../../idsV1.js';
import { asProtocolZod } from '../../../plugins/actions/internalProtocolZodAdapter.js';
import { lazyZodSchema } from '../../../lazyZodSchema.js';
import { z } from '../../../zodRuntimePolicy.js';
import { createStoredReadSchema } from '../../../json/storedReadSchema.js';
import type { PrimaryTurnStatusV1, SessionRuntimeIssueV1 } from '../../control/runtimeIssueV1.js';

import {
  ConnectedServiceAuthGroupIdSchema,
  ConnectedServiceProfileIdSchema,
  ConnectedServiceQuotaRecoveryCreditsV1Schema,
} from '../../../connect/connectedServiceSchemas.js';
import { ConnectedAccountServiceKeyIngressSchema } from '../../../connect/connectedServiceBindings.js';
import { MultiProviderPoolRecoveryV1Schema } from '../../../connect/multiProviderPoolV1.js';

export const SESSION_USAGE_LIMIT_WAITS_PATH_V1 = '/v1/sessions/usage-limit-waits';

const UsageLimitWaitDueAtV1Schema = lazyZodSchema(() => z.number().check(z.int(), z.nonnegative()));
const UsageLimitArmedV1Schema = lazyZodSchema(() => z.strictObject({
  status: z.literal('armed'),
  dueAtMs: z.nullable(UsageLimitWaitDueAtV1Schema),
}));
const UsageLimitClearedV1Schema = lazyZodSchema(() => z.strictObject({
  status: z.literal('cleared'),
  dueAtMs: z.null(),
}));
export const SessionUsageLimitWaitStateV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  UsageLimitArmedV1Schema, UsageLimitClearedV1Schema,
]));
export type SessionUsageLimitWaitStateV1 = z.infer<typeof SessionUsageLimitWaitStateV1Schema>;

const usageLimitWaitIdentityV1 = () => ({
  sessionId: asProtocolZod(SessionIdSchema),
  intentRevision: z.number().check(z.int(), z.nonnegative()),
});
export const SessionUsageLimitWaitV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ ...UsageLimitArmedV1Schema.shape, ...usageLimitWaitIdentityV1() }),
  z.strictObject({ ...UsageLimitClearedV1Schema.shape, ...usageLimitWaitIdentityV1() }),
]));
export type SessionUsageLimitWaitV1 = z.infer<typeof SessionUsageLimitWaitV1Schema>;

export const SessionUsageLimitWaitPageV1Schema = lazyZodSchema(() => z.strictObject({
  waits: z.array(SessionUsageLimitWaitV1Schema),
  nextCursor: z.nullable(asProtocolZod(SessionIdSchema)),
}));

export const SESSION_USAGE_LIMIT_RECOVERY_STATE_FIELD_ID = 'runtime.usageLimitRecovery' as const;
export const SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY = 'sessionUsageLimitRecoveryV1' as const;

const temporaryThrottleFingerprintPrefix = 'temporary-throttle:' as const;

export function isTemporaryThrottleRecoveryFingerprint(fingerprint: string | null | undefined): fingerprint is `${typeof temporaryThrottleFingerprintPrefix}${string}` {
  return fingerprint?.startsWith(temporaryThrottleFingerprintPrefix) === true;
}

export function projectTemporaryThrottleRecoveryFingerprint(fingerprint: string): string {
  return isTemporaryThrottleRecoveryFingerprint(fingerprint) ? fingerprint : `${temporaryThrottleFingerprintPrefix}${fingerprint}`;
}

export function isDaemonRetryWaitForIssue(
  issue: Pick<SessionRuntimeIssueV1, 'occurredAt'>,
  wait: Pick<SessionUsageLimitRecoveryV1, 'issueFingerprint' | 'armedAtMs'> | null | undefined,
): boolean {
  return !!wait && isTemporaryThrottleRecoveryFingerprint(wait.issueFingerprint) && wait.armedAtMs >= issue.occurredAt;
}

const SessionUsageLimitRecoveryNativeAuthSelectionV1Schema = lazyZodSchema(() => z.strictObject({
    kind: z.literal('native'),
    serviceId: z.optional(z.nullable(ConnectedAccountServiceKeyIngressSchema)),
  }));

const SessionUsageLimitRecoveryProfileAuthSelectionV1Schema = lazyZodSchema(() => z.strictObject({
    kind: z.literal('profile'),
    serviceId: ConnectedAccountServiceKeyIngressSchema,
    profileId: ConnectedServiceProfileIdSchema,
  }));

const SessionUsageLimitRecoveryGroupAuthSelectionV1Schema = lazyZodSchema(() => z.strictObject({
    kind: z.literal('group'),
    serviceId: ConnectedAccountServiceKeyIngressSchema,
    groupId: ConnectedServiceAuthGroupIdSchema,
    profileId: z.nullable(ConnectedServiceProfileIdSchema),
  }));

export const SessionUsageLimitRecoveryAuthSelectionV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  SessionUsageLimitRecoveryNativeAuthSelectionV1Schema,
  SessionUsageLimitRecoveryProfileAuthSelectionV1Schema,
  SessionUsageLimitRecoveryGroupAuthSelectionV1Schema,
]));
export type SessionUsageLimitRecoveryAuthSelectionV1 = z.infer<
  typeof SessionUsageLimitRecoveryAuthSelectionV1Schema
>;

export const SessionUsageLimitRecoveryStatusV1Schema = lazyZodSchema(() => z.enum([
  'armed',
  'waiting',
  'checking',
  'paused',
  'exhausted',
  'cancelled',
]));
export type SessionUsageLimitRecoveryStatusV1 = z.infer<typeof SessionUsageLimitRecoveryStatusV1Schema>;

export const SessionUsageLimitRecoveryResumePromptModeV1Schema = lazyZodSchema(() => z.enum(['standard', 'off', 'custom']));
export type SessionUsageLimitRecoveryResumePromptModeV1 =
  z.infer<typeof SessionUsageLimitRecoveryResumePromptModeV1Schema>;

export const SessionUsageLimitRecoveryV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1),
    status: SessionUsageLimitRecoveryStatusV1Schema,
    resumePromptMode: z._default(SessionUsageLimitRecoveryResumePromptModeV1Schema, 'standard'),
    issueFingerprint: z.string().check(z.trim(), z.minLength(1)),
    armedAtMs: z.number().check(z.int(), z.nonnegative()),
    runtimeAuthRecoveryAttemptId: z.optional(z.string().check(z.trim(), z.minLength(1))),
    resetAtMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
    nextCheckAtMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
    attemptCount: z.number().check(z.int(), z.nonnegative()),
    maxAttempts: z.number().check(z.int(), z.nonnegative()),
    lastProbeError: z.nullable(z.string().check(z.trim(), z.minLength(1))),
    selectedAuth: SessionUsageLimitRecoveryAuthSelectionV1Schema,
    recoveryCredits: z.optional(ConnectedServiceQuotaRecoveryCreditsV1Schema),
    multiProviderPoolRecoveryV1: z.optional(MultiProviderPoolRecoveryV1Schema),
  }));
export type SessionUsageLimitRecoveryV1 = z.infer<typeof SessionUsageLimitRecoveryV1Schema>;

export function isPendingUsageLimitRecoveryStatus(status: SessionUsageLimitRecoveryStatusV1): boolean {
  return status === 'armed' || status === 'waiting' || status === 'checking';
}

/** A wait holds the Session's messages only while a check is due that can end it; after a failed check none is. */
export function doesUsageLimitWaitHoldMessagesV1(
  wait: Readonly<{ armed: boolean; dueAtMs: number | bigint | null }> | null | undefined,
): boolean {
  return wait?.armed === true && wait.dueAtMs !== null;
}

/**
 * What everybody who may read the Session learns of a running wait: that it waits, until when, and which wait
 * it is, so that one of them who may act cancels exactly that one. Never the account, its pool or a check's error.
 */
export const SESSION_SHARED_USAGE_LIMIT_WAIT_METADATA_KEY = 'usageLimitWaitV1' as const;
export const SessionSharedUsageLimitWaitV1Schema = lazyZodSchema(() => z.strictObject({
  ...z.pick(SessionUsageLimitRecoveryV1Schema, {
    issueFingerprint: true, armedAtMs: true, runtimeAuthRecoveryAttemptId: true, resetAtMs: true, nextCheckAtMs: true,
    attemptCount: true,
  }).shape,
  status: z.enum(['armed', 'waiting', 'checking', 'paused']),
}));
export type SessionSharedUsageLimitWaitV1 = z.infer<typeof SessionSharedUsageLimitWaitV1Schema>;

/**
 * The Session's running wait, for whoever holds this metadata: the owner's recovery decides where it is present,
 * otherwise the shared wait. `null` once it is over.
 */
export function readSessionUsageLimitWaitFromMetadata(metadata: unknown): SessionSharedUsageLimitWaitV1 | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const recovery: unknown = Reflect.get(metadata, SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY);
  if (recovery === undefined) {
    return createStoredReadSchema(SessionSharedUsageLimitWaitV1Schema)
      .safeParse(Reflect.get(metadata, SESSION_SHARED_USAGE_LIMIT_WAIT_METADATA_KEY)).data ?? null;
  }
  const parsed = createStoredReadSchema(SessionUsageLimitRecoveryV1Schema).safeParse(recovery);
  if (!parsed.success) return null;
  const { status, issueFingerprint, armedAtMs, runtimeAuthRecoveryAttemptId, resetAtMs, nextCheckAtMs, attemptCount } = parsed.data;
  if (status === 'exhausted' || status === 'cancelled') return null;
  return {
    status, issueFingerprint, armedAtMs, resetAtMs, nextCheckAtMs, attemptCount,
    ...(runtimeAuthRecoveryAttemptId ? { runtimeAuthRecoveryAttemptId } : {}),
  };
}

/**
 * The wait as the Session's other readers may have it. A daemon before the retry id was hashed, 0.2 included, spelled
 * the account and its pool in that id: such a wait stays with the owner until it ends.
 */
export function projectSessionSharedUsageLimitWaitV1(metadata: Record<string, unknown>): SessionSharedUsageLimitWaitV1 | null {
  const wait = readSessionUsageLimitWaitFromMetadata(metadata);
  if (!wait || !isTemporaryThrottleRecoveryFingerprint(wait.issueFingerprint)) return wait;
  const auth = createStoredReadSchema(SessionUsageLimitRecoveryV1Schema)
    .safeParse(metadata[SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY]).data?.selectedAuth;
  const names = auth?.kind === 'group' ? [auth.groupId, auth.profileId] : auth?.kind === 'profile' ? [auth.profileId] : [];
  return names.some(name => name && `${wait.issueFingerprint}:`.includes(`:${name}:`)) ? null : wait;
}

/** Presentation only: never carries selected credential/profile identities or resume configuration. */
export const SessionUsageLimitRecoveryDisplayV1Schema = lazyZodSchema(() => z.strictObject({
  ...z.pick(SessionUsageLimitRecoveryV1Schema, {
    v: true, status: true, issueFingerprint: true, armedAtMs: true, resetAtMs: true,
    nextCheckAtMs: true, attemptCount: true, maxAttempts: true, lastProbeError: true,
  }).shape,
  authSelectionKind: z.enum(['native', 'profile', 'group']),
}));
export type SessionUsageLimitRecoveryDisplayV1 = z.infer<typeof SessionUsageLimitRecoveryDisplayV1Schema>;

/** Full readers and display-only readers share one projection, without fabricating full recovery state. */
export function projectSessionUsageLimitRecoveryDisplayV1(
  recovery: SessionUsageLimitRecoveryV1 | SessionUsageLimitRecoveryDisplayV1 | null | undefined,
): SessionUsageLimitRecoveryDisplayV1 | null {
  if (!recovery) return null;
  if ('authSelectionKind' in recovery) return recovery;
  return {
    v: 1, status: recovery.status, issueFingerprint: recovery.issueFingerprint,
    armedAtMs: recovery.armedAtMs, resetAtMs: recovery.resetAtMs, nextCheckAtMs: recovery.nextCheckAtMs,
    attemptCount: recovery.attemptCount, maxAttempts: recovery.maxAttempts, lastProbeError: recovery.lastProbeError,
    authSelectionKind: recovery.selectedAuth.kind,
  };
}

/** Persisted recovery fingerprint, including the clock for exact attempt and Cancel identity. */
export function buildUsageLimitIssueFingerprint(issue: SessionRuntimeIssueV1, fallbackAgentId = 'unknown-agent'): string {
  return ['usage-limit', issue.agentId ?? fallbackAgentId, issue.agentTurnId ?? 'unknown-turn',
    String(issue.occurredAt), String(issue.usageLimit?.resetAtMs ?? 'no-reset')].join(':');
}

/** Remove the clock from a failure fingerprint. Legacy opaque IDs retain exact identity. */
export function readUsageLimitIssueFailureIdentity(fingerprint: string): string {
  if (!/^usage-limit:.+:.+:[0-9]+:(?:[0-9]+|no-reset)$/.test(fingerprint)) return fingerprint;
  return fingerprint.slice(0, fingerprint.lastIndexOf(':'));
}

export function sameUsageLimitIssueFingerprint(left: string, right: string): boolean {
  if (left === right) return true;
  const leftFailure = readUsageLimitIssueFailureIdentity(left);
  const rightFailure = readUsageLimitIssueFailureIdentity(right);
  return leftFailure !== left && rightFailure !== right && leftFailure === rightFailure;
}

export function isSessionUsageLimitRecoveryForIssue(
  issue: SessionRuntimeIssueV1,
  recovery: Pick<SessionUsageLimitRecoveryV1, 'issueFingerprint'>,
  fallbackAgentId?: string,
): boolean {
  return sameUsageLimitIssueFingerprint(recovery.issueFingerprint, buildUsageLimitIssueFingerprint(issue, fallbackAgentId))
    // 0.2 used this sentinel when the issue carried no provider identity. The issue ingress
    // already translates provider/providerTurnId; this preserves only the absent-id spelling.
    || (!issue.agentId && sameUsageLimitIssueFingerprint(recovery.issueFingerprint, buildUsageLimitIssueFingerprint(issue, 'unknown-provider')));
}

/** A different observed failure cannot inherit an earlier recovery's authority. */
export function readSessionUsageLimitRecoveryForIssue(
  value: unknown,
  issue?: SessionRuntimeIssueV1 | null,
  fallbackAgentId?: string,
): SessionUsageLimitRecoveryV1 | null {
  const parsed = SessionUsageLimitRecoveryV1Schema.safeParse(value);
  if (!parsed.success) return null;
  return issue && !isSessionUsageLimitRecoveryForIssue(issue, parsed.data, fallbackAgentId)
    ? null
    : parsed.data;
}

export const SessionStateUsageLimitRecoveryValueSchema = SessionUsageLimitRecoveryV1Schema;

/** Metadata is admitted once at the boundary, then the typed value is carried by its readers. */
export function readSessionUsageLimitRecoveryFromMetadata(metadata: unknown): SessionUsageLimitRecoveryV1 | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const value = Reflect.get(metadata, SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY);
  return value == null ? null : readSessionUsageLimitRecoveryForIssue(value);
}

/** The limit is there whether or not somebody waits for it: cancelling a wait doesn't lift it. */
export function isSessionUsageLimitIssueCurrentV1(input: Readonly<{
  issue: SessionRuntimeIssueV1 | null | undefined;
  latestTurnStatus?: PrimaryTurnStatusV1 | null;
  hasActivityAfterRuntimeIssue?: boolean;
}>): boolean {
  const issue = input.issue;
  if (!issue || (issue.source !== 'usage_limit' && issue.code !== 'usage_limit')) return false;
  if (input.latestTurnStatus === 'completed' || input.latestTurnStatus === 'waiting') return false;
  return !(input.latestTurnStatus === 'in_progress' && input.hasActivityAfterRuntimeIssue === true);
}
