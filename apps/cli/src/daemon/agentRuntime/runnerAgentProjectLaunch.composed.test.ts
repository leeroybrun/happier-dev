import { openFiniteConversationFixture } from '../../../../../packages/plugin-sdk/src/testing/finiteConversationFixture.js';
import { createPreparedSessionStart } from '@/testkit/preparedSessionStart';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { afterEach, expect, it, onTestFailed, onTestFinished, vi } from 'vitest';
import axios from 'axios';
import { mkdir, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import * as fs from 'node:fs';
import * as nativeProcess from '@happier-dev/cli-common/process';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import type { ProjectTrustContentV1 } from '@happier-dev/protocol/workspaces/projectSetup/projectTrustRowV1';
import { ProjectTrustMutationRequestV1Schema, ProjectTrustReadRequestV1Schema } from '@happier-dev/protocol/workspaces/projectSetup/projectTrustRowV1';
import { createProjectSessionRuntimeFixture } from '@/daemon/testkit/projectSessionRuntimeFixture';
import { createInstalledProjectFiniteRuntime } from '@/daemon/startup/createInstalledProjectFiniteRuntime';
import { createHostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import type { ProjectSetupAnswers } from '@/workspaces/projectSetup/projectAgentNativeLaunch';
import { createProjectWorkerAdmission } from '@/workspaces/execution/projectWorkerAdmission';
import { createDaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import { prepareProjectAgentLaunch } from '@/workspaces/projectSetup/projectAgentLaunch';
import { createProjectSetupTrustClient } from '@/workspaces/projectSetup/projectSetupTrust';
import { createProjectSetupSuccessStore } from '@/workspaces/projectSetup/projectSetupSuccess';
import { projectRuntimeAccountRowsInput } from '@/workspaces/projectAccountRows';
import { createTerminalPtySessionManager } from '@/terminal/pty/sessions';
import { readDaemonTerminalPtyConfig } from '@/terminal/pty/config';
import type { PtyProcess, PtyExitEvent, PtySpawnParams } from '@/terminal/pty/provider';
import type { ProjectSetupOperationContext } from '@/workspaces/projectSetup/projectSetupExecution';
import { authorizePluginExecLaunchForHost, createStablePluginExecService, issueAgentNativeLaunchQualifierForHost,
  type ProjectNativeToolchainIoForHost } from '@/plugins/runtime/invocation/services/exec';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';
import { createRunnerAgentProjectLaunchInvocation } from './runnerAgentProjectLaunch';
import { authorizeRunnerAgentTurnAdmission } from './runnerAgentTurnAdmission';
import { createAgentSessionRunnerFactoryBinding } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { writeGitTurnIdentity } from '@/scm/gitTurnIdentity';
import { decodeBase64, getRandomBytes } from '@/api/encryption';
import { readOrCreateInstallationIdentitySync } from '@/daemon/identity/store';
import { deriveSessionGitIdentityKeyV1, sealSessionGitIdentityV1 } from '@happier-dev/protocol/scm/sessionGitIdentityV1';
import { readStoredCredentialsForServerId, writeStoredCredentialsForServerId } from '@/persistence';
import { type AgentExecutionRunRuntimeContextV1,
  type AgentExecutionRunOpenRequest, type AgentExecutionRunConversationEventV1, type AgentRuntime } from '@happier-dev/plugin-sdk/agents/runtime';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { createVoiceSessionContextLease } from '@/agent/runtime/bridges/executionRun/testkit/nativeSessionContext';
import type { SessionProviderInputOutcome } from '@happier-dev/agent-session-host/providerInputOutcome';
import { createCodexAppServerRuntime } from '../../../../../packages/plugins/codex/src/agent/runtime/appServer/runtime';
import { createCodexNativeAppServerClient } from '../../../../../packages/plugins/codex/src/agent/runtime/appServer/client';
import { createCodexNativeAppServerSessionRuntime } from '../../../../../packages/plugins/codex/src/agent/runtime/appServer/native';
import type { AgentSessionRuntime, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import type { PluginDaemonModuleNamespace } from '@/plugins/runtime/types';
import { bindRequesterSessionRuntimeMachineAdmissionCurrentness } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { MachineAdmissionVerifyResponseV1Schema, SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { matchesTerminalRequesterCustody } from '@/terminal/pty/custody';
import { performance } from 'node:perf_hooks';
import { logger } from '@/utils/logger';
import { createProductionPluginInvocationServiceOwners } from '@/plugins/runtime/invocation/services/production';
import { createNativeAgentExecutionRunHostRuntime, createNativeAgentSessionInteractionHostRuntime } from '@/agent/runtime/bridges/executionRun/nativeAgentExecutionRun';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { ProjectAccountRowReadRequestV1Schema, ProjectAccountRowReadResponseV1Schema, type StartProjectV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { createSavedSecretMaterializerV1 } from '@/settings/secrets/savedSecretCatalog';
import { SavedSecretResourceMaterialsResponseV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { AIBackendProfileSchema } from '@happier-dev/protocol/profiles/backendProfileSchema';
import { ProfileRecordV1Schema, sealProfileRecordContentV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { artifactListResponse } from '@/testkit/http/artifactHome';
import { accountSettingsParse } from '@happier-dev/protocol';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import type { CallerInputConstraintsV1 } from '@happier-dev/protocol/auth/callerInputConstraintsV1';

import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { runAgentIsolationMemberReadinessBoundary } from '@/daemon/agentIsolation/agentIsolationEffects.testkit';
import { readAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { selectHostRequesterExecutionIdentity, type HostAgentIsolationLaunchContext } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { workspaceCheckoutNativeBoundary as checkout } from '@/workspaces/activation/workspaceCheckoutNative.testkit';
import { runWorkspaceEffectWorker } from '@/workspaces/activation/workspaceEffectWorker';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, realpathSync: Object.assign(vi.fn(actual.realpathSync), { native: actual.realpathSync.native }) };
});

vi.mock('@happier-dev/cli-common/process', async importOriginal => {
  const actual = await importOriginal<typeof nativeProcess>();
  return { ...actual, execFileWithDeadline: vi.fn(actual.execFileWithDeadline) };
});

vi.mock('fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  const { workspaceCheckoutNativeBoundary, workspaceCheckoutFilesystemBoundary } =
    await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  const filesystem = workspaceCheckoutFilesystemBoundary(actual);
  return { ...filesystem, open: (...args: Parameters<typeof actual.open>) => {
    if (workspaceCheckoutNativeBoundary.identity.getStore() !== 'member'
        && workspaceCheckoutNativeBoundary.privateRoots.some(root => String(args[0]).startsWith(`${root}/`))) {
      throw Object.assign(new Error('daemon cannot read member checkout'), { code: 'EACCES' });
    }
    return Reflect.apply(filesystem.open, filesystem, args);
  } };
});

vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const { workspaceCheckoutNativeBoundary, spawnWorkspaceCheckoutNativeBoundary } =
    await import('@/workspaces/activation/workspaceCheckoutNative.testkit');
  return { ...actual, spawn: (command: string, args: readonly string[], options: import('node:child_process').SpawnOptions) =>
    workspaceCheckoutNativeBoundary.launch && args.slice(-2).join(' ') === '/managed/happier agent-launch'
      ? spawnWorkspaceCheckoutNativeBoundary(actual.spawn, options) : actual.spawn(command, args, options) };
});

afterEach(() => {
  checkout.reset();
  vi.mocked(fs.realpathSync).mockReset();
  vi.mocked(nativeProcess.execFileWithDeadline).mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function harness(options: Readonly<{ setup?: boolean; autostart?: boolean; trusted?: boolean; boundRequester?: boolean; hostToolchain?: boolean;
  projectSecret?: 'saved' | 'missing' | 'stale' | 'overlay' | 'profile'; publishUnrelatedPreference?: boolean;
  machineAccess?: NonNullable<Parameters<typeof createProjectSessionRuntimeFixture>[0]>['machineAccess'];
  accountSettings?: NonNullable<Parameters<typeof createProjectSessionRuntimeFixture>[0]>['accountSettings'] }> = {}) {
  const refs = { project: formatSharedSavedSecretRefV1('native-project-secret'), invocation: formatSharedSavedSecretRefV1('native-invocation-secret') };
  const custodianAccountId = options.machineAccess?.custodianAccountId ?? 'custodian';
  const homeServerIdentityId = options.machineAccess ? 'srv_fixture_git_home' : undefined;
  const f = await createProjectSessionRuntimeFixture({ ...(options.boundRequester ? { boundSessionId: 'session' } : {}),
    ...(options.machineAccess ? { homeServerIdentityId, machineAccess: options.machineAccess } : {}),
    accountSettings: options.accountSettings });
  const profile = ProfileRecordV1Schema.parse({ v: 1, id: 'native-profile', enabled: true, promptStack: [],
    secretBindings: { TOKEN: refs.invocation }, definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({
      id: 'native-profile', name: 'Native Profile', envVarRequirements: [{ name: 'TOKEN', kind: 'secret', required: true }],
    }) } });
  await writeStoredCredentialsForServerId('session-home', { token: 'custodian-token', encryption: null });
  const custodianCredentials = await readStoredCredentialsForServerId('session-home');
  if (!custodianCredentials) throw new Error('Missing real installed custodian credentials');
  // Machine lookup is an HTTP boundary; Session-custody preparation must not
  // need a foreign Machine or a second ApiClient/Session runtime.
  const api = { getMachine: async () => null };
  const cwd = join(f.directory, 'accepted-project');
  await mkdir(join(cwd, '.happier'), { recursive: true });
  const manifest = { version: 1, toolchain: options.hostToolchain ? { kind: 'host' }
    : { kind: 'toolchain', tool: 'mise', configPath: 'mise.toml' },
    ...(options.autostart ? { services: { web: { source: { kind: 'command', command: 'printf web' }, runtime: { autostart: true } } } } : {}),
    ...(options.projectSecret ? { environmentVariables: [{ name: 'TOKEN', kind: 'secret', required: true }] } : {}),
    ...(options.setup ? { workspace: { setup: [{ kind: 'command', command: 'printf setup' }] } } : {}) };
  await writeFile(join(cwd, '.happier/project.json'), JSON.stringify(manifest));
  await writeFile(join(cwd, 'mise.toml'), '[env]\nNATIVE = "active"\n');
  let projectKey = 'project';
  let workspaceAssociated = true;
  let rowRevision = 1;
  let trust: ProjectTrustContentV1 | null = null;
  let trustWrites = 0;
  const resources = (['project', 'invocation'] as const).map(source => ({ resourceId: `native-${source}-secret`,
    ownerAccountId: 'requester', displayName: source, kind: 'token' as const, encryptionMode: 'plain' as const,
    revision: 1, materialStatus: 'ready' as const,
    storedContent: sealSavedSecretResourceStoredContentV1({ resourceId: `native-${source}-secret`, mode: 'plain',
      content: { v: 1, name: source, kind: 'token', value: `private-${source}-value` } }) }));
  if (options.projectSecret) {
    const get = vi.mocked(axios.get);
    const originalGet = get.getMockImplementation()!;
    get.mockImplementation(async (...args) => {
      const path = new URL(String(args[0])).pathname;
      if (options.projectSecret === 'profile') {
        if (path === '/v1/artifacts') return { status: 200, data: artifactListResponse(String(args[0]), []) };
        if (path === '/v1/account/entity-rows/profiles/reference-guard') return { status: 200, data: { status: 'ready', revision: 1 } };
        if (path === '/v1/account/entity-rows/profiles/transfer') return { status: 200, data: { status: 'absent' } };
        if (path === '/v1/account/entity-rows/profiles') return { status: 200, data: { status: 'listed',
          rows: [{ id: profile.id, revision: 1, content: sealProfileRecordContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain', material: null, record: profile }) }],
          nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: 1, transferControl: { status: 'absent' } } };
        if (path === '/v1/account/authoring-memory/lastUsedProfile') return { status: 200, data: { status: 'absent' } };
      }
      return path === '/v1/account/saved-secrets/resources/materials'
        ? { status: 200, data: SavedSecretResourceMaterialsResponseV1Schema.parse({ resources: resources.map(resource => ({
        resourceId: resource.resourceId, encryptionMode: resource.encryptionMode, storedContent: resource.storedContent, recipientEnvelope: null,
        entry: { ref: formatSharedSavedSecretRefV1(resource.resourceId), source: 'shared_resource', relationship: 'owner',
          ownerAccountId: 'requester', name: resource.displayName, kind: 'token', revision: 1, materialStatus: 'ready',
          capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } })) }) }
        : originalGet(...args);
    });
  }
  const accountReadTokens: unknown[] = [];
  vi.spyOn(axios, 'post').mockImplementation(async (url, body, requestOptions) => {
    accountReadTokens.push(requestOptions?.headers?.Authorization);
    if (String(url).endsWith('/admission/verify')) return { status: 200,
      data: MachineAdmissionVerifyResponseV1Schema.parse({ v: 1, ok: true }) };
    if (String(url).endsWith('/project-trust/read')) {
      const requested = ProjectTrustReadRequestV1Schema.parse(body).project;
      const found = trust?.t === 'plain' && trust.v.project.serverId === requested.serverId && trust.v.project.projectId === requested.projectId;
      return { status: 200, data: found ? { status: 'present', revision: 1, content: trust } : { status: 'absent' } };
    }
    if (String(url).endsWith('/project-trust/mutate')) {
      trustWrites++;
      trust = ProjectTrustMutationRequestV1Schema.parse(body).content;
      return { status: 200, data: { status: 'updated', revision: 1, cursor: 1 } };
    }
    if (String(url).endsWith('/project-rows/list')) {
      if (!workspaceAssociated || homeServerIdentityId && body.serverId === homeServerIdentityId) {
        return { status: 200, data: { status: 'listed', coverage: 'complete', rows: [] } };
      }
      const key = { kind: 'workspace-ref', serverId: 'session-home', id: 'workspace' };
      return { status: 200, data: { status: 'listed', coverage: 'complete', rows: [{ key, revision: rowRevision,
        content: { t: 'plain', v: { key, value: { id: 'workspace', serverId: 'session-home', machineId: 'machine',
          rootPath: cwd, projectKey, createdAtMs: 1 } } } }] } };
    }
    if (String(url).endsWith('/project-rows/read')) {
      const key = ProjectAccountRowReadRequestV1Schema.parse(body).key;
      const present = options.projectSecret && options.projectSecret !== 'missing' && key.kind === 'project-organization';
      return { status: 200, data: ProjectAccountRowReadResponseV1Schema.parse(present
        ? { status: 'present', row: { key, revision: 1, content: { t: 'plain', v: { key,
          value: { environmentBindings: { v: 1, bindings: {
            TOKEN: { ref: refs.project, revision: options.projectSecret === 'saved' ? 1 : 2 },
            REMOVED: { ref: formatSharedSavedSecretRefV1('removed-secret'), revision: 1 },
          } } } } } } } : { status: 'absent' }) };
    }
    throw new Error(`Unexpected Home write: ${new URL(String(url)).pathname}`);
  });
  if (options.boundRequester) bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: f.bootstrap,
    boundary: { machineId: 'machine', daemonToken: 'custodian-token', isHomeCurrent: f.isHomeCurrent, readInstallation: () => f.installation } });
  let nativeEffects = 0;
  let toolReads = 0;
  let available = true;
  let duringNative: (() => Promise<void>) | undefined;
  // Installed tool discovery and native process IO are the OS boundary. The
  // Project/Account/trust/effect/Exec admission graph remains production code.
  const environmentIo: ProjectNativeToolchainIoForHost = {
    resolveTool: async () => available ? { executablePath: '/tools/mise', version: '2026.10.4' } : null,
    async run(request) { nativeEffects++; await duringNative?.(); return { exitCode: 0,
      stdout: 'PATH=/native/bin\0NATIVE=active\0' + (request.env.TOKEN ? `TOKEN=${request.env.TOKEN}\0` : '') }; },
    createInvocation: () => environmentIo,
  };
  const nativeIo = { commandIo: { resolveTool: async () => {
    toolReads++;
    return available ? { executablePath: '/tools/mise', version: '2026.10.4' } : null;
  } }, environmentIo };
  const controller = new AbortController();
  const signal = controller.signal;
  const ingress = { signal, requesterSessionBootstrap: f.bootstrap };
  const spawned: Array<{ launch: PtySpawnParams; exit(code: number): void }> = [];
  const terminalSessions = createTerminalPtySessionManager({ ptyProvider: { spawn(launch) {
    const listeners = new Set<(event: PtyExitEvent) => void>();
    const pty: PtyProcess = { pid: 12345, ownedProcessGroupId: 12345, write() {}, resize() {}, kill() {},
      onData: () => ({ dispose() {} }),
      onExit(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; } };
    spawned.push({ launch, exit: exitCode => { for (const listener of listeners) listener({ exitCode, signal: 0 }); } });
    return pty;
  } }, probeProcessGroup: () => 'absent', stopProcessTree: async () => {},
    config: readDaemonTerminalPtyConfig({}).sessionManager, env: { SHELL: '/bin/bash' }, platform: 'linux' });
  onTestFinished(() => terminalSessions.dispose());
  const published: Array<{ operationId: string; state: string }> = [];
  const operationRuntime = createHostActionOperationRuntime({ machineId: 'machine', resolveAccountId: async () => 'custodian',
    supportsCoreCancellation: () => true, publishSnapshot: ({ operationId, state }) => { published.push({ operationId, state }); },
    custodyBinding: { serverId: 'session-home', installationId: f.installation.installationId } });
  const admission = createProjectWorkerAdmission({ machineId: 'machine', admissionDrain: createDaemonAdmissionDrain(),
    readPolicy: async () => ({ status: 'ready', policy: { accepting: true, runAtMost: 1 }, source: 'default', metadataVersion: 1 }) });
  const autostarts: Array<{ input: unknown; activeWork: ReturnType<typeof admission.dependencies> }> = [];
  const childExecutor = createActionExecutor({
    // The native launcher is the process boundary; setup admission, child issuance and Action policy stay real.
    runtimeActionExecute: async ({ input }) => {
      autostarts.push({ input, activeWork: admission.dependencies() });
      return { protocolVersion: 1, machineId: 'machine', targetId: 'web', status: 'succeeded',
        snapshot: { v: 1, machineId: 'machine', updatedAt: 1, targets: [] } };
    },
  });
  const autostartContext: ActionExecutorContext = { surface: 'ui', authority: 'present_user', serverId: 'session-home',
    runtimeAccountId: 'requester', executeHostReviewedChildAction: (actionId, input, context) => childExecutor.execute(actionId, input, context) };
  const factory = createInstalledProjectFiniteRuntime({ api, credentials: custodianCredentials,
    externalActionAccountId: custodianAccountId, finiteServerId: 'session-home', finiteServerHttpBaseUrl: 'https://session-home.test', registeredMachineId: 'machine',
    admission, nativeIo, successHomeDir: join(f.directory, 'success'), isCurrent: async () => true,
    prepareBetween: async () => { throw new Error('No worker preparation expected'); }, resolveCurrentMachineExecutionOriginContext: async () => null });
  const resolveRuntime = (context: typeof ingress) => factory({ operationRuntime, terminalSessions }, context);
  const runtime = await resolveRuntime(ingress);
  if (!runtime) throw new Error('Missing installed Session Project runtime');
  const reviewed = await prepareProjectAgentLaunch({ cwd, machineId: 'machine', serverId: 'session-home', serverHttpBaseUrl: 'https://session-home.test',
    ...(options.projectSecret ? { environmentBindings: { v: 1, bindings: { TOKEN: {
      ref: options.projectSecret === 'overlay' || options.projectSecret === 'profile' ? refs.invocation : refs.project, revision: 1 } } },
      secretEnvironment: { accountSettings: {}, settingsSecretsReadKeys: [], savedSecretMaterializer: createSavedSecretMaterializerV1({
        accountSettings: {}, settingsSecretsReadKeys: [], resources, resourceCatalogState: 'ready' }) } } : {}),
    account: projectRuntimeAccountRowsInput(runtime), nativeIo: runtime.nativeIo, successHomeDir: runtime.successHomeDir,
    platform: { os: (runtime.platform ?? process.platform) === 'win32' ? 'windows' : runtime.platform ?? process.platform,
      arch: runtime.arch ?? process.arch }, signal });
  if (reviewed.kind !== 'prepared') throw new Error(`Project review failed: ${JSON.stringify(reviewed)}`);
  const plan = reviewed.outcome.plan;
  if (options.trusted !== false) await createProjectSetupTrustClient({ credentials: f.bootstrap.credentials, serverHttpBaseUrl: 'https://session-home.test' })
    .approveReviewedEffect({ project: plan.project, expectedRevision: 'absent', authority: 'present_user',
      reviewedEffectDigest: plan.reviewedEffectDigest, currentEffectDigest: plan.reviewedEffectDigest, approvedAtMs: 1 });
  let runnerCurrent = true;
  let publishedUnrelatedPreference = false;
  const requesterIsCurrent = () => {
    const current = f.bootstrap.isCurrent();
    const snapshot = f.bootstrap.savedSecretOperationContext.readSnapshot();
    if (options.publishUnrelatedPreference && !publishedUnrelatedPreference && snapshot?.savedSecretCatalogState === 'ready') {
      publishedUnrelatedPreference = true;
      // Keep the real requester check. Publish on its continuation after the
      // operation acquired material, before native launch consumes revisions.
      void current.then(async () => {
        await f.bootstrap.savedSecretOperationContext.replaceAccountSettings({ ...snapshot,
          settingsVersion: snapshot.settingsVersion + 1,
          settings: accountSettingsParse({ ...snapshot.settings, preferredLanguage: 'fr' }) });
      });
    }
    return current;
  };
  const invocation = createRunnerAgentProjectLaunchInvocation({ cwd, signal, sessionId: 'session', followsSessionTurns: true,
    ...(options.projectSecret === 'profile' ? { references: { profileId: 'native-profile' } } : {}),
    ...(options.projectSecret === 'overlay' ? { references: { secretReferenceOverlay: { v: 1, bindings: {
      TOKEN: { ref: refs.invocation, revision: 1 },
      REMOVED: { ref: formatSharedSavedSecretRefV1('removed-secret'), revision: 1 },
    } } } } : {}),
    requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent }, isCurrent: () => runnerCurrent,
    resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
  onTestFinished(() => invocation.disposeProjectAgentLaunch());
  const executable = { kind: 'systemTool' as const, id: 'fixture.agent' };
  const service = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
    resolveExecutable: async () => ({ command: '/installed/agent', args: ['installed-agent'] }), resolvePath: async () => cwd,
    prepareAgentNativeLaunch: invocation.prepareAgentNativeLaunch });
  const launch = (childCwd = cwd, agentIsolation: HostAgentIsolationLaunchContext | null = null) =>
    authorizePluginExecLaunchForHost(service, { executable, cwd: childCwd, args: ['--resume'], env: { ORIGINAL: 'host' } },
      { agentIsolation, nativeLaunch: issueAgentNativeLaunchQualifierForHost(service, () => agentIsolation
        ? { v: 1, socketPath: join(f.directory, 'mcp.sock'), bearerToken: 'fixture-token' } : undefined) });
  const missingCustody = createRunnerAgentProjectLaunchInvocation({ cwd, signal, isCurrent: () => true,
    resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
  onTestFinished(() => missingCustody.disposeProjectAgentLaunch());
  const missingCustodyService = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
    resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
    prepareAgentNativeLaunch: missingCustody.prepareAgentNativeLaunch });
  const scope = { accountId: f.bootstrap.attribution.accountId, machineId: 'machine', sessionId: 'session' };
  let coldOperationId: string | undefined;
  /** What the people of this Session answered about setup, as the daemon keeps it. */
  const setupAnswers: ProjectSetupAnswers = new Map();
  const launchWithOperation = async (concurrent = false, afterSettlement = false) => {
    let authorized: Awaited<ReturnType<typeof launch>> | undefined;
    let launchAfterSettlement: (() => Promise<Awaited<ReturnType<typeof launch>>>) | undefined;
    const result = await operationRuntime.observeExecution({ actionId: 'session.spawn_new', input: createPreparedSessionStart('original-cold-start'),
      sessionId: 'session', rpcContext: ingress, execute: async operation => {
        coldOperationId = operation.operationAcceptance?.operationId;
        const retained = createRunnerAgentProjectLaunchInvocation({ cwd, signal: operation.signal, sessionId: 'session', setupAnswers,
          requester: { bootstrap: f.bootstrap, isCurrent: f.bootstrap.isCurrent }, isCurrent: () => true,
          operation: { ...operation, ...(options.autostart ? { setupAutostart: {
            parent: { actionId: 'session.spawn_new' as const, input: createPreparedSessionStart('original-cold-start') },
            context: autostartContext,
          } } : {}) } satisfies ProjectSetupOperationContext,
          resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
        onTestFinished(() => retained.disposeProjectAgentLaunch());
        const retainedService = createStablePluginExecService({ signal: operation.signal,
          isOccurrenceCurrent: () => true, resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
          prepareAgentNativeLaunch: retained.prepareAgentNativeLaunch });
        const authorize = () => authorizePluginExecLaunchForHost(retainedService, { executable, cwd },
          { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(retainedService) });
        if (afterSettlement) launchAfterSettlement = authorize;
        else if (concurrent) {
          const launches = await Promise.all([authorize(), authorize()]);
          authorized = launches[0];
          await launches[1].release();
        } else authorized = await authorize();
        return { ok: true, result: { type: 'success', disposition: 'created', sessionId: 'session',
          executionTarget: { serverId: 'session-home', machineId: 'machine' }, organizationPlacement: { folderId: null, tagIds: [] },
          initialInput: { status: 'notRequested' } } };
      } });
    if (!result.ok) throw Object.assign(new Error(result.errorCode), { code: result.errorCode });
    if (launchAfterSettlement) return await launchAfterSettlement();
    if (!authorized) throw new Error('Original launch did not complete');
    return authorized;
  };
  /** The Session's own restart: no start is waiting for it, so nobody can be asked. */
  const launchReopened = async () => {
    const reopened = createRunnerAgentProjectLaunchInvocation({ cwd, signal, sessionId: 'session', reopensUnasked: () => true,
      requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent }, isCurrent: () => true,
      resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
    onTestFinished(() => reopened.disposeProjectAgentLaunch());
    const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
      resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
      prepareAgentNativeLaunch: reopened.prepareAgentNativeLaunch });
    return await authorizePluginExecLaunchForHost(exec, { executable, cwd },
      { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
  };
  return { launch, launchReopened, launchWithOperation, spawned, autostarts, cwd, admission, scope, invocation,
    mayReadTerminal: (terminalId: string, accountId: string) => {
      const custody = terminalSessions.getCustody(terminalId);
      return custody !== null && matchesTerminalRequesterCustody(custody, { serverId: 'session-home', accountId, machineId: 'machine',
        installationId: f.installation.installationId });
    },
    /** A background Run of the Session, started by its person or, over the Session's sharing, by another one. */
    async startBackgroundRun(from?: Readonly<{ accountId: string }>) {
      const runs = new AbortController();
      const questions: boolean[] = [];
      const run = createRunnerAgentProjectLaunchInvocation({ cwd, signal: runs.signal, sessionId: 'session', isCurrent: () => true, setupAnswers,
        requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent },
        executionRun: { runId: 'background-run', read: async () => { throw new Error('Not read here'); }, stop: async () => ({ ok: true }),
          onSetupQuestion: open => { if (questions.at(-1) !== open) questions.push(open); } },
        resolveRuntime: async context => {
          const own = await factory({ operationRuntime, terminalSessions }, context);
          return own && from ? { ...own, accountId: from.accountId } : own;
        } });
      onTestFinished(() => run.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal: runs.signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: run.prepareAgentNativeLaunch });
      let settled = false;
      const launching = authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) }).finally(() => { settled = true; });
      void launching.catch(() => {});
      // A Run that asks, or runs the setup, holds the setup's place.
      await vi.waitFor(() => expect(settled || admission.dependencies().length > 0).toBe(true));
      if (settled) { await (await launching).release(); expect(questions).not.toContain(true); return 'started'; }
      await expect.poll(() => questions.at(-1)).toBe(true);
      runs.abort();
      await launching.catch(() => {});
      // Stopped before anybody answered: its Session's process is told that nothing waits any more.
      expect(questions.at(-1)).toBe(false);
      return 'asked';
    },
    /** A Run of the computer owner whose setup runs through, and which then ends; what their App was told about it. */
    async endBackgroundRun() {
      const run = { runId: 'ending-run', status: 'running' as 'running' | 'succeeded', startedAtMs: Date.now() };
      const ending = createRunnerAgentProjectLaunchInvocation({ cwd, signal, sessionId: 'session', isCurrent: () => true,
        requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent },
        executionRun: { runId: run.runId, stop: async () => ({ ok: true }), read: async () => ({ callId: 'call', sidechainId: 'side', intent: 'delegate',
          backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'default', retentionPolicy: 'ephemeral', runClass: 'bounded',
          ioMode: 'request_response', ...run, ...(run.status === 'running' ? {} : { finishedAtMs: Date.now() }) }) },
        resolveRuntime: async context => {
          const own = await factory({ operationRuntime, terminalSessions }, context);
          return own && { ...own, accountId: 'custodian' };
        } });
      onTestFinished(() => ending.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: ending.prepareAgentNativeLaunch });
      const launching = authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
      void launching.catch(() => {});
      await expect.poll(() => spawned.length).toBe(1);
      spawned[0]!.exit(0);
      await (await launching).release();
      const states = () => published.flatMap(entry => entry.operationId === run.runId ? [entry.state] : []);
      await expect.poll(() => states().at(-1)).toBe('running');
      run.status = 'succeeded';
      await ending.disposeProjectAgentLaunch();
      return { states, read: () => operationRuntime.handlers.getV2({ operationId: run.runId }) };
    },
    async launchRun(isForAnotherPerson: boolean) {
      const run = createRunnerAgentProjectLaunchInvocation({ cwd, signal, sessionId: 'session', isCurrent: () => true,
        requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent },
        readRunRequest: () => ({ requester: { serverId: 'session-home', accountId: isForAnotherPerson ? 'guest' : 'requester' },
          requestRef: 'input', persona: { serverId: 'session-home', sessionId: 'session' }, origin: null }),
        resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
      onTestFinished(() => run.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: run.prepareAgentNativeLaunch });
      return await authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
    },
    async launchWithUnboundMachineAdmission() {
      const admitted = createRunnerAgentProjectLaunchInvocation({ cwd, signal, isCurrent: () => true,
        ingress: { signal, machineAdmission: SocketRpcMachineAdmissionContextV1Schema.parse({
          actorAccountId: 'requester', custodianAccountId: 'custodian', machineId: 'machine',
          installationId: f.installation.installationId, role: 'use', encryptionMode: 'plain' }) },
        resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context),
        resolveInstalledAccountRuntime: () => factory({ operationRuntime, terminalSessions }, { signal }) });
      onTestFinished(() => admitted.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: admitted.prepareAgentNativeLaunch });
      return await authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
    },
    async launchWithTokenLimits(callerInputConstraints: CallerInputConstraintsV1) {
      const run = createRunnerAgentProjectLaunchInvocation({ cwd, signal, isCurrent: () => true,
        requester: { bootstrap: f.bootstrap, isCurrent: requesterIsCurrent }, ingress: { ...ingress, callerInputConstraints },
        resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
      onTestFinished(() => run.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: run.prepareAgentNativeLaunch });
      return await authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
    },
    async launchWithheldAccountRun() {
      const bootstrap = { ...f.bootstrap, settingsWithheld: true as const };
      const run = createRunnerAgentProjectLaunchInvocation({ cwd, signal, isCurrent: () => true,
        requester: { bootstrap, isCurrent: requesterIsCurrent }, ingress: { signal, requesterSessionBootstrap: bootstrap },
        resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context) });
      onTestFinished(() => run.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: run.prepareAgentNativeLaunch });
      return await authorizePluginExecLaunchForHost(exec, { executable, cwd },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
    },
    async launchScopedSession(gitIdentity?: Readonly<{ name: string; email: string }>, brought?: Readonly<{
      project: StartProjectV1; startNames?: readonly string[]; env?: Readonly<Record<string, string>>; withoutSignIn?: true; reopensUnasked?: true; asRun?: true }>, operation?: ProjectSetupOperationContext) {
      const admitted = createRunnerAgentProjectLaunchInvocation({ cwd, signal, isCurrent: () => true, ...(operation ? { operation } : {}), reopensUnasked: () => Boolean(brought?.reopensUnasked),
        ...(brought?.asRun ? { sessionId: 'guest-session', executionRun: { runId: 'guest-run',
          read: async () => { throw new Error('This Run asks nobody'); }, stop: async () => ({ ok: true }) } } : {}), scopedSession: { accountId: 'guest', gitIdentity,
        ...(brought ? { startNames: brought.startNames, readProject: async () => {
          // What the Home and the sealed grant gave this computer for the guest's Session, and the computer's own runtime facts.
          const host = await factory({ operationRuntime, terminalSessions }, { signal });
          if (!host) throw new Error('Missing installed runtime');
          const authorization = await projectExternalActionRequesterHttpAuthorization({ serverId: 'session-home', serverIdentityId: 'session-home-identity',
            serverHttpBaseUrl: 'https://session-home.test', target: { kind: 'machine', machineId: 'machine' }, rootAdmitted: true,
            installationId: f.installation.installationId, privateKey: f.installation.privateKey,
            authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'guest-root',
            binding: { accountId: 'guest', authentication: { kind: 'account', tokenEpoch: 1 }, serverIdentityId: 'session-home-identity', machineId: 'machine',
              custodianAccountId: 'custodian', installationId: f.installation.installationId, actionId: 'session.spawn_new', requestId: 'guest-start',
              requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' }, accountEncryptionMode: 'e2ee',
              restrictedTarget: true, restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [],
              ...(brought.withoutSignIn ? {} : { sealsRequesterSignIn: true }) } }) });
          const http = authorization?.requesterHttpProjection;
          if (!authorization || !http) throw new Error('Missing the start its Home signed');
          return { host, project: brought.project, authorization, requester: http };
        } } : {}) },
        resolveRuntime: context => factory({ operationRuntime, terminalSessions }, context),
        resolveInstalledAccountRuntime: () => factory({ operationRuntime, terminalSessions }, { signal }) });
      onTestFinished(() => admitted.disposeProjectAgentLaunch());
      const exec = createStablePluginExecService({ signal, isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: '/installed/agent' }), resolvePath: async () => cwd,
        prepareAgentNativeLaunch: admitted.prepareAgentNativeLaunch });
      return await authorizePluginExecLaunchForHost(exec, { executable, cwd, ...(brought?.env ? { env: brought.env } : {}) },
        { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(exec) });
    },
    /** The start another person asked for from their App, as this computer keeps it while it waits for them. */
    async startScopedSession(project: StartProjectV1, creationKey = 'guest-start', withoutSignIn?: true) {
      let launched: Awaited<ReturnType<typeof this.launchScopedSession>> | undefined;
      const guest = { accountId: 'guest', machineId: 'machine', sessionId: 'guest-session' };
      const result = operationRuntime.observeExecution({ actionId: 'session.spawn_new', input: createPreparedSessionStart(creationKey),
        sessionId: guest.sessionId, rpcContext: { signal, machineAdmission: SocketRpcMachineAdmissionContextV1Schema.parse({
          actorAccountId: 'guest', custodianAccountId: 'custodian', machineId: 'machine',
          installationId: f.installation.installationId, role: 'use', encryptionMode: 'e2ee' }) },
        execute: async operation => {
          launched = await this.launchScopedSession(undefined, { project, withoutSignIn }, operation);
          return { ok: true, result: { type: 'success', disposition: 'created', sessionId: guest.sessionId,
            executionTarget: { serverId: 'session-home', machineId: 'machine' }, organizationPlacement: { folderId: null, tagIds: [] },
            initialInput: { status: 'notRequested' } } };
        } });
      const read = () => operationRuntime.store.list(guest).items.find(item => item.setupReview);
      return { asked: read, launched: result.then(value => {
        if (!value.ok) throw Object.assign(new Error(value.errorCode), { code: value.errorCode });
        return launched!;
      }), decide: (digest: string, skipForInvocation = false) => operationRuntime.decideSetupReview(guest, read()!.operationId,
        { serverId: 'session-home', machineId: 'machine', workspaceId: 'guest-folder', rootPath: cwd }, 'setup', { reviewedEffectDigest: digest, skipForInvocation }) };
    },
    projectLaunchContext: { requester: { bootstrap: f.bootstrap, isCurrent: f.bootstrap.isCurrent }, isCurrent: () => true,
      resolveRuntime: (context: Parameters<typeof factory>[1]) => factory({ operationRuntime, terminalSessions }, context) },
    operation: () => coldOperationId ? operationRuntime.store.get(scope, coldOperationId) : null,
    decide: (digest: string, skipForInvocation = false) => operationRuntime.decideSetupReview(scope, coldOperationId!,
      { serverId: 'session-home', machineId: 'machine', workspaceId: 'workspace', rootPath: cwd }, 'setup',
      { reviewedEffectDigest: digest, skipForInvocation }),
    cancel: () => operationRuntime.runner.cancel(scope, coldOperationId!),
    trustWrites: () => trustWrites,
    operations: () => operationRuntime.store.list(scope).items,
    completion: () => createProjectSetupSuccessStore({ homeDir: runtime.successHomeDir! }).read({
      serverId: 'session-home', machineId: 'machine', workspaceRefId: 'workspace' }),
    async remember(digest: string, operationId = coldOperationId) {
      await createProjectSetupTrustClient({ credentials: f.bootstrap.credentials, serverHttpBaseUrl: 'https://session-home.test' })
        .approveReviewedEffect({ project: plan.project, expectedRevision: 'absent', authority: 'present_user',
          reviewedEffectDigest: digest, currentEffectDigest: digest, approvedAtMs: 2 });
      await operationRuntime.handlers.getV2({ operationId: operationId!, refreshSetupReview: true }, ingress);
    },
    clearTrust: () => { trust = null; },
    async changeSetup() { await writeFile(join(cwd, '.happier/project.json'), JSON.stringify({ ...manifest,
      workspace: { setup: [{ kind: 'command', command: 'printf changed' }] } })); },
    removeWorkspaceAssociation() { workspaceAssociated = false; },
    reassignProject() { projectKey = 'replacement-project'; rowRevision++; },
    retireRunner: () => { runnerCurrent = false; },
    publishedUnrelatedPreference: () => publishedUnrelatedPreference,
    nativeEffects: () => nativeEffects, toolReads: () => toolReads, unavailable: () => { available = false; },
    accountReadTokens: () => [...accountReadTokens],
    launchWithoutRequester: () => authorizePluginExecLaunchForHost(missingCustodyService, { executable, cwd },
      { agentIsolation: null, nativeLaunch: issueAgentNativeLaunchQualifierForHost(missingCustodyService) }),
    async selectChild() { await writeFile(join(cwd, '.happier/project.json'), JSON.stringify({ ...manifest, devcontainer: {} })); },
    async markCompleted() { await createProjectSetupSuccessStore({ homeDir: runtime.successHomeDir! }).recordCompletion({
      serverId: 'session-home', machineId: 'machine', workspaceRefId: 'workspace' }, { v: 1, workspaceRefId: 'workspace',
      ...plan.successBasis, completedAtMs: 1 }); },
    changeProjectDuringNative() { duringNative = async () => { projectKey = 'reassigned-project'; rowRevision++; }; },
  };
}

