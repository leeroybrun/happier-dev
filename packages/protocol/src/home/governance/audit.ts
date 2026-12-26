import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';

import { AccountDisplayProfileV1Schema } from '../../account/accountDisplayProfileV1.js';
import { AccountStatusV1Schema, HomeRoleV1Schema } from './roles.js';

/**
 * The Home administration audit trail (plan `2026-09-26-home-owner-console` §3.9, D-2).
 *
 * One event is written inside the transaction of the administration mutation it records, so an
 * event exists exactly when its change committed. Summaries are strict per action and never carry a
 * secret value or another person's email: a secret change reads only `unset → set`.
 */
export const HomeAdministrationActorKindV1Schema = lazyZodSchema(() => z.enum([
  /** A signed-in Account acting through the Home administration surface. */
  'account',
  /** `happier-server --claim-home-owner`, run by whoever operates the deployment. */
  'deployment_command',
  /** The managed Personal Home runtime assigning its sole Account as owner. */
  'personal_home_bootstrap',
  /** The installed Machine controller reporting a native infrastructure effect. */
  'managed_controller',
]));
export type HomeAdministrationActorKindV1 = z.infer<typeof HomeAdministrationActorKindV1Schema>;

export const HomeAdministrationTargetKindV1Schema = lazyZodSchema(() => z.enum([
  'account', 'setting', 'identity_provider', 'github_app', 'community_index_listing', 'machine',
]));
export type HomeAdministrationTargetKindV1 = z.infer<typeof HomeAdministrationTargetKindV1Schema>;

export const HomeGovernancePolicyFieldV1Schema = lazyZodSchema(() => z.enum([
  'teamCreationPolicy',
  'teamsVisibleToMembers',
  'authenticationPolicy',
  'teamProviderPolicy',
  'identityNetworkPolicy',
  'sessionDefaults',
]));
export type HomeGovernancePolicyFieldV1 = z.infer<typeof HomeGovernancePolicyFieldV1Schema>;

const JsonValueSchema = lazyZodSchema(() => z.unknown());

const SettingChangeSchema = lazyZodSchema(() => z.discriminatedUnion('secret', [
  z.strictObject({
    secret: z.literal(false),
    key: z.string().check(z.minLength(1)),
    from: z.nullable(JsonValueSchema),
    to: z.nullable(JsonValueSchema),
  }),
  z.strictObject({
    secret: z.literal(true),
    key: z.string().check(z.minLength(1)),
    from: z.enum(['unset', 'set']),
    to: z.enum(['unset', 'set']),
  }),
]));

const EventBaseShape = {
  id: z.string().check(z.minLength(1)),
  /** Milliseconds since the epoch. */
  at: z.number().check(z.int(), z.minimum(0)),
  actor: z.strictObject({
    kind: HomeAdministrationActorKindV1Schema,
    accountId: z.nullable(z.string().check(z.minLength(1))),
    profile: z.nullable(AccountDisplayProfileV1Schema),
  }),
  target: z.nullable(z.strictObject({
    kind: HomeAdministrationTargetKindV1Schema,
    id: z.string().check(z.minLength(1)),
    /** Present for Account targets that still exist. */
    profile: z.nullable(AccountDisplayProfileV1Schema),
  })),
};

const IdentityProviderSummarySchema = lazyZodSchema(() => z.strictObject({ displayName: z.string().check(z.minLength(1)) }));
/** A GitHub App by the name people see: its slug, or its App id when it has none. */
const GitHubAppSummarySchema = lazyZodSchema(() => z.strictObject({ name: z.string().check(z.minLength(1)) }));

/**
 * Each action with its strict summary; adding an action is an additive protocol change.
 * `HomeAdministrationEventDetailV1` is what a writer supplies; the event adds identity, time,
 * actor and target.
 */
