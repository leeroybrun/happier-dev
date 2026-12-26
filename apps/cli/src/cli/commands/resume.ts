import { listCurrentAccountMachines } from '@/api/machine/resolveCurrentAccountMachineTarget';
import { readActiveMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import chalk from 'chalk';
import { RESUME_USAGE, printResumeHelp } from './resumeHelp';
import { hostname } from 'node:os';
import { errorFrame, fail, neutral, warn } from '@happier-dev/cli-common/output';

import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import { createSessionAttachFile } from '@/daemon/sessionAttachFile';
import { requireCatalogEntry } from '@/agent/catalog/registry';
import type { CatalogAgentId } from '@/agent/catalog/ids';
import { configuration } from '@/configuration';
import { readSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { readRetainedSessionPlacement } from '@/session/creation/retainedSessionPlacement';
import { fetchSessionById, fetchSessionsPage, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import { resolveSessionIdOrPrefix } from '@/session/query/resolveSessionId';
import {
  readSessionRowsPredecessorHistory,
  RETIRED_SESSION_KEY_REASON,
  resolveSessionEncryptionContextFromCredentials,
  tryDecryptSessionOwnerMetadataView,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { withCliReadRecoveryHistory } from '@/api/client/accountKvJsonTransport';
import type { ResourceDataKeyHistory } from '@/api/encryption/resourceDataKey';
import { encodeBase64 } from '@/api/encryption';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { resolveSessionStartAccountSettingsContext } from '@/settings/accountSettings/resolveSessionStartAccountSettingsContext';
import { resolveMergedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import type { ResolvedContributionRegistry } from '@/plugins/projection/registry/types';
import type {
  AccountEncryptionCurrentnessResponse,
  AccountSettings,
  ConnectedServiceBindingsV2,
} from '@happier-dev/protocol';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import { ConnectedServiceBindingsV2IngressSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { SessionTerminalMetadataSchema } from '@happier-dev/protocol/sessions/metadata/terminalMetadata';
import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/acpConfiguredBackendV1';
import { readLegacyConfiguredAcpBackendId } from '@happier-dev/protocol/backends/targets/compat/customAcp';
import { serializeSessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import {
  PersistedProviderResumeBindingError,
  readPersistedProviderResumeState,
} from '@/providers/lifecycle/readPersistedResumeSelection';
import { presentProviderCliRefusal } from '@/providers/lifecycle/presentProviderCliRefusal';
import { describeOwnUnreadableKey } from '@/providers/lifecycle/describeOwnUnreadableKey';
import { canUseInkSelector, runSessionActionSelector } from '@/ui/ink/runSessionActionSelector';
import { buildCliSessionRowModel, runsOnAnotherComputer } from '@/cli/output/session/buildCliSessionRowModel';
import { handleConfiguredAcpCatalogCliCommand } from '@/agent/acp/catalog/configured/handleCatalogCliCommand';
import { buildContinueSelectionModel } from './resumeInteractiveSelection';
import { handleAttachCommand } from './attach';
import { readTerminalAttachmentInfo } from '@/terminal/attachment/terminalAttachmentInfo';
import { probeSessionRunnerPresence } from '@/daemon/sessions/isSessionRunnerActive';
import { getSessionHostBridge } from '@/agent/runtime/bridges/session/SessionHostBridge';
import { isTmuxAvailable } from '@/integrations/tmux';
import { argvBeforeOptionTerminator, hasFlag, readCommandPositionals } from '@/cli/commands/shared/argvFlags';
import { formatCliActionFailureText, normalizeActionExecuteResult } from '@/cli/commands/session/shared/normalizeActionExecuteResult';
import { SESSION_HELP_LINES } from '@/cli/commands/session/shared/sessionCommandUsage';

import type { CommandContext, CommandHandler } from '@/cli/commandRegistry';

type FetchSessionByIdFn = typeof fetchSessionById;
type FetchSessionsPageFn = typeof fetchSessionsPage;

type ReadAccountSettingsFn = (params: { credentials: StoredCredentials }) => Promise<AccountSettings>;
type ResumeContributionRegistry = Pick<ResolvedContributionRegistry, 'agentDefinitionsById'>;
type ResolveResumeContributionRegistryFn = () => Promise<ResumeContributionRegistry | null>;

export type ResumeCommandDeps = Readonly<{
  terminalRuntime?: CommandContext['terminalRuntime'];
  rawArgv?: CommandContext['rawArgv'];
  readCredentialsFn?: () => Promise<StoredCredentials | null>;
  readAccountSettingsFn?: ReadAccountSettingsFn;
  fetchSessionByIdFn?: FetchSessionByIdFn;
  fetchSessionsPageFn?: FetchSessionsPageFn;
  resolveAgentHandlerFn?: (agentId: CatalogAgentId) => Promise<CommandHandler>;
  resolveConfiguredAcpCatalogHandlerFn?: () => Promise<CommandHandler>;
  resolveContributionRegistryFn?: ResolveResumeContributionRegistryFn;
  chdirFn?: (nextDir: string) => void;
  canUseInkSelectorFn?: () => boolean;
  selectContinuableSessionIdFn?: typeof selectContinuableSessionId;
  getAccountEncryptionCurrentnessFn?: () => Promise<AccountEncryptionCurrentnessResponse>;
  attachDeps?: Parameters<typeof handleAttachCommand>[1];
}>;

type ResumableSessionSelection =
  | { type: 'selected'; sessionId: string }
  | { type: 'cancelled' }
  | { type: 'none'; footerHint?: string | null };

async function resolveAgentHandler(agentId: CatalogAgentId): Promise<CommandHandler> {
  const entry = requireCatalogEntry(agentId);
  if (!entry?.getCliCommandHandler) {
    throw new Error(`Agent '${agentId}' has no CLI command handler registered`);
  }
  return await entry.getCliCommandHandler();
}

async function defaultReadAccountSettings(params: { credentials: StoredCredentials }): Promise<AccountSettings> {
  const snapshot = await bootstrapAccountSettingsContext({
    credentials: params.credentials,
    mode: 'fast',
  });
  const context = await resolveSessionStartAccountSettingsContext({
    startedBy: 'terminal',
    snapshot,
  });
  return context.settings;
}

async function defaultResolveResumeContributionRegistry(): Promise<ResumeContributionRegistry | null> {
  return await resolveMergedContributionRegistry({ happyHomeDir: configuration.happyHomeDir });
}

function resolveConfiguredAcpBackendIdFromMetadata(metadata: Record<string, unknown> | null): string | null {
  if (!metadata) return null;
  const configured = readAcpConfiguredBackendV1FromMetadata(metadata)?.backendId;
  if (configured && configured.trim().length > 0) {
    return configured.trim();
  }
  return readLegacyConfiguredAcpBackendId(metadata.flavor);
}

function readConnectedServicesFromMetadata(metadata: Record<string, unknown> | null): ConnectedServiceBindingsV2 | null {
  if (!metadata) return null;
  const parsed = ConnectedServiceBindingsV2IngressSchema.safeParse(metadata.connectedServices);
  return parsed.success ? parsed.data : null;
}

async function selectContinuableSessionId(params: Readonly<{
  credentials: StoredCredentials;
  accountSettings: AccountSettings;
  fetchSessionsPageFn: FetchSessionsPageFn;
  contributionRegistry: ResumeContributionRegistry | null;
  accountEncryptionMode: AccountEncryptionCurrentnessResponse['mode'];
  /** The command's recovery-history lease; read only when a listed row current custody cannot open needs it. */
  history?: ResourceDataKeyHistory;
}>): Promise<ResumableSessionSelection> {
  const model = await buildContinueSelectionModel({
    ...params,
    currentMachineId: await readActiveMachineId(),
    currentMachineHost: hostname(),
    readTerminalAttachmentInfoFn: readTerminalAttachmentInfo,
    isTmuxAvailableFn: isTmuxAvailable,
  });
  if (model.rows.length === 0) return { type: 'none', footerHint: model.footerHint };

  const selection = await runSessionActionSelector({
    title: 'Continue a session',
    actionVerb: 'continue',
    rows: model.rows,
    footerHint: model.footerHint,
    onProbe: model.probeSessionIdFn,
  });
  return selection.type === 'selected' ? selection : { type: 'cancelled' };
}

export async function handleResumeCommand(
  argv: string[],
  deps?: ResumeCommandDeps,
): Promise<void> {
  const hasHelpFlag = argv.some((arg) => {
    const trimmed = typeof arg === 'string' ? arg.trim() : '';
    return trimmed === '--help' || trimmed === '-h';
  });
  if (hasHelpFlag) {
    printResumeHelp();
    return;
  }

  const background = hasFlag(argvBeforeOptionTerminator(argv), '--background');
  const positionals = background ? readCommandPositionals(argv) : argv;
  const rawInput = positionals[0]?.trim() ?? '';
  if (background && (!rawInput || positionals.length !== 1)) {
    throw new Error('Use --background with exactly one session ID or unambiguous prefix.');
  }

  const readCredentialsFn = deps?.readCredentialsFn ?? readStoredCredentials;
  const readAccountSettingsFn = deps?.readAccountSettingsFn ?? defaultReadAccountSettings;
  const fetchSessionByIdFn = deps?.fetchSessionByIdFn ?? fetchSessionById;
  const fetchSessionsPageFn = deps?.fetchSessionsPageFn ?? fetchSessionsPage;
  const resolveAgentHandlerFn = deps?.resolveAgentHandlerFn ?? resolveAgentHandler;
  const resolveConfiguredAcpCatalogHandlerFn = deps?.resolveConfiguredAcpCatalogHandlerFn ?? (async () => handleConfiguredAcpCatalogCliCommand);
  const resolveContributionRegistryFn = deps?.resolveContributionRegistryFn ?? defaultResolveResumeContributionRegistry;
  const chdirFn = deps?.chdirFn ?? ((nextDir: string) => process.chdir(nextDir));
  const canUseInkSelectorFn = deps?.canUseInkSelectorFn ?? canUseInkSelector;
  const selectContinuableSessionIdFn = deps?.selectContinuableSessionIdFn ?? selectContinuableSessionId;
  const credentials = await readCredentialsFn();
  if (!credentials) {
    console.error(warn('Not authenticated with Happier'));
    console.error(chalk.gray('  Please run "happier auth login" first'));
    process.exit(1);
  }
  const getAccountEncryptionCurrentnessFn = deps?.getAccountEncryptionCurrentnessFn
    ?? (async () => await fetchAccountEncryptionCurrentness({ credentials: credentials, token: credentials.token }));

  const isInteractive = rawInput.length === 0;

  const [accountSettings, contributionRegistry, accountEncryptionCurrentness] = await Promise.all([
    readAccountSettingsFn({ credentials }),
    resolveContributionRegistryFn(),
    getAccountEncryptionCurrentnessFn(),
  ]);

  const accountEncryptionMode = accountEncryptionCurrentness.mode;
  // One lazy recovery-history lease covers choosing and reading the target: nothing is read for Sessions current custody
  // opens, at most one read for one written before a recovery-key replacement. It ends before attach or the Agent runs.
  const plan = await withCliReadRecoveryHistory({ credentials, admittedCurrentness: accountEncryptionCurrentness }, async (history) => {
    let sessionIdOrPrefix = rawInput;
    if (isInteractive) {
      if (!canUseInkSelectorFn()) {
        console.error(chalk.red('Error:'), 'Interactive session selection is not available (raw TTY mode not supported).');
        console.log('');
        console.log('Hint: run `happier session list` and then `happier resume <session-id>`.');
        process.exit(1);
      }

      const selected = await selectContinuableSessionIdFn({
        credentials,
        accountSettings,
        fetchSessionsPageFn,
        contributionRegistry,
        accountEncryptionMode,
        history,
      });
      if (selected.type === 'cancelled') {
        console.log(chalk.blue('Continue cancelled'));
        return null;
      }
      if (selected.type === 'none') {
        console.log('No sessions available to continue from here.');
        if (selected.footerHint) {
          console.log(`Hint: ${selected.footerHint}`);
        }
        return null;
      }
      sessionIdOrPrefix = selected.sessionId;
    }

    if (!sessionIdOrPrefix) {
      console.error(fail('Missing session ID.'));
      console.log('');
      console.log(RESUME_USAGE);
      process.exit(1);
    }

    let fetched = await fetchSessionByIdFn({ reason: 'session-control', token: credentials.token, sessionId: sessionIdOrPrefix });
    if (!fetched) {
      const resolved = await resolveSessionIdOrPrefix({
        reason: 'session-control',
        credentials,
        idOrPrefix: sessionIdOrPrefix,
      });
      if (!resolved.ok) {
        if (resolved.code === 'session_id_ambiguous') {
          throw new Error(`Session id is ambiguous (${resolved.candidates?.join(', ') ?? 'multiple matches'})`);
        }
        if (resolved.code === 'session_lookup_timeout') {
          throw new Error('Session lookup timed out; try again');
        }
        throw new Error('Session not found');
      }
      fetched = await fetchSessionByIdFn({ reason: 'session-control', token: credentials.token, sessionId: resolved.sessionId });
    }
    if (!fetched) throw new Error(`Session not found: ${sessionIdOrPrefix}`);
    const rawSession = fetched;

    // The owner view is opened once; a Session written before a recovery-key replacement reads the history for it.
    const read = { credentials, rawSession, accountEncryptionMode };
    let sessionMetadata = tryDecryptSessionOwnerMetadataView(read);
    const predecessorHistory = sessionMetadata ? undefined
      : await readSessionRowsPredecessorHistory({ ...read, rows: [rawSession], history });
    if (predecessorHistory) sessionMetadata = tryDecryptSessionOwnerMetadataView({ ...read, predecessorHistory });
    const rowModel = buildCliSessionRowModel({
      ...read,
      accountSettings,
      contributionRegistry,
      ...(predecessorHistory ? { predecessorHistory } : {}),
    });
    const retiredKey = !rowModel.vendorResume.eligible && rowModel.vendorResume.reasonCode === 'session_key_retired';
    if (background) {
      if (retiredKey) throw new Error(RETIRED_SESSION_KEY_REASON);
      return { kind: 'background' as const, rawSession, rowModel };
    }

    const savedTerminal = SessionTerminalMetadataSchema.safeParse(sessionMetadata?.terminal);
    const inheritedTerminal = deps?.terminalRuntime;
    const inheritedHerdrMatchesSavedPane = inheritedTerminal?.mode === 'herdr'
      && savedTerminal.success && savedTerminal.data.mode === 'herdr'
      && Boolean(savedTerminal.data.herdr?.paneId?.trim())
      && inheritedTerminal.herdrPaneId === savedTerminal.data.herdr?.paneId
      && inheritedTerminal.herdrSocketPath === savedTerminal.data.herdr?.socketPath
      && inheritedTerminal.herdrSessionName === savedTerminal.data.herdr?.sessionName;
    // A restored pane is placement intent, not Session identity. Only positive
    // runner absence allows normal same-Session resume past stale relay activity.
    const resumeInInheritedHerdrPane = inheritedHerdrMatchesSavedPane
      && (await probeSessionRunnerPresence({ sessionId: rawSession.id, trackedSessions: [] })).state === 'runner_absent';
    const currentMachine = { currentMachineId: await (deps?.attachDeps?.readActiveMachineIdFn ?? readActiveMachineId)(), currentMachineHost: hostname() };
    let openRestorationCandidate = false;
    if (!retiredKey && rowModel.active !== true && !resumeInInheritedHerdrPane) {
      const eligibility = await getSessionHostBridge().evaluateAttachEligibility({
        credentials, rawSession, accountEncryptionMode,
        ...currentMachine,
        localAttachmentInfo: await (deps?.attachDeps?.readTerminalAttachmentInfoFn ?? readTerminalAttachmentInfo)({
          happyHomeDir: configuration.happyHomeDir, sessionId: rawSession.id,
        }),
        insideTmux: Boolean(process.env.TMUX),
        currentTmuxSocketPath: typeof process.env.TMUX === 'string' ? process.env.TMUX.split(',')[0]?.trim() || null : null,
        ownerMetadataView: sessionMetadata,
      });
      openRestorationCandidate = eligibility.eligible && eligibility.attachStrategy === 'terminal_host';
    }
    if ((rowModel.active === true || openRestorationCandidate) && !resumeInInheritedHerdrPane) {
      return { kind: 'attach' as const, rawSession, metadata: sessionMetadata };
    }

    if (retiredKey) throw new Error(RETIRED_SESSION_KEY_REASON);

    // The Agent of a Session in a managed target runs there, never in this terminal.
    const recipe = readSessionCreationCorrespondence(sessionMetadata)?.recipe;
    if (recipe && readRetainedSessionPlacement(recipe, rowModel.path ?? '')) return { kind: 'background' as const, rawSession, rowModel };
    // Nor does one that runs on another computer, the person's own or somebody else's.
    if (runsOnAnotherComputer(rowModel, currentMachine)) return { kind: 'background' as const, rawSession, rowModel };

    const directory = rowModel.path;
    if (!directory) {
      if (!sessionMetadata) {
        throw new Error('Failed to decrypt session metadata. Reconnect your terminal and try again.');
      }
      throw new Error('Session metadata is missing a working directory path.');
    }

    const metadataRecord = sessionMetadata && typeof sessionMetadata === 'object' && !Array.isArray(sessionMetadata)
      ? (sessionMetadata as Record<string, unknown>)
      : null;
    const providerResume = readPersistedProviderResumeState(metadataRecord);
    const configuredAcpBackendId = resolveConfiguredAcpBackendIdFromMetadata(metadataRecord);

    const inferredAgentId = rowModel.agentId;
    if (typeof inferredAgentId !== 'string') {
      throw new Error(`Unknown agentId: ${String(inferredAgentId)}`);
    }

    const vendorResume = rowModel.vendorResume;
    if (!vendorResume.eligible) {
      throw new Error(`Session is not vendor-resumable (${vendorResume.reasonCode}).`);
    }

    return { kind: 'launch' as const, rawSession, metadataRecord, providerResume, configuredAcpBackendId, directory,
      inferredAgentId, vendorResumeId: vendorResume.vendorResumeId, encryptionMode: rowModel.encryptionMode };
  });
  if (!plan) return;
  const { rawSession } = plan;

  // The person's own Resume takes an archived Session back out first, by the same Action as the app's Unarchive.
  if (rawSession.archivedAt != null && !await runSessionAction(credentials, 'session.unarchive', { sessionId: rawSession.id })) return;

  if (plan.kind === 'background') {
    // The Session's own Machine reopens it, also when it belongs to someone else: the Action carries this person's authority there.
    if (!await runSessionAction(credentials, 'session.open', { sessionId: rawSession.id, intent: 'resume' })) return;
    const url = new URL(`/session/${encodeURIComponent(rawSession.id)}`, configuration.webappUrl);
    console.log(`Started again on ${await readSessionComputerName(credentials, plan.rowModel)}. This terminal does not show it.`);
    console.log(`  Look at it: ${url}`);
    console.log(`  Write to it: happier session send ${rawSession.id} "<message>"`);
    return;
  }

  if (plan.kind === 'attach') {
    await handleAttachCommand([rawSession.id], {
      ...deps?.attachDeps,
      terminalRuntime: deps?.terminalRuntime,
      readCredentialsFn: async () => credentials,
      fetchSessionByIdFn: async () => rawSession,
      getAccountEncryptionCurrentnessFn: async () => accountEncryptionCurrentness,
      // Attach consumes the owner view this command's lease opened instead of reading history again.
      tryDecryptSessionOwnerMetadataViewFn: () => plan.metadata,
    });
    return;
  }

  const { directory, inferredAgentId, vendorResumeId, metadataRecord, configuredAcpBackendId } = plan;
  const {
    selection: providerResumeSelection,
    binding: persistedProviderBinding,
  } = plan.providerResume;
  const attach = await createSessionAttachFile({
    happySessionId: rawSession.id,
    payload: plan.encryptionMode === 'plain'
      ? { v: 2, encryptionMode: 'plain' }
      : (() => {
        // The Agent writes with this key, so only current custody may open it.
        const ctx = resolveSessionEncryptionContextFromCredentials(credentials, rawSession);
        if (!ctx) {
          throw new Error('Session encryption material is unavailable.');
        }
        return {
          v: 2 as const,
          encryptionMode: 'e2ee' as const,
          encryptionKeyBase64: encodeBase64(ctx.encryptionKey, 'base64'),
          encryptionVariant: ctx.encryptionVariant,
        };
      })(),
  });

  try {
    // Backend launchers prefer explicit directory intent over the original terminal's cwd hints.
    const directoryArg = `--cd=${directory}`;
    chdirFn(directory);

    if (configuredAcpBackendId) {
      const handler = await resolveConfiguredAcpCatalogHandlerFn();
      const context: CommandContext = {
        args: [
          'acp-catalog',
          '--backend',
          configuredAcpBackendId,
          '--existing-session',
          rawSession.id,
          '--resume',
          vendorResumeId,
          directoryArg,
          '--started-by',
          'terminal',
          ...(providerResumeSelection
            ? ['--model-selection-v1', serializeSessionModelSelection(providerResumeSelection)]
            : []),
        ],
        rawArgv: deps?.rawArgv ?? ['happier', 'resume', rawSession.id],
        terminalRuntime: deps?.terminalRuntime ?? null,
        directSessionLaunch: {
          providerBinding: persistedProviderBinding,
          connectedServices: readConnectedServicesFromMetadata(metadataRecord),
          sessionAttachFilePath: attach.filePath,
        },
      };
      await handler(context);
    } else {
      let agentId: CatalogAgentId;
      try {
        requireCatalogEntry(inferredAgentId as CatalogAgentId);
        agentId = inferredAgentId as CatalogAgentId;
      } catch {
        throw new Error(`Unknown agentId: ${String(inferredAgentId)}`);
      }

      const handler = await resolveAgentHandlerFn(agentId);
      const context: CommandContext = {
        args: [
          agentId,
          '--existing-session', rawSession.id,
          '--resume', vendorResumeId,
          directoryArg,
          '--started-by', 'terminal',
          ...(providerResumeSelection
            ? ['--model-selection-v1', serializeSessionModelSelection(providerResumeSelection)]
            : []),
        ],
        rawArgv: deps?.rawArgv ?? ['happier', 'resume', rawSession.id],
        terminalRuntime: deps?.terminalRuntime ?? null,
        directSessionLaunch: {
          providerBinding: persistedProviderBinding,
          connectedServices: readConnectedServicesFromMetadata(metadataRecord),
          sessionAttachFilePath: attach.filePath,
        },
      };
      await handler(context);
    }
  } finally {
    await attach.cleanup().catch(() => {});
  }
}

/** False when the Action waits for this person's approval, which it has then said. */
/** The name its owner gave it, else its host name. The Session has started by now, so an unreadable name never fails the command. */
async function readSessionComputerName(credentials: StoredCredentials, row: Readonly<{ machineId: string | null; host: string | null }>): Promise<string> {
  const { machineId } = row;
  const [machine] = machineId === null ? []
    : await listCurrentAccountMachines({ credentials, token: credentials.token, machineIds: [machineId] }).catch(() => []);
  return (machine && machine.label !== machineId ? machine.label : row.host) ?? 'its computer';
}

async function runSessionAction(
  credentials: StoredCredentials,
  actionId: 'session.open' | 'session.unarchive',
  input: Readonly<{ sessionId: string; intent?: 'resume' }>,
): Promise<boolean> {
  const [{ createCliActionExecutorFromCredentials }, { createCliActionApprovalPresenter }, { tryHandleApprovalRequestCreated }] = await Promise.all([
    import('@/session/actions/createCliActionExecutorFromCredentials'),
    import('@/cli/actions/createCliActionApprovalPresenter'),
    import('@/cli/commands/session/shared/tryHandleApprovalRequestCreated'),
  ]);
  const result = normalizeActionExecuteResult(await createCliActionExecutorFromCredentials({
    credentials,
    externalActionClient: true,
    onApprovalRequested: createCliActionApprovalPresenter({
      actionId, json: false, envelopeKind: 'resume', credentialToken: credentials.token, getInput: () => input,
    }),
  }).execute(actionId, input, { surface: 'cli', defaultSessionId: null }));
  if (!result.ok) throw new Error(formatCliActionFailureText(result.errorMessage ?? result.errorCode, result, { actionId }));
  return !await tryHandleApprovalRequestCreated({ envelopeKind: 'resume', json: false, result: result.data });
}

export async function handleResumeCliCommand(
  context: CommandContext,
  deps?: ResumeCommandDeps,
): Promise<void> {
  try {
    await handleResumeCommand(context.args.slice(1), {
      ...deps,
      terminalRuntime: context.terminalRuntime,
      rawArgv: context.rawArgv,
    });
  } catch (error) {
    if (error instanceof PersistedProviderResumeBindingError) {
      console.error(errorFrame("Couldn't resume the session", presentProviderCliRefusal(error.providerError, describeOwnUnreadableKey(error.providerError))));
    } else {
      console.error(fail(error instanceof Error ? error.message : 'Unknown error'));
    }
    if (process.env.DEBUG) {
      console.error(error);
    }
    process.exit(1);
  }
}
