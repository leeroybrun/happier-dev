import {
  QuotaFetchError,
  classifyProviderLimitEvidence,
  parseConnectedAccountTokenEndpointFailure,
  requestDeviceGrantStep,
  type ConnectedAccountAuthenticationContext,
  type ConnectedAccountAuthCompletionResult,
  type ConnectedAccountRuntime,
  type ConnectedAccountPortableRuntime,
  type ConnectedAccountMaterialization,
  type ConnectedAccountMaterializationRequest,
} from '@happier-dev/plugin-sdk/connected-accounts';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { isPermanentRequestStatus } from '@happier-dev/plugin-sdk/http';
import { fetchKimiQuota } from './quota.js';
import { requestKimiModels } from './models.js';
import { KIMI_CODE_API_KEY_ENV, KIMI_CODE_API_BASE_ENV, KIMI_CODE_ANTHROPIC_BASE_ENV, KIMI_SELECTED_CODE_API_KEY_ENV } from './service.js';
import { KIMI_ACCESS_TOKEN_ENV, KIMI_ACCESS_TOKEN_EXPIRY_ENV, readKimiRenewableAccessToken } from './service.js';
export { KIMI_ACCESS_TOKEN_ENV } from './service.js';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidUrlString(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  try { new URL(value); return true; } catch { return false; }
}

function parseDeviceAuthorizationResponse(value: unknown) {
  if (!isPlainRecord(value)) return null;
  const { device_code, user_code, verification_uri, verification_uri_complete, expires_in, interval } = value;
  if (typeof device_code !== 'string' || device_code.length < 1) return null;
  if (typeof user_code !== 'string' || user_code.length < 1) return null;
  if (!isValidUrlString(verification_uri)) return null;
  if (verification_uri_complete !== undefined && !isValidUrlString(verification_uri_complete)) return null;
  if (typeof expires_in !== 'number' || !Number.isFinite(expires_in) || expires_in <= 0) return null;
  if (typeof interval !== 'number' || !Number.isFinite(interval) || interval <= 0) return null;
  return { device_code, user_code, verification_uri, verification_uri_complete, expires_in, interval };
}

function parseDeviceTokenResponse(value: unknown) {
  if (!isPlainRecord(value)) return null;
  const { access_token, refresh_token, scope, token_type } = value;
  const expires_in = Number(value.expires_in);
  if (typeof access_token !== 'string' || access_token.length < 1) return null;
  if (typeof refresh_token !== 'string' || refresh_token.length < 1) return null;
  if (!Number.isFinite(expires_in) || expires_in <= 0) return null;
  if (scope !== undefined && typeof scope !== 'string') return null;
  if (token_type !== undefined && typeof token_type !== 'string') return null;
  return { access_token, refresh_token, expires_in, scope, token_type };
}

function parseIdentityResponse(value: unknown) {
  if (!isPlainRecord(value)) return null;
  const { user_id, email, nickname } = value;
  if (typeof user_id !== 'string' || user_id.length < 1) return null;
  if (email !== undefined && typeof email !== 'string') return null;
  if (nickname !== undefined && typeof nickname !== 'string') return null;
  return { user_id, email, nickname };
}