const DETAIL_SHAPES = {
  /**
   * An owner was assigned by a claim. The actor says who ran it; `via: 'claim_code'` marks a claim made
   * from the app with a one-time code printed by the server, whose actor is the claiming Account.
   */
  'home.owner.claim': z.strictObject({ via: z.optional(z.literal('claim_code')) }),
  'home.policy.set': z.strictObject({
    revision: z.number().check(z.int(), z.minimum(1)),
    changes: z.array(z.strictObject({
      field: HomeGovernancePolicyFieldV1Schema,
      from: z.nullable(JsonValueSchema),
      to: z.nullable(JsonValueSchema),
    })),
    /** The change widened sign-in, admission or storage policy and the owner confirmed it. */
    widening: z.optional(z.literal(true)),
  }),
  'home.settings.set': SettingChangeSchema,
  /** A pending restart value went back to what the running server started with (Discard, §3.14 r3). */
  'home.settings.discard': SettingChangeSchema,
  /** A Home worker opened a consented Saved Secret; the value never enters the event. */
  'hosted_worker.secret_used': z.strictObject({
    resourceId: z.string().check(z.minLength(1)),
    service: z.string().check(z.minLength(1)),
    purpose: z.string().check(z.minLength(1)),
    jobId: z.optional(z.string().check(z.minLength(1))),
  }),
  'machine.infrastructure_action': z.strictObject({ operation: z.enum(['create', 'start', 'stop', 'suspend', 'resume', 'delete', 'rebuild', 'resize']) }),
  'account.role.set': z.strictObject({ from: HomeRoleV1Schema, to: HomeRoleV1Schema }),
  'account.status.set': z.strictObject({ from: AccountStatusV1Schema, to: AccountStatusV1Schema }),
  'account.delete': z.strictObject({ outcome: z.enum(['deleted', 'disabled_pending_completion']) }),
  /** An administrator ended every signed-in session of the target (D-9); API tokens are unaffected. */
  'account.sign_out_everywhere': z.strictObject({}),
  'public_profile.restricted': z.strictObject({ reason: z.string() }),
  'public_profile.restored': z.strictObject({ reason: z.string() }),
  'community_index.listing.restricted': z.strictObject({ slug: z.string(), reason: z.string() }),
  'community_index.listing.restored': z.strictObject({ slug: z.string(), reason: z.string() }),
  'community_index.listing.verification.granted': z.strictObject({ slug: z.string(), reason: z.string() }),
  'community_index.listing.verification.revoked': z.strictObject({ slug: z.string(), reason: z.string() }),
  'community_index.listing.purged': z.strictObject({ slug: z.string(), reason: z.string(), version: z.optional(z.string()) }),
  'community_index.report.dismissed': z.strictObject({ slug: z.string(), reportId: z.string(), reason: z.string() }),
  'public_profile.handle_reclaimed': z.strictObject({ username: z.string(), reason: z.string(), notice: z.string() }),
  'billing.plan.set': z.strictObject({ planId: z.string(), reason: z.optional(z.string()), grantId: z.optional(z.string()), subscriptionId: z.optional(z.string()), effectiveAt: z.optional(z.enum(['now', 'renewal'])) }),
  'billing.plan.cancel': z.strictObject({ reason: z.optional(z.string()), revoked: z.number().check(z.int(), z.minimum(0)), subscriptionId: z.optional(z.string()), timing: z.optional(z.enum(['now', 'period_end'])), refundStatus: z.optional(z.enum(['not_requested', 'submitted', 'refused', 'outcome_unknown'])) }),
  'billing.credits.adjust': z.strictObject({ meter: z.string(), amount: z.number().check(z.int()), reason: z.optional(z.string()), key: z.string() }),
  'billing.resync': z.strictObject({ changed: z.boolean() }),
  'billing.reset.grant': z.strictObject({ meter: z.string(), amount: z.number().check(z.int(), z.positive()), reason: z.optional(z.string()) }),
  'billing.reset.token.issue': z.strictObject({ meter: z.string(), amount: z.number().check(z.int(), z.positive()), reason: z.optional(z.string()), grantId: z.string() }),
  'billing.bulk.apply': z.strictObject({ meter: z.string(), amount: z.number().check(z.int(), z.positive()), affectedCount: z.number().check(z.int(), z.minimum(0)), note: z.optional(z.string()) }),
  'economics.rates.apply': z.strictObject({ version: z.number().check(z.int(), z.minimum(1)) }),
  'economics.fixedCosts.apply': z.strictObject({ id: z.string(), operation: z.enum(['set', 'remove']) }),
  /** One ended Team membership lifetime; the Account target is its subject. */
  'teams.members.remove': z.strictObject({ teamId: z.string().check(z.minLength(1)), membershipId: z.string().check(z.minLength(1)), teamName: z.string().check(z.minLength(1)) }),
  // Home-owned identity providers and GitHub Apps (Sign-in providers). The summary names the
  // provider or App; a secret change says only that it was replaced, never its value.
  'identity_provider.create': IdentityProviderSummarySchema,
  'identity_provider.update': IdentityProviderSummarySchema,
  'identity_provider.secret.replace': IdentityProviderSummarySchema,
  'identity_provider.enable': IdentityProviderSummarySchema,
  'identity_provider.disable': IdentityProviderSummarySchema,
  'identity_provider.remove': IdentityProviderSummarySchema,
  'github_app.create': GitHubAppSummarySchema,
  'github_app.update': lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(GitHubAppSummarySchema, { secretsReplaced: z.boolean() }))),
  'github_app.installation.verify': lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(GitHubAppSummarySchema, { organization: z.string().check(z.minLength(1)) }))),
  'github_app.installation.remove': lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(GitHubAppSummarySchema, { organization: z.string().check(z.minLength(1)) }))),
  'github_app.installation.token_issue': z.strictObject({
    name: z.string().check(z.minLength(1)),
    /** Absent for the Home's own App. */
    teamId: z.optional(z.string().check(z.minLength(1))),
    installationId: z.string().check(z.minLength(1)),
    repositoryId: z.string().check(z.regex(/^[1-9][0-9]*$/u)),
    machineId: z.string().check(z.minLength(1)),
  }),
} as const;

