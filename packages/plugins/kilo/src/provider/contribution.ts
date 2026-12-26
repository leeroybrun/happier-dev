import type { ProviderContribution, ProviderEndpointTemplateV1 } from '@happier-dev/plugin-sdk/providers';
import { KILO_BALANCE_PARSER_ID } from './usage.js';

const origin = 'https://ai-gateway.kilo.ai';
const endpoint = {
  baseUrl: `${origin}/api/v1`,
  addressConstraint: { origin, pathSegments: ['api', 'v1'] },
  publicHeaderHints: {
    'x-kilocode-mode': 'Kilo mode used by automatic model routing.',
    'x-kilocode-organizationid': 'Kilo organization to bill. The connection key must belong to a member.',
  },
  capabilities: {
    streaming: 'supported',
    toolRoundTrips: 'supported',
    statefulResponses: 'unsupported',
    reasoningControls: 'unknown',
  },
} satisfies Omit<ProviderEndpointTemplateV1, 'id' | 'protocol'>;

export const KILO_GATEWAY_PROVIDER_CONTRIBUTION = {
  v: 1,
  id: 'kilo-gateway',
  name: 'Kilo Gateway',
  websiteUrl: 'https://kilo.ai/docs/gateway',
  kind: 'aggregator',
  endpointTemplates: [
    { ...endpoint, id: 'kilo-gateway-chat', protocol: 'openai-chat' },
    { ...endpoint, id: 'kilo-gateway-responses', protocol: 'openai-responses' },
    { ...endpoint, id: 'kilo-gateway-messages', protocol: 'anthropic' },
  ],
  credential: {
    kind: 'apiKey',
    slotId: 'apiKey',
    required: false,
    keyUrl: 'https://kilo.ai/docs/getting-started/setup-authentication',
    authorityDescription: 'Anonymous requests can use eligible free models. A Kilo key enables paid requests billed to the account or the selected organization.',
    transports: [{
      id: 'kilo-gateway-http-bearer',
      protocols: ['openai-chat', 'openai-responses', 'anthropic'],
      uses: ['runtime', 'probe'],
      destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' },
    }],
  },
  catalog: {
    source: 'probe',
    manualModelPolicy: 'allowed',
    probes: [{
      endpointTemplateId: 'kilo-gateway-chat', path: '/api/v1/models', parser: 'openai-models',
      pathWhenPublicHeader: { header: 'x-kilocode-organizationid', prefix: '/api/v1/organizations', suffix: '/models' },
    }],
  },
  usageSources: [{
    id: 'account-credits', endpointTemplateId: 'kilo-gateway-chat', path: '/api/profile/balance', parser: KILO_BALANCE_PARSER_ID,
    // The billing endpoint omits CORS allow headers on the authenticated GET preflight.
    requiresMachineInBrowser: true,
    billingCredential: {
      slotId: 'billingKey', title: { key: 'bundledPlugins.kilo.text.kiloBillingKey', fallback: 'Kilo billing key' }, keyUrl: 'https://kilo.ai/docs/gateway/authentication',
      origin: 'https://api.kilo.ai', forwardPublicHeaders: ['x-kilocode-organizationid'],
      destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' },
    },
  }],
  quotaTelemetry: { errorFields: { '402': ['message', 'code'], '429': ['message', 'code'] } },
} satisfies ProviderContribution;