it('refuses shared Machine launch without requester custody before using the installed Account', async () => {
  const h = await harness();
  await expect(h.launchWithUnboundMachineAdmission()).rejects.toMatchObject({ code: 'project_requester_credentials_unavailable' });
  expect(h.nativeEffects()).toBe(0);
});

it("opens a person's own Run whose API token limits its models and permissions", async () => {
  const h = await harness({ boundRequester: true });
  const launch = await h.launchWithTokenLimits({ models: null, permissionModes: ['read-only'] });
  try { expect(launch.env.NATIVE).toBe('active'); }
  finally { await launch.release(); }
});

async function openRetainedProjectRun(session: AgentSessionRuntime, cwd: string) {
  const host = createNativeAgentSessionInteractionHostRuntime({
    runtime: { sessions: { open: () => session } },
    lease: { pluginId: 'happier.agent.codex', pluginVersion: '1.0.0', agentId: 'codex', localAgentId: 'codex',
      occurrenceId: 'run', isCurrent: () => true },
    options: { cwd, runId: 'run', scope: 'session_owned', backendId: 'codex', permissionMode: 'read_only' },
    sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
    createSessionContext: ({ services, signal }) => {
      const fixture = createVoiceSessionContextLease({ services, signal, async dispose() {} });
      return { ...fixture, context: { ...fixture.context, agent: { id: 'codex' },
        session: { ...fixture.context.session, id: 'session' } } };
    },
  });
  onTestFinished(() => host.dispose());
  await host.provisionRuntime({ resumeRuntimeId: 'thread' });
  return host;
}

