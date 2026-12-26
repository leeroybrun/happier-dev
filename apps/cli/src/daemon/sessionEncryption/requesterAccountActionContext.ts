import type { RequestedSecretAnswerV1, ReviewRunKeyV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { WorkspaceSyncRequestRowsV1 } from '@happier-dev/protocol/workspaces/workspaceSyncRequestRowsV1';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readRetainedVerifiedExternalActionRequester, retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import type { WorkflowRunSignInsV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import type { ExternalActionExecutionAuthorizationV1, ExternalActionRequesterAccountProjectionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { ExternalActionRequesterAccountContextPurposeV1, ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { RequestPluginDataV1 } from '@happier-dev/protocol/plugins/data/requestPluginDataV1';
import type { StoredCredentials } from '@/persistence';
import type { RpcHandlerContext } from '@/api/rpc/types';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import type { AdmittedRequesterSessionBootstrap } from './requesterSessionCredentials';
import type { AccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { createRequesterSettingsUnavailableError, createInvocationSavedSecretOperationContextV1, type SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createRequesterAccountSettingsPublication } from '@/settings/accountSettings/requesterAccountSettingsPublication';
import { projectExternalActionAccountMaterialV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { AccountEncryptionCurrentnessUnavailableError } from '@/api/client/accountEncryptionCurrentness';
import type { acquireRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import type { ResolveExternalActionEncryption } from '../externalActions/executeExternalAction';
import type { RequesterEnvironmentAccessObservation } from '@/api/client/accountEncryptionCurrentnessObservation';
import type { ExecutionRunNativeOfferedModelReader } from '@/agent/runtime/bridges/executionRun/executionRunTypes';

export type RetainedRequesterAccountCustody = Readonly<{
  isCurrent(): Promise<boolean>;
  prepareForOperation(): Promise<boolean>;
  savedSecretOperationContext: SavedSecretOperationContextV1;
  refreshAccountSettings(signal?: AbortSignal): Promise<boolean>;
  retainCustody(signal?: AbortSignal): RetainedRequesterAccountCustody;
  release(): Promise<void>;
}>;

/** Finite Account custody at an admitted ingress, never a Session or a credential store. */
export type RequesterAccountActionContext = Readonly<{
  invocation?: ExternalActionRequesterInvocationV1;
  /** The one Sync link this request is about, as an encrypted guest's own device opened it. */
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
  /** The accounts an encrypted person's own device lent the background Run this request starts. */
  runSignIns?: WorkflowRunSignInsV1;
  /** Host-local retained controller packet; never serialized as Action input or a new credential. */
  deploymentChildExecution?: import('@happier-dev/protocol/socketRpc').WorkspaceSyncSourceExecutionV1;
  deploymentChild?: import('@happier-dev/protocol').DeploymentChildRpcV1;
  credentials: StoredCredentials;
  /** The key of the one Discussion this Review request writes to, when the person's Account is encrypted. */
  reviewRunKey?: ReviewRunKeyV1;
  /** The value a guest's App sent beside this one decision; only that decision's own call reads it. */
  secretAnswer?: RequestedSecretAnswerV1;
  /** Reads the one older encrypted Session a Plain Account's start names as its source; nothing is written with it. */
  olderSourceCredentials?: StoredCredentials;
  accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
  accountSettingsContext: AccountSettingsContext | null;
  savedSecretOperationContext: SavedSecretOperationContextV1;
  authorization: ExternalActionExecutionAuthorizationV1;
  /** Native Stop bound to the original installed requester admission. */
  sessionStop?: NonNullable<ActionExecutorDeps['sessionStop']>;
  /** Invocation-local native catalog admission; never serialized or retained as Run custody. */
  readNativeOfferedModel?: ExecutionRunNativeOfferedModelReader;
  serverHttpBaseUrl: string;
  resolveEncryption: ResolveExternalActionEncryption;
  isCurrent(): Promise<boolean>;
  /** Local installed custody, separate from fresh Home effect authorization. */
  isCustodyCurrent?: () => Promise<boolean>;
  refreshAccountSettings(signal?: AbortSignal): Promise<boolean>;
  /** Existing requester Account/Home feed; invalidation only, never an access grant. */
  readHomeSessionDefaults?: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['readHomeSessionDefaults'];
  subscribeEnvironmentAccess(listener: (event: RequesterEnvironmentAccessObservation) => void): () => void;
  waitForPendingChanges?: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['waitForPendingChanges'];
  /** Retained relationship custody needs an installed lifetime owner independent of finite ingress. */
  retainCustody?: (signal?: AbortSignal) => RetainedRequesterAccountCustody;
  /** An admitted operation replaces its transport lifetime without spending a new Home admission.
   * A Run binds its cancellation signal when it opens the retained ports. */
  retainForOperation?: (signal?: AbortSignal) => Promise<Readonly<{
    authorization: ExternalActionExecutionAuthorizationV1;
    dispose(): Promise<void>;
  }>>;
  retain(): () => Promise<void>;
  dispose(): Promise<void>;
}>;

/** Private, admitted Review custody: no Account content key or sign-in. */
export type RequesterReviewKey = Readonly<{ dataKey: Uint8Array; dataEncryptionKey: string }>;
const requesterReviewKeys = new WeakMap<ExternalActionExecutionAuthorizationV1, RequesterReviewKey>();
export function retainRequesterReviewKey(authorization: ExternalActionExecutionAuthorizationV1, key: RequesterReviewKey): void {
  requesterReviewKeys.set(authorization, key);
}
export function readRequesterReviewKey(authorization?: ExternalActionExecutionAuthorizationV1): RequesterReviewKey | undefined {
  return authorization ? requesterReviewKeys.get(authorization) : undefined;
}

const codecWorkspaceSyncRows = new WeakMap<ExternalActionExecutionAuthorizationV1, WorkspaceSyncRequestRowsV1>();
/** Pause, resume, flush and Stop send no sign-in, so their rows stay beside the admitted authorization. */
export function retainRequesterWorkspaceSyncRows(authorization: ExternalActionExecutionAuthorizationV1, rows: WorkspaceSyncRequestRowsV1): void {
  codecWorkspaceSyncRows.set(authorization, rows);
}
export function readRequesterWorkspaceSyncRows(authorization?: ExternalActionExecutionAuthorizationV1): WorkspaceSyncRequestRowsV1 | undefined {
  return authorization && (readRequesterAccountActionContext(authorization)?.workspaceSyncRows ?? codecWorkspaceSyncRows.get(authorization));
}

const approvedAskPluginData = new WeakMap<ExternalActionExecutionAuthorizationV1, readonly RequestPluginDataV1[]>();
/** An approved Ask runs under the request that asked. What the same person's App sent with their yes goes along. */
export function retainApprovedAskPluginData(asked: ExternalActionExecutionAuthorizationV1, decided: ExternalActionExecutionAuthorizationV1): void {
  if (asked.binding.accountId === decided.binding.accountId && asked.binding.serverIdentityId === decided.binding.serverIdentityId) {
    approvedAskPluginData.set(asked, readRequestPluginData(decided));
  }
}

/** What plugins saved in the person's Account, opened by their own App for this one request. Every reader gets the same objects. */
export function readRequestPluginData(authorization?: ExternalActionExecutionAuthorizationV1): readonly RequestPluginDataV1[] {
  return (authorization && approvedAskPluginData.get(authorization))
    ?? readRequesterAccountActionContext(authorization)?.invocation?.requesterPolicy?.pluginData ?? [];
}

export const requesterActionContext = Symbol('admittedRequesterAccountActionContext');

export const requesterTelemetryArtifact = Symbol('requesterTelemetryArtifact');
export type TelemetryArtifactAuthorization = ExternalActionExecutionAuthorizationV1 & {
  [requesterTelemetryArtifact]?: (authorization: ExternalActionExecutionAuthorizationV1, signal?: AbortSignal) =>
    Promise<import('@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1').DeploymentArtifactDocumentV1 | null>;
};

export function createRequesterAccountContextRetiredError(effectAttempted?: false) {
  return createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_context_unavailable',
    error: 'requester_account_context_retired', ...(effectAttempted === false ? { effectAttempted } : {}) });
}

/** Session issuers already own Account custody without an ingress settings lifetime. */
export type RequesterAccountActionTransportContext = Pick<RequesterAccountActionContext,
  'authorization' | 'credentials' | 'serverHttpBaseUrl' | 'isCurrent' | 'resolveEncryption' | 'reviewRunKey' | 'runSignIns'> & Readonly<{
    /** Present only when the issuing Session holds its Account's private Settings. */
    readAccountSettings?(signal?: AbortSignal): Promise<Readonly<Record<string, unknown>> | null>;
  }>;

function readRequesterAccountCarrierContext(authorization?: ExternalActionExecutionAuthorizationV1):
  RequesterAccountActionContext | RequesterAccountActionTransportContext | null {
  const projection: (ExternalActionRequesterAccountProjectionV1 & {
    [requesterActionContext]?: RequesterAccountActionContext | RequesterAccountActionTransportContext;
  }) | undefined = authorization?.requesterAccountProjection;
  return projection?.[requesterActionContext] ?? null;
}

/**
 * Plugin host services consume the same admitted requester as invocation attribution.
 * A service can use only the ports present on that carrier.
 */
export function readPluginInvocationRequester(
  approvalContext?: Pick<RpcActionExecutorContext, 'externalActionExecutionAuthorization' | 'callerInputAuthorization'>,
  externalAuthorization?: ExternalActionExecutionAuthorizationV1,
) {
  const authorization = externalAuthorization ?? approvalContext?.externalActionExecutionAuthorization
    ?? approvalContext?.callerInputAuthorization;
  return { authorization, carried: readRequesterAccountCarrierContext(authorization) };
}

/** Both issuer and installed ingress expose the same admitted transport custody. */
export function readRequesterAccountActionTransportContext(authorization?: ExternalActionExecutionAuthorizationV1):
  RequesterAccountActionTransportContext | null {
  return readRequesterAccountCarrierContext(authorization);
}

/**
 * Whose Account a received Session control runs as: the admitted requester's custody, null for
 * the installed Account, or 'unavailable' when another person arrived without their own.
 */
export function resolveReceivedSessionRequester(context?: Pick<RpcHandlerContext,
  'requesterSessionBootstrap' | 'callerInputAuthorization'> & Readonly<{
    machineAdmission?: Pick<NonNullable<RpcHandlerContext['machineAdmission']>, 'actorAccountId' | 'custodianAccountId'>;
    externalActionExecutionAuthorization?: ExternalActionExecutionAuthorizationV1;
  }>): AdmittedRequesterSessionBootstrap | RequesterAccountActionContext | RequesterAccountActionTransportContext | 'unavailable' | null {
  if (context?.requesterSessionBootstrap) return context.requesterSessionBootstrap;
  const authorization = context?.callerInputAuthorization ?? context?.externalActionExecutionAuthorization;
  const isOther = context?.machineAdmission
    ? context.machineAdmission.actorAccountId !== context.machineAdmission.custodianAccountId
    : authorization !== undefined && authorization.binding.accountId !== authorization.binding.custodianAccountId;
  return isOther ? readRequesterAccountCarrierContext(authorization) ?? 'unavailable' : null;
}

/**
 * Whose Account Secrets a plugin invocation reads: another person's own admitted custody, or
 * none when their request brought no custody. Empty for the installed Account.
 * A signed authorization names the requester; an unsigned Machine call names them in its
 * received admission.
 */
export function resolvePluginInvocationSecretCustody(context?: Pick<RpcActionExecutorContext,
  'machineAdmission' | 'requesterSessionBootstrap' | 'callerInputAuthorization' | 'externalActionExecutionAuthorization'>,
  authorization = readPluginInvocationRequester(context).authorization,
): Readonly<{ requesterAccount?: SavedSecretOperationContextV1; requesterSavedSecretCustodyWithheld?: true }> {
  const signedAccount = readRequesterAccountActionContext(authorization)?.savedSecretOperationContext;
  if (signedAccount) return { requesterAccount: signedAccount };
  const requester = resolveReceivedSessionRequester({
    requesterSessionBootstrap: context?.requesterSessionBootstrap,
    machineAdmission: context?.machineAdmission,
    externalActionExecutionAuthorization: authorization,
  });
  if (requester === null) return {};
  return requester !== 'unavailable' && 'savedSecretOperationContext' in requester
    ? { requesterAccount: requester.savedSecretOperationContext }
    : { requesterSavedSecretCustodyWithheld: true };
}

/** Enumerable only for host-local object spread; HTTP header enumeration omits Symbols. */
export const requesterAccountEncryptionMode = Symbol('admittedRequesterAccountEncryptionMode');
export type RequesterAccountAuthorizationHeaders = Readonly<Record<string, string>> & Readonly<{
  [requesterAccountEncryptionMode]?: 'plain' | 'e2ee';
}>;

/**
 * Host-local custody facet; strict parsing/JSON forwarding cannot carry credentials or settings.
 * The one requester-read chooser (Coordination ruling 2026-11-23 20:15Z): present, a row is read
 * with the requester's own open Account custody; absent, through the admitted work's signed
 * admission. Never with the root of the Action being executed.
 */
export function readRequesterAccountActionContext(authorization?: ExternalActionExecutionAuthorizationV1): RequesterAccountActionContext | null {
  const context = readRequesterAccountCarrierContext(authorization);
  return context && 'savedSecretOperationContext' in context ? context : null;
}

/**
 * The admitted requester of one Run invocation. A direct call carries it as caller input; a local
 * child carries its parent's admitted Action. Run settings, defaults and Home all read this choice.
 */
export function readRunRequesterAuthorization(ingress?: Pick<RpcHandlerContext, 'callerInputAuthorization' | 'localActionContext'>):
  ExternalActionExecutionAuthorizationV1 | undefined {
  return ingress?.callerInputAuthorization ?? ingress?.localActionContext?.externalActionExecutionAuthorization;
}

/** Select private author custody once; a signed requester cannot inherit the daemon Account. */
export function resolveRequesterSavedSecretActionCustody(input: Readonly<{
  authorization?: ExternalActionExecutionAuthorizationV1;
  credentials: StoredCredentials;
  operationContext?: SavedSecretOperationContextV1;
  ownAccountSessionBind?: true;
}>): Readonly<{ credentials: StoredCredentials; operation: SavedSecretOperationContextV1 | undefined }> {
  const requester = readRequesterAccountActionContext(input.authorization);
  if (requester && !requester.accountSettingsContext) throw createRequesterSettingsUnavailableError('saved_secret');
  const binding = input.authorization?.binding;
  const ownCustody = input.ownAccountSessionBind === true;
  const operation = requester?.savedSecretOperationContext
    ?? (!binding || ownCustody ? input.operationContext : undefined);
  if (binding && !ownCustody && !operation) throw Object.assign(createActionExecuteFailureError({ ok: false,
    errorCode: 'client_required', error: 'client_required' }), { message: 'Saved Secret requester custody is unavailable' });
  return { credentials: operation?.credentials ?? input.credentials, operation };
}

/**
 * Custody for resolving a Session's unset defaults. Another person's Machine holds the requester's
 * sealed decision, never their Settings: every step then uses only the defaults that travelled with
 * the request, and the operation that would read Settings is withheld. A bound private source still
 * refuses through resolveRequesterSavedSecretActionCustody.
 */
export function resolveRequesterSessionDefaultsCustody(input: Parameters<typeof resolveRequesterSavedSecretActionCustody>[0]):
  ReturnType<typeof resolveRequesterSavedSecretActionCustody> & Readonly<{ settingsWithheld: boolean; serverHttpBaseUrl?: string }> {
  const requester = readRequesterAccountActionContext(input.authorization);
  if (requester && !requester.accountSettingsContext) {
    return { credentials: requester.credentials, operation: undefined, settingsWithheld: true,
      serverHttpBaseUrl: requester.serverHttpBaseUrl };
  }
  const custody = resolveRequesterSavedSecretActionCustody(input);
  return { ...custody, settingsWithheld: false, serverHttpBaseUrl: custody.operation?.serverHttpBaseUrl };
}

/** Keep admitted custody when its owner enriches the same signed root. */
export function rebindRequesterAccountActionContext(
  authorization: ExternalActionExecutionAuthorizationV1,
  previous: ExternalActionExecutionAuthorizationV1,
  retainedContext?: RequesterAccountActionContext,
): ExternalActionExecutionAuthorizationV1 {
  const context = retainedContext ?? readRequesterAccountCarrierContext(previous);
  if (!context) return authorization;
  const source = retainedContext ? authorization.requesterAccountProjection! : previous.requesterAccountProjection!;
  const descriptors = Object.getOwnPropertyDescriptors(source);
  Reflect.deleteProperty(descriptors, requesterActionContext);
  const projection = Object.defineProperties({ ...source }, descriptors);
  const carrier: ExternalActionExecutionAuthorizationV1 = Object.defineProperties({ ...authorization }, {
    ...Object.getOwnPropertyDescriptors(authorization),
    requesterAccountProjection: { value: projection, enumerable: false },
  });
  const verifiedRequester = readRetainedVerifiedExternalActionRequester(previous);
  // Enriching private Account ports keeps the admitted root's proof. A copied
  // descriptor, a different token or a changed signed binding cannot confer it.
  const bound = verifiedRequester && authorization.token === previous.token
    && sameStrictJsonValue(authorization.binding, previous.binding)
    ? retainVerifiedExternalActionRequester({ authorization: carrier, isCurrent: verifiedRequester.isCurrent,
      ...(verifiedRequester.ownerShareUnlisted ? { ownerShareUnlisted: true } : {}) })
    : carrier;
  Object.defineProperty(projection, requesterActionContext, {
    value: Object.freeze({ ...context, authorization: bound }), enumerable: false,
  });
  Object.freeze(projection);
  return Object.freeze(bound);
}

export function createRequesterEncryptionResolver(credentials: StoredCredentials, serverIdentityId: string,
  isCurrent: () => Promise<boolean>): ResolveExternalActionEncryption {
  return async signal => {
    if (signal?.aborted || !await isCurrent()) return null;
    const material = resolveCliAccountScopedCryptoMaterial(credentials);
    return material ? { serverIdentityId, material: projectExternalActionAccountMaterialV2(material) } : null;
  };
}

/** Both ingress owners construct the same private Account facet from their admitted facts.
 * The supplying owner keeps its existing observation/publication retirement. */
export function createAdmittedRequesterAccountActionContext(params: Readonly<{
  input: Readonly<{
    credentials: StoredCredentials;
    olderSourceCredentials?: StoredCredentials;
    serverIdentityId: string;
    serverHttpBaseUrl: string;
    isCurrent(): Promise<boolean>;
    isCustodyCurrent?: () => Promise<boolean>;
    isRetainedCustodyCurrent?: () => Promise<boolean>;
    purpose?: ExternalActionRequesterAccountContextPurposeV1;
    invocation?: ExternalActionRequesterInvocationV1;
    workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
    runSignIns?: WorkflowRunSignInsV1;
    deploymentChildExecution?: import('@happier-dev/protocol/socketRpc').WorkspaceSyncSourceExecutionV1;
    deploymentChild?: import('@happier-dev/protocol').DeploymentChildRpcV1;
  }>;
  authorization: ExternalActionExecutionAuthorizationV1;
  currentness: AccountEncryptionCurrentnessResponse;
  accountSettingsContext: AccountSettingsContext | null;
  savedSecretOperationContext: SavedSecretOperationContextV1;
  settingsPublication?: ReturnType<typeof createRequesterAccountSettingsPublication>;
  observation: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>;
  onRetire(): Promise<void>;
}>): RequesterAccountActionContext {
  const { input, authorization, currentness, accountSettingsContext, savedSecretOperationContext,
    settingsPublication, observation } = params;
  const sourcePreparation = input.purpose?.kind === 'workspace_sync_prepare' && input.isCustodyCurrent !== undefined;
  let live = true;
  let references = 1;
  let ingressReleased = false;
  const release = async () => { if (--references === 0) { live = false; await params.onRetire(); } };
  const retain = () => {
    if (!live) throw createRequesterAccountContextRetiredError();
    references += 1;
    let released = false;
    return async () => { if (!released) { released = true; await release(); } };
  };
  const refreshAccountSettings = settingsPublication?.ensureCurrent ?? authorization.requesterAccountProjection!.isCurrent;
  const resolveEncryption = createRequesterEncryptionResolver(input.credentials, input.serverIdentityId,
    authorization.requesterAccountProjection!.isCurrent);
  const retainCustodyFrom = (source: SavedSecretOperationContextV1): (signal?: AbortSignal) => RetainedRequesterAccountCustody => (signal?: AbortSignal) => {
    const isInstalledCurrent = input.isRetainedCustodyCurrent!;
    const snapshot = accountSettingsContext ? source.readSnapshot() : null;
    if (accountSettingsContext && !snapshot) throw createRequesterAccountContextRetiredError();
    const releaseReference = retain();
    let retained = true;
    const isLive = () => retained && live && !signal?.aborted;
    const isInstalledCustodyCurrent = async () => isLive() && await isInstalledCurrent() && isLive();
    const isRetainedCurrent = async () => await isInstalledCustodyCurrent() && observation.isCurrent(currentness);
    const retainedSecrets = createInvocationSavedSecretOperationContextV1({
      credentials: input.credentials, snapshot, serverHttpBaseUrl: input.serverHttpBaseUrl,
      machineAdmission: source.machineAdmission, isCurrent: isRetainedCurrent,
      settingsWithheld: source.settingsWithheld, accountMaterialWithheld: source.accountMaterialWithheld,
    });
    const retainedPublication = snapshot ? createRequesterAccountSettingsPublication({
      observation: observation, currentness, operationContext: retainedSecrets,
    }) : undefined;
    return Object.freeze({
      isCurrent: isRetainedCurrent,
      prepareForOperation: async () => {
        if (!await isInstalledCustodyCurrent()) return false;
        if (observation.isCurrent(currentness)) return true;
        // A missing observation can recover at dispatch. A retired installation
        // or a different encryption identity cannot lend its private material.
        try { await observation.read(signal); }
        catch (error) {
          if (error instanceof AccountEncryptionCurrentnessUnavailableError) return false;
          throw error;
        }
        return await isRetainedCurrent();
      },
      savedSecretOperationContext: retainedSecrets,
      refreshAccountSettings: retainedPublication?.ensureCurrent ?? isRetainedCurrent,
      retainCustody: retainCustodyFrom(retainedSecrets),
      release: async () => { if (retained) { retained = false; retainedPublication?.dispose();
        try { await retainedSecrets.isCurrent(); } finally { await releaseReference(); } } },
    });
  };
  // HTTP projection retains this exact private Account facet. Its symbol is
  // not an authorization input and never enters the public carrier schema.
  const projectionDescriptors = Object.getOwnPropertyDescriptors(authorization.requesterAccountProjection!);
  Reflect.deleteProperty(projectionDescriptors, requesterActionContext);
  const projection = Object.defineProperties({ ...authorization.requesterAccountProjection! }, projectionDescriptors);
  const carrier: ExternalActionExecutionAuthorizationV1 = Object.defineProperties({ ...authorization }, {
    ...Object.getOwnPropertyDescriptors(authorization),
    requesterAccountProjection: { value: projection, enumerable: false },
  });
  const context: RequesterAccountActionContext = Object.freeze({ credentials: input.credentials, accountEncryptionCurrentness: currentness,
    ...(input.olderSourceCredentials ? { olderSourceCredentials: input.olderSourceCredentials } : {}),
    accountSettingsContext,
    savedSecretOperationContext,
    ...(input.deploymentChildExecution ? { deploymentChildExecution: input.deploymentChildExecution } : {}),
    ...(input.deploymentChild ? { deploymentChild: input.deploymentChild } : {}),
    ...(input.invocation ? { invocation: input.invocation } : {}),
    ...(input.workspaceSyncRows ? { workspaceSyncRows: input.workspaceSyncRows } : {}),
    ...(input.runSignIns ? { runSignIns: input.runSignIns } : {}),
    authorization: carrier, resolveEncryption,
    refreshAccountSettings,
    readHomeSessionDefaults: observation.readHomeSessionDefaults,
    subscribeEnvironmentAccess: observation.subscribeEnvironmentAccess,
    waitForPendingChanges: observation.waitForPendingChanges,
    serverHttpBaseUrl: input.serverHttpBaseUrl,
    // input.isCurrent spent Home admission above. Finite work keeps installed
    // custody; only a forwarded receiver retains its own child proof.
    isCurrent: input.purpose?.kind === 'machine_rpc' && input.purpose.recipient
      ? async () => await authorization.requesterAccountProjection!.isCurrent()
        && await input.isCurrent() && await authorization.requesterAccountProjection!.isCurrent()
      : authorization.requesterAccountProjection!.isCurrent,
    ...(input.isCustodyCurrent && !sourcePreparation ? { isCustodyCurrent: authorization.requesterAccountProjection!.isCurrent } : {}),
    ...(input.isRetainedCustodyCurrent ? { retainCustody: retainCustodyFrom(savedSecretOperationContext) } : {}),
    retain,
    dispose: async () => { if (!ingressReleased) { ingressReleased = true; await release(); } },
  });
  Object.defineProperty(projection, requesterActionContext, { value: context, enumerable: false });
  Object.freeze(projection);
  Object.freeze(carrier);
  return context;
}
