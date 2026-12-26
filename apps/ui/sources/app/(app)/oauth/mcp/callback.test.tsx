import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MCP_OAUTH_CALLBACK_URL_V1,
  MCP_SIGN_IN_CONNECTED_SERVICE_REF_V1,
} from '@happier-dev/protocol/mcp/oauth/mcpOAuthClientIdentityV1';

import { act } from 'react-test-renderer';
import { renderScreen, standardCleanup } from '@/dev/testkit';
import { getStorage } from '@/sync/domains/state/storageStore';
import { readMcpOAuthOpenerMessage } from '@/sync/ops/connectedAccounts/mcpOAuthCallback';
import { publishHomeAdmission } from '@/sync/runtime/connectivity/homeAdmissionReadiness';
import { SERVER_UNREACHABLE_ERROR_CODE } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { getAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { isPublicRouteForUnauthenticated } from '@/auth/routing/authRouting';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const boundary = vi.hoisted(() => ({
  signedIn: false,
  ready: true,
  current: true,
  bindingStarted: vi.fn(),
  execute: vi.fn(),
  replace: vi.fn(),
  params: {} as Record<string, string | string[] | undefined>,
  clipboard: vi.fn(async (_value: string) => true),
  signal: new AbortController().signal,
}));
vi.mock('react-native', async () =>
  (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock(),
);
vi.mock('react-native-unistyles', async () =>
  (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock(),
);
vi.mock('@expo/vector-icons', async () =>
  (await import('@/dev/testkit/mocks/icons')).createExpoVectorIconsMock(),
);
vi.mock('expo-router', async () => {
  const router = (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
    params: () => boundary.params,
  });
  return {
    ...router.module,
    useRouter: () => ({ ...router.module.useRouter(), replace: boundary.replace }),
  };
});
// Credentials and the mounted Action front door are the boundaries; the callback controller runs for real.
vi.mock('@/auth/context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: boundary.signedIn }),
}));
vi.mock('@/components/approvals/useMountedActionExecution', async () => {
  const React = await import('react');
  return { useMountedActionExecution: (scope: unknown) => {
    React.useEffect(() => { boundary.bindingStarted(); }, []);
    return {
    execute: boundary.execute,
    ready: Boolean(scope) && boundary.ready,
    isCurrent: () => boundary.current,
    getSignal: () => boundary.signal,
    resolution: boundary.signedIn ? { kind: 'bound', scope } : { kind: 'signed_out' },
    approval: {},
    };
  } };
});
vi.mock('expo-clipboard', () => ({
  setStringAsync: boundary.clipboard,
  getStringAsync: async () => '',
}));

const { default: McpOAuthCallbackRoute } = await import('./callback');
const { default: ConnectedAccountOAuthCallbackRoute } = await import('../connected-account/callback');
const genericCallbackUrl = 'https://cloud.happier.dev/oauth/connected-account/callback';

const query =
  '?code=code-1&state=attempt-1.nonce&iss=https%3A%2F%2Fissuer.example';
const browser = globalThis as unknown as Record<string, unknown>;
let replaced: string[];
let posted: Array<{ message: unknown; origin: string }>;

function install(openerOrigin?: string) {
  replaced = [];
  posted = [];
  browser.location = { search: query };
  browser.history = {
    replaceState: (_d: unknown, _u: string, url: string) => replaced.push(url),
  };
  browser.close = vi.fn();
  browser.opener = openerOrigin
    ? {
        get location() {
          if (openerOrigin === 'inaccessible') throw new DOMException('Cross-origin access denied', 'SecurityError');
          return { origin: openerOrigin };
        },
        postMessage: (message: unknown, origin: string) =>
          posted.push({ message, origin }),
      }
    : null;
}

beforeEach(() => {
  vi.stubGlobal('navigator', { clipboard: { writeText: boundary.clipboard } });
  // HTTP is a genuine boundary: callback code may invoke Actions, never a vendor or server exchange.
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Callback must not send HTTP'));
  boundary.signedIn = false;
  boundary.ready = true;
  boundary.current = true;
  boundary.bindingStarted.mockReset();
  boundary.execute.mockReset();
  boundary.replace.mockReset();
  boundary.params = {};
  boundary.clipboard.mockClear();
  getStorage().setState({ settingsScope: null });
});
afterEach(async () => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  await standardCleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const key of ['location', 'history', 'close', 'opener'])
    delete browser[key];
});

