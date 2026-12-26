import { isRecord } from '@happier-dev/plugin-sdk';
import { createManualTokenConnectedAccount, parseRetryAfterHeader, QuotaFetchError, type ConnectedAccountPortableRuntime, type ConnectedAccountRuntime } from '@happier-dev/plugin-sdk/connected-accounts';

import { OPENROUTER_KEY_LIMIT_ID, parseOpenRouterKeyUsage } from '../provider/usage/parsers.js';
import { OPENROUTER_KEY_USAGE_PATH, OPENROUTER_ORIGIN } from '../provider/contribution.js';

export const OPENROUTER_CONNECTED_ACCOUNT_ID = 'openrouter-api-key';

const keyUsageUrl = OPENROUTER_ORIGIN + OPENROUTER_KEY_USAGE_PATH;
const manualAccount = createManualTokenConnectedAccount({
  name: 'OpenRouter',
  keyDescription: 'an OpenRouter inference API key',
  codePrefix: 'openrouter',
  headers: [{ origin: OPENROUTER_ORIGIN, headerName: 'authorization', scheme: 'bearer' }],
  probe: {
    request: { url: keyUsageUrl, method: 'GET' },
    read(value) {
      if (!isRecord(value) || !isRecord(value.data) || typeof value.data.usage !== 'number') return undefined;
      if (value.data.is_management_key === true || value.data.is_provisioning_key === true) {
        return { status: 'rejected', diagnostic: { code: 'openrouter_inference_key_required', severity: 'error',
          message: 'Use an OpenRouter inference API key for model access.' } };
      }
      return { status: 'connected', credentialKind: 'token', displayName: 'OpenRouter API key', scopes: [] };
    },
  },
});

const quota: NonNullable<ConnectedAccountPortableRuntime['quota']> = async (context, options) => {
  const signal = options?.signal ? AbortSignal.any([context.signal, options.signal]) : context.signal;
  const credential = await manualAccount.portableRuntime.materialize?.({
    kind: 'httpHeaders', origin: OPENROUTER_ORIGIN, headerNames: ['authorization'],
  }, context, { signal });
  if (credential?.kind !== 'httpHeaders') throw new QuotaFetchError('OpenRouter inference key is unavailable', {
    quotaFetchErrorCode: 'missing_auth',
  });
  let response;
  try {
    response = await context.services.http.request({
      url: keyUsageUrl, method: 'GET', redirect: 'error', headers: credential.headers,
    }, { signal });
  } catch {
    signal.throwIfAborted();
    throw new QuotaFetchError('OpenRouter usage request failed', { quotaFetchErrorCode: 'network' });
  }
  signal.throwIfAborted();
  if (response.status !== 200 || response.finalUrl !== keyUsageUrl) {
    throw new QuotaFetchError('OpenRouter usage is unavailable', {
      status: response.status,
      quotaFetchErrorCode: response.status === 401 ? 'auth_failure'
        : response.status === 429 || response.status >= 500 ? 'provider_backoff' : 'network',
      ...parseRetryAfterHeader(response.headers['retry-after'], { nowMs: context.invokedAtMs }),
    });
  }
  try {
    const { meters } = parseOpenRouterKeyUsage(JSON.parse(new TextDecoder().decode(response.body)));
    return {
      observedAtMs: context.invokedAtMs,
      limits: meters.flatMap(({ providerLimitId, label, unit, used, limit, remaining, remainingPct }) =>
        providerLimitId === OPENROUTER_KEY_LIMIT_ID && remaining != null
          ? [{ id: providerLimitId, providerLimitId, label, unit, used, limit, remaining, remainingPct }] : []),
    };
  } catch {
    throw new QuotaFetchError('OpenRouter returned invalid usage', { quotaFetchErrorCode: 'malformed' });
  }
};

export const connectedApiKey: Readonly<{
  runtime: ConnectedAccountRuntime & Readonly<{ quota: typeof quota }>;
  portableRuntime: ConnectedAccountPortableRuntime;
}> = { ...manualAccount, runtime: { ...manualAccount.runtime, quota } };