it('retains a known host executable-resolution refusal before native input dispatch', async () => {
  const controller = new AbortController();
  onTestFinished(() => controller.abort());
  let executableDispatches = 0;
  const exec = createStablePluginExecService({
    signal: controller.signal, isOccurrenceCurrent: () => true,
    resolveExecutable: async () => { executableDispatches++; return { command: process.execPath }; },
    resolvePath: async () => process.cwd(),
  });
  const runtime = createCodexAppServerRuntime({ directory: process.cwd(), happierSessionId: 'session', host: {
    baseProcessEnv: {}, logger: { debug() {}, warn() {} },
    accountUsage: { resolveSourceContext: async () => null, recordSnapshot: async () => ({ status: 'recorded' }),
      adoptProvisionalRecord: async () => ({ status: 'adopted', fromRecordId: 'from', toRecordId: 'to' }) },
    createClient: async () => await createCodexNativeAppServerClient({ exec, processEnv: {},
      transport: { kind: 'daemonProxy' }, signal: controller.signal }),
  } });
  const native = createCodexNativeAppServerSessionRuntime(runtime, 'session');
  const host = await openRetainedProjectRun(native, process.cwd());
  const result = await host.deliverInput('run', { text: 'Start' }, { localId: 'input' });
  expect(executableDispatches).toBe(0);
  expect(result).toMatchObject({ status: 'rejected', diagnostic: { code: 'plugin_exec_system_tool_resolution_unavailable' } });
});

