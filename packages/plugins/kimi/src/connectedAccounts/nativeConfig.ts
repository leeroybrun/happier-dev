import type { ConnectedAccountMaterialization } from '@happier-dev/plugin-sdk/connected-accounts';
import { buildKimiSelectedModelConfig } from './models.js';
import { KIMI_ACCESS_TOKEN_ENV, KIMI_NATIVE_OAUTH } from './service.js';

const KIMI_NATIVE_TOOLS = { moonshot_search: 'search', moonshot_fetch: 'fetch' } as const;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const KIMI_SELECTED_PROVIDER = 'happier:kimi-code';

function usesKimiNativeOAuth(provider: Record<string, unknown>) {
  const oauth = record(provider.oauth);
  return oauth.storage === KIMI_NATIVE_OAUTH.storage && oauth.key === KIMI_NATIVE_OAUTH.key;
}

/** Pure representation: the host alone creates the private home and applies environment. */
export async function materializeKimiConfig(input: Readonly<{
  modelResponse: unknown; apiBase: string; accessToken: string; selectedConfig?: string | null;
  sourceConfig?: Uint8Array; existingConfig?: Uint8Array; renewable?: boolean;
}>): Promise<Extract<ConnectedAccountMaterialization, { kind: 'files' }>> {
  const { parse, stringify, TomlError } = await import('smol-toml');
  const decoder = new TextDecoder();
  const source = input.sourceConfig ? parse(decoder.decode(input.sourceConfig)) : undefined;
  let establishedOAuth = false;
  if (input.renewable && input.existingConfig) {
    try {
      const managed = parse(decoder.decode(input.existingConfig));
      establishedOAuth = usesKimiNativeOAuth(record(record(managed.providers)[KIMI_SELECTED_PROVIDER]));
    } catch (error) {
      // A damaged managed copy can be rebuilt and provisioned at open.
      if (!(error instanceof TomlError)) throw error;
    }
  }
  const selected = input.selectedConfig ? record(JSON.parse(input.selectedConfig)) : {};
  const aliases = record(selected.models);
  const defaultAlias = typeof selected.default_model === 'string' ? record(aliases[selected.default_model]) : {};
  const defaultModel = typeof defaultAlias.model === 'string' ? `kimi-code/${defaultAlias.model}` : undefined;
  const catalog = buildKimiSelectedModelConfig(input.modelResponse, input.apiBase, defaultModel);
  const services = { ...record(selected.services), ...record(source?.services) };
  for (const [name, endpoint] of Object.entries(KIMI_NATIVE_TOOLS)) {
    if (!Object.hasOwn(services, name)) continue;
    const { oauth: _oauth, api_key: _apiKey, api_key_env: _env, ...service } = record(services[name]);
    services[name] = { ...service, base_url: `${input.apiBase}/${endpoint}`, api_key: input.accessToken };
  }
  const launchConfig = { ...(source ?? selected), ...catalog, services };
  // The first launch verifies the credential store before enabling native OAuth.
  // Once enabled, rematerialization must keep that representation usable by running Agents.
  const renewableConfig = establishedOAuth ? configureKimiNativeSignIn(launchConfig) : null;
  const encode = (config: Record<string, unknown>) => ({ 'config.toml': new TextEncoder().encode(stringify(config)) });
  return {
    kind: 'files',
    files: encode(renewableConfig ?? launchConfig),
    ...(renewableConfig ? { isolatedLaunchFiles: encode(launchConfig) } : {}),
    modelContextWindows: Object.fromEntries(Object.entries(catalog.models)
      .map(([id, model]) => [id, model.max_context_size])),
  };
}

/** Enable native per-request credential reads without changing model or tool headers. */
export function configureKimiNativeSignIn(config: Record<string, unknown>, launchToken?: string): Record<string, unknown> | null {
  const providers = record(config.providers);
  const model = record(providers[KIMI_SELECTED_PROVIDER]);
  const usesOAuth = usesKimiNativeOAuth(model);
  if (usesOAuth === (launchToken === undefined) || (!usesOAuth && model.api_key_env !== KIMI_ACCESS_TOKEN_ENV)) return null;
  const { api_key_env: _modelEnv, api_key: _modelKey, oauth: _modelOAuth, ...modelSettings } = model;
  const services = { ...record(config.services) };
  for (const name of Object.keys(KIMI_NATIVE_TOOLS)) {
    if (!Object.hasOwn(services, name)) continue;
    const { api_key: _apiKey, api_key_env: _env, oauth: _oauth, ...settings } = record(services[name]);
    services[name] = launchToken === undefined
      ? { ...settings, api_key: '', oauth: KIMI_NATIVE_OAUTH } : { ...settings, api_key: launchToken };
  }
  const signIn = launchToken === undefined ? { oauth: KIMI_NATIVE_OAUTH } : { api_key_env: KIMI_ACCESS_TOKEN_ENV };
  return { ...config, providers: { ...providers, [KIMI_SELECTED_PROVIDER]: { ...modelSettings, ...signIn } }, services };
}
