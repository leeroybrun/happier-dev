import { SHARE_SHEET_HOST } from '@/components/sharing/shareSheetHost';
import * as React from 'react';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { decodeBase64 } from 'privacy-kit';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { serializePrivateLabelStoredV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { act, renderScreen } from '@/dev/testkit';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { getVitestNodeBuiltin } from '@/dev/vitestNodeBuiltins';
import { t } from '@/text';
import { ShareSheet } from '@happier-dev/plugin-ui/components';
import { createMachineShareAdapter } from './machineShareAdapter';
import { useSessionAccessDirectory } from '@/components/sessions/access/useSessionAccessDirectory';
import type { ShareSheetActions } from '@/components/sharing/shareSheetTypes';
import { useMachineShareController } from './useMachineShareController';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { machinesRoutes } from '../../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { sessionAccessSubjectKey } from '@/components/sessions/access/projectSessionAccessEditorSnapshot';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { registerTeamRoutes } from '../../../../../server/sources/app/teams/registerTeamRoutes';
import { TEAM_DIRECTORY_PAGE_LIMIT_DEFAULT_V1 } from '@happier-dev/protocol/teams/projections';
import { db } from '../../../../../server/sources/storage/db';
import { inTx } from '../../../../../server/sources/storage/inTx';
import { setEligibleMachineAccessGrantInTx } from '../../../../../server/sources/testkit/machineAccessGrant.testkit';
import { CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION } from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('@legendapp/list/react-native', async () => {
    const { createLegendListModuleMock } = await import('@/dev/testkit/mocks/legendList');
    return createLegendListModuleMock({ renderItems: true });
});
const review = vi.hoisted(() => ({ confirm: undefined as undefined | ((value: boolean) => void) }));
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { show: config => {
        if (config.chrome?.testID === 'actions.confirmation-review.modal' && typeof config.props?.onAnswer === 'function') {
            review.confirm = config.props.onAnswer;
        }
        return 'machine-review';
    } } }).module;
});

const { createRequire } = getVitestNodeBuiltin<typeof import('node:module')>('node:module');
const jsdomModule: unknown = createRequire(import.meta.url)('jsdom');
if (typeof jsdomModule !== 'object' || jsdomModule === null || !('JSDOM' in jsdomModule)
    || typeof jsdomModule.JSDOM !== 'function') throw new Error('Browser document SDK unavailable');
// Browser DOM is the external accessibility boundary; keep the actual announcer real.
const BrowserDocument = jsdomModule.JSDOM as new (html: string) => Readonly<{ window: Readonly<{ document: Document; close(): void }> }>;

