import { prepareHostReviewedChildPolicyV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleApproval';
import { createAccountWorkflowTriggerActions } from '@happier-dev/protocol/actions/executor/workflowTriggerAccountHost';
import { recordPresentUserApprovalV1 } from '@happier-dev/protocol/actions/executor/approvalReview';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationSourceSelectorIdV1Schema } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import { AutomationDefinitionDetailSchema } from '@happier-dev/protocol/automations/automationApiV3';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions';
import { ACTION_INVOKE_ACTION_ID_V1, ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { resolveActionApprovalRouting } from '@happier-dev/protocol/actions/actionApprovalPolicy';
import { bindWorkflowApprovedOperationSteps, WorkflowApprovedOperationStepV1Schema } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { materializeWorkflowTriggerActionDefinition } from '@happier-dev/protocol/actions/executor/workflowTriggerConsent';
import { readTriggerApprovedOperationForRun } from '@/daemon/workflows/workflowApprovedOperation';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { afterEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import fastify from 'fastify';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import { createHostReviewedChildPortV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { ActionExecuteResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createDeploymentEnvironmentHeaderV1, createDeploymentReceiptHeaderV1 } from '@happier-dev/protocol/testing/deploymentHeaderFixturesV1';
import { DeploymentActionOutputSchemasV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { WorkflowTriggerAddRequestV1Schema, WorkflowTriggerUpdateRequestV1Schema,
    WorkflowTriggerSetV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { normalizePluginManifestV2 } from '@/plugins/manifest/normalize';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { createPluginRuntimeOccurrenceId } from '@/plugins/runtime/runtimeSlots';
import type { LoadedPlugin } from '@/plugins/discovery/load/installed';
import { PLUGIN_MANIFEST } from '../../../../packages/plugins/scm-github/src/manifest';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { deploymentEvents, deploymentEventActions, deploymentEventBackgroundServices } from '../../../../packages/plugins/machine-services/src/deploymentEvents';
import { DEPLOYMENT_RECEIPT_CHANGED_EVENT_REF_V1, DEPLOYMENT_RECEIPT_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { GITHUB_CONNECTED_ACCOUNT_SERVICE } from '../../../../packages/plugins/scm-github/src/observations/githubProviderContracts';
import { GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1 } from '../../../../packages/plugins/scm-github/src/triage/contribution';
import { createPreviewEnrollmentForHost } from './previewEnrollment';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { createDaemonDeploymentActionDeps } from './createDaemonDeploymentActionDeps';
import { createPlainAccountArtifactHttpBoundary } from '@/api/artifacts/accountArtifactStore.testkit';
import { createAccountEncryptionCurrentnessFixture, createAccountSealCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { createFilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { createDeploymentApprovalScopeResolverV1 } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import { serveHomeIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { normalizeActionsSettingsV1, setActionApprovalOverride } from '@happier-dev/protocol/actions/actionSettings';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol';
import { DeploymentEnvironmentUpdateStorageInputV1Schema } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { activate, activateAccount } from '../../../../packages/plugins/scm-github/src/activate';
import { CONFIGURED_ACCOUNT, OBSERVED_HEAD, REPOSITORY_KEY, previewStatusTransport } from '../../../../packages/plugins/scm-github/src/triage/testkit/githubMutation.test-support';
import { GITHUB_FIXTURE_OWNER, GITHUB_FIXTURE_REPOSITORY, GITHUB_FIXTURE_REPOSITORY_ID } from '../../../../packages/plugins/scm-github/src/triage/__fixtures__/githubResponses';
import { resolveWorkflowActionFieldBinding } from '@/daemon/workflows/input';
import { sealWorkflowTriggerEventValuesV1 } from '@happier-dev/protocol/workflows/workflowTriggerEventReferenceV1';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { DeploymentReceiptChangedEventV1Schema } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { createForegroundPurposeOwnerFixture } from '@/daemon/agentRuntime/prepareForegroundAdmission.connectedServices.testkit';
import { createProductionWorkflowRunCoordinator } from '@/daemon/workflows/production';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import { createWorkflowRunStorageTestkit } from '@/daemon/workflows/workflowRunStorage.testkit';
import { x25519 } from '@noble/curves/ed25519';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { resolveDeploymentPreviewWorkflowSourceForHost } from './previewWorkflowSourceForHost';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { createCliAccountScopedCryptoMaterialSnapshot } from '@/auth/accountScopedCryptoMaterial';
import { GITHUB_MANAGED_PREVIEW_EVENT_LOCAL_ID_V1 } from '@happier-dev/protocol/automations/automationEventSetupResultV1';
import { deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';
import { AutomationStoredWorkflowDefinitionV2Schema } from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import type { AutomationDefinitionCreateRequest, AutomationDefinitionReconcileRequest } from '@happier-dev/protocol/automations/automationApiV3';
import type { StoredCredentials } from '@/persistence';
import { readResolvedActionContribution } from '@/plugins/projection/registry/actions';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { DeploymentEnvironmentCreateInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentEnvironmentCreateIntentInputV1Schema } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import type { WorkflowBlock } from '@happier-dev/protocol/workflows';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { encryptWithDataKey } from '@/api/encryption';

afterEach(() => { vi.restoreAllMocks(); });

async function fixture(setupRefused = false, statusJourney = false, projectNameUnavailable = false) {
    const serverId = statusJourney ? 'srv_preview' : 'home';
    const manifest = normalizePluginManifestV2(PLUGIN_MANIFEST);
    const loaded: LoadedPlugin = { pluginId: manifest.id, manifest,
        pluginRootPath: '/plugins/github', manifestPath: '/plugins/github/plugin.json',
        daemonEntryPath: '/plugins/github/daemon.js', devDaemonEntryPath: null,
        sourceSpec: { kind: 'package', locator: manifest.id, trustPolicy: 'local_trusted', installPolicy: 'copy' } };
    // Keep the real receipt contribution and registry path; unrelated health Actions
    // are outside this remote plugin-declaration boundary fixture.
    const machineManifest = normalizePluginManifestV2(definePlugin({
        id: DEPLOYMENT_RECEIPT_EVENT_REFS_V1.failed.pluginId, version: '0.0.0', displayName: 'Deployment receipts',
        entrypoints: { daemon: './daemon.js' },
        actions: Object.fromEntries(Object.entries(deploymentEventActions).map(([id, action]) => [id, { ...action, run: async () => {} }])),
        events: deploymentEvents, backgroundServices: deploymentEventBackgroundServices,
    }).manifest);
    const machineLoaded: LoadedPlugin = { ...loaded, pluginId: machineManifest.id, manifest: machineManifest };
    const projected = projectLoadedPluginContributes({ loadResult: { loadedPlugins: [loaded, machineLoaded], diagnosticsByPluginId: {} }, provenance: 'external' });
    const contributes = createResolvedContributionRegistry({ ...projected,
        occurrenceIdsByPluginId: { [manifest.id]: createPluginRuntimeOccurrenceId(manifest.id),
            [machineManifest.id]: createPluginRuntimeOccurrenceId(machineManifest.id) } });
    const readActionContract = async (id: string) => {
        const ref = parseQualifiedPluginActionId(id);
        const action = ref && readResolvedActionContribution(contributes, ref);
        return action ? freezeWorkflowActionContractV1({ ...action.definition, outputSchema: action.definition.outputSchema ?? {} }) : null;
    };
    const environment = createDeploymentEnvironmentDetailV1();
    environment.environment.revision = 3;
    if (statusJourney) environment.environment.id = 'preview-template';
    environment.environment.controllerMachineId = 'controller';
    const previewTemplate = { v: 1, enabled: true, forkPreviews: 'off',
        repository: { kind: 'github', deployment: 'https://github.com', repository: statusJourney ? REPOSITORY_KEY : 'owner/app' },
        runtimeTargetLinkId: 'runtime', domain: null, bindingBlueprints: [], data: [] } satisfies NonNullable<typeof environment.content.previewTemplate>;
    environment.content.previewTemplate = previewTemplate;
    const app = fastify();
    const saved: ReturnType<typeof WorkflowTriggerSetV1Schema.parse>[] = [];
    const calls: { actionId: string; input: unknown }[] = [];
    const responses: string[] = [];
    const setupAction = contributes.automationEligibleEvents?.find(event =>
        event.event.automation.source.scmPullRequestLifecycle?.providerKind === 'github')?.setupAction;
    const purpose = setupAction && readResolvedActionContribution(contributes, setupAction.identity)?.definition.connectedAccountPurposeBindings?.[0]?.purpose;
    if (!setupAction || !purpose) throw new Error('Expected GitHub setup purpose declaration');
    const selected = createForegroundPurposeOwnerFixture({
        consumer: setupAction.identity, purpose, service: GITHUB_CONNECTED_ACCOUNT_SERVICE,
        accountId: statusJourney ? CONFIGURED_ACCOUNT.accountId : 'account',
        materializeAccount: async () => { throw new Error('Preparing enrollment must not acquire credentials'); },
    });
    // Remote Action HTTP is the boundary; real declarations, input schemas and reviewed-child admission remain active.
    app.post<{ Body: { actionId: string; input: unknown } }>('/child', request => {
        const { actionId, input } = request.body;
        calls.push({ actionId, input });
        if (actionId === 'workflow.trigger.list') {
            const scope = readRecord(readRecord(input)?.deploymentPreviewEnrollment);
            return { ok: true, result: { sets: saved.filter(set => scope
                && set.deploymentEnvironment?.serverId === scope.serverId
                && set.deploymentEnvironment?.environmentId === scope.environmentId) } };
        }
        if (actionId === 'action.invoke' && readRecord(readRecord(input)?.action)?.pluginId === machineManifest.id) {
            const scope = readRecord(readRecord(input)?.input);
            return { ok: true, result: { v: 1, sourceInstanceId: 'preview-receipts', sourceContractVersion: 1,
                sourceConfig: { ...scope, observingSince: 1 }, displayLabel: environment.environment.id } };
        }
        if (actionId === 'action.invoke') return setupRefused || !readRecord(readRecord(input)?.input)?.credentialRef
            ? { ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied' }
            : { ok: true, result: { v: 1, sourceInstanceId: 'github:repository:42', sourceContractVersion: 1,
                sourceConfig: { v: 1, credentialRef: readRecord(readRecord(input)?.input)?.credentialRef,
                    repository: statusJourney ? { v: 1, repositoryId: GITHUB_FIXTURE_REPOSITORY_ID,
                        owner: GITHUB_FIXTURE_OWNER, name: GITHUB_FIXTURE_REPOSITORY, nameWithOwner: REPOSITORY_KEY }
                        : { v: 1, repositoryId: '42', owner: 'owner', name: 'app', nameWithOwner: 'owner/app' } }, displayLabel: 'owner/app' } };
        if (actionId === 'workflow.trigger.add') {
            const authored = WorkflowTriggerAddRequestV1Schema.parse(input);
            if (!('project' in authored) || !authored.project || authored.trigger.kind !== 'pluginEvent') throw new Error('Expected executable Event');
            saved.push(WorkflowTriggerSetV1Schema.parse({ automationId: saved.length === 0
                ? '11111111-1111-4111-8111-111111111111' : '44444444-4444-4444-8444-444444444444',
                revision: 1, enabled: true, health: 'available', project: authored.project, target: authored.target,
                deploymentEnvironment: authored.deploymentEnvironment,
                context: { workspace: { directory: authored.project.directory }, executionTarget: authored.executionTarget }, triggers: [{ kind: 'pluginEvent', id: 'preview', revision: 0,
                    enabled: true, createdAt: 1, updatedAt: 1, eventRef: authored.trigger.eventRef,
                    sourceSelectorId: '22222222-2222-4222-8222-222222222222', sourceContractVersion: 1,
                    observation: { kind: 'checkpointedPull', watcher: { pluginId: manifest.id, machineId: 'controller', materializationId: 'installed',
                        machineInstallationId: 'installation' } }, sourceStatus: null, sourceCatalogStatus: null,
                    triggerDefinitionEnvelope: '{}' }] }));
            return { ok: true, result: { set: saved.at(-1), triggerId: 'preview' } };
        }
        const update = WorkflowTriggerUpdateRequestV1Schema.parse(input);
        const current = saved.find(set => set.automationId === update.automationId);
        if (!current || current.revision !== update.expectedRevision) throw new Error('Expected exact current trigger');
        current.revision++;
        if (update.patch.enabled !== undefined) current.enabled = update.patch.enabled;
        if (update.patch.target !== undefined) current.target = update.patch.target;
        return { ok: true, result: { set: current, triggerId: 'preview' } };
    });
    const connectedOptions: { value: { service: typeof GITHUB_CONNECTED_ACCOUNT_SERVICE; accountId: string }; label: string }[] = [
        { value: { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'available-account' }, label: 'Available account' },
    ];
    const enrollment = createPreviewEnrollmentForHost({ serverId, machineId: 'controller',
        readProjectName: async () => 'field-guide-site',
        readEnvironment: async () => ({ ...environment, targetLinks: environment.targetLinks.map(row => row.targetLink) }),
        ...(projectNameUnavailable ? { readProjectName: async () => { throw new Error('Project transport unavailable'); } } : {}),
        listEnvironments: async input => {
            expect(input).toEqual({ serverId, previewTemplateEnvironmentId: environment.environment.id });
            return { ok: true, items: openPreviews, nextCursor: null, coverage: 'complete' };
        },
        listActionFormConnectedAccountOptions: async () => connectedOptions,
        acquirePluginRuntimeRegistryLease: async () => ({ registry: { contributes,
            resolveConnectedAccountPurposeBindingOwner: () => selected.owner },
            resolveCurrentPluginMaterializationRef: pluginId => ({ pluginId, machineId: 'controller', materializationId: 'installed' }),
            release: async () => {} }) });
    const openPreviews: ReturnType<typeof createDeploymentEnvironmentHeaderV1>[] = [];
    const reviewer = 'preview-reviewer';
    const unavailable = async (): Promise<never> => { throw new Error('Unexpected Automation storage operation'); };
    const ids = ['22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444'];
    const triggers = createAccountWorkflowTriggerActions({
        automations: { get: unavailable, list: async () => ({ automations: [], nextCursor: null }),
            listDetails: unavailable, reconcile: unavailable, delete: unavailable,
            async readTriggerEventDeclarations({ triggerEventDeclarations }) {
                return { triggerEvents: triggerEventDeclarations.map(({ eventRef }) => {
                    const declaration = contributes.automationEligibleEvents?.find(({ event }) =>
                        event.identity.pluginId === eventRef.pluginId && event.identity.localId === eventRef.localId);
                    if (!declaration?.event.payloadSchema) throw new Error('Expected the registered receipt Event payload schema');
                    return { event: eventRef, payloadSchema: declaration.event.payloadSchema };
                }) };
            },
            async create(request) {
                const selected = request.triggers[0];
                if (!selected || selected.trigger.kind !== 'pluginEvent' || 'triggerDefinitionEnvelope' in selected.trigger) {
                    throw new Error('Expected a plain Account receipt Event');
                }
                const trigger = selected.trigger;
                const sourceSelectorId = AutomationSourceSelectorIdV1Schema.parse('00000000-0000-4000-8000-000000000001');
                const envelope = sealAutomationTriggerDefinitionStoredEnvelopeV1({
                    mode: 'plain',
                    binding: { v: 1, automationId: request.automationId, triggerId: AutomationTriggerIdSchema.parse(selected.triggerId),
                        triggerRevision: 0, triggerKind: 'pluginEvent', eventRef: trigger.eventRef, sourceSelectorId },
                    definition: { v: 1, sourceInstanceId: trigger.sourceInstanceId, sourceConfig: trigger.sourceConfig,
                        displayLabel: trigger.displayLabel, filter: trigger.filter, maximumObservationAgeMs: trigger.maximumObservationAgeMs },
                });
                return AutomationDefinitionDetailSchema.parse({
                    id: request.automationId, name: request.name, description: null, enabled: request.enabled,
                    targetType: null, existingSessionId: null, lastRunAt: null, createdAt: 1, updatedAt: 1,
                    templateVersion: 1, workflowDefinitionId: null, scopeSessionId: null, executionRecipe: request.executionRecipe,
                    deploymentEnvironment: request.executionRecipe?.v === 2 ? request.executionRecipe.deploymentEnvironment : undefined,
                    assignments: request.assignments?.map(assignment => ({ ...assignment,
                        enabled: assignment.enabled ?? true, priority: assignment.priority ?? 0, updatedAt: 1 })),
                    triggers: [{ kind: 'pluginEvent', id: selected.triggerId, revision: 0, createdAt: 1, updatedAt: 1,
                        enabled: trigger.enabled, eventRef: trigger.eventRef, sourceSelectorId,
                        sourceContractVersion: trigger.sourceContractVersion, observation: { kind: 'checkpointedPull', watcher: null },
                        sourceStatus: null, sourceCatalogStatus: null, triggerDefinitionEnvelope: JSON.stringify(envelope) }],
                });
            } },
        resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
        resolveWorkflow: unavailable, randomBytes: size => new Uint8Array(size), newId: () => {
            const id = ids.shift();
            if (!id) throw new Error('Unexpected Automation id allocation');
            return id;
        },
        nativeAccount: { accountId: reviewer, serverId, isCurrent: async () => true },
        resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
            readActionContract } }),
    });
    async function save(enabled: boolean | null, afterPrepare?: () => Promise<void>, previewWatcher?: typeof connectedOptions[number]['value']) {
        const input = { environmentId: environment.environment.id, previewWatcher,
            patch: { previewTemplate: enabled === null ? null : { ...previewTemplate, enabled } } };
        const plan = await enrollment.prepare(input, {});
        if (plan && 'ok' in plan) return plan;
        if (!plan) throw new Error('Expected reviewed child declarations');
        await afterPrepare?.();
        if (enabled === null) delete environment.content.previewTemplate;
        else environment.content.previewTemplate = input.patch.previewTemplate ?? undefined;
        const requestId = 'review-preview-template';
        const parentAction = 'deployments.environments.update';
        const caller: ActionExecutorContext = statusJourney ? {
            surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' },
            serverId, runtimeAccountId: reviewer, actionRequestId: requestId, actionsSettings: normalizeActionsSettingsV1(undefined),
            presentUserApproval: recordPresentUserApprovalV1({ actionId: parentAction, requestId, input, decidingAccountId: reviewer }),
        } : {};
        let triggerFailure: unknown;
        const preparedContext = await plan.prepareExecutionContext(caller);
        const policies = statusJourney ? plan.children.map(child => {
            const policy = prepareHostReviewedChildPolicyV1(child, preparedContext);
            if (!policy) throw new Error('Expected the Environment child admission policy');
            return policy;
        }) : undefined;
        const context = { ...preparedContext, hostReviewedChild: createHostReviewedChildPortV1({ actionId: parentAction,
            input, context: preparedContext, plan, ...(policies ? { policies, reviewAdmitted: true as const } : {}),
            async execute(input, context, actionId) {
                const parsed = actionId === 'workflow.trigger.add' ? WorkflowTriggerAddRequestV1Schema.parse(input) : null;
                if (statusJourney && parsed?.trigger.kind === 'pluginEvent'
                    && parsed.trigger.eventRef.localId === 'deployment-receipt-changed') {
                    calls.push({ actionId, input });
                    try {
                        const result = await triggers.add(parsed, context);
                        saved.push(result.set);
                        return { ok: true, result };
                    } catch (error) {
                        triggerFailure = error;
                        throw error;
                    }
                }
                const response = await app.inject({ method: 'POST', url: '/child', payload: { actionId, input } });
                responses.push(response.body);
                return ActionExecuteResultSchema.parse(response.json());
            } }) };
        // Storage receives only its public patch after private Artifact preparation.
        const updated = await enrollment.completeUpdate(
            { ok: true, environmentId: environment.environment.id, revision: ++environment.environment.revision }, { ...input, patch: {} }, context);
        if (triggerFailure) throw triggerFailure;
        return DeploymentActionOutputSchemasV1['deployments.environments.update'].parse(updated);
    }
    async function selectSetupAccount(accountId: string) {
        await selected.store.update(current => ({ ...current, bindings: [{ ...selected.binding,
            target: { kind: 'account', account: { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId } } }] }));
    }
    const clearSetupAccount = () => selected.store.update(current => ({ ...current, bindings: [] }));
    return { app, calls, responses, saved, openPreviews, environment, enrollment, save, selectSetupAccount, clearSetupAccount, connectedOptions, readActionContract };
}

it('leaves a read-only fork eligibility preview without future enrollment effects', async () => {
    const f = await fixture();
    try {
        await expect(f.enrollment.prepare({ mode: 'preview', environmentId: f.environment.environment.id,
            patch: { previewTemplate: f.environment.content.previewTemplate! } }, {})).resolves.toBeNull();
        expect(f.saved).toEqual([]);
        expect(f.calls).toEqual([]);
    } finally { await f.app.close(); }
});

it.each([
    { actorAccountId: 'actor', expectedCredentialRef: undefined },
    { actorAccountId: 'machine-owner', expectedCredentialRef: {
        service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'machine-owner-github',
    } },
])('keeps preview review bound to acting Account $actorAccountId on the Machine owner host', async ({ actorAccountId, expectedCredentialRef }) => {
    const f = await fixture();
    try {
        await f.selectSetupAccount('machine-owner-github');
        const externalActionExecutionAuthorization = ExternalActionExecutionAuthorizationV1Schema.parse({
            v: 1, token: 'admitted-preview-update', binding: {
                accountId: actorAccountId, authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'home',
                machineId: 'controller', installationId: 'installation', custodianAccountId: 'machine-owner',
                accountEncryptionMode: 'plain', actionId: 'deployments.environments.update',
                requestId: 'preview-request', requestEnvelopeDigest: 'a'.repeat(43),
                target: { kind: 'machine', machineId: 'controller' }, environmentId: f.environment.environment.id,
            },
        });
        const prepared = await f.enrollment.prepare({ environmentId: f.environment.environment.id,
            patch: { previewTemplate: f.environment.content.previewTemplate! } }, { externalActionExecutionAuthorization });
        if (!expectedCredentialRef) {
            expect(prepared).toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
            expect(JSON.stringify(prepared)).not.toContain('machine-owner-github');
            return;
        }
        if (!prepared || 'ok' in prepared) throw new Error('Expected reviewed child declarations');
        const setupInput = prepared.children.flatMap(child => child.role === 'preview.setup' && 'input' in child && child.input ? [child.input] : [])[0];
        expect(setupInput).toEqual({ repository: 'owner/app', credentialRef: expectedCredentialRef });
    } finally { await f.app.close(); }
});

it('enrolls from the saved template, reuses its exact trigger, and retains PR-close cleanup when disabled', async () => {
    const f = await fixture();
    try {
        const prepared = await f.enrollment.prepare({ environmentId: f.environment.environment.id,
            patch: { previewTemplate: f.environment.content.previewTemplate! } }, {});
        expect(prepared).toMatchObject({ children: expect.arrayContaining([expect.objectContaining({ role: 'preview.setup',
            input: { repository: 'owner/app', credentialRef: { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'account' } },
        })]) });
        const first = await f.save(true);
        expect(first, JSON.stringify({ first, responses: f.responses })).toMatchObject({ ok: true, revision: 4, previewEnrollment: { status: 'enrolled' } });
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        // Saving previews again names the Environment again, so an older enrollment is completed.
        expect(f.calls.filter(call => call.actionId === 'workflow.trigger.update')[0]?.input)
            .toMatchObject({ patch: { deploymentPreview: { serverId: 'home', environmentId: f.environment.environment.id } } });
        expect(f.calls.filter(call => call.actionId === 'workflow.trigger.add')).toHaveLength(2);
        expect(f.saved).toHaveLength(2);
        const reference = { serverId: 'home', environmentId: f.environment.environment.id,
            projectSourceId: f.environment.environment.projectSourceId };
        expect(f.calls.filter(call => call.actionId === 'workflow.trigger.add').map(call => call.input))
            .toMatchObject([{ deploymentEnvironment: { ...reference, previewRole: 'preview_admission' } },
                { deploymentEnvironment: reference }]);
        expect(f.saved[0]?.context?.deploymentPreview).toBeUndefined();
        expect(f.calls.find(call => call.actionId === 'workflow.trigger.list')?.input)
            .toEqual({ deploymentPreviewEnrollment: { serverId: reference.serverId, environmentId: reference.environmentId } });
        const setup = f.calls.find(call => call.actionId === 'action.invoke');
        expect(setup?.input).toMatchObject({ input: { repository: 'owner/app',
            credentialRef: { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'account' } } });
        f.saved.push(WorkflowTriggerSetV1Schema.parse({ ...f.saved[0], automationId: '33333333-3333-4333-8333-333333333333',
            deploymentEnvironment: { ...reference, environmentId: 'other-environment', previewRole: 'preview_admission' } }));
        f.openPreviews.push(createDeploymentEnvironmentHeaderV1({ id: 'open-preview' }));
        expect(await f.save(false)).toMatchObject({ ok: true, previewEnrollment: { status: 'disabled' } });
        expect(f.saved[0]?.enabled).toBe(true);
        expect(f.saved[1]?.enabled).toBe(true);
    } finally { await f.app.close(); }
});

it('stops watching pull requests when previews are turned off and none is open', async () => {
    const f = await fixture();
    try {
        expect(await f.save(true)).toMatchObject({ previewEnrollment: { status: 'enrolled' } });
        expect(await f.save(false)).toMatchObject({ ok: true, previewEnrollment: { status: 'disabled' } });
        expect(f.saved.find(set => set.deploymentEnvironment?.previewRole === 'preview_admission')?.enabled).toBe(false);
        expect(await f.save(true)).toMatchObject({ previewEnrollment: { status: 'enrolled' } });
        expect(f.saved.find(set => set.deploymentEnvironment?.previewRole === 'preview_admission')?.enabled).toBe(true);
    } finally { await f.app.close(); }
});

it.each([false, null])('detaches the managed hook, retains the terminal listener, and requests registration after re-enable (%s)', async disabled => {
    const f = await fixture();
    try {
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        const set = f.saved.find(candidate => candidate.deploymentEnvironment?.previewRole === 'preview_admission'
            && candidate.deploymentEnvironment.environmentId === f.environment.environment.id);
        if (!set) throw new Error('Expected the enrolled Preview Workflow');
        f.calls.length = 0;
        f.openPreviews.push(createDeploymentEnvironmentHeaderV1({ id: 'open-preview' }));
        expect(await f.save(disabled)).toMatchObject({ ok: true, previewEnrollment: { status: 'disabled' } });
        const detach = f.calls.find(call => call.actionId === 'workflow.trigger.update'
            && WorkflowTriggerUpdateRequestV1Schema.parse(call.input).automationId === set.automationId);
        expect(detach?.input).toMatchObject({ automationId: set.automationId, patch: { enabled: true,
            trigger: { kind: 'pluginEvent', observationTransport: { kind: 'checkpointedPull' } },
        } });
        expect(WorkflowTriggerUpdateRequestV1Schema.parse(detach?.input).patch.managedGithubRepositoryId).toBeUndefined();
        f.calls.length = 0;
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        const reconnect = f.calls.find(call => call.actionId === 'workflow.trigger.update'
            && WorkflowTriggerUpdateRequestV1Schema.parse(call.input).automationId === set.automationId);
        expect(reconnect?.input).toMatchObject({ automationId: set.automationId, patch: { enabled: true,
            managedGithubRepositoryId: '42',
            trigger: { kind: 'pluginEvent', observationTransport: { kind: 'checkpointedPull' } },
        } });
    } finally { await f.app.close(); }
});

/** Saves the enrollment the Previews settings write, then claims the pull request event it was saved for. */
function savedPreviewTrigger(request: AutomationDefinitionCreateRequest) {
    const selected = request.triggers[0];
    if (selected?.trigger.kind !== 'pluginEvent') throw new Error('Expected the pull request Event');
    const { trigger } = selected;
    const sourceSelectorId = AutomationSourceSelectorIdV1Schema.parse('00000000-0000-4000-8000-000000000001');
    const envelope = 'triggerDefinitionEnvelope' in trigger ? trigger.triggerDefinitionEnvelope : JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, automationId: request.automationId, triggerId: AutomationTriggerIdSchema.parse(selected.triggerId),
            triggerRevision: 0, triggerKind: 'pluginEvent', eventRef: trigger.eventRef, sourceSelectorId },
        definition: { v: 1, sourceInstanceId: trigger.sourceInstanceId, sourceConfig: trigger.sourceConfig,
            displayLabel: trigger.displayLabel, filter: trigger.filter, maximumObservationAgeMs: trigger.maximumObservationAgeMs } }));
    return AutomationDefinitionDetailSchema.parse({ id: request.automationId, name: request.name, description: null, enabled: request.enabled,
        targetType: null, existingSessionId: null, lastRunAt: null, createdAt: 1, updatedAt: 1, templateVersion: 3, workflowDefinitionId: null,
        scopeSessionId: null, executionRecipe: request.executionRecipe,
        deploymentEnvironment: request.executionRecipe?.v === 2 ? request.executionRecipe.deploymentEnvironment : undefined,
        assignments: request.assignments?.map(assignment => ({ ...assignment, enabled: assignment.enabled ?? true, priority: assignment.priority ?? 0, updatedAt: 1 })),
        triggers: [{ kind: 'pluginEvent', id: selected.triggerId, revision: 0, createdAt: 1, updatedAt: 1, enabled: true, eventRef: trigger.eventRef,
            sourceSelectorId, sourceContractVersion: trigger.sourceContractVersion, observation: { kind: 'checkpointedPull', watcher: null },
            sourceStatus: null, sourceCatalogStatus: null, triggerDefinitionEnvelope: envelope }] });
}

async function savedPreviewClaim(mode: 'plain' | 'e2ee') {
    const f = await fixture();
    f.environment.environment.owner = { kind: 'account', accountId: 'owner' };
    expect(await f.save(true)).toMatchObject({ previewEnrollment: { status: 'enrolled' } });
    await f.app.close();
    const authored = WorkflowTriggerAddRequestV1Schema.parse(f.calls.find(call => call.actionId === 'workflow.trigger.add')?.input);
    const { environment } = f.environment;
    const template = structuredClone(f.environment);
    const machineKey = new Uint8Array(32).fill(7);
    const contentRoot = new Uint8Array(32).fill(9);
    const artifacts = createPlainAccountArtifactHttpBoundary();
    const { token } = artifacts.credentials;
    const credentials: StoredCredentials = { token, encryption: mode === 'plain' ? null
        : { type: 'dataKey', publicKey: x25519.getPublicKey(machineKey), machineKey, contentRoot } };
    const material = createCliAccountScopedCryptoMaterialSnapshot({ token: 'token',
        encryption: { type: 'dataKey', publicKey: x25519.getPublicKey(machineKey), machineKey, contentRoot } });
    if (!material?.contentPublicKeyFingerprint) throw new Error('Expected the Account key snapshot');
    const recipient = await deriveAccountXWingDraft11PublicKey(contentRoot);
    const writePolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null });
    const randomBytes = (size: number) => new Uint8Array(size).fill(3);
    const encryption = mode === 'plain'
        ? { kind: 'available' as const, witness: { mode, version: 1, contentKeyFingerprint: null } }
        : { kind: 'available' as const, witness: { mode, version: 1, contentKeyFingerprint: material.contentPublicKeyFingerprint }, writePolicy, material };
    const seal = (kind: 'automation_template_payload' | 'automation_trigger_evidence', payload: unknown) => JSON.stringify(mode === 'plain'
        ? { t: 'plain', v: payload } : { t: 'encrypted', c: sealAccountScopedBlobCiphertext({ kind, payload, writePolicy,
            material: material.material, randomBytes }) });
    const unavailable = async (): Promise<never> => { throw new Error('Unexpected Automation storage operation'); };
    let written: AutomationDefinitionCreateRequest | undefined;
    // The Home write is the boundary: the sealed request is what a later claim receives back.
    await createAccountWorkflowTriggerActions({ automations: { get: unavailable, list: async () => ({ automations: [], nextCursor: null }),
        listDetails: unavailable, reconcile: unavailable, delete: unavailable,
        create: async request => { written = request; throw new Error('Home write captured'); } },
        resolveEncryption: async () => encryption, randomBytes, resolveWorkflow: unavailable, newId: () => crypto.randomUUID(),
        deploymentAction: async () => ({ ok: true, environment, targetLinks: [] }),
    }).add(authored, { surface: 'cli' }).catch(() => undefined);
    if (written?.executionRecipe?.v !== 2) throw new Error('Expected the saved preview Trigger');
    const savedEnvelope = JSON.stringify(written.executionRecipe.workflow);
    const request = written;
    /** The enrollment as the Home lists it. */
    const readSavedTrigger = () => savedPreviewTrigger(request);
    const contentReads: string[] = [];
    const artifactGet = vi.mocked(axios.get).getMockImplementation()!;
    const contentKey = await createResourceDataKey({ suite: 'self', purpose: 'artifact', credentials, mode });
    type Detail = typeof f.environment;
    /** Content as the Account itself saved it, or as unprotected content the Home could answer with. */
    const storeContent = (contentArtifactId: string, header: Readonly<{ kind: string; title: string; environmentId: string }>,
        content: unknown, protectedContent = true) => {
        const encode = (value: unknown) => contentKey.mode === 'plain' || !protectedContent ? encodePlainArtifactStoredContent(value)
            : encodeBase64(encryptWithDataKey(value, contentKey.dataKey));
        artifacts.rows.set(contentArtifactId, { id: contentArtifactId, ownerAccountId: 'owner',
            access: 'owner', publicAudience: 'none', encryptionMode: protectedContent ? mode : 'plain',
            dataEncryptionKey: contentKey.mode === 'plain' || !protectedContent ? ARTIFACT_PLAIN_DATA_KEY_MARKER : contentKey.dataEncryptionKey,
            header: encode(header), body: encode({ body: JSON.stringify(content) }),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
    };
    const store = (detail: Detail, protectedContent = true) => storeContent(detail.environment.contentArtifactId,
        { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: detail.content.name, environmentId: detail.environment.id },
        detail.content, protectedContent);
    const storeLink = (contentArtifactId: string, environmentId: string) => storeContent(contentArtifactId,
        { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: environmentId, environmentId }, {});
    template.content.definition = { kind: 'repository', ref: 'main' };
    template.content.previewTemplate!.runtimeTargetLinkId = environment.runtimeTargetLinkId!;
    store(template);
    /** What the Home lists as this pull request's previews. */
    const children: Detail[] = [];
    const serving: unknown[] = [];
    const receipts: ReturnType<typeof createDeploymentReceiptHeaderV1>[] = [];
    const addChild = (id: string, previewProvenance?: Detail['content']['previewProvenance']) => {
        const child = structuredClone(template);
        Object.assign(child.environment, { id, contentArtifactId: `${id}-content`, runtimeTargetLinkId: `${id}-runtime` });
        for (const { targetLink } of child.targetLinks) Object.assign(targetLink, { id: `${id}-runtime`, environmentId: id });
        const { previewTemplate: _previewTemplate, ...content } = child.content;
        child.content = { ...content, ...(previewProvenance ? { previewProvenance } : {}) };
        store(child);
        children.push(child);
    };
    /** The Home's own columns for each listed preview. */
    const listAsPreviews = () => {
        for (const child of children) Object.assign(child.environment, { purpose: 'preview', previewTemplateEnvironmentId: template.environment.id,
            previewRepositoryId: 'github:https://github.com:owner/app', previewPullRequestId: child.content.previewProvenance!.pullRequestId,
            previewTargetLinkId: template.environment.runtimeTargetLinkId });
    };
    const currentness = await createAccountSealCurrentnessFixture(credentials, 'srv_home');
    if (mode === 'e2ee') serveHomeIdentity('srv_home');
    const environmentReads: (string | undefined)[] = [];
    /** What the Home answers to a Create. */
    const created = { environmentId: '', runtimeTargetLinkId: '' };
    vi.spyOn(axios, 'request').mockImplementation(async request => {
        const { pathname, searchParams } = new URL(request.url!);
        if (request.method === 'POST') return { status: 200, data: { ok: true, revision: 1, ...created } };
        if (pathname.endsWith('/environments')) return { status: 200, data: { ok: true, nextCursor: null, coverage: 'complete',
            items: searchParams.has('previewCompanionOfEnvironmentId') ? [] : children.map(child => child.environment),
            ...(serving.length ? { servingDeployments: serving } : {}) } };
        if (pathname.endsWith('/deployments')) return { status: 200, data: { ok: true, nextCursor: null,
            items: receipts.filter(receipt => pathname.includes(`/environments/${receipt.environmentId}/`)) } };
        const { projectSourceId } = template.environment;
        if (pathname.endsWith(`/sources/${projectSourceId}`)) return { status: 200, data: { ok: true, canManage: true,
            source: { id: projectSourceId, revision: 1, name: 'Project', owner: { kind: 'account', accountId: 'owner' }, audience: [],
                createdByAccountId: 'owner', attachments: [], repository: { protocol: 'https',
                    provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
                    repository: { nameWithOwner: 'owner/app', cloneUrl: 'https://github.com/owner/app.git' } } } } };
        if (pathname.endsWith('/deployment-defaults')) return { status: 200,
            data: { ok: true, projectSourceId, sourceRevision: 1, revision: 0, content: null } };
        environmentReads.push(request.url);
        const child = children.find(row => pathname.endsWith(`/environments/${row.environment.id}`));
        if (child) return { status: 200, data: { ok: true, environment: child.environment, targetLinks: child.targetLinks.map(row => row.targetLink) } };
        return { status: 200, data: { ok: true, environment: template.environment, targetLinks: template.targetLinks.map(row => row.targetLink) } };
    });
    vi.spyOn(axios, 'get').mockImplementation(async url => {
        if (url.includes('/v1/account/encryption/currentness')) return { status: 200, data: currentness };
        if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: 'owner' } };
        if (url.includes('/v1/artifacts/')) contentReads.push(url);
        else if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode, updatedAt: 1 } };
        return artifactGet(url);
    });
    const post = vi.mocked(axios.post).getMockImplementation();
    vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => url.includes('/v3/automations/query')
        ? { status: 200, data: { automations: [readSavedTrigger()], nextCursor: null } } : post!(url, body, config));
    const repository = template.content.previewTemplate!.repository;
    const triggerId = AutomationTriggerIdSchema.parse('preview-trigger');
    const evidence = { v: 1 as const, kind: 'pluginEvent' as const,
        eventRef: { pluginId: PLUGIN_MANIFEST.id, localId: GITHUB_MANAGED_PREVIEW_EVENT_LOCAL_ID_V1 },
        sourceSelectorId: AutomationSourceSelectorIdV1Schema.parse('9d5af559-2c82-4c22-b6a0-ecabce38a631'),
        occurrenceId: 'pull-request-77-opened', occurredAt: 1, payload: { pullRequest: { id: '77', number: 17, action: 'opened',
            headSha: 'a'.repeat(40), headRef: 'feature', baseRef: 'main', baseRepository: repository, headRepository: repository,
            author: { id: '19', login: 'alice', kind: 'human' }, authorAssociation: 'internal' } } };
    const runId = '7be4d65c-d3b7-4868-a416-b18d9ee29c1c';
    const claim = async (definitionEnvelope = savedEnvelope, action: 'opened' | 'closed' = 'opened') => {
        const { executor } = createCliActionExecutorHarness({ token, credentials, sessionId: '', mode: 'plain', ctx: null, serverId: 'home',
            serverIdentityId: 'home', serverHttpBaseUrl: 'https://preview.test',
            resolveServerFeaturesSnapshot: async () => ({ status: 'ready', features: FeaturesResponseSchema.parse({
                features: { automations: { enabled: true }, workflows: { enabled: true } } }) }) }, createUnavailableActionTransportDeps());
        const programs: WorkflowBlock[] = [];
        const accepted: WorkflowBlock[] = [];
        const coordinate = createProductionWorkflowRunCoordinator({ token, accountId: 'owner', machineId: 'controller',
            resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo' }),
            resolveAccountEncryption: async () => encryption, isAcceptedAuthorizationCurrent: async () => true,
            execution: { credentials, serverId: 'home',
                machineAdmissionTransport: async () => { throw new Error('No Session effect before acceptance'); },
                resolveExistingSessionConversation: async () => { throw new Error('No conversation effect before acceptance'); },
                detachedRun: { actionExecutor: { execute: async () => { throw new Error('No detached effect before acceptance'); } },
                    buildActionContext: () => ({ surface: 'agent', authority: 'account_automation' }) } },
            resolveMaterializationHost: async () => { throw new Error('The claim must settle before materialization'); },
            storage: createWorkflowRunStorageTestkit({ accountId: 'owner', runId, machineId: 'controller',
                origin: { kind: 'automation', automationId: 'preview-automation' },
                keyCensus: { runId, ownerAccountId: 'owner', access: 'owner', visibleTeamId: null, ownerAccountCurrentness: encryption.witness,
                    encryptionMode: mode, dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [],
                    ...(mode === 'plain' ? {} : { ownerWriteRecipient: { kind: 'other', publicKey: encodeBase64(recipient),
                        bindingFingerprint: computeContentPublicKeyFingerprint(recipient) } }) } }),
            prepareAcceptedWorkspaceTarget: async input => { programs.push(input.definition.blocks[0]!); accepted.push(...input.definition.blocks); return { ok: false, code: 'workspace_unavailable' }; },
            resolveDeploymentPreviewWorkflow: request => resolveDeploymentPreviewWorkflowSourceForHost({ ...request, occurrenceKey: request.runId,
                executor, credentials, serverHttpBaseUrl: 'https://preview.test', contributes: createResolvedContributionRegistry({}),
                readCurrentPullRequest: async ({ event }) => event }),
        });
        const outcome = await coordinate({ runId, attempt: 0, expectedRevision: 0,
            automationId: 'preview-automation', scopeSessionId: null, causeWorkDepth: 0, accountCurrentness: encryption.witness,
            automationCause: { kind: 'trigger', triggerKind: 'pluginEvent', triggerId, triggerRevision: 1, occurredAt: 1,
                occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence }),
                evidence: { eventRef: evidence.eventRef, sourceSelectorId: evidence.sourceSelectorId } },
            automationEvidenceEnvelope: seal('automation_trigger_evidence', { ...evidence,
                payload: { pullRequest: { ...evidence.payload.pullRequest, action } } }), definitionEnvelope });
        return { outcome, programs, accepted };
    };
    const provenance = { v: 1 as const, templateEnvironmentId: environment.id, runtimeTargetLinkId: environment.runtimeTargetLinkId!,
        repository, headRepository: repository, pullRequestId: '77', pullRequestNumber: 17, author: { id: '19', login: 'alice' } };
    /** The daemon preparation of the Create step an accepted preview program carries. */
    const prepareCreate = async (step: WorkflowBlock | undefined) => {
        if (step?.kind !== 'action') throw new Error('Expected the preview Create step');
        const input = DeploymentEnvironmentCreateIntentInputV1Schema.parse(Object.fromEntries(Object.entries(step.input).map(([name, binding]) => {
            if (!binding || typeof binding !== 'object' || !('kind' in binding) || binding.kind !== 'literal') throw new Error('Expected literal Create operands');
            return [name, binding.value];
        })));
        const deps = createDaemonDeploymentActionDeps({ credentials, serverId: 'home', serverHttpBaseUrl: 'https://preview.test', machineId: 'controller',
            resolveRequesterIdentity: async () => ({ kind: 'unknown', reason: 'requester_authority_unavailable' }),
            runtime: { async acquire() { throw new Error('Preparation has no native effect'); } } });
        const context: ActionExecutorContext = { surface: 'cli', authority: 'account_automation',
            runtimeAccountId: 'owner', serverId: 'home', serverIdentityId: 'home', actionCaller: { kind: 'host' },
            machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'controller',
                installationId: 'installation', role: 'manage', encryptionMode: mode }, verifyMachineAdmissionCurrent: async () => true };
        return { input, deps, context, result: await deps.prepareDeploymentEnvironmentCreate({ input, context }) };
    };
    return { readSavedTrigger, listAsPreviews, created, rows: artifacts.rows, children, serving, receipts, storeContent, storeLink, claim, template, environmentReads, contentReads, authored, seal, savedEnvelope, store, addChild, provenance, prepareCreate, writes: artifacts.writes };
}

