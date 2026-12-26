import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '../../connect/connectedServiceUxDiagnostics.js';
import { SHARED_CONNECTION_REFUSAL_CODES_V1 } from '../../providers/sharedConnectionRefusalV1.js';
import { TeamCredentialUsageLimitMetricV1Schema } from './usageV1.js';

export const TeamCredentialLimitReachedReadinessV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('limit_reached'),
  metric: z.optional(TeamCredentialUsageLimitMetricV1Schema),
  resetsAtUtc: z.optional(z.string().check(z.iso.datetime())),
}));

/** Safe, content-free readiness reported by the credential-resource owner. */
export const TeamCredentialResourceReadinessV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('available') }),
  z.strictObject({ kind: z.literal('resource_corrupt') }),
  z.strictObject({ kind: z.literal('resource_unavailable') }),
  z.strictObject({ kind: z.literal('source_unavailable'),
    reason: z.optional(z.enum([CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired,
      'share_again_required', 'share_record_unavailable', ...SHARED_CONNECTION_REFUSAL_CODES_V1])),
  }),
  z.strictObject({
    kind: z.literal('broker_unavailable'),
    // Content-free observation only; never grants resource or broker authority.
    reason: z.optional(z.enum([
      'application_unavailable', 'model_unavailable',
      'projection_unavailable', 'response_invalid', 'not_granted', 'incompatible', 'catalog_empty',
    ])),
  }),
  z.strictObject({ kind: z.literal('update_required') }),
  z.strictObject({ kind: z.literal('policy_denied') }),
  TeamCredentialLimitReachedReadinessV1Schema,
]));
export type TeamCredentialResourceReadinessV1 = z.infer<typeof TeamCredentialResourceReadinessV1Schema>;

