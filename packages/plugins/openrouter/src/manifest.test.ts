import { describe, expect, it } from 'vitest';
import type { ConnectedAccountAuthenticationContext, ConnectedAccountPortableReadContext } from '@happier-dev/plugin-sdk/connected-accounts';
import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { ProviderUsageParseResultV1Schema } from '@happier-dev/protocol/providers/contributions';

import {
  ingestPluginManifestV2,
  PLUGIN_CONTRIBUTION_CATALOG_V2,
  PluginManifestV2Schema,
} from '@happier-dev/protocol';

import { PLUGIN_MANIFEST, activate } from './manifest.js';

describe('OpenRouter plugin manifest', () => {
  it('submits one Batch to the admitted transport and projects the accepted upstream job', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    try {
      const batch = kit.registration('providers', 'openrouter')?.batch;
      if (!batch) throw new Error('Missing registered Batch operation');
      const requests: unknown[] = [];
      const signal = new AbortController().signal;
      const outcome = await batch({ operation: 'submit', endpoint: '/v1/responses', model: 'openai/gpt-oss-20b',
        requests: [{ customId: 'one', body: { input: 'OK', max_output_tokens: 16 } }] }, {
        signal,
        async request(input: unknown) {
          requests.push(input);
          return new Response(JSON.stringify({ id: 'batch-fixture', status: 'validating', provider: 'OpenAI',
            model: 'openai/gpt-oss-20b', endpoint: '/v1/responses', request_counts: { total: 1, completed: 0, failed: 0 } }),
          { status: 202 });
        },
      });
      expect(outcome).toMatchObject({ status: 'success', batch: { id: 'batch-fixture', state: 'validating',
        requestCounts: { total: 1, completed: 0, failed: 0 } } });
      expect(requests).toEqual([{ method: 'POST', path: '/api/v1/batches', body: { endpoint: '/v1/responses',
        model: 'openai/gpt-oss-20b', requests: [{ custom_id: 'one', body: { input: 'OK', max_output_tokens: 16 } }] } }]);
    } finally { await kit.dispose(); }
  });

  it('passes a Batch cursor through one results call and preserves a refused cancellation', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    try {
      const batch = kit.registration('providers', 'openrouter')?.batch;
      if (!batch) throw new Error('Missing registered Batch operation');
      const requests: string[] = [];
      const signal = new AbortController().signal;
      const page = await batch({ operation: 'results', batchId: 'batch-fixture', cursor: 'part+1/2=' }, {
        signal,
        async request({ method, path }) {
          requests.push(`${method} ${path}`);
          return Response.json({ data: [{ custom_id: 'two', response: null,
            error: { type: 'batch_cancelled', message: 'cancelled' } }], has_more: true, next_cursor: 'part+2/2=' });
        },
      });
      expect(page).toEqual({ status: 'success', results: { nextCursor: 'part+2/2=', rows: [{ customId: 'two',
        response: null, error: { type: 'batch_cancelled', message: 'cancelled' } }] } });
      for (const httpStatus of [403, 409]) {
        await expect(batch({ operation: 'cancel', batchId: 'batch-fixture' }, {
          signal,
          async request({ method, path }) {
            requests.push(`${method} ${path}`);
            return Response.json({ error: { message: 'Vendor refused cancellation', code: httpStatus } }, { status: httpStatus });
          },
        })).resolves.toEqual({ status: 'vendor_refused', httpStatus, cancellationStatusUnconfirmed: true,
          error: { message: 'Vendor refused cancellation', code: httpStatus } });
      }
      expect(requests).toEqual(['GET /api/v1/batches/batch-fixture/results?cursor=part%2B1%2F2%3D',
        'POST /api/v1/batches/batch-fixture/cancel', 'POST /api/v1/batches/batch-fixture/cancel']);
    } finally { await kit.dispose(); }
  });

  it('only advertises cancellation for a positively supported running job and preserves its observed state', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    try {
      const batch = kit.registration('providers', 'openrouter')?.batch;
      if (!batch) throw new Error('Missing registered Batch operation');
      for (const [provider, state, cancelAvailable] of [
        ['OpenAI', 'in_progress', true], ['OpenAI', 'completed', undefined], ['Google Vertex', 'in_progress', undefined],
        ['Anthropic', 'in_progress', undefined],
      ] as const) {
        const outcome = await batch({ operation: 'status', batchId: 'batch-fixture' }, {
          signal: new AbortController().signal,
          async request() {
            return Response.json({ id: 'batch-fixture', status: state, provider, model: 'fixture/model',
              endpoint: '/v1/responses', request_counts: { total: 1, completed: 0, failed: 0 } });
          },
        });
        expect(outcome).toMatchObject({ status: 'success', batch: { state } });
        expect(outcome.status === 'success' && 'batch' in outcome && outcome.batch.cancelAvailable).toBe(cancelAvailable);
      }
    } finally { await kit.dispose(); }
  });

  it('registers the request-cost decoder only for the documented Chat transport', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    try {
      expect(PLUGIN_MANIFEST.contributes.providers[0]!.requestCost)
        .toEqual({ endpointTemplateIds: ['openrouter-openai-chat'] });
      expect(kit.registration('providers', 'openrouter')?.requestCostParser?.({ cost: 0.12,
        cost_details: { upstream_inference_cost: 9 } })).toBe(0.12);
    } finally { await kit.dispose(); }
  });
  it('registers the shareable inference key with only the OpenRouter probe network permission', async () => {
    await expect(import('./manifest.js').then((module) => PluginManifestV2Schema.parse(module.PLUGIN_MANIFEST))).resolves.toMatchObject({
      id: 'happier.provider.openrouter',
      hostAccess: { required: [{ capability: 'network', scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://openrouter.ai' }], methods: ['GET'] } }], optional: [] },
      contributes: {
        providers: [{ id: 'openrouter' }],
        connectedAccountDescriptors: [{ id: 'openrouter-api-key', authentication: { modes: [{ id: 'token', credentialFieldKeys: { token: 'token' }, directExport: expect.any(Object) }] } }],
      },
    });
  });

  it('stages an inference key and materializes it only for the OpenRouter Authorization header', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    const token = 'fixture-inference-key';
    const service = { pluginId: PLUGIN_MANIFEST.id, localId: 'openrouter-api-key' };
    const credentials = new Map<string, string>();
    const requests: string[] = [];
    let response: unknown = { data: { usage: 0, is_management_key: true } };
    const http = createPluginHttpFixture({ async request(input) {
      expect(input).toMatchObject({ method: 'GET', redirect: 'error', headers: { authorization: `Bearer ${token}` } });
      requests.push(input.url);
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(response)) };
    } });
    // The test substitutes vendor HTTP and attempt credential persistence.
    const services = new Proxy({} as ConnectedAccountAuthenticationContext['services'], {
      get(_target, key) { if (key === 'http') return http; throw new Error('Unexpected service'); },
    });
    const context = {
      plugin: { id: service.pluginId, version: PLUGIN_MANIFEST.version },
      contribution: { id: service.localId, qualifiedId: `${service.pluginId}/${service.localId}` },
      surface: 'ui', invokedAtMs: 1, signal: new AbortController().signal, service, services,
      attempt: { kind: 'connect', attemptId: 'attempt' },
      configuration: { target: { kind: 'attempt', service, attemptId: 'attempt', modeId: 'token' },
        revision: '1', values: {}, async getSecret() { return null; } },
      attemptCredentials: {
        async get(key: string) { return credentials.get(key) ?? null; },
        async set(key: string, value: string) { credentials.set(key, value); },
        async delete(key: string) { credentials.delete(key); },
      },
    } satisfies ConnectedAccountAuthenticationContext;
    try {
      const registration = kit.registration('connectedAccountDescriptors', service.localId);
      const mode = registration?.authentication.modes.token;
      if (mode?.kind !== 'manual' || !registration?.materialize) throw new Error('Missing registered inference key runtime');
      await expect(mode.complete({ fields: { token } }, context)).resolves.toMatchObject({
        status: 'rejected', diagnostic: { code: 'openrouter_inference_key_required' },
      });
      expect(credentials.size).toBe(0);
      response = { data: { usage: 0, is_management_key: false } };
      await expect(mode.complete({ fields: { token } }, context)).resolves.toMatchObject({ status: 'connected' });

      const account = { service, accountId: 'fixture' };
      const readContext = { ...context, account, credentials: context.attemptCredentials,
        configuration: { ...context.configuration, target: { kind: 'account', account, modeId: 'token' } },
      } satisfies ConnectedAccountPortableReadContext;
      await expect(registration.materialize({ kind: 'httpHeaders', origin: 'https://openrouter.ai',
        headerNames: ['authorization'] }, readContext)).resolves.toEqual({ kind: 'httpHeaders', headers: { authorization: `Bearer ${token}` } });
      await expect(registration.materialize({ kind: 'httpHeaders', origin: 'https://foreign.example',
        headerNames: ['authorization'] }, readContext)).rejects.toMatchObject({ code: 'credential_unavailable' });
      response = { data: { usage: 1, limit: 10, limit_remaining: 9 } };
      expect(registration.quota).toBeTypeOf('function');
      await expect(registration.quota?.(readContext)).resolves.toMatchObject({
        limits: [{ id: 'openrouter_key_limit', unit: 'usd', limit: 10, remaining: 9 }],
      });
      response = { data: { usage: 1, limit_remaining: 9 } };
      await expect(registration.quota?.(readContext)).resolves.toMatchObject({
        limits: [{ id: 'openrouter_key_limit', unit: 'usd', limit: null, remaining: 9 }],
      });
      response = { data: { usage: 1, limit: null, limit_remaining: null } };
      await expect(registration.quota?.(readContext)).resolves.toMatchObject({ limits: [] });
      expect(requests).toEqual(Array.from({ length: 5 }, () => 'https://openrouter.ai/api/v1/key'));
    } finally { await kit.dispose(); }
  });

  it('uses only the strict data-only root and survives bundled or installed ingestion', () => {
    expect(ingestPluginManifestV2(PLUGIN_MANIFEST)).toEqual(
      ingestPluginManifestV2(JSON.stringify(PLUGIN_MANIFEST)),
    );
    expect(ingestPluginManifestV2(PLUGIN_MANIFEST).ok).toBe(true);
  });

  it('binds both real usage sources to parsers that produce admitted Q1 money facts', async () => {
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate } });
    try {
      const parsers = kit.registration('providers', 'openrouter')?.usageParsers;
      for (const source of PLUGIN_MANIFEST.contributes.providers[0]!.usageSources!) {
        const body = source.billingCredential ? { data: { total_credits: 10, total_usage: 12 } }
          : { data: { usage_daily: 1, usage_weekly: 2, usage_monthly: 3, usage: 4, limit: null, limit_remaining: null } };
        const result = ProviderUsageParseResultV1Schema.parse(parsers?.[source.parser]?.(body));
        expect(result.meters.length).toBeGreaterThan(0);
        expect(result.meters.every(meter => meter.unit === 'usd')).toBe(true);
      }
    } finally { await kit.dispose(); }
  });

  it('activates declared usage parsers through the Provider family', () => {
    const providerFamily = PLUGIN_CONTRIBUTION_CATALOG_V2.find((entry) => entry.manifestKey === 'providers');
    expect(providerFamily).toMatchObject({
      identityKind: 'delegatedDomain',
      disposition: 'delegated',
      activationDemand: 'conditional',
      allowedRuntimeRegistration: 'providers',
    });
    expect(providerFamily?.projectIntrospection(PLUGIN_MANIFEST.contributes.providers[0])).toMatchObject({
      localId: null,
      registration: 'required',
    });
  });
});
