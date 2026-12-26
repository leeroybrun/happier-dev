import * as React from 'react';
import 'fake-indexeddb/auto';
import { act } from 'react-test-renderer';
import { z } from 'zod/mini';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createDeferred, invokeTestInstanceHandler, renderScreen, teamCapabilitiesFixture, teamSummaryFixture } from '@/dev/testkit';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { createArtifactListHttpResponse, createArtifactStoreBoundary, createPlainArtifactHttpFixture, projectArtifactBoundaryReadRow, type ArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createLockedArtifactHttpHandler } from '@/dev/testkit/harness/lockedArtifactBoundary';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import {
    createMachineFixture, createMachineMetadataFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture,
} from '@/dev/testkit/fixtures/machineFixtures';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { projectOrganizationPolicyMachineSummaryV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { parseOrganizationPolicyV1 } from '@happier-dev/protocol/organizationPolicy/organizationPolicyV1';
import { ProfileRowMutationV1Schema, ProfileRowReadWithTransferV1Schema, PROFILE_ROWS_ROUTE_V1, PROFILE_RECORD_READ_ROUTE_V1, PROFILE_RECORDS_ROUTE_V1, PROFILE_REFERENCE_GUARD_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { CREW_CREATE_ACTION_ID_V1, CrewActionOutputSchemasV1 } from '@happier-dev/protocol/sessions';
import { listBuiltInSessionPresets } from '@happier-dev/protocol/profiles/visibilityV1';
import { PROFILE_TRANSFER_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import type { AlertButton } from '@/modal/types';
import { HeaderHeightContext } from 'expo-router/build/react-navigation/elements/index';
import type { ProfileRecordV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { t } from '@/text';
import { SessionInitialTriggerV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { formatTriggerSetSummary } from '@/components/workflows/triggers/formatTriggerSummary';
import { Modal } from '@/modal';
import { getPermissionModeLabel } from '@/sync/domains/permissions/permissionModeOptions';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { buildLaunchProfileArtifactHeaderV1 } from '@happier-dev/protocol/launchProfiles/launchProfileArtifactV1';
import { ArtifactOwnerV1Schema } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { CREW_ARTIFACT_KIND_V1, LAUNCH_PROFILE_ARTIFACT_KIND_V1, ROLE_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/artifactKindV1';

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), dispatch: vi.fn(), dirty: false,
    beforeRemove: null as ((event: { data: { action: unknown } }) => void) | null,
    composerOnStack: true,
}));
const alerts = vi.hoisted(() => vi.fn<(title: string, message?: string, buttons?: AlertButton[]) => void>());
const routeParams = vi.hoisted(() => ({ agentType: 'claude', cloneFromProfileId: undefined as string | undefined,
    newProfile: undefined as Record<string, string> | undefined,
}));
// Platform navigation, native styling and modal presentation are external boundaries.
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
    useWindowDimensions: () => ({ width: 1440, height: 1000, scale: 1, fontScale: 1 }),
}));
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
    params: (): Record<string, string | undefined> => {
        const { newProfile, ...params } = routeParams;
        return newProfile ?? params;
    },
    router: { push: navigation.push, replace: navigation.replace, back: navigation.back, canGoBack: () => true },
    navigation: { dispatch: navigation.dispatch, setOptions: () => undefined, canGoBack: () => true,
        getState: () => navigation.composerOnStack
            ? { index: 1, routes: [{ key: 'composer', name: 'new' }, { key: 'editor', name: 'new/pick/profile-edit' }] }
            : { index: 0, routes: [{ key: 'editor', name: 'settings/profiles/new' }] },
    },
}).module);
vi.mock('expo-router/build/react-navigation/native/index', async () => (await import('@/dev/testkit/mocks/reactNavigation')).createReactNavigationNativeMock({
    usePreventRemove: (enabled, callback) => { navigation.dirty = enabled; navigation.beforeRemove = callback; },
}));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ spies: { alert: alerts } }).module);

installDisconnectedServerSocketBoundary();

const { storage } = await import('@/sync/domains/state/storageStore');
const { refreshProfileCatalog, resetProfileCatalogEngineForTests } = await import('@/sync/engine/settings/profileCatalogEngine');
const { getProfileCatalogSnapshot, resetProfileCatalogSnapshotsForTests } = await import('@/sync/store/settings/profileCatalogSnapshot');
const { ProfileDetailScreen } = await import('./ProfileDetailScreen');
const { PageHeaderMenu } = await import('@/components/ui/layout/PageHeaderEntityParts');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { discardMountedProfileDraft } = await import('./profileEditorActionRuntime');
const { ProfileCollectionRail } = await import('./ProfileCollectionList');
const { ProfileSettingsIndex } = await import('./ProfileSettingsIndex');
const { CollectionList } = await import('@/components/ui/lists/collection/CollectionList');
const { default: ProfileEditScreen } = await import('@/app/(app)/new/pick/profile-edit');
const { LaunchProfileEditForm } = await import('@/components/profiles/edit');
const { createFrontDoorActionExecute } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
const { createEmptyCustomProfile } = await import('@/sync/domains/profiles/profileMutations');

async function setupAcknowledgedSave(options: Readonly<{
    artifacts?: Pick<ArtifactStoreBoundary, 'handle'>;
    initialRecord?: ProfileRecordV1 | ((homeId: string) => ProfileRecordV1);
    holdInitialCatalog?: boolean;
    useProfiles?: boolean;
    teams?: boolean;
    machines?: readonly ReturnType<typeof createPlainMachineRowFixture>[];
}> = {}) {
        await loadSyncSingletonForTests();
        const initial = storage.getState();
        navigation.push.mockClear();
        navigation.replace.mockClear();
        navigation.back.mockClear();
        navigation.dispatch.mockClear();
        alerts.mockClear();
        routeParams.cloneFromProfileId = undefined;
        const acknowledgement = createDeferred<Response>();
        const catalogRelease = createDeferred<void>();
        const displayRefreshStarted = createDeferred<void>();
        const displayRefreshRelease = createDeferred<void>();
        let holdNextCatalogRead = false;
        let holdCatalog = options.holdInitialCatalog ?? false;
        let catalogFailed = false;
        let catalogRequests = 0;
        const rows: Array<{ id: string; revision: number; content: unknown }> = [];
        let writtenId: string | null = null;
        let writtenRecord: ProfileRecordV1 | null = null;
        let writtenRevision = 1;
        const connection = await restoreServerAccountForTest({
            serverUrl: options.teams ? `https://profile-team-${crypto.randomUUID()}.example.test` : 'https://profile-save.example.test',
            accountId: 'alice',
            ...(typeof options.initialRecord === 'function' ? { serverIdentityId: 'srv_profile_save_inventory_test' } : {}),
            prepareHome: async (home) => {
                const record = typeof options.initialRecord === 'function'
                    ? options.initialRecord(home.id) : options.initialRecord;
                if (record) rows.push({ id: record.id, revision: 1, content: { t: 'plain', v: record } });
            },
            ...(options.machines ? { configureSocket: (socket: Parameters<typeof configureConnectedServerSocketBoundary>[0]) => {
                configureConnectedServerSocketBoundary(socket);
                socket.emitWithAck = vi.fn(async (event: string) => event === SOCKET_RPC_EVENTS.CALL
                    ? { ok: false, error: 'Machine catalog is not served by this fixture', errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND }
                    : {});
            } } : {}),
            request: async (url, init) => {
            const path = new URL(String(url)).pathname;
            if (path === '/v1/machines') return Response.json(options.machines ?? []);
            if (options.machines) {
                const findMachine = (id: string) => options.machines?.find(machine => machine.id === id) ?? null;
                if (path === '/v1/machines/read-batch' && init?.method === 'POST') {
                    return createMachineReadBatchResponseFixture(init.body, findMachine);
                }
                const id = /^\/v1\/machines\/([^/]+)$/.exec(path)?.[1];
                const machine = id === undefined ? null : findMachine(decodeURIComponent(id));
                if (machine && (init?.method ?? 'GET') === 'GET') return Response.json({ machine });
            }
            if (path === '/v1/features') return Response.json(createRootLayoutFeaturesResponse({
                ...(options.teams ? { features: { teams: { enabled: true } } } : {}),
            }));
            if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
            if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 0 });
            if (path === '/v2/account/settings') return Response.json({ version: 1, content: { t: 'plain',
                v: {
                    ...(options.useProfiles === undefined ? {} : { useProfiles: options.useProfiles }),
                    ...(options.teams ? { actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1,
                        approvalWaivedSurfaces: { 'launch_profiles.create': ['ui'] },
                    }) } : {}),
                } } });
            const artifactResponse = options.artifacts?.handle(`${path}${new URL(String(url)).search}`, init);
            if (artifactResponse) return artifactResponse;
            // An exact-kind read (shared launch Profiles) answers the filtered envelope.
            if (path === '/v1/artifacts') return createArtifactListHttpResponse(new URL(String(url)), []);
            if (path === '/v1/account/authoring-memory') return Response.json({ rows: [] });
            if (path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return Response.json({ status: 'listed', rows: [], coverage: 'complete' });
            if (path === PROFILE_TRANSFER_ROUTE_V1) return Response.json({ status: 'absent' });
            if (path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json({ status: 'ready', revision: 3 });
            if (path === PROFILE_ROWS_ROUTE_V1) {
                catalogRequests++;
                if (holdNextCatalogRead) {
                    holdNextCatalogRead = false;
                    displayRefreshStarted.resolve();
                    await displayRefreshRelease.promise;
                }
                if (holdCatalog) await catalogRelease.promise;
                if (catalogFailed) return new Response(null, { status: 503 });
                return Response.json({ status: 'listed', rows, nextCursor: null, complete: true,
                    diagnostics: [], referenceGuardRevision: 3, transferControl: { status: 'absent' } });
            }
            if (path === PROFILE_RECORD_READ_ROUTE_V1) {
                const { id } = JSON.parse(String(init?.body)) as { id: string };
                const row = rows.find(entry => entry.id === id);
                return Response.json(ProfileRowReadWithTransferV1Schema.parse({
                    transferControl: { status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, phase: 'active',
                        sourceSettingsVersion: 1, migratedLogicalRevision: 1, inventory: [] } } },
                    row: row ? { status: 'present', revision: row.revision, content: row.content } : { status: 'absent' } }));
            }
            if (path === PROFILE_RECORDS_ROUTE_V1) {
                const mutation = ProfileRowMutationV1Schema.parse(JSON.parse(String(init?.body)));
                writtenId = mutation.id;
                writtenRecord = mutation.content?.t === 'plain' ? mutation.content.v : null;
                writtenRevision = (rows.find(row => row.id === mutation.id)?.revision ?? 0) + 1;
                const stored = rows.find(row => row.id === mutation.id);
                if (stored && mutation.expectedRevision !== stored.revision) {
                    return Response.json({ status: 'conflict', revision: stored.revision });
                }
                const response = await acknowledgement.promise;
                const outcome: unknown = await response.clone().json();
                if (typeof outcome === 'object' && outcome !== null && 'status' in outcome && outcome.status === 'updated') {
                    const index = rows.findIndex(row => row.id === mutation.id);
                    const row = { id: mutation.id, revision: writtenRevision, content: mutation.content };
                    if (index === -1) rows.push(row);
                    else rows[index] = row;
                }
                return response;
            }
            return new Response(null, { status: 404 });
        } });
        onTestFinished(async () => {
            catalogRelease.resolve();
            displayRefreshRelease.resolve();
            acknowledgement.resolve(Response.json({ status: 'conflict', revision: 1 }));
            await connection.dispose();
            resetProfileCatalogEngineForTests();
            resetProfileCatalogSnapshotsForTests();
            storage.setState(initial, true);
        });
        const scope = { serverId: connection.home.id, accountId: 'alice' };
        storage.getState().activateProfileScope(scope);
        if (!options.holdInitialCatalog) await refreshProfileCatalog(scope);
        return {
            scope,
            catalogRequests: () => catalogRequests,
            loadCatalog: () => { holdCatalog = false; catalogRelease.resolve(); },
            failCatalog: () => { catalogFailed = true; holdCatalog = false; catalogRelease.resolve(); },
            recoverCatalog: () => { catalogFailed = false; },
            retire: () => connection.dispose(),
            refreshWhilePending: () => { holdCatalog = true; return refreshProfileCatalog(scope); },
            holdDisplayRefresh: () => {
                holdNextCatalogRead = true;
                return { started: displayRefreshStarted.promise, completed: refreshProfileCatalog(scope),
                    release: () => displayRefreshRelease.resolve() };
            },
            catalog: () => getProfileCatalogSnapshot(scope),
            writtenId: () => writtenId,
            writtenRecord: () => writtenRecord,
            acknowledge: () => acknowledgement.resolve(Response.json({ status: 'updated', revision: writtenRevision, cursor: 1, referenceGuardRevision: 3 })),
            refuse: () => acknowledgement.resolve(Response.json({ status: 'conflict', revision: 1 })),
            /** Another window saved first: the row the Home holds moves on, and so does its revision. */
            changeElsewhere: (record: ProfileRecordV1) => {
                const row = rows.find(entry => entry.id === record.id)!;
                row.revision += 1;
                row.content = { t: 'plain', v: record };
            },
        };
}

