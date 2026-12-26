import { describe, expect, it } from 'vitest';
import { formatProviderRequestRoutingV1 } from '@happier-dev/plugin-sdk/providers';
import { ZAI_PROVIDER_CONTRIBUTION } from '../../../../../packages/plugins/zai/src/provider/contribution';
import type { TeamCredentialRequestPolicyV1 } from '@happier-dev/protocol/teams';
import { classifyTeamCredentialRequestRouteV1, evaluateTeamCredentialRequestPolicyV1, projectTeamCredentialNativeRequestMatchesV1 } from './requestPolicyV1';

// Fixtures use the canonical wire shape the schema parses (mutable arrays),
// not a narrower readonly literal, so the test exercises the real input type.
const policy: TeamCredentialRequestPolicyV1 = {
  allowedProtocolKinds: ['openai_responses', 'openai_chat_completions', 'anthropic_messages'],
  allowedModelIds: ['gpt-5', 'claude'],
  reasoningEffort: { allowedValues: ['low', 'high'], defaultValue: 'low' },
};

function request(pathAndQuery: string, body: unknown) {
  return { pathAndQuery, method: 'POST' as const, body: new TextEncoder().encode(JSON.stringify(body)) };
}

function bodyOf(result: ReturnType<typeof evaluateTeamCredentialRequestPolicyV1>) {
  if (!result.ok || !result.request.body) throw new Error('expected admitted request');
  return JSON.parse(new TextDecoder().decode(result.request.body)) as Record<string, unknown>;
}

describe('projectTeamCredentialNativeRequestMatchesV1', () => {
  it('preserves the admitted Vercel base when projecting exact native Agent requests', () => {
    expect(projectTeamCredentialNativeRequestMatchesV1({
      protocol: 'openai-responses', normalizedUrl: 'https://ai-gateway.vercel.sh/codex/v1',
    })).toEqual([
      { methods: ['POST'], path: '/codex/v1/responses' },
      { methods: ['GET'], path: '/codex/v1/models' },
    ]);
    expect(projectTeamCredentialNativeRequestMatchesV1({
      protocol: 'anthropic', normalizedUrl: 'https://ai-gateway.vercel.sh/claude-code/',
    })).toEqual([
      { methods: ['POST'], path: '/claude-code/v1/messages' },
      { methods: ['POST'], path: '/claude-code/v1/messages/count_tokens' },
    ]);
    // Native URL projection must not widen the existing managed broker routes.
    expect(classifyTeamCredentialRequestRouteV1('/codex/v1/responses')).toBeNull();
    expect(classifyTeamCredentialRequestRouteV1('/v1/messages?beta=true'))
      .toEqual({ kind: 'anthropic_messages', generation: true });
  });

  it('admits only the native Messages and token-count paths for a versioned Anthropic endpoint', () => {
    expect(projectTeamCredentialNativeRequestMatchesV1({
      protocol: 'anthropic',
      normalizedUrl: 'https://api.cloudflare.com/client/v4/accounts/account/ai/v1',
    })).toEqual([
      { methods: ['POST'], path: '/client/v4/accounts/account/ai/v1/messages' },
      { methods: ['POST'], path: '/client/v4/accounts/account/ai/v1/messages/count_tokens' },
    ]);
  });

  it('refuses unsupported protocols and unsafe or noncanonical endpoint bases', () => {
    expect(projectTeamCredentialNativeRequestMatchesV1({
      protocol: 'openai-chat', normalizedUrl: 'https://ai-gateway.vercel.sh/coding-agent/v1',
    })).toBeNull();
    for (const normalizedUrl of [
      'http://ai-gateway.vercel.sh/codex/v1',
      'https://key@ai-gateway.vercel.sh/codex/v1',
      'https://ai-gateway.vercel.sh/codex/v1?route=one',
      'https://ai-gateway.vercel.sh/codex/v1#fragment',
      'https://ai-gateway.vercel.sh/codex/%2e%2e/v1',
      'https://ai-gateway.vercel.sh/codex%2fv1',
      'https://ai-gateway.vercel.sh/codex/v1\\other',
    ]) expect(projectTeamCredentialNativeRequestMatchesV1({ protocol: 'openai-responses', normalizedUrl })).toBeNull();
  });
});

