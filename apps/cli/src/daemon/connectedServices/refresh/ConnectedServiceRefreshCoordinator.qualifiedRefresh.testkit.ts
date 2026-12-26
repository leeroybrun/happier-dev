import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { vi } from 'vitest';
import {
  buildConnectedServiceCredentialRecord,
  BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID,
  openQualifiedConnectedAccountContentEnvelope,
  parseQualifiedConnectedAccountCredentialPlaintextV1,
  QualifiedConnectedAccountCredentialMutationV4Schema,
  QualifiedConnectedAccountRefreshLeaseV4Schema,
  sealQualifiedConnectedAccountContentEnvelope,
  QualifiedConnectedAccountProfileV4Schema,
  QualifiedConnectedAccountGroupV4Schema,
  QualifiedConnectedAccountGroupActiveAccountV4Schema,
  QualifiedConnectedAccountPurposeBindingsV1Schema,
  type QualifiedConnectedAccountCredentialSnapshotV4,
  type ConnectedServiceCredentialHealthV1,
  QualifiedConnectedAccountCredentialHealthPatchV4Schema,
  type ConnectedServiceAuthGroupPolicyV2,
  type QualifiedConnectedAccountRef,
  QualifiedConnectedAccountCredentialSnapshotV4Schema,
  ConnectedServiceCredentialRevisionV1Schema,
  ConnectedServiceBindingsV2IngressSchema,
} from '@happier-dev/protocol';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import type { ApiClient } from '@/api/api';
import type { Credentials } from '@/persistence';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { createPluginReloadController, type PluginReloadController } from '@/plugins/runtime/reload/controller';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createQualifiedConnectedAccountEstablishedRuntimeOwner } from '../qualifiedConnectedAccountEstablishedRuntimeOwner';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from '../requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import type { ConnectedServiceRuntimeRegistry } from '../runtimeRegistry/registry';
import { createDaemonConnectedAccountPurposeBindingRuntime } from '../purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '../accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { ConnectedServiceRefreshCoordinator } from './ConnectedServiceRefreshCoordinator';

const service = Object.freeze({ pluginId: 'happier.agent.codex', localId: 'openai-codex' });
const firstRevision = 'csr_abcdefghijklmnopqrstuv';
const secondRevision = 'csr_bcdefghijklmnopqrstuvw';
const thirdRevision = 'csr_cdefghijklmnopqrstuvwx';
const now = 1_000_000;

