import { AgentExecutionTargetV1Schema } from '../../agents/executionTargetV1.js';
import { ConnectedServiceBindingsV2Schema } from '../../connect/connectedServiceBindings.js';
import { ProviderConnectionIdSchema } from '../../providers/ids.js';
import { deriveRunStartChoicesReceiptKeyV1 } from '../../crypto/keyDerivation.js';
import { decryptSecretStringV1, encryptSecretStringV1 } from '../../crypto/settingsSecretStringsV1.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { RunStartEnvironmentSelectorV1Schema } from '../../workflows/workflowRunSignInsV1.js';
import { z } from '../../zodRuntimePolicy.js';

const choiceSchema = lazyZodSchema(() => z.strictObject({
  selector: RunStartEnvironmentSelectorV1Schema,
  sources: z.record(z.string(), z.nullable(z.string())),
}));

export type RunStartChoiceV1 = z.infer<typeof choiceSchema>;
const reviewChoiceSchema = lazyZodSchema(() => z.strictObject({
  reviewId: z.string().check(z.minLength(1)),
  agentTargets: z.array(AgentExecutionTargetV1Schema),
  connectedServices: z.array(ConnectedServiceBindingsV2Schema),
  providerConnectionIds: z.array(ProviderConnectionIdSchema),
  roleIds: z.array(z.string()),
}));
const choicesSchema = lazyZodSchema(() => z.array(z.union([choiceSchema, reviewChoiceSchema])));
type ReceiptChoice = z.infer<typeof choicesSchema>[number];
type ReceiptScope = Parameters<typeof deriveRunStartChoicesReceiptKeyV1>[1];

export function sealRunStartChoicesReceiptV1(
  contentRoot: Uint8Array,
  scope: ReceiptScope,
  choices: readonly ReceiptChoice[],
  randomBytes: (length: number) => Uint8Array,
): string {
  const key = deriveRunStartChoicesReceiptKeyV1(contentRoot, scope);
  try {
    return encryptSecretStringV1(JSON.stringify(choices), key, randomBytes).c;
  } finally {
    key.fill(0);
  }
}

export function openRunStartChoicesReceiptV1(
  contentRoot: Uint8Array,
  scope: ReceiptScope,
  receipt: string,
): ReceiptChoice[] | null {
  const key = deriveRunStartChoicesReceiptKeyV1(contentRoot, scope);
  try {
    const opened = decryptSecretStringV1({ t: 'enc-v1', c: receipt }, key);
    return opened === null ? null : choicesSchema.safeParse(JSON.parse(opened)).data ?? null;
  } catch {
    return null;
  } finally {
    key.fill(0);
  }
}
