import { randomUUID } from 'node:crypto';
import { createAccountHealthCheckSourceReaderV1, createAccountHealthCheckSourceSnapshotReaderV1,
  createAccountSavedCheckPresenceReaderV1, createAccountSavedEnvironmentHealthCheckDefinitionsReaderV1,
  createAccountWorkflowTriggerActions } from '@happier-dev/protocol/actions/executor/workflowTriggerAccountHost';
import type { ActionExecutorDeps, WorkflowTriggerActionsDependencies } from '@happier-dev/protocol';
import { listWorkflowRunTeamIdsV1 } from '@happier-dev/protocol/workflows/workflowRunVisibilityV1';
import { resolveHostStampedAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';

import { createAutomationDefinition, deleteAutomationDefinition, getAutomationDefinition,
  listAutomationDefinitionDetails, listAutomationDefinitions, readAutomationTriggerEventDeclarations, reconcileAutomationDefinition, runAutomationNowReceipt } from '@/api/automations';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import { readAccountEncryptionCurrentnessForRead } from '@/api/client/accountEncryptionCurrentnessObservation';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { getRandomBytes } from '@/api/encryption';
import type { StoredCredentials } from '@/persistence';
import { isAvailableE2eeAutomationAccountEncryptionV1, resolveAutomationWorkerAccountEncryption } from '@/plugins/runtime/automations/automationAccountCurrentness';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { ConnectedServiceCredentialHttpClient } from '@/api/client/connectedServiceCredentialApi';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { resolveAutomationTemplateRetainedSession } from '@/daemon/automation/automationRetainedSession';
import { readManagedMachine } from '@/machines/managed/readManagedMachine';
import { readPublishedMachineRowWithLegacyOwnerProof } from '@/api/machine/readPublishedMachineRow';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { hasStoredSessionCredentialProvenance } from '@/persistence';
import { prepareRequesterCredentials } from '@/api/accountSignInForOtherComputer';
import { isOwnServedSession } from '@/api/session/refreshOwnSessionDataKey';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { sealKeptWorkflowStartV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { WorkflowRunRecipientCensusResponseV1Schema } from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { prepareInstalledRequestSealerV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { loadMachineRowRecipientV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { readOpenedMachineExecutorKeyPin } from '@/api/externalActionExecutionAuthorization';

type CliTriggerRequesterCustodyOptions = Readonly<{
  serverId: string;
  serverIdentityId?: string;
  isCredentialCurrent?: () => boolean | Promise<boolean>;
  /** Who may read a Run this Account starts, for the start an encrypted Account's schedule leaves on another Machine. */
  readRunKeyCensus?: (signal?: AbortSignal) => Promise<unknown>;
}>;

/** This Account's settings as the Home has them now, for one save. */
async function readAccountSettings(credentials: StoredCredentials, signal?: AbortSignal) {
  const { bootstrapAccountSettingsContext } = await import('@/settings/accountSettings/bootstrapAccountSettingsContext');
  return await bootstrapAccountSettingsContext({ credentials, mode: 'blocking', publication: 'invocation', ...(signal ? { signal } : {}) });
}

type WorkflowRequesterCustody = NonNullable<Parameters<typeof createAccountWorkflowTriggerActions>[0]['workflowRequesterCustody']>;

function createCliTriggerRequesterCustody(params: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl?: string; options: CliTriggerRequesterCustodyOptions;
}>): WorkflowRequesterCustody {
  const { credentials, options } = params;
  const refuse = (code: string): never => { throw Object.assign(new Error(code), { code }); };
  // One public refusal; its cause names which owner refused, in the existing code vocabulary.
  const unavailable = (cause: string): never => { throw Object.assign(new Error('requester_custody_unavailable'), {
    code: 'requester_custody_unavailable',
    failureCause: projectActionFailureCauseV1({ code: cause }, 'workflow.trigger.add', { allowUnknownErrorCode: true }) }); };
  return {
    retain: async ({ scopeId, machineId, automationId, machineInstallationId }, { signal, readKeptWorkflow }: NonNullable<Parameters<WorkflowRequesterCustody['retain']>[1]> = {}) => {
      const serverUrl = params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl();
      const observed = await runWithServerHttpBaseUrl(serverUrl,
        () => readPublishedMachineRowWithLegacyOwnerProof(machineId, credentials, { signal, includeAccessClass: true }));
      const accountId = readAccountIdFromToken(credentials.token);
      const custodian = observed?.row.access?.custodian;
      if (observed?.legacyOwnerOnly) return;
      if (!accountId || !observed) return unavailable('admission_unavailable');
      let encrypted = false;
      const custodyAccess = await requireMachineRequesterCustodyAccessV1({ requesterAccountId: accountId, machine: observed.row,
        // For a schedule this computer seals the Workflow it runs beside the sign-in, never an Account key.
        scopedStart: readKeptWorkflow !== undefined,
        accountEncryptionMode: async () => {
          const mode = await runWithServerHttpBaseUrl(serverUrl, () =>
            new ConnectedServiceCredentialHttpClient(credentials).getAccountEncryptionMode({ signal, throwOnTransportError: true }));
          encrypted = mode === 'e2ee';
          return mode === 'unknown' ? unavailable('admission_unavailable') : mode;
        },
      });
      if (custodyAccess === 'local') return;
      if (custodyAccess === 'unavailable') return unavailable('admission_unavailable');
      const recipient = await loadMachineRowRecipientV1(observed.row);
      if (!custodian || !recipient || observed.row.id !== machineId
        || (machineInstallationId !== undefined && machineInstallationId !== recipient.installationId)) {
        return unavailable('admission_unavailable');
      }
      if (!hasStoredSessionCredentialProvenance(credentials)) return refuse('requester_account_material_unavailable');
      signal?.throwIfAborted();
      if (options.isCredentialCurrent && !await options.isCredentialCurrent()) return unavailable('not_authenticated');
      const { installationId, installationXWingPublicKey } = recipient;
      const executorKeyPin = encrypted
        ? await readOpenedMachineExecutorKeyPin({ credentials, machineId, serverHttpBaseUrl: serverUrl, signal })
        : undefined;
      const seal = prepareInstalledRequestSealerV1({ ...recipient, machineId, executorKeyPin, randomBytes: getRandomBytes });
      // The receiving Machine has its own saved profile id for this Home; only the Home identity is shared.
      const serverId = options.serverIdentityId ?? await resolveServerProfileHomeIdentityId(options.serverId) ?? options.serverId;
      const armedWorkflow = encrypted && readKeptWorkflow ? await runWithServerHttpBaseUrl(serverUrl, async () => {
        const { readKeptWorkflowSignIns } = await import('@/daemon/connectedServices/sessionGrants/lendConnectedAccounts');
        const readSessionKey = async (sessionId: string): Promise<Uint8Array | null> => {
          const { resolveSessionTransportContext } = await import('@/session/services/resolveSessionTransportContext');
          const session = await resolveSessionTransportContext({ credentials, idOrPrefix: sessionId, exact: true, reason: 'session-control', signal });
          // A Session from 0.2 without a key of its own opens with the sign-in's key, which is never the Session's to name.
          const metadata = session.ok && session.mode === 'e2ee' && isOwnServedSession(session.rawSession) && session.rawSession.dataEncryptionKey
            && session.ctx.encryptionVariant === 'dataKey'
            ? tryDecryptSessionOwnerMetadataView({ credentials, rawSession: session.rawSession, accountEncryptionMode: 'e2ee', ctx: session.ctx }) : null;
          return session.ok && session.ctx && metadata?.machineId === machineId ? Uint8Array.from(session.ctx.encryptionKey) : null;
        };
        const [start, census, { settings }, encryption] = await Promise.all([
          readKeptWorkflow({ accountId: custodian.accountId, installationId, installationXWingPublicKey }, start => readKeptWorkflowSignIns({
            credentials, serverHttpBaseUrl: serverUrl, accountMode: 'e2ee', custodianAccountId: custodian.accountId, signal, isCurrent: async () => await options.isCredentialCurrent?.() ?? true }, start, machineId), readSessionKey),
          options.readRunKeyCensus?.(signal),
          readAccountSettings(credentials, signal),
          createCliAutomationEncryptionResolver({ credentials, serverHttpBaseUrl: serverUrl, signal })(),
        ]);
        const contentRoot = isAvailableE2eeAutomationAccountEncryptionV1(encryption) ? encryption.material.material.contentRoot : undefined;
        if (!contentRoot) return refuse('content_unavailable');
        return await sealKeptWorkflowStartV1({ start, settings, contentRoot, runKeyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse(census),
          computer: { homeId: serverId, accountId, machineId, installationId, installationXWingPublicKey },
          armingGrantId: randomUUID(), randomBytes: getRandomBytes });
      }) : undefined;
      const deliver = async (operation: 'retain' | 'retire', requestSignal?: AbortSignal) => {
        const request = seal({ kind: 'requester_session_bootstrap_v1', scope: 'workflow_trigger',
            input: { executionTarget: { serverId, machineId }, scopeId,
              ...(automationId ? { automationId } : {}), operation },
            ...(armedWorkflow && operation === 'retain' ? { armedWorkflow } : {}),
            requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: await prepareRequesterCredentials(credentials,
              { machineId, ownMachine: false, serverHttpBaseUrl: serverUrl, signal: requestSignal }) } });
        const result = await callExactMachineRpc({ credentials, serverUrl, machineId, method: RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY,
          request, requireCurrentMachine: true, requiredMachineKind: 'persistent', timeoutMs: null,
          waitForResultOnCancel: true, signal: requestSignal });
        if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true) {
          const receiverCode = result && typeof result === 'object' && 'errorCode' in result ? result.errorCode : undefined;
          return unavailable(typeof receiverCode === 'string' ? receiverCode : 'target_unavailable');
        }
      };
      await deliver('retain', signal);
      return () => deliver('retire');
    },
    // The receiving daemon retires its own scope from the Account change stream
    // and reconnect reconciliation. Removal never sends the sign-in again.
    retire: async () => {},
  };
}

/** Shared authenticated Account-mode adapter for retained trigger reads and writes. */
export function createCliAutomationEncryptionResolver(params: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl?: string; signal?: AbortSignal;
}>, read = fetchAccountEncryptionCurrentness) {
  const token = params.credentials.token;
  return async () => {
      const resolved = await resolveAutomationWorkerAccountEncryption({
        token, credentials: params.credentials, signal: params.signal, serverBaseUrl: params.serverHttpBaseUrl,
        readCurrentness: read,
      });
      if (resolved.kind === 'unavailable' && 'cause' in resolved
        && classifyServerEndpointError(resolved.cause).retryable) throw resolved.cause;
      if (resolved.kind !== 'available') throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
      return resolved;
  };
}