describe('Machine sharing save result through the real route and SQLite', () => {
    let database: LightSqliteHarness;
    beforeAll(async () => {
        database = await createLightSqliteHarness({ tempDirPrefix: 'happier-machine-share-save-', initAuth: true,
            env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' } });
    }, 180_000);
    afterAll(async () => { if (database) await database.close(); });

    it.each(['current', 'earlier strict'] as const)('finds a Team from the second Home page in the share sheet on a %s Home', async version => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const teams = Array.from({ length: TEAM_DIRECTORY_PAGE_LIMIT_DEFAULT_V1 + 1 }, (_, index) => ({
            id: randomUUID(), name: index < TEAM_DIRECTORY_PAGE_LIMIT_DEFAULT_V1 ? `Ahead ${index}` : 'Yellow Horizon',
        }));
        await db.team.createMany({ data: teams });
        await db.teamMembership.createMany({ data: teams.map(({ id: teamId }) => ({
            teamId, accountId: owner.id, role: 'owner',
        })) });
        const app = createAuthenticatedTestApp();
        registerTeamRoutes(app, { ...process.env, HAPPIER_FEATURE_TEAMS__ENABLED: '1' });
        await app.ready();
        const matchAccountId = randomUUID();
        const browser = new BrowserDocument('<!doctype html><html><body></body></html>');
        vi.stubGlobal('document', browser.window.document);
        let releaseTeamSearch!: () => void;
        const delayedTeamSearch = new Promise<void>(resolve => { releaseTeamSearch = resolve; });
        let teamSearches = 0;
        let inventoryServed = false;
        const home = await serveActionHomes({ homes: [{ key: 'machine', serverUrl: 'https://machine-team-directory.test',
            accountId: owner.id, settings: { actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: {} } },
        }], route: async request => {
            if (request.path === '/v1/user/search') {
                const exact = request.url.searchParams.get('query') === 'Yellow Horizon';
                return Response.json({ users: exact ? [{ id: matchAccountId, firstName: 'Yellow', lastName: 'Horizon',
                    username: 'yellow', avatar: null, bio: null, status: 'none', publicKey: null }] : [], nextCursor: null });
            }
            if (request.path !== '/v1/teams/list') return undefined;
            const searched = request.body != null && Object.hasOwn(request.body, 'query');
            if (searched) {
                // Model the earlier Home's closed input at the network boundary.
                if (version === 'earlier strict') return Response.json({ error: 'invalid_team_input' }, { status: 400 });
                teamSearches += 1;
                await delayedTeamSearch;
            }
            const response = await app.inject({ method: request.method, url: request.path,
                headers: { 'x-test-user-id': request.accountId ?? '', 'x-happier-account-stored-content-protocol': String(CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION) },
                ...(request.body === undefined ? {} : { payload: request.body }) });
            if (!searched && response.statusCode === 200) inventoryServed = true;
            return new Response(response.body, { status: response.statusCode, headers: { 'Content-Type': 'application/json' } });
        } });
        try {
            const scope = { serverId: home.homes.machine!.id, accountId: owner.id };
            const added: PrincipalRefV1[] = [];
            const principalKinds = ['account', 'team'] as const;
            const noop = () => {};
            function Surface() {
                const [query, setQuery] = React.useState('');
                const directory = useSessionAccessDirectory({ scope, availability: 'available', contextTeams: [],
                    operations: {}, revision: 0, enabled: true, principalKinds });
                const actions: ShareSheetActions = { setQuery,
                    loadMore: directory.loadMore, retryDirectory: directory.retry, addPrincipal: ref => { added.push(ref); },
                    retryMutation: noop, setAccessLevel: noop, requestRemove: noop, confirmRemove: noop, cancelRemove: noop, explain: noop };
                return <ShareSheet host={SHARE_SHEET_HOST}
                    model={{ revision: 0, editable: true, stale: false, owner: null, grants: [], directory: { query, sections: directory.sections } }}
                    actions={actions} adapter={{ namespace: 'team-share', title: 'Share', composition: 'people', levels: { view: { label: 'View' } } }}
                    presentation="full" testID="team-share-editor" />;
            }
            const screen = await renderScreen(<Surface />);
            try {
                const target = `team-share-candidate-team:${teams.at(-1)!.id}`;
                const searchField = () => screen.find(node => node.props?.testID === 'team-share-search'
                    && typeof node.props.onFocus === 'function' && typeof node.props.onChangeText === 'function');
                await vi.waitFor(() => expect(inventoryServed).toBe(true));
                expect(screen.findByTestId(target)).toBeNull();
                await act(async () => { searchField().props.onChangeText('Yellow Horizon'); });
                const person = `team-share-candidate-account:${matchAccountId}`;
                await vi.waitFor(() => expect(screen.findByTestId(person)).not.toBeNull());
                if (version === 'current') {
                    await screen.pressByTestIdAsync('team-share-invite');
                    await vi.waitFor(() => expect(teamSearches).toBe(1));
                    expect(screen.findByTestId(person)).not.toBeNull();
                    expect(screen.findByTestId(target)).toBeNull();
                    expect(added).toEqual([]);
                    expect(browser.window.document.querySelector('[data-happier-live-region="true"]')?.textContent ?? '')
                        .not.toContain(t('shareSheet.noMatchingPeople', { query: 'Yellow Horizon' }));
                    await act(async () => { releaseTeamSearch(); });
                } else {
                    await vi.waitFor(() => expect(screen.findByTestId('team-share-browse:team')).not.toBeNull());
                    await screen.pressByTestIdAsync('team-share-invite');
                    await vi.waitFor(() => expect(screen.findByTestId(person)).not.toBeNull());
                    expect(added).toEqual([]);
                    const browse = screen.findByTestId('team-share-browse:team');
                    expect(browse).not.toBeNull();
                    await screen.pressByTestIdAsync('team-share-browse:team');
                    const more = 'team-share-editor:list:pagination:more';
                    await vi.waitFor(() => expect(screen.findByTestId(more)).not.toBeNull());
                    expect(screen.findByTestId(target)).toBeNull();
                    expect(screen.getTextContent()).not.toContain(t('common.noMatches'));
                    await screen.pressByTestIdAsync(more);
                }
                await vi.waitFor(() => expect(screen.findByTestId(target)).not.toBeNull());
                expect(added).toEqual([]);
                if (version === 'current') expect(teamSearches).toBe(1);
            } finally {
                await screen.unmount();
            }
        } finally {
            releaseTeamSearch();
            await home.dispose();
            await app.close();
            browser.window.close();
            vi.unstubAllGlobals();
        }
    });

    it.each(['account', 'group', 'team'] as const)('confirms and refreshes %s access, retains committed access on failure, and retries the exact intent', async kind => {
        review.confirm = undefined;
        const owner = await db.account.create({ data: { encryptionMode: 'plain', firstName: 'Alice' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain', firstName: 'Bob' } });
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: owner.id, installationId: randomUUID(),
            metadata: encodePlainMachineStoredContent({ host: 'workstation', platform: 'linux', happyCliVersion: 'test',
                homeDir: '/home/alice', happyHomeDir: '/home/alice/.happier' }),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER) } });
        let principal: PrincipalRefV1 = { kind: 'account', accountId: recipient.id };
        if (kind !== 'account') {
            const team = await db.team.create({ data: { name: 'QA Team' } });
            await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: 'owner' } });
            await db.teamMembership.create({ data: { teamId: team.id, accountId: recipient.id, role: 'member' } });
            if (kind === 'group') {
                const group = await db.teamGroup.create({ data: {
                    teamId: team.id,
                    name: serializePrivateLabelStoredV1({ content: { t: 'plain', v: 'QA Group' }, recipients: [] }),
                } });
                principal = { kind: 'group', teamId: team.id, groupId: group.id };
            } else {
                principal = { kind: 'team', teamId: team.id };
            }
        }
        const grantPrincipal = principal;
        await expect(inTx(tx => setEligibleMachineAccessGrantInTx(tx, {
            machineId: machine.id, actorAccountId: owner.id, principal: grantPrincipal, level: 'view',
        }))).resolves.toMatchObject({ kind: 'saved' });
        const { id: grantId } = await db.machineGrant.findFirstOrThrow({
            where: { machineId: machine.id, principalKind: grantPrincipal.kind },
        });
        const app = createAuthenticatedTestApp();
        machinesRoutes(app);
        await app.ready();
        const browser = new BrowserDocument('<!doctype html><html><body></body></html>');
        vi.stubGlobal('document', browser.window.document);
        const home = await serveActionHomes({ homes: [{ key: 'machine', serverUrl: 'https://machine-share-save.test', accountId: owner.id,
            settings: { actionsSettingsV1: { v: 1, actions: {}, approvalWaivedSurfaces: {} } },
        }], route: async request => {
            if (request.path !== `/v1/machines/${machine.id}/access`) return undefined;
            const response = await app.inject({ method: request.method, url: request.path,
                headers: { 'x-test-user-id': request.accountId ?? '', 'x-happier-account-stored-content-protocol': String(CURRENT_ACCOUNT_STORED_CONTENT_PROTOCOL_VERSION) },
                ...(request.body === undefined ? {} : { payload: request.body }) });
            return new Response(response.body, { status: response.statusCode, headers: { 'Content-Type': 'application/json' } });
        } });
        try {
            const scope = { serverId: home.homes.machine!.id, accountId: owner.id };
            let current: ReturnType<typeof useMachineShareController> | undefined;
            function Surface() {
                const controller = useMachineShareController({ machineId: machine.id, machineName: 'Devbox', scope });
                current = controller;
                return <ShareSheet host={SHARE_SHEET_HOST} model={controller.model} actions={controller.actions}
                    adapter={createMachineShareAdapter({ machineName: 'Devbox', online: true, controller })}
                    presentation="full" testID="machine-share-editor" />;
            }
            const screen = await renderScreen(<Surface />);
            const principalKey = sessionAccessSubjectKey(principal);
            const announcement = () => browser.window.document.querySelector('[data-happier-live-region="true"]')?.textContent;
            const grant = () => db.machineGrant.findUniqueOrThrow({ where: { id: grantId } });
            await vi.waitFor(() => expect(screen.findByTestId(`machine-share-grant-${principalKey}`)).not.toBeNull());
            await screen.pressByTestIdAsync(`machine-share-grant-${principalKey}`);
            await screen.pressByTestIdAsync(`machine-share-level:${principalKey}:admin`);
            await vi.waitFor(() => expect(review.confirm).toBeTypeOf('function'));
            expect(home.requests.filter(request => request.method === 'PUT')).toHaveLength(0);
            await act(async () => { review.confirm!(true); });
            await vi.waitFor(() => expect(announcement()).toBe(t('machines.sharing.saved')));
            expect(current?.model.grants[0]?.level.value).toBe('admin');
            expect(current?.model.grants[0]?.operation.kind).toBe('idle');
            expect((await grant()).accessLevel).toBe('admin');
            // A real storage failure after route admission rolls back the actual grant transaction.
            await db.$executeRawUnsafe("CREATE TRIGGER reject_machine_share_downgrade BEFORE UPDATE ON MachineGrant " +
                "WHEN NEW.accessLevel = 'view' BEGIN SELECT RAISE(ABORT, 'fixture-storage-failure'); END");
            await screen.pressByTestIdAsync(`machine-share-level:${principalKey}:view`);
            await vi.waitFor(() => expect(screen.findByTestId(`machine-share-retry:${principalKey}`)).not.toBeNull());
            const operation = current?.model.grants[0]?.operation;
            expect(operation).toMatchObject({ kind: 'error', error: { code: 'machine_access_request_failed' } });
            if (operation?.kind !== 'error') throw new Error('Failed grant write was not exposed');
            await vi.waitFor(() => expect(announcement()).toBe(operation.error.message));
            expect((await grant()).accessLevel).toBe('admin');
            expect(current?.response?.grants[0]?.level).toBe('admin');
            await db.$executeRawUnsafe('DROP TRIGGER reject_machine_share_downgrade');
            await screen.pressByTestIdAsync(`machine-share-retry:${principalKey}`);
            await vi.waitFor(() => expect(current?.response?.grants[0]?.level).toBe('view'));
            await vi.waitFor(() => expect(announcement()).toBe(t('machines.sharing.saved')));
            expect((await grant()).accessLevel).toBe('view');
            expect(home.requests.filter(request => request.method === 'PUT').map(request => request.body)).toEqual([
                { principal: grantPrincipal, level: 'admin' },
                { principal: grantPrincipal, level: 'view' },
                { principal: grantPrincipal, level: 'view' },
            ]);
            expect(screen.findByTestId(`machine-share-retry:${principalKey}`)).toBeNull();
            await screen.unmount();
        } finally {
            await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS reject_machine_share_downgrade');
            await home.dispose();
            await app.close();
            browser.window.close();
            vi.unstubAllGlobals();
        }
    });
});
