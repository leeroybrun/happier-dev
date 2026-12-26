import type { PluginAccountApi } from '@happier-dev/plugin-sdk';
import type { ConnectedAccountPortableRuntime } from '@happier-dev/plugin-sdk/connected-accounts';

import { connectedApiKey, OPENROUTER_CONNECTED_ACCOUNT_ID } from './connectedAccountRuntime.js';

export const openRouterAccountAuthentication: ConnectedAccountPortableRuntime = {
  authentication: connectedApiKey.runtime.authentication,
  quota: connectedApiKey.runtime.quota,
};

export function activate(api: PluginAccountApi): void {
  api.connectedAccounts.register(OPENROUTER_CONNECTED_ACCOUNT_ID, openRouterAccountAuthentication);
}
