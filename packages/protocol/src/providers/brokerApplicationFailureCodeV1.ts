import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';
import { ProviderBrokerAdmissionFailureCodeV1Schema } from './brokerAdmissionFailureCodeV1.js';
import { ProviderErrorCodeV1Schema } from './errors.js';

/** Closed, content-free failures emitted by the authenticated broker application.
 * Public external API classification remains separate from this exact diagnostic. */
export const TeamCredentialBrokerApplicationFailureCodeV1Schema = lazyZodSchema(() => z.union([
  ProviderBrokerAdmissionFailureCodeV1Schema,
  ProviderErrorCodeV1Schema,
  z.enum([
    'source_invalid', 'source_unavailable',
    'request_malformed', 'route_not_allowed',
    'reasoning_effort_not_allowed', 'request_constraint_unsupported',
    'grant_invalid', 'grant_unknown_key', 'grant_bad_signature', 'grant_expired',
    'grant_not_yet_valid', 'grant_binding_mismatch', 'transport_identity_mismatch',
    'request_too_large',
  ]),
]));
export type TeamCredentialBrokerApplicationFailureCodeV1 = z.infer<typeof TeamCredentialBrokerApplicationFailureCodeV1Schema>;
