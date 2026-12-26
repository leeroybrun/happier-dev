import { PROVIDER_REQUEST_ROUTING_FORMATS_V1, type ProviderContribution as ProviderContributionV1 } from '@happier-dev/plugin-sdk/providers';

import { OPENROUTER_MODEL_CATALOG_FORMAT } from './models.js';
import { OPENROUTER_PRESET_CATALOG_FORMAT } from './presets.js';

const responseCacheHeaderHints = {
  'x-openrouter-cache': 'Set to true to enable OpenRouter response caching, or false to disable it.',
  'x-openrouter-cache-ttl': 'Optional OpenRouter response cache lifetime in seconds.',
};

// The catalog retains :batch choices for the Batch API. Those IDs do not
// accept requests on the synchronous Chat, Responses or Messages routes.
const synchronousModelIdPattern = '^(?!.*:batch$).+$';

export const OPENROUTER_KEY_USAGE_PATH = '/api/v1/key';
export const OPENROUTER_ORIGIN = 'https://openrouter.ai';

export const OPENROUTER_PROVIDER_CONTRIBUTION = {
  v: 1,
  id: 'openrouter',
  name: 'OpenRouter',
  websiteUrl: OPENROUTER_ORIGIN,
  kind: 'aggregator',
  endpointTemplates: [
    {
      id: 'openrouter-openai-chat',
      protocol: 'openai-chat',
      baseUrl: `${OPENROUTER_ORIGIN}/api/v1`,
      modelIdPattern: synchronousModelIdPattern,
      publicHeaderHints: responseCacheHeaderHints,
      capabilities: {
        streaming: 'supported',
        toolRoundTrips: 'supported',
        statefulResponses: 'unsupported',
        reasoningControls: 'supported',
      },
    },
    {
      id: 'openrouter-openai-responses',
      protocol: 'openai-responses',
      requestRouting: { format: PROVIDER_REQUEST_ROUTING_FORMATS_V1.openRouter, baseUrl: `${OPENROUTER_ORIGIN}/api/v1` },
      baseUrl: `${OPENROUTER_ORIGIN}/api/v1`,
      modelIdPattern: synchronousModelIdPattern,
      publicHeaderHints: responseCacheHeaderHints,
      capabilities: {
        streaming: 'supported',
        toolRoundTrips: 'supported',
        statefulResponses: 'unsupported',
        reasoningControls: 'supported',
      },
    },
    {
      id: 'openrouter-anthropic',
      protocol: 'anthropic',
      baseUrl: `${OPENROUTER_ORIGIN}/api`,
      modelIdPattern: synchronousModelIdPattern,
      publicHeaderHints: responseCacheHeaderHints,
      capabilities: {
        streaming: 'supported',
        toolRoundTrips: 'supported',
        statefulResponses: 'unsupported',
        reasoningControls: 'unknown',
      },
    },
  ],
  credential: {
    kind: 'apiKey',
    slotId: 'apiKey',
    required: true,
    keyUrl: `${OPENROUTER_ORIGIN}/keys`,
    transports: [{
      id: 'openrouter-http-bearer',
      protocols: ['openai-chat', 'openai-responses', 'anthropic'],
      uses: ['probe', 'runtime'],
      destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' },
    }],
  },
  catalog: {
    source: 'probe',
    manualModelPolicy: 'allowed',
    probes: [
      { endpointTemplateId: 'openrouter-openai-responses', path: '/api/v1/models/user', parser: OPENROUTER_MODEL_CATALOG_FORMAT },
      { endpointTemplateId: 'openrouter-openai-responses', path: '/api/v1/presets', parser: OPENROUTER_PRESET_CATALOG_FORMAT, supplemental: true },
    ],
  },
  batch: {
    endpointTemplateId: 'openrouter-openai-chat',
    credentialTransportId: 'openrouter-http-bearer',
  },
  usageSources: [
    { id: 'key-usage', endpointTemplateId: 'openrouter-openai-chat', path: OPENROUTER_KEY_USAGE_PATH, parser: 'openrouter-key-usage' },
    { id: 'account-credits', endpointTemplateId: 'openrouter-openai-chat', path: '/api/v1/credits', parser: 'openrouter-account-credits',
      billingCredential: { slotId: 'managementKey', title: { key: 'bundledPlugins.openrouter.text.managementKey', fallback: 'Management key' }, keyUrl: `${OPENROUTER_ORIGIN}/settings/management-keys`,
        destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } } },
  ],
  quotaTelemetry: {
    headers: ['retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'],
    errorFields: {
      '429': ['message', 'metadata'],
      '402': ['message', 'metadata'],
      '403': ['message', 'metadata'],
    },
  },
  requestCost: { endpointTemplateIds: ['openrouter-openai-chat'] },
} satisfies ProviderContributionV1;