/** Starts, then reads what the opened New Session draft really holds: a docked composer reads its draft, never the route's Preset. */
async function presetInStartedDraft(screen: Awaited<ReturnType<typeof renderScreen>>, scope: { serverId: string; accountId: string }) {
    const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    navigation.push.mockClear();
    await screen.pressByTestIdAsync('settings.profiles.detail.start');
    let presetId: string | null | undefined;
    await vi.waitFor(() => {
        const opened = navigation.push.mock.lastCall?.[0] as { params?: { draftId?: string } } | undefined;
        presetId = opened?.params?.draftId ? readNewSessionDraftFromRepository({ scope, draftId: opened.params.draftId })?.selectedProfileId : undefined;
        expect(presetId).toBeTruthy();
    });
    return presetId;
}

function teamPresetArtifactBoundary(team: ReturnType<typeof teamSummaryFixture>, owners: unknown[]) {
    const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'alice', encryptionMode: 'plain' });
    return { ...artifacts, handle: (path: string, init?: RequestInit) => {
        const { pathname } = new URL(path, 'https://profile-save.example.test');
        if (pathname === '/v1/teams/list') return Promise.resolve(Response.json({ items: [team], nextCursor: null }));
        if (pathname === '/v1/artifacts' && init?.method === 'POST') {
            const request = z.object({ id: z.string(), owner: z.optional(ArtifactOwnerV1Schema) }).parse(JSON.parse(String(init.body)));
            const owner = request.owner;
            if (owner?.kind === 'team') {
                owners.push(owner);
                return (async () => {
                    const response = await artifacts.handle(path, init);
                    if (!response?.ok) return response ?? new Response(null, { status: 500 });
                    const { ownerAccountId: _ownerAccountId, ...stored } = artifacts.read(request.id)!;
                    const row = { ...stored, owner, ownerDisplayName: team.name, access: 'admin' as const,
                        canManageGrants: true, canDelete: true, sharedTeamIds: [team.id], sharedWithTeamScope: 'team' as const };
                    artifacts.replaceStoredRow(row);
                    artifacts.seedAccountGrant(row.id, 'alice', 'admin');
                    return Response.json({ ...projectArtifactBoundaryReadRow(row), created: true });
                })();
            }
        }
        return artifacts.handle(path, init);
    } };
}