function parseRefreshTokenResponse(value: unknown) {
  if (!isPlainRecord(value)) return null;
  const { access_token, refresh_token, scope, token_type } = value;
  const expires_in = Number(value.expires_in);
  if (typeof access_token !== 'string' || access_token.length < 1) return null;
  if (refresh_token !== undefined && (typeof refresh_token !== 'string' || refresh_token.length < 1)) return null;
  if (!Number.isFinite(expires_in) || expires_in <= 0) return null;
  if (scope !== undefined && typeof scope !== 'string') return null;
  if (token_type !== undefined && typeof token_type !== 'string') return null;
  return { access_token, refresh_token, expires_in, scope, token_type };
}
export const KIMI_OAUTH_CLIENT_ID = '17e5f671-d194-4dfb-9706-5516cb48c098';
type ReadContext = Parameters<ConnectedAccountRuntime['status']>[0];
type MaterializationContext = Pick<ReadContext, 'credentials' | 'signal' | 'invokedAtMs'> & { services: Pick<ReadContext['services'], 'http'> };
const regions = {
  cn: { apiBase: 'https://api.kimi.com/coding/v1', authBase: 'https://auth.kimi.com' },
  global: { apiBase: 'https://api.kimi.ai/coding/v1', authBase: 'https://auth.kimi.ai' },
} as const;
function diagnostic(code: string) {
  return { code, message: 'Kimi account operation could not complete.', severity: 'error' as const };
}
export async function resolveKimiInstallId(context: Pick<ConnectedAccountAuthenticationContext, 'services'>): Promise<string> {
  return context.services.storage.daemon.transaction(async store => {
    const existing = await store.get('kimi-device-id');
    if (typeof existing === 'string' && existing) return existing;
    const id = crypto.randomUUID();
    await store.set('kimi-device-id', id);
    return id;
  });
}
async function selectedBase(context: Pick<ReadContext, 'credentials' | 'configuration'>): Promise<string> {
  const stored = await context.credentials.get('apiBase');
  if (stored) return stored;
  return context.configuration.values.region === 'global' ? regions.global.apiBase : regions.cn.apiBase;
}

const manualMode = { kind: 'manual', async complete(input, context, options) {
  const token = input.fields.token?.trim();
  if (!token) return { status: 'rejected', diagnostic: diagnostic('kimi_key_required') };
  const global = context.configuration.values.region === 'global';
  const platform = context.configuration.values.apiKind === 'platform';
  const apiBase = platform ? (global ? 'https://api.moonshot.ai/v1' : 'https://api.moonshot.cn/v1') : (global ? regions.global.apiBase : regions.cn.apiBase);
  await Promise.all(Object.entries({ accessToken: token, credentialKind: 'token', apiBase, apiKind: platform ? 'platform' : 'code' }).map(([key, value]) => context.attemptCredentials.set(key, value, options)));
  return { status: 'connected', credentialKind: 'token', displayName: platform ? 'Moonshot platform API key' : 'Kimi Code API key', scopes: [] };
} } satisfies ConnectedAccountPortableRuntime['authentication']['modes'][string];