export async function createBuiltInQualifiedRefreshHarness(input: Readonly<{
  serviceId?: 'openai-codex' | 'claude-subscription';
  runAccountOperation?: ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['runAccountOperation'];
  primaryAccountId?: string;
  setupToken?: string;
  accountMode?: 'plain' | 'e2ee';
  controller?: PluginReloadController;
  happyHomeDir?: string;
  runtimeRegistry?: ConnectedServiceRuntimeRegistry;
  processEnv?: NodeJS.ProcessEnv;
  readGroup?: NonNullable<ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['qualifiedConnectedAccountRuntime']>['readGroup'];
  onQualifiedConnectedAccountCredentialUpdated?: NonNullable<ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['qualifiedConnectedAccountRuntime']>['onCredentialUpdated'];
  onReauthRequired?: NonNullable<ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['qualifiedConnectedAccountRuntime']>['onReauthRequired'];
  onAuthUpdated?: ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['onAuthUpdated'];
  registerSessionTranscriptSecrets?: ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['registerSessionTranscriptSecrets'];
  backupNeedsReauth?: boolean;
  additionalPluginIds?: readonly string[];
  createPurposeRuntime?: (resources: Readonly<{
    controller: PluginReloadController;
    happyHomeDir: string;
    establishedRuntimeOwner: ReturnType<typeof createQualifiedConnectedAccountEstablishedRuntimeOwner>;
    credentials: Credentials;
    api: ApiClient;
    readCredential: (input?: Readonly<{ ref: QualifiedConnectedAccountRef }>) => Promise<Readonly<{ credentialRevision: string; authenticationModeId: string | null; health?: ConnectedServiceCredentialHealthV1 }>>;
  }>) => ReturnType<typeof createDaemonConnectedAccountPurposeBindingRuntime>;
}> = {}) {
  const serviceId = input.serviceId ?? 'openai-codex';
  const compatibility = BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID[serviceId];
  const service = compatibility.service;
  const account = Object.freeze({ service, accountId: input.primaryAccountId ?? 'work' });
  // Production also constructs the real purpose owner before publishing the registry that
  // consumes it. No already-admitted registry is patched with a replacement internal owner.
  const ownsHome = input.happyHomeDir === undefined;
  const happyHomeDir = input.happyHomeDir ?? await mkdtemp(join(tmpdir(), 'happier-qualified-refresh-'));
  const controller = input.controller ?? createPluginReloadController({ happyHomeDir });
  const accountMode = input.accountMode ?? 'plain';
  const material = { type: 'legacy' as const, secret: new Uint8Array(32).fill(8) };
  const credentials: Credentials = { token: 'happier-token', encryption: material };
  let qualifiedAuthenticationModeId: string = input.setupToken
    ? BUNDLED_LEGACY_CONNECTED_ACCOUNT_COMPATIBILITY_BY_SERVICE_ID['claude-subscription'].authenticationModeByCredentialKind.token
    : compatibility.authenticationModeByCredentialKind.oauth;
  let qualifiedRevision = firstRevision;
  let qualifiedHealth: ConnectedServiceCredentialHealthV1 | undefined;
  let qualifiedMetadata: QualifiedConnectedAccountCredentialSnapshotV4['metadata'] = {
    providerIdentity: { accountId: 'work' }, displayName: 'work', scopes: ['openid'],
  };
  let qualifiedContent = sealQualifiedConnectedAccountContentEnvelope({
    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
    kind: 'credential',
    accountMode,
    material,
    payload: {
      v: 1,
      values: input.setupToken ? { setupToken: input.setupToken } : {
        accessToken: 'access-old',
        refreshToken: 'refresh-old',
        idToken: 'id-old',
        providerAccountId: 'work',
      },
    },
    randomBytes: (length) => new Uint8Array(length),
  });
  let legacyRecord = buildConnectedServiceCredentialRecord(input.setupToken ? {
    now, serviceId, profileId: account.accountId, kind: 'token',
    token: { token: input.setupToken, providerAccountId: 'work', providerEmail: null },
  } : {
    now,
    serviceId,
    profileId: account.accountId,
    kind: 'oauth',
    expiresAt: null,
    oauth: {
      accessToken: 'access-old',
      refreshToken: 'refresh-old',
      idToken: 'id-old',
      providerAccountId: 'work',
      providerEmail: null,
      scope: null,
      tokenType: 'Bearer',
    },
  });
  const backupAccount = { service, accountId: 'backup' };
  let backupCredential = QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
    ref: backupAccount, authenticationModeId: compatibility.authenticationModeByCredentialKind.oauth, revisionSemantics: 'revisioned',
    credentialRevision: firstRevision, configurationRevision: null,
    content: sealQualifiedConnectedAccountContentEnvelope({ kind: 'credential', accountMode: 'plain',
      payload: { v: 1, values: { accessToken: 'access-backup', refreshToken: 'refresh-backup',
        idToken: 'id-backup', providerAccountId: 'backup' } }, randomBytes: (length) => new Uint8Array(length) }),
    metadata: { providerIdentity: { accountId: 'backup' }, displayName: 'backup', scopes: ['openid'] },
    ...(input.backupNeedsReauth ? { health: { v: 1, status: 'needs_reauth', reconnectRequired: true } } : {}),
  });
  const backupLegacyRecord = buildConnectedServiceCredentialRecord({
    now, serviceId, profileId: 'backup', kind: 'oauth', expiresAt: null,
    oauth: { accessToken: 'access-backup', refreshToken: 'refresh-backup', idToken: 'id-backup',
      providerAccountId: 'backup', providerEmail: null, scope: null, tokenType: 'Bearer' },
  });
  const readCredential = vi.fn(async (input?: Readonly<{ ref: QualifiedConnectedAccountRef }>) => {
    const ref = input?.ref ?? account;
    if (ref.service.pluginId !== service.pluginId || ref.service.localId !== service.localId) {
      throw new Error('Fixture credential service unavailable');
    }
    if (ref.accountId === backupAccount.accountId) {
      if (backupCredential.revisionSemantics !== 'revisioned') throw new Error('Backup fixture credential must be revisioned');
      return backupCredential;
    }
    if (ref.accountId !== account.accountId) throw new Error('Fixture credential account unavailable');
    const credential = QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
      ref: account,
      authenticationModeId: qualifiedAuthenticationModeId,
      revisionSemantics: 'revisioned',
      credentialRevision: qualifiedRevision,
      configurationRevision: null,
      content: qualifiedContent,
      metadata: qualifiedMetadata,
      ...(qualifiedHealth ? { health: qualifiedHealth } : {}),
    });
    if (credential.revisionSemantics !== 'revisioned') throw new Error('Work fixture credential must be revisioned');
    return credential;
  });
  const getAccountEncryptionMode = vi.fn(async () => accountMode);
  const establishedRuntimeOwner =
    createQualifiedConnectedAccountEstablishedRuntimeOwner({
      reloadController: controller,
      credentials,
      getAccountEncryptionMode,
      readCredential,
      readConfiguration: vi.fn(async () => null),
      configuration: {
        read: vi.fn(async () => null),
        secrets: {
          admit: vi.fn(async () => undefined),
          has: vi.fn(async () => false),
          read: vi.fn(async () => null),
        },
      },
    });
  const api = {
    getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
    getAccountEncryptionCurrentness: async () => createAccountEncryptionCurrentnessFixture(),
    getConnectedServiceCredentialPlain: vi.fn(async (input?: Readonly<{ serviceId: string; profileId: string }>) => {
      if (input && (input.serviceId !== serviceId || ![account.accountId, 'backup'].includes(input.profileId))) return null;
      const isBackup = input?.profileId === 'backup';
      return {
        content: { t: 'plain' as const, v: isBackup ? backupLegacyRecord : legacyRecord },
        revisionSemantics: 'revisioned' as const,
        credentialRevision: isBackup ? firstRevision : qualifiedRevision,
      };
    }),
    getConnectedServiceCredentialSealed: vi.fn(async () => null),
    updateConnectedServiceCredentialHealth: vi.fn(async () => undefined),
  } as unknown as ApiClient;
  const acquireRefreshLease = vi.fn(async (input: Readonly<{ token: string; lease: unknown }>) => {
    const lease = QualifiedConnectedAccountRefreshLeaseV4Schema.parse(input.lease);
    return {
      acquired: lease.expectedCredentialRevision === qualifiedRevision,
      leaseUntil: now + 60_000,
      ownerId: lease.ownerId,
      credentialRevision: qualifiedRevision,
    };
  });
  const mutateCredentialHealth = vi.fn(async (input: Parameters<typeof import('@/api/client/qualifiedConnectedAccountApi')['mutateQualifiedConnectedAccountCredentialHealthV4']>[0]) => {
    qualifiedHealth = QualifiedConnectedAccountCredentialHealthPatchV4Schema.parse(input.patch).health;
    return {
    success: true as const,
    credentialRevision: qualifiedRevision,
    configurationRevision: null,
    };
  });
  const mutateCredential = vi.fn(async (input: Readonly<{
    token: string;
    mutation: unknown;
  }>) => {
    const mutation =
      QualifiedConnectedAccountCredentialMutationV4Schema.parse(
        input.mutation,
      );
    if (mutation.expectedCredentialRevision !== qualifiedRevision) {
      throw new Error('credential_revision_conflict');
    }
    const plaintext = openQualifiedConnectedAccountContentEnvelope({
      kind: 'credential',
      accountMode,
      material: { ...material, contentRoot: deriveAccountContentRootV2(material.secret) },
      envelope: mutation.content,
    });
    const opened =
      parseQualifiedConnectedAccountCredentialPlaintextV1({
        ref: mutation.ref,
        authenticationModeId: mutation.authenticationModeId,
        plaintext,
        metadata: mutation.metadata,
      });
    qualifiedAuthenticationModeId = mutation.authenticationModeId;
    qualifiedContent = mutation.content;
    qualifiedMetadata = mutation.metadata;
    qualifiedRevision = qualifiedRevision === firstRevision ? secondRevision
      : qualifiedRevision === secondRevision ? thirdRevision
        // The server storage boundary mints a fresh opaque revision per CAS.
        : ConnectedServiceCredentialRevisionV1Schema.parse(`csr_${randomBytes(24).toString('base64url')}`);
    legacyRecord = buildConnectedServiceCredentialRecord({
      now,
      serviceId,
      profileId: account.accountId,
      kind: 'oauth',
      expiresAt: opened.values.expiresAtMs === undefined ? null : Number(opened.values.expiresAtMs),
      oauth: {
        accessToken: opened.values.accessToken!,
        refreshToken: opened.values.refreshToken!,
        idToken: opened.values.idToken ?? null,
        providerAccountId: opened.values.providerAccountId!,
        providerEmail: null,
        scope: null,
        tokenType: 'Bearer',
      },
    });
    return {
      success: true as const,
      credentialRevision: qualifiedRevision,
      configurationRevision: null,
    };
  });
  const coordinator = new ConnectedServiceRefreshCoordinator({
    runAccountOperation: input.runAccountOperation,
    api,
    credentials,
    machineIdProvider: () => 'machine-1',
    ownerIdProvider: () => 'machine-1:runtime-1',
    activeServerDir: join(happyHomeDir, 'active'),
    baseDir: join(happyHomeDir, 'materialized'),
    refreshWindowMs: 60_000,
    refreshLeaseMs: 30_000,
    now: () => now,
    runtimeRegistry: input.runtimeRegistry,
    processEnv: input.processEnv,
    onAuthUpdated: input.onAuthUpdated,
    registerSessionTranscriptSecrets: input.registerSessionTranscriptSecrets,
    resolveQualifiedPurposeBindingSnapshot: async ({ agentId, connectedServicesBindingsRaw }) => {
      const bindings = ConnectedServiceBindingsV2IngressSchema.safeParse(connectedServicesBindingsRaw);
      return bindings.success ? resolveQualifiedPurposeBindingSnapshotForAgentSpawn({ agentId,
        bindings: bindings.data, contributions: admittedRuntime.registry.contributes }) : null;
    },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4',
      establishedRuntimeOwner,
      readCredential,
      ...(input.readGroup ? { readGroup: input.readGroup } : {}),
      acquireRefreshLease,
      mutateCredential,
      mutateCredentialHealth,
      ...(input.onReauthRequired ? { onReauthRequired: input.onReauthRequired } : {}),
      ...(input.onQualifiedConnectedAccountCredentialUpdated
        ? { onCredentialUpdated: input.onQualifiedConnectedAccountCredentialUpdated } : {}),
    },
  });

  let admittedRuntime: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>>;
  let purposeRuntime: ReturnType<typeof createDaemonConnectedAccountPurposeBindingRuntime> | undefined;
  try {
    purposeRuntime = input.createPurposeRuntime?.({ controller, happyHomeDir, establishedRuntimeOwner,
      credentials, api, readCredential });
    admittedRuntime = await createAdmittedPluginRuntimeFixture({ happyHomeDir, controller,
      runtimeOptions: { pluginIds: [service.pluginId, ...(input.additionalPluginIds ?? [])], ...(purposeRuntime ? { connectedAccounts: purposeRuntime.owner } : {}),
      },
    });
  } catch (error) {
    await controller.shutdown();
    if (ownsHome) await rm(happyHomeDir, { recursive: true, force: true });
    throw error;
  }
  return {
    coordinator, api, admittedRuntime, registry: admittedRuntime.registry, controller, establishedRuntimeOwner, credentials, happyHomeDir, purposeRuntime,
    account, service, firstRevision, secondRevision, thirdRevision, now,
    acquireRefreshLease, mutateCredential, mutateCredentialHealth, readCredential, getAccountEncryptionMode,
    /** What the Home stores for an account when nobody on this machine is told about it. */
    storeHealth(accountId: string, status: 'connected' | 'needs_reauth' | 'refresh_failed_retryable') {
      const health: ConnectedServiceCredentialHealthV1 = { v: 1, status, reconnectRequired: status === 'needs_reauth' };
      if (accountId === backupAccount.accountId) {
        backupCredential = QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({ ...backupCredential, health });
      } else qualifiedHealth = health;
    },
    async dispose() {
      try { await admittedRuntime.dispose(); }
      finally { if (ownsHome) await rm(happyHomeDir, { recursive: true, force: true }); }
    },
  };
}

