import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { installApprovalCommonModuleMocks } from '@/components/approvals/approvalsTestHelpers';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { WorkflowRunsNowSections } from '@/components/workflows/library/WorkflowRunsNowSections';
import { createAccountTokenForTests, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createDeferred, createMachineFixture, createRenderCommitCounter, flushHookEffects, renderHook, renderScreen, standardCleanup, useRenderCommitCounter } from '@/dev/testkit';
import { publishMachineActivityForTest, publishMachineInventoryForTest } from '@/dev/testkit/harness/machinePresence';
import { useHomeMachineCollectionPresence, useMachineCollection } from '../collection/useMachineCollection';
import { machineCollectionRowKey, type MachineCollectionRow } from '../collection/machineCollectionModel';
import { upsertAndActivateServer, upsertServerProfileOnly } from '@/sync/domains/server/serverRuntime';
import { setServerProfileIdentityForUrl } from '@/sync/domains/server/serverProfiles';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { publishHomeAccountChange, publishHomeAccountChangeWake } from '@/sync/runtime/orchestration/homeAccountChange';
import { plannedChangesAffectManagedMachineInventory, plannedChangesAffectMachineResources, planSyncActionsFromChanges } from '@/sync/runtime/orchestration/changesPlanner';
import { retainManagedMachineInventory, useAdmittedManagedMachineAbsentEnrolledIds, useManagedMachineInventory, type ManagedMachineInventoryEntry } from './useManagedMachineInventory';
import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { flushMachineActivityUpdates } from '@/sync/engine/socket/socket';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createServedHomeAccountToken, serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { makeSignedAccountResourceRecipient } from '@/dev/testkit/harness/accountResourceRecipient';
import { createPlainAccountEncryptionCurrentnessFixture, createSealingLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { projectManagedMachinePresetForRecipientV1, sealManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { ManagedMachinePresetContentV1Schema } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentSchemaV1';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { ManagedMachineV1Schema } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { ManagedGetInputV1Schema, ManagedListInputV1Schema, ManagedMachineActionOutputSchemasV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { buildManagedConfigurationFactsV1 } from '@happier-dev/protocol/machines/managed/managedConfigurationV1';
import { MachineProvisionerContributionV1Schema } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { defineProtocolObject, defineProtocolString } from '@happier-dev/protocol/plugins/actions/protocol-composable-schema';
import { createPluginJsonSchemaZodValueAdapter } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { ActionsSettingsV1Schema, setActionApprovalOverride } from '@happier-dev/protocol/actions/actionSettings';
import { storage } from '@/sync/domains/state/storageStore';
import { useHostMachineSandboxes } from './useHostMachineSandboxes';
import { useMachinesSettingsViewModel } from '../machinesSettingsViewModel';
import { answerHomeProvidedComputer } from '@/dev/testkit/fixtures/homeProvidedComputerFixture';
import { useServerScopedMachineLabel } from '@/sync/domains/state/storage';
import { useProviderGatewayMachineRows } from '@/providers/hooks/targetMachine';

installApprovalCommonModuleMocks();
// Load the real review presenter before an assertion waits on its platform dialog.
await import('@/components/approvals/ActionConfirmationReview');
const { t } = await import('@/text');
const { Modal } = await import('@/modal');
afterEach(async () => { await standardCleanup(); retireActiveServerAccountScopeLifetime(); resetRuntimeFetch(); invalidateAccountEncryptionModeCache(); vi.restoreAllMocks(); });

function managedUiApprovalSettings(actionIds: readonly ('machines.managed.list' | 'machines.managed.get')[]) {
    let actionsSettingsV1 = ActionsSettingsV1Schema.parse({ v: 1, actions: {} });
    for (const actionId of actionIds) {
        actionsSettingsV1 = setActionApprovalOverride({
            settings: actionsSettingsV1, actionId, surface: 'ui', approvalRequired: true,
        });
    }
    return { actionsSettingsV1 };
}

describe('managed Machine inventory', () => {
    it.each(['Run labels', 'Providers choices', 'Providers saved placement', 'Providers cold placement'] as const)(
        'shows the admitted cloud name and preserves a Machine rename in %s', async surface => {
            const homeId = 'srv_managed_computer_name';
            let computer = answerHomeProvidedComputer({ homeId, enrolledMachineId: 'guest-0' });
            const host = 'e2b.local';
            const managedRef = { homeId, managedId: computer.machine.id };
            const machines = Array.from({ length: 32 }, (_, index) => {
                const machine = createMachineFixture({ id: `guest-${index}`, active: false });
                return { ...machine, managedMachineRef: index === 0 ? managedRef : null,
                    metadata: { ...machine.metadata!, host: index === 0 ? host : `other-${index}`, displayName: undefined } };
            });
            const homes = await serveAccountHomes({ homes: [
                { key: 'name', serverUrl: `https://computer-name-${surface.replaceAll(' ', '-').toLowerCase()}.test`, serverIdentityId: homeId, accountId: 'owner' },
            ], route: request => {
                if (request.path === '/v1/machines/managed/actions/list') {
                    return Response.json({ machines: request.accountId === 'owner' ? [computer] : [] });
                }
                if (request.path === '/v1/machines/managed/actions/get' && request.accountId === 'owner') return Response.json(computer);
                return undefined;
            } });
            const serverId = homes.homes.name!.id;
            const scope = { serverId, accountId: 'owner' };
            const ids = [serverId];
            const counts = machines.map(() => createRenderCommitCounter());
            const Row = React.memo(function Row({ index }: { index: number }) {
                useRenderCommitCounter(counts[index]!);
                const name = useServerScopedMachineLabel(serverId, machines[index]!.id);
                return React.createElement('label', { name, index });
            });
            const Labels = () => React.createElement(ListPresentationProvider, { value: 'page', children: undefined },
                React.createElement(WorkflowRunsNowSections, { serverId, now: {
                    needsYou: [], machines: [{ machineId: machines[0]!.id, working: 1, parked: 0 }],
                    workingCount: 1, counted: { kind: 'all' },
                } }),
                ...machines.map((machine, index) => React.createElement(Row, { key: machine.id, index })));

            const fleet = surface === 'Run labels' || surface === 'Providers saved placement'
                ? await renderHook(() => useManagedMachineInventory(ids)) : undefined;
            let labels: Awaited<ReturnType<typeof renderScreen>> | undefined;
            let provider: Awaited<ReturnType<typeof renderHook<ReturnType<typeof useProviderGatewayMachineRows>>>> | undefined;
            try {
                await publishMachineInventoryForTest(scope, machines);
                if (surface === 'Run labels') labels = await renderScreen(React.createElement(Labels));
                else {
                    if (fleet) await waitForHomeGovernance(() => expect(fleet.getCurrent().entries[serverId]?.status).toBe('ready'));
                    provider = await renderHook(() => useProviderGatewayMachineRows(scope, machines[0]!.id, surface === 'Providers choices'));
                }
                const displayed = () => labels
                    ? labels.findAllByTestId('workflow-runs:now:slots:guest-0').find(node => typeof node.props.title === 'string')?.props.title
                    : provider?.getCurrent().find(row => row.target.machineId === machines[0]!.id)?.displayName;
                await waitForHomeGovernance(() => expect(displayed()).toBe('Cloud computer'));
                const reads = homes.requests.filter(request => request.path === '/v1/machines/managed/actions/list');
                expect(reads).toHaveLength(1);
                if (surface === 'Providers cold placement') expect(reads[0]?.body).toMatchObject({ enrolledMachineId: machines[0]!.id });
                if (provider) expect(provider.getCurrent().find(row => row.target.machineId === machines[0]!.id)?.online).toBe(false);
                if (labels && fleet) {
                    const content = ManagedMachinePresetContentV1Schema.parse(computer.presetContent.content.v);
                    if (!content.launch) throw new Error('Expected the recorded Plain launch');
                    for (const count of counts) count.reset();
                    computer = {
                        machine: { ...computer.machine, preset: { ...computer.machine.preset, revision: 1, configurationRevision: 1 } },
                        presetContent: { recipientEnvelope: null, content: {
                            t: 'plain', v: { ...content, name: 'Updated cloud name', launch: { ...content.launch, name: 'Updated cloud name' } },
                        } },
                    };
                    await act(async () => { await fleet.getCurrent().refresh(); });
                    await waitForHomeGovernance(() => expect(displayed()).toBe('Updated cloud name'));
                    expect(counts[0]!.read().renders).toBe(1);
                    expect(counts.slice(1).reduce((sum, count) => sum + count.read().renders, 0)).toBe(0);
                }
                for (const count of counts) count.reset();

                const first = machines[0]!;
                await publishMachineInventoryForTest(scope, [{ ...first, metadata: { ...first.metadata, displayName: 'Renamed by me' } }, ...machines.slice(1)]);
                await waitForHomeGovernance(() => expect(displayed()).toBe('Renamed by me'));
                if (labels) {
                    expect(counts[0]!.read().renders).toBe(1);
                    expect(counts.slice(1).reduce((sum, count) => sum + count.read().renders, 0)).toBe(0);
                }
            } finally {
                await labels?.unmount();
                await provider?.unmount();
                await fleet?.unmount();
                await homes.dispose();
            }
        },
    );

    it('opens the sealed cloud name for its Account and keeps it from a colleague who can see the Machine', async () => {
        const homeId = 'srv_encrypted_computer_name';
        const owner = 'owner';
        const colleague = 'colleague';
        const computer = answerHomeProvidedComputer({ homeId, enrolledMachineId: 'guest' });
        const content = ManagedMachinePresetContentV1Schema.parse(computer.presetContent.content.v);
        if (!content.launch) throw new Error('Expected the recorded launch');
        const secret = new Uint8Array(32).fill(61);
        const credentials = { token: createServedHomeAccountToken(owner, true), secret: encodeBase64(secret, 'base64url') };
        const { projection } = await makeSignedAccountResourceRecipient({ homeId, accountId: owner, recoverySecret: secret });
        const contentPublicKey = (await createEncryptionFromAuthCredentials(credentials)).contentDataKey;
        const currentness = await createSealingLegacyAccountEncryptionCurrentnessFixture({ secret, homeId, accountId: owner });
        const name = 'Private launched computer';
        const sealed = await sealManagedMachinePresetContentV1({
            mode: 'e2ee', presetId: computer.machine.preset.id, homeId, randomBytes: getRandomBytes,
            content: { ...content, name, launch: { ...content.launch, name } },
            recipientCensus: [{
                account: { kind: 'account', accountId: owner, name: null, firstName: null, lastName: null, username: null, avatarUrl: null },
                readiness: { status: 'available', contentPublicKey: encodeBase64(contentPublicKey, 'base64'),
                    contentPublicKeyFingerprint: computeContentPublicKeyFingerprint(contentPublicKey) },
                envelopeStatus: 'missing',
                ...projection,
            }],
            actor: { accountId: owner, readXWingPublicKey: async () => deriveAccountXWingDraft11PublicKey(deriveAccountContentRootV2(secret)) },
        });
        expect(sealed.content.t).toBe('encrypted');
        const requests: string[] = [];
        const homes = await serveAccountHomes({ homes: [
            { key: 'name', serverUrl: 'https://encrypted-computer-name.test', serverIdentityId: homeId, accountId: owner,
                accountMode: 'e2ee', credentials,
                encryptionCurrentness: () => currentness },
        ], route: request => {
            if (request.path !== '/v1/machines/managed/actions/list') return undefined;
            requests.push(request.accountId ?? '');
            return Response.json({ machines: request.accountId === owner ? [{
                machine: { ...computer.machine, preset: { ...computer.machine.preset, contentEncryptionMode: 'e2ee' } },
                presetContent: projectManagedMachinePresetForRecipientV1({ ...sealed, recipientAccountId: owner }),
            }] : [] });
        } });
        const serverId = homes.homes.name!.id;
        const hosts = [serverId];
        const host = 'e2b.local';
        const template = createMachineFixture({
            id: 'guest', managedMachineRef: { homeId, managedId: computer.machine.id },
        });
        const machine = { ...template, metadata: { ...template.metadata!, displayName: undefined, host } };
        await publishMachineInventoryForTest({ serverId, accountId: owner }, [machine]);
        const fleet = await renderHook(() => useManagedMachineInventory(hosts));
        const label = await renderHook(() => useServerScopedMachineLabel(serverId, machine.id));
        try {
            await waitForHomeGovernance(() => expect(label.getCurrent()).toBe(name));
            expect(requests).toEqual([owner]);
            await act(async () => { await homes.switchAccount('name', colleague); });
            await publishMachineInventoryForTest({ serverId, accountId: colleague }, [{ ...machine, isShared: true }]);
            await waitForHomeGovernance(() => {
                expect(fleet.getCurrent().entries[serverId]).toMatchObject({ accountId: colleague, status: 'ready', machines: [] });
                expect(label.getCurrent()).toBe(host);
            });
            expect(requests).toEqual([owner, colleague]);
        } finally {
            await label.unmount();
            await fleet.unmount();
            await homes.dispose();
        }
    });

    it('cold-opens only one controller installation and borrows a current full receipt on reopen', async () => {
        const homeId = 'srv_host_scoped';
        const controller = { machineId: 'host', installationId: 'install' };
        const selected = ManagedMachineV1Schema.parse({
            id: 'selected', homeId, custodianAccountId: 'owner', controller, acquisitionMode: 'resource-bound',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        const full = [selected, ...Array.from({ length: 128 }, (_, index) => ({ ...selected, id: `other-${index}`,
            controller: { ...controller, installationId: 'old-install' } }))];
        const listSizes: number[] = [];
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://host-scoped.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: request => {
            if (request.path === '/v1/machines/managed/actions/list') {
                const scoped = Reflect.get(request.body as object, 'sandboxController');
                const machines = scoped ? [selected] : full;
                listSizes.push(machines.length);
                return Response.json({ machines });
            }
            if (request.path === '/v1/machines/managed/actions/get') return Response.json({ code: 'permission_denied' }, { status: 403 });
            return undefined;
        } });
        const serverId = homes.homes.a!.id;
        const cold = await renderHook(() => useHostMachineSandboxes({ serverId, controller }));
        try {
            await waitForHomeGovernance(() => expect(cold.getCurrent().sandboxes.map(row => row.id)).toEqual([selected.id]));
            expect(listSizes).toEqual([1]);
        } finally { await cold.unmount(); }
        const census = await renderHook(() => useManagedMachineInventory([serverId], undefined, undefined, true));
        try {
            await waitForHomeGovernance(() => expect(census.getCurrent().machinesByServerId[serverId]).toHaveLength(129));
        } finally { await census.unmount(); }
        // Another installation has no retained scoped receipt and must borrow the full one.
        const warm = await renderHook(() => useHostMachineSandboxes({ serverId, controller: { ...controller, installationId: 'old-install' } }));
        const returned = await renderHook(() => useHostMachineSandboxes({ serverId, controller }));
        try {
            await waitForHomeGovernance(() => expect(warm.getCurrent().sandboxes).toHaveLength(128));
            expect(listSizes).toEqual([1, 129]);
            await act(async () => publishHomeAccountChange(serverId, [selected.id], { source: 'socket',
                changeKinds: ['account'], managedMachineChangedIds: [selected.id], managedMachineInventoryAffect: true }));
            await waitForHomeGovernance(() => expect(returned.getCurrent().sandboxes).toEqual([]));
            expect(listSizes).toEqual([1, 129]);
            expect(homes.requests.filter(request => request.path === '/v1/machines/managed/actions/get')).toHaveLength(1);
        } finally { await warm.unmount(); await returned.unmount(); }
    });

    it('sends one exact batch and publishes changed and absent rows together', async () => {
        const homeId = 'srv_managed_exact_batch';
        const first = ManagedMachineV1Schema.parse({
            id: 'first', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        const second = { ...first, id: 'second' };
        const holdFirst = createDeferred<void>();
        const started: unknown[] = [];
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://managed-exact-batch.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: async request => {
            if (request.path === '/v1/machines/managed/actions/list') return Response.json({ machines: [first, second] });
            if (request.path !== '/v1/machines/managed/actions/get') return undefined;
            started.push(request.body);
            if (request.body && typeof request.body === 'object' && 'managedIds' in request.body) {
                await holdFirst.promise;
                return Response.json({ items: [
                    { managedId: first.id, read: { ...first, intentRevision: 2 } },
                    { managedId: second.id, code: 'managed_not_found' },
                ] });
            }
            const input = ManagedGetInputV1Schema.parse(request.body);
            if ('managedId' in input && input.managedId === first.id) {
                await holdFirst.promise;
                return Response.json({ ...first, intentRevision: 2 });
            }
            return Response.json({ code: 'managed_not_found' }, { status: 404 });
        } });
        const serverId = homes.homes.a!.id;
        const account = await captureLazyActionAccountContext(serverId);
        const publications: ManagedMachineInventoryEntry[] = [];
        const read = retainManagedMachineInventory(account.accountLifetime, entry => publications.push(entry));
        const rows = () => read.getSnapshot().machines;
        try {
            await waitForHomeGovernance(() => expect(rows()).toHaveLength(2));
            publications.length = 0;
            const ids = [first.id, second.id];
            const plan = planSyncActionsFromChanges(ids.map(entityId => ({ kind: 'account', entityId, cursor: 5, changedAt: 0,
                hint: { managedMachinePolicy: true, machineId: 'controller' } })));
            await act(async () => publishHomeAccountChange(serverId, ids, { ...plan, changeKinds: ['account'],
                managedMachineInventoryAffect: plannedChangesAffectManagedMachineInventory(plan) }));
            await waitForHomeGovernance(() => expect(started).toEqual([{ homeId, managedIds: ids }]));
            expect(rows().map(row => [row.id, row.intentRevision])).toEqual([[first.id, 1], [second.id, 1]]);
            expect(publications).toHaveLength(0);
            holdFirst.resolve();
            await waitForHomeGovernance(() => expect(rows().map(row => [row.id, row.intentRevision])).toEqual([[first.id, 2]]));
            expect(started).toHaveLength(1);
            expect(publications).toHaveLength(1);
        } finally { holdFirst.resolve(); read.dispose(); account.dispose(); }
    });

    it('loads Machines once and leaves an open page quiet through three minutes of unrelated Home pushes', async () => {
        const homeId = 'srv_fleet_push_demand';
        const active = ManagedMachineV1Schema.parse({
            id: 'sandbox', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        const archived = { ...active, id: 'retired', archivedAt: 1 };
        let current = active;
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://fleet-push-demand.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path === '/v1/machines/managed/actions/get') return Response.json(current);
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const archive = ManagedListInputV1Schema.parse(request.body).archived;
                return Response.json({ machines: archive === 'all' ? [current, archived] : archive ? [archived] : [current] });
            },
        });
        const serverId = homes.homes.a!.id;
        const listPath = '/v1/machines/managed/actions/list';
        const countLists = () => homes.requests.filter(request => request.path === listPath).length;
        const publishFeed = (kind: 'pluginDomain' | 'machine' | 'account', entityId: string, hint?: { managedMachinePolicy: true }) => {
            const planned = planSyncActionsFromChanges([{ kind, entityId, cursor: 1, changedAt: 0, hint }]);
            publishHomeAccountChange(serverId, [entityId], { feedPageConsumed: true, changeKinds: [kind],
                machineResourcesAffect: plannedChangesAffectMachineResources(planned),
                managedMachineInventoryAffect: plannedChangesAffectManagedMachineInventory(planned),
                managedMachineChangedIds: planned.managedMachineChangedIds });
        };
        expect(countLists()).toBe(0);
        const fleet = await renderHook(() => useMachinesSettingsViewModel());
        try {
            await waitForHomeGovernance(() => expect(fleet.getCurrent().managedInventory.entries[serverId]?.status).toBe('ready'));
            expect(fleet.getCurrent().managedByServerId[serverId]?.map(row => row.id)).toEqual(['sandbox', 'retired']);
            const opened = countLists();
            vi.useFakeTimers();
            try {
                for (let minute = 0; minute < 3; minute++) {
                    await act(async () => {
                        publishFeed('machine', 'controller');
                        publishFeed('pluginDomain', 'unrelated-deployment');
                        publishHomeAccountChangeWake(serverId, { t: 'account-change', changeKinds: ['pluginDomain'],
                            entityIds: ['unrelated-deployment'] }, 'socket');
                        await vi.advanceTimersByTimeAsync(60_000);
                    });
                }
            } finally { vi.useRealTimers(); }
            await flushHookEffects();
            const idle = countLists() - opened;
            current = { ...active, intentRevision: 2 };
            await act(async () => publishFeed('account', active.id, { managedMachinePolicy: true }));
            await waitForHomeGovernance(() => expect(fleet.getCurrent().managedByServerId[serverId]?.[0]?.intentRevision).toBe(2));
            expect({ opened, idle, afterChange: countLists() - opened - idle,
                rowReads: homes.requests.filter(request => request.path === '/v1/machines/managed/actions/get').length }).toEqual({
                opened: 1, idle: 0, afterChange: 0, rowReads: 1,
            });
        } finally {
            await fleet.unmount();
            await homes.dispose();
        }
    });

    it('reads the fleet inventory without acquiring presets for its rows', async () => {
        const homeId = 'srv_fleet_catalog_demand';
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://fleet-catalog-demand.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path === '/v1/machines/managed/actions/list') return Response.json({ machines: [] });
                if (request.path === '/v1/machines/presets/list') return Response.json({ presets: [] });
                return undefined;
            },
        });
        const fleet = await renderHook(() => useMachinesSettingsViewModel());
        try {
            await waitForHomeGovernance(() => expect(fleet.getCurrent().managedInventory.entries[homes.homes.a!.id]?.status).toBe('ready'));
            await flushHookEffects();
            expect(homes.requests.filter(request => request.path.startsWith('/v1/machines/presets/')).map(request => request.path)).toEqual([]);
        } finally {
            await fleet.unmount();
            await homes.dispose();
        }
    });

    it('keeps Home presence badges quiet through managed name edits and updates them on archival', async () => {
        const homeId = 'srv_chrome_counts';
        const accountId = 'owner';
        const machine = createMachineFixture({ id: 'enrollment', active: false, activeAt: 1 });
        let current = ManagedMachineV1Schema.parse({
            id: 'created-machine', homeId, custodianAccountId: accountId, enrolledMachineId: machine.id,
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://chrome-counts.test', serverIdentityId: homeId, accountId }],
            route: request => {
                if (request.path === '/v1/machines/managed/actions/get') return Response.json(current);
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const { archived: archive } = ManagedListInputV1Schema.parse(request.body);
                return Response.json({ machines: archive === 'all' || Boolean(archive) === (current.archivedAt !== undefined) ? [current] : [] });
            },
        });
        const serverId = homes.homes.a!.id;
        try {
            await publishMachineInventoryForTest({ serverId, accountId }, [machine]);
            const commits = createRenderCommitCounter();
            const counts = await renderHook(() => {
                useRenderCommitCounter(commits);
                return useHomeMachineCollectionPresence();
            });
            const detail = await renderHook(() => useManagedMachineInventory([serverId], undefined, undefined, true));
            try {
                await waitForHomeGovernance(() => {
                    expect(detail.getCurrent().entries[serverId]?.status).toBe('ready');
                    expect(counts.getCurrent()).toEqual({ online: 0, offline: 1, unknown: 0 });
                });
                commits.reset();
                for (const name of ['Alpha', 'Beta', 'Gamma']) {
                    current = ManagedMachineV1Schema.parse({ ...current, launch: { ...current.launch!, name } });
                    await act(async () => publishHomeAccountChange(serverId, [current.id]));
                    await waitForHomeGovernance(() => expect(detail.getCurrent().machinesByServerId[serverId]?.[0]?.launch?.name).toBe(name));
                }
                expect(commits.read().renders).toBe(0);
                current = { ...current, allocation: 'confirmed-absent', desired: 'delete', archivedAt: 1 };
                await act(async () => publishHomeAccountChange(serverId, [current.id]));
                await waitForHomeGovernance(() => expect(counts.getCurrent()).toEqual({ online: 0, offline: 0, unknown: 0 }));
                expect(commits.read().renders).toBe(1);
            } finally {
                await detail.unmount();
                await counts.unmount();
            }
        } finally {
            await homes.dispose();
        }
    });

    it('publishes changed admitted inventory without a third output admission and rejects malformed HTTP rows', async () => {
        const homeId = 'srv_inventory_admission_cost';
        const native = defineProtocolObject(Object.fromEntries(Array.from({ length: 64 }, (_, index) =>
            [`field${index}`, defineProtocolString()])), { policy: 'closed' });
        const provisioner = MachineProvisionerContributionV1Schema.parse({
            id: 'native', title: 'Native', icon: 'server', resourceKind: 'sandbox', schemaVersion: 1,
            launchSchema: native.jsonSchema, resourceSchema: native.jsonSchema, platforms: ['linux'], prerequisites: [],
            billing: { location: 'cloud', stoppedBilling: 'not-billed' }, retention: { supportedIntents: ['delete'] },
            actions: { check: 'check', acquire: 'acquire', bootstrap: 'bootstrap', inspect: 'inspect', destroy: 'destroy' },
        });
        const launch = { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1,
            name: 'Guest', choices: Object.fromEntries(Array.from({ length: 64 }, (_, index) => [`field${index}`, 'value'])) };
        const reviewedFacts = buildManagedConfigurationFactsV1({
            choicesSchema: createPluginJsonSchemaZodValueAdapter(provisioner.launchSchema), launch, provisioner,
            optionStatus: 'current', prerequisites: [], billing: provisioner.billing,
            retentionCapabilities: provisioner.retention,
        });
        const machines = Array.from({ length: 16 }, (_, index) => ManagedMachineV1Schema.parse({
            id: `managed-${index}`, homeId, custodianAccountId: 'owner', enrolledMachineId: `guest-${index}`,
            launch, reviewedFacts, allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now',
            intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        }));
        let malformed = false;
        const homes = await serveAccountHomes({ homes: [{ key: 'a', serverUrl: 'https://inventory-admission-cost.test',
            serverIdentityId: homeId, accountId: 'owner' }], route: request => request.path === '/v1/machines/managed/actions/list'
            ? Response.json({ machines: malformed ? [{ ...machines[0], allocation: 'invalid' }] : machines }) : undefined });
        const serverId = homes.homes.a!.id;
        const ids = [serverId];
        // Default dispatch traverses the real lazy Action front door, HTTP adapter and terminal settlement.
        const hook = await renderHook(() => useManagedMachineInventory(ids));
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('ready'));
            await flushHookEffects({ cycles: 30 });
            const initialReads = homes.requests.filter(request => request.path === '/v1/machines/managed/actions/list').length;
            const output = ManagedMachineActionOutputSchemasV1['machines.managed.list'];
            // Transparent call-through observations count full output admissions, without replacing any validation.
            const parse = vi.spyOn(output, 'parse');
            const safeParse = vi.spyOn(output, 'safeParse');
            machines[8] = { ...machines[8]!, intentRevision: 2 };
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().machinesByEnrolledMachineIdByServerId[serverId]?.['guest-8']?.intentRevision).toBe(2));
            await flushHookEffects({ cycles: 30 });
            expect(homes.requests.filter(request => request.path === '/v1/machines/managed/actions/list')).toHaveLength(initialReads + 1);
            // HTTP response admission and canonical terminal settlement each validate once; inventory trusts their result.
            expect(parse.mock.calls.length + safeParse.mock.calls.length).toBe(2);
            malformed = true;
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('error'));
            expect(hook.getCurrent().entries[serverId]?.errorCode).toBe('managed_response_invalid');
            expect(hook.getCurrent().machinesByEnrolledMachineIdByServerId[serverId]?.['guest-8']?.intentRevision).toBe(2);
        } finally {
            await hook.unmount();
            await homes.dispose();
        }
    });
    it('publishes zero equal automatic failures while initial load, changed failures and recovery still settle', async () => {
        let reply: 'unavailable' | 'denied' | 'unsupported' | 'ready' = 'unavailable';
        const initial = createDeferred<Response>();
        let reads = 0;
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://inventory-equal-failures.test', serverIdentityId: 'srv_equal_failures', accountId: 'owner' },
        ], route: request => {
            if (request.path !== '/v1/machines/managed/actions/list') return undefined;
            reads += 1;
            if (reads === 1) return initial.promise;
            if (reply === 'unavailable') throw new Error('network_unavailable');
            if (reply === 'denied') return Response.json({ code: 'permission_denied' }, { status: 403 });
            if (reply === 'unsupported') return new Response('Not found', { status: 404 });
            return Response.json({ machines: [] });
        } });
        const serverId = homes.homes.a!.id;
        const account = await captureLazyActionAccountContext(serverId);
        const publications: ManagedMachineInventoryEntry[] = [];
        const inventory = retainManagedMachineInventory(account.accountLifetime, entry => publications.push(entry));
        try {
            expect(inventory.getSnapshot().status).toBe('loading');
            await waitForHomeGovernance(() => expect(reads).toBe(1));
            await act(async () => initial.reject(new Error('network_unavailable')));
            await waitForHomeGovernance(() => expect(inventory.getSnapshot().status).toBe('error'));
            expect(publications.length).toBeGreaterThan(0);
            for (const [failure, status] of [['unavailable', 'error'], ['denied', 'denied'], ['unsupported', 'unsupported']] as const) {
                if (reply !== failure) {
                    reply = failure;
                    publications.length = 0;
                    await act(async () => publishHomeAccountChange(serverId));
                    await waitForHomeGovernance(() => expect(inventory.getSnapshot().status).toBe(status));
                    expect(publications.length).toBeGreaterThan(0);
                }
                const settled = inventory.getSnapshot();
                publications.length = 0;
                for (let repeat = 0; repeat < 2; repeat += 1) {
                    const before = reads;
                    await act(async () => publishHomeAccountChange(serverId));
                    await waitForHomeGovernance(() => expect(reads).toBe(before + 1));
                    await flushHookEffects({ cycles: 30 });
                }
                expect(publications).toHaveLength(0);
                expect(inventory.getSnapshot()).toBe(settled);
            }
            publications.length = 0;
            reply = 'ready';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(inventory.getSnapshot().status).toBe('ready'));
            expect(publications.map(entry => entry.status)).toEqual(['ready']);
        } finally {
            inventory.dispose();
            account.dispose();
            await homes.dispose();
        }
    });
    // P03-ANDROID-FIX-2: Home hides through Activity, so each return releases and re-takes the inventory. A return
    // with nothing changed while away re-read the list every time; it refreshes on its own change push instead.
    it('re-takes a settled inventory without a list read and catches up an interrupted push', async () => {
        const homeId = 'srv_inventory_retake';
        const active = ManagedMachineV1Schema.parse({
            id: 'sandbox', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            allocation: 'may-exist', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
        });
        let current = active;
        let reads = 0;
        let rowReads = 0;
        let rowReply = createDeferred<Response>();
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://inventory-retake.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: request => {
            if (request.path === '/v1/machines/managed/actions/get') {
                rowReads += 1;
                return rowReply.promise;
            }
            if (request.path !== '/v1/machines/managed/actions/list') return undefined;
            reads += 1;
            return Response.json({ machines: current.archivedAt === undefined ? [current] : [] });
        } });
        const serverId = homes.homes.a!.id;
        const account = await captureLazyActionAccountContext(serverId);
        try {
            const first = retainManagedMachineInventory(account.accountLifetime, () => {});
            await waitForHomeGovernance(() => expect(first.getSnapshot().status).toBe('ready'));
            const settled = first.getSnapshot();
            const push = () => publishHomeAccountChange(serverId, [active.id], {
                feedPageConsumed: true, changeKinds: ['account'], managedMachineChangedIds: [active.id],
            });
            await act(async () => push());
            await waitForHomeGovernance(() => expect(rowReads).toBe(1));
            await act(async () => rowReply.resolve(Response.json(active)));
            await flushHookEffects({ cycles: 30 });
            expect(first.getSnapshot()).toBe(settled);
            await act(async () => publishHomeAccountChange(serverId, undefined, { source: 'connected', changesCatchUp: true }));
            await act(async () => {
                publishHomeAccountChangeWake(serverId, {
                    t: 'account-change', changeKinds: ['pluginDomain'], entityIds: ['unrelated-deployment'],
                }, 'socket');
            });
            first.dispose();
            for (let visit = 0; visit < 3; visit += 1) {
                const again = retainManagedMachineInventory(account.accountLifetime, () => {});
                await flushHookEffects({ cycles: 20 });
                expect(again.getSnapshot().status).toBe('ready');
                again.dispose();
            }
            expect(reads).toBe(1);
            // Leaving while the archive refresh is in flight must leave the retained row stale.
            const interrupted = retainManagedMachineInventory(account.accountLifetime, () => {});
            current = { ...active, archivedAt: 1, intentRevision: 2 };
            rowReply = createDeferred<Response>();
            await act(async () => push());
            await waitForHomeGovernance(() => expect(rowReads).toBe(2));
            interrupted.dispose();
            await act(async () => rowReply.resolve(Response.json(current)));
            const reopened = retainManagedMachineInventory(account.accountLifetime, () => {});
            try {
                await waitForHomeGovernance(() => expect(reopened.getSnapshot()).toMatchObject({ status: 'ready', machines: [] }));
                expect(reads).toBe(2);
            } finally { reopened.dispose(); }
            // A change pushed while nothing holds it is caught up on the next take.
            await act(async () => publishHomeAccountChange(serverId));
            const changed = retainManagedMachineInventory(account.accountLifetime, () => {});
            try { await waitForHomeGovernance(() => expect(reads).toBe(3)); }
            finally { changed.dispose(); }
        } finally {
            account.dispose();
            await homes.dispose();
        }
    });

    it('publishes a real approval transition from a settled failure and clears it on recovery', async () => {
        const settings = managedUiApprovalSettings(['machines.managed.list']);
        const homes = await serveAccountHomes({ homes: [{ key: 'a', serverUrl: 'https://inventory-failure-approval.test',
            serverIdentityId: 'srv_failure_approval', accountId: 'owner', currentAccount: true,
            settings,
        }], route: request => request.path === '/v1/features' || request.path === '/v1/features/authenticated'
                ? Response.json(createRootLayoutFeaturesResponse())
                : request.path === '/v1/machines/managed/actions/list' ? Response.json({ machines: [] }) : undefined });
        const serverId = homes.homes.a!.id;
        homes.replaceAccountSettings('a', { settings, version: 2 });
        const account = await captureLazyActionAccountContext(serverId);
        try {
            // Mirror the persisted Home policy at the restored live settings scope.
            await act(async () => storage.getState().applySettingsLocal(settings));
            await waitForHomeGovernance(async () => expect((await account.readSettings()).actionsSettingsV1?.actions?.['machines.managed.list']
                ?.approvalRequiredSurfaces).toEqual(['ui']));
        } catch (error) { account.dispose(); await homes.dispose(); throw error; }
        const publications: ManagedMachineInventoryEntry[] = [];
        // The real presenter stays pending on the person's platform dialog.
        const decline = createDeferred<boolean>();
        const accept = createDeferred<boolean>();
        const confirmation = vi.spyOn(Modal, 'confirm')
            .mockImplementationOnce(() => decline.promise).mockImplementationOnce(() => accept.promise);
        const inventory = retainManagedMachineInventory(account.accountLifetime, entry => publications.push(entry));
        try {
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(1));
            expect(inventory.getSnapshot()).toMatchObject({ status: 'loading' });
            expect(inventory.getSnapshot().approval).toBeUndefined();
            expect(homes.requests.filter(request => request.path === '/v1/machines/managed/actions/list')).toEqual([]);
            await act(async () => decline.resolve(false));
            await waitForHomeGovernance(() => expect(inventory.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'approval_canceled' }));
            const settled = inventory.getSnapshot();
            publications.length = 0;
            await act(async () => publishHomeAccountChange(serverId));
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(2));
            // Native Ask belongs to its presenter; revalidation retains the settled inventory until its answer changes.
            expect(inventory.getSnapshot()).toBe(settled);
            expect(inventory.getSnapshot()).toMatchObject({ status: 'error', errorCode: 'approval_canceled' });
            expect(publications).toEqual([]);
            await act(async () => accept.resolve(true));
            await waitForHomeGovernance(() => expect(inventory.getSnapshot().status).toBe('ready'));
            expect(inventory.getSnapshot()).toMatchObject({ status: 'ready', machines: [] });
            expect(inventory.getSnapshot().approval).toBeUndefined();
            expect(inventory.getSnapshot().errorCode).toBeUndefined();
        } finally {
            inventory.dispose();
            account.dispose();
            await homes.dispose();
        }
    });
    it('never publishes an unpartitioned collection frame on cold or warm route mounts', async () => {
        const homeId = 'srv_route_collection';
        const managed = ManagedMachineV1Schema.parse({ id: 'created', homeId, custodianAccountId: 'owner', enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Build box', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 1, availability: 'present', power: 'running', storage: 'retained' },
        });
        let answer = createDeferred<Response>();
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://route-collection.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: request => request.path === '/v1/machines/managed/actions/list'
            ? answer.promise
            : undefined });
        const serverId = homes.homes.a!.id;
        const ids = [serverId];
        const groups = [{ serverId, serverName: 'Home', accountScope: { serverId, accountId: 'owner' }, status: 'idle' as const,
            machines: [createMachineFixture({ id: 'guest' })] }];
        await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, groups[0]!.machines);
        publishMachineActivityForTest(groups[0]!.machines);
        type Frame = ReturnType<typeof useMachineCollection>;
        const frames: Frame[] = [];
        const publicSections = (collection: Frame) => collection.sections.map(section => ({
            serverId: section.serverId, title: section.title, archived: section.archived,
            rows: section.rows.map(row => ({ key: machineCollectionRowKey(row), title: row.title, host: row.host,
                platform: row.platform, online: row.online, status: row.status, presence: row.presence,
                presenceWord: row.presenceWord, reason: row.reason, ownership: row.ownership, ownerName: row.ownerName })),
        }));
        function useRouteCollection() {
            const inventory = useManagedMachineInventory(ids, undefined, undefined, true);
            const collection = useMachineCollection({ groups, groupedByHome: false,
                managedByServerId: inventory.machinesByServerId, managedFirstAnswerPending: inventory.firstAnswerPending });
            frames.push(collection);
            return collection;
        }
        const cold = await renderHook(useRouteCollection);
        try {
            expect(frames.length).toBeGreaterThan(0);
            expect(frames.every(frame => frame.count === 0 && frame.sections.length === 0)).toBe(true);
            answer.resolve(Response.json({ machines: [managed] }));
            await waitForHomeGovernance(() => expect(cold.getCurrent().machineCount).toBe(1));
            const settled = cold.getCurrent();
            const rows = settled.sections.flatMap(section => section.rows);
            expect(rows).toHaveLength(1);
            expect(settled.sections.find(section => section.rows.length > 0)?.title).toBe(t('machines.destinations.created'));
            expect(rows[0]).toMatchObject({ kind: 'machine', machineId: 'guest', host: null });
            await cold.unmount();
            const idleRequests = homes.requests.length;
            await act(async () => publishHomeAccountChange(serverId));
            await flushHookEffects();
            expect(homes.requests.length).toBe(idleRequests);
            answer = createDeferred<Response>();
            const requestCount = homes.requests.length;
            frames.length = 0;
            const warm = await renderHook(useRouteCollection);
            try {
                expect(frames.length).toBeGreaterThan(0);
                expect(frames.every(frame => frame.machineCount === 1 && frame.sections.some(section =>
                    section.title === t('machines.destinations.created') && section.rows.length === 1))).toBe(true);
                expect(warm.getCurrent().machineCount).toBe(1);
                // Presence sources are deliberately compact linked projections, not a stable public row shape.
                expect(publicSections(warm.getCurrent())).toEqual(publicSections(settled));
                await waitForHomeGovernance(() => expect(homes.requests.length).toBeGreaterThan(requestCount));
                answer.resolve(Response.json({ machines: [] }));
                await waitForHomeGovernance(() => expect(warm.getCurrent().sections.some(section =>
                    section.title === t('machines.destinations.created') && section.rows.length === 1)).toBe(false));
            } finally { await warm.unmount(); }
            retireActiveServerAccountScopeLifetime();
            answer = createDeferred<Response>();
            frames.length = 0;
            const retired = await renderHook(useRouteCollection);
            try {
                expect(frames[0]).toMatchObject({ count: 0, firstAnswerPending: true });
            } finally {
                answer.resolve(Response.json({ machines: [] }));
                await retired.unmount();
            }
        } finally {
            answer.resolve(Response.json({ machines: [managed] }));
            await cold.unmount();
        }
    });
    it('pushes a removal receipt into mounted rail rows with no reload or unrelated row renders', async () => {
        const homeId = 'srv_rail_removal';
        const managed = ManagedMachineV1Schema.parse({ id: 'removed', homeId, custodianAccountId: 'owner', enrolledMachineId: 'guest-0',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 1, availability: 'present', power: 'running', storage: 'retained' },
        });
        let current = managed;
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://rail-removal.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: request => {
            if (request.path === '/v1/machines/managed/actions/list') return Response.json({ machines:
                ManagedListInputV1Schema.parse(request.body).archived === true ? [] : [current] });
            if (request.path === '/v1/machines/managed/actions/get') return Response.json(current);
            return undefined;
        } });
        const serverId = homes.homes.a!.id;
        const ids = [serverId];
        const scope = { serverId, accountId: 'owner' };
        // RELOAD 81's rail had 62 Machines. Keep their heartbeats fresh across removal.
        const machines = Array.from({ length: 62 }, (_, index) => createMachineFixture({
            id: `guest-${index}`, active: true, activeAt: Date.now(),
        }));
        await publishMachineInventoryForTest(scope, machines);
        publishMachineActivityForTest(machines);
        const groups = [{ serverId, serverName: 'Home', accountScope: scope, status: 'idle' as const, machines }];
        const counters = new Map<string, ReturnType<typeof createRenderCommitCounter>>();
        const Row = React.memo(function Row({ row }: Readonly<{ row: MachineCollectionRow }>) {
            const key = machineCollectionRowKey(row);
            let counter = counters.get(key);
            if (!counter) { counter = createRenderCommitCounter(); counters.set(key, counter); }
            useRenderCommitCounter(counter);
            return React.createElement('row', { row });
        });
        function Rail() {
            const inventory = useManagedMachineInventory(ids, undefined, undefined, true);
            const collection = useMachineCollection({ groups, groupedByHome: false, managedByServerId: inventory.machinesByServerId });
            return collection.sections.flatMap(section => section.rows.map(row => React.createElement(Row, { key: machineCollectionRowKey(row), row })));
        }
        const screen = await renderScreen(React.createElement(Rail));
        const detail = await renderHook(() => useManagedMachineInventory(ids, managed.id));
        const rows = () => screen.tree.findAll(node => String(node.type) === 'row').map(node => node.props.row as MachineCollectionRow);
        try {
            await waitForHomeGovernance(() => {
                expect(detail.getCurrent().entries[serverId]?.status).toBe('ready');
                expect(rows().find(row => row.machineId === 'guest-0')?.online).toBe(true);
            });
            const requests = homes.requests.length;
            for (const counter of counters.values()) counter.reset();
            current = { ...managed, allocation: 'confirmed-absent', desired: 'delete', intentRevision: 2,
                observation: { observedAt: 2, availability: 'absent' } };
            await act(async () => { await detail.getCurrent().refresh(); });
            await flushHookEffects({ cycles: 30 });
            expect(detail.getCurrent().machinesByServerId[serverId]?.[0]).toMatchObject({ allocation: 'confirmed-absent' });
            expect(rows().find(row => row.managedId === managed.id)).toMatchObject({ online: false, status: 'offline', presence: t('managedPower.ended') });
            expect(rows().filter(row => row.online)).toHaveLength(61);
            expect([...counters.entries()].filter(([key]) => !key.endsWith(':guest-0') && !key.endsWith(':removed'))
                .reduce((sum, [, counter]) => sum + counter.read().renders, 0)).toBe(0);
            expect(homes.requests.slice(requests).map(request => request.path)).toEqual(['/v1/machines/managed/actions/get']);

            for (const counter of counters.values()) counter.reset();
            await act(async () => { await detail.getCurrent().refresh(); });
            await flushHookEffects({ cycles: 30 });
            expect([...counters.values()].reduce((sum, counter) => sum + counter.read().renders, 0)).toBe(0);

            // Exercise the ordinary push path too, including restored native presence.
            current = { ...managed, intentRevision: 3 };
            await act(async () => publishHomeAccountChange(serverId, [managed.id], { source: 'socket', machineResourcesAffect: true }));
            await waitForHomeGovernance(() => expect(rows().find(row => row.machineId === 'guest-0')?.online).toBe(true));
            for (const counter of counters.values()) counter.reset();
            current = { ...managed, allocation: 'confirmed-absent', desired: 'delete', intentRevision: 4,
                observation: { observedAt: 4, availability: 'absent' } };
            await act(async () => publishHomeAccountChange(serverId, [managed.id], { source: 'socket', machineResourcesAffect: true }));
            await waitForHomeGovernance(() => expect(rows().find(row => row.managedId === managed.id))
                .toMatchObject({ online: false, status: 'offline', presence: t('managedPower.ended') }));
            expect([...counters.entries()].filter(([key]) => !key.endsWith(':guest-0') && !key.endsWith(':removed'))
                .reduce((sum, [, counter]) => sum + counter.read().renders, 0)).toBe(0);
        } finally {
            await detail.unmount();
            await screen.unmount();
        }
    });
    // A busy Account pushes Machine changes all day; a row-level re-read or a list revalidation that finds the same
    // rows is not an inventory change, whichever read answered last.
    it('publishes nothing when row-level and list re-reads find the same rows', async () => {
        const homeId = 'srv_equal_rereads';
        const managed = ManagedMachineV1Schema.parse({ id: 'steady', homeId, custodianAccountId: 'owner', enrolledMachineId: 'guest-steady',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 1, availability: 'present', power: 'running', storage: 'retained' },
        });
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://equal-rereads.test', serverIdentityId: homeId, accountId: 'owner' },
        ], route: request => {
            if (request.path === '/v1/machines/managed/actions/list') return Response.json({ machines:
                ManagedListInputV1Schema.parse(request.body).archived === true ? [] : [managed] });
            if (request.path === '/v1/machines/managed/actions/get') return Response.json(managed);
            return undefined;
        } });
        const serverId = homes.homes.a!.id;
        const ids = [serverId];
        let renders = 0;
        const hook = await renderHook(() => { renders += 1; return useManagedMachineInventory(ids, undefined, undefined, true); });
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('ready'));
            await flushHookEffects({ cycles: 30 });
            const settled = renders;
            const entry = hook.getCurrent().entries[serverId];
            for (let round = 0; round < 2; round++) {
                // A pushed change re-reads the row, then a revalidation re-reads the list: both find the same row.
                await act(async () => publishHomeAccountChange(serverId, [managed.id], { source: 'socket', machineResourcesAffect: true,
                    managedMachineChangedIds: [managed.id] }));
                await waitForHomeGovernance(() => expect(homes.requests.filter(request => request.path === '/v1/machines/managed/actions/get')).toHaveLength(round + 1));
                await flushHookEffects({ cycles: 30 });
                await act(async () => { await hook.getCurrent().refresh(); });
                await flushHookEffects({ cycles: 30 });
            }
            expect(renders - settled).toBe(0);
            expect(hook.getCurrent().entries[serverId]).toBe(entry);
        } finally {
            await hook.unmount();
        }
    });
    it('retains only the addressed execution target and settles pushed power changes without passive power effects', async () => {
        const asleep = ManagedMachineV1Schema.parse({ id: 'managed', homeId: 'srv_target', custodianAccountId: 'owner', enrolledMachineId: 'guest',
            launch: { provider: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, name: 'Guest', choices: {} },
            resource: { contributionRef: { pluginId: 'custom.compute', localId: 'vm' }, schemaVersion: 1, value: { id: 'native' } },
            allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            observation: { observedAt: 1, availability: 'present', power: 'stopped', storage: 'retained' },
        });
        let current = asleep;
        const selections: unknown[] = [];
        const effects: string[] = [];
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://exact-wake-inventory.test', serverIdentityId: 'srv_target', accountId: 'owner' },
        ], route: request => {
            if (request.path === '/v1/machines/managed/actions/list') {
                selections.push(request.body);
                return Response.json({ machines: [current] });
            }
            if (request.path.includes('/managed/')) effects.push(request.path);
            return undefined;
        } });
        const account = await captureLazyActionAccountContext(homes.homes.a!.id);
        let latest: ManagedMachineInventoryEntry | undefined;
        const inventory = retainManagedMachineInventory(account.accountLifetime, entry => { latest = entry; }, { enrolledMachineId: 'guest' });
        try {
            await vi.waitFor(() => expect(latest?.status).toBe('ready'));
            expect(selections).toEqual([{ homeId: 'srv_target', enrolledMachineId: 'guest' }]);
            current = { ...asleep, observation: { ...asleep.observation!, power: 'running', observedAt: 2 } };
            publishHomeAccountChange(account.serverId, ['managed'], { source: 'socket', machineResourcesAffect: true });
            await vi.waitFor(() => expect(latest?.machines[0]?.observation?.power).toBe('running'));
            expect(selections).toHaveLength(2);
            expect(selections[1]).toEqual(selections[0]);
            expect(effects).toEqual([]);
            inventory.dispose();
            publishHomeAccountChange(account.serverId, ['managed'], { source: 'socket', machineResourcesAffect: true });
            await flushHookEffects();
            expect(selections).toHaveLength(2);
        } finally { inventory.dispose(); account.dispose(); await homes.dispose(); }
    });
    it('keeps admitted absence visible across a narrower overlapping inventory admitted from the held census', async () => {
        const homeId = 'srv_absence';
        const absent = ManagedMachineV1Schema.parse({ id: 'removed', homeId, custodianAccountId: 'owner', enrolledMachineId: 'ghost',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'confirmed-absent', creationState: 'active',
            desired: 'delete', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const archived = { ...absent, id: 'archived', enrolledMachineId: 'retired', archivedAt: 1 };
        const coldRead = createDeferred<Response>();
        let lists = 0;
        // Secure storage and HTTP are boundaries; both inventory readers and admission stay real.
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://inventory-absence.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                return ++lists === 1 ? Response.json({ machines: [absent, archived] }) : coldRead.promise;
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        const held = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute, true), { flushOptions: { cycles: 30 } });
        const narrow = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute), { flushOptions: { cycles: 30 } });
        const observer = await renderHook(() => useAdmittedManagedMachineAbsentEnrolledIds(serverId,
            held.getCurrent().bindings.get(serverId), execute));
        try {
            expect(held.getCurrent().entries[serverId]?.status).toBe('ready');
            // The narrower current-only reader is admitted from the held settled census, not read again.
            expect(narrow.getCurrent().entries[serverId]?.status).toBe('ready');
            expect([...observer.getCurrent()]).toEqual(['ghost']);
            expect(lists).toBe(1);
            coldRead.resolve(Response.json({ machines: [absent] }));
            await flushHookEffects({ cycles: 30 });
            expect([...observer.getCurrent()]).toEqual(['ghost']);
        } finally {
            coldRead.resolve(Response.json({ machines: [absent] }));
            await observer.unmount();
            await narrow.unmount();
            await held.unmount();
            await homes.dispose();
        }
    });
    it('publishes only changed rows and Home indexes across a shared 128-Machine active/archive refresh', async () => {
        const rows = (homeId: string, accountId: string) => Array.from({ length: 128 }, (_, index) => ManagedMachineV1Schema.parse({
            id: `managed-${index}`, homeId, custodianAccountId: accountId, enrolledMachineId: `guest-${index}`,
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: `Guest ${index}`, choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            ...(index === 127 ? { archivedAt: 1 } : {}),
        }));
        const machines = { a: rows('srv_cost_a', 'owner'), b: rows('srv_cost_b', 'owner') };
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://inventory-cost-a.test', serverIdentityId: 'srv_cost_a', accountId: 'owner' },
            { key: 'b', serverUrl: 'https://inventory-cost-b.test', serverIdentityId: 'srv_cost_b', accountId: 'owner' },
        ], route: request => {
            if (request.path !== '/v1/machines/managed/actions/list') return undefined;
            const { archived } = ManagedListInputV1Schema.parse(request.body);
            const rows = machines[request.home as keyof typeof machines];
            return Response.json({ machines: archived === 'all' ? rows : rows.filter(row => Boolean(row.archivedAt) === Boolean(archived)) });
        } });
        const realExecute = createDefaultActionExecutor().execute;
        let readAdmissions = 0;
        // Transparent observation at the public Action boundary: cancelled admission
        // is still work even when supersession prevents its later HTTP request.
        const execute: typeof realExecute = (...args) => {
            if (args[0] === 'machines.managed.list') readAdmissions += 1;
            return realExecute(...args);
        };
        const ids = [homes.homes.a!.id, homes.homes.b!.id];
        let publications = 0;
        const hook = await renderHook(() => {
            publications += 1;
            return ({
            first: useManagedMachineInventory(ids, undefined, execute, true),
            second: useManagedMachineInventory(ids, undefined, execute, true),
        }); }, { flushOptions: { cycles: 30 } });
        try {
            const lists = () => homes.requests.filter(request => request.path === '/v1/machines/managed/actions/list');
            await vi.waitFor(() => expect(Object.values(hook.getCurrent().first.entries).map(entry => entry.status)).toEqual(['ready', 'ready']));
            // Account restoration may revalidate during bootstrap (the isolation case below).
            // PERF-L12-I-BRIEF.md P-04 counts steady equal refreshes, once both Homes are ready.
            const initialReads = lists().length;
            const initialAdmissions = readAdmissions;
            const before = hook.getCurrent().first;
            expect(before.machinesByServerId[ids[0]!]).toHaveLength(128);
            publications = 0;
            for (const kind of ['session', 'discussion', 'automation'] as const) {
                for (let index = 0; index < 4; index += 1) {
                    await act(async () => publishHomeAccountChange(ids[0]!, [`unrelated-${index}`], { source: 'socket', changeKinds: [kind] }));
                    await flushHookEffects({ cycles: 30 });
                }
            }
            await act(async () => publishHomeAccountChange(ids[0]!, ['workflow-run:unrelated'], { source: 'socket', changeKinds: ['account'] }));
            await flushHookEffects({ cycles: 30 });
            expect(lists()).toHaveLength(initialReads);
            expect(readAdmissions).toBe(initialAdmissions);
            expect(publications).toBe(0);
            for (let index = 0; index < 4; index += 1) {
                await act(async () => publishHomeAccountChange(ids[0]!));
                await vi.waitFor(() => expect(lists()).toHaveLength(initialReads + index + 1));
                await flushHookEffects({ cycles: 30 });
            }
            expect(lists()).toHaveLength(initialReads + 4);
            expect(readAdmissions).toBe(initialAdmissions + 4);
            expect(publications).toBe(0);
            expect(hook.getCurrent().first.entries).toBe(before.entries);
            expect(hook.getCurrent().first.machinesByServerId).toBe(before.machinesByServerId);
            expect(hook.getCurrent().first.machinesByEnrolledMachineIdByServerId).toBe(before.machinesByEnrolledMachineIdByServerId);
            machines.a[64] = { ...machines.a[64]!, intentRevision: 2 };
            await act(async () => publishHomeAccountChange(ids[0]!));
            await vi.waitFor(() => expect(hook.getCurrent().first.machinesByEnrolledMachineIdByServerId[ids[0]!]!['guest-64']?.intentRevision).toBe(2));
            await flushHookEffects({ cycles: 30 });
            const after = hook.getCurrent().first;
            const changed = after.machinesByServerId[ids[0]!]!.filter((row, index) => row !== before.machinesByServerId[ids[0]!]![index]);
            expect(changed.map(row => row.id)).toEqual(['managed-64']);
            expect(after.machinesByServerId[ids[1]!]).toBe(before.machinesByServerId[ids[1]!]);
            expect(after.machinesByEnrolledMachineIdByServerId[ids[1]!]).toBe(before.machinesByEnrolledMachineIdByServerId[ids[1]!]);
            expect(after.machinesByEnrolledMachineIdByServerId[ids[0]!]!['guest-0']).toBe(before.machinesByEnrolledMachineIdByServerId[ids[0]!]!['guest-0']);
            expect(after.machinesByEnrolledMachineIdByServerId[ids[0]!]!['guest-64']?.intentRevision).toBe(2);
            expect(publications).toBeGreaterThan(0);
            expect(after.machinesByEnrolledMachineIdByServerId[ids[0]!]!['guest-127']).toBeUndefined();
            expect(hook.getCurrent().second.machinesByServerId[ids[0]!]).toBe(after.machinesByServerId[ids[0]!]);
        } finally { await hook.unmount(); await homes.dispose(); }
    });
    it('keeps a hydrated same-Home inventory ready while its revalidation is in flight', async () => {
        const homeId = 'srv_inventory_revalidate';
        const machine = ManagedMachineV1Schema.parse({ id: 'pending', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const revalidation = createDeferred<Response>();
        let reads = 0;
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://managed-inventory-revalidate.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                return reads++ === 0 ? Response.json({ machines: [machine] }) : revalidation.promise;
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        const hook = await renderHook(() => useManagedMachineInventory([serverId], undefined,
            execute), { flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('ready'));
            expect(hook.getCurrent().entries[serverId]?.status).toBe('ready');
            const displayRows = hook.getCurrent().machinesByServerId;
            const enrolledRows = hook.getCurrent().machinesByEnrolledMachineIdByServerId;
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(reads).toBe(2));
            expect(reads).toBe(2);
            expect(hook.getCurrent().entries[serverId]).toMatchObject({ status: 'ready', machines: [{ id: 'pending' }] });
            expect(hook.getCurrent().loading).toBe(false);
            await act(async () => revalidation.resolve(Response.json({ machines: [machine] })));
            await flushHookEffects({ cycles: 20 });
            expect(hook.getCurrent().entries[serverId]?.status).toBe('ready');
            // The completed read is a new receipt, not new Machine display facts.
            // A rebuilt index invalidates the entire open picker even though its
            // admitted row array was retained by this same inventory owner.
            expect(hook.getCurrent().machinesByServerId).toBe(displayRows);
            expect(hook.getCurrent().machinesByEnrolledMachineIdByServerId).toBe(enrolledRows);
        } finally {
            revalidation.resolve(Response.json({ machines: [machine] }));
            await hook.unmount();
            await homes.dispose();
        }
    });
    it.each(['get', 'list'] as const)('isolates shared %s demand by Home and retires old Account reads', async kind => {
        const oldReply = createDeferred<Response>();
        let delayAlice = false;
        const path = `/v1/machines/managed/actions/${kind}`;
        const row = (homeId: string, accountId: string) => ManagedMachineV1Schema.parse({ id: 'guest', homeId,
            custodianAccountId: accountId,
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: `${accountId} guest`, choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
        const reply = (homeId: string, accountId: string) => {
            const machine = row(homeId, accountId);
            return Response.json(kind === 'get' ? machine : { machines: [machine] });
        };
        const homes = await serveAccountHomes({ homes: [
            { key: 'a', serverUrl: 'https://shared-inventory-a.test', serverIdentityId: 'srv_shared_a', accountId: 'alice' },
            { key: 'b', serverUrl: 'https://shared-inventory-b.test', serverIdentityId: 'srv_shared_b', accountId: 'alice' },
        ], route: request => request.path === path
            ? delayAlice && request.home === 'a' && request.accountId === 'alice' ? oldReply.promise
                : reply(request.home === 'a' ? 'srv_shared_a' : 'srv_shared_b', request.accountId!) : undefined });
        const firstExecute = createFrontDoorActionExecute();
        const secondExecute = createFrontDoorActionExecute();
        const a = homes.homes.a!.id;
        const b = homes.homes.b!.id;
        const managedId = kind === 'get' ? 'guest' : undefined;
        const hook = await renderHook(() => ({
            first: useManagedMachineInventory([a], managedId, firstExecute),
            second: useManagedMachineInventory([a], managedId, secondExecute),
            third: useManagedMachineInventory([a], managedId),
            other: useManagedMachineInventory([b], managedId),
        }), { flushOptions: { cycles: 25 } });
        try {
            const requests = () => homes.requests.filter(request => request.path === path);
            // Real connection restoration can invalidate the focused Home during bootstrap.
            // This case owns Account isolation; the scale-shaped case above owns shared-read cost.
            await waitForHomeGovernance(() => expect(hook.getCurrent().first.machinesByServerId[a]).toMatchObject([{ homeId: 'srv_shared_a', custodianAccountId: 'alice' }]));
            await waitForHomeGovernance(() => expect(hook.getCurrent().other.machinesByServerId[b]).toMatchObject([{ homeId: 'srv_shared_b', custodianAccountId: 'alice' }]));
            expect(hook.getCurrent().first.machinesByServerId[a]).toBe(hook.getCurrent().second.machinesByServerId[a]);
            const previousAccountReads = requests().filter(request => request.home === 'a').length;
            const otherRows = hook.getCurrent().other.machinesByServerId[b];
            delayAlice = true;
            await act(async () => publishHomeAccountChange(a));
            await waitForHomeGovernance(() => expect(requests().filter(request => request.home === 'a')).toHaveLength(previousAccountReads + 1));
            const oldRequest = requests().filter(request => request.home === 'a').at(-1);
            await act(async () => homes.switchAccount('a', 'bob'));
            await waitForHomeGovernance(() => expect(hook.getCurrent().first.machinesByServerId[a]).toMatchObject([{ launch: { name: 'bob guest' } }]));
            expect(oldRequest?.signal?.aborted).toBe(true);
            expect(hook.getCurrent().second.machinesByServerId[a]).toBe(hook.getCurrent().first.machinesByServerId[a]);
            expect(hook.getCurrent().third.machinesByServerId[a]).toBe(hook.getCurrent().first.machinesByServerId[a]);
            await act(async () => oldReply.resolve(reply('srv_shared_a', 'alice')));
            await flushHookEffects({ cycles: 25 });
            expect(hook.getCurrent().first.machinesByServerId[a]).toMatchObject([{ launch: { name: 'bob guest' } }]);
            expect(hook.getCurrent().other.machinesByServerId[b]).toBe(otherRows);
            expect(requests().filter(request => request.home === 'a').slice(previousAccountReads).map(request => request.accountId))
                .toEqual(['alice', 'bob']);
        } finally { oldReply.resolve(reply('srv_shared_a', 'alice')); await hook.unmount(); await homes.dispose(); }
    });
    it('shows archived recovery alongside current resources in the Machines collection', async () => {
        const inputs: unknown[] = [];
        let listReply: 'ready' | 'unavailable' | 'denied' = 'ready';
        const homeId = 'srv_archived';
        const machine = { id: 'active', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://archived-inventory.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const input = ManagedListInputV1Schema.parse(request.body);
                inputs.push(input);
                if (listReply === 'unavailable') throw new Error('inventory_unavailable');
                if (listReply === 'denied') return Response.json({ code: 'permission_denied' }, { status: 403 });
                const retired = { ...machine, id: 'retired', archivedAt: 1 };
                return Response.json({ machines: input.archived === 'all' ? [machine, retired] : input.archived ? [retired] : [machine] });
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        const hook = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute, true), { flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('ready'));
            expect(inputs).toEqual([{ homeId, archived: 'all' }]);
            expect(hook.getCurrent().machinesByServerId[serverId]?.map(row => row.id)).toEqual(['active', 'retired']);
            listReply = 'unavailable';
            machine.launch.name = 'Current guest';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('error'));
            expect(hook.getCurrent().machinesByServerId[serverId]?.[0]?.launch?.name).toBe('Guest');
            expect(hook.getCurrent().machinesByServerId[serverId]?.map(row => row.id)).toEqual(['active', 'retired']);
            listReply = 'ready';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().machinesByServerId[serverId]?.[0]?.launch?.name).toBe('Current guest'));
            listReply = 'denied';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('denied'));
            expect(hook.getCurrent().machinesByServerId[serverId]).toEqual([]);
        } finally {
            await hook.unmount();
            await homes.dispose();
        }
    });
    it('admits a later current-only reader from a settled archive-including inventory without a second list read', async () => {
        const inputs: unknown[] = [];
        const homeId = 'srv_derived';
        const machine = { id: 'active', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://derived-inventory.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const input = ManagedListInputV1Schema.parse(request.body);
                inputs.push(input);
                const retired = { ...machine, id: 'retired', archivedAt: 1 };
                return Response.json({ machines: input.archived === 'all' ? [machine, retired] : input.archived ? [retired] : [machine] });
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        const collection = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute, true), { flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(collection.getCurrent().entries[serverId]?.status).toBe('ready'));
            const picker = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute), { flushOptions: { cycles: 20 } });
            try {
                await waitForHomeGovernance(() => expect(picker.getCurrent().entries[serverId]?.status).toBe('ready'));
                expect({ reads: inputs.length, rows: picker.getCurrent().machinesByServerId[serverId]?.map(row => row.id) })
                    .toEqual({ reads: 1, rows: ['active'] });
                // Both readers still follow a real change.
                machine.launch.name = 'Renamed';
                await act(async () => publishHomeAccountChange(serverId));
                await waitForHomeGovernance(() => expect(picker.getCurrent().machinesByServerId[serverId]?.[0]?.launch?.name).toBe('Renamed'));
            } finally { await picker.unmount(); }
        } finally {
            await collection.unmount();
            await homes.dispose();
        }
    });
    it('shares one list on mount and broad wake across three equivalent Action front doors', async () => {
        const inputs: unknown[] = [];
        const exactIds: string[] = [];
        const wakeReply = createDeferred<void>();
        let holdList = false;
        const homeId = 'srv_joined';
        const machine = { id: 'active', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://joined-inventory.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: async request => {
                if (request.path === '/v1/machines/managed/actions/get') {
                    const input = ManagedGetInputV1Schema.parse(request.body);
                    if (!('managedId' in input)) throw new Error('expected exact managed ID');
                    exactIds.push(input.managedId);
                    return Response.json(machine);
                }
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const input = ManagedListInputV1Schema.parse(request.body);
                inputs.push(input);
                if (holdList) await wakeReply.promise;
                const retired = { ...machine, id: 'retired', archivedAt: 1 };
                return Response.json({ machines: input.archived === 'all' ? [machine, retired] : input.archived ? [retired] : [machine] });
            },
        });
        const serverId = homes.homes.a!.id;
        const collectionExecute = createFrontDoorActionExecute();
        const pickerExecute = createFrontDoorActionExecute();
        const readers = await renderHook(() => [
            useManagedMachineInventory([serverId], undefined, collectionExecute, true),
            useManagedMachineInventory([serverId], undefined, pickerExecute),
            useManagedMachineInventory([serverId]),
        ], { flushOptions: { cycles: 20 } });
        try {
            const names = () => readers.getCurrent().map(reader => reader.machinesByServerId[serverId]?.[0]?.launch?.name);
            await waitForHomeGovernance(() => expect(names()).toEqual(['Guest', 'Guest', 'Guest']));
            expect(inputs).toEqual([{ homeId, archived: 'all' }]);
            expect(readers.getCurrent().map(reader => reader.machinesByServerId[serverId]?.map(row => row.id)))
                .toEqual([['active', 'retired'], ['active'], ['active']]);

            holdList = true;
            machine.launch.name = 'Renamed';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(inputs).toHaveLength(2));
            await act(async () => { for (const reader of readers.getCurrent()) reader.refresh(); });
            await flushHookEffects();
            expect(inputs).toHaveLength(2);
            expect(names()).toEqual(['Guest', 'Guest', 'Guest']);
            holdList = false;
            await act(async () => wakeReply.resolve());
            await waitForHomeGovernance(() => expect(names()).toEqual(['Renamed', 'Renamed', 'Renamed']));

            machine.launch.name = 'Refreshed';
            await act(async () => readers.getCurrent()[1]!.refresh());
            await waitForHomeGovernance(() => expect(names()).toEqual(['Refreshed', 'Refreshed', 'Refreshed']));
            expect(inputs).toHaveLength(3);

            machine.launch.name = 'Targeted';
            await act(async () => publishHomeAccountChange(serverId, [machine.id], { source: 'socket', changeKinds: ['account'],
                managedMachineChangedIds: [machine.id], managedMachineInventoryAffect: true }));
            await waitForHomeGovernance(() => expect(names()).toEqual(['Targeted', 'Targeted', 'Targeted']));
            expect(exactIds).toEqual([machine.id]);
            expect(inputs).toHaveLength(3);
        } finally {
            wakeReply.resolve();
            await readers.unmount();
            await homes.dispose();
        }
    });
    it('shares one Home list when the launch picker opens before archive demand and a Machine comes online', async () => {
        const inputs: unknown[] = [];
        const homeId = 'srv_joined';
        const machine = { id: 'active', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://joined-inventory.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                const input = ManagedListInputV1Schema.parse(request.body);
                inputs.push(input);
                const retired = { ...machine, id: 'retired', archivedAt: 1 };
                return Response.json({ machines: input.archived === 'all' ? [machine, retired] : input.archived ? [retired] : [machine] });
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        // The Workflow Start placement picker uses the same current-only selection model as New Session.
        // Start with that demand so the shared read must work regardless of mount order.
        const both = await renderHook(() => ({
            picker: useManagedMachineInventory([serverId], undefined, execute),
            collection: useManagedMachineInventory([serverId], undefined, execute, true),
        }), { flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(both.getCurrent().picker.entries[serverId]?.status).toBe('ready'));
            await waitForHomeGovernance(() => expect(both.getCurrent().collection.entries[serverId]?.status).toBe('ready'));
            const firstReadCount = inputs.length;
            const controller = createMachineFixture({ id: 'controller', active: false, activeAt: 1 });
            await publishMachineInventoryForTest({ serverId, accountId: 'owner' }, [controller]);
            await act(async () => {
                flushMachineActivityUpdates({
                    sourceServerId: serverId,
                    updates: new Map([[controller.id, { id: controller.id, active: true, activeAt: Date.now() }]]),
                });
                publishHomeAccountChangeWake(serverId, { t: 'account-change', changeKinds: ['machine'], entityIds: [controller.id] }, 'socket');
            });
            await flushHookEffects();
            const afterActivity = inputs.length - firstReadCount;
            const pickerRows = both.getCurrent().picker.machinesByServerId[serverId]?.map(row => row.id);
            const collectionRows = both.getCurrent().collection.machinesByServerId[serverId]?.map(row => row.id);
            machine.launch.name = 'Renamed';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(both.getCurrent().picker.machinesByServerId[serverId]?.[0]?.launch?.name).toBe('Renamed'));
            expect({ firstReadCount, afterActivity, afterChange: inputs.length - firstReadCount - afterActivity, pickerRows, collectionRows })
                .toEqual({ firstReadCount: 1, afterActivity: 0, afterChange: 1, pickerRows: ['active'], collectionRows: ['active', 'retired'] });
            expect(inputs).toEqual([{ homeId, archived: 'all' }, { homeId, archived: 'all' }]);
        } finally {
            await both.unmount();
            await homes.dispose();
        }
    });
    it('keeps Ask-first list and saved-resource reads on the mounted public review while retaining rows after cancellation', async () => {
        const target = await upsertAndActivateServer({ serverUrl: 'https://managed-inventory-approval.test', scope: 'tab' });
        await setServerProfileIdentityForUrl(target.serverUrl, 'srv_inventory_approval');
        const other = await upsertServerProfileOnly({ serverUrl: 'https://other-inventory-approval.test' });
        await setServerProfileIdentityForUrl(other.serverUrl, 'srv_other_inventory');
        vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockResolvedValue({ token: createAccountTokenForTests('owner', { currentAccount: true }) });
        const machine = { id: 'pending', homeId: 'srv_inventory_approval', custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const settings = managedUiApprovalSettings(['machines.managed.list', 'machines.managed.get']);
        const reads: string[] = [];
        let otherListReads = 0;
        setRuntimeFetch(async (raw, init) => {
            const url = new URL(String(raw));
            const path = url.pathname;
            if (path === '/v1/auth/ping') return Response.json({ ok: true });
            if (path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture({ version: 1, updatedAt: 1 }));
            if (url.host === 'other-inventory-approval.test') {
                if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
                if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
                if (path === '/v1/machines/managed/actions/list') { otherListReads++; return Response.json({ machines: [{ ...machine, homeId: 'srv_other_inventory' }] }); }
                if (path === '/v1/machines/managed/actions/get') return Response.json({ ...machine, homeId: 'srv_other_inventory' });
            }
            if (path === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: settings }, version: 1 });
            if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
            if (path === '/v1/features' || path === '/v1/features/authenticated') return Response.json(createRootLayoutFeaturesResponse());
            if (path === '/v1/machines/managed/actions/list') { reads.push('list'); return Response.json({ machines: [machine] }); }
            if (path === '/v1/machines/managed/actions/get') { reads.push('get'); return Response.json(machine); }
            return Response.json({ error: 'unexpected_route' }, { status: 404 });
        });
        await act(async () => storage.getState().applySettingsLocal(settings));
        const execute = createDefaultActionExecutor().execute;
        const decisions = Array.from({ length: 4 }, () => createDeferred<boolean>());
        const confirmation = vi.spyOn(Modal, 'confirm');
        for (const decision of decisions) confirmation.mockImplementationOnce(() => decision.promise);
        const hook = await renderHook(({ id }: { id?: string }) => {
            const inventory = useManagedMachineInventory([target.id, other.id], id, execute);
            const joined = useManagedMachineInventory([target.id], id, execute);
            return { ...inventory, joined };
        },
            { initialProps: {}, flushOptions: { cycles: 20 } });
        try {
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(1));
            expect(hook.getCurrent().entries.srv_inventory_approval).toMatchObject({ status: 'loading' });
            expect(hook.getCurrent().entries.srv_inventory_approval?.approval).toBeUndefined();
            expect(reads).toEqual([]);
            expect(hook.getCurrent().machinesByServerId[target.id]).toEqual([]);
            await act(async () => decisions[0]!.resolve(true));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries.srv_inventory_approval)
                .toMatchObject({ status: 'ready', machines: [{ id: 'pending' }] }));
            expect(reads).toEqual(['list']);
            const otherReadsBefore = otherListReads;
            await act(async () => publishHomeAccountChange(other.id));
            await waitForHomeGovernance(() => expect(otherListReads).toBe(otherReadsBefore + 1));
            await act(async () => publishHomeAccountChange(target.id, ['unrelated-artifact'], { changeKinds: ['artifact'] }));
            await flushHookEffects({ cycles: 20 });
            expect(reads).toEqual(['list']);
            await hook.rerender({ id: machine.id });
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(2));
            expect(hook.getCurrent().machinesByServerId[target.id]).toEqual([]);
            expect(reads).toEqual(['list']);
            await act(async () => decisions[1]!.resolve(true));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries.srv_inventory_approval)
                .toMatchObject({ status: 'ready', machines: [{ id: 'pending' }] }));
            // An Ask-first Get cannot issue a separate naming read before approval.
            expect(reads).toEqual(['list', 'get']);
            await act(async () => publishHomeAccountChange(target.id));
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(3));
            expect(hook.getCurrent().machinesByServerId[target.id]).toMatchObject([{ id: 'pending' }]);
            await act(async () => decisions[2]!.resolve(false));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries.srv_inventory_approval)
                .toMatchObject({ status: 'error', errorCode: 'approval_canceled', machines: [{ id: 'pending' }] }));
            expect(reads).toEqual(['list', 'get']);
            await act(async () => publishHomeAccountChange(target.id));
            await vi.waitFor(() => expect(confirmation).toHaveBeenCalledTimes(4));
            await act(async () => decisions[3]!.resolve(true));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries.srv_inventory_approval)
                .toMatchObject({ status: 'ready', machines: [{ id: 'pending' }] }));
            expect(hook.getCurrent().entries.srv_inventory_approval?.errorCode).toBeUndefined();
            expect(reads).toEqual(['list', 'get', 'get']);
        } finally {
            await hook.unmount();
        }
    });

    it('retains rows through network failure, then removes protected content after current access refusal', async () => {
        let reply: 'row' | 'unavailable' | 'unsupported' | 'denied' = 'row';
        const homeId = 'srv_inventory';
        const machine = { id: 'pending', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
            enrolledMachineId: 'joined-machine' };
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://managed-inventory.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/list') return undefined;
                if (reply === 'unavailable') throw new Error('network_unavailable');
                if (reply === 'unsupported') return new Response('Not found', { status: 404 });
                if (reply === 'denied') return Response.json({ code: 'permission_denied' }, { status: 403 });
                return Response.json({ machines: [machine] });
            },
        });
        const serverId = homes.homes.a!.id;
        // The real executor bypasses only Metro's module loader, not Action policy or Account capture.
        const execute = createDefaultActionExecutor().execute;
        const hook = await renderHook(() => useManagedMachineInventory([serverId], undefined, execute), { flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('ready'));
            expect(hook.getCurrent().entries[serverId]?.status).toBe('ready');
            expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'pending' }]);
            expect(hook.getCurrent()).toMatchObject({ machinesByEnrolledMachineIdByServerId: {
                [serverId]: { 'joined-machine': { id: 'pending' } },
            } });
            reply = 'unavailable';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('error'));
            expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'pending' }]);
            reply = 'unsupported';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('unsupported'));
            expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'pending' }]);
            expect(hook.getCurrent().entries[serverId]?.status).toBe('unsupported');
            reply = 'denied';
            await act(async () => publishHomeAccountChange(serverId));
            await waitForHomeGovernance(() => expect(hook.getCurrent().entries[serverId]?.status).toBe('denied'));
            expect(hook.getCurrent().machinesByServerId[serverId]).toEqual([]);
            expect(hook.getCurrent()).toMatchObject({ machinesByEnrolledMachineIdByServerId: { [serverId]: {} } });
        } finally {
            await hook.unmount();
            await homes.dispose();
        }
    });

    it('does not fetch protected inventory or spin forever for a signed-out Home', async () => {
        const target = await upsertAndActivateServer({ serverUrl: 'https://signed-out-inventory.test', scope: 'tab' });
        await setServerProfileIdentityForUrl(target.serverUrl, 'srv_signed_out');
        vi.spyOn(TokenStorage, 'getCredentialsForServerUrl').mockResolvedValue(null);
        const network = vi.fn(async () => Response.json({ machines: [] }));
        setRuntimeFetch(network);
        const hook = await renderHook(() => useManagedMachineInventory([target.id]), { flushOptions: { cycles: 20 } });
        expect(hook.getCurrent().machinesByServerId[target.id]).toEqual([]);
        expect(hook.getCurrent().loading).toBe(false);
        expect(network).not.toHaveBeenCalled();
        await hook.unmount();
    });

    it('does not retain the previous resource while a different saved destination is being read', async () => {
        const homeId = 'srv_switch';
        const machine = { id: 'first', homeId, custodianAccountId: 'owner',
            launch: { provider: { pluginId: 'custom.provisioner', localId: 'native' }, schemaVersion: 1, name: 'First resource', choices: {} },
            controller: { machineId: 'controller', installationId: 'installation' }, allocation: 'may-exist', creationState: 'active',
            desired: 'start', desiredWhen: 'now', intentRevision: 1, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false };
        const second = createDeferred<Response>();
        const homes = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://managed-target-switch.test', serverIdentityId: homeId, accountId: 'owner' }],
            route: request => {
                if (request.path !== '/v1/machines/managed/actions/get') return undefined;
                const input = ManagedGetInputV1Schema.parse(request.body);
                if (!('managedId' in input)) throw new Error('Expected an addressed managed Machine');
                return input.managedId === 'second' ? second.promise : Response.json(machine);
            },
        });
        const serverId = homes.homes.a!.id;
        const execute = createDefaultActionExecutor().execute;
        const hook = await renderHook(({ id }: { id: string }) => useManagedMachineInventory([serverId], id, execute),
            { initialProps: { id: 'first' }, flushOptions: { cycles: 20 } });
        try {
            await waitForHomeGovernance(() => expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'first' }]));
            expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'first' }]);
            await hook.rerender({ id: 'second' });
            expect(hook.getCurrent().machinesByServerId[serverId]).toEqual([]);
            await act(async () => second.resolve(Response.json({ ...machine, id: 'second', launch: { ...machine.launch, name: 'Second resource' } })));
            await waitForHomeGovernance(() => expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'second' }]));
            expect(hook.getCurrent().machinesByServerId[serverId]).toMatchObject([{ id: 'second' }]);
        } finally {
            second.resolve(Response.json({ ...machine, id: 'second' }));
            await hook.unmount();
            await homes.dispose();
        }
    });
});