export async function materializeKimiCredentials(request: ConnectedAccountMaterializationRequest, context: MaterializationContext, apiBase: string,
  options?: Parameters<NonNullable<ConnectedAccountPortableRuntime['materialize']>>[2], selectedAccount = true): Promise<ConnectedAccountMaterialization> {
  const [token, kind, apiKind, deviceId, expiry, selectedConfig] = await Promise.all([
    context.credentials.get('accessToken', options),
    context.credentials.get('credentialKind', options),
    context.credentials.get('apiKind', options),
    request.kind === 'environment' ? Promise.resolve(null) : context.credentials.get('deviceId', options),
    request.kind === 'httpHeaders' || (request.kind === 'files' && selectedAccount)
      || (request.kind === 'environment' && request.keys.includes(KIMI_ACCESS_TOKEN_EXPIRY_ENV))
      ? context.credentials.get('expiresAtMs', options)
      : Promise.resolve(null),
    request.kind === 'files' && request.fileIds.includes('config.toml')
      ? context.credentials.get('nativeConfig', options) : Promise.resolve(null),
  ]);
  if (!token) throw Object.assign(new Error('Kimi credentials are unavailable'), { code: 'kimi_credentials_unavailable' });
  const renewable = selectedAccount && kind === 'oauth' ? readKimiRenewableAccessToken(token, expiry) : null;
  if (request.kind === 'environment') {
    const codeCredentialRequested = request.keys.some(key => key === KIMI_CODE_API_KEY_ENV || key === KIMI_SELECTED_CODE_API_KEY_ENV);
    const codeEndpointRequested = request.keys.some(key => key === KIMI_CODE_API_BASE_ENV || key === KIMI_CODE_ANTHROPIC_BASE_ENV);
    if ((codeCredentialRequested && kind === 'oauth') || ((codeCredentialRequested || codeEndpointRequested) && apiKind === 'platform')) {
      throw Object.assign(new Error('Select a Kimi Code API key for this native route.'), { code: 'kimi_code_api_key_unavailable' });
    }
    const available: Readonly<Record<string, string>> = {
      [KIMI_ACCESS_TOKEN_ENV]: token,
      ...(renewable ? { [KIMI_ACCESS_TOKEN_EXPIRY_ENV]: String(renewable.expiresAtMs) } : {}),
      ...(apiKind !== 'platform' ? {
        [KIMI_CODE_API_BASE_ENV]: apiBase,
        [KIMI_CODE_ANTHROPIC_BASE_ENV]: new URL('../', `${apiBase.replace(/\/$/u, '')}/`).href,
      } : {}),
      ...(kind !== 'oauth' && apiKind !== 'platform' ? {
        [KIMI_CODE_API_KEY_ENV]: token,
        [KIMI_SELECTED_CODE_API_KEY_ENV]: token,
      } : {}),
      ...(kind === 'token' && apiKind === 'platform' ? { MOONSHOT_API_KEY: token } : {}),
    };
    return { kind: 'environment', env: Object.fromEntries(request.keys.filter(key => key in available).map(key => [key, available[key]])) };
  }
  if (request.kind === 'files') {
    if (!request.fileIds.includes('config.toml')) return { kind: 'files', files: {} };
    const response = await requestKimiModels({ http: context.services.http, apiBase, token, deviceId, signal: options?.signal ?? context.signal });
    if (response.status !== 200) {
      const failure = classifyProviderLimitEvidence({ status: response.status });
      throw Object.assign(new PluginError({ code: 'provider_unavailable', message: 'Kimi account models are unavailable',
        retryable: !isPermanentRequestStatus(response.status),
        details: { httpStatus: response.status, limitCategory: failure.category },
      }), { response: { status: response.status } });
    }
    const { materializeKimiConfig } = await import('./nativeConfig.js');
    return materializeKimiConfig({
      modelResponse: JSON.parse(new TextDecoder().decode(response.body)), apiBase, accessToken: token,
      selectedConfig, sourceConfig: options?.sourceFiles?.['config.toml'],
      existingConfig: options?.existingFiles?.['config.toml'], renewable: renewable !== null,
    });
  }
  // The gateway declares the CN origin for both regions; selected facts retain the actual regional base.
  const declaredGlobalCode = apiKind === 'code' && apiBase === regions.global.apiBase
    && request.origin === new URL(regions.cn.apiBase).origin;
  if (new URL(apiBase).origin !== request.origin && !declaredGlobalCode) throw new Error('Kimi selected account origin does not match');
  const headers: Record<string, string> = {};
  for (const name of request.headerNames) {
    if (name.toLowerCase() === 'authorization') headers.Authorization = `Bearer ${token}`;
    else if (name.toLowerCase() === 'x-msh-device-id') { if (deviceId) headers['X-Msh-Device-Id'] = deviceId; }
    else throw new Error('Unsupported Kimi request header');
  }
  return { kind: 'httpHeaders', headers, facts: { domain: new URL(apiBase).hostname.replace(/^api\./u, ''), apiBase,
    ...(kind ? { credentialKind: kind } : {}), ...(apiKind ? { apiKind } : {}), ...(deviceId ? { deviceId } : {}) }, ...(expiry ? { expiresAt: Number(expiry) } : {}) };
}

