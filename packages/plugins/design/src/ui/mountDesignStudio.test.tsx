// @vitest-environment jsdom
/**
 * The hosted Studio page (`design-studio`) as the native Home and Project tab open it: one route per view, read
 * through the shared route owner, and the design-system views that end in the Soul preview.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { act } from 'react';
import { expect, it, onTestFinished, vi } from 'vitest';
import { computeSha256HexDigest, PluginError, type JsonValue, type PluginServices } from '@happier-dev/plugin-sdk';
import { ArtifactActionInputSchemasV1, DESIGN_PREVIEW_ARTIFACT_KIND_V1, DESIGN_SYSTEM_ARTIFACT_KIND_V1 } from '@happier-dev/plugin-sdk/resources';
import { DiscussionReplyInputV1Schema, PROJECT_SOURCE_READ_ACTION_ID_V1, ProjectPagesListOutputV1Schema, REGISTRY_SOURCE_CREATE_ACTION_ID_V1, type ActionExecutionOptions, type ActionsService, type DiscussionOpenedMessageV1, type ProjectsListOutputV1 } from '@happier-dev/plugin-sdk/actions';
import { decodeBase64, encodeBase64, type DiscussionMessagePartV1 } from '@happier-dev/plugin-sdk/protocol';
import type { StorageService } from '@happier-dev/plugin-sdk/storage';
import { createPluginTestkit, SURFACE_CONTEXT_THEME_FIXTURE } from '@happier-dev/plugin-sdk/testing';
import type { PluginHostedWebArtifactBinaryOperationV1, PluginUiHostApi } from '@happier-dev/plugin-sdk/ui';

import { OS_USER_FILESYSTEM_ACCESS_POLICY } from '../../../../../apps/cli/src/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import { configuration } from '../../../../../apps/cli/src/configuration';
import { openLocalWorktreeCheckout } from '../../../../../apps/cli/src/rpc/handlers/fileSystem/worktreeCheckout';
import { createWorktreeReadTransferHost } from '../../../../../apps/cli/src/transfers/worktreeReadTransfer';
import { TransferSessionStore } from '../../../../transfers/src/node/transferSessionStore.js';
import { EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES } from '../../../../protocol/src/actions/externalActionLimits.js';
import { DESIGN_ACTION_IDS, DESIGN_PLUGIN_ID } from '../actions/designActionIds.js';
import { copyDesignWorkToRepo } from '../actions/designRepoWork.js';
import { decodeDesignRepoActionMedia, DesignRepoActionMediaSchema, DesignRepoWorkReadResultSchema, encodeDesignRepoActionMedia } from '../actions/designRepoContracts.js';
import { exportDesignCode } from '../artifacts/designExport.js';
import {
  createDesignPackageAssetV1,
  decodeDesignPackageV1,
  DESIGN_PACKAGE_MIME_V1,
  encodeDesignPackageV1,
} from '../artifacts/designPackageV1.js';
import { importDesignHtml } from '../artifacts/designMarkup.js';
import { decodeDesignRepoManifest } from '../artifacts/designRepoFormat.js';
import { DesignLayerEditBatchV1Schema, DesignWorkV1Schema, editDesignWorkLayers } from '../artifacts/designWorkV1.js';
import { freezeDesignPreview } from '../artifacts/freezeDesignPreview.js';
import * as design from '../manifest.js';
import designPreviewBrowser from '../render/designPreviewBrowser.js';
import { compileDesignRenderSvg } from '../render/compileDesignRenderDocument.js';
import { blendDesignSystem } from '../sources/blendDesignSystem.js';
import { insertChoice, openInsertPanel } from '../testkit/insertPanel.js';
import { createPricingWork, layerIdByName } from '../testkit/pricingWork.js';
import { mountDesignPageFixture } from '../testkit/mountDesignPageFixture.js';
import { DESIGN_PAGE_ID, DESIGN_HOME_ID, DESIGN_PROJECT_REPO_FILE_VIEWER_ID, DESIGN_SESSION_REPO_FILE_VIEWER_ID, DESIGN_STUDIO_ID } from './designPage.js';
import type { DesignStudioLaunch } from './designStudioRoutes.js';
import { buildDesignCommentParts } from './editor/designCollaboration.js';

type StudioScenario = Readonly<{
  subPath?: string;
  width?: number;
  launchInput?: DesignStudioLaunch;
  packagedSystem?: boolean;
  systemSnapshot?: unknown;
  storeCopy?: boolean;
  projects?: ProjectsListOutputV1['items'];
  replaceTo?: (subPath: string, signal?: AbortSignal) => string | Promise<string>;
  workAction?: (id: string, input: unknown, options?: { file?: Blob }) => Promise<unknown>;
  actionFileUploads?: true;
  presentActionFailure?: NonNullable<PluginUiHostApi['presentActionFailure']>;
  artifactUpload?: {
    stage(operation: Extract<PluginHostedWebArtifactBinaryOperationV1, { operation: 'artifact.blob.stage' }>): string;
    create(input: unknown): Promise<unknown>;
  };
  comments?: (work: ReturnType<typeof createPricingWork>) => unknown;
  browseMedia?: NonNullable<PluginUiHostApi['browseMedia']>;
  otherWork?: ReturnType<typeof createPricingWork>;
  pickExpression?: () => Promise<Readonly<{ kind: 'unicode'; emoji: string }> | null>;
  suggestExpressions?: PluginUiHostApi['suggestExpressions'];
  resolveExpression?: NonNullable<PluginUiHostApi['resolveExpression']>;
  selectActionInput?: PluginUiHostApi['selectActionInput'];
  actionControl?: PluginUiHostApi['actionControl'];
  fileViewer?: { owner: 'session' | 'project'; checkout?: { workspaceId: string; machineId: string; path: string } };
}>;

const SYSTEM = {
  v: 1,
  kind: DESIGN_SYSTEM_ARTIFACT_KIND_V1,
  designMarkdown: '# Northstar',
  tokenModes: [
    {
      id: 'light',
      name: 'Light',
      kind: 'light',
      tokens: { '--sc-paper': '#FAF9F6', '--sc-ink': '#222222' },
    },
    {
      id: 'dark',
      name: 'Dark',
      kind: 'dark',
      tokens: { '--sc-paper': '#172820', '--sc-ink': '#F4F5F6' },
    },
  ],
  provenance: [],
  specimens: [],
  assets: [],
};

/** The Machine's real checkout admission and picture transfers over one temporary checkout. */
function checkoutEnvironment(checkout: NonNullable<Awaited<ReturnType<typeof openLocalWorktreeCheckout>>>): import('@happier-dev/plugin-sdk').WorktreeEnvironmentServiceV1 {
  const store = new TransferSessionStore({ ttlMs: configuration.filesTransferSessionTtlMs });
  onTestFinished(() => store.dispose());
  const transfers = createWorktreeReadTransferHost(store);
  const context = { surface: 'agent', authority: 'account_automation', serverId: 'home',
    machineAdmission: { actorAccountId: 'designer', custodianAccountId: 'installed-owner', machineId: REPO.machineId,
      installationId: 'installation', role: 'use', encryptionMode: 'plain' } } as const;
  return {
    readDotenv: async () => undefined, listDotenv: async () => undefined,
    readTransfer: input => transfers.read(context, input),
    closeTransfer: input => transfers.close(context, input),
    async admitCheckout({ workspaceId, machineId }) {
      if (workspaceId !== REPO.workspaceId || machineId !== REPO.machineId) throw new Error('Another checkout was requested');
      return transfers.open({ context, signal: new AbortController().signal,
        retainCleanup: cleanup => onTestFinished(() => cleanup.dispose()), open: async () => checkout });
    },
  };
}

async function mountStudio(scenario: StudioScenario = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const previousWidth = window.innerWidth;
  window.innerWidth = scenario.width ?? 1440;
  const root = document.createElement('main');
  root.innerHTML =
    '<p id="status"></p><button id="retry"></button><button id="more"></button><ul id="works"></ul><section id="work"></section>';
  document.body.append(root);
  const lifetime = new AbortController();
  const unmount = async () => {
    if (lifetime.signal.aborted) return;
    await act(async () => lifetime.abort());
    root.remove();
    window.innerWidth = previousWidth;
    vi.unstubAllGlobals();
  };
  onTestFinished(unmount);
  const work = createPricingWork();
  const systemBytes = encodeDesignPackageV1({
    snapshot: JSON.stringify(SYSTEM),
    assets: [],
    fontFaces: [],
  });
  let opened: string | undefined;
  const binaryRequest = vi.fn(
    async (operation: PluginHostedWebArtifactBinaryOperationV1) => {
      if (operation.operation === 'artifact.blob.stage' && scenario.artifactUpload)
        return { kind: 'data', value: scenario.artifactUpload.stage(operation) };
      if (operation.operation !== 'artifact.blob.read')
        return { kind: 'data', value: 'released' };
      if (opened !== operation.arguments[0].artifactId)
        return {
          kind: 'error',
          error: { code: 'artifact_blob_stage_unavailable' },
        };
      opened = undefined;
      return { kind: 'data', value: encodeBase64(systemBytes) };
    },
  );
  const rows = [
    { artifactId: 'scratch', header: { kind: work.kind, title: 'Scratch' } },
    {
      artifactId: 'northstar',
      header: { kind: SYSTEM.kind, title: 'Northstar' },
    },
    {
      artifactId: 'imported',
      header: { kind: SYSTEM.kind, title: 'Imported Soul' },
    },
    ...(scenario.otherWork ? [{ artifactId: 'launch', header: { kind: work.kind, title: 'Launch kit' } }] : []),
  ];
  const executeAction = vi.fn(
    async (
      id: string,
      input: { artifactId?: string; ref?: { artifactId: string } },
      options?: { file?: Blob },
    ) => {
      if (id === 'projects.list')
        return {
          items: scenario.projects ?? [],
          coverage: 'complete',
          truncated: false,
        };
      if (id === DESIGN_ACTION_IDS.update)
        return {
          artifactId: input.ref?.artifactId,
          revision: { headerVersion: 2, bodyVersion: 2 },
        };
      if (id === DESIGN_ACTION_IDS.blend)
        return blendDesignSystem(
          input as Parameters<typeof blendDesignSystem>[0] & typeof input,
        );
      if (id === 'artifact.create')
        return scenario.artifactUpload?.create(input) ?? {
          artifactId: 'imported',
          revision: { headerVersion: 1, bodyVersion: 1 },
        };
      if (id === DESIGN_ACTION_IDS.attach)
        return { source: { id: 'landing-source', revision: 2 } };
      if (id === 'projects.sources.read')
        return {
          ok: true,
          source: {
            id: 'landing-source',
            revision: 1,
            name: 'Landing',
            audience: [],
            createdByAccountId: 'person',
          },
        };
      if (id === DESIGN_ACTION_IDS.settings) return { preferences: {} };
      if (id === 'discussion.list')
        return scenario.comments?.(work) ?? {
          v: 1,
          serverId: 'home',
          nextCursor: null,
          incomplete: false,
          discussions: [],
        };
      if (id === 'artifact.get') {
        opened = input.artifactId;
        const row = rows.find(
          (candidate) => candidate.artifactId === input.artifactId,
        );
        const isSystem = row?.header.kind === SYSTEM.kind;
        const body = JSON.stringify(isSystem ? scenario.systemSnapshot ?? SYSTEM : input.artifactId === 'launch' ? scenario.otherWork : work);
        return {
          artifact: {
            ...row,
            ...(scenario.storeCopy ? { header: { ...row?.header, storeLineage: {
              source: { sourceId: 'community', itemId: 'northstar', version: '1' },
              baseContentHash: computeSha256HexDigest('before local edits'),
            } } } : {}),
            ownerAccountId: 'person',
            access: 'owner',
            seq: 1,
            createdAt: 1,
            updatedAt: 1,
            revision: { headerVersion: 1, bodyVersion: 1 },
            body:
              isSystem && scenario.packagedSystem
                ? {
                    mime: DESIGN_PACKAGE_MIME_V1,
                    blobId: 'f99bbb17-f144-49b6-9aa3-f7d8f490a0cf',
                    sizeBytes: systemBytes.length,
                    sha256: computeSha256HexDigest(systemBytes),
                  }
                : body,
          },
        };
      }
      if (scenario.otherWork && id === 'artifact.list') return { items: rows.filter(row => row.header.kind === (input as { kind?: string }).kind), nextCursor: null };
      if (scenario.workAction) return scenario.workAction(id, input, options);
      throw new Error(id);
    },
  );
  const replacePageLocation = vi.fn(async (subPath: string, options?: { signal?: AbortSignal }) => ({
    subPath: (await scenario.replaceTo?.(subPath, options?.signal)) ?? subPath,
  }));
  const openSurface = vi.fn<PluginUiHostApi['openSurface']>(async () => undefined);
  const openResource = vi.fn(async () => undefined);
  const publishCurrentUiContext = vi.fn<PluginUiHostApi['publishCurrentUiContext']>();
  let pushContext:
    | ((surface: { colorScheme: 'light' | 'dark'; postedGifRevision?: number }) => void)
    | undefined;
  const watchContext = vi.fn(async (listener: typeof pushContext) => {
    pushContext = listener;
    return { dispose: () => {} };
  });
  await act(() =>
    mountDesignPageFixture({
      surface: {
        mount: scenario.fileViewer ? {
          kind: 'destination',
          destination: { localId: scenario.fileViewer.owner === 'project'
            ? DESIGN_PROJECT_REPO_FILE_VIEWER_ID : DESIGN_SESSION_REPO_FILE_VIEWER_ID },
          container: 'detailsTab',
        } : { kind: 'page' },
        target: scenario.fileViewer?.owner === 'session'
          ? { kind: 'session', sessionId: 'session' }
          : { kind: scenario.fileViewer?.owner ?? 'app' },
        accountScope: { serverId: 'home', accountId: 'person' },
        colorScheme: 'light',
        theme: SURFACE_CONTEXT_THEME_FIXTURE,
        ...(scenario.resolveExpression ? { postedGifRevision: 0 } : {}),
      },
      ...(scenario.subPath === undefined ? {} : { subPath: scenario.subPath }),
      ...(scenario.fileViewer ? { launchInput: { workspaceFile: scenario.fileViewer.checkout } }
        : scenario.launchInput ? { launchInput: scenario.launchInput } : {}),
      signal: lifetime.signal,
      hostApi: {
        executeAction,
        replacePageLocation,
        openSurface,
        openResource,
        publishCurrentUiContext,
        ...(scenario.actionControl ? { actionControl: scenario.actionControl } : {}),
        ...(scenario.selectActionInput ? { selectActionInput: scenario.selectActionInput } : {}),
        ...(scenario.presentActionFailure ? {
          presentActionFailure: scenario.presentActionFailure,
          version: () => ({ apiVersion: '1.9.0', wireVersion: 1, methods: ['presentActionFailure'] }),
        } : {}),
        ...(scenario.pickExpression ? {
          openExpressionPicker: scenario.pickExpression,
          version: () => ({ apiVersion: '1.6.0', wireVersion: 1, methods: ['openExpressionPicker'] }),
          watchResource: async () => ({ dispose() {} }),
        } : {}),
        ...(scenario.suggestExpressions ? {
          suggestExpressions: scenario.suggestExpressions,
          version: () => ({ apiVersion: '1.10.0', wireVersion: 1, methods: ['openExpressionPicker', 'suggestExpressions'] }),
        } : {}),
        ...(scenario.resolveExpression ? {
          resolveExpression: scenario.resolveExpression,
          version: () => ({ apiVersion: '1.6.0', wireVersion: 1, methods: ['resolveExpression', 'watchContext'] }),
          watchResource: async () => ({ dispose() {} }),
        } : {}),
        ...(scenario.browseMedia ? {
          browseMedia: scenario.browseMedia,
          version: () => ({ apiVersion: '1.9.0', wireVersion: 1, methods: ['browseMedia'] }),
        } : {}),
        ...(scenario.actionFileUploads ? {
          version: () => ({ apiVersion: '1.9.0', wireVersion: 1, methods: ['executeAction'], actionFileUploads: true }),
        } : {}),
        ...(scenario.presentActionFailure ? {
          version: () => ({ apiVersion: '1.9.0', wireVersion: 1, methods: ['presentActionFailure'] }),
          presentActionFailure: scenario.presentActionFailure,
        } : {}),
        watchContext,
      },
      [Symbol.for('happier.pluginUi.privateHostedWebAccountDataTransport.v1')]:
        {
          kind: 'available',
          acquireTransport: async () => ({ request: binaryRequest }),
        },
    }),
  );
  const setColorScheme = (colorScheme: 'light' | 'dark') =>
    act(async () => pushContext?.({ colorScheme }));
  return {
    root,
    unmount,
    executeAction,
    replacePageLocation,
    openSurface,
    openResource,
    publishCurrentUiContext,
    binaryRequest,
    setColorScheme,
    setPostedGifRevision: (revision: number) => act(async () => pushContext?.({ colorScheme: 'light', postedGifRevision: revision })),
  };
}

it('opens a saved System from Project Design directly to its actual component library', async () => {
  const snapshot = {
    ...SYSTEM,
    blocks: [{
      id: 'notice', title: 'Release message', category: 'Campaigns', revision: 3,
      layerTree: { roots: ['label'], nodes: { label: { kind: 'text', text: 'Ready to publish' } } },
      parameters: [{ key: 'headline', kind: 'text', label: 'Headline' }],
    }],
  };
  const launch = { project: { projectKey: 'release', name: 'Release' }, systemTab: 'components' } as const;
  const { root, executeAction } = await mountStudio({ subPath: 'system/northstar', launchInput: launch, systemSnapshot: snapshot });
  expect([...root.querySelectorAll('button[role="tab"][aria-selected="true"]')].map(button => button.textContent))
    .toContain('Components');
  const library = root.querySelector('[aria-label="Component library"]');
  expect(library?.textContent).toContain('Campaigns');
  expect(library?.textContent).toContain('Release message');
  expect(library?.textContent).toContain('v3');
  expect(library?.textContent).toContain('1 editable parameter');
  expect([...library!.querySelectorAll('*')].some(element => element.shadowRoot?.textContent?.includes('Ready to publish'))).toBe(true);
  expect(executeAction.mock.calls.filter(([id]) => id === 'artifact.get')).toHaveLength(1);
});