it.each(['plain', 'e2ee'] as const)('starts the preview an enrollment was saved for (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    const { outcome, programs } = await f.claim();
    expect(f.environmentReads[0]).toContain(`/environments/${f.template.environment.id}?serverId=home`);
    expect(f.contentReads).not.toEqual([]);
    expect(programs, JSON.stringify(outcome)).toEqual([expect.objectContaining({ actionId: 'deployments.environments.create' })]);
});

it('builds nothing when the Home gives the saved Environment to a Team between the claim and Create', async () => {
    const f = await savedPreviewClaim('e2ee');
    const { programs, outcome } = await f.claim();
    expect(programs, JSON.stringify(outcome)).toHaveLength(1);
    f.contentReads.length = 0;
    // Unchanged, the same Create opens the template it was admitted for.
    const unchanged = await f.prepareCreate(programs[0]);
    expect(unchanged.result).not.toMatchObject({ errorCode: 'source_unavailable' });
    expect(f.contentReads).toHaveLength(1);
    f.contentReads.length = 0;
    f.writes.mockClear();
    Object.assign(f.template.environment, { owner: { kind: 'team', teamId: 'team' } });
    const { result, input } = await f.prepareCreate(programs[0]);
    expect(result).toMatchObject({ ok: false, errorCode: 'source_unavailable' });
    expect(f.contentReads).toEqual([]);
    expect(f.writes).not.toHaveBeenCalled();
    expect(input.preview).toMatchObject({ templateOwner: { kind: 'account', accountId: 'owner' } });
});