/** Real selection, purpose resolution and file materialization over the same HTTP/storage fixture. */
export async function createBuiltInQualifiedNativeRefreshHarness(
  resources: Pick<NonNullable<Parameters<typeof createBuiltInQualifiedRefreshHarness>[0]>, 'controller' | 'happyHomeDir' | 'runtimeRegistry' | 'onAuthUpdated' | 'registerSessionTranscriptSecrets' | 'onQualifiedConnectedAccountCredentialUpdated' | 'onReauthRequired' | 'backupNeedsReauth' | 'additionalPluginIds'> & Readonly<{
    groupBinding?: boolean;
    groupPolicy?: ConnectedServiceAuthGroupPolicyV2;
  }> = {},
) {
  let group = QualifiedConnectedAccountGroupV4Schema.parse({ v: 1,
    ref: { service, groupId: 'pool' }, incarnation: 'pool-lifetime', displayName: 'Pool',
    policy: resources.groupPolicy ?? DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, activeConnectedAccountId: 'work', generation: 7,
    runtimeStateRevision: 0, state: {}, createdAt: 0, updatedAt: 0,
    members: ['work', 'backup'].map((connectedAccountId) => ({ v: 1, connectedAccountId,
      priority: 100, enabled: true, state: {}, createdAt: 0, updatedAt: 0 })) });
  let readCurrentCredential!: (input?: Readonly<{ ref: QualifiedConnectedAccountRef }>) => Promise<Readonly<{ credentialRevision: string; authenticationModeId: string | null; health?: ConnectedServiceCredentialHealthV1 }>>;
  const listAccounts = async () => {
    const credential = await readCurrentCredential();
    const backup = await readCurrentCredential({ ref: { service, accountId: 'backup' } });
    return { service, accounts: ['work', 'backup'].map((accountId) =>
      QualifiedConnectedAccountProfileV4Schema.parse({ ref: { service, accountId },
        status: (accountId === 'work' ? credential.health : backup.health)?.status ?? 'connected',
        authenticationModeId: (accountId === 'work' ? credential : backup).authenticationModeId, revisionSemantics: 'revisioned',
        credentialRevision: accountId === 'work' ? credential.credentialRevision : backup.credentialRevision, configurationReady: true,
        configurationRevision: null, kind: 'oauth', expiresAt: null, scopes: [],
        providerIdentity: { accountId } })) };
  };
  // The real foreground claim compares its exact lease against the Account's
  // durable selected purpose; an empty store is not a selected Account launch.
  let stored = QualifiedConnectedAccountPurposeBindingsV1Schema.parse({ v: 1, bindings: [{
    purpose: { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'primary' },
    target: resources.groupBinding ? { kind: 'group', service, groupId: 'pool' } : { kind: 'account', account: { service, accountId: 'work' } },
  }] });
  const listeners = new Set<() => void>();
  let api!: ApiClient;
  const harness = await createBuiltInQualifiedRefreshHarness({ ...resources,
    readGroup: async ({ service: requestedService, groupId }) => (
      requestedService.pluginId === service.pluginId
      && requestedService.localId === service.localId
      && groupId === group.ref.groupId ? group : null
    ),
    createPurposeRuntime(prepared) {
      readCurrentCredential = prepared.readCredential;
      api = Object.assign(prepared.api, {
        listConnectedServiceProfiles: async () => ({ serviceId: 'openai-codex' as const,
          profiles: [{ profileId: 'work', status: 'connected' as const, kind: 'oauth' as const },
            { profileId: 'backup', status: 'connected' as const, kind: 'oauth' as const }] }),
      });
      return createDaemonConnectedAccountPurposeBindingRuntime({
        establishedRuntimeOwner: prepared.establishedRuntimeOwner, reloadController: prepared.controller,
        resolveQualifiedConnectedAccountV4Support: () => 'advertised',
        qualifiedApi: { listAccountsForServices: async services => ({ services, accounts: (await listAccounts()).accounts }),
          listAccounts, listGroups: async () => ({ groups: [group] }), readGroup: async () => group },
        store: { read: async () => stored, update: async (mutate) => {
          stored = QualifiedConnectedAccountPurposeBindingsV1Schema.parse(mutate(stored));
          for (const listener of listeners) listener();
          return stored;
        }, subscribe(listener) { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; } },
      });
    },
  });
  const purposeRuntime = harness.purposeRuntime;
  if (!purposeRuntime) { await harness.dispose(); throw new Error('Real native purpose runtime unavailable'); }
  return { ...harness, api, purposeRuntime,
    qualifiedApi: { listAccounts, readGroup: async () => group,
      listGroups: async () => ({ groups: [group] }),
      setActiveAccount: vi.fn(async (request: Parameters<typeof import('@/api/client/qualifiedConnectedAccountApi')['setQualifiedConnectedAccountGroupActiveAccountV4']>[0]) => {
        const mutation = QualifiedConnectedAccountGroupActiveAccountV4Schema.parse(request.mutation);
        if (!('connectedAccountId' in mutation)) throw new Error('Expected an owned member');
        if (!mutation.expectedSource) throw new Error('Fixture group switch requires its source CAS');
        if (mutation.expectedGeneration !== group.generation || mutation.expectedIncarnation !== group.incarnation
          || mutation.expectedRuntimeStateRevision !== group.runtimeStateRevision
          || mutation.expectedSource.connectedAccountId !== group.activeConnectedAccountId) throw new Error('Fixture group CAS conflict');
        const source = await readCurrentCredential({ ref: { service, accountId: group.activeConnectedAccountId! } });
        if (mutation.expectedSource.credentialRevision !== source.credentialRevision) throw new Error('Fixture source CAS conflict');
        group = QualifiedConnectedAccountGroupV4Schema.parse({ ...group,
          activeConnectedAccountId: mutation.connectedAccountId, generation: group.generation + 1,
          runtimeStateRevision: group.runtimeStateRevision + 1,
          state: { ...group.state, lastSwitchReason: mutation.switchReason } });
        purposeRuntime.invalidate();
        return group;
      }),
      updateRuntimeState: async () => { throw new Error('Committed health must not create a second runtime cooldown'); },
    },
    switchGroupAccount(accountId: 'work' | 'backup') {
      group = QualifiedConnectedAccountGroupV4Schema.parse({ ...group,
        activeConnectedAccountId: accountId, generation: group.generation + 1,
        runtimeStateRevision: group.runtimeStateRevision + 1 });
      purposeRuntime.invalidate();
    },
  };
}
