import { describe, expect, it, vi } from 'vitest';
import { createDecodedPluginJsonSchemaAdmissionContext, PluginJsonSchemaV2Schema, PluginJsonValueV2Schema } from './jsonSchema.js';
import { createDecodedJsonValidationParseContext } from '../../json/strictJsonValue.js';
import { createStoredReadSchema } from '../../json/storedReadSchema.js';

import { forEachJsonSchemaChild, zodSchemaToJsonSchemaObject, type JsonSchemaObject } from '../../actions/actionInputJsonSchema.js';
import { ExecutionRunResultContractV1Schema } from '../../execution/runs/resultContractV1.js';

describe('Plugin JSON Schema projection in the Run result contract', () => {
  it.each(['draft-7', 'draft-2020-12'] as const)('projects the constraint declaration in %s', (target) => {
    const projection = zodSchemaToJsonSchemaObject(ExecutionRunResultContractV1Schema, { target });
    const constraints: unknown[] = [];
    const visit = (node: unknown): void => {
      if (!node || typeof node !== 'object' || Array.isArray(node)) return;
      const schema = node as JsonSchemaObject;
      const properties = schema.properties as JsonSchemaObject | undefined;
      const constraint = properties?.['x-happier-value-constraints'];
      if (constraint !== undefined) constraints.push(constraint);
      forEachJsonSchemaChild(schema, visit);
    };
    visit(projection);

    expect(constraints).toContainEqual(expect.objectContaining({
      type: 'array',
      items: expect.objectContaining({
        type: 'object',
        required: ['kind', 'left', 'right'],
        additionalProperties: false,
      }),
    }));
  });
});

describe('PluginJsonValueV2Schema direct traversal', () => {
  it('parses valid nested JSON with a single Object.keys pass per object and preserves error paths', () => {
    const input = {
      a: 'hello',
      b: 42,
      c: true,
      d: null,
      nested: { x: [1, 'two', false, null, { deep: 'ok' }] },
    };
    const keysSpy = vi.spyOn(Object, 'keys');
    let parsed: ReturnType<typeof PluginJsonValueV2Schema.safeParse>;
    let keysCount = -1;
    let intermediateCopyEnumerations = -1;
    try {
      parsed = PluginJsonValueV2Schema.safeParse(input);
      keysCount = keysSpy.mock.calls.length;
      intermediateCopyEnumerations = keysSpy.mock.calls.filter(
        ([arg]) => arg !== input && arg !== input.nested && arg !== input.nested.x[4],
      ).length;
    } finally {
      keysSpy.mockRestore();
    }
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(input);
      expect(parsed.data).not.toBe(input);
      (parsed.data as Record<string, unknown>).a = 'mutated';
      expect(input.a).toBe('hello');
    }
    // 3 plain objects: root, nested, deep — inspected directly with zero intermediate z.record copy enumeration.
    expect(keysCount).toBe(3);
    expect(intermediateCopyEnumerations).toBe(0);

    const badNested = PluginJsonValueV2Schema.safeParse({ ok: [1, { bad: Number.NaN }] });
    expect(badNested.success).toBe(false);
    if (!badNested.success) {
      expect(badNested.error.issues[0]?.path).toEqual(['ok', 1, 'bad']);
    }

    const badUndef = PluginJsonValueV2Schema.safeParse({ missing: undefined });
    expect(badUndef.success).toBe(false);
    if (!badUndef.success) {
      expect(badUndef.error.issues[0]?.path).toEqual(['missing']);
    }

    const badDate = PluginJsonValueV2Schema.safeParse({ when: new Date(0) });
    expect(badDate.success).toBe(false);
    if (!badDate.success) {
      expect(badDate.error.issues[0]?.path).toEqual(['when']);
    }

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const badCycle = PluginJsonValueV2Schema.safeParse(cyclic);
    expect(badCycle.success).toBe(false);
    if (!badCycle.success) {
      expect(badCycle.error.issues[0]?.path).toEqual(['self']);
    }
  });
});