it.each(['plain', 'e2ee'] as const)('continues a preview only in the Environment made for this pull request (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    const { programs } = await f.claim();
    const { deps, context, result } = await f.prepareCreate(programs[0]);
    if (!('input' in result)) throw new Error(JSON.stringify(result));
    for (const row of f.rows.values()) if (row.dataEncryptionKey !== ARTIFACT_PLAIN_DATA_KEY_MARKER) row.encryptionMode = mode;
    const prepared = DeploymentEnvironmentCreateInputV1Schema.parse(result.input);
    const create = async (environmentId: string) => {
        Object.assign(f.created, { environmentId, runtimeTargetLinkId: `${environmentId}-runtime` });
        try { return await deps.deploymentAction!('deployments.environments.create', prepared, context); }
        catch (error) { return normalizeActionExecutorThrownError(error); }
    };
    // The new Environment, and the first one when an earlier attempt already made it.
    f.addChild(prepared.preparedEnvironmentId!, f.provenance);
    const { contentArtifactId, contentHeaderVersion, contentBodyVersion } = prepared;
    Object.assign(f.children[0]!.environment, { contentArtifactId, contentHeaderVersion, contentBodyVersion });
    f.addChild('first-attempt', f.provenance);
    for (const environmentId of [prepared.preparedEnvironmentId!, 'first-attempt'])
        expect(await create(environmentId)).toMatchObject({ ok: true, environmentId });
    // The Account's own Environment, and its preview of another pull request.
    f.addChild('production');
    f.addChild('other-pull-request', { ...f.provenance, pullRequestId: '78' });
    for (const environmentId of ['production', 'other-pull-request'])
        expect(await create(environmentId)).toMatchObject({ errorCode: 'target_mismatch' });
});

