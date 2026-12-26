import { AgentRuntimeDaemonServiceSessionOpenAttestationV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { readMachineRegistration, updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { SESSION_HOLDER_ADOPT_ENV_KEY } from '@/subprocess/supervision/sessionHolder';
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished, vi } from 'vitest';
import { redactTranscriptSecrets } from '@/api/session/client/transport/transcriptSecretRedaction';
import { runAddedHostedSession } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createBundledTerminalLauncher, createTerminalLauncherFixture } from '@/testkit/process/terminalLauncher';
import { launchBorrowedTerminalProcess } from '@/terminal/host/borrowedTerminalProcess';
import { terminateProcessTree } from '@/processes/terminate/terminateProcessTree';
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createJiti } from 'jiti';
import { PluginError } from '@happier-dev/plugin-sdk';
import { readEffectiveAgentSessionCompactionCapability } from '@happier-dev/agents';
import { applyModelIntentSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { SessionStartupInputRefusalError } from '@/agent/runtime/session/input/sessionStartupInputRefusal';
import { createSessionRoleContext } from '@/session/roles/sessionRoleContext';
import { createWorkspaceWritesPolicyPreparation } from '@/session/roles/workspaceWritesPolicyPreparation';
import { withHostSessionRuntimeIdentityPublication } from '@/agent/runtime/identity/publication/withHostSession';
import { HOST_SESSION_RUNTIME_PLAN_KIND, type HostSessionRuntimePlan } from '@/agent/runtime/session/loop/plan';
import { createRoleActionExecutor } from '@/session/actions/roleActions';
import { createCliPersonalSavedSecretActionExecute } from '@/settings/secrets/personalSavedSecretActionHost';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { bindRequesterSessionCredentialScope } from '@/persistence';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { createDeferred } from '@/testkit/async/deferred';
import { createFxConfigOptionsFixture } from '@/agent/acp/testkit/fxConfigOptionsFixture';
import { applyRegisteredSessionStateFieldMutationToMetadata } from '@/api/session/client/transport/mutations/applyRegisteredSessionStateFieldMutation';
import { resolveAgentSessionMcpLaunchConfigs, toAgentSessionMcpLaunchConfigs } from './nativeAgentSession';
import { buildCodexAppServerConfigOverrides } from '@happier-dev/plugins-codex/agent/runtime/appServer/config/overrides';
import { buildCodexCloudAuthFile } from '@happier-dev/plugins-codex/agent/auth/services/openai/cloud/authFile';
import { createCodexNativeAppServerSessionRuntime } from '../../../../../../../packages/plugins/codex/src/agent/runtime/appServer/native';
import { createCodexAgentRuntime } from '../../../../../../../packages/plugins/codex/src/agent/runtime/engine';
import { registerCodexAppServerInteractionHandlers as registerCodexInteractions } from '../../../../../../../packages/plugins/codex/src/agent/runtime/appServer/interactions';
import { createClaudeAgentRuntime, createClaudeNativeSessionRuntimeFromOperations } from '../../../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime';
import { createClaudeUnifiedTerminalTurnOperations } from '../../../../../../../packages/plugins/claude/src/agent/runtime/terminal/unified/turnOperations';
import { createClaudeAgentSdkTurnOperations } from '../../../../../../../packages/plugins/claude/src/agent/runtime/remote/sdk/session';
import {
    createEventsFixture as createClaudeEventsFixture,
    createPluginContextFixture as createClaudePluginContextFixture,
    createSessionHooksFixture as createClaudeSessionHooksFixture,
    createTerminalHostFixture as createClaudeTerminalHostFixture,
} from '../../../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit';
import * as processIdentity from '@/daemon/processIdentity';
import * as daemonControlHttp from '@/daemon/controlHttp';
import { buildDurableOutboundSessionMessagePayload } from '@/api/session/client/transport/outboundSessionMessagePayload';
import { CODEBUDDY_PROVIDER_BINDING_ADAPTER_V1 } from '../../../../../../../packages/plugins/codebuddy/src/agent/providerBinding/adapter';

it('restricts native MCP catalogs through the session matcher without confusing server prefixes', () => {
    const servers = { wilson: { command: 'fixture' }, 'wilson-other': { command: 'fixture' } };
    const result = toAgentSessionMcpLaunchConfigs(servers, {
        allowedTools: ['mcp__wilson__save_brief'], unlistedTools: 'deny',
        toolNamesByServer: { wilson: ['save_brief', 'send_mail'], 'wilson-other': ['save_brief'] },
    });
    expect(result?.wilson?.enabledTools).toEqual(['save_brief']);
    expect(result?.['wilson-other']?.enabledTools).toEqual([]);
    expect(() => toAgentSessionMcpLaunchConfigs(servers, { unlistedTools: 'deny' }))
        .toThrow('mcp_tool_catalog_unavailable');
});
import { hashProcessCommand } from '@/daemon/sessionRegistry';
import { createRunnerAgentSessionBootstrapAuthorization, publishAgentRuntimeDaemonServiceAuthority } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { createRunnerAgentSessionRuntimeBootstrap } from '@/agent/runtime/session/process/runnerAgentSessionRuntimeSource';
import { createRunnerAgentDaemonFacets } from '@/agent/runtime/session/process/runnerAgentDaemonFacets';
import { createAgentSessionRunnerFactoryBinding } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { AgentRuntimeDaemonServiceRequestV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { createImmutablePluginGenerationRecordFromSource, prepareImmutablePluginGeneration, persistValidatedAgentSessionRunnerFactories } from '@/plugins/store/registry/generationStore';
import { projectEngineRuntimeContributionFromAgent } from './contributions';

import type {
    AgentRuntime,
    AgentRuntimeFactory,
    AgentSessionCatalogControl,
    AgentSessionHostServices,
    AgentSessionGoalControl,
    AgentSessionGoalMutationResult,
    AgentSessionContinuationControl,
    AgentSessionOpenRequest,
    AgentSessionConversationRollbackControl,
    AgentSessionModesSnapshot,
    AgentSessionRuntimeFactory,
    AgentSessionRuntimeContext,
    AgentSessionRuntime,
    AgentSessionRuntimeEvent,
} from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentSessionCapabilities } from '@/plugins/projection/registry/agentContributionDefinition';
import {
    ProviderConnectionIdSchema,
    BUILT_IN_ROLES_V1,
    buildBackendTargetKeyV2,
    accountSettingsParse,
    redactBugReportSensitiveText,
    SessionTerminalMetadataSchema,
    type AgentProviderRequirementsV1,
    type CodingPromptBehaviorV1,
    type SessionTurnMutationV1,
    SessionTurnsProjectionV1Schema,
    SessionWorkStateGetResponseV1Schema,
} from '@happier-dev/protocol';
import type { ProtocolJsonValue } from '@happier-dev/plugin-sdk/protocol';
import type { Message } from '@happier-dev/session-core/messages';
import type { SessionRollbackRangeV1 } from '@happier-dev/protocol/sessions/metadata/sessionRollbackRangesV1';
import { AgentSessionRuntimeEventSchema } from '@happier-dev/protocol/runtime';
import { parseHostEventPayloadV1 } from '@happier-dev/protocol/plugins/events/hostV1';
import { createStablePluginEventsBroker } from '@/plugins/runtime/invocation/services/events';
import { readUsageAccountingMetadata } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { ProviderRuntimeBindingBasisV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import {
    CURRENT_SESSION_PRESENTATION_AGENT_STATE_KEY,
    CurrentSessionPresentationStateV1Schema,
} from '@happier-dev/protocol/sessions';
import type {
    TerminalControlPort,
    TerminalHostAdapter,
    TerminalHostHandle,
    TerminalInputInjectionResult,
} from '@happier-dev/agents';
import { applyAcpConfigOptionIntentSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import {
    HostTerminalModelSelectionBlockedError,
    type HostTerminalLaunchRequest,
} from '@/agent/runtime/session/terminal/contract';
import type { Credentials } from '@/persistence';
import type { Metadata } from '@/api/types';
import { applySessionOwnerRuntimeFacts, SessionOwnerRuntimeFactsSchema, type SessionOwnerRuntimeFacts } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import type { RpcHandler } from '@/api/rpc/types';
import { captureSessionLaunchControlMetadata, createSessionMetadata } from '@/agent/runtime/createSessionMetadata';
import type { AgentRuntimeRegistrationLease } from '@/plugins/runtime/lifecycle/contributions/targetAgents';
import type {
    ResolvedAgentContribution,
    ResolvedAgentRuntimeContribution,
} from '@/plugins/projection/registry/types';
import {
    createEmptyBackendExecutionSurfaces,
    type BackendExecutionSurfaces,
} from '@/agent/runtime/registry/engineRegistryTypes';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { resolveDisconnectedTerminalHostResumeGate, superviseDisconnectedTerminalHostCandidate } from '@/daemon/sessions/disconnectedTerminalHostSupervision';
import { clearTerminalControlServiceabilityProjection } from '@/daemon/startup/terminalControlServiceabilityProjection';
import { createHerdrTerminalHostAdapter } from '@/integrations/herdr/adapter';
import { HERDR_ACTION_TIMEOUT_MS, HERDR_STARTUP_TIMEOUT_MS } from '@/integrations/herdr/runtimeBinary';
import { createSessionTurnLifecycle } from '@/agent/runtime/session/turn/lifecycle';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import { resolveNativeAgentLaunchEnvironment } from '@/agent/runtime/launchEnvironment';
import { runPermissionModePromptLoop } from '@/agent/runtime/runPermissionModePromptLoop';
import { combinePermissionModeQueuedPrompts } from '@/agent/runtime/permissions/queuedPrompt';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { createSessionProviderInputConsumerSessionAdapter } from '@/agent/runtime/waitForNextPermissionModeMessage';
import { createProviderCliAttachSurface } from '@/session/attach/providerCliAttach';
import { createAccountEncryptionCurrentnessFixture, createMutableApiSessionClientFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import * as sockets from '@/api/session/sockets';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import { createProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/createHandler';
import { runTerminalRemoteSessionModeLoop } from '@/agent/runtime/session/loop/runTerminalRemoteSessionModeLoop';
import { bindProcessLogger, Logger, logger } from '@/ui/logger';
import { createRuntimeOverrideSynchronizers, createRuntimeOverrideTarget } from '@/agent/runtime/createRuntimeOverrideSynchronizers';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { withTempDir } from '@/testkit/fs/tempDir';
import { readOrCreateDeviceLocalSecretStorage } from '@/daemon/deviceLocalSecretStorage';
import {
    resetActiveAccountSettingsSnapshotForTests,
    setActiveAccountSettingsSnapshot,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';

import {
    composeNativeAgentSessionRuntimeContext,
    createNativeAgentSessionHostServices,
    createNativeAgentSessionOperations as createNativeAgentSessionOperationsBase,
    type NativeAgentNewTurnAdmissionWitness,
    type NativeAgentSessionHostServiceOwners,
} from './nativeAgentSession';
import { createNativeAgentSessionServices } from './nativeAgentSessionInteractions';
import type { UsageObservation } from '@/usage/usageObservation';
import { buildUsageEventIngestRequest } from '@/usage/buildUsageEventIngestRequest';
import { isRuntimeTurnFailureAlreadySurfaced, nativePendingVerifiedPresentOwner, type RuntimeTurnPromptMeta } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { createPluginTerminalHostService } from '@/plugins/runtime/context/terminalHost';
import type { SessionClientPort } from '@/api/session/sessionClientPort';
import { ApiSessionClient } from '@/api/session/sessionClient';
import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import { resolveCurrentSessionUiBinding } from '@/session/presentation/currentSessionUiBindings';
import {
    HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY,
    serializeProviderBindingLaunchHandoffForEnv,
} from '@/plugins/runtime/providerBindings/handoff';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { createDaemonRuntimeAuthRefreshService } from '@/plugins/runtime/context/runtimeAuthRefresh';
import { createRunScopedWorkStateService } from '@/agent/runtime/bridges/executionRun/nativeAgentExecutionRun';
import { createPublicAcpRuntimeProtocols } from '@/agent/acp/runtime/publicSession/createPublicAcpRuntimeProtocols';
import { createPluginInvocationPresentation } from '@/plugins/runtime/invocation/services/interactions';
import { createBundledFirstPartyPluginSourceCustody } from '@/plugins/runtime/lifecycle/contributions/runtimeIdentity.testkit';
import { createPluginInteractionsService } from '@/plugins/runtime/invocation/services/interactions';
import { createStablePluginExecService } from '@/plugins/runtime/invocation/services/exec';
import type { HostPluginServices } from '@/agent/runtime/state/currentSessionUiTypes';
import type {
    PluginProtocolClientHandle,
} from '@happier-dev/plugin-sdk/exec/protocol-clients';
import type { ExternalSessionHostOperationPort } from '@/session/external/hostOperationOwner';
import type { HostExternalTranscriptFollowEvent } from '@/session/external/privateContract';
import type { ResolvedSessionMcpServer } from '@/mcp/runtimeTypes';
import {
    createNativeAgentSessionEffectBoundaryError,
} from './nativeAgentSessionBoundaryError';
import { configuration as happierConfiguration } from '@/configuration';
import * as providerBindingRuntimeDiagnosticRedaction from '@/plugins/runtime/providerBindings/runtimeDiagnosticRedaction';
import * as persistence from '@/persistence';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { PermissionRequestAbortError } from '@/agent/permissions/permissionRequestCoordinator';
import { ServerBoundPermissionRpcHandlerManager } from '@/agent/permissions/testkit/serverBoundPermissionRpcHandlerManager';
import { createNativeAgentSessionHostServiceOwners as createRealNativeHostOwners } from './nativeAgentSessionHostServiceOwners';
import { resolveBackendExecutionSurfacesFromNativeAgentRuntime } from '../backendEngineSurfaceBindings';
import { createStablePluginSettingsHost, createAccountSettingsBackedSettingsRecordStore } from '@/plugins/runtime/invocation/services/settings';
import { PluginAgentContributionV2Schema, PluginSettingsContributionV2Schema } from '@happier-dev/protocol';
import { MessageBuffer } from '@/ui/ink/messageBuffer';
import { withHerdrApi } from '@/integrations/herdr/herdrApi.testkit';
import { buildTerminalMetadataFromHostHandle, buildTerminalMetadataFromRuntimeFlags } from '@/terminal/runtime/terminalMetadata';
import type { TerminalRuntimeFlags } from '@/terminal/runtime/terminalRuntimeFlags';
import { writeTerminalHostAttachmentInfo, readTerminalHostAttachmentInfo } from '@/terminal/attachment/terminalAttachmentInfo';
import type { NativeAgentRuntimeSessionFixtureParams as HostSessionRuntimeFactoryParams } from './nativeAgentSession.composed.testkit';
import { createNativeAgentSessionPublications } from './nativeAgentSessionPublications';
import { applySessionRuntimeControls } from '@/api/session/sessionRuntimeControls';
import { registerSessionControlHandlers } from '@/rpc/handlers/sessionControls';
import type { SessionRuntimeControls } from '@/rpc/handlers/sessionControls';
import type { PermissionModeQueuedPrompt, PermissionModeQueuedPromptMode } from '@/agent/runtime/permissions/queuedPrompt';
import { createStablePluginStorageService } from '@/plugins/runtime/context/storage';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import { createPluginInvocationLogger } from '@/plugins/runtime/invocation/services/logger';
import { withCodexNativeAttachFixture } from '../../../../../../../packages/plugins/codex/src/agent/runtime/appServer/runtime.nativeAttach.test-support';
import { createAdmittedPluginRuntimeFixture as createCodexBootstrapAdmittedRuntime } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController as codexBootstrapController } from '@/plugins/runtime/reload/singleton';
import { createCodexForegroundConnectedAccountFixture } from '@/daemon/agentRuntime/prepareForegroundAdmission.codexConnectedServices.testkit';
import { prepareDaemonConnectedServices } from '@/daemon/spawn/prepareDaemonConnectedServices';
import { resolveSpawnChildEnvironment } from '@/daemon/spawn/resolveSpawnChildEnvironment';
import { resolveExplicitSpawnScopedEnvironmentFromProcessEnv } from '@/daemon/spawn/spawnExplicitEnvKeysMarker';
import { reconcileAgentSessionScopedEnvironment } from '@/session/runtime/control/sessionControlEnvironment';
import { resolveRunnerAgentSessionDescriptorForLease } from '@/daemon/spawn/prepareAgentRuntimeSessionBridge';
import { readAgentStartupFailureDetails as readCodexBootstrapFailureDetails } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { managedServiceHandle } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly.managedServices.testkit';
import { resolveCodexAttachTarget, createCodexAttachArgs, resolveCodexAttachReachability } from '../../../../../../../packages/plugins/codex/src/agent/surfaces/sessions/attachDescriptor';
import { resolveOpenCodeAttachTarget, createOpenCodeAttachArgs, resolveOpenCodeAttachReachability } from '../../../../../../../packages/plugins/opencode/src/agent/surfaces/sessions/attach/descriptor';
import { createNativeAgentRuntimeSessionPlanFixture as createNativeAgentRuntimeSessionPlan, createNativeSessionClientTestPort, createExternalContributionFixtures, createLease, createSessionHostServiceOwners, createNativeAgentLaunchPreparationFixture } from './nativeAgentSession.composed.testkit';
import { projectManifestAgentContribution } from '@/plugins/projection/registry/projectManifestAgentContribution';
import { createClaudeExternalSessionsContribution } from '../../../../../../../packages/plugins/claude/src/agent/surfaces/sessions/external/contribution';
import { PLUGIN_MANIFEST as CLAUDE_ACCOUNTING_MANIFEST } from '../../../../../../../packages/plugins/claude/src/manifest';
import { createBoundedAgentExternalSessionsContribution } from '@/session/external/agentExternalSessionsInvocation';
import { createAgentExternalSessionsExecutionSurface } from '@/agent/runtime/registry/agentExternalSessionsExecutionSurface';
import { resolveExternalSessionSourceFromAgentProjection } from '@/plugins/projection/registry/externalSessionSources';
import { deriveNativeUsageAccountingIdentity, deriveNativeUsageOverlapIdentity } from '@/usage/collector/nativeUsageAccountingIdentity';
import { getSessionCommittedTranscriptLocalIds, loadCommittedTranscriptLocalIdBaseline } from '@happier-dev/agent-session-host/committedTranscriptLocalIdBaseline';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import { createBlockingApprovalCoordinator } from '@happier-dev/protocol/actions/blockingApprovalCoordinator';
import { ApprovalRequestSchema, type ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { decideApprovalRequestTransition } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { SdkErrorCode } from "@modelcontextprotocol/server";

it.each([undefined, []])('omits MCP servers without probing them when deny allows no tools (%j)', async (allowedTools) => {
    const policy = { unlistedTools: 'deny' as const, allowedTools };
    // The real OS boundary would reject this server if launch resolution probed it.
    const servers = { unavailable: { command: join(process.cwd(), 'no-tools-mcp-must-not-start') } };
    const result = await resolveAgentSessionMcpLaunchConfigs(servers, policy);
    expect(result).toBeUndefined();
    const { processOverrides, mcpOverrides } = buildCodexAppServerConfigOverrides(result ?? {}, policy);
    expect(processOverrides).toContain('features.shell_tool=false');
    expect(processOverrides).toContain('web_search="disabled"');
    expect(mcpOverrides).toEqual([]);
});

it('requires an MCP catalog when a denied-by-default recipe lists a server tool', async () => {
    await expect(resolveAgentSessionMcpLaunchConfigs({
        unavailable: { command: join(process.cwd(), 'no-tools-mcp-must-not-start') },
    }, {
        unlistedTools: 'deny', allowedTools: ['mcp__unavailable__*'],
    })).rejects.toMatchObject({ name: 'McpServerProbeError', phase: 'connect' });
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

// The terminal launcher runs as its own Node process and needs its workspace imports.
// Shipped builds bundle them. A source checkout without built packages has none, so
// this OS boundary starts the bundled launcher, made from the current source.
const bundledTerminalLauncher = vi.hoisted(() => ({ name: 'terminal_launch_spec_runner.cjs', path: '' }));
vi.mock('node:child_process', async (importOriginal) => {
    const childProcess = await importOriginal<typeof import('node:child_process')>();
    return {
        ...childProcess,
        spawn: new Proxy(childProcess.spawn, {
            apply(spawnProcess, self, [command, args, ...rest]) {
                const launches = Array.isArray(args) && String(args[0]).endsWith(bundledTerminalLauncher.name);
                return Reflect.apply(spawnProcess, self,
                    [command, launches ? [bundledTerminalLauncher.path, ...args.slice(1)] : args, ...rest]);
            },
        }),
    };
});
let disposeTerminalLauncher: (() => Promise<void>) | undefined;
beforeAll(async () => {
    const launcher = await createBundledTerminalLauncher();
    disposeTerminalLauncher = launcher.dispose;
    bundledTerminalLauncher.path = launcher.path;
});
afterAll(async () => { await disposeTerminalLauncher?.(); });

function isProtocolJsonObject(
    value: ProtocolJsonValue,
): value is Readonly<Record<string, ProtocolJsonValue>> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function loadRealPluginFunction<T>(
    relativeRepoPath: string,
    exportName: string,
): Promise<T> {
    const loader = createJiti(import.meta.url, {
        fsCache: false,
        moduleCache: true,
        interopDefault: false,
    });
    const module = await loader.import(resolve(
        dirname(fileURLToPath(import.meta.url)),
        '../../../../../../../',
        relativeRepoPath,
    )) as Readonly<Record<string, unknown>>;
    const value = module[exportName];
    if (typeof value !== 'function') {
        throw new Error(`Real plugin function '${exportName}' is unavailable`);
    }
    return value as T;
}

const credentials: Credentials = {
    token: 'test-token',
    encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) },
};

type NativeAgentSessionOperationsTestDirectFacets = Omit<
    NonNullable<Parameters<typeof createNativeAgentSessionOperationsBase>[7]>,
    'cancellation' | 'configuration' | 'compaction'
>;

type NativeAgentSessionOperationsTestArguments = [
    disposeRuntimeScope?: Parameters<typeof createNativeAgentSessionOperationsBase>[2],
    expectedProviderSessionId?: Parameters<typeof createNativeAgentSessionOperationsBase>[3],
    usagePublisher?: Parameters<typeof createNativeAgentSessionOperationsBase>[4],
    initialConfiguration?: Parameters<typeof createNativeAgentSessionOperationsBase>[5],
    abortSessionScope?: Parameters<typeof createNativeAgentSessionOperationsBase>[6],
    directFacets?: NativeAgentSessionOperationsTestDirectFacets,
    publications?: Parameters<typeof createNativeAgentSessionOperationsBase>[8],
    initialRollbackTurns?: Parameters<typeof createNativeAgentSessionOperationsBase>[9],
    interactionLifecycle?: Parameters<typeof createNativeAgentSessionOperationsBase>[10],
    sanitizeDisposeError?: Parameters<typeof createNativeAgentSessionOperationsBase>[11],
    authorizeNewTurn?: Parameters<typeof createNativeAgentSessionOperationsBase>[12],
    bindActiveTurnAdmissionWitnessReader?: Parameters<typeof createNativeAgentSessionOperationsBase>[13],
    toolExecutionLifecycle?: Parameters<typeof createNativeAgentSessionOperationsBase>[14],
    runtimeIncarnationId?: Parameters<typeof createNativeAgentSessionOperationsBase>[15],
];

function createNativeAgentSessionOperations(
    session: AgentSessionRuntime,
    expectedSessionId: string,
    ...args: NativeAgentSessionOperationsTestArguments
): ReturnType<typeof createNativeAgentSessionOperationsBase> {
    const [
        disposeRuntimeScope,
        expectedProviderSessionId,
        usagePublisher,
        initialConfiguration,
        abortSessionScope,
        suppliedDirectFacets,
        publications,
        initialRollbackTurns,
        interactionLifecycle,
        sanitizeDisposeError,
        authorizeNewTurn,
        bindActiveTurnAdmissionWitnessReader,
        toolExecutionLifecycle,
        runtimeIncarnationId,
    ] = args;
    const capabilities: AgentSessionCapabilities = suppliedDirectFacets?.capabilities ?? {
        open: ['create'],
        delivery: ['newTurn'],
        cancel: typeof session.cancel === 'function',
        ...(typeof session.updateConfiguration === 'function'
            ? { configuration: true }
            : {}),
        ...(typeof session.compact === 'function'
            ? { compaction: { events: true, manual: true } }
            : {}),
    };
    const cancellation = capabilities.cancel === true
        ? (() => {
            const cancel = session.cancel;
            if (typeof cancel !== 'function') {
                throw new Error('cancel-capable test session must implement cancel');
            }
            return {
                declared: true as const,
                cancel: (request: Parameters<typeof cancel>[0], options?: Parameters<typeof cancel>[1]) =>
                    cancel.call(session, request, options),
            };
        })()
        : { declared: false as const };
    const configuration = capabilities.configuration === true
        ? (() => {
            const updateConfiguration = session.updateConfiguration;
            if (typeof updateConfiguration !== 'function') {
                throw new Error('configuration-capable test session must implement updateConfiguration');
            }
            return {
                declared: true as const,
                updateConfiguration: (request: Parameters<typeof updateConfiguration>[0]) =>
                    updateConfiguration.call(session, request),
            };
        })()
        : { declared: false as const };
    const capability = readEffectiveAgentSessionCompactionCapability({
        declaredCapability: capabilities.compaction,
        publishedSessionCapabilities: session.runtimeCapabilities?.sessionCapabilities,
    });
    const compaction = capability?.manual === true || capability?.idle?.mode === 'host'
        ? (() => {
            const compact = session.compact;
            if (typeof compact !== 'function') {
                throw new Error('compact-capable test session must implement compact');
            }
            return {
                capability,
                compact: (request: Parameters<typeof compact>[0], options?: Parameters<typeof compact>[1]) =>
                    options === undefined ? compact.call(session, request) : compact.call(session, request, options),
            };
        })()
        : { capability };
    return createNativeAgentSessionOperationsBase(
        session,
        expectedSessionId,
        disposeRuntimeScope,
        expectedProviderSessionId,
        usagePublisher,
        initialConfiguration,
        abortSessionScope,
        {
            ...suppliedDirectFacets,
            // The SDK boundary fixture needs the same native identity that catalog publication consumes.
            context: suppliedDirectFacets?.context ?? { agent: { id: 'acme-agent' } } as AgentSessionRuntimeContext,
            cwd: suppliedDirectFacets?.cwd ?? '/repo',
            connectedAccounts: suppliedDirectFacets?.connectedAccounts ?? [],
            capabilities,
            cancellation,
            configuration,
            compaction,
        },
        publications,
        initialRollbackTurns,
        interactionLifecycle,
        sanitizeDisposeError,
        authorizeNewTurn,
        bindActiveTurnAdmissionWitnessReader,
        toolExecutionLifecycle,
        runtimeIncarnationId,
    );
}

function requireActiveTurnAdmissionWitnessReader(
    reader: (() => NativeAgentNewTurnAdmissionWitness | null) | null,
): () => NativeAgentNewTurnAdmissionWitness | null {
    if (!reader) {
        throw new Error('expected active-turn admission witness reader');
    }
    return reader;
}

type CommittedUserMessageSeqObserverFixture = {
    current: ((input: Readonly<{ localId: string; seq: number }>) => void) | null;
};

function notifyCommittedUserMessageSeq(
    observer: CommittedUserMessageSeqObserverFixture,
    input: Readonly<{ localId: string; seq: number }>,
): void {
    const listener = observer.current;
    if (listener !== null) listener(input);
}

function providerBindingMetadata(connectionId: string, modelId: string) {
    return {
        v: 1 as const,
        connectionId: ProviderConnectionIdSchema.parse(connectionId),
        contributionKey: 'provider.test',
        connectionRevision: 1,
        model: { id: modelId, name: modelId },
        protocol: 'openai-responses' as const,
        materialization: 'engineConfig' as const,
        adapterBindingKey: 'provider-test',
        compatibilityFingerprint: 'compatibility:v1:test',
        bindingSecurityFingerprint: 'binding-security:v1:test',
        displaySnapshot: {
            providerName: 'Test Provider',
            connectionName: 'Test connection',
            connectionRole: 'default' as const,
            connectionDisplayNameMode: 'automatic' as const,
        },
    };
}

function externalProviderBindingMetadata(
    connectionId: string,
    modelId: string,
    agentTargetKey: `backend:${string}`,
    materialization: 'engineConfig' | 'configFile' = 'engineConfig',
) {
    return {
        ...providerBindingMetadata(connectionId, modelId),
        materialization,
        contributionKey: 'plugin.openrouter/openrouter',
        adapterBindingKey: 'openrouter',
        runtimeBindingBasis: {
            v: 1 as const,
            deployment: { kind: 'external' as const },
            agentTargetKey,
            connectionId: ProviderConnectionIdSchema.parse(connectionId),
            contributionKey: 'plugin.openrouter/openrouter',
            endpoint: {
                endpointTemplateId: 'responses',
                normalizedUrl: 'https://provider.example/v1',
                protocol: 'openai-responses' as const,
                publicHeaders: {},
            },
            runtimeCredentialTransport: null,
            prepared: {
                v: 1 as const,
                materialization,
                adapterBindingKey: 'openrouter',
            },
            adapterVersion: 1,
            credentialAuthorization: {
                connectionSecurityFingerprint: 'connection-security-v1',
                grantFingerprint: 'grant-v1',
                selectedSecretBindingId: null,
                selectedSecretRecordFingerprint: null,
            },
            agentSupport: {
                acceptsProtocols: ['openai-responses' as const],
                required: {},
                credentialSupport: {
                    supportsNoAuth: true,
                    apiKeyTransports: [],
                },
                authIsolation: {
                    suppressConnectedServiceIds: [],
                    ownedEnvKeys: ['HAPPIER_CODEX_PROVIDER_API_KEY'],
                },
                materialization,
                applyPolicy: 'live' as const,
                supportsFreeformModelIds: true,
            },
        },
    };
}

function managedProviderBindingMetadata(
    connectionId: string,
    modelId: string,
    agentTargetKey: `backend:${string}`,
) {
    const {
        adapterBindingKey: _adapterBindingKey,
        ...base
    } = providerBindingMetadata(connectionId, modelId);
    const purposeBindings = { v: 1 as const, bindings: [] };
    return {
        ...base,
        contributionKey: 'acme.providers/gateway',
        materialization: 'spawnEnv' as const,
        managedPurposeBindings: purposeBindings,
        runtimeBindingBasis: ProviderRuntimeBindingBasisV1Schema.parse({
            v: 1 as const,
            deployment: {
                kind: 'managedLocal' as const,
                implementationIdentity: {
                    pluginId: 'acme.providers',
                    localId: 'gateway',
                },
                managedRuntime: {
                    kind: 'managed' as const,
                    dependencies: [],
                    endpointTemplateIds: ['responses'],
                    connectedAccounts: [],
                    requestAuthUses: [],
                },
                purposeBindings,
            },
            agentTargetKey,
            connectionId: ProviderConnectionIdSchema.parse(connectionId),
            contributionKey: 'acme.providers/gateway',
            endpoint: {
                endpointTemplateId: 'responses',
                protocol: 'openai-responses' as const,
                publicHeaders: {},
            },
            runtimeCredentialTransport: null,
            prepared: {
                v: 1 as const,
                materialization: 'spawnEnv' as const,
            },
            adapterVersion: 1,
            credentialAuthorization: {
                connectionSecurityFingerprint: 'connection-security-v1',
                grantFingerprint: 'grant-v1',
            },
            agentSupport: {
                acceptsProtocols: ['openai-responses' as const],
                required: {},
                credentialSupport: {
                    supportsNoAuth: true,
                    apiKeyTransports: [],
                },
                authIsolation: {
                    suppressConnectedServiceIds: [],
                    ownedEnvKeys: [],
                },
                materialization: 'spawnEnv' as const,
                applyPolicy: 'restart_session' as const,
                supportsFreeformModelIds: true,
            },
        }),
    };
}

function readHostServices(context: AgentSessionRuntimeContext): HostPluginServices {
    // The public Agent context deliberately omits host-only session services.
    return context.services as HostPluginServices;
}

function createWorkflowRunSystemRecordPayload() {
    return {
        v: 1,
        projectionVersion: 1,
        runId: 'workflow-native-1',
        backendId: 'claude',
        agentId: 'claude',
        title: 'Native workflow',
        status: 'active',
        workflowToolUseId: 'workflow-native-1',
        recordRevision: '1',
        updatedAt: 123,
        totalAgents: 0,
        completedAgents: 0,
        phases: [],
        agents: [],
    } as const;
}

function createWorkflowActivityHeadline() {
    return {
        v: 1,
        backendId: 'claude',
        agentId: 'claude',
        updatedAt: 124,
        primaryRunId: 'workflow-native-1',
        activeRuns: [{
            runId: 'workflow-native-1',
            title: 'Native workflow',
            status: 'active',
            workflowToolUseId: 'workflow-native-1',
            updatedAt: 123,
            recordRevision: '1',
            recordUpdatedAt: 123,
            totalAgents: 0,
            completedAgents: 0,
        }],
    } as const;
}

function createClaudeSettingsFixture(signal: AbortSignal, readValues: () => Record<string, ProtocolJsonValue>) {
    const pluginId = CLAUDE_ACCOUNTING_MANIFEST.id;
    const host = createStablePluginSettingsHost({
        declarations: (CLAUDE_ACCOUNTING_MANIFEST.contributes.settings ?? []).map(contribution => ({
            pluginId, contribution: PluginSettingsContributionV2Schema.parse(contribution),
        })),
        broker: createStablePluginEventsBroker(),
        // The persisted Account record is the controlled boundary; scope/defaults stay real.
        recordStore: createAccountSettingsBackedSettingsRecordStore({ async bindOperation() { return {
            async readRecord() { return { status: 'present' as const, revision: 1, values: readValues() }; },
            async writeRecord() { throw new Error('This fixture must not write Account settings'); },
        }; } }),
    });
    const settings = host.bind({ plugin: { id: pluginId, version: '0.0.0' },
        contribution: { id: 'claude', qualifiedId: `${pluginId}/agents/claude` },
        occurrenceId: 'claude-settings-fixture', correlationId: 'claude-settings-fixture',
        surface: 'agent', signal, isOccurrenceCurrent: () => !signal.aborted,
    });
    if (!settings) throw new Error('The declared Claude Account settings did not bind');
    return settings;
}

function createAgentActivityHeadline() {
    return {
        v: 1,
        backendId: 'claude',
        agentId: 'claude',
        updatedAt: 124,
        primaryEntryId: 'workflow_run:workflow-native-1',
        activeEntries: [{
            entryId: 'workflow_run:workflow-native-1',
            kind: 'workflow_run',
            title: 'Native workflow',
            status: 'running',
            updatedAt: 123,
            runId: 'workflow-native-1',
            recordRevision: '1',
        }],
    } as const;
}

/** Session launch secrets register in their hosted Session scope, as a runner's Session runtime does. */
function inHostedSession<T>(run: () => Promise<T>): Promise<T> {
    return runAddedHostedSession({ environment: process.env, workingDirectory: process.cwd(), end: () => {} }, run);
}

describe('native Agent session host adapter', () => {
    it('settles exact Claude queued custody after an intervening native terminal turn', async () => {
        const terminal = createClaudeTerminalHostFixture();
        let screen = 'Starting Claude…';
        const captureInputState = vi.fn(async () => ({
            stable: true, currentInput: screen, observedAt: Date.now(),
        }));
        const ctx = createClaudePluginContextFixture({ ...terminal.service, captureInputState }, createClaudeEventsFixture().service);
        const operations = createClaudeUnifiedTerminalTurnOperations({
            ctx, directory: '/tmp/claude-project', happierSessionId: 'claude-pending-overlap',
            hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
        });
        const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
            kind: 'create', sessionId: 'claude-pending-overlap', cwd: '/tmp/claude-project',
        }, { session: { services: {
            activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
        } } } as unknown as AgentSessionRuntimeContext);
        const runtime = createNativeAgentSessionOperations(session, 'claude-pending-overlap');
        const outcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome(outcome => { outcomes.push(outcome); });
        runtime.subscribeRuntimeEvents(() => undefined);
        try {
            await runtime.sendTurnPrompt('queued prompt', { localId: 'queued-input', turnId: 'queued-host-turn' });
            expect(terminal.service.injectUserPrompt).not.toHaveBeenCalled();
            const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
            if (!hook) throw new Error('native hook transport was not registered');
            const nativeSessionId = 'queued-overlap-native';
            await hook(nativeSessionId, { hook_event_name: 'SessionStart', session_id: nativeSessionId,
                source: 'startup', transcript_path: '/tmp/queued-overlap-native.jsonl' });
            await hook(nativeSessionId, { hook_event_name: 'UserPromptSubmit', session_id: nativeSessionId,
                prompt: 'different native prompt' });
            screen = ['──────────────────────────────', '❯ ', '──────────────────────────────'].join('\n');
            await hook(nativeSessionId, { hook_event_name: 'Stop', session_id: nativeSessionId });
            await vi.waitFor(() => expect(terminal.service.injectUserPrompt).toHaveBeenCalled(), { timeout: 3_000 });
            await hook(nativeSessionId, { hook_event_name: 'UserPromptSubmit', session_id: nativeSessionId,
                prompt: 'queued prompt' });
            expect(outcomes).toMatchObject([
                { type: 'input-accepted', localId: 'queued-input', delivery: { kind: 'newTurn', turnId: 'queued-host-turn' } },
            ]);
            expect(runtime.readTurnStartingInputId?.('queued-host-turn')).toBe('queued-input');
            await hook(nativeSessionId, { hook_event_name: 'Stop', session_id: nativeSessionId });
            await expect(runtime.waitForTurnCompletion({ timeoutMs: null })).resolves.toBeUndefined();
        } finally {
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    it('refuses an identity-less Codex credential before native login or turn submission', async () => {
        await withCodexNativeAttachFixture(async ({ runtime, requests }) => {
            const session = createCodexNativeAppServerSessionRuntime(runtime, 'identity-less-guard');
            try {
                await expect(session.send({
                    inputIds: ['identity-less-input'], input: { text: 'Reply OK.' },
                    delivery: { kind: 'newTurn', turnId: 'identity-less-turn' },
                })).resolves.toMatchObject({
                    status: 'rejected', retryable: false,
                    diagnostic: { code: 'codex_refresh_free_auth_unsupported', details: {
                        failureCause: { phase: 'authentication', reason: 'provider_account_identity_unavailable' },
                    } },
                });
                expect(requests.some(request => request.method === 'account/login/start' || request.method === 'turn/start')).toBe(false);
            } finally { await session.dispose(); }
        }, {
            processEnv: { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([
                { kind: 'profile', serviceId: 'openai-codex', profileId: 'identity-less' },
            ]) },
            // The host SDK native-file bridge is the filesystem boundary; parsing and refusal stay real.
            runtimeAuthHost: {
                nativeHome: { readFiles: async () => ({ 'auth.json': new TextEncoder().encode(JSON.stringify(buildCodexCloudAuthFile({
                    accessToken: 'fixture-access', idToken: null, accountId: null, lastRefreshIso: '2026-10-30T00:00:00.000Z',
                }))) }) },
                refreshRuntimeAuth: async () => { throw new Error('Identity-less startup must refuse before refresh'); },
            },
        });
    });

    it.each([false, true, 'identity-less'] as const)('opens materialized Codex authentication through the real retained runner bootstrap (leaf prepared control: %s)', async leafPreparedControl => {
        let phase = 'admitted fixture';
        onTestFailed(() => { console.info('Codex bootstrap phase', { leafPreparedControl, phase }); });
        await withTempDir('codex-retained-bootstrap-auth-', async directory => {
            const account = await createCodexForegroundConnectedAccountFixture();
            const admitted = await createCodexBootstrapAdmittedRuntime({ happyHomeDir: directory, controller: codexBootstrapController,
                runtimeOptions: account.runtimeOptions });
            let connected: Extract<Awaited<ReturnType<typeof prepareDaemonConnectedServices>>, { ok: true }> | undefined;
            let issued: Awaited<ReturnType<typeof createRunnerAgentSessionBootstrapAuthorization>> | undefined;
            let source: Awaited<ReturnType<typeof createRunnerAgentSessionRuntimeBootstrap>> = null;
            const generation = new AbortController();
            const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
            const command = `${process.execPath} ${join(cliRoot, 'src/index.ts')}`;
            // Process identity is an OS boundary; no ambient environment or real credential is inspected.
            const identitySpy = vi.spyOn(processIdentity, 'readProcessIdentityByPid').mockResolvedValue({
                pid: process.pid, processStartTimeMs: 1, command,
            });
            try {
                phase = 'connected-account materialization';
                await account.dependenciesFor(admitted.registry, directory);
                const prepared = await prepareDaemonConnectedServices({
                    options: { directory, connectedServices: account.connectedServices },
                    normalizedExistingSessionId: '', requestedSessionId: 'codex-bootstrap-auth', effectiveResume: '',
                    catalogAgentId: 'codex', credentials: account.credentials, api: account.api,
                    activeServerDir: join(directory, 'server'), connectedServicesMaterializationBaseDir: join(directory, 'materialized'),
                    connectedServiceRefreshCoordinator: null, connectedAccountsOwner: account.owner,
                    activatePurposeBindings: account.owner.activatePurposeBindings,
                    processEnv: {}, pluginRuntimeRegistry: admitted.registry,
                });
                if (!prepared.ok) {
                    expect({ code: prepared.result.errorCode, reason: prepared.result.errorMessage }).toEqual({ code: null, reason: null });
                }
                if (!prepared.ok) throw new Error('Real Connected Account preparation refused the fixture');
                connected = prepared;
                phase = 'runner bootstrap';
                const child = await resolveSpawnChildEnvironment({
                    options: prepared.options, profileEnvironmentVariables: {}, daemonSpawnHooks: null,
                    processEnv: {}, connectedServiceAuth: prepared.auth,
                    logDebug() {}, logInfo() {}, logWarn() {},
                });
                expect(child.ok).toBe(true);
                if (!child.ok) throw new Error('Real child environment refused the fixture');
                const scoped = resolveExplicitSpawnScopedEnvironmentFromProcessEnv(child.extraEnvForChild);
                const environmentVariables = reconcileAgentSessionScopedEnvironment({
                    environment: scoped?.env ?? {}, trustedDaemonTransport: true,
                });
                // Discriminator (1): assert only names/equality, never print materialized credential bytes.
                expect(Object.hasOwn(environmentVariables, 'CODEX_HOME')).toBe(true);
                expect(environmentVariables.CODEX_HOME === prepared.auth?.env.CODEX_HOME).toBe(true);
                if (leafPreparedControl === 'identity-less') {
                    // Corrupt only the temporary native file at the filesystem boundary:
                    // a materialized selection cannot stand in for a missing provider identity.
                    await writeFile(join(environmentVariables.CODEX_HOME!, 'auth.json'), JSON.stringify(buildCodexCloudAuthFile({
                        accessToken: 'work-access', idToken: null, accountId: null,
                        lastRefreshIso: '2026-10-30T00:00:00.000Z',
                    })));
                }
                const descriptor = await resolveRunnerAgentSessionDescriptorForLease({
                    target: { kind: 'backend', sourceKind: 'built_in', backendId: 'codex' }, lease: admitted.lease,
                });
                if (!descriptor) throw new Error('Real Codex runner descriptor missing');
                const retainedAgent = admitted.registry.agentRuntimesByAgentId.get('codex')?.sessionRunnerFactoryBinding;
                if (!retainedAgent) throw new Error('Real Codex retained binding missing');
                issued = await createRunnerAgentSessionBootstrapAuthorization({
                    happyHomeDir: directory, publicReleaseRing: 'stable', descriptor,
                    launch: { runtimeDescriptorV1: { v: 1, agentId: 'codex', agent: {} },
                        ...(prepared.sessionConnectedAccounts ? { sessionConnectedAccounts: [...prepared.sessionConnectedAccounts] } : {}) },
                });
                await publishAgentRuntimeDaemonServiceAuthority({
                    happyHomeDir: directory, publicReleaseRing: 'stable', path: issued.authorization.authorityFilePath,
                    sessionId: 'codex-bootstrap-auth', retainedAgent,
                    runner: { pid: process.pid, processStartTimeMs: 1, processCommandHash: hashProcessCommand(command),
                        snapshotIdentity: `path:${cliRoot}` }, httpPort: 43123,
                });
                source = await createRunnerAgentSessionRuntimeBootstrap({
                    happyHomeDir: directory, publicReleaseRing: 'stable', ...issued.authorization,
                });
                if (!source) throw new Error('Real Codex runner bootstrap missing');
                const bootstrap = source;
                await withCodexNativeAttachFixture(async fixture => {
                    phase = 'prepared-leaf control';
                    // Constructed ordering control only: the false case retains production ordering.
                    if (leafPreparedControl === true) {
                        await bootstrap.prepareForSession!({ sessionId: 'codex-bootstrap-auth', signal: generation.signal });
                        await bootstrap.createRuntime({ signal: generation.signal });
                    }
                    phase = 'native host plan';
                    let openFacts: Readonly<{ hasCODEX_HOME: boolean; materializedHomeMatches: boolean; descriptorBeforeFactory: boolean }> | null = null;
                    const plan = await createNativeAgentRuntimeSessionPlan({
                        identity: bootstrap.identity, createRuntime: async input => {
                            phase = 'retained runtime factory';
                            const runtime = await bootstrap.createRuntime(input);
                            phase = 'native context';
                            return runtime;
                        },
                        authorizeNewTurn: bootstrap.authorizeNewTurn,
                        prepareRuntimeSource: bootstrap.prepareForSession, retireRuntimeSource: bootstrap.retire,
                        generationSignal: generation.signal,
                        agent: bootstrap.agentContribution,
                        externalSessionHostOperations: bootstrap.externalSessionHostOperations,
                        executionSurfaces: { externalSession: bootstrap.retainedExternalSessionProviderOps },
                        backend: projectEngineRuntimeContributionFromAgent(bootstrap.agentContribution, 'codex'),
                        sessionInput: buildPluginSessionBindingInput({ credentials: account.credentials, directory,
                            backendTarget: { kind: 'backend', backendId: 'codex' },
                            modelSelection: { v: 1, updatedAt: 1, ref: {
                                agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'fixture-model',
                            } },
                            environmentVariables, unsetEnvironmentVariables: scoped?.unsetEnvKeys,
                            resolveLateEnvironment: async () => ({ environmentVariables, unsetEnvironmentVariables: [],
                                sensitiveEnvironmentVariableNames: [], sessionConnectedAccounts: prepared.sessionConnectedAccounts }),
                        }),
                        // Native process and file logging are the substituted system boundaries.
                        createInvocationServices: async input => {
                            phase = 'native services/open';
                            openFacts = {
                                hasCODEX_HOME: Object.hasOwn(input.environment ?? {}, 'CODEX_HOME'),
                                materializedHomeMatches: input.environment?.CODEX_HOME === prepared.auth?.env.CODEX_HOME,
                                descriptorBeforeFactory: typeof bootstrap.agentContribution.catalogEntry?.getConnectedServiceStateSharingDescriptor === 'function',
                            };
                            return { ...createUnavailablePluginServices(), exec: fixture.exec,
                                logger: { debug() {}, info() {}, warn() {}, error() {}, diagnostic() {} } };
                        },
                        createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                    });
                    phase = 'native host open';
                    const session = createNativeSessionClientTestPort('codex-bootstrap-auth');
                    const opening = plan.config.createSessionRuntime({
                        directory, metadata: {}, machineId: 'machine-1', session,
                        transcriptSession: {}, messageBuffer: {}, mcpServers: {},
                        agentEnvironment: { HAPPIER_SESSION_MCP_CONTEXT_FILE: join(directory, 'mcp-context.json') },
                        permissionHandler: createProviderEnforcedPermissionHandler({ session: session as never, logPrefix: 'codex-bootstrap-auth' }),
                        getPermissionMode: () => 'read-only', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
                    } as never).catch(error => {
                        console.info('Codex bootstrap discriminator', { leafPreparedControl, ...(openFacts ?? {}),
                            descriptorAfterFactory: typeof bootstrap.agentContribution.catalogEntry?.getConnectedServiceStateSharingDescriptor === 'function',
                            reason: readCodexBootstrapFailureDetails(error)?.reason ?? null });
                        throw error;
                    });
                    if (leafPreparedControl === 'identity-less') {
                        const failure = await opening.then(() => { throw new Error('Identity-less native authentication was accepted'); }, error => error);
                        expect(failure).toMatchObject({ code: 'codex_refresh_free_auth_unsupported' });
                        expect(readCodexBootstrapFailureDetails(failure)).toEqual({ reason: 'provider_account_identity_unavailable' });
                        expect(fixture.requests.some(request => request.method === 'account/login/start' || request.method === 'thread/start')).toBe(false);
                        return;
                    }
                    const opened = await opening;
                    try {
                        expect(fixture.requests.find(request => request.method === 'account/login/start')?.params)
                            .toMatchObject({ type: 'chatgptAuthTokens', chatgptAccountId: 'work-account' });
                    } finally { await opened.operations.resetOrDisposeRuntime(); }
                });
            } finally {
                phase = `cleanup after ${phase}`;
                generation.abort();
                await source?.retire?.();
                await issued?.cleanupBootstrapFile();
                await connected?.auth?.cleanupOnExit?.();
                await connected?.auth?.materializationPurposeLease?.dispose();
                await account.cleanup();
                await admitted.dispose();
                identitySpy.mockRestore();
            }
        });
    });

    it.each(['fresh', 'resume', 'respawn', 'runtime-recovery', 'runtime-recovery-authority-missing', 'prompt-failure', 'claim-rejected', 'mcp-before-open', 'cancel-before-open'] as const)(
        'claims the real runner bootstrap before startup contributions (%s)', async (scenario) => {
        await withTempDir('native-runner-startup-authority-', async (temporaryDirectory) => {
            const directory = await realpath(temporaryDirectory);
            const pluginId = 'acme.startup-authority';
            const localAgentId = 'fixture';
            const agentId = `${pluginId}/${localAgentId}`;
            const sessionId = 'session-startup-authority';
            const definition = PluginAgentContributionV2Schema.parse({
                id: localAgentId, title: 'Startup authority fixture', runtime: { kind: 'custom' }, primary: 'sessions',
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false,
                    startupInstructions: { versions: [1], revisionChanges: 'resume' } } },
            });
            await mkdir(join(directory, '.happier-plugin'));
            await writeFile(join(directory, '.happier-plugin', 'plugin.json'), JSON.stringify(createPluginManifestV2Fixture({
                id: pluginId, contributes: { agents: [definition] },
            })));
            // A real retained plugin leaf: construction and open use the production loader.
            await writeFile(join(directory, 'runtime.mjs'), `export async function createRuntime() {
                return { sessions: { async open(request) { return {
                    getSessionId() { return request.providerSessionId ?? 'native-created'; },
                    async send() { return { status: 'admitted' }; },
                    watch() { return { dispose() {} }; }, async dispose() {}
                }; } } };
            }`);
            // External runner code is admitted as an immutable installed generation;
            // development custody is reserved for the executing first-party source tree.
            const paths = resolvePluginStorePaths({ happyHomeDir: directory });
            const record = await createImmutablePluginGenerationRecordFromSource({
                pluginId, sourceRootPath: directory, manifestRelativePath: '.happier-plugin/plugin.json',
                distribution: { kind: 'localPath', canonicalPath: directory },
                updatePolicy: 'allowed', createdAtMs: 1,
            });
            await prepareImmutablePluginGeneration({ paths, sourceRootPath: directory, record });
            const locator = { module: './runtime.mjs', export: 'createRuntime', runtimeApiVersion: 1 as const };
            await persistValidatedAgentSessionRunnerFactories({ paths, record, manifestAuthority: 'external',
                factories: [{ localAgentId, locator, normalizedModulePath: 'runtime.mjs', loadMode: 'immutable-js' }],
            });
            const sourceCustody = { kind: 'managed' as const, immutableGenerationId: record.immutableGenerationId,
                installSource: 'localPath' as const };
            const issued = await createRunnerAgentSessionBootstrapAuthorization({
                happyHomeDir: directory, publicReleaseRing: 'stable', descriptor: {
                    v: 1, pluginId, pluginVersion: '1.0.0', agentId, backendId: agentId,
                    occurrenceId: 'startup-authority-occurrence', sourceCustody,
                    agentDeclaration: { provenance: 'external', source: { kind: 'path' }, definition },
                },
            });
            const command = '/runtime/node /runtime/.runner-snapshots/startup-authority/package-dist/index.mjs';
            // OS process inventory and daemon HTTP are the only substituted system boundaries.
            const identitySpy = vi.spyOn(processIdentity, 'readProcessIdentityByPid').mockResolvedValue({
                pid: process.pid, processStartTimeMs: 1, command,
            });
            const events: string[] = [];
            const daemonHttp = vi.spyOn(daemonControlHttp, 'readDaemonControlHttpResponse').mockImplementation(async input => {
                const request = AgentRuntimeDaemonServiceRequestV1Schema.parse(input.body);
                expect(request.context.sessionId).toBe(sessionId);
                if (request.operation.kind === 'mcp.request_auth.open') {
                    events.push('daemon-mcp');
                    return { ok: true, status: 200, body: JSON.stringify({ ok: true, result: { kind: 'mcp.request_auth',
                        capabilityFile: join(directory, 'mcp-capability.json'), resource: request.operation.resource } }) };
                }
                if (request.operation.kind === 'mcp.request_auth.close') {
                    return { ok: true, status: 200, body: JSON.stringify({ ok: true, result: { kind: 'mcp.request_auth.closed' } }) };
                }
                expect(request.operation.kind).toBe('turn_contributions.resolve');
                events.push('daemon-prompt');
                return { ok: true, status: 200, body: JSON.stringify({ ok: true, result: {
                    kind: 'turn_contributions', status: 'resolved',
                    contributions: { kind: 'prompt', promptAssetBlocks: [], toolPromptContributions: [] },
                } }) };
            });
            const generation = new AbortController();
            let source: Awaited<ReturnType<typeof createRunnerAgentSessionRuntimeBootstrap>> = null;
            try {
                await publishAgentRuntimeDaemonServiceAuthority({
                    happyHomeDir: directory, publicReleaseRing: 'stable', path: issued.authorization.authorityFilePath,
                    sessionId: scenario === 'claim-rejected' ? 'another-session' : sessionId,
                    runner: { pid: process.pid, processStartTimeMs: 1, processCommandHash: hashProcessCommand(command),
                        snapshotIdentity: 'snapshot:startup-authority' },
                    retainedAgent: { v: 1, pluginId, pluginVersion: '1.0.0', agentId, localAgentId, sourceCustody,
                        locator,
                        normalizedModulePath: 'runtime.mjs', loadMode: 'immutable-js' },
                    httpPort: 43123,
                });
                source = await createRunnerAgentSessionRuntimeBootstrap({
                    happyHomeDir: directory, publicReleaseRing: 'stable', ...issued.authorization,
                });
                if (!source?.daemonTurnContributionsBridge) throw new Error('Expected a real runner bootstrap');
                const bootstrap = source;
                await expect(bootstrap.daemonTurnContributionsBridge!.resolvePrompt({ sessionId }))
                    .rejects.toThrow('Runner Agent session runtime authority has not been claimed');
                const plan = await createNativeAgentRuntimeSessionPlan({
                    identity: bootstrap.identity, createRuntime: bootstrap.createRuntime,
                    authorizeNewTurn: bootstrap.authorizeNewTurn,
                    prepareRuntimeSource: async (input) => {
                        await bootstrap.prepareForSession!(input);
                        events.push('claim');
                    },
                    retireRuntimeSource: bootstrap.retire,
                    generationSignal: generation.signal,
                    agent: bootstrap.agentContribution,
                    backend: projectEngineRuntimeContributionFromAgent(bootstrap.agentContribution, agentId),
                    createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                    sessionInput: buildPluginSessionBindingInput({ credentials, directory,
                        ...(scenario === 'mcp-before-open' ? { resolveLateEnvironment: async () => {
                            events.push('late-environment');
                            return { environmentVariables: {}, unsetEnvironmentVariables: [], sensitiveEnvironmentVariableNames: [] };
                        } } : {}),
                        ...(scenario === 'resume' || scenario === 'respawn' ? { resume: 'native-resume' } : {}),
                        ...(scenario === 'respawn' ? { existingSessionId: sessionId, startedBy: 'daemon' as const } : {}),
                    }),
                });
                if (!plan.config.createSessionRuntime) throw new Error('Expected native Session construction');
                const promptFailure = new Error('startup contribution failed');
                const hostRuntimeParams = {
                    directory, metadata: {}, machineId: 'machine-1', session: createNativeSessionClientTestPort(sessionId),
                    transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
                    getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
                    resolveFreshSessionSystemPrompt: async ({ signal }: { signal: AbortSignal }) => {
                        await bootstrap.daemonTurnContributionsBridge!.resolvePrompt({ sessionId, signal });
                        if (scenario === 'prompt-failure') throw promptFailure;
                        return 'Use the claimed startup instructions.';
                    },
                };
                if (scenario === 'mcp-before-open' || scenario === 'cancel-before-open') {
                    await plan.config.lifecycleHooks?.onSessionInitialized?.({
                        session: hostRuntimeParams.session, opts: {}, metadata: {}, attachedToExistingSession: false,
                        machineId: 'machine-1', signal: generation.signal,
                    } as never);
                    if (scenario === 'cancel-before-open') {
                        expect(bootstrap.identity.isCurrent()).toBe(true);
                        generation.abort();
                        await vi.waitFor(() => expect(bootstrap.identity.isCurrent()).toBe(false));
                        expect(events).toEqual(['claim']);
                        return;
                    }
                    await expect(bootstrap.daemonTurnContributionsBridge!.mcpRequestAuth!.open({
                        serverId: 'oauth-server', resource: 'https://mcp.fixture.test/mcp', materializationId: 'startup-mcp',
                    })).resolves.toMatchObject({ resource: 'https://mcp.fixture.test/mcp' });
                    expect(events).toEqual(['late-environment', 'claim', 'daemon-mcp']);
                }
                const create = plan.config.createSessionRuntime(hostRuntimeParams as never);
                if (scenario === 'claim-rejected') {
                    await expect(create).rejects.toThrow('Runner Agent canonical session authority is unavailable');
                    expect(events).toEqual([]);
                } else if (scenario === 'prompt-failure') {
                    await expect(create).rejects.toBe(promptFailure);
                    expect(bootstrap.identity.isCurrent()).toBe(false);
                    expect(events).toEqual(['claim', 'daemon-prompt']);
                } else {
                    const created = await create;
                    expect(created.operations.readSessionStartupInstructions?.()?.instructions).toBe('Use the claimed startup instructions.');
                    expect(events).toEqual(scenario === 'mcp-before-open'
                        ? ['late-environment', 'claim', 'daemon-mcp', 'daemon-prompt'] : ['claim', 'daemon-prompt']);
                    await created.operations.resetOrDisposeRuntime();
                    if (scenario === 'runtime-recovery' || scenario === 'runtime-recovery-authority-missing') {
                        expect(bootstrap.identity.isCurrent()).toBe(false);
                        if (scenario === 'runtime-recovery-authority-missing') {
                            await rm(issued.authorization.authorityFilePath);
                            await expect(plan.config.createSessionRuntime(hostRuntimeParams as never))
                                .rejects.toThrow('Runner Agent canonical session authority is unavailable');
                            expect(bootstrap.identity.isCurrent()).toBe(false);
                            expect(events).toEqual(['claim', 'daemon-prompt']);
                            return;
                        }
                        const recovered = await plan.config.createSessionRuntime(hostRuntimeParams as never);
                        expect(bootstrap.identity.isCurrent()).toBe(true);
                        expect(recovered.operations.readSessionStartupInstructions?.()?.instructions)
                            .toBe('Use the claimed startup instructions.');
                        expect(events).toEqual(['claim', 'daemon-prompt', 'claim', 'daemon-prompt']);
                        await recovered.operations.resetOrDisposeRuntime('session_closed');
                    }
                }
            } finally {
                generation.abort();
                await source?.retire?.();
                await issued.cleanupBootstrapFile();
                daemonHttp.mockRestore();
                identitySpy.mockRestore();
            }
        });
    });

    it.skipIf(process.platform === 'win32').each(['codex', 'opencode'] as const)(
        'presents the real selected optional provider Session and retains its exact remote identity after client close (%s)', async agentId => {
        await withTempDir('native-selected-optional-provider-', async directory => await withHerdrApi(async api => {
            api.setServerVersion('0.9.3');
            const previousHome = happierConfiguration.happyHomeDir;
            const previousBinary = process.env.HERDR_BIN_PATH;
            const generation = new AbortController();
            const nativeRecord = join(directory, 'native.jsonl');
            const nativePath = join(directory, 'native-client');
            const diagnostic = vi.spyOn(logger, 'infoFile');
            const herdrPath = join(directory, 'herdr');
            const providerSessionId = agentId === 'codex' ? 'fresh-thread' : 'oc-session-zero-turn';
            const baseUrl = 'http://127.0.0.1:49211';
            const requests: Array<{ path: string; method: string }> = [];
            const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
            const stopRuntimeSubscriptions: Array<() => void> = [];
            let managedServerDisposed = false;
            const native: { child: ChildProcess | null } = { child: null };
            let nativePid: number | null = null;
            let loop: Promise<void> | null = null;
            let loopFailure: unknown;
            const opened: { runtime: Awaited<ReturnType<NonNullable<Awaited<ReturnType<typeof createNativeAgentRuntimeSessionPlan>>['config']['createSessionRuntime']>>> | null } = { runtime: null };
            const session = createMutableApiSessionClientFixture({ sessionId: 'selected-optional-happier', metadata: createTestMetadata({ flavor: agentId, path: directory }) });
            const managed = managedServiceHandle({ baseUrl, onDispose() { managedServerDisposed = true; }, async request(input) {
                const path = input.pathAndQuery.split('?')[0]!;
                requests.push({ path, method: input.method ?? 'GET' });
                if (path === '/api/event') return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'text/event-stream' },
                    body: new ReadableStream<Uint8Array>({ start(controller) { streams.push(controller); } }) };
                const legacyHealth = path === '/global/health';
                const value = path === '/api/health' ? { healthy: true }
                    : path === '/api/session' ? { data: { id: providerSessionId } }
                    : path === `/api/session/${providerSessionId}` ? { data: { id: providerSessionId, model: null, agent: 'build' } }
                    : path === `/api/session/${providerSessionId}/message` ? { data: [], hasMore: false }
                    : path === '/api/model' || path === '/api/provider' || path === '/api/agent' ? { data: [] } : {};
                return { ok: !legacyHealth, status: legacyHealth ? 404 : 200, statusText: legacyHealth ? 'Not Found' : 'OK',
                    headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(value)).body };
            } });
            try {
                Object.assign(happierConfiguration, { happyHomeDir: directory });
                process.env.HERDR_BIN_PATH = herdrPath;
                // The actual native executable/Herdr socket are external process boundaries. No vendor turn is submitted.
                await writeFile(nativePath, `#!${process.execPath}\nconst fs=require('node:fs');\nif(process.argv.includes('--version')){console.log(${JSON.stringify(agentId === 'codex' ? 'codex-cli 0.159.2' : '2.0.15')});process.exit(0)}\nfs.appendFileSync(${JSON.stringify(nativeRecord)},JSON.stringify({pid:process.pid,argv:process.argv.slice(2)})+'\\n');\nprocess.on('SIGINT',()=>process.exit(0));process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000);\n`, { mode: 0o755 });
                await writeFile(herdrPath, `#!${process.execPath}\nif(process.argv.includes('--version'))console.log('herdr 0.9.3');else console.log(${JSON.stringify(JSON.stringify({ sessions: [{ name: 'selected-optional', socket_path: api.socketPath, running: true }] }))});\n`, { mode: 0o755 });
                api.beforeResponse.set('layout.apply', () => {
                    const command = api.requests.at(-1)?.params.root as { command: string[] };
                    native.child = spawn(command.command[0]!, command.command.slice(1), { stdio: 'ignore', detached: true });
                });
                api.beforeResponse.set('pane.close', async () => {
                    if (native.child) await terminateProcessTree(native.child, { ownedProcessGroup: true });
                });
                const baseServices = createUnavailablePluginServices();
                const runProvider = async (exec: HostPluginServices['exec'], endpoints: readonly string[] = []) => {
                    const manifest = agentId === 'codex'
                        ? (await import('../../../../../../../packages/plugins/codex/src/manifest')).PLUGIN_MANIFEST
                        : (await import('../../../../../../../packages/plugins/opencode/src/manifest')).PLUGIN_MANIFEST;
                    const definition = PluginAgentContributionV2Schema.parse(manifest.contributes.agents?.[0]);
                    const pluginId = `happier.agent.${agentId}`;
                    const external = createExternalContributionFixtures(agentId);
                    const backend = { ...external.backend, pluginId, provenance: 'first_party' as const, source: { kind: 'bundled' as const } };
                    const agent = { ...external.agent, pluginId, provenance: 'first_party' as const, source: { kind: 'bundled' as const }, richDefinition: { provenance: 'first_party' as const, definition } };
                    const owners = createRealNativeHostOwners({ runtimeRegistry: null, runtimeAuthority: { runtimeCapabilities: [] }, identity: { pluginId, agentId, occurrenceId: 'selected-optional', isCurrent: () => !generation.signal.aborted },
                        backend, agent, hostSession: { session, machineId: 'selected-machine', permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[selected-optional]' }) },
                        sessionId: session.sessionId, directory, happyHomeDir: directory, signal: generation.signal });
                    const runtimePath = agentId === 'codex'
                        ? '../../../../../../../packages/plugins/codex/src/agent/runtime/engine.ts'
                        : '../../../../../../../packages/plugins/opencode/src/agent/runtime/nativeRuntime.ts';
                    // Vitest loads the actual source without adding a second package's source graph to CLI compilation.
                    const factories: Readonly<Record<string, AgentRuntimeFactory>> = await import(runtimePath);
                    const factory = factories[agentId === 'codex' ? 'createCodexAgentRuntime' : 'createOpenCodeAgentRuntime'];
                    if (!factory) throw new Error('Actual selected Agent runtime factory is unavailable');
                    const nativeRuntime = await factory({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: agentId }, signal: generation.signal });
                    if (!nativeRuntime.sessions?.open) throw new Error('Actual selected Agent runtime omitted its Session surface');
                    const launchPreparation = await createNativeAgentLaunchPreparationFixture();
                    const hostExec = createStablePluginExecService({ signal: generation.signal,
                        requesterIdentity: launchPreparation.requesterIdentity,
                        isOccurrenceCurrent: () => !generation.signal.aborted,
                        resolveExecutable: async () => { throw new Error('Native attach already resolved its executable'); },
                        resolvePath: async () => directory,
                        prepareAgentNativeLaunch: launchPreparation.prepare(directory, generation.signal),
                    });
                    // Only the vendor process/client transport uses the existing boundary fixture.
                    // The native host captures attach authority from its genuine Exec producer.
                    const runtime: AgentRuntime = { ...nativeRuntime, sessions: { ...nativeRuntime.sessions,
                        open: (request, context) => nativeRuntime.sessions!.open!(request, {
                            ...context, services: { ...context.services, exec },
                        }),
                    } };
                    if (!runtime.sessions?.resolveTerminalPresentation) throw new Error('The actual optional provider omitted its selected presentation');
                    const selected = await runtime.sessions.resolveTerminalPresentation({ cwd: directory, requestedHost: 'herdr', runtimeDescriptorV1: {
                        v: 1, agentId, agent: { backendMode: agentId === 'codex' ? 'appServer' : 'server' },
                    } }, { settings: baseServices.settings, features: owners.features });
                    expect(selected).toMatchObject({ kind: 'provider_attach', startingMode: 'terminal' });
                    const attach = agentId === 'codex' ? createProviderCliAttachSurface({ agentId,
                        resolveTarget: resolveCodexAttachTarget, createArgs: createCodexAttachArgs, resolveReachability: resolveCodexAttachReachability,
                        resolveLaunchSpec: () => ({ source: 'managed', resolvedPath: nativePath, command: nativePath, args: [] }),
                    }) : createProviderCliAttachSurface({ agentId,
                        resolveTarget: resolveOpenCodeAttachTarget, createArgs: createOpenCodeAttachArgs, resolveReachability: resolveOpenCodeAttachReachability,
                        cliVersionArgs: ['--version'], readFallbackServerBaseUrl: async ({ sessionId }) => {
                            expect(sessionId).toBe(session.sessionId);
                            return managed.snapshot().baseUrl ?? null;
                        }, managedServiceTargetBaseUrl: target => target.baseUrl,
                        managedServiceCredentialEnvironmentKey: 'OPENCODE_SERVER_PASSWORD',
                        resolveLaunchSpec: () => ({ source: 'managed', resolvedPath: nativePath, command: nativePath, args: [] }),
                    });
                    const binding = buildPluginSessionBindingInput({ credentials, directory, startedBy: 'daemon', startingMode: selected.startingMode,
                        terminalRuntime: { mode: 'plain', requested: 'herdr', herdrSessionName: 'selected-optional', herdrSocketPath: api.socketPath },
                        ...(agentId === 'opencode' ? { sessionConfigOptionOverrides: { v: 1 as const, updatedAt: 1,
                            overrides: { opencodeCliGeneration: { value: 'v2', updatedAt: 1 } } } } : {}),
                        backendTarget: { kind: 'backend', backendId: agentId }, environmentVariables: { CODEX_HOME: join(directory, 'codex-home') } });
                    const plan = await createNativeAgentRuntimeSessionPlan({ runtime, lease: { ...createLease(agentId), pluginId }, backend, agent,
                        sessionInput: { ...binding, bootstrap: { ...binding.bootstrap, runtimeDescriptorV1: selected.runtimeDescriptorV1 } },
                        executionSurfaces: { ...createEmptyBackendExecutionSurfaces(), attach }, generationSignal: generation.signal,
                        createSessionHostServiceOwners: () => owners,
                        reportSessionMetadataToDaemon: async () => {},
                        resolveProviderCliAttachManagedServiceAccess: async input => {
                            expect(input.sessionId).toBe(session.sessionId);
                            if (input.targetBaseUrl !== undefined) expect(input.targetBaseUrl).toBe(baseUrl);
                            return { baseUrl, childEnvironment: { OPENCODE_SERVER_PASSWORD: 'fixture-owned-password' }, async request(request) {
                                const response = await managed.request({ method: 'GET', pathAndQuery: request.pathAndQuery });
                                return { ok: response.ok };
                            } };
                        },
                        createInvocationServices: async () => ({ ...baseServices, exec: hostExec,
                            logger: createPluginInvocationLogger({ seed: { plugin: { id: pluginId, version: '0.0.0' }, contribution: { id: agentId, qualifiedId: `${pluginId}/agents/${agentId}` }, occurrenceId: 'selected-optional', correlationId: session.sessionId, surface: 'agent', signal: generation.signal, isOccurrenceCurrent: () => !generation.signal.aborted }, sink: { write(record) { logger.infoFile('Selected optional provider fixture', record); } } }),
                            managedServices: { ...baseServices.managedServices, supervise: async () => managed },
                            connectedAccounts: { ...baseServices.connectedAccounts, getBinding: async () => null, watch: (_purpose, listener) => { queueMicrotask(() => { void listener({ kind: 'resync', authorityChanged: false }); }); return { dispose() {} }; } },
                        }),
                    });
                    const params: HostSessionRuntimeFactoryParams = { directory, metadata: session.getMetadataSnapshot()!, machineId: 'selected-machine', agentTargetKey: `backend:${agentId}`, session, transcriptSession: session,
                        messageQueue: new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode), messageBuffer: new MessageBuffer(), mcpServers: {}, permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[selected-optional]' }),
                        getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false, runnerProcessIdentity: null, startupModelSelection: null,
                        async runWithTerminalModelSelection() {
                            throw new Error('Optional provider preparation must not enter exclusive terminal model selection');
                        } };
                    const created = await plan.config.createSessionRuntime!(params);
                    opened.runtime = created;
                    const runtimeEvents: AgentSessionRuntimeEvent[] = [];
                    // The normal host subscribes before running the mode loop; this real public
                    // subscription also supplies canonical native identity to the control owner.
                    stopRuntimeSubscriptions.push(created.operations.subscribeRuntimeEvents(event => { runtimeEvents.push(event); }));
                    if (agentId === 'codex') {
                        const controls: SessionRuntimeControls = {};
                        applySessionRuntimeControls(controls, created.nativeRuntime ?? null);
                        registerSessionControlHandlers(session.rpcHandlerManager, {
                            sessionRuntimeControls: controls, getSessionMetadata: () => session.getMetadataSnapshot(),
                        });
                        const initialReceipt = await session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {});
                        expect(initialReceipt).toHaveProperty('workState');
                        const initial = SessionWorkStateGetResponseV1Schema.parse(initialReceipt);
                        expect(initial.workState?.items ?? []).toEqual([]);
                        const set = SessionWorkStateGetResponseV1Schema.parse(await session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the first ordinary input available' }));
                        expect(set).toMatchObject({ workState: { items: [expect.objectContaining({
                            kind: 'goal', title: 'Keep the first ordinary input available', status: 'active',
                        })] } });
                        const read = SessionWorkStateGetResponseV1Schema.parse(await session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}));
                        expect(read).toMatchObject({ workState: { items: [expect.objectContaining({
                            title: 'Keep the first ordinary input available',
                        })] } });
                    }
                    if (!created.terminalRemoteModeLoop) throw new Error('Actual optional provider omitted its shared mode owner');
                    loop = runTerminalRemoteSessionModeLoop(created.terminalRemoteModeLoop).then(() => undefined).catch(error => { loopFailure = error; });
                    await vi.waitFor(() => expect(session.rpcHandlerManager.hasHandler('switch')).toBe(true));
                    const switched = await session.rpcHandlerManager.invokeLocal('switch', { to: 'local' });
                    const failure = diagnostic.mock.calls.find(([message]) => String(message).includes('restoration failed'));
                    expect(switched, JSON.stringify(failure)).toBe(true);
                    await vi.waitFor(() => {
                        expect(diagnostic.mock.calls.filter(([message]) => String(message).includes('restoration failed'))).toEqual([]);
                        expect(session.__getAgentState().localControl).toMatchObject({ attached: true, canDetach: true, remoteWritable: true, topology: 'shared' });
                    });
                    await vi.waitFor(async () => expect((await readFile(nativeRecord, 'utf8')).trim()).not.toBe(''));
                    const records: unknown[] = (await readFile(nativeRecord, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
                    expect(records).toHaveLength(1);
                    expect(created.operations.readSessionIdentity()).toEqual({ sessionId: providerSessionId });
                    expect(runtimeEvents).toContainEqual(expect.objectContaining({ kind: 'provider-session-id', providerSessionId }));
                    const record = records[0];
                    if (!record || typeof record !== 'object' || !('pid' in record) || typeof record.pid !== 'number') throw new Error('The optional native executable did not report its actual process');
                    nativePid = record.pid;
                    expect(record).toMatchObject({ argv: agentId === 'codex'
                        ? ['--remote', endpoints[0], '--cd', directory, 'resume', providerSessionId]
                        : ['--server', baseUrl, '--session', providerSessionId, directory] });
                    expect(api.requests.filter(request => request.method === 'layout.apply')).toHaveLength(1);
                    const attachment = await readTerminalHostAttachmentInfo({ happyHomeDir: launchPreparation.happyHomeDir, sessionId: session.sessionId });
                    if (!attachment || attachment.version !== 2) throw new Error('The optional client did not publish owned host custody');
                    // A native pane closing is an external process/socket event. The daemon's actual
                    // exact-host supervisor produces the metadata notification consumed by the mode owner.
                    // Herdr owns the pane's entire process group, not just the launcher root PID.
                    if (!native.child) throw new Error('Herdr did not launch the optional client');
                    await terminateProcessTree(native.child, { ownedProcessGroup: true });
                    api.panes.clear();
                    await expect(superviseDisconnectedTerminalHostCandidate({
                        candidate: { sessionId: session.sessionId, trackingKey: legacyPidSessionTrackingKey(process.pid),
                            pid: process.pid, happyHomeDir: launchPreparation.happyHomeDir,
                            attachmentId: attachment.attachmentId, handle: attachment.handle, terminalMode: 'herdr' },
                        terminalHostAdapters: { herdr: createHerdrTerminalHostAdapter({ binary: herdrPath,
                            sessionName: 'selected-optional', socketPath: api.socketPath,
                            actionTimeoutMs: HERDR_ACTION_TIMEOUT_MS, startupTimeoutMs: HERDR_STARTUP_TIMEOUT_MS }) },
                        // No daemon actor or accepted spawn marker is created by this process fixture.
                        removeSessionMarker: async () => {},
                        retireExactTerminalControlServiceability: async fact => {
                            await session.updateMetadata(metadata => {
                                if (!metadata) throw new Error('The admitted Session metadata disappeared');
                                const retired = clearTerminalControlServiceabilityProjection({ metadata,
                                    retiredAttachmentId: fact.attachmentInfo.attachmentId,
                                    retiredAt: Date.now(), terminalMode: fact.terminalMode });
                                return { ...metadata, terminal: SessionTerminalMetadataSchema.parse(retired.terminal) };
                            });
                        },
                    })).resolves.toEqual({ state: 'stopped' });
                    await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, canDetach: false, remoteWritable: true }));
                    expect(await readTerminalHostAttachmentInfo({ happyHomeDir: launchPreparation.happyHomeDir, sessionId: session.sessionId })).toBeNull();
                    const capturedPid = nativePid;
                    await vi.waitFor(() => expect(() => process.kill(capturedPid!, 0)).toThrow());
                    expect(managedServerDisposed).toBe(false);
                    await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_PROVIDER_CLI_ATTACH_PREPARE,
                        { providerSessionId })).resolves.toEqual({ ok: true, providerSessionId });
                    expect(api.requests.filter(request => request.method === 'layout.apply')).toHaveLength(1);
                    expect(requests.some(request => request.path.endsWith('/prompt'))).toBe(false);
                    if (agentId === 'opencode') expect(requests.filter(request => request.path === '/api/session' && request.method === 'POST')).toHaveLength(1);
                    expect(loopFailure).toBeUndefined();
                };
                if (agentId === 'codex') await withCodexNativeAttachFixture(async fixture => {
                    try {
                        await runProvider({ ...baseServices.exec, ...fixture.exec }, fixture.endpoints);
                        expect(fixture.requests.filter(request => request.method === 'thread/start')).toHaveLength(1);
                        expect(fixture.requests.some(request => request.method === 'turn/start')).toBe(false);
                    } finally {
                        // The native Session must release its sockets before its external server fixture closes.
                        generation.abort();
                        await opened.runtime?.operations.resetOrDisposeRuntime();
                        await loop;
                    }
                });
                else await runProvider({ ...baseServices.exec, systemTools: { ...baseServices.exec.systemTools, resolve: async () => ({ executable: { kind: 'systemTool', id: 'opencode-cli' }, executablePath: nativePath }) } });
            } finally {
                diagnostic.mockRestore();
                for (const stop of stopRuntimeSubscriptions) stop();
                generation.abort();
                try {
                    await opened.runtime?.operations.resetOrDisposeRuntime();
                    await loop;
                } finally {
                    try {
                        for (const controller of streams) { try { controller.close(); } catch { /* The real consumer already cancelled the stream. */ } }
                        if (native.child) await terminateProcessTree(native.child, { ownedProcessGroup: true });
                        if (nativePid) { try { process.kill(nativePid, 'SIGKILL'); } catch { /* The exact owned child already exited. */ } }
                    }
                    finally {
                        try { await session.close(); }
                        finally {
                            Object.assign(happierConfiguration, { happyHomeDir: previousHome });
                            if (previousBinary === undefined) delete process.env.HERDR_BIN_PATH;
                            else process.env.HERDR_BIN_PATH = previousBinary;
                        }
                    }
                }
            }
        }));
    });
    it.skipIf(process.platform === 'win32').each(['unified', 'sdk', 'sdk-goal-first', 'sdk-goal-first-failed', 'sdk-goal-first-stop', 'sdk-startup-goal-replacement', 'sdk-startup-goal-stop', 'sdk-inflight-goal', 'sdk-inflight-goal-stop', 'sdk-inflight-goal-wrong-echo', 'sdk-sentinel-before-echo',
        'sdk-history-active', 'sdk-history-cancelled', 'sdk-history-complete', 'sdk-history-failed', 'sdk-history-wrong-echo'] as const)('prepares the captured Claude Session through its real host owner (%s)', async scenario => {
        const selectedMode = scenario === 'unified' ? 'unified' : 'sdk';
        await withTempDir('native-selected-claude-host-', async directory => await withHerdrApi(async api => {
            api.setServerVersion('0.9.3');
            const nativeRecord = join(directory, 'native.jsonl');
            const nativePath = join(directory, 'claude-fixture');
            const diagnostic = vi.spyOn(logger, 'infoFile');
            const protocolWarnings = vi.spyOn(logger, 'warn');
            const herdrPath = join(directory, 'herdr-fixture');
            // These executables are the genuine OS/third-party CLI boundary. No provider request is made.
            await writeFile(nativePath, `#!${process.execPath}\nconst fs=require('node:fs');\nif(process.argv.includes('--version')){console.log('2.1.287 (Claude Code)');process.exit(0)}\nif(process.argv.includes('--help')){console.log('--effort --system-prompt-snapshot');process.exit(0)}\nfs.appendFileSync(${JSON.stringify(nativeRecord)},JSON.stringify({pid:process.pid,argv:process.argv.slice(2),configDir:process.env.CLAUDE_CONFIG_DIR})+'\\n');\nprocess.on('SIGINT',()=>process.exit(0));process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000);\n`, { mode: 0o755 });
            await writeFile(herdrPath, `#!${process.execPath}\nif(process.argv.includes('--version'))console.log('herdr 0.9.3');else console.log(${JSON.stringify(JSON.stringify({ sessions: [{ name: 'selected-test', socket_path: api.socketPath, running: true }] }))});\n`, { mode: 0o755 });
            const previous = { ...process.env };
            const generation = new AbortController();
            let nativePid: number | null = null;
            let modeLoopRun: Promise<void> | null = null;
            let loopFailure: unknown;
            let closeSession: (() => Promise<void>) | null = null;
            let daemonFacets: Awaited<ReturnType<typeof createRunnerAgentDaemonFacets>> | null = null;
            let stopRuntimeEvents: (() => void) | null = null;
            const followedProviders: string[] = [];
            const closedFollows = new Map<string, () => void>();
            const sdkListeners = new Set<Parameters<PluginProtocolClientHandle<'jsonStream'>['client']['subscribe']>[0]>();
            const sdkUserPrompts: ProtocolJsonValue[] = [];
            const pendingSdkGoalResults: Array<(fail?: boolean) => Promise<void>> = [];
            const pendingSdkPersonResults: Array<() => Promise<void>> = [];
            const startupGoal: { publish?: () => Promise<void> } = {};
            const claudeEvents: AgentSessionRuntimeEvent[] = [];
            const sdkHook: { current: Readonly<{ port: number; secret: string }> | null } = { current: null };
            const capturedTranscript = join(directory, 'claude-home', 'projects', 'captured-project', 'exact-sdk-native-conversation.jsonl');
            await mkdir(dirname(capturedTranscript), { recursive: true });
            const historicalGoal = scenario.startsWith('sdk-history-');
            const goalRow = (uuid: string, met = false) => ({ type: 'attachment', uuid,
                sessionId: 'exact-sdk-native-conversation', timestamp: new Date().toISOString(),
                attachment: { type: 'goal_status', met, sentinel: true, condition: 'Keep the native objective' } });
            await writeFile(capturedTranscript, historicalGoal
                ? `${JSON.stringify({ ...goalRow('historical-goal-before-this-command', scenario === 'sdk-history-cancelled'), timestamp: '2026-01-01T00:00:00.000Z' })}\n` : '');
            const createSdkClient = (): PluginProtocolClientHandle<'jsonStream'> => {
                let settleSdkExit: ((result: Awaited<ReturnType<PluginProtocolClientHandle<'jsonStream'>['wait']>>) => void) | undefined;
                const sdkExit = new Promise<Awaited<ReturnType<PluginProtocolClientHandle<'jsonStream'>['wait']>>>(resolve => { settleSdkExit = resolve; });
                const disposeSdk = async () => { settleSdkExit?.({ stdout: new Uint8Array(), stderr: new Uint8Array(), stdoutTruncated: false, stderrTruncated: false,
                    termination: { requestedBy: { kind: 'none' }, observed: { kind: 'exit', exitCode: 0 } } }); };
                const emitSdk = async (record: ProtocolJsonValue) => { await Promise.all([...sdkListeners].map(listener => listener(record))); };
                return {
                    client: {
                        async write(record) {
                            if (!isProtocolJsonObject(record)) throw new Error('Expected SDK record');
                            if (record.type === 'control_request') {
                                if (typeof record.request_id !== 'string') throw new Error('Expected SDK control request id');
                                await emitSdk({ type: 'control_response', response: { subtype: 'success', request_id: record.request_id, response: {} } });
                            } else if (record.type === 'user') {
                                sdkUserPrompts.push(record);
                                // The query accepts input only on Claude's native replayed user acknowledgment.
                                await emitSdk({ ...record, isReplay: true, parent_tool_use_id: null });
                                const hook = sdkHook.current;
                                if (!hook) throw new Error('The real SDK Session hook server was not started');
                                const response = await fetch(`http://127.0.0.1:${hook.port}/hook/session-start`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-happier-hook-secret': hook.secret },
                                    body: JSON.stringify({ hook_event_name: 'SessionStart', source: 'resume', session_id: 'exact-sdk-native-conversation', transcript_path: capturedTranscript, cwd: directory }) });
                                expect(response.ok).toBe(true);
                                if (!isProtocolJsonObject(record.message) || typeof record.message.content !== 'string') throw new Error('Expected native SDK prompt text');
                                const prompt = record.message.content;
                                const accepted = await fetch(`http://127.0.0.1:${hook.port}/hook/session-start`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-happier-hook-secret': hook.secret },
                                    body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'exact-sdk-native-conversation', prompt }) });
                                expect(accepted.ok).toBe(true);
                                // Native slash commands persist command markup, rather than the literal SDK input.
                                const nativePrompt = prompt.startsWith('/goal ')
                                    ? `<command-name>/goal</command-name>\n<command-message>goal</command-message>\n<command-args>${prompt.slice('/goal '.length)}</command-args>` : prompt;
                                // Real Claude writes the Set sentinel before its supplied user UUID echo.
                                const sentinelBeforeEcho = (['sdk', 'sdk-sentinel-before-echo'].includes(scenario) || scenario.startsWith('sdk-goal-first')) && prompt.startsWith('/goal ') && prompt !== '/goal clear';
                                if (sentinelBeforeEcho) {
                                    await appendFile(capturedTranscript, `${JSON.stringify(goalRow(`native-sentinel-${sdkUserPrompts.length}`))}\n`);
                                }
                                await appendFile(capturedTranscript, `${JSON.stringify({ type: 'user', uuid: scenario.endsWith('wrong-echo') && prompt.startsWith('/goal ') ? 'misbound-command-echo' : record.uuid,
                                    ...(sentinelBeforeEcho ? { parentUuid: `native-sentinel-${sdkUserPrompts.length}` } : {}),
                                    sessionId: 'exact-sdk-native-conversation', timestamp: new Date().toISOString(), message: { role: 'user', content: nativePrompt } })}\n`);
                                if (!historicalGoal && !sentinelBeforeEcho && prompt.startsWith('/goal ') && prompt !== '/goal clear') {
                                    const publish = async () => { await appendFile(capturedTranscript, `${JSON.stringify({ type: 'attachment', uuid: `native-goal-${sdkUserPrompts.length}`, sessionId: 'exact-sdk-native-conversation', timestamp: new Date().toISOString(), attachment: { type: 'goal_status', met: false, ...(!sentinelBeforeEcho ? { sentinel: true } : {}), condition: prompt.slice('/goal '.length) } })}\n`); };
                                    if (scenario === 'sdk-startup-goal-replacement' || scenario === 'sdk-startup-goal-stop') startupGoal.publish = publish;
                                    else await publish();
                                }
                                await emitSdk({ type: 'system', subtype: 'init', session_id: 'exact-sdk-native-conversation', tools: [], mcp_servers: [], slash_commands: ['goal'] });
                                const isGoalSet = prompt.startsWith('/goal ') && prompt !== '/goal clear';
                                const complete = async (fail = false) => { await emitSdk({ type: 'result', subtype: fail ? 'error_during_execution' : 'success', is_error: fail,
                                    ...(fail ? { errors: ['Native Goal failed'] } : isGoalSet ? { result: 'Native Goal Set completed' } : {}),
                                    session_id: 'exact-sdk-native-conversation', num_turns: 1, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1 }); };
                                // Claude can keep pursuing an installed Goal after its native
                                // goal_status has been written. Hold that native work open.
                                if (isGoalSet) pendingSdkGoalResults.push(complete);
                                else if (scenario.startsWith('sdk-inflight-') && !prompt.startsWith('/goal ')) pendingSdkPersonResults.push(complete);
                                else await complete();
                            }
                        },
                        subscribe(listener) { sdkListeners.add(listener); return { dispose() { sdkListeners.delete(listener); } }; },
                        dispose: disposeSdk,
                    },
                    process: { async write() {}, async closeStdin() {}, async waitForExit() { return (await this.wait()).termination; },
                    wait: () => sdkExit, onOutput: () => ({ dispose() {} }), dispose: disposeSdk },
                    wait: () => sdkExit, dispose: disposeSdk,
                };
            };
            let created: Awaited<ReturnType<NonNullable<Awaited<ReturnType<typeof createNativeAgentRuntimeSessionPlan>>['config']['createSessionRuntime']>>> | null = null;
            try {
                process.env.HAPPIER_CLAUDE_PATH = nativePath;
                process.env.HERDR_BIN_PATH = herdrPath;
                process.env.HAPPIER_FEATURE_AGENTS_CLAUDE_UNIFIED_TERMINAL__ENABLED = '1';
                process.env.HAPPIER_FEATURE_SESSIONS_DIRECT__ENABLED = '1';
                const manifestModule = await import('../../../../../../../packages/plugins/claude/src/manifest');
                const definition = PluginAgentContributionV2Schema.parse(manifestModule.PLUGIN_MANIFEST.contributes.agents?.[0]);
                const pluginId = 'happier.agent.claude';
                const base = createExternalContributionFixtures('claude');
                const backend = { ...base.backend, pluginId, provenance: 'first_party' as const, source: { kind: 'bundled' as const } };
                const agent = { ...base.agent, pluginId, provenance: 'first_party' as const, source: { kind: 'bundled' as const }, richDefinition: { provenance: 'first_party' as const, definition } };
                let selectedSetting = selectedMode === 'unified';
                const invocationSeed = { plugin: { id: pluginId, version: '0.0.0' }, contribution: { id: 'claude', qualifiedId: `${pluginId}/agents/claude` }, occurrenceId: 'selected-host-test', correlationId: 'selected-host-test', surface: 'agent' as const, signal: generation.signal, isOccurrenceCurrent: () => !generation.signal.aborted };
                const settings = createClaudeSettingsFixture(generation.signal, () => ({ claudeUnifiedTerminalEnabled: selectedSetting }));
                const storage = createStablePluginStorageService({ pluginId, paths: resolvePluginStorePaths({ happyHomeDir: directory }), sessionId: 'selected-host-happier', occurrenceId: invocationSeed.occurrenceId, signal: generation.signal, isOccurrenceCurrent: invocationSeed.isOccurrenceCurrent });
                const invocationLogger = createPluginInvocationLogger({ seed: invocationSeed, sink: { write(record) { logger.infoFile('Selected-Claude fixture diagnostic', record); } } });
                const runtimePath = '../../../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime.ts';
                const { createClaudeAgentRuntime: factory }: Readonly<{ createClaudeAgentRuntime: AgentRuntimeFactory }> = await import(runtimePath);
                const nativeRuntime = await factory({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: 'claude' }, signal: generation.signal });
                const runtime: AgentRuntime = selectedMode === 'sdk' ? { ...nativeRuntime, sessions: { ...nativeRuntime.sessions,
                    // Substitute only the vendor JSON-stream transport. The host retains
                    // the genuine Exec service that issues native attach authority.
                    open: (request, context) => nativeRuntime.sessions!.open!(request, {
                        ...context, services: { ...context.services, exec: { ...context.services.exec,
                            systemTools: { ...context.services.exec.systemTools, resolve: async () => ({ executable: { kind: 'systemTool' as const, id: 'claude-cli' }, executablePath: nativePath }) },
                            clients: { spawn: async () => createSdkClient() } as unknown as HostPluginServices['exec']['clients'],
                        } },
                    }),
                } } : nativeRuntime;
                const sessionId = 'selected-host-happier';
                const attachment = await writeTerminalHostAttachmentInfo({ happyHomeDir: directory, sessionId, lifecycle: 'borrowed', handle: { kind: 'herdr', sessionName: 'selected-test', socketPath: api.socketPath, terminalId: 'p1', paneId: 'p1', attachMetadata: { attachStrategy: 'terminal_host', topology: 'shared', locality: 'same_machine', liveProbe: 'required' } } });
                const terminal = buildTerminalMetadataFromHostHandle(attachment.handle);
                const metadata = createTestMetadata({ flavor: 'claude', path: directory, happyHomeDir: directory, terminal, startedBy: 'terminal' });
                const session = createMutableApiSessionClientFixture({ sessionId, metadata, agentState: selectedMode === 'unified' ? { controlledByUser: true, localControl: { topology: 'exclusive', attached: true, canAttach: false, canDetach: true, remoteWritable: false } } : { controlledByUser: false } });
                session.fetchCommittedTranscriptLocalIdBaseline = async input => await loadCommittedTranscriptLocalIdBaseline({ ...input,
                    // The Home transcript page is a persistence/HTTP boundary; baseline reduction stays real.
                    fetchPage: async () => ({ messages: [{ seq: 1, localId: 'captured-resume' }], hasMore: false, nextBeforeSeq: null }),
                });
                closeSession = () => session.close();
                api.panes.add('p1');
                const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[selected-Claude-proof]' });
                const owners = createRealNativeHostOwners({ runtimeRegistry: null, runtimeAuthority: { runtimeCapabilities: ['sessionHooks', 'terminalHost'] }, identity: { pluginId, agentId: 'claude', occurrenceId: 'selected-host-test', isCurrent: () => !generation.signal.aborted }, backend, agent, hostSession: { session, machineId: 'selected-machine', permissionHandler }, sessionId, directory, happyHomeDir: directory, signal: generation.signal, currentTerminalMetadata: metadata });
                expect(owners.features.isEnabled('agents.claude.unifiedTerminal')).toBe(true);
                if (!runtime.sessions?.resolveTerminalPresentation) throw new Error('The actual Claude factory has no selected presentation');
                const selected = await runtime.sessions.resolveTerminalPresentation({ cwd: directory, requestedHost: 'herdr' }, { settings, features: owners.features });
                expect(selected).toMatchObject({ kind: 'runner', startingMode: selectedMode === 'unified' ? 'terminal' : 'remote', runtimeDescriptorV1: { agent: { backendMode: selectedMode === 'unified' ? 'unifiedTerminal' : 'agentSdk' } } });
                // Only the selected recoverable runtime may delegate a retained
                // provider to its existing endpoint/host admission owner.
                expect(resolveDisconnectedTerminalHostResumeGate(
                    { state: 'recoverable_unservable', reason: 'runner_absent' },
                    { ...selected, controlDescriptorAvailable: true },
                )).toEqual(selectedMode === 'unified'
                    ? { action: 'resume', retainedTerminalRecovery: 'adopt' }
                    : { action: 'fence', reason: 'runner_absent' });
                expect(resolveDisconnectedTerminalHostResumeGate(
                    { state: 'recoverable_unservable', reason: 'runner_absent' },
                    { ...selected, controlDescriptorAvailable: false },
                )).toEqual({ action: 'fence', reason: 'runner_absent' });
                expect(resolveDisconnectedTerminalHostResumeGate(
                    { state: 'unknown', reason: 'attachment_changed' },
                    { ...selected, controlDescriptorAvailable: true },
                )).toEqual({ action: 'fence', reason: 'attachment_changed' });
                const captured = createSessionMetadata({ flavor: 'claude', machineId: 'selected-machine', directory, runtimeDescriptorV1: selected.runtimeDescriptorV1, launchControlMetadata: captureSessionLaunchControlMetadata({ processEnvironment: {} }) });
                // A retained carrier need not have persisted the newly admitted
                // launch descriptor. Its captured bootstrap selection still owns
                // the driver when live settings change before native open.
                const startupMetadata = scenario === 'sdk'
                    ? metadata
                    : { ...metadata, runtimeDescriptorV1: captured.metadata.runtimeDescriptorV1 };
                session.__setMetadata(startupMetadata);
                selectedSetting = !selectedSetting;
                const retainedSelection = await runtime.sessions.resolveTerminalPresentation({
                    cwd: directory,
                    runtimeDescriptorV1: selected.runtimeDescriptorV1,
                }, { settings, features: owners.features });
                expect(retainedSelection).toMatchObject({
                    kind: selected.kind,
                    startingMode: selected.startingMode,
                    runtimeDescriptorV1: selected.runtimeDescriptorV1,
                    ...(selectedMode === 'unified' ? { retainedTerminalRecovery: 'adopt' } : {}),
                });
                const { createAdmittedPluginRuntimeFixture } = await import('@/plugins/testkit/admittedRuntime');
                const admitted = await createAdmittedPluginRuntimeFixture({ happyHomeDir: directory, controller: codexBootstrapController,
                    runtimeOptions: { pluginIds: [pluginId], createAgentInvocationServices: async () => ({
                        ...createUnavailablePluginServices(), settings, storage, logger: invocationLogger,
                    }) },
                });
                onTestFinished(() => admitted.dispose());
                const admittedLease = admitted.registry.agentRuntimesByAgentId.get('claude');
                if (!admittedLease) throw new Error('The actual Claude registration has no admitted invocation context');
                const executionSurfaces = resolveBackendExecutionSurfacesFromNativeAgentRuntime({ backend, runtime, agentId: 'claude', isCurrent: () => !generation.signal.aborted, declaredAgentSurfaceFamilies: new Set(['terminalRuntime']), diagnostics: [],
                    createAgentRuntimeSurfaceInvocationContext: admittedLease.createAgentRuntimeSurfaceInvocationContext,
                    terminalPresentationFeatures: owners.features,
                });
                if (selectedMode === 'sdk') {
                    const lease = createLease('claude');
                    const retainedAgent = createAgentSessionRunnerFactoryBinding({ v: 1, pluginId, pluginVersion: '0.0.0', agentId: 'claude', localAgentId: 'claude', sourceCustody: lease.sourceCustody!,
                        locator: { module: './nativeRuntime.ts', export: 'createClaudeAgentRuntime', runtimeApiVersion: 1 }, normalizedModulePath: 'nativeRuntime.ts', loadMode: 'source-ts' });
                    daemonFacets = await createRunnerAgentDaemonFacets({ authority: { happyHomeDir: directory, publicReleaseRing: 'stable', path: join(directory, 'daemon-authority.json'), sessionId,
                        runner: { pid: process.pid, processStartTimeMs: 1, processCommandHash: hashProcessCommand('selected-Claude fixture'), snapshotIdentity: 'selected-Claude' }, retainedAgent },
                        // The runner's daemon RPC transport is the substituted system boundary.
                        // Native follow admission, strict wire parsing and disposal remain real.
                        dispatch: async input => {
                            const request = AgentRuntimeDaemonServiceRequestV1Schema.parse(input.createRequest('A'.repeat(43)));
                            expect(request.context.sessionId).toBe(sessionId);
                            const operation = request.operation;
                            if (operation.kind === 'voice.authority.snapshot') return AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result: { kind: operation.kind, agentSourceCustody: retainedAgent.sourceCustody, providers: [] } });
                            if (operation.kind === 'external_session.follow.open') {
                                expect(await readFile(nativeRecord, 'utf8').catch(() => '')).toBe('');
                                expect(operation.target).toEqual({ kind: 'providerSession', agentId: 'claude', providerSessionId: 'exact-sdk-native-conversation' });
                                if (operation.target.kind !== 'providerSession') throw new Error('Expected exact native provider follow target');
                                expect(operation.projection).toBe('terminal');
                                followedProviders.push(operation.target.providerSessionId);
                                return AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result: { kind: operation.kind, followId: operation.followId, result: { status: 'following', startingCursor: 'native-tail' } } });
                            }
                            if (operation.kind === 'external_session.follow.next') {
                                await new Promise<void>(resolve => { closedFollows.set(operation.followId, resolve); });
                                return AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result: { kind: 'external_session.follow.event', followId: operation.followId, eventId: 'native-retired', event: { kind: 'terminated', reason: 'retired', cursor: 'native-tail' } } });
                            }
                            if (operation.kind === 'external_session.follow.close') {
                                closedFollows.get(operation.followId)?.();
                                closedFollows.delete(operation.followId);
                                return AgentRuntimeDaemonServiceResponseV1Schema.parse({ ok: true, result: { kind: 'external_session.follow.closed', followId: operation.followId } });
                            }
                            throw new Error(`Unexpected selected-Claude daemon operation ${operation.kind}`);
                        },
                    });
                }
                const binding = buildPluginSessionBindingInput({ credentials, directory, startedBy: 'terminal', startingMode: selectedMode === 'unified' ? 'terminal' : 'remote', ...(selectedMode === 'sdk' ? { resume: 'exact-sdk-native-conversation' } : {}), environmentVariables: { HAPPIER_CLAUDE_PATH: nativePath, HERDR_BIN_PATH: herdrPath, CLAUDE_CONFIG_DIR: join(directory, 'claude-home') }, backendTarget: { kind: 'backend', backendId: 'claude' } });
                const launchPreparation = await createNativeAgentLaunchPreparationFixture();
                const terminalExec = createStablePluginExecService({ signal: generation.signal, isOccurrenceCurrent: () => !generation.signal.aborted,
                    requesterIdentity: launchPreparation.requesterIdentity,
                    resolveExecutable: async () => { throw new Error('Terminal transport already resolved its native executable'); },
                    resolvePath: async () => directory,
                    prepareAgentNativeLaunch: launchPreparation.prepare(directory, generation.signal),
                });
                const plan = await createNativeAgentRuntimeSessionPlan({ runtime, lease: { ...createLease('claude'), pluginId }, backend, agent, sessionInput: { ...binding, bootstrap: { ...binding.bootstrap, runtimeDescriptorV1: selected.runtimeDescriptorV1 } }, executionSurfaces, externalSessionHostOperations: daemonFacets?.externalSessionHostOperations, generationSignal: generation.signal, createInvocationServices: async () => {
                    const unavailable = createUnavailablePluginServices();
                    return { ...unavailable, settings, storage, logger: invocationLogger, exec: terminalExec };
                }, createSessionHostServiceOwners: () => ({ ...owners, sessionHooks: { ...owners.sessionHooks,
                    async startServer(request) {
                        const server = await owners.sessionHooks.startServer(request);
                        // Observe the actual authenticated HTTP endpoint used by the vendor process.
                        if (request.lifetime !== 'invocation' && server.sessionHookSecretFile) sdkHook.current = { port: server.port, secret: await readFile(server.sessionHookSecretFile, 'utf8') };
                        return server;
                    },
                } }) });
                const params: HostSessionRuntimeFactoryParams = {
                    directory, metadata: startupMetadata, currentTerminalMetadata: metadata, machineId: 'selected-machine', agentTargetKey: 'backend:claude', session, transcriptSession: session,
                    messageQueue: new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode), messageBuffer: new MessageBuffer(), mcpServers: {}, permissionHandler, getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false, runnerProcessIdentity: null, startupModelSelection: null,
                    async runWithTerminalModelSelection(effect) { return { status: 'completed', value: await effect(null, async localEffect => ({ status: 'completed', value: await localEffect() })) }; },
                };
                created = await plan.config.createSessionRuntime!(params);
                stopRuntimeEvents = created.operations.subscribeRuntimeEvents(event => { claudeEvents.push(event); });
                const goalControls: SessionRuntimeControls = {};
                applySessionRuntimeControls(goalControls, created.nativeRuntime ?? null);
                registerSessionControlHandlers(session.rpcHandlerManager, {
                    sessionRuntimeControls: goalControls,
                    getSessionMetadata: () => session.getMetadataSnapshot(),
                });
                await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET,
                    { capabilitiesOnly: true })).resolves.toMatchObject({ nativeGoalOwner: true });
                if (!created.prepareStartupPresentation) throw new Error('The real native host omitted startup presentation');
                const startup = await created.prepareStartupPresentation();
                if (selectedMode === 'unified') {
                    expect(startup).toMatchObject({ terminalRemoteModeLoop: null, ownsCurrentTerminalDisplay: true });
                    expect(session.__getAgentState()).toMatchObject({ controlledByUser: false });
                    expect(session.__getAgentState().localControl).toBeUndefined();
                    await vi.waitFor(() => expect(api.requests.some(request => request.method === 'pane.report_agent' && request.params.source === 'happier')).toBe(true));
                } else {
                    const loop = startup.terminalRemoteModeLoop;
                    expect(loop?.startingMode).toBe('remote');
                    expect(await readFile(nativeRecord, 'utf8').catch(() => '')).toBe('');
                    // A captured SDK Session has actually resumed once; a requested resume id alone is not provider evidence.
                    if (scenario === 'sdk') {
                        await created.operations.sendTurnPrompt('Resume the captured fixture', { localId: 'captured-resume', turnId: 'captured-resume-turn', userMessageSeq: 1 });
                        await created.operations.waitForTurnCompletion();
                        expect(created.operations.readSessionIdentity()).toEqual({ sessionId: 'exact-sdk-native-conversation' });
                        expect(claudeEvents).toContainEqual(expect.objectContaining({ kind: 'provider-session-id', providerSessionId: 'exact-sdk-native-conversation' }));
                    }
                    if (scenario.startsWith('sdk-inflight-')) {
                        await created.operations.sendTurnPrompt('The first person turn is still streaming', {
                            localId: 'first-person-input', turnId: 'first-person-turn', userMessageSeq: 1,
                        });
                        await vi.waitFor(() => expect(pendingSdkPersonResults).toHaveLength(1));
                        expect(claudeEvents.some(event => event.kind === 'message-delta')).toBe(false);
                        let settled = false;
                        const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the native objective' }).then(result => { settled = true; return result; });
                        await new Promise<void>(resolve => setImmediate(resolve));
                        expect(settled, 'Set must wait for native admission instead of refusing the active first turn').toBe(false);
                        expect(sdkUserPrompts).toHaveLength(1);
                        await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}))
                            .resolves.toMatchObject({ workState: null });
                        if (scenario === 'sdk-inflight-goal-stop') {
                            await created.operations.resetOrDisposeRuntime('session_closed');
                            await expect(receipt).resolves.toMatchObject({ ok: false });
                            expect(sdkUserPrompts).toHaveLength(1);
                            return;
                        }
                        await pendingSdkPersonResults.shift()!();
                        await vi.waitFor(() => expect(pendingSdkGoalResults).toHaveLength(1));
                        if (scenario === 'sdk-inflight-goal-wrong-echo') {
                            await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                            await expect(receipt).resolves.toMatchObject({ ok: false,
                                errorCode: 'session_goal_control_work_state_unavailable',
                                goalControlFailure: { phase: 'missing_matching_publication' } });
                        } else {
                            await expect(receipt).resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                                kind: 'goal', title: 'Keep the native objective', status: 'active',
                            })] } });
                            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}))
                                .resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                                    title: 'Keep the native objective', status: 'active',
                                })] } });
                            await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                        }
                        return;
                    }
                    if (historicalGoal) {
                        let settled = false;
                        const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the native objective' }).then(result => { settled = true; return result; });
                        await vi.waitFor(async () => {
                            expect(pendingSdkGoalResults).toHaveLength(1);
                            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {})).resolves.toMatchObject({
                                workState: { items: [expect.objectContaining({ vendorRef: 'historical-goal-before-this-command',
                                    status: scenario === 'sdk-history-cancelled' ? 'cancelled' : 'active' })] },
                            });
                        });
                        await new Promise<void>(resolve => setImmediate(resolve));
                        expect(settled, 'historical Goal evidence must not acknowledge this new native Set').toBe(false);
                        const competingReceipt = scenario === 'sdk-history-active'
                            ? session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                                { objective: 'Competing Goal' }) : null;
                        expect(sdkUserPrompts).toHaveLength(1);
                        if (scenario === 'sdk-history-active') {
                            // A native file rewrite can replay old rows after this
                            // observer has already seen the new command's echo.
                            await writeFile(capturedTranscript, `${JSON.stringify({ ...goalRow('older-goal-after-reset'), timestamp: '2026-01-01T00:00:00.000Z' })}\n`);
                            await vi.waitFor(async () => {
                                await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {})).resolves.toMatchObject({
                                    workState: { items: [expect.objectContaining({ vendorRef: 'older-goal-after-reset' })] },
                                });
                            });
                            expect(settled, 'a transcript reset must re-establish the command observation boundary').toBe(false);
                            const command = sdkUserPrompts[0];
                            if (!isProtocolJsonObject(command) || typeof command.uuid !== 'string') throw new Error('Native Goal command UUID missing');
                            await appendFile(capturedTranscript, `${JSON.stringify({ type: 'user', uuid: command.uuid,
                                sessionId: 'exact-sdk-native-conversation', message: { role: 'user', content: '/goal Keep the native objective' } })}\n`);
                        }
                        if (scenario === 'sdk-history-wrong-echo') {
                            await appendFile(capturedTranscript, `${JSON.stringify(goalRow('new-active-with-misbound-echo'))}\n`);
                            await vi.waitFor(async () => {
                                await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {})).resolves.toMatchObject({
                                    workState: { items: [expect.objectContaining({ vendorRef: 'new-active-with-misbound-echo', status: 'active' })] },
                                });
                            });
                            expect(settled, 'fresh active evidence from a different command cannot acknowledge Set').toBe(false);
                        }
                        if (scenario === 'sdk-history-complete' || scenario === 'sdk-history-failed' || scenario === 'sdk-history-wrong-echo') {
                            await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete(scenario === 'sdk-history-failed')));
                            await expect(receipt).resolves.toMatchObject({ ok: false, errorCode: 'session_goal_control_work_state_unavailable' });
                        } else {
                            await appendFile(capturedTranscript, `${JSON.stringify(goalRow('new-cancelled-goal', true))}\n`);
                            await vi.waitFor(async () => {
                                await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {})).resolves.toMatchObject({
                                    workState: { items: [expect.objectContaining({ vendorRef: 'new-cancelled-goal', status: 'cancelled' })] },
                                });
                            });
                            expect(settled, 'a new cancelled status is not Set success').toBe(false);
                            await appendFile(capturedTranscript, `${JSON.stringify(goalRow('new-active-goal'))}\n`);
                            await expect(receipt).resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                                vendorRef: 'new-active-goal', status: 'active', title: 'Keep the native objective',
                            })] } });
                            if (competingReceipt) await expect(competingReceipt).resolves.toMatchObject({ ok: false, errorCode: 'session_goal_control_inject_failed' });
                            await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                        }
                        return;
                    }
                    if (scenario === 'sdk-startup-goal-replacement' || scenario === 'sdk-startup-goal-stop') {
                        // The first person's startup plan can replace the opened runtime
                        // before its first text, while a turn-neutral Goal is still settling.
                        const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the native objective' });
                        await vi.waitFor(() => expect(startupGoal.publish).toBeDefined());
                        let replacementSettled = false;
                        const replacement = created.operations.resetOrDisposeRuntime('session_closed', {
                            kind: 'resume', providerSessionId: 'exact-sdk-native-conversation', importHistory: false,
                        }).then(() => { replacementSettled = true; });
                        await new Promise<void>(resolve => setImmediate(resolve));
                        if (scenario === 'sdk-startup-goal-stop') {
                            // A real Stop still retires the native process immediately,
                            // and the waiting startup reopen must not revive the Session.
                            await created.operations.resetOrDisposeRuntime('session_closed');
                            await replacement;
                            await expect(receipt).resolves.toMatchObject({ ok: false,
                                errorCode: 'session_goal_control_work_state_unavailable' });
                            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                                { objective: 'Must remain stopped' })).resolves.toHaveProperty('ok', false);
                            return;
                        }
                        await startupGoal.publish!();
                        try {
                            await expect(receipt).resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                                kind: 'goal', title: 'Keep the native objective', status: 'active',
                            })] } });
                            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}))
                                .resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                                    title: 'Keep the native objective', status: 'active',
                                })] } });
                            expect(claudeEvents.some(event => event.kind === 'message-delta')).toBe(false);
                        } finally {
                            await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                            await replacement;
                        }
                        expect(replacementSettled).toBe(true);
                        return;
                    }
                    if (scenario.startsWith('sdk-goal-first')) {
                        const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the native objective' });
                        await expect(receipt).resolves.toMatchObject({ workState: { items: [expect.objectContaining({
                            kind: 'goal', title: 'Keep the native objective', status: 'active',
                        })] } });
                        expect(pendingSdkGoalResults).toHaveLength(1);
                        let inputSettled = false;
                        const input = created.operations.sendTurnPrompt('The first ordinary input after Set', {
                            localId: 'goal-first-person-input', turnId: 'goal-first-person-turn', userMessageSeq: 1,
                        }).then(() => { inputSettled = true; return 'sent'; }, () => { inputSettled = true; return 'retired'; });
                        await new Promise<void>(resolve => setImmediate(resolve));
                        expect(inputSettled, 'Set acknowledgement must not release an occupied native transport').toBe(false);
                        expect(sdkUserPrompts).toHaveLength(1);
                        expect(claudeEvents.some(event => event.kind === 'input-accepted')).toBe(false);
                        if (scenario === 'sdk-goal-first-stop') {
                            await created.operations.resetOrDisposeRuntime('session_closed');
                            await expect(input).resolves.toBe('retired');
                            expect(sdkUserPrompts).toHaveLength(1);
                            return;
                        }
                        await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete(scenario === 'sdk-goal-first-failed')));
                        await expect(input).resolves.toBe('sent');
                        await created.operations.waitForTurnCompletion();
                        expect(sdkUserPrompts.filter(record => isProtocolJsonObject(record)
                            && isProtocolJsonObject(record.message) && record.message.content === 'The first ordinary input after Set')).toHaveLength(1);
                        expect(claudeEvents.filter(event => event.kind === 'input-accepted'
                            && event.inputIds.includes('goal-first-person-input'))).toHaveLength(1);
                        expect(claudeEvents).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'goal-first-person-turn' }));
                        await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}))
                            .resolves.toMatchObject({ workState: { items: [expect.objectContaining({ title: 'Keep the native objective' })] } });
                        return;
                    }
                    const setAndReadGoal = async () => {
                        const firstCommandEvent = claudeEvents.length;
                        let receiptSettled = false;
                        let receiptResult: unknown;
                        const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET,
                            { objective: 'Keep the native objective' }).then(result => { receiptSettled = true; receiptResult = result; return result; });
                        await vi.waitFor(async () => {
                            if (receiptSettled) expect(receiptResult, JSON.stringify(receiptResult)).not.toHaveProperty('ok', false);
                            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {})).resolves.toMatchObject({
                                workState: { items: expect.arrayContaining([expect.objectContaining({ kind: 'goal', title: 'Keep the native objective' })]) },
                            });
                        });
                        // The native command is still held below: acknowledge
                        // Set before releasing it, independently of I/O timing.
                        await vi.waitFor(() => expect(receiptSettled).toBe(true));
                        await expect(receipt).resolves.toMatchObject({
                            workState: { items: expect.arrayContaining([expect.objectContaining({ kind: 'goal', title: 'Keep the native objective' })]) },
                        });
                        await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                        // Goal controls have no user turn terminal event. Wait for the SDK result to be consumed.
                        await vi.waitFor(() => expect(claudeEvents.slice(firstCommandEvent)).toContainEqual(expect.objectContaining({
                            kind: 'transcript-message-committed',
                            text: 'Native Goal Set completed',
                        })));
                    };
                    await setAndReadGoal();
                    await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_CLEAR, {})).resolves.toMatchObject({
                        workState: { items: [] },
                    });
                    await setAndReadGoal();
                    expect(sdkUserPrompts).toContainEqual(expect.objectContaining({
                        message: expect.objectContaining({ content: '/goal Keep the native objective' }),
                    }));
                    if (!loop) throw new Error('The selected SDK Session omitted its real local/remote loop');
                    modeLoopRun = runTerminalRemoteSessionModeLoop(loop).then(() => undefined).catch(error => { loopFailure = error; });
                    await vi.waitFor(() => expect(session.rpcHandlerManager.hasHandler('switch')).toBe(true));
                    await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'local' })).resolves.toBe(true);
                }
                await vi.waitFor(async () => {
                    expect(diagnostic.mock.calls.filter(([message]) => String(message).includes('restoration failed'))).toEqual([]);
                    expect((await readFile(nativeRecord, 'utf8')).trim()).not.toBe('');
                });
                const records: unknown[] = (await readFile(nativeRecord, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
                expect(records).toHaveLength(1);
                const record = records[0];
                if (!record || typeof record !== 'object' || !('pid' in record) || typeof record.pid !== 'number') throw new Error('Native process did not publish its actual PID');
                const capturedPid = record.pid;
                nativePid = capturedPid;
                expect(record).toMatchObject({ argv: expect.arrayContaining(['--plugin-dir']), configDir: join(directory, 'claude-home') });
                if (selectedMode === 'sdk') {
                    expect(record).toMatchObject({ argv: expect.arrayContaining(['--resume', 'exact-sdk-native-conversation']) });
                    expect(followedProviders).toEqual(['exact-sdk-native-conversation']);
                    await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                    await vi.waitFor(() => expect(session.__getAgentState()).toMatchObject({ controlledByUser: false }));
                    await vi.waitFor(() => expect(() => process.kill(capturedPid, 0)).toThrow());
                    expect(loopFailure).toBeUndefined();
                } else {
                    await created.prepareStartupPresentation();
                    expect((await readFile(nativeRecord, 'utf8')).trim().split('\n')).toHaveLength(1);
                }
                expect(api.requests.some(request => request.method === 'layout.apply')).toBe(false);
                expect(protocolWarnings.mock.calls.filter(([message]) =>
                    String(message).includes('rejected canonical runtime event'))).toEqual([]);
            } finally {
                await Promise.all(pendingSdkGoalResults.splice(0).map(complete => complete()));
                diagnostic.mockRestore();
                protocolWarnings.mockRestore();
                try {
                    await created?.operations.resetOrDisposeRuntime();
                    const disposedPid = nativePid;
                    if (disposedPid) await vi.waitFor(() => expect(() => process.kill(disposedPid, 0)).toThrow());
                }
                finally {
                    generation.abort();
                    await modeLoopRun;
                    stopRuntimeEvents?.();
                    await daemonFacets?.dispose();
                    await closeSession?.();
                    if (!nativePid) {
                        const records = await readFile(nativeRecord, 'utf8').catch(() => '');
                        const record: unknown = records.trim() ? JSON.parse(records.trim().split('\n')[0]!) : null;
                        if (record && typeof record === 'object' && 'pid' in record && typeof record.pid === 'number') nativePid = record.pid;
                    }
                    if (nativePid) { try { process.kill(nativePid, 'SIGKILL'); } catch { /* Owned fixture already disposed. */ } }
                }
                for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
                Object.assign(process.env, previous);
            }
        }));
    });
    it.skipIf(process.platform === 'win32').each(['pane_closed', 'detach', 'report_failed_then_retry', 'foreground_current'] as const)('keeps the admitted native Session remote after its optional hosted client closes (%s)', async reason => {
        await withTempDir('native-optional-presenter-', async directory => await withHerdrApi(async api => {
            const previousHome = happierConfiguration.happyHomeDir;
            const previousBinary = process.env.HERDR_BIN_PATH;
            Object.assign(happierConfiguration, { happyHomeDir: directory });
            process.env.HERDR_BIN_PATH = process.execPath;
            const native = { child: null as ChildProcess | null };
            let loop: ReturnType<typeof runTerminalRemoteSessionModeLoop> | null = null;
            const generation = new AbortController();
            const session = createMutableApiSessionClientFixture({ sessionId: 'optional-native-session', metadata: createTestMetadata({ path: directory }) });
            const external = createExternalContributionFixtures('codex');
            let disposed = false;
            let refuseRetirementReport = reason === 'report_failed_then_retry';
            let retirementReportFailed = false;
            let retirementReports = 0;
            const terminalRuntime: TerminalRuntimeFlags = {
                mode: reason === 'foreground_current' ? 'herdr' : 'plain', requested: 'herdr',
                herdrSessionName: 'work', herdrSocketPath: api.socketPath,
                ...(reason === 'foreground_current' ? { herdrPaneId: 'current', herdrTerminalId: 'terminal_current' } : {}),
            };
            try {
                const script = join(directory, 'native.cjs');
                await writeFile(script, 'setInterval(() => {}, 1000);');
                api.beforeResponse.set('layout.apply', () => {
                    const root = api.requests.at(-1)?.params.root as { command: string[] };
                    // Herdr's process boundary executes the submitted sole native launcher.
                    native.child = spawn(root.command[0]!, root.command.slice(1), { stdio: 'ignore' });
                });
                api.beforeResponse.set('pane.close', () => { native.child?.kill('SIGTERM'); });
                const attach = createProviderCliAttachSurface({ agentId: 'codex',
                    resolveTarget: () => ({ ok: true, value: { threadId: 'same-native-thread' } }),
                    createArgs: target => ['resume', target.threadId],
                    resolveLaunchSpec: () => ({ source: 'managed', resolvedPath: process.execPath,
                        command: process.execPath, args: [script] }),
                });
                const launchPreparation = await createNativeAgentLaunchPreparationFixture();
                const plan = await createNativeAgentRuntimeSessionPlan({
                    runtime: { sessions: { open: async () => ({
                        send: async () => ({ status: 'admitted' as const }),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: async () => { disposed = true; },
                        prepareTerminalPresentation: async () => ({ kind: 'provider_attach' as const, metadata: { path: directory } }),
                        runtimeCapabilities: { localControl: { supported: true, topology: 'shared' as const,
                            attachStrategy: 'provider_attach' as const, remoteWritable: true } },
                    }) } },
                    lease: { ...createLease('codex'), pluginId: 'happier.agent.codex' },
                    backend: { ...external.backend, provenance: 'first_party', source: { kind: 'bundled' }, pluginId: 'happier.agent.codex' },
                    agent: { ...external.agent, provenance: 'first_party', source: { kind: 'bundled' }, pluginId: 'happier.agent.codex' },
                    executionSurfaces: { ...createEmptyBackendExecutionSurfaces(), attach },
                    createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                    createInvocationServices: async ({ signal }) => ({ ...createUnavailablePluginServices(),
                        exec: createStablePluginExecService({ signal, requesterIdentity: launchPreparation.requesterIdentity, isOccurrenceCurrent: () => !signal.aborted,
                            resolveExecutable: async () => { throw new Error('Native attach already resolved its executable'); },
                            resolvePath: async () => directory, prepareAgentNativeLaunch: launchPreparation.prepare(directory, signal),
                        }),
                    }),
                    reportSessionMetadataToDaemon: async ({ metadata }) => {
                        // External daemon transport; no daemon actor in this process fixture.
                        if (refuseRetirementReport && metadata.terminal?.controlServiceabilityV1?.retired) {
                            retirementReportFailed = true;
                            throw new Error('daemon transport unavailable');
                        }
                        if (metadata.terminal?.controlServiceabilityV1?.retired) retirementReports++;
                    },
                    generationSignal: generation.signal,
                    sessionInput: buildPluginSessionBindingInput({ credentials, directory, startedBy: 'daemon', startingMode: 'local',
                        terminalRuntime,
                        backendTarget: { kind: 'backend', backendId: 'codex' } }),
                });
                const created = await plan.config.createSessionRuntime!({ directory, metadata: {}, machineId: 'machine-1', session,
                    // The actual runHostSessionRuntime producer nests the current Terminal metadata.
                    ...(reason === 'foreground_current' ? { currentTerminalMetadata: {
                        terminal: buildTerminalMetadataFromRuntimeFlags(terminalRuntime), startedBy: 'terminal',
                    } } : {}),
                    transcriptSession: {}, messageQueue: new MessageQueue2<{ permissionMode: string }, { text: string }>(mode => mode.permissionMode),
                    messageBuffer: {}, mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
                    setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
                } as never);
                loop = runTerminalRemoteSessionModeLoop(created.terminalRemoteModeLoop!);
                if (reason === 'foreground_current') {
                    await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: true, canDetach: true }));
                    expect(api.requests.some(request => request.method === 'layout.apply')).toBe(false);
                    expect(await readTerminalHostAttachmentInfo({ happyHomeDir: launchPreparation.happyHomeDir, sessionId: session.sessionId })).toBeNull();
                    await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                    // Switch acknowledges the abort; the actual launcher exit owns detached publication.
                    await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, remoteWritable: true }));
                    expect(disposed).toBe(false);
                    return;
                }
                await vi.waitFor(() => expect(api.requests.some(request => request.method === 'layout.apply')).toBe(true));
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: true, canDetach: true }));
                const attachment = await readTerminalHostAttachmentInfo({ happyHomeDir: launchPreparation.happyHomeDir, sessionId: session.sessionId });
                expect(attachment?.handle.kind).toBe('herdr');
                if (!attachment || attachment.version === 1) throw new Error('The presenter did not publish exact attachment custody');
                if (reason === 'pane_closed') {
                    api.panes.clear();
                    native.child?.kill('SIGTERM');
                    // The existing daemon heartbeat's canonical metadata event is the physical retirement notification.
                    await session.updateMetadata(metadata => ({ ...metadata!, terminal: { ...metadata?.terminal,
                        controlServiceabilityV1: { v: 1, state: 'unknown', reason: 'attachment_retired',
                            observedAt: Date.now(), attachmentId: attachment.attachmentId, retired: true },
                    } }));
                } else await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, canDetach: false, remoteWritable: true }));
                expect(session.getMetadataSnapshot()?.terminal?.controlServiceabilityV1).toMatchObject({ attachmentId: attachment.attachmentId, retired: true });
                expect(api.requests.filter(request => request.method === 'layout.apply')).toHaveLength(1);
                await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                expect(disposed).toBe(false);
                if (reason === 'report_failed_then_retry') {
                    expect(retirementReportFailed).toBe(true);
                    refuseRetirementReport = false;
                    await expect(created.operations.resetOrDisposeRuntime('session_closed')).resolves.toBeUndefined();
                    expect(disposed).toBe(true);
                    expect(retirementReports).toBe(1);
                    expect(api.requests.filter(request => request.method === 'pane.close')).toHaveLength(1);
                }
            } finally {
                generation.abort();
                native.child?.kill('SIGTERM');
                await loop;
                Object.assign(happierConfiguration, { happyHomeDir: previousHome });
                if (previousBinary === undefined) delete process.env.HERDR_BIN_PATH;
                else process.env.HERDR_BIN_PATH = previousBinary;
            }
        }));
    });

    it.each(['attached', 'preparation_failed', 'spawn_failed', 'cancelled', 'hosted_initial', 'remote_initial', 'initial_preparation_failed', 'initial_spawn_failed'] as const)(
        'acknowledges managed local restoration only after native process startup (%s)', async (outcome) => {
        const launchPreparation = await createNativeAgentLaunchPreparationFixture();
        const directory = launchPreparation.directory;
        const agentId = 'codex';
        const external = createExternalContributionFixtures(agentId);
        const contributions = {
            backend: { ...external.backend, provenance: 'first_party' as const, source: { kind: 'bundled' as const }, pluginId: 'happier.agent.codex' },
            agent: { ...external.agent, provenance: 'first_party' as const, source: { kind: 'bundled' as const }, pluginId: 'happier.agent.codex' },
        };
        const generation = new AbortController();
        let releasePreparation!: () => void;
        let announcePreparation!: () => void;
        const preparationGate = new Promise<void>((resolve) => { releasePreparation = resolve; });
        const preparationStarted = new Promise<void>((resolve) => { announcePreparation = resolve; });
        const children: ChildProcess[] = [];
        let nativeDisposed = false;
        const attach = createProviderCliAttachSurface({
            agentId,
            // The external Agent's declaration supplies its native target/argv; host execution stays real.
            resolveTarget: () => ({ ok: true, value: { threadId: 'thread-restored' } }),
            createArgs: (target) => ['attach', target.threadId],
            resolveLaunchSpec: () => ({ source: 'managed', resolvedPath: '/managed/codex', command: '/managed/codex', args: [] }),
            spawnProcess: (() => {
                const { child } = createTerminalLauncherFixture({ autoReady: false, onSignal: (signal, target) => { target.kill(signal); } });
                child.kill = () => {
                    child.emit('exit', 0, null);
                    return true;
                };
                children.push(child);
                return child;
            }),
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: async () => ({
                send: async () => ({ status: 'admitted' as const }),
                watch: () => ({ dispose: () => undefined }),
                dispose: async () => { nativeDisposed = true; },
                prepareTerminalPresentation: async () => {
                    announcePreparation();
                    await preparationGate;
                    if (outcome === 'preparation_failed' || outcome === 'initial_preparation_failed') throw new Error('native preparation failed');
                    return { kind: 'provider_attach' as const, metadata: { path: directory } };
                },
                runtimeCapabilities: { localControl: { supported: true, topology: 'shared' as const, attachStrategy: 'provider_attach' as const, remoteWritable: true } },
            }) } },
            lease: { ...createLease(agentId), pluginId: 'happier.agent.codex' },
            backend: contributions.backend,
            agent: contributions.agent,
            executionSurfaces: { ...createEmptyBackendExecutionSurfaces(), attach },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            createInvocationServices: async ({ signal }) => ({ ...createUnavailablePluginServices(),
                exec: createStablePluginExecService({ signal, requesterIdentity: launchPreparation.requesterIdentity, isOccurrenceCurrent: () => !signal.aborted,
                    resolveExecutable: async () => { throw new Error('Native attach already resolved its executable'); },
                    resolvePath: async () => directory, prepareAgentNativeLaunch: launchPreparation.prepare(directory, signal),
                }),
            }),
            generationSignal: generation.signal,
            sessionInput: buildPluginSessionBindingInput({ credentials, directory, startedBy: outcome === 'remote_initial' ? 'terminal' : 'daemon', ...(outcome === 'hosted_initial' || outcome.startsWith('initial_') ? { startingMode: 'local' as const } : outcome === 'remote_initial' ? { startingMode: 'remote' as const } : {}), backendTarget: { kind: 'backend', backendId: agentId } }),
        });
        const session = createMutableApiSessionClientFixture({ sessionId: 'session-managed-native-restore' });
        const created = await plan.config.createSessionRuntime!({
            directory, metadata: {}, machineId: 'machine-1', session,
            // An existing terminal host keeps daemon-started attachments on the borrowed child path.
            currentTerminalMetadata: { terminal: { mode: 'zellij', zellij: { sessionName: 'fixture', paneId: 'terminal_1' } } },
            transcriptSession: {}, messageQueue: new MessageQueue2<{ permissionMode: string }, { text: string }>((mode) => mode.permissionMode),
            messageBuffer: {}, mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        const modeLoop = created.terminalRemoteModeLoop!;
        let loopFailure: unknown;
        let loopSettled = false;
        const loop = runTerminalRemoteSessionModeLoop(modeLoop)
            .catch((error) => { loopFailure = error; })
            .finally(() => { loopSettled = true; });
        try {
            if (outcome.startsWith('initial_')) {
                await preparationStarted;
                releasePreparation();
                if (outcome === 'initial_spawn_failed') {
                    await vi.waitFor(() => expect(children).toHaveLength(1));
                    children[0]!.emit('error', new Error('native spawn failed'));
                }
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, canDetach: false, remoteWritable: true }));
                await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                expect(loopSettled).toBe(false);
                expect(loopFailure).toBeUndefined();
                expect(nativeDisposed).toBe(false);
                return;
            }
            if (outcome === 'hosted_initial') {
                // The daemon's hosted launch requests local presentation, not a later switch RPC.
                releasePreparation();
                await vi.waitFor(() => expect(children).toHaveLength(1));
                children[0]!.emit('message', { type: 'terminal-native-spawned' });
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: true, remoteWritable: true }));
                return;
            }
            await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, remoteWritable: true }));
            if (outcome === 'remote_initial') expect(children).toHaveLength(0);
            let acknowledged = false;
            const restoration = session.rpcHandlerManager.invokeLocal('switch', { to: 'local' }).then((result) => {
                acknowledged = true;
                return result;
            });
            await preparationStarted;
            // An accepted mode transition is not a native startup receipt.
            expect(acknowledged).toBe(false);
            if (outcome === 'cancelled') generation.abort();
            releasePreparation();
            const shouldAttach = outcome === 'attached' || outcome === 'remote_initial';
            if (shouldAttach || outcome === 'spawn_failed') {
                await vi.waitFor(() => expect(children).toHaveLength(1));
                expect(acknowledged).toBe(false);
                if (shouldAttach) children[0]!.emit('message', { type: 'terminal-native-spawned' });
                else children[0]!.emit('error', new Error('native spawn failed'));
            }
            await expect(restoration).resolves.toBe(shouldAttach);
            if (shouldAttach) {
                expect(session.__getAgentState().localControl).toMatchObject({ attached: true, canDetach: true, remoteWritable: true, topology: 'shared' });
                await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'local' })).resolves.toBe(true);
                await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, remoteWritable: true }));
            } else {
                await vi.waitFor(() => expect(session.__getAgentState().localControl).toMatchObject({ attached: false, canDetach: false }));
                if (outcome !== 'cancelled') {
                    expect(loopSettled).toBe(false);
                    await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' })).resolves.toBe(true);
                    expect(nativeDisposed).toBe(false);
                }
            }
        } finally {
            generation.abort();
            releasePreparation();
            for (const child of children) child.emit('exit', 0, null);
            await loop;
        }
        expect(loopFailure).toBeUndefined();
    });

    it.each(['attached', 'preparing', 'retiring'] as const)(
        'keeps provider attach lifecycle coherent when switching while %s', async (phase) => {
        const launchPreparation = await createNativeAgentLaunchPreparationFixture();
        const directory = launchPreparation.directory;
        const agentId = 'codex';
        const externalContributions = createExternalContributionFixtures(agentId);
        const contributions = {
            backend: {
                ...externalContributions.backend,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
            },
            agent: {
                ...externalContributions.agent,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
            },
        };
        let resolveAttachStarted!: () => void;
        const attachStarted = new Promise<void>((resolve) => {
            resolveAttachStarted = resolve;
        });
        const generation = new AbortController();
        let releasePreparation!: () => void;
        const preparationGate = new Promise<void>((resolve) => { releasePreparation = resolve; });
        let announcePreparation!: () => void;
        const preparationStarted = new Promise<void>((resolve) => { announcePreparation = resolve; });
        const children: ChildProcess[] = [];
        const childSignals: (NodeJS.Signals | number | undefined)[] = [];
        const attach = createProviderCliAttachSurface({
            agentId,
            resolveTarget: () => ({ ok: true, value: { threadId: 'thread-live-1' } }),
            createArgs: (target) => ['resume', target.threadId],
            resolveLaunchSpec: () => ({ source: 'managed', resolvedPath: '/managed/codex', command: '/managed/codex', args: [] }),
            spawnProcess: (() => {
                const { child } = createTerminalLauncherFixture({ autoReady: false, onSignal: (signal, target) => { target.kill(signal); } });
                child.kill = (signal) => {
                    childSignals.push(signal);
                    child.emit('exit', 0, null);
                    return true;
                };
                children.push(child);
                queueMicrotask(() => { child.emit('message', { type: 'terminal-native-spawned' }); resolveAttachStarted(); });
                return child;
            }),
        });
        // The plugin-runtime boundary supplies metadata; the host's binding, switch service,
        // operations proxy and mode loop below remain real.
        const prepareTerminalPresentation = vi.fn(async () => {
            announcePreparation();
            if (phase !== 'attached') await preparationGate;
            return {
                kind: 'provider_attach' as const,
                metadata: {
                    path: directory,
                    runtimeDescriptorV1: {
                        v: 1 as const,
                        agentId,
                        agent: { providerSessionId: 'thread-live-1' },
                    },
                },
            };
        });
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(async () => undefined),
            prepareTerminalPresentation,
            runtimeCapabilities: {
                localControl: {
                    supported: true,
                    topology: 'shared' as const,
                    attachStrategy: 'provider_attach' as const,
                    remoteWritable: true,
                },
            },
        }));
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: {
                ...createLease(agentId),
                pluginId: 'happier.agent.codex',
            },
            backend: contributions.backend,
            agent: contributions.agent,
            executionSurfaces: {
                ...createEmptyBackendExecutionSurfaces(),
                attach,
            },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            createInvocationServices: async ({ signal }) => ({ ...createUnavailablePluginServices(),
                exec: createStablePluginExecService({ signal, requesterIdentity: launchPreparation.requesterIdentity, isOccurrenceCurrent: () => !signal.aborted,
                    resolveExecutable: async () => { throw new Error('Native attach already resolved its executable'); },
                    resolvePath: async () => directory, prepareAgentNativeLaunch: launchPreparation.prepare(directory, signal),
                }),
            }),
            generationSignal: generation.signal,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory,
                startedBy: 'terminal',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const session = createNativeSessionClientTestPort('session-provider-attach');
        const created = await plan.config.createSessionRuntime({
            directory,
            metadata: {},
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageQueue: new MessageQueue2<{ permissionMode: string }, { text: string }>(
                (mode) => mode.permissionMode,
            ),
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        const modeLoop = created.terminalRemoteModeLoop;
        expect(modeLoop).toMatchObject({
            startingMode: 'terminal',
            topology: 'shared',
            remoteWritable: true,
            ownsCurrentTerminalDisplay: true,
        });
        let announceRemote!: () => void;
        const remoteStarted = new Promise<void>((resolve) => { announceRemote = resolve; });
        let loopSettled = false;
        const modeChanges: string[] = [];
        const localPass = runTerminalRemoteSessionModeLoop({
            ...modeLoop!,
            onBeforeIteration: async (mode) => {
                await modeLoop!.onBeforeIteration?.(mode);
                if (mode === 'remote') announceRemote();
            },
            onModeChange: async (mode) => {
                modeChanges.push(mode);
                await modeLoop!.onModeChange(mode);
            },
        }).finally(() => { loopSettled = true; });
        await preparationStarted;
        if (phase === 'attached') {
            await attachStarted;
            expect(childSignals).toEqual([]);
            await vi.waitFor(() => expect(session.getAgentStateSnapshot()).toMatchObject({
                localControl: {
                    attached: true,
                    topology: 'shared',
                    remoteWritable: true,
                },
            }));
        }

        if (phase === 'retiring') {
            generation.abort();
            releasePreparation();
            await expect(localPass).resolves.toBe(0);
            expect(modeChanges).toEqual([]);
            expect(children).toHaveLength(0);
            return;
        }
        await expect(session.rpcHandlerManager.invokeLocal('switch', { to: 'remote' }))
            .resolves.toBe(true);
        releasePreparation();
        await vi.waitFor(() => expect(modeChanges).toEqual(['remote']));
        await remoteStarted;
        expect(loopSettled).toBe(false);
        expect(session.getAgentStateSnapshot()).toMatchObject({
            localControl: {
                attached: false,
                topology: 'shared',
                remoteWritable: true,
            },
        });
        if (phase === 'preparing') expect(children).toHaveLength(0);
        else expect(childSignals).toEqual(['SIGINT']);
        generation.abort();
        await expect(localPass).resolves.toBe(0);
    });

    it.each(['create', 'resume', 'fork'] as const)('captures idle compaction once and delivers the native %s operand', async (kind) => {
        const agentId = 'acme-idle-compaction';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = { ...contributions.agent, richDefinition: {
            ...contributions.agent.richDefinition, definition: { ...contributions.agent.richDefinition.definition,
                capabilities: { ...contributions.agent.richDefinition.definition.capabilities, sessions: {
                    ...contributions.agent.richDefinition.definition.capabilities.sessions,
                    open: ['create', 'resume', 'fork'],
                    compaction: { events: true, idle: { mode: 'native', defaultEnabled: true, nativeHonorsMinimum: true } },
                } },
            },
        } };
        const requests: AgentSessionOpenRequest[] = [];
        // The external Agent runtime is the native IO boundary; host orchestration stays real.
        const open = async (request: AgentSessionOpenRequest) => {
            requests.push(request);
            return { send: async () => ({ status: 'admitted' as const }),
                watch: () => ({ dispose() {} }), dispose: async () => undefined };
        };
        const target = { kind: 'agent' as const, identity: { pluginId: contributions.agent.pluginId, localId: agentId } };
        const key = buildBackendTargetKeyV2(target);
        const settings = {
            sessionIdleCompactionEnabledByTargetKey: { [key]: false },
            sessionIdleCompactionMinContextTokensByTargetKey: { [key]: 0 },
            sessionIdleCompactionCacheWindowOverrideMsByTargetKey: { [key]: 1234 },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } }, lease: createLease(agentId), backend: contributions.backend, agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-idle-compaction',
                ...(kind === 'resume' ? { resume: 'provider-idle' } : {}),
                ...(kind === 'fork' ? { nativeForkSource: { sessionId: 'parent-idle', providerSessionId: 'provider-idle', cwd: '/tmp/acme-idle-compaction' } } : {}),
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected native factory');
        const factoryParams = { directory: '/tmp/acme-idle-compaction', metadata: {}, machineId: 'machine-idle',
            session: createNativeSessionClientTestPort('session-idle'), transcriptSession: {}, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default', setThinking() {},
            memoryRecallGuidanceEnabled: false, accountSettings: settings };
        const created = await plan.config.createSessionRuntime(factoryParams as never);
        expect(requests[0]).toMatchObject({ kind, idleCompaction: { enabled: false, minContextTokens: 0 } });
        expect(requests[0]?.idleCompaction).not.toHaveProperty('cacheWindowOverrideMs');
        await created.operations.resetOrDisposeRuntime('runtime_recovery');
        settings.sessionIdleCompactionEnabledByTargetKey[key] = true;
        settings.sessionIdleCompactionMinContextTokensByTargetKey[key] = 42;
        const reopened = await plan.config.createSessionRuntime(factoryParams as never);
        expect(requests[1]?.idleCompaction).toEqual({ enabled: false, minContextTokens: 0 });
        await reopened.operations.resetOrDisposeRuntime('runtime_recovery');
    });

    it.each(['applied', 'unsupported'] as const)('routes the merged full plan to native startup without a second raw caller delivery (%s)', async (nativeSupport) => {
        const agentId = 'acme-startup-instructions';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition
                            .capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition
                                .capabilities.sessions,
                            startupInstructions: { versions: [1] as const, revisionChanges: 'resume' as const },
                            workspaceWrites: 'deny' as const,
                        },
                    },
                },
            },
        };
        const startupInstructions = {
            v: 1 as const,
            id: 'happier.global_voice_agent',
            revision: 7,
            instructions: 'Use the project-specific startup instructions.',
        };
        const events: string[] = [];
        const nativePrompts: string[] = [];
        let nativeSequence = 0;
        let emitNative: ((event: AgentSessionRuntimeEvent) => void) | undefined;
        let fullPlan = '';
        let roleWorkspaceWrites: 'allow' | 'deny' = 'allow';
        const roleContext = createSessionRoleContext({
            readMetadata: () => ({ work: { sessionRolesV1: {
                roleId: 'startup-role', overrides: {}, sessionRoles: {}, notes: '',
            } } }),
            readOrganization: async () => ({}),
            readAccountRoleOverrides: () => ({ status: 'ready', overrides: {} }),
            readDefaultEngine: () => ({ agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: 'codex' }) }),
            readRoleSources: async () => ({ status: 'ready', diagnostics: [], entries: [{
                roleId: 'startup-role', role: { ...BUILT_IN_ROLES_V1.builder, workspaceWrites: roleWorkspaceWrites },
                shared: false, viewOnly: false, migratedFromV0_2: false,
            }] }),
        });
        await roleContext.resolvePromptContext();
        expect(roleContext.readWorkspaceWrites()).toBe('allow');
        roleWorkspaceWrites = 'deny';
        const open = vi.fn(async (request: AgentSessionOpenRequest, context: AgentSessionRuntimeContext) => {
            if (request.kind === 'fork') throw new Error('Unexpected fork in startup fixture');
            events.push('provider-open');
            expect(request).toMatchObject({
                kind: 'create',
                configuration: { workspaceWrites: 'deny' },
            });
            if (request.startupInstructions) {
                expect(request.startupInstructions.revision).toBe(startupInstructions.revision);
                expect(request.startupInstructions.instructions).toContain('FULL_ROLE_PLAN');
                expect(request.startupInstructions.instructions).not.toBe(startupInstructions.instructions);
                if (nativeSupport === 'unsupported') throw new PluginError({
                    code: 'agent_session_startup_instructions_unsupported', retryable: false,
                });
            } else expect(nativeSupport).toBe('unsupported');
            return {
                send: async (input: Parameters<AgentSessionRuntime['send']>[0]) => {
                    nativePrompts.push(input.input.text);
                    if (input.delivery.kind !== 'newTurn') throw new Error('Expected a new native turn');
                    const turnId = input.delivery.turnId;
                    emitNative?.({ kind: 'input-accepted', sessionId: context.session.id, inputIds: input.inputIds,
                        delivery: input.delivery, emittedAtMs: 1, sequence: ++nativeSequence });
                    emitNative?.({ kind: 'turn-start', sessionId: context.session.id, turnId,
                        startedBy: 'host', emittedAtMs: 1, sequence: ++nativeSequence });
                    queueMicrotask(() => emitNative?.({ kind: 'turn-complete', sessionId: context.session.id, turnId,
                        emittedAtMs: 2, sequence: ++nativeSequence }));
                    return { status: 'admitted' as const };
                },
                watch: (handler: (event: AgentSessionRuntimeEvent) => void) => {
                    emitNative = handler;
                    return { dispose: () => { emitNative = undefined; } };
                },
                dispose: async () => undefined,
            };
        });
        const attestSessionOpen = vi.fn(async (params) => {
            events.push(`attest-${String(Reflect.get(params, 'phase'))}`);
            expect(params.request).toMatchObject({
                kind: 'create',
            });
            if (params.request.startupInstructions) {
                expect(params.request.startupInstructions.instructions).toContain('FULL_ROLE_PLAN');
            } else expect(nativeSupport).toBe('unsupported');
            if (Reflect.get(params, 'phase') === 'prepare' && params.request.startupInstructions) {
                expect(open).not.toHaveBeenCalled();
            }
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime: async () => ({ sessions: { open } }),
            authorizeNewTurn: async () => ({ status: 'admitted' as const }),
            attestSessionOpen,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-startup-instructions',
                agentSessionStartupInstructionsV1: startupInstructions,
            }),
        });
        expect(plan.opts).toMatchObject({ agentSessionStartupInstructionsV1: startupInstructions });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const loopSession = createMutableApiSessionClientFixture({ sessionId: 'session-startup-instructions',
            metadata: createTestMetadata({ path: '/tmp/acme-startup-instructions', permissionMode: 'default', permissionModeUpdatedAt: 0 }) });
        // The Session persistence/transport boundary admits this protected input.
        loopSession.reconcileSessionInputForProviderDispatch = async () => 'admitted';
        const permission = new ProviderEnforcedPermissionHandler(loopSession, { logPrefix: '[PERF4 native seam]' });
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-startup-instructions',
            metadata: {},
            machineId: 'machine-1',
            session: loopSession,
            transcriptSession: loopSession,
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: permission,
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
            getWorkspaceWrites: roleContext.readWorkspaceWrites,
            resolveFreshSessionSystemPrompt: async () => {
                const { resolveEffectiveCodingPromptText } = await import('@/agent/prompting/coding/resolveEffectiveCodingPrompt');
                fullPlan = await resolveEffectiveCodingPromptText({ toolDelivery: 'native_mcp',
                    settings: null, profileId: null, baseOverride: 'FULL_ROLE_PLAN', startupInstructions,
                    roleContext: await roleContext.resolvePromptContext(),
                });
                return fullPlan;
            },
        } as never);

        expect(created.operations.readSessionStartupInstructions?.()?.instructions.includes('FULL_ROLE_PLAN') ?? false)
            .toBe(nativeSupport === 'applied');
        expect(created.operations.readSessionStartupInstructionsSupport?.()).toBe(nativeSupport === 'applied');
        expect(events).toEqual(nativeSupport === 'unsupported' ? [
            'attest-prepare', 'provider-open', 'attest-prepare', 'provider-open', 'attest-commit',
        ] : [
            'attest-prepare',
            'provider-open',
            'attest-commit',
        ]);
        // Compose the real factory's support fact through its replaceable
        // runtime into the real input pump. Only native IO and Session
        // persistence are substituted, and a lost forwarding method reopens
        // the refused factory instead of delivering this full-plan prefix.
        const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode,
            { batcher: combinePermissionModeQueuedPrompts });
        const consumer = createSessionProviderInputConsumer({ messageQueue: queue,
            session: createSessionProviderInputConsumerSessionAdapter(loopSession) });
        const accepted = new Map<string, (() => void) | null>();
        const seamFailures: unknown[] = [];
        if (!created.nativeRuntime) throw new Error('Missing concrete native runtime');
        created.nativeRuntime.setOnPromptDeliveryOutcome(outcome => {
            if (outcome.type === 'input-accepted') {
                const localId = 'localInputId' in outcome ? outcome.localInputId : outcome.localId;
                accepted.get(localId)?.();
            }
        });
        let done = false;
        queue.push({ text: 'PERF4_SEAM_INPUT', localId: 'perf4-input', userMessageSeq: 17,
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' } },
        { permissionMode: 'default' });
        try {
            await runPermissionModePromptLoop({ providerName: 'External startup Agent', agentMessageType: 'qwen',
                explicitPermissionMode: undefined, session: loopSession, messageQueue: queue, inputConsumer: consumer,
                permissionHandler: permission, runtime: created.operations,
                createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({
                    agentTargetKey: `agent:${contributions.agent.pluginId}/${agentId}`, session: loopSession, isStarted,
                    runtime: { setSessionMode: modeId => created.operations.updateSessionRuntimeConfig({ modeId }),
                        setSessionConfigOption: (id, value) => created.operations.updateSessionRuntimeConfig({ configOption: { id, value } }),
                        setSessionModelSelection: async selection => { await created.operations.updateSessionRuntimeConfig({ modelId: selection.modelId }); } },
                }),
                messageBuffer: new MessageBuffer(), shouldExit: () => done,
                getAbortSignal: () => new AbortController().signal, keepAlive: () => undefined, setThinking: () => undefined,
                sendReady: () => { done = true; }, currentPermissionModeUpdatedAt: 0,
                setCurrentPermissionMode: () => undefined, setCurrentPermissionModeUpdatedAt: () => undefined,
                resolveFreshSessionSystemPrompt: async () => fullPlan,
                onPromptFailure: error => { seamFailures.push(error); },
                readSessionPromptPlanDeliveryState: () => ({ startupInstructionsSupported: true, revisionChanges: 'resume' }),
                registerProviderAcceptedEffect: (localId, effect) => { accepted.set(localId, effect); }, formatPromptErrorMessage: String,
            });
            expect(seamFailures).toEqual([]);
            expect(nativePrompts).toEqual([nativeSupport === 'applied' ? 'PERF4_SEAM_INPUT' : `${fullPlan}\n\nPERF4_SEAM_INPUT`]);
            expect(open).toHaveBeenCalledTimes(nativeSupport === 'applied' ? 1 : 2);
        } finally {
            await created.operations.resetOrDisposeRuntime();
            await permission.reset();
        }
    });

    it('opens a replacement with the admitted input mode when native permission is launch-only', async () => {
        const agentId = 'acme-launch-only-permission';
        const directory = `/tmp/${agentId}`;
        const nativeSessionId = 'retained-native-session';
        const contributions = createExternalContributionFixtures(agentId);
        const agent = { ...contributions.agent, richDefinition: {
            ...contributions.agent.richDefinition, definition: { ...contributions.agent.richDefinition.definition,
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'],
                    cancel: false, configuration: true } },
            },
        } } satisfies ResolvedAgentContribution;
        const nativePrompts: Array<{ text: string | null | undefined; launchMode: unknown }> = [];
        const open = vi.fn<NonNullable<NonNullable<AgentRuntime['sessions']>['open']>>(async (request, context) => {
            const launchMode = request.configuration?.permissionIntent.value;
            let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
            let sequence = 0;
            return {
                async updateConfiguration(update) {
                    return update.permissionIntent.value === launchMode
                        ? { status: 'applied', changed: [] }
                        : { status: 'unsupported', diagnostic: { code: 'permission_mode_launch_only', severity: 'error' } };
                },
                async send(input) {
                    if (input.delivery.kind !== 'newTurn') throw new Error('Expected a new native turn');
                    const { turnId } = input.delivery;
                    nativePrompts.push({ text: input.input.text, launchMode });
                    listener?.({ kind: 'input-accepted', sessionId: context.session.id, inputIds: input.inputIds,
                        delivery: input.delivery, emittedAtMs: 1, sequence: ++sequence });
                    listener?.({ kind: 'turn-start', sessionId: context.session.id, turnId,
                        startedBy: 'host', emittedAtMs: 1, sequence: ++sequence });
                    queueMicrotask(() => listener?.({ kind: 'turn-complete', sessionId: context.session.id, turnId,
                        emittedAtMs: 2, sequence: ++sequence }));
                    return { status: 'admitted' };
                },
                watch(handler) {
                    listener = handler;
                    handler({ kind: 'provider-session-id', sessionId: context.session.id, providerSessionId: nativeSessionId,
                        emittedAtMs: 1, sequence: ++sequence });
                    return { dispose() { listener = undefined; } };
                },
                async dispose() {},
            };
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime: async () => ({ sessions: { open } }),
            authorizeNewTurn: async () => ({ status: 'admitted' }),
            lease: createLease(agentId), backend: contributions.backend, agent, createSessionHostServiceOwners,
            sessionInput: buildPluginSessionBindingInput({ credentials, directory, permissionMode: 'safe-yolo', permissionModeUpdatedAt: 1 }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected the native Session factory');
        const metadata = createTestMetadata({ path: directory, permissionMode: 'safe-yolo', permissionModeUpdatedAt: 1 });
        const session = createMutableApiSessionClientFixture({ sessionId: `session-${agentId}`, metadata });
        session.reconcileSessionInputForProviderDispatch = async () => 'admitted';
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[Launch-only permission]' });
        const messageQueue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
            mode => mode.permissionMode, { batcher: combinePermissionModeQueuedPrompts },
        );
        const created = await plan.config.createSessionRuntime({
            directory, metadata, machineId: 'machine-1', session, transcriptSession: session, messageBuffer: {},
            mcpServers: {}, permissionHandler, getPermissionMode: () => 'safe-yolo', setThinking() {}, memoryRecallGuidanceEnabled: false,
        } as never);
        const inputConsumer = createSessionProviderInputConsumer({ messageQueue,
            session: createSessionProviderInputConsumerSessionAdapter(session) });
        for (const [index, permissionMode] of (['default', 'safe-yolo'] as const).entries()) {
            const causalPermissionAuthority = { kind: 'admittedSessionInputV1', admittedPermissionCeiling: permissionMode } as const;
            messageQueue.push({ text: `input-${index}`, localId: `input-${index}`, userMessageSeq: 17 + index,
                causalPermissionAuthority }, { permissionMode, causalPermissionAuthority });
        }
        let ready = 0;
        try {
            await runPermissionModePromptLoop({ providerName: 'External Agent', agentMessageType: 'qwen',
                explicitPermissionMode: 'safe-yolo', session, messageQueue, inputConsumer, permissionHandler, runtime: created.operations,
                createOverrideSynchronizer: () => ({ syncFromMetadata() {}, async flushPendingAfterStart() {} }),
                messageBuffer: new MessageBuffer(), shouldExit: () => ready === 2,
                getAbortSignal: () => new AbortController().signal, keepAlive() {}, setThinking() {},
                sendReady: () => { ready += 1; }, currentPermissionModeUpdatedAt: 1,
                setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
                registerProviderAcceptedEffect() {}, formatPromptErrorMessage: String,
            });
            expect(nativePrompts).toEqual([{ text: 'input-0', launchMode: 'default' }, { text: 'input-1', launchMode: 'safe-yolo' }]);
            expect(open.mock.calls.map(([request]) => request)).toMatchObject([
                { kind: 'create', configuration: { permissionIntent: { value: 'safe-yolo' } } },
                { kind: 'resume', providerSessionId: nativeSessionId, configuration: { permissionIntent: { value: 'default' } } },
                { kind: 'resume', providerSessionId: nativeSessionId, configuration: { permissionIntent: { value: 'safe-yolo' } } },
            ]);
            expect(session.getMetadataSnapshot()?.permissionMode).toBe('safe-yolo');
        } finally {
            await created.operations.resetOrDisposeRuntime();
            await permissionHandler.reset();
        }
    });

    it('keeps a rejected session-open prepare attestation pre-dispatch', async () => {
        const agentId = 'acme-session-open-prepare-failure';
        const contributions = createExternalContributionFixtures(agentId);
        const prepareFailure = new Error('session-open prepare rejected');
        const open = vi.fn(async () => ({
            send: async () => ({ status: 'admitted' as const }),
            watch: () => ({ dispose: () => undefined }),
            dispose: async () => undefined,
        }));
        const attestSessionOpen = vi.fn(async (params: Parameters<NonNullable<Parameters<typeof createNativeAgentRuntimeSessionPlan>[0]['attestSessionOpen']>>[0]) => {
            if (params.phase === 'prepare') throw prepareFailure;
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime: async () => ({ sessions: { open } }),
            authorizeNewTurn: async () => ({ status: 'admitted' as const }),
            attestSessionOpen,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-session-open-prepare-failure',
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-session-open-prepare-failure',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-open-prepare-failure',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            name: 'Error',
            message: 'session-open prepare rejected',
        });

        expect(open).not.toHaveBeenCalled();
        expect(attestSessionOpen.mock.calls.map(([input]) => input.phase)).toEqual(['prepare', 'refused']);
    });

    it('constructs the runner-owned Agent runtime only after late request-auth materialization', async () => {
        const agentId = 'acme-runner-owned-runtime';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition
                            .capabilities,
                        surfaces: ['terminal'],
                    },
                },
            },
        };
        const events: string[] = [];
        const activeTurnAdmissionWitnessReader: {
            current:
                (() => NativeAgentNewTurnAdmissionWitness | null)
                | null;
        } = { current: null };
        let currentPermissionMode: 'default' | 'yolo' = 'default';
        const nativeEventListeners =
            new Set<(event: AgentSessionRuntimeEvent) => void>();
        const sessionDispose = vi.fn(async () => undefined);
        let nativeSequence = 0;
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            events.push('provider-send');
            const inputId = request.inputIds[0];
            if (!inputId) throw new Error('expected one input id');
            for (const listener of nativeEventListeners) {
                listener({
                    sessionId:
                        'session-runner-owned-runtime',
                    sequence: ++nativeSequence,
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: [inputId],
                    delivery: request.delivery,
                });
                listener({
                    sessionId:
                        'session-runner-owned-runtime',
                    sequence: ++nativeSequence,
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            expect(activeTurnAdmissionWitnessReader.current?.()).toEqual({
                inputId,
                turnId: request.delivery.turnId,
                userMessageSeq:
                    inputId === 'input-runner-owned-runtime' ? 17 : 18,
                userMessageSeqs: [],
                callerPermissionMode: currentPermissionMode,
                ...(request.causalPermissionAuthority
                    ? {
                        causalPermissionAuthority:
                            request.causalPermissionAuthority,
                    }
                    : {}),
            });
            return { status: 'admitted' as const };
        });
        const authorizeNewTurn = vi.fn(async () => {
            events.push('daemon-admission');
            return { status: 'admitted' as const };
        });
        const attestSessionOpen = vi.fn(async () => {
            events.push('attest-open');
        });
        const resolveTerminalLaunch = vi.fn(() => ({
            argv: ['--runner-local-terminal'],
        }));
        const open = vi.fn(async () => {
            events.push('open');
            return {
                send,
                watch(listener: (event: AgentSessionRuntimeEvent) => void) {
                    nativeEventListeners.add(listener);
                    return {
                        dispose: () => {
                            nativeEventListeners.delete(listener);
                        },
                    };
                },
                dispose: sessionDispose,
            };
        });
        const createRunnerRuntime = vi.fn(async () => {
            events.push('create-runtime');
            return {
                sessions: { open },
                surfaces: {
                    terminal: {
                        resolveLaunch: resolveTerminalLaunch,
                    },
                },
            } satisfies AgentRuntime;
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime: createRunnerRuntime,
            authorizeNewTurn,
            attestSessionOpen,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            createInvocationServices: async (input) => {
                events.push('prepare-services');
                activeTurnAdmissionWitnessReader.current =
                    input.readActiveTurnAdmissionWitness;
                return createUnavailablePluginServices();
            },
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-runner-owned-runtime',
                resolveLateEnvironment: async () => {
                    events.push('request-auth');
                    return {
                        environmentVariables: {},
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [],
                    };
                },
            }),
        });
        expect(createRunnerRuntime).not.toHaveBeenCalled();
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const turnMutations: SessionTurnMutationV1[] = [];
        const session = createMutableApiSessionClientFixture({
            sessionId: 'session-runner-owned-runtime',
            overrides: {
                getLastObservedMessageSeq: () => 42,
                enqueueSessionTurnMutation: async (mutation: SessionTurnMutationV1) => {
                    turnMutations.push(mutation);
                },
            },
        });

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-owned-runtime',
            metadata: {},
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            messageQueue: new MessageQueue2<
                { permissionMode: string },
                { text: string }
            >((mode) => mode.permissionMode),
            mcpServers: {},
            permissionHandler: createProviderEnforcedPermissionHandler({
                session,
                logPrefix: '[runner-owned runtime test]',
            }),
            getPermissionMode: () => currentPermissionMode,
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(events).toEqual([
            'request-auth',
            'create-runtime',
            'prepare-services',
            'attest-open',
            'open',
            'attest-open',
        ]);
        expect(createRunnerRuntime).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(sessionDispose).not.toHaveBeenCalled();
        expect(created.terminalRemoteModeLoop).not.toBeNull();
        expect(resolveTerminalLaunch).not.toHaveBeenCalled();
        const canonicalTerminalEvents: AgentSessionRuntimeEvent[] = [];
        const unsubscribeCanonical = created.operations.subscribeRuntimeEvents((event) => {
            if ('kind' in event && event.kind === 'turn-complete') canonicalTerminalEvents.push(event);
        });

        await created.operations.sendTurnPrompt('hello runner', {
            turnId: 'turn-runner-owned-runtime',
            localId: 'input-runner-owned-runtime',
            userMessageSeq: 17,
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'read-only',
            },
        });
        expect(events).toEqual([
            'request-auth',
            'create-runtime',
            'prepare-services',
            'attest-open',
            'open',
            'attest-open',
            'daemon-admission',
            'provider-send',
        ]);
        expect(authorizeNewTurn).toHaveBeenCalledWith(
            {
                inputId: 'input-runner-owned-runtime',
                turnId: 'turn-runner-owned-runtime',
                userMessageSeq: 17,
                userMessageSeqs: [],
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'read-only',
                },
            },
            { signal: expect.any(AbortSignal) },
        );
        expect(attestSessionOpen).toHaveBeenCalledWith({
            phase: 'commit',
            request: expect.objectContaining({
                kind: 'create',
                sessionId:
                    'session-runner-owned-runtime',
            }),
            providerSessionId: null,
            signal: expect.any(AbortSignal),
        });
        expect(activeTurnAdmissionWitnessReader.current?.()).toEqual({
            inputId: 'input-runner-owned-runtime',
            turnId: 'turn-runner-owned-runtime',
            userMessageSeq: 17,
            userMessageSeqs: [],
            callerPermissionMode: 'default',
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'read-only',
            },
        });
        for (const listener of nativeEventListeners) {
            listener({
                sessionId: 'session-runner-owned-runtime',
                sequence: ++nativeSequence,
                emittedAtMs: 3,
                kind: 'turn-complete',
                turnId: 'turn-runner-owned-runtime',
            });
        }
        await vi.waitFor(() => {
            expect(canonicalTerminalEvents).toHaveLength(1);
        });
        // Native evidence must not append anchors before the host's serialized
        // begin/transcript ACKs. The real host composition verifies their values.
        expect(turnMutations).not.toContainEqual(expect.objectContaining({
            action: 'append_transcript_anchors',
            turnId: 'turn-runner-owned-runtime',
        }));
        expect(activeTurnAdmissionWitnessReader.current?.()).toBeNull();

        currentPermissionMode = 'yolo';
        await created.operations.sendTurnPrompt('next runner turn', {
            turnId: 'turn-runner-owned-runtime-next',
            localId: 'input-runner-owned-runtime-next',
            userMessageSeq: 18,
        });
        expect(activeTurnAdmissionWitnessReader.current?.()).toEqual({
            inputId: 'input-runner-owned-runtime-next',
            turnId: 'turn-runner-owned-runtime-next',
            userMessageSeq: 18,
            userMessageSeqs: [],
            callerPermissionMode: 'yolo',
        });
        for (const listener of nativeEventListeners) {
            listener({
                sessionId: 'session-runner-owned-runtime',
                sequence: ++nativeSequence,
                emittedAtMs: 4,
                kind: 'turn-complete',
                turnId: 'turn-runner-owned-runtime',
            });
        }
        expect(activeTurnAdmissionWitnessReader.current?.()).toEqual({
            inputId: 'input-runner-owned-runtime-next',
            turnId: 'turn-runner-owned-runtime-next',
            userMessageSeq: 18,
            userMessageSeqs: [],
            callerPermissionMode: 'yolo',
        });
        for (const listener of nativeEventListeners) {
            listener({
                sessionId: 'session-runner-owned-runtime',
                sequence: ++nativeSequence,
                emittedAtMs: 5,
                kind: 'turn-complete',
                turnId: 'turn-runner-owned-runtime-next',
            });
        }
        expect(activeTurnAdmissionWitnessReader.current?.()).toBeNull();
        expect(sessionDispose).not.toHaveBeenCalled();

        unsubscribeCanonical?.();
        await created.operations.resetOrDisposeRuntime();
        expect(sessionDispose).toHaveBeenCalledOnce();
    });

    it('retries only runner runtime-source retirement after session disposal succeeds', async () => {
        const agentId = 'acme-runner-retirement-owner';
        const contributions = createExternalContributionFixtures(agentId);
        const retirementFailure = new Error(
            'runner runtime-source retirement failed',
        );
        const retireRuntimeSource = vi.fn()
            .mockRejectedValueOnce(retirementFailure)
            .mockResolvedValueOnce(undefined);
        const sessionDispose = vi.fn(async () => undefined);
        const hostServicesDispose = vi.fn(async () => undefined);
        const hostServices = Object.freeze({
            ...createSessionHostServiceOwners(),
            dispose: hostServicesDispose,
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    open: async () => ({
                        send: vi.fn(async () => ({
                            status: 'admitted' as const,
                        })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: sessionDispose,
                    }),
                },
            },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => hostServices,
            retireRuntimeSource,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-runner-retirement-owner',
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-retirement-owner',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-runner-retirement-owner',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        await expect(created.operations.resetOrDisposeRuntime())
            .rejects.toBe(retirementFailure);
        await expect(created.operations.resetOrDisposeRuntime())
            .resolves.toBeUndefined();
        await expect(created.operations.resetOrDisposeRuntime())
            .resolves.toBeUndefined();
        expect(sessionDispose).toHaveBeenCalledOnce();
        expect(hostServicesDispose).toHaveBeenCalledOnce();
        expect(retireRuntimeSource).toHaveBeenCalledTimes(2);
    });

    it('carries the account provider state-sharing choice into the native open request', async () => {
        const agentId = 'acme-native-state-sharing';
        const contributions = createExternalContributionFixtures(agentId);
        let openedStateSharing: AgentSessionOpenRequest['stateSharing'];
        const open = vi.fn(async (request: AgentSessionOpenRequest) => {
            openedStateSharing = request.stateSharing;
            return {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(async () => undefined),
            };
        });
        const openStateSharingFor = async (
            settings: Readonly<Record<string, unknown>>,
        ): Promise<AgentSessionOpenRequest['stateSharing']> => {
            openedStateSharing = undefined;
            setActiveAccountSettingsSnapshot({
                source: 'cache',
                settings: accountSettingsParse(settings),
                settingsVersion: 1,
                loadedAtMs: 1,
                settingsSecretsReadKeys: [],
            });
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime: { sessions: { open } },
                lease: createLease(agentId),
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () =>
                    createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({
                    credentials,
                    directory: '/tmp/acme-native-state-sharing',
                }),
            });
            if (!plan.config.createSessionRuntime) {
                throw new Error('expected a session runtime factory');
            }
            await plan.config.createSessionRuntime({
                directory: '/tmp/acme-native-state-sharing',
                metadata: {},
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort(
                    'session-native-state-sharing',
                ),
                transcriptSession: {},
                messageBuffer: {},
                mcpServers: {},
                permissionHandler: {},
                getPermissionMode: () => 'default',
                setThinking: () => undefined,
                memoryRecallGuidanceEnabled: false,
            } as never);
            return openedStateSharing;
        };

        try {
            expect(await openStateSharingFor({})).toEqual({
                configMode: 'linked',
                stateMode: 'shared',
            });
            // An Agent that materializes its own launch-time home never reaches
            // the connected-service materializer, so the user's explicit choice
            // only survives if the host puts it on the open request itself.
            expect(await openStateSharingFor({
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    byAgentId: { [agentId]: { stateMode: 'isolated' } },
                },
            })).toEqual({ configMode: 'linked', stateMode: 'isolated' });
        } finally {
            resetActiveAccountSettingsSnapshotForTests();
        }
    });

    it.each(['metadata', 'qualified_metadata', 'foreign_metadata', 'bootstrap', 'bootstrap_over_retained_metadata'] as const)('binds the retained runtime descriptor to the native Agent for startup presentation and open (%s)', async source => {
        const agentId = 'cursor';
        const pluginId = 'happier.agent.cursor';
        const contributions = createExternalContributionFixtures(agentId);
        const bundled = { pluginId, provenance: 'first_party' as const, source: { kind: 'bundled' as const } };
        const runtimeDescriptorV1 = {
            v: 1 as const,
            agentId: source === 'qualified_metadata' ? 'happier.agent.cursor/cursor'
                : source === 'foreign_metadata' ? 'acme.agent-plugin/cursor' : agentId,
            agent: {
                providerSessionId: 'provider-session-1',
                sessionFile: '/agent/sessions/provider-session-1.jsonl',
            },
        };
        const sessionInput = buildPluginSessionBindingInput({
            credentials,
            directory: '/tmp/acme-native-runtime-descriptor',
        });
        const open = vi.fn(async (_request: AgentSessionOpenRequest) => {
            return {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(async () => undefined),
            };
        });
        const retained = source === 'metadata' || source === 'qualified_metadata' || source === 'foreign_metadata';
        const resolveTerminalPresentation = vi.fn(async () => ({ kind: 'none' as const }));
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: { ...createLease(agentId), pluginId },
            backend: { ...contributions.backend, ...bundled },
            agent: { ...contributions.agent, ...bundled, richDefinition: {
                ...contributions.agent.richDefinition, provenance: bundled.provenance,
            } },
            executionSurfaces: { ...createEmptyBackendExecutionSurfaces(), resolveTerminalPresentation },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: retained ? sessionInput : {
                ...sessionInput,
                bootstrap: { ...sessionInput.bootstrap, runtimeDescriptorV1 },
            },
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-runtime-descriptor',
            metadata: retained ? { runtimeDescriptorV1 }
                : source === 'bootstrap_over_retained_metadata'
                    ? { runtimeDescriptorV1: { ...runtimeDescriptorV1, agent: { backendMode: 'previous-driver' } } }
                    : {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-native-runtime-descriptor',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        const expected = source === 'foreign_metadata' ? undefined : { ...runtimeDescriptorV1, agentId };
        expect(resolveTerminalPresentation).toHaveBeenCalledWith(expect.objectContaining({ runtimeDescriptorV1: expected }));
        expect(open).toHaveBeenCalledOnce();
        expect(open.mock.calls[0]?.[0].runtimeDescriptorV1).toEqual(expected);
    });

    it('claims and redacts host-private late Profile environment immediately before native open', () => inHostedSession(async () => {
        const agentId = 'acme-native-late-profile';
        const contributions = createExternalContributionFixtures(agentId);
        const events: string[] = [];
        const dispose = vi.fn(async () => undefined);
        const open = vi.fn(async (request) => {
            events.push('open');
            expect(request.launchEnvironment?.values).toMatchObject({
                PROFILE_SECRET: 'profile-plaintext',
            });
            if (process.platform !== 'win32') {
                // Claude Code 2.1.301's native shell snapshot writes inherited
                // PATH explicitly, using an empty value when it is absent.
                // Model that third-party process boundary, then run real Bash/Git.
                const child = spawnSync(process.execPath, ['-e', `
                    const shell = require('node:child_process').spawnSync('/bin/bash', ['-c', 'git --version'], {
                        env: { ...process.env, PATH: process.env.PATH ?? '' }, encoding: 'utf8',
                    });
                    process.stdout.write(JSON.stringify({ status: shell.status, stdout: shell.stdout, stderr: shell.stderr }));
                `], { env: request.launchEnvironment?.values, encoding: 'utf8' });
                expect(child.status).toBe(0);
                expect(JSON.parse(child.stdout)).toMatchObject({ status: 0, stdout: expect.stringMatching(/^git version /u) });
            }
            expect(redactBugReportSensitiveText(
                'value=profile-plaintext',
            )).toBe('value=[REDACTED]');
            return {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose,
            };
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-late-profile',
                resolveLateEnvironment: async () => {
                    events.push('claim');
                    return {
                        environmentVariables: {
                            PROFILE_SECRET: 'profile-plaintext',
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [
                            'PROFILE_SECRET',
                        ],
                    };
                },
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-late-profile',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-native-late-profile',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(events).toEqual(['claim', 'open']);
        expect(redactBugReportSensitiveText(
            'value=profile-plaintext',
        )).toBe('value=[REDACTED]');
        // This process writes the Session transcript: an Agent echo of the saved secret stays out of it.
        expect(redactTranscriptSecrets({ text: 'value=profile-plaintext' }))
            .toEqual({ text: 'value=[redacted]' });
        await created.operations.resetOrDisposeRuntime();
        expect(dispose).toHaveBeenCalledOnce();
        expect(redactBugReportSensitiveText(
            'value=profile-plaintext',
        )).toBe('value=profile-plaintext');
        expect(redactTranscriptSecrets({ text: 'value=profile-plaintext' }))
            .toEqual({ text: 'value=profile-plaintext' });
    }));

    it('preserves missing Agent CLI diagnosis across native Session startup failure cleanup', async () => {
        const agentId = 'acme-native-missing-cli';
        const contributions = createExternalContributionFixtures(agentId);
        const secret = 'private-startup-environment';
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { async open() {
                throw new PluginError({
                    code: 'agent_cli_missing', retryable: false,
                    message: `Agent CLI unavailable: ${secret}`,
                });
            } } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-missing-cli',
                resolveLateEnvironment: async () => ({
                    environmentVariables: { PROFILE_SECRET: secret },
                    unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: ['PROFILE_SECRET'],
                }),
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected a native Session factory');
        const failure = await Promise.resolve(plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-missing-cli', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-native-missing-cli'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).then(() => undefined, (error: unknown) => error);
        expect(failure).toMatchObject({ code: 'agent_cli_missing', retryable: false });
        const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failure });
        expect(issue).toMatchObject({ code: 'agent_cli_missing', source: 'dependency_failure' });
        expect(issue.sanitizedPreview).toMatch(/install.*CLI|CLI.*install/iu);
        expect(JSON.stringify(issue)).not.toContain(secret);
        expect(JSON.stringify(issue)).not.toContain('after acceptance');
    });

    it.each([{ cleanupFails: false }, { cleanupFails: true }])(
        'preserves and sanitizes the native open failure when cleanupFails=$cleanupFails',
        async ({ cleanupFails }) => {
            const agentId = cleanupFails
                ? 'acme-native-late-cleanup-error'
                : 'acme-native-late-open-error';
            const secret = cleanupFails
                ? 'profile-cleanup-secret'
                : 'profile-open-secret';
            const contributions =
                createExternalContributionFixtures(agentId);
            const disposeHostServices = vi.fn(async () => {
                if (cleanupFails) {
                    const error = new Error(
                        `host cleanup failed: ${secret}`,
                    );
                    error.stack =
                        `Error: host cleanup failed: ${secret}\n`
                        + `    at cleanup (${secret}:1:1)`;
                    throw error;
                }
            });
            const open = vi.fn(async () => {
                const error = new Error(
                    `native open failed: ${secret}`,
                );
                error.stack =
                    `Error: native open failed: ${secret}\n`
                    + `    at open (${secret}:1:1)`;
                throw error;
            });
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime: { sessions: { open } },
                lease: createLease(agentId),
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () => Object.freeze({
                    ...createSessionHostServiceOwners(),
                    dispose: disposeHostServices,
                }),
                sessionInput: buildPluginSessionBindingInput({
                    credentials,
                    directory: `/tmp/${agentId}`,
                    resolveLateEnvironment: async () => ({
                        environmentVariables: {
                            PROFILE_SECRET: secret,
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [
                            'PROFILE_SECRET',
                        ],
                    }),
                }),
            });
            if (!plan.config.createSessionRuntime) {
                throw new Error('expected a session runtime factory');
            }
            let propagated: unknown = null;
            try {
                await plan.config.createSessionRuntime({
                    directory: `/tmp/${agentId}`,
                    metadata: {},
                    machineId: 'machine-1',
                    session: createNativeSessionClientTestPort(
                        `session-${agentId}`,
                    ),
                    transcriptSession: {},
                    messageBuffer: {},
                    mcpServers: {},
                    permissionHandler: {},
                    getPermissionMode: () => 'default',
                    setThinking: () => undefined,
                    memoryRecallGuidanceEnabled: false,
                } as never);
            } catch (error) {
                propagated = error;
            }

            expect(propagated).toBeInstanceOf(Error);
            const propagatedError = propagated as Error;
            expect(propagatedError.message).toContain('native open failed');
            expect(
                `${propagatedError.name}\n`
                + `${propagatedError.message}\n`
                + `${propagatedError.stack ?? ''}`,
            ).not.toContain(secret);
            expect(propagatedError.message).toContain('[REDACTED]');
            expect(Reflect.get(propagatedError, 'cause')).toBeUndefined();
            expect(disposeHostServices).toHaveBeenCalledOnce();
            expect(redactBugReportSensitiveText(
                `value=${secret}`,
            )).toBe(`value=${secret}`);
        },
    );

    it('returns a late Provider binding admission to the host without publishing metadata', async () => {
        const agentId = 'codex';
        const agentTargetKey = `backend:${agentId}` as const;
        const externalContributions =
            createExternalContributionFixtures(agentId);
        const metadata = externalProviderBindingMetadata(
            'pc_late',
            'late-model',
            agentTargetKey,
        );
        const contributions = {
            backend: {
                ...externalContributions.backend,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
            },
            agent: {
                ...externalContributions.agent,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
                richDefinition: {
                    ...externalContributions.agent.richDefinition,
                    definition: {
                        ...externalContributions.agent.richDefinition.definition,
                        providerRequirements:
                            metadata.runtimeBindingBasis.agentSupport,
                    },
                },
            },
        };
        const dispose = vi.fn(async () => undefined);
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose,
        }));
        const materialization = Object.freeze({
            v: 1 as const,
            kind: 'engineConfig' as const,
            engineConfig: Object.freeze({}),
        });
        const updateMetadataAsCurrentPublisher = vi.fn(async () => {
            throw Object.assign(
                new Error('publisher superseded'),
                {
                    code: 'session_publisher_authority_lost',
                    retryable: false,
                },
            );
        });
        const session = createNativeSessionClientTestPort(
            'session-native-late-provider',
            {
                updateMetadataAsCurrentPublisher,
            },
        );
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: {
                ...createLease(agentId),
                pluginId: 'happier.agent.codex',
            },
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-late-provider',
                backendTarget: {
                    kind: 'backend',
                    backendId: 'codex',
                },
                modelSelection: {
                    v: 1,
                    updatedAt: 1,
                    ref: {
                        agentTargetKey: 'agent:happier.agent.codex/codex',
                        providerConnectionId: 'pc_late',
                        modelId: 'late-model',
                    },
                },
                resolveLateEnvironment: async () => ({
                    environmentVariables: {
                        HAPPIER_CODEX_PROVIDER_API_KEY:
                            'provider-plaintext',
                        [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]:
                            serializeProviderBindingLaunchHandoffForEnv(
                                materialization,
                                metadata,
                            ),
                    },
                    unsetEnvironmentVariables: [
                        'OPENAI_API_KEY',
                        'CODEX_API_KEY',
                    ],
                    sensitiveEnvironmentVariableNames: [],
                }),
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-late-provider',
            metadata: {
                providerBindingV1: metadata,
            },
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(open).toHaveBeenCalledOnce();
        expect(dispose).not.toHaveBeenCalled();
        expect(updateMetadataAsCurrentPublisher).not.toHaveBeenCalled();
        expect((created as Readonly<{
            admittedProviderBindingHandoff?: unknown;
        }>).admittedProviderBindingHandoff).toEqual({
            v: 1,
            materialization,
            sessionBindingMetadata: metadata,
        });
    });

    it('keeps late config-file materialization in persistent runner custody until Session disposal', async () => {
        const agentId = 'codex';
        const agentTargetKey = `backend:${agentId}` as const;
        const externalContributions =
            createExternalContributionFixtures(agentId);
        const metadata = externalProviderBindingMetadata(
            'pc_retained',
            'retained-model',
            agentTargetKey,
            'configFile',
        );
        const contributions = {
            backend: {
                ...externalContributions.backend,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
            },
            agent: {
                ...externalContributions.agent,
                provenance: 'first_party' as const,
                source: { kind: 'bundled' as const },
                pluginId: 'happier.agent.codex',
                richDefinition: {
                    ...externalContributions.agent.richDefinition,
                    definition: {
                        ...externalContributions.agent.richDefinition.definition,
                        providerRequirements:
                            metadata.runtimeBindingBasis.agentSupport,
                    },
                },
            },
        };
        const materializationBaseDir = join(
            happierConfiguration.happyHomeDir,
            'providers',
            'materialized',
        );
        await mkdir(materializationBaseDir, { recursive: true, mode: 0o700 });
        const materializationRoot = await mkdtemp(
            join(materializationBaseDir, 'provider-binding-'),
        );
        await writeFile(join(materializationRoot, 'provider.json'), '{}');
        const runnerRedactionClose = vi.fn();
        const runnerRedaction = vi.spyOn(
            providerBindingRuntimeDiagnosticRedaction,
            'beginSessionLaunchSecretRedaction',
        ).mockReturnValue({ close: runnerRedactionClose });
        try {
            const generationController = new AbortController();
            const sessionDispose = vi.fn(async () => undefined);
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime: {
                    sessions: {
                        open: vi.fn(async () => ({
                            send: vi.fn(async () => ({ status: 'admitted' as const })),
                            watch: () => ({ dispose: () => undefined }),
                            dispose: sessionDispose,
                        })),
                    },
                },
                lease: {
                    ...createLease(agentId),
                    pluginId: 'happier.agent.codex',
                },
                generationSignal: generationController.signal,
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () =>
                    createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({
                    credentials,
                    directory: '/tmp/acme-native-retained-provider',
                    backendTarget: {
                        kind: 'backend',
                        backendId: 'codex',
                    },
                    modelSelection: {
                        v: 1,
                        updatedAt: 1,
                        ref: {
                            agentTargetKey: 'agent:happier.agent.codex/codex',
                            providerConnectionId: 'pc_retained',
                            modelId: 'retained-model',
                        },
                    },
                    resolveLateEnvironment: async () => ({
                        environmentVariables: {
                            [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]:
                                serializeProviderBindingLaunchHandoffForEnv({
                                    v: 1,
                                    kind: 'configFile',
                                    rootPath: materializationRoot,
                                    relativePaths: ['provider.json'],
                                }, metadata),
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [],
                        transcriptSecretValues: ['retained-file-fixture-credential'],
                    }),
                }),
            });
            if (!plan.config.createSessionRuntime) {
                throw new Error('expected a session runtime factory');
            }

            const created = await plan.config.createSessionRuntime({
                directory: '/tmp/acme-native-retained-provider',
                metadata: { providerBindingV1: metadata },
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort(
                    'session-native-retained-provider',
                ),
                transcriptSession: {},
                messageBuffer: {},
                mcpServers: {},
                permissionHandler: {},
                getPermissionMode: () => 'default',
                setThinking: () => undefined,
                memoryRecallGuidanceEnabled: false,
            } as never);

            expect(await stat(materializationRoot)).toBeDefined();
            generationController.abort(
                new Error('hard-revoked retained generation'),
            );
            await vi.waitFor(() => {
                expect(sessionDispose).toHaveBeenCalledOnce();
                expect(runnerRedactionClose).toHaveBeenCalledOnce();
            });
            await expect(stat(materializationRoot)).rejects.toMatchObject({
                code: 'ENOENT',
            });
            await created.operations.resetOrDisposeRuntime();
            expect(sessionDispose).toHaveBeenCalledOnce();
            expect(runnerRedactionClose).toHaveBeenCalledOnce();
            await expect(stat(materializationRoot)).rejects.toMatchObject({
                code: 'ENOENT',
            });
        } finally {
            runnerRedaction.mockRestore();
            await rm(materializationRoot, { recursive: true, force: true });
        }
    });

    it('reads Cloud replay once per binding and recognizes a same-sequence alias committed after resume', async () => {
        const agentId = 'acme-cloud-observer';
        const { agent, backend } = createExternalContributionFixtures(agentId);
        const runtimeDescriptorV1 = { v: 1, agentId, agent: { source: 'cloud' } } as const;
        const directory = '/tmp/acme-cloud-observer';
        const binding = buildPluginSessionBindingInput({ credentials, directory, startedBy: 'terminal' });
        const sessionId = 'cloud-observer';
        const messageCount = 6_001;
        let baselinePages = 0;
        let resumeAliasCommitted = false;
        const delivered: string[] = [];
        const sessionPort: ReturnType<typeof createNativeSessionClientTestPort> = createNativeSessionClientTestPort(sessionId, {
            fetchCommittedTranscriptLocalIdBaseline: options => loadCommittedTranscriptLocalIdBaseline({
                ...options,
                localIds: getSessionCommittedTranscriptLocalIds(sessionPort),
                async fetchPage({ limit, beforeSeq }) {
                    baselinePages++;
                    const newest = (beforeSeq ?? messageCount + 1) - 1;
                    const count = Math.min(newest, limit);
                    const messages = Array.from({ length: count }, (_row, index) => {
                        const seq = newest - index;
                        const localId = seq === 1 ? 'native-1' : `segment-${seq}`;
                        return {
                            seq, localId,
                            ...(seq === 6 && resumeAliasCommitted ? {
                                meta: {
                                    happierStreamSegmentV1: {
                                        v: 1, segmentKind: 'assistant', segmentState: 'complete',
                                        segmentLocalId: localId, sourceMessageId: 'native-6',
                                    },
                                },
                            } : {}),
                        };
                    });
                    const hasMore = newest > count;
                    return { messages, hasMore, nextBeforeSeq: hasMore ? newest - count + 1 : null };
                },
            }),
            enqueueAgentMessageCommitted: async (_provider, _body, { localId }) => {
                delivered.push(localId);
                return { persisted: true, delivered: true, committedSequence: messageCount + 1 };
            },
        } satisfies Pick<SessionClientPort, 'fetchCommittedTranscriptLocalIdBaseline' | 'enqueueAgentMessageCommitted'>);
        const replay = (...sequences: number[]) => ({
            status: 'replay' as const,
            events: sequences.map(seq => ({
                kind: 'transcript-message-committed' as const, role: 'assistant' as const,
                sequence: seq, sessionId, messageId: `native-${seq}`, text: `provider row ${seq}`, emittedAtMs: 1,
            })),
            nextCursor: sequences.length ? `provider-${sequences.at(-1)}` : null,
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { async open(request) {
                expect(request.runtimeDescriptorV1).toEqual(runtimeDescriptorV1);
                return {
                    send: async () => ({ status: 'admitted' }),
                    watch: () => ({ dispose() {} }),
                    dispose() {},
                    readCloudTranscript: async () => {
                        if (request.kind !== 'resume') return replay(1);
                        return resumeAliasCommitted ? replay(6, messageCount + 1) : replay();
                    },
                };
            } } },
            lease: createLease(agentId), agent, backend,
            sessionInput: { ...binding, bootstrap: { ...binding.bootstrap, runtimeDescriptorV1 } },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory, metadata: { runtimeDescriptorV1 }, machineId: 'machine-1',
            session: sessionPort,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking() {}, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            const observe = created.nativeRuntime?.observeCloudTranscript;
            if (!observe) throw new Error('Cloud observation did not reach the bound host runtime');
            expect(baselinePages).toBe(0);
            await expect(observe()).resolves.toEqual({ status: 'observed' });
            expect({ baselinePages, delivered }).toEqual({ baselinePages: 13, delivered: [] });
            await created.operations.resetOrDisposeRuntime('runtime_recovery', {
                kind: 'resume', providerSessionId: 'exact-provider-session', importHistory: false,
            });
            await expect(observe()).resolves.toEqual({ status: 'observed' });
            const pagesBeforeResumedReplay = baselinePages;
            // The finalizer adds a native ID to the existing durable row. Its sequence stays 6.
            resumeAliasCommitted = true;
            await expect(observe()).resolves.toEqual({ status: 'observed' });
            expect({ pagesBeforeResumedReplay, baselinePages, delivered }).toEqual({
                pagesBeforeResumedReplay: 13, baselinePages: 26, delivered: ['native-6002'],
            });
        } finally {
            await created.operations.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    it('orders remote source observations after durable output and retires their runtime binding', async () => {
        const agentId = 'acme-remote-source';
        const base = createExternalContributionFixtures(agentId);
        const contexts: AgentSessionRuntimeContext[] = [];
        const observed: string[] = [];
        let releaseCommit!: () => void;
        const commitGate = new Promise<void>((resolve) => { releaseCommit = resolve; });
        let commitStarted!: () => void;
        const commitStart = new Promise<void>((resolve) => { commitStarted = resolve; });
        let sourceDisposed = false;
        let failSource!: (error: Error) => void;
        // The native provider transport and durable outbox are the system boundaries;
        // the host service, ordered projector, and runtime adapters remain real.
        const executeProviderSessionFollow: ExternalSessionHostOperationPort['executeProviderSessionFollow'] = async (request) => {
            await request.listener({
                kind: 'data',
                providerSessionId: request.providerSessionId,
                items: [
                    {
                        id: 'before-consumption', timestampMs: 1, kind: 'agent',
                        data: { role: 'agent', content: { type: 'message', message: 'earlier output' } },
                    },
                    { id: 'consumption', timestampMs: 2, kind: 'source_observation', data: { type: 'native-consumption' } },
                ],
                fromCursor: 'before', nextCursor: 'after',
            });
            let reportCancellation!: (error: Error) => void;
            const failure = new Promise<Error>((resolve) => { reportCancellation = resolve; });
            failSource = reportCancellation;
            return {
                status: 'following', startingCursor: 'before', failure,
                subscription: { dispose: async () => {
                    sourceDisposed = true;
                    // A source transport can finish its cancelled publication after disposal.
                    reportCancellation(new Error('source publication cancelled'));
                } },
            };
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    async open(_request, context) {
                        contexts.push(context);
                        return {
                            send: async () => ({ status: 'admitted' as const }),
                            watch: () => ({ dispose: () => undefined }),
                            observeSourceTranscript: async () => { observed.push('consumed'); },
                            dispose: async () => undefined,
                        };
                    },
                },
            },
            lease: createLease(agentId), backend: base.backend, agent: base.agent,
            externalSessionHostOperations: {
                bindSession: () => {
                    let retired = false;
                    return {
                        executeFollow: async () => ({ status: 'unavailable' as const, code: 'not-configured' }),
                        executeProviderSessionFollow: async (request) => {
                            if (retired) throw new Error('retired provider transport');
                            return await executeProviderSessionFollow(request);
                        },
                        retire: async () => { retired = true; },
                    };
                },
            },
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-remote-source' }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-remote-source', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('remote-source-session', {
                fetchCommittedTranscriptLocalIdBaseline: async () => ({ localIds: new Set<string>(), complete: true }),
                enqueueAgentMessageCommitted: async () => {
                    observed.push('commit-started');
                    commitStarted();
                    await commitGate;
                    observed.push('committed');
                    return { persisted: true, delivered: true };
                },
            }),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        let binding: Readonly<{ dispose(): Promise<void>; failure?: Promise<Error> }> | undefined;
        const following = contexts[0]!.session.services.transcripts.followSource?.({
            providerSessionId: 'native-source', replay: 'fresh',
        });
        try {
            // Missing remote binding is an observable no-output failure, not a setup throw.
            await Promise.race([commitStart, following]);
            expect(observed).toEqual(['commit-started']);
            releaseCommit();
            binding = await following;
            expect(observed).toEqual(['commit-started', 'committed', 'consumed']);
            await binding?.dispose();
            expect(contexts[0]!.signal.aborted).toBe(false);
            binding = await contexts[0]!.session.services.transcripts.followSource!({
                providerSessionId: 'rotated-native-source', replay: 'fresh',
            });
            expect(observed).toEqual([
                'commit-started', 'committed', 'consumed',
                'consumed',
            ]);
            await created.operations.resetOrDisposeRuntime('runtime_recovery', { kind: 'create' });
            expect(sourceDisposed).toBe(true);
            await expect(contexts[0]!.session.services.transcripts.followSource!({
                providerSessionId: 'native-source', replay: 'historical',
            })).rejects.toThrow();
            expect(contexts).toHaveLength(2);
            binding = await contexts[1]!.session.services.transcripts.followSource!({
                providerSessionId: 'native-source', replay: 'historical',
            });
            expect(observed).toEqual([
                'commit-started', 'committed', 'consumed',
                'consumed',
                'consumed',
            ]);
            failSource(new Error('active source transport failed'));
            expect(binding?.failure).toBeDefined();
            await expect(binding?.failure).resolves.toMatchObject({ message: 'active source transport failed' });
            expect(contexts[1]!.signal.aborted).toBe(false);
        } finally {
            releaseCommit();
            await following?.catch(() => undefined);
            await binding?.dispose();
            await created.operations.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    // Someone else's Session on a shared computer, and every Session of a Restricted one, runs without the settings
    // of an Account. Without the follow its work stayed unknown, and the computer never slept.
    it.each(['account', 'session'] as const)('follows the Agent\'s own transcript when the settings come from the %s', async accountSettingsAuthority => {
        const agentId = 'acme-declared-source';
        const base = createExternalContributionFixtures(agentId);
        const contexts: AgentSessionRuntimeContext[] = [];
        const agent: ResolvedAgentContribution = { ...base.agent, richDefinition: { ...base.agent.richDefinition, definition: {
            ...base.agent.richDefinition.definition, surfaces: { externalSession: { sources: [{
                sourceKind: 'terminal',
                terminalFollow: { userRowClassification: 'explicitV1' },
                schema: { fields: [{ name: 'kind', kind: 'literal', value: 'terminal' }, { name: 'projectId', kind: 'string' }] },
                key: { segments: [{ kind: 'literal', value: 'terminal' }, { kind: 'field', field: 'projectId' }] },
                instances: [{ kind: 'default', constants: { projectId: 'project-1' } }],
            }] } },
        } } };
        // The Agent's files are the boundary; the host's choice of the source and the follow stay real.
        const executeFollow = vi.fn<ExternalSessionHostOperationPort['executeFollow']>(async () => ({
            status: 'following', startingCursor: 'before', subscription: { dispose: async () => undefined },
        }));
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { async open(_request, context) {
                contexts.push(context);
                return { send: async () => ({ status: 'admitted' as const }), watch: () => ({ dispose: () => undefined }), dispose: async () => undefined };
            } } },
            lease: createLease(agentId), backend: base.backend, agent,
            executionSurfaces: { ...createEmptyBackendExecutionSurfaces(), externalSession: {
                validateSource: async ({ source }) => ({ ok: true, source }),
                listCandidates: async () => ({ candidates: [], nextCursor: null }),
                resolveLinkIdentity: async ({ source, remoteSessionId }) => ({ source, remoteSessionId }),
                pageTranscript: async () => ({ items: [], nextCursor: null, tailCursor: null, hasMore: false, truncated: false }),
                readAfterTranscript: async () => ({ outcome: 'already_current' }),
            } },
            externalSessionHostOperations: { bindSession: () => ({
                executeFollow,
                executeProviderSessionFollow: async () => ({ status: 'unavailable' as const, code: 'not-configured' }),
                retire: async () => undefined,
            }) },
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-declared-source' }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-declared-source', metadata: {}, machineId: 'machine-1', accountSettingsAuthority,
            session: createNativeSessionClientTestPort('declared-source-session', {
                fetchCommittedTranscriptLocalIdBaseline: async () => ({ localIds: new Set<string>(), complete: true }),
            }),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            const binding = await contexts[0]!.session.services.transcripts.followSource!({ providerSessionId: 'native-declared', replay: 'fresh' });
            expect(executeFollow).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: 'terminal', projectId: 'project-1' } }));
            await binding.dispose();
        } finally {
            await created.operations.resetOrDisposeRuntime('runtime_recovery').catch(() => undefined);
        }
    });

    // A native fork copies the parent's conversation into a file of its own: every row gets a new id, the older rows
    // keep their time and the last one gets the time of the copy. The App shows the parent's rows above the child's.
    it.each([
        ['a native fork that is written to before its lineage is stored', 'fork', undefined, false],
        ['a native fork that is opened again', 'resume', 'provider_native', false],
        ['an imported conversation, which has no parent rows to show', 'resume', 'external_native_import', true],
        ['an ordinary Session', 'resume', undefined, true],
    ] as const)('stores the older conversation for %s only where nobody else has it', async (_label, kind, strategy, keepsOlder) => {
        const agentId = 'acme-forked-source';
        const base = createExternalContributionFixtures(agentId);
        const contexts: AgentSessionRuntimeContext[] = [];
        const stored: string[] = [];
        let copiedAtMs = 0;
        const richAgent: ResolvedAgentContribution = { ...base.agent, richDefinition: { ...base.agent.richDefinition, definition: {
            ...base.agent.richDefinition.definition, capabilities: { ...base.agent.richDefinition.definition.capabilities,
                sessions: { ...base.agent.richDefinition.definition.capabilities.sessions, open: ['create', 'resume', 'fork'] } },
        } } };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { async open(_request, context) {
                contexts.push(context);
                copiedAtMs = Date.now();
                await new Promise(resolve => setTimeout(resolve, 5));
                return { send: async () => ({ status: 'admitted' as const }), watch: () => ({ dispose: () => undefined }),
                    dispose: async () => undefined };
            } } },
            lease: createLease(agentId), backend: base.backend, agent: richAgent,
            externalSessionHostOperations: { bindSession: () => ({
                executeFollow: async () => ({ status: 'unavailable' as const, code: 'not-configured' }),
                executeProviderSessionFollow: async request => {
                    const row = (message: string, timestampMs: number) => ({ id: message, timestampMs, kind: 'agent' as const,
                        data: { role: 'agent', content: { type: 'message', message } } });
                    await request.listener({ kind: 'data', phase: 'initial_replay', providerSessionId: request.providerSessionId,
                        items: [row('older', 100), row('last before the fork', copiedAtMs), row('answer in this Session', Date.now())],
                        fromCursor: null, nextCursor: 'after' });
                    return { status: 'following', startingCursor: 'after', subscription: { dispose: async () => undefined } };
                },
                retire: async () => undefined,
            }) },
            sessionInput: { ...buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-forked-source',
                ...(kind === 'resume' ? { resume: 'native-child' } : {}) }),
                ...(kind === 'fork' ? { nativeForkSource: { sessionId: 'host-parent', providerSessionId: 'native-parent', cwd: '/tmp/acme-forked-source' } } : {}) },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected runtime factory');
        const session = createNativeSessionClientTestPort('forked-source-session', {
            fetchCommittedTranscriptLocalIdBaseline: async () => ({ localIds: new Set<string>(), complete: true }),
            getMetadataSnapshot: () => createTestMetadata(strategy ? { forkV1: { v: 1, parentSessionId: 'host-parent',
                parentCutoffSeqInclusive: 4, createdAtMs: copiedAtMs + 2, strategy } } : {}),
            enqueueAgentMessageCommitted: async (_provider: unknown, body: { message?: string }) => {
                stored.push(body.message ?? '');
                return { persisted: true, delivered: true };
            },
        });
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-forked-source', metadata: {}, machineId: 'machine-1', session,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            await contexts[0]!.session.services.transcripts.followSource!({ providerSessionId: 'native-child', replay: 'historical' });
            expect(stored).toEqual([...(keepsOlder ? ['older', 'last before the fork'] : []), 'answer in this Session']);
        } finally {
            await created.operations.resetOrDisposeRuntime('runtime_recovery').catch(() => undefined);
        }
    });

    it('routes declared configured terminal follow through the exact source and bound canonical host operation', async () => {
        const agentId = 'acme-native-terminal-agent';
        const base = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...base.agent,
            richDefinition: {
                ...base.agent.richDefinition,
                definition: {
                    ...base.agent.richDefinition.definition,
                    capabilities: { ...base.agent.richDefinition.definition.capabilities,
                        skills: { delivery: 'session_dir', nativeDisable: 'unsupported', liveReload: 'supported' } },
                    surfaces: {
                        externalSession: {
                            sources: [{
                                sourceKind: 'terminal',
                                terminalFollow: { userRowClassification: 'explicitV1' },
                                schema: {
                                    fields: [
                                        {
                                            name: 'kind',
                                            kind: 'literal',
                                            value: 'terminal',
                                        },
                                        {
                                            name: 'projectId',
                                            kind: 'string',
                                        },
                                    ],
                                },
                                key: {
                                    segments: [
                                        {
                                            kind: 'literal',
                                            value: 'terminal',
                                        },
                                        {
                                            kind: 'field',
                                            field: 'projectId',
                                        },
                                    ],
                                },
                                instances: [{
                                    kind: 'default',
                                    constants: { projectId: 'project-1' },
                                }],
                            }],
                        },
                    },
                },
            },
        };
        const disposeFollow = vi.fn(async () => undefined);
        let activeTerminalFollowListener: (
            event: HostExternalTranscriptFollowEvent,
        ) => void | Promise<void> = () => {
            throw new Error('terminal follow listener is unavailable');
        };
        const executeFollow = vi.fn<
            ExternalSessionHostOperationPort['executeFollow']
        >(async (request) => {
            activeTerminalFollowListener = request.listener;
            await request.listener({
                kind: 'data',
                items: [{
                    id: 'terminal-item-1',
                    timestampMs: 11,
                    kind: 'agent',
                    data: {
                        role: 'agent',
                        content: {
                            type: 'message',
                            message: 'terminal output',
                        },
                    },
                }],
                fromCursor: 'cursor-0',
                nextCursor: 'cursor-1',
            });
            return {
                status: 'following' as const,
                startingCursor: 'cursor-0',
                subscription: { dispose: disposeFollow },
            };
        });
        const executeProviderSessionFollow = vi.fn<
            ExternalSessionHostOperationPort['executeProviderSessionFollow']
        >(async () => ({
            status: 'following' as const,
            startingCursor: 'wrong-provider-session-route',
            subscription: { dispose: async () => undefined },
        }));
        const retireExternalSessionHostOperations = vi.fn(async () => undefined);
        const bindExternalSessionHostOperations = vi.fn(() => ({
            executeFollow,
            executeProviderSessionFollow,
            retire: retireExternalSessionHostOperations,
        }));
        // A contributed Agent is the native boundary; host terminal ownership remains real.
        const refreshSkills = vi.fn<NonNullable<AgentSessionRuntime['refreshSkills']>>(async () => ({ kind: 'applied' }));
        const skillRefresh = { skills: { pluginRoot: '/tmp/native-terminal-skills', skillsRoot: '/tmp/native-terminal-skills/skills', items: [], nativeDisables: [] } };
        const open = vi.fn(async () => {
            const providerIdentityEvent: AgentSessionRuntimeEvent = {
                sequence: 1,
                sessionId: 'session-native-terminal',
                emittedAtMs: 1,
                kind: 'provider-session-id',
                providerSessionId: 'provider-terminal-1',
            };
            return {
                refreshSkills,
                async prepareTerminalPresentation() { return { kind: 'terminal_launch' as const, plan: { argv: ['--terminal'] } }; },
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch(listener: (event: AgentSessionRuntimeEvent) => void) {
                    listener(providerIdentityEvent);
                    return { dispose: () => undefined };
                },
                dispose: vi.fn(),
            };
        });
        let terminalPublisherCurrent = true;
        const terminalProcessLaunch = vi.fn(async (_request: HostTerminalLaunchRequest) => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
        }));
        const terminalLaunch = vi.fn(async (request: HostTerminalLaunchRequest) => {
            const permitted = await request.runWithCurrentPublisherPermit(
                async () => await terminalProcessLaunch(request),
            );
            if (permitted.status === 'blocked') {
                throw new HostTerminalModelSelectionBlockedError();
            }
            return permitted.value;
        });
        const exactGValidateSource = vi.fn(async ({ source }) => ({ ok: true as const, source }));
        const exactGListCandidates = vi.fn(async () => ({ candidates: [], nextCursor: null }));
        const exactGResolveLinkIdentity = vi.fn(async ({ source, remoteSessionId }) => ({
            source,
            remoteSessionId,
        }));
        const exactGPageTranscript = vi.fn(async () => ({
            items: [], nextCursor: null, tailCursor: null, hasMore: false, truncated: false,
        }));
        const exactGReadAfterTranscript = vi.fn(async () => ({ outcome: 'already_current' as const }));
        const executionSurfaces: BackendExecutionSurfaces = {
            ...createEmptyBackendExecutionSurfaces(),
            terminalRuntime: { launch: terminalLaunch },
            externalSession: {
                validateSource: exactGValidateSource,
                listCandidates: exactGListCandidates,
                resolveLinkIdentity: exactGResolveLinkIdentity,
                pageTranscript: exactGPageTranscript,
                readAfterTranscript: exactGReadAfterTranscript,
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: { open },
                surfaces: {
                    terminal: {
                        resolveLaunch: () => ({ argv: ['--terminal'] }),
                    },
                },
            },
            lease: createLease(agentId),
            backend: base.backend,
            agent,
            executionSurfaces,
            externalSessionHostOperations: {
                bindSession: bindExternalSessionHostOperations,
            },
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-terminal',
                backendTarget: {
                    kind: 'backend',
                    backendId: agentId,
                    sourceKind: 'built_in',
                },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const messageQueue = new MessageQueue2<
            { permissionMode: string },
            { text: string }
        >((mode) => mode.permissionMode);
        const enqueueAgentMessageCommitted = vi.fn<NonNullable<SessionClientPort['enqueueAgentMessageCommitted']>>(async () => ({
            persisted: true,
            delivered: true,
        }));
        let currentSessionMetadata: Record<string, unknown> = {
            terminalRuntime: { promptInteractive: true },
            modelSelectionIntentV1: {
                v: 1,
                updatedAt: 7,
                selection: {
                    agentTargetKey: `backend:${agentId}`,
                    providerConnectionId: null,
                    modelId: 'startup-native-model',
                },
            },
        };
        type TerminalModelSelection = Readonly<{
            agentTargetKey: string;
            providerConnectionId: string | null;
            modelId: string;
        }> | null;
        let terminalModelSelection: TerminalModelSelection = {
            agentTargetKey: `backend:${agentId}`,
            providerConnectionId: null,
            modelId: 'startup-native-model',
        };
        let terminalModelSelectionBlocked = false;
        let stableTerminalEffectActive = false;
        let queuedTerminalModelSelection: TerminalModelSelection | undefined;
        const requestTerminalModelTransition = (
            selection: TerminalModelSelection,
        ): void => {
            if (stableTerminalEffectActive) {
                queuedTerminalModelSelection = selection;
                return;
            }
            terminalModelSelection = selection;
        };
        const runWithTerminalModelSelection = async <T>(
            effect: (
                selection: TerminalModelSelection,
                runWithCurrentPublisherPermit: <U>(
                    localEffect: () => Promise<U>,
                ) => Promise<
                    | Readonly<{ status: 'completed'; value: U }>
                    | Readonly<{ status: 'blocked' }>
                >,
            ) => Promise<T>,
        ): Promise<
            | Readonly<{ status: 'completed'; value: T }>
            | Readonly<{ status: 'blocked' }>
        > => {
            if (terminalModelSelectionBlocked || stableTerminalEffectActive) {
                return { status: 'blocked' };
            }
            stableTerminalEffectActive = true;
            const selection = terminalModelSelection;
            try {
                const runWithCurrentPublisherPermit = async <U>(
                    localEffect: () => Promise<U>,
                ): Promise<
                    | Readonly<{ status: 'completed'; value: U }>
                    | Readonly<{ status: 'blocked' }>
                > => {
                    if (!terminalPublisherCurrent) {
                        return { status: 'blocked' };
                    }
                    return {
                        status: 'completed',
                        value: await localEffect(),
                    };
                };
                return {
                    status: 'completed',
                    value: await effect(
                        selection,
                        runWithCurrentPublisherPermit,
                    ),
                };
            } finally {
                stableTerminalEffectActive = false;
                if (queuedTerminalModelSelection !== undefined) {
                    terminalModelSelection = queuedTerminalModelSelection;
                    queuedTerminalModelSelection = undefined;
                }
            }
        };
        let committedBaselineFailure: Error | null = null;
        const sessionPort = createNativeSessionClientTestPort(
            'session-native-terminal',
            {
                enqueueAgentMessageCommitted,
                fetchCommittedTranscriptLocalIdBaseline: async () => {
                    if (committedBaselineFailure) {
                        throw committedBaselineFailure;
                    }
                    return {
                        localIds: new Set<string>(),
                        complete: true,
                    };
                },
                getMetadataSnapshot: () => currentSessionMetadata,
            },
        );
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-terminal',
            metadata: currentSessionMetadata,
            machineId: 'machine-1',
            agentTargetKey: `backend:${agentId}`,
            session: sessionPort,
            transcriptSession: {},
            messageQueue,
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
            runnerProcessIdentity: {
                pid: 123,
                processStartTimeMs: 1_000,
            },
            startupModelSelection: {
                agentTargetKey: `backend:${agentId}`,
                providerConnectionId: null,
                modelId: 'startup-native-model',
            },
            runWithTerminalModelSelection,
        } as never);
        expect(bindExternalSessionHostOperations).toHaveBeenCalledOnce();

        expect(
            (created.operations as unknown as Readonly<Record<string, unknown>>)
                .resolveTerminalRemoteSessionModeLoop,
        ).toBeUndefined();
        const startupPresentation = await created.prepareStartupPresentation?.();
        const modeLoop = startupPresentation?.terminalRemoteModeLoop ?? null;
        expect(modeLoop).not.toBeNull();
        expect(modeLoop?.startingMode).toBe('remote');
        await created.operations.prepareTerminalPresentation?.({ modelSelection: null });
        await expect(created.nativeRuntime?.refreshSkills?.(skillRefresh)).resolves.toEqual({ kind: 'applied' });
        const unsubscribeRuntimeEvents =
            created.operations.subscribeRuntimeEvents(() => undefined);
        let remoteSettled = false;
        const remoteResult = modeLoop?.runRemote().then((result) => {
            remoteSettled = true;
            return result;
        });
        await Promise.resolve();
        await expect(sessionPort.rpcHandlerManager.invokeLocal(
            'switch',
            { to: 'remote' },
        )).resolves.toBe(true);
        await expect(sessionPort.rpcHandlerManager.invokeLocal(
            'switch',
            { to: 'unsupported' },
        )).resolves.toBe(false);
        expect(remoteSettled).toBe(false);
        await expect(sessionPort.rpcHandlerManager.invokeLocal(
            'switch',
            { to: 'local' },
        )).resolves.toBe(true);
        await expect(remoteResult).resolves.toBe('switch');
        currentSessionMetadata = {
            terminalRuntime: {
                promptInteractive: true,
                sandbox: true,
            },
            providerSessionId: 'provider-terminal-stale',
            model: 'raw-model-must-not-win',
            modelSelectionIntentV1: {
                v: 1,
                updatedAt: 8,
                selection: {
                    agentTargetKey: `backend:${agentId}`,
                    providerConnectionId: 'pc_next',
                    modelId: 'proposed-model-must-not-win',
                },
            },
        };
        await expect(sessionPort.rpcHandlerManager.invokeLocal(
            'switch',
            { to: 'local' },
        )).resolves.toBe(false);
        await expect(modeLoop?.runTerminal({ entry: 'initial' })).resolves.toEqual({ type: 'switch' });
        expect(terminalLaunch).toHaveBeenCalledWith(expect.objectContaining({
            sessionId: 'session-native-terminal',
            directory: '/tmp/acme-native-terminal',
            metadata: {
                terminalRuntime: {
                    promptInteractive: true,
                    sandbox: true,
                },
                providerSessionId: 'provider-terminal-1',
                model: 'raw-model-must-not-win',
                modelSelectionIntentV1: {
                    v: 1,
                    updatedAt: 8,
                    selection: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_next',
                        modelId: 'proposed-model-must-not-win',
                    },
                },
            },
            modelSelection: {
                agentTargetKey: `backend:${agentId}`,
                providerConnectionId: null,
                modelId: 'startup-native-model',
            },
            configuration: {
                mode: { value: null, updatedAtMs: 0 },
                model: { value: 'startup-native-model', updatedAtMs: 7, selectionSource: 'explicit' },
                permissionIntent: { value: 'default', updatedAtMs: 0 },
                options: {},
            },
            runWithCurrentPublisherPermit: expect.any(Function),
            signal: expect.any(AbortSignal),
            host: expect.objectContaining({
                transcriptFollow: expect.objectContaining({
                    bindProviderSession: expect.any(Function),
                    releaseActiveBindings: expect.any(Function),
                }),
            }),
        }));
        expect(bindExternalSessionHostOperations).toHaveBeenCalledOnce();
        expect(bindExternalSessionHostOperations).toHaveBeenCalledWith('session-native-terminal');
        expect(executeFollow).toHaveBeenCalledWith(expect.objectContaining({
            ref: expect.objectContaining({
                agentId,
                remoteSessionId: 'provider-terminal-1',
            }),
            source: {
                kind: 'terminal',
                projectId: 'project-1',
            },
            options: expect.objectContaining({
                projection: 'terminal',
                initialReplay: true,
                signal: expect.any(AbortSignal),
            }),
            listener: expect.any(Function),
        }));
        expect(executeProviderSessionFollow).not.toHaveBeenCalled();
        expect(exactGResolveLinkIdentity).toHaveBeenCalledWith(expect.objectContaining({
            remoteSessionId: 'provider-terminal-1',
            source: {
                kind: 'terminal',
                projectId: 'project-1',
            },
        }));
        expect(exactGValidateSource).toHaveBeenCalledWith({
            source: {
                kind: 'terminal',
                projectId: 'project-1',
            },
        });
        expect(exactGListCandidates).not.toHaveBeenCalled();
        expect(exactGPageTranscript).not.toHaveBeenCalled();
        expect(exactGReadAfterTranscript).not.toHaveBeenCalled();
        expect(enqueueAgentMessageCommitted).toHaveBeenCalledWith(
            agentId,
            { type: 'message', message: 'terminal output' },
            expect.objectContaining({
                localId: 'terminal-item-1',
                provenance: {
                    kind: 'non_dependent',
                    source: 'external',
                },
            }),
        );
        expect(disposeFollow).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        const launchCountBeforeModelTransitionBlock =
            terminalLaunch.mock.calls.length;
        let releaseRacingFollow = (_result: {
            status: 'following';
            startingCursor: string;
            subscription: { dispose(): void };
        }): void => {
            throw new Error('Racing follow promise was not initialized');
        };
        executeFollow.mockImplementationOnce(async () =>
            await new Promise((resolve) => {
                releaseRacingFollow = resolve;
            }));
        const racingTerminalLaunch =
            modeLoop?.runTerminal({ entry: 'switch' });
        await vi.waitFor(() => {
            expect(executeFollow).toHaveBeenCalledTimes(2);
        });
        expect(stableTerminalEffectActive).toBe(true);
        await expect(created.nativeRuntime?.refreshSkills?.(skillRefresh)).resolves.toEqual({ kind: 'restart_required', reason: 'launch_path_unsupported' });
        requestTerminalModelTransition({
            agentTargetKey: `backend:${agentId}`,
            providerConnectionId: 'pc_next',
            modelId: 'provider-model-next',
        });
        expect(terminalModelSelection).toMatchObject({
            modelId: 'startup-native-model',
        });
        releaseRacingFollow({
            status: 'following',
            startingCursor: 'cursor-racing',
            subscription: { dispose() {} },
        });
        await expect(
            racingTerminalLaunch,
        ).resolves.toEqual({ type: 'switch' });
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeModelTransitionBlock + 1,
        );
        expect(terminalLaunch).toHaveBeenLastCalledWith(
            expect.objectContaining({
                modelSelection: {
                    agentTargetKey: `backend:${agentId}`,
                    providerConnectionId: null,
                    modelId: 'startup-native-model',
                },
            }),
        );
        expect(terminalModelSelection).toMatchObject({
            providerConnectionId: 'pc_next',
            modelId: 'provider-model-next',
        });

        const launchCountBeforePublisherSuccessor =
            terminalLaunch.mock.calls.length;
        const processLaunchCountBeforePublisherSuccessor =
            terminalProcessLaunch.mock.calls.length;
        let releaseSuccessorRacingFollow = (_result: {
            status: 'following';
            startingCursor: string;
            subscription: { dispose(): void };
        }): void => {
            throw new Error('Successor racing follow promise was not initialized');
        };
        executeFollow.mockImplementationOnce(async () =>
            await new Promise((resolve) => {
                releaseSuccessorRacingFollow = resolve;
            }));
        const publisherSuccessorRace =
            modeLoop?.runTerminal({ entry: 'switch' });
        await vi.waitFor(() => {
            expect(executeFollow).toHaveBeenCalledTimes(3);
        });
        terminalPublisherCurrent = false;
        releaseSuccessorRacingFollow({
            status: 'following',
            startingCursor: 'cursor-successor-racing',
            subscription: { dispose() {} },
        });
        await expect(publisherSuccessorRace).rejects.toMatchObject({
            name: 'HostTerminalModelSelectionBlockedError',
            code: 'native_agent_terminal_model_selection_blocked',
        } satisfies Partial<HostTerminalModelSelectionBlockedError>);
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforePublisherSuccessor + 1,
        );
        expect(terminalProcessLaunch).toHaveBeenCalledTimes(
            processLaunchCountBeforePublisherSuccessor,
        );
        terminalPublisherCurrent = true;

        let releaseRacingProcessLaunch = (_result: {
            type: 'control_returned';
            reason: 'pending_input';
        }): void => {
            throw new Error('Racing terminal launch promise was not initialized');
        };
        terminalLaunch.mockImplementationOnce(async () =>
            await new Promise((resolve) => {
                releaseRacingProcessLaunch = resolve;
            }));
        const launchCountBeforeProcessResolution =
            terminalLaunch.mock.calls.length;
        const processResolutionRace =
            modeLoop?.runTerminal({ entry: 'switch' });
        await vi.waitFor(() => {
            expect(terminalLaunch).toHaveBeenCalledTimes(
                launchCountBeforeProcessResolution + 1,
            );
        });
        expect(stableTerminalEffectActive).toBe(true);
        requestTerminalModelTransition({
            agentTargetKey: `backend:${agentId}`,
            providerConnectionId: null,
            modelId: 'native-model-after-terminal',
        });
        expect(terminalModelSelection).toMatchObject({
            providerConnectionId: 'pc_next',
            modelId: 'provider-model-next',
        });
        expect(terminalLaunch).toHaveBeenLastCalledWith(
            expect.objectContaining({
                modelSelection: {
                    agentTargetKey: `backend:${agentId}`,
                    providerConnectionId: 'pc_next',
                    modelId: 'provider-model-next',
                },
            }),
        );
        releaseRacingProcessLaunch({
            type: 'control_returned',
            reason: 'pending_input',
        });
        await expect(processResolutionRace).resolves.toEqual({
            type: 'switch',
        });
        await expect(created.nativeRuntime?.refreshSkills?.(skillRefresh)).resolves.toEqual({ kind: 'applied' });
        expect(terminalModelSelection).toMatchObject({
            providerConnectionId: null,
            modelId: 'native-model-after-terminal',
        });

        let reportCompletedIterationFailure!: (error: Error) => void;
        const completedIterationFailure = new Promise<Error>((resolve) => {
            reportCompletedIterationFailure = resolve;
        });
        executeFollow.mockImplementationOnce(async (request) => {
            activeTerminalFollowListener = request.listener;
            return {
                status: 'following' as const,
                startingCursor: 'cursor-completed-iteration',
                failure: completedIterationFailure,
                subscription: { dispose: disposeFollow },
            };
        });
        await expect(
            modeLoop?.runTerminal({ entry: 'switch' }),
        ).resolves.toEqual({ type: 'switch' });

        let releaseReplacementTerminalLaunch = (): void => {
            throw new Error('replacement terminal launch was not initialized');
        };
        let replacementTerminalSignal!: AbortSignal;
        terminalLaunch.mockImplementationOnce(async (request) => {
            if (!request.signal) {
                throw new Error('replacement terminal signal is unavailable');
            }
            replacementTerminalSignal = request.signal;
            return await new Promise((resolve) => {
                releaseReplacementTerminalLaunch = () => resolve({
                    type: 'control_returned' as const,
                    reason: 'pending_input' as const,
                });
            });
        });
        const replacementTerminalRun =
            modeLoop?.runTerminal({ entry: 'switch' });
        await vi.waitFor(() => {
            expect(replacementTerminalSignal).toBeDefined();
        });

        reportCompletedIterationFailure(Object.assign(
            new Error('late completed-iteration follow failure'),
            { code: 'plugin_external_follow_provider_failed' },
        ));
        await Promise.resolve();
        await Promise.resolve();

        expect(replacementTerminalSignal.aborted).toBe(false);
        releaseReplacementTerminalLaunch();
        await expect(replacementTerminalRun).resolves.toEqual({
            type: 'switch',
        });

        let resolveFailedFollowLaunchSignal!: (
            signal: AbortSignal,
        ) => void;
        const failedFollowLaunchSignalPromise = new Promise<AbortSignal>(
            (resolve) => {
                resolveFailedFollowLaunchSignal = resolve;
            },
        );
        let releaseFailedFollowLaunch = (): void => {
            throw new Error('failed-follow terminal launch was not initialized');
        };
        terminalLaunch.mockImplementationOnce(async (request) => {
            if (!request.signal) {
                throw new Error('terminal launch signal is unavailable');
            }
            const requestSignal = request.signal;
            resolveFailedFollowLaunchSignal(requestSignal);
            return await new Promise((resolve) => {
                releaseFailedFollowLaunch = () => resolve({
                    type: 'control_returned' as const,
                    reason: 'pending_input' as const,
                });
                requestSignal.addEventListener(
                    'abort',
                    releaseFailedFollowLaunch,
                    { once: true },
                );
            });
        });
        const launchCountBeforeFollowFailure = terminalLaunch.mock.calls.length;
        const disposeCountBeforeFollowFailure = disposeFollow.mock.calls.length;
        const failedFollowRun = modeLoop?.runTerminal({ entry: 'switch' });
        await vi.waitFor(() => {
            expect(terminalLaunch).toHaveBeenCalledTimes(
                launchCountBeforeFollowFailure + 1,
            );
        });
        const failedFollowLaunchSignal =
            await failedFollowLaunchSignalPromise;
        await activeTerminalFollowListener({
            kind: 'terminated',
            reason: 'providerFailure',
            cursor: 'cursor-1',
            code: 'plugin_external_follow_provider_failed',
        });
        // ES-PEP-05: for an Agent that declares explicit terminal follow, the
        // ready binding races terminal completion. A durable follow failure wins
        // with a typed failure and stops the child, instead of leaving a live
        // terminal whose rows no transcript owner is recording. (Previously this
        // asserted the inverse: `aborted` false and the run resolving
        // `{ type: 'switch' }`, i.e. follow detaching while the terminal ran on.)
        await expect(failedFollowRun).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_provider_failed',
            phase: 'active',
        });
        expect(failedFollowLaunchSignal.aborted).toBe(true);
        await vi.waitFor(() => {
            expect(disposeFollow).toHaveBeenCalledTimes(
                disposeCountBeforeFollowFailure + 1,
            );
        });
        releaseFailedFollowLaunch();

        const closeFailure = createNativeAgentSessionEffectBoundaryError(
            'outcome_unknown_after_dispatch',
        );
        disposeFollow
            .mockRejectedValueOnce(closeFailure)
            .mockRejectedValueOnce(closeFailure);
        const followCountBeforeCloseFailure =
            executeFollow.mock.calls.length;
        const launchCountBeforeCloseFailure = terminalLaunch.mock.calls.length;
        await expect(
            modeLoop?.runTerminal({ entry: 'switch' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeCloseFailure + 1,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeCloseFailure + 1,
        );

        await expect(
            modeLoop?.runTerminal({ entry: 'switch' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeCloseFailure + 2,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeCloseFailure + 2,
        );

        await expect(
            modeLoop?.runTerminal({ entry: 'switch' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeCloseFailure + 3,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeCloseFailure + 3,
        );

        const launchCountBeforeBlockedAdmission =
            terminalLaunch.mock.calls.length;
        const followCountBeforeBlockedAdmission =
            executeFollow.mock.calls.length;
        terminalModelSelectionBlocked = true;
        await expect(
            modeLoop?.runTerminal({ entry: 'switch' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalModelSelectionBlockedError',
            code: 'native_agent_terminal_model_selection_blocked',
        } satisfies Partial<HostTerminalModelSelectionBlockedError>);
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeBlockedAdmission,
        );
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeBlockedAdmission,
        );
        terminalModelSelectionBlocked = false;
        requestTerminalModelTransition({
            agentTargetKey: `backend:${agentId}`,
            providerConnectionId: null,
            modelId: 'startup-native-model',
        });
        expect(terminalModelSelection).toEqual({
                agentTargetKey: `backend:${agentId}`,
                providerConnectionId: null,
                modelId: 'startup-native-model',
            },
        );
        let admitDelayedFollow!: () => void;
        const delayedFollowAdmission = new Promise<void>((resolve) => {
            admitDelayedFollow = resolve;
        });
        executeFollow.mockImplementationOnce(async () => {
            await delayedFollowAdmission;
            return {
                status: 'following' as const,
                startingCursor: 'cursor-delayed-admission',
                subscription: { dispose: disposeFollow },
            };
        });
        const launchCountBeforeDelayedAdmission = terminalLaunch.mock.calls.length;
        const delayedAdmissionRun = modeLoop?.runTerminal({ entry: 'switch' });
        await Promise.resolve();
        await Promise.resolve();
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeDelayedAdmission,
        );
        admitDelayedFollow();
        await expect(delayedAdmissionRun).resolves.toEqual({ type: 'switch' });
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeDelayedAdmission + 1,
        );

        const launchCountBeforeBaselineFailure = terminalLaunch.mock.calls.length;
        const processLaunchCountBeforeBaselineFailure =
            terminalProcessLaunch.mock.calls.length;
        const followCountBeforeBaselineFailure = executeFollow.mock.calls.length;
        const transcriptCountBeforeBaselineFailure =
            enqueueAgentMessageCommitted.mock.calls.length;
        committedBaselineFailure = new Error('committed baseline unavailable');
        // ES-PEP-03: baseline failure fails closed. It launches no terminal
        // process, fetches no tail cursor, writes no transcript row, preserves
        // the existing Session, and permits an explicit later retry. (Previously
        // this asserted the inverse: the run resolving `{ type: 'switch' }` with
        // `terminalLaunch` and `terminalProcessLaunch` each +1.)
        await expect(
            modeLoop?.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_unavailable',
            phase: 'bind',
        });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeBaselineFailure,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeBaselineFailure,
        );
        expect(terminalProcessLaunch).toHaveBeenCalledTimes(
            processLaunchCountBeforeBaselineFailure,
        );
        expect(enqueueAgentMessageCommitted).toHaveBeenCalledTimes(
            transcriptCountBeforeBaselineFailure,
        );

        // The explicit later retry the amendment requires: a fresh run rebinds
        // and only then launches.
        committedBaselineFailure = null;
        await expect(
            modeLoop?.runTerminal({ entry: 'initial' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeBaselineFailure + 1,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeBaselineFailure + 1,
        );
        expect(terminalProcessLaunch).toHaveBeenCalledTimes(
            processLaunchCountBeforeBaselineFailure + 1,
        );
        expect(enqueueAgentMessageCommitted).toHaveBeenCalledTimes(
            // Rebinding admits the source again, but its already committed
            // terminal-item-1 remains one durable transcript row.
            transcriptCountBeforeBaselineFailure,
        );

        const launchCountBeforeInitialProjectionFailure =
            terminalLaunch.mock.calls.length;
        const processLaunchCountBeforeInitialProjectionFailure =
            terminalProcessLaunch.mock.calls.length;
        const followCountBeforeInitialProjectionFailure =
            executeFollow.mock.calls.length;
        const transcriptCountBeforeInitialProjectionFailure =
            enqueueAgentMessageCommitted.mock.calls.length;
        executeFollow.mockImplementationOnce(async (request) => {
            activeTerminalFollowListener = request.listener;
            await request.listener({
                kind: 'data',
                phase: 'initial_replay',
                items: [{
                    id: 'terminal-item-initial-replay-failure',
                    timestampMs: 12,
                    kind: 'agent',
                    data: {
                        role: 'agent',
                        content: {
                            type: 'message',
                            message: 'initial replay output',
                        },
                    },
                }],
                fromCursor: 'cursor-initial-replay-0',
                nextCursor: 'cursor-initial-replay-1',
            });
            return {
                status: 'following' as const,
                startingCursor: 'cursor-initial-replay-0',
                subscription: { dispose: disposeFollow },
            };
        });
        enqueueAgentMessageCommitted.mockResolvedValueOnce({
            persisted: false,
            delivered: false,
        });
        // ES-PEP-05 orders "complete bounded replay and durable transcript
        // projection" before "launch terminal process", so a refused initial
        // projection closes admission and creates no child. (Previously this
        // asserted the run resolving `{ type: 'switch' }` with `terminalLaunch`
        // and `terminalProcessLaunch` each +1.)
        await expect(
            modeLoop?.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_acquisition_failed',
            phase: 'bind',
            failureCause: { code: 'plugin_external_follow_acquisition_failed', phase: 'thread_open' },
        });
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeInitialProjectionFailure + 1,
        );
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeInitialProjectionFailure,
        );
        expect(terminalProcessLaunch).toHaveBeenCalledTimes(
            processLaunchCountBeforeInitialProjectionFailure,
        );
        expect(enqueueAgentMessageCommitted).toHaveBeenCalledTimes(
            transcriptCountBeforeInitialProjectionFailure + 1,
        );
        expect(
            enqueueAgentMessageCommitted.mock.calls[
                transcriptCountBeforeInitialProjectionFailure
            ]?.[2],
        ).toEqual(expect.objectContaining({
            admission: expect.objectContaining({
                deadlineAtMs: undefined,
                // Recovered rows wait in the Session journal; admission needs their custody, not their delivery.
                requireDelivery: false,
                reconcileNativeReplay: true,
                signal: expect.any(AbortSignal),
            }),
        }));

        const launchCountBeforeAuthorityRefusal =
            terminalLaunch.mock.calls.length;
        const processLaunchCountBeforeAuthorityRefusal =
            terminalProcessLaunch.mock.calls.length;
        const followCountBeforeAuthorityRefusal = executeFollow.mock.calls.length;
        const transcriptCountBeforeAuthorityRefusal =
            enqueueAgentMessageCommitted.mock.calls.length;
        executeFollow.mockResolvedValueOnce({
            status: 'unavailable',
            code: 'plugin_external_follow_authority_unavailable',
        });
        // ES-PEP-05: a typed follow-authority refusal is a pre-launch admission
        // failure, so it creates no child. (Previously this asserted the run
        // resolving `{ type: 'switch' }` with both launch counters +1.)
        await expect(
            modeLoop?.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_authority_unavailable',
            phase: 'bind',
        });
        expect(terminalLaunch).toHaveBeenCalledTimes(
            launchCountBeforeAuthorityRefusal,
        );
        expect(terminalProcessLaunch).toHaveBeenCalledTimes(
            processLaunchCountBeforeAuthorityRefusal,
        );
        expect(executeFollow).toHaveBeenCalledTimes(
            followCountBeforeAuthorityRefusal + 1,
        );
        expect(enqueueAgentMessageCommitted).toHaveBeenCalledTimes(
            transcriptCountBeforeAuthorityRefusal,
        );

        // What an Agent said while its Session was away comes back at the next start, as after a crash. Only what was
        // said before a conversation was linked without a copy stays with the Agent.
        const ordinarySessionMetadata = currentSessionMetadata;
        const linkedSessionMetadata = {
            ...ordinarySessionMetadata,
            externalSessionV1: {
                v: 1,
                agentId,
                machineId: 'machine-1',
                remoteSessionId: 'acme-native-conversation',
                source: { kind: 'acmeHistory' },
                linkedAtMs: 100,
            },
        };
        for (const [sessionKind, metadata, stored] of [
            ['ordinary', ordinarySessionMetadata, ['ordinary:99', 'ordinary:100']],
            ['linked', linkedSessionMetadata, ['linked:100']],
        ] as const) {
            currentSessionMetadata = metadata;
            const storedBefore = enqueueAgentMessageCommitted.mock.calls.length;
            executeFollow.mockImplementationOnce(async (request) => {
                activeTerminalFollowListener = request.listener;
                await request.listener({
                    kind: 'data',
                    phase: 'initial_replay',
                    items: [99, 100].map((timestampMs) => ({
                        id: `${sessionKind}:${timestampMs}`,
                        timestampMs,
                        kind: 'agent' as const,
                        data: { role: 'agent', content: { type: 'message', message: `${sessionKind}:${timestampMs}` } },
                    })),
                    fromCursor: `cursor-${sessionKind}-0`,
                    nextCursor: `cursor-${sessionKind}-1`,
                });
                return {
                    status: 'following' as const,
                    startingCursor: `cursor-${sessionKind}-0`,
                    subscription: { dispose: disposeFollow },
                };
            });
            await expect(
                modeLoop?.runTerminal({ entry: 'initial' }),
            ).resolves.toEqual({ type: 'switch' });
            expect(
                enqueueAgentMessageCommitted.mock.calls.slice(storedBefore).map((call) => call[1]),
            ).toEqual(stored.map((message) => expect.objectContaining({ message })));
        }

        const terminalSignal = terminalLaunch.mock.calls[0]?.[0].signal;
        expect(terminalSignal?.aborted).toBe(false);
        const retiredRemoteResult = modeLoop?.runRemote();
        await Promise.resolve();
        unsubscribeRuntimeEvents();
        await created.operations.resetOrDisposeRuntime();
        await expect(retiredRemoteResult).resolves.toBe('exit');
        await expect(sessionPort.rpcHandlerManager.invokeLocal(
            'switch',
            { to: 'local' },
        )).resolves.toBe(false);
        expect(terminalSignal?.aborted).toBe(true);
        expect(retireExternalSessionHostOperations).toHaveBeenCalledOnce();
    });

    it('does not expose system-record authority in the public Agent session context', async () => {
        let publicServices: AgentSessionRuntimeContext['session']['services'] | undefined;
        let openArgumentCount: number | undefined;
        let reflectedWorkflowRecordSymbols: readonly symbol[] = [];
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async function (_request, context) {
                    openArgumentCount = arguments.length;
                    publicServices = context.session.services;
                    reflectedWorkflowRecordSymbols = Reflect.ownKeys(globalThis)
                        .filter((key): key is symbol => (
                            typeof key === 'symbol'
                            && String(key).includes('workflowRunRecordPort')
                        ));
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    };
                }),
            },
        };
        const agentId = 'acme-native-system-records-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'fork'],
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-system-records',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-system-records', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-native-system-records'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(publicServices).toBeDefined();
        if (!publicServices) throw new Error('expected public Agent session services');
        expect(Reflect.ownKeys(publicServices)).not.toContain('systemRecords');
        expect(Object.getOwnPropertyDescriptor(publicServices, 'systemRecords')).toBeUndefined();
        expect(Reflect.get(publicServices, 'systemRecords')).toBeUndefined();
        expect(openArgumentCount).toBe(2);
        expect(reflectedWorkflowRecordSymbols).toEqual([]);
        await created.operations.resetOrDisposeRuntime();
    });

    it('publishes only validated compact activity headlines through the bound session, in one write, and fences retired generations', async () => {
        type WorkflowActivityService = Readonly<{
            publishHeadlines(bundle: unknown): Promise<void>;
        }>;

        let current = true;
        let workflowActivity: WorkflowActivityService | undefined;
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    workflowActivity = (context.session.services as unknown as Readonly<{
                        workflowActivity: WorkflowActivityService;
                    }>).workflowActivity;
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    };
                }),
            },
        };
        const agentId = 'acme-native-workflow-activity-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const session = createNativeSessionClientTestPort('session-native-workflow-activity');
        const updateMetadata = vi.spyOn(session, 'updateMetadata');
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: { ...createLease(agentId), isCurrent: () => current },
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-workflow-activity',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-workflow-activity', metadata: {}, machineId: 'machine-1',
            session,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(workflowActivity).toBeDefined();
        if (!workflowActivity) return;
        const headline = createWorkflowActivityHeadline();
        const agentActivity = createAgentActivityHeadline();
        await expect(workflowActivity.publishHeadlines({
            workflow: {
                ...headline,
                unapprovedDetail: { agents: ['must-not-persist'] },
                activeRuns: headline.activeRuns.map((run) => ({
                    ...run,
                    phases: [{ title: 'must-not-persist' }],
                })),
            },
            agentActivity: {
                ...agentActivity,
                unapprovedDetail: { transcript: ['must-not-persist'] },
                activeEntries: agentActivity.activeEntries.map((entry) => ({
                    ...entry,
                    summary: 'must-not-persist',
                })),
            },
        })).resolves.toBeUndefined();
        expect(session.getMetadataSnapshot()).toMatchObject({
            path: '/tmp/test',
        });
        expect(session.getMetadataSnapshot().sessionWorkflowActivityHeadlineV1).toEqual(headline);
        expect(session.getMetadataSnapshot().sessionAgentActivityHeadlineV1).toEqual(agentActivity);
        expect(JSON.stringify(session.getMetadataSnapshot())).not.toContain('must-not-persist');
        expect(Object.keys(workflowActivity)).toEqual(['publishHeadlines']);
        // BOTH keys landed in ONE metadata mutation: two writes would leave a window in which the
        // two keys describe different worlds.
        expect(updateMetadata).toHaveBeenCalledTimes(1);

        // Fail closed on the WHOLE bundle: a malformed half must not publish the other half, or the
        // two keys stop describing the same snapshots.
        await expect(workflowActivity.publishHeadlines({
            workflow: { ...headline, v: 2 },
            agentActivity,
        })).rejects.toThrow();
        await expect(workflowActivity.publishHeadlines({
            workflow: headline,
            agentActivity: { ...agentActivity, v: 2 },
        })).rejects.toThrow();
        expect(updateMetadata).toHaveBeenCalledTimes(1);
        expect(session.getMetadataSnapshot().sessionWorkflowActivityHeadlineV1).toEqual(headline);
        expect(session.getMetadataSnapshot().sessionAgentActivityHeadlineV1).toEqual(agentActivity);

        current = true;
        updateMetadata.mockImplementationOnce(async (updater) => {
            current = false;
            const beforeRetirement = session.getMetadataSnapshot();
            expect(updater(beforeRetirement)).toBe(beforeRetirement);
        });
        await expect(workflowActivity.publishHeadlines({ workflow: headline, agentActivity }))
            .rejects.toMatchObject({
                name: 'PluginError',
                code: 'plugin_generation_stale',
            });
        expect(updateMetadata).toHaveBeenCalledTimes(2);
        expect(session.getMetadataSnapshot().sessionWorkflowActivityHeadlineV1).toEqual(headline);

        current = false;
        await expect(workflowActivity.publishHeadlines({ workflow: headline, agentActivity }))
            .rejects.toThrow(/retired or unavailable/u);
        expect(updateMetadata).toHaveBeenCalledTimes(2);
        await created.operations.resetOrDisposeRuntime();
    });

    it('sends a Session-key-only runner\'s activity headlines to its daemon in one fact', async () => {
        let workflowActivity: Readonly<{ publishHeadlines(bundle: unknown): Promise<void> }> | undefined;
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    workflowActivity = (context.session.services as unknown as Readonly<{
                        workflowActivity: NonNullable<typeof workflowActivity>;
                    }>).workflowActivity;
                    return { send: vi.fn(async () => ({ status: 'admitted' as const })), watch: () => ({ dispose: () => undefined }), dispose: vi.fn() };
                }),
            },
        };
        const agentId = 'acme-native-protected-activity-agent';
        const contributions = createExternalContributionFixtures(agentId);
        // Blocker 23: an encrypted Session's runner holds only the Session key.
        const session = createNativeSessionClientTestPort('session-native-protected-activity', { canWriteOwnerMetadata: () => false });
        const ownerFactsSentToDaemon: SessionOwnerRuntimeFacts[] = [];
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime, lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials, directory: '/tmp/acme-native-protected-activity', backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            // The runner→daemon process boundary; the daemon applies the facts with the owner key.
            attestSessionOpen: async ({ ownerRuntimeFacts }) => { if (ownerRuntimeFacts) ownerFactsSentToDaemon.push(ownerRuntimeFacts); },
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-protected-activity', metadata: {}, machineId: 'machine-1', session,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!workflowActivity) throw new Error('expected workflow activity services');
        const headline = createWorkflowActivityHeadline();
        const agentActivity = createAgentActivityHeadline();

        await workflowActivity.publishHeadlines({ workflow: headline, agentActivity });

        expect(session.getMetadataSnapshot()).not.toHaveProperty('sessionWorkflowActivityHeadlineV1');
        expect(session.getMetadataSnapshot()).not.toHaveProperty('sessionAgentActivityHeadlineV1');
        expect(ownerFactsSentToDaemon).toHaveLength(1);
        const ownerMetadata = applySessionOwnerRuntimeFacts({} as Metadata, ownerFactsSentToDaemon[0]!);
        expect(ownerMetadata.sessionWorkflowActivityHeadlineV1).toEqual(headline);
        expect(ownerMetadata.sessionAgentActivityHeadlineV1).toEqual(agentActivity);
        await created.operations.resetOrDisposeRuntime();
    });

    it.each([['acceptEdits', 'safe-yolo'], ['plan', 'plan']] as const)(
        'sends a Session-key-only runner\'s approved %s mode to its daemon as the intent the owner-key runner stores', async (nativeMode, storedIntent) => {
        const capturedContext: { current?: AgentSessionRuntimeContext } = {};
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context: AgentSessionRuntimeContext) => {
                    capturedContext.current = context;
                    return { send: vi.fn(async () => ({ status: 'admitted' as const })), watch: () => ({ dispose: () => undefined }), dispose: vi.fn() };
                }),
            },
        };
        const agentId = 'acme-native-protected-mode-agent';
        const contributions = createExternalContributionFixtures(agentId);
        // Blocker 23: an encrypted Session's runner holds only the Session key.
        const session = createNativeSessionClientTestPort('session-native-protected-mode', { canWriteOwnerMetadata: () => false });
        const ownerFactsSentToDaemon: SessionOwnerRuntimeFacts[] = [];
        const operationServices = createUnavailablePluginServices();
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime, lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials, directory: '/tmp/acme-native-protected-mode', backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            createInvocationServices: async (input) => Object.freeze({
                ...operationServices,
                availability: (serviceId: Parameters<HostPluginServices['availability']>[0]) => (serviceId === 'interactions'
                    ? Object.freeze({ status: 'available' as const }) : operationServices.availability(serviceId)),
                interactions: createPluginInteractionsService({ currentSession: input.session.current, signal: input.signal, isOccurrenceCurrent: () => true }),
            }),
            // The runner→daemon process boundary; the daemon applies the facts with the owner key.
            attestSessionOpen: async ({ ownerRuntimeFacts }) => { if (ownerRuntimeFacts) ownerFactsSentToDaemon.push(ownerRuntimeFacts); },
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        // The person approves the native request and picks a new mode for the Session.
        const handleToolCall = vi.fn(async (_id: string, _tool: string, _input: unknown,
            options?: Readonly<{ acknowledgeDecisionApplication?: (decision: { decision: 'approved'; mode: string }) => Promise<void> }>) => {
            const decision = { decision: 'approved' as const, mode: nativeMode };
            await options?.acknowledgeDecisionApplication?.(decision);
            return decision;
        });
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-protected-mode', metadata: {}, machineId: 'machine-1', session,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {},
            permissionHandler: { handleToolCall, cancelByPlugin: vi.fn(async () => undefined), cancelByPluginTurn: vi.fn(async () => undefined) },
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!capturedContext.current) throw new Error('expected an Agent session context');

        await capturedContext.current.services.interactions.requestApproval({
            kind: 'approval', title: 'Tool request', subject: { kind: 'tool', name: 'Edit', input: {} },
        });

        expect(handleToolCall).toHaveBeenCalledOnce();
        expect(session.getMetadataSnapshot()).not.toMatchObject({ permissionMode: storedIntent });
        expect(ownerFactsSentToDaemon).toHaveLength(1);
        // The daemon admits the fact with its strict schema before applying it with the owner key.
        const admitted = SessionOwnerRuntimeFactsSchema.safeParse(ownerFactsSentToDaemon[0]);
        expect(admitted.success, JSON.stringify(ownerFactsSentToDaemon[0])).toBe(true);
        expect(applySessionOwnerRuntimeFacts({} as Metadata, admitted.data!)).toMatchObject({ permissionMode: storedIntent });
        await created.operations.resetOrDisposeRuntime();
    });

    it('projects the canonical terminal host only into an eligible session scope and fences its lifecycle', async () => {
        const handles: TerminalHostHandle[] = [];
        const injectionSignals: AbortSignal[] = [];
        const disposeHost = vi.fn(async (_input: Readonly<{ intent: unknown }>) => undefined);
        const controlPort: TerminalControlPort = {
            hostKind: 'tmux',
            sendLiteralText: vi.fn(async () => ({ status: 'sent' as const, at: 1 })),
            sendRawSequence: vi.fn(async () => ({ status: 'sent' as const, at: 1 })),
            sendSpecialKey: vi.fn(async () => ({ status: 'sent' as const, at: 1 })),
            captureScreen: vi.fn(async () => ({
                status: 'captured' as const,
                capture: { text: '', capturedAtMs: 1, hostKind: 'tmux' as const },
            })),
        };
        const adapter: TerminalHostAdapter = {
            kind: 'tmux',
            createOrAttachHost: vi.fn(async ({ sessionName }) => {
                const handle: TerminalHostHandle = {
                    attachmentId: 'native-terminal-attachment' as NonNullable<TerminalHostHandle['attachmentId']>,
                    kind: 'tmux',
                    sessionName,
                    paneId: String(handles.length),
                    attachMetadata: {
                        attachStrategy: 'terminal_host',
                        topology: 'exclusive',
                        locality: 'same_machine',
                        maxClients: null,
                        requiresLocalAttachmentInfo: true,
                        liveProbe: 'required',
                    },
                };
                handles.push(handle);
                return handle;
            }),
            injectUserPrompt: vi.fn(async (handle, input): Promise<TerminalInputInjectionResult> => {
                if (!input.signal) throw new Error('Terminal input must carry the session lifetime');
                injectionSignals.push(input.signal);
                return {
                    status: 'injected',
                    injectedAt: 2,
                    bytesWritten: 5,
                    hostKind: handle.kind,
                    hostSessionName: handle.sessionName,
                    paneId: handle.paneId,
                };
            }),
            interruptTurn: vi.fn(async () => undefined),
            evaluateLiveness: vi.fn(async () => ({ paneAlive: true, observedAt: 3 })),
            captureInputState: vi.fn(async () => ({ stable: true, currentInput: '', observedAt: 4 })),
            createControlPort: vi.fn(() => controlPort),
            dispose: vi.fn(async () => undefined),
        };
        const terminalHost = createPluginTerminalHostService({
            hasCapability: (capability) => capability === 'terminalHost',
            resolveTerminalHost: () => ({ status: 'resolved', adapter, reason: 'tmux_available' }),
            resolveAgentCliLaunch: () => ({ command: '/usr/local/bin/acme-agent', args: [] }),
            disposeHost,
        });
        let current = true;
        let projectedTerminalHost: (typeof terminalHost) | undefined;
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    projectedTerminalHost = (context.session.services as typeof context.session.services & Readonly<{
                        terminalHost?: typeof terminalHost;
                    }>).terminalHost;
                    if (!projectedTerminalHost) throw new Error('expected eligible native terminal host');
                    await expect(projectedTerminalHost.resolve({ preference: 'auto' })).resolves.toMatchObject({
                        status: 'resolved',
                        hostKind: 'tmux',
                    });
                    const explicitHandle = await projectedTerminalHost.createOrAttachHost({
                        preference: 'tmux',
                        sessionName: 'native-explicit',
                        workingDirectory: '/tmp/acme-native-terminal',
                        launch: { kind: 'agent-cli', agentId: 'acme-native-terminal-agent' },
                        isolatedEnv: true,
                    });
                    await expect(projectedTerminalHost.injectUserPrompt(explicitHandle, {
                        text: 'hello',
                        multiline: false,
                        origin: { kind: 'ui_pending', nonce: 'native-terminal-1' },
                        scheduling: {},
                    })).resolves.toMatchObject({ status: 'injected' });
                    await expect(projectedTerminalHost.captureInputState(explicitHandle)).resolves.toMatchObject({
                        stable: true,
                    });
                    await expect(projectedTerminalHost.controlPort(explicitHandle)).resolves.toBe(controlPort);
                    await expect(projectedTerminalHost.evaluateLiveness(explicitHandle)).resolves.toMatchObject({
                        paneAlive: true,
                    });
                    await expect(projectedTerminalHost.interruptTurn(explicitHandle)).resolves.toBeUndefined();
                    await projectedTerminalHost.dispose(explicitHandle, {
                        kind: 'destroy_owned_host',
                        reason: 'session_closed',
                    });
                    await projectedTerminalHost.dispose(explicitHandle, {
                        kind: 'destroy_owned_host',
                        reason: 'session_closed',
                    });
                    await projectedTerminalHost.createOrAttachHost({
                        preference: 'tmux',
                        sessionName: 'native-lifecycle-owned',
                        workingDirectory: '/tmp/acme-native-terminal',
                        launch: { kind: 'agent-cli', agentId: 'acme-native-terminal-agent' },
                        isolatedEnv: true,
                    });
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    };
                }),
            },
        };
        const agentId = 'acme-native-terminal-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const session = createNativeSessionClientTestPort('native-terminal-session');
        const reportSessionMetadataToDaemon = vi.fn(async () => undefined);
        const planWithTerminalMetadataPublication = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: { ...createLease(agentId), isCurrent: () => current },
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-terminal',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => Object.freeze({
                ...createSessionHostServiceOwners(),
                terminalHost,
            }),
            reportSessionMetadataToDaemon,
        });
        if (!planWithTerminalMetadataPublication.config.createSessionRuntime) {
            throw new Error('expected a terminal metadata publication runtime factory');
        }
        const created = await planWithTerminalMetadataPublication.config.createSessionRuntime({
            directory: '/tmp/acme-native-terminal', metadata: {}, machineId: 'machine-1',
            session,
            transcriptSession: { rpcHandlerManager: { registerHandler: vi.fn() } }, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);

        expect(session.getMetadataSnapshot().terminal).toEqual({
            controlServiceabilityV1: {
                v: 1,
                attachmentId: 'native-terminal-attachment',
                state: 'servable',
                observedAt: expect.any(Number),
            },
            mode: 'tmux',
            tmux: {
                target: 'native-lifecycle-owned:1',
            },
        });
        expect(reportSessionMetadataToDaemon).toHaveBeenLastCalledWith({
            sessionId: 'native-terminal-session',
            metadata: session.getMetadataSnapshot(),
        });
        expect(disposeHost).toHaveBeenCalledTimes(1);
        current = false;
        await expect(projectedTerminalHost?.resolve({ preference: 'auto' })).rejects.toMatchObject({
            code: 'PLUGIN_TERMINAL_HOST_SCOPE_RETIRED',
        });
        await created.operations.resetOrDisposeRuntime();
        expect(injectionSignals.length).toBeGreaterThan(0);
        expect(injectionSignals.every(signal => signal.aborted)).toBe(true);
        await created.operations.resetOrDisposeRuntime();
        expect(disposeHost).toHaveBeenCalledTimes(2);
        expect(disposeHost.mock.calls.map(([input]) => input.intent)).toEqual([
            { kind: 'destroy_owned_host', reason: 'session_closed' },
            { kind: 'preserve_host', reason: 'runtime_recovery' },
        ]);
    });

    it.each(['live', 'retired', 'unsubscribed'] as const)('fences terminal exit delivery through the public native scope (%s)', async (scopeState) => {
        const launchPreparation = await createNativeAgentLaunchPreparationFixture();
        const launcher = createTerminalLauncherFixture();
        const handle: TerminalHostHandle = {
            attachmentId: 'native-exit-attachment' as NonNullable<TerminalHostHandle['attachmentId']>,
            kind: 'tmux', sessionName: 'native-exit-host', paneId: '0',
            attachMetadata: { attachStrategy: 'terminal_host', topology: 'shared', locality: 'same_machine',
                maxClients: null, requiresLocalAttachmentInfo: true, liveProbe: 'required' },
        };
        const adapter: TerminalHostAdapter = {
            kind: 'tmux', createOrAttachHost: async () => handle,
            injectUserPrompt: async () => { throw new Error('Exit observation never injects a prompt'); },
            interruptTurn: async () => undefined,
            evaluateLiveness: async () => ({ paneAlive: true, observedAt: 1 }),
            dispose: async () => undefined,
        };
        const terminalHost = createPluginTerminalHostService({
            hasCapability: capability => capability === 'terminalHost',
            resolveTerminalHost: () => ({ status: 'resolved', adapter, reason: 'tmux_available' }),
            resolveAgentCliLaunch: () => ({ command: '/external/agent', args: [], providerExitOwnership: 'direct' }),
            resolveCurrentHost: () => ({ handle, lifecycle: 'borrowed' }),
            // Only the external child-process boundary is a fixture. Both terminal
            // ownership and the native-session/public-service guards stay real.
            launchCurrentHostProcess: params => launchBorrowedTerminalProcess({ ...params,
                spawnProcess: launcher.spawnProcess,
                terminateProcess: async () => { launcher.child.emit('exit', 0, null); },
            }),
            disposeHost: async () => undefined,
        });
        let current = true;
        const received: unknown[] = [];
        const observation: { subscription: Awaited<ReturnType<NonNullable<typeof terminalHost.subscribeExit>>> } = { subscription: null };
        const agentId = 'acme-terminal-exit';
        const contributions = createExternalContributionFixtures(agentId);
        const session = createNativeSessionClientTestPort('native-exit-session');
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: async (_request, context) => {
                const projected = (context.session.services as typeof context.session.services & Readonly<{ terminalHost?: typeof terminalHost }>).terminalHost;
                if (!projected?.subscribeExit) throw new Error('Public terminal exit observation was not projected');
                const active = await projected.createOrAttachHost({ preference: 'tmux', sessionName: handle.sessionName,
                    workingDirectory: '/tmp', isolatedEnv: true, launch: { kind: 'agent-cli', agentId } });
                observation.subscription = await projected.subscribeExit(active, result => received.push(result));
                return { send: async () => ({ status: 'admitted' as const }),
                    watch: () => ({ dispose: () => undefined }), dispose: async () => undefined };
            } } },
            lease: { ...createLease(agentId), isCurrent: () => current },
            backend: contributions.backend, agent: contributions.agent,
            createInvocationServices: async ({ signal }) => ({ ...createUnavailablePluginServices(),
                exec: createStablePluginExecService({ signal, isOccurrenceCurrent: () => current,
                    resolveExecutable: async () => { throw new Error('Terminal transport already resolved its native executable'); },
                    resolvePath: async () => '/tmp', prepareAgentNativeLaunch: launchPreparation.prepare('/tmp', signal) }),
            }),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp',
                backendTarget: { kind: 'backend', backendId: agentId } }),
            createSessionHostServiceOwners: () => Object.freeze({ ...createSessionHostServiceOwners(), terminalHost }),
            reportSessionMetadataToDaemon: async () => undefined,
        });
        if (!plan.config.createSessionRuntime) throw new Error('Native runtime factory unavailable');
        const created = await plan.config.createSessionRuntime({ directory: '/tmp', metadata: {}, machineId: 'machine-1',
            session, transcriptSession: { rpcHandlerManager: { registerHandler: vi.fn() } }, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            if (scopeState === 'retired') current = false;
            if (scopeState === 'unsubscribed') await observation.subscription?.dispose();
            launcher.child.emit('message', { type: 'terminal-native-exited', code: 0, signal: null });
            launcher.child.emit('exit', 0, null);
            await vi.waitFor(async () => expect(await terminalHost.evaluateLiveness(handle)).toMatchObject({ paneDead: true }));
            expect(received).toEqual(scopeState === 'live' ? [{ code: 0, signal: null, nativeExited: true }] : []);
        } finally {
            await observation.subscription?.dispose();
            await created.operations.resetOrDisposeRuntime();
        }
    });

    it('keeps feature decisions fail-closed and omits imperative terminal authority when it is not granted', async () => {
        let captured: AgentSessionRuntimeContext | null = null;
        const isEnabled = vi.fn((featureId: string): boolean => {
            if (featureId === 'agents.claude.unifiedTerminal') return true;
            if (featureId === 'malformed.feature.decision') return 'enabled' as never;
            return false;
        });
        const agentId = 'acme-declarative-terminal-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    open: vi.fn(async (_request, context) => {
                        captured = context;
                        return {
                            send: vi.fn(async () => ({ status: 'admitted' as const })),
                            watch: () => ({ dispose: () => undefined }),
                            dispose: vi.fn(),
                        };
                    }),
                },
            },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-declarative-terminal',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => Object.freeze({
                ...createSessionHostServiceOwners(),
                features: Object.freeze({ isEnabled }),
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-declarative-terminal', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('native-no-terminal-authority'),
            transcriptSession: { rpcHandlerManager: { registerHandler: vi.fn() } }, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!captured) throw new Error('expected native context');
        const hostServices = (captured as AgentSessionRuntimeContext).session.services as AgentSessionRuntimeContext['session']['services'] & Readonly<{
            features: Readonly<{ isEnabled(featureId: string): boolean }>;
            terminalHost?: unknown;
        }>;
        expect(hostServices).not.toHaveProperty('terminalHost');
        expect(hostServices.features.isEnabled('agents.claude.unifiedTerminal')).toBe(true);
        expect(hostServices.features.isEnabled('not.a.feature')).toBe(false);
        expect(hostServices.features.isEnabled('malformed.feature.decision')).toBe(false);
        expect(isEnabled).toHaveBeenCalledTimes(3);
        await created.operations.resetOrDisposeRuntime();
    });

    it.each([
        ['live', 'revert', false],
        ['resume', 'revert', false],
        ['resume', 'methodNotFound', false],
        ['resume', 'applied', false],
        ['resume', 'notApplied', false],
        ['resume', 'missingCheckpoint', false],
        ['resume', 'publicationFailure', false],
        ['live', 'missingRange', false],
        ['live', 'enqueueFailure', false],
        ['live', 'noOwnerMetadataAuthority', true],
        // Blocker 23: an encrypted Session's runner holds only the Session key, so its daemon records the ranges,
        // for the live rewind and for the range a reopen rebuilds after that publication failed.
        ['live', 'revert', true],
        ['resume', 'publicationFailure', true],
    ] as const)('rolls back completed and interrupted Codex turns through native evidence (%s, %s, Session key only: %s)', async (attachment, outcome, sessionKeyOnly) => {
        // Load the actual cross-package UI consumer without pulling its UI-owned @ alias
        // source graph into the CLI compiler program. Vitest resolves its real imports.
        const rollbackUiModulePath = '../../../../../../../apps/ui/sources/sync/domains/sessionRollback/rollbackUiSupport.ts';
        const { isMessageRolledBack, readSessionRollbackRangesV1 }: Readonly<{
            isMessageRolledBack(params: Readonly<{ message: Message; rollbackRanges: readonly SessionRollbackRangeV1[] }>): boolean;
            readSessionRollbackRangesV1(metadata: Record<string, unknown> | null | undefined): readonly SessionRollbackRangeV1[];
        }> = await import(rollbackUiModulePath);
        await withCodexNativeAttachFixture(async (fixture) => {
            const sessionId = 'actual-happier-session';
            const agentId = 'acme-codex-checkpoint-agent';
            const contributions = createExternalContributionFixtures(agentId);
            const agent: ResolvedAgentContribution = {
                ...contributions.agent,
                richDefinition: {
                    ...contributions.agent.richDefinition,
                    definition: {
                        ...contributions.agent.richDefinition.definition,
                        capabilities: {
                            sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true, conversationRollback: true },
                        },
                    },
                },
            };
            const mutations: SessionTurnMutationV1[] = [];
            const events: AgentSessionRuntimeEvent[] = [];
            let persisted: ReturnType<typeof SessionTurnsProjectionV1Schema.parse> | null = null;
            let failRangeWrite = outcome === 'publicationFailure';
            let rangeWrites = 0;
            let turnProjectionReads = 0;
            const metadataPort = createNativeSessionClientTestPort(sessionId);
            const hostSession = createNativeSessionClientTestPort(sessionId, {
                readSessionTurnsProjection: async () => { turnProjectionReads++; return persisted; },
                getLastObservedMessageSeq: () => outcome === 'missingRange' ? Number.NaN : 25,
                getMetadataSnapshot: metadataPort.getMetadataSnapshot,
                updateMetadataAsCurrentPublisher: metadataPort.updateMetadataAsCurrentPublisher,
                updateMetadata: (updater: Parameters<typeof metadataPort.updateMetadata>[0]) => (
                    metadataPort.updateMetadata((current) => {
                        const next = updater(current);
                        if (next.sessionRollbackRangesV1 !== current.sessionRollbackRangesV1) {
                            // The runner's own refusal: a Session-key-only runner can't write owner fields.
                            if (sessionKeyOnly) throw new Error('metadata_privacy_upgrade_required');
                            rangeWrites++;
                            if (failRangeWrite) throw new Error('test metadata transport failure');
                        }
                        return next;
                    })
                ),
                enqueueSessionTurnMutation: (mutation: SessionTurnMutationV1) => {
                    if (outcome === 'enqueueFailure' && mutation.action === 'mark_rolled_back' && mutation.turnId === 'host-turn-a') {
                        throw new Error('test durable outbox failure');
                    }
                    mutations.push(mutation);
                },
                ...(sessionKeyOnly ? { canWriteOwnerMetadata: () => false } : {}),
                ...(outcome === 'noOwnerMetadataAuthority' ? { hasOwnerMetadataAuthority: () => false } : {}),
            });
            const openHost = async (resume: boolean) => {
                const plan = await createNativeAgentRuntimeSessionPlan({
                    runtime: { sessions: { open: (request) => fixture.openConfiguredSession(request.kind === 'resume' ? request.providerSessionId : undefined) } },
                    lease: createLease(agentId), backend: contributions.backend, agent,
                    sessionInput: buildPluginSessionBindingInput({
                        credentials, directory: '/tmp/codex-cancelled-checkpoints',
                        backendTarget: { kind: 'backend', backendId: agentId },
                        ...(resume ? { resume: 'fresh-thread' } : {}),
                    }),
                    createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                    // The runner→daemon process boundary. The daemon seals the facts with the owner key and
                    // persists them through the real owner-fact merge into the same Session record.
                    ...(sessionKeyOnly ? { attestSessionOpen: async ({ ownerRuntimeFacts }) => {
                        if (!ownerRuntimeFacts) return;
                        if (ownerRuntimeFacts.rollbackRanges) {
                            rangeWrites++;
                            if (failRangeWrite) throw new Error('test daemon transport failure');
                        }
                        await metadataPort.updateMetadata((current) => applySessionOwnerRuntimeFacts(current, ownerRuntimeFacts));
                    } } : {}),
                });
                if (!plan.config.createSessionRuntime) throw new Error('Expected native session runtime');
                const created = await plan.config.createSessionRuntime({
                    directory: '/tmp/codex-cancelled-checkpoints', metadata: {}, machineId: 'machine-1',
                    session: hostSession, transcriptSession: {}, messageBuffer: {}, mcpServers: {},
                    permissionHandler: createProviderEnforcedPermissionHandler({ session: hostSession as never, logPrefix: 'codex-checkpoints' }),
                    getPermissionMode: () => 'default', setThinking: () => undefined,
                    memoryRecallGuidanceEnabled: false,
                } as never);
                const lifecycle = createSessionTurnLifecycle({ agentId, session: {
                    sessionId, enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
                } });
                (created.nativeRuntime ?? created.operations).setOnRollbackBoundary?.((input) => lifecycle.observeRollbackBoundary(input));
                created.operations.subscribeRuntimeEvents((event) => {
                    if (!('kind' in event)) return;
                    events.push(event);
                    lifecycle.observeRuntimeEvent(event);
                });
                return created;
            };
            let created = await openHost(false);
            try {
                await created.operations.sendTurnPrompt('Complete turn A', { localId: 'prompt-a', turnId: 'host-turn-a', userMessageSeq: 10 });
                fixture.emitNotification('item/agentMessage/delta', { threadId: 'fresh-thread', turnId: 'provider-turn-1', itemId: 'reply-a', delta: 'Completed A' });
                fixture.emitNotification('turn/completed', { threadId: 'fresh-thread', turn: { id: 'provider-turn-1', status: 'completed' } });
                await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'host-turn-a' })));
                await created.operations.waitForTurnCompletion();
                await created.operations.sendTurnPrompt('Partially answer turn B', { localId: 'prompt-b', turnId: 'host-turn-b', userMessageSeq: 21 });
                fixture.emitNotification('item/agentMessage/delta', { threadId: 'fresh-thread', turnId: 'provider-turn-2', itemId: 'reply-b', delta: 'Partial B' });
                await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId: 'host-turn-b' })));
                await created.operations.cancelTurn();
                await created.operations.waitForTurnCompletion();
                await vi.waitFor(() => expect(mutations.filter((mutation) => mutation.action === 'mark_rollback_eligible')).toHaveLength(2));
                // Replay host writes through the real server admission decision. A
                // checkpoint sent before complete leaves the refreshed projection empty.
                const serverDecisionPath = '../../../../../../server/sources/app/session/turns/decideSessionTurnMutation.ts';
                const { decideSessionTurnMutation, resolveSessionTurnTerminalStatus }: typeof import('../../../../../../server/sources/app/session/turns/decideSessionTurnMutation') = await import(serverDecisionPath);
                let currentTurn: { status: string; startedAt: number; updatedAt: number } | null = null;
                const rollbackEligibleTurnStarts: number[] = [];
                for (const mutation of mutations) {
                    if (!('turnId' in mutation) || mutation.turnId !== 'host-turn-a') continue;
                    const terminalStatus = resolveSessionTurnTerminalStatus(mutation);
                    const decision = await decideSessionTurnMutation({
                        mutation, currentTurn, targetTurnId: mutation.turnId,
                        requestedTurnId: mutation.turnId, latestTurnId: mutation.turnId,
                        terminalStatus, loadLatestTurnStatus: async () => currentTurn?.status ?? null,
                    });
                    if (!decision.ok) continue;
                    currentTurn = { status: terminalStatus ?? currentTurn?.status ?? 'in_progress', startedAt: 1, updatedAt: mutation.observedAt };
                    if (mutation.action === 'mark_rollback_eligible') {
                        rollbackEligibleTurnStarts.push(mutation.transcriptAnchors!.startUserMessageSeq!);
                    }
                }
                expect(rollbackEligibleTurnStarts).toEqual([10]);
                expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-cancelled', turnId: 'host-turn-b' }));
                // Persistence is a system boundary. Round-trip the actual host-produced checkpoint
                // mutations using the canonical read schema; never derive checkpoints from turn ids.
                persisted = SessionTurnsProjectionV1Schema.parse({
                    v: 1, sessionId, updatedAt: Date.now(),
                    turns: ['host-turn-a', 'host-turn-b'].map((turnId, index) => {
                        const boundary = mutations.find((mutation) => mutation.action === 'mark_rollback_eligible' && mutation.turnId === turnId);
                        if (!boundary || boundary.action !== 'mark_rollback_eligible') throw new Error('Expected persisted native checkpoint');
                        return {
                            turnId, status: index === 0 ? 'completed' : 'cancelled', startedAt: 1, updatedAt: 2,
                            transcriptAnchors: outcome === 'missingCheckpoint' && index === 1
                                ? { startUserMessageSeq: boundary.transcriptAnchors?.startUserMessageSeq }
                                : { ...boundary.transcriptAnchors, endSeqInclusive: index === 0 ? 11 : 25 },
                            rollback: outcome === 'missingCheckpoint' && index === 1
                                ? { state: 'not_eligible', updatedAt: 2 }
                                : { state: 'eligible', providerCheckpoint: boundary.transcriptAnchors?.providerCheckpoint, updatedAt: 2 },
                        };
                    }),
                });
                expect(mutations.some((mutation) => mutation.action === 'mark_rolled_back')).toBe(false);
                expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                if (attachment === 'resume') {
                    await created.operations.resetOrDisposeRuntime();
                    created = await openHost(true);
                }
                if (outcome === 'methodNotFound' || outcome === 'applied' || outcome === 'notApplied') fixture.failNextRevert(outcome);
                const controls = created.nativeRuntime as typeof created.nativeRuntime & Readonly<{
                    rollbackConversation(request: import('@happier-dev/protocol/sessions/rollback').SessionRollbackRpcParams): Promise<unknown>;
                }>;
                if (outcome === 'missingCheckpoint') {
                    expect(await controls.rollbackConversation({ v: 1, target: { type: 'before_user_message', userMessageSeq: 21 } })).toMatchObject({
                        ok: false, errorCode: 'native_conversation_rollback_target_unavailable',
                    });
                }
                const result = await controls.rollbackConversation({ v: 1, target: outcome === 'missingRange'
                    ? { type: 'latest_turn' }
                    : { type: 'before_user_message', userMessageSeq: 10 },
                });
                if (outcome === 'missingCheckpoint' || outcome === 'notApplied') {
                    expect(result).toMatchObject({ ok: false, errorCode: outcome === 'missingCheckpoint' ? 'codex_rollback_checkpoint_unavailable' : 'native_conversation_rollback_not_applied' });
                    expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                    expect(mutations.some((mutation) => mutation.action === 'mark_rolled_back')).toBe(false);
                    if (outcome === 'missingCheckpoint') expect(fixture.requests.some((request) => request.method === 'thread/revert' || request.method === 'thread/rollback')).toBe(false);
                    return;
                }
                expect(result).toMatchObject({ ok: true });
                const appliedMutations = mutations.filter((mutation) => mutation.action === 'mark_rolled_back');
                expect(appliedMutations.map((mutation) => mutation.turnId)).toEqual(outcome === 'enqueueFailure' || outcome === 'missingRange'
                    ? ['host-turn-b'] : ['host-turn-a', 'host-turn-b']);
                expect(fixture.requests).toContainEqual(outcome === 'methodNotFound'
                    ? { method: 'thread/rollback', params: { threadId: 'fresh-thread', numTurns: 2 } }
                    : { method: 'thread/revert', params: { threadId: 'fresh-thread', beforeTurnId: outcome === 'missingRange' ? 'provider-turn-2' : 'provider-turn-1' } });
                if (outcome === 'applied') expect(fixture.requests.some((request) => request.method === 'thread/turns/list')).toBe(true);
                if (outcome === 'publicationFailure' || outcome === 'missingRange'
                    || outcome === 'enqueueFailure' || outcome === 'noOwnerMetadataAuthority') {
                    expect(result).toMatchObject({ rangePublicationFailure: { code: 'session_rollback_range_not_recorded' } });
                } else {
                    expect(result).not.toHaveProperty('rangePublicationFailure');
                }
                if (outcome === 'noOwnerMetadataAuthority') {
                    expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                    expect(rangeWrites).toBe(0);
                    return;
                }
                if (outcome === 'missingRange') {
                    expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                    const mark = appliedMutations[0]!;
                    persisted = SessionTurnsProjectionV1Schema.parse({
                        ...persisted,
                        turns: persisted.turns.map(turn => turn.turnId === mark.turnId ? {
                            ...turn,
                            transcriptAnchors: { ...turn.transcriptAnchors, endSeqInclusive: null },
                            rollback: { ...turn.rollback, state: 'rolled_back', updatedAt: mark.observedAt },
                        } : turn),
                    });
                    await created.operations.resetOrDisposeRuntime();
                    created = await openHost(true);
                    expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                    expect(rangeWrites).toBe(0);
                    expect(turnProjectionReads).toBe(1);
                    return;
                }
                if (outcome === 'publicationFailure') {
                    expect(hostSession.getMetadataSnapshot()).not.toHaveProperty('sessionRollbackRangesV1');
                    const rolledBackAt = appliedMutations[0]!.observedAt;
                    const forkCreatedAt = rolledBackAt + 1;
                    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(forkCreatedAt));
                    // The storage boundary returns the host's actual marks with the already-persisted anchors.
                    persisted = SessionTurnsProjectionV1Schema.parse({
                        ...persisted,
                        turns: persisted.turns.map((turn) => {
                            const mark = appliedMutations.find((mutation) => mutation.turnId === turn.turnId);
                            if (!mark) throw new Error(`Missing durable rollback mark for ${turn.turnId}`);
                            return { ...turn, rollback: { ...turn.rollback, state: 'rolled_back', updatedAt: mark.observedAt } };
                        }),
                    });
                    failRangeWrite = false;
                    await created.operations.resetOrDisposeRuntime();
                    created = await openHost(true);
                    expect(hostSession.getMetadataSnapshot()).toMatchObject({
                        sessionRollbackRangesV1: {
                            ranges: [{ startSeqInclusive: 10, endSeqInclusive: 25, rolledBackAt }],
                        },
                    });
                    expect(rangeWrites).toBe(2);
                    expect(turnProjectionReads).toBe(2);
                    await created.operations.resetOrDisposeRuntime();
                    created = await openHost(true);
                    expect(rangeWrites).toBe(2);
                    expect(turnProjectionReads).toBe(3);
                    expect(fixture.requests.filter((request) => request.method === 'thread/revert' || request.method === 'thread/rollback')).toHaveLength(1);
                }
                const rollbackRanges = readSessionRollbackRangesV1(hostSession.getMetadataSnapshot());
                expect(rollbackRanges).toEqual([{ startSeqInclusive: 10, endSeqInclusive: 25,
                    target: { type: 'before_user_message', userMessageSeq: 10 }, rolledBackAt: expect.any(Number) }]);
                for (const seq of [10, 11, 21, 22]) expect(isMessageRolledBack({ message: { seq } as Message, rollbackRanges })).toBe(true);
            } finally {
                await created.operations.resetOrDisposeRuntime();
            }
        });
    });

    it.each([false, true])('fences a reopen waiting for native Goal controls when Stop is admitted (Stop: %s)', async stop => {
        const agentId = 'acme-reopen-goal-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = { ...contributions.agent, richDefinition: {
            ...contributions.agent.richDefinition, definition: { ...contributions.agent.richDefinition.definition,
                capabilities: { sessions: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false,
                    goals: { active: { get: true, clear: true, set: { fields: ['objective'] } }, source: 'goals' },
                    workStateSources: [{ id: 'goals', itemKinds: ['goal'] }],
                } },
            },
        } };
        let releaseGoal!: () => void;
        const goalEvidence = new Promise<void>(resolve => { releaseGoal = resolve; });
        let goalEntered!: () => void;
        const nativeGoalEntered = new Promise<void>(resolve => { goalEntered = resolve; });
        let releaseDisposal!: () => void;
        const disposal = new Promise<void>(resolve => { releaseDisposal = resolve; });
        let disposalEntered!: () => void;
        const nativeDisposalEntered = new Promise<void>(resolve => { disposalEntered = resolve; });
        let creations = 0;
        // Only the external Agent's native controls and cleanup are substituted.
        // Host Goal admission, retirement and replaceable binding remain real.
        const runtime: AgentRuntime = { sessions: {
            goals: {
                async get() { return { status: 'unchanged', revision: 'current' }; },
                async set(_mutation, context): Promise<AgentSessionGoalMutationResult> {
                    goalEntered();
                    context.signal.addEventListener('abort', releaseGoal, { once: true });
                    try {
                        await goalEvidence;
                        return context.signal.aborted
                            ? { status: 'unavailable', retryable: false, diagnostic: { code: 'native_goal_control_unavailable', severity: 'error' },
                                goalControlFailure: { phase: 'native_effect' } }
                            : { status: 'unchanged', revision: 'current' };
                    } finally { context.signal.removeEventListener('abort', releaseGoal); }
                },
                async clear() { return { status: 'unchanged', revision: 'current' }; },
            },
            async open() {
                creations += 1;
                return {
                    async send() { return { status: 'admitted' }; },
                    watch() { return { dispose() {} }; },
                    async dispose() { disposalEntered(); await disposal; },
                };
            },
        } };
        const plan = await createNativeAgentRuntimeSessionPlan({ runtime, lease: createLease(agentId),
            backend: contributions.backend, agent,
            sessionInput: buildPluginSessionBindingInput({ directory: '/tmp/external-reopen-goal', credentials: credentials,
                backendTarget: { kind: 'backend', backendId: agentId } }),
            createSessionHostServiceOwners,
        });
        const session = createMutableApiSessionClientFixture({ sessionId: 'external-reopen-goal', metadata: createTestMetadata() });
        const created = await plan.config.createSessionRuntime!({
            directory: '/tmp/external-reopen-goal', metadata: createTestMetadata(), machineId: 'machine-1', session,
            agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: agentId }),
            transcriptSession: {}, messageBuffer: new MessageBuffer(), mcpServers: {},
            messageQueue: new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode),
            permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ExternalGoal]' }),
            getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false, runnerProcessIdentity: null,
            startupModelSelection: null,
            async runWithTerminalModelSelection(effect) { return { status: 'completed', value: await effect(null,
                async localEffect => ({ status: 'completed', value: await localEffect() })) }; },
        });
        const controls: SessionRuntimeControls = {};
        applySessionRuntimeControls(controls, created.nativeRuntime ?? null);
        let replacement: Promise<void> | undefined;
        let retirement: Promise<void> | undefined;
        try {
            if (!controls.setGoal) throw new Error('Missing real host Goal control');
            const receipt = controls.setGoal('Waiting native objective');
            await nativeGoalEntered;
            replacement = created.operations.resetOrDisposeRuntime('session_closed', {
                kind: 'resume', providerSessionId: 'native-reopen-goal', importHistory: false,
            });
            await new Promise<void>(resolve => setImmediate(resolve));
            const waitingControl = controls.setGoal('Queued behind replacement');
            if (stop) retirement = created.operations.resetOrDisposeRuntime('session_closed');
            else releaseGoal();
            await nativeDisposalEntered;
            // Allow the pending control's settlement to reach the reopen while
            // native cleanup is still blocked, the historical invalidation gap.
            await new Promise<void>(resolve => setImmediate(resolve));
            releaseDisposal();
            await retirement;
            await replacement;
            expect(creations).toBe(stop ? 1 : 2);
            if (stop) {
                await expect(receipt).resolves.toMatchObject({ ok: false, errorCode: 'native_goal_control_unavailable' });
                await expect(waitingControl).resolves.toMatchObject({ ok: false, errorCode: 'native_goal_control_unavailable' });
            } else {
                await expect(receipt).resolves.toMatchObject({ status: 'unchanged' });
                await expect(waitingControl).resolves.toMatchObject({ status: 'unchanged' });
            }
        } finally {
            releaseGoal();
            releaseDisposal();
            await Promise.allSettled([retirement, replacement]);
            await created.operations.resetOrDisposeRuntime('session_closed');
        }
    });

    it.each(['dispatch', 'retire', 'cancel', 'readiness-failed'] as const)('queues an external plugin native Goal between the active turn and the next queued input (%s)', async nextDisposition => {
        const agentId = 'acme-queued-goal-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = { ...contributions.agent, richDefinition: {
            ...contributions.agent.richDefinition, definition: { ...contributions.agent.richDefinition.definition,
                capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: false,
                    goals: { active: { get: true, clear: true, set: { fields: ['objective'] } }, source: 'goals' },
                    workStateSources: [{ id: 'goals', itemKinds: ['goal'] }],
                } },
            },
        } };
        const order: string[] = [];
        let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
        let sequence = 0;
        let releaseGoal!: () => void;
        const goalEvidence = new Promise<void>(resolve => { releaseGoal = resolve; });
        let nativeGoalBusy = false;
        let releaseNativeGoal!: () => void;
        const nativeGoalCompletion = new Promise<void>(resolve => { releaseNativeGoal = resolve; });
        let refuseReadinessOnce = nextDisposition === 'readiness-failed';
        const runtime: AgentRuntime = { sessions: {
            goals: {
                async get() { return { status: 'unchanged', revision: 'current' }; },
                async set(mutation, context) {
                    order.push('goal');
                    nativeGoalBusy = true;
                    await goalEvidence;
                    const publication = await context.goalSource.publish({ sourceSequence: 1, observedAtMs: 1,
                        items: [{ localId: 'native-goal', kind: 'goal', origin: 'vendor', status: 'active',
                            title: mutation.objective!, updatedAtMs: 1 }],
                    });
                    if (publication.status !== 'applied') throw new Error('Native Goal publication unavailable');
                    return { status: 'applied', revision: publication.revision };
                },
                async clear() { return { status: 'unchanged', revision: 'current' }; },
            },
            async open(_request, context) {
                context.session.services.activeInput.bind({
                    isTurnInFlight: () => nativeGoalBusy,
                    waitForInputReady: async () => {
                        if (!nativeGoalBusy) return;
                        if (refuseReadinessOnce) {
                            refuseReadinessOnce = false;
                            throw new Error('External native readiness unavailable before effect');
                        }
                        await nativeGoalCompletion;
                    },
                    canSteer: () => false,
                    onPromptQueued() {},
                    applyPermissionIntentDuringTurn: () => ({ status: 'unsupported' }),
                    clearTerminalComposer: () => ({ ok: false, status: 'unsupported' }),
                    interruptPendingInputAndRun() {},
                });
                return {
                    async send(request) {
                        order.push(`send:${request.input.text}`);
                        if (request.delivery.kind !== 'newTurn') throw new Error('Expected a new external turn');
                        listener?.({ kind: 'input-accepted', sessionId: context.session.id, inputIds: request.inputIds,
                            delivery: request.delivery, emittedAtMs: 1, sequence: ++sequence });
                        listener?.({ kind: 'turn-start', sessionId: context.session.id, turnId: request.delivery.turnId,
                            startedBy: 'host', emittedAtMs: 1, sequence: ++sequence });
                        return { status: 'admitted' };
                    },
                    watch(handler) { listener = handler; return { dispose() { listener = undefined; } }; },
                    async dispose() {},
                };
            },
        } };
        const plan = await createNativeAgentRuntimeSessionPlan({ runtime, lease: createLease(agentId),
            backend: contributions.backend, agent,
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/external-queued-goal',
                backendTarget: { kind: 'backend', backendId: agentId } }),
            createSessionHostServiceOwners,
        });
        let retireInput: ((localId: string) => void) | undefined;
        const session = createMutableApiSessionClientFixture({ sessionId: 'external-queued-goal', metadata: createTestMetadata(), overrides: {
            subscribePendingProviderInputRetirement(handler: (localId: string) => void) {
                retireInput = handler;
                return () => { retireInput = undefined; };
            },
        } });
        const created = await plan.config.createSessionRuntime!({
            directory: '/tmp/external-queued-goal', metadata: createTestMetadata(), machineId: 'machine-1', session,
            agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: agentId }),
            transcriptSession: {}, messageBuffer: new MessageBuffer(), mcpServers: {},
            messageQueue: new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(mode => mode.permissionMode),
            permissionHandler: new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ExternalGoal]' }),
            getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false, runnerProcessIdentity: null,
            startupModelSelection: null,
            async runWithTerminalModelSelection(effect) { return { status: 'completed', value: await effect(null,
                async localEffect => ({ status: 'completed', value: await localEffect() })) }; },
        });
        const controls: SessionRuntimeControls = {};
        applySessionRuntimeControls(controls, created.nativeRuntime ?? null);
        registerSessionControlHandlers(session.rpcHandlerManager, { sessionRuntimeControls: controls,
            getSessionMetadata: () => session.getMetadataSnapshot() });
        try {
            await created.operations.sendTurnPrompt('first', { localId: 'first-input', turnId: 'first-turn' });
            const receipt = session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_SET, { objective: 'External native objective' });
            // Let the asynchronous RPC reach the native dispatch owner before
            // offering the next Queue input at that same owner.
            await new Promise<void>(resolve => setImmediate(resolve));
            const nextInput = created.operations.sendTurnPrompt('second', { localId: 'second-input', turnId: 'second-turn' })
                .then(() => 'sent', () => 'retired');
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(order).toEqual(['send:first']);
            listener?.({ kind: 'turn-complete', sessionId: session.sessionId, turnId: 'first-turn', emittedAtMs: 2, sequence: ++sequence });
            await vi.waitFor(() => expect(order).toEqual(['send:first', 'goal']));
            releaseGoal();
            await expect(receipt).resolves.toMatchObject({ workState: { items: [expect.objectContaining({ title: 'External native objective' })] } });
            await expect(session.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, {}))
                .resolves.toMatchObject({ workState: { items: [expect.objectContaining({ title: 'External native objective' })] } });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(order).toEqual(['send:first', 'goal']);
            if (nextDisposition === 'retire') {
                if (!retireInput) throw new Error('Native input retirement was not bound');
                retireInput('second-input');
            } else if (nextDisposition === 'cancel') {
                await created.operations.cancelTurn();
            }
            if (nextDisposition !== 'dispatch') await expect(nextInput).resolves.toBe('retired');
            const retriedInput = nextDisposition === 'readiness-failed'
                ? created.operations.sendTurnPrompt('second', { localId: 'second-input', turnId: 'second-turn' }).then(() => 'sent', () => 'retired')
                : null;
            nativeGoalBusy = false;
            releaseNativeGoal();
            const shouldSend = nextDisposition === 'dispatch' || nextDisposition === 'readiness-failed';
            await expect(retriedInput ?? nextInput).resolves.toBe(shouldSend ? 'sent' : 'retired');
            expect(order).toEqual(shouldSend ? ['send:first', 'goal', 'send:second'] : ['send:first', 'goal']);
        } finally {
            releaseGoal();
            releaseNativeGoal();
            await created.operations.resetOrDisposeRuntime();
        }
    });

    it('projects runtime-bound external plugin Goals ahead of factory controls and persists the pre-dispatch rollback range without an Agent-id branch', async () => {
        const emitter: { current: ((event: AgentSessionRuntimeEvent) => void) | null } = { current: null };
        const sessionConnectedAccounts = Object.freeze([Object.freeze({
            purpose: 'primary',
            account: Object.freeze({
                service: Object.freeze({
                    pluginId: 'acme.connected-account',
                    localId: 'credential',
                }),
                accountId: 'account-a',
            }),
        })]);
        let capturedRollbackRequest: Parameters<AgentSessionConversationRollbackControl['rollback']>[0] | null = null;
        let lastObservedMessageSeq = 11;
        const rollback = vi.fn<AgentSessionConversationRollbackControl['rollback']>(async (request) => {
            if (request.mode === 'workspace_only') {
                return { status: 'applied', effects: { restoredScopes: ['workspace'] } };
            }
            capturedRollbackRequest = request;
            lastObservedMessageSeq = 99;
            return {
                status: 'outcomeUnknown' as const,
                diagnostic: { code: 'rollback_reply_lost', severity: 'error' as const },
            };
        });
        const reconcile = vi.fn<AgentSessionConversationRollbackControl['reconcile']>(async () => ({ status: 'applied' as const }));
        const getGoal = vi.fn<AgentSessionGoalControl['get']>(async () => ({ status: 'applied', revision: 'goal-revision-1' }));
        const setGoal = vi.fn<AgentSessionGoalControl['set']>(async () => ({ status: 'applied', revision: 'goal-revision-2' }));
        const clearGoal = vi.fn<AgentSessionGoalControl['clear']>(async () => ({ status: 'unchanged', revision: 'goal-revision-3' }));
        const listCatalog = vi.fn<AgentSessionCatalogControl['list']>(async (request) => request.kind === 'vendorPlugins'
            ? {
                status: 'ok' as const,
                kind: 'vendorPlugins' as const,
                items: [{
                    id: 'plugin://gmail',
                    name: 'gmail',
                    displayName: 'Gmail',
                    installed: true,
                    enabled: true,
                    mentionable: true,
                }],
            }
            : {
                status: 'ok' as const,
                kind: 'skills' as const,
                items: [{
                    v: 1 as const,
                    origin: 'vendor' as const,
                    id: 'skill-review',
                    name: 'review',
                    displayName: 'Review',
                    path: '/skills/review',
                    enabled: true,
                }],
            });
        const executeUsage = vi.fn(async (request: Readonly<{ kind: 'checkNow' | 'consumeResetCredit' }>) => ({
            status: request.kind === 'checkNow' ? 'ready' as const : 'noRecoveryNeeded' as const,
        }));
        const runtime: AgentRuntime = {
            sessions: {
                goals: {
                    async get() { throw new Error('Factory controls cannot address the live target'); },
                    async set() { throw new Error('Factory controls cannot address the live target'); },
                    async clear() { throw new Error('Factory controls cannot address the live target'); },
                },
                catalog: { list: listCatalog },
                usageLimitRecovery: { async execute() { throw new Error('Factory controls cannot check the live target quota'); } },
                open: vi.fn(async () => ({
                    goals: { get: getGoal, set: setGoal, clear: clearGoal },
                    usageLimitRecovery: { execute: executeUsage },
                    conversationRollback: { supportedModes: ['workspace_only', 'conversation_only'] as const, rollback, reconcile },
                    send: vi.fn(async () => ({ status: 'admitted' as const })),
                    watch: (handler: (event: AgentSessionRuntimeEvent) => void) => {
                        emitter.current = handler;
                        return { dispose: () => undefined };
                    },
                    dispose: vi.fn(),
                })),
            },
        };
        const agentId = 'acme-direct-controls-agent';
        const goalOwnerAttestations: unknown[] = [];
        let nativeGoalRetirements = 0;
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            goals: {
                                active: { get: true, clear: true, set: { fields: ['objective', 'status', 'tokenBudget'] } },
                                source: 'goals',
                            },
                            catalog: { active: ['vendorPlugins', 'skills'] },
                            usageLimitRecovery: { active: ['checkNow', 'consumeResetCredit'] },
                            workStateSources: [{ id: 'goals', itemKinds: ['goal'] }],
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-direct-controls-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-1',
                resolveLateEnvironment: async () => Object.assign({
                    environmentVariables: {},
                    unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: [],
                }, { sessionConnectedAccounts }),
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            attestSessionOpen: async input => {
                goalOwnerAttestations.push(input);
            },
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const mutations: SessionTurnMutationV1[] = [];
        const hostSession = createNativeSessionClientTestPort('session-direct-controls', {
            readSessionTurnsProjection: async () => ({
                v: 1,
                sessionId: 'session-direct-controls',
                updatedAt: 10,
                turns: [{
                    turnId: 'persisted-turn-1',
                    status: 'completed',
                    startedAt: 1,
                    updatedAt: 2,
                    transcriptAnchors: { startUserMessageSeq: 7 },
                    rollback: {
                        state: 'eligible',
                        providerCheckpoint: { promptIndex: 42 },
                        updatedAt: 3,
                    },
                }],
            }),
            getLastObservedMessageSeq: () => lastObservedMessageSeq,
            enqueueSessionTurnMutation: (mutation: SessionTurnMutationV1) => {
                mutations.push(mutation);
            },
        });
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-direct-controls-agent', metadata: {}, machineId: 'machine-1',
            prepareNativeGoalOwner: async () => { nativeGoalRetirements++; },
            session: hostSession, transcriptSession: {}, messageBuffer: {},
            mcpServers: {},
            permissionHandler: new ProviderEnforcedPermissionHandler(hostSession as never, { logPrefix: '[DirectFacetsTest]' }),
            getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        expect(nativeGoalRetirements).toBe(0);
        const controls = created.nativeRuntime as typeof created.nativeRuntime & Readonly<{
            rollbackConversation(request: import('@happier-dev/protocol/sessions/rollback').SessionRollbackRpcParams): Promise<unknown>;
            refreshGoal(): Promise<unknown>;
            setGoal(objective?: string, options?: Readonly<{ status?: string; tokenBudget?: number | null }>): Promise<unknown>;
            clearGoal(): Promise<unknown>;
            listVendorPlugins(): Promise<unknown>;
            listSkills(): Promise<unknown>;
            checkUsageLimitRecoveryNow(request: Readonly<{ sessionId: string; resumePromptMode?: 'standard' | 'off' | 'custom' }>): Promise<unknown>;
            consumeUsageLimitResetCredit(request: Readonly<{ sessionId: string; issueFingerprint?: string }>): Promise<unknown>;
        }>;
        created.operations.subscribeRuntimeEvents(() => undefined);

        emitter.current?.({
            kind: 'provider-session-id', sessionId: 'session-direct-controls', providerSessionId: 'provider-session-1',
            emittedAtMs: 1, sequence: 1,
        });
        // The cont33 selector shape starts in another Session and crosses real
        // Action routing, RPC registration and the host's runtime-bound facet.
        // Only Home socket I/O and device-local settings are substituted.
        const registeredControls: SessionRuntimeControls = {};
        applySessionRuntimeControls(registeredControls, created.nativeRuntime ?? null);
        registerSessionControlHandlers(hostSession.rpcHandlerManager, { sessionRuntimeControls: registeredControls,
            getSessionMetadata: () => hostSession.getMetadataSnapshot() as Metadata });
        const socketBoundary = vi.spyOn(sockets, 'createUserScopedSocketConnection').mockImplementation(() => {
            const socket = createApiSessionSocketStub({ connected: true, emitWithAck: async (event, raw) => {
                if (event !== SOCKET_RPC_EVENTS.CALL || !raw || typeof raw !== 'object'
                    || !('method' in raw) || typeof raw.method !== 'string' || !('params' in raw)) throw new Error('Unexpected Goal socket packet');
                expect(raw.method).toBe(`${hostSession.sessionId}:${SESSION_RPC_METHODS.SESSION_GOAL_GET}`);
                return { ok: true, result: await hostSession.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GOAL_GET, raw.params) };
            } });
            // The Home socket connection is the substituted boundary; the stub carries only the surface this path uses.
            return { socket, transport: { connect: async () => {}, destroy: async () => {}, onDisconnected: () => () => {} } } as
                unknown as ReturnType<typeof sockets.createUserScopedSocketConnection>;
        });
        const previousRegistration = await readMachineRegistration();
        await updateMachineRegistration(() => ({ machineId: 'machine-1' }));
        try {
            const caller = createCliActionDeps({ token: 'selector-test', credentials: { token: 'selector-test', encryption: null },
                sessionId: 'different-caller-session', mode: 'plain', ctx: null,
                invokeBoundSessionRpc: async () => { throw new Error('The caller runtime must not receive the target Goal'); },
                initialSessionGoalTransport: { ok: true, sessionId: hostSession.sessionId, mode: 'plain', ctx: null,
                    accountEncryptionCurrentness: createAccountEncryptionCurrentnessFixture(),
                    rawSession: createSessionRecordFixture({ id: hostSession.sessionId, active: true, encryptionMode: 'plain',
                        machineId: 'machine-1', metadata: JSON.stringify({ path: '/tmp/acme-direct-controls-agent', machineId: 'machine-1' }) }) },
            });
            await expect(caller.sessionGoalGet!({ sessionId: hostSession.sessionId })).resolves.toMatchObject({ workState: null });
        } finally {
            socketBoundary.mockRestore();
            await updateMachineRegistration(() => previousRegistration);
        }
        await controls.setGoal('Ship direct facets', { status: 'active', tokenBudget: 1000 });
        expect(nativeGoalRetirements).toBe(1);
        await controls.clearGoal();
        expect(nativeGoalRetirements).toBe(2);
        const vendorCatalog = await controls.listVendorPlugins();
        expect(getActionSpec('session.vendor_plugin_catalog.list').outputSchema!.parse(vendorCatalog)).toEqual({
            vendorPlugins: [{
                v: 1, backendId: agentId, agentId,
                vendorPluginRef: 'plugin://gmail', name: 'gmail', displayName: 'Gmail',
                installed: true, enabled: true, mentionable: true,
            }],
        });
        await expect(controls.listSkills()).resolves.toEqual({
            skills: [{
                v: 1, id: 'skill-review', origin: 'vendor', backendId: agentId, agentId,
                name: 'review', displayName: 'Review', path: '/skills/review', enabled: true,
            }],
        });
        await expect(controls.checkUsageLimitRecoveryNow({
            sessionId: 'untrusted-session',
            resumePromptMode: 'custom',
        })).resolves.toEqual({ status: 'ready' });
        await expect(controls.consumeUsageLimitResetCredit({
            sessionId: 'untrusted-session',
            issueFingerprint: 'quota-1',
        })).resolves.toEqual({ status: 'noRecoveryNeeded' });

        await expect(controls.rollbackConversation({
            v: 1, target: { type: 'latest_turn' }, mode: 'workspace_only',
        })).resolves.toMatchObject({ ok: true, effects: { restoredScopes: ['workspace'] } });
        expect(created.runtimeCapabilities?.rollbackModes).toEqual(['workspace_only', 'conversation_only']);
        await expect(controls.rollbackConversation({
            v: 1, target: { type: 'latest_turn' }, mode: 'conversation_and_workspace',
        })).resolves.toMatchObject({ ok: false, errorCode: 'native_conversation_rollback_mode_unsupported',
            // The caller can pick an offered mode from the refusal alone.
            errorMessage: expect.stringContaining('workspace_only, conversation_only') });
        expect(hostSession.getMetadataSnapshot().sessionRollbackRangesV1).toBeUndefined();

        await expect(controls.rollbackConversation({ v: 1, target: { type: 'latest_turn' } })).resolves.toEqual({
            ok: true,
            target: { type: 'latest_turn' },
            threadId: 'provider-session-1',
        });
        expect(hostSession.getMetadataSnapshot()).toMatchObject({
            sessionRollbackRangesV1: {
                v: 1,
                updatedAt: expect.any(Number),
                ranges: [{
                    target: { type: 'latest_turn' },
                    startSeqInclusive: 7,
                    endSeqInclusive: 11,
                    rolledBackAt: expect.any(Number),
                }],
            },
        });
        expect(rollback).toHaveBeenCalledWith(expect.objectContaining({
            affectedTurns: [{
                turnId: 'persisted-turn-1',
                providerCheckpoint: { promptIndex: 42 },
            }],
        }), expect.any(Object));
        expect(mutations.at(-1)).toMatchObject({
            action: 'mark_rolled_back',
            turnId: 'persisted-turn-1',
            restoredToTurnId: 'persisted-turn-1',
        });
        await expect(controls.rollbackConversation({ v: 1, target: { type: 'latest_turn' } })).resolves.toMatchObject({
            ok: false,
            errorCode: 'native_conversation_rollback_target_unavailable',
        });
        rollback.mockClear();
        reconcile.mockClear();
        emitter.current?.({
            kind: 'turn-start', sessionId: 'session-direct-controls', turnId: 'turn-1', startedBy: 'provider',
            emittedAtMs: 2, sequence: 2,
        });
        emitter.current?.({
            kind: 'turn-rollback-boundary', sessionId: 'session-direct-controls', turnId: 'turn-1',
            agentTurnId: 'provider-turn-1', agentRollbackOrdinal: 4, providerCheckpoint: { promptIndex: 9 },
            emittedAtMs: 3, sequence: 3,
        });
        emitter.current?.({
            kind: 'turn-complete', sessionId: 'session-direct-controls', turnId: 'turn-1',
            emittedAtMs: 4, sequence: 4,
        });
        await created.operations.waitForTurnCompletion();
        await expect(controls.rollbackConversation({ v: 1, target: { type: 'latest_turn' } })).resolves.toEqual({
            ok: true,
            target: { type: 'latest_turn' },
            threadId: 'provider-session-1',
            // The Agent started this turn itself: no user message bounds a range, and the receipt says so.
            rangePublicationFailure: { code: 'session_rollback_range_not_recorded' },
        });
        expect(hostSession.getMetadataSnapshot().sessionRollbackRangesV1).toMatchObject({ ranges: [{ startSeqInclusive: 7 }] });
        expect(rollback).toHaveBeenCalledWith(expect.objectContaining({
            operationId: expect.any(String),
            target: { kind: 'beforeTurn', turnId: 'turn-1' },
            affectedTurns: [{
                turnId: 'turn-1',
                providerCheckpoint: { promptIndex: 9 },
            }],
            providerSessionId: 'provider-session-1',
            runtimeIncarnationId: expect.any(String),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(reconcile).toHaveBeenCalledWith(
            capturedRollbackRequest,
            expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
        expect(mutations.at(-1)).toMatchObject({
            action: 'mark_rolled_back',
            turnId: 'turn-1',
            restoredToTurnId: 'turn-1',
            agentTurnId: 'provider-turn-1',
            agentRollbackOrdinal: 4,
        });
        expect(getGoal).toHaveBeenCalledWith(expect.objectContaining({
            session: expect.objectContaining({
                id: 'session-direct-controls',
                activity: 'active',
                providerSessionId: 'provider-session-1',
                connectedAccounts: sessionConnectedAccounts,
            }),
            goalSource: expect.any(Object),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(setGoal).toHaveBeenCalledWith({ objective: 'Ship direct facets', status: 'active', tokenBudget: 1000 }, expect.any(Object), expect.any(Object));
        expect(listCatalog.mock.calls.map(([request]) => request)).toEqual([{ kind: 'vendorPlugins' }, { kind: 'skills' }]);
        expect(executeUsage.mock.calls.map(([request]) => request)).toEqual([
            { kind: 'checkNow', resumePromptMode: 'custom' },
            { kind: 'consumeResetCredit', issueFingerprint: 'quota-1' },
        ]);

        // The external plugin leaf is the SDK boundary. The real host adapter
        // must retain its typed diagnostics for each Goal operation.
        const details = { stage: 'thread/goal/get', errorClass: 'JsonRpcApplicationError', errorCode: '-32600' };
        const goalFailure = { status: 'unavailable' as const, retryable: true,
            diagnostic: { code: 'external_goal_failed', severity: 'error' as const, details },
            goalControlFailure: { phase: 'native_effect' as const } };
        getGoal.mockResolvedValueOnce(goalFailure);
        setGoal.mockResolvedValueOnce(goalFailure);
        clearGoal.mockResolvedValueOnce(goalFailure);
        for (const result of [await controls.refreshGoal(), await controls.setGoal('Keep Goal'), await controls.clearGoal()]) {
            expect(result).toMatchObject({ ok: false, errorCode: 'external_goal_failed', details,
                goalControlFailure: { phase: 'native_effect' } });
        }

        await created.operations.resetOrDisposeRuntime();
        await expect(controls.refreshGoal()).resolves.toEqual({
            ok: false,
            errorCode: 'native_goal_control_unavailable',
            error: 'native_goal_control_unavailable',
            goalControlFailure: { phase: 'native_effect' },
        });
        expect(getGoal).toHaveBeenCalledTimes(2);

        vi.mocked(runtime.sessions.open).mockResolvedValueOnce({
            nativeGoalControlsSupported: false,
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        });
        const openedWithoutGoals = await plan.config.createSessionRuntime!({
            directory: '/tmp/acme-direct-controls-agent', metadata: {}, machineId: 'machine-1',
            prepareNativeGoalOwner: async () => { throw new Error('unsupported native Goal open must preserve Keep going'); },
            session: createNativeSessionClientTestPort('session-direct-controls-without-goals'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {},
            permissionHandler: { cancelByPlugin: vi.fn(async () => undefined) },
            getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        expect(openedWithoutGoals.nativeRuntime).not.toHaveProperty('setGoal');
        expect(openedWithoutGoals.nativeRuntime).not.toHaveProperty('clearGoal');
        expect(nativeGoalRetirements).toBe(4);
        await openedWithoutGoals.operations.resetOrDisposeRuntime();
        for (const code of ['target_unavailable', 'action_outcome_unknown']) {
            const detachRefusal = Object.assign(new Error(code), { code });
            const openedWithRefusal = await plan.config.createSessionRuntime!({
                directory: '/tmp/acme-direct-controls-agent', metadata: {}, machineId: 'machine-1',
                session: createNativeSessionClientTestPort('session-direct-controls-detach-refused'),
                transcriptSession: {}, messageBuffer: {}, mcpServers: {},
                permissionHandler: { cancelByPlugin: vi.fn(async () => undefined) },
                getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false,
                prepareNativeGoalOwner: async () => { throw detachRefusal; },
            } as never);
            const refusedOpen = vi.mocked(runtime.sessions.open).mock.results.at(-1);
            if (!refusedOpen || refusedOpen.type !== 'return') throw new Error('Expected a native open before detach refusal');
            const openedSession = await refusedOpen.value;
            const refusedControls = openedWithRefusal.nativeRuntime as typeof controls;
            const previousMutations = setGoal.mock.calls.length + clearGoal.mock.calls.length;
            await expect(refusedControls.setGoal('Refused transition')).resolves.toMatchObject({ ok: false, errorCode: code });
            await expect(refusedControls.clearGoal()).resolves.toMatchObject({ ok: false, errorCode: code });
            expect(setGoal.mock.calls.length + clearGoal.mock.calls.length).toBe(previousMutations);
            expect(openedSession.dispose).not.toHaveBeenCalled();
            await expect(refusedControls.refreshGoal()).resolves.toMatchObject({ status: 'applied' });
            await openedWithRefusal.operations.sendTurnPrompt('Session remains ready', { localId: `after-${code}` });
            expect(openedSession.send).toHaveBeenCalled();
            await openedWithRefusal.operations.resetOrDisposeRuntime();
        }
        expect(goalOwnerAttestations.filter(item => (item as { phase: string }).phase === 'commit')).toHaveLength(4);
    });

    it('suppresses native Goal capability after a real Codex ACP open so host Goal fallback remains available', async () => {
        const runtime = await createCodexAgentRuntime({ plugin: { id: 'happier.agent.codex', version: '0.0.0' },
            agent: { id: 'codex' }, signal: new AbortController().signal });
        if (!runtime.sessions) throw new Error('Codex runtime opens Sessions');
        const sessions = runtime.sessions;
        const contributions = createExternalContributionFixtures('codex');
        const agent: ResolvedAgentContribution = {
            ...contributions.agent, pluginId: 'happier.agent.codex', provenance: 'first_party', source: { kind: 'bundled' },
            richDefinition: { ...contributions.agent.richDefinition, provenance: 'first_party',
                definition: { ...contributions.agent.richDefinition.definition,
                    capabilities: { ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: { ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            goals: { active: { get: true, clear: true, set: { fields: ['objective', 'status'] } }, source: 'goals' },
                            workStateSources: [{ id: 'goals', itemKinds: ['goal'] }],
                        },
                    },
                },
            },
        };
        const acpOpen = vi.fn(async () => ({
            async send() { return { status: 'admitted' as const }; },
            watch() { return { dispose() {} }; }, async dispose() {},
        }));
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { ...runtime, sessions: { ...sessions, async open(request, context) {
                // Only the external ACP transport is substituted. Codex open
                // and the host's capability/control projection remain real.
                return await sessions.open(request, { ...context,
                    protocols: { ...context.protocols, acp: { ...context.protocols.acp, open: acpOpen } },
                });
            } } },
            lease: { ...createLease('codex'), pluginId: 'happier.agent.codex' },
            backend: { ...contributions.backend, pluginId: 'happier.agent.codex', provenance: 'first_party', source: { kind: 'bundled' } }, agent,
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/codex-acp-goals',
                backendTarget: { kind: 'backend', backendId: 'codex' },
                environmentVariables: { HAPPIER_CODEX_BACKEND_MODE: 'acp' },
            }),
            createInvocationServices: async ({ signal }) => ({
                ...createUnavailablePluginServices(),
                // ACP environment observation uses the real Exec owner. The
                // substituted ACP transport never resolves or spawns a process.
                exec: createStablePluginExecService({
                    signal, isOccurrenceCurrent: () => !signal.aborted,
                    inheritedEnvironment: {},
                    resolveExecutable: async () => { throw new Error('ACP transport must not spawn'); },
                    resolvePath: async () => { throw new Error('ACP transport must not resolve paths'); },
                }),
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        const created = await plan.config.createSessionRuntime!({
            directory: '/tmp/codex-acp-goals', metadata: {}, machineId: 'machine-1',
            prepareNativeGoalOwner: async () => { throw new Error('ACP must preserve Keep going'); },
            session: createNativeSessionClientTestPort('session-acp-goals'), transcriptSession: {}, messageBuffer: {}, mcpServers: {},
            permissionHandler: { cancelByPlugin: vi.fn(async () => undefined) }, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            expect(acpOpen).toHaveBeenCalledOnce();
            expect(created.nativeRuntime).not.toHaveProperty('refreshGoal');
            expect(created.nativeRuntime).not.toHaveProperty('setGoal');
            expect(created.nativeRuntime).not.toHaveProperty('clearGoal');
        } finally {
            await created.operations.resetOrDisposeRuntime();
        }
    });

    it('sanitizes and cleans a late-environment resume when continuation verification rejects', async () => {
        const agentId = 'acme-continuation-late-rejection-agent';
        const secret = 'continuation-late-secret-value';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'resume'],
                            continuationVerification: {
                                intents: ['resume'],
                                requirement: 'required',
                            },
                        },
                    },
                },
            },
        };
        const verify = vi.fn<
            AgentSessionContinuationControl['verify']
        >(async () => {
            throw new Error(
                `continuation verification rejected: ${secret}`,
            );
        });
        const open = vi.fn<AgentSessionRuntimeFactory['open']>();
        const disposeHostServices = vi.fn(async () => undefined);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { continuation: { verify }, open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-continuation-late-rejection-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-late-rejection',
                resolveLateEnvironment: async () => ({
                    environmentVariables: {
                        R490_CONTINUATION_SECRET: secret,
                    },
                    unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: [
                        'R490_CONTINUATION_SECRET',
                    ],
                }),
            }),
            createSessionHostServiceOwners: () => Object.freeze({
                ...createSessionHostServiceOwners(),
                dispose: disposeHostServices,
            }),
        });
        const runtimeParams = {
            directory: '/tmp/acme-continuation-late-rejection-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-continuation-late-rejection',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never;
        let propagated: unknown = null;

        try {
            await plan.config.createSessionRuntime?.(runtimeParams);
        } catch (error) {
            propagated = error;
        }

        expect(propagated).toBeInstanceOf(Error);
        expect(`${(propagated as Error).message}\n${
            (propagated as Error).stack ?? ''
        }`).not.toContain(secret);
        expect((propagated as Error).message).toContain('[REDACTED]');
        expect(open).not.toHaveBeenCalled();
        expect(disposeHostServices).toHaveBeenCalledOnce();
        expect(redactBugReportSensitiveText(
            `value=${secret}`,
        )).toBe(`value=${secret}`);
    });

    it('settles late launch environment before resume continuation verification and native open', async () => {
        const events: string[] = [];
        const sessionConnectedAccounts = Object.freeze([Object.freeze({
            purpose: 'primary',
            account: Object.freeze({
                service: Object.freeze({
                    pluginId: 'acme.connected-account',
                    localId: 'credential',
                }),
                accountId: 'account-a',
            }),
        })]);
        const verify = vi.fn<AgentSessionContinuationControl['verify']>(
            async () => {
                events.push('verify');
                return {
                    status: 'reachable' as const,
                    providerSessionId: 'provider-session-late-resume',
                };
            },
        );
        const dispose = vi.fn(async () => undefined);
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(
            async () => {
                events.push('open');
                return {
                    send: vi.fn(async () => ({
                        status: 'admitted' as const,
                    })),
                    watch: () => ({ dispose: () => undefined }),
                    dispose,
                };
            },
        );
        const agentId = 'acme-continuation-late-environment-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'resume'],
                            continuationVerification: {
                                intents: ['resume'],
                                requirement: 'required',
                            },
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { continuation: { verify }, open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-continuation-late-environment-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-late-resume',
                resolveLateEnvironment: async () => {
                    events.push('claim');
                    return Object.assign({
                        environmentVariables: {
                            R490_LATE_ENVIRONMENT: 'settled-before-prepare',
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [],
                    }, { sessionConnectedAccounts });
                },
            }),
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
        });
        const runtimeParams = {
            directory: '/tmp/acme-continuation-late-environment-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-continuation-late-environment',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never;

        const created =
            await plan.config.createSessionRuntime?.(runtimeParams);

        expect(events).toEqual(['claim', 'verify', 'open']);
        expect(verify).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(verify.mock.calls[0]?.[0]).toEqual(open.mock.calls[0]?.[0]);
        expect(verify.mock.calls[0]?.[1]).toMatchObject({
            session: {
                activity: 'inactive',
                connectedAccounts: sessionConnectedAccounts,
                launchEnvironment: { values: { R490_LATE_ENVIRONMENT: 'settled-before-prepare' } },
            },
        });
        expect(open.mock.calls[0]?.[0]).toMatchObject({
            kind: 'resume',
            sessionId: 'session-continuation-late-environment',
            cwd: '/tmp/acme-continuation-late-environment-agent',
            providerSessionId: 'provider-session-late-resume',
            launchEnvironment: {
                values: {
                    R490_LATE_ENVIRONMENT: 'settled-before-prepare',
                },
            },
            connectedAccounts: sessionConnectedAccounts,
        });
        await created?.operations.resetOrDisposeRuntime();
        expect(dispose).toHaveBeenCalledOnce();
    });

    it('fails required continuation before open and treats advisory unavailability as non-blocking', async () => {
        const verify = vi.fn<AgentSessionContinuationControl['verify']>(async () => ({
            status: 'unavailable' as const,
            diagnostic: { code: 'continuation_probe_unavailable', severity: 'error' as const },
        }));
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const agentId = 'acme-continuation-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const buildAgent = (requirement: 'required' | 'advisory'): ResolvedAgentContribution => ({
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'resume'],
                            continuationVerification: { intents: ['resume'], requirement },
                        },
                    },
                },
            },
        });
        const buildPlan = async (requirement: 'required' | 'advisory') => await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { continuation: { verify }, open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: buildAgent(requirement),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-continuation-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-1',
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        const runtimeParams = {
            directory: '/tmp/acme-continuation-agent', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-continuation'), transcriptSession: {}, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never;

        const requiredPlan = await buildPlan('required');
        await expect(requiredPlan.config.createSessionRuntime?.(runtimeParams)).rejects.toMatchObject({
            name: 'AgentSessionContinuationUnreachableError',
            message: 'Agent session continuation is unreachable.',
        });
        expect(open).not.toHaveBeenCalled();

        const advisoryPlan = await buildPlan('advisory');
        const created = await advisoryPlan.config.createSessionRuntime?.(runtimeParams);
        expect(open).toHaveBeenCalledTimes(1);
        expect(verify).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'resume',
            sessionId: 'session-continuation',
            cwd: '/tmp/acme-continuation-agent',
            providerSessionId: 'provider-session-1',
        }), expect.objectContaining({
            session: expect.objectContaining({
                id: 'session-continuation',
                activity: 'inactive',
                providerSessionId: 'provider-session-1',
            }),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        // The probe reads the native store as the Session's own launch identity (a separated member UID).
        const openedNativeLaunch = (open.mock.calls[0] as unknown as [unknown, { session: { services: { nativeLaunch?: unknown } } }])[1]
            .session.services.nativeLaunch;
        expect(openedNativeLaunch).toBeDefined();
        expect(verify.mock.calls.at(-1)?.[1].session.nativeLaunch).toBe(openedNativeLaunch);
        await created?.operations.resetOrDisposeRuntime();
    });

    it('preserves required continuation refusal when runtime-scope cleanup fails', async () => {
        const verify = vi.fn<AgentSessionContinuationControl['verify']>(async () => ({
            status: 'unreachable' as const,
            diagnostic: { code: 'continuation_unreachable', severity: 'error' as const },
        }));
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const disposeHostServices = vi.fn(async () => {
            throw new Error('injected runtime-scope cleanup failure');
        });
        const agentId = 'acme-continuation-cleanup-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'resume'],
                            continuationVerification: {
                                intents: ['resume'],
                                requirement: 'required',
                            },
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { continuation: { verify }, open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-continuation-cleanup-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-1',
            }),
            createSessionHostServiceOwners: () => Object.freeze({
                ...createSessionHostServiceOwners(),
                dispose: disposeHostServices,
            }),
        });
        const runtimeParams = {
            directory: '/tmp/acme-continuation-cleanup-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-continuation-cleanup'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never;

        await expect(plan.config.createSessionRuntime?.(runtimeParams)).rejects.toMatchObject({
            name: 'AgentSessionContinuationUnreachableError',
            message: 'Agent session continuation is unreachable.',
        });
        expect(open).not.toHaveBeenCalled();
        expect(disposeHostServices).toHaveBeenCalledOnce();
    });

    it('disposes a native session that resolves after generation retirement instead of publishing it', async () => {
        const generationController = new AbortController();
        let resolveOpen!: (session: AgentSessionRuntime) => void;
        const pendingOpen = new Promise<AgentSessionRuntime>((resolve) => {
            resolveOpen = resolve;
        });
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(async () => undefined),
        };
        const open = vi.fn(async () => await pendingOpen);
        const agentId = 'acme-late-open-generation';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: `/tmp/${agentId}`,
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            generationSignal: generationController.signal,
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        const creating = Promise.resolve(plan.config.createSessionRuntime({
            directory: `/tmp/${agentId}`,
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-generation'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never));
        await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));

        const retirement = new Error('generation cancelled pending native open');
        generationController.abort(retirement);
        const settlement = await Promise.race([
            creating.then(
                () => 'opened' as const,
                () => 'rejected' as const,
            ),
            new Promise<'timeout'>((resolve) => {
                const timer = setTimeout(() => resolve('timeout'), 100);
                timer.unref?.();
            }),
        ]);
        expect(settlement).toBe('rejected');
        resolveOpen(session);

        await expect(creating).rejects.toThrow(retirement.message);
        await vi.waitFor(() => expect(session.dispose).toHaveBeenCalledTimes(1));
        expect(session.dispose).toHaveBeenCalledWith('runtime_recovery');
        expect(resolveCurrentSessionUiBinding('session-generation')).toBeNull();
    });

    it('automatically disposes the live native session on generation retirement and fences later provider calls', async () => {
        const generationController = new AbortController();
        const send = vi.fn(async () => ({ status: 'admitted' as const }));
        const session: AgentSessionRuntime = {
            send,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(async () => undefined),
        };
        const agentId = 'acme-live-generation-retirement';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: vi.fn(async () => session) } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: `/tmp/${agentId}`,
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            generationSignal: generationController.signal,
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: `/tmp/${agentId}`,
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-live-retirement'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        const currentSessionUi = resolveCurrentSessionUiBinding('session-live-retirement');
        expect(currentSessionUi).not.toBeNull();
        expect(currentSessionUi?.interactions.request).toEqual(expect.any(Function));
        expect(currentSessionUi?.presentation?.notify).toEqual(expect.any(Function));

        const runtimeLifetime = created.operations.getRuntimeLifetimeSignal?.();
        expect(runtimeLifetime?.aborted).toBe(false);
        await created.operations.sendTurnPrompt('admitted input', {
            localId: 'input-before-retirement', turnId: 'turn-before-retirement', userMessageSeq: 1,
        });
        expect(created.operations.readActiveTurnPermissionWitness?.()?.turnId).toBe('turn-before-retirement');
        expect(created.operations.readActiveTurnInputId?.()).toBe('input-before-retirement');
        generationController.abort(new Error('plugin generation retired'));
        expect(runtimeLifetime?.aborted).toBe(true);
        await vi.waitFor(() => expect(session.dispose).toHaveBeenCalledTimes(1));
        expect(resolveCurrentSessionUiBinding('session-live-retirement')).toBeNull();
        await created.operations.sendTurnPrompt('must not dispatch', {
            localId: 'input-after-retirement',
            userMessageSeq: 1,
        }).catch(() => undefined);
        expect(send).toHaveBeenCalledTimes(1);
        await created.operations.resetOrDisposeRuntime();
        expect(session.dispose).toHaveBeenCalledTimes(1);
    });

    it('publishes the exact host-correlated start input only when native work actually begins', async () => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const send = vi.fn(async () => ({ status: 'admitted' as const }));
        const session = {
            inFlightSteerSupported: true,
            send,
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose: vi.fn(),
        } satisfies AgentSessionRuntime;
        const sessionClient = createNativeSessionClientTestPort('session-start-input');
        const publications = createNativeAgentSessionPublications({
            agentId: 'native-steer-test', session: sessionClient, supportsInFlightSteer: true,
            isCurrent: () => true, signal: new AbortController().signal,
        });
        const runtime = createNativeAgentSessionOperations(session, 'session-start-input',
            undefined, undefined, undefined, undefined, undefined, {
                // Native transport is the boundary; no Agent controls are invoked.
                context: { signal: new AbortController().signal } as AgentSessionRuntimeContext,
                cwd: '/repo', connectedAccounts: [],
                capabilities: { open: ['create'], delivery: ['newTurn', 'steer'], cancel: false },
            }, publications);
        const broker = createStablePluginEventsBroker();
        const starts: unknown[] = [];
        const subscription = broker.subscribeHost({
            target: { eventId: '@happier/runtime/turn-start', scope: { kind: 'session', sessionId: 'session-start-input' } },
            isCurrent: () => true,
            listener: event => { starts.push(event.payload); },
        });
        runtime.subscribeRuntimeEvents(event => {
            broker.publishHostEvent(event);
        });
        await runtime.sendTurnPrompt('start', { localId: 'origin-input', turnId: 'turn-1' });
        expect(runtime.canSteerPrompt?.()).toBe(false);
        expect(starts).toHaveLength(0);
        publish(AgentSessionRuntimeEventSchema.parse({ sequence: 0, sessionId: 'session-start-input',
            emittedAtMs: 0, kind: 'turn-start', turnId: 'turn-1', startedBy: 'host' }));
        expect(starts).toHaveLength(0);
        publish(AgentSessionRuntimeEventSchema.parse({ sequence: 1, sessionId: 'session-start-input',
            emittedAtMs: 1, kind: 'input-accepted', inputIds: ['origin-input'],
            delivery: { kind: 'newTurn', turnId: 'turn-1' } }));
        expect(starts).toHaveLength(0);
        publish(AgentSessionRuntimeEventSchema.parse({ sequence: 2, sessionId: 'session-start-input',
            emittedAtMs: 2, kind: 'turn-start', turnId: 'turn-1', startedBy: 'host',
            startingInputId: 'agent-supplied-wrong-input' }));
        // The host lifecycle consumes the witness synchronously on publication.
        await vi.waitFor(() => expect(starts).toEqual([expect.objectContaining({ sessionId: 'session-start-input',
            turnId: 'turn-1', startingInputId: 'origin-input' })]));
        expect(runtime.readTurnStartingInputId?.('turn-1')).toBe('origin-input');
        expect(runtime.supportsInFlightSteer?.()).toBe(true);
        expect(runtime.canSteerPrompt?.()).toBe(true);
        expect(sessionClient.getAgentStateSnapshot()).toMatchObject({
            capabilities: { inFlightSteerSupported: true, inFlightSteerAvailable: true },
        });
        publish(AgentSessionRuntimeEventSchema.parse({ sequence: 2, sessionId: 'session-start-input',
            emittedAtMs: 2, kind: 'turn-start', turnId: 'turn-1', startedBy: 'host' }));
        await runtime.steerInFlightTurn('same turn', { localId: 'steer-input', turnId: 'turn-1' });
        expect(send).toHaveBeenLastCalledWith(expect.objectContaining({
            inputIds: ['steer-input'], input: { text: 'same turn' }, delivery: { kind: 'steer', turnId: 'turn-1' },
        }));
        expect(starts).toHaveLength(1);
        expect(runtime.readTurnStartingInputId?.('turn-1')).toBe('origin-input');
        expect(runtime.readTurnStartingInputId?.('other-turn')).toBeNull();
        publish({ sequence: 3, sessionId: 'session-start-input', emittedAtMs: 3,
            kind: 'turn-complete', turnId: 'turn-1' });
        expect(runtime.canSteerPrompt?.()).toBe(false);
        expect(sessionClient.getAgentStateSnapshot()).toMatchObject({
            capabilities: { inFlightSteerSupported: true, inFlightSteerAvailable: false },
        });
        // A turn the Agent began by itself (as after a resume) has no requester: a person's message waits for its own turn.
        publish({ sequence: 4, sessionId: 'session-start-input', emittedAtMs: 4,
            kind: 'turn-start', turnId: 'turn-2', startedBy: 'provider' });
        expect(runtime.canSteerPrompt?.()).toBe(true);
        expect(runtime.canSteerPrompt?.({ localId: 'person-input', actionRequestAttributionV1: { requestRef: 'person-input',
            requester: { serverId: 'home', accountId: 'person' }, persona: { serverId: 'home', sessionId: 'session-start-input' }, origin: null },
        })).toBe(false);
        expect(runtime.canSteerPrompt?.({ localId: 'visitor-input', actionRequestAttributionV1: { requestRef: 'visitor-input', requester: null,
            fromAnotherPerson: true, persona: { serverId: 'home', sessionId: 'session-start-input' }, origin: null },
        })).toBe(false);
        subscription.dispose();
        await runtime.resetOrDisposeRuntime('runtime_recovery');
    });

    it.each(['absent', 'unaccepted'] as const)('does not trust an Agent supplied start-input witness without host input correlation (%s)', async correlation => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-uncorrelated-start');
        const starts: unknown[] = [];
        runtime.subscribeRuntimeEvents(event => {
            if (event.kind === 'turn-start') starts.push(parseHostEventPayloadV1('@happier/runtime/turn-start', event));
        });
        if (correlation === 'unaccepted') {
            await runtime.sendTurnPrompt('pending input', { localId: 'pending-input', turnId: 'provider-turn' });
        }
        publish(AgentSessionRuntimeEventSchema.parse({ sequence: 1, sessionId: 'session-uncorrelated-start',
            emittedAtMs: 1, kind: 'turn-start', turnId: 'provider-turn', startedBy: 'provider',
            startingInputId: 'invented-input' }));
        expect(starts).toEqual([expect.not.objectContaining({ startingInputId: expect.anything() })]);
        expect(runtime.readTurnStartingInputId?.('provider-turn')).toBeNull();
        await runtime.resetOrDisposeRuntime('runtime_recovery');
    });

    it('stamps immutable native runtime presentation writes with the runtime invocation owner', async () => {
        let context!: AgentSessionRuntimeContext;
        const agentId = 'acme-native-presentation-owner';
        const contributions = createExternalContributionFixtures(agentId);
        const send = vi.fn(async () => ({ status: 'admitted' as const }));
        const runtimeSession: AgentSessionRuntime = {
            send,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(async () => undefined),
        };
        const session = createNativeSessionClientTestPort(
            'session-native-presentation-owner',
        );
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    open: async (_request, runtimeContext) => {
                        context = runtimeContext;
                        return runtimeSession;
                    },
                },
            },
            lease: {
                ...createLease(agentId),
                immutableGenerationId: 'immutable-generation-native-presentation',
            },
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: `/tmp/${agentId}`,
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const created = await plan.config.createSessionRuntime({
            directory: `/tmp/${agentId}`,
            metadata: {},
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        const presentation = context.ui;
        if (!presentation) {
            throw new Error('expected native session presentation service');
        }
        await expect(presentation.status.set('runtime', 'Ready')).resolves.toBeUndefined();
        const presentationState = CurrentSessionPresentationStateV1Schema.parse(
            session.getAgentStateSnapshot()[
                CURRENT_SESSION_PRESENTATION_AGENT_STATE_KEY
            ],
        );
        expect(presentationState).toMatchObject({
            statuses: [
                {
                    localKey: 'runtime',
                    text: 'Ready',
                    owner: {
                        pluginId: 'acme.agent-plugin',
                        contributionId: agentId,
                        generationId: 'immutable-generation-native-presentation',
                        invocationId: expect.any(String),
                        sessionId: 'session-native-presentation-owner',
                    },
                },
            ],
        });
        const runtimeIncarnationId = presentationState.statuses[0]?.owner
            .invocationId;
        expect(runtimeIncarnationId).toEqual(expect.any(String));

        await created.operations.sendTurnPrompt('continue', {
            localId: 'native-presentation-owner-input',
        });
        expect(send).toHaveBeenCalledWith(expect.objectContaining({
            delivery: {
                kind: 'newTurn',
                turnId: `native-turn-${runtimeIncarnationId}-1`,
            },
        }));

        await created.operations.resetOrDisposeRuntime();
    });

    it('keeps undeclared and unavailable native direct facets absent from the host control surface', async () => {
        const agentId = 'acme-no-direct-controls-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    open: vi.fn(async () => ({
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    })),
                },
            },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-no-direct-controls-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-no-direct-controls-agent', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-no-direct-controls'), transcriptSession: {}, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);

        expect(created.nativeRuntime).not.toHaveProperty('rollbackConversation');
        expect(created.nativeRuntime).not.toHaveProperty('refreshGoal');
        expect(created.nativeRuntime).not.toHaveProperty('setGoal');
        expect(created.nativeRuntime).not.toHaveProperty('clearGoal');
        expect(created.nativeRuntime).not.toHaveProperty('listVendorPlugins');
        expect(created.nativeRuntime).not.toHaveProperty('listSkills');
        expect(created.nativeRuntime).not.toHaveProperty('checkUsageLimitRecoveryNow');
        expect(created.nativeRuntime).not.toHaveProperty('consumeUsageLimitResetCredit');
        await created.operations.resetOrDisposeRuntime();
    });

    it.each([
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true },
        { mode: 'default', modes: null, currentModeId: null, accepted: false, refusesDuringOpen: true, missingInventory: true },
        { mode: 'custom', modes: [{ id: 'custom', name: 'Custom' }], currentModeId: 'build', accepted: true },
        { mode: 'custom', modes: null, currentModeId: null, accepted: true },
        { mode: 'custom', modes: [], currentModeId: 'custom', accepted: true },
        { mode: 'custom', modes: [], currentModeId: null, settledCurrentModeId: 'custom', accepted: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true, unbindBeforeRefusal: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', settledCurrentModeId: 'default', accepted: false, refusesDuringOpen: true, missingInventory: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', settledCurrentModeId: 'default', publishNullInventory: true, accepted: false, refusesDuringOpen: true, missingInventory: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true, genericFailure: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true, openCode: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true, retriesStartupInstructions: true, missingInventory: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, refusesDuringOpen: true, attestationUnavailable: true },
        { mode: 'default', modes: [{ id: 'build', name: 'Build' }], currentModeId: 'build', accepted: false, attestationUnavailable: true },
    ])('admits external native mode $mode against its observed inventory ($accepted, early=$refusesDuringOpen, missing=$missingInventory, settled=$settledCurrentModeId, unbind=$unbindBeforeRefusal, generic=$genericFailure, opencode=$openCode, null=$publishNullInventory, retry=$retriesStartupInstructions, authority=$attestationUnavailable)', async ({ mode, modes, currentModeId, accepted, refusesDuringOpen, missingInventory, settledCurrentModeId, unbindBeforeRefusal, genericFailure, openCode, publishNullInventory, retriesStartupInstructions, attestationUnavailable }) => {
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const dispose = vi.fn();
        const updateConfiguration = vi.fn<NonNullable<AgentSessionRuntime['updateConfiguration']>>(async () => ({
            status: 'applied', changed: ['mode'],
        }));
        const subscribers = new Set<(snapshot: AgentSessionModesSnapshot) => void>();
        const registeredMcpServers: string[] = [];
        const disconnectedMcpServers: string[] = [];
        let snapshot: AgentSessionModesSnapshot = { modes, currentModeId };
        const publishModes = (next: AgentSessionModesSnapshot): void => {
            snapshot = next;
            for (const subscriber of subscribers) subscriber(snapshot);
        };
        const open: AgentSessionRuntimeFactory['open'] = async (_request, context) => {
            if (retriesStartupInstructions && !('startupInstructions' in _request && _request.startupInstructions)) {
                throw new PluginError({ code: 'native_agent_session_mode_unavailable', retryable: false });
            }
            if (openCode) {
                const [{ createOpenCodeServerRuntimeAssembly }, { createContextFixture }] = await Promise.all([
                    import('../../../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly'),
                    import('../../../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly.managedServices.testkit'),
                ]);
                const ctx = createContextFixture({ managedServerBaseUrl: 'http://127.0.0.1:49213', managedServerRequest: async (input) => {
                    const path = input.pathAndQuery.split('?')[0]!;
                    const posted = input.body === undefined ? {} : JSON.parse(new TextDecoder().decode(input.body));
                    if (path === '/mcp') registeredMcpServers.push(posted.name);
                    if (path.endsWith('/disconnect')) disconnectedMcpServers.push(path);
                    const body = path === '/session' ? { id: 'native-mode-cleanup' }
                        : path === '/agent' ? [{ name: 'build', mode: 'primary' }]
                        : path === '/mcp' ? { [posted.name]: { status: 'connected' } } : {};
                    return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, body: new Response(JSON.stringify(body)).body };
                } });
                return (await createOpenCodeServerRuntimeAssembly({ ctx, directory: _request.cwd,
                    happierSessionId: _request.sessionId, request: _request,
                    endpoint: { mode: 'external-attach', baseUrl: 'http://127.0.0.1:49213', credential: null },
                    mcpServers: { docs: { command: '/fixture/mcp' } },
                    models: context.session.services.models, modes: context.session.services.modes })).runtime;
            }
            // Native inventory is produced at the external plugin boundary and consumed through the real host binding.
            const binding = context.session.services.modes.bind({
                read: () => snapshot,
                subscribe: (listener) => {
                    subscribers.add(listener);
                    return { dispose() { subscribers.delete(listener); } };
                },
            });
            if (settledCurrentModeId) publishModes({ modes: publishNullInventory ? null : modes, currentModeId: settledCurrentModeId });
            if (unbindBeforeRefusal) binding.dispose();
            if (retriesStartupInstructions) {
                binding.dispose();
                throw new PluginError({ code: 'agent_session_startup_instructions_unsupported', retryable: false });
            }
            if (refusesDuringOpen) throw new PluginError({ code: genericFailure ? 'agent_session_error' : 'native_agent_session_mode_unavailable', retryable: false });
            return { send, updateConfiguration, watch: () => ({ dispose() {} }), dispose };
        };
        const attestations: string[] = [];
        let nativeModeRefused = false;
        let constructionFailed = false;
        const agentId = 'acme-native-mode-admission';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } }, lease: createLease(agentId),
            attestSessionOpen: async ({ phase, failure }) => {
                attestations.push(phase);
                if (phase === 'refused') {
                    nativeModeRefused = failure === undefined;
                    constructionFailed = failure !== undefined;
                }
                if (attestationUnavailable && phase === 'refused') throw new PluginError({ code: 'agent_session_authority_unavailable', retryable: false });
            },
            backend: contributions.backend, agent: contributions.agent,
            sessionCapabilities: { open: ['create'], delivery: ['newTurn'], cancel: false, configuration: true,
                ...(retriesStartupInstructions ? { startupInstructions: { versions: [1], revisionChanges: 'resume' } } : {}) },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: agentId }, sessionModeId: mode,
                ...(retriesStartupInstructions ? { agentSessionStartupInstructionsV1: {
                    v: 1, id: 'happier.native_mode_test', revision: 1, instructions: 'Use the startup instructions.',
                } } : {}) }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected native Session factory');
        const admission = plan.config.createSessionRuntime({ directory: '/repo', metadata: {},
            machineId: 'machine-1', session: createNativeSessionClientTestPort('native-mode-admission'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!accepted) {
            await expect(admission).rejects.toMatchObject({ code: attestationUnavailable ? 'agent_session_authority_unavailable'
                : genericFailure ? 'agent_session_error' : 'native_agent_session_mode_unavailable' });
            if (missingInventory || genericFailure || attestationUnavailable) await expect(admission).rejects.not.toBeInstanceOf(SessionStartupInputRefusalError);
            else await expect(admission).rejects.toBeInstanceOf(SessionStartupInputRefusalError);
            expect(attestations).toContain('prepare');
            expect(attestations).not.toContain('commit');
            expect(nativeModeRefused).toBe(!missingInventory && !genericFailure);
            expect(constructionFailed).toBe(Boolean(missingInventory || genericFailure));
            expect(send).not.toHaveBeenCalled();
            if (refusesDuringOpen) expect(dispose).not.toHaveBeenCalled();
            else expect(dispose).toHaveBeenCalledOnce();
            expect(subscribers.size).toBe(0);
            if (openCode) {
                expect(registeredMcpServers).toHaveLength(1);
                expect(disconnectedMcpServers).toEqual(registeredMcpServers.map(name => `/mcp/${name}/disconnect`));
            }
            return;
        }
        const created = await admission;
        expect(attestations).toEqual(['prepare', 'commit']);
        try {
            await created.operations.sendTurnPrompt('continue', { localId: 'native-mode-input' });
            expect(send).toHaveBeenCalledOnce();
            // Startup admission has ended; later catalog changes must not throw through the producer.
            expect(() => publishModes({ modes: [], currentModeId: null })).not.toThrow();
            if (modes !== null && modes.length > 0) {
                await expect(created.operations.updateSessionRuntimeConfig({ modeId: 'missing' }))
                    .resolves.toMatchObject({ status: 'failed', reason: 'native_agent_session_mode_unavailable' });
                expect(updateConfiguration).not.toHaveBeenCalled();
            }
        } finally { await created.operations.resetOrDisposeRuntime(); }
        expect(subscribers.size).toBe(0);
    });

    it('keeps the controller workspace tool policy when metadata allows native file and shell tools', async () => {
        const agentId = 'acme-controller-workspace';
        const contributions = createExternalContributionFixtures(agentId);
        const open = vi.fn(async () => ({
            send: async () => ({ status: 'admitted' as const }),
            watch: () => ({ dispose: () => undefined }),
            dispose: async () => undefined,
        }));
        const workspacePolicy = { allowedTools: [], unlistedTools: 'deny' };
        const { SESSION_TARGET_PLACEMENT_ENV_KEY } = await import('@/subprocess/supervision/sessionTargetRelay');
        await runAddedHostedSession({
            environment: {
                ...process.env,
                [SESSION_TARGET_PLACEMENT_ENV_KEY]: JSON.stringify({
                    id: 'guest', holderPath: '/guest/holder', socketDirectory: '/guest/run', relaySocketPath: '/controller/relay',
                    controllerWorkspace: { rootPath: '/guest/checkout', toolPolicy: workspacePolicy },
                }),
            },
            workingDirectory: '/controller/runtime',
            end: () => {},
        }, async () => {
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime: { sessions: { open } }, lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
                createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({
                    credentials, directory: '/controller/runtime', backendTarget: { kind: 'backend', backendId: agentId },
                }),
            });
            if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
            const created = await plan.config.createSessionRuntime({
                directory: '/controller/runtime',
                metadata: { allowedTools: ['Read', 'Bash'], unlistedTools: 'ask' },
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort('controller-workspace'),
                transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
                getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
            } as never);
            try {
                expect(open).toHaveBeenCalledWith(
                    expect.objectContaining({ cwd: '/controller/runtime', configuration: expect.objectContaining(workspacePolicy) }),
                    expect.anything(),
                );
            } finally {
                await created?.operations.resetOrDisposeRuntime();
            }
        });
    });

    it('attests the MCP catalog refusal before opening Codex for a nonempty exclusive recipe', async () => {
        const runtime = await createCodexAgentRuntime({ plugin: { id: 'happier.agent.codex', version: '0.0.0' },
            agent: { id: 'codex' }, signal: new AbortController().signal });
        const contributions = createExternalContributionFixtures('codex');
        const attestations: unknown[] = [];
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime, lease: { ...createLease('codex'), pluginId: 'happier.agent.codex' },
            backend: { ...contributions.backend, pluginId: 'happier.agent.codex', provenance: 'first_party', source: { kind: 'bundled' } },
            agent: { ...contributions.agent, pluginId: 'happier.agent.codex', provenance: 'first_party', source: { kind: 'bundled' },
                richDefinition: { ...contributions.agent.richDefinition, provenance: 'first_party' } },
            sessionCapabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            attestSessionOpen: async input => { attestations.push(input); },
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: 'codex' } }),
        });
        // Real stdio connection closure reproduces reload178's failure before native open; no internal probe is mocked.
        await expect(plan.config.createSessionRuntime({ directory: '/repo', metadata: {
            allowedTools: ['mcp__context7__resolve-library-id'], unlistedTools: 'deny',
        }, machineId: 'machine-1', session: createNativeSessionClientTestPort('codex-catalog-refusal'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {
                context7: { command: process.execPath, args: ['-e', 'process.exit(0)'] },
            }, permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({ name: 'McpServerProbeError', phase: 'connect' });
        expect(attestations).toContainEqual(expect.objectContaining({ phase: 'refused',
            request: { kind: 'create', sessionId: 'codex-catalog-refusal', cwd: '/repo' },
            failure: { phase: 'agent_runtime_open', code: 'mcp_tool_catalog_unavailable',
                failureCause: expect.objectContaining({ phase: 'client_start', failureReason: 'unclassified_provider_error',
                    providerErrorCode: SdkErrorCode.ConnectionClosed }) } }));
        expect(attestations).not.toContainEqual(expect.objectContaining({ phase: 'prepare' }));
    });

    it.each(['before-open', 'factory-open', 'outcome-unknown', 'action-outcome-unknown', 'after-commit', 'commit-ack-lost', 'typed-startup', 'typed-startup-cleanup-fails', 'startup-child-exit', 'attestation-unavailable'] as const)(
        'preserves native startup outcome for %s without exposing the native error body', async phase => {
        const agentId = 'acme-failed-construction';
        const contributions = createExternalContributionFixtures(agentId);
        const attestations: unknown[] = [];
        const cleanupFails = phase === 'typed-startup-cleanup-fails';
        const typedStartup = cleanupFails || phase === 'typed-startup';
        const disposeHostServices = vi.fn(async () => { throw new Error('injected host cleanup failure'); });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: async () => {
                if (phase === 'after-commit' || phase === 'commit-ack-lost') return { send: async () => ({ status: 'admitted' as const }),
                    watch: () => ({ dispose: () => undefined }), dispose: async () => undefined };
                if (phase === 'outcome-unknown') throw createNativeAgentSessionEffectBoundaryError('outcome_unknown_after_dispatch');
                if (phase === 'action-outcome-unknown') throw new PluginError({ code: 'action_outcome_unknown', message: 'PRIVATE_ACTION_BODY' });
                if (phase === 'startup-child-exit') throw Object.assign(new Error('PRIVATE_NATIVE_CONSTRUCTION'), {
                    failureCause: { code: 'agent_startup_transport_failed', phase: 'client_start',
                        failureReason: 'unclassified_provider_error', providerErrorCode: 1,
                        providerErrorMessage: 'Native initialization refused\napi_key=[REDACTED]' },
                });
                if (typedStartup) throw new PluginError({ code: 'agent_startup_failed',
                    message: 'PRIVATE_NATIVE_CONSTRUCTION', details: { failureCause: { code: 'agent_startup_failed',
                        phase: 'client_start', failureReason: 'unclassified_provider_error',
                        providerErrorMessage: 'PRIVATE_NATIVE_PROVIDER' } } });
                throw new Error('PRIVATE_NATIVE_CONSTRUCTION', { cause: Object.assign(new Error('PRIVATE_NATIVE_INNER'), { code: 'EACCES' }) });
            } } },
            lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
            sessionCapabilities: { open: phase === 'before-open' ? [] : ['create'], delivery: ['newTurn'], cancel: phase === 'after-commit' },
            createSessionHostServiceOwners: () => cleanupFails
                ? { ...createSessionHostServiceOwners(), dispose: disposeHostServices }
                : createSessionHostServiceOwners(),
            attestSessionOpen: async input => {
                if (phase === 'attestation-unavailable' && input.phase === 'refused') throw new Error('lost diagnostic acknowledgement');
                attestations.push(input);
                if (phase === 'commit-ack-lost' && input.phase === 'commit') {
                    throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
                }
            },
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: agentId } }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected native Session factory');
        const opened = plan.config.createSessionRuntime({ directory: '/repo', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('failed-construction'), transcriptSession: {}, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        if (cleanupFails) {
            await expect(opened).rejects.toMatchObject({ code: 'agent_startup_failed' });
            expect(disposeHostServices).toHaveBeenCalledOnce();
        } else {
            await expect(opened).rejects.toBeDefined();
        }
        if (phase === 'outcome-unknown' || phase === 'action-outcome-unknown' || phase === 'after-commit' || phase === 'commit-ack-lost' || phase === 'attestation-unavailable') {
            expect(attestations).not.toContainEqual(expect.objectContaining({ phase: 'refused' }));
            if (phase === 'after-commit' || phase === 'commit-ack-lost') expect(attestations).toContainEqual(expect.objectContaining({ phase: 'commit' }));
        } else if (phase === 'startup-child-exit') {
            expect(attestations).toContainEqual(expect.objectContaining({ phase: 'refused',
                failure: expect.objectContaining({ failureCause: expect.objectContaining({
                    code: 'agent_startup_transport_failed', phase: 'client_start', providerErrorCode: 1,
                    providerErrorMessage: expect.stringContaining('Native initialization refused'),
                }) }),
            }));
        } else {
            expect(attestations).toContainEqual(expect.objectContaining({ phase: 'refused',
                request: { kind: 'create', sessionId: 'failed-construction', cwd: '/repo' }, providerSessionId: null,
                failure: { phase: 'agent_runtime_open', code: typedStartup ? 'agent_startup_failed' : 'agent_session_error',
                    failureCause: expect.objectContaining({ ...(typedStartup ? { code: 'agent_startup_failed' } : {}),
                        phase: 'client_start', failureReason: 'unclassified_provider_error',
                        ...(typedStartup || phase === 'before-open' ? {} : { providerErrorCode: 'EACCES', actionCause: { phase: 'session.launch.client_start', errorClass: 'Error', errorCode: 'EACCES', httpStatus: null } }) }) } }));
        }
        expect(JSON.stringify(attestations)).not.toContain('PRIVATE_');
    });

    it('delegates the host compact command once to the native session with stripped instructions', async () => {
        const compact = vi.fn<NonNullable<AgentSessionRuntime['compact']>>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            compact,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-compact');
        expect(runtime.compactContext).toEqual(expect.any(Function));
        await runtime.compactContext!('/compact retain X');
        expect(compact).toHaveBeenCalledTimes(1);
        expect(compact).toHaveBeenCalledWith({
            compactionId: expect.stringMatching(/^host-compact-/u),
            trigger: 'manual',
            instructions: 'retain X',
        }, { signal: expect.any(AbortSignal) });
    });

    it('stops a running compaction, which has no turn, and reports no failure for it', async () => {
        const running = createDeferred<Awaited<ReturnType<NonNullable<AgentSessionRuntime['compact']>>>>();
        const cancel = vi.fn(async () => ({ status: 'notRunning' as const }));
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })), cancel,
            compact: vi.fn<NonNullable<AgentSessionRuntime['compact']>>(async (request, options) => {
                if (request.compactionId === 'after-stop' && !options?.signal?.aborted) return { status: 'admitted' };
                options?.signal?.addEventListener('abort', () => running.resolve({ status: 'rejected', retryable: true,
                    diagnostic: { code: 'compaction_cancelled', severity: 'warning' } }), { once: true });
                return await running.promise;
            }),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-compact-stop');
        const compacting = runtime.compactContext!('/compact');
        await runtime.cancelTurn('user');
        await expect(compacting).resolves.toBeUndefined();
        await expect(runtime.compact!({ compactionId: 'after-stop', trigger: 'manual' })).resolves.toEqual({ status: 'admitted' });
    });

    it.each(['rejected', 'unavailable', 'unsupported'] as const)('retains a %s native mode override for retry and reports failure without private provider details', async (status) => {
        await withTempDir('native-mode-override-', async (directory) => {
            vi.stubEnv('HAPPIER_LOG_LEVEL', 'info');
            const logPath = join(directory, 'runtime.log');
            const processLogger = new Logger({ logFilePath: logPath, pruneCurrentProcessLogs: false });
            const restoreLogger = bindProcessLogger(processLogger);
            const appliedModes: string[] = [];
            let accept = false;
            // This Agent port stands in for the external provider configuration API.
            const session: AgentSessionRuntime = {
                send: async () => ({ status: 'admitted' }),
                updateConfiguration: async (request) => {
                    if (!accept) return { status, diagnostic: { code: 'provider_rejected', severity: 'error', message: 'fixture-private-credential-path' } };
                    if (request.mode?.value) appliedModes.push(request.mode.value);
                    return { status: 'applied', changed: ['mode'] };
                },
                watch: () => ({ dispose: () => undefined }),
                dispose: () => undefined,
            };
            const runtime = createNativeAgentSessionOperations(session, 'native-mode-override', undefined, undefined, undefined, {
                mode: { value: 'build', updatedAtMs: 1 },
                model: { value: null, updatedAtMs: 0 },
                permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
            });
            const sync = createRuntimeOverrideSynchronizers({
                agentTargetKey: 'agent:acme.agent/native',
                session: { getMetadataSnapshot: () => createTestMetadata({
                    acpSessionModeOverrideV1: { v: 1, modeId: 'plan', updatedAt: 51 },
                }) },
                runtime: createRuntimeOverrideTarget({
                    runtime,
                    transitionModelSelection: async (selection) => ({ ok: true, status: 'already_active', activeSelection: selection }),
                }),
                isStarted: () => true,
            });
            try {
                sync.syncFromMetadata();
                await sync.flushPendingAfterStart();
                expect(appliedModes).toEqual([]);
                processLogger.flushSync();
                const log = await readFile(logPath, 'utf8').catch((error: unknown) => {
                    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
                    throw error;
                });
                expect(log).toContain('[SessionModeOverrideSync]');
                expect(log).toContain('"updatedAt":51');
                expect(log).not.toContain('fixture-private-credential-path');
                expect(log).not.toContain('"modeId"');
                accept = true;
                sync.syncFromMetadata();
                await sync.flushPendingAfterStart();
                expect(appliedModes).toEqual(['plan']);
                sync.syncFromMetadata();
                await sync.flushPendingAfterStart();
                expect(appliedModes).toEqual(['plan']);
            } finally {
                await runtime.resetOrDisposeRuntime();
                restoreLogger();
                vi.unstubAllEnvs();
            }
        });
    });

    it.each([false, true])('reads detached Role policy from the opened runtime through Goal RPC (denial: %s)', async supported => {
        const { registerSessionControlHandlers } = await import('@/rpc/handlers/sessionControls');
        const { applySessionRuntimeControls } = await import('@/api/session/sessionRuntimeControls');
        const { SessionGoalGetResponseV1Schema } = await import('@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc');
        const agentId = 'acme-role-policy-read';
        const contributions = createExternalContributionFixtures(agentId);
        // Native Agent runtime is the external boundary. Selection, host controls,
        // their installation, RPC handling and response validation are real.
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: async () => ({ send: async () => ({ status: 'admitted' }),
                watch: () => ({ dispose() {} }), dispose: async () => undefined }) } },
            lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
            sessionCapabilities: { open: ['create'], delivery: ['newTurn'], cancel: false,
                ...(supported ? { workspaceWrites: 'deny' as const } : {}) },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: agentId } }),
        });
        const client = createNativeSessionClientTestPort('role-policy-read');
        const created = await plan.config.createSessionRuntime!({ directory: '/repo', metadata: {},
            machineId: 'machine-1', session: client, transcriptSession: {}, messageBuffer: {}, mcpServers: {},
            permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false } as never);
        const controls: import('@/rpc/handlers/sessionControls').SessionRuntimeControls = {};
        applySessionRuntimeControls(controls, created.nativeRuntime ?? null);
        let readGoal: ((input: unknown) => Promise<unknown>) | undefined;
        registerSessionControlHandlers({ registerHandler(method, handler) {
            if (method === SESSION_RPC_METHODS.SESSION_GOAL_GET) readGoal = handler;
        } }, { sessionRuntimeControls: controls });
        try {
            const request = { capabilitiesOnly: true, rolePolicy: { scope: 'detached', intent: 'agent',
                runClass: 'long_lived', retentionPolicy: 'resumable', workspaceWrites: 'deny' } };
            const response = SessionGoalGetResponseV1Schema.parse(await readGoal!(request));
            expect(response.rolePolicy).toEqual(supported
                ? { status: 'enforceable', surface: 'finite_agent_session' }
                : { status: 'refused', code: 'role_policy_unenforceable', surface: 'finite_agent_session' });
            await created.operations.resetOrDisposeRuntime();
            expect(SessionGoalGetResponseV1Schema.parse(await readGoal!(request)).rolePolicy).toEqual({ status: 'undecidable' });
        } finally { await created.operations.resetOrDisposeRuntime(); }
    });

    it.each([
        { list: 'without any tool', allowedTools: [], nativeIntent: 'read-only' },
        { list: 'with a tool', allowedTools: ['Read'], nativeIntent: 'yolo' },
    ])('gives an Agent in a full-access Session $list the permission $nativeIntent, at its start and at a later change', async ({ allowedTools, nativeIntent }) => {
        const updateConfiguration = vi.fn(async () => ({ status: 'applied' as const, changed: [] }));
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: async () => ({ status: 'admitted' as const }), updateConfiguration,
            watch: () => ({ dispose: () => undefined }), dispose: async () => undefined,
        }));
        const agentId = 'acme-closed-tool-list';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } }, lease: createLease(agentId),
            backend: contributions.backend, agent: contributions.agent,
            sessionCapabilities: { open: ['create'], delivery: ['newTurn'], cancel: false, configuration: true },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: agentId } }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected native Session factory');
        const created = await plan.config.createSessionRuntime({ directory: '/repo', metadata: { allowedTools, unlistedTools: 'deny' },
            machineId: 'machine-1', session: createNativeSessionClientTestPort('closed-tool-list'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'yolo', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            expect(open.mock.calls[0]?.[0].configuration).toMatchObject({ allowedTools, permissionIntent: { value: nativeIntent } });
            await expect(created.operations.updateSessionRuntimeConfig({ permissionMode: 'yolo' })).resolves.toMatchObject({ status: 'applied' });
            expect(updateConfiguration).toHaveBeenCalledWith(expect.objectContaining({
                permissionIntent: expect.objectContaining({ value: nativeIntent }) }));
        } finally { await created.operations.resetOrDisposeRuntime(); }
    });

    it.each([false, true])('uses the authored workspace ceiling for native admission and later preparation (support: %s)', async (supported) => {
        const updateConfiguration = vi.fn(async () => ({ status: 'applied' as const, changed: [] }));
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: async () => ({ status: 'admitted' as const }), updateConfiguration,
            watch: () => ({ dispose: () => undefined }), dispose: async () => undefined,
        }));
        const agentId = 'acme-authored-workspace-policy';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } }, lease: createLease(agentId),
            backend: contributions.backend, agent: contributions.agent,
            sessionCapabilities: { open: ['create'], delivery: ['newTurn'], cancel: false, configuration: true,
                ...(supported ? { workspaceWrites: 'deny' as const } : {}) },
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/repo',
                backendTarget: { kind: 'backend', backendId: agentId } }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('Expected native Session factory');
        const admission = plan.config.createSessionRuntime({ directory: '/repo', metadata: { workspaceWrites: 'deny' },
            machineId: 'machine-1', session: createNativeSessionClientTestPort('authored-workspace-policy'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!supported) {
            await expect(admission).rejects.toMatchObject({ code: 'role_policy_unenforceable' });
            expect(open).not.toHaveBeenCalled();
            return;
        }
        const created = await admission;
        try {
            expect(open.mock.calls[0]?.[0].configuration).toMatchObject({ workspaceWrites: 'deny' });
            await expect(created.operations.updateSessionRuntimeConfig({ workspaceWrites: 'deny' }))
                .resolves.toMatchObject({ status: 'applied' });
            expect(updateConfiguration).toHaveBeenCalledWith(expect.objectContaining({ workspaceWrites: 'deny' }));
        } finally { await created.operations.resetOrDisposeRuntime(); }
    });

    it.each(['applied', 'restart_required'] as const)('preserves the native %s workspace-policy outcome through identity publication and Role admission', async outcome => {
        let nativeWorkspaceWrites: 'allow' | 'deny' | undefined;
        // The external Agent port and durable metadata port are the only boundaries.
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            updateConfiguration: async request => {
                if (outcome === 'restart_required') return { status: 'rejected', diagnostic: {
                    code: 'role_policy_restart_required', severity: 'error', message: 'Active sandbox cannot change',
                } };
                nativeWorkspaceWrites = request.workspaceWrites;
                return { status: 'applied', changed: ['workspaceWrites'] };
            },
            watch: () => ({ dispose: () => undefined }),
            dispose: () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'published-role-policy', undefined, undefined, undefined, {
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: 'read-only', updatedAtMs: 0 }, options: {},
        }, undefined, {
            context: {} as AgentSessionRuntimeContext, cwd: '/repo', connectedAccounts: [],
            capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false, configuration: true, workspaceWrites: 'deny' },
        });
        const plan = {
            kind: HOST_SESSION_RUNTIME_PLAN_KIND, agentId: 'external-workspace-policy', opts: {},
            config: { createSessionRuntime: async () => ({ operations: runtime }) },
        } as unknown as HostSessionRuntimePlan;
        const published = withHostSessionRuntimeIdentityPublication({ plan,
            identity: { runtimeDescriptor: null, runtimeCapabilities: null, runtimeFacets: null } });
        const created = await published.config.createSessionRuntime?.({} as never);
        if (!created) throw new Error('Expected published Session runtime');
        let metadata = createTestMetadata();
        const execute = createRoleActionExecutor({ sessionId: 'published-role-policy', readSessionMetadata: () => metadata,
            readSettingsOverrides: () => ({ status: 'ready', overrides: {} }),
            prepareWorkspaceWritesPolicy: createWorkspaceWritesPolicyPreparation({
                update: workspaceWrites => created.operations.updateSessionRuntimeConfig({ workspaceWrites }),
            }),
            stageSessionStateMutation: async mutation => { metadata = applyRegisteredSessionStateFieldMutationToMetadata(metadata, mutation); },
        });
        try {
            const action = execute({ actionId: 'session.role.set', input: { sessionId: 'published-role-policy',
                roleId: 'orchestrator', answersWorkerQuestions: true }, context: { authority: 'present_user', surface: 'ui' } });
            if (outcome === 'applied') {
                await expect(action).resolves.toEqual({ updated: true });
                expect(nativeWorkspaceWrites).toBe('deny');
                expect(metadata.work?.sessionRolesV1).toMatchObject({ roleId: 'orchestrator', answersWorkerQuestions: true });
            } else {
                await expect(action).rejects.toMatchObject({ code: 'role_policy_restart_required' });
                expect(metadata.work?.sessionRolesV1?.roleId).toBeUndefined();
                expect(nativeWorkspaceWrites).toBeUndefined();
            }
        } finally { await created.operations.resetOrDisposeRuntime(); }
    });

    it('refuses hands-off when a native runtime can update configuration but has not declared enforcement', async () => {
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            updateConfiguration: async () => ({ status: 'applied', changed: [] }),
            watch: () => ({ dispose: () => undefined }),
            dispose: () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'role-policy-unsupported', undefined, undefined, undefined, {
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: 'yolo', updatedAtMs: 0 }, options: {},
        });
        await expect(runtime.updateSessionRuntimeConfig({ workspaceWrites: 'deny' })).resolves.toMatchObject({
            status: 'failed', reason: 'role_policy_unenforceable',
        });
    });

    it.each([undefined, 'allow', 'deny'] as const)('reports native retirement instead of a Role refusal during %s workspace policy preparation', async (workspaceWrites) => {
        // The native Agent port is the external plugin boundary; host lifecycle
        // and the Role preparation consumer remain the production implementation.
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            updateConfiguration: async () => ({ status: 'applied', changed: [] }),
            watch: () => ({ dispose: () => undefined }),
            dispose: () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'retired-workspace-policy', undefined, undefined, undefined, {
            mode: { value: null, updatedAtMs: 0 }, model: { value: 'claude-haiku-4-5', updatedAtMs: 0 },
            permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {},
        });
        const prepare = createWorkspaceWritesPolicyPreparation({
            update: workspaceWrites => runtime.updateSessionRuntimeConfig({ workspaceWrites }),
        });
        await runtime.resetOrDisposeRuntime('runtime_recovery');
        await expect(prepare(workspaceWrites)).resolves.toMatchObject({ ok: false, errorCode: 'native_agent_runtime_ended' });
    });

    it('records the native refusal code for workspace policy preparation without logging private configuration details', async () => {
        await withTempDir('native-workspace-policy-', async (directory) => {
            vi.stubEnv('HAPPIER_LOG_LEVEL', 'info');
            const logPath = join(directory, 'runtime.log');
            const processLogger = new Logger({ logFilePath: logPath, pruneCurrentProcessLogs: false });
            const restoreLogger = bindProcessLogger(processLogger);
            // The native Agent configuration port is the external plugin boundary.
            const session: AgentSessionRuntime = {
                send: async () => ({ status: 'admitted' }),
                updateConfiguration: async () => ({ status: 'rejected', diagnostic: {
                    code: 'permission_mode_update_failed', severity: 'error', message: 'fixture-private-credential-path',
                } }),
                watch: () => ({ dispose: () => undefined }),
                dispose: () => undefined,
            };
            const runtime = createNativeAgentSessionOperations(session, 'native-workspace-policy', undefined, undefined, undefined, {
                mode: { value: null, updatedAtMs: 0 }, model: { value: 'fixture-private-model', updatedAtMs: 0 },
                permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {},
            });
            try {
                await expect(runtime.updateSessionRuntimeConfig({ workspaceWrites: 'allow' })).resolves.toMatchObject({
                    status: 'failed', diagnostic: { code: 'permission_mode_update_failed', severity: 'error',
                        message: 'fixture-private-credential-path' },
                });
                processLogger.flushSync();
                const log = await readFile(logPath, 'utf8').catch((error: unknown) => {
                    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
                    throw error;
                });
                expect(log).toContain('[NativeAgentSession] Workspace policy preparation refused');
                expect(log).toContain('"diagnosticCode":"permission_mode_update_failed"');
                expect(log).toContain('"workspaceWrites":"allow"');
                expect(log).toContain('"status":"rejected"');
                expect(log).not.toContain('fixture-private-credential-path');
                expect(log).not.toContain('fixture-private-model');
            } finally {
                await runtime.resetOrDisposeRuntime();
                restoreLogger();
                vi.unstubAllEnvs();
            }
        });
    });

    it('does not offer undeclared native configuration or manual compaction methods', async () => {
        const updateConfiguration = vi.fn<NonNullable<AgentSessionRuntime['updateConfiguration']>>(
            async () => ({ status: 'applied', changed: [] }),
        );
        const compact = vi.fn<NonNullable<AgentSessionRuntime['compact']>>(
            async () => ({ status: 'admitted' }),
        );
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            updateConfiguration,
            compact,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-undeclared-direct-methods',
            undefined,
            undefined,
            undefined,
            {
                mode: { value: null, updatedAtMs: 0 },
                model: { value: null, updatedAtMs: 0 },
                permissionIntent: { value: null, updatedAtMs: 0 },
                options: {},
            },
            undefined,
            {
                context: {} as AgentSessionRuntimeContext,
                cwd: '/repo',
                connectedAccounts: [],
                capabilities: {
                    open: ['create'],
                    delivery: ['newTurn'],
                    cancel: false,
                },
            },
        );

        expect(runtime.compactContext).toBeUndefined();
        await expect(runtime.updateSessionRuntimeConfig({ modelId: 'model-2' }))
            .resolves.toMatchObject({ status: 'unsupported' });
        expect(updateConfiguration).not.toHaveBeenCalled();
        expect(compact).not.toHaveBeenCalled();
    });

    it('does not retain a permission snapshot rejected by the real Pi configuration owner', async () => {
        const { createPiRuntimeOperations } = await import(
            '../../../../../../../packages/plugins/pi/src/agent/runtime/rpc/operations');
        const unavailable = createUnavailablePluginServices();
        const written: unknown[] = [];
        let listener: ((record: ProtocolJsonValue) => void | Promise<void>) | undefined;
        const exit = new Promise<never>(() => undefined);
        // Only the native JSON-stream process boundary is substituted; Pi and host config stay real.
        const handle: PluginProtocolClientHandle<'jsonStream'> = {
            client: {
                subscribe(next) {
                    listener = next;
                    return { dispose: () => { listener = undefined; } };
                },
                async write(record) {
                    written.push(record);
                    if (isProtocolJsonObject(record)) {
                        await listener?.({
                            type: 'response',
                            id: record.id,
                            command: record.type,
                            success: true,
                        });
                    }
                },
                async dispose() {},
            },
            process: {
                async write() {},
                async closeStdin() {},
                async waitForExit() { return (await this.wait()).termination; },
                wait: () => exit,
                onOutput: () => ({ dispose: () => undefined }),
                async dispose() {},
            },
            wait: () => exit,
            async dispose() {},
        };
        const session = await createPiRuntimeOperations({
            services: {
                ...unavailable,
                exec: {
                    ...unavailable.exec,
                    readEnvironment: () => ({}),
                    systemTools: {
                        ...unavailable.exec.systemTools,
                        resolve: async () => ({
                            executable: { kind: 'systemTool', id: 'pi-cli' },
                            executablePath: '/tmp/pi-cli',
                        }),
                    },
                    // Pi opens only JSON-stream; isolate the generic client boundary cast here.
                    clients: { spawn: async () => handle } as unknown as HostPluginServices['exec']['clients'],
                },
            },
            logger: unavailable.logger,
            cwd: '/tmp/pi-config',
            env: {},
            sessionId: 'pi-config',
            permissionMode: 'yolo',
        });
        const runtime = createNativeAgentSessionOperations(session, 'pi-config',
            undefined, undefined, undefined, {
                mode: { value: null, updatedAtMs: 0 },
                model: { value: null, updatedAtMs: 0 },
                permissionIntent: { value: 'yolo', updatedAtMs: 1 },
                options: {},
            });
        try {
            await expect(runtime.updateSessionRuntimeConfig({ permissionMode: 'read-only' }))
                .resolves.toMatchObject({ status: 'unsupported' });
            expect(written).toEqual([]);
            await expect(runtime.updateSessionRuntimeConfig({ modelId: 'openai/gpt-4o-mini' }))
                .resolves.toMatchObject({ status: 'applied', timing: 'current_window' });
            expect(written).toEqual([expect.objectContaining({
                type: 'set_model', provider: 'openai', modelId: 'gpt-4o-mini',
            })]);
        } finally {
            await runtime.resetOrDisposeRuntime();
        }
    });

    it('passes the exact host-private Provider binding through a live configuration update', async () => {
        const updateConfiguration = vi.fn<NonNullable<AgentSessionRuntime['updateConfiguration']>>(async () => ({
            status: 'applied' as const,
            changed: ['model', 'providerBinding'],
        }));
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            updateConfiguration,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-provider-transition',
            undefined,
            undefined,
            undefined,
            {
                mode: { value: null, updatedAtMs: 0 },
                model: { value: 'old-model', updatedAtMs: 1 },
                permissionIntent: { value: null, updatedAtMs: 0 },
                options: {},
            },
        );
        const providerBinding = {
            connectionId: ProviderConnectionIdSchema.parse('pc_work'),
            upstream: {
                protocol: 'openai-responses' as const,
                normalizedUrl: 'https://provider.example/v1',
                credential: 'apiKey' as const,
            },
            model: { id: 'next-model', name: 'Next model' },
            materialization: { v: 1 as const, kind: 'spawnEnv' as const },
        };

        await expect(runtime.updateSessionRuntimeConfig({
            modelId: 'next-model',
            providerBinding,
        })).resolves.toMatchObject({ status: 'applied' });

        expect(updateConfiguration).toHaveBeenCalledWith({
            mode: { value: null, updatedAtMs: 0 },
            model: { value: 'next-model', updatedAtMs: expect.any(Number), selectionSource: 'inherited' },
            permissionIntent: { value: null, updatedAtMs: 0 },
            options: {},
            providerBinding,
        });
    });

    it.each(['path', 'managed'] as const)('projects the captured %s directory fact and bounded VB4 launch into session open', async (sessionDirectoryKind) => {
        const updateConfiguration = vi.fn<NonNullable<AgentSessionRuntime['updateConfiguration']>>(async () => ({
            status: 'applied' as const,
            changed: ['mode'],
        }));
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            updateConfiguration,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const runtime: AgentRuntime = { sessions: { open } };
        const happierMcpServer: {
            command: string;
            args: string[];
            env: Record<string, string>;
        } = {
            command: 'happier-mcp',
            args: ['serve'],
            env: {},
        };
        const mcpServers = { happier: happierMcpServer };
        const agentId = 'acme-vb4-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            configuration: true,
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-vb4-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                environmentVariables: {
                    AUGMENT_SESSION_AUTH: 'host-authorized-auth',
                    KEEP_ME: 'yes',
                    HAPPIER_STACK_TOOL_TRACE: '1',
                    HAPPIER_STACK_TOOL_TRACE_DIR: '/tmp/tool-traces',
                    HAPPIER_STACK_TOOL_TRACE_FILE: '/tmp/tool-trace.jsonl',
                },
                unsetEnvironmentVariables: [
                    'DROP_ME',
                    'HAPPIER_STACK_TOOL_TRACE',
                    'HAPPIER_STACK_TOOL_TRACE_DIR',
                    'HAPPIER_STACK_TOOL_TRACE_FILE',
                ],
                permissionMode: 'acceptEdits',
                permissionModeUpdatedAt: 103,
                sessionModeId: 'default',
                sessionModeUpdatedAt: 101,
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: null,
                        modelId: 'model-vb4',
                    },
                },
                sessionConfigOptionOverrides: {
                    v: 1,
                    updatedAt: 104,
                    overrides: {
                        allowIndexing: { value: true, updatedAt: 104 },
                        layoutRetries: { value: 5, updatedAt: 104 },
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        const { metadata: startupMetadata } = createSessionMetadata({
            flavor: agentId,
            machineId: 'machine-1',
            directory: '/tmp/acme-vb4-agent',
            launchControlMetadata: captureSessionLaunchControlMetadata({
                processEnvironment: { HAPPIER_SESSION_DIRECTORY_KIND: sessionDirectoryKind },
            }),
        });
        const metadata = [
            { configId: 'effort', value: 'low', updatedAt: 180 },
            { configId: 'allowIndexing', value: false, updatedAt: 103 },
            { configId: 'layoutRetries', value: 9, updatedAt: 180 },
        ].reduce((current, intent) => applyAcpConfigOptionIntentSessionMetadata(current, { v: 1, ...intent }), startupMetadata);
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-vb4-agent',
            metadata,
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-vb4'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers,
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(open).toHaveBeenCalledWith({
            kind: 'create',
            sessionId: 'session-vb4',
            cwd: '/tmp/acme-vb4-agent',
            sessionDirectoryKind,
            launchEnvironment: {
                values: {
                    ...resolveNativeAgentLaunchEnvironment({ processEnv: process.env }).values,
                    AUGMENT_SESSION_AUTH: 'host-authorized-auth',
                    KEEP_ME: 'yes',
                },
                unset: ['DROP_ME'],
            },
            configuration: {
                mode: { value: 'default', updatedAtMs: 101 },
                model: { value: 'model-vb4', updatedAtMs: 102, selectionSource: 'explicit' },
                permissionIntent: { value: 'safe-yolo', updatedAtMs: 103 },
                options: {
                    allowIndexing: { value: true, updatedAtMs: 104 },
                    effort: { value: 'low', updatedAtMs: 180 },
                    layoutRetries: { value: 9, updatedAtMs: 180 },
                },
            },
            stateSharing: expect.any(Object),
            mcpServers: {
                happier: {
                    command: 'happier-mcp',
                    args: ['serve'],
                    env: {},
                },
            },
        }, expect.any(Object));
        const openRequest = open.mock.calls[0]?.[0];
        if (!openRequest) throw new Error('expected native session open request');
        const openedMcpServers = (openRequest as typeof openRequest & Readonly<{
            mcpServers: Readonly<Record<string, Readonly<{
                command: string;
                args?: readonly string[];
                env?: Readonly<Record<string, string>>;
            }>>>;
        }>).mcpServers;
        expect(Object.isFrozen(openedMcpServers)).toBe(true);
        expect(Object.isFrozen(openedMcpServers.happier)).toBe(true);
        expect(Object.isFrozen(openedMcpServers.happier?.args)).toBe(true);
        expect(Object.isFrozen(openedMcpServers.happier?.env)).toBe(true);
        mcpServers.happier.args.push('mutated-after-open');
        mcpServers.happier.env.MUTATED_AFTER_OPEN = 'yes';
        expect(openedMcpServers.happier).toEqual({
            command: 'happier-mcp',
            args: ['serve'],
            env: {},
        });

        const updatedAfterMs = Date.now();
        await expect(created.operations.updateSessionRuntimeConfig({ modeId: 'plan' })).resolves.toEqual({
            status: 'applied',
            timing: 'current_window',
        });
        expect(updateConfiguration).toHaveBeenCalledWith({
            mode: { value: 'plan', updatedAtMs: expect.any(Number) },
            model: { value: 'model-vb4', updatedAtMs: 102, selectionSource: 'explicit' },
            permissionIntent: { value: 'safe-yolo', updatedAtMs: 103 },
            options: {
                allowIndexing: { value: true, updatedAtMs: 104 },
                effort: { value: 'low', updatedAtMs: 180 },
                layoutRetries: { value: 9, updatedAtMs: 180 },
            },
        });
        expect(updateConfiguration.mock.calls[0]?.[0].mode.updatedAtMs).toBeGreaterThanOrEqual(updatedAfterMs);

        await created.operations.resetOrDisposeRuntime();
    });

    it('uses the host-adopted startup permission seed when the session binding has no explicit mode', async () => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const runtime: AgentRuntime = { sessions: { open } };
        const agentId = 'acme-host-startup-seed';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-host-startup-seed',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await plan.config.createSessionRuntime({
            directory: '/tmp/acme-host-startup-seed',
            metadata: {
                permissionMode: 'yolo',
                permissionModeUpdatedAt: 203,
            },
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-host-startup-seed'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'yolo',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        const openInput = open.mock.calls[0]?.[0];
        if (!openInput) throw new Error('expected native session open input');
        const configuration = openInput.configuration;
        if (!configuration) throw new Error('expected native session open configuration');
        expect(configuration.permissionIntent).toEqual({
            value: 'yolo',
            updatedAtMs: 203,
        });
    });

    it('projects the exact Provider connection and launch materialization into native session open', async () => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const runtime: AgentRuntime = { sessions: { open } };
        const agentId = 'acme-provider-bound-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const materialization = Object.freeze({
            v: 1 as const,
            kind: 'engineConfig' as const,
            engineConfig: Object.freeze({
                v: 1,
                modelProvider: 'happier_0123456789abcdef0123456789abcdef',
                config: Object.freeze({}),
            }),
        });
        const createInvocationServices =
            vi.fn(async () => createUnavailablePluginServices());
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            createInvocationServices,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-provider-bound-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                environmentVariables: {
                    [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]: 'host-only-carrier',
                    HAPPIER_CODEX_PROVIDER_API_KEY: 'scoped-provider-credential',
                },
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_work',
                        modelId: 'provider-model-exact',
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-provider-bound-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-provider-bound'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            providerBindingLaunchHandoff: { v: 1, materialization,
                sessionBindingMetadata: externalProviderBindingMetadata('pc_work', 'provider-model-exact', `backend:${agentId}`) },
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(open).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'create',
            sessionId: 'session-provider-bound',
            configuration: expect.objectContaining({
                model: { value: 'provider-model-exact', updatedAtMs: 102, selectionSource: 'explicit' },
            }),
            launchEnvironment: {
                values: { ...resolveNativeAgentLaunchEnvironment({ processEnv: process.env }).values,
                    HAPPIER_CODEX_PROVIDER_API_KEY: 'scoped-provider-credential' },
                unset: [],
            },
            providerBinding: {
                connectionId: 'pc_work',
                model: { id: 'provider-model-exact', name: 'provider-model-exact' },
                upstream: {
                    protocol: 'openai-responses',
                    normalizedUrl: 'https://provider.example/v1',
                    credential: 'none',
                },
                materialization,
            },
        }), expect.any(Object));
        expect(createInvocationServices).toHaveBeenCalledWith(expect.objectContaining({
            environment: { ...resolveNativeAgentLaunchEnvironment({ processEnv: process.env }).values,
                HAPPIER_CODEX_PROVIDER_API_KEY: 'scoped-provider-credential' },
            providerBindingActive: true,
        }));

        await created.operations.resetOrDisposeRuntime();
    });

    it('registers custody before invocation services perform public Provider start and Agent Session open', async () => {
        const agentId = 'acme-runner-bootstrap-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const events: string[] = [];
        const claimedIdentity = createLease(agentId);
        let runtimeAuthorityClaimed = false;
        const bootstrapIdentity = {
            ...claimedIdentity,
            get occurrenceId() {
                if (!runtimeAuthorityClaimed) {
                    throw new Error('Runner Agent canonical session authority has not been claimed');
                }
                return claimedIdentity.occurrenceId;
            },
            get sourceCustody() {
                if (!runtimeAuthorityClaimed) {
                    throw new Error('Runner Agent canonical session authority has not been claimed');
                }
                return claimedIdentity.sourceCustody;
            },
        };
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => {
            events.push('open');
            return {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            };
        });
        const createRuntime = vi.fn(async () => {
            events.push('create-runtime');
            return {
                sessions: { open },
            } satisfies AgentRuntime;
        });
        const createInvocationServices =
            vi.fn(async () => {
                events.push('invocation-services');
                return createUnavailablePluginServices();
            });
        const prepareManagedProviderBinding = vi.fn(async () => null);
        const exactAgentCliLaunch = {
            localAgentId: agentId,
            spec: {
                source: 'managed' as const,
                resolvedPath: '/managed/acme-runner-bootstrap-agent',
                command: '/managed/acme-runner-bootstrap-agent',
                args: [] as const,
            },
        };
        const prepareRuntimeSource = vi.fn(async (input: Readonly<{
            sessionId: string;
            signal: AbortSignal;
        }>) => {
            expect(input.sessionId).toBe('session-runner-bootstrap');
            expect(input.signal.aborted).toBe(false);
            expect(events).toEqual(['late-environment']);
            events.push('prepare-runtime-source');
            runtimeAuthorityClaimed = true;
            expect(createRuntime).not.toHaveBeenCalled();
            expect(createInvocationServices).not.toHaveBeenCalled();
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime,
            identity: bootstrapIdentity,
            backend: contributions.backend,
            agent: contributions.agent,
            prepareRuntimeSource,
            prepareManagedProviderBinding,
            managedServicesCustodyPort: {
                dispatch: vi.fn(async () => ({
                    v: 1 as const,
                    kind: 'disposed' as const,
                })),
            },
            authorizeNewTurn: vi.fn(async () => ({
                status: 'admitted' as const,
            })),
            createInvocationServices,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                agentCliLaunch: exactAgentCliLaunch,
                directory: '/tmp/acme-runner-bootstrap-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resolveLateEnvironment: async (
                    { sessionId }: Readonly<{ sessionId: string }>,
                ) => {
                    expect(sessionId).toBe('session-runner-bootstrap');
                    expect(events).toEqual([]);
                    events.push('late-environment');
                    return {
                        environmentVariables: {
                            FOREGROUND_READY: 'yes',
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [],
                    };
                },
            }),
        });
        expect(prepareRuntimeSource).not.toHaveBeenCalled();
        expect(createRuntime).not.toHaveBeenCalled();
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const session = createNativeSessionClientTestPort(
            'session-runner-bootstrap',
        );
        const registerHandler =
            session.rpcHandlerManager.registerHandler;
        session.rpcHandlerManager.registerHandler = <TRequest, TResponse>(
            method: string,
            handler: RpcHandler<TRequest, TResponse>,
        ) => {
            if (method === 'managedServices.custody.v1') {
                events.push('custody-register');
            }
            return registerHandler(method, handler);
        };
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-bootstrap-agent',
            metadata: {},
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(prepareRuntimeSource).toHaveBeenCalledOnce();
        expect(createInvocationServices).toHaveBeenCalledWith(
            expect.objectContaining({
                environment: {
                    ...resolveNativeAgentLaunchEnvironment({ processEnv: process.env }).values,
                    FOREGROUND_READY: 'yes',
                },
                agentCliLaunch: exactAgentCliLaunch,
            }),
        );
        expect(prepareManagedProviderBinding).not.toHaveBeenCalled();
        expect(createRuntime).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(events).toEqual([
            'late-environment',
            'prepare-runtime-source',
            'create-runtime',
            'custody-register',
            'invocation-services',
            'open',
        ]);
        await created.operations.resetOrDisposeRuntime();
    });

    it.each([true, false])('defers runner-managed Provider materialization until custody preparation (late environment: %s)', async (hasLateEnvironment) => {
        const agentId = 'acme-runner-late-provider-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const events: string[] = [];
        const expectedFailure = new Error(
            'fixture-managed-provider-prepare-stop',
        );
        const open = vi.fn();
        const createRuntime = vi.fn(async () => ({
            sessions: {
                open,
            },
        } satisfies AgentRuntime));
        const createInvocationServices = vi.fn(async () =>
            createUnavailablePluginServices()
        );
        const prepareManagedProviderBinding = vi.fn(async () => {
            events.push('public-provider-prepare');
            throw expectedFailure;
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime,
            identity: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            managedServicesCustodyPort: {
                dispatch: vi.fn(async () => ({
                    v: 1 as const,
                    kind: 'disposed' as const,
                })),
            },
            authorizeNewTurn: vi.fn(async () => ({
                status: 'admitted' as const,
            })),
            prepareManagedProviderBinding,
            createInvocationServices,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-runner-late-provider-agent',
                startedBy: 'daemon',
                backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_public_late',
                        modelId: 'provider-model-public-late',
                    },
                },
                ...(hasLateEnvironment ? { resolveLateEnvironment: async () => {
                    events.push('late-environment');
                    return {
                        environmentVariables: {
                            FOREGROUND_READY: 'yes',
                        },
                        unsetEnvironmentVariables: [],
                        sensitiveEnvironmentVariableNames: [],
                    };
                } } : {}),
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const session = createNativeSessionClientTestPort(
            'session-runner-late-provider',
        );
        const registerHandler = session.rpcHandlerManager.registerHandler;
        session.rpcHandlerManager.registerHandler = (method, handler) => {
            if (method === 'managedServices.custody.v1') {
                events.push('custody-register');
            }
            return registerHandler(method, handler);
        };

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-late-provider-agent',
            metadata: {},
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toBe(expectedFailure);
        expect(events).toEqual([
            ...(hasLateEnvironment ? ['late-environment'] : []),
            'custody-register',
            'public-provider-prepare',
        ]);
        expect(prepareManagedProviderBinding).toHaveBeenCalledOnce();
        expect(createInvocationServices).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });

    it.each([false, true])('keeps the public managed Provider marker and CodeBuddy cleared settings through native sessions.open (replace model: %s)', (replaceModel) => inHostedSession(async () => {
        const placeholder =
            'happier_runner_placeholder_AAAAAAAAAAAAAAAAAAAAAAAAAAA';
        const credential = 'runner-owned-secret';
        const agentId = 'acme-runner-public-provider-agent';
        let metadata = managedProviderBindingMetadata(
            'pc_public',
            'provider-model-public',
            `backend:${agentId}`,
        );
        const contributions = createExternalContributionFixtures(agentId);
        const agent = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    providerRequirements: {
                        acceptsProtocols: ['openai-responses'],
                        required: {},
                        credentialSupport: {
                            supportsNoAuth: true,
                            apiKeyTransports: [],
                        },
                        authIsolation: {
                            suppressConnectedServiceIds: [],
                            ownedEnvKeys: [],
                        },
                        materialization: 'spawnEnv',
                        applyPolicy: 'restart_session',
                        supportsFreeformModelIds: true,
                    } satisfies AgentProviderRequirementsV1,
                },
            },
        } satisfies ResolvedAgentContribution;
        const events: string[] = [];
        const transformAgentChildLaunchEnvironment = vi.fn(
            (environment: Readonly<Record<string, string>>) =>
                Object.freeze({
                    ...environment,
                    HAPPIER_PROVIDER_KEY:
                        environment.HAPPIER_PROVIDER_KEY === placeholder
                            ? credential
                            : environment.HAPPIER_PROVIDER_KEY,
                }),
        );
        const cleanup = vi.fn();
        const transport = {
            id: 'runtime-bearer', protocols: ['openai-responses'], uses: ['runtime'],
            destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' },
        } as const;
        const codebuddyMaterialization = CODEBUDDY_PROVIDER_BINDING_ADAPTER_V1.materialize({
            v: 1,
            prepared: CODEBUDDY_PROVIDER_BINDING_ADAPTER_V1.prepare(),
            binding: {
                v: 1, agentTargetKey: 'agent:happier.agent.codebuddy/codebuddy',
                selection: { connectionId: 'pc_public', model: { id: 'provider-model-public', name: 'Provider model' } },
                contributionKey: 'acme.providers/gateway',
                endpoint: { endpointTemplateId: 'responses', normalizedUrl: 'https://gateway.example/v1',
                    protocol: 'openai-responses', publicHeaders: {} },
                runtimeCredentialTransport: transport, compatibilityFingerprint: 'pcf1:codebuddy-fixture',
            },
            credential: { kind: 'apiKey', transport, value: placeholder },
        });
        const prepareManagedProviderBinding = vi.fn(async () => {
            events.push('public-provider-prepare');
            return Object.freeze({
                handoff: Object.freeze({
                    v: 1 as const,
                    materialization: Object.freeze({
                        v: 1 as const,
                        kind: 'spawnEnv' as const,
                    }),
                    sessionBindingMetadata: metadata,
                }),
                environmentOverlay: [Object.freeze({
                    name: 'HAPPIER_PROVIDER_KEY',
                    value: placeholder,
                    source: 'provider' as const,
                }), ...codebuddyMaterialization.env],
                // The runner-owned credential the transformer substitutes into the Agent child.
                additionalRedactionValues: Object.freeze([credential]),
                transformAgentChildLaunchEnvironment,
                cleanup,
            });
        });
        const createInvocationServices = vi.fn(async (input) => {
            events.push('invocation-services');
            expect(input.environment.HAPPIER_PROVIDER_KEY)
                .toBe(placeholder);
            expect(JSON.stringify(input)).not.toContain(credential);
            return createUnavailablePluginServices();
        });
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(
            async (request) => {
                events.push('open');
                expect(request.launchEnvironment?.values
                    .HAPPIER_PROVIDER_KEY).toBe(placeholder);
                expect(JSON.stringify(request)).not.toContain(credential);
                // The Agent child holds the substituted credential; an echo stays out of the transcript.
                expect(redactTranscriptSecrets({ text: `key=${credential}` })).toEqual({ text: 'key=[redacted]' });
                expect(request.launchEnvironment?.values).toMatchObject({
                    CODEBUDDY_API_KEY: '',
                    // The key stands on the chosen model; this only lets CodeBuddy start.
                    CODEBUDDY_AUTH_TOKEN: 'happier',
                    CODEBUDDY_CUSTOM_HEADERS: '',
                });
                expect(redactBugReportSensitiveText(`value=${placeholder}`)).toBe(`value=${placeholder}`);
                const marker = 'start1end';
                const durable = buildDurableOutboundSessionMessagePayload({ mode: 'plain', ctx: null }, {
                    content: { role: 'agent', content: { type: 'acp', data: { type: 'message', message: `${marker} ${credential}` } } },
                    sessionId: 'session-public-managed', localId: 'fixture-local-id',
                });
                expect(durable.payload).toMatchObject({
                    t: 'plain', v: { content: { data: { message: `${marker} [redacted]` } } },
                });
                return {
                    send: vi.fn(async () => ({ status: 'admitted' as const })),
                    watch: () => ({ dispose: () => undefined }),
                    dispose: vi.fn(),
                };
            },
        );
        const createRuntime = vi.fn(async () => {
            events.push('create-runtime');
            return { sessions: { open } } satisfies AgentRuntime;
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            createRuntime,
            identity: createLease(agentId),
            backend: contributions.backend,
            agent,
            managedServicesCustodyPort: {
                dispatch: vi.fn(async () => ({
                    v: 1 as const,
                    kind: 'disposed' as const,
                })),
            },
            authorizeNewTurn: vi.fn(async () => ({
                status: 'admitted' as const,
            })),
            prepareManagedProviderBinding,
            createInvocationServices,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-runner-public-provider-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_public',
                        modelId: 'provider-model-public',
                    },
                },
                resolveLateEnvironment: async () => ({
                    environmentVariables: {},
                    unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: [],
                }),
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const session = createNativeSessionClientTestPort(
            'session-runner-public-provider',
        );
        const registerHandler = session.rpcHandlerManager.registerHandler;
        session.rpcHandlerManager.registerHandler = (method, handler) => {
            if (method === 'managedServices.custody.v1') {
                events.push('custody-register');
            }
            return registerHandler(method, handler);
        };
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-public-provider-agent',
            metadata: { providerBindingV1: metadata },
            providerBindingLaunchHandoff: { v: 1, materialization: { v: 1, kind: 'spawnEnv' },
                sessionBindingMetadata: metadata },
            machineId: 'machine-1',
            session,
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(events).toEqual([
            'create-runtime',
            'custody-register',
            'public-provider-prepare',
            'invocation-services',
            'open',
        ]);
        expect(prepareManagedProviderBinding).toHaveBeenCalledOnce();
        expect(createInvocationServices).toHaveBeenCalledOnce();
        expect(transformAgentChildLaunchEnvironment).not.toHaveBeenCalled();
        if (replaceModel) {
            const nextModelId = 'provider-model-replacement';
            metadata = managedProviderBindingMetadata('pc_public', nextModelId, `backend:${agentId}`);
            await session.updateMetadata(current => applyModelIntentSessionMetadata({
                ...current,
                providerBindingV1: managedProviderBindingMetadata('pc_public', 'provider-model-public', `backend:${agentId}`),
            }, {
                v: 1,
                updatedAt: 103,
                selection: { agentTargetKey: `backend:${agentId}`, providerConnectionId: 'pc_public', modelId: nextModelId },
            }));
            await created.operations.resetOrDisposeRuntime('runtime_recovery', { kind: 'create' });
            expect(open).toHaveBeenCalledTimes(2);
            expect(open.mock.calls[1]?.[0]).toMatchObject({
                configuration: { model: { value: nextModelId } },
                providerBinding: { model: { id: nextModelId } },
            });
            expect(prepareManagedProviderBinding).toHaveBeenCalledTimes(2);
        }
        await created.operations.resetOrDisposeRuntime();
        expect(cleanup).toHaveBeenCalledTimes(replaceModel ? 2 : 1);
    }));

    it.each(['early', 'late'] as const)('keeps an authoritative %s external Provider handoff without runner-managed custody', async (handoffPhase) => {
        const agentId = 'acme-runner-direct-provider-agent';
        const agentTargetKey = `backend:${agentId}` as const;
        const contributions = createExternalContributionFixtures(agentId);
        const metadata = externalProviderBindingMetadata(
            'pc_direct',
            'provider-model-direct',
            agentTargetKey,
        );
        const agent = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    providerRequirements:
                        metadata.runtimeBindingBasis.agentSupport,
                },
            },
        } satisfies ResolvedAgentContribution;
        const materialization = Object.freeze({
            v: 1 as const,
            kind: 'engineConfig' as const,
            engineConfig: Object.freeze({
                v: 1,
                modelProvider:
                    'happier_0123456789abcdef0123456789abcdef',
                config: Object.freeze({}),
            }),
        });
        const prepareManagedProviderBinding = vi.fn(async () => {
            throw new Error(
                'runner-managed Provider custody must not start',
            );
        });
        const createInvocationServices = vi.fn(async (input) => {
            expect(input.environment.HAPPIER_CODEX_PROVIDER_API_KEY)
                .toBe('direct-provider-credential');
            expect(input.providerBindingActive).toBe(true);
            return createUnavailablePluginServices();
        });
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(
            async (request) => {
                expect(request.launchEnvironment?.values
                    .HAPPIER_CODEX_PROVIDER_API_KEY)
                    .toBe('direct-provider-credential');
                expect(request.providerBinding).toEqual({
                    connectionId: 'pc_direct',
                    model: {
                        id: 'provider-model-direct',
                        name: 'provider-model-direct',
                    },
                    upstream: {
                        protocol: 'openai-responses',
                        normalizedUrl: 'https://provider.example/v1',
                        credential: 'none',
                    },
                    materialization,
                });
                return {
                    send: vi.fn(async () => ({
                        status: 'admitted' as const,
                    })),
                    watch: () => ({ dispose: () => undefined }),
                    dispose: vi.fn(),
                };
            },
        );
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            prepareManagedProviderBinding,
            createInvocationServices,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-runner-direct-provider-agent',
                backendTarget: {
                    kind: 'backend',
                    backendId: agentId,
                },
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey,
                        providerConnectionId: 'pc_direct',
                        modelId: 'provider-model-direct',
                    },
                },
                resolveLateEnvironment: async () => ({
                    environmentVariables: {
                        HAPPIER_CODEX_PROVIDER_API_KEY:
                            'direct-provider-credential',
                        ...(handoffPhase === 'late' ? {
                            [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]:
                                serializeProviderBindingLaunchHandoffForEnv(
                                    materialization,
                                    metadata,
                                ),
                        } : {}),
                    },
                    unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: [],
                }),
            }),
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-runner-direct-provider-agent',
            metadata: { providerBindingV1: metadata },
            ...(handoffPhase === 'early' ? {
                providerBindingLaunchHandoff: { v: 1, materialization, sessionBindingMetadata: metadata },
            } : {}),
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'session-runner-direct-provider',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(prepareManagedProviderBinding).not.toHaveBeenCalled();
        expect(createInvocationServices).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        await created.operations.resetOrDisposeRuntime();
    });

    it.each(['direct', 'brokered'] as const)('opens %s Team custody with late sensitive values and preserves Run custody', (deliveryMode) => inHostedSession(async () => {
        const agentId = 'acme-direct-run-custody';
        const contributions = createExternalContributionFixtures(agentId);
        const nativeSession: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch: () => ({ dispose: () => undefined }),
            dispose: async () => undefined,
        };
        // Runner credential preparation is an out-of-process custody boundary.
        const prepare = vi.fn<NonNullable<Parameters<typeof createNativeAgentRuntimeSessionPlan>[0]['prepareTeamCredentialProviderBinding']>>(async () => ({
            providerBinding: {
                source: { kind: 'team_resource', resourceId: 'resource-direct', resourceRevision: 3 },
                model: { id: 'team-model', name: 'Team model' },
                upstream: { protocol: 'openai-responses', normalizedUrl: 'https://provider.example/v1', credential: 'apiKey' },
                materialization: { v: 1, kind: 'spawnEnv' },
            },
            environmentOverlay: [
                { name: 'TEAM_PROVIDER_CLEARED', value: '', source: 'provider' },
                { name: 'TEAM_PROVIDER_TOKEN', value: 'team-provider-fixture-token', source: 'provider' },
                { name: 'TEAM_PROVIDER_SWITCH', value: '1', source: 'provider' },
            ], additionalRedactionValues: ['team-provider-fixture-token', 'Bearer team-provider-fixture-token', 'dummy-team-config-file-credential'], cleanup: () => undefined,
        }));
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open: async request => {
                expect(request.launchEnvironment?.values.TEAM_PROVIDER_CLEARED).toBe('');
                expect(request.launchEnvironment?.values.TEAM_PROVIDER_TOKEN).toBe('team-provider-fixture-token');
                // Team credential values the runner materialized stay out of the transcript.
                expect(redactTranscriptSecrets({ text: 'start1end team-provider-fixture-token Bearer team-provider-fixture-token dummy-team-config-file-credential' }))
                    .toEqual({ text: 'start1end [redacted] [redacted] [redacted]' });
                return nativeSession;
            } } },
            lease: createLease(agentId), backend: contributions.backend, agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            prepareTeamCredentialProviderBinding: prepare,
            sessionInput: buildPluginSessionBindingInput({
                resolveLateEnvironment: async () => ({ environmentVariables: {}, unsetEnvironmentVariables: [], sensitiveEnvironmentVariableNames: [] }),
                credentials, directory: `/tmp/${agentId}`, backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: { v: 1, updatedAt: 1, ref: { agentTargetKey: `backend:${agentId}`, providerConnectionId: null, modelId: 'team-model' } },
                teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, resourceId: 'resource-direct', expectedResourceRevision: 3, deliveryMode, teamId: 'team-1' }],
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: `/tmp/${agentId}`, metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-direct-run-custody'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            const prepareRun = created.nativeRuntime?.prepareRunTeamCredentialProviderBinding;
            if (!prepareRun) throw new Error('expected Run credential controls');
            if (deliveryMode === 'direct') {
                await expect(prepareRun({ runId: 'run-inherited', agentId, resourceId: 'resource-direct', modelId: 'team-model' }))
                    .rejects.toMatchObject({ code: 'provider_run_credential_selection_required' });
                expect(prepare.mock.calls.map(([request]) => request.consumer?.kind ?? 'session')).toEqual(['session']);
            }
            await expect(prepareRun({
                runId: 'run-own-selection', agentId, resourceId: 'resource-direct', modelId: 'team-model',
                selection: { kind: 'team_credential_provider_model', teamId: 'team-1', resourceId: 'resource-direct', expectedResourceRevision: 3, deliveryMode, agentTargetKey: `backend:${agentId}`, modelId: 'team-model' },
            })).resolves.toMatchObject({ providerBinding: { source: { resourceId: 'resource-direct' } } });
            expect(prepare.mock.calls.at(-1)?.[0]).toMatchObject({
                consumer: { kind: 'execution_run', executionRunId: 'run-own-selection' },
                executionRunSelection: { teamId: 'team-1', deliveryMode },
            });
        } finally {
            await created.operations.resetOrDisposeRuntime();
        }
    }));

    it.each([
        {
            label: 'Provider-selected model without materialization',
            providerConnectionId: 'pc_work',
            materialization: undefined,
            expectedError: 'Provider-bound native Agent session requires Provider binding materialization',
        },
        {
            label: 'native model with unexpected materialization',
            providerConnectionId: null,
            materialization: Object.freeze({
                v: 1 as const,
                kind: 'engineConfig' as const,
                engineConfig: Object.freeze({ v: 1, modelProvider: 'unused', config: Object.freeze({}) }),
            }),
            expectedError: 'Native model selection cannot include Provider binding materialization',
        },
    ] as const)('refuses $label before native Agent sessions.open', async ({
        providerConnectionId,
        materialization,
        expectedError,
    }) => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>();
        const agentId = 'acme-provider-pairing-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-provider-pairing-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                modelSelection: {
                    v: 1,
                    updatedAt: 102,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId,
                        modelId: 'pairing-model',
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-provider-pairing-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-provider-pairing'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            ...(materialization ? { providerBindingLaunchHandoff: { v: 1, materialization,
                sessionBindingMetadata: externalProviderBindingMetadata('pc_work', 'pairing-model', `backend:${agentId}`) } } : {}),
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            message: expectedError,
            failureCause: { phase: 'client_start', failureReason: 'session_configuration_invalid',
                code: materialization ? 'provider_binding_changed' : 'provider_materialization_failed' },
        });

        expect(open).not.toHaveBeenCalled();
    });

    it('uses canonical persisted Provider intent for both model and binding on attached native sessions', async () => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const runtime: AgentRuntime = { sessions: { open } };
        const agentId = 'acme-attached-provider-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const materialization = Object.freeze({
            v: 1 as const,
            kind: 'engineConfig' as const,
            engineConfig: Object.freeze({ v: 1, modelProvider: 'ollama', config: Object.freeze({}) }),
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-attached-provider-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-attached',
                modelSelection: {
                    v: 1,
                    updatedAt: 10,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_attached',
                        modelId: 'attached-provider-model',
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-attached-provider-agent',
            metadata: {
                modelSelectionIntentV1: {
                    v: 1,
                    updatedAt: 57,
                    selection: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_attached',
                        modelId: 'attached-provider-model',
                    },
                },
            },
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-attached-provider'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            providerBindingLaunchHandoff: { v: 1, materialization,
                sessionBindingMetadata: externalProviderBindingMetadata('pc_attached', 'attached-provider-model', `backend:${agentId}`) },
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(open).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'resume',
            providerSessionId: 'provider-session-attached',
            configuration: expect.objectContaining({
                model: { value: 'attached-provider-model', updatedAtMs: 57, selectionSource: 'explicit' },
            }),
            providerBinding: {
                connectionId: 'pc_attached',
                model: { id: 'attached-provider-model', name: 'attached-provider-model' },
                upstream: {
                    protocol: 'openai-responses',
                    normalizedUrl: 'https://provider.example/v1',
                    credential: 'none',
                },
                materialization,
            },
        }), expect.any(Object));

        await created.operations.resetOrDisposeRuntime();
    });

    it('refuses attached Provider intent that does not match the launch materialization selection before side effects', async () => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const createInvocationServices =
            vi.fn(async () => createUnavailablePluginServices());
        const agentId = 'acme-attached-provider-mismatch-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const materialization = Object.freeze({
            v: 1 as const,
            kind: 'engineConfig' as const,
            engineConfig: Object.freeze({ v: 1, modelProvider: 'launch-b', config: Object.freeze({}) }),
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            createInvocationServices,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-attached-provider-mismatch-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
                resume: 'provider-session-attached',
                modelSelection: {
                    v: 1,
                    updatedAt: 10,
                    ref: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_launch_b',
                        modelId: 'launch-model-b',
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-attached-provider-mismatch-agent',
            metadata: {
                modelSelectionIntentV1: {
                    v: 1,
                    updatedAt: 10,
                    selection: {
                        agentTargetKey: `backend:${agentId}`,
                        providerConnectionId: 'pc_attached_a',
                        modelId: 'attached-model-a',
                    },
                },
                providerBindingV1: externalProviderBindingMetadata(
                    'pc_attached_a',
                    'attached-model-a',
                    `backend:${agentId}`,
                ),
            },
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-attached-provider-mismatch'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            providerBindingLaunchHandoff: { v: 1, materialization,
                sessionBindingMetadata: externalProviderBindingMetadata('pc_launch_b', 'launch-model-b', `backend:${agentId}`) },
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            failureCause: { phase: 'client_start', failureReason: 'session_configuration_invalid', code: 'provider_binding_changed' },
        });

        expect(createInvocationServices).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
        expect(resolveCurrentSessionUiBinding('session-attached-provider-mismatch')).toBeNull();
    });

    it('projects session-owned hook, transcript-follow, account-usage, and MCP services with host identity and cancellation', async () => {
        const generationAbortController = new AbortController();
        const followCallerAbortController = new AbortController();
        let followedSignal: AbortSignal | undefined;
        const sessionHooks = {
            observeSessionHook: vi.fn(async () => undefined),
            startServer: vi.fn(async () => ({
                port: 4312,
                stop: () => undefined,
                dispose: async () => undefined,
            })),
            resolveForwarderAssets: vi.fn(async () => ({
                nodeExecutable: '/runtime/node',
                sessionForwarderScript: '/runtime/session-forwarder.cjs',
                permissionForwarderScript: '/runtime/permission-forwarder.cjs',
            })),
            createPluginDir: vi.fn(async () => '/tmp/plugin-dir'),
            disposePluginDir: vi.fn(async () => undefined),
            publishProviderTranscript: vi.fn(async () => undefined),
        };
        const fileFollow = {
            follow: vi.fn(async (input: Readonly<{ signal?: AbortSignal }>) => {
                followedSignal = input.signal;
                return {
                    id: 'follow-1',
                    drainNow: async () => undefined,
                    close: async () => undefined,
                };
            }),
        };
        const accountUsage = {
            resolveSourceContext: vi.fn(async () => null),
            recordSnapshot: vi.fn(async () => ({ status: 'recorded' as const })),
            adoptProvisionalRecord: vi.fn(async () => ({
                status: 'adopted' as const,
            })),
        };
        const resolveForSession = vi.fn(async () => [{
            id: 'remote-tools',
            name: 'Remote tools',
            title: 'Unneeded provider title',
            transport: { kind: 'http' as const, url: 'https://mcp.example.test/tools' },
            scope: { sessionId: 'session-services', directory: '/tmp/acme-session-services-agent' },
        }]);
        type ProjectedSessionServices = Readonly<{
            sessionHooks: Readonly<{
                observeSessionHook: AgentSessionHostServices['sessionHooks']['observeSessionHook'];
                startServer(request: Readonly<Record<string, unknown>>): Promise<unknown>;
                resolveForwarderAssets(): Promise<unknown>;
                createPluginDir(request: Readonly<Record<string, unknown>>): Promise<string>;
                disposePluginDir(pluginDir: string): Promise<void>;
                publishProviderTranscript(request: Readonly<Record<string, unknown>>): Promise<void>;
            }>;
            transcripts: Readonly<{
                fileFollow: Readonly<{
                    follow(input: Readonly<Record<string, unknown>>): Promise<unknown>;
                }>;
            }>;
            accountUsage: Readonly<{
                resolveSourceContext(input: Readonly<Record<string, unknown>>, options?: Readonly<{ signal?: AbortSignal }>): Promise<unknown>;
                recordSnapshot(input: Readonly<Record<string, unknown>>, options?: Readonly<{ signal?: AbortSignal }>): Promise<unknown>;
                adoptProvisionalRecord(input: Readonly<Record<string, unknown>>, options?: Readonly<{ signal?: AbortSignal }>): Promise<unknown>;
            }>;
            mcp: Readonly<{
                resolveServers(options?: Readonly<{ signal?: AbortSignal }>): Promise<readonly unknown[]>;
            }>;
        }>;
        let contextSignal: AbortSignal | undefined;
        let projectedMcp: ProjectedSessionServices['mcp'] | undefined;
        let resolvedMcp: readonly unknown[] | undefined;
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    const services = (context.session as typeof context.session & Readonly<{
                        services: ProjectedSessionServices;
                    }>).services;
                    contextSignal = context.signal;
                    projectedMcp = services.mcp;
                    await services.sessionHooks.observeSessionHook({
                        providerSessionId: 'provider-session-1',
                        payload: { hook_event_name: 'SessionStart' },
                    });
                    await services.sessionHooks.startServer({});
                    await services.sessionHooks.resolveForwarderAssets();
                    await services.sessionHooks.createPluginDir({ files: [] });
                    await services.sessionHooks.disposePluginDir('/tmp/plugin-dir');
                    await services.sessionHooks.publishProviderTranscript({
                        kind: 'assistant_stop',
                        providerSessionId: 'provider-session-1',
                    });
                    await services.transcripts.fileFollow.follow({
                        path: '/tmp/transcript.jsonl',
                        startAt: 'end',
                        signal: followCallerAbortController.signal,
                        onLine: () => undefined,
                    });
                    await services.accountUsage.resolveSourceContext({ serviceId: 'anthropic' });
                    await services.accountUsage.recordSnapshot({ snapshot: { providerId: 'anthropic' } });
                    await services.accountUsage.adoptProvisionalRecord({
                        adoption: {
                            fromRecordId: 'record-1',
                            toRecordId: 'record-2',
                            stableRecordKey: {
                                providerId: 'openai-codex',
                                accountSubjectId: 'acct-1',
                                subjectKind: 'account',
                                quotaScope: 'account',
                            },
                            proof: { kind: 'provider_account_id_match' },
                            observedAtMs: 1,
                        },
                    });
                    resolvedMcp = await services.mcp.resolveServers();
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(async () => {
                            expect(contextSignal?.aborted).toBe(true);
                        }),
                    };
                }),
            },
        };
        const agentId = 'acme-session-services-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-session-services-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => ({
                ...createSessionHostServiceOwners(),
                sessionHooks,
                transcripts: { fileFollow },
                accountUsage,
                mcp: { resolveForSession },
            }),
            generationSignal: generationAbortController.signal,
        } as never);
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-session-services-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-services'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(sessionHooks.observeSessionHook).toHaveBeenCalledWith({
            providerId: agentId,
            sessionId: 'session-services',
            providerSessionId: 'provider-session-1',
            payload: { hook_event_name: 'SessionStart' },
        });
        expect(sessionHooks.startServer).toHaveBeenCalledWith(expect.objectContaining({
            providerId: agentId,
            sessionId: 'session-services',
            lifecycle: { kind: 'session', sessionId: 'session-services' },
        }));
        expect(sessionHooks.createPluginDir).toHaveBeenCalledWith(expect.objectContaining({
            providerId: agentId,
            lifecycle: { kind: 'session', sessionId: 'session-services' },
        }));
        expect(sessionHooks.publishProviderTranscript).toHaveBeenCalledWith(expect.objectContaining({
            providerId: agentId,
            sessionId: 'session-services',
            kind: 'assistant_stop',
        }));
        expect(accountUsage.recordSnapshot).toHaveBeenCalledWith(expect.objectContaining({
            sessionId: 'session-services',
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(accountUsage.adoptProvisionalRecord).toHaveBeenCalledWith(expect.objectContaining({
            sessionId: 'session-services',
            adoption: expect.objectContaining({ providerId: 'openai-codex' }),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(resolveForSession).toHaveBeenCalledWith({
            sessionId: 'session-services',
            directory: '/tmp/acme-session-services-agent',
        });
        expect(resolvedMcp).toEqual([{
            id: 'remote-tools',
            name: 'Remote tools',
            transport: { kind: 'http', url: 'https://mcp.example.test/tools' },
        }]);
        expect(followedSignal).toBeDefined();
        expect(followedSignal).not.toBe(contextSignal);
        expect(followedSignal?.aborted).toBe(false);

        const mcpCallerAbortController = new AbortController();
        mcpCallerAbortController.abort(new Error('MCP caller stopped'));
        await expect(projectedMcp?.resolveServers({ signal: mcpCallerAbortController.signal }))
            .rejects.toThrow('MCP caller stopped');
        expect(resolveForSession).toHaveBeenCalledTimes(1);

        await created.operations.resetOrDisposeRuntime();
        await expect(projectedMcp?.resolveServers()).rejects.toThrow();
        expect(resolveForSession).toHaveBeenCalledTimes(1);
        expect(contextSignal?.aborted).toBe(true);
        expect(followedSignal?.aborted).toBe(true);
    });

    it('denies bound MCP resolution after the native Agent generation retires', async () => {
        const generationAbortController = new AbortController();
        const resolveForSession = vi.fn(async () => Object.freeze([]));
        let projectedMcp: AgentSessionRuntimeContext['session']['services']['mcp'] | undefined;
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    projectedMcp = context.session.services.mcp;
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    };
                }),
            },
        };
        const agentId = 'acme-mcp-generation-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const baseOwners = createSessionHostServiceOwners();
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-mcp-generation-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => Object.freeze({
                ...baseOwners,
                mcp: Object.freeze({ resolveForSession }),
            }),
            generationSignal: generationAbortController.signal,
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-mcp-generation-agent', metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('mcp-generation-session'), transcriptSession: {}, messageBuffer: {},
            mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default',
            setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);

        generationAbortController.abort(new Error('plugin generation retired'));
        await expect(projectedMcp?.resolveServers()).rejects.toMatchObject({
            name: 'PluginError',
            code: 'plugin_generation_stale',
        });
        expect(resolveForSession).not.toHaveBeenCalled();
        await created.operations.resetOrDisposeRuntime();
    });

    it('projects the admitted external Agent tools bridge in a standalone Session runner', async () => {
        const agentId = 'acme-retained-tools-agent';
        const directory = '/tmp/acme-retained-tools-agent';
        const { backend } = createExternalContributionFixtures(agentId);
        const agent = projectManifestAgentContribution({
            admittedAgentId: agentId,
            pluginId: 'acme.agent-plugin',
            provenance: 'external',
            source: { kind: 'path' },
            definition: {
                id: 'agent',
                title: 'Retained tools Agent',
                runtime: { kind: 'custom' },
                primary: 'sessions',
                capabilities: {
                    sessions: { open: ['create'], delivery: ['newTurn'], cancel: false },
                    tools: { delivery: 'native_extension' },
                },
            },
        });
        let services: AgentSessionRuntimeContext['session']['services'] | undefined;
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: {
                    async open(_request, context) {
                        services = context.session.services;
                        return {
                            send: async () => ({ status: 'admitted' }),
                            watch: () => ({ dispose() {} }),
                            dispose() {},
                        };
                    },
                },
            },
            lease: createLease(agentId),
            backend,
            agent,
            sessionInput: buildPluginSessionBindingInput({
                credentials, directory, backendTarget: { kind: 'backend', backendId: agentId },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory, metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('retained-tools-session'),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        try {
            expect(services?.happierTools?.resolveNativeBridge).toBeTypeOf('function');
        } finally {
            await created.operations.resetOrDisposeRuntime();
        }
    });

    it.each([
        ['unsupported', false],
        ['native_mcp', false],
        ['native_extension', true],
        ['shell_bridge', true],
    ] as const)(
        'projects the public Happier tools bridge only for its declared %s delivery channel',
        (toolsDelivery, expected) => {
            const services = createNativeAgentSessionHostServices({
                owners: createSessionHostServiceOwners(),
                agentId: 'acme-tools-delivery-agent',
                sessionId: 'tools-delivery-session',
                directory: '/tmp/acme-tools-delivery-agent',
                signal: new AbortController().signal,
                isCurrent: () => true,
                session: {
                    sessionId: 'tools-delivery-session',
                    updateMetadata: async () => undefined,
                    enqueueAgentMessageCommitted: async () => undefined,
                } as never,
                publications: {
                    models: Object.freeze({}),
                    activeInput: Object.freeze({}),
                } as never,
                readToolExecutionCapability: () => null,
                toolsDelivery,
            });

            expect(services.happierTools !== undefined).toBe(expected);
        },
    );

    it('advertises title tools from the current prepared parent policy for a retained Run', async () => {
        const agentId = 'acme-tools-title-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const signal = new AbortController().signal;
        const session = createMutableApiSessionClientFixture({ sessionId: 'tools-title-parent', metadata: createTestMetadata() });
        const settings = accountSettingsParse({});
        let behavior: CodingPromptBehaviorV1 = { v: 1, sessionTitleUpdates: 'disabled', responseOptions: 'agent', sessionCompactionNudge: false,
          planStepsGuidance: true, visualSuggestions: true, sessionStatusGuidance: true, decisionRequests: true };
        const controls: Partial<SessionRuntimeControls> = {};
        const published = { readCodingPromptBehavior: () => behavior };
        applySessionRuntimeControls(controls, published);
        const readCodingPromptBehavior = () => controls.readCodingPromptBehavior?.() ?? null;
        const permissionHandler = new ProviderEnforcedPermissionHandler(session, {
            logPrefix: '[retained-tools]', getCodingPromptBehavior: readCodingPromptBehavior,
        });
        const owners = createRealNativeHostOwners({
            runtimeRegistry: null, runtimeAuthority: { runtimeCapabilities: [] },
            identity: { pluginId: 'acme.agent-plugin', agentId, occurrenceId: 'retained-tools', isCurrent: () => true },
            backend: contributions.backend, agent: contributions.agent,
            hostSession: { session, machineId: 'machine', permissionHandler, accountSettings: settings },
            sessionId: session.sessionId, directory: '/tmp/retained-tools', signal,
        });
        const publications = createNativeAgentSessionPublications({
            agentId, session: null, signal, isCurrent: () => true, supportsInFlightSteer: false,
        });
        const params = {
            owners, agentId, sessionId: session.sessionId, directory: '/tmp/retained-tools',
            signal, isCurrent: () => true, session, publications: publications.services,
            readToolExecutionCapability: () => null, toolsDelivery: 'shell_bridge' as const,
            accountSettings: settings, profileId: 'task', readCodingPromptBehavior,
        };
        const services = createNativeAgentSessionHostServices(params);
        const names = async () => (await services.happierTools?.resolveNativeBridge({ systemPrompt: '' }))?.tools.map(tool => tool.name) ?? [];
        try {
            expect(await names()).not.toContain('change_title');
            settings.codingPromptBehaviorV1 = { ...settings.codingPromptBehaviorV1, sessionTitleUpdates: 'disabled' };
            behavior = { ...behavior, sessionTitleUpdates: 'ongoing' };
            expect(await names()).toContain('change_title');
            applySessionRuntimeControls(controls, null);
            expect(await names()).not.toContain('change_title');
            applySessionRuntimeControls(controls, published);
            expect(await names()).toContain('change_title');
        } finally {
            await owners.dispose();
            await publications.dispose();
        }
    });

    it('forwards only the current opaque Agent environment to the native bridge child', async () => {
        const session = createMutableApiSessionClientFixture({ sessionId: 'tools-launch-session' });
        const publications = createNativeAgentSessionPublications({ agentId: 'acme-tools-agent',
            session: null, signal: new AbortController().signal, isCurrent: () => true, supportsInFlightSteer: false });
        let environment: Readonly<Record<string, string>> = { HAPPIER_SESSION_MCP_CONTEXT_FILE: '/private/session-first.json' };
        const params = {
            owners: createSessionHostServiceOwners(), agentId: 'acme-tools-agent', sessionId: session.sessionId,
            directory: '/tmp/acme-tools-agent', signal: new AbortController().signal, isCurrent: () => true,
            session, publications: publications.services, readToolExecutionCapability: () => null,
            toolsDelivery: 'native_extension' as const, get agentEnvironment() { return environment; },
        };
        const services = createNativeAgentSessionHostServices(params);
        const first = await services.happierTools?.resolveNativeBridge({ systemPrompt: '' });
        expect(first?.launch.env).toMatchObject(environment);
        environment = { HAPPIER_SESSION_MCP_CONTEXT_FILE: '/private/session-replacement.json' };
        const replacement = await services.happierTools?.resolveNativeBridge({ systemPrompt: '' });
        expect(replacement?.launch.env).toMatchObject(environment);
        expect(replacement?.launch.env).not.toHaveProperty('HAPPIER_HOME_DIR');
    });

    it('reads external Action tools from the daemon owner for the native bridge', async () => {
        const baseOwners = createSessionHostServiceOwners();
        const readPluginToolCatalog = vi.fn(async () => Object.freeze([{
            toolId: 'acme.external/inspect',
            actionId: 'acme.external/actions/inspect',
            name: 'acme_external_inspect',
            title: 'Inspect external state',
            description: 'Inspect external state through the daemon Action owner.',
            inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false },
            toolExposure: { agent: 'direct' as const },
            surfaces: ['agent' as const],
        }]));
        const services = createNativeAgentSessionHostServices({
            owners: Object.freeze({ ...baseOwners,
                happierTools: Object.freeze({ readPluginToolCatalog }) }),
            agentId: 'acme-tools-agent', sessionId: 'embed-created-session', directory: '/tmp/acme-tools-agent',
            signal: new AbortController().signal, isCurrent: () => true,
            session: { sessionId: 'embed-created-session', updateMetadata: async () => undefined,
                enqueueAgentMessageCommitted: async () => undefined } as never,
            publications: { models: Object.freeze({}), activeInput: Object.freeze({}) } as never,
            readToolExecutionCapability: () => null, toolsDelivery: 'shell_bridge', accountSettings: {},
        });

        const bridge = await services.happierTools?.resolveNativeBridge({ systemPrompt: '' });
        expect(bridge?.tools.map((tool) => tool.name)).toContain('acme_external_inspect');
        expect(readPluginToolCatalog).toHaveBeenCalledOnce();
    });

    it('refreshes memory write exposure from the live host Session metadata', async () => {
        const actionsEnvironment = createEnvKeyScope(['HAPPIER_ACTIONS_SETTINGS_V1']);
        const session = createMutableApiSessionClientFixture({ sessionId: 'tools-memory-session',
            metadata: createTestMetadata({ work: { memoryEnabled: true } }) });
        const publications = createNativeAgentSessionPublications({ agentId: 'acme-tools-memory-agent',
            session: null, signal: new AbortController().signal, isCurrent: () => true, supportsInFlightSteer: false });
        const services = createNativeAgentSessionHostServices({
            owners: createSessionHostServiceOwners(), agentId: 'acme-tools-memory-agent',
            sessionId: session.sessionId, directory: '/tmp/acme-tools-memory-agent',
            signal: new AbortController().signal, isCurrent: () => true,
            session, publications: publications.services, readToolExecutionCapability: () => null,
            toolsDelivery: 'shell_bridge', accountSettings: accountSettingsParse({
                codingPromptBehaviorV1: { sessionTitleUpdates: 'ongoing' },
                actionsSettingsV1: { v: 1, actions: {
                    'memory.remember': { toolExposureModes: { agent: 'direct' } },
                    'memory.update': { toolExposureModes: { agent: 'direct' } },
                    'memory.forget': { toolExposureModes: { agent: 'direct' } },
                } },
            }),
        });
        const names = async () => (await services.happierTools?.resolveNativeBridge({ systemPrompt: '' }))?.tools.map(tool => tool.name) ?? [];
        try {
            actionsEnvironment.patch({ HAPPIER_ACTIONS_SETTINGS_V1: undefined });
            expect(await names()).toEqual(expect.arrayContaining(['memory_remember', 'memory_update', 'memory_forget']));
            await session.updateMetadata(metadata => ({ ...metadata, work: { ...metadata.work, memoryEnabled: false } }));
            for (const name of ['memory_remember', 'memory_update', 'memory_forget']) expect(await names()).not.toContain(name);
            expect(await names()).toContain('change_title');
            await session.updateMetadata(metadata => ({ ...metadata, work: { ...metadata.work, memoryEnabled: true } }));
            expect(await names()).toContain('memory_remember');
        } finally {
            try { await publications.dispose(); }
            finally { actionsEnvironment.restore(); }
        }
    });

    it('does not advertise feature-gated Action tools when the exact Session Home disables them', async () => {
        const baseOwners = createSessionHostServiceOwners();
        const services = createNativeAgentSessionHostServices({
            owners: Object.freeze({
                ...baseOwners,
                features: Object.freeze({
                    isEnabled: (featureId: string) => featureId !== 'sessions.conversations',
                }),
            }),
            agentId: 'acme-tools-feature-agent',
            sessionId: 'tools-feature-session',
            directory: '/tmp/acme-tools-feature-agent',
            signal: new AbortController().signal,
            isCurrent: () => true,
            session: {
                sessionId: 'tools-feature-session',
                updateMetadata: async () => undefined,
                enqueueAgentMessageCommitted: async () => undefined,
            } as never,
            publications: {
                models: Object.freeze({}),
                activeInput: Object.freeze({}),
            } as never,
            readToolExecutionCapability: () => null,
            toolsDelivery: 'shell_bridge',
            accountSettings: {
                actionsSettingsV1: {
                    v: 1,
                    actions: {
                        'discussion.list': { toolExposureModes: { agent: 'direct' } },
                        'session.board.get': { toolExposureModes: { agent: 'direct' } },
                    },
                },
            },
        });

        const bridge = await services.happierTools?.resolveNativeBridge({ systemPrompt: '' });
        const names = bridge?.tools.map((tool) => tool.name) ?? [];
        expect(names).not.toContain('discussion_list');
        expect(names).toContain('session_board_get');
    });

    it('uses Run member auth while preserving the genuine parent Session and transcript custody', async () => {
        const signal = new AbortController().signal;
        const parentId = 'genuine-parent-session';
        const parentRequests: unknown[] = [];
        const runRequests: unknown[] = [];
        const parentAuth = { services: createDaemonRuntimeAuthRefreshService({
            refreshViaDaemon: async (request) => {
                parentRequests.push(request);
                return { status: 'unavailable', reason: 'parent-member-A' };
            },
        }) };
        const parentServices = createNativeAgentSessionServices({
            permissionHandler: null,
            pluginId: 'happier.agent.codex', contributionId: 'codex', runtimeId: 'codex',
            sessionId: parentId, occurrenceId: 'parent-occurrence', isCurrent: () => true, signal,
            credentials: { token: 'synthetic-parent-token', encryption: null },
            sourceCustody: createBundledFirstPartyPluginSourceCustody('test-cli-version'),
        });
        if (!parentServices.sessions.current) throw new Error('Expected the real parent Session inventory');
        const services = { ...parentServices, sessions: { ...parentServices.sessions,
            current: { ...parentServices.sessions.current, auth: parentAuth } } };
        const transcriptSession = createNativeSessionClientTestPort(parentId);
        const sessionServices = createNativeAgentSessionHostServices({
            owners: createSessionHostServiceOwners(), agentId: 'codex', sessionId: parentId,
            directory: '/fixture', signal, isCurrent: () => true,
            session: transcriptSession as never,
            publications: { models: {}, activeInput: {} } as never,
            readToolExecutionCapability: () => null,
        });
        const request = { serviceId: 'openai-codex', refreshAttemptId: 'run-refresh-attempt',
            expectedCredentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
            selection: { kind: 'profile', profileId: 'member-B' } };
        await expect(parentAuth.services.refreshRuntimeAuth({ ...request, selection: { kind: 'profile', profileId: 'member-A' } }))
            .resolves.toEqual({ status: 'unavailable', reason: 'parent-member-A' });
        const context = composeNativeAgentSessionRuntimeContext({
            identity: { pluginId: 'happier.agent.codex', pluginVersion: '1.0.0', agentId: 'codex' },
            contributionId: 'codex', invokedAtMs: 1, sessionId: parentId, signal, services, sessionServices,
            ui: createPluginInvocationPresentation({ currentSession: null, signal, isOccurrenceCurrent: () => true }),
            protocols: createPublicAcpRuntimeProtocols({ pluginId: 'happier.agent.codex', agentId: 'codex',
                signal, isCurrent: () => true, services }),
            workState: createRunScopedWorkStateService(signal),
            refreshRuntimeAuthViaDaemon: async (input) => {
                runRequests.push(input);
                return { status: 'unavailable', reason: 'run-member-B' };
            },
        });

        await expect(context.session.services.auth!.services.refreshRuntimeAuth(request))
            .resolves.toEqual({ status: 'unavailable', reason: 'run-member-B' });
        expect(context.session.id).toBe(parentId);
        expect(context.session.services.transcripts).toBe(sessionServices.transcripts);
        expect(context.services.sessions.current!.summary).toBe(services.sessions.current.summary);
        expect(context.services.sessions.current!.auth).toBe(parentAuth);
        expect(parentRequests).toHaveLength(1);
        expect(runRequests).toEqual([expect.objectContaining({ selection: expect.objectContaining({ profileId: 'member-B' }) })]);
        await expect(services.sessions.current.auth.services.refreshRuntimeAuth(request))
            .resolves.toEqual({ status: 'unavailable', reason: 'parent-member-A' });
        expect(parentRequests).toHaveLength(2);
    });

    it('projects declared native-home reads and retires them with the Session scope', async () => {
        let current = true;
        const readFiles = vi.fn(async () => ({
            'auth.json': new TextEncoder().encode('{"account":"work"}'),
        }));
        const services = createNativeAgentSessionHostServices({
            owners: createSessionHostServiceOwners(),
            agentId: 'acme-native-home-agent',
            sessionId: 'native-home-session',
            directory: '/tmp/acme-native-home-agent',
            signal: new AbortController().signal,
            isCurrent: () => current,
            nativeHome: { readFiles },
            session: {
                sessionId: 'native-home-session',
                updateMetadata: async () => undefined,
                enqueueAgentMessageCommitted: async () => undefined,
            } as never,
            publications: {
                models: Object.freeze({}),
                activeInput: Object.freeze({}),
            } as never,
            readToolExecutionCapability: () => null,
        });

        await expect(services.nativeHome?.readFiles(['auth.json'])).resolves.toEqual({
            'auth.json': expect.any(Uint8Array),
        });
        current = false;
        await expect(services.nativeHome?.readFiles(['auth.json'])).rejects.toMatchObject({
            name: 'PluginError',
            code: 'plugin_generation_stale',
        });
        expect(readFiles).toHaveBeenCalledOnce();
    });

    it('rejects MCP resolution that settles after the exact session is no longer current', async () => {
        let current = true;
        let settleResolution!: (servers: readonly ResolvedSessionMcpServer[]) => void;
        const resolveForSession = vi.fn(() => new Promise<readonly ResolvedSessionMcpServer[]>((resolve) => {
            settleResolution = resolve;
        }));
        const services = createNativeAgentSessionHostServices({
            owners: Object.freeze({
                ...createSessionHostServiceOwners(),
                mcp: Object.freeze({ resolveForSession }),
            }),
            agentId: 'acme-currentness-agent',
            sessionId: 'currentness-session',
            directory: '/tmp/acme-currentness-agent',
            signal: new AbortController().signal,
            isCurrent: () => current,
            session: {
                sessionId: 'currentness-session',
                updateMetadata: async () => undefined,
                enqueueAgentMessageCommitted: async () => undefined,
            } as never,
            publications: {
                models: Object.freeze({}),
                activeInput: Object.freeze({}),
            } as never,
            readToolExecutionCapability: () => null,
        });

        const pending = services.mcp.resolveServers();
        await Promise.resolve();
        expect(resolveForSession).toHaveBeenCalledWith({
            sessionId: 'currentness-session',
            directory: '/tmp/acme-currentness-agent',
        });

        current = false;
        settleResolution([{
            id: 'remote-tools',
            name: 'Remote tools',
            transport: { kind: 'http', url: 'https://mcp.example.test/tools' },
            scope: {
                sessionId: 'currentness-session',
                directory: '/tmp/acme-currentness-agent',
            },
        }]);

        await expect(pending).rejects.toMatchObject({
            name: 'PluginError',
            code: 'plugin_generation_stale',
        });
    });

    it('publishes generated media once through the stable current-session service and fences stale generations', async () => {
        await withTempDir('happier-native-media-', async (sourceRoot) => {
            const readCredentials = vi.spyOn(persistence, 'readStoredCredentials')
                .mockResolvedValue(credentials);
            const capturedContext: { current: AgentSessionRuntimeContext | null } = { current: null };
            const sendAgentSessionMediaCommitted = vi.fn(async () => undefined);
            const session: AgentSessionRuntime = {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            };
            const runtime: AgentRuntime = {
                sessions: {
                    open: vi.fn(async (_request, context) => {
                        capturedContext.current = context;
                        return session;
                    }),
                },
            };
            let current = true;
            const agentId = 'acme-media-agent';
            const contributions = createExternalContributionFixtures(agentId);
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime,
                lease: { ...createLease(agentId), isCurrent: () => current },
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({
                    credentials,
                    directory: sourceRoot,
                    backendTarget: { kind: 'backend', backendId: agentId },
                }),
            });
            if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

            const created = await plan.config.createSessionRuntime({
                directory: sourceRoot,
                metadata: {},
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort('session-media'),
                transcriptSession: { sendAgentSessionMediaCommitted },
                messageBuffer: {},
                mcpServers: {},
                permissionHandler: {},
                getPermissionMode: () => 'default',
                setThinking: () => undefined,
                memoryRecallGuidanceEnabled: false,
            } as never);

            if (!capturedContext.current) throw new Error('expected an Agent session context');
            if (!capturedContext.current.services.sessions.current) throw new Error('expected the current Session handle');
            await writeFile(join(sourceRoot, 'generated.png'), 'generated');
            const source = await capturedContext.current.services.sessions.current.media.registerSourceRoot({
                rootPath: sourceRoot,
            });
            await expect(source.publishGenerated({
                localId: 'native-generated-1',
                path: join(sourceRoot, 'generated.png'),
            })).resolves.toEqual({ status: 'published' });
            expect(sendAgentSessionMediaCommitted).toHaveBeenCalledTimes(1);

            current = false;
            await expect(source.publishGenerated({
                localId: 'native-generated-stale',
                path: join(sourceRoot, 'stale.png'),
            })).rejects.toMatchObject({
                code: 'plugin_generation_retired',
            });

            current = true;
            await created.operations.resetOrDisposeRuntime();
            await expect(source.publishGenerated({
                localId: 'native-generated-disposed',
                path: join(sourceRoot, 'disposed.png'),
            })).rejects.toMatchObject({
                code: 'plugin_generation_retired',
            });
            expect(sendAgentSessionMediaCommitted).toHaveBeenCalledTimes(1);
            readCredentials.mockRestore();
        });
    });

    it('publishes only declared native work-state sources through the host merge owner', async () => {
        const capturedContext: { current: AgentSessionRuntimeContext | null } = { current: null };
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    capturedContext.current = context;
                    return session;
                }),
            },
        };
        const agentId = 'OhMyPi';
        const contributions = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            identity: {
                pluginId: 'acme.agent-plugin',
                localId: 'ohmypi',
            },
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            workStateSources: [
                                { id: 'todos', itemKinds: ['todo'] },
                                { id: 'goals', itemKinds: ['goal'] },
                            ],
                        },
                    },
                },
            },
        } as ResolvedAgentContribution;
        let metadata: Record<string, unknown> = {};
        const updateMetadata = vi.fn(async (
            updater: (current: Record<string, unknown>) => Record<string, unknown>,
        ) => {
            metadata = updater(metadata);
        });
        let current = true;
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: { ...createLease(agentId), isCurrent: () => current },
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-work-state-agent',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        await plan.config.createSessionRuntime({
            directory: '/tmp/acme-work-state-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-work-state', { updateMetadata }),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        if (!capturedContext.current) throw new Error('expected an Agent session context');
        expect(capturedContext.current.contribution).toEqual({
            id: 'ohmypi',
            qualifiedId: 'acme.agent-plugin/agents/ohmypi',
        });

        const todos = capturedContext.current.workState.publisher('todos');
        const goals = capturedContext.current.workState.publisher('goals');
        await expect(todos.publish({
            sourceSequence: 1,
            observedAtMs: 10,
            items: [{
                localId: 'todo-1',
                kind: 'todo',
                origin: 'vendor',
                status: 'active',
                title: 'Ship the host seam',
                providerRef: 'provider-todo-1',
                updatedAtMs: 10,
            }],
            primaryLocalId: 'todo-1',
        })).resolves.toMatchObject({ status: 'applied', sourceSequence: 1 });
        await expect(goals.publish({
            sourceSequence: 1,
            observedAtMs: 11,
            items: [{
                localId: 'goal-1',
                kind: 'goal',
                origin: 'vendor',
                status: 'active',
                title: 'Converge native Agents',
                updatedAtMs: 11,
            }],
            primaryLocalId: 'goal-1',
        })).resolves.toMatchObject({ status: 'applied', sourceSequence: 1 });

        const workState = metadata.sessionWorkStateV1 as Readonly<{
            items: readonly Readonly<{ id: string; kind: string; title: string; agentId?: string; vendorRef?: string }>[];
            primaryItemId: string | null;
        }>;
        expect(workState.items).toHaveLength(2);
        expect(workState.items).toEqual(expect.arrayContaining([
            expect.objectContaining({
                kind: 'todo',
                title: 'Ship the host seam',
                agentId,
                vendorRef: 'provider-todo-1',
            }),
            expect.objectContaining({ kind: 'goal', title: 'Converge native Agents', agentId }),
        ]));
        expect(workState.items.every((item) => item.id !== 'todo-1' && item.id !== 'goal-1')).toBe(true);
        expect(workState.items.find((item) => item.id === workState.primaryItemId)?.kind).toBe('todo');

        await expect(todos.publish({
            sourceSequence: 1,
            observedAtMs: 10,
            items: [{
                localId: 'todo-1',
                kind: 'todo',
                origin: 'vendor',
                status: 'active',
                title: 'Ship the host seam',
                providerRef: 'provider-todo-1',
                updatedAtMs: 10,
            }],
            primaryLocalId: 'todo-1',
        })).resolves.toMatchObject({ status: 'unchanged', sourceSequence: 1 });
        await expect(todos.publish({
            sourceSequence: 1,
            observedAtMs: 12,
            items: [],
        })).resolves.toMatchObject({ status: 'conflict' });
        await expect(todos.publish({
            sourceSequence: 0,
            observedAtMs: 9,
            items: [],
        })).resolves.toMatchObject({ status: 'ignoredStale', currentSourceSequence: 1 });
        await expect(capturedContext.current.workState.publisher('unknown').publish({
            sourceSequence: 1,
            observedAtMs: 12,
            items: [],
        })).resolves.toMatchObject({
            status: 'unavailable',
            diagnostic: { code: 'agent_work_state_source_unavailable' },
        });
        await expect(todos.publish({
            sourceSequence: 2,
            observedAtMs: 13,
            items: [{
                localId: 'wrong-kind',
                kind: 'goal',
                origin: 'vendor',
                status: 'active',
                title: 'Must reject',
                updatedAtMs: 13,
            }],
        })).resolves.toMatchObject({ status: 'conflict' });

        current = false;
        await expect(goals.publish({
            sourceSequence: 2,
            observedAtMs: 14,
            items: [],
        })).resolves.toMatchObject({
            status: 'unavailable',
            diagnostic: { code: 'agent_work_state_generation_retired' },
        });
    });

    it('opens the real Codex ACP Session only after PluginServices are ready', async () => {
        await withTempDir('happier-public-agent-acp-', async (directory) => {
            const scriptPath = writeAcpTestAgentScript({
                dir: directory,
                fileName: 'public-agent-acp.mjs',
                source: `
                    const decoder = new TextDecoder();
                    let buffer = '';
                    const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
                    process.stdin.on('data', (chunk) => {
                        buffer += decoder.decode(chunk, { stream: true });
                        const lines = buffer.split('\\n');
                        buffer = lines.pop() || '';
                        for (const line of lines) {
                            if (!line.trim()) continue;
                            const request = JSON.parse(line);
                            if (request.method === 'initialize') {
                                send({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: 1, authMethods: [] } });
                            } else if (request.method === 'session/new') {
                                send({ jsonrpc: '2.0', id: request.id, result: { sessionId: 'provider-public-acp-1' } });
                            } else if (request.id !== undefined) {
                                send({ jsonrpc: '2.0', id: request.id, result: {} });
                            }
                        }
                    });
                `,
            });
            const releaseExecutable = vi.fn();
            let composedSession: AgentSessionRuntime | null = null;
            const generationController = new AbortController();
            const launchPreparation = await createNativeAgentLaunchPreparationFixture();
            const invocationServices = createUnavailablePluginServices();
            const events: string[] = [];
            let finishPreparingServices: (() => void) | null = null;
            const servicesPrepared = new Promise<void>((resolve) => {
                finishPreparingServices = resolve;
            });
            const exec = createStablePluginExecService({
                signal: generationController.signal,
                prepareAgentNativeLaunch: launchPreparation.prepare(directory, generationController.signal),
                isOccurrenceCurrent: () => !generationController.signal.aborted,
                async resolveExecutable(executable) {
                    expect(executable).toEqual({
                        kind: 'managedDependency',
                        id: 'codex-acp',
                    });
                    return {
                        command: process.execPath,
                        args: [scriptPath],
                        release: releaseExecutable,
                    };
                },
                async resolvePath() {
                    throw new Error('path resolution was not expected');
                },
            });
            const agentId = 'codex';
            const externalContributions =
                createExternalContributionFixtures(agentId);
            const contributions = {
                backend: {
                    ...externalContributions.backend,
                    provenance: 'first_party',
                    source: { kind: 'bundled' },
                    pluginId: 'happier.agent.codex',
                },
                agent: {
                    ...externalContributions.agent,
                    provenance: 'first_party',
                    source: { kind: 'bundled' },
                    richDefinition: {
                        ...externalContributions.agent.richDefinition!,
                        definition: {
                            ...externalContributions.agent.richDefinition!.definition,
                            capabilities: {
                                ...externalContributions.agent.richDefinition!.definition.capabilities,
                                surfaces: ['terminal'],
                            },
                        },
                        provenance: 'first_party',
                    },
                    pluginId: 'happier.agent.codex',
                },
            } satisfies Readonly<{
                backend: ResolvedAgentRuntimeContribution;
                agent: ResolvedAgentContribution;
            }>;
            const lease = {
                ...createLease(agentId),
                pluginId: 'happier.agent.codex',
            } satisfies AgentRuntimeRegistrationLease;
            const plan = await createNativeAgentRuntimeSessionPlan({
                createRuntime: async ({ signal }) => {
                    events.push('create-runtime');
                    const runtime = await createCodexAgentRuntime({
                        plugin: {
                            id: 'happier.agent.codex',
                            version: '0.0.0',
                        },
                        agent: { id: agentId },
                        signal,
                    });
                    if (!runtime.sessions) {
                        throw new Error(
                            'Real Codex factory did not expose sessions',
                        );
                    }
                    const sessions = runtime.sessions;
                    return {
                        ...runtime,
                        sessions: {
                            ...sessions,
                            open: async (request, context) => {
                                events.push('open');
                                composedSession =
                                    await sessions.open(request, context);
                                return composedSession;
                            },
                        },
                    };
                },
                authorizeNewTurn: async () => ({
                    status: 'admitted' as const,
                }),
                lease,
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({
                    credentials,
                    directory,
                    backendTarget: { kind: 'backend', backendId: agentId },
                    sessionConfigOptionOverrides: {
                        v: 1,
                        updatedAt: 1,
                        overrides: {
                            codexBackendMode: {
                                value: 'acp',
                                updatedAt: 1,
                            },
                        },
                    },
                }),
                createInvocationServices: async () => {
                    events.push('prepare-services');
                    await servicesPrepared;
                    events.push('services-ready');
                    return Object.freeze({
                        ...invocationServices,
                        connectedAccounts: Object.freeze({
                            ...invocationServices.connectedAccounts,
                            getBinding: async () => null,
                            watch: (
                                _purpose: Parameters<
                                    HostPluginServices[
                                        'connectedAccounts'
                                    ]['watch']
                                >[0],
                                listener: Parameters<
                                    HostPluginServices[
                                        'connectedAccounts'
                                    ]['watch']
                                >[1],
                            ): ReturnType<
                                HostPluginServices[
                                    'connectedAccounts'
                                ]['watch']
                            > => {
                                queueMicrotask(() => {
                                    void listener({ kind: 'resync', authorityChanged: false });
                                });
                                return { dispose: () => undefined };
                            },
                        }),
                        exec,
                    });
                },
                generationSignal: generationController.signal,
            });

            if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
            const createSession =
                plan.config.createSessionRuntime({
                directory,
                metadata: {},
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort('host-session-1'),
                transcriptSession: {},
                messageBuffer: {},
                mcpServers: {},
                permissionHandler: {},
                getPermissionMode: () => 'default',
                setThinking: () => undefined,
                memoryRecallGuidanceEnabled: false,
            } as never);
            await vi.waitFor(() => {
                expect(events).toEqual(['create-runtime', 'prepare-services']);
            });
            expect(composedSession).toBeNull();
            const finishServices:
                unknown = finishPreparingServices;
            if (typeof finishServices !== 'function') {
                throw new Error(
                    'Expected PluginServices preparation release',
                );
            }
            finishServices();
            const created = await createSession;

            expect(created.terminalRemoteModeLoop).toBeUndefined();
            expect(events).toEqual([
                'create-runtime',
                'prepare-services',
                'services-ready',
                'open',
            ]);
            expect(releaseExecutable).not.toHaveBeenCalled();
            expect(composedSession).not.toBeNull();
            let timeoutId: ReturnType<typeof setTimeout> | null = null;
            try {
                generationController.abort(new Error('plugin generation retired'));
                const outcome = await Promise.race([
                    composedSession!.send({
                        inputIds: ['input-after-generation-retired'],
                        input: { text: 'must not dispatch' },
                        delivery: { kind: 'newTurn', turnId: 'turn-after-generation-retired' },
                    }),
                    new Promise<{ status: 'timed-out' }>((resolve) => {
                        timeoutId = setTimeout(() => resolve({ status: 'timed-out' }), 500);
                    }),
                ]);
                expect(outcome).toMatchObject({ status: 'unavailable' });
            } finally {
                if (timeoutId) clearTimeout(timeoutId);
                await created.operations.resetOrDisposeRuntime();
            }
            expect(releaseExecutable).toHaveBeenCalledOnce();
        });
    });

    it('opens the real Claude native Session only after PluginServices and rejects preparation failure without opening', async () => {
        const directory = '/tmp/happier-real-claude-runner';
        const events: string[] = [];
        let finishPreparingServices: (() => void) | null = null;
        const servicesPrepared = new Promise<void>((resolve) => {
            finishPreparingServices = resolve;
        });
        const invocationServices = createUnavailablePluginServices();
        const processExit = new Promise<never>(() => undefined);
        const processHandle: PluginProtocolClientHandle<'jsonStream'> = {
            client: {
                async write() {},
                subscribe() {
                    return { dispose: () => undefined };
                },
                async dispose() {},
            },
            process: {
                async write() {},
                async closeStdin() {},
                async waitForExit() { return (await this.wait()).termination; },
                wait: () => processExit,
                onOutput: () => ({ dispose: () => undefined }),
                async dispose() {},
            },
            wait: () => processExit,
            async dispose() {},
        };
        const agentId = 'claude';
        const externalContributions =
            createExternalContributionFixtures(agentId);
        const contributions = {
            backend: {
                ...externalContributions.backend,
                provenance: 'first_party',
                source: { kind: 'bundled' },
                pluginId: 'happier.agent.claude',
            },
            agent: {
                ...externalContributions.agent,
                provenance: 'first_party',
                source: { kind: 'bundled' },
                richDefinition: {
                    ...externalContributions.agent.richDefinition!,
                    provenance: 'first_party',
                },
                pluginId: 'happier.agent.claude',
            },
        } satisfies Readonly<{
            backend: ResolvedAgentRuntimeContribution;
            agent: ResolvedAgentContribution;
        }>;
        const lease = {
            ...createLease(agentId),
            pluginId: 'happier.agent.claude',
        } satisfies AgentRuntimeRegistrationLease;
        const createRuntime = vi.fn(async ({ signal }: Readonly<{
            signal: AbortSignal;
        }>) => {
            events.push('create-runtime');
            const runtime = await createClaudeAgentRuntime({
                plugin: {
                    id: 'happier.agent.claude',
                    version: '0.0.0',
                },
                agent: { id: agentId },
                signal,
            });
            if (!runtime.sessions) {
                throw new Error(
                    'Real Claude factory did not expose sessions',
                );
            }
            const sessions = runtime.sessions;
            return {
                ...runtime,
                sessions: {
                    ...sessions,
                    open: async (
                        request: Parameters<
                            NonNullable<AgentRuntime['sessions']>['open']
                        >[0],
                        context: Parameters<
                            NonNullable<AgentRuntime['sessions']>['open']
                        >[1],
                    ) => {
                        events.push('open');
                        return await sessions.open(request, context);
                    },
                },
            };
        });
        const buildPlan = async (
            createInvocationServices:
                Parameters<
                    typeof createNativeAgentRuntimeSessionPlan
                >[0]['createInvocationServices'],
        ) => await createNativeAgentRuntimeSessionPlan({
            createRuntime,
            authorizeNewTurn: async () => ({
                status: 'admitted' as const,
            }),
            lease,
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory,
                backendTarget: {
                    kind: 'backend',
                    backendId: agentId,
                },
            }),
            ...(createInvocationServices
                ? { createInvocationServices }
                : {}),
        });
        const plan = await buildPlan(async () => {
            events.push('prepare-services');
            await servicesPrepared;
            events.push('services-ready');
            return Object.freeze({
                ...invocationServices,
                settings: createClaudeSettingsFixture(lease.retirementSignal, () => ({})),
                logger: createPluginInvocationLogger({
                    seed: { plugin: { id: lease.pluginId, version: '0.0.0' }, contribution: { id: agentId, qualifiedId: `${lease.pluginId}/agents/${agentId}` },
                        occurrenceId: 'claude-service-preparation', correlationId: 'host-session-claude', surface: 'agent', signal: lease.retirementSignal,
                        isOccurrenceCurrent: () => !lease.retirementSignal.aborted },
                    sink: { write(record) { logger.infoFile('Claude service preparation fixture diagnostic', record); } },
                }),
                connectedAccounts: Object.freeze({
                    ...invocationServices.connectedAccounts,
                    getBinding: async () => null,
                    watch: (
                        _purpose: Parameters<
                            HostPluginServices[
                                'connectedAccounts'
                            ]['watch']
                        >[0],
                        listener: Parameters<
                            HostPluginServices[
                                'connectedAccounts'
                            ]['watch']
                        >[1],
                    ): ReturnType<
                        HostPluginServices[
                            'connectedAccounts'
                        ]['watch']
                    > => {
                        queueMicrotask(() => {
                            void listener({ kind: 'resync', authorityChanged: false });
                        });
                        return { dispose: () => undefined };
                    },
                }),
                exec: Object.freeze({
                    ...invocationServices.exec,
                    readEnvironment: () => ({}),
                    systemTools: Object.freeze({
                        resolve: async () => Object.freeze({
                            executable: Object.freeze({
                                kind: 'systemTool' as const,
                                id: 'claude-cli',
                            }),
                            executablePath: '/managed/claude',
                        }),
                    }),
                    // Claude opens only JSON-stream here; keep the generic
                    // protocol-client boundary cast inside this test fixture.
                    clients: Object.freeze({
                        spawn: async () => processHandle,
                    }) as unknown as HostPluginServices['exec']['clients'],
                }),
            });
        });
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const createSession = plan.config.createSessionRuntime({
            directory,
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort(
                'host-session-claude',
            ),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        await vi.waitFor(() => {
            expect(events).toEqual(['create-runtime', 'prepare-services']);
        });
        expect(createRuntime).toHaveBeenCalledOnce();
        const finishServices: unknown = finishPreparingServices;
        if (typeof finishServices !== 'function') {
            throw new Error(
                'Expected PluginServices preparation release',
            );
        }
        finishServices();
        const created = await createSession;
        expect(events).toEqual([
            'create-runtime',
            'prepare-services',
            'services-ready',
            'open',
        ]);
        expect(created.runtimeCapabilities?.rollbackModes).toEqual([]);
        await created.operations.resetOrDisposeRuntime();

        // `vi.fn(createRuntime)` would return the first plan's own mock with its call count.
        const blockedCreateRuntime = vi.fn((...input: Parameters<typeof createRuntime>) => createRuntime(...input));
        const blockedPlan = await createNativeAgentRuntimeSessionPlan({
            createRuntime: blockedCreateRuntime,
            authorizeNewTurn: async () => ({
                status: 'admitted' as const,
            }),
            lease,
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () =>
                createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory,
                backendTarget: {
                    kind: 'backend',
                    backendId: agentId,
                },
            }),
            createInvocationServices: async () => {
                throw new Error('PluginServices preparation failed');
            },
        });
        if (!blockedPlan.config.createSessionRuntime) {
            throw new Error('expected a blocked session runtime factory');
        }
        await expect(
            blockedPlan.config.createSessionRuntime({
                directory,
                metadata: {},
                machineId: 'machine-1',
                session: createNativeSessionClientTestPort(
                    'host-session-claude-blocked',
                ),
                transcriptSession: {},
                messageBuffer: {},
                mcpServers: {},
                permissionHandler: {},
                getPermissionMode: () => 'default',
                setThinking: () => undefined,
                memoryRecallGuidanceEnabled: false,
            } as never),
        ).rejects.toThrow('PluginServices preparation failed');
        expect(blockedCreateRuntime).toHaveBeenCalledOnce();
        expect(events).toEqual([
            'create-runtime',
            'prepare-services',
            'services-ready',
            'open',
            'create-runtime',
        ]);
    });

    it('rejects resume before invoking a create-only native Agent session contribution', async () => {
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        }));
        const agentId = 'acme-create-only-agent';
        const contributions = createExternalContributionFixtures(agentId, ['create']);
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-create-only-agent',
                resume: 'provider-session-resume',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-create-only-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-create-only'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toThrow(
            `Native Agent '${agentId}' does not declare sessions.open resume support`,
        );
        expect(open).not.toHaveBeenCalled();
    });

    it('opens an adopted held Session of a create-only native Agent (the adopt contract re-enters it, no provider resume)', async () => {
        const agentId = 'acme-create-only-adopted-agent';
        const opened: number[] = [];
        for (const adopting of [false, true]) {
            const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => ({
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            }));
            const contributions = createExternalContributionFixtures(agentId, ['create']);
            const plan = await createNativeAgentRuntimeSessionPlan({
                runtime: { sessions: { open } }, lease: createLease(agentId),
                backend: contributions.backend, agent: contributions.agent,
                createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-adopted', resume: 'acp-held-1' }),
            });
            if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
            // The daemon hands the spared holder to the respawned runner through the Session environment.
            if (adopting) vi.stubEnv(SESSION_HOLDER_ADOPT_ENV_KEY, JSON.stringify({ socketPath: '/tmp/holder.sock', holderPid: 1, agentPid: 2 }));
            try {
                await plan.config.createSessionRuntime({
                    directory: '/tmp/acme-adopted', metadata: {}, machineId: 'machine-1',
                    session: createNativeSessionClientTestPort(`session-adopted-${adopting}`), transcriptSession: {}, messageBuffer: {},
                    mcpServers: {}, permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined,
                    memoryRecallGuidanceEnabled: false,
                } as never).catch(() => undefined);
            } finally { vi.unstubAllEnvs(); }
            opened.push(open.mock.calls.length);
        }
        expect(opened).toEqual([0, 1]);
    });

    it('rejects a cancellation-capable Agent when its opened runtime omits cancel', async () => {
        const agentId = 'acme-cancellation-contract-mismatch';
        const contributions = createExternalContributionFixtures(agentId);
        const sessionDispose = vi.fn(async () => undefined);
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: sessionDispose,
        }));
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            cancel: true,
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-cancellation-contract-mismatch',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-cancellation-contract-mismatch',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-cancellation-contract-mismatch'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            name: 'PluginError',
            code: 'agent_session_cancellation_contract_mismatch',
        });
        expect(sessionDispose).toHaveBeenCalledWith('runtime_recovery');
    });

    it('rejects a configuration-capable Agent when its opened runtime omits updateConfiguration', async () => {
        const agentId = 'acme-configuration-contract-mismatch';
        const contributions = createExternalContributionFixtures(agentId);
        const sessionDispose = vi.fn(async () => undefined);
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: sessionDispose,
        }));
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            configuration: true,
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-configuration-contract-mismatch',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-configuration-contract-mismatch',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-configuration-contract-mismatch'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            name: 'PluginError',
            code: 'agent_session_configuration_contract_mismatch',
        });
        expect(sessionDispose).toHaveBeenCalledWith('runtime_recovery');
    });

    it('rejects a manual-compaction-capable Agent when its opened runtime omits compact', async () => {
        const agentId = 'acme-manual-compaction-contract-mismatch';
        const contributions = createExternalContributionFixtures(agentId);
        const sessionDispose = vi.fn(async () => undefined);
        const open = vi.fn(async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: sessionDispose,
        }));
        const agent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            compaction: { events: true, manual: true },
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-manual-compaction-contract-mismatch',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');

        await expect(plan.config.createSessionRuntime({
            directory: '/tmp/acme-manual-compaction-contract-mismatch',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-manual-compaction-contract-mismatch'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never)).rejects.toMatchObject({
            name: 'PluginError',
            code: 'agent_session_manual_compaction_contract_mismatch',
        });
        expect(sessionDispose).toHaveBeenCalledWith('runtime_recovery');
    });

    it.each(['available', 'unavailable'] as const)('keeps native questions recoverable and retires approvals when the turn ends with Home %s', async (home) => {
        let capturedContext: AgentSessionRuntimeContext | null = null;
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const dispose = vi.fn(async () => undefined);
        const endedTurns: string[] = [];
        const runtime: AgentRuntime = { sessions: { open: async (_request, context) => {
            capturedContext = context;
            return {
                send: async () => ({ status: 'admitted' as const }),
                watch: (listener) => { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
                dispose,
            };
        } } };
        const contributions = createExternalContributionFixtures('acme-detached-question');
        const rpc = new ServerBoundPermissionRpcHandlerManager('session-1');
        const sessionClient = createNativeSessionClientTestPort('session-1', { rpcHandlerManager: rpc });
        let failNextStateWrite = false;
        for (const method of ['updateAgentState', 'updateAgentStateRequestSettlement'] as const) {
            const write = sessionClient[method];
            vi.spyOn(sessionClient, method).mockImplementation(async (update) => {
                if (failNextStateWrite) {
                    failNextStateWrite = false;
                    throw new Error('Home unavailable');
                }
                await write(update);
            });
        }
        const permissions = new ProviderEnforcedPermissionHandler(sessionClient as never, {
            logPrefix: '[DetachedQuestionTest]', getWorkspaceWrites: () => 'allow',
        });
        const retirement = new AbortController();
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime, lease: createLease('acme-detached-question'), backend: contributions.backend, agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({ credentials, directory: '/tmp/acme-detached-question' }),
            generationSignal: retirement.signal,
            endTurn: async (turnId) => { endedTurns.push(turnId); },
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-detached-question', metadata: {}, machineId: 'machine-1', session: sessionClient,
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: permissions,
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        if (!created.nativeRuntime || !capturedContext) throw new Error('expected native Session services');
        // Native open is an async system boundary; the captured context is assigned by it.
        const context = capturedContext as AgentSessionRuntimeContext;
        created.nativeRuntime.subscribeRuntimeEvents(() => undefined);
        await created.nativeRuntime.sendTurnPrompt('work', {
            localId: 'local-1', turnId: 'turn-1',
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
        });
        for (const listener of listeners) {
            listener({ sequence: 1, sessionId: 'session-1', emittedAtMs: 1,
                kind: 'input-accepted', inputIds: ['local-1'], delivery: { kind: 'newTurn', turnId: 'turn-1' } });
            listener({ sequence: 2, sessionId: 'session-1', emittedAtMs: 2,
                kind: 'turn-start', turnId: 'turn-1', startedBy: 'host' });
        }
        const questions = { kind: 'questions' as const, questions: [{ id: 'answer', type: 'text' as const, prompt: 'What next?', required: true }] };
        const bound = context.services.interactions.askQuestions(questions);
        let boundResult: Awaited<typeof bound> | undefined;
        void bound.then((result) => { boundResult = result; });
        const sendUserMessage = vi.fn(async () => undefined);
        const handleAsyncQuestion = registerCodexInteractions({
            // Only app-server method registration crosses this native transport boundary.
            client: { registerRequestHandler: () => undefined, registerNotificationHandler: () => undefined,
                onNativeEvent: () => () => undefined,
                onExit: () => ({ dispose() {} }) } as never,
            ui: context.services.interactions,
            getThreadId: () => 'thread-1',
            sendUserMessage,
        });
        expect(handleAsyncQuestion({ threadId: 'thread-1', turnId: 'turn-1', item: {
            id: 'async-question-1', type: 'agentMessage', delivery: 'async', text: 'What next?',
            questions: [{ title: 'What next?' }],
        } })).toBe(true);
        const requestApproval = (id: string, turnId: string) => permissions.handleToolCall(
            id, 'Edit', { file_path: 'src/alpha.txt', old_string: 'old', new_string: 'new' },
            { turnId, owner: { kind: 'plugin', pluginId: contributions.backend.pluginId }, requireExplicitApproval: true },
        );
        const readRequests = () => Object.entries((sessionClient.getAgentStateSnapshot().requests ?? {}) as Record<
            string, { tool?: string; turnId?: string; lifetime?: string }
        >);
        const oldApproval = requestApproval('old-approval', 'turn-1').catch((error: unknown) => error);
        const respond = rpc.handlers.get('permission');
        if (!respond) throw new Error('expected permission response RPC');
        try {
            await vi.waitFor(() => expect(readRequests()).toHaveLength(3));
            const oldId = 'old-approval';
            expect(readRequests().map(([id]) => id)).toContain(oldId);
            failNextStateWrite = home === 'unavailable';
            for (const listener of listeners) listener({ sequence: 3, sessionId: 'session-1', emittedAtMs: 3,
                kind: 'turn-complete', turnId: 'turn-1' });
            await vi.waitFor(() => expect(boundResult).toMatchObject({ kind: 'questions', status: 'unavailable' }));
            // The bound waiter ends with its turn, but structured questions are retained
            // independently of turn cleanup: both rows stay answerable after completion.
            // The wire owner omits the default turn lifetime; occurrence is explicit.
            await vi.waitFor(() => expect(endedTurns).toEqual(['turn-1']));
            expect(dispose).not.toHaveBeenCalled();
            expect(await oldApproval).toBeInstanceOf(PermissionRequestAbortError);
            const readQuestions = () => readRequests().filter(([id, request]) => id !== oldId && request.turnId === 'turn-1')
                .map(([, request]) => request);
            expect(readQuestions().map(request => request.lifetime).sort()).toEqual(['occurrence', undefined]);
            if (home === 'unavailable') {
                created.nativeRuntime.beginTurnLifecycle();
                await created.nativeRuntime.sendTurnPrompt('next', {
                    localId: 'local-2', turnId: 'turn-2',
                    causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
                });
                for (const listener of listeners) {
                    listener({ sequence: 4, sessionId: 'session-1', emittedAtMs: 4,
                        kind: 'input-accepted', inputIds: ['local-2'], delivery: { kind: 'newTurn', turnId: 'turn-2' } });
                    listener({ sequence: 5, sessionId: 'session-1', emittedAtMs: 5,
                        kind: 'turn-start', turnId: 'turn-2', startedBy: 'host' });
                }
                const nextApproval = requestApproval('next-approval', 'turn-2');
                void nextApproval.catch(() => undefined);
                const readNextApproval = () => readRequests().find(([, request]) => request.tool === 'Edit' && request.turnId === 'turn-2');
                await vi.waitFor(() => expect(readNextApproval()).toBeDefined());
                const nextId = readNextApproval()?.[0];
                await expect(respond({ id: oldId, turnId: 'turn-1', approved: true, decision: 'approved' }))
                    .resolves.toMatchObject({ ok: false });
                expect(readNextApproval()).toBeDefined();
                await respond({ id: nextId, turnId: 'turn-2', approved: true, decision: 'approved' });
                await expect(nextApproval).resolves.toMatchObject({ decision: 'approved' });
            }
            if (home === 'available') expect(readRequests().some(([id]) => id === oldId)).toBe(false);
            retirement.abort();
            // Session retirement ends the native-owned occurrence question; the durable one remains answerable.
            await vi.waitFor(() => expect(readQuestions()).toEqual([expect.objectContaining({ turnId: 'turn-1' })]));
            expect(readQuestions()[0]?.lifetime).toBeUndefined();
            expect(sendUserMessage).not.toHaveBeenCalled();
        } finally {
            retirement.abort();
            await permissions.abortPendingRequestsAndFlush('test cleanup');
            await created.nativeRuntime.resetOrDisposeRuntime();
        }
    });

    it('binds the public current-session UI to the live host permission owner', async () => {
        const capturedContext: { current: AgentSessionRuntimeContext | null } = { current: null };
        const nativeEventListeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                nativeEventListeners.add(listener);
                return { dispose: () => { nativeEventListeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const open = vi.fn(async (_request, context: AgentSessionRuntimeContext) => {
            capturedContext.current = context;
            return session;
        });
        const runtime: AgentRuntime = { sessions: { open } };
        const agentId = 'acme-current-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const handleToolCall = vi.fn(async () => ({ decision: 'denied' as const }));
        const cancelByPlugin = vi.fn(async () => undefined);
        const cancelByPluginTurn = vi.fn(async () => undefined);
        const turnEnds: string[] = [];
        const operationServices = createUnavailablePluginServices();
        const currentGlobalExternalSessions = Object.freeze({
            ...operationServices.sessions.external,
        });
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: contributions.agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            endTurn: async () => { await Promise.resolve(); turnEnds.push('ended'); },
            createInvocationServices: async (input) => {
                const interactions = createPluginInteractionsService({
                    currentSession: input.session.current,
                    signal: input.signal,
                    isOccurrenceCurrent: () => true,
                });
                return Object.freeze({
                    ...operationServices,
                    availability: (
                        serviceId: Parameters<HostPluginServices['availability']>[0],
                    ) => (
                        serviceId === 'sessions' || serviceId === 'interactions'
                            ? Object.freeze({ status: 'available' as const })
                            : operationServices.availability(serviceId)
                    ),
                    sessions: Object.freeze({
                        ...operationServices.sessions,
                        external: currentGlobalExternalSessions,
                    }),
                    interactions,
                });
            },
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-current-agent',
                resume: ' provider-session-resume ',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-current-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-1'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: { handleToolCall, cancelByPlugin, cancelByPluginTurn },
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        expect(cancelByPlugin).toHaveBeenCalledWith(
            'acme.agent-plugin',
            'agent_runtime_replaced',
        );
        expect(open).toHaveBeenCalledWith({
            kind: 'resume',
            sessionId: 'session-1',
            cwd: '/tmp/acme-current-agent',
            providerSessionId: ' provider-session-resume ',
            sessionDirectoryKind: 'path',
            launchEnvironment: {
                values: resolveNativeAgentLaunchEnvironment({ processEnv: process.env }).values,
                unset: [],
            },
            configuration: {
                mode: { value: null, updatedAtMs: 0 },
                model: { value: null, updatedAtMs: 0, selectionSource: 'inherited' },
                permissionIntent: { value: 'default', updatedAtMs: 0 },
                options: {},
            },
            stateSharing: expect.any(Object),
        }, expect.any(Object));
        if (!capturedContext.current) throw new Error('expected an Agent session context');
        const hostServices = readHostServices(capturedContext.current);
        expect(capturedContext.current.services.availability('sessions')).toEqual({ status: 'available' });
        expect(capturedContext.current.services.availability('interactions')).toEqual({ status: 'available' });
        expect(Reflect.ownKeys(hostServices.sessions).sort()).toEqual([
            'current', 'decodeImagePixels', 'external', 'get', 'list', 'subagents', 'watch',
        ]);
        expect(Reflect.ownKeys(hostServices.sessions.subagents).sort()).toEqual([
            'get', 'list', 'watch',
        ]);
        await expect(capturedContext.current.session.services.subagents.observe({
            observationId: 'worker-1',
            status: 'running',
        })).rejects.toMatchObject({ code: 'plugin_sessions_not_authenticated' });
        const publicExternalSessions = hostServices.sessions.external as object;
        expect(publicExternalSessions).toBe(currentGlobalExternalSessions);
        expect(Reflect.ownKeys(publicExternalSessions).sort()).toEqual([
            'attach',
            'capabilities',
            'closeList',
            'followTranscript',
            'list',
            'readTranscript',
            'takeover',
        ]);
        for (const methodName of Reflect.ownKeys(publicExternalSessions)) {
            expect(Reflect.get(publicExternalSessions, methodName)).toEqual(expect.any(Function));
        }
        expect(hostServices.sessions.current).not.toBeNull();
        expect(Reflect.get(publicExternalSessions, 'resolveFollowTarget')).toBeUndefined();
        await expect(capturedContext.current.services.interactions.confirm(
            {
                kind: 'confirmation',
                title: 'Continue?',
                message: 'Continue with the operation?',
            },
        )).resolves.toMatchObject({ kind: 'confirmation', status: 'declined' });
        expect(handleToolCall).toHaveBeenCalledOnce();
        if (!created.nativeRuntime) throw new Error('expected the native session runtime');
        created.nativeRuntime.subscribeRuntimeEvents(event => { turnEnds.push(event.kind); });
        for (const listener of nativeEventListeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'turn-start',
                turnId: 'turn-1',
                startedBy: 'provider',
            });
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'turn-failed',
                turnId: 'turn-1',
                diagnostic: { code: 'provider_failure', severity: 'error' },
            });
        }
        await vi.waitFor(() => expect(cancelByPluginTurn).toHaveBeenCalledWith(
            'acme.agent-plugin',
            'turn-1',
            'agent_turn-failed',
        ));
        // What the turn alone was given is gone before the next input can be sent.
        await vi.waitFor(() => expect(turnEnds).toEqual(['turn-start', 'ended', 'turn-failed']));
    });

    it.each(['opened', 'pre-effect-refusal', 'effect-unknown'] as const)(
        'attests a declared fork continuation with the exact source and outcome (%s)', async outcome => {
        const refusedOpen: unknown[] = [];
        let durableChildIdentity: string | null = null;
        const committedOpenIdentities: Array<string | null> = [];
        const runtimeFacts = { agentRuntimeCapabilitiesV1: { localControl: { supported: true } } };
        const publishedRuntimeFacts: unknown[] = [];
        const protectedCredentials = bindRequesterSessionCredentialScope({
            token: credentials.token,
            encryption: { type: 'dataKey', machineKey: new Uint8Array(32), publicKey: new Uint8Array(32) },
        }, {
            serverId: 'native-fork-home',
            serverHttpBaseUrl: 'https://native-fork.example.test',
            requesterSession: { sessionId: 'host-child', attribution: {
                accountId: 'fork-account', serverId: 'native-fork-home', machineId: 'machine-1', installationId: 'fork-fixture',
            } },
        });
        const deferredOpen: { complete?: () => Promise<void> } = {};
        const verify = vi.fn<AgentSessionContinuationControl['verify']>(async () => ({
            status: 'reachable' as const,
        }));
        const open = vi.fn<AgentSessionRuntimeFactory['open']>(async () => {
            if (outcome !== 'opened') throw new PluginError({
                code: 'agent_session_fork_unavailable',
                ...(outcome === 'pre-effect-refusal' ? { effectAttempted: false } : {}),
            });
            return {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch: listener => {
                    listener({ kind: 'available-commands', commands: [{ name: '/goal', description: 'Private fork command' }],
                        sessionId: 'host-child', sequence: 1, emittedAtMs: 1 });
                    return { dispose: () => undefined };
                },
                dispose: vi.fn(),
            };
        });
        const agentId = 'acme-native-fork-agent';
        const contributions = createExternalContributionFixtures(agentId);
        const forkAgent: ResolvedAgentContribution = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        ...contributions.agent.richDefinition.definition.capabilities,
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            open: ['create', 'fork'],
                            continuationVerification: {
                                intents: ['fork'],
                                requirement: 'required',
                            },
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: { sessions: { continuation: { verify }, open } },
            lease: createLease(agentId),
            backend: contributions.backend,
            agent: forkAgent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            attestSessionOpen: async ({ phase, request, providerSessionId, failure, ownerRuntimeFacts }) => {
                if (ownerRuntimeFacts) publishedRuntimeFacts.push(ownerRuntimeFacts);
                else if (phase === 'commit') committedOpenIdentities.push(durableChildIdentity);
                if (phase === 'refused') refusedOpen.push(
                    AgentRuntimeDaemonServiceSessionOpenAttestationV1Schema.parse(JSON.parse(
                        JSON.stringify({ request, providerSessionId, failure }),
                    )).failure,
                );
            },
            sessionInput: buildPluginSessionBindingInput({
                credentials: outcome === 'opened' ? protectedCredentials : credentials,
                directory: '/tmp/acme-native-fork-agent',
                nativeForkSource: {
                    sessionId: 'host-parent',
                    providerSessionId: 'provider-parent',
                    cwd: '/tmp/source-workspace',
                    target: {
                        turnId: 'host-turn-42',
                        providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 42 },
                    },
                },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const opened = plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-fork-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('host-child', { canWriteOwnerMetadata: () => false, hasOwnerMetadataAuthority: () => true }),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
            deferNativeForkOpenAttestation: (complete: () => Promise<void>) => {
                deferredOpen.complete = complete;
            },
        } as never);

        if (outcome !== 'opened') {
            await expect(opened).rejects.toBeDefined();
            expect(refusedOpen).toEqual([expect.objectContaining({ code: 'agent_session_fork_unavailable' })]);
            if (outcome === 'pre-effect-refusal') {
                expect(refusedOpen[0]).toHaveProperty('effectAttempted', false);
            } else {
                expect(refusedOpen[0]).not.toHaveProperty('effectAttempted');
            }
            expect(committedOpenIdentities).toEqual([]);
            return;
        }

        const created = await opened;
        expect(open).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'fork',
            sessionId: 'host-child',
            cwd: '/tmp/acme-native-fork-agent',
            source: {
                sessionId: 'host-parent',
                providerSessionId: 'provider-parent',
                cwd: '/tmp/source-workspace',
                target: {
                    turnId: 'host-turn-42',
                    providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 42 },
                },
            },
        }), expect.any(Object));
        expect(open).not.toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'resume' }),
            expect.anything(),
        );
        expect(verify).toHaveBeenCalledOnce();
        expect(verify.mock.calls[0]?.[0]).toEqual(open.mock.calls[0]?.[0]);
        expect(verify.mock.calls[0]?.[1]).toMatchObject({
            session: {
                providerSessionId: 'provider-parent',
            },
        });
        expect(committedOpenIdentities).toEqual([]);
        expect(created.daemonOpenIdentityPublication).toBe('descriptor');
        if (!created.publishOwnerRuntimeFacts) throw new Error('Expected protected runtime facts publisher');
        created.operations.subscribeRuntimeEvents(() => undefined);
        const publication = created.publishOwnerRuntimeFacts(runtimeFacts);
        expect(publishedRuntimeFacts).toEqual([]);
        durableChildIdentity = 'provider-child';
        await deferredOpen.complete?.();
        await publication;
        expect(committedOpenIdentities).toEqual(['provider-child']);
        expect(publishedRuntimeFacts).toEqual([{ catalog: { slashCommands: ['goal'],
            slashCommandDetails: [{ command: 'goal', description: 'Private fork command' }] } }, runtimeFacts]);
        await created.operations.resetOrDisposeRuntime();
    });

    it('keeps the private External Sessions service out of the public Agent context', async () => {
        const capturedContext: { current: AgentSessionRuntimeContext | null } = { current: null };
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime: AgentRuntime = {
            sessions: {
                open: vi.fn(async (_request, context) => {
                    capturedContext.current = context;
                    return session;
                }),
            },
        };
        const agentId = 'acme-native-follow-agent';
        const disposeFollow = vi.fn(async () => undefined);
        const executeFollow = vi.fn(async () => ({
            status: 'following' as const,
            startingCursor: 'tail-1',
            subscription: Object.freeze({ dispose: disposeFollow }),
        }));
        const base = createExternalContributionFixtures(agentId);
        const agent: ResolvedAgentContribution = {
            ...base.agent,
            definition: { ...base.agent.definition, ownedBackendIds: [agentId] },
            provenance: 'external' as const,
            richDefinition: {
                provenance: 'external' as const,
                definition: {
                    ...base.agent.richDefinition.definition,
                    surfaces: {
                        externalSession: {
                            sources: [{
                                sourceKind: 'syntheticFollowSource',
                                schema: {
                                    fields: [
                                        {
                                            name: 'kind',
                                            kind: 'literal',
                                            value: 'syntheticFollowSource',
                                        },
                                    ],
                                },
                                key: {
                                    segments: [{
                                        kind: 'literal',
                                        value: 'syntheticFollowSource',
                                    }],
                                },
                                instances: [{ kind: 'default', constants: {} }],
                            }],
                        },
                    },
                },
            },
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: { ...base.backend, provenance: 'external' },
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            executionSurfaces: {
                externalSession: {
                    validateSource: async ({ source }) => ({ ok: true, source }),
                    listCandidates: async () => ({
                        candidates: [{ remoteSessionId: 'remote-1', title: 'Remote', updatedAtMs: 1 }],
                        nextCursor: null,
                    }),
                    pageTranscript: async () => ({
                        items: [], nextCursor: null, tailCursor: null, hasMore: false, truncated: false,
                    }),
                    readAfterTranscript: async () => ({ outcome: 'already_current' }),
                },
            },
            externalSessionHostOperations: Object.freeze({
                bindSession: vi.fn(() => Object.freeze({
                    executeFollow,
                    executeProviderSessionFollow: executeFollow,
                    retire: async () => undefined,
                })),
            }),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-follow-agent',
                backendTarget: { kind: 'backend', backendId: agentId },
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-follow-agent',
            metadata: {},
            machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-1'),
            transcriptSession: {},
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: {},
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);

        if (!capturedContext.current) throw new Error('expected an Agent session context');
        const hostServices = readHostServices(capturedContext.current);
        const publicExternalSessions = hostServices.sessions.external as object;
        expect(Reflect.ownKeys(publicExternalSessions).sort()).toEqual([
            'attach',
            'capabilities',
            'closeList',
            'followTranscript',
            'list',
            'readTranscript',
            'takeover',
        ]);
        expect(Reflect.get(publicExternalSessions, 'resolveFollowTarget')).toBeUndefined();
        expect(Reflect.get(publicExternalSessions, 'followTranscript')).toEqual(expect.any(Function));
        expect(executeFollow).not.toHaveBeenCalled();
        expect(disposeFollow).not.toHaveBeenCalled();
    });

    it('exposes typed unavailability when no current-session interaction owner exists', async () => {
        const services = createNativeAgentSessionServices({
            permissionHandler: null,
            pluginId: 'acme.plugin',
            contributionId: 'acme-agent',
            runtimeId: 'acme-agent',
            sessionId: 'session-1',
            occurrenceId: 'occurrence-1',
            sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'npm' },
            isCurrent: () => true,
        });

        expect(services.availability('sessions')).toEqual(expect.objectContaining({ status: 'unavailable' }));
        expect(services.availability('interactions')).toEqual({
            status: 'unavailable',
            code: 'plugin_service_unavailable',
        });
        expect(services.sessions.current).toBeNull();

        await expect(services.interactions.requestApproval({
            kind: 'approval',
            title: 'Continue?',
            subject: { kind: 'tool', name: 'Continue', input: {} },
        })).resolves.toEqual(expect.objectContaining({
            kind: 'approval',
            status: 'unavailable',
        }));
    });

    it.each(['claude', 'unknown-other-agent'])(
        'fails closed when an external current Agent lease identity is %s',
        async (leaseAgentId) => {
            const declaredAgentId = leaseAgentId === 'claude' ? 'claude' : 'acme-current-agent';
            const contributions = createExternalContributionFixtures(declaredAgentId);
            const runtime: AgentRuntime = {
                sessions: {
                    open: async () => { throw new Error('must not open'); },
                },
            };

            await expect(createNativeAgentRuntimeSessionPlan({
                runtime,
                lease: createLease(leaseAgentId),
                backend: contributions.backend,
                agent: contributions.agent,
                createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
                sessionInput: buildPluginSessionBindingInput({ credentials }),
            })).rejects.toThrow(
                leaseAgentId === 'claude' ? /collides with a built-in Agent/i : /does not match/i,
            );
        },
    );

    it('delivers physical terminal observation through the native runtime facade', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let sequence = 0;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                listeners.add(listener);
                listener({ kind: 'runtime-activity-snapshot', sessionId: 'session-terminal-observation',
                    emittedAtMs: 1, sequence: ++sequence, state: 'active', activeCount: 1 });
                return { dispose: () => { listeners.delete(listener); } };
            },
            observeTerminalExecution(input) {
                if (input.kind !== 'provider_stopped') return;
                for (const listener of listeners) listener({ kind: 'runtime-activity-snapshot',
                    sessionId: 'session-terminal-observation', emittedAtMs: 2, sequence: ++sequence,
                    state: 'idle', activeCount: 0 });
            },
            dispose: async () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-terminal-observation');
        const events: unknown[] = [];
        const unsubscribe = runtime.subscribeRuntimeEvents(event => events.push(event));
        try {
            const observe = runtime.observeTerminalExecution;
            if (typeof observe === 'function') await observe({ kind: 'provider_stopped', plan: { argv: [] }, exitCode: 0, signal: null });
            expect(events.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 });
        } finally { unsubscribe(); await runtime.resetOrDisposeRuntime(); }
    });

    it('replays current Activity to the first runtime listener after prompt-outcome observation already started', async () => {
        // External AgentSessionRuntime boundary mirrors Claude watch: current Activity
        // replays synchronously with a fresh native sequence on every subscription.
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let sequence = 0;
        let current: 'idle' | 'active' = 'idle';
        const snapshot = (): AgentSessionRuntimeEvent => ({
            kind: 'runtime-activity-snapshot', sessionId: 'session-activity',
            emittedAtMs: 1, sequence: ++sequence, state: current,
            activeCount: current === 'active' ? 1 : 0,
        });
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                listeners.add(listener);
                listener(snapshot());
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: async () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-activity');
        runtime.setOnPromptDeliveryOutcome(() => undefined);
        current = 'active';
        for (const listener of listeners) listener(snapshot());
        const events: unknown[] = [];
        const unsubscribe = runtime.subscribeRuntimeEvents(event => events.push(event));
        try {
            expect(events).toEqual([expect.objectContaining({
                kind: 'runtime-activity-snapshot', state: 'active', activeCount: 1,
            })]);
            expect(listeners.size).toBe(1);
        } finally {
            unsubscribe();
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    it('delivers host input through the public AgentSessionRuntime contract and projects identity/events', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const disposeRuntimeScope = vi.fn(async () => undefined);
        const runtime = createNativeAgentSessionOperations(session, 'session-1', disposeRuntimeScope);
        const events: unknown[] = [];
        const unsubscribe = runtime.subscribeRuntimeEvents((event) => events.push(event));

        await expect(runtime.sendTurnPrompt(
            'hello',
            {
                localId: 'input-1',
                turnId: 'turn-1',
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'read-only',
                },
            },
        )).resolves.toBeUndefined();
        expect(send).toHaveBeenCalledWith({
            inputIds: ['input-1'],
            input: { text: 'hello' },
            delivery: { kind: 'newTurn', turnId: 'turn-1' },
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'read-only',
            },
        });

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'provider-session-id',
                providerSessionId: 'provider-session-1',
            });
        }
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'provider-session-1' });
        expect(events).toEqual([expect.objectContaining({
            kind: 'provider-session-id',
            providerSessionId: 'provider-session-1',
        })]);
        unsubscribe();
        await runtime.resetOrDisposeRuntime('session_closed');
        expect(disposeRuntimeScope).toHaveBeenCalledOnce();
    });

    it('retains a provider rekey after /clear for subsequent resume and late subscribers', async () => {
        // The plugin event stream is the external boundary; host identity admission stays real.
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose() {},
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-clear', undefined, 'before-clear');
        const events: AgentSessionRuntimeEvent[] = [];
        const unsubscribe = runtime.subscribeRuntimeEvents(event => { events.push(event); });
        try {
            publish({ kind: 'provider-session-id', sessionId: 'session-clear', sequence: 1,
                emittedAtMs: 1, providerSessionId: 'before-clear', nativeSessionLogPath: '/logs/before.jsonl' });
            publish({ kind: 'provider-session-id', sessionId: 'session-clear', sequence: 2,
                emittedAtMs: 2, providerSessionId: 'after-clear', nativeSessionLogPath: '/logs/after.jsonl' });
            expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'after-clear' });
            expect(events.at(-1)).toMatchObject({ providerSessionId: 'after-clear', nativeSessionLogPath: '/logs/after.jsonl' });
            unsubscribe();
            const replay: AgentSessionRuntimeEvent[] = [];
            const stopReplay = runtime.subscribeRuntimeEvents(event => { replay.push(event); });
            try {
                expect(replay).toContainEqual(expect.objectContaining({
                    kind: 'provider-session-id', providerSessionId: 'after-clear', nativeSessionLogPath: '/logs/after.jsonl',
                }));
            } finally { stopReplay(); }
        } finally { unsubscribe(); await runtime.resetOrDisposeRuntime('session_closed'); }
    });

    it('preserves native send refusal codes without logging private diagnostic content', async () => {
        // The native Session is the external plugin boundary; the host admission path stays real.
        const session: AgentSessionRuntime = {
            send: async () => ({
                status: 'unavailable',
                retryable: false,
                diagnostic: {
                    code: 'external_input_custody_unknown', severity: 'error',
                    message: 'private provider response', details: { privateValue: 'private native detail' },
                },
            }),
            watch: () => ({ dispose() {} }),
            dispose() {},
        };
        const fileLog = vi.spyOn(logger, 'infoFile');
        const runtime = createNativeAgentSessionOperations(session, 'session-send-refusal');
        try {
            await expect(runtime.sendTurnPrompt('private prompt', {
                localId: 'input-send-refusal', turnId: 'turn-send-refusal',
            })).rejects.toThrow("status 'unavailable'");
            const returns = fileLog.mock.calls.filter(([name, facts]) => name === '[NativeAgentSession] Turn phase'
                && (facts as { phase?: string }).phase === 'send_returned');
            expect(returns).toEqual([[expect.any(String), expect.objectContaining({
                phase: 'send_returned', sessionId: 'session-send-refusal', turnId: 'turn-send-refusal',
                localId: 'input-send-refusal', status: 'unavailable',
                diagnosticCode: 'external_input_custody_unknown', retryable: false,
            })]]);
            expect(JSON.stringify(returns)).not.toContain('private');
        } finally {
            await runtime.resetOrDisposeRuntime('session_closed');
            fileLog.mockRestore();
        }
    });

    it('times the first admitted foreground assistant text without counting reasoning or sidechains', async () => {
        // Native events are the external Agent boundary; admission/invariants remain real.
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: async () => undefined,
        };
        const fileLog = vi.spyOn(logger, 'infoFile');
        const runtime = createNativeAgentSessionOperations(session, 'session-timing');
        let sequence = 0;
        const emit = (event: AgentSessionRuntimeEvent) => {
            for (const listener of listeners) listener(event);
        };
        const text = (channel: 'assistant' | 'reasoning', value: string, sidechainId?: string) => emit({
            sequence: ++sequence, sessionId: 'session-timing', emittedAtMs: sequence,
            kind: 'message-delta', turnId: 'turn-timing', channel, text: value,
            ...(sidechainId ? { sidechainId } : {}),
        });
        try {
            await runtime.sendTurnPrompt('private prompt', { localId: 'input-timing', turnId: 'turn-timing' });
            emit({ sequence: ++sequence, sessionId: 'session-timing', emittedAtMs: sequence,
                kind: 'turn-start', turnId: 'turn-timing', startedBy: 'provider' });
            text('reasoning', 'private reasoning');
            text('assistant', 'private sidechain', 'child-timing');
            text('assistant', '');
            emit({ sequence: ++sequence, sessionId: 'foreign-session', emittedAtMs: sequence,
                kind: 'message-delta', turnId: 'turn-timing', channel: 'assistant', text: 'private foreign reply' });
            expect(fileLog.mock.calls.filter(([name, facts]) => name === '[NativeAgentSession] Turn phase'
                && (facts as { phase?: string }).phase === 'first_assistant_text')).toHaveLength(0);
            text('assistant', 'private reply');
            text('assistant', 'private continuation');
            const firstText = fileLog.mock.calls.filter(([name, facts]) => name === '[NativeAgentSession] Turn phase'
                && (facts as { phase?: string }).phase === 'first_assistant_text');
            expect(firstText).toEqual([[expect.any(String), expect.objectContaining({
                phase: 'first_assistant_text', eventKind: 'message-delta', sessionId: 'session-timing', turnId: 'turn-timing',
                durationMs: expect.any(Number),
            })]]);
            expect(JSON.stringify(firstText)).not.toContain('private');
            emit({ sequence: ++sequence, sessionId: 'session-timing', emittedAtMs: sequence,
                kind: 'turn-complete', turnId: 'turn-timing' });
            await runtime.sendTurnPrompt('private second prompt', { localId: 'input-second', turnId: 'turn-second' });
            emit({ sequence: ++sequence, sessionId: 'session-timing', emittedAtMs: sequence,
                kind: 'turn-start', turnId: 'turn-second', startedBy: 'provider' });
            emit({ sequence: ++sequence, sessionId: 'session-timing', emittedAtMs: sequence,
                kind: 'transcript-message-committed', turnId: 'turn-second', messageId: 'reply-second',
                role: 'assistant', text: 'private second reply' });
            const allFirstText = fileLog.mock.calls.filter(([name, facts]) => name === '[NativeAgentSession] Turn phase'
                && (facts as { phase?: string }).phase === 'first_assistant_text');
            expect(allFirstText).toHaveLength(2);
            expect(allFirstText[1]?.[1]).toMatchObject({ turnId: 'turn-second', localId: 'input-second',
                eventKind: 'transcript-message-committed' });
            expect(JSON.stringify(allFirstText)).not.toContain('private');
        } finally {
            await runtime.resetOrDisposeRuntime('session_closed');
            fileLog.mockRestore();
        }
    });

    it('isolates throwing runtime-event subscribers so later listeners and input custody still settle', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-listener-isolation');
        const laterListener = vi.fn();
        const deliveryOutcome = vi.fn();
        runtime.subscribeRuntimeEvents(() => {
            throw new Error('subscriber failed');
        });
        runtime.subscribeRuntimeEvents(laterListener);
        runtime.setOnPromptDeliveryOutcome(deliveryOutcome);

        await runtime.sendTurnPrompt('hello', {
            localId: 'input-listener-isolation',
            turnId: 'turn-listener-isolation',
        });
        expect(() => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-listener-isolation',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: ['input-listener-isolation'],
                    delivery: { kind: 'newTurn', turnId: 'turn-listener-isolation' },
                });
            }
        }).not.toThrow();

        expect(laterListener).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'input-accepted',
            inputIds: ['input-listener-isolation'],
        }));
        expect(deliveryOutcome).toHaveBeenCalledWith(expect.objectContaining({
            type: 'input-accepted',
            localId: 'input-listener-isolation',
        }));
    });

    it('restores only the originating admitted tool witness for a delayed provider continuation', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let readWitness: () => NativeAgentNewTurnAdmissionWitness | null = () => null;
        const starts: unknown[] = [];
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners) listener({
                sessionId: 'continuation-session', emittedAtMs: 1, sequence: ++sequence, ...event,
            } as AgentSessionRuntimeEvent);
        };
        const session: AgentSessionRuntime = {
            runtimeCapabilities: { providerContinuations: { supported: true } },
            send: async request => {
                emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
                emit({ kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
                return { status: 'admitted' };
            },
            watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
            dispose() {},
        };
        const runtime = createNativeAgentSessionOperations(
            session, 'continuation-session', undefined, undefined, undefined, undefined, undefined,
            undefined, undefined, [], undefined, undefined, undefined, reader => { readWitness = reader; },
        );
        // Nobody but the Session's own Account typed here.
        runtime.setSelfStartedTurnLimit!(startedBy => ({ person: startedBy }));
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            session: { sessionId: 'continuation-session', enqueueSessionTurnMutation: mutation => { mutations.push(mutation); },
            },
            readCurrentTurnInput: () => runtime.readCurrentTurnAuthorityInput?.() ?? null,
        });
        runtime.subscribeRuntimeEvents(event => {
            if (event.kind === 'turn-start') starts.push(parseHostEventPayloadV1('@happier/runtime/turn-start', event));
            lifecycle.observeRuntimeEvent(event);
        });
        await runtime.sendTurnPrompt('first', {
            localId: 'input-original', turnId: 'first', userMessageSeq: 10,
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
        });
        emit({ kind: 'tool-call', turnId: 'first', toolCallId: 'background', toolName: 'Bash', input: {} });
        emit({ kind: 'turn-complete', turnId: 'first' });
        expect(readWitness()).toBeNull();
        await runtime.sendTurnPrompt('second', {
            localId: 'input-newer', turnId: 'second', userMessageSeq: 20,
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
        });
        emit({ kind: 'turn-complete', turnId: 'second' });
        emit({ kind: 'provider-continuation-registered', continuationId: 'task', parentTurnId: 'first', parentToolCallId: 'background' });
        emit({ kind: 'provider-tool-contexts-released', parentTurnId: 'first', toolCallIds: ['background'] });
        emit({ kind: 'turn-start', turnId: 'continued', startedBy: 'provider', causedByTurnId: 'first', continuationId: 'task', startingInputId: 'invented-input' });
        await vi.waitFor(() => expect(starts.at(-1)).toMatchObject({ turnId: 'continued' }));
        expect(starts.at(-1)).toEqual(expect.not.objectContaining({ startingInputId: expect.anything() }));
        expect(readWitness()).toMatchObject({
            inputId: 'input-original', sourceInputId: null, turnId: 'continued', userMessageSeq: 10,
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
        });
        await lifecycle.drainAcceptedLifecycle();
        expect(mutations.filter(mutation => mutation.action === 'begin')).toMatchObject([
            { turnId: 'first', currentAuthorityInputId: 'input-original' },
            { turnId: 'second', currentAuthorityInputId: 'input-newer' },
            { turnId: 'continued', currentAuthorityInputId: 'input-original' },
        ]);
        expect(mutations.find(mutation => mutation.action === 'begin' && mutation.turnId === 'continued'))
            .not.toHaveProperty('startingInputId');
        emit({ kind: 'turn-complete', turnId: 'continued' });
        expect(readWitness()).toBeNull();
        emit({ kind: 'turn-start', turnId: 'reused', startedBy: 'provider', causedByTurnId: 'first', continuationId: 'task' });
        expect(readWitness()).toBeNull();
        await runtime.resetOrDisposeRuntime('session_closed');
    });

    it('drops the admission of a waiting message that is still open when its turn ends', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners) listener({ sessionId: 'late-admission', emittedAtMs: 1, sequence: ++sequence, ...event } as AgentSessionRuntimeEvent);
        };
        const sent = Promise.withResolvers<void>();
        const taken = Promise.withResolvers<void>();
        const session: AgentSessionRuntime = {
            runtimeCapabilities: { providerContinuations: { supported: true } },
            async send(request) {
                emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
                if (request.delivery.turnId === 'waits') { sent.resolve(); await taken.promise; }
                emit({ kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
                return { status: 'admitted' };
            },
            watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
            dispose() {},
        };
        const admissions: { turnId: string; again: boolean; signal: AbortSignal }[] = [];
        const runtime = createNativeAgentSessionOperations(
            session, 'late-admission', undefined, undefined, undefined, undefined, undefined,
            undefined, undefined, [], undefined, undefined,
            async ({ turnId }, { signal, keepsGitName }) => {
                admissions.push({ turnId, again: keepsGitName === true, signal });
                // The daemon answers late, for example while it is replaced.
                if (keepsGitName) await new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); });
                return { status: 'admitted' };
            },
        );
        runtime.setSelfStartedTurnLimit!(startedBy => ({ person: startedBy }));
        const unsubscribe = runtime.subscribeRuntimeEvents(() => {});
        await runtime.sendTurnPrompt('starts', { localId: 'starts', turnId: 'starts', userMessageSeq: 1 });
        emit({ kind: 'tool-call', turnId: 'starts', toolCallId: 'background', toolName: 'Bash', input: {} });
        emit({ kind: 'provider-continuation-registered', continuationId: 'task', parentTurnId: 'starts', parentToolCallId: 'background' });
        emit({ kind: 'turn-complete', turnId: 'starts' });
        const sending = runtime.sendTurnPrompt('waits', { localId: 'waits', turnId: 'waits', userMessageSeq: 2 });
        await vi.waitFor(() => expect(admissions.map(({ turnId }) => turnId)).toEqual(['starts', 'waits']));
        await sent.promise;
        emit({ kind: 'turn-start', turnId: 'by-itself', startedBy: 'provider', causedByTurnId: 'starts', continuationId: 'task' });
        emit({ kind: 'turn-complete', turnId: 'by-itself' });
        taken.resolve();
        await sending;
        expect(admissions.map(({ turnId, again }) => [turnId, again])).toEqual([['starts', false], ['waits', false], ['by-itself', true], ['waits', true]]);
        expect(admissions.map(({ signal }) => signal.aborted)).toEqual([false, false, true, false]);
        emit({ kind: 'turn-complete', turnId: 'waits' });
        expect(admissions.at(-1)!.signal.aborted).toBe(true);
        unsubscribe();
        await runtime.resetOrDisposeRuntime('session_closed');
    });

    it('preserves provider continuation authority when foreground authorization finishes after it starts', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let readWitness: () => NativeAgentNewTurnAdmissionWitness | null = () => null;
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners) listener({
                sessionId: 'admission-race-session', emittedAtMs: 1, sequence: ++sequence, ...event,
            } as AgentSessionRuntimeEvent);
        };
        let releaseAuthorization!: () => void;
        const heldAuthorization = new Promise<void>(resolve => { releaseAuthorization = resolve; });
        let authorizationStarted!: () => void;
        const awaitingAuthorization = new Promise<void>(resolve => { authorizationStarted = resolve; });
        const send = vi.fn<AgentSessionRuntime['send']>(async request => {
            if (request.delivery.turnId === 'competing') {
                return { status: 'unavailable', diagnostic: { code: 'provider_turn_already_active', severity: 'warning' }, retryable: true };
            }
            emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
            emit({ kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
            return { status: 'admitted' };
        });
        const session: AgentSessionRuntime = {
            runtimeCapabilities: { providerContinuations: { supported: true } },
            send,
            watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
            dispose() {},
        };
        const runtime = createNativeAgentSessionOperations(
            session, 'admission-race-session', undefined, undefined, undefined, undefined, undefined,
            undefined, undefined, [], undefined, undefined,
            async witness => {
                if (witness.turnId === 'competing') {
                    authorizationStarted();
                    await heldAuthorization;
                }
                return { status: 'admitted' };
            },
            reader => { readWitness = reader; },
        );
        // Nobody but the Session's own Account typed here.
        runtime.setSelfStartedTurnLimit!(startedBy => ({ person: startedBy }));
        const outcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome(outcome => { outcomes.push(outcome); });
        try {
            const addressing = { discussionId: 'discussion', messageId: 'question', throughSeq: 1, participantSessionId: 'admission-race-session' };
            await runtime.sendTurnPrompt('original', {
                localId: 'input-original', turnId: 'original', userMessageSeq: 10, discussionAddressing: addressing,
                causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
            });
            emit({ kind: 'tool-call', turnId: 'original', toolCallId: 'background', toolName: 'Bash', input: {} });
            emit({ kind: 'turn-complete', turnId: 'original' });
            const sending = runtime.sendTurnPrompt('competing', {
                localId: 'input-competing', turnId: 'competing', userMessageSeq: 20,
                causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
            });
            const rejected = expect(sending).rejects.toThrow();
            await awaitingAuthorization;
            emit({ kind: 'provider-continuation-registered', continuationId: 'task', parentTurnId: 'original', parentToolCallId: 'background' });
            emit({ kind: 'turn-start', turnId: 'continued', startedBy: 'provider', causedByTurnId: 'original', continuationId: 'task' });
            const continuationWitness = readWitness();
            expect(continuationWitness).toMatchObject({
                inputId: 'input-original', turnId: 'continued', userMessageSeq: 10,
                causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
                discussionAddressing: addressing,
            });
            // The limits on reading this Discussion hang on the question that asked for the work.
            expect(continuationWitness).not.toHaveProperty('sourceInputId');
            releaseAuthorization();
            await rejected;
            expect(readWitness()).toBe(continuationWitness);
            expect(send).toHaveBeenCalledTimes(1);
            expect(outcomes).toContainEqual(expect.objectContaining({
                type: 'input-rejected', localId: 'input-competing', retryable: true,
            }));
            emit({ kind: 'turn-complete', turnId: 'continued' });
            await runtime.sendTurnPrompt('after continuation', { localId: 'input-after', turnId: 'after' });
            expect(send).toHaveBeenCalledTimes(2);
            expect(readWitness()).toMatchObject({ inputId: 'input-after', turnId: 'after' });
        } finally {
            releaseAuthorization();
            await runtime.resetOrDisposeRuntime('session_closed');
        }
    });

    it('lets a turn the Agent starts itself leave the authority of a waiting message alone', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let readWitness: () => NativeAgentNewTurnAdmissionWitness | null = () => null;
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners) listener({ sessionId: 'waiting-session', emittedAtMs: 1, sequence: ++sequence, ...event } as AgentSessionRuntimeEvent);
        };
        const begin = (request: Parameters<AgentSessionRuntime['send']>[0]) => {
            emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
            emit({ kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
        };
        const waiting = createDeferred<void>();
        const sent = createDeferred<void>();
        const runtime = createNativeAgentSessionOperations({
            runtimeCapabilities: { providerContinuations: { supported: true } },
            async send(request) {
                if (request.delivery.turnId === 'waiting') { sent.resolve(); await waiting.promise; }
                begin(request);
                return { status: 'admitted' };
            },
            watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
            dispose() {},
        }, 'waiting-session', undefined, undefined, undefined, undefined, undefined,
        undefined, undefined, [], undefined, undefined, undefined, reader => { readWitness = reader; });
        const person = (accountId: string) => ({ requestRef: accountId, requester: { serverId: 'home', accountId }, persona: { serverId: 'home', sessionId: 'waiting-session' }, origin: null });
        const limits: unknown[] = [];
        runtime.setSelfStartedTurnLimit!(startedBy => { limits.push(startedBy); return limits.length === 1 ? { person: person('guest') } : null; });
        try {
            await runtime.sendTurnPrompt('original', { localId: 'input-original', turnId: 'original', actionRequestAttributionV1: person('owner') });
            for (const toolCallId of ['one', 'two']) {
                emit({ kind: 'tool-call', turnId: 'original', toolCallId, toolName: 'Bash', input: {} });
                emit({ kind: 'provider-continuation-registered', continuationId: toolCallId, parentTurnId: 'original', parentToolCallId: toolCallId });
            }
            emit({ kind: 'turn-complete', turnId: 'original' });
            const sending = runtime.sendTurnPrompt('waiting', { localId: 'input-waiting', turnId: 'waiting', actionRequestAttributionV1: person('owner') });
            await sent.promise;
            emit({ kind: 'turn-start', turnId: 'own', startedBy: 'provider', causedByTurnId: 'original', continuationId: 'one' });
            expect(readWitness()).toMatchObject({ turnId: 'own', inputId: 'input-original', actionRequestAttributionV1: person('guest') });
            emit({ kind: 'turn-complete', turnId: 'own' });
            waiting.resolve();
            await sending;
            expect(readWitness()).toMatchObject({ turnId: 'waiting', inputId: 'input-waiting', actionRequestAttributionV1: person('owner') });
            emit({ kind: 'turn-complete', turnId: 'waiting' });

            // Whose limits apply can't be told: the turn runs without anybody's rights.
            emit({ kind: 'turn-start', turnId: 'unknown', startedBy: 'provider', causedByTurnId: 'original', continuationId: 'two' });
            expect(readWitness()).toBeNull();
            expect(limits).toEqual([person('owner'), person('owner')]);
        } finally { waiting.resolve(); await runtime.resetOrDisposeRuntime('session_closed'); }
    });

    it('keeps the host active-turn authority independent when a native plugin mutates its send payload', async () => {
        let readActiveTurnAdmissionWitness:
            (() => NativeAgentNewTurnAdmissionWitness | null)
            | null = null;
        let observedHostAuthority: NativeAgentNewTurnAdmissionWitness['causalPermissionAuthority']
            | null = null;
        const session: AgentSessionRuntime = {
            send: vi.fn(async (request) => {
                if (!request.causalPermissionAuthority) {
                    throw new Error('expected plugin-visible causal authority');
                }
                Object.assign(request.causalPermissionAuthority, {
                    admittedPermissionCeiling: 'yolo' as const,
                });
                observedHostAuthority = readActiveTurnAdmissionWitness?.()
                    ?.causalPermissionAuthority
                    ?? null;
                return { status: 'admitted' as const };
            }),
            watch() {
                return { dispose: () => undefined };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-causal-snapshot',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            undefined,
            (reader) => {
                readActiveTurnAdmissionWitness = reader;
            },
        );

        await expect(runtime.sendTurnPrompt('hello', {
            localId: 'input-causal-snapshot',
            turnId: 'turn-causal-snapshot',
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'read-only',
            },
        })).resolves.toBeUndefined();

        expect(observedHostAuthority).toEqual({
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'read-only',
        });
        expect(Object.isFrozen(observedHostAuthority)).toBe(true);
    });

    it.each(['permission', 'requester'] as const)('retains the admitted turn identity and refuses a steer changing %s authority', async (change) => {
        const sessionId = 'session-causal-steer';
        const turnId = 'turn-causal-steer';
        const requester = { serverId: 'home', accountId: 'requester' };
        const persona = { serverId: 'home', sessionId };
        const attribution = { requestRef: 'initial', requester, persona, origin: null };
        const caller = { kind: 'session' as const, sessionId, starterDepth: 1, turnDepth: 2 };
        const ceiling = { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'default' as const,
            sourceAuthority: { kind: 'mediatedExternal' as const, mediatorPluginId: 'happier.channels',
                sourceRef: 'binding-1', sourceRevisionOrEpoch: 'rev-1', remoteApprovalMaxScope: 'off' as const,
                admittedPermissionCeiling: 'default' as const, approvalProfileId: 'profile:channel-original' },
        };
        const narrowed = {
            kind: 'admittedSessionInputV1' as const,
            admittedPermissionCeiling: 'read-only' as const,
            sourceAuthority: {
                kind: 'mediatedExternal' as const,
                mediatorPluginId: 'happier.channels',
                sourceRef: 'binding-1',
                sourceRevisionOrEpoch: 'rev-1',
                approvalProfileId: 'profile:channel-steered',
                admittedPermissionCeiling: 'read-only' as const,
                remoteApprovalMaxScope: 'off' as const,
            },
        };
        let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
        let sequence = 0;
        const identity = () => ({ sessionId, sequence: ++sequence, emittedAtMs: sequence });
        let deliveredSteer: Parameters<AgentSessionRuntime['send']>[0] | undefined;
        const session: AgentSessionRuntime = {
            async send(request) {
                if (request.delivery.kind === 'steer') {
                    if (request.input.text === 'reject') {
                        return { status: 'unavailable', diagnostic: { code: 'native_steer_unavailable', severity: 'warning' }, retryable: true };
                    }
                    deliveredSteer = request;
                    return { status: 'admitted' };
                }
                listener?.({ ...identity(), kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
                listener?.({ ...identity(), kind: 'turn-start', turnId: request.delivery.turnId, startedBy: 'host' });
                return { status: 'admitted' };
            },
            watch(observe) {
                listener = observe;
                return { dispose() { listener = undefined; } };
            },
            dispose() {},
        };
        const acceptSteer = () => {
            if (!deliveredSteer) throw new Error('Expected steer dispatch');
            listener?.({ ...identity(), emittedAtMs: 100, kind: 'input-accepted', inputIds: deliveredSteer.inputIds, delivery: deliveredSteer.delivery });
            deliveredSteer = undefined;
        };
        const runtime = createNativeAgentSessionOperations(session, sessionId);
        const read = () => runtime.readActiveTurnAdmissionWitness?.();
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            session: { sessionId, enqueueSessionTurnMutation: mutation => { mutations.push(mutation); },
            },
            readStartingInput: id => {
                const inputId = runtime.readTurnStartingInputId?.(id);
                return inputId ? { turnId: id, inputId } : null;
            },
            readCurrentTurnInput: () => runtime.readCurrentTurnAuthorityInput?.() ?? null,
        });
        runtime.subscribeRuntimeEvents(event => lifecycle.observeRuntimeEvent(event));

        try {
            await runtime.sendTurnPrompt('initial', {
                localId: 'initial', turnId, agentStartCaller: caller,
                userMessageSeq: 7, userMessageSeqs: [6, 7],
                causalPermissionAuthority: ceiling, actionRequestAttributionV1: attribution,
            });
            let admitted = read();
            expect(admitted).toMatchObject({ inputId: 'initial', turnId, agentStartCaller: caller, causalPermissionAuthority: ceiling });
            await runtime.steerInFlightTurn('owner steer without a profile', { localId: 'owner-first', [nativePendingVerifiedPresentOwner]: true });
            expect(deliveredSteer?.verifiedPresentOwner).toBe(true);
            acceptSteer();
            await lifecycle.drainAcceptedLifecycle();
            expect(runtime.readCurrentTurnAuthorityInput?.()).toEqual({ turnId, inputId: 'initial' });
            expect(read()?.causalPermissionAuthority?.sourceAuthority?.approvalProfileId).toBe('profile:channel-original');
            expect(mutations.filter(mutation => mutation.action === 'touch_active')).toHaveLength(0);
            admitted = read();
            await runtime.steerInFlightTurn('narrow', {
                localId: 'narrow', userMessageSeq: 8, userMessageSeqs: [8],
                causalPermissionAuthority: narrowed, actionRequestAttributionV1: { ...attribution, requestRef: 'narrow' },
            });
            expect(deliveredSteer?.verifiedPresentOwner).toBeUndefined();
            expect(read()).toEqual(admitted);
            await lifecycle.drainAcceptedLifecycle();
            expect(mutations.filter(mutation => mutation.action === 'touch_active')).toHaveLength(0);
            Object.assign(deliveredSteer?.causalPermissionAuthority ?? {}, { admittedPermissionCeiling: 'yolo' });
            acceptSteer();
            expect(read()).toMatchObject({
                inputId: 'initial', sourceInputId: 'narrow', turnId, userMessageSeq: 7, userMessageSeqs: [6, 7],
                agentStartCaller: caller, causalPermissionAuthority: narrowed,
                actionRequestAttributionV1: { ...attribution, requestRef: 'narrow' },
            });
            const accepted = read();
            await expect(runtime.steerInFlightTurn('reject', { localId: 'rejected' })).rejects.toThrow("rejected steer with status 'unavailable'");
            expect(read()).toEqual(accepted);

            await runtime.steerInFlightTurn('legacy', { localId: 'legacy' });
            acceptSteer();
            expect(read()).toMatchObject({ inputId: 'initial', sourceInputId: 'legacy', causalPermissionAuthority: ceiling, actionRequestAttributionV1: attribution });
            await lifecycle.drainAcceptedLifecycle();
            expect(runtime.readCurrentTurnAuthorityInput?.()).toEqual({ turnId, inputId: 'initial' });
            expect(read()?.causalPermissionAuthority?.sourceAuthority?.approvalProfileId).toBe('profile:channel-original');
            expect(mutations.filter(mutation => mutation.action === 'begin')).toMatchObject([
                { turnId, startingInputId: 'initial', currentAuthorityInputId: 'initial' },
            ]);
            expect(mutations.filter(mutation => mutation.action === 'touch_active')).toMatchObject([
                { turnId, currentAuthorityInputId: 'narrow' },
                { turnId, currentAuthorityInputId: 'initial' },
            ]);
            expect(mutations.filter(mutation => mutation.action === 'touch_active').every(mutation => !('startingInputId' in mutation))).toBe(true);
            await runtime.steerInFlightTurn('another owner steer', { localId: 'owner-again' });
            acceptSteer();
            await lifecycle.drainAcceptedLifecycle();
            expect(runtime.readCurrentTurnAuthorityInput?.()).toEqual({ turnId, inputId: 'initial' });
            expect(mutations.filter(mutation => mutation.action === 'touch_active')).toHaveLength(2);

            const previousSource = read();
            await expect(runtime.steerInFlightTurn('authority change', {
                localId: 'authority-change',
                ...(change === 'permission'
                    ? { causalPermissionAuthority: { ...ceiling, admittedPermissionCeiling: 'yolo',
                        sourceAuthority: { ...ceiling.sourceAuthority, admittedPermissionCeiling: 'yolo' } } }
                    : { actionRequestAttributionV1: { ...attribution, requester: { ...requester, accountId: 'other' } } }),
            })).rejects.toThrow('native_steer_requires_turn_admission');
            expect(deliveredSteer).toBeUndefined();
            expect(read()).toEqual(previousSource);
            expect(runtime.readCurrentTurnAuthorityInput?.()).toEqual({ turnId, inputId: 'initial' });

            listener?.({ ...identity(), kind: 'turn-complete', turnId });
            await runtime.sendTurnPrompt('fresh turn', {
                localId: 'fresh', turnId: 'fresh-turn', causalPermissionAuthority: ceiling, agentStartCaller: caller,
            });
            expect(read()).toMatchObject({ inputId: 'fresh', turnId: 'fresh-turn', causalPermissionAuthority: ceiling });
        } finally {
            await runtime.resetOrDisposeRuntime();
        }
    });

    it('projects redacted native failure diagnostics into public runtime listeners', () => {
        const providerMessageSentinel = 'VOICE_PRIVATE_MESSAGE_SENTINEL: user transcript';
        const providerAdditionalDetailsSentinel = 'VOICE_PRIVATE_DETAILS_SENTINEL: startup instructions';
        const spoofedAgentId = 'SPOOFED_NATIVE_DIAGNOSTIC_AGENT';
        const spoofedAgentTurnId = 'SPOOFED_NATIVE_DIAGNOSTIC_TURN';
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-privacy');
        const events: unknown[] = [];
        runtime.subscribeRuntimeEvents((event) => events.push(event));

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-privacy',
                emittedAtMs: 6,
                kind: 'turn-start',
                turnId: 'turn-private',
                startedBy: 'provider',
            });
        }
        events.length = 0;

        for (const listener of listeners) {
            listener({
                sequence: 2,
                sessionId: 'session-privacy',
                emittedAtMs: 7,
                kind: 'turn-failed',
                turnId: 'turn-private',
                diagnostic: {
                    code: 'codex_app_server_turn_failed',
                    severity: 'error',
                    message: 'Codex app-server turn failed.',
                    remediation: { kind: 'retry' },
                    details: {
                        v: 1,
                        source: 'permission_blocked',
                        agentId: spoofedAgentId,
                        agentTurnId: spoofedAgentTurnId,
                        errorClass: 'CodexAppServerTurnFailure',
                        runtimeIssueSource: 'agent_session_error',
                        providerMessage: providerMessageSentinel,
                        providerAdditionalDetails: providerAdditionalDetailsSentinel,
                    },
                },
            });
        }

        const expectedPublicEvents = [{
            sessionId: 'session-privacy',
            emittedAtMs: 7,
            sequence: 2,
            kind: 'turn-failed',
            turnId: 'turn-private',
            diagnostic: {
                code: 'codex_app_server_turn_failed',
                severity: 'error',
                message: 'Codex app-server turn failed.',
                remediation: { kind: 'retry' },
                details: { v: 1, source: 'permission_blocked' },
            },
        }];
        expect(events).toEqual(expectedPublicEvents);
        expect(JSON.stringify(events)).not.toContain(providerMessageSentinel);
        expect(JSON.stringify(events)).not.toContain(providerAdditionalDetailsSentinel);
        expect(JSON.stringify(events)).not.toContain(spoofedAgentId);
        expect(JSON.stringify(events)).not.toContain(spoofedAgentTurnId);
    });

    it('preserves a native session auth diagnostic while stripping spoofed detail fields', () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-auth-source');
        const events: unknown[] = [];
        runtime.subscribeRuntimeEvents((event) => events.push(event));

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-auth-source',
                emittedAtMs: 11,
                kind: 'turn-start',
                turnId: 'turn-auth-source',
                startedBy: 'provider',
            });
        }
        events.length = 0;

        for (const listener of listeners) {
            listener({
                sequence: 2,
                sessionId: 'session-auth-source',
                emittedAtMs: 12,
                kind: 'turn-failed',
                turnId: 'turn-auth-source',
                diagnostic: {
                    code: 'native_provider_session_error',
                    severity: 'error',
                    message: 'Token refresh failed: 401',
                    details: {
                        v: 1,
                        source: 'auth_error',
                        agentId: 'SPOOFED_NATIVE_AUTH_AGENT',
                    },
                },
            });
        }

        expect(events).toEqual([expect.objectContaining({
            kind: 'turn-failed',
            turnId: 'turn-auth-source',
            diagnostic: {
                code: 'native_provider_session_error',
                severity: 'error',
                message: 'Token refresh failed: 401',
                details: {
                    v: 1,
                    source: 'auth_error',
                },
            },
        })]);
        expect(JSON.stringify(events)).not.toContain('SPOOFED_NATIVE_AUTH_AGENT');
    });

    it('preserves safe qualified quota provenance for public lifecycle listeners while dropping private evidence', () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        // The plugin SDK runtime is the genuine boundary; the host projection remains real.
        const session: AgentSessionRuntime = { send: async () => ({ status: 'admitted' }), watch(listener) { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; }, dispose() {} };
        const runtime = createNativeAgentSessionOperations(session, 'quota-session');
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents(event => { events.push(event); });
        for (const listener of listeners) listener({ kind: 'turn-start', sequence: 1, sessionId: 'quota-session', emittedAtMs: 100, turnId: 'quota-turn', startedBy: 'provider' });
        for (const listener of listeners) listener({ kind: 'turn-failed', sequence: 2, sessionId: 'quota-session', emittedAtMs: 200, turnId: 'quota-turn', diagnostic: {
            code: 'provider_usage_limit', severity: 'error', message: 'Usage Limit Reached', details: { v: 1, source: 'usage_limit', providerPrivate: 'secret-raw-evidence', runtimeAuthClassification: {
                kind: 'usage_limit', limitCategory: 'usage_limit', serviceId: 'happier.agent.antigravity/antigravity-account', profileId: 'selected-profile', groupId: 'selected-pool',
                groupGeneration: 4, expectedCredentialRevision: 'csr_abcdefghijklmnopqrstuv', resetsAtMs: null, retryAfterMs: null, quotaScope: 'account', planType: null,
                sourceProviderAccountId: 'same-user', sourceProviderOrganizationId: 'org-internal-context', failingAccessTokenFingerprint: 'secret-token-fingerprint', rateLimits: { message: 'secret-provider-detail' }, source: 'stable_provider_message',
            } },
        } });
        const event = events.find(event => event.kind === 'turn-failed');
        expect(event).toMatchObject({ diagnostic: { details: { runtimeAuthClassification: { serviceId: 'happier.agent.antigravity/antigravity-account',
            profileId: 'selected-profile', groupId: 'selected-pool', groupGeneration: 4, expectedCredentialRevision: 'csr_abcdefghijklmnopqrstuv',
            sourceProviderAccountId: 'same-user', sourceProviderOrganizationId: 'org-internal-context' } } } });
        expect(JSON.stringify(event)).not.toContain('secret-');
    });

    it('preserves bounded native diagnostics while redacting private detail bags in public runtime listeners', async () => {
        const providerMessageSentinel = 'NATIVE_PRIVATE_MESSAGE_SENTINEL: user transcript';
        const providerAdditionalDetailsSentinel = 'NATIVE_PRIVATE_DETAILS_SENTINEL: startup instructions';
        const spoofedAgentId = 'SPOOFED_NATIVE_DIAGNOSTIC_AGENT';
        const spoofedAgentTurnId = 'SPOOFED_NATIVE_DIAGNOSTIC_TURN';
        const failureCause = {
            phase: 'thread_open',
            failureReason: 'authentication_required',
            httpStatus: 401,
        } as const;
        type RuntimeDiagnostic = Extract<
            AgentSessionRuntimeEvent,
            { kind: 'turn-failed' }
        >['diagnostic'];

        const privateDiagnostic = (params: Readonly<{
            code: string;
            severity: RuntimeDiagnostic['severity'];
            message: string;
            remediation: NonNullable<RuntimeDiagnostic['remediation']>;
            source?: string;
        }>): RuntimeDiagnostic => ({
            code: params.code,
            severity: params.severity,
            message: params.message,
            remediation: params.remediation,
            details: {
                v: 1,
                ...(params.source ? { source: params.source } : {}),
                failureCause,
                providerMessage: providerMessageSentinel,
                providerAdditionalDetails: providerAdditionalDetailsSentinel,
                agentId: spoofedAgentId,
                agentTurnId: spoofedAgentTurnId,
            },
        });
        const createHarness = (sessionId: string) => {
            const nativeListeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
            const session: AgentSessionRuntime = {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch(listener) {
                    nativeListeners.add(listener);
                    return { dispose: () => { nativeListeners.delete(listener); } };
                },
                dispose: vi.fn(),
            };
            const listenerEvents: unknown[] = [];
            const runtime = createNativeAgentSessionOperations(session, sessionId);
            runtime.subscribeRuntimeEvents((event) => listenerEvents.push(event));
            return {
                runtime,
                listenerEvents,
                publish(event: AgentSessionRuntimeEvent): void {
                    for (const listener of nativeListeners) listener(event);
                },
                clear(): void {
                    listenerEvents.length = 0;
                },
            };
        };
        const readDiagnostic = (event: AgentSessionRuntimeEvent): RuntimeDiagnostic => {
            switch (event.kind) {
                case 'input-rejected':
                case 'turn-failed':
                    return event.diagnostic;
                case 'input-custody-unknown':
                case 'input-delivery-failed':
                    return event.issue;
                case 'turn-cancelled':
                case 'runtime-ended':
                    if (event.diagnostic) return event.diagnostic;
                    break;
                case 'context-compaction':
                    if ('diagnostic' in event && event.diagnostic) return event.diagnostic;
                    break;
                default:
                    break;
            }
            throw new Error(`expected a diagnostic-bearing event, received '${event.kind}'`);
        };
        const assertProjection = (
            listenerEvents: readonly unknown[],
            expectedKind: string,
            expected: RuntimeDiagnostic,
            expectedSource: string | null,
        ): void => {
            expect(listenerEvents).toHaveLength(1);
            const event = AgentSessionRuntimeEventSchema.parse(listenerEvents[0]);
            expect(event.kind).toBe(expectedKind);
            expect(readDiagnostic(event)).toEqual({
                code: expected.code,
                severity: expected.severity,
                ...(expected.message !== undefined ? { message: expected.message } : {}),
                ...(expected.remediation !== undefined ? { remediation: expected.remediation } : {}),
                details: {
                    v: 1,
                    ...(expectedSource === null ? {} : { source: expectedSource }),
                    failureCause,
                },
            });
            const serialized = JSON.stringify(listenerEvents);
            expect(serialized).not.toContain(providerMessageSentinel);
            expect(serialized).not.toContain(providerAdditionalDetailsSentinel);
            expect(serialized).not.toContain(spoofedAgentId);
            expect(serialized).not.toContain(spoofedAgentTurnId);
        };

        const rejectedDiagnostic = privateDiagnostic({
            code: 'native_input_rejected',
            severity: 'warning',
            message: 'The native runtime rejected the input.',
            remediation: { kind: 'retry' },
            source: 'permission_blocked',
        });
        const rejected = createHarness('session-diagnostic-input-rejected');
        await rejected.runtime.sendTurnPrompt('rejected input', {
            localId: 'input-diagnostic-rejected',
            turnId: 'turn-diagnostic-rejected',
        });
        rejected.clear();
        rejected.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-input-rejected',
            emittedAtMs: 1,
            kind: 'input-rejected',
            inputIds: ['input-diagnostic-rejected'],
            diagnostic: rejectedDiagnostic,
            retryable: true,
        });
        assertProjection(
            rejected.listenerEvents,
            'input-rejected',
            rejectedDiagnostic,
            'permission_blocked',
        );

        const custodyDiagnostic = privateDiagnostic({
            code: 'native_outcome_unknown',
            severity: 'warning',
            message: 'The native runtime cannot confirm input custody.',
            remediation: { kind: 'retry' },
            source: 'unknown',
        });
        const custody = createHarness('session-diagnostic-input-custody');
        await custody.runtime.sendTurnPrompt('uncertain input', {
            localId: 'input-diagnostic-custody',
            turnId: 'turn-diagnostic-custody',
        });
        custody.clear();
        custody.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-input-custody',
            emittedAtMs: 1,
            kind: 'input-custody-unknown',
            inputIds: ['input-diagnostic-custody'],
            issue: custodyDiagnostic,
        });
        assertProjection(
            custody.listenerEvents,
            'input-custody-unknown',
            custodyDiagnostic,
            'unknown',
        );

        const deliveryDiagnostic = privateDiagnostic({
            code: 'native_delivery_failed',
            severity: 'error',
            message: 'The native runtime could not deliver the input.',
            remediation: { kind: 'installDependency', dependencyId: 'native-runtime' },
            source: 'dependency_failure',
        });
        const delivery = createHarness('session-diagnostic-input-delivery');
        await delivery.runtime.sendTurnPrompt('failed delivery', {
            localId: 'input-diagnostic-delivery',
            turnId: 'turn-diagnostic-delivery',
        });
        delivery.clear();
        delivery.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-input-delivery',
            emittedAtMs: 1,
            kind: 'input-delivery-failed',
            inputIds: ['input-diagnostic-delivery'],
            delivery: { kind: 'newTurn', turnId: 'turn-diagnostic-delivery' },
            issue: deliveryDiagnostic,
            duplicateRisk: 'possible',
        });
        assertProjection(
            delivery.listenerEvents,
            'input-delivery-failed',
            deliveryDiagnostic,
            'dependency_failure',
        );

        const failedDiagnostic = privateDiagnostic({
            code: 'native_turn_failed',
            severity: 'error',
            message: 'The native turn failed.',
            remediation: { kind: 'retry' },
            source: 'agent_session_error',
        });
        const failed = createHarness('session-diagnostic-turn-failed');
        failed.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-turn-failed',
            emittedAtMs: 1,
            kind: 'turn-start',
            turnId: 'turn-diagnostic-failed',
            startedBy: 'provider',
        });
        failed.clear();
        failed.publish({
            sequence: 2,
            sessionId: 'session-diagnostic-turn-failed',
            emittedAtMs: 2,
            kind: 'turn-failed',
            turnId: 'turn-diagnostic-failed',
            diagnostic: failedDiagnostic,
        });
        assertProjection(
            failed.listenerEvents,
            'turn-failed',
            failedDiagnostic,
            'agent_session_error',
        );

        const cancelledDiagnostic = privateDiagnostic({
            code: 'native_turn_cancelled',
            severity: 'warning',
            message: 'The native turn was cancelled.',
            remediation: { kind: 'openUrl', url: 'https://example.test/native-runtime/retry' },
            source: 'stream_error',
        });
        const cancelled = createHarness('session-diagnostic-turn-cancelled');
        cancelled.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-turn-cancelled',
            emittedAtMs: 1,
            kind: 'turn-start',
            turnId: 'turn-diagnostic-cancelled',
            startedBy: 'provider',
        });
        cancelled.clear();
        cancelled.publish({
            sequence: 2,
            sessionId: 'session-diagnostic-turn-cancelled',
            emittedAtMs: 2,
            kind: 'turn-cancelled',
            turnId: 'turn-diagnostic-cancelled',
            cause: 'providerCancelled',
            diagnostic: cancelledDiagnostic,
        });
        assertProjection(
            cancelled.listenerEvents,
            'turn-cancelled',
            cancelledDiagnostic,
            'stream_error',
        );

        const runtimeEndedDiagnostic = privateDiagnostic({
            code: 'pi_rpc_unexpected_exit',
            severity: 'error',
            message: 'The Pi RPC process exited unexpectedly.',
            remediation: { kind: 'openSettings', path: 'agents.pi.runtime' },
            source: 'agent_process_exit',
        });
        const runtimeEnded = createHarness('session-diagnostic-runtime-ended');
        runtimeEnded.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-runtime-ended',
            emittedAtMs: 1,
            kind: 'runtime-ended',
            cause: 'processExited',
            retryable: false,
            diagnostic: runtimeEndedDiagnostic,
        });
        assertProjection(
            runtimeEnded.listenerEvents,
            'runtime-ended',
            runtimeEndedDiagnostic,
            'agent_process_exit',
        );

        const compactionFailedDiagnostic = privateDiagnostic({
            code: 'native_compaction_failed',
            severity: 'error',
            message: 'The native compaction failed.',
            remediation: {
                kind: 'selectAccount',
                service: { pluginId: 'happier.agent.native', localId: 'native' },
            },
            source: 'agent_status_error',
        });
        const compactionFailed = createHarness('session-diagnostic-compaction-failed');
        compactionFailed.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-compaction-failed',
            emittedAtMs: 1,
            kind: 'context-compaction',
            compactionId: 'compaction-diagnostic-failed',
            phase: 'failed',
            trigger: 'manual',
            diagnostic: compactionFailedDiagnostic,
        });
        assertProjection(
            compactionFailed.listenerEvents,
            'context-compaction',
            compactionFailedDiagnostic,
            'agent_status_error',
        );

        for (const source of ['unbounded_private_source', undefined]) {
            const compactionCancelledDiagnostic = privateDiagnostic({
                code: 'native_compaction_cancelled',
                severity: 'info',
                message: 'The native compaction was cancelled.',
                remediation: { kind: 'retry' },
                source,
            });
            const compactionCancelled = createHarness('session-diagnostic-compaction-cancelled');
            compactionCancelled.publish({
                sequence: 1,
                sessionId: 'session-diagnostic-compaction-cancelled',
                emittedAtMs: 1,
                kind: 'context-compaction',
                compactionId: 'compaction-diagnostic-cancelled',
                phase: 'cancelled',
                trigger: 'manual',
                diagnostic: compactionCancelledDiagnostic,
            });
            assertProjection(
                compactionCancelled.listenerEvents,
                'context-compaction',
                compactionCancelledDiagnostic,
                null,
            );
        }

        const compactionOutcomeUnknownDiagnostic = privateDiagnostic({
            code: 'native_compaction_outcome_unknown',
            severity: 'warning',
            message: 'The native compaction outcome is unknown.',
            remediation: { kind: 'openSettings', path: 'agents.native.compaction' },
            source: 'unknown',
        });
        const compactionOutcomeUnknown = createHarness('session-diagnostic-compaction-outcome-unknown');
        compactionOutcomeUnknown.publish({
            sequence: 1,
            sessionId: 'session-diagnostic-compaction-outcome-unknown',
            emittedAtMs: 1,
            kind: 'context-compaction',
            compactionId: 'compaction-diagnostic-outcome-unknown',
            phase: 'outcomeUnknown',
            trigger: 'manual',
            diagnostic: compactionOutcomeUnknownDiagnostic,
        });
        assertProjection(
            compactionOutcomeUnknown.listenerEvents,
            'context-compaction',
            compactionOutcomeUnknownDiagnostic,
            'unknown',
        );

        for (const source of ['unknown', undefined]) {
            const unsafeCause = createHarness('session-diagnostic-private-cause');
            unsafeCause.publish({
                sequence: 1,
                sessionId: 'session-diagnostic-private-cause',
                emittedAtMs: 1,
                kind: 'context-compaction',
                compactionId: 'compaction-diagnostic-private-cause',
                phase: 'failed',
                trigger: 'manual',
                diagnostic: {
                    code: 'native_compaction_failed',
                    severity: 'error',
                    details: {
                        v: 1,
                        ...(source ? { source } : {}),
                        failureCause: { ...failureCause, providerMessage: providerMessageSentinel },
                    },
                },
            });
            expect(unsafeCause.listenerEvents).toHaveLength(1);
            const event = AgentSessionRuntimeEventSchema.parse(unsafeCause.listenerEvents[0]);
            expect(readDiagnostic(event)).toEqual({
                code: 'native_compaction_failed',
                severity: 'error',
                ...(source ? { details: { v: 1, source } } : {}),
            });
            expect(JSON.stringify(event)).not.toContain(providerMessageSentinel);
        }
    });

    it('shares concurrent disposal completion while invoking native and host cleanup exactly once', async () => {
        let finishDispose!: () => void;
        const nativeDisposeFinished = new Promise<void>((resolve) => {
            finishDispose = resolve;
        });
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(async () => await nativeDisposeFinished),
        };
        const disposeRuntimeScope = vi.fn(async () => undefined);
        const runtime = createNativeAgentSessionOperations(session, 'session-dispose-once', disposeRuntimeScope);
        let secondCompleted = false;

        const first = runtime.resetOrDisposeRuntime('session_closed');
        const second = runtime.resetOrDisposeRuntime('runtime_recovery').then(() => {
            secondCompleted = true;
        });
        await Promise.resolve();

        expect(session.dispose).toHaveBeenCalledTimes(1);
        expect(secondCompleted).toBe(false);
        finishDispose();
        await Promise.all([first, second]);
        expect(session.dispose).toHaveBeenCalledTimes(1);
        expect(disposeRuntimeScope).toHaveBeenCalledTimes(1);
    });

    it('binds native model and active-input truth through scoped host services without V1 runtime fields', async () => {
        const agentId = 'acme-native-publications';
        const contributions = createExternalContributionFixtures(agentId);
        const agent = {
            ...contributions.agent,
            richDefinition: {
                ...contributions.agent.richDefinition,
                definition: {
                    ...contributions.agent.richDefinition.definition,
                    capabilities: {
                        sessions: {
                            ...contributions.agent.richDefinition.definition.capabilities.sessions,
                            delivery: ['newTurn', 'steer'],
                        },
                    },
                },
            },
        } as ResolvedAgentContribution;
        const queued = vi.fn();
        const applyPermissionIntentDuringTurn = vi.fn(async () => ({ status: 'applied' as const }));
        const clearTerminalComposer = vi.fn(async () => ({
            ok: true as const,
            status: 'cleared' as const,
            sessionId: 'session-native-publications',
        }));
        const interruptPendingInputAndRun = vi.fn(async () => ({
            ok: true as const,
            status: 'accepted' as const,
        }));
        let activeInputService!: AgentSessionRuntimeContext['session']['services']['activeInput'];
        let activeInputBinding!: ReturnType<typeof activeInputService.bind>;
        const activeInputStatus = Object.freeze({
            steerAvailable: false,
            steerUnavailableReason: 'user_terminal_draft' as const,
            stateUpdatedAtMs: 1234,
            terminalComposerDraftPresent: true,
            terminalComposerClearSupported: true,
            inFlightConfigurationApplySupported: true,
            pendingInputInterruptAndRunLocalId: null,
            pendingInputInterruptAndRunStateAt: null,
        });
        const bindActiveInput = () => activeInputService.bind({
            isTurnInFlight: () => true,
            canSteer: () => true,
            canInterruptForPendingInput: () => false,
            onPromptQueued: queued,
            applyPermissionIntentDuringTurn,
            clearTerminalComposer,
            interruptPendingInputAndRun,
        });
        let modelSnapshot: ReturnType<
            Parameters<AgentSessionRuntimeContext['session']['services']['models']['bind']>[0]['read']
        > = Object.freeze({
            currentModelId: 'provider-current',
            models: Object.freeze([Object.freeze({
                id: 'provider-current',
                name: 'Provider current',
                modelOptions: Object.freeze([Object.freeze({
                    id: 'effort',
                    name: 'Effort',
                    type: 'select',
                    currentValue: 'high',
                })]),
            })]),
        });
        const modelListeners = new Set<(snapshot: typeof modelSnapshot) => void>();
        const runtime: AgentRuntime = {
            sessions: {
                async open(_request, context) {
                    context.session.services.models.bind({
                        read: () => modelSnapshot,
                        subscribe(listener) {
                            modelListeners.add(listener);
                            listener(modelSnapshot);
                            return { dispose: () => { modelListeners.delete(listener); } };
                        },
                    });
                    activeInputService = context.session.services.activeInput;
                    activeInputBinding = bindActiveInput();
                    activeInputService.publishStatus(activeInputStatus);
                    return {
                        send: vi.fn(async () => ({ status: 'admitted' as const })),
                        watch: () => ({ dispose: () => undefined }),
                        dispose: vi.fn(),
                    };
                },
            },
        };
        const session = createNativeSessionClientTestPort('session-native-publications');
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime,
            lease: createLease(agentId),
            backend: contributions.backend,
            agent,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: '/tmp/acme-native-publications',
            }),
        });
        if (!plan.config.createSessionRuntime) throw new Error('expected a session runtime factory');
        const created = await plan.config.createSessionRuntime({
            directory: '/tmp/acme-native-publications', metadata: {}, machineId: 'machine-1',
            session, transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
            getPermissionMode: () => 'default', setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
        } as never);
        const nativeRuntime = created.nativeRuntime as typeof created.nativeRuntime & Readonly<{
            supportsInFlightSteer(): boolean;
            isTurnInFlight(): boolean;
            canSteerPrompt(): boolean;
            canInterruptForPendingInput(): boolean;
            notifyPromptQueuedDuringTurn(): void;
            applyConfigDeltaInFlight(delta: Readonly<{ permissionMode: string }>): Promise<unknown>;
            clearTerminalComposer(request: Readonly<{ sessionId: string; expectedStateAtMs?: number }>): Promise<unknown>;
            interruptPendingInputAndRun(request: Readonly<{
                sessionId: string;
                localId: string;
                expectedStateAtMs?: number;
            }>): Promise<unknown>;
            resetOrDisposeRuntime(): Promise<void>;
            models?: Readonly<{
                read(): Readonly<{ currentModelId?: string | null }>;
            }>;
        }>;

        expect(nativeRuntime.supportsInFlightSteer()).toBe(true);
        expect(nativeRuntime.isTurnInFlight()).toBe(true);
        expect(nativeRuntime.canSteerPrompt()).toBe(true);
        expect(nativeRuntime.canInterruptForPendingInput()).toBe(false);
        nativeRuntime.notifyPromptQueuedDuringTurn();
        expect(queued).toHaveBeenCalledOnce();
        await expect(nativeRuntime.applyConfigDeltaInFlight({ permissionMode: 'safe-yolo' }))
            .resolves.toEqual({ status: 'applied' });
        expect(applyPermissionIntentDuringTurn).toHaveBeenCalledWith('safe-yolo');
        await expect(nativeRuntime.clearTerminalComposer({
            sessionId: 'session-native-publications',
            expectedStateAtMs: 1234,
        })).resolves.toMatchObject({ ok: true, status: 'cleared' });
        expect(clearTerminalComposer).toHaveBeenCalledWith({ expectedStateAtMs: 1234 });
        await expect(nativeRuntime.interruptPendingInputAndRun({
            sessionId: 'session-native-publications',
            localId: 'local-1',
            expectedStateAtMs: 1234,
        })).resolves.toMatchObject({ ok: true, status: 'accepted' });
        expect(interruptPendingInputAndRun).toHaveBeenCalledWith({
            localId: 'local-1',
            expectedStateAtMs: 1234,
        });
        expect(nativeRuntime.models?.read().currentModelId)
            .toBe('provider-current');
        expect(session.getMetadataSnapshot()).not.toHaveProperty('sessionModelsV1');
        expect(session.getAgentStateSnapshot()).toMatchObject({
            capabilities: {
                inFlightSteerAvailable: false,
                inFlightSteerUnavailableReason: 'user_terminal_draft',
                inFlightSteerStateAt: 1234,
                terminalComposerDraftPresent: true,
                terminalComposerClearSupported: true,
                inFlightConfigApplySupported: true,
                pendingInputInterruptAndRunLocalId: null,
                pendingInputInterruptAndRunStateAt: null,
            },
        });

        modelSnapshot = Object.freeze({ currentModelId: 'provider-next', models: Object.freeze([
            Object.freeze({ id: 'provider-next', name: 'Provider next', modelOptions: Object.freeze([]) }),
        ]) });
        for (const listener of modelListeners) listener(modelSnapshot);
        await Promise.resolve();
        expect(nativeRuntime.models?.read().currentModelId)
            .toBe('provider-next');
        expect(session.getMetadataSnapshot()).not.toHaveProperty('sessionModelsV1');

        activeInputBinding.dispose();
        expect(nativeRuntime.supportsInFlightSteer()).toBe(false);
        activeInputBinding = activeInputService.bind({
            isTurnInFlight: () => true,
            canSteer: () => true,
            onPromptQueued: queued,
            applyPermissionIntentDuringTurn,
            clearTerminalComposer,
            interruptPendingInputAndRun,
        });
        expect(nativeRuntime.canInterruptForPendingInput()).toBe(true);
        activeInputBinding.dispose();
        activeInputBinding = bindActiveInput();
        expect(nativeRuntime.supportsInFlightSteer()).toBe(true);
        await nativeRuntime.resetOrDisposeRuntime();
        expect(nativeRuntime.supportsInFlightSteer()).toBe(false);
        expect(() => activeInputService.publishStatus(activeInputStatus)).toThrow(/retired or unavailable/u);
    });

    it('attaches the native watcher only after the host subscriber can receive cold replay', () => {
        const buffered: AgentSessionRuntimeEvent[] = [{
            sequence: 1,
            sessionId: 'session-1',
            emittedAtMs: 1,
            kind: 'provider-session-id',
            providerSessionId: 'provider-session-buffered',
        }];
        const watch = vi.fn<AgentSessionRuntime['watch']>((listener) => {
            for (const event of buffered.splice(0)) listener(event);
            return { dispose: vi.fn() };
        });
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch,
            dispose: vi.fn(),
        };

        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const events: unknown[] = [];
        runtime.subscribeRuntimeEvents((event) => events.push(event));

        expect(watch).toHaveBeenCalledOnce();
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'provider-session-buffered' });
        expect(events).toEqual([expect.objectContaining({
            kind: 'provider-session-id',
            providerSessionId: 'provider-session-buffered',
        })]);
    });

    it('projects the full native config catalog and its withdrawal through the session-control metadata owner', async () => {
        const configOptions = createFxConfigOptionsFixture();
        let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(onEvent) {
                listener = onEvent;
                onEvent({ sequence: 1, sessionId: 'session-config', emittedAtMs: 10, kind: 'config-options', modelConfigOptionId: 'model', configOptions });
                return { dispose: vi.fn() };
            },
            dispose: vi.fn(),
        };
        let metadata = createTestMetadata({ path: '/tmp/test', sessionConfigOptionOverridesV1: {
            v: 1, updatedAt: 5, overrides: { fast: { value: 'true', updatedAt: 5 } },
        } });
        const runtime = createNativeAgentSessionOperations(session, 'session-config', undefined, undefined,
            undefined, undefined, undefined, undefined, undefined, [], {
                onTurnTerminal: () => undefined,
                updateMetadata: updater => { metadata = updater(metadata); },
            });
        runtime.subscribeRuntimeEvents(() => undefined);
        await vi.waitFor(() => expect(metadata.sessionConfigOptionsV1).toMatchObject({
            v: 1, agentId: expect.any(String), updatedAt: 10, modelConfigOptionId: 'model', configOptions,
        }));
        expect(metadata.sessionConfigOptionOverridesV1?.overrides.fast?.value).toBe('true');
        expect(metadata.acpConfigOptionsV1).toBeUndefined();
        listener!({ sequence: 2, sessionId: 'session-config', emittedAtMs: 11, kind: 'config-options', configOptions: [] });
        await vi.waitFor(() => expect(metadata.sessionConfigOptionsV1?.configOptions).toEqual([]));
        await runtime.resetOrDisposeRuntime();
    });

    it('settles a native config rejection through the real override target and visible transcript owner', async () => {
        const configOptions = createFxConfigOptionsFixture();
        const enqueueAgentMessageCommitted = vi.fn(async () => ({ persisted: true, delivered: true }));
        const metadataSession = createMutableApiSessionClientFixture({ sessionId: 'config-rejected',
            metadata: createTestMetadata({
                sessionConfigOptionsV1: { v: 1, agentId: 'acme-agent', updatedAt: 10, configOptions },
                sessionConfigOptionOverridesV1: { v: 1, updatedAt: 20, overrides: {
                    provider: { value: 'gateway', updatedAt: 20 },
                } },
            }), overrides: { enqueueAgentMessageCommitted },
        });
        const updateConfiguration = vi.fn<NonNullable<AgentSessionRuntime['updateConfiguration']>>(async () => ({
            status: 'rejected', diagnostic: { code: 'acp_configuration_update_failed', severity: 'error',
                message: 'fx needs access to Vercel AI Gateway. Run fx login to sign in, fx setup to use an API key, or set AI_GATEWAY_API_KEY.' },
        }));
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }), updateConfiguration,
            watch: () => ({ dispose() {} }), dispose: async () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'config-rejected', undefined, undefined, undefined, {
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
        });
        const synchronizers = createRuntimeOverrideSynchronizers({
            agentTargetKey: 'backend:acme-agent', session: metadataSession,
            runtime: createRuntimeOverrideTarget({ runtime, transitionModelSelection: async () => { throw new Error('This config-option test must not transition a model'); } }),
            isStarted: () => true,
            configOptionRejectionTranscript: { provider: 'acme-agent', session: metadataSession },
        });
        try {
            synchronizers.syncFromMetadata();
            await synchronizers.flushPendingAfterStart();
            expect(metadataSession.getMetadataSnapshot()?.sessionConfigOptionOverridesV1?.overrides.provider).toBeUndefined();
            expect(metadataSession.getMetadataSnapshot()?.sessionConfigOptionsV1?.configOptions).toEqual(configOptions);
            expect(enqueueAgentMessageCommitted).toHaveBeenCalledWith('acme-agent', expect.objectContaining({
                type: 'message', message: expect.not.stringContaining('Vercel AI Gateway'),
            }), expect.objectContaining({ meta: expect.objectContaining({
                runtimeIssueV1: expect.objectContaining({
                    code: 'acp_configuration_update_failed', status: 'failed',
                    failureCause: expect.objectContaining({ phase: 'turn', providerErrorCode: 'acp_configuration_update_failed' }),
                }),
            }) }));
            synchronizers.syncFromMetadata();
            await synchronizers.flushPendingAfterStart();
            expect(updateConfiguration).toHaveBeenCalledTimes(1);
            expect(enqueueAgentMessageCommitted).toHaveBeenCalledTimes(1);
        } finally {
            await synchronizers.dispose?.();
            await runtime.resetOrDisposeRuntime();
            await metadataSession.close();
        }
    });

    it('projects the native command catalog through the existing slash-command metadata owner', () => {
        const buffered: AgentSessionRuntimeEvent[] = [{
            sequence: 1,
            sessionId: 'session-commands',
            emittedAtMs: 1,
            kind: 'available-commands',
            commands: [
                { name: '/goal', description: 'Set the session goal' },
                { name: 'SKILL:Review' },
            ],
        }];
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                for (const event of buffered.splice(0)) listener(event);
                return { dispose: vi.fn() };
            },
            dispose: vi.fn(),
        };
        const updates: Array<(metadata: Metadata) => Metadata> = [];
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-commands',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            {
                onTurnTerminal: () => undefined,
                updateMetadata: (updater) => { updates.push(updater); },
            },
        );

        runtime.subscribeRuntimeEvents(() => undefined);

        expect(updates).toHaveLength(1);
        expect(runtime.isProviderNativeCommand?.('/goal fix authentication')).toBe(true);
        expect(runtime.isProviderNativeCommand?.('/SKILL:Review')).toBe(true);
        expect(runtime.isProviderNativeCommand?.('/unknown')).toBe(false);
        expect(updates[0]!({
            path: '/tmp/test',
            host: 'test',
            homeDir: '/tmp',
            happyHomeDir: '/tmp/.happier',
            happyLibDir: '/tmp/.happier/lib',
            happyToolsDir: '/tmp/.happier/tools',
        })).toMatchObject({
            slashCommands: ['goal', 'skill:review'],
            slashCommandDetails: [
                { command: 'goal', description: 'Set the session goal' },
                { command: 'skill:review' },
            ],
        });
    });

    it('joins the exact host user-message anchor with the native provider checkpoint', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            agentId: 'codex',
            session: {
                sessionId: 'session-checkpoint',
                enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
            },
        });
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-checkpoint',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            {
                onTurnTerminal: () => undefined,
            },
        );
        runtime.setOnRollbackBoundary?.((input) => lifecycle.observeRollbackBoundary(input));
        runtime.subscribeRuntimeEvents((event) => {
            if (!('kind' in event)) return;
            lifecycle.observeRuntimeEvent(event);
        });

        await runtime.sendTurnPrompt('create rollback-me.txt', {
            localId: 'queue-checkpoint',
            turnId: 'host-turn-1',
            userMessageSeq: 7,
            userMessageSeqs: [7],
        });
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-checkpoint',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: ['queue-checkpoint'],
                delivery: { kind: 'newTurn', turnId: 'host-turn-1' },
            });
            listener({
                sequence: 2,
                sessionId: 'session-checkpoint',
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId: 'host-turn-1',
                agentTurnId: 'provider-turn-1',
                startedBy: 'host',
            });
            listener({
                sequence: 3,
                sessionId: 'session-checkpoint',
                emittedAtMs: 3,
                kind: 'turn-complete',
                turnId: 'host-turn-1',
                agentTurnId: 'provider-turn-1',
            });
            listener({
                sequence: 4,
                sessionId: 'session-checkpoint',
                emittedAtMs: 4,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-1',
                agentTurnId: 'provider-turn-1',
                inputId: 'queue-follow-up',
                providerCheckpoint: 'wrong-follow-up-checkpoint',
            });
            listener({
                sequence: 5,
                sessionId: 'session-checkpoint',
                emittedAtMs: 5,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-1',
                agentTurnId: 'provider-turn-1',
                inputId: 'queue-checkpoint',
                providerCheckpoint: 'provider-turn-1',
            });
        }
        await runtime.waitForTurnCompletion();
        await lifecycle.drainAcceptedLifecycle();
        await runtime.sendTurnPrompt('create successor.txt', {
            localId: 'queue-checkpoint-successor',
            turnId: 'host-turn-2',
            userMessageSeq: 9,
            userMessageSeqs: [9],
        });
        for (const listener of listeners) {
            listener({
                sequence: 6,
                sessionId: 'session-checkpoint',
                emittedAtMs: 5,
                kind: 'input-accepted',
                inputIds: ['queue-checkpoint-successor'],
                delivery: { kind: 'newTurn', turnId: 'host-turn-2' },
            });
            listener({
                sequence: 7,
                sessionId: 'session-checkpoint',
                emittedAtMs: 6,
                kind: 'turn-start',
                turnId: 'host-turn-2',
                agentTurnId: 'provider-turn-2',
                startedBy: 'host',
            });
            listener({
                sequence: 8,
                sessionId: 'session-checkpoint',
                emittedAtMs: 7,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-2',
                agentTurnId: 'provider-turn-2',
                providerCheckpoint: 'provider-turn-2',
            });
            listener({
                sequence: 9,
                sessionId: 'session-checkpoint',
                emittedAtMs: 8,
                kind: 'turn-complete',
                turnId: 'host-turn-2',
                agentTurnId: 'provider-turn-2',
            });
        }
        await runtime.waitForTurnCompletion();
        await lifecycle.drainAcceptedLifecycle();

        expect(mutations.filter((mutation) => mutation.action === 'mark_rollback_eligible')).toEqual([
            expect.objectContaining({
                action: 'mark_rollback_eligible',
                turnId: 'host-turn-1',
                agentTurnId: 'provider-turn-1',
                transcriptAnchors: {
                    startUserMessageSeq: 7,
                    providerCheckpoint: 'provider-turn-1',
                },
            }),
            expect.objectContaining({
                action: 'mark_rollback_eligible',
                turnId: 'host-turn-2',
                agentTurnId: 'provider-turn-2',
                transcriptAnchors: {
                    startUserMessageSeq: 9,
                    providerCheckpoint: 'provider-turn-2',
                },
            }),
        ]);
    });

    it('does not persist native rollback eligibility without an exact host user-message anchor', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            agentId: 'codex',
            session: {
                sessionId: 'session-checkpoint-missing-anchor',
                enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
            },
        });
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-checkpoint-missing-anchor',
        );
        runtime.setOnRollbackBoundary?.((input) => lifecycle.observeRollbackBoundary(input));
        runtime.subscribeRuntimeEvents((event) => {
            if (!('kind' in event)) return;
            lifecycle.observeRuntimeEvent(event);
        });

        await runtime.sendTurnPrompt('missing host sequence', {
            localId: 'queue-checkpoint-missing-anchor',
            turnId: 'host-turn-missing-anchor',
        });
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-checkpoint-missing-anchor',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: ['queue-checkpoint-missing-anchor'],
                delivery: { kind: 'newTurn', turnId: 'host-turn-missing-anchor' },
            });
            listener({
                sequence: 2,
                sessionId: 'session-checkpoint-missing-anchor',
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId: 'host-turn-missing-anchor',
                agentTurnId: 'provider-turn-missing-anchor',
                startedBy: 'host',
            });
            listener({
                sequence: 3,
                sessionId: 'session-checkpoint-missing-anchor',
                emittedAtMs: 3,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-missing-anchor',
                agentTurnId: 'provider-turn-missing-anchor',
                providerCheckpoint: 'provider-turn-missing-anchor',
            });
            listener({
                sequence: 4,
                sessionId: 'session-checkpoint-missing-anchor',
                emittedAtMs: 4,
                kind: 'turn-complete',
                turnId: 'host-turn-missing-anchor',
                agentTurnId: 'provider-turn-missing-anchor',
            });
        }
        await runtime.waitForTurnCompletion();
        await lifecycle.drainAcceptedLifecycle();

        expect(mutations).not.toContainEqual(expect.objectContaining({
            action: 'mark_rollback_eligible',
            turnId: 'host-turn-missing-anchor',
        }));
    });

    it.each(['turn-complete', 'turn-cancelled'] as const)('publishes a cached native checkpoint once when exact accepted settlement arrives after %s', async (terminalKind) => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const committedObserver: CommittedUserMessageSeqObserverFixture = { current: null };
        const onRollbackBoundary = vi.fn();
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-checkpoint-late-anchor',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            {
                onTurnTerminal: () => undefined,
                onRollbackBoundary,
                subscribeCommittedUserMessageSeq(listener) {
                    committedObserver.current = listener;
                    return () => {
                        committedObserver.current = null;
                    };
                },
            },
        );
        runtime.subscribeRuntimeEvents(() => undefined);

        await runtime.sendTurnPrompt('late accepted anchor', {
            localId: ' queue-late-anchor ',
            turnId: 'host-turn-late-anchor',
        });
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-checkpoint-late-anchor',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: [' queue-late-anchor '],
                delivery: { kind: 'newTurn', turnId: 'host-turn-late-anchor' },
            });
            listener({
                sequence: 2,
                sessionId: 'session-checkpoint-late-anchor',
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId: 'host-turn-late-anchor',
                agentTurnId: 'provider-turn-late-anchor',
                startedBy: 'host',
            });
            listener({
                sequence: 3,
                sessionId: 'session-checkpoint-late-anchor',
                emittedAtMs: 3,
                ...(terminalKind === 'turn-cancelled'
                    ? { kind: 'turn-cancelled' as const, cause: 'user' as const }
                    : { kind: 'turn-complete' as const }),
                turnId: 'host-turn-late-anchor',
                agentTurnId: 'provider-turn-late-anchor',
            });
            listener({
                sequence: 4,
                sessionId: 'session-checkpoint-late-anchor',
                emittedAtMs: 4,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-late-anchor',
                agentTurnId: 'provider-turn-late-anchor',
                providerCheckpoint: 'provider-turn-late-anchor',
            });
        }
        expect(onRollbackBoundary).not.toHaveBeenCalled();

        notifyCommittedUserMessageSeq(committedObserver, { localId: 'wrong-local-id', seq: 8 });
        expect(onRollbackBoundary).not.toHaveBeenCalled();
        notifyCommittedUserMessageSeq(committedObserver, { localId: ' queue-late-anchor ', seq: 9 });
        notifyCommittedUserMessageSeq(committedObserver, { localId: ' queue-late-anchor ', seq: 9 });
        await runtime.waitForTurnCompletion();

        expect(onRollbackBoundary).toHaveBeenCalledOnce();
        expect(onRollbackBoundary).toHaveBeenCalledWith({
            event: expect.objectContaining({
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-late-anchor',
                agentTurnId: 'provider-turn-late-anchor',
                providerCheckpoint: 'provider-turn-late-anchor',
            }),
            startUserMessageSeq: 9,
        });

        const retiredObserver = committedObserver.current;
        await runtime.resetOrDisposeRuntime();
        expect(committedObserver.current).toBeNull();
        notifyCommittedUserMessageSeq({ current: retiredObserver }, {
            localId: ' queue-late-anchor ',
            seq: 10,
        });
        expect(onRollbackBoundary).toHaveBeenCalledOnce();
    });

    it('joins a late sequence for rollback while preserving the original turn admission witness', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const committedObserver: CommittedUserMessageSeqObserverFixture = { current: null };
        const committedSeqByLocalId = new Map<string, number>();
        const onRollbackBoundary = vi.fn();
        let terminalWitness: unknown;
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-checkpoint-anchor-before-start',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            {
                onTurnTerminal: (_event, witness) => { terminalWitness = witness; },
                onRollbackBoundary,
                subscribeCommittedUserMessageSeq(listener) {
                    committedObserver.current = listener;
                    return () => {
                        committedObserver.current = null;
                    };
                },
                getCommittedUserMessageSeq(localId) {
                    return committedSeqByLocalId.get(localId) ?? null;
                },
            },
        );
        runtime.subscribeRuntimeEvents(() => undefined);

        await runtime.sendTurnPrompt('accepted anchor before start', {
            localId: 'queue-anchor-before-start',
            turnId: 'host-turn-anchor-before-start',
        });
        committedSeqByLocalId.set('queue-anchor-before-start', 7);
        notifyCommittedUserMessageSeq(committedObserver, {
            localId: 'queue-anchor-before-start',
            seq: 7,
        });
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-checkpoint-anchor-before-start',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: ['queue-anchor-before-start'],
                delivery: { kind: 'newTurn', turnId: 'host-turn-anchor-before-start' },
            });
        }
        for (const listener of listeners) {
            listener({
                sequence: 2,
                sessionId: 'session-checkpoint-anchor-before-start',
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId: 'host-turn-anchor-before-start',
                agentTurnId: 'provider-turn-anchor-before-start',
                startedBy: 'host',
            });
            listener({
                sequence: 3,
                sessionId: 'session-checkpoint-anchor-before-start',
                emittedAtMs: 3,
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-anchor-before-start',
                agentTurnId: 'provider-turn-anchor-before-start',
                providerCheckpoint: 'provider-turn-anchor-before-start',
            });
            listener({
                sequence: 4,
                sessionId: 'session-checkpoint-anchor-before-start',
                emittedAtMs: 4,
                kind: 'turn-complete',
                turnId: 'host-turn-anchor-before-start',
                agentTurnId: 'provider-turn-anchor-before-start',
            });
        }
        await runtime.waitForTurnCompletion();

        expect(terminalWitness).toMatchObject({
            inputId: 'queue-anchor-before-start', turnId: 'host-turn-anchor-before-start',
            userMessageSeq: null, userMessageSeqs: [],
        });
        expect(onRollbackBoundary).toHaveBeenCalledOnce();
        expect(onRollbackBoundary).toHaveBeenCalledWith({
            event: expect.objectContaining({
                kind: 'turn-rollback-boundary',
                turnId: 'host-turn-anchor-before-start',
                providerCheckpoint: 'provider-turn-anchor-before-start',
            }),
            startUserMessageSeq: 7,
        });
    });

    it.each(['turn-failed', 'turn-cancelled'] as const)(
        'does not publish rollback eligibility when a late accepted sequence follows %s',
        async (terminalKind) => {
            const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
            const session: AgentSessionRuntime = {
                send: vi.fn(async () => ({ status: 'admitted' as const })),
                watch(listener) {
                    listeners.add(listener);
                    return { dispose: () => { listeners.delete(listener); } };
                },
                dispose: vi.fn(),
            };
            const committedObserver: CommittedUserMessageSeqObserverFixture = { current: null };
            const mutations: SessionTurnMutationV1[] = [];
            const lifecycle = createSessionTurnLifecycle({
                agentId: 'codex',
                session: {
                    sessionId: `session-checkpoint-${terminalKind}`,
                    enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
                },
            });
            const runtime = createNativeAgentSessionOperations(
                session,
                `session-checkpoint-${terminalKind}`,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                [],
                {
                    onTurnTerminal: () => undefined,
                    subscribeCommittedUserMessageSeq(listener) {
                        committedObserver.current = listener;
                        return () => {
                            committedObserver.current = null;
                        };
                    },
                },
            );
            runtime.subscribeRuntimeEvents((event) => {
                if ('kind' in event) lifecycle.observeRuntimeEvent(event);
            });
            const publish = (event: AgentSessionRuntimeEvent): void => {
                for (const listener of listeners) listener(event);
            };
            const sessionId = `session-checkpoint-${terminalKind}`;
            const localId = `queue-checkpoint-${terminalKind}`;
            const turnId = `host-turn-${terminalKind}`;

            await runtime.sendTurnPrompt('terminal before accepted sequence', {
                localId,
                turnId,
            });
            publish({
                sequence: 1,
                sessionId,
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: [localId],
                delivery: { kind: 'newTurn', turnId },
            });
            publish({
                sequence: 2,
                sessionId,
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId,
                startedBy: 'host',
            });
            publish(terminalKind === 'turn-failed'
                ? {
                    sequence: 3,
                    sessionId,
                    emittedAtMs: 3,
                    kind: terminalKind,
                    turnId,
                    diagnostic: { code: 'provider_failure', severity: 'error' },
                }
                : {
                    sequence: 3,
                    sessionId,
                    emittedAtMs: 3,
                    kind: terminalKind,
                    turnId,
                    cause: 'user',
                });

            notifyCommittedUserMessageSeq(committedObserver, { localId, seq: 11 });
            expect(mutations.filter(
                (mutation) => mutation.action === 'mark_rollback_eligible',
            )).toEqual([]);
            await runtime.resetOrDisposeRuntime();
        },
    );

    it.each([
        { agentId: 'pi', cause: 'processExited', code: 'pi_rpc_unexpected_exit' },
        { agentId: 'custom-acp', cause: 'protocolError', code: 'acp_protocol_error' },
    ] as const)('settles an active $agentId turn when its native runtime ends', async ({ agentId, cause, code }) => {
        // Native process/transport events are the external boundary. Ingress and lifecycle are real.
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose() {},
        };
        const mutations: SessionTurnMutationV1[] = [];
        const failures: unknown[] = [];
        const lifecycle = createSessionTurnLifecycle({ agentId, session: {
            sessionId: 'session-ended', enqueueSessionTurnMutation: mutation => { mutations.push(mutation); },
        }, onAcceptedTurnFailure: async event => { failures.push(event); } });
        const runtime = createNativeAgentSessionOperations(session, 'session-ended');
        const unsubscribe = runtime.subscribeRuntimeEvents(event => lifecycle.observeRuntimeEvent(event));
        try {
            await runtime.sendTurnPrompt('fail mid-turn', { localId: 'input-ended', turnId: 'turn-ended' });
            publish({ kind: 'input-accepted', sessionId: 'session-ended', sequence: 1, emittedAtMs: 1,
                inputIds: ['input-ended'], delivery: { kind: 'newTurn', turnId: 'turn-ended' } });
            publish({ kind: 'turn-start', sessionId: 'session-ended', sequence: 2, emittedAtMs: 2,
                turnId: 'turn-ended', startedBy: 'host' });
            expect(lifecycle.hasActiveTurn()).toBe(true);
            publish({ kind: 'runtime-ended', sessionId: 'session-ended', sequence: 3, emittedAtMs: 3,
                cause, retryable: false, diagnostic: { code, severity: 'error' } });
            await lifecycle.drainAcceptedLifecycle();
            expect(lifecycle.hasActiveTurn()).toBe(false);
            expect(mutations.map(mutation => mutation.action)).toEqual(['begin', 'fail']);
            expect(mutations[1]).toMatchObject({ action: 'fail', turnId: 'turn-ended', issue: { code } });
            expect(failures).toEqual([expect.objectContaining({ kind: 'turn-failed', turnId: 'turn-ended', diagnostic: { code, severity: 'error' } })]);
            await expect(runtime.waitForTurnCompletion()).rejects.toThrow(code);
        } finally { unsubscribe(); lifecycle.dispose(); await runtime.resetOrDisposeRuntime('session_closed'); }
    });

    it('fences a native runtime-ended fact while preserving its safe issue for the next attempted turn', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested',
            turnId: request.turnId,
        }));
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            cancel,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            agentId: 'novel-native-agent',
            session: {
                sessionId: 'session-1',
                enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
            },
        });
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const eventKinds: string[] = [];
        runtime.subscribeRuntimeEvents((event) => {
            if (!('kind' in event)) return;
            eventKinds.push(event.kind);
            lifecycle.observeRuntimeEvent(event);
        });

        await runtime.sendTurnPrompt(
            'finish before process exit',
            { localId: 'queue-local-runtime-ended', turnId: 'turn-runtime-ended' },
        );
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: ['queue-local-runtime-ended'],
                delivery: { kind: 'newTurn', turnId: 'turn-runtime-ended' },
            });
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'turn-start',
                turnId: 'turn-runtime-ended',
                startedBy: 'host',
            });
            listener({
                sequence: 3,
                sessionId: 'session-1',
                emittedAtMs: 3,
                kind: 'turn-complete',
                turnId: 'turn-runtime-ended',
            });
            listener({
                sequence: 4,
                sessionId: 'session-1',
                emittedAtMs: 4,
                kind: 'runtime-ended',
                cause: 'providerEnded',
                retryable: false,
                diagnostic: {
                    code: 'pi_rpc_unexpected_exit',
                    severity: 'error',
                    message: 'Pi RPC process exited after authentication failed',
                },
            });
        }

        runtime.beginTurnLifecycle();
        let nextTurnError: unknown;
        try {
            await runtime.sendTurnPrompt(
                'retry after process exit',
                { localId: 'queue-local-after-runtime-ended', turnId: 'turn-after-runtime-ended' },
            );
        } catch (error) {
            nextTurnError = error;
        }

        expect(nextTurnError).toBeInstanceOf(Error);
        expect(nextTurnError).toMatchObject({
            message: expect.stringContaining('pi_rpc_unexpected_exit'),
        });
        expect(classifyPrimarySessionRuntimeIssue({
            cause: 'session_error',
            error: nextTurnError,
            occurredAt: 5,
        })).toMatchObject({
            source: 'agent_session_error',
            occurredAt: 5,
        });
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 25 }))
            .rejects.toBe(nextTurnError);
        expect(eventKinds).toEqual(['input-accepted', 'turn-start', 'turn-complete', 'runtime-ended']);
        expect(mutations.map((mutation) => mutation.action)).toEqual(['begin', 'complete']);
        expect(mutations).not.toContainEqual(expect.objectContaining({ action: 'end_session' }));
        expect(session.send).toHaveBeenCalledTimes(1);
        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).not.toHaveBeenCalled();
    });

    it('publishes only canonical session-correlated turn evidence and reports rejected lifecycle violations', () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const canonicalEvents: Array<{ kind: string; turnId?: string }> = [];
        runtime.subscribeRuntimeEvents((event) => {
            if ('kind' in event) canonicalEvents.push(event);
        });
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

        const publish = (event: AgentSessionRuntimeEvent): void => {
            for (const listener of listeners) listener(event);
        };

        try {
            publish({
                sequence: 1,
                sessionId: 'other-session',
                emittedAtMs: 1,
                kind: 'turn-start',
                turnId: 'foreign-turn',
                startedBy: 'provider',
            });
            publish({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'turn-progress',
                turnId: 'turn-1',
            });
            publish({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'provider-session-id',
                providerSessionId: 'provider-session-1',
            });
            publish({
                sequence: 3,
                sessionId: 'session-1',
                emittedAtMs: 3,
                kind: 'provider-session-id',
                providerSessionId: 'rekeyed-provider-session',
            });
            publish({
                sequence: 4,
                sessionId: 'session-1',
                emittedAtMs: 4,
                kind: 'turn-start',
                turnId: 'turn-1',
                agentTurnId: 'agent-turn-1',
                startedBy: 'provider',
            });
            publish({
                sequence: 5,
                sessionId: 'session-1',
                emittedAtMs: 5,
                kind: 'message-delta',
                turnId: 'turn-1',
                agentTurnId: 'agent-turn-1',
                channel: 'assistant',
                text: 'accepted output',
            });
            publish({
                sequence: 6,
                sessionId: 'session-1',
                emittedAtMs: 6,
                kind: 'turn-agent-id-observed',
                turnId: 'turn-1',
                agentTurnId: 'conflicting-agent-turn',
            });
            publish({
                sequence: 7,
                sessionId: 'session-1',
                emittedAtMs: 7,
                kind: 'turn-start',
                turnId: 'turn-2',
                startedBy: 'provider',
                causedByTurnId: 'turn-1',
            });
            publish({
                sequence: 8,
                sessionId: 'session-1',
                emittedAtMs: 8,
                kind: 'turn-complete',
                turnId: 'turn-1',
                agentTurnId: 'agent-turn-1',
            });
            publish({
                sequence: 9,
                sessionId: 'session-1',
                emittedAtMs: 9,
                kind: 'turn-failed',
                turnId: 'turn-1',
                diagnostic: { code: 'duplicate_terminal', severity: 'error' },
            });
            publish({
                sequence: 10,
                sessionId: 'session-1',
                emittedAtMs: 10,
                kind: 'message-delta',
                turnId: 'turn-1',
                channel: 'assistant',
                text: 'late output',
            });
            publish({
                sequence: 11,
                sessionId: 'session-1',
                emittedAtMs: 11,
                kind: 'turn-start',
                turnId: 'turn-2',
                startedBy: 'provider',
                causedByTurnId: 'turn-1',
            });
            publish({
                sequence: 12,
                sessionId: 'session-1',
                emittedAtMs: 12,
                kind: 'runtime-ended',
                cause: 'connectionLost',
                retryable: true,
            });
            publish({
                sequence: 13,
                sessionId: 'session-1',
                emittedAtMs: 13,
                kind: 'turn-complete',
                turnId: 'turn-2',
            });
            publish({
                sequence: 14,
                sessionId: 'session-1',
                emittedAtMs: 14,
                kind: 'runtime-ended',
                cause: 'connectionLost',
                retryable: true,
            });
            publish({
                sequence: 15,
                sessionId: 'session-1',
                emittedAtMs: 15,
                kind: 'provider-session-id',
                providerSessionId: 'post-end-provider-session',
            });

            expect(canonicalEvents.map((event) => [event.kind, event.turnId])).toEqual([
                ['provider-session-id', undefined],
                ['provider-session-id', undefined],
                ['turn-start', 'turn-1'],
                ['message-delta', 'turn-1'],
                ['turn-complete', 'turn-1'],
                ['turn-start', 'turn-2'],
                ['runtime-ended', undefined],
            ]);
            expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'rekeyed-provider-session' });
            expect(warn).toHaveBeenCalledTimes(9);
        } finally {
            warn.mockRestore();
        }
    });

    it('forwards child tool output without consuming the foreground tool execution', async () => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose: vi.fn(),
        };
        const observeAfter = vi.fn(async () => undefined);
        const runtime = createNativeAgentSessionOperations(session, 'session-1', undefined, undefined,
            undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
            undefined, undefined, { capability: 'observable', observeAfter });
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents((event) => events.push(event));
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => publish(AgentSessionRuntimeEventSchema.parse({
            sessionId: 'session-1', emittedAtMs: 1, sequence: ++sequence, ...event,
        }));
        emit({ kind: 'turn-start', turnId: 'turn-1', startedBy: 'provider' });
        emit({ kind: 'tool-call', turnId: 'turn-1', toolCallId: 'call-1', toolName: 'Bash', input: { command: 'foreground' } });
        emit({ kind: 'tool-call', turnId: 'turn-1', sidechainId: 'child-1', toolCallId: 'call-1', toolName: 'Bash', input: { command: 'child' } });
        emit({ kind: 'tool-result', turnId: 'turn-1', sidechainId: 'child-1', toolCallId: 'call-1', output: 'child' });
        await Promise.resolve();
        expect(events.filter((event) => event.kind === 'tool-result')).toHaveLength(1);
        expect(observeAfter).not.toHaveBeenCalled();
        emit({ kind: 'tool-result', turnId: 'turn-1', toolCallId: 'call-1', output: 'foreground' });
        await vi.waitFor(() => expect(observeAfter).toHaveBeenCalledOnce());
        expect(observeAfter).toHaveBeenCalledWith(expect.objectContaining({
            input: { command: 'foreground' }, outcome: { status: 'succeeded', result: 'foreground' },
        }));
        emit({ kind: 'turn-complete', turnId: 'turn-1' });
        emit({ kind: 'tool-call', toolCallId: 'root-call', toolName: 'SubAgent', input: {} });
        emit({ kind: 'tool-result', toolCallId: 'root-call', output: {} });
        expect(events.filter((event) => event.kind === 'tool-result')).toHaveLength(3);
        expect(observeAfter).toHaveBeenCalledOnce();
        await runtime.resetOrDisposeRuntime('runtime_recovery');
    });

    it('publishes a correlated tool result that arrives after its turn terminal and a successor starts', async () => {
        const coordinator = createBlockingApprovalCoordinator();
        let stored: ApprovalRequest | null = null;
        let effects = 0;
        // Artifact and Saved Secret persistence are system
        // boundaries. Execution, transitions and the approval waiter stay real.
        const { executor } = createCliActionExecutorHarness({ token: '', sessionId: 'session-1', mode: 'plain', ctx: null,
            serverId: 'home', serverHttpBaseUrl: 'http://home.test', serverIdentityId: 'srv_home',
            getCurrentSessionMetadata: () => ({ path: '/workspace', machineId: 'machine-1' }),
        }, {
            approvalsCreate: async ({ request }) => { stored = ApprovalRequestSchema.parse(request); return { artifactId: 'late-denial' }; },
            approvalsGet: async () => stored,
            approvalsUpdate: async ({ request }) => {
                if (!stored) throw new Error('Missing approval');
                const next = ApprovalRequestSchema.parse(request);
                const transition = decideApprovalRequestTransition(stored, next);
                if (!transition.ok) return transition;
                stored = next;
                coordinator.notifyApprovalUpdated({ artifactId: 'late-denial', request: next });
                return { ok: true };
            },
            approvalsWaitForDecision: async args => {
                const decision = await coordinator.waitForDecision(args);
                return { ...decision, request: ApprovalRequestSchema.parse(decision.request) };
            },
            approvalsResolveBlockingDecision: args => coordinator.resolveBlockingDecision(args),
            personalSavedSecretActionExecute: createCliPersonalSavedSecretActionExecute({
                credentials: { token: '', encryption: null },
                home: async () => { effects++; throw new Error('Rejected approval must not mutate Saved Secrets'); },
            }),
        });
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) { publish = listener; return { dispose() {} }; },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents((event) => events.push(event));
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => publish(AgentSessionRuntimeEventSchema.parse({
            sessionId: 'session-1', emittedAtMs: 1, sequence: ++sequence, ...event,
        }));

        emit({ kind: 'turn-start', turnId: 'turn-1', startedBy: 'provider' });
        emit({ kind: 'tool-call', turnId: 'turn-1', toolCallId: 'call-1', toolName: 'action_execute', input: {} });
        let responseReceived = false;
        // Private input stays with this live invocation, so the canonical
        // approval owner retains a waiter rather than issuing a deferred receipt.
        const pending = executor.execute('secrets.create', { name: 'Late approval', value: 'fixture-private-value' }, {
            surface: 'agent', authority: 'account_automation', serverId: 'home', serverIdentityId: 'srv_home',
            runtimeAccountId: 'account', actionRequestId: 'late-denial-call',
            defaultSessionId: 'session-1', defaultSessionMachineId: 'machine-1', sessionListAccess: 'current_session',
            actionsSettings: normalizeActionsSettingsV1({ v: 1, actions: { 'secrets.create': { approvalRequiredSurfaces: ['agent'] } } }),
            approvalOrigin: { kind: 'transcript_tool_call', sessionId: 'session-1', toolCallId: 'call-1', toolName: 'action_execute' },
        }).then(result => { responseReceived = true; return result; });
        try {
            await vi.waitFor(() => expect(coordinator.getLiveWaiterCount('late-denial')).toBe(1));
            emit({ kind: 'turn-complete', turnId: 'turn-1' });
            emit({ kind: 'turn-start', turnId: 'turn-2', startedBy: 'provider' });
            // A native terminal does not cancel the existing Action waiter. This is
            // distinct from the transcript's temporary missing-result projection.
            expect(responseReceived).toBe(false);
            expect(coordinator.getLiveWaiterCount('late-denial')).toBe(1);
            const decision = await executor.execute('approval.request.decide', { artifactId: 'late-denial', decision: 'reject' }, {
                surface: 'mcp', authority: 'present_user', runtimeAccountId: 'account',
            });
            expect(decision, JSON.stringify(decision)).toMatchObject({ ok: true });
            const response = await pending;
            expect(response).toMatchObject({ ok: false, errorCode: 'approval_rejected' });
            expect(effects).toBe(0);
            emit({ kind: 'tool-result', turnId: 'turn-1', toolCallId: 'call-1', output: response, isError: true });
            expect(events.at(-1)).toMatchObject({ kind: 'tool-result', toolCallId: 'call-1',
                output: { ok: false, errorCode: 'approval_rejected' } });

            expect(events.map((event) => [event.kind, 'turnId' in event ? event.turnId : undefined])).toEqual([
                ['turn-start', 'turn-1'],
                ['tool-call', 'turn-1'],
                ['turn-complete', 'turn-1'],
                ['turn-start', 'turn-2'],
                ['tool-result', 'turn-1'],
            ]);
        } finally {
            coordinator.dispose();
            await pending;
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    it('observes canonical Agent tool results once with their correlated accepted input', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const observeAfter = vi.fn(async () => undefined);
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { capability: 'observable', observeAfter },
        );
        runtime.subscribeRuntimeEvents(() => undefined);
        const publish = (event: AgentSessionRuntimeEvent): void => {
            for (const listener of listeners) listener(event);
        };

        publish({
            sequence: 1,
            sessionId: 'session-1',
            emittedAtMs: 1,
            kind: 'turn-start',
            turnId: 'turn-1',
            startedBy: 'provider',
        });
        publish({
            sequence: 2,
            sessionId: 'session-1',
            emittedAtMs: 2,
            kind: 'tool-call',
            turnId: 'turn-1',
            toolCallId: 'call-1',
            toolName: 'Bash',
            input: { command: 'pwd' },
        });
        publish({
            sequence: 3,
            sessionId: 'session-1',
            emittedAtMs: 3,
            kind: 'tool-result',
            turnId: 'turn-1',
            toolCallId: 'call-1',
            output: { stdout: '/workspace' },
        });
        publish({
            sequence: 4,
            sessionId: 'session-1',
            emittedAtMs: 4,
            kind: 'tool-result',
            turnId: 'turn-1',
            toolCallId: 'call-1',
            output: { stdout: 'duplicate' },
        });

        await vi.waitFor(() => expect(observeAfter).toHaveBeenCalledOnce());
        expect(observeAfter).toHaveBeenCalledWith({
            turnId: 'turn-1',
            callId: 'call-1',
            name: 'Bash',
            input: { command: 'pwd' },
            outcome: { status: 'succeeded', result: { stdout: '/workspace' } },
            timestampMs: 3,
        });
        await runtime.resetOrDisposeRuntime('runtime_recovery');
    });

    it.each([
        { next: 'successor', cleanupRejects: false },
        { next: 'runtime-ended', cleanupRejects: false },
        { next: 'successor', cleanupRejects: true },
        { next: 'runtime-ended', cleanupRejects: true },
    ] as const)('preserves accepted terminal publication before $next when cleanupRejects=$cleanupRejects', async ({ next, cleanupRejects }) => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                publish = listener;
                return { dispose() {} };
            },
            dispose: async () => undefined,
        };
        let releaseCleanup!: () => void;
        // The boundary's durable interaction cleanup may settle after the next native event.
        const cleanup = new Promise<void>((resolve) => { releaseCleanup = resolve; });
        const runtime = createNativeAgentSessionOperations(
            session, 'session-1', undefined, undefined, undefined, undefined,
            undefined, undefined, undefined, [], {
                onTurnTerminal: async () => {
                    await cleanup;
                    if (cleanupRejects) throw new Error('interaction custody unavailable');
                },
            },
        );
        const mutations: SessionTurnMutationV1[] = [];
        const lifecycle = createSessionTurnLifecycle({
            session: {
                sessionId: 'session-1',
                enqueueSessionTurnMutation: (mutation) => { mutations.push(mutation); },
            },
        });
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents((event) => {
            events.push(event);
            lifecycle.observeRuntimeEvent(event);
        });
        try {
            publish({ sequence: 1, sessionId: 'session-1', emittedAtMs: 1, kind: 'turn-start', turnId: 'turn-1', startedBy: 'provider' });
            publish({ sequence: 2, sessionId: 'session-1', emittedAtMs: 2, kind: 'turn-complete', turnId: 'turn-1' });
            publish(next === 'successor'
                ? { sequence: 3, sessionId: 'session-1', emittedAtMs: 3, kind: 'turn-start', turnId: 'turn-2', startedBy: 'provider', causedByTurnId: 'turn-1' }
                : { sequence: 3, sessionId: 'session-1', emittedAtMs: 3, kind: 'runtime-ended', cause: 'connectionLost', retryable: true });
            expect(events.map((event) => event.sequence)).toEqual([1]);
            releaseCleanup();
            await vi.waitFor(() => expect(events.map((event) => event.sequence)).toEqual([1, 2, 3]));
            expect(mutations.map((mutation) => [mutation.action, 'turnId' in mutation ? mutation.turnId : null])).toEqual([
                ['begin', 'turn-1'], ['complete', 'turn-1'],
                ...(next === 'successor' ? [['begin', 'turn-2']] : []),
            ]);
        } finally {
            releaseCleanup();
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        }
    });

    it('retires pending terminal publication without waiting for cleanup or publishing to a later subscriber', async () => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                publish = listener;
                return { dispose() {} };
            },
            dispose: async () => undefined,
        };
        let releaseCleanup!: () => void;
        const cleanup = new Promise<void>((resolve) => { releaseCleanup = resolve; });
        const runtime = createNativeAgentSessionOperations(
            session, 'session-1', undefined, undefined, undefined, undefined,
            undefined, undefined, undefined, [], { onTurnTerminal: () => cleanup },
        );
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents((event) => { events.push(event); });
        publish({ sequence: 1, sessionId: 'session-1', emittedAtMs: 1, kind: 'turn-start', turnId: 'turn-1', startedBy: 'provider' });
        let completionError: unknown;
        const completion = runtime.waitForTurnCompletion({ timeoutMs: null }).catch((error: unknown) => { completionError = error; });
        publish({ sequence: 2, sessionId: 'session-1', emittedAtMs: 2, kind: 'turn-complete', turnId: 'turn-1' });
        let disposed = false;
        const disposing = runtime.resetOrDisposeRuntime('session_closed').then(() => { disposed = true; });
        try {
            await vi.waitFor(() => expect(disposed).toBe(true));
            await vi.waitFor(() => expect(completionError).toMatchObject({ name: 'AbortError' }));
            await completion;
            const lateEvents: AgentSessionRuntimeEvent[] = [];
            runtime.subscribeRuntimeEvents((event) => { lateEvents.push(event); });
            releaseCleanup();
            await cleanup;
            await new Promise<void>((resolve) => setImmediate(resolve));
            expect(events.map((event) => event.sequence)).toEqual([1]);
            expect(lateEvents).toEqual([]);
        } finally {
            releaseCleanup();
            await disposing;
        }
    });

    it.each(['active', 'idle', 'completed'] as const)('settles completion waits on silent disposal of a session in state %s', async (state) => {
        let publish!: (event: AgentSessionRuntimeEvent) => void;
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch(listener) {
                publish = listener;
                return { dispose() {} };
            },
            dispose: async () => undefined,
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const events: AgentSessionRuntimeEvent[] = [];
        runtime.subscribeRuntimeEvents((event) => { events.push(event); });
        let outcome: 'completed' | Error | undefined;
        const completion = state === 'idle' ? undefined : runtime.waitForTurnCompletion().then(
            () => { outcome = 'completed'; },
            (error: Error) => { outcome = error; },
        );
        if (state !== 'idle') {
            publish({ sequence: 1, sessionId: 'session-1', emittedAtMs: 1, kind: 'turn-start', turnId: 'turn-1', startedBy: 'provider' });
        }
        if (state === 'completed') {
            publish({ sequence: 2, sessionId: 'session-1', emittedAtMs: 2, kind: 'turn-complete', turnId: 'turn-1' });
            await completion;
        }
        await runtime.resetOrDisposeRuntime('session_closed');
        await runtime.resetOrDisposeRuntime('session_closed');
        if (state === 'active') {
            await vi.waitFor(() => expect(outcome).toMatchObject({ name: 'AbortError' }));
            await completion;
        }
        runtime.beginTurnLifecycle();
        let lateOutcome: 'completed' | Error | undefined;
        const lateCompletion = runtime.waitForTurnCompletion({ timeoutMs: null }).then(
            () => { lateOutcome = 'completed'; },
            (error: Error) => { lateOutcome = error; },
        );
        await vi.waitFor(() => {
            if (state === 'completed') expect(lateOutcome).toBe('completed');
            else expect(lateOutcome).toMatchObject({ name: 'AbortError' });
        });
        await lateCompletion;
        expect(events.map((event) => event.kind)).toEqual(
            state === 'idle' ? [] : state === 'active' ? ['turn-start'] : ['turn-start', 'turn-complete'],
        );
    });

    it('cancels host-owned current-session interactions on every accepted native turn terminal', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const onTurnTerminal = vi.fn(async (
            _event: Extract<
                AgentSessionRuntimeEvent,
                { kind: 'turn-complete' | 'turn-failed' | 'turn-cancelled' }
            >,
        ) => undefined);
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            { onTurnTerminal },
        );
        runtime.subscribeRuntimeEvents(() => undefined);
        const publish = (event: AgentSessionRuntimeEvent): void => {
            for (const listener of listeners) listener(event);
        };
        let sequence = 0;
        for (const terminal of ['turn-complete', 'turn-failed', 'turn-cancelled'] as const) {
            const turnId = `turn-${terminal}`;
            publish({
                sequence: ++sequence,
                sessionId: 'session-1',
                emittedAtMs: sequence,
                kind: 'turn-start',
                turnId,
                startedBy: 'provider',
            });
            publish(terminal === 'turn-complete'
                ? {
                    sequence: ++sequence,
                    sessionId: 'session-1',
                    emittedAtMs: sequence,
                    kind: terminal,
                    turnId,
                }
                : terminal === 'turn-failed'
                    ? {
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: terminal,
                        turnId,
                        diagnostic: { code: 'provider_failure', severity: 'error' },
                    }
                    : {
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: terminal,
                        turnId,
                        cause: 'user',
                    });
        }

        await vi.waitFor(() => expect(onTurnTerminal).toHaveBeenCalledTimes(3));
        expect(onTurnTerminal.mock.calls.map(([event]) => [event.kind, event.turnId])).toEqual([
            ['turn-complete', 'turn-turn-complete'],
            ['turn-failed', 'turn-turn-failed'],
            ['turn-cancelled', 'turn-turn-cancelled'],
        ]);
    });

    it('keeps Queue V2 localId correlation one-to-one and forwards only exact native custody evidence', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        const canonicalEvents: AgentSessionRuntimeEvent[] = [];
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));
        runtime.subscribeRuntimeEvents((event) => {
            if ('kind' in event) canonicalEvents.push(event);
        });

        await expect(runtime.sendTurnPrompt(
            'hello',
            {
                localId: 'queue-local-1',
                localIds: ['queue-local-1'],
                turnId: 'turn-1',
                userMessageSeq: 41,
                userMessageSeqs: [41],
            },
        )).resolves.toBeUndefined();
        expect(send).toHaveBeenCalledWith({
            inputIds: ['queue-local-1'],
            input: { text: 'hello' },
            delivery: { kind: 'newTurn', turnId: 'turn-1' },
        });
        await expect(runtime.sendTurnPrompt('duplicate before native custody settles', {
            localId: 'queue-local-1', turnId: 'turn-1',
        })).rejects.toThrow('cannot reuse an in-flight Queue localId');
        expect(send).toHaveBeenCalledOnce();

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'cross-session',
                emittedAtMs: 1,
                kind: 'input-rejected',
                inputIds: ['queue-local-1'],
                diagnostic: { code: 'cross_session_rejection', severity: 'error' },
                retryable: false,
            });
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'input-accepted',
                inputIds: ['foreign-local-id'],
                delivery: { kind: 'newTurn', turnId: 'turn-1' },
            });
            listener({
                sequence: 3,
                sessionId: 'session-1',
                emittedAtMs: 3,
                kind: 'input-accepted',
                inputIds: ['queue-local-1'],
                delivery: { kind: 'newTurn', turnId: 'turn-1' },
            });
            listener({
                sequence: 4,
                sessionId: 'session-1',
                emittedAtMs: 4,
                kind: 'input-accepted',
                inputIds: ['queue-local-1'],
                delivery: { kind: 'newTurn', turnId: 'turn-1' },
            });
            listener({
                sequence: 5,
                sessionId: 'session-1',
                emittedAtMs: 5,
                kind: 'input-custody-unknown',
                inputIds: ['queue-local-1'],
                issue: { code: 'stale_after_acceptance', severity: 'error' },
            });
            listener({
                sequence: 6,
                sessionId: 'session-1',
                emittedAtMs: 6,
                kind: 'input-custody-unknown',
                inputIds: ['foreign-local-id'],
                issue: { code: 'foreign', severity: 'error' },
            });
        }

        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: 'queue-local-1',
            acceptedAtMs: 3,
            userMessageSeq: 41,
            userMessageSeqs: [41],
            delivery: { kind: 'newTurn', turnId: 'turn-1' },
        }]);
        expect(canonicalEvents).not.toContainEqual(expect.objectContaining({
            kind: 'input-accepted',
            delivery: { kind: 'newTurn', turnId: 'conflicting-turn' },
        }));
        expect(warn).toHaveBeenCalledWith(
            '[NativeAgentSession] rejected conflicting Queue correlation evidence',
            expect.objectContaining({ code: 'agent_runtime_input_correlation_conflict' }),
        );

        await expect(runtime.sendTurnPrompt(
            'must not aggregate Queue rows',
            {
                localId: 'queue-local-2',
                localIds: ['queue-local-2', 'queue-local-3'],
                turnId: 'turn-2',
            },
        )).rejects.toThrow('exactly one Queue localId');
        expect(send).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('publishes exact native provider evidence through the canonical delivery outcome', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt('hello', {
            localId: 'queue-local-acceptance',
            turnId: 'turn-acceptance',
        })).resolves.toBeUndefined();
        expect(send).toHaveBeenCalledWith({
            inputIds: ['queue-local-acceptance'],
            input: { text: 'hello' },
            delivery: { kind: 'newTurn', turnId: 'turn-acceptance' },
        });
        // Native `send()` admitting transport custody is not provider acceptance.
        expect(deliveryOutcomes).toEqual([]);

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: ['foreign-local-id'],
                delivery: { kind: 'newTurn', turnId: 'turn-acceptance' },
            });
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'input-accepted',
                inputIds: ['queue-local-acceptance'],
                delivery: { kind: 'newTurn', turnId: 'turn-acceptance' },
            });
            listener({
                sequence: 3,
                sessionId: 'session-1',
                emittedAtMs: 3,
                kind: 'input-accepted',
                inputIds: ['queue-local-acceptance'],
                delivery: { kind: 'newTurn', turnId: 'turn-acceptance' },
            });
        }

        expect(deliveryOutcomes).toContainEqual(expect.objectContaining({
            type: 'input-accepted',
            localId: 'queue-local-acceptance',
        }));
        for (const listener of listeners) {
            listener({
                sequence: 4,
                sessionId: 'session-1',
                emittedAtMs: 4,
                kind: 'turn-start',
                turnId: 'turn-acceptance',
                startedBy: 'host',
            });
        }

        await expect(runtime.steerInFlightTurn('follow up', {
            localId: 'queue-local-steer-acceptance',
        })).resolves.toBeUndefined();
        expect(send).toHaveBeenLastCalledWith({
            inputIds: ['queue-local-steer-acceptance'],
            input: { text: 'follow up' },
            delivery: { kind: 'steer', turnId: 'turn-acceptance' },
        });
        expect(deliveryOutcomes).not.toContainEqual(expect.objectContaining({
            localId: 'queue-local-steer-acceptance',
        }));

        for (const listener of listeners) {
            listener({
                sequence: 5,
                sessionId: 'session-1',
                emittedAtMs: 5,
                kind: 'input-accepted',
                inputIds: ['queue-local-steer-acceptance'],
                delivery: { kind: 'steer', turnId: 'turn-acceptance' },
            });
        }
        expect(deliveryOutcomes).toContainEqual(expect.objectContaining({
            type: 'input-accepted',
            localId: 'queue-local-steer-acceptance',
        }));
    });

    it('preserves a nonblank opaque Queue localId through native send and typed acceptance', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));
        const opaqueLocalId = ' queue-local-opaque ';

        await expect(runtime.sendTurnPrompt(
            'opaque prompt',
            { localId: opaqueLocalId, userMessageSeq: 42 },
        )).resolves.toBeUndefined();
        expect(send).toHaveBeenCalledWith({
            inputIds: [opaqueLocalId],
            input: { text: 'opaque prompt' },
            delivery: {
                kind: 'newTurn',
                turnId: expect.stringMatching(/^native-turn-[0-9a-f-]+-1$/),
            },
        });
        const turnId = send.mock.calls[0]?.[0].delivery.turnId;
        expect(turnId).toEqual(expect.any(String));
        if (typeof turnId !== 'string') throw new Error('expected native fallback turn id');

        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'input-accepted',
                inputIds: [opaqueLocalId],
                delivery: { kind: 'newTurn', turnId },
            });
        }
        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: opaqueLocalId,
            acceptedAtMs: 1,
            userMessageSeq: 42,
            delivery: { kind: 'newTurn', turnId },
        }]);

        await expect(runtime.sendTurnPrompt(
            'blank prompt id',
            { localId: '   ', turnId: 'turn-blank' },
        )).rejects.toThrow('exactly one Queue localId');
        expect(send).toHaveBeenCalledOnce();
    });

    it('keeps fallback turn identities unique across runtime incarnations of one session', async () => {
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        const session: AgentSessionRuntime = {
            send,
            watch: () => ({ dispose: () => {} }),
            dispose: vi.fn(),
        };
        const firstRuntime = createNativeAgentSessionOperations(session, 'session-1');
        const replacementRuntime = createNativeAgentSessionOperations(session, 'session-1');

        await firstRuntime.sendTurnPrompt('first prompt', { localId: 'queue-local-1' });
        await replacementRuntime.sendTurnPrompt('replacement prompt', { localId: 'queue-local-2' });

        const firstDelivery = send.mock.calls[0]?.[0].delivery;
        const replacementDelivery = send.mock.calls[1]?.[0].delivery;
        expect(firstDelivery).toEqual(expect.objectContaining({ kind: 'newTurn' }));
        expect(replacementDelivery).toEqual(expect.objectContaining({ kind: 'newTurn' }));
        expect(replacementDelivery?.turnId).not.toBe(firstDelivery?.turnId);
    });

    it('settles synchronous native custody loss exactly once when send then throws', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-custody-unknown',
                    inputIds: request.inputIds,
                    issue: { code: 'native_process_lost', severity: 'error' },
                });
            }
            throw new Error('native process lost after write');
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'write then lose process',
            { localId: 'queue-local-loss', turnId: 'turn-loss' },
        )).rejects.toThrow('native process lost after write');

        expect(deliveryOutcomes).toEqual([{
            type: 'input-custody-unknown',
            localId: 'queue-local-loss',
            userMessageSeq: null,
            issue: { code: 'native_process_lost', severity: 'error' },
        }]);
    });

    it('keeps synchronous new-turn custody uncertainty authoritative when send returns unavailable', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-custody-unknown',
                    inputIds: request.inputIds,
                    issue: { code: 'native_outcome_unknown', severity: 'warning' },
                });
            }
            return {
                status: 'unavailable',
                diagnostic: { code: 'native_unavailable', severity: 'warning' },
                retryable: true,
            };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'custody becomes unknown',
            { localId: 'queue-local-new-turn-unknown', turnId: 'turn-new-turn-unknown' },
        )).rejects.toThrow("rejected prompt with status 'unavailable'");

        expect(deliveryOutcomes).toEqual([{
            type: 'input-custody-unknown',
            localId: 'queue-local-new-turn-unknown',
            userMessageSeq: null,
            issue: { code: 'native_outcome_unknown', severity: 'warning' },
        }]);
    });

    it('restores the preceding steer witness when custody becomes unknown', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let readActiveTurnAdmissionWitness:
            (() => NativeAgentNewTurnAdmissionWitness | null)
            | null = null;
        let sequence = 0;
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            if (request.delivery.kind === 'newTurn') {
                for (const listener of listeners) {
                    listener({
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: 'input-accepted',
                        inputIds: request.inputIds,
                        delivery: request.delivery,
                    });
                    listener({
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: 'turn-start',
                        turnId: request.delivery.turnId,
                        startedBy: 'host',
                    });
                }
                return { status: 'admitted' };
            }
            for (const listener of listeners) {
                listener({
                    sequence: ++sequence,
                    sessionId: 'session-1',
                    emittedAtMs: sequence,
                    kind: 'input-custody-unknown',
                    inputIds: request.inputIds,
                    issue: { code: 'native_steer_outcome_unknown', severity: 'warning' },
                });
            }
            return {
                status: 'unavailable',
                diagnostic: { code: 'native_steer_unavailable', severity: 'warning' },
                retryable: true,
            };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            undefined,
            (reader) => {
                readActiveTurnAdmissionWitness = reader;
            },
        );
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await runtime.sendTurnPrompt(
            'start turn before steer',
            {
                localId: 'queue-local-start',
                turnId: 'turn-steer-unknown',
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'yolo',
                },
            },
        );
        await expect(runtime.steerInFlightTurn(
            'steer with unknown custody',
            {
                localId: 'queue-local-steer-unknown',
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'read-only',
                },
            },
        )).rejects.toThrow("rejected steer with status 'unavailable'");

        expect(send.mock.calls[1]?.[0]).toMatchObject({
            inputIds: ['queue-local-steer-unknown'],
            delivery: { kind: 'steer', turnId: 'turn-steer-unknown' },
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'read-only',
            },
        });

        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: 'queue-local-start',
            acceptedAtMs: 1,
            userMessageSeq: null,
            delivery: { kind: 'newTurn', turnId: 'turn-steer-unknown' },
        }, {
            type: 'input-custody-unknown',
            localId: 'queue-local-steer-unknown',
            userMessageSeq: null,
            issue: { code: 'native_steer_outcome_unknown', severity: 'warning' },
        }]);
        expect(requireActiveTurnAdmissionWitnessReader(
            readActiveTurnAdmissionWitness,
        )()).toEqual({
            inputId: 'queue-local-start',
            turnId: 'turn-steer-unknown',
            userMessageSeq: null,
            userMessageSeqs: [],
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'yolo',
            },
        });
    });

    it('restores the preceding steer witness when native send throws before custody can be observed', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let readActiveTurnAdmissionWitness:
            (() => NativeAgentNewTurnAdmissionWitness | null)
            | null = null;
        let sequence = 0;
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            if (request.delivery.kind === 'newTurn') {
                for (const listener of listeners) {
                    listener({
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: 'input-accepted',
                        inputIds: request.inputIds,
                        delivery: request.delivery,
                    });
                    listener({
                        sequence: ++sequence,
                        sessionId: 'session-1',
                        emittedAtMs: sequence,
                        kind: 'turn-start',
                        turnId: request.delivery.turnId,
                        startedBy: 'host',
                    });
                }
                return { status: 'admitted' };
            }
            throw new Error('native steer write lost');
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            undefined,
            (reader) => {
                readActiveTurnAdmissionWitness = reader;
            },
        );
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await runtime.sendTurnPrompt(
            'start turn before failed steer',
            {
                localId: 'queue-local-steer-throw-start',
                turnId: 'turn-steer-throw',
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'yolo',
                },
            },
        );
        await expect(runtime.steerInFlightTurn(
            'steer whose write outcome is unknown',
            {
                localId: 'queue-local-steer-throw',
                causalPermissionAuthority: {
                    kind: 'admittedSessionInputV1',
                    admittedPermissionCeiling: 'read-only',
                },
            },
        )).rejects.toThrow('native steer write lost');

        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: 'queue-local-steer-throw-start',
            acceptedAtMs: 1,
            userMessageSeq: null,
            delivery: { kind: 'newTurn', turnId: 'turn-steer-throw' },
        }, {
            type: 'input-custody-unknown',
            localId: 'queue-local-steer-throw',
            userMessageSeq: null,
            issue: { code: 'native_send_outcome_unknown', severity: 'error' },
        }]);
        expect(requireActiveTurnAdmissionWitnessReader(
            readActiveTurnAdmissionWitness,
        )()).toEqual({
            inputId: 'queue-local-steer-throw-start',
            turnId: 'turn-steer-throw',
            userMessageSeq: null,
            userMessageSeqs: [],
            causalPermissionAuthority: {
                kind: 'admittedSessionInputV1',
                admittedPermissionCeiling: 'yolo',
            },
        });
    });

    it('preserves native delivery-failed evidence and duplicate risk for the exact Queue localId', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'input-delivery-failed',
                    inputIds: request.inputIds,
                    delivery: request.delivery.kind === 'newTurn'
                        ? request.delivery
                        : { kind: 'newTurn', turnId: request.delivery.turnId },
                    issue: { code: 'native_delivery_failed_after_effect', severity: 'error' },
                    duplicateRisk: 'likely',
                });
            }
            return { status: 'admitted' };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'delivery outcome failed',
            { localId: 'queue-local-delivery-failed', turnId: 'turn-delivery-failed' },
        )).resolves.toBeUndefined();

        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: 'queue-local-delivery-failed',
            acceptedAtMs: 1,
            userMessageSeq: null,
            delivery: { kind: 'newTurn', turnId: 'turn-delivery-failed' },
        }, {
            type: 'input-delivery-failed',
            localId: 'queue-local-delivery-failed',
            userMessageSeq: null,
            delivery: { kind: 'newTurn', turnId: 'turn-delivery-failed' },
            issue: { code: 'native_delivery_failed_after_effect', severity: 'error' },
            duplicateRisk: 'likely',
        }]);
    });

    it('keeps disposal before native dispatch distinct from an uncertain native send', async () => {
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
        let admissionSignal: AbortSignal | undefined;
        const runtime = createNativeAgentSessionOperations({ send, watch: () => ({ dispose() {} }), dispose: async () => {} },
            'session-1', undefined, undefined, undefined, undefined, undefined, undefined, undefined, [], undefined, undefined,
            async (_witness, { signal }) => {
                admissionSignal = signal;
                return await new Promise<never>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
            });
        const outcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome(outcome => outcomes.push(outcome));
        const sending = runtime.sendTurnPrompt('initial marker', { localId: 'initial-input', turnId: 'initial-turn' });
        const rejected = expect(sending).rejects.toThrow('retired before dispatch');
        await vi.waitFor(() => expect(admissionSignal).toBeDefined());
        await runtime.resetOrDisposeRuntime('host_shutdown');
        await rejected;
        expect(send).not.toHaveBeenCalled();
        expect(outcomes).toEqual([expect.objectContaining({ type: 'input-rejected-before-provider', localId: 'initial-input',
            reason: 'host_retired_before_dispatch', retryable: true, retireLocalCustodyAfterDurableBlock: true })]);
    });

    it('publishes unresolved input custody before waiting for native disposal', async () => {
        let releaseDispose = () => {};
        const nativeDisposal = new Promise<void>((resolve) => { releaseDispose = resolve; });
        const session: AgentSessionRuntime = {
            send: async () => ({ status: 'admitted' }),
            watch: () => ({ dispose() {} }),
            dispose: vi.fn(async () => await nativeDisposal),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));
        await runtime.sendTurnPrompt('waiting at native trust', {
            localId: 'queue-local-dispose-pending', turnId: 'turn-dispose-pending',
        });

        const disposing = runtime.resetOrDisposeRuntime('session_closed');
        try {
            await vi.waitFor(() => expect(session.dispose).toHaveBeenCalledOnce());
            expect(deliveryOutcomes).toEqual([{
                type: 'input-custody-unknown',
                localId: 'queue-local-dispose-pending',
                userMessageSeq: null,
                issue: { code: 'native_runtime_disposed_with_input_in_flight', severity: 'warning' },
            }]);
        } finally {
            releaseDispose();
            await disposing;
        }
        expect(deliveryOutcomes).toHaveLength(1);
    });

    it('does not downgrade accepted native input to custody-unknown during disposal', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
            }
            return { status: 'admitted' };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await runtime.sendTurnPrompt(
            'accepted before reset',
            { localId: 'queue-local-accepted-reset', turnId: 'turn-accepted-reset' },
        );
        await runtime.resetOrDisposeRuntime();

        expect(deliveryOutcomes).toEqual([{
            type: 'input-accepted',
            localId: 'queue-local-accepted-reset',
            acceptedAtMs: 1,
            userMessageSeq: null,
            delivery: { kind: 'newTurn', turnId: 'turn-accepted-reset' },
        }]);
    });

    it('preserves exact correlation from nonterminal uncertainty to later canonical rejection', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-custody-unknown',
                    inputIds: request.inputIds,
                    issue: { code: 'native_outcome_temporarily_unknown', severity: 'warning' },
                });
            }
            return {
                status: 'rejected',
                diagnostic: { code: 'native_definitive_rejection', severity: 'error' },
                retryable: false,
            };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'uncertain then rejected',
            { localId: 'queue-local-uncertain-rejected', turnId: 'turn-uncertain-rejected' },
        )).rejects.toThrow("rejected prompt with status 'rejected'");
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).rejects.toThrow('did not complete');

        expect(deliveryOutcomes).toEqual([{
            type: 'input-custody-unknown',
            localId: 'queue-local-uncertain-rejected',
            userMessageSeq: null,
            issue: { code: 'native_outcome_temporarily_unknown', severity: 'warning' },
        }]);

        for (const listener of listeners) {
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'input-rejected',
                inputIds: ['queue-local-uncertain-rejected'],
                diagnostic: { code: 'native_definitive_rejection', severity: 'error' },
                retryable: false,
            });
        }
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).resolves.toBeUndefined();

        expect(deliveryOutcomes).toEqual([{
            type: 'input-custody-unknown',
            localId: 'queue-local-uncertain-rejected',
            userMessageSeq: null,
            issue: { code: 'native_outcome_temporarily_unknown', severity: 'warning' },
        }, {
            type: 'input-rejected',
            localId: 'queue-local-uncertain-rejected',
            userMessageSeq: null,
            diagnostic: { code: 'native_definitive_rejection', severity: 'error' },
            retryable: false,
        }]);
    });

    it('settles synchronous native rejection exactly once when send also returns rejected', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested', turnId: request.turnId,
        }));
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-rejected',
                    inputIds: request.inputIds,
                    diagnostic: { code: 'native_rejected', severity: 'error' },
                    retryable: false,
                });
            }
            return {
                status: 'rejected',
                diagnostic: { code: 'native_rejected', severity: 'error' },
                retryable: false,
            };
        });
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'reject before write',
            { localId: 'queue-local-rejected', turnId: 'turn-rejected' },
        )).rejects.toSatisfy(error => isRuntimeTurnFailureAlreadySurfaced(error) && (error as Error).message === 'native_rejected');
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).resolves.toBeUndefined();
        await runtime.cancelTurn();
        expect(cancel).not.toHaveBeenCalled();

        expect(deliveryOutcomes).toEqual([{
            type: 'input-rejected',
            localId: 'queue-local-rejected',
            userMessageSeq: null,
            diagnostic: { code: 'native_rejected', severity: 'error' },
            retryable: false,
        }]);

        for (const listener of listeners) {
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'input-rejected',
                inputIds: ['queue-local-rejected'],
                diagnostic: { code: 'native_rejected', severity: 'error' },
                retryable: false,
            });
        }
        expect(deliveryOutcomes).toHaveLength(2);
        expect(deliveryOutcomes[1]).toEqual(deliveryOutcomes[0]);

        runtime.beginTurnLifecycle();
        for (const listener of listeners) {
            listener({
                sequence: 3,
                sessionId: 'session-1',
                emittedAtMs: 3,
                kind: 'input-rejected',
                inputIds: ['queue-local-rejected'],
                diagnostic: { code: 'native_rejected', severity: 'error' },
                retryable: false,
            });
        }
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).rejects.toThrow('did not complete');
    });

    it('preserves retryable native pre-effect rejection for Queue-owned disposition', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-rejected',
                    inputIds: request.inputIds,
                    diagnostic: { code: 'native_temporarily_unavailable', severity: 'warning' },
                    retryable: true,
                });
            }
            return {
                status: 'unavailable',
                diagnostic: { code: 'native_temporarily_unavailable', severity: 'warning' },
                retryable: true,
            };
        });
        const session: AgentSessionRuntime = {
            send,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push(outcome));

        await expect(runtime.sendTurnPrompt(
            'retry later',
            { localId: 'queue-local-retryable', turnId: 'turn-retryable' },
        )).rejects.toSatisfy(error => isRuntimeTurnFailureAlreadySurfaced(error) && (error as Error).message === 'native_temporarily_unavailable');
        expect(deliveryOutcomes).toEqual([{
            type: 'input-rejected',
            localId: 'queue-local-retryable',
            userMessageSeq: null,
            diagnostic: { code: 'native_temporarily_unavailable', severity: 'warning' },
            retryable: true,
        }]);
    });

    it('cancels with the exact active native turn id instead of a private sentinel', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            return { status: 'admitted' };
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested',
            turnId: request.turnId,
        }));
        const watch = vi.fn<AgentSessionRuntime['watch']>((listener) => {
            listeners.add(listener);
            return { dispose: () => { listeners.delete(listener); } };
        });
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch,
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        await runtime.sendTurnPrompt(
            'wait for cancel',
            { localId: 'queue-local-cancel', turnId: 'turn-cancel' },
        );

        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(cancel.mock.calls[0]?.[0]).toEqual({ turnId: 'turn-cancel', reason: 'user' });
    });

    it.each([
        ['requested', { status: 'requested' as const, turnId: 'turn-cancel' }],
        ['notRunning', { status: 'notRunning' as const }],
    ] as const)('settles a provider %s cancellation result as host success without surfacing an error', async (_status, cancelResult) => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let sequence = 0;
        const emitCompletion = (turnId: string) => {
            for (const listener of listeners) {
                listener({ kind: 'turn-complete', turnId, sequence: ++sequence, sessionId: 'session-1', emittedAtMs: sequence });
            }
        };
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: ++sequence,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: ++sequence,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            return { status: 'admitted' };
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async () => cancelResult);
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const terminalEvents: Array<{ kind: string; turnId: string }> = [];
        runtime.subscribeRuntimeEvents(event => {
            if (event.kind === 'turn-cancelled' || event.kind === 'turn-complete') {
                terminalEvents.push({ kind: event.kind, turnId: event.turnId });
            }
        });
        runtime.beginTurnLifecycle();
        await runtime.sendTurnPrompt(
            'wait for cancel',
            { localId: `queue-local-cancel-${cancelResult.status}`, turnId: 'turn-cancel' },
        );

        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(cancel.mock.calls[0]?.[0]).toEqual({ turnId: 'turn-cancel', reason: 'user' });
        if (cancelResult.status === 'requested') {
            expect(terminalEvents).toEqual([]);
            return;
        }
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 100 })).resolves.toBeUndefined();
        expect(terminalEvents).toEqual([{ kind: 'turn-cancelled', turnId: 'turn-cancel' }]);

        runtime.beginTurnLifecycle();
        await runtime.sendTurnPrompt('next message', { localId: 'queue-next', turnId: 'turn-next' });
        emitCompletion('turn-cancel');
        emitCompletion('turn-next');
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 100 })).resolves.toBeUndefined();
        expect(terminalEvents).toEqual([
            { kind: 'turn-cancelled', turnId: 'turn-cancel' },
            { kind: 'turn-complete', turnId: 'turn-next' },
        ]);
    });

    it('propagates a provider cancellation unavailability as a host error', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            return { status: 'admitted' };
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async () => ({
            status: 'unavailable',
            diagnostic: {
                code: 'native_cancel_unavailable',
                severity: 'error',
                message: 'provider cancel unavailable',
            },
        }));
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        await runtime.sendTurnPrompt(
            'wait for cancel failure',
            { localId: 'queue-local-cancel-unavailable', turnId: 'turn-cancel' },
        );

        await expect(runtime.cancelTurn()).rejects.toThrow('provider cancel unavailable');
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it.each(['before', 'after'] as const)('cancels the admitted turn when notRunning arrives %s its start', async (replyOrder) => {
        let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
        let running = false;
        let resolvePendingCancel: (() => void) | undefined;
        const runtime = createNativeAgentSessionOperations({
            async send(request) {
                listener?.({
                    kind: 'input-accepted', sequence: 1, sessionId: 'session-1', emittedAtMs: 1,
                    inputIds: request.inputIds, delivery: request.delivery,
                });
                return { status: 'admitted' };
            },
            async cancel(request) {
                if (!running) {
                    if (replyOrder === 'after') {
                        await new Promise<void>(resolve => { resolvePendingCancel = resolve; });
                    }
                    return { status: 'notRunning' };
                }
                listener?.({
                    kind: 'turn-cancelled', sequence: 3, sessionId: 'session-1', emittedAtMs: 3,
                    turnId: request.turnId, cause: request.reason,
                });
                return { status: 'requested', turnId: request.turnId };
            },
            watch(onEvent) {
                listener = onEvent;
                return { dispose() { listener = undefined; } };
            },
            dispose() {},
        }, 'session-1');
        const events: string[] = [];
        runtime.subscribeRuntimeEvents(event => events.push(event.kind));
        runtime.beginTurnLifecycle();
        await runtime.sendTurnPrompt('admitted message', { localId: 'queue-pending-stop', turnId: 'turn-pending-stop' });

        const stop = runtime.cancelTurn();
        if (replyOrder === 'before') await stop;
        expect(events).toEqual(['input-accepted']);

        running = true;
        listener?.({
            kind: 'turn-start', sequence: 2, sessionId: 'session-1', emittedAtMs: 2,
            turnId: 'turn-pending-stop', startedBy: 'host',
        });
        resolvePendingCancel?.();
        await stop;
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 100 })).resolves.toBeUndefined();
        expect(events).toEqual(['input-accepted', 'turn-start', 'turn-cancelled']);
    });

    it('does not offer cancellation when the Agent declaration omits it', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            return { status: 'admitted' };
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested',
            turnId: request.turnId,
        }));
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            {
                context: {} as AgentSessionRuntimeContext,
                cwd: '/repo',
                connectedAccounts: [],
                capabilities: {
                    open: ['create'],
                    delivery: ['newTurn'],
                    cancel: false,
                },
            },
        );
        await runtime.sendTurnPrompt(
            'wait without cancellation',
            { localId: 'queue-local-no-cancel', turnId: 'turn-no-cancel' },
        );

        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).not.toHaveBeenCalled();
    });

    it('cancels the exact pending new-turn id before provider acknowledgement', async () => {
        let resolveSend: ((result: { status: 'admitted' }) => void) | null = null;
        const send = vi.fn<AgentSessionRuntime['send']>(() => new Promise((resolve) => {
            resolveSend = resolve;
        }));
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => {
            resolveSend?.({ status: 'admitted' });
            return { status: 'requested', turnId: request.turnId };
        });
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        const sending = runtime.sendTurnPrompt(
            'cancel before acknowledgement',
            { localId: 'queue-local-pre-ack', turnId: 'turn-pre-ack' },
        );

        await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        await expect(sending).resolves.toBeUndefined();
        expect(cancel).toHaveBeenCalledTimes(1);
        expect(cancel.mock.calls[0]?.[0]).toEqual({ turnId: 'turn-pre-ack', reason: 'user' });
    });

    it.each([false, true])('settles a reset refusal terminally while parking unavailable admission (reset=%s)', async reset => {
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({
            status: 'admitted',
        }));
        const runtime = createNativeAgentSessionOperations(
            {
                send,
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            },
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            async () => {
                throw Object.assign(createNativeAgentSessionEffectBoundaryError(
                    'authority_unavailable_before_effect',
                ), reset ? { failureCause: { code: 'team_credential_binding_not_current',
                    phase: 'turn_start', failureReason: 'unknown', retryable: true } } : {});
            },
        );
        const deliveryOutcomes: unknown[] = [];
        runtime.setOnPromptDeliveryOutcome((outcome) => {
            deliveryOutcomes.push(outcome);
        });

        await expect(runtime.sendTurnPrompt(
            'admit me',
            {
                localId: 'queue-local-admission-unavailable',
                turnId: 'turn-admission-unavailable',
                userMessageSeq: 42,
                userMessageSeqs: [42],
            },
        )).rejects.toMatchObject({
            kind: 'authority_unavailable_before_effect',
        });

        expect(deliveryOutcomes).toEqual([{
            type: 'input-rejected-before-provider',
            localId: 'queue-local-admission-unavailable',
            userMessageSeq: 42,
            userMessageSeqs: [42],
            reason: reset ? 'team_credential_binding_not_current' : 'provider_unavailable_before_acceptance',
            diagnostic: {
                code: reset ? 'team_credential_binding_not_current' : 'daemon_turn_admission_unavailable',
                severity: 'error',
            },
            retryable: !reset,
            retireLocalCustodyAfterDurableBlock: true,
        }]);
        expect(send).not.toHaveBeenCalled();
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).resolves.toBeUndefined();
    });

    it('aborts in-flight daemon admission and never crosses the Provider boundary after cancellation', async () => {
        const observedDelivery = vi.fn();
        const send = vi.fn<AgentSessionRuntime['send']>(async () => ({
            status: 'admitted',
        }));
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(
            async (request) => ({
                status: 'requested',
                turnId: request.turnId,
            }),
        );
        let admissionSignal: AbortSignal | null = null;
        const authorizeNewTurn = vi.fn(
            async (
                witness: NativeAgentNewTurnAdmissionWitness,
                options: Readonly<{ signal: AbortSignal }>,
            ) => {
                if (witness.inputId !== 'queue-local-admission') return { status: 'admitted' as const };
                admissionSignal = options.signal;
                await new Promise<never>((_resolve, reject) => {
                    options.signal.addEventListener(
                        'abort',
                        () => reject(options.signal.reason),
                        { once: true },
                    );
                });
                return { status: 'admitted' as const };
            },
        );
        const runtime = createNativeAgentSessionOperations(
            {
                send,
                cancel,
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            },
            'session-1',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            [],
            undefined,
            undefined,
            authorizeNewTurn,
        );
        runtime.setOnPromptDeliveryOutcome(observedDelivery);
        const sending = runtime.sendTurnPrompt(
            'cancel during admission',
            {
                localId: 'queue-local-admission',
                turnId: 'turn-admission',
                userMessageSeq: 42,
            },
        );

        await vi.waitFor(() => expect(admissionSignal).not.toBeNull());
        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        await expect(sending).rejects.toMatchObject({ name: 'AbortError' });
        expect((admissionSignal as AbortSignal | null)?.aborted)
            .toBe(true);
        expect(send).not.toHaveBeenCalled();
        expect(cancel).not.toHaveBeenCalled();
        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).resolves.toBeUndefined();
        await runtime.cancelTurn();
        expect(observedDelivery.mock.calls).toEqual([[{
            type: 'input-rejected',
            localId: 'queue-local-admission',
            userMessageSeq: 42,
            diagnostic: { code: 'input_stopped_before_read', severity: 'warning' },
            retryable: false,
        }]]);

        await runtime.sendTurnPrompt('next message', { localId: 'queue-next', turnId: 'turn-next' });
        expect(send.mock.calls.map(([request]) => request.inputIds)).toEqual([['queue-next']]);
    });

    it('does not resurrect a synchronously terminal native turn after send resolves', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
                listener({
                    sequence: 3,
                    sessionId: 'session-1',
                    emittedAtMs: 3,
                    kind: 'turn-complete',
                    turnId: request.delivery.turnId,
                });
            }
            return { status: 'admitted' };
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested',
            turnId: request.turnId,
        }));
        const watch = vi.fn<AgentSessionRuntime['watch']>((listener) => {
            listeners.add(listener);
            return { dispose: () => { listeners.delete(listener); } };
        });
        const session: AgentSessionRuntime = {
            send,
            cancel,
            watch,
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');

        await runtime.sendTurnPrompt(
            'complete synchronously',
            { localId: 'queue-local-complete', turnId: 'turn-complete' },
        );

        await expect(runtime.waitForTurnCompletion({ timeoutMs: 10 })).resolves.toBeUndefined();
        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).not.toHaveBeenCalled();
    });

    it('preserves a turn completion deadline beyond the native timer frontier', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        runtime.subscribeRuntimeEvents(() => undefined);
        runtime.beginTurnLifecycle();
        let outcome = 'pending';
        const completion = runtime.waitForTurnCompletion({ timeoutMs: 2_147_483_648 }).then(
            () => { outcome = 'completed'; },
            () => { outcome = 'timed-out'; },
        );
        try {
            await new Promise((resolve) => setTimeout(resolve, 25));
            expect(outcome).toBe('pending');
            for (const listener of listeners) {
                listener({ sequence: 1, sessionId: 'session-1', emittedAtMs: 1,
                    kind: 'turn-start', turnId: 'long-deadline-turn', startedBy: 'provider' });
                listener({ sequence: 2, sessionId: 'session-1', emittedAtMs: 2,
                    kind: 'turn-complete', turnId: 'long-deadline-turn' });
            }
            await completion;
            expect(outcome).toBe('completed');
        } finally {
            await runtime.resetOrDisposeRuntime('session_closed');
        }
    });

    it('treats an explicit completion timeout as a waiter deadline without terminalizing the turn', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');
        runtime.subscribeRuntimeEvents(() => undefined);
        runtime.beginTurnLifecycle();

        await expect(runtime.waitForTurnCompletion({ timeoutMs: 1 }))
            .rejects.toThrow('did not complete within 1ms');

        const completion = runtime.waitForTurnCompletion();
        for (const listener of listeners) {
            listener({
                sequence: 1,
                sessionId: 'session-1',
                emittedAtMs: 1,
                kind: 'turn-start',
                turnId: 'turn-after-observation-timeout',
                startedBy: 'provider',
            });
            listener({
                sequence: 2,
                sessionId: 'session-1',
                emittedAtMs: 2,
                kind: 'turn-complete',
                turnId: 'turn-after-observation-timeout',
            });
        }

        await expect(completion).resolves.toBeUndefined();
    });

    it('does not resurrect a turn when an admitted send resolves after disposal', async () => {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let resolveSend: ((result: { status: 'admitted' }) => void) | null = null;
        let retainedListener: ((event: AgentSessionRuntimeEvent) => void) | null = null;
        const send = vi.fn<AgentSessionRuntime['send']>(async (request) => {
            if (resolveSend) return { status: 'admitted' };
            for (const listener of listeners) {
                listener({
                    sequence: 1,
                    sessionId: 'session-1',
                    emittedAtMs: 1,
                    kind: 'input-accepted',
                    inputIds: request.inputIds,
                    delivery: request.delivery,
                });
                listener({
                    sequence: 2,
                    sessionId: 'session-1',
                    emittedAtMs: 2,
                    kind: 'turn-start',
                    turnId: request.delivery.turnId,
                    startedBy: 'host',
                });
            }
            return await new Promise<{ status: 'admitted' }>((resolve) => {
                resolveSend = resolve;
            });
        });
        const cancel = vi.fn<NonNullable<AgentSessionRuntime['cancel']>>(async (request) => ({
            status: 'requested',
            turnId: request.turnId,
        }));
        const watch = vi.fn<AgentSessionRuntime['watch']>((listener) => {
            retainedListener = listener;
            listeners.add(listener);
            return { dispose: () => { listeners.delete(listener); } };
        });
        const session: AgentSessionRuntime = { send, cancel, watch, dispose: vi.fn() };
        const runtime = createNativeAgentSessionOperations(session, 'session-1');

        const sendPromise = runtime.sendTurnPrompt(
            'resolve after dispose',
            { localId: 'queue-local-dispose-race', turnId: 'turn-dispose-race' },
        );
        await vi.waitFor(() => expect(resolveSend).not.toBeNull());
        await runtime.resetOrDisposeRuntime('session_closed');
        (resolveSend as ((value: { status: 'admitted' }) => void) | null)?.({ status: 'admitted' });
        await expect(sendPromise).resolves.toBeUndefined();

        await expect(runtime.cancelTurn()).resolves.toBeUndefined();
        expect(cancel).not.toHaveBeenCalled();
        await expect(runtime.sendTurnPrompt(
            'must not dispatch after dispose',
            { localId: 'queue-local-after-dispose', turnId: 'turn-after-dispose' },
        )).rejects.toThrow('ended, disposing, or disposed');
        expect(send).toHaveBeenCalledOnce();
        runtime.subscribeRuntimeEvents(() => undefined);
        expect(watch).toHaveBeenCalledOnce();
        (retainedListener as ((event: AgentSessionRuntimeEvent) => void) | null)?.({
            sequence: 3,
            sessionId: 'session-1',
            emittedAtMs: 3,
            kind: 'provider-session-id',
            providerSessionId: 'stale-provider-after-dispose',
        });
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: null });
    });

    const rejectedStructuredInputCases = [
        ['a non-JSON structured input value', { invalid: undefined }],
    ] as const;

    it.each(rejectedStructuredInputCases)(
        'rejects %s before native new-turn delivery instead of omitting it',
        async (_description, structuredInput) => {
            const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
            const session: AgentSessionRuntime = {
                send,
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            };
            const runtime = createNativeAgentSessionOperations(session, 'session-1');

            await expect(runtime.sendTurnPrompt(
                'must not dispatch a silently dropped structured input',
                {
                    localId: 'queue-local-invalid-new-turn',
                    turnId: 'turn-invalid-new-turn',
                    structuredInput,
                } as unknown as RuntimeTurnPromptMeta,
            )).rejects.toThrow();

            expect(send).not.toHaveBeenCalled();
        },
    );

    it.each(rejectedStructuredInputCases)(
        'rejects %s before native steer delivery instead of omitting it',
        async (_description, structuredInput) => {
            const send = vi.fn<AgentSessionRuntime['send']>(async () => ({ status: 'admitted' }));
            const session: AgentSessionRuntime = {
                send,
                watch: () => ({ dispose: () => undefined }),
                dispose: vi.fn(),
            };
            const runtime = createNativeAgentSessionOperations(session, 'session-1');

            await runtime.sendTurnPrompt('start an active turn', {
                localId: 'queue-local-valid-new-turn',
                turnId: 'turn-valid-new-turn',
            });
            await expect(runtime.steerInFlightTurn(
                'must not dispatch a silently dropped structured input',
                {
                    localId: 'queue-local-invalid-steer',
                    structuredInput,
                } as unknown as RuntimeTurnPromptMeta,
            )).rejects.toThrow();

            expect(send).toHaveBeenCalledOnce();
        },
    );

    it('projects the exact Session-owned Team credential binding into Run controls', async () => {
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch: () => ({ dispose: () => undefined }),
            dispose: vi.fn(),
        };
        const prepareRunTeamCredentialProviderBinding: NonNullable<
            NativeAgentSessionOperationsTestDirectFacets['prepareRunTeamCredentialProviderBinding']
        > = vi.fn(async () => ({
            providerBinding: {
                source: { kind: 'team_resource' as const, resourceId: 'resource-1', resourceRevision: 3 },
                model: { id: 'model-1', name: 'Model 1' },
                upstream: { protocol: 'openai-responses' as const, normalizedUrl: 'http://127.0.0.1:43123/v1', credential: 'apiKey' as const },
                materialization: { v: 1 as const, kind: 'spawnEnv' as const },
            },
            environmentOverlay: [],
            additionalRedactionValues: [],
            cleanup: vi.fn(),
        }));
        const runtime = createNativeAgentSessionOperations(
            session,
            'session-qualified-home',
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            {
                prepareRunTeamCredentialProviderBinding,
                context: { signal: new AbortController().signal } as AgentSessionRuntimeContext,
                cwd: '/qualified-home/repo',
                connectedAccounts: [],
                capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
            },
        );

        const controls = runtime as typeof runtime & Readonly<{
            prepareRunTeamCredentialProviderBinding(request: Readonly<{
                runId: string;
                agentId: string;
                resourceId: string;
                modelId: string;
            }>): Promise<unknown>;
        }>;
        await expect(controls.prepareRunTeamCredentialProviderBinding({
            runId: 'run-1',
            agentId: 'run-agent',
            resourceId: 'resource-1',
            modelId: 'team-model',
        })).resolves.toMatchObject({
            providerBinding: {
                source: { kind: 'team_resource', resourceId: 'resource-1', resourceRevision: 3 },
            },
        });
        expect(prepareRunTeamCredentialProviderBinding).toHaveBeenCalledWith({
            runId: 'run-1',
            agentId: 'run-agent',
            resourceId: 'resource-1',
            modelId: 'team-model',
        });
    });
});

describe('native Agent terminal transcript follow admission (ES-PEP-03/ES-PEP-05)', () => {
    type TerminalFollowHarness = Readonly<{
        runtime: Awaited<ReturnType<
            NonNullable<Awaited<ReturnType<typeof createNativeAgentRuntimeSessionPlan>>['config']['createSessionRuntime']>
        >>['operations'];
        modeLoop: NonNullable<Awaited<ReturnType<
            NonNullable<Awaited<ReturnType<typeof createNativeAgentRuntimeSessionPlan>>['config']['createSessionRuntime']>
        >>['terminalRemoteModeLoop']>;
        terminalLaunch: ReturnType<typeof vi.fn>;
        executeProviderSessionFollow: ReturnType<typeof vi.fn>;
        executeFollow: ReturnType<typeof vi.fn>;
    }>;

    async function createTerminalFollowHarness(options: Readonly<{
        agentId: string;
        providerSessionId?: string;
        openSession?: (request: AgentSessionOpenRequest, context: AgentSessionRuntimeContext) => AgentSessionRuntime | Promise<AgentSessionRuntime>;
        declaresTerminalFollow?: boolean;
        loadCommittedBaseline?: (input?: Parameters<NonNullable<SessionClientPort['fetchCommittedTranscriptLocalIdBaseline']>>[0]) => Promise<Readonly<{
            localIds: Set<string>;
            complete: boolean;
        }>>;
        enqueueAgentMessageCommitted?: SessionClientPort['enqueueAgentMessageCommitted'];
        providerSessionFollow: (
            request: Readonly<{
                providerSessionId: string;
                listener: (
                    event: HostExternalTranscriptFollowEvent,
                ) => void | Promise<void>;
            }>,
        ) => Promise<unknown>;
        configuredSources?: readonly unknown[];
        externalSessionProviderOps?: BackendExecutionSurfaces['externalSession'];
        /** Canonical `externalSessionV1` link authority already on the Session. */
        linkedExternalSession?: Readonly<Record<string, unknown>>;
        /** Settles once Home has stored the native identity. */
        waitForSavedIdentity?: () => Promise<void>;
        /** Exact-generation physical follow for a resolved configured target. */
        externalSessionFollow?: (request: Readonly<{
            ref: Readonly<{ agentId: string; sourceId: string; remoteSessionId: string }>;
            source: Readonly<Record<string, unknown>>;
        }>) => Promise<unknown>;
        launch: (request: HostTerminalLaunchRequest) => Promise<unknown>;
    }>): Promise<TerminalFollowHarness> {
        const base = createExternalContributionFixtures(options.agentId);
        // Without `declaresTerminalFollow` the fixture carries no
        // `surfaces.externalSession` at all: the shape of every shipped Agent
        // plugin today, none of which declares terminal follow. With it, the
        // Agent carries the cold `terminalFollow.userRowClassification` opt-in
        // that requires terminal follow admission (ES-PEP-03/05).
        const agent = options.declaresTerminalFollow
            ? {
                ...base.agent,
                richDefinition: {
                    ...base.agent.richDefinition,
                    definition: {
                        ...base.agent.richDefinition.definition,
                        surfaces: {
                            externalSession: {
                                sources: [{
                                    sourceKind: 'terminal',
                                    terminalFollow: {
                                        userRowClassification: 'explicitV1',
                                    },
                                    schema: {
                                        fields: [{
                                            name: 'kind',
                                            kind: 'literal',
                                            value: 'terminal',
                                        }],
                                    },
                                    key: {
                                        segments: [{
                                            kind: 'literal',
                                            value: 'terminal',
                                        }],
                                    },
                                }],
                            },
                        },
                    },
                },
            } as typeof base.agent
            : options.configuredSources
                ? {
                    ...base.agent,
                    richDefinition: {
                        ...base.agent.richDefinition,
                        definition: {
                            ...base.agent.richDefinition.definition,
                            surfaces: {
                                externalSession: {
                                    sources: options.configuredSources,
                                },
                            },
                        },
                    },
                } as typeof base.agent
                : base.agent;
        const executeProviderSessionFollow = vi.fn(options.providerSessionFollow);
        const executeFollow = vi.fn(
            options.externalSessionFollow
            ?? (async () => ({
                status: 'unavailable' as const,
                code: 'plugin_external_follow_unavailable',
            })),
        );
        const bindSession = vi.fn(() => ({
            executeFollow,
            executeProviderSessionFollow,
            retire: async () => undefined,
        }));
        const open = vi.fn(options.openSession ?? (async () => ({
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            prepareTerminalPresentation: async () => ({
                kind: 'terminal_launch' as const,
                plan: { argv: ['--terminal'] },
            }),
            watch(listener: (event: AgentSessionRuntimeEvent) => void) {
                listener({
                    sequence: 1,
                    sessionId: `session-${options.agentId}`,
                    emittedAtMs: 1,
                    kind: 'provider-session-id',
                    providerSessionId:
                        options.providerSessionId
                        ?? `provider-${options.agentId}`,
                });
                return { dispose: () => undefined };
            },
            dispose: vi.fn(),
        })));
        const terminalLaunch = vi.fn(options.launch);
        const executionSurfaces: BackendExecutionSurfaces = {
            ...createEmptyBackendExecutionSurfaces(),
            terminalRuntime: { launch: terminalLaunch },
            ...(options.externalSessionProviderOps
                ? { externalSession: options.externalSessionProviderOps }
                : {}),
        };
        const plan = await createNativeAgentRuntimeSessionPlan({
            runtime: {
                sessions: { open },
                surfaces: {
                    terminal: { resolveLaunch: () => ({ argv: ['--terminal'] }) },
                },
            },
            lease: createLease(options.agentId),
            backend: base.backend,
            agent,
            executionSurfaces,
            createInvocationServices: async ({ signal }: Readonly<{ signal: AbortSignal }>) => ({ ...createUnavailablePluginServices(),
                exec: createStablePluginExecService({ signal, isOccurrenceCurrent: () => !signal.aborted,
                    resolveExecutable: async () => { throw new Error('The terminal transport is substituted'); },
                    resolvePath: async () => `/tmp/${options.agentId}` }) }),
            externalSessionHostOperations: { bindSession },
            sessionInput: buildPluginSessionBindingInput({
                credentials,
                directory: `/tmp/${options.agentId}`,
                backendTarget: {
                    kind: 'backend',
                    backendId: options.agentId,
                    sourceKind: 'built_in',
                },
            }),
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
        } as never);
        if (!plan.config.createSessionRuntime) {
            throw new Error('expected a session runtime factory');
        }
        const sessionMetadata: Record<string, unknown> = {
            terminalRuntime: { promptInteractive: true },
            ...(options.linkedExternalSession
                ? { externalSessionV1: options.linkedExternalSession }
                : {}),
        };
        const sessionPort = createNativeSessionClientTestPort(
            `session-${options.agentId}`,
            {
                fetchCommittedTranscriptLocalIdBaseline:
                    options.loadCommittedBaseline
                    ?? (async () => ({
                        localIds: new Set<string>(),
                        complete: true,
                    })),
                getMetadataSnapshot: () => sessionMetadata,
                ...(options.enqueueAgentMessageCommitted
                    ? { enqueueAgentMessageCommitted: options.enqueueAgentMessageCommitted } : {}),
            },
        );
        const runWithTerminalModelSelection = async <T>(
            effect: (
                selection: null,
                runWithCurrentPublisherPermit: <U>(
                    localEffect: () => Promise<U>,
                ) => Promise<
                    | Readonly<{ status: 'completed'; value: U }>
                    | Readonly<{ status: 'blocked' }>
                >,
            ) => Promise<T>,
        ) => ({
            status: 'completed' as const,
            value: await effect(null, async (localEffect) => ({
                status: 'completed' as const,
                value: await localEffect(),
            })),
        });
        const created = await plan.config.createSessionRuntime({
            directory: `/tmp/${options.agentId}`,
            metadata: sessionMetadata,
            machineId: 'machine-1',
            agentTargetKey: `backend:${options.agentId}`,
            session: sessionPort,
            transcriptSession: {},
            messageQueue: new MessageQueue2<
                { permissionMode: string },
                { text: string }
            >((mode) => mode.permissionMode),
            messageBuffer: {},
            mcpServers: {},
            permissionHandler: { cancelByPluginTurn: async () => undefined },
            getPermissionMode: () => 'default',
            setThinking: () => undefined,
            memoryRecallGuidanceEnabled: false,
            runWithTerminalModelSelection,
            ...(options.waitForSavedIdentity ? { waitForProviderSessionIdPublication: options.waitForSavedIdentity } : {}),
        } as never);
        const modeLoop = (await created.prepareStartupPresentation?.())?.terminalRemoteModeLoop
            ?? created.terminalRemoteModeLoop;
        if (!modeLoop) throw new Error('expected a terminal remote mode loop');
        created.operations.subscribeRuntimeEvents(() => undefined);
        await vi.waitFor(() => expect(open).toHaveBeenCalled());
        return { runtime: created.operations, modeLoop, terminalLaunch, executeProviderSessionFollow, executeFollow };
    }

    async function createFreshClaudeTerminalHarness(options: Readonly<{
        launch: (request: HostTerminalLaunchRequest, publishIdentity: () => Promise<void>, followedIds: readonly string[]) => Promise<unknown>;
        followUnavailableCode?: string;
        loadCommittedBaseline?: NonNullable<SessionClientPort['fetchCommittedTranscriptLocalIdBaseline']>;
        /** Recorded by the Agent before the follow starts; the follow replays it. */
        recordedReply?: string;
        enqueueAgentMessageCommitted?: SessionClientPort['enqueueAgentMessageCommitted'];
    }>) {
        const directory = await mkdtemp(join(tmpdir(), 'claude-terminal-bind-'));
        const transcriptPath = join(directory, 'native.jsonl');
        await writeFile(transcriptPath, '');
        const hooks = createClaudeSessionHooksFixture();
        const ctx = createClaudePluginContextFixture(
            createClaudeTerminalHostFixture().service,
            createClaudeEventsFixture().service,
            { sessionHooks: hooks.service },
        );
        const providerSessionId = 'fresh-claude-terminal-native';
        const followedIds: string[] = [];
        let harness: TerminalFollowHarness | undefined;
        onTestFinished(async () => {
            await harness?.runtime.resetOrDisposeRuntime('session_closed');
            await rm(directory, { recursive: true, force: true });
        });
        harness = await createTerminalFollowHarness({
            agentId: 'claude-fresh-required-follow',
            declaresTerminalFollow: true,
            ...(options.loadCommittedBaseline ? { loadCommittedBaseline: options.loadCommittedBaseline } : {}),
            ...(options.enqueueAgentMessageCommitted
                ? { enqueueAgentMessageCommitted: options.enqueueAgentMessageCommitted } : {}),
            openSession(request, context) {
                const operations = createClaudeAgentSdkTurnOperations({
                    ctx, directory, launchEnv: {}, happierSessionId: request.sessionId,
                    permissionMode: 'default', publishTranscriptMessages: true,
                    enableSessionWorkState: true, enableSessionResumability: true,
                });
                expect(operations.readProviderIdentity()).toEqual({ sessionId: null });
                return createClaudeNativeSessionRuntimeFromOperations(operations, request, context);
            },
            // The native process/hooks and external file-follow transports are the boundaries;
            // the SDK identity proof, native event adapter and host binding stay real.
            providerSessionFollow: async request => {
                followedIds.push(request.providerSessionId);
                if (options.followUnavailableCode) return { status: 'unavailable', code: options.followUnavailableCode };
                if (options.recordedReply) await request.listener({
                    kind: 'data', phase: 'initial_replay', fromCursor: null, nextCursor: 'cursor-0',
                    items: [{ id: 'recorded-reply', timestampMs: 1, kind: 'agent',
                        data: { role: 'agent', content: { type: 'message', message: options.recordedReply } } }],
                });
                return { status: 'following', startingCursor: 'cursor-0',
                    subscription: { dispose: async () => undefined } };
            },
            launch: async request => {
                const plan = request.preparedLaunchPlan;
                if (!plan) throw new Error('missing prepared launch plan');
                await request.observeTerminalExecution?.({ kind: 'started', plan });
                const publishIdentity = async () => {
                    // Startup may prepare a presentation before launch prepares the
                    // active one; provider hooks belong to the launched presentation.
                    const hook = hooks.service.startServer.mock.calls.at(-1)?.[0].onSessionHook;
                    if (!hook) throw new Error('missing native hook transport');
                    await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
                        source: 'startup', transcript_path: transcriptPath });
                    await hook(providerSessionId, { hook_event_name: 'UserPromptSubmit', session_id: providerSessionId,
                        prompt: 'reply OK only' });
                    await appendFile(transcriptPath, `${JSON.stringify({ type: 'user', sessionId: providerSessionId,
                        timestamp: new Date().toISOString(), message: { role: 'user', content: 'reply OK only' } })}\n`);
                };
                const result = await options.launch(request, publishIdentity, followedIds);
                await request.observeTerminalExecution?.({ kind: 'provider_stopped', plan, exitCode: 0, signal: null });
                return result;
            },
        });
        return { ...harness, providerSessionId, followedIds };
    }

    it('binds required terminal follow to the fresh Claude SDK identity published by native evidence', async () => {
        const harness = await createFreshClaudeTerminalHarness({
            launch: async (_request, publishIdentity, followedIds) => {
                await publishIdentity();
                await vi.waitFor(() => expect(followedIds).toEqual(['fresh-claude-terminal-native']));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        expect(harness.runtime.readSessionIdentity()).toEqual({ sessionId: null });
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).resolves.toEqual({ type: 'exit', code: 0 });
        expect(harness.followedIds).toEqual([harness.providerSessionId]);
        expect(harness.runtime.readSessionIdentity()).toEqual({ sessionId: harness.providerSessionId });
    });

    it.each([
        { ending: 'quits', launched: { type: 'process_exited', exitCode: 0 }, result: { type: 'exit', code: 0 } },
        { ending: 'declines', launched: { type: 'process_exited', exitCode: 1 }, result: { type: 'exit', code: 1 } },
        { ending: 'continues in the app', launched: { type: 'control_returned', reason: 'pending_input' }, result: { type: 'switch' } },
    ])('lets a fresh Claude terminal end when the person $ending before the first message', async ({ launched, result }) => {
        const harness = await createFreshClaudeTerminalHarness({ launch: async () => launched });
        const warn = vi.spyOn(logger, 'warn');
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).resolves.toEqual(result);
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
        expect(harness.terminalLaunch).toHaveBeenCalledOnce();
        expect(harness.followedIds).toEqual([]);
    });

    it('retires a fresh Claude identity wait with the Session lifecycle and stops its terminal', async () => {
        let launchSignal: AbortSignal | undefined;
        const harness = await createFreshClaudeTerminalHarness({
            launch: async request => {
                launchSignal = request.signal;
                await new Promise<void>(resolve => request.signal?.addEventListener('abort', () => resolve(), { once: true }));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        const run = expect(harness.modeLoop.runTerminal({ entry: 'initial' })).rejects.toMatchObject({
            followCode: 'native_agent_terminal_provider_session_unavailable', phase: 'bind',
        });
        await vi.waitFor(() => expect(launchSignal).toBeDefined());
        await harness.runtime.resetOrDisposeRuntime('session_closed');
        await run;
        expect(launchSignal?.aborted).toBe(true);
        expect(harness.followedIds).toEqual([]);
    });

    it('stops a fresh Claude terminal when required follow refuses its published identity', async () => {
        let launchSignal: AbortSignal | undefined;
        const harness = await createFreshClaudeTerminalHarness({
            followUnavailableCode: 'plugin_external_follow_unavailable',
            launch: async (request, publishIdentity) => {
                launchSignal = request.signal;
                await publishIdentity();
                await new Promise<void>(resolve => request.signal?.aborted
                    ? resolve() : request.signal?.addEventListener('abort', () => resolve(), { once: true }));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).rejects.toMatchObject({
            followCode: 'plugin_external_follow_unavailable', phase: 'bind',
        });
        expect(launchSignal?.aborted).toBe(true);
        expect(harness.followedIds).toEqual([harness.providerSessionId]);
    });

    /** The real Session client reads from a Home that can be away; only its HTTP and socket state are stand-ins. */
    async function createInterruptibleHome() {
        let status = 503;
        let reads = 0;
        const server = createHttpServer((_request, response) => {
            reads += 1;
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(status === 200 ? { messages: [], hasMore: false, nextBeforeSeq: null } : { error: 'unavailable' }));
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        onTestFinished(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('expected a TCP address');
        const state = (phase: string, lastConnectedAt: number) => ({ phase, reason: null, attempt: 0, nextRetryAt: null,
            lastConnectedAt, lastDisconnectedAt: null, lastErrorMessage: null });
        let connection = state('offline', 1);
        const client = Object.assign(Object.create(ApiSessionClient.prototype) as ApiSessionClient, {
            token: 'home-token', sessionId: 'session-claude-fresh-required-follow', closed: false,
            transport: { serverUrl: `http://127.0.0.1:${address.port}` }, storedContentCrypto: { mode: 'plain', ctx: null },
            currentConnectionState: connection, terminalPendingSettlementOperationAbortController: new AbortController(),
            sessionConnectionSupervisor: { getState: () => connection, start: async () => undefined },
        });
        const connect = (phase: string, lastConnectedAt: number) => {
            connection = state(phase, lastConnectedAt);
            Object.assign(client, { currentConnectionState: connection });
            client.emit('session-connection-state', connection);
        };
        return {
            load: client.fetchCommittedTranscriptLocalIdBaseline.bind(client),
            reads: () => reads,
            answer: (next: number) => { status = next; },
            connect,
        };
    }

    it('publishes the first native reply when a Session source follow starts while Home is away', async () => {
        const home = await createInterruptibleHome();
        let context: AgentSessionRuntimeContext | undefined;
        const committed: unknown[] = [];
        const harness = await createTerminalFollowHarness({
            agentId: 'claude-source-follow',
            openSession(_request, nativeContext) {
                context = nativeContext;
                return {
                    send: async () => ({ status: 'admitted' }),
                    prepareTerminalPresentation: async () => ({ kind: 'terminal_launch', plan: { argv: ['--terminal'] } }),
                    watch: () => ({ dispose() {} }),
                    dispose() {},
                };
            },
            launch: async () => ({ type: 'process_exited', exitCode: 0 }),
            loadCommittedBaseline: home.load,
            providerSessionFollow: async request => {
                await request.listener({
                    kind: 'data', phase: 'initial_replay', fromCursor: null, nextCursor: 'first',
                    items: [{ id: 'native-reply', timestampMs: 1, kind: 'agent',
                        data: { role: 'agent', content: { type: 'message', message: 'First native reply' } } }],
                });
                return { status: 'following', startingCursor: 'first', subscription: { dispose: async () => {} } };
            },
            enqueueAgentMessageCommitted: async (_provider, body) => {
                committed.push(body);
                return { persisted: true, delivered: true };
            },
        });
        onTestFinished(() => harness.runtime.resetOrDisposeRuntime('session_closed'));
        const transcripts = context?.session.services.transcripts;
        if (!transcripts?.followSource) throw new Error('expected the native Session transcript service');
        const following = transcripts.followSource({ providerSessionId: 'native-first', replay: 'fresh' });
        void following.catch(() => undefined);
        await vi.waitFor(() => expect(home.reads()).toBe(1));
        expect(committed).toEqual([]);
        home.answer(200);
        home.connect('online', 2);
        const binding = await following;
        try {
            expect(committed).toEqual([expect.objectContaining({ message: 'First native reply' })]);
        } finally {
            await binding.dispose();
        }
    });

    it('keeps a fresh Claude terminal open while Home is away and follows it once Home is back', async () => {
        const home = await createInterruptibleHome();
        let stoppedWhileAway: boolean | undefined;
        const harness = await createFreshClaudeTerminalHarness({
            loadCommittedBaseline: home.load,
            launch: async (request, publishIdentity, followedIds) => {
                await publishIdentity();
                await vi.waitFor(() => expect(home.reads()).toBeGreaterThan(0));
                await new Promise<void>(resolve => setImmediate(resolve));
                stoppedWhileAway = request.signal?.aborted;
                if (stoppedWhileAway) return { type: 'process_exited', exitCode: 0 };
                // Another outage before the first complete answer is still the same wait.
                const readsWhileAway = home.reads();
                home.connect('online', 2);
                await vi.waitFor(() => expect(home.reads()).toBeGreaterThan(readsWhileAway));
                home.connect('offline', 2);
                expect(followedIds).toEqual([]);
                home.answer(200);
                home.connect('online', 3);
                await vi.waitFor(() => expect(followedIds).toEqual(['fresh-claude-terminal-native']));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        const outcome = await harness.modeLoop.runTerminal({ entry: 'initial' }).catch((error: unknown) => error);
        expect(stoppedWhileAway).toBe(false);
        expect(outcome).toEqual({ type: 'exit', code: 0 });
        expect(harness.followedIds).toEqual([harness.providerSessionId]);
    });

    it('ends normally and names the conversation when the person closes Claude before Home is back', async () => {
        const home = await createInterruptibleHome();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        onTestFinished(() => consoleError.mockRestore());
        const harness = await createFreshClaudeTerminalHarness({
            loadCommittedBaseline: home.load,
            launch: async (_request, publishIdentity) => {
                await publishIdentity();
                await vi.waitFor(() => expect(home.reads()).toBeGreaterThan(0));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).resolves.toEqual({ type: 'exit', code: 0 });
        expect(harness.followedIds).toEqual([]);
        expect(consoleError.mock.calls.flat().join('\n')).toContain(harness.providerSessionId);
    });

    it('brings the conversation into the Session when Home answers again only as the terminal ends', async () => {
        const home = await createInterruptibleHome();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        onTestFinished(() => consoleError.mockRestore());
        const committed: unknown[] = [];
        const harness = await createFreshClaudeTerminalHarness({
            loadCommittedBaseline: home.load,
            recordedReply: 'typed while Home was away',
            enqueueAgentMessageCommitted: async (_provider, body) => {
                committed.push(body);
                return { persisted: true, delivered: true };
            },
            launch: async (_request, publishIdentity) => {
                await publishIdentity();
                await vi.waitFor(() => expect(home.reads()).toBeGreaterThan(0));
                await new Promise<void>(resolve => setImmediate(resolve));
                // Home answers over HTTP, but the Session's connection has not come back.
                home.answer(200);
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).resolves.toEqual({ type: 'exit', code: 0 });
        expect(home.reads()).toBe(2);
        expect(harness.followedIds).toEqual([harness.providerSessionId]);
        expect(committed).toEqual([expect.objectContaining({ message: 'typed while Home was away' })]);
        expect(consoleError.mock.calls.flat().join('\n')).not.toContain('not in the Session');
    });

    it.each([
        { when: 'at once', away: false },
        { when: 'after it was away', away: true },
    ])('stops a fresh Claude terminal when Home refuses access $when', async ({ away }) => {
        const home = await createInterruptibleHome();
        if (!away) home.answer(403);
        let launchSignal: AbortSignal | undefined;
        const harness = await createFreshClaudeTerminalHarness({
            loadCommittedBaseline: home.load,
            launch: async (request, publishIdentity) => {
                launchSignal = request.signal;
                await publishIdentity();
                await vi.waitFor(() => expect(home.reads()).toBeGreaterThan(0));
                await new Promise<void>(resolve => setImmediate(resolve));
                if (away) {
                    if (!request.signal?.aborted) home.answer(403);
                    home.connect('online', 2);
                }
                await new Promise<void>(resolve => request.signal?.aborted
                    ? resolve() : request.signal?.addEventListener('abort', () => resolve(), { once: true }));
                return { type: 'process_exited', exitCode: 0 };
            },
        });
        await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).rejects.toMatchObject({
            followCode: 'plugin_external_follow_unavailable', phase: 'bind', retryable: false,
        });
        expect(launchSignal?.aborted).toBe(true);
        expect(home.reads()).toBe(away ? 2 : 1);
        expect(harness.followedIds).toEqual([]);
    });

    it('keeps the remote session loop alive across a native runtime reopen', async () => {
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-reopen-agent',
            providerSessionFollow: async () => ({ status: 'unavailable' }),
            launch: async () => ({ type: 'process_exited', exitCode: 0 }),
        });
        let remoteEnded = false;
        const remote = harness.modeLoop.runRemote().then(() => { remoteEnded = true; });
        try {
            await harness.runtime.resetOrDisposeRuntime('session_closed', { kind: 'create' });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(remoteEnded).toBe(false);
        } finally {
            await harness.runtime.resetOrDisposeRuntime('session_closed');
            await remote;
        }
        expect(remoteEnded).toBe(true);
    });

    it('opens declared external sources without materializing them until terminal follow needs the exact source', async () => {
        // Provider source validation is the native boundary reached by real
        // configured-source materialization; keep the host composition real.
        const validateSource = vi.fn<NonNullable<NonNullable<BackendExecutionSurfaces['externalSession']>['validateSource']>>(
            async ({ source }) => ({ ok: true as const, source }),
        );
        // Home reads the followed conversation's identity from the Session it
        // stored; on a busy computer that write is still under way here.
        let identitySaved = false;
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-demand-created-source-agent',
            waitForSavedIdentity: async () => {
                await new Promise<void>(resolve => setTimeout(resolve, 20));
                identitySaved = true;
            },
            configuredSources: [{
                sourceKind: 'terminal',
                terminalFollow: { userRowClassification: 'explicitV1' },
                schema: { fields: [
                    { name: 'kind', kind: 'literal', value: 'terminal' },
                    { name: 'projectId', kind: 'string' },
                ] },
                key: { segments: [
                    { kind: 'literal', value: 'terminal' },
                    { kind: 'field', field: 'projectId' },
                ] },
                instances: [{ kind: 'default', constants: { projectId: 'project-demand' } }],
            }],
            externalSessionProviderOps: {
                validateSource,
                listCandidates: async () => ({ candidates: [], nextCursor: null }),
                resolveLinkIdentity: async ({ source, remoteSessionId }) => ({ source, remoteSessionId }),
                pageTranscript: async () => ({
                    items: [], nextCursor: null, tailCursor: null, hasMore: false, truncated: false,
                }),
                readAfterTranscript: async () => ({ outcome: 'already_current' as const }),
            },
            providerSessionFollow: async () => {
                throw new Error('Configured follow must use its exact source');
            },
            externalSessionFollow: async () => identitySaved ? {
                status: 'following' as const,
                startingCursor: 'cursor-demand',
                subscription: { dispose: async () => undefined },
            } : { status: 'unavailable' as const, code: 'invalid_request' },
            launch: async () => ({ type: 'control_returned' as const, reason: 'pending_input' as const }),
        });
        const sourceMaterializationsBeforeDemand = validateSource.mock.calls.length;
        try {
            await expect(harness.modeLoop.runTerminal({ entry: 'initial' })).resolves.toEqual({ type: 'switch' });
            expect(harness.executeFollow).toHaveBeenCalledWith(expect.objectContaining({
                source: { kind: 'terminal', projectId: 'project-demand' },
            }));
            expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
            expect(validateSource).toHaveBeenCalled();
            expect(harness.terminalLaunch).toHaveBeenCalledOnce();
        } finally {
            await harness.runtime.resetOrDisposeRuntime('session_closed');
        }
        expect(sourceMaterializationsBeforeDemand).toBe(0);
    });

    it('fails a configured Agent closed instead of following through the generic provider-session route', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        try {
            // A contribution whose configured sources cannot materialize — here
            // by exceeding the canonical per-contribution source ceiling — makes
            // the configured External Sessions lifecycle fail construction. That
            // is not "this Agent has no configured source": the generic
            // provider-session route resolves its own follow target through a
            // second Account/materialization route, so it must not silently take
            // over a configured Agent's terminal follow.
            const harness = await createTerminalFollowHarness({
                agentId: 'acme-configured-construction-failure-agent',
                configuredSources: [{
                    sourceKind: 'terminal',
                    schema: {
                        fields: [
                            { name: 'kind', kind: 'literal', value: 'terminal' },
                            { name: 'projectId', kind: 'string' },
                        ],
                    },
                    key: {
                        segments: [
                            { kind: 'literal', value: 'terminal' },
                            { kind: 'field', field: 'projectId' },
                        ],
                    },
                    instances: Array.from({ length: 33 }, (_unused, index) => ({
                        kind: 'default',
                        constants: { projectId: `project-${index}` },
                    })),
                }],
                externalSessionProviderOps: {
                    validateSource: vi.fn(async ({ source }) => ({ ok: true as const, source })),
                    listCandidates: vi.fn(async () => ({ candidates: [], nextCursor: null })),
                    resolveLinkIdentity: vi.fn(async ({ source, remoteSessionId }) => ({
                        source,
                        remoteSessionId,
                    })),
                    pageTranscript: vi.fn(async () => ({
                        items: [],
                        nextCursor: null,
                        tailCursor: null,
                        hasMore: false,
                        truncated: false,
                    })),
                    readAfterTranscript: vi.fn(async () => ({
                        outcome: 'already_current' as const,
                    })),
                } as unknown as BackendExecutionSurfaces['externalSession'],
                providerSessionFollow: async () => ({
                    status: 'following' as const,
                    startingCursor: 'generic-route-must-not-win',
                    subscription: { dispose: async () => undefined },
                }),
                launch: async (request) => {
                    const permitted = await request.runWithCurrentPublisherPermit(
                        async () => ({
                            type: 'control_returned' as const,
                            reason: 'pending_input' as const,
                        }),
                    );
                    if (permitted.status === 'blocked') {
                        throw new HostTerminalModelSelectionBlockedError();
                    }
                    return permitted.value;
                },
            });

            await expect(
                harness.modeLoop.runTerminal({ entry: 'initial' }),
            ).resolves.toEqual({ type: 'switch' });
            expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
            expect(harness.executeFollow).not.toHaveBeenCalled();
            // A non-declaring Agent still launches; follow simply degrades.
            expect(harness.terminalLaunch).toHaveBeenCalledOnce();
            expect(warn).toHaveBeenCalledWith(
                expect.stringContaining('transcript follow'),
                expect.objectContaining({
                    code: 'plugin_external_follow_unavailable',
                }),
            );
        } finally {
            warn.mockRestore();
        }
    });

    it('follows a linked Session through its exact bound configured source instead of the configured aggregate', async () => {
        const agentId = 'acme-bound-source-agent';
        // Two configured sources of the same Agent both answer for the terminal's
        // provider session id. Scanning the aggregate makes the Session's own
        // transcript look like an ambiguous identity; the Session already holds
        // an exact source binding from its link authority and must use it.
        const resolveLinkIdentity = vi.fn(async ({ source, remoteSessionId }: Readonly<{
            source: Readonly<Record<string, unknown>>;
            remoteSessionId: string;
        }>) => ({ source: source.kind === 'terminalBeta' ? { ...source, workspacePath: '/canonical/beta' } : source,
            remoteSessionId }));
        const harness = await createTerminalFollowHarness({
            agentId,
            configuredSources: ['terminalAlpha', 'terminalBeta'].map((sourceKind) => ({
                sourceKind,
                terminalFollow: { userRowClassification: 'explicitV1' },
                schema: {
                    fields: [{ name: 'kind', kind: 'literal', value: sourceKind }],
                },
                key: { segments: [{ kind: 'literal', value: sourceKind }] },
                instances: [{ kind: 'default', constants: {} }],
            })),
            linkedExternalSession: {
                v: 1,
                agentId,
                machineId: 'machine-1',
                remoteSessionId: `provider-${agentId}`,
                // Provider-normalized: it carries a canonical field the
                // configured instance never declared, so matching by configured
                // key would not find its entry.
                source: {
                    kind: 'terminalBeta',
                    workspacePath: '/canonical/beta',
                },
                linkedAtMs: 1,
            },
            externalSessionProviderOps: {
                validateSource: vi.fn(async ({ source }) => ({ ok: true as const, source })),
                listCandidates: vi.fn(async () => ({ candidates: [], nextCursor: null })),
                resolveLinkIdentity,
                pageTranscript: vi.fn(async () => ({
                    items: [],
                    nextCursor: null,
                    tailCursor: null,
                    hasMore: false,
                    truncated: false,
                })),
                readAfterTranscript: vi.fn(async () => ({
                    outcome: 'already_current' as const,
                })),
            } as unknown as BackendExecutionSurfaces['externalSession'],
            externalSessionFollow: async () => ({
                status: 'following' as const,
                startingCursor: 'cursor-bound',
                subscription: { dispose: async () => undefined },
            }),
            providerSessionFollow: async () => ({
                status: 'unavailable' as const,
                code: 'plugin_external_follow_unavailable',
            }),
            launch: async (request) => {
                const permitted = await request.runWithCurrentPublisherPermit(
                    async () => ({
                        type: 'control_returned' as const,
                        reason: 'pending_input' as const,
                    }),
                );
                if (permitted.status === 'blocked') {
                    throw new HostTerminalModelSelectionBlockedError();
                }
                return permitted.value;
            },
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(harness.executeFollow).toHaveBeenCalledOnce();
        expect(harness.executeFollow).toHaveBeenCalledWith(
            expect.objectContaining({
                ref: expect.objectContaining({
                    agentId,
                    sourceId: 'terminalBeta',
                    remoteSessionId: `provider-${agentId}`,
                }),
                source: expect.objectContaining({ kind: 'terminalBeta' }),
            }),
        );
        // The unbound sibling source is never consulted, so no aggregate scan
        // can report the Session's own transcript as ambiguous.
        expect([...new Set(resolveLinkIdentity.mock.calls.map(([request]) => request.source.kind))]).toEqual(['terminalBeta']);
        expect(resolveLinkIdentity).toHaveBeenCalledWith(
            expect.objectContaining({
                source: expect.objectContaining({ kind: 'terminalBeta' }),
            }),
        );
        expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
    });

    it('launches the terminal for a non-declaring Agent when the follow bind reports typed unavailability', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        try {
            const harness = await createTerminalFollowHarness({
                agentId: 'acme-follow-unavailable-agent',
                providerSessionFollow: async () => ({
                    status: 'unavailable' as const,
                    code: 'plugin_external_follow_unavailable',
                }),
                launch: async (request) => {
                    const permitted = await request.runWithCurrentPublisherPermit(
                        async () => ({
                            type: 'control_returned' as const,
                            reason: 'pending_input' as const,
                        }),
                    );
                    if (permitted.status === 'blocked') {
                        throw new HostTerminalModelSelectionBlockedError();
                    }
                    return permitted.value;
                },
            });

            await expect(
                harness.modeLoop.runTerminal({ entry: 'initial' }),
            ).resolves.toEqual({ type: 'switch' });
            expect(harness.executeProviderSessionFollow).toHaveBeenCalledOnce();
            expect(harness.terminalLaunch).toHaveBeenCalledOnce();
            expect(warn).toHaveBeenCalledWith(
                expect.stringContaining('transcript follow'),
                expect.objectContaining({
                    code: 'plugin_external_follow_unavailable',
                }),
            );
        } finally {
            warn.mockRestore();
        }
    });

    it('keeps a non-declaring Agent terminal running and disposes the binding when follow fails mid-run', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        try {
            const disposeFollow = vi.fn(async () => undefined);
            let reportFollowFailure!: (
                event: HostExternalTranscriptFollowEvent,
            ) => void | Promise<void>;
            let releaseLaunch!: () => void;
            const captured: { launchSignal: AbortSignal | null } = { launchSignal: null };
            const harness = await createTerminalFollowHarness({
                agentId: 'acme-follow-midrun-agent',
                providerSessionFollow: async (request) => {
                    reportFollowFailure = request.listener;
                    return {
                        status: 'following' as const,
                        startingCursor: 'cursor-0',
                        subscription: { dispose: disposeFollow },
                    };
                },
                launch: async (request) => {
                    captured.launchSignal = request.signal ?? null;
                    return await new Promise((resolve) => {
                        releaseLaunch = () => resolve({
                            type: 'control_returned' as const,
                            reason: 'pending_input' as const,
                        });
                    });
                },
            });

            const run = harness.modeLoop.runTerminal({ entry: 'initial' });
            await vi.waitFor(() => expect(harness.terminalLaunch).toHaveBeenCalledOnce());
            await reportFollowFailure({
                kind: 'terminated',
                reason: 'providerFailure',
                cursor: 'cursor-1',
                code: 'plugin_external_follow_provider_failed',
            });
            await vi.waitFor(() => expect(disposeFollow).toHaveBeenCalled());
            expect(captured.launchSignal?.aborted).toBe(false);
            releaseLaunch();
            await expect(run).resolves.toEqual({ type: 'switch' });
            expect(warn).toHaveBeenCalledWith(
                expect.stringContaining('transcript follow'),
                expect.objectContaining({
                    code: 'plugin_external_follow_provider_failed',
                }),
            );
        } finally {
            warn.mockRestore();
        }
    });

    const followingProviderSession = async () => ({
        status: 'following' as const,
        startingCursor: 'cursor-0',
        subscription: { dispose: async () => undefined },
    });

    it('passes a non-blank opaque provider session id byte-exactly into terminal follow', async () => {
        const providerSessionId = '  provider\nses/AB+cd==  ';
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-opaque-provider-session-agent',
            providerSessionId,
            declaresTerminalFollow: true,
            providerSessionFollow: followingProviderSession,
            launch: async () => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
            }),
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(harness.executeProviderSessionFollow).toHaveBeenCalledWith(
            expect.objectContaining({ providerSessionId }),
        );
        expect(harness.executeProviderSessionFollow).not.toHaveBeenCalledWith(
            expect.objectContaining({ providerSessionId: providerSessionId.trim() }),
        );
        expect(harness.terminalLaunch).toHaveBeenCalledWith(
            expect.objectContaining({
                metadata: expect.objectContaining({ providerSessionId }),
            }),
        );
    });

    it('does not follow a blank provider session id when the terminal finishes', async () => {
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-blank-required-provider-session-agent',
            providerSessionId: ' \n\t ',
            declaresTerminalFollow: true,
            providerSessionFollow: followingProviderSession,
            launch: async () => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
            }),
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
        expect(harness.terminalLaunch).toHaveBeenCalledOnce();
    });

    it('degrades a blank-only provider session id for optional terminal follow', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        try {
            const harness = await createTerminalFollowHarness({
                agentId: 'acme-blank-optional-provider-session-agent',
                providerSessionId: ' \n\t ',
                providerSessionFollow: followingProviderSession,
                launch: async () => ({
                    type: 'control_returned' as const,
                    reason: 'pending_input' as const,
                }),
            });

            await expect(
                harness.modeLoop.runTerminal({ entry: 'initial' }),
            ).resolves.toEqual({ type: 'switch' });
            expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
            expect(harness.terminalLaunch).toHaveBeenCalledOnce();
            expect(warn).toHaveBeenCalledWith(
                expect.stringContaining('transcript follow'),
                expect.objectContaining({
                    code: 'native_agent_terminal_provider_session_unavailable',
                }),
            );
        } finally {
            warn.mockRestore();
        }
    });

    it('creates no child when a declaring Agent\'s committed baseline load throws', async () => {
        // ES-PEP-03: a thrown baseline load causes zero follow/tail/launch.
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-follow-barrier-baseline-agent',
            declaresTerminalFollow: true,
            loadCommittedBaseline: async () => {
                throw new Error('committed baseline unavailable');
            },
            providerSessionFollow: followingProviderSession,
            launch: async () => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
            }),
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            code: 'native_agent_terminal_transcript_follow_admission_failed',
            followCode: 'plugin_external_follow_unavailable',
            phase: 'bind',
        });
        expect(harness.executeProviderSessionFollow).not.toHaveBeenCalled();
        expect(harness.terminalLaunch).not.toHaveBeenCalled();
    });

    it('creates no child when a declaring Agent\'s follow bind reports typed unavailability', async () => {
        // ES-PEP-05: `launch()` cannot run before the follow binding is ready.
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-follow-barrier-bind-agent',
            declaresTerminalFollow: true,
            providerSessionFollow: async () => ({
                status: 'unavailable' as const,
                code: 'plugin_external_follow_unavailable',
            }),
            launch: async () => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
            }),
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_unavailable',
            phase: 'bind',
        });
        expect(harness.executeProviderSessionFollow).toHaveBeenCalledOnce();
        expect(harness.terminalLaunch).not.toHaveBeenCalled();
    });

    it('permits an explicit fresh retry after a declaring Agent admission failure', async () => {
        // ES-PEP-03: baseline failure "permits an explicit later retry".
        let baselineFails = true;
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-follow-barrier-retry-agent',
            declaresTerminalFollow: true,
            loadCommittedBaseline: async () => {
                if (baselineFails) throw new Error('committed baseline unavailable');
                return { localIds: new Set<string>(), complete: true };
            },
            providerSessionFollow: followingProviderSession,
            launch: async () => ({
                type: 'control_returned' as const,
                reason: 'pending_input' as const,
            }),
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).rejects.toMatchObject({ phase: 'bind' });
        expect(harness.terminalLaunch).not.toHaveBeenCalled();

        baselineFails = false;
        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).resolves.toEqual({ type: 'switch' });
        expect(harness.executeProviderSessionFollow).toHaveBeenCalledOnce();
        expect(harness.terminalLaunch).toHaveBeenCalledOnce();
    });

    it('races terminal completion and wins with a typed failure when a declaring Agent follow fails mid-run', async () => {
        // ES-PEP-05: "race terminal completion against binding failure".
        let reportFollowFailure!: (
            event: HostExternalTranscriptFollowEvent,
        ) => void | Promise<void>;
        const captured: { launchSignal: AbortSignal | null } = { launchSignal: null };
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-follow-barrier-active-agent',
            declaresTerminalFollow: true,
            providerSessionFollow: async (request) => {
                reportFollowFailure = request.listener;
                return {
                    status: 'following' as const,
                    startingCursor: 'cursor-0',
                    subscription: { dispose: async () => undefined },
                };
            },
            launch: async (request) => {
                captured.launchSignal = request.signal ?? null;
                await new Promise<void>((resolve) => {
                    request.signal?.addEventListener('abort', () => resolve(), { once: true });
                });
                return { type: 'process_exited' as const, exitCode: 0 };
            },
        });

        const run = harness.modeLoop.runTerminal({ entry: 'initial' });
        await vi.waitFor(() => expect(harness.terminalLaunch).toHaveBeenCalledOnce());
        await reportFollowFailure({
            kind: 'terminated',
            reason: 'providerFailure',
            cursor: 'cursor-1',
            code: 'plugin_external_follow_provider_failed',
        });

        await expect(run).rejects.toMatchObject({
            name: 'HostTerminalTranscriptFollowAdmissionError',
            followCode: 'plugin_external_follow_provider_failed',
            phase: 'active',
        });
        // The race is only won if the child actually stops.
        expect(captured.launchSignal?.aborted).toBe(true);
    });

    it('still fails the terminal run when the terminal launch itself fails', async () => {
        const launchFailure = new Error('terminal spawn failed');
        const harness = await createTerminalFollowHarness({
            agentId: 'acme-follow-launch-failure-agent',
            providerSessionFollow: async () => ({
                status: 'unavailable' as const,
                code: 'plugin_external_follow_unavailable',
            }),
            launch: async () => { throw launchFailure; },
        });

        await expect(
            harness.modeLoop.runTerminal({ entry: 'initial' }),
        ).rejects.toBe(launchFailure);
        expect(harness.terminalLaunch).toHaveBeenCalledOnce();
    });
});

describe('native Agent session usage bridge — full canonical UsageObservation to ingest (R5-A / A-1)', () => {
    type PublishInput = {
        observedAt: number;
        observation: UsageObservation;
        turnId: string | null;
        externalKey: string;
        metadata?: Record<string, unknown>;
    };

    it('correlates ordinary fresh nonterminal Session usage with its admitted native accounting source', async () => {
        await withTempDir('fresh-native-accounting-', async (directory) => {
            const configDir = join(directory, 'claude');
            const projectDir = join(configDir, 'projects', 'native-project');
            await mkdir(projectDir, { recursive: true });
            await writeFile(join(projectDir, 'native-session.jsonl'), JSON.stringify({
                type: 'assistant', sessionId: 'native-session', uuid: 'native-record', cwd: directory,
                timestamp: '2026-01-01T00:00:00.000Z', message: {
                    id: 'native-inference', model: 'claude-sonnet-4-20250514', content: [{ type: 'text', text: 'paid response' }],
                    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 },
                },
            }) + '\n');
            const declaration = PluginAgentContributionV2Schema.parse(CLAUDE_ACCOUNTING_MANIFEST.contributes.agents?.find((agent) => agent.id === 'claude'));
            if (!declaration?.surfaces?.externalSession) throw new Error('Expected canonical Claude source declaration');
            const base = createExternalContributionFixtures('claude');
            const agent = {
                ...base.agent, pluginId: CLAUDE_ACCOUNTING_MANIFEST.id, provenance: 'first_party', source: { kind: 'bundled' },
                identity: { pluginId: CLAUDE_ACCOUNTING_MANIFEST.id, localId: 'claude' },
                richDefinition: { ...base.agent.richDefinition, provenance: 'first_party', definition: {
                    ...base.agent.richDefinition.definition, surfaces: { externalSession: declaration.surfaces.externalSession },
                } },
            } satisfies ResolvedAgentContribution;
            const lease = { ...createLease('claude'), pluginId: CLAUDE_ACCOUNTING_MANIFEST.id };
            const bounded = createBoundedAgentExternalSessionsContribution({
                contribution: createClaudeExternalSessionsContribution({ env: { CLAUDE_CONFIG_DIR: configDir } }),
                identity: { pluginId: lease.pluginId, agentId: 'claude', occurrenceId: lease.occurrenceId,
                    contributionQualifiedId: `${lease.pluginId}/agents/claude`, sourceCustody: lease.sourceCustody },
                isCurrent: lease.isCurrent, retirementSignal: lease.retirementSignal,
                createInvocationExec: async () => createUnavailablePluginServices().exec,
            });
            const resolved = await bounded.resolveSource({ source: { kind: 'claudeConfig' }, signal: new AbortController().signal });
            if (!resolved.ok) throw new Error('Expected real source admission');
            const sourceProjection = resolveExternalSessionSourceFromAgentProjection({ agents: [agent] }, 'claude', resolved.value.source);
            if (!sourceProjection.ok) throw new Error('Expected canonical source key');
            const capture = await bounded.readAccounting({ source: resolved.value.source, signal: new AbortController().signal });
            if (!capture.ok || capture.value.outcome !== 'advanced') throw new Error('Expected real native accounting record');
            const row = capture.value.observations[0];
            expect(row).toMatchObject({ nativeSessionId: 'native-session', inferenceId: 'native-inference' });
            const { metadata } = createSessionMetadata({ flavor: 'claude', machineId: 'machine', directory,
                launchControlMetadata: captureSessionLaunchControlMetadata({ processEnvironment: {} }) });
            expect(metadata.externalSessionV1).toBeUndefined();
            const published: PublishInput[] = [];
            const client = createNativeSessionClientTestPort('fresh-session', {
                getMetadataSnapshot: () => metadata,
                getServerBinding: () => ({ serverId: 'home' }),
                publishUsageObservation: (input: PublishInput) => { published.push(input); },
            });
            const keyPath = join(directory, 'device.key');
            setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}),
                settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey: 'fresh-native-accounting' });
            const previousKeyPath = Object.getOwnPropertyDescriptor(happierConfiguration, 'deviceLocalSecretKeyFile');
            Object.defineProperty(happierConfiguration, 'deviceLocalSecretKeyFile', { configurable: true, value: keyPath });
            const nativeListeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
            const nativeSession: AgentSessionRuntime = {
                send: async () => ({ status: 'admitted' }),
                watch: (listener) => { nativeListeners.add(listener); return { dispose: () => { nativeListeners.delete(listener); } }; },
                dispose: async () => undefined,
            };
            let disposeRuntime: (() => Promise<void>) | undefined;
            try {
                const plan = await createNativeAgentRuntimeSessionPlan({
                    lease, agent, backend: { ...base.backend, pluginId: lease.pluginId, provenance: 'first_party', source: { kind: 'bundled' } },
                    // The vendor runtime transport is the substituted system boundary; source resolution is real.
                    createRuntime: async () => ({ sessions: { open: async () => nativeSession } }),
                    authorizeNewTurn: async () => ({ status: 'admitted' }),
                    executionSurfaces: { externalSession: createAgentExternalSessionsExecutionSurface(bounded) },
                    sessionInput: buildPluginSessionBindingInput({ directory, credentials: { ...credentials,
                        token: `header.${Buffer.from(JSON.stringify({ sub: 'account' })).toString('base64url')}.signature` } }),
                    createSessionHostServiceOwners: ({ signal, sessionId }) => createRealNativeHostOwners({
                        runtimeRegistry: null, identity: lease, agent, backend: base.backend,
                        hostSession: { session: client as never, machineId: 'machine', permissionHandler: {
                            handleToolCall: async () => ({ decision: 'denied' as const }),
                        } }, sessionId, directory, signal, happyHomeDir: directory,
                    }),
                });
                if (!plan.config.createSessionRuntime) throw new Error('Expected native Session factory');
                const created = await plan.config.createSessionRuntime({ directory, metadata, machineId: 'machine', session: client,
                    transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
                    getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
                } as never);
                disposeRuntime = () => created.operations.resetOrDisposeRuntime();
                const publications: AgentSessionRuntimeEvent[] = [];
                created.operations.subscribeRuntimeEvents((event) => { publications.push(event); });
                const emit = (event: AgentSessionRuntimeEvent) => { for (const listener of nativeListeners) listener(event); };
                emit({ kind: 'provider-session-id', sequence: 1, sessionId: 'fresh-session', emittedAtMs: 1,
                    providerSessionId: 'native-session' });
                expect(created.operations.readSessionIdentity().sessionId).toBe('native-session');
                expect(publications).toContainEqual(expect.objectContaining({ kind: 'provider-session-id', providerSessionId: 'native-session' }));
                emit({ kind: 'usage-observed', sequence: 2, sessionId: 'fresh-session', emittedAtMs: row.observedAt,
                    observationId: 'live-record', source: 'native-claude', scope: 'turn_delta',
                    accounting: { nativeSessionId: row.nativeSessionId, inferenceId: row.inferenceId },
                    tokens: { input: 10, output: 5, reasoning: 0, cacheRead: 3, cacheWrite: 2, total: 20 } });
                await vi.waitFor(() => expect(published).toHaveLength(1));
                const storage = await readOrCreateDeviceLocalSecretStorage({ path: keyPath });
                const identity = {
                    authority: { serverId: 'home', accountId: 'account', machineId: 'machine' }, storage,
                    agent: agent.identity!, nativeSessionId: row.nativeSessionId, inferenceId: row.inferenceId,
                };
                const capture = deriveNativeUsageAccountingIdentity({ ...identity, sourceKey: sourceProjection.sourceKey });
                const runtime = deriveNativeUsageOverlapIdentity({ ...identity, nativeSessionId: row.nativeSessionId!,
                    observationId: 'live-record', publication: 'observation' });
                expect(published[0]).toMatchObject({ externalKey: runtime.publicationKey, metadata: {
                    accountingSubject: { kind: 'native', machineId: 'machine', agent: agent.identity,
                        sourceRootKey: capture.sourceRootKey, nativeSessionKey: capture.nativeSessionKey },
                    usageAccounting: { path: 'runtime', status: 'available', nativeSessionKey: runtime.nativeSessionKey,
                        responseKey: runtime.responseKey },
                } });
            } finally {
                await disposeRuntime?.();
                resetActiveAccountSettingsSnapshotForTests();
                if (previousKeyPath) Object.defineProperty(happierConfiguration, 'deviceLocalSecretKeyFile', previousKeyPath);
                else Reflect.deleteProperty(happierConfiguration, 'deviceLocalSecretKeyFile');
            }
        });
    });

    type UsagePublisher = NonNullable<Parameters<typeof createNativeAgentSessionOperationsBase>[4]>;
    function createUsagePublishHarness(
        accountingWitness?: UsagePublisher['accountingWitness'],
        resolveAccountingWitness?: UsagePublisher['resolveAccountingWitness'],
    ) {
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        const session: AgentSessionRuntime = {
            send: vi.fn(async () => ({ status: 'admitted' as const })),
            watch(listener) {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
            dispose: vi.fn(),
        };
        const published: PublishInput[] = [];
        const runtime = createNativeAgentSessionOperations(session, 'session-usage', undefined, undefined, {
            provider: 'agent-runtime-native',
            ...(accountingWitness ? { accountingWitness } : {}),
            ...(resolveAccountingWitness ? { resolveAccountingWitness } : {}),
            publish: (input) => { published.push(input as PublishInput); },
        });
        // A subscriber is required to activate the underlying session subscription.
        runtime.subscribeRuntimeEvents(() => undefined);
        const emit = (event: AgentSessionRuntimeEvent) => {
            for (const listener of [...listeners]) listener(event);
        };
        return { emit, published, runtime };
    }

    it('keeps unwitnessed usage out of accounting and drains the accepted reply after transport acknowledgement', async () => {
        const { createKeyedStreamedTranscriptBridge } = await import('@/api/session/createKeyedStreamedTranscriptBridge');
        const { projectRuntimeTranscriptEvent } = await import('@/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent');
        const { emit, published, runtime } = createUsagePublishHarness();
        const liveBodies: ACPMessageData[] = [];
        const committedBodies: ACPMessageData[] = [];
        let acknowledge!: () => void;
        const acknowledgement = new Promise<void>((resolve) => { acknowledge = resolve; });
        // Only the outward transcript transport is substituted; native admission,
        // projection, stream segmentation, and terminal finalization remain real.
        const transcript = {
            sessionId: 'session-usage',
            sendAgentMessageEphemeral: (_provider: ACPProvider, body: ACPMessageData) => {
                liveBodies.push(body);
                return { accepted: true as const, epoch: 0 };
            },
            enqueueAgentMessageCommitted: async (_provider: ACPProvider, body: ACPMessageData) => {
                committedBodies.push(body);
                await acknowledgement;
                return { persisted: true, delivered: true };
            },
        };
        const bridge = createKeyedStreamedTranscriptBridge({ provider: 'codex', createSessionForStream: () => transcript });
        const acceptedKinds: string[] = [];
        let projection = Promise.resolve();
        const unsubscribe = runtime.subscribeRuntimeEvents((event) => {
            acceptedKinds.push(event.kind);
            projection = projection.then(async () => {
                await projectRuntimeTranscriptEvent({ session: transcript, provider: 'codex', runtimeMessageDeltaBridge: bridge, event });
            });
        });
        const shared = { sessionId: 'session-usage', emittedAtMs: 1 };
        emit({ ...shared, sequence: 1, kind: 'turn-start', turnId: 'host-turn', agentTurnId: 'native-turn', startedBy: 'provider' });
        emit(AgentSessionRuntimeEventSchema.parse({ ...shared, sequence: 2, kind: 'usage-observed', observationId: 'native-usage', turnId: 'native-turn',
            scope: 'session_cumulative', source: 'codex-app-server-token-usage', accounting: { nativeSessionId: 'unwitnessed-native' },
            tokens: { input: 1, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 2 } }));
        emit({ ...shared, sequence: 3, kind: 'message-delta', turnId: 'host-turn', channel: 'assistant', text: 'QA_HOST_R6_OK' });
        emit({ ...shared, sequence: 4, kind: 'turn-complete', turnId: 'host-turn', agentTurnId: 'native-turn' });

        await vi.waitFor(() => expect(committedBodies).toEqual([{ type: 'message', message: 'QA_HOST_R6_OK' }]));
        expect(acceptedKinds).toEqual(['turn-start', 'usage-observed', 'message-delta', 'turn-complete']);
        expect(published).toEqual([]);
        expect(liveBodies).toContainEqual({ type: 'message', message: 'QA_HOST_R6_OK' });
        let drained = false;
        void projection.then(() => { drained = true; });
        await Promise.resolve();
        expect(drained).toBe(false);
        acknowledge();
        await projection;
        expect(drained).toBe(true);
        unsubscribe();
        await runtime.resetOrDisposeRuntime('runtime_recovery');
    });

    it('publishes a rich usage observation without a native identity through canonical ingest', () => {
        const { emit, published } = createUsagePublishHarness();
        emit({
            sequence: 1,
            sessionId: 'session-usage',
            emittedAtMs: 900,
            kind: 'turn-start',
            turnId: 'turn-42',
            startedBy: 'provider',
        });
        emit({
            sequence: 5,
            sessionId: 'session-usage',
            emittedAtMs: 1_000,
            kind: 'usage-observed',
            observationId: 'obs-cumulative-1',
            promptCache: { lastUseAtMs: 900, ttlMs: 300_000 },
            turnId: 'turn-42',
            source: 'agent-runtime-native',
            scope: 'session_cumulative',
            modelId: 'claude-opus-4',
            tokens: { input: 100, output: 40, reasoning: 8, cacheRead: 5, cacheWrite: 3, total: 156 },
            cost: {
                reportedUsd: 0.12,
                estimatedUsd: 0.06,
                currency: 'USD',
                costSource: 'provider_reported',
                billingContext: 'api_usage',
            },
            context: {
                v: 1,
                modelId: 'claude-opus-4',
                usedTokens: 156,
                windowTokens: 200_000,
                totalProcessedTokens: 156,
                baselineTokens: 0,
                isAutoCompactEnabled: false,
                categories: null,
                observedAtMs: 1_000,
                source: 'provider_live',
            },
        });

        // The measurement survives without carrying unwitnessed provider identifiers.
        expect(published).toHaveLength(1);
        const call = published[0];
        expect(call.externalKey).toEqual(expect.any(String));
        expect(call.metadata).toEqual({ usageAccounting: {
            path: 'runtime', status: 'unknown', asOfMs: 1_000,
            runtimeEventOrder: { runtimeIncarnationId: expect.any(String), sequence: 5 },
        } });
        expect(call.turnId).toBe('turn-42');
        expect(call.observedAt).toBe(1_000);
        expect(call.observation).toMatchObject({
            source: 'agent-runtime-native',
            scope: 'session_cumulative',
            modelId: 'claude-opus-4',
            tokens: { input: 100, output: 40, reasoning: 8, cacheRead: 5, cacheWrite: 3, total: 156 },
            cost: { reportedUsd: 0.12, currency: 'USD', costSource: 'provider_reported', billingContext: 'api_usage' },
            contextUsedTokens: 156,
            contextWindowTokens: 200_000,
        });
        expect(call.observation.contextSnapshot).toMatchObject({ v: 1, usedTokens: 156, windowTokens: 200_000, source: 'provider_live' });
        expect(call.observation).toHaveProperty('promptCache', { lastUseAtMs: 900, ttlMs: 300_000 });

        // The very next hop (server ingest request builder) preserves every analytics field.
        const ingest = buildUsageEventIngestRequest({
            sessionId: 'session-usage',
            observedAt: call.observedAt,
            observation: call.observation,
            turnId: call.turnId,
            externalKey: call.externalKey,
            metadata: call.metadata,
        });
        expect(ingest?.metadata?.usageAccounting).not.toHaveProperty('nativeSessionId');
        expect(ingest?.metadata?.usageAccounting).not.toHaveProperty('inferenceId');
        expect(ingest).toMatchObject({
            sessionId: 'session-usage',
            agentId: 'agent-runtime-native',
            source: 'agent-runtime-native',
            scope: 'session_cumulative',
            isCumulative: true,
            externalKey: call.externalKey,
            promptCache: { lastUseAtMs: 900, ttlMs: 300_000 },
            turnId: 'turn-42',
            modelId: 'claude-opus-4',
            tokens: { input: 100, output: 40, reasoning: 8, cacheRead: 5, cacheWrite: 3, total: 156 },
            cost: { reportedUsd: 0.12, currency: 'USD', costSource: 'provider_reported', billingContext: 'api_usage' },
            context: { usedTokens: 156, windowTokens: 200_000 },
            metadata: call.metadata,
        });
    });

    it('stamps only an exact positively linked native accounting witness with device-local opaque identities', async () => {
        await withTempDir('usage-accounting-', async (directory) => {
            const storage = await readOrCreateDeviceLocalSecretStorage({ path: join(directory, 'device.key') });
            const { emit, published, runtime } = createUsagePublishHarness({
                authority: { serverId: 'home', accountId: 'account', machineId: 'machine' },
                storage, agent: { pluginId: 'acme.native', localId: 'assistant' },
                sourceKey: 'root:/private/native', nativeSessionId: 'native-session',
            });
            emit({ sequence: 1, sessionId: 'session-usage', emittedAtMs: 10, kind: 'turn-start', turnId: 'turn', startedBy: 'provider' });
            const usage = { sessionId: 'session-usage', emittedAtMs: 11, kind: 'usage-observed' as const,
                turnId: 'turn', scope: 'turn_delta' as const, source: 'fixture-native',
                tokens: { input: 3, output: 2, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 5 } };
            emit({ ...usage, sequence: 2, observationId: 'live-1', accounting: { nativeSessionId: 'native-session', inferenceId: 'native-inference' } });
            emit({ ...usage, sequence: 3, observationId: 'live-2', accounting: { nativeSessionId: 'other-session', inferenceId: 'native-inference' } });
            emit({ ...usage, sequence: 4, observationId: 'live-3', accounting: { nativeSessionId: 'native-session', inferenceId: 'partial-inference', historyComplete: false } });
            expect(published).toHaveLength(3);
            expect(published[0].metadata).toMatchObject({
                accountingSubject: { kind: 'native', machineId: 'machine', agent: { pluginId: 'acme.native', localId: 'assistant' },
                    sourceRootKey: expect.any(String), nativeSessionKey: expect.any(String) },
                usageAccounting: { path: 'runtime', status: 'available', inferenceId: expect.any(String) },
            });
            expect(published[1].metadata).toEqual({ usageAccounting: {
                path: 'runtime', status: 'unknown', asOfMs: 11,
                runtimeEventOrder: { runtimeIncarnationId: expect.any(String), sequence: 3 },
            } });
            expect(JSON.stringify(published[1])).not.toContain('other-session');
            expect(JSON.stringify(published[1])).not.toContain('native-inference');
            expect(published[2].metadata).toMatchObject({
                accountingSubject: published[0].metadata?.accountingSubject,
                usageAccounting: { path: 'runtime', status: 'partial', historyComplete: false, inferenceId: expect.any(String) },
            });
            expect(published[2].observation.tokens).toEqual(usage.tokens);
            const orders = published.map(call => readUsageAccountingMetadata(call.metadata)?.runtimeEventOrder);
            expect(orders.map(order => order?.sequence)).toEqual([2, 3, 4]);
            expect(new Set(orders.map(order => order?.runtimeIncarnationId)).size).toBe(1);
            const serialized = JSON.stringify(published[0].metadata);
            expect(serialized).not.toContain('/private/native');
            expect(serialized).not.toContain('native-session');
            expect(serialized).not.toContain('native-inference');
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        });
    });

    it('keeps a child native identity through the runtime bridge without borrowing the parent accounting witness', async () => {
        await withTempDir('usage-child-identity-', async directory => {
            const storage = await readOrCreateDeviceLocalSecretStorage({ path: join(directory, 'device.key') });
            const device = { authority: { serverId: 'home', accountId: 'account', machineId: 'machine' }, storage,
                agent: { pluginId: 'acme.native', localId: 'assistant' } };
            const { emit, published, runtime } = createUsagePublishHarness(
                { ...device, sourceKey: 'parent-root', nativeSessionId: 'parent-native' },
                async nativeSessionId => ({ ...device, nativeSessionId }),
            );
            emit(AgentSessionRuntimeEventSchema.parse({ sequence: 1, sessionId: 'session-usage', emittedAtMs: 10,
                kind: 'usage-observed', observationId: 'child-identity', source: 'native-statistics', scope: 'session_cumulative',
                accounting: { nativeSessionId: 'child-native', historyComplete: false } }));
            await vi.waitFor(() => expect(published).toHaveLength(1));
            const request = buildUsageEventIngestRequest({ sessionId: 'session-usage', ...published[0] });
            expect(request).toMatchObject({ tokens: { total: null, input: null, cacheRead: null },
                cost: { reportedUsd: null, estimatedUsd: null },
                metadata: { usageAccounting: { nativeSessionId: expect.any(String), historyComplete: false } } });
            expect(JSON.stringify(request).includes('child-native')).toBe(false);
            expect(request?.metadata).not.toHaveProperty('accountingSubject');
            expect(request?.metadata?.usageAccounting).not.toHaveProperty('inputIncludesCache');
            expect(request?.metadata?.usageAccounting).not.toHaveProperty('outputIncludesReasoning');
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        });
    });

    it('retains paid cumulative observations with explicit partial history but no guessed native source', async () => {
        await withTempDir('usage-rootless-accounting-', async directory => {
            const storage = await readOrCreateDeviceLocalSecretStorage({ path: join(directory, 'device.key') });
            const { emit, published, runtime } = createUsagePublishHarness({
                authority: { serverId: 'home', accountId: 'account', machineId: 'machine' }, storage,
                agent: { pluginId: 'acme.native', localId: 'assistant' }, nativeSessionId: 'unlinked-native',
            });
            emit({ sequence: 1, sessionId: 'session-usage', emittedAtMs: 10, kind: 'usage-observed',
                observationId: 'partial-statistics', source: 'native-statistics', scope: 'session_cumulative',
                accounting: { nativeSessionId: 'unlinked-native', historyComplete: false, inputIncludesCache: false, outputIncludesReasoning: false },
                tokens: { input: 5, output: 3, reasoning: 0, cacheRead: 2, cacheWrite: 0, total: 10 },
                cost: { currency: 'USD', reportedUsd: 0.5, estimatedUsd: 0, costSource: 'provider_reported' } });
            expect(published).toHaveLength(1);
            expect(published[0].observation).toMatchObject({ scope: 'session_cumulative', cost: { reportedUsd: 0.5 }, tokens: { input: 5, total: 10 } });
            expect(published[0].metadata).toEqual({ usageAccounting: { path: 'runtime', status: 'partial', asOfMs: 10,
                runtimeEventOrder: { runtimeIncarnationId: expect.any(String), sequence: 1 },
                nativeSessionId: expect.any(String), nativeSessionKey: expect.any(String),
                historyComplete: false, inputIncludesCache: false, outputIncludesReasoning: false } });
            expect(published[0].metadata).not.toHaveProperty('accountingSubject');
            expect(JSON.stringify(published[0]).includes('unlinked-native')).toBe(false);
            await runtime.resetOrDisposeRuntime('runtime_recovery');
        });
    });

    it('preserves scope precedence, cumulative flag, and per-model separation across delta/cumulative/final observations', () => {
        const { emit, published } = createUsagePublishHarness();
        const shared = { sessionId: 'session-usage', source: 'agent-runtime-native' } as const;
        emit({ sessionId: 'session-usage', sequence: 1, emittedAtMs: 5, kind: 'turn-start', turnId: 't1', startedBy: 'provider' });
        emit({ ...shared, sequence: 2, emittedAtMs: 10, kind: 'usage-observed', observationId: 'd1', turnId: 't1', scope: 'turn_delta', modelId: 'model-a', tokens: { input: 10, output: 5, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 15 } });
        emit({ ...shared, sequence: 3, emittedAtMs: 20, kind: 'usage-observed', observationId: 'c1', turnId: 't1', scope: 'session_cumulative', modelId: 'model-a', tokens: { input: 20, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 30 } });
        emit({ sessionId: 'session-usage', sequence: 4, emittedAtMs: 24, kind: 'turn-complete', turnId: 't1' });
        emit({ sessionId: 'session-usage', sequence: 5, emittedAtMs: 25, kind: 'turn-start', turnId: 't2', startedBy: 'provider' });
        emit({ ...shared, sequence: 6, emittedAtMs: 30, kind: 'usage-observed', observationId: 'f1', turnId: 't2', scope: 'session_final', modelId: 'model-b', tokens: { input: 40, output: 20, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 60 } });

        expect(published.map((call) => [call.observation.scope, call.externalKey, call.turnId, call.observation.modelId])).toEqual([
            ['turn_delta', 'd1', 't1', 'model-a'],
            ['session_cumulative', 'c1', 't1', 'model-a'],
            ['session_final', 'f1', 't2', 'model-b'],
        ]);
        // Ingest cumulative flag follows scope precedence (delta is not cumulative; cumulative/final are).
        expect(published.map((call) => buildUsageEventIngestRequest({
            sessionId: 'session-usage',
            observedAt: call.observedAt,
            observation: call.observation,
            turnId: call.turnId,
            externalKey: call.externalKey,
        })?.isCumulative)).toEqual([false, true, true]);
    });
});