const testConnection: NonNullable<ConnectedAccountPortableRuntime['testConnection']> = async (context, options) => {
  const signal = options?.signal ?? context.signal;
  signal.throwIfAborted();
  const [token, deviceId, apiBase] = await Promise.all([
    context.credentials.get('accessToken', { signal }),
    context.credentials.get('deviceId', { signal }),
    selectedBase(context),
  ]);
  if (!token) return { status: 'needsReauth', code: 'kimi_credentials_unavailable', reason: 'Reconnect Kimi to test its connection.' };
  let response;
  try {
    response = await requestKimiModels({ http: context.services.http, apiBase, token, deviceId, signal });
  } catch {
    signal.throwIfAborted();
    return { status: 'networkUnavailable', code: 'kimi_test_transport_unavailable', reason: 'Kimi could not be reached.' };
  }
  signal.throwIfAborted();
  if (response.status >= 200 && response.status < 300) return { status: 'ok' };
  return { status: response.status === 401 ? 'needsReauth' : response.status === 403 ? 'unsupported' : 'networkUnavailable',
    code: `kimi_test_http_${response.status}`, reason: `Kimi returned HTTP ${response.status} for the connection check.` };
};

const readKimiQuota: NonNullable<ConnectedAccountPortableRuntime['quota']> = async (context, options) => {
  const [apiKind, token, deviceId, baseUrl] = await Promise.all([
    context.credentials.get('apiKind', options),
    context.credentials.get('accessToken', options),
    context.credentials.get('deviceId', options),
    selectedBase(context),
  ]);
  const platform = apiKind === 'platform';
  if (!token) throw new QuotaFetchError('Kimi credentials are unavailable', { quotaFetchErrorCode: 'missing_auth' });
  return fetchKimiQuota({ ...(platform ? { apiKind: 'platform' } : {}), http: context.services.http, baseUrl, headers: { Authorization: `Bearer ${token}`, ...(deviceId ? { 'X-Msh-Device-Id': deviceId } : {}) }, observedAtMs: context.invokedAtMs, signal: options?.signal ?? context.signal });
};

export const kimiPortableAccountRuntime: ConnectedAccountPortableRuntime = {
  testConnection,
  quota: readKimiQuota,
  authentication: { modes: { 'api-key': manualMode } },
  async materialize(request, context, options) { return materializeKimiCredentials(request, context, await selectedBase(context), options); },
};
async function health(context: ReadContext) {
  const [rawKind, token, expiry] = await Promise.all([
    context.credentials.get('credentialKind'),
    context.credentials.get('accessToken'),
    context.credentials.get('expiresAtMs'),
  ]);
  const kind = rawKind === 'oauth' ? 'oauth' as const : 'token' as const;
  if (!token) return { status: 'unavailable' as const, diagnostic: diagnostic('kimi_credentials_unavailable') };
  return { status: expiry && Number(expiry) <= context.invokedAtMs ? 'expired' as const : 'connected' as const,
    credentialKind: kind, ...(expiry ? { expiresAt: Number(expiry) } : {}) };
}

