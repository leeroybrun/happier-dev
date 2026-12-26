import { z } from '../../zodRuntimePolicy.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { ProviderAgentTargetKeySchema, ProviderModelIdSchema } from '../../providers/ids.js';
import { TeamCredentialRouteV1Schema, SessionTeamCredentialNativeDeliveryV1Schema } from './deliveryV1.js';

/** Least-privilege selection; source and administration authority stay private. */
export const TeamCredentialProviderModelSelectionV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('team_credential_provider_model'),
  resourceId: z.string().check(z.minLength(1), z.maxLength(256)),
  teamId: z.string().check(z.minLength(1)),
  expectedResourceRevision: z.number().check(z.int(), z.nonnegative()),
  agentTargetKey: ProviderAgentTargetKeySchema,
  modelId: ProviderModelIdSchema,
  deliveryMode: TeamCredentialRouteV1Schema,
  nativeDelivery: z.optional(SessionTeamCredentialNativeDeliveryV1Schema),
}).check(z.superRefine((selection, context) => {
  if (selection.nativeDelivery && selection.deliveryMode !== 'vendor-native') {
    context.addIssue({ code: 'custom', path: ['nativeDelivery'], message: 'Native references require native delivery' });
  }
})));

export type TeamCredentialProviderModelSelectionV1 = z.infer<typeof TeamCredentialProviderModelSelectionV1Schema>;
