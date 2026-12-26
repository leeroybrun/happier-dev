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
const choicesSchema = lazyZodSchema(() => z.array(choiceSchema));
type ReceiptScope = Parameters<typeof deriveRunStartChoicesReceiptKeyV1>[1];

export function sealRunStartChoicesReceiptV1(
  contentRoot: Uint8Array,
  scope: ReceiptScope,
  choices: readonly RunStartChoiceV1[],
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
): RunStartChoiceV1[] | null {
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