it.each(['account_automation', 'present_user'] as const)('prepares a Deploy only with a target link saved for its own Environment (%s)', async authority => {
    const f = await savedPreviewClaim('e2ee');
    const { deps, context } = await f.prepareCreate((await f.claim()).programs[0]);
    f.addChild('preview', f.provenance);
    const { environment, targetLinks } = f.children[0]!;
    Object.assign(environment, { purpose: 'preview', previewTemplateEnvironmentId: f.template.environment.id,
        previewRepositoryId: 'github:https://github.com:owner/app', previewPullRequestId: '77', previewTargetLinkId: f.template.environment.runtimeTargetLinkId });
    const prepare = async (savedFor: string) => {
        // The Home answers with a link the Account saved itself.
        f.storeLink(targetLinks[0]!.targetLink.contentArtifactId, savedFor);
        return await deps.prepareDeployCandidate({ environmentId: 'preview', sha: 'a'.repeat(40), requestKey: 'deploy',
            context: { ...context, authority } });
    };
    expect(await prepare('production')).toMatchObject({ ok: false, errorCode: 'target_mismatch' });
    // Its own link opens; this Home then names no saved-secret scope, which a later step needs.
    expect(await prepare('preview')).toMatchObject({ ok: false, errorCode: 'secret_scope_requirements_unavailable' });
});