it.each(['work/scratch', 'system/northstar'])('compares the saved Store copy with its pinned update in %s', async subPath => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const isSystem = subPath.startsWith('system');
  const kind = isSystem ? 'designSystem' : 'designTemplate';
  const version = '2';
  const savedWork = createPricingWork();
  const frame = savedWork.frames['pricing-page']!;
  const headline = frame.layerTree.nodes[layerIdByName(savedWork, frame.frameId, 'Headline')];
  const headlineTextId = headline?.kind === 'element'
    ? headline.children.find(id => frame.layerTree.nodes[id]?.kind === 'text') : undefined;
  if (!headlineTextId) throw new Error('Pricing fixture has no headline text');
  const workWithHeadline = (text: string) => editDesignWorkLayers(savedWork, frame.frameId,
    [{ op: 'set_text', nodeId: headlineTextId, text }], frame.frameRevision + 1).work;
  const previous = isSystem ? { ...SYSTEM, designMarkdown: '# Original Northstar' } : workWithHeadline('Original pricing headline');
  const updated = isSystem ? { ...SYSTEM, designMarkdown: '# Updated Northstar' } : workWithHeadline('Updated pricing headline');
  const exactReads: unknown[] = [];
  const writes: unknown[] = [];
  const pointer = { kind, sourceId: 'community', itemId: 'northstar' };
  const checks: unknown[] = [];
  const { root, executeAction } = await mountStudio({ subPath, storeCopy: true, workAction: async (id, input) => {
    if (id === 'registries.updates.check') {
      checks.push(input);
      return { checkedAt: 1, results: [{ kind, key: pointer.itemId,
        upstream: { state: 'update_available', latest: { kind: 'version', version } } }] };
    }
    if (id === 'registries.items.read') {
      exactReads.push(input);
      const selectedVersion = (input as { version?: string }).version ?? version;
      const selected = selectedVersion === '1' ? previous : updated;
      return { item: { summary: { sourceId: 'community', itemId: 'northstar', kind, title: 'Updated Northstar', version: selectedVersion },
        payload: { kind, ...(isSystem ? { state: 'published' } : {}), version: selectedVersion,
          contentBase64: encodeBase64(new TextEncoder().encode(JSON.stringify(selected))) }, fetchedAt: 1 } };
    }
    if (id === DESIGN_ACTION_IDS.restore || id === DESIGN_ACTION_IDS.storeAdopt) {
      writes.push({ id, input });
      return { artifactId: isSystem ? 'imported' : 'scratch', revision: { headerVersion: 2, bodyVersion: 2 } };
    }
    throw new Error(id);
  } });
  const review = await vi.waitFor(() => {
    const button = [...root.querySelectorAll('button')].find(item => item.textContent?.includes('Update available · v2'));
    expect(button).toBeDefined();
    return button!;
  });
  const editorBody = isSystem ? '.dss-pvb' : '.dce-main';
  expect(root.querySelector(editorBody)).not.toBeNull();
  await act(async () => review.click());
  await vi.waitFor(() => {
    expect(root.textContent).toContain('Your saved copy');
    expect(root.textContent).toContain('Store version v2');
    expect(root.textContent).toContain('Replace my changes');
    expect(root.textContent).toContain('What changed in v2');
    expect(root.textContent).toContain('You edited this too');
    if (isSystem) expect(root.textContent).toContain('Updated Northstar');
    else {
      expect(root.textContent).toContain('Original pricing headline');
      expect(root.textContent).toContain('Updated pricing headline');
      expect(root.querySelector('section[aria-label="Store version v2"] [role="region"][aria-label="Design canvas"]')).not.toBeNull();
    }
  });
  // Opening asks for the newest version only; the two designs are read once the person compares them.
  expect(checks).toEqual([{ kind, source: { sourceId: pointer.sourceId, itemId: pointer.itemId, version: '1' } }]);
  expect(exactReads).toHaveLength(2);
  expect(exactReads).toEqual(expect.arrayContaining([{ ...pointer, version: '1' }, { ...pointer, version }]));
  expect(writes).toEqual([]);
  expect(root.querySelector(editorBody), 'the comparison replaces the editor body').toBeNull();
  expect(root.querySelector(isSystem ? '.dss-pvbar' : '.dce-band')).not.toBeNull();
  expect(review.isConnected).toBe(false);
  const choice = (label: string) => {
    const option = [...root.querySelectorAll<HTMLElement>('[role="radio"]')].find(item => item.getAttribute('aria-label') === label);
    expect(option, label).toBeDefined();
    return option!;
  };
  const keepCopy = () => choice('Keep mine as a separate copy');
  const replace = () => choice('Replace my changes');
  expect(keepCopy().getAttribute('aria-checked')).toBe('true');
  expect(replace().getAttribute('aria-checked')).toBe('false');
  expect(button(root, 'Apply v2 as a copy').disabled).toBe(false);
  if (!isSystem) {
    await act(async () => replace().click());
    expect(replace().getAttribute('aria-checked')).toBe('true');
    expect(writes).toEqual([]);
    await act(async () => button(root, 'Cancel').click());
    expect(root.querySelector(editorBody)).not.toBeNull();
    expect(writes).toEqual([]);
    await act(async () => button(root, 'Update available · v2').click());
    expect(keepCopy().getAttribute('aria-checked')).toBe('true');
    expect(checks).toHaveLength(1);
    await act(async () => replace().click());
    expect(writes).toEqual([]);
  }
  await act(async () => button(root, isSystem ? 'Apply v2 as a copy' : 'Replace with v2').click());
  const source = { sourceId: 'community', itemId: 'northstar', version };
  expect(writes).toEqual(isSystem ? [{ id: DESIGN_ACTION_IDS.storeAdopt, input: { kind, source } }] : [{
    id: DESIGN_ACTION_IDS.restore,
    input: { ref: { serverId: 'home', artifactId: 'scratch' }, expectedRevision: { headerVersion: 1, bodyVersion: 1 }, store: { kind, source } },
  }]);
  if (isSystem) expect(executeAction.mock.calls.some(([id, input]) => id === 'artifact.get' && input.artifactId === 'imported')).toBe(true);
});

function anchoredStudioComment(parts: readonly DiscussionMessagePartV1[]) {
  const discussionId = 'expression-thread';
  const ref = { serverId: 'home', artifactId: 'scratch' };
  const revision = { headerVersion: 1, bodyVersion: 1 };
  const messages = (work: ReturnType<typeof createPricingWork>): DiscussionOpenedMessageV1 => {
    const frame = work.frames['pricing-page']!;
    const nodeId = layerIdByName(work, frame.frameId, 'Start a Team');
    return {
      id: 'expression-message', seq: 1, discussionId, createdAt: 1, localId: null,
      authorAccountId: 'person', accountActor: null, producerV1: null, mentionedAccountIds: [],
      messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'expression-message' },
      content: { kind: 'canvas_node_comment',
        node: { v: 1, ref, baseRevision: revision, frameId: frame.frameId, nodeId, frameRevision: frame.frameRevision },
        content: { v: 1, parts } },
    };
  };
  const firstMessage = messages(createPricingWork());
  const discussion = {
    id: discussionId, ownerAccountId: 'person', encryptionMode: 'plain', title: 'Review',
    anchor: { kind: 'canvas', canvas: { ref, revision } }, access: 'owner', keyReadiness: true, dataEncryptionKey: null,
    creationLocalId: null, messageSeq: 1, lastReadSeq: null, unreadCount: 0, unreadMentionCount: 0,
    recentAuthorAccountIds: [], archivedAt: null, capabilities: { postMessages: true, rename: true, archive: true,
      restore: true, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
    latestMessage: { id: firstMessage.id, seq: 1, localId: null, authorAccountId: 'person', accountActor: null, producerV1: null, createdAt: 1 },
  };
  return {
    discussionId,
    firstMessage,
    comments: (work: ReturnType<typeof createPricingWork>) => ({
      v: 1, serverId: 'home', nextCursor: null, incomplete: false, discussions: [{ ...discussion, firstMessage: messages(work) }],
    }),
    messagePage: { v: 1, serverId: 'home', discussionId, messages: [firstMessage],
      hasMoreOlder: false, messageSeq: 1, incomplete: false },
  };
}

it('picks an offline emoji through the hosted Studio comment picker and posts it as text', async () => {
  const { discussionId, firstMessage, comments, messagePage } = anchoredStudioComment([{ t: 'text', text: 'Looks good' }]);
  const pickExpression = vi.fn(async () => ({ kind: 'unicode' as const, emoji: '👍' }));
  const posted: unknown[] = [];
  const { root } = await mountStudio({ subPath: 'work/scratch', pickExpression, comments,
    workAction: async (id, value) => {
      if (id === 'discussion.read') return messagePage;
      if (id === 'discussion.reply') {
        posted.push(value);
        return { v: 1, serverId: 'home', messageSeq: 2, message: { ...firstMessage, id: 'reply', seq: 2 } };
      }
      throw new Error(id);
    },
  });
  const pin = root.querySelector<HTMLButtonElement>('.dce-pin')!;
  expect(pin).not.toBeNull();
  await act(async () => pin.click());
  const composer = root.querySelector<HTMLElement>('.dce-thread')!;
  expect(composer.textContent).toContain('Looks good');
  await act(async () => button(composer, 'Comment on design').click());
  await act(async () => button(composer, 'Add expression').click());
  expect(pickExpression).toHaveBeenCalledOnce();
  const field = composer.querySelector<HTMLTextAreaElement>('textarea')!;
  expect(field.value).toBe('👍');
  await act(async () => button(composer, 'Send').click());
  expect(posted).toEqual([expect.objectContaining({
    discussionId,
    replyTarget: { kind: 'message', messageId: firstMessage.id },
    content: expect.objectContaining({ kind: 'canvas_node_comment', content: { v: 1, parts: [{ t: 'text', text: '👍' }] } }),
  })]);
});

it('selects an installed shortcode in a cold Studio comment, sends it and reopens the exact reply', async () => {
  const { discussionId, firstMessage, comments, messagePage } = anchoredStudioComment([{ t: 'text', text: 'Looks good' }]);
  const expression = { kind: 'pack_asset', packId: 'published-icons', assetId: 'shipit', version: '2', label: 'shipit' } as const;
  const suggestExpressions: NonNullable<PluginUiHostApi['suggestExpressions']> = async ({ text }) => ({
    rows: text === ':shipit' ? [{ key: 'shipit', label: ':shipit:', choice: expression,
      replacement: { start: 0, end: text.length, text: '' } }] : [],
  });
  let reply: typeof firstMessage | undefined;
  let submissions = 0;
  const scenario: StudioScenario = {
    subPath: 'work/scratch', comments, suggestExpressions,
    pickExpression: async () => ({ kind: 'unicode', emoji: '👍' }),
    workAction: async (id, value) => {
      if (id === 'discussion.read') return reply ? { ...messagePage, messageSeq: 2, messages: [firstMessage, reply] } : messagePage;
      if (id !== 'discussion.reply') throw new Error(id);
      const input = DiscussionReplyInputV1Schema.parse(value);
      expect(input.discussionId).toBe(discussionId);
      expect(input.content).toMatchObject({
        kind: 'canvas_node_comment', content: { v: 1, parts: [{ t: 'expression', attachment: { value: expression } }] },
      });
      if (++submissions === 1) throw new Error('Rejected once by Home');
      if (input.content.kind !== 'canvas_node_comment') throw new Error('Expected canvas comment');
      reply = {
        ...firstMessage, id: 'reply', seq: 2, content: input.content,
        messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId }, messageId: 'reply' },
      };
      return { v: 1, serverId: 'home', messageSeq: 2, message: reply };
    },
  };
  const open = async () => {
    const studio = await mountStudio(scenario);
    await act(async () => studio.root.querySelector<HTMLButtonElement>('.dce-pin')!.click());
    return studio;
  };
  const studio = await open();
  const thread = studio.root.querySelector<HTMLElement>('.dce-thread')!;
  expect(thread.textContent).toContain('Looks good');
  const field = thread.querySelector<HTMLTextAreaElement>('textarea')!;
  const type = (text: string) => act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
    field.setSelectionRange(text.length, text.length);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // A Session's input has no place for expressions, so telling the agent suggests none.
  await type(':shipit');
  expect(thread.querySelector('[role="option"]')).toBeNull();
  await act(async () => button(thread, 'Comment on design').click());
  await type('');
  await type(':shipit');
  const choice = await vi.waitFor(() => {
    const option = thread.querySelector<HTMLButtonElement>('[role="option"]');
    expect(option?.textContent?.trim()).toBe(':shipit:');
    return option!;
  });
  await act(async () => choice.click());
  expect(field.value).toBe('');
  await act(async () => button(thread, 'Send').click());
  expect(thread.querySelector('[aria-label="Attached expressions"]')?.textContent).toContain('shipit');
  await act(async () => button(thread, 'Send').click());
  expect(reply?.id).toBe('reply');
  await studio.unmount();

  const reopened = await open();
  await vi.waitFor(() => expect(reopened.root.querySelectorAll('.dce-thread .msg')).toHaveLength(2));
  expect(reopened.root.querySelector('.dce-thread .msg:last-child')?.textContent).toContain(':shipit:');
});

it('withdraws a posted GIF in the same Studio thread on a pushed Host availability change', async () => {
  const expression = { kind: 'linked_gif' as const, providerId: 'klipy', vendorId: 'celebration',
    label: 'Celebration', attribution: 'via KLIPY' };
  const { comments, messagePage } = anchoredStudioComment(buildDesignCommentParts({ text: '', expressions: [expression] }));
  const url = 'https://media.example.test/celebration.gif';
  const replacementUrl = 'https://media.example.test/replacement.gif';
  let availability: 'automatic' | 'ask' | 'withdrawn' = 'automatic';
  const resolveExpression = vi.fn<NonNullable<PluginUiHostApi['resolveExpression']>>()
    .mockImplementation(async ({ consent }) => {
      if (availability === 'withdrawn') return { kind: 'unavailable' };
      if (availability === 'ask' && !consent) return { kind: 'consent_required' };
      return { kind: 'linked_gif', url: availability === 'automatic' ? url : replacementUrl,
        alt: expression.label, attribution: expression.attribution };
    });
  const { root, setPostedGifRevision } = await mountStudio({ subPath: 'work/scratch', comments, resolveExpression,
    workAction: async id => {
      if (id === 'discussion.read') return messagePage;
      throw new Error(id);
    },
  });
  await act(async () => root.querySelector<HTMLButtonElement>('.dce-pin')!.click());
  const thread = await vi.waitFor(() => {
    expect(resolveExpression).toHaveBeenCalledWith({ expression, consent: false }, expect.anything());
    const mounted = root.querySelector('.dce-thread');
    expect(mounted?.querySelector('img.dce-expr-gif')?.getAttribute('src'), mounted?.textContent ?? undefined).toBe(url);
    return mounted;
  });

  availability = 'ask';
  await setPostedGifRevision(1);

  expect(root.querySelector('.dce-thread')).toBe(thread);
  expect(thread?.querySelector('img.dce-expr-gif')).toBeNull();
  const loadGif = thread?.querySelector<HTMLButtonElement>('button[data-action="load-gif"]');
  expect(loadGif).toBeTruthy();
  await act(async () => loadGif!.click());
  expect(thread?.querySelector('img.dce-expr-gif')?.getAttribute('src')).toBe(replacementUrl);

  availability = 'withdrawn';
  await setPostedGifRevision(2);
  expect(thread?.querySelector('img.dce-expr-gif')).toBeNull();
  expect(thread?.textContent).toContain('GIF unavailable');

  availability = 'ask';
  await setPostedGifRevision(3);
  expect(root.querySelector('.dce-thread')).toBe(thread);
  expect(thread?.querySelector('img.dce-expr-gif')?.getAttribute('src')).toBe(replacementUrl);
});

function button(root: HTMLElement, label: string) {
  const match = [...root.querySelectorAll('button')].find(
    (item) =>
      (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
  );
  expect(match, label).toBeDefined();
  return match!;
}

it('saves selected Home assets as one reusable Asset Pack from the import preview', async () => {
  const { root, executeAction } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' } });
  const picker = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>';
  const file = new File([], 'square.svg', { type: 'image/svg+xml' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
  Object.defineProperty(picker, 'files', { value: [file] });
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })));
  expect(executeAction.mock.calls.some(([id]) => id === 'artifact.create')).toBe(false);
  const licence = root.querySelector<HTMLInputElement>('input[name="licence"]')!;
  licence.value = 'CC0-1.0';
  await act(async () => button(root, 'Save as Asset Pack').click());
  const saved = ArtifactActionInputSchemasV1['artifact.create'].parse(executeAction.mock.calls.find(([id]) => id === 'artifact.create')?.[1]);
  expect(saved.header).toMatchObject({ kind: 'asset_pack.v1', title: 'square' });
  if (!('body' in saved)) throw new Error('Expected the installed pack body');
  const body: unknown = JSON.parse(saved.body);
  expect(body).toMatchObject({ rights: { label: 'CC0-1.0' }, items: [expect.objectContaining({
    mediaType: 'image/svg+xml', contentBase64: encodeBase64(new TextEncoder().encode(svg)),
  })] });
});

