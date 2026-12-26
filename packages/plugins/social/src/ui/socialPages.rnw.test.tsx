// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, useMemo, useState, type ReactNode } from 'react';
import { Text } from 'react-native';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import type { ActionExecutionOptions } from '@happier-dev/plugin-sdk/actions';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { getActionSpec, SOCIAL_SCHEDULED_POST_ACTION_V1 } from '@happier-dev/plugin-sdk/actions';
import { createInMemoryAccountCollection, PLUGIN_COLLECTION_ROW_RECENCY_INDEX_V1 } from '@happier-dev/plugin-sdk/collections';
import type { PluginAccountStorageScope } from '@happier-dev/plugin-sdk/storage';
import type { PluginUiHostApi } from '@happier-dev/plugin-sdk/ui';
import { SOCIAL_ACTIONS, socialActionId } from '../actionIds.js';
import germanTexts from '../i18n/de.json' with { type: 'json' };
import { socialDrafts } from '../drafts.js';
import * as social from '../manifest.js';
import { scheduledPosts } from '../postRecords.js';
import { readDesignSocialDraft } from '../../../design/src/ui/designStudioRoutes.js';
import { designSocialLaunch } from '../../../design/src/ui/designWorkIntents.js';
import { activateAccount as activateSeoAccount } from '../../../seo/src/accountRuntime.js';
import { activate as activateBing, bingAccount } from '../../../seo/src/bing.js';
import { keywordLists } from '../../../seo/src/keywords.js';
import * as seo from '../../../seo/src/manifest.js';
import { SEO_ACTION_IDS } from '../../../seo/src/seoActionIds.js';
import {
  createPluginTestkit,
  createPluginUiTestkit,
  createSurfaceContextFixture,
  type PluginUiTestkit,
  type PluginUiTestkitHostHandlers,
} from '@happier-dev/plugin-sdk/testing';
import { defineUiSurface } from '@happier-dev/plugin-ui';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { nativeProviders } from '../providerRegistry.js';
import {
  ACCOUNTS,
  LINKEDIN_ACCOUNT,
  NOW,
  PARTIAL,
  PUBLISHED,
  SCHEDULED,
  ZONE,
} from './fixtures.testSupport.js';
import {
  countSocialNeedsYou,
  projectSocialPublished,
  projectSocialQueue,
  type SocialAccountFacts,
  type SocialCondition,
  type SocialNetwork,
} from './model.js';
import type { SocialPostIntents } from './posts/PostDetail.js';
import { socialComposerParts, type SocialComposerDraft } from './posts/SocialComposer.js';
import {
  SocialPostsPage,
  type SocialPostsTab,
} from './posts/SocialPostsPage.js';
import {
  SocialSettingsPage,
  type SocialSettingsIntents,
} from './settings/SocialSettingsPage.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const clock = { now: NOW, locale: 'en-US', timeZone: ZONE };
const queue = projectSocialQueue({
  posts: SCHEDULED,
  accounts: ACCOUNTS,
  now: NOW,
  timeZone: ZONE,
});
const mark = (network: SocialNetwork) => (
  <Text testID={`mark.${network}`}>{network}</Text>
);

const mounted: PluginUiTestkit[] = [];
afterEach(async () => {
  for (const fixture of mounted.splice(0)) await fixture.dispose();
});

type Called = Array<readonly [string, ...unknown[]]>;

function recorder<T extends Record<string, unknown>>(
  names: readonly (keyof T & string)[],
  calls: Called,
): T {
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]) => {
        calls.push([name, ...args]);
      },
    ]),
  ) as T;
}

const POST_INTENTS = [
  'draftWithAgent',
  'editWithAgent',
  'postNow',
  'reschedule',
  'cancel',
  'relinkFile',
  'verifyOnProfile',
  'postTheRest',
  'openLink',
  'replyWithAgent',
  'openSettings',
] as const;
const SETTINGS_INTENTS = [
  'connect',
  'reconnect',
  'manage',
  'openDeveloperPortal',
  'copy',
  'openActionSettings',
  'openPosts',
] as const;

