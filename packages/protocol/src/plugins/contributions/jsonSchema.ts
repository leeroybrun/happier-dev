import { lazyZodSchema } from '../../lazyZodSchema.js';
/**
 * The JSON value and JSON Schema dialect are deliberately independent from
 * plugin identity and contribution declarations. Keeping this owner neutral
 * lets protocol roots use the canonical schema constructors without a module
 * initialization cycle through contribution identity.
 */
import { z } from '../../zodRuntimePolicy.js';
import { isDecodedJsonValidationParseContext } from '../../json/strictJsonValue.js';
import { defineStoredReadProjection } from '../../json/storedReadSchema.js';
import { ProtocolValueConstraintsSchema, type ProtocolValueConstraint } from '../actions/protocolValueConstraints.js';

function allRecordSchemasClosed(record: Record<string, PluginJsonSchemaV2> | undefined): boolean {
  if (!record) return true;
  for (const key in record) {
    if (Object.hasOwn(record, key) && !isRecursivelyClosedPluginJsonSchemaV2(record[key]!)) return false;
  }
  return true;
}

function allListSchemasClosed(list: readonly PluginJsonSchemaV2[] | undefined): boolean {
  if (!list) return true;
  for (let i = 0; i < list.length; i += 1) {
    if (!isRecursivelyClosedPluginJsonSchemaV2(list[i]!)) return false;
  }
  return true;
}

/** Shared portable declaration rule: every object remains closed, including union arms. */
export function isRecursivelyClosedPluginJsonSchemaV2(schema: PluginJsonSchemaV2): boolean {
  if ((schema.type === 'object' || schema.properties) && schema.additionalProperties !== false) return false;
  if (!allRecordSchemasClosed(schema.properties)) return false;
  if (!allRecordSchemasClosed(schema.definitions)) return false;
  if (!allRecordSchemasClosed(schema.$defs)) return false;
  const items = schema.items;
  if (items !== undefined) {
    if (Array.isArray(items)) {
      if (!allListSchemasClosed(items)) return false;
    } else if (!isRecursivelyClosedPluginJsonSchemaV2(items)) {
      return false;
    }
  }
  if (typeof schema.additionalItems === 'object' && schema.additionalItems !== null
    && !isRecursivelyClosedPluginJsonSchemaV2(schema.additionalItems)) {
    return false;
  }
  if (schema.not && !isRecursivelyClosedPluginJsonSchemaV2(schema.not)) return false;
  if (!allListSchemasClosed(schema.anyOf)) return false;
  if (!allListSchemasClosed(schema.oneOf)) return false;
  if (!allListSchemasClosed(schema.allOf)) return false;
  return true;
}

/**
 * Mutable structural JSON authored into declarations and carried on wire
 * payloads, admitted by `PluginJsonValueV2Schema`. It is deliberately distinct
 * from the strict runtime value in `json/strictJsonValue.ts`: this spelling
 * describes data before strict normalization, so it stays mutable and carries
 * none of the prototype, accessor, dense-array, well-formed-Unicode, or
 * aggregate-byte guarantees that the strict normalizer enforces. Values of
 * this type may be passed where a strict runtime value is expected; a strict
 * runtime value may not be passed back the other way.
 */
export type PluginJsonValueV2 =
  | null
  | boolean
  | number
  | string
  | PluginJsonValueV2[]
  | { [key: string]: PluginJsonValueV2 };

const PluginJsonValueShallowSchema = lazyZodSchema(() => z.union([
  z.null(), z.boolean(), z.number(), z.string(),
  z.array(z.unknown()), z.record(z.string(), z.unknown()),
]));

type PluginJsonPathNode = Readonly<{
  parent: PluginJsonPathNode | undefined;
  segment: string | number;
}>;

function materializePluginJsonPath(node: PluginJsonPathNode | undefined): (string | number)[] {
  if (!node) return [];
  const reversed: (string | number)[] = [];
  let cursor: PluginJsonPathNode | undefined = node;
  while (cursor) {
    reversed.push(cursor.segment);
    cursor = cursor.parent;
  }
  reversed.reverse();
  return reversed;
}