it('imports Home images as one populated Design Work and leaves no Work for an invalid batch', async () => {
  let staged: Extract<PluginHostedWebArtifactBinaryOperationV1, { operation: 'artifact.blob.stage' }>['arguments'][0] | undefined;
  let bytes: Uint8Array | undefined;
  const persist = vi.fn(async (value: unknown) => {
    const request = ArtifactActionInputSchemasV1['artifact.create'].parse(value);
    expect(request).toMatchObject({ artifactId: staged?.artifactId, uploadHandle: staged?.uploadHandle });
    expect(Object.keys(request)).toEqual(expect.arrayContaining(['artifactId', 'header', 'uploadHandle']));
    expect(JSON.stringify(request).length).toBeLessThan(1024);
    expect(staged?.expectedRevision).toBeUndefined();
    bytes = staged ? decodeBase64(staged.base64) : undefined;
    return { artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 1 } };
  });
  const { root, replacePageLocation } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' },
    artifactUpload: {
      stage(operation) {
        staged = operation.arguments[0];
        return staged.uploadHandle;
      },
      create: persist,
    },
  });
  const imageInput = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  const file = (name: string, data: Uint8Array<ArrayBuffer>, type = 'image/png') => {
    const image = new File([], name, { type });
    Object.defineProperty(image, 'arrayBuffer', { value: async () => data.buffer });
    return image;
  };
  const svg = (color: string) => new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="${color}"/><!--${' '.repeat(38 * 1024 * 1024)}--></svg>`,
  );
  const hero = file('hero.png', Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10));
  const select = async (files: readonly File[]) => {
    Object.defineProperty(imageInput, 'files', { value: files, configurable: true });
    await act(async () => imageInput.dispatchEvent(new Event('change', { bubbles: true })));
  };
  await select([hero, file('corrupt.png', Uint8Array.of(1, 2))]);
  expect(root.querySelector('[role=alert]')?.textContent).toContain('does not match its file type');
  expect(persist).not.toHaveBeenCalled();
  expect(staged).toBeUndefined();
  const first = svg('red');
  const second = svg('blue');
  // Base64 alone would exceed the external Action route's 100 MiB JSON cap.
  expect([first, second].reduce((length, asset) => length + 4 * Math.ceil(asset.length / 3), 0))
    .toBeGreaterThan(100 * 1024 * 1024);
  await select([file('hero.svg', first, 'image/svg+xml'), file('logo.svg', second, 'image/svg+xml')]);
  expect(persist).not.toHaveBeenCalled();
  await act(async () => button(root, 'Import into design').click());
  expect(persist).toHaveBeenCalledOnce();
  const content = decodeDesignPackageV1(bytes!);
  const saved = DesignWorkV1Schema.parse(JSON.parse(content.snapshot));
  expect(Object.values(saved.frames).flatMap(frame => Object.values(frame.layerTree.nodes))).toEqual([
    expect.objectContaining({ tag: 'img', attributes: expect.objectContaining({ alt: 'hero.svg' }), assetId: saved.assets[0] }),
    expect.objectContaining({ tag: 'img', attributes: expect.objectContaining({ alt: 'logo.svg' }), assetId: saved.assets[1] }),
  ]);
  expect(content.assets.get(saved.assets[0]!)?.bytes.byteLength).toBe(first.length);
  expect(content.assets.get(saved.assets[1]!)?.bytes.byteLength).toBe(second.length);
  expect(replacePageLocation).toHaveBeenCalledWith('work/scratch', expect.objectContaining({ signal: expect.anything() }));
});

it('previews editable SVG losses before creating layers and offers Keep original recovery', async () => {
  let bytes: Uint8Array | undefined;
  const persist = vi.fn(async () => ({ artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 1 } }));
  const { root } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' },
    artifactUpload: {
      stage(operation) {
        bytes = decodeBase64(operation.arguments[0].base64);
        return operation.arguments[0].uploadHandle;
      },
      create: persist,
    },
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>danger()</script><path d="M1 1L4 4" onclick="danger()" style="fill:red;position:fixed;cursor:crosshair"/></svg>';
  const image = new File([], 'badge.svg', { type: 'image/svg+xml' });
  Object.defineProperty(image, 'arrayBuffer', { value: async () => new TextEncoder().encode(svg).buffer });
  const imageInput = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  Object.defineProperty(imageInput, 'files', { value: [image], configurable: true });
  await act(async () => imageInput.dispatchEvent(new Event('change', { bubbles: true })));
  expect(persist).not.toHaveBeenCalled();
  const mode = (value: string) => root.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;
  await act(async () => mode('editable').click());
  expect(root.textContent).toContain('badge.svg');
  expect(root.textContent).toContain('script');
  expect(root.textContent).toContain('onclick');
  expect(root.textContent).toContain('cursor');
  await act(async () => mode('keep-original').click());
  expect(root.textContent).not.toContain('onclick');
  await act(async () => mode('editable').click());
  await act(async () => button(root, 'Import into design').click());
  expect(persist).toHaveBeenCalledOnce();
  const content = decodeDesignPackageV1(bytes!);
  const saved = DesignWorkV1Schema.parse(JSON.parse(content.snapshot));
  const layers = Object.values(saved.frames).flatMap(frame => Object.values(frame.layerTree.nodes));
  expect(layers).toMatchObject([{ tag: 'svg' }, { tag: 'path', attributes: { d: 'M1 1L4 4' }, styles: { fill: 'red' } }]);
  expect(layers[1]).not.toHaveProperty('attributes.onclick');
  expect(content.assets.size).toBe(0);
});

it('shows the typed import refusal and retries with the retained file', async () => {
  const presentActionFailure = vi.fn(async (_failure: unknown) => ({
    reason: 'No machine could run this.', nextStep: 'Choose an online machine, or add one first.', technicalDetails: [],
  }));
  type StagedUpload = Extract<PluginHostedWebArtifactBinaryOperationV1, { operation: 'artifact.blob.stage' }>['arguments'][0];
  let staged: StagedUpload | undefined;
  const persist = vi.fn(async (value: unknown) => {
    const request = ArtifactActionInputSchemasV1['artifact.create'].parse(value);
    expect(request).toMatchObject({ uploadHandle: staged?.uploadHandle });
    return { artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 1 } };
  });
  persist.mockRejectedValueOnce(new PluginError({ code: 'target_unavailable' }));
  const { root, replacePageLocation } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' },
    presentActionFailure,
    artifactUpload: {
      stage(operation) {
        staged = operation.arguments[0];
        return staged.uploadHandle;
      },
      create: persist,
    },
  });
  const imageInput = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1"/></svg>');
  const file = new File([], 'square.svg', { type: 'image/svg+xml' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  Object.defineProperty(imageInput, 'files', { value: [file] });
  await act(async () => imageInput.dispatchEvent(new Event('change', { bubbles: true })));
  const confirm = button(root, 'Import into design');
  await act(async () => confirm.click());

  expect(persist).toHaveBeenCalledOnce();
  expect(root.querySelector('[role=alert]')?.textContent)
    .toBe('No machine could run this. Choose an online machine, or add one first.');
  expect(presentActionFailure).toHaveBeenCalledWith({ ok: false, errorCode: 'target_unavailable' }, expect.anything());
  expect(replacePageLocation).not.toHaveBeenCalledWith('work/scratch', expect.anything());
  expect(root.querySelector('[aria-label="Import preview"]')?.textContent).toContain('square.svg');
  expect(confirm.disabled).toBe(false);

  await act(async () => confirm.click());
  expect(persist).toHaveBeenCalledTimes(2);
  expect(replacePageLocation).toHaveBeenCalledWith('work/scratch', expect.objectContaining({ signal: expect.anything() }));
  const content = decodeDesignPackageV1(decodeBase64(staged!.base64));
  // Compare bytes, not the realm that allocated them.
  expect([...content.assets.values()].map(asset => [...asset.bytes])).toEqual([[...bytes]]);
});

const REPO = { kind: 'repo', workspaceId: 'ws', machineId: 'desktop', path: '.happier/designs/pricing/work.json' } as const;
// The host keeps a page location as plain segments: an escaped slash does not survive a reload.
const REPO_PATH = `repo-work/ws/desktop/${REPO.path}`;
const FRAME = 'pricing-page';
const FILE = 'frames/pricing.html';
const repoBasis = (hash: string) => ({ manifestHash: 'a'.repeat(64), files: { [FILE]: hash.repeat(64) } });

function repoWork(text: string, frameRevision: number, extraMarkup = '') {
  const work = createPricingWork();
  work.frames[FRAME] = {
    ...work.frames[FRAME]!,
    frameRevision,
    layerTree: importDesignHtml(`<div data-node-id="headline">${text}</div>${extraMarkup}`, {
      repo: { issue: () => {}, frameStyles: () => {} },
    }),
  };
  return work;
}

function repoOpen(work: ReturnType<typeof repoWork>, hash: string, diagnostics: readonly unknown[] = []) {
  const title = 'Pricing from Git';
  const breakpoints = [1440, 390];
  return { ref: REPO, work, title, header: { title, kind: work.kind }, breakpoints,
    breakpointProjection: { breakpoints, personalBreakpoints: [] }, repoSaveBasis: repoBasis(hash), diagnostics };
}

function repoHeadline(root: HTMLElement) {
  const layer = root.querySelector(`[data-dce-placement="${FRAME}:mobile"]`)?.shadowRoot?.querySelector<HTMLElement>('[data-sc-layer]');
  expect(layer).toBeDefined();
  return layer!;
}

async function setRepoHeadline(root: HTMLElement, text: string) {
  const layer = repoHeadline(root);
  await act(async () => {
    layer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(layer.getAttribute('contenteditable')).toBe('plaintext-only');
    layer.textContent = text;
    layer.dispatchEvent(new FocusEvent('blur'));
  });
}


it.each(['route', 'project file', 'session file'] as const)(
  'keeps the repo Work editor mounted through a fine-pointer warm resize from %s', async entry => {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query === '(pointer: fine)' || query === '(hover: hover)', media: query,
    onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
  })));
  const pointer = () => ['(pointer: fine)', '(pointer: coarse)', '(hover: hover)'].map(query => matchMedia(query).matches);
  const originalPointer = pointer();
  const head = repoOpen(repoWork('Warm resize retained headline', 58), '1');
  const { root, executeAction } = await mountStudio({ width: 1440,
    ...(entry === 'route' ? { subPath: REPO_PATH } : { fileViewer: {
      owner: entry === 'project file' ? 'project' as const : 'session' as const, checkout: REPO,
    } }),
    async workAction(id) {
      if (id === DESIGN_ACTION_IDS.read) return head;
      throw new Error(id);
    },
  });
  const mountedWork = root.querySelector('#work')!;
  const mountedDocument = mountedWork.ownerDocument;
  const dark = () => root.querySelector<HTMLButtonElement>('[role="radio"][aria-label="Dark"]')!;
  expect(dark()).not.toBeNull();
  await act(async () => dark().click());
  expect(dark().getAttribute('aria-checked')).toBe('true');
  expect(mountedWork.querySelector('.dce-band')).not.toBeNull();
  for (const width of [390, 1440]) {
    await act(async () => { window.innerWidth = width; window.dispatchEvent(new Event('resize')); });
    expect(root.querySelector('#work')).toBe(mountedWork);
    expect(mountedWork.ownerDocument).toBe(mountedDocument);
    expect(mountedWork.isConnected).toBe(true);
    expect(pointer()).toEqual(originalPointer);
    expect(Boolean(mountedWork.querySelector('.dce-touch [aria-label="Design canvas"]'))).toBe(width === 390);
    expect(repoHeadline(root).textContent).toBe('Warm resize retained headline');
  }
  expect(dark().getAttribute('aria-checked')).toBe('true');
  expect(mountedWork.querySelector('.dce-band')).not.toBeNull();
  expect(executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.read)).toHaveLength(1);
});

it('saves queued repo edits against the acknowledged predecessor and keeps the draft on a Git conflict', async () => {
  const image = createDesignPackageAssetV1('image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'));
  const initial = repoWork('In Git', 58);
  const frame = initial.frames[FRAME]!;
  const work = { ...initial, assets: [image.assetId], frames: { ...initial.frames, [FRAME]: {
    ...frame, layerTree: { roots: [...frame.layerTree.roots, 'picture'], nodes: { ...frame.layerTree.nodes,
      picture: { kind: 'element' as const, namespace: 'html' as const, tag: 'img', children: [], attributes: {}, styles: {}, assetId: image.assetId },
    } },
  } } };
  let head = { ...repoOpen(work, '1'), media: encodeDesignRepoActionMedia({ assets: [image], fontFaces: [] }) };
  const first = Promise.withResolvers<void>();
  const conflict = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const stagedDrafts: ReturnType<typeof decodeDesignPackageV1>[] = [];
  const persistedDrafts: unknown[] = [];
  let draftUploadHandle: string | undefined;
  let reads = 0;
  const studio = await mountStudio({ subPath: REPO_PATH, artifactUpload: {
    stage(operation) {
      const [input] = operation.arguments;
      expect(input.mime).toBe(DESIGN_PACKAGE_MIME_V1);
      stagedDrafts.push(decodeDesignPackageV1(decodeBase64(input.base64)));
      draftUploadHandle = input.uploadHandle;
      return input.uploadHandle;
    },
    async create(value) {
      persistedDrafts.push(value);
      return { artifactId: 'draft-copy' };
    },
  }, async workAction(id, value) {
    if (id === DESIGN_ACTION_IDS.read) {
      expect(value).toEqual({ ref: REPO, includeAssets: 'scene' });
      reads++;
      return head;
    }
    if (id === DESIGN_ACTION_IDS.previewPublish) return { ref: { serverId: 'home', artifactId: 'frozen-snapshot' } };
    if (id === DESIGN_ACTION_IDS.restore) {
      writes.push(value);
      expect(value).toMatchObject({ ref: REPO, repoSaveBasis: head.repoSaveBasis });
      const draft = DesignWorkV1Schema.parse((value as { draft: unknown }).draft);
      expect(draft.assets).toEqual([]);
      head = { ...repoOpen(draft, '9'), media: head.media };
      return { work: head.work, repoSaveBasis: head.repoSaveBasis };
    }
    if (id !== DESIGN_ACTION_IDS.edit) throw new Error(id);
    writes.push(value);
    if (writes.length === 1) await first.promise;
    if (writes.length === 3) {
      await conflict.promise;
      throw new PluginError({ code: 'version_mismatch', message: 'A new version is in the checkout.' });
    }
    expect(value).toMatchObject({ ref: REPO, expectedFrameRevision: head.work.frames[FRAME]!.frameRevision, repoSaveBasis: head.repoSaveBasis });
    const operations = DesignLayerEditBatchV1Schema.parse((value as { operations: unknown }).operations);
    const frameRevision = writes.length === 1 ? 17 : 39;
    const edit = editDesignWorkLayers(head.work, FRAME, operations, head.work.frames[FRAME]!.frameRevision + 1);
    edit.work.frames[FRAME]!.frameRevision = frameRevision;
    head = { ...repoOpen(edit.work, writes.length === 1 ? '2' : '3'), media: head.media };
    return { frameRevision, repoSaveBasis: head.repoSaveBasis, result: { inverse: edit.inverse } };
  } });
  expect(studio.root.querySelector('#work')?.textContent).toContain('Pricing from Git');
  expect(studio.root.querySelector('#work [aria-label="Comments"]')).toBeNull();
  expect(studio.root.querySelector('#work')?.textContent).not.toContain('History');
  expect(studio.executeAction.mock.calls.map(([id]) => id)).toEqual([DESIGN_ACTION_IDS.read]);

  await setRepoHeadline(studio.root, 'Edit one');
  await setRepoHeadline(studio.root, 'Edit two');
  expect(repoHeadline(studio.root).textContent).toBe('Edit two');
  expect(writes).toHaveLength(1);
  await act(async () => first.resolve());
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({ expectedFrameRevision: 17, repoSaveBasis: repoBasis('2') });
  expect(button(studio.root, 'Undo').disabled).toBe(false);

  await setRepoHeadline(studio.root, 'Edit three');
  await setRepoHeadline(studio.root, 'Edit four');
  head = { ...repoOpen(repoWork('From another editor', 81), '8'), media: encodeDesignRepoActionMedia({ assets: [], fontFaces: [] }) };
  await act(async () => conflict.resolve());
  expect(writes).toHaveLength(3);
  expect(reads).toBe(1);
  expect(repoHeadline(studio.root).textContent).toBe('Edit four');
  expect(button(studio.root, 'Undo').disabled).toBe(false);
  expect(studio.root.querySelector('#work [role="alert"]')?.textContent).toContain('checkout');

  await act(async () => button(studio.root, 'Undo').click());
  expect(repoHeadline(studio.root).textContent).toBe('Edit three');
  await act(async () => button(studio.root, 'Redo').click());
  expect(repoHeadline(studio.root).textContent).toBe('Edit four');
  expect(writes).toHaveLength(3);

  await act(async () => button(studio.root, 'Save copy to Happier Home').click());
  expect(stagedDrafts).toHaveLength(1);
  expect(persistedDrafts).toEqual([{
    artifactId: expect.any(String), header: { kind: head.work.kind, title: 'Pricing from Git' }, uploadHandle: draftUploadHandle,
  }]);
  const copied = DesignWorkV1Schema.parse(JSON.parse(stagedDrafts[0]!.snapshot));
  expect(Array.from(stagedDrafts[0]!.assets.get(image.assetId)!.bytes)).toEqual(Array.from(image.bytes));
  expect(Object.values(copied.frames[FRAME]!.layerTree.nodes)).toContainEqual({ kind: 'text', text: 'Edit four' });
  expect(repoHeadline(studio.root).textContent).toBe('Edit four');
  const openCopy = button(studio.root, 'Open');
  expect(openCopy.hidden).toBe(false);
  await act(async () => openCopy.click());
  expect(studio.openResource).toHaveBeenCalledWith({ kind: 'artifact', artifactId: 'draft-copy' }, expect.anything());
  expect(repoHeadline(studio.root).textContent).toBe('Edit four');
  await act(async () => button(studio.root, 'Refresh').click());
  expect(reads).toBe(2);
  expect(writes).toHaveLength(3);
  expect(repoHeadline(studio.root).textContent).toBe('From another editor');
  // jsdom has no layout: place the band's Share trigger where a browser would, so the host can hang its sheet there.
  const shareTrigger = button(studio.root, 'Share');
  shareTrigger.getBoundingClientRect = () => ({ x: 900, y: 12, width: 72, height: 32 }) as DOMRect;
  await act(async () => shareTrigger.click());
  await act(async () => [...studio.root.querySelectorAll<HTMLButtonElement>('[role="menu"] button')]
    .find(candidate => candidate.textContent?.includes('Publish frozen preview'))!.click());
  expect(studio.openResource).toHaveBeenCalledWith(
    { kind: 'design_repo_work', presentation: 'share', ref: REPO,
      name: expect.any(String), repoSaveBasis: head.repoSaveBasis },
    expect.objectContaining({ anchor: { rect: { x: 900, y: 12, width: 72, height: 32 },
      viewport: { width: window.innerWidth, height: window.innerHeight } } }),
  );
  expect(studio.executeAction.mock.calls.map(([id]) => id)).not.toContain(DESIGN_ACTION_IDS.previewPublish);
  await act(async () => button(studio.root, 'Commit…').click());
  expect(studio.openResource).toHaveBeenCalledWith(
    { kind: 'workspace_source_control', workspaceId: REPO.workspaceId, machineId: REPO.machineId,
      folderPath: REPO.path.replace(/\/work\.json$/u, '') }, expect.anything(),
  );
  expect(writes).toHaveLength(3);

  expect(button(studio.root, 'Undo').disabled).toBe(false);
  await act(async () => button(studio.root, 'Undo').click());
  expect(repoHeadline(studio.root).textContent).toBe('Edit four');
  expect(writes).toHaveLength(3);
  expect(reads).toBe(2);

  await act(async () => button(studio.root, 'Redo').click());
  expect(repoHeadline(studio.root).textContent).toBe('From another editor');
  expect(writes).toHaveLength(3);

  await act(async () => button(studio.root, 'Undo').click());
  await setRepoHeadline(studio.root, 'Edit five');
  expect(writes).toHaveLength(4);
  expect(writes[3]).toMatchObject({ ref: REPO, repoSaveBasis: repoBasis('8') });
  expect(repoHeadline(studio.root).textContent).toBe('Edit five');
});

it.each(['save the draft', 'delete after Undo', 'conflicting layer order', 'opens the exact manifest in Files and shows the acknowledged checkout revision'] as const)(
  'FC1 and FC2: edits a checkout Work opened from its exact manifest (%s)', async recovery => {
  const checkChrome = recovery === 'opens the exact manifest in Files and shows the acknowledged checkout revision';
  const directory = await mkdtemp(join(tmpdir(), 'happier-design-studio-checkout-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const disk = await openLocalWorktreeCheckout({ rootPath: directory, accessPolicy: OS_USER_FILESYSTEM_ACCESS_POLICY });
  if (!disk) throw new Error('Temporary checkout could not be opened.');
  const readPaths: string[] = [];
  let beforeManifestReplace: (() => Promise<void>) | undefined;
  const checkout = { ...disk, async readFiles(paths: readonly string[]) {
    readPaths.push(...paths);
    // The test hosts share a process, so project Node Buffers into this realm at the transport boundary.
    return (await disk.readFiles(paths)).map(bytes => bytes && Uint8Array.from(bytes));
  }, async replaceFile(request: Parameters<NonNullable<typeof disk.replaceFile>>[0]) {
    if (request.path === REPO.path && beforeManifestReplace) {
      const interveningChange = beforeManifestReplace;
      beforeManifestReplace = undefined;
      await interveningChange();
    }
    return disk.replaceFile!(request);
  } };
  const conflictingOrder = recovery === 'conflicting layer order';
  const extraLayer = conflictingOrder ? '<span data-node-id="extra" data-name="Extra">Extra</span>' : '';
  await copyDesignWorkToRepo(checkout, { ref: REPO, title: 'Checkout Work',
    work: repoWork('From Git', 58, '<span data-node-id="subtitle">In the checkout</span>' + extraLayer) });
  const manifestPath = join(directory, REPO.path);
  const manifestBytes = await readFile(manifestPath);
  const manifest = decodeDesignRepoManifest(manifestBytes).value;
  const framePath = join(dirname(manifestPath), manifest.frames[FRAME]!.file);
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    worktreeEnvironment: {
      readDotenv: async () => undefined,
      listDotenv: async () => undefined,
      admitCheckout: async ({ machineId, workspaceId }) =>
        machineId === REPO.machineId && workspaceId === REPO.workspaceId ? checkout : undefined,
    },
  } });
  const accountScope = { serverId: 'home', accountId: 'designer' };
  const actions = { async execute(id: string | { localId: string }, input: JsonValue, options?: ActionExecutionOptions) {
    if (typeof id === 'string') throw new Error(`Unexpected Home Action ${id}`);
    expect(options?.machineId).toBe(REPO.machineId);
    return daemon.invokeAction(id.localId, input, { surface: 'plugin', requesterAccount: { accountId: accountScope.accountId } });
  } } as ActionsService;
  const storage = { account: { kv: { async get() { return null; } } } } as StorageService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions, storage } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  let pending: Promise<JsonValue | null> | undefined;
  // The last write: the Uploads pane may read the imported images after it, so a read never stands in for it.
  let written: Promise<JsonValue | null> | undefined;
  let folderImportReads: Promise<string[]> | undefined;
  let observeRead: ((read: { result: Promise<JsonValue | null> }) => void) | undefined;
  let observeLayerWrite: ((write: { result: Promise<JsonValue | null> }) => void) | undefined;
  const presentations: Parameters<NonNullable<PluginUiHostApi['presentActionFailure']>>[0][] = [];
  const presentation = {
    reason: 'The checkout changed after Studio opened it.',
    nextStep: 'Refresh to review the latest checkout.',
    technicalDetails: [{ key: 'conflict', label: 'Cause', value: 'version_mismatch' }],
  };
  const hostNotice = Promise.withResolvers<typeof presentation>();
  const lateNotice = Promise.withResolvers<typeof presentation>();
  const offlinePresentation = {
    reason: 'The checkout Machine is offline.',
    nextStep: 'Reconnect the Machine and try Refresh again.',
    technicalDetails: [],
  };
  let checkoutOffline = false;
  const firstSaveReceipt = Promise.withResolvers<void>();
  let holdReceipt = true;
  onTestFinished(() => {
    hostNotice.resolve(presentation);
    lateNotice.resolve(presentation);
    firstSaveReceipt.resolve();
  });
  const openStudio = () => mountStudio({ width: 1440, ...(checkChrome ? {
    subPath: REPO_PATH,
    launchInput: { project: {
      projectKey: 'checkout-design', name: 'Checkout Design',
      checkout: { serverId: accountScope.serverId, workspaceId: REPO.workspaceId, machineId: REPO.machineId, rootPath: directory },
    } },
  } : { fileViewer: { owner: 'project', checkout: REPO } }),
    presentActionFailure: async cause => {
      presentations.push(cause);
      if (!cause.ok && cause.errorCode === 'source_unavailable') return offlinePresentation;
      return presentations.filter(result => !result.ok && result.errorCode === 'version_mismatch').length === 1
        ? hostNotice.promise : lateNotice.promise;
    }, workAction: (id, value) => {
    const firstRead = readPaths.length;
    pending = checkoutOffline && id === DESIGN_ACTION_IDS.read
      ? Promise.reject(new PluginError({
        code: 'source_unavailable', details: { machineId: REPO.machineId, requestId: 'offline-refresh' },
        remediation: { kind: 'retry' },
      }))
      : account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope });
    if (id === DESIGN_ACTION_IDS.read) observeRead?.({ result: pending });
    else written = pending;
    if (id === DESIGN_ACTION_IDS.edit) observeLayerWrite?.({ result: pending });
    // The folder import's own reads; the Uploads pane then reads the new images separately.
    if (id === DESIGN_ACTION_IDS.assetsImportRepoFolder) {
      const operands = () => readPaths.slice(firstRead);
      folderImportReads = pending.then(operands, operands);
    }
    if (id === DESIGN_ACTION_IDS.edit && holdReceipt) {
      holdReceipt = false;
      return pending.then(async receipt => {
        await firstSaveReceipt.promise;
        return receipt;
      });
    }
    return pending;
  } });
  let studio = await openStudio();

  expect(studio.executeAction).toHaveBeenCalledWith(DESIGN_ACTION_IDS.read, { ref: REPO, includeAssets: 'scene' }, expect.anything());
  await expect(pending).resolves.toMatchObject({ title: 'Checkout Work' });
  expect(studio.root.querySelector('#work')?.getAttribute('data-design-open'), studio.root.querySelector('#status')?.textContent ?? '').toBe('');
  expect(repoHeadline(studio.root).textContent).toBe('From Git');
  const checkoutStatus = () => studio.root.querySelector('.dce-checkout-group [role="status"]');
  const openedHash = computeSha256HexDigest(Uint8Array.from(manifestBytes)).slice(0, 7);
  if (checkChrome) {
    const checkoutIdentity = studio.root.querySelector('.dce-band [role="note"]');
    expect.soft(checkoutIdentity?.textContent ?? '', 'MATCHING_PROJECT_CHECKOUT_SHOWN').toContain('Checkout Design');
    expect.soft(checkoutIdentity?.textContent ?? '', 'WORK_FOLDER_SHOWN').toContain('pricing');
    expect.soft(checkoutStatus()?.textContent ?? '', 'OPENED_MANIFEST_REVISION_SHOWN').toContain(openedHash);
    await act(async () => studio.root.querySelector<HTMLButtonElement>('button[aria-label="Open file"]')?.click());
    expect.soft(studio.openResource, 'EXACT_MANIFEST_OPENS_AS_RAW_TEXT').toHaveBeenCalledWith({
      kind: 'workspace_file', workspaceId: REPO.workspaceId, machineId: REPO.machineId, path: REPO.path, viewer: 'text',
    }, expect.anything());
  }
  await setRepoHeadline(studio.root, 'First edit');
  const firstSave = written;
  await expect(firstSave, 'First edit reached disk before its receipt is delivered').resolves.toMatchObject({
    frameRevision: expect.any(Number), repoSaveBasis: expect.anything(),
  });
  expect(await readFile(framePath, 'utf8')).toContain('First edit');
  await setRepoHeadline(studio.root, 'Second edit');
  expect(repoHeadline(studio.root).textContent).toBe('Second edit');
  expect(written).toBe(firstSave);
  expect(await readFile(framePath, 'utf8')).toContain('First edit');
  await act(async () => firstSaveReceipt.resolve());
  expect(written).not.toBe(firstSave);
  await act(async () => { await expect(written, 'Second edit').resolves.toMatchObject({ frameRevision: expect.any(Number) }); });
  expect(await readFile(framePath, 'utf8')).toContain('Second edit');
  expect(await readFile(manifestPath)).toEqual(manifestBytes);
  if (checkChrome) {
    const savedHash = computeSha256HexDigest(Uint8Array.from(await readFile(framePath))).slice(0, 7);
    expect(savedHash).not.toBe(openedHash);
    expect.soft(checkoutStatus()?.textContent ?? '', 'ACKNOWLEDGED_FILE_REVISION_SHOWN').toContain(savedHash);
    return;
  }
  let external = (await readFile(framePath, 'utf8'))
    .replace('Second edit', 'External edit')
    .replace('In the checkout', 'Kept from the checkout');
  if (recovery === 'delete after Undo') {
    external = external.replace(/(\n<\/div>\s*)$/, '\n  <span data-node-id="checkout-added">Added outside Studio</span>$1');
    expect(external).toContain('Added outside Studio');
  }
  if (conflictingOrder) {
    external = external.replace(/(<div\b[^>]*\bdata-node-id="headline"[^>]*>[\s\S]*?<\/div>)(\s*)(<span\b[^>]*\bdata-node-id="subtitle"[^>]*>[\s\S]*?<\/span>)/u, '$3$2$1');
    expect(external.indexOf('data-node-id="subtitle"')).toBeLessThan(external.indexOf('data-node-id="headline"'));
  }
  await writeFile(framePath, external);
  await setRepoHeadline(studio.root, 'Unsaved draft');
  if (conflictingOrder) {
    await act(async () => button(studio.root, 'Actions for Extra').click());
    await act(async () => button(studio.root, 'Move up').click());
  }
  await act(async () => { await expect(pending).rejects.toMatchObject({ code: 'version_mismatch' }); });
  expect(await readFile(framePath, 'utf8')).toBe(external);
  expect(repoHeadline(studio.root).textContent).toBe('Unsaved draft');
  const presentedRefusal = presentations.find(cause => !cause.ok && cause.errorCode === 'version_mismatch');
  expect.soft(presentedRefusal, 'CHECKOUT_SAVE_OWNER_REFUSAL_REACHES_HOST').toMatchObject({
    ok: false, errorCode: 'version_mismatch', details: { frameRevision: expect.any(Number) },
  });
  await act(async () => hostNotice.resolve(presentation));
  const notice = studio.root.querySelector('.dce-repo-notice');
  expect.soft(notice?.textContent, 'CHECKOUT_SAVE_OWNER_PRESENTATION_IS_VISIBLE').toContain(presentation.reason);
  expect.soft(notice?.textContent, 'CHECKOUT_SAVE_OWNER_RECOVERY_IS_VISIBLE').toContain(presentation.nextStep);
  expect.soft(notice?.querySelector('details')?.textContent, 'CHECKOUT_SAVE_OWNER_DIAGNOSTICS_ARE_AVAILABLE').toContain('version_mismatch');
  expect(button(studio.root, 'Undo').disabled).toBe(false);
  checkoutOffline = true;
  await act(async () => {
    button(studio.root, 'Refresh').click();
  });
  expect.soft(presentations.find(cause => !cause.ok && cause.errorCode === 'source_unavailable'),
    'CHECKOUT_REFRESH_OWNER_REFUSAL_REACHES_HOST').toMatchObject({
    ok: false, errorCode: 'source_unavailable', requestId: 'offline-refresh',
    details: { machineId: REPO.machineId, requestId: 'offline-refresh' }, remediation: { kind: 'retry' },
  });
  expect.soft(studio.root.querySelector('#status')?.textContent).toContain(offlinePresentation.nextStep);
  expect(repoHeadline(studio.root).textContent).toBe('Unsaved draft');
  expect(studio.root.querySelector('.dce-repo-notice')?.textContent).toContain(presentation.reason);
  expect(await readFile(framePath, 'utf8')).toBe(external);
  checkoutOffline = false;
  const refresh = Promise.withResolvers<{ result: Promise<JsonValue | null> }>();
  observeRead = refresh.resolve;
  await act(async () => {
    button(studio.root, 'Refresh').click();
    const { result } = await refresh.promise;
    await expect(result).resolves.toMatchObject({ title: 'Checkout Work' });
  });
  if (conflictingOrder) {
    const layerOrder = () => [...studio.root.querySelector(`[data-dce-placement="${FRAME}:mobile"]`)!.shadowRoot!
      .querySelectorAll('[data-sc-layer]')].map(layer => layer.getAttribute('data-sc-layer'))
      .filter(id => id === 'headline' || id === 'subtitle' || id === 'extra');
    expect(layerOrder()).toEqual(['subtitle', 'headline', 'extra']);
    await act(async () => button(studio.root, 'Undo').click());
    expect(layerOrder()).toEqual(['headline', 'extra', 'subtitle']);
    const beforeSave = pending;
    await act(async () => button(studio.root, 'Save draft').click());
    expect(pending).toBe(beforeSave);
    const liveManifest = decodeDesignRepoManifest(await readFile(manifestPath)).value;
    const liveFrame = join(dirname(manifestPath), liveManifest.frames[FRAME]!.file);
    await expect(readFile(liveFrame, 'utf8')).resolves.toBe(external);
    expect(layerOrder()).toEqual(['headline', 'extra', 'subtitle']);
    expect(button(studio.root, 'Save copy to Happier Home').disabled).toBe(false);
    return;
  }
  expect(repoHeadline(studio.root).textContent).toBe('External edit');
  const afterRefresh = pending;
  await act(async () => button(studio.root, 'Undo').click());
  expect(repoHeadline(studio.root).textContent).toBe('Unsaved draft');
  expect(pending).toBe(afterRefresh);
  expect(await readFile(framePath, 'utf8')).toBe(external);
  if (recovery === 'delete after Undo') {
    const subtitle = studio.root.querySelector(`[data-dce-placement="${FRAME}:mobile"]`)?.shadowRoot
      ?.querySelector<HTMLElement>('[data-sc-layer="subtitle"]');
    expect(subtitle?.textContent?.trim()).toBe('In the checkout');
    await act(async () => {
      subtitle!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true, buttons: 1, clientX: 5, clientY: 5 }));
      subtitle!.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, composed: true, clientX: 5, clientY: 5 }));
      subtitle!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, clientX: 5, clientY: 5 }));
    });
    await act(async () => {
      const deletion = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
      studio.root.querySelector('.dce')!.dispatchEvent(deletion);
      expect(deletion.defaultPrevented).toBe(true);
    });
    expect(pending, 'THE_NEXT_EDIT_AFTER_UNDO_REACHES_CHECKOUT_RESTORE').not.toBe(afterRefresh);
    await act(async () => { await expect(pending).resolves.toMatchObject({ repoSaveBasis: expect.anything() }); });
    const manifestAfterRestore = decodeDesignRepoManifest(await readFile(manifestPath)).value;
    const restoredFrame = await readFile(join(dirname(manifestPath), manifestAfterRestore.frames[FRAME]!.file), 'utf8');
    expect(restoredFrame).toContain('Unsaved draft');
    expect(restoredFrame).toContain('Added outside Studio');
    expect(restoredFrame).not.toContain('Kept from the checkout');
    await studio.unmount();
    studio = await openStudio();
    await act(async () => { await expect(pending).resolves.toMatchObject({ title: 'Checkout Work' }); });
    const reopenedFrame = studio.root.querySelector(`[data-dce-placement="${FRAME}:mobile"]`)?.shadowRoot;
    expect(repoHeadline(studio.root).textContent).toBe('Unsaved draft');
    expect(reopenedFrame?.querySelector('[data-sc-layer="checkout-added"]')?.textContent?.trim()).toBe('Added outside Studio');
    expect(reopenedFrame?.querySelector('[data-sc-layer="subtitle"]')).toBeNull();
    return;
  }
  await act(async () => button(studio.root, 'Save draft').click());
  await act(async () => { await expect(pending).resolves.toMatchObject({ repoSaveBasis: expect.anything() }); });
  const restored = external.replace('External edit', 'Unsaved draft');
  expect(await readFile(framePath, 'utf8')).toBe(restored);
  expect(await readFile(manifestPath)).toEqual(manifestBytes);
  await studio.unmount();
  studio = await openStudio();
  await act(async () => {
    await expect(pending).resolves.toMatchObject({ title: 'Checkout Work' });
  });
  expect(repoHeadline(studio.root).textContent).toBe('Unsaved draft');

  const image = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const originalSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>example()</script><path d="M0 0L1 1"/></svg>');
  await mkdir(join(directory, 'icons'));
  await writeFile(join(directory, 'icons/mark.png'), image);
  await writeFile(join(directory, 'icons/mark.svg'), originalSvg);
  const uploads = await openInsertPanel(studio.root, 'uploads');
  await act(async () => insertChoice(uploads, 'Import assets…').click());
  const form = studio.root.querySelector<HTMLFormElement>('form[aria-label="Import assets"]')!;
  expect(form).not.toBeNull();
  const folder = form.querySelector<HTMLInputElement>('input')!;
  folder.value = '../outside';
  await act(async () => {
    button(form, 'Import').click();
    await Promise.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'access_denied' });
  });
  expect(form.querySelector('[role="alert"]')).not.toBeNull();
  expect(await readFile(manifestPath)).toEqual(manifestBytes);
  folder.value = 'icons';
  readPaths.length = 0;
  form.querySelector<HTMLSelectElement>('select[name="folder-svg-mode"]')!.value = 'keep-original';
  await act(async () => {
    button(form, 'Import').click();
    await Promise.resolve();
    await expect(pending).resolves.toMatchObject({ assetIds: [expect.any(String), expect.any(String)] });
  });
  const frameOperand = REPO.path.slice(0, REPO.path.lastIndexOf('/') + 1) + manifest.frames[FRAME]!.file;
  const importReads = await folderImportReads!;
  expect.soft({
    manifest: importReads.filter(path => path === REPO.path).length,
    frame: importReads.filter(path => path === frameOperand).length,
  }, 'FOLDER_IMPORT_REUSES_ITS_ADMITTED_MANIFEST').toEqual({ manifest: 1, frame: 1 });
  const imported = decodeDesignRepoManifest(await readFile(manifestPath)).value;
  const asset = Object.values(imported.assets).find(item => item.mime === 'image/png');
  const original = Object.values(imported.assets).find(item => item.mime === 'image/svg+xml');
  expect(await readFile(join(dirname(manifestPath), original!.file))).toEqual(Buffer.from(originalSvg));
  await writeFile(join(directory, 'icons/mark.png'), Uint8Array.of(...image, 1));
  expect(new Uint8Array(await readFile(join(dirname(manifestPath), asset!.file)))).toEqual(image);
  expect(await readFile(framePath, 'utf8')).toBe(restored);
  const nextLayerWrite = Promise.withResolvers<{ result: Promise<JsonValue | null> }>();
  observeLayerWrite = nextLayerWrite.resolve;
  await setRepoHeadline(studio.root, 'Edit after import');
  await act(async () => {
    await expect((await nextLayerWrite.promise).result).resolves.toMatchObject({ frameRevision: expect.any(Number) });
  });
  observeLayerWrite = undefined;
  expect(await readFile(framePath, 'utf8')).toContain('Edit after import');

  const externalManifest = Buffer.from(JSON.stringify({ ...imported, title: 'Edited outside Studio' }) + '\n');
  beforeManifestReplace = () => writeFile(manifestPath, externalManifest);
  const reopenedUploads = await openInsertPanel(studio.root, 'uploads');
  await act(async () => insertChoice(reopenedUploads, 'Import assets…').click());
  const nextForm = studio.root.querySelector<HTMLFormElement>('form[aria-label="Import assets"]')!;
  nextForm.querySelector<HTMLInputElement>('input')!.value = 'icons';
  await act(async () => {
    button(nextForm, 'Import').click();
    await Promise.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'version_mismatch' });
  });
  expect(await readFile(manifestPath)).toEqual(externalManifest);
  expect.soft(presentations.filter(cause => !cause.ok && cause.errorCode === 'version_mismatch'),
    'CHECKOUT_SECOND_REFUSAL_REACHES_HOST_BEFORE_REFRESH').toHaveLength(2);
  const externalRefresh = Promise.withResolvers<{ result: Promise<JsonValue | null> }>();
  observeRead = externalRefresh.resolve;
  await act(async () => {
    button(studio.root, 'Refresh').click();
    await expect((await externalRefresh.promise).result).resolves.toMatchObject({ title: 'Edited outside Studio' });
  });
  await act(async () => lateNotice.resolve({ ...presentation, reason: 'Stale presentation from the previous checkout basis' }));
  expect(studio.root.querySelector('.dce-repo-notice')).toBeNull();
});

it.each(['full', 'scalar'] as const)('uses the checkout revision of a same-mode sibling after a %s layer receipt', async receipt => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-design-studio-token-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const disk = await openLocalWorktreeCheckout({ rootPath: directory, accessPolicy: OS_USER_FILESYSTEM_ACCESS_POLICY });
  if (!disk) throw new Error('Temporary checkout could not be opened.');
  const checkout = { ...disk, async readFiles(paths: readonly string[]) {
    return (await disk.readFiles(paths)).map(bytes => bytes && Uint8Array.from(bytes));
  } };
  const sibling = 'checkout';
  const work = repoWork('Source frame', 58);
  const mode = work.themeModes[0]!;
  const modeId = mode.id;
  const tokenName = 'queued-accent';
  const tokenKey = `--sc-${tokenName}`;
  expect(mode.tokens).not.toHaveProperty(tokenKey);
  work.frames[FRAME]!.modeId = modeId;
  const repo = { issue: () => {}, frameStyles: () => {} };
  work.frames[FRAME]!.layerTree = importDesignHtml('<div data-node-id="headline" style="color:#ff5500">Pricing heading</div>', { repo });
  work.frames[sibling]!.modeId = modeId;
  work.frames[sibling]!.layerTree = importDesignHtml('<div data-node-id="sibling">Sibling frame</div>', { repo });
  await copyDesignWorkToRepo(checkout, { ref: REPO, title: 'Checkout tokens', work });

  const accountScope = { serverId: 'home', accountId: 'designer' };
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    worktreeEnvironment: { readDotenv: async () => undefined, listDotenv: async () => undefined,
      admitCheckout: async ({ machineId, workspaceId }) =>
        machineId === REPO.machineId && workspaceId === REPO.workspaceId ? checkout : undefined },
  } });
  const actions = { async execute(id: string | { localId: string }, value: JsonValue, options?: ActionExecutionOptions) {
    if (typeof id === 'string') throw new Error(`Unexpected Home Action ${id}`);
    expect(options?.machineId).toBe(REPO.machineId);
    return daemon.invokeAction(id.localId, value, { surface: 'plugin', requesterAccount: { accountId: accountScope.accountId } });
  } } as ActionsService;
  const storage = { account: { kv: { async get() { return null; } } } } as StorageService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions, storage } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  const invoke = (id: string, value: unknown) => account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope });
  const wroteToken = Promise.withResolvers<JsonValue | null>();
  const releaseToken = Promise.withResolvers<void>();
  let siblingEdit: { request: unknown; result: Promise<JsonValue | null> } | undefined;
  const sceneReads = vi.fn();
  onTestFinished(() => releaseToken.resolve());
  const studio = await mountStudio({ subPath: REPO_PATH, workAction: async (id, value) => {
    const result = invoke(id, value);
    if (id !== DESIGN_ACTION_IDS.edit) {
      if (id === DESIGN_ACTION_IDS.read) sceneReads();
      return result;
    }
    if ((value as { frameId?: string }).frameId === FRAME) {
      void result.then(wroteToken.resolve, wroteToken.reject);
      await releaseToken.promise;
      const saved = await result;
      if (receipt === 'scalar' && saved && typeof saved === 'object' && !Array.isArray(saved)) {
        const { frameRevisions: _frameRevisions, ...scalar } = saved;
        return scalar;
      }
    } else siblingEdit = { request: value, result };
    return result;
  } });

  const read = () => invoke(DESIGN_ACTION_IDS.read, { ref: REPO, includeAssets: 'scene' });
  const initialWork = DesignRepoWorkReadResultSchema.parse(await read()).work;
  const initialSource = initialWork.frames[FRAME]!;
  const initialSibling = initialWork.frames[sibling]!;
  expect(initialSource.modeId).toBe(modeId);
  expect(initialSibling.modeId).toBe(modeId);
  // The optimistic token fold would advance this sibling. The saved frame bytes do not change.
  expect(initialSource.frameRevision + 1).toBeGreaterThan(initialSibling.frameRevision);
  const layer = repoHeadline(studio.root);
  await act(async () => {
    for (const type of ['pointerdown', 'pointerup']) {
      layer.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, button: 0,
        buttons: type === 'pointerdown' ? 1 : 0, clientX: 20, clientY: 20, altKey: true }));
    }
  });
  await act(async () => button(studio.root, 'Make token').click());
  const token = studio.root.querySelector<HTMLInputElement>('input[placeholder="token-name"]')!;
  expect(token).not.toBeNull();
  await typeInto(token, tokenName);
  await act(async () => token.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(studio.executeAction, 'Make token reaches the checkout Action').toHaveBeenCalledWith(
    DESIGN_ACTION_IDS.edit, expect.objectContaining({ frameId: FRAME, operations: [
      expect.objectContaining({ op: 'make_token', token: tokenKey }),
    ] }), expect.anything(),
  );
  await expect(wroteToken.promise).resolves.toMatchObject({ repoSaveBasis: expect.anything() });
  const writtenWork = DesignRepoWorkReadResultSchema.parse(await read()).work;
  const observedSibling = writtenWork.frames[sibling]!.frameRevision;
  expect(observedSibling).toBe(initialSibling.frameRevision);
  expect(writtenWork.themeModes.find(mode => mode.id === modeId)?.tokens).toHaveProperty(tokenKey);
  sceneReads.mockClear();

  const siblingLayer = (root: HTMLElement) => root.querySelector(`[data-dce-placement^="${sibling}:"]`)
    ?.shadowRoot?.querySelector<HTMLElement>('[data-sc-layer="sibling"]');
  const node = siblingLayer(studio.root)!;
  await act(async () => {
    node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(node.getAttribute('contenteditable')).toBe('plaintext-only');
    node.textContent = 'Sibling after token';
    node.dispatchEvent(new FocusEvent('blur'));
  });
  await act(async () => releaseToken.resolve());
  const second = await vi.waitFor(() => {
    expect(siblingEdit, 'The queued sibling edit reaches the checkout Action').toBeDefined();
    return siblingEdit!;
  });
  expect(second.request).toMatchObject({ frameId: sibling });
  expect.soft(second.request, 'SAME_MODE_SIBLING_EDIT_USES_ACKNOWLEDGED_REVISION')
    .toMatchObject({ expectedFrameRevision: observedSibling });
  await act(async () => {
    const saved = await second.result.catch((cause: unknown) => ({ cause: cause instanceof PluginError ? cause.code : cause }));
    expect(saved).toMatchObject({ frameRevision: expect.any(Number) });
  });
  expect(sceneReads).toHaveBeenCalledTimes(receipt === 'scalar' ? 1 : 0);
  await studio.unmount();
  const reopened = await mountStudio({ subPath: REPO_PATH, workAction: invoke });
  expect(siblingLayer(reopened.root)?.textContent).toBe('Sibling after token');
});

it('inserts a local image whose base64 would overflow the Action envelope into the selected checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-design-studio-upload-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const disk = await openLocalWorktreeCheckout({ rootPath: directory, accessPolicy: OS_USER_FILESYSTEM_ACCESS_POLICY });
  if (!disk) throw new Error('Temporary checkout could not be opened.');
  const checkout = { ...disk, async readFiles(paths: readonly string[]) {
    return (await disk.readFiles(paths)).map(bytes => bytes && Uint8Array.from(bytes));
  } };
  await copyDesignWorkToRepo(checkout, { ref: REPO, title: 'Checkout upload', work: repoWork('From Git', 58) });
  let attached: Blob | undefined;
  let receives = 0;
  const accountScope = { serverId: 'home', accountId: 'designer' };
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    fs: { async receiveUpload(source: { sizeBytes: number; sha256: string }) {
      if (!attached || attached.size !== source.sizeBytes) throw new PluginError({ code: 'filesystem_transfer_custody_required' });
      receives += 1;
      const received = new Uint8Array(await attached.arrayBuffer());
      expect(computeSha256HexDigest(received)).toBe(source.sha256);
      return received;
    } } as PluginServices['fs'],
    worktreeEnvironment: { readDotenv: async () => undefined, listDotenv: async () => undefined,
      admitCheckout: async ({ machineId, workspaceId }) =>
        machineId === REPO.machineId && workspaceId === REPO.workspaceId ? checkout : undefined },
  } });
  const actions = { async execute(id: string | { localId: string }, input: JsonValue, options?: ActionExecutionOptions) {
    if (typeof id === 'string') throw new Error(`Unexpected Home Action ${id}`);
    expect(options?.machineId).toBe(REPO.machineId);
    return daemon.invokeAction(id.localId, input, { surface: 'plugin', requesterAccount: { accountId: accountScope.accountId } });
  } } as ActionsService;
  const storage = { account: { kv: { async get() { return null; } } } } as StorageService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions, storage } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  const opened = Promise.withResolvers<unknown>();
  const write = Promise.withResolvers<unknown>();
  const studio = await mountStudio({ fileViewer: { owner: 'project', checkout: REPO }, actionFileUploads: true, workAction: async (id, value, options) => {
    // Apply the shared Action request ceiling at this test's wire boundary.
    if (Buffer.byteLength(JSON.stringify({ v: 1, input: value })) > EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES) {
      const error = new PluginError({ code: 'request_too_large' });
      write.resolve(error);
      throw error;
    }
    if (id === DESIGN_ACTION_IDS.edit) attached = options?.file;
    const result = account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope });
    if (id === DESIGN_ACTION_IDS.read) void result.then(opened.resolve, opened.reject);
    if (id === DESIGN_ACTION_IDS.edit) void result.then(write.resolve, write.resolve);
    return result;
  } });
  await act(async () => { await expect(opened.promise).resolves.toMatchObject({ title: 'Checkout upload' }); });
  const bytes = new Uint8Array(Math.floor(EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES * 3 / 4) + 1);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  // The composed assertion is saved bytes and the inserted layer. Skip jsdom's
  // synchronous URL parsing for the synthetic image bytes at its DOM boundary.
  const setAttribute = Element.prototype.setAttribute;
  const imageSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!.set!;
  const skipImageDecode = (value: string) => value.startsWith('data:image/png;base64,')
    && value.length > EXTERNAL_ACTION_HTTP_BODY_LIMIT_BYTES ? 'data:image/png;base64,' : value;
  const attributeBoundary = vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
    setAttribute.call(this, name, name === 'src' && this.localName === 'img' ? skipImageDecode(value) : value);
  });
  const sourceBoundary = vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLImageElement, value) {
    imageSource.call(this, skipImageDecode(value));
  });
  onTestFinished(() => { attributeBoundary.mockRestore(); sourceBoundary.mockRestore(); });
  const image = new File([bytes], 'hero.png', { type: 'image/png' });
  Object.defineProperty(image, 'arrayBuffer', { value: async () => bytes.buffer });
  const uploads = await openInsertPanel(studio.root, 'uploads');
  await act(async () => insertChoice(uploads, 'Import assets…').click());
  const picker = studio.root.querySelector<HTMLInputElement>('input[type="file"][aria-label="Import assets"]');
  if (!picker) throw new Error(`The selected checkout did not show an image picker: ${studio.root.querySelector('#status')?.textContent}`);
  Object.defineProperty(picker, 'files', { value: [image] });
  await act(async () => {
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(receives).toBe(0);
  await act(async () => button(studio.root, 'Import into design').click());
  await vi.waitFor(() => {
    expect(studio.root.querySelector('#status')?.textContent ?? '').toBe('');
    expect(receives).toBe(1);
  });
  await act(async () => {
    expect(await write.promise).toMatchObject({ frameRevision: expect.any(Number) });
  });
  expect(receives).toBe(1);
  const manifestPath = join(directory, REPO.path);
  const manifest = decodeDesignRepoManifest(await readFile(manifestPath)).value;
  const [pickedAsset] = Object.entries(manifest.assets);
  if (!pickedAsset) throw new Error('The saved Work has no image asset.');
  const [assetId, asset] = pickedAsset;
  expect(asset.mime).toBe('image/png');
  expect(computeSha256HexDigest(Uint8Array.from(await readFile(join(dirname(manifestPath), asset.file))))).toBe(computeSha256HexDigest(bytes));
  const frame = manifest.frames[FRAME]!;
  expect(frame.assetIds).toEqual([assetId]);
  expect(await readFile(join(dirname(manifestPath), frame.file), 'utf8')).toContain('hero.png');
}, 30_000);

it('edits a clean repo frame and confirms just one affected file in the stripped preview', async () => {
  const writes: unknown[] = [];
  const work = repoWork('Safe preview', 19);
  work.frames.checkout!.layerTree = importDesignHtml('<div data-node-id="checkout-title">Checkout</div>');
  const other = 'frames/onboarding.html';
  const head = repoOpen(work, '4', [
    { code: 'unsupported_markup', frameId: FRAME, file: FILE, line: 12, message: 'This element is not supported.' },
    { code: 'unsupported_markup', frameId: 'onboarding', file: other, line: 6, message: 'This element is not supported.' },
  ]);
  const studio = await mountStudio({ subPath: REPO_PATH, async workAction(id, value) {
    if (id === DESIGN_ACTION_IDS.read) return head;
    if (id !== DESIGN_ACTION_IDS.edit) throw new Error(id);
    writes.push(value);
    return { frameRevision: 32, repoSaveBasis: repoBasis('5'), result: { inverse: [] } };
  } });
  expect(studio.root.querySelector('#work [role="alert"]')?.textContent).toContain(`${FILE}:12`);
  const layer = repoHeadline(studio.root);
  await act(async () => layer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true })));
  expect(layer.hasAttribute('contenteditable')).toBe(false);
  expect(writes).toHaveLength(0);
  const clean = studio.root.querySelector('[data-dce-placement^="checkout:"]')?.shadowRoot?.querySelector<HTMLElement>('[data-sc-layer]');
  expect(clean).toBeDefined();
  await act(async () => {
    clean!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    expect(clean!.getAttribute('contenteditable')).toBe('plaintext-only');
    clean!.textContent = 'Clean edit';
    clean!.dispatchEvent(new FocusEvent('blur'));
  });
  expect(writes[0]).toMatchObject({ ref: REPO, frameId: 'checkout', repoSaveBasis: repoBasis('4') });
  expect(writes[0]).not.toHaveProperty('confirmUnsupportedMarkup');
  const confirm = (file: string) => studio.root.querySelector<HTMLButtonElement>(`[aria-label="Edit stripped preview for ${file}"]`);
  await act(async () => confirm(FILE)!.click());
  await setRepoHeadline(studio.root, 'Confirmed edit');
  expect(writes[1]).toMatchObject({ ref: REPO, frameId: FRAME, repoSaveBasis: repoBasis('5'), confirmUnsupportedMarkup: [FILE] });
  expect(confirm(other)).not.toBeNull();
});

it('keeps the repo draft available to copy when checkout write admission refuses editing', async () => {
  const head = repoOpen(repoWork('In Git', 58), '1');
  const studio = await mountStudio({ subPath: REPO_PATH, async workAction(id) {
    if (id === DESIGN_ACTION_IDS.read) return head;
    if (id !== DESIGN_ACTION_IDS.edit) throw new Error(id);
    throw new PluginError({ code: 'access_denied' });
  } });

  await setRepoHeadline(studio.root, 'Unsaved headline');
  expect(repoHeadline(studio.root).textContent).toBe('Unsaved headline');
  expect(studio.root.querySelector('[role=alert]')?.textContent).toContain('read-only');
  expect(button(studio.root, 'Save copy to Happier Home').disabled).toBe(false);
  await act(async () => repoHeadline(studio.root).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true })));
  expect(repoHeadline(studio.root).hasAttribute('contenteditable')).toBe(false);
});

it('keeps offline recovery on the exact checkout and consumes the canonical Project destination', async () => {
  const project = { projectKey: 'pricing-project', name: 'Pricing', checkout: {
    serverId: 'home', workspaceId: REPO.workspaceId, machineId: REPO.machineId, rootPath: '/projects/pricing',
  } };
  const href = '/host-owned-project-destination';
  const studio = await mountStudio({ subPath: REPO_PATH, launchInput: { project }, async workAction(id, input) {
    if (id === 'projects.pages.list') {
      expect(input).toEqual({ workspaceRefId: REPO.workspaceId, serverId: 'home' });
      // Host transport supplies the real page catalog contract; Design consumes its opaque href.
      return ProjectPagesListOutputV1Schema.parse({ pages: [{ id: 'other', title: 'Other page', icon: 'edit', kind: 'plugin',
        href: '/other-project-page', disabledReason: null, destination: { pluginId: 'other.plugin', localId: DESIGN_PAGE_ID } },
        { id: 'design', title: 'Design', icon: 'edit', kind: 'plugin', href, disabledReason: null,
        destination: { pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_PAGE_ID } }] });
    }
    if (id === 'workspace.tabs.open') return { ok: true };
    throw new PluginError({ code: 'source_unavailable' });
  } });
  expect(studio.root.querySelector('#status')?.textContent).toContain('can’t be reached');
  // Words and ways on, not the file path or the computer's number.
  expect(studio.root.textContent).not.toContain(REPO.machineId);
  expect(studio.root.textContent).not.toContain(REPO.path);
  // No discovery or substitute checkout is attempted until the person presses Back.
  expect(studio.executeAction.mock.calls.map(([id]) => id)).toEqual([DESIGN_ACTION_IDS.read]);
  await act(async () => button(studio.root, 'Back to Pricing').click());
  expect(studio.executeAction.mock.calls.filter(([id]) => id === 'workspace.tabs.open').map(([, input]) => input))
    .toEqual([{ href }]);
  await act(async () => button(studio.root, 'Retry').click());
  expect(studio.executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.read).map(([, input]) => input)).toEqual([
    { ref: REPO, includeAssets: 'scene' }, { ref: REPO, includeAssets: 'scene' },
  ]);
});

it('keeps the unavailable Work ref until an explicit checkout choice and reopens its path in that accepted checkout', async () => {
  const checkout = { serverId: 'home', workspaceId: 'accepted-b', machineId: 'machine-b', rootPath: '/repo' };
  const next = { ...REPO, workspaceId: checkout.workspaceId, machineId: checkout.machineId };
  const choose = vi.fn<PluginUiHostApi['selectActionInput']>()
    .mockResolvedValueOnce({ kind: 'cancelled' })
    .mockResolvedValueOnce({ kind: 'projectCheckout', checkout });
  const studio = await mountStudio({ subPath: REPO_PATH, selectActionInput: choose, async workAction(id, value) {
    expect(id).toBe(DESIGN_ACTION_IDS.read);
    const ref = (value as { ref: typeof REPO }).ref;
    if (ref.workspaceId === REPO.workspaceId) throw new PluginError({ code: 'source_unavailable' });
    expect(ref).toEqual(next);
    return repoOpen(repoWork('Chosen checkout Work', 91), '9');
  } });
  expect(choose).not.toHaveBeenCalled();
  expect(studio.executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.read)).toHaveLength(1);
  await act(async () => button(studio.root, 'Choose checkout').click());
  expect(studio.replacePageLocation).not.toHaveBeenCalled();
  expect(studio.executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.read)).toHaveLength(1);
  await act(async () => button(studio.root, 'Choose checkout').click());
  expect(choose).toHaveBeenLastCalledWith({ hostAction: { action: 'externalActionTarget', projection: 'projectCheckout' },
    projectQuery: { kind: 'saved' } }, { signal: expect.any(AbortSignal) });
  expect(studio.replacePageLocation).toHaveBeenLastCalledWith(
    `repo-work/${encodeURIComponent(next.workspaceId)}/${encodeURIComponent(next.machineId)}/${next.path}`,
    { signal: expect.any(AbortSignal), backLocation: REPO_PATH },
  );
  expect(repoHeadline(studio.root).textContent).toBe('Chosen checkout Work');
});

it.each(['Back result', 'Back failure', 'checkout picker failure', 'checkout route acknowledgment'] as const)(
  'ignores a stale %s after Retry opens the original Work', async pending => {
    const href = '/project/design';
    const checkout = { serverId: 'home', workspaceId: 'accepted-b', machineId: 'machine-b', rootPath: '/repo' };
    const catalog = Promise.withResolvers<ReturnType<typeof ProjectPagesListOutputV1Schema.parse>>();
    const picker = Promise.withResolvers<Awaited<ReturnType<PluginUiHostApi['selectActionInput']>>>();
    const location = Promise.withResolvers<void>();
    const retriedWork = Promise.withResolvers<ReturnType<typeof repoOpen>>();
    const back = pending === 'Back result' || pending === 'Back failure';
    const route = pending === 'checkout route acknowledgment';
    const selectActionInput: PluginUiHostApi['selectActionInput'] = () => route
      ? Promise.resolve({ kind: 'projectCheckout', checkout })
      : picker.promise;
    let reads = 0;
    let locationSignal: AbortSignal | undefined;
    const studio = await mountStudio({ subPath: REPO_PATH, selectActionInput,
      async replaceTo(subPath, signal) {
        locationSignal = signal;
        await location.promise;
        return subPath;
      },
      async workAction(id, value) {
        if (id === 'projects.pages.list') return catalog.promise;
        if (id === 'workspace.tabs.open') return { ok: true };
        expect(id).toBe(DESIGN_ACTION_IDS.read);
        if (++reads === 1) throw new PluginError({ code: 'source_unavailable' });
        if ((value as { ref: typeof REPO }).ref.workspaceId === checkout.workspaceId) {
          return repoOpen(repoWork('Stale checkout Work', 92), '3');
        }
        expect(value).toEqual({ ref: REPO, includeAssets: 'scene' });
        return retriedWork.promise;
      },
    });

    await act(async () => button(studio.root, back ? 'Back to Project' : 'Choose checkout').click());
    if (route) expect(studio.replacePageLocation).toHaveBeenCalledOnce();
    await act(async () => button(studio.root, 'Retry').click());
    const status = studio.root.querySelector('#status');
    expect(status?.getAttribute('aria-busy')).toBe('true');
    const refused = new PluginError({ code: 'source_unavailable' });
    await act(async () => {
      switch (pending) {
        case 'Back result':
          catalog.resolve(ProjectPagesListOutputV1Schema.parse({ pages: [{ id: 'design', title: 'Design',
            icon: 'edit', kind: 'plugin', href, disabledReason: null,
            destination: { pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_PAGE_ID } }] }));
          break;
        case 'Back failure':
          catalog.reject(refused);
          break;
        case 'checkout picker failure':
          picker.reject(refused);
          break;
        case 'checkout route acknowledgment':
          location.resolve();
          break;
      }
    });
    expect.soft(status?.getAttribute('aria-busy'), 'the active Retry retains its status').toBe('true');
    expect.soft(studio.executeAction.mock.calls.filter(([id]) => id === 'workspace.tabs.open'),
      'the retired panel cannot open a Project tab').toEqual([]);
    if (route) expect.soft(locationSignal?.aborted, 'the retired panel cancels pending host navigation').toBe(true);
    await act(async () => retriedWork.resolve(repoOpen(repoWork('Retried original Work', 91), '2')));
    expect(repoHeadline(studio.root).textContent).toBe('Retried original Work');
  },
);

it.each(['project', 'session'] as const)('opens the exact File Tree manifest in the %s Studio destination', async owner => {
  const { workspaceId, machineId, path } = REPO;
  const studio = await mountStudio({ fileViewer: { owner, checkout: { workspaceId, machineId, path } }, async workAction(id, value) {
    expect(id).toBe(DESIGN_ACTION_IDS.read);
    expect(value).toEqual({ ref: REPO, includeAssets: 'scene' });
    return repoOpen(repoWork('File Tree work', 91), '9');
  } });
  expect(repoHeadline(studio.root).textContent).toBe('File Tree work');
  expect(studio.executeAction).toHaveBeenCalledTimes(1);
});

it.each(['project', 'session'] as const)('reopens an alternate checkout from the %s File Tree in the Studio page', async owner => {
  const checkout = { serverId: 'home', workspaceId: 'accepted-b', machineId: 'machine-b', rootPath: '/repo' };
  const expected = { ...REPO, workspaceId: checkout.workspaceId, machineId: checkout.machineId };
  const viewer = await mountStudio({ fileViewer: { owner, checkout: REPO },
    // The Details binding can open Studio but has no page-local replacement.
    replaceTo: () => { throw new PluginError({ code: 'unavailable' }); },
    selectActionInput: async () => ({ kind: 'projectCheckout', checkout }),
    async workAction(id, value) {
      expect(id).toBe(DESIGN_ACTION_IDS.read);
      expect(value).toEqual({ ref: REPO, includeAssets: 'scene' });
      throw new PluginError({ code: 'source_unavailable' });
    },
  });
  await act(async () => button(viewer.root, 'Choose checkout').click());
  expect(viewer.openSurface).toHaveBeenCalledOnce();
  const [destination, input, options] = viewer.openSurface.mock.lastCall!;
  expect(destination).toBe(DESIGN_STUDIO_ID);
  expect(input).toBeUndefined();
  expect(viewer.replacePageLocation).not.toHaveBeenCalled();
  await viewer.unmount();

  const studio = await mountStudio({ subPath: options?.subPath, async workAction(id, value) {
    expect(id).toBe(DESIGN_ACTION_IDS.read);
    expect(value).toEqual({ ref: expected, includeAssets: 'scene' });
    return repoOpen(repoWork('Alternate checkout Work', 91), '9');
  } });
  expect(repoHeadline(studio.root).textContent).toBe('Alternate checkout Work');
});

it.each(['its Project', 'Design Home'] as const)('saves an Account Work copy to Git when the Work was opened from %s', async from => {
  const checkout = { serverId: 'home', workspaceId: REPO.workspaceId, machineId: REPO.machineId, rootPath: '/private/worktree' };
  const selectActionInput = vi.fn(async () => ({ kind: 'projectCheckout' as const, checkout }));
  const studio = await mountStudio({
    subPath: 'work/scratch', selectActionInput,
    ...(from === 'its Project' ? { launchInput: { project: { projectKey: 'pricing', name: 'Pricing', checkout } } } : {}),
    async workAction(id, value) {
      if (id === DESIGN_ACTION_IDS.copyToRepo) {
        expect(value).toEqual({ ref: { serverId: 'home', artifactId: 'scratch' }, target: REPO });
        return { ref: REPO };
      }
      if (id === DESIGN_ACTION_IDS.read) return repoOpen(repoWork('Repository copy', 91), '9');
      if (id === 'projects.list') return { v: 1, items: [], coverage: 'complete', truncated: false };
      throw new Error(id);
    },
  });
  await act(async () => studio.root.querySelector<HTMLButtonElement>('[aria-label*="rename or link to a Project"]')!.click());
  await act(async () => [...studio.root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find(candidate => candidate.textContent?.includes('Save a copy to a repository'))!.click());
  expect(selectActionInput).toHaveBeenCalledTimes(from === 'its Project' ? 0 : 1);
  const folder = studio.root.querySelector<HTMLInputElement>('input[name="folder"]')!;
  folder.value = 'pricing';
  await act(async () => button(studio.root, 'Save copy').click());
  expect(studio.replacePageLocation).toHaveBeenCalledWith(REPO_PATH, { backLocation: 'work/scratch', signal: expect.any(AbortSignal) });
  expect(repoHeadline(studio.root).textContent).toBe('Repository copy');
});

const LANDING: DesignStudioLaunch = {
  project: {
    projectKey: 'landing',
    name: 'Landing',
    sourceId: 'landing-source',
  },
};

it('sends the empty Studio root back to the native Design Home', async () => {
  const { openSurface, executeAction } = await mountStudio();
  expect(openSurface).toHaveBeenCalledWith(
    DESIGN_HOME_ID,
    undefined,
    expect.anything(),
  );
  expect(executeAction).not.toHaveBeenCalled();
});

it('keeps the Social post text when the Studio goes back to Design Home', async () => {
  const draft = { socialDraft: { text: 'Lumen 1.43 ships today.', draftId: 'draft-1' } };
  const { openSurface } = await mountStudio({ launchInput: draft });
  expect(openSurface).toHaveBeenCalledWith(DESIGN_HOME_ID, draft, expect.anything());
});

it('opens a saved Design System on system/<id> in its Soul preview, and its Back returns to Design Home', async () => {
  const { root, openSurface, openResource, publishCurrentUiContext } = await mountStudio({
    subPath: 'system/northstar',
  });
  // The page says which system it shows, so its tab carries that name.
  expect(publishCurrentUiContext).toHaveBeenLastCalledWith({ entity: { kind: 'design-system', label: 'Northstar', reference: { serverId: 'home', artifactId: 'northstar' } } });
  expect(root.textContent).toContain('Tokens');
  expect(root.textContent).toContain('Soul');
  await act(async () => button(root, 'Share').click());
  expect(openResource).toHaveBeenCalledWith({ kind: 'artifact', artifactId: 'northstar', presentation: 'share' }, expect.anything());
  await act(async () => button(root, 'Back').click());
  expect(openSurface).toHaveBeenCalledWith(
    DESIGN_HOME_ID,
    undefined,
    expect.anything(),
  );
});

it('L-3 puts the Back control and the system heading in the same phone toolbar', async () => {
  const { root } = await mountStudio({
    subPath: 'system/northstar',
    width: 390,
  });
  expect(
    button(root, 'Back').closest('header')?.querySelector('h1')?.textContent,
  ).toBe('Northstar');
});

it('H-4 keeps Type and Colour alongside Components in the phone Specimens tab', async () => {
  const { root } = await mountStudio({
    subPath: 'system/northstar',
    width: 390,
  });
  await act(async () => button(root, 'Specimens').click());
  const specimens = root.querySelector('[aria-label="System specimens"]');
  expect(specimens?.textContent).toContain('Colour and contrast');
  expect(specimens?.textContent).toContain('Foreground');
});

it('M-3 follows the host switching to dark and back while the Soul preview is open', async () => {
  const { root, setColorScheme } = await mountStudio({
    subPath: 'system/northstar',
  });
  const selectedMode = () =>
    [
      ...root.querySelectorAll(
        '[role="tablist"][aria-label="Specimen mode"] [aria-selected="true"]',
      ),
    ].map((tab) => tab.textContent);
  expect(selectedMode()).toEqual(['Light']);
  await setColorScheme('dark');
  expect(selectedMode()).toEqual(['Dark']);
});

it('M-N1 opens a design system saved as a Design package through the hosted byte carrier', async () => {
  const { root, binaryRequest } = await mountStudio({
    subPath: 'system/northstar',
    packagedSystem: true,
  });
  expect(root.querySelector('h1')?.textContent).toBe('Northstar');
  expect(
    binaryRequest.mock.calls.some(
      ([operation]) => operation.operation === 'artifact.blob.read',
    ),
  ).toBe(true);
});

it('imports a DESIGN.md through the Soul preview, saves it, and shows the saved system on its own location', async () => {
  const { root, executeAction, replacePageLocation } = await mountStudio({
    subPath: 'import',
    width: 390,
  });
  const picker = root.querySelector<HTMLInputElement>('input[type=file]')!;
  const markdown = '# Imported Soul\n\n## Voice\nShort and clear.';
  const file = Object.assign(new File([markdown], 'DESIGN.md'), {
    text: async () => markdown,
  });
  Object.defineProperty(picker, 'files', { value: [file] });
  await act(async () =>
    picker.dispatchEvent(new Event('change', { bubbles: true })),
  );
  expect(root.querySelector('h1')?.textContent).toBe('Imported Soul');
  await act(async () => button(root, 'Soul').click());
  await act(async () => button(root, 'Save').click());
  expect(executeAction).toHaveBeenCalledWith(
    'artifact.create',
    {
      header: { kind: DESIGN_SYSTEM_ARTIFACT_KIND_V1, title: 'Imported Soul' },
      body: expect.stringContaining('Short and clear.'),
    },
    expect.anything(),
  );
  expect(replacePageLocation).toHaveBeenCalledWith(
    'system/imported',
    expect.anything(),
  );
  expect(root.querySelectorAll('.dss-pv')).toHaveLength(1);
});

it('imports the selected Project checkout’s DESIGN.md through the Home starter and saves only from its preview', async () => {
  const primary = { serverId: 'home', workspaceId: 'landing-primary', machineId: 'primary', rootPath: '/work/primary' };
  const alternate = { serverId: 'home', workspaceId: 'landing-alternate', machineId: 'remote', rootPath: '/work/alternate' };
  const makeProject = (workspaceAddress: typeof primary, label: string) => ({
    serverId: 'home', rootPath: workspaceAddress.rootPath, label, machineId: workspaceAddress.machineId,
    workspaceAddress, projectKey: { serverId: 'home', id: workspaceAddress.workspaceId },
    project: { serverId: 'home', projectKey: 'landing' }, hidden: false, pinned: false, listed: true,
    reachable: true, worktrees: [],
  });
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    worktreeEnvironment: {
      readDotenv: async () => undefined,
      listDotenv: async () => undefined,
      async readFiles({ paths, ...scope }) {
        expect(scope).toEqual({ projectKey: 'landing', workspace: alternate });
        expect(paths).toEqual(['DESIGN.md']);
        return paths.map(path => path === 'DESIGN.md'
          ? new TextEncoder().encode('# Alternate Soul\n\n## Voice\nSpeak with warmth.')
          : undefined);
      },
    },
  } });
  const actions = { async execute(id: string | { localId: string }, value: JsonValue, options?: ActionExecutionOptions) {
    expect(id).toEqual({ pluginId: DESIGN_PLUGIN_ID, localId: DESIGN_ACTION_IDS.extract });
    expect(options?.machineId).toBe(alternate.machineId);
    return daemon.invokeAction(DESIGN_ACTION_IDS.extract, value, { surface: 'plugin' });
  } } as ActionsService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  const { root, executeAction, replacePageLocation } = await mountStudio({
    subPath: 'import',
    projects: [makeProject(primary, 'Landing primary'), makeProject(alternate, 'Landing alternate')],
    workAction: (id, value) => account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope: { serverId: 'home', accountId: 'designer' } }),
  });

  await act(async () => button(root, 'Choose Project checkout').click());
  const choice = [...root.querySelectorAll('button')].find(row => row.textContent?.includes('Landing alternate'));
  expect(choice).toBeDefined();
  await act(async () => choice!.click());
  await act(async () => button(root, 'Read DESIGN.md').click());

  expect(root.querySelector('h1')?.textContent).toBe('Alternate Soul');
  expect(root.textContent).toContain('Speak with warmth.');
  expect(executeAction.mock.calls.some(([id]) => id === 'artifact.create')).toBe(false);
  await act(async () => button(root, 'Save design system').click());
  expect(executeAction).toHaveBeenCalledWith(
    'artifact.create',
    {
      header: { kind: DESIGN_SYSTEM_ARTIFACT_KIND_V1, title: 'Alternate Soul' },
      body: expect.stringContaining('Speak with warmth.'),
    },
    expect.anything(),
  );
  expect(replacePageLocation).toHaveBeenCalledWith('system/imported', expect.anything());
});

it('says how to reopen a Project flow whose Project facts a restored page no longer has', async () => {
  const { root, executeAction } = await mountStudio({
    subPath: 'project/registry',
  });
  expect(root.querySelector('#status')?.textContent).toBe(
    'Open this from the Project’s Design tab.',
  );
  expect(executeAction).not.toHaveBeenCalled();
});

it.each([
  ['create', 'h2', 'New design system'],
  ['registry', 'h1', 'Design systems'],
])('opens the %s starter from Design Home without a Project', async (flow, heading, title) => {
  const { root, executeAction } = await mountStudio({ subPath: `systems/${flow}` });
  expect(root.querySelector(heading)?.textContent).toBe(title);
  expect(executeAction.mock.calls.some(([id]) => id === 'projects.sources.read')).toBe(false);
});

/** The host's media catalog as a mounted page receives it: online photos, an icon source with sets, and Store packs. */
function mediaCatalog() {
  const art = (body: string) => encodeBase64(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${body}</svg>`));
  const house = art('<path d="M3 11 12 4l9 7" stroke="currentColor" fill="none"/>');
  const ship = art('<circle cx="12" cy="12" r="9" fill="#f40"/>');
  const sources = {
    photo: [{ sourceId: 'happier.pexels', kind: 'photo' as const, name: 'Pexels', delivery: 'copied' as const },
      { sourceId: 'happier.pixabay', kind: 'photo' as const, name: 'Pixabay', delivery: 'copied' as const }],
    icon: [{ sourceId: 'iconify', kind: 'icon' as const, name: 'Iconify', delivery: 'copied' as const }],
    sticker: [{ sourceId: 'happier.packs', kind: 'sticker' as const, name: 'Packs', delivery: 'copied' as const, offline: true as const }],
  };
  const sets = [{ id: 'lucide', title: 'Lucide', rights: { label: 'ISC' } }, { id: 'ph', title: 'Phosphor', rights: { label: 'MIT' } }];
  const requests: Array<Parameters<NonNullable<StudioScenario['browseMedia']>>[0]> = [];
  const browseMedia = (async (request: Parameters<NonNullable<StudioScenario['browseMedia']>>[0]) => {
    requests.push(request);
    if (request.op === 'sources') return { kind: 'sources', sources: request.kinds.flatMap(kind => sources[kind as keyof typeof sources] ?? []) };
    if (request.op === 'acquire') return request.sourceId === 'happier.pexels'
      ? { kind: 'bytes', mediaType: 'image/png', contentBase64: PNG_2PX, rights: { label: 'Pexels License' }, credit: { text: 'Photo by Marco Silva on Pexels' } }
      : { kind: 'bytes', mediaType: 'image/svg+xml', contentBase64: request.sourceId === 'iconify' ? house : ship,
          rights: { label: 'ISC' }, credit: { text: request.sourceId === 'iconify' ? 'Lucide (ISC)' : 'Pine' } };
    if (request.kind === 'icon') {
      const items = ['lucide', 'ph'].filter(set => !request.collection || request.collection === set)
        .map(collection => ({ itemRef: `${collection}:house`, label: 'house', collection, previewUrl: `data:image/svg+xml;base64,${house}` }));
      return { kind: 'results', items: 'house'.includes(request.query) ? items : [], collections: sets };
    }
    if (request.kind === 'sticker') return { kind: 'results', collections: [{ id: 'ships', title: 'Ships', itemCount: 1, own: true }],
      items: [{ itemRef: 'ship', label: 'Red ship', collection: 'ships', previewUrl: `data:image/svg+xml;base64,${ship}` }] };
    return { kind: 'results', items: request.query ? [{ itemRef: 'night', label: 'City at night', previewUrl: 'https://images.unsplash.com/night',
      credit: { text: 'Marco Silva' } }] : [] };
  }) as NonNullable<StudioScenario['browseMedia']>;
  return { browseMedia, requests, house, ship };
}
const PNG_2PX = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4MSXiSJ4TQ56T4pIYcwAqkQVBjz5ZkAAAAABJRU5ErkJggg==';