it.each(['before_launch', 'after_dispatch'] as const)('preserves native input custody across a known host refusal: %s', async phase => {
  const h = await harness();
  let turnDispatched = false;
  const nativeMethods: string[] = [];
  const appServer = createCodexAppServerRuntime({ directory: h.cwd, happierSessionId: 'session', host: {
    baseProcessEnv: {}, logger: { debug() {}, warn() {} },
    accountUsage: { resolveSourceContext: async () => null, recordSnapshot: async () => ({ status: 'recorded' }),
      adoptProvisionalRecord: async () => ({ status: 'adopted', fromRecordId: 'from', toRecordId: 'to' }) },
    async createClient() {
      // Native process/transport boundary: real host Project and Exec admission
      // must complete before this fixture can receive any native turn.
      const launch = await h.launch();
      await launch.release();
      return { launchFeatures: { realtimeConversationAdvertised: false },
        async request(method) {
          nativeMethods.push(method);
          if (method === 'thread/start') return { thread: { id: 'native-thread' } };
          if (method === 'turn/start') {
            turnDispatched = true;
            h.retireRunner();
            await h.launch();
            throw new Error('Expected the retired runner to refuse launch');
          }
          return {};
        },
        async notify() {}, registerRequestHandler: () => () => {}, registerNotificationHandler: () => () => {},
        onNativeEvent: () => () => {}, onExit: () => () => {}, async dispose() {},
      };
    },
  } });
  const native = createCodexNativeAppServerSessionRuntime(appServer, 'session');
  onTestFinished(() => native.dispose());
  const events: AgentSessionRuntimeEvent[] = [];
  native.watch(event => events.push(event));
  if (phase === 'before_launch') {
    h.retireRunner();
    await expect(h.launch()).rejects.toMatchObject({ code: 'project_requester_credentials_unavailable' });
  }
  const host = await openRetainedProjectRun(native, h.cwd);
  const outcomes: SessionProviderInputOutcome[] = [];
  const unsubscribe = host.subscribeProviderInputOutcomes?.(outcome => outcomes.push(outcome));
  onTestFinished(() => unsubscribe?.());
  const result = await host.deliverInput('run', { text: 'Start' }, { localId: 'input' });
  expect(result, nativeMethods.join(', ')).toMatchObject(phase === 'before_launch'
    ? { status: 'rejected', diagnostic: { code: 'project_requester_credentials_unavailable' } }
    : { status: 'unavailable', diagnostic: { code: 'codex_send_outcome_unknown' } });
  expect(turnDispatched, nativeMethods.join(', ')).toBe(phase === 'after_dispatch');
  expect(events.some(event => event.kind === 'input-custody-unknown')).toBe(phase === 'after_dispatch');
  expect(events.some(event => event.kind === 'input-accepted')).toBe(false);
  expect(outcomes).toContainEqual(expect.objectContaining(phase === 'before_launch'
    ? { kind: 'rejected_before_effect', localId: 'input', diagnostic: expect.objectContaining({
      code: 'project_requester_credentials_unavailable', severity: 'error', message: expect.any(String),
    }) }
    : { kind: 'effect_may_have_occurred', localId: 'input', issue: expect.objectContaining({
      code: 'codex_send_outcome_unknown', severity: 'error', message: expect.any(String),
    }) }));
  if (phase === 'before_launch') expect(h.nativeEffects()).toBe(0);
  if (phase === 'before_launch') await expect(h.launch()).rejects.toMatchObject({
    execLaunch: 'notStarted', data: { execLaunch: 'notStarted' } });
});

it('remeasures native Project inputs once per launch checkpoint without repeating full preparation', async () => {
  const h = await harness();
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = h.toolReads();
    const startedAt = performance.now();
    const launch = await h.launch();
    await launch.release();
    const toolReads = h.toolReads() - before;
    console.info('R7 Project native preparation source measurement', {
      attempt, durationMs: Math.round(performance.now() - startedAt), toolReads,
    });
    // Installed tool identity is genuine OS-boundary work. One initial review
    // and the two Exec checkpoints each remeasure it once; a second launch
    // must do the same fresh work rather than reuse settled admission.
    expect(toolReads).toBe(3);
    expect(h.nativeEffects()).toBe(attempt + 1);
  }
});