/** Vendor adapters only; the host owns attempts, refresh scheduling and settlement. */
export function createKimiConnectedAccountRuntime(): ConnectedAccountRuntime {
  return {
    authentication: { modes: {
      device: { kind: 'oauthDeviceCode', async begin(context, options) {
        const region = context.configuration.values.region === 'global' ? regions.global : regions.cn;
        const deviceId = await resolveKimiInstallId(context);
        const result = await requestDeviceGrantStep({ http: context.services.http, headers: { 'X-Msh-Device-Id': deviceId }, url: `${region.authBase}/api/oauth/device_authorization`,
          fields: { client_id: KIMI_OAUTH_CLIENT_ID }, pollIntervalMs: 0,
          async parseSuccess(body) {
            const data = parseDeviceAuthorizationResponse(body);
            if (!data) return { status: 'unavailable' as const, diagnostic: diagnostic('kimi_device_response_invalid') };
            await Promise.all(Object.entries({ deviceCode: data.device_code, deviceId, devicePollIntervalMs: String(data.interval * 1000), apiBase: region.apiBase }).map(([key, value]) => context.attemptCredentials.set(key, value, options)));
            return { status: 'awaitingDeviceAuthorization' as const, verificationUri: data.verification_uri,
              ...(data.verification_uri_complete ? { verificationUriComplete: data.verification_uri_complete } : {}),
              userCode: data.user_code, pollIntervalMs: data.interval * 1000, expiresAtMs: context.invokedAtMs + data.expires_in * 1000 };
          },
        }, { signal: options?.signal ?? context.signal });
        return result.status === 'pending' ? { status: 'unavailable', diagnostic: diagnostic('kimi_device_response_invalid') } : result;
      }, async poll(context, options) {
        const [code, deviceId, apiBase, rawInterval] = await Promise.all([
          context.attemptCredentials.get('deviceCode', options),
          context.attemptCredentials.get('deviceId', options),
          context.attemptCredentials.get('apiBase', options),
          context.attemptCredentials.get('devicePollIntervalMs', options),
        ]);
        const interval = Number(rawInterval);
        if (!code || !deviceId || !apiBase || !interval) return { status: 'unavailable', diagnostic: diagnostic('kimi_device_attempt_unavailable') };
        const authBase = apiBase === regions.global.apiBase ? regions.global.authBase : regions.cn.authBase;
        const result = await requestDeviceGrantStep<ConnectedAccountAuthCompletionResult>({ http: context.services.http, headers: { 'X-Msh-Device-Id': deviceId }, url: `${authBase}/api/oauth/token`,
          fields: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: KIMI_OAUTH_CLIENT_ID, device_code: code }, pollIntervalMs: interval,
          async parseSuccess(body) {
            const token = parseDeviceTokenResponse(body);
            if (!token) return { status: 'unavailable', diagnostic: diagnostic('kimi_token_response_invalid') };
            const entries = Object.entries({ accessToken: token.access_token, refreshToken: token.refresh_token, credentialKind: 'oauth', apiKind: 'code', oauthHost: authBase,
              expiresAtMs: String(context.invokedAtMs + token.expires_in * 1000), ...(token.scope === undefined ? {} : { scope: token.scope }), ...(token.token_type === undefined ? {} : { tokenType: token.token_type }) });
            await Promise.all([
              ...entries.map(([key, value]) => context.attemptCredentials.set(key, value, options)),
              context.attemptCredentials.delete('deviceCode', options),
              context.attemptCredentials.delete('devicePollIntervalMs', options),
            ]);
            return { status: 'connected', credentialKind: 'oauth', displayName: 'Kimi Code', scopes: token.scope?.split(' ').filter(Boolean) ?? [] };
          },
        }, { signal: options?.signal ?? context.signal });
        if (result.status === 'pending') await context.attemptCredentials.set('devicePollIntervalMs', String(result.retryAfterMs), options);
        return result;
      }, async cancel(context) {
        await Promise.all([
          context.attemptCredentials.delete('deviceCode'),
          context.attemptCredentials.delete('devicePollIntervalMs'),
        ]);
      } },
      'api-key': manualMode,
    } },
    testConnection,
    async status(context) { return health(context); },
    async enrichCredentialContext(context, options) {
      const [apiKind, token, deviceId, apiBase] = await Promise.all([
        context.credentials.get('apiKind', options),
        context.credentials.get('accessToken', options),
        context.credentials.get('deviceId', options),
        selectedBase(context),
      ]);
      if (apiKind === 'platform') return { status: 'unavailable', diagnostic: diagnostic('kimi_identity_unavailable') };
      if (!token) return { status: 'unavailable', diagnostic: diagnostic('kimi_credentials_unavailable') };
      const signal = options?.signal ?? context.signal;
      try {
        const response = await context.services.http.request({ url: `${apiBase}/me`, method: 'GET', redirect: 'error',
          headers: { Authorization: `Bearer ${token}`, ...(deviceId ? { 'X-Msh-Device-Id': deviceId } : {}) } }, { signal });
        signal.throwIfAborted();
        if (response.status !== 200) return { status: 'unavailable', diagnostic: { ...diagnostic('kimi_identity_unavailable'), details: { providerHttpStatus: response.status } } };
        const data = parseIdentityResponse(JSON.parse(new TextDecoder().decode(response.body)));
        if (!data) return { status: 'unavailable', diagnostic: diagnostic('kimi_identity_response_invalid') };
        return { ...await health(context), providerIdentity: { accountId: data.user_id, ...(data.email ? { email: data.email } : {}) }, displayName: data.nickname || data.email || 'Kimi Code' };
      } catch {
        signal.throwIfAborted();
        return { status: 'unavailable', diagnostic: diagnostic('kimi_identity_unavailable') };
      }
    },
    async refresh(context, options) {
      const [credentialKind, refreshToken, apiBase, oauthHost, deviceId] = await Promise.all([
        context.credentials.get('credentialKind', options),
        context.credentials.get('refreshToken', options),
        selectedBase(context),
        context.credentials.get('oauthHost', options),
        context.credentials.get('deviceId', options),
      ]);
      if (credentialKind !== 'oauth') return health(context);
      if (!refreshToken) return { status: 'unavailable', diagnostic: diagnostic('kimi_refresh_unavailable') };
      const authBase = oauthHost ?? (apiBase === regions.global.apiBase ? regions.global.authBase : regions.cn.authBase);
      let response;
      try {
        response = await context.services.http.request({ url: `${authBase}/api/oauth/token`, method: 'POST',
          redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...(deviceId ? { 'X-Msh-Device-Id': deviceId } : {}) },
          body: new TextEncoder().encode(new URLSearchParams({ grant_type: 'refresh_token', client_id: KIMI_OAUTH_CLIENT_ID, refresh_token: refreshToken }).toString()),
        }, { signal: options?.signal ?? context.signal });
      } catch (error) {
        (options?.signal ?? context.signal).throwIfAborted();
        return { status: 'outcomeUnknown', diagnostic: diagnostic('kimi_refresh_transport_unavailable') };
      }
      if (response.status < 200 || response.status >= 300) {
        const failure = parseConnectedAccountTokenEndpointFailure(response);
        return { status: failure.kind === 'invalid_grant' ? 'reconnectRequired' : 'outcomeUnknown',
          diagnostic: { ...diagnostic('kimi_refresh_failed'), details: { providerHttpStatus: response.status, credentialRefreshFailureKind: failure.kind, ...(failure.providerErrorCode ? { providerErrorCode: failure.providerErrorCode } : {}) } } };
      }
      let data;
      try { data = parseRefreshTokenResponse(JSON.parse(new TextDecoder().decode(response.body))); }
      catch { return { status: 'outcomeUnknown', diagnostic: diagnostic('kimi_token_response_invalid') }; }
      if (!data) return { status: 'outcomeUnknown', diagnostic: diagnostic('kimi_token_response_invalid') };
      const expiresAt = context.invokedAtMs + data.expires_in * 1000;
      await Promise.all([
        context.stagedCredentials.set('accessToken', data.access_token, options),
        context.stagedCredentials.set('refreshToken', data.refresh_token ?? refreshToken, options),
        context.stagedCredentials.set('expiresAtMs', String(expiresAt), options),
        ...(data.scope !== undefined ? [context.stagedCredentials.set('scope', data.scope, options)] : []),
        ...(data.token_type !== undefined ? [context.stagedCredentials.set('tokenType', data.token_type, options)] : []),
      ]);
      return { status: 'connected', credentialKind: 'oauth', expiresAt };
    },
    async revoke() { return { status: 'remoteUnsupported' }; },
    quota: readKimiQuota,
    async materialize(request, context, options) {
      return materializeKimiCredentials(request, context, await selectedBase(context), options);
    },
  };
}
