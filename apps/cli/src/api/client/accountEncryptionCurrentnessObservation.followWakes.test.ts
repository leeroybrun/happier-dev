import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSocketTransportAdapter } from '@happier-dev/sync-client';
import type { ChangeEntry } from '@happier-dev/protocol/changes';

import { createApiSessionSocketStub, type ApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';

const sockets = vi.hoisted(() => ({ connect: vi.fn() }));
// The Account socket and the Home HTTP API are the boundaries; the observation's feed follower stays real.
vi.mock('@/api/session/sockets', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/session/sockets')>(),
  createUserScopedSocketConnection: sockets.connect,
}));

import { AccountEncryptionCurrentnessUnavailableError } from './accountEncryptionCurrentness';
import { createAuthenticationHttpStatusError } from './httpStatusError';
import { acquireRequesterAccountEncryptionCurrentness, type RunFollowAvailability } from './accountEncryptionCurrentnessObservation';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { buildPromptLibraryPhysicalKeyV1, PromptLibraryCatalogKeyV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1 } from '@happier-dev/protocol/prompts/library/promptLibrarySchemasV1';
import { readAdmittedRoleOverrides } from '@/daemon/agentRuntime/readAdmittedRoleOverrides';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';

afterEach(() => { vi.restoreAllMocks(); });

describe('requester Account currentness while disconnected', () => {
  it.each(['abort', 'auth_failed', 'ordinary read'] as const)('settles on %s', async scenario => {
    let socket: ApiSessionSocketStub | undefined;
    let opened = false;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: false });
      if (opened) socket.connect.mockImplementation(() => socket!);
      opened = true;
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    const get = vi.spyOn(axios, 'get').mockResolvedValue({
      status: 200, data: { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null,
        updatedAt: 1, recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' } },
    });
    const observation = acquireRequesterAccountEncryptionCurrentness({
      accountId: `account-reconnect-witness-${scenario}`, token: 'token-reconnect-witness', serverBaseUrl: 'http://home.test',
    });
    const abort = new AbortController();
    try {
      await expect(observation.readWitness()).resolves.toBeTruthy();
      expect(socket).toBeDefined();
      const disconnected = socket!;
      disconnected.connected = false;
      disconnected.trigger('disconnect', 'transport close');
      get.mockClear();
      const read = observation.readWitness(abort.signal, scenario === 'ordinary read' ? undefined : { waitForReconnect: true });
      const outcomes: unknown[] = [];
      const settled = read.then(value => outcomes.push(value), error => outcomes.push(error));
      await new Promise<void>(resolve => setImmediate(resolve));
      if (scenario === 'abort') {
        expect(outcomes).toEqual([]);
        abort.abort(new Error('Caller ended the operation'));
      } else if (scenario === 'auth_failed') {
        expect(outcomes).toEqual([]);
        // The supervisor retries the transport. Wait for the held connection attempt
        // before reporting the credential refusal on that socket.
        await vi.waitFor(() => {
          expect(socket).not.toBe(disconnected);
          expect(socket!.connect).toHaveBeenCalled();
        });
        socket!.trigger('connect_error', createAuthenticationHttpStatusError(401, 'Rejected credential'));
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(outcomes).toHaveLength(1);
      await settled;
      if (scenario === 'abort') expect(outcomes[0]).toBe(abort.signal.reason);
      else if (scenario === 'auth_failed') expect(outcomes[0]).toMatchObject({ code: 'not_authenticated', response: { status: 401 } });
      else {
        expect(outcomes[0]).toBeInstanceOf(AccountEncryptionCurrentnessUnavailableError);
        expect(outcomes[0]).toMatchObject({ retryable: true });
      }
      expect(get).not.toHaveBeenCalled();
    } finally {
      await observation.dispose();
    }
  });
});

