import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMachineFixture, createRenderCommitCounter, renderScreen, standardCleanup, useRenderCommitCounter } from '@/dev/testkit';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { SavedSecretCatalogEntryV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { AcpCatalogRecordV1Schema } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { applyAcpCatalogSnapshot } from '@/sync/store/settings/acpCatalogSnapshot';
import { applySavedSecretCatalogPage } from '@/sync/store/settings/savedSecretCatalogSnapshot';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { resolveActionTitle } from '@/text/actionTitles';
import { SelectionList } from '@/components/ui/selectionList';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { storage } from '@/sync/domains/state/storage';
import { profileDefaults } from '@/sync/domains/profiles/profile';
import { authoringMemoryDefaults } from '@/sync/store/domains/authoringMemory';
import { createPlainArtifactHomeFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { installNewSessionComponentsCommonModuleMocks } from '@/components/sessions/new/components/newSessionComponentsTestHelpers';

installNewSessionComponentsCommonModuleMocks({ text: async () => vi.importActual<typeof import('@/text')>('@/text') });
const { t } = await vi.importActual<typeof import('@/text')>('@/text');
// Only the portal/window measurement is replaced; Machine inventory, selection and path policy stay real.
vi.mock('@/components/ui/popover', async (importOriginal) =>
    (await import('@/dev/testkit/mocks/popover')).createInlinePopoverModuleMock(importOriginal));

const { TriggerRunsOnRow } = await import('./TriggerRunsOnRow');
const { useTriggerPresetCustody } = await import('./TriggerArmCustodyRow');
let home: Awaited<ReturnType<typeof createPlainArtifactHomeFixture>> | undefined;
const machines = ['studio', 'linux'].map((id) => createMachineFixture({ id, activeAt: Date.now() }));

beforeEach(async () => {
    home = await createPlainArtifactHomeFixture('https://triggers.test');
    storage.setState({
        machines: {},
        machineListByServerId: { [home.home.id]: [] },
        machineListStatusByServerId: { [home.home.id]: 'idle' },
        authoringMemory: { ...authoringMemoryDefaults, recentMachinePaths: [{ machineId: 'linux', path: '/repo/service' }] },
    });
    // Full Machine ingress admits the presence answer before picker subscriptions observe these rows.
    storage.getState().applyMachines(machines.map(machine => ({ ...machine, activeAt: Date.now() })), true,
        { sourceServerId: home.home.id, sourceAccountId: 'artifact-account' });
});
afterEach(async () => {
    await standardCleanup();
    await home?.dispose();
    home = undefined;
});

describe('trigger Runs on', () => {
    it('offers Happier Cloud beside Machine for a supported source schedule', async () => {
        const target = { machineId: 'studio', directory: '/repo' };
        const onChange = vi.fn();
        function Harness() {
            const [selected, setSelected] = React.useState(false);
            return <TriggerRunsOnRow testID="data-view-runs-on" target={target} onChange={onChange}
                description="Where this trigger runs" cloudPlacement={{ selected, onChange: setSelected }} />;
        }
        const screen = await renderScreen(<Harness />);
        const placement = () => screen.findAllByType(DropdownMenu)
            .find(node => node.props.testID === 'data-view-runs-on-placement');
        expect(placement()?.props.items.map(({ id }: { id: string }) => id)).toEqual(['machine', 'cloud']);
        expect(screen.findAllByTestId('agent-input-machine-chip')).not.toHaveLength(0);
        await act(async () => placement()?.props.onSelect('cloud'));
        expect(placement()?.props.selectedId).toBe('cloud');
        expect(screen.findAllByTestId('agent-input-machine-chip')).toHaveLength(0);
        expect(onChange).not.toHaveBeenCalled();
    });
    it.each(['full', 'restricted', undefined] as const)('discloses trigger credential retention at the shared placement review used by Workflow and guided saves (%s access)', async accessClass => {
        const machine = createMachineFixture({ id: 'studio', accessClass, access: {
            custodian: { accountId: 'machine-owner', displayName: 'Machine owner' },
            role: 'use', resourceMode: 'plain', accessState: 'ready',
        } });
        if (!home) throw new Error('Expected a bound Home');
        storage.getState().applyMachines([machine], true,
            { sourceServerId: home.home.id, sourceAccountId: 'artifact-account' });
        const screen = await renderScreen(<TriggerRunsOnRow testID="shared-runs-on" target={{ machineId: machine.id, directory: '/repo' }}
            onChange={vi.fn()} description="Where this trigger runs" />);
        const shown = screen.getTextContent();
        const goesAlong = [t('machineRequester.fullSignIn', { machine: 'tester.local', retention: 'trigger' }),
            t('machineRequester.osVisibility', { owner: 'Machine owner', machine: 'tester.local' })];
        // A Restricted computer takes no Workflow, so nothing of the person goes there.
        for (const line of goesAlong) expect(shown.includes(line)).toBe(accessClass !== 'restricted');
        expect(shown.includes(t('errors.restrictedMachineOperationUnsupported'))).toBe(accessClass === 'restricted');
    });
    it('says when the copy kept on another person\'s Machine is older than the Workflow, until the trigger is off', async () => {
        if (!home) throw new Error('Expected a bound Home');
        const shared = createMachineFixture({ id: 'studio', access: {
            custodian: { accountId: 'machine-owner', displayName: 'Machine owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' } });
        storage.getState().applyMachines([shared, machines[1]!], true, { sourceServerId: home.home.id, sourceAccountId: 'artifact-account' });
        const read = async (machineId: string, state: Omit<Parameters<typeof useTriggerPresetCustody>[0], 'target'>) => {
            const custody: { current: ReturnType<typeof useTriggerPresetCustody> } = { current: null };
            function Probe() {
                custody.current = useTriggerPresetCustody({ target: { machineId, directory: '/repo' }, ...state });
                return null;
            }
            await (await renderScreen(<Probe />)).unmount();
            return custody.current?.description ?? null;
        };
        expect(await read('studio', { outdated: true })).toBe(t('workflows.triggers.custody.olderVersion'));
        expect(await read('studio', {})).toBeNull();
        expect(await read('studio', { outdated: true, off: true })).toBeNull();
        expect(await read('linux', { outdated: true })).toBeNull();

        storage.getState().applyProfile({ ...profileDefaults, id: 'artifact-account' });
        // The same for an AI account that has been signed in to again since.
        const account = { service: { pluginId: 'happier.agent.claude', localId: 'anthropic' }, accountId: 'work' };
        const holder = { kind: 'computer' as const, accountId: 'machine-owner', machineId: 'studio', installationId: 'there', installationXWingPublicKey: 'key' };
        const kept = (credentialRevision: string | null) => ({ enabled: true,
            placements: [{ machineId: 'studio' }], context: { armedWorkflow: { bodyVersions: {}, holder, accounts: [{ account, credentialRevision }] } } });
        expect(await read('studio', { kept: kept('csr_123456789ABCDEFGHJKMNPQRST') })).toBe(t('workflows.triggers.custody.olderAccounts'));
        expect(await read('studio', { kept: kept(null) })).toBeNull();
        // Saved though some steps can't work there: the schedule names each once and starts.
        const elsewhere = { ...kept(null), context: { armedWorkflow: { ...kept(null).context.armedWorkflow, failingSteps: [
            { kind: 'action' as const, actionId: 'session.message.send' as const, name: 'Tell my laptop' },
            { kind: 'action' as const, actionId: 'notifications.notify_me' as const }, { kind: 'action' as const, actionId: 'notifications.notify_me' as const }] } } };
        expect(await read('studio', { kept: elsewhere })).toBe(
            t('workflows.triggers.custody.failingSteps', { steps: `“Tell my laptop”, “${resolveActionTitle('notifications.notify_me', getActionSpec('notifications.notify_me'))}”` }));
        expect(await read('studio', { kept: elsewhere, off: true })).toBeNull();
        expect(await read('linux', { kept: elsewhere })).toBeNull();
        const missingRole = { ...kept(null), context: { armedWorkflow: { ...kept(null).context.armedWorkflow,
            failingSteps: [{ kind: 'step' as const, name: 'Review with my Role', roleUnavailable: true as const },
                { kind: 'step' as const, name: 'Check the release', roleUnavailable: true as const },
                { kind: 'step' as const, name: 'Send to my Session' }] } } };
        expect(await read('studio', { kept: missingRole })).toBe([
            t('workflows.triggers.custody.failingSteps', { steps: '“Send to my Session”' }),
            '“Review with my Role” and “Check the release”: the Role can’t be used on this computer.',
        ].join('\n'));
        expect(await read('studio', { kept: { ...kept(null), armedRolesOutdated: true }, outdated: true })).toBe(
            'A Role in this schedule changed. Save the schedule again to use the new version.');
        // And for the person's own Agent, or its saved key, that changed since.
        const scope = { serverId: home.home.id, accountId: 'artifact-account' };
        const mine = (updatedAt: number, revision: number) => ({ enabled: true, placements: [{ machineId: 'studio' }],
            context: { armedWorkflow: { bodyVersions: {}, holder, ownAgents: [{ definitionId: 'mine', updatedAt, secrets: [{ resourceId: 'mine-key', revision }] }] } } });
        expect(await read('studio', { kept: mine(1, 1) })).toBeNull();
        const ref = formatSharedSavedSecretRefV1('mine-key');
        applyAcpCatalogSnapshot(scope, { status: 'ready', revision: 1, record: AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{ id: 'mine', name: 'mine', title: 'Mine',
            launch: { kind: 'command', command: '/mine' }, env: { API_KEY: { t: 'savedSecret', secretId: ref } }, createdAt: 1, updatedAt: 2 }] }) }, true);
        applySavedSecretCatalogPage({ scope, observedAt: 1, entries: [SavedSecretCatalogEntryV1Schema.parse({ ref, source: 'shared_resource', relationship: 'owner',
            ownerAccountId: scope.accountId, name: 'Mine', kind: 'apiKey', revision: 2, materialStatus: 'ready',
            capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } })] });
        expect(await read('studio', { kept: mine(2, 1) })).toBe(t('workflows.triggers.custody.olderAccounts'));
        expect(await read('studio', { kept: mine(1, 2) })).toBe(t('workflows.triggers.custody.olderAccounts'));
        expect(await read('studio', { kept: mine(2, 2) })).toBeNull();
    });
    it('says before the save that a run cannot start a machine only the person\'s devices can start', async () => {
        if (!home) throw new Error('Expected a bound Home');
        const oneOff = createMachineFixture({ id: 'studio', activeAt: Date.now(),
            managedInputRuntime: { nativeReady: true, wakeState: null, newSessionWake: { kind: 'unavailable', reason: 'no_controller' } } });
        storage.getState().applyMachines([oneOff], false, { sourceServerId: home.home.id, sourceAccountId: 'artifact-account' });
        const onChange = vi.fn();
        const chosen = await renderScreen(<TriggerRunsOnRow testID="trigger-runs-on" target={{ machineId: 'studio', directory: '/repo' }}
            onChange={onChange} description="Where this trigger runs" />);
        expect(chosen.getTextContent()).toContain(t('workflows.triggers.composerSentence.startsFromYourDevices'));
        await chosen.unmount();
        const other = await renderScreen(<TriggerRunsOnRow testID="trigger-runs-on" target={{ machineId: 'linux', directory: '/repo' }}
            onChange={onChange} description="Where this trigger runs" />);
        expect(other.getTextContent()).not.toContain(t('workflows.triggers.composerSentence.startsFromYourDevices'));
    });
    it('offers the Home Machine choices from New Session\'s Machine chip and chooses their canonical starting project', async () => {
        const onChange = vi.fn();
        const screen = await renderScreen(<TriggerRunsOnRow testID="trigger-runs-on" target={null}
            onChange={onChange} description="Where this trigger runs" />);
        expect(screen.findAllByType(SelectionList)).toHaveLength(0);
        // Machine and folder are two chips everywhere (owner 2026-11-12); no combined Where row opens a popover.
        expect(screen.findAllByTestId('trigger-runs-on-where-popover')).toHaveLength(0);
        await screen.pressByTestIdAsync('agent-input-machine-chip');
        const lists = screen.findAllByType(SelectionList);
        expect(lists).toHaveLength(1);
        const options = lists[0].props.rootStep.sections.flatMap((section: import('@/components/ui/selectionList').SelectionListSection) =>
            section.options);
        expect(options.map((option: import('@/components/ui/selectionList').SelectionListOption) => option.id).sort()).toEqual(['linux', 'studio']);
        const linux = options.find((option: import('@/components/ui/selectionList').SelectionListOption) => option.id === 'linux');
        expect(linux?.disabled).not.toBe(true);
        await act(async () => linux?.onSelect?.());
        expect(onChange).toHaveBeenCalledWith({ machineId: 'linux', directory: '/repo/service' });
    });

    it('does not re-render while closed when unrelated fleet Machines update', async () => {
        if (!home) throw new Error('Expected a bound Home');
        const counter = createRenderCommitCounter();
        const target = { machineId: 'studio', directory: '/repo' };
        const onChange = vi.fn();
        function Harness() {
            useRenderCommitCounter(counter);
            return <TriggerRunsOnRow testID="closed-runs-on" target={target} onChange={onChange} description="Where this trigger runs" />;
        }
        const screen = await renderScreen(<Harness />);
        try {
            counter.reset();
            let other = machines[1]!;
            for (let index = 1; index <= 10; index += 1) {
                other = {
                    ...other,
                    metadataVersion: other.metadataVersion + 1,
                    updatedAt: other.updatedAt + 1,
                    metadata: { ...other.metadata!, displayName: `Renamed Linux ${index}`, happyCliVersion: `0.3.${index}` },
                };
                await act(async () => storage.getState().applyMachines([other], false, {
                    sourceServerId: home!.home.id,
                    sourceAccountId: 'artifact-account',
                }));
            }
            expect(counter.read()).toEqual({ renders: 0, commits: 0 });
        } finally {
            await screen.unmount();
        }
    });
});
