import { redactProcessArgvAsync } from '@/processes/redaction/redactProcessArgvCore';
import type { TerminalRuntimeFlags } from '@/terminal/runtime/terminalRuntimeFlags';
import {
  commandRegistry,
  ensureMergedAgentCommandRegistryLoaded,
  findCommandDispatchDescriptor,
  isAgentCliCommandRoot,
  loadAdmittedRunnerAgentCommandCatalog,
  resolveAdmittedActionCliCommand,
  resolvePluginCommandTmuxMode,
  type CommandContext,
} from '@/cli/commandRegistry';
import {
  findCommandSurfaceEntry,
  isStaticCommandSurfaceProviderPlaceholder,
  isTmuxAllowedCommand,
} from '@/cli/commandSurfaceManifest';
import { readStartedByArg } from '@/cli/readStartedByArg';
import { HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY } from '@/agent/runtime/session/process/agentRuntimeRunnerEnvironment';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScopeStore';
import { applyDaemonAutostartEnvForInvocation, shouldEnsureDaemonForInvocation } from '@/daemon/daemonAutostartPolicy';
import { printJsonEnvelope, wantsJson } from '@/cli/output/jsonEnvelope';
import { errorFrame } from '@happier-dev/cli-common/output';
import { isTopLevelVersionRequest, printCliVersion } from '@/cli/version';
import { resolveExplicitSpawnScopedEnvironmentFromProcessEnv } from '@/daemon/spawn/spawnExplicitEnvKeysMarker';
import { takeCliApiTokenEnvironment } from '@/auth/cliApiTokenEnvironment';
import type { EphemeralResolvedServerSelection } from '@/server/serverSelection';
import { argvBeforeOptionTerminator, isHomeSelectionFlag, readFlagValue } from '@/cli/commands/shared/argvFlags';
import { readCliInvocationOptionArgs } from './invocationOptionArgs';
import { isFamilyHelpRequest, isTopLevelHelpRequest } from './processArgs';

function isCredentialFreeInvocation(args: readonly string[]): boolean {
  if (isTopLevelVersionRequest(args) || args[0] === 'completion') return true;
  return readCliInvocationOptionArgs(args).some((arg) => arg === '--help' || arg === '-h');
}

function applyCommandDaemonAutostartDefaultPolicy(params: Readonly<{
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  policy: NonNullable<ReturnType<typeof findCommandDispatchDescriptor>>['policy'] | undefined;
}>): void {
  if (params.policy?.daemonAutostartDefault !== 'preferLocalTui') return;
  const current = (params.env.HAPPIER_SESSION_AUTOSTART_DAEMON ?? '').toString().trim();
  if (current) return;

  const startedBy = readStartedByArg(params.args);
  if (startedBy.value === 'daemon') return;
  if (startedBy.present && startedBy.value === null) return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;

  params.env.HAPPIER_SESSION_AUTOSTART_DAEMON = '0';
}

function resolveUnknownCommandSuggestion(command: string): string | null {
  const candidates = command.endsWith('s')
    ? [command.slice(0, -1)]
    : [`${command}s`];

  for (const candidate of candidates) {
    if (!candidate || candidate === command) continue;
    if (findCommandDispatchDescriptor(candidate) || findCommandSurfaceEntry(candidate)) {
      return candidate;
    }
  }

  return null;
}

function buildUnknownCommandMessage(command: string, suggestedCommand: string | null): string {
  return suggestedCommand
    ? `Unknown command: ${command}. Did you mean \`happier ${suggestedCommand}\`?`
    : `Unknown command: ${command}.`;
}

function hasEphemeralServerSelectionPrefixArgs(args: readonly string[]): boolean {
  for (const arg of readCliInvocationOptionArgs(args)) {
    if (isHomeSelectionFlag(arg)) return true;
    if (!arg.startsWith('--')) return false;
  }
  return false;
}

function debugCliStart(command: string | undefined): void {
  if (!sessionProcessEnvironment().DEBUG) return;
  void import('@/ui/logger')
    .then(({ logger }) => {
      logger.debug(`Starting happy CLI: ${command ?? 'no named command'}`);
    })
    .catch(() => undefined);
}

