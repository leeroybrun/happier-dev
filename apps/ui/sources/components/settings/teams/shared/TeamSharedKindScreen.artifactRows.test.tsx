import * as React from 'react';
import type { Socket } from 'socket.io-client';
import { buildAccountChangeRowsSocketAuthV1, PushedAccountChangesPageV1Schema, type ChangeEntry } from '@happier-dev/protocol/changes';
import { TEAM_SHARED_RESOURCES_SUMMARY_ACTION_ID_V1 } from '@happier-dev/protocol/teams/actionIdsV1';
import { bindHomeDomainActionHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1, ProjectSourcesUpdateInputV1Schema, type ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { teamDirectoryQueryKeyV1, type TeamsListInputV1 } from '@happier-dev/protocol/teams';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT_BUNDLE_ARTIFACT_KIND_V2, REVIEW_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/artifactKindV1';

import {
  act,
  flushHookEffects,
  renderHook,
  renderScreen,
  standardCleanup,
  teamCapabilitiesFixture,
  teamSummaryFixture,
} from '@/dev/testkit';
import { createLegacyAccountEncryptionCurrentnessFixture, createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import {
  createHomeGovernanceHarness,
  installHomeGovernanceBoundaries,
  waitForHomeGovernance,
} from '@/dev/testkit/harness/homeGovernanceHarness';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';

import { installSettingsViewCommonModuleMocks } from '../../settingsViewTestHelpers';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('socket.io-client', async (importOriginal) =>
  (
    await import('@/dev/testkit/harness/serverAccountConnectionHarness')
  ).createSocketIoClientBoundary(importOriginal),
);
const push = vi.hoisted(() => vi.fn());
installSettingsViewCommonModuleMocks({
  storage: 'real',
  router: async () => ({
    useRouter: () => ({ push, back: vi.fn(), replace: vi.fn() }),
    useNavigation: () => ({ setOptions: vi.fn() }),
    useLocalSearchParams: () => ({}),
  }),
});

// The Home (its HTTP routes) is the boundary; the Team list, the Artifact and Review list owners stay real.
const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
installDisconnectedServerSocketBoundary();
const { getTeamSnapshot, getTeamsDirectorySnapshot, getTeamSharedResourcesSummarySnapshot, resetTeamsSnapshotsForTests } =
  await import('@/sync/store/teams/teamsSnapshots');
const { observeTeamsDirectory, resetTeamsDirectoryEngineForTests } =
  await import('@/sync/engine/teams/teamsDirectoryEngine');
const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
const { createTeamAddress } = await import('@/sync/domains/teams/teamAddress');
const { sync } = await import('@/sync/syncEngine');
const { useProjectSources } = await import('@/components/projects/sources/useProjectSources');
const { resetTeamActionClientForTests } =
  await import('@/sync/ops/teams/teamActionClient');
const { TeamSharedKindScreen } = await import('./TeamSharedKindScreen');
const { t } = await import('@/text');
const { formatShortRelativeTimeAt } = await import('@/utils/time/formatShortRelativeTime');

const NOW = Date.UTC(2026, 10, 21, 12);
const HOME_URL = 'https://shared-rows.example';
let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
const FIRST_PAGE_FILLERS = Array.from({ length: 49 }, (_, index) => `review-filler-${index}`);

async function addHome(options?: Readonly<{
  configureSocket: (socket: Socket) => void;
  readChanges: () => { changes: ChangeEntry[]; nextCursor: number; full: boolean };
}>): Promise<string> {
  const serverId = await harness.addHome({
    name: 'Home A',
    serverUrl: HOME_URL,
    accountId: 'account-ada',
    currentAccount: true,
    teamsEnabled: true,
  });
  harness.answer(serverId, '/v1/teams/get', {
    body: teamSummaryFixture({
      capabilities: teamCapabilitiesFixture({ viewRoster: true }),
    }),
  });
  if (options) {
    harness.answer(serverId, '/v2/cursor', { select: () => ({ body: {
      cursor: options.readChanges().nextCursor, changesFloor: 0,
    } }) });
    harness.answer(serverId, '/v2/changes', { select: (_input, request) => {
      const page = options.readChanges();
      const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
      return { body: { ...page, changes: page.changes.filter(change => change.cursor > after) } };
    } });
  }
  const home = harness.findByServerUrl(HOME_URL);
  if (!home?.token) throw new Error('Expected the Team Home credential');
  connection = await restoreServerAccountForTest({ serverUrl: HOME_URL, accountId: 'account-ada',
    credentials: { token: home.token }, request: harness.request, configureSocket: options?.configureSocket });
  installHomeGovernanceBoundaries(harness);
  await harness.selectHomes([serverId]);
  return serverId;
}

function answerArtifacts(
  serverId: string,
  header: Record<string, unknown>,
  id: string,
  continuation?: Readonly<{ id: string; title: string }>,
) {
  harness.answer(serverId, '/v1/artifacts', {
    select: (_input, request) => {
      const next = new URL(request.url).searchParams.has('cursor') ? continuation : undefined;
      const ids = next ? [next.id] : continuation ? [id, ...FIRST_PAGE_FILLERS] : [id];
      return {
        body: {
          items: ids.map(artifactId =>
            createPlainArtifactHttpFixture(
              {
                id: artifactId,
                title: null,
                header: { ...header, title: null },
                rawHeader: continuation ? { ...header, reviewId: artifactId, ...(next ? { title: next.title } : {}) } : header,
                isDecrypted: true,
                headerVersion: 1,
                bodyVersion: 1,
                seq: 1,
                createdAt: NOW - 2 * 60 * 60 * 1000,
                updatedAt: NOW,
              },
              'account-ada',
            )),
          hasUnclassified: false,
          coverage: { status: 'complete', unclassifiedCount: 0 },
        },
      };
    },
  });
}

beforeEach(async () => {
  push.mockClear();
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  resetTeamsSnapshotsForTests();
  resetTeamsDirectoryEngineForTests();
  resetTeamActionClientForTests();
  await harness.reset();
  await harness.selectHomes([]);
});
afterEach(async () => {
  standardCleanup();
  vi.useRealTimers();
  await connection?.dispose();
  connection = undefined;
});

describe('Team shared Artifact rows', () => {
  it('only presents known Skill bundles as Skills', async () => {
    const serverId = await addHome();
    const items = (['skills.skill_md_v1', 'bundle.generic_v1'] as const).map((bundleSchemaId, index) => {
      const title = index === 0 ? 'Release Skill' : 'General bundle';
      const rawHeader = { kind: PROMPT_BUNDLE_ARTIFACT_KIND_V2, bundleSchemaId, title };
      return createPlainArtifactHttpFixture({
        id: bundleSchemaId, title, header: rawHeader, rawHeader, isDecrypted: true,
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: NOW, updatedAt: NOW,
      }, 'account-ada');
    });
    harness.answer(serverId, '/v1/artifacts', {
      body: { items, hasUnclassified: false, coverage: { status: 'complete', unclassifiedCount: 0 } },
    });
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="skills" />);
    await waitForHomeGovernance(() => {
      expect(screen.findHostByTestId('team-shared-kind-row:skills.skill_md_v1')).toBeTruthy();
      expect(screen.findHostByTestId('team-shared-kind-row:bundle.generic_v1')).toBeFalsy();
    });
  });

  it('keeps the selected Home when opening a Team Project Source row', async () => {
    const serverId = await addHome();
    const id = 'source-on-two-homes';
    harness.answer(serverId, '/v1/projects/sources', {
      body: { ok: true, sources: [{ id, revision: 1, name: 'Selected Source',
        owner: { kind: 'team', teamId: 'team-1' }, audience: [], createdByAccountId: 'account-ada' }],
        coverage: { complete: true, nextCursor: null } },
    });
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="projectSources" />);
    const rowId = `team-shared-kind-row:${id}`;
    await waitForHomeGovernance(() => expect(screen.findHostByTestId(rowId)).toBeTruthy());
    await act(async () => { screen.findHostByTestId(rowId)!.props.onPress(); });
    const [href] = push.mock.calls[0]!;
    const destination = new URL(href, HOME_URL);
    expect(destination.pathname).toBe('/projects/sources');
    expect(destination.searchParams.get('source')).toBe(id);
    expect(destination.searchParams.get('serverId'), 'Team Source row carries its Home to the ordinary editor').toBe(serverId);
  });

  it('requests one existing Team-list page at a time and opens a Source from the next page', async () => {
    const serverId = await addHome();
    const rows = Array.from({ length: 51 }, (_, index) => ({
      id: `source-${index}`, revision: 1, name: `Source ${index}`,
      owner: { kind: 'team', teamId: 'team-1' }, audience: [], createdByAccountId: 'account-ada',
    }));
    const path = '/v1/projects/sources';
    const requests: { limit: string | null; cursor: string | null; team: string | null }[] = [];
    harness.answer(serverId, path, {
      select: (_input, request) => {
        const query = new URL(request.url).searchParams;
        const cursor = query.get('cursor');
        const limit = query.get('limit');
        requests.push({ limit, cursor, team: query.get('sharedWithTeamId') });
        const start = cursor === null ? 0 : rows.findIndex(row => row.id === cursor) + 1;
        const sources = rows.slice(start, start + (limit === null ? rows.length : Number(limit)));
        const complete = start + sources.length === rows.length;
        return { body: { ok: true, sources, coverage: { complete, nextCursor: complete ? null : sources.at(-1)?.id } } };
      },
    });
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="projectSources" />);
    await waitForHomeGovernance(() => expect(screen.findHostByTestId('team-shared-kind-row:source-0')).toBeTruthy());
    expect(requests, 'initial open fetches only the first Team-list page').toEqual([
      { limit: '50', cursor: null, team: 'team-1' },
    ]);
    expect(screen.findHostByTestId('team-shared-kind-row:source-50')).toBeFalsy();

    await screen.pressByTestIdAsync('team-shared-kind-more');
    await waitForHomeGovernance(() => expect(screen.findHostByTestId('team-shared-kind-row:source-50')).toBeTruthy());
    expect(requests).toEqual([
      { limit: '50', cursor: null, team: 'team-1' },
      { limit: '50', cursor: 'source-49', team: 'team-1' },
    ]);
    expect(screen.findHostByTestId('team-shared-kind-row:source-0')).toBeTruthy();
    expect(screen.findHostByTestId('team-shared-kind-more')).toBeFalsy();
    await screen.pressByTestIdAsync('team-shared-kind-row:source-50');
    const destination = new URL(push.mock.calls[0]![0], HOME_URL);
    expect(destination.searchParams.get('source')).toBe('source-50');
    expect(destination.searchParams.get('serverId')).toBe(serverId);
  });

  it.each(['rename', 'firstTeamSource', 'audience', 'renameWithGap'] as const)('measures a committed Source save and its Home wake: %s', async operation => {
    let socket: Socket | undefined;
    let nextCursor = 0;
    let rows: ChangeEntry[] = [];
    const readChanges = () => ({ changes: rows, nextCursor, full: false });
    const serverId = await addHome({ readChanges, configureSocket: candidate => {
      configureConnectedServerSocketBoundary(candidate);
      socket = candidate;
    } });
    await sync.resumeSync('socket-reconnect');
    const teamId = 'team-1';
    const listPath = '/v1/projects/sources';
    const id = 'source-saved-in-team';
    const detailPath = `${listPath}/${id}`;
    const summary = bindHomeDomainActionHttpRequestV1(TEAM_SHARED_RESOURCES_SUMMARY_ACTION_ID_V1, { v: 1, teamId });
    const teamListPath = '/v1/teams/list';
    const teamDetailPath = '/v1/teams/get';
    const paths = [listPath, detailPath, teamListPath, teamDetailPath, summary.path];
    const requests = () => harness.requests.flatMap(request => {
      const path = new URL(request.path, HOME_URL).pathname;
      return [...paths, '/v2/changes'].includes(path) ? [{ method: request.method, path }] : [];
    });
    let row: ProjectSourceV1 = { id, revision: 1, name: 'Before rename',
      owner: operation === 'firstTeamSource' ? { kind: 'account', accountId: 'account-ada' } : { kind: 'team', teamId },
      audience: [], createdByAccountId: 'account-ada' };
    const rename = operation === 'rename' || operation === 'renameWithGap';
    const gap = operation === 'renameWithGap';
    const patch = rename ? { name: 'After rename' } : {
      audience: [{ principal: { kind: 'team' as const, teamId: operation === 'firstTeamSource' ? teamId : 'team-elsewhere' }, level: 'view' as const }],
    };
    const isInTeam = () => (row.owner.kind === 'team' && row.owner.teamId === teamId)
      || row.audience.some(({ principal }) => principal.kind === 'team' && principal.teamId === teamId);
    const team = () => teamSummaryFixture({ id: teamId, hasSetup: isInTeam(), capabilities: teamCapabilitiesFixture({ viewRoster: true }) });
    harness.answer(serverId, teamListPath, { select: () => ({ body: { items: [team()], nextCursor: null } }) });
    harness.answer(serverId, teamDetailPath, { select: () => ({ body: team() }) });
    harness.answer(serverId, summary.path, { select: () => ({ body: { teamId,
      kinds: [{ kind: 'projectSources', status: 'available', count: Number(isInTeam()) }] } }) });
    harness.answer(serverId, listPath, { select: (_input, request) => ({ body: { ok: true,
      sources: !new URL(request.url).searchParams.has('sharedWithTeamId') || isInTeam() ? [row] : [],
      coverage: { complete: true, nextCursor: null } } }) });
    harness.answer(serverId, detailPath, { select: () => ({ body: { ok: true, source: row, canManage: true } }) });
    harness.answer(serverId, `PATCH ${detailPath}`, {
      select: (input) => {
        const update = ProjectSourcesUpdateInputV1Schema.parse(input);
        expect(update).toMatchObject({ serverId, sourceId: id, expectedRevision: row.revision, patch });
        row = { ...row, revision: 2, name: update.patch.name ?? row.name, audience: update.patch.audience ?? row.audience };
        return { body: { ok: true, source: row, canManage: true } };
      },
    });
    const lifetime = captureActiveServerAccountScopeLifetime();
    const address = createTeamAddress(serverId, teamId);
    if (!lifetime?.isCurrent() || !address) throw new Error('Expected the addressed Team Account');
    const listInput: TeamsListInputV1 = { v: 1, scope: 'member', archived: 'active' };
    const releaseDirectory = observeTeamsDirectory(lifetime.scope, listInput);
    const readDirectoryTeam = () => getTeamsDirectorySnapshot(lifetime.scope, teamDirectoryQueryKeyV1(listInput))?.data?.[0];
    const readTeam = () => getTeamSnapshot(lifetime.scope, address)?.data;
    const readSourceCount = () => getTeamSharedResourcesSummarySnapshot(lifetime.scope, address)?.data
      ?.find(kind => kind.kind === 'projectSources')?.count;
    try {
      const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId={teamId} kind="projectSources" />);
      const editor = await renderHook(() => useProjectSources(lifetime.scope, { catalog: false, lifetime }));
      const { controller } = editor.getCurrent();
      await act(async () => { await controller.select(id); });
      await waitForHomeGovernance(() => {
        expect(Boolean(screen.findHostByTestId(`team-shared-kind-row:${id}`))).toBe(isInTeam());
        expect(readDirectoryTeam()?.hasSetup).toBe(isInTeam());
        expect(readTeam()?.hasSetup).toBe(isInTeam());
        expect(readSourceCount()).toBe(Number(isInTeam()));
        expect(editor.getCurrent().state.current?.revision).toBe(1);
        expect(new Set(requests().map(request => request.path).filter(path => path !== '/v2/changes'))).toEqual(new Set(paths));
      });
      const beforeSave = requests().length;
      await act(async () => {
        controller.edit(patch);
        await controller.save();
      });
      expect(editor.getCurrent().state.current).toMatchObject({ revision: 2, ...patch });
      const sourceChange = rename
        ? { kind: 'metadata', source: { id, revision: row.revision, name: row.name } }
        : { kind: 'catalog', source: row, canManage: true,
          teams: [{ teamId, count: 1, sharedWithTeamScope: 'team' }] };
      nextCursor = gap ? 2 : 1;
      const sourceRow: ChangeEntry = { cursor: nextCursor, kind: 'account', entityId: PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1,
        changedAt: NOW, hint: { projectSourceChange: sourceChange } };
      rows = gap ? [{ cursor: 1, kind: 'kv', entityId: 'self', changedAt: NOW, hint: { keys: [] } }, sourceRow] : [sourceRow];
      const update = { id: 'source-save', seq: nextCursor, createdAt: NOW, body: {
        t: 'account-change', changeKinds: ['account'], entityIds: [
          PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1,
          `${PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1}:row:${'a'.repeat(64)}`,
        ],
        rows: PushedAccountChangesPageV1Schema.parse({ v: 1, after: 0, page: { changes: [sourceRow], nextCursor, full: false } }),
      } };
      const connected = socket;
      if (!connected) throw new Error('Expected the Home socket');
      await act(async () => {
        for (const listener of connected.listenersAny()) listener('update', update);
        for (const listener of connected.listeners('update')) listener(update);
      });
      await waitForHomeGovernance(() => {
        expect(screen.findHostByTestId(`team-shared-kind-row:${id}`)).toBeTruthy();
        expect(readDirectoryTeam()?.hasSetup).toBe(true);
        expect(readTeam()?.hasSetup).toBe(true);
        expect(readSourceCount()).toBe(1);
        expect(screen.getTextContent()).toContain(row.name);
        expect((sync as unknown as { changesCursor: string | null }).changesCursor).toBe(String(nextCursor));
      });
      await flushHookEffects();
      const afterSave = requests().slice(beforeSave);
      console.info('Mounted Team Source save and wake HTTP', operation, JSON.stringify(afterSave));
      expect(afterSave.filter(request => request.method === 'PATCH')).toEqual([{ method: 'PATCH', path: detailPath }]);
      const recovery = gap ? [{ method: 'GET', path: '/v2/changes' }] : [];
      expect(afterSave).toEqual([{ method: 'PATCH', path: detailPath }, ...recovery]);
    } finally { releaseDirectory(); }
  });

  it('renders a qualified Source wake on a second Home without reloading either catalog', async () => {
    vi.stubEnv('EXPO_PUBLIC_HAPPY_MULTI_SERVER_CONCURRENT', '1');
    const focused = await addHome();
    const secondUrl = 'https://other-shared-rows.example';
    const secondary = await harness.addHome({ name: 'Home B', serverUrl: secondUrl, accountId: 'account-lin',
      currentAccount: true, teamsEnabled: true, active: false });
    const home = harness.findByServerUrl(secondUrl);
    if (!home?.token) throw new Error('Expected the credential for Home B');
    let secondarySocket: Socket | undefined;
    const socketBoundary = installDisconnectedServerSocketBoundary(candidate => {
      configureConnectedServerSocketBoundary(candidate);
      secondarySocket = candidate;
    }, { serverUrl: secondUrl, token: home.token });
    const { startConcurrentSessionCacheSync, stopConcurrentSessionCacheSync } = await import('@/sync/runtime/orchestration/concurrentSessionCache');
    const id = 'same-source-id';
    const teamId = 'team-1';
    const path = '/v1/projects/sources';
    const focusedRow: ProjectSourceV1 = { id, name: 'Focused Home Source', revision: 1,
      owner: { kind: 'team', teamId }, createdByAccountId: 'account-ada', audience: [] };
    let namedRow: ProjectSourceV1 = { ...focusedRow, name: 'Secondary Home Source', createdByAccountId: 'account-lin' };
    const summaryPath = bindHomeDomainActionHttpRequestV1(TEAM_SHARED_RESOURCES_SUMMARY_ACTION_ID_V1, { v: 1, teamId }).path;
    for (const [serverId, row] of [[focused, () => focusedRow], [secondary, () => namedRow]] as const) {
      harness.answer(serverId, '/v1/teams/get', { body: teamSummaryFixture({ id: teamId, hasSetup: true }) });
      harness.answer(serverId, summaryPath, { body: { teamId, kinds: [{ kind: 'projectSources', status: 'available', count: 1 }] } });
      harness.answer(serverId, path, { select: () => ({ body: { ok: true, sources: [row()], coverage: { complete: true, nextCursor: null } } }) });
    }
    try {
      await harness.selectHomes([focused, secondary]);
      startConcurrentSessionCacheSync();
      const activeScreen = await renderScreen(<TeamSharedKindScreen serverId={focused} teamId={teamId} kind="projectSources" />);
      const namedScreen = await renderScreen(<TeamSharedKindScreen serverId={secondary} teamId={teamId} kind="projectSources" />);
      await waitForHomeGovernance(() => {
        expect(activeScreen.getTextContent()).toContain(focusedRow.name);
        expect(namedScreen.getTextContent()).toContain(namedRow.name);
        expect(secondarySocket?.connected).toBe(true);
      });
      expect(captureActiveServerAccountScopeLifetime()?.scope).toEqual({ serverId: focused, accountId: 'account-ada' });
      const reads = () => harness.requests.filter(request => [path, '/v1/teams/get', summaryPath, '/v2/changes'].includes(new URL(request.path, HOME_URL).pathname));
      const before = reads().length;
      namedRow = { ...namedRow, name: 'Renamed on Home B', revision: 2 };
      const sourceRow: ChangeEntry = { cursor: 9, kind: 'account', entityId: PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1,
        changedAt: NOW, hint: { projectSourceChange: { kind: 'metadata', source: { id, name: namedRow.name, revision: namedRow.revision } } } };
      const socket = secondarySocket;
      if (!socket) throw new Error('Expected Home B to connect');
      const update = { id: 'secondary-source-rename', seq: 9, createdAt: NOW, body: {
        t: 'account-change', changeKinds: ['account'],
        entityIds: [PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1, `${PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1}:row:${'b'.repeat(64)}`],
        rows: PushedAccountChangesPageV1Schema.parse({ v: 1, after: 8, page: { changes: [sourceRow], nextCursor: 9, full: false } }),
      } };
      await act(async () => {
        for (const listener of socket.listenersAny()) listener('update', update);
        for (const listener of socket.listeners('update')) listener(update);
      });
      await waitForHomeGovernance(() => expect(namedScreen.getTextContent()).toContain(namedRow.name));
      await flushHookEffects();
      expect(activeScreen.getTextContent()).toContain(focusedRow.name);
      expect(activeScreen.getTextContent()).not.toContain(namedRow.name);
      expect(reads().slice(before).map(request => ({ serverId: request.serverId, method: request.method, path: request.path }))).toEqual([]);
      expect(socket.auth).toMatchObject(buildAccountChangeRowsSocketAuthV1(['account']));
    } finally {
      stopConcurrentSessionCacheSync();
      socketBoundary.dispose();
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ['projectDocuments', { kind: 'markdown', title: 'Selected notes' }],
    ['prompts', { kind: PROMPT_BUNDLE_ARTIFACT_KIND_V2, bundleSchemaId: 'bundle.generic_v1', title: 'Selected prompt' }],
    ['reviews', { kind: REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId: 'on-two-homes', title: 'Selected review' }],
    ['otherArtifacts', { kind: 'markdown', title: 'Another shared document' }],
  ] as const)('opens a %s row with the selected Home', async (kind, header) => {
    const serverId = await addHome();
    const id = 'on-two-homes';
    answerArtifacts(serverId, header, id);
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind={kind} />);
    const rowId = `team-shared-kind-row:${id}`;
    await waitForHomeGovernance(() => expect(screen.findHostByTestId(rowId)).toBeTruthy());
    await screen.pressByTestIdAsync(rowId);
    const [href] = push.mock.calls[0]!;
    const destination = new URL(href, HOME_URL);
    expect(destination.pathname).toBe(`/artifacts/${id}`);
    expect(destination.searchParams.get('serverId')).toBe(serverId);
  });

  it.each([
    ['e2ee', { title: 'artifacts.browser.locked.title', hint: 'artifacts.browser.locked.hint' }],
    ['plain', { title: 'artifacts.browser.locked.plainTitle', hint: 'artifacts.browser.locked.plainHint' }],
  ] as const)('says why a reader whose Account is %s can\'t open a locked item, on its own kind\'s list, and never as Untitled', async (mode, says) => {
    const serverId = await addHome();
    harness.answer(serverId, '/v1/account/encryption', { body: { mode, updatedAt: 0 } });
    harness.answer(serverId, '/v1/account/encryption/currentness', { body: mode === 'plain' ? createPlainAccountEncryptionCurrentnessFixture()
      : createLegacyAccountEncryptionCurrentnessFixture({ secret: new Uint8Array(32).fill(7) }) });
    // The connected Home told its first mode already; it announces a change like this.
    (await import('@/sync/api/account/apiAccountEncryptionMode')).invalidateAccountEncryptionModeCache({ serverId });
    const locked = { id: 'locked-role', kind: 'other', kindHint: 'role.v1', ownerAccountId: 'manager', access: 'view', encryptionMode: 'e2ee',
      publicAudience: 'retained', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: NOW, updatedAt: NOW, sharedWithTeamScope: 'team',
      availability: { kind: 'locked', reason: 'encryption_material_unavailable' } };
    harness.answer(serverId, '/v1/artifacts', { body: { items: [locked], nextCursor: null, hasUnclassified: false,
      coverage: { status: 'complete', unclassifiedCount: 0 } } });
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="roles" />);
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t(says.title)));
    expect(screen.getTextContent()).toContain(t(says.hint));
    expect(screen.getTextContent()).not.toContain(t('teams.overview.shared.untitled'));
    const files = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="otherArtifacts" />);
    await waitForHomeGovernance(() => expect(files.findHostByTestId('team-shared-kind-empty')).toBeTruthy());
  });

  it('names a shared workflow by its authored title', async () => {
    const serverId = await addHome();
    answerArtifacts(
      serverId,
      {
        kind: 'workflow-definition.v1',
        definitionId: 'wf-1',
        revision: 1,
        metadata: { title: 'Repository correctness Hunt' },
      },
      'wf-1',
    );
    const screen = await renderScreen(
      <TeamSharedKindScreen
        serverId={serverId}
        teamId="team-1"
        kind="workflows"
      />,
    );
    await waitForHomeGovernance(() =>
      expect(screen.getTextContent()).toContain('Repository correctness Hunt'),
    );
    expect(screen.getTextContent()).not.toContain(
      t('teams.overview.shared.untitled'),
    );
    expect(harness.requestsFor('/v1/reviews/list')).toEqual([]);
  });

  it.each([['phone', 390], ['desktop', 1440]] as const)('a failed shared Review keeps one meta line, status then when, on a %s', async (_label, width) => {
    const { Dimensions } = await import('react-native');
    vi.spyOn(Dimensions, 'get').mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
    const serverId = await addHome();
    const reviewId = 'review-failed';
    const createdAt = NOW - 26 * 60 * 60 * 1000;
    answerArtifacts(serverId, { kind: REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId, title: 'Selected proposals' }, reviewId);
    harness.answer(serverId, 'POST /v1/reviews/list', {
      body: {
        items: [{
          reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
          state: 'failed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt, updatedAt: NOW,
          counts: { total: 0, needsDecision: 0 },
          needsYou: { reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false, requestedVerdict: false,
            pendingDecisions: false, canSubmitVerdict: false },
        }],
        cursor: null,
      },
    });
    const screen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId="team-1" kind="reviews" />);
    const failed = t('reviewWalkthrough.collection.stateFailed');
    await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(failed));
    const age = formatShortRelativeTimeAt(NOW - 2 * 60 * 60 * 1000, NOW);
    const row = screen.findHostByTestId(`team-shared-kind-row:${reviewId}`)!;
    const texts = row.findAll((node) => typeof node.type === 'string' && typeof node.props.children === 'string')
      .map((node) => node.props.children as string);
    if (width === 390) {
      // DESIGN.md "One meta line": the status leads, then when; the age is not a second line of its own.
      expect(texts).toContain(`${failed} · ${age}`);
      expect(texts).not.toContain(age);
    } else {
      // Wide, the age stands in the row's right-aligned meta column and the status line says only the status.
      expect(texts).toContain(failed);
      expect(texts).toContain(age);
    }
  });

  it('reads Review facts for the exact Artifact page, including later pages', async () => {
    const serverId = await addHome();
    const reviewId = 'review-1';
    answerArtifacts(
      serverId,
      {
        kind: REVIEW_ARTIFACT_KIND_V1,
        v: 1,
        reviewId,
        title: 'Relay handshake',
      },
      reviewId,
      { id: 'review-2', title: 'Queue repair' },
    );
    harness.answer(serverId, 'POST /v1/reviews/list', {
      select: (input) => {
        const ids = (input as { reviewIds?: readonly string[] }).reviewIds;
        const selected = ids?.includes('review-2') ? 'review-2' : reviewId;
        const count = selected === reviewId ? 2 : 3;
        return {
          body: {
            items: [{
              reviewId: selected,
              projectSourceId: null,
              workflowId: null,
              subjectKind: 'repository',
              sourceKind: 'direct',
              state: 'completed',
              currentRoundOrdinal: 1,
              startedAt: 1,
              finishedAt: 2,
              createdAt: NOW - 2 * 60 * 60 * 1000,
              updatedAt: NOW,
              counts: { total: 3, needsDecision: count },
              needsYou: {
                reviewId: selected,
                roundOrdinal: 1,
                reason: 'review_needs_you',
                needsYou: true,
                requestedVerdict: false,
                pendingDecisions: true,
                canSubmitVerdict: false,
              },
            }],
            cursor: null,
          },
        };
      },
    });
    const screen = await renderScreen(
      <TeamSharedKindScreen
        serverId={serverId}
        teamId="team-1"
        kind="reviews"
      />,
    );
    await waitForHomeGovernance(() =>
      expect(screen.getTextContent()).toContain('Relay handshake'),
    );
    await waitForHomeGovernance(() =>
      expect(screen.getTextContent()).toContain(
        t('reviewWalkthrough.detail.glanceToDecide', { count: 2 }),
      ),
    );
    expect(screen.getTextContent()).toContain(formatShortRelativeTimeAt(NOW - 2 * 60 * 60 * 1000, NOW));
    await screen.pressByTestIdAsync('team-shared-kind-more');
    await waitForHomeGovernance(() => {
      expect(screen.getTextContent()).toContain('Queue repair');
      expect(screen.getTextContent()).toContain(t('reviewWalkthrough.detail.glanceToDecide', { count: 3 }));
    });
    expect(harness.requestsFor('/v1/reviews/list').map((request) => request.input))
      .toEqual([
        expect.objectContaining({ reviewIds: [reviewId, ...FIRST_PAGE_FILLERS] }),
        expect.objectContaining({ reviewIds: ['review-2'] }),
      ]);
  });
});
