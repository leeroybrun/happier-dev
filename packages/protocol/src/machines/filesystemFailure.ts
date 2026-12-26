import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';

/** Structured filesystem refusal facts; paths, payloads and credentials stay local. */
export const FilesystemEffectFailureDetailsV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ reason: z.enum(['requester_identity_unavailable', 'admission_not_current', 'admission_unavailable']) }),
  z.strictObject({ reason: z.literal('upload_size_limit'), maxBytes: z.number().check(z.int(), z.positive()) }),
]));
export type FilesystemEffectFailureDetailsV1 = z.infer<typeof FilesystemEffectFailureDetailsV1Schema>;