it.each(['plain', 'e2ee'] as const)('starts a preview only from content protected like its Account (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    f.store(f.template, false);
    const { outcome, programs } = await f.claim();
    if (mode === 'plain') return expect(programs).toHaveLength(1);
    expect(outcome).toMatchObject({ state: 'failed', admission: 'refused' });
    expect(programs).toEqual([]);
});

it.each(['plain', 'e2ee'] as const)('updates only the preview whose content names this pull request (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    f.addChild('my-own-environment');
    f.addChild('other-pull-request', { ...f.provenance, pullRequestId: '78' });
    f.addChild('other-template', { ...f.provenance, templateEnvironmentId: 'other-template-environment' });
    f.addChild('other-repository', { ...f.provenance, repository: { ...f.provenance.repository, repository: 'owner/other' } });
    // Without a preview of its own, the pull request gets a new one.
    expect((await f.claim()).programs).toEqual([expect.objectContaining({ actionId: 'deployments.environments.create' })]);
    f.addChild('genuine', f.provenance);
    const { outcome, programs } = await f.claim();
    expect(programs, JSON.stringify(outcome)).toEqual([expect.objectContaining({ actionId: 'deployments.deploy',
        input: expect.objectContaining({ environmentId: { kind: 'literal', value: 'genuine' } }) })]);
});

it('makes a new preview once previews run on another server, and closes both', async () => {
    const f = await savedPreviewClaim('plain');
    f.addChild('on-the-earlier-server', { ...f.provenance, runtimeTargetLinkId: 'earlier-server' });
    expect((await f.claim()).programs).toEqual([expect.objectContaining({ actionId: 'deployments.environments.create' })]);
    f.addChild('on-the-new-server', f.provenance);
    expect((await f.claim()).accepted).toEqual([expect.objectContaining({ actionId: 'deployments.deploy',
        input: expect.objectContaining({ environmentId: { kind: 'literal', value: 'on-the-new-server' } }) })]);
    const { accepted } = await f.claim(f.savedEnvelope, 'closed');
    expect(accepted.flatMap(block => block.kind === 'action' && block.actionId === 'deployments.teardown' ? [block.input.environmentId] : []))
        .toEqual(['on-the-earlier-server', 'on-the-new-server'].map(value => ({ kind: 'literal', value })));
});