function setPlainObjectMember(target: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = value;
  }
}

// Stored Workflow envelopes reach this structural JSON owner before their
// purpose-specific schema. Parse its existing dialect without recursive calls;
// strict normalization and transport byte limits remain separate owners.
function parsePluginJsonValue(value: unknown, context: z.core.ParsePayload): PluginJsonValueV2 {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  let output: unknown;
  let failed = false;
  const ancestors = new WeakSet<object>();
  type Task =
    | { kind: 'visit'; value: unknown; pathNode: PluginJsonPathNode | undefined; target: Record<string, unknown> | unknown[] | undefined; key: string | number }
    | { kind: 'finish'; source: object };
  const pending: Task[] = [{ kind: 'visit', value, pathNode: undefined, target: undefined, key: '' }];

  const publish = (target: Record<string, unknown> | unknown[] | undefined, key: string | number, resolved: unknown): void => {
    if (target === undefined) output = resolved;
    else if (Array.isArray(target)) target[key as number] = resolved;
    else setPlainObjectMember(target, key as string, resolved);
  };

  const pushInvalid = (invalidValue: unknown, pathNode: PluginJsonPathNode | undefined): void => {
    failed = true;
    const parsed = PluginJsonValueShallowSchema.safeParse(invalidValue);
    const basePath = materializePluginJsonPath(pathNode);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        context.issues.push({
          ...issue,
          path: [...basePath, ...issue.path],
          input: ('input' in issue ? issue.input ?? context.value : context.value),
        } as z.core.$ZodRawIssue);
      }
    }
  };

  while (pending.length > 0) {
    const task = pending.pop()!;
    if (task.kind === 'finish') {
      ancestors.delete(task.source);
      continue;
    }
    const current = task.value;
    if (current === null || typeof current === 'boolean' || typeof current === 'string') {
      publish(task.target, task.key, current);
      continue;
    }
    if (typeof current === 'number') {
      if (Number.isFinite(current)) {
        publish(task.target, task.key, current);
      } else {
        pushInvalid(current, task.pathNode);
      }
      continue;
    }
    if (typeof current !== 'object') {
      pushInvalid(current, task.pathNode);
      continue;
    }
    if (ancestors.has(current)) {
      context.issues.push({
        code: 'custom',
        path: materializePluginJsonPath(task.pathNode),
        message: 'JSON values cannot contain cycles',
        input: context.value,
      });
      failed = true;
      continue;
    }
    if (Array.isArray(current)) {
      const len = current.length;
      const copy = new Array<unknown>(len);
      publish(task.target, task.key, copy);
      ancestors.add(current);
      pending.push({ kind: 'finish', source: current });
      for (let index = len - 1; index >= 0; index -= 1) {
        const child = current[index];
        if (child === null || typeof child === 'boolean' || typeof child === 'string'
          || (typeof child === 'number' && Number.isFinite(child))) {
          copy[index] = child;
        } else {
          pending.push({
            kind: 'visit',
            value: child,
            pathNode: { parent: task.pathNode, segment: index },
            target: copy,
            key: index,
          });
        }
      }
      continue;
    }
    const proto = Object.getPrototypeOf(current);
    if (proto !== Object.prototype && proto !== null) {
      // Delegate non-plain objects (Date, Map, class instances, etc.) to the
      // canonical Zod union so exact acceptance/issue semantics stay unchanged.
      const parsed = PluginJsonValueShallowSchema.safeParse(current);
      if (!parsed.success) {
        failed = true;
        const basePath = materializePluginJsonPath(task.pathNode);
        for (const issue of parsed.error.issues) {
          context.issues.push({
            ...issue,
            path: [...basePath, ...issue.path],
            input: ('input' in issue ? issue.input ?? context.value : context.value),
          } as z.core.$ZodRawIssue);
        }
        continue;
      }
      const result = parsed.data as Record<string, unknown>;
      publish(task.target, task.key, result);
      ancestors.add(current);
      pending.push({ kind: 'finish', source: current });
      const keys = Object.keys(result);
      for (let index = keys.length - 1; index >= 0; index -= 1) {
        const key = keys[index]!;
        pending.push({
          kind: 'visit',
          value: result[key],
          pathNode: { parent: task.pathNode, segment: key },
          target: result,
          key,
        });
      }
      continue;
    }
    const record = current as Record<string, unknown>;
    const keys = Object.keys(record);
    const copy: Record<string, unknown> = {};
    publish(task.target, task.key, copy);
    ancestors.add(current);
    pending.push({ kind: 'finish', source: current });
    const firstChildTaskIndex = pending.length;
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index]!;
      const child = record[key];
      if (child === null || typeof child === 'boolean' || typeof child === 'string'
        || (typeof child === 'number' && Number.isFinite(child))) {
        setPlainObjectMember(copy, key, child);
      } else {
        setPlainObjectMember(copy, key, undefined);
        pending.push({
          kind: 'visit',
          value: child,
          pathNode: { parent: task.pathNode, segment: key },
          target: copy,
          key,
        });
      }
    }
    for (let lo = firstChildTaskIndex, hi = pending.length - 1; lo < hi; lo += 1, hi -= 1) {
      const swap = pending[lo]!;
      pending[lo] = pending[hi]!;
      pending[hi] = swap;
    }
  }
  return failed ? z.NEVER : output as PluginJsonValueV2;
}