/** The receiving controller shares the retained Event reader without constructing Workflow execution dependencies. */
export function createCliHealthCheckSourceReader(params: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl: string; signal?: AbortSignal;
}>) {
  return createAccountHealthCheckSourceReaderV1({
    automations: { listDetails: input => runWithServerHttpBaseUrl(params.serverHttpBaseUrl,
      () => listAutomationDefinitionDetails({ token: params.credentials.token, ...input,
        ...(params.signal ? { signal: params.signal } : {}) })) },
    resolveEncryption: createCliAutomationEncryptionResolver(params),
  });
}

export function readCliSavedCheckPresence(params: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl: string; signal?: AbortSignal;
}>) {
  return createAccountSavedCheckPresenceReaderV1({
    automations: { listDetails: input => runWithServerHttpBaseUrl(params.serverHttpBaseUrl,
      () => listAutomationDefinitionDetails({ token: params.credentials.token, ...input, signal: params.signal })) },
    resolveEncryption: createCliAutomationEncryptionResolver(params),
  })(params.signal);
}

/** The existing automation assembly borrows the complete typed source projection. */
function cliHealthCheckSourceReaderParams(params: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl: string; signal?: AbortSignal;
}>): Parameters<typeof createAccountHealthCheckSourceSnapshotReaderV1>[0] {
  return {
    automations: { listDetails: input => runWithServerHttpBaseUrl(params.serverHttpBaseUrl,
      () => listAutomationDefinitionDetails({ token: params.credentials.token, ...input,
        ...(params.signal ? { signal: params.signal } : {}) })) },
    resolveEncryption: createCliAutomationEncryptionResolver(params),
  };
}