const typeInto = (field: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

it('browses photos, icon sets and packs in the docked Insert panel and places them with their credit', async () => {
  const { browseMedia, requests } = mediaCatalog();
  const studio = await mountStudio({ subPath: 'work/scratch', browseMedia });
  const edits = () => studio.executeAction.mock.calls.filter(([id]) => id === DESIGN_ACTION_IDS.edit).map(([, value]) => value as Record<string, unknown>);

  const photos = await openInsertPanel(studio.root, 'photos');
  // A second real source shows the switch; nothing is searched for until there is a word.
  expect([...photos.querySelectorAll('[aria-label="Source"] [role=radio]')].map(item => item.textContent)).toEqual(['Pexels', 'Pixabay']);
  expect(photos.textContent).toContain('Search Pexels');
  await typeInto(photos.querySelector<HTMLInputElement>('input[type=search]')!, 'night');
  const photo = await vi.waitFor(() => insertChoice(photos, 'City at night'));
  expect(photo.textContent).toContain('Marco Silva');
  expect(photos.textContent).toContain('Copied into this design when placed. Any credit is kept with it.');
  await act(async () => photo.click());
  expect(edits().at(-1)).toMatchObject({ ref: { artifactId: 'scratch' }, expectedRevision: { headerVersion: 1, bodyVersion: 1 },
    operations: [{ op: 'insert_layers' }], image: { mime: 'image/png', data: PNG_2PX } });
  expect(JSON.stringify(edits().at(-1))).toContain('Photo by Marco Silva on Pexels');

  const icons = await openInsertPanel(studio.root, 'icons');
  expect(icons.querySelector('section[aria-label=Shapes]')).not.toBeNull();
  expect(icons.querySelector('section[aria-label=Lucide]')?.textContent).toContain('ISC');
  expect(icons.querySelector('section[aria-label=Phosphor]')?.textContent).toContain('MIT');
  await act(async () => button(icons, 'Lucide').click());
  expect(requests.at(-1)).toMatchObject({ op: 'search', collection: 'lucide' });
  expect(icons.querySelector('section[aria-label=Phosphor]')).toBeNull();
  await typeInto(icons.querySelector<HTMLInputElement>('input[type=search]')!, 'zeppelin');
  await vi.waitFor(() => expect(icons.textContent).toContain('Nothing in Lucide is called “zeppelin”. Try a shorter word.'));
  await typeInto(icons.querySelector<HTMLInputElement>('input[type=search]')!, '');
  const houseTile = await vi.waitFor(() => insertChoice(icons, 'house'));
  await act(async () => houseTile.click());
  // An icon lands as layers a person can recolour, at icon size, with its licence credit.
  const icon = JSON.stringify(edits().at(-1));
  expect(edits().at(-1)).not.toHaveProperty('image');
  expect(icon).toContain('currentColor');
  expect(icon).toContain('"data-design-credit":"Lucide (ISC)"');
  expect(icon).toContain('"width":"48px"');

  const stickers = await openInsertPanel(studio.root, 'stickers');
  expect(stickers.querySelector('[aria-label="Source"]')).toBeNull();
  await act(async () => insertChoice(stickers, 'Red ship').click());
  expect(edits().at(-1)).toMatchObject({ image: { mime: 'image/svg+xml' } });
  // The person's own pack is also under Your uploads.
  const uploads = await openInsertPanel(studio.root, 'uploads');
  expect(uploads.querySelector('section[aria-label=Ships]')?.textContent).toBeDefined();
  // Textures need no source at all.
  const textures = await openInsertPanel(studio.root, 'textures');
  await act(async () => insertChoice(textures, 'Grain').click());
  expect(edits().at(-1)).toMatchObject({ image: { mime: 'image/svg+xml', svgMode: 'keep-original' }, operations: [{ op: 'insert_layers', parentId: null }] });
});

it('offers the same Insert categories in a phone sheet, which closes on the placed layer', async () => {
  const { browseMedia } = mediaCatalog();
  const studio = await mountStudio({ subPath: 'work/scratch', width: 390, browseMedia });
  const panel = await openInsertPanel(studio.root, 'stickers');
  expect(panel.closest('[role=dialog]')?.getAttribute('aria-label')).toBe('Insert');
  expect([...panel.querySelectorAll('[role=tab]')].map(tab => tab.textContent)).toEqual(
    ['Templates', 'Components', 'Photos', 'Icons and shapes', 'Illustrations', 'Stickers', 'Textures', 'Your uploads']);
  await act(async () => insertChoice(panel, 'Red ship').click());
  expect(studio.executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.edit)).toBe(true);
});