async function mount(
  element: () => ReactNode,
  platform: 'web' | 'ios' = 'web',
  translations?: Readonly<Record<string, string>>,
) {
  let fixture!: PluginUiTestkit;
  await act(async () => {
    fixture = await createPluginUiTestkit({
      identity: { instanceId: 'social-posts', mountNonce: 'mount-1' },
      authorPlugin: { id: 'happier.social', version: '0.0.0' },
      surface: defineUiSurface(() => <>{element()}</>),
      surfaceContext: createSurfaceContextFixture({
        locale: 'en-US',
        platform,
        ...(translations === undefined ? {} : { translations }),
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    });
  });
  mounted.push(fixture);
  return fixture;
}

async function mountNative(
  surface: ReturnType<typeof defineUiSurface>,
  handlers: PluginUiTestkitHostHandlers,
  launchInput?: JsonValue,
  adapterOptions?: Parameters<typeof createPluginUiRnwSemanticSurfaceAdapter>[0],
  surfaceContext = createSurfaceContextFixture({ locale: 'en-US', platform: 'web' }),
) {
  let fixture!: PluginUiTestkit;
  await act(async () => {
    fixture = await createPluginUiTestkit({
      identity: { instanceId: 'social-native', mountNonce: 'mount-1' },
      authorPlugin: { id: 'happier.social', version: '0.0.0' },
      surface: context => surface({ ...context, activity: { active: true } }),
      ...(launchInput === undefined ? {} : { launchInput }),
      surfaceContext,
      adapter: createPluginUiRnwSemanticSurfaceAdapter(adapterOptions),
      handlers,
    });
  });
  mounted.push(fixture);
  return fixture;
}

const nativeAccount = { accountId: 'alice', service: { pluginId: 'happier.social', localId: 'x' } };
const nativeAccounts = { accounts: [{ account: { ref: nativeAccount, displayName: 'Alice', status: 'connected' } }] };

async function enterText(label: string, value: string) {
  const field = [...document.querySelectorAll('textarea,input')].find(field => field.getAttribute('aria-label') === label);
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) throw new Error(`Missing input ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Social native surfaces', () => {
  it('keeps Social Accounts and scheduled history idle until the retained Posts surface is presented', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const accounts = vi.fn(() => nativeAccounts);
    const history = vi.fn(() => ({ items: [{ id: 'draft', account: nativeAccount, scheduledAt: NOW,
      parts: [{ text: 'Retained draft' }], automation: { enabled: true }, outcome: null }], nextCursor: null }));
    const profiles = vi.fn(() => null);
    const handlers: PluginUiTestkitHostHandlers = {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return accounts();
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.accountInfoList) return profiles();
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) return history();
        return null;
      },
    };
    let setPresented: ((active: boolean) => void) | undefined;
    const retained = defineUiSurface(context => {
      const [active, setActive] = useState(false);
      setPresented = setActive;
      return surface({ ...context, activity: { active } });
    });
    await mountNative(retained, handlers);
    expect([accounts.mock.calls.length, profiles.mock.calls.length, history.mock.calls.length]).toEqual([0, 0, 0]);

    expect(setPresented).toBeDefined();
    await act(async () => { setPresented?.(true); });
    await vi.waitFor(() => {
      expect([accounts.mock.calls.length, profiles.mock.calls.length, history.mock.calls.length]).toEqual([1, 1, 1]);
      expect(document.body.textContent).toContain('Retained draft');
    });
    await act(async () => { setPresented?.(false); });
    expect(document.body.textContent).toContain('Retained draft');
    expect([accounts.mock.calls.length, profiles.mock.calls.length, history.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it('starts retained Settings reads and its scheduled summary only on presentation', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const accounts = vi.fn(() => nativeAccounts);
    const attention = vi.fn(() => ({ needYou: 2 }));
    let setPresented: ((active: boolean) => void) | undefined;
    const retained = defineUiSurface(context => {
      const [active, setActive] = useState(false);
      setPresented = setActive;
      return surface({ ...context, activity: { active } });
    });
    await mountNative(retained, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return accounts();
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) return attention();
        return null;
      },
    });
    expect(accounts).not.toHaveBeenCalled();
    expect(attention).not.toHaveBeenCalled();
    await act(async () => { setPresented?.(true); });
    await vi.waitFor(() => {
      expect(accounts).toHaveBeenCalled();
      expect(attention).toHaveBeenCalledTimes(1);
    });
  });

  it('retires the detail watch while retained Posts are hidden and reopens it when presented', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const observe = vi.fn<(signal: AbortSignal | undefined) => void>();
    const dispose = vi.fn();
    let setPresented: ((active: boolean) => void) | undefined;
    const retained = defineUiSurface(context => {
      const [active, setActive] = useState(true);
      setPresented = setActive;
      const hostApi = useMemo<PluginUiHostApi>(() => ({
        ...context.hostApi,
        watchCurrentUiAction: async (_listener, options) => {
          observe(options?.signal);
          return { dispose };
        },
      }), [context.hostApi]);
      return surface({ ...context, activity: { active }, hostApi });
    });
    const page = await mountNative(retained, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return nativeAccounts;
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
          return { items: [{ id: 'draft', account: nativeAccount, revision: 1, scheduledAt: NOW,
            parts: [{ text: 'Retained draft to edit' }], automation: { enabled: true }, outcome: null }], nextCursor: null };
        }
        return null;
      },
    });
    const row = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Retained draft to edit'));
    if (!row) throw new Error('Scheduled draft is missing');
    await page.press(row);
    expect(observe).toHaveBeenCalledTimes(1);
    const signal = observe.mock.calls[0]?.[0];
    await act(async () => { setPresented?.(false); });
    expect(signal?.aborted).toBe(true);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledTimes(1);
    await act(async () => { setPresented?.(true); });
    expect(observe).toHaveBeenCalledTimes(2);
    expect(observe.mock.calls[1]?.[0]).not.toBe(signal);
  });

  it.each([['its name', 'Studio Mac', 'Studio Mac sends it; if it is off, the post waits for you.'],
    ['nothing instead of its id while the name is unknown', 'machine-1', '']])('says which computer sends a post by %s', async (_case, label, sender) => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return nativeAccounts;
        if (action === 'machines.list') return { items: [{ serverId: 'home', machineId: 'machine-1', label }] };
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
          return { items: [{ id: 'sent', account: nativeAccount, revision: 1, scheduledAt: NOW, parts: [{ text: 'Sent from a computer' }],
            automation: { enabled: true, project: { machineId: 'machine-1', directory: '/work/site' } }, outcome: null }], nextCursor: null };
        }
        return null;
      },
    });
    const row = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Sent from a computer'));
    if (!row) throw new Error('Scheduled post is missing');
    await page.press(row);
    const detail = () => byTestId('social.post.detail.sent')?.textContent;
    await vi.waitFor(() => expect(detail()).toContain('Sent from a computer'));
    if (sender) await vi.waitFor(() => expect(detail()).toContain(sender));
    expect(detail()).not.toContain('machine-1');
    expect(detail()?.includes('sends it')).toBe(sender !== '');
  });

  it('lets a new Account open connection settings when post history is unavailable', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const opened: unknown[] = [];
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return { accounts: [] };
        throw new PluginError({ code: 'unavailable', diagnostics: [{ code: 'plugin_surface_contributed_action_unavailable:interaction_disabled', severity: 'warning' }] });
      },
      openSurface: request => { opened.push(request); },
    });
    await page.press(await page.getByRole('button', { name: 'Open Settings → Social' }));
    expect(opened).toHaveLength(1);
  });

  it('presents Add Machine, not a history failure, on an Account without a Machine', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const message = 'Add or connect a machine to use this here.';
    const remediation = { kind: 'openSettings', path: '/settings/machines/add' } as const;
    const presentActionFailure = vi.fn(() => ({ reason: message, nextStep: null, technicalDetails: [] }));
    const history = vi.fn();
    // As the host refuses a Machine-placed read when the Account has no Machine (pluginSurfaceActionAcquisition.ts).
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return { accounts: [] };
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) history();
        throw new PluginError({ code: 'unavailable', message, remediation, retryable: false,
          diagnostics: [{ code: 'plugin_surface_action_projection_unavailable', severity: 'error' }] });
      },
      presentActionFailure,
    });
    await page.getByRole('button', { name: 'Open Settings → Social' });
    await vi.waitFor(() => expect(history).toHaveBeenCalled());
    await vi.waitFor(() => expect(document.body.textContent).toContain(message));
    expect(document.body.textContent).not.toContain('Social posts could not be loaded');
    expect(presentActionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.objectContaining({ errorCode: 'unavailable', message, remediation }) }),
    );
  });

  it('reads Social history once while the qualified account profile is still pending', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const profile = Promise.withResolvers<null>();
    const accounts = vi.fn(() => nativeAccounts);
    const history = vi.fn(() => ({ items: [], nextCursor: null }));
    const profiles = vi.fn(() => profile.promise);
    try {
      await mountNative(surface, { executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return accounts();
        if (typeof action === 'object' && action.localId === 'account-info/list') return profiles();
        if (typeof action === 'object' && action.localId === 'scheduled-list') return history();
        return null;
      } });
      await vi.waitFor(() => expect(profiles).toHaveBeenCalledOnce());
      expect(accounts).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(history).toHaveBeenCalledOnce());
      await act(async () => { profile.resolve(null); });
      expect(history).toHaveBeenCalledOnce();
    } finally {
      profile.resolve(null);
    }
  });

  it('shows the retained Posts row while connected inventory is pending and retries only failed inventory', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const saved = { id: 'retained-inventory-failure', account: nativeAccount, scheduledAt: NOW,
      parts: [{ text: 'Retained release after inventory failure' }], automation: null,
      outcome: { status: 'failed', code: 'rate_limited' } };
    const inventory = Promise.withResolvers<typeof nativeAccounts>();
    let accountReads = 0;
    let historyReads = 0;
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'action.spec.get') throw new Error('unknown_action');
        if (action === 'connectedServices.accounts.list') {
          if (++accountReads === 1) return inventory.promise;
          return nativeAccounts;
        }
        if (typeof action === 'object' && action.localId === 'account-info/list') return null;
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
          historyReads++;
          return { items: [saved], nextCursor: null };
        }
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.draftsList) return { items: [] };
        throw new Error('Unexpected Social Posts Action');
      },
    });
    expect(await page.queryByText('Retained release after inventory failure')).toBeDefined();
    expect(await page.queryByRole('button', { name: 'Retry' })).toBeUndefined();
    await act(async () => { inventory.reject(new Error('Account read failed')); });
    await act(async () => { await page.press(await page.getByRole('button', { name: 'Retry' })); });
    expect(await page.queryByRole('button', { name: 'Retry' })).toBeUndefined();
    expect(await page.queryByText('Retained release after inventory failure')).toBeDefined();
    expect(accountReads).toBe(2);
    expect(historyReads).toBe(1);
  });

  it('shows an unconfirmed claim without offering a second send', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const calls: Called = [];
    let outcome: Record<string, unknown> = { status: 'outcome_unknown', code: 'publish_in_progress' };
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        if (typeof action !== 'string' && action.localId === 'scheduled-reconcile') {
          calls.push([action.localId, input]);
          outcome = { status: 'failed', code: 'verified_unsent' };
          return outcome;
        }
        return action === 'connectedServices.accounts.list' ? nativeAccounts : {
        items: [{ id: 'claimed', account: nativeAccount, scheduledAt: NOW, parts: [{ text: 'Claimed release' }],
          automation: null, outcome }],
        nextCursor: null,
        };
      },
    });
    const claimed = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Claimed release'));
    if (!claimed) throw new Error('Claimed post is missing');
    await page.press(claimed);
    expect(byTestId('social.post.detail.claimed')?.textContent).toContain('Not confirmed');
    expect(await page.queryByRole('button', { name: 'Post now' })).toBeUndefined();
    expect(await page.queryByRole('button', { name: 'Reschedule…' })).toBeUndefined();
    await page.press(await page.getByRole('button', { name: 'Record outcome' }));
    await page.press(await page.getByRole('button', { name: 'Mark as failed' }));
    expect(calls).toEqual([['scheduled-reconcile', { scheduledPostId: 'claimed', account: nativeAccount, resolution: { status: 'failed' } }]]);
    expect(byTestId('social.post.detail.claimed')).toBeNull();
  });

  it('uses the account profile and lets a person load and answer a published comment', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const calls: Called = [];
    let providerReads = 0;
    const accountReads: unknown[] = [];
    const otherAccount = { accountId: 'other', service: { pluginId: 'other.social', localId: 'test-social' } };
    const profileUrl = 'https://x.com/alice';
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return { accounts: [...nativeAccounts.accounts, {
          account: { ref: otherAccount, displayName: 'Other', status: 'connected' },
        }] };
        if (id === SOCIAL_ACTIONS.providersList) {
          providerReads++;
          return { providers: [{
            id: otherAccount.service.localId, displayName: 'Test Social', service: otherAccount.service,
            cloudEligible: true, supportsThreads: false, supportsVideo: false, supportsReplies: false,
            supportsMetrics: false, maxLength: 500, lengthUnit: 'chars',
          } satisfies import('./model.js').SocialProviderFacts] };
        }
        if (id === 'account-info/list') {
          accountReads.push(input);
          const facts = { provider: 'x', handle: 'alice', displayName: 'Alice', profileUrl };
          return { accounts: [{ account: nativeAccount, info: facts }] };
        }
        if (id === 'post-replies-list') return { items: [{ id: 'comment', author: 'Morgan', text: 'Looks good' }], nextCursor: null };
        if (id === 'post-reply') { calls.push([id, input]); return { id: 'reply' }; }
        return { items: [
          { id: 'claim', account: nativeAccount, scheduledAt: NOW, parts: [{ text: 'Unconfirmed' }], automation: null,
            outcome: { status: 'outcome_unknown', code: 'publish_in_progress' } },
          { id: 'contributed', account: otherAccount, scheduledAt: NOW + 60_000, parts: [{ text: 'Contributed release' }],
            automation: { automationId: 'contributed-automation', enabled: true, missedSchedules: [] }, outcome: null },
          { id: 'sent', account: nativeAccount, scheduledAt: NOW, parts: [{ text: 'Release notes' }], automation: null,
            outcome: { status: 'published', posts: [{ id: 'tweet', url: 'https://x.com/alice/status/tweet' }] } },
        ], nextCursor: null };
      },
      openExternalLink: ({ url }) => { calls.push(['openExternalLink', url]); },
    });
    expect(accountReads).toEqual([{ targets: [{ account: nativeAccount }, { contributedAccount: otherAccount }] }]);
    await page.press(await page.getByRole('button', { name: 'Verify on profile' }));
    expect(calls).toEqual([['openExternalLink', profileUrl]]);
    const glyph = byTestId('social.network.x');
    expect(glyph?.getAttribute('aria-label')).toBe('X');
    expect(glyph?.querySelector('svg')).toBeTruthy();
    expect(glyph?.textContent).toBe('');
    const contributed = byTestId('social.network.test-social');
    expect(providerReads).toBe(1);
    expect(contributed?.textContent).toBe('Test Social');
    expect(contributed?.querySelector('svg')).toBeNull();
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    const published = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Release notes'));
    if (!published) throw new Error('Published post is missing');
    await page.press(published);
    expect(document.body.textContent).toContain('Looks good');
    await page.press(await page.getByRole('button', { name: 'Reply' }));
    await enterText('Your reply', 'Thanks!');
    await page.press(await page.getByRole('button', { name: 'Send reply' }));
    expect(calls.at(-1)).toEqual(['post-reply', { account: nativeAccount, postId: 'tweet', parentCommentId: 'comment', part: { text: 'Thanks!' } }]);

    await page.press(await page.getByRole('tab', { name: 'Calendar' }));
    const chip = byTestId('social.calendar.network.test-social');
    expect.soft(chip?.getAttribute('aria-label')).toBe('Test Social');
    expect.soft(chip?.textContent).toBe('Test Social');
    expect.soft(chip?.querySelector('[data-testid="social.network.test-social"]')?.textContent).toBe('Test Social');

    await page.press(await page.getByRole('button', { name: 'New post' }));
    const override = byTestId('social.compose.override.test-social');
    expect.soft(override?.querySelector('textarea')?.getAttribute('aria-label')).toBe('Text for Test Social');
    expect(providerReads).toBe(1);
  });

  it.each([
    { approvalPending: false, extraReads: 1 },
    { approvalPending: true, extraReads: 0 },
  ])('relinks through the selected post Action with approval pending: $approvalPending', async ({ approvalPending, extraReads }) => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const calls: Called = [];
    let historyReads = 0;
    const sha256 = 'a'.repeat(64);
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === SOCIAL_ACTIONS.scheduledUpdate) {
          calls.push([id, input]);
          if (approvalPending) return { kind: 'approval_request_created', artifactId: 'relink-approval',
            actionId: socialActionId(SOCIAL_ACTIONS.scheduledUpdate) };
          return { scheduledPostId: 'draft' };
        }
        if (id === SOCIAL_ACTIONS.scheduledList) historyReads += 1;
        return { items: [{ id: 'draft', account: nativeAccount, scheduledAt: NOW,
          parts: [{ text: 'Original draft', media: [{ path: 'old.mp4', sha256 }] }], automation: { enabled: true },
          outcome: { status: 'failed', code: 'media_file_missing', mediaPath: 'old.mp4' } }], nextCursor: null };
      },
    });
    const draft = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Original draft'));
    if (!draft) throw new Error('Scheduled draft is missing');
    await page.press(draft);
    await page.press(await page.getByRole('button', { name: 'Relink file…' }));
    await enterText('Text for part 1', 'Updated draft');
    await enterText('Attachment 1 workspace path', 'new.mp4');
    const beforeSave = historyReads;
    await page.press(await page.getByRole('button', { name: 'Save changes' }));
    expect(calls).toEqual([['scheduled-update', { scheduledPostId: 'draft', account: nativeAccount,
      parts: [{ text: 'Updated draft', media: [{ path: 'new.mp4', sha256 }] }] }]]);
    expect(historyReads - beforeSave, 'Only an applied edit can invalidate history').toBe(extraReads);
  });

  it.each([
    { approvalPending: false, extraReads: 1 },
    { approvalPending: true, extraReads: 0 },
  ])('binds only copy input and preserves Undo while approval is pending: $approvalPending', async ({ approvalPending, extraReads }) => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    type Watch = NonNullable<PluginUiHostApi['watchCurrentUiAction']>;
    let receive: Parameters<Watch>[0] | undefined;
    let enrichment: unknown;
    let historyReads = 0;
    let revision = 1;
    let text = 'Original copy';
    const calls: unknown[] = [];
    const page = await mountNative(context => surface({ ...context, hostApi: {
      ...context.hostApi, watchCurrentUiAction: async listener => {
        receive = listener;
        return { dispose() { receive = undefined; } };
      },
    } }), {
      publishCurrentUiContext: ({ enrichment: value }) => { enrichment = value; },
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === SOCIAL_ACTIONS.scheduledUpdate) {
          calls.push(input);
          if (approvalPending) return { kind: 'approval_request_created', artifactId: 'undo-approval',
            actionId: socialActionId(SOCIAL_ACTIONS.scheduledUpdate) };
          revision++;
          text = 'Original copy';
          return { scheduledPostId: 'draft', revision, inverseParts: [{ text: 'Agent copy' }] };
        }
        if (id === SOCIAL_ACTIONS.scheduledList) historyReads += 1;
        return { items: [{ id: 'draft', account: nativeAccount, revision, scheduledAt: NOW,
          parts: [{ text }], automation: { enabled: true }, outcome: null }], nextCursor: null };
      },
    });
    const row = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Original copy'));
    if (!row) throw new Error('Scheduled draft is missing');
    await page.press(row);
    const action = SOCIAL_ACTIONS.scheduledUpdate;
    expect(enrichment).toMatchObject({ recordRef: { kind: 'scheduled-post', id: 'draft' }, commands: [{
      actionInputKeys: ['parts'],
      command: { kind: 'executeAction', action, input: { scheduledPostId: 'draft', account: nativeAccount, expectedRevision: 1 } },
    }] });
    await act(async () => receive?.({ action, input: { scheduledPostId: 'other' },
      result: { scheduledPostId: 'other', scheduledAt: NOW, contentHash: null, revision: 2, inverseParts: [{ text: 'Foreign copy' }] } }));
    expect(byTestId('social.detail.undoAgentEdit')).toBeNull();

    revision = 2;
    text = 'Agent copy';
    await act(async () => receive?.({ action, input: { scheduledPostId: 'draft', account: nativeAccount, expectedRevision: 1, parts: [{ text }] },
      result: { scheduledPostId: 'draft', scheduledAt: NOW, contentHash: null, revision, inverseParts: [{ text: 'Original copy' }] } }));
    const beforeUndo = historyReads;
    await page.press(await page.getByRole('button', { name: 'Undo agent edit' }));
    expect(calls).toEqual([{ scheduledPostId: 'draft', account: nativeAccount, expectedRevision: 2, parts: [{ text: 'Original copy' }] }]);
    expect(historyReads - beforeUndo, 'Only an applied Undo can invalidate history').toBe(extraReads);
    expect(byTestId('social.detail.undoAgentEdit') !== null).toBe(approvalPending);
  });

  it('refreshes accounts after managing a connection without reading post history again', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    let accountName = 'Alice';
    const reads: string[] = [];
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') {
          reads.push('accounts');
          return { accounts: [{ account: { ref: nativeAccount, displayName: accountName, status: 'needs_reauth' } }] };
        }
        if (typeof action !== 'string' && action.localId === 'providers-list') return { providers: [] };
        reads.push('history');
        return { items: [], nextCursor: null };
      },
      openConnectedAccounts: () => { accountName = 'Alice updated'; },
    });
    expect(reads.slice().sort()).toEqual(['accounts', 'history']);
    await act(async () => { await page.press(await page.getByRole('button', { name: 'Reconnect' })); });
    expect(document.body.textContent).toContain('Alice updated');
    expect(reads.slice().sort()).toEqual(['accounts', 'accounts', 'history']);
  });

  it('shows a new Account with no Machine its networks and no failed-read notice', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const reads: string[] = [];
    await mountNative(surface, {
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        reads.push(id);
        if (id === 'connectedServices.accounts.list') return { accounts: [] };
        throw new PluginError({ code: 'unavailable', diagnostics: [{ code: 'plugin_surface_contributed_action_unavailable:interaction_disabled', severity: 'warning' }] });
      },
    });
    expect(byTestId('social.settings.network.x')?.textContent).toContain('Not connected');
    expect(document.body.textContent).not.toContain('Some Social details could not be loaded');
    expect(reads).toContain(SOCIAL_ACTIONS.scheduledList);
  });

  it('presents the mounted scheduled Action refusal and its Add Machine remediation in Settings', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const message = 'Add a machine to run this action';
    const remediation = { kind: 'openSettings', path: '/settings/machines/add' } as const;
    const presentActionFailure = vi.fn(() => ({ reason: message, nextStep: null, technicalDetails: [] }));
    await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return { accounts: [] };
        if (typeof action !== 'string' && action.localId === SOCIAL_ACTIONS.providersList) return { providers: [] };
        throw new PluginError({ code: 'unavailable', message, remediation,
          diagnostics: [{ code: 'plugin_surface_action_projection_unavailable', severity: 'error' }] });
      },
      presentActionFailure,
    });
    expect(document.body.textContent).toContain(message);
    expect(document.body.textContent).not.toContain('Some Social details could not be loaded');
    expect(presentActionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.objectContaining({ errorCode: 'unavailable', message, remediation }) }),
    );
  });

  it('scrolls as one page in its column, its read notice under the header and no empty Accounts box', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    await mountNative(surface, {
      executeAction: () => { throw new PluginError({ code: 'machine_unavailable' }); },
    });
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Some Social details could not be loaded')).toBeGreaterThan(text.indexOf('Connected accounts and approval preferences'));
    // The last row stays reachable on a short window: the page's scroll area holds every section.
    let scroller: HTMLElement | null = byTestId('social.settings.posts.row');
    while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    expect(scroller?.textContent).toContain('Networks');
    // With nothing connected, Accounts is its one sentence: a group with no rows draws no box.
    const bordered = (testID: string) => [...byTestId(testID)!.querySelectorAll<HTMLElement>('*')]
      .some(node => Number.parseFloat(getComputedStyle(node).borderTopWidth) > 0);
    expect(bordered('social.settings.posts')).toBe(true);
    expect(bordered('social.settings.accounts')).toBe(false);
  });

  it('keeps scheduled attention visible after the last Social account disconnects', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return { accounts: [] };
        if (id === SOCIAL_ACTIONS.providersList) return { providers: [] };
        if (id === SOCIAL_ACTIONS.scheduledList) {
          expect(input).toEqual({ summary: true });
          return { needYou: 1 };
        }
        throw new Error('Unexpected Social Settings Action');
      },
    });
    expect(document.body.textContent).toContain('1 needs you');
  });

  it('shows the retained Settings attention while connected inventory is pending and retries only failed inventory', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const inventory = Promise.withResolvers<typeof nativeAccounts>();
    let accountReads = 0;
    let summaryReads = 0;
    let catalogReads = 0;
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') {
          if (++accountReads === 1) return inventory.promise;
          return nativeAccounts;
        }
        if (id === SOCIAL_ACTIONS.providersList) {
          catalogReads++;
          return { providers: [] };
        }
        if (id === SOCIAL_ACTIONS.scheduledList) {
          expect(input).toEqual({ summary: true });
          summaryReads++;
          return { needYou: 1 };
        }
        throw new Error('Unexpected Social Settings Action');
      },
    });
    expect(document.body.textContent).toContain('1 needs you');
    expect(await page.queryByRole('button', { name: 'Retry' })).toBeUndefined();
    await act(async () => { inventory.reject(new Error('Account read failed')); });
    await act(async () => { await page.press(await page.getByRole('button', { name: 'Retry' })); });
    expect(await page.queryByRole('button', { name: 'Retry' })).toBeUndefined();
    expect(document.body.textContent).toContain('1 needs you');
    expect(accountReads).toBe(2);
    expect(summaryReads).toBe(1);
    expect(catalogReads).toBe(1);
  });

  it('reopens retained Social posts after the last Social account disconnects', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const saved = { id: 'retained', account: nativeAccount, scheduledAt: NOW,
      parts: [{ text: 'Retained release after disconnect' }], automation: null,
      outcome: { status: 'failed', code: 'rate_limited' } };
    const connects: unknown[] = [];
    const page = await mountNative(surface, {
      openConnectedAccounts: ({ request }) => { connects.push(request); },
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return { accounts: [] };
        if (id === SOCIAL_ACTIONS.scheduledList) return { items: [saved], nextCursor: null };
        if (id === 'action.spec.get') throw new Error('unknown_action');
        throw new Error('Unexpected Social Posts Action');
      },
    });
    await page.press(await buttonNamed(page, 'Retained release after disconnect'));
    await page.press(await page.getByRole('button', { name: 'Post now' }));
    expect(connects).toEqual([nativeAccount]);
    expect(document.body.textContent).not.toContain('Social posts could not be loaded');
  });

  it('reports scheduled history read failures after the last Social account disconnects', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return { accounts: [] };
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
          throw new PluginError({ code: 'plugin_action_storage_read_failed' });
        }
        throw new Error('Unexpected Social Posts Action');
      },
    });
    expect(await page.getByText('Social posts could not be loaded')).toBeDefined();
  });

  it('opens the registered Posts page from Settings and reads the attention count', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const calls: Called = [];
    const reads: Called = [];
    const account = { ...nativeAccount, service: { pluginId: 'other.social', localId: 'test-social' } };
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        reads.push([id, input]);
        if (id === 'connectedServices.accounts.list') return { accounts: [{ account: { ref: account, displayName: 'Alice', status: 'connected' } }] };
        if (id === 'providers-list') return { providers: [{
          id: 'test-social', displayName: 'Test Social', service: account.service,
          cloudEligible: true, supportsThreads: false, supportsVideo: false, supportsReplies: false,
          supportsMetrics: false, maxLength: 500, lengthUnit: 'chars',
        } satisfies import('./model.js').SocialProviderFacts] };
        if (input && typeof input === 'object' && 'summary' in input) return { needYou: 1 };
        return { items: [{ id: 'missed', account, scheduledAt: NOW, parts: [{ text: 'Missed post' }], automationId: 'automation-1',
          automation: { automationId: 'automation-1', enabled: true, missedSchedules: [{ dueAt: NOW }] }, outcome: null }],
        nextCursor: null };
      },
      openSurface: ({ view }) => { calls.push(['openSurface', view]); },
    });
    expect(document.body.textContent).toContain('1 needs you');
    const posts = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Queue, published posts and replies'));
    if (!posts) throw new Error('Posts navigation is missing');
    await page.press(posts);
    expect(calls).toEqual([['openSurface', { pluginId: 'happier.social', localId: 'posts' }]]);
    expect(byTestId(`social.settings.account.${account.accountId}`)?.textContent).toContain('Test Social');
    expect(reads.filter(([id]) => id === 'providers-list')).toHaveLength(1);
    expect(reads.filter(([id]) => id === 'scheduled-list')).toEqual([['scheduled-list', { summary: true }]]);
  });

  it('passes a missed post to the publish Action and refreshes the same history', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const saved = { id: 'missed', account: nativeAccount, scheduledAt: NOW, parts: [{ text: 'Missed release' }], automationId: 'automation-1',
      automation: { automationId: 'automation-1', enabled: true, missedSchedules: [{ dueAt: NOW }] }, outcome: null };
    const upcoming = { ...saved, id: 'upcoming', scheduledAt: NOW + 1000, parts: [{ text: 'Upcoming release' }],
      automationId: 'automation-2', automation: { automationId: 'automation-2', enabled: true, missedSchedules: [] } };
    const receipt = { status: 'published', posts: [{ id: '1', url: 'https://x.com/alice/status/1' }] };
    const calls: Called = [];
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'action.spec.get') throw new Error('unknown_action');
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === 'replies/inbox' || id === SOCIAL_ACTIONS.draftsList) return { items: [], nextCursor: null };
        calls.push([id, input]);
        if (id === 'post-publish') return receipt;
        if (id === 'scheduled-cancel') return { scheduledPostId: upcoming.id, cancelled: true };
        const cancelled = calls.some(([action]) => action === 'scheduled-cancel');
        const sent = calls.some(([action, input]) => action === 'post-publish' &&
          input && typeof input === 'object' && 'scheduledPostId' in input && input.scheduledPostId === saved.id);
        const items = [sent ? { ...saved, outcome: receipt } : saved,
          { ...upcoming, automation: { ...upcoming.automation, enabled: !cancelled } }];
        return { items, nextCursor: null };
      },
    });
    await page.press(await page.getByRole('button', { name: 'Post now' }));
    expect(calls).toEqual([
      ['scheduled-list', {}], ['post-publish', { account: nativeAccount, scheduledPostId: saved.id, parts: saved.parts }], ['scheduled-list', {}],
    ]);
    const upcomingPost = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Upcoming release'));
    if (!upcomingPost) throw new Error('Upcoming release is missing');
    await page.press(upcomingPost);
    await page.press(await page.getByRole('button', { name: 'Cancel post' }));
    expect(calls.slice(-2)).toEqual([['scheduled-cancel', { scheduledPostId: upcoming.id }], ['scheduled-list', {}]]);
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    expect(document.body.textContent).toContain('Missed release');
  });

  it('presents the typed Send reply refusal and keeps the Published reply draft editable', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const reported = vi.spyOn(console, 'error');
    const networkPost = { id: 'release-note', url: 'https://x.com/alice/status/release-note' };
    const parentComment = { id: 'launch-comment', author: 'Morgan', text: 'Looking forward to this' };
    const row = { id: 'published-release', account: nativeAccount, scheduledAt: NOW,
      parts: [{ text: 'Published release' }], automation: null, outcome: { status: 'published', posts: [networkPost] } };
    const message = 'Reply action refused';
    const reason = 'Reconnect this account before replying';
    const presentActionFailure = vi.fn(() => ({ reason, nextStep: null, technicalDetails: [] }));
    const send = vi.fn((_input: JsonValue | undefined) => {
      throw new PluginError({ code: 'denied', message });
    });
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === SOCIAL_ACTIONS.scheduledList) return { items: [row], nextCursor: null };
        if (id === SOCIAL_ACTIONS.repliesList) return { items: [parentComment], nextCursor: null };
        if (id === SOCIAL_ACTIONS.reply) return send(input);
        return null;
      },
      presentActionFailure,
    });

    await page.press(await page.getByRole('tab', { name: 'Published' }));
    await page.press(await buttonNamed(page, 'Published release'));
    await page.press(await page.getByRole('button', { name: 'Reply' }));
    // Counts and replies of one post stand side by side; React drops one of two that share a key.
    expect(reported.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([]);
    reported.mockRestore();
    await enterText('Your reply', 'Thanks for trying it');
    await page.press(await page.getByRole('button', { name: 'Send reply' }));

    expect(send).toHaveBeenCalledWith({ account: nativeAccount, postId: networkPost.id,
      parentCommentId: parentComment.id, part: { text: 'Thanks for trying it' } });
    const draft = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your reply"]');
    expect(draft()?.value).toBe('Thanks for trying it');
    await enterText('Your reply', 'Thanks for trying the release');
    expect(draft()?.value).toBe('Thanks for trying the release');
    expect(document.body.textContent).toContain(parentComment.text);
    await vi.waitFor(() => expect(document.body.textContent).toContain(reason));
    expect(document.body.textContent).not.toContain(message);
    expect(presentActionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.objectContaining({ errorCode: 'denied', message }) }),
    );
  });

  it('keeps the proposed slot editable and presents the typed Save refusal', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const original = Math.ceil((Date.now() + 86_400_000) / 60_000) * 60_000;
    const suggested = original + 86_400_000;
    const row = { id: 'release-schedule', account: nativeAccount, scheduledAt: original,
      parts: [{ text: 'Release schedule' }], automation: { automationId: 'schedule', enabled: true, missedSchedules: [] }, outcome: null };
    const message = 'This update requires approval';
    const reason = 'Confirm this change in Approvals';
    const presentActionFailure = vi.fn(() => ({ reason, nextStep: null, technicalDetails: [] }));
    const save = vi.fn((_input: JsonValue | undefined) => { throw new PluginError({ code: 'approval_required', message }); });
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === SOCIAL_ACTIONS.scheduledList) return { items: [row], nextCursor: null };
        if (id === SOCIAL_ACTIONS.nextSlot) return { scheduledAt: suggested };
        if (id === SOCIAL_ACTIONS.scheduledUpdate) return save(input);
        return null;
      },
      presentActionFailure,
    });
    await page.press(await buttonNamed(page, 'Release schedule'));
    await page.press(await page.getByRole('button', { name: 'Reschedule…' }));
    await page.press(await page.getByRole('button', { name: 'Next available slot' }));
    const dateField = () => document.querySelector<HTMLInputElement>('[data-testid="social.edit.scheduledAt-date-input"]');
    const proposedDay = dateField()?.value;
    expect(proposedDay).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    await page.press(await page.getByRole('button', { name: 'Save changes' }));
    expect(save).toHaveBeenCalledWith({ account: nativeAccount, scheduledPostId: row.id, scheduledAt: suggested });
    expect(dateField()?.value).toBe(proposedDay);
    expect((await page.getByRole('button', { name: 'Save changes' })).state?.disabled).toBeFalsy();
    await vi.waitFor(() => expect(document.body.textContent).toContain(reason));
    expect(document.body.textContent).not.toContain(message);
    expect(presentActionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.objectContaining({ errorCode: 'approval_required', message }) }),
    );
  });

  it('shows the typed host reason when cancellation is refused and retains the queued post', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const scheduledAt = Math.ceil((Date.now() + 86_400_000) / 60_000) * 60_000;
    const row = { id: 'release-cancellation', account: nativeAccount, scheduledAt,
      parts: [{ text: 'Release cancellation' }], automation: { automationId: 'schedule', enabled: true, missedSchedules: [] }, outcome: null };
    const message = 'Cancellation refused';
    const reason = 'This schedule belongs to another member';
    const refreshedText = 'Release cancellation still scheduled';
    let responseRow = row;
    const presentActionFailure = vi.fn(() => ({ reason, nextStep: null, technicalDetails: [] }));
    const cancel = vi.fn((_input: JsonValue | undefined) => {
      responseRow = { ...row, parts: [{ text: refreshedText }] };
      throw new PluginError({ code: 'denied', message });
    });
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === SOCIAL_ACTIONS.scheduledList) return { items: [responseRow], nextCursor: null };
        if (id === SOCIAL_ACTIONS.scheduledCancel) return cancel(input);
        return null;
      },
      presentActionFailure,
    });
    await page.press(await buttonNamed(page, 'Release cancellation'));
    await page.press(await page.getByRole('button', { name: 'Cancel post' }));
    expect(cancel).toHaveBeenCalledWith({ scheduledPostId: row.id });
    await vi.waitFor(() => expect(document.body.textContent).toContain(reason));
    expect(document.body.textContent).not.toContain(message);
    await vi.waitFor(() => expect(byTestId(`social.post.detail.${row.id}`)?.textContent).toContain(refreshedText));
    expect(presentActionFailure).toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.objectContaining({ errorCode: 'denied', message }) }),
    );
  });

  it('sends the remaining parts of the selected thread and refreshes the original row', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const first = { id: '1', url: 'https://x.com/alice/status/1' };
    const saved = { id: 'partial', account: nativeAccount, scheduledAt: NOW,
      parts: [{ text: 'Original opening' }, { text: 'Remaining post' }], automation: null,
      outcome: { status: 'partial', posts: [first], failedIndex: 1, cause: { code: 'rate_limited' } } };
    let sent = false;
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        const outcome = { status: 'published', posts: [first, { id: '2', url: 'https://x.com/alice/status/2' }] };
        if (id === 'post-publish') {
          expect(input).toEqual({ account: nativeAccount, scheduledPostId: saved.id, startIndex: 1, parts: saved.parts.slice(1) });
          sent = true;
          return outcome;
        }
        return { items: [sent ? { ...saved, outcome } : saved], nextCursor: null };
      },
    });
    const partial = (await page.getAllByRole('button')).find(({ name }) => name?.includes('Original opening'));
    if (!partial) throw new Error('Partial thread is missing');
    await page.press(partial);
    expect(await page.queryByRole('button', { name: 'Post now' })).toBeUndefined();
    const [postTheRest] = await page.getAllByRole('button', { name: 'Post the rest' });
    await page.press(postTheRest!);
    expect(await page.queryByRole('button', { name: 'Post the rest' })).toBeUndefined();
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    expect(document.body.textContent).toContain('Original opening');
  });
});

function byTestId(id: string): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

async function postsPage(
  options: Readonly<{
    tab?: SocialPostsTab;
    conditions?: readonly SocialCondition[];
    accounts?: readonly SocialAccountFacts[];
    posts?: typeof queue;
    published?: ReturnType<typeof projectSocialPublished>;
    platform?: 'web' | 'ios';
    plugins?: Readonly<{ design: 'available' | 'unavailable'; seo: 'available' | 'unavailable'; analytics: 'available' | 'unavailable' }>;
    compose?: boolean;
    media?: SocialComposerDraft['media'];
    cloudSites?: readonly { id: string; displayName: string }[];
    extraIntents?: Partial<SocialPostIntents>;
  }> = {},
) {
  const calls: Called = [];
  const intents = { ...recorder<SocialPostIntents>(POST_INTENTS, calls), ...options.extraIntents };
  const composer = {
    // As the real surface answers a success: every account in the draft has its own outcome.
    submit: async (draft: SocialComposerDraft) => {
      calls.push(['submit', draft]);
      const outcome = draft.scheduledAt === null ? 'published' as const : 'scheduled' as const;
      return { complete: true, settled: new Map(draft.accounts.map(account => [account.accountId, outcome])) };
    },
    designVisual: (draft: SocialComposerDraft) => { calls.push(['designVisual', draft]); },
  };
  const page = await mount(
    () => (
      <SocialPostsPage
        accounts={options.accounts ?? ACCOUNTS}
        queue={options.posts ?? queue}
        published={options.published ?? PUBLISHED}
        clock={clock}
        intents={intents}
        networkMark={mark}
        narrow={options.platform === 'ios'}
        composer={composer}
        campaignIntents={{ draftForCampaign: (campaign) => { calls.push(['draftForCampaign', campaign.tag]); } }}
        {...(options.plugins === undefined ? {} : { plugins: options.plugins })}
        {...(options.compose ? { initialCompose: true } : {})}
        {...(options.media ? { initialComposeMedia: options.media } : {})}
        {...(options.cloudSites ? { cloudSites: options.cloudSites } : {})}
        {...(options.tab === undefined ? {} : { initialTab: options.tab })}
        {...(options.conditions === undefined
          ? {}
          : { initialConditions: options.conditions })}
      />
    ),
    options.platform,
  );
  return { page, calls };
}

describe('Growth → Social → Posts', () => {
  it('renders immediate and scheduled receipts together in Published', async () => {
    const account = ACCOUNTS[0]!;
    const reference = { accountId: account.id, service: { localId: account.network } };
    const published = projectSocialPublished({
      accounts: ACCOUNTS,
      posts: [
        { id: 'sent-now', account: reference, parts: [{ text: 'Sent immediately' }], scheduledAt: NOW,
          outcome: { status: 'published', publishedAt: NOW, posts: [{ id: 'one', url: 'https://x.com/alice/status/one' }] } },
        { id: 'sent-later', account: reference, parts: [{ text: 'Sent by Automation' }], scheduledAt: NOW,
          outcome: { status: 'published', publishedAt: NOW + 100, posts: [{ id: 'two', url: 'https://x.com/alice/status/two' }] } },
      ],
    });
    await postsPage({ tab: 'published', published });
    expect(document.body.textContent).toContain('Sent immediately');
    expect(document.body.textContent).toContain('Sent by Automation');
  });

  it('leads the queue with what needs you, then the days posts go out, as one header, tabs and search', async () => {
    const { page } = await postsPage();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Social');
    expect(text).toContain(
      'What your agents post, when it goes out, and what comes back.',
    );
    await page.getByRole('tab', { name: 'Queue' });
    await page.getByRole('tab', { name: 'Published' });
    await page.getByRole('tab', { name: 'Replies' });
    expect(byTestId('social.search')).not.toBeNull();
    const order = ['Needs you', 'Tomorrow', 'Next week'].map((title) =>
      text.indexOf(title),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain('Lumen 1.42 is out.');
    expect(byTestId('social.post.launch-thread:chrome')?.textContent).toContain(
      '3 posts',
    );
    expect(byTestId('social.post.launch-thread:chrome')?.textContent).toContain(
      'Tomorrow, 9:00 AM',
    );
    // Published and cancelled posts are not in the queue.
    expect(byTestId('social.post.pricing-out')).toBeNull();
    expect(byTestId('social.post.cancelled')).toBeNull();
  });

  it('offers each needs-you recovery in its card and routes it to the owner\u2019s verb', async () => {
    const { page, calls } = await postsPage();
    expect(byTestId('social.post.missed-dark-mode:chrome')?.textContent).toContain(
      'dev-box-2 was offline at 9:00 AM',
    );
    expect(byTestId('social.post.video-indexer:chrome')?.textContent).toContain(
      'Video missing',
    );
    expect(byTestId('social.post.video-indexer:chrome')?.textContent).toContain(
      'indexer-bench.mp4 moved from ~/Design',
    );
    expect(
      byTestId('social.post.unconfirmed-monorepos:chrome')?.textContent,
    ).toContain('LinkedIn didn\u2019t answer in time');
    await page.press(await page.getByRole('button', { name: 'Post now' }));
    await page.press(await page.getByRole('button', { name: 'Relink file…' }));
    await page.press(
      await page.getByRole('button', { name: 'Verify on profile' }),
    );
    expect(
      calls.map(([name, post]) => [name, (post as { id: string }).id]),
    ).toEqual([
      ['postNow', 'missed-dark-mode'],
      ['relinkFile', 'video-indexer'],
      ['verifyOnProfile', 'unconfirmed-monorepos'],
    ]);
    // A post that never fires late: Missed offers no automatic resend, only the person's Post now.
    expect(calls.some(([name]) => name === 'cancel')).toBe(false);
  });

  it('shows the part of a thread that went out and offers to post the rest (AI-8)', async () => {
    const partial = projectSocialQueue({
      posts: [PARTIAL],
      accounts: ACCOUNTS,
      now: NOW,
      timeZone: ZONE,
    });
    const { page, calls } = await postsPage({ posts: partial });
    expect(byTestId('social.post.partial-thread:chrome')?.textContent).toContain(
      '2 of 3 went out',
    );
    await page.press(await page.getByRole('button', { name: 'Post the rest' }));
    expect(calls).toEqual([['postTheRest', partial[0]]]);
  });

  it('opens a post into when and where it goes out, the shared thread preview and its pinned verbs', async () => {
    const { page, calls } = await postsPage();
    await page.press(await page.findByRole('button', { name: queueLabel() }));
    const detail = byTestId('social.post.detail.launch-thread');
    expect(detail?.textContent).toContain(
      'dev-box-2 sends it; if it is off, the post waits for you.',
    );
    expect(byTestId('social.thread')?.textContent).toContain(
      'Free for open source.',
    );
    expect(byTestId('social.detail.footer')?.textContent).toContain(
      'Edit with an agent',
    );
    await page.press(await page.getByRole('button', { name: 'Cancel post' }));
    expect(calls).toEqual([
      ['cancel', queue.find((post) => post.id === 'launch-thread')],
    ]);
  });

  it('says nothing is queued, and leads to an agent draft', async () => {
    const { page, calls } = await postsPage({ posts: [] });
    expect(document.body.textContent).toContain('Nothing queued');
    await page.press(
      await page.getByRole('button', { name: 'Draft with agent' }),
    );
    expect(calls[0]?.[0]).toBe('draftWithAgent');
  });

  it('without a connected account leads to Settings → Social instead of an empty queue', async () => {
    const { page, calls } = await postsPage({ accounts: [], posts: [], published: [] });
    expect(document.body.textContent).toContain('Connect an account to post');
    expect(byTestId('social.queue')).toBeNull();
    await page.press(
      await page.getByRole('button', { name: 'Open Settings → Social' }),
    );
    expect(calls.map(([intent]) => intent)).toEqual(['openSettings']);
  });

  it('shows published posts with their numbers and replies, one press from an agent reply', async () => {
    const { page, calls } = await postsPage({ tab: 'published' });
    expect(byTestId('social.published.pricing-thread:chrome')?.textContent).toContain('3 replies, 2 new');
    await page.press(
      await page.findByRole('button', { name: publishedLabel() }),
    );
    const detail = byTestId('social.published.detail.pricing-thread');
    expect(detail?.textContent).toContain('14.2K');
    expect(detail?.textContent).toContain('Site clicks');
    expect(byTestId('social.reply.r3')?.textContent).toContain('You replied');
    expect(byTestId('social.reply.r3.agent')).toBeNull();
    const [first] = await page.getAllByRole('button', { name: 'Reply with agent' });
    await page.press(first!);
    expect(calls[0]?.[0]).toBe('replyWithAgent');
    expect((calls[0]?.[1] as { id: string }).id).toBe('r1');
  });

  it('says an applied filter once, as a token, and narrows the list to it', async () => {
    await postsPage({
      tab: 'published',
      conditions: [
        { fieldId: 'replies', operator: 'is', values: ['unanswered'] },
      ],
    });
    const tokens = byTestId('social.filter') ?? document.body;
    expect(tokens.textContent).toContain('Replies');
    expect(tokens.textContent).toContain('Unanswered');
    expect(byTestId('social.published.pricing-thread')).not.toBeNull();
    expect(byTestId('social.published.pricing-linkedin')).toBeNull();
  });
});

describe('Growth → Social → Posts on a phone', () => {
  it('lays the queue flat (no card per post), keeps each recovery, and pushes the detail with its verbs pinned', async () => {
    const { page, calls } = await postsPage({ platform: 'ios' });
    // Flat rows: no card frame around any post.
    expect(byTestId('social.post.missed-dark-mode:chrome')).toBeNull();
    const row = byTestId('social.post.missed-dark-mode');
    expect(row).not.toBeNull();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Missed');
    expect(text).toContain('dev-box-2 was offline at 9:00 AM');
    expect(text).toContain('indexer-bench.mp4');
    await page.press(await page.getByRole('button', { name: 'Relink file…' }));
    expect(calls.map(([name]) => name)).toEqual(['relinkFile']);
    await page.press(await page.findByRole('button', { name: queueLabel() }));
    expect(byTestId('social.post.detail.launch-thread')).not.toBeNull();
    expect(byTestId('social.detail.footer')?.textContent).toContain('Cancel post');
  });
});

function queueLabel(): string {
  return '@lumendev, Tomorrow, 9:00 AM, Lumen 1.42 is out. Search that understands your codebase, not just your filenames. Ask \u201Cwhere do we retry webhooks?\u201D and land on the line.';
}

function publishedLabel(): string {
  return '@lumendev, Lumen 1.41: a pricing page that answers the question before you ask it. Every plan now shows what it costs for your repo count.';
}

const PROVIDERS = nativeProviders.map((provider) => ({ ...provider, service: { pluginId: 'happier.social', localId: provider.id } }));

describe('Settings → Social', () => {
  async function settingsPage(initialSetup?: SocialNetwork, translations?: Readonly<Record<string, string>>) {
    const calls: Called = [];
    const intents = recorder<SocialSettingsIntents>(SETTINGS_INTENTS, calls);
    const page = await mount(() => (
      <SocialSettingsPage
        accounts={ACCOUNTS}
        providers={PROVIDERS}
        needsYou={countSocialNeedsYou(queue)}
        callbackUrls={{ x: 'https://app.happier.dev/oauth/callback/x' }}
        networkMark={mark}
        intents={intents}
        {...(initialSetup === undefined ? {} : { initialSetup })}
      />
    ), 'web', translations);
    return { page, calls };
  }

  it('stays lean: accounts, approval, and one way to the queue in Growth', async () => {
    const { page, calls } = await settingsPage();
    const text = document.body.textContent ?? '';
    expect(text).toContain('@lumendev');
    expect(text).toContain('Ada Lin');
    expect(text).toContain('Before an agent posts');
    expect(byTestId('social.settings.posts.row')?.textContent).toContain(
      '3 need you',
    );
    // No queue rows in Settings.
    expect(text).not.toContain('Dark mode that finally matches');
    await page.press(await page.getByRole('button', { name: 'Reconnect' }));
    expect(calls).toEqual([['reconnect', LINKEDIN_ACCOUNT]]);
  });

  it('says what a network needs before connecting in the App language', async () => {
    const german: Readonly<Record<string, string>> = germanTexts;
    for (const { id, connectGuide } of nativeProviders) {
      if (connectGuide === undefined || id === 'x' || id === 'linkedin' || id === 'bluesky') continue;
      const { page } = await settingsPage(id, german);
      const line = german[`plugins.social.settings.guide.${id}`];
      expect(line, id).toBeDefined();
      expect(byTestId(`social.settings.setup.${id}`)?.textContent).toContain(line);
      await page.dispose();
    }
  });

  it('lists all eight networks from the provider catalog with what each supports, where it posts from, and its connection', async () => {
    const { page, calls } = await settingsPage();
    const networks = byTestId('social.settings.networks')?.textContent ?? '';
    for (const name of ['X', 'LinkedIn', 'Bluesky', 'Instagram Business or Creator', 'Facebook Pages', 'Threads', 'Mastodon', 'Dev.to']) {
      expect(networks).toContain(name);
    }
    expect(byTestId('social.settings.network.x')?.textContent).toContain('Up to 280 characters');
    expect(byTestId('social.settings.network.x')?.textContent).toContain('Connected');
    expect(byTestId('social.settings.network.linkedin')?.textContent).toContain('Reconnect needed');
    expect(byTestId('social.settings.network.instagram')?.textContent).toContain('Image or video required');
    expect(byTestId('social.settings.network.mastodon')?.textContent).toContain('Posts from your Machine');
    expect(byTestId('social.settings.network.mastodon')?.textContent).toContain('Not connected');
    expect(byTestId('social.settings.network.devto')?.textContent).toContain('No length limit');
    // No network publishes from Happier Cloud yet (no zero-Machine Social job producer), so none may claim it.
    expect(byTestId('social.settings.network.devto')?.textContent).toContain('Posts from your Machine');
    expect(networks).not.toContain('Happier Cloud');
    await page.press(await buttonNamed(page, 'Instagram Business or Creator'));
    expect(byTestId('social.settings.setup.instagram')?.textContent).toContain('Connect a professional account with content publishing permission.');
    await page.press(await page.getByRole('button', { name: 'Connect Instagram' }));
    expect(calls).toEqual([['connect', { pluginId: 'happier.social', localId: 'instagram' }]]);
  });

  it('guides a bring-your-own X app in three steps and hands the keys to Connected Accounts', async () => {
    const { page, calls } = await settingsPage();
    await page.press(await buttonNamed(page, 'Up to 280 characters'));
    const setup = byTestId('social.settings.setup.x');
    expect(setup?.textContent).toContain(
      'Create an app in the X developer portal',
    );
    expect(setup?.textContent).toContain('Set its callback URL');
    expect(setup?.textContent).toContain('Paste the app\u2019s keys');
    await page.press(await page.getByRole('button', { name: 'Open portal' }));
    await page.press(await page.getByRole('button', { name: 'Copy' }));
    await page.press(await page.getByRole('button', { name: 'Connect X' }));
    expect(calls).toEqual([
      ['openDeveloperPortal', 'x'],
      ['copy', 'https://app.happier.dev/oauth/callback/x'],
      ['connect', { pluginId: 'happier.social', localId: 'x' }],
    ]);
    // The page never holds a key or password: no secret field is drawn here.
    expect(document.body.querySelector('input[type="password"]')).toBeNull();
  });

  it('connects Bluesky with an app password through the host, never a field on this page', async () => {
    const { page, calls } = await settingsPage('bluesky');
    expect(byTestId('social.settings.setup.bluesky')?.textContent).toContain(
      'Create an app password',
    );
    await page.press(
      await page.getByRole('button', { name: 'Connect Bluesky' }),
    );
    expect(calls).toEqual([['connect', { pluginId: 'happier.social', localId: 'bluesky' }]]);
  });

  it('reads the providers-list catalog on the live page, and keeps the built-in networks when it cannot', async () => {
    const { default: surface } = await import('./SocialSettingsSurface.js');
    const contributed = { id: 'pixelfed', displayName: 'Pixelfed', service: { pluginId: 'acme.pixelfed', localId: 'pixelfed' },
      cloudEligible: false, supportsThreads: false, supportsVideo: false, supportsReplies: true, supportsMetrics: false,
      maxLength: 500, lengthUnit: 'chars' };
    let failCatalog = false;
    const handlers: PluginUiTestkitHostHandlers = {
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'providers-list') {
          if (failCatalog) throw new PluginError({ code: 'plugin_action_unavailable' });
          return { providers: [...PROVIDERS, contributed] };
        }
        return { items: [], nextCursor: null };
      },
    };
    await mountNative(surface, handlers);
    expect(byTestId('social.settings.network.pixelfed')?.textContent).toContain('Pixelfed');
    expect(byTestId('social.settings.network.threads')).not.toBeNull();
    for (const fixture of mounted.splice(0)) await fixture.dispose();
    failCatalog = true;
    await mountNative(surface, handlers);
    expect(byTestId('social.settings.network.pixelfed')).toBeNull();
    expect(byTestId('social.settings.network.devto')?.textContent).toContain('Dev.to');
  });
});

const LAUNCH_CARD = {
  artifactId: 'artifact-launch-card', artifactRevision: { bodyVersion: 3 }, sha256: 'a'.repeat(64),
  path: 'launch-card.png', altText: 'Lumen 1.43 launch card',
} as const;
const INSTAGRAM_ACCOUNT: SocialAccountFacts = {
  id: 'ig-lumen', network: 'instagram', handle: '@lumen.studio', displayName: 'Lumen',
  profileUrl: 'https://www.instagram.com/lumen.studio', reconnectRequired: false,
  constraints: { maxLength: 2200, lengthUnit: 'chars' },
};

const ALL_PLUGINS = { design: 'available', seo: 'available', analytics: 'available' } as const;
const NO_PLUGINS = { design: 'unavailable', seo: 'unavailable', analytics: 'unavailable' } as const;

async function buttonNamed(page: PluginUiTestkit, part: string) {
  const found = (await page.getAllByRole('button')).find(({ name }) => name?.includes(part));
  if (!found) throw new Error(`Missing button ${part}`);
  return found;
}

describe('Growth → Social → Calendar', () => {
  it('previews one slot for the selected post and saves only on confirmation', async () => {
    const suggested = Math.ceil((Date.now() + 86_400_000) / 60_000) * 60_000;
    const nextSlot = vi.fn<NonNullable<SocialPostIntents['nextSlot']>>(async () => suggested);
    const saveScheduled = vi.fn(async () => true);
    const { page } = await postsPage({ tab: 'calendar', extraIntents: { nextSlot, saveScheduled } });
    await page.press(await buttonNamed(page, 'Lumen 1.42 is out'));
    await page.press(await page.getByRole('button', { name: 'Reschedule…' }));
    await page.press(await page.getByRole('button', { name: 'Next available slot' }));
    expect(nextSlot).toHaveBeenCalledOnce();
    expect(nextSlot.mock.calls[0]?.[0]).toMatchObject({ id: 'launch-thread' });
    expect(saveScheduled).not.toHaveBeenCalled();
    await page.press(await page.getByRole('button', { name: 'Save changes' }));
    expect(saveScheduled).toHaveBeenCalledWith(expect.objectContaining({ id: 'launch-thread' }), { scheduledAt: suggested });
  });

  it('reuses the paged Queue history for Calendar month and week without rereading publications', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const reads: unknown[] = [];
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-23T12:00:00Z'));
    const queued = (id: string, scheduledAt: number) => ({
      id, account: nativeAccount, scheduledAt, parts: [{ text: id }], automationId: id,
      automation: { automationId: id, enabled: true }, outcome: null,
    });
    const inWeek = queued('Queue-only December fixture', Date.parse('2026-12-27T12:00:00Z'));
    const outOfWeek = queued('Queue-only November fixture', Date.parse('2026-11-26T12:00:00Z'));
    const published = { ...queued('Published December fixture', Date.parse('2026-12-19T12:00:00Z')),
      outcome: { status: 'published', publishedAt: Date.parse('2026-12-22T12:00:00Z'),
        posts: [{ id: 'published-fixture', url: 'https://social.example/1' }] },
    };
    const undated = { ...queued('Legacy publication without a receipt date', Date.parse('2026-12-24T12:00:00Z')),
      outcome: { status: 'published', posts: [{ id: 'legacy-fixture', url: 'https://social.example/legacy' }] },
    };
    try {
      const page = await mountNative(surface, {
        executeAction: ({ action, input }) => {
          const id = typeof action === 'string' ? action : action.localId;
          if (id === 'connectedServices.accounts.list') return nativeAccounts;
          if (id !== 'scheduled-list') return null;
          reads.push(input);
          if (input && typeof input === 'object' && 'calendar' in input) {
            return { items: [published], nextCursor: null };
          }
          return input && typeof input === 'object' && 'cursor' in input
            ? { items: [published, undated], nextCursor: null }
            : { items: [outOfWeek, inWeek], nextCursor: 'publications' };
        },
      }, { view: 'calendar' });
      await page.findByRole('button', { name: 'Next month' });
      await page.press(await page.getByRole('radio', { name: 'Week' }));
      await page.findByRole('button', { name: 'Next week' });
      const week = byTestId('social.calendar.week');
      expect(week?.textContent).toContain('Queue-only December fixture');
      expect(week?.textContent).toContain('Published December fixture');
      expect(week?.textContent).not.toContain('Queue-only November fixture');
      expect(week?.textContent).not.toContain('Legacy publication without a receipt date');
      await page.press(await page.getByRole('radio', { name: 'Month' }));
      await page.press(await page.getByRole('button', { name: 'Next month' }));
      await page.press(await page.getByRole('tab', { name: 'Published' }));
      await buttonNamed(page, 'Legacy publication without a receipt date');
      expect(reads).toEqual([{}, { cursor: 'publications' }]);
    } finally { clock.mockRestore(); }
  });

  it('lays the month out with each post on its day and opens a pressed post in the same detail as the queue', async () => {
    const { page } = await postsPage({ tab: 'calendar' });
    expect(byTestId('social.calendar.month')).not.toBeNull();
    // Monday-first whole weeks: December 2026 starts on Tuesday, so Monday Nov 30 leads the grid.
    expect(byTestId('social.calendar.day.2026-11-30')).not.toBeNull();
    expect(byTestId('social.calendar.day.2026-12-03')?.textContent).toContain('Lumen 1.42 is out');
    expect(byTestId('social.calendar.day.2026-12-10')?.textContent).toContain('Webhook retries');
    await page.press(await buttonNamed(page, 'Lumen 1.42 is out'));
    expect(byTestId('social.calendar.detail')).not.toBeNull();
    expect(byTestId('social.post.detail.launch-thread')).not.toBeNull();
  });

  it('switches to the week and narrows to one network by its chip', async () => {
    const { page } = await postsPage({ tab: 'calendar' });
    await page.press(await page.getByRole('radio', { name: 'Week' }));
    expect(byTestId('social.calendar.week')).not.toBeNull();
    expect(byTestId('social.calendar.month')).toBeNull();
    expect(byTestId('social.calendar.week')?.textContent).toContain('Lumen 1.42 is out');
    await page.press(await page.getByRole('button', { name: 'Bluesky' }));
    expect(byTestId('social.calendar.week')?.textContent).not.toContain('Lumen 1.42 is out');
  });

  it('proposes the dropped date in the same Calendar editor without saving until confirmed', async () => {
    vi.setSystemTime(new Date(NOW));
    onTestFinished(() => { vi.useRealTimers(); });
    const saveScheduled = vi.fn<NonNullable<SocialPostIntents['saveScheduled']>>(async () => true);
    const { page } = await postsPage({ tab: 'calendar', extraIntents: { saveScheduled } });
    const source = byTestId('social.calendar.entry.queue:launch-thread');
    const day = byTestId('social.calendar.day.2026-12-24');
    if (!source || !day) throw new Error('Calendar fixture is missing its source or target day');
    const data = new Map<string, string>();
    const dataTransfer = { setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '', get types() { return [...data.keys()]; } };
    const drag = (target: HTMLElement, type: string) => target.dispatchEvent(Object.assign(
      new Event(type, { bubbles: true, cancelable: true }), { dataTransfer },
    ));
    await act(async () => { drag(source, 'dragstart'); drag(day, 'dragover'); drag(day, 'drop'); });
    expect(byTestId('social.post.detail.launch-thread')).not.toBeNull();
    const dateField = document.querySelector<HTMLInputElement>('[data-testid="social.edit.scheduledAt-date-input"]');
    expect(dateField?.value).toBe('2026-12-24');
    expect(saveScheduled).not.toHaveBeenCalled();
    await page.press(await page.getByRole('button', { name: 'Save changes' }));
    expect(saveScheduled).toHaveBeenCalledOnce();
    const scheduledAt = saveScheduled.mock.calls[0]?.[1].scheduledAt;
    expect(new Date(scheduledAt ?? 0).getDate()).toBe(24);
  });

  it('lists the days as an agenda on a phone', async () => {
    await postsPage({ tab: 'calendar', platform: 'ios' });
    expect(byTestId('social.calendar.agenda')?.textContent).toContain('Lumen 1.42 is out');
    expect(byTestId('social.calendar.month')).toBeNull();
  });
});

describe('Growth → Social → Campaigns', () => {
  it('groups campaigns running before ended and shows one campaign with its posts and Keyword Lists', async () => {
    const { page, calls } = await postsPage({ tab: 'campaigns', plugins: ALL_PLUGINS });
    const list = byTestId('social.campaigns')?.textContent ?? '';
    expect(list.indexOf('launch-1-43')).toBeGreaterThanOrEqual(0);
    expect(list.indexOf('launch-1-43')).toBeLessThan(list.indexOf('pricing-1-41'));
    await page.press(await buttonNamed(page, 'launch-1-43'));
    const detail = byTestId('social.campaign.detail.launch-1-43');
    expect(detail?.textContent).toContain('Scheduled');
    expect(byTestId('social.campaign.post.launch-thread')).not.toBeNull();
    expect(byTestId('social.campaign.post.webhook-retries')).not.toBeNull();
    expect(byTestId('social.campaign.keywords')?.textContent).toContain('1 Keyword List attached.');
    // Nothing in this campaign has gone out, so site numbers are unknown, never 0.
    expect(byTestId('social.campaign.siteClicks')?.textContent).toContain('Not measured');
    expect(byTestId('social.campaign.siteClicks')?.textContent).not.toMatch(/\b0\b/);
    // The header keeps its general Draft with agent; the campaign's own one is the last on the page.
    const drafts = await page.getAllByRole('button', { name: 'Draft with agent' });
    await page.press(drafts[drafts.length - 1]!);
    expect(calls).toContainEqual(['draftForCampaign', 'launch-1-43']);
  });

  it('counts one post, reply, view, like and site click as one', async () => {
    const [post] = PUBLISHED;
    const [reply] = post!.replies;
    const published = (replies: typeof post.replies) => [{ ...post!, replies, metrics: { asOf: NOW, counts: { views: 1, likes: 1 } },
      site: { status: 'measured' as const, siteClicks: 1, signUps: 0, asOf: NOW, observedEntries: 1 } }];
    const { page } = await postsPage({ tab: 'published', posts: [], published: published([{ ...reply!, answered: true }]) });
    expect(byTestId('social.published.pricing-thread:chrome')?.textContent).toContain('1 view · 1 like · 1 reply');
    await page.press(await page.getByRole('tab', { name: 'Campaigns' }));
    expect(byTestId('social.campaigns')?.textContent).toMatch(/1 post(?!s)/);
    await page.press(await buttonNamed(page, 'pricing-1-41'));
    expect(byTestId('social.campaign.published.pricing-out')?.textContent).toMatch(/1 site click(?!s)/);
    await postsPage({ tab: 'published', posts: [], published: published([reply!]) });
    expect(document.body.textContent).toContain('1 new reply');
  });

  it('sums only measured site clicks and says when SEO is not installed', async () => {
    const { page } = await postsPage({ tab: 'campaigns', plugins: NO_PLUGINS });
    await page.press(await buttonNamed(page, 'pricing-1-41'));
    expect(byTestId('social.campaign.siteClicks')?.textContent).toContain('186');
    expect(byTestId('social.campaign.keywords')?.textContent).toContain('Happier SEO isn\u2019t installed');
  });
});

describe('Growth → Social → New post', () => {
  it('keeps one phone submit outside the scrollable draft and preview', async () => {
    const { page, calls } = await postsPage({ compose: true, platform: 'ios', accounts: [ACCOUNTS[0]] });
    const body = byTestId('social.compose.body');
    const footer = byTestId('social.compose.footer');
    expect(body?.contains(byTestId('social.compose.text'))).toBe(true);
    expect(body?.contains(byTestId('social.compose.preview'))).toBe(true);
    expect(body?.contains(footer)).toBe(false);
    expect(footer?.contains(byTestId('social.compose.submit'))).toBe(true);
    await enterText('Post text', 'Lumen ships today.');
    const buttons = await page.getAllByRole('button', { name: 'Post to 1 account' });
    expect(buttons).toHaveLength(1);
    await page.press(buttons[0]!);
    expect(calls.filter(([kind]) => kind === 'submit')).toHaveLength(1);
  });

  it('asks the registered slot read once and leaves the post unscheduled until confirmation', async () => {
    const scheduledAt = Math.ceil((Date.now() + 86_400_000) / 60_000) * 60_000;
    const slot = vi.fn(() => ({ scheduledAt }));
    const schedule = vi.fn();
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      [SOCIAL_ACTIONS.nextSlot]: slot,
      [SOCIAL_ACTIONS.schedule]: schedule,
    });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await page.press(await page.getByRole('button', { name: 'Next available slot' }));
    expect(slot).toHaveBeenCalledOnce();
    expect(slot).toHaveBeenCalledWith({ targets: [{ account: accountFor('x') }],
      timeZone: expect.any(String), preferredTimes: [expect.stringMatching(/^\d{2}:\d{2}$/)] });
    expect(schedule).not.toHaveBeenCalled();
  });

  const accountFor = (network: string) => ({
    accountId: network, service: { pluginId: 'happier.social', localId: network },
  });

  async function liveComposer(
    networks: string[],
    publish: (accountId: string, input: unknown) => unknown,
    handlers: Omit<PluginUiTestkitHostHandlers, 'executeAction'> = {},
    actions: Readonly<Record<string, (input: unknown) => unknown>> = {},
    adapterOptions?: Parameters<typeof createPluginUiRnwSemanticSurfaceAdapter>[0],
  ) {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, {
      ...handlers,
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (actions[id]) return actions[id]!(input) as never;
        if (id === 'connectedServices.accounts.list') return { accounts: networks.map(network => ({
          account: { ref: accountFor(network), displayName: network, status: 'connected' },
        })) };
        if (id === 'scheduled-list') return { items: [], nextCursor: null };
        if (id === 'post-publish') {
          const { targets, ...metadata } = input as { targets: { account: ReturnType<typeof accountFor> }[] };
          return { targets: targets.map(target => ({
            account: target.account, outcome: publish(target.account.accountId, { ...target, ...metadata }),
          })) };
        }
        return null;
      },
    }, undefined, adapterOptions);
    await page.press(await page.findByRole('button', { name: 'New post' }));
    await enterText('Post text', 'Lumen ships today.');
    return page;
  }

  it('reads eligible Sites once when Composer first schedules and none just to write a post', async () => {
    const locations = vi.fn(() => ({ items: [{ id: 'release-site', displayName: 'Release Site', baseUrl: 'https://release.example', serverId: 'home' }], nextCursor: null }));
    const capable = vi.fn(({ id }: { id: string }) => {
      if (id.startsWith('happier.seo/')) return {};
      throw new Error('unknown_action');
    });
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      'action.spec.get': input => capable(input as { id: string }),
      'sites/list': locations,
    });
    expect(capable.mock.calls.some(([{ id }]) => id.startsWith('happier.seo/'))).toBe(true);
    expect(locations).toHaveBeenCalledTimes(0);
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await vi.waitFor(() => expect(byTestId('social.compose.delivery')).not.toBeNull());
    expect(locations).toHaveBeenCalledOnce();
    await page.press(await page.getByRole('radio', { name: 'Post now' }));
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    expect(locations).toHaveBeenCalledOnce();

    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    await page.press(await page.findByRole('button', { name: 'New post' }));
    expect(locations).toHaveBeenCalledOnce();
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await vi.waitFor(() => expect(locations).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(byTestId('social.compose.delivery')).not.toBeNull());
    await page.dispose();
  });

  it('counts only the words the person wrote in the preview', async () => {
    const { page } = await postsPage({ compose: true, accounts: [ACCOUNTS[0]] });
    const preview = () => byTestId('social.compose.preview')?.textContent;
    expect(preview()).toContain('Your post appears here as it will go out.');
    expect(preview()).not.toMatch(/\d+\/280/u);
    await enterText('Post text', 'Lumen ships today.');
    expect(preview()).toContain('18/280');
    await page.dispose();
  });

  it('explains why Instagram and DEV Community cannot publish a text-only draft', async () => {
    const sends: string[] = [];
    const page = await liveComposer(['x', 'instagram', 'devto'], id => { sends.push(id); return { status: 'published' }; });
    expect(byTestId('social.compose.target.instagram')?.textContent).toContain('requires an image or video');
    expect(byTestId('social.compose.target.devto')?.textContent).toContain('requires an article title');
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).toBe('true');
    await expect(page.press(await buttonNamed(page, 'Post to 3 accounts'))).rejects.toThrow('no longer pressable');
    expect(sends).toEqual([]);
  });

  it('submits one publication and retries only a refused target', async () => {
    const sends: string[][] = [];
    const page = await liveComposer(['mastodon', 'x', 'bluesky', 'threads'], () => null, {}, {
      'post-publish': input => {
        const targets = (input as { targets?: { account: ReturnType<typeof accountFor> }[] }).targets ?? [];
        sends.push(targets.map(({ account }) => account.accountId));
        return { targets: targets.map(({ account }) => {
          if (account.accountId === 'mastodon') return { account, outcome: { status: 'outcome_unknown', posts: [], failedIndex: 0 } };
          if (account.accountId === 'bluesky' && sends.length === 1) return { account, outcome: { status: 'failed', cause: { code: 'provider_rejected' } } };
          return { account, outcome: { status: 'published', posts: [] } };
        }) };
      },
    });
    await page.press(await buttonNamed(page, 'Post to 4 accounts'));
    expect(sends).toEqual([['mastodon', 'x', 'bluesky', 'threads']]);
    expect(byTestId('social.compose.target.mastodon')?.textContent).toContain('Check the profile');
    await page.press(await buttonNamed(page, 'Retry 1 account'));
    expect(sends).toEqual([['mastodon', 'x', 'bluesky', 'threads'], ['bluesky']]);
    expect(byTestId('social.compose.target.mastodon')?.textContent).toContain('Check the profile');
  });

  it.each([
    { name: 'an approval request', networks: ['x', 'bluesky'], replies: ['approval'],
      said: 'Awaiting approval for 2 accounts.', not: 'Posted', view: undefined },
    { name: 'a refused account posted on retry', networks: ['x', 'bluesky'], replies: ['partial', 'published'],
      said: 'Posted to 2 accounts.', not: 'Awaiting', view: 'View posts' },
    { name: 'a refused account held for approval on retry', networks: ['x', 'bluesky'], replies: ['partial', 'approval'],
      said: 'Posted to 1 account. Awaiting approval for 1 account.', not: 'Scheduled', view: 'View posts' },
  ])('confirms what the Composer settled after $name', async ({ networks, replies, said, not, view }) => {
    const pending = [...replies];
    const page = await liveComposer(networks, () => null, {}, {
      'post-publish': input => {
        const reply = pending.shift();
        if (reply === 'approval') return { kind: 'approval_request_created', artifactId: 'approval-1', actionId: 'happier.social/post-publish' };
        const { targets } = input as { targets: { account: ReturnType<typeof accountFor> }[] };
        return { targets: targets.map(({ account }) => ({ account, outcome: reply === 'partial' && account.accountId === 'bluesky'
          ? { status: 'failed', cause: { code: 'provider_rejected' } } : { status: 'published', posts: [] } })) };
      },
    });
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    if (replies.length > 1) {
      expect(byTestId('social.posted')).toBeNull();
      await page.press(await buttonNamed(page, 'Retry 1 account'));
    }
    expect(byTestId('social.compose')).toBeNull();
    const row = byTestId('social.posted');
    expect(row?.textContent).toContain(said);
    expect(row?.textContent).not.toContain(not);
    expect([...row!.querySelectorAll('[role="button"],button')].map(button => button.textContent)).toEqual(view ? [view] : []);
  });

  it('hands scheduling to a Session and stays open without claiming the post is scheduled', async () => {
    const sends: string[] = [];
    const sessions: string[] = [];
    const page = await liveComposer(['x'], id => { sends.push(id); return { status: 'published' }; }, {
      openSideChat: ({ request }) => {
        if (request.kind === 'seed') sessions.push(request.seed.prompt ?? '');
      },
    });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await page.press(await buttonNamed(page, 'Schedule 1 post'));
    expect(sends).toEqual([]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toContain('post-schedule');
    expect(byTestId('social.compose')).not.toBeNull();
    expect(byTestId('social.compose.handoff')?.textContent).toContain('not scheduled until');
    expect(sessions[0]).toContain('post-schedule');
  });

  const lumenProject = { machineId: 'machine-1', directory: '/work/lumen' };
  /** The queue already schedules from `project`, so the page has a project to read files from. */
  const queuedFrom = (project: Readonly<{ machineId: string; directory: string }>) => () => ({
    items: [{ id: 'queued', account: accountFor('x'), scheduledAt: NOW + 86_400_000, parts: [{ text: 'Queued post' }], outcome: null,
      automation: { automationId: 'a-1', enabled: true, missedSchedules: [], project: { ...project, sessionPlacement: { kind: 'machineDefault' } } } }],
    nextCursor: null,
  });

  it('opens the selected scheduled post beside its detail and keeps manual editing available', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const requests: unknown[] = [];
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'scheduled-list') return queuedFrom(lumenProject)();
        if (id === 'connectedServices.accounts.list') return { accounts: [{
          account: { ref: accountFor('x'), displayName: 'x', status: 'connected' },
        }] };
        return null;
      },
      openSideChat: ({ request }) => { requests.push(request); },
    });
    await page.press(await buttonNamed(page, 'Queued post'));
    await page.press(await page.findByRole('button', { name: 'Edit with an agent' }));
    expect(requests).toEqual([expect.objectContaining({ kind: 'seed', seed: expect.objectContaining({
      prompt: expect.stringContaining('Scheduled post ID: queued.'), skills: ['social-posting'],
    }) })]);
    expect(await page.findByRole('button', { name: 'Edit post…' })).toBeDefined();
  });

  it('names the two queued accounts that will move when their shared scheduled time changes', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const initial = queuedFrom(lumenProject)().items[0]!;
    const scheduledList = vi.fn(() => ({
      items: [
        { ...initial, account: accountFor('x') },
        { ...initial, id: 'queued-bsky', account: accountFor('bluesky'), parts: [{ text: 'Queued for Bluesky' }] },
        { ...initial, id: 'cancelled-mastodon', account: accountFor('mastodon'), outcome: { status: 'cancelled' } },
        { ...initial, id: 'separate-linkedin', account: accountFor('linkedin'),
          automation: { ...initial.automation, automationId: 'unrelated' } },
      ],
      nextCursor: null,
    }));
    const accounts = [['x', 'Alice X'], ['bluesky', 'Betty Bluesky'], ['mastodon', 'Carol Mastodon'],
      ['linkedin', 'Daniel LinkedIn']] as const;
    const page = await mountNative(surface, {
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'scheduled-list') return scheduledList();
        if (id === 'connectedServices.accounts.list') return { accounts: accounts.map(([network, displayName]) => ({
          account: { ref: accountFor(network), displayName, status: 'connected' },
        })) };
        return null;
      },
    });
    await page.press(await buttonNamed(page, 'Queued post'));
    await page.press(await page.findByRole('button', { name: 'Reschedule…' }));
    expect(byTestId('social.edit.sharedSchedule')?.textContent).toContain('Alice X');
    expect(byTestId('social.edit.sharedSchedule')?.textContent).toContain('Betty Bluesky');
    expect(byTestId('social.edit.sharedSchedule')?.textContent).not.toMatch(/Carol Mastodon|Daniel LinkedIn/);
    expect(scheduledList).toHaveBeenCalledTimes(1);
  });

  /**
   * The real `media/prepare` Action from the plugin manifest, invoked as an app page invokes it: there is no plugin
   * workspace root (the CLI filesystem service refuses `plugin_fs_root_unavailable`), and the host's Artifact Actions
   * read the project's file from disk. Only those host services are fakes; the Action, its schema and hashing are real.
   */
  async function realMediaPrepare() {
    const artifacts = new Map<string, Uint8Array>();
    const fromFile: unknown[] = [];
    const noWorkspace = async (): Promise<never> => {
      throw new PluginError({ code: 'plugin_fs_root_unavailable', message: 'Workspace root is unavailable' });
    };
    const execute = async (id: unknown, raw: unknown, options?: ActionExecutionOptions): Promise<unknown> => {
      if (id === 'artifact.publish_from_file') {
        const input = getActionSpec(id).inputSchema.parse(raw);
        fromFile.push(input);
        if (!input.workspace) throw new PluginError({ code: 'workspace_unavailable' });
        const artifactId = `artifact-${artifacts.size + 1}`;
        artifacts.set(artifactId, new Uint8Array(await readFile(join(input.workspace.rootPath, input.path))));
        return { artifactId, revision: { bodyVersion: 1, headerVersion: 1 } };
      }
      if (id === 'artifact.get') {
        const input = getActionSpec(id).inputSchema.parse(raw);
        const bytes = artifacts.get(input.artifactId);
        if (!bytes) return { artifact: null };
        options?.artifactBinaryTransfer?.opened?.(input.artifactId, bytes);
        return { artifact: { artifactId: input.artifactId, revision: { bodyVersion: 1, headerVersion: 1 } } };
      }
      throw new PluginError({ code: 'action_unavailable' });
    };
    const host = await createPluginTestkit({ manifest: social.manifest, module: social.plugin, services: {
      fs: { stat: noWorkspace, readFile: noWorkspace },
      actions: { execute },
    } as never });
    mediaHosts.push(host);
    const pending: Promise<unknown>[] = [];
    return {
      fromFile,
      prepare: (input: unknown) => {
        const result = host.invokeAction('media/prepare', input as JsonValue, { surface: 'ui' });
        pending.push(result);
        return result;
      },
      /** Real file reads settle after the press; let the page take the result inside `act`. */
      settled: () => act(async () => { await Promise.allSettled(pending); }),
    };
  }
  const mediaHosts: Array<Readonly<{ dispose: () => Promise<void> }>> = [];
  const tempDirs: string[] = [];
  afterEach(async () => {
    for (const host of mediaHosts.splice(0)) await host.dispose();
    for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });
  const PNG = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82);
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

  it('uses the registered Preview for each destination and carries the same approved keys after editing', async () => {
    const site = { id: 'launch-site', displayName: 'Lumen', baseUrl: 'https://lumen.dev',
      serverId: 'server-1', environmentId: 'marketing', conversionGoalEvent: 'signup' };
    const sitesList = vi.fn(async () => ({ items: [site], nextCursor: null }));
    const owner = await createPluginTestkit({ manifest: social.manifest, module: social.plugin, services: {
      actions: { execute: async (action: string | { pluginId: string; localId: string }) => {
        if (typeof action === 'object' && action.pluginId === 'happier.seo' && action.localId === 'sites/list') return sitesList();
        throw new PluginError({ code: 'action_unavailable' });
      } },
    } as never });
    mediaHosts.push(owner);
    type Preview = { targets: { account: ReturnType<typeof accountFor>; publicToken: string; parts: { text: string }[] }[] };
    const previews: Preview[] = [];
    const approvalInputs: unknown[] = [];
    const page = await liveComposer(['x', 'bluesky'], () => { throw new Error('Bypassed the approval boundary'); }, {}, {
      'action.spec.get': () => ({}),
      'sites/list': sitesList,
      [SOCIAL_ACTIONS.preview]: async input => {
        const result = await owner.invokeAction(SOCIAL_ACTIONS.preview, input as JsonValue, { surface: 'ui' });
        previews.push(result as Preview);
        return result;
      },
      [SOCIAL_ACTIONS.publish]: input => {
        approvalInputs.push(input);
        return { kind: 'approval_request_created', artifactId: 'review', actionId: 'happier.social/actions/post-publish' };
      },
    }, { overlays: true });
    expect(sitesList).toHaveBeenCalledTimes(0);
    await vi.waitFor(() => expect(byTestId('social.compose.trackLinks')).not.toBeNull());
    await page.press(await page.findByRole('button', { name: 'Track links for a Site' }));
    // The Site picker replaces the Track links button once the Sites read settles.
    await vi.waitFor(() => expect(byTestId('social.compose.trackLinks')).toBeNull());
    const siteChoice = await buttonNamed(page, 'Site');
    expect(sitesList).toHaveBeenCalledOnce();
    await page.press(siteChoice);
    await page.press(await page.findByRole('menuitemradio', { name: 'Lumen' }));
    await enterText('Post text', 'https://lumen.dev/launch?utm_campaign=launch#guide');
    await page.press(await page.findByRole('button', { name: 'Preview tracked links' }));
    const issued = previews[0]!.targets.map(target => target.publicToken);
    expect(new Set(issued).size).toBe(2);
    expect(issued.every(key => typeof key === 'string' && key.length > 0)).toBe(true);
    expect(approvalInputs).toHaveLength(0);
    await enterText('Post text', 'https://lumen.dev/updated?utm_campaign=launch#guide');
    await page.press(await page.findByRole('button', { name: 'Preview tracked links' }));
    expect(previews.map(preview => preview.targets.map(target => target.publicToken))).toEqual([issued, issued]);
    const revised = previews[1]!;
    for (const [index, target] of revised.targets.entries()) {
      const link = new URL(target.parts[0]!.text);
      expect([link.pathname, link.searchParams.get('utm_campaign'), link.searchParams.get('happier_post'), link.hash])
        .toEqual(['/updated', 'launch', issued[index], '#guide']);
    }
    expect(approvalInputs).toHaveLength(0);
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    expect(approvalInputs).toEqual([expect.objectContaining({ attributionSiteId: site.id, targets: revised.targets })]);
  });

  it('reads a project file from the bound project through the real media/prepare and publishes its verified digest', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-attach-'));
    tempDirs.push(directory);
    await mkdir(join(directory, 'assets'));
    await writeFile(join(directory, 'assets', 'launch-card.png'), PNG);
    const media = await realMediaPrepare();
    const prepared: unknown[] = [];
    const sent: unknown[] = [];
    const page = await liveComposer(['x'], (_, input) => { sent.push(input); return { status: 'published' }; }, {}, {
      'scheduled-list': queuedFrom({ machineId: 'machine-1', directory }),
      'media/prepare': (input) => { prepared.push(input); return media.prepare(input); },
    });
    expect(byTestId('social.compose.attach')?.textContent).toContain(directory);
    await enterText('File path in the project', 'assets/launch-card.png');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    await media.settled();
    expect(prepared).toEqual([{ path: 'assets/launch-card.png', project: { machineId: 'machine-1', directory } }]);
    expect(media.fromFile).toMatchObject([{ path: 'assets/launch-card.png', workspace: { machineId: 'machine-1', rootPath: directory } }]);
    expect(byTestId('social.compose.visuals')?.textContent).toContain('launch-card.png');
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    expect(sent).toEqual([{ account: accountFor('x'), parts: [{ text: 'Lumen ships today.', media: [{
      path: 'assets/launch-card.png', artifactId: 'artifact-1', artifactRevision: { bodyVersion: 1, headerVersion: 1 },
      sha256: sha256(PNG), size: PNG.byteLength, mimeType: 'image/png',
    }] }] }]);
  });

  it('focuses the project file field and undoes one removal without changing the other attachment', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-attach-'));
    tempDirs.push(directory);
    const photo = Uint8Array.of(255, 216, 255, 217);
    await writeFile(join(directory, 'card.png'), PNG);
    await writeFile(join(directory, 'photo.jpg'), photo);
    const project = { machineId: 'machine-1', directory };
    const media = await realMediaPrepare();
    const prepared: unknown[] = [];
    const sent: unknown[] = [];
    const page = await liveComposer(['x'], (_, input) => { sent.push(input); return { status: 'published' }; }, {}, {
      'scheduled-list': queuedFrom(project),
      'media/prepare': (input) => { prepared.push(input); return media.prepare(input); },
    }, {
      physicalFocus(target) {
        target.focus();
        return true;
      },
    });
    const addAttachment = await page.queryByRole('button', { name: 'Add attachment' });
    expect(addAttachment).toBeDefined();
    await page.press(addAttachment!);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('File path in the project');
    expect(prepared).toEqual([]);
    expect(byTestId('social.compose.attach')).not.toBeNull();
    expect(byTestId('social.compose.attach.noProject')).toBeNull();
    await enterText('File path in the project', 'card.png');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    await media.settled();
    expect(prepared).toEqual([{ path: 'card.png', project }]);
    await enterText('File path in the project', 'photo.jpg');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    await media.settled();
    await enterText('Alt text for photo.jpg', 'Release photo');
    expect(byTestId('social.compose.media.0')?.textContent).toContain('PNG');
    expect(byTestId('social.compose.media.1')?.textContent).toContain('JPEG');
    await page.press(await page.getByRole('button', { name: 'Remove card.png' }));
    expect(byTestId('social.compose.media.0')?.textContent).toContain('JPEG');
    expect(byTestId('social.compose.media.1')).toBeNull();
    await page.press(await page.getByRole('button', { name: 'Add attachment' }));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('File path in the project');
    expect(byTestId('social.compose.media.0')?.textContent).toContain('JPEG');
    expect(byTestId('social.compose.media.1')).toBeNull();
    await page.press(await page.getByRole('button', { name: 'Undo' }));
    expect(byTestId('social.compose.media.0')?.textContent).toContain('PNG');
    expect(byTestId('social.compose.media.1')?.textContent).toContain('JPEG');
    expect(prepared).toEqual([{ path: 'card.png', project }, { path: 'photo.jpg', project }]);
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    expect(sent).toEqual([{ account: accountFor('x'), parts: [{ text: 'Lumen ships today.', media: [
      { path: 'card.png', artifactId: 'artifact-1', artifactRevision: { bodyVersion: 1, headerVersion: 1 },
        sha256: sha256(PNG), size: PNG.byteLength, mimeType: 'image/png' },
      { path: 'photo.jpg', artifactId: 'artifact-2', artifactRevision: { bodyVersion: 1, headerVersion: 1 },
        sha256: sha256(photo), size: photo.byteLength, mimeType: 'image/jpeg', altText: 'Release photo' },
    ] }] }]);
  });

  it('never asks for an Artifact ID: without a project it says when files can be attached', async () => {
    await liveComposer(['x'], () => ({ status: 'published' }), {}, { 'media/prepare': () => { throw new Error('unused'); } });
    expect(byTestId('social.compose.attach.noProject')?.textContent).toBe('Project files can be attached once a post is scheduled from a project.');
    expect(byTestId('social.compose.attach.value')).toBeNull();
    expect(byTestId('social.compose.addAttachment')).toBeNull();
  });

  it('attaches a project file through media/prepare and publishes its verified digest', async () => {
    const prepared: unknown[] = [];
    const sent: unknown[] = [];
    const digest = { sha256: 'b'.repeat(64), size: 2048, mimeType: 'image/png' };
    const page = await liveComposer(['x'], (_, input) => { sent.push(input); return { status: 'published' }; }, {}, {
      'scheduled-list': queuedFrom(lumenProject),
      'media/prepare': (input) => {
        prepared.push(input);
        const source = input as { path: string };
        if (source.path === 'missing.png') throw new PluginError({ code: 'media_invalid' });
        return { path: source.path, ...digest };
      },
    });
    await enterText('File path in the project', 'missing.png');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    expect(byTestId('social.compose.media.0')).toBeNull();
    await enterText('File path in the project', 'assets/launch-card.png');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    expect(prepared).toEqual([
      { path: 'missing.png', project: lumenProject }, { path: 'assets/launch-card.png', project: lumenProject },
    ]);
    expect(byTestId('social.compose.visuals')?.textContent).toContain('launch-card.png');
    await enterText('Alt text for launch-card.png', 'Launch card');
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    expect(sent).toEqual([{ account: accountFor('x'), parts: [{ text: 'Lumen ships today.', media: [
      { path: 'assets/launch-card.png', altText: 'Launch card', ...digest },
    ] }] }]);
  });

  it('lets Instagram publish an attached image once it has a public link', async () => {
    const sent: unknown[] = [];
    const page = await liveComposer(['instagram'], (_, input) => { sent.push(input); return { status: 'published' }; }, {}, {
      'scheduled-list': queuedFrom(lumenProject),
      'media/prepare': () => ({ path: 'launch-card.png', sha256: 'b'.repeat(64), size: 10, mimeType: 'image/png' }),
    });
    await enterText('File path in the project', 'launch-card.png');
    await page.press(await page.getByRole('button', { name: 'Attach' }));
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).toBe('true');
    await enterText('Public link for launch-card.png', 'https://cdn.lumen.dev/launch-card.png');
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    expect(sent).toEqual([{ account: accountFor('instagram'), parts: [{ text: 'Lumen ships today.', media: [
      { path: 'launch-card.png', sha256: 'b'.repeat(64), size: 10, mimeType: 'image/png', mediaDeliveryUrl: 'https://cdn.lumen.dev/launch-card.png' },
    ] }] }]);
  });

  it('sends each account its reviewed variant, including the DEV article title', async () => {
    const sent: unknown[] = [];
    const page = await liveComposer(['x', 'devto'], (_, input) => { sent.push(input); return { status: 'published' }; });
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).toBe('true');
    await enterText('Article title for DEV', 'What shipped in Lumen 1.43');
    await enterText('Text for X', 'Lumen 1.43 is out.');
    expect(byTestId('social.compose.preview')?.textContent).toContain('Lumen 1.43 is out.');
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    expect(sent).toEqual([
      { account: accountFor('x'), parts: [{ text: 'Lumen 1.43 is out.' }] },
      { account: accountFor('devto'), parts: [{ text: 'Lumen ships today.', article: { title: 'What shipped in Lumen 1.43' } }] },
    ]);
  });

  it('schedules both destinations as one occurrence from a project the queue already uses', async () => {
    const scheduled: unknown[] = [];
    let refuse = true;
    const project = { machineId: 'machine-1', directory: '/work/lumen', sessionPlacement: { kind: 'machineDefault' } };
    const page = await liveComposer(['x', 'bluesky'], () => ({ status: 'published' }), {}, {
      [SOCIAL_ACTIONS.scheduledList]: () => ({ items: [{ id: 'queued', account: accountFor('x'), scheduledAt: NOW + 86_400_000,
        parts: [{ text: 'Queued post' }], outcome: null, automation: { automationId: 'a-1', enabled: true, missedSchedules: [], project } }],
        nextCursor: null }),
      [SOCIAL_ACTIONS.schedule]: input => {
        scheduled.push(input);
        if (refuse) { refuse = false; throw new PluginError({ code: 'scheduled_project_mismatch' }); }
        return { targets: ['x', 'bluesky'].map(network => ({ account: accountFor(network),
          outcome: { status: 'scheduled', scheduledPostId: `new-post-${network}`, automationId: 'a-2' } })) };
      },
    });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    expect(byTestId('social.compose.project')?.textContent).toContain('/work/lumen');
    await page.press(await buttonNamed(page, 'Schedule 2 posts'));
    expect(byTestId('social.compose')).not.toBeNull();
    await page.press(await buttonNamed(page, 'Schedule 2 posts'));
    expect(scheduled).toEqual(Array.from({ length: 2 }, () => ({
      targets: [
        { account: accountFor('x'), parts: [{ text: 'Lumen ships today.' }] },
        { account: accountFor('bluesky'), parts: [{ text: 'Lumen ships today.' }] },
      ],
      project: { machineId: 'machine-1', directory: '/work/lumen' }, scheduledAt: expect.any(Number),
    })));
    expect(byTestId('social.compose')).toBeNull();
    expect(byTestId('social.posted')?.textContent).toContain('Scheduled 2 posts.');
    expect(byTestId('social.posted')?.textContent).not.toContain('Posted');
  });

  it('defaults scheduled publishing to the Machine when a Cloud site is available', async () => {
    const { page } = await postsPage({ compose: true, cloudSites: [{ id: 'site-1', displayName: 'Lumen' }] });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    expect(byTestId('social.compose.delivery')).not.toBeNull();
    expect(byTestId('social.compose.delivery')?.getAttribute('aria-label')).toBe('Scheduled delivery: From a Machine');
    expect(byTestId('social.compose.cloud')).toBeNull();
  });

  it('says that Home can read a post it publishes, and schedules it without a tick', async () => {
    const scheduled: unknown[] = [];
    const project = { machineId: 'machine-1', directory: '/work/lumen', sessionPlacement: { kind: 'machineDefault' } };
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      'action.spec.get': () => ({}),
      'sites/list': () => ({ items: [{ id: 'site-1', displayName: 'Lumen', baseUrl: 'https://lumen.dev', serverId: 'home' }], nextCursor: null }),
      'secrets.shared.hostedCredentials.list': () => ({ resources: [{ resourceId: 'social-secret', revision: 1, displayName: 'X key', source: 'standalone' }] }),
      [SOCIAL_ACTIONS.scheduledList]: () => ({ items: [{ id: 'queued', account: accountFor('x'), scheduledAt: NOW + 86_400_000,
        parts: [{ text: 'Queued post' }], outcome: null, automation: { automationId: 'a-1', enabled: true, missedSchedules: [], project } }],
        nextCursor: null }),
      [SOCIAL_ACTIONS.schedule]: input => { scheduled.push(input); return { targets: [{ account: accountFor('x'),
        outcome: { status: 'scheduled', scheduledPostId: 'new-post', automationId: 'a-2' } }] }; },
    }, { overlays: true });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await vi.waitFor(() => expect(byTestId('social.compose.delivery')).not.toBeNull());
    await page.press(await buttonNamed(page, 'Scheduled delivery'));
    await page.press(await page.findByRole('menuitemradio', { name: 'From Home (Cloud)' }));
    expect(byTestId('social.compose.cloud')?.textContent)
      .toContain('Your Home can read this post and its media, because it publishes them for you.');
    await vi.waitFor(async () => { await page.press(await buttonNamed(page, 'Home credential for')); });
    await page.press(await page.findByRole('menuitemradio', { name: 'X key · standalone Home credential' }));
    await page.press(await buttonNamed(page, 'Schedule 1 post'));
    expect(scheduled).toEqual([expect.objectContaining({ siteId: 'site-1',
      targets: [expect.objectContaining({ cloudCredential: { resourceId: 'social-secret', revision: 1 } })] })]);
  });

  it('checks the text against each network limit and will not send while one account is over', async () => {
    const { page, calls } = await postsPage({ compose: true, plugins: ALL_PLUGINS });
    expect(byTestId('social.compose')).not.toBeNull();
    // LinkedIn needs reconnecting, so it is not chosen; X (280) and Bluesky (300) are.
    await enterText('Post text', 'a'.repeat(290));
    expect(byTestId('social.compose.target.x-lumendev')?.textContent).toContain('290');
    expect(byTestId('social.compose.target.x-lumendev')?.textContent).toContain('280');
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).toBe('true');
    await expect(page.press(await buttonNamed(page, 'Post to 2 accounts'))).rejects.toThrow('no longer pressable');
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    const [, draft] = calls.find(([name]) => name === 'submit') ?? [];
    expect(draft).toMatchObject({ text: 'Lumen 1.43 ships today.', accounts: [{ accountId: 'x-lumendev' }, { accountId: 'bsky-lumen' }], scheduledAt: null });
    expect(byTestId('social.compose')).toBeNull();
  });

  it('offers Design visual only when Happier Design is installed, and says why in place otherwise', async () => {
    const present = await postsPage({ compose: true, plugins: ALL_PLUGINS });
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await present.page.press(await present.page.getByRole('button', { name: 'Design visual' }));
    expect(present.calls.find(([name]) => name === 'designVisual')).toBeDefined();
    await present.page.dispose();
    mounted.splice(mounted.indexOf(present.page), 1);

    const absent = await postsPage({ compose: true, plugins: NO_PLUGINS });
    expect(await absent.page.queryByRole('button', { name: 'Design visual' })).toBeUndefined();
    expect(byTestId('social.compose.designMissing')?.textContent).toContain('Happier Design isn\u2019t installed');
  });

  it('holds an attached Design image: edits its alt text, sends it with the draft, and removes it', async () => {
    const { page, calls } = await postsPage({ compose: true, plugins: ALL_PLUGINS, media: [LAUNCH_CARD] });
    const visuals = byTestId('social.compose.visuals')?.textContent ?? '';
    expect(visuals).toContain('launch-card.png');
    expect(visuals).toContain('PNG');
    await enterText('Alt text for launch-card.png', 'Four feature tiles for Lumen 1.43');
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    const [, draft] = calls.find(([name]) => name === 'submit') ?? [];
    expect((draft as SocialComposerDraft).media).toEqual([{ ...LAUNCH_CARD, altText: 'Four feature tiles for Lumen 1.43' }]);
    // The settled post closes the Composer and says what went out, with the way to the posts.
    expect(byTestId('social.compose')).toBeNull();
    expect(byTestId('social.posted')?.textContent).toContain('Posted to 2 accounts.');
    await page.press(await page.getByRole('button', { name: 'View posts' }));
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Published');
    expect(byTestId('social.posted')).toBeNull();
    await page.dispose();
    mounted.splice(mounted.indexOf(page), 1);

    const again = await postsPage({ compose: true, plugins: ALL_PLUGINS, media: [LAUNCH_CARD] });
    await enterText('Alt text for launch-card.png', 'Four feature tiles');
    await again.page.press(await again.page.getByRole('button', { name: 'Remove launch-card.png' }));
    expect(byTestId('social.compose.media.0')).toBeNull();
    // Undo puts the same image back where it was, its alt text included.
    expect(byTestId('social.compose.removed')?.textContent).toContain('Removed launch-card.png.');
    await again.page.press(await again.page.getByRole('button', { name: 'Undo' }));
    expect(byTestId('social.compose.removed')).toBeNull();
    expect(byTestId('social.compose.media.0')?.textContent).toContain('launch-card.png');
    expect(byTestId('social.compose.media.0.alt-described')).not.toBeNull();
    await again.page.press(await again.page.getByRole('button', { name: 'Remove launch-card.png' }));
    expect(byTestId('social.compose.media.0')).toBeNull();
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await again.page.press(await buttonNamed(again.page, 'Post to 2 accounts'));
    const [, sent] = again.calls.find(([name]) => name === 'submit') ?? [];
    expect((sent as SocialComposerDraft).media).toBeUndefined();
  });

  it('omits Add when no attachment source is available', async () => {
    const { page } = await postsPage({ compose: true, plugins: NO_PLUGINS });
    expect(await page.queryByRole('button', { name: 'Add attachment' })).toBeUndefined();
    expect(byTestId('social.compose.visuals')?.textContent).not.toContain('Attach an image');
  });

  it('lets an attached image clear Instagram\u2019s requirement but says Instagram needs a public link, while X stays publishable', async () => {
    const { page, calls } = await postsPage({
      compose: true, plugins: ALL_PLUGINS, accounts: [ACCOUNTS[0], INSTAGRAM_ACCOUNT], media: [LAUNCH_CARD],
    });
    await enterText('Post text', 'Lumen 1.43 ships today.');
    const instagram = byTestId('social.compose.target.ig-lumen')?.textContent ?? '';
    expect(instagram).not.toContain('requires an image or video');
    expect(instagram).toContain('needs a public image link');
    expect(byTestId('social.compose.target.x-lumendev')?.textContent).not.toContain('public image link');
    expect(byTestId('social.compose.hint')?.textContent).toContain('Instagram needs a public image link');
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).toBe('true');
    await page.press(await page.getByRole('switch', { name: 'Include @lumen.studio' }));
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    const [, draft] = calls.find(([name]) => name === 'submit') ?? [];
    expect(draft).toMatchObject({ accounts: [{ accountId: 'x-lumendev' }], media: [LAUNCH_CARD] });
  });

  it('says how many images each ready network gets, and names every image a public link is missing for', async () => {
    await postsPage({
      compose: true, plugins: ALL_PLUGINS, accounts: [ACCOUNTS[0], INSTAGRAM_ACCOUNT],
      media: [LAUNCH_CARD, { ...LAUNCH_CARD, artifactId: 'launch-card-2', path: 'launch-card-2.png' }],
    });
    await enterText('Post text', 'Lumen 1.43 ships today.');
    expect(byTestId('social.compose.target.x-lumendev')?.textContent).toContain('2 images');
    expect(byTestId('social.compose.target.ig-lumen')?.textContent).toContain('Instagram needs a public image link to publish these images.');
  });

  it('offers Home delivery for Instagram\u2019s images: a scheduled post from Home needs no public link, posting now still does', async () => {
    const { page } = await postsPage({
      compose: true, plugins: ALL_PLUGINS, accounts: [INSTAGRAM_ACCOUNT], media: [LAUNCH_CARD],
      cloudSites: [{ id: 'site-1', displayName: 'Lumen' }],
    });
    await enterText('Post text', 'Lumen 1.43 ships today.');
    expect(byTestId('social.compose.target.ig-lumen')?.textContent).toContain('needs a public image link');
    await page.press(await page.getByRole('button', { name: 'Schedule from Home' }));
    expect(byTestId('social.compose.delivery')?.getAttribute('aria-label')).toBe('Scheduled delivery: From Home (Cloud)');
    expect(byTestId('social.compose.target.ig-lumen')?.textContent).not.toContain('public image link');
    expect(byTestId('social.compose.homeDelivery')).toBeNull();
    await page.press(await page.getByRole('radio', { name: 'Post now' }));
    expect(byTestId('social.compose.target.ig-lumen')?.textContent).toContain('needs a public image link');

    const without = await postsPage({ compose: true, plugins: ALL_PLUGINS, accounts: [INSTAGRAM_ACCOUNT], media: [LAUNCH_CARD] });
    expect(await without.page.queryByRole('button', { name: 'Schedule from Home' })).toBeUndefined();
  });

  it('gives publish the attached media as the post\u2019s own part, and no media key without any', () => {
    const base = { text: 'Lumen 1.43 ships today.', accounts: [], scheduledAt: null } as const;
    expect(socialComposerParts({ ...base, media: [LAUNCH_CARD] })).toEqual([{ text: base.text, media: [LAUNCH_CARD] }]);
    expect(socialComposerParts({ ...base, media: [] })).toEqual([{ text: base.text }]);
    expect(socialComposerParts(base)).toEqual([{ text: base.text }]);
  });

  it('attaches an Account Keyword List to a new campaign and reopens it after an edit', async () => {
    const requesterAccount = { accountId: 'publisher' };
    const inScope = createInMemoryAccountCollection({ definition: keywordLists, pluginId: seo.PLUGIN_MANIFEST.id }).collection;
    const foreign = createInMemoryAccountCollection({ definition: keywordLists, pluginId: seo.PLUGIN_MANIFEST.id }).collection;
    const library = await createPluginTestkit({ manifest: seo.PLUGIN_MANIFEST, module: {
      ...seo.plugin,
      activateAccount(api, target) {
        const bing = bingAccount.declaration.authentication.account;
        if (target?.artifactId === bing.artifactId && target.exportName === bing.exportName) return activateBing(api);
        return activateSeoAccount(api, target);
      },
    } });
    mediaHosts.push(library);
    const seoOptions = { surface: 'ui' as const, requesterAccount, services: {
      storage: { account: { collection: () => inScope } as PluginAccountStorageScope },
    } };
    const foreignOptions = { ...seoOptions, requesterAccount: { accountId: 'other-publisher' }, services: {
      storage: { account: { collection: () => foreign } as PluginAccountStorageScope },
    } };
    const saved = await library.invokeAction(SEO_ACTION_IDS.keywordsSave, { name: 'Release phrasing', terms: [] }, seoOptions) as { list: { id: string } };
    await library.invokeAction(SEO_ACTION_IDS.keywordsSave, { name: 'Foreign phrasing', terms: [] }, foreignOptions);
    await expect(library.invokeAction(SEO_ACTION_IDS.keywordsSave, {
      listId: saved.list.id, name: 'Unauthorized edit', terms: [],
    }, foreignOptions)).rejects.toMatchObject({ code: 'seo_keyword_list_not_found' });

    const postRows = createInMemoryAccountCollection({ definition: scheduledPosts, pluginId: social.manifest.id }).collection;
    const automation = { automationId: 'campaign-run', revision: 1, enabled: true, missedSchedules: [], project: lumenProject };
    const queue = await createPluginTestkit({ manifest: social.manifest, module: social.plugin, services: {
      storage: { account: { collection: () => postRows } },
      actions: { async execute(id: string, _input: unknown, options?: ActionExecutionOptions) {
        if (id === 'workflow.trigger.add') return { set: automation };
        if (id === 'workflow.trigger.list') return { sets: [automation] };
        if (id === SOCIAL_SCHEDULED_POST_ACTION_V1.list) {
          options?.cloudSocialPost?.openedPage?.({ rows: [] });
          return { count: 0 };
        }
        throw new PluginError({ code: 'action_unavailable' });
      } },
      connectedAccounts: { async materialize() { return { kind: 'environment', env: { HAPPIER_SOCIAL_GRANT: JSON.stringify({
        token: 'test-token', scopes: [], identity: { id: 'alice', handle: 'alice', displayName: 'Alice', profileUrl: 'https://x.com/alice' },
      }) } }; } },
      http: { async request() { throw new Error('Scheduling must not contact the provider'); } },
    } as never });
    mediaHosts.push(queue);
    const scheduleOptions = { surface: 'ui' as const, requesterAccount,
      chosenMachine: { machineId: lumenProject.machineId, installationId: 'installation' } };
    const approvalInputs: JsonValue[] = [];
    const page = await liveComposer(['x'], () => { throw new Error('Bypassed scheduling'); }, {}, {
      'action.spec.get': () => ({}),
      [SEO_ACTION_IDS.keywordsList]: input => library.invokeAction(SEO_ACTION_IDS.keywordsList, (input ?? {}) as JsonValue, seoOptions),
      [SOCIAL_ACTIONS.scheduledList]: async () => {
        const history = await queue.invokeAction(SOCIAL_ACTIONS.scheduledList, {}, scheduleOptions) as { items: unknown[] };
        return { items: [...queuedFrom(lumenProject)().items, ...history.items], nextCursor: null };
      },
      [SOCIAL_ACTIONS.schedule]: input => {
        approvalInputs.push(input as JsonValue);
        return { kind: 'approval_request_created', artifactId: 'review', actionId: 'happier.social/actions/post-schedule' };
      },
    });
    await enterText('Campaign tag', 'new-campaign');
    await vi.waitFor(async () => expect(await page.queryByRole('checkbox', { name: 'Release phrasing' })).toBeDefined());
    await page.press(await page.getByRole('checkbox', { name: 'Release phrasing' }));
    expect(await page.queryByRole('checkbox', { name: 'Foreign phrasing' })).toBeUndefined();
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await page.press(await buttonNamed(page, 'Schedule 1 post'));
    expect(approvalInputs).toEqual([expect.objectContaining({ campaign: 'new-campaign', keywordListIds: [saved.list.id] })]);
    await expect(queue.invokeAction(SOCIAL_ACTIONS.scheduledList, { campaign: 'new-campaign' }, scheduleOptions))
      .resolves.toMatchObject({ items: [] });
    await queue.invokeAction(SOCIAL_ACTIONS.schedule, approvalInputs[0]!, scheduleOptions);
    await expect(queue.invokeAction(SOCIAL_ACTIONS.scheduledList, { campaign: 'new-campaign' }, scheduleOptions))
      .resolves.toMatchObject({ items: [{ campaign: 'new-campaign', keywordListIds: [saved.list.id] }] });
    await library.invokeAction(SEO_ACTION_IDS.keywordsSave, { listId: saved.list.id, name: 'Updated phrasing', terms: [] }, seoOptions);

    await page.dispose();
    mounted.splice(mounted.indexOf(page), 1);
    const { default: surface } = await import('./SocialPostsSurface.js');
    const reopened = await mountNative(surface, { executeAction: ({ action, input }) => {
      if (action === 'connectedServices.accounts.list') {
        return { accounts: [{ account: { ref: accountFor('x'), displayName: 'x', status: 'connected' } }] };
      }
      if (action === 'action.spec.get') return {};
      if (typeof action === 'object' && action.localId === SEO_ACTION_IDS.keywordsList) {
        return library.invokeAction(SEO_ACTION_IDS.keywordsList, (input ?? {}) as JsonValue, seoOptions);
      }
      if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
        return queue.invokeAction(SOCIAL_ACTIONS.scheduledList, (input ?? {}) as JsonValue, scheduleOptions);
      }
      return null;
    } });
    await reopened.press(await reopened.findByRole('button', { name: 'New post' }));
    await enterText('Campaign tag', 'new-campaign');
    await vi.waitFor(async () => expect(await reopened.queryByRole('checkbox', {
      name: 'Updated phrasing', state: { checked: true },
    })).toBeDefined());
  });

  it('keeps scheduled history linked to its own Automations across Machine and Cloud pages', async () => {
    const project = { machineId: 'schedule-machine', directory: '/work/release' };
    const unrelated = { automationId: 'unrelated-workflow', enabled: true, revision: 1,
      project: { machineId: 'unrelated-machine', directory: '/work/unrelated' }, triggers: [] };
    const automations = [unrelated];
    const addTrigger = getActionSpec('workflow.trigger.add').id;
    const listTriggers = getActionSpec('workflow.trigger.list').id;
    const { collection } = createInMemoryAccountCollection({ definition: scheduledPosts, pluginId: social.manifest.id });
    const query = vi.fn((request: Parameters<typeof collection.query>[0]) => collection.query({ ...request, limit: 1 }));
    const cloud = new Map<string, { value: JsonValue; revision: number }>();
    const execute = vi.fn(async (id: string, _input: unknown, options?: ActionExecutionOptions) => {
      switch (id) {
        case addTrigger: {
          const set = { automationId: `scheduled-${automations.length}`, enabled: true, revision: 1, project, triggers: [] };
          automations.push(set);
          return { set };
        }
        case listTriggers: return { sets: automations };
        case SOCIAL_SCHEDULED_POST_ACTION_V1.create:
        case SOCIAL_SCHEDULED_POST_ACTION_V1.put: {
          const value = scheduledPosts.schema.parse(options?.cloudSocialPost?.value);
          const revision = (cloud.get(value.id)?.revision ?? 0) + 1;
          cloud.set(value.id, { value, revision });
          return { scheduledPostId: value.id, revision };
        }
        case SOCIAL_SCHEDULED_POST_ACTION_V1.list:
          options?.cloudSocialPost?.openedPage?.({ rows: [...cloud.values()] });
          return { count: cloud.size };
        default: throw new PluginError({ code: 'action_unavailable' });
      }
    });
    const actionHost = await createPluginTestkit({ manifest: social.manifest, module: social.plugin, services: {
      storage: { account: { collection: () => ({ ...collection, query }) } },
      actions: { execute },
      connectedAccounts: {
        async getBinding() { return { account: nativeAccount, service: nativeAccount.service, purpose: 'social' }; },
        async materialize() { return { kind: 'environment', env: { HAPPIER_SOCIAL_GRANT: JSON.stringify({
        token: 'test-token', scopes: [], identity: { id: 'alice', handle: 'alice', displayName: 'Alice', profileUrl: 'https://x.com/alice' },
      }) } }; } },
    } as never });
    mediaHosts.push(actionHost);
    const invokeOptions = { surface: 'ui' as const, requesterAccount: { accountId: 'requester' },
      chosenMachine: { machineId: project.machineId, installationId: 'installation' } };
    const schedule = (text: string, campaign: string, onCloud = false) => actionHost.invokeAction(SOCIAL_ACTIONS.schedule, {
      account: nativeAccount, project, campaign, parts: [{ text }], scheduledAt: Date.now() + 86_400_000,
      ...(onCloud ? { siteId: 'site-1', cloudCredential: { resourceId: 'social-secret', revision: 1 } } : {}),
    }, invokeOptions) as Promise<{ scheduledPostId: string; automationId: string }>;
    const local = await schedule('Machine continuation copy', 'release');
    const filtered = await schedule('Different campaign copy', 'other');
    const hosted = await schedule('Cloud continuation copy', 'release', true);

    execute.mockClear();
    const first = await actionHost.invokeAction(SOCIAL_ACTIONS.scheduledList, { campaign: 'release' }, invokeOptions);
    expect(first).toEqual({ items: [], nextCursor: '1' });
    expect(execute).not.toHaveBeenCalled();

    const socialReads: { input: JsonValue; result: unknown }[] = [];
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, { executeAction: async ({ action, input }) => {
      if (action === 'connectedServices.accounts.list') return nativeAccounts;
      if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.scheduledList) {
        const args = (input ?? {}) as JsonValue;
        const result = await actionHost.invokeAction(SOCIAL_ACTIONS.scheduledList, args, invokeOptions);
        socialReads.push({ input: args, result });
        return result;
      }
      return null;
    } });
    for (const text of ['Different campaign copy', 'Machine continuation copy', 'Cloud continuation copy']) {
      await vi.waitFor(async () => {
        expect((await page.getAllByRole('button')).some(button => button.name?.includes(text))).toBe(true);
      });
    }

    expect(socialReads).toEqual([
      { input: {}, result: { items: [expect.objectContaining({ id: filtered.scheduledPostId,
        automation: expect.objectContaining({ automationId: filtered.automationId }) })], nextCursor: '1' } },
      { input: { cursor: '1' }, result: { items: [expect.objectContaining({ id: local.scheduledPostId,
        automation: expect.objectContaining({ automationId: local.automationId }) })], nextCursor: 'cloud:' } },
      { input: { cursor: 'cloud:' }, result: { items: [expect.objectContaining({ id: hosted.scheduledPostId,
        automation: expect.objectContaining({ automationId: hosted.automationId }) })], nextCursor: null } },
    ]);
  });

  it('reads and retries the Campaign Keyword Lists despite a discovery refusal', async () => {
    const sent: unknown[] = [];
    const readLists = vi.fn()
      .mockRejectedValueOnce(new PluginError({ code: 'unavailable', retryable: true }))
      .mockResolvedValue({ items: [{ id: 'release-list', name: 'Release notes' }, { id: 'copy-list', name: 'Canonical copy' }], nextCursor: null });
    const page = await liveComposer(['x'], (_, input) => {
      sent.push(input);
      return { status: 'published' };
    }, {}, {
      'action.spec.get': () => { throw new PluginError({ code: 'unavailable' }); },
      [SEO_ACTION_IDS.keywordsList]: readLists,
    });

    expect(readLists).not.toHaveBeenCalled();
    await enterText('Campaign tag', 'lumen');
    await page.press(await page.findByRole('button', { name: 'Retry loading Keyword Lists' }));
    await page.press(await page.findByRole('checkbox', { name: 'Canonical copy' }));
    expect(await page.queryByRole('checkbox', { name: 'Release notes' })).toBeDefined();
    expect(byTestId('social.compose.keywordsMissing')).toBeNull();
    await page.press(await buttonNamed(page, 'Post to 1 account'));
    expect(sent).toEqual([expect.objectContaining({ campaign: 'lumen', keywordListIds: ['copy-list'] })]);
  });

  it('offers every Site for link tracking, also those after the first page', async () => {
    const site = (id: string) => ({ id, displayName: `Site ${id}`, baseUrl: `https://${id}.example`, serverId: 'server-1',
      environmentId: 'marketing', conversionGoalEvent: 'signup' });
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      'action.spec.get': () => ({}),
      'sites/list': input => (input as { cursor?: string }).cursor === 'page-2'
        ? { items: [site('second')], nextCursor: null } : { items: [site('first')], nextCursor: 'page-2' },
    }, { overlays: true });
    await page.press(await page.findByRole('button', { name: 'Track links for a Site' }));
    await vi.waitFor(() => expect(byTestId('social.compose.trackLinks')).toBeNull());
    await page.press(await buttonNamed(page, 'Site'));
    expect(await page.findByRole('menuitemradio', { name: 'Site first' })).toBeDefined();
    expect(await page.findByRole('menuitemradio', { name: 'Site second' })).toBeDefined();
  });

  it('offers Design visual on a saved draft before any account is connected', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, { executeAction: ({ action }) => {
      const id = typeof action === 'string' ? action : action.localId;
      if (id === 'connectedServices.accounts.list') return { accounts: [] };
      if (id === 'scheduled-list') return { items: [], nextCursor: null };
      if (id === SOCIAL_ACTIONS.draftsList) return { items: [{ draft: { id: 'draft-1', text: 'Lumen 1.43 ships today.', accounts: [] }, revision: 1 }] };
      if (id === 'action.spec.get') return {};
      throw new Error(`unexpected ${id}`);
    } });
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('Lumen 1.43 ships today.'));
    await page.press(await buttonNamed(page, 'Lumen 1.43 ships today.'));
    await page.findByRole('button', { name: 'Design visual' });
    expect(byTestId('social.compose.designMissing')).toBeNull();
  });

  it('says that there is no Site to track links for and opens Growth to add one, keeping the post', async () => {
    const opened: unknown[] = [];
    const saved: unknown[] = [];
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {
      openSurface: ({ view, input }) => { opened.push([view, input]); },
    }, {
      'action.spec.get': () => ({}),
      'sites/list': () => ({ items: [], nextCursor: null }),
      [SOCIAL_ACTIONS.draftsList]: () => ({ items: [] }),
      [SOCIAL_ACTIONS.draftsSave]: input => { saved.push(input); return { id: 'draft-1', revision: 1 }; },
    });
    expect(byTestId('social.compose.noSite')).toBeNull();
    await page.press(await page.findByRole('button', { name: 'Track links for a Site' }));
    await vi.waitFor(() => expect(byTestId('social.compose.noSite')?.textContent).toContain('You have no Site yet'));
    await page.press(await page.findByRole('button', { name: 'Add a site' }));
    expect(opened).toEqual([[{ pluginId: 'happier.seo', localId: 'growth' }, { view: 'addSite' }]]);
    expect(saved).toHaveLength(1);
  });

  it('offers no retry while the published composer clears its saved draft', async () => {
    const deletion = Promise.withResolvers<{ id: string }>();
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      [SOCIAL_ACTIONS.draftsList]: () => ({ items: [] }),
      [SOCIAL_ACTIONS.draftsSave]: () => ({ id: 'draft-1', revision: 1 }),
      [SOCIAL_ACTIONS.draftsDelete]: () => deletion.promise,
    });
    try {
      await vi.waitFor(() => expect(byTestId('social.compose.draftState')?.textContent).toContain('Saved as a draft'), { timeout: 4_000 });
      await page.press(await buttonNamed(page, 'Post to 1 account'));
      await vi.waitFor(() => expect(byTestId('social.compose.networks')?.textContent).toContain('Published'));
      expect(byTestId('social.compose.submit')).toBeNull();
    } finally {
      deletion.resolve({ id: 'draft-1' });
    }
    await vi.waitFor(() => expect(document.body.textContent).toContain('Posted to 1 account'));
  });

  it('leaves no draft behind once a post is out, also when its draft could not be saved', async () => {
    const page = await liveComposer(['x', 'bluesky'], () => ({ status: 'published' }), {}, {
      [SOCIAL_ACTIONS.draftsList]: () => ({ items: [] }),
      [SOCIAL_ACTIONS.draftsSave]: () => { throw new PluginError({ code: 'social_storage_unavailable' }); },
      [SOCIAL_ACTIONS.draftsDelete]: input => ({ id: (input as { draftId: string }).draftId }),
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('This draft isn\u2019t saved'), { timeout: 4_000 });
    await page.press(await buttonNamed(page, 'Post to 2 accounts'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('Posted to 2 accounts'));
    await vi.waitFor(() => expect(byTestId('social.drafts')).toBeNull());
  });

  it('says when the Sites could not be read, and reads them again on Retry', async () => {
    let reads = 0;
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      'action.spec.get': () => ({}),
      [SOCIAL_ACTIONS.draftsList]: () => ({ items: [] }),
      'sites/list': () => {
        reads += 1;
        if (reads === 1) throw new PluginError({ code: 'provider_unavailable' });
        return { items: [{ id: 'site-1', displayName: 'Lumen', baseUrl: 'https://lumen.dev', serverId: 'home' }], nextCursor: null };
      },
    });
    await page.press(await page.findByRole('button', { name: 'Track links for a Site' }));
    await page.press(await page.findByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(byTestId('social.compose.trackLinks')).toBeNull());
    expect(await buttonNamed(page, 'Site')).toBeDefined();
  });

  it('says that Home delivery needs a plan with Cloud Social posts', async () => {
    const project = { machineId: 'machine-1', directory: '/work/lumen', sessionPlacement: { kind: 'machineDefault' } };
    const page = await liveComposer(['x', 'bluesky'], () => ({ status: 'published' }), {}, {
      [SOCIAL_ACTIONS.scheduledList]: () => ({ items: [{ id: 'queued', account: accountFor('x'), scheduledAt: NOW + 86_400_000,
        parts: [{ text: 'Queued post' }], outcome: null, automation: { automationId: 'a-1', enabled: true, missedSchedules: [], project } }],
        nextCursor: null }),
      [SOCIAL_ACTIONS.schedule]: () => { throw new PluginError({ code: 'growth_social_plan_required' }); },
    });
    await page.press(await page.getByRole('radio', { name: 'Schedule' }));
    await page.press(await buttonNamed(page, 'Schedule 2 posts'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('needs a plan that includes Cloud Social posts'));
    expect(byTestId('social.compose')).not.toBeNull();
  });

  it.each([
    ['disabled', 'denied', 'plugin_action_disabled'],
    ['not installed', 'unavailable', 'plugin_surface_action_projection_unavailable'],
  ] as const)('says a draft uses no Keyword Lists when Happier SEO is %s', async (_state, code, diagnostic) => {
    const page = await liveComposer(['x'], () => ({ status: 'published' }), {}, {
      'action.spec.get': () => ({}),
      [SEO_ACTION_IDS.keywordsList]: () => {
        throw new PluginError({ code, diagnostics: [{ code: diagnostic, severity: 'warning' }] });
      },
    });

    await enterText('Campaign tag', 'lumen');
    await vi.waitFor(() => expect(byTestId('social.compose.keywordsMissing')?.textContent).toContain('Happier SEO isn\u2019t installed'));
    expect(await page.queryByRole('button', { name: 'Retry loading Keyword Lists' })).toBeUndefined();
  });

  it('carries a known campaign tag with its Keyword Lists', async () => {
    await postsPage({ compose: true, plugins: ALL_PLUGINS });
    await enterText('Campaign tag', 'launch-1-43');
    expect(byTestId('social.compose.keywords')?.textContent).toMatch(/1 Keyword List(?!s)/);
  });
});