describe('evaluateTeamCredentialRequestPolicyV1', () => {
  // Generation fields captured from Qwen Code 0.29.4 against a local Messages endpoint.
  // Prompt, system text and tools are omitted because the policy does not inspect them.
  const recordedMessagesBody = {
    model: 'standin-1',
    max_tokens: 32_000,
    temperature: 1,
    thinking: { type: 'enabled', budget_tokens: 32_000 },
    stream: true,
  };

  it('passes through the recorded Messages request when the Team has no reasoning limit', () => {
    const incoming = request('/v1/messages', recordedMessagesBody);
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy: { allowedProtocolKinds: null, allowedModelIds: null, reasoningEffort: null },
      request: incoming,
    });
    expect(result).toMatchObject({ ok: true, request: { body: incoming.body } });
  });

  it('preserves the recorded Messages token fields when enforcing a reasoning effort limit', () => {
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy: { ...policy, allowedModelIds: null },
      request: request('/v1/messages', recordedMessagesBody),
    });
    expect(bodyOf(result)).toEqual({ ...recordedMessagesBody, output_config: { effort: 'low' } });
  });

  it('still refuses a disallowed Messages effort on the recorded request', () => {
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy: { ...policy, allowedModelIds: null },
      request: request('/v1/messages', { ...recordedMessagesBody, output_config: { effort: 'medium' } }),
    });
    expect(result).toEqual({ ok: false, reasonCode: 'reasoning_effort_not_allowed' });
  });

  it.each([
    ['openrouter-v1', '{"provider":{"order":["anthropic"],"only":["anthropic"]},"models":["claude-sonnet","google/gemini-3-flash"]}'],
    ['vercel-v1', '{"providerOptions":{"gateway":{"order":["anthropic"],"only":["anthropic"],"models":["claude-sonnet","google/gemini-3-flash"]}}}'],
  ] as const)('forwards released SDK routing bytes and checks the same fallback models for %s', (format, expectedRouting) => {
    const model = 'openai/gpt-5.4';
    const fallbackAlias = 'claude-sonnet';
    const canonicalFallback = 'anthropic/claude-sonnet-4.6';
    const secondFallback = 'google/gemini-3-flash';
    const routing = formatProviderRequestRoutingV1(format, {
      providerOrder: ['anthropic'],
      providerOnly: ['anthropic'],
      fallbackModelIds: [fallbackAlias, secondFallback],
    });
    expect(JSON.stringify(routing)).toBe(expectedRouting);

    const routed = request('/v1/responses', { model, input: 'Use the selected resource.', ...routing });
    const evaluate = (allowedModelIds: string[]) => evaluateTeamCredentialRequestPolicyV1({
      policy: { allowedModelIds, allowedProtocolKinds: null, reasoningEffort: null },
      request: routed,
      resolveModel: (id) => ({ id: id === fallbackAlias ? canonicalFallback : id }),
    });
    const admitted = evaluate([model, canonicalFallback, secondFallback]);
    expect(admitted).toMatchObject({ ok: true, request: { body: routed.body } });
    expect(evaluate([model, canonicalFallback])).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
  });

  it.each([
    ['/v1/responses', { input: 'Check the selected model.' }],
    ['/v1/chat/completions', { messages: [{ role: 'user', content: 'Check the selected model.' }] }],
  ] as const)('preserves the admitted OpenRouter thinking switch at %s', (route, input) => {
    const body = { model: 'ricursiveai/ripple-65b-preview', ...input, reasoning: { enabled: false } };
    const evaluate = (allowedValues: string[], value: unknown = body.reasoning) => evaluateTeamCredentialRequestPolicyV1({
      policy: { allowedProtocolKinds: null, allowedModelIds: null,
        reasoningEffort: { allowedValues, defaultValue: allowedValues[0]! } },
      request: request(route, { ...body, reasoning: value }),
    });

    const allowed = evaluate(['off']);
    expect(allowed).toMatchObject({ ok: true, reasoningEffort: 'off' });
    expect(bodyOf(allowed)).toEqual(body);
    expect(evaluate(['on'])).toEqual({ ok: false, reasonCode: 'reasoning_effort_not_allowed' });
    expect(evaluate(['off'], { enabled: true })).toEqual({ ok: false, reasonCode: 'reasoning_effort_not_allowed' });
    expect(evaluate(['off'], { enabled: 'false' })).toEqual({ ok: false, reasonCode: 'request_malformed' });
    const tiered = { enabled: true, effort: 'low', summary: 'auto' };
    const allowedTiered = evaluate(['low'], tiered);
    expect(allowedTiered).toMatchObject({ ok: true, reasoningEffort: 'low' });
    expect(bodyOf(allowedTiered)).toEqual({ ...body, reasoning: tiered });
    expect(evaluate(['low'], { effort: 'high' })).toEqual({ ok: false, reasonCode: 'reasoning_effort_not_allowed' });
  });

  it('admits inference bodies beyond the unrelated catalog response ceiling', () => {
    const input = 'x'.repeat(8 * 1024 * 1024);
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: request('/v1/responses', { model: 'gpt-5', input }),
    });
    expect(result).toMatchObject({ ok: true, modelId: 'gpt-5' });
    expect(bodyOf(result).input).toBe(input);
  });

  it('enforces and rewrites Responses, Chat Completions, and Messages through one owner', () => {
    const responses = evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/responses', { model: 'gpt-5', max_output_tokens: 2048 }) });
    expect(bodyOf(responses)).toMatchObject({ model: 'gpt-5', max_output_tokens: 2048, reasoning: { effort: 'low' } });

    // A request policy carries no token ceiling, so the owner never injects or
    // rewrites an output bound: the caller's own request passes through.
    const chat = evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/chat/completions', { model: 'gpt-5' }) });
    expect(bodyOf(chat)).toEqual({ model: 'gpt-5', reasoning_effort: 'low' });

    const messages = evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/messages', {
      model: 'claude', max_tokens: 4096, thinking: { type: 'enabled', budget_tokens: 3000 },
    }) });
    expect(bodyOf(messages)).toMatchObject({ max_tokens: 4096, output_config: { effort: 'low' }, thinking: { budget_tokens: 3000 } });
  });

  it('applies the Team’s reasoning restriction to an explicit Chat thinking switch', () => {
    const source = ZAI_PROVIDER_CONTRIBUTION.catalog.staticModels.find(model => model.id === 'glm-5.2');
    if (!source) throw new Error('Z.AI model missing from catalog');
    const body = { model: 'glm-5.2', thinking: { type: 'disabled', clear_thinking: false } };
    const run = (allowedValues: string[]) => evaluateTeamCredentialRequestPolicyV1({
      resolveModel: id => id === source.id ? source : null,
      policy: { ...policy, allowedModelIds: ['glm-5.2'], reasoningEffort: { allowedValues, defaultValue: allowedValues[0]! } },
      request: request('/v1/chat/completions', body),
    });
    expect(run(['on'])).toEqual({ ok: false, reasonCode: 'reasoning_effort_not_allowed' });
    const admitted = run(['on', 'off']);
    expect(admitted).toMatchObject({ ok: true, reasoningEffort: 'off' });
    expect(bodyOf(admitted)).toEqual(body);
  });

  it('preserves the prior tier policy on Chat models without a declared binary control', () => {
    const body = {
      model: 'gpt-5', reasoning_effort: 'high',
      thinking: { type: 'disabled', stream_reasoning: false },
    };
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy, request: request('/v1/chat/completions', body),
    });
    expect(result).toMatchObject({ ok: true, modelId: 'gpt-5', reasoningEffort: 'high' });
    expect(bodyOf(result)).toEqual(body);
  });

  it('refuses a switch-valued Team default before writing a Messages effort tier', () => {
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy: { ...policy, reasoningEffort: { allowedValues: ['on'], defaultValue: 'on' } },
      request: request('/v1/messages', {
        model: 'claude', max_tokens: 4096, messages: [{ role: 'user', content: 'hello' }],
      }),
    });
    expect(result).toEqual({ ok: false, reasonCode: 'request_constraint_unsupported' });
  });

  it('rejects malformed, disallowed, conflicting, and unenforceable requests before admission', () => {
    expect(evaluateTeamCredentialRequest('/v1/responses', { model: 'other' })).toMatchObject({ ok: false, reasonCode: 'model_not_allowed' });
    expect(evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/chat/completions', {
      model: 'gpt-5', max_tokens: 1, max_completion_tokens: 1,
    }) })).toMatchObject({ ok: false, reasonCode: 'request_malformed' });
    // Adaptive thinking was refused only because a policy could cap the budget;
    // with no such field it is an ordinary Provider-owned request.
    expect(evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/messages', {
      model: 'claude', max_tokens: 10, thinking: { type: 'adaptive' },
    }) })).toMatchObject({ ok: true });
  });

  it('applies the allowlist to the catalog-resolved canonical model', () => {
    const aliasPolicy: TeamCredentialRequestPolicyV1 = {
      ...policy,
      allowedModelIds: ['model-alias', 'canonical-model'],
    };
    const resolveModel = (modelId: string) => modelId === 'model-alias' ? { id: 'canonical-model' } : null;

    expect(evaluateTeamCredentialRequestPolicyV1({
      policy: aliasPolicy,
      request: request('/v1/responses', { model: 'model-alias' }),
      resolveModel,
    })).toMatchObject({ ok: true, modelId: 'canonical-model' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy: { ...aliasPolicy, allowedModelIds: ['canonical-model'] },
      request: request('/v1/responses', { model: 'model-alias' }),
      resolveModel,
    })).toMatchObject({ ok: true, modelId: 'canonical-model' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy: { ...aliasPolicy, allowedModelIds: ['model-alias'] },
      request: request('/v1/responses', { model: 'model-alias' }),
      resolveModel,
    })).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
  });

  it('admits only authorized OpenRouter backups and preserves their wire IDs and order', () => {
    const fallbacks = (models: unknown[]): Record<string, unknown> => ({ models });
    const allowedModelIds = ['openai/gpt-5.4', 'anthropic/claude-sonnet-4.6', 'google/gemini-3-flash'];
    const resolveModel = (id: string) => id === 'claude-sonnet'
      ? { id: 'anthropic/claude-sonnet-4.6' }
      : id.startsWith('unknown/') ? null : { id };
    const main = { model: 'openai/gpt-5.4', input: 'Use the selected resource.' };
    const evaluate = (models: unknown[], allowed: string[] | null = allowedModelIds, pinnedModelId?: string) =>
      evaluateTeamCredentialRequestPolicyV1({
        policy: { allowedModelIds: allowed, allowedProtocolKinds: null, reasoningEffort: null },
        request: request('/v1/responses', { ...main, ...fallbacks(models) }),
        resolveModel,
        pinnedModelId,
      });
    const allowed = ['claude-sonnet', 'google/gemini-3-flash'];

    expect(bodyOf(evaluate(allowed))).toEqual({ ...main, ...fallbacks(allowed) });
    expect(evaluate(['claude-sonnet', 'deepseek/deepseek-v3.2'])).toEqual({
      ok: false, reasonCode: 'model_not_allowed',
    });
    expect(evaluate(['unknown/missing'], null)).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
    expect(evaluate(allowed, null, main.model)).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
    expect(evaluate(['claude-sonnet', 42])).toEqual({ ok: false, reasonCode: 'request_malformed' });
  });

  it('admits only authorized Vercel backups and preserves their wire IDs and order', () => {
    const fallbacks = (models: unknown[]): Record<string, unknown> => ({ providerOptions: { gateway: { order: ['anthropic'], models } } });
    const allowedModelIds = ['openai/gpt-5.4', 'anthropic/claude-sonnet-4.6', 'google/gemini-3-flash'];
    const resolveModel = (id: string) => id === 'claude-sonnet'
      ? { id: 'anthropic/claude-sonnet-4.6' }
      : id.startsWith('unknown/') ? null : { id };
    const main = { model: 'openai/gpt-5.4', input: 'Use the selected resource.' };
    const evaluate = (models: unknown[], allowed: string[] | null = allowedModelIds, pinnedModelId?: string) =>
      evaluateTeamCredentialRequestPolicyV1({
        policy: { allowedModelIds: allowed, allowedProtocolKinds: null, reasoningEffort: null },
        request: request('/v1/responses', { ...main, ...fallbacks(models) }),
        resolveModel,
        pinnedModelId,
      });
    const allowed = ['claude-sonnet', 'google/gemini-3-flash'];

    expect(bodyOf(evaluate(allowed))).toEqual({ ...main, ...fallbacks(allowed) });
    expect(evaluate(['claude-sonnet', 'deepseek/deepseek-v3.2'])).toEqual({
      ok: false, reasonCode: 'model_not_allowed',
    });
    expect(evaluate(['unknown/missing'], null)).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
    expect(evaluate(allowed, null, main.model)).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
    expect(evaluate(['claude-sonnet', 42])).toEqual({ ok: false, reasonCode: 'request_malformed' });
  });

  it('rejects a model the catalog resolver does not recognize', () => {
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy: { ...policy, allowedModelIds: null },
      request: request('/v1/responses', { model: 'unknown-alias' }),
      resolveModel: () => null,
    })).toEqual({ ok: false, reasonCode: 'model_not_allowed' });
  });

  it('accepts no-thinking Messages without rewriting the caller-authored token budget', () => {
    const result = evaluateTeamCredentialRequestPolicyV1({ policy, request: request('/v1/messages', {
      model: 'claude',
      max_tokens: 8192,
      messages: [{ role: 'user', content: 'hello' }],
      tools: [{ name: 'lookup' }],
    }) });
    expect(bodyOf(result)).toMatchObject({
      model: 'claude',
      max_tokens: 8192,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: 'hello' }],
      tools: [{ name: 'lookup' }],
    });
  });

  it('rejects malformed route and effort fields before admission', () => {
    expect(evaluateTeamCredentialRequest('/v1/responses/extra', { model: 'gpt-5' }))
      .toMatchObject({ ok: false, reasonCode: 'route_not_allowed' });
    expect(evaluateTeamCredentialRequest('/v1/responses', { model: 'gpt-5', reasoning: [] }))
      .toMatchObject({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequest('/v1/chat/completions', { model: 'gpt-5', reasoning_effort: 3 }))
      .toMatchObject({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequest('/v1/messages', { model: 'claude' }))
      .toMatchObject({ ok: false, reasonCode: 'request_malformed' });
  });

  it('authorizes Anthropic token-count helpers by model without injecting generation constraints', () => {
    const tokenCount = evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: request('/v1/messages/count_tokens', { model: 'claude', messages: [{ role: 'user', content: 'hello' }] }),
    });

    expect(tokenCount).toMatchObject({ ok: true, generation: false, modelId: 'claude' });
    expect(bodyOf(tokenCount)).toEqual({ model: 'claude', messages: [{ role: 'user', content: 'hello' }] });
  });

  it('publishes one normalized request without caller credentials, forwarding metadata, or connection-nominated headers', () => {
    const result = evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        ...request('/v1/responses', { model: 'gpt-5' }),
        headers: {
          Authorization: 'Bearer caller-secret',
          Cookie: 'session=caller-secret',
          Forwarded: 'for=192.0.2.10',
          'X-Forwarded-For': '192.0.2.10',
          Connection: 'X-Remove, keep-alive',
          'X-Remove': 'connection-scoped',
          'X-Happier-Provider-Broker-Authority': 'caller-control',
          'Content-Type': 'application/json',
          'X-Request-Trace': 'trace-1',
        },
      },
    });

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('expected admitted request');
    expect(result.request.headers).toEqual({
      'content-type': 'application/json',
      'x-request-trace': 'trace-1',
    });
  });

  it('rejects malformed or over-bound request metadata before admission', () => {
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        ...request('/v1/responses', { model: 'gpt-5' }),
        headers: { 'X-Trace': 'safe', 'x-trace': 'duplicate' },
      },
    })).toEqual({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        ...request('/v1/responses', { model: 'gpt-5' }),
        headers: { 'X-Trace': 'line-one\nline-two' },
      },
    })).toEqual({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        ...request('/v1/responses', { model: 'gpt-5' }),
        headers: { 'X-Upstream-Api-Token': 'caller-secret' },
      },
    })).toEqual({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: request('/v1/responses\\escape', { model: 'gpt-5' }),
    })).toEqual({ ok: false, reasonCode: 'request_malformed' });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        ...request('/v1/responses', { model: 'gpt-5' }),
        headers: { 'X-Trace': 'x'.repeat(4_097) },
      },
    })).toMatchObject({ ok: true });
    expect(evaluateTeamCredentialRequestPolicyV1({
      policy,
      request: {
        pathAndQuery: '/v1/responses',
        method: 'POST',
        body: Uint8Array.from([
          ...new TextEncoder().encode('{"model":"gpt-5","input":"'),
          0xff,
          ...new TextEncoder().encode('"}'),
        ]),
      },
    })).toEqual({ ok: false, reasonCode: 'request_malformed' });
  });

});

function evaluateTeamCredentialRequest(pathAndQuery: string, body: unknown) {
  return evaluateTeamCredentialRequestPolicyV1({ policy, request: request(pathAndQuery, body) });
}
