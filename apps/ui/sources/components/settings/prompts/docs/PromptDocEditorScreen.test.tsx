import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen, flushHookEffects, teamCapabilitiesFixture, teamSummaryFixture } from '@/dev/testkit';
import { createPlainArtifactHomeFixture, projectArtifactBoundaryReadRow } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createLockedArtifactHttpHandler } from '@/dev/testkit/harness/lockedArtifactBoundary';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { createPromptLibraryCatalogBoundary } from '@/dev/testkit/harness/promptLibraryCatalogBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createPromptDoc } from '@/sync/ops/promptLibrary/promptDocs';
import { resetPromptLibraryCatalogEngineForTests } from '@/sync/engine/settings/promptLibraryCatalogEngine';
import { beginPromptLibraryCatalogRowsLoad, getPromptLibraryCatalogValue, resetPromptLibraryCatalogSnapshotsForTests } from '@/sync/store/settings/promptLibraryCatalogSnapshot';
import { sealArtifactPrivateRevisionMetadata } from '@/sync/domains/artifacts/accountArtifactEnvelope';
import { storage } from '@/sync/domains/state/storage';
import { decodePlainArtifactStoredContent, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { Modal } from '@/modal';
import { Item } from '@/components/ui/lists/Item';
import type { ActionInputForm } from '@/components/plugins/actions/actionInputForm';
import { ARTIFACT_FOLDER_SET_ACTION_ID_V1 } from '@happier-dev/protocol/prompts/library/artifactFolderActionIdsV1';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { ArtifactOwnerV1Schema } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol';
import type { PromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { PromptDocEditorScreen } from './PromptDocEditorScreen';
import { PageHeaderMenu, type PageHeaderMenuAction } from '@/components/ui/layout/PageHeaderEntityParts';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { MarkdownCodeEditorField } from '@/components/ui/markdown/editor/MarkdownCodeEditorField';
const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), preventRemove: false }));
const modal = vi.hoisted(() => ({ alert: vi.fn() }));

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock();
});
vi.mock('react-native-unistyles', async () => {
  const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
  return createUnistylesMock();
});
vi.mock('expo-router', async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  return createExpoRouterMock({ router: navigation, navigation: { canGoBack: () => false } }).module;
});
vi.mock('@/text', async () => {
  const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
  return createTextModuleMock({ translate: (key, params) =>
    key === 'shareSheet.documents.shareTitle' ? `Share ${String(params?.name)}` : key });
});
vi.mock('@/modal', async () => {
  const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
  return createModalModuleMock({ confirmResult: true, spies: { alert: modal.alert } }).module;
});
// Native navigation interception is external to the editor's draft/save owner.
vi.mock('expo-router/build/react-navigation/native/index', async importOriginal => ({
  ...await importOriginal<typeof import('expo-router/build/react-navigation/native/index')>(),
  ...(await import('@/dev/testkit/mocks/reactNavigation')).createReactNavigationNativeMock(),
  usePreventRemove: (prevent: boolean) => { navigation.preventRemove = prevent; },
}));

vi.mock('@/components/ui/popover', async importOriginal =>
    (await import('@/dev/testkit/mocks/popover')).createInlinePopoverModuleMock(importOriginal));

let fixture: Awaited<ReturnType<typeof createPlainArtifactHomeFixture>> | undefined;
let catalog = createPromptLibraryCatalogBoundary();
// The browser-hosted Monaco adapter is a platform boundary. With no installed
// Monaco API it uses its real text-input fallback; draft/save logic stays real.
// The editor's draft, guard and save logic is driven through the raw source boundary: the person's own
// "Markdown opens as: Raw" preference selects it (Markdown opens in Rich by default).
beforeEach(async () => { await loadSyncSingletonForTests(); storage.setState((state) => ({ settings: { ...state.settings, markdownDefaultEditMode: 'raw' } })); vi.stubGlobal('window', {}); navigation.push.mockClear(); navigation.replace.mockClear(); navigation.back.mockClear(); navigation.preventRemove = false; modal.alert.mockClear(); });
afterEach(async () => {
  resetPromptLibraryCatalogEngineForTests();
  resetPromptLibraryCatalogSnapshotsForTests();
  await fixture?.dispose(); fixture = undefined; vi.unstubAllGlobals();
});