export const PluginJsonValueV2Schema: z.ZodMiniType<PluginJsonValueV2> = z.codec(
  z.unknown(), z.custom<PluginJsonValueV2>(),
  { decode: parsePluginJsonValue, encode: parsePluginJsonValue },
);
const pluginJsonValueV2Run = PluginJsonValueV2Schema._zod.run;
PluginJsonValueV2Schema._zod.run = (payload, context) => {
  if (isDecodedJsonValidationParseContext(context) && context.direction !== 'backward') {
    return payload;
  }
  return pluginJsonValueV2Run(payload, context);
};
defineStoredReadProjection(PluginJsonValueV2Schema, () => PluginJsonValueV2Schema);

const PluginJsonValueProjectionSchema = z.lazy(() => z.union([
  z.null(), z.boolean(), z.number(), z.string(),
  z.array(PluginJsonValueV2Schema),
  z.record(z.string(), PluginJsonValueV2Schema),
]));
PluginJsonValueV2Schema._zod.processJSONSchema = (context, _json, params) => {
  z.core.process(PluginJsonValueProjectionSchema, context, params);
  context.seen.get(PluginJsonValueV2Schema)!.ref = PluginJsonValueProjectionSchema;
};

export type PluginJsonSchemaV2 = {
  $schema?: 'http://json-schema.org/draft-07/schema#';
  /** Self-contained root/JSON Pointer references only; no external schema loading. */
  $ref?: string;
  definitions?: Record<string, PluginJsonSchemaV2>;
  $defs?: Record<string, PluginJsonSchemaV2>;
  type?: 'null' | 'boolean' | 'number' | 'integer' | 'string' | 'array' | 'object';
  format?: 'date-time' | 'time' | 'date' | 'duration' | 'uri' | 'uri-reference' | 'uri-template' | 'url' | 'email' | 'hostname' | 'ipv4' | 'ipv6' | 'regex' | 'uuid' | 'json-pointer' | 'relative-json-pointer' | 'byte';
  title?: string;
  description?: string;
  default?: PluginJsonValueV2;
  enum?: PluginJsonValueV2[];
  const?: PluginJsonValueV2;
  properties?: Record<string, PluginJsonSchemaV2>;
  propertyNames?: PluginJsonSchemaV2;
  required?: string[];
  additionalProperties?: boolean | PluginJsonSchemaV2;
  items?: PluginJsonSchemaV2 | PluginJsonSchemaV2[];
  additionalItems?: boolean | PluginJsonSchemaV2;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  'x-happier-max-utf8-bytes'?: number;
  'x-happier-max-serialized-utf8-bytes'?: number;
  'x-happier-length-multiple-of'?: number;
  'x-happier-value-constraints'?: readonly ProtocolValueConstraint[];
  pattern?: string;
  anyOf?: PluginJsonSchemaV2[];
  oneOf?: PluginJsonSchemaV2[];
  allOf?: PluginJsonSchemaV2[];
  not?: PluginJsonSchemaV2;
};