describe('Growth → Social → Published performance', () => {
  it('reads site numbers as not measured, never 0, and offers Analytics when it is missing', async () => {
    const { page, calls } = await postsPage({ tab: 'published', extraIntents: {
      addAnalytics: () => { calls.push(['addAnalytics']); },
    } });
    await page.press(await buttonNamed(page, 'Ada Lin'));
    const clicks = byTestId('social.metric.siteClicks');
    expect(clicks?.textContent).toContain('Not measured');
    expect(clicks?.textContent).toContain('Analytics not connected');
    expect(clicks?.textContent).not.toMatch(/\b0\b/);
    await page.press(await page.getByRole('button', { name: 'Add Analytics with agent' }));
    expect(calls).toContainEqual(['addAnalytics']);
  });

  it('schedules an Auto-plug follow-up and reposts an evergreen post from the published detail', async () => {
    const plugs: unknown[] = [];
    const reposts: string[] = [];
    const { page } = await postsPage({ tab: 'published', extraIntents: {
      scheduleAutoPlug: async (post, plug) => { plugs.push([post.recordId, plug]); return true; },
      repostEvergreen: (post) => { reposts.push(post.recordId); },
    } });
    await page.press(await page.findByRole('button', { name: publishedLabel() }));
    // The pricing thread went out weeks ago, so its follow-up time has passed and only Evergreen acts.
    expect(byTestId('social.autoPlug')?.textContent).toContain('The follow-up time for this post has passed.');
    expect(byTestId('social.autoPlug.schedule')).toBeNull();
    await page.press(await page.getByRole('button', { name: 'Repost' }));
    expect(reposts).toEqual(['pricing-out']);
    expect(plugs).toEqual([]);
  });

  it('offers the follow-up while it is still ahead, 30 minutes after the post by default', async () => {
    const plugs: unknown[] = [];
    const fresh = PUBLISHED.map((post, index) => index === 0 ? { ...post, publishedAt: NOW - 5 * 60_000 } : post);
    const { page } = await postsPage({ tab: 'published', published: fresh, extraIntents: {
      scheduleAutoPlug: async (post, plug) => { plugs.push([post.recordId, plug]); return true; },
    } });
    await page.press(await page.findByRole('button', { name: publishedLabel() }));
    await enterText('Follow-up reply', 'Try it: https://lumen.dev');
    await page.press(await page.getByRole('button', { name: 'Schedule follow-up' }));
    expect(plugs).toEqual([['pricing-out', { text: 'Try it: https://lumen.dev', delayMinutes: 30 }]]);
    expect(byTestId('social.autoPlug')?.textContent).toContain('Follow-up scheduled 30 min after it\u2019s posted.');
  });
});

