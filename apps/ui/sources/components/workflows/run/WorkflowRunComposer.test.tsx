import { resolveBuiltinWorkflowDefinitionV1 } from '@happier-dev/protocol/workflows/builtins/catalog';
import * as React from 'react';
import { View } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { t } from '@/text';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { withPopoverWebGlobals } from '@/dev/testkit/harness/popoverHarness';
import type { WorkflowInputDefinition } from '@happier-dev/protocol/workflows/workflowV1';
import { createWorkflowDefinitionFixture, createWorkflowRunSummaryFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { resolveRoleSelectionV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries, waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { teamSummaryFixture, teamPolicyFixture, teamCapabilitiesFixture } from '@/dev/testkit/fixtures/teamFixtures';
import { resetTeamsSnapshotsForTests } from '@/sync/store/teams/teamsSnapshots';
import { publishAppliedActiveServerRuntimeAvailability } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { ArtifactAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { PromptLibraryRowReadResponseV1Schema, sealPromptLibraryContentV1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent} from '@happier-dev/protocol/storage/artifactStoredContent';
import { WorkflowRunListRequestV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowRunRecipientCensusResponseV1Schema} from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { materializeWorkflowAcceptedSnapshotV1} from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE, createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { workflowBlockReferenceLabel } from '@/sync/domains/workflows/workflowBlockLabel';
import { Text } from '@/components/ui/text/Text';

const appliedHome = vi.hoisted(() => ({ serverId: 'server-a', serverUrl: 'https://server-a.example' }));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
// Radix is the native DOM boundary; the real modal lifecycle and composer remain mounted.
vi.mock('@/utils/web/radixCjs', async () => {
    const { createRadixCjsModuleMock } = await import('@/dev/testkit/mocks/radixCjs');
    return createRadixCjsModuleMock();
});

const routerPush = vi.hoisted(() => vi.fn());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ router: { push: routerPush } }).module);

const home = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(home);
installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();
// The harness installs network leaves before the real UI binds its scoped transport.
const { KeyboardShortcutProvider, useKeyboardCommand } = await import('@/keyboard');
const { ModalProvider } = await import('@/modal/ModalProvider');
const { useWorkflowRunComposerModal } = await import('./useWorkflowRunComposerModal');
const { WorkflowRunComposer } = await import('./WorkflowRunComposer');
const { resetTeamsDirectoryEngineForTests } = await import('@/sync/engine/teams/teamsDirectoryEngine');
const { getStorage } = await import('@/sync/domains/state/storageStore');
const { createExecutionRunStartContentChip } = await import('@/components/sessions/runs/launcher/executionRunStartChips');

async function offerTeams(teamIds: readonly string[], required = false) {
    home.answer(appliedHome.serverId, '/v1/teams/get', { select: (input) => {
        const teamId = (input as { teamId: string }).teamId;
        return teamIds.includes(teamId) ? { body: teamSummaryFixture({ id: teamId,
            name: teamId === 'team-a' ? 'Builders' : 'Reviewers', viewerRole: 'member', capabilities: teamCapabilitiesFixture({}),
            policy: teamPolicyFixture({ sessionCreationPolicy: required ? 'team_required' : 'team_default' }) }) }
            : { status: 404, body: { error: 'team_not_found' } };
    } });
}
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key, params) => (key.startsWith('machineRequester.') || key === 'workflows.start.addToStart') && params
        ? `${key}:${JSON.stringify(params)}` : key });
});

const inputs: readonly WorkflowInputDefinition[] = [
    { name: 'brief', valueType: 'string', required: true },
    { name: 'version', valueType: 'number', required: true },
    { name: 'announce', valueType: 'boolean', required: false, default: true },
];
const STARTABLE_DEFAULTS = { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } as const;

async function mount(initial: React.ComponentProps<typeof WorkflowRunComposer>['values'] = {}) {
    const onRun = vi.fn();
    function Host() {
        const [values, onChangeValues] = React.useState(initial);
        return <WorkflowRunComposer inputs={inputs} values={values} onChangeValues={onChangeValues} onRun={onRun} onCancel={() => {}} />;
    }
    return { screen: await renderScreen(<Host />), onRun };
}

