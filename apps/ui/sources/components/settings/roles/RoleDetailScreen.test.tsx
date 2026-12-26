import * as React from 'react';
import { act, type ReactTestInstance } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { isApprovalArtifactKindV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { ArtifactOwnerV1Schema } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { renderSessionRoleBlockV1 } from '@happier-dev/protocol/prompts/roles/renderSessionRoleBlockV1';
import { RoleArtifactV1Schema, type RoleArtifactV1 } from '@happier-dev/protocol/prompts/roles/roleArtifactV1';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { ROLE_ACTION_IDS_V1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { RoleActionOutputSchemasV1 } from '@happier-dev/protocol/prompts/roles/roleActionsV1';
import { RoleOverrideRecordV1Schema } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { PluginProjectionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { RPC_METHODS, RPC_ERROR_CODES } from '@happier-dev/protocol/rpc';

import { createDeferred, createMachineFixture, renderHook, renderScreen, renderInCollectionLayout, standardCleanup, teamCapabilitiesFixture, teamSummaryFixture } from '@/dev/testkit';
import { List } from '@happier-dev/plugin-ui/components';
import { SelectionActionBar } from '@/components/ui/selection/SelectionActionBar';
import { formatTriggerSetSummary } from '@/components/workflows/triggers/formatTriggerSummary';
import { createPlainMachineReadHttpResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { installDisconnectedServerSocketBoundary, configureConnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createPromptLibraryCatalogBoundary } from '@/dev/testkit/harness/promptLibraryCatalogBoundary';
import { createArtifactListHttpResponse, projectArtifactBoundaryReadRow } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createLockedArtifactHttpHandler } from '@/dev/testkit/harness/lockedArtifactBoundary';
import { createSecretSettingsTestHarness } from '@/components/settings/secrets/secretSettingsTestHarness';
import { loadVitestModuleForNodeRequire } from '@/dev/vitestRnShim';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
vi.mock('react-native', async () => {
    const { createCapturingSectionListMock } = await import('@/dev/testkit/mocks/virtualizedList');
    // Materializing native virtualized cells is a platform boundary; selection and Actions stay real.
    return (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
        SectionList: createCapturingSectionListMock().module.SectionList,
    });
});
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ confirmResult: true }).module);
vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).createTextModuleMock({
    translate: (key, params) => params?.count === undefined ? key : `${key}(count=${params.count})`,
}));

const pluginRoleId = 'plugin:example/scout';
const ownRole = RoleArtifactV1Schema.parse({ name: 'UI builder', instructions: roleInstructionsFromTextV1('Build interfaces and their copy.'),
    runsAs: { kind: 'session' }, workspaceWrites: 'allow', secondOpinion: 'off', enabled: true });