describe('PluginJsonSchemaV2Schema direct structural parser', () => {
  it('validates nested plugin JSON schemas without calling Object.keys more than once per schema node and preserves Zod error paths', () => {
    const sample = {
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      title: 'Deploy input',
      required: ['projectId', 'env'],
      additionalProperties: false,
      properties: {
        projectId: { type: 'string', minLength: 1, maxLength: 128, format: 'uuid' },
        env: { type: 'string', enum: ['prod', 'preview'], default: 'preview' },
        retries: { type: 'integer', minimum: 0, maximum: 5, multipleOf: 1 },
        tags: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 0, maxItems: 10, uniqueItems: true },
        meta: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, properties: { note: { type: 'string' } } }] },
      },
      $defs: {
        refNode: { $ref: '#/$defs/refNode' },
      },
    };
    const keysSpy = vi.spyOn(Object, 'keys');
    let parsed: ReturnType<typeof PluginJsonSchemaV2Schema.safeParse>;
    let totalKeysCalls = -1;
    try {
      parsed = PluginJsonSchemaV2Schema.safeParse(sample);
      totalKeysCalls = keysSpy.mock.calls.length;
    } finally {
      keysSpy.mockRestore();
    }
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(sample);
      expect(parsed.data).not.toBe(sample);
    }
    // 10 schema nodes + 2 properties records + 1 $defs record = 13 plain objects total.
    expect(totalKeysCalls).toBeLessThanOrEqual(15);

    // Count property reads on a 2-key schema node: Zod's 35-field strictObject reads all 35
    // optional keys on every node, whereas the direct structural parser reads only the 2 present keys.
    let propReads = 0;
    const leafProxy = new Proxy({ type: 'string', minLength: 1 } as Record<string, unknown>, {
      get(target, prop, receiver) {
        if (typeof prop === 'string') propReads += 1;
        return Reflect.get(target, prop, receiver);
      },
    });
    const leafParsed = PluginJsonSchemaV2Schema.safeParse(leafProxy);
    expect(leafParsed.success).toBe(true);
    expect(propReads).toBe(2);

    // Invalid cases delegate to canonical Zod definition and preserve exact error codes/paths.
    const badUnknown = PluginJsonSchemaV2Schema.safeParse({ type: 'object', properties: { a: { type: 'string', unknownKey: true } } });
    expect(badUnknown.success).toBe(false);
    if (!badUnknown.success) {
      expect(badUnknown.error.issues[0]?.code).toBe('unrecognized_keys');
      expect(badUnknown.error.issues[0]?.path).toEqual(['properties', 'a']);
    }

    const badRef = PluginJsonSchemaV2Schema.safeParse({ $ref: 'https://evil.example/schema.json' });
    expect(badRef.success).toBe(false);

    const badMinLen = PluginJsonSchemaV2Schema.safeParse({ type: 'string', minLength: -1 });
    expect(badMinLen.success).toBe(false);
    if (!badMinLen.success) {
      expect(badMinLen.error.issues[0]?.path).toEqual(['minLength']);
    }

    const badFormat = PluginJsonSchemaV2Schema.safeParse({ type: 'string', format: 'not-a-format' });
    expect(badFormat.success).toBe(false);

    const badConstraints = PluginJsonSchemaV2Schema.safeParse({
      type: 'object',
      'x-happier-value-constraints': [{ kind: 'invalid_kind', left: { value: 1 }, right: { value: 2 } }],
    });
    expect(badConstraints.success).toBe(false);
  });

  it('preserves authored properties/definitions/$defs key order and avoids JSON.stringify or structuredClone in async admission', async () => {
    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        issues: { type: 'array', items: { type: 'string' } },
        commits: { type: 'array', items: { type: 'string' } },
        summary: { type: 'string' },
      },
      $defs: {
        zebra: { type: 'string' },
        alpha: { type: 'number' },
      },
    };
    const syncParsed = PluginJsonSchemaV2Schema.parse(schema);
    expect(Object.keys(syncParsed.properties!)).toEqual(['issues', 'commits', 'summary']);
    expect(Object.keys(syncParsed.$defs!)).toEqual(['zebra', 'alpha']);

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const cloneSpy = vi.spyOn(globalThis, 'structuredClone');
    try {
      const ctx = createDecodedPluginJsonSchemaAdmissionContext(async () => {});
      const asyncParsed = await PluginJsonSchemaV2Schema.parseAsync(schema, ctx);
      expect(Object.keys(asyncParsed.properties!)).toEqual(['issues', 'commits', 'summary']);
      expect(Object.keys(asyncParsed.$defs!)).toEqual(['zebra', 'alpha']);
      expect(stringifySpy).not.toHaveBeenCalled();
      expect(cloneSpy).not.toHaveBeenCalled();
    } finally {
      stringifySpy.mockRestore();
      cloneSpy.mockRestore();
    }
  });

  it('skips deep copying PluginJsonValueV2Schema under decoded-JSON validation-only context', () => {
    const decoded = JSON.parse('{"nested":{"arr":[1,2,3],"flag":true}}') as Record<string, unknown>;
    const parsed = PluginJsonValueV2Schema.parse(decoded, createDecodedJsonValidationParseContext());
    expect(parsed).toBe(decoded);
    const storedParsed = createStoredReadSchema(PluginJsonValueV2Schema).parse(decoded, createDecodedJsonValidationParseContext());
    expect(storedParsed).toBe(decoded);
    // Default parse without validation-only context still returns a fresh copy
    const copied = PluginJsonValueV2Schema.parse(decoded);
    expect(copied).toEqual(decoded);
    expect(copied).not.toBe(decoded);
  });
});
