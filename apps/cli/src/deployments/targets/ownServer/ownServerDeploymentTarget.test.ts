import { installationRecipientFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { machineSecretGrantTestIssuer } from '@/deployments/secrets/machineSecretGrant.testkit';
import * as secretGrantCrypto from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { beforeEach, afterEach, describe, expect, it, onTestFailed, onTestFinished, vi, type TestContext } from 'vitest';
import { executeOwnServerDatabaseOperationForHost } from './databaseConnection';
import { machineNativeEffectAdmission } from '@/daemon/local/services/launch/machineNativeEffectAdmission';
import { randomBytes } from 'node:crypto';
import { ActionApprovalRequestCreatedResultSchema, type ActionExecutorContext } from '@happier-dev/protocol';
import { signExternalActionApprovalInputV1, computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { projectDeploymentPreparationAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentPreparationAdmissionV1';
import { WorkflowAcceptedSnapshotV1Schema } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { createCliApprovalsArtifactStore } from '@/session/actions/approvals/artifactStore';
import { createWorkflowCoordinator, workflowInvocationKey } from '@/daemon/workflows/coordinator';
import { createCredentialedWorkflowActionAdmissionReader } from '@/daemon/workflows/workflowActionAdmission';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationOccurrenceKeyV1Schema } from '@happier-dev/protocol/automations/automationOccurrenceKeyV1';
import { AUTOMATION_ACTION_INDEX_HTTP_PATH_V1, ActionAutomationIndexV1Schema } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import axios from 'axios';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, decodePlainArtifactStoredContent, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { MachinePublishedMetadataV1Schema } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentListResultV1Schema, DeploymentEnvironmentCreateStorageInputV1Schema, DeploymentActionInputSchemasV1,
    DeploymentEnvironmentCreateResultV1Schema, DeploymentEnvironmentUpdateResultV1Schema, DeploymentBindingsSetResultV1Schema,
    DeploymentTargetLinkInputV1Schema, DeploymentTargetLinkResultV1Schema,
    DeploymentReceiptListResultV1Schema, DeploymentReceiptGetResultV1Schema,
    ProjectDeploymentDefaultsOutputV1Schema } from '@happier-dev/protocol';
import { DeploymentDeployAdmissionInputV1Schema, DeploymentBackupRestoreResultV1Schema,
    DeploymentTeardownNothingDeployedInputV1Schema, DeploymentTeardownResultV1Schema,
    DeploymentEnvironmentAccessInputV1Schema, DeploymentEnvironmentAccessResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentRestoreRecoveryPointV1Schema } from '@happier-dev/deployments/contracts/v1';
import { HomeConnectionDescriptorV1Schema } from '@happier-dev/protocol/auth/accountDirectory';
import { configuration } from '@/configuration';
import { prepareProjectOpenReceiptPersistence } from '@/daemon/actionOperations/projectOpenReceiptPersistence';
import { projectDeploymentTransitionOutcomeUnknownForHost } from '@/deployments/deploymentTransitionResult';
import * as installationStore from '@/daemon/identity/store';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createPlainProjectAccountRefRow, projectAccountRowsReadHttpResponse } from '@/workspaces/projectAccountRows.testkit';
import { createFilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { withdrawActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { readCarrierMutation } from '@/api/artifacts/accountArtifactStore.testkit';
import { logger } from '@/ui/logger';
import { artifactListResponse, artifactReadResponse } from '@/testkit/http/artifactHome';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { buildDeploymentAccountChangeV1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import type { ChangeEntry } from '@happier-dev/protocol/changes';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { acquireRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { PushNotificationClient } from '@/api/pushNotifications';
import * as machineRpc from '@/session/transport/rpc/machineRpc';
import { registerDaemonCommittedServiceHealthDeliveryRpcHandler } from '@/notifications/activity/committedServiceHealthDelivery';
import { AccountNoticeArtifactHeaderV1Schema, CommittedServiceHealthDeliveryRequestV1Schema,
    createHealthCheckSourceInstanceIdV1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/socketRpc';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import type { RpcHandler } from '@/api/rpc/types';
import { createEncryptedTransferChunkEnvelope, TransferSessionStore } from '@happier-dev/transfers/node';
import { registerTransferUploadRpcHandlers } from '@/transfers/rpc/registerTransferUploadRpcHandlers';
import { acquireDeploymentRestoreUpload } from '@/transfers/targets/deploymentRestoreUpload';
import { authorizeMachineRpcRequest } from '@/api/machine/machineRpcAuthorization';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { NotificationChannelRecordV1Schema } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';
import { setActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createOwnServerDeploymentRuntimeForHost, type OwnServerDeploymentRuntimeHostInput } from './ownServerDeploymentHostRuntime';
import { privateServicePublicationBindings } from './privateServicePublication';
import { createPrivateServicePublicationSettlementForHost } from './privateServicePublicationHost';
import { materializeMachineFirewallTransitionV1 } from '@happier-dev/cli-common/machineSetup';
import type { MachineFirewallPrivateWorkloadBindingsV1 } from '@happier-dev/protocol/machines/setup/machineFirewallV1';
import type { MachinePrivateNetworkObservationV1 } from '@happier-dev/protocol/plugins/contributions/accessProviders';
import { createEmptyMachineSetupDesiredV1 } from '@happier-dev/protocol/machines/setup/machineSetupSourcesV1';
import { createOwnServerDockerBoundary } from './ownServerDeployment.testkit';
import { archive, database, snapshot, sourceManifest, volumeTarFixture, installRestoreBoundary } from './nativeRestore.testkit';
import { RESTIC_RUNTIME_V1, runDeploymentBackupV1, prepareDeploymentTemplateInstantiationV1 } from '@happier-dev/deployments';
import { buildCatalogAppTemplateBindings } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { parseNativeComposeSource } from '@/workspaces/projectSetup/nativeComposeSource';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { ActionsSettingsV1Schema, setScopedActionApprovalPreference } from '@happier-dev/protocol/actions/actionSettings';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { createActionSettingsProvider, createSnapshotActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { buildWorkflowActionContext } from '@/daemon/workflows/workflowActionContext';
import { createDaemonApprovalExecutionOriginCurrentness } from '@/daemon/externalActions/daemonExternalActionTargetResolver';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions';
import { ActionOperationAcceptedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionOperationTerminalResultV1 } from '@happier-dev/protocol/actions/operations/v1';
import { createNightlyBackupsWorkflowV1, createRestoreDrillWorkflowV1 } from '@happier-dev/protocol/workflows/builtins/backupExamples';
import { createNativePostgresqlFixture, nativePostgresqlAvailable } from './nativePostgresql.testkit';
import { createMachineServicesRuntime } from '@/daemon/local/services/launch/machineServices';
import { createCliMachineResourceActionDeps } from '@/session/actions/cliActionDeps/machineResources';
import { createCliProjectAdmission } from '@/session/actions/cliActionDeps/projectAdmission';
import { createInMemoryWorkflowCoordinatorStore, createTestWorkflowCoordinator } from '@/daemon/workflows/workflowCoordinator.testkit';
import { createDeploymentRestoreActionForHost } from '../../actions/restore';
import { createDeploymentBackupActionForHost, createDeploymentBackupRecordedHealthForHost } from '../../actions/backups';
import { DeploymentBackupRecordedHealthV1Schema } from '@happier-dev/protocol/projects/readinessV1';
import { buildDeploymentBackupActionInputV1, DeploymentBackupRunResultV1Schema,
    DeploymentBackupInventoryResultV1Schema,
    DEPLOYMENT_BACKUP_ACTION_IDS_V1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { nativeRestic0191 } from '@/daemon/local/services/launch/nativeResticRegistry.testkit';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import type { ProjectManagedServiceHandle } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { connectNativeCaddyNetworks } from '@happier-dev/cli-common/machineSetup';
import { createNativeCaddyRoutes } from '@/machines/reachability/nativeCaddyRoutes';
import { createNativeCaddyStartFirstRoutes } from '@/machines/reachability/nativeCaddyStartFirst';
import type { NativeComposeStartFirstRoutes } from '@/daemon/local/services/launch/nativeComposeLifecycle';
import { materializeCaddyDomainRouteV1, type CaddyDomainRouteInput } from './caddyRouteMaterialization';
import { readOwnServerDeploymentStageLogs } from './stageLog';
import { createOwnServerSourceCustodyReader } from './sourceProvenance';
import { buildOwnServerDeploymentReceipt, isOwnServerBuildReceiptComplete } from './buildReceipt';
import { resolveOwnServerDeploymentEnvironmentInstanceIdForHost, resolveOwnServerDeploymentRootForHost } from './paths';
import { addServerProfile, adoptServerProfileHomeConnectionDescriptor } from '@/server/serverProfiles';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import { createDeploymentReceiptHeaderV1 } from '@happier-dev/protocol/testing/deploymentHeaderFixturesV1';
import { createDeploymentSecretVariableBindingV1, createDeploymentVariableBindingV1 } from '@happier-dev/deployment-protocol/testing/v1';
import { sealMachineSecretGrant } from '../../secrets/machineSecretGrant';
import { createOwnServerDeploymentTargetForHost, type OwnServerDeploymentRequest, type OwnServerDeploymentTargetHostInput, type OwnServerDeploymentReceipt } from './ownServerDeploymentTarget';
import { createStoredPromotionReceiptContentForHost, prepareStoredPromotionCandidate, readStoredPromotionCandidateForHost } from '../../storedPromotionCandidate';
import { DeploymentEnvironmentContentV1Schema } from '@happier-dev/deployments/contracts/v1';
import { DeploymentApprovalReviewV1Schema } from '@happier-dev/protocol/deployments/deploymentReviewV1';
import { readDeploymentReceiptArtifactV1 } from '@happier-dev/deployment-protocol';
import { createDeploymentReceiptArtifactHeaderV1 } from '@happier-dev/deployments';
import { EnvironmentSecretLaunchAdmissionInputV1Schema, EnvironmentSecretLaunchAdmissionResultV1Schema, computeEnvironmentSecretLaunchAdmissionDigestV1 } from '@happier-dev/protocol/deployments/environmentSecretLaunchAdmissionV1';
import { verifyMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { createDaemonDeploymentActionDeps } from '../../createDaemonDeploymentActionDeps';
import { createRegistryHostV1, REGISTRY_ACTION_OUTPUT_SCHEMAS_V1, type RegistrySourceDescriptorV1 } from '@happier-dev/protocol/registries';
import { PromptLibraryCatalogKeyV1Schema, PromptLibraryRowsListResponseV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { createSavedSecretsCliHttpFixture } from '@/cli/actions/adapters/savedSecretsCliHttpFixture';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { resolveWorkflowActionFieldBinding, evaluateWorkflowCondition } from '@/daemon/workflows/input';
import { createOwnServerTeardownForHost } from './teardown';
import { DeploymentTeardownRequestInputV1Schema } from '@happier-dev/protocol/deployments/deploymentTeardownRequestV1';
import { DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { deploymentInProgressStates } from '@happier-dev/protocol/deployments/deploymentStateV1';
import { DeploymentOwnServerContentV1Schema, DeploymentTargetLinkContentV1Schema, DeploymentEnvironmentBackupSetInputV1Schema } from '@happier-dev/deployments/contracts/v1';
import { DeploymentBindingsSetStorageInputV1Schema, DeploymentEnvironmentUpdateStorageInputV1Schema } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import { sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { normalizeStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { OwnServerRestorePreparationForHostSchema } from './restorePreparation';
import type { WorkflowActionLeafV1 } from '@happier-dev/protocol/workflows';
import { WorkflowInvocationListResultV1Schema, WorkflowRunGetResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { prepareWorkflowDeploymentResultCapture } from '@/deployments/targets/workflowDeploymentResult';
import { resolveDeploymentPreviewWorkflowSourceForHost } from '../../previewWorkflowSourceForHost';
import { AutomationEventAdmitDefinitionSelectorV1Schema } from '@happier-dev/protocol/automations/automationEventV1';
import { createWorkflowRunActionOwner } from '@/session/actions/workflowRunActions';
import { createWorkflowRunStorageClient, WORKFLOW_RUN_STORAGE_HTTP_PATH, type WorkflowRunStorageOperation } from '@/daemon/workflows/workflowRunStorageClient';
import { createPlainWorkflowRunKeyCensusFixture, createWorkflowRunStorageTestkit } from '@/daemon/workflows/workflowRunStorage.testkit';
import { WorkflowActionInputSchemasV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { createDaemonDeploymentChildExecutor } from '../../deploymentChild';
import { createAccountArtifactStore, createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { DeploymentChildRpcV1Schema, type MachineServiceRowV1 } from '@happier-dev/protocol';
import { createCliDeploymentActionDeps } from '../../createCliDeploymentActionDeps';
import { prepareRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { encodeRequesterCredentials } from '@/persistence';
import { createDaemonApprovalExecutionAuthorizationPreparer } from '@/daemon/externalActions/approvalExecutionAuthorization';
import { verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeSchema, createDeploymentCandidatePublicationV1, projectDeploymentReadAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol';
import { readDeploymentTargetLinkForHost } from '@/deployments/readTargetLinkForHost';
import type { DeploymentEnvironmentBackupV1 } from '@happier-dev/deployments/contracts/v1';
import { createVaultRepositoryPasswordCustody } from '@/deployments/backups/vaultRepositoryPassword';
import { runningDeploymentDigestForEnvironment } from '@/deployments/secrets/environmentSecretAnchor';
import { environmentSecretMarkFixture, machineSecretGrantTestKeys, readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

let nativeScenarioSettlement: Promise<void> | undefined;

function trackNativeScenario(scenario: string, run: (context: TestContext) => Promise<void>) {
    // Both journeys await their native effects directly, including recovery.
    if (scenario !== 'runtime_failed_logs' && scenario !== 'public_restore') return run;
    return (context: TestContext) => {
        const result = run(context);
        nativeScenarioSettlement = result.then(() => {}, () => {});
        return result;
    };
}

afterEach(async () => {
    // Vitest can report a timeout while the body is still using this fixture's
    // process-wide settings, PATH and HTTP mocks. Let its own teardown finish first.
    const settlement = nativeScenarioSettlement;
    nativeScenarioSettlement = undefined;
    await settlement;
    // Each fixture owns a different checkout, not a mutation of the preceding
    // fixture's same-revision Account row. End that projection's lifetime too.
    withdrawActiveProjectAccountRowsSnapshot();
    vi.restoreAllMocks(); vi.unstubAllEnvs();
});

async function observeNativeAction(runtime: ReturnType<typeof createHostActionOperationRuntime>,
    result: ActionExecuteResult, accountId: string, signal: AbortSignal) {
    const accepted = result.ok ? ActionOperationAcceptedResultSchema.safeParse(result.result) : null;
    if (!accepted?.success) return { result, snapshot: null };
    expect(result).toMatchObject({ ok: true, result: { status: 'accepted', machineId: 'machine-a',
        operationId: accepted.data.operationId } });
    const snapshot = await runtime.runner.waitForTerminal({ accountId, machineId: 'machine-a' },
        accepted.data.operationId, signal);
    if (!snapshot) throw new Error('Expected the admitted native operation snapshot');
    expect(snapshot).toMatchObject({ operationId: accepted.data.operationId, scope: { accountId, machineId: 'machine-a' } });
    return { result: readActionOperationTerminalResultV1(snapshot), snapshot };
}

async function completedNativeAction(runtime: ReturnType<typeof createHostActionOperationRuntime>,
    result: ActionExecuteResult, accountId: string, signal: AbortSignal) {
    const observed = await observeNativeAction(runtime, result, accountId, signal);
    if (!observed.result) throw new Error(`Expected a completed native operation: ${JSON.stringify(observed.snapshot)}`);
    return observed.result;
}

function fixture(state: 'queued' | 'succeeded' | 'outcome_unknown' = 'queued', allowTransitions = false) {
    const environment = createDeploymentEnvironmentDetailV1();
    delete environment.targetLinks[0].targetLink.activeDeploymentId;
    const receipt = createDeploymentReceiptDetailV1();
    receipt.deployment = { ...receipt.deployment, acceptedExecution: { v: 1,
        controller: { machineId: environment.environment.controllerMachineId, installationId: 'installation-a' },
        builder: { machineId: environment.environment.buildMachineId!, installationId: 'installation-a' }} };
    receipt.deployment.state = state;
    if (state === 'queued') receipt.content.machineResults = [];
    let runtimeAcquisitions = 0;
    let transitions = 0;
    let receiptReads = 0;
    // Opened Artifact/storage and installed-daemon acquisition are host boundaries;
    // the actual target admission and settlement logic are never substituted.
    const host: OwnServerDeploymentTargetHostInput = {
        credentials: { token: 'fixture-token', encryption: null }, serverId: 'home', serverHttpBaseUrl: 'http://127.0.0.1', machineId: 'machine-a',
        async readEnvironment() { return environment; }, async readReceipt() { receiptReads++; return receipt; },
        async writeTransition(input) {
            transitions++;
            if (!allowTransitions) throw new Error('Unexpected storage mutation');
            if (input.content.platform) throw new Error('The own-server fixture admits only own-server receipt content');
            receipt.content = input.content;
            receipt.deployment = { ...receipt.deployment, revision: receipt.deployment.revision + 1, state: input.state };
            return { ok: true, environmentId: input.environmentId, revision: environment.environment.revision,
                deploymentId: input.deploymentId, deploymentRevision: receipt.deployment.revision, state: input.state };
        },
        runtime: { async acquire() { runtimeAcquisitions++; throw new Error('Unexpected native acquisition'); } },
    };
    const request: OwnServerDeploymentRequest = { actionId: 'deployments.deploy',
        input: { serverId: 'home', environmentId: environment.environment.id, expectedRevision: environment.environment.revision,
            targetLinkId: receipt.deployment.targetLinkId, expectedTargetLinkRevision: environment.targetLinks[0].targetLink.revision,
            requestKey: 'request-a', contentArtifactId: receipt.deployment.contentArtifactId,
            contentHeaderVersion: receipt.deployment.contentHeaderVersion, contentBodyVersion: receipt.deployment.contentBodyVersion },
        receipt: { ok: true, environmentId: receipt.deployment.environmentId, revision: environment.environment.revision,
            deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state },
        context: { operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } },
    };
    return { target: createOwnServerDeploymentTargetForHost(host), request, environment, receipt,
        effects: () => ({ runtimeAcquisitions, transitions }), receiptReads: () => receiptReads };
}


/** Backup assertions read the configured arm; a `notNeeded` fixture cannot carry a repository prefix. */
function configuredBackupPrefix(backup: DeploymentEnvironmentBackupV1 | undefined): string {
    if (!backup || 'notNeeded' in backup) throw new Error('Expected a configured backup fixture');
    return backup.ownership.prefix;
}
/** The configuration contract carries the mounted destination plugin's occurrence; a fixture without it is broken. */
function requireBackupDestinationOccurrenceId(registry: Readonly<{ readPluginOccurrenceId(pluginId: string): string | null }>): string {
    const occurrenceId = registry.readPluginOccurrenceId('happier.backup.destinations');
    if (!occurrenceId) throw new Error('backup destination plugin occurrence is not mounted');
    return occurrenceId;
}

describe('own-server target at the Action host boundary', () => {
    it('admits backup Actions against the exact serving generation before acquiring native custody', async () => {
        const { target, environment, receipt, effects } = fixture('succeeded');
        const input = { serverId: 'home', environmentId: environment.environment.id,
            machineId: 'machine-a', installationId: 'installation-a', targetLinkId: receipt.deployment.targetLinkId,
            deploymentId: receipt.deployment.id, expectedRevision: environment.environment.revision, configRevision: 1 };
        const context = { operationAcceptance: { operationId: 'backup-run', accept() {} } };
        await expect(target.backup({ actionId: 'deployments.backups.run', input, context }))
            .rejects.toMatchObject({ code: 'deployment_generation_required' });
        environment.targetLinks[0].targetLink.activeDeploymentId = receipt.deployment.id;
        await expect(target.backup({ actionId: 'deployments.backups.run', input: { ...input, installationId: 'foreign' }, context }))
            .rejects.toMatchObject({ code: 'target_mismatch' });
        expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
    });
    it('admits standalone restore at the current own-server generation before native acquisition', async () => {
        const { target, environment, receipt, effects } = fixture('succeeded');
        const input = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
            machineId: 'machine-a', installationId: 'installation-a', targetLinkId: receipt.deployment.targetLinkId,
            deploymentId: receipt.deployment.id, source: { kind: 'repository' as const, snapshotId: 'a'.repeat(64) }, expectedRevision: environment.environment.revision };
        const context = { operationAcceptance: { operationId: 'standalone-restore', accept() {} } };
        await expect(target.restore({ input, context })).rejects.toMatchObject({ code: 'deployment_generation_required' });
        environment.targetLinks[0].targetLink.activeDeploymentId = receipt.deployment.id;
        await expect(target.restore({ input: { ...input, installationId: 'another-installation' }, context }))
            .rejects.toMatchObject({ code: 'target_mismatch' });
        expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
    });
    it('reads the serving revision across an admitted target-link replacement before native review', async () => {
        const { target, request, environment, receipt, effects } = fixture();
        const link = environment.targetLinks[0];
        link.targetLink.predecessorTargetLinkId = 'retained-target';
        link.targetLink.activeDeploymentId = receipt.deployment.id;
        environment.targetLinks.push({ ...structuredClone(link), targetLink: { ...link.targetLink,
            id: 'retained-target', predecessorTargetLinkId: undefined } });
        receipt.deployment.targetLinkId = 'retained-target';
        await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: {} }))
            .rejects.toThrow('Unexpected native acquisition');
        expect(effects()).toEqual({ runtimeAcquisitions: 1, transitions: 0 });
        receipt.deployment.targetLinkId = 'unrelated-target';
        await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: {} }))
            .rejects.toMatchObject({ code: 'target_mismatch' });
        expect(effects()).toEqual({ runtimeAcquisitions: 1, transitions: 0 });
    });
    it('reviews the destination candidate against the captured source image before acquiring native custody', async () => {
        const { target, request, environment, receipt, effects } = fixture('succeeded');
        const document = '{"services":{"app":{"image":"example/receipt-X"}}}';
        receipt.deployment.environmentId = 'source-environment';
        receipt.deployment.id = 'source-receipt';
        receipt.content.sourceIntent = { kind: 'stored', contentRevision: 19, document,
            composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, profiles: [], services: ['app'] };
        environment.content.definition = { ...receipt.content.sourceIntent, document: '{"services":{"app":{"image":"example/old"}}}',
            contentRevision: 3, composeDigest: `sha256:${'c'.repeat(64)}` };
        const candidateEnvironmentContent = prepareStoredPromotionCandidate(receipt, environment);
        if (candidateEnvironmentContent.definition.kind !== 'stored') throw new Error('Expected stored promotion candidate');
        const content = { ...receipt.content, sourceIntent: candidateEnvironmentContent.definition };
        const input = { ...request.input, sourceEnvironmentId: 'source-environment', sourceDeploymentId: 'source-receipt',
            artifact: 'image' as const, destinationContent: { contentArtifactId: 'destination-candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } };
        await expect(target.review({ actionId: 'deployments.promote', input, content, candidateEnvironmentContent, context: {} }))
            .rejects.toThrow('Unexpected native acquisition');
        expect(effects().runtimeAcquisitions).toBe(1);
        const changed = { ...content, images: content.images.map(image => ({ ...image, configDigest: `sha256:${'d'.repeat(64)}` })) };
        await expect(target.review({ actionId: 'deployments.promote', input, content: changed, candidateEnvironmentContent, context: {} }))
            .rejects.toMatchObject({ code: 'target_mismatch' });
        expect(effects()).toEqual({ runtimeAcquisitions: 1, transitions: 0 });
        environment.content.ownServer = { ...environment.content.ownServer!, migration: { service: 'app', argv: ['migrate'] } };
        const migratingCandidate = prepareStoredPromotionCandidate(receipt, environment);
        await expect(target.review({ actionId: 'deployments.promote', input, content,
            candidateEnvironmentContent: migratingCandidate, context: {} })).rejects.toThrow('Unexpected native acquisition');
        expect(effects()).toEqual({ runtimeAcquisitions: 2, transitions: 0 });
    });
    it.each(['repository', 'stored'] as const)('binds %s rollback to the exact selected retained receipt before native custody', async kind => {
        const { target, request, environment, receipt, effects } = fixture();
        if (kind === 'stored') {
            const document = 'services: {app: {image: example/retained}}';
            const definition = { kind: 'stored' as const, document, contentRevision: 1,
                composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, profiles: [], services: ['app'] };
            environment.content.definition = definition;
            receipt.content.sourceIntent = definition;
        }
        // The opened reader returns the current receipt, not the selected retained one.
        await expect(target.review({ actionId: 'deployments.rollback', input: { ...request.input, deploymentId: 'retained-receipt' },
            content: receipt.content, context: {} })).rejects.toMatchObject({ code: 'target_mismatch' });
        expect(effects().runtimeAcquisitions).toBe(0);
    });
    it('binds stored deploy review to the sole Environment definition writer before acquiring native custody', async () => {
        const { target, request, environment, receipt, effects } = fixture();
        const document = 'services: {app: {image: example/app}}';
        const definition = { kind: 'stored' as const, document, contentRevision: 1,
            composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, profiles: [], services: ['app'] };
        receipt.content.sourceIntent = definition;
        await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: {} }))
            .rejects.toMatchObject({ code: 'deployment_conflict' });
        expect(effects().runtimeAcquisitions).toBe(0);
        environment.content.definition = definition;
        await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: {} }))
            .rejects.toThrow('Unexpected native acquisition');
        expect(effects().runtimeAcquisitions).toBe(1);
    });
    for (const { scenario, sourceKind } of [
        ...(['iroh_publication_refused', 'iroh_publication_loopback', 'iroh_publication_host_network', 'private_publication_matching_restore', 'private_publication_refused', 'private_publication_withdrawal_refused', 'private_publication_failed_attempt', 'private_publication_forward_withdrawal', 'private_network_cross_host'] as const)
            .map(scenario => ({ scenario, sourceKind: 'stored' as const })),
        ...(['promote_repository_production', 'promote_repository_production_rebuild', 'promote_archive_custody', 'promote_cleanup_refused', 'promote_build_refused', 'promote_source_demoted', 'promote_destination_demoted', 'admitted_placement_changed', 'adopted_origin', 'adopted_origin_changed', 'adopted_generation_changed', 'adopted_generation_admission_changed', 'adopted_installation_changed', 'adopted_other_environment', 'routing_review', 'review_receipt_scope', 'runtime_reads', 'runtime_failed_logs', 'runtime_health', 'runtime_stage', 'cleanup_without_candidate', 'cleanup_source_failure', 'cleanup_native_candidate', 'transition_provenance_reason', 'transition_log_reason', 'retained_health', 'retained_health_first_deploy', 'retained_health_remote', 'retained_health_denied', 'member_cost', 'member_child_cost', 'member_health', 'member_health_changed', 'member_source_environment', 'joining_current', 'joining_current_successor', 'candidate_first_deploy', 'candidate_start_first', 'candidate_start_first_unknown', 'candidate_start_first_restore', 'candidate_start_first_restore_unknown', 'candidate_start_first_restore_refused', 'candidate_start_first_restore_candidate', 'candidate_start_first_restore_unhealthy', 'candidate_start_first_restore_join_recovery', 'candidate_pending_check_zero', 'candidate_direct_url', 'candidate_backup_required', 'candidate_backup_configured', 'candidate_backup_configured_failure', 'candidate_backup_configured_native_failure', 'candidate_check_nonzero', 'canonical_home_prepare', 'canonical_home_build', 'public_restore', 'standalone_public_restore', 'standalone_public_restore_upload', 'standalone_public_restore_volume_upload', 'standalone_public_restore_volume', 'standalone_public_restore_snapshot_confirmed', 'standalone_public_restore_stale_input', 'public_copy', 'public_restore_drill', 'public_preview_copy', 'public_preview_copy_review', 'public_preview_copy_review_changed_policy', 'public_preview_copy_review_changed_permission', 'public_preview_copy_review_link', 'public_preview_copy_failure', 'public_preview_configure_failure', 'public_preview_companion_copy', 'public_preview_companion_create_failure', 'public_preview_companion_main_deleted', 'public_preview_companion_connect_failure', 'native_preview_cleanup', 'native_preview_cleanup_failure', 'native_preview_cleanup_crash_failure', 'native_preview_cleanup_companion', 'native_preview_cleanup_companion_failure', 'public_backup', 'public_backup_restore', 'public_backup_restore_unverified', 'public_backup_restore_local', 'public_backup_restore_sftp', 'public_backup_retention', 'public_backup_recorded_health', 'public_backup_probe', 'public_backup_inventory_concurrency', 'required_project_secret'] as const).map(scenario => ({ scenario, sourceKind: 'repository' as const })),
        ...(['telemetry_delivery', 'telemetry_own_collector', 'telemetry_no_header'] as const)
            .map(scenario => ({ scenario, sourceKind: 'repository' as const })),
        ...(['stop_first_route_direct', 'stop_first_route_direct_rotated_network_refused', 'stop_first_route_tunnel', 'stop_first_route_network_refused', 'stop_first_route_unknown', 'stop_first_replaces_start_first', 'stop_first_replaces_start_first_network_refused', 'candidate_start_first_network_refused', 'candidate_start_first_rotated', 'candidate_start_first_rotated_network_refused'] as const)
            .map(scenario => ({ scenario, sourceKind: 'repository' as const })),
        ...(['candidate_start_first_restore_before_value', 'candidate_start_first_restore_other_environment', 'candidate_backup_configured_before_value'] as const)
            .map(scenario => ({ scenario, sourceKind: 'repository' as const })),
        { scenario: 'candidate_start_first_fresh_stateful' as const, sourceKind: 'repository' as const },
        { scenario: 'candidate_start_first_review_stateful' as const, sourceKind: 'repository' as const },
        { scenario: 'standalone_public_restore_legacy_vault_over_quota' as const, sourceKind: 'repository' as const },
        { scenario: 'standalone_public_restore_volume_upload_activation_failure' as const, sourceKind: 'repository' as const },
        { scenario: 'standalone_public_restore_volume_upload_activation_failure_superseded' as const, sourceKind: 'repository' as const },
    ]) it.skipIf(scenario === 'public_restore_drill' && !nativePostgresqlAvailable)(
        `native deployment admission, finite execution and retained C1 observation: ${scenario}`, trackNativeScenario(scenario, async ({ task }) => {
        const startedAt = Date.now();
        const telemetry = scenario.startsWith('telemetry_');
        const remoteCollector = scenario === 'telemetry_delivery';
        const collectorReadReceiptIds: string[] = [];
        const deliveredTelemetryHash = createHash('sha256').update('review-secret-value-sentinel').digest('hex');
        const telemetrySettlements: Readonly<{ telemetryMachineId?: string | null; telemetryTokenHash?: string | null }>[] = [];
        // Native pushes and their HTTP work share the composed scenario's
        // integration budget, including setup; no shorter per-wait deadline.
        const waitForNativeRead = (assertion: () => unknown) => vi.waitFor(assertion,
            { timeout: Math.max(0, (task.timeout ?? 0) - (Date.now() - startedAt)) });
        const previewCopyReview = scenario.startsWith('public_preview_copy_review');
        const linkReview = scenario === 'public_preview_copy_review_link';
        const changedPermission = scenario === 'public_preview_copy_review_changed_permission';
        const previewCompanion = previewCopyReview || scenario.startsWith('public_preview_companion_');
        const previewCopy = previewCopyReview || previewCompanion || scenario === 'public_preview_copy' || scenario === 'public_preview_copy_failure'
            || scenario === 'public_preview_configure_failure';
        const publicCopy = scenario === 'public_copy' || scenario === 'public_restore_drill' || previewCopy;
        const uploadedVolume = scenario.startsWith('standalone_public_restore_volume_upload');
        const restoreActivationFailure = scenario.startsWith('standalone_public_restore_volume_upload_activation_failure');
        const restoreSuperseded = scenario === 'standalone_public_restore_volume_upload_activation_failure_superseded';
        const unverifiedBackupRestore = scenario === 'public_backup_restore_unverified';
        const publicBackupRestore = scenario === 'public_backup_restore' || unverifiedBackupRestore;
        const retainedBackupTransport = scenario === 'public_backup_restore_local' ? 'local'
            : scenario === 'public_backup_restore_sftp' ? 'sftp' : undefined;
        const runtimeRead = scenario === 'runtime_reads' || scenario === 'runtime_health' || scenario === 'runtime_failed_logs';
        const exactProductionPromotion = scenario === 'promote_repository_production';
        const rebuildProductionPromotion = scenario === 'promote_repository_production_rebuild';
        const promotionScenario = exactProductionPromotion || rebuildProductionPromotion || scenario === 'promote_source_demoted' || scenario === 'promote_destination_demoted'
            || scenario === 'promote_build_refused' || scenario === 'promote_archive_custody' || scenario === 'promote_cleanup_refused';
        const startFirst = scenario.startsWith('candidate_start_first');
        const firstStateful = scenario === 'candidate_start_first_fresh_stateful';
        const reviewStateful = scenario === 'candidate_start_first_review_stateful';
        const replacesStartFirst = scenario.startsWith('stop_first_replaces_start_first');
        const replaceRoute = replacesStartFirst || scenario.startsWith('stop_first_route');
        const networkRefused = scenario.endsWith('_network_refused');
        const rotatesSecret = scenario.startsWith('candidate_start_first_rotated') || scenario === 'stop_first_route_direct_rotated_network_refused';
        let networkAttempts = 0;
        const storedPrivatePublication = sourceKind === 'stored';
        const migrationBackup = scenario.startsWith('candidate_backup_configured') || scenario.startsWith('public_backup');
        const reverseStartFirst = scenario.startsWith('candidate_start_first_restore');
        const retainedHealth = scenario.startsWith('retained_health');
        const stagePhases: Array<{ phase: string; elapsedMs: number }> = [];
        const phase = (value: string) => { stagePhases.push({ phase: value, elapsedMs: Date.now() - startedAt }); };
        onTestFailed(() => { console.info('Native target phases', { scenario, phases: stagePhases,
            ...(previewCopy && vi.isMockFunction(axios.request) ? { recentHomeRequests: vi.mocked(axios.request).mock.calls.slice(-6)
                .map(([input]) => ({ method: input.method, path: new URL(input.url ?? serverHttpBaseUrl).pathname })) } : {}) }); });
        phase('fixture');
        const root = await mkdtemp(join(tmpdir(), 'happier-deployment-health-'));
        const nativePostgresql = scenario === 'public_restore_drill' ? await createNativePostgresqlFixture(join(root, 'pg')) : undefined;
        if (nativePostgresql) {
            onTestFinished(() => nativePostgresql.close());
            await nativePostgresql.execute("CREATE ROLE happier_ro LOGIN PASSWORD 'private-drill-read-only-password'; GRANT pg_read_all_data TO happier_ro");
            await nativePostgresql.execute('CREATE DATABASE "copied-database"');
            await nativePostgresql.execute('CREATE TABLE recovered_fixture(id bigint); INSERT INTO recovered_fixture VALUES(1)');
        }
        const restoreArchive = nativePostgresql ? execFileSync(join(dirname(nativePostgresql.psqlPath), 'pg_dump'),
            ['--dbname', nativePostgresql.connectionString('postgres'), '--format=custom', '--no-owner', '--no-privileges', '--table=recovered_fixture']) : archive;
        const nativeHttp = { get: axios.get.bind(axios), post: axios.post.bind(axios), request: axios.request.bind(axios) };
        const repository = join(root, 'repository');
        await mkdir(repository);
        const docker = await createOwnServerDockerBoundary(join(root, 'docker'), {
            operatingSystem: previewCompanion || replaceRoute ? 'Ubuntu 24.04.3 LTS' : 'Docker Desktop',
            ...(replaceRoute ? { recreateContainerIds: true } : {}) });
        vi.stubEnv('PATH', `${join(root, 'docker')}${delimiter}${process.env.PATH ?? ''}`);
        const registeredImage = await docker.registerImage('app', 'A');
        const rebuiltImage = rebuildProductionPromotion ? await docker.registerBuildResult('app', 'rebuilt') : null;
        if (rebuildProductionPromotion) await writeFile(join(repository, 'Dockerfile'), 'FROM scratch\n');
        const workerImage = scenario === 'telemetry_delivery' ? await docker.registerImage('worker', 'A') : null;
        const image = scenario === 'joining_current_successor'
            ? { ...registeredImage, registryReference: `registry.example.test/app@${registeredImage.manifestDigest}` } : registeredImage;
        if (scenario === 'joining_current_successor') {
            execFileSync(process.execPath, [docker.executablePath, 'image', 'tag', registeredImage.registryReference!, image.registryReference!]);
        }
        await writeFile(join(repository, 'compose.yaml'), JSON.stringify({ services: { app: { image: image.registryReference,
            ...(exactProductionPromotion || rebuildProductionPromotion ? { build: { context: '.' } } : {}),
            ...(scenario === 'iroh_publication_host_network' ? { network_mode: 'host' } : {}),
            ...(scenario === 'runtime_stage' ? { healthcheck: { test: ['CMD', 'true'] } } : {}),
            privileged: true, restart: 'on-failure', deploy: { replicas: scenario === 'public_restore_drill' ? 1 : 2,
                resources: { limits: { cpus: '1.0', memory: '128M' } } },
            ...(startFirst || replacesStartFirst || scenario.startsWith('joining_current') ? { healthcheck: { test: ['CMD', 'true'] }, stop_grace_period: '17s' } : scenario === 'routing_review' || previewCopy ? {} : {
                volumes: [{ type: 'volume', source: 'shared', target: '/data' }],
                ports: nativePostgresql ? [{ target: 5432, published: String(nativePostgresql.port), protocol: 'tcp', host_ip: '127.0.0.1' }]
                    : [{ target: 3000, published: '3000', protocol: 'tcp', host_ip: scenario === 'iroh_publication_loopback' || scenario === 'iroh_publication_host_network' ? '127.0.0.1' : scenario === 'private_publication_refused' || scenario === 'private_publication_failed_attempt' || scenario === 'private_publication_matching_restore' || scenario === 'private_publication_forward_withdrawal' || scenario === 'runtime_stage' ? '100.81.1.12' : '0.0.0.0' }],
            }),
            ...(firstStateful || reviewStateful ? { volumes: [{ type: 'bind', source: root, target: '/data' }] } : {}),
            environment: { PRIVATE_INPUT: 'sensitive-host-value',
                ...(telemetry ? { OTEL_EXPORTER_OTLP_ENDPOINT: scenario === 'telemetry_own_collector'
                    ? 'https://project-collector.example' : null,
                    ...(scenario !== 'telemetry_no_header' ? { OTEL_EXPORTER_OTLP_HEADERS: null } : {}),
                    ...(scenario === 'telemetry_delivery' ? { OTEL_TRACES_SAMPLER: null, OTEL_TRACES_SAMPLER_ARG: null }
                        : scenario === 'telemetry_no_header' ? { OTEL_TRACES_SAMPLER: 'always_off' } : {}) } : {}),
                ...(previewCopy ? { DATABASE_URL: previewCompanion ? 'postgres://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}'
                    : 'postgres://${DB_USER}:${DB_PASSWORD}@database:5432/${DB_NAME}' }
                    : { DEPLOY_PASSWORD: '${DEPLOY_PASSWORD:?required}' }) } },
                ...(workerImage ? { worker: { image: workerImage.registryReference, environment: { WORKER_MODE: 'private-test-value' } } } : {}),
                ...(previewCopy && !previewCompanion ? { database: { image: 'postgres:17', environment: {
                    POSTGRES_USER: '${DB_USER}', POSTGRES_PASSWORD: '${DB_PASSWORD}', POSTGRES_DB: '${DB_NAME}' },
                    volumes: [{ type: 'volume', source: 'postgres-data', target: '/var/lib/postgresql/data' }] } } : {}),
                ...(scenario.startsWith('native_preview_cleanup') ? { 'later-app': { image: image.registryReference,
                    ports: [{ target: 3000, published: '3000', protocol: 'tcp', host_ip: '127.0.0.1' }] } } : {}) },
            ...(previewCopy && !previewCompanion ? { volumes: { 'postgres-data': {} } } : previewCompanion || replacesStartFirst || scenario === 'routing_review' ? {} : { volumes: { shared: scenario.startsWith('native_preview_cleanup')
                ? {} : { name: 'target-review-shared' } } }) }));
        const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
        if (scenario === 'required_project_secret') {
            await mkdir(join(repository, '.happier'));
            await writeFile(join(repository, '.happier', 'project.json'), JSON.stringify({ version: 1,
                environmentVariables: [{ name: 'UNBOUND_PROJECT_SECRET', kind: 'secret' }] }));
        }
        if (!storedPrivatePublication) {
            git('init', '--quiet'); git('config', 'user.name', 'Deployment Health Fixture');
            git('config', 'user.email', 'health@example.test'); git('add', 'compose.yaml');
            if (rebuildProductionPromotion) git('add', 'Dockerfile');
            if (scenario === 'required_project_secret') git('add', '.happier/project.json');
            git('commit', '--quiet', '-m', 'A');
            if (previewCopy) {
                const base = join(root, 'base.git');
                git('init', '--bare', '--quiet', base);
                git('remote', 'add', 'origin', 'https://github.com/owner/app.git');
                git('config', `url.${pathToFileURL(base).href}.insteadOf`, 'https://github.com/owner/app.git');
                git('push', '--quiet', 'origin', `${git('rev-parse', 'HEAD')}:refs/pull/17/head`);
            }
        }
        let environment = createDeploymentEnvironmentDetailV1();
        const previewEnvironments = new Map<string, typeof environment>();
        if (previewCopy) {
            environment.environment.createdByAccountId = 'account-cli-fixture';
            environment.environment.owner = { kind: 'account', accountId: 'account-cli-fixture' };
        }
        if (scenario.startsWith('joining_current')) environment.content.ownServer!.rollout = 'startFirst';
        if (storedPrivatePublication) {
            const document = await readFile(join(repository, 'compose.yaml'), 'utf8');
            environment.content.definition = { kind: 'stored', document, contentRevision: 1,
                composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, profiles: [], services: ['app'] };
        }
        if (scenario === 'private_publication_refused' || scenario === 'private_publication_failed_attempt' || scenario === 'private_publication_forward_withdrawal') environment.content.ownServer = { rollout: 'recreate', autoRestorePreviousRelease: false,
            serviceExports: [{ key: 'application', service: 'app', containerPort: 3000, scheme: 'http',
                exposure: 'privateNetwork', privateNetwork: 'shop-net' }] };
        if (scenario.startsWith('iroh_publication_')) environment.content.ownServer = { rollout: 'recreate', autoRestorePreviousRelease: false,
            serviceExports: [{ key: 'application', service: 'app', containerPort: 3000, scheme: 'http',
                exposure: 'loopback', transport: { kind: 'iroh' } }] };
        if (scenario.startsWith('native_preview_cleanup')) {
            environment.environment.purpose = scenario.includes('_companion') ? 'standard' : 'preview';
            if (scenario.includes('_companion')) Object.assign(environment.environment, { previewCompanionOfEnvironmentId: 'main-preview' });
            environment.content.ownServer = { rollout: 'recreate', autoRestorePreviousRelease: false,
                serviceExports: [{ key: 'later-app', service: 'later-app', containerPort: 3000, scheme: 'http',
                    exposure: 'loopback', transport: { kind: 'iroh' } },
                { key: 'later-private', service: 'later-app', containerPort: 3000, scheme: 'http',
                    exposure: 'privateNetwork', privateNetwork: 'shop-net' }] };
            environment.content = DeploymentEnvironmentContentV1Schema.parse({ ...environment.content,
                template: { templateRef: { sourceId: 'apps', itemId: 'postgresql', version: '17',
                    ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, services: ['app'],
                    definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                    data: { engine: 'postgres', service: 'app', logicalBackup: { adapter: 'postgres-v1', database: 'DB_NAME' } },
                    volumes: [{ id: 'shared', service: 'app', target: '/data', persistent: true, backup: true, consistency: 'logicalDump' }] } });
        }
        const promotionSource = structuredClone(environment);
        promotionSource.environment.id = 'promotion-source';
        let promotionDestinationContent: typeof environment.content | undefined;
        if (scenario === 'member_health' || scenario === 'member_health_changed') environment.content = DeploymentEnvironmentContentV1Schema.parse({
            ...environment.content, template: { templateRef: { sourceId: 'apps', itemId: 'app', version: '1',
                ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, services: ['app'],
                definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                health: [{ service: 'app', participates: false }] },
        });
        delete environment.targetLinks[0].targetLink.activeDeploymentId;
        if (scenario.startsWith('adopted_')) environment.targetLinks[0].content = { nativeOrigin: {
            projectName: 'preexisting-compose-project',
            dockerEndpoint: scenario === 'adopted_origin_changed' ? 'another-docker-engine' : 's0-docker-engine', workingDirectory: repository,
            capture: { installationId: scenario === 'adopted_installation_changed' ? 'retired-installation' : 'installation-a' },
        } };
        let receipt = createDeploymentReceiptDetailV1();
        let awayDuringFailure = false;
        receipt.deployment = { ...receipt.deployment, state: 'queued', acceptedExecution: { v: 1,
            controller: { machineId: environment.environment.controllerMachineId, installationId: 'installation-a' },
            builder: { machineId: environment.environment.buildMachineId!, installationId: 'installation-a' }} };
        receipt.content.machineResults = [];
        receipt.content.images = workerImage ? [image, workerImage] : [image];
        if (storedPrivatePublication) {
            if (environment.content.definition.kind !== 'stored') throw new Error('Stored fixture required');
            receipt.content.sourceIntent = environment.content.definition;
        } else {
            if (receipt.content.sourceIntent.kind !== 'repository') throw new Error('Repository fixture required');
            receipt.content.sourceIntent.sha = git('rev-parse', 'HEAD');
        }
        let serving = structuredClone(receipt);
        serving.deployment.id = 'serving-release';
        serving.deployment.state = 'succeeded';
        if (serving.content.sourceIntent.kind === 'repository') serving.content.sourceIntent.sha = 'b'.repeat(40);
        if (scenario === 'standalone_public_restore_legacy_vault_over_quota') {
            environment.environment.createdByAccountId = 'c12345678901234567890';
        }
        const accountId = environment.environment.createdByAccountId;
        const sourceContext = { authority: scenario === 'adopted_other_environment' ? 'account_automation' as const : 'present_user' as const,
            machineAdmission: { actorAccountId: accountId, custodianAccountId: accountId, machineId: 'machine-a',
                installationId: 'installation-a', role: 'use' as const, encryptionMode: 'plain' as const },
            verifyMachineAdmissionCurrent: async () => true };
        const sourceIdentityOwner = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
            resolveHostIdentity: async () => ({ custodianAccountId: accountId, machineId: 'machine-a', installationId: 'installation-a' }) });
        const resolveRequesterIdentity: import('@/deployments/readDeploymentSourceIntentForHost').DeploymentSourceRequesterIdentityResolver = async context => {
            const requester = await sourceIdentityOwner.resolveActionRequester!(context);
            try { return requester.identity; } finally { await requester.dispose(); }
        };
        const installationSeed = new Uint8Array(32).fill(7);
        const installationPublicKey = ed25519.getPublicKey(installationSeed);
        const installationXWingPublicKey = (await machineSecretGrantTestKeys(installationSeed)).xWingPublicKey;
        const secretBinding = createDeploymentSecretVariableBindingV1({ name: 'DEPLOY_PASSWORD', phase: 'runtime',
            resourceId: 'review-secret', resourceRevision: 1 });
        environment.content.bindings = [secretBinding];
        if (telemetry) {
            environment.environment.telemetryMachineId = 'collector-machine';
            environment.content.bindings.push({ ...createDeploymentSecretVariableBindingV1({
                name: 'OTEL_EXPORTER_OTLP_HEADERS', phase: 'runtime', resourceId: 'review-secret', resourceRevision: 1,
            }), managedBy: 'telemetry', valueFormat: 'otelAuthorizationHeader' });
        }
        const runningServiceBinding = { purpose: 'variable' as const, phase: 'runtime' as const, name: 'RUNNING_SERVICE_URL',
            grantRef: randomUUID(),
            source: { kind: 'reference' as const, environmentId: environment.environment.id, export: 'application', via: 'auto' as const } };
        if (scenario === 'runtime_stage') {
            environment.content.bindings.push(runningServiceBinding);
            environment.content.ownServer = { ...environment.content.ownServer, rollout: 'recreate', autoRestorePreviousRelease: false,
                serviceExports: [{ key: 'application', service: 'app', containerPort: 3000, scheme: 'http',
                    exposure: 'privateNetwork', privateNetwork: 'application' }] };
        }
        const secretGrant = await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
            installationId: 'installation-a', environmentId: environment.environment.id, resourceId: 'review-secret', resourceRevision: 1 },
            installationXWingPublicKey, content: { kind: 'secret', value: 'review-secret-value-sentinel' } });
        let runtimeGrants = [secretGrant];
        if (telemetry) {
            for (const [name, value] of Object.entries({ OTEL_TRACES_SAMPLER: 'parentbased_traceidratio', OTEL_TRACES_SAMPLER_ARG: '0.25' })) {
                const definition = { kind: 'value' as const, value };
                const grantRef = randomUUID();
                const binding = { purpose: 'variable' as const, phase: 'runtime' as const, grantRef };
                environment.content.bindings.push({ ...createDeploymentVariableBindingV1({
                    name, phase: 'runtime', source: definition, grantRef,
                }), managedBy: 'telemetry' });
                runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'environmentValues',
                    machineId: 'machine-a', installationId: 'installation-a', environmentId: environment.environment.id, binding },
                    installationXWingPublicKey, content: { kind: 'environmentValues', definition, binding: { ...binding, name } } }));
            }
        }
        if (remoteCollector) {
            const definition = { kind: 'deploymentFact' as const, fact: 'telemetryEndpoint' as const };
            const grantRef = randomUUID();
            const binding = { purpose: 'variable' as const, phase: 'runtime' as const, grantRef };
            const name = 'OTEL_EXPORTER_OTLP_ENDPOINT';
            environment.content.bindings.push({ ...createDeploymentVariableBindingV1({
                name, phase: 'runtime', source: definition, grantRef,
            }), managedBy: 'telemetry' });
            runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'environmentValues',
                machineId: 'machine-a', installationId: 'installation-a', environmentId: environment.environment.id, binding },
                installationXWingPublicKey, content: { kind: 'environmentValues', definition, binding: { ...binding, name } } }));
        }
        const previewNativeStates = new Map<string, Readonly<{ receipt: typeof receipt; serving: typeof serving;
            grants: typeof runtimeGrants }>>();
        const previewReceipts = new Map<string, typeof receipt>();
        const copySourceGrants: typeof runtimeGrants = [];
        let copySourceAdmissions = 0;
        if (scenario === 'joining_current_successor') {
            environment.content.bindings.push({ purpose: 'registry', targetLinkId: environment.targetLinks[0].targetLink.id,
                registryOrigin: 'https://registry.example.test', access: 'pushPull',
                source: { kind: 'secret', ref: 'happier:shared-secret:v1:registry', resourceRevision: 1 } });
            runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                installationId: 'installation-a', environmentId: environment.environment.id, resourceId: 'registry', resourceRevision: 1 },
                installationXWingPublicKey, content: { kind: 'secret', value: JSON.stringify({ username: 'deploy', password: 'retained-registry-sentinel' }) } }));
        }
        if (scenario === 'runtime_stage') runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1,
            kind: 'environmentValues', environmentId: environment.environment.id, machineId: 'machine-a', installationId: 'installation-a',
            binding: { purpose: runningServiceBinding.purpose, phase: runningServiceBinding.phase,
                grantRef: runningServiceBinding.grantRef } }, installationXWingPublicKey,
            content: { kind: 'environmentValues', definition: runningServiceBinding.source,
                binding: { purpose: runningServiceBinding.purpose, phase: runningServiceBinding.phase,
                    name: runningServiceBinding.name, grantRef: runningServiceBinding.grantRef } } }));
        const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
        const credentials = { token, encryption: null };
        // Each Home owns its automation index. Do not share a cached refusal between fixtures.
        const serverHttpBaseUrl = `https://${randomUUID()}.deployment-health.test`;
        // Retain coverage of builder refusal in the definition-writing legacy flow.
        environment.environment.protection = scenario === 'promote_build_refused' ? 'nonProduction' : 'production';
        environment.environment.controllerMachineId = scenario === 'retained_health_remote' ? 'other-controller' : 'machine-a';
        if (scenario === 'retained_health_first_deploy') environment.targetLinks[0].targetLink.members[0].state = 'joining';
        if (scenario === 'retained_health_remote') receipt.deployment.acceptedExecution!.controller = {
            machineId: 'other-controller', installationId: 'controller-installation',
        };
        setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}), settingsVersion: 1,
            loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey: resolveAccountSettingsScopeKey(credentials),
            notificationChannelCatalog: { status: 'ready', revision: 1, diagnostics: [], channels: [
                NotificationChannelRecordV1Schema.parse({ v: 1, id: 'deployment-health-push', kind: 'expo_push', topics: { machines: true } }),
            ] } });
        // Native push is the outward system boundary; observation, C1 CAS and
        // the canonical attention/channel dispatcher remain real.
        let forwarding = false;
        let receiverCurrent = true;
        let receiverAdmissionReads = 0;
        let receiverEnvironmentReads = 0;
        const deliveries: string[] = [];
        const sendPush = vi.spyOn(PushNotificationClient.prototype, 'sendToAllDevicesAsync').mockImplementation(async () => {
            deliveries.push(forwarding ? 'controller' : 'target');
            return true;
        });
        const receiver = new RpcHandlerManager({ scopePrefix: 'other-controller', localMachineId: 'other-controller',
            encryptionMode: 'plain', logger: () => {}, authorizeRequest: request => authorizeMachineRpcRequest(request, {
                machineId: 'other-controller', resolveCustodianAccountId: async () => accountId,
                resolveInstallationId: () => 'controller-installation',
                // Current Home access is the network boundary. Machine policy,
                // admission matching, schemas, receiver and dispatcher stay real.
                verifyMachineAdmission: async () => { receiverAdmissionReads++; return receiverCurrent; },
            }) });
        registerDaemonCommittedServiceHealthDeliveryRpcHandler(receiver, {
            target: () => ({ serverId: 'home', machineId: 'other-controller', installationId: 'controller-installation', custodianAccountId: accountId }),
            // Stored credentials and the installed runtime lifetime are OS
            // boundaries; this lends no substitute Environment/notice decisions.
            resolveRuntime: async () => ({ credentials, accountId, serverId: 'home', serverHttpBaseUrl,
                machineId: 'other-controller', isCurrent: async () => receiverCurrent }),
        });
        const invokeReceiver = async (params: unknown, actorAccountId = accountId) => {
            forwarding = true;
            try { return await receiver.handleRequest({ method: `other-controller:${RPC_METHODS.DAEMON_SERVICE_HEALTH_DELIVER}`,
                params, callerAuthority: 'account_automation', machineAdmission: SocketRpcMachineAdmissionContextV1Schema.parse({
                    machineId: 'other-controller', installationId: 'controller-installation', actorAccountId,
                    custodianAccountId: accountId, role: 'manage', encryptionMode: 'plain',
                }) }); } finally { forwarding = false; }
        };
        // Only the actual Machine network hop is substituted: it enters the
        // real registered receiver under authenticated Machine admission.
        const forward = vi.spyOn(machineRpc, 'callExactMachineRpc').mockImplementation(async input => {
            const packet = CommittedServiceHealthDeliveryRequestV1Schema.parse(input.request);
            return invokeReceiver(packet);
        });
        const rows = [createPlainProjectAccountRefRow({ id: 'checkout', serverId: 'home', machineId: 'machine-a',
            rootPath: repository, source: { sourceId: environment.environment.projectSourceId, revision: 1 }, createdAtMs: 1 })];
        const stored = new Map<string, Record<string, unknown>>();
        const previewArtifactStore = previewCopy ? createCredentialedAccountArtifactStore(credentials) : undefined;
        let writes = 0;
        let artifactReads = 0;
        let controllerArtifactReads = 0;
        let artifactReadEffect: (() => void | Promise<void>) | undefined;
        let readAccessRevoked = false;
        let readPageAdmissions = 0;
        let readPageAuthorityChecks = 0;
        let privateEnvironmentBodyReads = 0;
        const deploymentAdmissionRevisions: number[] = [];
        let memberHeaderReads = 0;
        // Only installed-identity, Home HTTP/socket and the Docker executable are
        // substituted. Target review/execution, SCM, service owner and C1 are real.
        const readInstallation = vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue({ version: 1,
            installationId: 'installation-a', createdAt: 1, publicKey: Buffer.from(installationPublicKey).toString('base64url'),
            privateKey: Buffer.concat([installationSeed, installationPublicKey]).toString('base64url') });
        vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity);
        vi.spyOn(axios, 'request').mockImplementation(async httpRequest => {
            if (publicCopy && httpRequest.method?.toUpperCase() === 'GET'
                && new URL(httpRequest.url ?? serverHttpBaseUrl).pathname === `/v1/deployments/environments/${promotionSource.environment.id}`) {
                return readAccessRevoked ? { status: 403, data: { error: 'forbidden' } }
                    : { status: 200, data: DeploymentEnvironmentGetResultV1Schema.parse({ ok: true,
                        environment: structuredClone(promotionSource.environment),
                        secretScope: promotionSource.secretScope,
                        targetLinks: promotionSource.targetLinks.map(({ targetLink }) => structuredClone(targetLink)) }) };
            }
            if (httpRequest.method?.toUpperCase() === 'POST'
                && new URL(httpRequest.url ?? serverHttpBaseUrl).pathname === '/v1/deployments/environments/access') {
                const input = DeploymentEnvironmentAccessInputV1Schema.parse(httpRequest.data);
                return readAccessRevoked ? { status: 403, data: { error: 'forbidden' } }
                    : { status: 200, data: DeploymentEnvironmentAccessResultV1Schema.parse({ ok: true,
                        items: input.environmentIds.filter(id => id === environment.environment.id || id === promotionSource.environment.id)
                            .map(environmentId => ({ environmentId, read: true, deploy: true })) }) };
            }
            if ((scenario === 'routing_review' || scenario === 'public_restore_drill')
                && new URL(httpRequest.url ?? serverHttpBaseUrl).pathname.endsWith('/secret-launch-admission')) {
                const { proof, ...body } = EnvironmentSecretLaunchAdmissionInputV1Schema.parse(httpRequest.data);
                expect(verifyMachineInstallationProof({ proof, publicKey: installationPublicKey,
                    payload: { version: 1, machineId: body.machineId, installationId: body.installationId, accountId,
                        deploymentSecretLaunch: { requestBodyDigest: computeEnvironmentSecretLaunchAdmissionDigestV1(body) } } })).toBe(true);
                if (scenario === 'public_restore_drill') expect(body.materialization).toMatchObject({ kind: 'dataRole', service: 'app' });
                return { status: 200, data: EnvironmentSecretLaunchAdmissionResultV1Schema.parse({ ok: true,
                    grants: runtimeGrants.filter(grant => grant.machineId === body.machineId
                        && grant.installationId === body.installationId && (scenario !== 'public_restore_drill'
                            || grant.kind === 'secret' && grant.resourceId === 'drill-read-only')) }) };
            }
            if (httpRequest.method?.toUpperCase() === 'POST'
                && new URL(httpRequest.url ?? serverHttpBaseUrl).pathname === `/v1/deployments/environments/${environment.environment.id}/deploy`) {
                // Home HTTP is the storage boundary. Mirror its revision CAS;
                // the real carrier must preserve the reviewed expected revision
                // and must not dispatch native work after the conflict.
                const admission = DeploymentDeployAdmissionInputV1Schema.parse(httpRequest.data);
                deploymentAdmissionRevisions.push(admission.expectedRevision);
                return admission.expectedRevision !== environment.environment.revision
                    ? { status: 409, data: { ok: false, error: 'deployment_conflict' } }
                    : { status: 200, data: structuredClone(request.receipt) };
            }
            return httpRequest.method?.toUpperCase() === 'GET'
            && new URL(httpRequest.url ?? serverHttpBaseUrl).pathname.endsWith(`/receipts/${receipt.deployment.id}`)
            ? (memberHeaderReads++, { status: 200, data: { ok: true, deployment: structuredClone(receipt.deployment) } })
            : httpRequest.method?.toUpperCase() === 'GET'
            && httpRequest.url?.includes(`/environments/${environment.environment.id}`)
            ? (readPageAdmissions++, forwarding && receiverEnvironmentReads++, readAccessRevoked) ? { status: 403, data: { error: 'forbidden' } }
                : { status: 200, data: DeploymentEnvironmentGetResultV1Schema.parse({ ok: true, environment: structuredClone(environment.environment),
                    secretScope: environment.secretScope,
                    targetLinks: environment.targetLinks.map(({ targetLink }) => structuredClone(targetLink)) }) }
            : { status: 200, data: { ok: true, canManage: true,
            source: { id: environment.environment.projectSourceId, revision: 1, name: 'Source', audience: [], createdByAccountId: accountId,
                owner: { kind: 'account', accountId },
                repository: { provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
                    repository: { nameWithOwner: 'owner/app', cloneUrl: 'https://github.com/owner/app.git' }, protocol: 'https' } } } };
        });
        let settlementChanges: ChangeEntry[] = [];
        vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
            const location = new URL(url);
            const path = location.pathname;
            if (scenario === 'retained_health_first_deploy' && path === '/v2/changes') {
                const after = Number(location.searchParams.get('after') ?? 0);
                const changes = settlementChanges.filter(change => change.cursor > after);
                return { status: 200, data: { changes, nextCursor: changes.at(-1)?.cursor ?? after } };
            }
            if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
            if (path === '/v1/account/encryption/currentness') return { status: 200, data: createAccountEncryptionCurrentnessFixture({ mode: 'plain' }) };
            if (path === '/v1/account/profile') return { status: 200, data: { id: accountId } };
            if (path === '/v2/account/settings') return { status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
            if (path === '/v1/artifacts') return { status: 200, data: artifactListResponse(url, [...stored.values()]) };
            if (runtimeRead || scenario === 'runtime_stage' || scenario === 'member_child_cost' || promotionScenario || scenario === 'public_backup'
                || scenario === 'public_restore_drill') {
                const id = path.split('/')[3];
                const link = environment.targetLinks.find(item => item.targetLink.contentArtifactId === id);
                const content = id === environment.environment.contentArtifactId ? { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, value: environment.content }
                    : id === receipt.deployment.contentArtifactId ? { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, value: receipt.content }
                        : id === 'promotion-destination' ? { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, value: promotionDestinationContent }
                        : link ? { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, value: link.content } : null;
                if (content && (id === environment.environment.contentArtifactId || link)) privateEnvironmentBodyReads++;
                if (content) return { status: 200, data: { id, ownerAccountId: accountId, access: 'owner', publicAudience: 'none',
                    encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                    header: encodePlainArtifactStoredContent({ kind: content.kind, title: 'Runtime read' }),
                    body: encodePlainArtifactStoredContent({ body: JSON.stringify(content.value) }),
                    headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 } };
            }
            artifactReads++;
            if (forwarding && path.startsWith('/v1/artifacts/')) controllerArtifactReads++;
            const effect = artifactReadEffect;
            artifactReadEffect = undefined;
            await effect?.();
            const row = stored.get(path.split('/')[3]);
            return row ? { status: 200, data: row } : { status: 404, data: { error: 'not_found' } };
        });
        vi.spyOn(axios, 'post').mockImplementation(async (url: string, input: unknown) => {
            if (new URL(url).pathname === '/v3/automations/query') {
                return { status: 200, data: { automations: [], nextCursor: null } };
            }
            if (url.endsWith('/execution-authorization/verify')) {
                readPageAuthorityChecks++;
                return { status: readAccessRevoked ? 403 : 200, data: { ok: !readAccessRevoked } };
            }
            if (new URL(url).pathname === '/v1/artifacts/read') {
                return artifactReadResponse(input, id => { const row = stored.get(id); return row ? { ...row, id } : null; });
            }
            if (url.endsWith('/list') || url.endsWith('/read')) return projectAccountRowsReadHttpResponse(rows, url, input);
            const mutation = readCarrierMutation(input);
            const id = typeof mutation.id === 'string' ? mutation.id : new URL(url).pathname.split('/')[3];
            const prior = stored.get(id);
            const version = Number(prior?.headerVersion ?? 0) + 1;
            stored.set(id, { ...prior, ...mutation, id, ownerAccountId: accountId, access: 'owner', publicAudience: 'none',
                encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                headerVersion: version, bodyVersion: version, seq: 1, createdAt: 1, updatedAt: version });
            writes++;
            return { status: 200, data: { id, success: true, headerVersion: version, bodyVersion: version } };
        });
        const channel = await createRequesterCurrentnessSocketHarness();
        onTestFinished(() => channel.close());
        const previousHome = configuration.happyHomeDir;
        const previousSettingsFile = configuration.settingsFile;
        const mounted = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => createAdmittedPluginRuntimeFixture({ happyHomeDir: root,
            controller: pluginReloadController, runtimeOptions: {
                ...(retainedHealth ? { scopedActionRuntime: { credentials,
                    actionsSettingsProvider: createActionSettingsProvider({ scopeKey: resolveAccountSettingsScopeKey(credentials) }) } } : {}),
                pluginIds: [...(storedPrivatePublication ? [] : ['happier.scm.backend.git']),
                ...(migrationBackup || publicCopy || scenario === 'public_restore' || scenario.startsWith('standalone_public_restore')
                    ? ['happier.backup.destinations'] : [])] } }));
        // Each scenario is a different installed daemon lifetime. Reusing its
        // Home would collide with the preceding committed immutable release.
        Reflect.set(configuration, 'happyHomeDir', root);
        Reflect.set(configuration, 'settingsFile', join(root, 'settings.json'));
        const profile = await addServerProfile({ name: 'home', serverUrl: serverHttpBaseUrl, webappUrl: serverHttpBaseUrl });
        const homeServerIdentityId = 'srv_deployment_health';
        await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: profile.id, observation: 'exact', descriptor: HomeConnectionDescriptorV1Schema.parse({
            v: 1, homeServerIdentityId, canonicalServerUrl: serverHttpBaseUrl, revision: 1,
            endpoints: [{ kind: 'https', url: serverHttpBaseUrl }],
        }) });
        const incumbentServices = new Set(mounted.registry.projectManagedServices.listProjectServices());
        const caller = new AbortController();
        let settleBackupFixture = async () => {};
        onTestFinished(async () => { await settleBackupFixture(); });
        let retainedReads = 0;
        let healthAttachmentExpected = false;
        let environmentReads = 0;
        let memberEnvironmentReads = 0;
        let memberReceiptReads = 0;
        let recoveryCapture: OwnServerDeploymentReceipt | undefined;
        let failedRollback: OwnServerDeploymentReceipt | undefined;
        let earlierReceipt: OwnServerDeploymentReceipt | undefined;
        let retainedPrivateExports: string[] = [];
        let firewallElevationAvailable = true;
        let definitionEditedAfterAdmission = false;
        let transitionWrites = 0;
        const runningComposePhases = new Set<string>();
        let failCandidateImageAcquisition = scenario === 'cleanup_source_failure';
        let migrationBackupActivationCount: number | undefined;
        const routeWrites: number[] = [];
        let unhealthyCandidateConfig: string | undefined;
        let incumbentNativeIds: readonly string[] = [];
        let forwardNativeIds: readonly string[] = [];
        const routeGenerations: Array<Readonly<{ candidate: string; incumbent: string }>> = [];
        let caddyState: Readonly<{ route: CaddyDomainRouteInput; http: unknown; server: {
            routes: unknown[]; errors: { routes: unknown[] };
        } }> | undefined;
        const installFixtureRoute = ([first, ...rest]: readonly string[]) => {
            if (!first) throw new Error('Expected the actual incumbent replicas');
            const route: CaddyDomainRouteInput = { domainId: 'start-first-domain', domain: { hostname: 'start-first.example.test',
                target: { service: 'app', containerPort: 3000 }, healthCheck: { path: '/healthz', expectStatus: 200 } },
                listener: replaceRoute && scenario !== 'stop_first_route_tunnel' ? 'public' : 'privateOrigin',
                upstreams: { kind: 'replicas', containerNames: [first, ...rest] }, privateSourceRanges: [] };
            const material = materializeCaddyDomainRouteV1(route);
            return { route, http: { routes: material.tls ? [material.tls.redirectRoute] : [] },
                server: { routes: [material.route], errors: { routes: material.fallbackRoute ? [material.fallbackRoute] : [] },
                    tls_connection_policies: material.tls ? [material.tls.connectionPolicy] : [] } };
        };
        const host: OwnServerDeploymentTargetHostInput = { credentials, serverId: 'home', serverHttpBaseUrl, machineId: 'machine-a',
            ...(scenario === 'private_publication_refused' || scenario === 'private_publication_withdrawal_refused'
                || scenario === 'private_publication_failed_attempt' || scenario === 'private_publication_matching_restore' || scenario === 'private_publication_forward_withdrawal' || scenario === 'runtime_stage' ? { async settlePrivateWorkloadFirewall(
                ...[_request, input]: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['settlePrivateWorkloadFirewall']>>
            ) {
                // Elevation is the native boundary; real source/render/executor admission stay composed.
                if (!firewallElevationAvailable) throw Object.assign(new Error('Elevation unavailable'), { code: 'private_scope_unenforceable' });
                expect(input.docker.engineId).toBe(input.render.engineId);
                if (scenario === 'private_publication_failed_attempt' || scenario === 'private_publication_matching_restore' || scenario === 'private_publication_forward_withdrawal' || scenario === 'runtime_stage') {
                    const bindings = privateServicePublicationBindings({ environmentId: input.environment.environment.id,
                        exports: input.environment.content?.ownServer?.serviceExports ?? [], services: input.render.review.services,
                        privateNetworks: [{ provider: { kind: 'builtin', id: 'tailscale' },
                            networkIdentity: scenario === 'runtime_stage' ? 'application' : 'shop-net', displayName: null,
                            dnsName: null, magicDnsEnabled: false, addresses: ['100.81.1.12'], state: 'ready',
                            interfaceName: 'tailscale0', sourceRanges: ['100.64.0.0/10'] }] });
                    await writeFile(join(root, 'private-firewall-bindings.json'), JSON.stringify(bindings));
                    retainedPrivateExports = bindings.bindings.map(entry => entry.exposure.requirementId);
                    if (scenario === 'private_publication_matching_restore' && retainedPrivateExports.length)
                        throw Object.assign(new Error('Native reply lost after permit application'), { code: 'outcome_unknown' });
                    return;
                }
                if (scenario === 'private_publication_refused') expect(input.render.review.services[0]?.ports).toContainEqual(expect.objectContaining({
                    target: 3000, published: '3000', bindAddress: '100.81.1.12' }));
                else expect(input.environment.content!.ownServer?.serviceExports ?? []).toEqual([]);
                throw Object.assign(new Error('private_scope_unenforceable'), { code: 'private_scope_unenforceable' });
            } } : {}),
            ...(startFirst || replaceRoute ? { async readStartFirstRoutes() {
                return { async switch(input: Parameters<NativeComposeStartFirstRoutes['switch']>[0]) {
                    const incumbent = input.incumbent;
                    if (incumbent) {
                        incumbentNativeIds = incumbent.services.flatMap(service => service.replicas.map(replica => replica.id));
                        routeGenerations.push({ candidate: input.candidate.projectName, incumbent: incumbent.projectName });
                        if (routeGenerations.length === 1) forwardNativeIds = input.candidate.services.flatMap(service => service.replicas.map(replica => replica.id));
                        caddyState ??= installFixtureRoute(incumbent.services.find(service => service.service === 'app')!.replicas.map(replica => replica.name));
                    }
                    // Docker refuses to connect Caddy to the new version's network, before any route write.
                    if (networkRefused && networkAttempts++ === 0) {
                        const connected = await connectNativeCaddyNetworks({ containerId: 'c'.repeat(64), observedNetworkNames: [],
                            networkNames: input.candidate.services.flatMap(service => service.replicas.flatMap(replica => replica.networks)) },
                            { run: async () => ({ code: 1, stdout: '', stderr: 'network refused' }) });
                        if (connected.status !== 'ready') return { kind: 'unavailable', reason: connected.reason, details: connected.details };
                    }
                    if (!caddyState) throw new Error('Expected a route for the serving replicas');
                    const { route, server, http } = caddyState;
                    const replace = (value: unknown, id: string, next: unknown): boolean => {
                        if (value === null || typeof value !== 'object') return false;
                        for (const [key, child] of Object.entries(value)) {
                            if (child && typeof child === 'object' && '@id' in child && child['@id'] === id) {
                                Reflect.set(value, key, structuredClone(next)); return true;
                            }
                            if (replace(child, id, next)) return true;
                        }
                        return false;
                    };
                    // Only native Caddy HTTP is substituted. Exact material,
                    // incumbent comparison, replica replacement and ACK are real.
                    const routes = createNativeCaddyRoutes({ machineId: 'machine-a', installationId: 'installation-a',
                        privateKey: new Uint8Array(64), async exchange(request) {
                            request.signal?.throwIfAborted();
                            const etag = JSON.stringify(server);
                            if (request.method === 'GET') return { status: 200, etag,
                                value: structuredClone(request.path.endsWith('_http') ? http : request.path === '/config/apps/tls'
                                    ? { certificates: { load_pem: [] }, automation: { policies: [] } } : server) };
                            if (request.method !== 'PATCH' || request.etag !== etag) return { status: 412 };
                            const before = await docker.readInvocations();
                            if (!replaceRoute) expect(before.filter(call => call.args[0] === 'container' && call.args[1] === 'stop')).toHaveLength(routeWrites.length);
                            expect(before.filter(call => call.args.includes('up'))).toHaveLength(2 + routeWrites.length + networkAttempts - Number(networkAttempts > 0));
                            if (!replace(server, decodeURIComponent(request.path.slice('/id/'.length)), request.value)) return { status: 404 };
                            routeWrites.push(before.length);
                            if (scenario === 'candidate_start_first_unknown' || scenario === 'stop_first_route_unknown'
                                || scenario === 'candidate_start_first_restore_unknown' && routeWrites.length === 2)
                                throw new Error('Native Caddy reply lost after write');
                            return { status: 200 };
                        } });
                    const placement = { serverId: 'home', accountId, environmentId: environment.environment.id,
                        targetLinkId: receipt.deployment.targetLinkId, domainId: route.domainId, machineId: 'machine-a',
                        installationId: 'installation-a', actionOperationId: receipt.deployment.actionOperationId,
                        requestId: 'start-first-request', nativeServer: route.listener === 'public' ? 'happier_public' : 'happier_private' };
                    const observed = await routes.readStartFirstLeg({ route, placement });
                    if (observed.kind !== 'ready') throw new Error(`Expected an installed replica proxy: ${JSON.stringify(observed)}`);
                    return createNativeCaddyStartFirstRoutes({ routes, legs: [observed.leg] }).switch(input);
                } };
            } } : {}),
            ...(scenario === 'promote_build_refused' ? { async dispatchBuild() {
                // The remote builder transport refuses; receipt settlement and
                // caller-visible failure projection remain real owners.
                return { ok: false as const, errorCode: 'action_forbidden', error: 'action_forbidden' };
            } } : {}),
            ...(scenario === 'promote_cleanup_refused' ? { async dispatchMember(input) {
                // Receiving daemon transport refuses both activation and cleanup.
                const code = input.phase === 'cleanup' ? 'removal_unproved' : 'target_mismatch';
                return { ok: false as const, errorCode: code, error: code };
            } } : {}),
            async readEnvironmentMetadata({ environmentId }) {
                return structuredClone(previewEnvironments.get(environmentId)?.environment ?? promotionSource.environment);
            },
            async readEnvironment({ environmentId, context }) {
                environmentReads++;
                // Retained C1 observation is an independent live consumer with
                // its own context, not another snapshot in this invocation.
                if (context.operationAcceptance) memberEnvironmentReads++;
                if (healthAttachmentExpected && !context.operationAcceptance) {
                    expect(context.signal?.aborted).toBe(false);
                    expect(context.externalActionExecutionAuthorization).toBeUndefined();
                    expect(context.operationAcceptance).toBeUndefined();
                    retainedReads++;
                    // Withdrawal happens before the independent attachment
                    // read, not after an admitted observer has begun its work.
                    if (scenario === 'retained_health_denied') environment.environment.capabilities.read = false;
                }
                if (scenario === 'adopted_other_environment') {
                    // Home answers this preview's link row with the Account's own content for an adopted Environment.
                    const row = environment.targetLinks[0]!;
                    const { contentArtifactId: artifactId, contentHeaderVersion: headerVersion, contentBodyVersion: bodyVersion } = row.targetLink;
                    const opened = readDeploymentTargetLinkForHost(row.targetLink, { artifactId, revision: { headerVersion, bodyVersion },
                        header: { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: 'Production', environmentId: 'adopted-production' },
                        body: JSON.stringify(row.content), access: 'owner', encryptionMode: 'e2ee', authoredBy: 'account' }, context, environment.environment);
                    if (!opened.ok) throw new Error(opened.error);
                    return structuredClone({ ...environment, targetLinks: [{ ...row, content: opened.content }] });
                }
                return structuredClone(previewEnvironments.get(environmentId) ?? (publicCopy && environmentId === promotionSource.environment.id
                    ? promotionSource : environment));
            },
            async readReceipt({ deploymentId }) { memberReceiptReads++; return structuredClone(previewReceipts.get(deploymentId)
                ?? (deploymentId === serving.deployment.id ? serving : recoveryCapture?.deployment.id === deploymentId ? recoveryCapture : earlierReceipt?.deployment.id === deploymentId ? earlierReceipt : receipt)); },
            readBuildHistory() {
                // Home gives a review its exact receipt reads, never history admission.
                if (scenario === 'review_receipt_scope') throw Object.assign(new Error('Receipt history is not admitted'), { code: 'deployment_access_denied' });
                return (async function* () {
                    yield structuredClone(receipt);
                    if (failedRollback) yield structuredClone(failedRollback);
                    if (recoveryCapture) yield structuredClone(recoveryCapture);
                    yield structuredClone(serving);
                    if (earlierReceipt) yield structuredClone(earlierReceipt);
                })();
            },
            async writeTransition(input) {
                transitionWrites++;
                if (input.deploymentId === 'failed-exit-2') {
                    // The computer was out of reach while the new version failed: Home stopped waiting,
                    // and takes from then on only what the machine did or that the deploy runs again.
                    if (!awayDuringFailure && (input.content.failure || input.content.steps.some(step => step.state === 'failed'))) {
                        awayDuringFailure = true;
                        receipt.deployment = { ...receipt.deployment, state: 'outcome_unknown', revision: receipt.deployment.revision + 1 };
                    }
                    if (input.expectedRevision !== receipt.deployment.revision || receipt.deployment.state === 'outcome_unknown'
                        && input.state !== 'running' && !input.lateNativeEvidence) {
                        return { ok: false, errorCode: 'deployment_conflict', error: 'deployment_conflict' };
                    }
                }
                if (failCandidateImageAcquisition && input.content.ownServer?.sources?.some(source => source.role === 'runtime')) {
                    failCandidateImageAcquisition = false;
                    await docker.setImageInspectionOutput('[]');
                }
                if (telemetry && (input.state === 'succeeded' || input.state === 'running_unverified'))
                    telemetrySettlements.push({ telemetryMachineId: input.telemetryMachineId, telemetryTokenHash: input.telemetryTokenHash });
                // This host port is the persistence boundary. Only its typed
                // failure crosses back through real native stage callbacks.
                if (scenario === 'transition_provenance_reason' && transitionWrites === 1
                    || scenario === 'transition_log_reason' && transitionWrites === 2) {
                    return projectDeploymentTransitionOutcomeUnknownForHost({ response: { status: 503,
                        data: { error: 'database_transaction_conflict_exhausted' } } });
                }
                if (scenario === 'runtime_stage') {
                    const header = createDeploymentReceiptArtifactHeaderV1('Deploy', input.content);
                    for (const step of header.steps ?? []) if (step.state === 'running') runningComposePhases.add(step.id);
                }
                if (scenario === 'runtime_stage' || scenario === 'member_cost' || scenario === 'candidate_pending_check_zero'
                    || migrationBackup)
                    expect(input.expectedRevision, 'phase-index publication must advance the same held receipt CAS')
                        .toBe(receipt.deployment.revision);
                receipt.deployment = { ...receipt.deployment, state: input.state, revision: receipt.deployment.revision + 1 };
                if (migrationBackup && input.content.ownServer?.preMigrationBackup && migrationBackupActivationCount !== undefined) {
                    // Recovery custody must precede starting the candidate.
                    expect((await docker.readInvocations()).filter(call => call.args.includes('up')))
                        .toHaveLength(migrationBackupActivationCount);
                    migrationBackupActivationCount = undefined;
                }
                if (scenario === 'candidate_backup_configured_failure' && input.content.ownServer?.preMigrationBackup) {
                    await docker.setCommandOutcome({ exitCode: 7 });
                }
                // Home persists serialized bytes, not the sender's object.
                // Later boundary mutations must not rewrite its expected CAS.
                if (input.content.platform) throw new Error('The own-server fixture admits only own-server receipt content');
                receipt.content = structuredClone(input.content);
                if (uploadedVolume && input.deploymentId === serving.deployment.id) {
                    Object.assign(serving, structuredClone(receipt));
                }
                if (previewCopy) {
                    // Use the incumbent revision writer, including private provenance.
                    // Only committing its prepared mutation is the Home DB boundary.
                    const id = receipt.deployment.contentArtifactId;
                    const prior = stored.get(id);
                    if (!prior || !previewArtifactStore) throw new Error('An admitted preview receipt needs its prepared Artifact');
                    const resource = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => previewArtifactStore.readForUpdate(id,
                        { signal: input.context.signal, prepareRecipients: false, includeSharedAudience: false }));
                    if (!resource) throw new Error('An admitted preview receipt needs its current Artifact');
                    const prepared = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => resource.prepareJsonUpdate({
                        header: createDeploymentReceiptArtifactHeaderV1(environment.content.name, receipt.content),
                        body: JSON.stringify(receipt.content) }));
                    if (!prepared.ok) throw new Error(JSON.stringify(prepared));
                    await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => prepared.assertCurrent());
                    const headerVersion = receipt.deployment.contentHeaderVersion + 1;
                    const bodyVersion = receipt.deployment.contentBodyVersion + 1;
                    stored.set(id, { ...prior, ...prepared.mutation,
                        headerVersion, bodyVersion });
                    await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => prepared.afterCommit());
                    Object.assign(receipt.deployment, { contentHeaderVersion: headerVersion, contentBodyVersion: bodyVersion });
                    previewReceipts.set(receipt.deployment.id, structuredClone(receipt));
                }
                if (previewCopy && input.state === 'succeeded' && receipt.deployment.operation !== 'teardown')
                    environment.targetLinks[0]!.targetLink.activeDeploymentId = receipt.deployment.id;
                // An independent manager can edit the next desired definition
                // after this finite member invocation admitted its snapshot.
                if (input.content.ownServer?.sources?.length) {
                    if (scenario === 'adopted_generation_admission_changed') await docker.seedComposeGeneration('preexisting-compose-project');
                    if (scenario === 'member_source_environment' && !definitionEditedAfterAdmission) {
                        definitionEditedAfterAdmission = true;
                        const definition = environment.content.definition;
                        if (definition.kind !== 'repository' || !definition.compose) throw new Error('Repository compose fixture required');
                        environment.environment.revision++;
                        environment.content.definition = { ...definition,
                            compose: { ...definition.compose, path: 'changed-compose.yaml' } };
                    }
                }
                if ((runtimeRead || scenario === 'runtime_stage' || scenario === 'retained_health_first_deploy' || previewCopy || uploadedVolume)
                    && receipt.deployment.operation !== 'teardown'
                    && (input.state === 'succeeded' || input.state === 'running_unverified')) {
                    environment.targetLinks[0].targetLink.activeDeploymentId = receipt.deployment.id;
                    if (scenario === 'retained_health_first_deploy') {
                        environment.targetLinks[0].targetLink.members[0].state = 'active';
                        const { id: environmentId, projectSourceId, revision } = environment.environment;
                        // Home publishes the Environment activation and the settled receipt together.
                        settlementChanges = [
                            { ...buildDeploymentAccountChangeV1({ environmentId, projectSourceId, revision }), cursor: 1, changedAt: 1 },
                            { ...buildDeploymentAccountChangeV1({ environmentId, projectSourceId,
                                deploymentId: receipt.deployment.id, revision: receipt.deployment.revision }), cursor: 2, changedAt: 2 },
                        ];
                    }
                }
                return { ok: true, environmentId: input.environmentId,
                revision: environment.environment.revision, deploymentId: input.deploymentId,
                deploymentRevision: receipt.deployment.revision, state: input.state }; },
            ...(remoteCollector ? {
                async readTelemetryCollectorDomain(input) {
                    expect(input).toMatchObject({ collectorMachineId: 'collector-machine', targetLinkId: receipt.deployment.targetLinkId,
                        deployment: { id: receipt.deployment.id, actionOperationId: receipt.deployment.actionOperationId } });
                    collectorReadReceiptIds.push(input.deployment.id);
                    return { kind: 'ready' as const, endpoint: 'http://100.70.0.2:8080' };
                },
            } : {}),
            runtime: createOwnServerDeploymentRuntimeForHost({ credentials, serverId: 'home', serverHttpBaseUrl, machineId: 'machine-a',
                resolveRequesterIdentity,
                async acquirePluginRuntimeRegistryLease() { return mounted.controller.tryAcquireRuntimeRegistry()!; },
                async readEnvironmentSecretLaunchAdmission(input) {
                    if (publicCopy && input.materialization.kind === 'copySourceRead') {
                        expect(input).toMatchObject({ environmentId: promotionSource.environment.id,
                            targetLinkId: promotionSource.targetLinks[0].targetLink.id,
                            materialization: { kind: 'copySourceRead', deploymentId: recoveryCapture!.deployment.id,
                                actionOperationId: recoveryCapture!.deployment.actionOperationId } });
                        copySourceAdmissions++;
                        return { grants: copySourceGrants, async assertCurrent() {} };
                    }
                    if ((scenario === 'public_restore' || scenario.startsWith('standalone_public_restore'))
                        && input.materialization.kind === 'deployment') {
                        const deploymentId = input.materialization.deploymentId;
                        const materialized = [receipt, serving, recoveryCapture].find(candidate => candidate?.deployment.id === deploymentId);
                        expect(input.actionOperationId ?? input.context.operationAcceptance?.operationId)
                            .toBe(materialized?.deployment.actionOperationId);
                    }
                    return { grants: publicCopy && input.environmentId === promotionSource.environment.id
                        ? copySourceGrants : runtimeGrants, async assertCurrent() {} };
                } }),
        };
        let nativeInventoryReads = 0;
        let runtimeAcquisitions = 0;
        let readAcquiredHealthAlertSource: Awaited<ReturnType<typeof host.runtime.acquire>>['readHealthAlertSource'];
        // Measurement forwards every operation into the real owner. Its public
        // object is frozen, so a spy cannot be installed on that object itself.
        const measuredHost: OwnServerDeploymentTargetHostInput = { ...host, runtime: {
            async acquire(request, admission) {
                runtimeAcquisitions++;
                const runtime = await host.runtime.acquire(request, admission);
                if (retainedHealth) readAcquiredHealthAlertSource = runtime.readHealthAlertSource;
                function listProjectServices(): readonly ProjectManagedServiceHandle[];
                function listProjectServices(options: Readonly<{ requireComplete: true; workspaceRoot?: string }>): Promise<readonly ProjectManagedServiceHandle[]>;
                function listProjectServices(options?: Readonly<{ requireComplete: true; workspaceRoot?: string }>) {
                    nativeInventoryReads++;
                    return options ? runtime.projectManagedServices.listProjectServices(options)
                        : runtime.projectManagedServices.listProjectServices();
                }
                return { ...runtime, projectManagedServices: { ...runtime.projectManagedServices, listProjectServices } };
            },
        } };
        const memberFailures: string[] = [];
        /** A save starts the value while an older deployment, which has no mark, is running. */
        const startSecretValue = () => {
            const value = 'A'.repeat(43);
            environment.content.secretAnchor = { value, runningDeployment: runningDeploymentDigestForEnvironment(serving.content) };
            receipt.content.secretMark = environmentSecretMarkFixture(value, 'deployment');
        };
        const target: ReturnType<typeof createOwnServerDeploymentTargetForHost> = createOwnServerDeploymentTargetForHost({
            ...measuredHost,
            // Same-Machine transport forwards into the incumbent builder. Its
            // native images, archive custody and receipt transitions stay real.
            ...(previewCopy || rebuildProductionPromotion ? { dispatchBuild: input => buildOwnServerDeploymentReceipt(measuredHost, input) } : {}),
            ...(scenario === 'canonical_home_build' || exactProductionPromotion || rebuildProductionPromotion ? { reviewMember: input => target.reviewMember(input) } : {}),
            // Observe the member transport boundary while forwarding into the
            // real executor, so aggregate failure cannot hide its native cause.
            ...(runtimeRead || telemetry ? { dispatchMember: async (input: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['dispatchMember']>>[0]) => {
                const result = await target.executeMember(input);
                if (!result.ok) memberFailures.push(result.errorCode);
                return result;
            } } : {}),
        });
        let request: OwnServerDeploymentRequest = { actionId: 'deployments.deploy',
            input: { serverId: 'home', environmentId: environment.environment.id, expectedRevision: environment.environment.revision,
                targetLinkId: receipt.deployment.targetLinkId, expectedTargetLinkRevision: environment.targetLinks[0].targetLink.revision,
                requestKey: 'request-a', contentArtifactId: receipt.deployment.contentArtifactId,
                contentHeaderVersion: receipt.deployment.contentHeaderVersion, contentBodyVersion: receipt.deployment.contentBodyVersion },
            receipt: { ok: true, environmentId: receipt.deployment.environmentId, revision: environment.environment.revision,
                deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state: 'queued' },
            context: { ...sourceContext, signal: caller.signal, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } },
        };
        const currentness = acquireRequesterAccountEncryptionCurrentness({ accountId, token, serverBaseUrl: serverHttpBaseUrl });
        try {
            if (scenario === 'private_network_cross_host') {
                const producerAddress = '100.81.1.12';
                const networkIdentity = 'db-qa-tailnet';
                const sourceSnapshot = structuredClone(environment);
                const sourceReceipts = new Map<string, OwnServerDeploymentReceipt>();
                const consumerReceipts = new Map<string, OwnServerDeploymentReceipt>();
                const sourceInstallation = readInstallation();
                if (!sourceInstallation) throw new Error('Expected the producer installation');
                const consumerKeys = await machineSecretGrantTestKeys();
                const consumerInstallation = { ...sourceInstallation, installationId: 'installation-b',
                    publicKey: Buffer.from(consumerKeys.publicKey).toString('base64url'),
                    privateKey: Buffer.concat([consumerKeys.seed, consumerKeys.publicKey]).toString('base64url') };
                const readMachine = async (machineId: string) => {
                    expect(['machine-a', 'machine-b']).toContain(machineId);
                    const producer = machineId === 'machine-a';
                    const network: MachinePrivateNetworkObservationV1 = { provider: { kind: 'builtin', id: 'tailscale' },
                        networkIdentity, displayName: null, dnsName: null, magicDnsEnabled: false,
                        addresses: [producer ? producerAddress : '100.81.1.13'], state: 'ready',
                        interfaceName: 'tailscale0', sourceRanges: ['100.64.0.0/10'] };
                    return { id: machineId, active: true, activeAt: 1, encryptionMode: 'plain' as const,
                        metadata: null, metadataVersion: 1, daemonStateVersion: 1,
                        installationId: producer ? sourceInstallation.installationId : consumerInstallation.installationId,
                        daemonState: { status: 'running', reachability: { revision: 1, management: { daemon: 'ready' as const, publicSsh: 'closed' as const,
                            providers: [] }, ingress: [], privateNetworks: [network] } } };
                };
                let nativeWorkloads: MachineFirewallPrivateWorkloadBindingsV1[] = [];
                let nativeRules = '';
                const producerFirewall = createPrivateServicePublicationSettlementForHost({ ...host, readMachine,
                    captureNativeSetup: () => ({
                        async readDesired() { return { status: 'ready', source: 'default', policy: createEmptyMachineSetupDesiredV1(), metadataVersion: 1 }; },
                        elevation: {
                            async readPolicy() { throw new Error('Fixture records the native setup boundary directly'); },
                            async observe() { throw new Error('Fixture records the native setup boundary directly'); },
                        },
                        async settlePrivateWorkloadFirewall({ privateWorkloadBindings }) {
                            // Return nft/OS observations at the native setup boundary and lower the
                            // exact deployment binding through the production retained-SSH planner.
                            const planned = materializeMachineFirewallTransitionV1({ v: 1, kind: 'preserveSsh',
                                publicSsh: { kind: 'closed' }, caddy: {}, privateWorkloadBindings },
                            { status: 'available', ownedTable: nativeRules ? 'present' : 'absent', externalInterfaces: ['eth0'],
                                privateInterfaces: [{ providerId: 'tailscale', networkIdentity,
                                    hostAddress: producerAddress, interfaceName: 'tailscale0' }],
                                retainedSshEndpoints: [], privateWorkloadBindings: nativeWorkloads });
                            if (planned.status !== 'ready') throw new Error(planned.reason);
                            nativeRules = planned.steps[1].rules;
                            nativeWorkloads = planned.steps[1].exposures?.length ? [structuredClone(privateWorkloadBindings)] : [];
                        },
                    }),
                });
                const initial = structuredClone(receipt);
                const appEnvironment = createDeploymentEnvironmentDetailV1();
                appEnvironment.environment = { ...appEnvironment.environment, id: 'consumer-app',
                    controllerMachineId: 'machine-b', buildMachineId: 'machine-b', runtimeTargetLinkId: 'consumer-link' };
                const appLink = appEnvironment.targetLinks[0].targetLink;
                Object.assign(appLink, { id: 'consumer-link', environmentId: appEnvironment.environment.id, machines: ['machine-b'],
                    members: [{ machineId: 'machine-b', installationId: consumerInstallation.installationId, state: 'active' }] });
                delete appLink.activeDeploymentId;
                const reference = { kind: 'reference', environmentId: sourceSnapshot.environment.id, export: 'database',
                    via: 'privateNetwork' } as const;
                const binding = { purpose: 'variable', phase: 'runtime', name: 'DATABASE_URL', grantRef: randomUUID() } as const;
                appEnvironment.content.bindings = [{ ...binding, source: reference }];
                const grant = await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1,
                    kind: 'environmentValues', environmentId: appEnvironment.environment.id, machineId: 'machine-b',
                    installationId: consumerInstallation.installationId,
                    binding: { purpose: binding.purpose, phase: binding.phase, grantRef: binding.grantRef },
                }, installationXWingPublicKey: consumerKeys.xWingPublicKey, content: {
                    kind: 'environmentValues', definition: reference, binding,
                } });
                const appImage = await docker.registerImage('consumer', 'A');
                const producerImage = await docker.registerImage('database', 'A');
                const definition = (services: Record<string, unknown>, contentRevision: number) => {
                    const document = JSON.stringify({ services });
                    return { kind: 'stored' as const, document, contentRevision, profiles: [], services: Object.keys(services),
                        composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}` };
                };
                const appDefinition = definition({ consumer: { image: appImage.registryReference,
                    environment: { DATABASE_URL: '${DATABASE_URL:?required}' }, healthcheck: { test: ['CMD', 'true'] } } }, 1);
                sourceSnapshot.content.ownServer = { rollout: 'recreate', autoRestorePreviousRelease: false,
                    serviceExports: [{ key: 'database', service: 'database', scheme: 'postgres', containerPort: 5432,
                        exposure: 'privateNetwork', privateNetwork: networkIdentity }] };
                sourceSnapshot.content.bindings = [];
                const makeTarget = (machineId: string, receipts: Map<string, OwnServerDeploymentReceipt>) => {
                    const targetHost = { credentials, serverId: 'home', serverHttpBaseUrl, machineId, readMachine };
                    return createOwnServerDeploymentTargetForHost({
                        ...targetHost,
                        ...(machineId === 'machine-a' ? { settlePrivateWorkloadFirewall: producerFirewall } : {}),
                        runtime: createOwnServerDeploymentRuntimeForHost({ ...targetHost, resolveRequesterIdentity,
                            async acquirePluginRuntimeRegistryLease() { return mounted.controller.tryAcquireRuntimeRegistry()!; },
                            async readEnvironmentSecretLaunchAdmission({ environmentId }) {
                                return { grants: environmentId === appEnvironment.environment.id ? [grant] : [], async assertCurrent() {} };
                            },
                        }),
                        async readEnvironment({ environmentId }) {
                            if (environmentId === sourceSnapshot.environment.id) return structuredClone(sourceSnapshot);
                            expect(environmentId).toBe(appEnvironment.environment.id);
                            return structuredClone(appEnvironment);
                        },
                        async readReceipt({ deploymentId }) {
                            const result = receipts.get(deploymentId);
                            if (!result) throw new Error(`Unknown fixture receipt ${deploymentId}`);
                            return structuredClone(result);
                        },
                        async *readBuildHistory() { for (const result of receipts.values()) yield structuredClone(result); },
                        async writeTransition(transition) {
                            const result = receipts.get(transition.deploymentId);
                            if (!result) throw new Error(`Unknown fixture receipt ${transition.deploymentId}`);
                            expect(transition.expectedRevision).toBe(result.deployment.revision);
                            if (transition.content.platform) throw new Error('Expected own-server receipt');
                            Object.assign(result, { content: structuredClone(transition.content) });
                            result.deployment = { ...result.deployment, state: transition.state, revision: result.deployment.revision + 1 };
                            return { ok: true, environmentId: transition.environmentId, revision: (transition.environmentId === sourceSnapshot.environment.id ? sourceSnapshot : appEnvironment).environment.revision,
                                deploymentId: transition.deploymentId, deploymentRevision: result.deployment.revision, state: transition.state };
                        },
                    });
                };
                const producer = makeTarget('machine-a', sourceReceipts);
                const consumer = makeTarget('machine-b', consumerReceipts);
                forward.mockImplementation(async ({ machineId, request: payload, method }) => {
                    expect({ machineId, method, payload }).toMatchObject({ machineId: 'machine-a',
                        method: RPC_METHODS.MACHINES_SERVICE_LIST, payload: { environmentId: sourceSnapshot.environment.id } });
                    const services = mounted.registry.projectManagedServices;
                    const rows = services.listProjectServices().filter(handle => handle.kind === 'environment'
                        && handle.environmentId === sourceSnapshot.environment.id).map(handle => services.machineServiceRows.read(handle));
                    return { kind: 'snapshot', services: rows };
                });
                const deploy = async (input: Readonly<{ id: string; selected: typeof environment;
                    placed: { machineId: string; installationId: string }; candidate: typeof image;
                    target: ReturnType<typeof makeTarget>; receipts: Map<string, OwnServerDeploymentReceipt>;
                    expectedChange?: { name: string; phase: string; route: { kind: string; networkIdentity: string } };
                    definition: ReturnType<typeof definition> }>) => {
                    const { selected, placed, id } = input;
                    selected.content.definition = input.definition;
                    const link = selected.targetLinks[0].targetLink;
                    const next = structuredClone(initial);
                    next.deployment = { ...next.deployment, id, actionOperationId: `${id}-operation`,
                        contentArtifactId: `${id}-artifact`, environmentId: selected.environment.id, targetLinkId: link.id,
                        requestKey: id, acceptedExecution: { v: 1, controller: placed, builder: placed } };
                    next.content = { ...next.content, sourceIntent: input.definition, buildMachineId: placed.machineId,
                        machines: [placed.machineId], images: [input.candidate] };
                    if (request.actionId !== 'deployments.deploy') throw new Error('Expected the Deploy request');
                    const childRequest: OwnServerDeploymentRequest = { ...request, input: { ...request.input,
                        environmentId: selected.environment.id, targetLinkId: link.id, expectedRevision: selected.environment.revision,
                        expectedTargetLinkRevision: link.revision, requestKey: id, contentArtifactId: next.deployment.contentArtifactId },
                        receipt: { ...request.receipt, environmentId: selected.environment.id, revision: selected.environment.revision,
                            deploymentId: id, deploymentRevision: next.deployment.revision },
                        context: { ...request.context, machineAdmission: { ...sourceContext.machineAdmission, ...placed },
                            operationAcceptance: { operationId: next.deployment.actionOperationId, accept() {} } } };
                    const reviewed = await input.target.review({ actionId: childRequest.actionId, input: childRequest.input,
                        content: next.content, context: childRequest.context });
                    const effect = DeploymentApprovalReviewV1Schema.parse(reviewed.reviewedEffect);
                    expect(effect).toMatchObject({ replaces: link.activeDeploymentId ? { deploymentId: link.activeDeploymentId } : null,
                        ...(input.expectedChange ? { referenceChanges: [input.expectedChange] } : {}) });
                    if (!input.expectedChange) expect(effect).not.toHaveProperty('referenceChanges');
                    next.content.ownServer = { approvedInputBasis: reviewed.inputBasis };
                    input.receipts.set(id, next);
                    const result = await input.target.execute(childRequest);
                    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, state: 'succeeded' });
                    expect(next.deployment.state).toBe('succeeded');
                    link.activeDeploymentId = id;
                    return structuredClone(next);
                };
                const route = { kind: 'privateNetwork' as const, networkIdentity };
                const producerPlacement = { machineId: 'machine-a', installationId: 'installation-a' };
                const consumerPlacement = { machineId: 'machine-b', installationId: 'installation-b' };
                const publish = async (port: number, revision: number) => {
                    readInstallation.mockReturnValue(sourceInstallation);
                    await deploy({ id: `database-revision-${revision}`, selected: sourceSnapshot, placed: producerPlacement,
                        candidate: producerImage, target: producer, receipts: sourceReceipts, definition: definition({
                            database: { image: producerImage.registryReference, healthcheck: { test: ['CMD', 'true'] },
                                ports: [{ target: 5432, published: String(port), protocol: 'tcp', host_ip: producerAddress }] },
                        }, revision) });
                    const scopedPermit = `iifname "tailscale0" ip saddr 100.64.0.0/10 ip daddr ${producerAddress} tcp dport ${port} accept`;
                    expect(nativeRules).toContain(scopedPermit);
                    expect(nativeRules.match(new RegExp(`^.*tcp dport ${port} accept$`, 'gm'))?.map(line => line.trim()))
                        .toEqual([scopedPermit]);
                    expect(nativeRules).toContain(`ct original ip daddr ${producerAddress} ct original proto-dst ${port} accept`);
                    expect(nativeRules).toContain('ct state new ct direction original ct status dnat drop');
                };
                const deployApp = async (revision: number, port: number) => {
                    readInstallation.mockReturnValue(consumerInstallation);
                    const deployed = await deploy({ id: `consumer-release-${revision}`, selected: appEnvironment, placed: consumerPlacement,
                        candidate: appImage, target: consumer, receipts: consumerReceipts, definition: appDefinition,
                        ...(revision === 2 ? { expectedChange: { name: 'DATABASE_URL', phase: 'runtime', route } } : {}) });
                    const address = `postgres://${producerAddress}:${port}`;
                    expect(deployed.content.ownServer?.referenceAddresses).toEqual([
                        { ...consumerPlacement, phase: 'runtime', name: 'DATABASE_URL', source: reference, route, address },
                    ]);
                    expect((await docker.readRuntimeEnvironment('consumer')).DATABASE_URL).toBe(address);
                    return deployed;
                };
                await publish(15432, 1);
                const original = await deployApp(1, 15432);
                await publish(25432, 2);
                expect(nativeRules).not.toContain('tcp dport 15432 accept');
                expect((await docker.readRuntimeEnvironment('consumer')).DATABASE_URL).toBe(`postgres://${producerAddress}:15432`);
                await deployApp(2, 25432);
                expect(consumerReceipts.get(original.deployment.id)).toEqual(original);
                return;
            }
            if (exactProductionPromotion || rebuildProductionPromotion) {
                environment.environment.protection = 'production';
                receipt.deployment.operation = 'promote';
                serving.deployment.environmentId = promotionSource.environment.id;
                serving.content.sourceIntent = structuredClone(receipt.content.sourceIntent);
                if (rebuildProductionPromotion) {
                    serving.content.images = [{ ...image, platform: 'linux/arm64' }];
                    receipt.content.images = structuredClone(serving.content.images);
                }
                const imageInput = { ...request.input, sourceEnvironmentId: promotionSource.environment.id,
                    sourceDeploymentId: serving.deployment.id, artifact: 'image' as const,
                    destinationContent: { contentArtifactId: environment.environment.contentArtifactId,
                        contentHeaderVersion: environment.environment.contentHeaderVersion,
                        contentBodyVersion: environment.environment.contentBodyVersion } };
                if (rebuildProductionPromotion) {
                    const imagePromotion = await readStoredPromotionCandidateForHost({ input: imageInput, context: request.context }, measuredHost);
                    await expect(target.review({ actionId: 'deployments.promote', input: imageInput, content: receipt.content,
                        candidateEnvironmentContent: imagePromotion.candidateEnvironmentContent, context: sourceContext }))
                        .rejects.toMatchObject({ code: 'rollback_image_unavailable' });
                    const rebuildInput = { ...imageInput, artifact: 'rebuild' as const };
                    const rebuildPromotion = await readStoredPromotionCandidateForHost({ input: rebuildInput, context: request.context }, measuredHost);
                    expect(rebuildPromotion.candidateEnvironmentContent).toEqual(environment.content);
                    // The runtime member reviews the candidate independently of
                    // the build Machine. Artifact reads use the fixture carrier.
                    const builder = environment.environment.buildMachineId;
                    const controller = environment.environment.controllerMachineId;
                    environment.environment.buildMachineId = 'separate-builder';
                    environment.environment.controllerMachineId = 'separate-controller';
                    try {
                        const selected = await readStoredPromotionCandidateForHost({ input: rebuildInput, context: sourceContext }, measuredHost);
                        const candidate = createStoredPromotionReceiptContentForHost(selected, 'rollbackAll');
                        expect(candidate.buildMachineId).toBe('separate-builder');
                        const member = createOwnServerDeploymentTargetForHost({ ...measuredHost,
                            dispatchMember: input => target.executeMember(input) });
                        const child = createDaemonDeploymentChildExecutor(measuredHost, { target: member,
                            async open(id) {
                                const document = id === rebuildInput.contentArtifactId
                                    ? { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, value: candidate }
                                    : id === rebuildInput.destinationContent.contentArtifactId
                                        ? { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, value: environment.content } : null;
                                return document && { artifactId: id, ownerAccountId: accountId, access: 'owner',
                                    header: { kind: document.kind, title: 'Promotion' }, body: JSON.stringify(document.value),
                                    revision: { headerVersion: 1, bodyVersion: 1 }, seq: 1, createdAt: 1, updatedAt: 1 };
                            },
                            async assertCurrent(context) { context.signal?.throwIfAborted(); },
                            async storage() { throw new Error('Review must not allocate a receipt'); },
                            async domainNative() { throw new Error('Unexpected Domain execution'); },
                            async teardown() { throw new Error('Unexpected teardown'); },
                            async prepareCandidate() { throw new Error('Unexpected candidate preparation'); },
                        });
                        const received = await child(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'review', actionId: 'deployments.promote',
                            machineId: 'machine-a', installationId: 'installation-a', input: rebuildInput }), sourceContext);
                        expect(received, JSON.stringify(received)).toMatchObject({
                            inputBasis: { sourceIntent: serving.content.sourceIntent, buildServices: ['app'] },
                        });
                    } finally {
                        environment.environment.buildMachineId = builder;
                        environment.environment.controllerMachineId = controller;
                    }
                    const review = await target.review({ actionId: 'deployments.promote', input: rebuildInput, content: receipt.content,
                        candidateEnvironmentContent: rebuildPromotion.candidateEnvironmentContent, context: sourceContext });
                    expect(review.inputBasis).toMatchObject({ sourceIntent: serving.content.sourceIntent, images: serving.content.images, buildServices: ['app'] });
                    receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                    const result = await target.execute({ ...request, actionId: 'deployments.promote', input: rebuildInput });
                    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
                    expect(['succeeded', 'running_unverified']).toContain(receipt.deployment.state);
                    const invocations = await docker.readInvocations();
                    expect(invocations.some(call => call.args.includes('bake'))).toBe(true);
                    expect(invocations.some(call => call.args.includes('up'))).toBe(true);
                    expect(await docker.readRunningImageConfig('app')).toBe(rebuiltImage!.configDigest);
                    expect(receipt.content.steps.map(({ id, state }) => [id, state])).toEqual([['build', 'succeeded'],
                        ['create', 'succeeded'], ['start', 'succeeded'], ['health', expect.stringMatching(/^(succeeded|skipped)$/u)]]);
                    return;
                }
                const input = imageInput;
                const promotion = await readStoredPromotionCandidateForHost({ input, context: request.context }, measuredHost);
                expect(promotion.candidateEnvironmentContent).toEqual(environment.content);
                const review = await target.review({ actionId: 'deployments.promote', input, content: receipt.content,
                    candidateEnvironmentContent: promotion.candidateEnvironmentContent, context: sourceContext });
                expect(review.inputBasis).toMatchObject({ sourceIntent: serving.content.sourceIntent, images: serving.content.images });
                expect(review.inputBasis.buildServices).toBeUndefined();
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const result = await target.execute({ ...request, actionId: 'deployments.promote', input });
                expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
                expect(['succeeded', 'running_unverified']).toContain(receipt.deployment.state);
                const invocations = await docker.readInvocations();
                expect(invocations.some(call => call.args.includes('up'))).toBe(true);
                expect(invocations.some(call => call.args.includes('build'))).toBe(false);
                expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                return;
            }
            if (promotionScenario) {
                const document = await readFile(join(repository, 'compose.yaml'), 'utf8');
                const definition = { kind: 'stored' as const, document, contentRevision: 1,
                    composeDigest: `sha256:${createHash('sha256').update(document).digest('hex')}`, services: ['app'], profiles: [] };
                environment.content.definition = definition;
                receipt.content.sourceIntent = definition;
                receipt.deployment.operation = 'promote';
                serving.deployment.environmentId = promotionSource.environment.id;
                serving.content.sourceIntent = definition;
                promotionDestinationContent = prepareStoredPromotionCandidate(serving, environment);
                const input = { ...request.input, sourceEnvironmentId: promotionSource.environment.id,
                    sourceDeploymentId: serving.deployment.id, artifact: 'image' as const,
                    destinationContent: { contentArtifactId: 'promotion-destination', contentHeaderVersion: 1, contentBodyVersion: 1 } };
                request = { ...request, actionId: 'deployments.promote', input };
                const promotion = await readStoredPromotionCandidateForHost({ input, context: request.context }, measuredHost);
                const review = await target.review({ actionId: 'deployments.promote', input, content: receipt.content,
                    candidateEnvironmentContent: promotion.candidateEnvironmentContent, context: sourceContext });
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                receipt.deployment.state = 'running';
                if (scenario === 'promote_build_refused' || scenario === 'promote_cleanup_refused') {
                    receipt.deployment.state = 'queued';
                    if (scenario === 'promote_build_refused') receipt.content.ownServer.approvedInputBasis.runtimeProjections = [{
                        machineId: 'machine-a', installationId: 'installation-a', platform: 'linux/amd64',
                        manifestFingerprint: review.inputBasis.manifestFingerprint, configInputDigests: review.inputBasis.configInputDigests,
                        physicalProjectName: review.inputBasis.physicalProjectName, toolVersion: review.inputBasis.toolVersion,
                        services: review.inputBasis.services, profiles: review.inputBasis.profiles,
                    }];
                    const result = await target.execute(request);
                    const expectedFailure = scenario === 'promote_build_refused'
                        ? { code: 'action_forbidden', phase: 'build' } : { code: 'target_mismatch', phase: 'activate' };
                    expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: expectedFailure.code,
                        error: `${expectedFailure.code} (${expectedFailure.phase})${scenario === 'promote_cleanup_refused' ? '; candidate cleanup failed' : ''}`, details: { deploymentId: receipt.deployment.id,
                            failure: expectedFailure } });
                    expect(receipt.content.failure).toMatchObject(expectedFailure);
                    if (scenario === 'promote_cleanup_refused') {
                        expect(result).toMatchObject({ details: { cleanupFailure: { code: 'removal_unproved', phase: 'cleanup' } } });
                        expect(receipt.content.machineResults).toEqual([expect.objectContaining({ steps: [expect.objectContaining({
                            id: 'own-server-candidate-cleanup', state: 'failed' })] })]);
                    }
                    expect((await docker.readInvocations()).some(call => call.args.includes('up'))).toBe(false);
                    return;
                }
                if (scenario === 'promote_source_demoted') promotionSource.environment.capabilities.deploy = false;
                else if (scenario === 'promote_destination_demoted') {
                    environment.environment.capabilities.manage = false;
                    environment.environment.capabilities.deploy = false;
                }
                // The same demotion denies a fresh admission, while the accepted
                // receipt must finish through real child review and native execution.
                if (scenario !== 'promote_archive_custody') await expect(readStoredPromotionCandidateForHost({ input, context: request.context }, measuredHost))
                    .rejects.toMatchObject({ code: 'deployment_access_denied' });
                const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                    resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                    async dispatchReceipt() { throw new Error('Accepted member must not allocate a receipt'); } });
                const artifacts = createAccountArtifactStore({ credentials, getAccountEncryptionMode: async () => 'plain' });
                const child = createDaemonDeploymentChildExecutor(measuredHost, { target, storage: storage.deploymentAction!,
                    open: id => artifacts.read(id, { prepareRecipients: false, includeSharedAudience: false }),
                    async assertCurrent(context) { context.signal?.throwIfAborted(); },
                    async domainNative() { throw new Error('Unexpected Domain execution'); },
                    async teardown() { throw new Error('Unexpected teardown execution'); },
                    async prepareCandidate() { throw new Error('Unexpected candidate preparation'); } });
                if (scenario === 'promote_archive_custody') {
                    receipt.content.ownServer.approvedInputBasis.runtimeProjections = [{
                        machineId: 'machine-a', installationId: 'installation-a', platform: 'linux/amd64',
                        manifestFingerprint: review.inputBasis.manifestFingerprint, configInputDigests: review.inputBasis.configInputDigests,
                        physicalProjectName: review.inputBasis.physicalProjectName, toolVersion: review.inputBasis.toolVersion,
                        services: review.inputBasis.services, profiles: review.inputBasis.profiles,
                    }];
                    const built = await child(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'build', actionId: 'deployments.promote',
                        input, machineId: 'machine-a', installationId: 'installation-a', deploymentId: receipt.deployment.id,
                        actionOperationId: receipt.deployment.actionOperationId }), request.context);
                    expect(built, JSON.stringify(built)).toMatchObject({ ok: true, state: 'running' });
                    expect(receipt.content.ownServer.imageArchives?.length).toBeGreaterThan(0);
                    expect(receipt.content.ownServer.imageArchives).not.toEqual(serving.content.ownServer?.imageArchives);
                    expect(receipt.content.images).toEqual(serving.content.images);
                    // New review still rejects a substituted candidate; the
                    // accepted member consumes custody authored by its builder.
                    await expect(child(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'review', actionId: 'deployments.promote',
                        input, machineId: 'machine-a', installationId: 'installation-a' }), sourceContext))
                        .resolves.toMatchObject({ ok: false, errorCode: 'target_mismatch' });
                }
                const result = await child(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.promote',
                    input, machineId: 'machine-a', installationId: 'installation-a', phase: 'activate',
                    selectedDeploymentId: receipt.deployment.id, deploymentId: receipt.deployment.id,
                    actionOperationId: receipt.deployment.actionOperationId }), request.context);
                expect(result, JSON.stringify(result)).toMatchObject({ ok: true, state: 'running' });
                expect(receipt.content.machineResults).toEqual(expect.arrayContaining([
                    expect.objectContaining({ machineId: 'machine-a', activation: 'succeeded' }),
                ]));
                expect((await docker.readInvocations()).some(call => call.args.includes('up'))).toBe(true);
                expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                return;
            }
            await currentness.read();
            await channel.settleTransport();
            Object.assign(environment.content.ownServer!, { backupBeforeMigration: false, migrationFailurePolicy: 'rollbackCodeOnly' });
            if (scenario === 'routing_review') {
                const member = createOwnServerDeploymentTargetForHost({ ...measuredHost,
                    dispatchMember: input => target.executeMember(input),
                    runtime: createOwnServerDeploymentRuntimeForHost({ credentials, serverId: 'home', serverHttpBaseUrl,
                        machineId: 'machine-a', resolveRequesterIdentity,
                        async acquirePluginRuntimeRegistryLease() { return mounted.controller.tryAcquireRuntimeRegistry()!; },
                    }) });
                const nextIdentity = createFilesystemEffectAdmission({ resolveHomeServerIdentityId: async () => 'home',
                    resolveHostIdentity: async () => ({ custodianAccountId: accountId,
                        machineId: 'machine-b', installationId: 'installation-b' }) });
                const nextMember = createOwnServerDeploymentTargetForHost({ ...host, machineId: 'machine-b',
                    dispatchMember: input => target.executeMember(input),
                    runtime: createOwnServerDeploymentRuntimeForHost({ credentials, serverId: 'home', serverHttpBaseUrl,
                        machineId: 'machine-b', async resolveRequesterIdentity(context) {
                            const requester = await nextIdentity.resolveActionRequester!(context);
                            try { return requester.identity; } finally { await requester.dispose(); }
                        },
                        async acquirePluginRuntimeRegistryLease() { return mounted.controller.tryAcquireRuntimeRegistry()!; },
                    }) });
                const routedMembers: string[] = [];
                // Concurrent receivers have separate OS installation identities in production.
                // Serialize the fixture's shared installationStore mock across Promise.all member reviews.
                let reviewMemberTail = Promise.resolve();
                const router = createOwnServerDeploymentTargetForHost({ ...host, machineId: 'publish-host',
                    // The Machine transport boundary forwards into each real
                    // receiving owner; no native review result is substituted.
                    reviewMember: input => {
                        const completed = reviewMemberTail.then(async () => {
                            routedMembers.push(input.machineId);
                            const identity = installationStore.readInstallationIdentityIfExistsSync();
                            vi.mocked(installationStore.readInstallationIdentityIfExistsSync).mockReturnValue({ ...identity!,
                                installationId: input.installationId });
                            const receivingContext = { ...input.request.context,
                                machineAdmission: { ...sourceContext.machineAdmission,
                                    machineId: input.machineId, installationId: input.installationId } };
                            try {
                                return await (input.machineId === 'machine-a' ? member : nextMember).reviewMember({ ...input,
                                    request: { ...input.request, context: receivingContext } });
                            } finally { vi.mocked(installationStore.readInstallationIdentityIfExistsSync).mockReturnValue(identity); }
                        });
                        reviewMemberTail = completed.then(() => {}, () => {});
                        return completed;
                    } });
                const reviewRequest = { actionId: request.actionId, input: request.input,
                    content: receipt.content, context: sourceContext };
                const reviewed = await router.review(reviewRequest);
                expect(reviewed.inputBasis.runtimeProjections?.map(value => value.machineId)).toEqual(['machine-a']);
                expect(reviewed.inputBasis.runtimeProjections?.map(value => value.engineKind)).toEqual(['dockerDesktop']);
                expect(routedMembers).toEqual(['machine-a']);
                const link = environment.targetLinks[0].targetLink;
                link.members.push({ machineId: 'machine-b', installationId: 'installation-b', state: 'active' });
                link.machines.push('machine-b');
                receipt.content.machines.push('machine-b');
                rows.push(createPlainProjectAccountRefRow({ id: 'checkout-b', serverId: 'home', machineId: 'machine-b',
                    rootPath: repository, source: { sourceId: environment.environment.projectSourceId, revision: 1 }, createdAtMs: 1 }));
                runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-b',
                    installationId: 'installation-b', environmentId: environment.environment.id,
                    resourceId: 'review-secret', resourceRevision: 1 }, installationXWingPublicKey,
                    content: { kind: 'secret', value: 'review-secret-value-sentinel' } }));
                const multiReview = await router.review(reviewRequest);
                expect(multiReview.inputBasis.runtimeProjections?.map(value => value.machineId)).toEqual(['machine-a', 'machine-b']);
                expect(multiReview.inputBasis.runtimeProjections?.map(value => value.engineKind)).toEqual(['dockerDesktop', 'dockerDesktop']);
                expect(routedMembers).toEqual(['machine-a', 'machine-a', 'machine-b']);
                expect(multiReview.reviewedEffect).toMatchObject({ runtimeMachines: [
                    { machineId: 'machine-a' },
                    { machineId: 'machine-b', review: { receivingImageStagingDisk: { stagingFreeBytes: expect.any(Number),
                        archiveBytes: null, diskNeeds: { importArchivePayloadBytes: null,
                            loadArchivePayloadBytes: null, simultaneousDiskBytes: null } } } },
                ] });
                expect(reviewed.reviewedEffect).not.toHaveProperty('receivingImageStagingDisk');
                expect(JSON.stringify(multiReview.reviewedEffect)).not.toContain(root);
                await expect(router.reviewMember({ request: reviewRequest, machineId: 'publish-host',
                    installationId: 'publish-installation' })).rejects.toMatchObject({ code: 'target_mismatch' });
                expect(transitionWrites).toBe(0);
                return;
            }
            if (scenario === 'transition_provenance_reason' || scenario === 'transition_log_reason') {
                const initial = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: initial.inputBasis };
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                // The Home didn't confirm that it took the change back, so the outcome is unknown and keeps its cause.
                expect(result).toMatchObject({ ok: false, errorCode: 'outcome_unknown', failureCause: {
                    errorCode: 'database_transaction_conflict_exhausted', httpStatus: 503 } });
                return;
            }
            if (migrationBackup) {
                const roles = retainedBackupTransport === 'local' ? ['repositoryPassword'] as const
                    : retainedBackupTransport === 'sftp' ? ['repositoryPassword', 'sshPrivateKey'] as const
                    : ['repositoryPassword', 'accessKeyId', 'secretAccessKey'] as const;
                if (retainedBackupTransport === 'local') await mkdir(join(root, 'retained-backup'), { recursive: true });
                for (const role of roles) {
                    environment.content.bindings.push({ purpose: 'backupDestination', configKey: 'destination', role,
                        source: { kind: 'secret', ref: formatSharedSavedSecretRefV1(role), resourceRevision: 1 } });
                    runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                        installationId: 'installation-a', environmentId: environment.environment.id, resourceId: role, resourceRevision: 1 },
                        installationXWingPublicKey, content: { kind: 'secret', value: `private-${role}` } }));
                }
                const databaseBinding = { purpose: 'variable' as const, phase: 'runtime' as const, name: 'DB_NAME', grantRef: randomUUID(),
                    source: { kind: 'value' as const, value: database } };
                environment.content.bindings.push(databaseBinding);
                runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'environmentValues', machineId: 'machine-a',
                    installationId: 'installation-a', environmentId: environment.environment.id,
                    binding: { purpose: databaseBinding.purpose, phase: databaseBinding.phase, grantRef: databaseBinding.grantRef } }, installationXWingPublicKey,
                    content: { kind: 'environmentValues', definition: databaseBinding.source,
                        binding: { purpose: databaseBinding.purpose, phase: databaseBinding.phase,
                            name: databaseBinding.name, grantRef: databaseBinding.grantRef } } }));
                const initial = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: initial.inputBasis };
                phase('backup-initial-activation');
                const initialActivation = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                expect(initialActivation, JSON.stringify({ initialActivation, failure: receipt.content.failure,
                    steps: receipt.content.steps })).toMatchObject({ ok: true });
                Object.assign(serving, structuredClone(receipt));
                serving.deployment.state = 'succeeded';
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                environment.content = DeploymentEnvironmentContentV1Schema.parse({ ...environment.content,
                    template: { templateRef: { sourceId: 'apps', itemId: 'app', version: '1',
                        ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, services: ['app'],
                        definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` }, data: {
                        engine: 'postgres', service: 'app', logicalBackup: { adapter: 'postgres-v1', database: 'DB_NAME' } } },
                    backup: { configRevision: 1, destinationRef: { pluginId: 'happier.backup.destinations', localId: retainedBackupTransport ?? 's3' },
                        occurrenceId: requireBackupDestinationOccurrenceId(mounted.registry),
                        config: retainedBackupTransport === 'local' ? { path: join(root, 'retained-backup') }
                            : retainedBackupTransport === 'sftp' ? { host: 'receiver', username: 'archive', path: '/recovery',
                                hostKey: 'receiver ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJXmQhNPw7NtvqN7BA5pjk3OmlG6GgD2uXfMWLNa7z5h' }
                            : { endpoint: 'https://fixture.invalid', bucket: 'backup', prefix: '' },
                        credentialBindings: roles.map(role => ({ purpose: 'backupDestination', configKey: 'destination', role })),
                        sources: [{ kind: 'dump', sourceId: 'database', service: 'app', consistency: 'logical' }],
                        ownership: { environmentId: environment.environment.id, prefix: environment.environment.id }, retention: { kind: 'keepEverything' } },
                    ownServer: { ...environment.content.ownServer, backupBeforeMigration: true, migrationFailurePolicy: 'ask',
                        migration: { service: 'app', argv: ['migrate', '--candidate-release'] } } });
                if (scenario.startsWith('public_backup')) {
                    await docker.registerRecordedImage('restic', RESTIC_RUNTIME_V1.image, nativeRestic0191);
                    const boundary = await installRestoreBoundary(root, scenario === 'public_backup_retention' ? 'amcheckMissing' : 'success',
                        { toolDirectory: join(root, 'docker'), environmentId: environment.environment.id });
                    const backupRuntimes: Array<ReturnType<typeof createHostActionOperationRuntime>> = [];
                    const backupEffects = new Set<Promise<unknown>>();
                    const startOperations = async () => {
                        const runtime = createHostActionOperationRuntime({ machineId: 'machine-a', serverId: 'home',
                        custodyBinding: { serverId: 'home', installationId: 'installation-a' }, resolveAccountId: async () => accountId,
                        projectOpenReceiptPersistence: await prepareProjectOpenReceiptPersistence({
                            directory: join(root, 'action-operations'), keyPath: join(root, 'device-local-key.json'),
                            accountId, machineId: 'machine-a',
                        }) });
                        backupRuntimes.push(runtime);
                        return runtime;
                    };
                    let operations = await startOperations();
                    settleBackupFixture = async () => {
                        caller.abort();
                        const scope = { accountId, machineId: 'machine-a' };
                        for (const runtime of backupRuntimes) {
                            for (const operation of runtime.store.list(scope).items) runtime.runner.cancel(scope, operation.operationId);
                        }
                        // A caller abort only ends observation. Wait for this fixture's
                        // actual admitted native effects before another case starts.
                        await Promise.allSettled([...backupEffects]);
                    };
                    const runBackupOperation: typeof operations.runActionOperation = value => operations.runActionOperation({ ...value,
                        execute: context => {
                            const effect = value.execute(context);
                            backupEffects.add(effect);
                            void effect.finally(() => backupEffects.delete(effect)).catch(() => undefined);
                            return effect;
                        } });
                    const deploymentBackupAction = createDeploymentBackupActionForHost({ serverId: 'home', machineId: 'machine-a',
                        async assertCurrent() { caller.signal.throwIfAborted(); }, backup: target.backup,
                        readBackupOperations: (target, context) => operations.readDeploymentBackupOperations({ target, context }) });
                    const deploymentRestore = createDeploymentRestoreActionForHost({ serverId: 'home', machineId: 'machine-a',
                        async assertCurrent() { caller.signal.throwIfAborted(); }, restore: target.restore,
                        readBackupOperations: (target, context) => operations.readDeploymentBackupOperations({ target, context }),
                        readPreparation: (operationId, context) => operations.readRestorePreparation({ operationId, context }) });
                    const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                        resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                        async dispatchReceipt() { throw new Error('Backup Actions must not allocate deployment receipts'); } });
                    const actionsSettings = setScopedActionApprovalPreference({ settings: DEPLOYMENT_BACKUP_ACTION_IDS_V1.reduce((settings, actionId) => setScopedActionApprovalPreference({
                        settings, actionId, scope: { kind: 'environment', environmentId: environment.environment.id }, surface: 'ui', mode: 'waived',
                    }), ActionsSettingsV1Schema.parse({ v: 1 })), actionId: 'deployments.backups.restore',
                        scope: { kind: 'environment', environmentId: environment.environment.id }, surface: 'ui', mode: 'waived' });
                    const nativeActions = { deploymentBackupAction, deploymentRestore,
                        ...(scenario === 'public_backup' ? { deploymentAction:
                            createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity }).deploymentAction } : {}) };
                    const executor = publicBackupRestore || scenario === 'public_backup'
                        ? createCliActionExecutorFromCredentials({ credentials, serverId: 'home', serverApiUrl: serverHttpBaseUrl,
                            serverIdentityId: host.serverId, machineId: 'machine-a',
                            actionsSettingsProvider: { getActionsSettings: () => actionsSettings },
                            resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                            ...nativeActions, runActionOperation: runBackupOperation })
                        : createActionExecutor({ ...createUnavailableActionTransportDeps(), ...storage,
                            ...nativeActions, runActionOperation: runBackupOperation });
                    const actionContext = { ...sourceContext, surface: 'ui' as const, actionCaller: { kind: 'host' as const },
                        serverId: 'home', runtimeAccountId: accountId, signal: caller.signal, actionsSettings };
                    const targetInput = { serverId: 'home', environmentId: environment.environment.id, machineId: 'machine-a',
                        installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                        deploymentId: serving.deployment.id, expectedRevision: environment.environment.revision, configRevision: 1 };
                    if (scenario === 'public_backup_probe') {
                        const before = await readFile(boundary.eventsFile, 'utf8');
                        for (const surface of ['ui', 'agent'] as const) {
                            const probeContext = { ...actionContext, surface,
                                actionsSettings: setScopedActionApprovalPreference({ settings: actionsSettings,
                                    actionId: 'deployments.backups.test',
                                    scope: { kind: 'environment', environmentId: environment.environment.id }, surface, mode: 'waived' }) };
                            await boundary.setRepositoryConfigExitCode(0);
                            const probe = await completedNativeAction(operations, await executor.execute('deployments.backups.test',
                                buildDeploymentBackupActionInputV1('deployments.backups.test', targetInput),
                                { ...probeContext, actionRequestId: `probe-success-${surface}` }), accountId, caller.signal);
                            expect(probe.ok ? probe.result : probe)
                                .toEqual({ kind: 'reachable', repositoryId: 'c'.repeat(64) });
                            await boundary.setRepositoryConfigExitCode(12);
                            expect(await completedNativeAction(operations, await executor.execute('deployments.backups.test',
                                buildDeploymentBackupActionInputV1('deployments.backups.test', targetInput),
                                { ...probeContext, actionRequestId: `probe-failed-${surface}` }), accountId, caller.signal))
                                .toMatchObject({ ok: true, result: { kind: 'failed', reason: 'repository_password_incorrect',
                                    step: 'repository', nativeExitCode: 12, remedy: 'review_credentials' } });
                        }
                        const events = (await readFile(boundary.eventsFile, 'utf8')).slice(before.length).trim().split('\n')
                            .filter(Boolean).map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                        const resticEvents = events.filter(event => event.kind === 'restic');
                        expect(resticEvents.filter(event => event.argv?.includes('config'))).toHaveLength(4);
                        expect(resticEvents.filter(event => event.argv?.includes('backup'))).toHaveLength(2);
                        expect(resticEvents.filter(event => event.argv?.includes('dump'))).toHaveLength(2);
                        expect(resticEvents.filter(event => event.argv?.includes('forget')).map(event => event.argv?.at(-1)))
                            .toEqual(['d'.repeat(64), 'd'.repeat(64)]);
                        expect(events.some(event => event.kind === 'postgres' || event.kind === 'nativeControl'
                            || event.kind === 'safetyBytes')).toBe(false);
                        expect(await docker.readOperationContainerIds()).toEqual([]);
                        return;
                    }
                    const backupConfiguration = environment.content.backup;
                    if (!backupConfiguration || 'notNeeded' in backupConfiguration) throw new Error('Expected configured backups');
                    const backupNoticeEntry = (check: 'run' | 'verify' | 'prune' | 'restore') => [...stored].flatMap(([artifactId, row]) => {
                        const header = AccountNoticeArtifactHeaderV1Schema.safeParse(decodePlainArtifactStoredContent(String(row.header)));
                        return header.success ? [{ artifactId, header: header.data }] : [];
                    }).find(({ header }) => header.source.kind === 'host' && header.source.topic === 'service_health'
                        && header.source.subject.kind === 'backup' && header.source.subject.check === check);
                    const backupNotice = (check: Parameters<typeof backupNoticeEntry>[0]) => backupNoticeEntry(check)?.header;
                    const recordedHealth = createDeploymentBackupRecordedHealthForHost({
                        machineId: targetInput.machineId,
                        readBackupOperations: (target, context) => operations.readDeploymentBackupOperations({ target, context }) });
                    const readRecordedHealth = async () => {
                        const beforeNative = await docker.readInvocations();
                        const beforeEvents = await readFile(boundary.eventsFile, 'utf8');
                        const beforeHomeRequests = [vi.mocked(axios.get).mock.calls.length,
                            vi.mocked(axios.post).mock.calls.length, vi.mocked(axios.request).mock.calls.length];
                        const result = DeploymentBackupRecordedHealthV1Schema.parse(await recordedHealth(
                            buildDeploymentBackupActionInputV1('deployments.backups.inventory', targetInput), backupConfiguration, actionContext));
                        expect(await docker.readInvocations()).toEqual(beforeNative);
                        expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeEvents);
                        expect([vi.mocked(axios.get).mock.calls.length, vi.mocked(axios.post).mock.calls.length,
                            vi.mocked(axios.request).mock.calls.length]).toEqual(beforeHomeRequests);
                        return result;
                    };
                    if (scenario === 'public_backup_inventory_concurrency') {
                        const enteredFile = join(root, 'inventory-entered');
                        const releaseFile = join(root, 'inventory-release');
                        await boundary.setSnapshotsHold({ enteredFile, releaseFile });
                        let inventorySettled: unknown;
                        const inventoryPromise = executor.execute('deployments.backups.inventory',
                            buildDeploymentBackupActionInputV1('deployments.backups.inventory', targetInput),
                            { ...actionContext, actionRequestId: 'inventory-in-flight' })
                            .then(result => { inventorySettled = { resolved: result }; return result; },
                                error => { inventorySettled = { rejected: String(error) }; throw error; });
                        try {
                            await vi.waitFor(async () => {
                                if (inventorySettled) return;
                                await readFile(enteredFile, 'utf8');
                            }, { timeout: 30_000, interval: 25 });
                            if (inventorySettled) {
                                const events = await readFile(boundary.eventsFile, 'utf8').catch(() => '');
                                throw new Error(`inventory settled before snapshots hold: ${JSON.stringify(inventorySettled)} events=${events}`);
                            }
                            let allNativeEntered = false;
                            const allNativePromise = machineNativeEffectAdmission.run({
                                operation: { operationId: 'all-native-during-inventory', kind: 'machine.setup' },
                                keys: [],
                                allNative: true,
                            }, async () => { allNativeEntered = true; return 'admitted'; });
                            const concurrentRun = await executor.execute('deployments.backups.run',
                                buildDeploymentBackupActionInputV1('deployments.backups.run', targetInput),
                                { ...actionContext, actionRequestId: 'backup-while-inventory-in-flight' });
                            expect(concurrentRun, JSON.stringify(concurrentRun)).toMatchObject({ ok: true, result: { kind: 'verified' } });
                            expect(allNativeEntered, 'allNative setup/reboot must still serialize behind in-flight inventory').toBe(false);
                            await writeFile(releaseFile, 'release');
                            const inventoryResult = await inventoryPromise;
                            expect(inventoryResult, JSON.stringify(inventoryResult)).toMatchObject({ ok: true, result: { kind: 'inventory' } });
                            expect(await allNativePromise).toBe('admitted');
                            expect(allNativeEntered).toBe(true);
                        } finally {
                            await writeFile(releaseFile, 'release').catch(() => {});
                            await inventoryPromise.catch(() => {});
                        }
                        return;
                    }
                    if (scenario === 'public_backup_recorded_health') {
                        expect(await readRecordedHealth()).toEqual({ status: 'actionNeeded', reason: 'no_verified_backup_yet',
                            backups: { history: { entries: [] } } });
                    }
                    const savedNightly = scenario === 'public_backup' ? {
                        definition: createNightlyBackupsWorkflowV1(),
                        inputs: { backupEnvironment: { serverId: targetInput.serverId, environmentId: targetInput.environmentId },
                            verificationLevel: 'manifestReadBack' },
                    } : null;
                    if (savedNightly) {
                        // Nightly resolves the current target from the saved Environment
                        // and its backup settings, including after an unrelated Environment edit.
                        environment.environment.revision++;
                        expect(targetInput.expectedRevision).toBe(environment.environment.revision - 1);
                    }
                    phase('backup-run');
                    const run = await executor.execute('deployments.backups.run', buildDeploymentBackupActionInputV1('deployments.backups.run', targetInput),
                        { ...actionContext, actionRequestId: 'public-backup-run' });
                    expect(run, JSON.stringify(run)).toMatchObject({ ok: true, result: { kind: 'verified' } });
                    if (!run.ok) throw new Error('Expected a retained backup operation');
                    const captured = DeploymentBackupRunResultV1Schema.parse(run.result);
                    const manifest = captured.manifests[0];
                    if (!manifest) throw new Error('Expected exact native snapshot evidence');
                    if (retainedBackupTransport) {
                        // Actual installed Open and P42 supplied the backup helper's transport.
                        // Inspect the OS boundary, then exercise the retained restore owner;
                        // no capture object or createInput operand is reconstructed here.
                        const assertTransport = (args: readonly string[]) => {
                            if (retainedBackupTransport === 'local') expect(args).toContain(
                                `type=bind,source=${join(root, 'retained-backup')},target=/run/happier/backup/repository`);
                            else {
                                expect(args).toContain('sftp.command=ssh -F /run/happier/backup/ssh-config -s backup sftp');
                                for (const file of ['ssh-key', 'ssh-config', 'known-hosts']) expect(args.some(
                                    arg => arg.includes(`target=/run/happier/backup/${file}`))).toBe(true);
                            }
                        };
                        const beforeRestore = await docker.readInvocations();
                        const backupRepositoryRead = beforeRestore.find(call => call.args[0] === 'create' && call.args.includes('config'));
                        expect(backupRepositoryRead).toBeDefined();
                        assertTransport(backupRepositoryRead!.args);
                        // Current policy may move after capture; historical access must
                        // reopen the captured provider configuration instead.
                        environment.content.backup = { ...backupConfiguration, config: { ...backupConfiguration.config,
                            path: retainedBackupTransport === 'local' ? join(root, 'new-backup-policy') : '/new-backup-policy' } };
                        const { configRevision: _configRevision, ...restoreTarget } = targetInput;
                        const preparation = await executor.execute('deployments.backups.restore', { ...restoreTarget,
                            mode: 'prepare', source: { kind: 'repository', backupOperationId: captured.operationId,
                                snapshotId: manifest.snapshot.snapshotId }, destination: { kind: 'database', service: 'app', database } },
                        { ...actionContext, actionRequestId: `retained-${retainedBackupTransport}-restore` });
                        expect(preparation, JSON.stringify(preparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        const restoredRepositoryRead = (await docker.readInvocations()).slice(beforeRestore.length)
                            .find(call => call.args[0] === 'create' && call.args.includes('config'));
                        expect(restoredRepositoryRead).toBeDefined();
                        assertTransport(restoredRepositoryRead!.args);
                        const historicalCapture = captured.restoreCaptures?.[0];
                        if (!historicalCapture || historicalCapture.sourceFormat !== 'postgresCustom') throw new Error('Expected retained dump capture');
                        // A retained Home receipt is the storage boundary for backups made
                        // before destination ownership prefixes reached the native locator.
                        const recordedRoot = retainedBackupTransport === 'local' ? '/run/happier/backup/repository'
                            : 'sftp://archive@receiver//recovery';
                        expect(historicalCapture.configuration.ownership.prefix).not.toBe('');
                        serving.content.ownServer!.preMigrationBackup = { ...historicalCapture,
                            repository: { repository: recordedRoot } };
                        const beforeHistoricalRestore = await docker.readInvocations();
                        const historicalPreparation = await executor.execute('deployments.backups.restore', { ...restoreTarget,
                            mode: 'prepare', source: { kind: 'repository', snapshotId: manifest.snapshot.snapshotId },
                            destination: { kind: 'database', service: 'app', database } },
                        { ...actionContext, actionRequestId: `retained-${retainedBackupTransport}-root-restore` });
                        expect(historicalPreparation, JSON.stringify(historicalPreparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        const historicalRepositoryRead = (await docker.readInvocations()).slice(beforeHistoricalRestore.length)
                            .find(call => call.args[0] === 'create' && call.args.includes('config'));
                        expect(historicalRepositoryRead).toBeDefined();
                        assertTransport(historicalRepositoryRead!.args);
                        const repositoryArgument = historicalRepositoryRead!.args.indexOf('--repo');
                        expect(repositoryArgument).toBeGreaterThanOrEqual(0);
                        expect(historicalRepositoryRead!.args[repositoryArgument + 1]).toBe(recordedRoot);
                        return;
                    }
                    if (scenario === 'public_backup') {
                        expect(captured.restoreCaptures).toEqual([expect.objectContaining({ source: manifest,
                            sourceFormat: 'postgresCustom', target: { service: 'app', adapter: 'postgres-v1', database },
                            configuration: backupConfiguration,
                            repository: { repository: `s3:https://fixture.invalid/backup/${backupConfiguration.ownership.prefix}` } })]);
                    }
                    if (savedNightly) {
                        const store = createInMemoryWorkflowCoordinatorStore();
                        const coordinator = createTestWorkflowCoordinator({ store,
                            resolveWorkspace: async () => ({ ok: true, workspace: { machineId: 'machine-a',
                                directory: root, checkoutRootPath: root } }),
                            executeStep: async () => { throw new Error('Nightly only executes backup Actions'); },
                            action: { executor, buildContext: async () => actionContext,
                                observeRun: async () => { throw new Error('No agent Run expected for Nightly'); } },
                        });
                        const scheduled = await coordinator.run({ runId: 'nightly-after-environment-edit', ...savedNightly,
                            executionTarget: { kind: 'detached_run' },
                            authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
                            automationCause: { kind: 'trigger', triggerId: AutomationTriggerIdSchema.parse('nightly-backup'), triggerRevision: 1,
                                triggerKind: 'schedule', occurrenceKey: AutomationOccurrenceKeyV1Schema.parse('A'.repeat(43)), occurredAt: 2,
                                evidence: { scheduledFor: 2 } },
                            signal: caller.signal });
                        expect(scheduled, JSON.stringify({ scheduled, invocations: store.list().map(({ blockId, lifecycle, result }) =>
                            ({ blockId, lifecycle, ...(blockId === 'current' && isRecord(result)
                                ? { resultKeys: Object.keys(result) } : {}) })) })).toMatchObject({ state: 'succeeded' });
                        for (const blockId of ['backup', 'verify', 'prune']) {
                            expect(store.list().find(row => row.blockId === blockId)).toMatchObject({ lifecycle: 'completed' });
                        }
                        expect(savedNightly.inputs.backupEnvironment.environmentId).toBe(environment.environment.id);
                        // A genuine dump-process failure must remain visible through
                        // the existing history producer used by the Backups notice.
                        const nativeState = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                        await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState, mode: 'dumpFailure' }));
                        const failed = await executor.execute('deployments.backups.run',
                            buildDeploymentBackupActionInputV1('deployments.backups.run', targetInput),
                            { ...actionContext, actionRequestId: 'nightly-failed-dump' });
                        expect(failed.ok).toBe(false);
                        if (failed.ok) throw new Error('Expected the dump process failure');
                        expect(failed).toMatchObject({ details: { step: 'producer' },
                            failureCause: { phase: 'deployment.backup.native' } });
                        await vi.waitFor(() => expect(backupNotice('run')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false,
                            source: { subject: { kind: 'backup', environmentId: environment.environment.id, check: 'run' } } }));
                        expect(await docker.readOperationContainerIds(), 'native cleanup removed the exact restic helper before retry').toEqual([]);
                        const history = await executor.execute('deployments.backups.history',
                            buildDeploymentBackupActionInputV1('deployments.backups.history', targetInput), actionContext);
                        expect(history).toMatchObject({ ok: true, result: { history: { entries: expect.arrayContaining([
                            expect.objectContaining({ action: 'backup', state: 'failed', code: failed.errorCode }),
                        ]) } } });
                        // Failed streams retain native custody until a subsequent
                        // operation observes their settlement, before this fixture ends.
                        const recovered = await executor.execute('deployments.backups.inventory',
                            buildDeploymentBackupActionInputV1('deployments.backups.inventory', targetInput),
                            { ...actionContext, actionRequestId: 'nightly-after-failed-dump' });
                        expect(recovered, JSON.stringify(recovered)).toMatchObject({ ok: true });
                        expect(backupNotice('run')).toMatchObject({ healthPhase: 'open' });
                        await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState, mode: 'success' }));
                        const nextBackup = await executor.execute('deployments.backups.run',
                            buildDeploymentBackupActionInputV1('deployments.backups.run', targetInput),
                            { ...actionContext, actionRequestId: 'nightly-recovered-dump' });
                        expect(nextBackup, JSON.stringify(nextBackup)).toMatchObject({ ok: true });
                        await vi.waitFor(() => expect(backupNotice('run')).toMatchObject({ type: 'update', healthPhase: 'recovered', resolved: false }));
                        return;
                    }
                    // #111 → #112: the repository survives a cold operation owner.
                    if (publicBackupRestore) operations = await startOperations();
                    const inventory = await executor.execute('deployments.backups.inventory',
                        buildDeploymentBackupActionInputV1('deployments.backups.inventory', targetInput),
                        { ...actionContext, actionRequestId: 'public-backup-inventory' });
                    expect(inventory, JSON.stringify(inventory)).toMatchObject({ ok: true, result: { kind: 'inventory' } });
                    if (!inventory.ok) throw new Error('Expected the selected repository inventory');
                    expect(DeploymentBackupInventoryResultV1Schema.parse(inventory.result).snapshots).toContainEqual({
                        snapshot: manifest.snapshot, source: { sourceId: 'database', kind: 'dump' }, totalBytesProcessed: manifest.totalBytesProcessed,
                        verification: { kind: 'verified', backupOperationId: captured.operationId, configRevision: manifest.configRevision } });
                    const beforeVerify = await readFile(boundary.eventsFile, 'utf8');
                    phase('backup-verify');
                    const verified = await executor.execute('deployments.backups.verify', buildDeploymentBackupActionInputV1('deployments.backups.verify', {
                        ...targetInput, backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId, level: 'manifestReadBack',
                    }), { ...actionContext, actionRequestId: 'public-backup-verify' });
                    expect(verified, JSON.stringify(verified)).toMatchObject({ ok: true, result: { kind: 'verified',
                        backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId, verified: true } });
                    const verifyEvents = (await readFile(boundary.eventsFile, 'utf8')).slice(beforeVerify.length).trim().split('\n').filter(Boolean)
                        .map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                    expect(verifyEvents.some(event => event.kind === 'postgres' || event.kind === 'nativeControl'
                        || event.kind === 'safetyBytes' || event.argv?.includes('backup'))).toBe(false);
                    if (scenario === 'public_backup_recorded_health') {
                        phase('backup-recorded-health');
                        const retained = await operations.readDeploymentBackupOperations({ target: targetInput, context: actionContext });
                        const runReceipt = retained.find(row => row.snapshot.operationId === captured.operationId)?.snapshot;
                        const verificationReceipt = retained.find(row => row.snapshot.actionId === 'deployments.backups.verify')?.snapshot;
                        if (!runReceipt?.settledAt || !verificationReceipt?.settledAt) throw new Error('Expected recorded backup and verify times');
                        expect(await readRecordedHealth()).toMatchObject({ status: 'ready', backups: {
                            lastSuccessfulBackup: { operationId: captured.operationId, completedAt: runReceipt.settledAt,
                                configRevision: 1, snapshotIds: [manifest.snapshot.snapshotId] },
                            lastVerification: { operationId: verificationReceipt.operationId, completedAt: verificationReceipt.settledAt,
                                configRevision: 1, backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId,
                                level: 'manifestReadBack', result: 'verified' } } });
                        // Docker is the genuine native boundary; fail the next repository check container.
                        await boundary.setRepositoryCheckExitCode(7);
                        const failedVerification = await executor.execute('deployments.backups.verify',
                            buildDeploymentBackupActionInputV1('deployments.backups.verify', { ...targetInput,
                                backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId, level: 'repositoryCheck' }),
                            { ...actionContext, actionRequestId: 'public-backup-verify-failed' });
                        await boundary.setRepositoryCheckExitCode(0);
                        expect(failedVerification).toMatchObject({ ok: false, errorCode: 'backup_failed' });
                        await vi.waitFor(() => expect(backupNotice('verify')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false }));
                        const beforeFailedRejoin = await docker.readInvocations();
                        const beforeFailedRejoinEvents = await readFile(boundary.eventsFile, 'utf8');
                        expect(await executor.execute('deployments.backups.verify',
                            buildDeploymentBackupActionInputV1('deployments.backups.verify', { ...targetInput,
                                backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId, level: 'repositoryCheck' }),
                            { ...actionContext, actionRequestId: 'public-backup-verify-failed' }))
                            .toMatchObject({ ok: false, errorCode: 'backup_failed', details: { step: 'repositoryCheck', code: 'backup_failed' } });
                        expect(await docker.readInvocations()).toEqual(beforeFailedRejoin);
                        expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeFailedRejoinEvents);
                        const failedReceipt = (await operations.readDeploymentBackupOperations({ target: targetInput, context: actionContext }))
                            .find(row => row.snapshot.actionId === 'deployments.backups.verify' && row.snapshot.state === 'failed')?.snapshot;
                        if (!failedReceipt?.settledAt) throw new Error('Expected the failed verification receipt');
                        expect(await readRecordedHealth()).toMatchObject({ status: 'actionNeeded', backups: {
                            lastSuccessfulBackup: { operationId: captured.operationId, completedAt: runReceipt.settledAt },
                            lastVerification: { operationId: failedReceipt.operationId, completedAt: failedReceipt.settledAt,
                                configRevision: 1, backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId,
                                level: 'repositoryCheck', result: 'failed', code: 'backup_failed', step: 'repositoryCheck' } } });
                        const historyInput = buildDeploymentBackupActionInputV1('deployments.backups.history', targetInput);
                        const beforeHistory = await docker.readInvocations();
                        const beforeHistoryEvents = await readFile(boundary.eventsFile, 'utf8');
                        for (const surface of ['ui', 'agent'] as const) {
                            expect(await executor.execute('deployments.backups.history', historyInput,
                                { ...actionContext, surface, actionRequestId: `backup-history-${surface}` }))
                                .toMatchObject({ ok: true, result: { kind: 'history', history: { entries: expect.arrayContaining([
                                    expect.objectContaining({ action: 'verify', state: 'failed', code: 'backup_failed' }),
                                    expect.objectContaining({ action: 'backup', operationId: captured.operationId, state: 'succeeded' }),
                                ]) }, lastVerification: { operationId: failedReceipt.operationId, result: 'failed' } } });
                        }
                        expect(await docker.readInvocations()).toEqual(beforeHistory);
                        expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeHistoryEvents);
                        expect(await executor.execute('deployments.backups.run',
                            buildDeploymentBackupActionInputV1('deployments.backups.run', targetInput),
                            { ...actionContext, actionRequestId: 'run-does-not-recover-verification' })).toMatchObject({ ok: true });
                        expect(backupNotice('verify')).toMatchObject({ healthPhase: 'open' });
                        expect(await executor.execute('deployments.backups.verify',
                            buildDeploymentBackupActionInputV1('deployments.backups.verify', { ...targetInput,
                                backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId, level: 'repositoryCheck' }),
                            { ...actionContext, actionRequestId: 'public-backup-verify-recovered' })).toMatchObject({ ok: true });
                        await vi.waitFor(() => expect(backupNotice('verify')).toMatchObject({ type: 'update', healthPhase: 'recovered', resolved: false }));
                        return;
                    }
                    if (publicBackupRestore) {
                        // #111: a real standalone dump exists and verifies, but the
                        // credentialed daemon factory dropped its restore handler.
                        const { configRevision: _configRevision, ...restoreTarget } = targetInput;
                        const prepareInput = { ...restoreTarget, mode: 'prepare' as const,
                            source: { kind: 'repository' as const, backupOperationId: captured.operationId, snapshotId: manifest.snapshot.snapshotId } };
                        const preparation = await executor.execute('deployments.backups.restore', prepareInput,
                            { ...actionContext, actionRequestId: 'standalone-backup-check' });
                        expect(preparation, JSON.stringify(preparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        if (!preparation.ok) throw new Error('Expected standalone backup preparation');
                        const prepared = DeploymentBackupRestoreResultV1Schema.parse(preparation.result);
                        if (prepared.kind !== 'prepared') throw new Error('Expected standalone backup preparation evidence');
                        operations = await startOperations();
                        const restoreState = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                        await writeFile(boundary.stateFile, JSON.stringify({ ...restoreState, mode: 'failure' }));
                        expect(await executor.execute('deployments.backups.restore', { ...prepareInput, mode: 'confirm',
                            prepareOperationId: prepared.operationId }, { ...actionContext, actionRequestId: 'standalone-backup-restore-failed' }))
                            .toMatchObject({ ok: true, result: { kind: 'notActivated', verified: false } });
                        expect(backupNotice('restore')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false });
                        await writeFile(boundary.stateFile, JSON.stringify({ ...JSON.parse(await readFile(boundary.stateFile, 'utf8')), mode: 'success' }));
                        const nextPreparation = await executor.execute('deployments.backups.restore', prepareInput,
                            { ...actionContext, actionRequestId: 'standalone-backup-recheck' });
                        expect(nextPreparation, JSON.stringify(nextPreparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        if (!nextPreparation.ok) throw new Error('Expected the next explicit restore preparation');
                        const nextPrepared = DeploymentBackupRestoreResultV1Schema.parse(nextPreparation.result);
                        if (nextPrepared.kind !== 'prepared') throw new Error('Expected the next restore preparation evidence');
                        expect(backupNotice('restore')).toMatchObject({ healthPhase: 'open' });
                        // The native destination changes after its admission read.
                        // An unknown result stays actionable and grants no replay.
                        if (!isRecord(nextPrepared.evidence)) throw new Error('Expected retained restore evidence');
                        const nextDestination = OwnServerRestorePreparationForHostSchema.parse(nextPrepared.evidence.native).prepared.destination;
                        if (nextDestination.adapter !== 'postgres-v1') throw new Error('Expected PostgreSQL fixture destination');
                        await boundary.setDatabaseNameObservations([JSON.parse(await readFile(boundary.stateFile, 'utf8')).names,
                            [database, nextDestination.stagingDatabase]]);
                        expect(await executor.execute('deployments.backups.restore', { ...prepareInput, mode: 'confirm',
                            prepareOperationId: nextPrepared.operationId }, { ...actionContext, actionRequestId: 'standalone-backup-restore-unknown' }))
                            .toMatchObject({ ok: true, result: { kind: 'outcome_unknown', verified: false } });
                        expect(backupNotice('restore')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false });
                        const openRestore = backupNoticeEntry('restore');
                        if (!openRestore) throw new Error('Expected the retained Restore condition');
                        if (unverifiedBackupRestore) {
                            await writeFile(boundary.stateFile, JSON.stringify({
                                ...JSON.parse(await readFile(boundary.stateFile, 'utf8')), mode: 'amcheckMissing',
                            }));
                            const unverifiedPreparation = await executor.execute('deployments.backups.restore', prepareInput,
                                { ...actionContext, actionRequestId: 'standalone-backup-check-before-unverified-restore' });
                            if (!unverifiedPreparation.ok) throw new Error(JSON.stringify(unverifiedPreparation));
                            const unverifiedPrepared = DeploymentBackupRestoreResultV1Schema.parse(unverifiedPreparation.result);
                            if (unverifiedPrepared.kind !== 'prepared') throw new Error('Expected explicit preparation before Restore');
                            expect(await executor.execute('deployments.backups.restore', { ...prepareInput, mode: 'confirm',
                                prepareOperationId: unverifiedPrepared.operationId },
                            { ...actionContext, actionRequestId: 'standalone-backup-restore-without-integrity' }))
                                .toMatchObject({ ok: true, result: { kind: 'restored', verified: false,
                                    integrity: { kind: 'unavailable', reason: 'amcheck_extension_missing' } } });
                            expect(backupNoticeEntry('restore'), 'the retained Restore condition stays open without integrity verification')
                                .toMatchObject({ artifactId: openRestore.artifactId, header: { healthPhase: 'open', resolved: false } });
                            expect(await docker.readOperationContainerIds()).toEqual([]);
                            return;
                        }
                        const finalPreparation = await executor.execute('deployments.backups.restore', prepareInput,
                            { ...actionContext, actionRequestId: 'standalone-backup-final-check' });
                        if (!finalPreparation.ok) throw new Error(JSON.stringify(finalPreparation));
                        const finalPrepared = DeploymentBackupRestoreResultV1Schema.parse(finalPreparation.result);
                        if (finalPrepared.kind !== 'prepared') throw new Error('Expected explicit preparation after unknown outcome');
                        expect(backupNotice('restore')).toMatchObject({ healthPhase: 'open' });
                        expect(await executor.execute('deployments.backups.restore', { ...prepareInput, mode: 'confirm',
                            prepareOperationId: finalPrepared.operationId }, { ...actionContext, actionRequestId: 'standalone-backup-restore' }))
                            .toMatchObject({ ok: true, result: { kind: 'restored', verified: true, nextAction: 'none' } });
                        expect(backupNoticeEntry('restore')).toMatchObject({ artifactId: openRestore.artifactId,
                            header: { type: 'update', healthPhase: 'recovered', resolved: false } });
                        expect(await docker.readOperationContainerIds()).toEqual([]);
                        return;
                    }
                    if (scenario !== 'public_backup_retention') {
                        const beforePrune = await readFile(boundary.stateFile, 'utf8');
                        expect(await executor.execute('deployments.backups.prune', buildDeploymentBackupActionInputV1('deployments.backups.prune', {
                            ...targetInput, retention: { kind: 'keepEverything' },
                        }), { ...actionContext, actionRequestId: 'public-backup-prune' }))
                            .toMatchObject({ ok: true, result: { kind: 'noop', forgottenSnapshotIds: [] } });
                        expect(await readFile(boundary.stateFile, 'utf8')).toBe(beforePrune);
                    }
                    if (scenario === 'public_backup_retention') {
                        const configuration = environment.content.backup;
                        if (!configuration || 'notNeeded' in configuration) throw new Error('Expected configured backups');
                        // The retained Home receipt and person-selected policy are storage-boundary inputs.
                        configuration.retention = { kind: 'keep', last: 1 };
                        receipt.deployment.state = 'succeeded';
                        const source = { ...sourceManifest, environmentId: environment.environment.id,
                            snapshot: { ...sourceManifest.snapshot, hostname: `happier-env-${environment.environment.id}`,
                                tags: ['happier', `env:${environment.environment.id}`, 'kind:dump', 'src:database'] } };
                        serving.content.ownServer!.preMigrationBackup = { source, sourceFormat: 'postgresCustom',
                            target: { service: 'app', adapter: 'postgres-v1', database }, configuration,
                            repository: { repository: 's3:https://fixture.invalid/backup' } };
                        const restoreInput = { ...targetInput, mode: 'prepare' as const,
                            source: { kind: 'repository' as const, snapshotId: source.snapshot.snapshotId } };
                        const { configRevision: _configRevision, ...prepareInput } = restoreInput;
                        phase('retention-prepare');
                        const preparation = await executor.execute('deployments.backups.restore', prepareInput,
                            { ...actionContext, actionRequestId: 'retention-prepare' });
                        expect(preparation, JSON.stringify(preparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        if (!preparation.ok) throw new Error('Expected retained restore preparation');
                        const prepared = DeploymentBackupRestoreResultV1Schema.parse(preparation.result);
                        if (prepared.kind !== 'prepared') throw new Error('Expected retained restore source');
                        const pruneInput = buildDeploymentBackupActionInputV1('deployments.backups.prune', {
                            ...targetInput, retention: configuration.retention });
                        await boundary.setRepositoryConfigExitCode(7);
                        expect(await executor.execute('deployments.backups.prune', pruneInput,
                            { ...actionContext, actionRequestId: 'retention-prune-failed' })).toMatchObject({ ok: false });
                        await vi.waitFor(() => expect(backupNotice('prune')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false }));
                        await boundary.setRepositoryConfigExitCode(0);
                        phase('retention-protected-prune');
                        expect(await executor.execute('deployments.backups.prune', pruneInput,
                            { ...actionContext, actionRequestId: 'retention-before-confirm' }))
                            .toMatchObject({ ok: true, result: { kind: 'noop', forgottenSnapshotIds: [] } });
                        await vi.waitFor(() => expect(backupNotice('prune')).toMatchObject({ type: 'update', healthPhase: 'recovered', resolved: false }));
                        phase('retention-confirm');
                        expect(await executor.execute('deployments.backups.restore', { ...prepareInput, mode: 'confirm',
                            prepareOperationId: prepared.operationId }, { ...actionContext, actionRequestId: 'retention-confirm' }))
                            .toMatchObject({ ok: true, result: { kind: 'restored', verified: false, nextAction: 'installAmcheckAndRunIntegrityCheck',
                                integrity: { kind: 'unavailable', reason: 'amcheck_extension_missing', nextAction: 'installAmcheckAndRunIntegrityCheck' } } });
                        phase('retention-settled-prune');
                        expect(await executor.execute('deployments.backups.prune', pruneInput,
                            { ...actionContext, actionRequestId: 'retention-after-confirm' }))
                            .toMatchObject({ ok: true, result: { kind: 'pruned', forgottenSnapshotIds: [source.snapshot.snapshotId] } });
                        phase('retention-settled');
                        expect(JSON.parse(await readFile(boundary.stateFile, 'utf8')).forgottenSnapshotIds).toEqual([source.snapshot.snapshotId]);
                        expect(await executor.execute('deployments.backups.history',
                            buildDeploymentBackupActionInputV1('deployments.backups.history', targetInput),
                            { ...actionContext, actionRequestId: 'backup-history-after-prune' }))
                            .toMatchObject({ ok: true, result: { kind: 'history', history: { entries: expect.arrayContaining([
                                expect.objectContaining({ action: 'prune', state: 'succeeded', snapshotIds: [source.snapshot.snapshotId] }),
                            ]) } } });

                        phase('retention-keep-everything');
                        await boundary.setRepositoryConfigExitCode(7);
                        expect(await executor.execute('deployments.backups.prune', pruneInput,
                            { ...actionContext, actionRequestId: 'retention-prune-before-keep-everything' })).toMatchObject({ ok: false });
                        await vi.waitFor(() => expect(backupNotice('prune')).toMatchObject({ type: 'update', healthPhase: 'open', resolved: false }));
                        const openPrune = backupNotice('prune');
                        await boundary.setRepositoryConfigExitCode(0);

                        // Home returns the new saved retention policy. Its backup and verification
                        // are produced by the same public Actions as the original failed prune.
                        environment.content.backup = { ...configuration, configRevision: 2, retention: { kind: 'keepEverything' } };
                        environment.environment.revision++;
                        const nextTarget = { ...targetInput, expectedRevision: environment.environment.revision, configRevision: 2 };
                        const nextRun = await executor.execute('deployments.backups.run',
                            buildDeploymentBackupActionInputV1('deployments.backups.run', nextTarget),
                            { ...actionContext, actionRequestId: 'retention-keep-everything-backup' });
                        expect(nextRun, JSON.stringify(nextRun)).toMatchObject({ ok: true, result: { kind: 'verified' } });
                        if (!nextRun.ok) throw new Error('Expected the new configuration to produce a backup');
                        const retainedRun = DeploymentBackupRunResultV1Schema.parse(nextRun.result);
                        const snapshot = retainedRun.manifests[0]?.snapshot;
                        if (!snapshot) throw new Error('Expected a snapshot from the new configuration');
                        expect(await executor.execute('deployments.backups.verify',
                            buildDeploymentBackupActionInputV1('deployments.backups.verify', { ...nextTarget,
                                backupOperationId: retainedRun.operationId, snapshotId: snapshot.snapshotId, level: 'manifestReadBack' }),
                            { ...actionContext, actionRequestId: 'retention-keep-everything-verify' }))
                            .toMatchObject({ ok: true, result: { kind: 'verified', configRevision: 2 } });
                        expect(backupNotice('prune')).toEqual(openPrune);
                        const beforeKeepEverything = (await readFile(boundary.eventsFile, 'utf8')).length;
                        expect(await executor.execute('deployments.backups.prune', buildDeploymentBackupActionInputV1('deployments.backups.prune', {
                            ...nextTarget, retention: { kind: 'keepEverything' },
                        }), { ...actionContext, actionRequestId: 'retention-keep-everything-noop' }))
                            .toMatchObject({ ok: true, result: { kind: 'noop', forgottenSnapshotIds: [] } });
                        const keepEverythingEvents = (await readFile(boundary.eventsFile, 'utf8')).slice(beforeKeepEverything);
                        const resticCommands = keepEverythingEvents.trim().split('\n').filter(Boolean)
                            .map(line => JSON.parse(line) as { kind: string; argv?: string[] }).filter(event => event.kind === 'restic');
                        expect(resticCommands.some(event => event.argv?.some(arg => ['config', 'snapshots', 'forget', 'prune', 'check'].includes(arg)))).toBe(false);
                        expect(backupNotice('prune'), 'Keep everything skipped repository evaluation and cannot recover the failed Prune').toEqual(openPrune);
                    }
                    expect(await docker.readOperationContainerIds()).toEqual([]);
                    return;
                }
                receipt.deployment = { ...receipt.deployment, id: 'migration-candidate', actionOperationId: 'migration-operation',
                    contentArtifactId: 'migration-content', revision: 1, state: 'running' };
                receipt.content = { ...receipt.content, ownServer: undefined, machineResults: [], steps: [] };
                request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                    context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                if (scenario === 'candidate_backup_configured_before_value') startSecretValue();
                const review = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                await docker.registerRecordedImage('restic', RESTIC_RUNTIME_V1.image, nativeRestic0191);
                const boundary = await installRestoreBoundary(root, scenario === 'candidate_backup_configured_native_failure' ? 'dumpFailure' : 'success', { toolDirectory: join(root, 'docker'),
                    environmentId: environment.environment.id });
                migrationBackupActivationCount = (await docker.readInvocations()).filter(call => call.args.includes('up')).length;
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                if (scenario === 'candidate_backup_configured_native_failure') {
                    expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'backup_failed' });
                    const headers = [...stored.values()].map(row => decodePlainArtifactStoredContent(String(row.header)));
                    expect(headers).toContainEqual(expect.objectContaining({ type: 'update', healthPhase: 'open', source: {
                        kind: 'host', topic: 'service_health', subject: { kind: 'backup', environmentId: environment.environment.id, check: 'run' },
                    } }));
                    expect(receipt.content.ownServer?.preMigrationBackup).toBeUndefined();
                    return;
                }
                expect(result, JSON.stringify({ result, failure: receipt.content.failure, steps: receipt.content.steps }))
                    .toMatchObject(scenario === 'candidate_backup_configured_failure'
                        ? { ok: false, errorCode: 'deployment_failed' } : { ok: true, state: 'running' });
                expect(receipt.content.ownServer?.preMigrationBackup).toMatchObject({ target: { database },
                    repository: { repository: `s3:https://fixture.invalid/backup/${configuredBackupPrefix(environment.content.backup)}` } });
                expect(receipt.content.steps).toContainEqual(expect.objectContaining({ id: 'own-server-migration',
                    state: scenario === 'candidate_backup_configured_failure' ? 'failed' : 'succeeded' }));
                const events = (await readFile(boundary.eventsFile, 'utf8')).trim().split('\n').filter(Boolean)
                    .map(value => JSON.parse(value) as { kind: string });
                expect(events.some(event => event.kind === 'safetyBytes')).toBe(true);
                expect(await docker.readCompletedCommand(['migrate', '--candidate-release']))
                    .toBe(scenario === 'candidate_backup_configured_failure' ? 7 : 0);
                return;
            }
            if (scenario.startsWith('native_preview_cleanup')) {
                const initial = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: initial.inputBasis };
                receipt.content.services = ['app'];
                receipt.content.onFailure = 'rollbackAll';
                await docker.seedVolume('template-postgres-data', 'template-project');
                const crashed = scenario === 'native_preview_cleanup_crash_failure';
                if (crashed) await docker.exitImage(image.configDigest, 78);
                else if (scenario.endsWith('_failure')) await docker.failImageHealth(image.configDigest);
                const provision = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                const dataVolume = `${initial.inputBasis.physicalProjectName}_shared`;
                if (scenario.endsWith('_failure')) {
                    expect(provision, JSON.stringify({ provision, failure: receipt.content.failure })).toMatchObject({ ok: false });
                    expect((await docker.readInvocations()).some(call => call.args.includes('up')),
                        JSON.stringify({ provision, failure: receipt.content.failure })).toBe(true);
                    expect(await docker.readRunningImageConfig('app')).toBeNull();
                    expect(await docker.readVolumeNames()).toEqual(['template-postgres-data']);
                    if (crashed) {
                        expect.soft(receipt.content.machineResults[0]?.steps).toEqual([
                            expect.objectContaining({ id: 'activate', state: 'failed' }),
                            expect.objectContaining({ id: 'own-server-candidate-cleanup', state: 'succeeded' }),
                        ]);
                        const logHost = { deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, 'home'),
                            serverId: homeServerIdentityId, machineId: 'machine-a', installationId: 'installation-a' };
                        const activation = await readOwnServerDeploymentStageLogs(logHost, receipt, { ref: 'activate', tail: true });
                        expect.soft(activation).toMatchObject({ kind: 'page', page: { text: expect.stringContaining('candidate failed: exit 78') } });
                        if (activation.kind === 'page') expect.soft(activation.page.text).not.toContain('Untagged:');
                        const cleanup = await readOwnServerDeploymentStageLogs(logHost, receipt, { ref: 'own-server-candidate-cleanup', tail: true });
                        expect.soft(cleanup).toMatchObject({ kind: 'page', page: { text: expect.stringContaining('Untagged:') } });
                    }
                    return;
                }
                expect(provision, JSON.stringify({ provision, failure: receipt.content.failure })).toMatchObject({ ok: true });
                expect(receipt.content.ownServer?.previewCleanup).toEqual({ machines: ['machine-a'], volumes: [
                    { machineId: 'machine-a', name: dataVolume, disposition: 'delete', confirmation: dataVolume },
                ] });
                expect(await docker.readVolumeNames()).toEqual([dataVolume, 'template-postgres-data'].sort());
                return;
            }
            if (scenario === 'public_restore' || scenario.startsWith('standalone_public_restore') || publicCopy) {
                phase('standalone-seed');
                const captureEnvironment = publicCopy ? promotionSource : environment;
                const destinationDatabase = 'copied-database';
                if (publicCopy) {
                    promotionSource.environment.id = 'copy-source-environment';
                    promotionSource.targetLinks[0].targetLink.id = 'copy-source-link';
                    promotionSource.targetLinks[0].targetLink.environmentId = promotionSource.environment.id;
                    promotionSource.targetLinks[0].targetLink.activeDeploymentId = 'source-current-release';
                    promotionSource.content.bindings = [];
                }
                const roles = ['repositoryPassword', 'accessKeyId', 'secretAccessKey'] as const;
                for (const role of roles) {
                    captureEnvironment.content.bindings.push({ purpose: 'backupDestination', configKey: 'destination', role,
                        source: { kind: 'secret', ref: formatSharedSavedSecretRefV1(role), resourceRevision: 1 } });
                    (publicCopy ? copySourceGrants : runtimeGrants).push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                        installationId: 'installation-a', environmentId: captureEnvironment.environment.id, resourceId: role, resourceRevision: 1 },
                        installationXWingPublicKey, content: { kind: 'secret', value: `private-${role}` } }));
                }
                if (publicCopy) {
                    if (scenario === 'public_restore_drill') {
                        environment.content.bindings.push({ purpose: 'dataRole', service: 'app', role: 'readOnlyPassword',
                            source: { kind: 'secret', ref: formatSharedSavedSecretRefV1('drill-read-only'), resourceRevision: 1 } });
                        runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                            installationId: 'installation-a', environmentId: environment.environment.id,
                            resourceId: 'drill-read-only', resourceRevision: 1 }, installationXWingPublicKey,
                            content: { kind: 'secret', value: 'private-drill-read-only-password' } }));
                    }
                    for (const role of roles) {
                        const resourceId = `destination-${role}`;
                        environment.content.bindings.push({ purpose: 'backupDestination', configKey: 'destination', role,
                            source: { kind: 'secret', ref: formatSharedSavedSecretRefV1(resourceId), resourceRevision: 1 } });
                        runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                            installationId: 'installation-a', environmentId: environment.environment.id, resourceId, resourceRevision: 1 },
                            installationXWingPublicKey, content: { kind: 'secret', value: `private-destination-${role}` } }));
                    }
                    if (previewCopy) {
                        const sourceValues = previewCompanion ? [{ name: 'DB_USER', value: 'source-database-user' },
                            { name: 'DB_HOST', value: 'source.invalid' }, { name: 'DB_PORT', value: '5432' }]
                            : [{ name: 'DB_USER', value: 'source-database-user' }];
                        environment.content.bindings.push(createDeploymentSecretVariableBindingV1({
                            name: 'DB_PASSWORD', phase: 'runtime', resourceId: 'review-secret', resourceRevision: 1 }));
                        for (const entry of sourceValues) {
                            const binding = { purpose: 'variable' as const, phase: 'runtime' as const, name: entry.name, grantRef: randomUUID(),
                                source: { kind: 'value' as const, value: entry.value } };
                            environment.content.bindings.push(binding);
                            runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'environmentValues', machineId: 'machine-a',
                                installationId: 'installation-a', environmentId: environment.environment.id,
                                binding: { purpose: binding.purpose, phase: binding.phase, grantRef: binding.grantRef } }, installationXWingPublicKey,
                                content: { kind: 'environmentValues', definition: binding.source,
                                    binding: { purpose: binding.purpose, phase: binding.phase, name: binding.name, grantRef: binding.grantRef } } }));
                        }
                    }
                }
                const legacyVault = scenario === 'standalone_public_restore_legacy_vault_over_quota';
                if (scenario === 'standalone_public_restore_upload' || legacyVault) {
                    environment.content = DeploymentEnvironmentContentV1Schema.parse({ ...environment.content,
                        template: { templateRef: { sourceId: 'apps', itemId: 'app', version: '1',
                            ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, services: ['app'],
                            definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                            data: { engine: 'postgres', service: 'app', logicalBackup: { adapter: 'postgres-v1', database: 'DB_NAME' } } } });
                }
                if (publicCopy || scenario === 'standalone_public_restore_upload' || legacyVault) {
                    const databaseBinding = { purpose: 'variable' as const, phase: 'runtime' as const, name: 'DB_NAME',
                        grantRef: randomUUID(),
                        source: { kind: 'value' as const, value: publicCopy ? destinationDatabase : database } };
                    environment.content.bindings.push(databaseBinding);
                    runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'environmentValues', machineId: 'machine-a',
                        installationId: 'installation-a', environmentId: environment.environment.id,
                        binding: { purpose: 'variable', phase: 'runtime', grantRef: databaseBinding.grantRef } }, installationXWingPublicKey,
                        content: { kind: 'environmentValues', definition: databaseBinding.source,
                            binding: { purpose: 'variable', phase: 'runtime', name: databaseBinding.name, grantRef: databaseBinding.grantRef } } }));
                }
                const activateDestination = async () => {
                    const initial = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                    receipt.deployment.state = 'running';
                    receipt.content.ownServer = { approvedInputBasis: initial.inputBasis };
                    const activation = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                    expect(activation, JSON.stringify(activation)).toMatchObject({ ok: true });
                    phase('standalone-seeded');
                    Object.assign(serving, structuredClone(receipt));
                    serving.deployment.state = 'succeeded';
                    environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                };
                if (!previewCopy) await activateDestination();
                else {
                    const sourceReview = await target.review({ actionId: request.actionId, input: request.input,
                        content: receipt.content, context: sourceContext });
                    serving.content.ownServer = { approvedInputBasis: sourceReview.inputBasis };
                }
                if (uploadedVolume) {
                    // Ordinary redeploy keeps the same data binding before any restore.
                    const ordinaryVolumes = receipt.content.ownServer?.sources?.flatMap(source => source.namedVolumes ?? []);
                    receipt.deployment.id = 'ordinary-redeploy-before-restore';
                    receipt.content.ownServer = { approvedInputBasis: serving.content.ownServer!.approvedInputBasis };
                    request = { ...request, receipt: { ...request.receipt, deploymentId: receipt.deployment.id } };
                    expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: true });
                    expect(receipt.content.ownServer?.sources?.flatMap(source => source.namedVolumes ?? []))
                        .toEqual(ordinaryVolumes);
                    Object.assign(serving, structuredClone(receipt));
                    serving.deployment.state = 'succeeded';
                    environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                }
                await docker.registerRecordedImage('restic', RESTIC_RUNTIME_V1.image, nativeRestic0191);
                const boundary = await installRestoreBoundary(root, uploadedVolume ? 'volumeUpload' : scenario.startsWith('standalone_public_restore') ? 'safety' : 'success',
                    { toolDirectory: join(root, 'docker'), environmentId: captureEnvironment.environment.id,
                        ...(nativePostgresql ? { archive: restoreArchive, nativePostgresql: { pgRestorePath: join(dirname(nativePostgresql.psqlPath), 'pg_restore'),
                            connectionString: nativePostgresql.connectionString('copied-database') } } : {}) });
                const capture = { source: { ...sourceManifest, environmentId: captureEnvironment.environment.id,
                    producerChecksumSha256: createHash('sha256').update(restoreArchive).digest('hex'), totalBytesProcessed: restoreArchive.length,
                    snapshot: { ...sourceManifest.snapshot, hostname: `happier-env-${captureEnvironment.environment.id}`,
                        tags: ['happier', `env:${captureEnvironment.environment.id}`, 'kind:dump', 'src:database'] } },
                    sourceFormat: 'postgresCustom' as const, target: { service: 'app', adapter: 'postgres-v1' as const, database },
                    configuration: { configRevision: 1, destinationRef: { pluginId: 'happier.backup.destinations', localId: 's3' },
                        occurrenceId: requireBackupDestinationOccurrenceId(mounted.registry), config: { endpoint: 'https://fixture.invalid', bucket: 'backup', prefix: '',
                            region: 'us-east-1', addressing: 'path' },
                        credentialBindings: roles.map(role => ({ purpose: 'backupDestination' as const, configKey: 'destination' as const, role })),
                        sources: [{ kind: 'dump' as const, sourceId: 'database', service: 'app', consistency: 'logical' as const }],
                        ownership: { environmentId: captureEnvironment.environment.id, prefix: captureEnvironment.environment.id }, retention: { kind: 'keepEverything' as const } },
                    repository: { repository: 's3:https://fixture.invalid/backup',
                        s3: { region: 'us-east-1', addressing: 'path' as const } } };
                if (legacyVault) {
                    const prefix = `accounts/${accountId}/vault`;
                    const custody = createVaultRepositoryPasswordCustody({ homeDir: root,
                        keyFile: join(root, 'device-local-secret-key.json') });
                    await custody.readOrCreate(accountId);
                    await custody.confirmRecovery(accountId);
                    const previousKeyFile = configuration.deviceLocalSecretKeyFile;
                    Reflect.set(configuration, 'deviceLocalSecretKeyFile', join(root, 'device-local-secret-key.json'));
                    onTestFinished(() => { Reflect.set(configuration, 'deviceLocalSecretKeyFile', previousKeyFile); });
                    const fetchDefault = globalThis.fetch;
                    const credentialRequests: number[] = [];
                    vi.stubGlobal('fetch', (async (url, init) => {
                        if (new URL(String(url)).pathname !== '/v1/account/backup-vault/credentials') return fetchDefault(url, init);
                        const { requestedBytes } = JSON.parse(String(init?.body)) as { requestedBytes: number };
                        credentialRequests.push(requestedBytes);
                        if (requestedBytes > 0) return Response.json({ error: 'vault_quota_exceeded' }, { status: 409 });
                        return Response.json({ endpoint: 'https://s3.us-east-005.backblazeb2.com',
                            region: 'us-east-005', bucket: 'vault-fixture', prefix,
                            accessKeyId: 'scoped-read-id', secretAccessKey: 'scoped-read-secret',
                            expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
                            usageBytes: 1025, storageBytes: 1024 });
                    }) satisfies typeof fetch);
                    onTestFinished(() => { vi.unstubAllGlobals(); });
                    environment.content.backup = { ...capture.configuration,
                        destinationRef: { ...capture.configuration.destinationRef, localId: 'happier-vault' },
                        config: {}, credentialBindings: [] };
                    const paths = ['/app.dump'];
                    const state = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                    const nativeState = { ...state, snapshot: { ...state.snapshot, paths } };
                    await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState, names: [], mode: 'success' }));
                    const input = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
                        machineId: 'machine-a', installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                        deploymentId: serving.deployment.id, expectedRevision: environment.environment.revision,
                        source: { kind: 'repository' as const, backupOperationId: 'legacy-vault-backup',
                            snapshotId: capture.source.snapshot.snapshotId } };
                    const context = { ...sourceContext, runtimeAccountId: accountId, signal: caller.signal,
                        operationAcceptance: { operationId: 'legacy-vault-prepare', accept() {} } };
                    const backup = { manifest: { ...capture.source, snapshot: { ...capture.source.snapshot, paths } } };
                    const prepared = await target.restore({ input, context, backup });
                    expect(prepared).toMatchObject({ kind: 'prepared', prepared: { source: backup.manifest,
                        destination: { hasMeaningfulData: false }, steps: [{ id: 'safety', status: 'skipped' }] } });
                    expect(credentialRequests).toEqual([0]);
                    if (prepared.kind !== 'prepared' || !('configuration' in prepared)) throw new Error('Expected legacy Vault preparation');
                    await expect(target.restore({ input: { ...input, mode: 'confirm', prepareOperationId: 'legacy-vault-prepare' },
                        context: { ...context, operationAcceptance: { operationId: 'legacy-vault-confirm', accept() {} } }, prepared }))
                        .resolves.toMatchObject({ kind: 'restored', verified: true });
                    expect(credentialRequests).toEqual([0, 0]);

                    await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState, names: [database], mode: 'safety' }));
                    await expect(target.restore({ input, backup,
                        context: { ...context, operationAcceptance: { operationId: 'legacy-vault-prepare-with-safety', accept() {} } } }))
                        .rejects.toMatchObject({ code: 'vault_quota_exceeded' });
                    expect(credentialRequests).toEqual([0, 0, 0, 1]);
                    return;
                }
                const originalRequest = request;
                if (publicCopy) {
                    const operations = createHostActionOperationRuntime({ machineId: 'machine-a', serverId: 'home',
                        custodyBinding: { serverId: 'home', installationId: 'installation-a' }, resolveAccountId: async () => accountId });
                    const copyEffects = new Set<Promise<unknown>>();
                    const trackCopyEffect = <T,>(effect: Promise<T>): Promise<T> => {
                        copyEffects.add(effect);
                        void effect.finally(() => copyEffects.delete(effect)).catch(() => undefined);
                        return effect;
                    };
                    settleBackupFixture = async () => {
                        caller.abort();
                        const scope = { accountId, machineId: 'machine-a' };
                        for (const operation of operations.store.list(scope).items)
                            operations.runner.cancel(scope, operation.operationId);
                        // Caller cancellation ends observation before admitted native effects.
                        // Settle this fixture's effects before another daemon lifetime starts.
                        await Promise.allSettled([...copyEffects]);
                    };
                    const runCopyOperation: typeof operations.runActionOperation = value => operations.runActionOperation({ ...value,
                        execute: context => trackCopyEffect(value.execute(context)) });
                    const backupTarget = { serverId: 'home', environmentId: promotionSource.environment.id,
                        targetLinkId: promotionSource.targetLinks[0].targetLink.id, machineId: 'machine-a',
                        installationId: 'installation-a', deploymentId: 'source-capture',
                        expectedRevision: promotionSource.environment.revision, configRevision: 1 };
                    const nativeSnapshot = { ...snapshot, hostname: `happier-env-${promotionSource.environment.id}`,
                        tags: ['happier', `env:${promotionSource.environment.id}`, 'kind:dump', 'src:database'] };
                    const checksumSha256 = createHash('sha256').update(restoreArchive).digest('hex');
                    const producedOperation = await runCopyOperation({ actionId: 'deployments.backups.run',
                        input: buildDeploymentBackupActionInputV1('deployments.backups.run', backupTarget),
                        context: { ...sourceContext, surface: 'ui', actionCaller: { kind: 'host' }, serverId: 'home',
                            runtimeAccountId: accountId, actionRequestId: 'public-copy-source-backup' },
                        async execute(context) {
                            const produced = await runDeploymentBackupV1({ environmentId: promotionSource.environment.id,
                                configuration: { ...capture.configuration, sources: [{ kind: 'dump', sourceId: 'database',
                                    service: 'database', consistency: 'logical' }] },
                                data: [{ engine: 'postgres', service: 'database', logicalBackup: { adapter: 'postgres-v1', database: 'DB_NAME' } }],
                                restoreTargets: [{ service: 'database', adapter: 'postgres-v1', database }],
                                access: { ...capture.repository, passwordFilePath: '/run/secrets/repository-password',
                                    credentialFiles: [{ hostPath: '/private/source-password',
                                        containerPath: '/run/secrets/repository-password', readOnly: true }], environmentVariableNames: [] },
                                signal: caller.signal,
                                // Substitute only native process results. The real producer
                                // builds the manifest and capture after payload read-back.
                                async execute(nativeRequest) {
                                    const completed = { kind: 'completed' as const, exitCode: 0, stdoutTruncated: false };
                                    if (nativeRequest.argv.includes('config')) return { ...completed,
                                        stdout: JSON.stringify({ version: 2, id: 'c'.repeat(64) }) };
                                    if (nativeRequest.argv.includes('backup')) return { ...completed,
                                        stdout: JSON.stringify({ message_type: 'summary', snapshot_id: nativeSnapshot.id,
                                            total_bytes_processed: restoreArchive.length, total_files_processed: 1 }),
                                        producer: { exitCode: 0, checksumSha256 } };
                                    if (nativeRequest.argv.includes('snapshots')) return { ...completed, stdout: JSON.stringify([nativeSnapshot]) };
                                    if (nativeRequest.argv.includes('blob')) return { ...completed,
                                        stdout: JSON.stringify({ nodes: [{ name: 'database.dump', type: 'file', size: restoreArchive.length }] }) };
                                    if (nativeRequest.argv.includes('dump')) return { ...completed, stdout: '',
                                        stdoutChecksumSha256: checksumSha256, stdoutBytes: restoreArchive.length };
                                    throw new Error('Unexpected native source backup request');
                                } });
                            return { ok: true, result: { ...produced, operationId: context.operationAcceptance!.operationId } };
                        } });
                    expect(producedOperation, JSON.stringify(producedOperation)).toMatchObject({ ok: true, result: { kind: 'verified' } });
                    if (!producedOperation.ok) throw new Error('Expected a retained source backup operation');
                    const produced = DeploymentBackupRunResultV1Schema.parse(producedOperation.result);
                    const recordedCapture = produced.restoreCaptures?.[0];
                    if (!recordedCapture) throw new Error('Expected the real backup producer to retain its restore capture');
                    // The source's current configuration and generation advance
                    // after capture. Copy still consumes the original retained bytes.
                    recoveryCapture = structuredClone(serving);
                    recoveryCapture.deployment = { ...recoveryCapture.deployment, id: 'source-capture',
                        environmentId: promotionSource.environment.id,
                        targetLinkId: promotionSource.targetLinks[0].targetLink.id,
                        actionOperationId: 'original-source-capture-operation', state: 'failed' };
                    const capturedContent = { ...recoveryCapture.content, ownServer: { ...recoveryCapture.content.ownServer,
                        preMigrationBackup: recordedCapture } };
                    const opened = readDeploymentReceiptArtifactV1(recoveryCapture.deployment, {
                        artifactId: recoveryCapture.deployment.contentArtifactId,
                        revision: { headerVersion: recoveryCapture.deployment.contentHeaderVersion,
                            bodyVersion: recoveryCapture.deployment.contentBodyVersion },
                        header: createDeploymentReceiptArtifactHeaderV1('Recorded source capture', capturedContent),
                        body: JSON.stringify(capturedContent) });
                    if (!opened.ok) throw new Error(opened.error);
                    recoveryCapture = { ...recoveryCapture, content: DeploymentOwnServerContentV1Schema.parse(opened.content) };
                    expect(recoveryCapture.content.ownServer?.preMigrationBackup).toEqual(recordedCapture);
                    promotionSource.content.backup = { ...recordedCapture.configuration, configRevision: 2,
                        config: { ...recordedCapture.configuration.config, endpoint: 'https://changed.invalid', bucket: 'changed' } };
                    if (previewCopy) {
                        const catalog: unknown = JSON.parse(await readFile(new URL('../../../../../../packages/plugins/deployment-templates/resources/registry/apps.json', import.meta.url), 'utf8'));
                        const registrySource: RegistrySourceDescriptorV1 = { id: 'apps', title: 'Apps', format: 'happier-catalog', kinds: ['app'],
                            url: 'https://apps.test/catalog.json', enabled: true, addedAt: 1, origin: { kind: 'user' }, removable: true };
                        const registry = createRegistryHostV1({ host: 'node', readSources: async () => [registrySource], http: {
                            getJson: async () => ({ ok: true, value: catalog, fetchedAt: 1 }),
                            getText: async () => { throw new Error('No text fetch'); }, getBytes: async () => { throw new Error('No binary fetch'); },
                        } });
                        const selected = REGISTRY_ACTION_OUTPUT_SCHEMAS_V1['registries.items.read'].parse(await registry.execute('registries.items.read', {
                            sourceId: 'apps', kind: 'app', itemId: 'postgresql' })).item;
                        if (selected.payload.kind !== 'app' || selected.payload.state !== 'ready') throw new Error('Expected bundled PostgreSQL');
                        const template = structuredClone(promotionSource);
                        template.environment.id = 'preview-template';
                        template.environment.purpose = 'standard';
                        template.environment.runtimeTargetLinkId = template.targetLinks[0]!.targetLink.id;
                        template.targetLinks[0]!.targetLink.environmentId = template.environment.id;
                        template.content.definition = { kind: 'repository', ref: 'main', compose: {
                            path: 'compose.yaml', profiles: [], services: previewCompanion ? ['app'] : ['app', 'database'], primaryService: 'app' } };
                        const templateRef = { sourceId: 'apps', itemId: 'postgresql', version: selected.summary.version!,
                            ref: selected.payload.ref };
                        const declaredData = prepareDeploymentTemplateInstantiationV1({ template: selected.payload.app, templateRef,
                            source: await parseNativeComposeSource(selected.payload.app.compose.document),
                            bindings: buildCatalogAppTemplateBindings(selected.payload.app).bindings });
                        if (previewCompanion) delete template.content.template;
                        else template.content.template = { ...declaredData.template, definition: template.content.definition };
                        const repositoryIdentity = { kind: 'github' as const, deployment: 'https://github.com', repository: 'owner/app' };
                        const { ownership: _sourceOwnership, ...backupConfiguration } = recordedCapture.configuration;
                        const policy = { v: 1 as const, enabled: true, forkPreviews: 'off' as const, repository: repositoryIdentity,
                            runtimeTargetLinkId: template.environment.runtimeTargetLinkId, domain: null,
                            bindingBlueprints: previewCopyReview ? [{ purpose: 'variable' as const, name: 'PUBLIC_API_ORIGIN', phase: 'runtime' as const,
                                source: { kind: 'value' as const, value: 'fixture' } }] : [], data: [{
                                kind: 'template' as const, templateRef,
                                dataExportNames: ['DATABASE_URL'], connectTo: { service: 'app' },
                                copyFrom: { environmentId: promotionSource.environment.id,
                                    targetLinkId: promotionSource.targetLinks[0]!.targetLink.id, deploymentId: 'source-capture',
                                    backupOperationId: produced.operationId, snapshotId: recordedCapture.source.snapshot.snapshotId },
                                destinationBackup: { prefix: 'previews',
                                    configuration: { ...backupConfiguration,
                                        destinationRef: { pluginId: 'happier.backup.destinations', localId: 's3' },
                                        occurrenceId: requireBackupDestinationOccurrenceId(mounted.registry),
                                        config: { endpoint: 'https://fixture.invalid', bucket: 'destination-safety', prefix: '' },
                                        sources: [{ kind: 'dump' as const, sourceId: 'destination-database', service: 'database', consistency: 'logical' as const }] },
                                    bindings: environment.content.bindings.filter(binding => binding.purpose === 'backupDestination') },
                            }] };
                        template.content.previewTemplate = policy;
                        const secretFixture = await createSavedSecretsCliHttpFixture();
                        try {
                            for (const role of roles) {
                                const resourceId = `destination-${role}`;
                                secretFixture.resources.set(resourceId, { resourceId, displayName: role, kind: 'token',
                                    encryptionMode: 'plain', revision: 1, storedContent: sealSavedSecretResourceStoredContentV1({
                                        resourceId, mode: 'plain', content: { v: 1, name: role, kind: 'token', value: `private-destination-${role}` } }) });
                            }
                            const { origin: _origin, removable: _removable, ...sourceRow } = registrySource;
                            // Spying again returns the same mock, so keep the answers underneath, not the mock itself.
                            const previousGet = vi.mocked(axios.get).getMockImplementation()!;
                            const previousPost = vi.mocked(axios.post).getMockImplementation()!;
                            const previousRequest = vi.mocked(axios.request).getMockImplementation()!;
                            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(catalog));
                            vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
                                const path = new URL(url).pathname;
                                if (previewCompanion && path === '/v1/account/encryption-mode')
                                    return { status: 200, data: { mode: 'plain' } };
                                if (previewCompanion && path === '/v1/machines/machine-a')
                                    return { status: 200, data: { machine: { id: 'machine-a', kind: 'persistent', revokedAt: null,
                                        replacedByMachineId: null, seq: 1, active: true, activeAt: 1, createdAt: 1, updatedAt: 1,
                                        metadata: encodePlainMachineStoredContent(MachinePublishedMetadataV1Schema.parse({ host: 'fixture',
                                            platform: 'linux', happyCliVersion: '0.0.0', homeDir: root, happyHomeDir: root })), metadataVersion: 1,
                                        daemonState: encodePlainMachineStoredContent({ status: 'running' }), daemonStateVersion: 1,
                                        storageMode: 'plain', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
                                        installationId: 'installation-a' } } };
                                if (path.startsWith('/v1/account/saved-secrets/'))
                                    return nativeHttp.get(`${secretFixture.origin}${path}`, config);
                                if (path === '/v1/account/entity-rows/prompt-library') return { status: 200,
                                    data: PromptLibraryRowsListResponseV1Schema.parse({ status: 'listed',
                                        rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1,
                                            content: key === 'registry-sources' ? { t: 'plain', v: { key,
                                                value: { v: 2, sources: [sourceRow], disabledSourceIds: [] } } } : null })) }) };
                                return previousGet(url, config);
                            });
                            vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) =>
                                new URL(url).pathname.startsWith('/v1/account/saved-secrets/')
                                    ? nativeHttp.post(`${secretFixture.origin}${new URL(url).pathname}`, body, config)
                                    : previousPost(url, body, config));
                            const readContent = (id: string) => {
                                const raw = stored.get(id)?.body;
                                if (typeof raw !== 'string') throw new Error(`Missing persisted Artifact ${id}`);
                                const opened: unknown = decodePlainArtifactStoredContent(raw);
                                if (!opened || typeof opened !== 'object' || !('body' in opened) || typeof opened.body !== 'string')
                                    throw new Error('Expected Artifact body');
                                return JSON.parse(opened.body) as unknown;
                            };
                            const adopt = (reference: Pick<typeof environment.environment,
                                'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'>) => {
                                environment.content = DeploymentEnvironmentContentV1Schema.parse(readContent(reference.contentArtifactId));
                                Object.assign(environment.environment, { contentArtifactId: reference.contentArtifactId,
                                    contentHeaderVersion: reference.contentHeaderVersion, contentBodyVersion: reference.contentBodyVersion });
                            };
                            const selectChild = (environmentId: unknown) => {
                                if (typeof environmentId !== 'string') throw new Error('Expected an actual child Environment id');
                                const child = previewEnvironments.get(environmentId);
                                const native = previewNativeStates.get(environmentId);
                                if (!child || !native) throw new Error(`Missing persisted child ${environmentId}`);
                                environment = child;
                                receipt = native.receipt;
                                serving = native.serving;
                                runtimeGrants = native.grants;
                            };
                            const reviewedLinkId = 'replaced-runtime-link';
                            let linkWrites = 0;
                            vi.spyOn(axios, 'request').mockImplementation(async http => {
                                const path = new URL(http.url ?? serverHttpBaseUrl).pathname;
                                const method = http.method?.toUpperCase();
                                if (path === AUTOMATION_ACTION_INDEX_HTTP_PATH_V1)
                                    return { status: 200, data: ActionAutomationIndexV1Schema.parse({ v: 1, rows: [] }) };
                                if (method === 'POST' && path === '/v1/machines/managed/actions/list')
                                    return { status: 200, data: { machines: [] } };
                                if (linkReview && method === 'POST' && path === `/v1/deployments/environments/${template.environment.id}/targets`) {
                                    const linked = DeploymentTargetLinkInputV1Schema.parse(http.data);
                                    expect(linked.replacesLinkId).toBe(template.environment.runtimeTargetLinkId);
                                    expect(linked.expectedTargetLinkRevision).toBe(template.targetLinks[0]!.targetLink.revision);
                                    expect(readContent(linked.contentArtifactId)).toEqual({});
                                    linkWrites++;
                                    return { status: 200, data: DeploymentTargetLinkResultV1Schema.parse({
                                        ok: true, environmentId: linked.environmentId, revision: template.environment.revision + 1,
                                        targetLinkId: reviewedLinkId, targetLinkRevision: 1,
                                    }) };
                                }
                                if (path.startsWith('/v1/account/saved-secrets/'))
                                    return nativeHttp.request({ ...http, url: `${secretFixture.origin}${path}` });
                                if (method === 'GET' && path.endsWith('/deployment-defaults')) return { status: 200, data: ProjectDeploymentDefaultsOutputV1Schema.parse({
                                    ok: true, projectSourceId: template.environment.projectSourceId, sourceRevision: 1, revision: 0, content: null }) };
                                if (method === 'GET' && path === `/v1/deployments/environments/${template.environment.id}`)
                                    return { status: 200, data: DeploymentEnvironmentGetResultV1Schema.parse({ ok: true, environment: template.environment,
                                        secretScope: template.secretScope,
                                        targetLinks: template.targetLinks.map(row => row.targetLink) }) };
                                if (method === 'POST' && path === '/v1/deployments/environments/access') {
                                    const input = DeploymentEnvironmentAccessInputV1Schema.parse(http.data);
                                    const ids = new Set([template.environment.id, promotionSource.environment.id, ...previewEnvironments.keys()]);
                                    return { status: 200, data: DeploymentEnvironmentAccessResultV1Schema.parse({ ok: true,
                                        items: input.environmentIds.filter(id => ids.has(id))
                                            .map(environmentId => ({ environmentId, read: true, deploy: true })) }) };
                                }
                                if (method === 'GET' && path === '/v1/deployments/environments') {
                                    const parameters = new URL(http.url!).searchParams;
                                    const selector = parameters.get('previewCompanionOfEnvironmentId');
                                    const includeDeleted = parameters.get('includeDeleted') === 'true';
                                    if (!selector) expect(new URL(http.url!).searchParams.get('previewTemplateEnvironmentId'))
                                        .toBe(template.environment.id);
                                    return { status: 200, data: DeploymentEnvironmentListResultV1Schema.parse({ ok: true,
                                        items: [...previewEnvironments.values()].map(child => child.environment)
                                            .filter(header => includeDeleted || header.deletedAtMs === undefined)
                                            .filter(header => selector ? 'previewCompanionOfEnvironmentId' in header
                                                && header.previewCompanionOfEnvironmentId === selector
                                                : header.previewTemplateEnvironmentId === template.environment.id
                                                    && header.previewPullRequestId === '17'), nextCursor: null }) };
                                }
                                const childId = path.match(/^\/v1\/deployments\/environments\/([^/]+)$/)?.[1];
                                const child = childId ? previewEnvironments.get(childId) : undefined;
                                const receiptsEnvironmentId = path.match(/^\/v1\/deployments\/environments\/([^/]+)\/deployments$/)?.[1];
                                if (method === 'GET' && receiptsEnvironmentId) {
                                    const inProgressOnly = new URL(http.url!).searchParams.get('inProgressOnly') === 'true';
                                    const inProgress = new Set(deploymentInProgressStates());
                                    return { status: 200, data: DeploymentReceiptListResultV1Schema.parse({ ok: true,
                                        items: [...previewReceipts.values()].map(saved => saved.deployment)
                                            .filter(header => header.environmentId === receiptsEnvironmentId
                                                && (!inProgressOnly || inProgress.has(header.state))), nextCursor: null }) };
                                }
                                const receiptMatch = path.match(/^\/v1\/deployments\/environments\/([^/]+)\/receipts\/([^/]+)$/);
                                const globalReceiptId = path.match(/^\/v1\/deployments\/receipts\/([^/]+)$/)?.[1];
                                if (method === 'GET' && (receiptMatch || globalReceiptId)) {
                                    const id = globalReceiptId ?? receiptMatch![2]!;
                                    const selected = previewReceipts.get(id)
                                        ?? (id === receipt.deployment.id ? receipt
                                            : id === recoveryCapture?.deployment.id ? recoveryCapture : undefined);
                                    if (!selected || receiptMatch && selected.deployment.environmentId !== receiptMatch[1])
                                        return { status: 404, data: { ok: false, error: 'deployment_unavailable' } };
                                    return { status: 200, data: DeploymentReceiptGetResultV1Schema.parse({ ok: true,
                                        deployment: selected.deployment }) };
                                }
                                if (method === 'GET' && child) return { status: 200,
                                    data: DeploymentEnvironmentGetResultV1Schema.parse({ ok: true, environment: child.environment,
                                        secretScope: child.secretScope,
                                        targetLinks: child.targetLinks.map(row => row.targetLink) }) };
                                if (method === 'POST' && path === '/v1/deployments/environments') {
                                    const created = DeploymentEnvironmentCreateStorageInputV1Schema.parse(http.data);
                                    const companionOf = 'previewCompanionOfEnvironmentId' in created
                                        ? created.previewCompanionOfEnvironmentId : undefined;
                                    if (typeof companionOf === 'string') {
                                        if (scenario === 'public_preview_companion_create_failure')
                                            return { status: 409, data: { ok: false, error: 'deployment_conflict' } };
                                        const main = previewEnvironments.get(companionOf);
                                        if (!main) throw new Error('A companion needs its actual persisted main child');
                                        environment = structuredClone(main);
                                        environment.environment.id = 'preview-companion-environment';
                                        environment.environment.purpose = 'standard';
                                        Object.assign(environment.environment, { previewCompanionOfEnvironmentId: companionOf });
                                        delete environment.environment.previewRepositoryId;
                                        delete environment.environment.previewPullRequestId;
                                        delete environment.environment.previewTargetLinkId;
                                        environment.targetLinks[0]!.targetLink.id = 'preview-companion-runtime';
                                        environment.targetLinks[0]!.targetLink.environmentId = environment.environment.id;
                                        receipt = structuredClone(receipt);
                                        receipt.deployment.environmentId = environment.environment.id;
                                        receipt.deployment.targetLinkId = environment.targetLinks[0]!.targetLink.id;
                                        serving = structuredClone(receipt);
                                        runtimeGrants = [];
                                    }
                                    adopt(created);
                                    environment.environment.purpose = typeof companionOf === 'string' ? 'standard' : 'preview';
                                    environment.environment.protection = created.protection;
                                    environment.environment.revision = 1;
                                    environment.environment.runtimeTargetLinkId = environment.targetLinks[0]!.targetLink.id;
                                    if (!created.controllerMachineId) throw new Error('Expected the created environment to name its controller');
                                    environment.environment.controllerMachineId = created.controllerMachineId;
                                    environment.environment.buildMachineId = created.buildMachineId;
                                    if (!created.preview) throw new Error('Expected the saved preview relationship');
                                    if (typeof companionOf !== 'string') {
                                        environment.environment.previewTemplateEnvironmentId = created.preview.templateEnvironmentId;
                                        environment.environment.previewRepositoryId = 'preview-repository-row';
                                        environment.environment.previewPullRequestId = created.preview.pullRequestId;
                                        environment.environment.previewTargetLinkId = created.preview.runtimeTargetLinkId;
                                    }
                                    if (!created.firstTargetLink) throw new Error('Expected native runtime creation');
                                    const { machines, ...linkReference } = created.firstTargetLink;
                                    Object.assign(environment.targetLinks[0]!.targetLink, linkReference,
                                        { machines: machines.map(member => member.machineId),
                                            members: machines.map(member => ({ ...member, state: 'active' })) });
                                    environment.targetLinks[0]!.content = DeploymentTargetLinkContentV1Schema.parse(readContent(linkReference.contentArtifactId));
                                    // This Home names the Environment itself, so the link names that one too.
                                    Object.assign(stored.get(linkReference.contentArtifactId)!, { header: encodePlainArtifactStoredContent({
                                        kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: 'Preview', environmentId: environment.environment.id }) });
                                    delete environment.targetLinks[0]!.targetLink.activeDeploymentId;
                                    previewEnvironments.set(environment.environment.id, environment);
                                    previewNativeStates.set(environment.environment.id, { receipt, serving, grants: runtimeGrants });
                                    return { status: 200, data: DeploymentEnvironmentCreateResultV1Schema.parse({ ok: true, environmentId: environment.environment.id, revision: 1,
                                        runtimeTargetLinkId: environment.environment.runtimeTargetLinkId }) };
                                }
                                if (method === 'POST' && path.endsWith('/secret-launch-admission')) {
                                    const requested = EnvironmentSecretLaunchAdmissionInputV1Schema.parse(http.data);
                                    const grants = previewNativeStates.get(requested.environmentId)?.grants
                                        ?? (requested.environmentId === promotionSource.environment.id ? copySourceGrants : undefined);
                                    if (!grants) throw new Error('Secret admission needs the actual stored Environment');
                                    const installation = { machineId: 'machine-a', installationId: 'installation-a',
                                        publicKey: Buffer.from(installationPublicKey).toString('base64url'),
                                        xWingPublicKey: Buffer.from(installationXWingPublicKey).toString('base64url') };
                                    return { status: 200, data: EnvironmentSecretLaunchAdmissionResultV1Schema.parse({ ok: true, grants,
                                        bindingPreparation: { runtimeInstallations: [installation], buildInstallation: installation } }) };
                                }
                                if (method === 'POST' && path.endsWith('/bindings')) {
                                    const id = path.match(/\/environments\/([^/]+)\/bindings$/)?.[1];
                                    if (id && previewEnvironments.has(id)) selectChild(id);
                                    const bound = DeploymentBindingsSetStorageInputV1Schema.parse(http.data);
                                    if (scenario === 'public_preview_companion_connect_failure'
                                        && environment.environment.purpose === 'preview')
                                        return { status: 409, data: { ok: false, error: 'deployment_conflict' } };
                                    adopt(bound);
                                    runtimeGrants.splice(0, runtimeGrants.length, ...bound.grants);
                                    environment.environment.revision++;
                                    return { status: 200, data: DeploymentBindingsSetResultV1Schema.parse({ ok: true, environmentId: environment.environment.id,
                                        revision: environment.environment.revision }) };
                                }
                                if (method === 'POST' && path.endsWith('/backup')) {
                                    const saved = DeploymentEnvironmentBackupSetInputV1Schema.parse(http.data);
                                    selectChild(saved.environmentId);
                                    expect(saved.expectedRevision).toBe(environment.environment.revision);
                                    adopt(saved);
                                    environment.environment.revision++;
                                    return { status: 200, data: DeploymentEnvironmentUpdateResultV1Schema.parse({ ok: true,
                                        environmentId: environment.environment.id, revision: environment.environment.revision }) };
                                }
                                if (method === 'POST' && path.endsWith('/teardown')) {
                                    const empty = DeploymentTeardownNothingDeployedInputV1Schema.parse(http.data);
                                    selectChild(empty.environmentId);
                                    expect(empty.expectedRevision).toBe(environment.environment.revision);
                                    expect([...previewReceipts.values()].filter(saved => saved.deployment.environmentId === environment.environment.id)).toEqual([]);
                                    environment.environment.revision++;
                                    previewEnvironments.delete(environment.environment.id);
                                    return { status: 200, data: DeploymentTeardownResultV1Schema.parse({ ok: true,
                                        environmentId: environment.environment.id, revision: environment.environment.revision,
                                        nothingDeployed: true, environmentRemoved: true }) };
                                }
                                if (method === 'PATCH' && child) {
                                    selectChild(child.environment.id);
                                    const updated = DeploymentEnvironmentUpdateStorageInputV1Schema.parse(http.data);
                                    adopt(updated);
                                    environment.environment.revision++;
                                    return { status: 200, data: DeploymentEnvironmentUpdateResultV1Schema.parse({ ok: true, environmentId: environment.environment.id,
                                        revision: environment.environment.revision }) };
                                }
                                if (method === 'GET' && path === `/v1/projects/sources/${template.environment.projectSourceId}`)
                                    return previousRequest(http);
                                throw new Error(`Unrepresented preview Home request ${method} ${path}`);
                            });
                            async function readHomeBoundaryFailures() {
                                return (await Promise.all(vi.mocked(axios.request).mock.results.map(async (row, index) => {
                                    if (row.type !== 'return') return null;
                                    try { await row.value; return null; }
                                    catch (error) {
                                        const call = vi.mocked(axios.request).mock.calls[index]?.[0];
                                        const issues: unknown = error && typeof error === 'object' && 'issues' in error ? error.issues : undefined;
                                        return { method: call?.method, path: new URL(call?.url ?? serverHttpBaseUrl).pathname,
                                            errorClass: error instanceof Error ? error.name : 'unknown',
                                            message: error instanceof Error && error.name === 'Error' ? error.message : undefined,
                                            paths: Array.isArray(issues) ? issues.map(issue => issue && typeof issue === 'object'
                                                && 'path' in issue ? issue.path : null) : [] };
                                    }
                                }))).filter(Boolean);
                            }
                            // The template is stored content at the Home boundary; its reader
                            // opens those exact bytes during the ordinary create Action.
                            const parentArtifact = template.environment.contentArtifactId;
                            stored.set(parentArtifact, { id: parentArtifact, ownerAccountId: accountId, access: 'owner', publicAudience: 'none',
                                encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                                header: encodePlainArtifactStoredContent({ kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Preview template' }),
                                body: encodePlainArtifactStoredContent({ body: JSON.stringify(template.content) }),
                                headerVersion: template.environment.contentHeaderVersion, bodyVersion: template.environment.contentBodyVersion,
                                seq: 1, createdAt: 1, updatedAt: 1 });
                            // Match the workflow daemon's invocation-owned Account policy.
                            const accountSettings = accountSettingsParse({ actionsSettingsV1: {
                                v: 1, approvalWaivedSurfaces: {
                                    'deployments.environments.create': ['ui'], 'deployments.bindings.set': ['ui'],
                                    'deployments.environments.update': ['ui'], 'deployments.deploy': ['ui'], 'deployments.backups.restore': ['ui'],
                                    [DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1]: ['ui'],
                                },
                            } });
                            const savedSecretOperationContext = createInvocationSavedSecretOperationContextV1({ credentials, serverHttpBaseUrl,
                                snapshot: { source: 'network', settings: accountSettings, settingsVersion: 1, loadedAtMs: 1,
                                    scopeKey: resolveAccountSettingsScopeKey(credentials), settingsSecretsReadKeys: [] }, isCurrent: async () => true });
                            const deps = createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity, savedSecretOperationContext,
                                async acquirePluginRuntimeRegistryLease() { return mounted.controller.tryAcquireRuntimeRegistry()!; },
                                readBackupOperations: (input, context) => operations.readDeploymentBackupOperations({ target: input, context }),
                                runActionOperation: runCopyOperation });
                            const previewExecutorHost = { credentials, serverId: 'home',
                                serverIdentityId: host.serverId, serverApiUrl: serverHttpBaseUrl, machineId: 'machine-a',
                                ...deps, savedSecretOperationContext, runActionOperation: runCopyOperation,
                                actionsSettingsProvider: createSnapshotActionSettingsProvider(() => {
                                    const snapshot = savedSecretOperationContext.readSnapshot();
                                    if (!snapshot) throw new Error('Expected active preview Account snapshot');
                                    return snapshot;
                                }, savedSecretOperationContext) };
                            const executor = createCliActionExecutorFromCredentials(previewExecutorHost);
                            const actionContext = { ...sourceContext, surface: 'ui' as const, actionCaller: { kind: 'host' as const },
                                machineAdmission: { ...sourceContext.machineAdmission, role: 'manage' as const },
                                externalActionTarget: { kind: 'machine' as const, machineId: 'machine-a' },
                                serverId: 'home', runtimeAccountId: accountId, signal: caller.signal, executionRunWorkflowRunId: 'preview-copy-run',
                                actionsSettings: accountSettings.actionsSettingsV1 };
                            const sourceEnrollment = AutomationEventAdmitDefinitionSelectorV1Schema.parse({ automationId: 'preview-automation',
                                triggerId: 'preview-trigger', triggerRevision: 1, sourceSelectorId: '9d5af559-2c82-4c22-b6a0-ecabce38a631' });
                            const composed = await resolveDeploymentPreviewWorkflowSourceForHost({
                                templateRef: { serverId: 'home', environmentId: template.environment.id },
                                occurrenceKey: 'preview-copy-open', executor, credentials, serverHttpBaseUrl,
                                sourceEnrollment, readCurrentPullRequest: async ({ event }) => event,
                                contributes: mounted.registry.contributes, signal: caller.signal,
                                event: { id: '17', number: 17, action: 'opened', headSha: git('rev-parse', 'HEAD'),
                                    headRef: 'feature/postgres', baseRef: 'main', baseRepository: repositoryIdentity,
                                    headRepository: repositoryIdentity, author: { id: '19', login: 'contributor', kind: 'human' },
                                    authorAssociation: 'unknown' },
                            });
                            expect(composed, JSON.stringify(composed)).toMatchObject({ kind: 'available' });
                            if (composed.kind !== 'available') throw new Error(composed.reason);
                            const previewDefinition = composed.definition;
                            expect(composed.definition.blocks.filter(block => block.kind === 'action'
                                && block.actionId === 'deployments.backups.restore')).toHaveLength(2);
                            const outputs = new Map<string, ReturnType<typeof normalizeStrictJsonValue>>();
                            const values = { inputs: {}, resolveResult: async (producer: { blockId: string }) => {
                                const output = outputs.get(producer.blockId);
                                if (output === undefined) throw new Error(`Missing owner result ${producer.blockId}`);
                                return output;
                            }, resolveWorkspace: async () => { throw new Error('Native preview has no workspace references'); } };
                            const block = (id: string): WorkflowActionLeafV1 => {
                                const selected = composed.definition.blocks.find(block => block.id === id);
                                if (selected?.kind !== 'action') throw new Error(`Missing factory Action ${id}`);
                                return selected;
                            };
                            const operands = async (action: WorkflowActionLeafV1) => Object.fromEntries(await Promise.all(
                                Object.entries(action.input).map(async ([key, value]) => [key, await resolveWorkflowActionFieldBinding(value, values)])));
                            async function readPreviewSource(action: 'synchronize' | 'closed',
                                page: ReturnType<typeof WorkflowInvocationListResultV1Schema.parse>) {
                                const previousSourcePost = vi.mocked(axios.post).getMockImplementation()!;
                                // Home stores opaque, sealed Run progress. The public reader opens
                                // the exact native outputs captured above through its ordinary codec.
                                vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
                                    if (new URL(url).pathname !== WORKFLOW_RUN_STORAGE_HTTP_PATH)
                                        return previousSourcePost(url, body, config);
                                    expect(body).toMatchObject({ operation: 'invocations.list', runId: 'preview-copy-run', progressEnvelopes: true });
                                    return { status: 200, data: { parentRevision: page.parentRevision, invocations: page.invocations,
                                        keyCensus: createPlainWorkflowRunKeyCensusFixture({ runId: 'preview-copy-run', accountId }),
                                        progressEnvelopesByInvocationId: Object.fromEntries(page.invocationDetails!.map(row => [row.index.id,
                                            serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
                                                binding: { v: 1, purpose: 'invocation_progress', accountId, runId: row.index.runId,
                                                    recordId: row.index.id, sequence: row.index.sequence, parentRecordId: row.index.parentRecordId,
                                                    memberOrdinal: row.index.memberOrdinal, attempt: row.index.attempt }, progress: row.progress }))])) } };
                                });
                                const workflowReads = createWorkflowRunActionOwner({
                                    storage: createWorkflowRunStorageClient({ token, serverHttpBaseUrl }), resolveAccountId: async () => accountId,
                                    definitions: { get: async () => { throw new Error('Preview readiness reads immutable Run captures only'); } },
                                    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
                                });
                                const invocationReads = createCliActionExecutorFromCredentials({ ...previewExecutorHost,
                                    workflowAction: async request => {
                                        if (request.actionId !== 'workflow.run.invocations.list') throw new Error('Unexpected preview Run write');
                                        return workflowReads.execute({ actionId: request.actionId,
                                            input: WorkflowActionInputSchemasV1[request.actionId].parse(request.input), context: request.context });
                                    } });
                                const sourceExecutor: typeof invocationReads = { ...invocationReads, execute: async (actionId, input, context) =>
                                    // A copy that was put back ends the Run; a refused step keeps it open for its own Retry.
                                    actionId === 'workflow.run.get' ? { ok: true, result: WorkflowRunGetResultV1Schema.parse({
                                        run: { ...createWorkflowRunStorageTestkit({ runId: 'preview-copy-run', machineId: 'machine-a', origin: { kind: 'direct' } }).run(),
                                            state: scenario === 'public_preview_copy_failure' ? 'succeeded' : 'interrupted' },
                                        callerAccess: { canEdit: true }, definition: previewDefinition, authoredDefinition: previewDefinition, checkpoint: null,
                                        acceptedContext: { startedBy: 'user', source: { kind: 'inline' }, inputs: {}, machineId: 'machine-a',
                                            executionTarget: { kind: 'session' }, materializedLeaves: [], frozenChildren: {},
                                            workspaceTarget: { project: { machineId: 'machine-a', directory: '/project', checkoutRootPath: '/project' } },
                                            origin: { kind: 'direct' } } }) } : invocationReads.execute(actionId, input, context) };
                                return resolveDeploymentPreviewWorkflowSourceForHost({
                                    templateRef: { serverId: 'home', environmentId: template.environment.id },
                                    occurrenceKey: `preview-copy-source-${action}`, executor: sourceExecutor, credentials, serverHttpBaseUrl,
                                    sourceEnrollment, readCurrentPullRequest: async ({ event }) => event,
                                    contributes: mounted.registry.contributes, signal: caller.signal,
                                    event: { id: '17', number: 17, action, headSha: git('rev-parse', 'HEAD'),
                                        headRef: 'feature/postgres', baseRef: 'main', baseRepository: repositoryIdentity, headRepository: repositoryIdentity,
                                        author: { id: '19', login: 'contributor', kind: 'human' }, authorAssociation: 'unknown' },
                                });
                            }
                            async function closePreviewChildren(page: ReturnType<typeof WorkflowInvocationListResultV1Schema.parse>,
                                nativeReceipts: readonly OwnServerDeploymentReceipt[], onlyEnvironmentId?: string) {
                                phase('preview-close-source');
                                const closing = await readPreviewSource('closed', page);
                                expect(closing, JSON.stringify(closing)).toMatchObject({ kind: 'available' });
                                if (closing.kind !== 'available') throw new Error(closing.reason);
                                const close = closing.definition;
                                const closedIds: string[] = [];
                                for (const closeAction of close?.blocks ?? []) {
                                    // The Home's own tests cover removing the emptied Environment.
                                    if (closeAction.kind === 'action' && closeAction.actionId === 'deployments.environments.delete') continue;
                                    if (closeAction.kind !== 'action' || closeAction.actionId !== 'deployments.teardown')
                                        throw new Error('Expected ordinary native close Actions');
                                    const closeInput = DeploymentTeardownRequestInputV1Schema.parse(await operands(closeAction));
                                    if (onlyEnvironmentId !== undefined && closeInput.environmentId !== onlyEnvironmentId) continue;
                                    phase(`preview-close-${closeInput.environmentId}-prepare`);
                                    selectChild(closeInput.environmentId);
                                    const deployed = nativeReceipts.find(saved => saved.deployment.environmentId === environment.environment.id
                                        && saved.content.ownServer?.previewCleanup)?.content.ownServer?.previewCleanup;
                                    expect(closeInput.volumes).toEqual(deployed?.volumes);
                                    let candidate: ReturnType<typeof DeploymentOwnServerContentV1Schema.parse> | undefined;
                                    const teardown = createOwnServerTeardownForHost({ ...host,
                                        async *readHistoryHeaders() {
                                            for (const saved of [...nativeReceipts].reverse())
                                                if (saved.deployment.environmentId === environment.environment.id) yield saved.deployment;
                                        },
                                        readBuildHistory: () => (async function* () {
                                            for (const saved of [...nativeReceipts].reverse())
                                                if (saved.deployment.environmentId === environment.environment.id) yield saved;
                                        })(), findReceipt: async () => null,
                                        createCandidate: async (selectedEnvironment, content) => {
                                            candidate = DeploymentOwnServerContentV1Schema.parse(content);
                                            const id = `preview-teardown-${selectedEnvironment.environment.id}`;
                                            stored.set(id, { id, ownerAccountId: accountId, access: 'owner', publicAudience: 'none',
                                                encryptionMode: 'plain', dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
                                                header: encodePlainArtifactStoredContent(createDeploymentReceiptArtifactHeaderV1(
                                                    selectedEnvironment.content!.name, candidate)),
                                                body: encodePlainArtifactStoredContent({ body: JSON.stringify(candidate) }),
                                                headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
                                            return { contentArtifactId: id,
                                                contentHeaderVersion: 1, contentBodyVersion: 1 };
                                        } });
                                    const prepared = await teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('This teardown must not read a Workflow invocation'); }, input: closeInput, context: actionContext });
                                    expect(prepared, JSON.stringify(prepared)).not.toHaveProperty('errorCode');
                                    if ('input' in prepared && 'nothingDeployed' in prepared.input) {
                                        expect(nativeReceipts.filter(saved => saved.deployment.environmentId === environment.environment.id)).toEqual([]);
                                        const removed = await deps.deploymentAction!(closeAction.actionId, prepared.input, actionContext);
                                        expect(removed, JSON.stringify(removed)).toMatchObject({ ok: true,
                                            nothingDeployed: true, environmentRemoved: true });
                                        outputs.set(closeAction.id, normalizeStrictJsonValue(removed));
                                        closedIds.push(environment.environment.id);
                                        continue;
                                    }
                                    if (!('input' in prepared) || !('contentArtifactId' in prepared.input) || !candidate)
                                        throw new Error('Expected canonical native teardown preparation');
                                    expect(await teardown.admit(environment, environment.targetLinks[0]!.targetLink.id,
                                        candidate, prepared.input, actionContext)).toBeNull();
                                    receipt.content = candidate;
                                    receipt.deployment = { ...receipt.deployment, id: `preview-close-${environment.environment.id}`,
                                        actionOperationId: `preview-close-operation-${environment.environment.id}`, operation: 'teardown',
                                        revision: 1, state: 'queued', contentArtifactId: prepared.input.contentArtifactId,
                                        contentHeaderVersion: 1, contentBodyVersion: 1 };
                                    phase(`preview-close-${environment.environment.id}-execute`);
                                    const closed = await trackCopyEffect(teardown.execute({ actionId: 'deployments.teardown', input: prepared.input,
                                        receipt: { ok: true, environmentId: environment.environment.id, revision: environment.environment.revision,
                                            deploymentId: receipt.deployment.id, deploymentRevision: 1, state: 'queued' },
                                        context: { ...actionContext, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } }));
                                    expect(closed, JSON.stringify(closed)).toMatchObject({ ok: true, state: 'succeeded' });
                                    outputs.set(closeAction.id, normalizeStrictJsonValue(closed));
                                    closedIds.push(environment.environment.id);
                                    phase(`preview-close-${environment.environment.id}-succeeded`);
                                }
                                return closedIds;
                            }
                            const create = block('preview-create');
                            phase('preview-main-create');
                            if (scenario !== 'public_preview_configure_failure')
                                await boundary.setRepositoryMissing('s3:https://fixture.invalid/destination-safety');
                            if (scenario === 'public_preview_configure_failure') await boundary.setRepositoryConfigExitCode(12);
                            const createActionId = ActionIdSchema.parse(linkReview ? 'deployments.targets.link' : create.actionId);
                            const replacement = { replacesLinkId: template.targetLinks[0]!.targetLink.id,
                                expectedTargetLinkRevision: template.targetLinks[0]!.targetLink.revision,
                                machines: [{ machineId: 'machine-a', installationId: 'installation-a' }] };
                            const createInput = linkReview ? { serverId: 'home', environmentId: template.environment.id,
                                expectedRevision: template.environment.revision, role: 'runtime', targetKind: 'ownServer',
                                targetId: 'own-server', requestKey: 'reviewed-stateless-move', ...replacement,
                            } : await operands(create);
                            const createContext = { ...actionContext, actionRequestId: 'native-preview-create' };
                            const created = await (async () => {
                                if (!previewCopyReview) return executor.execute(createActionId, createInput, createContext);
                                const previousFetch = vi.mocked(globalThis.fetch).getMockImplementation()!;
                                vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
                                    String(input) === `${serverHttpBaseUrl}/v1/features`
                                        ? Response.json({ features: { workflows: { enabled: true } }, capabilities: {} })
                                        : previousFetch(input, init));
                                const runId = '52bd37c4-99c6-41cf-90a5-3a1be2b1e031';
                                const invocationId = 'preview-create-invocation';
                                const requestId = `${runId}/${invocationId}/0`;
                                const authorization = { admittedPermissionCeiling: 'default' as const, principal: { kind: 'host' as const } };
                                const definition = { version: 1, inputs: [], defaults: {},
                                    blocks: [{ kind: 'action', id: create.id, actionId: createActionId, input: {} }] };
                                const origin = { kind: 'automation' as const, automationId: 'preview-automation' };
                                const accepted = WorkflowAcceptedSnapshotV1Schema.parse({ startedBy: 'trigger', authoredDefinition: definition, definition,
                                    materializedLeaves: [{ sourceKey: '$root', blockId: create.id, kind: 'action', selection: {},
                                        authoredWorkspace: { kind: 'inherit' }, executionTarget: { kind: 'session' },
                                        actionId: createActionId, actionInput: createInput, actionContract: { inputSchema: { type: 'object' }, outputSchema: {} } }],
                                    frozenChildren: {}, workDepth: 3, metadata: null, inputs: {}, machineId: 'machine-a',
                                    executionTarget: { kind: 'session' },
                                    workspaceTarget: { project: { machineId: 'machine-a', directory: repository, checkoutRootPath: repository } },
                                    source: origin, authorization });
                                const sealAccepted = (snapshot: typeof accepted) => serializeWorkflowStoredContentEnvelopeV1(
                                    sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
                                        binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId }, acceptedSnapshot: snapshot }));
                                const acceptedEnvelope = sealAccepted(accepted);
                                let permissionChanged = false;
                                const workflowStorage = createWorkflowRunStorageTestkit({ accountId, runId, machineId: 'machine-a',
                                    state: 'running', origin, acceptedEnvelope,
                                    keyCensus: createPlainWorkflowRunKeyCensusFixture({ accountId, runId }) });
                                const capturedInput = accepted.materializedLeaves[0]?.actionInput;
                                if (!capturedInput) throw new Error('Expected the captured Action input');
                                const recordedExecution = { kind: 'action' as const, actionId: createActionId, actionRequestId: requestId,
                                    localInputId: 'preview-create-input', input: capturedInput };
                                const progress = (leaf: boolean, output?: ReturnType<typeof normalizeStrictJsonValue>) => serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
                                    mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId, runId,
                                        recordId: leaf ? invocationId : 'root', sequence: leaf ? '1' : '0',
                                        parentRecordId: leaf ? 'root' : null, memberOrdinal: '0', attempt: '0' },
                                    progress: { kind: 'happier.workflow-progress.v1', blockKind: leaf ? 'action' : 'root',
                                        invocationPath: { blockId: leaf ? create.id : '$root', scope: [] }, attempt: '0',
                                        logicalInvocationRecordId: leaf ? invocationId : 'root',
                                        ...(leaf ? { execution: { ...recordedExecution, ...(output === undefined ? {} : { output }) } } : {}) } }));
                                await workflowStorage.execute({ operation: 'initialize', runId, expectedRevision: 0, checkpointEnvelope: '{}',
                                    rootInvocation: { id: 'root', contentEnvelope: progress(false) } });
                                const contentEnvelope = progress(true);
                                await workflowStorage.execute({ operation: 'invocations.admit', runId, parentAttempt: 0,
                                    expectedRevision: workflowStorage.run().revision, checkpointEnvelope: '{}',
                                    invocations: [{ id: invocationId, parentRecordId: 'root', sequence: '1', memberOrdinal: '0', contentEnvelope }] });
                                await workflowStorage.execute({ operation: 'invocations.fact', runId, invocationId, invocationAttempt: '0',
                                    expectedContentRevision: '0', expectedLifecycle: 'pending', lifecycle: 'admitting', contentEnvelope });
                                const otherPost = vi.mocked(axios.post).getMockImplementation()!;
                                vi.spyOn(axios, 'post').mockImplementation(async (url, data, config) => {
                                    if (new URL(url).pathname !== WORKFLOW_RUN_STORAGE_HTTP_PATH) return otherPost(url, data, config);
                                    const operation = data as WorkflowRunStorageOperation;
                                    const stored = await workflowStorage.execute(operation);
                                    if (permissionChanged && operation.operation === 'get') {
                                        if (!stored || typeof stored !== 'object') throw new Error('Expected the stored Workflow Run');
                                        return { status: 200, data: { ...stored,
                                            acceptedEnvelope: sealAccepted({ ...accepted, authorization: { ...authorization, admittedPermissionCeiling: 'read-only' } }),
                                        } };
                                    }
                                    return { status: 200, data: stored };
                                });
                                const signedRoot = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-preview-fixture', binding: {
                                    accountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 0 }, accountEncryptionMode: 'plain',
                                    serverIdentityId: host.serverId, machineId: 'machine-a', installationId: 'installation-a', admittedMachineRole: 'manage',
                                    actionId: createActionId, requestId, requestEnvelopeDigest: 'a'.repeat(43), target: actionContext.externalActionTarget,
                                    ...(linkReview ? { deploymentLinkAdmission: { environmentId: template.environment.id,
                                        owner: template.environment.owner, replacement } }
                                        : { deploymentPreparationAdmission: projectDeploymentPreparationAdmissionV1(createActionId, createInput) }),
                                    workflowActionOrigin: { runId, requestId },
                                } });
                                const privateKey = Buffer.concat([installationSeed, installationPublicKey]);
                                const verify = (args: { authorization: typeof signedRoot; effectActionId: string; target: typeof signedRoot.binding.target }) =>
                                    verifyExternalActionExecutionAuthorizationCurrent({ ...args, privateKey, installationId: 'installation-a', serverHttpBaseUrl });
                                const reviewPolicy = setScopedActionApprovalPreference({ settings: accountSettings.actionsSettingsV1!,
                                    actionId: createActionId, scope: { kind: 'environment', environmentId: template.environment.id },
                                    surface: 'agent', mode: 'required' });
                                const prepareRequester = (root: typeof signedRoot) => prepareRequesterAccountActionContext({
                                    authorization: root, purpose: { kind: 'external_action' }, machineId: 'machine-a',
                                    installationId: 'installation-a', installationPrivateKey: privateKey,
                                    serverId: 'home', serverIdentityId: host.serverId, serverHttpBaseUrl, ownCredentials: credentials,
                                    isCustodyCurrent: async () => true,
                                    isCurrent: () => verify({ authorization: root, effectActionId: createActionId, target: signedRoot.binding.target }),
                                    createExecutor: () => reviewExecutor,
                                });
                                const reviewExecutor: ReturnType<typeof createCliActionExecutorFromCredentials> = createCliActionExecutorFromCredentials({
                                    ...previewExecutorHost, credentials: { ...credentials, credentialProvenance: 'stored_session' },
                                    pluginActionExecutionOwner: 'current_process', externalActionMachineRequestPrivateKey: privateKey,
                                    externalActionMachineInstallationId: 'installation-a',
                                    machineActionDirectTargetTransport: { machineId: 'machine-a',
                                        async invoke() { throw new Error('Preview approval must stay on its installed controller'); } },
                                    actionsSettingsProvider: createActionSettingsProvider({ accountSettings: { ...accountSettings, actionsSettingsV1: reviewPolicy } }),
                                    prepareApprovalExecutionAuthorization: createDaemonApprovalExecutionAuthorizationPreparer({
                                        machineId: 'machine-a', serverId: 'home', serverBaseUrl: serverHttpBaseUrl,
                                        resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: 'machine-a', serverIdentityId: host.serverId }),
                                        daemonWorkSignal: caller.signal, prepareRequesterAccountContext: ({ authorization: root }) => prepareRequester(root),
                                    }),
                                    isApprovalExecutionOriginCurrent: createDaemonApprovalExecutionOriginCurrentness({
                                        accountId, machineId: 'machine-a', serverId: 'home', externalActionMachinePublicKey: installationPublicKey,
                                        resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: 'machine-a', serverIdentityId: host.serverId }),
                                        resolveTarget: async ({ target }) => target ?? null,
                                        isAccountCurrent: async () => true, listAccountApiTokens: async () => ({ tokens: [] }),
                                        verifyExternalExecutionAuthorization: verify,
                                        readWorkflowActionAdmission: createCredentialedWorkflowActionAdmissionReader({ credentials, serverHttpBaseUrl }),
                                    }),
                                });
                                const admitted = await prepareRequester(sealExternalActionRequesterAccountContextV1({
                                    authorization: signedRoot, purpose: { kind: 'external_action' }, credentials: await encodeRequesterCredentials(credentials),
                                    ...installationRecipientFixture({ publicKey: installationPublicKey }), randomBytes,
                                }));
                                if (!admitted) throw new Error('Expected signed Preview Create custody');
                                try {
                                    const { executionRunWorkflowRunId: _workflow, ...receiverContext } = createContext;
                                    const prepared = await reviewExecutor.prepare(createActionId, createInput, {
                                        ...receiverContext, surface: 'agent', authority: 'account_automation', actionRequestId: requestId,
                                        externalActionExecutionAuthorization: admitted.authorization,
                                        signExternalActionApprovalInput: ({ authorization: proof, ...effect }) =>
                                            signExternalActionApprovalInputV1({ ...effect, authorizationToken: proof.token, privateKey }),
                                    });
                                    const review = prepared.kind === 'ready' ? await prepared.invocation.run() : prepared.result;
                                    expect(review, JSON.stringify(review)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                                    if (!review.ok) throw new Error(review.errorCode);
                                    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(review.result);
                                    const approvalStore = createCliApprovalsArtifactStore({ credentials, serverHttpBaseUrl, serverId: 'home',
                                        getAccountEncryptionMode: async () => 'plain' });
                                    expect(await approvalStore.approvalsGet({ artifactId, serverId: 'home' })).toMatchObject({
                                        actionArgs: linkReview ? { replacesLinkId: replacement.replacesLinkId }
                                            : { contentArtifactId: expect.any(String), preview: { templateEnvironmentId: template.environment.id } },
                                    });
                                    expect(previewEnvironments.size).toBe(0);
                                    expect(linkWrites).toBe(0);
                                    await workflowStorage.execute({ operation: 'invocations.fact', runId, invocationId, invocationAttempt: '0',
                                        expectedContentRevision: '1', expectedLifecycle: 'admitting', lifecycle: 'waiting_for_approval',
                                        contentEnvelope: progress(true, normalizeStrictJsonValue(review.result)) });
                                    permissionChanged = changedPermission;
                                    if (scenario === 'public_preview_copy_review_changed_policy') {
                                        template.environment.revision++;
                                        template.content.previewTemplate!.enabled = false;
                                    }
                                    const decision = await reviewExecutor.execute('approval.request.decide', { artifactId, decision: 'approve',
                                        serverIdentityId: host.serverId, originServerId: 'home' }, { ...receiverContext, surface: 'cli', serverIdentityId: host.serverId, authority: 'present_user' });
                                    if (!decision.ok) return decision;
                                    const retained = await approvalStore.approvalsGet({ artifactId, serverId: 'home' });
                                    const settled = retained?.v === 2 ? retained.execution : undefined;
                                    if (linkReview) {
                                        expect(settled, JSON.stringify({ settled, failures: await readHomeBoundaryFailures() })).toMatchObject({ ok: true });
                                        expect(linkWrites).toBe(1);
                                        const store = createInMemoryWorkflowCoordinatorStore();
                                        const path = { blockId: create.id, scope: [] };
                                        const key = workflowInvocationKey({ runId, ...path, attempt: 0 });
                                        const workspace = accepted.workspaceTarget.project;
                                        await store.ensureIntent({ key, recordId: invocationId, runId, blockId: path.blockId, blockKind: 'action',
                                            memberOrdinal: '0', path, attempt: 0, acceptedAtMs: Date.now(), lifecycle: 'waiting_for_approval',
                                            workspace: { descriptor: workspace }, execution: { ...recordedExecution,
                                                output: normalizeStrictJsonValue(review.result) } });
                                        const coordinator = createWorkflowCoordinator({ store,
                                            resolveWorkspace: async () => ({ ok: true, workspace }),
                                            executeStep: async () => { throw new Error('Link does not spawn an Agent'); },
                                            action: { executor: reviewExecutor, buildContext: async () => createContext,
                                                observeRun: async () => { throw new Error('Link does not spawn a Run'); } },
                                        });
                                        expect(await coordinator.run({ ...accepted, runId })).toMatchObject({ state: 'succeeded' });
                                        expect(store.read(key)).toMatchObject({ lifecycle: 'completed', result: { targetLinkId: reviewedLinkId } });
                                        expect(linkWrites).toBe(1);
                                    }
                                    if (settled?.ok) expect(retained).toMatchObject({ executionOriginV1: { caller: { kind: 'workflowRun', runId },
                                        callerPermissionMode: 'default' } });
                                    if (!settled) throw new Error('Expected a settled Preview review');
                                    return settled.ok ? { ok: true as const, result: settled.result }
                                        : { ok: false as const, errorCode: settled.errorCode ?? 'action_failed',
                                            error: settled.error ?? 'action_failed', details: settled.details };
                                } finally {
                                    await admitted.dispose?.();
                                }
                            })();
                            if (linkReview) {
                                expect(created, JSON.stringify({ created, failures: await readHomeBoundaryFailures() }))
                                    .toMatchObject({ ok: true, result: { targetLinkId: reviewedLinkId } });
                                return;
                            }
                            if (changedPermission) {
                                expect(created, JSON.stringify(created)).toMatchObject({ ok: false, errorCode: 'approval_stale',
                                    details: { reason: 'permission_changed' } });
                                expect(previewEnvironments.size).toBe(0);
                                return;
                            }
                            if (scenario === 'public_preview_copy_review_changed_policy') {
                                expect(created, JSON.stringify(created)).toMatchObject({ ok: false, errorCode: 'deployment_conflict',
                                    details: { requiredFact: 'deploymentActionResult' } });
                                expect(previewEnvironments.size).toBe(0);
                                return;
                            }
                            // The exact PR repository owns both services. Catalog selection
                            // supplies fresh bindings and metadata without another Compose source.
                            if (!previewCompanion || created.ok) expect(environment.content.definition, JSON.stringify(created)).toEqual({
                                ...template.content.definition, ref: git('rev-parse', 'HEAD') });
                            if (previewCopyReview) {
                                expect(created, JSON.stringify({ created, failures: created.ok ? [] : await readHomeBoundaryFailures() })).toMatchObject({ ok: true });
                                expect(previewEnvironments.size).toBe(1);
                                expect(environment.content.previewProvenance).toMatchObject({ templateEnvironmentId: template.environment.id });
                                expect(environment.content.bindings).toEqual(expect.arrayContaining([
                                    expect.objectContaining({ purpose: 'variable', name: 'PUBLIC_API_ORIGIN' }),
                                ]));
                                return;
                            }
                            const mainEnvironmentId = environment.environment.id;
                            if (scenario === 'public_preview_configure_failure') {
                                expect(created, JSON.stringify(created)).toMatchObject({ ok: false, errorCode: 'backup_required', effectAttempted: true,
                                    details: { environmentId: environment.environment.id, configurationResult: { kind: 'tested', test: {
                                        kind: 'failed', reason: 'repository_password_incorrect', nativeExitCode: 12, remedy: 'review_credentials',
                                    } } } });
                                expect(environment.content.backup).toBeUndefined();
                                expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toEqual([]);
                                return;
                            }
                            expect(created, JSON.stringify({ created, generatedSecretCount: secretFixture.writes.length,
                                childPersisted: environment.environment.purpose === 'preview', revision: environment.environment.revision }))
                                .toMatchObject({ ok: true, result: previewCompanion ? { previewCompanionRequired: true }
                                    : { previewNativeData: [{ service: 'database', database: 'app' }] } });
                            if (!created.ok) throw new Error('Expected real preview child creation');
                            phase('preview-main-created');
                            outputs.set(create.id, normalizeStrictJsonValue(created.result));
                            const creationInvocations = [makeInvocation(create, await operands(create), created.result, 0)];
                            if (previewCompanion) {
                                const companion = block('preview-data-create');
                                phase('preview-companion-create');
                                const companionInput = await operands(companion);
                                expect(companionInput).toMatchObject({ purpose: 'standard', protection: 'nonProduction',
                                    previewCompanionOfEnvironmentId: mainEnvironmentId });
                                const companionCreated = await executor.execute(ActionIdSchema.parse(companion.actionId), companionInput,
                                    { ...actionContext, actionRequestId: 'native-preview-companion-create' });
                                const boundaryFailures = await readHomeBoundaryFailures();
                                const companionDiagnostic = JSON.stringify({ result: companionCreated,
                                    boundaryFailures,
                                    main: previewEnvironments.get(mainEnvironmentId)?.environment,
                                    artifactVersions: [...stored].map(([id, row]) => ({ id,
                                        headerVersion: row.headerVersion, bodyVersion: row.bodyVersion })),
                                    readPaths: vi.mocked(axios.get).mock.calls.slice(-12).map(([url]) => new URL(String(url)).pathname) });
                                if (scenario === 'public_preview_companion_create_failure') {
                                    expect(companionCreated, companionDiagnostic).toMatchObject({ ok: false,
                                        errorCode: 'deployment_conflict' });
                                    expect([...previewEnvironments.keys()]).toEqual([mainEnvironmentId]);
                                    expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toEqual([]);
                                    await docker.seedVolume('template-postgres-data', 'template-project');
                                    const mainCreatedCapture = makeInvocation(create, await operands(create), created.result, 0);
                                    const page = WorkflowInvocationListResultV1Schema.parse({ parentRevision: 1,
                                        invocations: [mainCreatedCapture.index], invocationDetails: [mainCreatedCapture] });
                                    expect(await closePreviewChildren(page, [])).toEqual([mainEnvironmentId]);
                                    expect(await docker.readVolumeNames()).toEqual(['template-postgres-data']);
                                    expect(promotionSource.targetLinks[0]!.targetLink.activeDeploymentId).toBe('source-current-release');
                                    expect(recoveryCapture.content.ownServer?.preMigrationBackup).toEqual(recordedCapture);
                                    return;
                                }
                                expect(companionCreated, companionDiagnostic).toMatchObject({ ok: true,
                                    result: { previewNativeData: [{ service: 'database', database: 'app' }],
                                        previewNativeBindings: expect.arrayContaining(['DB_HOST', 'DB_PORT'].map(name =>
                                            expect.objectContaining({ purpose: 'variable', name,
                                                source: expect.objectContaining({ kind: 'reference', environmentId: environment.environment.id }) }))) } });
                                if (!companionCreated.ok) throw new Error('Expected real catalog companion creation');
                                phase('preview-companion-created');
                                outputs.set(companion.id, normalizeStrictJsonValue(companionCreated.result));
                                creationInvocations.push(makeInvocation(companion, companionInput,
                                    companionCreated.result, creationInvocations.length));
                                expect(environment.content.definition.kind).toBe('stored');
                                expect(previewEnvironments.get(mainEnvironmentId)?.content.definition).toEqual({
                                    ...template.content.definition, ref: git('rev-parse', 'HEAD') });
                            }
                            const initializedRepositories = (JSON.parse(await readFile(boundary.stateFile, 'utf8')) as {
                                initializedRepositories?: string[];
                            }).initializedRepositories;
                            expect(initializedRepositories).toHaveLength(1);
                            const expectedRepositoryPrefix = `previews/${environment.environment.id}`;
                            expect(initializedRepositories![0]).not.toBe(recordedCapture.repository.repository);
                            expect(secretFixture.writes).toHaveLength(1);
                            expect(environment.content.template?.data).toMatchObject([{ engine: 'postgres', service: 'database' }]);
                            expect(environment.content.definition.kind).toBe(previewCompanion ? 'stored' : 'repository');
                            expect(environment.content.previewCreationRunId).toBe('preview-copy-run');
                            const nativeSource = await parseNativeComposeSource(environment.content.definition.kind === 'stored'
                                ? environment.content.definition.document : await readFile(join(repository, 'compose.yaml'), 'utf8'));
                            const pgService = environment.content.template?.data?.[0]?.service;
                            const sourceService = pgService && isRecord(nativeSource.services) ? nativeSource.services[pgService] : undefined;
                            if (!isRecord(sourceService) || typeof sourceService.image !== 'string')
                                throw new Error('The actual generated PostgreSQL service needs its registry image');
                            await docker.registerImage(pgService!, 'postgres17', { registryReferences: [sourceService.image] });
                            const nativeReceipts: OwnServerDeploymentReceipt[] = [];
                            const executeNative = async (action: WorkflowActionLeafV1, deploymentId: string) => {
                                phase(`${deploymentId}-prepare`);
                                if (action.actionId !== 'deployments.deploy') throw new Error('Expected native deployment Action');
                                const authored = await operands(action);
                                selectChild(authored.environmentId);
                                let prepareContext: ActionExecutorContext = actionContext;
                                let admittedDeploy: Awaited<ReturnType<typeof prepareRequesterAccountActionContext>> | undefined;
                                if ('whenBusy' in authored && authored.whenBusy === 'supersede') {
                                    const requestId = `preview-deploy-${deploymentId}`;
                                    const envelope = ExternalActionRequestEnvelopeSchema.parse({
                                        v: 1, requestId, target: actionContext.externalActionTarget, input: authored,
                                    });
                                    const requestEnvelopeDigest = computeExternalActionRequestEnvelopeDigestV1(envelope);
                                    const signedRoot = ExternalActionExecutionAuthorizationV1Schema.parse({
                                        v: 1, token: `signed-${requestId}`, binding: {
                                            accountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 0 }, accountEncryptionMode: 'plain',
                                            serverIdentityId: host.serverId, machineId: 'machine-a', installationId: 'installation-a', admittedMachineRole: 'manage',
                                            actionId: action.actionId, requestId, requestEnvelopeDigest, target: actionContext.externalActionTarget,
                                            deploymentPreparationAdmission: projectDeploymentPreparationAdmissionV1(action.actionId, authored),
                                            deploymentCandidatePublication: createDeploymentCandidatePublicationV1({
                                                accountId, serverIdentityId: host.serverId, actionId: action.actionId, requestId, requestEnvelopeDigest,
                                                environmentId: environment.environment.id,
                                                source: { id: environment.environment.projectSourceId, revision: 1 },
                                            }),
                                        },
                                    });
                                    const privateKey = Buffer.concat([installationSeed, installationPublicKey]);
                                    admittedDeploy = await prepareRequesterAccountActionContext({
                                        authorization: signedRoot,
                                        purpose: { kind: 'external_action' }, machineId: 'machine-a',
                                        installationId: 'installation-a', installationPrivateKey: privateKey,
                                        serverId: 'home', serverIdentityId: host.serverId, serverHttpBaseUrl, ownCredentials: credentials,
                                        isCustodyCurrent: async () => true, isCurrent: async () => true,
                                        createExecutor: () => executor,
                                    });
                                    if (!admittedDeploy) throw new Error(`Expected signed Preview Deploy custody: ${JSON.stringify(await readHomeBoundaryFailures())}`);
                                    prepareContext = { ...actionContext, externalActionExecutionAuthorization: admittedDeploy.authorization,
                                        originalActionEnvelope: envelope };
                                }
                                const prepared = await (async () => {
                                    try {
                                        return await deps.prepareDeploymentAction!({ actionId: 'deployments.deploy', input: authored, context: prepareContext });
                                    } finally { await admittedDeploy?.dispose(); }
                                })();
                                if ('errorCode' in prepared) throw new Error(JSON.stringify({ prepared,
                                    boundaryFailures: await readHomeBoundaryFailures(), nativeFailures: await docker.readFailures(),
                                    nativeCommands: (await docker.readInvocations()).slice(-8).map(call => ({ command: call.args[0],
                                        operation: call.args[0] === 'compose' ? ['config', 'create', 'up', 'start'].find(value => call.args.includes(value))
                                            : call.args[1] })) }));
                                if (!('input' in prepared)) throw new Error('Expected prepared deploy input');
                                const deployInput = DeploymentActionInputSchemasV1['deployments.deploy'].parse(prepared.input);
                                if (!('contentArtifactId' in deployInput)) throw new Error('Expected admitted deploy input');
                                receipt.content = DeploymentOwnServerContentV1Schema.parse(readContent(deployInput.contentArtifactId));
                                receipt.deployment = { ...receipt.deployment, id: deploymentId, actionOperationId: `${deploymentId}-operation`,
                                    contentArtifactId: deployInput.contentArtifactId, contentHeaderVersion: deployInput.contentHeaderVersion,
                                    contentBodyVersion: deployInput.contentBodyVersion, revision: 1, state: 'queued' };
                                request = { ...request, actionId: 'deployments.deploy', input: deployInput,
                                    receipt: { ...request.receipt, environmentId: environment.environment.id,
                                        revision: environment.environment.revision, deploymentId, deploymentRevision: 1, state: 'queued' },
                                    context: { ...actionContext, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                                phase(`${deploymentId}-execute`);
                                const result = await trackCopyEffect(target.execute(request));
                                expect(result, JSON.stringify({ result, nativeFailures: await docker.readFailures(),
                                    boundaryFailures: await readHomeBoundaryFailures() })).toMatchObject({ ok: true, state: 'succeeded' });
                                if (!result.ok || !('state' in result) || result.state !== 'succeeded') throw new Error('Expected native deployment');
                                Object.assign(serving, structuredClone(receipt));
                                previewReceipts.set(receipt.deployment.id, structuredClone(receipt));
                                nativeReceipts.push(structuredClone(receipt));
                                outputs.set(action.id, normalizeStrictJsonValue(result));
                                phase(`${deploymentId}-succeeded`);
                                return { input: authored, result };
                            };
                            const provision = block(previewCompanion ? 'preview-data-companion-provision' : 'preview-data-provision');
                            expect((await operands(provision)).services).toEqual(['database']);
                            const provisioned = await executeNative(provision, 'preview-postgres-release');
                            expect(receipt.content.services).toEqual(['database']);
                            expect(receipt.content.ownServer?.previewCleanup?.volumes).toHaveLength(1);
                            expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toHaveLength(1);
                            expect(execFileSync(process.execPath, [docker.executablePath, 'ps', '--filter',
                                'label=com.docker.compose.service=app'], { encoding: 'utf8' }).trim()).toBe('');
                            const currentAction = block('preview-data-current');
                            const current = await executor.execute(ActionIdSchema.parse(currentAction.actionId), await operands(currentAction),
                                { ...actionContext, actionRequestId: 'native-preview-current' });
                            expect(current, JSON.stringify(current)).toMatchObject({ ok: true });
                            if (!current.ok) throw new Error('Expected the public current Environment reader');
                            outputs.set(currentAction.id, normalizeStrictJsonValue(current.result));
                            const provisionedPostgres = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                            await writeFile(boundary.stateFile, JSON.stringify({ ...provisionedPostgres, names: ['app'] }));
                            let restoreFailure: unknown;
                            const restore = createDeploymentRestoreActionForHost({ serverId: 'home', machineId: 'machine-a',
                                async assertCurrent() { caller.signal.throwIfAborted(); },
                                // Transparent observation keeps the real native owner and its failure intact.
                                async restore(input) {
                                    try { return await target.restore(input); }
                                    catch (error) {
                                        const value = isRecord(error) ? error : {};
                                        const details = isRecord(value.details) ? value.details : {};
                                        restoreFailure = { errorClass: error instanceof Error ? error.name : 'unknown',
                                            code: value.code, reason: details.reason };
                                        throw error;
                                    }
                                },
                                readBackupOperations: (target, context) => operations.readDeploymentBackupOperations({ target, context }),
                                readPreparation: (operationId, context) => operations.readRestorePreparation({ operationId, context }) });
                            const restoreExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
                                resolveEnvironmentApprovalScope: deps.resolveEnvironmentApprovalScope,
                                deploymentRestore: restore, runActionOperation: runCopyOperation });
                            const prepareCopy = block('preview-copy-0-prepare');
                            const restoreInput = await operands(prepareCopy);
                            expect(restoreInput.source).toMatchObject({ kind: 'repository', origin: { environmentId: promotionSource.environment.id,
                                targetLinkId: promotionSource.targetLinks[0]!.targetLink.id } });
                            expect(restoreInput.destination).toEqual({ kind: 'database', service: 'database', database: 'app' });
                            phase('preview-copy-prepare');
                            const preparation = await restoreExecutor.execute(ActionIdSchema.parse(prepareCopy.actionId), restoreInput,
                                { ...actionContext, actionRequestId: 'native-preview-copy-prepare' });
                            const restoreEvents = (await readFile(boundary.eventsFile, 'utf8')).trim().split('\n').filter(Boolean)
                                .map(line => JSON.parse(line) as { kind: string; argv?: string[]; fixtureCode?: string });
                            expect(preparation, JSON.stringify({ preparation, restoreFailure,
                                boundaryFailures: await readHomeBoundaryFailures(), nativeFailures: await docker.readFailures(),
                                restoreEvents: restoreEvents.slice(-12).map(event => ({ kind: event.kind,
                                    command: event.argv?.[0], fixtureCode: event.fixtureCode })) }))
                                .toMatchObject({ ok: true, result: { kind: 'prepared' } });
                            if (!preparation.ok) throw new Error('Expected preview copy preparation');
                            phase('preview-copy-prepared');
                            outputs.set(prepareCopy.id, normalizeStrictJsonValue(preparation.result));
                            if (scenario === 'public_preview_copy_failure') {
                                const state = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                                await writeFile(boundary.stateFile, JSON.stringify({ ...state, mode: 'failure' }));
                            }
                            const confirm = block('preview-copy-0-confirm');
                            phase('preview-copy-confirm');
                            const restored = await restoreExecutor.execute(ActionIdSchema.parse(confirm.actionId), await operands(confirm),
                                { ...actionContext, actionRequestId: 'native-preview-copy-confirm' });
                            expect(restored, JSON.stringify(restored)).toMatchObject({ ok: true });
                            if (!restored.ok) throw new Error('Expected typed native restore result');
                            phase('preview-copy-confirmed');
                            outputs.set(confirm.id, normalizeStrictJsonValue(restored.result));
                            const full = block('preview-deploy');
                            if (!full.onlyWhen) throw new Error('Factory must guard the app behind verified copy');
                            let mayDeployApp = await evaluateWorkflowCondition(full.onlyWhen, values);
                            expect(mayDeployApp, JSON.stringify(restored.result)).toBe(scenario !== 'public_preview_copy_failure');
                            let connectionInvocation: ReturnType<typeof makeInvocation> | undefined;
                            if (previewCompanion) {
                                const connectCurrent = block('preview-data-connect-current');
                                const currentMain = await executor.execute(ActionIdSchema.parse(connectCurrent.actionId), await operands(connectCurrent),
                                    { ...actionContext, actionRequestId: 'native-preview-connect-current' });
                                expect(currentMain, JSON.stringify(currentMain)).toMatchObject({ ok: true });
                                if (!currentMain.ok) throw new Error('Expected current main revision before companion connection');
                                outputs.set(connectCurrent.id, normalizeStrictJsonValue(currentMain.result));
                                const connect = block('preview-data-connect');
                                const connectInput = await operands(connect);
                                selectChild(connectInput.environmentId);
                                const connected = await executor.execute(ActionIdSchema.parse(connect.actionId), connectInput,
                                    { ...actionContext, actionRequestId: 'native-preview-connect' });
                                if (scenario === 'public_preview_companion_connect_failure') {
                                    expect(connected, JSON.stringify(connected)).toMatchObject({ ok: false, errorCode: 'deployment_conflict' });
                                    // A failed public Action stops this sequential invocation; later Source sync
                                    // must independently refuse the copied but unconnected child.
                                    mayDeployApp = false;
                                } else {
                                    expect(connected, JSON.stringify(connected)).toMatchObject({ ok: true });
                                    if (!connected.ok) throw new Error('Expected ordinary companion reference binding');
                                    outputs.set(connect.id, normalizeStrictJsonValue(connected.result));
                                    connectionInvocation = makeInvocation(connect, connectInput, connected.result, creationInvocations.length + 2);
                                    expect(environment.environment.id).toBe(mainEnvironmentId);
                                    expect(environment.content.bindings).toEqual(expect.arrayContaining(['DB_HOST', 'DB_PORT'].map(name =>
                                        expect.objectContaining({ purpose: 'variable', name, source: expect.objectContaining({ kind: 'reference',
                                            environmentId: 'preview-companion-environment' }) }))));
                                }
                            }
                            if (mayDeployApp) await executeNative(full, 'preview-app-release');
                            if (previewCompanion && mayDeployApp) {
                                // Same-Machine references use the real local bridge, without Iroh.
                                const runtimeEnvironment = await docker.readRuntimeEnvironment('app');
                                const databaseUrl = new URL(runtimeEnvironment.DATABASE_URL!);
                                expect(databaseUrl).toMatchObject({ protocol: 'postgres:', pathname: '/app' });
                                expect(databaseUrl.hostname).not.toBe('');
                                expect(Number(databaseUrl.port)).toBeGreaterThan(0);
                            }
                            const copiedDatabase = JSON.parse(await readFile(boundary.stateFile, 'utf8')) as {
                                names: string[]; importedBytes?: number;
                            };
                            expect(copiedDatabase.names).toContain('app');
                            expect(copiedDatabase.importedBytes).toBe(restoreArchive.length);
                            expect(await docker.readVolumeNames()).toEqual(provisioned.result.previewCleanup!.volumes.map(volume => volume.name));
                            const runningDatabaseIds = execFileSync(process.execPath, [docker.executablePath, 'ps', '--filter',
                                'label=com.docker.compose.service=database'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
                            const runningDatabases = JSON.parse(execFileSync(process.execPath, [docker.executablePath,
                                'inspect', '--type', 'container', ...runningDatabaseIds], { encoding: 'utf8' })) as Array<{
                                    Mounts: Array<{ Type: string; Name: string; Destination: string }>;
                                }>;
                            expect(runningDatabases).toHaveLength(1);
                            expect(runningDatabases[0]!.Mounts.filter(mount => mount.Type === 'volume').map(mount => mount.Name))
                                .toEqual(provisioned.result.previewCleanup!.volumes.map(volume => volume.name));
                            const activations = (await docker.readInvocations()).filter(call => call.args.includes('up'));
                            expect(activations).toHaveLength(mayDeployApp ? 2 : 1);
                            expect(promotionSource.targetLinks[0]!.targetLink.activeDeploymentId).toBe('source-current-release');
                            const events = (await readFile(boundary.eventsFile, 'utf8')).trim().split('\n').filter(Boolean)
                                .map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                            expect(events.filter(event => event.kind === 'safetyBytes')).toHaveLength(1);
                            expect(events.findIndex(event => event.kind === 'safetyBytes'))
                                .toBeLessThan(events.findIndex(event => event.kind === 'imported'));
                            expect(events.filter(event => event.kind === 'restic' && event.argv?.includes(recordedCapture.repository.repository))
                                .every(event => !event.argv?.includes('backup'))).toBe(true);
                            expect(recoveryCapture.content.ownServer?.preMigrationBackup).toEqual(recordedCapture);
                            expect(JSON.parse(await readFile(boundary.stateFile, 'utf8')).archive).toBe(restoreArchive.toString('base64'));
                            function makeInvocation(action: WorkflowActionLeafV1, input: unknown, result: unknown, ordinal: number) {
                                const captured = prepareWorkflowDeploymentResultCapture(action.actionId)?.(normalizeStrictJsonValue(result));
                                if (!captured) throw new Error('Expected the actual immutable Action capture');
                                const index = { id: `native-preview-invocation-${ordinal}`, runId: 'preview-copy-run', sequence: String(ordinal),
                                    parentRecordId: null, memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'completed',
                                    createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:01.000Z' };
                                return { index, parentRevision: 1, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
                                    invocationPath: { blockId: action.id, scope: [] }, attempt: '0', logicalInvocationRecordId: index.id,
                                    execution: { kind: 'action', actionId: action.actionId, actionRequestId: `${action.id}-request`,
                                        localInputId: action.id, input, output: captured } } };
                            }
                            const capturedInvocations = [...creationInvocations,
                                makeInvocation(provision, provisioned.input, provisioned.result, creationInvocations.length),
                                makeInvocation(confirm, await operands(confirm), restored.result, creationInvocations.length + 1),
                                ...(connectionInvocation ? [connectionInvocation] : [])];
                            const page = WorkflowInvocationListResultV1Schema.parse({ parentRevision: 1,
                                invocations: capturedInvocations.map(row => row.index), invocationDetails: capturedInvocations });
                            const synchronized = await readPreviewSource('synchronize', page);
                            phase('preview-synchronized');
                            expect(synchronized, JSON.stringify(synchronized)).toMatchObject(mayDeployApp
                                || scenario === 'public_preview_copy_failure' ? { kind: 'available' } : { kind: 'refused', reason: 'restore_prepare_required' });
                            if (scenario === 'public_preview_copy_failure' && synchronized.kind === 'available') {
                                const again = synchronized.definition.blocks.flatMap(action => action.kind === 'action' ? [action] : []);
                                expect(again.map(action => action.id)).toEqual(['preview-data-provision', 'preview-data-current',
                                    'preview-copy-0-prepare', 'preview-copy-0-confirm', 'preview-deploy']);
                                expect(again.map(action => action.input.environmentId)).toEqual(again.map(() => ({ kind: 'literal', value: mainEnvironmentId })));
                            }
                            const cleanup = provisioned.result.previewCleanup;
                            if (!cleanup || cleanup.volumes.length !== 1) throw new Error('Expected exact provisioned PostgreSQL volume');
                            const pgVolume = cleanup.volumes[0]!.name;
                            await docker.seedVolume('template-postgres-data', 'template-project');
                            if (scenario === 'public_preview_companion_main_deleted') {
                                expect(await closePreviewChildren(page, nativeReceipts, mainEnvironmentId)).toEqual([mainEnvironmentId]);
                                previewEnvironments.get(mainEnvironmentId)!.environment.deletedAtMs = Date.now();
                            }
                            expect(await closePreviewChildren(page, nativeReceipts)).toEqual(
                                scenario === 'public_preview_companion_main_deleted' ? ['preview-companion-environment']
                                    : previewCompanion ? [mainEnvironmentId, 'preview-companion-environment'] : [mainEnvironmentId]);
                            expect(await docker.readVolumeNames()).not.toContain(pgVolume);
                            expect(await docker.readVolumeNames()).toContain('template-postgres-data');
                            expect(promotionSource.targetLinks[0]!.targetLink.activeDeploymentId).toBe('source-current-release');
                            expect(initializedRepositories![0]).toContain(expectedRepositoryPrefix);
                            return;
                        } finally { await secretFixture.close(); }
                    }
                    const deploymentRestore = createDeploymentRestoreActionForHost({ serverId: 'home', machineId: 'machine-a',
                        async assertCurrent() { caller.signal.throwIfAborted(); }, restore: target.restore,
                        async checkData(request, input, context) {
                            const current = await host.readEnvironment({ environmentId: input.environmentId,
                                targetLinkId: input.targetLinkId, context });
                            const execution = { host: { ...host,
                                async assertCurrent() { caller.signal.throwIfAborted(); } },
                                environment: current, installationId: input.installationId, request, context,
                                signal: caller.signal, operationId: context.operationAcceptance!.operationId };
                            if (!nativePostgresql) return executeOwnServerDatabaseOperationForHost(execution);

                            // The real launcher and query use PostgreSQL. Only the driver's close reports a fault.
                            const requireDatabaseDriver = createRequire(new URL('../../../../../../packages/databases/package.json', import.meta.url));
                            const pg = requireDatabaseDriver('pg') as { Client: { prototype: { end(): Promise<void> } } };
                            const end = pg.Client.prototype.end;
                            const close = vi.spyOn(pg.Client.prototype, 'end').mockImplementationOnce(async function (this: { end(): Promise<void> }) {
                                await end.call(this);
                                throw Object.assign(new Error('Fixture close failure'), { code: 'ECONNRESET' });
                            });
                            const warning = vi.spyOn(logger, 'warnLocalFile');
                            try {
                                const result = await executeOwnServerDatabaseOperationForHost(execution);
                                expect(result).toMatchObject({ ok: true, operation: 'statement.run', results: [{ rows: [{ cells: [{ type: 'integer', value: '1' }] }] }] });
                                expect(warning).toHaveBeenCalledWith(expect.any(String), {
                                    failureCause: expect.objectContaining({ phase: 'deployment.database.cleanup', errorCode: 'ECONNRESET' }),
                                });
                                return result;
                            } finally {
                                close.mockRestore();
                                warning.mockRestore();
                            }
                        },
                        readBackupOperations: (target, context) => {
                            expect(target).toMatchObject({ environmentId: promotionSource.environment.id,
                                targetLinkId: promotionSource.targetLinks[0].targetLink.id, machineId: 'machine-a',
                                installationId: 'installation-a', deploymentId: 'source-capture' });
                            return operations.readDeploymentBackupOperations({ target, context });
                        },
                        readPreparation: (operationId, context) => operations.readRestorePreparation({ operationId, context }) });
                    const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                        resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                        async dispatchReceipt() { throw new Error('Copy must not allocate a deployment receipt'); } });
                    const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
                        resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                        deploymentRestore, runActionOperation: value => operations.runActionOperation(value) });
                    const actionContext = { ...sourceContext, surface: 'ui' as const, actionCaller: { kind: 'host' as const },
                        serverId: 'home', runtimeAccountId: accountId,
                        actionsSettings: setScopedActionApprovalPreference({ settings: ActionsSettingsV1Schema.parse({ v: 1 }),
                            actionId: 'deployments.backups.restore', scope: { kind: 'environment', environmentId: environment.environment.id },
                            surface: 'ui', mode: 'waived' }) };
                    const restoreInput = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
                        machineId: 'machine-a', installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                        deploymentId: recoveryCapture.deployment.id,
                        source: { kind: 'repository' as const, snapshotId: recordedCapture.source.snapshot.snapshotId,
                            backupOperationId: produced.operationId, origin: { environmentId: promotionSource.environment.id,
                                targetLinkId: promotionSource.targetLinks[0].targetLink.id } },
                        expectedRevision: environment.environment.revision,
                        destination: { kind: 'database' as const, service: 'app', database: destinationDatabase } };
                    const pointer = environment.targetLinks[0].targetLink.activeDeploymentId;
                    const beforeDeploys = (await docker.readInvocations()).filter(call => call.args.includes('up')).length;
                    const destinationState = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                    await writeFile(boundary.stateFile, JSON.stringify({ ...destinationState, names: [destinationDatabase] }));
                    environment.content = DeploymentEnvironmentContentV1Schema.parse({ ...environment.content,
                        template: { templateRef: { sourceId: 'apps', itemId: 'app', version: '1',
                            ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, services: ['app'],
                            definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                            data: { engine: 'postgres', service: 'app', logicalBackup: { adapter: 'postgres-v1', database: 'DB_NAME' } } } });
                    if (scenario !== 'public_restore_drill') {
                        const beforeUnconfigured = await readFile(boundary.eventsFile, 'utf8');
                        expect(await executor.execute('deployments.backups.restore', restoreInput,
                            { ...actionContext, actionRequestId: 'public-copy-unconfigured-prepare' }))
                            .toMatchObject({ ok: false, errorCode: 'backup_required' });
                        const unconfiguredEvents = (await readFile(boundary.eventsFile, 'utf8')).slice(beforeUnconfigured.length)
                            .trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                        expect(unconfiguredEvents.filter(event => event.kind === 'safetyBytes'
                            || event.kind === 'restic' && event.argv?.includes('backup'))).toHaveLength(0);
                    }
                    environment.content = DeploymentEnvironmentContentV1Schema.parse({ ...environment.content,
                        backup: { ...recordedCapture.configuration,
                            destinationRef: { pluginId: 'happier.backup.destinations', localId: 's3' },
                            occurrenceId: requireBackupDestinationOccurrenceId(mounted.registry),
                            config: { endpoint: 'https://fixture.invalid', bucket: 'destination-safety', prefix: '' },
                            sources: [{ kind: 'dump', sourceId: 'destination-database', service: 'app', consistency: 'logical' }],
                            ownership: { environmentId: environment.environment.id, prefix: environment.environment.id } } });
                    if (scenario !== 'public_restore_drill') {
                        // A copy whose backup ran on another Machine carries the Run's result. It is a pointer: a capture
                        // naming another configuration or repository than the source's own is refused before any effect.
                        const beforeCarried = await readFile(boundary.eventsFile, 'utf8');
                        const carried = (edit: (capture: NonNullable<typeof produced.restoreCaptures>[number]) => unknown) => ({ ...restoreInput,
                            source: { ...restoreInput.source, backupOperationId: 'run-carried-backup', backup: { ...produced,
                                operationId: 'run-carried-backup', restoreCaptures: produced.restoreCaptures?.map(edit) } } });
                        for (const [requestId, edit] of [
                            ['public-copy-carried-configuration', (capture: NonNullable<typeof produced.restoreCaptures>[number]) => ({ ...capture,
                                configuration: { ...capture.configuration, config: { ...capture.configuration.config, prefix: 'elsewhere' } } })],
                            ['public-copy-carried-repository', (capture: NonNullable<typeof produced.restoreCaptures>[number]) => ({ ...capture,
                                repository: { ...capture.repository, repository: 's3:https://attacker.invalid/elsewhere' } })],
                            ['public-copy-carried-s3', (capture: NonNullable<typeof produced.restoreCaptures>[number]) => ({ ...capture,
                                repository: { ...capture.repository, s3: { ...capture.repository.s3, addressing: 'dns' as const } } })],
                        ] as const) {
                            expect(await executor.execute('deployments.backups.restore', carried(edit), { ...actionContext, actionRequestId: requestId }))
                                .toMatchObject({ ok: false, errorCode: 'stale_input' });
                        }
                        const carriedEvents = (await readFile(boundary.eventsFile, 'utf8')).slice(beforeCarried.length)
                            .trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                        const carriedEffects = carriedEvents.filter(event => event.kind === 'safetyBytes' || event.kind === 'postgres'
                            || event.kind === 'restic' && event.argv?.some(arg => arg.includes('attacker.invalid')));
                        expect(carriedEffects, JSON.stringify(carriedEffects)).toHaveLength(0);
                        // Unmodified carried S3 capture (null-prototype plugin open vs Zod strictObject) must pass prepare
                        // when the source Environment's current backup configuration matches the carried capture.
                        const advancedSourceBackup = promotionSource.content.backup;
                        promotionSource.content.backup = recordedCapture.configuration;
                        try {
                            const carriedPrepared = await executor.execute('deployments.backups.restore', carried(capture => ({
                                ...capture,
                                repository: {
                                    ...capture.repository,
                                    repository: `${capture.repository.repository}/${promotionSource.environment.id}`,
                                },
                            })),
                                { ...actionContext, actionRequestId: 'public-copy-carried-valid-prepare' });
                            expect(carriedPrepared, JSON.stringify(carriedPrepared)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        } finally {
                            promotionSource.content.backup = advancedSourceBackup;
                        }
                        const afterCarriedValid = await readFile(boundary.eventsFile, 'utf8');
                        const sourceServices = () => mounted.registry.projectManagedServices.listProjectServices()
                            .filter(handle => handle.kind === 'environment' && handle.environmentId === promotionSource.environment.id);
                        expect(sourceServices()).toHaveLength(0);
                        const preparation = await executor.execute('deployments.backups.restore', restoreInput,
                            { ...actionContext, actionRequestId: 'public-copy-prepare' });
                        expect(preparation, JSON.stringify(preparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                        if (!preparation.ok) throw new Error('Expected public copy preparation');
                        const prepared = DeploymentBackupRestoreResultV1Schema.parse(preparation.result);
                        if (prepared.kind !== 'prepared') throw new Error('Expected public copy preparation evidence');
                        expect(prepared.evidence).toMatchObject({ native: { prepared: { source: recordedCapture.source,
                            repository: recordedCapture.repository, destination: { environmentId: environment.environment.id,
                                database: destinationDatabase, databaseExists: true, hasMeaningfulData: true },
                            safetyBackup: { kind: 'verified', manifests: [expect.objectContaining({ environmentId: environment.environment.id })] } },
                            configuration: recordedCapture.configuration } });
                        const result = await executor.execute('deployments.backups.restore', { ...restoreInput,
                            mode: 'confirm', prepareOperationId: prepared.operationId },
                            { ...actionContext, actionRequestId: 'public-copy-confirm' });
                        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { kind: 'restored', verified: true } });
                        expect(copySourceAdmissions).toBeGreaterThan(0);
                        const events = (await readFile(boundary.eventsFile, 'utf8')).slice(afterCarriedValid.length).trim().split('\n')
                            .filter(Boolean).map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                        expect(events.filter(event => event.kind === 'safetyBytes')).toHaveLength(1);
                        const repositoryReads = events.filter(event => event.kind === 'restic'
                            && event.argv?.includes(recordedCapture.repository.repository));
                        expect(repositoryReads.length).toBeGreaterThan(0);
                        for (const event of repositoryReads) {
                            expect(event.argv).toContain(recordedCapture.repository.repository);
                            expect(event.argv).not.toContain('backup');
                        }
                        const destinationRepository = `s3:https://fixture.invalid/destination-safety/${configuredBackupPrefix(environment.content.backup)}`;
                        const destinationWrites = events.filter(event => event.kind === 'restic'
                            && event.argv?.includes(destinationRepository) && event.argv.includes('backup'));
                        expect(destinationWrites).toHaveLength(1);
                        expect(events.filter(event => event.kind === 'imported')).toHaveLength(1);
                        expect(JSON.parse(await readFile(boundary.stateFile, 'utf8')).names).toContain(destinationDatabase);
                        expect(environment.targetLinks[0].targetLink.activeDeploymentId).toBe(pointer);
                        expect(promotionSource.targetLinks[0].targetLink.activeDeploymentId).toBe('source-current-release');
                        expect(sourceServices()).toHaveLength(0);
                        expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toHaveLength(beforeDeploys);
                    }
                    if (scenario === 'public_restore_drill') {
                        phase('drill-source-current-start');
                        const destinationEnvironment = environment;
                        const destinationReceipt = receipt;
                        const sourceDocument = JSON.stringify({ services: { app: { image: image.registryReference,
                            environment: { DEPLOY_PASSWORD: '${DEPLOY_PASSWORD:?required}' } } } });
                        promotionSource.content.definition = { kind: 'stored', document: sourceDocument, contentRevision: 1,
                            composeDigest: `sha256:${createHash('sha256').update(sourceDocument).digest('hex')}`, profiles: [], services: ['app'] };
                        promotionSource.content.bindings.push(structuredClone(secretBinding));
                        copySourceGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                            installationId: 'installation-a', environmentId: promotionSource.environment.id,
                            resourceId: 'review-secret', resourceRevision: 1 }, installationXWingPublicKey,
                            content: { kind: 'secret', value: 'review-secret-value-sentinel' } }));
                        try {
                            environment = promotionSource;
                            receipt = structuredClone(serving);
                            receipt.deployment = { ...receipt.deployment, id: 'source-current-release',
                                environmentId: promotionSource.environment.id, targetLinkId: promotionSource.targetLinks[0].targetLink.id,
                                contentArtifactId: 'source-current-content', actionOperationId: 'source-current-operation', state: 'running' };
                            receipt.content = { ...receipt.content, sourceIntent: promotionSource.content.definition, ownServer: undefined };
                            previewReceipts.set(receipt.deployment.id, receipt);
                            const sourceRequest = { ...originalRequest, input: { ...originalRequest.input,
                                environmentId: promotionSource.environment.id, targetLinkId: promotionSource.targetLinks[0].targetLink.id,
                                deploymentId: receipt.deployment.id, contentArtifactId: receipt.deployment.contentArtifactId },
                                receipt: { ...originalRequest.receipt, deploymentId: receipt.deployment.id,
                                    contentArtifactId: receipt.deployment.contentArtifactId },
                                context: { ...originalRequest.context, operationAcceptance: {
                                    operationId: receipt.deployment.actionOperationId, accept() {} } } };
                            const sourceReview = await target.review({ actionId: sourceRequest.actionId, input: sourceRequest.input,
                                content: receipt.content, context: sourceContext });
                            phase('drill-source-current-reviewed');
                            receipt.content.ownServer = { approvedInputBasis: sourceReview.inputBasis };
                            const activatedSource = await target.executeMember({ request: sourceRequest, machineId: 'machine-a',
                                installationId: 'installation-a', phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                            expect(activatedSource, JSON.stringify(activatedSource)).toMatchObject({ ok: true });
                            phase('drill-source-current-activated');
                            previewReceipts.set(receipt.deployment.id, structuredClone(receipt));
                        } finally { environment = destinationEnvironment; receipt = destinationReceipt; }
                        const fail = (errorCode: string) => ({ ok: false as const, errorCode, error: errorCode });
                        const admission = createCliProjectAdmission({ credentials, serverId: 'home', serverHttpBaseUrl }, {
                            projectHomeId: 'home', actionHomeId: 'home', executionRunActionFailure: fail,
                        });
                        const serviceRuntime = createMachineServicesRuntime({ target: { serverId: 'home', machineId: 'machine-a' },
                            readMetadata() { throw new Error('An exact Environment list does not read Machine adoption intent'); },
                            captureMetadataPort() { throw new Error('Drills do not change Machine adoption intent'); } });
                        const machine = createCliMachineResourceActionDeps({ credentials, token, serverIdentityId: 'home', serverHttpBaseUrl,
                            machineActionDirectTargetTransport: { machineId: 'machine-a', machineServiceAction: value => serviceRuntime.execute(value),
                                async invoke() { throw new Error('The local drill must use the mounted native service owner'); } },
                        }, { ...admission, projectHomeId: 'home', readEnvironmentAccess: storage.readEnvironmentAccess,
                            observeEnvironmentAccessChanges: storage.observeEnvironmentAccessChanges,
                            resolveServerRequestHeaders: () => ({ Authorization: `Bearer ${token}` }),
                            async callMachineAction() { throw new Error('The retained drill never forwards to another Machine'); },
                            executionRunActionFailure: fail });
                        const backup = createDeploymentBackupActionForHost({ serverId: 'home', machineId: 'machine-a',
                            async assertCurrent() { caller.signal.throwIfAborted(); }, backup: target.backup,
                            readBackupOperations: (target, context) => operations.readDeploymentBackupOperations({ target, context }) });
                        const drillExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...machine,
                            resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                            deploymentRestore, deploymentBackupAction: backup,
                            deploymentAction: async () => { throw new Error('Drill must not create or deploy an Environment'); },
                            runActionOperation: operations.runActionOperation });
                        const scheduledRestoreSettings = setScopedActionApprovalPreference({ settings: actionContext.actionsSettings,
                            actionId: 'deployments.backups.restore', scope: { kind: 'environment', environmentId: environment.environment.id },
                            surface: 'agent', mode: 'waived' });
                        const drillContext = { ...actionContext, surface: 'agent' as const, authority: 'account_automation' as const,
                            actionsSettings: setScopedActionApprovalPreference({
                            settings: scheduledRestoreSettings, actionId: 'machines.services.control',
                            scope: { kind: 'environment', environmentId: environment.environment.id }, surface: 'agent', mode: 'waived',
                        }) };
                        const grantsBefore = structuredClone({ runtimeGrants, copySourceGrants });
                        const definition = createRestoreDrillWorkflowV1();
                        const inputs = { backupTarget, restoreSource: restoreInput.source,
                            drillTarget: { ...restoreInput, ...(pointer ? { deploymentId: pointer } : {}) }, restoreDestination: restoreInput.destination,
                            verificationLevel: 'manifestReadBack', dataCheck: {
                                target: { kind: 'deployment_service' as const,
                                    environment: { serverId: 'home', projectSourceId: environment.environment.projectSourceId,
                                        environmentId: environment.environment.id }, deploymentId: pointer ?? restoreInput.deploymentId,
                                    targetLinkId: restoreInput.targetLinkId, serviceId: restoreInput.destination.service,
                                    database: restoreInput.destination.database },
                                statement: { sql: 'SELECT COUNT(*) AS restored_rows FROM recovered_fixture', parameters: [] } } };
                        expect(environment.environment.id).not.toBe(promotionSource.environment.id);
                        const currentVerification = await completedNativeAction(operations, await drillExecutor.execute('deployments.backups.verify', {
                            ...backupTarget, deploymentId: promotionSource.targetLinks[0].targetLink.activeDeploymentId,
                            backupOperationId: produced.operationId, snapshotId: recordedCapture.source.snapshot.snapshotId,
                            level: 'manifestReadBack',
                        }, { ...drillContext, actionRequestId: 'verify-retained-source-on-current-generation' }), accountId, caller.signal);
                        phase('drill-source-retained-verified');
                        expect(currentVerification, JSON.stringify(currentVerification)).toMatchObject({ ok: true,
                            result: { kind: 'verified', snapshotId: recordedCapture.source.snapshot.snapshotId } });
                        try {
                            for (let iteration = 0; iteration < 3; iteration++) {
                                const unavailableSnapshot = iteration === 2;
                                const store = createInMemoryWorkflowCoordinatorStore();
                                const coordinator = createTestWorkflowCoordinator({ store,
                                    resolveWorkspace: async () => ({ ok: true, workspace: { machineId: 'machine-a', directory: root, checkoutRootPath: root } }),
                                    executeStep: async () => { throw new Error('Drills use native Actions and no agent Session'); },
                                    action: { executor: drillExecutor, buildContext: async execution => ({ ...drillContext, ...buildWorkflowActionContext(execution) }),
                                        observeRun: async () => { throw new Error('Drills do not create agent Runs'); } } });
                                const drilled = await coordinator.run({ runId: `persistent-restore-drill-${iteration}`, definition,
                                    inputs: unavailableSnapshot ? { ...inputs, restoreSource: { ...inputs.restoreSource,
                                        snapshotId: 'b'.repeat(64) } } : inputs,
                                    executionTarget: { kind: 'detached_run' },
                                    authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
                                    automationCause: { kind: 'trigger', triggerId: AutomationTriggerIdSchema.parse('restore-drill'), triggerRevision: 1,
                                        triggerKind: 'schedule', occurrenceKey: AutomationOccurrenceKeyV1Schema.parse(createHash('sha256').update(String(iteration)).digest('base64url')), occurredAt: iteration + 2,
                                        evidence: { scheduledFor: iteration + 2 } }, signal: caller.signal });
                                phase(`drill-iteration-${iteration}-settled`);
                                const diagnostics = { invocations: store.list().map(row => ({
                                    blockId: row.blockId, lifecycle: row.lifecycle, reason: row.reason,
                                    failureCause: row.failureCause,
                                })) };
                                expect(drilled, JSON.stringify(diagnostics)).toMatchObject({ state: unavailableSnapshot ? 'failed' : 'succeeded' });
                                for (const blockId of unavailableSnapshot ? ['cleanupServices', 'stopService']
                                    : ['verify', 'prepareRestore', 'confirmRestore', 'stopService']) {
                                    expect(store.list().find(row => row.blockId === blockId), JSON.stringify(diagnostics))
                                        .toMatchObject({ lifecycle: 'completed' });
                                }
                                if (unavailableSnapshot) {
                                    expect(store.list().find(row => row.blockId === 'verify')).toMatchObject({
                                        lifecycle: 'failed', reason: 'backup_required',
                                    });
                                    expect(store.list().some(row => row.blockId === 'confirmRestore')).toBe(false);
                                } else expect(store.list().find(row => row.blockId === 'confirmRestore'),
                                    JSON.stringify(store.list().find(row => row.blockId === 'confirmRestore')?.result)).toMatchObject({
                                    result: { kind: 'restored', verified: true, evidence: { dataCheck: { ok: true, operation: 'statement.run', results: [{
                                        columns: [{ name: 'restored_rows' }], rows: [{ cells: [{ type: 'integer', value: '1' }] }],
                                        completeness: { complete: true },
                                    }] } } },
                                });
                                expect(execFileSync(process.execPath, [docker.executablePath, 'ps', '--filter',
                                    `label=com.docker.compose.project=${serving.content.ownServer!.approvedInputBasis.physicalProjectName}`, '--filter',
                                    'label=com.docker.compose.service=app'], { encoding: 'utf8' }).trim()).toBe('');
                                expect({ runtimeGrants, copySourceGrants }).toEqual(grantsBefore);
                                expect(environment.targetLinks[0].targetLink.activeDeploymentId).toBe(pointer);
                                expect(promotionSource.targetLinks[0].targetLink.activeDeploymentId).toBe('source-current-release');
                            }
                        } finally { await serviceRuntime.dispose(); }
                    }
                    return;
                }
                if (scenario === 'public_restore') for (const mode of ['unknown', 'otherEnvironment', 'foreignSnapshot', 'noBackup', 'placeChanged', 'nativeFailure', 'recorded'] as const) {
                    // The backups moved between the failed migration and the way back; the current credentials open the new place.
                    environment.content.backup = mode !== 'placeChanged' ? capture.configuration : { ...capture.configuration,
                        configRevision: 2, config: { ...capture.configuration.config, bucket: 'moved' } };
                    recoveryCapture = structuredClone(serving);
                    recoveryCapture.deployment = { ...recoveryCapture.deployment, id: 'failed-migration', state: 'failed' };
                    recoveryCapture.content.ownServer!.preMigrationBackup = structuredClone(capture);
                    if (mode === 'otherEnvironment') recoveryCapture.deployment.environmentId = 'other-environment';
                    if (mode === 'foreignSnapshot') recoveryCapture.content.ownServer!.preMigrationBackup!.source.snapshot.tags = ['happier', 'env:foreign'];
                    if (mode === 'noBackup') delete recoveryCapture.content.ownServer!.preMigrationBackup;
                    receipt.deployment = { ...receipt.deployment, id: `recovery-${mode}`, actionOperationId: `recovery-${mode}`,
                        contentArtifactId: `content-${mode}`, revision: 1, state: 'running' };
                    receipt.content = structuredClone(serving.content);
                    receipt.content.ownServer = { approvedInputBasis: serving.content.ownServer!.approvedInputBasis };
                    receipt.content.steps = [];
                    request = { ...originalRequest, actionId: 'deployments.rollback', input: { ...originalRequest.input,
                        contentArtifactId: receipt.deployment.contentArtifactId, deploymentId: serving.deployment.id,
                        restoreBackupId: mode === 'unknown' ? 'f'.repeat(64) : capture.source.snapshot.snapshotId },
                        receipt: { ...originalRequest.receipt, deploymentId: receipt.deployment.id, state: 'running' },
                        context: { ...originalRequest.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                    if (mode === 'nativeFailure' || mode === 'recorded') {
                        const nativeState = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                        await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState,
                            mode: mode === 'nativeFailure' ? 'failure' : 'success' }));
                    }
                    const before = (await docker.readInvocations()).filter(call => call.args.includes('up')).length;
                    const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                    expect(result).toMatchObject(mode === 'recorded' ? { ok: true } : mode === 'nativeFailure' ? { ok: false } : {
                        ok: false, errorCode: mode === 'otherEnvironment' ? 'stale_input'
                            : mode === 'placeChanged' ? 'backup_destination_changed' : 'backup_required' });
                    expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toHaveLength(before + (mode === 'recorded' ? 1 : 0));
                    if (mode === 'nativeFailure' || mode === 'recorded') {
                        const headers = [...stored.values()].map(row => decodePlainArtifactStoredContent(String(row.header)));
                        expect(headers).toContainEqual(expect.objectContaining({ type: 'update',
                            healthPhase: mode === 'nativeFailure' ? 'open' : 'recovered', source: {
                                kind: 'host', topic: 'service_health', subject: { kind: 'backup',
                                    environmentId: environment.environment.id, check: 'restore' },
                            } }));
                    }
                    if (mode === 'nativeFailure') {
                        failedRollback = structuredClone(receipt);
                        failedRollback.deployment.state = 'failed';
                    }
                    if (mode === 'recorded') {
                        expect(failedRollback?.content.steps).toContainEqual(expect.objectContaining({
                            id: 'own-server-database-restore', state: 'failed',
                        }));
                        expect(receipt.content.steps).toContainEqual({ id: 'own-server-database-restore', label: 'Restore recorded database backup', state: 'succeeded' });
                        expect(JSON.parse(await readFile(boundary.stateFile, 'utf8')).names).toContain(database);
                        const events = (await readFile(boundary.eventsFile, 'utf8')).trim().split('\n').map(value => JSON.parse(value));
                        expect(events.some(value => value.kind === 'restic' && value.argv.includes(capture.source.snapshot.snapshotId))).toBe(true);
                        expect(events.filter(value => value.kind === 'runtimePull')).toHaveLength(1);
                    }
                }
                if (scenario === 'public_restore') return;
                recoveryCapture = structuredClone(serving);
                recoveryCapture.deployment = { ...recoveryCapture.deployment, id: 'failed-migration', state: 'failed' };
                recoveryCapture.content.ownServer!.preMigrationBackup = structuredClone(capture);
                const operations = createHostActionOperationRuntime({ machineId: 'machine-a', serverId: 'home',
                    custodyBinding: { serverId: 'home', installationId: 'installation-a' }, resolveAccountId: async () => accountId });
                const restoreEffects = new Set<Promise<unknown>>();
                settleBackupFixture = async () => {
                    caller.abort();
                    const scope = { accountId, machineId: 'machine-a' };
                    for (const operation of operations.store.list(scope).items)
                        operations.runner.cancel(scope, operation.operationId);
                    await Promise.allSettled([...restoreEffects]);
                };
                const runRestoreOperation: typeof operations.runActionOperation = value => operations.runActionOperation({ ...value,
                    execute: context => {
                        const effect = value.execute(context);
                        restoreEffects.add(effect);
                        void effect.finally(() => restoreEffects.delete(effect)).catch(() => undefined);
                        return effect;
                    } });
                const nativeSnapshotOffer = {
                    managedId: 'managed-database', intentRevision: 1,
                    controller: { machineId: 'controller', installationId: 'controller-installation' },
                    resource: { contributionRef: { pluginId: 'happier.machine.digitalocean', localId: 'droplet' },
                        schemaVersion: 1, value: { id: 123 } },
                    contribution: { pluginId: 'happier.machine.digitalocean', localId: 'droplet' },
                    coverage: { rootDisk: true, attachedVolumes: false },
                    cost: { kind: 'billed' as const, source: 'https://docs.digitalocean.com/products/snapshots/details/pricing/' },
                    consistency: 'running' as const,
                };
                let nativeSnapshots = 0;
                if (scenario === 'standalone_public_restore_volume') {
                    // Backup was configured after the serving release. Native
                    // service inputs stay retained; safety uses today's backup.
                    serving.content.ownServer!.approvedInputBasis.bindings = serving.content.ownServer!.approvedInputBasis.bindings
                        .filter(binding => binding.purpose !== 'backupDestination');
                    const volumeCapture = { ...capture, sourceFormat: 'volume' as const,
                        source: { ...capture.source, kind: 'volume' as const, producerChecksumSha256: undefined,
                            snapshot: { ...capture.source.snapshot, paths: ['/happier/source'],
                                tags: ['happier', `env:${environment.environment.id}`, 'kind:volume', 'src:database'] } },
                        target: { service: 'app', volume: 'shared', adapter: 'volume-v1' as const },
                        configuration: { ...capture.configuration, sources: [{ kind: 'volume' as const, sourceId: 'database',
                            service: 'app', volume: 'shared', consistency: 'stopDuringCopy' as const }] } };
                    environment.content.backup = { ...volumeCapture.configuration, configRevision: 2 };
                    const nativeState = JSON.parse(await readFile(boundary.stateFile, 'utf8'));
                    await writeFile(boundary.stateFile, JSON.stringify({ ...nativeState,
                        snapshot: { ...nativeState.snapshot, paths: volumeCapture.source.snapshot.paths,
                            tags: volumeCapture.source.snapshot.tags } }));
                    const input = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
                        machineId: 'machine-a', installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                        deploymentId: serving.deployment.id, expectedRevision: environment.environment.revision,
                        source: { kind: 'repository' as const, backupOperationId: 'recorded-volume-backup',
                            snapshotId: volumeCapture.source.snapshot.snapshotId } };
                    const context = { ...sourceContext, operationAcceptance: { operationId: 'volume-prepare', accept() {} } };
                    const beforeVolumeMismatch = await readFile(boundary.eventsFile, 'utf8');
                    await expect(target.restore({ input: { ...input, destination: { kind: 'volume' as const, service: 'app', volume: 'other-volume' } },
                        context: { ...context, operationAcceptance: { operationId: 'volume-prepare-mismatch', accept() {} } },
                        backup: { manifest: volumeCapture.source, capture: volumeCapture } }))
                        .rejects.toMatchObject({ code: 'stale_input' });
                    await expect(target.restore({ input: { ...input, destination: { kind: 'database' as const, service: 'app', database } },
                        context: { ...context, operationAcceptance: { operationId: 'volume-prepare-database-kind', accept() {} } },
                        backup: { manifest: volumeCapture.source, capture: volumeCapture } }))
                        .rejects.toMatchObject({ code: 'stale_input' });
                    expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeVolumeMismatch);
                    const prepared = await target.restore({ input, context,
                        backup: { manifest: volumeCapture.source, capture: volumeCapture } });
                    expect(prepared).toMatchObject({ kind: 'prepared', prepared: {
                        source: volumeCapture.source, sourceFormat: 'volume', destination: { hasMeaningfulData: true },
                        safetyBackup: { kind: 'verified', manifests: [expect.objectContaining({ configRevision: 2 })] }, repository: volumeCapture.repository,
                    }, configuration: volumeCapture.configuration });
                    if (prepared.kind !== 'prepared' || !('configuration' in prepared)) throw new Error('Expected recorded volume preparation');
                    expect(await target.restore({ input: { ...input, mode: 'confirm', prepareOperationId: 'volume-prepare' }, prepared,
                        context: { ...context, operationAcceptance: { operationId: 'volume-confirm', accept() {} } } }))
                        .toMatchObject({ kind: 'restored', verified: true });
                    return;
                }
                if (scenario === 'standalone_public_restore_upload' || uploadedVolume) {
                    const sourceBytes = uploadedVolume ? volumeTarFixture : archive;
                    environment.content.backup = { ...capture.configuration,
                        ...(uploadedVolume ? { sources: [{ kind: 'volume', sourceId: capture.source.sourceId,
                            service: 'app', volume: 'shared', consistency: 'stopDuringCopy' }] } : {}) };
                    const uploads = new TransferSessionStore({ ttlMs: configuration.filesTransferSessionTtlMs });
                    const handlers = new Map<string, RpcHandler<unknown, unknown>>();
                    registerTransferUploadRpcHandlers({ registerHandler(method, handler) {
                        handlers.set(method, handler as RpcHandler<unknown, unknown>);
                    } }, { workingDirectory: root, store: uploads });
                    const invoke = async (method: string, input: unknown) => {
                        const handler = handlers.get(method);
                        if (!handler) throw new Error('Missing upload transport handler');
                        return handler(input, { signal: caller.signal, machineAdmission: sourceContext.machineAdmission });
                    };
                    try {
                        const initialized = await invoke(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT,
                            { t: 'deployment_restore_upload_v1', environmentId: environment.environment.id, sizeBytes: sourceBytes.length });
                        if (!isRecord(initialized) || typeof initialized.uploadId !== 'string'
                            || typeof initialized.recipientPublicKeyBase64 !== 'string') throw new Error('Expected finite upload');
                        const chunk = createEncryptedTransferChunkEnvelope({ transferId: initialized.uploadId, sequence: 0,
                            payload: sourceBytes, recipientPublicKeyBase64: initialized.recipientPublicKeyBase64 });
                        expect(await invoke(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK, { uploadId: initialized.uploadId,
                            index: 0, payloadBase64: chunk.payloadBase64,
                            encryptedDataKeyEnvelopeBase64: chunk.encryptedDataKeyEnvelopeBase64 })).toMatchObject({ success: true });
                        expect(await invoke(RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE, { uploadId: initialized.uploadId }))
                            .toMatchObject({ success: true, transferId: initialized.uploadId });
                        const artifact = uploads.readCompletedUpload(initialized.uploadId);
                        if (!artifact) throw new Error('Expected retained upload');
                        const restore = createDeploymentRestoreActionForHost({ serverId: 'home', machineId: 'machine-a',
                            async assertCurrent() { caller.signal.throwIfAborted(); }, restore: target.restore,
                            async acquireUpload(input, context) {
                                if (!context.runtimeAccountId) throw new Error('Missing admitted Account');
                                return acquireDeploymentRestoreUpload(uploads, { ...input, accountId: context.runtimeAccountId });
                            },
                            nativeSnapshot: { async read() { return nativeSnapshotOffer; }, async execute() {
                                nativeSnapshots++;
                                return { kind: 'unknown', code: 'provider_outcome_unknown' };
                            } },
                            readPreparation: (operationId, context) => operations.readRestorePreparation({ operationId, context }) });
                        const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                            resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                            async dispatchReceipt() { throw new Error('Upload restore must not allocate a deployment receipt'); } });
                        const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
                            resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                            deploymentRestore: restore, prepareDeploymentRestore: restore.prepare,
                            runActionOperation: runRestoreOperation });
                        const context = { ...sourceContext, surface: 'agent' as const, actionCaller: { kind: 'host' as const },
                            serverId: 'home', runtimeAccountId: accountId,
                            actionsSettings: setScopedActionApprovalPreference({ settings: ActionsSettingsV1Schema.parse({ v: 1 }),
                                actionId: 'deployments.backups.restore', scope: { kind: 'environment', environmentId: environment.environment.id },
                                surface: 'agent', mode: 'waived' }) };
                        const input = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
                            machineId: 'machine-a', installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                            deploymentId: recoveryCapture.deployment.id, source: { kind: 'upload' as const, transferId: initialized.uploadId },
                            destination: uploadedVolume ? { kind: 'volume' as const, service: 'app', volume: 'shared' }
                                : { kind: 'database' as const, service: 'app', database }, expectedRevision: environment.environment.revision };
                        const beforeMissing = await readFile(boundary.eventsFile, 'utf8');
                        expect(await completedNativeAction(operations, await executor.execute('deployments.backups.restore', { ...input,
                            source: { kind: 'upload', transferId: 'expired-upload' } }, { ...context, actionRequestId: 'upload-missing' }), accountId, caller.signal))
                            .toMatchObject({ ok: false, errorCode: 'restore_upload_unavailable' });
                        expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeMissing);
                        const prepared = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', input,
                            { ...context, actionRequestId: 'upload-prepare' }), accountId, caller.signal);
                        expect(prepared, JSON.stringify(prepared)).toMatchObject({ ok: true, result: { kind: 'prepared',
                            evidence: { native: { prepared: { source: { kind: 'upload', transferId: initialized.uploadId },
                                sourceFormat: uploadedVolume ? 'volumeTar' : 'postgresCustom' } }, snapshot: nativeSnapshotOffer } } });
                        if (!prepared.ok) throw new Error('Expected upload preparation');
                        const preparation = DeploymentBackupRestoreResultV1Schema.parse(prepared.result);
                        if (preparation.kind !== 'prepared') throw new Error('Expected retained upload preparation');
                        const restorationRoot = join(await resolveOwnServerDeploymentRootForHost(root, profile.id),
                            resolveOwnServerDeploymentEnvironmentInstanceIdForHost(homeServerIdentityId, environment.environment.id),
                            'restorations', serving.deployment.id, serving.deployment.id);
                        // Read-only preparation must still relinquish unused source custody.
                        await expect(realpath(restorationRoot)).rejects.toMatchObject({ code: 'ENOENT' });
                        const confirm = { ...input, mode: 'confirm' as const, prepareOperationId: preparation.operationId };
                        const beforeHeld = await readFile(boundary.eventsFile, 'utf8');
                        const held = await observeNativeAction(operations, await executor.execute('deployments.backups.restore', confirm,
                            { ...context, actionRequestId: 'upload-held' }), accountId, caller.signal);
                        expect(held.snapshot).toMatchObject({ actionId: 'deployments.backups.restore',
                            observation: { kind: 'review_required', code: 'restore_snapshot_not_confirmed',
                                snapshot: { kind: 'unknown', code: 'provider_outcome_unknown' } } });
                        expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeHeld);
                        // A held snapshot releases read custody without consuming the
                        // finite source, so the newly reviewed continuation can reacquire it.
                        expect(await readFile(artifact.filePath)).toEqual(sourceBytes);
                        if (restoreActivationFailure) {
                            // Docker is the boundary: recreate native containers, then lose the successful reply.
                            const statePath = join(root, 'docker', 'docker-state.json');
                            const state = JSON.parse(await readFile(statePath, 'utf8'));
                            const nativePreparation = isRecord(preparation.evidence) && isRecord(preparation.evidence.native)
                                ? OwnServerRestorePreparationForHostSchema.parse(preparation.evidence.native) : undefined;
                            const destination = nativePreparation?.prepared.destination;
                            if (destination?.adapter !== 'volume-v1') throw new Error('Expected original volume recovery point');
                            const originalDirectory = join(root, 'docker', `volume-${destination.currentVolume}`);
                            await mkdir(originalDirectory, { recursive: true });
                            await writeFile(join(originalDirectory, 'original.txt'), 'MODIFIED1115\n');
                            await writeFile(statePath, JSON.stringify({ ...state,
                                activationCommandFailure: restoreSuperseded ? true : 'afterCreate' }));
                        }
                        const beforeRestoreService = uploadedVolume ? mounted.registry.projectManagedServices.listProjectServices()
                            .find(handle => handle.kind === 'environment' && handle.environmentId === environment.environment.id) : undefined;
                        const observedRestore = await observeNativeAction(operations, await executor.execute('deployments.backups.restore', { ...confirm, snapshot: false },
                            { ...context, actionRequestId: 'upload-continue' }), accountId, caller.signal);
                        const restored = observedRestore.result;
                        if (restoreActivationFailure) expect(restored).toMatchObject({ ok: true, result: { verified: false } });
                        else expect(restored).toMatchObject({ ok: true, result: { kind: 'restored', verified: true } });
                        if (uploadedVolume) {
                            // Compose records this directory on its recreated container;
                            // cold service recovery must be able to reopen that source.
                            const activation = (await docker.readInvocations()).filter(call => call.args.includes('up')).at(-1);
                            const selectedRoot = activation?.args[activation.args.indexOf('--project-directory') + 1];
                            expect(selectedRoot).toBe(restorationRoot);
                            await expect(realpath(selectedRoot!)).resolves.toBe(selectedRoot);
                            if (restoreActivationFailure) {
                                const state = JSON.parse(await readFile(join(root, 'docker', 'docker-state.json'), 'utf8')) as {
                                    containers: Array<{ Config: { Labels: Record<string, string> } }> };
                                if (!restoreSuperseded) expect(state.containers.map(container => container.Config.Labels['com.docker.compose.project.working_dir']))
                                    .toContain(restorationRoot);
                                if (!observedRestore.snapshot || !restored?.ok) throw new Error('Expected retained restore failure');
                                const failed = DeploymentBackupRestoreResultV1Schema.parse(restored.result);
                                expect(failed).toMatchObject({ kind: 'recoveryRequired', nextAction: 'restorePreviousVolume' });
                                const recoveryInput = { ...input, mode: 'recover', operationId: observedRestore.snapshot.operationId };
                                expect(failed).toMatchObject({ recovery: { actionId: 'deployments.backups.restore', input: recoveryInput } });
                                const statePath = join(root, 'docker', 'docker-state.json');
                                if (restoreSuperseded) {
                                    const failedState = JSON.parse(await readFile(statePath, 'utf8'));
                                    // The Engine becomes available on the preserved original binding.
                                    // Only its process observation changes; volume identities stay intact.
                                    await writeFile(statePath, JSON.stringify({ ...failedState, activationCommandFailure: undefined,
                                        containers: failedState.containers.map((container: { State: { Status: string } }) => ({
                                            ...container, State: { ...container.State, Status: 'running' } })) }));
                                    const laterPrepared = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', input,
                                        { ...context, actionRequestId: 'later-restore-prepare' }), accountId, caller.signal);
                                    if (!laterPrepared.ok) throw new Error(JSON.stringify(laterPrepared));
                                    const laterPreparation = DeploymentBackupRestoreResultV1Schema.parse(laterPrepared.result);
                                    if (laterPreparation.kind !== 'prepared') throw new Error('Expected later preparation');
                                    const later = await completedNativeAction(operations, await executor.execute('deployments.backups.restore',
                                        { ...confirm, prepareOperationId: laterPreparation.operationId, snapshot: false },
                                        { ...context, actionRequestId: 'later-restore-confirm' }), accountId, caller.signal);
                                    expect(later, JSON.stringify(later)).toMatchObject({ ok: true, result: { kind: 'restored' } });
                                    const laterPoint = isRecord(laterPreparation.evidence) && isRecord(laterPreparation.evidence.native)
                                        ? OwnServerRestorePreparationForHostSchema.parse(laterPreparation.evidence.native).prepared.destination : undefined;
                                    if (laterPoint?.adapter !== 'volume-v1') throw new Error('Expected later volume activation');
                                    await writeFile(join(root, 'docker', `volume-${laterPoint.stagingVolume}`, 'newer.txt'), 'NEWER-N1\n');
                                    const newerState = await readFile(statePath, 'utf8');
                                    const superseded = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', recoveryInput,
                                        { ...context, actionRequestId: 'recover-superseded-restore' }), accountId, caller.signal);
                                    expect(superseded, JSON.stringify(superseded)).toMatchObject({ ok: true, result: {
                                        kind: 'superseded', nextAction: 'none', newerActivation: {
                                            deploymentId: serving.deployment.id, revision: receipt.deployment.revision,
                                        }, evidence: { failureCause: isRecord(failed.evidence) ? failed.evidence.failureCause : undefined } } });
                                    expect(await readFile(statePath, 'utf8')).toBe(newerState);
                                    expect(execFileSync(process.execPath, [docker.executablePath, 'compose', 'exec', '-T', 'app',
                                        'cat', '/data/newer.txt'], { encoding: 'utf8' })).toBe('NEWER-N1\n');
                                    // Home's active-generation boundary may also advance with a deploy,
                                    // including an Environment edit since the failed restore's review.
                                    receipt.deployment = { ...receipt.deployment, id: 'later-deployment', revision: 1 };
                                    environment.targetLinks[0]!.targetLink.activeDeploymentId = receipt.deployment.id;
                                    environment.environment.revision++;
                                    const afterDeploy = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', recoveryInput,
                                        { ...context, actionRequestId: 'recover-superseded-deploy' }), accountId, caller.signal);
                                    expect(afterDeploy, JSON.stringify(afterDeploy)).toMatchObject({ ok: true, result: {
                                        kind: 'superseded', nextAction: 'none', newerActivation: {
                                            deploymentId: 'later-deployment', revision: 1 } } });
                                    expect(await readFile(statePath, 'utf8')).toBe(newerState);
                                } else {
                                // Old operation evidence cannot prove which generation it failed on.
                                const legacy = DeploymentRestoreRecoveryPointV1Schema.parse(isRecord(failed.evidence)
                                    ? { ...failed.evidence, activation: undefined } : null);
                                if (legacy.destination.adapter !== 'volume-v1') throw new Error('Expected legacy volume point');
                                const beforeLegacy = await readFile(statePath, 'utf8');
                                expect(await target.restore({ input: { ...input, mode: 'recover', operationId: observedRestore.snapshot.operationId },
                                    recovery: { ...legacy, destination: legacy.destination }, context: { ...context,
                                        operationAcceptance: { operationId: 'recover-legacy-reference', accept() {} } } }))
                                    .toMatchObject({ kind: 'recoveryRequired', nextAction: 'inspectStagingVolume' });
                                expect(await readFile(statePath, 'utf8')).toBe(beforeLegacy);
                                const beforeInvalidRecovery = await readFile(statePath, 'utf8');
                                const invalidRecovery = await completedNativeAction(operations, await executor.execute('deployments.backups.restore',
                                    { ...recoveryInput, operationId: preparation.operationId },
                                    { ...context, actionRequestId: 'recover-preparation-refused' }), accountId, caller.signal);
                                expect(invalidRecovery).toMatchObject({ ok: false, errorCode: 'restore_recovery_required' });
                                expect(await readFile(statePath, 'utf8')).toBe(beforeInvalidRecovery);
                                const failedRecovery = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', recoveryInput,
                                    { ...context, actionRequestId: 'recover-still-unavailable' }), accountId, caller.signal);
                                expect(failedRecovery).toMatchObject({ ok: true, result: { kind: 'recoveryRequired',
                                    recovery: { actionId: 'deployments.backups.restore', input: { ...recoveryInput, operationId: expect.any(String) } },
                                    evidence: { failureCause: isRecord(failed.evidence) ? failed.evidence.failureCause : undefined,
                                        recoveryFailureCause: expect.any(Object) } } });
                                // Clear only the Docker boundary's injected activation failure.
                                const failedState = JSON.parse(await readFile(statePath, 'utf8'));
                                await writeFile(statePath, JSON.stringify({ ...failedState, activationCommandFailure: undefined }));
                                await docker.changeNativeHealth('app', 'unhealthy');
                                const unhealthyRecovery = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', recoveryInput,
                                    { ...context, actionRequestId: 'recover-binding-published-unhealthy' }), accountId, caller.signal);
                                expect(unhealthyRecovery).toMatchObject({ ok: true, result: { kind: 'recoveryRequired',
                                    evidence: { failureCause: isRecord(failed.evidence) ? failed.evidence.failureCause : undefined } } });
                                if (!unhealthyRecovery.ok) throw new Error('Expected retained recovery result');
                                const retry = DeploymentBackupRestoreResultV1Schema.parse(unhealthyRecovery.result);
                                if (retry.kind !== 'recoveryRequired' || !retry.recovery) throw new Error('Expected executable recovery retry');
                                await docker.changeNativeHealth('app', 'healthy');
                                // Recovery must not need the source upload again.
                                await uploads.cleanupExpired(Number.MAX_SAFE_INTEGER);
                                const recovered = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', retry.recovery.input,
                                    { ...context, actionRequestId: 'recover-original-volume' }), accountId, caller.signal);
                                expect(recovered, JSON.stringify(recovered)).toMatchObject({ ok: true, result: {
                                    kind: 'rolledBack', nextAction: 'none', evidence: { failureCause: expect.any(Object) } } });
                                const original = isRecord(failed.evidence) && isRecord(failed.evidence.destination)
                                    ? failed.evidence.destination.currentVolume : undefined;
                                const recoveredState = JSON.parse(await readFile(statePath, 'utf8')) as {
                                    containers: Array<{ State: { Status: string }; Mounts: Array<{ Type: string; Name?: string }> }> };
                                expect(recoveredState.containers.filter(container => container.State.Status === 'running')
                                    .flatMap(container => container.Mounts).filter(mount => mount.Type === 'volume').map(mount => mount.Name))
                                    .toContain(original);
                                expect(execFileSync(process.execPath, [docker.executablePath, 'compose', 'exec', '-T', 'app',
                                    'cat', '/data/original.txt'], { encoding: 'utf8' })).toBe('MODIFIED1115\n');
                                }
                            }
                            if (!restoreActivationFailure) {
                                // The fixture's Home transition boundary persists into receipt;
                                // serving remains the original immutable generation snapshot.
                                const restoredReceipt = structuredClone(receipt);
                                const readSource = createOwnServerSourceCustodyReader({
                                    deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, profile.id),
                                    environmentId: environment.environment.id,
                                    environmentInstanceId: resolveOwnServerDeploymentEnvironmentInstanceIdForHost(homeServerIdentityId, environment.environment.id),
                                    machineId: 'machine-a', installationId: 'installation-a',
                                    history: (async function* () { yield restoredReceipt; })(),
                                    async assertCurrent() { caller.signal.throwIfAborted(); },
                                });
                                await expect(readSource(restorationRoot)).resolves.toMatchObject({ rootPath: restorationRoot });
                                const fail = (errorCode: string) => ({ ok: false as const, errorCode, error: errorCode });
                                const admission = createCliProjectAdmission({ credentials, serverId: 'home', serverHttpBaseUrl }, {
                                    projectHomeId: 'home', actionHomeId: 'home', executionRunActionFailure: fail,
                                });
                                const machine = createCliMachineResourceActionDeps({ credentials, token, serverIdentityId: 'home', serverHttpBaseUrl,
                                    machineActionDirectTargetTransport: { machineId: 'machine-a',
                                        async invoke() { throw new Error('Restored service Exec must use the mounted owner'); } },
                                }, { ...admission, projectHomeId: 'home', readEnvironmentAccess: storage.readEnvironmentAccess,
                                    observeEnvironmentAccessChanges: storage.observeEnvironmentAccessChanges,
                                    resolveServerRequestHeaders: () => ({ Authorization: `Bearer ${token}` }),
                                    async callMachineAction() { throw new Error('Restored service Exec must remain local'); },
                                    executionRunActionFailure: fail });
                                const serviceExecutor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...machine,
                                    resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                                    runActionOperation: runRestoreOperation });
                                const service = mounted.registry.projectManagedServices.listProjectServices()
                                    .find(handle => handle.kind === 'environment' && handle.environmentId === environment.environment.id);
                                if (!service) throw new Error('Expected the restored Environment service');
                                expect(service.serviceId).toBe(beforeRestoreService?.serviceId);
                                expect(service.instanceId).not.toBe(beforeRestoreService?.instanceId);
                                if (scenario === 'standalone_public_restore_volume_upload') {
                                    await docker.changeNativeHealth('app', 'unhealthy');
                                    await service.inspectCurrentOccurrence();
                                    await waitForNativeRead(() => expect(service.snapshot().state).toBe('unhealthy'));
                                    await waitForNativeRead(() => {
                                        const notices = [...stored.values()].map(row => {
                                            return typeof row.header === 'string' ? decodePlainArtifactStoredContent(row.header) : null;
                                        });
                                        // The Environment's notice carries the choice: the services it follows write none of their own.
                                        expect(notices).toContainEqual(expect.objectContaining({
                                            source: { kind: 'host', topic: 'service_health', subject: expect.objectContaining({
                                                kind: 'environment', environmentId: environment.environment.id }) }, healthPhase: 'open',
                                            recoveryChoices: expect.arrayContaining([
                                                expect.objectContaining({ actionId: 'deployments.restart', input: expect.objectContaining({
                                                    service: service.identity, expectedGeneration: service.instanceId,
                                                }) }),
                                            ]),
                                        }));
                                    });
                                    await docker.changeNativeHealth('app', 'healthy');
                                    await service.inspectCurrentOccurrence();
                                }
                                const execContext = { ...context, actionRequestId: 'exec-after-volume-restore',
                                    actionsSettings: setScopedActionApprovalPreference({ settings: context.actionsSettings,
                                        actionId: 'machines.services.exec', scope: { kind: 'environment', environmentId: environment.environment.id },
                                        surface: 'agent', mode: 'waived' }) };
                                const executed = await completedNativeAction(operations, await serviceExecutor.execute('machines.services.exec', {
                                    serverId: 'home', machineId: 'machine-a', mode: 'exec', argv: ['psql', '--version'],
                                    target: { kind: 'current', serviceId: service.serviceId, expectedGeneration: service.instanceId },
                                }, execContext), accountId, caller.signal);
                                const preparedAgain = await completedNativeAction(operations, await executor.execute('deployments.backups.restore', input,
                                    { ...context, actionRequestId: 'prepare-after-volume-restore' }), accountId, caller.signal);
                                expect({ executed, preparedAgain }, JSON.stringify(executed)).toMatchObject({
                                    executed: { ok: true, result: { exitCode: 0 } },
                                    preparedAgain: { ok: true, result: { kind: 'prepared' } },
                                });
                                expect(mounted.registry.projectManagedServices.listProjectServices()
                                    .find(handle => handle.serviceId === service.serviceId)?.instanceId).toBe(service.instanceId);
                                const activatedVolumes = restoredReceipt.content.ownServer?.sources
                                    ?.filter(source => source.restorationForDeploymentId === serving.deployment.id)
                                    .flatMap(source => source.namedVolumes ?? []);
                                expect(activatedVolumes).toHaveLength(1);
                                receipt.deployment.id = 'redeploy-after-volume-restore';
                                receipt.deployment.state = 'queued';
                                receipt.content.machineResults = [];
                                receipt.content.ownServer = { approvedInputBasis: restoredReceipt.content.ownServer!.approvedInputBasis };
                                request = { ...request, receipt: { ...request.receipt, deploymentId: receipt.deployment.id } };
                                const redeployed = await target.execute(request);
                                expect(redeployed, JSON.stringify(redeployed)).toMatchObject({ ok: true, state: 'succeeded' });
                                const state = JSON.parse(await readFile(join(root, 'docker', 'docker-state.json'), 'utf8')) as {
                                    containers: Array<{ Mounts: Array<{ Type: string; Name?: string }> }> };
                                expect(state.containers.flatMap(container => container.Mounts)
                                    .filter(mount => mount.Type === 'volume').map(mount => mount.Name))
                                    .toContain(activatedVolumes![0].physicalName);
                                expect(receipt.content.ownServer?.sources?.flatMap(source => source.namedVolumes ?? []))
                                    .toEqual(activatedVolumes);
                                const redeployedService = mounted.registry.projectManagedServices.listProjectServices()
                                    .find(handle => handle.serviceId === service.serviceId);
                                if (!redeployedService) throw new Error('Expected the redeployed Environment service');
                                const marker = await completedNativeAction(operations, await serviceExecutor.execute('machines.services.exec', {
                                    serverId: 'home', machineId: 'machine-a', mode: 'exec', argv: ['cat', '/data/restored.txt'],
                                    target: { kind: 'current', serviceId: redeployedService.serviceId, expectedGeneration: redeployedService.instanceId },
                                }, { ...execContext, actionRequestId: 'marker-after-volume-redeploy' }), accountId, caller.signal);
                                expect(marker, JSON.stringify(marker)).toMatchObject({ ok: true, result: { exitCode: 0, stdout: 'restored\n' } });
                            }
                        }
                        expect(nativeSnapshots).toBe(1);
                        // Every Action exit relinquishes custody; expiry now deletes bytes.
                        await uploads.cleanupExpired(Number.MAX_SAFE_INTEGER);
                        await expect(readFile(artifact.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
                    } finally { await uploads.dispose(); }
                    return;
                }
                const deploymentRestore = createDeploymentRestoreActionForHost({ serverId: 'home', machineId: 'machine-a',
                    async assertCurrent() { caller.signal.throwIfAborted(); }, restore: target.restore,
                    // The managed controller is a network boundary; the native restore beneath it stays real.
                    nativeSnapshot: { async read() { return nativeSnapshotOffer; }, async execute() {
                        nativeSnapshots++;
                        return scenario === 'standalone_public_restore_snapshot_confirmed'
                            ? { kind: 'confirmed' as const, snapshotId: 'native-snapshot-123',
                                coverage: nativeSnapshotOffer.coverage, consistency: nativeSnapshotOffer.consistency, cost: nativeSnapshotOffer.cost }
                            : { kind: 'unknown' as const, code: 'provider_outcome_unknown' };
                    } },
                    readPreparation: (operationId, context) => operations.readRestorePreparation({ operationId, context }) });
                const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                    resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                    async dispatchReceipt() { throw new Error('Standalone restore must not allocate a deployment receipt'); } });
                let approvalRequests = 0;
                let latestRestoreApproval: unknown;
                const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(),
                    resolveEnvironmentApprovalScope: storage.resolveEnvironmentApprovalScope,
                    // Approval persistence is an external storage boundary.
                    approvalsCreate: async input => { latestRestoreApproval = input;
                        return { artifactId: `import-restore-review-${++approvalRequests}` }; },
                    deploymentRestore, prepareDeploymentRestore: deploymentRestore.prepare,
                    runActionOperation: runRestoreOperation });
                const actionContext = { ...sourceContext, surface: 'ui' as const, actionCaller: { kind: 'host' as const },
                    serverId: 'home', runtimeAccountId: accountId,
                    actionsSettings: setScopedActionApprovalPreference({ settings: ActionsSettingsV1Schema.parse({ v: 1 }),
                        actionId: 'deployments.backups.restore', scope: { kind: 'environment', environmentId: environment.environment.id },
                        surface: 'ui', mode: 'waived' }) };
                const restoreInput = { mode: 'prepare' as const, serverId: 'home', environmentId: environment.environment.id,
                    machineId: 'machine-a', installationId: 'installation-a', targetLinkId: environment.targetLinks[0].targetLink.id,
                    deploymentId: recoveryCapture!.deployment.id, source: { kind: 'repository' as const, snapshotId: capture.source.snapshot.snapshotId },
                    expectedRevision: environment.environment.revision };
                const defaultSettings = ActionsSettingsV1Schema.parse({ v: 1 });
                const requiredUiSettings = setScopedActionApprovalPreference({ settings: defaultSettings,
                    actionId: 'deployments.backups.restore', scope: { kind: 'environment', environmentId: environment.environment.id },
                    surface: 'ui', mode: 'required' });
                const agentContext = { ...actionContext, surface: 'agent' as const, authority: 'account_automation' as const,
                    actionCaller: { kind: 'host' as const }, actionsSettings: defaultSettings };
                const waivedAgentContext = { ...agentContext, actionsSettings: setScopedActionApprovalPreference({
                    settings: defaultSettings, actionId: 'deployments.backups.restore',
                    scope: { kind: 'environment', environmentId: environment.environment.id }, surface: 'agent', mode: 'waived' }) };
                const beforeApprovedPrepare = await readFile(boundary.eventsFile, 'utf8');
                const discardedPreparation = await executor.execute('deployments.backups.restore', restoreInput,
                    { ...actionContext, actionRequestId: 'discarded-prepare' });
                expect(discardedPreparation, JSON.stringify(discardedPreparation)).toMatchObject({ ok: true, result: { kind: 'prepared',
                    evidence: { native: { prepared: { repository: capture.repository } } } } });
                expect(discardedPreparation).toMatchObject({ ok: true, result: { evidence: { snapshot: nativeSnapshotOffer } } });
                phase('standalone-discarded-prepared');
                if (!discardedPreparation.ok) throw new Error('Expected public restore preparation for stale input');
                const discarded = DeploymentBackupRestoreResultV1Schema.parse(discardedPreparation.result);
                if (discarded.kind !== 'prepared') throw new Error('Expected discarded restore preparation evidence');
                const before = await docker.readInvocations();
                const pointer = environment.targetLinks[0].targetLink.activeDeploymentId;
                const beforePrepare = await readFile(boundary.eventsFile, 'utf8');
                expect(await executor.execute('deployments.backups.restore', restoreInput,
                    { ...agentContext, actionRequestId: 'import-prepare-ask' }))
                    .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                expect(approvalRequests).toBe(1);
                const requiredUiPreparation = await executor.execute('deployments.backups.restore', restoreInput,
                    { ...actionContext, actionsSettings: requiredUiSettings, actionRequestId: 'import-prepare-ui-ask' });
                // The canonical UI-review owner (02102e614e) cannot create an agent
                // approval Artifact when this headless fixture has no mounted presenter.
                expect(requiredUiPreparation, JSON.stringify(requiredUiPreparation))
                    .toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
                expect(approvalRequests).toBe(1);
                expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforePrepare);
                expect(await docker.readInvocations()).toHaveLength(before.length);
                const missingConfirmation = await executor.execute('deployments.backups.restore', { ...restoreInput,
                    mode: 'confirm', prepareOperationId: 'missing-prepare' }, { ...actionContext, actionRequestId: 'missing-confirm' });
                expect(missingConfirmation).toMatchObject({ ok: false, errorCode: 'restore_prepare_required' });
                expect(await docker.readInvocations()).toHaveLength(before.length);
                if (scenario === 'standalone_public_restore_stale_input') {
                    const beforeStale = await readFile(boundary.eventsFile, 'utf8');
                    const succeededBefore = operations.store.list({ accountId, machineId: 'machine-a' }).items
                        .filter(item => item.state === 'succeeded').length;
                    expect(await executor.execute('deployments.backups.restore', { ...restoreInput, mode: 'confirm',
                        prepareOperationId: discarded.operationId, source: { ...restoreInput.source, snapshotId: 'f'.repeat(64) } },
                        { ...actionContext, actionRequestId: 'stale-confirm' }))
                        .toMatchObject({ ok: false, errorCode: 'stale_input' });
                    expect(await executor.execute('deployments.backups.restore', { ...restoreInput,
                        destination: { kind: 'database' as const, service: 'app', database: 'qa72b_recovered' } },
                        { ...actionContext, actionRequestId: 'stale-prepare-database' }))
                        .toMatchObject({ ok: false, errorCode: 'stale_input' });
                    expect(await executor.execute('deployments.backups.restore', { ...restoreInput,
                        destination: { kind: 'database' as const, service: 'other', database } },
                        { ...actionContext, actionRequestId: 'stale-prepare-service' }))
                        .toMatchObject({ ok: false, errorCode: 'stale_input' });
                    expect(await executor.execute('deployments.backups.restore', { ...restoreInput,
                        destination: { kind: 'volume' as const, service: 'app', volume: 'shared' } },
                        { ...actionContext, actionRequestId: 'stale-prepare-volume-kind' }))
                        .toMatchObject({ ok: false, errorCode: 'stale_input' });
                    expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeStale);
                    expect(operations.store.list({ accountId, machineId: 'machine-a' }).items
                        .filter(item => item.state === 'succeeded')).toHaveLength(succeededBefore);
                    expect(await executor.execute('deployments.backups.restore', { ...restoreInput,
                        destination: { kind: 'database' as const, service: 'app', database } },
                        { ...actionContext, actionRequestId: 'matching-prepare-destination' }))
                        .toMatchObject({ ok: true, result: { kind: 'prepared' } });
                    return;
                }
                // The stale-input case has its own receipt; this preparation reaches the actual effect.
                const preparation = discardedPreparation;
                expect(preparation, JSON.stringify(preparation)).toMatchObject({ ok: true, result: { kind: 'prepared' } });
                if (!preparation.ok) throw new Error('Expected retained public restore preparation');
                const preparedResult = DeploymentBackupRestoreResultV1Schema.parse(preparation.result);
                if (preparedResult.kind !== 'prepared') throw new Error('Expected public restore preparation evidence');
                phase('standalone-prepared');
                expect(preparedResult.steps).toEqual([{ id: 'safety', status: 'completed' }]);
                expect(preparedResult.evidence).toMatchObject({ native: { prepared: { source: capture.source,
                    repository: capture.repository, destination: { databaseExists: true, hasMeaningfulData: true, writerServices: [] },
                    // The way back names its database itself, so a later settings change can't redirect it.
                    safetyBackup: { kind: 'verified', manifests: [expect.any(Object)],
                        restoreCaptures: [{ target: { service: 'app', adapter: 'postgres-v1', database } }] } }, configuration: capture.configuration } });
                expect(preparedResult.evidence).toMatchObject({ snapshot: nativeSnapshotOffer });
                const preparedEvents = await readFile(boundary.eventsFile, 'utf8');
                const safetyEvents = preparedEvents.slice(beforeApprovedPrepare.length).trim().split('\n')
                    .filter(Boolean).map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                expect(safetyEvents.filter(event => event.kind === 'safetyBytes')).toHaveLength(1);
                const preparedRestic = safetyEvents.filter(event => event.kind === 'restic');
                expect(preparedRestic.length).toBeGreaterThan(0);
                for (const event of preparedRestic) expect(event.argv).toEqual(expect.arrayContaining([
                    's3.region=us-east-1', 's3.bucket-lookup=path',
                ]));
                // Confirmation owns the retained capture, even if its source receipt changes later.
                delete recoveryCapture!.content.ownServer!.preMigrationBackup;
                const confirmInput = { ...restoreInput, mode: 'confirm' as const, prepareOperationId: preparedResult.operationId };
                expect(await executor.execute('deployments.backups.restore', confirmInput, { ...actionContext,
                    actionRequestId: 'foreign-confirm', machineAdmission: { ...sourceContext.machineAdmission,
                        actorAccountId: 'another-person', custodianAccountId: 'another-person' } }))
                    .toMatchObject({ ok: false, errorCode: 'restore_prepare_required' });
                const beforeConfirmation = await readFile(boundary.eventsFile, 'utf8');
                expect(await executor.execute('deployments.backups.restore', confirmInput,
                    { ...agentContext, actionRequestId: 'import-confirm-ask' }))
                    .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                expect(approvalRequests).toBe(2);
                expect(latestRestoreApproval).toMatchObject({ request: { summary: expect.stringContaining(nativeSnapshotOffer.cost.source), actionArgs: {
                    snapshot: true, snapshotReview: nativeSnapshotOffer,
                } } });
                expect(await executor.execute('deployments.backups.restore', confirmInput,
                    { ...actionContext, actionsSettings: requiredUiSettings, actionRequestId: 'import-confirm-ui-ask' }))
                    .toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
                expect(approvalRequests).toBe(2);
                expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeConfirmation);
                phase('standalone-confirm');
                const stopped = await executor.execute('deployments.backups.restore', confirmInput,
                    { ...waivedAgentContext, actionRequestId: 'standalone-confirm' });
                const stoppedObservation = await observeNativeAction(operations, stopped, accountId, caller.signal);
                let continuedInput: typeof confirmInput & { snapshot?: boolean } = confirmInput;
                let result = stoppedObservation.result;
                if (scenario === 'standalone_public_restore_snapshot_confirmed') {
                    expect(result).toMatchObject({ ok: true, result: { kind: 'restored', evidence: { snapshot: {
                        kind: 'confirmed', snapshotId: 'native-snapshot-123', coverage: nativeSnapshotOffer.coverage,
                    } } } });
                    expect(nativeSnapshots).toBe(1);
                } else {
                    expect(stoppedObservation.snapshot).toMatchObject({ actionId: 'deployments.backups.restore',
                        observation: { kind: 'review_required', code: 'restore_snapshot_not_confirmed',
                            snapshot: { kind: 'unknown', code: 'provider_outcome_unknown' } } });
                    expect(nativeSnapshots).toBe(1);
                    expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeConfirmation);
                    const replay = await executor.execute('deployments.backups.restore', confirmInput,
                        { ...waivedAgentContext, actionRequestId: 'snapshot-replay' });
                    expect(replay).toMatchObject({ ok: false, errorCode: 'restore_snapshot_not_confirmed',
                        details: { steps: [], snapshot: { kind: 'unknown', code: 'provider_outcome_unknown' } } });
                    expect(nativeSnapshots).toBe(1);
                    continuedInput = { ...confirmInput, snapshot: false };
                    const continueInput = continuedInput;
                    expect(await executor.execute('deployments.backups.restore', { ...continueInput, source: { ...restoreInput.source, snapshotId: 'f'.repeat(64) } },
                        { ...waivedAgentContext, actionRequestId: 'snapshot-substitution' }))
                        .toMatchObject({ ok: false, errorCode: 'action_request_input_conflict' });
                    expect(await executor.execute('deployments.backups.restore', continueInput,
                        { ...agentContext, actionRequestId: 'snapshot-new-agent-review' }))
                        .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
                    expect(approvalRequests).toBe(3);
                    expect(latestRestoreApproval).toMatchObject({ request: { actionArgs: { snapshot: false, snapshotReview: nativeSnapshotOffer } } });
                    expect(nativeSnapshots).toBe(1);
                    expect(await executor.execute('deployments.backups.restore', continueInput,
                        { ...actionContext, actionsSettings: requiredUiSettings, actionRequestId: 'snapshot-new-review' }))
                        .toMatchObject({ ok: false, errorCode: 'action_interactive_review_required' });
                    expect(await readFile(boundary.eventsFile, 'utf8')).toBe(beforeConfirmation);
                    const continued = await executor.execute('deployments.backups.restore', continueInput,
                        { ...waivedAgentContext, actionRequestId: 'snapshot-continue' });
                    expect(continued).toMatchObject({ ok: true, result: { status: 'accepted',
                        operationId: stoppedObservation.snapshot!.operationId, machineId: 'machine-a' } });
                    result = await completedNativeAction(operations, continued, accountId, caller.signal);
                    expect(nativeSnapshots).toBe(1);
                }
                // This fixture has only PostgreSQL. The destination observer excludes
                // the database itself from writers; there is no application to stop/restart.
                expect(result).toMatchObject({ ok: true, result: { kind: 'restored', verified: true, steps: [
                    { id: 'safety', status: 'completed' }, { id: 'restore', status: 'completed' },
                    { id: 'stop', status: 'skipped' }, { id: 'start', status: 'skipped' }, { id: 'health', status: 'completed' },
                ] } });
                if (scenario !== 'standalone_public_restore_snapshot_confirmed') expect(result)
                    .toMatchObject({ ok: true, result: { evidence: { snapshot: {
                        kind: 'unknown', code: 'provider_outcome_unknown',
                    } } } });
                phase('standalone-confirmed');
                const completedEvents = await readFile(boundary.eventsFile, 'utf8');
                const nativeEvents = completedEvents.trim().split('\n').map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                expect(nativeEvents.filter(event => event.kind === 'imported')).toHaveLength(1);
                const confirmationEvents = completedEvents.slice(beforeConfirmation.length).trim().split('\n')
                    .map(line => JSON.parse(line) as { kind: string; argv?: string[] });
                expect(confirmationEvents.filter(event => event.kind === 'safetyBytes')).toHaveLength(0);
                const restoredSources = confirmationEvents.filter(event => event.kind === 'restic' && event.argv?.includes('dump'));
                expect(restoredSources.length).toBeGreaterThan(0);
                for (const event of restoredSources) expect(event.argv).toEqual(expect.arrayContaining([
                    capture.source.snapshot.snapshotId, 's3.region=us-east-1', 's3.bucket-lookup=path',
                ]));
                expect(await executor.execute('deployments.backups.restore', continuedInput,
                    { ...actionContext, actionRequestId: 'standalone-confirm-retry' })).toEqual(result);
                expect(await readFile(boundary.eventsFile, 'utf8')).toBe(completedEvents);
                expect(await executor.execute('deployments.backups.restore', { ...continuedInput, source: { ...restoreInput.source, snapshotId: 'f'.repeat(64) } },
                    { ...actionContext, actionRequestId: 'standalone-confirm-substitution' }))
                    .toMatchObject({ ok: false, errorCode: 'action_request_input_conflict' });
                expect(await readFile(boundary.eventsFile, 'utf8')).toBe(completedEvents);
                expect(environment.targetLinks[0].targetLink.activeDeploymentId).toBe(pointer);
                expect((await docker.readInvocations()).filter(call => call.args.includes('up')))
                    .toHaveLength(before.filter(call => call.args.includes('up')).length);
                expect(JSON.parse(await readFile(boundary.stateFile, 'utf8')).names).toContain(database);
                return;
            }
            /** What the observers of the version being replaced say while Happier replaces it: its own stop is no outage. */
            const followReplacedServices = () => {
                const rows = mounted.registry.projectManagedServices.machineServiceRows;
                const seen: MachineServiceRowV1['health'][] = [];
                const observation = rows.subscribe('machine-a', mounted.registry.projectManagedServices.listProjectServices()
                    .filter(handle => handle.kind === 'environment' && !incumbentServices.has(handle)), change => { if (change.row) seen.push(change.row.health); });
                return () => {
                    observation.dispose();
                    expect(seen).toContainEqual(expect.objectContaining({ expectedDown: 'stop' }));
                    expect(seen.filter(health => health?.status === 'down' && health.expectedDown !== 'stop')).toEqual([]);
                };
            };
            if (startFirst || replaceRoute) {
                phase('seed-incumbent');
                if (scenario === 'stop_first_route_tunnel') environment.content.ingress = { kind: 'cloudflareTunnel' };
                if (firstStateful || replacesStartFirst || scenario === 'candidate_start_first_restore_candidate') environment.content.ownServer!.rollout = 'startFirst';
                const initial = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: initial.inputBasis };
                const seeded = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                expect(seeded, JSON.stringify(seeded)).toMatchObject({ ok: true, state: 'running' });
                if (firstStateful) return;
                if (replaceRoute) {
                    incumbentNativeIds = await docker.readContainerIds();
                    caddyState = installFixtureRoute(incumbentNativeIds.map(id => id.slice(0, 12)));
                }
                Object.assign(serving, structuredClone(receipt));
                serving.deployment.state = 'succeeded';
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                receipt.deployment = { ...receipt.deployment, id: 'start-first-candidate', actionOperationId: 'start-first-operation',
                    contentArtifactId: 'start-first-content', revision: 1, state: 'queued' };
                receipt.content = { ...receipt.content, ownServer: undefined, machineResults: [], steps: [] };
                if (scenario === 'candidate_start_first_restore_unhealthy') {
                    // Health belongs to B's actual image/generation. A global
                    // service override would also poison the U being restored.
                    const candidateImage = await docker.registerImage('app', 'unhealthy-B');
                    receipt.content.images = [candidateImage];
                    unhealthyCandidateConfig = candidateImage.configDigest;
                }
                request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                    context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                if (startFirst || replacesStartFirst) environment.content.ownServer!.rollout = startFirst ? 'startFirst' : 'recreate';
                if (rotatesSecret) {
                    // The serving receipt still uses the old seal while the candidate uses the new one.
                    startSecretValue();
                    environment.content.bindings = [createDeploymentSecretVariableBindingV1({
                        name: secretBinding.name, phase: 'runtime', resourceId: 'review-secret', resourceRevision: 2,
                    })];
                    runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer,
                        secretMark: environmentSecretMarkFixture(environment.content.secretAnchor!.value, 'grant'),
                        subject: { v: 1, kind: 'secret', machineId: 'machine-a', installationId: 'installation-a',
                            environmentId: environment.environment.id, resourceId: 'review-secret', resourceRevision: 2 },
                        installationXWingPublicKey, content: { kind: 'secret', value: 'release-two-fixture' } }));
                }
                environmentReads = 0;
            }
            const candidateMigration = scenario.startsWith('candidate_') && !startFirst;
            if (candidateMigration) Object.assign(environment.content.ownServer!, {
                migration: { service: 'app', argv: ['migrate', '--candidate-release'] },
            });
            else if (!scenario.startsWith('adopted_') && scenario !== 'private_publication_failed_attempt' && scenario !== 'private_publication_matching_restore' && scenario !== 'private_publication_forward_withdrawal')
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
            if (scenario === 'candidate_pending_check_zero' || scenario === 'candidate_check_nonzero') {
                // The declared check's native exit zero proves no migration work.
                // Leave the create-default backup enabled: no backup parent may
                // be needed merely to discover that there is nothing to migrate.
                Object.assign(environment.content.ownServer!, { backupBeforeMigration: true,
                    migrationFailurePolicy: 'ask', migration: { service: 'app', argv: ['migrate', '--candidate-release'],
                        pendingCheck: { argv: ['pending', '--candidate-release'] } } });
            }
            if (scenario === 'candidate_check_nonzero') await docker.setCommandOutcome({ exitCode: 7 });
            if (scenario === 'candidate_backup_required') environment.content.ownServer!.backupBeforeMigration = true;
            if (scenario === 'candidate_direct_url') {
                for (const [name, resourceId, value] of [['DATABASE_URL', 'pooled', 'pooled-connection-fixture'],
                    ['DIRECT_URL', 'direct', 'direct-connection-fixture']]) {
                    const binding = createDeploymentSecretVariableBindingV1({ name, phase: 'runtime', resourceId, resourceRevision: 1 });
                    environment.content.bindings.push(binding);
                    runtimeGrants.push(await sealMachineSecretGrant({ issuer: machineSecretGrantTestIssuer, subject: { v: 1, kind: 'secret', machineId: 'machine-a',
                        installationId: 'installation-a', environmentId: environment.environment.id, resourceId, resourceRevision: 1 },
                        installationXWingPublicKey, content: { kind: 'secret', value } }));
                }
                await docker.setCommandOutcome({ expectedServiceValues: { environment: { DATABASE_URL: 'direct-connection-fixture' } } });
            }
            phase('review');
            if (reviewStateful) {
                const before = (await docker.readInvocations()).length;
                await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext }))
                    .rejects.toMatchObject({ data: { code: 'native_failed',
                        details: { reason: 'deployment_start_first_unavailable' } } });
                expect((await docker.readInvocations()).slice(before).some(call =>
                    call.args.some(arg => ['build', 'pull', 'up'].includes(arg)))).toBe(false);
                return;
            }
            if (scenario === 'required_project_secret') {
                await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext }))
                    .rejects.toMatchObject({ data: { code: 'secret_missing', details: {
                        deployable: false, missingRequiredSecretNames: ['UNBOUND_PROJECT_SECRET'],
                    } } });
                expect((await docker.readInvocations()).some(call => call.args.some(arg => ['up', 'stop', 'down'].includes(arg)))).toBe(false);
                return;
            }
            if (scenario === 'adopted_installation_changed') {
                await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext }))
                    .rejects.toMatchObject({ code: 'target_mismatch' });
                expect((await docker.readInvocations()).some(call => call.args.some(arg => ['up', 'stop', 'down'].includes(arg)))).toBe(false);
                return;
            }
            if (scenario === 'adopted_other_environment') {
                environment.environment.purpose = 'preview';
                await docker.seedComposeGeneration('preexisting-compose-project');
            }
            if (scenario === 'adopted_origin_changed') {
                await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext }))
                    .rejects.toMatchObject({ code: 'native_failed', details: { reason: 'native_origin_changed' } });
                expect((await docker.readInvocations()).some(call => call.args.includes('up') || call.args.includes('stop') || call.args.includes('down'))).toBe(false);
                return;
            }
            if (scenario === 'adopted_other_environment') {
                await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext }))
                    .rejects.toMatchObject({ code: 'target_mismatch' });
                expect((await docker.readInvocations()).some(call => call.args.includes('up') || call.args.includes('stop') || call.args.includes('down'))).toBe(false);
                return;
            }
            const review = await target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: sourceContext });
            if (scenario.startsWith('joining_current')) {
                // The joining installation has never hosted U or B. Restore
                // consumes U's immutable artifacts without expecting a B incumbent.
                serving.content = { ...structuredClone(receipt.content), ownServer: { approvedInputBasis: {
                    ...structuredClone(review.inputBasis), members: [{ machineId: 'machine-b', installationId: 'installation-b' }],
                } } };
                if (scenario === 'joining_current_successor') {
                    const predecessorTargetLinkId = 'prior-runtime-link';
                    environment.targetLinks[0].targetLink.predecessorTargetLinkId = predecessorTargetLinkId;
                    serving.deployment.targetLinkId = predecessorTargetLinkId;
                    serving.content.ownServer!.approvedInputBasis.targetLinkId = predecessorTargetLinkId;
                    serving.content.ownServer!.approvedInputBasis.bindings = serving.content.ownServer!.approvedInputBasis.bindings
                        .map(binding => binding.purpose === 'registry' ? { ...binding, targetLinkId: predecessorTargetLinkId } : binding);
                    // The Docker process is the external registry boundary.
                    // Model a cold joining engine while retaining registry
                    // image bytes in this process fixture for the later pull.
                    const executable = await readFile(docker.executablePath, 'utf8');
                    const firstLine = executable.indexOf('\n') + 1;
                    const requireRegistryAuth = String.raw`const fixtureFs = require('node:fs');
const fixturePath = require('node:path');
const fixturePulled = fixturePath.join(__dirname, 'retained-registry-pulled');
if (process.argv.includes('image') && process.argv.includes('inspect') && !fixtureFs.existsSync(fixturePulled)) process.exit(1);
if (process.argv.includes('image') && process.argv.includes('pull') && process.argv.some(arg => arg.startsWith('registry.example.test/'))) {
    const fixtureConfig = process.env.DOCKER_CONFIG && JSON.parse(fixtureFs.readFileSync(fixturePath.join(process.env.DOCKER_CONFIG, 'config.json'), 'utf8'));
    if (fixtureConfig?.auths?.['registry.example.test']?.auth !== Buffer.from('deploy:retained-registry-sentinel').toString('base64')) {
        process.stderr.write('fixture_registry_auth_required'); process.exit(1);
    }
    fixtureFs.writeFileSync(fixturePulled, 'pulled'); process.exit(0);
}
`;
                    await writeFile(docker.executablePath, executable.slice(0, firstLine) + requireRegistryAuth + executable.slice(firstLine));
                }
                const immutableUniform = structuredClone(serving);
                environment.targetLinks[0].targetLink.members[0].state = 'joining';
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const before = (await docker.readInvocations()).length;
                if (scenario === 'joining_current_successor') {
                    expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'restore', selectedDeploymentId: 'unrelated-environment-release' }))
                        .toMatchObject({ ok: false, errorCode: 'target_mismatch' });
                    expect((await docker.readInvocations()).length).toBe(before);
                }
                const joined = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'restore', selectedDeploymentId: serving.deployment.id });
                expect(joined, JSON.stringify(joined)).toMatchObject({ ok: true, state: 'running' });
                expect(receipt.content.machineResults).toEqual([expect.objectContaining({ currentDeploymentId: serving.deployment.id,
                    restoration: 'succeeded', health: 'healthy' })]);
                expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                if (scenario === 'joining_current_successor') {
                    expect(await readFile(join(root, 'docker', 'retained-registry-pulled'), 'utf8')).toBe('pulled');
                }
                const native = (await docker.readInvocations()).slice(before);
                expect(native.filter(call => call.args.includes('up'))).toHaveLength(1);
                expect(native.some(call => call.args.includes('build'))).toBe(false);
                expect(serving).toEqual(immutableUniform);
                return;
            }
            // Preview and basis consume the same captured Environment; the
            // later mutation CAS admits edits without a second review read.
            if (scenario !== 'canonical_home_build') expect(environmentReads).toBe(1);
            if (scenario === 'runtime_stage') {
                serving.content.ownServer = { approvedInputBasis: { ...review.inputBasis, sourceIntent: serving.content.sourceIntent },
                    referenceAddresses: [{ machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'runtime', name: 'RUNNING_SERVICE_URL',
                        source: { kind: 'reference', environmentId: environment.environment.id, export: 'application', via: 'auto' },
                        address: 'http://app:2000' }] };
                const referenceReview = await target.review({ actionId: request.actionId, input: request.input,
                    content: receipt.content, context: sourceContext });
                expect(referenceReview.reviewedEffect).toMatchObject({
                    referenceChanges: [{ name: 'RUNNING_SERVICE_URL', phase: 'runtime' }],
                });
                expect(DeploymentApprovalReviewV1Schema.parse(referenceReview.reviewedEffect)).toEqual(referenceReview.reviewedEffect);
            }
            if (scenario === 'canonical_home_build') {
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const built = await buildOwnServerDeploymentReceipt(host, request);
                expect(built, JSON.stringify(built)).toMatchObject({ ok: true, state: 'running' });
                expect(isOwnServerBuildReceiptComplete(receipt.content)).toBe(true);
                expect(receipt.content.ownServer.imageArchives?.every(archive => archive.holder.serverId === homeServerIdentityId)).toBe(true);
                expect(receipt.content.ownServer.sources).toEqual(expect.arrayContaining([
                    expect.objectContaining({ role: 'build', machineId: host.machineId, installationId: 'installation-a' }),
                ]));
                const instanceId = resolveOwnServerDeploymentEnvironmentInstanceIdForHost(homeServerIdentityId, environment.environment.id);
                const expectedRoot = join(await resolveOwnServerDeploymentRootForHost(root, profile.id), instanceId,
                    'builds', receipt.deployment.id);
                expect((await docker.readInvocations()).some(call => call.args[call.args.indexOf('--project-directory') + 1] === expectedRoot)).toBe(true);
                return;
            }
            if (scenario === 'review_receipt_scope') {
                expect(review.inputBasis.sourceIntent).toEqual(receipt.content.sourceIntent);
                expect(memberReceiptReads).toBe(1);
                return;
            }
            if (scenario === 'private_publication_matching_restore') {
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: true });
                Object.assign(serving, structuredClone(receipt));
                serving.deployment.state = 'succeeded';
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                receipt.deployment = { ...receipt.deployment, id: 'private-after-unshared', actionOperationId: 'private-operation',
                    contentArtifactId: 'private-content', revision: 1, state: 'queued' };
                receipt.content = { ...receipt.content, ownServer: undefined, steps: [] };
                environment.content.ownServer!.serviceExports = [{ key: 'application', service: 'app', containerPort: 3000,
                    scheme: 'http', exposure: 'privateNetwork', privateNetwork: 'shop-net' }];
                request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                    context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                const candidateReview = await target.review({ actionId: request.actionId, input: request.input,
                    content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: candidateReview.inputBasis };
                expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: false });
                expect(retainedPrivateExports).toEqual(['application']);
                const activations = (await docker.readInvocations()).filter(call => call.args.includes('up')).length;
                expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'observe', selectedDeploymentId: serving.deployment.id })).toMatchObject({ ok: true });
                expect(retainedPrivateExports).toEqual(['application']);
                expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'restore', selectedDeploymentId: serving.deployment.id })).toMatchObject({ ok: true });
                expect((await docker.readInvocations()).filter(call => call.args.includes('up'))).toHaveLength(activations);
                expect(retainedPrivateExports).toEqual([]);
                return;
            }
            if (scenario === 'private_publication_failed_attempt' || scenario === 'private_publication_forward_withdrawal') {
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                if (scenario === 'private_publication_failed_attempt') await docker.failImageHealth(image.configDigest);
                const attempted = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                expect(attempted).toMatchObject({ ok: scenario === 'private_publication_forward_withdrawal' });
                expect(retainedPrivateExports, JSON.stringify(attempted)).toEqual(['application']);
                expect((await docker.readInvocations()).some(call => call.args.includes('up'))).toBe(true);
                if (scenario === 'private_publication_failed_attempt') {
                    recoveryCapture = structuredClone(receipt);
                    recoveryCapture.deployment.state = 'failed';
                } else {
                    Object.assign(serving, structuredClone(receipt));
                    serving.deployment.state = 'succeeded';
                    environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                }
                receipt.deployment = { ...receipt.deployment, id: 'unshared-after-failure', actionOperationId: 'unshared-operation',
                    contentArtifactId: 'unshared-content', revision: 1, state: 'queued' };
                receipt.content = { ...receipt.content, ownServer: undefined, machineResults: [], steps: [] };
                environment.content.ownServer!.serviceExports = [];
                request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                    context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                const unshared = await target.review({ actionId: request.actionId, input: request.input,
                    content: receipt.content, context: sourceContext });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: unshared.inputBasis };
                const unsharedResult = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                expect(retainedPrivateExports).toEqual([]);
                if (scenario === 'private_publication_forward_withdrawal') {
                    expect(unsharedResult, JSON.stringify(unsharedResult)).toMatchObject({ ok: true });
                    earlierReceipt = structuredClone(serving);
                    Object.assign(serving, structuredClone(receipt));
                    serving.deployment.state = 'succeeded';
                    environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                    // A successful unshared baseline already withdrew old permits.
                    // Ordinary unshared deploys must work without native elevation.
                    firewallElevationAvailable = false;
                    receipt.deployment = { ...receipt.deployment, id: 'ordinary-unshared', actionOperationId: 'ordinary-operation',
                        contentArtifactId: 'ordinary-content', revision: 1, state: 'queued' };
                    receipt.content = { ...receipt.content, ownServer: undefined, machineResults: [], steps: [] };
                    request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                        receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                        context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                    const ordinary = await target.review({ actionId: request.actionId, input: request.input,
                        content: receipt.content, context: sourceContext });
                    receipt.deployment.state = 'running';
                    receipt.content.ownServer = { approvedInputBasis: ordinary.inputBasis };
                    const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
                    expect(retainedPrivateExports).toEqual([]);
                }
                return;
            }
            if (scenario === 'iroh_publication_loopback' || scenario === 'iroh_publication_refused'
                || scenario === 'iroh_publication_host_network'
                || scenario === 'private_publication_refused' || scenario === 'private_publication_withdrawal_refused') {
                if (scenario === 'private_publication_withdrawal_refused') serving.content.ownServer = {
                    approvedInputBasis: { ...review.inputBasis, ownServer: { ...review.inputBasis.ownServer!,
                        serviceExports: [{ key: 'application', service: 'app', containerPort: 3000, scheme: 'http',
                            exposure: 'privateNetwork', privateNetwork: 'shop-net' }] } },
                };
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                if (scenario === 'iroh_publication_loopback') expect(result).toMatchObject({ ok: true });
                else {
                    expect(result).toMatchObject({ ok: false, errorCode: 'private_scope_unenforceable' });
                    expect((await docker.readInvocations()).some(call => call.args.includes('up'))).toBe(false);
                }
                return;
            }
            if (networkRefused || scenario === 'stop_first_route_unknown') {
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                receipt.content.onFailure = 'rollbackAll';
                receipt.content.machineResults = [{ ...serving.content.machineResults[0]!, activation: 'pending', steps: [] }];
                const previous = await docker.readContainerIds();
                const before = (await docker.readInvocations()).length;
                const result = await target.execute(request);
                const native = (await docker.readInvocations()).slice(before);
                const current = await docker.readContainerIds();
                if (!networkRefused) {
                    expect(result).toMatchObject({ state: 'outcome_unknown' });
                    // The reply was lost after the write: nobody knows where the address points, so nothing is moved back.
                    expect(routeWrites).toHaveLength(1);
                    expect(native.filter(call => call.args.includes('up'))).toHaveLength(1);
                    expect(receipt.content.machineResults).toEqual([expect.objectContaining({ activation: 'outcome_unknown' })]);
                    expect(receipt.content.machineResults[0]!.restoration).toBeUndefined();
                    return;
                }
                expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'native_effect_failed' });
                expect(receipt.deployment.state).toBe('failed');
                expect(receipt.content.failure).toMatchObject({ code: 'native_effect_failed', phase: 'activate' });
                expect(receipt.content.machineResults).toEqual([expect.objectContaining({ activation: 'failed',
                    restoration: 'succeeded', currentDeploymentId: serving.deployment.id })]);
                if (startFirst || replacesStartFirst) {
                    // The serving version was never touched, and the new one doesn't stay beside it.
                    expect(routeWrites).toEqual([]);
                    expect(native.some(call => call.args.includes('stop') && previous.some(id => call.args.includes(id)))).toBe(false);
                    expect(current).toEqual(previous);
                } else {
                    // The old version's images run again, and the address points at them.
                    expect(native.filter(call => call.args.includes('up'))).toHaveLength(2);
                    expect(current).toHaveLength(previous.length);
                    const route = JSON.stringify(caddyState?.server ?? null);
                    for (const id of current) expect(route).toContain(`${id.slice(0, 12)}:3000`);
                }
                if (rotatesSecret) {
                    const servingEnvironment = await docker.readRuntimeEnvironment('app');
                    expect(servingEnvironment.DEPLOY_PASSWORD === 'review-secret-value-sentinel',
                        'the serving release uses its original fixture value').toBe(true);
                }
                return;
            }
            if (replaceRoute) {
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const previous = incumbentNativeIds;
                const previousNetworks = await docker.readNetworkIds();
                const assertOwnStopsExpected = followReplacedServices();
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                expect(result, JSON.stringify(result)).toMatchObject({ ok: true, state: 'running' });
                assertOwnStopsExpected();
                const current = await docker.readContainerIds();
                expect(previous.length).toBeGreaterThan(0);
                if (replacesStartFirst) {
                    const networks = await docker.readNetworkIds();
                    expect(networks).toHaveLength(1);
                    expect(previousNetworks).toHaveLength(1);
                    expect(previousNetworks).not.toContain(networks[0]);
                }
                expect(current).toHaveLength(previous.length);
                expect(current.every(id => !previous.includes(id))).toBe(true);
                const route = JSON.stringify(caddyState?.server ?? null);
                for (const id of current) expect(route).toContain(`${id.slice(0, 12)}:3000`);
                for (const id of previous) expect(route).not.toContain(`${id.slice(0, 12)}:3000`);
                return;
            }
            if (startFirst) {
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const otherEnvironment = scenario === 'candidate_start_first_restore_other_environment';
                if (scenario === 'candidate_start_first_restore_before_value' || otherEnvironment) startSecretValue();
                const before = (await docker.readInvocations()).length;
                phase('start-first-member');
                const assertOwnStopsExpected = followReplacedServices();
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                phase('start-first-settled');
                if (scenario !== 'candidate_start_first_unknown') {
                    expect(result, result.ok ? 'activated' : result.errorCode).toMatchObject({ ok: true, state: 'running' });
                }
                const native = (await docker.readInvocations()).slice(before);
                expect(routeWrites).toHaveLength(1);
                const stop = native.findIndex(call => call.args[0] === 'container' && call.args[1] === 'stop');
                const up = native.filter(call => call.args.includes('up'));
                expect(up).toHaveLength(1);
                expect(up[0]!.args).toContain('--wait');
                expect(up[0]!.args[up[0]!.args.indexOf('--project-name') + 1]).toMatch(/^happier-g-/u);
                if (scenario === 'candidate_start_first_unknown') {
                    expect(result).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
                    expect(stop).toBe(-1);
                    expect(native.some(call => call.args[0] === 'container' && call.args[1] === 'rm')).toBe(false);
                } else {
                    assertOwnStopsExpected();
                    expect(stop).toBeGreaterThanOrEqual(0);
                    expect(before + stop).toBeGreaterThanOrEqual(routeWrites[0]!);
                    expect(native[stop]!.args).toEqual(['container', 'stop', ...incumbentNativeIds]);
                    expect(receipt.content.machineResults).toEqual([expect.objectContaining({ activation: 'succeeded', health: 'healthy' })]);
                }
                if (rotatesSecret) {
                    const servingEnvironment = await docker.readRuntimeEnvironment('app');
                    expect(servingEnvironment.DEPLOY_PASSWORD === 'release-two-fixture',
                        'the newly serving release uses the rotated fixture value').toBe(true);
                }
                if (reverseStartFirst) {
                    if (scenario === 'candidate_start_first_restore_join_recovery') {
                        // A prior B reached native success, but its Environment
                        // rollout failed before this joining member was committed.
                        earlierReceipt = structuredClone(receipt);
                        earlierReceipt.deployment.state = 'failed';
                        receipt.deployment = { ...receipt.deployment, id: 'join-recovery', actionOperationId: 'join-recovery-operation',
                            contentArtifactId: 'join-recovery-content', revision: 1 };
                        receipt.content = { ...receipt.content, ownServer: { approvedInputBasis: review.inputBasis }, steps: [],
                            machineResults: receipt.content.machineResults.map(({ machineId, installationId, currentDeploymentId }) => ({
                                machineId, installationId, currentDeploymentId, steps: [], activation: 'pending', health: 'unknown',
                            })) };
                        environment.targetLinks[0].targetLink.members[0].state = 'joining';
                        request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                            receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1 },
                            context: { ...request.context, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                    }
                    if (unhealthyCandidateConfig) {
                        expect(unhealthyCandidateConfig).not.toBe(serving.content.images[0]!.configDigest);
                        await docker.failImageHealth(unhealthyCandidateConfig);
                        const nativeImage: unknown = JSON.parse(execFileSync(process.execPath,
                            [docker.executablePath, 'image', 'inspect', unhealthyCandidateConfig], { encoding: 'utf8' }));
                        if (!Array.isArray(nativeImage)) throw new Error('Expected native candidate image inspection');
                        const firstImage: unknown = nativeImage[0];
                        if (!firstImage || typeof firstImage !== 'object' || !('Id' in firstImage) || typeof firstImage.Id !== 'string')
                            throw new Error('Expected native candidate image identity');
                        const replicas: unknown = JSON.parse(execFileSync(process.execPath,
                            [docker.executablePath, 'inspect', '--type', 'container', ...forwardNativeIds], { encoding: 'utf8' }));
                        expect(replicas).toEqual(forwardNativeIds.map(id => expect.objectContaining({ Id: id, Image: firstImage.Id,
                            State: expect.objectContaining({ Status: 'running', Health: { Status: 'unhealthy' } }) })));
                        phase('confirmed-unhealthy-candidate');
                    }
                    if (otherEnvironment) {
                        // The Home names a deployment somebody else prepared for another Environment.
                        serving.content.secretMark = environmentSecretMarkFixture('B'.repeat(43), 'deployment');
                        const nativeBefore = (await docker.readInvocations()).length;
                        expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                            phase: 'restore', selectedDeploymentId: serving.deployment.id })).toMatchObject({ ok: false, errorCode: 'client_required' });
                        expect((await docker.readInvocations()).slice(nativeBefore).some(call => call.args.includes('up'))).toBe(false);
                        expect(await docker.readContainerIds()).toEqual(forwardNativeIds);
                        return;
                    }
                    const restoreRefused = scenario === 'candidate_start_first_restore_refused';
                    const forwardNetworks = restoreRefused ? await docker.readNetworkIds() : [];
                    if (restoreRefused) await docker.failImageHealth(serving.content.images[0]!.configDigest);
                    const reverseBefore = (await docker.readInvocations()).length;
                    phase('reverse-start-first');
                    const restored = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'restore', selectedDeploymentId: serving.deployment.id });
                    phase('reverse-start-first-settled');
                    const reverse = (await docker.readInvocations()).slice(reverseBefore);
                    if (restoreRefused) {
                        expect(restored).toMatchObject({ ok: false, errorCode: 'native_failed' });
                        expect(routeWrites).toHaveLength(1);
                        expect(await docker.readContainerIds()).toEqual(forwardNativeIds);
                        expect(await docker.readNetworkIds()).toEqual(forwardNetworks);
                        expect(receipt.content.machineResults).toEqual([expect.objectContaining({
                            restoration: 'failed', currentDeploymentId: receipt.deployment.id, health: 'healthy',
                        })]);
                        return;
                    }
                    expect(restored, restored.ok ? 'restored' : restored.errorCode).toMatchObject(
                        scenario === 'candidate_start_first_restore_unknown'
                            ? { ok: false, errorCode: 'outcome_unknown' } : { ok: true, state: 'running' });
                    expect(routeWrites).toHaveLength(2);
                    expect(routeGenerations[1]).toEqual({ candidate: routeGenerations[0]!.incumbent,
                        incumbent: routeGenerations[0]!.candidate });
                    const reactivation = reverse.filter(call => call.args.includes('up'));
                    expect(reactivation).toHaveLength(1);
                    expect(reactivation[0]!.args).toContain('--wait');
                    expect(reactivation[0]!.args[reactivation[0]!.args.indexOf('--project-name') + 1]).toBe(routeGenerations[0]!.incumbent);
                    const stopForward = reverse.findIndex(call => call.args[0] === 'container' && call.args[1] === 'stop');
                    if (scenario === 'candidate_start_first_restore_unknown') {
                        expect(stopForward).toBe(-1);
                        expect(reverse.some(call => call.args[0] === 'container' && call.args[1] === 'rm')).toBe(false);
                    } else {
                        expect(stopForward).toBeGreaterThanOrEqual(0);
                        expect(reverseBefore + stopForward).toBeGreaterThanOrEqual(routeWrites[1]!);
                        expect(reverse[stopForward]!.args).toEqual(['container', 'stop', ...forwardNativeIds]);
                        expect(receipt.content.machineResults).toEqual([expect.objectContaining({ restoration: 'succeeded',
                            currentDeploymentId: serving.deployment.id, health: 'healthy' })]);
                    }
                }
                return;
            }
            if (scenario === 'member_health' || scenario === 'member_health_changed') {
                expect(review.inputBasis.health).toEqual([{ service: 'app', participates: false }]);
                expect(DeploymentApprovalReviewV1Schema.parse(review.reviewedEffect)).toMatchObject({
                    health: [{ service: 'app', participates: false }],
                });
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                await docker.changeNativeHealth('app', 'unhealthy');
                if (scenario === 'member_health_changed') environment.content.template!.health = [{ service: 'app', participates: true }];
                const nativeBefore = (await docker.readInvocations()).length;
                const result = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate', selectedDeploymentId: receipt.deployment.id });
                if (scenario === 'member_health_changed') {
                    expect(result).toMatchObject({ ok: true, state: 'running' });
                    expect((await docker.readInvocations()).slice(nativeBefore).some(call => call.args.includes('up'))).toBe(true);
                } else {
                    expect(result).toMatchObject({ ok: true, state: 'running' });
                    expect(receipt.content.machineResults).toEqual([expect.objectContaining({ activation: 'succeeded', health: 'unverified' })]);
                    expect(mounted.registry.projectManagedServices.listProjectServices().find(handle => handle.kind === 'environment')?.snapshot().state)
                        .toBe('unhealthy');
                    // Automatic restoration consumes the original release's
                    // readiness policy even after the template's policy changes.
                    Object.assign(serving, structuredClone(receipt));
                    serving.deployment.state = 'running_unverified';
                    environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                    environment.content.template!.health = [{ service: 'app', participates: true }];
                    const changedReview = await target.review({ actionId: request.actionId, input: request.input,
                        content: receipt.content, context: sourceContext });
                    receipt.deployment = { ...receipt.deployment, id: 'restore-health-policy', actionOperationId: 'restore-health-policy-action',
                        contentArtifactId: 'restore-health-policy-content', revision: 1 };
                    receipt.content = { ...receipt.content, ownServer: { approvedInputBasis: changedReview.inputBasis },
                        machineResults: receipt.content.machineResults.map(row => ({ ...row, currentDeploymentId: 'candidate-b' })) };
                    const restoration = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                        receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1, state: 'running' as const },
                        context: { ...sourceContext, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                    expect(await target.executeMember({ request: restoration, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'restore', selectedDeploymentId: serving.deployment.id })).toMatchObject({ ok: true, state: 'running' });
                    expect(receipt.content.machineResults).toEqual([expect.objectContaining({ restoration: 'succeeded', health: 'unverified' })]);
                }
                return;
            }
            if (candidateMigration) {
                expect(environment.targetLinks[0].targetLink.activeDeploymentId).toBeUndefined();
                expect(mounted.registry.projectManagedServices.listProjectServices().filter(handle => !incumbentServices.has(handle))).toEqual([]);
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const nativeBefore = (await docker.readInvocations()).length;
                const member = { machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate' as const, selectedDeploymentId: receipt.deployment.id };
                const result = await target.executeMember({ ...member, request });
                if (scenario === 'candidate_backup_required' || scenario === 'candidate_check_nonzero') {
                    // Pending work now reaches backup preparation. This fixture
                    // has no configured native destination; it must not migrate
                    // without the required recovery capture.
                    expect(result).toMatchObject({ ok: false, errorCode: 'backup_required' });
                    const native = (await docker.readInvocations()).slice(nativeBefore);
                    expect(native.some(call => call.args.includes('up') || call.args.includes('migrate') || call.args.includes('restic'))).toBe(false);
                    expect(native.filter(call => call.args.includes('run'))).toHaveLength(scenario === 'candidate_check_nonzero' ? 1 : 0);
                    expect(receipt.content.steps.some(step => step.id === 'own-server-migration')).toBe(false);
                    return;
                }
                expect(result, result.ok ? 'activated' : result.errorCode).toMatchObject({ ok: true, state: 'running' });
                const nativeAfter = (await docker.readInvocations()).length;
                const foreignParent = { ...request, context: { ...request.context,
                    operationAcceptance: { operationId: 'not-the-admitted-deployment', accept() {} } } };
                expect(await target.executeMember({ ...member, request: foreignParent }))
                    .toMatchObject({ ok: false, errorCode: 'operation_unavailable' });
                expect(await target.executeMember({ ...member, request, installationId: 'replaced-installation' }))
                    .toMatchObject({ ok: false, errorCode: 'target_mismatch' });
                const cancelled = new AbortController(); cancelled.abort();
                expect(await target.executeMember({ ...member, request: { ...request,
                    context: { ...request.context, signal: cancelled.signal } } }))
                    .toMatchObject({ ok: false, errorCode: 'cancelled' });
                expect((await docker.readInvocations()).length).toBe(nativeAfter);
                const native = (await docker.readInvocations()).slice(nativeBefore);
                const commands = native.filter(call => call.args.includes('run'));
                expect(commands).toHaveLength(1);
                const migration = native.findIndex(call => call.args.includes('run'));
                const activation = native.findIndex(call => call.args.includes('up'));
                expect(migration).toBeGreaterThanOrEqual(0);
                expect(activation).toBeGreaterThan(migration);
                expect(native[migration].args.slice(native[migration].args.indexOf('run'))).toEqual([
                    'run', '--rm', '-T', '--pull', 'never', '--no-deps', 'app',
                    scenario === 'candidate_pending_check_zero' ? 'pending' : 'migrate', '--candidate-release',
                ]);
                if (scenario === 'candidate_pending_check_zero') {
                    expect(native.some(call => call.args.includes('migrate') || call.args.includes('backup') || call.args.includes('restic'))).toBe(false);
                    expect(receipt.content.steps).toEqual(expect.arrayContaining([
                        expect.objectContaining({ id: 'own-server-migration-pending-check', state: 'succeeded' }),
                        expect.objectContaining({ id: 'own-server-migration', state: 'skipped' }),
                    ]));
                    expect(receipt.content.ownServer?.stageLogs?.[0]?.steps)
                        .toEqual(expect.arrayContaining([expect.objectContaining({ ref: 'own-server-migration-pending-check' })]));
                }
                expect(native[migration].cwd).toContain(receipt.deployment.id);
                expect(native[migration].files).toHaveLength(1);
                // AM-9 sends private native stdin. Inspect only boundary-produced
                // facts, never retain or parse a secret-bearing rendered model.
                expect(await docker.readCommandConfigurations()).toEqual([{ imageConfigDigest: image.configDigest,
                    environmentMatchesExpected: true }]);
                expect(native.some(call => call.args.includes('exec') || call.args.includes('build') || call.args.includes('--service-ports'))).toBe(false);
                return;
            }
            if (scenario === 'cleanup_without_candidate' || scenario === 'cleanup_source_failure' || scenario === 'cleanup_native_candidate') {
                delete environment.targetLinks[0].targetLink.activeDeploymentId;
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                receipt.deployment.state = 'running';
                receipt.content.machineResults = [{ machineId: 'machine-a', installationId: 'installation-a',
                    actionOperationId: receipt.deployment.actionOperationId, activation: 'failed', health: 'unknown', steps: [] }];
                if (scenario === 'cleanup_source_failure') {
                    expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: false });
                    expect(receipt.content.ownServer?.sources).toContainEqual(expect.objectContaining({ role: 'runtime' }));
                    expect(receipt.content.machineResults[0]?.steps).not.toContainEqual(expect.objectContaining({
                        id: 'own-server-candidate-cleanup', state: 'succeeded' }));
                    await docker.setImageInspectionOutput(null);
                }
                if (scenario === 'cleanup_native_candidate') {
                    expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: true });
                    expect((await docker.readContainerIds()).length).toBeGreaterThan(0);
                }
                const acquisitionsBeforeCleanup = runtimeAcquisitions;
                const cleaned = await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'cleanup', selectedDeploymentId: receipt.deployment.id });
                // A failure before generation registration leaves no native generation to remove.
                expect(cleaned).toMatchObject({ ok: true });
                if (scenario === 'cleanup_without_candidate') expect(runtimeAcquisitions - acquisitionsBeforeCleanup).toBe(0);
                if (scenario === 'cleanup_native_candidate') expect(runtimeAcquisitions - acquisitionsBeforeCleanup).toBeGreaterThan(0);
                expect(receipt.content.machineResults[0]?.steps).toContainEqual(expect.objectContaining({
                    id: 'own-server-candidate-cleanup', state: 'succeeded' }));
                expect(await docker.readContainerIds()).toEqual([]);
                return;
            }
            if (!retainedHealth && !runtimeRead && !telemetry && scenario !== 'runtime_stage') {
                delete environment.targetLinks[0].targetLink.activeDeploymentId;
                receipt.deployment.state = 'running';
                receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
                const environmentsBefore = memberEnvironmentReads;
                const receiptsBefore = memberReceiptReads;
                const nativeBefore = (await docker.readInvocations()).length;
                phase('member');
                if (scenario === 'admitted_placement_changed') {
                    environment.environment.controllerMachineId = 'next-controller';
                    environment.environment.buildMachineId = 'next-builder';
                    const link = environment.targetLinks[0].targetLink;
                    link.machines = ['next-machine'];
                    link.members = [{ machineId: 'next-machine', installationId: 'next-installation', state: 'active' }];
                    link.revision++;
                }
                if (scenario === 'adopted_generation_changed') await docker.seedComposeGeneration('preexisting-compose-project');
                const member = { request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'activate' as const, selectedDeploymentId: receipt.deployment.id };
                const result = scenario === 'member_child_cost' ? await (async () => {
                    let receiptRead = false;
                    let metadataOverlapped = false;
                    const storage = createCliDeploymentActionDeps({ serverHttpBaseUrl, admitAccount: async () => null,
                        resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                        async dispatchReceipt() { throw new Error('Member reads must not allocate a receipt'); } });
                    const artifacts = createAccountArtifactStore({ credentials, getAccountEncryptionMode: async () => 'plain' });
                    const ports = {
                        target,
                        async storage(...args: Parameters<NonNullable<typeof storage.deploymentAction>>) {
                            receiptRead = true;
                            try { return await storage.deploymentAction!(...args); }
                            finally { receiptRead = false; }
                        },
                        async prepareEnvironmentRead(environmentRead: { environmentId: string; context: ActionExecutorContext }) {
                            metadataOverlapped = receiptRead;
                            return () => measuredHost.readEnvironment(environmentRead);
                        },
                        open: (id: string) => artifacts.read(id, { prepareRecipients: false, includeSharedAudience: false }),
                        async assertCurrent(context: ActionExecutorContext) { context.signal?.throwIfAborted(); },
                        async domainNative() { throw new Error('Member dispatch must not enter Domain execution'); },
                        async teardown() { throw new Error('Member dispatch must not enter teardown'); },
                        async prepareCandidate() { throw new Error('Member dispatch must not author another candidate'); } };
                    const child = createDaemonDeploymentChildExecutor(measuredHost, ports);
                    const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: request.actionId,
                        input: request.input, machineId: member.machineId, installationId: member.installationId,
                        phase: member.phase, selectedDeploymentId: member.selectedDeploymentId,
                        deploymentId: receipt.deployment.id, actionOperationId: receipt.deployment.actionOperationId });
                    if (job.kind !== 'member') throw new Error('Expected a member child job');
                    const nativeBeforeRefusals = (await docker.readInvocations()).length;
                    expect(await child({ ...job, actionOperationId: 'another-operation' }, request.context))
                        .toMatchObject({ ok: false, errorCode: 'operation_unavailable' });
                    expect(await child({ ...job, installationId: 'replaced-installation' }, request.context))
                        .toMatchObject({ ok: false, errorCode: 'target_mismatch' });
                    expect(await docker.readInvocations()).toHaveLength(nativeBeforeRefusals);
                    const headersBefore = memberHeaderReads;
                    const result = await child(job, request.context);
                    expect(memberHeaderReads - headersBefore).toBe(1);
                    expect(metadataOverlapped).toBe(true);
                    return result;
                })() : await target.executeMember(member);
                phase('member-settled');
                const native = (await docker.readInvocations()).slice(nativeBefore);
                if (scenario === 'adopted_generation_changed' || scenario === 'adopted_generation_admission_changed') {
                    expect(result).toMatchObject({ ok: false, errorCode: 'deployment_conflict' });
                    expect(native.some(call => call.args.some(arg => ['up', 'stop', 'down'].includes(arg)))).toBe(false);
                    return;
                }
                // The child RPC result is untyped across job kinds; the diagnostic carries it whole.
                expect(result, JSON.stringify({ result,
                    config: native.filter(call => call.args.includes('config')).length,
                    launches: native.length })).toMatchObject({ ok: true, state: 'running' });
                if (scenario === 'member_cost') {
                    // One admitted input snapshot; stage-log/source publication
                    // uses the authoritative CAS result, and member settlement
                    // reuses the held receipt without an extra pre-CAS read.
                    expect.soft(memberEnvironmentReads - environmentsBefore).toBe(1);
                    expect(memberReceiptReads - receiptsBefore).toBe(1);
                } else if (scenario === 'member_child_cost') {
                    // The receiving child opens one admitted snapshot. Native
                    // execution and member settlement consume it without extra receipt reads.
                    expect.soft(memberEnvironmentReads - environmentsBefore).toBe(1);
                    expect(memberReceiptReads - receiptsBefore).toBe(0);
                } else if (scenario === 'canonical_home_prepare') {
                    expect(host.serverId).not.toBe(homeServerIdentityId);
                    const instanceId = resolveOwnServerDeploymentEnvironmentInstanceIdForHost(homeServerIdentityId, environment.environment.id);
                    const expectedRoot = join(await resolveOwnServerDeploymentRootForHost(root, profile.id), instanceId,
                        'releases', receipt.deployment.id);
                    const service = mounted.registry.projectManagedServices.listProjectServices().find(handle => handle.kind === 'environment');
                    expect(service).toMatchObject({ environmentInstanceId: instanceId, release: { rootPath: expectedRoot } });
                    const activation = native.find(call => call.args.includes('up'));
                    expect(activation?.args[activation.args.indexOf('--project-directory') + 1]).toBe(expectedRoot);
                    expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                } else if (scenario === 'adopted_origin') {
                    const activation = native.find(call => call.args.includes('up'));
                    expect(activation?.args[activation.args.indexOf('--project-name') + 1]).toBe('preexisting-compose-project');
                    expect(review.inputBasis.physicalProjectName).toBe('preexisting-compose-project');
                    expect(receipt.content.ownServer?.approvedInputBasis.physicalProjectName).toBe('preexisting-compose-project');
                } else if (scenario === 'member_source_environment') {
                    expect(definitionEditedAfterAdmission).toBe(true);
                    expect(native.some(call => call.args.includes('up'))).toBe(true);
                    expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                    const nativeAfter = (await docker.readInvocations()).length;
                    expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id }))
                        .toMatchObject({ ok: false, errorCode: 'deployment_conflict' });
                    expect(await docker.readInvocations()).toHaveLength(nativeAfter);
                }
                return;
            }
            if (receipt.content.sourceIntent.kind !== 'repository') throw new Error('Expected a repository receipt');
            expect(review.reviewedEffect).toMatchObject({
                machineId: 'machine-a', environment: { id: environment.environment.id, name: environment.content.name },
                revision: { kind: 'repository', sha: receipt.content.sourceIntent.sha },
                replaces: { deploymentId: serving.deployment.id, revision: { kind: 'repository', sha: 'b'.repeat(40) } },
                secretBindingNames: telemetry ? ['DEPLOY_PASSWORD', 'OTEL_EXPORTER_OTLP_HEADERS'] : ['DEPLOY_PASSWORD'],
                downtime: 'stopThenStart',
                rollbackStorage: { keepPreviousDeployments: environment.content.retainPreviousDeployments },
            });
            expect(DeploymentApprovalReviewV1Schema.parse(review.reviewedEffect)).toEqual(review.reviewedEffect);
            if (remoteCollector) {
                expect(collectorReadReceiptIds).toEqual([]);
                expect(review.reviewedEffect).toMatchObject({ deferredTelemetryCollectorMachineId: 'collector-machine' });
            }
            delete environment.targetLinks[0].targetLink.activeDeploymentId;
            expect(review.inputBasis).toMatchObject({ ownServer: environment.content.ownServer });
            expect(review.reviewedEffect).toMatchObject({ ownServer: environment.content.ownServer });
            expect(review.reviewedEffect).toMatchObject({ storage: { warnings: [
                { kind: 'concurrent_writers', service: 'app', target: '/data', replicas: 2 },
            ] } });
            expect(review.reviewedEffect).toMatchObject({ inspection: 'complete',
                services: [{ name: 'app', replicas: 2, resources: { cpus: '1.0', memory: '128M' } },
                    ...(workerImage ? [{ name: 'worker' }] : [])], risks: expect.arrayContaining([
                    { kind: 'privileged', service: 'app' }, { kind: 'non_loopback_publish', service: 'app' },
                    { kind: 'missing_reboot_restart_policy', service: 'app' },
                ]) });
            expect(JSON.stringify(review.reviewedEffect)).not.toContain('sensitive-host-value');
            expect(JSON.stringify(review.reviewedEffect)).not.toContain('review-secret-value-sentinel');
            expect(JSON.stringify(review.reviewedEffect)).not.toContain(secretBinding.source.ref);
            expect(JSON.stringify(review.reviewedEffect)).not.toContain('PRIVATE_INPUT');
            expect(review.reviewedEffect).toMatchObject({ target: {
                engine: 'dockerDesktop', requiresAwakeComputerAndDockerDesktop: true, domains: 'unavailableDockerDesktop',
            } });
            const reviewedRevision = environment.environment.revision;
            // Review consumes one captured render. A later Environment edit is
            // refused by the mutation CAS, not a second passive review read.
            if (scenario !== 'runtime_stage' && !runtimeRead) {
                const nativeBeforeConflict = (await docker.readInvocations()).length;
                let dispatchedAfterConflict = 0;
                const mutation = createCliDeploymentActionDeps({ serverHttpBaseUrl,
                    admitAccount: async () => null,
                    resolveRequestHeaders: async () => ({ Authorization: `Bearer ${token}` }),
                    async dispatchReceipt(admitted) {
                        dispatchedAfterConflict++;
                        if (admitted.actionId !== 'deployments.deploy') throw new Error('Unexpected fixture mutation');
                        return target.execute(admitted);
                    },
                });
                environment.environment = { ...environment.environment, revision: reviewedRevision + 1 };
                try {
                    expect(await mutation.deploymentAction!('deployments.deploy', request.input, request.context))
                        .toMatchObject({ ok: false, error: 'deployment_conflict' });
                    expect(deploymentAdmissionRevisions).toEqual([reviewedRevision]);
                    expect(dispatchedAfterConflict).toBe(0);
                    expect((await docker.readInvocations()).length).toBe(nativeBeforeConflict);
                    if (scenario !== 'retained_health_first_deploy') expect(stored.size).toBe(0);
                } finally {
                    environment.environment = { ...environment.environment, revision: reviewedRevision };
                }
            }
            receipt.content.ownServer = { approvedInputBasis: review.inputBasis };
            const sourceProgress: Array<{ label?: string; phase?: string }> = [];
            healthAttachmentExpected = retainedHealth;
            if (scenario === 'runtime_stage') await docker.setStageOutputEnvironmentKey('DEPLOY_PASSWORD');
            // Isolate the real member attachment from the controller's
            // separate deployment-settlement notice admission.
            if (scenario === 'runtime_stage' || (retainedHealth && scenario !== 'retained_health_first_deploy')) {
                phase('activation');
                receipt.deployment.state = 'running';
                // Observe the cryptographic boundary without substituting its implementation.
                const opens = vi.spyOn(secretGrantCrypto, 'openMachineSecretGrantBoxV1');
                try {
                    expect(await target.executeMember({ request: { ...request, context: { ...request.context,
                        operationProgress: { update(value) { sourceProgress.push(value); } } } }, machineId: 'machine-a', installationId: 'installation-a',
                        phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: true, state: 'running' });
                    if (scenario === 'runtime_stage') {
                        const byGrant = new Map<string, number>();
                        for (const [{ context }] of opens.mock.calls) {
                            const key = Buffer.from(context).toString('base64');
                            byGrant.set(key, (byGrant.get(key) ?? 0) + 1);
                        }
                        expect(byGrant.size).toBeGreaterThan(0);
                        expect([...byGrant.values()]).toEqual([...byGrant.keys()].map(() => 1));
                    }
                } finally {
                    opens.mockRestore();
                }
            } else {
                const executed = await target.execute(request);
                expect(executed, JSON.stringify({ memberFailures, machineResults: receipt.content.machineResults }))
                    .toMatchObject({ ok: true, state: 'succeeded' });
            }
            if (telemetry) {
                const delivered = scenario === 'telemetry_delivery';
                const nativeEnvironment = await docker.readRuntimeEnvironment('app');
                if (remoteCollector) {
                    expect(collectorReadReceiptIds).toContain(receipt.deployment.id);
                    expect(nativeEnvironment.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://100.70.0.2:8080');
                }
                if (scenario === 'telemetry_own_collector') {
                    expect(nativeEnvironment).not.toHaveProperty('OTEL_TRACES_SAMPLER');
                    expect(receipt.content.machineResults[0]).toMatchObject({ currentDeploymentId: receipt.deployment.id });
                    expect(receipt.content.machineResults[0]?.telemetrySampling).toStrictEqual([
                        { service: 'app', collectorOrigin: 'appOwned' },
                    ]);
                } else {
                    const authored = scenario === 'telemetry_no_header';
                    expect(nativeEnvironment.OTEL_TRACES_SAMPLER).toBe(authored ? 'always_off' : 'parentbased_traceidratio');
                    if (!authored) expect(nativeEnvironment.OTEL_TRACES_SAMPLER_ARG).toBe('0.25');
                    expect(receipt.content.machineResults[0]?.currentDeploymentId).toBe(receipt.deployment.id);
                    expect(receipt.content.machineResults[0]?.telemetrySampling).toEqual([
                        { service: 'app', provenance: authored ? 'authored' : 'managed' },
                        ...(delivered ? [{ service: 'worker', declaresNoOtlpKeys: true }] : []),
                    ]);
                    expect(receipt.content.machineResults[0]).not.toHaveProperty('telemetrySampling.0.ratio');
                    expect(receipt.content.machineResults[0]).not.toHaveProperty('telemetrySampling.0.collectorOrigin');
                }
                expect.soft(Object.hasOwn(nativeEnvironment, 'OTEL_EXPORTER_OTLP_HEADERS')).toBe(delivered);
                if (scenario === 'telemetry_own_collector') expect.soft(nativeEnvironment.OTEL_EXPORTER_OTLP_ENDPOINT)
                    .toBe('https://project-collector.example');
                expect(receipt.content.machineResults[0]).toMatchObject(delivered ? {
                    activation: 'succeeded', telemetryMachineId: 'collector-machine', telemetryTokenHash: deliveredTelemetryHash,
                } : { activation: 'succeeded' });
                if (!delivered) expect(receipt.content.machineResults[0]).not.toHaveProperty('telemetryTokenHash');
                expect(telemetrySettlements).toEqual([delivered ? {
                    telemetryMachineId: 'collector-machine', telemetryTokenHash: deliveredTelemetryHash,
                } : {}]);
                expect(JSON.stringify(receipt.content)).not.toContain('review-secret-value-sentinel');
                expect(JSON.stringify(receipt.content)).not.toContain('private-test-value');
                return;
            }
            if (scenario !== 'retained_health_first_deploy') expect(stored.size).toBe(0);
            if (scenario !== 'runtime_stage' && scenario !== 'runtime_failed_logs') caller.abort();
            if (retainedHealth) expect(await readAcquiredHealthAlertSource?.(createHealthCheckSourceInstanceIdV1({
                kind: 'environment', environmentId: environment.environment.id,
            })), 'the retained runtime reads Home alert configuration after its caller leaves').toEqual({ kind: 'unconfigured' });
            const service = mounted.registry.projectManagedServices.listProjectServices().find(handle => handle.kind === 'environment');
            if (!service || service.kind !== 'environment') throw new Error('Real target must produce its Environment service');
            expect(incumbentServices.has(service)).toBe(false);
            if (scenario === 'runtime_failed_logs') {
                const reads = createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity });
                const logInput = { serverId: 'home', environmentId: environment.environment.id,
                    targetLinkId: receipt.deployment.targetLinkId, machineId: 'machine-a', installationId: 'installation-a',
                    service: service.identity!, kind: 'runtime' as const };
                expect(await reads.deploymentAction('deployments.logs.read', { ...logInput, deploymentId: receipt.deployment.id }, {}))
                    .toMatchObject({ ok: true, kind: 'runtime', logs: { kind: 'page' } });
                // An earlier version has no containers left; the service itself is healthy.
                const running = receipt.deployment;
                environment.targetLinks[0].targetLink.activeDeploymentId = running.id;
                receipt.deployment = { ...running, id: 'earlier-deployment', state: 'succeeded' };
                const earlier = await reads.deploymentAction('deployments.logs.read', { ...logInput, deploymentId: 'earlier-deployment' }, {});
                receipt.deployment = running;
                expect(earlier).toMatchObject({ ok: false, errorCode: 'service_unavailable',
                    details: { remedy: expect.stringContaining(running.id) } });
                // The live DB-MOVE failure lost its candidate after recovery
                // recreated the predecessor under restorations/<failed>/<prior>.
                serving = structuredClone(receipt);
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                environment.content.ownServer!.autoRestorePreviousRelease = true;
                const failedImage = await docker.registerImage('app', 'exit-2');
                const document = (await readFile(join(repository, 'compose.yaml'), 'utf8'))
                    .replace(image.registryReference!, failedImage.registryReference!);
                await writeFile(join(repository, 'compose.yaml'), document);
                git('add', 'compose.yaml'); git('commit', '--quiet', '-m', 'Exit 2 candidate');
                receipt.deployment = { ...receipt.deployment, id: 'failed-exit-2', state: 'queued', revision: 1,
                    actionOperationId: 'failed-exit-2-operation', contentArtifactId: 'failed-exit-2-content' };
                if (receipt.content.sourceIntent.kind !== 'repository') throw new Error('Expected repository');
                receipt.content = { ...receipt.content, sourceIntent: { ...receipt.content.sourceIntent, sha: git('rev-parse', 'HEAD') },
                    ownServer: undefined, machineResults: [], steps: [], images: [failedImage] };
                request = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1, state: 'queued' },
                    context: { ...sourceContext, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                const failedReview = await target.review({ actionId: request.actionId, input: request.input,
                    content: receipt.content, context: request.context });
                receipt.content.ownServer = { approvedInputBasis: failedReview.inputBasis };
                await docker.exitImage(failedImage.configDigest, 2);
                const failed = await target.execute(request);
                expect(failed).toMatchObject({ ok: false });
                expect(awayDuringFailure).toBe(true);
                expect(receipt.deployment.state, JSON.stringify(failed)).toBe('failed');
                expect(receipt.content.machineResults).toEqual([expect.objectContaining({ restoration: 'succeeded',
                    currentDeploymentId: serving.deployment.id })]);
                expect(await docker.readRunningImageConfig('app')).toBe(image.configDigest);
                const restoration = (await docker.readInvocations()).filter(call => call.args.includes('up')).at(-1)!;
                expect(restoration.args[restoration.args.indexOf('--project-directory') + 1])
                    .toContain(`/restorations/${receipt.deployment.id}/${serving.deployment.id}`);
                const logs = await reads.deploymentAction('deployments.logs.read', { ...logInput, deploymentId: receipt.deployment.id }, {});
                expect(logs, 'errorCode' in logs ? String(logs.errorCode) : undefined).toMatchObject({ ok: true, kind: 'runtime', logs: { kind: 'page',
                    page: { text: expect.stringContaining('candidate failed: exit 2') } } });
                expect(JSON.stringify(logs)).not.toContain('review-secret-value-sentinel');
                return;
            }
            if (scenario === 'runtime_stage') {
                phase('capture-read');
                const phases = ['pull', 'create', 'start', 'health'];
                const historyHeader = createDeploymentReceiptArtifactHeaderV1('Deploy', receipt.content);
                expect(historyHeader.steps).toEqual(phases.map(id => expect.objectContaining({ id, state: 'succeeded' })));
                expect([...runningComposePhases]).toEqual(phases);
                expect(receipt.content.ownServer?.referenceAddresses).toEqual([{
                    machineId: 'machine-a', installationId: 'installation-a', phase: 'runtime', name: 'RUNNING_SERVICE_URL',
                    source: { kind: 'reference', environmentId: environment.environment.id, export: 'application', via: 'auto' },
                    address: 'http://app:3000',
                }]);
                const readReferenceFacts = createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity }).deploymentAction;
                const referenceRead = { projection: 'referenceFacts', serverId: 'home', environmentId: environment.environment.id,
                    deploymentId: receipt.deployment.id, targetLinkId: receipt.deployment.targetLinkId, machineId: 'machine-a',
                    installationId: 'installation-a', expectedRevision: environment.environment.revision };
                const beforeReferenceRead = await docker.readInvocations();
                const activeLink = environment.targetLinks[0]!.targetLink;
                const previousActiveDeploymentId = activeLink.activeDeploymentId;
                const previousExports = environment.content.ownServer!.serviceExports!;
                activeLink.activeDeploymentId = receipt.deployment.id;
                try {
                    for (const [serviceExports, status] of [
                        [previousExports, 'unchanged'],
                        [previousExports.map(exported => ({ ...exported, containerPort: 3001 })), 'redeploy_required'],
                        [[], 'unknown'],
                    ] as const) {
                        environment.content.ownServer!.serviceExports = [...serviceExports];
                        const result = await readReferenceFacts('deployments.drift.read', referenceRead, {});
                        expect(result, 'errorCode' in result ? String(result.errorCode) : undefined).toMatchObject({
                            ok: true, projection: 'referenceFacts',
                            referenceFacts: [{ name: 'RUNNING_SERVICE_URL', phase: 'runtime', status }],
                        });
                        expect(JSON.stringify(result)).not.toContain('http://app:');
                    }
                } finally {
                    activeLink.activeDeploymentId = previousActiveDeploymentId;
                    environment.content.ownServer!.serviceExports = previousExports;
                }
                expect((await docker.readInvocations()).slice(beforeReferenceRead.length)).toEqual([]);
                expect(receipt.content.ownServer?.stageLogs?.[0]?.steps?.map(step => step.ref)).toEqual(['source', 'activate']);
                const captured = await readOwnServerDeploymentStageLogs({ deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, 'home'),
                    serverId: homeServerIdentityId, machineId: 'machine-a', installationId: 'installation-a' }, receipt);
                expect(captured).toMatchObject({ kind: 'page', page: { text: expect.stringContaining('native rollout ') } });
                expect(sourceProgress).toEqual([{ phase: 'sync', label: expect.any(String) }, { phase: 'sync', label: expect.any(String) }]);
                if (captured.kind !== 'page') throw new Error('Expected admitted stage page');
                expect(captured.page.text.startsWith(sourceProgress.map(value => `${value.label}\n`).join(''))).toBe(true);
                const progressLines = captured.page.text.split(/\r?\n/u).map(line => line.trim());
                for (const resource of ['Network', 'Volume']) for (const transition of ['Creating', 'Created']) {
                    expect(progressLines.filter(line => line.startsWith(`${resource} `) && line.endsWith(` ${transition}`)),
                        `the persisted deploy log contains each ${resource} ${transition} event once`).toHaveLength(1);
                }
                expect(JSON.stringify(captured)).toContain('PORT=3000');
                expect(JSON.stringify(captured)).not.toContain('review-secret-value-sentinel');
                expect(JSON.stringify(captured)).not.toContain('PRIVATE_INPUT');
                phase('cleanup');
                const inventoryReadsBeforeCleanup = nativeInventoryReads;
                expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'cleanup', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: true, state: 'running' });
                expect(nativeInventoryReads - inventoryReadsBeforeCleanup, 'exact candidate cleanup never scans the retained service inventory').toBe(0);
                expect(receipt.content.ownServer?.stageLogs?.[0]?.steps?.map(step => step.ref))
                    .toEqual(['source', 'activate', 'own-server-candidate-cleanup']);
                const cleaned = await readOwnServerDeploymentStageLogs({ deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, 'home'),
                    serverId: homeServerIdentityId, machineId: 'machine-a', installationId: 'installation-a' }, receipt);
                expect(cleaned).toMatchObject({ kind: 'page', page: { text: expect.stringContaining('native cleanup ') } });
                expect(JSON.stringify(cleaned)).not.toContain('review-secret-value-sentinel');
                // Restore reads the retained source, but writes this operation's
                // log. The selected successful receipt's file remains untouched.
                Object.assign(serving, structuredClone(receipt));
                serving.deployment.state = 'succeeded';
                environment.targetLinks[0].targetLink.activeDeploymentId = serving.deployment.id;
                receipt.deployment = { ...receipt.deployment, id: 'restore-operation', actionOperationId: 'restore-operation-action',
                    contentArtifactId: 'restore-operation-content', revision: 1 };
                receipt.content = { ...receipt.content, ownServer: { ...receipt.content.ownServer!, stageLogs: [] },
                    machineResults: receipt.content.machineResults.map(row => ({ ...row, currentDeploymentId: 'candidate-b' })) };
                const restoration = { ...request, input: { ...request.input, contentArtifactId: receipt.deployment.contentArtifactId },
                    receipt: { ...request.receipt, deploymentId: receipt.deployment.id, deploymentRevision: 1, state: 'running' as const },
                    context: { ...sourceContext, operationAcceptance: { operationId: receipt.deployment.actionOperationId, accept() {} } } };
                phase('restore');
                expect(await target.executeMember({ request: restoration, machineId: 'machine-a', installationId: 'installation-a',
                    phase: 'restore', selectedDeploymentId: serving.deployment.id })).toMatchObject({ ok: true, state: 'running' });
                const restored = await readOwnServerDeploymentStageLogs({ deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, 'home'),
                    serverId: homeServerIdentityId, machineId: 'machine-a', installationId: 'installation-a' }, receipt);
                expect(restored).toMatchObject({ kind: 'page', page: { text: expect.stringContaining('native rollout ') } });
                expect(JSON.stringify(restored)).toContain('PORT=3000');
                expect(JSON.stringify(restored)).not.toContain('review-secret-value-sentinel');
                expect(await readOwnServerDeploymentStageLogs({ deploymentRoot: await resolveOwnServerDeploymentRootForHost(root, 'home'),
                    serverId: homeServerIdentityId, machineId: 'machine-a', installationId: 'installation-a' }, serving)).toEqual(cleaned);
                // DJ28: the latest failed attempt remains the investigation log even
                // when release retention is zero and the incumbent serves again.
                receipt.deployment = { ...receipt.deployment, state: 'failed',
                    requestedAtMs: serving.deployment.requestedAtMs + 1 };
                environment.content.retainPreviousDeployments = 0;
                const retaining = createOwnServerDeploymentTargetForHost({ ...host,
                    async readRetentionHeaders() { return structuredClone({ environment: environment.environment,
                        deployment: receipt.deployment, link: environment.targetLinks[0]!.targetLink }); } });
                expect(await retaining.retain({ request: restoration, machineId: 'machine-a', installationId: 'installation-a',
                    settledTargetLinkRevision: environment.targetLinks[0]!.targetLink.revision,
                    settledDeploymentRevision: receipt.deployment.revision, activeDeploymentId: serving.deployment.id }))
                    .toMatchObject({ ok: true, state: 'failed' });
                phase('frontdoor-read');
                const deps = createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity });
                const stage = await deps.deploymentAction('deployments.logs.read', { serverId: 'home', environmentId: environment.environment.id,
                    deploymentId: receipt.deployment.id, targetLinkId: receipt.deployment.targetLinkId, machineId: 'machine-a',
                    installationId: 'installation-a', kind: 'build', ref: 'restore', tail: true }, {});
                expect(stage).toMatchObject({ ok: true, kind: 'build', logs: { kind: 'page', page: { text: expect.stringContaining('native rollout ') } } });
                expect(JSON.stringify(stage)).toContain('PORT=3000');
                expect(JSON.stringify(stage)).not.toContain('review-secret-value-sentinel');
                expect(JSON.stringify(stage)).not.toContain('PRIVATE_INPUT');
                return;
            }
            if (runtimeRead) {
                // Native pushes may queue behind the preceding failure-log read.
                // These waits share this scenario's existing 60s outer budget;
                // Vitest's implicit 1s wait is not a product freshness deadline.
                const deps = createDaemonDeploymentActionDeps({ ...host, resolveRequesterIdentity });
                const bodyReadsBefore = privateEnvironmentBodyReads;
                const input = { serverId: 'home', environmentId: environment.environment.id, deploymentId: receipt.deployment.id,
                    targetLinkId: receipt.deployment.targetLinkId, machineId: 'machine-a', installationId: 'installation-a', service: service.identity! };
                const before = await docker.readInvocations();
                const initialHealth = await deps.deploymentAction('deployments.health.read', input, {});
                expect(initialHealth, JSON.stringify(initialHealth)).toMatchObject({
                    ok: true, health: 'healthy', freshness: 'current', service: input.service,
                    native: { phase: 'running', readiness: 'ready' },
                });
                await expect(deps.deploymentAction('deployments.drift.read', { ...input, expectedRevision: environment.environment.revision }, {}))
                    .resolves.toMatchObject({ ok: true, status: 'in_sync', differingFields: [], missingFields: [] });
                // These reads need only admitted metadata and the exact selected
                // receipt, never private bodies of current or historical links.
                expect(privateEnvironmentBodyReads).toBe(bodyReadsBefore);
                await expect(deps.deploymentAction('deployments.health.read', { ...input, installationId: 'replaced-installation' }, {}))
                    .resolves.toMatchObject({ ok: false, errorCode: 'target_mismatch' });
                await expect(deps.deploymentAction('deployments.health.read', { ...input,
                    service: { ...input.service, environmentInstanceId: 'foreign-instance', serviceId: 'foreign-instance/app' } }, {}))
                    .resolves.toMatchObject({ ok: false, errorCode: 'service_unavailable' });
                expect((await docker.readInvocations()).slice(before.length)).toEqual([]);
                if (scenario === 'runtime_health') {
                await docker.changeNativeHealth('app', 'unhealthy');
                // An unavailable native observation can also present unhealthy.
                // Wait for the actual read contract, including fresh native facts.
                await waitForNativeRead(async () => expect(await deps.deploymentAction('deployments.health.read', input, {}))
                    .toMatchObject({ ok: true, health: 'unhealthy', freshness: 'current',
                        native: { phase: 'running', readiness: 'not_ready' } }));
                const dockerStatePath = join(root, 'docker', 'docker-state.json');
                const dockerState = JSON.parse(await readFile(dockerStatePath, 'utf8')) as {
                    containers: { State: { Status: string }; Config: { Labels: Record<string, string> } }[];
                };
                const app = dockerState.containers.find(row => row.Config.Labels['com.docker.compose.service'] === 'app');
                if (!app) throw new Error('Expected the deployed container');
                app.State.Status = 'restarting';
                await writeFile(dockerStatePath, JSON.stringify(dockerState));
                await service.inspectCurrentOccurrence({ refresh: true });
                expect(mounted.registry.projectManagedServices.machineServiceRows.read(service)).toMatchObject({
                    health: { status: 'down', reason: 'not_ready', freshness: 'current', observedAtMs: expect.any(Number) },
                });
                await expect(deps.deploymentAction('deployments.health.read', input, {})).resolves.toMatchObject({
                    ok: true, health: 'unhealthy', native: { phase: 'unknown', readiness: 'not_ready' },
                });
                app.State.Status = 'running';
                await writeFile(dockerStatePath, JSON.stringify(dockerState));
                await docker.changeNativeHealth('app', 'not_reported');
                await waitForNativeRead(async () => expect(await deps.deploymentAction('deployments.health.read', input, {})).toMatchObject({
                    ok: true, health: 'running_unverified', native: { phase: 'running', readiness: 'not_reported' },
                }));
                const images = receipt.content.images;
                receipt.content.images = images.map(image => ({ ...image, configDigest: `sha256:${'d'.repeat(64)}` }));
                await expect(deps.deploymentAction('deployments.drift.read', { ...input, expectedRevision: environment.environment.revision }, {}))
                    .resolves.toMatchObject({ ok: true, status: 'drifted', differingFields: ['configDigest'], missingFields: [] });
                receipt.content.images = images;
                const composePath = join(service.release.rootPath, 'compose.yaml');
                const originalCompose = await readFile(composePath, 'utf8');
                try {
                    const changed = JSON.parse(originalCompose);
                    changed.services.app.environment.PRIVATE_INPUT = 'changed-after-activation';
                    await writeFile(composePath, JSON.stringify(changed));
                    await expect(deps.deploymentAction('deployments.drift.read', { ...input, expectedRevision: environment.environment.revision }, {}))
                        .resolves.toMatchObject({ ok: true, status: 'drifted', differingFields: expect.arrayContaining(['composeDigest']) });
                } finally { await writeFile(composePath, originalCompose); }
                return;
                }
                await docker.emitRuntimeLogFromEnvironment('app', 'DEPLOY_PASSWORD');
                const logs = await deps.deploymentAction('deployments.logs.read', { ...input, kind: 'runtime' }, {});
                expect(logs, JSON.stringify('errorCode' in logs ? { errorCode: logs.errorCode } : { ok: 'ok' in logs ? logs.ok : undefined }))
                    .toMatchObject({ ok: true, kind: 'runtime', logs: { kind: 'page' } });
                expect(JSON.stringify(logs)).toContain('PORT=3000');
                expect(JSON.stringify(logs)).not.toContain('review-secret-value-sentinel');
                const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'native-read-proof', binding: {
                    accountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
                    serverIdentityId: 'home', machineId: 'machine-a', installationId: 'installation-a', actionId: 'deployments.logs.read',
                    requestId: 'runtime-logs', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine-a' },
                    deploymentReadAdmission: projectDeploymentReadAdmissionV1('deployments.logs.read', { ...input, kind: 'runtime' }),
                } });
                const admitted = await prepareRequesterAccountActionContext({ authorization, purpose: { kind: 'external_action' },
                    machineId: 'machine-a', installationId: 'installation-a', installationPrivateKey: Buffer.concat([installationSeed, installationPublicKey]),
                    serverId: 'home', serverIdentityId: 'home', serverHttpBaseUrl, ownCredentials: credentials,
                    // The real owner deliberately separates installed custody from the current Home root.
                    isCustodyCurrent: async () => true,
                    isCurrent: () => verifyExternalActionExecutionAuthorizationCurrent({ authorization, effectActionId: 'deployments.logs.read',
                        target: authorization.binding.target, installationId: 'installation-a', privateKey: Buffer.concat([installationSeed, installationPublicKey]).toString('base64url'), serverHttpBaseUrl }),
                    createExecutor: () => ({ execute: async () => ({ ok: false, errorCode: 'unused', error: 'unused' }) }),
                });
                expect(admitted).not.toBeNull();
                try {
                    for (const context of [{ externalActionExecutionAuthorization: admitted!.authorization }, {}]) {
                        readAccessRevoked = false;
                        const logCalls = (await docker.readInvocations()).filter(call => call.args[0] === 'logs').length;
                        const pageAdmissions = readPageAdmissions;
                        const pageAuthorityChecks = readPageAuthorityChecks;
                        await docker.holdRuntimeLogReads(true);
                        const held = deps.deploymentAction('deployments.logs.read', { ...input, kind: 'runtime' }, context);
                        try {
                            await waitForNativeRead(async () => expect((await docker.readInvocations()).filter(call => call.args[0] === 'logs').length).toBeGreaterThan(logCalls));
                            readAccessRevoked = true;
                        } finally { await docker.holdRuntimeLogReads(false); }
                        // This bounded page was admitted before withdrawal.
                        // Revocation applies when the next page is requested.
                        await expect(held).resolves.toMatchObject({ ok: true, kind: 'runtime', logs: { kind: 'page' } });
                        expect(readPageAdmissions - pageAdmissions).toBe(1);
                        expect(readPageAuthorityChecks - pageAuthorityChecks).toBe(0);
                        await expect(deps.deploymentAction('deployments.logs.read', { ...input, kind: 'runtime' }, context))
                            .resolves.toMatchObject({ ok: false, errorCode: 'action_forbidden' });
                    }
                } finally { await admitted?.dispose?.(); }
                return;
            }
            if (scenario === 'retained_health_first_deploy') {
                await channel.hintAccountChange(2);
                await waitForNativeRead(() => expect(retainedReads, 'joining first deploy admits on settlement').toBeGreaterThanOrEqual(1));
                const readHeader = (id: string) => {
                    const storedHeader = stored.get(id)?.header;
                    if (typeof storedHeader !== 'string') throw new Error('Expected stored artifact header bytes');
                    return AccountNoticeArtifactHeaderV1Schema.parse(decodePlainArtifactStoredContent(storedHeader));
                };
                const readServiceHealthHeaders = () => [...stored.keys()].map(readHeader)
                    .filter(header => header.source.kind === 'host' && header.source.topic === 'service_health');
                expect(readServiceHealthHeaders()).toHaveLength(0);
                await docker.changeNativeHealth('app', 'unhealthy');
                await service.inspectCurrentOccurrence();
                await waitForNativeRead(() => expect(readServiceHealthHeaders(), 'first deploy must emit one health notice for one outage').toHaveLength(1));
                expect(readServiceHealthHeaders()).toEqual([
                    expect.objectContaining({
                        source: expect.objectContaining({ kind: 'host', topic: 'service_health', subject: expect.objectContaining({ kind: 'environment', environmentId: environment.environment.id }) }),
                        healthPhase: 'open',
                    }),
                ]);
                await docker.changeNativeHealth('app', 'healthy');
                await service.inspectCurrentOccurrence();
                await waitForNativeRead(() => expect(readServiceHealthHeaders().every(header => header.healthPhase === 'recovered')).toBe(true));
                return;
            }
            expect(retainedReads, 'the retained observer reads its Environment once at attachment').toBe(1);
            const healthAdmissionStart = retainedReads;
            await docker.changeNativeHealth('app', 'unhealthy');
            await service.inspectCurrentOccurrence();
            if (scenario === 'retained_health_denied') {
                await waitForNativeRead(() => expect(service.snapshot().state).toBe('unhealthy'));
                expect(retainedReads).toBe(healthAdmissionStart);
                expect(writes, 'an attachment denied Source access cannot publish').toBe(0);
                expect(sendPush).not.toHaveBeenCalled();
                expect(forward).not.toHaveBeenCalled();
                return;
            }
            // One outage is one notice. The controller writes it for the Environment
            // and names the services it follows; a Machine that isn't the controller
            // can't prove the Environment's health and writes its own service's.
            const remoteController = scenario === 'retained_health_remote';
            await waitForNativeRead(() => expect(stored.size, 'one retained C1 item per outage').toBe(1));
            const readHeader = (id: string) => {
                const storedHeader = stored.get(id)?.header;
                if (typeof storedHeader !== 'string') throw new Error('Expected stored artifact header bytes');
                return AccountNoticeArtifactHeaderV1Schema.parse(decodePlainArtifactStoredContent(storedHeader));
            };
            if (remoteController && !service.identity) throw new Error('A remote Environment service carries its deployment identity');
            const subject = remoteController && service.identity ? service.identity : { kind: 'environment' as const,
                environmentId: environment.environment.id, targetLinkId: environment.environment.runtimeTargetLinkId,
                condition: 'health' as const };
            const artifactId = [...stored.keys()].find(id => {
                const source = readHeader(id).source;
                return source.kind === 'host' && source.topic === 'service_health' && source.subject.kind === subject.kind;
            });
            if (!artifactId) throw new Error('Expected retained notice for the selected health condition');
            const header = () => readHeader(artifactId);
            const assertControllerDelivery = async (priorDeliveries: readonly string[]) => {
                const expectedDeliveries = [...priorDeliveries, 'controller'];
                await waitForNativeRead(() => expect(forward).toHaveBeenCalledTimes(1));
                await expect(forward.mock.results[0].value).resolves.toEqual({ kind: 'attempted' });
                expect(deliveries).toEqual(expectedDeliveries);
                expect(sendPush.mock.calls.at(-1)?.[2]).toMatchObject({ accountId, artifactId, serverId: 'home', serverUrl: serverHttpBaseUrl });
                const openingControllerReads = controllerArtifactReads;
                expect.soft(openingControllerReads, 'one admitted controller hop opens its committed notice once').toBe(1);
                expect.soft(receiverEnvironmentReads, 'the admitted hop consumes its committed notice without reopening the Environment').toBe(0);
                expect.soft(receiverAdmissionReads, 'HTTP calls inside one finite hop do not re-admit it').toBe(1);
                expect(forward.mock.calls[0][0]).toMatchObject({ machineId: 'other-controller', credentials,
                    method: 'daemon.serviceHealth.deliver.v1', requireCurrentMachine: true, requiredMachineKind: 'persistent',
                    authorityCeiling: 'account_automation', request: { machineId: 'other-controller', serverId: 'home',
                        artifactId, revision: { headerVersion: stored.get(artifactId)?.headerVersion,
                            bodyVersion: stored.get(artifactId)?.bodyVersion } } });
                const packet = CommittedServiceHealthDeliveryRequestV1Schema.parse(forward.mock.calls[0][0].request);
                expect.soft(Object.keys(packet).sort()).toEqual(['artifactId', 'machineId', 'revision', 'serverId']);
                const remoteWrites = writes;
                await service.inspectCurrentOccurrence();
                expect(writes).toBe(remoteWrites);
                expect(forward).toHaveBeenCalledTimes(1);
                expect(controllerArtifactReads, 'equal native health does not reopen controller Artifacts').toBe(openingControllerReads);
                expect(deliveries).toEqual(expectedDeliveries);
                expect(await invokeReceiver({ ...packet, revision: { ...packet.revision, headerVersion: packet.revision.headerVersion + 1 } }))
                    .toEqual({ kind: 'suppressed' });
                const beforeDenied = artifactReads;
                receiverCurrent = false;
                expect(await invokeReceiver(packet)).toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
                expect(artifactReads).toBe(beforeDenied);
                receiverCurrent = true;
                expect(await invokeReceiver(packet, 'another-account')).toMatchObject({ errorCode: 'RPC_FORBIDDEN' });
                expect(artifactReads).toBe(beforeDenied);
                const ownRow = stored.get(artifactId)!;
                stored.set(artifactId, { ...ownRow, ownerAccountId: 'another-account', access: 'viewer' });
                expect(await invokeReceiver(packet)).toMatchObject({ error: expect.any(String) });
                stored.set(artifactId, ownRow);
                expect(deliveries).toEqual(expectedDeliveries);
                return packet;
            };
            expect(header()).toMatchObject({ source: { kind: 'host', topic: 'service_health', subject },
                page: remoteController ? { kind: 'host', page: 'machine_service', service: service.identity }
                    : { kind: 'host', page: 'environment', targetLinkId: environment.environment.runtimeTargetLinkId }, healthPhase: 'open' });
            await waitForNativeRead(() => expect(sendPush).toHaveBeenCalledTimes(1));
            expect(writes, 'one health transition commits its notice once').toBe(1);
            expect.soft(retainedReads - healthAdmissionStart, 'an admitted health transition does not reread its Environment').toBe(0);
            expect(sendPush.mock.calls.map(call => call[2])).toContainEqual(expect.objectContaining({ topic: 'account_notice', accountId, artifactId }));
            expect(retainedReads).toBe(healthAdmissionStart);
            const priorWrites = writes;
            await service.inspectCurrentOccurrence();
            expect(writes).toBe(priorWrites);
            expect(sendPush).toHaveBeenCalledTimes(1);
            if (scenario === 'retained_health_remote') {
                await assertControllerDelivery([]);
                return;
            }
            await docker.changeNativeHealth('app', 'healthy');
            await service.inspectCurrentOccurrence();
            await waitForNativeRead(() => expect(service.snapshot().state).toBe('healthy'));
            await waitForNativeRead(() => expect(header()).toMatchObject({ healthPhase: 'recovered', resolved: false }));
            expect(stored.size).toBe(1);
            expect(sendPush).toHaveBeenCalledTimes(1);
            await docker.changeNativeHealth('app', 'unhealthy');
            await service.inspectCurrentOccurrence();
            await waitForNativeRead(() => expect(header()).toMatchObject({ healthPhase: 'open' }));
            await waitForNativeRead(() => expect(sendPush).toHaveBeenCalledTimes(2));
            expect(deliveries).toEqual(['target', 'target']);
            expect(forward).not.toHaveBeenCalled();
            const packet = CommittedServiceHealthDeliveryRequestV1Schema.parse({ serverId: 'home', machineId: 'other-controller',
                artifactId, revision: { headerVersion: stored.get(artifactId)?.headerVersion, bodyVersion: stored.get(artifactId)?.bodyVersion } });
            await docker.changeNativeHealth('app', 'healthy');
            await service.inspectCurrentOccurrence();
            await waitForNativeRead(() => expect(header()).toMatchObject({ healthPhase: 'recovered' }));
            expect(await invokeReceiver(packet)).toEqual({ kind: 'suppressed' });
            expect(deliveries).toEqual(['target', 'target']);
            // Recovery races the outward delivery's real Artifact read, not
            // an Environment read that transitions no longer perform.
            let recoveredRaceObservedUnhealthy = false;
            artifactReadEffect = async () => {
                recoveredRaceObservedUnhealthy = service.snapshot().state === 'unhealthy';
                await docker.changeNativeHealth('app', 'healthy');
                await service.inspectCurrentOccurrence();
                await waitForNativeRead(() => expect(service.snapshot().state).toBe('healthy'));
            };
            const beforeRecoveredRace = writes;
            await docker.changeNativeHealth('app', 'unhealthy');
            await service.inspectCurrentOccurrence();
            await waitForNativeRead(() => expect(writes).toBeGreaterThan(beforeRecoveredRace));
            await waitForNativeRead(() => expect(header()).toMatchObject({ healthPhase: 'recovered' }));
            expect(recoveredRaceObservedUnhealthy).toBe(true);
            expect(sendPush).toHaveBeenCalledTimes(2);
            const beforeSourceWithdrawal = { reads: retainedReads, writes };
            environment.environment.capabilities.read = false;
            await docker.changeNativeHealth('app', 'unhealthy');
            await service.inspectCurrentOccurrence();
            await waitForNativeRead(() => expect(writes).toBeGreaterThan(beforeSourceWithdrawal.writes));
            await waitForNativeRead(() => expect(sendPush).toHaveBeenCalledTimes(3));
            expect(retainedReads, 'withdrawal applies at the next attachment, not each admitted transition').toBe(beforeSourceWithdrawal.reads);
            expect(header()).toMatchObject({ healthPhase: 'open' });
        } finally {
            await settleBackupFixture();
            resetActiveAccountSettingsSnapshotForTests();
            try {
                // Dispose only this fixture's exact observation handles; this
                // detaches C1/Engine IO, never stops native containers or ends
                // the shared SCM controller's retained-service owner.
                for (const handle of mounted.registry.projectManagedServices.listProjectServices()) {
                    if (!incumbentServices.has(handle)) await handle.dispose();
                }
            } finally {
                try { await mounted.dispose(); } finally {
                    Reflect.set(configuration, 'happyHomeDir', previousHome);
                    Reflect.set(configuration, 'settingsFile', previousSettingsFile);
                    await currentness.dispose(); await nativePostgresql?.close(); await rm(root, { recursive: true, force: true });
                }
            }
        }
    // These rows compose real process journeys and use the canonical CLI
    // integration budget. Single-effect neighbors retain the unit budget.
    // Member health activates then restores with the retained policy.
    // Start-first and backup cases seed U then activate B; reverse also restores U. Stage
    // executes activate, candidate cleanup and restore in sequence.
    // Give each native effect the existing 60s integration harness budget;
    // this is not a native process, Action or product freshness deadline.
    // The repeated real-archive drill follows its native cleanup lifetime.
    }), scenario === 'public_restore_drill' ? 0 : scenario === 'private_network_cross_host' ? 4 * 60_000
        : scenario === 'public_backup_restore' || scenario === 'public_backup_restore_unverified' ? 6 * 60_000
        : scenario === 'runtime_stage' || scenario === 'private_publication_forward_withdrawal' || scenario === 'public_restore' || scenario.startsWith('standalone_public_restore') || scenario === 'public_copy' || scenario === 'public_preview_copy' || scenario === 'public_preview_copy_failure' || scenario === 'public_preview_configure_failure' || scenario.startsWith('public_preview_companion_') || scenario.startsWith('public_backup') || scenario.startsWith('candidate_start_first_restore') ? 3 * 60_000
        : scenario.startsWith('candidate_start_first') || scenario.startsWith('stop_first') || scenario === 'member_health' || scenario.startsWith('candidate_backup_configured') ? 2 * 60_000 : scenario === 'runtime_reads' || scenario === 'runtime_health'
        || scenario.startsWith('telemetry_') || scenario.startsWith('retained_health') || scenario.startsWith('candidate_') || scenario.startsWith('cleanup_') || scenario.startsWith('native_preview_cleanup') ? 60_000 : undefined);
    it('reviews the prepared candidate before receipt admission without requiring an accepted operation', async () => {
        const { target, request, receipt, receiptReads, effects } = fixture();
        await expect(target.review({ actionId: request.actionId, input: request.input, content: receipt.content, context: {} }))
            .rejects.toThrow('Unexpected native acquisition');
        expect(receiptReads()).toBe(0);
        expect(effects()).toEqual({ runtimeAcquisitions: 1, transitions: 0 });
    });
    it('refuses a receipt without the target-rendered exact approval basis before native effects', async () => {
        const { target, request, effects } = fixture();
        await expect(target.execute(request)).resolves.toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
        expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
    });
    it('keeps captured execution after Environment revision and controller edits on first deploy', async () => {
        const { target, request, environment, receipt, effects } = fixture('queued', true);
        request.input.expectedRevision = environment.environment.revision;
        environment.environment.revision += 1;
        request.receipt.revision = environment.environment.revision;
        receipt.deployment = { ...receipt.deployment, acceptedExecution: {
            ...receipt.deployment.acceptedExecution!,
        } };
        // A new admission will use this placement. The already accepted job
        // still belongs to its captured controller, not the edited header.
        environment.environment.controllerMachineId = 'replacement-controller';
        environment.targetLinks[0].targetLink.members[0].state = 'joining';
        receipt.content.ownServer = { approvedInputBasis: { v: 1, environmentId: environment.environment.id,
            environmentRevision: request.input.expectedRevision, targetLinkId: request.input.targetLinkId,
            targetLinkRevision: request.input.expectedTargetLinkRevision, sourceIntent: receipt.content.sourceIntent,
            manifestFingerprint: 'fixture', configInputDigests: [], physicalProjectName: 'fixture', toolVersion: 'fixture',
            services: ['web'], profiles: [], members: environment.targetLinks[0].targetLink.members.map(({ machineId, installationId }) => ({ machineId, installationId })),
            bindings: [], ownServer: structuredClone(environment.content.ownServer), images: [] } };
        const result = await target.execute(request);
        // Later placement edits do not invalidate this accepted execution.
        // The fixture's native acquisition failure settles as its typed refusal.
        expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'deployment_failed' });
        expect(effects().runtimeAcquisitions).toBeGreaterThan(0);
        expect(receipt.deployment.state).toBe('failed');
        expect(receipt.content.failure).toMatchObject({ code: 'deployment_failed', phase: 'activate' });
        expect(receipt.content.machineResults).toContainEqual(expect.objectContaining({ machineId: 'machine-a', activation: 'failed' }));
    });
    it('never replays an already settled or uncertain native receipt', async () => {
        for (const state of ['succeeded', 'outcome_unknown'] as const) {
            const { target, request, effects } = fixture(state);
            await expect(target.execute(request)).resolves.toMatchObject({ ok: true, deploymentId: request.receipt.deploymentId, state });
            expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
        }
    });
    it('never redispatches an uncertain pending check from an active receipt', async () => {
        const { target, request, receipt, environment, effects } = fixture();
        environment.content.ownServer = { ...environment.content.ownServer!, migration: {
            service: 'web', argv: ['migrate'], pendingCheck: { argv: ['pending'] } } };
        receipt.deployment.state = 'running';
        receipt.content.ownServer = { approvedInputBasis: { v: 1, environmentId: environment.environment.id,
            environmentRevision: environment.environment.revision, targetLinkId: receipt.deployment.targetLinkId,
            targetLinkRevision: environment.targetLinks[0].targetLink.revision, sourceIntent: receipt.content.sourceIntent,
            manifestFingerprint: 'fixture', configInputDigests: [], physicalProjectName: 'fixture', toolVersion: 'fixture',
            services: ['web'], profiles: [], members: environment.targetLinks[0].targetLink.members.map(({ machineId, installationId }) => ({ machineId, installationId })),
            bindings: environment.content.bindings, ownServer: environment.content.ownServer, images: receipt.content.images } };
        receipt.content.steps.push({ id: 'own-server-migration-pending-check', label: 'Check candidate migration', state: 'outcome_unknown' });
        expect(await target.executeMember({ request, machineId: 'machine-a', installationId: 'installation-a',
            phase: 'activate', selectedDeploymentId: receipt.deployment.id })).toMatchObject({ ok: false, errorCode: 'outcome_unknown' });
        expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
    });
    it('does not borrow a receipt from another accepted Action operation', async () => {
        const { target, request, effects } = fixture();
        await expect(target.execute({ ...request, context: { operationAcceptance: { operationId: 'another-operation', accept() {} } } }))
            .resolves.toMatchObject({ ok: false, errorCode: 'operation_unavailable' });
        expect(effects()).toEqual({ runtimeAcquisitions: 0, transitions: 0 });
    });
});
