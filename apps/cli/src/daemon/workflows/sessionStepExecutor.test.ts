import type { ReadableApprovalProfileV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import assert from 'node:assert/strict';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { AUTHORING_MEMORY_ROUTE_V1, AuthoringMemoryReadResponseV1Schema } from '@happier-dev/protocol/account/authoringMemory';
import { createAutomaticApprovalContinuation } from '@happier-dev/protocol/actions/executor/automaticApprovalContinuation';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createSessionLiveWorkProducer } from '@/daemon/lifecycle/sessionLiveWorkProducer';
import { projectAutomationSubjectStructuralV1 } from '@happier-dev/protocol/automations/automationSubjectV1';
import { artifactKindListResponse, artifactReadResponse } from '@/testkit/http/artifactHome';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { HomeSessionDefaultsProjectionV1Schema } from '@happier-dev/protocol/home/governance/projection';
import { DaemonAgentInstallReadResponseSchema } from '@happier-dev/protocol/daemon/agent-install-jobs';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { readCurrentContributionRegistry } from '@/agent/catalog/snapshot';
import { buildPluginWorkflowMaterializationProjectionV2 } from '@/plugins/projection/registry/projection/v2';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import * as persistence from '@/persistence';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { V2SessionByIdResponseSchema } from '@happier-dev/protocol/sessions/control/contract';
import { refuseAgentActionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { projectSpawnValidationFailure } from '@/session/shared/spawnSessionContract';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { WorkflowSessionAuthoringSelectionSchema, type WorkflowActionLeafV1, type WorkflowDefinitionV1 } from '@happier-dev/protocol/workflows/workflowV1';
import { WorkflowDefinitionCreateRequestV1Schema, WorkflowRunStartRequestV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { getWorkflowStarterExamplesV1 } from '@happier-dev/protocol/workflows/builtins/examples';
import { SessionInitialTriggerV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { ReviewPreparedRoundV1Schema, ReviewSessionInputV1Schema } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { materializeWorkflowAcceptedSnapshotV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { resolveWorkflowAcceptedStepSelectionV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { PROFILE_REFERENCE_GUARD_ROUTE_V1, PROFILE_ROWS_ROUTE_V1, ProfileRecordV1Schema, ProfileRowsListResponseV1Schema, sealProfileRecordContentV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { PROFILE_TRANSFER_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { logger } from '@/ui/logger';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveBuiltinWorkflowDefinitionV1 } from '@happier-dev/protocol/workflows/builtins/catalog';
import { projectDiscussionModelParticipantLaunchV1 } from '@happier-dev/protocol/discussions/participants';
import { createTestWorkflowCoordinator, createInMemoryWorkflowCoordinatorStore } from './workflowCoordinator.testkit';
import { createGitWorkflowWorkspaceTestDependencies } from './workflowWorkspace.testkit';
import { statSync } from 'node:fs';
import { SpawnDaemonSessionRequestSchema } from '@/rpc/handlers/spawnSessionOptionsContract';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { bindHomeDomainActionHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { TeamCredentialResourceEntitledPageV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { SessionTeamCredentialBindingIntentsV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { createMachineSessionSpawnRpcHandler } from '@/session/actions/sessionLifecycleActions';
import { awaitTrackedRunnerAgentSessionOpen } from '@/daemon/agentRuntime/runnerAgentSessionOpenAttestation';
import { ChildProcess } from 'node:child_process';
import { artifactListResponse } from '@/testkit/http/artifactHome';
import { createOnChildExited } from '@/daemon/sessions/onChildExited';
import { formatSessionRunnerFailureCause, readSessionRunnerFailureCause } from '@/session/shared/spawnSessionContract';
import type { TrackedSession } from '@/daemon/types';
import { runObservedWorkflowSessionStartup as runUnadmittedObservedWorkflowSessionStartup } from './workflowSessionStartup';
import { runAdmittedObservedWorkflowSessionStartup as runObservedWorkflowSessionStartup } from './workflowSessionStartup.testkit';
import { buildCommittedLaunchMetadata } from '@/agent/runtime/createSessionMetadata';
import { verifyRequesterSessionCredentialBinding } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { SessionCreationCorrespondenceV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { createPlainSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { AccountEncryptionCurrentnessUnavailableError } from '@/api/client/accountEncryptionCurrentness';
import { readSessionCreationTerminalSpawnErrorDetail } from '@/api/session/sessionCreationTerminalSpawnErrorDetail';
import { buildSessionCreationTerminalSpawnErrorResult } from '@/daemon/sessions/onHappySessionWebhook';
import { resolveWorkflowSessionConversation, createWorkflowInvocationRecoveryObserver } from './invocationRecoveryObserver';
import { createCredentialedWorkflowMaterializationHostV1, projectWorkflowConversationRoleSelection } from '@/session/actions/workflowMaterializationHost';
import { createWorkflowActionContextResolver } from './workflowActionContext';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import { createDaemonApprovalExecutionOriginCurrentness, createDaemonExternalActionTargetResolver } from '@/daemon/externalActions/daemonExternalActionTargetResolver';
import { sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import * as cliActionExecutorHarness from '@/session/actions/createCliActionExecutorHarness';
import { prepareSessionCreationTarget } from '@/session/creation/prepareSessionCreationTarget';
import { resolveTerminalRequestFromSpawnOptions } from '@/terminal/runtime/terminalConfig';
import { resolveWindowsRemoteSessionLaunchMode } from '@/daemon/platform/windows/windowsSessionConsoleMode';
import { SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionProjectFilesV1Schema, type SessionProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import { OpenProjectInputV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowListRequestV1Schema,
  ProjectAccountRowListResponseV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { SessionCreationTargetPreparationRequestV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationTargetPreparationV1';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { HostReviewedParentV1Schema, type ActionExecutorContext } from '@happier-dev/protocol/actions/actionExecutor';
import type { RequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { AccountEncryptionModeResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { ApprovalRequestV2Schema, type ApprovalRequestV2 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { decideApprovalRequestTransition } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { createDiscussionActionDeps } from '@/discussions/discussionActionDeps';
import { classifyWorkflowAbort, createWorkflowCoordinator } from './coordinator';
import { buildWorkflowActionContext } from './daemonRuntime';
import type { WorkflowActionExecutor } from './coordinator';
import { createCoordinatorWorkspaceResolver, verifyWorkflowWorkspaceCurrentness } from './resolveWorkflowWorkspace';
import { deriveWorkflowSessionInputLocalIdV2 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { readSessionRolesV1, snapshotSessionRolesAtSpawnV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { createSessionActiveModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { resolveRolesSnapshotV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { accountSettingsParse, admitAgentStartV1, AutomationSourceSelectorIdV1Schema, AutomationTriggerIdSchema,
  deriveAutomationOccurrenceKeyV1, encodePlainArtifactStoredContent, FeaturesResponseSchema, PluginJsonValueV2Schema } from '@happier-dev/protocol';
import { AutomationRunPluginEventTriggerEvidenceV1Schema } from '@happier-dev/protocol/automations/automationRunExecutionRecipeV1';
import { AutomationRunCauseSchema } from '@happier-dev/protocol/automations/run-cause';
import { openWorkflowProgressStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { getActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import * as bootstrapAccountSettingsModule from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryRowsListResponseV1Schema, sealPromptLibraryContentV1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } from '@happier-dev/protocol/account/settings/sessionAgentStartAllowListsV1';
import { resetServerFeaturesClientForTests } from '@/features/serverFeaturesClient';
import { normalizeGithubWebhookDelivery } from '../../../../../packages/plugins/scm-github/src/observations/githubWebhookNormalization';
import { createProductionWorkflowRunCoordinator } from './production';
import { createWorkflowRunStorageTestkit } from './workflowRunStorage.testkit';

const spawnedSessionBirthMetadata = new Map<string, ReturnType<typeof buildCommittedLaunchMetadata>>();

function workflowRoleOverridesResponse() {
  const content = sealPromptLibraryContentV1({ mode: 'plain', material: null,
    writePolicy: admitAccountWritePolicy({ mode: 'plain' }),
    record: { key: 'role-overrides', value: { v: 1, overrides: {} } },
  });
  return { status: 200, data: PromptLibraryRowsListResponseV1Schema.parse({ status: 'listed',
    rows: [{ key: 'role-overrides', revision: 1, content }],
  }) };
}

/** A profile the person stored. The Home serves it; it is not bundled. */
const STORED_APPROVAL_PROFILE: ReadableApprovalProfileV1 = { id: 'stored-approval-profile', access: 'owner',
  profile: { id: 'stored-approval-profile', name: 'Stored approvals' }, revision: { headerVersion: 1, bodyVersion: 1 } };

function installWorkflowRoleAccount(credentials: Readonly<{ token: string; encryption: null }>, settings = accountSettingsParse({}),
  approvalProfileCatalog: readonly ReadableApprovalProfileV1[] = []) {
  resetActiveAccountSettingsSnapshotForTests();
  setActiveAccountSettingsSnapshot({ scopeKey: resolveAccountSettingsScopeKey(credentials), source: 'network',
    settings, rawSettings: {}, settingsVersion: 1, settingsSecretsReadKeys: [], loadedAtMs: Date.now(),
    approvalProfileCatalog,
    promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
}

function installWorkflowLaunchProfileAccount(
  credentials: Readonly<{ token: string; encryption: null }>,
  profile: ReturnType<typeof LaunchProfileV2Schema.parse>,
) {
  installWorkflowRoleAccount(credentials);
  const record = ProfileRecordV1Schema.parse({ v: 1, id: profile.id, enabled: true, promptStack: [], secretBindings: {},
    definition: { kind: 'inline', profile } });
  const page = ProfileRowsListResponseV1Schema.parse({ status: 'listed', rows: [{ id: record.id, revision: 1,
    content: sealProfileRecordContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain', material: null, record }) }],
    nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 1, transferControl: { status: 'absent' } });
  const read = readiness.get.getMockImplementation()!;
  // Only the Home HTTP boundary is supplied; Profile opening and start admission stay real.
  readiness.get.mockImplementation(async (url: string) => {
    if (new URL(url).pathname === '/v1/artifacts') return { status: 200, data: artifactListResponse(url, []) };
    if (url.endsWith(PROFILE_ROWS_ROUTE_V1)) return { status: 200, data: page };
    if (url.endsWith(`${AUTHORING_MEMORY_ROUTE_V1}/lastUsedProfile`)) return { status: 200,
      data: AuthoringMemoryReadResponseV1Schema.parse({ status: 'absent' }) };
    if (url.endsWith(PROFILE_REFERENCE_GUARD_ROUTE_V1)) return { status: 200, data: { status: 'ready', revision: 1 } };
    if (url.endsWith(PROFILE_TRANSFER_ROUTE_V1)) return { status: 200, data: { status: 'absent' } };
    if (url.endsWith('/v2/account/settings')) return { status: 200, data: { version: 1, content: { t: 'plain', v: {} } } };
    return read(url);
  });
}

const readiness = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), request: vi.fn(), callMachineRpc: vi.fn() }));
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>();
  return { ...actual, default: { ...actual.default, get: readiness.get, post: readiness.post, request: readiness.request } };
});
vi.mock('@/session/transport/rpc/machineRpc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/session/transport/rpc/machineRpc')>();
  return { ...actual, callMachineRpc: readiness.callMachineRpc, callExactMachineRpc: readiness.callMachineRpc };
});
vi.mock('socket.io-client', async () => {
  const { createApiSessionSocketStub } = await import('@/testkit/backends/apiSessionSocketHarness');
  return { io: () => createApiSessionSocketStub() };
});

import {
  WORKFLOW_CANCEL_REQUESTED_ABORT_REASON,
  WorkflowRuntimeInterruption,
  type WorkflowStepExecutor,
} from './coordinator';
import {
  createProductionFreshWorkflowSessionConversation as createUnadmittedFreshWorkflowSessionConversation,
  createProductionWorkflowConversationOwner,
  createProductionWorkflowSessionStepExecutor,
  createWorkflowSessionStepExecutor,
  renderWorkflowSessionStepInput,
  type ProductionWorkflowConversationOwner,
  type WorkflowSessionConversation,
  type WorkflowSessionStartup,
} from './sessionStepExecutor';
import { createAdmittedFreshWorkflowSessionConversation as createProductionFreshWorkflowSessionConversation } from './workflowSessionStartup.testkit';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';

const sessionChanges = createSessionLiveWorkProducer({
  readSessions: () => [],
  readActivity: async () => ({ session: 'unknown', input: 'unknown' }),
});

it('reuses a frozen full workflow prompt without duplicating role or result instructions', () => {
  const frozen = 'Original role\n\nAuthored work\n\n<happier_forge_evidence v="1">external comment</happier_forge_evidence>\n\nOriginal result contract';
  expect(renderWorkflowSessionStepInput({ input: { text: 'Reconstructed literal projection', renderedText: frozen },
    roleInstructions: 'A later role projection', result: { kind: 'json', schema: { type: 'object' } } })).toBe(frozen);
});


vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
      // Source runtime tests do not consume a remote host's ignored package-build failures.
      if (String(args[0]).replaceAll('\\', '/').endsWith('/.project/tmp/bundled-plugin-publication/failures.json')) return '[]';
      return fs.readFileSync(...args);
    },
  };
});

function installSessionCreationTransport(events?: string[], agentMissing = false, agentOutdated = false) {
  // Only filesystem readiness, Home HTTP and exact-machine process transport
  // are replaced. Target preparation, creator, nonce settlement and schemas run.
  vi.spyOn(fs, 'access').mockResolvedValue(undefined);
  vi.spyOn(fs, 'stat').mockResolvedValue(statSync(process.cwd()));
  const features = FeaturesResponseSchema.parse({ features: {}, capabilities: {
    serverIdentity: { serverIdentityId: 'server-1' },
    encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
  } });
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => new Response(JSON.stringify(
    String(url).includes('/features') ? features : { id: 'account-1' }), { status: 200 })));
  const launches: ReturnType<typeof SpawnDaemonSessionRequestSchema.parse>[] = [];
  let readySessionId = 'new-session';
  readiness.callMachineRpc.mockClear();
  readiness.callMachineRpc.mockImplementation(async ({ method, request }: Parameters<typeof import('@/session/transport/rpc/machineRpc').callMachineRpc>[0]) => {
    const organizationPlacement = { folderId: null, tagIds: [] };
    const agentIds = [...readCurrentContributionRegistry().agentDefinitionsById.keys()];
    if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
      events?.push('inventory');
      if (readRecord(request).selection === 'workflowMaterialization' || readRecord(request).selection === 'agents') return { protocolVersion: 1,
        projection: buildPluginWorkflowMaterializationProjectionV2({ registry: readCurrentContributionRegistry(), generation: 1 }) };
      return { protocolVersion: 1, projection: { v: 2, generation: 1, familiesById: {},
        agentsById: Object.fromEntries(agentIds.map(id => [id, { id, title: id,
          capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } }])) } };
    }
    if (method === RPC_METHODS.CAPABILITIES_DETECT) {
      return { protocolVersion: 1, results: Object.fromEntries(agentIds.map(id => [`cli.${id}`, {
        ok: true, checkedAt: 1, data: { installed: !agentMissing, version: agentOutdated ? '1.2.3' : null, latestVersion: agentOutdated ? '1.2.4' : null,
          update: { supported: agentOutdated, command: null }, signIn: { status: 'signedIn', loginSupport: 'unsupported' },
          platform: { supported: true }, install: { available: false, mode: 'none', sizeBytes: null, guideUrl: null }, dependencies: [] },
      }])) };
    }
    if (method === RPC_METHODS.DAEMON_AGENTS_INSTALL_START) {
      events?.push('install');
      return { ok: true, jobId: 'workflow-agent-install' };
    }
    if (method === RPC_METHODS.DAEMON_AGENTS_INSTALL_READ) {
      expect(request).toMatchObject({ jobId: 'workflow-agent-install', waitForTerminal: true });
      events?.push('terminal');
      return { ok: true, events: [], steps: [], progress: [], nextCursor: 0, done: true,
        outcome: { kind: 'succeeded', version: null } };
    }
    if (method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
      return prepareSessionCreationTarget({ request: SessionCreationTargetPreparationRequestV1Schema.parse(request) });
    }
    if (method === RPC_METHODS.SPAWN_HAPPY_SESSION) {
      events?.push('spawn');
      if (request && typeof request === 'object' && 'type' in request && request.type === 'resume-session'
        && 'sessionId' in request && typeof request.sessionId === 'string') {
        readySessionId = request.sessionId;
        return { type: 'success', sessionId: readySessionId };
      }
      readySessionId = 'new-session';
      const spawnRequest = SpawnDaemonSessionRequestSchema.parse(request);
      launches.push(spawnRequest);
      spawnedSessionBirthMetadata.set(readySessionId, buildCommittedLaunchMetadata({ options: spawnRequest,
        directory: '/repo', accountSettings: {} }));
      return { type: 'success', sessionId: readySessionId, sessionCreationOutcome: { disposition: 'created', organizationPlacement } };
    }
    if (method === RPC_METHODS.DAEMON_SPAWN_SESSION_RESOLVE_BY_NONCE) {
      return { status: 'success', sessionId: readySessionId, sessionCreationOutcome: { disposition: 'rejoined', organizationPlacement } };
    }
    throw new Error(`Unexpected Session creation transport: ${method}`);
  });
  const read = readiness.get.getMockImplementation()!;
  readiness.get.mockImplementation(async (url: string) => {
    if (url.endsWith('/v1/account/encryption')) return { status: 200,
      data: AccountEncryptionModeResponseSchema.parse({ mode: 'plain', updatedAt: 1 }) };
    if (url.endsWith('/v1/machines/machine-1')) return { status: 200, data: { machine: {
      id: 'machine-1', revokedAt: null, replacedByMachineId: null, operationProtocolCapabilitiesRevision: 1,
      operationProtocolCapabilities: { sessionSpawn: { protocolVersions: [1, 2] } },
    } } };
    return read(url);
  });
  return launches;
}


function observeSessionSpawnAdmissions() {
  const prepareCalls: string[] = [];
  const createHarness = cliActionExecutorHarness.createCliActionExecutorHarness;
  // Call-through instrumentation counts real admissions without replacing any decision.
  vi.spyOn(cliActionExecutorHarness, 'createCliActionExecutorHarness').mockImplementation((...args) => {
    const harness = createHarness(...args);
    const prepare = harness.executor.prepare;
    vi.spyOn(harness.executor, 'prepare').mockImplementation((...request) => {
      prepareCalls.push(request[0]);
      return prepare(...request);
    });
    return harness;
  });
  return prepareCalls;
}

/** The sign-in of a cold computer together with the one Run it was enrolled for. */
function enrolledRunCredentials(runId: string) {
  const claims = { sub: 'account', sid: 'installed-sign-in',
    restrictedMachine: { v: 1, homeId: `srv_${'h'.repeat(32)}`, machineId: 'machine-1', installationId: 'installation-1' },
    provenance: { v: 1, kind: 'restricted_machine', authority: 'account_automation' } };
  return persistence.bindHeldWorkflowRun({ token: `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`, encryption: null },
    { runId, birth: { runDataKey: 'unused', dataEncryptionKey: 'unused',
      launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3, allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } } });
}

describe('workflow Session step executor', () => {
  it.each(['preset clone', 'authored repository', 'selected Sync', 'typed transfer refusal'] as const)('materializes a fresh guest checkout before admitting the Workflow (%s)', async scenario => {
    const { WorkflowRunStartRequestV1Schema } = await import('@happier-dev/protocol/workflows/actionsV1');
    const { createWorkflowRunActionOwner } = await import('@/session/actions/workflowRunActions');
    const { createWorkflowActionExecutor } = await import('@/session/actions/workflowActionExecutor');
    const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
    const { ExternalActionExecutionAuthorizationV1Schema } = await import('@happier-dev/protocol/actions/externalActionApi');
    const { retainVerifiedExternalActionRequester } = await import('@/daemon/agentIsolation/agentIsolationLaunchPolicy');
    const { requesterActionContext } = await import('@/daemon/sessionEncryption/requesterAccountActionContext');
    const { createInvocationSavedSecretOperationContextV1 } = await import('@/settings/secrets/savedSecretOperationContext');
    const { createEmptyActionAutomationPort } = await import('@/testkit/actionTransportDeps');
    const { invokeAdmittedReviewedChild } = await import('@/daemon/externalActions/managedReviewedChild');
    const { createWorkflowRunStorageTestkit } = await import('./workflowRunStorage.testkit');
    const { prepareWorkflowAcceptedWorkspaceTarget } = await import('./resolveWorkflowWorkspace');
    const { openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } = await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
    const { createProjectAccountRowCipherV1 } = await import('@happier-dev/protocol/projects/projectAccountRowCipherV1');
    const credentials = { token: 'token', encryption: null };
    // The person has waived Ask for Project Open; its exact reviewed child plan still scopes execution.
    installWorkflowRoleAccount(credentials, accountSettingsParse({ actionsSettingsV1: { v: 1,
      approvalWaivedSurfaces: { 'projects.open': ['agent'] } } }));
    const settingsSnapshot = getActiveAccountSettingsSnapshot();
    if (!settingsSnapshot) throw new Error('Expected requester Account Settings');
    const savedSecretOperationContext = createInvocationSavedSecretOperationContextV1({
      credentials, snapshot: settingsSnapshot, serverHttpBaseUrl: resolveServerHttpBaseUrl(), isCurrent: async () => true,
    });
    const opens: ReturnType<typeof OpenProjectInputV1Schema.parse>[] = [];
    const guestRoot = await fs.mkdtemp(join(tmpdir(), 'workflow-project-files-guest-'));
    const sourceRoot = await fs.mkdtemp(join(tmpdir(), 'workflow-project-files-source-'));
    onTestFinished(async () => { await Promise.all([guestRoot, sourceRoot].map(root => fs.rm(root, { recursive: true, force: true }))); });
    await fs.writeFile(join(sourceRoot, 'project.txt'), 'source repository');
    const sourceDirectory = join(guestRoot, 'unmounted-source-path');
    const openProject = async (input: ReturnType<typeof OpenProjectInputV1Schema.parse>) => {
      opens.push(input);
      const { materialization, source } = input;
      const opened = (directory: string) => ({ kind: 'opened' as const, workspace: { serverId: input.serverId,
        machineId: input.machineId, workspaceId: input.machineId === 'source' ? 'source-project' : 'guest-project',
        rootPath: directory }, directory, setup: 'notRequired' as const });
      if (materialization.kind === 'attach' && source.kind === 'folder') {
        if (input.machineId === 'source') expect(source.path).toBe(sourceDirectory);
        return opened(source.path);
      }
      const directory = materialization.kind === 'clone' ? join(materialization.destinationParentPath, 'repository')
        : materialization.kind === 'sync' ? materialization.targetPath : null;
      if (!directory) throw new Error('Unexpected Project materialization');
      await fs.mkdir(directory, { recursive: true });
      if (materialization.kind === 'clone') await fs.writeFile(join(directory, 'project.txt'), 'guest repository');
      else await fs.copyFile(join(sourceRoot, 'project.txt'), join(directory, 'project.txt'));
      const cleanupPath = materialization.kind === 'clone' ? materialization.destinationParentPath : directory;
      onTestFinished(() => fs.rm(cleanupPath, { recursive: true, force: true }));
      if (scenario === 'typed transfer refusal') {
        return { kind: 'refused' as const, code: 'workspace_sync_child_unavailable', effectAttempted: true };
      }
      return opened(directory);
    };
    const runId = 'f097af73-bd41-441b-b4c4-74f1c5658d7d';
    const projectFiles = SessionProjectFilesV1Schema.parse({ kind: 'git_clone', branch: 'private-preset-branch', source: {
      provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
      repository: { nameWithOwner: 'owner/project', cloneUrl: 'https://github.com/owner/project.git' }, protocol: 'https',
    } });
    const placement = { kind: 'preset' as const, homeId: 'server-1', presetId: 'private-preset',
      ...(scenario === 'preset clone' ? {} : scenario === 'authored repository'
        ? { projectFiles: { ...projectFiles, branch: 'feature/authored' } }
        : { projectFiles: { kind: 'sync' as const, mode: 'keep_synced' as const } }) };
    const project = { machineId: 'machine-1', directory: '~', sessionPlacement: { ...placement,
      ...(scenario === 'authored repository' ? {} : {
        projectFilesSource: { target: { machineId: 'source', serverId: 'server-1' }, directory: sourceDirectory },
      }) } };
    const authoredProject = structuredClone(project);
    const target = { kind: 'machine' as const, machineId: project.machineId, project };
    const original = WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition: {
      version: 1, defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } }, blocks: ['work'],
    } } });
    const controller = { machineId: 'controller', installationId: 'controller-installation' };
    const child = { ...original, managedCreation: { homeId: 'server-1', managedId: 'managed', controller }, managedProjectFiles: projectFiles };
    const requesterProjection = {
      accountId: 'account-1', serverId: 'server-1', accountEncryptionMode: 'plain' as const,
      projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null,
        randomBytes: () => { throw new Error('Plain account needs no encryption randomness'); } }),
      isCurrent: async () => true, readArtifact: async () => null,
      // Verified ingress distinguishes installed requester custody from transport-only custody.
      [requesterActionContext]: { savedSecretOperationContext } as RequesterAccountActionContext,
    };
    const authorization = retainVerifiedExternalActionRequester({ isCurrent: async () => true,
      authorization: { ...ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'verified-controller-continuation', binding: {
        serverIdentityId: 'server-1', accountId: 'account-1', custodianAccountId: 'account-1',
        authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
        actionId: 'workflow.run.start', requestId: 'continued-workflow', machineId: 'machine-1', installationId: 'guest-installation',
        target, requestEnvelopeDigest: 'a'.repeat(43), admittedMachineRole: 'manage',
        managedContinuation: { managedId: 'managed', creationRequestId: runId, expectedIntentRevision: 0,
          acquireRequestEnvelopeDigest: 'b'.repeat(43), controller },
      } }), requesterAccountProjection: requesterProjection },
    });
    const context = { surface: 'cli' as const, authority: 'present_user' as const, callerPermissionMode: 'default',
      actionCaller: { kind: 'host' as const }, runtimeAccountId: 'account-1', serverId: 'server-1', serverIdentityId: 'server-1',
      defaultSessionMachineId: 'machine-1', actionRequestId: 'continued-workflow', externalActionTarget: target,
      externalActionExecutionAuthorization: authorization,
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'workflow.run.start': ['cli'] } }) } satisfies ActionExecutorContext;
    const storage = createWorkflowRunStorageTestkit({ runId, machineId: 'machine-1', origin: { kind: 'direct' } });
    const makeOwner = (runStorage: typeof storage) => createWorkflowRunActionOwner({ storage: runStorage, resolveAccountId: async () => 'account-1',
      resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
      definitions: { get: async () => { throw new Error('Inline source has no saved definition'); } },
      // SCM inspection is an OS/plugin boundary; this owned temp folder is a plain directory.
      prepareWorkspace: input => prepareWorkflowAcceptedWorkspaceTarget({ ...input, inspectLocation: async () => null }),
      resolveMaterializationContext: async () => ({ effects: { resolveTargetAvailability: async () => true } }),
    });
    const unexpected = async (): Promise<never> => { throw new Error('Inline source has no saved definition'); };
    const makeExecutor = (runStorage: typeof storage) => createActionExecutor({ actionAutomations: createEmptyActionAutomationPort('account-1'),
      projectsOpen: openProject,
      workflowAction: createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, runs: makeOwner(runStorage),
        definitions: { list: unexpected, get: unexpected, create: unexpected, update: unexpected, edit: unexpected,
          delete: unexpected, importDocument: unexpected, exportDocument: unexpected } }) });
    const executor = makeExecutor(storage);
    const execute = (value: unknown, issued: ActionExecutorContext) => executor.execute('workflow.run.start', value, issued);
    // A serialized field and signed continuation alone do not manufacture the host issuer's private proof.
    const forged = await execute(child, context);
    expect(storage.acceptedEnvelope()).toBeNull();
    const start = () => invokeAdmittedReviewedChild({ parent: HostReviewedParentV1Schema.parse({ actionId: 'workflow.run.start', input: original }),
      requesterOwnedReview: true, actionId: 'workflow.run.start', actionInput: child, context, execute,
      executeChild: (id, value, issued) => executor.execute(id, value, issued) });
    expect(forged).toMatchObject({ ok: false, errorCode: 'run_access_denied' });
    const admitted = await start();
    if (scenario === 'typed transfer refusal') {
      const refusal = { ok: false, errorCode: 'workspace_sync_child_unavailable', effectAttempted: true };
      expect(admitted).toMatchObject(refusal);
      expect(opens).toHaveLength(2);
      await expect(start()).resolves.toMatchObject(refusal);
      expect(opens).toHaveLength(4);
      expect(storage.acceptedEnvelope()).toBeNull();
      return;
    }
    expect(admitted, JSON.stringify(admitted)).toMatchObject({ ok: true, result: { admission: 'created' } });
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(storage.acceptedEnvelope()) });
    if (opened.kind !== 'available') throw new Error(`Accepted snapshot unavailable: ${opened.kind}`);
    const accepted = opened.content;
    expect(context.externalActionTarget.project).toEqual(authoredProject);
    expect(accepted.workspaceTarget.project.directory).not.toBe(sourceDirectory);
    expect(accepted.workspaceTarget.project.directory).not.toBe(sourceRoot);
    expect(accepted.workspaceTarget).toMatchObject({ sessionPlacement: { kind: 'machine', target: { machineId: 'machine-1' } } });
    expect(accepted.workspaceTarget.projectFiles).toBeUndefined();
    const guestFile = join(accepted.workspaceTarget.project.directory, 'project.txt');
    expect(await fs.readFile(guestFile, 'utf8')).toBe(scenario === 'preset clone' || scenario === 'authored repository' ? 'guest repository' : 'source repository');
    if (scenario === 'preset clone' || scenario === 'authored repository') {
      expect(opens).toHaveLength(1);
      expect(opens[0]?.materialization).toMatchObject({ kind: 'clone', initialCheckout: {
        branch: scenario === 'authored repository' ? 'feature/authored' : 'private-preset-branch',
      } });
    } else {
      expect(opens).toHaveLength(2);
      expect(opens[1]?.materialization).toMatchObject({ kind: 'sync',
        workspaceAction: { kind: 'create_relationship', mode: 'keep_synced' } });
    }
    const materializationCalls = opens.length;
    await fs.writeFile(guestFile, 'guest edits');
    await expect(start()).resolves.toMatchObject({ ok: true, result: { admission: 'existing' } });
    // Keep makes the guest a regular Machine. A distinct Run can select the same checkout directly.
    const nextRunId = 'c073014f-f1aa-4694-b412-0ab83addd79d';
    const nextStorage = createWorkflowRunStorageTestkit({ runId: nextRunId, machineId: 'machine-1', origin: { kind: 'direct' } });
    const { externalActionExecutionAuthorization: _managedAuthorization, ...guestContext } = context;
    const nextRun = await makeExecutor(nextStorage).execute('workflow.run.start', { ...original, runId: nextRunId }, {
      ...guestContext, actionRequestId: 'kept-workflow',
      externalActionTarget: { kind: 'machine', machineId: 'machine-1', project: accepted.workspaceTarget.project },
    });
    expect(nextRun, JSON.stringify(nextRun)).toMatchObject({ ok: true, result: { admission: 'created' } });
    expect(opens).toHaveLength(materializationCalls);
    expect(await fs.readFile(guestFile, 'utf8')).toBe('guest edits');
  });

  it.each([
    { scenario: 'Home alias', machineHome: 'srv_workflow_home', sourceHome: 'srv_workflow_home' },
    { scenario: 'folder on another Home', machineHome: 'srv_workflow_home', sourceHome: 'srv_other_home', refusal: 'server_scope_mismatch' },
    { scenario: 'Machine on another Home', machineHome: 'srv_other_home', sourceHome: 'srv_workflow_home', refusal: 'target_unavailable' },
    { scenario: 'unused folder', machineHome: 'srv_workflow_home', sourceHome: 'srv_other_home', noFiles: true },
  ])('saved placement: $scenario', async ({ machineHome, sourceHome, refusal, noFiles }) => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    installWorkflowRoleAccount(credentials);
    const home = { serverId: 'server-1', serverIdentityId: 'srv_workflow_home' };
    const placement = {
      kind: 'machine' as const, target: { serverId: machineHome, machineId: 'machine-1' },
      ...(noFiles ? { projectFiles: { kind: 'none' as const } } : {}),
      projectFilesSource: { target: { serverId: sourceHome, machineId: 'machine-1' }, directory: '/repo' },
    };
    const create = createProductionFreshWorkflowSessionConversation({
      ...home, credentials, machineId: 'machine-1', workDepth: 0, originRunId: 'saved-home-run',
      sessionPlacement: placement, machineAdmissionTransport: vi.fn(),
    });
    const starting = create({
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:saved-home-run:step',
    });
    if (!refusal) {
      await expect(starting).resolves.toMatchObject({ sessionId: 'new-session' });
      expect(launches).toMatchObject([{ directory: '/repo' }]);
    } else {
      await expect(starting).rejects.toMatchObject({ code: refusal });
      expect(launches).toHaveLength(0);
    }
    expect(placement.target.serverId).toBe(machineHome);
    expect(placement.projectFilesSource.target.serverId).toBe(sourceHome);
  });

  it('clones a private preset default for a Workflow leaf through the admitted target child', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    installWorkflowRoleAccount(credentials, accountSettingsParse({ actionsSettingsV1: { v: 1,
      approvalWaivedSurfaces: { 'projects.open': ['agent'] } } }));
    const calls: ReturnType<typeof OpenProjectInputV1Schema.parse>[] = [];
    const ordinaryRpc = readiness.callMachineRpc.getMockImplementation()!;
    readiness.callMachineRpc.mockImplementation(async request => {
      if (request.method !== RPC_METHODS.PROJECTS_OPEN) return ordinaryRpc(request);
      const input = OpenProjectInputV1Schema.parse(request.request);
      calls.push(input);
      if (input.materialization.kind !== 'clone') throw new Error('Preset default must clone its repository');
      const directory = `${input.materialization.destinationParentPath}/repository`;
      return { kind: 'opened', workspace: { serverId: input.serverId, machineId: input.machineId,
        workspaceId: 'cloned-project', rootPath: directory }, directory, setup: 'notRequired' };
    });
    const projectFiles = SessionProjectFilesV1Schema.parse({ kind: 'git_clone', branch: 'feature/workflow', source: {
      provider: { id: 'github', kind: 'github', displayName: 'GitHub', baseUrl: 'https://github.com' },
      repository: { nameWithOwner: 'owner/project', cloneUrl: 'https://github.com/owner/project.git' }, protocol: 'https',
    } });
    if (projectFiles.kind !== 'git_clone') throw new Error('Expected the preset to clone its repository');
    const runtimeChoice = { projectFiles };
    const create = createProductionFreshWorkflowSessionConversation({ credentials,
      serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: 'private-clone-run',
      ...runtimeChoice, machineAdmissionTransport: vi.fn(),
    });
    await expect(create({ creationKey: 'workflow:private-preset-clone',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
    })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ machineId: 'machine-1', source: { kind: 'repository' },
      materialization: { kind: 'clone', initialCheckout: { branch: projectFiles.branch } } });
    // Nobody chose an account, so a public repository needs none.
    expect(calls[0]?.materialization).not.toHaveProperty('authentication');
    expect(launches[0]?.directory).toMatch(/\/repository$/);
    expect(launches[0]?.sessionCreationCorrespondence?.recipe.projectFiles).toEqual(projectFiles);
  });

  it.each([
    { name: 'Project files leaf: preset default',
      projectFiles: { kind: 'copy_once' } satisfies SessionProjectFilesV1, authored: false },
    { name: 'Project files leaf: authored override',
      projectFiles: { kind: 'sync', mode: 'keep_synced' } satisfies SessionProjectFilesV1, authored: true },
  ])('$name', async ({ projectFiles, authored }) => {
    const launches = installSessionCreationTransport();
    const runtimeChoice = { projectFiles };
    const create = createProductionFreshWorkflowSessionConversation({ credentials: { token: 'token', encryption: null },
      serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: 'project-files-run',
      ...runtimeChoice,
      ...(authored ? { sessionPlacement: { kind: 'machine' as const,
        target: { serverId: 'server-1', machineId: 'machine-1' }, projectFiles: { kind: 'copy_once' as const } } } : {}),
      machineAdmissionTransport: vi.fn(),
    });
    await expect(create({ creationKey: 'workflow:project-files',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: null },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
    })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(launches).toHaveLength(1);
    expect(launches[0]?.sessionCreationCorrespondence?.recipe.projectFiles).toEqual({ kind: 'copy_once' });
  });

  it.each([
    { name: 'refuses fresh Workflow birth when the receiving Machine isolation policy cannot be read',
      isolationPolicyV1: {}, allowed: false, sessionPlacement: undefined },
    { name: 'uses admitted Workflow policy rather than the interactive Session sandbox choice',
      isolationPolicyV1: {
        configuredSandboxes: { interactive: { provisioner: { pluginId: 'test.sandbox', localId: 'local' }, presetId: 'interactive-only' } },
        workKinds: { sessions: { kind: 'sandbox', configuredSandboxId: 'interactive', lifecycle: 'fresh' },
          botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' } },
      }, allowed: true, sessionPlacement: undefined },
    { name: 'honors a saved configured sandbox instead of the Workflow policy Directly default',
      isolationPolicyV1: {
        configuredSandboxes: { development: { provisioner: { pluginId: 'test.sandbox', localId: 'local' }, presetId: 'development' } },
        workKinds: { sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' } },
      }, sessionPlacement: {
        kind: 'machine' as const, target: { serverId: 'server-1', machineId: 'machine-1' }, configuredSandbox: {
          kind: 'sandbox' as const, configuredSandboxId: 'development', lifecycle: 'fresh' as const,
          provisioner: { pluginId: 'test.sandbox', localId: 'local' }, presetId: 'development',
        },
      }, allowed: false },
    { name: 'honors a saved Machine on the admitted Workflow Run target with its Directly policy',
      isolationPolicyV1: { configuredSandboxes: {},
        workKinds: { sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' } } },
      sessionPlacement: { kind: 'machine' as const, target: { serverId: 'server-1', machineId: 'machine-1' } },
      allowed: true },
    { name: 'refuses a saved Machine outside the admitted Workflow Run target',
      isolationPolicyV1: { configuredSandboxes: {},
        workKinds: { sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' } } },
      sessionPlacement: { kind: 'machine' as const, target: { serverId: 'server-1', machineId: 'other-machine' } },
      allowed: false },
  ])('$name', async ({ isolationPolicyV1, allowed, sessionPlacement }) => {
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`,
      encryption: null, credentialProvenance: 'api_token' as const };
    vi.spyOn(persistence, 'readStoredCredentials').mockResolvedValue(credentials);
    const launches = installSessionCreationTransport();
    installWorkflowRoleAccount(credentials, accountSettingsParse({ actionsSettingsV1: { v: 1,
      approvalWaivedSurfaces: { 'session.spawn_new': ['agent'] } } }));
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId,
      resolveAccountId: async () => scope.accountId });
    const startup: WorkflowSessionStartup = input => runUnadmittedObservedWorkflowSessionStartup(input, {
      serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
      readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1,
        metadata: { isolationPolicyV1 } }),
      transport: () => ({ spawn: (request, options) => readiness.callMachineRpc({
        method: RPC_METHODS.SPAWN_HAPPY_SESSION, request, ...options }),
        resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1',
      machineId: scope.machineId, workDepth: 0, originRunId: 'isolated-workflow',
      ...(sessionPlacement ? { sessionPlacement } : {}),
      machineAdmissionTransport: vi.fn(), sessionStartup: startup });
    const created = create({ creationKey: 'workflow:isolation-unreadable',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2, bindingsByServiceId: {} } },
      workspace: { machineId: scope.machineId, directory: '/repo', checkoutRootPath: '/repo' },
    });
    if (allowed) {
      await expect(created).resolves.toMatchObject({ sessionId: 'new-session' });
      expect(launches).toHaveLength(1);
      expect(launches[0]?.managedTargetPlacement).toBeUndefined();
    } else {
      await expect(created).rejects.toMatchObject({ code: 'target_unavailable' });
      expect(launches).toEqual([]);
    }
  });

  it('admits Workflow birth once and observes retained startup without another admission', async () => {
    const launches = installSessionCreationTransport();
    const prepareCalls = observeSessionSpawnAdmissions();
    const credentials = { token: 'token', encryption: null };
    const machineId = 'machine-1';
    const scope = { accountId: 'account-1', machineId };
    const operations = createHostActionOperationRuntime({ machineId, resolveAccountId: async () => scope.accountId });
    const host = { serverId: 'server-1', machineId, observeExecution: operations.observeExecution, rpcContext: {} };
    const startup: WorkflowSessionStartup = input => runUnadmittedObservedWorkflowSessionStartup(input, {
      ...host,
      readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
      transport: () => ({ spawn: (request, options) => readiness.callMachineRpc({ method: RPC_METHODS.SPAWN_HAPPY_SESSION, request, ...options }),
        resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1', machineId,
      workDepth: 0, originRunId: 'counted-birth', machineAdmissionTransport: vi.fn(), sessionStartup: startup });
    const input = { creationKey: 'workflow:counted-birth',
      selection: { agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: null }, workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' } };
    await expect(create(input)).resolves.toMatchObject({ sessionId: 'new-session' });
    const [operation] = operations.store.list(scope).items;
    expect(operation).toBeDefined();
    await expect(create({ ...input, retainedStartupOperation: { key: 'startup', serverId: 'server-1', machineId,
      operationId: operation!.operationId } })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(prepareCalls.filter(id => id === 'session.spawn_new')).toHaveLength(1);
    expect(launches).toHaveLength(1);
  });

  it.each(['creator', 'observer'] as const)('refuses fresh Workflow birth without Action context at the %s entry', async entry => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    const machineId = 'machine-1';
    const scope = { accountId: 'account-1', machineId };
    const operations = createHostActionOperationRuntime({ machineId, resolveAccountId: async () => scope.accountId });
    const request = { credentials, machineId, directory: '/repo',
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } };
    const startup: WorkflowSessionStartup = input => runUnadmittedObservedWorkflowSessionStartup(input, {
      serverId: 'server-1', machineId, observeExecution: operations.observeExecution, rpcContext: {},
      transport: () => ({ spawn: (request, options) => readiness.callMachineRpc({ method: RPC_METHODS.SPAWN_HAPPY_SESSION, request, ...options }),
        resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    const birth = entry === 'observer' ? startup({ creationKey: 'workflow:missing-context', request })
      : createUnadmittedFreshWorkflowSessionConversation({ credentials, serverId: 'server-1', machineId,
          workDepth: 0, originRunId: 'missing-context', machineAdmissionTransport: vi.fn() })({
          creationKey: 'workflow:missing-context', selection: { agentTarget: request.agentTarget, connectedServices: null },
          workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' } });
    await expect(birth).rejects.toMatchObject({ code: 'approval_context_unavailable' });
    expect(launches).toHaveLength(0);
  });

  const conversationPreparation = {
    runId: 'run-1',
    step: { kind: 'step', id: 'work', document: { text: 'Work', references: [], attachments: [] },
      input: [], result: { kind: 'text' } },
    invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
      invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1' },
    execution: {},
    executionTarget: { kind: 'session' },
    authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
  } satisfies Parameters<ProductionWorkflowConversationOwner['prepare']>[0];

  it('refuses reuse when a workflow requests skills that the retained Session did not launch with', async () => {
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1', createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo', runtimeSelection: {} }),
    });
    const execution = WorkflowSessionAuthoringSelectionSchema.parse({ capabilitySelection: {
      skills: { v: 1, forceIncludeSkillIds: ['lint'], forceExcludeSkillIds: [], excludeNativeSkillNames: [] },
    } });
    await expect(conversations.prepare({ ...conversationPreparation, execution }))
      .rejects.toMatchObject({ code: 'workflow_conversation_unavailable', details: { reason: 'capabilitySelection' } });
  });
  it.each(['allowedTools', 'unlistedTools', 'approvalProfileId'] as const)('rejects a conflicting %s recipe for an explicit retained Session', async (field) => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo',
        runtimeSelection: { allowedTools: ['mcp__wilson-brief__*'], unlistedTools: 'deny', approvalProfileId: 'profile:old' } }),
    });
    await expect(conversations.prepare({ ...conversationPreparation, execution: {
      conversation: { kind: 'existing_session', sessionId: 'retained', machineId: 'machine-1' },
      [field]: field === 'allowedTools' ? ['Read'] : field === 'approvalProfileId' ? 'profile:new' : 'ask',
    } })).rejects.toMatchObject({ code: 'workflow_conversation_unavailable', details: { reason: field } });
  });

  it.each(['profile:same', null] as const)('reuses a Session with the same approval reference %s without changing it', async approvalProfileId => {
    const retained = { sessionId: 'retained', machineId: 'machine-1', directory: '/repo',
      runtimeSelection: approvalProfileId === null ? {} : { approvalProfileId } };
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => retained,
    });
    await expect(conversations.prepare({ ...conversationPreparation, execution: {
      conversation: { kind: 'existing_session', sessionId: 'retained', machineId: 'machine-1' }, approvalProfileId,
    } })).resolves.toMatchObject({ kind: 'workflow_session_conversation', existing: retained });
  });

  const reuseSelection = WorkflowSessionAuthoringSelectionSchema.parse({
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    profileId: 'reviewer', acpSessionModeId: 'plan',
    sessionConfigOptionOverrides: { v: 1, updatedAt: 1, overrides: { reasoning: { value: 'PRIVATE_CONFIG', updatedAt: 1 } } },
    capabilitySelection: { mcp: { v: 1, managedServersEnabled: false, forceIncludeServerIds: ['mcp-1'], forceExcludeServerIds: [] } },
    connectedServices: { v: 2, bindingsByServiceId: {} }, transcriptStorage: 'direct',
    terminal: { mode: 'tmux', tmux: { sessionName: 'PRIVATE_TITLE', isolated: true } },
    windowsRemoteSessionLaunchMode: 'windows_terminal', windowsRemoteSessionConsole: 'hidden',
    windowsTerminalWindowName: 'PRIVATE_TITLE',
    runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: { backendMode: 'sdk' } },
  });
  it.each(Object.keys(reuseSelection).filter(field => !['agentTarget', 'capabilitySelection'].includes(field)))('reuses a Session when nothing was chosen for %s then or now', async (field) => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo', runtimeSelection: {} }),
    });
    const execution = WorkflowSessionAuthoringSelectionSchema.parse({ [field]: null });
    await expect(conversations.prepare({ ...conversationPreparation, execution })).resolves.toMatchObject({ existing: { sessionId: 'retained' } });
  });
  it('preserves an explicit Session recipe when authored action and transition fields differ', async () => {
    const retained: WorkflowSessionConversation = {
      sessionId: 'retained', machineId: 'machine-1', directory: '/repo', runtimeSelection: {},
    };
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => retained,
    });
    const prepared = await conversations.prepare({ ...conversationPreparation, execution: { ...reuseSelection,
        conversation: { kind: 'existing_session', sessionId: 'retained', machineId: 'machine-1' },
      } });
    expect(prepared.existing).toBe(retained);
    expect(retained.runtimeSelection).toEqual({});
  });
  it.each(Object.keys(reuseSelection))('identifies the rejected reuse field %s without disclosing configuration', async (field) => {
    // File logging is an OS boundary; keep the refusal and serialization real.
    const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1', createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo', runtimeSelection: {} }),
    });
    const execution = WorkflowSessionAuthoringSelectionSchema.parse({ [field]: reuseSelection[field as keyof typeof reuseSelection] });
    const preparation = conversations.prepare({ ...conversationPreparation, execution });
    await expect(preparation)
      .rejects.toMatchObject({ code: 'workflow_conversation_unavailable', details: {
        reason: field, expected: expect.objectContaining({ kind: expect.any(String) }), observed: { kind: 'unset' },
      } });
    try { await preparation; }
    catch (error) { expect(JSON.stringify(error)).not.toMatch(/PRIVATE_CONFIG|PRIVATE_TITLE/); }
    expect(log.mock.calls).toHaveLength(1);
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({ event: 'workflow_conversation_refused', reason: field });
    expect(log.mock.calls[0]![0]).not.toMatch(/PRIVATE_CONFIG|PRIVATE_TITLE/);
  });
  it.each([
    ['recovery_execution_missing', { invocation: { logicalInvocationRecordId: 'inv-1', recovery: { conversation: 'same_conversation' } } }],
    ['target_kind_mismatch', { invocation: { logicalInvocationRecordId: 'inv-1', recovery: { conversation: 'same_conversation' } },
      recoveryPreviousExecution: { kind: 'detached_run', runId: 'detached', localInputId: 'input' } }],
    ['session_unavailable', { execution: { conversation: { kind: 'existing_session', sessionId: 'missing', machineId: 'machine-1' } } }],
    ['producer_conversation_missing', { execution: { conversation: { kind: 'from_step', producer: { blockId: 'previous', scope: { kind: 'current' } } } } }],
    ['origin_session_missing', { execution: { conversation: { kind: 'origin_session' } } }],
  ])('identifies resolver refusal %s', async (reason, overrides) => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => null,
    });
    await expect(conversations.prepare({ runId: 'run-1', invocation: { logicalInvocationRecordId: 'inv-1' }, execution: {},
      onOriginInputOffered: async () => {}, ...overrides } as never)).rejects.toMatchObject({
      code: 'workflow_conversation_unavailable', details: { reason },
    });
  });
  it('keeps incoming model and permission choices outside the reuse refusal checks', async () => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo',
        runtimeSelection: { modelSelection: null, permissionMode: 'read_only' } }),
    });
    await expect(conversations.prepare({ ...conversationPreparation, execution: {
      permissionMode: 'default', modelSelection: { v: 1, updatedAt: 1,
        ref: { agentTargetKey: 'agent:happier.agent.claude/claude', providerConnectionId: null, modelId: 'another-model' } },
    } })).resolves.toMatchObject({ existing: { sessionId: 'retained' } });
  });
  it('identifies absent retained delegation depth after the reuse resolver succeeds', async () => {
    const retained = { sessionId: 'retained', machineId: 'machine-1', directory: '/repo', origin: { kind: 'run_step' as const, runId: 'run-1' } };
    const execute = createProductionWorkflowSessionStepExecutor({ credentials: { token: 'token', encryption: null }, machineId: 'machine-1',
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => retained, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => retained,
      sessionInput: { enqueue: async () => { throw new Error('must not admit'); }, observe: async () => { throw new Error('must not observe'); } },
    });
    await expect(execute({ runId: 'run-1', invocation: { logicalInvocationRecordId: 'inv-1' },
      step: { result: { kind: 'text' } }, execution: {}, authorization: { admittedPermissionCeiling: 'default' },
      workspace: { machineId: 'machine-1', directory: '/repo' },
    } as never)).resolves.toMatchObject({ kind: 'failed', code: 'workflow_conversation_unavailable',
      reasonDetails: { reason: 'work_depth_unavailable', expected: { kind: 'number' }, observed: { kind: 'unset' } } });
  });
  it.each([
    { reason: 'origin_session_missing', code: 'workflow_conversation_unavailable', existing: null },
    { reason: 'session_identity_mismatch', code: 'workflow_conversation_unavailable', existing: { sessionId: 'other', machineId: 'machine-1', directory: '/repo' } },
    { reason: 'machine_mismatch', code: 'conversation_workspace_mismatch', existing: { sessionId: 'origin', machineId: 'other-machine', directory: '/repo' } },
    { reason: 'workspace_mismatch', code: 'conversation_workspace_mismatch', existing: { sessionId: 'origin', machineId: 'machine-1', directory: '/other' } },
  ])('identifies a prepared origin refusal $reason', async ({ reason, code, existing }) => {
    const execute = createProductionWorkflowSessionStepExecutor({ credentials: { token: 'token', encryption: null }, machineId: 'machine-1',
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null, resolveExistingSessionConversation: async () => null,
      sessionInput: { enqueue: async () => { throw new Error('must not admit'); }, observe: async () => { throw new Error('must not observe'); } },
    });
    await expect(execute({ runId: 'run-1', invocation: { logicalInvocationRecordId: 'inv-1' }, originSessionId: 'origin',
      preparedStep: { kind: 'workflow_session_conversation', existing, inputPath: 'origin_session' },
      step: { result: { kind: 'text' } }, execution: { conversation: { kind: 'origin_session' } }, authorization: { admittedPermissionCeiling: 'default' },
      workspace: { machineId: 'machine-1', directory: '/repo' }, onOriginInputOffered: async () => {},
    } as never)).resolves.toMatchObject({ kind: 'failed', code, reasonDetails: { reason } });
  });
  it('names configuration mismatch when the requested option exists but its value differs', async () => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo',
        runtimeSelection: { sessionConfigOptionOverrides: { v: 1, updatedAt: 1,
          overrides: { reasoning: { value: 'OTHER_PRIVATE_VALUE', updatedAt: 1 } } } } }),
    });
    const prepared = conversations.prepare({ ...conversationPreparation,
      execution: { sessionConfigOptionOverrides: reuseSelection.sessionConfigOptionOverrides } });
    await expect(prepared).rejects.toMatchObject({ details: { reason: 'sessionConfigOptionOverrides',
      expected: { kind: 'object', ids: ['reasoning'] }, observed: { kind: 'object', ids: ['reasoning'] } } });
    try { await prepared; } catch (error) { expect(JSON.stringify(error)).not.toContain('PRIVATE_VALUE'); }
  });
  it.each([
    ['session_identity_mismatch', 'machine-1', 'other-session', true],
    ['session_unavailable', 'machine-1', 'retained', false],
  ])('identifies reused identity check %s', async (reason, machineId, sessionId, origin) => {
    const retained = { sessionId, machineId, directory: '/repo' };
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('must not create'); },
      resolveSharedRunConversation: async () => retained, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => reason === 'session_unavailable' ? null : retained,
    });
    await expect(conversations.prepare({ ...conversationPreparation,
      execution: origin ? { conversation: { kind: 'origin_session' } } : {},
      originSessionId: origin ? 'expected-origin' : undefined, onOriginInputOffered: async () => {},
    })).rejects.toMatchObject({ code: 'workflow_conversation_unavailable', details: { reason } });
  });
  it.each([
    ['workspace_mismatch', 'conversation_workspace_mismatch', { sessionId: 'retained', machineId: 'machine-1', directory: '/other' }, false],
    ['account_scope_unavailable', 'workflow_conversation_unavailable', { sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }, true],
    ['machine_mismatch', 'workflow_conversation_unavailable', null, false],
    ['workspace_mismatch', 'workflow_conversation_unavailable', null, false],
  ])('identifies materialization refusal %s (%s)', async (reason, code, existing, inputless) => {
    const conversations = createProductionWorkflowConversationOwner({ machineId: 'machine-1',
      createFreshConversation: async () => ({ sessionId: 'fresh',
        machineId: reason === 'machine_mismatch' ? 'other-machine' : 'machine-1', directory: '/other' }),
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => null,
    });
    await expect(conversations.materialize({ kind: 'workflow_session_conversation', existing }, {
      runId: 'run-1', invocation: { logicalInvocationRecordId: 'inv-1' }, step: { inputMode: inputless ? 'none' : 'prompt' },
      execution: { agentTarget: reuseSelection.agentTarget }, workspace: { machineId: 'machine-1', directory: '/repo' },
    } as never)).rejects.toMatchObject({ code, details: { reason } });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); resetActiveAccountSettingsSnapshotForTests(); });
  beforeEach(() => {
    resetServerFeaturesClientForTests();
    spawnedSessionBirthMetadata.clear();
    // HTTP and machine process launch are the external readiness boundaries;
    // authorization, resume normalization and conversation ownership stay real.
    let readySessionId = '';
    readiness.request.mockImplementation(async ({ url }: { url: string }) => {
      if (url.endsWith('/v1/home/governance/get')) return { status: 200,
        data: HomeSessionDefaultsProjectionV1Schema.parse({ homeDefaults: null }) };
      throw new Error(`Unexpected Home Action HTTP request: ${url}`);
    });
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v2/account/settings')) return { status: 200,
        data: { version: 1, content: { t: 'plain', v: {} } } };
      if (url.endsWith('/v2/account/settings/history')) return { status: 200, data: { snapshots: [] } };
      if (url.endsWith('/v1/account/entity-rows/connected-accounts/purposes')) return { status: 200, data: {
        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } },
      } };
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
        recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
      } };
      const id = /\/v2\/sessions\/([^/?]+)/.exec(url)?.[1];
      if (!id) throw new Error(`Unexpected readiness read: ${url}`);
      return { status: 200, data: { session: createSessionRecordFixture({ id, active: true,
        encryptionMode: 'plain', machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1',
          path: id === 'existing-session' ? '/repo/subdir' : '/repo', claudeSessionId: 'native-session',
          runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} },
          ...spawnedSessionBirthMetadata.get(id),
        }) }) } };
    });
    readiness.callMachineRpc.mockImplementation(async ({ method, request }: { method: string; request: { sessionId?: string } }) => {
      if (method === RPC_METHODS.SPAWN_HAPPY_SESSION) {
        readySessionId = request.sessionId!;
        return { type: 'success', sessionId: readySessionId };
      }
      return { status: 'success', sessionId: readySessionId };
    });
    readiness.post.mockImplementation(async (url: string, body: { tags: string[] }) => {
      // The Agent already took every earlier prompt here, so none waits in a Session's queue.
      if (/\/pending\/[^/]+\/withdraw$/.test(url)) return { status: 200, data: { ok: true, outcome: 'already_delivered' } };
      if (!url.endsWith('/v2/sessions/lookup-by-tags')) throw new Error(`Unexpected readiness write: ${url}`);
      if (body.tags[0]?.startsWith('create:v1:')) {
        const sessions = [];
        for (const [id, metadata] of spawnedSessionBirthMetadata) {
          const correspondence = SessionCreationCorrespondenceV1Schema.safeParse(metadata.sessionCreationCorrespondenceV1);
          if (correspondence.success && body.tags.includes(correspondence.data.sessionCreationTag)) {
            sessions.push((await readiness.get(`/v2/sessions/${id}`)).data.session);
          }
        }
        return { status: 200, data: { sessions } };
      }
      const response = await readiness.get(`/v2/sessions/${body.tags[0]}`);
      return { status: 200, data: { sessions: [response.data.session] } };
    });
  });
  it.each([
    { code: 'outside_root', source: 'unknown', failureReason: 'permission_denied' },
    { code: 'agent_startup_rpc_rejected', source: 'usage_limit', failureReason: 'usage_limit' },
    { code: 'no_eligible_member', source: 'unknown', failureReason: 'unknown' },
  ] as const)('retains the typed $code startup cause through the real Workflow step', async ({ code, source, failureReason }) => {
    installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null } as const;
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId,
      resolveAccountId: async () => scope.accountId, generateOperationId: () => 'typed-startup' });
    const failureCause = { phase: 'client_start' as const, code, failureReason, retryable: true,
      providerErrorMessage: 'PRIVATE_NATIVE_PROSE https://private.example/path' };
    const startup: WorkflowSessionStartup = input => runObservedWorkflowSessionStartup(input, {
      serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
      // Native launch and Home HTTP are boundaries; Action admission, startup,
      // original-operation observation and step settlement are production code.
      transport: () => ({ spawn: async () => ({ type: 'error', errorCode: 'SPAWN_FAILED',
        errorMessage: 'PRIVATE_NATIVE_PROSE https://private.example/path',
        errorDetail: { kind: 'launch_error', code, message: 'PRIVATE_NATIVE_PROSE https://private.example/path', failureCause } }),
        resolveSpawnSessionByNonce: async () => { throw new Error('A definite refusal must not relaunch'); } }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
        ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    const machineAdmissionTransport = async () => { throw new Error('Refused startup cannot enqueue input'); };
    const execute = createProductionWorkflowSessionStepExecutor({ credentials, machineId: scope.machineId,
      machineAdmissionTransport, createFreshConversation: createProductionFreshWorkflowSessionConversation({
        credentials, serverId: 'server-1', machineId: scope.machineId, workDepth: 0, originRunId: 'typed-run',
        machineAdmissionTransport, sessionStartup: startup,
      }), resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => null });
    const result = await execute({ runId: 'typed-run', invocationRecordId: 'typed-invocation',
      step: { kind: 'step', id: 'create', inputMode: 'none', document: { text: '', references: [], attachments: [] },
        input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
        invocationPath: { blockId: 'create', scope: [] }, attempt: '0', logicalInvocationRecordId: 'typed-invocation' },
      input: { text: '', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'fresh' }, agentTarget: {
        kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2, bindingsByServiceId: {} } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: scope.machineId, directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => { throw new Error('No accepted input'); },
      onSessionReady: async () => { throw new Error('No ready Session'); },
    });
    expect(result).toMatchObject({ kind: source === 'usage_limit' ? 'needs_attention' : 'failed', code,
      runtimeIssueV1: { source, code, failureCause: { phase: 'client_start', code, failureReason, retryable: true } } });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE_NATIVE_PROSE|private\.example/);
    expect(operations.store.get(scope, 'typed-startup')).toMatchObject({ state: 'failed',
      error: { errorCode: 'spawn_failed', error: 'spawn_failed' },
      result: { type: 'error', code: 'spawn_failed', retryable: true, launchError: { kind: 'launch_error', code, failureCause } } });
  });

  it('tells a permanent startup refusal again when recovery lost the operation address, without launching again', async () => {
    installSessionCreationTransport();
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId });
    const spawn = vi.fn(async () => ({ type: 'error' as const, errorCode: 'not_authenticated' as const, errorMessage: 'refused for good' }));
    const refusals: unknown[] = [];
    const create = createProductionFreshWorkflowSessionConversation({ credentials: { token: 'token', encryption: null },
      serverId: 'server-1', machineId: scope.machineId, workDepth: 0, originRunId: 'refused-run', machineAdmissionTransport: vi.fn(),
      sessionStartup: async input => {
        const start = () => runObservedWorkflowSessionStartup(input, {
          serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
          // Native launch and Home HTTP are boundaries; admission, the operation owner and startup recovery are production code.
          transport: () => ({ spawn, resolveSpawnSessionByNonce: async () => { throw new Error('No replacement launch'); } }),
          observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
            ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
          cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
        });
        // Each later call is a recovery that kept only the creation key.
        for (let recovery = 0; recovery < 2; recovery += 1) await start().catch((error: unknown) => { refusals.push(error); });
        return await start();
      } });
    const outcome = await create({ creationKey: 'workflow:refused-run:create',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null },
      workspace: { machineId: scope.machineId, directory: '/repo', checkoutRootPath: '/repo' } }).catch((error: unknown) => error);
    const items = operations.store.list(scope).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ state: 'failed', requestId: 'workflow:refused-run:create', error: { errorCode: 'not_authenticated' } });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(refusals).toHaveLength(2);
    expect(outcome).toMatchObject({ code: (refusals[0] as { code?: string }).code });
  });

  it('retains the absent Agent catalog cause in the settled Workflow invocation', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null } as const;
    const machineAdmissionTransport = async () => { throw new Error('Absent Agent cannot enqueue input'); };
    const executeStep = createProductionWorkflowSessionStepExecutor({ credentials, machineId: 'machine-1',
      machineAdmissionTransport, createFreshConversation: createProductionFreshWorkflowSessionConversation({
        credentials, serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: 'catalog-refusal',
        machineAdmissionTransport,
      }), resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => null });
    const store = createInMemoryWorkflowCoordinatorStore();
    const coordinator = createTestWorkflowCoordinator({ store, executeStep,
      resolveWorkspace: async () => ({ ok: true, workspace: {
        machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } }),
    });
    await coordinator.run({ runId: 'catalog-refusal', inputs: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      definition: { version: 1, inputs: [], defaults: { agentTarget: { kind: 'agent',
        identity: { pluginId: 'missing.agent', localId: 'absent' } } }, blocks: [{ kind: 'step', id: 'create',
        execution: { conversation: { kind: 'fresh' } }, inputMode: 'none',
        document: { text: '', references: [], attachments: [] }, input: [], result: { kind: 'text' } }] },
    });
    expect(store.list().find(row => row.blockId === 'create')).toMatchObject({
      lifecycle: 'failed', reason: 'target_unavailable', failureCause: {
        phase: 'session.agent_target', errorClass: 'Error', errorCode: 'agent_contribution_unavailable', httpStatus: null,
      },
    });
    expect(launches).toEqual([]);
  });

  it('retains the absent Agent catalog cause through original startup and cold rejoin', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId,
      resolveAccountId: async () => scope.accountId, generateOperationId: () => 'catalog-startup' });
    const host = { serverId: 'server-1', machineId: scope.machineId,
      observeExecution: operations.observeExecution, rpcContext: {},
      transport: () => ({ spawn: async () => { throw new Error('Absent Agent must not launch'); },
        resolveSpawnSessionByNonce: async () => { throw new Error('Definite refusal must not relaunch'); } }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
      readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
    } satisfies Parameters<typeof runObservedWorkflowSessionStartup>[1];
    const baseline = readCurrentContributionRegistry();
    onTestFinished(async () => {
      await pluginReloadController.adoptPreparedRuntimeRegistry({
        registry: await resolveExecutablePluginRuntimeRegistry({ contributes: baseline, pluginIds: [] }),
        changedPluginIds: [], runningSessionDisposition: 'retainRunningSessions',
      });
    });
    let admittedInput: Parameters<WorkflowSessionStartup>[0] | undefined;
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: host.serverId,
      machineId: scope.machineId, workDepth: 0, originRunId: 'catalog-startup', machineAdmissionTransport: vi.fn(),
      sessionStartup: async input => {
        admittedInput = input;
        // The filesystem boundary yields after Action input preparation. Retire
        // the real catalog there, preserving the producer's native admission.
        vi.mocked(fs.access).mockImplementation(async path => {
          if (path !== '/repo') return;
          await pluginReloadController.adoptPreparedRuntimeRegistry({
            registry: await resolveExecutablePluginRuntimeRegistry({ contributes: createResolvedContributionRegistry({}), pluginIds: [] }),
            changedPluginIds: [], runningSessionDisposition: 'retainRunningSessions',
          });
        });
        return runUnadmittedObservedWorkflowSessionStartup(input, host);
      } });
    const expected = { code: 'target_unavailable', failureCause: {
      phase: 'session.agent_target', errorClass: 'Error', errorCode: 'agent_contribution_unavailable', httpStatus: null,
    }, runtimeIssueV1: undefined };
    await expect(create({ creationKey: 'workflow:catalog-startup', selection: {
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null,
    }, workspace: { machineId: scope.machineId, directory: '/repo', checkoutRootPath: '/repo' } })).rejects.toMatchObject(expected);
    const original = operations.store.get(scope, 'catalog-startup');
    expect(original).toMatchObject({ state: 'failed', result: { type: 'error', code: expected.code,
      retryable: false, failureCause: expected.failureCause } });
    if (!admittedInput) throw new Error('Workflow producer did not prepare startup admission');
    await expect(runUnadmittedObservedWorkflowSessionStartup({ ...admittedInput,
      retainedOperation: { key: 'startup', serverId: host.serverId, machineId: scope.machineId, operationId: 'catalog-startup' },
      retainedOperationSnapshot: original,
    }, { ...host, observeExecution: async () => { throw new Error('Cold refusal cannot admit another operation'); } }))
      .rejects.toMatchObject(expected);
    expect(launches).toEqual([]);
  });

  it('records inputless Session creation and rejoins it without fabricating an input', async () => {
    const launches = installSessionCreationTransport();
    const createdFacts: unknown[] = [];
    const credentials = { token: 'token', encryption: null };
    const machineAdmissionTransport = async () => { throw new Error('Inputless creation cannot enqueue'); };
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials, machineId: 'machine-1', machineAdmissionTransport,
      createFreshConversation: createProductionFreshWorkflowSessionConversation({
        credentials, serverId: 'server-1', machineId: 'machine-1', workDepth: 0,
        originRunId: 'run-inputless', machineAdmissionTransport,
      }),
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo' }),
    });
    const base = {
      runId: 'run-inputless', invocationRecordId: 'inv-inputless',
      step: { kind: 'step' as const, id: 'create', inputMode: 'none' as const,
        document: { text: '', references: [], attachments: [] }, input: [], result: { kind: 'text' as const } },
      invocation: { kind: 'happier.workflow-progress.v1' as const, blockKind: 'step' as const,
        invocationPath: { blockId: 'create', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical' },
      input: { text: '', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'fresh' as const },
        agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2 as const, bindingsByServiceId: {} } },
      executionTarget: { kind: 'session' as const },
      authorization: { admittedPermissionCeiling: 'default' as const, principal: { kind: 'host' as const } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {},
      onInputAccepted: async () => { throw new Error('No input was accepted'); },
      onSessionReady: async (value: unknown) => { createdFacts.push(value); },
    };
    await expect(execute(base)).resolves.toEqual({ kind: 'completed', result: '' });
    expect(createdFacts).toEqual([{ kind: 'session_ready', sessionId: 'new-session' }]);
    await expect(execute({ ...base, invocation: { ...base.invocation,
      execution: { kind: 'session_ready', sessionId: 'new-session' } } })).resolves.toEqual({ kind: 'completed', result: '' });
    expect(launches).toHaveLength(1);
  });

  it.each([{ selected: false, miswired: false }, { selected: true, miswired: false }, { selected: false, miswired: true }])('snapshots the complete lead Role set through Workflow leaf birth (selected=%s)', async ({ selected, miswired }) => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    const roles = resolveRolesSnapshotV1({ defaultEngine: { agentTargetKey: 'agent:happier.agent.claude/claude' } });
    for (let index = 0; index < 5; index++) {
      const roleId = `plugin:external.roles/role-${index}`;
      roles[roleId] = { ...roles.builder!, roleId, instructions: roleInstructionsFromTextV1(`External Role ${index}`), workspaceWrites: 'deny' };
    }
    const leadRoles = { ...snapshotSessionRolesAtSpawnV1({ leadSessionId: 'prior-lead', roles, notes: 'Lead notes' }),
      overrides: { builder: { roleId: 'builder', instructionsOverride: roleInstructionsFromTextV1('Session-specific builder') } } };
    let roleCatalogReads = 0;
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v2/sessions/workflow-lead')) return { status: 200, data: { session: createSessionRecordFixture({
        id: 'workflow-lead', encryptionMode: 'plain', machineId: 'machine-1', workDepth: 0,
        metadata: JSON.stringify({ machineId: 'machine-1', path: '/repo', flavor: 'claude',
          runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} }, work: { sessionRolesV1: leadRoles } }),
      }) } };
      if (new URL(url).pathname === PROMPT_LIBRARY_ROWS_ROUTE_V1) return workflowRoleOverridesResponse();
      if (url.includes('/v1/artifacts')) {
        roleCatalogReads++;
        expect(new URL(url).searchParams.get('kinds')).toBe(JSON.stringify(['role.v1']));
        const data = artifactKindListResponse([]);
        return { status: 200, data: miswired ? { items: data.items, hasUnclassified: data.hasUnclassified } : data };
      }
      return read(url);
    });
    installWorkflowRoleAccount(credentials);
    const machineAdmissionTransport = async () => { throw new Error('Inputless leaf must not enqueue'); };
    const execute = createProductionWorkflowSessionStepExecutor({ credentials, machineId: 'machine-1', machineAdmissionTransport,
      createFreshConversation: createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1',
        machineId: 'machine-1', workDepth: 1, originRunId: 'workflow-run', originSessionId: 'workflow-lead', machineAdmissionTransport }),
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo' }),
      resolveFrozenRole: params => params.role,
    });
    try {
      const executing = execute({ runId: 'workflow-run', invocationRecordId: 'leaf-invocation',
        step: { kind: 'step', id: 'leaf', inputMode: 'none', document: { text: '', references: [], attachments: [] },
          input: [], result: { kind: 'text' } },
        invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'leaf', scope: [] },
          attempt: '0', logicalInvocationRecordId: 'logical-leaf' },
        input: { text: '', references: [], attachments: [], values: [] },
        execution: { conversation: { kind: 'fresh' }, agentTarget: { kind: 'agent',
          identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: { v: 2, bindingsByServiceId: {} } },
        ...(selected ? { role: { ...roles.builder!, instructions: roleInstructionsFromTextV1('Frozen Workflow pin'), workspaceWrites: 'deny' } } : {}),
        executionTarget: { kind: 'session' }, authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
        workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
        beforeInputAdmission: async () => {}, onInputAccepted: async () => { throw new Error('No input'); },
        onSessionReady: async () => {},
      });
      if (miswired) {
        await expect(executing).rejects.toMatchObject({ code: 'artifact_content_unavailable' });
        expect(launches).toEqual([]);
        return;
      }
      await expect(executing).resolves.toEqual({ kind: 'completed', result: '' });
      expect(launches).toHaveLength(1);
      const snapshot = readSessionRolesV1(spawnedSessionBirthMetadata.get('new-session'));
      expect(snapshot?.inheritedFrom).toBe('workflow-lead');
      expect(Object.keys(snapshot?.sessionRoles ?? {}).sort()).toEqual(Object.keys(roles).sort());
      expect(snapshot?.notes).toBe('Lead notes');
      expect(snapshot?.sessionRoles.builder).toMatchObject({ instructions: roleInstructionsFromTextV1(selected ? 'Frozen Workflow pin' : 'Session-specific builder') });
      expect(snapshot?.roleId).toBe(selected ? 'builder' : undefined);
      expect(roleCatalogReads).toBe(1);
      for (let index = 0; index < 5; index++) expect(snapshot?.sessionRoles[`plugin:external.roles/role-${index}`]).toMatchObject(roles[`plugin:external.roles/role-${index}`]!);
    } finally { resetActiveAccountSettingsSnapshotForTests(); }
  });

  it.each([
    { name: 'unpresented detach asks, and a rejection starts nothing', approvalProfileId: null, review: 'unavailable' },
    { name: 'unpresented change asks, and a rejection starts nothing', approvalProfileId: 'builtin:full-trust', review: 'unavailable' },
    { name: 'reviewed detach', approvalProfileId: null, review: 'approve' },
    { name: 'reviewed change', approvalProfileId: 'builtin:full-trust', review: 'approve' },
    { name: 'reviewed parent covers Agent install before Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'approve', readiness: 'install' },
    { name: 'same selection', approvalProfileId: 'builtin:full-trust', review: 'none' },
    { name: 'omitted selection', approvalProfileId: undefined, review: 'none' },
    { name: 'No folder Workflow birth uses a managed directory', approvalProfileId: undefined, review: 'none',
      managedDirectory: true },
    { name: 'one-shot scheduled alternate profile pauses before Session startup', approvalProfileId: 'builtin:full-trust',
      review: 'approve', fromWebhook: true, startCause: 'schedule', freshOnly: true },
    { name: 'one-shot scheduled matching profile starts directly', approvalProfileId: 'builtin:apply-safe',
      review: 'none', fromWebhook: true, startCause: 'schedule', freshOnly: true },
    { name: 'one-shot Run now starts with the profile selected by the person', approvalProfileId: 'builtin:full-trust',
      review: 'none', fromWebhook: true, startCause: 'manual', freshOnly: true },
    { name: 'GitHub webhook alternate profile pauses before fresh Session startup', approvalProfileId: 'builtin:full-trust',
      review: 'approve', fromWebhook: true, freshOnly: true },
    { name: 'GitHub webhook starts a Session under the profile the person saved in the step', approvalProfileId: 'builtin:full-trust',
      review: 'none', fromWebhook: true, freshOnly: true, savedBy: 'person' },
    { name: 'schedule starts a Session under the profile the person saved in the step', approvalProfileId: 'builtin:full-trust',
      review: 'none', fromWebhook: true, startCause: 'schedule', freshOnly: true, savedBy: 'person' },
    { name: 'GitHub webhook asks about a profile an Agent saved in the step', approvalProfileId: 'builtin:full-trust',
      review: 'approve', fromWebhook: true, freshOnly: true, savedBy: 'agent' },
    { name: 'schedule starts a Session under the profile the person wrote straight into the trigger', approvalProfileId: 'builtin:full-trust',
      review: 'none', fromWebhook: true, startCause: 'schedule', freshOnly: true, wroteTrigger: 'person' },
    { name: 'schedule asks about a profile an Agent wrote straight into the trigger', approvalProfileId: 'builtin:full-trust',
      review: 'approve', fromWebhook: true, startCause: 'schedule', freshOnly: true, wroteTrigger: 'agent' },
    { name: 'GitHub webhook delivers to its existing Session and holds a direct changing Action', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true },
    { name: 'GitHub webhook without a written choice still asks in Run Again', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, replay: 'no_choice' },
    { name: 'GitHub webhook preserves its trigger choice in Run Again', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, replay: 'trigger' },
    { name: 'GitHub webhook lets an agent repeat a Run and its Review under a trigger choice that allows the Action', approvalProfileId: undefined,
      review: 'none', fromWebhook: true, replay: 'trigger', allowingTrigger: true },
    { name: 'manual Workflow repeats under its step profile', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, replay: 'step', startCause: 'manual',
      profiles: { step: 'builtin:external_restricted', workflow: 'builtin:full-trust', trigger: undefined } },
    { name: 'scheduled Workflow repeats under its Workflow profile', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, replay: 'workflow', startCause: 'schedule',
      profiles: { workflow: 'builtin:external_restricted', trigger: undefined } },
    { name: 'GitHub webhook holds a changing Action in a child Workflow', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, childWorkflow: true },
    { name: 'GitHub webhook changing Action uses the Step profile over Workflow and trigger', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, profiles: { step: 'builtin:external_restricted', workflow: 'builtin:full-trust', trigger: 'builtin:apply-safe' } },
    { name: 'GitHub webhook changing Action uses the Workflow profile over trigger', approvalProfileId: undefined,
      review: 'approve', fromWebhook: true, profiles: { workflow: 'builtin:external_restricted', trigger: 'builtin:full-trust' } },
    { name: 'direct human selection', approvalProfileId: 'builtin:full-trust', review: 'none', human: true },
    { name: 'current Agent before Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'none', human: true, readiness: true },
    { name: 'reviewed Agent install before Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'approve', human: true, readiness: 'install' },
    { name: 'swapped Agent install operand', approvalProfileId: 'builtin:full-trust', review: 'approve', human: true, readiness: 'install', tamper: 'operand' },
    { name: 'swapped Agent install origin request', approvalProfileId: 'builtin:full-trust', review: 'approve', human: true, readiness: 'install', tamper: 'origin' },
    { name: 'refused Agent install before Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'approve', human: true, readiness: 'refused' },
    { name: 'skipped optional Agent update does not hold Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'none', human: true, readiness: 'update' },
    { name: 'skipped optional update status review does not hold Workflow birth', approvalProfileId: 'builtin:full-trust', review: 'none', human: true, readiness: 'update-status' },
  ] as const)('admits native Workflow Session profile selection: $name', async testCase => {
    const { approvalProfileId, review } = testCase;
    const freshOnly = 'freshOnly' in testCase;
    const explicitProfiles = 'profiles' in testCase ? testCase.profiles : undefined;
    const explicitStepProfile = explicitProfiles && 'step' in explicitProfiles ? explicitProfiles.step : undefined;
    const replaySource = 'replay' in testCase ? testCase.replay : undefined;
    const replayProfileSource = replaySource === 'no_choice' ? 'outside_start' : replaySource;
    const startCause = 'startCause' in testCase ? testCase.startCause : undefined;
    const savedBy = 'savedBy' in testCase ? testCase.savedBy : undefined;
    const savedWorkflow = replaySource !== undefined || savedBy !== undefined;
    const allowingTrigger = 'allowingTrigger' in testCase;
    let triggerProfile = replaySource === 'trigger' ? 'builtin:external_restricted' : explicitProfiles?.trigger;
    const artifactProfiles = allowingTrigger ? await import('@happier-dev/protocol/actions/approvalProfileArtifactV1') : undefined;
    const replayDefinitionId = 'c443aa51-af47-454c-b437-326c096e36d5';
    const readinessEvents: string[] = [];
    const launches = installSessionCreationTransport(readinessEvents, 'readiness' in testCase
      && (testCase.readiness === 'install' || testCase.readiness === 'refused'),
      'readiness' in testCase && (testCase.readiness === 'update' || testCase.readiness === 'update-status'));
    if (allowingTrigger) {
      // Home reports that this disposable Account has no saved Projects.
      const post = readiness.post.getMockImplementation()!;
      readiness.post.mockImplementation(async (url: string, body: unknown) => {
        if (url.endsWith(PROJECT_ACCOUNT_ROWS_ROUTE_V1 + '/list')) {
          ProjectAccountRowListRequestV1Schema.parse(body);
          return { status: 200, data: ProjectAccountRowListResponseV1Schema.parse({
            status: 'listed', rows: [], coverage: 'complete',
          }) };
        }
        return post(url, body);
      });
    }
    if ('readiness' in testCase && testCase.readiness === 'refused') {
      const originalRpc = readiness.callMachineRpc.getMockImplementation()!;
      readiness.callMachineRpc.mockImplementation(async request => request.method === RPC_METHODS.DAEMON_AGENTS_INSTALL_READ
        ? DaemonAgentInstallReadResponseSchema.parse({ ok: true, events: [], steps: [], progress: [], nextCursor: 0, done: true,
            outcome: { kind: 'failed', code: 'install_failed', stepId: 'verify', message: 'Native installation failed' } })
        : originalRpc(request));
    }
    const artifacts = new Map<string, { id: string } & Record<string, unknown>>();
    let publish!: (artifactId: string) => void;
    const published = new Promise<string>(resolve => { publish = resolve; });
    const actionReviews: string[] = [];
    let reviewWaiting: ((id: string) => void) | undefined;
    const publishActionReview = (artifactId: string) => {
      if (!reviewWaiting) { actionReviews.push(artifactId); return; }
      const resolve = reviewWaiting;
      reviewWaiting = undefined;
      resolve(artifactId);
    };
    const waitForActionReview = () => {
      const queued = actionReviews.shift();
      return queued === undefined ? new Promise<string>(resolve => { reviewWaiting = resolve; }) : Promise.resolve(queued);
    };
    const webhookRunId = 'c073014f-f1aa-4694-b412-0ab83addd79d';
    const originalRead = readiness.get.getMockImplementation()!;
    const originalWrite = readiness.post.getMockImplementation()!;
    // Home's real versioned Artifact transport is the review boundary. The
    // production startup factory owns routing, storage codecs and live waiting.
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption')) return { status: 200,
        data: AccountEncryptionModeResponseSchema.parse({ mode: 'plain', updatedAt: 1 }) };
      if (new URL(url).pathname === '/v1/artifacts') return { status: 200, data: artifactListResponse(url, []) };
      if ('fromWebhook' in testCase && new URL(url).pathname === PROMPT_LIBRARY_ROWS_ROUTE_V1) {
        return workflowRoleOverridesResponse();
      }
      if ('fromWebhook' in testCase && url.endsWith('/v2/sessions/origin-session')) {
        const session = createSessionRecordFixture({ id: 'origin-session', active: true,
          encryptionMode: 'plain', machineId: 'machine-1', workDepth: 0,
          metadata: JSON.stringify(createTestMetadata({ machineId: 'machine-1', path: '/repo', flavor: 'claude',
            claudeSessionId: 'native-session', runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } })),
        });
        return { status: 200, data: V2SessionByIdResponseSchema.parse({ session }) };
      }
      if (url.includes('/v1/artifacts/')) {
        const id = url.split('/').at(-1)!;
        return { status: artifacts.has(id) ? 200 : 404, data: artifacts.get(id) };
      }
      return originalRead(url);
    });
    readiness.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
      // An approved step reads its accepted Run back from Home.
      if (url.endsWith('/workflow-storage') && executeRunStorage) {
        return { status: 200, data: await executeRunStorage(body as never) };
      }
      if (url.endsWith('/v1/artifacts/read')) return artifactReadResponse(body, id => artifacts.get(id) ?? null);
      if (url.endsWith('/v1/artifacts')) {
        const id = String(body.id);
        artifacts.set(id, { ...body, id, ownerAccountId: 'account-1', access: 'owner', encryptionMode: 'plain', bodyWrittenBy: 'account-1',
          headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
        if (id !== replayDefinitionId && (!artifactProfiles || body.kind !== artifactProfiles.APPROVAL_PROFILE_ARTIFACT_KIND_V1)) {
          if (!replaySource && artifacts.size === (savedWorkflow ? 2 : 1)) publish(id);
          else publishActionReview(id);
        }
        return { status: 200, data: { id, headerVersion: 1, bodyVersion: 1 } };
      }
      if (url.includes('/v1/artifacts/')) {
        const id = url.split('/').at(-1)!;
        const current = artifacts.get(id);
        if (!current) return { status: 404, data: { error: 'artifact_not_found' } };
        if (body.expectedHeaderVersion !== current.headerVersion || body.expectedBodyVersion !== current.bodyVersion) {
          return { status: 200, data: { success: false, error: 'version-mismatch' } };
        }
        const headerVersion = Number(current.headerVersion) + (body.header === undefined ? 0 : 1);
        const bodyVersion = Number(current.bodyVersion) + (body.body === undefined ? 0 : 1);
        artifacts.set(id, { ...current, ...(body.header === undefined ? {} : { header: body.header }),
          ...(body.body === undefined ? {} : { body: body.body }), headerVersion, bodyVersion });
        return { status: 200, data: { success: true, headerVersion, bodyVersion } };
      }
      return originalWrite(url, body);
    });
    const features = FeaturesResponseSchema.parse({ features: {}, capabilities: {
      serverIdentity: { serverIdentityId: 'server-1' },
      encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' },
    } });
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => new Response(JSON.stringify(
      String(url).includes('/features') ? features : { id: 'account-1' }), { status: 200 })));
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`, encryption: null };
    const settings = accountSettingsParse({ actionsSettingsV1: { v: 1,
      actions: allowingTrigger ? { [SESSION_SPAWN_NEW_ACTION_ID_V1]: { approvalRequiredSurfaces: ['agent'] } }
        : 'readiness' in testCase && testCase.readiness === 'update-status'
        ? { 'machines.agents.install.status': { approvalRequiredSurfaces: ['agent'] } }
        : { 'machines.agents.install': { approvalRequiredSurfaces: ['agent'] } },
      approvalWaivedSurfaces: { ...(allowingTrigger ? {} : { [SESSION_SPAWN_NEW_ACTION_ID_V1]: ['agent'] }),
        ...('readiness' in testCase && testCase.readiness === 'update-status'
          ? { 'machines.agents.install': ['agent'] } : {}) } } });
    setActiveAccountSettingsSnapshot({ scopeKey: resolveAccountSettingsScopeKey(credentials), source: 'network', settings,
      rawSettings: {}, settingsVersion: 1, settingsSecretsReadKeys: [], loadedAtMs: Date.now(),
      ...(artifactProfiles ? { approvalProfileCatalog: [] } : {}),
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    if (artifactProfiles) {
      const { createAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
      const { publishApprovalProfileArtifactChange } = await import('@/settings/profiles/hydrateProfileCatalog');
      const store = createAccountArtifactStore({ credentials, resolveServerFeaturesSnapshot: async () => ({ status: 'ready', provenance: 'authenticated', features }),
        getAccountEncryptionMode: async () => 'plain' });
      const choice = await artifactProfiles.executeApprovalProfileArtifactChangeV1(store, { kind: 'create', profile: {
        name: 'Allow Session creation and Review starts', actions: {}, approvalWaivedSurfaces: {
          [SESSION_SPAWN_NEW_ACTION_ID_V1]: ['agent'], 'review.start': ['agent'], 'review.new_round': ['agent'], 'workflow.run.start': ['agent'],
        },
      } });
      if (!choice.ok) throw new Error(choice.errorCode);
      triggerProfile = choice.result.profileChange.id;
      await publishApprovalProfileArtifactChange({ credentials, id: triggerProfile, profile: choice.profile });
    }
    const machineId = 'machine-1';
    const operations = createHostActionOperationRuntime({ machineId, resolveAccountId: async () => 'account-1' });
    const isApprovalExecutionOriginCurrent = 'fromWebhook' in testCase
      ? createDaemonApprovalExecutionOriginCurrentness({
        accountId: 'account-1', machineId, serverId: 'server-1',
        // These ports read the authenticated Home identity and Account state.
        resolveCurrentMachineExecutionOriginContext: async () => ({ machineId, serverIdentityId: 'server-1' }),
        isAccountCurrent: async () => true,
        listAccountApiTokens: async () => { throw new Error('The Workflow has no API token'); },
        resolveTarget: createDaemonExternalActionTargetResolver({ credentials }),
        // The modeled requester stays active with its original permission mode.
        // Production obtains these facts from the daemon's Session tracker.
        isSessionCallerCurrent: async ({ caller }) => caller.sessionId === 'origin-session',
        resolveCurrentPermissionMode: async origin => origin.caller.kind === 'session'
          && origin.caller.sessionId === 'origin-session' ? 'default' : null,
        resolveCurrentSessionAgentSpawnPolicyV1: async () =>
          getActiveAccountSettingsSnapshot()?.settings.sessionAgentSpawnPolicyV1 ?? null,
      }) : undefined;
    const { executor, deps: actionDeps, observeRecordedApprovalExecution } = createCliActionExecutorHarness({ credentials, token: credentials.token, sessionId: 'origin-session',
      serverId: 'server-1', serverIdentityId: 'server-1', serverHttpBaseUrl: resolveServerHttpBaseUrl(), mode: 'plain', ctx: null,
      ...('fromWebhook' in testCase ? {
        sessionSpawnDirectTargetTransport: {
          machineId,
          readMachineMetadataSnapshot: () => ({ status: 'ready' as const, metadataVersion: 1, metadata: {} }),
          prepare: (request, options) => prepareSessionCreationTarget({ request, signal: options?.signal }),
          spawnedSession: {
            spawn: async request => readiness.callMachineRpc({ method: RPC_METHODS.SPAWN_HAPPY_SESSION, request }),
            resolveSpawnSessionByNonce: async () => ({ status: 'not_found' as const }),
          },
        },
        machineActionDirectTargetTransport: { machineId, invoke: async (method, request, options) => {
          if (method === RPC_METHODS.DAEMON_SESSION_CREATION_PREPARE || method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
            return await prepareSessionCreationTarget({ request: SessionCreationTargetPreparationRequestV1Schema.parse(request),
              signal: options?.signal });
          }
          return await readiness.callMachineRpc({ method, request });
        } },
      } : {}),
    }, isApprovalExecutionOriginCurrent ? { isApprovalExecutionOriginCurrent } : undefined);
    const action: WorkflowActionExecutor = { executor, buildContext: async execution => ({ ...buildWorkflowActionContext(execution),
      ...(review === 'unavailable' ? { interactivePresentation: 'unavailable' as const } : {}),
      sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
      agentStartContext: { caller: { kind: 'originless', runId: execution.runId, runDepth: 0 },
        baseline: { machineId, directory: '/repo' }, roles: {}, ledSubtreeSessionIds: [],
        callerPermissionCeiling: 'default', workDepthLimit: 4 },
    }), ...('fromWebhook' in testCase ? {
      observeApproval: ({ artifactId, actionRequestId, actionId, signal, workflowTarget }) =>
        observeRecordedApprovalExecution({ artifactId, signal,
          ...(workflowTarget ? { workflowTarget } : {}),
          expectedOrigin: { actionId: actionId ?? SESSION_SPAWN_NEW_ACTION_ID_V1, requestId: actionRequestId,
            accountId: 'account-1', serverIdentityId: 'server-1', machineId } }),
    } : {}), observeRun: async () => { throw new Error('Session creation must not start an Execution Run'); } };
    const startup: WorkflowSessionStartup = input => runUnadmittedObservedWorkflowSessionStartup(input, {
        serverId: 'server-1', machineId, observeExecution: operations.observeExecution, rpcContext: {},
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
        transport: () => ({ spawn: (request, options) => readiness.callMachineRpc({ method: RPC_METHODS.SPAWN_HAPPY_SESSION, request, ...options }),
          resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) }),
        observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
          ...(options.waitForTerminal ? { waitForTerminal: true } : {}), ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }),
        cancelOperation: async target => operations.runner.cancel({ accountId: 'account-1', machineId }, target.operationId),
        cleanupOnFailure: async () => {},
      });
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1', machineId,
      workDepth: 0, originRunId: 'run-profile', machineAdmissionTransport: vi.fn(), action, sessionStartup: startup });
    const originOffers: unknown[] = [];
    let executeRunStorage: ReturnType<typeof createWorkflowRunStorageTestkit>['execute'] | undefined;
    let readWebhookProgress: (() => unknown) | undefined;
    let replayWebhookRun: (() => Promise<void>) | undefined;
    const pending = 'fromWebhook' in testCase ? (async () => {
      const event = normalizeGithubWebhookDelivery({ rawBody: new TextEncoder().encode(JSON.stringify({
        ref: 'refs/heads/main', before: 'a'.repeat(40), after: 'b'.repeat(40), repository: { id: 77, full_name: 'acme/widgets' },
      })), eventType: 'push', providerDeliveryId: 'workflow-startup', receivedAtMs: 1 }).automationEvent;
      if (!event) throw new Error('GitHub did not produce an Event');
      const occurrence = { v: 1 as const, kind: 'pluginEvent' as const,
        eventRef: event.eventRef, sourceSelectorId: AutomationSourceSelectorIdV1Schema.parse('9d5af559-2c82-4c22-b6a0-ecabce38a631'),
        occurrenceId: event.occurrenceId, occurredAt: event.occurredAtMs,
        payload: PluginJsonValueV2Schema.parse(event.payload) };
      const evidence = AutomationRunPluginEventTriggerEvidenceV1Schema.parse({ ...occurrence, sourceInstanceId: event.sourceInstanceId,
        sourceContractVersion: 1, observationReceivedAt: 1, filter: { version: null, result: 'matched' } });
      const triggerId = AutomationTriggerIdSchema.parse('webhook-startup');
      const runId = webhookRunId;
      const automationId = 'automation-1';
      const automationCause = AutomationRunCauseSchema.parse(startCause === 'manual' ? { kind: 'manual', invokedAt: 1 }
        : startCause === 'schedule' ? { kind: 'trigger', triggerKind: 'schedule', triggerId, triggerRevision: 1, occurredAt: 1,
          occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence: { v: 1, kind: 'schedule', scheduledFor: 1 } }),
          evidence: { scheduledFor: 1 } } : { kind: 'trigger', triggerKind: 'pluginEvent',
        triggerId, triggerRevision: 1, occurredAt: evidence.occurredAt,
        occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId, evidence: occurrence }),
        evidence: { eventRef: evidence.eventRef, sourceSelectorId: evidence.sourceSelectorId } });
      const storage = createWorkflowRunStorageTestkit({ accountId: 'account-1', runId, machineId,
        origin: { kind: 'automation', automationId, cause: automationCause } });
      executeRunStorage = operation => storage.execute(operation);
      readWebhookProgress = () => storage.rows().map(({ index, contentEnvelope }) => {
        const progress = openWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: {
          v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId, recordId: index.id,
          sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt,
        }, envelope: parseWorkflowStoredContentEnvelopeV1(contentEnvelope) });
        return progress.kind === 'available' ? {
          block: progress.content.invocationPath.blockId, lifecycle: index.lifecycle,
          reason: progress.content.reason,
        } : { lifecycle: index.lifecycle, progress: progress.kind };
      });
      const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
      const defineStep = { kind: 'step' as const, document: { text: 'Read this event', references: [], attachments: [] },
        input: [], result: { kind: 'text' as const } };
      const spawn: WorkflowActionLeafV1 = { kind: 'action', id: 'spawn', actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: {
        executionTarget: { kind: 'literal', value: { serverId: 'server-1', machineId } },
        directory: { kind: 'literal', value: { kind: 'path', path: '/repo' } },
        agentTarget: { kind: 'literal', value: agentTarget },
      }, ...(explicitStepProfile ? { execution: { approvalProfileId: explicitStepProfile } } : {}) };
      const childId = '8814db8b-c9df-4083-a0e3-cdfafd6dc29e';
      const definition: WorkflowDefinitionV1 = { version: 1,
        inputs: replaySource === 'no_choice' ? [{ name: 'previousRoundContext', valueType: 'json', required: false }] : [],
        defaults: { agentTarget, ...(explicitProfiles ? { approvalProfileId: explicitProfiles.workflow } : {}) }, blocks: replaySource ? [spawn] : [
        { ...defineStep, id: 'launch', inputMode: 'none', document: { text: '', references: [], attachments: [] },
          execution: { conversation: { kind: 'fresh' }, ...(freshOnly ? { approvalProfileId }
            : explicitProfiles ? { approvalProfileId: 'builtin:external_restricted' } : {}) } },
        ...(freshOnly ? [] : [
          ...(explicitProfiles || triggerProfile ? [] : [{ ...defineStep, id: 'deliver', execution: { conversation: { kind: 'origin_session' as const } } }]),
          ...('childWorkflow' in testCase || explicitProfiles ? [] : [{
            kind: 'action' as const, id: 'read-action', actionId: 'action.spec.get',
            input: { id: { kind: 'literal' as const, value: SESSION_SPAWN_NEW_ACTION_ID_V1 } },
          }]),
          'childWorkflow' in testCase ? { kind: 'workflow' as const, id: 'child', workflowRef: childId, input: {} } : spawn,
        ]),
      ] };
      const definitions = await (async () => {
        if (!savedWorkflow) return;
        const { createAccountArtifactStore } = await import('@/api/artifacts/accountArtifactStore');
        const { createWorkflowDefinitionActions } = await import('@/session/actions/workflowDefinitions');
        const definitions = createWorkflowDefinitionActions({ artifactStore: createAccountArtifactStore({ credentials,
          resolveServerFeaturesSnapshot: async () => ({ status: 'ready', provenance: 'authenticated', features }), getAccountEncryptionMode: async () => 'plain',
        }) });
        await definitions.create(WorkflowDefinitionCreateRequestV1Schema.parse({
          definitionId: replayDefinitionId, definition, metadata: { title: 'Webhook replay' },
        }),
          undefined, { surface: 'ui', authority: savedBy === 'agent' ? 'account_automation' : 'present_user',
            runtimeAccountId: 'account-1', actionCaller: { kind: 'host' } });
        return definitions;
      })();
      if (replaySource && definitions) replayWebhookRun = async () => {
        const { randomUUID } = await import('node:crypto');
        const { createWorkflowRunActionOwner } = await import('@/session/actions/workflowRunActions');
        const { createWorkflowActionExecutor } = await import('@/session/actions/workflowActionExecutor');
        const { createActionExecutor } = await import('@happier-dev/protocol/actions/actionExecutor');
        const { openWorkflowAcceptedSnapshotStoredEnvelopeV1 }
          = await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
        const { createProjectAccountRowCipherV1 } = await import('@happier-dev/protocol/projects/projectAccountRowCipherV1');
        const { createInMemoryReviewRecordPortV1 } = await import('../../../../../packages/protocol/src/reviews/reviewArtifactV1.testkit');
        const findAttempt = (sourceId: string, runStorage: typeof storage) => {
          const attempt = runStorage.rows().find(({ index, contentEnvelope }) => {
            const progress = openWorkflowProgressStoredEnvelopeV1({ mode: 'plain', binding: {
              v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId: sourceId, recordId: index.id,
              sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt,
            }, envelope: parseWorkflowStoredContentEnvelopeV1(contentEnvelope) });
            return progress.kind === 'available' && progress.content.invocationPath.blockId === 'spawn'
              && progress.content.attempt === '0';
          });
          if (!attempt) throw new Error('Coordinator did not persist the changing Action attempt');
          return attempt.index.id;
        };
        const open = (id: string, stored: typeof storage) => {
          const outcome = openWorkflowAcceptedSnapshotStoredEnvelopeV1({
            mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account-1', runId: id },
            envelope: parseWorkflowStoredContentEnvelopeV1(stored.acceptedEnvelope()),
          });
          if (outcome.kind !== 'available') throw new Error(`No accepted snapshot for ${id}: ${outcome.kind}`);
          return outcome.content;
        };
        const original = open(runId, storage);
        const stores = new Map([[runId, storage]]);
        const agentStartContext = {
          caller: { kind: 'session' as const, sessionId: 'origin-session', starterDepth: 0, turnDepth: 0 },
          baseline: { machineId, directory: '/repo' }, roles: {}, ledSubtreeSessionIds: [],
          callerPermissionCeiling: 'default' as const, workDepthLimit: 4,
        };
        const owner = createWorkflowRunActionOwner({
          resolveAccountId: async () => 'account-1',
          nativeAccount: { serverId: 'server-1', accountId: 'account-1', isCurrent: async () => true },
          serverIdentityId: 'server-1', hostExecutionTarget: { machineId, installationId: 'installation-1' },
          storage: { execute: async (operation, options) => {
            if (!('runId' in operation) || typeof operation.runId !== 'string') throw new Error('Expected addressed Run storage');
            let stored = stores.get(operation.runId);
            if (!stored) {
              // Review start and new round choose their Run IDs in the actual owners.
              stored = createWorkflowRunStorageTestkit({ accountId: 'account-1', runId: operation.runId, machineId, origin: { kind: 'direct' } });
              stores.set(operation.runId, stored);
            }
            return stored.execute(operation, options);
          } },
          definitions,
          resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
          prepareWorkspace: async () => ({ ok: true, workspaceTarget: original.workspaceTarget }),
          resolveRunReportPolicy: async () => ({ preset: 'important' }),
          resolveAgentStartContext: async () => agentStartContext,
          resolveMaterializationContext: async () => ({ effects: {
            resolveTargetAvailability: async () => true,
            resolveSessionTarget: async () => ({ address: { serverId: 'server-1', sessionId: 'origin-session' }, machineId }),
            readActionContract: async actionId => {
              const parsed = ActionIdSchema.safeParse(actionId);
              return parsed.success ? freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(parsed.data))) : null;
            },
          } }),
        });
        const actionId = 'workflow.run.start';
        const workflowAction = createWorkflowActionExecutor({ definitions, isWorkflowFeatureEnabled: () => true, runs: owner });
        const reviewRecords = createInMemoryReviewRecordPortV1();
        const replayExecutor = createActionExecutor({
          ...actionDeps, workflowAction, reviewRecords: () => reviewRecords,
          prepareHostReviewedChildren: async request => request.actionId === actionId
            ? workflowAction.prepareStartApproval({ actionId,
              input: WorkflowRunStartRequestV1Schema.parse(request.input), context: request.context }, actionDeps)
            : await actionDeps.prepareHostReviewedChildren?.(request) ?? null,
        });
        const target = { kind: 'machine' as const, machineId,
          project: { machineId, directory: original.workspaceTarget.project.directory } };
        const occurrencePath = { scope: [], blockId: 'spawn' };
        const signedPerson = (surface: 'ui' | 'cli', rootActionId: typeof actionId | 'review.new_round',
          requestId: string): ActionExecutorContext => {
          const signed = { serverIdentityId: 'server-1', accountId: 'account-1', custodianAccountId: 'account-1',
            machineId, installationId: 'installation-1',
            actionId: rootActionId, requestId, requestEnvelopeDigest: 'd'.repeat(43), target };
          return {
            surface, authority: 'present_user', callerPermissionMode: 'default',
            serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
            actionRequestId: requestId, actionCaller: { kind: 'host' }, externalActionTarget: target,
            externalActionExecutionAuthorization: { v: 1, token: 'admitted-person-start',
              binding: surface === 'cli' ? { ...signed, authentication: { kind: 'terminal', tokenEpoch: 0 } }
                : { ...signed, authentication: { kind: 'account', tokenEpoch: 0 } },
              requesterAccountProjection: { accountId: 'account-1', serverId: 'server-1', accountEncryptionMode: 'plain',
                projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null, randomBytes: n => new Uint8Array(n) }),
                isCurrent: async () => true, readArtifact: async () => null,
              } },
          };
        };
        const replay = async (sourceId: string, mode: 'whole' | 'chosen' | 'test_step' | 'another_round', caller: 'person' | 'cli' | 'agent' | 'board') => {
          const person = caller !== 'agent';
          const sourceStore = stores.get(sourceId)!;
          const source = open(sourceId, sourceStore);
          const nextId = randomUUID();
          const next = createWorkflowRunStorageTestkit({ accountId: 'account-1', runId: nextId, machineId, origin: { kind: 'direct' } });
          stores.set(nextId, next);
          const requestId = `start:${nextId}`;
          const edited = mode === 'chosen' || mode === 'test_step';
          const sourceAttemptId = edited ? findAttempt(sourceId, sourceStore) : undefined;
          const title = `Edited Session ${nextId}`;
          const nextDefinition: WorkflowDefinitionV1 = { ...source.authoredDefinition, blocks: source.authoredDefinition.blocks.map(block =>
            block.id === 'spawn' && block.kind === 'action'
              ? { ...block, input: { ...block.input, title: { kind: 'literal', value: title } } } : block) };
          const input = WorkflowRunStartRequestV1Schema.parse({ runId: nextId, source: {
            kind: 'inline', definition: edited ? nextDefinition : source.authoredDefinition,
            ...(edited ? { sourceArtifactId: replayDefinitionId } : {}),
            ...(mode === 'test_step' ? { testStep: { fromOccurrencePath: occurrencePath,
              seed: { seededFromRunId: sourceId, sourceAttemptId } } }
              : { replay: mode === 'chosen' ? { intent: 'from_occurrence', runId: sourceId, sourceAttemptId, fromOccurrencePath: occurrencePath }
                : { runId: sourceId, ...(mode === 'another_round' ? { intent: mode } : {}) } }),
          } });
          const context: ActionExecutorContext = person ? signedPerson(caller === 'cli' ? 'cli' : 'ui', actionId, requestId) : {
            surface: 'agent', authority: 'account_automation', callerPermissionMode: 'default',
            serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
            actionRequestId: requestId, externalActionTarget: target,
            actionCaller: agentStartContext.caller, defaultSessionId: 'origin-session', defaultSessionMachineId: machineId,
            agentStartContext, sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
            // The Agent answers a message of the Account's person, whom a waiting step can then ask.
            ...(allowingTrigger ? { actionRequestAttributionV1: { requestRef: 'person-message', requester: { serverId: 'server-1', accountId: 'account-1' },
              persona: { serverId: 'server-1', sessionId: 'origin-session' }, origin: null } } : {}),
            // This Account lets its Agent start Runs; the repeated Run keeps what was chosen for the trigger.
            ...(allowingTrigger ? { actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
              approvalWaivedSurfaces: { 'workflow.run.start': ['agent'] } }) } : { approvalProfileId: 'builtin:full-trust' }),
          };
          const before = { launches: launches.length, artifacts: artifacts.size };
          const execute = () => replayExecutor.execute(actionId, input, context);
          // `useSessionBoardHostActionBindings` stamps a Board press with this context; its App test covers that.
          const result = caller === 'board' ? await replayExecutor.execute(actionId, input, { ...context,
            serverId: 'server-1', defaultSessionId: 'origin-session', surface: 'ui', agentAuthoredContent: true,
            externalActionExecutionAuthorization: undefined }) : await execute();
          const explanation = `${caller}, ${mode}, source ${sourceId}: ${result.ok ? 'ok' : result.errorCode}`;
          if (caller === 'cli' && !result.ok) {
            expect.soft(result, explanation).toMatchObject({ ok: true, result: { admission: 'created' } });
            return null;
          }
          expect(result, explanation).toMatchObject({ ok: true, result: { admission: 'created' } });
          expect(artifacts.size, explanation).toBe(before.artifacts);
          const snapshot = open(nextId, next);
          const selected = snapshot.materializedLeaves.find(leaf => leaf.blockId === 'spawn');
          if (selected?.kind !== 'action') throw new Error('Replay lost the changing Action');
          if (replaySource === 'trigger') {
            // The person allowed the trigger's profile for their own steps, not for steps an Agent brings along.
            if (edited && caller === 'agent' && allowingTrigger) {
              expect.soft(selected.selection.approvalProfileId ?? null, explanation).toBeNull();
            } else expect.soft(selected, explanation).toMatchObject({ approvalProfileSource: 'trigger', selection: { approvalProfileId: triggerProfile } });
          }
          return { nextId, next, title, before };
        };

        // The daemon must actually dispatch each person's replay so the next
        // seed references an attempt minted by the coordinator, not a fixture.
        const finishReplay = async (replayed: NonNullable<Awaited<ReturnType<typeof replay>>>, mode: 'whole' | 'chosen' | 'test_step',
          editedByAgent = false) => {
          const { nextId, next, before, title } = replayed;
          // Artifacts of the Reviews started above aren't this Run's approval.
          actionReviews.length = 0;
          const run = readRecord(await next.execute({ operation: 'get', runId: nextId })).run;
          const revision = readRecord(run).revision;
          if (typeof revision !== 'number') throw new Error('Storage did not project a Run revision');
          const pendingReplay = createCoordinator(next, nextId)({
            runId: nextId, attempt: 0, expectedRevision: revision, causeWorkDepth: 0,
            accountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
          });
          if (!allowingTrigger || editedByAgent) {
            const held = await Promise.race([waitForActionReview(), pendingReplay]);
            if (typeof held !== 'string') throw new Error(`Replay did not wait for approval: ${JSON.stringify(held)}`);
            expect(launches).toHaveLength(before.launches);
            await expect(actionDeps.approvalsGet!({ artifactId: held, serverId: 'server-1' })).resolves.toMatchObject({
              status: 'open', executionOriginV1: { ...(editedByAgent ? {} : { approvalProfileSource: replayProfileSource }), caller: { kind: 'workflowRun', runId: nextId } },
            });
            await expect(executor.execute('approval.request.decide', { artifactId: held, decision: 'approve' }, {
              surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
            })).resolves.toMatchObject({ ok: true });
          }
          await expect(pendingReplay).resolves.toMatchObject({ state: 'succeeded' });
          expect(launches).toHaveLength(before.launches + 1);
          if (mode !== 'whole') expect(launches.at(-1)).toMatchObject({ initialTitle: title });
        };

        if (startCause) {
          expect(await replay(runId, 'whole', 'agent')).not.toBeNull();
          expect(await replay(runId, 'whole', 'person')).not.toBeNull();
          const parentLeaf = original.materializedLeaves.find(leaf => leaf.blockId === 'spawn');
          if (parentLeaf?.kind !== 'action') throw new Error('Parent Run did not admit its changing Action');
          const childId = randomUUID();
          const child = createWorkflowRunStorageTestkit({ accountId: 'account-1', runId: childId, machineId, origin: { kind: 'direct' } });
          stores.set(childId, child);
          const childContext = await action.buildContext({ ...original, runId, workspace: original.workspaceTarget.project,
            approvalProfileId: parentLeaf.selection.approvalProfileId, workflowApprovalProfileSource: parentLeaf.approvalProfileSource });
          const { execution: _execution, ...childBlock } = spawn;
          const childDefinition: WorkflowDefinitionV1 = { version: 1, inputs: [], defaults: { agentTarget },
            blocks: [childBlock] };
          // This control exercises the Run owner's accepted profile source. The
          // profile can hold the separate Action asking to start this child.
          await expect(workflowAction({ actionId, input: WorkflowRunStartRequestV1Schema.parse({
            runId: childId, source: { kind: 'inline', definition: childDefinition },
          }),
            context: { ...childContext, externalActionTarget: target, serverId: 'server-1', serverIdentityId: 'server-1',
              runtimeAccountId: 'account-1', actionRequestId: `start:${childId}` },
          })).resolves.toMatchObject({ admission: 'created' });
          expect(open(childId, child).materializedLeaves).toContainEqual(expect.objectContaining({ blockId: 'spawn',
            approvalProfileSource: replayProfileSource, selection: expect.objectContaining({ approvalProfileId: 'builtin:external_restricted' }) }));
          return;
        }
        if (replaySource === 'no_choice') {
          await replay(runId, 'whole', 'board');
          await replay(runId, 'another_round', 'agent');
          const agentContext: ActionExecutorContext = { ...signedPerson('ui', actionId, 'outside-second-round'),
            surface: 'agent', authority: 'account_automation', actionCaller: agentStartContext.caller, agentStartContext,
            externalActionExecutionAuthorization: undefined, approvalProfileId: 'builtin:full-trust',
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
              'review.new_round': ['agent'], 'workflow.run.start': ['agent'],
            } }),
          };
          const beforeRound = [...stores.values()].filter(store => store.acceptedEnvelope() !== null).length;
          const agentRound = await replayExecutor.execute('review.new_round', { runId }, agentContext);
          expect.soft(agentRound, JSON.stringify(agentRound)).toMatchObject({ ok: true, result: { admission: 'created' } });
          expect.soft([...stores.values()].filter(store => store.acceptedEnvelope() !== null)).toHaveLength(beforeRound + 1);

          const terminalReplay = await replay(runId, 'whole', 'cli');
          if (terminalReplay) {
            expect(open(terminalReplay.nextId, terminalReplay.next).origin?.authenticatedStarterV1).toMatchObject({
              requestRef: 'start:' + terminalReplay.nextId,
            });
          }

          const signedRound = await replayExecutor.execute('review.new_round', { runId }, {
            ...signedPerson('cli', 'review.new_round', 'signed-cli-new-round'),
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
              'review.new_round': ['cli'], 'workflow.run.start': ['cli'],
            } }),
          });
          expect.soft(signedRound, JSON.stringify(signedRound)).toMatchObject({ ok: true, result: { admission: 'created' } });
          if (signedRound.ok) {
            const signedRoundId = readRecord(readRecord(signedRound.result).run).id;
            if (typeof signedRoundId !== 'string') throw new Error('Review round did not identify its admitted Run');
            expect(open(signedRoundId, stores.get(signedRoundId)!).origin).toMatchObject({
              actionPolicy: { approvalProfileId: 'builtin:external_restricted', approvalProfileSource: 'outside_start' },
              authenticatedStarterV1: { requestRef: 'signed-cli-new-round' },
            });
          }

        }
        if (allowingTrigger) {
          // The outside Workflow chose this profile when setting up its trigger.
          const context: ActionExecutorContext = { ...await action.buildContext({ ...original, runId,
            workspace: original.workspaceTarget.project }), externalActionTarget: target,
            serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1' };
          const child = await replayExecutor.execute('review.start', {
            target: { kind: 'detached' }, cwd: '/repo', scope: 'repository',
            instructions: 'Review without modifying files.', reviewers: [
              { kind: 'engine', engineId: 'codex' }, { kind: 'engine', engineId: 'claude' },
            ],
          }, { ...context, actionRequestId: 'outside-starts-review' });
          expect(child, JSON.stringify(child)).toMatchObject({ ok: true });
          const childId = child.ok ? readRecord(readRecord(child.result).run).id : undefined;
          if (typeof childId !== 'string') throw new Error('Review start did not admit its child Run');
          const childStorage = stores.get(childId)!;
          expect(open(childId, childStorage).origin).toMatchObject({
            actionPolicy: { approvalProfileId: triggerProfile, approvalProfileSource: 'trigger' },
          });
          const acceptedChild = open(childId, childStorage);
          const descendantId = randomUUID();
          const descendant = await replayExecutor.execute(actionId, WorkflowRunStartRequestV1Schema.parse({
            runId: descendantId, source: { kind: 'inline', definition: {
              version: 1, defaults: { agentTarget, permissionMode: 'read-only' }, blocks: [{
                kind: 'step', id: 'read-only-child', document: { text: 'Read the repository.', references: [], attachments: [] },
              }],
            } },
          }), {
            ...context,
            ...await action.buildContext({ ...acceptedChild, runId: childId, workspace: acceptedChild.workspaceTarget.project }),
            actionRequestId: 'outside-review-starts-descendant',
          });
          expect(descendant, JSON.stringify(descendant)).toMatchObject({ ok: true, result: { admission: 'created' } });
          expect(open(descendantId, stores.get(descendantId)!).origin).toMatchObject({
            actionPolicy: { approvalProfileId: triggerProfile, approvalProfileSource: 'trigger' },
          });
          // Home stores the Review's terminal state. Its accepted run bytes were written by Review start.
          childStorage.requestControl('cancelled');
          const admittedCount = () => [...stores.values()].filter(store => store.acceptedEnvelope() !== null).length;
          const beforeRepeat = admittedCount();
          const repeat: ActionExecutorContext = {
            ...signedPerson('ui', 'review.new_round', 'outside-review-child-new-round'),
            actionsSettings: ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
              'review.new_round': ['agent', 'ui'], 'workflow.run.start': ['agent', 'ui'],
            } }),
          };
          const freeAgent = await replayExecutor.execute('review.new_round', { runId: childId }, {
            ...repeat, surface: 'agent', authority: 'account_automation',
            externalActionExecutionAuthorization: undefined, actionCaller: agentStartContext.caller, agentStartContext,
          });
          expect(freeAgent, JSON.stringify(freeAgent)).toMatchObject({ ok: true, result: { admission: 'created' } });
          expect(admittedCount()).toBe(beforeRepeat + 1);
          const agentRoundId = freeAgent.ok ? readRecord(readRecord(freeAgent.result).run).id : undefined;
          if (typeof agentRoundId !== 'string') throw new Error('Review round did not identify its admitted Run');
          // The Agent's Session isn't the round's origin. Asking again after a lost answer finds the same Run.
          const agentRepeatId = randomUUID();
          const agentRepeat = createWorkflowRunStorageTestkit({ accountId: 'account-1', runId: agentRepeatId, machineId, origin: { kind: 'direct' } });
          // An encrypted envelope differs each time it is sealed, so Home answers the second one with a conflict.
          stores.set(agentRepeatId, { ...agentRepeat, execute: async (request, options) => {
            if (readRecord(request).operation === 'admit' && agentRepeat.acceptedEnvelope() !== null) {
              throw Object.assign(new Error('currentness_conflict'), { code: 'currentness_conflict' });
            }
            return agentRepeat.execute(request, options);
          } });
          for (const admission of ['created', 'existing']) {
            const again = await replayExecutor.execute(actionId, WorkflowRunStartRequestV1Schema.parse({ runId: agentRepeatId,
              source: { kind: 'inline', definition: acceptedChild.authoredDefinition, replay: { runId: childId } } }), {
              ...repeat, surface: 'agent', authority: 'account_automation', actionRequestId: `start:${agentRepeatId}`,
              externalActionExecutionAuthorization: undefined, defaultSessionId: 'origin-session', defaultSessionMachineId: machineId,
              actionCaller: agentStartContext.caller, agentStartContext });
            expect(again, JSON.stringify(again)).toMatchObject({ ok: true, result: { admission } });
          }
          // The Agent starts the round, and it still works under what was chosen for the trigger.
          expect(open(agentRoundId, stores.get(agentRoundId)!).origin).toMatchObject({
            actionPolicy: { approvalProfileId: triggerProfile, approvalProfileSource: 'trigger' } });
        }
        for (const mode of ['whole', 'chosen', 'test_step'] as const) {
          const byAgent = await replay(runId, mode, 'agent');
          if (allowingTrigger && mode !== 'whole' && byAgent) await finishReplay(byAgent, mode, true);
          const first = await replay(runId, mode, 'person');
          if (!first) throw new Error('Present person could not replay');
          await finishReplay(first, mode);
          if (mode === 'test_step') continue;
          await replay(first.nextId, mode, 'agent');
          const second = await replay(first.nextId, mode, 'person');
          if (!second) throw new Error('Present person could not replay the replay');
          await finishReplay(second, mode);
        }
      };
      const createCoordinator = (runStorage: typeof storage, executingRunId: string) => createProductionWorkflowRunCoordinator({
        token: credentials.token, accountId: 'account-1', machineId, storage: runStorage,
        onCommittedTransition: () => {},
        resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation' }),
        resolveAccountEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
        isAcceptedAuthorizationCurrent: async () => true,
        prepareAcceptedWorkspaceTarget: async () => ({ ok: true,
          workspaceTarget: { project: { machineId, directory: '/repo', checkoutRootPath: '/repo' } } }),
        workspaceScm: { inspectLocation: async () => null, verifyRecordedWorkspace: async () => 'available' },
        resolveMaterializationHost: async ({ directory, workDepth }) => ({ effects: {
          resolveTargetAvailability: async () => true,
          resolveSessionTarget: async () => ({ address: { serverId: 'server-1', sessionId: 'origin-session' }, machineId }),
          readActionContract: async actionId => {
            const parsed = ActionIdSchema.safeParse(actionId);
            return parsed.success ? freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(parsed.data))) : null;
          },
          readWorkflowDefinition: async ref => ref.kind === 'artifact' && ref.artifactId === childId
            ? { sourceKey: childId, definition: { version: 1, inputs: [], defaults: { agentTarget }, blocks: [spawn] } } : null,
        }, admitLeaf: async (leaf, facts) => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, { kind: 'workflow_run_leaf', leaf }, {
          caller: { kind: 'originless', runId, runDepth: workDepth }, baseline: { machineId, directory },
          ledSubtreeSessionIds: [], roles: {}, workDepthLimit: 4, callerPermissionCeiling: facts.permissionCeiling,
        }) }),
        execution: { credentials, serverId: 'server-1', action, sessionStartup: startup,
          machineAdmissionTransport: async () => { throw new Error('Fixture uses the Session input port'); },
          resolveExistingSessionConversation: identity => resolveWorkflowSessionConversation({ credentials, ...identity }),
          detachedRun: { actionExecutor: executor, buildActionContext: action.buildContext },
          sessionInput: {
            enqueue: async () => { throw new Error('The active origin pulls its offer from Workflow storage'); },
            observe: async ({ sessionId, localId, onInputMaterialized }) => {
              const row = runStorage.rows().find(({ index }) => index.lifecycle === 'admitting');
              if (!row) throw new Error('Missing durable origin offer');
              const { id: recordId, sequence, parentRecordId, memberOrdinal, attempt } = row.index;
              originOffers.push(openWorkflowProgressStoredEnvelopeV1({
                mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'account-1', runId: executingRunId,
                  recordId, sequence, parentRecordId, memberOrdinal, attempt },
                envelope: parseWorkflowStoredContentEnvelopeV1(row.contentEnvelope),
              }));
              await onInputMaterialized?.(1);
              return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'Delivered' } };
            },
          },
        },
      });
      return createCoordinator(storage, runId)({ runId, attempt: 0, expectedRevision: 0, automationId,
        ...(freshOnly ? {} : { scopeSessionId: 'origin-session' }), causeWorkDepth: 0,
        accountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
        automationCause,
        ...(startCause ? {} : { automationEvidenceEnvelope: JSON.stringify({ t: 'plain', v: evidence }) }),
        ...(triggerProfile ? { triggerDefinitionEnvelope: JSON.stringify(sealAutomationTriggerDefinitionStoredEnvelopeV1({
          mode: 'plain', binding: { v: 1, automationId, triggerId, triggerRevision: 1, triggerKind: 'pluginEvent',
            eventRef: occurrence.eventRef, sourceSelectorId: occurrence.sourceSelectorId },
          definition: { v: 1, sourceInstanceId: event.sourceInstanceId, displayLabel: 'GitHub push', filter: null,
            maximumObservationAgeMs: 60_000, sourceConfig: {}, defaultApprovalProfileId: triggerProfile },
        })) } : {}),
        ...(savedWorkflow ? { workflowDefinitionId: replayDefinitionId } : {}),
        definitionEnvelope: JSON.stringify({ t: 'plain', v: { ...(savedWorkflow ? { workflowTarget: { workflowDefinitionId: replayDefinitionId,
            owner: { kind: 'account', accountId: 'account-1' } } } : { inlineDefinition: definition,
              ...('wroteTrigger' in testCase ? { inlineSavedBy: { kind: testCase.wroteTrigger, accountId: 'account-1' } } : {}) }),
          ...(freshOnly ? { approvalProfileId: 'builtin:apply-safe' } : {}),
          workspace: { directory: '/repo' }, executionTarget: { kind: 'session' } } }),
      });
    })() : create({ creationKey: `workflow:profile:${testCase.name}`,
      ...('managedDirectory' in testCase ? { directory: { kind: 'managed' as const } } : {}),
      startupAuthorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' },
      origin: { kind: 'direct', actionPolicy: { surface: 'agent', authority: 'account_automation',
        approvalProfileId: review === 'none' && !('human' in testCase) ? 'builtin:full-trust' : 'builtin:apply-safe' },
        ...('human' in testCase ? { authenticatedStarterV1: { requestRef: 'person-request',
          requester: { serverId: 'server-1', accountId: 'account-1' } } } : {}),
        actionRequestAttributionV1: { requestRef: 'person-request', requester: { serverId: 'server-1', accountId: 'account-1' },
          persona: { serverId: 'server-1', sessionId: 'origin-session' }, origin: null } },
      selection: { ...(approvalProfileId === undefined ? {} : { approvalProfileId }), connectedServices: null,
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' },
    });
    if (review === 'unavailable') {
      // Nobody is at this Workflow's screen, so the person's own list of requests holds the decision.
      const settled = pending.then(value => ({ value }), (error: unknown) => ({ error }));
      const requestId = await Promise.race([published, settled]);
      if (typeof requestId !== 'string') throw new Error(`No request was published: ${JSON.stringify(requestId)}`);
      expect(await actionDeps.approvalsGet!({ artifactId: requestId, serverId: 'server-1' }))
        .toMatchObject({ status: 'open', deciderRequirement: 'person' });
      expect(artifacts.size).toBe(1);
      expect(launches).toHaveLength(0);
      const decision = await executor.execute('approval.request.decide', { artifactId: requestId, decision: 'reject' }, {
        surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
      });
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true });
      expect(await settled).toMatchObject({ error: { code: 'approval_rejected' } });
      expect(launches).toHaveLength(0);
      return;
    }
    if (review === 'approve' && !replaySource) {
      const first = await Promise.race([published, pending]);
      assert.ok(typeof first === 'string',
        `Startup escaped review: ${JSON.stringify({ result: first, progress: readWebhookProgress?.(), readinessEvents })}`);
      const request = await actionDeps.approvalsGet!({ artifactId: first, serverId: 'server-1' });
      expect(request).toMatchObject({ status: 'open', approval: { flow: 'blocking' },
        ...(freshOnly ? { deciderRequirement: 'person', executionOriginV1: {
          approvalProfileId, caller: { kind: 'workflowRun', runId: webhookRunId,
            authenticatedStarterV1: { requester: { accountId: 'account-1' } } },
        } } : {}) });
      expect(launches).toHaveLength(0);
      if (freshOnly && startCause === 'schedule') {
        await vi.waitFor(() => expect(readWebhookProgress?.()).toContainEqual(expect.objectContaining({
          block: 'launch', lifecycle: 'waiting_for_approval', reason: expect.objectContaining({ code: 'approval_required' }),
        })));
      }
      if ('tamper' in testCase) {
        const original = ApprovalRequestV2Schema.parse(request);
        const changed = ApprovalRequestV2Schema.parse(testCase.tamper === 'operand'
          ? { ...original, actionArgs: { ...readRecord(original.actionArgs), agentId: 'codex' } }
          : { ...original, executionOriginV1: { ...original.executionOriginV1, requestId: 'different-native-request' } });
        const artifact = artifacts.get(first)!;
        // Substitute only persisted Home bytes; the live issuer operand and
        // native operation remain the original admitted Session invocation.
        artifacts.set(first, { ...artifact, body: encodePlainArtifactStoredContent({ body: JSON.stringify(changed) }),
          bodyVersion: Number(artifact.bodyVersion) + 1 });
      }
      const tamperedStartup = 'tamper' in testCase
        ? expect(pending).rejects.toMatchObject({ code: 'approval_stale' }) : undefined;
      const decision = await executor.execute('approval.request.decide', { artifactId: first, decision: 'approve' }, {
        surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
      });
      if ('tamper' in testCase) {
        await tamperedStartup;
        expect(launches).toHaveLength(0);
        expect(readinessEvents).toEqual(['inventory']);
        return;
      }
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true });
    }
    if ('readiness' in testCase && testCase.readiness === 'refused') {
      await expect(pending).rejects.toMatchObject({ code: 'agent_cli_not_ready',
        runtimeIssueV1: { code: 'agent_cli_not_ready', failureCause: { retryable: false } } });
      expect(launches).toHaveLength(0);
      const startup = operations.store.list({ accountId: 'account-1', machineId }).items.find(
        operation => operation.requestId === `workflow:profile:${testCase.name}`);
      expect(startup).toBeDefined();
      expect(operations.store.get({ accountId: 'account-1', machineId }, startup!.operationId)).toMatchObject({ state: 'failed',
        result: { type: 'error', code: 'agent_cli_not_ready', agentId: expect.any(String), retryable: false } });
      return;
    }
    if (freshOnly) {
      await expect(pending).resolves.toMatchObject({ state: 'succeeded' });
      expect(launches).toHaveLength(1);
      expect(launches[0]?.approvalProfileId).toBe(approvalProfileId);
      expect(artifacts.size).toBe((review === 'approve' ? 1 : 0) + (savedWorkflow ? 1 : 0));
      return;
    }
    if ('fromWebhook' in testCase) {
      if (allowingTrigger) {
        await expect(pending).resolves.toMatchObject({ state: 'succeeded' });
        expect(launches).toHaveLength(1);
        expect(artifacts.has(replayDefinitionId)).toBe(true);
        expect(artifacts.has(triggerProfile!)).toBe(true);
        expect(artifacts.size).toBe(2);
        await replayWebhookRun?.();
        return;
      }
      const actionReview = await Promise.race([waitForActionReview(), pending]);
      if (typeof actionReview !== 'string') {
        throw new Error(`Changing Action escaped approval: ${JSON.stringify({ result: actionReview, progress: readWebhookProgress?.(), launches: launches.length })}`);
      }
      await expect(actionDeps.approvalsGet!({ artifactId: actionReview, serverId: 'server-1' })).resolves.toMatchObject({
        status: 'open', actionId: SESSION_SPAWN_NEW_ACTION_ID_V1,
        executionOriginV1: { approvalProfileSource: explicitStepProfile ? 'step' : explicitProfiles ? 'workflow' : replayProfileSource ?? 'outside_start',
          caller: { kind: 'workflowRun', runId: webhookRunId } },
      });
      expect(launches).toHaveLength(replaySource ? 0 : 1);
      if (!replaySource && !('childWorkflow' in testCase) && !explicitProfiles) {
        expect(readWebhookProgress?.()).toContainEqual(expect.objectContaining({ block: 'read-action', lifecycle: 'completed' }));
      }
      const decision = await executor.execute('approval.request.decide', { artifactId: actionReview, decision: 'approve' }, {
        surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'server-1', runtimeAccountId: 'account-1',
      });
      expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true });
      await expect(pending).resolves.toMatchObject({ state: 'succeeded' });
      if (!replaySource && !explicitProfiles) expect(originOffers).toMatchObject([{ kind: 'available', content: {
        execution: { kind: 'session', sessionId: 'origin-session' },
        input: { renderedText: expect.stringContaining('Read this event') },
      } }]);
      expect(launches.at(-1)?.sessionCreationCorrespondence?.recipe.approvalProfileId).toBe('builtin:external_restricted');
      await replayWebhookRun?.();
    } else {
      await expect(pending).resolves.toMatchObject({ sessionId: 'new-session' });
    }
    if (replaySource) return;
    expect(launches).toHaveLength('fromWebhook' in testCase ? 2 : 1);
    if ('managedDirectory' in testCase) {
      expect(launches[0]).toMatchObject({ directoryKind: 'managed',
        directory: expect.stringMatching(/[/\\]session-directories[/\\][a-f0-9]{64}$/u) });
    }
    expect(launches[0]?.approvalProfileId).toBe(approvalProfileId !== undefined ? approvalProfileId
      : 'fromWebhook' in testCase ? 'builtin:external_restricted' : 'builtin:full-trust');
    expect(artifacts.size).toBe('fromWebhook' in testCase ? 2 : review === 'approve' ? 1 : 0);
    if ('readiness' in testCase && (testCase.readiness === 'update' || testCase.readiness === 'update-status')) {
      expect(readiness.callMachineRpc.mock.calls.filter(([request]) =>
        request.method === RPC_METHODS.DAEMON_AGENTS_INSTALL_START || request.method === RPC_METHODS.DAEMON_AGENTS_INSTALL_READ)).toHaveLength(0);
      const startup = operations.store.list({ accountId: 'account-1', machineId }).items.find(
        operation => operation.requestId === `workflow:profile:${testCase.name}`);
      expect(startup).toBeDefined();
      expect(operations.store.get({ accountId: 'account-1', machineId }, startup!.operationId)).toMatchObject({
        state: 'succeeded', result: { sessionId: 'new-session', agentUpdate: { agentId: 'claude', status: 'pending',
          requestId: `workflow:profile:${testCase.name}` } },
      });
    }
    if ('readiness' in testCase) expect(readinessEvents).toEqual(testCase.readiness === 'install'
      ? ['inventory', 'install', 'terminal', 'spawn'] : ['inventory', 'spawn']);
  });

  it.each([false, true])('creates Workflow birth correspondence accepted by requester custody (miswired=%s)', async miswired => {
    installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null } as const;
    const machineId = 'machine-1';
    const scope = { accountId: 'account-1', machineId };
    const operations = createHostActionOperationRuntime({ machineId, resolveAccountId: async () => scope.accountId });
    let metadata: ReturnType<typeof buildCommittedLaunchMetadata> | undefined;
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => url.endsWith('/v1/account/profile')
      ? { status: 200, data: { id: scope.accountId } }
      : url.endsWith('/v2/sessions/new-session') && metadata
      ? { status: 200, data: { session: createSessionRecordFixture({ id: 'new-session', machineId,
        encryptionMode: 'plain', metadata: JSON.stringify(metadata) }) } } : read(url));
    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession: async options => {
      metadata = buildCommittedLaunchMetadata({ options, directory: '/repo', accountSettings: {} });
      // The real requester verifier consumes the real committed metadata producer.
      // Home HTTP and the native process are the only replaced boundaries.
      const admitted = await verifyRequesterSessionCredentialBinding({ credentials, sessionId: 'new-session',
        attribution: { serverId: 'server-1', accountId: scope.accountId, machineId, installationId: 'installation' },
        serverHttpBaseUrl: 'http://workflow-home.test', expectedSessionCreationTag: options.sessionCreationTag ?? 'missing-tag',
        verifyMachineAdmissionCurrent: async () => true });
      if (!admitted) return { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE', errorMessage: 'Requester Session custody unavailable' };
      return { type: 'success', sessionId: 'new-session', sessionCreationOutcome: {
        disposition: 'created', organizationPlacement: { folderId: null, tagIds: [] } } };
    }, stopSession: async () => { throw new Error('An opened Session must not be retired during startup'); } },
      awaitAgentSessionOpen: async () => ({ status: 'opened', request: { kind: 'create', sessionId: 'new-session', cwd: '/repo' } }) });
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1', machineId,
      workDepth: 0, originRunId: 'run-1', machineAdmissionTransport: vi.fn(), sessionStartup: input => runObservedWorkflowSessionStartup(input, {
        serverId: 'server-1', machineId, observeExecution: operations.observeExecution, rpcContext: {},
        transport: operation => ({ spawn: (request, options) => {
          const { sessionCreationCorrespondence, ...withoutCorrespondence } = request;
          return handler(miswired ? withoutCorrespondence : { ...withoutCorrespondence, sessionCreationCorrespondence },
            { ...options, localActionContext: operation });
        }, resolveSpawnSessionByNonce: async () => { throw new Error('No replay'); } }),
        observeOperation: async (target, options) => operations.handlers.getV2({ operationId: target.operationId,
          ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
          ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }),
        cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
      }) });
    const creating = create({ creationKey: 'workflow:run-1:birth',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null,
        sessionConfigOptionOverrides: { v: 1, updatedAt: 7, overrides: { effort: { value: 'high', updatedAt: 7 } } } },
      workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' } });
    if (miswired) await expect(creating).rejects.toMatchObject({ code: 'DAEMON_RPC_UNAVAILABLE' });
    else {
      await expect(creating).resolves.toMatchObject({ sessionId: 'new-session' });
      expect(metadata).toMatchObject({ sessionCreationCorrespondenceV1: { recipe: { configuration: { options: {
        effort: { value: 'high', updatedAtMs: 7 },
      } } } } });
    }
  });

  it('retains a startup refusal before operation admission when requester cleanup fails', async () => {
    const refusal = Object.assign(new Error('Requester identity unavailable'), { code: 'broker_unavailable' });
    const operations = createHostActionOperationRuntime({ machineId: 'machine-1',
      // Account identity is supplied by the authenticated Home boundary.
      resolveAccountId: async () => { throw refusal; } });
    await expect(runObservedWorkflowSessionStartup({ creationKey: 'workflow:before-admission',
      request: { credentials: { token: 'token', encryption: null }, directory: '/repo', machineId: 'machine-1' },
    }, { serverId: 'server-1', machineId: 'machine-1', observeExecution: operations.observeExecution, rpcContext: {},
      transport: () => { throw new Error('Refused startup must not launch'); },
      observeOperation: async () => { throw new Error('No operation admitted'); },
      cancelOperation: async () => { throw new Error('No operation admitted'); },
      cleanupOnFailure: async () => { throw new Error('Cleanup failed after requester refusal'); },
    })).rejects.toBe(refusal);
  });

  it('starts the Session of a Workflow another person ran with the access its Team already has', async () => {
    installSessionCreationTransport();
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId });
    const launches: unknown[] = [];
    // The native launch is the replaced boundary. Reaching it means the Action admitted the start.
    await expect(runUnadmittedObservedWorkflowSessionStartup({ creationKey: 'workflow:guest-run',
      request: { credentials: { token: 'token', encryption: null }, directory: '/repo', machineId: scope.machineId,
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      actionAdmission: {
        input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({ creationKey: 'workflow:guest-run',
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
          executionTarget: { serverId: 'server-1', machineId: scope.machineId }, directory: { kind: 'path', path: '/repo' },
          initialAccess: { grants: [{ subject: { kind: 'team', teamId: 'team-1' }, accessLevel: 'view', canApprovePermissions: false }] } })),
        context: { ...buildWorkflowActionContext({ runId: 'guest-run', workDepth: 0,
          authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'yolo' },
          origin: { kind: 'direct', originSessionId: 'origin', actionPolicy: { surface: 'agent', authority: 'account_automation', approvalProfileId: null },
            actionRequestAttributionV1: { requestRef: 'request', requester: { serverId: 'server-1', accountId: 'guest' },
              persona: { serverId: 'server-1', sessionId: 'origin' }, origin: null } } }),
          serverId: 'server-1', runtimeAccountId: scope.accountId,
          sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
          agentStartContext: { caller: { kind: 'originless', runId: 'guest-run', runDepth: 0 },
            baseline: { machineId: scope.machineId, directory: '/repo' }, roles: {},
            ledSubtreeSessionIds: [], callerPermissionCeiling: 'yolo', workDepthLimit: 1 } },
      },
    }, { serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
      transport: () => ({ spawn: async request => { launches.push(request.initialAccess);
        return { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE', errorMessage: 'Launch ends here' }; },
        resolveSpawnSessionByNonce: async () => { throw new Error('No replacement launch'); } }),
      observeOperation: async (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
      readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
    })).rejects.toMatchObject({ code: 'DAEMON_RPC_UNAVAILABLE' });
    expect(launches).toHaveLength(1);
  });

  it.each([
    { miswired: false, code: 'DAEMON_RPC_UNAVAILABLE', cleanupFails: false },
    { miswired: true, code: 'DAEMON_RPC_UNAVAILABLE', cleanupFails: false },
    { miswired: false, code: 'broker_unavailable', cleanupFails: false },
    { miswired: false, code: 'CHILD_EXITED_BEFORE_WEBHOOK', cleanupFails: false },
    { miswired: false, code: 'currentness_unavailable', cleanupFails: false },
    { miswired: false, code: 'broker_unavailable', cleanupFails: true },
  ])('retains cold startup custody and original $code refusal (miswired=$miswired, cleanupFails=$cleanupFails)', async ({ miswired, code, cleanupFails }) => {
    installSessionCreationTransport();
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId,
      generateOperationId: () => 'original-refusal', supportsCoreCancellation: () => true });
    const observations: import('@happier-dev/protocol/actions').ActionOperationSnapshotV1[] = [];
    let launches = 0;
    let observedBeforeLaunch = false;
    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession: async () => {
      // Correspondence must already be committed before entering the native boundary,
      // including when the boundary immediately refuses startup.
      observedBeforeLaunch = observations.some(operation => operation.operationId === 'original-refusal' && operation.state === 'running');
      launches++;
      if (code === 'currentness_unavailable') {
        const detail = readSessionCreationTerminalSpawnErrorDetail(new AccountEncryptionCurrentnessUnavailableError(
          undefined, undefined, { cause: Object.assign(new Error('Request timed out'), { code: 'ECONNABORTED' }) },
        ));
        if (!detail) throw new Error('Expected currentness refusal');
        return buildSessionCreationTerminalSpawnErrorResult(detail);
      }
      return { type: 'error', errorCode: code === 'DAEMON_RPC_UNAVAILABLE' ? code : 'SPAWN_FAILED',
        errorMessage: 'Requester Session custody unavailable',
        ...(code === 'DAEMON_RPC_UNAVAILABLE' ? {} : { errorDetail: { kind: 'launch_error' as const, code,
          message: 'Native startup refused', ...(code === 'CHILD_EXITED_BEFORE_WEBHOOK'
            ? { childExit: { code: 1, signal: null } } : {}) } }),
      };
    }, stopSession: async () => { throw new Error('No runner admitted for retirement'); } },
      awaitAgentSessionOpen: async () => { throw new Error('No runner admitted'); } });
    const startup = runObservedWorkflowSessionStartup({ creationKey: 'workflow:refusal',
      request: { credentials: { token: 'token', encryption: null }, directory: '/repo', machineId: scope.machineId,
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      onObservation: async operation => { observations.push(operation); },
    }, { serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
      transport: operation => ({ spawn: (request, options) => handler(request, { ...options, localActionContext: operation }),
        resolveSpawnSessionByNonce: async () => { throw new Error('No replacement launch'); } }),
      observeOperation: async (target, options) => operations.handlers.getV2({
        operationId: miswired ? 'foreign-operation' : target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
      }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {
        if (cleanupFails) throw new Error('Cleanup failed after native refusal');
      },
    });
    await expect(startup).rejects.toMatchObject(miswired
      ? { message: 'workflow_invocation_fact_conflict' }
      : { code });
    expect(launches).toBe(miswired ? 0 : 1);
    expect(observedBeforeLaunch).toBe(!miswired);
    if (miswired) expect(observations).toEqual([]);
    else expect(observations.at(-1)).toMatchObject({ operationId: 'original-refusal', state: 'failed',
      error: { errorCode: code === 'DAEMON_RPC_UNAVAILABLE' ? code : 'spawn_failed' },
      ...(code === 'DAEMON_RPC_UNAVAILABLE' ? {} : { result: { type: 'error', code: 'spawn_failed', launchError: { code } } }) });
    expect(operations.store.list(scope).items[0]).toMatchObject({ operationId: 'original-refusal', state: 'failed' });
  });

  it('retains the runner stderr cause through Workflow startup when Home diagnostics are unavailable after the webhook', async () => {
    installSessionCreationTransport();
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId,
      generateOperationId: () => 'runner-refusal', supportsCoreCancellation: () => true });
    const child = new ChildProcess();
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(101), pid: 101, processStartTimeMs: 1000, startedBy: 'daemon',
      happySessionId: 'runner-refused-session', childProcess: child };
    const sessions = new Map([[tracked.trackingKey, tracked]]);
    const onChildExited = createOnChildExited({ trackedSessionsByKey: sessions,
      spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
      getApiMachineForSessions: () => null, removeSessionMarkerFn: async () => {} });
    const failureCause = { code: 'project_workspace_unavailable', retryable: false, phase: 'client_start',
      preparationCause: { code: 'project_workspace_unavailable', stage: 'dispatch' },
      failureReason: 'unclassified_provider_error' } as const;
    let exit: Promise<void> | undefined;
    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession: async () => {
      // The webhook has acknowledged this runner; only OS exit and Home IO are substituted.
      setImmediate(() => {
        Object.defineProperty(child, 'exitCode', { value: 1 });
        exit = onChildExited(tracked.pid, { reason: 'process-exited', code: 1, signal: null,
          failureCause: readSessionRunnerFailureCause(formatSessionRunnerFailureCause(failureCause)) })
          .then(() => sessionChanges.notifyChanged());
      });
      return { type: 'success', sessionId: tracked.happySessionId! };
    }, stopSession: async () => { throw new Error('Exited runner does not need Stop'); } },
      awaitAgentSessionOpen: input => awaitTrackedRunnerAgentSessionOpen({ subscribeChanges: listener => sessionChanges.subscribe(listener), ...input,
        getTrackedSessions: () => [...sessions.values()],
        readStartupFailure: async () => { throw new Error('Home unavailable'); } }) });
    const startup = runObservedWorkflowSessionStartup({ creationKey: 'workflow:runner-refusal',
      request: { credentials: { token: 'token', encryption: null }, directory: '/repo', machineId: scope.machineId,
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
    }, { serverId: 'server-1', machineId: scope.machineId, observeExecution: operations.observeExecution, rpcContext: {},
      transport: operation => ({ spawn: (request, options) => handler(request, { ...options, localActionContext: operation }),
        resolveSpawnSessionByNonce: async () => { throw new Error('No replacement launch'); } }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}) }),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    try {
      await expect(startup).rejects.toMatchObject({ code: failureCause.code,
        runtimeIssueV1: { code: failureCause.code, failureCause: { code: failureCause.code,
          retryable: false, phase: 'client_start', failureReason: 'unclassified_provider_error' } } });
      expect(operations.store.get(scope, 'runner-refusal')).toMatchObject({ state: 'failed',
        result: { type: 'error', launchError: { code: failureCause.code, failureCause } } });
    } finally { await exit; }
  });

  it.each(['fresh', 'same_key', 'retained'] as const)('waits for original Session spawn completion before offering first Workflow input (%s)', async recovery => {
    installSessionCreationTransport();
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId,
      generateOperationId: () => 'lazy-start', supportsCoreCancellation: () => true });
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(101), pid: 101, startedBy: 'daemon', happySessionId: 'lazy-session',
      agentRuntimeDaemonServiceAuthorityFilePath: '/private/authority.json' };
    let releaseLaunch!: () => void;
    const launchReady = new Promise<void>(resolve => { releaseLaunch = resolve; });
    let launches = 0;
    let accepted!: () => void;
    const acceptedResponse = new Promise<void>(resolve => { accepted = resolve; });
    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession: async options => {
      launches++;
      spawnedSessionBirthMetadata.set('lazy-session', buildCommittedLaunchMetadata({ options, directory: '/repo', accountSettings: {} }));
      await launchReady;
      return { type: 'success', sessionId: 'lazy-session', sessionCreationOutcome: {
        disposition: 'created', organizationPlacement: { folderId: null, tagIds: [] },
      } };
    }, stopSession: async () => { throw new Error('No refused runner'); } },
      awaitAgentSessionOpen: input => awaitTrackedRunnerAgentSessionOpen({ subscribeChanges: listener => sessionChanges.subscribe(listener), getTrackedSessions: () => [tracked], ...input }) });
    const startup: WorkflowSessionStartup = input => runObservedWorkflowSessionStartup(input, {
      serverId: 'server-1', machineId: scope.machineId, observeExecution: async request => {
        const response = await operations.observeExecution(request);
        accepted();
        return response;
      }, rpcContext: {},
      transport: operation => ({ spawn: (request, options) => handler(request, { ...options, localActionContext: operation }),
        resolveSpawnSessionByNonce: async () => { throw new Error('No replacement launch'); } }),
      observeOperation: (target, options) => operations.handlers.getV2({ operationId: target.operationId,
        ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
        ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }, options.signal ? { signal: options.signal } : undefined),
      cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
    });
    const create = createProductionFreshWorkflowSessionConversation({ credentials: { token: 'token', encryption: null },
      serverId: 'server-1', machineId: scope.machineId, workDepth: 0, originRunId: 'lazy-run',
      machineAdmissionTransport: async () => { throw new Error('Conversation creation does not enqueue'); }, sessionStartup: startup });
    const request = { creationKey: 'workflow:lazy-run:step', selection: {
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2 as const, bindingsByServiceId: {} },
    }, workspace: { machineId: scope.machineId, directory: '/repo', checkoutRootPath: '/repo' } };
    const controller = new AbortController();
    const first = create({ ...request, signal: controller.signal });
    const firstOutcome = first.catch(error => error);
    let conversation = first;
    try {
      await expect.poll(() => launches).toBe(1);
      if (recovery !== 'fresh') {
        controller.abort(new WorkflowRuntimeInterruption());
        await expect(firstOutcome).resolves.toBeInstanceOf(WorkflowRuntimeInterruption);
        conversation = create({ ...request, ...(recovery === 'retained' ? {
          retainedStartupOperation: { key: 'startup', serverId: 'server-1', machineId: scope.machineId, operationId: 'lazy-start' },
        } : {}) });
      }
      let ready: Awaited<typeof conversation> | undefined;
      const observed = conversation.then(value => { ready = value; }, () => undefined);
      releaseLaunch();
      await acceptedResponse;
      // Drain the in-process acceptance response while native spawn completion
      // remains held at its real tracked-runner boundary.
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(ready).toBeUndefined();
      expect(tracked.agentRuntimeDaemonServiceSessionOpenAttestation).toBeUndefined();
      expect(operations.store.get(scope, 'lazy-start')).toMatchObject({ state: 'running' });
      // A slow native start eventually settles its original spawn operation.
      tracked.agentRuntimeDaemonServiceSessionOpenAttestation = {
        request: { kind: 'create', sessionId: 'lazy-session', cwd: '/repo' }, providerSessionId: 'native',
      };
      sessionChanges.notifyChanged();
      await expect(operations.handlers.getV2({ operationId: 'lazy-start', waitForTerminal: true })).resolves.toMatchObject({
        kind: 'found', operation: { state: 'succeeded' },
      });
      await expect(conversation).resolves.toMatchObject({ sessionId: 'lazy-session' });
      await observed;
      expect(launches).toBe(1);
    } finally {
      releaseLaunch();
      operations.runner.cancel(scope, 'lazy-start');
      await firstOutcome;
      await conversation.catch(() => undefined);
    }
  });

  it.each(['open', 'cancel', 'interrupt', 'rejoin_open', 'rejoin_cancel', 'rejoin_interrupt', 'rejoin_miswired', 'rejoin_retention_refused', 'cancel_before_entry', 'interrupt_before_entry'] as const)('keeps cold Session creation under its original startup observation owner (%s)', async outcome => {
    installSessionCreationTransport();
    const observations: unknown[] = [];
    const scope = { accountId: 'account-1', machineId: 'machine-1' };
    const operations = createHostActionOperationRuntime({ machineId: scope.machineId, resolveAccountId: async () => scope.accountId,
      generateOperationId: () => 'original-start', supportsCoreCancellation: () => true });
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(101), pid: 101, startedBy: 'daemon', happySessionId: 'original-session',
      agentRuntimeDaemonServiceAuthorityFilePath: '/private/authority.json' };
    let launches = 0;
    // Only the native runner/process is substituted. It reports setup and
    // native-open through the actual operation and tracked-runner owners.
    const handler = createMachineSessionSpawnRpcHandler({ handlers: { spawnSession: async options => {
      launches++;
      spawnedSessionBirthMetadata.set('original-session', buildCommittedLaunchMetadata({ options, directory: '/repo', accountSettings: {} }));
      const operation = options.projectSetupOperation;
      if (!operation?.operationReview) throw new Error('Missing original startup custody');
      operation.operationOwnerUpdate.update({ domainRef: { kind: 'projectCommand', purpose: 'setup',
        serverId: 'server-1', machineId: scope.machineId, workspaceRefId: 'workspace', cwd: '/repo' } });
      const review = { kind: 'pendingApproval' as const, code: 'project_setup_consent_required' as const,
        reviewedEffectDigest: 'setup', reviewedEffect: { commands: [] } };
      let approved = false;
      do {
        await operation.operationReview.waitForResume(review, { review: async selected => {
          approved = selected?.reviewedEffectDigest === 'setup';
          return approved ? null : review;
        } });
        // Rejoining wakes setup to remeasure; it is not human consent.
      } while (outcome.startsWith('rejoin_') && !approved);
      // The native boundary cannot report committed birth before setup consent.
      tracked.agentRuntimeDaemonServiceSessionOpenAttestation = {
        request: { kind: 'create', sessionId: 'original-session', cwd: '/repo' }, providerSessionId: 'native',
      };
      return { type: 'success', sessionId: 'original-session', sessionCreationOutcome: {
        disposition: 'created', organizationPlacement: { folderId: null, tagIds: [] },
      } };
    }, stopSession: async () => { throw new Error('Setup review does not refuse a native child'); } },
      awaitAgentSessionOpen: input => awaitTrackedRunnerAgentSessionOpen({ subscribeChanges: listener => sessionChanges.subscribe(listener), getTrackedSessions: () => [tracked], ...input }) });
    let miswireObservation = false;
    const startup: WorkflowSessionStartup = input => runObservedWorkflowSessionStartup(input, { serverId: 'server-1', machineId: scope.machineId,
        observeExecution: operations.observeExecution, rpcContext: {},
        transport: operation => ({ spawn: (request, options) => handler(request, { ...options, localActionContext: operation }),
          resolveSpawnSessionByNonce: async () => { throw new Error('No replacement startup'); } }),
        observeOperation: async (target, options) => await operations.handlers.getV2({ operationId: miswireObservation ? 'foreign-operation' : target.operationId,
          ...(options.waitForTerminal ? { waitForTerminal: true } : {}),
          ...(options.includeSetupReview ? { includeSetupReview: true } : {}) }, options.signal ? { signal: options.signal } : undefined),
        cancelOperation: async target => operations.runner.cancel(scope, target.operationId), cleanupOnFailure: async () => {},
      });
    if (outcome === 'cancel_before_entry' || outcome === 'interrupt_before_entry') {
      const controller = new AbortController();
      controller.abort(outcome === 'interrupt_before_entry' ? new WorkflowRuntimeInterruption() : WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
      try {
        await expect(startup({ creationKey: 'already-stopped', request: { credentials: { token: 'token', encryption: null },
          directory: '/repo', machineId: scope.machineId, signal: controller.signal } })).rejects.toBeDefined();
        expect(operations.store.list(scope).items).toEqual([]);
        expect(launches).toBe(0);
      } finally { operations.runner.cancel(scope, 'original-start'); }
      return;
    }
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-1', machineAdmissionTransport: vi.fn(), sessionStartup: startup,
    });
    const controller = new AbortController();
    const request = { creationKey: 'workflow:run-1:inv-1',
      selection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        connectedServices: { v: 2, bindingsByServiceId: {} } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      onStartupObservation: async (value: unknown) => {
        // The coordinator ignores observation when its claim was interrupted
        // before commit; that must not cancel the admitted launch.
        if (outcome.startsWith('rejoin_') && !controller.signal.aborted) {
          controller.abort(new WorkflowRuntimeInterruption());
          return;
        }
        if (outcome === 'rejoin_retention_refused') throw new Error('retention_refused');
        observations.push(value);
      },
    } satisfies Parameters<typeof create>[0];
    const creating = create({ ...request, signal: controller.signal });
    const rejection = creating.catch(error => error);
    let resumed = creating;
    let resumedRejection = rejection;
    try {
      if (outcome.startsWith('rejoin_')) await expect.poll(() => launches).toBe(1);
      else await expect.poll(() => observations).toContainEqual(expect.objectContaining({ operationId: 'original-start',
        setupReview: expect.objectContaining({ code: 'project_setup_consent_required' }) }));
      expect(operations.store.list(scope).items).toHaveLength(1);
      expect(launches).toBe(1);
      if (outcome === 'interrupt') {
        controller.abort(new WorkflowRuntimeInterruption());
        await expect(rejection).resolves.toBeInstanceOf(WorkflowRuntimeInterruption);
        expect(operations.store.list(scope).items[0]?.state).toBe('running');
        resumed = create({ ...request, retainedStartupOperation: { key: 'startup', serverId: 'server-1',
          machineId: scope.machineId, operationId: 'original-start' } });
      }
      if (outcome.startsWith('rejoin_')) {
        controller.abort(new WorkflowRuntimeInterruption());
        await expect(rejection).resolves.toBeInstanceOf(WorkflowRuntimeInterruption);
        expect(operations.store.list(scope).items[0]?.state).toBe('running');
        observations.length = 0;
        miswireObservation = outcome === 'rejoin_miswired';
        const rejoining = new AbortController();
        // A claim interrupted before committing startup correspondence retries
        // the same key without a retained address, while launch stays admitted.
        resumed = create({ ...request, signal: rejoining.signal });
        resumedRejection = resumed.catch(error => error);
        if (miswireObservation) {
          await expect(resumedRejection).resolves.toMatchObject({ message: 'workflow_invocation_fact_conflict' });
          expect(observations).toEqual([]);
          return;
        }
        if (outcome === 'rejoin_retention_refused') {
          await expect(resumedRejection).resolves.toMatchObject({ message: 'retention_refused' });
          expect(observations).toEqual([]);
          expect(operations.store.list(scope).items[0]?.state).toBe('running');
          expect(launches).toBe(1);
          return;
        }
        await expect.poll(() => observations).toContainEqual(expect.objectContaining({ operationId: 'original-start',
          setupReview: expect.objectContaining({ code: 'project_setup_consent_required' }) }));
        expect(launches).toBe(1);
        if (outcome === 'rejoin_interrupt') {
          rejoining.abort(new WorkflowRuntimeInterruption());
          await expect(resumedRejection).resolves.toBeInstanceOf(WorkflowRuntimeInterruption);
          expect(operations.store.list(scope).items[0]?.state).toBe('running');
          return;
        }
        if (outcome === 'rejoin_cancel') {
          rejoining.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
          await expect(resumedRejection).resolves.toBeDefined();
          // Cancellation requests settle at the operation owner after the observer leaves.
          expect(await operations.handlers.getV2({ operationId: 'original-start', waitForTerminal: true }))
            .toMatchObject({ operation: { state: 'cancelled' } });
          return;
        }
      }
      if (outcome === 'cancel') {
        expect(operations.runner.cancel(scope, 'original-start')).toEqual({ kind: 'requested' });
        await expect(rejection).resolves.toMatchObject({ code: 'cancelled' });
        expect(await operations.runner.decideSetupReview(scope, 'original-start', { serverId: 'server-1', machineId: scope.machineId,
          workspaceId: 'workspace', rootPath: '/repo' }, 'setup', { reviewedEffectDigest: 'setup', skipForInvocation: false })).toBeNull();
      } else {
        await operations.runner.decideSetupReview(scope, 'original-start', { serverId: 'server-1', machineId: scope.machineId,
          workspaceId: 'workspace', rootPath: '/repo' }, 'setup', { reviewedEffectDigest: 'setup', skipForInvocation: false });
        await expect(resumed).resolves.toMatchObject({ sessionId: 'original-session', origin: { kind: 'run_step', runId: 'run-1' }, workDepth: 1 });
      }
      expect(launches).toBe(1);
    } finally { operations.runner.cancel(scope, 'original-start'); await rejection; await resumedRejection; }
  });

  it('recovers inputless creation before its Workflow fact through observation-only Session creation custody', async () => {
    const request = { selection: { agentTarget: { kind: 'agent' as const,
      identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: { v: 2 as const, bindingsByServiceId: {} } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-inputless:inv-inputless', observationOnly: true,
    };
    const launches = installSessionCreationTransport();
    const create = createProductionFreshWorkflowSessionConversation({ credentials: { token: 'token', encryption: null },
      serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: 'run-inputless',
      machineAdmissionTransport: async () => { throw new Error('Inputless rejoin cannot enqueue an input'); },
    });
    await create({ ...request, observationOnly: false });
    launches.length = 0;
    readiness.callMachineRpc.mockClear();
    await expect(create(request)).resolves.toMatchObject({ sessionId: 'new-session', origin: { kind: 'run_step', runId: 'run-inputless' }, workDepth: 1 });
    expect(launches).toEqual([]);
    expect(readiness.callMachineRpc.mock.calls.map(([call]) => ({ method: call.method, request: call.request })))
      .toEqual([]);
  });

  it.each([
    { incomingAt: 100, savedClear: false }, { incomingAt: 200, savedClear: false },
    { incomingAt: 300, savedClear: false }, { incomingAt: null, savedClear: false },
    { incomingAt: 100, savedClear: true }, { incomingAt: 200, savedClear: true },
    { incomingAt: 300, savedClear: true },
    // A cold computer: what comes back through the Home, however new, never changes the sealed step.
    { incomingAt: 100, savedClear: false, enrolled: true }, { incomingAt: 100, savedClear: true, enrolled: true },
  ])('resolves existing Session controls by predecessor timestamps (%j)', async ({ incomingAt, savedClear, enrolled = false }) => {
    const credentials = enrolled ? enrolledRunCredentials('run') : { token: 'token', encryption: null };
    const retained = incomingAt !== null && incomingAt < 200 && !enrolled;
    const admitted: unknown[] = [];
    const target = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const model = (modelId: string) => ({ agentTargetKey: 'agent:happier.agent.claude/claude', providerConnectionId: null, modelId });
    const existing = { sessionId: 'retained', machineId: 'machine-1', directory: '/repo', agentTarget: target,
      runtimeSnapshot: {
        permissionMode: { value: 'read-only' as const, updatedAt: 200 },
        modelSelection: { value: savedClear ? null : model('saved-model'), updatedAt: 200 },
        teamModelSelection: null,
      },
    };
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials, machineId: 'machine-1',
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('Existing target'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => existing,
      resolveExistingSessionConversation: async () => existing,
      sessionInput: { enqueue: async (request) => { admitted.push(request); return { status: 'accepted', localId: 'input' }; },
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: 'done' } }),
      },
    });
    const outcome = await execute({ runId: 'run',
      step: { kind: 'step', id: 'work', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      // A cold computer continues only Sessions its own Run started.
      execution: { conversation: enrolled ? { kind: 'from_step', producer: { blockId: 'first', scope: { kind: 'current' } } }
        : { kind: 'existing_session', sessionId: 'retained', machineId: 'machine-1' }, agentTarget: target,
        permissionMode: incomingAt === null ? null : 'default', permissionModeUpdatedAt: incomingAt ?? undefined,
        modelSelection: incomingAt === null ? null : { v: 1, ref: model('incoming-model'), updatedAt: incomingAt } },
      executionTarget: { kind: 'session' }, authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    });
    expect(outcome).toEqual({ kind: 'completed', result: 'done' });
    expect(admitted).toEqual([expect.objectContaining({ permissionMode: incomingAt === null ? null : retained ? 'read-only' : 'default',
      modelSelectionInput: expect.objectContaining({ modelId: incomingAt === null || (savedClear && retained)
        ? null : retained ? 'saved-model' : 'incoming-model' }),
      ...(incomingAt === null ? {} : { modelSelectionUpdatedAt: retained ? 200 : incomingAt }),
    })]);
  });

  it.each(['native', 'team-sidecar'] as const)('admits input with the newer Team model retained by the existing Session over %s', async authored => {
    const admitted: unknown[] = [];
    const credentials = { token: 'token', encryption: null };
    const retainedSessionId = 'c111111111111111111111111';
    const target = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const teamSelection = {
      v: 2 as const,
      updatedAt: 300,
      ref: {
        source: 'team_resource' as const,
        resourceId: 'team-resource',
        teamId: 'team-1',
        expectedResourceRevision: 4,
        deliveryMode: 'brokered' as const,
        agentTargetKey: 'agent:happier.agent.claude/claude',
        modelId: 'muse-spark-1.3-contributor',
      },
    };
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => url.endsWith(`/v2/sessions/${retainedSessionId}`)
      ? { status: 200, data: { session: createSessionRecordFixture({
        id: retainedSessionId, active: true, encryptionMode: 'plain',
        metadataLayoutVersion: 1, metadata: JSON.stringify({ v: 1 }), share: null,
        ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1({ v: 1,
          workspace: { machineId: 'machine-1', path: '/repo' },
          nativeSession: { runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } },
          runtime: { modelSelectionIntentV2: teamSelection },
        }),
      }) } } : read(url));
    const resolveConversation: Parameters<typeof createProductionWorkflowSessionStepExecutor>[0]['resolveExistingSessionConversation'] =
      params => resolveWorkflowSessionConversation({ ...params, credentials });
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials, machineId: 'machine-1',
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('Existing target'); },
      resolveSharedRunConversation: () => resolveConversation({ sessionId: retainedSessionId, machineId: 'machine-1' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: resolveConversation,
      sessionInput: { enqueue: async (request) => { admitted.push(request); return { status: 'accepted', localId: 'input' }; },
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: 'done' } }),
      },
    });
    const result = await execute({ runId: 'run',
      step: { kind: 'step', id: 'work', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'shared_run' }, agentTarget: target,
        permissionMode: 'default', permissionModeUpdatedAt: 200,
        ...(authored === 'native' ? { modelSelection: { v: 2 as const, updatedAt: 200, ref: {
          source: 'native', agentTargetKey: teamSelection.ref.agentTargetKey, modelId: 'authored-native-model',
        } } } : { modelSelection: null, teamCredentialBindings: [{
          v: 1, slot: { kind: 'provider_model' }, teamId: 'team-1', resourceId: 'team-resource',
          expectedResourceRevision: 3, deliveryMode: 'brokered',
          providerModelSelection: { agentTargetKey: teamSelection.ref.agentTargetKey, modelId: 'authored-team-model' },
        }] }) },
      executionTarget: { kind: 'session' }, authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    });
    expect(result).toEqual({ kind: 'completed', result: 'done' });
    expect(admitted).toEqual([expect.objectContaining({
      modelSelectionInput: teamSelection.ref,
      modelSelectionUpdatedAt: teamSelection.updatedAt,
    })]);
  });

  it('anchors an unmaterialized generation timeout to the exact host input across rejoin', async () => {
    const acceptedTimes: number[] = [];
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => { throw new Error('owned input cannot prepare'); },
      materializeConversation: async () => { throw new Error('owned input cannot materialize'); },

      sessionInput: { enqueue: async () => { throw new Error('owned input cannot enqueue'); },
        observe: async (params) => {
          expect(params.deadlineMs).toBeUndefined();
          expect(params.timeoutAfterInputMs).toBe(100);
          expect(params.onInputMaterialized).toBeTypeOf('function');
          await params.onInputMaterialized?.(123);
          return { ok: true, sessionId: 'session', localId: 'generated-input', result: { kind: 'final_text', text: 'done' } };
        },
      },
    });
    expect(await execute({ runId: 'run', step: { kind: 'step', id: 'draft', timeoutMs: 100,
      document: { text: 'Generate', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'draft', scope: [] },
        attempt: '1', logicalInvocationRecordId: 'logical', execution: { kind: 'session', sessionId: 'session', localInputId: 'generated-input' } },
      input: { text: 'Generate', references: [], attachments: [], values: [] }, execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } }, workspace: { machineId: 'machine', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => { throw new Error('owned input cannot admit'); },
      onInputAccepted: async (_execution, acceptedAtMs) => { if (acceptedAtMs !== undefined) acceptedTimes.push(acceptedAtMs); },
    })).toEqual({ kind: 'completed', result: 'done' });
    expect(acceptedTimes).toEqual([123]);
  });
  it('binds the portable origin choice to its frozen authorized Session and refuses replacement', async () => {
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('origin cannot be replaced'); },
      resolveSharedRunConversation: async () => { throw new Error('origin has no shared pointer'); },
      resolveProducerConversation: async () => { throw new Error('origin is not a producer reference'); },
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => sessionId === 'frozen-origin'
        ? { sessionId, machineId, directory: '/origin/cwd', agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } }
        : null,
    });
    const base = {
      runId: 'run-1', originSessionId: 'frozen-origin',
      invocation: { kind: 'happier.workflow-progress.v1' as const, blockKind: 'step' as const, invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1' },
      step: { kind: 'step' as const, id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' as const } },
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      executionTarget: { kind: 'session' as const },
      authorization: { admittedPermissionCeiling: 'default' as const, principal: { kind: 'host' as const } },
      onOriginInputOffered: async () => {},
    };
    await expect(conversations.prepare(base)).resolves.toMatchObject({ inputPath: 'origin_session', existing: {
      sessionId: 'frozen-origin', directory: '/origin/cwd', agentTarget: { identity: { localId: 'codex' } },
    } });
    await expect(conversations.prepare({ ...base, originSessionId: undefined })).rejects.toMatchObject({
      code: 'workflow_conversation_unavailable', details: { reason: 'origin_session_missing' } });
    await expect(conversations.prepare({ ...base, onOriginInputOffered: undefined })).rejects.toMatchObject({ code: 'workflow_origin_input_offer_unavailable' });
    await expect(conversations.prepare({ ...base, invocation: { ...base.invocation,
      recovery: { conversation: 'fresh_agent', input: { kind: 'original' } } } })).rejects.toMatchObject({ code: 'workflow_recovery_conversation_unsupported' });
  });

  it('enforces the same tool-free and approval-profile reuse compatibility for origin_session as existing_session', async () => {
    const target = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    let existingSession: WorkflowSessionConversation = {
      sessionId: 'frozen-origin', machineId: 'machine-1', directory: '/origin/cwd', agentTarget: target,
      runtimeSelection: { allowedTools: ['terminal'], unlistedTools: 'ask' },
    };
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('origin cannot be replaced'); },
      resolveSharedRunConversation: async () => null,
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => existingSession,
    });
    const decisionStep = {
      kind: 'step' as const, id: 'classify',
      document: { text: 'Classify input.', references: [], attachments: [] },
      input: [], result: { kind: 'text' as const }, decisionMode: { kind: 'yesno' as const },
    };
    const base = {
      runId: 'run-1', originSessionId: 'frozen-origin',
      invocation: { kind: 'happier.workflow-progress.v1' as const, blockKind: 'step' as const, invocationPath: { blockId: 'classify', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1' },
      step: decisionStep, tools: [] as const,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target },
      executionTarget: { kind: 'session' as const },
      authorization: { admittedPermissionCeiling: 'default' as const, principal: { kind: 'host' as const } },
      onOriginInputOffered: async () => {},
    };

    // Tool-bearing origin session is refused for a tool-free decision step (same as existing_session).
    await expect(conversations.prepare(base)).rejects.toMatchObject({
      code: 'workflow_conversation_unavailable',
      details: { code: 'workflow_conversation_unavailable', reason: 'allowedTools' },
    });

    // Compatible tool-free origin session is accepted and receives rendered decision instructions.
    existingSession = {
      ...existingSession,
      runtimeSelection: { allowedTools: [], unlistedTools: 'deny' },
    };
    await expect(conversations.prepare(base)).resolves.toMatchObject({
      inputPath: 'origin_session',
      existing: { sessionId: 'frozen-origin' },
    });

    const offeredText: string[] = [];
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', inputPath: 'origin_session',
        existing: { sessionId: 'frozen-origin', machineId: 'machine-1', directory: '/origin/cwd',
          runtimeSelection: { allowedTools: [], unlistedTools: 'deny' } } }),
      materializeConversation: async () => ({ sessionId: 'frozen-origin',
        machineAdmissionTransport: async () => { throw new Error('origin must not enqueue'); } }),
      sessionInput: {
        enqueue: async () => { throw new Error('origin must not enqueue'); },
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: '{"decision":"yes"}' } }),
      },
    });
    await expect(execute({
      ...base,
      invocationRecordId: 'inv-1',
      input: { text: 'Classify input.', references: [], attachments: [], values: [] },
      workspace: { machineId: 'machine-1', directory: '/origin/cwd', checkoutRootPath: '/origin/cwd' },
      beforeInputAdmission: async () => {},
      onOriginInputOffered: async (_value, text) => { offeredText.push(text); },
      onInputAccepted: async () => { throw new Error('offered input is not yet admitted by the host'); },
    })).resolves.toEqual({ kind: 'completed', result: '{"decision":"yes"}' });
    expect(offeredText[0]).toContain('"type":"boolean"');

    // Both an explicitly authored step and an explicit origin policy must match the retained Session.
    const profileStep = {
      kind: 'step' as const, id: 'external-delivery',
      document: { text: 'Read external input.', references: [], attachments: [] },
      input: [], result: { kind: 'text' as const },
    };
    const { tools: _ignoredTools, ...profileBase } = base;
    await expect(conversations.prepare({
      ...profileBase, step: profileStep,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target, approvalProfileId: 'builtin:external_restricted' },
    })).rejects.toMatchObject({
      code: 'workflow_conversation_unavailable',
      details: { code: 'workflow_conversation_unavailable', reason: 'approvalProfileId' },
    });
    await expect(conversations.prepare({
      ...profileBase, step: profileStep,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target },
      origin: { kind: 'direct', actionPolicy: { authority: 'present_user', approvalProfileId: 'builtin:external_restricted' } },
    })).rejects.toMatchObject({
      code: 'workflow_conversation_unavailable',
      details: { code: 'workflow_conversation_unavailable', reason: 'approvalProfileId' },
    });

    // A trigger's own choice belongs to the new work it starts. The Session it delivers into keeps its
    // profile, while a profile chosen on the step still has to match.
    const sessionProfile = existingSession;
    existingSession = { ...existingSession, runtimeSelection: { approvalProfileId: 'profile:session' } };
    const chosenOnTrigger = { kind: 'direct' as const, actionPolicy: { authority: 'account_automation' as const, approvalProfileId: 'profile:trigger', approvalProfileSource: 'trigger' as const } };
    await expect(conversations.prepare({
      ...profileBase, step: profileStep, origin: chosenOnTrigger,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target },
    })).resolves.toMatchObject({ inputPath: 'origin_session', existing: { sessionId: 'frozen-origin' } });
    await expect(conversations.prepare({
      ...profileBase, step: profileStep, origin: chosenOnTrigger,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target, approvalProfileId: 'profile:step' },
    })).rejects.toMatchObject({ details: { reason: 'approvalProfileId' } });
    existingSession = sessionProfile;

    // Compatible origin session carrying the requested approvalProfileId is accepted.
    existingSession = {
      ...existingSession,
      runtimeSelection: { approvalProfileId: 'builtin:external_restricted' },
    };
    await expect(conversations.prepare({
      ...profileBase, step: profileStep,
      execution: { conversation: { kind: 'origin_session' as const }, agentTarget: target, approvalProfileId: 'builtin:external_restricted' },
    })).resolves.toMatchObject({
      inputPath: 'origin_session',
      existing: { sessionId: 'frozen-origin' },
    });
  });

  it('FIX75 prepares a live configured origin without requiring inactive native resume identity', async () => {
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => url.includes('/v2/sessions/origin')
      ? { status: 200, data: { session: createSessionRecordFixture({ id: 'origin', active: true, encryptionMode: 'plain',
        machineId: 'machine-1', metadata: JSON.stringify({ machineId: 'machine-1', path: '/repo',
          runtimeDescriptorV1: { v: 1, agentId: 'custom-acp', agent: {} },
          acpConfiguredBackendV1: { v: 1, updatedAt: 1, backendId: 'configured-test', title: 'Configured Agent' },
        }) }) } } : read(url));
    readiness.callMachineRpc.mockClear();
    const conversations = createProductionWorkflowConversationOwner({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1',
      createFreshConversation: async () => { throw new Error('origin cannot be replaced'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo' }),
    });
    const params: Parameters<WorkflowStepExecutor>[0] = {
      runId: 'run-1', originSessionId: 'origin',
      step: { kind: 'step', id: 'continue', document: { text: 'Continue', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'continue', scope: [] },
        attempt: '0', logicalInvocationRecordId: 'logical-1' },
      input: { text: 'Continue', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'origin_session' } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {}, onOriginInputOffered: async () => {},
    };
    await expect(conversations.materialize(await conversations.prepare(params), params)).resolves.toMatchObject({ sessionId: 'origin' });
    expect(readiness.callMachineRpc).not.toHaveBeenCalled();
  });

  it('commits an origin input for pull delivery and observes its exact result without Session Pending', async () => {
    const accepted: unknown[] = [];
    const offeredText: string[] = [];
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      resolveRoleInstructions: () => 'Frozen workflow role',
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', inputPath: 'origin_session',
        existing: { sessionId: 'origin', machineId: 'machine-1', directory: '/repo' } }),
      materializeConversation: async () => ({ sessionId: 'origin',
        machineAdmissionTransport: async () => { throw new Error('origin must not enqueue'); } }),

      sessionInput: { enqueue: async () => { throw new Error('origin must not enqueue'); },
        observe: async ({ sessionId, localId }) => {
          expect(accepted).toEqual([{ kind: 'session', sessionId, localInputId: localId }]);
          return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'origin result' } };
        },
      },
    });
    await expect(execute({
      runId: 'run-1', invocationRecordId: 'inv-1', originSessionId: 'origin',
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: { conversation: { kind: 'origin_session' } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {},
      onOriginInputOffered: async (value, text) => { accepted.push(value); offeredText.push(text); },
      onInputAccepted: async () => { throw new Error('offered input is not yet admitted by the host'); },
    })).resolves.toEqual({ kind: 'completed', result: 'origin result' });
    expect(offeredText).toEqual(['Frozen workflow role\n\nwork']);
  });

  it.each(['withdrawn', 'dispatched'] as const)('settles an origin abort only through the input owner (%s)', async (answer) => {
    const controller = new AbortController();
    controller.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
    let exactTurnStops = 0;
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => { throw new Error('admitted input must not prepare'); },
      materializeConversation: async () => { throw new Error('admitted input must not materialize'); },

      originSessionInput: {
        withdraw: async () => answer,
        cancelDispatched: async () => { exactTurnStops += 1; },
      },
      sessionInput: { enqueue: async () => { throw new Error('admitted input must not enqueue'); },
        cancel: async () => { throw new Error('Session Pending cannot retire origin input'); },
        observe: async ({ signal }) => signal?.aborted ? { ok: false, code: 'cancelled' }
          : { ok: true, sessionId: 'origin', localId: 'exact-origin-input', result: { kind: 'final_text', text: 'settled dispatched turn' } },
      },
    });
    await expect(execute({
      runId: 'run-1', originSessionId: 'origin',
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1',
        execution: { kind: 'session', sessionId: 'origin', localInputId: 'exact-origin-input' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: { conversation: { kind: 'origin_session' } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, signal: controller.signal,
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    })).resolves.toEqual(answer === 'withdrawn'
      ? { kind: 'cancelled', code: 'workflow_origin_input_withdrawn' }
      : { kind: 'completed', result: 'settled dispatched turn' });
    expect(exactTurnStops).toBe(answer === 'dispatched' ? 1 : 0);
  });

  it('withdraws a paused origin offer through the queue owner while waiting for its host event', async () => {
    const withdrawals: unknown[] = [];
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => { throw new Error('rejoin does not prepare'); },
      materializeConversation: async () => { throw new Error('origin has no Pending'); },

      originSessionInput: { withdraw: async (input) => { withdrawals.push(input); return 'withdrawn'; }, cancelDispatched: async () => { throw new Error('Pause cannot stop a dispatched turn'); } },
      sessionInput: { enqueue: async () => { throw new Error('origin has no Pending'); },
        observe: async (params) => {
          await params.beforeInputObservation?.();
          return { ok: false, code: 'cancelled' };
        },
      },
    });
    await expect(execute({
      runId: 'run-1', originSessionId: 'origin', readOriginInputControl: async () => 'pause_requested',
      step: { kind: 'step', id: 'a', timeoutMs: 100, document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1',
        execution: { kind: 'session', sessionId: 'origin', localInputId: 'exact-origin-input' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: { conversation: { kind: 'origin_session' } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    })).resolves.toEqual({ kind: 'cancelled', code: 'workflow_origin_input_withdrawn' });
    expect(withdrawals).toEqual([{ sessionId: 'origin', localInputId: 'exact-origin-input' }]);
  });

  it.each([true, false])('settles a deleted origin as unavailable without starting a replacement (rejoin: %s)', async (rejoin) => {
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', machineAdmissionTransport: vi.fn(),
      createFreshConversation: async () => { throw new Error('origin cannot be replaced'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'origin', machineId: 'machine-1', directory: '/repo' }),
      sessionInput: { enqueue: async () => { throw new Error('admitted input cannot be replaced'); },
        observe: async () => ({ ok: false, code: 'session_not_found' }),
      },
    });
    await expect(execute({
      runId: 'run-1', originSessionId: 'origin',
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical-1',
        ...(rejoin ? { execution: { kind: 'session' as const, sessionId: 'origin', localInputId: 'exact-origin-input' } } : {}) },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: { conversation: { kind: 'origin_session' } }, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {}, onOriginInputOffered: async () => {},
    })).resolves.toMatchObject({ kind: 'failed', code: 'workflow_conversation_unavailable',
      reasonDetails: { reason: 'session_unavailable', expected: { kind: 'session', ids: ['origin'] } } });
  });

  it('keeps a passive Workflow continuation held by the person’s explicit Stop', async () => {
    const sessionId = 'origin';
    const machineId = 'machine-1';
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      const response = await read(url);
      if (!url.endsWith(`/v2/sessions/${sessionId}`)) return response;
      return { ...response, data: { session: { ...response.data.session, active: false, metadata: JSON.stringify({
        machineId, path: '/repo', sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'person-stop', requestedAtMs: 1 },
      }) } } };
    });
    const onOriginInputOffered = vi.fn();
    const machineAdmissionTransport = vi.fn();
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId, machineAdmissionTransport,
      createFreshConversation: async () => { throw new Error('origin cannot be replaced'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId, machineId, directory: '/repo' }),
    });
    await expect(execute({
      runId: 'run-1', originSessionId: sessionId,
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] },
        attempt: '0', logicalInvocationRecordId: 'logical-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: { conversation: { kind: 'origin_session' } },
      executionTarget: { kind: 'session' }, authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId, directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {}, onOriginInputOffered,
    })).resolves.toMatchObject({ kind: 'needs_attention', code: 'held_by_person', message: expect.any(String) });
    expect(onOriginInputOffered).not.toHaveBeenCalled();
    expect(machineAdmissionTransport).not.toHaveBeenCalled();
  });

  it('fences Session enqueue after asynchronous conversation preparation', async () => {
    const admissionClosed = new Error('pause_won');
    let closed = false;
    let sent = 0;
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),

      materializeConversation: async () => {
        closed = true;
        return { sessionId: 'session-1', machineAdmissionTransport: vi.fn() };
      },
      sessionInput: { enqueue: async () => { sent += 1; return { status: 'accepted', localId: 'exact' }; },
        observe: async () => ({ ok: true, sessionId: 'session-1', localId: 'exact', result: { kind: 'final_text', text: 'done' } }),
      },
    });
    await expect(execute({
      runId: 'run-1', step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => { if (closed) throw admissionClosed; }, onInputAccepted: async () => {},
    })).rejects.toBe(admissionClosed);
    expect(sent).toBe(0);
  });

  it('stops a late accepted Session identity even when its durable report fails', async () => {
    const controller = new AbortController();
    const stopped: string[] = [];
    const reportFailed = new Error('report_failed');
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),

      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue: async () => { controller.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON); return { status: 'accepted', localId: 'late-input' }; },
        observe: async () => { throw new Error('cannot observe through cancelled signal'); },
        cancel: async ({ sessionId, localId }) => { stopped.push(`${sessionId}:${localId}`); return { kind: 'turn_cancel_requested' }; },
      },
    });
    await expect(execute({
      runId: 'run-1', step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, signal: controller.signal,
      beforeInputAdmission: async () => {}, onInputAccepted: async () => { throw reportFailed; },
    })).rejects.toBe(reportFailed);
    expect(stopped).toEqual(['session-1:late-input']);
  });
  it('observes the exact admitted Session input before checking a new selection', async () => {
    const observed: string[] = [];
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => { throw new Error('selection must not run'); },
      materializeConversation: async () => { throw new Error('creation must not run'); },

      sessionInput: { enqueue: async () => { throw new Error('admitted input must not be sent again'); },
        observe: async ({ sessionId, localId }) => {
          observed.push(`${sessionId}:${localId}`);
          return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'exact result' } };
        },
      },
    });
    const params: Parameters<WorkflowStepExecutor>[0] = {
      runId: 'run-1',
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: {
        kind: 'happier.workflow-progress.v1', blockKind: 'step',
        invocationPath: { blockId: 'a', scope: [] }, attempt: '1', logicalInvocationRecordId: 'inv-1',
        execution: { kind: 'session', sessionId: 'exact-session', localInputId: 'exact-input' },
      },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'fresh' }, permissionMode: 'yolo' },
      executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    };
    await expect(execute(params)).resolves.toEqual({ kind: 'completed', result: 'exact result' });
    expect(observed).toEqual(['exact-session:exact-input']);
  });

  it.each([false, true])('keeps a Session without reply text in result-unavailable attention (rejoin=%s)', async (rejoin) => {
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),

      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue: async () => ({ status: 'accepted', localId: 'local-1' }),
        observe: async () => ({
          ok: true, sessionId: 'session-1', localId: 'local-1',
          result: { kind: 'terminal_no_result', reason: 'missing_final_assistant_text', usage: { inputTokens: 8 } },
        }),
      },
    });
    const invocation: Parameters<WorkflowStepExecutor>[0]['invocation'] = {
      kind: 'happier.workflow-progress.v1', blockKind: 'step',
      invocationPath: { blockId: 'a', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1',
      ...(rejoin ? { execution: { kind: 'session' as const, sessionId: 'session-1', localInputId: 'local-1' } } : {}),
    };
    await expect(execute({
      runId: 'run-1',
      step: { kind: 'step', id: 'a', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation, input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    })).resolves.toEqual({ kind: 'needs_attention', code: 'session_input_result_unavailable', usage: { inputTokens: 8 } });
  });

  it('fresh-agent recovery creates a replacement Session while same recovery retains the exact prior target', async () => {
    const workspace = { machineId: 'machine-1', directory: '/repo/dirty', checkoutRootPath: '/repo' };
    const created: string[] = [];
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1',
      createFreshConversation: async ({ workspace: target }) => {
        created.push(target.directory);
        return { sessionId: 'replacement', machineId: 'machine-1', directory: target.directory };
      },
      resolveSharedRunConversation: async () => null,
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: workspace.directory,
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } }),
    });
    const base = {
      runId: 'run-1', step: { result: { kind: 'text' } },
      execution: { conversation: { kind: 'fresh' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      recoveryPreviousExecution: { kind: 'session', sessionId: 'original', localInputId: 'old-input' },
      recoveryPreviousWorkspace: workspace,
      workspace,
    };
    const fresh = { ...base, invocation: { logicalInvocationRecordId: 'fresh', recovery: { conversation: 'fresh_agent' } } };
    const prepared = await conversations.prepare(fresh as never);
    await expect(conversations.materialize(prepared, fresh as never)).resolves.toMatchObject({ sessionId: 'replacement', directory: '/repo/dirty' });
    const same = { ...base, invocation: { logicalInvocationRecordId: 'same', recovery: { conversation: 'same_conversation' } } };
    await expect(conversations.materialize(await conversations.prepare(same as never), same as never)).resolves.toMatchObject({ sessionId: 'original', directory: '/repo/dirty' });
    expect(created).toEqual(['/repo/dirty']);
  });

  it('passes the selected scope and class to the shared pointer reader', async () => {
    let selectedScope: unknown;
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1', createFreshConversation: async () => { throw new Error('unexpected creation'); },
      resolveSharedRunConversation: async (params) => { selectedScope = params; return null; },
      resolveProducerConversation: async () => null, resolveExistingSessionConversation: async () => null,
    });
    const conversationBinding = { kind: 'shared', scopeOwnerKey: 'item-a', targetClass: 'session' } as const;
    await conversations.prepare({ ...conversationPreparation, conversationBinding });
    expect(selectedScope).toMatchObject({ conversationBinding });
  });

  it('checks the actual retained Session Agent before materialization, while an existing Session keeps its own Agent', async () => {
    const createFreshConversation = vi.fn();
    const conversations = createProductionWorkflowConversationOwner({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', createFreshConversation,
      resolveSharedRunConversation: async () => ({ sessionId: 'retained', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({
        sessionId, machineId, directory: '/repo',
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      }),
    });
    const params = {
      ...conversationPreparation,
      execution: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
    } satisfies Parameters<ProductionWorkflowConversationOwner['prepare']>[0];
    await expect(conversations.prepare(params)).rejects.toMatchObject({ code: 'workflow_conversation_unavailable',
      details: { reason: 'agentTarget', expected: { kind: 'agent', ids: ['happier.agent.claude/claude'] },
        observed: { kind: 'agent', ids: ['happier.agent.codex/codex'] } } });
    await expect(conversations.prepare({
      ...params,
      execution: { ...params.execution, conversation: { kind: 'existing_session', sessionId: 'retained', machineId: 'machine-1' } },
    })).resolves.toMatchObject({ existing: { sessionId: 'retained' } });
    expect(createFreshConversation).not.toHaveBeenCalled();
  });

  it('preserves an explicit automatic model and null permission intent at Session Pending admission', async () => {
    let accepted: unknown;
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      workDepth: 2,
      resolveRoleInstructions: () => 'Frozen reviewer instructions',
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),
      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),

      sessionInput: { enqueue: async (params) => { accepted = params; return { status: 'accepted', localId: 'new-input' }; },
        observe: async () => ({ ok: true, sessionId: 'session-1', localId: 'new-input', result: { kind: 'final_text', text: 'done' } }),
      },
    });
    await execute({
      runId: 'run-1', step: { result: { kind: 'text' } }, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { permissionMode: null, modelSelection: null },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    } as never);
    expect(accepted).toMatchObject({ permissionMode: null, modelSelectionInput: { modelId: null }, workDepth: 3,
      text: expect.stringContaining('Frozen reviewer instructions') });
  });

  it('retains the Session creation depth for shared and from-step continuations while external Session inputs use the frozen Run depth', async () => {
    const depths: number[] = [];
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', workDepth: 2,

      machineAdmissionTransport: vi.fn(),
      createFreshConversation: async () => { throw new Error('continuations must not create'); },
      resolveSharedRunConversation: async () => ({ sessionId: 'step-session', machineId: 'machine-1', directory: '/repo' }),
      resolveProducerConversation: async () => ({ sessionId: 'step-session', machineId: 'machine-1', directory: '/repo' }),
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({
        sessionId, machineId, directory: '/repo', origin: { kind: 'run_step' as const, runId: 'run-1' }, workDepth: 3,
      }),
      sessionInput: { enqueue: async ({ workDepth }) => {
          depths.push(workDepth!);
          return { status: 'accepted', localId: `input-${depths.length}` };
        },
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: 'done' } }),
      },
    });
    const base = {
      runId: 'run-1',
      step: { kind: 'step', id: 'work', document: { text: 'Implement', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical' },
      input: { text: 'Implement', references: [], attachments: [], values: [] },
      execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    } satisfies Parameters<WorkflowStepExecutor>[0];
    await execute({ ...base, execution: { conversation: { kind: 'shared_run' } } });
    await execute({ ...base, execution: { conversation: { kind: 'from_step', producer: { blockId: 'prior', scope: { kind: 'current' } } } } });
    await execute({ ...base, execution: { conversation: { kind: 'existing_session', sessionId: 'step-session', machineId: 'machine-1' } } });
    await execute({ ...base, recoveryPreviousExecution: { kind: 'session', sessionId: 'step-session', localInputId: 'prior-input' },
      recoveryPreviousWorkspace: base.workspace,
      invocation: { ...base.invocation, recovery: { conversation: 'same_conversation', input: { kind: 'original' } } } });
    expect(depths).toEqual([3, 3, 2, 3]);
  });

  it.each([
    { name: 'a blocked prompt is replaced', state: 'blocked', sent: 1 },
    { name: 'a prompt the Agent takes as Resume is pressed is followed', state: 'delivering', sent: 0 },
    { name: 'a prompt whose turn starts as Resume is pressed is followed', state: 'started', sent: 0 },
    { name: 'a changed instruction is sent although the Agent has the earlier one', state: 'started', sent: 1, changed: true },
  ] as const)('runs the work of a resumed step once: $name', async ({ state, sent, ...scenario }) => {
    // Home delivers a Session's queue in order; a blocked prompt holds up every later one.
    const queue: { localId: string; deliveryState: 'blocked' | 'delivering' | null }[] = state === 'started' ? []
      : [{ localId: 'earlier-input', deliveryState: state }];
    const ran: string[] = [];
    const followed: string[] = [];
    readiness.post.mockImplementation(async (url: string) => {
      if (!url.endsWith('/v2/sessions/step-session/pending/earlier-input/withdraw')) throw new Error(`Unexpected Home write: ${url}`);
      if (state !== 'blocked') return { status: 200, data: { ok: true, outcome: 'delivery_unknown' } };
      queue.shift();
      return { status: 200, data: { ok: true, outcome: 'removed' } };
    });
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => url.includes('/v2/sessions/step-session/pending')
      ? { status: 200, data: { pending: queue.map(row => ({ ...row, status: 'queued', messageRole: 'user' })) } } : await read(url));
    const enqueue = vi.fn(async () => {
      queue.push({ localId: 'resumed-input', deliveryState: null });
      return { status: 'accepted' as const, localId: 'resumed-input' };
    });
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', workDepth: 2,
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('must retain'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo',
        origin: { kind: 'run_step', runId: 'run-1' }, workDepth: 3 }),
      sessionInput: {
        enqueue,
        observe: async ({ sessionId, localId, deadlineMs, onInputMaterialized }) => {
          const waiting = queue.findIndex(row => row.localId === localId);
          if (waiting > 0 || queue[waiting]?.deliveryState === 'blocked') return { ok: true, sessionId, localId, result: { kind: 'pending' } };
          await onInputMaterialized?.(1);
          if (deadlineMs !== undefined) return { ok: true, sessionId, localId, result: { kind: 'pending' } };
          ran.push(localId);
          return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'done' } };
        },
      },
    });
    await expect(execute({
      runId: 'run-1',
      step: { kind: 'step', id: 'work', document: { text: 'Implement', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '1',
        logicalInvocationRecordId: 'logical', recovery: { conversation: 'same_conversation', input: 'changed' in scenario
          ? { kind: 'replacement', value: { document: { text: 'Implement', references: [], attachments: [] }, input: [] } }
          : { kind: 'original' } } },
      recoveryPreviousExecution: { kind: 'session', sessionId: 'step-session', localInputId: 'earlier-input' },
      recoveryPreviousWorkspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      input: { text: 'Implement', references: [], attachments: [], values: [] },
      execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async execution => {
        if (execution.kind === 'session') followed.push(execution.localInputId);
      },
    })).resolves.toEqual({ kind: 'completed', result: 'done' });
    expect(enqueue).toHaveBeenCalledTimes(sent);
    expect(ran).toEqual([sent ? 'resumed-input' : 'earlier-input']);
    expect(new Set(followed)).toEqual(new Set(ran));
  });

  it('retains owned Discussion model birth depth when recovering the same conversation', async () => {
    let admittedDepth: number | undefined;
    const ref = { discussionId: 'discussion-1', participantSlotId: 'workflow:run-1:logical' };
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', workDepth: 2,
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('must retain'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo',
        origin: { kind: 'discussion', discussionParticipant: ref }, workDepth: 4 }),
      sessionInput: { enqueue: async ({ workDepth }) => { admittedDepth = workDepth; return { status: 'accepted', localId: 'input-1' }; },
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: 'done' } }) },
    });
    await expect(execute({ runId: 'run-1',
      step: { kind: 'step', id: 'work', document: { text: 'Work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0',
        logicalInvocationRecordId: 'logical', recovery: { conversation: 'same_conversation', input: { kind: 'original' } } },
      recoveryPreviousExecution: { kind: 'session', sessionId: 'model-session', localInputId: 'previous-input' },
      recoveryPreviousWorkspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      origin: { kind: 'direct', discussion: { discussion: { serverId: 'server-1', discussionId: ref.discussionId }, messageId: 'question-1', throughSeq: 1 } },
      participant: { kind: 'model', launch: { executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
        directory: { kind: 'path', path: '/repo' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } },
      input: { text: 'Work', references: [], attachments: [], values: [] }, execution: {}, executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    })).resolves.toMatchObject({ kind: 'completed' });
    expect(admittedDepth).toBe(4);
  });

  it('titles freshly created step Sessions with the authored name or prompt and frozen ordinal (FIN M3)', async () => {
    // The real creator forwards the title to the process-launch boundary.
    const launches = installSessionCreationTransport();
    const createFreshConversation = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-1', machineAdmissionTransport: vi.fn(),
      discussionOrigin: { discussion: { serverId: 'server-1', discussionId: 'discussion-1' }, messageId: 'question-1', throughSeq: 1 },
    });
    const personallyRenamed = { sessionId: 'shared', machineId: 'machine-1', directory: '/repo', title: 'My own title',
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      runtimeSelection: { connectedServices: { v: 2 as const, bindingsByServiceId: {} } } };
    const conversations = createProductionWorkflowConversationOwner({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', createFreshConversation,
      resolveSharedRunConversation: async () => ({ sessionId: 'shared', machineId: 'machine-1', directory: '/repo',
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        runtimeSelection: { connectedServices: { v: 2, bindingsByServiceId: {} } } }),
      resolveProducerConversation: async () => ({ sessionId: 'shared', machineId: 'machine-1', directory: '/repo',
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        runtimeSelection: { connectedServices: { v: 2, bindingsByServiceId: {} } } }),
      resolveExistingSessionConversation: async () => personallyRenamed,
    });
    const base = {
      runId: 'run-1', stepOrdinal: '3',
      step: { kind: 'step', id: 'work', name: 'Implement', document: { text: 'A different prompt', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'logical' },
      input: { text: 'Implement', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'fresh' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: { v: 2, bindingsByServiceId: {} } },
      executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => {},
    } satisfies Parameters<WorkflowStepExecutor>[0];
    const fresh = base;
    await conversations.materialize(await conversations.prepare(fresh), fresh);
    expect(launches.at(-1)).toMatchObject({ initialTitle: '3 · Implement' });
    const scalarItem = { ...fresh, invocation: { ...fresh.invocation, logicalInvocationRecordId: 'logical-scalar' }, item: { value: 'parser.ts', index: 3, position: 4, count: 8 } };
    await conversations.materialize(await conversations.prepare(scalarItem), scalarItem);
    expect(launches.at(-1)).toMatchObject({ initialTitle: '3 · Implement · parser.ts' });
    const structuredItem = { ...fresh, invocation: { ...fresh.invocation, logicalInvocationRecordId: 'logical-structured' }, item: { value: { name: 'Not a label' }, index: 3, position: 4, count: 8 } };
    await conversations.materialize(await conversations.prepare(structuredItem), structuredItem);
    expect(launches.at(-1)).toMatchObject({ initialTitle: '3 · Implement · 4' });
    const { name: _name, ...unnamedStep } = fresh.step;
    const empty = { ...scalarItem, invocation: { ...fresh.invocation, logicalInvocationRecordId: 'logical-unnamed' }, step: unnamedStep };
    await conversations.materialize(await conversations.prepare(empty), empty);
    expect(launches.at(-1)).toMatchObject({ initialTitle: '3 · A different prompt · parser.ts' });
    const shared = { ...fresh, execution: { ...fresh.execution, conversation: { kind: 'shared_run' as const } } };
    expect(launches).toHaveLength(4);
    await conversations.materialize(await conversations.prepare(shared), shared);
    const fromStep = { ...fresh, execution: { ...fresh.execution,
      conversation: { kind: 'from_step' as const, producer: { blockId: 'prior', scope: { kind: 'current' as const } } } } };
    await conversations.materialize(await conversations.prepare(fromStep), fromStep);
    const existing = { ...fresh, execution: { ...fresh.execution,
      conversation: { kind: 'existing_session' as const, sessionId: 'shared', machineId: 'machine-1' } } };
    expect(await conversations.materialize(await conversations.prepare(existing), existing)).toBe(personallyRenamed);
    const retained = { ...fresh,
      recoveryPreviousExecution: { kind: 'session' as const, sessionId: 'shared', localInputId: 'prior-input' },
      recoveryPreviousWorkspace: fresh.workspace,
      invocation: { ...fresh.invocation, recovery: { conversation: 'same_conversation' as const, input: { kind: 'original' as const } } } };
    expect(await conversations.materialize(await conversations.prepare(retained), retained)).toBe(personallyRenamed);
    expect(personallyRenamed.title).toBe('My own title');
    expect(launches).toHaveLength(4);
  });





  it('preserves the provider failure message and owner-reported usage when the exact Session input fails', async () => {
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({
        kind: 'workflow_session_conversation', existing: null,
      }),

      materializeConversation: async () => ({
        sessionId: 'session-1', machineAdmissionTransport: vi.fn(),
      }),
      sessionInput: { enqueue: async () => ({ status: 'accepted', localId: 'local-1' }),
        observe: async () => ({
          ok: true, sessionId: 'session-1', localId: 'local-1',
          result: {
            kind: 'failed', message: 'provider failed',
            usage: { inputTokens: 8, outputTokens: 3, costUsd: 0.02 },
          },
        }),
      },
    } as Parameters<typeof createWorkflowSessionStepExecutor>[0]);

    await expect(execute({
      runId: 'run-1', step: {}, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({
      kind: 'failed', code: 'session_input_failed',
      message: 'provider failed',
      usage: { inputTokens: 8, outputTokens: 3, costUsd: 0.02 },
    });
  });

  it('preserves terminal cancellation and usage instead of replacing them with a stop acknowledgement', async () => {
    const cancel = vi.fn(async () => ({ kind: 'pending_retired' as const }));
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({
        kind: 'workflow_session_conversation', existing: null,
      }),

      materializeConversation: async () => ({
        sessionId: 'session-1', machineAdmissionTransport: vi.fn(),
      }),
      sessionInput: { enqueue: async () => ({ status: 'accepted', localId: 'local-1' }),
        observe: async () => ({
          ok: true, sessionId: 'session-1', localId: 'local-1',
          result: {
            kind: 'cancelled', message: 'provider cancelled',
            usage: { inputTokens: 8, outputTokens: 3, costUsd: 0.02 },
          },
        }),
        cancel,
      },
    } as Parameters<typeof createWorkflowSessionStepExecutor>[0]);

    await expect(execute({
      runId: 'run-1', step: {}, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({
      kind: 'cancelled', code: 'session_input_cancelled',
      usage: { inputTokens: 8, outputTokens: 3, costUsd: 0.02 },
    });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('admits the current Session path without a protocol capability read', async () => {
    const materializeConversation = vi.fn(async () => ({
      sessionId: 'session-1', machineAdmissionTransport: vi.fn(),
    }));
    const enqueue = vi.fn(async () => ({ status: 'accepted' as const, localId: 'local-1' }));
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: async () => ({
        kind: 'workflow_session_conversation',
        existing: null,
      }),

      materializeConversation,
      sessionInput: { enqueue,
        observe: async () => ({
          ok: true, sessionId: 'session-1', localId: 'local-1',
          result: { kind: 'final_text', text: 'done' },
        }),
      },
    } as Parameters<typeof createWorkflowSessionStepExecutor>[0]);

    await expect(execute({
      runId: 'run-1', stepOrdinal: '5', step: {}, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'completed', result: 'done' });
    expect(materializeConversation).toHaveBeenCalledOnce();
    expect(enqueue).toHaveBeenCalledOnce();
    // The step's visible number is stamped on its input's provenance at write time.
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ workflow: expect.objectContaining({ stepOrdinal: '5' }) }));
  });

  it('persists exact input correspondence after admission and before observation', async () => {
    const events: string[] = [];
    const enqueueWorkflowSessionInput = vi.fn();
    const observeWorkflowSessionInputResult = vi.fn();
    enqueueWorkflowSessionInput.mockResolvedValue({ status: 'accepted', localId: 'local-1' });
    observeWorkflowSessionInputResult.mockImplementation(async () => {
      events.push('observe');
      return { ok: true, sessionId: 'session-1', localId: 'local-1', result: { kind: 'final_text', text: 'done' } };
    });
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: async (params) => {
        expect(params.workspace).toEqual({ machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' });
        return { kind: 'workflow_session_conversation', existing: null };
      },
      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue: enqueueWorkflowSessionInput,
        observe: observeWorkflowSessionInputResult,
      },
    });
    await expect(execute({
      runId: 'run-1', step: { timeoutMs: 100 }, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async (value: Parameters<WorkflowStepExecutor>[0]['invocation']['execution']) => {
        events.push('commit');
        expect(value).toEqual({ kind: 'session', sessionId: 'session-1', localInputId: 'local-1' });
      },
    } as never)).resolves.toEqual({ kind: 'completed', result: 'done' });
    expect(events).toEqual(['commit', 'observe']);
  });

  it('reobserves durable Session correspondence without preparing or enqueueing a second input', async () => {
    const prepareConversation = vi.fn();
    const enqueue = vi.fn();
    const observe = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'session-1',
      localId: 'local-1',
      result: { kind: 'final_text' as const, text: 'rejoined' },
    }));
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation,
      materializeConversation: vi.fn(),
      sessionInput: { enqueue, observe },
    });
    await expect(execute({
      runId: 'run-1', step: {},
      invocation: {
        logicalInvocationRecordId: 'inv-1',
        execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' },
      },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'completed', result: 'rejoined' });
    expect(prepareConversation).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(observe).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-1', localId: 'local-1' }));
  });

  it('propagates the coordinator currentness signal to an in-flight Session observation without a default deadline', async () => {
    const controller = new AbortController();
    const observe = vi.fn(async (input: { signal?: AbortSignal; deadlineMs?: number }) => {
      expect(input.signal).toBe(controller.signal);
      expect(input).not.toHaveProperty('deadlineMs');
      controller.abort();
      return {
        ok: true as const,
        sessionId: 'session-1',
        localId: 'local-1',
        result: { kind: 'cancelled' as const, message: 'cancelled' },
      };
    });
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: vi.fn(),
      materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(), observe,
        cancel: async () => ({ kind: 'turn_cancel_requested' }),
      },
    });
    await expect(execute({
      runId: 'run-1', step: {}, signal: controller.signal,
      invocation: { logicalInvocationRecordId: 'inv-1', execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'cancelled', code: 'session_input_cancelled' });
  });

  it('preserves whole-Review cancellation when the admitted reviewer turn reports cancelled', async () => {
    const controller = new AbortController();
    const observe = vi.fn(async () => {
      controller.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
      return { ok: true as const, sessionId: 'session-1', localId: 'local-1',
        result: { kind: 'cancelled' as const, message: 'Reviewer stopped' } };
    });
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },
      prepareConversation: vi.fn(), materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(), observe },
    });
    await expect(execute({
      runId: 'run-1', step: {}, signal: controller.signal,
      invocation: { logicalInvocationRecordId: 'inv-1', execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' } },
      input: { text: 'Review', references: [], attachments: [], values: [
        ReviewPreparedRoundV1Schema.parse({ reviewRound: { reviewId: 'review-1', roundOrdinal: 1 } }),
        ReviewSessionInputV1Schema.parse({ kind: 'review_session.v1', reviewerId: 'step-1-reviewer-1' }),
      ] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'cancelled', code: 'session_input_cancelled' });
  });

  it('reports an aborted exact observation as cancellation rather than attention', async () => {
    const controller = new AbortController();
    controller.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: vi.fn(), materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(),
        observe: async () => ({ ok: false, code: 'cancelled' }),
        cancel: async () => ({ kind: 'pending_retired' }),
      },
    });
    await expect(execute({
      runId: 'run-1', step: {}, signal: controller.signal,
      invocation: { logicalInvocationRecordId: 'inv-1', execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'cancelled', code: 'session_input_pending_retired' });
  });

  it('refuses to reinterpret detached Run correspondence as Session correspondence', async () => {
    const prepareConversation = vi.fn();
    const observe = vi.fn();
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation,
      materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(), observe },
    });
    await expect(execute({
      runId: 'run-1', step: {},
      invocation: {
        logicalInvocationRecordId: 'inv-1',
        execution: { kind: 'detached_run', runId: 'execution-run-1', localInputId: 'local-1' },
      },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'failed', code: 'workflow_execution_target_mismatch' });
    expect(prepareConversation).not.toHaveBeenCalled();
    expect(observe).not.toHaveBeenCalled();
  });

  it('adds the canonical per-turn result instruction before exact Session admission', async () => {
    const enqueue = vi.fn(async () => ({ status: 'accepted' as const, localId: 'local-1' }));
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),
      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue,
        observe: async () => ({ ok: true, sessionId: 'session-1', localId: 'local-1', result: { kind: 'final_text', text: '"continue"' } }),
      },
    });
    await execute({
      runId: 'run-1', step: { result: { kind: 'decision', decisions: ['continue', 'stop'] } },
      invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'Judge', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('Return only one strict JSON string'),
    }));
  });

  it('refuses a step broader than the immutable admitted Run ceiling before Session mutation', async () => {
    const prepareConversation = vi.fn();
    const enqueue = vi.fn();
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, prepareConversation,

      materializeConversation: vi.fn(),
      sessionInput: { enqueue, observe: vi.fn(), cancel: vi.fn() },
    });
    await expect(execute({
      runId: 'run-1', step: {}, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { permissionMode: 'safe-yolo' },
      authorization: { admittedPermissionCeiling: 'read-only', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'failed', code: 'workflow_permission_escalation_denied' });
    expect(prepareConversation).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['session.input.committed_machine_binding', 'machine_access_withdrawn'],
    ['session.input.other', 'session_input_target_unavailable'],
  ] as const)('ends a step whose message the Home refused at %s with %s', async (phase, code) => {
    const failureCause = { phase, errorClass: 'HttpStatusError' as const, errorCode: 'access_removed', httpStatus: 403 };
    const execute = createWorkflowSessionStepExecutor({
      credentials: {} as never,
      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: { sessionId: 'session-1', machineId: 'machine-1', directory: '/repo' } }),
      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue: async () => ({ status: 'rejected', code: 'session_input_target_unavailable', failureCause }), observe: vi.fn(), cancel: vi.fn() },
    });
    await expect(execute({
      runId: 'run-1', step: {}, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'safe-yolo', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never)).resolves.toEqual({ kind: 'failed', code, failureCause });
  });

  it('leaves live Session permission revalidation with canonical input admission', async () => {
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
      if (url.endsWith('/v2/sessions/session-1')) return { status: 200, data: { session: createSessionRecordFixture({
        id: 'session-1', active: true, encryptionMode: 'plain', machineId: 'machine-1',
        metadata: JSON.stringify({ machineId: 'machine-1', path: '/repo', claudeSessionId: 'native-session',
          runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} },
          permissionMode: 'safe-yolo', permissionModeUpdatedAt: 100 }),
      }) } };
      return read(url);
    });
    const credentials = { token: 'token', encryption: null };
    const machineAdmissionTransport = vi.fn(async (_request: Parameters<Parameters<typeof createProductionWorkflowSessionStepExecutor>[0]['machineAdmissionTransport']>[0]) => ({
      status: 'rejected' as const,
      code: 'session_input_permission_ceiling_rejected' as const,
    }));
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials, machineId: 'machine-1', machineAdmissionTransport,
      createFreshConversation: createProductionFreshWorkflowSessionConversation({
        credentials, serverId: 'server-1', machineId: 'machine-1', workDepth: 0,
        originRunId: 'run-1', machineAdmissionTransport,
      }),
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'session-1', machineId: 'machine-1', directory: '/repo' }),
    });
    await expect(execute({
      runId: 'run-1',
      step: { kind: 'step', id: 'work', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { permissionMode: 'safe-yolo', conversation: { kind: 'existing_session', sessionId: 'session-1', machineId: 'machine-1' } },
      executionTarget: { kind: 'session' },
      authorization: {
        admittedPermissionCeiling: 'safe-yolo',
        principal: { kind: 'host' },
        sourceAuthority: {
          mediatorPluginId: 'happier.channels',
          sourceRef: 'channels:binding:binding-1',
          sourceRevisionOrEpoch: '4:7',
          remoteApprovalMaxScope: 'session',
        },
      },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    })).resolves.toEqual({
      kind: 'failed',
      code: 'session_input_permission_ceiling_rejected',
    });
    expect(machineAdmissionTransport).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'session-1', targetMachineId: 'machine-1',
      content: { t: 'plain', v: expect.objectContaining({
        meta: expect.objectContaining({ happierInputRequestV1: expect.objectContaining({
          permission: { requestedPermissionCeiling: 'safe-yolo' },
          sourceAuthority: {
            mediatorPluginId: 'happier.channels',
            sourceRef: 'channels:binding:binding-1',
            sourceRevisionOrEpoch: '4:7',
            remoteApprovalMaxScope: 'session',
          },
        }) }),
      }) },
    }), expect.anything());
  });

  it.each([
    { kind: 'fresh', retainedPermission: null },
    { kind: 'existing_session', retainedPermission: 'read-only' },
    { kind: 'existing_session', retainedPermission: null },
  ] as const)('preserves inherited permission at real Session input admission (%j)', async ({ kind, retainedPermission }) => {
    installSessionCreationTransport();
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => url.endsWith('/reply-capability')
      ? { status: 200, data: { v: 1, protocolVersions: [1] } } : read(url));
    const credentials = { token: 'token', encryption: null };
    const machineAdmissionTransport = vi.fn(async (_request: Parameters<Parameters<typeof createProductionWorkflowSessionStepExecutor>[0]['machineAdmissionTransport']>[0]) => ({
      status: 'rejected' as const, code: 'session_input_permission_ceiling_rejected' as const,
    }));
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials, machineId: 'machine-1', machineAdmissionTransport,
      createFreshConversation: createProductionFreshWorkflowSessionConversation({
        credentials, serverId: 'server-1', machineId: 'machine-1', workDepth: 0,
        originRunId: 'run-1', machineAdmissionTransport,
      }),
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId: 'session-1', machineId: 'machine-1', directory: '/repo',
        runtimeSnapshot: { permissionMode: retainedPermission ? { value: retainedPermission, updatedAt: 0 } : null,
          modelSelection: null, teamModelSelection: null },
      }),
    });
    await expect(execute({
      runId: 'run-1',
      step: { kind: 'step', id: 'work', document: { text: 'work', references: [], attachments: [] }, input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step', invocationPath: { blockId: 'work', scope: [] }, attempt: '0', logicalInvocationRecordId: 'inv-1' },
      input: { text: 'work', references: [], attachments: [], values: [] },
      execution: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        conversation: kind === 'fresh' ? { kind } : { kind, sessionId: 'session-1', machineId: 'machine-1' } },
      executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'safe-yolo', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    })).resolves.toEqual({ kind: 'failed', code: 'session_input_permission_ceiling_rejected' });
    const request = machineAdmissionTransport.mock.calls[0]?.[0];
    expect(request?.content).toMatchObject({ t: 'plain', v: { meta: { happierInputRequestV1: {
      permission: retainedPermission ? { requestedPermissionCeiling: retainedPermission } : {},
    } } } });
    if (request?.content.t !== 'plain') throw new Error('Expected plain Session input');
    const admission = readRecord(readRecord(request.content.v).meta).happierInputRequestV1;
    if (!retainedPermission) {
      expect(readRecord(admission).permission).not.toHaveProperty('requestedPermissionCeiling');
    }
  });

  it.each([
    { kind: 'turn_cancel_requested' as const },
    { kind: 'turn_cancel_refused' as const, status: 'notRunning' as const, code: 'notRunning' },
  ])('observes the exact accepted Session input after cancellation ($kind) and preserves its real terminal result', async (cancellation) => {
    const controller = new AbortController();
    const cancel = vi.fn(async () => cancellation);
    const observe = vi.fn(async (input: { signal?: AbortSignal }) => {
      if (!input.signal) return { ok: true as const, sessionId: 'session-1', localId: 'local-1',
        result: { kind: 'final_text' as const, text: 'finished before cancellation', usage: { inputTokens: 2, outputTokens: 3 } } };
      expect(input.signal).toBe(controller.signal);
      await new Promise<void>((resolve) => {
        input.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return { ok: false as const, code: 'cancelled' as const };
    });
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: vi.fn(), materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(), cancel,
        observe,
      },
    });
    const execution = execute({
      runId: 'run-1', step: {}, signal: controller.signal,
      invocation: { logicalInvocationRecordId: 'inv-1', execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never);
    await vi.waitFor(() => expect(observe).toHaveBeenCalledOnce());
    controller.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);

    await expect(execution).resolves.toEqual({ kind: 'completed', result: 'finished before cancellation', usage: { inputTokens: 2, outputTokens: 3 } });
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({
      credentials: { token: 'token', encryption: null },
      sessionId: 'session-1', localId: 'local-1',
    }));
  });

  it('leaves the accepted Session input running when the claim is interrupted without a cancellation reason', async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    const observe = vi.fn(async (input: { signal?: AbortSignal }) => {
      await new Promise<void>((resolve) => {
        input.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return { ok: false as const, code: 'cancelled' as const };
    });
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: vi.fn(), materializeConversation: vi.fn(),
      sessionInput: { enqueue: vi.fn(), cancel, observe },
    });
    const execution = execute({
      runId: 'run-1', step: {}, signal: controller.signal,
      invocation: { logicalInvocationRecordId: 'inv-1', execution: { kind: 'session', sessionId: 'session-1', localInputId: 'local-1' } },
      input: { text: 'work', references: [], attachments: [], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never);
    await vi.waitFor(() => expect(observe).toHaveBeenCalledOnce());
    // Daemon shutdown / lease loss: this attempt only stops observing.
    controller.abort();

    await expect(execution).rejects.toBeInstanceOf(WorkflowRuntimeInterruption);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('carries portable Composer attachments into canonical Session structured-input admission', async () => {
    const attachment = {
      v: 1 as const,
      instanceId: 'workflow-attachment-1',
      attachment: { pluginId: 'acme.review', localId: 'review-context' },
      key: 'review-42',
      value: { reviewId: 42 },
      presentation: { label: 'Review 42', typeLabel: 'Review' },
    };
    const enqueue = vi.fn(async () => ({ status: 'accepted' as const, localId: 'local-1' }));
    const execute = createWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null },

      prepareConversation: async () => ({ kind: 'workflow_session_conversation', existing: null }),
      materializeConversation: async () => ({ sessionId: 'session-1', machineAdmissionTransport: vi.fn() }),
      sessionInput: { enqueue,
        observe: async () => ({ ok: true, sessionId: 'session-1', localId: 'local-1', result: { kind: 'final_text', text: 'done' } }),
      },
    });
    await execute({
      runId: 'run-1', step: { result: { kind: 'text' } }, invocation: { logicalInvocationRecordId: 'inv-1' },
      input: { text: 'Review', references: [], attachments: [attachment], values: [] }, execution: {},
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    } as never);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ attachments: [attachment] }));
  });

  /** One Workflow step on a stopped Session; `reply` is what its Machine answers the reopen with. */
  async function resumeExistingSessionStep(reply: unknown) {
    const sessionId = 'existing-session';
    const machineId = 'machine-1';
    const credentials = { token: 'token', encryption: null };
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      const response = await read(url);
      return url.endsWith(`/v2/sessions/${sessionId}`)
        ? { ...response, data: { session: { ...response.data.session, active: false } } }
        : response;
    });
    readiness.callMachineRpc.mockImplementation(async ({ method }) => {
      if (method !== RPC_METHODS.SPAWN_HAPPY_SESSION) throw new Error('Unexpected RPC');
      return reply;
    });
    const execute = createProductionWorkflowSessionStepExecutor({ credentials, machineId,
      machineAdmissionTransport: vi.fn(), createFreshConversation: async () => { throw new Error('Existing Session required'); },
      resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => ({ sessionId, machineId, directory: '/repo/subdir' }) });
    return await execute({
      runId: 'typed-resume', invocationRecordId: 'typed-invocation',
      step: { kind: 'step', id: 'resume', inputMode: 'none', document: { text: '', references: [], attachments: [] },
        input: [], result: { kind: 'text' } },
      invocation: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
        invocationPath: { blockId: 'resume', scope: [] }, attempt: '0', logicalInvocationRecordId: 'typed-invocation' },
      input: { text: '', references: [], attachments: [], values: [] },
      execution: { conversation: { kind: 'existing_session', sessionId, machineId } },
      executionTarget: { kind: 'session' },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId, directory: '/repo/subdir', checkoutRootPath: '/repo' },
      beforeInputAdmission: async () => {}, onInputAccepted: async () => { throw new Error('No accepted input'); },
      onSessionReady: async () => { throw new Error('No ready Session'); },
    });
  }

  it.each([
    { errorCode: 'DAEMON_RPC_UNAVAILABLE', code: 'requester_session_custody_unavailable', phase: 'client_start' },
    { errorCode: 'SPAWN_FAILED', code: 'broker_unavailable', phase: 'authentication' },
    { errorCode: 'SPAWN_FAILED', code: 'team_credential_provider_selection_not_current', phase: 'authentication' },
  ] as const)('keeps $code when an existing Workflow Session cannot resume', async ({ errorCode, code, phase }) => {
    const result = await resumeExistingSessionStep({ type: 'error', errorCode, errorMessage: 'PRIVATE_NATIVE_PROSE',
      errorDetail: { kind: 'launch_error', code, message: 'PRIVATE_NATIVE_PROSE',
        ...(phase === 'authentication' ? { failureCause: { phase, failureReason: 'unknown', code,
          providerErrorCode: 'PRIVATE_NATIVE_PROSE' } } : {}) } });
    expect(result).toMatchObject({ kind: 'failed', code,
      runtimeIssueV1: { code, failureCause: { phase, code } } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_NATIVE_PROSE');
  });

  it('says that a person stopped the Session when the launch owner refuses the reopen for it', async () => {
    const message = 'Session is held after explicit Stop';
    await expect(resumeExistingSessionStep(projectSpawnValidationFailure('held_by_person', message)))
      .resolves.toMatchObject({ code: 'held_by_person', message });
  });

  it('keeps the sentence and cause of a typed refusal when an existing Workflow Session cannot resume', async () => {
    const refusal = refuseAgentActionWithoutRequesterSignInV1();
    await expect(resumeExistingSessionStep(refusal)).resolves.toMatchObject({ kind: 'failed', code: refusal.errorCode,
      message: refusal.error, failureCause: refusal.failureCause });
  });

  it('materializes shared, fresh, from-step, and existing conversations without a workflow-owned Session registry', async () => {
    const createFreshConversation = vi.fn(async () => ({ sessionId: 'new-session', machineId: 'machine-1', directory: '/repo/subdir' }));
    const resolveSharedRunConversation = vi.fn(async () => ({ sessionId: 'shared-session', machineId: 'machine-1', directory: '/repo/subdir' }));
    const resolveProducerConversation = vi.fn(async () => ({ sessionId: 'producer-session', machineId: 'machine-1', directory: '/repo/subdir' }));
    const execute = createProductionWorkflowSessionStepExecutor({
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1',

      machineAdmissionTransport: vi.fn(), createFreshConversation,
      resolveSharedRunConversation, resolveProducerConversation,
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId, directory: '/repo/subdir' }),
      sessionInput: { enqueue: async ({ sessionId }) => ({ status: 'accepted', localId: `local-${sessionId}` }),
        observe: async ({ sessionId, localId }) => ({ ok: true, sessionId, localId, result: { kind: 'final_text', text: sessionId } }),
      },
    });
    const base = {
      runId: 'run-1', step: { result: { kind: 'text' } }, invocation: { logicalInvocationRecordId: 'inv-1', invocationPath: { blockId: 'work', scope: [] } },
      input: { text: 'work', references: [], attachments: [], values: [] },
      authorization: { admittedPermissionCeiling: 'default', principal: { kind: 'host' } },
      workspace: { machineId: 'machine-1', directory: '/repo/subdir', checkoutRootPath: '/repo' }, beforeInputAdmission: async () => {}, onInputAccepted: vi.fn(),
    };
    await expect(execute({ ...base, execution: { conversation: { kind: 'shared_run' } } } as never)).resolves.toMatchObject({ result: 'shared-session' });
    await expect(execute({ ...base, invocation: { ...base.invocation, logicalInvocationRecordId: 'inv-2' }, execution: { conversation: { kind: 'fresh' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } } as never)).resolves.toMatchObject({ result: 'new-session' });
    await expect(execute({ ...base, invocation: { ...base.invocation, logicalInvocationRecordId: 'inv-3' }, execution: { conversation: { kind: 'from_step', producer: { blockId: 'prior', scope: { kind: 'current' } } } } } as never)).resolves.toMatchObject({ result: 'producer-session' });
    await expect(execute({ ...base, invocation: { ...base.invocation, logicalInvocationRecordId: 'inv-4' }, execution: { conversation: { kind: 'existing_session', sessionId: 'existing-session', machineId: 'machine-1' } } } as never)).resolves.toMatchObject({ result: 'existing-session' });
    expect(createFreshConversation).toHaveBeenCalledWith(expect.objectContaining({
      creationKey: 'workflow:run-1:inv-2',
      workspace: { machineId: 'machine-1', directory: '/repo/subdir', checkoutRootPath: '/repo' },
      selection: expect.objectContaining({
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      }),
    }));
  });

  it('compares retained Session workspace paths through the canonical cross-platform path owner', async () => {
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1',
      createFreshConversation: vi.fn(),
      resolveSharedRunConversation: async () => ({
        sessionId: 'shared-session',
        machineId: 'machine-1',
        directory: 'C:\\Users\\Alice\\repo\\packages\\app',
      }),
      resolveProducerConversation: vi.fn(),
      resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({ sessionId, machineId,
        directory: 'C:\\Users\\Alice\\repo\\packages\\app' }),
    });

    const prepare = { ...conversationPreparation, execution: { conversation: { kind: 'shared_run' } } } as const;
    const materialize = {
      ...prepare,
      input: { ...prepare.step.document, values: [] },
      beforeInputAdmission: async () => {},
      onInputAccepted: async () => {},
    };
    const prepared = await conversations.prepare(prepare);
    expect(prepared).toMatchObject({ existing: { sessionId: 'shared-session' } });
    await expect(conversations.materialize(prepared, {
      ...materialize,
      workspace: {
        machineId: 'machine-1',
        directory: 'c:/users/alice/repo/packages/app',
        checkoutRootPath: 'c:/users/alice/repo',
      },
    })).resolves.toMatchObject({ sessionId: 'shared-session' });

    const sibling = createProductionWorkflowConversationOwner({
      machineId: 'machine-1', createFreshConversation: vi.fn(),
      resolveSharedRunConversation: async () => ({
        sessionId: 'shared-session', machineId: 'machine-1',
        directory: 'C:\\Users\\Alice2\\repo\\packages\\app',
      }),
      resolveProducerConversation: vi.fn(), resolveExistingSessionConversation: async ({ sessionId, machineId }) => ({
        sessionId, machineId, directory: 'C:\\Users\\Alice2\\repo\\packages\\app',
      }),
    });
    const siblingPrepared = await sibling.prepare(prepare);
    await expect(sibling.materialize(siblingPrepared, {
      ...materialize,
      workspace: {
        machineId: 'machine-1', directory: 'c:/users/alice/repo/packages/app',
        checkoutRootPath: 'c:/users/alice/repo',
      },
    })).rejects.toMatchObject({ code: 'conversation_workspace_mismatch', details: { reason: 'workspace_mismatch' } });
  });

  it('rejects an existing Session with a new worktree during conversation preflight', async () => {
    const resolveExistingSessionConversation = vi.fn();
    const conversations = createProductionWorkflowConversationOwner({
      machineId: 'machine-1', createFreshConversation: vi.fn(),
      resolveSharedRunConversation: vi.fn(), resolveProducerConversation: vi.fn(),
      resolveExistingSessionConversation,
    });

    await expect(conversations.prepare({
      runId: 'run-1', invocation: { logicalInvocationRecordId: 'inv-1' },
      execution: {
        conversation: { kind: 'existing_session', sessionId: 'session-1', machineId: 'machine-1' },
        workspace: { kind: 'new_worktree', source: { kind: 'original' } },
      },
    } as never)).rejects.toMatchObject({ code: 'conversation_workspace_mismatch', details: { reason: 'workspace_mismatch',
      expected: { kind: 'object', ids: ['new_worktree'] } } });
    expect(resolveExistingSessionConversation).not.toHaveBeenCalled();
  });

  it.each([
    { miswired: false, pending: false, teamModel: false },
    { miswired: false, pending: true, teamModel: false },
    { miswired: true, pending: false, teamModel: false },
    { miswired: false, pending: false, teamModel: true },
  ])('spawns a literal-engine Workflow leaf on its origin Session non-default Connected profile (miswired=$miswired, pending=$pending, teamModel=$teamModel)', async ({ miswired, pending, teamModel }) => {
    const launches = installSessionCreationTransport();
    const originSessionId = 'c111111111111111111111111';
    const credentials = { token: 'token', encryption: null };
    installWorkflowRoleAccount(credentials);
    const agentTarget = { kind: 'agent' as const,
      identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    const connectedServices = { v: 2 as const, bindingsByServiceId: {
      'happier.agent.codex/openai-codex': { source: 'connected' as const, selection: 'profile' as const, profileId: 'origin-non-default' },
    } };
    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => new URL(url).pathname === PROMPT_LIBRARY_ROWS_ROUTE_V1
      ? workflowRoleOverridesResponse() : url.includes('/v1/artifacts')
      ? { status: 200, data: artifactKindListResponse([]) } : url.endsWith(`/v2/sessions/${originSessionId}`)
      ? { status: 200, data: { session: createSessionRecordFixture({ id: originSessionId, active: !pending, encryptionMode: 'plain', workDepth: 0,
        metadataLayoutVersion: 1, metadata: JSON.stringify({ v: 1 }), share: null,
        ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1({ v: 1,
          workspace: { machineId: 'machine-1', path: '/repo' },
          nativeSession: { runtimeDescriptorV1: { v: 1, agentId: 'codex', agent: {} } },
          connectedServices: { connectedServices },
          ...(pending ? { runtime: {
            modelSelectionIntentV1: { v: 1, selection: { agentTargetKey: 'agent:happier.agent.codex/codex',
              providerConnectionId: null, modelId: 'origin-pending-model' }, updatedAt: 2 },
            sessionModelsV1: { v: 1, agentId: 'codex', updatedAt: 1, currentModelId: 'origin-applied-model', availableModels: [],
              activeSelectionV1: createSessionActiveModelSelection({ selection: { agentTargetKey: 'agent:happier.agent.codex/codex',
                providerConnectionId: null, modelId: 'origin-applied-model' }, source: 'runtime_readback',
                runner: { pid: 1, processStartTimeMs: 1 }, teamCredentialModel: null }) ?? undefined },
          } } : {}),
        }),
      }) } } : read(url));
    const origin = await resolveWorkflowSessionConversation({ credentials, sessionId: originSessionId, machineId: 'machine-1' });
    expect(origin).not.toBeNull();
    if (!origin) throw new Error('Origin Session unavailable');
    const modelSelection = { v: 1 as const, updatedAt: 1, ref: {
      agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-6-luna',
    } };
    const teamBinding = { v: 1 as const, slot: { kind: 'provider_model' as const }, teamId: 'team-a', resourceId: 'resource-a',
      expectedResourceRevision: 2, deliveryMode: 'brokered' as const,
      providerModelSelection: { agentTargetKey: modelSelection.ref.agentTargetKey, modelId: modelSelection.ref.modelId } };
    const definition = { version: 1 as const, defaults: { agentTarget,
      ...(teamModel ? { modelSelection: null, teamCredentialBindings: [teamBinding] } : { modelSelection }),
      sessionConfigOptionOverrides: { v: 1 as const, updatedAt: 0, overrides: { reasoning_effort: { value: 'low', updatedAt: 0 } } } },
      blocks: [{ kind: 'step' as const, id: 'work', document: { text: 'Reply READY.', references: [], attachments: [] } }] };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition,
      context: { source: { kind: 'inline' }, inputs: {}, machineId: 'machine-1', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } },
        origin: { kind: 'direct', originSessionId }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, roleSelection: projectWorkflowConversationRoleSelection(origin, miswired ? 'other-machine' : origin.machineId),
      effects: { resolveTargetAvailability: async () => true } });
    expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
    if (!accepted.ok) throw new Error(accepted.error.code);
    const leaf = accepted.snapshot.materializedLeaves[0]!;
    expect(leaf.selection.connectedServices).toEqual(miswired || teamModel ? undefined : connectedServices);
    if (miswired) return;
    const create = createProductionFreshWorkflowSessionConversation({ credentials,
      serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: 'run-1', originSessionId, startedByOriginAgent: teamModel,
      machineAdmissionTransport: vi.fn() });
    await expect(create({ selection: resolveWorkflowAcceptedStepSelectionV1(leaf).selection,
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-1:connected-leaf' })).resolves.toMatchObject({ sessionId: 'new-session' });
    // Only a Run that the Session's own Agent started may wake that Session.
    expect(launches[0]?.manager).toEqual({ sessionId: originSessionId, ...(teamModel ? {} : { policy: { preset: 'quiet' } }) });
    expect(launches).toMatchObject([{ originSessionId,
      ...(teamModel ? { teamCredentialBindings: [teamBinding] } : { modelSelection, connectedServices }),
      sessionConfigOptionOverrides: { overrides: { reasoning_effort: { value: 'low' } } } }]);
    const snapshot = readSessionRolesV1(spawnedSessionBirthMetadata.get('new-session'));
    expect(snapshot?.inheritedFrom).toBe(originSessionId);
    expect(snapshot?.sessionRoles.builder.engine).toEqual({ agentTargetKey: modelSelection.ref.agentTargetKey,
      modelId: modelSelection.ref.modelId });
    expect(snapshot?.sessionRoles.reviewer.engine).toEqual(snapshot?.sessionRoles.builder.engine);
    if (teamModel) {
      expect(launches[0]?.sessionCreationCorrespondence?.recipe.modelSelection).toMatchObject({ v: 2,
        ref: { source: 'team_resource', resourceId: teamBinding.resourceId, modelId: modelSelection.ref.modelId } });
    }
    expect(Object.values(snapshot?.sessionRoles ?? {}).map(role => role.engine?.modelId))
      .not.toContain('origin-pending-model');
    expect(Object.values(snapshot?.sessionRoles ?? {}).map(role => role.engine?.modelId))
      .not.toContain('origin-applied-model');
  });

  it('reads guest-requester settings with invocation publication, forwarded signal, and single-RTT overlap without mutating custodian snapshot', async () => {
    const originSessionId = 'c222222222222222222222222';
    const custodianCredentials = { token: 'custodian-token', encryption: null };
    const guestCredentials = { token: 'guest-token', encryption: null };
    const custodianScopeKey = resolveAccountSettingsScopeKey(custodianCredentials);
    resetActiveAccountSettingsSnapshotForTests();
    bootstrapAccountSettingsModule.resetInMemoryAccountSettingsContextForTests();
    setActiveAccountSettingsSnapshot({
      scopeKey: custodianScopeKey,
      source: 'network',
      settings: accountSettingsParse({}),
      rawSettings: { custodianMarker: true },
      settingsVersion: 7,
      settingsSecretsReadKeys: [],
      loadedAtMs: Date.now(),
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] },
    });
    const custodianSnapshotBefore = getActiveAccountSettingsSnapshot();
    const bootstrapSpy = vi.spyOn(bootstrapAccountSettingsModule, 'bootstrapAccountSettingsContext');
    onTestFinished(() => {
      bootstrapSpy.mockRestore();
      resetActiveAccountSettingsSnapshotForTests();
      bootstrapAccountSettingsModule.resetInMemoryAccountSettingsContextForTests();
    });

    const controller = new AbortController();
    let sessionFetchInFlight = false;
    let settingsOverlappedSessionFetch = false;
    let releaseSessionFetch!: () => void;
    const sessionGate = new Promise<void>(resolve => { releaseSessionFetch = resolve; });
    const observedSettingsRequestHeaders: Array<string | undefined> = [];
    const observedSettingsSignals: Array<AbortSignal | undefined> = [];

    const read = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string, config?: { headers?: Record<string, string>; signal?: AbortSignal }) => {
      const path = new URL(url).pathname;
      if (path === `/v2/sessions/${originSessionId}`) {
        sessionFetchInFlight = true;
        // Release after a short turn even if settings did not overlap so RED fails cleanly instead of hanging.
        const fallbackRelease = setTimeout(() => releaseSessionFetch(), 50);
        try {
          await sessionGate;
        } finally {
          clearTimeout(fallbackRelease);
          sessionFetchInFlight = false;
        }
        return {
          status: 200,
          data: {
            session: createSessionRecordFixture({
              id: originSessionId,
              active: true,
              encryptionMode: 'plain',
              workDepth: 0,
              metadataLayoutVersion: 1,
              metadata: JSON.stringify({ v: 1 }),
              share: null,
              ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1({
                v: 1,
                workspace: { machineId: 'machine-1', path: '/repo' },
                nativeSession: { runtimeDescriptorV1: { v: 1, agentId: 'codex', agent: {} } },
              }),
            }),
          },
        };
      }
      if (path === '/v2/account/settings') {
        if (sessionFetchInFlight) {
          settingsOverlappedSessionFetch = true;
          releaseSessionFetch();
        }
        observedSettingsRequestHeaders.push(config?.headers?.Authorization);
        observedSettingsSignals.push(config?.signal);
        return { status: 200, data: { version: 3, content: { t: 'plain', v: {} } } };
      }
      if (path === PROMPT_LIBRARY_ROWS_ROUTE_V1) {
        expect(config?.headers?.Authorization).toBe(`Bearer ${guestCredentials.token}`);
        return {
          status: 200,
          data: {
            status: 'listed',
            rows: [{ key: 'role-overrides', revision: 1, content: { t: 'plain', v: { key: 'role-overrides', value: { v: 1, overrides: {} } } } }],
          },
        };
      }
      if (path === '/v1/artifacts') {
        expect(config?.headers?.Authorization).toBe(`Bearer ${guestCredentials.token}`);
        return { status: 200, data: artifactKindListResponse([]) };
      }
      return read(url, config);
    });

    const spawnedRequests: Array<Parameters<NonNullable<Parameters<typeof createProductionFreshWorkflowSessionConversation>[0]['sessionStartup']>>[0]['request']> = [];
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: guestCredentials,
      serverId: 'server-1',
      machineId: 'machine-1',
      workDepth: 0,
      originRunId: 'run-guest-1',
      originSessionId,
      machineAdmissionTransport: vi.fn(),
      sessionStartup: async (input) => {
        spawnedRequests.push(input.request);
        return { sessionId: 'new-session' };
      },
    });
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
    await expect(create({
      selection: {
        agentTarget,
        modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-6-luna' } },
      },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-guest-1:step-1',
      signal: controller.signal,
    })).resolves.toMatchObject({ sessionId: 'new-session' });

    expect(spawnedRequests).toHaveLength(1);
    expect(spawnedRequests[0]?.credentials).toBe(guestCredentials);
    expect(spawnedRequests[0]?.initialSessionRolesV1?.inheritedFrom).toBe(originSessionId);
    expect(bootstrapSpy).toHaveBeenCalledTimes(1);
    expect(bootstrapSpy).toHaveBeenCalledWith(expect.objectContaining({
      credentials: guestCredentials,
      mode: 'blocking',
      publication: 'invocation',
      signal: controller.signal,
    }));
    expect(settingsOverlappedSessionFetch).toBe(true);
    expect(observedSettingsRequestHeaders.length).toBeGreaterThanOrEqual(1);
    expect(observedSettingsRequestHeaders.every(header => header === `Bearer ${guestCredentials.token}`)).toBe(true);
    expect(observedSettingsSignals[0]).toBeInstanceOf(AbortSignal);
    expect(getActiveAccountSettingsSnapshot()).toBe(custodianSnapshotBefore);
    expect(getActiveAccountSettingsSnapshot()?.scopeKey).toBe(custodianScopeKey);
    expect(getActiveAccountSettingsSnapshot()?.settingsVersion).toBe(7);
  });

  it.each(['profile:step', null] as const)('refuses a selected approval reference without canonical startup admission: %s', async approvalProfileId => {
    const launches = installSessionCreationTransport();
    const create = createUnadmittedFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null },
      serverId: 'server-1',
      machineId: 'machine-1',
      workDepth: 2,
      originRunId: 'run-1',
      machineAdmissionTransport: vi.fn(),
    });
    const agentTarget = {
      kind: 'agent' as const,
      identity: { pluginId: 'happier.agent.claude', localId: 'claude' },
    };
    await expect(create({
      selection: {
        agentTarget,
        approvalProfileId,
        connectedServices: { v: 2, bindingsByServiceId: {} },
        permissionMode: 'read_only',
        allowedTools: ['mcp__wilson-brief__*'],
        unlistedTools: 'deny',
        sessionConfigOptionOverrides: { v: 1, updatedAt: 1, overrides: {} },
      },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-1:inv-1',
    })).rejects.toMatchObject({ code: 'approval_context_unavailable' });
    expect(launches).toEqual([]);
  });

  it.each([
    [undefined, true, undefined],
    [undefined, false, undefined],
    [undefined, undefined, undefined],
    [{ mode: 'integrated' }, true, undefined],
    [{ mode: 'windows_terminal' }, undefined, 'windows_terminal'],
    [{ mode: 'windows_terminal', windows: { launchMode: 'console' } }, undefined, 'console'],
    [{ mode: 'windows_terminal', windows: { console: 'visible' } }, undefined, 'console'],
    [{ mode: 'plain' }, undefined, 'hidden'],
  ] as const)('preserves ordinary launch preparation and frozen Workflow selections (terminal=%j, memory=%s)', async (terminal, memoryEnabled, expectedWindowsLaunchMode) => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    const launch = SessionSpawnNewInputV2Schema.parse({
      creationKey: 'ordinary-preparation-parity',
      executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path', path: '/repo' },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      modelSelection: { v: 1, updatedAt: 7, ref: { agentTargetKey: 'agent:happier.agent.claude/claude',
        providerConnectionId: null, modelId: 'frozen-model' } },
      permissionMode: 'read-only', connectedServices: { v: 2, bindingsByServiceId: {} },
      ...(terminal ? { terminal } : {}),
      ...(memoryEnabled === undefined ? {} : { memoryEnabled }),
    });
    const { executor } = createCliActionExecutorHarness({ token: credentials.token, credentials, sessionId: '', mode: 'plain', ctx: null,
      serverId: 'server-1', serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      // Replace only exact-Machine IPC; both paths run the real target and birth owners.
      sessionSpawnDirectTargetTransport: { machineId: 'machine-1',
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
        prepare: (request, options) => prepareSessionCreationTarget({ request, signal: options?.signal }),
        spawnedSession: { spawn: async (request) => readiness.callMachineRpc({ method: RPC_METHODS.SPAWN_HAPPY_SESSION, request }),
          resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) },
      },
      machineActionDirectTargetTransport: { machineId: 'machine-1', invoke: async (method, request, options) => {
        if (method === RPC_METHODS.DAEMON_SESSION_CREATION_PREPARE
          || method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) {
          return await prepareSessionCreationTarget({ request: SessionCreationTargetPreparationRequestV1Schema.parse(request),
            signal: options?.signal });
        }
        return await readiness.callMachineRpc({ method, request });
      } },
    });
    const ordinaryExecution = await executor.execute('session.spawn_new', launch, {
      surface: 'cli', authority: 'present_user', serverId: 'server-1', actionCaller: { kind: 'host' },
    });
    expect(ordinaryExecution, JSON.stringify(ordinaryExecution)).toMatchObject({ ok: true });
    const ordinaryResult = ordinaryExecution.ok ? ordinaryExecution.result : null;
    expect(ordinaryResult, JSON.stringify(ordinaryResult)).toMatchObject({ type: 'success', sessionId: 'new-session' });
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1',
      machineId: 'machine-1', workDepth: 0, originRunId: 'preparation-parity', machineAdmissionTransport: vi.fn() });
    await expect(create({ launch, selection: { agentTarget: launch.agentTarget,
      modelSelection: { v: 1, updatedAt: 7, ref: { agentTargetKey: 'agent:happier.agent.claude/claude',
        providerConnectionId: null, modelId: 'later-mutable-model' } } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:preparation-parity:step',
    })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(launches).toHaveLength(2);
    const [ordinary, workflow] = launches;
    expect(workflow).toMatchObject({ directory: ordinary!.directory,
      modelSelection: ordinary!.modelSelection, permissionMode: ordinary!.permissionMode });
    expect(workflow!.modelSelection?.ref.modelId).toBe('frozen-model');
    if (expectedWindowsLaunchMode !== undefined) {
      for (const [source, launched] of [['ordinary', ordinary!], ['Workflow', workflow!]] as const) {
        expect.soft(resolveWindowsRemoteSessionLaunchMode({ platform: 'win32', env: {},
          requested: launched.windowsRemoteSessionLaunchMode ?? launched.windowsRemoteSessionConsole,
        }), source).toBe(expectedWindowsLaunchMode);
      }
    }
    if (terminal?.mode === 'integrated' || terminal?.mode === 'plain') {
      for (const launched of launches) {
        expect(resolveTerminalRequestFromSpawnOptions({ happyHomeDir: '/happier', terminal: launched.terminal,
          environmentVariables: { TMUX_SESSION_NAME: 'profile-terminal' } })).toEqual({ requested: 'plain' });
      }
    }
    expect(workflow!.sessionCreationCorrespondence!.recipe)
      .toEqual(ordinary!.sessionCreationCorrespondence!.recipe);
  });

  it.each([false, true])('preserves the model recipe and applies the accepted read-only step restriction (%s)', async restricted => {
    const launches = installSessionCreationTransport();
    installWorkflowLaunchProfileAccount({ token: 'token', encryption: null }, LaunchProfileV2Schema.parse({
      v: SESSION_PRESET_BODY_VERSION, id: 'chosen-profile', name: 'Chosen Profile', createdAt: 1, updatedAt: 1,
    }));
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-model', machineAdmissionTransport: vi.fn(),
    });
    const agentTarget = { kind: 'agent' as const,
      identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const modelSelection = { v: 1 as const, updatedAt: 12, ref: {
      agentTargetKey: 'agent:happier.agent.claude/claude', providerConnectionId: null, modelId: 'chosen-model',
    } };
    const launch = {
      executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path' as const, path: '/review' }, agentTarget, modelSelection,
      profileId: 'chosen-profile', permissionMode: 'default' as const, agentModeId: 'plan',
      configuration: { mode: { value: 'plan', updatedAtMs: 9 }, model: { value: 'chosen-model', updatedAtMs: 12 },
        permissionIntent: { value: 'default' as const, updatedAtMs: 10 }, workspaceWrites: 'deny' as const,
        options: { reasoning_effort: { value: 'high', updatedAtMs: 11 } } },
      connectedServices: { v: 2 as const, bindingsByServiceId: {} },
      organizationPlacement: { folderId: null, tagIds: [] }, memoryEnabled: false,
      title: 'Chosen participant', transcriptStorage: 'direct' as const,
    };
    await expect(create({ selection: restricted ? { permissionMode: 'read-only' } : {}, launch, workspace: { machineId: 'machine-1', directory: '/review', checkoutRootPath: '/review' },
      creationKey: 'workflow:run-model:inv-1' })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(launches).toEqual([expect.objectContaining({
      originKind: 'run_step', originRunId: 'run-model', directory: '/review',
      backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' }, modelSelection,
      profileId: 'chosen-profile', permissionMode: restricted ? 'read-only' : 'default', agentModeId: 'plan', workspaceWrites: 'deny',
      sessionConfigOptionOverrides: expect.objectContaining({ overrides: { reasoning_effort: { value: 'high', updatedAt: 11 } } }),
      connectedServices: { v: 2, bindingsByServiceId: {} }, memoryEnabled: false,
      initialTitle: 'Chosen participant', transcriptStorage: 'direct',
    })]);
  });

  it('launches an authored Workflow step with every New Session choice the step or its defaults set', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: 'token', encryption: null };
    // The test host supplies a built-in approval profile. Supply its Account catalog like the real host.
    installWorkflowRoleAccount(credentials);
    const create = createProductionFreshWorkflowSessionConversation({
      credentials, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-choices', machineAdmissionTransport: vi.fn(),
    });
    const choices = {
      title: 'Nightly review', organizationPlacement: { folderId: 'folder-1', tagIds: ['tag-1'] }, memoryEnabled: false,
      secretReferenceOverlay: { v: 1 as const, bindings: { OPENAI_API_KEY: { ref: 'happier:shared-secret:v1:shared-1', revision: 7 } } },
      teamCredentialBindings: SessionTeamCredentialBindingIntentsV1Schema.parse([{ v: 1, slot: { kind: 'connected_service_purpose',
        purpose: { consumer: { pluginId: 'happier.agent.claude', localId: 'claude' }, purpose: 'repository_api' } },
        resourceId: 'resource-2', expectedResourceRevision: 3, deliveryMode: 'direct' }]),
    };
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    await expect(create({ selection: { agentTarget, connectedServices: { v: 2, bindingsByServiceId: {} }, ...choices },
      workspace: { machineId: 'machine-1', directory: '/review', checkoutRootPath: '/review' },
      creationKey: 'workflow:run-choices:inv-1', initialTitle: 'Derived step title' })).resolves.toMatchObject({ sessionId: 'new-session' });
    const { title, organizationPlacement, ...spawned } = choices;
    // Folder and tags are recorded in the Session's creation recipe, exactly as for an ordinary New Session.
    expect(launches).toEqual([expect.objectContaining({ ...spawned, initialTitle: title,
      sessionCreationCorrespondence: expect.objectContaining({ recipe: expect.objectContaining({ organization: organizationPlacement }) }) })]);
  });

  it('launches the Workflow step with its admitted Preset and Automation after edits (Presets F7/F10/F17)', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`, encryption: null };
    const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const starter = getWorkflowStarterExamplesV1().find(example => example.key === 'memory-upkeep-in-session');
    if (!starter) throw new Error('Memory upkeep Workflow is unavailable');
    // The trigger is authored under the parent Workflow's read-only ceiling.
    const afterTurn = SessionInitialTriggerV1Schema.parse({
      target: { kind: 'inline', definition: { ...starter.definition,
        defaults: { ...starter.definition.defaults, permissionMode: 'read-only' } } },
      executionTarget: { kind: 'session' },
      trigger: { kind: 'sessionLifecycle', enabled: true, events: ['parentTurnCompleted'], policy: { kind: 'everyMatch' } },
    });
    const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'release-review', name: 'Release review',
      defaultPermissionModeByTargetKey: { 'agent:happier.agent.claude/claude': 'read-only' },
      automations: [afterTurn], createdAt: 1, updatedAt: 1 });
    installWorkflowLaunchProfileAccount(credentials, profile);
    const workspace = { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' };
    const materializationFor = createCredentialedWorkflowMaterializationHostV1({
      credentials, accountId: 'account-1', serverId: 'server-1',
      callMachineAction: request => readiness.callMachineRpc(request), readWorkflowDefinition: async () => null,
    });
    const defaults = { agentTarget, profileId: profile.id };
    const definition = { version: 1, inputs: [], defaults, blocks: [{
        kind: 'step', id: 'release-review', document: { text: 'Review the release.', references: [], attachments: [] },
        input: [], result: { kind: 'text' },
    }] } satisfies WorkflowDefinitionV1;
    const invocation = {
      definition,
      context: { source: { kind: 'inline' }, inputs: {}, machineId: workspace.machineId,
        executionTarget: { kind: 'session' }, workspaceTarget: { project: workspace },
        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' },
    } as const;
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ ...invocation, ...await materializationFor(workspace) });
    if (!accepted.ok) throw new Error(`Workflow acceptance refused: ${JSON.stringify(accepted.error)}`);
    expect(accepted.snapshot.materializedLeaves[0]?.selection).toMatchObject({ profileId: profile.id, permissionMode: 'read-only' });

    installWorkflowLaunchProfileAccount(credentials, LaunchProfileV2Schema.parse({ ...profile, updatedAt: 2, automations: [],
      defaultPermissionModeByTargetKey: { 'agent:happier.agent.claude/claude': 'default' },
    }));
    readiness.get.mockClear();
    const replay = await materializeWorkflowAcceptedSnapshotV1({ ...invocation, ...await materializationFor(workspace),
      replay: { snapshot: accepted.snapshot },
    });
    if (!replay.ok) throw new Error(`Workflow replay refused: ${replay.error.code}`);
    const selected = resolveWorkflowAcceptedStepSelectionV1(replay.snapshot.materializedLeaves[0]!,
      undefined, replay.snapshot.inputs);
    const create = createProductionFreshWorkflowSessionConversation({ credentials, serverId: 'server-1', serverIdentityId: 'server-1',
      machineId: workspace.machineId, workDepth: 0, originRunId: 'run-preset', machineAdmissionTransport: vi.fn() });
    await expect(create({ selection: selected.selection, workspace,
      admittedPresetSecretBindingsV1: selected.admittedPresetSecretBindingsV1, initialTriggers: selected.initialTriggers,
      startupAuthorization: replay.snapshot.authorization,
      creationKey: 'workflow:run-preset:release-review' })).resolves.toMatchObject({ sessionId: 'new-session' });
    const sessionId = launches[0]?.preparedFinalSessionId;
    if (!sessionId) throw new Error('Workflow launch lost its prepared Session identity');
    expect(launches).toEqual([expect.objectContaining({ permissionMode: 'read-only',
      initialTriggers: [expect.objectContaining({ triggers: [expect.objectContaining({
        trigger: expect.objectContaining({ kind: 'sessionLifecycle',
          ...projectAutomationSubjectStructuralV1({ kind: 'session', serverId: 'server-1', sessionId }) }),
      })] })],
    })]);
    expect(readiness.get.mock.calls.filter(([url]) => url.endsWith(PROFILE_ROWS_ROUTE_V1))).toHaveLength(0);
  });

  it.each([
    { denied: false, boundSessionId: 'new-session', policy: 'waive', surface: 'agent' },
    { denied: true, boundSessionId: 'new-session', policy: 'waive', surface: 'agent' },
    { denied: false, boundSessionId: 'stale-run-step', policy: 'waive', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'require', surface: 'cli' },
    { denied: false, boundSessionId: 'new-session', policy: 'require', surface: 'ui' },
    { denied: false, boundSessionId: 'new-session', policy: 'default', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'reject', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'disabled', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-mixed', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-reclaim', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-claim-loss', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-worker-loss', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-stop', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-unknown', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-reject', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-automation', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-current-require', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-missing-starter', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-substituted-starter', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-replay-profile', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-profile-reservation', surface: 'agent' },
    { denied: false, boundSessionId: 'new-session', policy: 'composed-direct', surface: 'agent' },
  ] as const)('creates a selected Discussion model only after reserving its retained ordinary participant slot (%j)', async ({ denied, boundSessionId, policy, surface }) => {
    const launches = installSessionCreationTransport();
    const spawnAdmissions = observeSessionSpawnAdmissions();
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`, encryption: null };
    const direct = policy === 'composed-direct';
    const runId = direct ? 'e93a7018-ad00-4f90-adcc-11667c87848a' : 'discussion-run';
    const profile = policy === 'composed-profile-reservation' || direct ? LaunchProfileV2Schema.parse({
      v: SESSION_PRESET_BODY_VERSION, id: 'discussion-review-preset', name: 'Discussion review',
      defaultPermissionModeByTargetKey: { 'agent:happier.agent.claude/claude': 'read-only' },
      createdAt: 1, updatedAt: 1,
    }) : undefined;
    if (profile) installWorkflowLaunchProfileAccount(credentials, profile);
    else installWorkflowRoleAccount(credentials, accountSettingsParse({}), [STORED_APPROVAL_PROFILE]);
    const frozenRole = policy === 'waive' && !denied && boundSessionId === 'new-session'
      ? { ...resolveRolesSnapshotV1({ defaultEngine: { agentTargetKey: 'agent:happier.agent.claude/claude' } }).builder!,
        roleId: 'plugin:external.roles/frozen-reviewer', instructions: roleInstructionsFromTextV1('Frozen Discussion review instructions'), workspaceWrites: 'deny' as const }
      : undefined;
    const externalAgent = policy === 'composed';
    if (externalAgent) {
      const baseline = readCurrentContributionRegistry();
      const plugin = definePlugin({ id: 'external.review-agent', version: '1.0.0', entrypoints: { daemon: './daemon.mjs' },
        agents: { reviewer: { declaration: { title: 'External reviewer', runtime: { kind: 'custom' }, primary: 'sessions',
          capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true, workspaceWrites: 'deny' } } },
          factory: async () => ({ sessions: { async open() { throw new Error('Session startup uses the Machine process boundary'); } } }),
          sessionRunnerFactory: { module: './agent.mjs', export: 'createRuntime', runtimeApiVersion: 1 },
        } } });
      const admitted = await createAuthoredAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
        plugins: [{ manifest: plugin.manifest, files: {
          'agent.mjs': 'export async function createRuntime() { return { sessions: { async open() { throw new Error("Machine process boundary"); } } }; }',
          'daemon.mjs': 'import { createRuntime } from "./agent.mjs"; export function activate(api) { api.agents.register("reviewer", createRuntime, { sessionRunnerFactory: { module: "./agent.mjs", export: "createRuntime", runtimeApiVersion: 1 } }); }',
        } }] });
      onTestFinished(async () => {
        await admitted.dispose();
        await pluginReloadController.adoptPreparedRuntimeRegistry({
          registry: await resolveExecutablePluginRuntimeRegistry({ contributes: baseline, pluginIds: [] }),
          changedPluginIds: ['external.review-agent'], runningSessionDisposition: 'retainRunningSessions',
        });
      });
    }
    const launch = { executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path' as const, path: '/repo' },
      agentTarget: { kind: 'agent' as const, identity: externalAgent
        ? { pluginId: 'external.review-agent', localId: 'reviewer' }
        : { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2 as const, bindingsByServiceId: {} },
      ...(frozenRole ? { roleId: frozenRole.roleId, permissionMode: 'read-only' as const, approvalProfileId: STORED_APPROVAL_PROFILE.id } : {}),
      ...(profile ? { profileId: profile.id } : {}) };
    const mixed = policy === 'composed-mixed';
    let creationKey = `workflow:${runId}:invocation-1`;
    const discussionId = 'discussion-1';
    const reservations: unknown[] = [];
    let reservedLaunch: typeof launch | undefined;
    const births: unknown[] = [];
    const originalPost = readiness.post.getMockImplementation()!;
    readiness.post.mockImplementation(async (url: string, body: { sharedMetadata: { ciphertext: string }; ownerMetadata: unknown }) => {
      if (!url.endsWith('/v1/sessions')) return originalPost(url, body);
      births.push(body);
      return { status: 200, data: { session: { id: 'new-session', seq: 0, createdAt: 1, updatedAt: 1, active: false, activeAt: 1,
        metadataLayoutVersion: 1, metadata: body.sharedMetadata.ciphertext, ownerMetadata: body.ownerMetadata, metadataVersion: 1,
        encryptionMode: 'plain', agentState: null, agentStateVersion: 0, dataEncryptionKey: null, share: null }, created: true } };
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/features') ? {
      features: { sessions: { enabled: true, conversations: { enabled: true } }, sharing: { enabled: true, session: { enabled: true } } },
      capabilities: { encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'plain' } },
    } : { id: 'account-1' }), { status: 200 })));
    const originalGet = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/access-keys/new-session/machine-1')) return { status: 200, data: { accessKey: 'existing' } };
      if (new URL(url).pathname === '/v1/artifacts') return { status: 200, data: artifactListResponse(url, []) };
      if (url.endsWith('/v2/account/settings')) return { status: 200, data: { version: 1, content: { t: 'plain', v: {} } } };
      if (url.endsWith('/v2/account/settings/history')) return { status: 200, data: { snapshots: [] } };
      return url.includes('/features') ? { status: 200, data: {
        features: { sessions: { enabled: true, conversations: { enabled: true } }, sharing: { enabled: true, session: { enabled: true } } }, capabilities: {},
      } } : originalGet(url);
    });
    const originalRequest = readiness.request.getMockImplementation()!;
    readiness.request.mockImplementation(async ({ url, method, data }: { url: string; method: string; data?: string }) => {
      if (url.endsWith('/v1/discussions/discussion-1') && method === 'GET') return { status: 200, data: { discussion: {
        id: 'discussion-1', ownerAccountId: 'account-1', encryptionMode: 'plain', anchor: null, access: 'owner', keyReadiness: true,
        dataEncryptionKey: null, creationLocalId: 'create-1', titleContent: { t: 'plain', v: { v: 1, title: 'Review' } },
        latestMessage: { id: 'question-1', localId: 'question-local', seq: 1, authorAccountId: null,
          accountActor: null, producerV1: null, createdAt: 1 },
        messageSeq: 1, lastReadSeq: 0, unreadCount: 0, unreadMentionCount: 0, recentAuthorAccountIds: [], archivedAt: null,
        capabilities: { postMessages: true, rename: true, archive: true, restore: false, askAgent: true, sendToSession: true, manageAccess: true, leave: false },
      } } };
      if (url.endsWith('/v1/discussions/discussion-1/participants/invite') && method === 'POST') {
        const request = JSON.parse(data!);
        reservations.push(request);
        if (profile) reservedLaunch = request.participant.launch;
        return denied ? { status: 403, data: { error: 'discussion_access_forbidden' } } : { status: 200, data: {
          discussionId, ownerAccountId: 'account-1', access: 'owner', grants: [], changed: reservations.length === 1,
          modelParticipant: { participant: { kind: 'model', participantSlotId: creationKey }, launch: reservedLaunch ?? launch,
            sessionId: null, answerPolicy: 'when_addressed', createdAt: 1 },
        } };
      }
      if (url.endsWith('/v1/discussions/discussion-1/participants') && method === 'GET') return { status: 200, data: {
        discussionId, ownerAccountId: 'account-1', access: 'owner', grants: [],
        participants: [{ participant: { kind: 'model', participantSlotId: creationKey }, launch: reservedLaunch ?? launch,
          sessionId: boundSessionId, answerPolicy: 'when_addressed', createdAt: 1 }],
      } };
      return originalRequest({ url, method, data });
    });
    const resolveRoleContext = frozenRole ? createWorkflowActionContextResolver(createCredentialedWorkflowMaterializationHostV1({
      credentials, accountId: 'account-1', serverId: 'server-1', serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      callMachineAction: request => readiness.callMachineRpc(request), readWorkflowDefinition: async () => null,
    })) : undefined;
    const composed = policy.startsWith('composed');
    const originSurface = policy === 'composed-automation' ? 'agent' : 'ui';
    const settings = ActionsSettingsV1Schema.parse({ v: 1,
      ...(policy === 'waive' || (composed && !direct && policy !== 'composed-automation') ? { approvalWaivedSurfaces: { 'discussion.invite': [surface] } } : {}),
      ...(policy === 'composed-current-require' ? { approvalWaivedSurfaces: { 'discussion.invite': [originSurface, surface] } } : {}),
      ...(policy === 'require' || composed && !direct && policy !== 'composed-current-require' ? { actions: { 'discussion.invite': {
        approvalRequiredSurfaces: [composed ? originSurface : surface],
      } } } : {}),
      ...(policy === 'disabled' ? { actions: { 'discussion.invite': { enabled: false } } } : {}),
    });
    let stored: ApprovalRequestV2 | undefined;
    let invitationCards = 0;
    const invitationCreated = Promise.withResolvers<void>();
    let approvalReads = 0;
    let retainedInvitationApproval: Extract<NonNullable<import('@happier-dev/protocol/workflows').WorkflowProgressEnvelopeV1['execution']>, { kind: 'action' }> | undefined;
    const host = createCliActionExecutorHarness({ token: credentials.token, credentials, sessionId: 'workflow-host', mode: 'plain', ctx: null,
      serverId: 'server-1', serverIdentityId: 'srv_home', serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      // Production always supplies a provider. Its newer waiver cannot erase
      // the Require policy captured when this Run was accepted.
      actionsSettingsProvider: { getActionsSettings: () => policy === 'composed-current-require'
        ? ActionsSettingsV1Schema.parse({ v: 1, actions: { 'discussion.invite': { approvalRequiredSurfaces: ['ui'] } } })
        : composed && !direct ? ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: { 'discussion.invite': ['ui', 'agent'] } }) : settings,
        getAccountSettings: () => null },
    }, {
      ...createDiscussionActionDeps({ credentials, serverId: 'server-1', serverHttpBaseUrl: resolveServerHttpBaseUrl() }),
      approvalsCreate: async ({ request }) => {
        invitationCards++;
        stored = ApprovalRequestV2Schema.parse(request);
        invitationCreated.resolve();
        return { artifactId: 'invitation-approval' };
      },
      approvalsGet: async () => { approvalReads++; return stored ?? null; },
      approvalsUpdate: async ({ request }) => {
        if (!stored) throw new Error('missing approval');
        const transition = decideApprovalRequestTransition(stored, request);
        if (!transition.ok) return transition;
        if (profile && request.status === 'executed') {
          expect(reservations).toHaveLength(1);
          expect(launches).toEqual([]);
          expect(births).toEqual([]);
        }
        stored = ApprovalRequestV2Schema.parse(request);
        return { ok: true };
      },
      // Current host/Account authority is the external replay-currentness boundary.
      isApprovalExecutionOriginCurrent: async () => true,
    });
    const executor = host.executor;
    const action: WorkflowActionExecutor = { executor, buildContext: async execution => ({
        ...(resolveRoleContext ? await resolveRoleContext(execution) : buildWorkflowActionContext(execution)), surface, authority: 'account_automation',
        serverId: 'server-1', serverIdentityId: 'srv_home', runtimeAccountId: 'account-1', actionsSettings: settings,
        externalActionTarget: { kind: 'machine', machineId: 'machine-1', project: { machineId: 'machine-1', directory: '/repo' } },
      }),
        ...(composed && policy !== 'composed-reclaim' && policy !== 'composed-unknown' ? { observeApproval: async ({ artifactId, actionRequestId, signal }: Parameters<NonNullable<WorkflowActionExecutor['observeApproval']>>[0]) => host.observeRecordedApprovalExecution({
          artifactId, signal, shouldWithdrawOnAbort: () => classifyWorkflowAbort(signal) === 'cancelled', expectedOrigin: { actionId: 'discussion.invite', requestId: actionRequestId,
            accountId: 'account-1', serverIdentityId: 'srv_home', machineId: 'machine-1' },
          isCurrent: async () => !signal.aborted,
        }) } : {}),
        observeRun: async () => { throw new Error('reservation must not start an Execution Run'); } };
    const discussionOrigin = { discussion: { serverId: 'server-1', discussionId }, messageId: 'question-1', throughSeq: 1 };
    const create = createProductionFreshWorkflowSessionConversation({ credentials,
      serverId: 'server-1', machineId: 'machine-1', workDepth: 0, originRunId: runId,
      discussionOrigin, action,
      machineAdmissionTransport: vi.fn() });
    if (composed) {
      const store = createInMemoryWorkflowCoordinatorStore();
      const workspace = { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' };
      const review: WorkflowDefinitionV1['blocks'][number] = { kind: 'step', id: 'review', input: [], result: { kind: 'text' },
        document: { text: 'Review the question', references: [], attachments: [] }, execution: { participant: { kind: 'input', name: 'reviewer' } } };
      const existing = { serverId: 'server-1', sessionId: 'existing-reviewer' };
      const definition: WorkflowDefinitionV1 = { version: 1, defaults: {}, inputs: [
        { name: 'reviewer', valueType: 'json', required: true, inputType: { hostType: 'agentParticipant' } },
        ...(mixed ? [{ name: 'peer', valueType: 'json' as const, required: true, inputType: { hostType: 'agentParticipant' as const } }] : []),
      ], blocks: mixed ? [{ kind: 'parallel', id: 'opinions', failurePolicy: 'collect_outcomes', branches: [
        { id: 'existing', blocks: [{ ...review, id: 'peer', execution: { participant: { kind: 'input', name: 'peer' } } }] },
        { id: 'model', blocks: [review] },
      ] }] : [review] };
      const admittedInputs = { reviewer: { kind: 'model', launch },
        ...(mixed ? { peer: { kind: 'session', session: existing } } : {}) };
      const effects = { resolveTargetAvailability: async () => true,
        ...(profile ? { readLaunchProfile: async () => profile } : {}),
        ...(mixed ? { resolveSessionTarget: async () => ({ address: existing, machineId: workspace.machineId }) } : {}) };
      const admit = async () => {
        if (direct) {
          const { createWorkflowRunActionOwner } = await import('@/session/actions/workflowRunActions');
          const { createWorkflowRunStorageTestkit } = await import('./workflowRunStorage.testkit');
          const { openWorkflowAcceptedSnapshotStoredEnvelopeV1 } = await import('@happier-dev/protocol/workflows/workflowStoredContentV1');
          const { createProjectAccountRowCipherV1 } = await import('@happier-dev/protocol/projects/projectAccountRowCipherV1');
          const accountId = 'account-1', serverId = 'server-1', serverIdentityId = 'srv_home';
          const target = { kind: 'machine' as const, machineId: workspace.machineId, project: workspace };
          const actionId = 'workflow.run.start';
          const requestId = 'authenticated-start';
          const storage = createWorkflowRunStorageTestkit({ runId, accountId, machineId: workspace.machineId, origin: { kind: 'direct' } });
          const owner = createWorkflowRunActionOwner({ storage, resolveAccountId: async () => accountId, serverIdentityId,
            definitions: { get: async () => { throw new Error('Inline source has no saved definition'); } },
            resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
            prepareWorkspace: async () => ({ ok: true, workspaceTarget: { project: workspace } }),
            resolveMaterializationContext: async () => ({ effects }),
            resolveDiscussionOrigin: async () => discussionOrigin,
          });
          const result = await owner.execute({ actionId,
            input: WorkflowRunStartRequestV1Schema.parse({ runId, source: { kind: 'inline', definition }, inputs: admittedInputs,
              origin: { kind: 'discussion', discussion: discussionOrigin.discussion, addressingMessageId: discussionOrigin.messageId } }),
            context: { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, callerPermissionMode: 'default',
              actionRequestId: requestId, serverId, serverIdentityId, runtimeAccountId: accountId, actionsSettings: settings,
              externalActionTarget: target,
              // The Home transport supplies the authenticated person and their private Account projection.
              externalActionExecutionAuthorization: { v: 1, token: 'home-admitted-workflow-start', binding: {
                serverIdentityId, accountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 0 },
                machineId: workspace.machineId, installationId: 'installation-1', actionId, requestId,
                requestEnvelopeDigest: 'd'.repeat(43), target,
              }, requesterAccountProjection: { accountId, serverId, accountEncryptionMode: 'plain',
                projectAccountRowCipher: createProjectAccountRowCipherV1({ mode: 'plain', material: null,
                  randomBytes: n => new Uint8Array(n) }),
                isCurrent: async () => true, readArtifact: async () => null,
              } },
            } });
          expect(result).toMatchObject({ admission: 'created' });
          const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId },
            envelope: parseWorkflowStoredContentEnvelopeV1(storage.acceptedEnvelope()) });
          if (opened.kind !== 'available') throw new Error(`Accepted snapshot unavailable: ${opened.kind}`);
          expect(opened.content.origin?.authenticatedStarterV1).toEqual({ requestRef: 'authenticated-start',
            requester: { serverId: serverIdentityId, accountId } });
          return { ok: true as const, snapshot: opened.content };
        }
        return await materializeWorkflowAcceptedSnapshotV1({ definition,
          context: { source: { kind: 'inline' }, inputs: admittedInputs, machineId: workspace.machineId,
            executionTarget: { kind: 'session' }, workspaceTarget: { project: workspace },
            origin: { kind: 'direct', discussion: discussionOrigin,
              ...(policy === 'composed-automation' || policy === 'composed-missing-starter' ? {} : { authenticatedStarterV1: {
                requestRef: 'authenticated-start', requester: { serverId: 'srv_home',
                  accountId: policy === 'composed-substituted-starter' ? 'substituted-person' : 'account-1' },
              } }),
              actionPolicy: { surface: originSurface, authority: policy === 'composed-automation' ? 'account_automation' : 'present_user', actionsSettings: settings } },
            authorization: { principal: { kind: 'host' } } },
          admission: { kind: 'user' }, effects });
      };
      let accepted = await admit();
      if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
      if (policy === 'composed-replay-profile') {
        // A new replay inherits its initiating profile while retaining the old
        // frozen model leaf, whose original selection had no profile reference.
        const previous = accepted.snapshot;
        const origin = { ...previous.origin!, actionPolicy: { ...previous.origin?.actionPolicy,
          authority: 'present_user' as const, approvalProfileId: STORED_APPROVAL_PROFILE.id } };
        const replaySource = { ...previous, origin };
        accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: replaySource.authoredDefinition,
          replay: { snapshot: replaySource }, context: { source: replaySource.source, inputs: replaySource.inputs,
            machineId: replaySource.machineId, executionTarget: replaySource.executionTarget,
            workspaceTarget: replaySource.workspaceTarget, origin,
            authorization: { principal: replaySource.authorization.principal } },
          admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
        if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
        expect(accepted.snapshot.materializedLeaves[0]?.selection.approvalProfileId).toBeUndefined();
        expect(accepted.snapshot.origin?.actionPolicy?.approvalProfileId).toBe(STORED_APPROVAL_PROFILE.id);
      }
      const inputs: unknown[] = [];
      const conversations = createProductionWorkflowConversationOwner({ credentials, serverId: 'server-1', machineId: workspace.machineId,
        createFreshConversation: create, resolveSharedRunConversation: async () => null,
        resolveProducerConversation: async () => null, resolveExistingSessionConversation: async ({ sessionId }) => mixed && sessionId === existing.sessionId
          ? { sessionId, machineId: workspace.machineId, directory: workspace.directory } : null });
      let nextRecord = 0;
      const coordinator = createWorkflowCoordinator({ store, action, allocateInvocationRecordId: () => mixed ? `invocation-${++nextRecord}` : 'invocation-1',
        prepareStep: async params => ({ preparedStep: await conversations.prepare(params),
          conversationWorkspace: { machineId: launch.executionTarget.machineId, directory: launch.directory.path } }),
        resolveWorkspace: createCoordinatorWorkspaceResolver({ store, projectWorkspace: workspace, scm: {
          inspectLocation: async () => ({ inspection: { rootPath: workspace.checkoutRootPath } }),
          verifyRecordedWorkspace: async (descriptor, creationIntent) => verifyWorkflowWorkspaceCurrentness(descriptor, {
            creationIntent, pathIsDirectory: async () => true,
            inspectLocation: async () => ({ inspection: { rootPath: workspace.checkoutRootPath } }),
          }),
        } }),
        executeStep: createWorkflowSessionStepExecutor({ credentials, workDepth: 0,
          prepareConversation: async params => await conversations.prepare(params),
          materializeConversation: async (prepared, params) => ({ sessionId: (await conversations.materialize(prepared, params)).sessionId,
            machineAdmissionTransport: vi.fn() }),
          // Native Session input/observation transports are system boundaries;
          // input classification and coordinator settlement remain real.
          sessionInput: { enqueue: async request => {
            expect(store.list().find(row => row.recordId === request.workflow.invocationRecordId)?.lifecycle).toBe('admitting');
            inputs.push(request); return { status: 'accepted',
            localId: deriveWorkflowSessionInputLocalIdV2(request.workflow) }; },
            observe: async request => ({ ok: true, sessionId: request.sessionId, localId: request.localId,
              result: { kind: 'final_text', text: 'review finished' } }),
          } }),
      });
      const lifetime = new AbortController();
      const run = { ...accepted.snapshot, runId, signal: lifetime.signal };
      const running = coordinator.run(run).then(result => ({ result }), error => ({ error }));
      const rejoinLifetime = new AbortController();
      const resumedRun = { ...run, signal: rejoinLifetime.signal };
      let rejoined: ReturnType<typeof coordinator.run> | undefined;
      try {
        if (direct) {
          await Promise.race([running, invitationCreated.promise]);
          expect(stored?.actionId).toBeUndefined();
          expect(await running).toMatchObject({ result: { state: 'succeeded' } });
          expect(reservations).toHaveLength(1);
          expect(reservations[0]).toMatchObject({ participant: { kind: 'model', participantSlotId: creationKey } });
          expect(launches).toHaveLength(1);
          expect(launches[0]).toMatchObject({ profileId: profile?.id, permissionMode: 'read-only' });
          expect(inputs).toEqual([expect.objectContaining({ sessionId: 'new-session', discussionAddressing: {
            discussionId, messageId: discussionOrigin.messageId, throughSeq: discussionOrigin.throughSeq, participantSessionId: 'new-session',
          } })]);
          return;
        }
        if (policy === 'composed-automation' || policy === 'composed-missing-starter' || policy === 'composed-substituted-starter') {
          expect(await running).toMatchObject({ result: { state: 'interrupted' } });
          expect(store.list().find(row => row.blockId === 'review')).toMatchObject({ reason: 'approval_requester_unavailable' });
          expect(stored).toBeUndefined(); expect(invitationCards).toBe(0);
          expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]); expect(inputs).toEqual([]);
          return;
        }
        await vi.waitFor(() => {
          const row = store.list().find(row => row.blockId === 'review');
          expect(row, JSON.stringify({ reason: row?.reason, execution: row?.execution,
            approvalStatus: stored?.status, reservations: reservations.length, launches: launches.length }))
            .toMatchObject({ lifecycle: 'waiting_for_approval' });
        });
        const held = store.list().find(row => row.blockId === 'review');
        if (!held) throw new Error('Expected retained model invitation');
        if (mixed) {
          await vi.waitFor(() => expect(store.list().find(row => row.blockId === 'peer')).toMatchObject({ lifecycle: 'completed' }));
          creationKey = `workflow:${run.runId}:${held.recordId}`;
        }
        expect(stored).toMatchObject({ requestedSurface: 'agent', executionOriginV1: { caller: {
          kind: 'workflowRun', discussionModelReservation: { policySurface: originSurface, participantSlotId: creationKey },
          authenticatedStarterV1: accepted.snapshot.origin?.authenticatedStarterV1,
        } } });
        expect(held).toMatchObject({ ...(!mixed ? { recordId: 'invocation-1' } : {}), lifecycle: 'waiting_for_approval', execution: {
          kind: 'action', actionId: 'discussion.invite', output: { kind: 'approval_request_created', artifactId: 'invitation-approval' },
        } });
        expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]);
        expect(invitationCards).toBe(1);
        if (profile) {
          expect(stored?.actionArgs).toMatchObject({ participant: { launch: { profileId: profile.id } } });
          expect(stored).not.toHaveProperty('launchProfile');
        }
        if (policy === 'composed-stop') {
          await vi.waitFor(() => expect(approvalReads).toBeGreaterThan(0));
          lifetime.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
          expect(await running).toMatchObject({ result: { state: 'cancelled' } });
          expect(stored?.status).toBe('canceled');
          expect(invitationCards).toBe(1);
          expect(launches).toEqual([]);
          return;
        }
        if (policy === 'composed-claim-loss' || policy === 'composed-worker-loss') {
          await vi.waitFor(() => expect(approvalReads).toBeGreaterThan(0));
          lifetime.abort(policy === 'composed-claim-loss' ? new Error('automation_claim_lease_expired') : undefined);
          expect(await running).toMatchObject({ error: expect.any(WorkflowRuntimeInterruption) });
          expect(stored?.status).toBe('open');
          if (policy === 'composed-worker-loss') {
            const readsBeforeRejoin = approvalReads;
            rejoined = coordinator.run(resumedRun);
            await vi.waitFor(() => expect(approvalReads).toBeGreaterThan(readsBeforeRejoin));
            expect(invitationCards).toBe(1);
          }
        }
        const addressed = (sessionId: string) => expect.objectContaining({ sessionId, discussionAddressing: {
          discussionId, messageId: discussionOrigin.messageId, throughSeq: discussionOrigin.throughSeq, participantSessionId: sessionId,
        } });
        expect(inputs).toEqual(mixed ? [addressed(existing.sessionId)] : []);
        if (policy === 'composed-unknown') {
          expect(await running).toMatchObject({ result: { state: 'paused', reason: 'approval_required' } });
          if (!stored) throw new Error('Expected retained invitation Approval');
          if (!stored.automaticChecks) throw new Error('Expected pending invitation checks');
          const admitted = await createAutomaticApprovalContinuation({}, async () => null).admit('invitation-approval',
            ApprovalRequestV2Schema.parse({ ...stored, automaticChecks: { ...stored.automaticChecks,
              humanDecision: { kind: 'approve', authority: 'present_user', decidedAtMs: Date.now() } } }),
            { surface: 'ui', authority: 'present_user' });
          if ('ok' in admitted) throw new Error(`Invitation approval admission failed: ${admitted.errorCode}`);
          stored = ApprovalRequestV2Schema.parse({ ...admitted, status: 'outcome_unknown',
            execution: { executedAtMs: Date.now(), ok: false, effectAttempted: true,
              errorCode: 'approval_execution_outcome_unknown', error: 'Acknowledgement lost' } });
          expect(await coordinator.run(run)).toMatchObject({ state: 'interrupted', reason: 'approval_execution_outcome_unknown' });
          expect(await coordinator.run(run)).toMatchObject({ state: 'interrupted', reason: 'approval_execution_outcome_unknown' });
          expect(store.list().find(row => row.blockId === 'review')).toMatchObject({ lifecycle: 'outcome_uncertain' });
          expect(invitationCards).toBe(1);
          expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]); expect(inputs).toEqual([]);
          return;
        }
        if (policy === 'composed-reclaim') expect(await running).toMatchObject({ result: { state: 'paused', reason: 'approval_required' } });
        expect(await executor.execute('approval.request.decide', { artifactId: 'invitation-approval',
          decision: policy === 'composed-reject' ? 'reject' : 'approve' },
          { surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'srv_home', runtimeAccountId: 'account-1' }))
          .toMatchObject({ ok: true });
        if (policy === 'composed-reject') {
          expect(await running).toMatchObject({ result: { reason: 'approval_rejected' } });
          expect(store.list().find(row => row.blockId === 'review')).toMatchObject({ lifecycle: 'failed', reason: 'approval_rejected' });
          expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]); expect(inputs).toEqual([]);
          return;
        }
        if (policy === 'composed-reclaim' || policy === 'composed-claim-loss' || policy === 'composed-worker-loss') {
          expect(await (rejoined ?? coordinator.run(resumedRun))).toMatchObject({ state: 'succeeded' });
        }
        else expect(await running).toMatchObject({ result: { state: 'succeeded' } });
        expect(store.list().find(row => row.blockId === 'review')).toMatchObject({ recordId: held?.recordId, lifecycle: 'completed' });
        expect(reservations).toHaveLength(1); expect(launches).toHaveLength(1); expect(births).toHaveLength(1);
        if (profile) expect(launches[0]).toMatchObject({ profileId: profile.id, permissionMode: 'read-only' });
        if (policy === 'composed-replay-profile') expect(births[0]).toMatchObject({ ownerMetadata: {
          v: { runtime: { approvalProfileId: STORED_APPROVAL_PROFILE.id } },
        } });
        expect(inputs).toEqual(mixed ? [addressed(existing.sessionId), addressed('new-session')] : [addressed('new-session')]);
        expect(invitationCards).toBe(1);
        expect(await coordinator.run(resumedRun)).toMatchObject({ state: 'succeeded' });
        expect(reservations).toHaveLength(1); expect(launches).toHaveLength(1); expect(births).toHaveLength(1);
        expect(inputs).toHaveLength(mixed ? 2 : 1);
      } finally {
        lifetime.abort();
        rejoinLifetime.abort();
        await running;
        await rejoined?.catch(() => undefined);
      }
      return;
    }
    const invoke = () => create({ selection: {}, launch, creationKey, ...(frozenRole ? { frozenRole } : {}),
      origin: { kind: 'direct', actionPolicy: { surface, authority: policy === 'require' ? 'present_user' : 'account_automation',
        actionsSettings: settings, ...(frozenRole ? { approvalProfileId: STORED_APPROVAL_PROFILE.id } : {}) }, authenticatedStarterV1: {
          requestRef: 'authenticated-start', requester: { serverId: 'srv_home', accountId: 'account-1' },
        } },
      ...(retainedInvitationApproval ? { retainedInvitationApproval } : {}),
      onInvitationApproval: async execution => { retainedInvitationApproval = execution; },
      startupAuthorization: { principal: { kind: 'host' }, admittedPermissionCeiling: frozenRole ? 'read-only' : 'default' },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' } });
    if (policy === 'disabled') {
      await expect(invoke()).rejects.toMatchObject({ code: 'action_disabled' });
      expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]);
      return;
    }
    if (policy !== 'waive') {
      await expect(invoke()).rejects.toMatchObject({ code: 'approval_required' });
      expect(stored).toMatchObject({ status: 'open', actionId: 'discussion.invite', requestedSurface: surface });
      expect(reservations).toEqual([]); expect(launches).toEqual([]); expect(births).toEqual([]);
      // Re-entry observes the same Artifact, without enrolling another request.
      await expect(invoke()).rejects.toMatchObject({ code: 'approval_required' });
      if (policy === 'require' && surface === 'cli') {
        const retained = retainedInvitationApproval!;
        retainedInvitationApproval = { ...retained, input: { ...retained.input, discussionId: 'another-discussion' } };
        await expect(invoke()).rejects.toMatchObject({ code: 'approval_unavailable' });
        retainedInvitationApproval = retained;
        expect(reservations).toEqual([]);
      }
      const decision = await executor.execute('approval.request.decide', { artifactId: 'invitation-approval',
        decision: policy === 'reject' ? 'reject' : 'approve' },
      { surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'srv_home', runtimeAccountId: 'account-1' });
      expect(decision).toMatchObject({ ok: true });
      // Approval may reserve the exact slot, but the Workflow remains the sole Session creator.
      expect(launches).toEqual([]); expect(births).toEqual([]);
      if (policy === 'reject') {
        await expect(invoke()).rejects.toMatchObject({ code: 'approval_rejected' });
        expect(reservations).toEqual([]);
        return;
      }
      expect(reservations).toHaveLength(1);
      if (policy === 'require' && surface === 'cli') {
        const observe = createWorkflowInvocationRecoveryObserver({ credentials, machineId: 'machine-1', actionExecutor: executor });
        expect(await observe({ run: { id: 'discussion-run' }, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'step',
          invocationPath: { blockId: 'review', scope: [] }, attempt: '0', logicalInvocationRecordId: 'invocation-1',
          execution: retainedInvitationApproval }, terminalParent: false, cancellationRequested: false }))
          .toMatchObject({ kind: 'unresolved', code: 'workflow_native_startup_ready' });
        expect(await executor.execute('approval.request.decide', { artifactId: 'invitation-approval', decision: 'approve' },
          { surface: 'ui', authority: 'present_user', serverId: 'server-1', serverIdentityId: 'srv_home', runtimeAccountId: 'account-1' }))
          .toMatchObject({ ok: true });
        expect(reservations).toHaveLength(1);
      }
    }
    if (denied) {
      await expect(invoke()).rejects.toMatchObject({ code: 'discussion_access_forbidden' });
      expect(launches).toEqual([]);
      expect(births).toEqual([]);
    } else if (boundSessionId !== 'new-session') {
      await expect(invoke()).rejects.toMatchObject({ code: 'discussion_subject_ineligible' });
    } else {
      const ref = { discussionId, participantSlotId: creationKey };
      await expect(invoke()).resolves.toMatchObject({ sessionId: 'new-session', origin: { kind: 'discussion', discussionParticipant: ref } });
      expect(spawnAdmissions.filter(id => id === 'session.spawn_new')).toHaveLength(1);
      expect(births).toEqual([expect.objectContaining({ originKind: 'discussion', discussionParticipant: ref,
        discussionParticipantLaunch: launch, ownerMetadata: expect.objectContaining({ v: expect.objectContaining({
          system: expect.objectContaining({ sessionCreationCorrespondenceV1: expect.objectContaining({ recipe: expect.objectContaining({ discussionParticipant: ref }) }) }),
        }) }) })]);
      expect(births[0]).not.toHaveProperty('originRunId');
      expect(launches).toEqual([expect.objectContaining({ existingSessionId: 'new-session' })]);
      if (frozenRole) {
        expect(launches[0]).toMatchObject({ permissionMode: 'read-only' });
        expect(births[0]).toMatchObject({ ownerMetadata: { t: 'plain', v: { work: { sessionRolesV1: {
          roleId: frozenRole.roleId, sessionRoles: { [frozenRole.roleId]: frozenRole },
        } } } } });
      }
    }
    expect(reservations).toEqual([{ participant: { kind: 'model', participantSlotId: creationKey, launch } }]);
  });

  it('launches the admitted effective Role model and profile with the frozen Team credential choice', async () => {
    const launches = installSessionCreationTransport();
    const agentTarget = { kind: 'agent' as const,
      identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'role-profile', name: 'Role Profile',
      extraEnvironmentVariables: [], defaultPermissionModeByTargetKey: {
        'agent:happier.agent.claude/claude': 'read-only',
      }, defaultPersistenceModeByTargetKey: {}, compatibilityByTargetKey: {
        'agent:happier.agent.claude/claude': true,
      }, createdAt: 1, updatedAt: 1 });
    installWorkflowLaunchProfileAccount({ token: 'token', encryption: null }, profile);
    const offered = { kind: 'model' as const, launch: {
      executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path' as const, path: '/review' }, agentTarget, roleId: 'builder', profileId: profile.id,
      connectedServices: { v: 2 as const, bindingsByServiceId: {} },
      teamCredentialBindings: [{ v: 1 as const, slot: { kind: 'provider_model' as const },
        resourceId: 'credential-1', expectedResourceRevision: 7, deliveryMode: 'brokered' as const, teamId: 'team-1' }],
    } };
    const authored = { version: 1 as const, defaults: {}, inputs: [{ name: 'reviewer', valueType: 'json' as const,
      required: true, inputType: { hostType: 'agentParticipant' as const } }],
      blocks: [{ kind: 'step' as const, id: 'review', document: { text: 'Review', references: [], attachments: [] },
        execution: { participant: { kind: 'input' as const, name: 'reviewer' } } }] };
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: authored,
      context: { source: { kind: 'inline' }, inputs: { reviewer: offered }, machineId: 'machine-1',
        executionTarget: { kind: 'session' }, workspaceTarget: { project: { machineId: 'machine-1',
          directory: '/repo', checkoutRootPath: '/repo' } }, origin: { kind: 'direct' },
        authorization: { principal: { kind: 'host' } } }, admission: { kind: 'user' },
      roleSelection: { settingsOverrides: { builder: { roleId: 'builder',
        engine: { agentTargetKey: 'agent:happier.agent.claude/claude', modelId: 'role-model', effort: 'high' } } } },
      effects: { resolveTargetAvailability: async () => true, readLaunchProfile: async () => profile } });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const selected = resolveWorkflowAcceptedStepSelectionV1(accepted.snapshot.materializedLeaves[0]!,
      undefined, accepted.snapshot.inputs);
    expect(selected.participant?.kind).toBe('model');
    if (selected.participant?.kind !== 'model') return;
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'role-run', machineAdmissionTransport: vi.fn(),
    });
    await expect(create({ selection: selected.selection, launch: selected.participant.launch,
      ...(selected.role ? { frozenRole: selected.role } : {}),
      workspace: { machineId: 'machine-1', directory: '/review', checkoutRootPath: '/review' },
      creationKey: 'workflow:role-run:review' })).resolves.toMatchObject({ sessionId: 'new-session' });
    expect(launches).toEqual([expect.objectContaining({
      directory: '/review', profileId: 'role-profile', permissionMode: 'read-only', modelSelection: expect.objectContaining({
        ref: expect.objectContaining({ modelId: 'role-model' }),
      }), sessionConfigOptionOverrides: expect.objectContaining({ overrides: expect.objectContaining({
        reasoning_effort: expect.objectContaining({ value: 'high' }),
      }) }), teamCredentialBindings: offered.launch.teamCredentialBindings,
    })]);
  });

  it('rebases a frozen model launch onto a real generated worktree before Session spawn', async () => {
    const launches = installSessionCreationTransport();
    const root = await fs.mkdtemp(join(tmpdir(), 'workflow-model-worktree-'));
    onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
    const git = promisify(execFile);
    const source = join(root, 'source');
    const worktree = join(root, 'candidate');
    await fs.mkdir(source);
    await git('git', ['init', source]);
    await git('git', ['-C', source, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'initial']);
    await git('git', ['-C', source, 'worktree', 'add', '--detach', worktree]);
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'worktree-run', machineAdmissionTransport: vi.fn(),
    });
    const launch = projectDiscussionModelParticipantLaunchV1({ executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path' as const, path: source }, connectedServices: { v: 2 as const, bindingsByServiceId: {} },
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } });
    const conversation = await create({ selection: {}, launch,
      workspace: { machineId: 'machine-1', directory: worktree, checkoutRootPath: worktree },
      creationKey: 'workflow:worktree-run:implementation' });
    expect(conversation.directory).toBe(worktree);
    expect(launches).toEqual([expect.objectContaining({ directory: worktree })]);
    expect(launch.directory).toEqual({ kind: 'path', path: source });
    expect((await git('git', ['rev-parse', '--show-toplevel'], { cwd: launches[0]!.directory })).stdout.trim()).toBe(worktree);
  });

  it('runs every parallel implementation starter branch through Session creation in its own real worktree', async () => {
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`,
      encryption: null, credentialProvenance: 'api_token' as const };
    vi.spyOn(persistence, 'readStoredCredentials').mockResolvedValue(credentials);
    const launches = installSessionCreationTransport();
    installWorkflowRoleAccount(credentials, accountSettingsParse({ actionsSettingsV1: { v: 1,
      approvalWaivedSurfaces: { 'session.spawn_new': ['agent'] } } }));
    vi.mocked(fs.access).mockRestore();
    vi.mocked(fs.stat).mockRestore();
    const root = await fs.mkdtemp(join(tmpdir(), 'workflow-race-'));
    onTestFinished(() => fs.rm(root, { recursive: true, force: true }));
    const git = promisify(execFile);
    const source = join(root, 'source');
    await fs.mkdir(source);
    await git('git', ['init', source]);
    await git('git', ['-C', source, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'initial']);
    const revision = (await git('git', ['-C', source, 'rev-parse', 'HEAD'])).stdout.trim();
    const definition = resolveBuiltinWorkflowDefinitionV1('parallel-implementations')?.definition;
    if (!definition) throw new Error('missing_starter');
    const launch = projectDiscussionModelParticipantLaunchV1({ executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      directory: { kind: 'path' as const, path: source }, connectedServices: { v: 2 as const, bindingsByServiceId: {} },
      agentTarget: { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } });
    const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition,
      context: { source: { kind: 'inline' }, inputs: { request: 'Implement a candidate',
        first: { kind: 'model', launch }, second: { kind: 'model', launch }, third: { kind: 'model', launch } },
        machineId: 'machine-1', executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId: 'machine-1', directory: source, checkoutRootPath: source }, originalCommittedRevision: revision },
        origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true } });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted.error));
    const store = createInMemoryWorkflowCoordinatorStore();
    const create = createProductionFreshWorkflowSessionConversation({
      credentials, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'race', machineAdmissionTransport: vi.fn(),
    });
    const directories: string[] = [];
    const coordinator = createTestWorkflowCoordinator({ store,
      resolveWorkspace: createCoordinatorWorkspaceResolver({ store, scm: createGitWorkflowWorkspaceTestDependencies(),
        originalCommittedRevision: revision,
        projectWorkspace: { machineId: 'machine-1', directory: source, checkoutRootPath: source } }),
      executeStep: async params => {
        await params.beforeInputAdmission();
        if (params.participant?.kind !== 'model') throw new Error('model_required');
        const conversation = await create({ selection: params.execution, launch: params.participant.launch,
          workspace: params.workspace, creationKey: `workflow:race:${params.step.id}` });
        const directory = conversation.directory;
        if (params.step.id === 'compare') {
          expect(directory).toBe(source);
          expect(params.input.text).toContain(directories[0]);
          for (const candidate of directories) expect(await fs.readFile(join(candidate, 'candidate.txt'), 'utf8')).toBe(candidate);
          return { kind: 'completed', result: 'Recommend a candidate; await your choice.' };
        }
        if (directory === undefined) throw new Error('Expected a materialized directory for the fixed-path Workflow branch');
        expect(directory).not.toBe(source);
        expect((await git('git', ['rev-parse', 'HEAD'], { cwd: directory })).stdout.trim()).toBe(revision);
        // The native process boundary receives this actual cwd; model work is represented by a file effect there.
        expect(launches).toContainEqual(expect.objectContaining({ directory }));
        await fs.writeFile(join(directory, 'candidate.txt'), directory);
        directories.push(directory);
        return { kind: 'completed', result: directory };
      },
    });
    expect(await coordinator.run({ ...accepted.snapshot, runId: 'race' })).toMatchObject({ state: 'waiting_for_review' });
    expect(new Set(directories).size).toBe(3);
    expect(launches.map(request => request.directory).sort()).toEqual([...directories, source].sort());
    expect(launches.at(-1)?.permissionMode).toBe('read-only');
    await expect(fs.access(join(source, 'candidate.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await git('git', ['-C', source, 'status', '--porcelain', '--untracked-files=no'])).stdout).toBe('');
  });

  it('refuses a model launch on another Machine before spawn', async () => {
    const launches = installSessionCreationTransport();
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-model', machineAdmissionTransport: vi.fn(),
    });
    await expect(create({ selection: {}, launch: { executionTarget: { serverId: 'server-1', machineId: 'other-machine' },
      directory: { kind: 'path', path: '/repo' },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-model:inv-2' })).rejects.toMatchObject({ code: 'target_unavailable' });
    expect(launches).toEqual([]);
  });

  it('refuses Cloud placement in a Workflow before spawn', async () => {
    const launches = installSessionCreationTransport();
    const create = createProductionFreshWorkflowSessionConversation({
      credentials: { token: 'token', encryption: null }, serverId: 'server-1', machineId: 'machine-1',
      workDepth: 0, originRunId: 'run-model', machineAdmissionTransport: vi.fn(),
    });
    await expect(create({ selection: {}, launch: { executionTarget: { serverId: 'server-1', machineId: 'machine-1' },
      configuration: {
        mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
        providerEnvironment: { selection: { savedEnvironmentId: 'test-environment' } },
      },
      directory: { kind: 'managed' },
      agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-model:inv-2' })).rejects.toMatchObject({ code: 'cloud_placement_unsupported' });
    expect(launches).toEqual([]);
  });

  it('resolves fresh Team resource defaults through the current paginated Home catalog', async () => {
    const launches = installSessionCreationTransport();
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`, encryption: null, credentialProvenance: 'stored_session' as const };
    // Account identity/currentness and catalog opening stay real; only persisted
    // credentials and Home HTTP responses are supplied at their boundaries.
    vi.spyOn(persistence, 'readStoredCredentials').mockResolvedValue(credentials);
    const readinessRead = readiness.get.getMockImplementation()!;
    readiness.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/v2/account/settings')) return { status: 200, data: { version: 1, content: { t: 'plain', v: {} } } };
      if (url.endsWith('/v2/account/settings/history')) return { status: 200, data: { snapshots: [] } };
      if (url.endsWith('/v1/account/entity-rows/connected-accounts/purposes')) return { status: 200, data: {
        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: {
          v: 1, bindings: [], teamResourceSelections: [{
            purpose: { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'primary' },
            teamId: 'team-1', selection: { source: 'team_resource', resourceId: 'resource-1', deliveryMode: 'brokered' },
          }],
        } } },
      } };
      return readinessRead(url);
    });
    const resourcePage = TeamCredentialResourceEntitledPageV1Schema.parse({
      resources: [{
        id: 'resource-1', teamId: 'team-1', displayName: {
          content: { t: 'plain', v: 'Shared Codex account' }, recipientEnvelope: null,
        },
        resourceRevision: 4, readiness: { kind: 'available' as const }, recoveryAction: null,
        mayBroker: true, mayReceiveDirect: false, directMaterialState: 'never_delivered' as const,
        sessionUsePolicy: 'personal_allowed' as const, providerModels: [],
        connectedServiceSelections: [{
          source: 'team_resource' as const, resourceId: 'resource-1', deliveryMode: 'brokered' as const,
        }],
        sourcePresentation: {
          kind: 'connected_service' as const,
          service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
        },
      }],
      nextCursor: null,
    });
    const firstPage = bindHomeDomainActionHttpRequestV1('teams.credentials.entitled.list', { teamId: 'team-1' });
    const nextPage = bindHomeDomainActionHttpRequestV1('teams.credentials.entitled.list', {
      teamId: 'team-1', cursor: 'resource-page-2',
    });
    const serverHttpBaseUrl = resolveServerHttpBaseUrl();
    // These pages share a POST URL; the cursor lives in the strict request body.
    const requestHome = readiness.request.getMockImplementation()!;
    const pageRequests: unknown[] = [];
    readiness.request.mockImplementation(async (request: { url: string; method: string; data?: unknown }) => {
      if (request.url !== `${serverHttpBaseUrl}${firstPage.path}`) return requestHome(request);
      pageRequests.push(request);
      if (pageRequests.length === 1) {
        expect(request).toMatchObject({ method: firstPage.method, data: firstPage.body });
        return { status: 200, data: { resources: [], nextCursor: 'resource-page-2' } };
      }
      expect(pageRequests).toHaveLength(2);
      expect(request).toMatchObject({ method: nextPage.method, data: nextPage.body });
      return { status: 200, data: resourcePage };
    });
    const create = createProductionFreshWorkflowSessionConversation({
      credentials,
      serverId: 'server-1',
      machineId: 'machine-1',
      machineAdmissionTransport: vi.fn(),
      workDepth: 0,
      originRunId: 'run-1',
    });

    await create({
      selection: {
        agentTarget: {
          kind: 'agent',
          identity: { pluginId: 'happier.agent.codex', localId: 'codex' },
        },
      },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      creationKey: 'workflow:run-1:inv-team',
    });

    expect(launches).toMatchObject([{
      connectedServices: {
        v: 2,
        bindingsByServiceId: {
          'happier.agent.codex/openai-codex': {
            source: 'team_resource', resourceId: 'resource-1', deliveryMode: 'brokered',
          },
        },
      },
      // The defaulted Team target is admitted only through the Session's own
      // Team slot binding, created with the Session.
      teamCredentialBindings: [{
        v: 1,
        slot: {
          kind: 'connected_service_purpose',
          purpose: { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'primary' },
        },
        resourceId: 'resource-1',
        expectedResourceRevision: 4,
        deliveryMode: 'brokered',
        teamId: 'team-1',
      }],
    }]);
  });

  it('enforces an empty tool inventory (allowedTools: [], unlistedTools: deny) on fresh session launches for tool-free decisionMode steps', async () => {
    const createFreshConversation = vi.fn(async () => ({
      sessionId: 'sess-decision-1',
      machineId: 'machine-1',
      directory: '/repo',
    }));
    const owner = createProductionWorkflowConversationOwner({
      machineId: 'machine-1',
      createFreshConversation,
      resolveSharedRunConversation: async () => null,
      resolveProducerConversation: async () => null,
      resolveExistingSessionConversation: async () => null,
    });
    const params = {
      runId: 'run-decision-1',
      step: {
        kind: 'step' as const,
        id: 'decide',
        document: { text: 'Decide yes or no.', references: [], attachments: [] },
        input: [],
        decisionMode: { kind: 'yesno' as const },
        result: { kind: 'text' as const },
      },
      invocation: {
        kind: 'happier.workflow-progress.v1' as const,
        blockKind: 'step' as const,
        invocationPath: { blockId: 'decide', scope: [] },
        attempt: '0',
        logicalInvocationRecordId: 'inv-decision-1',
      },
      input: { text: 'Decide yes or no.', values: [], references: [], attachments: [] },
      tools: [] as const,
      execution: {
        agentTarget: {
          kind: 'agent' as const,
          identity: { pluginId: 'happier.agent.claude', localId: 'claude' },
        },
        conversation: { kind: 'fresh' as const },
        allowedTools: ['Read', 'Bash'],
        unlistedTools: 'ask' as const,
      },
      executionTarget: { kind: 'session' as const },
      workspace: { machineId: 'machine-1', directory: '/repo', checkoutRootPath: '/repo' },
      authorization: { admittedPermissionCeiling: 'default' as const, principal: { kind: 'host' as const } },
      onInputAccepted: async () => undefined,
      beforeInputAdmission: async () => undefined,
    };
    const prepared = await owner.prepare(params as never);
    await owner.materialize(prepared, params as never);

    expect(createFreshConversation).toHaveBeenCalledWith(expect.objectContaining({
      selection: expect.objectContaining({
        allowedTools: [],
        unlistedTools: 'deny',
      }),
    }));
  });

  it('PINE-R3: projects decisionMode schema into renderWorkflowSessionStepInput when step.result is default text', () => {
    const rendered = renderWorkflowSessionStepInput({
      input: { text: 'Pick one category.' },
      result: { kind: 'text' },
      decisionMode: { kind: 'choice', choices: ['urgent', 'normal', 'ignore'] },
    });
    expect(rendered).toContain('Return only one strict JSON value');
    expect(rendered).toContain('"urgent"');
    expect(rendered).toContain('"normal"');
    expect(rendered).toContain('"ignore"');
  });
});