describe('requester Account follow observation wakes', () => {
  it('reads the protected Role catalog once per observed revision', async () => {
    let socket: ApiSessionSocketStub | undefined;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: true });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    const accountId = 'protected-role-requester';
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`,
      encryption: null };
    const base = 'http://home.test';
    const entityId = buildPromptLibraryPhysicalKeyV1('role-overrides');
    let revision = 1;
    let catalogReads = 0;
    const currentness = { mode: 'plain' as const, version: 1, settingsVersion: 1, signingKeyFingerprint: null,
      contentKeyFingerprint: null, updatedAt: 1 };
    vi.spyOn(axios, 'get').mockImplementation(async (url: string, config) => {
      const path = new URL(url).pathname;
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: currentness };
      if (path === '/v2/changes') {
        const changes = revision === 2 && Number(new URL(url).searchParams.get('after')) < 1
          ? [{ cursor: 1, kind: 'account', entityId, changedAt: 2, hint: { promptLibrary: true, key: 'role-overrides', revision } }] : [];
        return { status: 200, data: { changes, nextCursor: revision - 1 } };
      }
      if (path !== PROMPT_LIBRARY_ROWS_ROUTE_V1) throw new Error(`Unexpected Role catalog read: ${path}`);
      expect(config?.headers?.Authorization).toBe(`Bearer ${credentials.token}`);
      catalogReads++;
      return { status: 200, data: { status: 'listed', rows: PromptLibraryCatalogKeyV1Schema.options.map(key => {
        const record = key === 'role-overrides' ? { key, value: { v: 1,
          overrides: { builder: { roleId: 'builder', workspaceWrites: revision === 1 ? 'allow' : 'deny' } } } }
          : emptyPromptLibraryRecordV1(key);
        return { key, revision, content: { t: 'plain', v: record } };
      }) } };
    });
    const observer = acquireRequesterAccountEncryptionCurrentness({ accountId, token: credentials.token, serverBaseUrl: base });
    const release = observer.subscribeSessionInventory(() => {});
    try {
      await vi.waitFor(() => expect(socket).toBeDefined());
      socket!.trigger('connect');
      const observed = await observer.read();
      const isCurrent = async () => observer.isCurrent(observed);
      await vi.waitFor(() => expect(observer.captureLaunchCatalogRead('skillRules')).toBeDefined());
      const operation = createInvocationSavedSecretOperationContextV1({ credentials, serverHttpBaseUrl: base, isCurrent,
        snapshot: { scopeKey: resolveAccountSettingsScopeKey(credentials), source: 'network', settings: accountSettingsParse({}),
          rawSettings: {}, settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [] },
        captureLaunchCatalogRead: observer.captureLaunchCatalogRead });
      const prepare = async () => readAdmittedRoleOverrides({ bootstrap: { savedSecretOperationContext: operation,
        isCurrent, attribution: { accountId, serverId: 'home', machineId: 'machine', installationId: 'installation' } }, startRoles: undefined, isCurrent });
      const overrides = (workspaceWrites: 'allow' | 'deny') => ({ ok: true, result: { facts: { accountId,
        overrides: { status: 'ready', overrides: { builder: { workspaceWrites } } } } } });
      await expect(prepare()).resolves.toMatchObject(overrides('allow'));
      expect(catalogReads).toBe(1);
      await expect(prepare()).resolves.toMatchObject(overrides('allow'));
      expect.soft(catalogReads, 'Home catalog GETs on the same observed revision').toBe(1);

      revision = 2;
      socket!.trigger('update', { id: 'role-change', seq: 1, createdAt: 2,
        body: { t: 'account-change', changeKinds: ['account'], entityIds: [entityId] } });
      await vi.waitFor(() => expect(observer.captureLaunchCatalogRead('skillRules')).toBeDefined());
      const before = catalogReads;
      await expect(prepare()).resolves.toMatchObject(overrides('deny'));
      await expect(prepare()).resolves.toMatchObject(overrides('deny'));
      expect(catalogReads - before, 'Home catalog GETs after the Role write and on its next prepare').toBe(1);
    } finally { release(); await observer.dispose(); }
  });

  it('does not read the change feed for a wake whose routed kinds its follow readers never consume', async () => {
    let socket: ApiSessionSocketStub | undefined;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: true });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    let cursor = 0;
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
        recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
      } };
      if (url.includes('/v2/changes')) return { status: 200, data: { changes: [], nextCursor: cursor } };
      throw new Error(`Unexpected boundary read: ${url}`);
    });
    const feedReads = () => get.mock.calls.filter(([url]) => String(url).includes('/v2/changes')).length;
    const observation = acquireRequesterAccountEncryptionCurrentness({
      accountId: 'account-follow-wakes', token: 'token-follow-wakes', serverBaseUrl: 'http://home.test',
    });
    const release = observation.subscribeConnectedAccounts(() => {});
    try {
      await vi.waitFor(() => expect(socket).toBeDefined());
      socket!.trigger('connect');
      await vi.waitFor(() => expect(feedReads()).toBeGreaterThan(0));
      await new Promise<void>(resolve => setTimeout(resolve, 10));
      const baseline = feedReads();
      // Plugin availability and Machine writes do not affect connected-account readers.
      for (let n = 0; n < 5; n += 1) {
        cursor += 1;
        socket!.trigger('update', { id: `wake-${n}`, seq: cursor, createdAt: 1,
          body: { t: 'account-change', changeKinds: [n === 4 ? 'machine' : 'pluginDomain'], entityIds: [`pluginDomain/p${n}/availability`] } });
        await new Promise<void>(resolve => setTimeout(resolve, 5));
      }
      expect(feedReads() - baseline).toBe(0);
      cursor += 1;
      socket!.trigger('update', { id: 'wake-account', seq: cursor, createdAt: 1,
        body: { t: 'account-change', changeKinds: ['account'], entityIds: ['@happier/account/connected-purposes/v1/catalog'] } });
      await vi.waitFor(() => expect(feedReads() - baseline).toBe(1));
    } finally {
      release();
      await observation.dispose();
    }
  });

  it('demands and classifies durable Machine changes for availability readers on the shared Account cursor', async () => {
    let socket: ApiSessionSocketStub | undefined;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: true });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    const changes: ChangeEntry[] = [];
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/v2/changes')) {
        const after = Number(new URL(url).searchParams.get('after') ?? 0);
        return { status: 200, data: { changes: changes.filter(change => change.cursor > after), nextCursor: changes.length } };
      }
      throw new Error(`Unexpected boundary read: ${url}`);
    });
    const feedReads = () => get.mock.calls.filter(([url]) => String(url).includes('/v2/changes')).length;
    const observation = acquireRequesterAccountEncryptionCurrentness({
      accountId: 'account-machine-assignment-wakes', token: 'token-machine-assignment-wakes', serverBaseUrl: 'http://home.test',
    });
    const machines: string[] = [];
    const release = observation.subscribeRunFollowAvailability(change => {
      if (change.kind === 'machine') machines.push(change.machineId);
    });
    let detachOwner: (() => void) | undefined;
    function publish(kind: ChangeEntry['kind'], entityId: string) {
      const cursor = changes.length + 1;
      const change = { cursor, kind, entityId, changedAt: cursor };
      changes.push(change);
      socket!.trigger('update', { id: `assignment-${cursor}`, seq: cursor, createdAt: cursor,
        body: { t: 'account-change', changeKinds: [kind], entityIds: [entityId] } });
      return change;
    }
    try {
      await vi.waitFor(() => expect(socket).toBeDefined());
      socket!.trigger('connect');
      await vi.waitFor(() => expect(feedReads()).toBe(1));
      publish('account', 'unrelated-account-write');
      await vi.waitFor(() => expect(feedReads()).toBe(2));
      publish('machine', 'collector-a');
      await vi.waitFor(() => expect(machines).toEqual(['collector-a']));
      const readsBeforeOwnedPage = feedReads();
      detachOwner = observation.attachFeedOwner();
      const after = changes.length;
      const change = publish('machine', 'collector-b');
      observation.consumeOwnedFeedPage({ after, nextCursor: change.cursor, changes: [change] });
      expect(machines).toEqual(['collector-a', 'collector-b']);
      expect(feedReads()).toBe(readsBeforeOwnedPage);
    } finally {
      release();
      detachOwner?.();
      await observation.dispose();
    }
  });

  it('applies a later Machine change across a short full Account feed page', async () => {
    let socket: ApiSessionSocketStub | undefined;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: true });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    const pages: number[] = [];
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname !== '/v2/changes') throw new Error(`Unexpected boundary read: ${url}`);
      const after = Number(parsed.searchParams.get('after') ?? 0);
      pages.push(after);
      return after === 0 ? { status: 200, data: { changes: [], nextCursor: 2, full: true } }
        : { status: 200, data: { changes: [{ cursor: 3, kind: 'machine', entityId: 'target-machine', changedAt: 3 }],
          nextCursor: 3, full: false } };
    });
    const observation = acquireRequesterAccountEncryptionCurrentness({
      accountId: 'account-full-follow-page', token: 'token-full-follow-page', serverBaseUrl: 'http://home.test',
    });
    const availability: RunFollowAvailability[] = [];
    const release = observation.subscribeRunFollowAvailability(change => { availability.push(change); });
    try {
      await vi.waitFor(() => expect(socket).toBeDefined());
      socket!.trigger('connect');
      await vi.waitFor(() => expect(availability).toEqual([{ kind: 'machine', machineId: 'target-machine' }]));
      expect(pages).toEqual([0, 2]);
    } finally {
      release();
      await observation.dispose();
    }
  });

  it('classifies the same-process feed owner pages instead of reading the feed per Session wake, and reads again without an owner', async () => {
    let socket: ApiSessionSocketStub | undefined;
    sockets.connect.mockImplementation(() => {
      socket = createApiSessionSocketStub({ connected: true });
      return { socket, transport: createSocketTransportAdapter(socket) };
    });
    let cursor = 0;
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
        recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
      } };
      if (url.includes('/v2/changes')) return { status: 200, data: { changes: [], nextCursor: cursor } };
      throw new Error(`Unexpected boundary read: ${url}`);
    });
    const feedReads = () => get.mock.calls.filter(([url]) => String(url).includes('/v2/changes')).length;
    const observation = acquireRequesterAccountEncryptionCurrentness({
      accountId: 'account-feed-owner', token: 'token-feed-owner', serverBaseUrl: 'http://home.test',
    });
    const sources: (string | null)[] = [];
    const release = observation.subscribeSessionFollowSources(sessionId => { sources.push(sessionId); });
    const detachOwner = observation.attachFeedOwner();
    try {
      await vi.waitFor(() => expect(socket).toBeDefined());
      socket!.trigger('connect');
      await vi.waitFor(() => expect(feedReads()).toBeGreaterThan(0));
      await new Promise<void>(resolve => setTimeout(resolve, 10));
      const baseline = feedReads();
      sources.length = 0;
      // Per-turn Session writes: each wakes both the Machine catch-up (the owner) and this socket.
      for (let n = 0; n < 5; n += 1) {
        const after = cursor;
        cursor += 1;
        socket!.trigger('update', { id: `wake-${n}`, seq: cursor, createdAt: 1,
          body: { t: 'account-change', changeKinds: ['session'], entityIds: ['session-turns'] } });
        observation.consumeOwnedFeedPage({ after, nextCursor: cursor,
          changes: [{ cursor, kind: 'session', entityId: 'session-turns', changedAt: 1 }] });
        await new Promise<void>(resolve => setTimeout(resolve, 5));
      }
      expect(feedReads() - baseline).toBe(0);
      // The Session change still reaches the Follow source reader through the owner's page.
      expect(sources.filter(id => id === 'session-turns')).toHaveLength(5);
      // Without an owner, the observer reads its own wakes again.
      detachOwner();
      await vi.waitFor(() => expect(feedReads() - baseline).toBe(1));
      cursor += 1;
      socket!.trigger('update', { id: 'wake-unowned', seq: cursor, createdAt: 1,
        body: { t: 'account-change', changeKinds: ['session'], entityIds: ['session-turns'] } });
      await vi.waitFor(() => expect(feedReads() - baseline).toBe(2));
    } finally {
      detachOwner();
      release();
      await observation.dispose();
    }
  });
});

it('reuses member defaults only on the exact live requester feed and retires the projection on policy or membership changes', async () => {
  const channels = new Map<string, ApiSessionSocketStub>();
  sockets.connect.mockImplementation(({ token, serverUrl }: { token: string; serverUrl: string }) => {
    const socket = createApiSessionSocketStub({ connected: true });
    channels.set(`${serverUrl}/${token}`, socket);
    return { socket, transport: createSocketTransportAdapter(socket) };
  });
  const changes: ChangeEntry[] = [];
  vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    if (url.includes('/v2/changes')) {
      const after = Number(new URL(url).searchParams.get('after') ?? 0);
      return { status: 200, data: { changes: changes.filter(change => change.cursor > after), nextCursor: changes.length } };
    }
    throw new Error(`Unexpected Home GET: ${url}`);
  });
  const scope = { accountId: 'member', token: 'requester-bearer', serverBaseUrl: 'http://home.test' };
  const attached = acquireRequesterAccountEncryptionCurrentness(scope);
  const differentBearer = acquireRequesterAccountEncryptionCurrentness({ ...scope, token: 'other-bearer' });
  const otherHome = acquireRequesterAccountEncryptionCurrentness({ ...scope, serverBaseUrl: 'http://second-home.test' });
  const stop = attached.subscribeConnectedAccounts(() => {});
  let defaults = { homeDefaults: { approvalProfileId: 'first-policy' } };
  const signedFallback = vi.fn(async () => defaults);
  try {
    await vi.waitFor(() => expect(channels.get('http://home.test/requester-bearer')).toBeDefined());
    const channel = channels.get('http://home.test/requester-bearer')!;
    channel.trigger('connect');
    await vi.waitFor(() => expect(attached.hasCurrentConnectedAccountChangesObserver()).toBe(true));
    await expect(attached.readHomeSessionDefaults('home-1', signedFallback)).resolves.toEqual(defaults);
    await expect(attached.readHomeSessionDefaults('home-1', signedFallback)).resolves.toEqual(defaults);
    expect(signedFallback).toHaveBeenCalledTimes(1);

    const otherRead = vi.fn(async () => ({ homeDefaults: null }));
    await expect(differentBearer.readHomeSessionDefaults('home-1', otherRead)).resolves.toEqual({ homeDefaults: null });
    await expect(otherHome.readHomeSessionDefaults('home-2', otherRead)).resolves.toEqual({ homeDefaults: null });
    expect(otherRead).toHaveBeenCalledTimes(2);

    const wake = (entityId: string) => {
      const cursor = changes.length + 1;
      changes.push({ cursor, kind: 'account', entityId, changedAt: cursor });
      channel.trigger('update', { id: `wake-${cursor}`, seq: cursor, createdAt: 1,
        body: { t: 'account-change', changeKinds: ['account'], entityIds: [entityId] } });
    };
    defaults = { homeDefaults: { approvalProfileId: 'updated-policy' } };
    wake('home-governance');
    await vi.waitFor(() => expect(attached.hasCurrentConnectedAccountChangesObserver()).toBe(true));
    await expect(attached.readHomeSessionDefaults('home-1', signedFallback)).resolves.toEqual(defaults);
    expect(signedFallback).toHaveBeenCalledTimes(2);
    wake('self');
    const revoked = vi.fn(async () => { throw new Error('member_revoked'); });
    await expect(attached.readHomeSessionDefaults('home-1', revoked)).rejects.toThrow('member_revoked');

    const pending = Promise.withResolvers<typeof defaults>();
    const delayedRead = vi.fn(() => pending.promise);
    const delayed = attached.readHomeSessionDefaults('home-1', delayedRead);
    const retired = expect(delayed).rejects.toBeInstanceOf(AccountEncryptionCurrentnessUnavailableError);
    await vi.waitFor(() => expect(delayedRead).toHaveBeenCalledTimes(1));
    channel.trigger('disconnect', 'transport close');
    pending.resolve(defaults);
    await retired;
  } finally {
    stop();
    await differentBearer.dispose();
    await otherHome.dispose();
    await attached.dispose();
  }
});
