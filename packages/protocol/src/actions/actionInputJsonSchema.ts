import * as z from '../zodRuntimePolicy.js';

export type JsonSchemaObject = Readonly<Record<string, unknown>>;

/**
 * The Action catalog exports Zod's canonical JSON Schema projection. Callers
 * receive a stable, typed failure instead of a weakened object-shaped fallback
 * when Zod cannot represent a schema.
 */
export class ActionJsonSchemaProjectionError extends Error {
  readonly code: 'action_schema_unrepresentable' = 'action_schema_unrepresentable';

  constructor(reason: string) {
    super(`Action schema cannot be represented as JSON Schema: ${reason}`);
    this.name = 'ActionJsonSchemaProjectionError';
  }
}

/** The string formats a field declares to say it holds a URL: presented as a URL field, encoded as one. */
export function isUrlJsonSchemaFormat(format: unknown): boolean {
  return format === 'uri' || format === 'url';
}

function isJsonSchemaObject(value: unknown): value is JsonSchemaObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const SCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', 'dependentSchemas', '$defs', 'definitions'] as const;
const SCHEMA_ARRAY_KEYWORDS = ['anyOf', 'oneOf', 'allOf', 'prefixItems'] as const;
const SCHEMA_SINGLE_KEYWORDS = [
  'not', 'if', 'then', 'else', 'items', 'contains', 'additionalItems',
  'additionalProperties', 'unevaluatedProperties', 'unevaluatedItems', 'propertyNames',
] as const;

/** @internal Visit subschemas without interpreting defaults, examples or other literal JSON as schemas. */
export function forEachJsonSchemaChild(node: JsonSchemaObject, visit: (child: unknown) => void): void {
  for (let i = 0; i < SCHEMA_MAP_KEYWORDS.length; i += 1) {
    const children = node[SCHEMA_MAP_KEYWORDS[i]!];
    if (isJsonSchemaObject(children)) {
      for (const key in children) {
        if (Object.prototype.hasOwnProperty.call(children, key)) visit(children[key]);
      }
    }
  }
  for (let i = 0; i < SCHEMA_ARRAY_KEYWORDS.length; i += 1) {
    const children = node[SCHEMA_ARRAY_KEYWORDS[i]!];
    if (Array.isArray(children)) {
      for (let j = 0; j < children.length; j += 1) visit(children[j]);
    }
  }
  for (let i = 0; i < SCHEMA_SINGLE_KEYWORDS.length; i += 1) {
    const keyword = SCHEMA_SINGLE_KEYWORDS[i]!;
    const child = node[keyword];
    if (child === undefined) continue;
    // Draft-07 tuple items are an array of schemas; later drafts use prefixItems.
    if (keyword === 'items' && Array.isArray(child)) {
      for (let j = 0; j < child.length; j += 1) visit(child[j]);
    } else {
      visit(child);
    }
  }
}

/** @internal Whether a schema or any subschema holds a `$ref` pointer. */
export function jsonSchemaContainsReference(node: JsonSchemaObject): boolean {
  if (node.$ref !== undefined) return true;
  for (let i = 0; i < SCHEMA_MAP_KEYWORDS.length; i += 1) {
    const children = node[SCHEMA_MAP_KEYWORDS[i]!];
    if (isJsonSchemaObject(children)) {
      for (const key in children) {
        if (Object.prototype.hasOwnProperty.call(children, key)) {
          const child = children[key];
          if (isJsonSchemaObject(child) && jsonSchemaContainsReference(child)) return true;
        }
      }
    }
  }
  for (let i = 0; i < SCHEMA_ARRAY_KEYWORDS.length; i += 1) {
    const children = node[SCHEMA_ARRAY_KEYWORDS[i]!];
    if (Array.isArray(children)) {
      for (let j = 0; j < children.length; j += 1) {
        const child = children[j];
        if (isJsonSchemaObject(child) && jsonSchemaContainsReference(child)) return true;
      }
    }
  }
  for (let i = 0; i < SCHEMA_SINGLE_KEYWORDS.length; i += 1) {
    const keyword = SCHEMA_SINGLE_KEYWORDS[i]!;
    const child = node[keyword];
    if (child === undefined) continue;
    if (keyword === 'items' && Array.isArray(child)) {
      for (let j = 0; j < child.length; j += 1) {
        const item = child[j];
        if (isJsonSchemaObject(item) && jsonSchemaContainsReference(item)) return true;
      }
    } else if (isJsonSchemaObject(child) && jsonSchemaContainsReference(child)) {
      return true;
    }
  }
  return false;
}