it('previews another design as a template, copies its frames through the frame Action and takes them out again', async () => {
  const otherWork = createPricingWork();
  const writes: unknown[] = [];
  const restored: unknown[] = [];
  const studio = await mountStudio({ subPath: 'work/scratch', otherWork, async workAction(id, value) {
    if (id === DESIGN_ACTION_IDS.restore) {
      restored.push(value);
      return { artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 3 } };
    }
    if (id !== DESIGN_ACTION_IDS.frame) throw new Error(id);
    writes.push(value);
    return { artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 2 }, frameIds: ['pricing-page'] };
  } });
  const panel = await openInsertPanel(studio.root, 'templates');
  const launch = await vi.waitFor(() => {
    const tile = insertChoice(panel, 'Launch kit');
    expect(tile.disabled).toBe(false);
    return tile;
  });
  expect(panel.textContent).not.toContain('Scratch');
  await act(async () => launch.click());
  const frames = Object.keys(otherWork.frames);
  if (frames.length > 1) await act(async () => button(panel, `Insert all ${frames.length}`).click());
  expect(writes).toEqual([{ ref: { serverId: 'home', artifactId: 'scratch' }, expectedRevision: { headerVersion: 1, bodyVersion: 1 },
    parentId: expect.anything(), fromWork: { ref: { serverId: 'home', artifactId: 'launch' } } }]);
  const undo = await vi.waitFor(() => {
    const found = [...studio.root.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent === 'Undo');
    expect(found).toBeDefined();
    return found!;
  });
  await act(async () => undo.click());
  expect(restored).toEqual([expect.objectContaining({ bodyVersion: 1 })]);
});

