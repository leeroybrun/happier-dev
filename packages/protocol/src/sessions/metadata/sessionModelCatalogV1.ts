import { isRecord } from '../../inputs/inputRecords.js';
import { createStoredReadSchema } from '../../json/storedReadSchema.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { AgentModelOptionOverrideRuleSchema, AgentModelSearchRankSchema } from '../../models/descriptor.js';
import { SessionActiveModelSelectionSchema } from '../../providers/selection/activeSelectionSchema.js';
import { NonBlankOpaqueIdentifierSchema } from '../../strings/opaqueIdentifier.js';
import { z } from '../../zodRuntimePolicy.js';
import { readSessionModelsMetadata } from './sessionControlMetadataAliases.js';

export const BoundedIdentifierSchema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1), z.maxLength(256)));
export const TimestampSchema = lazyZodSchema(() => z.number().check(z.int(), z.nonnegative(), z.maximum(Number.MAX_SAFE_INTEGER)));

export const SessionOwnerScalarValueV1Schema = lazyZodSchema(() => z.union([
  z.string().check(z.maxLength(20_000)),
  z.number(),
  z.boolean(),
  z.null(),
]));

export const SessionOwnerCatalogIdentifierV1Schema = lazyZodSchema(() => NonBlankOpaqueIdentifierSchema.check(z.maxLength(256)));
const SessionOwnerCatalogNameV1Schema = lazyZodSchema(() => NonBlankOpaqueIdentifierSchema.check(z.maxLength(2_000)));
const SessionOwnerCatalogValueOptionV1Schema = lazyZodSchema(() => z.strictObject({
  value: SessionOwnerScalarValueV1Schema,
  name: SessionOwnerCatalogNameV1Schema,
  description: z.optional(z.string().check(z.maxLength(20_000))),
}));
const SessionOwnerConfigOptionGroupV1Schema = lazyZodSchema(() => z.strictObject({
  id: SessionOwnerCatalogIdentifierV1Schema,
  name: SessionOwnerCatalogNameV1Schema,
  options: z.array(SessionOwnerCatalogValueOptionV1Schema).check(z.maxLength(2_048)),
}));
export const SessionOwnerModelOptionV1Schema = lazyZodSchema(() => z.strictObject({
  id: SessionOwnerCatalogIdentifierV1Schema,
  name: SessionOwnerCatalogNameV1Schema,
  description: z.optional(z.string().check(z.maxLength(20_000))),
  category: z.optional(z.string().check(z.maxLength(2_000))),
  type: BoundedIdentifierSchema,
  currentValue: SessionOwnerScalarValueV1Schema,
  options: z.optional(z.array(SessionOwnerCatalogValueOptionV1Schema).check(z.maxLength(2_048))),
  groups: z.optional(z.array(SessionOwnerConfigOptionGroupV1Schema).check(z.maxLength(2_048))),
  // Producer-declared; see AgentModelOptionOverrideRule. These envelopes are strict, so an
  // undeclared field would reject the WHOLE owner metadata rather than drop the rule.
  overridesWhenOn: z.optional(AgentModelOptionOverrideRuleSchema),
}));
// Older Homes retain the model fields they can read before storing this presentation row.
const SessionOwnerModelCatalogItemV1Schema = lazyZodSchema(() => z.object({
  id: SessionOwnerCatalogIdentifierV1Schema,
  name: SessionOwnerCatalogNameV1Schema,
  description: z.optional(z.string().check(z.maxLength(20_000))),
  contextWindowTokens: z.optional(z.number().check(z.int(), z.positive())),
  searchRank: AgentModelSearchRankSchema,
  extendedContextModelId: z.optional(SessionOwnerCatalogIdentifierV1Schema),
  modelOptions: z.optional(z.array(SessionOwnerModelOptionV1Schema).check(z.maxLength(2_048))),
}));
export const SessionOwnerModelCatalogV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  agentId: BoundedIdentifierSchema,
  updatedAt: TimestampSchema,
  currentModelId: SessionOwnerCatalogIdentifierV1Schema,
  availableModels: z.array(SessionOwnerModelCatalogItemV1Schema).check(z.maxLength(2_048)),
  currentModel: z.optional(SessionOwnerModelCatalogItemV1Schema),
  // Optional for mixed-version producer compatibility. Absence is valid and
  // does not authorize owner-migration or backfill.
  activeSelectionV1: z.optional(SessionActiveModelSelectionSchema),
}));
export type SessionOwnerModelCatalogV1 = z.infer<typeof SessionOwnerModelCatalogV1Schema>;

/** Read persisted models from the writer's schema, retaining valid sibling rows on old malformed catalogs. */
export function parseSessionModelCatalogV1(value: unknown): SessionOwnerModelCatalogV1 | null {
  if (!isRecord(value)) return null;
  const { provider, ...fields } = value;
  const input: Record<string, unknown> = { ...fields, agentId: fields.agentId ?? provider, availableModels: fields.availableModels ?? [] };
  const schema = createStoredReadSchema(SessionOwnerModelCatalogV1Schema);
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  if (!Array.isArray(input.availableModels)) return null;

  // Damaged runner observations do not invalidate the retained catalog.
  const { activeSelectionV1: rawSelection, currentModel: rawCurrentModel, ...catalogFields } = input;
  const activeSelectionV1 = createStoredReadSchema(SessionActiveModelSelectionSchema).safeParse(rawSelection).data;
  const rowSchema = createStoredReadSchema(SessionOwnerModelCatalogItemV1Schema);
  const currentModel = rowSchema.safeParse(rawCurrentModel).data;
  const optionSchema = createStoredReadSchema(SessionOwnerModelOptionV1Schema);
  const availableModels = input.availableModels.flatMap((candidate: unknown) => {
    if (!isRecord(candidate)) return [];
    const model = candidate;
    const row = rowSchema.safeParse(model);
    if (row.success) return [row.data];
    if (!Array.isArray(model.modelOptions)) return [];
    const modelOptions = model.modelOptions.flatMap((option: unknown) => {
      const read = optionSchema.safeParse(option);
      return read.success ? [read.data] : [];
    });
    const repaired = rowSchema.safeParse({ ...model, modelOptions: modelOptions.length ? modelOptions : undefined });
    return repaired.success ? [repaired.data] : [];
  });
  return schema.safeParse({ ...catalogFields, availableModels,
    ...(currentModel === undefined ? {} : { currentModel }),
    ...(activeSelectionV1 === undefined ? {} : { activeSelectionV1 }),
  }).data ?? null;
}

export function readSessionModelCatalogV1(metadata: Readonly<Record<string, unknown>> | null | undefined): SessionOwnerModelCatalogV1 | null {
  return parseSessionModelCatalogV1(readSessionModelsMetadata(metadata));
}