it('reads Project rows only for admission and final launch with the host toolchain', async () => {
  const h = await harness({ hostToolchain: true });
  const post = vi.mocked(axios.post);
  const before = post.mock.calls.length;
  const launch = await h.launch();
  await launch.release();

  expect(h.nativeEffects()).toBe(0);
  const paths = post.mock.calls.slice(before).map(([url]) => new URL(String(url)).pathname);
  expect(paths.filter(path => path === '/v1/account/project-rows/list')).toHaveLength(2);
  expect(paths.filter(path => path === '/v1/account/project-rows/read')).toHaveLength(2);
});

it('retains admitted requester authority across native launch checkpoints without Home rechecks', async () => {
  const h = await harness({ boundRequester: true });
  const get = vi.mocked(axios.get);
  const post = vi.mocked(axios.post);
  for (let attempt = 0; attempt < 2; attempt++) {
    get.mockClear(); post.mockClear();
    const launch = await h.launch();
    expect(launch.env.NATIVE).toBe('active');
    await launch.release();
    const sessionReads = get.mock.calls.filter(([url]) => String(url).endsWith('/v2/sessions/session')).length;
    const profileReads = get.mock.calls.filter(([url]) => String(url).endsWith('/v1/account/profile')).length;
    const accessReads = get.mock.calls.filter(([url]) => String(url).endsWith('/v1/machines/machine')).length;
    const admissionReads = post.mock.calls.filter(([url]) => String(url).endsWith('/admission/verify')).length;
    // The original Session admission owns authority. Native production keeps
    // running while that local invocation is active, without fresh Home checks.
    expect({ sessionReads, profileReads, accessReads, admissionReads }).toEqual({
      sessionReads: 0, profileReads: 0, accessReads: 0, admissionReads: 0,
    });
    expect(h.nativeEffects()).toBe(attempt + 1);
  }
  h.retireRunner();
  await expect(h.launch()).rejects.toMatchObject({ code: 'project_requester_credentials_unavailable' });
  expect(h.nativeEffects()).toBe(2);
});

it('prepares a fresh zero-step native Project through installed Session custody before final Agent authorization', async () => {
  const h = await harness();
  const launch = await h.launch();
  try {
    expect(launch).toMatchObject({ command: '/installed/agent', args: ['installed-agent', '--resume'], cwd: h.cwd,
      env: { PATH: '/native/bin', NATIVE: 'active' } });
    expect(launch.env).not.toHaveProperty('ORIGINAL');
    expect(h.nativeEffects()).toBe(1);
  } finally { await launch.release(); }
});

it.skipIf(process.platform !== 'linux')('confines an isolated native launch with requester-owned Project path facts', async () => {
  const h = await harness({ machineAccess: { custodianAccountId: 'custodian', role: 'use' } });
  const control = await h.launch();
  await control.release();
  const home = join(h.cwd, '..');
  const sibling = h.cwd + '-sibling';
  await mkdir(sibling);
  const requesterIdentity = { kind: 'isolated' as const, separationRequired: true,
    requester: h.projectLaunchContext.requester.bootstrap.attribution };
  const member = { ...deriveAgentIsolationMemberIdentity({ ...requesterIdentity, homeServerIdentityId: 'srv_fixture_git_home' }),
    home, workspaceRoot: home, agentUid: 997, agentGid: 997 };
  const sessionMcpContext = { v: 1 as const, socketPath: join(home, 'mcp.sock'), bearerToken: 'fixture-token' };
  const isolation: HostAgentIsolationLaunchContext = { requesterIdentity, read: () => ({
    enabled: true, status: { kind: 'effective', platform: 'linux' }, workspaceRoots: [home], memberIdentity: member,
    localTransport: { agentUid: member.agentUid, agentGid: member.agentGid },
    launch: { managedHappierBinaryPath: '/managed/happier', runtimeHome: join(home, 'runtime'),
      selectedEnvironmentKeys: [], selectedMaterials: [], sessionMcpContext },
  }) };
  checkout.privateRoots = [h.cwd];
  checkout.launch = async (input, output) => {
    const frame = await readAgentLaunchFrame(input);
    expect(frame).toMatchObject({ cwd: home, nativeIdentity: { agentUid: member.agentUid }, args: ['workspace-effect'] });
    await runWorkspaceEffectWorker([], { input, output, signal: new AbortController().signal, currentDirectory: () => home });
  };
  const { realpathSync } = await vi.importActual<typeof fs>('node:fs');
  vi.mocked(fs.realpathSync).mockImplementation(path => {
    if (checkout.identity.getStore() !== 'member'
        && (String(path) === h.cwd || String(path).startsWith(`${h.cwd}/`) || String(path) === sibling)) {
      throw Object.assign(new Error('daemon cannot traverse member home'), { code: 'EACCES' });
    }
    return realpathSync(path);
  });
  const { execFileWithDeadline } = await vi.importActual<typeof nativeProcess>('@happier-dev/cli-common/process');
  let memberPathProbeUnavailable = false;
  vi.mocked(nativeProcess.execFileWithDeadline).mockImplementation(async (...request) => {
    const [command, args, options] = request;
    if (command === 'sudo' && args?.includes('/managed/happier') && options?.inputBytes) {
      const frame = await readAgentLaunchFrame(Readable.from([options.inputBytes], { objectMode: false }), undefined, true);
      if ('action' in frame && frame.action === 'resolve_cwd') {
        if (memberPathProbeUnavailable) throw Object.assign(new Error('RunAs probe failed'), { code: 'ENOENT' });
        if (frame.cwd === join(h.cwd, 'missing')) {
          return { stdout: JSON.stringify({ status: 'unavailable', reason: 'cwd_unavailable' }), stderr: '' };
        }
      }
      const result = await runAgentIsolationMemberReadinessBoundary({ request, nativeHome: { path: home, uid: member.agentUid } });
      if (result) return result;
    }
    return execFileWithDeadline(...request);
  });

  await expect(h.launch(sibling, isolation)).rejects.toMatchObject({ code: 'outside_root' });
  const manifest = join(h.cwd, '.happier/project.json');
  const outsideManifest = join(sibling, 'project.json');
  await rename(manifest, outsideManifest);
  await symlink(outsideManifest, manifest);
  try {
    await expect(h.launch(h.cwd, isolation)).rejects.toMatchObject({ code: 'project_workspace_unavailable' });
    expect(h.nativeEffects()).toBe(1);
  } finally {
    await unlink(manifest);
    await rename(outsideManifest, manifest);
  }
  const launch = await h.launch(h.cwd, isolation);
  try {
    const payload = await readAgentLaunchFrame(Readable.from([launch.stdinPreamble!], { objectMode: false }));
    expect(payload).toMatchObject({ cwd: h.cwd, nativeIdentity: { agentUid: member.agentUid },
      args: ['installed-agent', '--resume'], environment: { NATIVE: 'active' } });
  } finally { await launch.release(); }
  expect(h.nativeEffects()).toBe(2);
  h.removeWorkspaceAssociation();
  const unassociated = await h.launch(h.cwd, isolation);
  await unassociated.release();
  await expect(h.launch(join(h.cwd, 'missing'), isolation)).rejects.toMatchObject({ code: 'outside_root' });
  memberPathProbeUnavailable = true;
  await expect(h.launch(h.cwd, isolation)).rejects.toMatchObject({
    code: 'agent_isolation_unavailable', retryable: false, details: { reason: 'launch_probe_failed', status: 'effective', launchKind: 'exec' },
  });
  expect(h.nativeEffects()).toBe(2);
});

const guestGitIdentity = { name: 'Guest Person', email: 'guest@example.test' };
const guestRepositoryGitIdentity = { name: 'Guest Repository', email: 'repo@example.test' };