async function reportOrganizationPolicyDiagnostic(visible: boolean): Promise<void> {
  const { configuration } = await import('@/configuration');
  if (configuration.organizationPolicy.status !== 'invalid') return;
  const { logger } = await import('@/ui/logger');
  const { path, code } = configuration.organizationPolicy.error;
  const diagnostic = `organization_policy_invalid: ${path} (${code})`;
  if (visible) logger.warn(diagnostic);
  else logger.warnLocalFile(diagnostic);
}

async function failClosedReservedRootCommand(args: readonly string[], command: string): Promise<boolean> {
  if (!findCommandSurfaceEntry(command)) return false;

  const suggestedCommand = resolveUnknownCommandSuggestion(command);
  const message = buildUnknownCommandMessage(command, suggestedCommand);
  if (wantsJson(args)) {
    await printJsonEnvelope(
      {
        ok: false,
        kind: 'cli_dispatch',
        error: {
          code: 'unknown_command',
          command,
          message,
          ...(suggestedCommand ? { suggestedCommand } : {}),
        },
      },
      { exitCode: 1 },
    );
    return true;
  }

  console.error(errorFrame(message));
  process.exitCode = 1;
  return true;
}

async function rejectTmuxInvocation(args: readonly string[], message: string): Promise<void> {
  if (wantsJson(args)) {
    await printJsonEnvelope(
      {
        ok: false,
        kind: 'cli_dispatch',
        error: {
          code: 'tmux_not_allowed',
          message,
        },
      },
      { exitCode: 1 },
    );
    return;
  }
  console.error(errorFrame(message));
  process.exit(1);
}

async function reportInvalidGlobalArguments(args: readonly string[], error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  if (wantsJson(args)) {
    // Only a refusal reads the policy owner; every command loads this file.
    const { OrganizationPolicyActionError } = await import('@happier-dev/protocol/organizationPolicy/organizationPolicyV1');
    await printJsonEnvelope(
      {
        ok: false,
        kind: 'cli_dispatch',
        error: {
          code: error instanceof OrganizationPolicyActionError ? error.code : 'invalid_arguments',
          message,
        },
      },
      { exitCode: 1 },
    );
    return;
  }
  console.error(errorFrame(message));
  process.exit(1);
}

async function applyGlobalInvocationOptions(
  argsRaw: readonly string[],
  ambientApiToken: ReturnType<typeof takeCliApiTokenEnvironment>,
): Promise<Readonly<{
  args: string[];
  apiToken: string | null;
  explicitServerSelection: EphemeralResolvedServerSelection | null;
}>> {
  let args = [...argsRaw];
  let apiToken: string | null = null;
  let explicitServerSelection: EphemeralResolvedServerSelection | null = null;

  while (true) {
    const firstArg = args[0] ?? '';
    const tokenFlag = firstArg === '--api-token' || firstArg.startsWith('--api-token=')
      ? (await import('@/auth/cliApiToken')).takePrefixCliApiTokenFlag(args)
      : null;
    if (tokenFlag) {
      if (apiToken !== null) {
        throw new Error('--api-token may be supplied only once.');
      }
      apiToken = tokenFlag.token;
      args = tokenFlag.rest;
      continue;
    }

    if (!hasEphemeralServerSelectionPrefixArgs(args)) break;
    const { applyEphemeralServerSelectionFromPrefixArgs } = await import('@/server/serverSelection');
    const resolved = await applyEphemeralServerSelectionFromPrefixArgs(args);
    if (resolved.rest.length === args.length) break;
    args = resolved.rest;
    if (resolved.selection) explicitServerSelection = resolved.selection;
  }

  // Validate the env form at the same CLI boundary when it remains the selected
  // credential. A valid explicit flag deliberately wins over an irrelevant env value.
  // Credential-free local information surfaces still consume and clear the ambient
  // variable, but never need to parse it.
  if (
    apiToken === null
    && ambientApiToken !== null
    && !isCredentialFreeInvocation(args)
  ) {
    apiToken = (await import('@/auth/cliApiToken')).validateCliApiTokenEnvironment(ambientApiToken);
  }

  return { args: hoistLeadingCommandFlags(args), apiToken, explicitServerSelection };
}