type DetailShapes = typeof DETAIL_SHAPES;
export type HomeAdministrationActionV1 = keyof DetailShapes;
export type HomeAdministrationEventDetailV1 = {
  [A in HomeAdministrationActionV1]: Readonly<{ action: A; summary: z.infer<DetailShapes[A]> }>;
}[HomeAdministrationActionV1];

export const HOME_ADMINISTRATION_ACTIONS_V1 = Object.keys(DETAIL_SHAPES) as readonly HomeAdministrationActionV1[];

export const HomeAdministrationActionV1Schema = lazyZodSchema(() => z.enum(
  HOME_ADMINISTRATION_ACTIONS_V1 as unknown as [HomeAdministrationActionV1, ...HomeAdministrationActionV1[]],
));

function eventOption<A extends HomeAdministrationActionV1>(action: A) {
  return z.strictObject({ ...EventBaseShape, action: z.literal(action), summary: DETAIL_SHAPES[action] });
}

export const HomeAdministrationEventV1Schema = lazyZodSchema(() => z.discriminatedUnion('action', [
  eventOption('home.owner.claim'),
  eventOption('home.policy.set'),
  eventOption('home.settings.set'),
  eventOption('home.settings.discard'),
  eventOption('hosted_worker.secret_used'),
  eventOption('machine.infrastructure_action'),
  eventOption('account.role.set'),
  eventOption('account.status.set'),
  eventOption('account.delete'),
  eventOption('account.sign_out_everywhere'),
  eventOption('public_profile.restricted'),
  eventOption('public_profile.restored'),
  eventOption('public_profile.handle_reclaimed'),
  eventOption('community_index.listing.restricted'),
  eventOption('community_index.listing.restored'),
  eventOption('community_index.listing.verification.granted'),
  eventOption('community_index.listing.verification.revoked'),
  eventOption('community_index.listing.purged'),
  eventOption('community_index.report.dismissed'),
  eventOption('billing.plan.set'),
  eventOption('billing.plan.cancel'),
  eventOption('billing.credits.adjust'),
  eventOption('billing.resync'),
  eventOption('billing.reset.grant'),
  eventOption('billing.reset.token.issue'),
  eventOption('billing.bulk.apply'),
  eventOption('economics.rates.apply'),
  eventOption('economics.fixedCosts.apply'),
  eventOption('teams.members.remove'),
  eventOption('identity_provider.create'),
  eventOption('identity_provider.update'),
  eventOption('identity_provider.secret.replace'),
  eventOption('identity_provider.enable'),
  eventOption('identity_provider.disable'),
  eventOption('identity_provider.remove'),
  eventOption('github_app.create'),
  eventOption('github_app.update'),
  eventOption('github_app.installation.verify'),
  eventOption('github_app.installation.remove'),
  eventOption('github_app.installation.token_issue'),
]));

export type HomeAdministrationEventV1 = z.infer<typeof HomeAdministrationEventV1Schema>;

/** Parses a stored summary against its action's strict shape; `null` for an unknown or drifted row. */
export function parseHomeAdministrationEventDetailV1(action: string, summary: unknown): HomeAdministrationEventDetailV1 | null {
  if (!Object.hasOwn(DETAIL_SHAPES, action)) return null;
  const parsed = DETAIL_SHAPES[action as HomeAdministrationActionV1].safeParse(summary);
  return parsed.success ? ({ action, summary: parsed.data } as HomeAdministrationEventDetailV1) : null;
}

export const HOME_AUDIT_PAGE_LIMIT_DEFAULT_V1 = 50;
export const HOME_AUDIT_PAGE_LIMIT_MAX_V1 = 100;
export const HOME_AUDIT_PAGE_CURSOR_MAX_LENGTH_V1 = 512;

/** Newest first, keyset over `(at, id)`; `targetId` narrows to events about one target. */
export const HomeAuditListInputV1Schema = lazyZodSchema(() => z.strictObject({
  cursor: z.optional(z.nullable(z.string().check(z.minLength(1), z.maxLength(HOME_AUDIT_PAGE_CURSOR_MAX_LENGTH_V1)))),
  limit: z.optional(z.number().check(z.int(), z.minimum(1), z.maximum(HOME_AUDIT_PAGE_LIMIT_MAX_V1))),
  targetId: z.optional(z.string().check(z.minLength(1), z.maxLength(256))),
}));

export type HomeAuditListInputV1 = z.infer<typeof HomeAuditListInputV1Schema>;

export const HomeAuditListResultV1Schema = lazyZodSchema(() => z.strictObject({
  items: z.array(HomeAdministrationEventV1Schema),
  nextCursor: z.nullable(z.string().check(z.minLength(1), z.maxLength(HOME_AUDIT_PAGE_CURSOR_MAX_LENGTH_V1))),
}));

export type HomeAuditListResultV1 = z.infer<typeof HomeAuditListResultV1Schema>;