describe('workflow composer admission', () => {
    it('consumes held agent readiness and keeps a healthy draft connected account runnable', async () => {
        const { machineAgentInventoryStore } = await import('@/agents/machineAgents/machineAgentInventoryStore');
        const { serverAccountScopedResourceKey } = await import('@/sync/domains/scope/serverAccountScope');
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { act } = await import('react-test-renderer');
        const machineId = 'readiness-machine';
        const scope = { serverId: appliedHome.serverId, accountId: 'account-a' };
        getStorage().getState().applyMachines([createMachineFixture({ id: machineId, active: true, activeAt: Date.now() })], true,
            { sourceServerId: scope.serverId, sourceAccountId: scope.accountId });
        const serviceId = 'happier.agent.claude/claude-subscription';
        const onRun = vi.fn();
        const definition = createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS });
        const props = { inputs: [], values: {}, definition, serverId: scope.serverId, machineId,
            onChangeValues: () => {}, onRun, onCancel: () => {} };
        const screen = await renderScreen(<WorkflowRunComposer {...props} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await act(async () => machineAgentInventoryStore.publish(serverAccountScopedResourceKey(scope, 'machine-agents', machineId), {
            status: 'ready', lastCheckedAt: 1, items: [{ agentId: 'claude', title: 'Claude', installed: true,
                version: '1', latestVersion: '1', update: { supported: false, command: null },
                signIn: { status: 'signedOut', loginSupport: 'login_terminal', required: true }, platform: { supported: true },
                install: { available: false, mode: 'manual', sizeBytes: null, guideUrl: null }, dependencies: [] }],
            connectedServicesByAgentId: { claude: [{ serviceId, title: 'Claude subscription', connected: false, healthy: false,
                profileLabel: null, profiles: [{ profileId: 'draft-account', healthy: true, profileLabel: 'Work' }] }] },
        }));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        expect(screen.getTextContent()).toContain('session.collaboration.readiness.cause.agentSignIn');
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).not.toHaveBeenCalled();
        await screen.update(<WorkflowRunComposer {...props} definition={{ ...definition, defaults: { ...definition.defaults,
            connectedServices: { v: 2, bindingsByServiceId: { [serviceId]: {
                source: 'connected', selection: 'profile', profileId: 'draft-account' } } } } }} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledOnce();
        await screen.unmount();
    });
    it.each([true, false])('starts from inside the composer card and keeps unconsumed text there (text input=%s)', async hasTextInput => {
        const onRun = vi.fn();
        const declaredInputs = hasTextInput ? [{ name: 'brief', valueType: 'string', required: true } as const] : [];
        const screen = await renderScreen(<WorkflowRunComposer inputs={declaredInputs}
            values={hasTextInput ? { brief: 'Release notes' } : {}} retainedText={hasTextInput ? undefined : 'Keep this private draft'}
            definition={createWorkflowDefinitionFixture({ inputs: declaredInputs, defaults: STARTABLE_DEFAULTS })}
            workflowName="Prepare the release" onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        const card = screen.findByTestId('agent-input-material-surface');
        expect(card?.findAll(node => node.props.testID === 'workflow-run-inputs-run').length).toBeGreaterThan(0);
        if (!hasTextInput) {
            expect(card?.findAll(node => node.props.accessibilityLabel === 'workflows.start.preview').length).toBeGreaterThan(0);
            expect(card?.findAll(node => typeof node.props.children === 'string' && node.props.children.includes('Keep this private draft')).length).toBeGreaterThan(0);
            expect(screen.findByTestId('workflow-run-inputs-retained-text')).toBeNull();
        }
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(hasTextInput ? { brief: 'Release notes' } : undefined, []);
        await screen.unmount();
    });
    it('renders a Session chip in a Workflow question supplied as text', async () => {
        const { act } = await import('react-test-renderer');
        const { SessionAuthoringComposer } = await import('@/components/sessions/authoring/SessionAuthoringComposer');
        const { formatInlineReferenceTokenV1 } = await import('@happier-dev/protocol/runtime/input/inlineReferenceTokenV1');
        const ref = 'session:reviewer-session';
        const label = 'Release Bot';
        const token = formatInlineReferenceTokenV1({ label, ref });
        const text = `Ask ${token} to review the notes.`;
        const { screen } = await mount({ brief: text });
        const question = () => screen.root.findByType(SessionAuthoringComposer);

        expect(question().props.value).toBe(text);
        expect(question().props.references).toEqual([
            expect.objectContaining({ ref, label, start: 4, end: 4 + token.length }),
        ]);
        expect(question().props.references[0].binding).toBeUndefined();

        await act(async () => question().props.onChangeText('Review the notes.'));
        expect(question().props.value).toBe('Review the notes.');
        expect(question().props.references).toEqual([]);
        await screen.unmount();
    });

    it('reviews the workflow agent and execution placement before Start', async () => {
        const modelId = 'team-review-model';
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: {
                ...STARTABLE_DEFAULTS, modelSelection: null,
                teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, teamId: 'team-a',
                    resourceId: 'resource-a', expectedResourceRevision: 1, deliveryMode: 'brokered',
                    providerModelSelection: { agentTargetKey: 'agent:happier.agent.claude/claude', modelId } }],
            } })}
            machineId="release-machine" directory="/work/release"
            authoringControls={{ machineName: 'Release Mac' }}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-run-inputs-review-where')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-review-agent')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-review-target')).not.toBeNull();
        const text = screen.getTextContent();
        expect(text).toContain('Release Mac');
        expect(text).toContain('Claude');
        expect(text).toContain(modelId);
        expect(text).toContain('workflows.page.sections.aSession');
        await screen.unmount();
    });
    it('offers the host\'s Agent picker on the review row instead of a read-only summary (R170-3)', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS })}
            agentControl={React.createElement('View', { testID: 'review-agent-picker' })}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        const row = screen.findByTestId('workflow-run-inputs-review-agent');
        expect(row?.findAll((node: { props: { testID?: string } }) => node.props.testID === 'review-agent-picker').length).toBeGreaterThan(0);
        // The picker already says which Agent: the row does not say it twice.
        expect(screen.getTextContent()).not.toContain(t('agentInput.agent.claude'));
        await screen.unmount();
    });
    it('reviews a human-only workflow without implying an Agent will run', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS,
                blocks: [{ kind: 'wait', id: 'review', document: { text: 'Review', references: [], attachments: [] } }] })}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-run-inputs-review-agent')).toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-review-where')).not.toBeNull();
        expect(screen.getTextContent()).not.toContain(t('agentInput.agent.claude'));
        await screen.unmount();
    });
    it('identifies the chosen workflow and its inputs above the New composer, with its execution location', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={inputs} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS })}
            workflowName="Prepare the release" sourceArtifactId="release-workflow"
            machineId="release-machine" directory="/work/release"
            authoringControls={{ machineName: 'Release Mac' }}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-start-lead')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Prepare the release');
        expect(screen.getTextContent()).toContain('workflows.start.asksFor');
        expect(screen.findByTestId('workflow-run-inputs-review-where')).not.toBeNull();
        await screen.unmount();
    });
    it('draws no second identity under a page that already shows the workflow\'s mark and name (Run now in the editor)', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={inputs} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS })}
            workflowName="Prepare the release" sourceArtifactId="release-workflow" identityOnPage
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-start-lead')).toBeNull();
        expect(screen.getTextContent()).not.toContain('Prepare the release');
        // What the run asks for is still asked: its fields stay.
        expect(screen.findByTestId('workflow-run-inputs-review-where')).not.toBeNull();
        await screen.unmount();
    });
    it('says the route once: a description that is only the step names stays out of the lead', async () => {
        const definition = createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS });
        const stepNames = definition.blocks.map((block) => workflowBlockReferenceLabel(block)).join('\n');
        const lead = async (preview: string) => {
            const screen = await renderScreen(<WorkflowRunComposer inputs={inputs} values={{}} definition={definition}
                workflowName="Prepare the release" preview={preview} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
            const text = screen.findByTestId('workflow-start-lead')?.findAllByType(Text).map((node) => node.props.children).flat().join('|') ?? '';
            await screen.unmount();
            return text;
        };
        expect(await lead(stepNames)).not.toContain(stepNames);
        expect(await lead('Changelog, issue checks and tests before a release.')).toContain('Changelog, issue checks and tests before a release.');
    });
    it.each([
        ['80fbf0c7-2af4-4314-9776-59100c92f362', 'workflows.start.library'],
        ['builtin:review-and-converge', 'workflows.start.builtin'],
        ['plugin:happier.workflows/prepare-release', 'workflows.plugins.fromPlugins'],
    ])('identifies the source of a retained workflow reference %s', async (workflow, source) => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS })}
            workflowName="Retained workflow" optionsConsumer={{ kind: 'workflow', workflow }}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.getTextContent()).toContain(source);
        if (source !== 'workflows.plugins.fromPlugins') {
            expect(screen.getTextContent()).not.toContain('workflows.plugins.fromPlugins');
        }
        await screen.unmount();
    });
    let restorePopoverGlobals: (() => void) | undefined;
    let disposeLoader: (() => void) | undefined;
    let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | undefined;
    let previousState = getStorage().getState();
    beforeEach(async () => {
        previousState = getStorage().getState();
        resetTeamsDirectoryEngineForTests(); resetTeamsSnapshotsForTests();
        await home.reset();
        disposeLoader = await installRealActionExecutorModuleLoader();
        appliedHome.serverUrl = `https://workflow-composer-${crypto.randomUUID()}.test`;
        appliedHome.serverId = await home.addHome({ name: 'Workflow Home', serverUrl: appliedHome.serverUrl, accountId: 'account-a', currentAccount: true });
        // Grant reads reopen their Artifact through the real sync codec before disclosure.
        await home.artifacts(appliedHome.serverId).handle('/v1/artifacts', { method: 'POST', body: JSON.stringify({
            id: 'saved-workflow', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
            header: encodePlainArtifactStoredContent({ kind: 'workflow-definition.v1', definitionId: 'saved-workflow',
                revision: { headerVersion: 1, bodyVersion: 1 }, metadata: { title: 'Saved workflow' }, previewSteps: [] }),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify({ kind: 'workflow-definition.v1',
                definition: createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS }) }) }),
        }) });
        home.answer(appliedHome.serverId, '/v1/account/encryption/currentness', { body: createPlainAccountEncryptionCurrentnessFixture() });
        home.answer(appliedHome.serverId, 'GET /v1/account/entity-rows/prompt-library/role-overrides', { body: PromptLibraryRowReadResponseV1Schema.parse({
            status: 'present', revision: 1, content: sealPromptLibraryContentV1({
                writePolicy: PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE,
                record: { key: 'role-overrides', value: { v: 1, overrides: {} } }, mode: 'plain', material: null,
            }),
        }) });
        restorePopoverGlobals = withPopoverWebGlobals();
        connection = await restoreServerAccountForTest({ serverUrl: appliedHome.serverUrl, accountId: 'account-a',
            credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) }, request: home.request });
    });
    afterEach(async () => {
        await standardCleanup();
        await connection?.dispose();
        connection = undefined;
        publishAppliedActiveServerRuntimeAvailability(false);
        restorePopoverGlobals?.();
        await home.reset();
        disposeLoader?.();
        disposeLoader = undefined;
        getStorage().setState(previousState);
    });
    it.each([false, true])('discloses the selected Machine owner and removes the own-machines footer only for a guest (H1 shared=%s)', async shared => {
        const { createMachineFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const { AccessibleMachineAccessV1Schema } = await import('@happier-dev/protocol/machines/machineAccessV1');
        const machine = createMachineFixture({ access: AccessibleMachineAccessV1Schema.parse({
            custodian: { accountId: shared ? 'machine-owner' : 'account-a', displayName: 'Machine owner' },
            role: 'use', resourceMode: 'plain', accessState: 'ready',
        }) });
        getStorage().setState({ machines: { [machine.id]: machine }, machineListByServerId: { [appliedHome.serverId]: [machine] } });
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', ownerAccountId: 'workflow-owner', access: 'edit', grants: [],
        }) });
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow" machineId={machine.id}
            serverId={appliedHome.serverId} definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })}
            inputs={[]} values={{}} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        if (shared) {
            expect(screen.getTextContent()).toContain(t('machineRequester.runsOn', { owner: 'Machine owner', machine: 'tester.local', nameOnly: false }));
            expect(screen.getTextContent()).toContain(t('machineRequester.fullSignIn', { machine: 'tester.local', retention: 'run' }));
            expect(screen.getTextContent()).toContain(t('machineRequester.osVisibility', { owner: 'Machine owner', machine: 'tester.local' }));
            expect(screen.findByTestId('workflow-run-inputs-own-machines')).toBeNull();
        } else {
            expect(screen.getTextContent()).not.toContain('machineRequester.runsOn');
            expect(screen.findByTestId('workflow-run-inputs-own-machines')).not.toBeNull();
        }
    });

    it.each([undefined, { serverId: 'other-home', sessionId: 'explicit-review-session' }])(
        'binds origin Session input defaults without replacing an explicit target (%j)', async (explicit) => {
            const originSession = { serverId: appliedHome.serverId, sessionId: 'origin-session' };
            const onRun = vi.fn();
            const reviewInputs: readonly WorkflowInputDefinition[] = [{ name: 'reviewSession', valueType: 'json', required: true,
                inputType: { hostType: 'session' }, defaultFrom: 'origin_session' }];
            const screen = await renderScreen(<WorkflowRunComposer inputs={reviewInputs} originSession={originSession}
                values={explicit ? { reviewSession: explicit } : {}} onChangeValues={() => {}}
                onRun={onRun} onCancel={() => {}} />);
            expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
            await screen.pressByTestIdAsync('workflow-run-inputs-run');
            expect(onRun).toHaveBeenCalledWith({ reviewSession: explicit ?? originSession });
        });
    it('requires an explicit Session when an origin default has no Session context', async () => {
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[{ name: 'reviewSession', valueType: 'json', required: true,
            inputType: { hostType: 'session' }, defaultFrom: 'origin_session' }]}
            values={{}} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).not.toHaveBeenCalled();
    });
    it('offers the participant picker on demand and reads a chosen Session by name, not as JSON', async () => {
        const participant = { kind: 'session', session: { serverId: appliedHome.serverId, sessionId: 'reviewer-session' } } as const;
        const screen = await renderScreen(<WorkflowRunComposer inputs={[{ name: 'reviewer', valueType: 'json', required: true,
            inputType: { hostType: 'agentParticipant' } }, { name: 'brief', valueType: 'string', required: true }]}
            serverId={appliedHome.serverId} values={{ reviewer: participant }} onChangeValues={() => {}} onRun={vi.fn()} onCancel={() => {}} />);
        // Closed, the start form mounts no participant control (no listing or machine reads).
        expect(screen.findAllByTestId('workflow-run-inputs-reviewer-picker')).toHaveLength(0);
        await screen.pressByTestIdAsync('workflow-run-inputs-reviewer-chip');
        const pickers = screen.findAllByTestId('workflow-run-inputs-reviewer-picker');
        expect(pickers.length).toBeGreaterThan(0);
        expect(pickers.some((node) => node.props.reading === 'session.collaboration.discussion.participants.session')).toBe(true);
        expect(screen.findAllByTestId('workflow-run-inputs-reviewer').some((node) => typeof node.props.value === 'string'
            && node.props.value.includes('reviewer-session'))).toBe(false);
    });
    it('gives each participant input its own chip opening only that input, and keeps scalar inputs in Inputs (dpRev 4)', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[{ name: 'question', valueType: 'string', required: true },
            { name: 'participants', valueType: 'json', multiple: true, minItems: 2, required: true, inputType: { hostType: 'agentParticipant' } },
            { name: 'synthesis', valueType: 'boolean', required: false, default: false },
            { name: 'synthesizer', valueType: 'json', required: false, inputType: { hostType: 'agentParticipant' } }]}
            serverId={appliedHome.serverId} values={{ question: 'Is the rail pin model right?' }} onChangeValues={() => {}} onRun={vi.fn()} onCancel={() => {}} />);
        const participantsChip = screen.findByTestId('workflow-run-inputs-participants-chip');
        // Before a pick the chip says what is needed, by the input's own name.
        expect(String(participantsChip?.props.accessibilityLabel).toLowerCase()).toMatch(/participants.*needed/);
        expect(screen.findByTestId('workflow-run-inputs-synthesizer-chip')).not.toBeNull();
        // The scalar input keeps the Inputs chip, which no longer counts a participant as its own need.
        expect(screen.findByTestId('workflow-run-inputs-inputs-chip')?.props.accessibilityLabel).not.toContain('needed');
        await screen.pressByTestIdAsync('workflow-run-inputs-participants-chip');
        expect(screen.findAllByTestId('workflow-run-inputs-participants-picker').length).toBeGreaterThan(0);
        expect(screen.findAllByTestId('workflow-run-inputs-synthesizer-picker')).toHaveLength(0);
        expect(screen.findAllByTestId('workflow-run-inputs-synthesis:yes')).toHaveLength(0);
    });
    it('reads a built-in\'s inputs in its own words wherever the form opens, without each caller passing them', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={resolveBuiltinWorkflowDefinitionV1('plan-with-a-panel')!.definition.inputs}
            values={{}} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        await screen.pressByTestIdAsync('workflow-run-inputs-inputs-chip');
        expect(screen.getTextContent()).toContain('Planners');
    });
    it('renders and opens a custom Where control in the wrapped composer', async () => {
        const where = { ...createExecutionRunStartContentChip({ key: 'review-where', controlId: 'machine', pending: true, icon: 'folder',
            label: 'Builder · /repo', title: 'Where', testID: 'review-where-chip',
            renderContent: <View testID="review-where-content" />,
        }), controlId: 'machine' as const };
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} extraActionChips={[where]} />);
        expect(screen.findByTestId('review-where-chip')).not.toBeNull();
        await screen.pressByTestIdAsync('review-where-chip');
        expect(screen.findByTestId('review-where-content')).not.toBeNull();
    });
    it.each([[['team-a']], [['team-a', 'team-b']]])('reviews only granted Teams before admitting the draft (%j)', async (teamIds) => {
        await offerTeams(teamIds);
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
                grants: [
                    ...teamIds.map(teamId => ({ principal: { kind: 'team', teamId }, accessLevel: 'edit',
                        createdByAccountId: 'account-a', createdAt: 1, display: { name: teamId === 'team-a' ? 'Builders' : 'Reviewers' } })),
                    { principal: { kind: 'account', accountId: 'friend' }, accessLevel: 'view',
                        createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Friend' } },
                ] }) });
        const onRun = vi.fn();
        const { useWorkflowComposerStart } = await import('./useWorkflowComposerStart');
        const definition = createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS });
        function SavedStart() {
            const start = useWorkflowComposerStart({ intentKey: 'saved-team-review',
                project: { machineId: 'machine-1', directory: '/repo' }, onStarted: onRun });
            const startRef = React.useRef(start.start);
            startRef.current = start.start;
            React.useEffect(() => { startRef.current({ id: 'saved-workflow', name: 'Saved workflow', description: '', definition,
                source: { kind: 'saved', definitionId: 'saved-workflow', revision: { headerVersion: 1, bodyVersion: 1 } } }); }, []);
            return start.composerProps ? <WorkflowRunComposer {...start.composerProps} onRun={onRun} /> : null;
        }
        let screen = await renderScreen(<SavedStart />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-visibility-chip')).not.toBeNull());
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(teamIds.length > 1);
        if (teamIds.length > 1) {
            await screen.pressByTestIdAsync('workflow-run-inputs-visibility-chip');
            const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
            const select = screen.root.findByType(DropdownMenu);
            expect(select.props.items.map((item: { id: string }) => item.id)).toEqual(teamIds);
            const { act } = await import('react-test-renderer');
            await act(async () => select.props.onSelect('team-b'));
        }
        await screen.unmount();
        screen = await renderScreen(<SavedStart />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, [], teamIds.at(-1));
    });
    it('keeps digest-reviewed repo workflow starts free of team visibility in composer and start hook', async () => {
        const onRun = vi.fn();
        const { useWorkflowComposerStart } = await import('./useWorkflowComposerStart');
        const definition = createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS });
        const repoSource = { kind: 'repo' as const, workflow: 'repo:.happier/workflows/review.yaml' };
        function RepoStart() {
            const start = useWorkflowComposerStart({ intentKey: 'repo-review',
                project: { machineId: 'machine-1', directory: '/repo' }, onStarted: onRun });
            const startRef = React.useRef(start.start);
            startRef.current = start.start;
            React.useEffect(() => { startRef.current({ id: repoSource.workflow, name: 'Repo review', description: '', definition,
                source: repoSource }); }, []);
            return start.composerProps ? <WorkflowRunComposer {...start.composerProps}
                retainedRequest={{ runId: 'run-repo', input: { runId: 'run-repo', source: repoSource, inputs: {} }, project: { machineId: 'machine-1', directory: '/repo' }, unresolved: false }}
                onRun={onRun} /> : null;
        }
        const screen = await renderScreen(<RepoStart />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.findByTestId('workflow-run-inputs-visibility-chip')).toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, []);
    });
    it('discloses member editing before a team_required start', async () => {
        await offerTeams(['team-a'], true);
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
            grants: [{ principal: { kind: 'team', teamId: 'team-a' }, accessLevel: 'edit',
                createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Builders' } }] }) });
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.findByTestId('workflow-run-inputs-team-required')).not.toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, [], 'team-a');
    });
    it('rereads only the mounted Workflow’s classified grant changes, and never starts with a replacement Team', async () => {
        await offerTeams(['team-a', 'team-b']);
        const route = '/v1/artifacts/saved-workflow/access/grants';
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const { workflowDefinitionArtifactSharingAdapterV1 } = await import('@happier-dev/protocol/artifacts/artifactSharingV1');
        const { act } = await import('react-test-renderer');
        const answerGrants = (teamIds: readonly string[]) => home.answer(appliedHome.serverId, route, { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
            grants: teamIds.map(teamId => ({ principal: { kind: 'team', teamId }, accessLevel: 'edit',
                createdByAccountId: 'account-a', createdAt: 1, display: { name: teamId } })),
        }) });
        const reads = () => home.requests.filter(request => request.path === route).length;
        const publish = (artifactId: string) => publishHomeAccountChange(appliedHome.serverId, [artifactId], {
            changeKinds: ['artifact'], artifactKinds: [workflowDefinitionArtifactSharingAdapterV1.kind], feedPageConsumed: true,
        });

        answerGrants([]);
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        const runButton = 'workflow-run-inputs-run';
        const rosterChip = 'workflow-run-inputs-visibility-chip';
        await waitForHomeGovernance(() => expect(screen.findByTestId(runButton)?.props.disabled).toBe(false));
        expect(screen.findByTestId(rosterChip)).toBeNull();
        expect(reads()).toBe(1);

        await act(async () => publish('other-workflow'));
        expect(reads()).toBe(1);
        answerGrants(['team-a']);
        await act(async () => publishHomeAccountChange(appliedHome.serverId, ['saved-workflow'], {
            changeKinds: ['artifact'], source: 'socket', changesCatchUp: true,
        }));
        expect(reads()).toBe(1);
        await act(async () => publish('saved-workflow'));
        await waitForHomeGovernance(() => expect(screen.findByTestId(rosterChip)).not.toBeNull());
        expect(reads()).toBe(2);

        answerGrants(['team-b']);
        await act(async () => publish('saved-workflow'));
        const reasonText = () => screen.findByTestId('workflow-run-inputs-reason-text')?.props.children;
        await waitForHomeGovernance(() => expect(reasonText()).toBe('teams.errors.notFound'));
        expect(screen.findByTestId(runButton)?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync(runButton);
        expect(onRun).not.toHaveBeenCalled();
        expect(reads()).toBe(3);

        await screen.pressByTestIdAsync(rosterChip);
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        await act(async () => screen.root.findByType(DropdownMenu).props.onSelect('team-b'));
        await screen.pressByTestIdAsync(runButton);
        expect(onRun).toHaveBeenCalledWith(undefined, [], 'team-b');

        await screen.unmount();
        await act(async () => publish('saved-workflow'));
        expect(reads()).toBe(3);
    });
    it('shows a withdrawn Team in trigger settings and shares the grant read with the open Run review', async () => {
        await offerTeams(['team-a']);
        const route = '/v1/artifacts/saved-workflow/access/grants';
        const { WorkflowTriggerSection } = await import('../triggers/WorkflowTriggerSection');
        const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
        const { workflowDefinitionArtifactSharingAdapterV1 } = await import('@happier-dev/protocol/artifacts/artifactSharingV1');
        const { act } = await import('react-test-renderer');
        const answerGrants = (granted: boolean) => home.answer(appliedHome.serverId, route, { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
            grants: granted ? [{ principal: { kind: 'team', teamId: 'team-a' }, accessLevel: 'edit',
                createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Builders' } }] : [],
        }) });
        answerGrants(true);
        const onChangeDraft = vi.fn();
        const screen = await renderScreen(<>
            <WorkflowRunComposer sourceArtifactId="saved-workflow"
                definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
                onChangeValues={() => {}} onRun={vi.fn()} onCancel={() => {}} />
            <WorkflowTriggerSection workflowDefinitionId="saved-workflow" set={null} testIDPrefix="saved-workflow"
                draft={{ adds: [{ clientId: 'folder', trigger: {
                    kind: 'pluginEvent', enabled: false, eventRef: { pluginId: 'example.events', localId: 'document-added' },
                    sourceInstanceId: 'folder', sourceContractVersion: 1, sourceConfig: {},
                    displayLabel: 'Documents', filter: null, maximumObservationAgeMs: null,
                    observationTransport: { kind: 'socket', watcherMaterializationRef: {
                        machineId: 'event-machine', pluginId: 'example.events', materializationId: 'document-watcher',
                    } },
                } }], updates: {}, removes: [], context: { visibleTeamId: 'team-a' } }}
                onChangeDraft={onChangeDraft} status="ready" onRetry={() => {}}
                whereTarget={null} whereSummary={null} inputs={[]} />
        </>);
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('workflows.triggers.editor.visibleTo'));
        const reads = home.requests.filter(request => request.path === route).length;
        answerGrants(false);
        await act(async () => publishHomeAccountChange(appliedHome.serverId, ['saved-workflow'], {
            changeKinds: ['artifact'], artifactKinds: [workflowDefinitionArtifactSharingAdapterV1.kind], feedPageConsumed: true,
        }));
        await waitForHomeGovernance(() => {
            expect(screen.getTextContent().split('teams.errors.notFound')).toHaveLength(3);
        });
        expect(home.requests.filter(request => request.path === route)).toHaveLength(reads + 1);
        expect(onChangeDraft).not.toHaveBeenCalled();
    });
    it('says a folder still to choose in the one readiness row, after a missing input', async () => {
        const request: WorkflowInputDefinition = { name: 'request', valueType: 'string', required: true };
        const render = (values: Record<string, string>, startNeedsFolder: boolean) => <WorkflowRunComposer sourceArtifactId={null}
            definition={createWorkflowDefinitionFixture({ inputs: [request], defaults: STARTABLE_DEFAULTS })} inputs={[request]} values={values}
            startNeedsFolder={startNeedsFolder} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />;
        const reasonText = () => screen.findByTestId('workflow-run-inputs-reason-text')?.props.children;
        const screen = await renderScreen(render({}, true));
        expect(reasonText()).toBe('workflows.start.addToStart:{"name":"Request and newSession.wizardSection.folder"}');
        await screen.update(render({ request: 'Plan the release' }, true));
        await waitForHomeGovernance(() => expect(reasonText()).toBe('workflows.start.addToStart:{"name":"newSession.wizardSection.folder"}'));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await screen.update(render({ request: 'Plan the release' }, false));
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.unmount();
    });
    it('says a Team still to choose in the one readiness row, after a missing input (M2)', async () => {
        await offerTeams(['team-a', 'team-b']);
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
            grants: ['team-a', 'team-b'].map(teamId => ({ principal: { kind: 'team', teamId }, accessLevel: 'edit',
                createdByAccountId: 'account-a', createdAt: 1, display: { name: teamId } })) }) });
        const request: WorkflowInputDefinition = { name: 'request', valueType: 'string', required: true };
        const onRun = vi.fn();
        const render = (values: Record<string, string>, teamId?: string) => <WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [request], defaults: STARTABLE_DEFAULTS })} inputs={[request]} values={values}
            visibleTeamId={teamId} onChangeVisibleTeamId={() => {}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />;
        const reasonText = () => screen.findByTestId('workflow-run-inputs-reason-text')?.props.children;
        const screen = await renderScreen(render({}));
        // Both missing: one row, the input first, then the Team.
        await waitForHomeGovernance(() => expect(reasonText()).toBe('workflows.start.addToStart:{"name":"Request and workflows.start.visibility.team"}'));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        expect(screen.getTextContent()).not.toContain('workflows.start.visibility.chooseTeam:');
        // The input given: the Team is what Start still needs, in the same row.
        await screen.update(render({ request: 'Plan the release' }));
        await waitForHomeGovernance(() => expect(reasonText()).toBe('workflows.start.addToStart:{"name":"workflows.start.visibility.team"}'));
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        // A Team chosen clears the row and opens Start.
        await screen.update(render({ request: 'Plan the release' }, 'team-b'));
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.findByTestId('workflow-run-inputs-reason')).toBeNull();
        await screen.unmount();
    });
    it('excludes an unreadable Team even when the caller can use its Artifact', async () => {
        await offerTeams(['team-a']);
        const artifact = home.artifacts(appliedHome.serverId).read('saved-workflow');
        if (!artifact) throw new Error('saved_workflow_fixture_missing');
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow', { body: { ...artifact, ownerAccountId: 'someone-else', access: 'view' } });
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'someone-else', access: 'view',
            grants: ['team-a', 'team-hidden'].map(teamId => ({ principal: { kind: 'team', teamId }, accessLevel: 'view',
                createdByAccountId: 'someone-else', createdAt: 1, display: { name: teamId } })) }) });
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.findByTestId('workflow-run-inputs-team-required')).toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-visibility-chip');
        const { DropdownMenu } = await import('@/components/ui/forms/dropdown/DropdownMenu');
        expect(screen.root.findAllByType(DropdownMenu)).toHaveLength(0);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, [], 'team-a');
        expect(home.requests.filter(request => request.path === '/v1/teams/get').map(request => request.input)).toEqual(
            expect.arrayContaining([{ v: 1, teamId: 'team-a' }, { v: 1, teamId: 'team-hidden' }]));
    });
    it.each([
        { title: 'names the Team that owns the Workflow before it runs', readable: ['team-a'], sharedWith: [], runs: 'team-a' },
        { title: 'asks which Team when an owned Workflow is shared with a second one', readable: ['team-a', 'team-b'], sharedWith: ['team-b'], runs: null },
        { title: 'keeps a guest’s Run of the Team’s Workflow private', readable: ['team-a'], sharedWith: [], runs: undefined },
    ])('$title', async ({ readable, sharedWith, runs }) => {
        await offerTeams(readable);
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', owner: { kind: 'team', teamId: 'team-a' },
            ...(runs === undefined ? {} : { memberTeamIds: ['team-a'] }), access: 'view',
            grants: sharedWith.map(teamId => ({ principal: { kind: 'team', teamId }, accessLevel: 'view',
                createdByAccountId: 'someone-else', createdAt: 1, display: { name: teamId } })) }) });
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        if (runs === null) {
            await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-reason-text')?.props.children)
                .toBe('workflows.start.addToStart:{"name":"workflows.start.visibility.team"}'));
            expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
            expect(onRun).not.toHaveBeenCalled();
            return;
        }
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        expect(screen.findByTestId('workflow-run-inputs-visibility-chip') !== null).toBe(runs !== undefined);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        if (runs === undefined) expect(onRun).toHaveBeenCalledWith(undefined, []);
        else expect(onRun).toHaveBeenCalledWith(undefined, [], runs);
    });
    it.each([undefined, 'sentence'] as const)('shows a trigger set saved private as private until its owner picks the Team that owns the Workflow (%s)', async presentation => {
        await offerTeams(['team-a']);
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', owner: { kind: 'team', teamId: 'team-a' }, memberTeamIds: ['team-a'], access: 'edit', grants: [] }) });
        const { WorkflowTriggerSection } = await import('../triggers/WorkflowTriggerSection');
        const { WorkflowTriggerSetV1Schema } = await import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1');
        const { FieldSelect } = await import('../triggers/TriggerPopover');
        const { act } = await import('react-test-renderer');
        const onChangeDraft = vi.fn();
        const screen = await renderScreen(<WorkflowTriggerSection workflowDefinitionId="saved-workflow" testIDPrefix="saved-workflow" presentation={presentation}
            set={WorkflowTriggerSetV1Schema.parse({ automationId: 'set-1', revision: 1, enabled: true, health: 'available',
                context: { executionTarget: { kind: 'session' }, visibleTeamId: null }, triggers: [{ id: 'daily', revision: 1, enabled: true, kind: 'schedule', createdAt: 1, updatedAt: 1,
                    schedule: { kind: 'cron', scheduleExpr: '0 9 * * *', everyMs: null, timezone: null },
                    nextRunAt: null, remainingOccurrences: null, triggerDefinitionEnvelope: null }] })}
            draft={{ adds: [], updates: {}, removes: [] }} onChangeDraft={onChangeDraft} status="ready" onRetry={() => {}}
            whereTarget={null} whereSummary={null} inputs={[]} />);
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('workflows.triggers.editor.visibleTo'));
        expect(screen.getTextContent()).not.toContain('workflows.triggers.editor.visibleToDescription');
        expect(screen.getTextContent()).not.toContain('teams.errors.notFound');
        const choice = screen.root.findAllByType(FieldSelect).find(select => select.props.testID === 'saved-workflow-trigger-roles-visible-to');
        expect(choice?.props.selectedId).toBeNull();
        await act(async () => choice?.props.onSelect('team-a'));
        expect(onChangeDraft).toHaveBeenCalledWith(expect.objectContaining({ context: { visibleTeamId: 'team-a' } }));
    });
    it('keeps Start closed when grant discovery fails and retries without assuming private visibility', async () => {
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { status: 400, body: { error: 'artifact_access_unavailable' } });
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer sourceArtifactId="saved-workflow"
            definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })} inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).not.toHaveBeenCalled();
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-visibility-retry')).not.toBeNull());
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner', grants: [] }) });
        await screen.pressByTestIdAsync('workflow-run-inputs-visibility-retry');
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, []);
    });
    it('discards a late grant read when the reviewed source changes to an unbound inline draft', async () => {
        const { createDeferred } = await import('@/dev/testkit');
        const grants = createDeferred<void>();
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { respondAfter: grants.promise,
            body: ArtifactAccessGrantsListResponseV1Schema.parse({ artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner',
                grants: [{ principal: { kind: 'team', teamId: 'team-old' }, accessLevel: 'edit', createdByAccountId: 'account-a', createdAt: 1, display: { name: 'Old Team' } }] }),
        });
        let changeSource!: (source: string | null) => void;
        const onRun = vi.fn();
        function Host() {
            const [source, setSource] = React.useState<string | null>('saved-workflow');
            changeSource = setSource;
            return <WorkflowRunComposer sourceArtifactId={source} definition={createWorkflowDefinitionFixture({ inputs: [], defaults: STARTABLE_DEFAULTS })}
                inputs={[]} values={{}} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />;
        }
        const screen = await renderScreen(<Host />);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        const { act } = await import('react-test-renderer');
        await act(async () => { changeSource(null); });
        await act(async () => { grants.resolve(undefined); });
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
        expect(screen.findByTestId('workflow-run-inputs-visibility-chip')).toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, []);
    });
    it('reviews explicit step targets from a fresh definition before its first Start', async () => {
        const fixture = createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS });
        const step = fixture.blocks[0]!;
        if (step.kind !== 'step') throw new Error('invalid_step_fixture');
        const definition = createWorkflowDefinitionFixture({ ...fixture, blocks: [step,
            { ...step, id: 'background', execution: { executionTarget: { kind: 'detached_run' } } },
            { kind: 'if', id: 'conditional', when: { kind: 'exists', value: { kind: 'literal', value: true } },
                then: [{ kind: 'wait', id: 'review', document: { text: 'Review', references: [], attachments: [] },
                    execution: { executionTarget: { kind: 'session' } } }], otherwise: [] }] });
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} definition={definition}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        const targets = screen.findByTestId('workflow-run-inputs-targets-chip');
        expect(targets).not.toBeNull();
        expect(targets?.props.accessibilityLabel)
            .toContain(t('workflows.start.targetsBackground'));
        expect(targets?.props.accessibilityLabel)
            .toContain(t('workflows.start.targetsSessions'));
    });
    it('submits an accepted repeat with frozen root roles and nested step targets', async () => {
        const role = resolveRoleSelectionV1({ roleId: 'builder', runOverrides: [{ roleId: 'builder', workspaceWrites: 'deny' }] });
        if (!role.ok) throw new Error('invalid_role_fixture');
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}}
            definition={createWorkflowDefinitionFixture()} onRun={onRun} onCancel={() => {}} materializedLeaves={[{
                sourceKey: '$root', blockId: 'build', kind: 'step', selection: {}, role: role.selection,
                authoredWorkspace: { kind: 'inherit' }, executionTarget: { kind: 'session' },
            }, {
                sourceKey: 'saved-child', blockId: 'child-step', kind: 'step', selection: {},
                authoredWorkspace: { kind: 'inherit' }, executionTarget: { kind: 'detached_run' },
            }]} />);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
        expect(screen.findByTestId('workflow-run-inputs-roles-chip')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-targets-chip')).not.toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, []);
    });
    it.each([false, true])('prefills only the starter’s newest accepted run of the saved workflow (contextual=%s)', async contextual => {
        const roleOverrides = [{ roleId: 'builder', workspaceWrites: 'deny' as const }];
        const definition = createWorkflowDefinitionFixture({ defaults: { roleId: 'builder' } });
        const materialized = await materializeWorkflowAcceptedSnapshotV1({ definition, roleOverrides,
            roleSelection: { defaultEngine: { agentTargetKey: 'agent:happier.agent.claude/claude' } },
            admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
            context: { source: { kind: 'saved', definitionId: 'saved-workflow', revision: { headerVersion: 1, bodyVersion: 1 }, savedBy: null },
                inputs: {}, machineId: 'machine-1', executionTarget: { kind: 'session' },
                workspaceTarget: { project: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } },
                origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
        });
        if (!materialized.ok) throw new Error(`invalid_accepted_fixture:${materialized.error.code}`);
        const run = createWorkflowRunSummaryFixture({ id: 'own-run', ownerAccountId: 'account-a', sourceArtifactId: 'saved-workflow' });
        const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-a', runId: run.id }, acceptedSnapshot: materialized.snapshot }));
        const keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ runId: run.id, ownerAccountId: 'account-a', access: 'owner',
            encryptionMode: 'plain', visibleTeamId: null, dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [],
            ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
        home.answer(appliedHome.serverId, '/v1/artifacts/saved-workflow/access/grants', { body: ArtifactAccessGrantsListResponseV1Schema.parse({
            artifactId: 'saved-workflow', ownerAccountId: 'account-a', access: 'owner', grants: [],
        }) });
        const route = '/v3/automations/runs/workflow-storage';
        home.answer(appliedHome.serverId, route, { select: (input) => {
            if (!input || typeof input !== 'object' || !('operation' in input)) throw new Error('invalid_storage_request');
            if (input.operation === 'list') {
                // The Home filters by starter: without that filter a teammate's newer Run would come first.
                const request = WorkflowRunListRequestV1Schema.parse((input as { request?: unknown }).request);
                const newestFirst = [createWorkflowRunSummaryFixture({ id: 'teammate', ownerAccountId: 'teammate', sourceArtifactId: 'saved-workflow' }), run]
                    .filter(row => request.starter !== 'current_account' || row.ownerAccountId === 'account-a');
                return { body: { projection: request.projection, runs: newestFirst.slice(0, request.limit) } };
            }
            if (input.operation === 'get') return { body: { run, acceptedEnvelope, keyCensus, checkpointEnvelope: null, resultEnvelope: null } };
            if (input.operation === 'invocations.list') return { body: { invocations: [], progressEnvelopesByInvocationId: {} } };
            throw new Error(`unexpected_storage_request:${String(input.operation)}`);
        } });
        const onRun = vi.fn();
        const { useWorkflowComposerStart } = await import('./useWorkflowComposerStart');
        function ContextualStart() {
            const start = useWorkflowComposerStart({ intentKey: 'saved-role-prefill',
                project: { machineId: 'machine-1', directory: '/repo' }, onStarted: vi.fn() });
            const startRef = React.useRef(start.start);
            startRef.current = start.start;
            React.useEffect(() => { startRef.current({ id: 'saved-workflow', name: 'Saved workflow', description: '', definition,
                source: { kind: 'saved', definitionId: 'saved-workflow', revision: { headerVersion: 1, bodyVersion: 1 } } }); }, []);
            return start.composerProps ? <WorkflowRunComposer {...start.composerProps} onRun={onRun} /> : null;
        }
        const screen = await renderScreen(contextual ? <ContextualStart /> : <WorkflowRunComposer definition={definition} sourceArtifactId="saved-workflow"
            inputs={[]} values={{}} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, roleOverrides);
        expect(home.requestsFor(route).filter(request => request.input && typeof request.input === 'object'
            && 'operation' in request.input && request.input.operation === 'get').map(request => request.input)).toEqual([
            { operation: 'get', runId: 'own-run' },
        ]);
        if (contextual) {
            const { WorkflowRunRoles } = await import('./WorkflowRunRoles');
            await screen.pressByTestIdAsync('workflow-run-inputs-roles-chip');
            const edited = [{ roleId: 'builder', workspaceWrites: 'allow' as const }];
            const { act } = await import('react-test-renderer');
            await act(async () => screen.findByType(WorkflowRunRoles).props.onChange(edited));
            await screen.unmount();
            const reopened = await renderScreen(<ContextualStart />);
            await waitForHomeGovernance(() => expect(reopened.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false));
            await reopened.pressByTestIdAsync('workflow-run-inputs-run');
            expect(onRun).toHaveBeenLastCalledWith(undefined, edited);
            expect(home.requestsFor(route).filter(request => request.input && typeof request.input === 'object'
                && 'operation' in request.input && request.input.operation === 'get')).toHaveLength(1);
        }
    });
    it('shows accepted step targets read-only and repeats the accepted role overrides', async () => {
        const definition = createWorkflowDefinitionFixture();
        const roleOverrides = [{ roleId: 'builder', workspaceWrites: 'deny' as const }];
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} definition={definition}
            roleOverrides={roleOverrides} materializedLeaves={[{ sourceKey: '$root', blockId: 'build', kind: 'step',
                selection: {}, authoredWorkspace: { kind: 'inherit' }, executionTarget: { kind: 'detached_run' } }]} />);
        expect(screen.findByTestId('workflow-run-inputs-targets-chip')).not.toBeNull();
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(undefined, roleOverrides);
    });
    it('offers Roles for this run for workflows that use a role', async () => {
        const definition = createWorkflowDefinitionFixture({ defaults: { roleId: 'builder' } });
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}}
            onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} definition={definition} />);
        expect(screen.findByTestId('workflow-run-inputs-roles-chip')).not.toBeNull();
    });
    it('never asks for what the host binds: Another round fills the previous round, a trigger its fingerprint', async () => {
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[{ name: 'diffFingerprint', valueType: 'string', required: false },
            { name: 'request', valueType: 'string', required: true },
            { name: 'previousRoundContext', valueType: 'json', required: false, default: null }]}
            values={{ request: 'Plan the release' }} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />);
        expect(screen.findAllByTestId('workflow-run-inputs-inputs-chip')).toHaveLength(0);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith({ request: 'Plan the release', previousRoundContext: null });
    });
    it('says a missing sole main text input once, in the readiness row, with no Inputs chip repeating it (FIN-DESIGN-ACCEPT-9 X3)', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[{ name: 'brief', valueType: 'string', required: true }]}
            values={{}} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}} />);
        expect(screen.findByTestId('workflow-run-inputs-inputs-chip')).toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-reason')).not.toBeNull();
    });
    it('projects the first text input into the composer and other inputs into its chip', async () => {
        const { screen } = await mount({ brief: 'Release the current draft' });
        expect(screen.findByTestId('workflow-run-inputs-main')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-inputs-chip')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
    });

    it('submits validated supplied inputs and defaults through the start callback', async () => {
        const { screen, onRun } = await mount({ brief: 'Keep exact whitespace  ', version: 3 });
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith({ brief: 'Keep exact whitespace  ', version: 3, announce: true });
    });

    it('does not admit missing required input even if the Start handler is invoked', async () => {
        const { screen, onRun } = await mount({ brief: 'Release' });
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).not.toHaveBeenCalled();
        expect(screen.findByTestId('workflow-run-inputs-reason')).not.toBeNull();
    });

    it('keeps a refused Start in the composer with its reason and Start available to retry', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}} onRun={() => {}}
            onCancel={() => {}} startProblem={{ message: 'workflows.problem.targetUnavailable' }} />);
        expect(screen.findByTestId('workflow-run-inputs-reason')?.props.accessibilityRole).toBe('alert');
        expect(screen.findByTestId('workflow-run-inputs-reason-text')?.props.children).toBe('workflows.problem.targetUnavailable');
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
    });

    it('leads from a refused Start to the computer it names, closing the panel first', async () => {
        const onCancel = vi.fn();
        routerPush.mockClear();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}} onRun={() => {}}
            onCancel={onCancel} startProblem={{ message: 'refused',
                machineLink: { label: 'Set up', target: { serverId: 'home-a', machineId: 'build-box' }, page: 'agents' } }} />);
        await screen.pressByTestIdAsync('workflow-run-inputs-start-problem-machine');
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(routerPush.mock.calls)).toContain('build-box');
    });

    it('discloses the typed Start code and owner reason without exposing the failure payload', async () => {
        const { resolveWorkflowProblemPresentation } = await import('../presentation/workflowProblemPresentation');
        const { WorkflowActionError } = await import('@/sync/domains/workflows/workflowActionError');
        const failure = { ok: false, errorCode: 'content_unavailable', error: 'private payload must stay hidden',
            details: { reason: 'account_role_overrides_unavailable' } } as const;
        const problem = resolveWorkflowProblemPresentation(new WorkflowActionError({ rawCode: failure.errorCode,
            message: failure.error, failure }));
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}}
            onRun={() => {}} onCancel={() => {}} startProblem={problem} />);
        await screen.pressByTestIdAsync('workflow-run-inputs-start-problem-details');
        expect(screen.getTextContent()).toContain('content_unavailable');
        expect(screen.getTextContent()).toContain('account_role_overrides_unavailable');
        expect(screen.getTextContent()).not.toContain(failure.error);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
    });

    it.each([
        ['another_round', 'workflows.start.retry.anotherRound'],
        ['ordinary', 'workflows.start.retry.runAgain'],
        ['start', 'workflows.start.retry.start'],
    ] as const)('reviews an unresolved %s request exactly as sent, read-only, with Start meaning try that request again', async (kind, line) => {
        const onRun = vi.fn();
        const sent = { brief: 'Original brief', version: 2, announce: false };
        const retainedRequest = { unresolved: true, input: {
            runId: '00000000-0000-4000-8000-000000000001',
            source: { kind: 'inline' as const, definition: { blocks: ['Build'] },
                ...(kind === 'start' ? {} : { replay: { runId: '11111111-1111-4111-8111-111111111111',
                    ...(kind === 'another_round' ? { intent: 'another_round' as const } : {}) } }) },
            inputs: sent,
        } };
        const screen = await renderScreen(<WorkflowRunComposer inputs={inputs} values={{ brief: 'Edited brief', version: 9 }}
            rawTextValues={{ brief: 'Typed after the lost reply' }} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}}
            startProblem={{ message: 'workflows.problem.unresolvedOutcome' }} retainedRequest={retainedRequest} />);
        const input = screen.findByTestId('new-session-composer-input');
        expect(input?.props.value).toBe('Original brief');
        expect(input?.props.editable ?? !input?.props.disabled).toBe(false);
        expect(screen.findByTestId('workflow-run-inputs-reason-text')?.props.children).toBe(line);
        const start = screen.findByTestId('workflow-run-inputs-run');
        expect(start?.props.accessibilityLabel).toBe('workflows.start.retry.action');
        expect(start?.props.disabled).toBe(false);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).toHaveBeenCalledWith(sent);
    });

    it('keeps a no-text workflow inspectable without a dead editable input', async () => {
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}} onRun={() => {}} onCancel={() => {}}
            definition={createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS })} preview={'Build\nReview\nRelease'} />);
        expect(screen.findByTestId('workflow-run-inputs-preview')).not.toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-summary')).not.toBeNull();
        expect(screen.findByTestId('new-session-composer-input')).toBeNull();
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(false);
    });

    it('starts from the workflow command while open and respects the same required-input admission', async () => {
        const onRun = vi.fn();
        let executeCommand: ReturnType<typeof useKeyboardCommand> = () => false;
        function Commands() { executeCommand = useKeyboardCommand(); return null; }
        const content = (values: React.ComponentProps<typeof WorkflowRunComposer>['values']) => (
            <KeyboardShortcutProvider handlers={{}}>
                <WorkflowRunComposer inputs={[{ name: 'brief', valueType: 'string', required: true }]}
                    values={values} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />
                <Commands />
            </KeyboardShortcutProvider>
        );
        const screen = await renderScreen(content({}));
        const start = screen.findByTestId('workflow-run-inputs-run');
        // The key hint reads beneath Start (convo-N7), not inside its pill.
        expect(start?.findAllByProps({ testID: 'workflow-run-inputs-shortcut' }).length).toBe(0);
        expect(screen.findByTestId('agent-input-material-surface')?.findAllByProps({ testID: 'workflow-run-inputs-shortcut' }).length).toBeGreaterThan(0);
        expect(start?.props.accessibilityLabel).toBe('workflows.start.start');
        const { act } = await import('react-test-renderer');
        await act(async () => { executeCommand('workflow.run'); });
        expect(onRun).not.toHaveBeenCalled();
        await screen.update(content({ brief: 'Release' }));
        await act(async () => { executeCommand('workflow.run'); });
        expect(onRun).toHaveBeenCalledWith({ brief: 'Release' });
    });

    it('names the run key once: hung from a trigger that already shows it, Start keeps the command but drops its hint', async () => {
        const onRun = vi.fn();
        let executeCommand: ReturnType<typeof useKeyboardCommand> = () => false;
        function Commands() { executeCommand = useKeyboardCommand(); return null; }
        const screen = await renderScreen(
            <KeyboardShortcutProvider handlers={{}}>
                <WorkflowRunComposer inputs={[{ name: 'brief', valueType: 'string', required: true }]} triggerNamesShortcut
                    values={{ brief: 'Release' }} onChangeValues={() => {}} onRun={onRun} onCancel={() => {}} />
                <Commands />
            </KeyboardShortcutProvider>,
        );
        expect(screen.findByTestId('workflow-run-inputs-shortcut')).toBeNull();
        const { act } = await import('react-test-renderer');
        await act(async () => { executeCommand('workflow.run'); });
        expect(onRun).toHaveBeenCalledWith({ brief: 'Release' });
    });

    it('keeps Start unavailable for a definition rejected by the canonical validator', async () => {
        const definition = createWorkflowDefinitionFixture({ defaults: STARTABLE_DEFAULTS });
        const onRun = vi.fn();
        const screen = await renderScreen(<WorkflowRunComposer inputs={[]} values={{}} onChangeValues={() => {}}
            onRun={onRun} onCancel={() => {}} definition={{ ...definition, blocks: [] }} />);
        expect(screen.findByTestId('workflow-run-inputs-run')?.props.disabled).toBe(true);
        await screen.pressByTestIdAsync('workflow-run-inputs-run');
        expect(onRun).not.toHaveBeenCalled();
        expect(screen.findByTestId('workflow-run-inputs-reason')).not.toBeNull();
    });

    it('retains the workflow command across the real globally hosted modal boundary', async () => {
        const onRun = vi.fn();
        let executeCommand: ReturnType<typeof useKeyboardCommand> = () => false;
        function Presenter({ open }: Readonly<{ open: boolean }>) {
            executeCommand = useKeyboardCommand();
            return useWorkflowRunComposerModal({ open, props: {
                inputs: [], values: {}, onChangeValues: () => {}, onRun, onCancel: () => {},
            } });
        }
        const content = (open: boolean) => <ModalProvider>
            <KeyboardShortcutProvider handlers={{}}><Presenter open={open} /></KeyboardShortcutProvider>
        </ModalProvider>;
        const screen = await renderScreen(content(false));
        await screen.update(content(true));
        expect(screen.findByTestId('workflow-run-inputs-run')).not.toBeNull();
        const { act } = await import('react-test-renderer');
        await act(async () => { executeCommand('workflow.run'); });
        expect(onRun).toHaveBeenCalledWith(undefined);
        onRun.mockClear();
        await screen.update(content(false));
        await act(async () => { executeCommand('workflow.run'); });
        expect(onRun).not.toHaveBeenCalled();
    });

    it('focuses the defaulted Test-run input through the real hosted modal only when Start becomes ready', async () => {
        const focus = vi.fn();
        const onRun = vi.fn();
        function Presenter({ open, ready }: Readonly<{ open: boolean; ready: boolean }>) {
            return useWorkflowRunComposerModal({ open, props: {
                inputs: [{ name: 'qa_note', valueType: 'string', required: false, default: 'Saved note' }],
                values: {}, onChangeValues: () => {}, onRun, onCancel: () => {}, startDisabled: !ready,
            } });
        }
        const content = (open: boolean, ready: boolean) => <ModalProvider><Presenter open={open} ready={ready} /></ModalProvider>;
        const screen = await renderScreen(content(false, false), {
            createNodeMock: element => element.type === 'TextInput' || element.type === 'textarea' || element.type === 'HappierComposerInput'
                ? { focus, blur: vi.fn(), setNativeProps: vi.fn(), setTextAndSelection: vi.fn(), setSelection: vi.fn() } : null,
        });
        await screen.update(content(true, false));
        expect(screen.findByTestId('new-session-composer-input')?.props.value).toBe('Saved note');
        expect(focus).not.toHaveBeenCalled();
        await screen.update(content(true, true));
        expect(focus).toHaveBeenCalledTimes(1);
        await screen.update(content(true, false));
        await screen.update(content(true, true));
        expect(focus).toHaveBeenCalledTimes(1);
        expect(onRun).not.toHaveBeenCalled();
    });
});