describe('Growth: Social live published posts', () => {
  const sent = { id: 'sent', account: nativeAccount, scheduledAt: NOW - 600_000, parts: [{ text: 'Shipped release https://lumen.dev/changelog' }],
    // The surface reads the real clock, so the follow-up window is measured from now.
    outcome: { status: 'published', publishedAt: Date.now() - 5 * 60_000, posts: [{ id: 'tweet', url: 'https://x.com/alice/status/tweet' }] },
    automation: { automationId: 'a-1', enabled: false, missedSchedules: [], project: { machineId: 'machine-1', directory: '/work/lumen' } } };

  async function livePublished(actions: Readonly<Record<string, (input: unknown) => unknown>>, analytics = false, launchInput?: JsonValue,
    openSideChat?: PluginUiTestkitHostHandlers['openSideChat']) {
    const { default: surface } = await import('./SocialPostsSurface.js');
    return mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : `${action.pluginId}/${action.localId}`;
        if (id === 'action.spec.get') {
          const probe = (input as { id: string }).id;
          if (analytics && (probe.startsWith('happier.telemetry/') || probe.startsWith('happier.seo/'))) return {};
          throw new Error('unknown_action');
        }
        const local = typeof action === 'string' ? action : action.localId;
        if (actions[id]) return actions[id]!(input) as never;
        if (actions[local]) return actions[local]!(input) as never;
        if (local === 'connectedServices.accounts.list') return nativeAccounts;
        if (local === 'account-info/list') return null;
        if (local === 'scheduled-list') return { items: [sent], nextCursor: null };
        return null;
      },
      ...(openSideChat ? { openSideChat } : {}),
    }, launchInput, undefined, createSurfaceContextFixture({
      locale: 'en-US', platform: 'web', accountScope: { serverId: 'social-test-home', accountId: nativeAccount.accountId },
    }));
  }

  it('adds up the site visits of one campaign when it is opened, with one read for its posts', async () => {
    const post = (id: string) => ({ ...sent, id, campaign: 'spring', publicToken: `post.${id}`,
      outcome: { ...sent.outcome, posts: [{ id: `network-${id}`, url: `https://x.com/alice/status/${id}` }] } });
    const visits = vi.fn((_input: unknown) => ({ items: [
      { scheduledPostId: 'one', siteVisits: { status: 'available', count: 5, asOf: NOW, observedEntries: 40, goals: [{ event: 'signup', count: 2 }] } },
      { scheduledPostId: 'two', siteVisits: { status: 'available', count: 9, asOf: NOW, observedEntries: 40, goals: [{ event: 'signup', count: 1 }] } },
      { scheduledPostId: 'three', siteVisits: { status: 'unavailable' } },
    ] }));
    const page = await livePublished({
      [SOCIAL_ACTIONS.scheduledList]: () => ({ items: [post('one'), post('two'), post('three')], nextCursor: null }),
      [SOCIAL_ACTIONS.siteVisits]: visits,
    }, true, { view: 'campaigns' });
    await page.press(await vi.waitFor(() => buttonNamed(page, 'spring')));
    await vi.waitFor(() => expect(byTestId('social.campaign.siteClicks')?.textContent).toContain('14'));
    expect(byTestId('social.campaign.siteClicks')?.textContent).toContain('2 of 3 posts measured');
    expect(byTestId('social.campaign.conversions')?.textContent).toContain('3');
    expect(byTestId('social.campaign.published.two')?.textContent).toContain('9 site clicks');
    expect(byTestId('social.campaign.published.three')?.textContent).toContain('Not measured');
    expect(visits).toHaveBeenCalledOnce();
  });

  it('opens on the tab the Growth column names, and reads replies from an older runtime', async () => {
    const page = await livePublished({ 'replies/inbox': () => ({
      items: [{ scheduledPostId: 'sent', account: nativeAccount, postId: 'tweet', postUrl: 'https://x.com/alice/status/tweet',
        status: 'available', replies: [{ id: 'c1', author: 'Morgan', text: 'Congrats on the launch' }], nextCursor: null }],
      nextCursor: null,
    }) }, false, { view: 'replies' });
    await page.getByRole('tab', { name: 'Replies', state: { selected: true } });
    await vi.waitFor(() => expect(byTestId('social.replies')?.textContent).toContain('Congrats on the launch'));
  });

  it('opens and reopens the first Replies page independently of older scheduled history', async () => {
    const olderReceipt = { ...sent, id: 'outside-first-page', automationId: 'older-automation',
      parts: [{ text: 'Root of the thread' }, { text: 'Context from the exact older post' }],
      outcome: { ...sent.outcome, posts: [
        { id: 'older-thread-root', url: 'https://x.com/alice/status/older-thread-root' },
        { id: 'older-network-post', url: 'https://x.com/alice/status/older-network-post' },
      ] } };
    for (const deferOlderPage of [false, true]) {
      const older = Promise.withResolvers<{ items: typeof sent[]; nextCursor: null }>();
      if (!deferOlderPage) older.resolve({ items: [olderReceipt], nextCursor: null });
      const inboxRead = vi.fn(() => ({
        publications: [olderReceipt],
        items: [{ scheduledPostId: olderReceipt.id, account: nativeAccount, postId: 'older-network-post',
          postUrl: olderReceipt.outcome.posts[1]!.url, status: 'available',
          replies: [{ id: 'c1', author: 'Morgan', text: 'First visible reply' }], nextCursor: null }],
        nextCursor: null,
      }));
      const olderHistory = vi.fn(() => older.promise);
      const readProject = vi.fn(() => ({ sets: [{
        automationId: olderReceipt.automationId, project: { machineId: 'older-machine', directory: '/work/older' },
      }] }));
      const agent = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSideChat']>>();
      try {
        const page = await livePublished({
          [SOCIAL_ACTIONS.scheduledList]: input => (input as { cursor?: string }).cursor
            ? olderHistory()
            : { items: [sent], nextCursor: 'older-history' },
          [SOCIAL_ACTIONS.repliesInbox]: inboxRead,
          'workflow.trigger.list': readProject,
        }, false, { view: 'replies' }, agent);
        await page.getByRole('tab', { name: 'Replies', state: { selected: true } });
        await vi.waitFor(() => expect(byTestId('social.replies')?.textContent).toContain('First visible reply'));
        expect(inboxRead).toHaveBeenCalledTimes(1);
        expect(olderHistory).not.toHaveBeenCalled();
        expect(readProject).not.toHaveBeenCalled();
        expect(byTestId('social.reply.c1')?.textContent).toContain(olderReceipt.parts[1]!.text);
        await page.press(await page.getByRole('button', { name: 'Reply with agent' }));
        await vi.waitFor(() => expect(agent).toHaveBeenCalledOnce());
        expect(readProject).toHaveBeenCalledExactlyOnceWith({ automationId: 'older-automation' });
        expect(agent.mock.calls[0]?.[0].request).toMatchObject({ kind: 'seed', seed: {
          prompt: expect.stringMatching(/reply to c1 on post older-network-post .*Scheduled post ID: outside-first-page\./),
          placement: { kind: 'exactTarget', serverId: 'social-test-home', machineId: 'older-machine', directory: '/work/older' },
        } });
        await page.press(await page.getByRole('button', { name: 'New post' }));
        await vi.waitFor(() => expect(olderHistory).toHaveBeenCalledOnce());
      } finally {
        await act(async () => older.resolve({ items: [olderReceipt], nextCursor: null }));
        for (const fixture of mounted.splice(0)) await fixture.dispose();
      }
    }
  });

  it('fills the Replies tab lazily from the reply inbox, avoids fetching on Queue, and loads continuation pages on request', async () => {
    const reads: unknown[] = [];
    const page = await livePublished({ 'replies/inbox': (input) => {
      reads.push(input);
      const cursor = (input as { cursor?: string } | null)?.cursor;
      if (cursor === 'page-2') {
        return {
          items: [{ scheduledPostId: 'sent', account: nativeAccount, postId: 'tweet', postUrl: 'https://x.com/alice/status/tweet',
            status: 'available', replies: [{ id: 'c2', author: 'Riley', text: 'Second page reply' }], nextCursor: null }],
          nextCursor: null,
        };
      }
      return {
        items: [{ scheduledPostId: 'sent', account: nativeAccount, postId: 'tweet', postUrl: 'https://x.com/alice/status/tweet',
          status: 'available', replies: [{ id: 'c1', author: 'Morgan', text: 'Congrats on the launch' }], nextCursor: null }],
        nextCursor: 'page-2',
      };
    } });
    // Default Queue tab does not trigger an eager inbox fetch.
    expect(reads).toEqual([]);
    await page.press(await page.getByRole('tab', { name: 'Replies' }));
    expect(reads).toEqual([{}]);
    expect(byTestId('social.replies')?.textContent).toContain('Congrats on the launch');
    expect(byTestId('social.replies.loadMore')).toBeTruthy();

    await page.press(await page.getByRole('button', { name: 'Load more replies' }));
    expect(reads).toEqual([{}, { cursor: 'page-2' }]);
    expect(byTestId('social.replies')?.textContent).toContain('Congrats on the launch');
    expect(byTestId('social.replies')?.textContent).toContain('Second page reply');
    expect(byTestId('social.replies.loadMore')).toBeNull();
  });

  it('reads the selected reply’s publication metrics once without a Site lookup', async () => {
    const sites = vi.fn(() => ({ items: [], nextCursor: null }));
    const metrics = vi.fn((_input: unknown) => ({ status: 'unsupported', siteVisits: { status: 'available', count: 42 } }));
    const page = await livePublished({
      'happier.seo/sites/list': sites,
      'replies/inbox': () => ({
        items: [{ scheduledPostId: 'sent', account: nativeAccount, postId: 'tweet', postUrl: 'https://x.com/alice/status/tweet',
          status: 'available', replies: [{ id: 'c1', author: 'Morgan', text: 'Congrats on the launch' }], nextCursor: null }],
        nextCursor: null,
      }),
      'published-metrics': metrics,
    }, true);
    expect(sites).toHaveBeenCalledTimes(0);
    await page.press(await page.getByRole('tab', { name: 'Replies' }));
    await page.press(await vi.waitFor(() => buttonNamed(page, 'Morgan')));
    await vi.waitFor(() => expect(byTestId('social.metric.siteClicks')?.textContent).toContain('42'));
    expect(metrics).toHaveBeenCalledExactlyOnceWith({ account: nativeAccount, postId: 'tweet', scheduledPostId: 'sent' });
    expect(sites).toHaveBeenCalledTimes(0);
  });

  it('opens the exact attributed publication and reads its measured site visits once', async () => {
    const publicationKey = 'post.exact.from.preview';
    const metrics = vi.fn((_input: unknown) => ({ status: 'unsupported',
      siteVisits: { status: 'available', count: 42, asOf: NOW, observedEntries: 45,
        goals: [{ event: 'subscription', count: 0 }] } }));
    const history = vi.fn(() => ({ items: [
      { ...sent, id: 'other', publicToken: 'post.someone.else', outcome: { ...sent.outcome,
        posts: [{ id: 'another-tweet', url: 'https://x.com/alice/status/other' }] } },
      { ...sent, publicToken: publicationKey },
    ], nextCursor: null }));
    const page = await livePublished({
      'scheduled-list': history,
      'published-metrics': metrics,
    }, true, { publicationKey });
    await page.getByRole('tab', { name: 'Published', state: { selected: true } });
    await vi.waitFor(() => expect(byTestId('social.metric.siteClicks')?.textContent).toContain('42'));
    expect(history).toHaveBeenCalledOnce();
    expect(metrics).toHaveBeenCalledExactlyOnceWith({ account: nativeAccount, postId: 'tweet', scheduledPostId: 'sent' });
    expect(byTestId('social.performance')?.textContent).toMatch(/Conversions\s*0/i);
    expect(byTestId('social.performance')?.textContent).toContain('subscription');
    expect(byTestId('social.performance')?.textContent).toContain('45 site entries observed');
  });

  it('shows the site visits when the network\u2019s numbers could not be read, and reads them again on request', async () => {
    let failed = true;
    const siteVisits = { status: 'available', count: 42, asOf: NOW, observedEntries: 45, goals: [{ event: 'signup', count: 3 }] };
    const page = await livePublished({
      'published-metrics': () => failed ? { status: 'failed', code: 'reconnect_required', siteVisits }
        : { status: 'available', asOf: NOW, counts: { likes: 7 }, siteVisits },
    }, true);
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    await page.press(await buttonNamed(page, 'Shipped release'));
    await vi.waitFor(() => expect(byTestId('social.metric.siteClicks')?.textContent).toContain('42'));
    expect(document.body.textContent).toContain('Could not read the network\u2019s numbers');
    expect(byTestId('social.performance')?.textContent).not.toContain('shares no numbers');
    failed = false;
    // The page's own failed fixture reads offer Retry above; the post's is the last one.
    await page.press((await page.getAllByRole('button', { name: 'Retry' })).at(-1)!);
    await vi.waitFor(() => expect(byTestId('social.performance')?.textContent).toMatch(/Likes\s*7/));
    expect(byTestId('social.metric.siteClicks')?.textContent).toContain('42');
  });

  it('keeps network metrics available when a publication still needs a conversion goal', async () => {
    const sites = vi.fn(() => ({ items: [], nextCursor: null }));
    const reads: unknown[] = [];
    const page = await livePublished({
      'happier.seo/sites/list': sites,
      'published-metrics': (input) => {
        reads.push(input);
        return { status: 'available', asOf: NOW, counts: { likes: 7 }, siteVisits: { status: 'goal_required' } };
      },
    }, true);
    expect(sites).toHaveBeenCalledTimes(0);
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    await page.press(await buttonNamed(page, 'Shipped release'));
    expect(reads).toEqual([{ account: nativeAccount, postId: 'tweet', scheduledPostId: 'sent' }]);
    const performance = byTestId('social.performance')?.textContent;
    expect(performance).toContain('Choose a goal');
    expect(byTestId('social.metric.siteClicks')?.textContent ?? '').not.toMatch(/\b0\b/);
    expect(performance).toMatch(/Likes\s*7/);
    expect(sites).toHaveBeenCalledTimes(0);
  });

  it('schedules the follow-up with social-auto-plug-schedule from the post\u2019s own project', async () => {
    const plugs: unknown[] = [];
    const page = await livePublished({ 'social-auto-plug-schedule': (input) => { plugs.push(input); return { automationId: 'plug', scheduledAt: NOW }; } });
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    await page.press(await buttonNamed(page, 'Shipped release'));
    await enterText('Follow-up reply', 'Try it: https://lumen.dev');
    await page.press(await page.getByRole('button', { name: 'Schedule follow-up' }));
    expect(plugs).toEqual([{ scheduledPostId: 'sent', part: { text: 'Try it: https://lumen.dev' }, delayMinutes: 30,
      project: { machineId: 'machine-1', directory: '/work/lumen' } }]);
    expect(byTestId('social.autoPlug')?.textContent).toContain('Follow-up scheduled');
  });
});

