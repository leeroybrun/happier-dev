// @vitest-environment jsdom

import { act, useSyncExternalStore } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { computeSha256HexDigest, PluginError } from '@happier-dev/plugin-sdk';
import { createDatabaseDescriptorV1Fixture } from '@happier-dev/database-protocol/testing/v1';
import { projectNativeJsonValueForTransport } from '@happier-dev/plugin-sdk/protocol';
import { createPluginUiActionControlTestHost, createPluginUiTestkit, createSurfaceContextFixture } from '@happier-dev/plugin-sdk/testing';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { PluginUiHostPresentationScope, PluginUiSurfaceNoticeContext } from '@happier-dev/plugin-ui/advanced';
import { projectHappierUiEnvironment } from '@happier-dev/plugin-ui/environment';
import { renderSurface as renderPage } from './WorkbenchPage.js';
import { WORKBENCH_PAGE_VIEW_ID } from './views.js';
import { decodeWorkbenchSubPath, encodeWorkbenchRootSubPath } from './subPath.js';
import { mintOneTimeConnectionId } from '../../targetIdentity.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const target = { kind: 'connection', ownerAccountId: 'owner-account', connectionId: 'saved-sqlite' } as const;
const display = { engine: 'sqlite', label: 'Billing keeper', origin: 'Saved Secret' };
const connected = { ...createDatabaseDescriptorV1Fixture(), engine: 'sqlite' as const, label: display.label, target,
  access: { canRead: true, canWrite: false } };
const text = JSON.stringify({ descriptor: connected, ownWriteRevision: 0, relationRevisions: [] });
const digest = `sha256:${computeSha256HexDigest(text)}`;

/** Only a described database's rail offers its saved queries; the unreached rail and the loading line never do. */
const READY_ONLY = 'Saved queries';

/** The line the App offers a surface whose Machine went offline; the page that names its Machine says it instead. */
const HOST_OFFLINE_LINE = 'Offline · nothing cached yet';
const hostOfflineNotice = { sentence: HOST_OFFLINE_LINE, claim: () => () => {} };

async function settledText(expected: string, rounds = 40) {
  for (let index = 0; index < rounds; index += 1) {
    if (document.body.textContent?.includes(expected)) return true;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  }
  return false;
}

async function openSavedConnection(handlers: Record<string, unknown>, subPath = encodeWorkbenchRootSubPath(target, display),
  offlineMachine?: string, isMachineOffline = (machineId: string | undefined) => machineId === offlineMachine) {
  return createPluginUiTestkit({
    identity: { instanceId: 'saved-connection', mountNonce: 'saved-connection' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' },
    surface: offlineMachine === undefined ? renderPage
      : context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        databaseWorkbench: { useActivityMachineOffline: (_serverId, machineId) => isMachineOffline(machineId),
          activityResource: () => { throw new Error('No database is open'); }, lastLook: () => { throw new Error('No database is open'); } },
      }}><PluginUiSurfaceNoticeContext.Provider value={offlineMachine === 'studio' ? hostOfflineNotice : null}>{renderPage(context)}</PluginUiSurfaceNoticeContext.Provider></PluginUiHostPresentationScope>,
    // The host hands the plugin the address after its `~run-on/<server>/<machine>/<installation>` qualifier.
    subPath,
    surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: {
      deviceState: () => ({ status: 'ready' as const, value: null }),
      notify: () => {},
      setUnsavedChanges: async () => {},
      ...handlers,
    },
  });
}