function projectPortableSchemaKeywords(value: unknown): void {
  if (!isJsonSchemaObject(value)) return;
  const node = value as Record<string, unknown>;
  // Native readonly freezes parsed values, not portable inputs. Normalize the
  // finished document so embedded fragments follow the same rule, while the
  // schema-only walker preserves literal data and properties named readOnly.
  delete node.readOnly;
  // Zod emits two Base64 annotations alongside the validation pattern.
  // Keep the pattern in the portable Action contract.
  if (node.format === 'base64' && node.contentEncoding === 'base64' && typeof node.pattern === 'string') {
    delete node.format;
    delete node.contentEncoding;
  }
  if (Array.isArray(node.type)) {
    // Zod 4.6 compacts unions after its override callback. Keep the existing
    // single-type Plugin vocabulary without changing the union's semantics.
    const union = { anyOf: node.type.map(type => ({ type })) };
    delete node.type;
    if (node.anyOf === undefined) node.anyOf = union.anyOf;
    else node.allOf = [...(Array.isArray(node.allOf) ? node.allOf : []), union];
  }
  forEachJsonSchemaChild(node, projectPortableSchemaKeywords);
}

// Zod 4.6 emits these check names as formats as well as their complete pattern
// constraints. They are not JSON Schema formats; keep the patterns portable.
const patternOnlyStringChecks = new Set(['starts_with', 'ends_with', 'includes', 'lowercase', 'uppercase', 'cidrv4', 'cidrv6']);
const projectedJsonSchemaCache = new WeakMap<z.core.$ZodType, Map<string, JsonSchemaObject>>();

function deepFreezeJsonValue<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) deepFreezeJsonValue(value[i]);
    return value;
  }
  const record = value as Record<string, unknown>;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) deepFreezeJsonValue(record[key]);
  }
  return value;
}

/**
 * Uses Zod's canonical JSON Schema projection, shared with public manifest
 * and contribution-schema tooling. Action schemas are parser contracts, so
 * their advertised shape is always the canonical input projection.
 */
export function zodSchemaToJsonSchemaObject(
  schema: z.core.$ZodType,
  options?: Readonly<{ target?: 'draft-2020-12' | 'draft-7'; reused?: 'inline' | 'ref'; unrepresentable?: 'throw' | 'any'; override?: z.core.ToJSONSchemaParams['override'] }>,
): JsonSchemaObject {
  const target = options?.target ?? 'draft-2020-12';
  const reused = options?.reused ?? 'inline';
  const unrepresentable = options?.unrepresentable ?? 'throw';
  const cacheKey = options?.override ? null : `${target}|${reused}|${unrepresentable}`;
  if (cacheKey !== null) {
    const cached = projectedJsonSchemaCache.get(schema)?.get(cacheKey);
    if (cached) return cached;
  }
  try {
    // The top-level projector supplies native processors for genuine Mini/Core
    // children; an instance method only carries its Classic processors.
    const projectedSchema = z.toJSONSchema(schema, {
      io: 'input',
      target,
      reused,
      unrepresentable,
      override: context => {
        options?.override?.(context);
        const { jsonSchema } = context;
        if (typeof jsonSchema.format === 'string' && patternOnlyStringChecks.has(jsonSchema.format)
          && (typeof jsonSchema.pattern === 'string' || jsonSchema.allOf?.some(part => typeof part.pattern === 'string'))) {
          delete jsonSchema.format;
        }
      },
    });
    if (!isJsonSchemaObject(projectedSchema)) {
      throw new ActionJsonSchemaProjectionError('Zod produced a non-object JSON Schema');
    }

    projectPortableSchemaKeywords(projectedSchema);

    // Zod decorates the root with non-enumerable Standard Schema methods. They
    // are useful on Zod values but are not JSON and cross realm boundaries
    // (notably voice-tool catalogs) as function-bearing metadata. Keep the
    // portable JSON Schema fields after the projection override.
    const result = Object.fromEntries(Object.entries(projectedSchema));
    if (cacheKey !== null) {
      deepFreezeJsonValue(result);
      let byOptions = projectedJsonSchemaCache.get(schema);
      if (!byOptions) {
        byOptions = new Map();
        projectedJsonSchemaCache.set(schema, byOptions);
      }
      byOptions.set(cacheKey, result);
    }
    return result;
  } catch (error) {
    if (error instanceof ActionJsonSchemaProjectionError) throw error;
    const reason = error instanceof Error ? error.message : 'Zod projection failed';
    throw new ActionJsonSchemaProjectionError(reason);
  }
}