it('places imported checkout uploads after reopening even though the scene has not used them yet', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'happier-design-studio-gallery-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const disk = await openLocalWorktreeCheckout({ rootPath: directory, accessPolicy: OS_USER_FILESYSTEM_ACCESS_POLICY });
  if (!disk) throw new Error('Temporary checkout could not be opened.');
  const readPaths: string[] = [];
  const checkout = { ...disk, async readFiles(paths: readonly string[]) {
    readPaths.push(...paths);
    return (await disk.readFiles(paths)).map(bytes => bytes && Uint8Array.from(bytes));
  } };
  const empty = createPricingWork();
  empty.roots = ['components'];
  empty.nodes = { components: empty.nodes.components! };
  empty.frames = {};
  await copyDesignWorkToRepo(checkout, { ref: REPO, title: 'Checkout gallery', work: empty });
  await mkdir(join(directory, 'icons'));
  const icon = decodeBase64(PNG_2PX);
  await writeFile(join(directory, 'icons/one.png'), icon);
  await writeFile(join(directory, 'icons/two.png'), Uint8Array.of(...icon, 1));

  const accountScope = { serverId: 'home', accountId: 'designer' };
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    worktreeEnvironment: checkoutEnvironment(checkout),
  } });
  const actions = { async execute(id: string | { localId: string }, value: JsonValue, options?: ActionExecutionOptions) {
    if (typeof id === 'string') throw new Error(`Unexpected Home Action ${id}`);
    expect(options?.machineId).toBe(REPO.machineId);
    return daemon.invokeAction(id.localId, value, { surface: 'plugin', requesterAccount: { accountId: accountScope.accountId } });
  } } as ActionsService;
  const storage = { account: { kv: { async get() { return null; } } } } as StorageService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions, storage } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  let imported: Promise<JsonValue | null> | undefined;
  const placements: Array<{ value: unknown; result: Promise<JsonValue | null> }> = [];
  const workAction = (id: string, value: unknown) => {
    const result = account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope });
    if (id === DESIGN_ACTION_IDS.assetsImportRepoFolder) imported = result;
    if (id === DESIGN_ACTION_IDS.edit) placements.push({ value, result });
    return result;
  };
  const first = await mountStudio({ subPath: REPO_PATH, workAction });
  const uploads = await openInsertPanel(first.root, 'uploads');
  await act(async () => insertChoice(uploads, 'Import assets…').click());
  const form = first.root.querySelector<HTMLFormElement>('form[aria-label="Import assets"]')!;
  form.querySelector<HTMLInputElement>('input')!.value = 'icons';
  await act(async () => {
    button(form, 'Import').click();
    await Promise.resolve();
    await expect(imported).resolves.toMatchObject({ assetIds: [expect.any(String), expect.any(String)] });
  });
  const importedInOpenPicker = () => [...uploads.querySelectorAll<HTMLButtonElement>('button[aria-label="Image"]')];
  await vi.waitFor(() => expect(importedInOpenPicker(), 'CHECKOUT_UPLOADS_USE_IMPORTED_UNBOUND_MEDIA').toHaveLength(2));

  const manifestPath = join(directory, REPO.path);
  const manifest = decodeDesignRepoManifest(await readFile(manifestPath)).value;
  const storedPaths = Object.values(manifest.assets).map(asset => REPO.path.slice(0, REPO.path.lastIndexOf('/') + 1) + asset.file);
  await first.unmount();
  readPaths.length = 0;
  const reopened = await mountStudio({ subPath: REPO_PATH, workAction });
  expect(readPaths.filter(path => storedPaths.includes(path))).toEqual([]);
  const gallery = await openInsertPanel(reopened.root, 'uploads');
  const choices = () => [...gallery.querySelectorAll<HTMLButtonElement>('button[aria-label="Image"]')];
  await vi.waitFor(() => expect(choices()).toHaveLength(2));
  expect(readPaths.filter(path => storedPaths.includes(path))).toEqual(expect.arrayContaining(storedPaths));
  const previewSources = choices().map(choice => choice.querySelector('img')?.src);
  expect(previewSources.every(Boolean)).toBe(true);
  expect(new Set(previewSources).size).toBe(2);
  for (const index of [0, 1]) {
    const choice = await vi.waitFor(() => {
      expect(choices()[index]).toBeDefined();
      expect(choices()[index]?.getAttribute('aria-disabled')).not.toBe('true');
      return choices()[index]!;
    });
    await act(async () => choice.click());
    const placed = await vi.waitFor(() => {
      expect(placements).toHaveLength(index + 1);
      return placements[index]!;
    });
    expect(placed.value, 'Indexed checkout images need no image payload').not.toHaveProperty('image');
    expect(placed.value).not.toHaveProperty('source');
    await act(async () => { await expect(placed.result).resolves.toMatchObject({ frameRevision: expect.any(Number) }); });
  }
  const galleryReads = reopened.executeAction.mock.calls.filter(([id, value]) =>
    id === DESIGN_ACTION_IDS.read && (value as { includeAssets?: unknown }).includeAssets === true);
  expect(galleryReads).toHaveLength(1);

  const published = decodeDesignRepoManifest(await readFile(manifestPath)).value;
  const member = Object.values(published.frames).flatMap(frame => frame.assetIds ?? []);
  expect(member.sort()).toEqual(Object.keys(published.assets).sort());
  await reopened.unmount();
  const finalStudio = await mountStudio({ subPath: REPO_PATH, workAction });
  expect([...finalStudio.root.querySelectorAll('[data-dce-placement]')].some(placement =>
    placement.shadowRoot?.querySelectorAll('img[data-sc-layer]').length === 2)).toBe(true);
});