export function createCliHealthCheckSourceSnapshotReader(params: Parameters<typeof cliHealthCheckSourceReaderParams>[0]) {
  return createAccountHealthCheckSourceSnapshotReaderV1(cliHealthCheckSourceReaderParams(params));
}

export function createCliSavedEnvironmentHealthCheckDefinitionsReader(params: Parameters<typeof cliHealthCheckSourceReaderParams>[0]) {
  return createAccountSavedEnvironmentHealthCheckDefinitionsReaderV1(cliHealthCheckSourceReaderParams(params));
}

/** CLI adapts canonical Account currentness/crypto and Automation transport, not trigger semantics. */
export function createCliWorkflowTriggerActions(params: Readonly<{
  credentials: StoredCredentials;
  workflowRequesterCustody?: Parameters<typeof createAccountWorkflowTriggerActions>[0]['workflowRequesterCustody'];
  automaticRenewal?: WorkflowTriggerActionsDependencies['automaticRenewal'];
  requesterCustody?: CliTriggerRequesterCustodyOptions;
  serverHttpBaseUrl?: string;
  resolveWorkflow: WorkflowTriggerActionsDependencies['resolveWorkflow'];
  resolveWorkflowTeamIds?: WorkflowTriggerActionsDependencies['resolveWorkflowTeamIds'];
  sessionList?: WorkflowTriggerActionsDependencies['sessionList'];
  sessionRead?: WorkflowTriggerActionsDependencies['sessionRead'];
  resolveAgentStartContext?: WorkflowTriggerActionsDependencies['resolveAgentStartContext'];
  resolveSession?: WorkflowTriggerActionsDependencies['resolveSession'];
  resolveRunTrigger?: WorkflowTriggerActionsDependencies['resolveRunTrigger'];
  resolveRunSource?: WorkflowTriggerActionsDependencies['resolveRunSource'];
  resolveMaterializer?: WorkflowTriggerActionsDependencies['resolveMaterializer'];
  pullRequests?: WorkflowTriggerActionsDependencies['pullRequests'];
  nativeAccount?: WorkflowTriggerActionsDependencies['nativeAccount'];
  deploymentAction?: ActionExecutorDeps['deploymentAction'];
  listContributedActionDefinitions?: WorkflowTriggerActionsDependencies['listContributedActionDefinitions'];
}>) {
  const onServer = <T>(operation: () => Promise<T>): Promise<T> => params.serverHttpBaseUrl
    ? runWithServerHttpBaseUrl(params.serverHttpBaseUrl, operation) : operation();
  const token = params.credentials.token;
  const workflowRequesterCustody = params.workflowRequesterCustody ?? (params.requesterCustody
    ? createCliTriggerRequesterCustody({ ...params, options: params.requesterCustody }) : undefined);
  return createAccountWorkflowTriggerActions({
    ...(params.listContributedActionDefinitions ? { listContributedActionDefinitions: params.listContributedActionDefinitions } : {}),
    ...(workflowRequesterCustody ? { workflowRequesterCustody } : {}),
    ...(params.automaticRenewal ? { automaticRenewal: params.automaticRenewal } : {}),
    readActionsSettings: () => onServer(async () => (await readAccountSettings(params.credentials)).settings.actionsSettingsV1),
    readProviderConnections: () => onServer(async () => {
      const [{ prepareProviderConnectionsCatalogForCli }, { resolveAccountSettingsScopeKey }] = await Promise.all([
        import('@/providers/settings/hydrate'), import('@/settings/accountSettings/accountSettingsScopeKey')]);
      return await prepareProviderConnectionsCatalogForCli({ expectedScopeKey: resolveAccountSettingsScopeKey(params.credentials) });
    }),
    readRequesterRoles: async (roleIds, signal) => {
      const [{ readCliRequesterRoles }, { createRequesterAgentReads }] = await Promise.all([
        import('@/session/roles/roleSources'), import('@/session/creation/requesterAgentReads'),
      ]);
      const serverHttpBaseUrl = params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl();
      const isCurrent = async () => await params.requesterCustody?.isCredentialCurrent?.() ?? true;
      const { readOperation } = createRequesterAgentReads({ credentials: params.credentials, serverHttpBaseUrl, signal, isCurrent });
      return readCliRequesterRoles({ credentials: params.credentials, serverHttpBaseUrl, readOperation, roleIds, signal });
    },
    automations: {
      list: (input) => onServer(() => listAutomationDefinitions({ token, ...input })),
      listDetails: (input) => onServer(() => listAutomationDefinitionDetails({ token, ...input, hostedWorkflowSite: true })),
      readTriggerEventDeclarations: (input) => onServer(() => readAutomationTriggerEventDeclarations({ token, input })),
      get: (automationId) => onServer(() => getAutomationDefinition({ token, automationId, hostedWorkflowSite: true })),
      create: (input) => onServer(() => createAutomationDefinition({ token, input, hostedWorkflowSite: true })),
      reconcile: (automationId, input) => onServer(() => reconcileAutomationDefinition({ token, automationId, input, hostedWorkflowSite: true })),
      delete: (automationId) => onServer(() => deleteAutomationDefinition({ token, automationId })),
      runNow: (automationId, options, caller) => onServer(() => runAutomationNowReceipt({ token, automationId, ...options,
        ...(caller?.externalActionExecutionAuthorization ? { authorization: caller.externalActionExecutionAuthorization } : {}),
        ...(caller?.externalActionCredential ? { requiresRequesterCustody: true } : {}),
        ...(resolveHostStampedAuthority(caller ?? {}) === 'present_user' ? {} : { authorityCeiling: 'account_automation' as const }),
        ...(caller?.signal ? { signal: caller.signal } : {}),
      })),
    },
    resolveEncryption: createCliAutomationEncryptionResolver(params),
    resolveReadEncryption: createCliAutomationEncryptionResolver(params, readAccountEncryptionCurrentnessForRead),
    resolveRetainedSession: (sessionId) => onServer(() => resolveAutomationTemplateRetainedSession({
      credentials: params.credentials, sessionId,
    })),
    randomBytes: getRandomBytes,
    newId: () => randomUUID(),
    // For a Run held for somebody whose Account key isn't here, its sealed start says what their rules are.
    ...(params.credentials.heldWorkflowRun ? { carriedActionTriggers: params.credentials.heldWorkflowRun.birth.sessionStartRules ?? [] } : {}),
    ...(params.sessionList ? { sessionList: params.sessionList } : {}),
    ...(params.sessionRead ? { sessionRead: params.sessionRead } : {}),
    ...(params.resolveAgentStartContext ? { resolveAgentStartContext: params.resolveAgentStartContext } : {}),
    ...(params.resolveSession ? { resolveSession: params.resolveSession } : {}),
    ...(params.resolveRunTrigger ? { resolveRunTrigger: params.resolveRunTrigger } : {}),
    ...(params.resolveRunSource ? { resolveRunSource: params.resolveRunSource } : {}),
    resolveManagedMachine: (input, caller) => readManagedMachine({ ...input, credentials: params.credentials,
      serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
      ...(caller?.signal ? { signal: caller.signal } : {}),
      ...(caller?.externalActionExecutionAuthorization ? { authorization: caller.externalActionExecutionAuthorization } : {}),
    }),
    readPresetOwner: async ({ homeId, presetId }, caller) => {
      const { readManagedAcquirePreset } = await import('@/machines/managed/acquire');
      return (await readManagedAcquirePreset({ credentials: params.credentials, serverUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl() },
        { homeId, id: presetId }, caller?.signal)).owner;
    },
    ...(params.resolveMaterializer ? { resolveMaterializer: params.resolveMaterializer } : {}),
    ...(params.pullRequests ? { pullRequests: params.pullRequests } : {}),
    ...(params.nativeAccount ? { nativeAccount: params.nativeAccount } : {}),
    ...(params.deploymentAction ? { deploymentAction: params.deploymentAction } : {}),
    resolveWorkflow: (ref, selection) => onServer(() => params.resolveWorkflow(ref, selection)),
    readWorkflowChildBodyVersions: (artifactIds, signal) => onServer(async () => {
      const headers = await createCredentialedAccountArtifactStore(params.credentials).readHeaders(artifactIds, { signal, prepareRecipients: false });
      return headers.map(header => header.status === 'fulfilled' ? header.value?.bodyVersion : undefined);
    }),
    resolveWorkflowContent: (workflowId) => onServer(async () => {
      const opened = await createCredentialedAccountArtifactStore(params.credentials).readForUpdate(workflowId,
        { prepareRecipients: false, includeSharedAudience: false });
      if (!opened) throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
      const binding = { artifactId: opened.artifact.artifactId, expectedRevision: opened.artifact.revision };
      return {
        revision: opened.artifact.revision,
        sealAssociatedContent: async value => opened.sealAssociatedContent({ ...binding, value }),
        openAssociatedContent: async content => opened.openAssociatedContent({ ...binding, content }),
      };
    }),
    resolveWorkflowTeamIds: (artifactId) => onServer(async () => {
      if (params.resolveWorkflowTeamIds) return params.resolveWorkflowTeamIds(artifactId);
      const artifacts = createCredentialedAccountArtifactStore(params.credentials);
      return listWorkflowRunTeamIdsV1(await artifacts.accessGrants.list({ artifactId }));
    }),
  });
}
