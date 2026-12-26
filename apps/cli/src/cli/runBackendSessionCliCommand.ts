import type { AgentId } from '@happier-dev/agents';
import { randomUUID } from 'node:crypto';
import { consumeSessionInitialAccessFile } from '@/daemon/spawn/sessionInitialAccessFile';
import { errorFrame, warn } from '@happier-dev/cli-common/output';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { readBackendTargetRefV2, readBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { AgentExecutionTargetV1Schema } from '@happier-dev/protocol/agents/executionTargetV1';
import { SessionExecutionTargetV1Schema, type SessionExecutionTargetV1 } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';
import { SessionCreationTagV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { RuntimeDescriptorV1Schema } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import {
  HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY,
  HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY,
  HAPPIER_FOREGROUND_AGENT_RUNTIME_ADMISSION_FILE_ENV_KEY,
  takeSessionLaunchSecretValues,
} from '@/agent/runtime/session/process/agentRuntimeRunnerEnvironment';
import type { BackendTargetRefV2Input, PluginSourceCustodyV1 } from '@happier-dev/protocol';

import type { StoredCredentials } from '@/persistence';
import { readStoredCredentials } from '@/persistence';
import { returnNullOnCliReloginRequired } from '@/auth/returnNullOnCliReloginRequired';
import type { CommandContext } from '@/cli/commandRegistry';
import type { AccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { resolveSessionStartAccountSettingsContext } from '@/settings/accountSettings/resolveSessionStartAccountSettingsContext';
import { resolveSessionStartAccountSettingsRefreshMode } from '@/settings/accountSettings/resolveSessionStartAccountSettingsRefreshMode';
import { shouldAutoStartDaemonAfterAuth } from '@/daemon/daemonAutostartPolicy';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import { isPermissionMode, type PermissionMode } from '@/api/permissionModes';
import {
  applyDeprecatedSessionStartAliasesForAgent,
  type ParsedSessionStartArgs,
} from '@/cli/sessionStartArgs';
import { claimSessionRunnerOwnership, withSessionRunnerOwnership } from '@/daemon/sessionRunnerLock';
import { readHostedSessionScope, runInHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { endSessionCommand } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { isSessionAccountWithheld, WITHHELD_SESSION_CREDENTIALS } from '@/agent/runtime/lifecycle/withheldSessionAccount';
import { readRequiredStartupMachineId } from '@/agent/runtime/startup/readRequiredStartupMachineId';
import { isInteractiveTerminal } from '@/terminal/prompts/promptInput';
import { promptSecret } from '@/terminal/prompts/promptSecret';
import {
  isProviderCliInfoCommandPrefixRequest,
  type ProviderCliInfoCommandPrefix,
} from '@/cli/providerCliInfoRequest';
import {
  buildAgentCliSessionCommandBuildInput,
  partitionProviderSessionArgs,
  type ProviderSessionArgPartitionResult,
} from '@/cli/providerSessionArgPartition';
import { resolveSessionStartBackendTarget, resolveSessionStartModelSelection } from '@/cli/resolveSessionStartModelSelection';
import { resolveRequestedSessionDirectoryIntent } from '@/agent/runtime/resolveRequestedSessionDirectory';
import { expandHomeDirPath } from '@/utils/path/expandHomeDirPath';
import { presentProviderCliRefusal } from '@/providers/lifecycle/presentProviderCliRefusal';
import { describeOwnUnreadableKey } from '@/providers/lifecycle/describeOwnUnreadableKey';
import { AGENT_CLI_MISSING_PREVIEW } from '@/packagedRuntime/managedTools/agentCliNotFoundError';
import { createForegroundActionExecutionError, createForegroundAdmissionError, DirectProviderLaunchError } from './foregroundAdmissionFailure';
import { tryHandleApprovalRequestCreated } from '@/cli/commands/session/shared/tryHandleApprovalRequestCreated';
import {
  buildScopedProcessEnv,
  normalizeUnsetEnvKeys,
  stripUnsetEnvironmentVariables,
} from '@/utils/processEnv/buildScopedProcessEnv';
import {
  reconcileAgentSessionScopedEnvironment,
  stripSessionControlEnvOverrides,
  stripSessionControlUnsetEnvKeys,
  TERMINAL_SESSION_EXECUTION_TARGET_ENV_KEY,
} from '@/session/runtime/control/sessionControlEnvironment';
import type { HostPrivateLateSessionEnvironmentResolver } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import type { ProviderSessionRuntimePreferencesResolver } from '@/agent/catalog/types';

type CommonBackendRunOptions = ParsedSessionStartArgs & {
  credentials: StoredCredentials;
  directory?: string;
  terminalRuntime: CommandContext['terminalRuntime'];
  happyHomeDir: string;
  existingSessionId: string | undefined;
  resume: string | undefined;
  startedBy: ParsedSessionStartArgs['startedBy'];
  accountSettingsContext: AccountSettingsContext | null;
  environmentVariables?: Record<string, string>;
  unsetEnvironmentVariables?: readonly string[];
};

type RuntimeAuthorityAgentId = string;

function readProviderEnvironmentVariables(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const environmentVariables: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof key !== 'string' || key.length === 0 || typeof entry !== 'string') {
      continue;
    }
    environmentVariables[key] = entry;
  }
  return Object.keys(environmentVariables).length > 0 ? environmentVariables : undefined;
}

function readUnsetEnvironmentVariables(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.filter((entry): entry is string => typeof entry === 'string');
  const normalized = normalizeUnsetEnvKeys(entries);
  return normalized.length > 0 ? normalized : undefined;
}

async function passthroughProviderCliArgsAndExit(params: Parameters<typeof import('@/cli/providerCliPassthrough').passthroughProviderCliArgs>[0]): Promise<void> {
  const { passthroughProviderCliArgs } = await import('@/cli/providerCliPassthrough');
  passthroughProviderCliArgs(params);
  process.exit(0);
}

async function finalizeProviderRunOptions(
  { startNotice, ...extras }: Readonly<Record<string, unknown>>,
): Promise<Readonly<Record<string, unknown>>> {
  // The Agent's callback runs in the daemon; only this process has the person's terminal.
  if (typeof startNotice === 'string') console.error(warn(startNotice));
  const environmentVariables = readProviderEnvironmentVariables(extras.environmentVariables);
  const unsetEnvironmentVariables = readUnsetEnvironmentVariables(extras.unsetEnvironmentVariables);
  return {
    ...extras,
    ...(environmentVariables ? { environmentVariables } : {}),
    ...(unsetEnvironmentVariables ? { unsetEnvironmentVariables } : {}),
  };
}

export async function runBackendSessionCliCommand<Extra extends Record<string, unknown>>(params: {
  context: CommandContext;
  backendIdForSessionRuntime: string;
  /** The admitted command's composer; null explicitly declares no options hook. */
  resolveSessionRuntimePreferences: ProviderSessionRuntimePreferencesResolver | null;
  /** Canonical catalog Agent identity used only for daemon runtime authority. */
  runtimeAuthorityAgentId?: RuntimeAuthorityAgentId;
  /** Host-derived command form preserved for a public Agent CLI options composer. */
  isExplicitCliSubcommand?: boolean;
  /** Optional legacy CLI argument normalizer; never a runtime-authority source. */
  agentIdForDeprecatedAliases?: AgentId;
  /** Optional Profile, account-settings, and Connected Services catalog owner. */
  agentIdForAccountSettings?: AgentId;
  loadAccountSettings?: boolean;
  agentSessionFlags?: readonly string[];
  directoryFlags?: readonly string[];
  forwardModelFlag?: boolean;
  forwardResumeFlag?: boolean;
  yoloProviderArgs?: readonly string[];
  versionFlags?: readonly string[];
  providerInfoCommandPrefixes?: readonly ProviderCliInfoCommandPrefix[];
  resolveExtraOptions?: (args: string[], parsed: ProviderSessionArgPartitionResult) => Extra;
}): Promise<void> {
  const startupStartedAt = performance.now();
  let phaseStartedAt = startupStartedAt;
  const recordStartupPhase = (phase: string): void => {
    const now = performance.now();
    logger.infoFile('[session] Runner command startup phase', {
      phase, durationMs: Math.round(now - phaseStartedAt), elapsedMs: Math.round(now - startupStartedAt),
      processUptimeMs: Math.round(process.uptime() * 1_000),
    });
    phaseStartedAt = now;
  };
  recordStartupPhase('entered');
  return runInHostedSessionScope({}, () => withSessionRunnerOwnership(async () => {
    // This Session's process environment (the live `process.env` for a runner).
    const sessionEnvironment = sessionProcessEnvironment();
    const hostedScope = readHostedSessionScope();
    if (hostedScope) hostedScope.runnerBootstrapStartedAt ??= startupStartedAt;
    const terminalExecutionTarget = sessionEnvironment[TERMINAL_SESSION_EXECUTION_TARGET_ENV_KEY];
    delete sessionEnvironment[TERMINAL_SESSION_EXECUTION_TARGET_ENV_KEY];
    let releaseForegroundAdmission: (() => void | Promise<void>) | null = null;
    let restoreForegroundRuntimeEnvironment: (() => void) | null = null;
    const foregroundHandoffComplete = Symbol('foregroundHandoffComplete');
    const applyForegroundRuntimeEnvironment = (claim: Readonly<{
      bootstrapFilePath: string;
      authorityFilePath: string;
      withheldHostEnvironmentNames: readonly string[];
    }>): void => {
      const environment = {
        [HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY]: claim.bootstrapFilePath,
        [HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY]: claim.authorityFilePath,
      };
      if (!restoreForegroundRuntimeEnvironment) {
        const previous = [...Object.keys(environment), ...claim.withheldHostEnvironmentNames].map(key => [key, sessionEnvironment[key]] as const);
        restoreForegroundRuntimeEnvironment = () => {
          for (const [key, value] of previous) {
            if (value === undefined) delete sessionEnvironment[key];
            else sessionEnvironment[key] = value;
          }
        };
      }
      // The Agent and everything this command reads for it inherit this environment.
      for (const name of claim.withheldHostEnvironmentNames) delete sessionEnvironment[name];
      Object.assign(sessionEnvironment, environment);
    };
    const cleanupForegroundAdmission = async (): Promise<void> => {
      const cleanup = releaseForegroundAdmission;
      releaseForegroundAdmission = null;
      try {
        await cleanup?.();
      } catch (error) {
        void error;
        logger.warn('[session] Foreground admission cleanup failed', {
          error: 'foreground_admission_cleanup_failed',
        });
      } finally {
        restoreForegroundRuntimeEnvironment?.();
        restoreForegroundRuntimeEnvironment = null;
      }
    };
    let daemonLaunchSecretRedaction: Readonly<{ close(): void }> | null = null;

    try {
      const cliArgumentAgentId =
        params.agentIdForAccountSettings
        ?? params.agentIdForDeprecatedAliases;
      const parsed = partitionProviderSessionArgs({
        args: params.context.args,
        providerSubcommand: cliArgumentAgentId ?? params.runtimeAuthorityAgentId,
        explicitProviderSubcommand: params.isExplicitCliSubcommand,
        agentSessionFlags: params.agentSessionFlags,
        directoryFlags: params.directoryFlags,
        forwardModelFlag: params.forwardModelFlag,
        forwardResumeFlag: params.forwardResumeFlag,
        yoloProviderArgs: params.yoloProviderArgs,
        versionFlags: params.versionFlags,
      });
      const initialAccess = parsed.initialAccessFilePath === undefined
        ? undefined
        : await consumeSessionInitialAccessFile(parsed.initialAccessFilePath);
      if (cliArgumentAgentId && parsed.helpRequested) {
        const { buildRootHelpText } = await import('@/cli/buildRootHelpText');
        const { renderProviderSessionHelpText } = await import('@/cli/providerSessionHelpText');
        console.log(renderProviderSessionHelpText(buildRootHelpText(), cliArgumentAgentId));
        const providerHelpArgs = parsed.providerArgs.some((arg) => arg === '-h' || arg === '--help')
          ? parsed.providerArgs
          : [...parsed.providerArgs, '--help'];
        await passthroughProviderCliArgsAndExit({
          agentId: cliArgumentAgentId,
          providerArgs: providerHelpArgs,
        });
        return;
      }
      if (
        cliArgumentAgentId
        && parsed.versionRequested
        && parsed.versionFlag
      ) {
        await passthroughProviderCliArgsAndExit({
          agentId: cliArgumentAgentId,
          providerArgs: [parsed.versionFlag],
        });
        return;
      }
      if (
        cliArgumentAgentId
        && params.providerInfoCommandPrefixes
        && isProviderCliInfoCommandPrefixRequest({
          args: parsed.providerArgs,
          prefixes: params.providerInfoCommandPrefixes,
        })
      ) {
        await passthroughProviderCliArgsAndExit({
          agentId: cliArgumentAgentId,
          providerArgs: parsed.providerArgs,
        });
        return;
      }

      const resolved = params.agentIdForDeprecatedAliases
        ? applyDeprecatedSessionStartAliasesForAgent({ agentId: params.agentIdForDeprecatedAliases, ...parsed })
        : { ...parsed, warnings: [] as string[] };

      for (const warning of resolved.warnings) {
        console.error(warn(warning));
      }

      const existingSessionId = parsed.existingSessionId;
      const resume = parsed.resume;
      const profileQuery = parsed.profileQuery ?? '';
      const startedBy = resolved.startedBy ?? 'terminal';
      if (startedBy !== 'daemon' && parsed.unsupportedOptions.length > 0) {
        throw new Error(`Nothing was started. Happier can't use ${[...new Set(parsed.unsupportedOptions)].join(', ')} here${
          parsed.unsupportedOptions.some(option => option === '--resume' || option === '-r') ? ' (resume needs the id of a conversation)' : ''
        }. Type text that starts with a dash after --, and see happier --help for the options.`);
      }
      await (await import('@/session/actions/agentShellAction')).assertAgentShellMayOpenAgent();
      const commandExtraOptions = params.resolveExtraOptions ? params.resolveExtraOptions(params.context.args, parsed) : ({} as Extra);
      const bootstrapPath = startedBy === 'daemon'
        ? sessionEnvironment[HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY]?.trim()
        : undefined;
      const bootstrap = bootstrapPath
        ? await (await import('@/agent/runtime/session/process/runnerAgentSessionBootstrap')).readRunnerAgentSessionBootstrap(bootstrapPath)
        : null;
      if (bootstrap && bootstrap.descriptor.backendId !== params.backendIdForSessionRuntime.trim()) {
        throw new Error('Runner bootstrap does not match the selected Agent command');
      }
      const launchSecretValues = takeSessionLaunchSecretValues(sessionEnvironment);
      if (launchSecretValues.length) {
        // The daemon materialized these secrets into this launch. This process spawns the Agent
        // and writes its transcript, so they stay redacted for the Session command's life.
        const { beginSessionLaunchSecretRedaction } = await import('@/plugins/runtime/providerBindings/runtimeDiagnosticRedaction');
        daemonLaunchSecretRedaction = beginSessionLaunchSecretRedaction(launchSecretValues);
      }
      // The admitted bootstrap is the sole daemon→runner selection carrier.
      // Its declaration identifies the contribution; launch retains the selected
      // definition. Read it before model ingress, not only at runtime construction.
      const extraOptions = {
        ...commandExtraOptions,
        ...(bootstrap ? {
          agentTarget: AgentExecutionTargetV1Schema.parse({
            kind: 'agent',
            identity: { pluginId: bootstrap.descriptor.pluginId, localId: bootstrap.descriptor.agentDeclaration?.definition.id },
            ...(bootstrap.launch?.runtimeDescriptorV1.agent.definitionId === undefined ? {} : {
              definitionId: bootstrap.launch.runtimeDescriptorV1.agent.definitionId,
            }),
          }),
          ...(bootstrap.launch ? { runtimeDescriptorV1: bootstrap.launch.runtimeDescriptorV1 } : {}),
        } : {}),
      };
      const agentTarget = extraOptions.agentTarget === undefined ? undefined : AgentExecutionTargetV1Schema.parse(extraOptions.agentTarget);
      const runtimeDescriptorV1 = extraOptions.runtimeDescriptorV1 === undefined ? undefined : RuntimeDescriptorV1Schema.parse(extraOptions.runtimeDescriptorV1);
      const isExplicitCliSubcommand = params.isExplicitCliSubcommand
        ?? (params.context.args[0] === cliArgumentAgentId);
      const directoryIntent = parsed.directory ?? resolveRequestedSessionDirectoryIntent();
      const directory = parsed.directory ?? expandHomeDirPath(directoryIntent);

      const normalizedExistingSessionId = typeof existingSessionId === 'string' ? existingSessionId.trim() : '';
      if (normalizedExistingSessionId) {
        await claimSessionRunnerOwnership(normalizedExistingSessionId);
      }
      const backendId = params.backendIdForSessionRuntime.trim();
      if (!backendId) {
        throw new Error('Session command is missing a backend id for session startup');
      }
      const modelSelectionBackendTargetInput = resolveSessionStartBackendTarget({
        agentTarget,
        backendTarget: (
          extraOptions as Readonly<{ backendTarget?: BackendTargetRefV2Input }>
        ).backendTarget,
        backendId,
      });

      // Decided by the daemon that launched this Session; nothing below may load the installed Account for it.
      const accountWithheld = isSessionAccountWithheld();
      const sessionStart: CommandContext['sessionStart'] = accountWithheld
        ? { credentials: WITHHELD_SESSION_CREDENTIALS, machineId: await readRequiredStartupMachineId(), daemonAdmitted: true }
        : params.context.sessionStart;
      let credentials = sessionStart?.credentials
        ?? await readStoredCredentials().catch(returnNullOnCliReloginRequired);
      let machineId: string;
      if (!credentials) {
        const auth = await (await import('@/ui/auth')).authAndSetupMachineIfNeeded();
        credentials = auth.credentials;
        machineId = auth.machineId;
      } else {
        machineId = sessionStart?.machineId
          ?? (await (await import('@/ui/auth')).ensureMachineIdForCredentials(credentials)).machineId;
        if (
          shouldAutoStartDaemonAfterAuth({
            env: sessionEnvironment,
            isDaemonProcess: configuration.isDaemonProcess,
            startedBy,
          })
        ) {
          void import('@/daemon/ensureDaemon').then(({ ensureDaemonRunningForSessionCommand }) => ensureDaemonRunningForSessionCommand()).catch((error) => {
            logger.debug('[session] Failed to auto-start daemon (non-fatal)', error);
          });
        }
      }

      let accountSettingsContext: AccountSettingsContext | null = sessionStart?.accountSettingsContext ?? null;
      recordStartupPhase('credentials_and_machine');
      const profileAgentId =
        params.agentIdForAccountSettings
        ?? params.agentIdForDeprecatedAliases;
      const runtimeAuthorityAgentId = params.runtimeAuthorityAgentId;

      const requester = credentials.requesterSessionCredentialScope?.requesterSession;
      const isHostedOwnEncryptedRequester = hostedScope && startedBy === 'daemon' && credentials.encryption && requester
        && requester.machineAdmission?.custodianAccountId === requester.attribution.accountId;
      if (sessionStart?.settingsCustody === 'launch' || isHostedOwnEncryptedRequester) {
        const floor = sessionStart?.accountSettingsVersionFloor;
        if (floor === undefined || !accountSettingsContext || accountSettingsContext.settingsVersion < floor || profileQuery) {
          const { createSessionLaunchSettingsStaleError } = await import('@/agent/runtime/lifecycle/sessionHostRequesterSettings');
          throw createSessionLaunchSettingsStaleError();
        }
      } else if (!accountWithheld && !accountSettingsContext && (params.agentIdForAccountSettings || params.loadAccountSettings || profileQuery)) {
        const { bootstrapAccountSettingsContext } = await import('@/settings/accountSettings/bootstrapAccountSettingsContext');
        const accountSettingsBootstrapMode = profileQuery ? 'blocking' : 'fast';
        const snapshot = await bootstrapAccountSettingsContext({
          ...(profileAgentId ? { agentId: profileAgentId } : {}),
          credentials,
          mode: accountSettingsBootstrapMode,
          refresh: resolveSessionStartAccountSettingsRefreshMode({
            mode: accountSettingsBootstrapMode,
            refreshRequested: parsed.refreshSettings,
            minSettingsVersion: sessionStart?.accountSettingsVersionFloor ?? null,
          }),
          // A hosted Session never runs on Settings older than its daemon admitted.
          ...(sessionStart?.accountSettingsVersionFloor === undefined ? {}
            : { minSettingsVersion: sessionStart.accountSettingsVersionFloor }),
        });
        accountSettingsContext = await resolveSessionStartAccountSettingsContext({
          startedBy,
          snapshot,
          refreshRequested: parsed.refreshSettings,
        });
      }

      const providerSessionId =
        normalizedExistingSessionId || `direct-${randomUUID()}`;
      recordStartupPhase('account_settings');
      const catalogAgentId = params.agentIdForAccountSettings ?? null;
      let selectedProfile = sessionStart?.selectedProfile ?? null;
      if (!selectedProfile && profileQuery && accountSettingsContext) {
        const selection = await (await import('@/settings/profiles/resolveProfileForAgent')).resolveAccountProfileForSessionStart({
          query: profileQuery, backendTarget: modelSelectionBackendTargetInput, credentials, accountSettingsContext,
        });
        selectedProfile = selection.profile;
        accountSettingsContext = selection.accountSettingsContext;
      }
      if (accountSettingsContext) {
        const { assertBackendEnabledByAccountSettings } = await import('@/settings/backendEnabled');
        assertBackendEnabledByAccountSettings({ backendTarget: modelSelectionBackendTargetInput, settings: accountSettingsContext.settings });
      }
      if (selectedProfile) {
        (await import('@/settings/profiles/resolveProfileForAgent')).assertProfileCompatibleWithBackendTarget(
          selectedProfile, modelSelectionBackendTargetInput,
        );
      }
      const needsForegroundAdmission = startedBy !== 'daemon' && runtimeAuthorityAgentId;
      const preferredProfileModelSelection =
        !needsForegroundAdmission && selectedProfile && (await import('@happier-dev/protocol/profiles/read')).isLaunchProfileV2(selectedProfile)
          && selectedProfile.preferredModelSelection?.ref.agentTargetKey === readBackendTargetKeyV2(modelSelectionBackendTargetInput)
          ? selectedProfile.preferredModelSelection
          : undefined;
      const profileEnvOverlay = selectedProfile ? await import('@/settings/profiles/buildProfileEnvOverlay') : null;
      let modelSelection = resolveSessionStartModelSelection({
        backendTarget: modelSelectionBackendTargetInput,
        canonicalSelection: resolved.modelSelection,
        legacyModelId: resolved.modelId,
        providerConnectionId: resolved.providerConnectionId,
        legacyModelUpdatedAt: resolved.modelUpdatedAt,
        fallbackSelection: preferredProfileModelSelection,
      });
      const authoredSelection = modelSelection ?? (typeof resolved.modelId === 'string' ? null : undefined);
      const automaticModelInput = authoredSelection === null && typeof resolved.modelId === 'string'
        ? { modelId: resolved.modelId, updatedAt: resolved.modelUpdatedAt ?? Date.now() }
        : undefined;
      let directConnectedServices =
        params.context.directSessionLaunch?.connectedServices ?? null;
      const shouldResolveCliConnectedServices =
        startedBy !== 'daemon'
        && params.context.directSessionLaunch === undefined
        && catalogAgentId !== null
        && accountSettingsContext !== null;
      if (shouldResolveCliConnectedServices) {
        if (!catalogAgentId || !accountSettingsContext) {
          throw new Error('connected_service_auth_unsupported');
        }
        const { resolveDirectCliConnectedServiceBindings } = await import('@/cli/connectedServices/resolveDirectCliConnectedServiceBindings');
        directConnectedServices = await resolveDirectCliConnectedServiceBindings({
          agentId: catalogAgentId,
          credentials,
          accountSettings: accountSettingsContext.settings,
          authRaw: parsed.connectedServicesAuthRaw,
          authJsonRaw: parsed.connectedServicesAuthJsonRaw,
        });
      }
      let foregroundReservedEnvironmentVariableNames: readonly string[] =
        Object.freeze([]);
      let profileSecretRequirementNamesMissingBinding: readonly string[] =
        Object.freeze([]);
      let foregroundNativeHomeSourceEnvironmentKey: string | undefined;
      const foreground: { birth?: Readonly<{ sessionId: string; attachFilePath: string }> } = {};
      let foregroundAdmissionClaim: Readonly<{
        admissionFilePath: string;
        bootstrapFilePath: string;
        authorityFilePath: string;
        sessionId: string;
        attemptId: string;
        occurrenceId: string;
        sourceCustody: PluginSourceCustodyV1;
        withheldHostEnvironmentNames: readonly string[];
      }> | null = null;
      let admittedPermission: Readonly<{ mode: PermissionMode; updatedAt?: number }> | undefined = bootstrap?.admittedPermission;
      let admitForegroundRuntime:
        | (() => Promise<Readonly<{
            claim: NonNullable<typeof foregroundAdmissionClaim>;
            reservedEnvironmentVariableNames: readonly string[];
            profileSecretRequirementNamesMissingBinding: readonly string[];
            admittedPermission?: typeof admittedPermission;
            modelSelection?: typeof authoredSelection;
            nativeHomeSourceEnvironmentKey?: string;
          }>>)
        | null = null;
      if (parsed.secretReferenceOverlay && !selectedProfile) {
        throw new Error('--secret-ref requires a selected preset');
      }
      if (needsForegroundAdmission) {
        if (
          selectedProfile
          && (
            !accountSettingsContext?.scopeKey
            || typeof accountSettingsContext.settingsVersion !== 'number'
          )
        ) {
          throw new Error(
            'Foreground Profile admission requires an exact account settings scope',
          );
        }
        const [{ ensureDaemonRunningForSessionCommand }, { admitDaemonForegroundAgentRuntime }, { projectResolvedAgentBackendTarget }] = await Promise.all([
          import('@/daemon/ensureDaemon'),
          import('@/daemon/controlClient'),
          import('@/session/creation/resolveSessionCreationAgentTarget'),
        ]);
        await ensureDaemonRunningForSessionCommand();

        const spawnAndAttach = async (executionTarget: SessionExecutionTargetV1, attemptId: string): Promise<never> => {
          const [{ requestDaemonSignedRootActionExecution }, { readAgentCatalogSnapshot },
            { SessionSpawnNewActionInputV2Schema }, { SessionSpawnNewMachineActionResultV1Schema }, { handleAttachCommand }] = await Promise.all([
            import('@/daemon/controlClient'), import('@/agent/catalog/snapshot'),
            import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2'),
            import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1'), import('@/cli/commands/attach'),
          ]);
          const contribution = readAgentCatalogSnapshot({ agentId: runtimeAuthorityAgentId }).agentDefinitionsById.get(runtimeAuthorityAgentId);
          const selectedAgentTarget = agentTarget ?? (contribution?.identity
            ? { kind: 'agent' as const, identity: contribution.identity } : undefined);
          if (!selectedAgentTarget) throw new Error('agent_contribution_unavailable');
          const input = SessionSpawnNewActionInputV2Schema.parse({
            creationKey: attemptId,
            executionTarget,
            directory: { kind: 'path', path: directoryIntent }, agentTarget: selectedAgentTarget,
            ...(parsed.agentSessionFlags.length > 0 ? { agentArgs: [...parsed.agentSessionFlags] } : {}),
            ...(parsed.typedText ? { initialInput: { text: parsed.typedText } } : {}),
            ...(selectedProfile ? { profileId: selectedProfile.id } : {}),
            ...(parsed.secretReferenceOverlay ? { secretReferenceOverlay: parsed.secretReferenceOverlay } : {}),
            ...(authoredSelection ? { modelSelection: authoredSelection } : {}),
            ...(automaticModelInput ? { modelSelectionInput: automaticModelInput } : {}),
            ...(resolved.permissionMode ? { permissionMode: resolved.permissionMode } : {}),
            ...(resolved.sessionModeId ? { agentModeId: resolved.sessionModeId } : {}),
            ...(directConnectedServices ? { connectedServices: directConnectedServices } : {}),
            ...(initialAccess !== undefined ? { initialAccess } : {}),
            ...(parsed.primaryTeamId !== undefined ? { primaryTeamId: parsed.primaryTeamId } : {}),
            ...(parsed.teamCredentialBindings !== undefined ? { teamCredentialBindings: parsed.teamCredentialBindings } : {}),
            ...(parsed.initialTitle ? { title: parsed.initialTitle } : {}),
          });
          const execution = await requestDaemonSignedRootActionExecution({ actionId: 'session.spawn_new', input,
            surface: 'cli', actionRequestId: attemptId, target: { kind: 'machine', machineId: executionTarget.machineId } },
          { ...(params.context.signal ? { signal: params.context.signal } : {}) });
          if (!execution.ok) throw createForegroundActionExecutionError(execution);
          if (await tryHandleApprovalRequestCreated({ envelopeKind: 'session_create', json: false, result: execution.result })) {
            throw foregroundHandoffComplete;
          }
          const result = SessionSpawnNewMachineActionResultV1Schema.parse(execution.result);
          if (result.type === 'error') {
            if ('providerError' in result && result.providerError) throw createForegroundAdmissionError(result.providerError);
            if ('launchError' in result && result.launchError) throw createForegroundAdmissionError(result.launchError);
            const message = result.code === 'agent_cli_missing' ? AGENT_CLI_MISSING_PREVIEW : result.code;
            throw Object.assign(new Error(message), { code: result.code });
          }
          if (result.type === 'pending') throw Object.assign(new Error('session_spawn_pending'), { code: 'outcome_unknown' });
          await handleAttachCommand([result.sessionId], {
            terminalRuntime: params.context.terminalRuntime,
            admittedForegroundMachineId: result.executionTarget.machineId,
          });
          throw foregroundHandoffComplete;
        };

        admitForegroundRuntime = async () => {
          const attemptId = randomUUID();
          if (terminalExecutionTarget !== undefined && !normalizedExistingSessionId && !resume && !parsed.nativeForkSource) {
            return await spawnAndAttach(SessionExecutionTargetV1Schema.parse(JSON.parse(terminalExecutionTarget)), attemptId);
          }
          const admittedSessionId = foreground.birth?.sessionId ?? normalizedExistingSessionId;
          const admission = await admitDaemonForegroundAgentRuntime({
            v: 1,
            attemptId,
            sessionId: providerSessionId,
            ...(admittedSessionId ? { existingSessionId: admittedSessionId } : {
              sessionBirth: {
                ...(parsed.sessionCreationTag ? { sessionCreationTag: SessionCreationTagV1Schema.parse(parsed.sessionCreationTag) } : {}),
                ...(parsed.sessionCreationCorrespondence ? { sessionCreationCorrespondence: parsed.sessionCreationCorrespondence } : {}),
                ...(parsed.placementOrigin ? { placementOrigin: parsed.placementOrigin } : {}),
                ...(parsed.initialTitle ? { initialTitle: parsed.initialTitle } : {}),
                ...(initialAccess !== undefined ? { initialAccess } : {}),
                ...(parsed.primaryTeamId !== undefined ? { primaryTeamId: parsed.primaryTeamId } : {}),
                ...(parsed.teamCredentialBindings !== undefined ? { teamCredentialBindings: parsed.teamCredentialBindings } : {}),
                ...(resolved.sessionModeId ? { agentModeId: resolved.sessionModeId } : {}),
                ...(resolved.sessionModeUpdatedAt !== undefined ? { agentModeUpdatedAt: resolved.sessionModeUpdatedAt } : {}),
              },
            }),
            foregroundPid: process.pid,
            directory,
            agentId: runtimeAuthorityAgentId,
            backendTarget: agentTarget
              ? projectResolvedAgentBackendTarget(agentTarget, runtimeAuthorityAgentId)
              : readBackendTargetRefV2(modelSelectionBackendTargetInput),
            ...(agentTarget ? { agentTarget } : {}),
            ...(resolved.permissionMode ? { permissionMode: resolved.permissionMode } : {}),
            ...(resolved.permissionModeUpdatedAt !== undefined ? { permissionModeUpdatedAt: resolved.permissionModeUpdatedAt } : {}),
            ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
            ...(selectedProfile ? { profileId: selectedProfile.id } : {}),
            ...(selectedProfile?.profileRecordRevision !== undefined
              ? { profileRecordRevision: selectedProfile.profileRecordRevision }
              : {}),
            ...(selectedProfile && accountSettingsContext?.scopeKey
              ? {
                  accountSettingsScopeKey: accountSettingsContext.scopeKey,
                  accountSettingsVersion:
                    accountSettingsContext.settingsVersion,
                }
              : {}),
            ...(authoredSelection === undefined ? {} : { selection: authoredSelection }),
            // Captured in this closure, so an admission retry re-sends the SAME
            // admitted references and revisions instead of losing the caller's
            // one-shot selection or falling back to the Profile binding.
            ...(selectedProfile && parsed.secretReferenceOverlay
              ? { secretReferenceOverlay: parsed.secretReferenceOverlay }
              : {}),
            previousBinding:
              params.context.directSessionLaunch?.providerBinding ?? null,
            ...(directConnectedServices
              ? { connectedServices: directConnectedServices }
              : {}),
            ...(resume ? { vendorResumeId: resume } : {}),
            ...(parsed.nativeForkSource ? { nativeFork: true as const } : {}),
          }, {
            ...(params.context.signal ? { signal: params.context.signal } : {}),
          });
          if (!admission.ok) {
            if (admission.sessionSpawnRequired) {
              return await spawnAndAttach({
                serverId: configuration.activeServerId,
                machineId: admission.sessionSpawnRequired.machineId,
              }, attemptId);
            }
            throw createForegroundAdmissionError(admission.error);
          }
          if (!admittedSessionId && !admission.sessionCreation) {
            throw createForegroundAdmissionError({ kind: 'launch_error', code: 'daemon_invalid_response',
              message: 'Foreground admission did not return the committed Session.' });
          }
          foreground.birth ??= admission.sessionCreation;
          // This terminal can hold exports the daemon lacks, so its own names are read here.
          const withheldHostEnvironmentNames = admission.launchPolicy.withholdsHostEnvironment
            ? (await import('@/daemon/spawn/withheldHostEnvironment')).readWithheldHostEnvironmentNames({
                processEnv: sessionEnvironment, launchEnvironment: {},
                agentCliPathKey: (await import('@happier-dev/cli-common/agents/resolution')).resolveAgentCliOverrideEnvKey(runtimeAuthorityAgentId),
              })
            : [];
          return Object.freeze({
            claim: Object.freeze({
              admissionFilePath:
                admission.capability.admissionFilePath,
              bootstrapFilePath:
                admission.capability.bootstrapFilePath,
              authorityFilePath:
                admission.capability.authorityFilePath,
              sessionId: providerSessionId,
              attemptId,
              occurrenceId: admission.capability.descriptor.occurrenceId,
              sourceCustody: admission.capability.descriptor.sourceCustody,
              withheldHostEnvironmentNames,
            }),
            reservedEnvironmentVariableNames:
              admission.launchPolicy.reservedEnvironmentVariableNames,
            modelSelection: admission.launchPolicy.modelSelection,
            ...(admission.launchPolicy.permissionMode === undefined ? {} : { admittedPermission: {
              mode: admission.launchPolicy.permissionMode,
              ...(admission.launchPolicy.permissionModeUpdatedAt === undefined
                ? {} : { updatedAt: admission.launchPolicy.permissionModeUpdatedAt }),
            } }),
            profileSecretRequirementNamesMissingBinding:
              admission.launchPolicy
                .profileSecretRequirementNamesMissingBinding,
            ...(admission.launchPolicy.nativeHomeSourceEnvironmentKey
              ? {
                  nativeHomeSourceEnvironmentKey:
                    admission.launchPolicy.nativeHomeSourceEnvironmentKey,
                }
              : {}),
          });
        };
        const initialAdmission = await admitForegroundRuntime();
        admittedPermission = initialAdmission.admittedPermission;
        if (initialAdmission.modelSelection !== undefined) modelSelection = initialAdmission.modelSelection ?? undefined;
        recordStartupPhase('foreground_admission');
        foregroundAdmissionClaim = initialAdmission.claim;
        foregroundReservedEnvironmentVariableNames =
          initialAdmission.reservedEnvironmentVariableNames;
        profileSecretRequirementNamesMissingBinding =
          initialAdmission.profileSecretRequirementNamesMissingBinding;
        foregroundNativeHomeSourceEnvironmentKey =
          initialAdmission.nativeHomeSourceEnvironmentKey;
        const releaseActiveForegroundAdmission = async () => {
          const activeClaim = foregroundAdmissionClaim;
          foregroundAdmissionClaim = null;
          if (!activeClaim) return;
          await (await import('@/daemon/controlClient')).releaseDaemonForegroundAgentRuntime({
            v: 1,
            attemptId: activeClaim.attemptId,
            sessionId: activeClaim.sessionId,
          }).catch(() => undefined);
        };
        releaseForegroundAdmission = releaseActiveForegroundAdmission;
        applyForegroundRuntimeEnvironment(foregroundAdmissionClaim);
      }

      let profileEnvironmentVariables: Record<string, string> = {};
      let profileEnvironmentVariablesRaw: Record<string, string> = {};
      let foregroundSatisfiedProfileSecretRequirementNames: readonly string[] =
        Object.freeze([]);
      const profileLaunchPreferences =
        selectedProfile && accountSettingsContext && profileEnvOverlay
          ? await profileEnvOverlay.buildProfileEnvOverlay({
              agentId: backendId,
              backendTarget: modelSelectionBackendTargetInput,
              profile: selectedProfile,
              processEnv: sessionEnvironment,
              promptSecretFn:
                startedBy !== 'daemon' && isInteractiveTerminal()
                  ? promptSecret
                  : null,
              reservedEnvironmentVariableNames: new Set(
                foregroundReservedEnvironmentVariableNames,
              ),
              requiredSecretRequirementNamesMissingBinding: new Set(
                profileSecretRequirementNamesMissingBinding,
              ),
            }).then((overlay) => {
              profileEnvironmentVariablesRaw =
                stripSessionControlEnvOverrides(overlay.envOverlayRaw);
              foregroundSatisfiedProfileSecretRequirementNames =
                overlay.foregroundSatisfiedSecretRequirementNames;
              profileEnvironmentVariables = {
                ...profileEnvironmentVariablesRaw,
                HAPPIER_SESSION_PROFILE_ID: selectedProfile.id,
              };
              return {
                permissionModeSeed: overlay.permissionModeSeed,
                preferredModelSelection: preferredProfileModelSelection,
              };
            })
          : null;

      const permissionModeSeedRaw = profileLaunchPreferences?.permissionModeSeed ?? null;
      const permissionModeSeed =
        typeof permissionModeSeedRaw === 'string' && isPermissionMode(permissionModeSeedRaw) ? permissionModeSeedRaw : null;
      const authoredPermissionMode = resolved.permissionMode ?? (permissionModeSeed ?? undefined);
      const permissionModeUpdatedAt = resolved.permissionModeUpdatedAt ?? (permissionModeSeed ? Date.now() : undefined);
      const providerSpawnExtras =
        params.agentIdForAccountSettings && accountSettingsContext
          ? await (async () => {
            const buildInput = buildAgentCliSessionCommandBuildInput({
              settings: accountSettingsContext.settings as Readonly<Record<string, unknown>>,
              processEnv: buildScopedProcessEnv({
                baseEnv: sessionEnvironment,
                explicitEnv: profileEnvironmentVariables,
              }),
              startedBy,
              isExplicitCliSubcommand,
              parsed: { ...parsed, directory },
            });
            if (foregroundAdmissionClaim) {
              const { resolveDaemonForegroundAgentRuntimeSessionOptions } = await import('@/daemon/controlClient');
              const resolved = await resolveDaemonForegroundAgentRuntimeSessionOptions({
                v: 1,
                attemptId: foregroundAdmissionClaim.attemptId,
                sessionId: foregroundAdmissionClaim.sessionId,
                foregroundPid: process.pid,
                input: buildInput,
              }, {
                ...(params.context.signal ? { signal: params.context.signal } : {}),
              });
              if (!resolved.ok) {
                throw new DirectProviderLaunchError(resolved.error);
              }
              return await finalizeProviderRunOptions(resolved.options);
            }
            return await finalizeProviderRunOptions(
              await params.resolveSessionRuntimePreferences?.(buildInput) ?? {},
            );
          })()
          : {};
      const providerEnvironmentVariablesRaw = readProviderEnvironmentVariables(
        (providerSpawnExtras as Readonly<Record<string, unknown>>).environmentVariables,
      );
      const providerEnvironmentVariables = providerEnvironmentVariablesRaw
        ? stripSessionControlEnvOverrides(providerEnvironmentVariablesRaw)
        : undefined;
      const extraEnvironmentVariablesRaw = readProviderEnvironmentVariables(
        (extraOptions as Readonly<Record<string, unknown>>).environmentVariables,
      );
      const extraEnvironmentVariables = extraEnvironmentVariablesRaw
        ? stripSessionControlEnvOverrides(extraEnvironmentVariablesRaw)
        : undefined;
      const scopedEnvironmentVariablesRaw = readProviderEnvironmentVariables(
        params.context.scopedEnvironment?.env,
      );
      const scopedEnvironmentVariables = scopedEnvironmentVariablesRaw
        ? reconcileAgentSessionScopedEnvironment({
            environment: scopedEnvironmentVariablesRaw,
            trustedDaemonTransport: startedBy === 'daemon' && bootstrap !== null,
          })
        : undefined;
      const baseMergedEnvironmentVariables: Record<string, string> = {
        ...(providerEnvironmentVariables ?? {}),
        ...(extraEnvironmentVariables ?? {}),
        ...(scopedEnvironmentVariables ?? {}),
      };
      const baseUnsetEnvironmentVariables =
        stripSessionControlUnsetEnvKeys(normalizeUnsetEnvKeys([
          ...(readUnsetEnvironmentVariables(
            (providerSpawnExtras as Readonly<Record<string, unknown>>)
              .unsetEnvironmentVariables,
          ) ?? []),
          ...(readUnsetEnvironmentVariables(
            (extraOptions as Readonly<Record<string, unknown>>)
              .unsetEnvironmentVariables,
          ) ?? []),
          ...(readUnsetEnvironmentVariables(
            params.context.scopedEnvironment?.unsetEnvKeys,
          ) ?? []),
          ]));
      const foregroundNativeHomeSourceEnvironmentValue =
        foregroundNativeHomeSourceEnvironmentKey
          ? stripUnsetEnvironmentVariables({
              ...sessionEnvironment,
              ...profileEnvironmentVariables,
              ...baseMergedEnvironmentVariables,
            }, baseUnsetEnvironmentVariables)[
              foregroundNativeHomeSourceEnvironmentKey
            ]
          : undefined;
      const finalizeEnvironment = (
        admissionEnvironment: Readonly<Record<string, string>>,
        admissionUnsetEnvironmentVariableNames: readonly string[],
      ) => {
        const resolvedProfileEnvironment = selectedProfile && profileEnvOverlay
          ? {
              ...stripSessionControlEnvOverrides(profileEnvOverlay.expandProfileEnvOverlay({
                profile: selectedProfile,
                envOverlayRaw: profileEnvironmentVariablesRaw,
                processEnv: sessionEnvironment,
                resolvedEnvironment: admissionEnvironment,
                leftOutNames: admissionUnsetEnvironmentVariableNames,
              })),
              HAPPIER_SESSION_PROFILE_ID: selectedProfile.id,
            }
          : profileEnvironmentVariables;
        const mergedEnvironmentVariables: Record<string, string> = {
          ...resolvedProfileEnvironment,
          ...baseMergedEnvironmentVariables,
          ...admissionEnvironment,
        };
        for (const reservedName of foregroundReservedEnvironmentVariableNames) {
          const identity = reservedName.toLowerCase();
          const trustedEntry =
            Object.entries(admissionEnvironment).find(
              ([name]) => name.toLowerCase() === identity,
            )
            ?? Object.entries(resolvedProfileEnvironment).find(
              ([name]) => name.toLowerCase() === identity,
            );
          for (const existingName of Object.keys(mergedEnvironmentVariables)) {
            if (existingName.toLowerCase() === identity) {
              delete mergedEnvironmentVariables[existingName];
            }
          }
          if (trustedEntry) {
            mergedEnvironmentVariables[trustedEntry[0]] = trustedEntry[1];
          }
        }
        const unsetEnvironmentVariables =
          stripSessionControlUnsetEnvKeys(normalizeUnsetEnvKeys([
            ...baseUnsetEnvironmentVariables,
            ...admissionUnsetEnvironmentVariableNames,
          ]));
        return Object.freeze({
          environmentVariables: stripUnsetEnvironmentVariables(
            mergedEnvironmentVariables,
            unsetEnvironmentVariables,
          ),
          unsetEnvironmentVariables,
        });
      };
      let initialEnvironment = foregroundAdmissionClaim
        ? Object.freeze({
            environmentVariables: Object.freeze({}),
            unsetEnvironmentVariables: Object.freeze([]),
          })
        : finalizeEnvironment(
            Object.freeze({}),
            Object.freeze([]),
          );
      let resolveLateEnvironment: HostPrivateLateSessionEnvironmentResolver | undefined;
      if (foregroundAdmissionClaim) {
        for (const reservedName of foregroundReservedEnvironmentVariableNames) {
          const identity = reservedName.toLowerCase();
          for (const existingName of Object.keys(
            baseMergedEnvironmentVariables,
          )) {
            if (existingName.toLowerCase() === identity) {
              delete baseMergedEnvironmentVariables[existingName];
            }
          }
        }
        initialEnvironment = Object.freeze({
          environmentVariables: stripUnsetEnvironmentVariables(
            baseMergedEnvironmentVariables,
            baseUnsetEnvironmentVariables,
          ),
          unsetEnvironmentVariables: baseUnsetEnvironmentVariables,
        });
        // The daemon answers a claim once. The Agent restarts in this terminal with the same answer.
        let answered: Awaited<ReturnType<HostPrivateLateSessionEnvironmentResolver>> | undefined;
        resolveLateEnvironment = async ({ sessionId }) => {
          if (answered) return answered;
          const claim = async () => {
            const activeClaim = foregroundAdmissionClaim;
            if (!activeClaim) {
              throw new Error(
                'Foreground Agent runtime admission capability is unavailable',
              );
            }
            const { claimDaemonForegroundAgentRuntimeEnvironment } = await import('@/agent/runtime/session/process/foregroundAgentRuntimeAdmissionClient');
            return await claimDaemonForegroundAgentRuntimeEnvironment({
              env: {
                [HAPPIER_FOREGROUND_AGENT_RUNTIME_ADMISSION_FILE_ENV_KEY]:
                  activeClaim.admissionFilePath,
              },
              provisionalSessionId: activeClaim.sessionId,
              canonicalSessionId: sessionId,
              attemptId: activeClaim.attemptId,
              foregroundPid: process.pid,
              foregroundSatisfiedProfileSecretRequirementNames,
              ...(foregroundNativeHomeSourceEnvironmentKey === undefined
                ? {}
                : {
                    nativeHomeSourceEnvironmentValue:
                      foregroundNativeHomeSourceEnvironmentValue ?? null,
                  }),
              ...(params.context.signal
                ? { signal: params.context.signal }
                : {}),
            });
          };
          let claimed = await claim();
          if (!claimed.ok && claimed.profileSecretRecovery) {
            if (
              !selectedProfile
              || !admitForegroundRuntime
              || startedBy === 'daemon'
              || !isInteractiveTerminal()
            ) {
              throw createForegroundAdmissionError(claimed.error);
            }
            const canonicalRequiredSecretNames = new Set(
              (selectedProfile.envVarRequirements ?? [])
                .filter((requirement) =>
                  (requirement.kind ?? 'secret') === 'secret'
                  && requirement.required === true
                )
                .map((requirement) => requirement.name),
            );
            const recoveryNames =
              claimed.profileSecretRecovery.requirementNames;
            if (
              new Set(recoveryNames).size !== recoveryNames.length
              || recoveryNames.some((name) =>
                !canonicalRequiredSecretNames.has(name)
              )
            ) {
              throw new Error(
                'Foreground Profile secret recovery returned invalid requirement names',
              );
            }
            for (const name of recoveryNames) {
              const entered = await promptSecret(`${name}: `);
              const normalized = entered.trim();
              if (!normalized) {
                throw new Error(`Missing required secret value for ${name}.`);
              }
              profileEnvironmentVariablesRaw[name] = normalized;
            }
            foregroundSatisfiedProfileSecretRequirementNames =
              Object.freeze([
                ...new Set([
                  ...foregroundSatisfiedProfileSecretRequirementNames,
                  ...recoveryNames,
                ]),
              ]);
            const priorReservedNames = new Set(
              foregroundReservedEnvironmentVariableNames.map((name) =>
                name.toLowerCase()
              ),
            );
            const staleClaim = foregroundAdmissionClaim;
            foregroundAdmissionClaim = null;
            if (staleClaim) {
              await (await import('@/daemon/controlClient')).releaseDaemonForegroundAgentRuntime({
                v: 1,
                attemptId: staleClaim.attemptId,
                sessionId: staleClaim.sessionId,
              }).catch(() => undefined);
            }
            const retryAdmission = await admitForegroundRuntime();
            admittedPermission = retryAdmission.admittedPermission;
            if (retryAdmission.modelSelection !== undefined) modelSelection = retryAdmission.modelSelection ?? undefined;
            const retryReservedNames = new Set(
              retryAdmission.reservedEnvironmentVariableNames.map((name) =>
                name.toLowerCase()
              ),
            );
            if (
              priorReservedNames.size !== retryReservedNames.size
              || [...priorReservedNames].some((name) =>
                !retryReservedNames.has(name)
              )
              || foregroundNativeHomeSourceEnvironmentKey
                !== retryAdmission.nativeHomeSourceEnvironmentKey
              || staleClaim?.occurrenceId
                !== retryAdmission.claim.occurrenceId
              || !staleClaim
              || !pluginSourceCustodyV1Equal(
                staleClaim.sourceCustody,
                retryAdmission.claim.sourceCustody,
              )
            ) {
              await (await import('@/daemon/controlClient')).releaseDaemonForegroundAgentRuntime({
                v: 1,
                attemptId: retryAdmission.claim.attemptId,
                sessionId: retryAdmission.claim.sessionId,
              }).catch(() => undefined);
              throw new Error(
                'Foreground Agent runtime admission policy changed during Profile secret recovery',
              );
            }
            foregroundAdmissionClaim = retryAdmission.claim;
            applyForegroundRuntimeEnvironment(foregroundAdmissionClaim);
            claimed = await claim();
            if (!claimed.ok && claimed.profileSecretRecovery) {
              throw createForegroundAdmissionError(claimed.error);
            }
          }
          if (!claimed.ok) {
            throw createForegroundAdmissionError(claimed.error);
          }
          const finalized = finalizeEnvironment(
            claimed.environment,
            claimed.unsetEnvironmentVariableNames,
          );
          answered = Object.freeze({
            ...finalized,
            ...(claimed.sessionConnectedAccounts
              ? { sessionConnectedAccounts: claimed.sessionConnectedAccounts }
              : {}),
            sensitiveEnvironmentVariableNames:
              claimed.sensitiveEnvironmentVariableNames,
            ...(selectedProfile && profileEnvOverlay
              ? { presetEnvironmentVariableNames: profileEnvOverlay.readProfileEnvironmentNames(selectedProfile) } : {}),
            ...(claimed.transcriptSecretValues ? { transcriptSecretValues: claimed.transcriptSecretValues } : {}),
          });
          return answered;
        };
      }
      const runnerSessionConnectedAccounts = bootstrap?.launch?.sessionConnectedAccounts;
      if (startedBy === 'daemon' && runnerSessionConnectedAccounts) {
        // The protected daemon carrier contains refs admitted by its Account
        // materializer; environment selection bytes are never ref authority.
        resolveLateEnvironment = async () => Object.freeze({
          ...initialEnvironment,
          // No additional environment is materialized by this data-only read.
          sensitiveEnvironmentVariableNames: Object.freeze([]),
          sessionConnectedAccounts: runnerSessionConnectedAccounts,
        });
      }

      const sessionRuntimeParams = {
        credentials,
        directory,
        terminalRuntime: params.context.terminalRuntime,
        ...(parsed.startingMode === 'terminal' || parsed.startingMode === 'remote' || parsed.startingMode === 'local'
          ? { startingMode: parsed.startingMode }
          : {}),
        happyHomeDir: configuration.happyHomeDir,
        startedBy,
        permissionMode: authoredPermissionMode,
        permissionModeUpdatedAt,
        sessionModeId: resolved.sessionModeId,
        sessionModeUpdatedAt: resolved.sessionModeUpdatedAt,
        resume,
        accountSettingsContext,
        ...providerSpawnExtras,
        ...extraOptions,
        existingSessionId: foreground.birth?.sessionId ?? (normalizedExistingSessionId || undefined),
        sessionAttachFilePath: foreground.birth?.attachFilePath ?? params.context.directSessionLaunch?.sessionAttachFilePath,
        ...(admittedPermission ? {
          permissionMode: admittedPermission.mode,
          permissionModeUpdatedAt: admittedPermission.updatedAt,
        } : {}),
        ...(parsed.nativeForkSource ? { nativeForkSource: parsed.nativeForkSource } : {}),
        ...(parsed.sessionCreationTag ? { sessionCreationTag: parsed.sessionCreationTag } : {}),
        ...(parsed.sessionCreationCorrespondence ? { sessionCreationCorrespondence: parsed.sessionCreationCorrespondence } : {}),
        ...(parsed.placementOrigin ? { placementOrigin: parsed.placementOrigin } : {}),
        ...(parsed.initialTitle ? { initialTitle: parsed.initialTitle } : {}),
        backendTarget: modelSelectionBackendTargetInput,
        ...(modelSelection ? { modelSelection } : {}),
        environmentVariables:
          Object.keys(initialEnvironment.environmentVariables).length > 0
            ? initialEnvironment.environmentVariables
            : undefined,
        unsetEnvironmentVariables:
          initialEnvironment.unsetEnvironmentVariables.length > 0
            ? initialEnvironment.unsetEnvironmentVariables
            : undefined,
        ...(resolveLateEnvironment ? { resolveLateEnvironment } : {}),
      };
      const { getSessionHostBridge } = await import('@/agent/runtime/bridges/session/SessionHostBridge');
      const sessionHostBridge = getSessionHostBridge();
      recordStartupPhase('launch_options');
      const hostOptions = {
        localWorkflow: !bootstrap && startedBy !== 'daemon' && !normalizedExistingSessionId,
        ...(sessionStart?.daemonAdmitted ? { admittedMachineId: sessionStart.machineId } : {}),
      };
      const typedForSessionId = startedBy === 'daemon' ? undefined : foreground.birth?.sessionId ?? normalizedExistingSessionId;
      if (parsed.typedText && typedForSessionId) {
        await (await import('./sendTypedSessionInput')).sendTypedSessionInput({
          credentials, sessionId: typedForSessionId, text: parsed.typedText,
          ...(params.context.signal ? { signal: params.context.signal } : {}),
        });
      }
      if (foregroundAdmissionClaim) {
        await sessionHostBridge.runSessionCommand(
          backendId,
          sessionRuntimeParams,
          {
            ...hostOptions,
            agentRuntimeRunnerBootstrapFilePath:
              foregroundAdmissionClaim.bootstrapFilePath,
            get agentRuntimeDaemonServiceAuthorityFilePath() {
              return foregroundAdmissionClaim?.authorityFilePath;
            },
          },
        );
      } else {
        await sessionHostBridge.runSessionCommand(
          backendId,
          sessionRuntimeParams,
          hostOptions,
        );
      }
    } catch (error) {
      if (error === foregroundHandoffComplete) return;
      const { reportSessionRunnerFailure } = await import('./resolveSessionRunnerFailureExitCode');
      const exitCode = reportSessionRunnerFailure(error);
      const rawLines = error instanceof DirectProviderLaunchError
        ? presentProviderCliRefusal(error.providerError, describeOwnUnreadableKey(error.providerError))
        : [error instanceof Error ? error.message : 'Unknown error'];
      console.error(errorFrame('Error:', rawLines));
      if (sessionEnvironment.DEBUG) {
        const rawDiagnostic = error instanceof Error
          ? `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ''}`
          : String(error);
        console.error(rawDiagnostic);
      }
      await cleanupForegroundAdmission();
      // A Session added to a session host ends only itself; a runner exits its process.
      endSessionCommand(exitCode);
    } finally {
      await cleanupForegroundAdmission();
      daemonLaunchSecretRedaction?.close();
    }
  }));
}