it('gives an open preview the plain variables its template has now', async () => {
    const f = await savedPreviewClaim('plain');
    const plain = (name: string, value: string) => ({ purpose: 'variable' as const, name, phase: 'runtime' as const, source: { kind: 'value' as const, value } });
    f.template.content.previewTemplate!.bindingBlueprints = [plain('LOG_LEVEL', 'debug'), plain('SAME', 'same'), plain('ADDED', 'new'),
        plain('DB_HOST', 'template.example'), plain('DB_USER', 'template-user')];
    f.store(f.template);
    f.addChild('genuine', f.provenance);
    const child = f.children[0]!;
    child.content.bindings = [plain('LOG_LEVEL', 'info'), plain('SAME', 'same'), plain('ONLY_HERE', 'kept'), plain('DB_USER', 'made-for-this-database'),
        { ...plain('DB_HOST', ''), source: { kind: 'reference', environmentId: 'genuine-data', export: 'database', via: 'auto', component: 'host' } }];
    child.content.template = { templateRef: { sourceId: 'data', itemId: 'postgres', version: '1', ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, definition: { kind: 'repository', ref: 'main' },
        services: ['database'], data: [{ engine: 'postgres', service: 'database', variables: { username: 'DB_USER', host: 'DB_HOST' } }] };
    f.store(child);
    f.serving.push(createDeploymentReceiptHeaderV1({ id: 'serving', environmentId: 'genuine',
        targetLinkId: child.environment.runtimeTargetLinkId!, requestKey: 'preview-earlier-deploy' }));
    const { accepted, outcome } = await f.claim();
    expect(accepted, JSON.stringify(outcome)).toEqual([
        expect.objectContaining({ actionId: 'deployments.bindings.set', input: expect.objectContaining({
            environmentId: { kind: 'literal', value: 'genuine' }, expectedRevision: { kind: 'literal', value: child.environment.revision },
            set: { kind: 'literal', value: [plain('LOG_LEVEL', 'debug'), plain('ADDED', 'new')] }, remove: { kind: 'literal', value: [] } }) }),
        expect.objectContaining({ actionId: 'deployments.deploy' }),
    ]);
    child.content.bindings = [...child.content.bindings.slice(1), plain('LOG_LEVEL', 'debug'), plain('ADDED', 'new')];
    f.store(child);
    expect((await f.claim()).accepted).toEqual([expect.objectContaining({ actionId: 'deployments.deploy' })]);
});

it.each(['plain', 'e2ee'] as const)('removes only the preview whose content names the closed pull request (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    f.addChild('my-own-environment');
    f.addChild('other-pull-request', { ...f.provenance, pullRequestId: '78' });
    const none = await f.claim(f.savedEnvelope, 'closed');
    expect(none.accepted).toEqual([]);
    expect(none.outcome).toMatchObject({ state: 'failed', reason: 'target_mismatch', admission: 'refused' });
    f.addChild('genuine', f.provenance);
    const { outcome, accepted } = await f.claim(f.savedEnvelope, 'closed');
    expect(accepted.map(block => block.kind === 'action' && [block.actionId, block.input.environmentId]), JSON.stringify(outcome)).toEqual([
        ['deployments.teardown', { kind: 'literal', value: 'genuine' }],
        ['deployments.environments.delete', { kind: 'literal', value: 'genuine' }],
    ]);
});

it('stops watching pull requests when the last preview closes after previews were turned off', async () => {
    const f = await savedPreviewClaim('plain');
    f.addChild('genuine', f.provenance);
    f.listAsPreviews();
    const savedTrigger = f.readSavedTrigger();
    const close = async () => {
        const { accepted, outcome } = await f.claim(f.savedEnvelope, 'closed');
        const last = accepted.at(-1);
        if (last?.kind !== 'action') throw new Error(JSON.stringify(outcome));
        return last;
    };
    const deletes = { actionId: 'deployments.environments.delete' };
    expect(await close(), 'previews are still on').toMatchObject(deletes);
    f.template.content.previewTemplate!.enabled = false;
    f.store(f.template);
    const last = await close();
    expect(last).toMatchObject({ actionId: 'workflow.trigger.update',
        onlyWhen: { conditions: [{ kind: 'exists', value: { producer: { blockId: 'delete-close-1' } } }] }, input: {
        automationId: { kind: 'literal', value: savedTrigger.id }, triggerId: { kind: 'literal', value: savedTrigger.triggers[0]!.id },
        expectedRevision: { kind: 'literal', value: savedTrigger.templateVersion }, patch: { kind: 'literal', value: { enabled: false } } } });
    // The Home write is the boundary: the trigger owner accepts exactly what the last step carries.
    const reconcile = vi.fn(async (_id: string, _request: AutomationDefinitionReconcileRequest) => savedTrigger);
    const unavailable = async (): Promise<never> => { throw new Error('Unexpected Automation storage operation'); };
    await createAccountWorkflowTriggerActions({ automations: { get: async () => savedTrigger, list: unavailable, listDetails: unavailable,
        reconcile, delete: unavailable, create: unavailable }, resolveWorkflow: unavailable, newId: () => crypto.randomUUID(), randomBytes: size => new Uint8Array(size),
        resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
        resolveMaterializer: async () => ({ effects: { resolveTargetAvailability: async () => true,
            readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) } }),
    }).update(WorkflowTriggerUpdateRequestV1Schema.parse(Object.fromEntries(Object.entries(last.input).map(([name, binding]) => [name, readRecord(binding).value]))),
        { surface: 'agent', authority: 'account_automation', sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
            actionCaller: { kind: 'workflowRun', runId: 'close', authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } },
            agentStartContext: { caller: { kind: 'originless', runId: 'close', runDepth: 0 }, baseline: { machineId: 'controller', directory: '~' },
                ledSubtreeSessionIds: [], roles: {}, callerPermissionCeiling: 'default', workDepthLimit: 3, allowLists: { v: 1, allowedRoleIds: null, allowedAgentTargetKeys: null } } });
    expect(reconcile.mock.calls[0]?.[1].triggers).toEqual([expect.objectContaining({ triggerId: savedTrigger.triggers[0]!.id, enabled: false })]);
});

it('keeps watching while another pull request still has a preview', async () => {
    const f = await savedPreviewClaim('plain');
    f.addChild('genuine', f.provenance);
    f.addChild('another-pull-request', { ...f.provenance, pullRequestId: '78' });
    f.listAsPreviews();
    f.template.content.previewTemplate!.enabled = false;
    f.store(f.template);
    const { accepted } = await f.claim(f.savedEnvelope, 'closed');
    expect(accepted.map(block => block.kind === 'action' && block.actionId)).toEqual(['deployments.teardown', 'deployments.environments.delete']);
});

it('removes the database a later push started, although the first Run never started one', async () => {
    const f = await savedPreviewClaim('plain');
    f.addChild('genuine', f.provenance);
    const child = f.children[0]!;
    child.content.template = { templateRef: { sourceId: 'data', itemId: 'postgres', version: '1', ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } },
        definition: { kind: 'repository', ref: 'main' }, services: ['database'], data: [{ engine: 'postgres', service: 'database' }] };
    f.store(child);
    const { content } = createDeploymentReceiptDetailV1();
    const approvedInputBasis = { v: 1, environmentId: 'genuine', environmentRevision: 1, targetLinkId: 'genuine-runtime', targetLinkRevision: 1,
        sourceIntent: content.sourceIntent, manifestFingerprint: 'fingerprint', configInputDigests: [], physicalProjectName: 'preview', toolVersion: '2.0.0',
        services: ['database'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }], bindings: [], images: [] };
    const volumes = (name: string) => [{ machineId: 'machine-a', name, disposition: 'delete' as const, confirmation: name }];
    for (const [id, requestKey, name] of [['app', 'preview-2', 'not-from-the-database'], ['database', 'preview-2-provision-repository', 'preview_pg_data'],
        ['earlier', 'preview-1-provision-repository', 'earlier_pg_data']] as const) {
        const contentArtifactId = `${id}-receipt`;
        f.receipts.push(createDeploymentReceiptHeaderV1({ id, environmentId: 'genuine', targetLinkId: 'genuine-runtime', requestKey, contentArtifactId }));
        f.storeContent(contentArtifactId, { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title: id, environmentId: 'genuine' },
            { ...content, ownServer: { approvedInputBasis, previewCleanup: { machines: ['machine-a'], volumes: volumes(name) } } });
    }
    const { accepted, outcome } = await f.claim(f.savedEnvelope, 'closed');
    expect(accepted[0], JSON.stringify(outcome)).toMatchObject({ actionId: 'deployments.teardown', input: {
        environmentId: { kind: 'literal', value: 'genuine' }, machines: { kind: 'literal', value: ['machine-a'] },
        volumes: { kind: 'literal', value: volumes('preview_pg_data') } } });
});

it.each([
    { name: 'another owner', change: { owner: { kind: 'account' as const, accountId: 'someone-else' } } },
    { name: 'a Team', change: { owner: { kind: 'team' as const, teamId: 'team' } } },
])('does not open a preview Environment the Home now gives to $name', async ({ change }) => {
    const f = await savedPreviewClaim('e2ee');
    Object.assign(f.template.environment, change);
    const { outcome, programs } = await f.claim();
    expect(outcome).toMatchObject({ state: 'failed', reason: 'source_unavailable', admission: 'refused' });
    expect(programs).toEqual([]);
    expect(f.contentReads).toEqual([]);
});

it('does not open another Environment answered for the saved one', async () => {
    const f = await savedPreviewClaim('e2ee');
    f.template.environment.id = 'another-environment';
    const { outcome } = await f.claim();
    expect(outcome).toMatchObject({ state: 'failed', admission: 'refused' });
    expect(f.environmentReads).toHaveLength(1);
    expect(f.contentReads).toEqual([]);
});

it.each(['plain', 'e2ee'] as const)('reads an enrollment saved without its Environment (%s)', async mode => {
    const f = await savedPreviewClaim(mode);
    if (f.authored.target?.kind !== 'inline') throw new Error('Expected the stored placeholder');
    const { outcome, programs } = await f.claim(f.seal('automation_template_payload', AutomationStoredWorkflowDefinitionV2Schema.parse({
        workspace: { directory: '~' }, executionTarget: { kind: 'detached_run' }, inlineDefinition: f.authored.target.definition })));
    if (mode === 'e2ee') {
        expect(programs).toEqual([]);
        expect(outcome).toMatchObject({ state: 'failed', reason: 'workflow_trigger_target_save_required', admission: 'refused' });
        expect(f.environmentReads).toEqual([]);
        return;
    }
    // A plain Account keeps working from the Environment its placeholder names.
    expect(f.environmentReads[0]).toContain(`/environments/${f.template.environment.id}?serverId=home`);
    expect(programs).toEqual([expect.objectContaining({ actionId: 'deployments.environments.create' })]);
});

