import type { ProviderContribution as ProviderContributionV1 } from '@happier-dev/plugin-sdk/providers';
import { CLIPROXYAPI_CATALOG_PROBE, CLIPROXYAPI_ENDPOINT_TEMPLATES } from './endpoints.js';
import { CLIPROXYAPI_MANAGED_CLIENT_ACCESS } from './managedContract.js';
import {
  CLIPROXYAPI_MANAGED_CONNECTED_ACCOUNTS,
  CLIPROXYAPI_MANAGED_CATALOG_SOURCE_REGISTRY_VERSION,
  CLIPROXYAPI_MANAGED_ENDPOINT_TEMPLATE_IDS,
  CLIPROXYAPI_MANAGED_REQUEST_AUTH_USES,
  CLIPROXYAPI_MANAGED_UNAVAILABLE_CONNECTED_ACCOUNTS,
} from './managedProjection.js';

export const CLIPROXYAPI_PLUGIN_ID = 'happier.provider.cliproxyapi';

/**
 * The one Provider local id for this plugin. It is the `definePlugin`
 * `providers` record key, the projected manifest row id, the activation
 * registration id, and the Connected Account consumer local id the managed
 * child is configured with. Every one of those is derived from this constant so
 * a rename cannot register one Provider while requesting credentials for another.
 */
export const CLIPROXYAPI_PROVIDER_LOCAL_ID = 'cliproxyapi';

export const CLIPROXYAPI_PROVIDER_CONTRIBUTION = {
  v: 1,
  id: CLIPROXYAPI_PROVIDER_LOCAL_ID,
  name: 'CLIProxyAPI',
  websiteUrl: 'https://github.com/router-for-me/CLIProxyAPI',
  kind: 'aggregator',
  quotaTelemetry: {
    headers: [
      'anthropic-ratelimit-*', 'anthropic-priority-*', 'x-ratelimit-*', 'retry-after',
      'x-*-primary-used-percent', 'x-*-primary-window-minutes', 'x-*-primary-reset-at', 'x-*-primary-reset-after-seconds',
      'x-*-secondary-used-percent', 'x-*-secondary-window-minutes', 'x-*-secondary-reset-at', 'x-*-secondary-reset-after-seconds',
      'x-*-limit-name', 'x-*-allowed', 'x-*-limit-reached', 'x-*-over-secondary-limit-percent',
      'x-codex-credits-*', 'x-codex-active-limit', 'x-codex-plan-type', 'x-codex-rate-limit-reached-type',
    ],
    sseEvents: ['codex.rate_limits'],
    errorFields: {
      usage_limit_reached: ['resets_at', 'resets_in_seconds', 'plan_type', 'headers'],
      '402': ['message', 'metadata'],
      '403': ['message', 'metadata'],
      '429': ['message', 'metadata'],
    },
  },
  endpointTemplates: CLIPROXYAPI_ENDPOINT_TEMPLATES,
  credential: {
    kind: 'apiKey',
    slotId: 'apiKey',
    required: false,
    transports: [{
      id: 'cliproxyapi-http-bearer',
      protocols: ['openai-chat', 'openai-responses', 'anthropic'],
      uses: ['probe', 'runtime'],
      destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' },
    }],
  },
  catalog: {
    source: 'probe',
    manualModelPolicy: 'allowed',
    sourceRegistryVersion: CLIPROXYAPI_MANAGED_CATALOG_SOURCE_REGISTRY_VERSION,
    probes: [CLIPROXYAPI_CATALOG_PROBE],
  },
  discovery: {
    v: 1,
    listener: {
      executableBasenames: ['CLIProxyAPI', 'CLIProxyAPI.exe', 'cli-proxy-api', 'cli-proxy-api.exe'],
      defaultPorts: [8317],
    },
    availabilityProbe: CLIPROXYAPI_CATALOG_PROBE,
  },
  connectedAccounts: CLIPROXYAPI_MANAGED_CONNECTED_ACCOUNTS.map(
      ({ staticModels, ...declaration }) => ({
        ...declaration,
        endpointTemplateIds: [...declaration.endpointTemplateIds],
        ...(staticModels ? { staticModels: [...staticModels] } : {}),
        service: { ...declaration.service },
        materializationKinds: [
          ...declaration.materializationKinds,
        ],
      }),
    ),
  requestAuthUses: CLIPROXYAPI_MANAGED_REQUEST_AUTH_USES.map(
      (use) => ({
        ...use,
        materialization: {
          ...use.materialization,
          headerNames: [...use.materialization.headerNames],
        },
      }),
    ),
  managedRuntime: {
    kind: 'managed',
    credentialRequired: CLIPROXYAPI_MANAGED_CLIENT_ACCESS.kind === 'hostBearer' ? true : undefined,
    sharing: 'connectionMachine',
    sourceEnvelopeTransport: 'cpx-v1',
    connectedAccountPurposeBindingPolicy: { minimumBound: 1 },
    unavailableConnectedAccounts: CLIPROXYAPI_MANAGED_UNAVAILABLE_CONNECTED_ACCOUNTS.map(
      (declaration) => ({ ...declaration, service: { ...declaration.service } }),
    ),
    endpointTemplateIds: [
      ...CLIPROXYAPI_MANAGED_ENDPOINT_TEMPLATE_IDS,
    ],
  },
} satisfies ProviderContributionV1;
