import * as React from 'react';
import type { Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildAccountChangeRowsSocketAuthV1 } from '@happier-dev/protocol/changes';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { teamDirectoryQueryKeyV1, type TeamsListInputV1 } from '@happier-dev/protocol/teams';
import type { ProjectSourcesUpdateInputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';

import { act, flushHookEffects, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { installSettingsViewCommonModuleMocks } from '../../settingsViewTestHelpers';
import { createAuthenticatedTestApp } from '../../../../../../server/sources/app/api/testkit/sqliteFastify';
import { startSocket } from '../../../../../../server/sources/app/api/socket';
import { eventRouter } from '../../../../../../server/sources/app/events/eventRouter';
import { changesRoutes } from '../../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { projectSourceRoutes } from '../../../../../../server/sources/app/api/routes/projects/projectSourceRoutes';
import { registerDeploymentRoutes } from '../../../../../../server/sources/app/api/routes/deployments/deploymentRoutes';
import { registerTeamRoutes } from '../../../../../../server/sources/app/teams/registerTeamRoutes';
import { getOrCreateServerIdentityId } from '../../../../../../server/sources/app/serverIdentity/serverIdentity';
import { createProjectSourceInTx } from '../../../../../../server/sources/app/projects/sources/projectSourceService';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../../../../server/sources/testkit/lightSqliteHarness';
import { db } from '../../../../../../server/sources/storage/db';
import { inTx } from '../../../../../../server/sources/storage/inTx';

const syncSockets = vi.hoisted(() => [] as Socket[]);
vi.mock('socket.io-client', async (importOriginal) => {
    const real = await importOriginal<typeof import('socket.io-client')>();
    const io = ((url: string, options: Parameters<typeof real.io>[1]) => {
        const socket = real.io(url, options);
        if (typeof socket.auth === 'object' && socket.auth.clientPurpose === 'sync') syncSockets.push(socket);
        return socket;
    }) as typeof real.io;
    return { ...real, io, default: io };
});
installSettingsViewCommonModuleMocks({ storage: 'real' });

const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
const { getTeamSnapshot, getTeamsDirectorySnapshot, getTeamSharedResourcesSummarySnapshot, resetTeamsSnapshotsForTests } =
    await import('@/sync/store/teams/teamsSnapshots');
const { observeTeamsDirectory, resetTeamsDirectoryEngineForTests } = await import('@/sync/engine/teams/teamsDirectoryEngine');
const { resetTeamActionClientForTests } = await import('@/sync/ops/teams/teamActionClient');
const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
const { createTeamAddress } = await import('@/sync/domains/teams/teamAddress');
const { sync } = await import('@/sync/syncEngine');
const { useProjectSources } = await import('@/components/projects/sources/useProjectSources');
const { TeamSharedKindScreen } = await import('./TeamSharedKindScreen');

function isRealHomeDomain(path: string): boolean {
    return path.startsWith('/v1/projects/') || path.startsWith('/v1/teams/') || path.startsWith('/v1/deployments')
        || path === '/v2/changes' || path === '/v2/cursor';
}

describe('Team Source save from the mounted App into a real Home', () => {
    let database: LightSqliteHarness;
    beforeAll(async () => {
        database = await createLightSqliteHarness({ tempDirPrefix: 'happier-mounted-team-source-', initAuth: true,
            env: { HAPPIER_FEATURE_TEAMS__ENABLED: '1', HAPPIER_SOCKET_ADAPTER: 'memory' } });
    }, 180_000);
    afterAll(async () => { await database?.close(); });

    it('applies rename, first Team Source and audience transfer without a wake-driven catalog read', async () => {
        await harness.reset();
        resetTeamsSnapshotsForTests();
        resetTeamsDirectoryEngineForTests();
        resetTeamActionClientForTests();
        syncSockets.length = 0;
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const makeTeam = (name: string) => db.team.create({ data: { name, memberships: { create: { accountId: owner.id, role: 'owner' } } } });
        const first = await makeTeam('First Team');
        const second = await makeTeam('Second Team');
        const serverIdentityId = await getOrCreateServerIdentityId();
        const created = await inTx(tx => createProjectSourceInTx(tx, owner.id, {
            serverId: serverIdentityId, name: 'Before editing', requestKey: crypto.randomUUID(), audience: [],
        }));
        if (!created.ok) throw new Error(created.error);
        const id = created.source.id;
        const token = await createAccountTokenForTests(owner.id, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const app = createAuthenticatedTestApp({ authentication: 'real' });
        projectSourceRoutes(app);
        changesRoutes(app);
        registerTeamRoutes(app);
        registerDeploymentRoutes(app);
        const stopSocket = startSocket(app);
        const requests: { method: string; path: string }[] = [];
        const fallbackHttp = harness.request;
        const nativeFetch = globalThis.fetch;
        let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
        let stopDirectory: (() => void) | undefined;
        try {
            const endpoint = await app.listen({ host: '127.0.0.1', port: 0 });
            await harness.addHome({ name: 'Observed Home', serverUrl: endpoint, serverIdentityId, accountId: owner.id,
                credentials: { token }, teamsEnabled: true, currentAccount: true });
            connection = await restoreServerAccountForTest({ serverUrl: endpoint, serverIdentityId, accountId: owner.id, credentials: { token },
                request: async (input, init) => {
                    const path = new URL(String(input)).pathname;
                    requests.push({ method: init?.method?.toUpperCase() ?? 'GET', path });
                    return isRealHomeDomain(path) ? nativeFetch(input, init) : fallbackHttp(input, init);
                },
            });
            const { serverId } = connection;
            await harness.selectHomes([serverId]);
            await sync.resumeSync('socket-reconnect');
            const lifetime = captureActiveServerAccountScopeLifetime();
            const firstAddress = createTeamAddress(serverId, first.id);
            const secondAddress = createTeamAddress(serverId, second.id);
            if (!lifetime?.isCurrent() || !firstAddress || !secondAddress) throw new Error('Expected the addressed Home');
            const listInput: TeamsListInputV1 = { v: 1, scope: 'member', archived: 'active' };
            stopDirectory = observeTeamsDirectory(lifetime.scope, listInput);
            const firstScreen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId={first.id} kind="projectSources" />);
            const secondScreen = await renderScreen(<TeamSharedKindScreen serverId={serverId} teamId={second.id} kind="projectSources" />);
            const editor = await renderHook(() => useProjectSources(lifetime.scope, { catalog: false, lifetime }));
            const { controller } = editor.getCurrent();
            await act(async () => { await controller.select(id); });
            const rowId = `team-shared-kind-row:${id}`;
            const assertVisible = (firstCount: number, secondCount: number) => {
                for (const [address, screen, count] of [[firstAddress, firstScreen, firstCount], [secondAddress, secondScreen, secondCount]] as const) {
                    expect(Boolean(screen.findHostByTestId(rowId))).toBe(count > 0);
                    expect(getTeamsDirectorySnapshot(lifetime.scope, teamDirectoryQueryKeyV1(listInput))?.data
                        ?.find(team => team.id === address.teamId)?.hasSetup).toBe(count > 0);
                    expect(getTeamSnapshot(lifetime.scope, address)?.data?.hasSetup).toBe(count > 0);
                    expect(getTeamSharedResourcesSummarySnapshot(lifetime.scope, address)?.data
                        ?.find(kind => kind.kind === 'projectSources')?.count).toBe(count);
                }
            };
            await waitForHomeGovernance(() => {
                assertVisible(0, 0);
                expect(editor.getCurrent().state.current?.revision).toBe(1);
                expect(syncSockets.some(socket => socket.connected)).toBe(true);
            });
            const selectedSocket = syncSockets.find(socket => socket.connected);
            expect(selectedSocket?.auth).toMatchObject(buildAccountChangeRowsSocketAuthV1(['account']));
            const detailPath = `/v1/projects/sources/${id}`;
            const grant = (teamId: string): ProjectSourcesUpdateInputV1['patch'] => ({
                audience: [{ principal: { kind: 'team', teamId }, level: 'view' }],
            });
            const save = async (label: string, patch: ProjectSourcesUpdateInputV1['patch'], revision: number,
                firstCount: number, secondCount: number, name: string, traffic?: 'cold-audience' | 'warm-audience') => {
                await flushHookEffects();
                const before = requests.length;
                await act(async () => { controller.edit(patch); await controller.save(); });
                await waitForHomeGovernance(() => {
                    assertVisible(firstCount, secondCount);
                    expect(editor.getCurrent().state.current).toMatchObject({ id, name, revision });
                    for (const [screen, count] of [[firstScreen, firstCount], [secondScreen, secondCount]] as const) {
                        if (count > 0) expect(screen.getTextContent()).toContain(name);
                    }
                });
                await flushHookEffects();
                const actual = requests.slice(before);
                console.info('Real Home Source save HTTP', label, JSON.stringify(actual));
                const currentness = { method: 'GET', path: '/v1/account/encryption/currentness' };
                const admissionAndSave = [
                    ...(traffic === 'cold-audience' ? [{ method: 'GET', path: AUTOMATION_ACTION_INDEX_HTTP_PATH_V1 }] : []),
                    currentness,
                    { method: 'PATCH', path: detailPath },
                ];
                expect.soft(actual.slice(0, admissionAndSave.length), label).toEqual(admissionAndSave);
                // The deployment owner prepares these two reads concurrently. Keep
                // both visible and require that no other post-save request is made.
                expect.soft(actual.slice(admissionAndSave.length).sort((a, b) => a.path.localeCompare(b.path)), label).toEqual(
                    traffic ? [
                        { method: 'GET', path: '/v1/deployments/environments' },
                        { method: 'GET', path: `/v1/projects/${id}/deployment-defaults` },
                    ] : [currentness],
                );
            };
            await save('first Team Source', grant(first.id), 2, 1, 0, 'Before editing', 'cold-audience');
            await save('rename', { name: 'Renamed in the editor' }, 3, 1, 0, 'Renamed in the editor');
            await save('audience transfer', grant(second.id), 4, 0, 1, 'Renamed in the editor', 'warm-audience');
            expect(await db.projectSource.findUniqueOrThrow({ where: { id }, select: { revision: true } })).toEqual({ revision: 4 });
        } finally {
            stopDirectory?.();
            standardCleanup();
            await connection?.dispose();
            await stopSocket();
            eventRouter.clearIo();
            await app.close();
            await harness.reset();
        }
    });
});