// A saved connection whose daemon plugin service refuses its read leaves loading with that refusal, never an endless
// skeleton. A refused watch is covered beside the rail in workbenchSurfaces.test.tsx.
describe.each(['plugin_service_unavailable', 'plugin_account_census_failed'] as const)('a saved connection refused with %s', code => {
  it('presents the refusal when the watch is admitted and its read is refused', async () => {
    const page = await openSavedConnection({
      watchResource: async () => ({ digest }),
      readResource: async () => { throw new PluginError({ code, retryable: true }); },
      executeAction: async () => { throw new PluginError({ code, retryable: true }); },
    });
    try {
      expect(await page.findByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(document.body.textContent).toContain(display.label);
      // The unreached state beside the rail, not a described database whose later reads failed.
      expect(document.body.textContent).not.toContain(READY_ONLY);
    } finally { await page.dispose(); }
  });
});

// A Machine push while the database is being described keeps that one describe: the page reaches the database instead
// of restarting its read on every push.
it('keeps one describe across Machine pushes and reaches the database', async () => {
  let admit!: () => void;
  const admitted = new Promise<void>(resolve => { admit = resolve; });
  const watchResource = vi.fn(async () => { await admitted; return { digest }; });
  const readResource = vi.fn(async () => ({ contentType: 'application/json', digest, bytes: new TextEncoder().encode(text) }));
  const page = await openSavedConnection({ watchResource, readResource,
    executeAction: async () => { throw new Error('The admitted demand describes this database'); } });
  try {
    const surface = page.context.surface;
    for (const machineExecutionReady of [false, true, false, true]) {
      await page.updateSurface({ ...surface, machineConnectionPending: !machineExecutionReady, machineExecutionReady });
    }
    await page.updateSurface({ ...surface, machineConnectionPending: false, machineExecutionReady: true });
    admit();
    expect(await settledText(READY_ONLY)).toBe(true);
    expect(watchResource).toHaveBeenCalledTimes(1);
  } finally { await page.dispose(); }
});

// A database reached through an offline Machine names both, once. A refusal while the Machine is reachable stays a refusal:
// the page never calls a Machine offline because its database could not be opened.
it.each(['studio', 'another-machine'])('names the Machine only when it is the offline one (%s offline)', async offline => {
  const worktree = { kind: 'worktree', accountId: 'owner-account', installationId: 'install', projectKey: 'billing',
    workspace: { serverId: 'home', machineId: 'studio', workspaceId: 'billing-main', rootPath: '/code/billing' },
    source: { kind: 'sqlite_file', path: '/code/billing/data/billing.sqlite' } } as const;
  const refuse = async () => { throw new PluginError({ code: 'machine_unavailable', retryable: true }); };
  const page = await openSavedConnection({ watchResource: refuse, readResource: refuse, executeAction: refuse,
    readMachineDisplayName: async () => ({ status: 'ready' as const, displayName: 'Studio Mac' }) },
  encodeWorkbenchRootSubPath(worktree), offline);
  try {
    expect(await page.findByRole('button', { name: 'Try again' })).toBeTruthy();
    const named = await settledText('Studio Mac is offline');
    const text = document.body.textContent ?? '';
    expect(named).toBe(offline === 'studio');
    expect(text.split(' is offline')).toHaveLength(offline === 'studio' ? 2 : 1);
    expect(text.includes('billing.sqlite is reached through this Machine')).toBe(offline === 'studio');
    expect(text).not.toContain(HOST_OFFLINE_LINE);
    // The rail names the file the address points at either way.
    expect(text).toContain('billing.sqlite');
    expect(text).not.toContain('This database');
  } finally { await page.dispose(); }
});

// Nobody has to press Try again on an open page once its computer is back.
it('reads again by itself when the Machine of an open database returns', async () => {
  const { machineId } = connected.placement;
  let offline = true;
  const listeners = new Set<() => void>();
  const page = await openSavedConnection({ watchResource: async () => ({ digest }),
    readResource: async () => ({ contentType: 'application/json', digest, bytes: new TextEncoder().encode(text) }),
    executeAction: async ({ input }: { input: { operation?: string } }) => {
      if (offline) throw new PluginError({ code: 'machine_offline', retryable: true });
      if (input.operation === 'schemas.list') {
        return { ok: true, operation: 'schemas.list', schemas: [{ name: 'ledger' }], completeness: { complete: true } };
      }
      return { ok: true, operation: 'relations.list', relations: [], completeness: { complete: true } };
    } }, undefined, machineId, selected => {
    const isOffline = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => offline);
    return isOffline && selected === machineId;
  });
  try {
    expect(await settledText('Try again')).toBe(true);
    expect(document.body.textContent).not.toContain('ledger');
    await act(async () => { offline = false; for (const listener of [...listeners]) listener(); });
    expect(await settledText('ledger')).toBe(true);
  } finally { await page.dispose(); }
});

