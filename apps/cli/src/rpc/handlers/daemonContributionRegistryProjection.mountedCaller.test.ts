import { describe, expect, it, vi } from 'vitest';
import fastify from 'fastify';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { logger } from '@/ui/logger';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { accountSettingsParse } from '@happier-dev/protocol';
import { TriageSourcesContributionProtocolV1 } from '@happier-dev/triage-protocol/v1';
import type { DaemonPluginMountedInvocationV1 } from '@happier-dev/protocol/plugins/actions/daemonInvocationV1';
import { DaemonContributionRegistryProjectionDescribeResponseSchema, DaemonPluginStructuredMessageActionExecuteResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { definePlugin, type JsonValue } from '@happier-dev/plugin-sdk';
import { defineContributionProtocol } from '@happier-dev/plugin-sdk/contributions';
import { defineProtocolObject } from '@happier-dev/plugin-sdk/protocol';
import type { RpcHandler, RpcHandlerContext, RpcHandlerRegistrar } from '@/api/rpc/types';
import { createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { PluginAvailabilityActionHttpPathsV1, PluginAvailabilityIntentReadActionOutputV1Schema, normalizePluginReleaseFactsV1 } from '@happier-dev/protocol/plugins/availability';
import { normalizePluginManifestV2 } from '@/plugins/manifest/normalize';
import { installAxiosFastifyAdapter } from '@/testkit/http/axiosAdapter';
import { readCurrentAccountPluginExecutionSelection } from '@/plugins/runtime/accountPluginActivationSource';
import { createTargetActionCurrentIntentAdapter } from '@/session/actions/approvals/targetActionCurrentIntent';
import { resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import type { TargetActionApprovalRequestV1 } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { admitTargetActionApprovalTransition } from '@happier-dev/protocol/approvals/targetActionApprovalRequestTransition';
import { registerDaemonContributionRegistryProjectionHandler } from './daemonContributionRegistryProjection';
import { createDeferred } from '@/testkit/async/deferred';
import * as machineRpc from '@/session/transport/rpc/machineRpc';
import { invokeAccountMachineSourceAction } from '@/plugins/runtime/invocation/actions/accountMachineActionTransport';
import { createActionExecutor, createHostReviewedChildPortV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createCommittedContributedActionInvoker } from '@/plugins/runtime/invocation/actions/createCommittedContributedActionDeps';
import { executeContributedAction } from '@/plugins/runtime/invocation/actions/executeContributedAction';
import { deriveMountedPluginInvocationCaller } from '@/plugins/runtime/invocation/mountedPluginInvocationCaller';
import { createActionAutomationPortV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import type { ActionSettlementV1 } from '@happier-dev/protocol/actions/executor/actionSettlement';
import { getSharedBlockingApprovalCoordinator } from '@happier-dev/protocol/actions/blockingApprovalCoordinator';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { WORKFLOW_TRIGGER_UPDATE_ACTION_ID } from '@happier-dev/protocol/actions/workflowTriggerActionIds';
import { WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { createTargetActionInvocationRegistry } from '@/plugins/runtime/invocation/targetActionRegistry';
import { createProductionPluginInvocationServiceOwners } from '@/plugins/runtime/invocation/services/production';

describe('mounted caller admission through the real contributed Action RPC', () => {
    it('presses a cold installed declarative page Action and refuses stale materializations before activation', async () => {
        const pluginId = 'acme.cold-notes';
        const machineId = 'notes-machine';
        const actionId = 'save-note';
        const resolveOrigin = () => ({ machineId, serverIdentityId: 'srv_notes-home' });
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            coldStart: true,
            plugins: [{ manifest: createPluginManifestV2Fixture({ id: pluginId, contributes: {
                ui: { renderers: [{ id: 'panel', kind: 'declarative', root: {
                    kind: 'action', action: actionId, input: { note: 'from page' }, label: 'Save note',
                } }], views: [{ id: 'main', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
                actions: [{ id: actionId, title: 'Save note', scopes: ['global'], surfaces: ['ui'],
                    dangerLevel: 'safe', placementBindings: [], execution: { target: 'daemon' } }],
            } }), files: { 'daemon.mjs': `export function activate(api) {
                let presses = 0;
                api.actions.register('save-note', ({ note }) => ({ note, presses: ++presses }));
            }` } }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveGeneration: async () => fixture.registry.generation,
                resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: resolveOrigin,
            });
            const describeProjection = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
            if (!describeProjection) throw new Error('Expected the projection RPC');
            const { projection } = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(await describeProjection({ machineId }));
            const page = projection.familiesById.pluginUi?.entriesById[`surfacePlacement:${pluginId}:main`];
            if (!page || !('renderer' in page) || page.renderer?.kind !== 'declarative'
                || page.renderer.model?.root.kind !== 'action' || !('action' in page.renderer.model.root)
                || !page.executionOrigin || !('materializationRef' in page.executionOrigin)) {
                throw new Error('Expected an installed declarative page with a materialization-stamped button');
            }
            const button = page.renderer.model.root;
            expect(button.enabled).toBe(true);
            const sourceCustody = fixture.registry.readPluginSourceCustody(pluginId);
            if (!sourceCustody || !page.descriptorId) throw new Error('Expected mounted page custody');
            const { materializationRef } = page.executionOrigin;
            const mountedBinding = { pluginId, contributionLocalId: page.descriptorId, occurrenceId: page.occurrenceId,
                sourceCustody, materializationRef };
            const resolveMountedCaller = (binding: typeof mountedBinding) => deriveMountedPluginInvocationCaller({
                request: { machineId, invocationSurface: 'ui', invocation: { kind: 'mountedPluginSurface', mountedBinding: binding } },
                registry: fixture.registry,
                resolveAdmittedPluginMaterializationRef: fixture.registry.resolveAdmittedPluginMaterializationRef,
                resolveExecutionOriginContext: resolveOrigin,
            });
            const staleId = `${materializationRef.materializationId}-stale`;
            expect(fixture.registry.targetActionInvocations.has(pluginId, actionId)).toBe(false);
            expect(await resolveMountedCaller({ ...mountedBinding, materializationRef: { ...materializationRef, materializationId: staleId } }))
                .toEqual({ status: 'unavailable' });
            expect(fixture.registry.targetActionInvocations.has(pluginId, actionId)).toBe(false);
            const mounted = await resolveMountedCaller(mountedBinding);
            expect(mounted.status).toBe('available');
            if (mounted.status !== 'available') throw new Error('Expected admitted mounted caller');
            expect(await mounted.isMountedCallerCurrent()).toBe(true);
            const press = (expectedContributorMaterializationId: string) => executeContributedAction({
                runtimeRegistry: fixture.registry, actionId: button.action.qualifiedId, input: button.input,
                expectedContributorOccurrenceId: page.occurrenceId, expectedContributorMaterializationId,
                context: { surface: 'ui', caller: mounted.caller, isMountedCallerCurrent: mounted.isMountedCallerCurrent },
            });
            expect(await press(staleId)).toMatchObject({ matched: true, result: { ok: false, errorCode: 'plugin_action_generation_retired' } });
            expect(fixture.registry.targetActionInvocations.has(pluginId, actionId)).toBe(false);
            expect(await press(materializationRef.materializationId)).toEqual({ matched: true, result: { ok: true, result: { note: 'from page', presses: 1 } } });
        } finally { await fixture.dispose(); }
    });

    it('consumes the admitted person context for a person-only mounted UI press', async () => {
        const pluginId = 'acme.person-press';
        const machineId = 'person-machine';
        const manifest = createPluginManifestV2Fixture({ id: pluginId, contributes: {
                ui: { renderers: [{ id: 'panel', kind: 'declarative', root: { kind: 'text', text: 'Decision' } }],
                    views: [{ id: 'decisions', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
                actions: [{ id: 'decide', title: 'Decide', personOnly: true, scopes: ['global'],
                    surfaces: ['ui', 'agent', 'cli', 'mcp', 'plugin'], dangerLevel: 'safe', placementBindings: [],
                    execution: { target: 'daemon' } }],
            } });
        const manifestSelection = normalizePluginManifestV2(manifest);
        // Account release selection is the Home/network boundary; the mount and Action admission stay real.
        const sourceCustody = { kind: 'account_release' as const, pluginId, version: manifestSelection.version,
            archiveDigestSha256: `sha256:${'a'.repeat(64)}` };
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({ plugins: [{ manifest,
            files: { 'daemon.mjs': `let effects = 0; export function activate(api) {
                api.actions.register('decide', () => ({ decision: 'accepted', effects: ++effects }));
            }` },
        }], runtimeOptions: { resolveCurrentMachineId: () => machineId } });
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry, resolveInstalledPackages: async () => [],
                resolveAccountPluginExecutionSelection: async () => ({ kind: 'available', sourceCustody,
                    manifest: manifestSelection, custodyId: 'person-release', release: null }),
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_person-home', machineId }),
            });
            const execute = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
            if (!execute || !occurrenceId) throw new Error('Expected admitted mounted Action');
            expect(await execute({ machineId, qualifiedActionId: `${pluginId}/decide`,
                expectedContributorOccurrenceId: occurrenceId, executionSurface: 'ui', input: {}, presentUserIntent: 'confirmed',
                invocation: { kind: 'mountedPluginSurface', mountedBinding: {
                    pluginId, contributionLocalId: 'decisions', occurrenceId, sourceCustody,
                } },
            }, { signal: new AbortController().signal, callerAuthority: 'present_user' }))
                .toEqual({ ok: true, result: { decision: 'accepted', effects: 1 } });
        } finally { await fixture.dispose(); }
    });

    it('keeps a reviewed Account-mounted reschedule and its Workflow trigger on the same slot', async () => {
        const pluginId = 'acme.schedule';
        const machineId = 'schedule-machine';
        const localId = 'update';
        const originalSlot = 1_798_000_000_000;
        const proposedSlot = originalSlot + 60_000;
        const automationId = 'automation_schedule';
        const triggerId = 'trigger_schedule';
        const manifest = createPluginManifestV2Fixture({ id: pluginId, contributes: {
            ui: { renderers: [{ id: 'panel', kind: 'declarative', root: { kind: 'text', text: 'Schedule' } }],
                views: [{ id: 'queue', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
            actions: [{ id: localId, title: 'Update a scheduled post', scopes: ['global'], surfaces: ['ui', 'plugin'],
                dangerLevel: 'externalSideEffect', placementBindings: [], confirmation: { title: 'Update this slot?' },
                execution: { target: 'daemon' } }],
        } });
        const selection = normalizePluginManifestV2(manifest);
        const sourceCustody = { kind: 'account_release' as const, pluginId, version: selection.version,
            archiveDigestSha256: `sha256:${'a'.repeat(64)}` };
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{ manifest, files: { 'daemon.mjs': 'export function activate(api) { api.actions.register("update", () => null); }' } }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        try {
            const occurrenceId = fixture.registry.readPluginOccurrenceId(pluginId);
            const definition = selection.contributes.actions?.find(action => action.id === localId);
            if (!occurrenceId || !definition) throw new Error('Expected the mounted Schedule contribution');
            let triggerSlot = originalSlot;
            let postSlot = originalSlot;
            let revision = 1;
            const persistApproval = vi.fn(async () => ({ artifactId: 'schedule-review' }));
            const executor = createActionExecutor({
                readActionsSettings: () => normalizeActionsSettingsV1({ v: 1,
                    actions: { [WORKFLOW_TRIGGER_UPDATE_ACTION_ID]: { approvalRequiredSurfaces: ['plugin'] } } }),
                approvalsCreate: persistApproval,
                // The Automation write models its separate persistent storage. The
                // mounted admission, child issuer and built-in Action policy stay real.
                workflowAction: async request => {
                    if (request.actionId !== WORKFLOW_TRIGGER_UPDATE_ACTION_ID
                        || request.input.automationId !== automationId || request.input.triggerId !== triggerId
                        || request.input.expectedRevision !== revision || request.input.patch.trigger?.kind !== 'schedule'
                        || request.input.patch.trigger.schedule.kind !== 'once') throw new Error('Expected the exact scheduled slot update');
                    triggerSlot = request.input.patch.trigger.schedule.scheduledAt;
                    revision += 1;
                    return WorkflowTriggerWriteResultV1Schema.parse({
                        set: { automationId, revision, enabled: true, health: 'available', triggers: [] },
                        triggerId, triggerRevision: revision,
                    });
                },
            });
            const owners = createProductionPluginInvocationServiceOwners({
                actionExecutor: executor,
                invokeContributedAction: async () => { throw new Error('Expected only the built-in Workflow Action'); },
            });
            const targetActionInvocations = createTargetActionInvocationRegistry({
                actions: [{ pluginId, pluginVersion: selection.version, localId, occurrenceId, sourceCustody, definition,
                    async handler(input, context): Promise<JsonValue> {
                        if (typeof input !== 'number') throw new Error('Expected the confirmed slot');
                        const result = await context.services.actions.execute(WORKFLOW_TRIGGER_UPDATE_ACTION_ID, {
                            automationId, triggerId, expectedRevision: revision, patch: { trigger: {
                                kind: 'schedule', schedule: { kind: 'once', scheduledAt: input }, advanceRevision: true,
                            } },
                        });
                        if ('status' in result && result.status === 'approval_request_created') return { status: result.status };
                        postSlot = input;
                        return { postSlot, triggerSlot, revision };
                    },
                }],
                readMachineLocalDatabaseAgentLevel: async () => undefined,
                resolveAuthorizationFacts: target => ({ generation: { targetGeneration: target.occurrenceId,
                    desiredGeneration: target.occurrenceId, appliedGeneration: target.occurrenceId },
                    resourceSelections: [], scopedGrants: [], operatingSystemAuthorization: [] }),
                createServices: owners.createServices,
                resolveHostBinding: owners.resolveHostBinding,
                readCurrentPluginOccurrenceId: fixture.registry.readPluginOccurrenceId,
                resolveCurrentPluginMaterializationRef: id => fixture.registry.resolveCurrentPluginMaterializationRef?.(id) ?? null,
            });
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => ({ ...fixture.registry,
                    targetActionInvocations: { ...fixture.registry.targetActionInvocations, ...targetActionInvocations } }),
                resolveInstalledPackages: async () => [],
                resolveAccountPluginExecutionSelection: async () => ({ kind: 'available', sourceCustody,
                    manifest: selection, custodyId: 'schedule-release', release: null }),
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_schedule-home', machineId }),
            });
            const execute = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            if (!execute) throw new Error('Expected mounted Action RPC');
            const invoke = (callerAuthority: 'present_user' | 'account_automation', confirmed: boolean,
                { targetOccurrence = occurrenceId, mountedContribution = 'queue' }: { targetOccurrence?: string; mountedContribution?: string } = {}) => execute({
                machineId, qualifiedActionId: `${pluginId}/${localId}`, expectedContributorOccurrenceId: targetOccurrence,
                executionSurface: 'ui', input: proposedSlot, ...(confirmed ? { presentUserIntent: 'confirmed' } : {}),
                invocation: { kind: 'mountedPluginSurface', mountedBinding: {
                    pluginId, contributionLocalId: mountedContribution, occurrenceId: 'account-mounted-schedule', sourceCustody,
                } },
            }, { signal: new AbortController().signal, callerAuthority,
                localActionContext: { serverId: 'schedule-home', runtimeAccountId: 'schedule-owner' } });
            expect(await invoke('present_user', false)).toMatchObject({ ok: false });
            expect(await invoke('account_automation', true)).toMatchObject({ ok: false });
            expect(await invoke('present_user', true, { targetOccurrence: 'retired-machine-target' })).toMatchObject({
                ok: false, code: 'plugin_action_generation_retired',
            });
            expect(await invoke('present_user', true, { mountedContribution: 'undeclared-mounted-page' })).toMatchObject({
                ok: false, code: 'plugin_mounted_caller_unavailable',
            });
            expect({ postSlot, triggerSlot, revision }).toEqual({ postSlot: originalSlot, triggerSlot: originalSlot, revision: 1 });
            expect(await invoke('present_user', true)).toEqual({
                ok: true, result: { postSlot: proposedSlot, triggerSlot: proposedSlot, revision: 2 },
            });
            expect(persistApproval).not.toHaveBeenCalled();
        } finally { await fixture.dispose(); }
    });

    it('keeps an Agent client Action delegated when its nested Machine read uses the Account transport', async () => {
        const pluginId = 'acme.requester';
        const machineId = 'machine-1';
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{
                manifest: createPluginManifestV2Fixture({ id: pluginId, contributes: { actions: [
                    { id: 'read', title: 'Read protected content', scopes: ['global'], surfaces: ['ui', 'plugin'],
                        placementBindings: [], dangerLevel: 'safe', readOnly: true, execution: { target: 'daemon' } },
                    { id: 'invoke', title: 'Invoke protected read', scopes: ['global'], surfaces: ['ui', 'agent'],
                        placementBindings: [], dangerLevel: 'safe', execution: { target: 'client',
                            client: { artifactId: 'client', exportName: 'activate' }, platforms: ['web'] } },
                ] } }),
                files: { 'daemon.mjs': `export function activate(api) {
                    api.actions.register('read', (_input, context) => context.agentCaller || context.authority === 'account_automation'
                        ? { status: 'refused' } : { status: 'ready', content: 'protected draft' });
                }` },
            }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_requester-home', machineId }),
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            if (!handler) throw new Error('Expected contributed Action RPC');
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
            const sourceCustody = fixture.registry.readPluginSourceCustody?.(pluginId);
            const materializationRef = fixture.registry.resolveCurrentPluginMaterializationRef?.(pluginId);
            if (!occurrenceId || !sourceCustody || !materializationRef) throw new Error('Expected admitted Client Action');
            const run = (executionSurface: 'ui' | 'agent') => handler({
                machineId, qualifiedActionId: `${pluginId}/read`, expectedContributorOccurrenceId: occurrenceId,
                executionSurface, input: {}, invocation: { kind: 'clientPluginAction', clientActionBinding: {
                    pluginId, contributionLocalId: 'invoke', occurrenceId, sourceCustody, materializationRef,
                } },
            }, { signal: new AbortController().signal, callerAuthority: 'present_user' });
            expect(await run('ui')).toEqual({ ok: true, result: { status: 'ready', content: 'protected draft' } });
            expect(await run('agent')).toEqual({ ok: true, result: { status: 'refused' } });
        } finally { await fixture.dispose(); }
    });

    it.each(['writesLocal', 'externalSideEffect'] as const)('decides a %s Machine Action reached through the person\'s press as that press, and still asks for an Agent', async dangerLevel => {
        const pluginId = 'acme.starter';
        const machineId = 'machine-1';
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{
                manifest: createPluginManifestV2Fixture({ id: pluginId, contributes: { actions: [
                    { id: 'start', title: 'Start a session', scopes: ['global'], surfaces: ['ui', 'agent', 'plugin'],
                        placementBindings: [], dangerLevel, confirmation: { title: 'Start a session?' },
                        confirmationWhen: { presentUserUi: false }, execution: { target: 'daemon' } },
                    { id: 'run', title: 'Run the chosen setup', scopes: ['global'], surfaces: ['ui', 'agent'],
                        placementBindings: [], dangerLevel: 'safe', execution: { target: 'client',
                            client: { artifactId: 'client', exportName: 'activate' }, platforms: ['web'] } },
                ] } }),
                files: { 'daemon.mjs': 'let starts = 0; export function activate(api) { api.actions.register("start", () => ({ starts: ++starts })); }' },
            }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        try {
            const handlers = new Map<string, RpcHandler>();
            const asked = vi.fn(async () => ({ status: 'unavailable' as const, code: 'nobody_answered' }));
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_starter-home', machineId }),
                requestCurrentIntent: asked,
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
            const sourceCustody = fixture.registry.readPluginSourceCustody?.(pluginId);
            const materializationRef = fixture.registry.resolveCurrentPluginMaterializationRef?.(pluginId);
            if (!handler || !occurrenceId || !sourceCustody || !materializationRef) throw new Error('Expected the admitted plugin');
            const run = (executionSurface: 'ui' | 'agent', callerAuthority: 'present_user' | 'account_automation') => handler({
                machineId, qualifiedActionId: `${pluginId}/start`, expectedContributorOccurrenceId: occurrenceId,
                executionSurface, input: {}, invocation: { kind: 'clientPluginAction', clientActionBinding: {
                    pluginId, contributionLocalId: 'run', occurrenceId, sourceCustody, materializationRef,
                } },
            }, { signal: new AbortController().signal, callerAuthority });
            expect(await run('ui', 'present_user')).toEqual({ ok: true, result: { starts: 1 } });
            expect(asked).not.toHaveBeenCalled();
            // An Agent that starts the same Action, and a program without the person, are not that press.
            expect(await run('agent', 'present_user')).toMatchObject({ ok: false });
            expect(await run('ui', 'account_automation')).toMatchObject({ ok: false });
            expect(await run('ui', 'present_user')).toEqual({ ok: true, result: { starts: 2 } });
        } finally { await fixture.dispose(); }
    });

    it.each(['succeeded', 'failed'] as const)('keeps confirmed live-only Channels consent in the mount when its Before Run %s', async state => {
        const pluginId = 'happier.channels';
        const localId = 'binding/set-enabled-v1';
        const actionId = `${pluginId}/actions/${localId}`;
        const machineId = 'channels-machine';
        const serverIdentityId = 'srv_channels-home';
        const manifest = createPluginManifestV2Fixture({ id: pluginId, contributes: {
            ui: { renderers: [{ id: 'panel', kind: 'declarative', root: { kind: 'text', text: 'Channels' } }],
                views: [{ id: 'channels', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
            actions: [{ id: localId, title: 'Change conversation binding enabled state', scopes: ['global'], surfaces: ['ui'],
                dangerLevel: 'writesRemote', placementBindings: [], execution: { target: 'daemon' },
                confirmation: { title: 'Change conversation binding enabled state?' } }],
        } });
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{ manifest, files: { 'daemon.mjs': `let effects = 0; export function activate(api) {
                api.actions.register(${JSON.stringify(localId)}, ({ enabled }) => ({ enabled, effects: ++effects }));
            }` } }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        const manifestSelection = normalizePluginManifestV2(manifest);
        const sourceCustody = { kind: 'account_release' as const, pluginId, version: manifestSelection.version,
            archiveDigestSha256: `sha256:${'a'.repeat(64)}` };
        const artifactId = 'mounted-channels-confirmation';
        const requestLifetime = new AbortController();
        const waitersAtPublication: number[] = [];
        const startedRuns: string[] = [];
        let approval: TargetActionApprovalRequestV1 | null = null;
        const requestCurrentIntent = createTargetActionCurrentIntentAdapter({
            create: async (request, onReady) => {
                approval = request;
                onReady?.({ artifactId, request });
                waitersAtPublication.push(getSharedBlockingApprovalCoordinator().getLiveWaiterCount(artifactId));
                if (!request.automaticChecks) requestLifetime.abort();
                return { artifactId, request };
            },
            read: async () => approval,
            update: async ({ request }) => {
                if (!approval) throw new Error('Missing Channels Action receipt');
                const transition = admitTargetActionApprovalTransition(approval, request);
                if (transition.ok) approval = request;
                return transition;
            },
        });
        const port = createActionAutomationPortV1({ accountId: 'actor',
            seed: async () => ({ v: 1, rows: [
                { ownerAccountId: 'actor', automationId: 'channels-before', triggerId: 'before-trigger', triggerRevision: 1,
                    workflowId: 'channels-workflow', workflowRevision: 1, actionIds: [actionId], phase: 'before', mode: 'wait', onFailure: 'refuse' },
            ] }),
            start: async ({ selected }) => ({
                runs: selected.map(({ automationId, triggerId }) => {
                    startedRuns.push(triggerId);
                    return { automationId, triggerId, runId: 'channels-check' };
                }), notices: [],
            }),
            settle: async () => {},
        });
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveInstalledPackages: async () => [],
                resolveAccountPluginExecutionSelection: async () => ({
                    kind: 'available', sourceCustody, manifest: manifestSelection, custodyId: 'channels-release', release: null,
                }),
                requestCurrentIntent,
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId, machineId }),
                resolveActionAutomationContext: async () => ({
                    actionAutomationPort: { ...port, wait: async () => ({ state }) },
                    serverIdentityId, serverId: 'channels-home', externalActionTarget: { kind: 'machine', machineId },
                }),
            });
            const execute = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
            if (!execute || !occurrenceId) throw new Error('Expected installed Channels Action');
            const result = await execute({
                machineId, qualifiedActionId: `${pluginId}/${localId}`, expectedContributorOccurrenceId: occurrenceId,
                executionSurface: 'ui', input: { bindingId: 'binding-1', expectedRevision: 1, enabled: false },
                presentUserIntent: 'confirmed',
                invocation: { kind: 'mountedPluginSurface', mountedBinding: {
                    pluginId, contributionLocalId: 'channels', occurrenceId, sourceCustody,
                } },
            }, { signal: requestLifetime.signal, callerAuthority: 'present_user' });
            if (state === 'succeeded') {
                expect(result).toEqual({ ok: true, result: { enabled: false, effects: 1 } });
                expect(approval).toMatchObject({ status: 'executed', execution: { ok: true } });
            } else {
                expect(result).toMatchObject({ ok: false, code: 'action_interception_rejected' });
                expect(approval).toMatchObject({ status: 'failed', execution: { ok: false, effectAttempted: false } });
            }
            expect(startedRuns).toEqual(['before-trigger']);
            expect(approval).toMatchObject({ approvalInputCustody: 'live_only',
                automaticChecks: { humanApprovalRequired: false, runs: [{ runId: 'channels-check' }] } });
            expect(waitersAtPublication).toEqual([0]);
        } finally {
            requestLifetime.abort();
            port.dispose();
            await fixture.dispose();
        }
    });

    it.each(['mounted page', 'native Action', 'CLI Action', 'MCP Action'] as const)(
        'runs the qualified Before check and publishes one After settlement through the %s boundary', async entry => {
        const pluginId = 'acme.tickets';
        const actionId = `${pluginId}/actions/close-ticket`;
        const machineId = 'ticket-machine';
        const serverIdentityId = 'srv_ticket-home';
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{
                manifest: createPluginManifestV2Fixture({ id: pluginId, contributes: {
                    ui: { renderers: [{ id: 'panel', kind: 'declarative', root: { kind: 'text', text: 'Tickets' } }],
                        views: [{ id: 'tickets', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
                    actions: [{ id: 'close-ticket', title: 'Close ticket', scopes: ['global'], surfaces: ['ui', 'cli', 'mcp'],
                        dangerLevel: 'safe', readOnly: false, placementBindings: [], execution: { target: 'daemon' } }],
                } }),
                files: { 'daemon.mjs': `export function activate(api) {
                    api.actions.register('close-ticket', ({ ticket }) => ({ ...ticket, state: 'closed' }));
                }` },
            }],
            runtimeOptions: { resolveCurrentMachineId: () => machineId },
        });
        const settled: ActionSettlementV1[] = [];
        let approval: TargetActionApprovalRequestV1 | null = null;
        const requestCurrentIntent = createTargetActionCurrentIntentAdapter({
            create: async request => { approval = request; return { artifactId: 'ticket-approval' }; },
            read: async () => approval,
            update: async ({ request }) => {
                if (!approval) throw new Error('Missing mounted Action approval');
                const transition = admitTargetActionApprovalTransition(approval, request);
                if (transition.ok) approval = request;
                return transition;
            },
        });
        const port = createActionAutomationPortV1({ accountId: 'actor',
            // Authenticated Home index and occurrence publication are the network boundaries.
            seed: async () => ({ v: 1, rows: [
                { ownerAccountId: 'actor', automationId: 'ticket-before', triggerId: 'before-trigger', triggerRevision: 1,
                    workflowId: 'ticket-workflow', workflowRevision: 1, actionIds: [actionId], phase: 'before', mode: 'wait', onFailure: 'refuse' },
                { ownerAccountId: 'actor', automationId: 'ticket-after', triggerId: 'after-trigger', triggerRevision: 1,
                    workflowId: 'ticket-workflow', workflowRevision: 1, actionIds: [actionId], phase: 'after' },
            ] }),
            start: async ({ selected }) => ({ runs: selected.map(row => ({ automationId: row.automationId,
                triggerId: row.triggerId, runId: 'ticket-check' })), notices: [] }),
            settle: async ({ event }) => { settled.push(event); },
        });
        const actionAutomations = { ...port, wait: async () => ({ state: 'succeeded' as const }) };
        try {
            const handlers = new Map<string, RpcHandler>();
            const options = {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveInstalledPackages: async () => [],
                requestCurrentIntent,
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId, machineId }),
                resolveActionAutomationContext: async () => ({ actionAutomationPort: actionAutomations, serverIdentityId,
                    serverId: 'ticket-home', externalActionTarget: { kind: 'machine' as const, machineId } }),
            };
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, options);
            const execute = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
            const sourceCustody = fixture.registry.readPluginSourceCustody?.(pluginId);
            const materializationRef = fixture.registry.resolveCurrentPluginMaterializationRef?.(pluginId);
            if (!execute || !occurrenceId || !sourceCustody || !materializationRef) throw new Error('Expected installed Tickets page');
            const input = { ticket: { ticketId: 'ticket-1' } };
            const result = entry === 'mounted page'
                ? await execute({ machineId, qualifiedActionId: `${pluginId}/close-ticket`, expectedContributorOccurrenceId: occurrenceId,
                    executionSurface: 'ui', input,
                    invocation: { kind: 'mountedPluginSurface', mountedBinding: {
                        pluginId, contributionLocalId: 'tickets', occurrenceId, sourceCustody, materializationRef,
                    } },
                }, { signal: new AbortController().signal, callerAuthority: 'present_user' })
                : await createActionExecutor({ actionAutomations, invokeContributedAction: createCommittedContributedActionInvoker({
                    daemonHoldsApprovalWaiter: true,
                    acquireRuntimeRegistryLease: async () => {
                        const lease = fixture.controller.tryAcquireRuntimeRegistry();
                        if (!lease) throw new Error('Expected admission to the installed Ticket contributor');
                        return lease;
                    },
                    requestCurrentIntent,
                }) }).execute(ACTION_INVOKE_ACTION_ID_V1, { action: { pluginId, localId: 'close-ticket' }, input,
                    expectedContributorOccurrenceId: occurrenceId }, {
                    surface: entry === 'native Action' ? 'ui' : entry === 'CLI Action' ? 'cli' : 'mcp',
                    authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'ticket-home', serverIdentityId,
                    runtimeAccountId: 'actor', externalActionTarget: { kind: 'machine', machineId },
                });
            expect(result).toEqual({ ok: true, result: { ticketId: 'ticket-1', state: 'closed' } });
            expect(approval).toMatchObject({ status: 'executed', automaticChecks: { humanApprovalRequired: false,
                phase: 'passed', runs: [{ triggerId: 'before-trigger', runId: 'ticket-check' }] } });
            expect(settled).toMatchObject([{ actionId, machineId, status: 'succeeded', phase: 'after' }]);
        } finally { port.dispose(); await fixture.dispose(); }
    });

    it('refuses unbound raw Machine Actions and correlates composer requests without replacing execution identity', async () => {
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({ plugins: [{
            manifest: createPluginManifestV2Fixture({ id: 'acme.composer', contributes: { actions: [
                { id: 'install', title: 'Native install', scopes: ['global'], surfaces: ['ui'], dangerLevel: 'safe', placementBindings: [], execution: { target: 'daemon' } },
                { id: 'submit', title: 'Submit', scopes: ['global'], surfaces: ['ui'], dangerLevel: 'safe', placementBindings: ['composer.primary'], execution: { target: 'daemon' } },
            ] } }),
            files: { 'daemon.mjs': `let effects = 0; export function activate(api) {
                api.actions.register('install', () => ({ effects: ++effects }));
                api.actions.register('submit', () => ({ effects: ++effects }));
            }` },
        }] });
        vi.stubEnv('HAPPIER_WEB_LATENCY_TRACE', '1');
        // The local file sink is the OS boundary; registered ingress and plugin execution stay real.
        const log = vi.spyOn(logger, 'debugLocalFile').mockImplementation(() => {});
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry, resolveInstalledPackages: async () => [],
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const occurrence = fixture.registry.readPluginOccurrenceId?.('acme.composer');
            if (!handler || !occurrence) throw new Error('Expected real authored Action runtime');
            const request = { machineId: 'machine-1', qualifiedActionId: 'acme.composer/install',
                expectedContributorOccurrenceId: occurrence, executionSurface: 'ui', input: {} };
            const submitted = { ...request, qualifiedActionId: 'acme.composer/submit', sessionId: 'requester-session',
                invocation: { kind: 'hostPresentedComposer', currentComposerIntent: {
                    composer: { kind: 'session', sessionId: 'requester-session' }, revision: 1,
                } } };
            const uiRequestId = '70cc64d3-0386-4914-b7d8-713b7879e99f';
            const transportId = 'fd0b0146-17a5-431c-bc69-3a3fa865b1d7';
            const authorityId = '1137cf2a-27cf-481b-b28f-951fc49f9c65';
            const refusedContext = { signal: new AbortController().signal, transportRequestId: `rpc_${transportId}` };
            expect(await handler({ ...request, requestId: uiRequestId, input: { marker: 'PRIVATE_REFUSED_INPUT' } }, refusedContext))
                .toEqual({ ok: false, code: 'plugin_action_unavailable' });
            expect(log.mock.calls).toContainEqual(['[external-action-stage]', {
                actionId: 'action.invoke', rootRequestId: uiRequestId, stage: 'contributed.request', transportRequestId: transportId,
            }]);
            expect(JSON.stringify(log.mock.calls)).not.toContain('PRIVATE_');
            for (const refused of [
                { input: { ...request, requestId: 'PRIVATE_AUTHORED_REQUEST' }, code: 'plugin_action_unavailable' },
                { input: { ...request, requestId: uiRequestId, privatePayload: 'PRIVATE_INVALID_PAYLOAD' }, code: 'plugin_structured_message_action_request_invalid' },
            ]) {
                log.mockClear();
                expect(await handler(refused.input, refusedContext)).toEqual({ ok: false, code: refused.code });
                expect(log.mock.calls.some(([message]) => message === '[external-action-stage]')).toBe(false);
                expect(JSON.stringify(log.mock.calls)).not.toContain('PRIVATE_');
            }
            const cases = [
                { requestId: uiRequestId, actionRequestId: undefined, root: transportId, paired: true },
                { requestId: uiRequestId, actionRequestId: authorityId, root: authorityId, paired: true },
                { requestId: undefined, actionRequestId: undefined, root: transportId, paired: false },
                { requestId: 'PRIVATE_AUTHORED_REQUEST', actionRequestId: undefined, root: transportId, paired: false },
            ];
            let effects = 0;
            for (const candidate of cases) {
                log.mockClear();
                expect(await handler({ ...submitted, input: { marker: 'PRIVATE_ACTION_INPUT' },
                    ...(candidate.requestId ? { requestId: candidate.requestId } : {}),
                }, { signal: new AbortController().signal, transportRequestId: `rpc_${transportId}`,
                    ...(candidate.actionRequestId ? { localActionContext: { actionRequestId: candidate.actionRequestId } } : {}),
                })).toEqual({ ok: true, result: { effects: ++effects } });
                const stages = log.mock.calls.filter(([message]) => message === '[external-action-stage]');
                if (candidate.paired) expect(stages).toContainEqual(['[external-action-stage]', {
                    actionId: 'action.invoke', rootRequestId: uiRequestId, stage: 'contributed.request', transportRequestId: candidate.root,
                }]);
                else expect(stages.some(([, record]) => record && typeof record === 'object'
                    && 'stage' in record && record.stage === 'contributed.request')).toBe(false);
                // Approval/execution keep their admitted identity; the diagnostic pair only lets a reader find it.
                expect(stages).toContainEqual(['[external-action-stage]', expect.objectContaining({
                    actionId: 'action.invoke', rootRequestId: candidate.root, stage: 'contributed.handler.end',
                })]);
                expect(JSON.stringify(log.mock.calls)).not.toContain('PRIVATE_');
            }
        } finally { log.mockRestore(); vi.unstubAllEnvs(); await fixture.dispose(); }
    });

    it.each(['ui', 'cli', 'page', 'source'] as const)('admits an external Account caller from %s and refuses relabeled automation or changed custody before effects', async callerSurface => {
        const executionSurface = callerSurface === 'cli' ? 'cli' : 'ui';
        const mountedSurface = callerSurface === 'page' || callerSurface === 'source';
        const contributionLocalId = callerSurface === 'source' ? 'source' : callerSurface === 'page' ? 'page' : 'aggregate';
        const pluginId = 'com.acme.account-aggregate';
        const manifest = normalizePluginManifestV2(createPluginManifestV2Fixture({ id: pluginId, entrypoints: {}, contributes: {
            ui: { renderers: [{ id: 'panel', kind: 'declarative', root: { kind: 'text', text: 'Account page' } }],
                views: [{ id: 'page', container: 'appPage', target: { kind: 'app' }, renderer: 'panel' }] },
            targetedPluginContributions: [{ id: 'source', target: { pluginId: 'com.acme.detail-host', pointId: 'details' },
                protocol: { id: 'detail', version: 1 }, operations: {}, surfaces: { detail: { renderer: 'panel' } } }],
            actions: [{ id: 'aggregate', title: 'Aggregate', scopes: ['global'], surfaces: ['ui', 'cli'], dangerLevel: 'safe',
                placementBindings: [], execution: { target: 'account', account: { artifactId: 'portable', exportName: 'activate' } } }],
        } }));
        let enabled = true;
        let accountToken = 'account-a';
        let digest = `sha256:${'a'.repeat(64)}`;
        let revokeAfterRead = false;
        // Only Artifact persistence and the user's decision are boundaries; the approval adapter and Action policy are real.
        const approvalRows = new Map<string, TargetActionApprovalRequestV1>();
        const lifetime = new AbortController();
        const publication = createDeferred<'unexposedApproval'>();
        const requestCurrentIntent = createTargetActionCurrentIntentAdapter({
            create: async request => {
                const artifactId = `account-source-approval-${approvalRows.size + 1}`;
                approvalRows.set(artifactId, request);
                publication.resolve('unexposedApproval');
                return { artifactId };
            },
            read: async artifactId => {
                const row = approvalRows.get(artifactId);
                return row ?? null;
            },
            update: async ({ artifactId, request }) => { approvalRows.set(artifactId, request); return { ok: true }; },
        });
        const app = fastify();
        app.post(PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intent.read'], async request => {
            const response = PluginAvailabilityIntentReadActionOutputV1Schema.parse({ availabilityCursor: 1,
                hostingCapability: { enabled: false }, intent: { pluginId, desiredVersion: manifest.version,
                    enabled: enabled && request.headers.authorization !== 'Bearer account-b',
                    offlineUiHosting: 'disabled', writableCollections: [], revision: '1' },
                release: normalizePluginReleaseFactsV1({ ref: { pluginId, version: manifest.version }, archiveDigestSha256: digest,
                    normalizedManifest: manifest, collectionContracts: [], uiSlots: [],
                    packageAssetArchive: { archiveDigestSha256: `sha256:${'d'.repeat(64)}`, resources: [] } }),
                uiArtifacts: [], packageAssets: [] });
            if (revokeAfterRead) enabled = false;
            return response;
        });
        await app.ready();
        const restore = installAxiosFastifyAdapter({ app, origin: 'http://account-caller.test' });
        // The temporary external plugin imports the real public SDK from the host's installed package.
        const sdkEntry = pathToFileURL(createRequire(import.meta.url).resolve('@happier-dev/plugin-sdk')).href;
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({ plugins: [{
            manifest: createPluginManifestV2Fixture({ id: 'com.acme.machine-source', contributes: {
                actions: [{ id: 'read', title: 'Read source', scopes: ['global'],
                    surfaces: mountedSurface ? ['ui'] : TriageSourcesContributionProtocolV1.operations.scan.declaration.surfaces,
                    placementBindings: [], dangerLevel: 'safe',
                    execution: { target: 'daemon' }, inputSchema: { type: 'object', additionalProperties: false },
                    resultSchema: { type: 'object', additionalProperties: true } },
                { id: 'write', title: 'Write source', scopes: ['global'], surfaces: mountedSurface ? ['ui'] : ['plugin'], placementBindings: [], dangerLevel: 'writesRemote',
                    confirmation: { title: 'Write source' }, execution: { target: 'daemon' },
                    inputSchema: { type: 'object', properties: { uncertain: { type: 'boolean' } }, additionalProperties: false },
                    resultSchema: { type: 'object', properties: { writes: { type: 'number' } }, required: ['writes'], additionalProperties: false } },
                { id: 'cli-only', title: 'CLI-only source', scopes: ['global'], surfaces: ['cli'], placementBindings: [], dangerLevel: 'writesRemote',
                    confirmation: { title: 'Write CLI-only source' },
                    execution: { target: 'daemon' }, inputSchema: { type: 'object', additionalProperties: false },
                    resultSchema: { type: 'object', properties: { writes: { type: 'number' } }, required: ['writes'], additionalProperties: false } },
                { id: 'session-only', title: 'Session-only source', scopes: ['session'], surfaces: ['ui', 'plugin'], placementBindings: [], dangerLevel: 'writesRemote',
                    confirmation: { title: 'Write Session-only source' },
                    execution: { target: 'daemon' }, inputSchema: { type: 'object', additionalProperties: false },
                    resultSchema: { type: 'object', properties: { writes: { type: 'number' } }, required: ['writes'], additionalProperties: false } }],
            } }), files: { 'daemon.mjs': `import { PluginError } from ${JSON.stringify(sdkEntry)};
                let reads = 0; let writes = 0;
                export function activate(api) {
                    api.actions.register('read', (_input, context) => ({ reads: ++reads, writes, caller: context.caller }));
                    api.actions.register('write', input => {
                        writes++;
                        if (input.uncertain) throw new PluginError({ code: 'plugin_action_outcome_unknown', message: 'Response lost after effect' });
                        return { writes };
                    });
                    api.actions.register('cli-only', () => ({ writes: ++writes }));
                    api.actions.register('session-only', () => ({ writes: ++writes }));
                }` },
        }], runtimeOptions: { resolveCurrentMachineId: () => 'reading-machine',
            resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'srv_account-caller', machineId: 'reading-machine' }) } })
            .catch(async error => { restore(); await app.close(); throw error; });
        try {
            // Keep the Account policy fixture independent of the developer's CLI override.
            vi.stubEnv('HAPPIER_ACTIONS_SETTINGS_V1', '');
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry, resolveInstalledPackages: async () => [],
                requestCurrentIntent,
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_account-caller', machineId: 'reading-machine' }),
                resolveAccountPluginExecutionSelection: currentPluginId => readCurrentAccountPluginExecutionSelection({ pluginId: currentPluginId,
                    credentials: { token: accountToken, encryption: null }, serverUrl: 'http://account-caller.test' }),
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            const targetOccurrence = fixture.registry.readPluginOccurrenceId?.('com.acme.machine-source');
            if (!handler || !targetOccurrence) throw new Error('Expected source Action RPC');
            expect(fixture.registry.readPluginOccurrenceId?.(pluginId)).toBeNull();
            const clientActionBinding = { pluginId, contributionLocalId, occurrenceId: 'invoking-process-occurrence',
                sourceCustody: { kind: 'account_release' as const, pluginId, version: manifest.version, archiveDigestSha256: digest } };
            const run = (binding = clientActionBinding, input: Record<string, unknown> = {}, localId = 'read', presentUserIntent?: 'confirmed', requestSurface: string = executionSurface,
                callerAuthority: RpcHandlerContext['callerAuthority'] = executionSurface === 'ui' ? 'present_user' : 'account_automation') => handler({ machineId: 'reading-machine',
                qualifiedActionId: `com.acme.machine-source/${localId}`, expectedContributorOccurrenceId: targetOccurrence,
                executionSurface: requestSurface, invocation: mountedSurface
                    ? { kind: 'mountedPluginSurface', mountedBinding: binding }
                    : { kind: 'clientPluginAction', clientActionBinding: binding }, input,
                ...(presentUserIntent ? { presentUserIntent } : {}) }, { signal: lifetime.signal, callerAuthority });
            // The physical UI/CLI origin does not expose this role as a root Action.
            if (!mountedSurface) expect(await handler({ machineId: 'reading-machine', qualifiedActionId: 'com.acme.machine-source/read',
                expectedContributorOccurrenceId: targetOccurrence, executionSurface, input: {} }))
                .toMatchObject({ ok: false, code: 'plugin_action_unavailable' });
            if (executionSurface === 'ui') {
                // Home's authenticated RPC context, not the copied current carrier,
                // distinguishes automation from the person's native confirmation.
                expect(await run(clientActionBinding, {}, 'write', 'confirmed', 'ui', 'account_automation'))
                    .toMatchObject({ ok: false, code: 'plugin_action_current_intent_unavailable' });
                expect(approvalRows.size).toBe(0);
            }
            expect(await run()).toEqual({ ok: true, result: { reads: 1, writes: 0, caller: { kind: 'plugin', pluginId,
                contribution: { id: contributionLocalId, qualifiedId: `${pluginId}/${contributionLocalId}` }, occurrenceId: clientActionBinding.occurrenceId,
                sourceCustody: clientActionBinding.sourceCustody, originSurface: executionSurface } } });
            if (executionSurface === 'ui') {
                for (const assertedSurface of ['plugin', 'background']) {
                    expect(await run(clientActionBinding, {}, 'write', 'confirmed', assertedSurface))
                        .toEqual({ ok: false, code: 'plugin_structured_message_action_request_invalid' });
                }
                setActiveAccountSettingsSnapshot({ source: 'network', scopeKey: 'native-target-policy', settingsVersion: 1,
                    loadedAtMs: 1, settingsSecretsReadKeys: [], settings: accountSettingsParse({ actionsSettingsV1: {
                        v: 1, actions: { 'com.acme.machine-source/actions/write': { enabled: false } },
                    } }) });
                // Only an Action the person can find in Settings follows its Off; `write` is a plugin-only step otherwise.
                if (mountedSurface) expect(await run(clientActionBinding, {}, 'write', 'confirmed'))
                    .toMatchObject({ ok: false, code: 'plugin_action_unavailable' });
                resetActiveAccountSettingsSnapshotForTests();
                expect(await run(clientActionBinding, {}, 'cli-only', 'confirmed'))
                    .toMatchObject({ ok: false, code: 'plugin_action_unavailable' });
                expect(await run(clientActionBinding, {}, 'session-only', 'confirmed'))
                    .toMatchObject({ ok: false, code: 'plugin_action_session_required' });
            }
            if (mountedSurface) {
                expect(await run({ ...clientActionBinding, contributionLocalId: 'undeclared-source' }))
                    .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
                if (callerSurface === 'source') {
                    // Home's authenticated Account selection is the boundary: B has disabled
                    // this same plugin and cannot borrow A's declared mounted source.
                    accountToken = 'account-b';
                    expect(await run(clientActionBinding, {}, 'write', 'confirmed'))
                        .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
                    accountToken = 'account-a';
                    expect(await run(clientActionBinding, {}, 'write', 'confirmed'))
                        .toEqual({ ok: true, result: { writes: 1 } });
                }
                digest = `sha256:${'b'.repeat(64)}`;
                expect(await run()).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
                digest = clientActionBinding.sourceCustody.archiveDigestSha256;
                enabled = false;
                expect(await run()).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
                enabled = true;
                expect(await run()).toMatchObject({ ok: true, result: { reads: 2 } });
                return;
            }
            for (const [index, override] of [{ disabledSurfaces: ['plugin'] }, { enabled: false }, {}].entries()) {
                setActiveAccountSettingsSnapshot({ source: 'network', scopeKey: 'account-source-policy', settingsVersion: index + 1,
                    loadedAtMs: index + 1, settingsSecretsReadKeys: [], settings: accountSettingsParse({ actionsSettingsV1: {
                        v: 1, actions: { 'com.acme.machine-source/actions/read': override },
                    } }) });
                // Settings doesn't list a plugin-only step, so an Off saved for it could be neither seen nor undone.
                expect(await run()).toMatchObject({ ok: true, result: { reads: index + 2 } });
            }
            expect(await run(clientActionBinding, { unknown: true })).toMatchObject({ ok: false });
            digest = `sha256:${'b'.repeat(64)}`;
            expect(await run()).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            digest = clientActionBinding.sourceCustody.archiveDigestSha256;
            // The caller is admitted once: a call already let in finishes, the next one is refused.
            revokeAfterRead = true;
            expect(await run()).toMatchObject({ ok: true, result: { reads: 5 } });
            expect(await run()).toMatchObject({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            enabled = true;
            revokeAfterRead = false;
            expect(await run()).toMatchObject({ ok: true, result: { reads: 6 } });
            if (executionSurface === 'ui') {
                // A relayed press without child consent asks through the originating UI.
                expect(await run(clientActionBinding, {}, 'write'))
                    .toMatchObject({ ok: false, code: 'action_interactive_review_required',
                        actionHandlerInvocation: 'notStarted' });
                // Loop the network boundary into the real receiving ingress. A
                // direct handler call misses the authority ceiling on this hop.
                const transport = vi.spyOn(machineRpc, 'callExactMachineRpc').mockImplementation(async params =>
                    handler(params.request, { signal: lifetime.signal, callerAuthority: params.authorityCeiling ?? 'present_user' }));
                try {
                    const sourceCustody = fixture.registry.readPluginSourceCustody?.('com.acme.machine-source');
                    if (!sourceCustody) throw new Error('Missing admitted source custody');
                    const relay = (reviewed: boolean) => invokeAccountMachineSourceAction({
                        credentials: { token: accountToken, encryption: null }, serverUrl: 'http://account-caller.test',
                        machineId: 'reading-machine', callerManifest: manifest,
                        callerSourceCustody: clientActionBinding.sourceCustody,
                        source: { manifest: normalizePluginManifestV2(createPluginManifestV2Fixture({ id: 'com.acme.machine-source' })),
                            occurrenceId: targetOccurrence, sourceCustody },
                        request: { action: { pluginId: 'com.acme.machine-source', localId: 'write' }, input: {},
                            surface: 'plugin', originSurface: 'ui', presentUserIntent: 'confirmed',
                            ...(reviewed ? { approvalContext: { hostReviewedChild: createHostReviewedChildPortV1({
                                actionId: 'action.invoke', reviewAdmitted: true, context: {},
                                input: { action: { pluginId: 'com.acme.machine-source', localId: 'write' }, input: {} },
                            }) } } : {}),
                            caller: { kind: 'plugin', pluginId, contribution: { id: contributionLocalId,
                                qualifiedId: `${pluginId}/${contributionLocalId}` }, occurrenceId: clientActionBinding.occurrenceId,
                                sourceCustody: clientActionBinding.sourceCustody, originSurface: 'ui' }, signal: lifetime.signal },
                    });
                    const unreviewed = await relay(false);
                    expect(unreviewed).toMatchObject({ status: 'failed', code: 'action_interactive_review_required',
                        actionHandlerInvocation: 'notStarted' });
                    expect(approvalRows.size).toBe(0);
                    const relayed = await relay(true);
                    expect(relayed, JSON.stringify(relayed)).toMatchObject({ status: 'executed', value: { writes: 1 } });
                } finally { transport.mockRestore(); }
                expect(await run(clientActionBinding, { uncertain: true }, 'write', 'confirmed'))
                    .toMatchObject({ ok: false, code: 'plugin_action_outcome_unknown' });
                expect(await run()).toMatchObject({ ok: true, result: { writes: 2 } });
                return;
            }
            if (executionSurface === 'cli') {
                const pending = run(clientActionBinding, {}, 'write');
                try {
                    // The publication boundary exposes the old hang without a timer:
                    // nobody can decide an approval whose id never reaches this caller.
                    expect(await Promise.race([pending, publication.promise]))
                        .toMatchObject({ ok: false, code: 'plugin_action_current_intent_unavailable' });
                } finally { lifetime.abort(); await pending; }
                expect(approvalRows.size).toBe(0);
                expect(await handler({ machineId: 'reading-machine', qualifiedActionId: 'com.acme.machine-source/read',
                    expectedContributorOccurrenceId: targetOccurrence, executionSurface,
                    invocation: { kind: 'clientPluginAction', clientActionBinding }, input: {} }))
                    .toMatchObject({ ok: true, result: { writes: 0 } });
                return;
            }
        } finally { vi.unstubAllEnvs(); resetActiveAccountSettingsSnapshotForTests(); restore(); await app.close(); await fixture.dispose(); }
    });
    it('admits an ordinary installed external detail contributor through the same RPC and rejects retired custody', async () => {
        const targetId = 'acme.detail-host';
        const contributorId = 'acme.detail-source';
        const protocol = { id: 'detail', version: 1 } as const;
        const target = definePlugin({
            id: targetId, version: '1.0.0', displayName: 'External detail host',
            engines: { happier: '^0.3.0' }, runtime: { apiVersion: 1 },
            hostAccess: { required: [], optional: [] },
            contributionPoints: { details: defineContributionProtocol({
                ...protocol,
                operations: {},
                surfaces: { detail: { required: true, presentation: 'content',
                    inputSchema: defineProtocolObject({}, { policy: 'closed' }) } },
            }).point() },
        });
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{ manifest: target.manifest, files: {} }, {
                manifest: createPluginManifestV2Fixture({ id: contributorId, contributes: {
                    actions: [{ id: 'read', title: 'Read', scopes: ['global'], surfaces: ['ui'],
                        placementBindings: [], dangerLevel: 'safe', execution: { target: 'daemon' },
                        inputSchema: { type: 'object', additionalProperties: false },
                        resultSchema: { type: 'object', additionalProperties: true } }],
                    ui: { renderers: [{ id: 'detail', kind: 'declarative', root: { kind: 'text', text: 'Detail' } }] },
                    composerRegions: [{ id: 'composer-detail', placement: 'beforeComposer', renderer: { renderer: 'detail' } }],
                    composerAttachments: [{ id: 'headless-attachment', title: 'Reference', icon: 'file', cardinality: 'many', valueSchema: { type: 'object' } }],
                    targetedPluginContributions: [{ id: 'source', target: { pluginId: targetId, pointId: 'details' },
                        protocol, operations: {}, surfaces: { detail: { renderer: 'detail' } } }],
                } }),
                files: { 'daemon.mjs': "export function activate(api) { api.actions.register('read', (_input, context) => context.caller); }" },
            }],
            runtimeOptions: { resolveCurrentMachineId: () => 'external-machine' },
        });
        const stages = vi.spyOn(logger, 'debugLocalFile').mockImplementation(() => {});
        const requestId = '70cc64d3-0386-4914-b7d8-713b7879e99f';
        try {
            const handlers = new Map<string, RpcHandler>();
            registerDaemonContributionRegistryProjectionHandler({ registerHandler(method, handler) { handlers.set(method, handler); } }, {
                resolveRuntimeRegistry: async () => fixture.registry, resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_external-home', machineId: 'external-machine' }),
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            if (!handler) throw new Error('Expected contributed Action RPC');
            const occurrenceId = fixture.registry.readPluginOccurrenceId?.(contributorId);
            const sourceCustody = fixture.registry.readPluginSourceCustody?.(contributorId);
            const materializationRef = fixture.registry.resolveCurrentPluginMaterializationRef?.(contributorId);
            if (!occurrenceId || !sourceCustody || !materializationRef) throw new Error('Expected installed external source');
            expect(sourceCustody.kind).toBe('managed');
            const mountedBinding = { pluginId: contributorId, contributionLocalId: 'source', occurrenceId, sourceCustody, materializationRef };
            const run = async (contributionLocalId = 'source') => DaemonPluginStructuredMessageActionExecuteResponseSchema.parse(await handler({
                machineId: 'external-machine', qualifiedActionId: `${contributorId}/read`, expectedContributorOccurrenceId: occurrenceId,
                input: {}, executionSurface: 'ui', invocation: { kind: 'mountedPluginSurface', mountedBinding: { ...mountedBinding, contributionLocalId } },
            }, { signal: new AbortController().signal, transportRequestId: `rpc_${requestId}` }));
            for (const contributionLocalId of ['source', 'composer-detail']) {
                expect(await run(contributionLocalId)).toEqual({ ok: true, result: {
                    kind: 'plugin', pluginId: contributorId, contribution: { id: contributionLocalId, qualifiedId: `${contributorId}/${contributionLocalId}` },
                    occurrenceId, sourceCustody, materialization: materializationRef,
                    executionOrigin: { serverIdentityId: 'srv_external-home', materializationRef }, originSurface: 'ui',
                } });
            }
            const recorded = stages.mock.calls.filter(([message]) => message === '[external-action-stage]');
            for (const stage of ['contributed.runtime_lease', 'contributed.mounted_caller', 'contributed.mounted_origin',
                'contributed.execute', 'contributed.target_invoke']) {
                expect(recorded).toEqual(expect.arrayContaining(['begin', 'end'].map(edge => [
                    '[external-action-stage]', expect.objectContaining({ actionId: 'action.invoke', rootRequestId: requestId,
                        stage: `${stage}.${edge}` }),
                ])));
            }
            expect(await run('headless-attachment')).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            fixture.registry.fencePluginConsumers?.([contributorId]);
            expect(await run()).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
        } finally { stages.mockRestore(); await fixture.dispose(); }
    });

    it('dispatches admitted client, voice, settings, Composer and targeted detail callers, refusing a daemon contribution masquerading as a client mount and retired custody', async () => {
        const fixture = await createAuthoredAdmittedPluginRuntimeFixture({
            plugins: [{
                manifest: createPluginManifestV2Fixture({ id: 'acme.probe', contributes: {
                    actions: [{ id: 'probe', title: 'Read admitted caller', scopes: ['global'],
                        surfaces: ['ui', 'plugin'], placementBindings: [], dangerLevel: 'safe',
                        inputSchema: { type: 'object', additionalProperties: false },
                        resultSchema: { type: 'object', additionalProperties: true },
                        execution: { target: 'daemon' } },
                    { id: 'client-select', title: 'Select', scopes: ['global'], surfaces: ['ui'],
                        placementBindings: [], dangerLevel: 'safe', execution: { target: 'client',
                            client: { artifactId: 'select-ui', exportName: 'activate' }, platforms: ['web'] } }],
                } }),
                files: { 'daemon.mjs': "export function activate(api) { api.actions.register('probe', (_input, context) => context.caller); }" },
            }],
            runtimeOptions: { pluginIds: ['acme.probe', 'happier.channels', 'happier.voice.openai', 'happier.triage', 'happier.scm.forge.github'],
                resolveCurrentMachineId: () => 'machine-1' },
        });
        try {
            const handlers = new Map<string, RpcHandler>();
            const registrar: RpcHandlerRegistrar = { registerHandler(method, handler) { handlers.set(method, handler); } };
            registerDaemonContributionRegistryProjectionHandler(registrar, {
                resolveRuntimeRegistry: async () => fixture.registry,
                resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: () => ({ serverIdentityId: 'srv_home-1', machineId: 'machine-1' }),
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            if (!handler) throw new Error('Expected contributed Action RPC');
            const binding = (pluginId: string, contributionLocalId: string) => {
                const occurrenceId = fixture.registry.readPluginOccurrenceId?.(pluginId);
                const sourceCustody = fixture.registry.readPluginSourceCustody?.(pluginId);
                const materializationRef = fixture.registry.resolveCurrentPluginMaterializationRef?.(pluginId);
                if (!occurrenceId || !sourceCustody || !materializationRef) throw new Error('Expected admitted mount');
                return { pluginId, contributionLocalId, occurrenceId, sourceCustody, materializationRef };
            };
            const voice = fixture.registry.contributes.voiceProviders?.find((entry) => entry.pluginId === 'happier.voice.openai');
            const settings = fixture.registry.contributes.uiSettingsPagesV2?.find((entry) => entry.pluginId === 'happier.channels');
            const composer = fixture.registry.contributes.composerAttachments?.find((entry) => entry.pluginId === 'happier.triage');
            if (!voice || !settings || !composer) throw new Error('Expected real admitted Voice, settings-page and Composer declarations');
            const client = binding('acme.probe', 'client-select');
            const targeted = fixture.registry.contributes.targetedPluginContributions?.find((entry) => (
                entry.pluginId === 'happier.scm.forge.github' && entry.identity.localId === 'github-forge'
            ));
            if (!targeted) throw new Error('Expected real GitHub source declaration');
            const admitted = fixture.registry.contributes.readAdmittedTargetedContributions?.({
                targetPluginId: targeted.definition.target.pluginId,
                pointId: targeted.definition.target.pointId,
                protocol: targeted.definition.protocol,
            });
            expect(admitted?.contributions.some(entry => entry.contributor.pluginId === targeted.pluginId
                && entry.contributor.contributionId === targeted.identity.localId
                && entry.surfaces.length > 0)).toBe(true);
            const invocations: DaemonPluginMountedInvocationV1[] = [
                { kind: 'clientPluginAction', clientActionBinding: client },
                { kind: 'mountedPluginSurface', mountedBinding: binding(voice.pluginId!, voice.identity.localId) },
                { kind: 'mountedPluginSurface', mountedBinding: binding(settings.pluginId!, settings.identity.localId) },
                { kind: 'mountedPluginSurface', mountedBinding: binding(targeted.pluginId!, targeted.identity.localId) },
                { kind: 'mountedPluginSurface', mountedBinding: binding(composer.pluginId!, composer.identity.localId) },
            ];
            const run = async (invocation: DaemonPluginMountedInvocationV1) => DaemonPluginStructuredMessageActionExecuteResponseSchema.parse(await handler({
                machineId: 'machine-1', expectedContributorOccurrenceId: client.occurrenceId,
                qualifiedActionId: 'acme.probe/probe', input: {}, executionSurface: 'ui', invocation,
            }));
            for (const invocation of invocations) {
                const mounted = invocation.kind === 'clientPluginAction' ? invocation.clientActionBinding : invocation.mountedBinding;
                expect(await run(invocation)).toEqual({ ok: true, result: {
                    kind: 'plugin', pluginId: mounted.pluginId,
                    contribution: { id: mounted.contributionLocalId, qualifiedId: `${mounted.pluginId}/${mounted.contributionLocalId}` },
                    occurrenceId: mounted.occurrenceId, sourceCustody: mounted.sourceCustody,
                    materialization: mounted.materializationRef,
                    executionOrigin: { serverIdentityId: 'srv_home-1', materializationRef: mounted.materializationRef }, originSurface: 'ui',
                } });
            }
            expect(await run({ kind: 'clientPluginAction', clientActionBinding: { ...client, contributionLocalId: 'probe' } }))
                .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            const detail = binding(targeted.pluginId!, targeted.identity.localId);
            expect(await run({ kind: 'mountedPluginSurface', mountedBinding: { ...detail, contributionLocalId: 'not-a-surface' } }))
                .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            expect(await run({ kind: 'mountedPluginSurface', mountedBinding: { ...detail, occurrenceId: 'github-retired' } }))
                .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            expect(await run({ kind: 'mountedPluginSurface', mountedBinding: { ...detail,
                sourceCustody: { kind: 'development', registeredRootId: '/retired-github-source' },
            } })).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            const headless = fixture.registry.contributes.targetedPluginContributions?.find((entry) => (
                entry.pluginId === targeted.pluginId && entry.definition.target.pluginId === 'happier.channels'
            ));
            if (!headless) throw new Error('Expected real headless GitHub conversation contribution');
            const headlessSnapshot = fixture.registry.contributes.readAdmittedTargetedContributions?.({
                targetPluginId: headless.definition.target.pluginId,
                pointId: headless.definition.target.pointId,
                protocol: headless.definition.protocol,
            });
            expect(headlessSnapshot?.contributions.find(entry => (
                entry.contributor.pluginId === headless.pluginId
                && entry.contributor.contributionId === headless.identity.localId
            ))?.surfaces).toEqual([]);
            expect(await run({ kind: 'mountedPluginSurface', mountedBinding: binding(headless.pluginId!, headless.identity.localId) }))
                .toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            expect(await run({ kind: 'clientPluginAction', clientActionBinding: { ...client,
                materializationRef: { ...client.materializationRef, materializationId: 'retired-materialization' },
            } })).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            fixture.registry.fencePluginConsumers?.(['happier.channels']);
            expect(await run(invocations[2]!)).toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
        } finally {
            await fixture.dispose();
        }
    });
});