describe('Profile editor acknowledged save', () => {
    it('shows the pinned Machine’s Organization permission ceiling and offers a lower Preset choice', async () => {
        const organizationPolicy = parseOrganizationPolicyV1(JSON.stringify({
            schemaVersion: 3, organization: 'Acme', limits: { permissionCeiling: 'default' },
        }));
        const managedMachine = createMachineFixture({
            id: 'acme-devbox',
            active: false,
            metadata: createMachineMetadataFixture({
                organizationPolicySummaryV1: projectOrganizationPolicyMachineSummaryV1(organizationPolicy),
            }),
        });
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({
            machines: [
                createPlainMachineRowFixture({
                    id: 'personal-devbox', accountId: 'alice',
                    machine: createMachineFixture({ id: 'personal-devbox', active: false }),
                }),
                createPlainMachineRowFixture({ id: managedMachine.id, accountId: 'alice', machine: managedMachine }),
            ],
            initialRecord: (homeId) => ({
                v: 1, id: profile.id, definition: { kind: 'inline', profile: {
                    ...profile, placement: { fixed: { serverId: homeId, machineId: managedMachine.id }, directory: '/work/release' },
                } },
                enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
            }),
        });
        await vi.waitFor(() => expect(resolveServerScopedMachine(storage.getState(), save.scope.serverId, managedMachine.id)
            ?.metadata?.organizationPolicySummaryV1).toMatchObject({ status: 'managed', organization: 'Acme' }));
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(
            t('profilesPage.permissionLimit', { organization: 'Acme', mode: getPermissionModeLabel('default') })));
        await screen.pressByTestIdAsync('profile-routing.permissions.header');
        const menus = screen.findAllByType(DropdownMenu)
            .map(node => node.props.items.map((item: { id: string }) => item.id))
            .filter(ids => ids.includes('read-only'));
        expect(menus.length).toBeGreaterThan(0);
        for (const offered of menus) {
            expect(offered).toContain('default');
            expect(offered).not.toContain('yolo');
        }
        expect(save.writtenRecord()).toBeNull();
    });

    it('chooses a replacement Machine for a removed Preset pin and saves it', async () => {
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({ initialRecord: () => ({
            v: 1, id: profile.id, definition: { kind: 'inline', profile: {
                ...profile, placement: { fixed: { serverId: 'srv_profile_save_inventory_test', machineId: 'old-machine' }, directory: '/work/release' },
            } },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        }) });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);
        vi.mocked(Modal.show).mockClear();
        const start = () => screen.findHostByTestId('settings.profiles.detail.start');
        await vi.waitFor(() => expect(start()?.props.accessibilityHint ?? start()?.props['aria-description'])
            .toBe(t('machine.removedMachine')));
        await screen.pressByTestIdAsync('profile-slim-placement');
        await vi.waitFor(() => expect(screen.findHostByTestId('profile-slim-placement:choose-machine')).not.toBeNull());
        await screen.pressByTestIdAsync('profile-slim-placement:choose-machine');
        await vi.waitFor(() => expect(Modal.show).toHaveBeenCalled());
        const opened = vi.mocked(Modal.show).mock.lastCall?.[0];
        expect(opened).toBeDefined();
        if (!opened) throw new Error('Expected the shared Machine picker');
        const picker = await renderScreen(React.createElement(opened.component, {
            ...opened.props, onClose: () => undefined, setChrome: () => undefined,
        }));
        expect(picker.findByTestId('new-session-machine-list')).not.toBeNull();
        expect(navigation.push).not.toHaveBeenCalled();
        expect(save.writtenRecord()).toBeNull();

        // The picker answers with the Machine's name beside its identity.
        const target = { serverId: save.scope.serverId, machineId: 'new-machine' };
        await act(async () => { opened.props!.onSelect({ ...target, machineDisplayName: 'New Mac' }); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenRecord()).not.toBeNull());
        expect(alerts).not.toHaveBeenCalled();
        const written = save.writtenRecord()?.definition;
        expect(written?.kind === 'inline' ? written.profile : null).toMatchObject({ placement: { fixed: target } });
    });

    it('disables Start when the Preset pin is absent from the settled Home inventory', async () => {
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({ initialRecord: () => ({
            v: 1, id: profile.id, definition: { kind: 'inline', profile: {
                ...profile, placement: { fixed: { serverId: 'srv_profile_save_inventory_test', machineId: 'old-machine' }, directory: '/work/release' },
            } },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        }) });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);

        const start = () => screen.findHostByTestId('settings.profiles.detail.start');
        expect(start()).toBeTruthy();
        expect(screen.findByTestId('profile-slim-placement-directory')).not.toBeNull();
        await vi.waitFor(() => expect(start()?.props.accessibilityHint ?? start()?.props['aria-description'])
            .toBe(t('machine.removedMachine')));
        await screen.pressByTestIdAsync('settings.profiles.detail.start');
        expect(navigation.push).not.toHaveBeenCalled();
        expect(save.writtenRecord()).toBeNull();
    });

    it('shows Last used for the saved Preset from authoring memory', async () => {
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({ initialRecord: {
            v: 1, id: profile.id, definition: { kind: 'inline', profile },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        storage.getState().applyAuthoringMemory({ lastUsedProfile: profile.id });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);

        expect(screen.findByTestId('settings.profiles.detail.lastUsed')).not.toBeNull();
        expect(save.writtenRecord()).toBeNull();
    });

    it('opens the ordinary composer with the saved Preset without editing the record', async () => {
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({ initialRecord: {
            v: 1, id: profile.id, definition: { kind: 'inline', profile },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);

        expect(await presetInStartedDraft(screen, save.scope)).toBe(profile.id);
        expect(save.writtenRecord()).toBeNull();
    });

    it('keeps a saved Preset readable offline and opens its existing Start entry point', async () => {
        const profile = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const save = await setupAcknowledgedSave({ initialRecord: {
            v: 1, id: profile.id, definition: { kind: 'inline', profile },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        const changeConnectivity = (status: 'online' | 'offline') => act(() => {
            storage.getState().setEndpointConnectivity({
                status, reason: null, attempt: 1, nextRetryAt: null, lastConnectedAt: 1_000,
                lastDisconnectedAt: status === 'offline' ? 2_000 : null, lastErrorMessage: null,
            });
        });
        changeConnectivity('online');
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />);

        const name = () => screen.findByTestId('profile-slim-name');
        expect(name()?.props.value).toBe(profile.name);
        changeConnectivity('offline');
        expect(screen.findByTestId('settings.profiles.detail.offline'),
            'the mounted editor reacts to the Home becoming offline').not.toBeNull();
        expect(screen.getTextContent()).toContain(profile.name);
        expect(name() === null || name()?.props.editable === false).toBe(true);
        expect(screen.findHostByTestId('settings.profiles.detail.save')).toBeNull();
        expect(await presetInStartedDraft(screen, save.scope)).toBe(profile.id);
        expect(save.writtenId()).toBeNull();

        changeConnectivity('online');
        expect(screen.findByTestId('settings.profiles.detail.offline')).toBeNull();
        expect(name()?.props.value).toBe(profile.name);
        expect(name()?.props.editable).not.toBe(false);

        act(() => { screen.changeTextByTestId('profile-slim-name', 'Unsaved release setup'); });
        changeConnectivity('offline');
        expect(screen.findHostByTestId('settings.profiles.detail.save')).toBeNull();
        changeConnectivity('online');
        expect(name()?.props.value).toBe('Unsaved release setup');
        expect(save.writtenId()).toBeNull();
    });

    it('offers the shared Tools control for a Preset pinned to a Machine and directory', async () => {
        const save = await setupAcknowledgedSave();
        const profile = { ...createEmptyCustomProfile(), preferredAgentTargetKey: 'agent:happier.agent.claude/claude',
            placement: { fixed: { serverId: save.scope.serverId, machineId: 'tools-machine' }, directory: '/work/repo' } };
        const screen = await renderScreen(<LaunchProfileEditForm profile={profile} machineId={null} scope={save.scope}
            onSave={() => true} onCancel={() => {}} />);

        expect(screen.findByTestId('profile-slim-placement-directory')).not.toBeNull();
        expect(screen.findByTestId('profile-slim-tools')).not.toBeNull();
        expect(screen.findByTestId('profile-skill-seeds:add')).toBeNull();
    });

    it('opens a cold built-in Work Preset without loading Account catalog rows until Duplicate opens the editor', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: 'builtin:work' }} />);
        expect(save.catalogRequests()).toBe(0);
        expect(screen.findByTestId('profile-slim-name')).toBeNull();
        expect(screen.findByTestId('settings.profiles.detail.save')).toBeNull();
        await screen.pressByTestIdAsync('settings.profiles.detail.duplicate');
        expect(navigation.replace).toHaveBeenCalledWith('/settings/profiles/new?cloneFrom=builtin%3Awork');
        await act(async () => { screen.unmount(); });
        const duplicate = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: 'builtin:work' }} />);
        await vi.waitFor(() => expect(save.catalogRequests()).toBe(1));
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(duplicate.findByTestId('profile-slim-name')).not.toBeNull());
        expect(save.catalogRequests()).toBe(1);
        expect(save.writtenRecord()).toBeNull();
    });

    it.each(['saved detail', 'wide collection rail'] as const)('loads the cold Account catalog for %s', async surface => {
        const profile = { ...createEmptyCustomProfile(), name: 'Research' };
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true, initialRecord: {
            v: 1, id: profile.id, definition: { kind: 'inline', profile },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        const screen = await renderScreen(surface === 'saved detail'
            ? <ProfileDetailScreen target={{ kind: 'profile', profileId: profile.id }} />
            : <ProfileCollectionRail />);
        await vi.waitFor(() => expect(save.catalogRequests()).toBe(1));
        await act(async () => { save.loadCatalog(); });
        const visibleId = surface === 'saved detail' ? 'settings.profiles.detail.header' : `settings.profiles.row.${profile.id}`;
        await vi.waitFor(() => expect(screen.findByTestId(visibleId)).not.toBeNull());
        expect(save.catalogRequests()).toBe(1);
    });

    it('saves the composer setup through the collection and selects it without changing the message', async () => {
        const save = await setupAcknowledgedSave();
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        const draftId = 'c5dbb2a7-6d3e-4e8d-a6bf-165ca6a3d8d1';
        await prepareSessionDraftPersistenceStorage();
        writeNewSessionDraftToRepository({ scope: save.scope, draftId, draft: {
            input: 'Keep this composer message private',
            agentType: 'claude', agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
            permissionMode: 'read-only', permissionModeExplicit: true,
            selectedProfileId: null, selectedMachineId: null, selectedPath: null, selectedSecretId: null,
            directoryKind: 'managed', placementExplicit: true,
            acpSessionModeId: null, updatedAt: 1,
        }, materializationIntent: 'userEdit' });
        const target = { kind: 'draft' as const, cloneFrom: null, fromDraftId: draftId, fromDraftScope: save.scope };
        const screen = await renderScreen(<ProfileDetailScreen target={target} />);
        await vi.waitFor(() => expect(screen.findByTestId('profile-slim-name')).not.toBeNull());
        expect(screen.findByType(LaunchProfileEditForm).props.profile).toMatchObject({
            defaultPermissionModeByTargetKey: { 'agent:happier.agent.claude/claude': 'read-only' },
            placement: { kind: 'managed' },
        });
        expect(screen.findByTestId('profile-slim-placement-directory')).toBeNull();
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Docs work'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenRecord()?.definition).toMatchObject({ kind: 'inline', profile: {
            name: 'Docs work', defaultPermissionModeByTargetKey: { 'agent:happier.agent.claude/claude': 'read-only' },
            placement: { kind: 'managed' },
        } }));
        expect(JSON.stringify(save.writtenRecord())).not.toContain('Keep this composer message private');
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope: save.scope, draftId })).toMatchObject({
            input: 'Keep this composer message private', selectedProfileId: save.writtenId(),
        }));
        expect(navigation.back).toHaveBeenCalledOnce();
    });

    it('saves and returns through the originating Account while another Home is focused', async () => {
        const { getActiveServerAccountScope } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { readNewSessionDraftFromRepository, writeNewSessionDraftToRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        const { newProfileFromComposerRoute } = await import('./profileCollectionRoutes');
        const { default: NewProfileRoute } = await import('@/app/(app)/settings/profiles/new');
        const initial = storage.getState();
        const writes: Array<Readonly<{ home: string; accountId: string | null; id: string }>> = [];
        const homes = await serveAccountHomes({
            homes: [
                { key: 'origin', serverUrl: 'https://preset-origin.test', accountId: 'draft-author' },
                { key: 'focused', serverUrl: 'https://preset-focused.test', accountId: 'focused-user' },
            ],
            route: ({ home, accountId, path, body, url }) => {
                if (path === '/v1/features') return Response.json(createRootLayoutFeaturesResponse());
                if (path === '/v1/machines') return Response.json([]);
                if (path === '/v1/artifacts') return createArtifactListHttpResponse(url, []);
                if (path === '/v1/account/authoring-memory') return Response.json({ rows: [] });
                if (path === PROFILE_TRANSFER_ROUTE_V1) return Response.json({ status: 'absent' });
                if (path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json({ status: 'ready', revision: 3 });
                if (path === PROFILE_ROWS_ROUTE_V1) return Response.json({ status: 'listed', rows: [],
                    nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 3,
                    transferControl: { status: 'absent' } });
                if (path === PROFILE_RECORDS_ROUTE_V1) {
                    const mutation = ProfileRowMutationV1Schema.parse(body);
                    writes.push({ home, accountId, id: mutation.id });
                    return Response.json({ status: 'updated', revision: 1, cursor: 1, referenceGuardRevision: 3 });
                }
            },
        });
        onTestFinished(async () => {
            await homes.dispose();
            resetProfileCatalogEngineForTests();
            resetProfileCatalogSnapshotsForTests();
            storage.setState(initial, true);
            routeParams.newProfile = undefined;
            navigation.composerOnStack = true;
        });
        navigation.composerOnStack = false;
        navigation.replace.mockClear();
        const scope = { serverId: homes.homes.origin!.id, accountId: 'draft-author' };
        const focusedScope = { serverId: homes.homes.focused!.id, accountId: 'focused-user' };
        await vi.waitFor(() => expect(getActiveServerAccountScope()).toEqual(focusedScope));
        await prepareSessionDraftPersistenceStorage();
        const draftId = '40153ff5-8ac3-4ad9-8488-923ff06cf8a8';
        writeNewSessionDraftToRepository({ scope, draftId, draft: {
            input: 'Originating draft',
            agentType: 'claude', agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
            permissionMode: 'read-only', permissionModeExplicit: true,
            selectedProfileId: null, selectedMachineId: null, selectedPath: null, selectedSecretId: null,
            directoryKind: 'managed', placementExplicit: true, acpSessionModeId: null, updatedAt: 1,
        }, materializationIntent: 'userEdit' });
        routeParams.newProfile = Object.fromEntries(new URL(newProfileFromComposerRoute(draftId, scope), 'https://app.test').searchParams);
        const screen = await renderScreen(<NewProfileRoute />);
        await vi.waitFor(() => expect(screen.findByTestId('profile-slim-name')).not.toBeNull());
        expect(screen.findByType(LaunchProfileEditForm).props.scope).toEqual(scope);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Origin Preset'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(readNewSessionDraftFromRepository({ scope, draftId })?.selectedProfileId).toBeTruthy());
        const presetId = readNewSessionDraftFromRepository({ scope, draftId })!.selectedProfileId;
        expect(writes).toEqual([{ home: 'origin', accountId: scope.accountId, id: presetId }]);
        expect(navigation.replace).toHaveBeenCalledWith(expect.objectContaining({
            pathname: '/new', params: expect.objectContaining({ draftId, profileId: presetId,
                draftServerId: scope.serverId, draftAccountId: scope.accountId }),
        }), undefined);
        expect(getActiveServerAccountScope()).toEqual(focusedScope);
    });

    it('isolates draft title publication and retirement between profile destinations', async () => {
        await setupAcknowledgedSave({});
        const { ProfileSettingsLayout } = await import('./ProfileSettingsLayout');
        const { DestinationInstanceHost } = await import('@/components/appShell/workspace/DestinationInstanceHost');
        const { WorkspaceRouteOutlet } = await import('@/components/appShell/workspace/WorkspaceRouteOutlet');
        const { router } = await import('expo-router');
        storage.setState(state => ({ settings: { ...state.settings } }));
        const renderDestination = async (id: string) => {
            const screen = await renderScreen(<DestinationInstanceHost tabId={id} ref={{ kind: 'settings', params: {} }}
                pathname="/settings/profiles/new" navigation={router} focused visible>
                <WorkspaceRouteOutlet.Provider value={<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />}>
                    <ProfileSettingsLayout />
                </WorkspaceRouteOutlet.Provider>
            </DestinationInstanceHost>);
            await act(async () => { invokeTestInstanceHandler(screen.findHostByTestId('settings-profiles-layout'), 'onLayout', {
                nativeEvent: { layout: { x: 0, y: 0, width: 1440, height: 1000 } },
            }); });
            return screen;
        };
        const first = await renderDestination('first-profile');
        await act(async () => { first.changeTextByTestId('profile-slim-name', 'First profile'); });
        const second = await renderDestination('second-profile');
        await act(async () => { second.changeTextByTestId('profile-slim-name', 'Second profile'); });
        const titles = (screen: typeof first) => screen.findAll(node => node.props.testID === 'settings.profiles.rail.draft'
            && typeof node.props.title === 'string').map(node => node.props.title);
        expect(titles(first)).toContain('First profile');
        expect(titles(first)).not.toContain('Second profile');
        expect(titles(second)).toContain('Second profile');
        await act(async () => { second.unmount(); });
        expect(titles(first)).toContain('First profile');
    });

    it('keeps the collection rail loading before inventory arrives and retains it during refresh', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true, initialRecord: { v: 1, id: source.id,
            definition: { kind: 'inline', profile: source }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} } });
        const screen = await renderScreen(<ProfileCollectionRail />);
        expect(screen.tree.findByTestId('settings.profiles.rail.loading')).not.toBeNull();
        expect(screen.tree.findByType(CollectionList).props.count).toBeUndefined();
        expect(screen.tree.findByTestId(`settings.profiles.row.${source.id}`)).toBeNull();
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId(`settings.profiles.row.${source.id}`)).not.toBeNull());
        expect(screen.tree.findByTestId('settings.profiles.rail.loading')).toBeNull();
        const count = screen.tree.findByType(CollectionList).props.count;
        let refresh: Promise<void> = Promise.resolve();
        await act(async () => { refresh = save.refreshWhilePending(); });
        expect(screen.tree.findByTestId(`settings.profiles.row.${source.id}`)).not.toBeNull();
        expect(screen.tree.findByType(CollectionList).props.count).toBe(count);
        await act(async () => { save.loadCatalog(); await refresh; });
    });

    it('renders the standalone collection loading, then the default environment and built-ins for an empty Account', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        storage.setState(state => ({ settings: { ...state.settings } }));
        const page = await renderScreen(<ProfileSettingsIndex />);
        const rail = await renderScreen(<ProfileCollectionRail />);
        expect(page.tree.findHostByTestId('settings.profiles.collection.loading'), page.getTextContent()).not.toBeNull();
        expect(rail.tree.findHostByTestId('settings.profiles.row.defaultEnvironment')).toBeNull();
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(rail.tree.findHostByTestId('settings.profiles.row.defaultEnvironment')).not.toBeNull());
        expect(page.tree.findHostByTestId('settings.profiles.collection.loading')).toBeNull();
        const builtInPresets = listBuiltInSessionPresets();
        for (const preset of builtInPresets) {
            expect(rail.findByTestId(`settings.profiles.row.${preset.id}`)).not.toBeNull();
        }
        expect(rail.tree.findByType(CollectionList).props.count).toBe(1 + builtInPresets.length);
    });

    it('keeps the header to Save and the menu: whether pickers offer the profile is a menu action', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const record: ProfileRecordV1 = { v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} };
        await setupAcknowledgedSave({ initialRecord: record });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        await vi.waitFor(() => expect(screen.findAll((node) => node.props.testID === 'settings.profiles.detail.menu').length).toBeGreaterThan(0));
        expect(screen.findAll((node) => node.props.testID === 'settings.profiles.detail.enabled' && 'onValueChange' in node.props)).toHaveLength(0);
        const menu = screen.findAll((node) => node.props.testID === 'settings.profiles.detail.menu' && Array.isArray(node.props.actions)).at(0);
        expect(menu?.props.actions.map((action: { id: string }) => action.id)).toContain('enabled');
    });

    it('keeps Save disabled on a new draft until it has a name, instead of refusing the press with an alert', async () => {
        await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        const saveDisabled = () => screen.findAll((node) => node.props.testID === 'settings.profiles.detail.save'
            && typeof node.props.disabled === 'boolean').at(0)?.props.disabled;
        expect(saveDisabled()).toBe(true);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', '   '); });
        expect(saveDisabled()).toBe(true);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        expect(saveDisabled()).toBe(false);
        expect(alerts).not.toHaveBeenCalled();
    });

    it('saves a named Preset directly for the Team selected in the draft', async () => {
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team',
            capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
        const createOwners: unknown[] = [];
        const artifacts = teamPresetArtifactBoundary(team, createOwners);
        const save = await setupAcknowledgedSave({ teams: true, artifacts });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Release setup'); });
        await screen.pressByTestIdAsync('settings.profiles.draft.owner.trigger');
        await vi.waitFor(() => expect(screen.findHostByTestId(`settings.profiles.draft.owner:${team.id}`)).not.toBeNull());
        await screen.pressByTestIdAsync(`settings.profiles.draft.owner:${team.id}`);
        await vi.waitFor(() => {
            expect(screen.findHostByTestId(`settings.profiles.draft.owner:${team.id}`)).toBeNull();
            expect(screen.getTextContent()).toContain(team.name);
        });
        await act(async () => {});
        const { PageHeader } = await import('@/components/ui/layout/PageHeader');
        const saveButton = screen.findByType(PageHeader).props.primaryAction;
        expect(saveButton?.disabled).toBe(false);
        let settled: unknown;
        await act(async () => { void Promise.resolve(saveButton?.onPress()).then(value => { settled = value; }); });
        await vi.waitFor(() => expect(createOwners, JSON.stringify({ settled, alerts: alerts.mock.calls, text: screen.getTextContent() }))
            .toEqual([{ kind: 'team', teamId: team.id }]));
        await vi.waitFor(() => expect(navigation.replace).toHaveBeenCalled());
        const created = artifacts.list().map(row => JSON.parse(artifacts.readPlainBody(row.id) ?? 'null'))
            .filter(body => body?.kind === LAUNCH_PROFILE_ARTIFACT_KIND_V1);
        expect(created).toEqual([expect.objectContaining({ profile: expect.objectContaining({ name: 'Release setup' }) })]);
        expect(save.writtenId()).toBeNull();
    });

    it('returns to the Team Presets after canceling or saving a Team-origin draft on its Home', async () => {
        const { getActiveServerAccountScope } = await import('@/sync/domains/scope/activeServerAccountScope');
        const { WorkspaceRouteBody: NewProfileRoute } = await import('@/app/(app)/settings/profiles/new');
        const { teamArtifactCreatePath, teamSharedKindPath } = await import('@/components/settings/teams/teamsRoutes');
        const team = teamSummaryFixture({ id: 'release-team', name: 'Origin Release Team',
            capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
        const owners: unknown[] = [];
        const artifacts = teamPresetArtifactBoundary(team, owners);
        const initial = storage.getState();
        const homes = await serveAccountHomes({
            homes: [
                { key: 'origin', serverUrl: 'https://team-preset-origin.test', accountId: 'alice', currentAccount: true,
                    settings: { actionsSettingsV1: ActionsSettingsV1Schema.parse({ v: 1,
                        approvalWaivedSurfaces: { 'launch_profiles.create': ['ui'] },
                    }) } },
                { key: 'focused', serverUrl: 'https://team-preset-focused.test', accountId: 'bob', currentAccount: true },
            ],
            route: ({ home, method, path, body, url }) => {
                if (path === '/v1/features') return Response.json(createRootLayoutFeaturesResponse({ features: { teams: { enabled: true } } }));
                if (path === '/v1/machines') return Response.json([]);
                if (home === 'origin') {
                    const response = artifacts.handle(`${path}${url.search}`, { method,
                        body: body === undefined ? undefined : JSON.stringify(body) });
                    if (response) return response;
                }
                if (path === '/v1/artifacts' && method === 'GET') return createArtifactListHttpResponse(url, []);
                if (path === '/v1/account/authoring-memory') return Response.json({ rows: [] });
                if (path === PROFILE_TRANSFER_ROUTE_V1) return Response.json({ status: 'absent' });
                if (path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json({ status: 'ready', revision: 3 });
                if (path === PROFILE_ROWS_ROUTE_V1) return Response.json({ status: 'listed', rows: [],
                    nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 3,
                    transferControl: { status: 'absent' } });
            },
        });
        onTestFinished(async () => {
            routeParams.newProfile = undefined;
            await homes.dispose();
            resetProfileCatalogEngineForTests();
            resetProfileCatalogSnapshotsForTests();
            storage.setState(initial, true);
        });
        const address = { serverId: homes.homes.origin!.id, teamId: team.id };
        const focusedScope = { serverId: homes.homes.focused!.id, accountId: 'bob' };
        await vi.waitFor(() => expect(getActiveServerAccountScope()).toEqual(focusedScope));
        navigation.replace.mockClear();
        const returnHref = teamSharedKindPath(address, 'presets');
        routeParams.newProfile = Object.fromEntries(new URL(teamArtifactCreatePath('/settings/profiles/new', address), 'https://app.test').searchParams);

        const canceled = await renderScreen(<NewProfileRoute />);
        await vi.waitFor(() => expect(canceled.findByTestId('settings.profiles.detail.cancel')).not.toBeNull());
        await canceled.pressByTestIdAsync('settings.profiles.detail.cancel');
        expect(navigation.replace).toHaveBeenCalledWith(returnHref, undefined);
        expect(artifacts.list()).toEqual([]);
        await canceled.unmount();
        navigation.replace.mockClear();

        const screen = await renderScreen(<NewProfileRoute />);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(team.name));
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Release setup'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(returnHref, undefined));
        expect(owners).toEqual([{ kind: 'team', teamId: team.id }]);
        expect(artifacts.list().map(row => JSON.parse(artifacts.readPlainBody(row.id) ?? 'null'))).toEqual([
            expect.objectContaining({ kind: LAUNCH_PROFILE_ARTIFACT_KIND_V1, profile: expect.objectContaining({ name: 'Release setup' }) }),
        ]);
        expect(getActiveServerAccountScope()).toEqual(focusedScope);
    });

    it('groups the loaded Team and personal Presets and filters them without another Home read', async () => {
        const personal = { ...createEmptyCustomProfile(), name: 'Private setup' };
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team',
            capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
        const artifacts = teamPresetArtifactBoundary(team, []);
        const shared = { ...createEmptyCustomProfile(), name: 'Team setup' };
        const content = { kind: LAUNCH_PROFILE_ARTIFACT_KIND_V1, profile: shared, secretBindings: {} } as const;
        const header = buildLaunchProfileArtifactHeaderV1(content);
        const { ownerAccountId: _ownerAccountId, ...stored } = createPlainArtifactHttpFixture({
            id: 'release-team-preset', header: { title: shared.name, ...header }, rawHeader: header, title: shared.name,
            body: JSON.stringify(content), isDecrypted: true, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'alice');
        artifacts.replaceStoredRow({ ...stored, owner: { kind: 'team', teamId: team.id }, ownerDisplayName: team.name,
            access: 'admin', canManageGrants: true, canDelete: true, sharedTeamIds: [team.id], sharedWithTeamScope: 'team' });
        artifacts.seedAccountGrant(stored.id, 'alice', 'admin');
        let reads = 0;
        await setupAcknowledgedSave({ teams: true, initialRecord: { v: 1, id: personal.id,
            definition: { kind: 'inline', profile: personal }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} },
            artifacts: { handle: (path, init) => {
                if (path.startsWith('/v1/artifacts?')) reads++;
                return artifacts.handle(path, init);
            } } });
        const rail = await renderScreen(<ProfileCollectionRail />);
        expect(rail.getTextContent()).toContain(personal.name);
        expect(rail.getTextContent()).toContain(shared.name);
        expect(rail.getTextContent()).toContain(t('crews.fromTeam', { name: team.name }));
        const before = reads;
        await rail.pressByTestIdAsync('settings.profiles.ownerFilter');
        await rail.pressByTestIdAsync(`settings.profiles.ownerFilter:team:${team.id}`);
        expect(rail.getTextContent()).toContain('Team setup');
        expect(rail.getTextContent()).not.toContain(personal.name);
        expect(reads).toBe(before);
    });

    it('saves a named secret requirement and deletes the reviewed Team Preset without a private row', async () => {
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team' });
        const artifacts = teamPresetArtifactBoundary(team, []);
        const shared = { ...createEmptyCustomProfile(), name: 'Team setup' };
        const content = { kind: LAUNCH_PROFILE_ARTIFACT_KIND_V1, profile: shared, secretBindings: {} } as const;
        const header = buildLaunchProfileArtifactHeaderV1(content);
        const { ownerAccountId: _ownerAccountId, ...stored } = createPlainArtifactHttpFixture({
            id: 'release-team-preset', header: { title: shared.name, ...header }, rawHeader: header, title: shared.name,
            body: JSON.stringify(content), isDecrypted: true, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'alice');
        artifacts.replaceStoredRow({ ...stored, owner: { kind: 'team', teamId: team.id }, ownerDisplayName: team.name,
            access: 'admin', canManageGrants: true, canDelete: true, sharedTeamIds: [team.id], sharedWithTeamScope: 'team' });
        artifacts.seedAccountGrant(stored.id, 'alice', 'admin');
        await setupAcknowledgedSave({ teams: true, artifacts });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: shared.id }} />);
        await screen.pressByTestIdAsync('profile-environment-add');
        await act(async () => screen.tree.changeTextByTestId('profile-environment-add-name', 'DEPLOY_TOKEN'));
        await act(async () => screen.findByTestId('profile-environment-add-vault')!.props.onValueChange(true));
        await screen.pressByTestIdAsync('profile-environment-add-save');
        await screen.pressByTestIdAsync('settings.profiles.detail.save');

        const saved = JSON.parse(artifacts.readPlainBody(stored.id) ?? 'null');
        expect(saved.profile.envVarRequirements).toEqual([{ name: 'DEPLOY_TOKEN', kind: 'secret', required: true }]);
        expect(saved.profile.extraEnvironmentVariables ?? []).toEqual([]);
        expect(saved.secretBindings).toEqual({});

        vi.mocked(Modal.confirm).mockResolvedValueOnce(true);
        const actions: React.ComponentProps<typeof PageHeaderMenu>['actions'] = screen.findByType(PageHeaderMenu).props.actions;
        const remove = actions.find(action => action.id === 'delete');
        if (!remove) throw new Error('Expected the Team manager to have Delete');
        await act(async () => { await remove.onSelect(); });
        expect(artifacts.read(stored.id)).toBeNull();
    });

    it('keeps a Team Preset readable and copyable for a member with view access', async () => {
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team' });
        const artifacts = teamPresetArtifactBoundary(team, []);
        const shared = { ...createEmptyCustomProfile(), name: 'Team setup' };
        const content = { kind: LAUNCH_PROFILE_ARTIFACT_KIND_V1, profile: shared, secretBindings: {} } as const;
        const header = buildLaunchProfileArtifactHeaderV1(content);
        const { ownerAccountId: _ownerAccountId, ...stored } = createPlainArtifactHttpFixture({
            id: 'release-team-preset', header: { title: shared.name, ...header }, rawHeader: header, title: shared.name,
            body: JSON.stringify(content), isDecrypted: true, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'alice');
        artifacts.replaceStoredRow({ ...stored, owner: { kind: 'team', teamId: team.id }, ownerDisplayName: team.name,
            access: 'view', canManageGrants: false, canDelete: false, sharedTeamIds: [team.id], sharedWithTeamScope: 'team' });
        artifacts.seedAccountGrant(stored.id, 'alice', 'view');
        await setupAcknowledgedSave({ teams: true, artifacts });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: shared.id }} />);
        expect(screen.getTextContent()).toContain(shared.name);
        expect(screen.findHostByTestId('settings.profiles.detail.save')).toBeNull();
        expect(screen.findHostByTestId('profile-slim-name')).toBeNull();
        expect(screen.findHostByTestId('settings.profiles.detail.menu.trigger')).not.toBeNull();
        expect(screen.findByType(PageHeaderMenu).props.actions).not.toContainEqual(expect.objectContaining({ id: 'delete' }));
    });

    it('says why an Account with Home-managed storage cannot open a Team Preset, and opens it when the Home serves it', async () => {
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team' });
        const artifacts = teamPresetArtifactBoundary(team, []);
        const shared = { ...createEmptyCustomProfile(), name: 'Team setup' };
        const content = { kind: LAUNCH_PROFILE_ARTIFACT_KIND_V1, profile: shared, secretBindings: {} } as const;
        const header = buildLaunchProfileArtifactHeaderV1(content);
        const { ownerAccountId: _ownerAccountId, ...stored } = createPlainArtifactHttpFixture({
            id: 'release-team-preset', header: { title: shared.name, ...header }, rawHeader: header, title: shared.name,
            body: JSON.stringify(content), isDecrypted: true, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'alice');
        artifacts.replaceStoredRow({ ...stored, owner: { kind: 'team', teamId: team.id }, ownerDisplayName: team.name,
            access: 'view', canManageGrants: false, canDelete: false, sharedTeamIds: [team.id], sharedWithTeamScope: 'team' });
        artifacts.seedAccountGrant(stored.id, 'alice', 'view');
        // The page's address holds the Preset's own id; the Home only knows the item that contains it.
        let locked: ReturnType<typeof createLockedArtifactHttpHandler> | null = createLockedArtifactHttpHandler({ id: stored.id, kindHint: LAUNCH_PROFILE_ARTIFACT_KIND_V1 });
        const { scope } = await setupAcknowledgedSave({ teams: true, artifacts: { handle: (path, init) => {
            const answer = locked && path.split('?')[0] === '/v1/artifacts' ? Response.json({ items: [locked.row], hasUnclassified: false,
                coverage: { status: 'complete', unclassifiedCount: 0 } }) : locked?.handle(path, init);
            return answer ? Promise.resolve(answer) : artifacts.handle(path, init);
        } } });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: shared.id }} />);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainTitle')));
        expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainBody'));
        expect(screen.findByTestId('settings.profiles.detail.notFound')).toBeNull();

        locked = null;
        await act(async () => { publishHomeAccountChange(scope.serverId, [stored.id], { changeKinds: ['artifact'] }); });
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(shared.name));
        expect(screen.getTextContent()).not.toContain(t('artifacts.browser.locked.plainTitle'));
    });

    it('offers only whole-Team Roles and Crews in Starts as when creating a Team Preset', async () => {
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team',
            capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
        const artifact = (id: string, header: Readonly<Record<string, unknown>>) => createPlainArtifactHttpFixture({
            id, header: { title: id, ...header }, rawHeader: header, title: id, isDecrypted: true,
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'alice');
        const role = artifact('team-role', { kind: ROLE_ARTIFACT_KIND_V1, name: 'Team reviewer' });
        const groupRole = artifact('group-role', { kind: ROLE_ARTIFACT_KIND_V1, name: 'Group reviewer' });
        const crew = artifact('team-crew', { kind: CREW_ARTIFACT_KIND_V1, title: 'Release Crew', v: 1, marks: [], startable: true });
        const personalRole = artifact('personal-role', { kind: ROLE_ARTIFACT_KIND_V1, name: 'Personal reviewer' });
        await setupAcknowledgedSave({ teams: true, artifacts: { handle: path => {
            const url = new URL(path, 'https://profile-save.example.test');
            if (url.pathname === '/v1/teams/list') return Promise.resolve(Response.json({ items: [team], nextCursor: null }));
            if (url.pathname !== '/v1/artifacts') return null;
            if (url.searchParams.get('sharedWithTeamId') !== team.id) {
                return Promise.resolve(createArtifactListHttpResponse(url, [personalRole]));
            }
            return Promise.resolve(Response.json({ items: [
                { ...role, sharedWithTeamScope: 'team' }, { ...groupRole, sharedWithTeamScope: 'group' },
                { ...crew, sharedWithTeamScope: 'team_and_group' },
            ], hasUnclassified: false, coverage: { status: 'complete', unclassifiedCount: 0 } }));
        } } });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await screen.pressByTestIdAsync('settings.profiles.draft.owner.trigger');
        const teamOption = `settings.profiles.draft.owner:${team.id}`;
        await vi.waitFor(() => expect(screen.findHostByTestId(teamOption)).not.toBeNull());
        await screen.pressByTestIdAsync(teamOption);
        await screen.pressByTestIdAsync('profile-slim-starts-as');
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Team reviewer'));
        expect(screen.getTextContent()).toContain('Release Crew');
        expect(screen.getTextContent()).not.toContain('Personal reviewer');
        expect(screen.getTextContent()).not.toContain('Group reviewer');
    });

    it('copies a saved Preset to a Team without updating its private row', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Release prep', description: 'Release checklist' };
        const team = teamSummaryFixture({ id: 'release-team', name: 'Release Team',
            capabilities: teamCapabilitiesFixture({ manageSettings: true }) });
        const owners: unknown[] = [];
        const artifacts = teamPresetArtifactBoundary(team, owners);
        const save = await setupAcknowledgedSave({ teams: true, initialRecord: { v: 1, id: source.id,
            definition: { kind: 'inline', profile: source }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} },
            artifacts });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        const menu = await vi.waitFor(() => {
            const node = screen.findAll((candidate) => candidate.props.testID === 'settings.profiles.detail.menu'
                && Array.isArray(candidate.props.actions)).at(0);
            expect(node).toBeDefined();
            return node!;
        });
        vi.mocked(Modal.show).mockClear();
        await act(async () => { await menu.props.actions.find((action: { id: string }) => action.id === 'copyTo')?.onSelect(); });
        const sheet = vi.mocked(Modal.show).mock.lastCall?.[0];
        expect(sheet?.chrome?.testID).toBe('artifact-copy-destination');
        if (!sheet?.component) throw new Error('Copy to must open the destination sheet');
        const destination = await renderScreen(React.createElement(sheet.component, { ...sheet.props, onClose: () => {} }));
        const option = `artifact-copy-destination:${team.id}`;
        await vi.waitFor(() => expect(destination.findByTestId(option)).toBeTruthy());
        await destination.pressByTestIdAsync(option);
        await destination.pressByTestIdAsync('artifact-copy-destination.copy');
        await vi.waitFor(() => expect(owners).toEqual([{ kind: 'team', teamId: team.id }]));
        const copied = await vi.waitFor(() => {
            const bodies = artifacts.list().map(row => JSON.parse(artifacts.readPlainBody(row.id) ?? 'null'))
                .filter(body => body?.kind === LAUNCH_PROFILE_ARTIFACT_KIND_V1);
            expect(bodies).toHaveLength(1);
            return bodies[0].profile;
        });
        expect(copied.id).not.toBe(source.id);
        expect(copied.description).toBe(source.description);
        expect(save.writtenId()).toBeNull();
    });

    // A disabled Save says why, from the same decision that disables it.
    const saveHint = (screen: Awaited<ReturnType<typeof renderScreen>>) => {
        const button = screen.findHostByTestId('settings.profiles.detail.save');
        return button?.props.accessibilityHint ?? button?.props['aria-description'] ?? null;
    };

    it('tells a new draft its disabled Save needs a name, and drops the reason once it has one', async () => {
        await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        expect(saveHint(screen)).toBe(t('profilesPage.saveNeedsName'));
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        expect(saveHint(screen)).toBeNull();
    });

    it('tells a saved profile its disabled Save has no changes to save', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const record: ProfileRecordV1 = { v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} };
        await setupAcknowledgedSave({ initialRecord: record });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        await vi.waitFor(() => expect(saveHint(screen)).toBe(t('profilesPage.saveNoChanges')));
    });

    it('awaits the pending catalog through the canonical save owner without refusing the new draft', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        expect(save.writtenId()).toBeNull();
        expect(alerts).not.toHaveBeenCalled();
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/settings/profiles/${save.writtenId()}`, undefined));
        expect(alerts).not.toHaveBeenCalled();
    });

    it('saves and reopens a Crew selected from the Preset Starts as catalog', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const target = { kind: 'profile', profileId: source.id } as const;
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'alice', encryptionMode: 'plain' });
        const save = await setupAcknowledgedSave({ artifacts, initialRecord: {
            v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        const execute = createFrontDoorActionExecute();
        const name = 'Release Crew';
        const result = await execute(CREW_CREATE_ACTION_ID_V1, {
            crew: { name, lead: { rowId: 'lead', as: 'session', label: 'Coordinator', job: '' }, members: [] },
        }, { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
            serverId: save.scope.serverId, expectedAccountId: save.scope.accountId });
        if (!result.ok) throw new Error(`Crew create was refused: ${result.errorCode}`);
        const { crewId } = CrewActionOutputSchemasV1[CREW_CREATE_ACTION_ID_V1].parse(result.result);

        const screen = await renderScreen(<ProfileDetailScreen target={target} />);
        await screen.pressByTestIdAsync('profile-slim-starts-as');
        const option = `profile-slim-starts-as:crew:${crewId}`;
        await vi.waitFor(() => expect(screen.findHostByTestId(option)).not.toBeNull());
        await screen.pressByTestIdAsync(option);
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(name));
        expect(save.writtenId()).toBeNull();

        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenId()).toBe(source.id));
        expect(save.writtenRecord()?.definition).toMatchObject({ kind: 'inline',
            profile: { startsAs: { kind: 'crew', crewId } } });
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(save.catalog()?.data?.find(row => row.record.id === source.id)).toMatchObject({ revision: 2 }));
        await screen.unmount();

        const reopened = await renderScreen(<ProfileDetailScreen target={target} />);
        await vi.waitFor(() => expect(reopened.getTextContent()).toContain(name));
        expect(save.writtenId()).toBe(source.id);
    });

    it('saves one Automation through the Preset draft and reopens it after the Home acknowledgement', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Release prep' };
        const target = { kind: 'profile', profileId: source.id } as const;
        const save = await setupAcknowledgedSave({ initialRecord: {
            v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
        } });
        const screen = await renderScreen(<ProfileDetailScreen target={target} />);
        const openAutomation = 'settings.presets.detail.automations.open';
        expect(screen.findHostByTestId(openAutomation)).not.toBeNull();
        await screen.pressByTestIdAsync(openAutomation);
        const prompt = 'Summarize what changed';
        await act(async () => { screen.tree.changeTextByTestId('new-session-automation-then', prompt); });
        await screen.pressByTestIdAsync('new-session-automation-add');
        expect(save.writtenRecord()).toBeNull();

        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenRecord()?.definition).toMatchObject({
            kind: 'inline', profile: { automations: [{
                trigger: { kind: 'sessionLifecycle', enabled: true },
                target: { kind: 'inline' },
            }] },
        }));
        const savedBody = save.writtenRecord()?.definition;
        if (savedBody?.kind !== 'inline') throw new Error('Expected the saved inline Preset');
        const automations = 'automations' in savedBody.profile ? savedBody.profile.automations : undefined;
        const savedTriggers = z.array(SessionInitialTriggerV1Schema).parse(automations);
        const savedTrigger = savedTriggers[0]!.trigger;
        expect(JSON.stringify(savedTriggers)).toContain(prompt);
        expect(save.writtenId()).toBe(source.id);
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(save.catalog()?.data?.find(row => row.record.id === source.id)).toMatchObject({ revision: 2 }));
        await screen.unmount();

        const reopened = await renderScreen(<ProfileDetailScreen target={target} />);
        await vi.waitFor(() => expect(reopened.getTextContent()).toContain(formatTriggerSetSummary([savedTrigger])));
        expect(save.writtenId()).toBe(source.id);
    });

    it.each(['keep mine', 'discard'] as const)('offers a way on after the Preset was changed elsewhere: %s', async choice => {
        const source = { ...createEmptyCustomProfile(), name: 'Release prep', description: 'First' };
        const record = (profile: typeof source): ProfileRecordV1 => ({ v: 1, id: source.id, definition: { kind: 'inline', profile },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} });
        const save = await setupAcknowledgedSave({ initialRecord: record(source) });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-description', 'Typed by me'); });
        save.changeElsewhere(record({ ...source, name: 'Renamed elsewhere', description: 'Changed elsewhere' }));
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });

        const refusal = 'settings.profiles.detail.saveRefusal';
        await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('profilesPage.saveConflictTitle')));
        expect(screen.findByTestId('profile-slim-description')?.props.value).toBe('Typed by me');
        if (choice === 'discard') {
            await screen.pressByTestIdAsync(`${refusal}.secondaryAction`);
            await vi.waitFor(() => expect(screen.findByTestId('profile-slim-description')?.props.value).toBe('Changed elsewhere'));
            expect(screen.findByTestId('profile-slim-name')?.props.value).toBe('Renamed elsewhere');
        } else {
            await screen.pressByTestIdAsync(`${refusal}.action`);
            await act(async () => { save.acknowledge(); });
            await vi.waitFor(() => expect(save.catalog()?.data?.find(row => row.record.id === source.id)).toMatchObject({ revision: 3 }));
            // Only what was typed here is written; the name changed elsewhere stays.
            expect(save.writtenRecord()?.definition).toMatchObject({ kind: 'inline',
                profile: { name: 'Renamed elsewhere', description: 'Typed by me' } });
        }
        await vi.waitFor(() => expect(screen.findByTestId(refusal)).toBeNull());
    });

    it('acknowledges the edited Profile while its display catalog HTTP refresh remains held', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const record: ProfileRecordV1 = { v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: true, promptStack: [], skillSeeds: [], secretBindings: { MASKED: null } };
        const save = await setupAcknowledgedSave({ initialRecord: record });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-description', 'Reads papers'); });
        const refresh = save.holdDisplayRefresh();
        let refreshSettled = false;
        void refresh.completed.then(() => { refreshSettled = true; });
        try {
            await act(async () => { await refresh.started; });
            expect(save.catalog()).toMatchObject({ catalog: { status: 'loading' }, stale: true, dataComplete: true });
            await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
            await waitForHomeGovernance(() => expect(save.writtenId()).toBe(source.id));
            expect(save.writtenRecord()).toMatchObject({ secretBindings: { MASKED: null },
                definition: { profile: { name: 'Research', description: 'Reads papers' } } });
            expect(refreshSettled).toBe(false);
            await act(async () => { save.acknowledge(); });
            await vi.waitFor(() => expect(screen.tree.findByTestId('profile-slim-description')?.props.value).toBe('Reads papers'));
            await vi.waitFor(() => expect(navigation.dirty).toBe(false));
            expect(save.catalog()?.data?.find(row => row.record.id === source.id)).toMatchObject({ revision: 2,
                record: { secretBindings: { MASKED: null }, definition: { profile: { name: 'Research', description: 'Reads papers' } } } });
            expect(refreshSettled).toBe(false);
            expect(alerts).not.toHaveBeenCalled();
        } finally {
            await act(async () => { refresh.release(); await refresh.completed; });
        }
    });

    it('preserves the draft without writing when pending catalog hydration fails', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await act(async () => { save.failCatalog(); });
        // The editor explains a refused save in place, beside the draft it keeps.
        await vi.waitFor(() => expect(screen.tree.findByTestId('settings.profiles.detail.saveRefusal')).not.toBeNull());
        expect(alerts).not.toHaveBeenCalled();
        expect(save.writtenId()).toBeNull();
        expect(navigation.replace).not.toHaveBeenCalled();
        expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research');
        expect(navigation.dirty).toBe(true);
    });

    it('does not admit a pending save after its Account lifetime retires', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await act(async () => { await save.retire(); save.loadCatalog(); });
        // The editor leaves with its Account.
        await waitForHomeGovernance(() => expect(screen.tree.findByTestId('settings.profiles.detail.save')).toBeNull());
        expect(save.writtenId()).toBeNull();
        expect(navigation.replace).not.toHaveBeenCalled();
    });

    it.each(['detail', 'composer'] as const)('waits for the clone source on first hydration in the %s editor', async editor => {
        const source = createEmptyCustomProfile();
        source.name = 'Research';
        const record: ProfileRecordV1 = { v: 1, id: source.id, definition: { kind: 'inline', profile: source },
            enabled: false, promptStack: [], skillSeeds: [], secretBindings: { API_KEY: null } };
        const save = await setupAcknowledgedSave({ initialRecord: record, holdInitialCatalog: true });
        routeParams.cloneFromProfileId = source.id;
        const screen = await renderScreen(editor === 'detail'
            ? <ProfileDetailScreen target={{ kind: 'draft', cloneFrom: source.id }} />
            : <HeaderHeightContext.Provider value={0}><ProfileEditScreen /></HeaderHeightContext.Provider>);
        expect(screen.tree.findByTestId('profile-slim-name') === null).toBe(true);
        expect(screen.tree.findByTestId('settings.profiles.detail.notFound') === null).toBe(true);
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research (Copy)'));
        const form = screen.tree.findByType(LaunchProfileEditForm);
        const copiedId: string = form.props.profile.id;
        expect(copiedId).not.toBe(source.id);
        expect(form.props.profile.enabled).toBe(false);
        expect(form.props.profile.artifactId).toBeUndefined();
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'My research'); });
        let refresh: Promise<void> = Promise.resolve();
        await act(async () => { refresh = save.refreshWhilePending(); });
        expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('My research');
        await act(async () => { save.loadCatalog(); await refresh; });
        expect(screen.tree.findByType(LaunchProfileEditForm).props.profile.id).toBe(copiedId);
        expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('My research');
    });

    it('initializes a clone from the retained source after its pending refresh settles', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const save = await setupAcknowledgedSave({ initialRecord: { v: 1, id: source.id,
            definition: { kind: 'inline', profile: source }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} } });
        const refresh = save.refreshWhilePending();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: source.id }} />);
        expect(screen.tree.findByTestId('settings.profiles.detail.notFound') === null).toBe(true);
        await act(async () => { save.loadCatalog(); await refresh; });
        await vi.waitFor(() => expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research (Copy)'));
    });

    it('reports a genuinely missing clone after hydration and never offers an empty copy', async () => {
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: 'missing-profile' }} />);
        expect(screen.tree.findByTestId('profile-slim-name')).toBeNull();
        expect(screen.tree.findByTestId('settings.profiles.detail.notFound')).toBeNull();
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('settings.profiles.detail.notFound')).not.toBeNull());
        expect(screen.tree.findByTestId('profile-slim-name')).toBeNull();
    });

    it.each(['profile', 'clone'] as const)('keeps a failed %s read distinct from absence and retries the same source', async kind => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true, initialRecord: { v: 1, id: source.id,
            definition: { kind: 'inline', profile: source }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} } });
        const screen = await renderScreen(<ProfileDetailScreen target={kind === 'profile'
            ? { kind: 'profile', profileId: source.id } : { kind: 'draft', cloneFrom: source.id }} />);
        expect(screen.tree.findByTestId('settings.profiles.detail.loading')).not.toBeNull();
        await act(async () => { save.failCatalog(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('settings.profiles.detail.unavailable')).not.toBeNull());
        expect(screen.tree.findByTestId('settings.profiles.detail.notFound')).toBeNull();
        const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
        const failure = screen.tree.findByType(SurfaceStateCard);
        // Keep the reader's typed HTTP503 reason intact through the refusal presenter.
        expect(failure.props.diagnosticCode).toBe('unreachable');
        expect(failure.props.action).toMatchObject({ label: expect.any(String), onPress: expect.any(Function) });
        save.recoverCatalog();
        await act(async () => { await failure.props.action.onPress(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('profile-slim-name')?.props.value)
            .toBe(kind === 'profile' ? 'Research' : 'Research (Copy)'));
        expect(screen.tree.findByTestId('settings.profiles.detail.unavailable')).toBeNull();
    });

    it('keeps a saved-profile lookup loading until hydration can prove whether it exists', async () => {
        const source = { ...createEmptyCustomProfile(), name: 'Research' };
        const save = await setupAcknowledgedSave({ holdInitialCatalog: true, initialRecord: { v: 1, id: source.id,
            definition: { kind: 'inline', profile: source }, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {} } });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'profile', profileId: source.id }} />);
        expect(screen.tree.findByTestId('settings.profiles.detail.loading')).not.toBeNull();
        expect(screen.tree.findByTestId('settings.profiles.detail.notFound') === null).toBe(true);
        await act(async () => { save.loadCatalog(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research'));
    });

    it('does not recreate an intentionally discarded draft on a later catalog publication', async () => {
        const save = await setupAcknowledgedSave();
        const draftId = 'discarded-by-an-agent';
        routeParams.newProfile = { draftId };
        onTestFinished(() => { routeParams.newProfile = undefined; });
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { expect(await discardMountedProfileDraft(save.scope, draftId)).toEqual({ status: 'discarded', draftId }); });
        expect(navigation.replace).toHaveBeenCalledWith('/settings/profiles', undefined);
        let refresh: Promise<void> = Promise.resolve();
        await act(async () => { refresh = save.refreshWhilePending(); });
        await act(async () => { save.loadCatalog(); await refresh; });
        expect(screen.tree.findByTestId('profile-slim-name')).toBeNull();
    });

    it('keeps the real detail draft dirty until its row HTTP acknowledgement, then selects the created profile', async () => {
        const save = await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        expect(save.writtenRecord()).toMatchObject({ id: save.writtenId(), definition: { kind: 'inline', profile: { name: 'Research' } } });
        expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research');
        expect(navigation.dirty).toBe(true);
        expect(navigation.replace).not.toHaveBeenCalled();
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/settings/profiles/${save.writtenId()}`, undefined));
        expect(alerts).not.toHaveBeenCalled();
    });

    it('returns the acknowledged Profile row to the existing New Session composer without replacing its route', async () => {
        const save = await setupAcknowledgedSave();
        const screen = await renderScreen(<HeaderHeightContext.Provider value={0}><ProfileEditScreen /></HeaderHeightContext.Provider>);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('profile-edit-save'); });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        expect(save.writtenRecord()).toMatchObject({ id: save.writtenId(), definition: { kind: 'inline', profile: { name: 'Research' } } });
        expect(navigation.dirty).toBe(true);
        expect(navigation.dispatch).not.toHaveBeenCalled();
        expect(navigation.back).not.toHaveBeenCalled();
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(navigation.dispatch).toHaveBeenCalledWith(expect.objectContaining({
            type: 'SET_PARAMS', source: 'composer', payload: { params: expect.objectContaining({ profileId: save.writtenId() }) },
        })));
        expect(navigation.back).toHaveBeenCalled();
        expect(navigation.replace).not.toHaveBeenCalled();
        expect(alerts).not.toHaveBeenCalled();
    });

    it('retains the detail draft and guard when the canonical row owner refuses the save', async () => {
        const save = await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        await act(async () => { screen.tree.pressByTestId('settings.profiles.detail.save'); });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        await act(async () => { save.refuse(); });
        await vi.waitFor(() => expect(screen.tree.findByTestId('settings.profiles.detail.saveRefusal')).not.toBeNull());
        expect(alerts).not.toHaveBeenCalled();
        expect(screen.tree.findByTestId('profile-slim-name')?.props.value).toBe('Research');
        expect(navigation.dirty).toBe(true);
        expect(navigation.replace).not.toHaveBeenCalled();
    });

    it('awaits Save on exit and continues the original removal instead of selecting the new profile', async () => {
        const save = await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        const action = { type: 'GO_BACK', source: 'editor' };
        await act(async () => { navigation.beforeRemove?.({ data: { action } }); });
        const saveButton = alerts.mock.calls.at(-1)?.[2]?.find(button => button.style === 'default');
        expect(saveButton).toBeDefined();
        await act(async () => { saveButton?.onPress?.(); });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        expect(navigation.dispatch).not.toHaveBeenCalled();
        expect(navigation.replace).not.toHaveBeenCalled();
        await act(async () => { save.acknowledge(); });
        await vi.waitFor(() => expect(navigation.dispatch).toHaveBeenCalledWith(action));
        expect(navigation.replace).not.toHaveBeenCalled();
    });

    it('does not navigate an editor that unmounted before the HTTP acknowledgement', async () => {
        const save = await setupAcknowledgedSave();
        const screen = await renderScreen(<ProfileDetailScreen target={{ kind: 'draft', cloneFrom: null }} />);
        await act(async () => { screen.tree.changeTextByTestId('profile-slim-name', 'Research'); });
        let completion: Promise<unknown> = Promise.resolve();
        await act(async () => {
            const saveRef: React.MutableRefObject<(() => boolean | Promise<boolean>) | null> = screen.tree.findByType(LaunchProfileEditForm).props.saveRef;
            completion = Promise.resolve(saveRef.current?.());
        });
        await vi.waitFor(() => expect(save.writtenId()).not.toBeNull());
        await act(async () => { screen.tree.unmount(); });
        await act(async () => { save.acknowledge(); expect(await completion).toBe(false); });
        expect(navigation.replace).not.toHaveBeenCalled();
    });
});
