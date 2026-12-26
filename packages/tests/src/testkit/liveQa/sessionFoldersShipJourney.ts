import { expect, type Page, type Request } from '@playwright/test';
import assert from 'node:assert/strict';
import { sessionListRowTestId } from '../uiE2e/sessionListRowTestId.ts';
import { writeFile } from 'node:fs/promises';
import { openNewSessionPathSelection, visibleNewSessionComposer } from '../uiE2e/createSessionFromNewSessionComposer.ts';
import { upsertEncryptedAccountSettingsV2 } from '../accountSettings.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { encryptDataKeyBase64 } from '../rpcCrypto.ts';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { deriveBoxPublicKeyFromSeed, sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol';
import { createSessionWithCiphertexts, fetchSessionsV2, fetchSessionV2 } from '../sessions.ts';
import { buildAuthBootstrapStorageSnapshot } from '../uiE2e/buildAuthBootstrapStorageSnapshot.ts';
import { installAuthBootstrapStorageSnapshot } from '../uiE2e/readLegacyAuthSecretFromLocalStorage.ts';
import { fetchSessionOrganizationSnapshot } from '../uiE2e/sessionOrganization.ts';
import {
  SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1,
  SessionOrganizationBatchRequestV1Schema,
  readSessionOrganizationBatchResponseV1,
} from '@happier-dev/protocol/sessions/organization/batch';
import type { TestAuth } from '../auth';

export async function readFolderWriteAttempts(
  page: Pick<Page, 'on' | 'off'>,
  homeUrl: string,
  operation: () => Promise<void>,
): Promise<readonly string[]> {
  const writes: string[] = [];
  const recordWrite = (request: Request) => {
    const { origin, pathname } = new URL(request.url());
    const method = request.method();
    if (origin === homeUrl && method !== 'GET' && (pathname === SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1
      || pathname === '/v2/session-organization/folders' || pathname.startsWith('/v2/session-organization/folders/'))) {
      writes.push(`${method} ${pathname}`);
    }
  };
  page.on('request', recordWrite);
  try {
    await operation();
    return writes;
  } finally {
    page.off('request', recordWrite);
  }
}

/**
 * Writes the older Sessions and folders of an earlier computer. Run it before CLI login: login
 * gives the Account its current key, and the Home then refuses Sessions sealed the old way.
 */
export async function seedSessionFoldersShipJourney({ homeUrl, serverId, recovery }: Readonly<{
  homeUrl: string; serverId: string; recovery: TestAuth;
}>) {
  const machineId = randomUUID();
  const { accountSigningSeed, accountMachineKey } = recovery;
  const projectA = '/tmp/pc-folders-design-b-project-a';
  const projectB = '/tmp/pc-folders-design-b-project-b';
  const scope = (rootPath: string) => ({ t: 'workspaceScope', serverId, machineId, rootPath });
  const legacyRootId = randomBytes(16).toString('hex');
  const legacyNestedId = randomBytes(16).toString('hex');
  const legacyProjectId = randomBytes(16).toString('hex');
  const makeFolder = (id: string, name: string, workspace: unknown, parentId: string | null) =>
    ({ id, workspace, parentId, name, createdAt: 1, updatedAt: 1 });
  const seedSession = async (name: string, path: string) => {
    const sessionKey = randomBytes(32);
    return { name, ...(await createSessionWithCiphertexts({
      baseUrl: homeUrl, token: recovery.token, metadataCiphertextBase64: encryptDataKeyBase64({
        v: 1, name, path, homeDir: '/tmp', host: 'Folders ship QA', machineId,
        version: '0.2.0', flavor: 'claude',
      }, sessionKey),
      dataEncryptionKeyBase64: Buffer.from(sealEncryptedDataKeyEnvelopeV1({
        suite: 'legacy', purpose: 'session', dataKey: sessionKey,
        recipientPublicKey: deriveBoxPublicKeyFromSeed(accountMachineKey), randomBytes,
      })).toString('base64'),
    })) };
  };
  const seeded = await Promise.all([
    seedSession('Legacy reporter', projectA), seedSession('QA Move by pointer', projectA),
    seedSession('QA Move by sheet', projectA), seedSession('QA Other Project', projectB),
    seedSession('QA Pair one', projectA), seedSession('QA Pair two', projectA),
  ]);
  const [directArchive, nestedArchive, hotfixCount, rootCount] = await Promise.all([
    seedSession('QA Direct Archive', projectA), seedSession('QA Nested Archive', projectA),
    seedSession('QA Hotfixes count witness', projectA), seedSession('QA Root Count Witness', projectA),
  ]);
  await upsertEncryptedAccountSettingsV2({
    baseUrl: homeUrl, token: recovery.token, material: { type: 'dataKey', machineKey: accountMachineKey, contentRoot: deriveAccountContentRootV2(accountSigningSeed) },
    settings: {
      sessionListActiveGroupingV1: 'project', sessionListInactiveGroupingV1: 'project', sessionListOrderingModeV1: 'custom',
      sessionFoldersV1: { v: 1, folders: [
        makeFolder(legacyRootId, 'Legacy work', scope(projectA), null),
        makeFolder(legacyNestedId, 'Legacy nested', scope(projectA), legacyRootId),
        makeFolder(legacyProjectId, 'Legacy Project folder', scope(projectB), null),
      ] },
    },
  });
  return { seeded, directArchive, nestedArchive, hotfixCount, rootCount, legacyRootId, legacyNestedId, legacyProjectId };
}

