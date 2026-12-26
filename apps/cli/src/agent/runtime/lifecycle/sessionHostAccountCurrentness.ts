import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createAccountEncryptionCurrentnessObservation,
  projectAccountEncryptionIdentity,
  sameAccountEncryptionIdentity,
  type AccountEncryptionIdentity,
} from '@happier-dev/sync-client';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';

import { AccountEncryptionCurrentnessUnavailableError } from '@/api/client/accountEncryptionCurrentness';
import { registerConnectedAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { normalizeServerHttpBaseUrl, resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { configuration } from '@/configuration';
import type { StoredCredentials } from '@/persistence';
import { readAccountE2eeCustody } from '@/persistence';
import { bindAccountDeliveryPresence } from '@/notifications/activity/accountDeliveryPresence';
import { describeProtectedSessionHostAccountCurrentness, type SessionHostAccountCurrentnessScope, type SessionHostDeliveryPresenceFrame,
  type SessionHostRequesterSettingsFrame } from '@/session/transport/rpc/localSessionRpcChannel';

import type { ObserveProtectedSessionLiveSettings } from './sessionHostRequesterSettings';

import { readStoredCredentialLaunchIdentity } from './sessionHostCredentialHold';

type Account = Readonly<{ accountId: string; credentialEpoch: number }>;
type Scope = SessionHostAccountCurrentnessScope;
type Witness = AccountEncryptionCurrentnessResponse | null;
type Binding = {
  scope: Scope;
  held: ReturnType<typeof createAccountEncryptionCurrentnessObservation>;
  custody: { credentials: StoredCredentials };
  release: () => void;
  sessions: number;
};

function streamKey(scope: Scope): string {
  return 'requester' in scope ? 'session:' + scope.requester.sessionId : 'installed';
}

function matches(left: Scope, right: Scope): boolean {
  if (left.accountId !== right.accountId || left.serverId !== right.serverId) return false;
  if ('requester' in left) return 'requester' in right
    && left.requester.sessionId === right.requester.sessionId && left.requester.bearerDigest === right.requester.bearerDigest;
  return 'credentialEpoch' in right && left.credentialEpoch === right.credentialEpoch;
}

function resolveRequesterScope(credentials: StoredCredentials, serverId: string, serverBaseUrl: string): Scope | undefined {
  const protectedScope = credentials.requesterSessionCredentialScope;
  const requester = protectedScope?.requesterSession;
  if (!protectedScope || !requester || protectedScope.serverId !== serverId || requester.attribution.serverId !== serverId
    || normalizeServerHttpBaseUrl(protectedScope.serverHttpBaseUrl) !== serverBaseUrl) return;
  return describeProtectedSessionHostAccountCurrentness({
    accountId: requester.attribution.accountId, serverId, sessionId: requester.sessionId, token: credentials.token,
  });
}

const requesterCustodyObserver = new AsyncLocalStorage<(credentials: StoredCredentials) => void>();

/** Observe the already verified result of the protected credential file owner. */
export function observeProtectedSessionHostAccountCurrentness(credentials: StoredCredentials): void {
  requesterCustodyObserver.getStore()?.(credentials);
}

/** The peer-checked daemon connection lends an observation to an exact admitted local bearer. */
export function createSessionHostAccountCurrentness() {
  type SettingsListener = Parameters<ObserveProtectedSessionLiveSettings>[0];
  type Stream = {
    scope: Scope; signal: AbortSignal; witness: Witness; deliveryPresence?: SessionHostDeliveryPresenceFrame;
    installedCredentialIdentity?: AccountEncryptionIdentity;
    settings?: SessionHostRequesterSettingsFrame;
    settingsListeners?: Set<SettingsListener>;
  };
  const streams = new Map<string, Stream>();
  const bindings = new Map<string, Binding>();
  const apply = (held: Binding['held'], witness: Witness) => {
    if (!witness) {
      held.disconnected();
      return;
    }
    if (!held.getDiagnosticState().connected) held.connected({ refresh: false });
    held.receiveWitness(witness);
  };
  function attach(account: Account | null, credentials: StoredCredentials) {
    const serverId = configuration.activeServerId;
    const serverBaseUrl = normalizeServerHttpBaseUrl(resolveServerHttpBaseUrl());
    let scope: Scope;
    if (credentials.requesterSessionCredentialScope?.requesterSession) {
      const requester = resolveRequesterScope(credentials, serverId, serverBaseUrl);
      if (!requester) return;
      scope = requester;
    } else {
      const identity = readStoredCredentialLaunchIdentity(credentials);
      if (!account || identity?.accountId !== account.accountId || identity.credentialEpoch !== account.credentialEpoch) return;
      scope = { ...account, serverId };
    }
    const current = streams.get(streamKey(scope));
    if (!current || current.signal.aborted || !matches(current.scope, scope)) return;
    const key = JSON.stringify([streamKey(scope), serverId, serverBaseUrl, credentials.token]);
    let binding = bindings.get(key);
    if (!binding) {
      const custody = { credentials };
      const held = createAccountEncryptionCurrentnessObservation({
        accountId: scope.accountId,
        accountE2eeCustody: () => readAccountE2eeCustody(custody.credentials),
        readFresh: async () => { throw new AccountEncryptionCurrentnessUnavailableError(); },
        unavailable: () => new AccountEncryptionCurrentnessUnavailableError(),
      });
      apply(held, current.witness);
      const releaseCurrentness = registerConnectedAccountEncryptionCurrentness(
        { accountId: scope.accountId, token: credentials.token, serverBaseUrl }, held, { pushOnly: true },
      );
      const releasePresence = 'credentialEpoch' in scope
        ? bindAccountDeliveryPresence({ token: credentials.token, serverHttpBaseUrl: serverBaseUrl }, () => {
          const installed = streams.get(streamKey(scope));
          if (!installed || installed.signal.aborted || configuration.activeServerId !== serverId || !matches(installed.scope, scope)) return;
          // The authenticated stream's Home id matches; its HTTP carrier may be a different local tunnel.
          return installed.deliveryPresence?.presence ?? undefined;
        }) : undefined;
      binding = { scope, held, custody, release: () => { releasePresence?.(); releaseCurrentness(); }, sessions: 0 };
      bindings.set(key, binding);
    } else if ('credentialEpoch' in scope
      && readAccountE2eeCustody(binding.custody.credentials) !== readAccountE2eeCustody(credentials)) {
      // A new launch has the refreshed installed custody even while an earlier Session still holds this bearer.
      binding.custody.credentials = credentials;
      apply(binding.held, current.witness);
    }
    binding.sessions++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--binding.sessions > 0) return;
      bindings.delete(key);
      binding.release();
      binding.held.dispose();
    };
  }
  return {
    attach,
    installedCredentialIdentity(account: Account): AccountEncryptionIdentity | undefined {
      const scope = { ...account, serverId: configuration.activeServerId };
      const stream = streams.get(streamKey(scope));
      if (stream && !stream.signal.aborted && matches(stream.scope, scope)) return stream.installedCredentialIdentity;
      return undefined;
    },
    observeRequesterSettings(credentials: StoredCredentials): ObserveProtectedSessionLiveSettings | undefined {
      const scope = resolveRequesterScope(credentials, configuration.activeServerId,
        normalizeServerHttpBaseUrl(resolveServerHttpBaseUrl()));
      if (!scope) return;
      const key = streamKey(scope);
      const stream = streams.get(key);
      if (!stream || stream.signal.aborted || !matches(stream.scope, scope)) return;
      return listener => {
        if (streams.get(key) !== stream || stream.signal.aborted) return () => undefined;
        const listeners = stream.settingsListeners ??= new Set();
        listeners.add(listener);
        if (stream.settings) listener(stream.settings.settings);
        return () => { listeners.delete(listener); };
      };
    },
    async withProtectedCustody<T>(run: () => Promise<T>): Promise<T> {
      let release: (() => void) | undefined;
      try {
        return await requesterCustodyObserver.run(credentials => { release ??= attach(null, credentials); }, run);
      } finally {
        release?.();
      }
    },
    hold(scope: Scope, signal: AbortSignal) {
      const key = streamKey(scope);
      const replaced = streams.get(key);
      const current: Stream = { scope, signal, witness: null };
      streams.set(key, current);
      const retireSettings = (stream: Stream | undefined) => {
        for (const listener of stream?.settingsListeners ?? []) listener(undefined);
        stream?.settingsListeners?.clear();
      };
      retireSettings(replaced);
      for (const binding of bindings.values()) if (streamKey(binding.scope) === key) apply(binding.held, null);
      signal.addEventListener('abort', () => {
        if (streams.get(key) !== current) return;
        streams.delete(key);
        retireSettings(current);
        for (const binding of bindings.values()) if (streamKey(binding.scope) === key) apply(binding.held, null);
      }, { once: true });
      return (witness: Witness | SessionHostDeliveryPresenceFrame | SessionHostRequesterSettingsFrame) => {
        if (streams.get(key) !== current || signal.aborted) return;
        if (witness && 'presence' in witness) {
          if ('credentialEpoch' in scope) current.deliveryPresence = witness;
          return;
        }
        if (witness && 'settings' in witness) {
          if ('requester' in scope) {
            current.settings = witness;
            for (const listener of current.settingsListeners ?? []) listener(witness.settings);
          }
          return;
        }
        if ('credentialEpoch' in scope) {
          const identity = current.installedCredentialIdentity;
          if (!witness) current.installedCredentialIdentity = undefined;
          else if (!identity || !sameAccountEncryptionIdentity(identity, witness)) {
            current.installedCredentialIdentity = projectAccountEncryptionIdentity(witness);
          }
        }
        current.witness = witness;
        for (const binding of bindings.values()) if (matches(scope, binding.scope)) apply(binding.held, witness);
      };
    },
  };
}