it('requires explicit review before enabling the GitHub hook even with a saved UI waiver', async () => {
    const f = await fixture();
    try {
        const actionId = 'deployments.environments.update';
        const input = { serverId: 'home', environmentId: f.environment.environment.id, expectedRevision: 3,
            contentArtifactId: f.environment.environment.contentArtifactId, contentHeaderVersion: 1, contentBodyVersion: 1,
            patch: { previewTemplate: f.environment.content.previewTemplate! } };
        const context = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
            serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'owner',
            actionsSettings: setActionApprovalOverride({ settings: normalizeActionsSettingsV1(undefined), actionId,
                surface: 'ui', approvalRequired: false }) } as const;
        const effect = vi.fn(async () => ({ ok: true as const, environmentId: input.environmentId, revision: 4 }));
        const confirm = vi.fn(async () => false);
        const deploymentAction = async (id: string) => id === 'deployments.environments.get'
            ? { ok: true as const, environment: f.environment.environment, targetLinks: [] }
            : effect();
        const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
            prepareHostReviewedChildren: async request => request.actionId === actionId
                ? await f.enrollment.prepare(input, request.context) : null,
            deploymentAction,
            resolveEnvironmentApprovalScope: createDeploymentApprovalScopeResolverV1(deploymentAction),
            presentUserActionConfirmation: confirm,
        });
        const outcome = await executor.execute(actionId, input, context);
        expect(outcome).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
        expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ actionId, preview: expect.objectContaining({
            summary: expect.stringContaining('Happier also receives pull request events from this repository'),
            hostReviewedContent: { previewsUpdate: { projectName: 'field-guide-site', environmentName: f.environment.content.name } },
        }) }));
        expect(effect).not.toHaveBeenCalled();
    } finally { await f.app.close(); }
});

it('retains the purpose account selected before review when the default changes before setup', async () => {
    const f = await fixture();
    try {
        expect(await f.save(true, () => f.selectSetupAccount('replacement-account')))
            .toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        expect(f.calls.find(call => call.actionId === 'action.invoke')?.input)
            .toMatchObject({ input: { credentialRef: { accountId: 'account' } } });
    } finally { await f.app.close(); }
});

it('admits a sole connected account without an existing purpose binding', async () => {
    const f = await fixture();
    try {
        await f.clearSetupAccount();
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        expect(f.calls.find(call => call.actionId === 'action.invoke')?.input)
            .toMatchObject({ input: { repository: 'owner/app', credentialRef: { accountId: 'available-account' } } });
    } finally { await f.app.close(); }
});

it('requires a GitHub connection before saving an enabled preview template', async () => {
    const f = await fixture();
    try {
        await f.clearSetupAccount();
        f.connectedOptions.length = 0;
        f.environment.content.previewTemplate!.enabled = false;
        expect(await f.save(true)).toMatchObject({ ok: false, errorCode: 'connected_account_required' });
        expect(f.environment.content.previewTemplate?.enabled).toBe(false);
        expect(f.calls).toEqual([]);
    } finally { await f.app.close(); }
});

it('requires a choice between multiple connected accounts and binds the exact choice to the review', async () => {
    const f = await fixture();
    try {
        await f.clearSetupAccount();
        const second = { service: GITHUB_CONNECTED_ACCOUNT_SERVICE, accountId: 'second' };
        f.connectedOptions.push({ value: second, label: 'Second account' });
        expect(await f.enrollment.watchOptions(f.environment.content.previewTemplate!, {}))
            .toEqual({ service: GITHUB_CONNECTED_ACCOUNT_SERVICE, options: f.connectedOptions });
        expect(await f.save(true)).toMatchObject({ ok: false, errorCode: 'preview_watcher_account_selection_required' });
        expect(await f.save(true, undefined, { ...second, accountId: 'unlisted' }))
            .toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
        expect(f.calls).toEqual([]);
        expect(await f.save(true, async () => { f.connectedOptions.reverse(); }, second))
            .toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        expect(f.calls.find(call => call.actionId === 'action.invoke')?.input)
            .toMatchObject({ input: { credentialRef: second } });
    } finally { await f.app.close(); }
});

it('enrolls receipt changes into the existing Forge status Action and reuses its exact template trigger', async () => {
    const f = await fixture();
    try {
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        const status = f.saved.find(set => set.triggers.some(trigger => trigger.kind === 'pluginEvent'
            && trigger.eventRef.localId === 'deployment-receipt-changed'));
        expect(status).toBeDefined();
        expect(status?.context?.deploymentPreview).toBeUndefined();
        expect(status?.target).toMatchObject({ kind: 'inline', definition: {
            inputs: [],
            blocks: [{ kind: 'action', actionId: `${PLUGIN_MANIFEST.id}/actions/${GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestPreviewStatus}`, input: {
                templateEnvironmentId: { kind: 'literal', value: f.environment.environment.id },
                environmentId: { kind: 'trigger_event', path: ['environmentId'] },
                deploymentId: { kind: 'trigger_event', path: ['deploymentId'] },
            } }],
        } });
        await f.selectSetupAccount('replacement-account');
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        expect(f.saved).toHaveLength(2);
        expect(status?.target).toMatchObject({ kind: 'inline', definition: { blocks: [{ input: {
            sourceConfig: { kind: 'literal', value: { credentialRef: { accountId: 'replacement-account' } } },
        } }] } });
        f.openPreviews.push(createDeploymentEnvironmentHeaderV1({ id: 'open-preview' }));
        expect(await f.save(false)).toMatchObject({ ok: true, previewEnrollment: { status: 'disabled' } });
        expect(f.saved.every(set => set.enabled)).toBe(true);
    } finally { await f.app.close(); }
});

it('preserves an unrelated multi-action Workflow while refreshing the exact status sibling', async () => {
    const f = await fixture();
    try {
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        const status = f.saved.find(set => set.triggers.some(trigger => trigger.kind === 'pluginEvent'
            && trigger.eventRef.localId === 'deployment-receipt-changed'));
        if (status?.target?.kind !== 'inline') throw new Error('Expected the enrolled status Workflow');
        const first = status.target.definition.blocks[0];
        if (!first) throw new Error('Expected the enrolled status Action');
        const unrelated = WorkflowTriggerSetV1Schema.parse({ ...status,
            automationId: '55555555-5555-4555-8555-555555555555', deploymentEnvironment: undefined, target: { ...status.target,
                definition: { ...status.target.definition, blocks: [first, { ...first, id: 'custom-followup' }] } } });
        const retainedTarget = structuredClone(unrelated.target);
        f.saved.unshift(unrelated);
        await f.selectSetupAccount('replacement-account');
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        expect(f.saved).toHaveLength(3);
        expect(unrelated.target).toEqual(retainedTarget);
        expect(status.target).toMatchObject({ kind: 'inline', definition: { blocks: [{ input: {
            sourceConfig: { kind: 'literal', value: { credentialRef: { accountId: 'replacement-account' } } },
        } }] } });
    } finally { await f.app.close(); }
});

it('saves a preview disable when its display-only Project name cannot be read', async () => {
    const f = await fixture(false, false, true);
    try {
        expect(await f.save(false)).toMatchObject({ ok: true, previewEnrollment: { status: 'disabled' } });
        expect(f.environment.content.previewTemplate?.enabled).toBe(false);
    } finally { await f.app.close(); }
});