it('opens a database by itself when its Machine returns after the page was opened without it', async () => {
  let offline = true;
  const page = await openSavedConnection({
    watchResource: async () => {
      if (offline) throw new PluginError({ code: 'machine_offline', retryable: true });
      return { digest };
    },
    readResource: async () => ({ contentType: 'application/json', digest, bytes: new TextEncoder().encode(text) }),
    executeAction: async () => { throw new PluginError({ code: 'machine_offline', retryable: true }); } });
  try {
    const surface = page.context.surface;
    await page.updateSurface({ ...surface, machineConnectionPending: false, machineExecutionReady: false });
    expect(await settledText('Try again')).toBe(true);
    expect(document.body.textContent).not.toContain(READY_ONLY);
    offline = false;
    await page.updateSurface({ ...surface, machineConnectionPending: false, machineExecutionReady: true });
    expect(await settledText(READY_ONLY)).toBe(true);
  } finally { await page.dispose(); }
});

it('names a missing checkout file itself and lets the person pick a SQLite file again', async () => {
  const missing = { kind: 'worktree', accountId: 'owner-account', installationId: 'install', projectKey: 'billing',
    workspace: { serverId: 'home', machineId: 'studio', workspaceId: 'billing-main', rootPath: '/code/billing' },
    source: { kind: 'sqlite_file', path: 'old.sqlite' } } as const;
  // The refusal can arrive with its code only; the page still says what happened.
  const refuse = async () => { throw new PluginError({ code: 'database_target_unavailable', message: 'Something went wrong' }); };
  const replacement = { ...missing, source: { ...missing.source, path: 'replacement.sqlite' } };
  const control = createPluginUiActionControlTestHost(async ({ input }) => {
    expect(input).toMatchObject({ operation: 'describe', target: replacement });
    return { ok: true, result: projectNativeJsonValueForTransport({ ok: true, operation: 'describe',
      descriptor: { ...connected, target: replacement, label: 'replacement.sqlite',
        placement: { ...connected.placement, serverId: 'home', machineId: 'studio', installationId: 'install' } } }) };
  });
  const opened = vi.fn();
  const page = await openSavedConnection({ watchResource: refuse, readResource: refuse, executeAction: refuse,
    actionControl: control.handler, openSurface: opened }, encodeWorkbenchRootSubPath(missing));
  try {
    expect(await page.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.body.textContent).toContain('This SQLite file can’t be opened');
    expect(document.body.textContent).toContain('It may have been moved, renamed or deleted.');
    expect(document.body.textContent).not.toContain('Something went wrong');
    const field = document.querySelector<HTMLInputElement>('input[aria-label="SQLite file path"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'replacement.sqlite');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => control.press('Open SQLite file'));
    expect(opened).toHaveBeenCalledOnce();
    const subPath = opened.mock.calls[0]![0].subPath;
    const prefix = '~run-on/home/studio/install/';
    expect(subPath.startsWith(prefix)).toBe(true);
    expect(decodeWorkbenchSubPath(subPath.slice(prefix.length)).target).toEqual(replacement);
  } finally { await page.dispose(); }
});

// A database opened once keeps no address, so a reload can't reach it again: the page says so instead of blaming the
// database, and offers no retry that can only fail.
it('says a database opened once has to be connected again', async () => {
  const calls = vi.fn(async () => { throw new Error('There is no address to send'); });
  const page = await openSavedConnection({ watchResource: calls, readResource: calls, executeAction: calls },
    encodeWorkbenchRootSubPath({ ...target, connectionId: mintOneTimeConnectionId() }));
  try {
    expect(await settledText('Connect this database again')).toBe(true);
    expect(document.body.textContent).not.toContain('isn’t answering');
    expect(await page.queryByRole('button', { name: 'Try again' })).toBeUndefined();
  } finally { await page.dispose(); }
});