// Command-agnostic flags a caller may write before the command they belong to.
const LEADING_COMMAND_FLAGS: ReadonlySet<string> = new Set(['--json']);
const LEADING_COMMAND_VALUE_FLAGS: ReadonlySet<string> = new Set(['--server-id', '--machine-id', '--request-id']);

function isCommandRoot(word: string | undefined): boolean {
  return Boolean(word && !word.startsWith('-') && (findCommandDispatchDescriptor(word) || findCommandSurfaceEntry(word)));
}

/**
 * `happier --json auth status` means `happier auth status --json`: when such flags
 * precede a known command, they move behind it so the command, not the default
 * Agent launch, receives the invocation.
 */
function hoistLeadingCommandFlags(args: string[]): string[] {
  let index = 0;
  while (index < args.length) {
    const arg = args[index]!;
    if (LEADING_COMMAND_FLAGS.has(arg)) index += 1;
    else if (LEADING_COMMAND_VALUE_FLAGS.has(arg) && index + 1 < args.length) index += 2;
    else break;
  }
  if (index === 0 || !isCommandRoot(args[index])) return args;
  const rest = args.slice(index);
  const terminator = rest.indexOf('--');
  const leading = args.slice(0, index);
  return terminator === -1
    ? [...rest, ...leading]
    : [...rest.slice(0, terminator), ...leading, ...rest.slice(terminator)];
}

/**
 * The default Agent launch starts a long-lived Session runner. It runs only for an
 * interactive terminal or an explicit `--started-by`/hosted Session start; a JSON
 * request or a script that names no command is refused instead (nl3, 2026-11-18:
 * `--json auth status` and `info --json` stayed alive for hours as Session runners).
 */
async function refuseImplicitAgentLaunch(args: readonly string[], command: string | undefined): Promise<void> {
  const word = command && !command.startsWith('-') ? command : null;
  const suggestedCommand = word ? resolveUnknownCommandSuggestion(word) : null;
  const message = word
    ? `${buildUnknownCommandMessage(word, suggestedCommand)} To start a Session from a script, name the Agent (for example \`happier claude\`) or pass \`--started-by terminal\`.`
    : 'No command was given. Put options after the command, for example `happier auth status --json`.';
  if (wantsJson(args)) {
    await printJsonEnvelope({
      ok: false,
      kind: 'cli_dispatch',
      error: { code: 'unknown_command', command: command ?? null, message, ...(suggestedCommand ? { suggestedCommand } : {}) },
    }, { exitCode: 1 });
    return;
  }
  console.error(errorFrame(message));
  process.exitCode = 1;
}

