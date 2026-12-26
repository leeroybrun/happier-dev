import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { networkInterfaces, tmpdir } from 'node:os';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import type { SessionPermissionMode } from '@happier-dev/protocol/sessions/metadata/sessionPermissionModes';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import {
  PROJECT_ACCOUNT_ROWS_ROUTE_V1,
  ProjectAccountRowReadRequestV1Schema,
  ProjectAccountRowReadResponseV1Schema,
  type ProjectAccountRowKeyV1,
} from '@happier-dev/protocol/projects/projectAccountRowsV1';
import type { completeTerminalConnectForTest } from '@happier-tests/ui-terminal-enrollment';
import { resolveCliAccountScopedPredecessorMaterial } from '../../../../../apps/cli/src/auth/accountScopedCryptoMaterial';
import { readAccountIdFromToken } from '../../../../../apps/cli/src/cloud/decodeJwtPayload';
import { decodeStoredCredentials, type StoredCredentials } from '../../../../../apps/cli/src/persistence';
import { createCliActionExecutorFromCredentials } from '../../../../../apps/cli/src/session/actions/createCliActionExecutorFromCredentials';
import { observeSessionSocketEvents } from '../../../../../apps/cli/src/session/transport/socket/sessionSocketAgentState';
import { collectReviewedApproval } from '../sessionMcpAgent';
import { acquireRequesterAccountEncryptionCurrentness, sameRequesterAccountEncryptionCurrentness } from '../../../../../apps/cli/src/api/client/accountEncryptionCurrentnessObservation';
import { runWithServerHttpBaseUrl } from '../../../../../apps/cli/src/api/client/serverHttpBaseUrl';
import { bootstrapAccountSettingsContext } from '../../../../../apps/cli/src/settings/accountSettings/bootstrapAccountSettingsContext';
import { createRequesterAccountSettingsPublication } from '../../../../../apps/cli/src/settings/accountSettings/requesterAccountSettingsPublication';
import { createRequesterApprovalProfilePublication } from '../../../../../apps/cli/src/settings/profiles/hydrateProfileCatalog';
import { createInvocationSavedSecretOperationContextV1 } from '../../../../../apps/cli/src/settings/secrets/savedSecretOperationContext';
import { createSnapshotActionSettingsProvider } from '../../../../../apps/cli/src/settings/actionsSettingsProvider';
import { createPqEnrolledTestAccount, createTestAccountRecoveryAuth, createTestAuth, createTestTerminalAuth } from '../auth';
import { buildTestAccountCliAuthCredentials, seedCliAuthForTestAccount } from '../cliAuth';
import { fetchJson } from '../http';
import { runCliJson } from '../uiE2e/cliJson';
import type { EnvOverrides } from '../env';
import { startHttpRequestRecordingProxy, type HttpRequestRecordingProxy, type RecordedHttpProxyRequest } from '../httpRequestRecordingProxy';
import { startServerLight, type TestDbProvider } from '../process/serverLight';
import { claimTestHomeOwner } from '../homeOwner';
import { readDecryptedSessionMetadataV2 } from '../sessionHandoffMetadata';
import { replaceTestDaemonWithoutStoppingSessions, startTestDaemon, type StartedDaemon } from './daemon';
import { resolveCliHomeStoragePaths } from '../../../../../apps/cli/src/configuration/homeStoragePaths';
import { type CliTestLaunchSpec } from '../process/cliLaunchSpec';
import { withWorkspaceSourceRuntime } from '../process/tsxImportHook';
import type { TestAccountCliAuthCredentials } from '../cliAuth';
import { reserveAvailablePort } from '../network/reserveAvailablePort';
import { waitFor } from '../timing';
import { createEphemeralTlsServerFixture } from '../tls/ephemeralTlsServerFixture.mjs';
import { enrollProjectDaemonHome, loadTerminalEnrollmentApprover, readEnrolledProjectDaemonHome } from './projectDaemonEnrollment';

export { enrollProjectDaemonHome, readProjectDaemonHomeProfile } from './projectDaemonEnrollment';

type ExecuteProjectPersonAction = (actionId: ActionId, input: unknown,
  context?: Partial<ActionExecutorContext>) => Promise<ActionExecuteResult>;

/** Project journeys compose the existing authenticated daemon harness. Account
 * and terminal credentials come from their committed auth/cliAuth owners;
 * every consent is made separately by the person through the real UI client. */
