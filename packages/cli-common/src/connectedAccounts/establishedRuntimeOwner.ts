import { readConnectedAccountAccessOnlyExpiryMsV1, resolveConnectedAccountDirectExportContractV1, resolveConnectedAccountExportDeclarationV1, type ConnectedAccountDirectExportProjectionV1 } from '@happier-dev/protocol/connect/plugin-connected-account-authentication-v2';
import { QualifiedConnectedAccountCredentialSnapshotV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { computeCanonicalDomainSeparatedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { QualifiedConnectedAccountCredentialSecretUnavailableError } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { parseQualifiedConnectedAccountCredentialPlaintextV1 } from '@happier-dev/protocol/connect/legacyConnectedServiceCompatibility';
import { HOST_CONNECTED_ACCOUNT_SERVICE_REF_V1, sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type { ConnectedAccountSourceCustodyV1 } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type { RequestAuthFailureOutcomeV1 } from '@happier-dev/protocol/connect/connected-account-request-auth';
import type { ConnectedServiceCredentialRevisionV1, JsonValue, PluginConnectedAccountAuthenticationModeV2, QualifiedConnectedAccountCredentialPayloadV1, QualifiedConnectedAccountConfigurationSnapshotV4, QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import type { TeamCredentialDirectMaterialPayloadV1 } from '@happier-dev/protocol/teams';
import type { ConnectedAccountRuntimeConfiguration as PluginConnectedAccountRuntimeConfiguration } from './authenticationTypes.js';
import { createConnectedAccountConfigurationOwner, parseConnectedAccountConfigurationRecordContent, type ConnectedAccountConfigurationOwner, type ConnectedAccountConfigurationRecord, type ConnectedAccountConfigurationTarget, type PrepareConnectedAccountScopeChange } from './configurationOwner.js';
import { resolveQualifiedConnectedAccountCredentialSecrets as resolveCredentialSecrets } from './credentialMaterial.js';
import { projectConnectedAccountConfiguredEndpoints, type ConnectedAccountConfiguredEndpoint,
  type ConnectedAccountConfiguredOriginAssertion } from './configuredOrigins.js';
import type { ConnectedAccountRuntimeEstablishedInvocation, ConnectedAccountRuntimeEstablishedOperation, ConnectedAccountRuntimeEstablishedResult, ConnectedAccountRuntimeQuotaBase, ConnectedAccountEstablishedRuntimeInvoker } from './establishedRuntimeTypes.js';
import { QualifiedConnectedAccountMaterialError } from './materialError.js';
import { readConnectedServiceCredentialKindRefusal, type ConnectedServiceCredentialKind } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import { assertNotAborted, type ConnectedAccountEstablishedReadScope, type ConnectedAccountEstablishedPhaseObserver } from './establishedReadScope.js';
import { createConnectedAccountCredentialRedaction } from './credentialRedaction.js';
import { prepareQualifiedConnectedAccountCredentialPayload } from './credentialReplacement.js';

type ConnectedServiceAccountEncryptionMode = 'plain' | 'e2ee' | 'unknown';
type ConnectedAccountConfigurationSecrets = Parameters<typeof createConnectedAccountConfigurationOwner>[0]['secrets'];

/**
 * The one rule for leaving a stored needs_reauth without a reconnect. When no provider rejected
 * the grant (the recorded failure kind stayed 'unknown', as when a runtime could not read its own
 * stored credential), a check that exercised the credential against the provider and succeeded (a
 * connection test) clears it. A status read never does: it checks local facts only.
 * invalid_grant, invalid_client, provider_401/403 and a configuration-change reconnect (no failure
 * kind) stay latched until reconnect.
 */
export function isReadRecoverableNeedsReauth(health: Readonly<{ status?: string | null; failureKind?: string | null }>): boolean {
  return health.status === 'needs_reauth' && health.failureKind === 'unknown';
}

export type ConnectedAccountEstablishedRuntimeRegistry<TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> = Readonly<{
  connectedAccountContributions?: Readonly<{ describe(ref: QualifiedConnectedAccountRef['service']): ConnectedAccountEstablishedContribution | null }>;
  resolveConnectedAccountRuntime?(ref: QualifiedConnectedAccountRef['service']): Promise<(ConnectedAccountEstablishedContribution & Readonly<{ runtime: object }>) | null>;
  connectedAccountRuntimeInvoker?: ConnectedAccountEstablishedRuntimeInvoker<TQuota>;
}>;
type ConnectedAccountEstablishedContribution = Readonly<{
  ref: QualifiedConnectedAccountRef['service']; descriptor: import('@happier-dev/protocol').PluginConnectedAccountDescriptorContributionV2;
  occurrenceId: string; sourceCustody: ConnectedAccountSourceCustodyV1; isCurrent(): boolean;
}>;
type MaybePromise<T> = T | Promise<T>;
type ConnectedAccountCredentialReader =
  ConnectedAccountRuntimeEstablishedInvocation['context']['credentials'];

export type ConnectedAccountCredentialSnapshotReader = (input: Readonly<{ ref: QualifiedConnectedAccountRef; requestPurpose?: 'connected-accounts:qualification' | 'connected-accounts:purpose-binding'; signal?: AbortSignal }>) => Promise<QualifiedConnectedAccountCredentialSnapshotV4 | null>;
type CredentialSnapshotReader = ConnectedAccountCredentialSnapshotReader;
export type ConnectedAccountConfigurationSnapshotReader = (input: Readonly<{ target: Readonly<{ kind: 'account'; ref: QualifiedConnectedAccountRef }>; requestPurpose?: 'connected-accounts:qualification' | 'connected-accounts:purpose-binding'; signal?: AbortSignal }>) => Promise<QualifiedConnectedAccountConfigurationSnapshotV4 | null>;
type ConfigurationSnapshotReader = ConnectedAccountConfigurationSnapshotReader;
type QualifiedConnectedAccountCredentialSnapshotV4 = ReturnType<
  typeof QualifiedConnectedAccountCredentialSnapshotV4Schema.parse
>;
type RevisionedQualifiedConnectedAccountCredentialSnapshotV4 = Extract<
  QualifiedConnectedAccountCredentialSnapshotV4,
  { revisionSemantics: 'revisioned' }
>;
type CredentialMaterialSnapshotV4 = RevisionedQualifiedConnectedAccountCredentialSnapshotV4
  & Readonly<{ authenticationModeId: string }>;
type RevisionedQualifiedConnectedAccountConfigurationSnapshotV4 = Extract<
  QualifiedConnectedAccountConfigurationSnapshotV4,
  { revisionSemantics: 'revisioned' }
>;

export type QualifiedConnectedAccountMaterialSnapshot = Readonly<{
  accessOnlyExport?: import('@happier-dev/protocol').PluginConnectedAccountAccessOnlyExportV1;
  directExportFailure?: ConnectedAccountDirectExportProjectionV1['directExportFailure'];
  directExport?: import('@happier-dev/protocol').PluginConnectedAccountDirectExportV2;
  credential: QualifiedConnectedAccountCredentialPayloadV1;
  configuration: Readonly<{
    values: Readonly<Record<string, JsonValue>>;
    secretValues: Readonly<Record<string, string>>;
  }> | null;
  authenticationModeId: string;
  credentialRevision: ConnectedServiceCredentialRevisionV1;
  configurationRevision: string | null;
  serviceConfigurationFingerprint?: string;
  /** Present when credential keys are Saved Secret held; changes when one of those records rotates. */
  credentialSecretFingerprint?: string;
  contributionContractVersion: string;
  isCurrent(): Promise<boolean>;
}>;

export type QualifiedConnectedAccountScheduledOperationOptions = Readonly<{
  expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
  expectedConfigurationRevision?: string | null;
  beforeInvoke?: (basis: Pick<QualifiedConnectedAccountEstablishedInvocationBasis,
    'credentialRevision' | 'credentialConfigurationRevision' | 'isCurrent'>) => MaybePromise<void | 'basis-unchanged'>;
  signal?: AbortSignal;
}>;
export type QualifiedConnectedAccountScheduledReceipt<K extends 'status' | 'quota', TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> = Readonly<{
  result: ConnectedAccountRuntimeEstablishedResult<Extract<ConnectedAccountRuntimeEstablishedOperation, { kind: K }>, TQuota>;
  basis: QualifiedConnectedAccountEstablishedInvocationBasis;
}>;

export type QualifiedConnectedAccountCredentialSeal = (plaintext: unknown) => QualifiedConnectedAccountCredentialSnapshotV4['content'];

export type QualifiedConnectedAccountEstablishedRuntimeOwner<TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> = Readonly<{
  prepareScopeChange: PrepareConnectedAccountScopeChange;
  /** One due-account preparation; each operation retains its independent effect guards. */
  invokeScheduledWithReceipts(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
    status?: QualifiedConnectedAccountScheduledOperationOptions;
    quota?: QualifiedConnectedAccountScheduledOperationOptions & Readonly<{
      assertProviderCallAllowed?: () => void;
    }>;
  }>): Promise<Readonly<{
    status?: PromiseSettledResult<QualifiedConnectedAccountScheduledReceipt<'status', TQuota>>;
    quota?: PromiseSettledResult<QualifiedConnectedAccountScheduledReceipt<'quota', TQuota>>;
  }>>;
  /** MCP challenges update the grant's configuration through its incumbent CAS owner, never its tokens. */
  recordScopeChallenge(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    expectedCredentialRevision: ConnectedServiceCredentialRevisionV1;
    requiredScopes: readonly string[];
    signal?: AbortSignal;
  }>): Promise<RequestAuthFailureOutcomeV1>;
  /** Account-scoped connection identity, independent of renewable bearer material. */
  readCredentialConfigurationRevision(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<string | null>;
  /**
   * Host-private currentness read for the request-auth broker. It exposes no credential content
   * and does not invoke a plugin runtime.
   */
  readCredentialRevision(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<ConnectedServiceCredentialRevisionV1>;
  /**
   * Host-private projection of the incumbent configured-origin owner for one
   * exact account. It returns bounded, unique, host-normalized, credential-free
   * origins, exposes no credential or configuration content, selects no
   * preferred origin, and does not invoke a plugin runtime.
   */
  readConfiguredEndpoints(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<readonly ConnectedAccountConfiguredEndpoint[]>;
  /** Reads one exact source-owned credential/configuration snapshot for direct delivery. */
  readMaterialSnapshot(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<QualifiedConnectedAccountMaterialSnapshot>;
  /** Provider-free capability and admitted source basis for host usage initialization. */
  readQuotaSourceSnapshot(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    credentialRevision: string;
    configurationRevision: string | null;
    accountMode: 'plain' | 'e2ee';
    /** Completion publication consumes facts already returned by authentication. */
    operation?: 'quotaFetch' | 'completionPublication';
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    credentialRevision: string;
    credentialConfigurationRevision: string | null;
    isCurrent(): Promise<boolean>;
  }> | null>;
  /** Invokes the existing trusted contribution materializer over one opened,
   * recipient-scoped Team snapshot without creating a recipient source row. */
  invokeDirectMaterial<TOperation extends Extract<
    ConnectedAccountRuntimeEstablishedOperation,
    { kind: 'materialize' }
  >>(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    sourceVersion: string;
    material: Extract<TeamCredentialDirectMaterialPayloadV1['material'], { kind: 'qualified_connected_account' }>;
    operation: TOperation;
    isCurrent(): boolean | Promise<boolean>;
    /** Host-private: the secret values this materialization could write, for Session transcript redaction. */
    observeMaterializationSecretValues?: (values: readonly string[]) => void;
    signal?: AbortSignal;
  }>): Promise<ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>>;
  invokeWithReceipt<TOperation extends ConnectedAccountRuntimeEstablishedOperation>(
    input: Readonly<{
      account: QualifiedConnectedAccountRef;
      operation: TOperation;
      assertConfiguredOrigin?: ConnectedAccountConfiguredOriginAssertion;
      acceptedCredentialKinds?: readonly ConnectedServiceCredentialKind[];
      /** Host-private callback fence; never a public plugin capability field. */
      expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
      expectedConfigurationRevision?: string | null;
      assertEffectfulOperationAllowed?: () => void;
      /** Synchronous quota admission at the provider leaf, after all preparation awaits. */
      assertProviderCallAllowed?: () => void;
      /** Lets the host establish usage before provider work under the admitted source basis. */
      /** Storage the host admitted for this refresh before taking its lock; seals the replacement without another read. */
      sealCredential?: QualifiedConnectedAccountCredentialSeal;
      beforeInvoke?: QualifiedConnectedAccountScheduledOperationOptions['beforeInvoke'];
      signal?: AbortSignal;
    }>,
  ): Promise<Readonly<{
    result: ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    basis: QualifiedConnectedAccountEstablishedInvocationBasis;
  }>>;
  invoke<TOperation extends ConnectedAccountRuntimeEstablishedOperation>(
    input: Readonly<{
      account: QualifiedConnectedAccountRef;
      operation: TOperation;
      /** Host-private callback fence; never a public plugin capability field. */
      expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
      expectedConfigurationRevision?: string | null;
      assertEffectfulOperationAllowed?: () => void;
      signal?: AbortSignal;
    }>,
  ): Promise<ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>>;
}>;

export type QualifiedConnectedAccountEstablishedInvocationBasis = Readonly<{
  credentialRevision: string;
  /** Host-private public configuration strings, excluding actual secret collisions. */
  materializationPublicValues?: readonly string[];
  /** Host-private secret values the materialization could write (env, headers, files), for transcript redaction. */
  materializationSecretValues?: readonly string[];
  credentialHealth?: QualifiedConnectedAccountCredentialSnapshotV4['health'] | null;
  credentialDisplayName?: string;
  credentialProviderIdentity?: QualifiedConnectedAccountCredentialSnapshotV4['metadata']['providerIdentity'];
  credentialConfigurationRevision: string | null;
  runtimeConfigurationRevision: string;
  occurrenceId: string;
  sourceCustody: ConnectedAccountSourceCustodyV1;
  isCurrent(): boolean;
  /** Freshly admits the captured Account mode before sealing a staged replacement. */
  prepareCredentialReplacement(
    mutation: QualifiedConnectedAccountCredentialMutationPreparationInput,
  ): MaybePromise<QualifiedConnectedAccountCredentialReplacementPreparation>;
}>;

export type QualifiedConnectedAccountCredentialMutationPreparationInput =
  Readonly<{
    set: Readonly<Record<string, string>>;
    delete: readonly string[];
    metadata?: Readonly<{
      kind?: QualifiedConnectedAccountCredentialSnapshotV4['metadata']['kind'];
      providerIdentity?: QualifiedConnectedAccountCredentialSnapshotV4['metadata']['providerIdentity'];
      displayName?: string;
      scopes?: readonly string[];
    }>;
  }>;

export type QualifiedConnectedAccountCredentialReplacementPreparation =
  Readonly<{
    authenticationModeId: string;
    content: QualifiedConnectedAccountCredentialSnapshotV4['content'];
    metadata: QualifiedConnectedAccountCredentialSnapshotV4['metadata'];
    directExportContract?: ConnectedAccountDirectExportProjectionV1['directExportContract'];
    contributionContractVersion?: string;
  }>;

// Persist the declared contract, never the process-local occurrence used by runtime fences.
function connectedAccountContributionContractVersion(
  contribution: Pick<ConnectedAccountEstablishedContribution, 'ref' | 'descriptor'>,
): string {
  return computeCanonicalDomainSeparatedDigest('happier.connected-account-contribution-contract.v1', [
    createCanonicalJsonSigningInput({ ref: contribution.ref, descriptor: contribution.descriptor }),
  ]);
}

function sameService(
  left: QualifiedConnectedAccountRef['service'],
  right: QualifiedConnectedAccountRef['service'],
): boolean {
  return left.pluginId === right.pluginId && left.localId === right.localId;
}

function accountTarget(account: QualifiedConnectedAccountRef) {
  return Object.freeze({
    kind: 'account' as const,
    ref: Object.freeze({
      service: Object.freeze({ ...account.service }),
      accountId: account.accountId,
    }),
  });
}

function configurationTarget(
  account: QualifiedConnectedAccountRef,
  mode: PluginConnectedAccountAuthenticationModeV2,
): Exclude<ConnectedAccountConfigurationTarget, { kind: 'attempt' }> {
  const descriptorConfiguration =
    'configuration' in mode ? mode.configuration : undefined;
  if (!descriptorConfiguration || descriptorConfiguration.scope === 'service') {
    return Object.freeze({
      kind: 'service',
      service: Object.freeze({ ...account.service }),
      modeId: mode.id,
    });
  }
  return Object.freeze({
    kind: 'account',
    account: Object.freeze({
      service: Object.freeze({ ...account.service }),
      accountId: account.accountId,
    }),
    modeId: mode.id,
  });
}




function assertCredentialSnapshotIdentity(
  snapshot: QualifiedConnectedAccountCredentialSnapshotV4,
  account: QualifiedConnectedAccountRef,
): void {
  if (!sameQualifiedConnectedAccountRef(snapshot.ref, account)) {
    throw new QualifiedConnectedAccountMaterialError('credential_snapshot_identity_mismatch', 'Connected-account credential snapshot does not match the exact qualified account');
  }
}

function assertConfigurationSnapshotIdentity(
  snapshot: QualifiedConnectedAccountConfigurationSnapshotV4,
  account: QualifiedConnectedAccountRef,
): void {
  if (
    snapshot.target.kind !== 'account'
    || !sameQualifiedConnectedAccountRef(snapshot.target.ref, account)
  ) {
    throw new QualifiedConnectedAccountMaterialError('configuration_snapshot_identity_mismatch', 'Connected-account configuration snapshot does not match the exact qualified account');
  }
}

function requireRevisionedCredentialSnapshot(
  snapshot: QualifiedConnectedAccountCredentialSnapshotV4,
): asserts snapshot is RevisionedQualifiedConnectedAccountCredentialSnapshotV4 {
  if (snapshot.revisionSemantics !== 'revisioned') {
    throw new QualifiedConnectedAccountMaterialError('credential_snapshot_unfenced', 'Connected-account credential snapshot is unfenced');
  }
}

function requireCredentialAuthenticationMode(
  snapshot: RevisionedQualifiedConnectedAccountCredentialSnapshotV4,
): asserts snapshot is CredentialMaterialSnapshotV4 {
  if (!snapshot.authenticationModeId) {
    throw new QualifiedConnectedAccountMaterialError('credential_authentication_mode_unavailable', 'Connected-account authentication mode is unavailable in the current descriptor');
  }
}

function requireRevisionedConfigurationSnapshot(
  snapshot: QualifiedConnectedAccountConfigurationSnapshotV4,
): asserts snapshot is RevisionedQualifiedConnectedAccountConfigurationSnapshotV4 {
  if (snapshot.revisionSemantics !== 'revisioned') {
    throw new QualifiedConnectedAccountMaterialError('configuration_snapshot_unfenced', 'Connected-account configuration snapshot is unfenced');
  }
}

function assertSnapshotPair(input: Readonly<{
  credential: RevisionedQualifiedConnectedAccountCredentialSnapshotV4;
  configuration: RevisionedQualifiedConnectedAccountConfigurationSnapshotV4 | null;
}>): void {
  const { credential, configuration } = input;
  if (credential.configurationRevision === null) {
    if (configuration !== null) {
      throw new QualifiedConnectedAccountMaterialError('credential_snapshot_revision_mismatch', 'Connected-account snapshot revisions do not describe one exact account state');
    }
    return;
  }
  if (
    configuration === null
    || configuration.credentialRevision !== credential.credentialRevision
    || configuration.configurationRevision !== credential.configurationRevision
    || configuration.authenticationModeId !== credential.authenticationModeId
  ) {
    throw new QualifiedConnectedAccountMaterialError('credential_snapshot_revision_mismatch', 'Connected-account snapshot revisions do not describe one exact account state');
  }
}

async function resolveDirectMaterialConfiguration(
  record: ConnectedAccountConfigurationRecord | null,
  secrets: Pick<ConnectedAccountConfigurationSecrets, 'read' | 'readMaterial'>,
  signal?: AbortSignal,
): Promise<Readonly<{
  configuration: QualifiedConnectedAccountMaterialSnapshot['configuration'];
  fingerprints: readonly string[];
}>> {
  if (record === null) return { configuration: null, fingerprints: [] };
  const secretValues: Record<string, string> = { ...(record.secretValues ?? {}) };
  const fingerprints: string[] = [];
  for (const [fieldId, secretId] of Object.entries(record.secretRefs).sort(([left], [right]) => left.localeCompare(right))) {
    assertNotAborted(signal);
    const resolved = await secrets.readMaterial?.(secretId, signal ? { signal } : undefined);
    if (!resolved) {
      throw new QualifiedConnectedAccountMaterialError('configuration_secret_unavailable', 'Connected-account configuration secret is unavailable');
    }
    secretValues[fieldId] = resolved.value;
    fingerprints.push(fieldId, resolved.fingerprint);
  }
  assertNotAborted(signal);
  return Object.freeze({
    configuration: Object.freeze({
      values: Object.freeze({ ...record.values }),
      secretValues: Object.freeze(secretValues),
    }),
    fingerprints: Object.freeze(fingerprints),
  });
}

type CredentialSecretReader = Pick<ConnectedAccountConfigurationSecrets, 'admit' | 'read' | 'readMaterial'>;

/** One Saved Secret held key, read when a consumer asks for it. */
async function readCredentialSecret(reference: string, secrets: CredentialSecretReader, signal?: AbortSignal): Promise<string> {
  const options = signal ? { signal } : undefined;
  const admitted = await secrets.admit([reference], options) ?? secrets;
  const value = await admitted.read(reference, options);
  if (typeof value !== 'string') throw new QualifiedConnectedAccountCredentialSecretUnavailableError();
  return value;
}

export function createConnectedAccountEstablishedRuntimeOwner<
  TQuota extends ConnectedAccountRuntimeQuotaBase,
  TRegistry extends ConnectedAccountEstablishedRuntimeRegistry<TQuota>,
>(params: Readonly<{
  reloadController: Readonly<{
    acquireRuntimeRegistry(): Promise<Readonly<{ registry: TRegistry; release(): Promise<void> }>>;
    isRuntimeRegistryCurrent(registry: TRegistry): boolean;
  }>;
  readScope: ConnectedAccountEstablishedReadScope;
  isAccountRuntimeCurrent?: (signal?: AbortSignal) => Promise<boolean>;
  runAccountOperation?: <T>(operation: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
  getAccountEncryptionMode(signal?: AbortSignal, options?: Readonly<{ usage?: 'fresh-authority' }>): Promise<ConnectedServiceAccountEncryptionMode>;
  readCredential: CredentialSnapshotReader;
  readConfiguration: ConfigurationSnapshotReader;
  /** Derived export publication is independent of credential availability. */
  onExportProjectionPublicationFailure?(error: unknown): void;
  publishCredentialHealth?: (input: Readonly<{
    patch: ReturnType<typeof import('@happier-dev/protocol/connect/qualifiedConnectedAccountsV4').QualifiedConnectedAccountCredentialHealthPatchV4Schema.parse>;
    signal?: AbortSignal;
  }>) => Promise<Readonly<{ credentialRevision: string; configurationRevision: string | null }>>;
  configuration: Readonly<{ read(target: ConnectedAccountConfigurationTarget): Promise<ConnectedAccountConfigurationRecord | null>; secrets: ConnectedAccountConfigurationSecrets }>;
  configurationOwner?: ConnectedAccountConfigurationOwner;
  /** The host's incumbent metadata-only credential CAS coordinator. */
  enrichCredentialContext?(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    expectedCredentialRevision: ConnectedServiceCredentialRevisionV1;
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    status: 'enriched' | 'unchanged' | 'unavailable';
    diagnostic?: Readonly<{ code: string; message?: string }>;
  }>>;
  /** Opens selected content, awaiting recovery history when needed. */
  openContent(input: Readonly<{ kind: 'credential' | 'configuration'; accountMode: 'plain' | 'e2ee'; envelope: QualifiedConnectedAccountCredentialSnapshotV4['content']; signal?: AbortSignal }>): unknown;
  sealCredentialContent(accountMode: 'plain' | 'e2ee', plaintext: unknown, signal?: AbortSignal):
    QualifiedConnectedAccountCredentialSnapshotV4['content'] | Promise<QualifiedConnectedAccountCredentialSnapshotV4['content']>;
  observePhase?: ConnectedAccountEstablishedPhaseObserver;
}>): QualifiedConnectedAccountEstablishedRuntimeOwner<TQuota> & Readonly<{
  /** Metadata-only startup/reload publication, independent of credential opening and provider activation. */
  refreshExportProjection(input: Readonly<{ account: QualifiedConnectedAccountRef; signal?: AbortSignal }>): Promise<void>;
}> {
  const observeMaterializationPhase: ConnectedAccountEstablishedPhaseObserver = params.observePhase ?? (async (_phase, work) => work());
  const {
    isAccountRuntimeCurrent,
    assertAccountRuntimeCurrent,
    runMaterialization,
    runCurrentAccountRead,
    runIndependentAccountRead,
    shareMaterializationOperation,
  } = params.readScope;
  const ownerScopeIdentity = {};
  const credentialSnapshotReader =
    params.readCredential;
  const readCredential: CredentialSnapshotReader = (input) => observeMaterializationPhase(
    'established_credential_read', () => runCurrentAccountRead(() => credentialSnapshotReader(input), input.signal),
  );
  const configurationSnapshotReader =
    params.readConfiguration;
  const readConfiguration: ConfigurationSnapshotReader = (input) => observeMaterializationPhase(
    'established_configuration_read', () => runCurrentAccountRead(() => configurationSnapshotReader(input), input.signal),
  );
  async function readExactSnapshots(
    account: QualifiedConnectedAccountRef,
    signal?: AbortSignal,
  ): Promise<Readonly<{
    credential: RevisionedQualifiedConnectedAccountCredentialSnapshotV4;
    configuration: RevisionedQualifiedConnectedAccountConfigurationSnapshotV4 | null;
  }>> {
    assertNotAborted(signal);
    const credential = await readCredential({
      ref: account,
      requestPurpose: 'connected-accounts:purpose-binding',
      signal,
    });
    assertNotAborted(signal);
    if (!credential) {
      throw new QualifiedConnectedAccountMaterialError('credential_snapshot_unavailable', 'Connected-account credential snapshot is unavailable');
    }
    assertCredentialSnapshotIdentity(credential, account);
    requireRevisionedCredentialSnapshot(credential);
    const configuration = credential.configurationRevision === null
      ? null
      : await readConfiguration({
          target: accountTarget(account),
          requestPurpose: 'connected-accounts:purpose-binding',
          signal,
        });
    assertNotAborted(signal);
    if (configuration) {
      assertConfigurationSnapshotIdentity(configuration, account);
      requireRevisionedConfigurationSnapshot(configuration);
    }
    assertSnapshotPair({ credential, configuration });
    return Object.freeze({ credential, configuration });
  }

  async function publishExportProjection(
    snapshot: RevisionedQualifiedConnectedAccountCredentialSnapshotV4,
    exportProjection: ConnectedAccountDirectExportProjectionV1,
    signal?: AbortSignal,
  ): Promise<void> {
    const previous = snapshot.exportProjection;
    if (!params.publishCredentialHealth
      || (previous?.directExportContract === exportProjection.directExportContract
        && previous.contributionContractVersion === exportProjection.contributionContractVersion
        && previous.directExportFailure?.code === exportProjection.directExportFailure?.code
        && previous.directExportFailure?.message === exportProjection.directExportFailure?.message)
      || (!previous && exportProjection.directExportContract === null)) return;
    try {
      const result = await params.publishCredentialHealth({ patch: {
        ref: snapshot.ref, expectedCredentialRevision: snapshot.credentialRevision,
        expectedConfigurationRevision: snapshot.configurationRevision,
        health: snapshot.health ?? { v: 1, status: 'connected', reconnectRequired: false }, exportProjection,
      }, signal });
      if (result.credentialRevision !== snapshot.credentialRevision
        || result.configurationRevision !== snapshot.configurationRevision) {
        throw new Error('Connected-account export projection settled against a different credential basis');
      }
    } catch (error) {
      // Home retains its previous projection. Personal acquisition and status
      // consume the credential authority, independently of this derived write.
      params.onExportProjectionPublicationFailure?.(error);
    }
  }

  async function refreshColdExportProjection(snapshot: RevisionedQualifiedConnectedAccountCredentialSnapshotV4, signal?: AbortSignal): Promise<void> {
    if (!params.publishCredentialHealth) return;
    const lease = await params.reloadController.acquireRuntimeRegistry();
    try {
      const contribution = lease.registry.connectedAccountContributions?.describe(snapshot.ref.service);
      if (!contribution || !contribution.isCurrent() || !params.reloadController.isRuntimeRegistryCurrent(lease.registry)) return;
      const mode = contribution.descriptor.authentication.modes.find(candidate => candidate.id === snapshot.authenticationModeId);
      const directExportContract = mode ? resolveConnectedAccountDirectExportContractV1(mode, snapshot.metadata.kind) : null;
      await publishExportProjection(snapshot,
        declarationExportProjection(snapshot, directExportContract, connectedAccountContributionContractVersion(contribution)), signal);
    } finally { await lease.release(); }
  }

  function declarationExportProjection(
    snapshot: RevisionedQualifiedConnectedAccountCredentialSnapshotV4,
    directExportContract: ConnectedAccountDirectExportProjectionV1['directExportContract'],
    contributionContractVersion: string,
  ): ConnectedAccountDirectExportProjectionV1 {
    // Metadata publication cannot supersede a material acquisition's evaluated failure.
    return { directExportContract, contributionContractVersion,
      ...(snapshot.exportProjection?.directExportContract === directExportContract
        && snapshot.exportProjection.directExportFailure
        ? { directExportFailure: snapshot.exportProjection.directExportFailure } : {}) };
  }

  async function readCredentialRevision(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<ConnectedServiceCredentialRevisionV1> {
    assertNotAborted(input.signal);
    const credential = await readCredential({
      ref: input.account,
      requestPurpose: 'connected-accounts:qualification',
      signal: input.signal,
    });
    assertNotAborted(input.signal);
    if (!credential) {
      throw new QualifiedConnectedAccountMaterialError('credential_snapshot_unavailable', 'Connected-account credential snapshot is unavailable');
    }
    assertCredentialSnapshotIdentity(credential, input.account);
    requireRevisionedCredentialSnapshot(credential);
    return credential.credentialRevision;
  }

  async function readCredentialConfigurationRevision(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<string | null> {
    const snapshots = await readExactSnapshots(input.account, input.signal);
    return snapshots.credential.configurationRevision;
  }

  async function readMaterialSnapshot(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>, prepareDirectExport = true): Promise<QualifiedConnectedAccountMaterialSnapshot> {
    assertNotAborted(input.signal);
    const accountMode = await runCurrentAccountRead(() => params.getAccountEncryptionMode(input.signal), input.signal);
    if (accountMode === 'unknown') {
      throw new QualifiedConnectedAccountMaterialError('account_encryption_mode_unavailable', 'Connected-account account encryption mode is unavailable');
    }
    const resolvedAccountMode: Exclude<ConnectedServiceAccountEncryptionMode, 'unknown'> = accountMode;
    let snapshots = await readExactSnapshots(input.account, input.signal);
    requireCredentialAuthenticationMode(snapshots.credential);
    const authenticationModeId = snapshots.credential.authenticationModeId;
    const openCredential = async (snapshot: typeof snapshots.credential) => parseQualifiedConnectedAccountCredentialPlaintextV1({
      ref: input.account,
      authenticationModeId,
      metadata: snapshot.metadata,
      plaintext: await params.openContent({
        kind: 'credential',
        accountMode,
        envelope: snapshot.content,
        signal: input.signal,
      }),
    });
    let storedCredential = await openCredential(snapshots.credential);
    let resolvedCredential = await resolveCredentialSecrets(storedCredential, params.configuration.secrets, input.signal);
    let credential = resolvedCredential.credential;
    const registryLease = await params.reloadController.acquireRuntimeRegistry();
    let contributionContractVersion: string;
    let contributionOccurrenceId: string;
    let mode: PluginConnectedAccountAuthenticationModeV2;
    let sourceCustody: ConnectedAccountSourceCustodyV1;
    let isContributionCurrent: () => boolean;
    try {
      const contribution = registryLease.registry.connectedAccountContributions?.describe(input.account.service);
      const selectedMode = contribution?.descriptor.authentication.modes.find((candidate) => candidate.id === authenticationModeId);
      if (!contribution || !selectedMode || !contribution.isCurrent()
        || !params.reloadController.isRuntimeRegistryCurrent(registryLease.registry)) {
        throw new QualifiedConnectedAccountMaterialError(
          'connected_account_runtime_not_current',
          'Connected-account contribution contract is unavailable',
        );
      }
      contributionContractVersion = connectedAccountContributionContractVersion(contribution);
      contributionOccurrenceId = contribution.occurrenceId;
      mode = selectedMode;
      sourceCustody = contribution.sourceCustody;
      isContributionCurrent = () => contribution.isCurrent()
        && params.reloadController.isRuntimeRegistryCurrent(registryLease.registry);
    } finally {
      await registryLease.release();
    }
    const directExportContract = resolveConnectedAccountDirectExportContractV1(mode, snapshots.credential.metadata.kind);
    const exportDeclaration = resolveConnectedAccountExportDeclarationV1(mode, snapshots.credential.metadata.kind);
    const { accessOnlyExport } = exportDeclaration;
    const expiryUnavailable = () => accessOnlyExport !== undefined
      && readConnectedAccountAccessOnlyExpiryMsV1(accessOnlyExport, credential) === null;
    let enrichmentDiagnostic: Readonly<{ code: string; message?: string }> | undefined;
    if (prepareDirectExport && expiryUnavailable() && params.enrichCredentialContext) {
      const enrichment = await params.enrichCredentialContext({ account: input.account,
        expectedCredentialRevision: snapshots.credential.credentialRevision, signal: input.signal });
      enrichmentDiagnostic = enrichment.diagnostic;
      if (enrichment.status === 'enriched') {
        const enrichedSnapshots = await readExactSnapshots(input.account, input.signal);
        requireCredentialAuthenticationMode(enrichedSnapshots.credential);
        if (enrichedSnapshots.credential.authenticationModeId !== authenticationModeId) {
          throw new Error('Connected-account authentication mode changed during context enrichment');
        }
        snapshots = enrichedSnapshots;
        storedCredential = await openCredential(enrichedSnapshots.credential);
        resolvedCredential = await resolveCredentialSecrets(storedCredential, params.configuration.secrets, input.signal);
        credential = resolvedCredential.credential;
      }
    }
    const previousDirectExportFailure = snapshots.credential.exportProjection?.directExportContract === directExportContract
      ? snapshots.credential.exportProjection.directExportFailure : undefined;
    const failureMessage = enrichmentDiagnostic?.code === 'access_only_expiry_unavailable'
      ? enrichmentDiagnostic.message : previousDirectExportFailure?.message;
    const directExportFailure = prepareDirectExport && expiryUnavailable()
      ? { code: 'access_only_expiry_unavailable' as const,
        ...(failureMessage ? { message: failureMessage } : {}) }
      : !prepareDirectExport ? previousDirectExportFailure : undefined;
    const exportProjection: ConnectedAccountDirectExportProjectionV1 = {
      directExportContract,
      contributionContractVersion,
      ...(directExportFailure ? { directExportFailure } : {}),
    };
    await publishExportProjection(snapshots.credential, exportProjection, input.signal);
    const target = configurationTarget(input.account, mode);
    const descriptorConfiguration = 'configuration' in mode ? mode.configuration : undefined;
    async function readConfigurationRecord(current: Awaited<ReturnType<typeof readExactSnapshots>>) {
      if (target.kind !== 'account' && current.configuration !== null) {
        throw new Error('Connected-account configuration sidecar does not match its descriptor scope');
      }
      return target.kind === 'service'
        ? descriptorConfiguration ? await params.configuration.read(target) : null
        : current.configuration === null ? null
          : parseConnectedAccountConfigurationRecordContent(await params.openContent({
              kind: 'configuration', accountMode: resolvedAccountMode,
              envelope: current.configuration.configurationContent,
              signal: input.signal,
            }), current.configuration.configurationRevision);
    }
    const configurationOwner = params.configurationOwner ?? createConnectedAccountConfigurationOwner({
      read: async () => readConfigurationRecord(await readExactSnapshots(input.account, input.signal)),
      replace: async () => ({ status: 'unavailable', code: 'connected_account_configuration_read_only' }),
      destroyAttempt: async () => {},
      secrets: params.configuration.secrets,
      isRuntimeCurrent: () => isContributionCurrent(),
    });
    async function resolveConfiguration(current: Awaited<ReturnType<typeof readExactSnapshots>>) {
      const record = await readConfigurationRecord(current);
      if (!descriptorConfiguration) return { configuration: null, serviceConfigurationFingerprint: undefined };
      // Use the ordinary configuration owner for required fields, defaults and
      // reference admission before creating the read-only direct projection.
      const admitted = await configurationOwner.admit({
        intent: 'reconnect', service: input.account.service, account: input.account,
        mode, occurrenceId: contributionOccurrenceId, sourceCustody,
        ...(record ? { expectedConfigurationRevision: record.revision }
          : target.kind === 'account' ? { established: { record } } : {}),
      });
      if (admitted.status !== 'ready' || (record && admitted.snapshot.revision !== record.revision)) {
        throw new Error('Connected-account established configuration is unavailable');
      }
      if (!record) return { configuration: null, serviceConfigurationFingerprint: undefined };
      const resolved = await resolveDirectMaterialConfiguration(
        { ...record, values: admitted.snapshot.values }, admitted.secretReader ?? params.configuration.secrets, input.signal,
      );
      return {
        configuration: resolved.configuration,
        ...(target.kind === 'service' && descriptorConfiguration ? {
          serviceConfigurationFingerprint: computeCanonicalDomainSeparatedDigest(
            'happier.team-credential-service-configuration.v1',
            [record?.revision ?? 'unconfigured', ...resolved.fingerprints],
          ),
        } : {}),
      };
    }
    const resolvedConfiguration = await resolveConfiguration(snapshots);
    const { configuration } = resolvedConfiguration;
    const current = await readExactSnapshots(input.account, input.signal);
    if (
      current.credential.credentialRevision
        !== snapshots.credential.credentialRevision
      || current.credential.configurationRevision
        !== snapshots.credential.configurationRevision
      || current.credential.authenticationModeId
        !== snapshots.credential.authenticationModeId
    ) {
      throw new QualifiedConnectedAccountMaterialError(
        'credential_snapshot_revision_mismatch',
        'Connected-account material source changed during snapshot resolution',
      );
    }
    assertNotAborted(input.signal);
    return Object.freeze({
      credential,
      configuration,
      ...(directExportFailure ? { directExportFailure } : {}),
      ...exportDeclaration,
      authenticationModeId,
      credentialRevision: snapshots.credential.credentialRevision,
      configurationRevision: snapshots.credential.configurationRevision,
      ...(resolvedConfiguration.serviceConfigurationFingerprint ? {
        serviceConfigurationFingerprint: resolvedConfiguration.serviceConfigurationFingerprint,
      } : {}),
      ...(resolvedCredential.fingerprints.length ? {
        credentialSecretFingerprint: computeCanonicalDomainSeparatedDigest(
          'happier.connected-account-credential-secret-records.v1', [...resolvedCredential.fingerprints]),
      } : {}),
      contributionContractVersion,
      async isCurrent(): Promise<boolean> {
        if (input.signal?.aborted) return false;
        try {
          return await runMaterialization(async () => {
            const latest = await readExactSnapshots(input.account, input.signal);
            if (
              latest.credential.credentialRevision
                !== snapshots.credential.credentialRevision
              || latest.credential.configurationRevision
                !== snapshots.credential.configurationRevision
              || latest.credential.authenticationModeId !== authenticationModeId
            ) {
              return false;
            }
            const latestConfiguration = await resolveConfiguration(latest);
            if (JSON.stringify(latestConfiguration) !== JSON.stringify(resolvedConfiguration)) {
              return false;
            }
            if (resolvedCredential.fingerprints.length > 0) {
              const latestCredential = await resolveCredentialSecrets(storedCredential, params.configuration.secrets, input.signal);
              if (JSON.stringify(latestCredential.fingerprints) !== JSON.stringify(resolvedCredential.fingerprints)) return false;
            }
            const latestRegistryLease = await params.reloadController.acquireRuntimeRegistry();
            try {
              const latestContribution = latestRegistryLease.registry.connectedAccountContributions?.describe(
                input.account.service,
              );
              return Boolean(
                latestContribution
                && latestContribution.occurrenceId === contributionOccurrenceId
                && latestContribution.isCurrent()
                && params.reloadController.isRuntimeRegistryCurrent(latestRegistryLease.registry),
              );
            } finally {
              await latestRegistryLease.release();
            }
          }, input.signal);
        } catch {
          return false;
        }
      },
    });
  }

  async function invokeWithReceipt<
    TOperation extends ConnectedAccountRuntimeEstablishedOperation,
  >(
    input: Readonly<{
      account: QualifiedConnectedAccountRef;
      operation: TOperation;
      /** Host-private callback fence; never a public plugin capability field. */
      expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
      expectedConfigurationRevision?: string | null;
      assertEffectfulOperationAllowed?: () => void;
      assertProviderCallAllowed?: () => void;
      assertConfiguredOrigin?: ConnectedAccountConfiguredOriginAssertion;
      acceptedCredentialKinds?: readonly ConnectedServiceCredentialKind[];
      sealCredential?: QualifiedConnectedAccountCredentialSeal;
      beforeInvoke?: QualifiedConnectedAccountScheduledOperationOptions['beforeInvoke'];
      signal?: AbortSignal;
    }>,
    scheduledInitial?: ReturnType<typeof readExactSnapshots>,
  ): Promise<Readonly<{
    result: ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    basis: QualifiedConnectedAccountEstablishedInvocationBasis;
  }>> {
      assertNotAborted(input.signal);
      const accountMode = await observeMaterializationPhase('established_account_mode',
        () => runCurrentAccountRead(() => params.getAccountEncryptionMode(input.signal), input.signal));
      if (accountMode === 'unknown') {
        throw new QualifiedConnectedAccountMaterialError('account_encryption_mode_unavailable', 'Connected-account account encryption mode is unavailable');
      }
      const initial = await (scheduledInitial
        ?? (input.operation.kind === 'materialize' && shareMaterializationOperation
          ? shareMaterializationOperation(
              ownerScopeIdentity,
              `snapshots\0${input.account.service.pluginId}\0${input.account.service.localId}\0${input.account.accountId}`,
              () => observeMaterializationPhase('established_snapshots', () => readExactSnapshots(input.account, input.signal)),
            )
          : observeMaterializationPhase('established_snapshots', () => readExactSnapshots(input.account, input.signal))));
      if (input.expectedConfigurationRevision !== undefined
        && initial.credential.configurationRevision !== input.expectedConfigurationRevision) {
        throw new Error('Connected-account configuration revision is no longer current');
      }
      const expectedCredentialRevision =
        input.expectedCredentialRevision ?? initial.credential.credentialRevision;
      if (
        input.expectedCredentialRevision !== undefined
        && initial.credential.credentialRevision !== input.expectedCredentialRevision
      ) {
        throw new QualifiedConnectedAccountMaterialError(
          'credential_snapshot_revision_mismatch',
          'Connected-account credential revision is no longer current',
        );
      }
      const authenticationModeId =
        initial.credential.authenticationModeId;
      if (readConnectedServiceCredentialKindRefusal(initial.credential.metadata.kind, input.acceptedCredentialKinds, 'provider')) {
        throw new QualifiedConnectedAccountMaterialError(
          'credential_authentication_mode_unavailable', 'Connected-account credential kind does not match the Provider declaration',
        );
      }
      let observedCredentialHealth = initial.credential.health ?? null;
      if (!authenticationModeId) {
        throw new Error(
          'Connected-account authentication mode is unavailable in the current descriptor',
        );
      }
      const lease = await observeMaterializationPhase('established_registry', () => params.reloadController.acquireRuntimeRegistry());
      try {
        if (!params.reloadController.isRuntimeRegistryCurrent(lease.registry)) {
          throw new Error('Connected-account runtime registry is no longer current');
        }
        const runtimeLease = await observeMaterializationPhase('established_runtime_resolution', () =>
          lease.registry.resolveConnectedAccountRuntime?.(input.account.service));
        const invoker = lease.registry.connectedAccountRuntimeInvoker;
        if (
          !runtimeLease
          || !invoker
          || !runtimeLease.isCurrent()
          || !sameService(runtimeLease.ref, input.account.service)
        ) {
          throw new Error('Connected-account established runtime is unavailable');
        }
        const mode = runtimeLease.descriptor.authentication.modes.find(
          (candidate) => candidate.id === authenticationModeId,
        );
        if (!mode) {
          throw new Error('Connected-account authentication mode is unavailable in the current descriptor');
        }
        const descriptorConfiguration =
          'configuration' in mode ? mode.configuration : undefined;
        if (
          initial.configuration
          && initial.configuration.authenticationModeId !== mode.id
        ) {
          throw new Error('Connected-account configuration authentication mode is stale');
        }
        if (descriptorConfiguration?.scope !== 'account' && initial.configuration !== null) {
          throw new Error(
            'Connected-account configuration sidecar does not match its descriptor scope',
          );
        }

        const exactConfigurationTarget = configurationTarget(
          input.account,
          mode,
        );
        const initialConfigurationRecord: ConnectedAccountConfigurationRecord | null = await observeMaterializationPhase(
          'established_configuration_record', async () =>
          exactConfigurationTarget.kind === 'account'
            ? initial.configuration
            ? parseConnectedAccountConfigurationRecordContent(
                await params.openContent({
                  kind: 'configuration',
                  accountMode,
                  envelope: initial.configuration.configurationContent,
                  signal: input.signal,
                }),
                initial.configuration.configurationRevision,
              )
              : null
            : descriptorConfiguration
              ? await params.configuration.read(exactConfigurationTarget)
              : null);
        if (input.assertConfiguredOrigin) {
          input.assertConfiguredOrigin(initialConfigurationRecord
            ? projectConnectedAccountConfiguredEndpoints({
                configuration: descriptorConfiguration, values: initialConfigurationRecord.values,
              })
            : []);
        }
        const credentialPayload = parseQualifiedConnectedAccountCredentialPlaintextV1({
          ref: input.account,
          authenticationModeId,
          metadata: initial.credential.metadata,
          plaintext: await params.openContent({
            kind: 'credential',
            accountMode,
            envelope: initial.credential.content,
            signal: input.signal,
          }),
        });
        const exportProjection = declarationExportProjection(initial.credential,
          resolveConnectedAccountDirectExportContractV1(mode, initial.credential.metadata.kind), connectedAccountContributionContractVersion(runtimeLease));
        if (input.operation.kind === 'materialize' && shareMaterializationOperation) {
          const projectionKey = `export\0${input.account.service.pluginId}\0${input.account.service.localId}\0${input.account.accountId}\0${JSON.stringify([initial.credential.credentialRevision, initial.credential.configurationRevision, exportProjection])}`;
          await shareMaterializationOperation(
            ownerScopeIdentity,
            projectionKey,
            () => publishExportProjection(initial.credential, exportProjection, input.signal),
          );
        } else {
          await publishExportProjection(initial.credential, exportProjection, input.signal);
        }
        const configurationOwner: ConnectedAccountConfigurationOwner =
          params.configurationOwner ?? createConnectedAccountConfigurationOwner({
            read: params.configuration.read,
            async replace() {
              return Object.freeze({
                status: 'unavailable' as const,
                code: 'connected_account_configuration_read_only',
              });
            },
            async destroyAttempt() {},
            secrets: params.configuration.secrets,
            isRuntimeCurrent: () => (
              params.reloadController.isRuntimeRegistryCurrent(lease.registry)
              && runtimeLease.isCurrent()
            ),
          });
        const admittedConfiguration = await observeMaterializationPhase('established_configuration', () => configurationOwner.admit({
          intent: 'reconnect',
          established: { record: initialConfigurationRecord },
          service: input.account.service,
          account: input.account,
          mode,
          occurrenceId: runtimeLease.occurrenceId,
          sourceCustody: runtimeLease.sourceCustody,
          ...(initialConfigurationRecord === null
            ? {}
            : {
                expectedConfigurationRevision:
                  initialConfigurationRecord.revision,
              }),
        }));
        if (admittedConfiguration.status !== 'ready') {
          throw new Error('Connected-account established configuration is unavailable');
        }
        const baseConfiguration = admittedConfiguration.snapshot;
        const redaction = createConnectedAccountCredentialRedaction({ mode, credential: credentialPayload,
          configuration: baseConfiguration.values, configurationSecrets: initialConfigurationRecord?.secretValues });
        const { observeSecret } = redaction;
        const exactConfiguration: PluginConnectedAccountRuntimeConfiguration =
          params.isAccountRuntimeCurrent || params.runAccountOperation || input.signal || input.operation.kind === 'materialize'
            ? Object.freeze<PluginConnectedAccountRuntimeConfiguration>({
                ...baseConfiguration,
                getSecret: async (fieldId, options) => observeSecret(await runCurrentAccountRead(() => baseConfiguration.getSecret(fieldId, {
                  ...options,
                  signal: options?.signal ?? input.signal,
                }), input.signal)),
              })
            : baseConfiguration;
        const credentialReader: ConnectedAccountCredentialReader =
          Object.freeze({
            async get(key, options) {
              assertNotAborted(options?.signal ?? input.signal);
              await assertAccountRuntimeCurrent(input.signal);
              const reference = credentialPayload.secretRefs?.[key];
              if (reference) {
                return observeSecret(await runCurrentAccountRead(() => readCredentialSecret(reference, params.configuration.secrets,
                  options?.signal ?? input.signal), input.signal));
              }
              return credentialPayload.values[key] ?? null;
            },
          });
        const runtimeConfigurationRevision =
          exactConfiguration.revision;
        const isCurrent = () => (
          params.reloadController.isRuntimeRegistryCurrent(lease.registry)
          && runtimeLease.isCurrent()
        );

        input.assertEffectfulOperationAllowed?.();
        let revalidateAfterHostEffect = false;
        if (input.beforeInvoke) {
          assertNotAborted(input.signal);
          await assertAccountRuntimeCurrent(input.signal);
          if (!isCurrent()) {
            throw new Error('Connected-account runtime generation is no longer current');
          }
          const disposition = await input.beforeInvoke(Object.freeze({
            credentialRevision: initial.credential.credentialRevision,
            credentialConfigurationRevision: initial.credential.configurationRevision,
            isCurrent,
          }));
          assertNotAborted(input.signal);
          revalidateAfterHostEffect = disposition !== 'basis-unchanged';
        }
        const result = await observeMaterializationPhase('established_runtime', () => runCurrentAccountRead(() => invoker.invokeEstablished({
          target: Object.freeze({
            account: input.account,
            expectedCredentialRevision,
            expectedRuntimeConfigurationRevision:
              runtimeConfigurationRevision,
          }),
          operation: input.operation.kind === 'prepareScopeChange'
            ? { ...input.operation, request: { ...input.operation.request, selection: initial.credential.metadata.scopeSelection } }
            : input.operation,
          readCredentialRedactionValue: redaction.readCredentialRedactionValue,
          assertProviderCallAllowed: input.assertProviderCallAllowed,
          context: Object.freeze({
            account: input.account,
            configuration: exactConfiguration,
            credentials: credentialReader,
          }),
          async isConfigurationCurrent(configuration) {
            if (configuration !== exactConfiguration) return false;
            if (!await isAccountRuntimeCurrent(input.signal)) return false;
            return configurationOwner.isCurrent(baseConfiguration, {
              // Account linkage is checked with the credential revision below.
              revalidate: revalidateAfterHostEffect && exactConfigurationTarget.kind === 'service',
            });
          },
          configurationRevocationSignal(configuration) {
            return configuration === exactConfiguration
              ? configurationOwner.currentnessSignal(baseConfiguration)
              : AbortSignal.abort(
                  Object.freeze({ kind: 'configurationUnknown' as const }),
                );
          },
          async isCredentialRevisionCurrent() {
            // Entry consumes the exact snapshot already admitted above. An
            // intervening host effect re-qualifies the linked revisions.
            const latest = !revalidateAfterHostEffect
              ? initial.credential
              : await readCredential({
                  ref: input.account,
                  requestPurpose: 'connected-accounts:purpose-binding',
                  signal: input.signal,
                });
            if (
              !latest
              || !sameQualifiedConnectedAccountRef(latest.ref, input.account)
              || latest.revisionSemantics !== 'revisioned'
              || latest.credentialRevision !== expectedCredentialRevision
              // The credential row owns both revisions. Check their linkage in
              // this read rather than reopening it in the parallel configuration guard.
              || latest.configurationRevision !== initial.credential.configurationRevision
            ) return false;
            // Health belongs to this qualified snapshot even when revisions
            // stay unchanged.
            observedCredentialHealth = latest.health ?? null;
            return true;
          },
          ...(input.signal ? { signal: input.signal } : {}),
        }), input.signal));
        // A successful explicit test clears a read-recoverable needs_reauth for the tested credential revision.
        if (input.operation.kind === 'testConnection' && params.publishCredentialHealth
          && isReadRecoverableNeedsReauth({ status: observedCredentialHealth?.status,
            failureKind: observedCredentialHealth?.lastRefreshFailureKind })
          && typeof result === 'object' && result !== null && 'status' in result && result.status === 'ok') {
          assertNotAborted(input.signal);
          await params.publishCredentialHealth({ patch: {
            ref: input.account, expectedCredentialRevision,
            expectedConfigurationRevision: initial.credential.configurationRevision,
            health: { v: 1, status: 'connected', reconnectRequired: false },
          }, signal: input.signal });
        }
        return Object.freeze({
          result,
          basis: Object.freeze({
            credentialRevision: initial.credential.credentialRevision,
            ...(input.operation.kind === 'materialize' ? { materializationPublicValues: redaction.readPublicValues(),
              materializationSecretValues: Object.freeze([...new Set([...redaction.readSecretValues(),
                ...((result as { secretValues?: readonly string[] }).secretValues ?? [])])]) } : {}),
            credentialHealth: observedCredentialHealth,
            credentialDisplayName: initial.credential.metadata.displayName,
            credentialProviderIdentity: initial.credential.metadata.providerIdentity,
            credentialConfigurationRevision:
              initial.credential.configurationRevision,
            runtimeConfigurationRevision,
            occurrenceId: runtimeLease.occurrenceId,
            sourceCustody: runtimeLease.sourceCustody,
            isCurrent,
            async prepareCredentialReplacement(
              mutation: QualifiedConnectedAccountCredentialMutationPreparationInput,
            ) {
              // A returned refresh replacement must survive caller cancellation
              // and registry retirement: the provider may have consumed its token.
              const signal = input.operation.kind === 'refresh' ? undefined : input.signal;
              if (input.operation.kind !== 'refresh' && !isCurrent()) {
                throw new Error(
                  'Connected-account runtime generation is no longer current',
                );
              }
              const { metadata, plaintext } = prepareQualifiedConnectedAccountCredentialPayload({
                ref: input.account, authenticationModeId, current: credentialPayload,
                currentMetadata: initial.credential.metadata, mutation, now: Date.now(),
              });
              // Sealed with the admitted mode: the Home's credential write checks
              // the envelope against the Account mode under its publication lock
              // and refuses a stale mode with a typed storage_mode_mismatch.
              assertNotAborted(signal);
              if (input.operation.kind !== 'refresh' && !isCurrent()) {
                throw new Error('Connected-account credential mutation basis is no longer current');
              }
              const content = await (input.sealCredential?.(plaintext)
                ?? params.sealCredentialContent(accountMode, plaintext, signal));
              return Object.freeze({
                authenticationModeId,
                content,
                metadata,
                directExportContract: resolveConnectedAccountDirectExportContractV1(mode, metadata.kind),
                contributionContractVersion: exportProjection.contributionContractVersion,
              });
            },
          }),
        });
      } finally {
        await observeMaterializationPhase('established_registry_release', () => lease.release());
      }
  }

  async function invokeDirectMaterial<
    TOperation extends Extract<ConnectedAccountRuntimeEstablishedOperation, { kind: 'materialize' }>,
  >(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    sourceVersion: string;
    material: Extract<TeamCredentialDirectMaterialPayloadV1['material'], { kind: 'qualified_connected_account' }>;
    operation: TOperation;
    isCurrent(): boolean | Promise<boolean>;
    /** Host-private: the secret values this materialization could write, for Session transcript redaction. */
    observeMaterializationSecretValues?: (values: readonly string[]) => void;
    signal?: AbortSignal;
  }>): Promise<ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>> {
    assertNotAborted(input.signal);
    await assertAccountRuntimeCurrent(input.signal);
    if (!await input.isCurrent()) throw new QualifiedConnectedAccountMaterialError('connected_account_runtime_not_current', 'connected_account_runtime_not_current');
    const lease = await params.reloadController.acquireRuntimeRegistry();
    try {
      if (!params.reloadController.isRuntimeRegistryCurrent(lease.registry)) {
        throw new Error('Connected-account runtime registry is no longer current');
      }
      const runtimeLease = await lease.registry.resolveConnectedAccountRuntime?.(input.account.service);
      const invoker = lease.registry.connectedAccountRuntimeInvoker;
      if (
        !runtimeLease
        || !invoker
        || !runtimeLease.isCurrent()
        || !sameService(runtimeLease.ref, input.account.service)
        || !runtimeLease.descriptor.authentication.modes.some(
          (mode) => mode.id === input.material.authenticationModeId,
        )
      ) {
        throw new Error('Connected-account direct material consumer is unavailable');
      }
      const directMode = runtimeLease.descriptor.authentication.modes.find(
        (mode) => mode.id === input.material.authenticationModeId,
      );
      if (directMode && input.observeMaterializationSecretValues) {
        input.observeMaterializationSecretValues(createConnectedAccountCredentialRedaction({
          mode: directMode, credential: input.material.credential,
          configuration: input.material.configuration?.values ?? {},
          configurationSecrets: input.material.configuration?.secretValues,
        }).readSecretValues());
      }
      const configuration: PluginConnectedAccountRuntimeConfiguration = Object.freeze({
        target: Object.freeze({
          kind: 'account' as const,
          account: input.account,
          modeId: input.material.authenticationModeId,
        }),
        revision: input.sourceVersion,
        values: Object.freeze({ ...(input.material.configuration?.values ?? {}) }),
        async getSecret(fieldId) {
          await assertAccountRuntimeCurrent(input.signal);
          if (!await input.isCurrent()) throw new QualifiedConnectedAccountMaterialError('connected_account_runtime_not_current', 'connected_account_runtime_not_current');
          return input.material.configuration?.secretValues[fieldId] ?? null;
        },
      });
      const credentials: ConnectedAccountCredentialReader = Object.freeze({
        async get(key) {
          await assertAccountRuntimeCurrent(input.signal);
          if (!await input.isCurrent()) throw new QualifiedConnectedAccountMaterialError('connected_account_runtime_not_current', 'connected_account_runtime_not_current');
          return input.material.credential.values[key] ?? null;
        },
      });
      return await runCurrentAccountRead(async () => {
        if (!await input.isCurrent()) throw new QualifiedConnectedAccountMaterialError('connected_account_runtime_not_current', 'connected_account_runtime_not_current');
        return await invoker.invokeEstablished({
          target: Object.freeze({
            account: input.account,
            expectedCredentialRevision: input.sourceVersion,
            expectedRuntimeConfigurationRevision: input.sourceVersion,
          }),
          operation: input.operation,
          context: Object.freeze({ account: input.account, configuration, credentials }),
          isConfigurationCurrent: async (candidate) => candidate === configuration
            && await isAccountRuntimeCurrent(input.signal) && await input.isCurrent(),
          isCredentialRevisionCurrent: async () => await isAccountRuntimeCurrent(input.signal)
            && await input.isCurrent(),
          ...(input.signal ? { signal: input.signal } : {}),
        });
      }, input.signal);
    } finally {
      await lease.release();
    }
  }

  async function readConfiguredEndpoints(input: Readonly<{
    account: QualifiedConnectedAccountRef;
    signal?: AbortSignal;
  }>): Promise<readonly ConnectedAccountConfiguredEndpoint[]> {
    assertNotAborted(input.signal);
    const accountMode = await runCurrentAccountRead(() => params.getAccountEncryptionMode(input.signal), input.signal);
    if (accountMode === 'unknown') {
      throw new QualifiedConnectedAccountMaterialError('account_encryption_mode_unavailable', 'Connected-account account encryption mode is unavailable');
    }
    const initial = await readExactSnapshots(input.account, input.signal);
    const authenticationModeId = initial.credential.authenticationModeId;
    if (!authenticationModeId) {
      throw new Error(
        'Connected-account authentication mode is unavailable in the current descriptor',
      );
    }
    const lease = await params.reloadController.acquireRuntimeRegistry();
    try {
      if (!params.reloadController.isRuntimeRegistryCurrent(lease.registry)) {
        throw new Error('Connected-account runtime registry is no longer current');
      }
      const runtimeLease = await lease.registry.resolveConnectedAccountRuntime?.(
        input.account.service,
      );
      if (
        !runtimeLease
        || !runtimeLease.isCurrent()
        || !sameService(runtimeLease.ref, input.account.service)
      ) {
        throw new Error('Connected-account established runtime is unavailable');
      }
      const mode = runtimeLease.descriptor.authentication.modes.find(
        (candidate) => candidate.id === authenticationModeId,
      );
      if (!mode) {
        throw new Error(
          'Connected-account authentication mode is unavailable in the current descriptor',
        );
      }
      const descriptorConfiguration =
        'configuration' in mode ? mode.configuration : undefined;
      if (!descriptorConfiguration) return Object.freeze([]);
      const exactConfigurationTarget = configurationTarget(input.account, mode);
      const record: ConnectedAccountConfigurationRecord | null =
        exactConfigurationTarget.kind === 'account'
          ? initial.configuration
            ? parseConnectedAccountConfigurationRecordContent(
                await params.openContent({
                  kind: 'configuration',
                  accountMode,
                  envelope: initial.configuration.configurationContent,
                  signal: input.signal,
                }),
                initial.configuration.configurationRevision,
              )
            : null
          : await params.configuration.read(exactConfigurationTarget);
      assertNotAborted(input.signal);
      // An account that has never been configured owns no configured origin.
      // That is a truthful empty projection, not an elided one.
      if (!record) return Object.freeze([]);
      const endpoints = projectConnectedAccountConfiguredEndpoints({
        configuration: descriptorConfiguration,
        values: record.values,
      });
      if (!params.reloadController.isRuntimeRegistryCurrent(lease.registry)) {
        throw new Error('Connected-account runtime registry is no longer current');
      }
      // One configured endpoint is one fact pair; deduping by base keeps two
      // deployments beneath one origin distinct.
      const byBase = new Map(endpoints.map((endpoint) => [endpoint.base, endpoint]));
      return Object.freeze(
        [...byBase.values()].sort((left, right) => (left.base < right.base ? -1 : 1)),
      );
    } finally {
      await lease.release();
    }
  }

  async function readQuotaSourceSnapshot(
    input: Parameters<QualifiedConnectedAccountEstablishedRuntimeOwner<TQuota>['readQuotaSourceSnapshot']>[0],
  ) {
    const materialSnapshot = await readMaterialSnapshot({ account: input.account, signal: input.signal }, false);
    if (materialSnapshot.credentialRevision !== input.credentialRevision
      || materialSnapshot.configurationRevision !== input.configurationRevision
      || await params.getAccountEncryptionMode(input.signal, { usage: 'fresh-authority' }) !== input.accountMode) return null;
    const lease = await params.reloadController.acquireRuntimeRegistry();
    try {
      const runtimeLease = await lease.registry.resolveConnectedAccountRuntime?.(input.account.service);
      if (!runtimeLease
        || (input.operation !== 'completionPublication' && (!('quota' in runtimeLease.runtime) || !runtimeLease.runtime.quota))
        || connectedAccountContributionContractVersion(runtimeLease) !== materialSnapshot.contributionContractVersion
        || !sameService(runtimeLease.ref, input.account.service)) return null;
      const isCurrent = async () => {
        if (!await materialSnapshot.isCurrent()
          || await params.getAccountEncryptionMode(input.signal, { usage: 'fresh-authority' }) !== input.accountMode) return false;
        // Recheck the synchronous generation fence after every asynchronous read.
        return params.reloadController.isRuntimeRegistryCurrent(lease.registry)
          && runtimeLease.isCurrent();
      };
      if (!await isCurrent()) return null;
      return Object.freeze({
        credentialRevision: materialSnapshot.credentialRevision,
        credentialConfigurationRevision: materialSnapshot.configurationRevision,
        isCurrent,
      });
    } finally {
      await lease.release();
    }
  }

  async function recordScopeChallenge(
    input: Parameters<QualifiedConnectedAccountEstablishedRuntimeOwner<TQuota>['recordScopeChallenge']>[0],
  ): Promise<RequestAuthFailureOutcomeV1> {
    assertNotAborted(input.signal);
    if (!sameService(input.account.service, HOST_CONNECTED_ACCOUNT_SERVICE_REF_V1)
      || !params.configurationOwner) return { status: 'denied' };
    const accountMode = await params.getAccountEncryptionMode(input.signal);
    if (accountMode === 'unknown') return { status: 'denied' };
    const snapshots = await readExactSnapshots(input.account, input.signal);
    if (snapshots.credential.credentialRevision !== input.expectedCredentialRevision) return { status: 'stale_context' };
    if (!snapshots.configuration) return { status: 'denied' };
    const lease = await params.reloadController.acquireRuntimeRegistry();
    try {
      const contribution = lease.registry.connectedAccountContributions?.describe(input.account.service);
      const mode = contribution?.descriptor.authentication.modes.find(candidate => candidate.id === snapshots.credential.authenticationModeId);
      if (!contribution || contribution.sourceCustody.kind !== 'host' || !mode
        || !contribution.isCurrent() || !params.reloadController.isRuntimeRegistryCurrent(lease.registry)) return { status: 'stale_context' };
      const target = configurationTarget(input.account, mode);
      if (target.kind !== 'account') return { status: 'denied' };
      const record = parseConnectedAccountConfigurationRecordContent(await params.openContent({
        kind: 'configuration', accountMode,
        envelope: snapshots.configuration.configurationContent,
        signal: input.signal,
      }), snapshots.configuration.configurationRevision);
      const previous = record.values.stepUpScopes;
      if (previous !== undefined && (!Array.isArray(previous) || previous.some(scope => typeof scope !== 'string'))) return { status: 'denied' };
      const scopes = [...new Set([...(Array.isArray(previous) ? previous : []), ...input.requiredScopes])];
      if (Array.isArray(previous) && scopes.length === previous.length) return { status: 'current_unchanged' };
      assertNotAborted(input.signal);
      // Recheck token custody immediately before the same configuration owner
      // performs its revision comparison and persistence operation.
      const current = await readExactSnapshots(input.account, input.signal);
      if (current.credential.credentialRevision !== input.expectedCredentialRevision) return { status: 'stale_context' };
      const result = await params.configurationOwner.replaceForControl({
        target, mode, expectedRevision: record.revision,
        values: { ...record.values, stepUpScopes: scopes }, secretValues: {},
        occurrenceId: contribution.occurrenceId, sourceCustody: contribution.sourceCustody,
      });
      return { status: result.status === 'committed' ? 'current_changed' : 'denied' };
    } finally { await lease.release(); }
  }

  const owner: ReturnType<typeof createConnectedAccountEstablishedRuntimeOwner<TQuota, TRegistry>> = {
    async invokeScheduledWithReceipts(input) {
      if (!input.status && !input.quota) return {};
      // This pair belongs only to this call. It is not retained by the owner or
      // reused at any subsequent operation's currentness/effect checkpoint.
      const initial = runIndependentAccountRead(() => observeMaterializationPhase(
        'established_snapshots', () => readExactSnapshots(input.account, input.signal)), input.signal);
      void initial.catch(() => {}); // Both independently cancelled operations may reject before awaiting it.
      const settled = <T>(work: Promise<T>): Promise<PromiseSettledResult<T>> => work.then(
        value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }));
      const [status, quota] = await Promise.all([
        input.status ? settled(runMaterialization(() => invokeWithReceipt({ account: input.account,
          operation: { kind: 'status' as const }, ...input.status }, initial), input.status.signal)) : undefined,
        input.quota ? settled(runIndependentAccountRead(() => invokeWithReceipt({ account: input.account,
          operation: { kind: 'quota' as const },
          ...input.quota }, initial), input.quota.signal ?? input.signal)) : undefined,
      ]);
      return { status, quota };
    },
    recordScopeChallenge: input => runIndependentAccountRead(() => recordScopeChallenge(input), input.signal),
    readCredentialConfigurationRevision: (input) => runIndependentAccountRead(() => readCredentialConfigurationRevision(input), input.signal),
    refreshExportProjection: input => runIndependentAccountRead(async () => {
      const snapshot = await readCredential({ ref: input.account, requestPurpose: 'connected-accounts:qualification', signal: input.signal });
      if (!snapshot) throw new QualifiedConnectedAccountMaterialError('credential_snapshot_unavailable', 'Connected-account credential snapshot is unavailable');
      assertCredentialSnapshotIdentity(snapshot, input.account);
      requireRevisionedCredentialSnapshot(snapshot);
      await refreshColdExportProjection(snapshot, input.signal);
    }, input.signal),
    readCredentialRevision: (input) => runIndependentAccountRead(() => readCredentialRevision(input), input.signal),
    // Direct delivery and MCP resource checks prepare one snapshot through the
    // same entry/publication fences as runtime materialization. Public reentry
    // still starts a new admission; only its internal field readers share it.
    readMaterialSnapshot: (input) => runMaterialization(() => readMaterialSnapshot(input), input.signal),
    readQuotaSourceSnapshot: (input) => runIndependentAccountRead(() => readQuotaSourceSnapshot(input), input.signal),
    invokeDirectMaterial: (input) => runMaterialization(() => invokeDirectMaterial(input), input.signal),
    readConfiguredEndpoints: (input) => runIndependentAccountRead(() => readConfiguredEndpoints(input), input.signal),
    async prepareScopeChange({ account, expectedConfigurationRevision, values }, signal) {
      const { result, basis } = await owner.invokeWithReceipt({
        account, expectedConfigurationRevision, operation: { kind: 'prepareScopeChange', request: { values } },
        ...(signal ? { signal } : {}),
      });
      return { credentialRevision: basis.credentialRevision, decision: result };
    },
    invokeWithReceipt: (input) => input.operation.kind === 'materialize' || input.operation.kind === 'status'
      ? runMaterialization(() => invokeWithReceipt(input), input.signal)
      : runIndependentAccountRead(() => invokeWithReceipt(input), input.signal),
    async invoke<TOperation extends ConnectedAccountRuntimeEstablishedOperation>(
      input: Readonly<{
        account: QualifiedConnectedAccountRef;
        operation: TOperation;
        expectedCredentialRevision?: ConnectedServiceCredentialRevisionV1;
        expectedConfigurationRevision?: string | null;
        assertEffectfulOperationAllowed?: () => void;
        signal?: AbortSignal;
      }>,
    ): Promise<ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>> {
      return (await owner.invokeWithReceipt(input)).result;
    },
  };
  return Object.freeze(owner);
}