it.each([
  { label: 'guest on a shared Machine', custodian: false, person: guestGitIdentity,
    expected: 'Guest Person <guest@example.test>' },
  { label: 'guest in a repository with its own identity', custodian: false, repository: guestRepositoryGitIdentity,
    person: guestGitIdentity, expected: 'Guest Repository <repo@example.test>',
    secondRepositoryExpected: 'Guest Repository <repo@example.test>' },
  { label: 'Machine custodian in a repository with its own identity', custodian: true,
    repository: guestRepositoryGitIdentity, person: null, expected: 'Guest Repository <repo@example.test>',
    secondRepositoryExpected: 'Machine Person <machine@example.test>' },
  { label: 'guest in a repository with a multiline identity', custodian: false,
    repository: { ...guestRepositoryGitIdentity, name: 'Invalid\nName' }, person: guestGitIdentity,
    expected: 'Guest Person <guest@example.test>' },
  { label: 'guest in a repository with a control character in its identity', custodian: false,
    repository: { ...guestRepositoryGitIdentity, name: 'Invalid\tName' }, person: guestGitIdentity,
    expected: 'Guest Person <guest@example.test>' },
  { label: 'guest in a repository with an identity containing brackets', custodian: false,
    repository: { ...guestRepositoryGitIdentity, email: '<repo@example.test>' }, person: guestGitIdentity,
    expected: 'Guest Person <guest@example.test>' },
  { label: 'guest without an identity', custodian: false, person: null, expected: null },
])('prepares the Git environment for $label', async ({ custodian, repository, person, expected, secondRepositoryExpected }) => {
  const h = await harness({
    boundRequester: true,
    machineAccess: { custodianAccountId: custodian ? 'requester' : 'custodian', role: 'manage' },
    accountSettings: { scmGitIdentity: person },
  });
  const global = join(h.cwd, 'machine.gitconfig');
  await writeFile(global, '[user]\nname = Machine Person\nemail = machine@example.test\n');
  const git = (args: string[], environment: Readonly<Record<string, string>> = {}, cwd = h.cwd) => execFileSync('git', args, {
    cwd, stdio: 'pipe', encoding: 'utf8',
    env: { ...environment, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' },
  });
  git(['init']);
  if (repository) {
    git(['config', '--local', 'user.name', repository.name]);
    git(['config', '--local', 'user.email', repository.email]);
  }
  const launch = await h.launch();
  try {
    if (secondRepositoryExpected) {
      const secondRepository = join(h.cwd, '..', 'second-repository');
      await mkdir(secondRepository);
      git(['init'], {}, secondRepository);
      git(['commit', '--allow-empty', '-m', 'Identity probe'], launch.env, secondRepository);
      expect(git(['log', '-1', '--format=%an <%ae>%n%cn <%ce>'], {}, secondRepository).trim())
        .toBe([secondRepositoryExpected, secondRepositoryExpected].join('\n'));
    }
    for (const variable of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
      if (expected) expect(git(['var', variable], launch.env)).toContain(expected);
      else expect(() => git(['var', variable], launch.env)).toThrow(/empty ident/i);
    }
  } finally { await launch.release(); }
});

it('names the person whose turn it is in the Git commands of a running Session Agent', async () => {
  const h = await harness({ boundRequester: true, machineAccess: { custodianAccountId: 'requester', role: 'manage' } });
  const global = join(h.cwd, 'machine.gitconfig');
  await writeFile(global, '[user]\nname = Machine Person\nemail = machine@example.test\n');
  const git = (args: string[], environment: Readonly<Record<string, string>> = {}, cwd = h.cwd) => execFileSync('git', args, {
    cwd, stdio: 'pipe', encoding: 'utf8',
    env: { ...environment, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' },
  });
  const second = join(h.cwd, '..', 'second-repository');
  await mkdir(second);
  git(['init']); git(['init'], {}, second);
  git(['config', 'user.name', 'Owner Here']); git(['config', 'user.email', 'owner@example.test']);
  const retainedAgent = createAgentSessionRunnerFactoryBinding({ v: 1, pluginId: 'acme.agent', pluginVersion: '1.0.0',
    agentId: 'agent', localAgentId: 'agent', sourceCustody: { kind: 'managed', immutableGenerationId: 'g', installSource: 'localPath' },
    locator: { module: './agent.js', export: 'createAgentRuntime', runtimeApiVersion: 1 },
    normalizedModulePath: 'agent.js', loadMode: 'immutable-js' });
  // The daemon admits turns of kept Sessions before it has read its computer's isolation record.
  const unread: HostAgentIsolationLaunchContext = { read: () => ({ enabled: true, status: { kind: 'unavailable', code: 'metadata_unavailable' }, workspaceRoots: [] }) };
  const sessionOnThisComputer = { homeId: 'home-identity', sessionId: 'session',
    installationPrivateKey: decodeBase64(readOrCreateInstallationIdentitySync().privateKey, 'base64url') };
  const sealName = (messageId: string) => sealSessionGitIdentityV1({ key: deriveSessionGitIdentityKeyV1(sessionOnThisComputer), sessionId: 'session',
    accountId: 'guest', messageId, identity: { name: 'Guest "G" Person', email: 'guest@example.test' }, randomBytes: getRandomBytes })!;
  const startTurn = async (accountId: string, sealedGitIdentityV1?: string) => expect(await authorizeRunnerAgentTurnAdmission({ retainedAgent,
    ...(sealedGitIdentityV1 ? { sealedGitIdentityV1 } : {}),
    session: { sessionId: 'session', accountId: 'requester', agentIsolation: unread.read(), readHomeId: async () => 'home-identity' },
    witness: { turnId: 'turn', inputId: 'input', userMessageSeq: 1, userMessageSeqs: [1], actionRequestAttributionV1: {
      requester: { accountId, serverId: 'session-home' }, requestRef: 'input',
      persona: { serverId: 'session-home', sessionId: 'session' }, origin: null } } }))
    .toMatchObject({ ok: true, result: { status: 'admitted' } });
  const shell = await h.launch();
  // Some Agents hide variables with secret-looking names from their shell.
  const hidden = Object.fromEntries(Object.entries(shell.env).filter(([name]) => !/KEY|TOKEN|SECRET|PASS|CRED|AUTH/i.test(name)));
  const commit = (environment: Readonly<Record<string, string>>, cwd = h.cwd) => {
    git(['commit', '--allow-empty', '-m', 'Identity probe'], environment, cwd);
    return git(['log', '-1', '--format=%an <%ae>|%cn <%ce>'], {}, cwd).trim();
  };
  const both = (person: string) => `${person}|${person}`;
  try {
    const own = () => {
      for (const environment of [shell.env, hidden]) {
        expect(commit(environment)).toBe(both('Owner Here <owner@example.test>'));
        expect(commit(environment, second)).toBe(both('Machine Person <machine@example.test>'));
      }
    };
    await startTurn('requester');
    own();
    await startTurn('guest');
    for (const environment of [shell.env, hidden]) for (const cwd of [h.cwd, second]) {
      expect(() => commit(environment, cwd)).toThrow(/tell me who you are/i);
      expect(() => git(['stash', 'list'], environment, cwd)).not.toThrow();
    }
    // A value taken from another message names nobody.
    await startTurn('guest', sealName('another-input'));
    expect(() => commit(shell.env)).toThrow(/tell me who you are/i);
    await startTurn('guest', sealName('input'));
    for (const environment of [shell.env, hidden]) for (const cwd of [h.cwd, second]) {
      expect(commit(environment, cwd)).toBe(both('Guest "G" Person <guest@example.test>'));
    }
    await startTurn('requester');
    own();
  } finally { await shell.release(); }
});

it.each([['nobody named', true, false], ['their own name', true, true], ['the name in the repository', false, false]] as const)('starts a Run for a person with %s', async (_label, isForAnotherPerson, named) => {
  const h = await harness({ boundRequester: true, machineAccess: { custodianAccountId: 'requester', role: 'manage' } });
  const git = (args: string[], environment: Readonly<Record<string, string>> = {}) => execFileSync('git', args, {
    cwd: h.cwd, stdio: 'pipe', encoding: 'utf8', env: { ...environment, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
  git(['init']); git(['config', 'user.name', 'Owner Here']); git(['config', 'user.email', 'owner@example.test']);
  await writeGitTurnIdentity('session', named ? { accountId: 'guest', person: { name: 'Guest Person', email: 'guest@example.test' } } : 'own', { isolated: false });
  const launch = await h.launchRun(isForAnotherPerson);
  try {
    if (named) expect(git(['var', 'GIT_AUTHOR_IDENT'], launch.env)).toContain('Guest Person <guest@example.test>');
    else if (isForAnotherPerson) expect(() => git(['var', 'GIT_AUTHOR_IDENT'], launch.env)).toThrow(/empty ident/i);
    else expect(git(['var', 'GIT_AUTHOR_IDENT'], launch.env)).toContain('Owner Here <owner@example.test>');
  } finally { await launch.release(); }
});

it.each(['saved', 'overlay', 'profile'] as const)('launches with the %s Project secret reference despite an unrelated Account publication', async projectSecret => {
  const h = await harness({ projectSecret, publishUnrelatedPreference: true });
  const launch = await h.launch();
  try {
    expect(launch.env.TOKEN).toBe(projectSecret === 'saved' ? 'private-project-value' : 'private-invocation-value');
    expect(launch.env).not.toHaveProperty('REMOVED');
    expect(h.nativeEffects()).toBe(1);
    expect(h.publishedUnrelatedPreference()).toBe(true);
  } finally { await launch.release(); }
});

it.each(['missing', 'stale'] as const)('refuses a %s required Project secret before native effects', async projectSecret => {
  const h = await harness({ projectSecret });
  await expect(h.launch()).rejects.toMatchObject({ code: 'project_environment_binding_unavailable' });
  expect(h.nativeEffects()).toBe(0);
});

it('prepares a detached Run through its production invocation services and issued native launch qualifier', async () => {
  const h = await harness();
  const executable = { kind: 'systemTool' as const, id: 'fixture.agent' };
  const owners = createProductionPluginInvocationServiceOwners({ loggerSink: { write() {} },
    exec: { resolveExecutable: async () => ({ command: '/installed/agent', args: ['installed-agent'] }), resolvePath: async () => h.cwd } });
  onTestFinished(() => owners.dispose());
  const services = owners.createOperationServices({ plugin: { id: 'acme.agent', version: '1.0.0' },
    contribution: { id: 'agent', qualifiedId: 'acme.agent/agents/agent' }, occurrenceId: 'run-occurrence',
    correlationId: 'detached-run', surface: 'agent', signal: new AbortController().signal, isOccurrenceCurrent: () => true }, {
    filesystemRoots: { pluginData: h.cwd, workspace: h.cwd, projects: new Map() },
    hostAccessRequests: [{ required: true, request: { id: 'agent', capability: 'process', reason: 'Launch Agent', scope: { executables: [executable] } } }],
    prepareAgentNativeLaunch: h.invocation.prepareAgentNativeLaunch,
  });
  const generic = await authorizePluginExecLaunchForHost(services.exec, { executable, cwd: h.cwd }, { agentIsolation: null });
  await generic.release();
  expect(h.nativeEffects()).toBe(0);
  const runtime: AgentRuntime = { executionRuns: { async open(_request, context) {
    expect('session' in context).toBe(false);
    const launch = await authorizePluginExecLaunchForHost(context.services.exec, { executable, cwd: h.cwd, args: ['--resume'] },
      { agentIsolation: null, nativeLaunch: context.executionRun.services.nativeLaunch });
    try { expect(launch).toMatchObject({ command: '/installed/agent', args: ['installed-agent', '--resume'], cwd: h.cwd,
      env: { PATH: '/native/bin', NATIVE: 'active' } }); }
    finally { await launch.release(); }
    return { async send() { return { status: 'admitted' as const }; }, async stop() { return { status: 'notRunning' as const }; },
      watch() { return { dispose() {} }; }, async dispose() {} };
  } } };
  const host = createNativeAgentExecutionRunHostRuntime({ runtime,
    lease: { pluginId: 'acme.agent', pluginVersion: '1.0.0', agentId: 'acme.agent/agent', localAgentId: 'agent', occurrenceId: 'run-occurrence', isCurrent: () => true },
    options: { cwd: h.cwd, runId: 'detached-run', scope: 'detached', backendId: 'acme.agent/agent', permissionMode: 'default', start: { intent: 'delegate' } },
    supportsResume: true, services: Promise.resolve(services) });
  try { await host.provisionRuntime({ initialPrompt: 'Start' }); expect(h.nativeEffects()).toBe(1); }
  finally { await host.dispose(); }
});

it.each(['continue', 'cancel'] as const)('serializes concurrent qualified native setup within the original startup operation: %s', async decision => {
  const h = await harness({ setup: true, trusted: false });
  const launching = h.launchWithOperation(true);
  let settled = false;
  void launching.then(() => { settled = true; }, () => undefined);
  onTestFinished(() => { h.cancel(); });
  await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  if (decision === 'cancel') {
    h.cancel();
    await expect(launching).rejects.toBeDefined();
    expect(h.spawned).toHaveLength(0);
    expect(h.admission.dependencies()).toHaveLength(0);
    return;
  }
  await h.decide(h.operation()!.setupReview!.reviewedEffectDigest);
  await expect.poll(() => h.spawned.length).toBe(1);
  h.spawned[0]!.exit(0);
  await expect.poll(() => settled).toBe(true);
  const launch = await launching;
  try { expect(h.spawned).toHaveLength(1); expect(h.operations()).toHaveLength(1); }
  finally { await launch.release(); }
});

it('diagnoses the pending preparation phase and cancellation source without exception contents', async () => {
  const h = await harness({ setup: true, trusted: false });
  const log = vi.spyOn(logger, 'debug');
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  onTestFinished(() => { h.cancel(); });
  await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  h.cancel();
  await expect(launching).rejects.toBeDefined();
  const diagnostic = log.mock.calls.find(([message, fields]) => message === '[PluginExec] Native launch preparation phase'
    && fields && typeof fields === 'object' && 'phase' in fields && fields.phase === 'project_preparation'
    && 'status' in fields && fields.status === 'failed');
  expect(diagnostic?.[1]).toMatchObject({ pendingPhase: 'setup_review', abortSources: expect.arrayContaining(['operation']),
    abortReason: 'abort' });
  expect(diagnostic?.[1]).not.toHaveProperty('error');
});

it('settles native preparation when the retained startup can no longer publish Setup review', async () => {
  const h = await harness({ setup: true, trusted: false });
  let refusal: unknown;
  void h.launchWithOperation(false, true).catch(error => { refusal = error; });
  await expect.poll(() => h.operation()?.state).toBe('succeeded');
  await expect.poll(() => refusal).toMatchObject({ code: 'project_setup_consent_required',
    details: { kind: 'pendingApproval', code: 'project_setup_consent_required', reviewedEffectDigest: expect.any(String) } });
  expect(h.operation()?.setupReview).toBeUndefined();
  expect(h.spawned).toHaveLength(0);
});

it('executes trusted cold setup inside the original startup reservation before authorizing the Agent', async () => {
  const h = await harness({ setup: true });
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.spawned.length).toBe(1);
  expect(h.operation()).toMatchObject({ actionId: 'session.spawn_new', state: 'running' });
  expect(h.spawned[0]!.launch.options.cwd).toBe(h.cwd);
  h.spawned[0]!.exit(0);
  const launch = await launching;
  try { expect(launch.env.NATIVE).toBe('active'); expect(h.spawned).toHaveLength(1); }
  finally { await launch.release(); }
});

it("lets the person whose start it is, and nobody else, read the setup's output", async () => {
  const h = await harness({ setup: true });
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.spawned.length).toBe(1);
  await expect.poll(() => h.operation()?.domainRef).toMatchObject({ kind: 'projectCommand', terminalId: expect.any(String) });
  const target = h.operation()!.domainRef;
  if (target?.kind !== 'projectCommand') throw new Error('Expected the running setup');
  // The Project's Scripts find their running setup by the checkout it belongs to.
  expect(target.sourceWorkspace).toMatchObject({ workspaceId: target.workspaceRefId, machineId: target.machineId, rootPath: target.cwd });
  expect({ requester: h.mayReadTerminal(target.terminalId!, 'requester'), custodian: h.mayReadTerminal(target.terminalId!, 'custodian') })
    .toEqual({ requester: true, custodian: false });
  h.spawned[0]!.exit(0);
  await (await launching).release();
});

it('autostarts after successful cold setup releases its only worker slot and does not repeat on Agent re-adoption', async () => {
  const h = await harness({ setup: true, autostart: true });
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.spawned.length).toBe(1);
  expect(h.autostarts).toEqual([]);
  h.spawned[0]!.exit(0);
  const launch = await launching;
  try {
    expect(h.autostarts).toEqual([{ input: expect.objectContaining({ declaration: {
      workspaceRefId: 'workspace', selection: { kind: 'manifest', name: 'web' },
    } }), activeWork: [] }]);
    const adopted = await h.launch();
    try { expect(h.autostarts).toHaveLength(1); expect(h.spawned).toHaveLength(1); }
    finally { await adopted.release(); }
  } finally { await launch.release(); }
});

it('keeps autostart services stopped when cold Agent setup fails', async () => {
  const h = await harness({ setup: true, autostart: true });
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.spawned.length).toBe(1);
  h.spawned[0]!.exit(1);
  await expect(launching).rejects.toMatchObject({ code: 'project_setup_step_failed',
    details: { kind: 'finiteCommand', phase: 'setup', step: 0, exitCode: 1, signal: 0 } });
  expect(h.autostarts).toEqual([]);
  expect(h.admission.dependencies()).toEqual([]);
});

it.each(['thisTime', 'untilChanged', 'skip', 'changed', 'reassigned', 'cancel'] as const)('retains original cold setup for %s without a replacement preparation Action', async decision => {
  const h = await harness({ setup: true, trusted: false });
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  const original = h.operation()!;
  const digest = original.setupReview!.reviewedEffectDigest;
  expect(h.spawned).toHaveLength(0);
  expect(h.admission.dependencies()).toMatchObject([{ operationId: original.operationId, state: 'setup' }]);
  expect(h.operations()).toHaveLength(1);
  if (decision === 'reassigned') {
    h.reassignProject();
    await h.decide(digest);
    await expect.poll(() => h.admission.dependencies()).toHaveLength(0);
    await expect(launching).rejects.toMatchObject({ code: 'project_workspace_changed' });
    expect(h.spawned).toHaveLength(0);
    return;
  }
  if (decision === 'cancel') {
    h.cancel();
    await expect(launching).rejects.toBeDefined();
    expect(await h.decide(digest)).toBeNull();
    expect(h.spawned).toHaveLength(0);
    return;
  }
  if (decision === 'changed') {
    await h.changeSetup();
    expect(await h.decide(digest)).toMatchObject({ operationId: original.operationId,
      setupReview: { code: 'project_setup_effect_changed' } });
    expect(h.spawned).toHaveLength(0);
    h.cancel();
    await expect(launching).rejects.toBeDefined();
    return;
  }
  if (decision === 'untilChanged') await h.remember(digest);
  else await h.decide(digest, decision === 'skip');
  if (decision !== 'skip') {
    await expect.poll(() => h.spawned.length).toBe(1);
    expect(h.operation()?.operationId).toBe(original.operationId);
    h.spawned[0]!.exit(0);
  }
  const launch = await launching;
  try {
    expect(launch.env.NATIVE).toBe('active');
    expect(h.spawned).toHaveLength(decision === 'skip' ? 0 : 1);
    expect(h.trustWrites()).toBe(decision === 'untilChanged' ? 1 : 0);
    expect(h.operations()).toHaveLength(1);
    if (decision === 'skip') expect(await h.completion()).toBeNull();
    expect(h.operation()?.operationId).toBe(original.operationId);
  } finally { await launch.release(); }
});

it('retains exact completed setup while producing the native launch environment once', async () => {
  const h = await harness({ setup: true });
  await h.markCompleted();
  const launch = await h.launch();
  try { expect(launch.env.NATIVE).toBe('active'); expect(h.nativeEffects()).toBe(1); }
  finally { await launch.release(); }
});

it('refuses trusted unfinished setup when the original Session operation is unavailable', async () => {
  const h = await harness({ setup: true });
  await expect(h.launch()).rejects.toMatchObject({ code: 'project_setup_operation_unavailable' });
  expect(h.nativeEffects()).toBe(0);
});

it.each(['skipped', 'changed', 'agreed but never run'] as const)('brings a Session back after a crash without its setup steps when they are %s', async steps => {
  const h = await harness({ setup: true, trusted: steps === 'agreed but never run' });
  if (steps !== 'agreed but never run') {
    const launching = h.launchWithOperation();
    void launching.catch(() => {});
    await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
    await h.decide(h.operation()!.setupReview!.reviewedEffectDigest, steps === 'skipped');
    if (steps === 'changed') {
      await expect.poll(() => h.spawned.length).toBe(1);
      h.spawned[0]!.exit(0);
    }
    await (await launching).release();
    if (steps === 'changed') await h.changeSetup();
  }
  const before = h.spawned.length;
  const back = await h.launchReopened();
  await back.release();
  expect(h.spawned).toHaveLength(before);
});

it("asks a Session's Run about setup only when its person hasn't answered for this version there", async () => {
  const h = await harness({ setup: true, trusted: false });
  expect(await h.startBackgroundRun()).toBe('asked');
  const launching = h.launchWithOperation();
  void launching.catch(() => {});
  await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  await h.decide(h.operation()!.setupReview!.reviewedEffectDigest, true);
  await (await launching).release();
  expect(await h.startBackgroundRun()).toBe('started');
  // Their answer isn't anybody else's.
  expect(await h.startBackgroundRun({ accountId: 'somebody-else' })).toBe('asked');
  await h.changeSetup();
  expect(await h.startBackgroundRun()).toBe('asked');
  expect(h.spawned).toHaveLength(0);
});

it.each([[0, 'started'], [1, 'asked']] as const)('uses "This time" for one setup only (setup ends with %i)', async (exitCode, next) => {
  const h = await harness({ setup: true, trusted: false });
  const launching = h.launchWithOperation().then(launch => launch.release(), () => {});
  await expect.poll(() => h.operation()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  await h.decide(h.operation()!.setupReview!.reviewedEffectDigest, false);
  await expect.poll(() => h.spawned.length).toBe(1);
  h.spawned[0]!.exit(exitCode);
  await launching;
  expect(await h.startBackgroundRun()).toBe(next);
  expect(h.spawned).toHaveLength(1);
});

it('tells the App when a Run that ran the setup has ended', async () => {
  const h = await harness({ setup: true });
  const { states, read } = await h.endBackgroundRun();
  await expect.poll(() => states().at(-1)).toBe('succeeded');
  // Told that something changed, the App reads the Run's state here; the launch has let go of it by then.
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(await read()).toMatchObject({ kind: 'found', operation: { state: 'succeeded' } });
}, 15_000);

it("brings another person's Session back after a crash, and starts its Runs, without the setup steps they skipped", async () => {
  const h = await harness({ setup: true });
  const project: StartProjectV1 = { rows: {
    workspaceRefs: [{ id: 'guest-folder', serverId: 'session-home', machineId: 'machine', rootPath: h.cwd, createdAtMs: 1, projectKey: 'guest-project' }] } };
  const started = await h.startScopedSession(project);
  void started.launched.catch(() => {});
  await expect.poll(() => started.asked()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  await started.decide(started.asked()!.setupReview!.reviewedEffectDigest, true);
  await (await started.launched).release();
  const back = await h.launchScopedSession(undefined, { project, reopensUnasked: true });
  await back.release();
  // A Run in that Session can't ask them either.
  const run = await h.launchScopedSession(undefined, { project, asRun: true });
  await run.release();
  expect(h.spawned).toHaveLength(0);
});

it.each(['missing', 'child'] as const)('refuses %s native preparation without returning an Agent launch', async state => {
  const h = await harness();
  if (state === 'missing') h.unavailable(); else await h.selectChild();
  await expect(h.launch()).rejects.toMatchObject({ code: state === 'missing' ? 'native_tool_unavailable' : 'child_required' });
  expect(h.nativeEffects()).toBe(0);
});

it('rechecks the actual accepted Project after native IO and refuses a reassigned root before Agent launch', async () => {
  const h = await harness();
  h.changeProjectDuringNative();
  await expect(h.launch()).rejects.toMatchObject({ code: 'project_workspace_changed' });
  expect(h.nativeEffects()).toBe(1);
});

it("launches another person's scoped Session without the Machine owner's Project or Git identity", async () => {
  const h = await harness();
  const readsBefore = h.accountReadTokens().length;
  const authorized = await h.launchScopedSession();
  onTestFinished(() => authorized.release());
  // Empty values keep Git from falling back to the Machine owner's name and address.
  const named = await h.launchScopedSession({ name: 'Guest Person', email: 'guest@example.test' });
  onTestFinished(() => named.release());
  expect(named.env).toMatchObject({ GIT_AUTHOR_NAME: 'Guest Person', GIT_AUTHOR_EMAIL: 'guest@example.test',
    GIT_COMMITTER_NAME: 'Guest Person', GIT_COMMITTER_EMAIL: 'guest@example.test' });
  expect(authorized.env).toMatchObject({ GIT_AUTHOR_NAME: '', GIT_AUTHOR_EMAIL: '', GIT_COMMITTER_NAME: '', GIT_COMMITTER_EMAIL: '' });
  expect(authorized.env).not.toHaveProperty('NATIVE');
  expect(h.accountReadTokens().slice(readsBefore)).toEqual([]);
  expect(h.nativeEffects()).toBe(0);
});

it("starts a background Run of a person whose Account stays closed here without looking up a Project", async () => {
  const h = await harness();
  const readsBefore = h.accountReadTokens().length;
  const authorized = await h.launchWithheldAccountRun();
  onTestFinished(() => authorized.release());
  expect(authorized.env).toMatchObject({ GIT_AUTHOR_NAME: '', GIT_AUTHOR_EMAIL: '', GIT_COMMITTER_NAME: '', GIT_COMMITTER_EMAIL: '' });
  expect(authorized.env).not.toHaveProperty('NATIVE');
  expect(h.accountReadTokens().slice(readsBefore)).toEqual([]);
  expect(h.nativeEffects()).toBe(0);
});

it("gives another person's scoped Session their own Project of the folder, and none of its owner's", async () => {
  const h = await harness({ projectSecret: 'saved' });
  const readsBefore = h.accountReadTokens().length;
  let trustedSetup: string | undefined;
  const guestProject = (secrets?: Record<string, string>): StartProjectV1 => ({ rows: {
    workspaceRefs: [{ id: 'guest-folder', serverId: 'session-home', machineId: 'machine', rootPath: h.cwd, createdAtMs: 1, projectKey: 'guest-project' }],
    setups: [{ key: { kind: 'project-organization', serverId: 'session-home', projectKey: 'guest-project' }, value: { ...(trustedSetup ? { trustedSetup } : {}) } }] },
    ...(secrets ? { secrets } : {}) });
  // The computer's owner agreed to this repository's tools. The guest is asked all the same.
  const unasked: unknown = await h.launchScopedSession(undefined, { project: guestProject({ TOKEN: 'guest-value' }) }).then(() => null, error => error);
  expect(unasked).toMatchObject({ code: 'project_setup_consent_required', details: { reviewedEffectDigest: expect.any(String) } });
  trustedSetup = (unasked as { details: { reviewedEffectDigest: string } }).details.reviewedEffectDigest;

  const guest = await h.launchScopedSession({ name: 'Guest Person', email: 'guest@example.test' }, { project: guestProject({ TOKEN: 'guest-value' }) });
  onTestFinished(() => guest.release());
  expect(guest.env).toMatchObject({ TOKEN: 'guest-value', NATIVE: 'active', GIT_AUTHOR_NAME: 'Guest Person', GIT_AUTHOR_EMAIL: 'guest@example.test' });

  // What this start sets for a variable wins over the Project's secret, also when that one didn't come along.
  const chosen = await h.launchScopedSession(undefined, { project: guestProject({ TOKEN: 'guest-value' }), startNames: ['TOKEN'], env: { TOKEN: 'start-value' } });
  onTestFinished(() => chosen.release());
  expect(chosen.env.TOKEN).toBe('start-value');
  const onlyStart = await h.launchScopedSession(undefined, { project: guestProject(), startNames: ['TOKEN'], env: { TOKEN: 'start-value' } });
  onTestFinished(() => onlyStart.release());
  expect(onlyStart.env.TOKEN).toBe('start-value');

  // A required one that didn't come along is never filled from the computer owner's Project.
  await expect(h.launchScopedSession(undefined, { project: guestProject() })).rejects.toMatchObject({ code: 'project_environment_binding_unavailable' });
  expect(h.accountReadTokens().slice(readsBefore)).toEqual([]);

  // The guest's folder is another one: the Session starts without a Project.
  const elsewhere = await h.launchScopedSession(undefined, { project: { rows: { workspaceRefs: [{ ...guestProject().rows.workspaceRefs[0]!, rootPath: '/elsewhere' }] } } });
  onTestFinished(() => elsewhere.release());
  expect(elsewhere.env).not.toHaveProperty('TOKEN');
});

it("runs a scoped Session's setup steps only after an earlier yes when its person can't be asked there", async () => {
  const h = await harness({ setup: true });
  const project = (trustedSetup?: string): StartProjectV1 => ({ rows: {
    workspaceRefs: [{ id: 'guest-folder', serverId: 'session-home', machineId: 'machine', rootPath: h.cwd, createdAtMs: 1, projectKey: 'guest-project' }],
    ...(trustedSetup ? { setups: [{ key: { kind: 'project-organization', serverId: 'session-home', projectKey: 'guest-project' }, value: { trustedSetup } }] } : {}) } });
  const without = await h.startScopedSession(project(), 'guest-start', true);
  await (await without.launched).release();
  expect(without.asked()).toBeUndefined();
  expect(h.spawned).toHaveLength(0);

  const reviewed: unknown = await h.launchScopedSession(undefined, { project: project() }).then(() => null, error => error);
  const digest = (reviewed as { details: { reviewedEffectDigest: string } }).details.reviewedEffectDigest;
  const agreed = await h.startScopedSession(project(digest), 'guest-next-start', true);
  await expect.poll(() => h.spawned.length).toBe(1);
  h.spawned[0]!.exit(0);
  await (await agreed.launched).release();
});

it.each(['thisTime', 'skip', 'remembered'] as const)("asks another person about the setup steps in their Session's folder (%s)", async decision => {
  const h = await harness({ setup: true });
  const project = (trustedSetup?: string): StartProjectV1 => ({ rows: {
    workspaceRefs: [{ id: 'guest-folder', serverId: 'session-home', machineId: 'machine', rootPath: h.cwd, createdAtMs: 1, projectKey: 'guest-project' }],
    ...(trustedSetup ? { setups: [{ key: { kind: 'project-organization', serverId: 'session-home', projectKey: 'guest-project' }, value: { trustedSetup } }] } : {}) } });
  let started = await h.startScopedSession(project());
  void started.launched.catch(() => {});
  await expect.poll(() => started.asked()?.setupReview?.reviewedEffectDigest).toEqual(expect.any(String));
  const digest = started.asked()!.setupReview!.reviewedEffectDigest;
  expect(h.spawned).toHaveLength(0);
  if (decision === 'remembered') {
    // Their next start brings the yes they saved meanwhile.
    await started.decide(digest, true);
    await (await started.launched).release();
    started = await h.startScopedSession(project(digest), 'guest-next-start');
  } else await started.decide(digest, decision === 'skip');
  if (decision !== 'skip') {
    await expect.poll(() => h.spawned.length).toBe(1);
    h.spawned[0]!.exit(0);
  }
  const launch = await started.launched;
  onTestFinished(() => launch.release());
  expect(h.spawned).toHaveLength(decision === 'skip' ? 0 : 1);
  expect(launch.env.NATIVE).toBe('active');
  expect(h.trustWrites()).toBe(1);
});

it('refuses missing private Session custody before resolving a custodian Project runtime', async () => {
  const h = await harness();
  let refusal: unknown;
  try { await h.launchWithoutRequester(); } catch (error) { refusal = error; }
  expect(h.accountReadTokens()).not.toContain('Bearer custodian-token');
  expect(refusal).toMatchObject({ code: 'project_requester_credentials_unavailable' });
  expect(h.nativeEffects()).toBe(0);
});

it.each(['ensure', 'send'] as const)('uses fresh captured Project custody when %s recreates a retained native Run', async method => {
  let phase = 'initial native launch';
  onTestFailed(() => { console.error(`Retained native Run failed during: ${phase}`); });
  const [{ createAuthoredAdmittedPluginRuntimeFixture }, { resolveCliEngineRegistry }, { ExecutionRunHostBridge }] = await Promise.all([
    import('@/plugins/testkit/admittedRuntime'), import('@/agent/runtime/registry/engineRegistry'),
    import('@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge'),
  ]);
  const machineAccess = { custodianAccountId: 'custodian', role: 'use' } as const;
  const h = await harness({ machineAccess });
  const { bootstrap } = h.projectLaunchContext.requester;
  const requests: AgentExecutionRunOpenRequest[] = [];
  const nativeEnvironments: Readonly<Record<string, string>>[] = [];
  const open: NonNullable<AgentRuntime['executionRuns']>['open'] = async (request, context: AgentExecutionRunRuntimeContextV1) => {
    requests.push(request);
    if (request.kind === 'fork') throw new Error('Fixture supports create and resume only');
    const launch = await authorizePluginExecLaunchForHost(context.services.exec, {
      executable: { kind: 'systemTool', id: 'runner' }, cwd: { root: 'workspace', relativePath: '' },
    }, { agentIsolation: null, nativeLaunch: context.executionRun.services.nativeLaunch });
    try { nativeEnvironments.push(launch.env); } finally { await launch.release(); }
    return await openFiniteConversationFixture({ request,
      readCheckpointId: event => event.kind === 'provider-session-id' ? event.providerSessionId : null,
      open() {
        let listener: ((event: AgentExecutionRunConversationEventV1) => void) | undefined;
        return {
          watch(next) { listener = next; next({ kind: 'provider-session-id', providerSessionId: 'original-provider-thread' });
            return { dispose() { listener = undefined; } }; },
          async send(input) {
            listener?.({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
            listener?.({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
            listener?.({ kind: 'message-delta', turnId: input.delivery.turnId, channel: 'assistant', text: 'Native Run completed.' });
            listener?.({ kind: 'turn-complete', turnId: input.delivery.turnId });
            return { status: 'admitted' as const };
          },
          async cancel() { return { status: 'notRunning' as const }; },
          async dispose() {},
        };
      },
    });
  };
  const plugin = definePlugin({ id: 'acme.project-resume', version: '1.0.0', displayName: 'Project resume Agent',
    entrypoints: { daemon: './daemon.mjs' },
    hostAccess: { required: [
      { id: 'native-process', capability: 'process', reason: 'Open the native Agent', scope: { executables: [{ kind: 'systemTool', id: 'runner' }] } },
      { id: 'native-cwd', capability: 'filesystem', reason: 'Open the admitted workspace', scope: { locations: [{ root: 'workspace' }], access: ['read'] } },
    ], optional: [] },
    systemTools: { runner: { title: 'Native Agent process boundary', executableNames: ['sh'] } },
    agents: { agent: { declaration: { title: 'Project Agent', runtime: { kind: 'custom' }, primary: 'executionRuns',
      capabilities: { executionRuns: { open: ['create', 'resume'], checkpoint: true, stop: true } } },
      factory: () => ({ executionRuns: { open } }),
    } },
  });
  const fixture = await createAuthoredAdmittedPluginRuntimeFixture({ runtimeOptions: { agentIsolation: {
    requesterIdentity: selectHostRequesterExecutionIdentity({ sessionRequester: bootstrap.attribution,
      sessionRequesterHomeServerIdentityId: bootstrap.homeServerIdentityId,
      hostHomeServerIdentityId: bootstrap.homeServerIdentityId, sessionCustodianAccountId: machineAccess.custodianAccountId }),
    read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }),
  } }, plugins: [{ manifest: plugin.manifest, files: {
    'agent-runtime.mjs': `let open; export function configure(callback) { open = callback; }
      export function createRuntime() { return { executionRuns: { open: (request, context) => open(request, context) } }; }`,
    'daemon.mjs': `import * as leaf from './agent-runtime.mjs'; export function activate(api) {
      api.agents.register('agent', leaf.createRuntime); }
      export function configureUnitLeaf(open) { leaf.configure(open); return { activate }; }`,
  }, instantiateCommittedModule(module) {
    const configure = module.configureUnitLeaf;
    if (typeof configure !== 'function') throw new Error('Provider boundary fixture unavailable');
    return configure(open) as PluginDaemonModuleNamespace;
  } }] });
  onTestFinished(() => fixture.dispose());
  const identity = { pluginId: plugin.manifest.id, localId: 'agent' };
  const agentId = `${identity.pluginId}/${identity.localId}`;
  const engineRegistry = await resolveCliEngineRegistry({ runtimeRegistry: fixture.registry });
  const profileCatalog = await engineRegistry.resolveExecutionRunProfileCatalog({ resolveAgentIdentity: () => identity });
  const bridge = new ExecutionRunHostBridge({ parentProvider: 'codex', cwd: h.cwd,
    happyHomeDir: fixture.happyHomeDir, sendAcp: async () => {},
    resolveExecutionRunProfileCatalog: () => ({ engineRegistry, profileCatalog }) });
  onTestFinished(() => bridge.dispose());
  let initialCurrent = true;
  const started = await bridge.start({ sessionId: null, intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId },
    instructions: 'Open the native Project Agent.', modelSelection: null, connectedServices: null, permissionMode: 'read_only',
    retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response',
    projectLaunchContext: { ...h.projectLaunchContext, isCurrent: () => initialCurrent } });
  await vi.waitFor(() => expect(bridge.get(started.runId), JSON.stringify(bridge.get(started.runId)))
    .toMatchObject({ resumeHandle: { kind: 'provider_session.v1' } }), { timeout: 30_000 });
  expect(nativeEnvironments).toMatchObject([{ NATIVE: 'active' }]);
  phase = 'settle initial input';
  await vi.waitFor(() => expect(bridge.getPublic(started.runId)).toMatchObject({ turnInFlight: false }), { timeout: 30_000 });
  // This SDK conversation adapter is finite: its completed native instance
  // cannot accept another warm turn. Recovery opens a new native instance.
  phase = 'stop original Run';
  await bridge.stop(started.runId);
  phase = 'wait for original Run stop';
  await bridge.waitForTerminal(started.runId);
  initialCurrent = false;
  const beforeResume = h.nativeEffects();
  const fresh = { ...h.projectLaunchContext, isCurrent: () => true };
  phase = `cold ${method}`;
  const resumed = method === 'ensure'
    ? await bridge.ensure(started.runId, { resume: true, projectLaunchContext: fresh })
    : await bridge.send(started.runId, { resume: true, message: 'Cold input', projectLaunchContext: fresh });
  expect(resumed).toMatchObject({ ok: true });
  expect(requests.map(request => request.kind)).toEqual(['create', 'resume']);
  expect(nativeEnvironments).toMatchObject([{ NATIVE: 'active' }, { NATIVE: 'active' }]);
  expect(h.nativeEffects()).toBe(beforeResume + 1);
  expect(bridge.get(started.runId)?.runId).toBe(started.runId);
});