const pluginProjection = PluginProjectionV2Schema.parse({ v: 2, generation: 1, agentsById: {},
    installedPackagesById: { example: { id: 'example', displayName: 'Roles plugin', version: '1.0.0', enabled: true,
        source: { kind: 'path', locator: '/plugins/example' }, occurrenceId: 'roles-plugin-occurrence' } },
    familiesById: { roles: { family: 'roles', entriesById: {
        'example/scout': { id: 'example/scout', pluginId: 'example', definition: { id: 'scout', ...ownRole } },
    } } },
});
// Daemon projection is an external Socket RPC response. Catalog selection and plugin admission stay real.
installDisconnectedServerSocketBoundary(socket => {
    configureConnectedServerSocketBoundary(socket);
    socket.emitWithAck = vi.fn(async (event: string, payload?: unknown) => {
        if (event !== SOCKET_RPC_EVENTS.CALL) return {};
        if (payload && typeof payload === 'object' && 'method' in payload && typeof payload.method === 'string'
            && payload.method.endsWith(`:${RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE}`)) {
            return { ok: true, result: { protocolVersion: 1, projection: pluginProjection } };
        }
        return { ok: false, error: 'RPC method not found', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
    });
});

const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { RoleDetailScreen } = await import('./RoleDetailScreen');
const { RoleCollectionRail } = await import('./RoleCollectionRail');
const { RoleSettingsIndex } = await import('./RoleSettingsIndex');
const { router } = await import('expo-router');
const { Modal } = await import('@/modal');
const { invalidateRoleCatalog, useRoleCatalog } = await import('@/components/roles/catalog/useRoleCatalog');
const { roleActions } = await import('@/sync/ops/roles/roleActions');
const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
const { storage } = await import('@/sync/domains/state/storageStore');
const { settingsParse } = await import('@/sync/domains/settings/settings');
const { clearActiveUnsavedChangesGuard } = await import('@/utils/navigation/runGuardedNavigation');
const execute = createFrontDoorActionExecute();
let home: Awaited<ReturnType<typeof createSecretSettingsTestHarness>>;
let catalog: ReturnType<typeof createPromptLibraryCatalogBoundary>;
let roleId: string;
let initialState = storage.getState();
let disposeExecutor: (() => void) | undefined;
let roleListReads = 0;
let lockedRole: ReturnType<typeof createLockedArtifactHttpHandler> | null = null;
const teamOwner = { kind: 'team', teamId: 'release-team' } as const;

async function createRole(role: RoleArtifactV1 = ownRole): Promise<string> {
    const result = await roleActions.create(role);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.error);
    return RoleActionOutputSchemasV1['roles.create'].parse(result.result).roleId;
}
function storedRole(id = roleId): RoleArtifactV1 {
    return RoleArtifactV1Schema.parse(JSON.parse(home.artifacts.readPlainBody(id)!));
}
function overrides() { return RoleOverrideRecordV1Schema.parse(catalog.read('role-overrides').value).overrides; }
async function saveRole(patch: Partial<RoleArtifactV1>, id = roleId) {
    const row = home.artifacts.read(id)!;
    expect(await roleActions.update(id, { ...storedRole(id), ...patch }, {
        headerVersion: row.headerVersion, bodyVersion: row.bodyVersion!,
    })).toMatchObject({ ok: true });
    invalidateRoleCatalog();
}
async function setOverride(override: Parameters<typeof roleActions.setOverride>[0]) {
    expect(await roleActions.setOverride(override)).toMatchObject({ ok: true });
    invalidateRoleCatalog();
}
async function renderRole(id = roleId) {
    const screen = await renderScreen(<RoleDetailScreen target={{ kind: 'role', roleId: id }} />);
    await vi.waitFor(() => expect(screen.findByTestId(`settings.roles.detail.${id}`)).toBeTruthy());
    return screen;
}
type Screen = Awaited<ReturnType<typeof renderScreen>>;
function previewText(screen: Screen): string {
    return screen.findByTestId('settings.roles.detail.preview.block')!
        .findAll(node => typeof node.props?.code === 'string')[0]!.props.code;
}
async function openPreview(screen: Screen) {
    await screen.pressByTestIdAsync('settings.roles.detail.preview');
    await vi.waitFor(() => expect(screen.findByTestId('settings.roles.detail.preview.block')).toBeTruthy());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
}
function toggle(screen: Screen, field: string): ReactTestInstance {
    return screen.findByTestId(`settings.roles.detail.${field}`)!
        .findAll(node => typeof node.props?.onValueChange === 'function')[0]!;
}
function menuActions(screen: Screen): Array<{ id: string; onSelect: () => unknown }> {
    return screen.findAll(node => node.props?.testID === 'settings.roles.detail.menu' && Array.isArray(node.props.actions))[0]?.props.actions ?? [];
}
function shareButton(screen: Screen) {
    return screen.findAll(node => node.props?.testID === 'settings.roles.detail.share' && typeof node.props.onPress === 'function')[0];
}
function shareSheets() {
    return vi.mocked(Modal.show).mock.calls.map(([config]) => config)
        .filter(config => config.chrome?.testID === 'document-share-modal');
}
async function sharedRole(access: 'view' | 'edit' | 'admin') {
    const id = await createRole();
    // An externally committed grant changes who owns this row, as a recipient Home read would report.
    home.artifacts.replaceStoredRow({ ...home.artifacts.read(id)!, ownerAccountId: 'other-account' });
    home.artifacts.seedAccountGrant(id, home.scope.accountId, access);
    invalidateRoleCatalog();
    return id;
}
async function restoreRoleHome(accountId = 'account-a') {
    const rows = createPromptLibraryCatalogBoundary();
    const restored = await createSecretSettingsTestHarness({ accountId,
        settings: settingsParse({ workDepthLimit: 4,
            actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1,
                approvalWaivedSurfaces: Object.fromEntries([...ROLE_ACTION_IDS_V1, 'artifact.export'].map(id => [id, ['ui']])),
            }),
        }),
        handleRequest: async (path, init) => {
            const url = new URL(path, 'https://role-fixture.test');
            const waiting = lockedRole?.handle(url.pathname, init);
            if (waiting) return waiting;
            if (lockedRole && url.pathname === '/v1/artifacts' && (init?.method ?? 'GET') === 'GET') return createArtifactListHttpResponse(url, []);
            if (url.pathname === '/v1/artifacts' && (init?.method ?? 'GET') === 'GET') {
                roleListReads += 1;
                if (url.searchParams.get('sharedWithTeamId') === teamOwner.teamId) {
                    return createArtifactListHttpResponse(url, []);
                }
            }
            if (url.pathname === '/v1/teams/list') return Response.json({ items: [
                teamSummaryFixture({ id: teamOwner.teamId, name: 'Release Team', capabilities: teamCapabilitiesFixture({ manageSettings: true }) }),
                teamSummaryFixture({ id: 'outside-team', name: 'Outside Team', capabilities: teamCapabilitiesFixture({ manageSettings: false }) }),
            ], nextCursor: null });
            if (url.pathname === '/v1/artifacts' && init?.method === 'POST') {
                const input = readRecord(JSON.parse(String(init.body)));
                const owner = ArtifactOwnerV1Schema.safeParse(input.owner);
                if (typeof input.id === 'string' && owner.success && owner.data.kind === 'team') {
                    if (owner.data.teamId !== teamOwner.teamId) return Response.json({ error: 'artifact_access_forbidden' }, { status: 403 });
                    const response = await home.artifacts.handle(url.pathname, init);
                    if (!response?.ok) return response;
                    const { ownerAccountId: _ownerAccountId, ...stored } = home.artifacts.read(input.id)!;
                    const row = { ...stored, owner: owner.data, ownerDisplayName: 'Release Team', access: 'admin' as const,
                        canManageGrants: true, canDelete: true };
                    home.artifacts.replaceStoredRow(row);
                    home.artifacts.seedAccountGrant(row.id, home.scope.accountId, 'admin');
                    return Response.json({ ...projectArtifactBoundaryReadRow(row), created: true });
                }
            }
            if (url.pathname.startsWith('/v1/account/entity-rows/prompt-library')) return rows.handle(url.pathname, init);
            return createPlainMachineReadHttpResponseFixture(url.pathname, init, accountId);
        },
    });
    home = restored;
    catalog = rows;
}