it('retains the selected Unsplash photo and credit after repo reopen, offline viewing and export', async () => {
  const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO4MSXiSJ4TQ56T4pIYcwAqkQVBjz5ZkAAAAABJRU5ErkJggg==';
  const imageUrl = 'https://images.unsplash.com/photo-sand?ixid=fixture&auto=format';
  const credit = {
    text: 'Sam',
    url: 'https://unsplash.com/@sam?utm_source=happier&utm_medium=referral',
    providerUrl: 'https://unsplash.com/?utm_source=happier&utm_medium=referral',
  };
  const browseMedia = (async (request: Parameters<NonNullable<StudioScenario['browseMedia']>>[0]) => {
    if (request.op === 'sources') return { kind: 'sources', sources: [{ sourceId: 'happier.unsplash', kind: 'photo', name: 'Unsplash', delivery: 'linked' }] };
    if (request.op === 'search') return { kind: 'results', items: request.query ? [{ itemRef: 'sand', label: 'Sand dunes', credit: { text: 'Sam' } }] : [] };
    return { kind: 'linked_image', image: { photoId: 'sand', imageUrl, credit, mimeType: 'image/png', bytesBase64: imageBase64 } };
  }) as NonNullable<StudioScenario['browseMedia']>;
  const directory = await mkdtemp(join(tmpdir(), 'happier-design-studio-unsplash-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const disk = await openLocalWorktreeCheckout({ rootPath: directory, accessPolicy: OS_USER_FILESYSTEM_ACCESS_POLICY });
  if (!disk) throw new Error('Temporary checkout could not be opened.');
  const checkout = { ...disk, async readFiles(paths: readonly string[]) {
    return (await disk.readFiles(paths)).map(bytes => bytes && Uint8Array.from(bytes));
  }, async readFileRange(input: Parameters<NonNullable<typeof disk.readFileRange>>[0]) {
    const range = await disk.readFileRange!(input);
    return range && { ...range, bytes: Uint8Array.from(range.bytes) };
  } };
  await copyDesignWorkToRepo(checkout, { ref: REPO, title: 'Checkout Work', work: repoWork('From Git', 58) });
  const accountScope = { serverId: 'home', accountId: 'designer' };
  const daemon = await createPluginTestkit({ manifest: design.manifest, module: design, services: {
    worktreeEnvironment: checkoutEnvironment(checkout),
  } });
  const actions = { async execute(id: string | { localId: string }, input: JsonValue) {
    if (typeof id === 'string') throw new Error(`Unexpected Home Action ${id}`);
    return daemon.invokeAction(id.localId, input, { surface: 'plugin', requesterAccount: { accountId: accountScope.accountId } });
  } } as ActionsService;
  const storage = { account: { kv: { async get() { return null; } } } } as StorageService;
  const account = await createPluginTestkit({ manifest: design.manifest, module: design, services: { actions, storage } });
  onTestFinished(async () => { await account.dispose(); await daemon.dispose(); });
  const workAction = (id: string, value: unknown) => account.invokeAction(id, value as JsonValue, { surface: 'ui', accountScope });
  const saved = Promise.withResolvers<Awaited<ReturnType<typeof workAction>>>();
  const studio = await mountStudio({ fileViewer: { owner: 'project', checkout: REPO }, browseMedia, workAction(id, value) {
    const result = workAction(id, value);
    if (id === DESIGN_ACTION_IDS.edit) saved.resolve(result);
    return result;
  } });
  const photos = await openInsertPanel(studio.root, 'photos');
  await typeInto(photos.querySelector<HTMLInputElement>('input[type=search]')!, 'sand');
  const dunes = await vi.waitFor(() => insertChoice(photos, 'Sand dunes'));
  expect(photos.textContent).toContain('Linked from Unsplash. The image stays on Unsplash and the credit travels with it.');
  await act(async () => dunes.click());
  expect(studio.executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.edit), studio.root.querySelector('#status')?.textContent ?? '').toBe(true);
  await act(async () => { await expect(saved.promise).resolves.toMatchObject({ frameRevision: expect.any(Number) }); });
  const reopened = await workAction(DESIGN_ACTION_IDS.read, { ref: REPO, includeAssets: 'scene' });
  const work = DesignWorkV1Schema.parse(reopened && typeof reopened === 'object' && 'work' in reopened ? reopened.work : undefined);
  const media = decodeDesignRepoActionMedia(DesignRepoActionMediaSchema.parse(
    reopened && typeof reopened === 'object' && 'media' in reopened ? reopened.media : undefined,
  ));
  expect([...media.assets.values()].map(asset => encodeBase64(asset.bytes))).toContain(imageBase64);
  const livePhotos = [...studio.root.querySelectorAll('[data-dce-placement]')]
    .map(frame => frame.shadowRoot?.querySelector('img[alt="Sand dunes"]'))
    .filter(photo => photo !== undefined && photo !== null);
  expect(livePhotos.map(photo => photo.getAttribute('src'))).toContain(imageUrl);
  const frozen = freezeDesignPreview(work, media);
  const guest = document.createElement('main');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const dispose = designPreviewBrowser.mount(guest, {
    title: 'Shared design', header: { kind: DESIGN_PREVIEW_ARTIFACT_KIND_V1 }, networkOff: true,
    body: { kind: 'binary', mime: DESIGN_PACKAGE_MIME_V1, bytes: encodeDesignPackageV1({ snapshot: frozen.snapshot,
      assets: [...frozen.media!.assets.values()], fontFaces: frozen.media!.fontFaces }) },
    signal: new AbortController().signal,
  });
  onTestFinished(() => dispose?.());
  const guestFrame = guest.querySelector('.design-preview__frame')?.shadowRoot;
  const embedded = `data:image/png;base64,${imageBase64}`;
  expect(guestFrame?.querySelector('img[alt="Sand dunes"]')?.getAttribute('src')).toBe(embedded);
  expect(guestFrame?.textContent).toContain('Photo by Sam on Unsplash');
  expect(Array.from(guestFrame?.querySelectorAll('a') ?? [], link => link.href)).toEqual([credit.url, credit.providerUrl]);
  const render = { frame: work.frames[FRAME]!, viewport: { width: 390, height: 844 }, tokens: {}, ...media };
  const html = exportDesignCode('html-css', render);
  const svg = compileDesignRenderSvg(render);
  expect(html.code).toContain(embedded);
  expect(html.code).toContain('>Sam</a> on <a');
  expect(svg).toContain(embedded);
  expect(svg).toContain('>Sam</a> on <a');
  expect(svg).not.toContain('images.unsplash.com');
});

it('extracts repository evidence from the checkout selected in the Home starter', async () => {
  const checkout = { serverId: 'home', workspaceId: 'landing-alternate', machineId: 'remote', rootPath: '/work/alternate' };
  const makeProject = (workspaceAddress: typeof checkout, label: string) => ({
    serverId: 'home', rootPath: workspaceAddress.rootPath, label, machineId: workspaceAddress.machineId,
    workspaceAddress, projectKey: { serverId: 'home', id: workspaceAddress.workspaceId },
    project: { serverId: 'home', projectKey: 'landing' }, hidden: false, pinned: false, listed: true,
    reachable: true, worktrees: [],
  });
  const { root, executeAction } = await mountStudio({
    subPath: 'systems/create',
    projects: [
      makeProject({ ...checkout, workspaceId: 'landing-primary', machineId: 'main', rootPath: '/work/primary' }, 'Landing primary'),
      makeProject(checkout, 'Landing alternate'),
    ],
    workAction: async id => { throw new Error(id); },
  });
  const sourceCard = [...root.querySelectorAll('button')].find(row => row.textContent?.startsWith('Repo'));
  expect(sourceCard).toBeDefined();
  await act(async () => sourceCard!.click());
  const choice = [...root.querySelectorAll('button')].find(row => row.textContent?.includes('Landing alternate'));
  expect(choice).toBeDefined();
  await act(async () => choice!.click());
  await act(async () => button(root, 'Add').click());
  await act(async () => button(root, 'Extract').click());
  expect(executeAction).toHaveBeenCalledWith(
    DESIGN_ACTION_IDS.extractCheckout, { kind: 'repo', checkout: { projectKey: 'landing', workspace: checkout } }, expect.anything(),
  );
});

it('keeps Home website extraction from starting without a source Session', async () => {
  const { root, executeAction } = await mountStudio({
    subPath: 'systems/create',
    workAction: async (id) => {
      if (id === 'session.list') return { sessions: [], nextCursor: null };
      throw new Error(id);
    },
  });
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', {
    value: { files: [], getData: () => 'https://ledgerline.app/' },
  });
  await act(async () => root.querySelector('[role="dialog"]')!.dispatchEvent(paste));
  const extract = button(root, 'Extract');
  expect(extract.disabled).toBe(true);
  expect(root.querySelector('[role="dialog"] [role="status"]')?.textContent).toMatch(/open a session/i);
  await act(async () => extract.click());
  expect(executeAction.mock.calls.some(([id]) => id === DESIGN_ACTION_IDS.extract)).toBe(false);
});