// Keep the normalizer's existing lifetime proof at this leaf: admission must
// not import the composable-schema owner back through a module cycle.
/** @internal Mutable inputs map to snapshots; only a self-entry proves admission. */
export const normalizedPluginJsonSchemas = new WeakMap<object, PluginJsonSchemaV2>();

/** @internal Only the normalizer's immutable documents may bypass structural copying. */
export function isNormalizedPluginJsonSchema(schema: unknown): schema is PluginJsonSchemaV2 {
  return schema !== null && typeof schema === 'object'
    && normalizedPluginJsonSchemas.get(schema) === schema;
}

const PluginJsonSchemaV2Definition: z.ZodMiniType<PluginJsonSchemaV2> = lazyZodSchema(() => z.strictObject({
  $schema: z.optional(z.literal('http://json-schema.org/draft-07/schema#')),
  $ref: z.optional(z.string().check(z.regex(/^#(?:\/.*)?$/u, 'Schema references must be document-local JSON Pointers'))),
  definitions: z.optional(z.record(z.string(), PluginJsonSchemaV2Schema)),
  $defs: z.optional(z.record(z.string(), PluginJsonSchemaV2Schema)),
  type: z.optional(z.enum(['null', 'boolean', 'number', 'integer', 'string', 'array', 'object'])),
  format: z.optional(z.enum(['date-time', 'time', 'date', 'duration', 'uri', 'uri-reference', 'uri-template', 'url', 'email', 'hostname', 'ipv4', 'ipv6', 'regex', 'uuid', 'json-pointer', 'relative-json-pointer', 'byte'])),
  title: z.optional(z.string()), description: z.optional(z.string()),
  default: z.optional(PluginJsonValueV2Schema), enum: z.optional(z.array(PluginJsonValueV2Schema)), const: z.optional(PluginJsonValueV2Schema),
  properties: z.optional(z.record(z.string(), PluginJsonSchemaV2Schema)), required: z.optional(z.array(z.string())),
  propertyNames: z.optional(PluginJsonSchemaV2Schema),
  additionalProperties: z.optional(z.union([z.boolean(), PluginJsonSchemaV2Schema])),
  items: z.optional(z.union([PluginJsonSchemaV2Schema, z.array(PluginJsonSchemaV2Schema)])),
  additionalItems: z.optional(z.union([z.boolean(), PluginJsonSchemaV2Schema])),
  minItems: z.optional(z.number().check(z.int(), z.nonnegative())), maxItems: z.optional(z.number().check(z.int(), z.nonnegative())),
  uniqueItems: z.optional(z.boolean()),
  minimum: z.optional(z.number()), maximum: z.optional(z.number()),
  multipleOf: z.optional(z.number().check(z.positive())),
  exclusiveMinimum: z.optional(z.number()), exclusiveMaximum: z.optional(z.number()),
  minLength: z.optional(z.number().check(z.int(), z.nonnegative())), maxLength: z.optional(z.number().check(z.int(), z.nonnegative())), pattern: z.optional(z.string()),
  'x-happier-max-utf8-bytes': z.optional(z.number().check(z.int(), z.positive(), z.maximum(Number.MAX_SAFE_INTEGER))),
  'x-happier-max-serialized-utf8-bytes': z.optional(z.number().check(z.int(), z.positive(), z.maximum(Number.MAX_SAFE_INTEGER))),
  'x-happier-length-multiple-of': z.optional(z.number().check(z.int(), z.positive(), z.maximum(Number.MAX_SAFE_INTEGER))),
  'x-happier-value-constraints': z.optional(ProtocolValueConstraintsSchema),
  anyOf: z.optional(z.array(PluginJsonSchemaV2Schema)), oneOf: z.optional(z.array(PluginJsonSchemaV2Schema)), allOf: z.optional(z.array(PluginJsonSchemaV2Schema)),
  not: z.optional(PluginJsonSchemaV2Schema),
}));

const decodedSchemaAdmission = Symbol('decoded-schema-admission');
type DecodedSchemaAdmissionContext = z.core.ParseContext<z.core.$ZodIssue> & {
  [decodedSchemaAdmission]?: {
    documents: Map<string, PluginJsonSchemaV2>;
    yieldToHost: () => Promise<void>;
    enqueue: <T>(admit: () => T | Promise<T>) => Promise<T>;
  };
};

/** @internal Reuse exact structural admission within one JSON-decoded transport batch. */
export function createDecodedPluginJsonSchemaAdmissionContext(
  yieldToHost: () => Promise<void>,
): DecodedSchemaAdmissionContext {
  let pending: Promise<unknown> = Promise.resolve();
  return {
    [decodedSchemaAdmission]: {
      documents: new Map(),
      yieldToHost,
      enqueue(admit) {
        // Zod starts sibling parses eagerly. Start the next document only after
        // the previous one settles so each has its own host event-loop turn.
        const next = pending.then(async () => {
          await yieldToHost();
          return admit();
        });
        pending = next;
        return next;
      },
    },
  };
}

/** @internal The scheduler belongs to the decoded claim that admitted these documents. */
export function readDecodedPluginSchemaAdmissionYield(
  context: Pick<z.core.ParseContextInternal<never>, 'async' | 'skipChecks' | 'direction'>
    & Pick<DecodedSchemaAdmissionContext, typeof decodedSchemaAdmission>,
) {
  return context.async && !context.skipChecks && context.direction !== 'backward'
    ? context[decodedSchemaAdmission]?.yieldToHost : undefined;
}

function decodedSchemaText(value: unknown): string | undefined {
  // Only JSON-decoded data reaches this path, so there are no getters, holes,
  // aliases or toJSON functions. JSON.parse can still produce these numbers,
  // which JSON.stringify would conflate with different input values.
  let exact = true;
  try {
    const text = JSON.stringify(value, (_key, member: unknown) => {
      if (typeof member === 'number' && (!Number.isFinite(member) || Object.is(member, -0))) exact = false;
      return member;
    });
    return exact ? text : undefined;
  } catch {
    return undefined;
  }
}

const PLUGIN_JSON_SCHEMA_REF_REGEX = /^#(?:\/.*)?$/u;
const PLUGIN_JSON_SCHEMA_TYPES = new Set(['null', 'boolean', 'number', 'integer', 'string', 'array', 'object']);
const PLUGIN_JSON_SCHEMA_FORMATS = new Set([
  'date-time', 'time', 'date', 'duration', 'uri', 'uri-reference', 'uri-template',
  'url', 'email', 'hostname', 'ipv4', 'ipv6', 'regex', 'uuid', 'json-pointer',
  'relative-json-pointer', 'byte',
]);
const SCHEMA_FAST_INVALID = Symbol('schema-fast-invalid');

function tryCloneValidPluginJsonValueFast(root: unknown): unknown {
  if (root === null || typeof root === 'boolean' || typeof root === 'string') return root;
  if (typeof root === 'number') return Number.isFinite(root) ? root : SCHEMA_FAST_INVALID;
  if (typeof root !== 'object') return SCHEMA_FAST_INVALID;

  let output: unknown;
  const ancestors = new WeakSet<object>();
  type ValTask =
    | { kind: 'visit'; value: unknown; target: Record<string, unknown> | unknown[] | undefined; key: string | number }
    | { kind: 'finish'; source: object };
  const pending: ValTask[] = [{ kind: 'visit', value: root, target: undefined, key: '' }];

  while (pending.length > 0) {
    const task = pending.pop()!;
    if (task.kind === 'finish') {
      ancestors.delete(task.source);
      continue;
    }
    const current = task.value;
    if (current === null || typeof current === 'boolean' || typeof current === 'string') {
      if (task.target === undefined) output = current;
      else if (Array.isArray(task.target)) task.target[task.key as number] = current;
      else setPlainObjectMember(task.target, task.key as string, current);
      continue;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) return SCHEMA_FAST_INVALID;
      if (task.target === undefined) output = current;
      else if (Array.isArray(task.target)) task.target[task.key as number] = current;
      else setPlainObjectMember(task.target, task.key as string, current);
      continue;
    }
    if (typeof current !== 'object' || ancestors.has(current)) return SCHEMA_FAST_INVALID;
    if (Array.isArray(current)) {
      const len = current.length;
      const copy = new Array<unknown>(len);
      if (task.target === undefined) output = copy;
      else if (Array.isArray(task.target)) task.target[task.key as number] = copy;
      else setPlainObjectMember(task.target, task.key as string, copy);
      ancestors.add(current);
      pending.push({ kind: 'finish', source: current });
      for (let i = len - 1; i >= 0; i -= 1) {
        const el = current[i];
        if (el === null || typeof el === 'boolean' || typeof el === 'string'
          || (typeof el === 'number' && Number.isFinite(el))) {
          copy[i] = el;
        } else {
          pending.push({ kind: 'visit', value: el, target: copy, key: i });
        }
      }
      continue;
    }
    const proto = Object.getPrototypeOf(current);
    if (proto !== Object.prototype && proto !== null) return SCHEMA_FAST_INVALID;
    const record = current as Record<string, unknown>;
    const keys = Object.keys(record);
    const copy: Record<string, unknown> = {};
    if (task.target === undefined) output = copy;
    else if (Array.isArray(task.target)) task.target[task.key as number] = copy;
    else setPlainObjectMember(task.target, task.key as string, copy);
    ancestors.add(current);
    pending.push({ kind: 'finish', source: current });
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i]!;
      const el = record[key];
      if (el === null || typeof el === 'boolean' || typeof el === 'string'
        || (typeof el === 'number' && Number.isFinite(el))) {
        setPlainObjectMember(copy, key, el);
      } else {
        setPlainObjectMember(copy, key, undefined);
        pending.push({ kind: 'visit', value: el, target: copy, key });
      }
    }
  }
  return output;
}