export async function runSessionFoldersShipJourney({
  page, appUrl, homeUrl, bundleUrl, serverId, recovery, machineLabel, workspace,
  connectionId, screenshotDirectory, invokeCli, registerStartedSession, fixture,
}: Readonly<{
  fixture: Awaited<ReturnType<typeof seedSessionFoldersShipJourney>>;
  page: Page;
  appUrl: URL;
  homeUrl: string;
  bundleUrl: URL;
  serverId: string;
  recovery: TestAuth;
  machineLabel: string;
  workspace: string;
  connectionId: string;
  screenshotDirectory: string;
  invokeCli: (args: string[]) => Promise<{ ok: boolean }>;
  registerStartedSession: (sessionId: string) => void;
}>): Promise<void> {
  page.on('pageerror', error => console.log('Page error', error.message.slice(0, 250)));
  const { seeded, directArchive, nestedArchive, hotfixCount, rootCount, legacyRootId, legacyNestedId, legacyProjectId } = fixture;
  const before = await fetchSessionOrganizationSnapshot({ baseUrl: homeUrl, token: recovery.token });
  console.log('Pre-open organization folders', before.folders.length);
  await installAuthBootstrapStorageSnapshot(page, buildAuthBootstrapStorageSnapshot({
    serverUrl: homeUrl, auth: recovery, mode: 'dataKey', storageScope: '', serverIdentityId: serverId,
  }));
  const loadedBundle = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === appUrl.origin
      && url.pathname === bundleUrl.pathname && url.search === bundleUrl.search && response.ok();
  }, { timeout: 180_000 });
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === homeUrl && !response.ok()) {
      console.log('Home response', response.request().method(), url.pathname, response.status());
    }
  });
  page.on('requestfailed', request => {
    const url = new URL(request.url());
    if (url.origin === homeUrl) {
      console.log('Home request failed', request.method(), url.pathname, request.failure()?.errorText);
    } else if (url.origin === appUrl.origin) {
      console.log('App request failed', request.resourceType(), url.pathname, request.failure()?.errorText);
    }
  });
  page.on('response', (res) => { if (/\/v2\/session-organization/.test(res.url()) && res.request().method() !== 'GET') console.log('Organization write', res.request().method(), new URL(res.url()).pathname, res.status()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  const webUrl = new URL(appUrl);
  webUrl.searchParams.set('happier_hmr', '0');
  await page.goto(webUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });
  console.log('Browser loaded signed-in UI bundle', (await loadedBundle).url());
  assert.equal(new URL(page.url()).origin, webUrl.origin);
  await page.waitForFunction(() => (document.getElementById('root')?.childElementCount ?? 0) > 0, undefined, { timeout: 180_000 });
  console.log('Browser mounted its App root');
  for (const label of ['Legacy work', 'Legacy nested', 'Legacy Project folder']) {
    await expect(page.getByText(label, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 180_000 });
  }
  const visible = await page.locator('body').innerText({ timeout: 10_000 });
  console.log('Mounted known fixture labels', seeded.map(({ name }) => [name, visible.includes(name)]));
  console.log('Mounted known folder labels', ['Legacy work', 'Legacy nested', 'Legacy Project folder'].map(
    (name) => [name, visible.includes(name)]));
  const folderLabels = await page.locator('[data-testid^="session-folder-header-"]').evaluateAll((els) =>
    els.map((e) => ({ title: (e as HTMLElement).innerText, x: e.getBoundingClientRect().x })));
  console.log('Mounted folder headings', JSON.stringify(folderLabels));
  console.log('Mounted visible sidebar labels', visible.split('\n').slice(0, 30).join(' | '));
  const snapshot = await fetchSessionOrganizationSnapshot({ baseUrl: homeUrl, token: recovery.token });
  console.log('Snapshot folder identity and ancestry', JSON.stringify((snapshot.folders ?? []).map(
    folder => ({ id: folder.folderId, parent: folder.parentFolderId }))));
  assert.equal(before.folders.length, 0);
  assert.equal(snapshot.folders.find((folder) => folder.folderId === legacyNestedId)?.parentFolderId, legacyRootId);
  const legacyHeader = (id: string) => page.getByTestId(`session-folder-header-${id}`).filter({ visible: true }).first();
  assert.ok((await legacyHeader(legacyNestedId).boundingBox())!.x > (await legacyHeader(legacyRootId).boundingBox())!.x);
  const projectHeading = (label: string) => page.locator('[data-testid^="session-list-project-header:"]').filter({ hasText: label }).filter({ visible: true }).first();
  await expect(projectHeading('pc-folders-design-b-project-b')).toBeVisible();
  assert.ok((await legacyHeader(legacyProjectId).boundingBox())!.y > (await projectHeading('pc-folders-design-b-project-b').boundingBox())!.y);
  console.log('PASS upgraded 0.2 nested headings and Project scope');
  const currentSnapshot = () => fetchSessionOrganizationSnapshot({ baseUrl: homeUrl, token: recovery.token });
  const readAssignment = async (sessionId: string) => {
    const snapshot = await fetchSessionOrganizationSnapshot({ baseUrl: homeUrl, token: recovery.token,
      request: { includeFolders: false, includeTags: false, includeLabels: false, assignmentSessionIds: [sessionId] } });
    return snapshot.folderAssignments.find((entry) => (entry as { sessionId: string }).sessionId === sessionId) as { folderId: string } | undefined;
  };
  const fileCheckpointSessions = async (sessionIds: string[], folderId: string) => {
    const request = SessionOrganizationBatchRequestV1Schema.parse({ sessionIds, op: { kind: 'folder', request: { folderId } } });
    const response = await fetch(new URL(SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1, homeUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${recovery.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    assert.equal(response.status, 200);
    const receipt = readSessionOrganizationBatchResponseV1(sessionIds, await response.json());
    assert.ok(receipt?.results.every(entry => entry.ok));
    for (const id of sessionIds) assert.equal((await readAssignment(id))?.folderId, folderId);
  };
  const named = async (label: string) => {
    // Definitions are encrypted. The row id is the public address; find the matching record.
    const title = page.locator('[data-testid^="session-folder-header-"]')
      .getByText(label, { exact: true }).filter({ visible: true }).first();
    await title.waitFor({ timeout: 60_000 });
    const { folders } = await currentSnapshot();
    const ids = await title.evaluate(element => {
      const result: string[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const id = node.getAttribute('data-testid');
        if (id?.startsWith('session-folder-header-')) result.push(id);
      }
      return result;
    });
    const record = folders.find((folder) => ids.includes('session-folder-header-' + folder.folderId));
    assert.ok(record, 'No persisted folder has the rendered address for ' + label + ' (' + ids.join(', ') + ')');
    const testId = 'session-folder-header-' + record.folderId;
    return { record, node: page.getByTestId(testId), testId };
  };
  const createSection = async (name: string) => {
    const views = page.getByTestId('session-list-view-options-trigger').filter({ visible: true });
    await expect(views.first()).toBeVisible({ timeout: 60_000 });
    const newSection = page.getByTestId('session-list-view-new-section').filter({ visible: true }).first();
    await expect.poll(async () => {
      if (await newSection.isVisible()) return true;
      for (const trigger of await views.all()) {
        await trigger.click();
        if (await newSection.waitFor({ state: 'visible', timeout: 3500 }).then(() => true, () => false)) return true;
        if (await trigger.getAttribute('aria-expanded') === 'true') await trigger.press('Escape');
      }
      return false;
    }, { timeout: 40_000 }).toBe(true);
    await newSection.click({ timeout: 10_000 });
    const rootName = page.getByPlaceholder('Section name').or(page.getByPlaceholder('Folder name')).filter({ visible: true }).first();
    await rootName.fill(name, { timeout: 12_000 });
    await rootName.press('Enter');
    return named(name);
  };
  const release = await createSection('Release');
  assert.equal(release.record.parentFolderId, null);
  const releaseMenu = release.node.locator('[data-testid^="session-folder-menu-trigger-"]');
  await releaseMenu.click({ timeout: 12_000 });
  await page.getByText(/^(?:New|Add) folder$/).filter({ visible: true }).first().click({ timeout: 12_000 });
  const finishFolderDraft = async (name: string) => {
    const inline = page.getByTestId('session-section-draft-input').filter({ visible: true });
    const field = inline.or(page.getByPlaceholder('Section name')).or(page.getByPlaceholder('Folder name'))
      .filter({ visible: true }).last();
    await field.fill(name, { timeout: 30_000 });
    await field.press('Enter');
  };
  await finishFolderDraft('Hotfixes');
  await page.getByText('Hotfixes', { exact: true }).first().waitFor({ timeout: 15_000 });
  const hotfix = await named('Hotfixes');
  assert.equal(hotfix.record.parentFolderId, release.record.folderId);
  console.log('Created Release and persisted nested Hotfixes');
  const row = (sessionId: string) => page.getByTestId(sessionListRowTestId(serverId, sessionId));
  const goHome = async () => {
    if (new URL(page.url()).pathname !== '/') {
      await page.getByRole('navigation', { name: 'Navigation column' }).getByRole('button', { name: 'Home', exact: true })
        .click({ timeout: 60_000 });
      await page.waitForURL(url => url.pathname === '/');
    }
  };
  const drag = async (source: ReturnType<typeof row>, targetTestId: string, refusal?: RegExp) => {
    const target = page.getByTestId(targetTestId);
    await target.scrollIntoViewIfNeeded();
    await source.scrollIntoViewIfNeeded();
    const [from, to] = await Promise.all([source.boundingBox(), target.boundingBox()]);
    assert.ok(from && to);
    const sourceX = from.x + from.width * .42;
    const sourceY = from.y + from.height * .5;
    const targetX = to.x + to.width * .48;
    const targetY = to.y + to.height * .5;
    const hitTargets = await page.evaluate(({ sourceX, sourceY, targetX, targetY }) => {
      const targets = { pickup: [] as string[], drop: [] as string[] };
      for (const [phase, x, y] of [['pickup', sourceX, sourceY], ['drop', targetX, targetY]] as const) {
        let hit = document.elementFromPoint(x, y);
        while (hit && targets[phase].length < 6) {
          const id = hit.getAttribute('data-testid');
          if (id) targets[phase].push(id);
          hit = hit.parentElement;
        }
      }
      return targets;
    }, { sourceX, sourceY, targetX, targetY });
    await page.mouse.move(sourceX, sourceY);
    await page.mouse.down();
    await page.mouse.move(sourceX + 4, sourceY - 15, { steps: 6 });
    await page.waitForTimeout(100);
    await page.mouse.move(targetX, targetY, { steps: 25 });
    await page.waitForTimeout(250);
    const overlay = await page.locator('[data-testid^="session-list-drop-overlay"]').evaluateAll((els) =>
      els.map((element) => ({ id: element.getAttribute('data-testid'), opacity: getComputedStyle(element).opacity,
        width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })));
    try {
      if (refusal) {
        await expect(page.getByText(refusal).filter({ visible: true }).last()).toBeVisible({ timeout: 5000 });
      }
    } finally {
      await page.mouse.up();
    }
    return { hitTargets, overlay };
  };
  const expectedMove = () => page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().includes('/v2/session-organization/batch'),
    { timeout: 8000 }).catch(() => undefined);
  const moveSession = async (sessionId: string, destination: string, folderId: string) => {
    await row(sessionId).filter({ visible: true }).first().click({ button: 'right', timeout: 15_000 });
    await page.getByText(/^Move to(?: section| folder|…)?$/).filter({ visible: true }).last().click({ timeout: 15_000 });
    const sheet = page.getByTestId('session-list-move-sheet');
    const choice = page.locator('[role=menuitem], [role=option]').getByText(destination, { exact: true });
    const option = sheet.getByText(destination, { exact: true }).or(choice).filter({ visible: true });
    await option.or(page.getByText(destination, { exact: true }).filter({ visible: true })).last().click({ timeout: 15_000 });
    await expect.poll(async () => (await readAssignment(sessionId))?.folderId, { timeout: 20_000 }).toBe(folderId);
  };
  const checkpointFailures: unknown[] = [];
  const checkpoint = async (label: string, operation: () => Promise<void>, resumeUrl = webUrl.toString()) => {
    try {
      await operation();
    } catch (error) {
      checkpointFailures.push(error);
      console.log('FAIL ' + label, error instanceof Error ? error.message : String(error));
      await page.screenshot({ path: `${screenshotDirectory}/checkpoint-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`,
        timeout: 12_000 }).catch(() => undefined);
      if (page.url() !== resumeUrl) await page.goto(resumeUrl, { waitUntil: 'domcontentloaded', timeout: 180_000 });
    }
  };
  const verifySettingsCheckpoint = async () => {
    const settingsUrl = new URL(webUrl);
    settingsUrl.pathname = '/settings/session';
    await page.goto(settingsUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });
    await page.getByTestId('session-sections-settings-link').click({ timeout: 60_000 });
    await page.waitForURL(url => url.pathname === '/settings/session/sections');
    const sectionsUrl = page.url();
    const settingsRelease = page.getByTestId(`session-sections-settings:${release.record.folderId}`);
    await expect(settingsRelease).toBeVisible({ timeout: 60_000 });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await expect(settingsRelease).toBeVisible({ timeout: 60_000 });
    assert.equal((await currentSnapshot()).folders.find(folder => folder.folderId === hotfix.record.folderId)?.parentFolderId,
      release.record.folderId);
    console.log('PASS Settings cold reopen retained Release with Hotfixes filed under it');
    await checkpoint('Settings Sections reorder and delete', async () => {
      await page.getByTestId('session-sections-settings.new').click();
      await finishFolderDraft('Settings ordering witness');
      const settingsRows = page.locator('[data-testid^="session-sections-settings:"]');
      const witness = settingsRows.filter({ hasText: 'Settings ordering witness' });
      await expect(witness).toBeVisible();
      const id = (await witness.getAttribute('data-testid'))!.split(':')[1];
      const originalPosition = await witness.evaluate(node => node.getBoundingClientRect().top);
      const originalKey = (await currentSnapshot()).folders.find(folder => folder.folderId === id)?.sortKey;
      const grip = page.getByTestId(`session-sections-settings.move:${id}`).filter({ visible: true });
      await grip.press('Space');
      await grip.press('ArrowUp');
      await grip.press('Enter');
      const readWitnessFolder = async () => (await currentSnapshot()).folders.find(folder => folder.folderId === id);
      await expect.poll(async () => (await readWitnessFolder())?.sortKey).not.toBe(originalKey);
      const movedKey = (await readWitnessFolder())?.sortKey;
      assert.ok(movedKey, 'Settings reorder retained a sortable Section');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
      await expect(witness).toBeVisible({ timeout: 60_000 });
      assert.ok(await witness.evaluate(node => node.getBoundingClientRect().top) < originalPosition);
      assert.equal((await readWitnessFolder())?.sortKey, movedKey);
      await page.getByTestId(`session-sections-settings.menu:${id}`).click();
      await page.getByText('Remove section', { exact: true }).filter({ visible: true }).first().click();
      await page.getByRole('dialog').last().getByRole('button', { name: 'Remove section', exact: true }).click();
      await expect(witness).toBeHidden();
      await expect.poll(readWitnessFolder).toBeUndefined();
      console.log('PASS Settings reordered, reloaded and removed a Section beside the populated Release tree');
    }, sectionsUrl);
    await page.getByTestId(`session-sections-settings.menu:${release.record.folderId}`).click({ timeout: 30_000 });
    await page.getByText('Remove section', { exact: true }).filter({ visible: true }).first().click({ timeout: 15_000 });
    const settingsConfirmation = page.getByRole('dialog').last();
    const settingsCopy = await settingsConfirmation.innerText({ timeout: 15_000 });
    assert.match(settingsCopy, /3 Sessions return to their projects/);
    assert.match(settingsCopy, /Hotfixes/);
    assert.doesNotMatch(settingsCopy, /Legacy reporter|QA Other Project/i);
    console.log('PASS Settings delete preview counted 3 direct Sessions including the archived one and named Hotfixes');
    await settingsConfirmation.getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 15_000 });
    await expect(settingsConfirmation).toBeHidden({ timeout: 15_000 });
    assert.equal((await readAssignment(seeded[3].sessionId))?.folderId, release.record.folderId);
    console.log('PASS Settings cancel preserved the archived Session’s filing');
  };
  await checkpoint('desktop pointer to Hotfixes', async () => {
    const source = row(seeded[1].sessionId);
    assert.equal(await readAssignment(seeded[1].sessionId), undefined);
    const pointerResponse = expectedMove();
    const pointer = await drag(source, hotfix.testId);
    const response = await pointerResponse;
    const assignment = await readAssignment(seeded[1].sessionId);
    console.log('Desktop pointer witness', JSON.stringify({
      preview: pointer,
      writeStatus: response?.status() ?? null,
      assignment: assignment?.folderId ?? null,
    }));
    if (assignment?.folderId !== hotfix.record.folderId) {
      const details = source.locator('[data-testid$="-settled-details-toggle"]');
      if (await details.isVisible()) await details.click();
      const feedback = source.locator('[data-testid*="-settled-"]');
      console.log('Desktop pointer settled feedback', await feedback.allTextContents());
      await page.screenshot({ path: screenshotDirectory + '/desktop-pointer-first-missing-effect.png', timeout: 12_000 });
    }
    await expect.poll(async () => (await readAssignment(seeded[1].sessionId))?.folderId, { timeout: 20_000 })
      .toBe(hotfix.record.folderId);
    console.log('PASS desktop pointer to Hotfixes');
  });
  await hotfix.node.locator('[data-testid^="session-folder-menu-trigger-"]').click({ timeout: 12_000 });
  await page.getByText(/^(?:New|Add) folder$/).filter({ visible: true }).first().click({ timeout: 12_000 });
  await finishFolderDraft('Follow-ups');
  const child = await named('Follow-ups');
  assert.equal(child.record.parentFolderId, hotfix.record.folderId);
  await checkpoint('a selected pair files in one drop and leaves by keyboard', async () => {
    const pair = [seeded[4].sessionId, seeded[5].sessionId];
    const filing = () => Promise.all(pair.map(async id => (await readAssignment(id))?.folderId ?? null));
    for (const id of pair) await row(id).filter({ visible: true }).first().click({ modifiers: ['Shift'] });
    const dropWrites = await readFolderWriteAttempts(page, homeUrl, async () => {
      await drag(row(pair[0]).filter({ visible: true }).first(), hotfix.testId);
      await expect.poll(filing, { timeout: 20_000 }).toEqual([hotfix.record.folderId, hotfix.record.folderId]);
    });
    assert.equal(dropWrites.length, 1);
    const carried = row(pair[0]).filter({ visible: true }).first();
    await carried.focus();
    const keyWrites = await readFolderWriteAttempts(page, homeUrl, async () => {
      for (const key of ['Space', 'ArrowLeft', 'Enter']) await page.keyboard.press(key);
      await expect.poll(filing, { timeout: 20_000 }).toEqual([null, null]);
    });
    assert.equal(keyWrites.length, 1);
    await page.keyboard.press('Escape');
    console.log('PASS a selected pair filed with one pointer write and left with one keyboard write');
  });
  await checkpoint('sidebar Folder reorder, move, delete and reload', async () => {
    await hotfix.node.locator('[data-testid^="session-folder-menu-trigger-"]').click();
    await page.getByText(/^(?:New|Add) folder$/).filter({ visible: true }).first().click();
    await finishFolderDraft('Ordering witness');
    const witness = await named('Ordering witness');
    const witnessMenu = witness.node.locator('[data-testid^="session-folder-menu-trigger-"]');
    const folderPosition = async (id: string) => (await currentSnapshot()).folders.find(folder => folder.folderId === id);
    const originalKey = (await folderPosition(witness.record.folderId))?.sortKey;
    await page.getByText('Ordering witness', { exact: true }).filter({ visible: true }).first().hover();
    await witnessMenu.click();
    await page.getByText('Move up', { exact: true }).filter({ visible: true }).first().click();
    await expect.poll(async () => (await folderPosition(witness.record.folderId))?.sortKey).not.toBe(originalKey);
    await expect.poll(async () => (await witness.node.boundingBox())!.y < (await child.node.boundingBox())!.y).toBe(true);
    await witnessMenu.click();
    await page.getByText(/^Move to(?:…|\.\.\.)$/).filter({ visible: true }).last().click();
    await page.getByTestId(`session-list-move-sheet:root:option:session.section.move:section:${child.record.folderId}`).click();
    await expect.poll(async () => (await folderPosition(witness.record.folderId))?.parentFolderId).toBe(child.record.folderId);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await expect(witness.node).toBeVisible({ timeout: 60_000 });
    assert.equal((await folderPosition(witness.record.folderId))?.parentFolderId, child.record.folderId);
    await witnessMenu.click();
    await page.getByText('Delete folder', { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Delete folder', exact: true }).click();
    await expect(witness.node).toBeHidden();
    // The closing dialog still covers the page; a press now would not reach the sidebar.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    console.log('PASS sidebar reordered, moved and deleted a nested Folder with persisted reload');
  });
  await checkpoint('folder cycle refusal', async () => {
    const folderWrites = await readFolderWriteAttempts(page, homeUrl, async () => {
      await drag(hotfix.node, child.testId, /A folder can[’']t go inside itself/i);
      const afterCycle = await currentSnapshot();
      assert.equal(afterCycle.folders.find(folder => folder.folderId === hotfix.record.folderId)?.parentFolderId, release.record.folderId);
      assert.equal(afterCycle.folders.find(folder => folder.folderId === child.record.folderId)?.parentFolderId, hotfix.record.folderId);
    });
    assert.deepEqual(folderWrites, []);
    console.log('PASS folder into its own child refused with no write and unchanged ancestry');
  });
  await checkpoint('stable Move to search', async () => {
    await hotfix.node.locator('[data-testid^="session-folder-menu-trigger-"]').click({ timeout: 12_000 });
    await page.getByText(/^Move to(?:…|\.\.\.)$/).filter({ visible: true }).last().click({ timeout: 15_000 });
    const searchSheet = page.getByTestId('session-list-move-sheet');
    const searchField = searchSheet.getByTestId('session-list-move-sheet:header:input');
    await expect(searchField).toBeVisible();
    const readSettledSheetTop = async () => {
      // The modal animates its entrance independently of SelectionList's held height.
      let top = 0;
      await expect.poll(async () => searchSheet.evaluate(async sheet => {
        await document.fonts.ready;
        const minHeight = Number.parseFloat(getComputedStyle(sheet).minHeight);
        if (!(minHeight > 0)) return null;
        const before = sheet.getBoundingClientRect().top;
        const began = performance.now();
        let current = before;
        while (performance.now() - began < 100) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          current = sheet.getBoundingClientRect().top;
          if (Math.abs(current - before) > 0.1) return null;
        }
        return current;
      }).then(value => {
        if (value === null) return false;
        top = value;
        return true;
      }), { timeout: 30_000 }).toBe(true);
      return top;
    };
    const folderChoice = (folderId: string) => searchSheet.getByTestId(`session-list-move-sheet:root:option:session.section.move:section:${folderId}`);
    const unavailableChild = folderChoice(child.record.folderId);
    const releaseChoice = folderChoice(release.record.folderId);
    await expect(unavailableChild).toBeVisible();
    await expect(releaseChoice).toBeVisible();
    const initialSheetTop = await readSettledSheetTop();
    await searchField.fill('Follow-ups');
    await expect(unavailableChild).toBeVisible();
    await expect(releaseChoice).toBeHidden();
    const filteredSheetTop = await readSettledSheetTop();
    assert.ok(Math.abs(filteredSheetTop - initialSheetTop) <= 1, `Move to jumped: ${initialSheetTop} → ${filteredSheetTop}`);
    await searchField.clear();
    await expect(releaseChoice).toBeVisible();
    const clearedSheetTop = await readSettledSheetTop();
    assert.ok(Math.abs(clearedSheetTop - initialSheetTop) <= 1, `Move to jumped: ${initialSheetTop} → ${clearedSheetTop}`);
    await searchField.press('Escape');
    await expect(searchSheet).toBeHidden();
    console.log('PASS Move to top edge after search and clear', initialSheetTop, filteredSheetTop, clearedSheetTop);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await checkpoint('phone-width Move to Hotfixes', async () => {
    assert.equal(await page.evaluate(() => window.innerWidth), 390);
    await moveSession(seeded[2].sessionId, 'Hotfixes', hotfix.record.folderId);
    console.log('PASS phone-width Move to Hotfixes');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1440);
  let sentSessionId: string | undefined;
  const listOwnSessions = async () => (await fetchSessionsV2(homeUrl, recovery.token)).sessions;
  const prepareFolderComposer = async (folder: Awaited<ReturnType<typeof named>>, label: string) => {
    await folder.node.locator('[data-testid^="session-folder-menu-trigger-"]').click({ timeout: 12_000 });
    await page.getByText('New session here', { exact: true }).filter({ visible: true }).first().click({ timeout: 12_000 });
    const chip = page.getByTestId('new-session-organization-folder-chip').filter({ visible: true }).first();
    const folderLabel = new RegExp(label);
    await expect(chip).toHaveAttribute('aria-label', folderLabel, { timeout: 30_000 });
    const machineChip = page.getByTestId('agent-input-machine-chip').filter({ visible: true }).first();
    await expect(machineChip).toContainText(machineLabel, { timeout: 20_000 });
    await openNewSessionPathSelection({ page, uiBaseUrl: appUrl.origin, popoverWaitMs: 12000 });
    const pathInput = page.getByTestId('path-selection-list:header:input').filter({ visible: true }).first();
    await pathInput.fill(workspace);
    await pathInput.press('Enter');
    await expect(pathInput).toBeHidden({ timeout: 15_000 });
    const agentChip = page.getByTestId('agent-input-agent-chip').filter({ visible: true }).first();
    await agentChip.click({ timeout: 30_000 });
    const openCode = page.getByTestId('agent-input-chip-picker.option:agent:happier.agent.opencode/opencode')
      .filter({ visible: true }).last();
    const pickerLabel = await openCode.getAttribute('aria-label', { timeout: 30_000 });
    if (!/Selected/i.test(pickerLabel ?? '')) await openCode.click({ timeout: 30_000 });
    if (await openCode.isVisible()) await expect(openCode).toHaveAttribute('aria-label', /OpenCode.*Selected/i);
    const search = page.getByTestId('model-picker-overlay-search').filter({ visible: true }).first();
    await search.fill('DeepSeek', { timeout: 45_000 });
    const optionKey = JSON.stringify(['agent:happier.agent.opencode/opencode', connectionId, 'deepseek-flash']);
    const option = page.getByTestId(`model-picker-overlay-option:${optionKey}`).filter({ visible: true }).first();
    await option.click({ timeout: 45_000 });
    const indicator = page.getByTestId(`model-picker-overlay-option-selected-indicator:${optionKey}`)
      .or(option.and(page.locator('[aria-selected="true"]'))).filter({ visible: true }).first();
    const experimental = page.getByRole('button', { name: 'Allow experimental Provider model', exact: true });
    await indicator.or(experimental).first().waitFor({ timeout: 30_000 });
    if (await experimental.isVisible()) await experimental.click();
    await indicator.waitFor({ timeout: 30_000 });
    const low = page.getByTestId('model-picker-overlay-selected-option-control-option:reasoning_effort:low');
    await low.filter({ visible: true }).first().click({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    console.log('Selected the owned DeepSeek V4.1 Flash connection at Low. Composer label',
      await agentChip.getAttribute('aria-label'));
    const applyAgent = page.getByTestId('agent-input-chip-picker.apply').filter({ visible: true }).last();
    if (await applyAgent.isVisible()) await applyAgent.click();
    if (await openCode.isVisible()) await page.keyboard.press('Escape');
    if (await openCode.isVisible()) await agentChip.click();
    await expect(openCode).toBeHidden({ timeout: 15_000 });
    console.log('Selected OpenCode on the paired Machine');
    await expect(chip).toHaveAttribute('aria-label', folderLabel);
  };
  const sendFromFolder = async (prompt: string, folderId: string) => {
    await visibleNewSessionComposer(page).fill(prompt);
    const newSend = page.getByTestId('new-session-composer-send').filter({ visible: true }).first();
    await expect(newSend).toBeEnabled({ timeout: 25000 });
    const knownSessionIds = new Set((await listOwnSessions()).map(item => item.id));
    await newSend.click();
    const isSession = (url: URL) => /^\/session\/[\w-]+/.test(url.pathname);
    const openStarted = page.getByTestId('new-session-docked-open').filter({ visible: true }).first();
    let sessionId: string;
    try {
      const openFromReceipt = await Promise.race([
        page.waitForURL(isSession, { timeout: 100_000, waitUntil: 'commit' }).then(() => false),
        openStarted.waitFor({ timeout: 100_000 }).then(() => true),
      ]);
      if (openFromReceipt) await openStarted.click({ timeout: 30_000 });
      await page.waitForURL(isSession, { timeout: 30_000, waitUntil: 'commit' });
      sessionId = new URL(page.url()).pathname.split('/')[2];
      registerStartedSession(sessionId);
    } catch (error) {
      const born = (await listOwnSessions()).filter(item => !knownSessionIds.has(item.id));
      for (const { id } of born) registerStartedSession(id);
      const placements = await Promise.all(born.map(async item => ({
        id: item.id,
        folderId: (await readAssignment(item.id))?.folderId ?? null,
      })));
      console.log('Send persisted Sessions', JSON.stringify(placements));
      console.log('Send visible feedback', await page.getByRole('alert').filter({ visible: true }).allTextContents());
      console.log('Send returned a retained draft action', await page.getByTestId('new-session-started-open-draft').isVisible());
      if (placements.length !== 1 || placements[0].folderId !== folderId) throw error;
      sessionId = placements[0].id;
      await page.goto(webUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });
      await row(sessionId).filter({ visible: true }).first().click({ timeout: 60_000 });
      await page.waitForURL(isSession, { timeout: 30_000, waitUntil: 'commit' });
      assert.equal(new URL(page.url()).pathname.split('/')[2], sessionId);
      console.log('Reopened the sole Send-born Session from the sidebar after the browser lost the response');
    }
    await expect.poll(async () => (await readAssignment(sessionId))?.folderId, { timeout: 20_000 }).toBe(folderId);
    console.log('Send persisted', JSON.stringify({ sessionId, folderId }));
    await expect(page.getByText(prompt, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 45_000 });
    return sessionId;
  };
  const firstPrompt = 'Reply with the single word READY. This is a disposable Happier Folders QA session.';
  await checkpoint('real Send born in Hotfixes', async () => {
    await prepareFolderComposer(hotfix, 'Hotfixes');
    const newSessionId = await sendFromFolder(firstPrompt, hotfix.record.folderId);
    sentSessionId = newSessionId;
    console.log('PASS the first input mounted in the Send-born Session');
    await goHome();
    await expect(row(newSessionId).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await moveSession(newSessionId, 'Release', release.record.folderId);
    await moveSession(newSessionId, 'Hotfixes', hotfix.record.folderId);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await expect(row(newSessionId).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    assert.equal((await readAssignment(newSessionId))?.folderId, hotfix.record.folderId);
    console.log('PASS Send-born Session moved out and back and retained its filing after reload');
  });
  await checkpoint('cross-Project pointer refusal', async () => {
    await goHome();
    const projectTitle = page.getByText('pc-folders-design-b-project-a', { exact: true }).filter({ visible: true }).first();
    await projectTitle.hover({ timeout: 60_000 });
    const project = page.locator('[data-testid^="session-list-project-header:"]').filter({ has: projectTitle }).filter({ visible: true }).first();
    await project.getByRole('button', { name: 'More actions' }).click({ timeout: 12_000 });
    await page.getByTestId('session-folder-add-root').or(page.getByText('New section', { exact: true }))
      .or(page.getByText('New folder', { exact: true })).filter({ visible: true }).first().click({ timeout: 12_000 });
    await finishFolderDraft('Spikes');
    const spikes = await named('Spikes');
    const folderWrites = await readFolderWriteAttempts(page, homeUrl, async () => {
      await drag(row(seeded[3].sessionId), spikes.testId, /A session stays with the project it runs in/i);
      assert.equal(await readAssignment(seeded[3].sessionId), undefined);
    });
    assert.deepEqual(folderWrites, []);
    console.log('PASS cross-Project pointer drop refused with no write and unchanged assignment');
  });
  let filingTargetId: string | undefined;
  let filingInstructionSessionId: string | undefined;
  const filingPrompt = 'File my last session under Release / Hotfixes. Use the connected Happier tools for this request. Leave the workspace files alone.';
  const fileWithUndo = async () => {
    const priorSessionId = sentSessionId;
    assert.ok(priorSessionId, 'The filing journey requires a Session created by the earlier Send');
    const target = { sessionId: priorSessionId };
    assert.match(target.sessionId, /^[\w-]+$/);
    filingTargetId = target.sessionId;
    await goHome();
    await row(target.sessionId).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await moveSession(target.sessionId, 'Release', release.record.folderId);
    assert.equal((await readAssignment(target.sessionId))?.folderId, release.record.folderId);
    await prepareFolderComposer(hotfix, 'Hotfixes');
    const filingSessionId = await sendFromFolder(filingPrompt, hotfix.record.folderId);
    filingInstructionSessionId = filingSessionId;
    assert.match(filingSessionId, /^[\w-]+$/);
    assert.notEqual(filingSessionId, target.sessionId);
    console.log('Exact-model OpenCode accepted the natural-language filing instruction');
    const result = page.getByTestId('session-section-move-result').filter({ visible: true }).first();
    const approval = page.getByTestId('action-confirmation-prompt-card').filter({ hasText: 'session.folder.set', visible: true }).first();
    const toolRows = page.getByTestId('tool-timeline-row').filter({ visible: true });
    const toolGroups = page.getByTestId('transcript-tool-calls-header').filter({ visible: true });
    const latestCollapsedGroup = toolGroups.and(page.locator('[aria-expanded="false"]')).last();
    const showMore = page.getByTestId('transcript-tool-calls-preview-more').filter({ visible: true }).last();
    try {
      await expect(page.getByText(filingPrompt, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
      await expect.poll(async () => {
        if (await result.isVisible()) return true;
        if (await approval.isVisible()) await approval.getByTestId('action-confirmation-approve').click();
        if ((await readAssignment(target.sessionId))?.folderId !== hotfix.record.folderId) return false;
        if (await latestCollapsedGroup.isVisible()) await latestCollapsedGroup.click();
        else if (await showMore.isVisible()) await showMore.click();
        for (const tool of (await toolRows.all()).reverse()) {
          if (await result.isVisible()) break;
          if (/action execute|folder|move|fil(e|ing)/i.test(await tool.innerText())) await tool.click();
        }
        return await result.isVisible();
      }, { timeout: 120_000 }).toBe(true);
    } catch (error) {
      console.log('Agent filing placement at timeout', (await readAssignment(target.sessionId))?.folderId === hotfix.record.folderId);
      console.log('Mounted route and tool controls', JSON.stringify({
        pathname: new URL(page.url()).pathname,
        toolRows: await toolRows.count(),
        toolGroups: await toolGroups.count(),
        sessionState: await page.locator('[data-testid^="session-route-"], [data-testid="session-root-unavailable"], [data-testid="session-encrypted-locked"]').filter({ visible: true }).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid'))),
      }));
      try {
        const history = await invokeCli(['session', 'history', filingSessionId, '--format', 'raw', '--json']);
        await writeFile(screenshotDirectory + '/filing-history.json', JSON.stringify(history), { mode: 0o600 });
        console.log('Saved the disposable diagnostic history in the private run directory');
      } catch (historyError) {
        console.log('Could not read diagnostic history', historyError instanceof Error ? historyError.name : 'unknown error');
      }
      throw error;
    }
    assert.match(await result.innerText(), /Hotfixes/);
    assert.equal((await readAssignment(target.sessionId))?.folderId, hotfix.record.folderId);
    console.log('PASS natural-language filing moved the prior Session to Hotfixes and displayed its typed receipt');
    await page.getByTestId('session-section-move-undo').filter({ visible: true }).first().click({ timeout: 20_000 });
    await expect.poll(async () => (await readAssignment(target.sessionId))?.folderId, { timeout: 20_000 }).toBe(release.record.folderId);
    const untouchedSessionId = filingInstructionSessionId ?? sentSessionId;
    if (untouchedSessionId) assert.equal((await readAssignment(untouchedSessionId))?.folderId, hotfix.record.folderId);
    console.log('PASS mounted Undo restored Release and preserved a separate authored Session in Hotfixes');
    await goHome();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await expect(row(target.sessionId).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    assert.equal((await readAssignment(target.sessionId))?.folderId, release.record.folderId);
    console.log('PASS Undo survived Home cold reload');
  };
  await checkpoint('natural-language filing or Undo', fileWithUndo);
  const coldTranscriptSessionId = sentSessionId;
  if (coldTranscriptSessionId) await checkpoint('Send-born Session cold transcript', async () => {
    await goHome();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await row(coldTranscriptSessionId).filter({ visible: true }).first().click({ timeout: 60_000 });
    await expect.poll(() => new URL(page.url()).pathname.split('/')[2], { timeout: 30_000 }).toBe(coldTranscriptSessionId);
    const firstInput = page.getByText(firstPrompt, { exact: true }).filter({ visible: true }).first();
    await expect(firstInput).toBeVisible({ timeout: 45_000 });
    console.log('PASS the cold-reopened Send-born transcript mounted its first input');
  });
  await page.goto(webUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });

  await checkpoint('Archive all subtree', async () => {
    const followUpsMenu = child.node.locator('[data-testid^="session-folder-menu-trigger-"]');
    await page.getByText('Follow-ups', { exact: true }).filter({ visible: true }).first().hover({ timeout: 60_000 });
    await followUpsMenu.click({ timeout: 15_000 });
    await page.getByText(/^(?:New|Add) folder$/).filter({ visible: true }).first().click({ timeout: 15_000 });
    await finishFolderDraft('Archive witness child');
    const archiveChild = await named('Archive witness child');
    assert.equal(archiveChild.record.parentFolderId, child.record.folderId);
    await fileCheckpointSessions([directArchive.sessionId], child.record.folderId);
    await fileCheckpointSessions([nestedArchive.sessionId], archiveChild.record.folderId);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
    await expect(row(directArchive.sessionId)).toBeVisible({ timeout: 60_000 });
    await expect(row(nestedArchive.sessionId)).toBeVisible({ timeout: 60_000 });
    await followUpsMenu.click({ timeout: 15_000 });
    await page.getByText('Archive all in folder', { exact: true }).filter({ visible: true }).first().click({ timeout: 15_000 });
    const archiveConfirmation = page.getByRole('dialog').last();
    const archiveBody = archiveConfirmation.getByTestId('modal-card-body');
    await expect(archiveBody.getByText('Archive 2 sessions in this folder and its subfolders?', { exact: true })).toBeVisible();
    await archiveConfirmation.getByRole('button', { name: 'Archive', exact: true }).click({ timeout: 15_000 });
    for (const [member, folderId] of [[directArchive, child.record.folderId], [nestedArchive, archiveChild.record.folderId]] as const) {
      await expect.poll(async () => (await fetchSessionV2(homeUrl, recovery.token, member.sessionId)).archivedAt,
        { timeout: 20_000 }).toBeGreaterThan(0);
      await expect(row(member.sessionId)).toBeHidden({ timeout: 15_000 });
      assert.equal((await readAssignment(member.sessionId))?.folderId, folderId);
    }
    const nearbySessionId = sentSessionId ?? seeded[2].sessionId;
    assert.equal((await fetchSessionV2(homeUrl, recovery.token, nearbySessionId)).archivedAt, null);
    console.log('PASS Archive all archived direct and nested Sessions, retained filing and left the nearby Session unarchived');
  });

  const authoredHotfixControl = filingInstructionSessionId ?? (sentSessionId === filingTargetId ? undefined : sentSessionId);
  const hotfixControlId = authoredHotfixControl ?? hotfixCount.sessionId;
  const deleteFixtureMissing: string[] = authoredHotfixControl ? [] : [hotfixControlId];
  for (const { sessionId } of seeded.slice(1, 3)) {
    if ((await readAssignment(sessionId))?.folderId !== hotfix.record.folderId) deleteFixtureMissing.push(sessionId);
  }
  if (deleteFixtureMissing.length) {
    await fileCheckpointSessions(deleteFixtureMissing, hotfix.record.folderId);
    console.log('Delete count prepared with the signed fixture writer after a failed move', deleteFixtureMissing.length);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
  }
  await hotfix.node.locator('[data-testid^="session-folder-menu-trigger-"]').click({ timeout: 30_000 });
  await page.getByText('Delete folder', { exact: true }).filter({ visible: true }).first().click({ timeout: 15_000 });
  const nestedConfirmation = page.getByRole('dialog').last();
  const nestedCopy = await nestedConfirmation.innerText({ timeout: 15_000 });
  console.log('Nested delete confirmation', JSON.stringify(nestedCopy));
  const targetInHotfixes = filingTargetId !== undefined
    && (await readAssignment(filingTargetId))?.folderId === hotfix.record.folderId;
  const { folderAssignments } = await fetchSessionOrganizationSnapshot({ baseUrl: homeUrl, token: recovery.token,
    request: { includeAllFolderAssignments: true } });
  const directHotfixSessions = folderAssignments.filter((entry) => (entry as { folderId: string }).folderId === hotfix.record.folderId)
    .map(entry => (entry as { sessionId: string }).sessionId);
  const intendedHotfixSessions = [seeded[1].sessionId, seeded[2].sessionId, hotfixControlId,
    ...(targetInHotfixes && filingTargetId ? [filingTargetId] : [])];
  assert.ok(intendedHotfixSessions.every(id => directHotfixSessions.includes(id)), 'All expected Hotfixes witnesses must be directly filed');
  console.log('Signed direct Hotfixes count', directHotfixSessions.length, 'explicit witnesses', intendedHotfixSessions.length);
  const expectedHotfixCount = directHotfixSessions.length;
  assert.ok(nestedCopy.includes(`Follow-ups and ${expectedHotfixCount} Sessions move up into Release`));
  assert.doesNotMatch(nestedCopy, /QA Move by (pointer|sheet)/i);
  await nestedConfirmation.getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 15_000 });
  await expect(nestedConfirmation).toBeHidden({ timeout: 15_000 });
  assert.equal((await named('Hotfixes')).record.parentFolderId, release.record.folderId);
  console.log(`PASS nested delete confirmation counted ${expectedHotfixCount} direct Sessions, named Follow-ups and cancelled without moving contents`);

  const rootCountWitness = !filingTargetId || targetInHotfixes
    ? rootCount : { sessionId: filingTargetId };
  await fileCheckpointSessions([seeded[0].sessionId, seeded[3].sessionId, rootCountWitness.sessionId], release.record.folderId);
  const archived = await invokeCli(['session', 'archive', seeded[3].sessionId, '--json']);
  assert.equal(archived.ok, true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
  await expect(release.node).toBeVisible({ timeout: 60_000 });
  await expect(row(seeded[3].sessionId)).toBeHidden({ timeout: 15_000 });
  assert.equal((await readAssignment(seeded[3].sessionId))?.folderId, release.record.folderId);
  await verifySettingsCheckpoint();
  await page.goto(webUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await expect(release.node).toBeVisible({ timeout: 60_000 });
  await releaseMenu.click({ timeout: 30_000 });
  await page.getByText('Remove section', { exact: true }).filter({ visible: true }).first().click({ timeout: 15_000 });
  const confirmation = page.getByRole('dialog').last();
  const copy = await confirmation.innerText({ timeout: 15_000 });
  assert.match(copy, /Hotfixes/);
  assert.match(copy, /3 Sessions return to their projects/);
  assert.match(copy, /become sections/i);
  assert.doesNotMatch(copy, /Legacy reporter|QA Other Project/i);
  await page.screenshot({ path: screenshotDirectory + '/section-delete-three-sessions.png', timeout: 12_000 });
  console.log('PASS delete confirmation', copy.split('\n').join(' | '));
  const removal = page.waitForResponse(response => response.request().method() === 'DELETE'
    && new URL(response.url()).pathname === `/v2/session-organization/folders/${release.record.folderId}`);
  await confirmation.getByRole('button', { name: 'Remove section', exact: true }).click({ timeout: 15_000 });
  assert.equal((await removal).status(), 200);
  await expect(release.node).toBeHidden({ timeout: 20_000 });
  await expect.poll(async () => (await named('Hotfixes')).record.parentFolderId, { timeout: 20_000 }).toBeNull();
  assert.equal((await readAssignment(rootCountWitness.sessionId))?.folderId ?? null, null);
  assert.equal((await readAssignment(seeded[0].sessionId))?.folderId ?? null, null);
  assert.equal((await readAssignment(seeded[3].sessionId))?.folderId ?? null, null);
  assert.equal((await readAssignment(hotfixControlId))?.folderId, hotfix.record.folderId);
  console.log('PASS delete counted and moved all 3 direct Sessions, including the archived Session outside the sidebar, and promoted Hotfixes');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 180_000 });
  await expect(hotfix.node).toBeVisible({ timeout: 60_000 });
  assert.equal((await readAssignment(seeded[2].sessionId))?.folderId, hotfix.record.folderId);
  console.log('PASS cold phone-width load preserved the Session filing');
  if (checkpointFailures.length) throw new AggregateError(checkpointFailures, 'Folders journey checkpoint failures');
}
