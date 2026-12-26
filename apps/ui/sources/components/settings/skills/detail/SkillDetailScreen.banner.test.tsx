import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { act, flushHookEffects, renderScreen, standardCleanup } from '@/dev/testkit';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createPlainArtifactHomeFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createLockedArtifactHttpHandler } from '@/dev/testkit/harness/lockedArtifactBoundary';
import { createPromptLibraryCatalogBoundary } from '@/dev/testkit/harness/promptLibraryCatalogBoundary';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import {
  PromptBundleArtifactHeaderV1Schema,
  PromptBundleBodyV1Schema,
} from '@happier-dev/protocol/prompts/library/promptBundleSchemas';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import {
  ARTIFACT_PLAIN_DATA_KEY_MARKER,
  encodePlainArtifactStoredContent,
} from '@happier-dev/protocol/storage/artifactStoredContent';

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }));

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
vi.mock('@/modal', async () => {
  const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
  return createModalModuleMock({ spies: {} }).module;
});

installDisconnectedServerSocketBoundary();
// Load the real graph after transport installation, during collection rather than the interaction budget.
const { storage } = await import('@/sync/domains/state/storage');
const { SkillDetailScreen } = await import('./SkillDetailScreen');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { t } = await import('@/text');
let fixture: Awaited<ReturnType<typeof createPlainArtifactHomeFixture>> | undefined;
afterEach(async () => {
  standardCleanup();
  const { resetPromptLibraryCatalogEngineForTests } = await import('@/sync/engine/settings/promptLibraryCatalogEngine');
  const { resetPromptLibraryCatalogSnapshotsForTests } = await import('@/sync/store/settings/promptLibraryCatalogSnapshot');
  resetPromptLibraryCatalogEngineForTests();
  resetPromptLibraryCatalogSnapshotsForTests();
  await fixture?.dispose();
  fixture = undefined;
});

async function seedSkill(home: NonNullable<typeof fixture>) {
  const skillMd = '---\nname: release-notes\ndescription: Draft release notes.\n---\n\n# Release notes\n';
  const header = PromptBundleArtifactHeaderV1Schema.parse({ v: 1, kind: 'prompt_bundle.v2', title: 'release-notes', bundleSchemaId: 'skills.skill_md_v1' });
  const body = PromptBundleBodyV1Schema.parse({ v: 1, createdAtMs: 1, updatedAtMs: 1, entries: [
    { path: 'SKILL.md', contentKind: 'utf8', contentBase64: encodeBase64(new TextEncoder().encode(skillMd)) },
  ] });
  const seeded = await home.boundary.handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({
    id: 'release-notes', header: encodePlainArtifactStoredContent(header),
    body: encodePlainArtifactStoredContent({ body: JSON.stringify(body) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
  }) });
  expect(seeded?.status).toBe(200);
}

describe('SkillDetailScreen when the library cannot be read', () => {
  it('leads with the Couldn’t load banner instead of an empty page, and Try again brings the skill back', async () => {
    const catalog = createPromptLibraryCatalogBoundary();
    let failing = true;
    fixture = await createPlainArtifactHomeFixture('https://skill-detail-load-failure.test', {
      serverFeatures: createRootLayoutFeaturesResponse(),
      handleRequest: async (path, init) => {
        if (failing && path.startsWith('/v1/artifacts')) return Response.json({ error: 'unavailable' }, { status: 500 });
        if (path === '/v2/account/settings/history') return Response.json({ snapshots: [] });
        return catalog.handle(path, init);
      },
    });
    failing = false;
    await seedSkill(fixture);
    failing = true;
    storage.setState({ isDataReady: true, artifactsLoaded: true });

    const screen = await renderScreen(<SkillDetailScreen skillId="release-notes" />);
    await vi.waitFor(async () => {
      await flushHookEffects();
      expect(screen.findByTestId('skill.detail.banner')).toBeTruthy();
    }, { timeout: 20_000 });
    expect(screen.findByTestId('skill.detail.instructions')).toBeNull();
    expect(screen.findByTestId('skill.detail.leave')).toBeNull();

    // A failed retry must remain an actionable error rather than turning unknown content into empty.
    const readsBeforeRetry = fixture.requests.filter(request => request.path.startsWith('/v1/artifacts')).length;
    await screen.pressByTestIdAsync('skill.detail.banner.action');
    await vi.waitFor(async () => {
      await flushHookEffects();
      expect(fixture!.requests.filter(request => request.path.startsWith('/v1/artifacts')).length).toBeGreaterThan(readsBeforeRetry);
      expect(screen.findByTestId('skill.detail.banner.action'), screen.getTextContent()).toBeTruthy();
    }, { timeout: 20_000 });
    expect(screen.findByTestId('skill.detail.instructions')).toBeNull();
    expect(screen.findByTestId('skill.detail.leave')).toBeNull();

    failing = false;
    await act(async () => { await screen.pressByTestIdAsync('skill.detail.banner.action'); });
    await vi.waitFor(async () => {
      await flushHookEffects();
      expect(screen.findByTestId('skill.detail.instructions')).toBeTruthy();
    }, { timeout: 20_000 });
    expect(screen.findByTestId('skill.detail.banner')).toBeNull();
  });

  it('says why an Account with Home-managed storage cannot open a Team Skill, and opens it when the Home serves it', async () => {
    const catalog = createPromptLibraryCatalogBoundary();
    let locked: ReturnType<typeof createLockedArtifactHttpHandler> | null = null;
    fixture = await createPlainArtifactHomeFixture('https://skill-waiting-for-key.test', {
      serverFeatures: createRootLayoutFeaturesResponse(),
      handleRequest: async (path, init) => {
        if (path === '/v2/account/settings/history') return Response.json({ snapshots: [] });
        return locked?.handle(path, init) ?? catalog.handle(path, init);
      },
    });
    await seedSkill(fixture);
    locked = createLockedArtifactHttpHandler({ id: 'release-notes', kindHint: 'prompt_bundle.v2' });
    storage.setState({ isDataReady: true, artifactsLoaded: true });

    const screen = await renderScreen(<SkillDetailScreen skillId="release-notes" />);
    await vi.waitFor(async () => {
      await flushHookEffects();
      expect(screen.findByTestId('skill.detail.locked')).toBeTruthy();
    }, { timeout: 20_000 });
    expect(screen.findByTestId('skill.detail.header')).toBeTruthy();
    expect(screen.getTextContent()).not.toMatch(/\b(promptLibrary|capabilities)\./);
    expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainTitle'));
    expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainBody'));
    expect(screen.findByTestId('skill.detail.banner')).toBeNull();

    locked = null;
    await act(async () => publishHomeAccountChange(fixture!.home.id, ['release-notes'], { changeKinds: ['artifact'] }));
    await vi.waitFor(async () => {
      await flushHookEffects();
      expect(screen.findByTestId('skill.detail.instructions')).toBeTruthy();
    }, { timeout: 20_000 });
    expect(screen.findByTestId('skill.detail.locked')).toBeNull();
  });
});
