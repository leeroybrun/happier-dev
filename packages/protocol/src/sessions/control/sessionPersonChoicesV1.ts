import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';
import { SessionApprovalProfilePolicyV1Schema } from '../../actions/approvalProfileActionRowV1.js';
import { AGENT_PERMISSION_INTENTS_V1 } from '../../runtime/permissionIntentV1.js';
import { RequesterActionChoicesV1Schema } from '../creation/sessionRequesterBootstrapV1.js';

/**
 * A person's own App or terminal tells their running Session on somebody else's computer, which can't read
 * their record or Settings, the permission mode, Off and Ask choices, and selected Approval Profile they have saved.
 */
export const SessionPersonChoicesV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  sessionId: z.string().check(z.minLength(1)),
  permissionMode: z.optional(z.strictObject({
    mode: z.enum(AGENT_PERMISSION_INTENTS_V1),
    updatedAt: z.number().check(z.int(), z.nonnegative()),
  })),
  actionChoices: z.optional(RequesterActionChoicesV1Schema),
  approvalProfile: z.optional(z.nullable(SessionApprovalProfilePolicyV1Schema)),
}));
export type SessionPersonChoicesV1 = z.infer<typeof SessionPersonChoicesV1Schema>;