beforeEach(async () => {
    initialState = storage.getState();
    roleListReads = 0;
    lockedRole = null;
    clearActiveUnsavedChangesGuard();
    await act(async () => {
        await restoreRoleHome();
        const bridge = await loadVitestModuleForNodeRequire(new URL('../../../sync/ops/actions/defaultActionExecutor.ts', import.meta.url),
            () => import('@/sync/ops/actions/defaultActionExecutor'));
        disposeExecutor = bridge.dispose;
        roleId = await createRole();
        await setOverride({ roleId: 'orchestrator', secondOpinion: 'encouraged' });
    });
});
afterEach(async () => {
    await standardCleanup();
    clearActiveUnsavedChangesGuard();
    await home?.dispose();
    disposeExecutor?.();
    disposeExecutor = undefined;
    storage.setState(initialState, true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Settings › Roles detail', () => {
    it('opens a Team role and filters the already loaded collection by Team owner', async () => {
        const teamRole = await sharedRole('view');
        const { ownerAccountId: _ownerAccountId, ...stored } = home.artifacts.read(teamRole)!;
        home.artifacts.replaceStoredRow({ ...stored, owner: teamOwner, ownerDisplayName: 'Release Team',
            sharedTeamIds: [teamOwner.teamId], sharedWithTeamScope: 'team' });
        invalidateRoleCatalog();
        const screen = await renderInCollectionLayout(<RoleCollectionRail />, 'split');
        const groupForRole = () => (screen.findByType(List).props.sections as readonly {
            key: string; data: readonly { roleId: string }[];
        }[]).find(group => group.data.some(entry => entry.roleId === teamRole));
        await vi.waitFor(() => expect(groupForRole()).toBeDefined());
        expect(groupForRole()?.key).toBe(`team:${teamOwner.teamId}`);
        const reads = roleListReads;
        await screen.pressByTestIdAsync('settings.roles.ownerFilter');
        await screen.pressByTestIdAsync(`settings.roles.ownerFilter:team:${teamOwner.teamId}`);
        expect(screen.findByType(List).props.sections.map((section: { key: string }) => section.key)).toEqual([`team:${teamOwner.teamId}`]);
        expect(roleListReads).toBe(reads);
        await screen.pressByTestIdAsync(`settings.roles.row.${teamRole}`);
        expect(router.push).toHaveBeenLastCalledWith(`/settings/roles/${teamRole}`);
        expect((await renderRole(teamRole)).findByTestId('settings.roles.detail.title')).toBeNull();
    });

    it('says why an Account with Home-managed storage cannot open a Team role, and opens it when the Home serves it', async () => {
        const teamRole = await sharedRole('view');
        lockedRole = createLockedArtifactHttpHandler({ id: teamRole, kindHint: 'role.v1' });
        invalidateRoleCatalog();
        const screen = await renderScreen(<RoleDetailScreen target={{ kind: 'role', roleId: teamRole }} />);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('artifacts.browser.locked.plainTitle'));
        expect(screen.getTextContent()).toContain('artifacts.browser.locked.plainBody');
        expect(screen.getTextContent()).not.toContain('roles.settings.emptyDetailTitle');

        lockedRole = null;
        await act(async () => { publishHomeAccountChange(home.scope.serverId, [teamRole], { changeKinds: ['artifact'] }); });
        await vi.waitFor(() => expect(screen.findByTestId(`settings.roles.detail.${teamRole}`)).toBeTruthy());
        expect(screen.getTextContent()).not.toContain('artifacts.browser.locked.plainTitle');
    });

    it.each([true, false])('says which Team a role comes from and lets only its managers delete it (manager: %s)', async (manager) => {
        const teamRole = await sharedRole(manager ? 'admin' : 'view');
        const { ownerAccountId: _ownerAccountId, ...stored } = home.artifacts.read(teamRole)!;
        home.artifacts.replaceStoredRow({ ...stored, owner: teamOwner, ownerDisplayName: 'Release Team', canDelete: manager,
            sharedTeamIds: [teamOwner.teamId], sharedWithTeamScope: 'team' });
        invalidateRoleCatalog();
        const screen = await renderRole(teamRole);
        expect(screen.getTextContent()).toContain('crews.fromTeam');
        const remove = menuActions(screen).find(action => action.id === 'delete');
        if (!manager) { expect(remove).toBeUndefined(); return; }
        await act(async () => { await remove?.onSelect(); });
        await vi.waitFor(() => expect(home.artifacts.read(teamRole)).toBeNull());
    });

    it.each(['split', 'stacked'] as const)('confirms a bulk removal count and deletes through the role Action (%s)', async (mode) => {
        const second = await createRole({ ...ownRole, name: 'Second builder' });
        await act(async () => { home.replaceSettings(settingsParse({ ...home.persistedSettings, actionsSettingsV1: { v: 1 } })); });
        vi.mocked(Modal.confirm).mockClear();
        invalidateRoleCatalog();
        const screen = await renderInCollectionLayout(mode === 'split' ? <RoleCollectionRail /> : <RoleSettingsIndex />, mode);
        await vi.waitFor(() => expect(screen.findAllByType(List)).toHaveLength(1));
        const store = screen.findByType(List).props.selection.multiple.store;
        await act(async () => { store.selectAllVisible(); });
        expect(store.getSnapshot().selectedKeys).toEqual(new Set([roleId, second]));
        expect(screen.findAll(node => node.props?.testID === 'settings.roles.bulk.bar' && typeof node.type === 'string')).toHaveLength(1);
        vi.mocked(Modal.confirm).mockResolvedValueOnce(false);
        await screen.pressByTestIdAsync('settings.roles.bulk.remove');
        expect(home.artifacts.read(roleId)).toBeTruthy();
        expect(home.artifacts.read(second)).toBeTruthy();
        vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
        await screen.pressByTestIdAsync('settings.roles.bulk.remove');
        expect(Modal.confirm).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), expect.objectContaining({ destructive: true, confirmText: expect.stringContaining('2') }));
        expect(Modal.confirm).toHaveBeenCalledTimes(2);
        await vi.waitFor(() => {
            expect(home.artifacts.read(roleId)).toBeNull();
            expect(home.artifacts.read(second)).toBeNull();
        });
    });

    it('keeps a conflicted role selected with its typed cause while other removals finish', async () => {
        const second = await createRole({ ...ownRole, name: 'Changed builder' });
        invalidateRoleCatalog();
        const screen = await renderInCollectionLayout(<RoleCollectionRail />, 'split');
        await vi.waitFor(() => expect(screen.findAllByType(List)).toHaveLength(1));
        const store = screen.findByType(List).props.selection.multiple.store;
        await act(async () => { store.selectAllVisible(); });
        const row = home.artifacts.read(second)!;
        expect(await roleActions.update(second, { ...storedRole(second), instructions: roleInstructionsFromTextV1('Changed elsewhere') }, {
            headerVersion: row.headerVersion, bodyVersion: row.bodyVersion!,
        })).toMatchObject({ ok: true });
        vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
        await screen.pressByTestIdAsync('settings.roles.bulk.remove');
        await vi.waitFor(() => expect(home.artifacts.read(roleId)).toBeNull());
        expect(home.artifacts.read(second)).toBeTruthy();
        expect(store.getSnapshot().selectedKeys).toEqual(new Set([second]));
        const notice = screen.findAll(node => node.props?.testID === `settings.roles.bulk.failure.${second}` && Array.isArray(node.props.details))[0];
        expect(notice?.props.details.join('\n')).toContain('currentness_conflict');
    });

    it('retires counted removal consent when the active Account changes', async () => {
        invalidateRoleCatalog();
        const screen = await renderInCollectionLayout(<RoleCollectionRail />, 'split');
        await vi.waitFor(() => expect(screen.findAllByType(List)).toHaveLength(1));
        const store = screen.findByType(List).props.selection.multiple.store;
        await act(async () => { store.selectAllVisible(); });
        const pending = createDeferred<boolean>();
        vi.mocked(Modal.confirm).mockReturnValueOnce(pending.promise);
        let press!: Promise<void>;
        await act(async () => { press = screen.findByType(List.SelectionActionBar).props.onAction('remove', [...store.getSnapshot().selectedKeys]); });
        await vi.waitFor(() => expect(Modal.confirm).toHaveBeenCalled());
        const firstHome = home;
        const original = firstHome.artifacts.read(roleId)!;
        await act(async () => { await home.dispose(); await restoreRoleHome('account-b'); });
        home.artifacts.replaceStoredRow({ ...original, ownerAccountId: 'account-b' });
        await act(async () => { pending.resolve(true); await press; });
        expect(firstHome.artifacts.read(roleId)).toBeTruthy();
        expect(home.artifacts.read(roleId)).toBeTruthy();
        expect(screen.findAllByType(SelectionActionBar).filter(bar => bar.props.visible)).toHaveLength(0);
    });

    it.each(['ask', 'off'] as const)('keeps Action admission authoritative after counted bulk consent (%s)', async policy => {
        await act(async () => { home.replaceSettings(settingsParse({ ...home.persistedSettings,
            actionsSettingsV1: { v: 1, actions: { 'roles.delete': policy === 'ask'
                ? { approvalRequiredSurfaces: ['ui'] } : { disabledSurfaces: ['ui'] } } },
        })); });
        vi.mocked(Modal.confirm).mockClear();
        invalidateRoleCatalog();
        const screen = await renderInCollectionLayout(<RoleCollectionRail />, 'split');
        const store = screen.findByType(List).props.selection.multiple.store;
        await act(async () => { store.selectAllVisible(); });
        await screen.pressByTestIdAsync('settings.roles.bulk.remove');
        expect(Modal.confirm).toHaveBeenCalledTimes(1);
        if (policy === 'ask') {
            expect(home.artifacts.read(roleId)).toBeNull();
            expect(store.getSnapshot().selectedKeys.size).toBe(0);
        } else {
            expect(home.artifacts.read(roleId)).toBeTruthy();
            expect(store.getSnapshot().selectedKeys).toEqual(new Set([roleId]));
            const notice = screen.findAll(node => node.props?.testID === `settings.roles.bulk.failure.${roleId}` && Array.isArray(node.props.details))[0];
            expect(notice?.props.details.join('\n')).toContain('action_disabled');
        }
        expect(home.artifacts.list().some(row => isApprovalArtifactKindV1(row.kindHint))).toBe(false);
    });

    it.each(['user', 'built_in'] as const)('saves an Automation through the %s Role writer', async source => {
        const id = source === 'built_in' ? 'orchestrator' : roleId;
        const openAutomation = 'settings.roles.detail.automations.open';
        const prompt = 'Summarize what changed';
        const screen = await renderRole(id);
        await screen.pressByTestIdAsync(openAutomation);
        await act(async () => { screen.tree.changeTextByTestId('new-session-automation-then', prompt); });
        await screen.pressByTestIdAsync('new-session-automation-add');
        const saved = await vi.waitFor(() => {
            const role = source === 'built_in' ? overrides().orchestrator : storedRole();
            expect(role?.automations).toMatchObject([{
                trigger: { kind: 'sessionLifecycle', enabled: true },
                target: { kind: 'inline' },
            }]);
            const entry = role?.automations?.[0];
            if (!entry) throw new Error('Expected the saved Role Automation');
            return entry;
        });
        await screen.unmount();

        const reopened = await renderRole(id);
        await vi.waitFor(() => expect(reopened.getTextContent()).toContain(formatTriggerSetSummary([saved.trigger])));
        expect(reopened.getTextContent()).toContain(prompt);
        await reopened.pressByTestIdAsync(openAutomation);
        await reopened.pressByTestIdAsync('new-session-trigger-draft:0');
        expect(reopened.tree.findByTestId('new-session-trigger-popover-prompt')?.props.value).toBe(prompt);
    });

    it('sets up an Automation on the computer the Role chooses its Agents from', async () => {
        const { TriggerPopover } = await import('@/components/workflows/triggers/TriggerPopover');
        const machine = createMachineFixture({ activeAt: Date.now(), access: createPlainMachineRowFixture({
            id: 'machine-1', accountId: home.scope.accountId }).access });
        await publishMachineInventoryForTest(home.scope, [machine]);
        const screen = await renderRole(roleId);
        await screen.pressByTestIdAsync('settings.roles.detail.automations.open');
        await screen.pressByTestIdAsync('new-session-automation-workflow');
        await vi.waitFor(() => expect(screen.tree.findAllByType(TriggerPopover)).toHaveLength(1));
        expect(screen.tree.findByType(TriggerPopover).props.machineId).toBe(machine.id);
    });

    it('persists delegation in the role Artifact or the reader override', async () => {
        const own = await renderRole();
        expect(toggle(own, 'canDelegateToOtherRoles').props.value).toBe(false);
        await act(async () => { await toggle(own, 'canDelegateToOtherRoles').props.onValueChange(true); });
        await vi.waitFor(() => expect(storedRole().canDelegateToOtherRoles).toBe(true));
        const builtIn = await renderRole('orchestrator');
        expect(toggle(builtIn, 'canDelegateToOtherRoles').props.value).toBe(true);
        await act(async () => { await toggle(builtIn, 'canDelegateToOtherRoles').props.onValueChange(false); });
        await vi.waitFor(() => expect(overrides().orchestrator).toMatchObject({ secondOpinion: 'encouraged', canDelegateToOtherRoles: false }));
    });
    it('keeps a custom role preview mounted as delegation changes', async () => {
        const screen = await renderRole();
        expect(screen.findAll(node => node.props?.testIDPrefix === 'settings.roles.detail.runsAs').length).toBeGreaterThan(0);
        await openPreview(screen);
        const block = screen.findByTestId('settings.roles.detail.preview.block');
        expect(previewText(screen)).not.toContain('"roleId":"orchestrator"');
        for (const canDelegateToOtherRoles of [true, false]) {
            await act(async () => { await saveRole({ canDelegateToOtherRoles }); });
            await vi.waitFor(() => expect(previewText(screen).includes('"roleId":"orchestrator"')).toBe(canDelegateToOtherRoles));
            expect(screen.findByTestId('settings.roles.detail.preview.block')).toBe(block);
        }
    });
    it('omits cross-role preview after an explicit Orchestrator delegation override', async () => {
        await act(async () => { await setOverride({ roleId: 'orchestrator', canDelegateToOtherRoles: false }); });
        const screen = await renderRole('orchestrator');
        expect(screen.findHostByTestId('settings.roles.detail.runsAs.thisSession')).toBeTruthy();
        await openPreview(screen);
        expect(previewText(screen)).not.toContain(`"roleId":"${roleId}"`);
    });
    it('recommits Orchestrator preview only for a consumed cross-role change', async () => {
        const observer = await renderHook(() => useRoleCatalog());
        let commits = 0;
        const screen = await renderScreen(<React.Profiler id="orchestrator" onRender={() => { commits += 1; }}>
            <RoleDetailScreen target={{ kind: 'role', roleId: 'orchestrator' }} />
        </React.Profiler>);
        await vi.waitFor(() => expect(screen.findByTestId('settings.roles.detail.orchestrator')).toBeTruthy());
        await openPreview(screen);
        const settled = commits;
        await act(async () => { await saveRole({ instructions: roleInstructionsFromTextV1('Unconsumed instructions') }); });
        // A peer catalog observer proves that the real refresh has published before counting.
        await vi.waitFor(() => expect(observer.getCurrent().entries.find(entry => entry.roleId === roleId)?.role.instructions)
            .toEqual(roleInstructionsFromTextV1('Unconsumed instructions')));
        expect(commits).toBe(settled);
        await act(async () => { await saveRole({ name: 'Renamed builder' }); });
        await vi.waitFor(() => expect(previewText(screen)).toContain('Renamed builder'));
        expect(commits).toBeGreaterThan(settled);
    });
    it('retires the previous Account Role detail when another Account is restored', async () => {
        const screen = await renderRole();
        await act(async () => { await home.dispose(); await restoreRoleHome('account-b'); });
        await vi.waitFor(() => expect(screen.findByTestId(`settings.roles.detail.${roleId}`)).toBeNull());
        await vi.waitFor(() => expect(screen.findByTestId('settings.roles.detail.unavailable')).toBeTruthy());
    });
    it('retains detail for equal refreshes and unrelated role edits, then shows a selected edit', async () => {
        const another = await createRole({ ...ownRole, name: 'Another role' });
        const observer = await renderHook(() => useRoleCatalog());
        let commits = 0;
        const screen = await renderScreen(<React.Profiler id="detail" onRender={() => { commits += 1; }}>
            <RoleDetailScreen target={{ kind: 'role', roleId }} />
        </React.Profiler>);
        await vi.waitFor(() => expect(screen.findByTestId(`settings.roles.detail.${roleId}`)).toBeTruthy());
        await openPreview(screen);
        const settled = commits;
        await act(async () => { invalidateRoleCatalog(); });
        expect(commits).toBe(settled);
        await act(async () => { await saveRole({ instructions: roleInstructionsFromTextV1('Unrelated edit') }, another); });
        await vi.waitFor(() => expect(observer.getCurrent().entries.find(entry => entry.roleId === another)?.role.instructions).toEqual(roleInstructionsFromTextV1('Unrelated edit')));
        expect(commits).toBe(settled);
        await act(async () => { await saveRole({ instructions: roleInstructionsFromTextV1('Updated selected instructions') }); });
        await vi.waitFor(() => expect(previewText(screen)).toContain('Updated selected instructions'));
        expect(commits).toBeGreaterThan(settled);
    });
    it('keeps an existing override when saving another built-in field', async () => {
        const screen = await renderRole('orchestrator');
        await act(async () => { await toggle(screen, 'handsOff').props.onValueChange(false); });
        await vi.waitFor(() => expect(overrides().orchestrator).toMatchObject({ secondOpinion: 'encouraged', workspaceWrites: 'allow' }));
    });
    it('names the crews that use your role, which deleting it would leave without one', async () => {
        const unused = await createRole({ ...ownRole, name: 'Unused builder' });
        expect(await execute('crews.create', { crew: { name: 'Release crew', members: [],
            lead: { rowId: 'lead', as: 'session', job: '', roleId } } }, { surface: 'ui' })).toMatchObject({ ok: true });
        const screen = await renderRole();
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('roles.settings.usedByCrews'));
        const reads = roleListReads;
        const other = await renderRole(unused);
        await vi.waitFor(() => expect(roleListReads).toBeGreaterThan(reads));
        expect(other.getTextContent()).not.toContain('roles.settings.usedByCrews');
    });
    it('does not reload roles after saving or resetting a reader override', async () => {
        const screen = await renderRole('orchestrator');
        await vi.waitFor(() => expect(screen.findByTestId('settings.roles.detail.orchestrator')).toBeTruthy());
        const readsBeforeOverride = roleListReads;
        await act(async () => { await toggle(screen, 'handsOff').props.onValueChange(false); });
        await vi.waitFor(() => expect(overrides().orchestrator).toMatchObject({ workspaceWrites: 'allow' }));
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
        expect(roleListReads).toBe(readsBeforeOverride);
        await screen.pressByTestIdAsync('settings.roles.detail.instructions.reset');
        await vi.waitFor(() => expect(overrides().orchestrator).toBeUndefined());
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });
        expect(roleListReads).toBe(readsBeforeOverride);
    });
    it('renames the reader role through its title, while built-ins retain their platform name', async () => {
        const screen = await renderRole();
        expect(screen.findByTestId('settings.roles.detail.name')).toBeNull();
        await act(async () => { screen.findByTestId('settings.roles.detail.title')!.props.onChangeText('Interface builder'); });
        await act(async () => { screen.findByTestId('settings.roles.detail.title')!.props.onBlur(); });
        await vi.waitFor(() => expect(storedRole().name).toBe('Interface builder'));
        expect((await renderRole('orchestrator')).findByTestId('settings.roles.detail.title')).toBeNull();
    });
    it('writes the own role against its read revision and preserves other fields', async () => {
        const screen = await renderRole();
        const before = home.artifacts.read(roleId)!;
        await act(async () => { await toggle(screen, 'handsOff').props.onValueChange(true); });
        await vi.waitFor(() => expect(storedRole()).toEqual({ ...ownRole, workspaceWrites: 'deny' }));
        expect(home.artifacts.read(roleId)?.bodyVersion).toBe(before.bodyVersion! + 1);
    });
    it.each(['view', 'edit'] as const)('edits shared %s instructions through the permitted writer and resets overrides', async access => {
        const id = await sharedRole(access);
        await act(async () => { await setOverride({ roleId: id, secondOpinion: 'encouraged' }); });
        const screen = await renderRole(id);
        expect(screen.findByTestId('settings.roles.detail.instructions')).toBeFalsy();
        await screen.pressByTestIdAsync('settings.roles.detail.instructions.read');
        await act(async () => { screen.findByTestId('settings.roles.detail.instructions')!.props.onChangeText('Reader instructions'); });
        await act(async () => { screen.findByTestId('settings.roles.detail.instructions')!.props.onBlur(); });
        await vi.waitFor(() => expect(access === 'view' ? overrides()[id]?.instructionsOverride : storedRole(id).instructions).toEqual(roleInstructionsFromTextV1('Reader instructions')));
        if (access === 'view') expect(storedRole(id).instructions).toEqual(ownRole.instructions);
        else expect(storedRole(id).secondOpinion).toBe('encouraged');
        await screen.pressByTestIdAsync('settings.roles.detail.instructions.reset');
        await vi.waitFor(() => expect(overrides()[id]).toBeUndefined());
    });
    it('edits a daemon-contributed plugin role only through the reader override', async () => {
        const machine = createMachineFixture({ activeAt: Date.now(), access: createPlainMachineRowFixture({
            id: 'machine-1', accountId: home.scope.accountId,
        }).access });
        await publishMachineInventoryForTest(home.scope, [machine]);
        await act(async () => { await setOverride({ roleId: pluginRoleId, secondOpinion: 'encouraged' }); });
        const screen = await renderRole(pluginRoleId);
        await screen.pressByTestIdAsync('settings.roles.detail.instructions.read');
        await act(async () => { screen.findByTestId('settings.roles.detail.instructions')!.props.onChangeText('Reader instructions'); });
        await act(async () => { screen.findByTestId('settings.roles.detail.instructions')!.props.onBlur(); });
        await vi.waitFor(() => expect(overrides()[pluginRoleId]).toMatchObject({ instructionsOverride: roleInstructionsFromTextV1('Reader instructions'), secondOpinion: 'encouraged' }));
        expect(menuActions(screen).map(action => action.id)).toEqual(['duplicate']);
        expect(shareButton(screen)).toBeUndefined();
        await screen.pressByTestIdAsync('settings.roles.detail.instructions.reset');
        await vi.waitFor(() => expect(overrides()[pluginRoleId]).toBeUndefined());
    });
    it('previews the canonical dispatch renderer output for the full saved catalog', async () => {
        const screen = await renderRole('orchestrator');
        expect(screen.findByTestId('settings.roles.detail.preview.block')).toBeNull();
        await openPreview(screen);
        const result = await execute('roles.list', {}, { surface: 'ui' });
        if (!result.ok) throw new Error(result.error);
        const items = RoleActionOutputSchemasV1['roles.list'].parse(result.result).items;
        const orchestrator = { roleId: 'orchestrator', ...BUILT_IN_ROLES_V1.orchestrator, secondOpinion: 'encouraged' as const, changedAt: 'settings' as const };
        expect(previewText(screen)).toBe(renderSessionRoleBlockV1({ role: orchestrator, source: 'dispatch',
            availableRoles: items.map(item => item.roleId === 'orchestrator' ? orchestrator : { roleId: item.roleId, ...item.role }) }));
        expect(previewText(screen)).toContain('Consider a second opinion');
        expect(previewText(screen)).toContain('session.spawn_new');
    });
    it('scopes Share, Copy to, Duplicate, Reset and Delete to the actual Artifact access', async () => {
        const ids = (screen: Screen) => [...(shareButton(screen) ? ['share'] : []),
            ...(screen.findHostByTestId('settings.roles.detail.instructions.reset') ? ['reset'] : []), ...menuActions(screen).map(action => action.id)];
        expect(ids(await renderRole('orchestrator'))).toEqual(['reset', 'duplicate']);
        expect(ids(await renderRole())).toEqual(['share', 'duplicate', 'copyTo', 'delete']);
        for (const access of ['edit', 'view'] as const) expect(ids(await renderRole(await sharedRole(access)))).toEqual(['share', 'duplicate', 'copyTo']);
    });
    it.each(['admin', 'edit', 'view'] as const)('opens the document share sheet for a shared %s role without writing', async access => {
        const id = await sharedRole(access);
        const screen = await renderRole(id);
        const before = home.artifacts.list();
        await act(async () => { await shareButton(screen)!.props.onPress(); });
        expect(shareSheets()).toEqual([expect.objectContaining({ chrome: expect.objectContaining({ testID: 'document-share-modal' }),
            props: expect.objectContaining({ kind: 'role.v1', artifactId: id, linkPath: `/settings/roles/${id}`, onSendCopy: expect.any(Function) }) })]);
        expect(home.artifacts.list()).toEqual(before);
    });
    it('shares the own role with a resolved placement subtitle and no writes', async () => {
        const screen = await renderRole();
        const before = home.artifacts.list();
        await act(async () => { await shareButton(screen)!.props.onPress(); });
        expect(shareSheets()[0]).toMatchObject({ chrome: { testID: 'document-share-modal' },
            props: { kind: 'role.v1', artifactId: roleId, linkPath: `/settings/roles/${roleId}` } });
        const sheet = shareSheets()[0] as { chrome: { subtitle: string } };
        expect(sheet.chrome.subtitle).not.toContain('null');
        expect(sheet.chrome.subtitle).not.toContain('roles.rail.defaultEngine');
        expect(sheet.chrome.subtitle).toContain('roles.settings.runsAsSession');
        expect(home.artifacts.list()).toEqual(before);
    });
    it('exports a copy as the portable role document through the browser download boundary', async () => {
        const screen = await renderRole();
        await act(async () => { await shareButton(screen)!.props.onPress(); });
        const blobs: Blob[] = [];
        const downloaded: string[] = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:role-copy'; });
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.stubGlobal('document', { body: { appendChild() {} }, createElement: () => {
            const anchor = { download: '', style: {}, remove() {}, click() { downloaded.push(anchor.download); } };
            return anchor;
        } });
        const onSendCopy = shareSheets()[0]?.props?.onSendCopy;
        if (typeof onSendCopy !== 'function') throw new Error('Share sheet must expose Send a copy');
        await act(async () => { await onSendCopy(); });
        expect(downloaded).toEqual(['UI-builder.role.json']);
        expect(JSON.parse(await blobs[0]!.text())).toEqual(ownRole);
    });
    it('opens the newly created role rather than the previously visited role', async () => {
        const screen = await renderScreen(<RoleDetailScreen target={{ kind: 'draft' }} />);
        await act(async () => { screen.findByTestId('settings.roles.draft.name')!.props.onChangeText('Payments reviewer'); });
        await screen.pressByTestIdAsync('settings.roles.draft.create');
        await vi.waitFor(() => expect(home.artifacts.list()).toHaveLength(2));
        const created = home.artifacts.list().find(row => row.id !== roleId)!;
        await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/settings/roles/${created.id}`));
        expect(storedRole(created.id).name).toBe('Payments reviewer');
    });
    it('creates a new role under the selected Team', async () => {
        const screen = await renderScreen(<RoleDetailScreen target={{ kind: 'draft' }} />);
        await act(async () => { screen.findByTestId('settings.roles.draft.name')!.props.onChangeText('Release reviewer'); });
        await screen.pressByTestIdAsync('settings.roles.draft.owner.trigger');
        await vi.waitFor(() => expect(screen.findByTestId(`settings.roles.draft.owner:${teamOwner.teamId}`)).toBeTruthy());
        expect(screen.findByTestId('settings.roles.draft.owner:outside-team')).toBeNull();
        await screen.pressByTestIdAsync(`settings.roles.draft.owner:${teamOwner.teamId}`);
        // The menu returns its selection after restoring the trigger's focus.
        await vi.waitFor(() => expect(screen.findHostByTestId('settings.roles.draft.owner.trigger')?.props.accessibilityLabel)
            .toContain('Release Team'));
        await screen.pressByTestIdAsync('settings.roles.draft.create');
        const created = await vi.waitFor(() => {
            const row = home.artifacts.list().find(row => row.id !== roleId);
            expect(row?.owner).toEqual(teamOwner);
            return row!;
        });
        await vi.waitFor(() => expect(router.replace).toHaveBeenLastCalledWith(`/settings/roles/${created.id}`));
    });

    it('prefills the owner and returns to the Team list when New starts there', async () => {
        const { NewRoleRoute } = await import('@/app/(app)/settings/roles/new');
        const { teamSharedKindPath } = await import('@/components/settings/teams/teamsRoutes');
        const address = { serverId: home.scope.serverId, teamId: teamOwner.teamId };
        router.setParams(address);
        try {
            const screen = await renderScreen(<NewRoleRoute />);
            await vi.waitFor(() => expect(screen.findHostByTestId('settings.roles.draft.owner.trigger')?.props.accessibilityLabel)
                .toContain('Release Team'));
            await screen.pressByTestIdAsync('settings.roles.draft.create');
            await vi.waitFor(() => expect(home.artifacts.list().find(row => row.id !== roleId)?.owner).toEqual(teamOwner));
            await vi.waitFor(() => expect(router.replace).toHaveBeenLastCalledWith(teamSharedKindPath(address, 'roles')));
        } finally {
            router.setParams({ serverId: undefined, teamId: undefined });
        }
    });

    it('copies a saved role to a Team and back to Yours without editing either source', async () => {
        const original = home.artifacts.read(roleId);
        const source = storedRole();
        async function copyRole(sourceId: string, ownerId: string) {
            const before = home.artifacts.list();
            const screen = await renderRole(sourceId);
            await act(async () => { await menuActions(screen).find(action => action.id === 'copyTo')?.onSelect(); });
            const sheet = vi.mocked(Modal.show).mock.lastCall?.[0];
            expect(sheet?.chrome?.testID).toBe('artifact-copy-destination');
            if (!sheet?.component) throw new Error('Copy to must open the destination sheet');
            const destination = await renderScreen(React.createElement(sheet.component, { ...sheet.props, onClose: () => {} }));
            const option = `artifact-copy-destination:${ownerId}`;
            await vi.waitFor(() => expect(destination.findByTestId(option)).toBeTruthy());
            await destination.pressByTestIdAsync(option);
            expect(home.artifacts.list()).toEqual(before);
            await destination.pressByTestIdAsync('artifact-copy-destination.copy');
            const created = await vi.waitFor(() => {
                const list = home.artifacts.list();
                expect(list).toHaveLength(before.length + 1);
                return list.find(item => !before.some(row => row.id === item.id))!;
            });
            await vi.waitFor(() => expect(router.replace).toHaveBeenLastCalledWith(`/settings/roles/${created.id}`));
            return created;
        }
        const teamCopy = await copyRole(roleId, teamOwner.teamId);
        expect(teamCopy.owner).toEqual(teamOwner);
        expect(storedRole(teamCopy.id).instructions).toEqual(source.instructions);
        const personalCopy = await copyRole(teamCopy.id, 'yours');
        expect(personalCopy.ownerAccountId).toBe(home.scope.accountId);
        expect(storedRole(personalCopy.id).instructions).toEqual(source.instructions);
        expect(home.artifacts.read(teamCopy.id)).toEqual(teamCopy);
        expect(home.artifacts.read(roleId)).toEqual(original);
    });

    it('asks the maker before omitting a private reference from a Team copy', async () => {
        const original = await createRole({ ...ownRole, instructions: [...ownRole.instructions, {
            kind: 'reference', scope: 'user_prompt', id: 'private-doc-entry', enabled: true,
            ref: { kind: 'doc', artifactId: 'private-doc' },
        }] });
        invalidateRoleCatalog();
        const screen = await renderRole(original);
        const before = home.artifacts.list();
        await act(async () => { await menuActions(screen).find(action => action.id === 'copyTo')?.onSelect(); });
        const destinationModal = vi.mocked(Modal.show).mock.lastCall?.[0];
        if (!destinationModal?.component) throw new Error('Copy to must open its destination sheet');
        const destination = await renderScreen(React.createElement(destinationModal.component, { ...destinationModal.props, onClose: () => {} }));
        await vi.waitFor(() => expect(destination.findByTestId(`artifact-copy-destination:${teamOwner.teamId}`)).toBeTruthy());
        await destination.pressByTestIdAsync(`artifact-copy-destination:${teamOwner.teamId}`);
        let copy: Promise<void> | undefined;
        await act(async () => { copy = destination.pressByTestIdAsync('artifact-copy-destination.copy'); });
        const review = await vi.waitFor(() => {
            const modal = vi.mocked(Modal.show).mock.lastCall?.[0];
            expect(modal?.chrome?.testID).toBe('team-artifact-reference-review');
            return modal!;
        });
        expect(home.artifacts.list()).toEqual(before);
        if (!review.component) throw new Error('Reference review must open');
        const setChrome = vi.fn();
        const options = await renderScreen(React.createElement(review.component, { ...review.props, onClose: () => {}, setChrome }));
        // The Team has no Prompt to offer, so leaving it out is already the answer.
        expect(options.findByTestId('team-artifact-reference-review:0.trigger')?.props.accessibilityLabel)
            .toBe('artifacts.teamReferences.kinds.prompt: artifacts.teamReferences.leftOut');
        const footer = await renderScreen(setChrome.mock.lastCall![0].footer);
        await footer.pressByTestIdAsync('team-artifact-reference-review.continue');
        expect(vi.mocked(Modal.alert).mock.calls).toEqual([]);
        await copy;
        const created = await vi.waitFor(() => {
            const rows = home.artifacts.list();
            expect(rows).toHaveLength(before.length + 1);
            return rows.find(row => !before.some(existing => existing.id === row.id));
        });
        expect(created?.owner).toEqual(teamOwner);
        expect(storedRole(created!.id).instructions).toEqual(ownRole.instructions);
        expect(home.artifacts.read(original)).toEqual(before.find(row => row.id === original));
    });

    it('duplicates the effective role without editing its original source', async () => {
        const screen = await renderRole('orchestrator');
        await act(async () => { await menuActions(screen).find(action => action.id === 'duplicate')!.onSelect(); });
        await vi.waitFor(() => expect(home.artifacts.list()).toHaveLength(2));
        const duplicate = home.artifacts.list().find(row => row.id !== roleId)!;
        expect(storedRole(duplicate.id)).toEqual({ ...BUILT_IN_ROLES_V1.orchestrator, secondOpinion: 'encouraged', name: 'roles.settings.duplicateName' });
        expect(overrides().orchestrator).toEqual({ roleId: 'orchestrator', secondOpinion: 'encouraged' });
    });
    it('keeps Orchestrator in the current session and offers placement choices for a custom role', async () => {
        const builtIn = await renderRole('orchestrator');
        expect(builtIn.findHostByTestId('settings.roles.detail.runsAs.thisSession')).toBeTruthy();
        expect(builtIn.findAll(node => node.props?.testIDPrefix === 'settings.roles.detail.runsAs')).toEqual([]);
        const own = await renderRole();
        expect(own.findHostByTestId('settings.roles.detail.runsAs.thisSession')).toBeNull();
        expect(own.findAll(node => node.props?.testIDPrefix === 'settings.roles.detail.runsAs').length).toBeGreaterThan(0);
    });
    it('shows the platform default after resetting a built-in override', async () => {
        const edited = await renderRole('orchestrator');
        expect(edited.findHostByTestId('settings.roles.detail.instructions.reset')).toBeTruthy();
        await edited.pressByTestIdAsync('settings.roles.detail.instructions.reset');
        await vi.waitFor(() => expect(edited.findHostByTestId('settings.roles.detail.instructions.platformDefault')).toBeTruthy());
        expect(edited.findHostByTestId('settings.roles.detail.instructions.reset')).toBeNull();
        const own = await renderRole();
        expect(own.findHostByTestId('settings.roles.detail.instructions.platformDefault')).toBeNull();
        expect(own.findHostByTestId('settings.roles.detail.instructions.reset')).toBeNull();
    });
});