it('opens the registry flow for the tab’s Project without reading its Project Source', async () => {
  const actionControl = vi.fn<PluginUiHostApi['actionControl']>(async () => ({
    dispose() {},
    async update() {},
  }));
  const { root, executeAction } = await mountStudio({
    subPath: 'project/registry-add',
    launchInput: LANDING,
    actionControl,
  });
  expect(root.textContent).toContain('Landing');
  expect(actionControl).toHaveBeenCalledWith(
    expect.objectContaining({ action: REGISTRY_SOURCE_CREATE_ACTION_ID_V1 }),
    expect.anything(),
    expect.anything(),
  );
  expect(executeAction.mock.calls.filter(([id]) => id === PROJECT_SOURCE_READ_ACTION_ID_V1)).toEqual([]);
});

it('opens a Project-linked Work through its Project Source and renames it from the Studio title', async () => {
  const workspace = {
    serverId: 'home',
    workspaceId: 'checkout',
    machineId: 'machine',
    rootPath: '/repo',
  };
  const { root, executeAction } = await mountStudio({
    subPath: 'work/scratch',
    launchInput: LANDING,
    projects: [
      {
        serverId: 'home',
        rootPath: '/repo',
        label: 'Web',
        machineId: 'machine',
        workspaceAddress: workspace,
        projectKey: { serverId: 'home', id: 'checkout' },
        project: { serverId: 'home', projectKey: 'web' },
        sourceId: 'web-source',
        hidden: false,
        pinned: false,
        listed: true,
        reachable: false,
        worktrees: [],
      },
    ],
  });
  expect(executeAction).toHaveBeenCalledWith(
    'artifact.get',
    expect.objectContaining({
      artifactId: 'scratch',
      projectSourceId: 'landing-source',
    }),
    expect.anything(),
  );
  const band = root.querySelector<HTMLElement>('#work .dce-band')!;
  await act(async () =>
    button(band, 'Scratch: rename or link to a Project').click(),
  );
  const name = root.querySelector<HTMLInputElement>(
    '[role="dialog"][aria-label="Name and Project"] input[name="title"]',
  )!;
  name.value = 'Campaign';
  await act(async () =>
    name.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(executeAction).toHaveBeenCalledWith(
    DESIGN_ACTION_IDS.update,
    {
      ref: { serverId: 'home', artifactId: 'scratch' },
      expectedRevision: { headerVersion: 1, bodyVersion: 1 },
      title: 'Campaign',
    },
    expect.anything(),
  );
});


it('names the title menu Projects by their folder and lists only the Projects the person added', async () => {
  const row = (rootPath: string, projectKey: string, listed: boolean, label?: string) => ({
    serverId: 'home', rootPath, ...(label ? { label } : {}), machineId: 'machine',
    workspaceAddress: { serverId: 'home', workspaceId: projectKey, machineId: 'machine', rootPath },
    projectKey: { serverId: 'home', id: projectKey }, project: { serverId: 'home', projectKey },
    hidden: false, pinned: false, listed, reachable: true, worktrees: [],
  });
  const { root } = await mountStudio({
    subPath: 'work/scratch',
    projects: [
      row('/home/qa/work/landing', 'landing', true),
      row('C:\\Users\\qa\\pricing', 'pricing', true),
      row('/home/qa/work/web', 'web', true, 'Website'),
      // A folder only a Session brought: the host lists it under "From your sessions", never as a Project to link.
      row('/home/qa/.happier/sessions/abc123', 'session-folder', false),
    ],
  });
  const band = root.querySelector<HTMLElement>('#work .dce-band')!;
  await act(async () => button(band, 'Scratch: rename or link to a Project').click());
  const menu = root.querySelector<HTMLElement>('[role="dialog"][aria-label="Name and Project"] [role="menu"][aria-label="Project"]')!;
  await vi.waitFor(() => expect(menu.querySelectorAll('[role="menuitemradio"]').length).toBeGreaterThan(1));
  expect([...menu.querySelectorAll('[role="menuitemradio"] .t')].map(item => item.textContent))
    .toEqual(['Not linked to a Project', 'landing', 'pricing', 'Website']);
});

it('imports Iconify collection author and license links into the saved Work', async () => {
  let bytes: Uint8Array | undefined;
  const { root } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' },
    artifactUpload: {
      stage(operation) {
        bytes = decodeBase64(operation.arguments[0].base64);
        return operation.arguments[0].uploadHandle;
      },
      create: async () => ({ artifactId: 'scratch', revision: { headerVersion: 1, bodyVersion: 1 } }),
    },
  });
  // Same external Iconify info/icons pair exercised by designAssetImportFiles.test.ts.
  const selectedFile = (name: string, value: unknown) => {
    const file = new File([], name, { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(JSON.stringify(value)).buffer });
    return file;
  };
  const files = [selectedFile('info.json', { author: { name: 'Icon Author', url: 'https://example.com/author' },
    license: { title: 'MIT', url: 'https://example.com/license' } }),
    selectedFile('icons.json', { prefix: 'sample', icons: { mark: { body: '<path d="M0 0L1 1"/>' } } })];
  const picker = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  Object.defineProperty(picker, 'files', { value: files });
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })));
  await act(async () => button(root, 'Import into design').click());
  expect(bytes).toBeDefined();
  const saved = DesignWorkV1Schema.parse(JSON.parse(decodeDesignPackageV1(bytes!).snapshot));
  expect(Object.values(saved.frames).flatMap(frame => Object.values(frame.layerTree.nodes))).toEqual([
    expect.objectContaining({ attributes: expect.objectContaining({
      'data-design-credit': 'Icon Author', 'data-design-credit-url': 'https://example.com/author',
      'data-design-rights': 'MIT', 'data-design-rights-url': 'https://example.com/license',
    }) }),
  ]);
});

it('keeps Upload available in Illustrations when only a sticker pack is installed', async () => {
  const { browseMedia: catalog } = mediaCatalog();
  const browseMedia: NonNullable<StudioScenario['browseMedia']> = async request => request.op === 'sources' && request.kinds.includes('illustration')
    ? { kind: 'sources', sources: [{ sourceId: 'happier.packs', kind: 'illustration', name: 'Packs', delivery: 'copied', offline: true }] }
    : request.op === 'search' && request.kind === 'illustration' ? { kind: 'results', collections: [], items: [] } : catalog(request);
  const { root } = await mountStudio({ subPath: 'work/scratch', browseMedia });
  const panel = await openInsertPanel(root, 'illustrations');
  await vi.waitFor(() => expect(panel.textContent).toContain('No illustrations here yet'));
  expect(button(panel, 'Upload…')).toBeDefined();
});
it('saves separately attributed imported collections as separate Asset Packs', async () => {
  // jsdom supplies Node's encoder; normalize its bytes for existing and new instances, as in a browser realm.
  const nativeEncode = TextEncoder.prototype.encode;
  const encode = vi.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (this: TextEncoder, input?: string) {
    return Uint8Array.from(nativeEncode.call(this, input));
  });
  onTestFinished(() => encode.mockRestore());
  const { root, executeAction } = await mountStudio({ subPath: 'import', launchInput: { starter: 'assets' } });
  const files = ['First', 'Second'].flatMap(author => [
    ['info.json', { author: { name: author }, license: { title: 'CC-BY 4.0' } }],
    ['icons.json', { prefix: author.toLowerCase(), icons: { mark: { body: '<path/>' } } }],
  ].map(([name, value]) => {
    const file = new File([], String(name), { type: 'application/json' });
    Object.defineProperty(file, 'webkitRelativePath', { value: `${author}/${name}` });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(JSON.stringify(value)).buffer });
    return file;
  }));
  const picker = root.querySelector<HTMLInputElement>('input[aria-label="Import assets"]')!;
  Object.defineProperty(picker, 'files', { value: files });
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })));
  const form = root.querySelector<HTMLFormElement>('form[aria-label="Save Asset Pack"]')!;
  form.querySelector<HTMLInputElement>('input[name="name"]')!.value = 'My icons';
  await act(async () => form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  const packs = executeAction.mock.calls.filter(([id]) => id === 'artifact.create').map(([, input]) => {
    const parsed = ArtifactActionInputSchemasV1['artifact.create'].parse(input);
    if (!('body' in parsed) || typeof parsed.body !== 'string') throw new Error('Expected Asset Pack body');
    return JSON.parse(parsed.body);
  });
  expect(packs.map(pack => pack.credit.text)).toEqual(['First', 'Second']);
  expect(packs.map(pack => pack.items.length)).toEqual([1, 1]);
});