/**
 * Direct iterative parser for valid PluginJsonSchemaV2 documents.
 * Inspects only the keys actually present on each schema node instead of
 * executing all 35 Zod optional field parsers per node. Any invalid field,
 * unknown key, cycle, or non-plain object returns SCHEMA_FAST_INVALID so the
 * caller delegates to PluginJsonSchemaV2Definition for identical Zod issues.
 */
function tryParseValidPluginJsonSchemaV2(root: unknown): PluginJsonSchemaV2 | typeof SCHEMA_FAST_INVALID {
  if (root === null || typeof root !== 'object' || Array.isArray(root)) return SCHEMA_FAST_INVALID;
  let output: PluginJsonSchemaV2 | undefined;
  const ancestors = new WeakSet<object>();
  type SchemaTask =
    | { kind: 'visit'; value: unknown; target: Record<string, unknown> | unknown[] | undefined; key: string | number }
    | { kind: 'finish'; source: object };
  const pending: SchemaTask[] = [{ kind: 'visit', value: root, target: undefined, key: '' }];

  const publish = (target: Record<string, unknown> | unknown[] | undefined, key: string | number, val: unknown): void => {
    if (target === undefined) output = val as PluginJsonSchemaV2;
    else if (Array.isArray(target)) target[key as number] = val;
    else setPlainObjectMember(target, key as string, val);
  };

  while (pending.length > 0) {
    const task = pending.pop()!;
    if (task.kind === 'finish') {
      ancestors.delete(task.source);
      continue;
    }
    const current = task.value;
    if (isNormalizedPluginJsonSchema(current)) {
      publish(task.target, task.key, current);
      continue;
    }
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return SCHEMA_FAST_INVALID;
    const proto = Object.getPrototypeOf(current);
    if (proto !== Object.prototype && proto !== null) return SCHEMA_FAST_INVALID;
    if (ancestors.has(current)) return SCHEMA_FAST_INVALID;

    const record = current as Record<string, unknown>;
    const keys = Object.keys(record);
    const out: Record<string, unknown> = {};
    publish(task.target, task.key, out);
    ancestors.add(current);
    pending.push({ kind: 'finish', source: current });

    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i]!;
      const val = record[key];
      // The full grammar decides: it keeps known optional members and refuses unknown keys.
      if (val === undefined) return SCHEMA_FAST_INVALID;
      switch (key) {
        case '$schema':
          if (val !== 'http://json-schema.org/draft-07/schema#') return SCHEMA_FAST_INVALID;
          out.$schema = val;
          break;
        case '$ref':
          if (typeof val !== 'string' || !PLUGIN_JSON_SCHEMA_REF_REGEX.test(val)) return SCHEMA_FAST_INVALID;
          out.$ref = val;
          break;
        case 'type':
          if (typeof val !== 'string' || !PLUGIN_JSON_SCHEMA_TYPES.has(val)) return SCHEMA_FAST_INVALID;
          out.type = val;
          break;
        case 'format':
          if (typeof val !== 'string' || !PLUGIN_JSON_SCHEMA_FORMATS.has(val)) return SCHEMA_FAST_INVALID;
          out.format = val;
          break;
        case 'title':
        case 'description':
        case 'pattern':
          if (typeof val !== 'string') return SCHEMA_FAST_INVALID;
          out[key] = val;
          break;
        case 'uniqueItems':
          if (typeof val !== 'boolean') return SCHEMA_FAST_INVALID;
          out.uniqueItems = val;
          break;
        case 'minItems':
        case 'maxItems':
        case 'minLength':
        case 'maxLength':
          if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) return SCHEMA_FAST_INVALID;
          out[key] = val;
          break;
        case 'minimum':
        case 'maximum':
        case 'exclusiveMinimum':
        case 'exclusiveMaximum':
          if (typeof val !== 'number' || !Number.isFinite(val)) return SCHEMA_FAST_INVALID;
          out[key] = val;
          break;
        case 'multipleOf':
          if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return SCHEMA_FAST_INVALID;
          out.multipleOf = val;
          break;
        case 'x-happier-max-utf8-bytes':
        case 'x-happier-max-serialized-utf8-bytes':
        case 'x-happier-length-multiple-of':
          if (typeof val !== 'number' || !Number.isInteger(val) || val <= 0 || val > Number.MAX_SAFE_INTEGER) {
            return SCHEMA_FAST_INVALID;
          }
          out[key] = val;
          break;
        case 'x-happier-value-constraints': {
          const parsedConstraints = ProtocolValueConstraintsSchema.safeParse(val);
          if (!parsedConstraints.success) return SCHEMA_FAST_INVALID;
          out[key] = parsedConstraints.data;
          break;
        }
        case 'required': {
          if (!Array.isArray(val)) return SCHEMA_FAST_INVALID;
          const reqCopy = new Array<string>(val.length);
          for (let j = 0; j < val.length; j += 1) {
            const item = val[j];
            if (typeof item !== 'string') return SCHEMA_FAST_INVALID;
            reqCopy[j] = item;
          }
          out.required = reqCopy;
          break;
        }
        case 'default':
        case 'const': {
          const cloned = tryCloneValidPluginJsonValueFast(val);
          if (cloned === SCHEMA_FAST_INVALID) return SCHEMA_FAST_INVALID;
          out[key] = cloned;
          break;
        }
        case 'enum': {
          if (!Array.isArray(val)) return SCHEMA_FAST_INVALID;
          const enumCopy = new Array<unknown>(val.length);
          for (let j = 0; j < val.length; j += 1) {
            const cloned = tryCloneValidPluginJsonValueFast(val[j]);
            if (cloned === SCHEMA_FAST_INVALID) return SCHEMA_FAST_INVALID;
            enumCopy[j] = cloned;
          }
          out.enum = enumCopy;
          break;
        }
        case 'additionalProperties':
        case 'additionalItems':
          if (typeof val === 'boolean') {
            out[key] = val;
          } else {
            out[key] = undefined;
            pending.push({ kind: 'visit', value: val, target: out, key });
          }
          break;
        case 'propertyNames':
        case 'not':
          out[key] = undefined;
          pending.push({ kind: 'visit', value: val, target: out, key });
          break;
        case 'items':
          if (Array.isArray(val)) {
            const arr = new Array<unknown>(val.length);
            out.items = arr;
            for (let j = val.length - 1; j >= 0; j -= 1) {
              pending.push({ kind: 'visit', value: val[j], target: arr, key: j });
            }
          } else {
            out.items = undefined;
            pending.push({ kind: 'visit', value: val, target: out, key: 'items' });
          }
          break;
        case 'anyOf':
        case 'oneOf':
        case 'allOf': {
          if (!Array.isArray(val)) return SCHEMA_FAST_INVALID;
          const arr = new Array<unknown>(val.length);
          out[key] = arr;
          for (let j = val.length - 1; j >= 0; j -= 1) {
            pending.push({ kind: 'visit', value: val[j], target: arr, key: j });
          }
          break;
        }
        case 'properties':
        case 'definitions':
        case '$defs': {
          if (val === null || typeof val !== 'object' || Array.isArray(val)) return SCHEMA_FAST_INVALID;
          const mapProto = Object.getPrototypeOf(val);
          if (mapProto !== Object.prototype && mapProto !== null) return SCHEMA_FAST_INVALID;
          const mapRecord = val as Record<string, unknown>;
          const mapKeys = Object.keys(mapRecord);
          const mapOut: Record<string, unknown> = {};
          out[key] = mapOut;
          for (let j = 0; j < mapKeys.length; j += 1) {
            setPlainObjectMember(mapOut, mapKeys[j]!, undefined);
          }
          for (let j = mapKeys.length - 1; j >= 0; j -= 1) {
            const mk = mapKeys[j]!;
            pending.push({ kind: 'visit', value: mapRecord[mk], target: mapOut, key: mk });
          }
          break;
        }
        default:
          return SCHEMA_FAST_INVALID;
      }
    }
  }
  return output === undefined ? SCHEMA_FAST_INVALID : output;
}

