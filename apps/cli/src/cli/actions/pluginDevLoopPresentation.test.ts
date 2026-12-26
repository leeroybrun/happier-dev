import { afterEach, describe, expect, it, vi } from 'vitest';

import { captureConsoleText } from '@/testkit/logger/captureOutput';

import { loadActionCliPresentation } from './commandPresentation';
import { findCompiledActionCliCommandAsync } from './compiledCommands';

async function print(path: readonly string[], payload: unknown, input: Record<string, unknown> = {}, json = false) {
  const command = await findCompiledActionCliCommandAsync([...path]);
  if (!command) throw new Error(`No command for ${path.join(' ')}`);
  const presentation = await loadActionCliPresentation(command.actionId);
  const output = captureConsoleText();
  try {
    const presented = await presentation?.presentSuccess?.(payload, { command, input, callerInput: input, json }) ?? false;
    return { presented, text: output.text() };
  } finally {
    output.restore();
  }
}

const access = (id: string, reason: string) => ({ id, capability: 'network.fetch', reason, authorizationClass: 'cooperativeService', normalizedScope: {} });

describe('plugin command presentation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prints a preview as lines a person can read and leaves --json to the canonical payload', async () => {
    const payload = {
      kind: 'plugins_install', dryRun: true, alreadyInstalled: false,
      plugin: { pluginId: 'acme.notes', title: 'Acme \u001b[31mNotes', version: '1.2.0' },
      summary: {
        contributions: [{ family: 'actions', count: 2 }, { family: 'ui.renderers', count: 1 }, { family: 'managedDependencies', count: 1 }],
        requiredHostAccess: [access('api', 'Reads your notes')],
        optionalHostAccess: [access('sync', 'Keeps notes in step')],
        managedDependencies: ['Notes engine'],
      },
    };
    const { presented, text } = await print(['plugins', 'install'], payload, { dryRun: true });
    expect(presented).toBe(true);
    expect(text).toContain('Acme Notes 1.2.0 (acme.notes)');
    expect(text).toMatch(/actions \(2\).*ui renderers \(1\)/);
    expect(text).not.toContain('managedDependencies');
    expect(text).toContain('Reads your notes');
    expect(text).toMatch(/Keeps notes in step.*optional/);
    expect(text).toContain('Notes engine');
    expect(text).toMatch(/nothing was installed/i);
    expect(text).not.toContain('{');

    expect(await print(['plugins', 'install'], payload, { dryRun: true }, true)).toEqual({ presented: false, text: '' });
  });

  it('names what an applied change did, and what is still running', async () => {
    const committed = (pendingSurfaces: string[] = []) => ({ kind: 'plugins_install', outcome: 'applied',
      change: { kind: 'committed', pluginId: 'acme.notes', desiredGeneration: 'g', appliedGeneration: 'g', pendingSurfaces } });
    expect((await print(['plugins', 'install'], committed(), { path: './notes' })).text).toMatch(/Installed acme\.notes/);
    const update = await print(['plugins', 'update'], committed(['cleanup']), { source: { kind: 'installed', pluginId: 'acme.notes' } });
    expect(update.text).toMatch(/acme\.notes is up to date/);
    expect(update.text).toMatch(/background/);
    expect((await print(['plugins', 'uninstall'], { ...committed(), pluginId: 'acme.notes' }, { pluginId: 'acme.notes' })).text)
      .toMatch(/Uninstalled acme\.notes/);
    // A shape this version doesn't know keeps the canonical output.
    expect(await print(['plugins', 'install'], { kind: 'plugins_install', change: { kind: 'later' } })).toEqual({ presented: false, text: '' });
  });

  it('says what an update newly asks for before the whole list, and what it did last', async () => {
    const summary = { contributions: [{ family: 'actions', count: 2 }], requiredHostAccess: [access('api', 'Reads your notes'), access('mail', 'Sends mail')],
      optionalHostAccess: [], managedDependencies: ['Notes engine'],
      requestInterceptors: [{ id: 'sign', origins: ['https://notes.example.test'], priority: 0 }], rawCredentialAccess: [] };
    const { text } = await print(['plugins', 'update'], { kind: 'plugins_install', outcome: 'applied',
      change: { kind: 'committed', pluginId: 'acme.notes', desiredGeneration: 'g', appliedGeneration: 'g', pendingSurfaces: [] },
      plugin: { pluginId: 'acme.notes', title: 'Acme Notes', version: '1.3.0' }, summary,
      additions: { requiredHostAccess: [access('mail', 'Sends mail')], optionalHostAccess: [], managedDependencies: ['Notes engine'],
        requestInterceptors: summary.requestInterceptors, rawCredentialAccess: [] } }, { source: { kind: 'installed', pluginId: 'acme.notes' } });
    const news = text.split('\n').filter(line => line.startsWith('New: '));
    expect(news).toHaveLength(3);
    expect(news.join()).toMatch(/Sends mail.*notes\.example\.test.*Notes engine/);
    expect(text.lastIndexOf('New: ')).toBeLessThan(text.indexOf('Reads your notes'));
    expect(text).not.toMatch(/nothing was installed/i);
    expect(text.trimEnd()).toMatch(/acme\.notes is up to date\.$/);
  });

  it('shows where to choose an Account release after a first install with Collections', async () => {
    const path = ['plugins', 'install'];
    const payload = {
      change: { kind: 'committed', pluginId: 'acme.notes', pendingSurfaces: [] },
      plugin: { pluginId: 'acme.notes', title: 'Acme Notes', version: '1.0.0' },
      summary: { contributions: [{ family: 'accountCollections', count: 1 }], requiredHostAccess: [], optionalHostAccess: [] },
    };
    const hint = 'It keeps data in your Account. Before it can save, open Settings > Plugins > Acme Notes in Happier and choose "Use for this Account".';
    expect((await print(path, { ...payload, accountReleaseSelectionNeeded: true }, { kind: 'archive' })).text.split('\n')).toContain(hint);
    expect((await print(path, payload, { kind: 'archive' })).text).not.toContain(hint);
    expect((await print(path, { ...payload, accountReleaseSelectionNeeded: true }, {}, true)).text).toBe('');
  });

  it('says how to install again what is already there', async () => {
    const { text } = await print(['plugins', 'install'], { kind: 'plugins_install', outcome: 'applied', alreadyInstalled: true, plugin: { pluginId: 'acme.notes' } }, { path: './notes' });
    expect(text).toMatch(/acme\.notes is already on this computer.*--force/);
  });

  it('lists marketplace plugins and sources, with the reason when a source cannot be read', async () => {
    const item = { sourceId: 'marketplace:team', kind: 'plugin', itemId: 'acme.notes', title: 'Acme Notes', version: '1.2.0', description: 'Notes for a team' };
    const list = await print(['plugins', 'marketplace', 'list'], { pages: [
      { sourceId: 'marketplace:team', status: { state: 'ok', fetchedAt: 1 }, items: [item], nextCursor: 'next-1' },
      { sourceId: 'marketplace:other', status: { state: 'unreachable' }, items: [], nextCursor: null },
    ] }, { kind: 'plugin' });
    expect(list.text).toMatch(/Acme Notes 1\.2\.0.*acme\.notes/);
    expect(list.text).toContain('Notes for a team');
    expect(list.text).toMatch(/marketplace:other could not be reached/);
    expect(list.text).toContain('--cursor next-1');

    const source = { id: 'marketplace:team', url: 'https://catalog.example/plugins.json', title: 'Team', format: 'happier-catalog',
      kinds: ['plugin'], enabled: false, addedAt: 1, origin: { kind: 'user' }, removable: true };
    expect((await print(['plugins', 'marketplace', 'sources', 'list'], { sources: [source] })).text)
      .toMatch(/Team \(marketplace:team\).*off[\s\S]*https:\/\/catalog\.example\/plugins\.json/);
    expect((await print(['plugins', 'marketplace', 'sources', 'remove'], { removed: true }, { sourceId: 'marketplace:team' })).text)
      .toContain('Removed marketplace:team');
  });
});