export async function startProjectDaemonFixture(params: Readonly<{
  testDir: string;
  /**
   * How a Machine gets its sign-in when pairing is outside the journey.
   * `existing-terminal`: a ready-made one, only for Accounts without encryption or from before post-quantum enrollment.
   * An encrypted Account's Machine is paired instead, with a line in the log: only pairing confirms its key, and without
   * that the Home refuses to start a Session there (`session-content-root-upgrade-pending`).
   * `unconfirmed-terminal`: a ready-made one for every Account, for a journey about that refusal or without a Session start.
   */
  daemonAuthentication?: 'existing-terminal' | 'unconfirmed-terminal';
  completeTerminalConnect?: typeof completeTerminalConnectForTest;
  /** Real TLS ingress; a guest network may name its actual controller-side interface. */
  guestReachableHome?: boolean | Readonly<{ host: string }>;
  serverEnv?: EnvOverrides;
  dbProvider?: TestDbProvider;
  serverPreloadModules?: readonly string[];
  requestObservation?: Omit<Parameters<typeof startHttpRequestRecordingProxy>[0], 'targetBaseUrl'>;
  daemonEnv?: EnvOverrides;
  /** Core Action journeys can omit AppShell while retaining the signed-in Account lifecycle. */
  personActionSurface?: 'coreAction';
  /** Vitest suites can collect the real Action client with their other runtime dependencies. */
  personActionClient?: Pick<typeof import('@happier-tests/ui-action-client'),
    'connectUiPersonActionClient' | 'connectUiSignedInActionClient'>;
  observeActionRequests?: boolean;
  advertiseRequestObservationEndpoint?: boolean;
  beforeHttpRequest?: (request: RecordedHttpProxyRequest) => void | Promise<void>;
}>) {
  const sourceOptions = withWorkspaceSourceRuntime(process.env).NODE_OPTIONS;
  const serverSourceOptions = [sourceOptions, ...(params.serverPreloadModules ?? []).flatMap(module => ['--import', module])].join(' ');
  const port = await reserveAvailablePort();
  const homeTarget = `http://127.0.0.1:${port}`;
  const requestObservation = { onRequestStart: params.beforeHttpRequest, ...params.requestObservation };
  let ingress: HttpRequestRecordingProxy | undefined;
  let requestProxy: HttpRequestRecordingProxy | undefined;
  let tls: Awaited<ReturnType<typeof createEphemeralTlsServerFixture>> | undefined;
  let previousCertificates: string[] | undefined;
  if (params.guestReachableHome) {
    const host = typeof params.guestReachableHome === 'object' ? params.guestReachableHome.host
      : Object.values(networkInterfaces()).flat().find(address => address?.family === 'IPv4' && !address.internal)?.address;
    if (!host) throw new Error('Guest Home fixture requires a non-loopback IPv4 interface');
    tls = await createEphemeralTlsServerFixture({ additionalIpAddresses: [host] });
    try {
      ingress = await startHttpRequestRecordingProxy({ ...params.requestObservation,
        targetBaseUrl: homeTarget, listenHost: host,
        tls: { key: await readFile(tls.privateKeyPath), cert: await readFile(tls.leafCertificatePath) } });
      // The signed-in Node UI client follows the same published TLS descriptor.
      previousCertificates = getCACertificates('default');
      setDefaultCACertificates([...previousCertificates, await readFile(tls.caCertificatePath, 'utf8')]);
    } catch (error) { await tls.cleanup(); throw error; }
  }
  if (params.advertiseRequestObservationEndpoint && !ingress) {
    requestProxy = await startHttpRequestRecordingProxy({ ...requestObservation, targetBaseUrl: homeTarget });
  }
  const enrollmentEnv = tls ? { NODE_EXTRA_CA_CERTS: tls.caCertificatePath } : {};
  const serverEnv = { NODE_OPTIONS: serverSourceOptions, HAPPIER_E2E_PROVIDER_USE_SERVER_SOURCE_ENTRYPOINT: '1',
    HAPPIER_E2E_PROVIDER_SKIP_SERVER_SHARED_DEPS_BUILD: '1',
    // Real CLI enrollment retains the authenticated descriptor published for this ingress.
    HAPPIER_PUBLIC_SERVER_URL: ingress?.baseUrl ?? requestProxy?.baseUrl ?? homeTarget, ...params.serverEnv };
  // Transform the real UI approver while Home is being prepared. Enrollment
  // still waits for it before asking the CLI for an expiring pairing link.
  let terminalApprover: ReturnType<typeof loadTerminalEnrollmentApprover> | undefined;
  const loadApprover = () => terminalApprover ??= params.completeTerminalConnect
    ? Promise.resolve(params.completeTerminalConnect) : loadTerminalEnrollmentApprover();
  if (!params.daemonAuthentication) void loadApprover().catch(() => {}); // Enrollment reports the rejection if needed.
  // Transform the real Action receiver alongside Home setup, before a person
  // starts an Action. Loading it does not sign in or select an Account.
  const loadPersonActions = async () => params.personActionClient ?? await import('@happier-tests/ui-action-client');
  const personActions = params.personActionSurface === 'coreAction' ? loadPersonActions() : undefined;
  void personActions?.catch(() => {}); // The person client reports the rejection.
  const server = await startServerLight({ testDir: join(params.testDir, 'server'), port,
    dbProvider: params.dbProvider ?? 'postgres', extraEnv: serverEnv }).catch(async error => {
      try { await (ingress ?? requestProxy)?.stop(); } finally {
        if (previousCertificates) setDefaultCACertificates(previousCertificates);
        await tls?.cleanup();
      }
      throw error;
    });
  const daemons: StartedDaemon[] = [];
  const temporaryWorkspaceDirs: string[] = [];
  const accountObservers: ReturnType<typeof observeSessionSocketEvents>[] = [];
  const enrolledMachines = new Map<string, Readonly<{
    homeDir: string;
    cliServerId: string;
    target: Readonly<{ serverId: string; machineId: string }>;
  }>>();
  try {
    if (!requestProxy && (params.observeActionRequests || params.beforeHttpRequest || params.requestObservation)) {
      requestProxy = await startHttpRequestRecordingProxy({ ...requestObservation, targetBaseUrl: server.baseUrl });
    }
    const actionServerApiUrl = requestProxy?.baseUrl ?? server.baseUrl;
    // The observer carries bytes for this Home; the device profile keeps its canonical address.
    const personActionConnection = { serverUrl: actionServerApiUrl, addressAnchorUrl: server.baseUrl };
    const features = await fetchJson<unknown>(`${server.baseUrl}/v1/features`);
    const advertisedServerId = FeaturesResponseSchema.parse(features.data).capabilities.serverIdentity.serverIdentityId;
    if (!advertisedServerId) throw new Error('Fixture Home identity unavailable');
    const serverId = advertisedServerId;
    async function createPlainAccount() {
      const auth = await createTestAccountRecoveryAuth(server.baseUrl, await createTestAuth(server.baseUrl));
      // The Home decides the mode of a new Account; an existing one switches only through a client migration.
      const current = await fetchJson<{ mode?: string }>(`${server.baseUrl}/v1/account/encryption`, {
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (current.data?.mode !== 'plain') {
        throw new Error(`A plain Project Account needs a Home whose new Accounts are plain (got ${current.status} ${current.data?.mode ?? ''})`);
      }
      return { auth, terminal: await createTestTerminalAuth(server.baseUrl, auth) };
    }
    async function createPredecessorAccount() {
      const auth = await createTestAccountRecoveryAuth(server.baseUrl, await createTestAuth(server.baseUrl));
      return { auth, terminal: await createTestTerminalAuth(server.baseUrl, auth) };
    }
    async function createAccount(name: string, options: Readonly<{
      /** A plain Account holds no Account encryption material on any of its devices. */
      encryptionMode?: 'plain';
      /** An Account from before post-quantum enrollment. */
      encryption?: 'predecessor';
    }> = {}) {
      const plain = options.encryptionMode === 'plain';
      const cliAuthMode = plain ? 'tokenOnly' as const : 'dataKey' as const;
      const { auth, terminal } = plain ? await createPlainAccount()
        : options.encryption === 'predecessor' ? await createPredecessorAccount() : await createPqEnrolledTestAccount(server.baseUrl, serverId);
      const decodedCredentials = decodeStoredCredentials(buildTestAccountCliAuthCredentials({ auth: terminal, mode: cliAuthMode }));
      if (!decodedCredentials) throw new Error('Project Account terminal credentials unavailable');
      const credentials = decodedCredentials;
      let live = true;
      const disposals: (() => void | Promise<void>)[] = [];
      const dispose = async () => {
        if (!live) return;
        live = false;
        const errors: unknown[] = [];
        for (const close of disposals.reverse()) {
          try { await close(); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, 'Project Account cleanup failed');
      };
      accountObservers.push({ dispose });
      try {
        const accountId = readAccountIdFromToken(credentials.token);
        if (!accountId) throw new Error('Project Account terminal credential omitted its Account ID');
        // The Automation observer consumes real pushes independently of whichever person UI is currently focused.
        await new Promise<void>((resolve, reject) => {
          const automationObserver = observeSessionSocketEvents({ token: credentials.token,
            serverUrl: actionServerApiUrl, scope: 'user' }, { onConnected: resolve, onError: reject });
          disposals.push(() => automationObserver.dispose());
        });
        const openInvocationContext = async (cliCredentials: StoredCredentials) => {
          const observation = acquireRequesterAccountEncryptionCurrentness({ accountId,
            token: cliCredentials.token, serverBaseUrl: actionServerApiUrl });
          disposals.push(() => observation.dispose());
          const currentness = await observation.readWitness();
          const snapshot = await runWithServerHttpBaseUrl(actionServerApiUrl, () => bootstrapAccountSettingsContext({
            credentials: cliCredentials, mode: 'blocking', publication: 'invocation', allowCacheFallback: false,
            expectedAccountEncryptionMode: currentness.mode, minSettingsVersion: currentness.settingsVersion,
            honorAccountSettingsModeEnv: false,
          }));
          const isCurrent = async (signal?: AbortSignal) => {
            if (!live || signal?.aborted) return false;
            if (observation.isCurrent(currentness)) return true;
            const observed = await observation.read(signal);
            return live && !signal?.aborted && sameRequesterAccountEncryptionCurrentness(observed, currentness);
          };
          const savedSecretOperationContext = runWithServerHttpBaseUrl(actionServerApiUrl,
            () => createInvocationSavedSecretOperationContextV1({ credentials: cliCredentials, snapshot,
              serverHttpBaseUrl: actionServerApiUrl, isCurrent }));
          disposals.push(async () => { savedSecretOperationContext.withdrawCatalog(); await savedSecretOperationContext.isCurrent(); });
          const settingsPublication = createRequesterAccountSettingsPublication({ observation, currentness,
            operationContext: savedSecretOperationContext });
          disposals.push(() => settingsPublication.dispose());
          const approvalProfilesLifetime = new AbortController();
          const approvalProfiles = createRequesterApprovalProfilePublication({ observation,
            operationContext: savedSecretOperationContext, signal: approvalProfilesLifetime.signal });
          disposals.push(() => { approvalProfilesLifetime.abort(); approvalProfiles.dispose(); });
          const actionsSettingsProvider = createSnapshotActionSettingsProvider(() => {
            const current = savedSecretOperationContext.readSnapshot();
            if (!current) throw new Error('Project Account settings lifetime retired');
            return current;
          }, savedSecretOperationContext);
          const ensureSettingsCurrent = async (signal?: AbortSignal) => {
            if (!await settingsPublication.ensureCurrent(signal)) throw new Error('Project Account settings unavailable');
            if (!await approvalProfiles.ensureCurrent(signal)) throw new Error('Project Account approval profiles unavailable');
          };
          const executorOptions = { credentials: cliCredentials, readCredentials: async () => cliCredentials,
            serverId, serverIdentityId: serverId, serverApiUrl: actionServerApiUrl,
            actionsSettingsProvider, savedSecretOperationContext };
          return { isCurrent, ensureSettingsCurrent, executorOptions,
            executor: createCliActionExecutorFromCredentials(executorOptions) };
        };
        const createCliActions = async (cliCredentials: StoredCredentials) => {
          let invocation = await openInvocationContext(cliCredentials);
          // The product admits each request at the Account's present encryption identity. A predecessor
          // Account's write policy changes after this sign-in, so a later call opens a new context.
          const admit = async (signal?: AbortSignal) => {
            if (live && !signal?.aborted && !await invocation.isCurrent(signal)) {
              invocation = await openInvocationContext(cliCredentials);
            }
            const admitted = invocation;
            await admitted.ensureSettingsCurrent(signal);
            return admitted;
          };
          const execute = async (actionId: ActionId, input: unknown, context: Partial<ActionExecutorContext> = {}) => {
            const { executor } = await admit(context.signal);
            return await executor.execute(actionId, input, { surface: 'cli', authority: 'present_user',
              actionCaller: { kind: 'host' }, serverId, serverIdentityId: serverId,
              actionRequestId: randomUUID(), ...context });
          };
          /** Retain the real CLI waiter while a person answers its Inbox Ask. */
          async function executeWithApproval(actionId: ActionId, input: unknown,
            onApprovalRequested: NonNullable<Parameters<typeof createCliActionExecutorFromCredentials>[0]['onApprovalRequested']>,
            context: Partial<ActionExecutorContext> = {}) {
            const { executorOptions } = await admit(context.signal);
            const lifetime = new AbortController();
            const signal = context.signal ? AbortSignal.any([context.signal, lifetime.signal]) : lifetime.signal;
            const liveExecutor = createCliActionExecutorFromCredentials({ ...executorOptions, onApprovalRequested })
              .bindInvocation(signal, { actionId, signal, surface: 'cli' });
            try {
              return await liveExecutor.execute(actionId, input, { surface: 'cli', authority: 'present_user',
                actionCaller: { kind: 'host' }, serverId, serverIdentityId: serverId,
                actionRequestId: randomUUID(), ...context, signal });
            } finally { lifetime.abort(); }
          }
          return {
            execute,
            executeWithApproval,
            async replayApprovedApprovalRequest(artifactId: string) {
              const { executor } = await admit();
              return await executor.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user' });
            },
            /** The real UI person answers the Ask, and the CLI retains the final result. */
            async executeReviewed(actionId: ActionId, input: unknown, context: Partial<ActionExecutorContext> = {},
              executeAsPerson?: ExecuteProjectPersonAction): Promise<ActionExecuteResult> {
              const approve = (artifactId: string, signal: AbortSignal) => {
                const decide = (executeAction: ExecuteProjectPersonAction) =>
                  executeAction('approval.request.decide', { artifactId, decision: 'approve' }, { signal });
                return executeAsPerson ? decide(executeAsPerson)
                  : account.withPersonActionClient(decide, { surface: 'coreAction' });
              };
              const result = await executeWithApproval(actionId, input, approve, context);
              return await collectReviewedApproval(result, {
                decide: approve,
                execute,
                token: cliCredentials.token,
                serverHttpBaseUrl: actionServerApiUrl,
                context: { signal: context.signal },
              });
            },
          };
        };
        const personSignIn = { ...personActionConnection, accountSecret: auth.accountSigningSeed,
          ...(plain ? { accountEncryptionMode: 'plain' as const } : {}) };
        const cliActionsByToken = new Map<string, Promise<Awaited<ReturnType<typeof createCliActions>>>>();
        const cliActionsFor = (cliCredentials: StoredCredentials) => {
          let actions = cliActionsByToken.get(cliCredentials.token);
          if (!actions) {
            actions = createCliActions(cliCredentials).catch(error => {
              cliActionsByToken.delete(cliCredentials.token);
              throw error;
            });
            cliActionsByToken.set(cliCredentials.token, actions);
          }
          return actions;
        };
        const readSessionCrypto = (sessionId: string, readOptions?: { includeAgentState?: boolean }) => {
          const request = { baseUrl: server.baseUrl, token: auth.token, sessionId, ...readOptions };
          if (plain) return readDecryptedSessionMetadataV2({ ...request, accountEncryptionMode: 'plain' });
          if (options.encryption === 'predecessor') {
            const material = resolveCliAccountScopedPredecessorMaterial(credentials);
            return readDecryptedSessionMetadataV2({ ...request, machineKeys: [auth.accountMachineKey],
              ...(material ? { accountEncryptionMaterials: [material] } : {}) });
          }
          return readDecryptedSessionMetadataV2({ ...request, credentials });
        };
        const account = { name, auth, terminal, credentials,
          ...await createCliActions(credentials),
          uiCredentials: buildTestAccountCliAuthCredentials({ auth, mode: cliAuthMode }), cliAuthMode,
          /** Only post-quantum enrollment switches an Account's sign-in proof. */
          terminalProofSuite: plain || options.encryption === 'predecessor' ? 'ed25519' as const : 'ml-dsa-65' as const,
          /** Use the real terminal sign-in of this Account's selected paired profile. */
          async actionsFromEnrolledCli(machine: Readonly<{ homeDir: string; cliServerId: string;
            target: Readonly<{ serverId: string; machineId: string }> }>) {
            if (machine.target.serverId !== serverId) throw new Error('Enrolled CLI belongs to another Home');
            const { serversDir } = resolveCliHomeStoragePaths(machine.homeDir);
            const credentialFile = join(serversDir, machine.cliServerId, 'access.key');
            const cliCredentials = await readFile(credentialFile, 'utf8')
              .then(value => decodeStoredCredentials(JSON.parse(value))).catch(() => null);
            if (!cliCredentials || readAccountIdFromToken(cliCredentials.token) !== accountId) {
              throw new Error('Enrolled CLI credentials unavailable for this Account');
            }
            return await cliActionsFor(cliCredentials);
          },
          /** A CLI signed in with the Account itself; it reads the Account as it is at first use. */
          async actionsFromAccountCli() {
            const cliCredentials = decodeStoredCredentials(account.uiCredentials);
            if (!cliCredentials) throw new Error('Account CLI credentials unavailable');
            return await cliActionsFor(cliCredentials);
          },
          async readProjectOrganizationRevision(project: Omit<Extract<ProjectAccountRowKeyV1, { kind: 'project-organization' }>, 'kind'>) {
            const key = { kind: 'project-organization' as const, ...project };
            const response = await fetchJson<unknown>(new URL(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`, actionServerApiUrl).href, {
              method: 'POST',
              headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify(ProjectAccountRowReadRequestV1Schema.parse({ key })),
            });
            if (response.status !== 200) throw new Error(`Project organization read refused (${response.status})`);
            const result = ProjectAccountRowReadResponseV1Schema.parse(response.data);
            if (result.status === 'absent') return 'absent' as const;
            if (result.status !== 'present') throw new Error(`Project organization read returned ${result.status}`);
            if (result.row.key.kind !== key.kind || result.row.key.serverId !== key.serverId
              || result.row.key.projectKey !== key.projectKey) throw new Error('Project organization read returned another row');
            return result.row.revision;
          },
          readSessionCrypto,
          async readSessionMetadata(sessionId: string) {
            return (await readSessionCrypto(sessionId)).metadata;
          },
          async executeViaVoiceSpawn(input: unknown) {
            const { connectUiPersonActionClient } = await import('@happier-tests/ui-action-client');
            const ui = await connectUiPersonActionClient(personSignIn);
            try { return await ui.executeVoiceSpawn(input, randomUUID()); }
            finally { await ui.close(); }
          },
          /** `compose` sends as the app's message field does, with the person's own settings. */
          async withPersonActionClient<T>(run: (execute: ExecuteProjectPersonAction,
            compose: Awaited<ReturnType<typeof import('@happier-tests/ui-action-client')['connectUiPersonActionClient']>>['submitSessionMessage'],
            openSession: Awaited<ReturnType<typeof import('@happier-tests/ui-action-client')['connectUiPersonActionClient']>>['openSession']) => Promise<T>,
            options: Readonly<{ presentation?: Readonly<{ action: PluginContributionIdentityV1; machineId: string }>;
              surface?: 'coreAction'; confirmation?: 'presented' | 'direct' }> = {}): Promise<T> {
            const { connectUiPersonActionClient, connectUiSignedInActionClient } = await (personActions ?? loadPersonActions());
            const signIn = personSignIn;
            const { presentation } = options;
            const personUi = (options.surface ?? params.personActionSurface) === 'coreAction' && !presentation
              ? undefined
              : await connectUiPersonActionClient({ ...signIn,
                ...(presentation ? { presentedMachineAction: { action: presentation.action,
                  target: { serverIdentityId: serverId, machineId: presentation.machineId } } } : {}) });
            // Core Actions use the real restored Account connection. The
            // full AppShell case above owns mounting the app's lifecycle.
            const ui = personUi ?? await connectUiSignedInActionClient({ ...signIn, withAccountLifecycle: false });
            try {
              if (presentation && personUi) {
                await waitFor(personUi.isPresentedMachineActionReady,
                  { context: `presented Machine Action ${presentation.action.pluginId}/${presentation.action.localId}` });
              }
              const execute = options.confirmation === 'direct' ? ui.execute
                : options.confirmation === 'presented' ? ui.executePresented : ui.executeConfirmed;
              return await run((actionId, input, context = {}) => execute(actionId, input, {
                ...context, surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
                serverId: ui.serverId, serverIdentityId: serverId,
                ...(options.confirmation === 'direct' ? {} : { actionRequestId: context.actionRequestId ?? randomUUID() }),
              }), ui.submitSessionMessage, ui.openSession);
            } finally { await ui.close(); }
          },
          executeAsPerson(actionId: ActionId, input: unknown, context: Partial<ActionExecutorContext> = {},
            presentation?: Readonly<{ action: PluginContributionIdentityV1; machineId: string }>) {
            return account.withPersonActionClient(executeAction => executeAction(actionId, input, context), { presentation });
          },
          /** Presses a plugin's Action in that plugin's own open page, as its form does. */
          async pressInPluginPage(pageLocalId: string, input: unknown,
            presentation: Readonly<{ action: PluginContributionIdentityV1; machineId: string }>): Promise<unknown> {
            const { connectUiPersonActionClient } = await (personActions ?? loadPersonActions());
            const ui = await connectUiPersonActionClient({ ...personSignIn, presentedMachineAction: { action: presentation.action,
              target: { serverIdentityId: serverId, machineId: presentation.machineId } } });
            try {
              await waitFor(ui.isPresentedMachineActionReady,
                { context: `presented Machine Action ${presentation.action.pluginId}/${presentation.action.localId}` });
              return await ui.pressInOwnPage(pageLocalId, input);
            } finally { await ui.close(); }
          },
        };
        return account;
      } catch (error) {
        try { await dispose(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Project Account setup and cleanup failed'); }
        throw error;
      }
    }
    async function resolveSessionControlExecute(
      account: Awaited<ReturnType<typeof createAccount>>,
      machine: Readonly<{ target: Readonly<{ serverId: string; machineId: string }>; homeDir?: string; cliServerId?: string }>,
    ): Promise<Awaited<ReturnType<typeof createAccount>>['execute']> {
      const enrolled = (machine.homeDir && machine.cliServerId
        ? { homeDir: machine.homeDir, cliServerId: machine.cliServerId, target: machine.target }
        : undefined) ?? enrolledMachines.get(`${readAccountIdFromToken(account.auth.token) ?? ''}:${machine.target.machineId}`);
      if (enrolled && enrolled.target.serverId === serverId) {
        try {
          return (await account.actionsFromEnrolledCli(enrolled)).execute;
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'Enrolled CLI credentials unavailable for this Account') {
            throw error;
          }
        }
      }
      // An Account without an enrolled CLI on this Machine (for example a shared
      // member) drives Session control through its unbound person sign-in rather
      // than an unbound terminal credential.
      return (actionId, input, context) => account.withPersonActionClient(
        execute => execute(actionId, input, context), { surface: 'coreAction' });
    }
    return { server, serverId, sourceOptions, actionServerApiUrl, personActionConnection, requestProxy, createAccount,
      resolveSessionControlExecute,
      // Public fixture CA only; native guests install it through ordinary OS trust.
      guestHomeCaCertificatePath: tls?.caCertificatePath,
      takeRequestObservations() {
        if (!requestProxy) throw new Error('Project Action request observation was not enabled');
        const observations = requestProxy.entries().map(({ method, path, statusCode }) => ({ method, path, statusCode }));
        requestProxy.clear();
        return observations;
      },
      async assertKnownGoodSessionControl(account: Awaited<ReturnType<typeof createAccount>>,
      machine: Readonly<{ target: Readonly<{ serverId: string; machineId: string }>; workspaceDir: string;
        homeDir?: string; cliServerId?: string }>,
      options: Readonly<{
        agentTarget?: AgentExecutionTargetV1;
        permissionMode?: SessionPermissionMode;
        useApprovalProfileDefaults?: boolean;
        surface?: 'person';
      }> = {}) {
      const { agentTarget, permissionMode = 'read-only' } = options;
      const updatedAtMs = Date.now();
      const execute: Awaited<ReturnType<typeof resolveSessionControlExecute>> = options.surface === 'person'
        ? (actionId, input, context) => account.withPersonActionClient(run => run(actionId, input, context), { surface: 'coreAction' })
        : await resolveSessionControlExecute(account, machine);
      const result = await execute('session.spawn_new', {
        executionTarget: machine.target,
        directory: { kind: 'path', path: machine.workspaceDir },
        agentTarget: agentTarget ?? { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        permissionMode,
        ...(options.useApprovalProfileDefaults ? {} : { approvalProfileId: null }),
        configuration: { mode: { value: null, updatedAtMs }, model: { value: null, updatedAtMs, selectionSource: 'explicit' },
          permissionIntent: { value: permissionMode, updatedAtMs }, options: {} },
        connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' },
      });
      if (!result.ok) {
        const failedRequests = requestProxy?.entries().filter(request => request.statusCode !== null && request.statusCode >= 400)
          .map(({ method, path, statusCode }) => ({ method, path: new URL(path, server.baseUrl).pathname, statusCode }));
        throw new Error(`Project fixture Session creation refused (${result.errorCode}); result=${JSON.stringify(result)}; failedHttp=${JSON.stringify(failedRequests ?? [])}`);
      }
      const created = SessionSpawnNewActionResultV1Schema.parse(result.result);
      if (created.type !== 'success') {
        const failedRequests = requestProxy?.entries().filter(request => request.statusCode !== null && request.statusCode >= 400)
          .map(({ method, path, statusCode }) => ({ method, path: new URL(path, server.baseUrl).pathname, statusCode }));
        throw new Error(`F baseline Session did not settle (${JSON.stringify(created)}); failedHttp=${JSON.stringify(failedRequests ?? [])}`);
      }
      const metadata = await account.readSessionMetadata(created.sessionId);
      if (metadata.machineId !== machine.target.machineId) throw new Error('F baseline Session Machine metadata mismatch');
      return { sessionId: created.sessionId, metadata };
    },
      createSessionFromArgv(machine: Readonly<{ homeDir: string; workspaceDir: string }>, args: string[], label: string) {
        return runCliJson({ testDir: params.testDir, cliHomeDir: machine.homeDir,
          serverUrl: actionServerApiUrl, webappUrl: server.baseUrl, label, acceptedExitCodes: [1],
          env: { ...process.env, NODE_OPTIONS: sourceOptions },
          launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true },
          args: ['session', 'create', '--path', machine.workspaceDir, '--terminal-json', '{"mode":"plain"}', '--json', ...args],
        });
      },
      async enrollDaemon(account: Awaited<ReturnType<typeof createAccount>>, options: Readonly<{
        env?: EnvOverrides;
        /** Keep a journey's checkout independent of its retained log directory's SCM ancestry. */
        workspaceDir?: string;
        cliLaunchSpec?: Parameters<typeof startTestDaemon>[0]['cliLaunchSpec'];
        beforeDaemonSpawn?: (homeDir: string) => Promise<void>;
        preserveRuntimeOnRestart?: boolean;
        pairedHome?: Readonly<{ homeDir: string; serverId: string; machineId: string }>;
      }> = {}) {
        const accountDir = join(params.testDir, account.name);
        await mkdir(accountDir, { recursive: true });
        const directory = await mkdtemp(join(accountDir, 'machine-'));
        const homeDir = options.pairedHome?.homeDir ?? join(directory, 'home');
        const workspaceDir = options.workspaceDir ?? await (async () => {
          // Keep the default workspace outside the retained log directory's SCM
          // ancestry so turn-end checkpoints do not snapshot the monorepo checkout.
          const isolatedWorkspaceDir = await mkdtemp(join(tmpdir(), 'happier-project-workspace-'));
          temporaryWorkspaceDirs.push(isolatedWorkspaceDir);
          return isolatedWorkspaceDir;
        })();
        const claudeConfigDir = join(homeDir, '.claude');
        await Promise.all([mkdir(workspaceDir, { recursive: true }), mkdir(claudeConfigDir, { recursive: true })]);
        const enrollment = await (async () => {
          if (options.pairedHome) return readEnrolledProjectDaemonHome({ homeDir, serverId, accountToken: account.auth.token });
          if (params.daemonAuthentication === 'unconfirmed-terminal'
            || (params.daemonAuthentication && account.terminalProofSuite !== 'ml-dsa-65')) {
            const terminal = await createTestTerminalAuth(actionServerApiUrl, account.auth, account.terminalProofSuite);
            return seedCliAuthForTestAccount({ cliHome: homeDir, serverUrl: actionServerApiUrl,
              auth: terminal, mode: account.cliAuthMode, expectedHomeServerIdentityId: serverId });
          }
          if (params.daemonAuthentication) {
            console.warn(`[project fixture] ${account.name} is encrypted, so its computer is paired; "existing-terminal" is only for Accounts without encryption or from before post-quantum enrollment.`);
          }
          return enrollProjectDaemonHome({ homeDir, testDir: directory,
            serverUrl: actionServerApiUrl, serverId, sourceOptions, account, cliLaunchSpec: options.cliLaunchSpec, env: enrollmentEnv,
            completeTerminalConnect: await loadApprover() });
        })();
        const env = {
          ...process.env, ...enrollmentEnv, CI: '1', HAPPIER_HOME_DIR: homeDir, HAPPIER_SERVER_URL: actionServerApiUrl,
          HAPPIER_WEBAPP_URL: server.baseUrl, HAPPIER_VARIANT: 'dev', HAPPIER_DISABLE_CAFFEINATE: '1',
          HAPPIER_CLAUDE_CONFIG_DIR: claudeConfigDir,
          HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1', NODE_OPTIONS: sourceOptions,
          HAPPIER_E2E_PROVIDER_SKIP_CLI_SHARED_DEPS_BUILD: '1', ...params.daemonEnv, ...options.env,
        };
        const daemonOptions = { testDir: directory, happyHomeDir: homeDir, env, requireMachineControlReady: true,
          ...(options.cliLaunchSpec ? { cliLaunchSpec: options.cliLaunchSpec } : {}),
          ...(options.preserveRuntimeOnRestart ? { cleanupDescendantsOnExit: false } : {}),
        };
        const beforeDaemonSpawn = options.beforeDaemonSpawn;
        const launch = () => startTestDaemon({ ...daemonOptions,
          ...(beforeDaemonSpawn ? { __beforeSpawn: () => beforeDaemonSpawn(homeDir) } : {}) });
        let daemon = await launch();
        const enrolledAccountId = readAccountIdFromToken(account.auth.token);
        if (enrolledAccountId) {
          enrolledMachines.set(`${enrolledAccountId}:${enrollment.machineId}`, {
            homeDir, cliServerId: enrollment.serverId, target: { serverId, machineId: enrollment.machineId },
          });
        }
        const daemonIndex = daemons.push(daemon) - 1;
        return { get daemon() { return daemon; }, homeDir, workspaceDir,
          /** What a command typed on this computer runs with. */
          cliEnv: env, cliServerId: enrollment.serverId, target: { serverId, machineId: enrollment.machineId },
          /** With `whileOff` the daemon is killed, not stopped, and starts again once that has settled. */
          async restart(whileOff?: () => Promise<void>) {
            if (options.preserveRuntimeOnRestart || whileOff) {
              daemon = await replaceTestDaemonWithoutStoppingSessions({ ...daemonOptions, originalDaemon: daemon,
                ...(whileOff ? { afterOriginalDaemonExit: whileOff } : {}) });
            } else {
              await daemon.stop();
              daemon = await launch();
            }
            daemons[daemonIndex] = daemon;
          },
        };
      },
      claimHomeOwner(account: Awaited<ReturnType<typeof createAccount>>) {
        const accountId = readAccountIdFromToken(account.credentials.token);
        if (!accountId) throw new Error('Home owner fixture token omitted its Account ID');
        return claimTestHomeOwner({ server, accountId,
          dbProvider: params.dbProvider ?? 'postgres', env: serverEnv });
      },
      stop,
    };
  } catch (error) {
    try { await stop(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Project daemon fixture startup and cleanup failed'); }
    throw error;
  }

  async function stop() {
    const errors: unknown[] = [];
    for (const close of [...accountObservers].reverse().map(observer => () => observer.dispose())
      .concat([...daemons].reverse().map(daemon => () => daemon.stop()))
      .concat([...temporaryWorkspaceDirs].reverse().map(dir => () => rm(dir, { recursive: true, force: true })))
      .concat(async () => { await requestProxy?.stop(); }, () => server.stop(),
        async () => { await ingress?.stop(); }, async () => {
          if (previousCertificates) setDefaultCACertificates(previousCertificates);
          await tls?.cleanup();
        })) {
      try { await close(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Project daemon fixture cleanup failed');
  }
}

export type ProjectDaemonFixture = Awaited<ReturnType<typeof startProjectDaemonFixture>>;