// Keep admission in the pipeline's shared inner schema so contribution
// schemas that add their own checks reuse it too.
const PluginJsonSchemaDocumentV2Schema = z.lazy(() => PluginJsonSchemaV2Definition);
PluginJsonSchemaDocumentV2Schema._zod.run = PluginJsonSchemaDocumentV2Schema._zod.parse = (payload, context) => {
  if (isNormalizedPluginJsonSchema(payload.value)) return payload;
  const { [decodedSchemaAdmission]: admission } = context as DecodedSchemaAdmissionContext;
  if (!admission || !context.async || context.skipChecks || context.direction === 'backward') {
    if (!context.skipChecks && context.direction !== 'backward') {
      const fast = tryParseValidPluginJsonSchemaV2(payload.value);
      if (fast !== SCHEMA_FAST_INVALID) {
        payload.value = fast;
        return payload;
      }
    }
    return PluginJsonSchemaV2Definition._zod.run(payload, context);
  }
  return admission.enqueue(async () => {
    const fast = tryParseValidPluginJsonSchemaV2(payload.value);
    if (fast !== SCHEMA_FAST_INVALID) {
      payload.value = fast;
      return payload;
    }
    const text = decodedSchemaText(payload.value);
    const existing = text === undefined ? undefined : admission.documents.get(text);
    if (existing) {
      payload.value = structuredClone(existing);
      return payload;
    }
    // The recursive grammar uses one parse context without re-queuing or
    // re-keying the document's subtrees.
    const documentContext = { ...context, [decodedSchemaAdmission]: undefined };
    const parsed = await PluginJsonSchemaV2Definition._zod.run(payload, documentContext);
    if (text !== undefined && parsed.issues.length === 0) {
      // Zod exposes the internal payload as unknown even after this typed grammar succeeds.
      admission.documents.set(text, parsed.value as PluginJsonSchemaV2);
    }
    return parsed;
  });
};
export const PluginJsonSchemaV2Schema: z.ZodMiniType<PluginJsonSchemaV2> = z.pipe(
  z.unknown(), PluginJsonSchemaDocumentV2Schema,
);
// Keep the published definition identity and references independent of the
// runtime delegation used above.
PluginJsonSchemaV2Schema._zod.processJSONSchema = (context, _json, params) => {
  z.core.process(PluginJsonSchemaV2Definition, context, params);
  context.seen.get(PluginJsonSchemaV2Schema)!.ref = PluginJsonSchemaV2Definition;
};