async function settle(screen: Awaited<ReturnType<typeof renderScreen>>, testID: string) {
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(screen.findAllByTestId(testID).length).toBeGreaterThan(0);
}

describe('/oauth/mcp/callback', () => {
  it('uses the generic callback identity for the actual generic route', async () => {
    install('https://cloud.happier.dev');
    await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    expect(replaced).toEqual(['/oauth/connected-account/callback']);
    expect(posted).toEqual([{ origin: 'https://cloud.happier.dev', message: {
      type: 'happier.connected-account.oauth', code: 'code-1', state: 'attempt-1.nonce', iss: 'https://issuer.example',
    } }]);
  });

  it('preserves the full generic callback for signed-out paste recovery', async () => {
    install();
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:paste');
    await screen.pressByTestIdAsync('connected-account-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith(`${genericCallbackUrl}${query}`);
  });
  it('strips the callback before waiting for the signed-in Action binding', async () => {
    install();
    boundary.signedIn = true;
    boundary.ready = false;
    boundary.bindingStarted.mockImplementation(() => expect(replaced).toEqual(['/oauth/mcp/callback']));
    getStorage().setState({ settingsScope: { serverId: 'home', accountId: 'account' } });
    const screen = await renderScreen(<McpOAuthCallbackRoute />);
    expect(replaced).toEqual(['/oauth/mcp/callback']);
    expect(screen.findAllByTestId('mcp-oauth-callback:working').length).toBeGreaterThan(0);
    expect(boundary.execute).not.toHaveBeenCalled();
  });
  it('hands the answer to an opener on the hosted web app only, strips the address and calls no Action', async () => {
    install('https://cloud.happier.dev');
    const screen = await renderScreen(<McpOAuthCallbackRoute />);
    await settle(screen, 'mcp-oauth-callback:opener');
    expect(replaced).toEqual(['/oauth/mcp/callback']);
    expect(posted).toEqual([
      {
        origin: 'https://cloud.happier.dev',
        message: {
          type: 'happier.mcp.oauth',
          code: 'code-1',
          state: 'attempt-1.nonce',
          iss: 'https://issuer.example',
        },
      },
    ]);
    expect(browser.close).toHaveBeenCalled();
    expect(posted.map(({ message, origin }) => readMcpOAuthOpenerMessage({ origin, data: message }))).toEqual([
      { type: 'happier.mcp.oauth', code: 'code-1', state: 'attempt-1.nonce', iss: 'https://issuer.example' },
    ]);
    expect(boundary.execute).not.toHaveBeenCalled();
  });

  it.each(['https://self-hosted.example', 'inaccessible', 'https://cloud.happier.dev.evil.example'])('retains the callback for Copy code without closing an untrusted opener: %s', async (origin) => {
    install(origin);
    boundary.signedIn = true;
    getStorage().setState({ settingsScope: { serverId: 'home', accountId: 'account' } });
    const screen = await renderScreen(<McpOAuthCallbackRoute />);
    await settle(screen, 'mcp-oauth-callback:paste');
    expect(screen.findAllByTestId('mcp-oauth-callback:copy').length).toBeGreaterThan(0);
    expect(replaced).toEqual(['/oauth/mcp/callback']);
    expect(posted).toEqual([]);
    expect(browser.close).not.toHaveBeenCalled();
    expect(boundary.execute).not.toHaveBeenCalled();
    await screen.pressByTestIdAsync('mcp-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith(`${MCP_OAUTH_CALLBACK_URL_V1}${query}`);
  });

  it('signed out, strips the address and offers the full callback to copy', async () => {
    install();
    const screen = await renderScreen(<McpOAuthCallbackRoute />);
    await settle(screen, 'mcp-oauth-callback:paste');
    expect(replaced).toEqual(['/oauth/mcp/callback']);
    expect(boundary.execute).not.toHaveBeenCalled();
    await screen.pressByTestIdAsync('mcp-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith(
      `${MCP_OAUTH_CALLBACK_URL_V1}${query}`,
    );
  });

  it.each([false, true])('signed in, completes with the issuer and retains an editable app refusal (invalidClient=%s)', async invalidClient => {
    install();
    boundary.signedIn = true;
    getStorage().setState({
      settingsScope: { serverId: 'home', accountId: 'account' },
      machines: {},
    });
    const account = {
      service: MCP_SIGN_IN_CONNECTED_SERVICE_REF_V1,
      accountId: 'server-1',
    };
    boundary.execute.mockImplementation(
      async (actionId: string, input: Record<string, unknown>) => {
        if (actionId === 'connectedServices.authentication.read')
          return {
            ok: true,
            result: {
              status: 'awaitingOAuth',
              attemptId: 'attempt-1',
              authorizationUrl: 'https://issuer.example/authorize',
              callbackUrl: MCP_OAUTH_CALLBACK_URL_V1,
              expiresAtMs: Date.now() + 60_000,
            },
          };
        if (actionId === 'connectedServices.authentication.completeOAuth') {
          expect(input).toEqual({
            attemptId: 'attempt-1',
            completion: {
              code: 'code-1',
              state: 'attempt-1.nonce',
              iss: 'https://issuer.example',
              callbackUrl: MCP_OAUTH_CALLBACK_URL_V1,
            },
          });
          return {
            ok: true,
            result: invalidClient ? { status: 'rejected', attemptId: 'attempt-1', code: 'invalid_client',
              diagnostic: { code: 'invalid_client', severity: 'error' } } : { status: 'connected', attemptId: 'attempt-1', account },
          };
        }
        throw new Error(`unexpected ${actionId}`);
      },
    );
    const screen = await renderScreen(<McpOAuthCallbackRoute />);
    await settle(screen, invalidClient ? 'mcp-oauth-callback:invalid-client' : 'mcp-oauth-callback:connected');
    expect(replaced).toEqual(['/oauth/mcp/callback']);
    expect(boundary.execute).toHaveBeenCalledWith(
      'connectedServices.authentication.completeOAuth',
      expect.anything(),
      expect.anything(),
    );
    if (invalidClient) expect(boundary.replace).not.toHaveBeenCalled();
    else expect(boundary.replace).toHaveBeenCalledWith('/settings/mcp/server-1');
  });
});

describe('/oauth/connected-account/callback', () => {
  function signIn() {
    boundary.signedIn = true;
    getStorage().setState({
      settingsScope: { serverId: 'home', accountId: 'account' },
      machines: {},
    });
  }

  it('admits both public callback leaves before sign-in', () => {
    expect(isPublicRouteForUnauthenticated(['(app)', 'oauth', 'connected-account', 'callback'])).toBe(true);
    expect(isPublicRouteForUnauthenticated(['(app)', 'oauth', 'mcp', 'callback'])).toBe(true);
  });

  it('shows the code it copies: code#state when the callback carries no issuer', async () => {
    install();
    browser.location = { search: '?code=code-1&state=attempt-1.nonce' };
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:answer');
    expect(screen.getTextContent()).toContain('code-1#attempt-1.nonce');
    expect(screen.getTextContent()).not.toContain(genericCallbackUrl);
    await screen.pressByTestIdAsync('connected-account-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith('code-1#attempt-1.nonce');
  });

  it('strips the generic query before waiting for an Action binding', async () => {
    install();
    signIn();
    boundary.ready = false;
    await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    expect(replaced).toEqual(['/oauth/connected-account/callback']);
    expect(boundary.execute).not.toHaveBeenCalled();
  });

  it('completes the sign-in itself when the signed-in Account arrives after the page', async () => {
    install();
    boundary.signedIn = true;
    boundary.execute.mockResolvedValue({ ok: true, result: {
      status: 'connected', attemptId: 'attempt-1',
      account: { service: { pluginId: 'example.accounts', localId: 'api' }, accountId: 'remote' },
    } });
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:working');
    await act(async () => { signIn(); });
    await settle(screen, 'connected-account-oauth-callback:connected');
  });

  it('offers the code when the signed-in Home does not answer', async () => {
    install();
    boundary.signedIn = true;
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:working');
    await act(async () => {
      publishHomeAdmission(getAppliedActiveServerSnapshot(), { kind: 'offline', code: SERVER_UNREACHABLE_ERROR_CODE, retryable: true });
    });
    await settle(screen, 'connected-account-oauth-callback:paste');
  });

  it('shows Railway’s reason and begins a fresh OAuth attempt from Try again', async () => {
    install();
    signIn();
    const attemptId = '00000000-0000-4000-8000-000000000000';
    const state = `${attemptId}.qa-denial-sample`;
    const reason = 'Workspace and project access must be requested at the same level.';
    browser.location = { search: `?${new URLSearchParams({ error: 'invalid_scope', error_description: reason, state })}` };
    const retry = { operation: 'beginConnect', service: { pluginId: 'example.railway', localId: 'railway' }, modeId: 'oauth' };
    const denial = { error: 'invalid_scope', errorDescription: reason };
    boundary.execute.mockImplementation(async (actionId: string) => {
      if (actionId === 'connectedServices.authentication.completeOAuth') return { ok: true, result: {
        status: 'rejected', code: 'connected_account_oauth_denied', attemptId, diagnostic: { denial, providerName: 'Railway', retry },
      } };
      if (actionId === 'connectedServices.authentication.beginConnect') return { ok: true, result: {
        status: 'awaitingOAuth', attemptId: 'fresh-attempt', callbackUrl: genericCallbackUrl,
        authorizationUrl: 'https://railway.com/oauth/authorize?state=fresh-attempt.new-nonce',
      } };
      if (actionId === 'links.openExternal') return { ok: true, result: { status: 'opened' } };
      throw new Error(`unexpected Action ${actionId}`);
    });
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:denied');
    expect(screen.getTextContent()).toContain('Railway');
    expect(screen.getTextContent()).toContain(reason);
    expect(screen.getTextContent()).not.toContain('invalid_scope');
    expect(screen.findAllByTestId('connected-account-oauth-callback:copy')).toHaveLength(0);
    expect(boundary.execute).toHaveBeenCalledWith('connectedServices.authentication.completeOAuth', {
      attemptId, completion: { callbackUrl: genericCallbackUrl, state, denial },
    }, expect.anything());
    await screen.pressByTestIdAsync('connected-account-oauth-callback:retry');
    expect(boundary.execute).toHaveBeenCalledWith('connectedServices.authentication.beginConnect', {
      service: retry.service, modeId: retry.modeId,
    }, expect.anything());
    expect(boundary.execute).toHaveBeenCalledWith('links.openExternal', {
      url: 'https://railway.com/oauth/authorize?state=fresh-attempt.new-nonce',
    }, expect.anything());
  });

  it.each(['https://cloud.happier.dev.evil.example', 'https://self-hosted.example', 'inaccessible'])('copies the original callback rather than sending it to %s', async origin => {
    install(origin);
    signIn();
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:paste');
    expect(posted).toEqual([]);
    expect(browser.close).not.toHaveBeenCalled();
    expect(boundary.execute).not.toHaveBeenCalled();
    await screen.pressByTestIdAsync('connected-account-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith(`${genericCallbackUrl}${query}`);
  });

  it.each(['connected', 'rejected', 'alreadyConnected'] as const)('reads the exact same-Account attempt through read/complete Action parsing: %s', async status => {
    install();
    signIn();
    const calls: Array<{ actionId: string; input: Record<string, unknown> }> = [];
    boundary.execute.mockImplementation(async (actionId: string, input: Record<string, unknown>) => {
      calls.push({ actionId, input });
      if (actionId === 'connectedServices.authentication.read') {
        if (status === 'alreadyConnected') return { ok: true, result: {
          status: 'connected', attemptId: 'attempt-1',
          account: { service: { pluginId: 'example.accounts', localId: 'api' }, accountId: 'remote' },
        } };
        return { ok: true, result: {
          status: 'awaitingOAuth', attemptId: 'attempt-1', callbackUrl: genericCallbackUrl,
          authorizationUrl: 'https://issuer.example/authorize', expiresAtMs: Date.now() + 60_000,
        } };
      }
      if (actionId === 'connectedServices.authentication.completeOAuth') return { ok: true, result: status === 'connected'
        ? { status, attemptId: 'attempt-1', account: { service: { pluginId: 'example.accounts', localId: 'api' }, accountId: 'remote' } }
        : { status, attemptId: 'attempt-1', code: 'invalid_state' } };
      throw new Error(`unexpected Action ${actionId}`);
    });
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, `connected-account-oauth-callback:${status === 'rejected' ? 'unfinished' : 'connected'}`);
    expect(calls).toEqual([
      { actionId: 'connectedServices.authentication.read', input: { attemptId: 'attempt-1' } },
      ...(status === 'alreadyConnected' ? [] : [{ actionId: 'connectedServices.authentication.completeOAuth', input: { attemptId: 'attempt-1', completion: {
        code: 'code-1', state: 'attempt-1.nonce', callbackUrl: genericCallbackUrl, iss: 'https://issuer.example',
      } } }]),
    ]);
    if (status !== 'rejected') expect(boundary.replace).toHaveBeenCalledWith('/settings/connected-services');
    else {
      expect(boundary.replace).not.toHaveBeenCalled();
      await screen.pressByTestIdAsync('connected-account-oauth-callback:copy');
      expect(boundary.clipboard).toHaveBeenCalledWith(`${genericCallbackUrl}${query}`);
    }
  });

  it.each(['wrongAccount', 'unreachable', 'retired', 'retiredAfterRead', 'wrongCallback'] as const)('keeps the full callback available without exchanging under %s custody', async failure => {
    install();
    signIn();
    if (failure === 'retired') boundary.current = false;
    boundary.execute.mockImplementation(async () => {
      if (failure === 'unreachable') throw new Error('machine_unavailable');
      if (failure === 'retiredAfterRead') boundary.current = false;
      return { ok: true, result: failure === 'wrongCallback' || failure === 'retiredAfterRead'
        ? { status: 'awaitingOAuth', attemptId: 'attempt-1', callbackUrl: MCP_OAUTH_CALLBACK_URL_V1,
          authorizationUrl: 'https://issuer.example/authorize', expiresAtMs: Date.now() + 60_000 }
        : { status: 'rejected', attemptId: 'attempt-1', code: 'attempt_not_found' } };
    });
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, `connected-account-oauth-callback:${failure === 'wrongAccount' || failure === 'wrongCallback' ? 'unfinished' : 'paste'}`);
    expect(boundary.execute.mock.calls.every(([id]) => id === 'connectedServices.authentication.read')).toBe(true);
    if (failure === 'retired') expect(boundary.execute).not.toHaveBeenCalled();
    await screen.pressByTestIdAsync('connected-account-oauth-callback:copy');
    expect(boundary.clipboard).toHaveBeenCalledWith(`${genericCallbackUrl}${query}`);
  });

  it('uses generic denial copy for an unverified signed-out callback', async () => {
    install();
    const unverifiedDescription = 'Unverified provider description';
    browser.location = { search: `?${new URLSearchParams({
      error: 'server_error', error_description: unverifiedDescription, state: 'attempt-1.nonce',
    })}` };
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:denied');
    expect(boundary.execute).not.toHaveBeenCalled();
    expect(screen.getTextContent()).not.toContain(unverifiedDescription);
  });

  it.each([false, true])('shows cancellation without giving the person a code to copy (opener=%s)', async opener => {
    install(opener ? 'https://cloud.happier.dev' : undefined);
    browser.location = { search: '?error=access_denied&state=attempt-1.nonce&iss=https%3A%2F%2Fissuer.example' };
    const screen = await renderScreen(<ConnectedAccountOAuthCallbackRoute />);
    await settle(screen, 'connected-account-oauth-callback:denied');
    expect(boundary.execute).not.toHaveBeenCalled();
    expect(screen.getTextContent()).toContain('You cancelled the sign-in');
    expect(screen.getTextContent()).not.toContain('access_denied');
    expect(screen.findAllByTestId('connected-account-oauth-callback:copy')).toHaveLength(0);
    expect(screen.findAllHostsByTestId('connected-account-oauth-callback:retry')).toHaveLength(1);
  });
});