describe('Social surface: Send to Social', () => {
  const capture = { artifactId: 'launch-card', artifactRevision: { bodyVersion: 4, headerVersion: 1 }, sha256: 'b'.repeat(64),
    mimeType: 'image/png', size: 48_213, altText: 'Lumen 1.43 launch card' } as const;

  it('waits for retained Posts to be presented before preparing the handoff', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const prepare = vi.fn(() => ({ path: 'attachment.png', ...capture }));
    let setPresented: ((active: boolean) => void) | undefined;
    const retained = defineUiSurface(context => {
      const [active, setActive] = useState(false);
      setPresented = setActive;
      return surface({ ...context, activity: { active } });
    });
    await mountNative(retained, {
      executeAction: ({ action }) => {
        if (action === 'connectedServices.accounts.list') return nativeAccounts;
        if (typeof action === 'object' && action.localId === SOCIAL_ACTIONS.mediaPrepare) return prepare();
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [capture] } });
    expect(prepare).not.toHaveBeenCalled();
    await act(async () => { setPresented?.(true); });
    await vi.waitFor(() => {
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(byTestId('social.compose.visuals')?.textContent).toContain('Image 1');
    });
  });

  it('opens the Composer with the handed-over images, attached from their capture digest with no Artifact read', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const calls: Called = [];
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'action.spec.get') throw new Error('unknown_action');
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === 'media/prepare' || id === 'artifact.get') {
          calls.push([id, input]);
          return { path: 'attachment.png', ...(input as object) } as never;
        }
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [capture] } });
    expect(byTestId('social.compose')).not.toBeNull();
    expect(calls).toEqual([['media/prepare', capture]]);
    expect(byTestId('social.compose.visuals')?.textContent).toContain('Image 1');
    const alt = [...document.querySelectorAll('input')].find(field => field.getAttribute('aria-label') === 'Alt text for Image 1');
    expect(alt?.value).toBe('Lumen 1.43 launch card');
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    expect(byTestId('social.compose')).toBeNull();
  });

  it('lists every Design warning under its image and names each refused image with the owner’s reason', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const check = (code: string, message: string) => ({ code, severity: 'warning', frameId: 'f1', nodeId: 'n1', message });
    const warned = { ...capture, designReport: {
      issues: [check('contrast_not_checked', 'Headline backdrop could not be measured.'), check('safe_zone_overflow', 'Logo sits in the Story chrome.')],
      summary: { errors: 0, warnings: 2 },
    } };
    await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'media/prepare') {
          const artifactId = (input as { artifactId: string }).artifactId;
          if (artifactId === 'denied-card') throw new PluginError({ code: 'denied' });
          if (artifactId === 'gone-card') throw new PluginError({ code: 'media_file_missing', message: 'The saved image is gone.' });
          return { path: 'attachment.png', ...(input as object) } as never;
        }
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [warned, { ...capture, artifactId: 'denied-card' }, { ...capture, artifactId: 'gone-card' }] } });
    const checks = byTestId('social.compose.media.0.checks')?.textContent;
    expect(checks).toContain('Headline backdrop could not be measured.');
    expect(checks).toContain('Logo sits in the Story chrome.');
    expect(byTestId('social.compose.media.1')).toBeNull();
    expect(byTestId('social.compose.handoffRefused.1')?.textContent).toContain('This isn’t allowed here.');
    expect(byTestId('social.compose.handoffRefused.2')?.textContent).toContain('The saved image is gone.');
    expect(byTestId('social.compose.handoffRefused.0')).toBeNull();
  });

  it('names a Design image without alt text and still lets the person post it', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const { altText: _altText, ...undescribed } = capture;
    await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'media/prepare') return { path: 'attachment.png', ...(input as object) } as never;
        return { items: [], nextCursor: null };
      },
    }, { compose: { text: 'Lumen 1.43 is out.', media: [{ ...undescribed, designReport: { issues: [], summary: { errors: 0, warnings: 0 } } }] } });
    expect(byTestId('social.compose.media.0.alt-missing')).not.toBeNull();
    expect(byTestId('social.compose.designPreflight')?.textContent).toContain('Missing alt text');
    expect(byTestId('social.compose.submit')?.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('previews the same three attachments as an X grid, LinkedIn carousel and Instagram pages', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const altTexts = ['First slide', 'Second slide', 'Third slide'];
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return { accounts: ['x', 'linkedin', 'instagram'].map(network => ({
          account: { ref: { accountId: network, service: { pluginId: 'happier.social', localId: network } },
            displayName: network, status: 'connected' },
        })) };
        if (id === 'media/prepare') return { path: 'attachment.png', ...(input as object) } as never;
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: altTexts.map((altText, index) => ({ ...capture, artifactId: 'slide-' + index, altText })) } });
    const shown = () => byTestId('social.thread-part-0-attachments');
    expect(shown()?.getAttribute('data-layout')).toBe('grid');
    expect(shown()?.textContent).toContain('Third slide');
    const field = byTestId('social.compose.media.0.altText') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(byTestId('social.compose.media.0.alt-missing')).not.toBeNull();
    async function showNetwork(network: string) {
      const row = byTestId(`social.compose.target.${network}`);
      const button = row?.matches('button,[role="button"]') ? row : row?.querySelector<HTMLElement>('button,[role="button"]');
      expect(button).toBeTruthy();
      await act(async () => { button!.click(); });
    }
    await showNetwork('linkedin');
    expect(shown()?.getAttribute('data-layout')).toBe('carousel');
    await showNetwork('instagram');
    expect(shown()?.getAttribute('data-layout')).toBe('paged');
    expect(shown()?.textContent).toContain('1 / 3');
    expect(shown()?.textContent).not.toContain('Second slide');
    await page.press(await page.getByRole('button', { name: 'Next image' }));
    expect(shown()?.textContent).toContain('Second slide');
    expect(shown()?.textContent).toContain('2 / 3');
  });

  it('shows the exact captured pixels without a press; admission reads the recorded body, not the bytes', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2QAAAAASUVORK5CYII=';
    const bytes = Buffer.from(base64, 'base64');
    const exact = { ...capture, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') };
    const reads: unknown[] = [];
    const binaryReads: unknown[] = [];
    const host = await createPluginTestkit({ manifest: social.manifest, module: social.plugin, services: {
      actions: { execute: async (id: string, input: unknown, options?: ActionExecutionOptions) => {
        expect(id).toBe('artifact.get');
        reads.push(input);
        if (options?.artifactBinaryTransfer?.opened) {
          binaryReads.push(input);
          options.artifactBinaryTransfer.opened(capture.artifactId, bytes);
        }
        return { artifact: { artifactId: capture.artifactId, revision: capture.artifactRevision,
          body: { blobId: '00000000-0000-4000-8000-000000000001', mime: exact.mimeType, sizeBytes: exact.size, sha256: exact.sha256 } } };
      } },
    } as never });
    onTestFinished(() => host.dispose());
    const page = await mountNative(surface, {
      executeAction: async ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'media/prepare' || id === 'media/preview') return host.invokeAction(id, input as JsonValue, { surface: 'ui' });
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [exact] } });
    const exactRead = { artifactId: capture.artifactId, revision: capture.artifactRevision };
    await vi.waitFor(() => {
      const image = byTestId('social.thread-part-0-media-0')?.querySelector('img');
      expect(image?.getAttribute('alt')).toBe(exact.altText);
      expect(image?.getAttribute('src')).toBe('data:image/png;base64,' + base64);
    });
    expect(binaryReads).toEqual([exactRead]);
    expect(reads).toEqual([exactRead, exactRead]);
  });

  it('reviews a captured image before a publishing account has been connected', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'connectedServices.accounts.list') return { accounts: [] };
        if (id === 'media/prepare') return { path: 'attachment.png', ...(input as object) } as never;
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [capture] } });
    expect(byTestId('social.compose.visuals')?.textContent).toContain('Image 1');
    expect(byTestId('social.noAccount')).not.toBeNull();
    const submit = byTestId('social.compose.submit');
    expect(submit).not.toBeNull();
    expect(submit?.getAttribute('aria-disabled') === 'true' || submit?.hasAttribute('disabled')).toBe(true);
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    expect(byTestId('social.noAccount')).not.toBeNull();
  });

  it('keeps the typed post text across Design visual: it goes to Design and comes back with the images', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const opened: unknown[] = [];
    const handlers: PluginUiTestkitHostHandlers = {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'action.spec.get') {
          if (String((input as { id?: unknown }).id).startsWith('happier.design/')) return {} as never;
          throw new Error('unknown_action');
        }
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === 'media/prepare') return { path: 'attachment.png', ...(input as object) } as never;
        return { items: [], nextCursor: null };
      },
      openSurface: ({ view, input }) => { opened.push([view, input]); },
    };
    const first = await mountNative(surface, handlers, { compose: { media: [capture] } });
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await first.press(await first.getByRole('button', { name: 'Design visual' }));
    expect(opened).toEqual([[{ pluginId: 'happier.design', localId: 'design-home' }, { socialDraft: {
      text: 'Lumen 1.43 ships today.', draftId: expect.any(String) } }]]);
    await first.dispose();
    mounted.splice(mounted.indexOf(first), 1);

    const empty = await mountNative(surface, handlers);
    await empty.press(await empty.findByRole('button', { name: 'New post' }));
    await empty.press(await empty.getByRole('button', { name: 'Design visual' }));
    // Design still learns that a post asked for the picture.
    expect(opened.at(-1)).toEqual([{ pluginId: 'happier.design', localId: 'design-home' }, { socialDraft: {} }]);
    await empty.dispose();
    mounted.splice(mounted.indexOf(empty), 1);

    await mountNative(surface, handlers, { compose: { text: 'Lumen 1.43 ships today.', media: [capture] } });
    const field = [...document.querySelectorAll('textarea')].find(item => item.getAttribute('aria-label') === 'Post text');
    expect(field?.value).toBe('Lumen 1.43 ships today.');
    expect(byTestId('social.compose.visuals')?.textContent).toContain('Image 1');
  });

  it('opens the Posts page as usual when the hand-over is not an exact capture', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const calls: Called = [];
    await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'media/prepare') calls.push([id, input]);
        if (id === 'action.spec.get') throw new Error('unknown_action');
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        return { items: [], nextCursor: null };
      },
    }, { compose: { media: [{ artifactId: 'launch-card' }] } });
    expect(byTestId('social.compose')).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('Social surface: drafts', () => {
  const capture = { artifactId: 'launch-card', artifactRevision: { bodyVersion: 4, headerVersion: 1 }, sha256: 'b'.repeat(64),
    mimeType: 'image/png', size: 48_213, altText: 'Lumen 1.43 launch card' } as const;
  const accountOf = (accountId: string, localId: string) => ({ accountId, service: { pluginId: 'happier.social', localId } });
  const [alice, bob] = [accountOf('alice', 'x'), accountOf('bob', 'linkedin')];

  /** One Account's saved drafts, opened by any number of pages through the plugin's own Actions. */
  async function draftAccount(actions: Readonly<Record<string, (input: unknown) => unknown>> = {}) {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const { collection } = createInMemoryAccountCollection({ definition: socialDrafts, pluginId: social.manifest.id });
    const put = vi.fn(collection.put);
    const host = await createPluginTestkit({ manifest: social.manifest, module: social.plugin,
      services: { storage: { account: { collection: () => ({ ...collection, put }) } } } as never });
    onTestFinished(() => host.dispose());
    const opened: unknown[][] = [];
    /** What the App would ask about if the page were left now. */
    const guard = { unsaved: false };
    let setPresented!: (active: boolean) => void;
    const retained = defineUiSurface(context => {
      const [active, setActive] = useState(true);
      setPresented = setActive;
      return surface({ ...context, activity: { active } });
    });
    const present = (active: boolean) => act(async () => { setPresented(active); });
    const open = (launchInput?: JsonValue) => mountNative(retained, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (actions[id]) return actions[id]!(input) as never;
        if (id.startsWith('drafts/')) return host.invokeAction(id, (input ?? {}) as JsonValue, { surface: 'ui' });
        if (id === 'action.spec.get') return {};
        if (id === 'connectedServices.accounts.list') return { accounts: [alice, bob].map(ref => ({
          account: { ref, displayName: ref.accountId, status: 'connected' } })) };
        if (id === SOCIAL_ACTIONS.mediaPrepare) return { path: 'attachment.png', ...(input as object) } as never;
        if (id === SOCIAL_ACTIONS.scheduledList) return { items: [], nextCursor: null };
        return null;
      },
      openSurface: ({ view, input }) => { expect(guard.unsaved).toBe(false); opened.push([view, input]); },
      setUnsavedChanges: ({ isDirty }) => { guard.unsaved = isDirty; },
    }, launchInput);
    const leave = async (page: PluginUiTestkit) => {
      await page.dispose();
      mounted.splice(mounted.indexOf(page), 1);
    };
    const saved = async () => (await collection.query({ index: PLUGIN_COLLECTION_ROW_RECENCY_INDEX_V1, order: 'desc' })).rows.map(row => row.value);
    return { put, open, present, opened, leave, saved, guard, host, store: collection };
  }
  const fieldValue = (label: string) => [...document.querySelectorAll<HTMLInputElement>('textarea,input')]
    .find(field => field.getAttribute('aria-label') === label)?.value;

  it('marks a proposed draft until the person changes it', async () => {
    const account = await draftAccount();
    await account.store.put({ id: 'proposal', text: 'Next week’s tip', proposed: true, accounts: [alice] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await buttonNamed(page, 'Next week’s tip'));
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('Proposed'));
    expect(account.put).not.toHaveBeenCalled();
    await page.press(await buttonNamed(page, 'Next week’s tip'));
    await enterText('Post text', 'My tip');
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('My tip'));
    expect(byTestId('social.drafts')?.textContent).not.toContain('Proposed');
    expect(await account.saved()).toEqual([{ id: 'proposal', text: 'My tip', accounts: [alice] }]);
  });

  it('has the unfinished post waiting after leaving, and opens it with its accounts, campaign and own network copy', async () => {
    const account = await draftAccount();
    const first = await account.open();
    await first.press(await first.findByRole('button', { name: 'New post' }));
    await enterText('Post text', 'Lumen ships today.');
    await enterText('Campaign tag', 'lumen');
    await enterText('Text for LinkedIn', 'Longer for LinkedIn');
    await first.press(await first.getByRole('switch', { name: 'Include alice' }));
    await first.press(await first.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('Lumen ships today.'));
    const remove = await first.getByRole('button', { name: 'Delete draft: Lumen ships today.' });
    expect(remove).toBeDefined();
    expect(byTestId('social.drafts')?.querySelector(':is(button, [role="button"]) :is(button, [role="button"])')).toBeNull();
    expect(await account.saved()).toEqual([expect.objectContaining({ text: 'Lumen ships today.', accounts: [bob], campaign: 'lumen',
      overridesByNetwork: { linkedin: [{ text: 'Longer for LinkedIn' }] } })]);
    await account.leave(first);

    const second = await account.open();
    await second.press(await buttonNamed(second, 'Lumen ships today.'));
    expect(fieldValue('Post text')).toBe('Lumen ships today.');
    expect(fieldValue('Campaign tag')).toBe('lumen');
    expect(fieldValue('Text for LinkedIn')).toBe('Longer for LinkedIn');
    expect(await second.getByRole('button', { name: 'Post to 1 account' })).toBeDefined();
    const writes = account.put.mock.calls.length;
    await second.press(await second.getByRole('button', { name: 'Back to posts' }));
    expect(account.put).toHaveBeenCalledTimes(writes);
  });

  it('writes once per pause in typing, and nothing for a post that was only opened', async () => {
    const account = await draftAccount();
    const page = await account.open();
    await page.press(await page.findByRole('button', { name: 'New post' }));
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    expect(account.put).not.toHaveBeenCalled();
    await page.press(await page.getByRole('button', { name: 'New post' }));
    for (const text of ['L', 'Lu', 'Lum']) await enterText('Post text', text);
    expect(account.put).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(byTestId('social.compose.draftState')?.textContent).toBe('Saved as a draft'), 5_000);
    expect(account.put).toHaveBeenCalledTimes(1);
  });

  it('deletes a draft from the list and brings it back with Undo', async () => {
    const account = await draftAccount();
    await account.put({ id: 'd1', text: 'Unfinished', accounts: [alice] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await page.findByRole('button', { name: 'Delete draft: Unfinished' }));
    expect(await account.saved()).toEqual([]);
    await page.press(await page.getByRole('button', { name: 'Undo' }));
    expect(await account.saved()).toEqual([{ id: 'd1', text: 'Unfinished', accounts: [alice] }]);
    expect(byTestId('social.drafts')?.textContent).toContain('Unfinished');
  });

  it('drops the draft once the post went out, and keeps it for the account that failed', async () => {
    let failing = true;
    const account = await draftAccount({
      [SOCIAL_ACTIONS.publish]: input => ({ targets: (input as { targets: { account: typeof alice }[] }).targets.map(({ account: ref }) => ({
        account: ref, outcome: failing && ref.accountId === 'bob' ? { status: 'failed', cause: { code: 'rate_limited' } }
          : { status: 'published', posts: [{ id: '1', url: 'https://x.com/1' }] } })) }),
    });
    await account.put({ id: 'd1', text: 'Going out', accounts: [alice, bob] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await buttonNamed(page, 'Going out'));
    await page.press(await page.getByRole('button', { name: 'Post to 2 accounts' }));
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(async () => expect(await account.saved()).toEqual([{ id: 'd1', text: 'Going out', accounts: [bob] }]));
    failing = false;
    await page.press(await buttonNamed(page, 'Going out'));
    await page.press(await page.getByRole('button', { name: 'Post to 1 account' }));
    await vi.waitFor(() => expect(byTestId('social.posted')).not.toBeNull());
    expect(await account.saved()).toEqual([]);
    expect(byTestId('social.drafts')).toBeNull();
  });

  it.each(['approvalRequested', 'unconfirmed', 'failed'] as const)('keeps the text while the post is %s, addressed only to an account that surely has not got it', async outcome => {
    const account = await draftAccount({ [SOCIAL_ACTIONS.publish]: input => outcome === 'approvalRequested'
      ? { kind: 'approval_request_created', artifactId: 'approval', actionId: 'happier.social/actions/post-publish' }
      : { targets: (input as { targets: { account: typeof alice }[] }).targets.map(({ account: ref }) => ({ account: ref,
          outcome: ref.accountId === 'bob' ? outcome === 'failed' ? { status: 'failed', cause: { code: 'rate_limited' } }
              : { status: 'outcome_unknown', profileUrl: 'https://x.com/bob' }
            : { status: 'published', posts: [{ id: '1', url: 'https://x.com/1' }] } })) } });
    await account.put({ id: 'd1', text: 'Going out', accounts: [alice, bob] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await buttonNamed(page, 'Going out'));
    await page.press(await page.getByRole('button', { name: 'Post to 2 accounts' }));
    await account.leave(page);
    await vi.waitFor(async () => expect(await account.saved()).toEqual([
      { id: 'd1', text: 'Going out', accounts: outcome === 'failed' ? [bob] : [] }]));
  });

  it('does not bring a sent post back for an account that is no longer connected', async () => {
    const account = await draftAccount({ [SOCIAL_ACTIONS.publish]: input => ({
      targets: (input as { targets: { account: typeof alice }[] }).targets.map(({ account: ref }) => ({
        account: ref, outcome: { status: 'published', posts: [{ id: '1', url: 'https://x.com/1' }] } })) }) });
    await account.put({ id: 'd1', text: 'Going out', accounts: [alice, accountOf('gone', 'x')] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await buttonNamed(page, 'Going out'));
    await page.press(await page.getByRole('button', { name: 'Post to 1 account' }));
    await vi.waitFor(() => expect(byTestId('social.posted')).not.toBeNull());
    await account.leave(page);
    expect(await account.saved()).toEqual([]);
  });

  it('has the App ask before unsaved text is left, and no longer once it is saved', async () => {
    const account = await draftAccount();
    const page = await account.open();
    await page.press(await page.findByRole('button', { name: 'New post' }));
    expect(account.guard.unsaved).toBe(false);
    await enterText('Post text', 'Not saved yet');
    expect(account.guard.unsaved).toBe(true);
    await vi.waitFor(() => expect(account.guard.unsaved).toBe(false), 5_000);
    expect(await account.saved()).toEqual([expect.objectContaining({ text: 'Not saved yet' })]);
  });

  it('has nothing left to ask about once a new post goes out before its first save', async () => {
    const account = await draftAccount({ [SOCIAL_ACTIONS.publish]: input => ({
      targets: (input as { targets: { account: typeof alice }[] }).targets.map(({ account: ref }) => ({
        account: ref, outcome: { status: 'published', posts: [{ id: '1', url: 'https://x.com/1' }] } })) }) });
    const page = await account.open();
    await page.press(await page.findByRole('button', { name: 'New post' }));
    await enterText('Post text', 'Sent at once');
    expect(account.guard.unsaved).toBe(true);
    await page.press(await page.getByRole('button', { name: 'Post to 2 accounts' }));
    await vi.waitFor(() => expect(byTestId('social.posted')).not.toBeNull());
    expect(account.put).not.toHaveBeenCalled();
    expect(account.guard.unsaved).toBe(false);
  });

  it('saves nothing after Discard while the page stays mounted out of sight', async () => {
    const account = await draftAccount();
    const page = await account.open();
    await page.press(await page.findByRole('button', { name: 'New post' }));
    await enterText('Post text', 'Not wanted');
    account.guard.unsaved = false;
    await account.present(false);
    await new Promise(resolve => setTimeout(resolve, 1_300));
    await account.leave(page);
    expect(account.put).not.toHaveBeenCalled();
    expect(account.guard.unsaved).toBe(false);
  });

  it('shows the latest text in the list at once, and Retry when it could not be saved', async () => {
    let failing = true;
    const account = await draftAccount();
    const page = await account.open();
    account.put.mockImplementation(async (...args) => {
      if (failing) throw new PluginError({ code: 'plugin_collection_unavailable' });
      return account.store.put(...args);
    });
    await page.press(await page.findByRole('button', { name: 'New post' }));
    await enterText('Post text', 'Typed on a train');
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    expect(byTestId('social.drafts')?.textContent).toContain('Typed on a train');
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('Not saved'));
    expect(account.guard.unsaved).toBe(true);
    await page.press(await buttonNamed(page, 'Typed on a train'));
    expect(fieldValue('Post text')).toBe('Typed on a train');
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    failing = false;
    await page.press(await page.findByRole('button', { name: 'Retry' }));
    await vi.waitFor(async () => expect(await account.saved()).toEqual([expect.objectContaining({ text: 'Typed on a train' })]));
    expect(byTestId('social.drafts')?.textContent).not.toContain('Not saved');
    expect(account.guard.unsaved).toBe(false);
  });

  it('keeps the newer text of another device beside this one', async () => {
    const account = await draftAccount();
    await account.put({ id: 'd1', text: 'Start', accounts: [alice] }, { expectedRevision: 'absent' });
    const page = await account.open();
    await page.press(await buttonNamed(page, 'Start'));
    const stored = await account.store.get('d1');
    await account.store.put({ id: 'd1', text: 'From the phone', accounts: [alice] }, { expectedRevision: stored!.revision });
    await enterText('Post text', 'From the desktop');
    await vi.waitFor(async () => expect(await account.saved()).toHaveLength(2), 5_000);
    await enterText('Post text', 'More from the desktop');
    await page.press(await page.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(async () => expect((await account.saved()).map(draft => draft.text)).toEqual(['More from the desktop', 'From the phone']));
    await vi.waitFor(() => expect(byTestId('social.drafts')?.textContent).toContain('From the phone'));
    expect(byTestId('social.drafts')?.textContent).toContain('More from the desktop');
  });

  it('does not open a new post over the draft it could not read on the way back from Design', async () => {
    const account = await draftAccount();
    await account.put({ id: 'd1', text: 'The real text', accounts: [alice] }, { expectedRevision: 'absent' });
    const read = vi.spyOn(account.store, 'get').mockRejectedValueOnce(new PluginError({ code: 'plugin_collection_unavailable' }));
    const page = await account.open({ compose: { draftId: 'd1', text: 'Older text', media: [capture] } });
    expect(fieldValue('Post text')).toBeUndefined();
    read.mockRestore();
    await page.press(await page.findByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(fieldValue('Post text')).toBe('The real text'));
    expect(byTestId('social.compose.media.0')).not.toBeNull();
  });

  it('brings a picture from Design back to the same draft, beside its accounts, campaign and first picture', async () => {
    const account = await draftAccount();
    const before = { id: 'd1', text: 'Lumen ships today.', accounts: [bob], campaign: 'lumen', media: [{ path: 'first.png', ...capture }] };
    await account.put(before, { expectedRevision: 'absent' });
    const composing = await account.open();
    await composing.press(await buttonNamed(composing, 'Lumen ships today.'));
    await enterText('Post text', 'Lumen 1.43 ships today.');
    await composing.press(await composing.getByRole('button', { name: 'Design visual' }));
    await vi.waitFor(() => expect(account.opened).toHaveLength(1));
    const [view, launch] = account.opened[0]!;
    expect(view).toEqual({ pluginId: 'happier.design', localId: 'design-home' });
    expect(await account.saved()).toEqual([{ ...before, text: 'Lumen 1.43 ships today.' }]);
    await account.leave(composing);

    // Design's own reader and writer of the hand-over, around one saved image.
    const returned = designSocialLaunch([{ altText: 'Second card', result: {
      artifactRef: { artifactId: 'second-card', revision: capture.artifactRevision },
      mime: 'image/png', byteSize: 10, digest: 'c'.repeat(64) } }], readDesignSocialDraft(launch));
    const back = await account.open(returned!);
    expect(fieldValue('Post text')).toBe('Lumen 1.43 ships today.');
    expect(fieldValue('Campaign tag')).toBe('lumen');
    expect(byTestId('social.compose.media.0')).not.toBeNull();
    expect(byTestId('social.compose.media.1')).not.toBeNull();
    await back.press(await back.getByRole('button', { name: 'Back to posts' }));
    await vi.waitFor(async () => expect(await account.saved()).toEqual([{ ...before, text: 'Lumen 1.43 ships today.',
      media: [before.media[0], expect.objectContaining({ artifactId: 'second-card', altText: 'Second card' })] }]));
    // The next new post is empty: the pictures belonged to that draft.
    await back.press(await back.getByRole('button', { name: 'New post' }));
    expect(fieldValue('Post text')).toBe('');
    expect(byTestId('social.compose.media.0')).toBeNull();
  });

  it('keeps one draft when the same picture from Design is opened twice', async () => {
    const account = await draftAccount();
    const launch = { compose: { draftId: 'from-design', media: [capture] } };
    for (let visit = 0; visit < 2; visit++) {
      const page = await account.open(launch);
      await page.press(await page.getByRole('button', { name: 'Back to posts' }));
      await vi.waitFor(async () => expect(await account.saved()).toEqual([
        expect.objectContaining({ id: 'from-design', media: [expect.objectContaining({ artifactId: 'launch-card' })] })]));
      await account.leave(page);
    }
  });
});

describe('Social surface: optional plugins', () => {
  it('opens the connection prompt with empty history without reading Sites or probing integrations', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const siteReads = vi.fn(() => ({ items: [], nextCursor: null }));
    let historyReads = 0;
    let integrationProbes = 0;
    await mountNative(surface, {
      executeAction: ({ action }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'action.spec.get') {
          integrationProbes += 1;
          return {};
        }
        if (id === 'sites/list') return siteReads();
        if (id === 'scheduled-list') historyReads += 1;
        if (id === 'connectedServices.accounts.list') return { accounts: [] };
        return { items: [], nextCursor: null };
      },
    });
    expect(byTestId('social.noAccount')).not.toBeNull();
    expect(historyReads).toBe(1);
    expect(integrationProbes).toBe(0);
    expect(siteReads).toHaveBeenCalledTimes(0);
  });

  it('never crashes or shows a fake 0 when Design, SEO and Analytics are absent', async () => {
    const { default: surface } = await import('./SocialPostsSurface.js');
    const probes: unknown[] = [];
    const receipt = { status: 'published', publishedAt: NOW, posts: [{ id: '1', url: 'https://x.com/alice/status/1' }] };
    const page = await mountNative(surface, {
      executeAction: ({ action, input }) => {
        const id = typeof action === 'string' ? action : action.localId;
        if (id === 'action.spec.get') { probes.push(input); throw new Error('unknown_action'); }
        if (id === 'connectedServices.accounts.list') return nativeAccounts;
        if (id === 'account-info/list') return null;
        if (id === 'published-metrics') return { status: 'unsupported' };
        return { items: [{ id: 'sent', account: nativeAccount, scheduledAt: NOW, parts: [{ text: 'Shipped release' }],
          automation: null, outcome: receipt, campaign: 'launch' }], nextCursor: null };
      },
    });
    expect(probes).toHaveLength(3);
    await page.press(await page.getByRole('tab', { name: 'Published' }));
    await page.press(await buttonNamed(page, 'Shipped release'));
    expect(byTestId('social.metric.siteClicks')?.textContent).toContain('Analytics not connected');
    expect(document.body.textContent).toContain('This network shares no numbers per post.');
    await page.press(await page.getByRole('tab', { name: 'Campaigns' }));
    await page.press(await buttonNamed(page, 'launch'));
    expect(byTestId('social.campaign.keywords')?.textContent).toContain('Happier SEO isn\u2019t installed');
    expect(byTestId('social.campaign.siteClicks')?.textContent).toContain('Not measured');
  });
});