async function home(records: readonly PromptLibraryRecordV1[] = []) {
  catalog = createPromptLibraryCatalogBoundary({ records });
  fixture = await createPlainArtifactHomeFixture('https://reviewed-prompt-editor.test', { handleRequest: catalog.handle });
  return fixture;
}

function folderItem(screen: Awaited<ReturnType<typeof renderScreen>>) {
  return screen.findAllByType(Item).find(item => item.props.testID === 'promptDoc.folderName');
}

async function pickFolder(screen: Awaited<ReturnType<typeof renderScreen>>, folderId: string | null) {
  const picker = vi.mocked(Modal.show).mockClear();
  await screen.pressByTestIdAsync('promptDoc.folderName');
  const config = picker.mock.calls.at(-1)?.[0];
  expect(config?.props).toMatchObject({ actionId: ARTIFACT_FOLDER_SET_ACTION_ID_V1 });
  const form = (config!.props as { form: ActionInputForm }).form;
  await act(async () => {
    form.replaceInput({ ...form.getInput(), folderId });
    await form.submit();
  });
}

describe('PromptDocEditorScreen', () => {
  it('creates one Team Prompt Document with the selected owner and preserves its content on copy', async () => {
    const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team',
      capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
    fixture = await createPlainArtifactHomeFixture('https://team-doc-editor.test', {
      serverFeatures: createRootLayoutFeaturesResponse({ features: { teams: { enabled: true } } }),
      handleRequest: async (path, init) => {
        if (path === '/v1/teams/list') return Response.json({ items: [team], nextCursor: null });
        if (path !== '/v1/artifacts' || init?.method !== 'POST' || typeof init.body !== 'string') return catalog.handle(path, init);
        const owner = ArtifactOwnerV1Schema.safeParse(JSON.parse(init.body).owner);
        if (!owner.success || owner.data.kind !== 'team') return null;
        const response = await fixture!.boundary.handle(path, init);
        if (!response?.ok) return response ?? null;
        const { id } = await response.json() as { id: string };
        const { ownerAccountId: _ownerAccountId, ...stored } = fixture!.boundary.read(id)!;
        const row = { ...stored, owner: owner.data, ownerDisplayName: team.name, sharedTeamIds: [team.id],
          sharedWithTeamScope: 'team' as const, canManageGrants: true, canDelete: true, access: 'admin' as const };
        fixture!.boundary.replaceStoredRow(row);
        fixture!.boundary.seedAccountGrant(id, 'artifact-account', 'admin');
        return Response.json({ ...projectArtifactBoundaryReadRow(row), created: true });
      },
    });
    const f = fixture;
    const draft = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    await vi.waitFor(() => expect(draft.findByTestId('promptDoc.title')?.props.editable).toBe(true));
    await act(async () => {
      draft.changeTextByTestId('promptDoc.title', 'Release instructions');
      draft.findAllByType('TextInput').find(node => node.props.multiline === true)?.props.onChangeText('# Release checklist');
    });
    await draft.pressByTestIdAsync('promptDoc.owner.trigger');
    const teamOption = 'promptDoc.owner:' + team.id;
    await vi.waitFor(() => expect(draft.findHostByTestId(teamOption)).not.toBeNull());
    await draft.pressByTestIdAsync(teamOption);
    await vi.waitFor(() => {
      const field = draft.findHostByTestId('promptDoc.owner.trigger');
      expect(field?.props.accessibilityLabel ?? field?.props['aria-label']).toContain(team.name);
    });
    await draft.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(() => expect(f.boundary.list()).toHaveLength(1));
    const [created] = f.boundary.list();
    expect(created?.owner).toEqual({ kind: 'team', teamId: team.id });
    // The Home lets this person share it, so its own page offers Share as the Artifacts list does.
    const saved = await renderScreen(<PromptDocEditorScreen artifactId={created!.id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(saved.findByTestId('promptDoc.title')?.props.value).toBe('Release instructions'); });
    expect((saved.findByType(PageHeaderMenu).props.actions as readonly PageHeaderMenuAction[]).map(action => action.id)).toContain('share');
    await saved.unmount();
    expect(JSON.parse(f.boundary.readPlainBody(created!.id)!).markdown).toBe('# Release checklist');
    await draft.unmount();

    const opened = await renderScreen(<PromptDocEditorScreen artifactId={created!.id} />);
    const action = await vi.waitFor(() => {
      const menu = opened.tree.findAllByType(PageHeaderMenu)
        .find(node => node.props.testID === 'promptDoc.header.menu');
      const entry = menu?.props.actions.find((item: PageHeaderMenuAction) => item.id === 'copyTo');
      expect(entry).toBeDefined();
      return entry!;
    });
    await act(async () => { await action.onSelect(); });
    const sheet = vi.mocked(Modal.show).mock.lastCall?.[0];
    expect(sheet?.chrome?.testID).toBe('artifact-copy-destination');
    if (!sheet?.component) throw new Error('Expected the Copy to sheet');
    const copy = await renderScreen(React.createElement(sheet.component, { ...sheet.props, onClose: () => {} }));
    await copy.pressByTestIdAsync('artifact-copy-destination:yours');
    await copy.pressByTestIdAsync('artifact-copy-destination.copy');
    await vi.waitFor(() => expect(f.boundary.list()).toHaveLength(2));
    expect(f.boundary.read(created!.id)?.bodyVersion).toBe(1);
    expect(f.requests.filter(request => request.method === 'POST' && request.path === '/v1/artifacts')).toHaveLength(2);
    const personal = f.boundary.list().find(row => row.id !== created!.id);
    expect(personal?.ownerAccountId).toBe('artifact-account');
    expect(JSON.parse(f.boundary.readPlainBody(personal!.id)!).markdown)
      .toBe(JSON.parse(f.boundary.readPlainBody(created!.id)!).markdown);
  });

  it('places a Prompt in the folder selected through the Artifact picker when the document is saved', async () => {
    const f = await home([{ key: 'folders', value: { v: 1, folders: [{ id: 'ops', name: 'Ops' }] } }]);
    const id = await createPromptDoc({ title: 'Saved instructions', markdown: 'Keep this content.' });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    try {
      await vi.waitFor(() => expect(screen.findByTestId('promptDoc.tags')?.props.editable).toBe(true));
      const before = catalog.read('folders');
      await pickFolder(screen, 'ops');
      expect(catalog.read('folders')).toEqual(before);
      expect(folderItem(screen)?.props.detail).toBe('Ops');
      await screen.pressByTestIdAsync('promptDoc.save');
      expect(catalog.read('folders')).toMatchObject({ value: { artifactHeadersById: { [id]: { folderId: 'ops' } } } });
    } finally { await screen.unmount(); }
  });

  it('explains a refused save and retains the unsaved prompt', async () => {
    const f = await home();
    storage.setState(state => ({ settings: { ...state.settings,
      actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1, actions: { 'prompt_doc.create': { disabledSurfaces: ['ui'] } } }),
    } }));
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    try {
      await vi.waitFor(() => expect(screen.findByTestId('promptDoc.title')?.props.editable).toBe(true));
      await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Unsaved instructions'); });
      await screen.pressByTestIdAsync('promptDoc.save');
      expect(modal.alert).toHaveBeenCalledWith('common.error', 'actionConfirmations.turnedOffUnnamedMessage');
      expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Unsaved instructions');
      expect(f.boundary.list()).toHaveLength(0);
      expect(navigation.replace).not.toHaveBeenCalled();
    } finally { await screen.unmount(); }
  });

  it('shows a failed document read and retries instead of presenting an editable blank document', async () => {
    let refusedArtifactId: string | null = null;
    let readRefused = false;
    catalog = createPromptLibraryCatalogBoundary();
    fixture = await createPlainArtifactHomeFixture('https://prompt-doc-read-failure.test', {
      handleRequest: async (path, init) => {
        if (refusedArtifactId && path === `/v1/artifacts/${refusedArtifactId}` && (init?.method ?? 'GET') === 'GET') {
          readRefused = true;
          return Response.json({ error: 'unavailable' }, { status: 503 });
        }
        return catalog.handle(path, init);
      },
    });
    const id = await createPromptDoc({ title: 'Saved instructions', markdown: 'Keep this content.' });
    refusedArtifactId = id;
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(() => expect(readRefused).toBe(true));
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.readFailed')).not.toBeNull());
    expect(screen.findByTestId('promptDoc.title')).toBeNull();
    expect(screen.findByTestId('promptDoc.editor')).toBeNull();
    expect(screen.findByTestId('promptDoc.save')?.props.disabled).toBe(true);
    refusedArtifactId = null;
    await act(async () => { screen.findByType(SurfaceStateCard).props.action.onPress(); });
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Saved instructions'));
    expect(screen.findByType(MarkdownCodeEditorField).props.value).toBe('Keep this content.');
    expect(screen.findByTestId('promptDoc.readFailed')).toBeNull();
  });

  it('says why an Account with Home-managed storage cannot open a Team document, and opens it when the Home serves it', async () => {
    let locked: ReturnType<typeof createLockedArtifactHttpHandler> | null = null;
    catalog = createPromptLibraryCatalogBoundary();
    fixture = await createPlainArtifactHomeFixture('https://prompt-doc-waiting-for-key.test', {
      handleRequest: async (path, init) => locked?.handle(path, init) ?? catalog.handle(path, init),
    });
    const id = await createPromptDoc({ title: 'Team instructions', markdown: 'Say hello.' });
    locked = createLockedArtifactHttpHandler({ id, kindHint: 'prompt_doc.v2' });
    const { reads } = locked;
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.readFailed')).not.toBeNull());
    expect(screen.getTextContent()).toContain('artifacts.browser.locked.plainTitle');
    expect(screen.getTextContent()).toContain('artifacts.browser.locked.plainBody');
    expect(screen.getTextContent()).not.toContain('artifacts.browser.loadFailedBody');
    expect(screen.getTextContent()).not.toContain('promptLibrary.untitledPrompt');
    // A change that brings no key reads once more and settles on the same words.
    const change = () => act(async () => publishHomeAccountChange(fixture!.home.id, [id], { changeKinds: ['artifact'] }));
    const before = reads();
    await change();
    await vi.waitFor(() => expect(reads()).toBeGreaterThan(before));
    await vi.waitFor(() => expect(screen.getTextContent()).toContain('artifacts.browser.locked.plainTitle'));
    await flushHookEffects();
    const settled = reads();
    await flushHookEffects();
    expect(reads()).toBe(settled);

    locked = null;
    await change();
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Team instructions'));
    expect(screen.findByType(MarkdownCodeEditorField).props.value).toBe('Say hello.');
    expect(screen.findByTestId('promptDoc.readFailed')).toBeNull();
  });

  it('says a deleted or unshared document was not found, without an editor or a retry', async () => {
    await home();
    const screen = await renderScreen(<PromptDocEditorScreen artifactId="gone-document" />);
    await vi.waitFor(() => expect(screen.getTextContent()).toContain('artifacts.notFoundReason'));
    expect(screen.findByTestId('promptDoc.readFailed')).toBeNull();
    expect(screen.findByTestId('promptDoc.save')).toBeNull();
    expect(screen.findByTestId('promptDoc.title')).toBeNull();
  });

  it('opens a new empty document without a read error', async () => {
    await home();
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.title')?.props.editable).toBe(true));
    expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('');
    expect(screen.findByType(MarkdownCodeEditorField).props.value).toBe('');
    expect(screen.findByTestId('promptDoc.readFailed')).toBeNull();
  });

  it('shares the saved prompt from its own page', async () => {
    await home();
    const id = await createPromptDoc({ title: 'Release review', markdown: 'Review the release.' });
    const show = vi.spyOn(Modal, 'show').mockReturnValue('share');
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Release review'); });
    try {
      const share = (screen.findByType(PageHeaderMenu).props.actions as readonly PageHeaderMenuAction[]).find(action => action.id === 'share');
      await act(async () => { await share?.onSelect(); });
      expect(show).toHaveBeenCalledWith(expect.objectContaining({ chrome: expect.objectContaining({ title: 'Share Release review' }),
        props: expect.objectContaining({ artifactId: id, kind: 'prompt_doc.v2' }) }));
    } finally { show.mockRestore(); await screen.unmount(); }
  });

  it('exports the saved Markdown through the editor menu without changing its unsaved draft', async () => {
    const f = await home();
    const markdown = '# Saved instructions\n\nReview the change.\n';
    const id = await createPromptDoc({ title: 'Review instructions', markdown });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Review instructions'); });
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Unsaved title'); });
    const blobs: Blob[] = [];
    const downloaded: string[] = [];
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:prompt'; });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', { body: { appendChild() {} }, createElement: () => {
      const anchor = { download: '', style: {}, remove() {}, click() { downloaded.push(anchor.download); } };
      return anchor;
    } });
    try {
      const menu = screen.findByType(PageHeaderMenu).props.actions as readonly PageHeaderMenuAction[];
      const exportAction = menu.find(action => action.id === 'export');
      expect(exportAction).toBeDefined();
      await act(async () => { await exportAction!.onSelect(); });
      expect(downloaded).toEqual(['Review instructions.md']);
      expect(await blobs[0]?.text()).toBe(markdown);
      expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Unsaved title');
      expect(f.boundary.list()).toHaveLength(1);
      expect(modal.alert).not.toHaveBeenCalled();
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });
  it.each(['unavailable', 'stale'] as const)('saves a new unfiled document with a %s folder catalog', async state => {
    const f = state === 'stale' ? await home() : await createPlainArtifactHomeFixture('https://prompt-editor-folder-outage.test', {
      handleRequest: async (path, init) => path.startsWith('/v1/account/entity-rows/prompt-library')
        ? Response.json({ error: 'unavailable' }, { status: 503 }) : catalog.handle(path, init),
    });
    fixture = f;
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.title')?.props.editable).toBe(true));
    if (state === 'stale') {
      await vi.waitFor(() => expect(folderItem(screen)?.props.disabled).toBe(false));
      await act(async () => {
        screen.changeTextByTestId('promptDoc.tags', ', ');
        beginPromptLibraryCatalogRowsLoad(storage.getState().profileScope!, ['folders']);
      });
    } else {
      await vi.waitFor(() => expect(getPromptLibraryCatalogValue(storage.getState().profileScope, 'folders').status).toBe('unavailable'));
    }
    expect(folderItem(screen)?.props.disabled).toBe(true);
    expect(screen.findByTestId('promptDoc.tags')?.props.editable).toBe(false);
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Unfiled draft'); });
    expect(screen.findByTestId('promptDoc.save')?.props.disabled).toBe(false);
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(() => expect(f.boundary.list()).toHaveLength(1));
    expect(JSON.parse(f.boundary.readPlainBody(f.boundary.list()[0].id)!)).toMatchObject({ markdown: '' });
    expect(navigation.replace).toHaveBeenCalled();
    expect(modal.alert).not.toHaveBeenCalled();
  });

  it.each(['folderName', 'tags'] as const)('visibly refuses a retained %s draft while its catalog is stale', async field => {
    const f = await home([{ key: 'folders', value: { v: 1, folders: [{ id: 'ops', name: 'Keep placement' }] } }]);
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    await vi.waitFor(() => expect(screen.findByTestId('promptDoc.tags')?.props.editable).toBe(true));
    if (field === 'folderName') await pickFolder(screen, 'ops');
    await act(async () => {
      screen.changeTextByTestId('promptDoc.title', 'Placed draft');
      if (field === 'tags') screen.changeTextByTestId('promptDoc.tags', 'Keep placement');
      beginPromptLibraryCatalogRowsLoad(storage.getState().profileScope!, ['folders']);
    });
    expect(folderItem(screen)?.props.disabled).toBe(true);
    expect(screen.findByTestId('promptDoc.tags')?.props.editable).toBe(false);
    await screen.pressByTestIdAsync('promptDoc.save');
    expect(modal.alert).toHaveBeenCalledWith('common.error', 'promptLibrary.saveError');
    expect(f.boundary.list()).toHaveLength(0);
    expect(field === 'folderName' ? folderItem(screen)?.props.detail : screen.findByTestId('promptDoc.tags')?.props.value).toBe('Keep placement');
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it.each([false, true])('preserves existing placement during refresh when its clearing draft is %s', async clearPlacement => {
    const f = await home([{ key: 'folders', value: { v: 1, folders: [{ id: 'ops', name: 'Ops' }] } }]);
    const id = await createPromptDoc({ title: 'Filed prompt', markdown: 'Saved content', folderId: 'ops' });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(() => expect(folderItem(screen)?.props.detail).toBe('Ops'));
    if (clearPlacement) await pickFolder(screen, null);
    await act(async () => {
      if (!clearPlacement) screen.changeTextByTestId('promptDoc.title', 'Content-only edit');
      beginPromptLibraryCatalogRowsLoad(storage.getState().profileScope!, ['folders']);
    });
    await screen.pressByTestIdAsync('promptDoc.save');
    if (clearPlacement) {
      expect(modal.alert).toHaveBeenCalledWith('common.error', 'promptLibrary.saveError');
      expect(folderItem(screen)?.props.detail).toBe('promptLibrary.surface.noFolder');
    } else {
      expect(modal.alert).not.toHaveBeenCalled();
      expect(decodePlainArtifactStoredContent(f.boundary.read(id)!.header)).toMatchObject({ title: 'Content-only edit' });
    }
    expect(catalog.read('folders')).toMatchObject({ value: { artifactHeadersById: { [id]: { folderId: 'ops' } } } });
    expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Saved content' });
  });

  it('refuses an unconfirmed editor snapshot while preserving the prompt draft and saved bytes', async () => {
    const f = await home();
    const id = await createPromptDoc({ title: 'Instructions', markdown: 'Saved markdown' });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Instructions'); });
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Draft title'); });
    const { MarkdownCodeEditorField } = await import('@/components/ui/markdown/editor/MarkdownCodeEditorField');
    const handle = screen.findByType(MarkdownCodeEditorField).props.editorRef.current;
    const flush = vi.spyOn(handle, 'flushPendingChange').mockRejectedValueOnce(new Error('snapshot_unconfirmed'));
    try {
      await screen.pressByTestIdAsync('promptDoc.save');
      expect(modal.alert).toHaveBeenCalledWith('common.error', 'promptLibrary.saveError');
      expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Draft title');
      expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Saved markdown' });
      expect(navigation.replace).not.toHaveBeenCalled();
      expect(navigation.back).not.toHaveBeenCalled();
    } finally { flush.mockRestore(); await screen.unmount(); }
  });

  it('creates a real new draft and opens its saved document without an unsaved-navigation decision', async () => {
    const f = await home();
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={null} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.editable).toBe(true); });
    expect(screen.findByTestId('promptDoc.editor')).toBeTruthy();
    expect(screen.findByTestId('promptDoc.folderName')).toBeTruthy();
    expect(screen.findByTestId('promptDoc.tags')).toBeTruthy();
    expect(screen.findAllByTestId('promptDoc.manageExternalAssets')).toHaveLength(0);
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Fresh'); });
    expect(navigation.preventRemove).toBe(true);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.save')?.props.disabled).toBe(false); });
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(async () => { await flushHookEffects(); expect(f.boundary.list()).toHaveLength(1); });
    const saved = f.boundary.list().find(row => JSON.parse(f.boundary.readPlainBody(row.id) ?? '{}').markdown === '');
    expect(saved).toBeDefined();
    await vi.waitFor(async () => { await flushHookEffects(); expect(navigation.replace).toHaveBeenCalledWith(`/settings/prompts/docs/${saved!.id}?serverId=${encodeURIComponent(f.home.id)}`); });
    expect(navigation.back).not.toHaveBeenCalled();
    expect(navigation.preventRemove).toBe(false);
  });

  it('keeps retired export receipts unexposed and preserves every dirty field when the folder row refreshes', async () => {
    const f = await home([{ key: 'folders', value: { v: 1, folders: [{ id: 'ops', name: 'Ops' }, { id: 'draft', name: 'Draft folder' }] } }]);
    const id = await createPromptDoc({ title: 'Organized', markdown: 'Original', folderId: 'ops', tags: ['alpha', 'beta'] });
    const { writePromptLibraryRecord } = await import('@/sync/api/account/apiPromptLibraryCatalog');
    const { storage } = await import('@/sync/domains/state/storage');
    const scope = storage.getState().profileScope!;
    await writePromptLibraryRecord(scope, { expectedRevision: catalog.revision('external-links'), record: { key: 'external-links', value: { v: 1, links: [{
      id: 'link', artifactId: id, assetTypeId: 'claude.command', machineId: 'machine-1', scope: 'user', workspacePath: null,
      externalRef: { relativePath: 'review/code.md' }, lastExternalDigest: 'digest',
    }] } } });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(folderItem(screen)?.props.detail).toBe('Ops'); });
    expect(screen.findByTestId('promptDoc.tags')?.props.value).toBe('alpha, beta');
    expect(screen.findAllByTestId('promptDoc.link.0')).toHaveLength(0);
    expect(screen.findAllByTestId('promptDoc.manageExternalAssets')).toHaveLength(0);
    expect(screen.findAllByType(PageHeaderMenu)[0]?.props.actions.map((action: PageHeaderMenuAction) => action.id))
      .toEqual(['share', 'copyTo', 'export', 'delete']);
    expect(screen.findAll(node => Array.isArray(node.props.meta)
      && node.props.meta.some((fact: Readonly<{ key: string }>) => fact.key === 'exports'))).toHaveLength(0);
    expect(catalog.read('external-links')).toMatchObject({ value: { links: [{ id: 'link', assetTypeId: 'claude.command' }] } });
    await pickFolder(screen, 'draft');
    await act(async () => {
      screen.changeTextByTestId('promptDoc.title', 'Draft title');
      screen.findAllByType('TextInput').find(node => node.props.multiline === true)?.props.onChangeText('Draft markdown');
      screen.changeTextByTestId('promptDoc.tags', 'draft, tags');
    });
    expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Draft title');
    const folders = catalog.read('folders');
    if (folders.key !== 'folders') throw new Error('Wrong domain');
    await act(async () => { await writePromptLibraryRecord(scope, { expectedRevision: catalog.revision('folders'),
      record: { key: 'folders', value: { ...folders.value, folders: [{ id: 'ops', name: 'Renamed Ops' }, { id: 'draft', name: 'Draft folder' }] } } }); });
    await flushHookEffects();
    expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Draft title');
    expect(screen.findAllByType('TextInput').find(node => node.props.multiline === true)?.props.value).toBe('Draft markdown');
    expect(folderItem(screen)?.props.detail).toBe('Draft folder');
    expect(screen.findByTestId('promptDoc.tags')?.props.value).toBe('draft, tags');
  });

  it('edits the explicitly selected Home while a different Home is active', async () => {
    const f = await home();
    const id = await createPromptDoc({ title: 'Selected Home', markdown: 'Selected instructions' });
    const { upsertAndActivateServer, getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const { publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
    const { storage } = await import('@/sync/domains/state/storage');
    const other = await upsertAndActivateServer({ serverUrl: 'https://other-prompt-home.test', scope: 'device' });
    const accountId = storage.getState().profileScope!.accountId;
    storage.setState({ artifacts: {}, settingsScope: { serverId: other.id, accountId }, profileScope: { serverId: other.id, accountId } });
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} serverId={f.home.id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Selected Home'); });
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Edited on selected Home'); });
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(async () => { await flushHookEffects(); expect(f.boundary.read(id)?.headerVersion).toBeGreaterThan(1); });
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(navigation.back).not.toHaveBeenCalled();
    expect(f.boundary.read(id)?.headerVersion).toBeGreaterThan(1);
    expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Selected instructions' });
    expect(storage.getState().artifacts[id]).toBeUndefined();
  });

  it('loads the current document, keeps a conflicted draft and uses the accepted revision for repeated saves', async () => {
    const f = await home();
    const id = await createPromptDoc({ title: 'Original', markdown: 'Original' });
    const original = f.boundary.read(id)!;
    if (!original.ownerAccountId) throw new Error('Expected the original document to have a person owner');
    const currentWrite = await f.boundary.handle(`/v1/artifacts/${id}`, { method: 'POST', body: JSON.stringify({
      header: encodePlainArtifactStoredContent({ v: 1, kind: 'prompt_doc.v2', title: 'Current' }),
      body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, markdown: 'Current', createdAtMs: 1, updatedAtMs: 2 }) }),
      expectedHeaderVersion: original.headerVersion, expectedBodyVersion: original.bodyVersion,
      // A concurrent writer binds private metadata to the new body revision.
      provenance: await sealArtifactPrivateRevisionMetadata({ mode: 'plain', artifactId: id,
        bodyVersion: original.bodyVersion! + 1, provenance: { savedBy: { kind: 'person', accountId: original.ownerAccountId } } }),
      provenanceDataEncryptionKey: null,
    }) });
    expect(await currentWrite?.json()).toMatchObject({ success: true });
    const screen = await renderScreen(<PromptDocEditorScreen artifactId={id} />);
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Current'); });
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'First'); });
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(async () => { await flushHookEffects(); expect(f.boundary.read(id)?.headerVersion).toBeGreaterThan(original.headerVersion + 1); });
    await vi.waitFor(async () => { await flushHookEffects(); expect(navigation.preventRemove).toBe(false); });
    expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Current' });
    const first = f.boundary.read(id)!;
    expect(first.headerVersion).toBeGreaterThan(1);
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Second'); });
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(async () => { await flushHookEffects(); expect(f.boundary.read(id)?.headerVersion).toBeGreaterThan(first.headerVersion); });
    await vi.waitFor(async () => { await flushHookEffects(); expect(navigation.preventRemove).toBe(false); });
    const second = f.boundary.read(id)!;
    expect(second.headerVersion).toBeGreaterThan(first.headerVersion);
    await act(async () => { screen.changeTextByTestId('promptDoc.title', 'Retained draft'); });
    const concurrentWrite = await f.boundary.handle(`/v1/artifacts/${id}`, { method: 'POST', body: JSON.stringify({
      header: encodePlainArtifactStoredContent({ v: 1, kind: 'prompt_doc.v2', title: 'Concurrent' }),
      body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, markdown: 'Concurrent', createdAtMs: 1, updatedAtMs: 2 }) }),
      expectedHeaderVersion: second.headerVersion, expectedBodyVersion: second.bodyVersion,
      provenance: await sealArtifactPrivateRevisionMetadata({ mode: 'plain', artifactId: id,
        bodyVersion: second.bodyVersion! + 1, provenance: { savedBy: { kind: 'person', accountId: second.ownerAccountId! } } }),
      provenanceDataEncryptionKey: null,
    }) });
    expect(await concurrentWrite?.json()).toMatchObject({ success: true });
    await screen.pressByTestIdAsync('promptDoc.save');
    // A stale reviewed revision is a conflict the editor explains in place, not a generic failure.
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.conflict')).toBeTruthy(); });
    expect(modal.alert).not.toHaveBeenCalled();
    expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Concurrent' });
    expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Retained draft');
    expect(screen.findByTestId('promptDoc.save')?.props.disabled).toBe(false);
    // Saving again before reviewing the current version never overwrites it.
    await screen.pressByTestIdAsync('promptDoc.save');
    await flushHookEffects();
    expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Concurrent' });
    expect(screen.findByTestId('promptDoc.conflict')).toBeTruthy();
    // Reviewing shows the current version against the retained draft; the next save is an informed one.
    await screen.pressByTestIdAsync('promptDoc.conflict.line-action');
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.conflict.current')).toBeTruthy(); });
    expect(screen.findByTestId('promptDoc.title')?.props.value).toBe('Retained draft');
    await screen.pressByTestIdAsync('promptDoc.save');
    await vi.waitFor(async () => { await flushHookEffects(); expect(JSON.parse(f.boundary.readPlainBody(id)!)).toMatchObject({ markdown: 'Current' }); });
    await vi.waitFor(async () => { await flushHookEffects(); expect(screen.findByTestId('promptDoc.conflict')).toBeFalsy(); });
    expect(modal.alert).not.toHaveBeenCalled();
  });
});