async function launchCommandInTmux(
  args: string[],
  command: string | undefined,
): Promise<void> {
  const json = wantsJson(readCliInvocationOptionArgs(args));
  try {
    const { startHappyHeadlessInTmux } = await import('@/integrations/tmux/startHeadlessSession');
    await startHappyHeadlessInTmux(args, json ? { output: 'silent' } : undefined);
    if (json) {
      await printJsonEnvelope({
        ok: true,
        kind: 'cli_dispatch',
        data: {
          command: command ?? null,
          launched: 'tmux',
        },
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (json) {
      const { CliApiTokenChildContinuationError } = await import('@/auth/cliApiToken');
      const code = error instanceof CliApiTokenChildContinuationError
        ? error.code
        : 'tmux_launch_failed';
      await printJsonEnvelope(
        {
          ok: false,
          kind: 'cli_dispatch',
          error: {
            code,
            message,
          },
        },
        { exitCode: 1 },
      );
      return;
    }
    console.error(errorFrame(message));
    if (sessionProcessEnvironment().DEBUG) {
      console.error(error);
    }
    process.exit(1);
  }
}

export async function dispatchCli(params: Readonly<{
  args: string[];
  terminalRuntime: TerminalRuntimeFlags | null;
  rawArgv: string[];
  signal?: AbortSignal;
  /** @internal Root global options have been consumed for this dispatch. */
  globalOptionsApplied?: boolean;
  /** @internal Trusted explicit selection retained across recursive global-option dispatch. */
  explicitServerSelection?: EphemeralResolvedServerSelection;
  /** @internal The session host's admitted launch facts for this hosted Session's command. */
  sessionStart?: CommandContext['sessionStart'];
}>): Promise<void> {
  if (!params.globalOptionsApplied) {
    // Consume these process-wide input variables before any command can create
    // a generic child. The selected value continues only in invocation-local
    // memory; a tmux re-exec receives the dedicated one-shot handoff instead.
    const ambientApiToken = takeCliApiTokenEnvironment();
    let globalOptions: Awaited<ReturnType<typeof applyGlobalInvocationOptions>>;
    try {
      globalOptions = await applyGlobalInvocationOptions(params.args, ambientApiToken);
    } catch (error) {
      await reportInvalidGlobalArguments(params.args, error);
      return;
    }

    const dispatchWithGlobalOptions = async () => await dispatchCli({
      ...params,
      args: globalOptions.args,
      rawArgv: await redactProcessArgvAsync(params.rawArgv),
      globalOptionsApplied: true,
      ...(globalOptions.explicitServerSelection
        ? { explicitServerSelection: globalOptions.explicitServerSelection }
        : {}),
    });
    if (globalOptions.apiToken !== null) {
      const { withCliApiToken } = await import('@/auth/cliApiToken');
      await withCliApiToken(globalOptions.apiToken, dispatchWithGlobalOptions);
      return;
    }
    await dispatchWithGlobalOptions();
    return;
  }

  const isPrimaryRunner = readStartedByArg(readCliInvocationOptionArgs(params.args)).value === 'daemon';
  if (isPrimaryRunner && !isCredentialFreeInvocation(params.args)) {
    const { runWithRunnerHomeTransport } = await import('@/api/connection/runWithRunnerHomeTransport');
    return await runWithRunnerHomeTransport(() => dispatchSelectedCli(params), params.signal);
  }
  return await dispatchSelectedCli(params);
}

async function dispatchSelectedCli(params: Parameters<typeof dispatchCli>[0]): Promise<void> {
  let args = [...params.args];
  const globalOptionArgs = readCliInvocationOptionArgs(args);
  const { terminalRuntime, rawArgv } = params;
  let signal = params.signal;
  let sessionStart: CommandContext['sessionStart'] = params.sessionStart;
  // A Session added to a session host reads its own environment, never the host's.
  const invocationEnv = sessionProcessEnvironment();
  const scopedEnvironment =
    resolveExplicitSpawnScopedEnvironmentFromProcessEnv(invocationEnv);
  const buildCommandContext = async (
    contextArgs: string[],
    startsSession: boolean,
  ): Promise<CommandContext> => {
    await reportOrganizationPolicyDiagnostic(!startsSession);
    return ({
    args: contextArgs,
    rawArgv,
    terminalRuntime: startsSession
      ? invocationEnv.HERDR_ENV === '1'
        ? await (await import('@/terminal/runtime/inheritedHerdrRuntime')).resolveInheritedHerdrRuntime({ terminalRuntime, env: invocationEnv })
        : (await import('@/terminal/runtime/inheritedZellijRuntime')).resolveInheritedZellijRuntime({ terminalRuntime, env: invocationEnv })
      : terminalRuntime,
    ...(signal ? { signal } : {}),
    ...(params.explicitServerSelection
      ? { explicitServerSelection: params.explicitServerSelection }
      : {}),
    ...(scopedEnvironment ? { scopedEnvironment } : {}),
    ...(sessionStart ? { sessionStart } : {}),
    });
  };

  // Handle top-level version requests before backend resolution/auth flows.
  if (isTopLevelVersionRequest(args)) {
    printCliVersion();
    return;
  }
  if (isTopLevelHelpRequest(args)) {
    await reportOrganizationPolicyDiagnostic(true);
    const { printRootHelp } = await import('./rootHelp');
    await printRootHelp();
    return;
  }
  if (isFamilyHelpRequest(globalOptionArgs)) {
    await reportOrganizationPolicyDiagnostic(true);
    const { tryPrintFamilyHelp } = await import('./familyHelp');
    if (await tryPrintFamilyHelp(args)) return;
  }

  // Check if first argument is a subcommand
  const subcommand = args[0];
  const runnerBootstrapFilePath = readStartedByArg(globalOptionArgs).value === 'daemon'
    ? invocationEnv[HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY]?.trim()
    : undefined;
  let commandDescriptor = subcommand ? findCommandDispatchDescriptor(subcommand) : null;
  let mergedCommandRegistryForSubcommand = false;
  let standaloneAgentCatalog: Awaited<ReturnType<typeof loadAdmittedRunnerAgentCommandCatalog>> | undefined;

  if (
    !commandDescriptor
    && subcommand
    && !isStaticCommandSurfaceProviderPlaceholder(subcommand)
    && await failClosedReservedRootCommand(args, subcommand)
  ) {
    return;
  }

  if (subcommand && (!commandDescriptor || runnerBootstrapFilePath)) {
    standaloneAgentCatalog = runnerBootstrapFilePath
      ? await loadAdmittedRunnerAgentCommandCatalog(runnerBootstrapFilePath)
      : await ensureMergedAgentCommandRegistryLoaded({ commandRoot: subcommand });
    mergedCommandRegistryForSubcommand = true;
    commandDescriptor = findCommandDispatchDescriptor(subcommand);
  }

  // Log the resolved command name only. An unresolved first argument may be a prompt.
  if (!globalOptionArgs.includes('--version')) {
    debugCliStart(commandDescriptor?.command);
  }

  applyCommandDaemonAutostartDefaultPolicy({
    args: [...globalOptionArgs],
    env: invocationEnv,
    policy: commandDescriptor?.policy,
  });

  if (commandDescriptor) applyDaemonAutostartEnvForInvocation({ args: [...globalOptionArgs], env: invocationEnv });

  const pluginTmuxMode = resolvePluginCommandTmuxMode(globalOptionArgs);
  const isHelpOrVersionRequest = globalOptionArgs.includes('-h') || globalOptionArgs.includes('--help') || globalOptionArgs.includes('-v') || globalOptionArgs.includes('--version');
  const isRunningInTmux = terminalRuntime?.mode === 'tmux' || Boolean(invocationEnv.TMUX?.trim());

  // Headless tmux launcher (CLI flow)
  if (globalOptionArgs.includes('--tmux')) {
    // If user is asking for help/version, don't start a session.
    if (isHelpOrVersionRequest) {
      const idx = globalOptionArgs.indexOf('--tmux');
      if (idx !== -1) args.splice(idx, 1);
    } else {
      if (pluginTmuxMode === 'forbidden' || (subcommand && !isTmuxAllowedCommand(subcommand))) {
        await rejectTmuxInvocation(args, '--tmux can only be used when starting a session.');
        return;
      }
      await launchCommandInTmux(args, subcommand);
      return;
    }
  }
  if (pluginTmuxMode === 'forbidden' && isRunningInTmux && !isHelpOrVersionRequest) {
    await rejectTmuxInvocation(args, 'This plugin command cannot run inside tmux.');
    return;
  }
  if (pluginTmuxMode === 'required' && !isRunningInTmux && !isHelpOrVersionRequest) {
    await launchCommandInTmux(args, subcommand);
    return;
  }

  // Resolve the admitted compiled leaf before establishing command-scoped
  // cancellation. Signal ownership belongs to this dispatch, not to an Action
  // definition or parser, and the same signal must reach both compiled leaves
  // and the retained low-level `actions invoke` host.
  const actionCliCommand = subcommand ? await resolveAdmittedActionCliCommand(args) : null;
  let disposeCommandSignal: (() => void) | undefined;
  const ownsInterruptSignal = actionCliCommand !== null
    || (subcommand === 'actions' && args[1] === 'invoke')
    || pluginTmuxMode !== null
    || (subcommand === 'plugins' && args[1] === 'dev')
    || (subcommand === 'daemon' && (args[1] === 'restart-session-runners'
      || (args[1] === 'restart' && args.includes('--restart-session-runners'))))
    || subcommand === 'auth'
    || subcommand === 'setup'
    || subcommand === 'home'
    || (subcommand === 'tools' && args[1] === 'call'
      && readFlagValue(argvBeforeOptionTerminator(args), '--source') === 'happier');
  if (ownsInterruptSignal && !signal) {
    const commandAbort = new AbortController();
    const onSigint = () => commandAbort.abort(new Error('Command interrupted by SIGINT'));
    const onSigterm = () => commandAbort.abort(new Error('Command interrupted by SIGTERM'));
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
    signal = commandAbort.signal;
    disposeCommandSignal = () => {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
    };
  }
  try {
    if (actionCliCommand?.actionId === 'workflow.definition.import' || actionCliCommand?.actionId === 'workflow.definition.export') {
      const { tryHandleWorkflowDocumentCliCommand } = await import('@/cli/actions/workflowDocumentCommands');
      if (await tryHandleWorkflowDocumentCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }

    // A Team logo is inline bytes on the wire, so the terminal's local-file
    // form is adapted to that same input before the compiled command runs. Kept
    // lazy for the same reason the workflow document path is.
    if (subcommand === 'teams' && args[1] === 'logo' && args[2] === 'set') {
      const { tryHandleTeamLogoFileCliCommand } = await import('@/cli/commands/teams/teamLogoCommand');
      if (await tryHandleTeamLogoFileCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }

    if (
      (subcommand === 'install' && args[1] === 'provider')
      || ((subcommand === 'agents' || subcommand === 'agent') && (
        args[1] === 'install'
        || args[1] === 'update'
        || args[1] === 'remove'
        || args[1] === 'add'
        || args[1] === 'delete'
        || (args[1] === 'acp' && args[2] === 'backends' && (args[3] === 'install-from-registry' || args[3] === 'delete'))
      ))
    ) {
      const { tryHandleAgentCliCommand } = await import('@/cli/actions/adapters/agentsArgv');
      if (await tryHandleAgentCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }

    if (
      subcommand === 'mcp'
      && (args[1] === 'found'
        || (args[1] === 'servers' && (
          args[2] === 'add'
          || args[2] === 'list'
          || args[2] === 'detect'
          || args[2] === 'tools'
          || args[2] === 'duplicate'
          || args[2] === 'test'
          || args[2] === 'sign-in'
          || args[2] === 'sign-out'
        )))
    ) {
      const { tryHandleMcpServerCliCommand } = await import('@/cli/actions/adapters/mcpServersArgv');
      if (await tryHandleMcpServerCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }

    if (subcommand === 'registries' && args[1] === 'add' && args.includes('--dry-run')) {
      const { tryHandleRegistrySourceCliCommand } = await import('@/cli/actions/adapters/registrySourcesArgv');
      if (await tryHandleRegistrySourceCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }
    if (
      subcommand === 'skills'
      && actionCliCommand !== null
      && (
        actionCliCommand.actionId === 'skills.read'
        || actionCliCommand.actionId === 'skills.create'
        || actionCliCommand.actionId === 'skills.update'
        || actionCliCommand.actionId === 'skills.duplicate'
        || actionCliCommand.actionId === 'skills.delete'
        || actionCliCommand.actionId === 'skills.install'
        || actionCliCommand.actionId === 'skills.export'
        || actionCliCommand.actionId === 'skills.updates.diff'
        || actionCliCommand.actionId === 'skills.updates.apply'
        || actionCliCommand.actionId === 'skills.machine.install'
        || actionCliCommand.actionId === 'skills.machine.uninstall'
        || actionCliCommand.actionId === 'skills.found.read'
        || actionCliCommand.actionId === 'skills.found.adopt'
        || actionCliCommand.actionId === 'registries.updates.check'
      )
    ) {
      const { tryHandleSkillsCliCommand } = await import('@/cli/actions/skillsNameArgAdapter');
      if (await tryHandleSkillsCliCommand({ argv: args, ...(signal ? { signal } : {}) })) return;
    }

    // An exact compiled Action leaf wins only once the one registry has resolved
    // its path owner; every other spelling under the same root — including
    // multi-step workflows and help — still reaches the dedicated root handler.
    if (actionCliCommand) {
      const { runCompiledActionCliCommand } = await import('@/cli/actions/executeCommand');
      await runCompiledActionCliCommand({
        command: actionCliCommand,
        argv: args,
        ...(signal ? { signal } : {}),
      });
      return;
    }

    let commandHandler = commandDescriptor?.handler ?? (subcommand ? commandRegistry[subcommand] : undefined);
    if (!commandHandler && subcommand && !mergedCommandRegistryForSubcommand) {
      standaloneAgentCatalog = await ensureMergedAgentCommandRegistryLoaded({ commandRoot: subcommand });
      commandDescriptor = findCommandDispatchDescriptor(subcommand);
      commandHandler = commandDescriptor?.handler ?? commandRegistry[subcommand];
    }
    if (commandHandler) {
      await commandHandler(await buildCommandContext(
        args,
        subcommand === 'resume' || (subcommand !== undefined && isAgentCliCommandRoot(subcommand)),
      ));
      return;
    }
    if (subcommand && await failClosedReservedRootCommand(args, subcommand)) {
      return;
    }
    const interactiveTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    const isSingleUnknownWord = args.length === 1 && subcommand !== undefined
      && !subcommand.startsWith('-') && /^\S+$/u.test(subcommand.trim());
    if (!isHelpOrVersionRequest && (wantsJson(globalOptionArgs)
      || ((isSingleUnknownWord || !interactiveTerminal) && !readStartedByArg(globalOptionArgs).present && !sessionStart))) {
      await refuseImplicitAgentLaunch(globalOptionArgs, subcommand);
      return;
    }

    const [{ requireCatalogEntry }, { DEFAULT_CATALOG_AGENT_ID }, { partitionProviderSessionArgs }] = await Promise.all([
      import('@/agent/catalog/registry'), import('@/agent/catalog/ids'), import('@/cli/providerSessionArgPartition'),
    ]);
    const parsed = partitionProviderSessionArgs({ args, providerSubcommand: null });
    const prepared = parsed.profileQuery && !isHelpOrVersionRequest
      ? await (await import('@/cli/profileSessionStart')).prepareProfileSessionStart({
          profileQuery: parsed.profileQuery, startedBy: parsed.startedBy, refreshRequested: parsed.refreshSettings,
        }) : null;
    sessionStart = prepared?.sessionStart ?? sessionStart;
    const target = prepared?.backendTarget;
    if (target && !standaloneAgentCatalog) standaloneAgentCatalog = await ensureMergedAgentCommandRegistryLoaded();
    const { resolveSessionCreationAgentTarget } = await import('@/session/creation/resolveSessionCreationAgentTarget');
    const selectedAgentId = target?.kind === 'agent'
      ? resolveSessionCreationAgentTarget(target, standaloneAgentCatalog)?.agentId : target?.backendId ?? DEFAULT_CATALOG_AGENT_ID;
    if (!selectedAgentId) throw new Error('Profile default Agent is not installed or unavailable');
    const entry = standaloneAgentCatalog?.catalogEntriesById[selectedAgentId] ?? requireCatalogEntry(selectedAgentId);
    applyCommandDaemonAutostartDefaultPolicy({ args: [...globalOptionArgs], env: invocationEnv, policy: entry.cliCommandPolicy });
    applyDaemonAutostartEnvForInvocation({ args: [...globalOptionArgs], env: invocationEnv });
    if (target?.kind === 'agent' && target.definitionId !== undefined) {
      const { handleConfiguredAcpCatalogCliCommand } = await import('@/agent/acp/catalog/configured/handleCatalogCliCommand');
      await handleConfiguredAcpCatalogCliCommand(await buildCommandContext([...args, '--backend', target.definitionId], true));
      return;
    }
    if (!entry.getCliCommandHandler) {
      throw new Error(`Agent '${selectedAgentId}' has no CLI command handler registered`);
    }
    const handler = await entry.getCliCommandHandler();
    await handler(await buildCommandContext(args, true));
  } finally {
    disposeCommandSignal?.();
  }
}