it.each([
    { operation: 'deploy', pullRequestState: 'open', domainState: 'active', status: 'ready', targetUrl: 'https://pr-1284.example.test/' },
    { operation: 'deploy', pullRequestState: 'open', status: 'ready', targetUrl: null },
    { operation: 'deploy', pullRequestState: 'open', receiptState: 'running', status: 'pending', targetUrl: null },
    { operation: 'teardown', tombstoned: true, status: 'removed', targetUrl: null },
] as const)('publishes $status from $operation through the enrolled Workflow and native Account reader', async ({ status: publicationStatus, targetUrl, ...options }) => {
    const f = await fixture(false, true);
    const transport = previewStatusTransport(options);
    const execute = transport.context.services.actions.execute;
    const { credentials, rows } = createPlainAccountArtifactHttpBoundary();
    for (const [id, defaults] of [
        ['preview-child-content', createDeploymentEnvironmentDetailV1().content],
        ['preview-teardown-content', createDeploymentReceiptDetailV1().content],
        ['preview-domain-content', {}],
    ] as const) {
        const response = readRecord(await execute('artifact.get', { artifactId: id }));
        const artifact = readRecord(response.artifact);
        const content = { ...defaults, ...readRecord(JSON.parse(String(artifact.body))) };
        rows.set(id, { id, ownerAccountId: 'owner', access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
            dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, header: encodePlainArtifactStoredContent(artifact.header),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(content) }), headerVersion: 1, bodyVersion: 1,
            seq: 1, createdAt: 1, updatedAt: 1 });
    }
    const artifactGet = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async url => {
        if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200,
            data: createAccountEncryptionCurrentnessFixture({ mode: 'plain' }) };
        if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: 'owner' } };
        return artifactGet(url);
    });
    vi.spyOn(axios, 'request').mockImplementation(async request => {
        const path = new URL(request.url!).pathname;
        const serverId = 'srv_preview';
        if (path === '/v1/deployments/receipts/preview-teardown') return { status: 200,
            data: await execute('deployments.receipts.get', { serverId, deploymentId: 'preview-teardown', environmentId: 'preview-child' }) };
        if (path === '/v1/deployments/environments/preview-child') return { status: 200,
            data: await execute('deployments.environments.get', { serverId, environmentId: 'preview-child' }) };
        if (path === '/v1/deployments/environments/preview-child/domains') return { status: 200,
            data: await execute('deployments.domains.list', { serverId, environmentId: 'preview-child' }) };
        throw new Error(`Unexpected native Deployment read: ${path}`);
    });
    const identity = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'srv_preview',
        resolveHostIdentity: async () => ({ machineId: 'preview-controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const native = createDaemonDeploymentActionDeps({ credentials, serverId: 'srv_preview', serverHttpBaseUrl: 'https://preview.test',
        machineId: 'preview-controller', resolveRequesterIdentity: async context => {
            const requester = await identity.resolveActionRequester!(context);
            try { return requester.identity; } finally { await requester.dispose(); }
        }, runtime: { async acquire() { throw new Error('Publication evidence is read-only'); } } });
    const artifactExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...native,
        artifactAction: request => {
            if (request.actionId === 'artifact.get') return (execute as (id: string, input: unknown) => ReturnType<NonNullable<Parameters<typeof createActionExecutor>[0]['artifactAction']>>)('artifact.get', request.input);
            throw new Error(`Unexpected artifact action: ${request.actionId}`);
        } });
    const pluginContext: ActionExecutorContext = { surface: 'plugin', serverId: 'srv_preview', serverIdentityId: 'srv_preview',
        authority: 'account_automation', actionCaller: { kind: 'plugin', pluginId: PLUGIN_MANIFEST.id },
        verifyMachineAdmissionCurrent: async () => true, machineAdmission: {
            actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'preview-controller',
            installationId: 'installation', role: 'manage', encryptionMode: 'plain' } };
    const guardedExecute = (async (actionId: Parameters<typeof artifactExecutor.execute>[0] | Parameters<typeof execute>[0], input: unknown, options?: unknown) => {
        if (actionId !== 'artifact.get' &&
            !(actionId === 'deployments.receipts.get' && readRecord(input).projection === 'previewStatus')) {
            return (execute as (id: unknown, input: unknown, options?: unknown) => Promise<unknown>)(actionId, input, options);
        }
        const result = await artifactExecutor.execute(actionId, input, pluginContext);
        if (!result.ok) throw new PluginError({ code: result.errorCode });
        return result.result;
    }) as typeof execute;
    const plugin = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: { activate, activateAccount },
        services: { ...transport.context.services, actions: { ...transport.context.services.actions, execute: guardedExecute } } });
    try {
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'enrolled' } });
        const status = f.saved.find(set => set.triggers.some(trigger => trigger.kind === 'pluginEvent'
            && trigger.eventRef.localId === 'deployment-receipt-changed'));
        if (status?.target?.kind !== 'inline') throw new Error('The saved receipt source must execute its ordinary inline Workflow');
        const approval = status.context?.actionApprovals?.[0];
        expect(approval?.operation.approvedBy).toEqual({ accountId: 'preview-reviewer' });
        const receipt = status.triggers[0];
        if (!approval || receipt?.kind !== 'pluginEvent') throw new Error('Expected stored receipt consent');
        const event = receipt.eventRef;
        expect(approval.operation.steps).toEqual([{
            actionId: `${PLUGIN_MANIFEST.id}/actions/${GITHUB_TRIAGE_MUTATION_ACTION_IDS_V1.pullRequestPreviewStatus}`,
            input: { v: 1, serverId: 'srv_preview', templateEnvironmentId: 'preview-template', sourceConfig: {
                v: 1, credentialRef: CONFIGURED_ACCOUNT, repository: { v: 1, repositoryId: GITHUB_FIXTURE_REPOSITORY_ID,
                    owner: GITHUB_FIXTURE_OWNER, name: GITHUB_FIXTURE_REPOSITORY, nameWithOwner: REPOSITORY_KEY },
            } },
            binding: { kind: 'trigger_event', references: {
                environmentId: { kind: 'trigger_event', event, path: ['environmentId'] },
                deploymentId: { kind: 'trigger_event', event, path: ['deploymentId'] },
            } },
        }]);
        const definition = status.target.definition;
        const storedOperation = readTriggerApprovedOperationForRun(status.context ?? {}, receipt.id, 'preview-reviewer');
        expect(storedOperation).toEqual(approval.operation);
        expect(readTriggerApprovedOperationForRun(status.context ?? {}, receipt.id, 'other-account'))
            .toBeUndefined();
        const authoring = f.calls.find(call => call.actionId === 'workflow.trigger.add'
            && readRecord(readRecord(call.input).trigger).sourceInstanceId === 'preview-receipts');
        expect(authoring?.input).toMatchObject({ actionApproval: 'automatic' });
        const leaf = definition.blocks[0];
        if (leaf?.kind !== 'action') throw new Error('The receipt Workflow must invoke the registered Forge Action');
        const payload = DeploymentReceiptChangedEventV1Schema.parse({ environmentId: 'preview-child',
            deploymentId: 'preview-teardown', targetLinkId: 'preview-runtime', receiptRevision: 1, observedAt: 1,
            operation: options.operation, state: 'receiptState' in options ? options.receiptState : 'succeeded' });
        const triggerEventValues = sealWorkflowTriggerEventValuesV1([definition], {
            event: DEPLOYMENT_RECEIPT_CHANGED_EVENT_REF_V1, payload,
        });
        const runtime = { inputs: {}, triggerEventValues, resolveResult: async (): Promise<never> => { throw new Error('No prior Workflow result is required'); },
            resolveWorkspace: async (): Promise<never> => { throw new Error('No workspace lookup is required'); } };
        const operand = Object.fromEntries(await Promise.all(Object.entries(leaf.input).map(async ([name, binding]) =>
            [name, await resolveWorkflowActionFieldBinding(binding, runtime)])));
        const action = parseQualifiedPluginActionId(leaf.actionId);
        if (!action || action.pluginId !== PLUGIN_MANIFEST.id) throw new Error('Expected the qualified Forge status Action');
        if (publicationStatus === 'pending') {
            if (!storedOperation || !status.project?.machineId) throw new Error('Expected the retained approval and project');
            const { materialized } = await materializeWorkflowTriggerActionDefinition({
                definition, inputs: {}, project: { ...status.project, machineId: status.project.machineId }, deferTargetAvailability: true,
                materializer: { effects: { readActionContract: f.readActionContract, resolveTargetAvailability: async () => true } },
                async resolveWorkflow() { throw new Error('The saved Workflow is inline'); },
            });
            if (!materialized.ok) throw new Error(materialized.error.code);
            const approvedOperation = bindWorkflowApprovedOperationSteps({ operation: storedOperation,
                steps: [WorkflowApprovedOperationStepV1Schema.parse({ actionId: leaf.actionId, input: operand })],
                materializedLeaves: [...materialized.materializedLeaves] });
            const route = resolveActionApprovalRouting({
                actionId: ACTION_INVOKE_ACTION_ID_V1, profileActionId: formatQualifiedPluginActionId(action),
                spec: getActionSpec(ACTION_INVOKE_ACTION_ID_V1), input: operand, contributedActionWrites: true, defaultConfirmation: true,
                settings: normalizeActionsSettingsV1(undefined), approvedOperation,
                context: { surface: 'agent', actionCaller: { kind: 'workflowRun', runId: 'preview-run',
                    authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: materialized.permissionCeiling } },
                    authority: 'account_automation' },
            });
            expect(route.required).toBe(false);
        }
        expect(await plugin.invokeAction(action.localId, operand)).toMatchObject({ kind: 'applied', publication: {
            environmentId: 'preview-child', status: publicationStatus, targetUrl } });
        const posts = () => transport.requests.filter(request => request.method === 'POST'
            && new URL(request.url).pathname.endsWith(`/statuses/${OBSERVED_HEAD}`));
        expect(posts()).toHaveLength(1);
        await expect(guardedExecute('artifact.get', { artifactId: 'preview-child-content' }))
            .rejects.toMatchObject({ code: 'artifact_kind_internal' });
        await expect(plugin.invokeAction(action.localId, { ...operand, deploymentId: 'unrelated-deployment' }))
            .rejects.toMatchObject({ code: 'preview_context_changed' });
        const row = rows.get('preview-teardown-content')!;
        rows.set('preview-teardown-content', { ...row, bodyVersion: 2 });
        await expect(plugin.invokeAction(action.localId, operand)).rejects.toMatchObject({ code: 'deployment_conflict' });
        expect(posts()).toHaveLength(1);
    } finally { await plugin.dispose(); await f.app.close(); }
});

it('refuses an unavailable watcher through the public Environment update before writing the private patch', async () => {
    const { credentials, rows, writes } = createPlainAccountArtifactHttpBoundary();
    const environment = createDeploymentEnvironmentDetailV1();
    environment.environment.controllerMachineId = 'controller';
    const content = environment.content;
    rows.set(environment.environment.contentArtifactId, { id: environment.environment.contentArtifactId, ownerAccountId: 'owner',
        access: 'owner', publicAudience: 'none', encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        header: encodePlainArtifactStoredContent({ kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: content.name }),
        body: encodePlainArtifactStoredContent({ body: JSON.stringify(content) }), headerVersion: 1, bodyVersion: 1,
        seq: 1, createdAt: 1, updatedAt: 1 });
    const artifactGet = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async url => {
        if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200,
            data: createAccountEncryptionCurrentnessFixture({ mode: 'plain' }) };
        if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: 'owner' } };
        return artifactGet(url);
    });
    const stored: ReturnType<typeof DeploymentEnvironmentUpdateStorageInputV1Schema.parse>[] = [];
    vi.spyOn(axios, 'request').mockImplementation(async request => {
        if (request.method?.toUpperCase() === 'GET') return { status: 200, data: { ok: true,
            environment: environment.environment, targetLinks: environment.targetLinks.map(item => item.targetLink) } };
        stored.push(DeploymentEnvironmentUpdateStorageInputV1Schema.parse(request.data));
        return { status: 200, data: { ok: true, environmentId: environment.environment.id, revision: 2 } };
    });
    const identity = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
        resolveHostIdentity: async () => ({ machineId: 'controller', installationId: 'installation', custodianAccountId: 'owner' }) });
    const deps = createDaemonDeploymentActionDeps({ credentials, serverId: 'home', serverHttpBaseUrl: 'https://preview.test',
        machineId: 'controller', resolveRequesterIdentity: async context => {
            const requester = await identity.resolveActionRequester!(context);
            try { return requester.identity; } finally { await requester.dispose(); }
        }, runtime: { async acquire() { throw new Error('An Environment edit does not acquire a deployment'); } } });
    const actionId = 'deployments.environments.update';
    const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...deps });
    const result = await executor.execute(actionId, { serverId: 'home', environmentId: environment.environment.id,
        expectedRevision: environment.environment.revision, contentArtifactId: environment.environment.contentArtifactId,
        contentHeaderVersion: 1, contentBodyVersion: 1, patch: { previewTemplate: { v: 1, enabled: true, forkPreviews: 'off',
            repository: { kind: 'github', deployment: 'https://github.com', repository: 'owner/app' },
            runtimeTargetLinkId: 'runtime', domain: null, bindingBlueprints: [], data: [] } } }, {
        authority: 'present_user', surface: 'ui', serverId: 'home', serverIdentityId: 'home',
        actionCaller: { kind: 'host' }, interactivePresentation: 'unavailable',
        signal: new AbortController().signal, verifyMachineAdmissionCurrent: async () => true,
        machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'controller', installationId: 'installation',
            role: 'manage', encryptionMode: 'plain' },
        actionsSettings: setActionApprovalOverride({ settings: normalizeActionsSettingsV1(undefined), actionId,
            surface: 'ui', approvalRequired: false }),
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'source_unavailable' });
    expect(writes).not.toHaveBeenCalled();
    expect(stored).toEqual([]);
});

it('keeps the persisted save successful and visibly reports setup credential refusal', async () => {
    const f = await fixture(true);
    try {
        expect(await f.save(true)).toMatchObject({ ok: true, previewEnrollment: { status: 'unavailable', errorCode: 'credential_scope_denied' } });
        expect(f.saved).toHaveLength(0);
    } finally { await f.app.close(); }
});
