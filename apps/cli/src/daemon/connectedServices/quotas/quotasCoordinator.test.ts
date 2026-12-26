import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { CONNECTED_SERVICE_ERROR_CODES } from '@happier-dev/protocol/connect/connectedServiceErrors';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { AccountEncryptionCurrentnessUnavailableError } from '@/api/client/accountEncryptionCurrentness';
import { readAccountEncryptionCurrentnessForRead, runWithAccountEncryptionCurrentnessAttempt } from '@/api/client/accountEncryptionCurrentnessObservation';
import { createAccountEncryptionCurrentnessFixture, createAccountEncryptionCurrentnessRequestFixture } from '@/testkit/backends/sessionFixtures';
import { ACCOUNT_RECOVERY_HISTORY_PATH_V1, computeAccountRecoveryHistoryDigestV1, createAccountRecoveryRotationPossessionSigningInputV1 } from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { sealAccountRecoveryHistoryV1 } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import tweetnacl from 'tweetnacl';
import { computeConnectedServiceAccessTokenFingerprint } from '../refresh/credentialFreshness/tokenFingerprint';
import { createDeferred } from '@/testkit/async/deferred';
import { DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS } from './resolveConnectedServiceQuotasDaemonOptions';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import axios from 'axios';
import credentialAxios from '@/api/client/credentialAxios';
import { readConnectedServiceQuotaMeterExhaustion } from '@happier-dev/protocol/connect/connectedServiceQuotaLimitSelection';
import { deriveProviderAccountUsagePace } from '@happier-dev/protocol/connect/deriveProviderAccountUsagePace';
import { ProviderAccountUsageSnapshotV1Schema } from '@happier-dev/protocol/connect/account-usage-primitives';
import { PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { buildProviderAccountUsageDaySummaryV1, ProviderAccountUsageDaySummaryBatchReadV1Schema, ProviderAccountUsageDaySummaryWriteV1Schema } from '@happier-dev/protocol/connect/providerAccountUsageDaySummary';
import { ApiClient } from '@/api/api';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { registerMachineConnectedServiceQuotaRpcHandlers } from '@/api/machine/rpcHandlers.connectedServiceQuotas';
import type { RpcHandler } from '@/api/rpc/types';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import type { Socket } from 'node:net';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol';
import { resetServerFeaturesClientForTests } from '@/features/serverFeaturesClient';
import { PushNotificationClient } from '@/api/pushNotifications';
import { logger } from '@/ui/logger';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readQualifiedConnectedAccountQuotaV4 } from '@/api/client/qualifiedConnectedAccountApi';
import { projectProviderAccountUsageSnapshotToConnectedServiceQuotaSnapshotV1 } from '@happier-dev/protocol/connect/accountUsage';
import type { startDaemonConnectedServiceRuntime } from '../../startup/startDaemonRuntimeBootstrap';
import { createConnectedServiceQuotaLoopCoordinator } from '../../startup/connectedServiceLoopCoordinators';
import { ConnectedServiceRuntimeRegistry } from '../runtimeRegistry/registry';
import type { createRequesterSessionControlRuntimeFixture } from '../../testkit/requesterSessionControlRuntimeFixture';
import { admitRequesterSessionBootstrap } from '../../sessionEncryption/requesterSessionCredentials';
import { createCliNotificationChannelStore } from '@/settings/notifications/notificationChannelStore';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { buildQualifiedConnectedAccountLocalSubjectId } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { buildProviderAccountUsageIdentityFromQualifiedAccount } from '../accountUsage/qualifiedAccountIdentity';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { ACCOUNT_NOTICE_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import { sealNotificationChannelCatalogContentV1 } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';

const { createBundledPluginPublicationFsFixture } = await vi.hoisted(() => import(
    '@/plugins/projection/registry/builtIn/locators.testkit'
));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  // Quota tests consume source manifests, not a machine's live publication result.
  return createBundledPluginPublicationFsFixture(actual);
});

import {
  accountSettingsParse,
  buildConnectedServiceCredentialRecord,
  buildProviderAccountUsageRecordId,
  buildQualifiedPluginContributionKey,
  ConnectedServiceAuthGroupPolicyV1Schema,
  FeaturesResponseSchema,
  openSealedProviderAccountUsageSnapshot,
  projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4,
  QualifiedConnectedAccountCredentialSnapshotV4Schema,
  QualifiedProviderAccountUsageWriteV4Schema,
  QualifiedConnectedAccountGroupV4Schema,
  sealAccountScopedBlobCiphertext,
  sealProviderAccountUsageSnapshot,
  sealQualifiedConnectedAccountContentEnvelope,
} from '@happier-dev/protocol';
import type {
  BuiltInLegacyConnectedAccountOperation,
  ConnectedAccountServiceKey,
  ConnectedServiceAuthGroupPolicyV2,
  ConnectedServiceAuthGroupV1,
  ConnectedServiceCredentialRevisionV1,
  ConnectedServiceQuotaSnapshotV1,
  ProviderAccountUsageRecordKeyV1,
  ProviderAccountUsageSnapshotV1,
  QualifiedConnectedAccountGroupV4,
  QualifiedConnectedAccountProfileV4,
} from '@happier-dev/protocol';
import type { AgentAccountUsageSnapshot } from '@happier-dev/plugin-sdk/agents/runtime';
import { isRecord } from '@happier-dev/plugin-sdk';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHttpStatusError } from '@/api/client/httpStatusError';
import { ExpoPushNotificationChannelRecordV1Schema } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';
import {
  clearActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshot,
  setActiveAccountSettingsSnapshot,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import {
  listQualifiedConnectedAccountsV4,
  resolveQualifiedConnectedAccountPeerOperationTransport,
} from '@/api/client/qualifiedConnectedAccountApi';
import { resolveConnectedServiceAccountMode } from '@/cloud/connectedServices/resolveConnectedServiceAccountMode';
import { createDaemonServerWorkBudget, createDaemonServerWorkScheduler } from '@/daemon/serverWork';
import type { Credentials, StoredCredentials } from '@/persistence';
import { requireAccountEncryptionCredentials } from '@/api/client/encryptionKey';
import type { ConnectedAccountRuntimeEstablishedResult } from '@/plugins/runtime/connectedAccounts/runtimeInvoker';
import type { ConnectedServiceRefreshCoordinator } from '../refresh/ConnectedServiceRefreshCoordinator';
import type { AccountPluginDataStorageHostDependencies } from '@/plugins/runtime/context/accountPluginDataStorage';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { resolvePluginContributes } from '@/plugins/projection/registry/resolvePluginContributions';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { loadInstalledPlugins } from '@/plugins/discovery/load/installed';
import {
  createLocalPathPluginDistributionIdentity,
  createPluginTrustRecord,
} from '@/plugins/store/install/trustIdentity';
import { writeCommittedLocalPathPluginFixture } from '@/plugins/store/state.testkit';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import { readCurrentCommittedPluginGenerations } from '@/plugins/store/registry/generationStore';
import { ConnectedServiceAuthGroupGenerationConsumer } from '../accountGroups/generation/ConnectedServiceAuthGroupGenerationConsumer';
import { createProviderAccountUsageStore } from '../accountUsage/store';
import { dispatchConnectedServiceAutomaticQuotaResetNotificationAsync } from '../notifications/dispatchConnectedServiceQuotaLifecycleNotification';
import {
  buildProviderAccountUsageSnapshotFromConnectedServiceQuotaObservation,
} from '../accountUsage/fromConnectedServiceQuotaObservation';
import { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, selectConnectedServiceAuthGroupCandidate } from '../accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { pickConnectedPoolAccount } from '../accountGroups/selection/pickConnectedPoolAccount';
import { createDaemonConnectedAccountPurposeBindingRuntime } from '../purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import { createPluginReloadController } from '@/plugins/runtime/reload/controller';
import { projectProviderAccountUsageSnapshotToAuthGroupRuntimeState } from '../accountGroups/quotas/projection';
import { ConnectedServiceAuthGroupSwitchCoordinator, InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry, type ConnectedServiceAuthGroupSwitchState } from '../accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';
import { buildQualifiedConnectedAccountAuthGroupSwitchState } from '../accountGroups/switching/buildConnectedServiceAuthGroupSwitchState';
import {
  buildConnectedServiceAuthGroupSwitchStateFromAccountUsage,
  buildQualifiedConnectedAccountAuthGroupAccountUsageView,
} from '../accountGroups/switching/buildConnectedServiceAuthGroupSwitchStateFromAccountUsage';
import { HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY } from '../connectedServiceChildEnvironment';
import { buildConnectedServiceAuthGroupCommittedGenerationFact } from '../sessionAuthSwitch/connectedServiceAuthSwitchOutcome';
import { createQualifiedConnectedAccountEstablishedRuntimeOwner } from '../qualifiedConnectedAccountEstablishedRuntimeOwner';
import { createQualifiedConnectedAccountDaemonPersistence } from '../qualifiedConnectedAccountDaemonPersistence';
import { resolveConnectedAccountStatusConsentContext } from '../consent/connectedAccountStatusConsent';
import { createAuthoredAdmittedPluginRuntimeFixture, requireDaemonEntrypoint } from '@/plugins/testkit/admittedRuntime';
import * as undiciRuntime from '@/utils/loadUndici';
import { PluginConnectedAccountDescriptorContributionV2Schema, type PluginConnectedAccountDescriptorContributionV2 } from '@happier-dev/protocol';
import { canonicalizeAgentAccountUsageSnapshot } from '@/agent/runtime/registry/engineRegistry/nativeAgentAccountUsage';
import { recordProviderAccountUsageSnapshotForSession } from '../accountUsage/recordProviderAccountUsageSnapshotForSession';
import { normalizeAcquiredProviderAccountUsageSnapshot } from '../accountUsage/acquiredSnapshot';
import { createProviderAccountUsagePersistenceScheduler } from '../accountUsage/persistence';
import { startConnectedServiceQuotasLoop } from './startConnectedServiceQuotasLoop';
import { resolveRuntimeAuthRecoveryResultDisposition } from '../runtimeAuth/resolveRuntimeAuthRecoveryResultDisposition';
import { PLUGIN_MANIFEST as CLAUDE_USAGE_MANIFEST } from '../../../../../../packages/plugins/claude/src/manifest';
import { PLUGIN_MANIFEST as CODEX_USAGE_MANIFEST } from '../../../../../../packages/plugins/codex/src/manifest';
import { activate as activateOpenRouter, PLUGIN_MANIFEST as OPENROUTER_MANIFEST } from '../../../../../../packages/plugins/openrouter/src/manifest';
import { OPENROUTER_CONNECTED_ACCOUNT_ID } from '../../../../../../packages/plugins/openrouter/src/auth/connectedAccountRuntime';
import { mapClaudeUsageLimitDetailsToProviderAccountUsageSnapshot } from '../../../../../../packages/plugins/claude/src/agent/auth/services/usage/snapshot';
import { mapCodexRateLimitSnapshotToProviderAccountUsageSnapshot } from '../../../../../../packages/plugins/codex/src/agent/auth/services/usage/snapshot';


async function createQualifiedQuotaRuntimeFixture(profile: QualifiedConnectedAccountProfileV4, now: number, options?: Readonly<{
  organizationQuota?: true;
  failQuota?: boolean;
  withoutQuotaReader?: true;
  nativeFailure?: Readonly<Record<string, unknown>>;
  scriptedObservation?: true;
  unavailableProfileIds?: readonly string[];
  retryAfterMs?: number;
  resetAtMs?: number;
  retryAfterMsByProfileId?: Readonly<Record<string, number>>;
  remainingByProfileId?: Readonly<Record<string, number>>;
  quotaLimitsByProfileId?: Readonly<Record<string, NonNullable<ConnectedAccountRuntimeEstablishedResult<{ kind: 'quota' }>>['limits']>>;
  profiles?: readonly QualifiedConnectedAccountProfileV4[];
  accountConfiguredQuota?: true;
  /** Saved resets, each with the limits it clears. Automatic use must name the model in use, `model-in-use`. */
  grants?: ReadonlyArray<Readonly<{ id: string; expiresAtMs: number; clears: readonly string[] }>>;
  usageIdentity?: PluginConnectedAccountDescriptorContributionV2['usageIdentity'];
}>) {
  const root = await mkdtemp(join(tmpdir(), 'happier-quota-runtime-'));
  const marker = join(root, 'quota-accounts');
  const observationScript = join(root, 'quota-observation.json');
  const spentGrants = join(root, 'spent-grants');
  let runtime: Awaited<ReturnType<typeof createAuthoredAdmittedPluginRuntimeFixture>> | null = null;
  onTestFinished(async () => { await runtime?.dispose(); await rm(root, { recursive: true, force: true }); });
  const service = profile.ref.service;
  runtime = await createAuthoredAdmittedPluginRuntimeFixture({
    resolveContributes: async (happyHomeDir) => createResolvedContributionRegistry(await resolvePluginContributes({ happyHomeDir })),
    plugins: [{
    manifest: { schemaVersion: 2, id: service.pluginId, version: '1.0.0', displayName: 'Quota fixture',
      engines: { happier: '^0.3.0' }, runtime: { apiVersion: 1 }, entrypoints: { daemon: './daemon.mjs' },
      hostAccess: { required: [], optional: [] }, contributes: { connectedAccountDescriptors: [{
        id: service.localId, title: 'Quota account', ...(options?.grants ? { recoveryCredits: { supported: true as const } } : {}), ...(options?.usageIdentity ? { usageIdentity: options.usageIdentity } : options?.organizationQuota ? { usageIdentity: { requiredContext: 'organization' as const } } : {}),
        ...(options?.accountConfiguredQuota ? { accountStatusConsent: { notice: 'Read this endpoint.', learnMoreUrl: 'https://provider.test/faq' } } : {}),
        authentication: { defaultModeId: 'manual', modes: [{
          id: 'manual', kind: 'manual', outcomeReconciliation: 'none',
          fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }],
          ...(options?.accountConfiguredQuota ? { configuration: { scope: 'account' as const, changeBehavior: 'refresh' as const, fields: [
            { id: 'endpoint', title: 'Quota endpoint', schema: { type: 'string' as const }, secret: false, required: true },
          ] } } : {}),
        }] },
      }] } },
    files: { 'daemon.mjs': `export function activate(api) {
      api.connectedAccounts.register(${JSON.stringify(service.localId)}, {
        authentication: { modes: { manual: { kind: 'manual', async complete() { return { status: 'connected', scopes: [] }; } } } },
        async refresh() { return { status: 'unavailable' }; }, async revoke() { return { status: 'remoteUnsupported' }; },
        async status() { return { status: 'connected' }; }, async materialize() { return { kind: 'environment', env: {} }; },
        ${options?.grants ? `recoveryCredits: {
          async read(context, options) {
            const spent = await (await import('node:fs/promises')).readFile(${JSON.stringify(spentGrants)}, 'utf8').catch(() => '');
            const credits = ${JSON.stringify(options.grants)}.filter(grant => !spent.includes(grant.id)
              && (!options?.providerLimitIds || (options.providerLimitIds.includes('model-in-use') && grant.clears.some(id => options.providerLimitIds.includes(id)))));
            return { observedAtMs: ${now}, availableCount: credits.length,
              credits: credits.map(({ id, expiresAtMs }) => ({ providerCreditId: id, status: 'available', expiresAtMs })) };
          },
          async consume(request) {
            if (!request.providerLimitIds?.includes('model-in-use')) return { status: 'not_available' };
            await (await import('node:fs/promises')).appendFile(${JSON.stringify(spentGrants)}, request.providerCreditId + '\\n');
            return { status: 'consumed' };
          },
        },` : ''}
        async ${options?.withoutQuotaReader ? 'unusedQuota' : 'quota'}(context) {
          if (await context.credentials.get('token') !== 'fixture-token') throw new Error('Unexpected quota credential');
          ${options?.accountConfiguredQuota ? "if (context.configuration.values.endpoint !== 'https://' + context.account.accountId + '.provider.test/quota') throw new Error('Unexpected quota endpoint');" : ''}
          await (await import('node:fs/promises')).appendFile(${JSON.stringify(marker)}, context.account.accountId + '\\n');
          ${options?.retryAfterMs !== undefined || options?.resetAtMs !== undefined ? `throw Object.assign(new Error('Provider quota backoff'), ${JSON.stringify({ status: 429, retryAfterMs: options?.retryAfterMs, resetAtMs: options?.resetAtMs, quotaFetchErrorCode: 'provider_backoff' })});` : ''}
          ${options?.nativeFailure ? `throw Object.assign(new Error('Private provider failure'), ${JSON.stringify(options.nativeFailure)});` : ''}
          const backoff = ${JSON.stringify(options?.retryAfterMsByProfileId ?? {})}[context.account.accountId];
          if (backoff) throw Object.assign(new Error('Provider quota backoff'), { status: 429, retryAfterMs: backoff, quotaFetchErrorCode: 'provider_backoff' });
          if (${JSON.stringify(options?.unavailableProfileIds ?? [])}.includes(context.account.accountId)) throw new Error('Provider quota unavailable');
          const scripted = ${options?.scriptedObservation
            ? `JSON.parse(await (await import('node:fs/promises')).readFile(${JSON.stringify(observationScript)}, 'utf8'))`
            : 'null'};
          return { observedAtMs: scripted?.observedAtMs ?? ${now}, ${options?.failQuota ? `...(() => { throw new Error('Provider quota unavailable'); })(),` : ''} ${options?.organizationQuota ? `providerOrganizationId: await context.credentials.get('organizationUuid'),` : ''} limits: ${JSON.stringify(options?.quotaLimitsByProfileId ?? {})}[context.account.accountId] ?? [{ id: 'weekly', used: 100 - (${JSON.stringify(options?.remainingByProfileId ?? {})}[context.account.accountId] ?? 75), remaining: ${JSON.stringify(options?.remainingByProfileId ?? {})}[context.account.accountId] ?? 75 }] };
        }
      });
    }` },
  }] });
  const credentials = { token: 'happy-token', encryption: null } satisfies StoredCredentials;
  const readCredential = vi.fn(async ({ ref }: Readonly<{ ref: QualifiedConnectedAccountProfileV4['ref']; signal?: AbortSignal }>) => {
    const selectedProfile = (options?.profiles ?? [profile]).find(candidate =>
      candidate.ref.accountId === ref.accountId && candidate.ref.service.pluginId === ref.service.pluginId
      && candidate.ref.service.localId === ref.service.localId);
    if (!selectedProfile) throw new Error('Unexpected quota account credential read');
    return QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({ ref, authenticationModeId: 'manual',
      revisionSemantics: 'revisioned', credentialRevision: selectedProfile.credentialRevision,
      configurationRevision: options?.accountConfiguredQuota ? selectedProfile.configurationRevision : null,
      content: { t: 'plain', v: { v: 1, values: { token: 'fixture-token', ...(options?.organizationQuota ? { organizationUuid: selectedProfile.providerIdentity?.organizationId ?? '' } : {}) } } },
      metadata: { providerIdentity: selectedProfile.providerIdentity, displayName: selectedProfile.displayName, scopes: [] } });
  });
  const unexpectedConfiguration = async (): Promise<never> => { throw new Error('Unexpected quota configuration I/O'); };
  const owner = createQualifiedConnectedAccountEstablishedRuntimeOwner({ reloadController: runtime.controller, credentials,
    getAccountEncryptionMode: async () => 'plain', readCredential, readConfiguration: async ({ target }) => {
      if (!options?.accountConfiguredQuota) return null;
      const selected = options.profiles?.find(candidate => candidate.ref.accountId === target.ref.accountId);
      if (!selected?.configurationRevision || !selected.credentialRevision) return null;
      return {
        target, authenticationModeId: 'manual', revisionSemantics: 'revisioned',
        credentialRevision: selected.credentialRevision, configurationRevision: selected.configurationRevision,
        configurationContent: { t: 'plain', v: {
          values: { endpoint: `https://${target.ref.accountId}.provider.test/quota` }, secretRefs: {},
        } },
      };
    },
    configuration: { read: unexpectedConfiguration, secrets: {
      admit: options?.accountConfiguredQuota ? async () => undefined : unexpectedConfiguration,
      has: unexpectedConfiguration, read: unexpectedConfiguration,
    } } });
  return { owner, credentials, readCredential, marker, observationScript, spentGrants, reloadController: runtime.controller,
    resolveConsent: (serviceRef: QualifiedConnectedAccountProfileV4['ref']['service']) =>
      resolveConnectedAccountStatusConsentContext(runtime!.registry.contributes, serviceRef),
    resolveUsageIdentity: async (serviceRef: QualifiedConnectedAccountProfileV4['ref']['service']) =>
      runtime!.registry.contributes.connectedAccountDescriptorsById.get(`${serviceRef.pluginId}/${serviceRef.localId}`)?.definition.usageIdentity ?? null,
  };
}

it('uses fresh Account authority on every due quota tick that can reseal retained quota Refresh outcomes', async () => {
  const homeUrl = 'https://quota-rotated-home.test';
  const now = 1_000_000;
  const oldSecret = new Uint8Array(32).fill(7);
  const recoverySecret = new Uint8Array(32).fill(9);
  const contentRoot = deriveAccountContentRootV2(recoverySecret);
  const { publicKey, secretKey } = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(contentRoot));
  secretKey.fill(0);
  const locator = tweetnacl.sign.keyPair.fromSeed(oldSecret).publicKey;
  const scope = { homeId: 'srv_quota_rotated_home', accountId: 'rotated-quota-account', locator };
  const toWire = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
  const token = `e30.${Buffer.from(JSON.stringify({ sub: scope.accountId, sid: 'terminal-sign-in' })).toString('base64url')}.sig`;
  const credentials = { token, encryption: { type: 'rotatedContent', contentRoot, recoveryLocator: locator } } satisfies StoredCredentials;
  const currentness = { mode: 'e2ee', version: 2, updatedAt: now, accountScopedWriteV2At: now - 1,
    signingKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(locator),
    contentKeyFingerprint: 'predecessor-content-fingerprint', rotatedContentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(publicKey) };
  const oldMaterial = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(13) };
  const capsule = sealAccountRecoveryHistoryV1({ scope, recoverySecret, legacyContentKey: oldMaterial.machineKey,
    legacySecretboxKey: oldSecret, predecessorContentRoots: [deriveAccountContentRootV2(oldSecret)], randomBytes: tweetnacl.randomBytes });
  const signingSeed = deriveAccountSigningSeedV2(recoverySecret);
  const binding = { v: 2 as const, homeId: scope.homeId, accountId: scope.accountId, ed25519Pk: toWire(locator),
    xWingDraft11Pk: toWire(publicKey), mlDsa65Pk: toWire(await deriveAccountMlDsa65PublicKey(signingSeed)),
    previousBindingDigest: toWire(new Uint8Array(32).fill(3)), historyDigest: computeAccountRecoveryHistoryDigestV1(capsule),
    expectedPasswordRevision: null, passwordEnvelopeDigest: null };
  const possessionSignature = toWire(await signAccountMlDsa65(createAccountRecoveryRotationPossessionSigningInputV1(binding),
    signingSeed, tweetnacl.randomBytes));
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.rotated-quota', localId: 'account' }, accountId: 'work' }, status: 'connected',
    authenticationModeId: 'manual', revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv',
    configurationRevision: 'cfg-current', configurationReady: true, providerIdentity: { accountId: 'provider-account' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { accountConfiguredQuota: true });
  const source = { ref: profile.ref, bindingKind: 'account' as const };
  const providerId = buildQualifiedPluginContributionKey(source.ref.service);
  const recordKey = { providerId, accountSubjectId: 'provider-account', subjectKind: 'account' as const, quotaScope: 'account' as const };
  const retained: ProviderAccountUsageSnapshotV1 = { v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
    providerId, accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId }, observedAtMs: now - 1_000,
    fetchedAtMs: now - 1_000, staleAfterMs: 120_000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
    meters: [{ meterId: 'weekly', label: 'Weekly', used: 25, remaining: 75, limit: 100, utilizationPct: 25,
      unit: 'requests', resetsAt: now + 60_000, status: 'ok', details: {} }] };
  const sealed = sealProviderAccountUsageSnapshot({ writePolicy: predecessorUsageWritePolicy, material: oldMaterial,
    snapshot: retained, randomBytes: tweetnacl.randomBytes });
  const content = { t: 'encrypted', c: sealed.ciphertext };
  const metadata = { status: 'ok', fetchedAt: retained.fetchedAtMs, staleAfterMs: retained.staleAfterMs, refreshRequestedAt: now };
  const quota = { ref: profile.ref, content, metadata, sourceResolution: { source, recordId: retained.recordId,
    providerAccountId: recordKey.accountSubjectId, fetchedAt: retained.fetchedAtMs, staleAfterMs: retained.staleAfterMs } };
  let revoked = false;
  const durableWrites: ReturnType<typeof QualifiedProviderAccountUsageWriteV4Schema.parse>[] = [];
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    expect(String(url)).toBe(`${homeUrl}/v1/features/authenticated`);
    expect(new Headers(options?.headers).get('authorization')).toBe(`Bearer ${token}`);
    return Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId: scope.homeId } } });
  });
  const get = vi.spyOn(axios, 'get').mockImplementation(async (url, options) => {
    expect(options?.headers?.Authorization).toBe(`Bearer ${token}`);
    expect(new URL(url).origin).toBe(homeUrl);
    switch (new URL(url).pathname) {
      case '/v1/account/encryption/currentness':
        return revoked ? { status: 401, data: { error: 'unauthorized' } } : { status: 200, data: currentness };
      case '/v1/account/encryption': return { status: 200, data: { mode: currentness.mode, updatedAt: currentness.updatedAt } };
      case '/v4/connect/qualified/quotas': return { status: 200, data: quota };
      case '/v4/connect/qualified/provider-account-usage/record':
        return { status: 200, data: { content, metadata, sources: [source] } };
      case '/v4/connect/qualified/provider-account-usage/day-summaries':
        return { status: 200, data: { summaries: [], missingDays: [] } };
      default: throw new Error(`Unexpected quota read ${url}`);
    }
  });
  const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body, options) => {
    expect(options?.headers?.Authorization).toBe(`Bearer ${token}`);
    expect(new URL(url).origin).toBe(homeUrl);
    switch (new URL(url).pathname) {
      case ACCOUNT_RECOVERY_HISTORY_PATH_V1:
        expect(body).toEqual({ homeId: scope.homeId, accountId: scope.accountId, locator: toWire(locator) });
        return { status: 200, data: { binding, possessionSignature, historyCapsule: toWire(capsule) } };
      case PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH: {
        const { queries } = ProviderAccountUsageDaySummaryBatchReadV1Schema.parse(body);
        return { status: 200, data: queries.map((_, index) => JSON.stringify({ index, kind: 'summary', value: {
          status: 'resolved', summaries: [], missingDays: [], maintenance: { summaries: [], missingDays: [] },
        } })).join('\n') };
      }
      case '/v4/connect/qualified/provider-account-usage':
        durableWrites.push(QualifiedProviderAccountUsageWriteV4Schema.parse(body));
        return { status: 200, data: { success: true, source: { status: 'linked' } } };
      default: throw new Error(`Unexpected quota write ${url}`);
    }
  });
  const coordinator = new ConnectedServiceQuotasCoordinator({
    api: await ApiClient.create(credentials),
    credentials, now: () => now, randomBytes: tweetnacl.randomBytes, readAccountSettings: () => ({}),
    accountUsageStore: createProviderAccountUsageStore(), qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner, listScheduledAccounts: async () => [profile],
      resolveAccountStatusConsent: async ref => fixture.resolveConsent(ref), readQuota: readQualifiedConnectedAccountQuotaV4,
    },
  });
  onTestFinished(() => { coordinator.disposeInBandQuotaPersistence(); fetch.mockRestore(); get.mockRestore(); post.mockRestore(); resetServerFeaturesClientForTests(); });

  await runWithServerHttpBaseUrl(homeUrl, () => runWithAccountEncryptionCurrentnessAttempt(async () => {
    const countCurrentness = () => get.mock.calls.filter(([url]) => (
      new URL(url).pathname === '/v1/account/encryption/currentness'
    )).length;
    // A read-only caller can borrow this witness. A write-capable tick must ask Home.
    await expect(readAccountEncryptionCurrentnessForRead({ credentials, token })).resolves.toMatchObject({ version: 2 });
    const afterWarmRead = countCurrentness();
    expect(afterWarmRead).toBe(1);

    await coordinator.tickOnce();
    const afterFirstTick = countCurrentness();
    expect(afterFirstTick - afterWarmRead).toBe(1);

    // Nothing is due after the settled outcome, so an unrelated wake reads no Account authority.
    await coordinator.tickOnce();
    expect(countCurrentness()).toBe(afterFirstTick);

    const requestRefresh = () => coordinator.invalidateInventory({ quotaRefreshRecordIds: [retained.recordId] });
    requestRefresh();
    await coordinator.tickOnce();
    const afterSameClockTick = countCurrentness();
    expect(afterSameClockTick - afterFirstTick).toBe(1);
    expect(durableWrites).toHaveLength(2);

    revoked = true;
    requestRefresh();
    await expect(coordinator.tickOnce(new AbortController().signal))
      .rejects.toMatchObject({ code: 'account_encryption_currentness_unavailable' });
    expect(countCurrentness() - afterSameClockTick).toBe(1);
  }));

  // Each addressed request settles once with its own history lease; the revoked one writes nothing.
  expect(durableWrites).toHaveLength(2);
  const write = durableWrites[0]!;
  expect(write).toMatchObject({ payloadMode: 'sealed_account_scoped_v1', status: 'error', recordId: retained.recordId,
    sealedPayload: { ciphertext: expect.stringMatching(/^pqc2:/) } });
  expect(openSealedProviderAccountUsageSnapshot({ material: { type: 'contentRoot', contentRoot }, sealed: write.sealedPayload! })).toMatchObject({
    ...retained, state: 'error_last_known_good', diagnostics: [{ kind: 'provider_http', code: 'quota_refresh_consent_required', observedAtMs: now }],
  });
  expect(post.mock.calls.map(([url]) => new URL(url).pathname).filter(path => path === ACCOUNT_RECOVERY_HISTORY_PATH_V1)).toHaveLength(2);
  expect(fixture.readCredential).not.toHaveBeenCalled();
});

it.each(['current', 'predecessor'] as const)('batches due quota profiles through the %s Home transport', async home => {
  const now = 1_000_000;
  const service = { pluginId: 'example.quota-batch', localId: 'account' };
  const profiles = ['first', 'second', 'third', 'fourth', 'fifth'].map((accountId): QualifiedConnectedAccountProfileV4 => ({
    ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId }, scopes: [],
  }));
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles });
  const providerId = buildQualifiedPluginContributionKey(service);
  const rows = profiles.map(({ ref }) => {
    const recordKey: ProviderAccountUsageRecordKeyV1 = {
      providerId, accountSubjectId: ref.accountId, subjectKind: 'account', quotaScope: 'account',
    };
    const recordId = buildProviderAccountUsageRecordId(recordKey);
    const snapshot: ProviderAccountUsageSnapshotV1 = {
      v: 1, providerId, recordKey, recordId, accountSubject: { kind: 'providerSubject', id: ref.accountId },
      observedAtMs: now, fetchedAtMs: now, staleAfterMs: 120_000, source: 'providerHttp',
      confidence: 'confirmed', state: 'loaded_empty', meters: [],
    };
    return { ref, sourceResolution: { source: { ref, bindingKind: 'account' }, recordId,
      providerAccountId: ref.accountId, fetchedAt: now, staleAfterMs: snapshot.staleAfterMs },
      content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref }) },
      metadata: { fetchedAt: now, staleAfterMs: snapshot.staleAfterMs, status: 'ok' } };
  });
  const store = createProviderAccountUsageStore();
  let scalarReads = 0;
  const firstScalarRead = createDeferred<void>();
  const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
    if (new URL(String(url)).pathname === '/v4/connect/qualified/quotas') {
      const index = scalarReads++;
      if (home === 'predecessor' && index === 0) await firstScalarRead.promise;
      return { status: 200, data: rows[index] };
    }
    return { status: 200, data: { summaries: [], missingDays: [] } };
  });
  const post = vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
    const { queries } = ProviderAccountUsageDaySummaryBatchReadV1Schema.parse(body);
    if (home === 'predecessor') return { status: 400, data: { error: 'invalid-params' } };
    const frames = queries.map((query, index) => 'quota' in query
      ? { index, kind: 'quota', value: { status: 200, body: rows[index] } }
      : { index, kind: 'summary', value: { status: 'resolved', summaries: [], missingDays: [],
          maintenance: { summaries: [], missingDays: [] } } });
    return { status: 200, data: frames.map(frame => JSON.stringify(frame)).join('\n') };
  });
  onTestFinished(() => { get.mockRestore(); post.mockRestore(); });
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null },
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    accountUsageStore: store,
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => profiles,
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());

  const tick = runWithServerHttpBaseUrl('https://quota-batch.test', () => coordinator.tickOnce());
  try {
    if (home === 'predecessor') {
      // The other provider slots remain productive while the first Home read is pending.
      await vi.waitFor(() => expect(scalarReads).toBe(profiles.length));
    }
  } finally {
    firstScalarRead.resolve();
    await tick;
  }

  expect(scalarReads).toBe(home === 'current' ? 0 : profiles.length);
  expect(post.mock.calls.map(([url, body]) => [new URL(String(url)).pathname, body])).toEqual([
    [PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH, { queries: profiles.map(({ ref }) => ({ quota: { ref } })) }],
    [PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH, { queries: expect.arrayContaining(rows.map(({ sourceResolution: { recordId } }) => ({
      recordId, includeCoverage: true, range: { startAtMs: 0, endAtMs: now + 1 }, maintenance: true,
    }))) }],
  ]);
  // Predecessor reads can finish out of order while the first slot is held.
  expect(ProviderAccountUsageDaySummaryBatchReadV1Schema.parse(post.mock.calls[1]?.[1]).queries).toHaveLength(rows.length);
  expect(store.listSnapshots().map(row => row.recordId).sort()).toEqual(rows.map(row => row.sourceResolution.recordId).sort());
  expect(fixture.readCredential).toHaveBeenCalledTimes(0);
});

it.each(['covered-observation', 'exhausted-backoff'] as const)('bounds unchanged qualified quota work after %s', async scenario => {
  const retryMs = 120_000;
  let now = 1_000_000;
  let profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.quota-work', localId: 'account' }, accountId: 'quota-account' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-quota-account' }, scopes: [],
  };
  const failing = scenario === 'exhausted-backoff';
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { retryAfterMs: retryMs });
  const providerId = buildQualifiedPluginContributionKey(profile.ref.service);
  const recordKey: ProviderAccountUsageRecordKeyV1 = {
    providerId, accountSubjectId: 'provider-quota-account', subjectKind: 'account', quotaScope: 'account',
  };
  const recordId = buildProviderAccountUsageRecordId(recordKey);
  let fetchedAt = failing ? now - 130_000 : now;
  let summariesAvailable = true;
  const requests = { accounts: 0, quotas: 0, summaries: 0 };
  let identityReads = 0;
  let fullInventoryReads = 0;
  const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
    switch (new URL(String(url)).pathname) {
      case '/v4/connect/qualified/accounts':
        requests.accounts++;
        return { status: 200, data: { service: profile.ref.service, accounts: [profile] } };
      case '/v4/connect/qualified/quotas': {
        requests.quotas++;
        const snapshot: ProviderAccountUsageSnapshotV1 = {
          v: 1, providerId, recordKey, recordId, accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId },
          observedAtMs: fetchedAt, fetchedAtMs: fetchedAt, staleAfterMs: failing ? 120_000 : 720_000, source: 'providerHttp',
          confidence: 'confirmed', state: 'loaded_empty', meters: [],
        };
        return { status: 200, data: { ref: profile.ref,
          sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' }, recordId,
            providerAccountId: recordKey.accountSubjectId, fetchedAt, staleAfterMs: snapshot.staleAfterMs },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref: profile.ref }) },
          metadata: { fetchedAt, staleAfterMs: snapshot.staleAfterMs, status: 'ok' },
        } };
      }
      case '/v4/connect/qualified/provider-account-usage/day-summaries':
        requests.summaries++;
        return summariesAvailable
          ? { status: 200, data: { summaries: [], missingDays: [] } }
          : { status: 503, data: {} };
      default:
        throw new Error('Unexpected quota fixture route');
    }
  });
  onTestFinished(() => get.mockRestore());
  const inventory = createDaemonConnectedAccountPurposeBindingRuntime({
    reloadController: fixture.reloadController, establishedRuntimeOwner: fixture.owner,
    resolveQualifiedConnectedAccountV4Support: () => 'advertised', coordinatorInventoryIsObserved: () => true,
    qualifiedApi: {
      listAccounts: (service, signal) => listQualifiedConnectedAccountsV4({ token: fixture.credentials.token, service, signal }),
      listAccountsForServices: (services, signal) => listQualifiedConnectedAccountsV4({ token: fixture.credentials.token, services, signal }),
      listGroups: async () => ({ groups: [] }), readGroup: async () => null,
    },
  });
  const coordinator = createQuotaCoordinatorFixture({
    credentials: fixture.credentials,
    now: () => now, randomBytes: length => new Uint8Array(length),
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: async (service) => {
        identityReads++;
        return fixture.resolveUsageIdentity(service);
      },
      listScheduledAccounts: (service, signal) => {
        if (!service) fullInventoryReads++;
        return inventory.listCoordinatorAccounts(signal, service ?? profile.ref.service);
      },
      writeProviderAccountUsage: async () => ({ success: true }),
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  const release = inventory.subscribeInvalidations(event => coordinator.invalidateInventory(event));
  onTestFinished(release);
  const tick = () => runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.tickOnce());
  // One cold pass for one account: one inventory read, one quota read, one day-summary read.
  const initial = await tick();
  expect({ initial, requests }).toEqual({
    initial: { nextAutomaticRunAfterMs: failing ? retryMs : null },
    requests: { accounts: 1, quotas: 1, summaries: 1 },
  });
  // Reading retained evidence and acquiring a new observation share the tick's identity.
  expect(identityReads).toBe(1);
  const providerInvocations = () => readFile(fixture.marker, 'utf8').catch(() => '');

  if (failing) {
    expect(await providerInvocations()).toBe('quota-account\n');
    profile = { ...profile, status: 'needs_reauth' };
    now += retryMs;
    inventory.invalidate();
  }
  const due = await tick();
  for (let wake = 0; wake < 5; wake++) {
    now++;
    await tick();
  }

  // A terminal credential refusal consumes the expired retry. It cannot arm
  // another immediate pass over the same stored evidence.
  expect({ due, requests, provider: await providerInvocations() }).toEqual({
    due: { nextAutomaticRunAfterMs: null },
    requests: { accounts: failing ? 2 : 1, quotas: failing ? 2 : 1, summaries: 1 },
    provider: failing ? 'quota-account\n' : '',
  });

  const refresh = () => inventory.invalidate({ quotaRefreshOnly: true, quotaRefreshRecordIds: [recordId] });
  let automaticRun: (() => void) | undefined;
  const loop = startConnectedServiceQuotasLoop({ enabled: true, tickMs: retryMs,
    coordinator: createConnectedServiceQuotaLoopCoordinator({ coordinator }),
    subscribeWake: inventory.subscribeInvalidations, onTickError: () => {},
    setTimeoutFn: callback => { automaticRun = callback; return callback; },
    clearTimeoutFn: callback => { if (callback === automaticRun) automaticRun = undefined; },
  })!;
  const refreshed = createDeferred<void>();
  loop.subscribeAfterTick(() => refreshed.resolve());
  const beforeAddressedWake = fullInventoryReads;
  try {
    runWithServerHttpBaseUrl('https://quota-work.test', refresh);
    await refreshed.promise;
    expect(fullInventoryReads - beforeAddressedWake).toBe(0);
    await vi.waitFor(() => expect(automaticRun).toBeTypeOf('function'));
    const scheduled = createDeferred<void>();
    loop.subscribeAfterTick(() => scheduled.resolve());
    runWithServerHttpBaseUrl('https://quota-work.test', automaticRun!);
    await scheduled.promise;
    expect(fullInventoryReads - beforeAddressedWake).toBe(1);
  } finally {
    await loop.stop();
  }
  await tick();
  expect(requests).toEqual({ accounts: failing ? 2 : 1, quotas: failing ? 3 : 2, summaries: 1 });

  fetchedAt = now;
  refresh();
  await tick();
  await tick();
  expect(requests).toEqual({ accounts: failing ? 2 : 1, quotas: failing ? 4 : 3, summaries: 2 });

  if (!failing) {
    summariesAvailable = false;
    fetchedAt = ++now;
    refresh();
    expect.soft(await tick()).toEqual({ nextAutomaticRunAfterMs: null });
    for (let minute = 0; minute < 10; minute++) {
      now += 60_000;
      await tick();
    }
    expect(requests).toEqual({ accounts: 1, quotas: 4, summaries: 3 });
    summariesAvailable = true;
    coordinator.invalidateInventory({ resetQuotaSchedule: true });
    await expect(tick()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
    await tick();
    expect(requests).toEqual({ accounts: 1, quotas: 5, summaries: 4 });
  }
  expect(await providerInvocations()).toBe(failing ? 'quota-account\n' : '');
});

it.each([
  { name: 'SDK network failure', failure: { quotaFetchErrorCode: 'network', providerCode: '-32082' }, loggedCode: 'network' },
  {
    name: 'empty native Muse usage response',
    // The native Muse replay of an empty usage/refresh result throws this PluginError.
    failure: { code: 'plugin_connected_account_usage_unavailable', details: { reason: 'safe_source_unavailable' }, retryable: false },
    loggedCode: 'plugin_connected_account_usage_unavailable',
  },
  {
    name: 'unrecognized error codes',
    failure: { quotaFetchErrorCode: 'private-provider-value', code: 'private-plugin-code', providerCode: '-32082' },
    loggedCode: undefined,
  },
])('reports only the bounded failure cause for failed quota probes ($name)', async ({ failure, loggedCode }) => {
  let now = 1_000_000;
  const interval = 60_000;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.quota-work', localId: 'account' }, accountId: 'quota-account' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-quota-account' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, {
    nativeFailure: failure,
  });
  const traces: unknown[] = [];
  const log = vi.spyOn(logger, 'infoFile').mockImplementation((message, fields) => {
    if (message === '[DAEMON RUN] Scheduled quota record') traces.push(fields);
  });
  onTestFinished(() => log.mockRestore());
  const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/v4/connect/qualified/provider-account-usage/day-summaries') {
      return { status: 200, data: { summaries: [], missingDays: [] } };
    }
    throw new Error('Unexpected quota fixture route');
  });
  onTestFinished(() => get.mockRestore());
  const writes = vi.fn(async () => ({ success: true as const, source: { status: 'linked' as const } }));
  const coordinator = createQuotaCoordinatorFixture({
    credentials: fixture.credentials,
    probeIntervalMs: interval, now: () => now, randomBytes: length => new Uint8Array(length),
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null, getConnectedServiceCredentialSealed: async () => null },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile], readQuota: async () => null,
      writeProviderAccountUsage: writes,
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  const tick = () => runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.tickOnce());
  expect.soft(await tick()).toEqual({ nextAutomaticRunAfterMs: null });
  for (let minute = 0; minute < 10; minute++) {
    now += interval;
    await tick();
  }
  expect(await readFile(fixture.marker, 'utf8')).toBe('quota-account\n');

  coordinator.invalidateInventory({ resetQuotaSchedule: true });
  await expect(tick()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
  expect(await readFile(fixture.marker, 'utf8')).toBe('quota-account\nquota-account\n');
  const attempts = traces.filter(trace => isRecord(trace) && trace.providerOutcome === 'failed');
  expect(attempts).toHaveLength(2);
  expect(writes.mock.calls.length).toBeGreaterThan(0);
  const diagnostics = JSON.stringify(attempts);
  expect(diagnostics).not.toContain('Private provider failure');
  expect(diagnostics).not.toContain('-32082');
  expect(diagnostics).not.toContain('safe_source_unavailable');
  expect(diagnostics).not.toContain('private-plugin-code');
  for (const trace of attempts) {
    expect(trace).toMatchObject({ providerOutcome: 'failed', nextDueDelayMs: null });
    expect(isRecord(trace) ? trace.quotaFailure : null).toBe(loggedCode);
  }
});

describe('provider account status consent', () => {
  const service = { pluginId: 'example.quota-work', localId: 'account' };
  const agent = { pluginId: 'example.quota-work', localId: 'agent' };
  const providerAccountId = 'provider-quota-account';
  const consent = { service, consent: { notice: 'Reads usage from the provider account service.', learnMoreUrl: 'https://provider.test/faq' }, agents: [agent] };
  // A default-on usage reader: no consent declaration, only the per-service switch.
  const usageReader = { service, consent: null, agents: [agent] };
  const profile = {
    ref: { service, accountId: 'quota-account' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: providerAccountId }, scopes: [],
  } satisfies QualifiedConnectedAccountProfileV4;
  const pool = (accountIds: readonly string[]) => buildQualifiedConnectedAccountGroupV4Fixture({
    service, groupId: 'pool', activeProfileId: accountIds[0], memberProfileIds: accountIds });

  async function harness(input: Readonly<{ settingOn: boolean; poolMembers: readonly string[]; failing?: true;
    defaultOn?: true; usageReads?: Record<string, boolean>; accountUsageStore?: true;
    configured?: true; sibling?: true; siblingService?: QualifiedConnectedAccountProfileV4['ref']['service'];
    resolveConsentBoundary?: (service: QualifiedConnectedAccountProfileV4['ref']['service']) => Promise<void> }>) {
    let now = 1_000_000;
    let current = input.configured ? { ...profile, configurationRevision: 'exact-source-configuration-1' } : profile;
    let refreshRequestedAt: number | undefined;
    let poolMembers = input.poolMembers;
    const recordKey: ProviderAccountUsageRecordKeyV1 = {
      providerId: buildQualifiedPluginContributionKey(service), accountSubjectId: providerAccountId,
      subjectKind: 'account', quotaScope: 'account',
    };
    const recordId = buildProviderAccountUsageRecordId(recordKey);
    const sibling = { ...current, ref: { service: input.siblingService ?? profile.ref.service, accountId: 'sibling-quota-account' },
      providerIdentity: { accountId: 'provider-sibling-quota-account' } };
    const withSibling = input.configured || input.sibling;
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now,
      { ...(input.failing ? { unavailableProfileIds: [profile.ref.accountId] } : {}),
        ...(withSibling ? { profiles: [current, sibling] } : {}),
        ...(input.configured ? { accountConfiguredQuota: true } : {}) });
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (new URL(String(url)).pathname === '/v4/connect/qualified/provider-account-usage/day-summaries') {
        return { status: 200, data: { summaries: [], missingDays: [] } };
      }
      throw new Error('Unexpected quota fixture route');
    });
    onTestFinished(() => get.mockRestore());
    const listGroups = vi.fn(async () => poolMembers.length > 0 ? [pool(poolMembers)] : []);
    const resolveConsent = vi.fn(async (selected: QualifiedConnectedAccountProfileV4['ref']['service']) => {
      await input.resolveConsentBoundary?.(selected);
      return input.defaultOn ? usageReader : input.configured ? fixture.resolveConsent(service) : consent;
    });
    const readAccountSettings = vi.fn(() => accountSettingsParse({
      ...(input.settingOn ? { connectedAccountStatusEnabledByTargetKey: { 'agent:example.quota-work/agent': true } } : {}),
      ...(input.usageReads ? { connectedServicesAccountUsageReadsByServiceIdV1: input.usageReads } : {}),
    }));
    const coordinator = createQuotaCoordinatorFixture({
      credentials: fixture.credentials, probeIntervalMs: 60_000,
      now: () => now, randomBytes: length => new Uint8Array(length),
      ...(input.accountUsageStore ? { accountUsageStore: createProviderAccountUsageStore() } : {}),
      readAccountSettings,
      api: { getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null, getConnectedServiceCredentialSealed: async () => null },
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: async () => withSibling ? [current, sibling] : [current],
        readQuota: async ({ ref }) => {
          if (ref.accountId !== profile.ref.accountId || refreshRequestedAt === undefined) return null;
          const fetchedAt = refreshRequestedAt - 1_000;
          const staleAfterMs = 120_000;
          const snapshot: ProviderAccountUsageSnapshotV1 = {
            v: 1, providerId: recordKey.providerId, recordKey, recordId,
            accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId },
            observedAtMs: fetchedAt, fetchedAtMs: fetchedAt, staleAfterMs,
            source: 'providerHttp', confidence: 'confirmed', state: 'loaded_empty', meters: [],
          };
          return {
            ref, sourceResolution: { source: { ref, bindingKind: 'account' }, recordId,
              providerAccountId: recordKey.accountSubjectId, fetchedAt, staleAfterMs },
            content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref }) },
            metadata: { fetchedAt, staleAfterMs, status: 'ok', refreshRequestedAt },
          };
        },
        writeProviderAccountUsage: async () => {
          refreshRequestedAt = undefined;
          return { success: true as const, source: { status: 'linked' as const } };
        },
        resolveAccountStatusConsent: resolveConsent, listGroups,
        listGroupQuotaTargets: async () => [{ profile: current, groupGeneration: 1 }],
      },
    });
    onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
    return {
      tick: () => runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.tickOnce()),
      providerReads: async () => (await readFile(fixture.marker, 'utf8').catch(() => '')).split('\n').filter(Boolean).length,
      reachedAccounts: async () => (await readFile(fixture.marker, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean),
      advance: (ms: number) => { now += ms; },
      registerPoolSession: () => coordinator.registerSpawnTarget({
        pid: 123, sessionId: 'active-pool',
        connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
          [buildQualifiedPluginContributionKey(service)]: { source: 'connected', selection: 'group', groupId: 'pool' },
        } },
        connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group', serviceId: buildQualifiedPluginContributionKey(service), groupId: 'pool',
          activeProfileId: profile.ref.accountId, fallbackProfileId: profile.ref.accountId, generation: 1,
        }]) },
      }),
      requestRefresh: () => {
        refreshRequestedAt = now;
        coordinator.invalidateInventory({ quotaRefreshRecordIds: [recordId], quotaRefreshOnly: true });
      },
      reconnect: () => { current = { ...current, credentialRevision: 'csr_bcdefghijklmnopqrstuvw' }; },
      listGroups,
      resolveConsent,
      readAccountSettings,
      setPoolMembers: (members: readonly string[]) => {
        poolMembers = members;
        coordinator.invalidateInventory({ services: [service] });
      },
      listStatusReadAccounts: () => coordinator.listStatusReadAccounts(),
      probe: () => runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.probeGroupQuotaSnapshots({
        serviceId: buildQualifiedPluginContributionKey(service) as never, groupId: 'pool', profileIds: [profile.ref.accountId] })),
    };
  }

  it('polls a default-on usage reader with no setting stored, without reading pool membership', async () => {
    const run = await harness({ settingOn: false, poolMembers: [], defaultOn: true });
    await run.tick();
    expect(await run.providerReads()).toBe(1);
    expect(run.listGroups).not.toHaveBeenCalled();
  });

  it('refreshes only active pool members at the staleness deadline', async () => {
    const run = await harness({ settingOn: false, defaultOn: true, poolMembers: [profile.ref.accountId],
      sibling: true, accountUsageStore: true });
    run.registerPoolSession();
    await run.tick();
    const first = await run.reachedAccounts();
    expect(first.toSorted()).toEqual([profile.ref.accountId, 'sibling-quota-account'].toSorted());

    run.advance(60_000);
    await run.tick();
    expect((await run.reachedAccounts()).slice(first.length)).toEqual([profile.ref.accountId]);
  });

  it('stops polls and pre-switch probes of a default-on reader when its switch is off, pool members included', async () => {
    const run = await harness({ settingOn: false, poolMembers: [profile.ref.accountId], defaultOn: true, accountUsageStore: true,
      usageReads: { [buildQualifiedPluginContributionKey(service)]: false } });
    await run.tick();
    run.advance(60_000);
    await run.tick();
    // Nothing to probe is settled, not missing proof: selection proceeds on runtime evidence and failures.
    await expect(run.probe()).resolves.toMatchObject({ status: 'complete', completedProfileCount: 1 });
    expect(await run.providerReads()).toBe(0);
    await expect(run.listStatusReadAccounts()).resolves.toEqual([]);
  });

  it('keeps a consent service off when its per-service switch is off, even with the earlier Agent value on', async () => {
    const run = await harness({ settingOn: true, poolMembers: [], usageReads: { [buildQualifiedPluginContributionKey(service)]: false } });
    await run.tick();
    expect(await run.providerReads()).toBe(0);
  });

  it.each([
    ['neither consent', { settingOn: false, poolMembers: [] }, []],
    ['the Agent setting', { settingOn: true, poolMembers: [] }, [profile.ref]],
    ['pool membership', { settingOn: false, poolMembers: [profile.ref.accountId] }, [profile.ref]],
  ] as const)('lists an account for startup hydration only with consent (%s)', async (_label, consentInput, expected) => {
    const run = await harness(consentInput);
    await expect(run.listStatusReadAccounts()).resolves.toEqual(expected);
    expect(await run.providerReads()).toBe(0);
  });

  it('starts independent service consent reads in one startup wave', async () => {
    const secondService = { pluginId: 'example.quota-other', localId: 'account' };
    const firstStarted = Promise.withResolvers<void>();
    const releaseFirst = Promise.withResolvers<void>();
    const run = await harness({ settingOn: true, poolMembers: [], sibling: true, siblingService: secondService,
      async resolveConsentBoundary(selected) {
        if (selected.pluginId === service.pluginId) {
          firstStarted.resolve();
          await releaseFirst.promise;
        }
      },
    });
    const listing = run.listStatusReadAccounts();
    await firstStarted.promise;
    try {
      expect(run.resolveConsent.mock.calls.map(([selected]) => selected)).toEqual([service, secondService]);
    } finally { releaseFirst.resolve(); await listing; }
    await expect(listing).resolves.toEqual([profile.ref, { service: secondService, accountId: 'sibling-quota-account' }]);
  });

  it('skips consent reads for a parked account and reopens it when its pool changes', async () => {
    const run = await harness({ settingOn: false, poolMembers: [] });
    await expect(run.tick()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
    expect(run.readAccountSettings).toHaveBeenCalledTimes(1);
    expect(run.listGroups).toHaveBeenCalledTimes(1);

    for (let wake = 0; wake < 3; wake++) await run.tick();
    expect(run.readAccountSettings).toHaveBeenCalledTimes(1);
    expect(run.listGroups).toHaveBeenCalledTimes(1);
    expect(await run.providerReads()).toBe(0);

    run.setPoolMembers([profile.ref.accountId]);
    await run.tick();
    expect(run.readAccountSettings).toHaveBeenCalledTimes(2);
    expect(run.listGroups).toHaveBeenCalledTimes(2);
    expect(await run.providerReads()).toBe(1);
  });

  it('keeps the pool membership observation on an addressed refresh without a group change', async () => {
    const run = await harness({ settingOn: false, poolMembers: [] });
    await run.tick();
    expect(run.listGroups).toHaveBeenCalledTimes(1);
    run.advance(16 * 60_000);
    run.requestRefresh();
    await run.tick();
    expect(run.listGroups).toHaveBeenCalledTimes(1);
    expect(await run.providerReads()).toBe(0);
  });

  it('reads nothing for an account with neither consent', async () => {
    const run = await harness({ settingOn: false, poolMembers: [] });
    await run.tick();
    run.advance(60_000);
    await run.tick();
    expect(await run.providerReads()).toBe(0);
  });

  it('reads usage when the Agent setting is on, without a pool', async () => {
    const run = await harness({ settingOn: true, poolMembers: [] });
    await run.tick();
    expect(await run.providerReads()).toBe(1);
  });

  it('reads usage for a pool member with the setting off', async () => {
    const run = await harness({ settingOn: false, poolMembers: [profile.ref.accountId], sibling: true });
    await run.tick();
    expect(await run.reachedAccounts()).toEqual([profile.ref.accountId]);
    expect(run.listGroups).toHaveBeenCalledWith(expect.objectContaining({ service }));
    expect(run.listGroups).toHaveBeenCalledTimes(1);
    expect(run.resolveConsent).toHaveBeenCalledTimes(1);
  });

  it('admits only the configured account opted into usage, even with sibling pool and service consent', async () => {
    const usageReads: Record<string, boolean> = { [buildQualifiedPluginContributionKey(service)]: true };
    const run = await harness({ configured: true, settingOn: true, poolMembers: ['sibling-quota-account'], usageReads });
    await run.tick();
    expect(await run.reachedAccounts()).toEqual([]);
    usageReads[buildQualifiedConnectedAccountLocalSubjectId(profile.ref)] = true;
    run.requestRefresh();
    await run.tick();
    expect(await run.reachedAccounts()).toEqual([profile.ref.accountId]);
    run.advance(60_000);
    await run.tick();
    expect([...new Set(await run.reachedAccounts())]).toEqual([profile.ref.accountId]);
    await expect(run.listStatusReadAccounts()).resolves.toEqual([profile.ref]);
    expect(run.listGroups).not.toHaveBeenCalled();
  });

  it('stops background polling of an idle failing account with an observable log, and resumes on reconnect', async () => {
    const messages: string[] = [];
    const log = vi.spyOn(logger, 'infoFile').mockImplementation(message => { messages.push(String(message)); });
    onTestFinished(() => log.mockRestore());
    const run = await harness({ settingOn: true, poolMembers: [], failing: true });
    await expect(run.tick()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
    for (let wake = 0; wake < 3; wake++) {
      run.advance(60_000);
      await run.tick();
    }
    expect(await run.providerReads()).toBe(1);
    expect(messages).toContain('[ConnectedServices] Quota polling paused after a failure; resumes on next use or refresh');
    run.reconnect();
    await run.tick();
    expect(await run.providerReads()).toBe(2);
  });
});

it.each([1, 2])('reads one day index request after processing two due profiles over %i records', async (recordCount) => {
  const now = 1_000_000;
  const service = { pluginId: 'example.quota-work', localId: 'account' };
  const profiles = [0, 1].map((index): QualifiedConnectedAccountProfileV4 => ({
    ref: { service, accountId: `quota-profile-${index}` },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: `provider-account-${index % recordCount}` }, scopes: [],
  }));
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles });
  const providerId = buildQualifiedPluginContributionKey(service);
  const recordKeys = profiles.map((profile): ProviderAccountUsageRecordKeyV1 => ({
    providerId, accountSubjectId: profile.providerIdentity!.accountId!, subjectKind: 'account', quotaScope: 'account',
  }));
  const recordIds = recordKeys.map(buildProviderAccountUsageRecordId);
  const trace: unknown[] = [];
  const log = vi.spyOn(logger, 'infoFile').mockImplementation((message, fields) => {
    if (message === '[DAEMON RUN] Scheduled quota record') trace.push(fields);
  });
  onTestFinished(() => log.mockRestore());
  const detailWrites: string[] = [];
  const detailsAtDayIndex: string[][] = [];
  const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
    if (new URL(String(url)).pathname !== '/v4/connect/qualified/provider-account-usage/day-summaries') {
      throw new Error('Unexpected quota fixture route');
    }
    detailsAtDayIndex.push([...detailWrites]);
    return { status: 200, data: { summaries: [], missingDays: [] } };
  });
  onTestFinished(() => get.mockRestore());
  const batch = vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
    expect(new URL(String(url)).pathname).toBe(PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH);
    const { queries } = ProviderAccountUsageDaySummaryBatchReadV1Schema.parse(body);
    detailsAtDayIndex.push([...detailWrites]);
    return { status: 200, data: queries.map((_, index) => JSON.stringify({ index, kind: 'summary', value: {
      status: 'resolved', summaries: [], missingDays: [], maintenance: { summaries: [], missingDays: [] },
    } })).join('\n') };
  });
  onTestFinished(() => batch.mockRestore());
  const coordinator = createQuotaCoordinatorFixture({
    credentials: fixture.credentials,
    now: () => now, randomBytes: length => new Uint8Array(length),
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null, getConnectedServiceCredentialSealed: async () => null },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: fixture.resolveUsageIdentity,
      listScheduledAccounts: async () => profiles,
      readQuota: async ({ ref }) => {
        const index = profiles.findIndex(profile => profile.ref.accountId === ref.accountId);
        const recordKey = recordKeys[index]!;
        const recordId = recordIds[index]!;
        const fetchedAt = now - 10_000;
        const snapshot: ProviderAccountUsageSnapshotV1 = {
          v: 1, providerId, recordKey, recordId, accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId },
          observedAtMs: fetchedAt, fetchedAtMs: fetchedAt, staleAfterMs: 120_000, source: 'providerHttp',
          confidence: 'confirmed', state: 'loaded_empty', meters: [],
        };
        return { ref, sourceResolution: { source: { ref, bindingKind: 'account' }, recordId,
          providerAccountId: recordKey.accountSubjectId, fetchedAt, staleAfterMs: snapshot.staleAfterMs },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref }) },
          metadata: { fetchedAt, staleAfterMs: snapshot.staleAfterMs, status: 'ok', refreshRequestedAt: now },
        };
      },
      writeProviderAccountUsage: async ({ write }) => {
        detailWrites.push(QualifiedProviderAccountUsageWriteV4Schema.parse(write).recordId);
        return { success: true, source: { status: 'linked' } };
      },
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  await runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.tickOnce());

  // The accounts are read side by side, so either one may be saved first; the day index follows both.
  expect([...detailWrites].sort()).toEqual([...recordIds].sort());
  expect(detailsAtDayIndex).toEqual([detailWrites]);
  const dayIndex = batch.mock.calls[0]?.[1] as { queries: { recordId: string }[] } | undefined;
  if (recordCount === 2) expect(dayIndex?.queries.toSorted((left, right) => recordIds.indexOf(left.recordId) - recordIds.indexOf(right.recordId)))
    .toEqual(recordIds.map(recordId => ({ recordId, includeCoverage: true, range: { startAtMs: 0, endAtMs: now + 1 }, maintenance: true })));
  expect(trace).toEqual([...new Set(recordIds)].map(recordId => ({
    record: createHash('sha256').update(recordId).digest('hex').slice(0, 10),
    reason: 'due:poll', nextDueDelayMs: null,
    providerOutcome: 'ok', writeResult: 'written',
  })));
  trace.length = 0;
  await runWithServerHttpBaseUrl('https://quota-work.test', () => coordinator.tickOnce());
  expect(trace).toEqual([...new Set(recordIds)].map(recordId => ({
    record: createHash('sha256').update(recordId).digest('hex').slice(0, 10),
    reason: 'not-due:parked', nextDueDelayMs: null,
    providerOutcome: null, writeResult: null,
  })));
});

it('polls actual group members through shared inventory without expanding every scheduled account into every group', async () => {
  const now = 1_000_000;
  const service = { pluginId: 'example.group-inventory', localId: 'account' };
  const profiles: QualifiedConnectedAccountProfileV4[] = Array.from({ length: 40 }, (_, index) => ({
    ref: { service, accountId: `account-${index}` }, status: 'connected', authenticationModeId: 'manual',
    revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null,
    configurationReady: true, providerIdentity: { accountId: `provider-${index}` }, scopes: [],
  }));
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles });
  const groups: QualifiedConnectedAccountGroupV4[] = Array.from({ length: 4 }, (_, index) => ({
    v: 1, ref: { service, groupId: `group-${index}` }, incarnation: `incarnation-${index}`, displayName: `Pool ${index}`,
    activeConnectedAccountId: `account-${index * 2}`, generation: index + 1, runtimeStateRevision: 0,
    policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, state: {}, createdAt: 1, updatedAt: 1,
    members: [index * 2, index * 2 + 1].map(member => ({ v: 1, connectedAccountId: `account-${member}`,
      enabled: true, priority: member, state: {}, createdAt: 1, updatedAt: 1 })),
  }));
  const listAccountsForServices = vi.fn(async (services: readonly typeof service[]) => ({ services, accounts: profiles }));
  const listAccounts = vi.fn(async () => ({ service, accounts: profiles }));
  let groupsReading = 0;
  let peakGroupReads = 0;
  const readGroup = vi.fn(async ({ groupId }: { groupId: string }) => {
    groupsReading++;
    peakGroupReads = Math.max(peakGroupReads, groupsReading);
    await new Promise<void>(resolve => setImmediate(resolve));
    groupsReading--;
    return groups.find(group => group.ref.groupId === groupId) ?? null;
  });
  const inventory = createDaemonConnectedAccountPurposeBindingRuntime({
    reloadController: fixture.reloadController, establishedRuntimeOwner: fixture.owner,
    resolveQualifiedConnectedAccountV4Support: () => 'advertised', coordinatorInventoryIsObserved: () => true,
    qualifiedApi: { listAccountsForServices, listAccounts, listGroups: async () => ({ groups }), readGroup },
  });
  const groupDemands: Array<readonly string[] | undefined> = [];
  const accountUsageStore = createProviderAccountUsageStore();
  const writeProviderAccountUsage = vi.fn(async () => ({ success: true as const }));
  const enteredRead = Promise.withResolvers<void>();
  const releaseReads = Promise.withResolvers<void>();
  let probes = 0;
  let onQuotaRead: (() => void) | undefined;
  const quotas = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, accountUsageStore,
    now: () => now, randomBytes: length => new Uint8Array(length),
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: fixture.resolveUsageIdentity,
      listScheduledAccounts: (service, signal) => inventory.listCoordinatorAccounts(signal, service),
      listGroupQuotaTargets: input => { groupDemands.push(input.accountIds); return inventory.listGroupQuotaTargets(input); },
      readQuota: async () => {
        probes++;
        const notify = onQuotaRead;
        onQuotaRead = undefined;
        notify?.();
        enteredRead.resolve();
        await releaseReads.promise;
        return null;
      }, writeProviderAccountUsage,
    },
  });
  onTestFinished(() => quotas.disposeInBandQuotaPersistence());
  const serviceId = buildQualifiedPluginContributionKey(service);
  for (const [index, group] of groups.entries()) quotas.registerSpawnTarget({
    pid: index + 100, sessionId: `session-${index}`,
    connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: { [serviceId]: { source: 'connected', selection: 'group', groupId: group.ref.groupId } } },
    connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
      kind: 'group', serviceId, groupId: group.ref.groupId, activeProfileId: group.activeConnectedAccountId,
      fallbackProfileId: group.activeConnectedAccountId, generation: group.generation,
    }]) },
  });
  const tick = quotas.tickOnce();
  await enteredRead.promise;
  await new Promise<void>(resolve => setImmediate(resolve));
  const overlappingProbes = probes;
  releaseReads.resolve();
  await tick;
  expect(groupDemands).toEqual(groups.map(() => undefined));
  expect(readGroup).toHaveBeenCalledTimes(groups.length);
  expect(peakGroupReads).toBe(groups.length);
  expect(listAccountsForServices).toHaveBeenCalledTimes(1);
  // The registry also retains its incumbent declaration-only services, such as
  // MCP sign-in; none adds an account or executable demand to this fixture.
  expect(listAccountsForServices.mock.calls[0][0]).toContainEqual(service);
  expect(listAccounts).not.toHaveBeenCalled();
  for (const [index, group] of groups.entries()) for (const member of [index * 2, index * 2 + 1]) expect(accountUsageStore.resolveBySource({
    serviceId, profileId: `account-${member}`, bindingKind: 'group_member', groupId: group.ref.groupId,
    groupGeneration: group.generation,
  })).not.toBeNull();
  expect(accountUsageStore.resolveBySource({ serviceId, profileId: 'account-39', bindingKind: 'group_member', groupId: 'group-0', groupGeneration: 1 })).toBeNull();
  const writes = writeProviderAccountUsage.mock.calls.length;
  await quotas.tickOnce();
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(writes);
  expect(readGroup).toHaveBeenCalledTimes(groups.length);
  expect(listAccountsForServices).toHaveBeenCalledTimes(1);
  const changed = groups[0]!;
  groups[0] = { ...changed, generation: changed.generation + 1,
    members: [changed.members[0]!, { ...changed.members[1]!, connectedAccountId: 'account-39' }] };
  inventory.invalidate({ services: [service] });
  quotas.invalidateInventory({ services: [service] });
  await quotas.tickOnce();
  expect(readGroup).toHaveBeenCalledTimes(groups.length * 2);
  expect(accountUsageStore.resolveBySource({ serviceId, profileId: 'account-39', bindingKind: 'group_member',
    groupId: changed.ref.groupId, groupGeneration: groups[0]!.generation })).not.toBeNull();
  readGroup.mockImplementationOnce(async ({ groupId }) => {
    const response = groups.find(group => group.ref.groupId === groupId) ?? null;
    groups[0] = { ...groups[0]!, generation: groups[0]!.generation + 1,
      members: [groups[0]!.members[0]!, { ...groups[0]!.members[1]!, connectedAccountId: 'account-38' }] };
    inventory.invalidate({ services: [service] });
    quotas.invalidateInventory({ services: [service] });
    return response;
  });
  inventory.invalidate({ services: [service] });
  quotas.invalidateInventory({ services: [service] });
  await quotas.tickOnce();
  await quotas.tickOnce();
  expect(readGroup).toHaveBeenCalledTimes(groups.length * 4);
  expect(accountUsageStore.resolveBySource({ serviceId, profileId: 'account-38', bindingKind: 'group_member',
    groupId: changed.ref.groupId, groupGeneration: groups[0]!.generation })).not.toBeNull();
  onQuotaRead = () => {
    inventory.invalidate({ services: [service] });
    quotas.invalidateInventory({ services: [service] });
  };
  quotas.invalidateInventory({ services: [service], resetQuotaSchedule: true });
  await quotas.tickOnce();
  await quotas.tickOnce();
  expect(readGroup).toHaveBeenCalledTimes(groups.length * 6);
  // Withdrawing all local pool Sessions drops their target basis without a
  // membership fetch. A further wake must retain that empty basis.
  for (let index = 0; index < groups.length; index++) quotas.unregisterPid(index + 100);
  await quotas.tickOnce();
  const afterWithdrawal = readGroup.mock.calls.length;
  const writesAfterWithdrawal = writeProviderAccountUsage.mock.calls.length;
  await quotas.tickOnce();
  expect(readGroup).toHaveBeenCalledTimes(afterWithdrawal);
  expect(afterWithdrawal).toBe(groups.length * 6);
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(writesAfterWithdrawal);
  expect(overlappingProbes).toBeGreaterThan(1);
  expect(overlappingProbes).toBeLessThanOrEqual(4);
});

it.each([
  { name: 'zero Retry-After', hint: { retryAfterMs: 0 }, delay: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS },
  { name: 'expired reset', hint: { resetAtMs: 999_999 }, delay: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS },
  { name: 'zero Retry-After with a future reset', hint: { retryAfterMs: 0, resetAtMs: 1_001_000 }, delay: 1_000 },
  { name: 'future reset', hint: { resetAtMs: 1_001_000 }, delay: 1_000 },
  { name: 'positive Retry-After', hint: { retryAfterMs: 1_000 }, delay: 1_000 },
  { name: 'one millisecond Retry-After', hint: { retryAfterMs: 1 }, delay: 1 },
])('keeps repeated quota failures on the existing cadence for $name', async ({ hint, delay }) => {
  const startedAt = 1_000_000;
  let now = startedAt;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.failure-cadence', localId: 'account' }, accountId: 'work' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-work' }, displayName: 'Work', scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, hint);
  const profileProviderAccountId = 'provider-work';
  let stored: ProviderAccountUsageSnapshotV1 | null = null;
  // Home persistence is the boundary; plugin admission, cadence and publication stay real.
  const writeProviderAccountUsage = vi.fn(async (params: Readonly<{ token: string; write: unknown }>) => {
    // The HTTP client parses the same wire schema before writing.
    const write = QualifiedProviderAccountUsageWriteV4Schema.parse(params.write);
    if (!write.snapshot) throw new Error('Expected plain fixture content');
    stored = write.snapshot;
    return { success: true as const };
  });
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now,
    randomBytes: length => new Uint8Array(length), probeIntervalMs: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS,
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile], listGroupQuotaTargets: async () => [],
      readQuota: async () => stored ? {
        ref: profile.ref,
        sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' as const }, recordId: stored.recordId,
          providerAccountId: profileProviderAccountId, fetchedAt: stored.fetchedAtMs, staleAfterMs: stored.staleAfterMs },
        content: { t: 'plain' as const, v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: stored, ref: profile.ref }) },
        metadata: { fetchedAt: stored.fetchedAtMs, staleAfterMs: stored.staleAfterMs,
          status: stored.state === 'error_last_known_good' ? 'error' as const : 'unavailable' as const },
      } : null,
      writeProviderAccountUsage,
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  await coordinator.tickOnce();
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(2); // Empty initialization, then first failure.
  for (let wake = 1; wake <= 10; wake++) {
    now = startedAt + Math.floor(delay * wake / 20);
    coordinator.invalidateInventory({ resetQuotaSchedule: true });
    await coordinator.tickOnce();
  }
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(2);
  expect(await readFile(fixture.marker, 'utf8')).toBe('work\n');
  now = startedAt + delay;
  await coordinator.tickOnce();
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(3);
  expect(await readFile(fixture.marker, 'utf8')).toBe('work\nwork\n');
});

it('keeps account-bearing usage keys and never shares one key across organizations or with a provider account', () => {
  const ref = { service: { pluginId: 'example.keys', localId: 'account' }, accountId: 'connection' };
  const providerId = 'example.keys/account';
  const key = (providerIdentity: QualifiedConnectedAccountProfileV4['providerIdentity'], providerOrganizationId?: string) =>
    buildProviderAccountUsageIdentityFromQualifiedAccount({ ref, providerIdentity, providerOrganizationId });
  // Persisted keys of account-bearing connections are unchanged.
  expect(key({ accountId: 'user-a' }).recordKey).toEqual({ providerId, accountSubjectId: 'user-a', subjectKind: 'account', quotaScope: 'account' });
  expect(key({ accountId: 'user-a', organizationId: 'org-a' }, 'org-a').recordKey).toEqual({ providerId, accountSubjectId: 'user-a',
    subjectKind: 'account', quotaScope: 'organization', quotaScopeId: 'org-a' });
  expect(key({ accountId: 'user-a', organizationId: 'org-a' }).recordKey).toEqual({ providerId, accountSubjectId: 'user-a', subjectKind: 'account', quotaScope: 'account' });
  expect(key(undefined).recordKey).toEqual({ providerId, accountSubjectId: buildQualifiedConnectedAccountLocalSubjectId(ref), subjectKind: 'unknown', quotaScope: 'account' });
  // An organization-only connection keys to its own stored team, never a probe's, and never to a provider account's key.
  const teamA = key({ accountId: null, organizationId: 'team-a' }, 'team-b');
  expect(teamA.recordKey).toEqual({ providerId, accountSubjectId: buildQualifiedConnectedAccountLocalSubjectId(ref), subjectKind: 'unknown',
    quotaScope: 'organization', quotaScopeId: 'team-a' });
  const ids = [teamA, key({ accountId: null, organizationId: 'team-b' }), key({ accountId: 'user-a', organizationId: 'team-a' }, 'team-a'), key(undefined)]
    .map(identity => identity.recordId);
  expect(new Set(ids).size).toBe(ids.length);
});

it.each([
  { providerAt: 0, expectedAt: 1_000_000 },
  { providerAt: 990_000, expectedAt: 990_000 },
])('reads a new organization-only account once and publishes the measured clock (provider clock $providerAt)', async ({ providerAt, expectedAt }) => {
  // Deploy auto-mode F-PLAN-LIVE: a Vercel team token reports its team and no provider user.
  let now = 1_000_000;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.organization-only', localId: 'account' }, accountId: 'team-connection' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: null, organizationId: 'team-a' }, displayName: 'Team', scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, providerAt);
  let stored: ProviderAccountUsageSnapshotV1 | null = null;
  // Home persistence is the boundary; plugin admission, record identity and cadence stay real.
  const writeProviderAccountUsage = vi.fn(async (params: Readonly<{ token: string; write: unknown }>) => {
    const write = QualifiedProviderAccountUsageWriteV4Schema.parse(params.write);
    if (!write.snapshot) throw new Error('Expected plain fixture content');
    stored = write.snapshot;
    return { success: true as const };
  });
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now,
    randomBytes: length => new Uint8Array(length),
    qualifiedHealth: {
      retainScheduledQualifiedHealthAccounts: () => {},
      prepareScheduledQualifiedHealth: () => ({
        due: true,
        nextDeadline: () => null,
        settle: async () => {
          // A separate health settlement completes after this provider acquisition.
          now = 1_004_000;
        },
      }),
    },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: fixture.resolveUsageIdentity,
      listScheduledAccounts: async () => [profile], listGroupQuotaTargets: async () => [],
      readQuota: async () => stored ? {
        ref: profile.ref,
        sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' as const }, recordId: stored.recordId,
          providerAccountId: stored.recordKey.accountSubjectId, fetchedAt: stored.fetchedAtMs, staleAfterMs: stored.staleAfterMs },
        content: { t: 'plain' as const, v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: stored, ref: profile.ref }) },
        metadata: { fetchedAt: stored.fetchedAtMs, staleAfterMs: stored.staleAfterMs,
          status: stored.state === 'not_loaded' ? 'unavailable' as const : 'ok' as const },
      } : null,
      writeProviderAccountUsage,
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  await coordinator.tickOnce();
  expect(now).toBe(1_004_000);
  const observations = writeProviderAccountUsage.mock.calls.map(([params]) =>
    QualifiedProviderAccountUsageWriteV4Schema.parse(params.write));
  expect(observations[0]).toMatchObject({ fetchedAt: 0, snapshot: { state: 'not_loaded', meters: [] } });
  expect(observations.at(-1)).toMatchObject({ fetchedAt: expectedAt, snapshot: {
    observedAtMs: expectedAt, fetchedAtMs: expectedAt, state: 'loaded_data', meters: [expect.objectContaining({ used: 25 })],
  } });
  const recordKeys = observations.map(({ recordKey }) => recordKey);
  // Source initialization and the first acquisition address one identity-free record Home can link.
  expect(recordKeys.length).toBeGreaterThan(0);
  for (const recordKey of recordKeys) expect(recordKey).toEqual({
    providerId: buildQualifiedPluginContributionKey(profile.ref.service),
    accountSubjectId: buildQualifiedConnectedAccountLocalSubjectId(profile.ref), subjectKind: 'unknown',
    quotaScope: 'organization', quotaScopeId: 'team-a',
  });
  expect(await readFile(fixture.marker, 'utf8')).toBe('team-connection\n');
  const writes = writeProviderAccountUsage.mock.calls.length;
  coordinator.invalidateInventory();
  await coordinator.tickOnce();
  // The stored observation is admitted back: no second acquisition and no re-initialization over it.
  expect(await readFile(fixture.marker, 'utf8')).toBe('team-connection\n');
  expect(writeProviderAccountUsage).toHaveBeenCalledTimes(writes);
});

it.each([
  { scenario: 'usable', status: 'switched', selectedProfileId: 'member-10' },
  { scenario: 'partial_usable', status: 'switched', selectedProfileId: 'member-10' },
  { scenario: 'partial_active', status: 'observed_generation', selectedProfileId: 'member-0' },
  { scenario: 'partial_unknown', status: 'switched', selectedProfileId: 'member-1' },
  { scenario: 'no_usable', status: 'switched', selectedProfileId: 'member-1' },
  { scenario: 'all_deferred', status: 'observed_generation', selectedProfileId: 'member-0' },
  { scenario: 'soft_usable', status: 'switched', selectedProfileId: 'member-10' },
  { scenario: 'soft_partial_active', status: 'observed_generation', selectedProfileId: 'member-0' },
] as const)('704515db947 allows launch when usage is unreadable or deferred ($scenario)', async ({ scenario, status, selectedProfileId }) => {
  const reason = scenario.startsWith('soft_') ? 'soft_threshold' : 'usage_limit';
  const outcome = scenario.replace(/^soft_/, '');
  const now = 1_000_000;
  const profiles: QualifiedConnectedAccountProfileV4[] = Array.from({ length: 11 }, (_, index) => ({
    ref: { service: { pluginId: 'example.pool-probe', localId: 'account' }, accountId: `member-${index}` },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: `provider-${index}` }, scopes: [],
  }));
  const profileIds = profiles.map(profile => profile.ref.accountId);
  const retryAfterMsByProfileId = Object.fromEntries((outcome === 'all_deferred' ? profileIds : ['member-1'])
    .map((id, index) => [id, 10_000 + index * 1_000]));
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles, retryAfterMsByProfileId,
    unavailableProfileIds: outcome === 'partial_active' ? ['member-0'] : outcome.startsWith('partial_') ? ['member-2'] : [],
    remainingByProfileId: Object.fromEntries(profileIds.map(id => [id, (outcome === 'usable' || outcome === 'partial_usable' || outcome === 'partial_active') && id === 'member-10' ? 14 : 0])),
  });
  const accountUsageStore = createProviderAccountUsageStore();
  const quotas = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length), accountUsageStore,
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => profiles,
      listGroupQuotaTargets: async input => profiles.filter(profile => !input.accountIds || input.accountIds.includes(profile.ref.accountId)).map(profile => ({ profile, groupGeneration: 1 })),
      readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }) },
  });
  onTestFinished(() => quotas.disposeInBandQuotaPersistence());
  const serviceId = buildQualifiedPluginContributionKey(profiles[0]!.ref.service);
  let activeProfileId = 'member-0';
  const loadState = async (): Promise<ConnectedServiceAuthGroupSwitchState> => {
    const group = { serviceId, groupId: 'team', activeProfileId, generation: 1,
      policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, autoSwitch: true, strategy: 'expiry_first' as const,
        preTurnProbeMode: 'always_for_group' as const },
      members: profileIds.map((profileId, priority) => ({ profileId, priority, enabled: true, state: {}, createdAt: 1 })),
    };
    return buildConnectedServiceAuthGroupSwitchStateFromAccountUsage({ accountUsageStore, group })?.state
      ?? { ...group, members: group.members.map(member => ({ ...member, createdAtMs: member.createdAt })), memberStatesByProfileId: new Map() };
  };
  expect(selectConnectedServiceAuthGroupCandidate({ ...await loadState(), nowMs: now,
    reason, allowCurrentProfileRetry: true })).toMatchObject({ selected: { profileId: 'member-0' } });
  let probe: Awaited<ReturnType<typeof quotas.probeGroupQuotaSnapshots>> | undefined;
  const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now, loadState,
    probeQuotaSnapshotsForGroup: async input => (probe = await quotas.probeGroupQuotaSnapshots(input)),
    commitSwitch: async input => { activeProfileId = input.toProfileId; return { ...await loadState(), generation: 2 }; },
    applyGeneration: async () => ({ ok: true }),
  });
  const result = await switcher.switchBeforeTurn({ serviceId, groupId: 'team', reason, observedProfileId: 'member-0', allowCurrentProfileRetry: true });
  expect(probe).toMatchObject({ status: outcome.startsWith('partial_') ? 'incomplete' : 'complete', requestedProfileCount: 11,
    completedProfileCount: outcome === 'all_deferred' ? 0 : outcome.startsWith('partial_') ? 9 : 10,
    deferredProfiles: expect.arrayContaining([expect.objectContaining({ profileId: 'member-1', retryAtMs: outcome === 'all_deferred' ? 1_011_000 : 1_010_000 })]),
  });
  expect(result).toMatchObject({ status, activeProfileId: selectedProfileId });
});

const creditAtSpendLimit = { unit: 'credits', remaining: 5, remainingPct: 0, isExhausted: false } as const;

it.each(['absolute', 'percentage-only', 'credit-percentage'] as const)('refreshes an exhausted parked %s quota reading once at its reset', async format => {
  const observedAt = 1_000_000;
  const lifetimeMs = 2 * DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS;
  const resetAt = observedAt + 3_600_000;
  let now = observedAt;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.pool-freshness', localId: 'account' }, accountId: 'parked-member' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-member' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, {
    scriptedObservation: true,
    quotaLimitsByProfileId: { [profile.ref.accountId]: [
      { id: 'weekly', ...(format === 'absolute' ? { used: 100, remaining: 0, limit: 100 }
        : format === 'credit-percentage' ? creditAtSpendLimit : { utilizationPct: 100 }),
        resetsAtMs: resetAt, windowDurationMs: 4_000_000 },
      { id: 'healthy', utilizationPct: 25, resetsAtMs: resetAt - 60_000 },
    ] },
  });
  const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
    expect(new URL(String(url)).pathname).toBe('/v4/connect/qualified/provider-account-usage/day-summaries');
    return { status: 200, data: { summaries: [], missingDays: [] } };
  });
  onTestFinished(() => get.mockRestore());
  const admitted: ProviderAccountUsageSnapshotV1[] = [];
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile],
      readQuota: async () => {
        const snapshot = admitted.at(-1);
        if (!snapshot) return null;
        const timing = { fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs };
        return {
          ref: profile.ref, metadata: { ...timing, status: 'ok' },
          sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' }, recordId: snapshot.recordId,
            providerAccountId: snapshot.recordKey.accountSubjectId, ...timing },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({
            snapshot, ref: profile.ref,
          }) },
        };
      },
      writeProviderAccountUsage: async ({ write }) => {
        const parsed = QualifiedProviderAccountUsageWriteV4Schema.parse(write);
        if (parsed.snapshot && parsed.snapshot.fetchedAtMs > 0) admitted.push(parsed.snapshot);
        return { success: true };
      },
    },
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());

  await writeFile(fixture.observationScript, JSON.stringify({ observedAtMs: observedAt }));
  await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: resetAt - now });
  const [first] = admitted;
  expect(first).toMatchObject({ observedAtMs: observedAt, meters: expect.arrayContaining([
    expect.objectContaining({ meterId: 'weekly', resetsAt: resetAt }),
    expect.objectContaining({ meterId: 'healthy', resetsAt: resetAt - 60_000 }),
  ]) });

  const weekly = first!.meters.find(meter => meter.meterId === 'weekly')!;
  expect(weekly.isExhausted).toBe(readConnectedServiceQuotaMeterExhaustion({
    ...weekly, isExhausted: format === 'credit-percentage' ? false : undefined,
  }));
  expect(weekly.isExhausted).toBe(true);

  now = observedAt + lifetimeMs + 1;
  expect(deriveProviderAccountUsagePace({ snapshot: first!, history: admitted, meterId: 'weekly', nowMs: now }))
    .toEqual({ status: 'unavailable', reason: 'stale' });
  expect(first!.staleAfterMs).toBe(lifetimeMs);
  await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: resetAt - now });
  now = resetAt - 1;
  await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: 1 });
  expect(admitted).toEqual([first]);
  await expect(readFile(fixture.marker, 'utf8')).resolves.toBe('parked-member\n');

  now = resetAt;
  await writeFile(fixture.observationScript, JSON.stringify({ observedAtMs: now }));
  await coordinator.tickOnce();
  expect(admitted.map(snapshot => snapshot.observedAtMs)).toEqual([observedAt, resetAt]);
  expect(admitted.map(snapshot => snapshot.staleAfterMs)).toEqual([lifetimeMs, lifetimeMs]);
  await expect(readFile(fixture.marker, 'utf8')).resolves.toBe('parked-member\nparked-member\n');
});

it('moves a pool on after a used-up limit when its service has no usage reader', async () => {
  const now = 1_000_000;
  const service = { pluginId: 'example.no-usage-reader', localId: 'account' };
  const profiles = ['spent', 'spare'].map((accountId): QualifiedConnectedAccountProfileV4 => ({
    ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: `provider-${accountId}` }, scopes: [],
  }));
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles, withoutQuotaReader: true });
  const quotas = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    accountUsageStore: createProviderAccountUsageStore(),
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveAccountStatusConsent: async ref => fixture.resolveConsent(ref),
      listScheduledAccounts: async () => profiles,
      listGroupQuotaTargets: async () => profiles.map(profile => ({ profile, groupGeneration: 1 })),
      readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }) },
  });
  onTestFinished(() => quotas.disposeInBandQuotaPersistence());
  const serviceId = buildQualifiedPluginContributionKey(service);
  let current: ConnectedServiceAuthGroupSwitchState = {
    serviceId, groupId: 'team', activeProfileId: 'spent', generation: 1,
    policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, strategy: 'priority', autoSwitch: true },
    members: ['spent', 'spare'].map((profileId, priority) => ({ profileId, priority, createdAtMs: priority, enabled: true })),
    memberStatesByProfileId: new Map(['spent', 'spare'].map(id => [id, { credentialHealthStatus: 'connected' as const }])),
  };
  const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now, loadState: async () => current,
    probeQuotaSnapshotsForGroup: input => quotas.probeGroupQuotaSnapshots(input),
    commitSwitch: async ({ toProfileId }) => (current = { ...current, activeProfileId: toProfileId, generation: 2 }),
    applyGeneration: async () => ({ ok: true as const }),
  });
  await expect(switcher.switchAfterClassifiedFailure({ serviceId, groupId: 'team', reason: 'usage_limit', observedProfileId: 'spent' }))
    .resolves.toMatchObject({ status: 'switched', activeProfileId: 'spare', generation: 2 });
  // A fresh coordinator reads the committed pool and the original refusal.
  const recovery = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now, loadState: async () => current,
    probeQuotaSnapshotsForGroup: input => quotas.probeGroupQuotaSnapshots(input),
    commitSwitch: async () => { throw new Error('Recovery of an observed generation must preserve the pool selection'); },
    applyGeneration: async () => { throw new Error('Observation alone must preserve the applied selection'); },
  });
  await expect(recovery.observeCurrentGenerationForRecovery({ serviceId, groupId: 'team', observedProfileId: 'spent',
    failure: { reason: 'usage_limit', quotaScope: 'account' } }))
    .resolves.toMatchObject({ status: 'observed_generation', activeProfileId: 'spare', generation: 2 });
});

it.each([
  { offered: ['five_hour'], spent: '' },
  { offered: ['five_hour', 'weekly'], spent: 'weekly\n' },
])('spends of the saved resets $offered only the one for the weekly limit, then waits for the 5-hour limit', async ({ offered, spent }) => {
  const now = 1_000_000;
  const resetAtMs = { five_hour: now + 3_600_000, weekly: now + 259_200_000 };
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.named-reset', localId: 'account' }, accountId: 'work' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-work' }, scopes: [],
  };
  const usedUp = ['five_hour', 'weekly'] as const;
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, {
    // The reset for the other limit expires first.
    grants: offered.map(id => ({ id, clears: [id], expiresAtMs: now + (id === 'weekly' ? 120_000 : 60_000) })),
    quotaLimitsByProfileId: { work: usedUp.map(id => ({ id, used: 100, remaining: 0 })) },
  });
  const quotas = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    accountUsageStore: createProviderAccountUsageStore(),
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile], listAccounts: async () => [profile],
      readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }) },
  });
  onTestFinished(() => quotas.disposeInBandQuotaPersistence());
  const serviceId = buildQualifiedPluginContributionKey(profile.ref.service);
  const readSpent = () => readFile(fixture.spentGrants, 'utf8').catch(() => '');
  const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now,
    loadState: async () => ({
      serviceId, groupId: 'team', activeProfileId: 'work', generation: 1, requiredModelIds: ['model-in-use'],
      policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, strategy: 'priority', autoSwitch: true, autoUseQuotaResetsWhenExhausted: true },
      members: [{ profileId: 'work', priority: 1, createdAtMs: 1, enabled: true }],
      memberStatesByProfileId: new Map([['work', { lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly', lastObservedAtMs: now,
        quotaExhaustedUntilMs: resetAtMs.weekly, providerResetsAtMs: resetAtMs.weekly,
        quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: now, effectiveRemainingPercent: 0,
          meters: await readSpent().then(spentNow => usedUp.map(id => ({ meterId: id, providerLimitId: id, limitCategory: 'usage_limit' as const,
            remainingPct: spentNow.includes(id) ? 100 : 0, resetAtMs: resetAtMs[id] }))) } }]]),
    }),
    consumeAvailableRecoveryCreditForProfile: input => quotas.consumeAvailableRecoveryCreditForProfile({ ...input, serviceId }),
    commitSwitch: async () => { throw new Error('a single account has nowhere to switch'); },
    applyGeneration: async () => ({ ok: true as const }),
  });
  // The wait's own next try asks again; what is left is not the limit it waits for.
  for (const _attempt of [1, 2]) {
    const result = await switcher.switchAfterClassifiedFailure({ serviceId, groupId: 'team', reason: 'usage_limit', observedProfileId: 'work',
      providerLimitId: 'weekly', resetsAtMs: resetAtMs.weekly });
    expect(await readSpent()).toBe(spent);
    expect(resolveRuntimeAuthRecoveryResultDisposition({ result, classificationResetsAtMs: resetAtMs.weekly,
      classificationProfileId: 'work', classificationFailureKind: 'usage_limit', nowMs: now }))
      .toMatchObject({ kind: 'durable_wait', nextRetryAtMs: resetAtMs.five_hour });
  }
});

type AccountLimitScenario = Readonly<{
  name: string;
  answer: Awaited<ReturnType<ConnectedServiceQuotasCoordinator['checkAccountLimit']>>;
  before?: QualifiedConnectedAccountProfileV4['status'];
  refresh?: Awaited<ReturnType<ConnectedServiceRefreshCoordinator['refreshQualifiedCredential']>>['status'];
  asked?: number;
  limits?: NonNullable<ConnectedAccountRuntimeEstablishedResult<{ kind: 'quota' }>>['limits'];
  withoutQuotaReader?: true;
  failure?: Readonly<{ status: number }>;
}>;

it.each<AccountLimitScenario>([
  { name: 'free again', limits: [{ id: 'five_hour', used: 10, remaining: 90 }, { id: 'weekly', used: 90, remaining: 10 }], answer: 'ready' },
  { name: 'free while another limit is used up', limits: [{ id: 'five_hour', used: 10, remaining: 90 }, { id: 'weekly', used: 100, remaining: 0 }], answer: 'waiting' },
  { name: 'free while only one model is used up', limits: [{ id: 'five_hour', used: 10, remaining: 90 },
    { id: 'weekly_model', used: 100, remaining: 0, modelId: 'some-model' }], answer: 'ready' },
  { name: 'used up', limits: [{ id: 'five_hour', used: 100, remaining: 0 }, { id: 'weekly', used: 10, remaining: 90 }], answer: 'waiting' },
  { name: 'another limit used up', limits: [{ id: 'weekly', used: 100, remaining: 0 }], answer: 'waiting' },
  { name: 'missing while another limit is free', limits: [{ id: 'weekly', used: 10, remaining: 90 }], answer: 'cannot_check' },
  { name: 'unreadable while another limit is free', limits: [{ id: 'five_hour' }, { id: 'weekly', used: 10, remaining: 90 }], answer: 'cannot_check' },
  { name: 'no limits reported', limits: [], answer: 'cannot_check' },
  { name: 'no usage reader', withoutQuotaReader: true, answer: 'cannot_check' },
  { name: 'a temporary failure', failure: { status: 503 }, answer: 'unavailable' },
  { name: 'a sign-in without permission to read usage', failure: { status: 403 }, answer: 'cannot_check' },
  { name: 'a sign-in the refresh finds refused', failure: { status: 401 }, refresh: 'reconnect_required', answer: 'reconnect_required' },
  { name: 'a sign-in refused although the refresh had nothing to renew', failure: { status: 401 }, refresh: 'unchanged', answer: 'reconnect_required' },
  { name: 'a sign-in refused again after its refresh', failure: { status: 401 }, refresh: 'refreshed', asked: 2, answer: 'reconnect_required' },
  { name: 'a sign-in somebody else renews right now', failure: { status: 401 }, refresh: 'refresh_failed', answer: 'unavailable' },
  { name: 'a refused token nothing could refresh', failure: { status: 401 }, answer: 'unavailable' },
  { name: 'a sign-in known as refused', before: 'needs_reauth', answer: 'reconnect_required' },
])('answers whether an account limit still holds: $name', async scenario => {
  const now = 1_000_000;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.limit-check', localId: 'account' }, accountId: 'work' },
    status: scenario.before ?? 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-work' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, {
    ...(scenario.limits ? { quotaLimitsByProfileId: { work: scenario.limits } } : {}),
    ...(scenario.withoutQuotaReader ? { withoutQuotaReader: true as const } : {}),
    ...(scenario.failure ? { nativeFailure: scenario.failure } : {}),
  });
  const refreshed = scenario.refresh;
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    accountUsageStore: createProviderAccountUsageStore(),
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile],
      listAccounts: async () => [profile],
      readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }) },
    ...(refreshed ? { qualifiedHealth: {
      prepareScheduledQualifiedHealth: () => ({ due: false, nextDeadline: () => null, settle: async () => {} }), retainScheduledQualifiedHealthAccounts() {},
      refreshQualifiedCredential: async ({ expectedCredentialRevision }) => refreshed === 'refreshed' || refreshed === 'unchanged'
        ? { status: refreshed, credentialRevision: expectedCredentialRevision, metadata: { scopes: [] } } : { status: refreshed },
    } } : {}),
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  await expect(coordinator.checkAccountLimit({ account: profile.ref, providerLimitId: 'five_hour' })).resolves.toBe(scenario.answer);
  expect(await readFile(fixture.marker, 'utf8').catch(() => '')).toBe(
    scenario.before || scenario.withoutQuotaReader ? '' : 'work\n'.repeat(scenario.asked ?? 1));
});

it('keeps an account limit open while this computer cannot list its accounts yet', async () => {
  const account = { service: { pluginId: 'example.limit-check', localId: 'account' }, accountId: 'work' };
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: { token: 'quota-token', encryption: null }, now: () => 1_000_000, randomBytes: length => new Uint8Array(length),
  });
  onTestFinished(() => coordinator.disposeInBandQuotaPersistence());
  await expect(coordinator.checkAccountLimit({ account, providerLimitId: null })).resolves.toBe('unavailable');
});

it('moves a pool on after a used-up limit when its accounts connected without a usage identity', async () => {
  const now = 1_000_000;
  const service = { pluginId: 'example.token-accounts', localId: 'account' };
  const profiles = ['spent', 'spare'].map((accountId): QualifiedConnectedAccountProfileV4 => ({
    ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: {}, scopes: [],
  }));
  const usageIdentity = { requiredContext: 'organization' as const };
  const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now, { profiles, usageIdentity,
    quotaLimitsByProfileId: { spent: [], spare: [] } });
  // The Home keeps what each account last wrote and hands the same row back.
  const stored = new Map<string, ProviderAccountUsageSnapshotV1>();
  const quotas = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now, randomBytes: length => new Uint8Array(length),
    accountUsageStore: createProviderAccountUsageStore(),
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveAccountStatusConsent: async ref => fixture.resolveConsent(ref),
      resolveUsageIdentity: async () => usageIdentity,
      listScheduledAccounts: async () => profiles,
      listGroupQuotaTargets: async () => profiles.map(profile => ({ profile, groupGeneration: 1 })),
      readQuota: async ({ ref }) => {
        const snapshot = stored.get(ref.accountId);
        if (!snapshot) return null;
        const { fetchedAtMs: fetchedAt, staleAfterMs } = snapshot;
        return { ref, sourceResolution: { source: { ref, bindingKind: 'account' }, recordId: snapshot.recordId,
          providerAccountId: snapshot.recordKey.accountSubjectId, fetchedAt, staleAfterMs },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref }) },
          metadata: { fetchedAt, staleAfterMs, status: snapshot.state === 'not_loaded' ? 'unavailable' : 'ok' } };
      },
      writeProviderAccountUsage: async ({ write }) => {
        const parsed = QualifiedProviderAccountUsageWriteV4Schema.parse(write);
        if (parsed.snapshot) stored.set(parsed.source.ref.accountId, parsed.snapshot);
        return { success: true };
      } },
  });
  onTestFinished(() => quotas.disposeInBandQuotaPersistence());
  const serviceId = buildQualifiedPluginContributionKey(service);
  // An earlier reading is already stored, as on any computer that has been running for a minute.
  await quotas.tickOnce();
  expect([...stored.keys()].sort()).toEqual(['spare', 'spent']);
  const current: ConnectedServiceAuthGroupSwitchState = {
    serviceId, groupId: 'team', activeProfileId: 'spent', generation: 1,
    policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, strategy: 'priority', autoSwitch: true },
    members: ['spent', 'spare'].map((profileId, priority) => ({ profileId, priority, createdAtMs: priority, enabled: true })),
    memberStatesByProfileId: new Map(['spent', 'spare'].map(id => [id, { credentialHealthStatus: 'connected' as const }])),
  };
  const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now, loadState: async () => current,
    probeQuotaSnapshotsForGroup: input => quotas.probeGroupQuotaSnapshots(input),
    commitSwitch: async ({ toProfileId }) => ({ ...current, activeProfileId: toProfileId, generation: 2 }),
    applyGeneration: async () => ({ ok: true as const }),
  });
  await expect(switcher.switchAfterClassifiedFailure({ serviceId, groupId: 'team', reason: 'usage_limit', observedProfileId: 'spent' }))
    .resolves.toMatchObject({ status: 'switched', activeProfileId: 'spare', generation: 2 });
});

it('carries the qualified provider Retry-After through current-member observation to the recovery timer', async () => {
  let now = 1_000_000;
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.probe-backoff', localId: 'account' }, accountId: 'backup' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
    providerIdentity: { accountId: 'provider-backup' }, displayName: 'Backup', scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { retryAfterMs: 300_000 });
  const accountUsageStore = createProviderAccountUsageStore();
  const coordinator = createQuotaCoordinatorFixture({
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
    credentials: fixture.credentials, now: () => now,
    randomBytes: length => new Uint8Array(length), accountUsageStore,
    qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4',
      establishedRuntimeOwner: fixture.owner,
      listScheduledAccounts: async () => [profile],
      listGroupQuotaTargets: async () => [{ profile, groupGeneration: 2 }],
      readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }) },
  });
  const serviceId = buildQualifiedPluginContributionKey(profile.ref.service);
  const current: ConnectedServiceAuthGroupSwitchState = {
    serviceId, groupId: 'team', activeProfileId: 'backup', generation: 2,
    policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
    members: [{ profileId: 'backup', priority: 0, createdAtMs: 1, enabled: true }],
    memberStatesByProfileId: new Map([['backup', { credentialHealthStatus: 'connected' }]]),
  };
  let redirectOnProbe = false;
  let redirected = false;
  const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
    leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now,
    loadState: async () => redirected ? { ...current, activeProfileId: 'replacement',
      members: [{ profileId: 'replacement', priority: 0, createdAtMs: 1, enabled: true }] } : current,
    probeQuotaSnapshotsForGroup: async input => {
      const result = await coordinator.probeGroupQuotaSnapshots(input);
      if (redirectOnProbe) redirected = true;
      return result;
    },
    commitSwitch: async () => current, applyGeneration: async () => ({ ok: true as const }),
  });
  const observe = () => switcher.observeCurrentGenerationForRecovery({ serviceId, groupId: 'team', observedProfileId: 'primary' });
  const result = await observe();
  expect(result).toMatchObject({ status: 'quota_proof_unavailable', retryAtMs: 1_300_000 });
  expect(resolveRuntimeAuthRecoveryResultDisposition({ result, classificationResetsAtMs: 9_000_000,
    classificationProfileId: 'primary', nowMs: now })).toMatchObject({ kind: 'durable_wait', nextRetryAtMs: 1_300_000 });
  now += 33_000;
  expect(await observe()).toMatchObject({ status: 'quota_proof_unavailable', retryAtMs: 1_300_000 });
  expect(await readFile(fixture.marker, 'utf8')).toBe('backup\n');
  now = 1_300_000;
  await observe();
  expect(await readFile(fixture.marker, 'utf8')).toBe('backup\nbackup\n');
  redirectOnProbe = true;
  const replacement = await observe();
  expect(replacement).toMatchObject({ status: 'quota_proof_unavailable', activeProfileId: 'replacement' });
  expect(replacement).not.toHaveProperty('retryAtMs');
  expect(resolveRuntimeAuthRecoveryResultDisposition({ result: replacement, classificationResetsAtMs: 9_000_000,
    classificationProfileId: 'primary', nowMs: now })).toMatchObject({ kind: 'durable_wait', nextRetryAtMs: 1_330_000 });
});

it('rechecks provider backoff when polling resumes after credential admission', async () => {
    let now = 1_000_000;
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service: { pluginId: 'example.final-quota-admission', localId: 'account' }, accountId: 'backup' },
      status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
      providerIdentity: { accountId: 'provider-backup' }, displayName: 'Backup', scopes: [],
    };
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { retryAfterMs: 300_000 });
    let release: () => void = () => {};
    let entered: () => void = () => {};
    const pending = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    let held = false;
    const hold = async (): Promise<void> => { held = true; entered(); await pending; };
    const readCredential = fixture.readCredential.getMockImplementation()!;
    fixture.readCredential.mockImplementation(async input => {
      // Only the configured provider budget supplies a signal in this direct tick.
      if (input.signal && !held) await hold();
      return await readCredential(input);
    });
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
      credentials: fixture.credentials,
      fetchTimeoutMs: 60_000,
      now: () => now, randomBytes: length => new Uint8Array(length), accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4',
        establishedRuntimeOwner: fixture.owner, listScheduledAccounts: async () => [profile],
        listGroupQuotaTargets: async () => [{ profile, groupGeneration: 2 }], readQuota: async () => null,
        writeProviderAccountUsage: async () => ({ success: true }) },
    });
    const serviceId = buildQualifiedPluginContributionKey(profile.ref.service);
    const current: ConnectedServiceAuthGroupSwitchState = {
      serviceId, groupId: 'team', activeProfileId: 'backup', generation: 2,
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      members: [{ profileId: 'backup', priority: 0, createdAtMs: 1, enabled: true }],
      memberStatesByProfileId: new Map([['backup', { credentialHealthStatus: 'connected' }]]),
    };
    const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
      leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(), nowMs: () => now,
      loadState: async () => current, probeQuotaSnapshotsForGroup: input => coordinator.probeGroupQuotaSnapshots(input),
      commitSwitch: async () => current, applyGeneration: async () => ({ ok: true as const }),
    });
    const observe = () => switcher.observeCurrentGenerationForRecovery({ serviceId, groupId: 'team', observedProfileId: 'primary' });
    const polling = coordinator.tickOnce();
    try {
      const providerReadStarted = await Promise.race([started.then(() => true), polling.then(() => false)]);
      expect(providerReadStarted).toBe(true);
      expect(await observe()).toMatchObject({ status: 'quota_proof_unavailable', retryAtMs: 1_300_000 });
      expect(await readFile(fixture.marker, 'utf8')).toBe('backup\n');
      release();
      await polling;
      expect(await readFile(fixture.marker, 'utf8')).toBe('backup\n');
      now = 1_300_000;
      await observe();
      expect(await readFile(fixture.marker, 'utf8')).toBe('backup\nbackup\n');
    } finally { release(); await polling; }
});

it.each(['inventory', 'quotaRead', 'providerRead', 'persistence', 'preTurnProbe'] as const)('cancels a quota tick blocked on %s I/O', async phase => {
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.cancel-quota', localId: 'account' }, accountId: 'one' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
    configurationRevision: null, providerIdentity: { accountId: 'provider-one' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, 1000);
  let release: () => void = () => {};
  let requestSignal: AbortSignal | undefined;
  let requestStarted = false;
  let stopped = false;
  const block = async (signal?: AbortSignal) => {
    if (requestStarted) return;
    requestStarted = true;
    requestSignal = signal;
    await new Promise<void>((resolve, reject) => {
      release = resolve;
      // A provider transport can need asynchronous cleanup after observing abort.
      if (phase !== 'providerRead') signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    signal?.throwIfAborted();
  };
  if (phase === 'providerRead') fixture.readCredential.mockImplementationOnce(async input => {
    await block(input.signal);
    throw new Error('Cancelled provider credential read unexpectedly resumed');
  });
  const coordinator = createQuotaCoordinatorFixture({
    credentials: fixture.credentials,
    accountUsageStore: createProviderAccountUsageStore(),
    now: () => 1000, randomBytes: length => new Uint8Array(length),
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: fixture.resolveUsageIdentity,
      // These are Home HTTP boundaries; plugin invocation and quota admission stay real.
      listScheduledAccounts: async (_service, signal?: AbortSignal) => {
        if (phase === 'inventory') await block(signal);
        return [profile];
      },
      readQuota: async input => { if (phase === 'quotaRead') await block(input.signal); return null; },
      listGroupQuotaTargets: async input => {
        if (phase === 'preTurnProbe') await block(input.signal);
        return [{ profile, groupGeneration: 1 }];
      },
      writeProviderAccountUsage: async (input: Parameters<NonNullable<QualifiedConnectedAccountQuotaRuntime['writeProviderAccountUsage']>>[0] & Readonly<{ signal?: AbortSignal }>) => {
        if (phase === 'persistence') await block(input.signal);
        return { success: true as const, source: { status: 'linked' as const } };
      },
    },
  });
  const loop = startConnectedServiceQuotasLoop({ enabled: true, tickMs: 10000, coordinator,
    onTickError: () => {}, setTimeoutFn: () => 1, clearTimeoutFn: () => {} })!;
  const probeController = phase === 'preTurnProbe' ? new AbortController() : null;
  const probe = probeController ? coordinator.probeGroupQuotaSnapshots({
    serviceId: buildQualifiedPluginContributionKey(profile.ref.service),
    groupId: 'quota-group', profileIds: [profile.ref.accountId], ...{ signal: probeController.signal },
  }).catch(error => error) : null;
  if (!probeController) loop.wake();
  await vi.waitFor(() => expect(requestStarted).toBe(true));
  probeController?.abort();
  const stopping = (probe ?? loop.stop()).then(outcome => { stopped = true; return outcome; });
  try {
    if (phase === 'providerRead') {
      await vi.waitFor(() => expect(requestSignal?.aborted).toBe(true));
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(stopped).toBe(false);
      release();
    }
    await vi.waitFor(() => {
      expect(requestSignal?.aborted).toBe(true);
      expect(stopped).toBe(true);
    });
    if (probeController) expect(await stopping).toBe(probeController.signal.reason);
  } finally {
    release();
    await stopping;
    await loop.stop();
  }
});

it('cancels a quota tick blocked on provider preparation at its existing configured deadline', async () => {
  const profile: QualifiedConnectedAccountProfileV4 = {
    ref: { service: { pluginId: 'example.quota-deadline', localId: 'account' }, accountId: 'one' },
    status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
    configurationRevision: null, providerIdentity: { accountId: 'provider-one' }, scopes: [],
  };
  const fixture = await createQualifiedQuotaRuntimeFixture(profile, 1000);
  const readCredential = fixture.readCredential.getMockImplementation()!;
  let tickSignal: AbortSignal | undefined;
  let requestSignal: AbortSignal | undefined;
  let requestStarted = false;
  let release: () => void = () => {};
  fixture.readCredential.mockImplementation(async input => {
    const signal = input.signal;
    // Let source registration settle under the loop signal, then block the bounded provider read.
    if (!signal || signal === tickSignal || requestStarted) return await readCredential(input);
    requestSignal = signal;
    requestStarted = true;
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      release = resolve;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    return await readCredential(input);
  });
  const timeoutEvents: string[] = [];
  const coordinator = createQuotaCoordinatorFixture({
    credentials: fixture.credentials,
    now: () => 1000, randomBytes: length => new Uint8Array(length), fetchTimeoutMs: 10,
    recordDiagnostic: event => { if (event.reason === 'quota_fetch_timeout') timeoutEvents.push(event.reason); },
    api: { getAccountEncryptionMode: async () => 'plain',
      getConnectedServiceQuotaSnapshotSealed: async () => null,
      getConnectedServiceCredentialSealed: async () => null },
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
      resolveUsageIdentity: fixture.resolveUsageIdentity, listScheduledAccounts: async () => [profile],
      readQuota: async ({ signal }) => {
        tickSignal = signal;
        return null;
      },
      writeProviderAccountUsage: async () => ({ success: true }),
    },
  });
  const loop = startConnectedServiceQuotasLoop({ enabled: true, tickMs: 10000, coordinator,
    onTickError: () => {}, setTimeoutFn: () => 1, clearTimeoutFn: () => {} })!;
  loop.wake();
  try {
    await vi.waitFor(() => {
      expect(requestStarted).toBe(true);
      expect(requestSignal?.aborted).toBe(true);
      expect(timeoutEvents).toEqual(['quota_fetch_timeout']);
    });
  } finally { release(); await loop.stop(); }
});

type AccountExhaustionInput = Parameters<ConnectedServiceQuotasCoordinator['recordAccountExhaustionAndFanout']>[0];
type RuntimeUsageLimitInput = Parameters<ConnectedServiceQuotasCoordinator['recordRuntimeUsageLimitExhaustionAndFanout']>[0];

function hardLimitCommittedGenerationForTest(input: Readonly<{
  serviceId: AccountExhaustionInput['serviceId'];
  groupId: string;
  credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
}>) {
  return buildConnectedServiceAuthGroupCommittedGenerationFact({
    decisionId: `test-hard-limit\0${input.serviceId}\0${input.groupId}`,
    provenance: 'hard_limit',
    decisionCommittedTarget: {
      serviceId: input.serviceId,
      groupId: input.groupId,
      profileId: 'backup',
      generation: 2,
      ...(input.credentialRevision === undefined ? {} : { credentialRevision: input.credentialRevision }),
    },
  });
}

function recordAccountExhaustionAndFanoutForTest(
  coordinator: ConnectedServiceQuotasCoordinator,
  input: AccountExhaustionInput,
) {
  const owner = coordinator;
  return owner.recordAccountExhaustionAndFanout({
    ...input,
    committedGeneration: input.committedGeneration ?? hardLimitCommittedGenerationForTest(input),
  });
}

function recordRuntimeUsageLimitExhaustionAndFanoutForTest(
  coordinator: ConnectedServiceQuotasCoordinator,
  input: RuntimeUsageLimitInput,
) {
  const owner = coordinator;
  const groupId = typeof input.groupId === 'string' ? input.groupId : '';
  return owner.recordRuntimeUsageLimitExhaustionAndFanout({
    ...input,
    committedGeneration: input.committedGeneration
      ?? (groupId ? hardLimitCommittedGenerationForTest({ serviceId: input.serviceId, groupId }) : null),
  });
}
import {
  buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota,
  ConnectedServiceQuotasCoordinator,
  type ConnectedServiceQuotaLifecycleListener,
  type QualifiedConnectedAccountQuotaRuntime,
} from './ConnectedServiceQuotasCoordinator';

const predecessorUsageWritePolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null });

type QuotaCoordinatorOptions = ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0];
type QuotaApi = QuotaCoordinatorOptions['api'] & Partial<Pick<ApiClient, 'getAccountEncryptionMode'>>;

function createQuotaCoordinatorFixture(input: Omit<QuotaCoordinatorOptions, 'api'> & { api: QuotaApi }) {
  const { api, credentials } = input;
  if (!api.getAccountEncryptionMode || api.getAccountEncryptionCurrentness) return new ConnectedServiceQuotasCoordinator(input);
  return new ConnectedServiceQuotasCoordinator({ ...input, api: {
    ...api,
    getAccountEncryptionCurrentness: async ({ signal }: Readonly<{ signal?: AbortSignal }> = {}) => {
      const mode = await api.getAccountEncryptionMode?.({ refresh: true, signal });
      if (mode !== 'plain' && mode !== 'e2ee') throw new AccountEncryptionCurrentnessUnavailableError();
      return mode === 'e2ee'
        ? (await createAccountEncryptionCurrentnessRequestFixture(credentials)()).data
        : createAccountEncryptionCurrentnessFixture();
    },
  } });
}
type QualifiedProviderAccountUsageWriter = NonNullable<QualifiedConnectedAccountQuotaRuntime['writeProviderAccountUsage']>;
type QualifiedProviderAccountUsageWriteArgs = Readonly<{
  token: string;
  write: import('zod/mini').output<typeof QualifiedProviderAccountUsageWriteV4Schema>;
}>;
type SealedCredentialResponse = NonNullable<Awaited<ReturnType<QuotaApi['getConnectedServiceCredentialSealed']>>>;
type ConnectedServiceAuthGroupResponse = ConnectedServiceAuthGroupV1;
type LegacyQualifiedConnectedAccountGroupReader = (params: Readonly<{
  service: { pluginId: string; localId: string };
  groupId: string;
  signal?: AbortSignal;
}>) => Promise<QualifiedConnectedAccountGroupV4 | null>;
type SameAccountFanoutStrategy = 'provider_account_id' | 'shared_group_auth_surface' | 'none';

/** Canonical qualified service identity for the bundled Codex connected account. */
const CODEX_QUALIFIED_SERVICE_ID = 'happier.agent.codex/openai-codex';
const CODEX_QUALIFIED_SERVICE = {
  pluginId: 'happier.agent.codex',
  localId: 'openai-codex',
} as const;

/**
 * Canonical qualified V4 group fixture. Replaces the retired V3
 * `ConnectedServiceAuthGroupV1` fixtures: the quota coordinator reads groups
 * only through `qualifiedConnectedAccountRuntime.readGroup` with the canonical
 * qualified service ref.
 */
function buildQualifiedConnectedAccountGroupV4Fixture(input: Readonly<{
  service?: { pluginId: string; localId: string };
  groupId?: string;
  displayName?: string;
  activeProfileId?: string;
  generation?: number;
  incarnation?: string;
  policy?: Partial<ConnectedServiceAuthGroupPolicyV2>;
  memberProfileIds?: readonly string[];
  memberStatesByProfileId?: Record<string, Record<string, unknown>>;
}>): QualifiedConnectedAccountGroupV4 {
  const service = input.service ?? CODEX_QUALIFIED_SERVICE;
  const groupId = input.groupId ?? 'team';
  const memberProfileIds = input.memberProfileIds ?? ['active', 'backup'];
  return {
    v: 1,
    ref: { service, groupId },
    incarnation: input.incarnation ?? 'qualified-group-fixture',
    displayName: input.displayName ?? 'Team',
    activeConnectedAccountId: input.activeProfileId ?? 'active',
    generation: input.generation ?? 1,
    runtimeStateRevision: 0,
    policy: {
      ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      autoSwitch: true,
      strategy: 'least_limited',
      cooldownMs: 500,
      softSwitchRemainingPercent: 15,
      ...(input.policy ?? {}),
    },
    state: { v: 1 },
    members: memberProfileIds.map((connectedAccountId, index) => ({
      v: 1,
      connectedAccountId,
      priority: index,
      enabled: true,
      state: input.memberStatesByProfileId?.[connectedAccountId] ?? {},
      createdAt: index + 1,
      updatedAt: index + 1,
    })),
    createdAt: 1,
    updatedAt: 2,
  };
}

function readSealedQualifiedProviderAccountUsageCiphertext(
  params: QualifiedProviderAccountUsageWriteArgs,
): string | null {
  const sealedPayload = params.write.sealedPayload;
  return params.write.payloadMode === 'sealed_account_scoped_v1' && sealedPayload
    ? sealedPayload.ciphertext
    : null;
}

function createQuotaFixtureAccountStorageDependencies(): AccountPluginDataStorageHostDependencies {
  const credentials = Object.freeze({
    token: 'quota-fixture-account-token',
    encryption: null,
  } satisfies StoredCredentials);

  return Object.freeze({
    readCredentials: async () => credentials,
    isCurrentAccount: (candidate) => candidate === credentials,
    resolveAccountScopeKey: () => 'quota-fixture-account',
    resolveBaseUrl: () => 'https://quota-fixture-account.invalid',
    resolveAccountEncryptionCurrentness: async () => ({
      mode: 'plain' as const,
      version: 1,
      signingKeyFingerprint: null,
      contentKeyFingerprint: null,
      updatedAt: 1,
      recipientEnvelopeReadiness: { status: 'unavailable' as const, reason: 'plain_account' as const },
    }),
    http: {
      async get(url: string) {
        if (url.endsWith('/v1/account/encryption')) {
          return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
        }
        throw new Error(`Unexpected quota fixture Account Data GET: ${url}`);
      },
      async post(url: string) {
        if (url.endsWith('/v1/plugins/data/query')) {
          return { status: 200, data: { rows: [], changeCursor: 0 } };
        }
        throw new Error(`Unexpected quota fixture Account Data POST: ${url}`);
      },
    },
  });
}

type RuntimeIdentityFanoutCoordinator = ConnectedServiceQuotasCoordinator & Readonly<{
  recordRuntimeAccountIdentityFromSnapshot(input: Readonly<{
    sessionId: string;
    // Identity records are keyed by the canonical qualified service key; the released scalar
    // ids stay acceptable only because the record owner canonicalizes them at the boundary.
    serviceId:
      | 'happier.agent.codex/openai-codex'
      | 'happier.agent.claude/claude-subscription'
      | 'openai-codex'
      | 'claude-subscription';
    groupId: string | null;
    profileId: string;
    providerAccountId: string;
    accountLabel: string | null;
    observedAtMs: number;
    source: 'runtime_quota_snapshot' | 'active_account_verification' | 'runtime_auth_failure_report';
    proofStrength: 'exact' | 'weak';
    groupGeneration: number | null;
  }>): unknown;
  recordAccountExhaustionAndFanout(input: Readonly<{
    sourceSessionId: string;
    serviceId: 'openai-codex' | 'claude-subscription';
    groupId: string;
    exhaustedProfileId: string;
    providerAccountId: string;
    resetAtMs: number | null;
    reason: 'usage_limit';
  }>): Promise<Readonly<{
    status: 'recorded';
    fanoutCandidates: number;
      fanoutRequests: number;
    }>>;
  recordRuntimeUsageLimitExhaustionAndFanout(input: Readonly<{
    sourceSessionId: string;
    serviceId: 'openai-codex' | 'claude-subscription';
    groupId: string | null;
    exhaustedProfileId: string | null;
    sourceProviderAccountId?: string | null;
    sourceAccountLabel?: string | null;
    sourceGroupGeneration?: number | null;
    resetAtMs: number | null;
  }>): Promise<Readonly<{
    status: 'recorded';
    fanoutCandidates: number;
    fanoutRequests: number;
  }>>;
}>;

function buildQuotaSnapshotFixture(input: Readonly<{
  serviceId: ConnectedServiceQuotaSnapshotV1['serviceId'];
  profileId: string;
  now: number;
  remainingPct: number;
  resetsAt?: number;
}>): ConnectedServiceQuotaSnapshotV1 {
  return {
    v: 1,
    serviceId: input.serviceId,
    profileId: input.profileId,
    fetchedAt: input.now,
    staleAfterMs: 300_000,
    planLabel: 'Pro',
    accountLabel: `${input.profileId}@example.com`,
    meters: [{
      meterId: 'weekly',
      label: 'Weekly',
      used: null,
      limit: null,
      unit: 'unknown',
      utilizationPct: Math.max(0, Math.min(100, 100 - input.remainingPct)),
      remainingPct: input.remainingPct,
      resetsAt: input.resetsAt ?? input.now + 600_000,
      status: 'ok',
      details: {},
    }],
  };
}

function buildAgentAccountUsageSnapshotFixture(input: Readonly<{
  record: ReturnType<typeof buildConnectedServiceCredentialRecord>;
  now: number;
  staleAfterMs?: number;
  providerId?: string;
  accountSubjectId?: string;
  subjectKind?: AgentAccountUsageSnapshot['recordKey']['subjectKind'];
  planLabel?: string | null;
  accountLabel?: string | null;
  recoveryCredits?: AgentAccountUsageSnapshot['recoveryCredits'];
  meters?: AgentAccountUsageSnapshot['meters'];
  state?: AgentAccountUsageSnapshot['state'];
}>): AgentAccountUsageSnapshot {
  const credentialProviderAccountId = input.record.kind === 'oauth'
    ? input.record.oauth.providerAccountId
    : input.record.kind === 'token'
      ? input.record.token.providerAccountId
      : null;
  const accountSubjectId = input.accountSubjectId
    ?? credentialProviderAccountId?.trim()
    ?? '';
  if (!accountSubjectId) {
    throw new Error('semantic quota fixture requires a provider account subject');
  }
  const providerId = input.providerId ?? input.record.serviceId;
  const meters = input.meters ?? [];
  return {
    v: 1,
    recordKey: {
      providerId,
      accountSubjectId,
      subjectKind: input.subjectKind ?? 'account',
      quotaScope: 'account',
    },
    providerId,
    accountSubject: { kind: 'providerSubject', id: accountSubjectId },
    observedAtMs: input.now,
    fetchedAtMs: input.now,
    staleAfterMs: input.staleAfterMs ?? 300_000,
    source: 'providerHttp',
    confidence: 'confirmed',
    state: input.state ?? (meters.length > 0 ? 'loaded_data' : 'loaded_empty'),
    planLabel: input.planLabel ?? null,
    accountLabel: input.accountLabel ?? null,
    ...(input.recoveryCredits === undefined
      ? {}
      : { recoveryCredits: input.recoveryCredits }),
    meters,
  };
}

/**
 * Canonical V4 persistence fixture for legacy-scalar quota lanes, extracted from the green
 * `canonicalizes a legacy scalar quota observation into a qualified V4 PAU write` test: a
 * revisioned peer whose scalar quota operations stay on the retained legacy transport while
 * provider-account-usage persistence is asserted against the strict V4 write DTO delivered to
 * the `writeProviderAccountUsage` spy (the retired registerProviderAccountUsageSnapshotPlain/
 * Sealed API shapes are gone and must not be resurrected).
 */
function createLegacyScalarV4PersistenceRuntime(input: Readonly<{
  serviceId: 'openai-codex' | 'claude-subscription';
  profileIds: readonly string[];
  providerAccountIdsByProfileId?: Record<string, string>;
}>): Readonly<{
  qualifiedConnectedAccountRuntime: QualifiedConnectedAccountQuotaRuntime;
  writeProviderAccountUsage: ReturnType<typeof vi.fn>;
  profile: QualifiedConnectedAccountProfileV4;
  profiles: readonly QualifiedConnectedAccountProfileV4[];
}> {
  const service = input.serviceId === 'openai-codex'
    ? CODEX_QUALIFIED_SERVICE
    : ({ pluginId: 'happier.agent.claude', localId: 'claude-subscription' } as const);
  const profiles = input.profileIds.map((profileId): QualifiedConnectedAccountProfileV4 => ({
    ref: { service, accountId: profileId },
    status: 'connected',
    authenticationModeId: 'oauth',
    revisionSemantics: 'revisioned',
    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
    configurationReady: true,
    configurationRevision: null,
    providerIdentity: {
      accountId: input.providerAccountIdsByProfileId?.[profileId] ?? 'acct',
    },
    displayName: `${profileId}@example.com`,
    scopes: [],
  }));
  const writeProviderAccountUsage = vi.fn(async () => ({ success: true as const }));
  return {
    profiles,
    profile: profiles[0],
    writeProviderAccountUsage,
    qualifiedConnectedAccountRuntime: {
      resolvePeerClass: () => 'revisioned_v2_v3' as const,
      establishedRuntimeOwner: { invokeWithReceipt: vi.fn() },
      listScheduledAccounts: vi.fn(async () => []),
      listAccounts: vi.fn(async () => profiles),
      writeProviderAccountUsage,
    } as unknown as QualifiedConnectedAccountQuotaRuntime,
  };
}

/**
 * Advertised-V4 group owner over the retained legacy scalar quota transport — the transition
 * shape in which the legacy fetch loop and canonical `readGroup` runs coexist.
 */
function createLegacyTransportQualifiedRuntimeFixture(input: Readonly<{
  readGroup: LegacyQualifiedConnectedAccountGroupReader;
  serviceId?: 'openai-codex' | 'claude-subscription';
  updateGroupRuntimeState?: (params: unknown) => Promise<unknown>;
}>): QualifiedConnectedAccountQuotaRuntime {
  return {
    resolvePeerClass: () => 'advertised_v4' as const,
    resolveOperationTransport: () => ({
      kind: 'legacy' as const,
      peerClass: 'revisioned_v2_v3' as const,
      serviceId: input.serviceId ?? 'openai-codex',
    }),
    establishedRuntimeOwner: { invokeWithReceipt: vi.fn() },
    listScheduledAccounts: vi.fn(async () => []),
    listAccounts: vi.fn(async () => []),
    readGroup: input.readGroup,
    ...(input.updateGroupRuntimeState
      ? { updateGroupRuntimeState: input.updateGroupRuntimeState }
      : {}),
  } as unknown as QualifiedConnectedAccountQuotaRuntime;
}

function createSoftSwitchEligibilityFixture(input: Readonly<{
  serviceId: ConnectedServiceQuotaSnapshotV1['serviceId'];
  now: number;
  groupId?: string;
  activeProfileId?: string;
  memberProfileIds?: readonly string[];
  targetProfileIds?: readonly string[];
}>): Readonly<{
  runtimeQuotaSnapshots: ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore;
  accountUsageStore: ReturnType<typeof createProviderAccountUsageStore>;
  readGroup: LegacyQualifiedConnectedAccountGroupReader;
  qualifiedConnectedAccountRuntime: QualifiedConnectedAccountQuotaRuntime;
  writeProviderAccountUsage: ReturnType<typeof vi.fn>;
  serviceId: typeof CODEX_QUALIFIED_SERVICE_ID;
  groupId: string;
  activeProfileId: string;
}> {
  const groupId = input.groupId ?? 'team';
  const activeProfileId = input.activeProfileId ?? 'active';
  const targetProfileIds = input.targetProfileIds ?? ['backup'];
  const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
  const accountUsageStore = createProviderAccountUsageStore();
  for (const profileId of targetProfileIds) {
    const snapshot = buildQuotaSnapshotFixture({
      serviceId: input.serviceId,
      profileId,
      now: input.now,
      remainingPct: 90,
    });
    runtimeQuotaSnapshots.recordSnapshot({
      serviceId: input.serviceId,
      groupId,
      profileId,
      snapshot,
    });
    recordGroupMemberAccountUsageFixture(accountUsageStore, {
      snapshot: buildConnectedGroupProviderAccountUsageSnapshot({
        profileId,
        groupGeneration: 1,
        now: input.now,
        remainingPct: 90,
      }),
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId,
      profileId,
      groupGeneration: 1,
    });
  }
  const profileIds = Array.from(new Set([activeProfileId, ...(input.memberProfileIds ?? []), ...targetProfileIds]));
  const readGroup = vi.fn(async (): Promise<QualifiedConnectedAccountGroupV4> =>
    buildQualifiedConnectedAccountGroupV4Fixture({
      groupId,
      activeProfileId,
      memberProfileIds: profileIds,
    }));
  const writeProviderAccountUsage = vi.fn(async () => ({ success: true as const }));
  const profilesByAccountId = new Map(profileIds.map((profileId) => [profileId, {
    ref: { service: CODEX_QUALIFIED_SERVICE, accountId: profileId },
    status: 'connected' as const,
    authenticationModeId: 'oauth',
    revisionSemantics: 'revisioned' as const,
    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
    configurationReady: true,
    configurationRevision: null,
    providerIdentity: { accountId: `acct-${profileId}` },
    displayName: `${profileId}@example.com`,
    scopes: [],
  } satisfies QualifiedConnectedAccountProfileV4]));
  return {
    runtimeQuotaSnapshots,
    accountUsageStore,
    readGroup,
    serviceId: CODEX_QUALIFIED_SERVICE_ID,
    groupId,
    activeProfileId,
    writeProviderAccountUsage,
    qualifiedConnectedAccountRuntime: {
      // Advertised V4 group owner while the bundled scalar quota operations stay on the
      // retained legacy transport — the transition shape the legacy fetch path runs in.
      resolvePeerClass: () => 'advertised_v4' as const,
      resolveOperationTransport: () => ({
        kind: 'legacy' as const,
        peerClass: 'revisioned_v2_v3' as const,
        serviceId: input.serviceId,
      }),
      establishedRuntimeOwner: { invokeWithReceipt: vi.fn() },
      listScheduledAccounts: vi.fn(async () => []),
      listAccounts: vi.fn(async () => [...profilesByAccountId.values()]),
      readGroup,
      writeProviderAccountUsage,
    } as unknown as QualifiedConnectedAccountQuotaRuntime,
  };
}

function buildConnectedGroupProviderAccountUsageSnapshot(input: Readonly<{
  profileId: string;
  now: number;
  remainingPct: number;
  resetAtMs?: number | null;
  groupGeneration?: number;
}>): ProviderAccountUsageSnapshotV1 {
  const recordKey: ProviderAccountUsageRecordKeyV1 = {
    providerId: 'codex',
    accountSubjectId: `acct_${input.profileId}`,
    subjectKind: 'account',
    quotaScope: 'account',
  };
  return {
    v: 1,
    recordId: buildProviderAccountUsageRecordId(recordKey),
    recordKey,
    providerId: recordKey.providerId,
    accountSubject: {
      kind: 'providerSubject',
      id: recordKey.accountSubjectId,
    },
    observedAtMs: input.now,
    fetchedAtMs: input.now,
    staleAfterMs: 300_000,
    source: 'runtimeSignal',
    confidence: 'confirmed',
    state: 'loaded_data',
    planLabel: 'Pro',
    accountLabel: `${input.profileId}@example.com`,
    meters: [{
      meterId: 'weekly',
      label: 'Weekly',
      used: null,
      limit: null,
      unit: 'unknown',
      utilizationPct: 100 - input.remainingPct,
      remainingPct: input.remainingPct,
      resetsAt: input.resetAtMs ?? null,
      status: 'ok',
      details: { limitCategory: 'usage_limit' },
    }],
  };
}

function buildConnectedGroupProviderAccountUsageObservation(input: Readonly<{
  profileId: string;
  groupGeneration?: number;
}>) {
  return {
    sources: [{
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      profileId: input.profileId,
      bindingKind: 'group_member' as const,
      groupId: 'team',
      ...(input.groupGeneration === undefined ? {} : { groupGeneration: input.groupGeneration }),
    }],
  };
}

function recordGroupMemberAccountUsageFixture(
  store: ReturnType<typeof createProviderAccountUsageStore>,
  input: Readonly<{
    snapshot: ProviderAccountUsageSnapshotV1;
    serviceId: ConnectedAccountServiceKey;
    groupId: string;
    profileId: string;
    groupGeneration?: number;
  }>,
): void {
  store.recordSnapshot(input.snapshot, {
    sources: [{
      serviceId: input.serviceId,
      profileId: input.profileId,
      bindingKind: 'group_member',
      groupId: input.groupId,
      ...(input.groupGeneration === undefined ? {} : { groupGeneration: input.groupGeneration }),
    }],
  });
}

describe('ConnectedServiceQuotasCoordinator', () => {
  it('reads the OpenRouter key once per scheduled cadence and clears exhaustion in both active pools', async () => {
    let now = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(now);
    const cadenceMs = DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS;
    const service = { pluginId: OPENROUTER_MANIFEST.id, localId: OPENROUTER_CONNECTED_ACCOUNT_ID };
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service, accountId: 'primary' }, status: 'connected', authenticationModeId: 'token',
      revisionSemantics: 'revisioned', credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationReady: true, configurationRevision: null, scopes: [],
    };
    const runtime = await createAuthoredAdmittedPluginRuntimeFixture({
      resolveContributes: async happyHomeDir => createResolvedContributionRegistry(await resolvePluginContributes({ happyHomeDir })),
      plugins: [{
        manifest: OPENROUTER_MANIFEST,
        files: {
          [requireDaemonEntrypoint(OPENROUTER_MANIFEST)]: 'export function activate() {}',
          'assets/brand.png': await readFile(new URL('../../../../../../packages/plugins/openrouter/assets/brand.png', import.meta.url)),
          'assets/brand.svg': await readFile(new URL('../../../../../../packages/plugins/openrouter/assets/brand.svg', import.meta.url)),
        },
        instantiateCommittedModule: () => ({ activate: activateOpenRouter }),
      }],
    });
    onTestFinished(() => runtime.dispose());
    const credentials = { token: 'happy-token', encryption: null } satisfies StoredCredentials;
    const unexpectedConfiguration = async (): Promise<never> => { throw new Error('Unexpected OpenRouter configuration I/O'); };
    const owner = createQualifiedConnectedAccountEstablishedRuntimeOwner({
      reloadController: runtime.controller, credentials, getAccountEncryptionMode: async () => 'plain',
      readCredential: async ({ ref }) => QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
        ref, authenticationModeId: 'token', revisionSemantics: 'revisioned', credentialRevision: profile.credentialRevision,
        configurationRevision: null, content: { t: 'plain', v: { v: 1, values: { token: 'fixture-token' } } }, metadata: { scopes: [] },
      }),
      readConfiguration: async () => null,
      configuration: { read: unexpectedConfiguration, secrets: {
        admit: unexpectedConfiguration, has: unexpectedConfiguration, read: unexpectedConfiguration,
      } },
    });
    let remaining = 0;
    const requests: { method: string | undefined; url: string }[] = [];
    const fetch = async (url: string, method: string | undefined) => {
      requests.push({ method, url });
      if (url !== 'https://openrouter.ai/api/v1/key') throw new Error('Unexpected vendor request');
      return JSON.stringify({ data: { usage: 10, limit_remaining: remaining } });
    };
    if (process.versions.bun) {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => new Response(await fetch(String(url), init?.method)));
    } else {
      const undici = await undiciRuntime.loadUndici();
      vi.spyOn(undiciRuntime, 'loadUndici').mockResolvedValue({
        ...undici,
        fetch: async (url, init) => new undici.Response(await fetch(String(url), init?.method)),
      });
    }

    const groupIds = ['first-pool', 'second-pool'];
    const exhausted = {
      lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'openrouter_key_limit',
      lastObservedAtMs: now - 60_000, quotaExhaustedUntilMs: now + 600_000, providerResetsAtMs: now + 600_000,
    };
    const groups = new Map(groupIds.map(groupId => [groupId, buildQualifiedConnectedAccountGroupV4Fixture({
      service, groupId, activeProfileId: 'primary', memberProfileIds: ['primary'], memberStatesByProfileId: { primary: exhausted },
    })]));
    const listGroups = vi.fn(async () => [...groups.values()]);
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain' } as unknown as QuotaApi,
      credentials, now: () => now, randomBytes, accountUsageStore: createProviderAccountUsageStore(),
      quotaPersistenceMinFreshnessMs: cadenceMs,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: owner,
        listScheduledAccounts: async () => [profile], listGroupQuotaTargets: async () => [{ profile, groupGeneration: 1 }],
        listGroups, readGroup: async ({ groupId }) => groups.get(groupId) ?? null, readQuota: async () => null,
        writeProviderAccountUsage: async () => ({ success: true }),
        updateGroupRuntimeState: async ({ groupId, runtimeState }) => {
          const group = groups.get(groupId);
          if (!group) throw new Error('Unexpected quota recovery group');
          const updated = { ...group, runtimeStateRevision: group.runtimeStateRevision + 1,
            members: group.members.map(member => ({ ...member, state: runtimeState.memberStates[0]!.state })) };
          groups.set(groupId, updated);
          return updated;
        },
      },
    });
    const serviceId = buildQualifiedPluginContributionKey(service);
    for (const [index, groupId] of [...groupIds, groupIds[0]!].entries()) {
      coordinator.registerSpawnTarget({ pid: index + 991, sessionId: `openrouter-${index}`,
        connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
          [serviceId]: { source: 'connected', selection: 'group', groupId },
        } },
        connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group', serviceId, groupId, activeProfileId: 'primary', fallbackProfileId: 'primary', generation: 1,
        }]) },
      });
    }
    const keyRead = { method: 'GET', url: 'https://openrouter.ai/api/v1/key' };
    const groupStates = () => [...groups.values()].map(group => group.members[0]?.state);
    await coordinator.tickOnce();
    expect(requests).toEqual([keyRead]);
    expect(groupStates()).toEqual([exhausted, exhausted]);

    remaining = 9;
    now += cadenceMs - 1;
    vi.setSystemTime(now);
    await coordinator.tickOnce();
    expect(requests).toEqual([keyRead]);
    expect(groupStates()).toEqual([exhausted, exhausted]);

    now += 1;
    vi.setSystemTime(now);
    await coordinator.tickOnce();
    expect(requests).toEqual([keyRead, keyRead]);
    expect(groupStates()).toEqual([{}, {}]);
    expect(listGroups).not.toHaveBeenCalled();
  });

  it.each(['same_window', 'same_window_local_subject', 'refresh_without_session', 'refresh_with_remaining_only', 'refresh_without_readable_quota',
    'idle_send_with_credit', 'idle_send_with_active_backup_credit', 'idle_send_with_partial_quota_read', 'idle_send_without_readable_quota', 'idle_send_without_consent', 'idle_send_without_reader', 'different_window', 'within_policy_cooldown'] as const)(
    'reconciles qualified persisted exhaustion only with recovered same-window quota (%s)', async scenario => {
      const credentialRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
      const explicitRefresh = scenario === 'refresh_with_remaining_only' || scenario === 'refresh_without_readable_quota'
        || scenario === 'refresh_without_session';
      const idleSend = scenario.startsWith('idle_send_');
      const partialRead = scenario === 'idle_send_with_partial_quota_read';
      const backupHasCredit = scenario === 'idle_send_with_active_backup_credit' || partialRead;
      const noConsent = scenario === 'idle_send_without_consent';
      const noReader = scenario === 'idle_send_without_reader';
      const skippedRead = noConsent || noReader;
      const now = idleSend ? Date.now() : 1_000_000;
      const unreadableQuota = scenario === 'refresh_without_readable_quota' || scenario === 'idle_send_without_readable_quota';
      const localSubject = scenario === 'same_window_local_subject' || explicitRefresh || idleSend;
      const profile: QualifiedConnectedAccountProfileV4 = {
        ref: { service: CODEX_QUALIFIED_SERVICE, accountId: 'primary' }, status: 'connected',
        authenticationModeId: idleSend ? 'manual' : 'oauth', revisionSemantics: 'revisioned', credentialRevision,
        configurationReady: true, configurationRevision: null,
        ...(localSubject ? {} : { providerIdentity: { accountId: 'provider-primary' } }),
        displayName: 'Primary', scopes: [],
      };
      const backup = { ...profile, ref: { ...profile.ref, accountId: 'backup' } };
      const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, {
        profiles: idleSend ? [profile, backup] : [profile],
        ...(noReader ? { withoutQuotaReader: true } : {}),
        ...(partialRead ? { unavailableProfileIds: ['primary'] } : {}),
        quotaLimitsByProfileId: {
          primary: unreadableQuota ? [] : [{ id: scenario === 'different_window' ? 'session' : 'weekly',
            used: scenario === 'refresh_with_remaining_only' || idleSend ? null : 20, remaining: backupHasCredit ? 0 : 80 }],
          backup: unreadableQuota ? [] : [{ id: 'weekly', used: null, remaining: backupHasCredit ? 80 : 0 }],
        },
      });
      let group = buildQualifiedConnectedAccountGroupV4Fixture({ activeProfileId: 'primary',
        memberProfileIds: ['primary'], policy: { cooldownMs: 60_000 },
        memberStatesByProfileId: { primary: { lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
          lastObservedAtMs: now - (scenario === 'within_policy_cooldown' ? 40_000 : 60_000),
          quotaExhaustedUntilMs: now + 600_000, providerResetsAtMs: now + 600_000 } },
      });
      const ownedMember = group.members[0]!;
      const backupMembers = idleSend ? [{ ...ownedMember, connectedAccountId: backup.ref.accountId, priority: 1 }] : [];
      const borrowedMember = {
        v: 1,
        memberKey: 'borrowed-share',
        teamCredential: { teamId: 'upstream-team', resourceId: 'upstream-share' },
        priority: 0,
        enabled: true,
        state: { quotaExhaustedUntilMs: now + 600_000 },
        createdAt: 1,
        updatedAt: 1,
      } satisfies QualifiedConnectedAccountGroupV4['members'][number];
      group = { ...group, activeConnectedAccountId: backupHasCredit ? backup.ref.accountId : group.activeConnectedAccountId,
        members: [borrowedMember, ownedMember, ...backupMembers] };
      const accountUsageStore = createProviderAccountUsageStore();
      const previous = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({ profile,
        quota: { observedAtMs: now - 120_000, limits: [{ id: 'weekly', used: 100, remaining: 0 }] }, staleAfterMs: 300_000 });
      const updateGroupRuntimeState: NonNullable<QualifiedConnectedAccountQuotaRuntime['updateGroupRuntimeState']> = async input => {
        group = { ...group, runtimeStateRevision: group.runtimeStateRevision + 1,
          members: group.members.map(member => {
            if (!('connectedAccountId' in member)) return member;
            const patch = input.runtimeState.memberStates?.find(candidate => candidate.connectedAccountId === member.connectedAccountId);
            return patch ? { ...member, state: patch.state } : member;
          }) };
        return group;
      };
      const listGroups = vi.fn(async () => [group]);
      const coordinator = createQuotaCoordinatorFixture({
        api: { getAccountEncryptionMode: async () => 'plain' } as unknown as QuotaApi,
        credentials: { token: 'happy-token', encryption: null },
        accountUsageStore, now: () => now, randomBytes,
        // The plugin invocation and remote group persistence are process/network boundaries.
        qualifiedConnectedAccountRuntime: {
          resolvePeerClass: () => 'advertised_v4',
          establishedRuntimeOwner: fixture.owner,
          ...(noConsent ? { resolveAccountStatusConsent: async () => ({
            service: profile.ref.service, accountScoped: true, agents: [],
            consent: { notice: 'Reads provider quota.', learnMoreUrl: 'https://provider.test/quota' },
          }) } : {}),
          listScheduledAccounts: async () => [profile],
          listGroupQuotaTargets: async ({ accountIds }: Parameters<NonNullable<QualifiedConnectedAccountQuotaRuntime['listGroupQuotaTargets']>>[0]) => (idleSend ? [profile, backup] : [profile])
            .filter(account => !accountIds || accountIds.includes(account.ref.accountId))
            .map(account => ({ profile: account, groupGeneration: 1 })),
          listGroups, readGroup: async () => group,
          readQuota: async () => explicitRefresh ? {
            ref: profile.ref,
            sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' }, recordId: previous.recordId,
              providerAccountId: previous.recordKey.accountSubjectId, fetchedAt: previous.fetchedAtMs, staleAfterMs: previous.staleAfterMs },
            content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: previous, ref: profile.ref }) },
            metadata: { fetchedAt: previous.fetchedAtMs, staleAfterMs: previous.staleAfterMs, status: 'ok', refreshRequestedAt: now },
          } : null,
          writeProviderAccountUsage: async () => ({ success: true }), updateGroupRuntimeState,
        } as unknown as QualifiedConnectedAccountQuotaRuntime,
      });
      if (!explicitRefresh && !idleSend) coordinator.registerSpawnTarget({ pid: 991, sessionId: 'quota-recovery',
        connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
        } },
        connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group', serviceId: 'openai-codex', groupId: 'team', activeProfileId: 'primary', fallbackProfileId: 'primary', generation: 1,
        }]) },
      });
      if (idleSend) {
        const { service, groupId } = group.ref;
        const readGroup = vi.fn(async () => group);
        const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
          establishedRuntimeOwner: fixture.owner, reloadController: fixture.reloadController,
          resolveQualifiedConnectedAccountV4Support: () => 'advertised',
          readQuotaRuntime: () => coordinator,
          qualifiedApi: {
            listAccountsForServices: async services => ({ services, accounts: [profile, backup] }),
            listAccounts: async () => ({ service, accounts: [profile, backup] }),
            listGroups: async () => ({ groups: await listGroups() }), readGroup,
          },
        });
        const request = { purpose: { consumer: service, purpose: 'upstream' }, serviceRefs: [service],
          target: { kind: 'group', service, groupId } as const, signal: new AbortController().signal };
        const persistedExhaustion = group;
        const refusal = { code: 'plugin_host_access_resource_not_selected' };
        await expect(runtime.resolveBindingIntentSelection({ ...request, pickPoolAccount: pickConnectedPoolAccount({}) }))
          .rejects.toMatchObject(refusal);
        const send = () => runtime.resolveBindingIntentSelection({
          ...request, pickPoolAccount: pickConnectedPoolAccount({ recoverIdleQuota: true }),
        });
        readGroup.mockClear();
        if (unreadableQuota || skippedRead) {
          await expect(send()).rejects.toMatchObject(refusal);
          if (skippedRead) expect(readGroup).toHaveBeenCalledTimes(1);
        } else {
          const selection = await send();
          expect(selection.resolved.account).toEqual(backupHasCredit ? backup.ref : profile.ref);
          const recovered = group;
          group = persistedExhaustion;
          expect(await selection.isCurrent()).toBe(false);
          await expect(runtime.resolveBindingIntentSelection({ ...request, pickPoolAccount: selection.pickPoolAccount }))
            .rejects.toMatchObject(refusal);
          group = recovered;
        }
        expect(listGroups).not.toHaveBeenCalled();
      } else {
        await coordinator.tickOnce();
      }
      const sharedUsage = accountUsageStore.resolveBySource({ serviceId: CODEX_QUALIFIED_SERVICE_ID, profileId: 'primary',
        bindingKind: 'group_member', groupId: 'team', groupGeneration: 1 });
      if (skippedRead) await expect(readFile(fixture.marker, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      else if (explicitRefresh || idleSend) {
        expect((await readFile(fixture.marker, 'utf8')).trim().split('\n').sort()).toEqual(idleSend ? ['backup', 'primary'] : ['primary']);
      }
      if (localSubject) expect(sharedUsage).toBeNull();
      else expect(sharedUsage).toMatchObject({ meters: [expect.objectContaining({ remaining: 80 })] });
      expect(group.members).toEqual([
        borrowedMember,
        { ...ownedMember, state: (scenario === 'same_window' || localSubject) && !unreadableQuota && !skippedRead && !backupHasCredit
          ? {} : ownedMember.state },
        ...backupMembers.map(member => backupHasCredit ? { ...member, state: {} } : member),
      ]);
    },
  );

  it.each(['claude', 'codex'] as const)('shares %s native exhaustion with both polled profiles through the declared provider identity', async (provider) => {
    const now = 1_000_000;
    const manifest = provider === 'claude' ? CLAUDE_USAGE_MANIFEST : CODEX_USAGE_MANIFEST;
    const service = { pluginId: `acme.native-${provider}-usage`, localId: provider === 'claude' ? 'claude-subscription' : 'openai-codex' };
    const usageIdentity = PluginConnectedAccountDescriptorContributionV2Schema.shape.usageIdentity.parse(
      manifest.contributes.connectedAccountDescriptors?.find(descriptor => descriptor.id === service.localId)?.usageIdentity);
    const profileA: QualifiedConnectedAccountProfileV4 = {
      ref: { service, accountId: 'account-a' }, status: 'connected', authenticationModeId: 'manual',
      revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationReady: true,
      configurationRevision: null, providerIdentity: { accountId: 'provider-user', ...(provider === 'claude' ? { organizationId: 'provider-org' } : {}) },
      displayName: 'Work', scopes: [],
    };
    const profileB = { ...profileA, ref: { service, accountId: 'account-b' } };
    const profiles = [profileA, profileB];
    const fixture = await createQualifiedQuotaRuntimeFixture(profileA, now, {
      profiles, usageIdentity, ...(provider === 'claude' ? { organizationQuota: true } : {}),
    });
    const store = createProviderAccountUsageStore();
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain' } as unknown as QuotaApi,
      credentials: fixture.credentials, now: () => now, randomBytes,
      accountUsageStore: store, quotaPersistenceMinFreshnessMs: 60_000,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        resolveUsageIdentity: fixture.resolveUsageIdentity, listScheduledAccounts: async () => profiles,
        listGroupQuotaTargets: async () => profiles.map(profile => ({ profile, groupGeneration: 1 })),
        readQuota: async () => null, writeProviderAccountUsage: async () => ({ success: true }),
      },
    });
    expect(await coordinator.probeGroupQuotaSnapshots({ serviceId: `${service.pluginId}/${service.localId}`,
      groupId: 'pool', profileIds: profiles.map(profile => profile.ref.accountId) })).toMatchObject({ status: 'complete' });
    const sourceA = { serviceId: `${service.pluginId}/${service.localId}`, profileId: 'account-a',
      bindingKind: 'group_member' as const, groupId: 'pool', groupGeneration: 1 };
    const sourceB = { ...sourceA, profileId: 'account-b' };
    expect(store.resolveBySource(sourceA)?.meters[0]?.remaining).toBe(75);
    expect(store.resolveBySource(sourceB)?.meters[0]?.remaining).toBe(75);
    const nativeObservation = provider === 'claude'
      ? mapClaudeUsageLimitDetailsToProviderAccountUsageSnapshot({
        subject: { providerId: 'claude', kind: 'providerSubject', accountSubjectId: 'provider-user', subjectKind: 'account',
          providerOrganizationId: 'provider-org', proof: 'provider_account_id' },
        details: { v: 1, quotaScope: 'account', limitCategory: 'usage_limit', providerLimitId: 'weekly', utilization: 100,
          resetAtMs: now + 60_000, retryAfterMs: null, recoverability: 'wait', planType: null, overage: null, action: null, connectedService: null },
        observedAtMs: now + 1, fetchedAtMs: now + 1,
      })
      : mapCodexRateLimitSnapshotToProviderAccountUsageSnapshot({
        subject: { providerId: 'openai-codex', kind: 'providerSubject', accountSubjectId: 'provider-user', proof: 'connected_service_provider_account_id' },
        rawSnapshot: { primary: { usedPercent: 100 } }, observedAtMs: now + 1, fetchedAtMs: now + 1,
      });
    const native = canonicalizeAgentAccountUsageSnapshot(nativeObservation);
    if (!native) throw new Error('Native provider observation did not satisfy the canonical contract');
    expect(await recordProviderAccountUsageSnapshotForSession({
      getChildren: () => [{ happySessionId: 'session-a' }], sessionId: 'session-a', store, persistence: null,
      snapshot: normalizeAcquiredProviderAccountUsageSnapshot(native, { kind: 'acquired', acquiredAtMs: now }),
      observation: { sources: [sourceA] }, requiresProviderOrganizationId: provider === 'claude',
    })).toMatchObject({ status: 'snapshot_advanced' });
    expect(store.resolveBySource(sourceB)?.recordKey).toEqual(native.recordKey);
    expect(store.resolveBySource(sourceB)?.recordId).toBe(native.recordId);
    expect(store.resolveBySource(sourceB)?.meters[0]?.utilizationPct).toBe(100);
    const switchState = buildConnectedServiceAuthGroupSwitchStateFromAccountUsage({ accountUsageStore: store, group: {
      serviceId: sourceA.serviceId, groupId: 'pool', activeProfileId: 'account-a', generation: 1, policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      members: profiles.map((profile, priority) => ({ profileId: profile.ref.accountId, priority,
        enabled: true, state: {}, createdAt: 0 })),
    } });
    expect(switchState?.state.memberStatesByProfileId.get('account-b')?.quotaSnapshot?.exhausted).toBe(true);
  });

  it('uses only quota-observed organization identity while retaining the provider user subject', () => {
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' }, accountId: 'work' },
      status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationReady: true, configurationRevision: null,
      providerIdentity: { accountId: 'user-a', organizationId: 'profile-org' }, displayName: 'Work', scopes: [],
    };
    for (const providerOrganizationId of ['observed-org', undefined]) {
      const snapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({
        profile, quota: { observedAtMs: 1_000, limits: [], ...(providerOrganizationId ? { providerOrganizationId } : {}) }, staleAfterMs: 60_000,
      });
      expect(snapshot.recordKey).toEqual({
        providerId: 'happier.agent.claude/claude-subscription', accountSubjectId: 'user-a', subjectKind: 'account',
        quotaScope: providerOrganizationId ? 'organization' : 'account', ...(providerOrganizationId ? { quotaScopeId: providerOrganizationId } : {}),
      });
      expect(snapshot.accountSubject).toEqual({ kind: 'providerSubject', id: 'user-a' });
      if (providerOrganizationId) expect(projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref: profile.ref }))
        .toMatchObject({ activeAccountId: 'user-a', providerOrganizationId });
    }
  });

  it('does not infer exhaustion when a plugin leaves remaining unknown', () => {
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service: { pluginId: 'acme.quota', localId: 'account' }, accountId: 'work' },
      status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationReady: true, configurationRevision: null,
      providerIdentity: { accountId: 'provider-user' }, displayName: 'Work', scopes: [],
    };
    const buildSnapshot = (input: Readonly<{ remaining: number | null; isExhausted?: boolean }>) =>
      buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({
        profile,
        quota: { observedAtMs: 1_000, limits: [{ id: 'weekly', ...input }] },
        staleAfterMs: 60_000,
      });

    const unknown = buildSnapshot({ remaining: null });
    expect(unknown.meters[0]).not.toHaveProperty('isExhausted');
    expect(buildSnapshot({ remaining: 0 }).meters[0]?.isExhausted).toBe(true);
    expect(buildSnapshot({ remaining: 10 }).meters[0]?.isExhausted).toBe(false);
    expect(buildSnapshot({ remaining: null, isExhausted: true }).meters[0]?.isExhausted).toBe(true);
    expect(buildSnapshot({ remaining: null, isExhausted: false }).meters[0]?.isExhausted).toBe(false);
    expect(buildSnapshot({ remaining: 10, isExhausted: true }).meters[0]?.isExhausted).toBe(true);
  });

  it('preserves provider window labels, fractional allowance and disabled status in qualified quota projection', () => {
    const snapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({
      profile: { ref: { service: { pluginId: 'happier.agent.antigravity', localId: 'antigravity-account' }, accountId: 'selected' },
        providerIdentity: { accountId: 'selected-google-id' }, displayName: 'Selected' },
      quota: { observedAtMs: 1_000_000, limits: [
        { id: 'fraction-only', label: 'Provider group · arbitrary-window', remainingPct: 25, utilizationPct: 75,
          windowDurationMs: 18_000_000, modelId: 'spark', scope: 'session', unit: 'tokens', confidence: 'derived',
          status: 'ok', details: { rawScope: 'arbitrary-window' } },
        { id: 'disabled', remaining: 0, isExhausted: false, status: 'unavailable', details: { code: 'provider_disabled' } },
      ] }, staleAfterMs: 60_000,
    });
    expect(snapshot.meters).toMatchObject([
      { meterId: 'fraction-only', label: 'Provider group · arbitrary-window', remainingPct: 25, utilizationPct: 75, limit: null,
        windowDurationMs: 18_000_000, modelId: 'spark', scope: 'session', unit: 'tokens', confidence: 'derived',
        status: 'ok', details: { rawScope: 'arbitrary-window' } },
      { meterId: 'disabled', remaining: 0, isExhausted: false, status: 'unavailable', details: { code: 'provider_disabled' } },
    ]);
  });

  it('preserves all 129 plugin quota windows and subscription facts through projection and sealed persistence', () => {
    const subscription = {
      status: 'unavailable' as const,
      renewal: 'unknown' as const,
      observedAtMs: 1_000_000,
      staleAfterMs: 60_000,
      lastRefreshError: { observedAtMs: 1_000_000, code: 'network' as const },
      monetaryFacts: [{
        kind: 'paid' as const, amount: 20, currency: 'USD',
        period: { startAtMs: 0, endAtMs: 2_000_000 },
        source: { kind: 'provider' as const, id: 'account-payment', version: '1' },
        effectiveAtMs: 0, asOfMs: 1_000_000,
      }, {
        kind: 'list' as const, amount: 25, currency: 'USD',
        period: { startAtMs: 0, endAtMs: 2_000_000 },
        source: { kind: 'published' as const, id: 'dated-provider-list', version: '2026-10' },
        effectiveAtMs: 0, asOfMs: 1_000_000,
      }],
    };
    const snapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({
      profile: {
        ref: { service: { pluginId: 'acme.novel.accounts', localId: 'work-cloud' }, accountId: 'account-a' },
        providerIdentity: { accountId: 'provider-account-a' },
        displayName: 'Novel Work',
      },
      quota: {
        observedAtMs: 1_000_000,
        limits: Array.from({ length: 129 }, (_, index) => ({ id: `window-${index}`, used: index, remaining: 200 - index })),
        subscription,
        planLabel: 'max',
      },
      staleAfterMs: 60_000,
    });
    expect(snapshot.subscription).toEqual(subscription);
    expect(snapshot.planLabel).toBe('max');
    expect(snapshot.meters).toHaveLength(129);
    const material = { type: 'legacy' as const, secret: new Uint8Array(32).fill(7) };
    const sealed = sealProviderAccountUsageSnapshot({ writePolicy: predecessorUsageWritePolicy, material, snapshot, randomBytes });
    expect(openSealedProviderAccountUsageSnapshot({ material, sealed })).toEqual(snapshot);
    expect(projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({
      snapshot,
      ref: { service: { pluginId: 'acme.novel.accounts', localId: 'work-cloud' }, accountId: 'account-a' },
    }).meters).toHaveLength(129);
  });






  it('reuses verified unscoped local quota only with current credential proof and preserves it through proof unavailability', async () => {
    let now = 1_000_000;
    let currentToken = 'access-a';
    let proofAvailable = true;
    let cloudSnapshot: ProviderAccountUsageSnapshotV1 | null = null;
    const service = { pluginId: 'acme.organization-usage', localId: 'quota' };
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service, accountId: 'account-a' }, status: 'connected', authenticationModeId: 'manual',
      revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true, configurationRevision: null,
      providerIdentity: { accountId: 'provider-user' }, displayName: 'Work', scopes: [],
    };
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { organizationQuota: true });
    // The runtime store keys qualified Accounts by contribution key; the snapshot body keeps its closed service id.
    const serviceKey = `${service.pluginId}/${service.localId}`;
    const local: ConnectedServiceQuotaSnapshotV1 = {
      v: 1, serviceId: 'openai-codex', profileId: 'account-a',
      activeAccountId: 'provider-user', fetchedAt: now, staleAfterMs: 300_000, planLabel: null, accountLabel: null,
      meters: [{ meterId: 'weekly', label: 'Weekly', used: 20, limit: 100, unit: 'unknown',
        utilizationPct: 20, resetsAt: null, status: 'ok', details: {} }],
    };
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    runtimeQuotaSnapshots.recordProfileSnapshot({ serviceId: serviceKey, profileId: 'account-a', snapshot: local,
      verifiedCredentialFingerprint: computeConnectedServiceAccessTokenFingerprint(currentToken) });
    const store = createProviderAccountUsageStore();
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain' } as unknown as QuotaApi,
      credentials: fixture.credentials, now: () => now, randomBytes, accountUsageStore: store, runtimeQuotaSnapshots,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        resolveUsageIdentity: async () => ({ requiredContext: 'organization' }),
        // Current credential I/O boundary; verification and native projection have their owning composed tests.
        resolveCurrentCredentialProof: async () => proofAvailable ? { providerAccountId: 'provider-user', providerOrganizationId: profile.providerIdentity?.organizationId ?? null,
          credentialFingerprint: computeConnectedServiceAccessTokenFingerprint(currentToken) } : null,
        listScheduledAccounts: async () => [profile], readQuota: async () => cloudSnapshot ? {
          ref: profile.ref, sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' },
            recordId: cloudSnapshot.recordId, providerAccountId: 'provider-user', fetchedAt: now, staleAfterMs: 300_000 },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: cloudSnapshot, ref: profile.ref }) },
          metadata: { fetchedAt: now, staleAfterMs: 300_000, status: 'ok' },
        } : null,
        writeProviderAccountUsage: async () => ({ success: true }),
      },
    });
    await coordinator.tickOnce();
    expect(await readFile(fixture.marker, 'utf8').catch(() => '')).toBe('');
    proofAvailable = false;
    now += 1_000;
    await coordinator.tickOnce();
    expect(runtimeQuotaSnapshots.getSnapshotEntry({ serviceId: serviceKey, profileId: 'account-a' })?.snapshot ?? null).toEqual(local);
    const attemptsWhileUnavailable = await readFile(fixture.marker, 'utf8').catch(() => '');
    proofAvailable = true;
    now += 1_000;
    await coordinator.tickOnce();
    expect(await readFile(fixture.marker, 'utf8').catch(() => '')).toBe(attemptsWhileUnavailable);
    currentToken = 'access-b';
    // A real credential replacement advances the listed credential revision.
    profile.credentialRevision = 'csr_bcdefghijklmnopqrstuvw';
    now += 1_000;
    await coordinator.tickOnce();
    expect(runtimeQuotaSnapshots.getSnapshotEntry({ serviceId: serviceKey, profileId: 'account-a' })?.snapshot ?? null).toBeNull();
    expect((await readFile(fixture.marker, 'utf8').catch(() => '')).length).toBeGreaterThan(attemptsWhileUnavailable.length);
    expect(store.resolveBySource({ serviceId: serviceKey, profileId: 'account-a', bindingKind: 'profile' })).toBeNull();
    runtimeQuotaSnapshots.recordProfileSnapshot({ serviceId: serviceKey, profileId: 'account-a', snapshot: local,
      verifiedCredentialFingerprint: computeConnectedServiceAccessTokenFingerprint(currentToken) });
    profile.providerIdentity = { accountId: 'provider-user', organizationId: 'org-current' };
    now += 1_000;
    cloudSnapshot = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({ profile,
      quota: { observedAtMs: now, providerOrganizationId: 'org-current', limits: [{ id: 'weekly', used: 100, remaining: 0 }] },
      staleAfterMs: 300_000 });
    await coordinator.tickOnce();
    expect(store.resolveBySource({ serviceId: serviceKey, profileId: 'account-a', bindingKind: 'profile' })?.recordId)
      .toBe(cloudSnapshot.recordId);
  });

  it.each([[undefined, false, undefined], ['org-old', false, undefined], ['org-current', false, undefined], ['org-old', true, undefined], ['org-current', false, 'semantic-provider'], ['org-current', true, 'semantic-provider']] as const)('admits fresh quota only in the current declared organization and provider (%s, failure=%s, provider=%s)', async (observedOrganization, failQuota, providerId) => {
    const now = 1_000_000;
    const service = { pluginId: 'acme.organization-usage', localId: 'quota' };
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service, accountId: 'account-a' }, status: 'connected', authenticationModeId: 'manual',
      revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true, configurationRevision: null,
      providerIdentity: { accountId: 'provider-user', organizationId: 'org-current' }, displayName: 'Work', scopes: [],
    };
    const usageIdentity = { requiredContext: 'organization' as const, ...(providerId ? { providerId } : {}) };
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { organizationQuota: true, failQuota, usageIdentity });
    const legacy = buildProviderAccountUsageSnapshotFromPluginConnectedAccountQuota({ profile,
      quota: { observedAtMs: now, ...(observedOrganization ? { providerOrganizationId: observedOrganization } : {}), limits: [{ id: 'weekly', used: 90, remaining: 10 }] }, staleAfterMs: 300_000 });
    const source = { serviceId: `${service.pluginId}/${service.localId}`, profileId: 'account-a', bindingKind: 'profile' } as const;
    const store = createProviderAccountUsageStore();
    store.recordSnapshot(legacy, { sources: [source] });
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain' } as unknown as QuotaApi,
      credentials: fixture.credentials, now: () => now, randomBytes,
      accountUsageStore: store, quotaPersistenceMinFreshnessMs: 60_000,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        resolveUsageIdentity: async () => usageIdentity,
        listScheduledAccounts: async () => [profile],
        readQuota: async () => ({ ref: profile.ref,
          sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' },
            recordId: legacy.recordId, providerAccountId: 'provider-user', fetchedAt: now, staleAfterMs: 300_000 },
          content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: legacy, ref: profile.ref }) },
          metadata: { fetchedAt: now, staleAfterMs: 300_000, status: 'ok' },
        }),
        writeProviderAccountUsage: async () => ({ success: true }),
      },
    });
    await coordinator.tickOnce();
    expect(await readFile(fixture.marker, 'utf8').catch(() => '')).toBe(observedOrganization === 'org-current' && !providerId ? '' : 'account-a\n');
    if (providerId && !failQuota) expect(store.resolveBySource(source)?.providerId).toBe(providerId);
    if (failQuota) expect(store.resolveBySource(source)).toBeNull();
    else expect(store.resolveBySource(source)?.recordKey).toMatchObject({ subjectKind: 'account',
      accountSubjectId: 'provider-user', quotaScope: 'organization', quotaScopeId: 'org-current' });
  });

  it('does not let a fresh quota response for another qualified account suppress polling', async () => {
    const now = 1_000_000;
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: {
        service: {
          pluginId: 'acme.novel.accounts',
          localId: 'work-cloud',
        },
        accountId: 'account-a',
      },
      status: 'connected',
      authenticationModeId: 'manual',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: 'provider-account-a' },
      displayName: 'Novel Work',
      scopes: [],
    };
    const otherRef = {
      ...profile.ref,
      accountId: 'account-b',
    };
    const otherRecordKey: ProviderAccountUsageRecordKeyV1 = {
      providerId: 'acme.novel.accounts/work-cloud',
      accountSubjectId: 'provider-account-b',
      subjectKind: 'account',
      quotaScope: 'account',
    };
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now);
    const readQuota = vi.fn(async () => ({
      ref: otherRef,
      sourceResolution: {
        source: {
          ref: otherRef,
          bindingKind: 'account' as const,
        },
        recordId: buildProviderAccountUsageRecordId(otherRecordKey),
        providerAccountId: otherRecordKey.accountSubjectId,
        fetchedAt: now,
        staleAfterMs: 300_000,
      },
      content: {
        t: 'plain' as const,
        v: {
          v: 1 as const,
          ref: otherRef,
          fetchedAt: now,
          staleAfterMs: 300_000,
          planLabel: null,
          accountLabel: null,
          providerId: otherRecordKey.providerId,
          activeAccountId: otherRecordKey.accountSubjectId,
          fetchedAtMs: now,
          staleAtMs: now + 300_000,
          source: 'provider_api' as const,
          confidence: 'exact' as const,
          meters: [],
        },
      },
      metadata: {
        fetchedAt: now,
        staleAfterMs: 300_000,
        status: 'ok' as const,
      },
    }));
    const writeProviderAccountUsage = vi.fn<QualifiedProviderAccountUsageWriter>(async () => ({ success: true }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null,
      } satisfies QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: {
          type: 'legacy',
          secret: new Uint8Array(32).fill(9),
        },
      },
      now: () => now,
      randomBytes: (length) =>
        new Uint8Array(length).fill(7),
      accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: vi.fn(async () => [profile]),
        readQuota,
        writeProviderAccountUsage,
      },
      quotaPersistenceMinFreshnessMs: 60_000,
    });

    await coordinator.tickOnce();

    expect(readQuota).toHaveBeenCalledWith({
      token: 'happy-token',
      ref: profile.ref,
      requestPurpose: 'connected-accounts:quota-qualification',
      signal: undefined,
    });
    await expect(readFile(fixture.marker, 'utf8')).resolves.toBe('account-a\n');
    const source = { ref: profile.ref, bindingKind: 'account' };
    expect(writeProviderAccountUsage.mock.calls.map(([{ write }]) => write)).toMatchObject([
      { source, status: 'unavailable', snapshot: { state: 'not_loaded' } },
      { source, status: 'ok', snapshot: { state: 'loaded_data' } },
    ]);
  });

  it('targets only the requested advertised-v4 group candidates during a pre-turn probe', async () => {
    const now = 1_000_000;
    const service = { pluginId: 'acme.quota-fixture', localId: 'quota' } as const;
    const profile = {
      ref: { service, accountId: 'backup' },
      status: 'connected',
      authenticationModeId: 'manual',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: 'provider-backup' },
      displayName: 'Backup',
      scopes: [],
    } satisfies QualifiedConnectedAccountProfileV4;
    const listScheduledAccounts = vi.fn(async () => {
      throw new Error('full scheduled inventory must not be read by pre-turn probes');
    });
    const listGroupQuotaTargets = vi.fn(async () => [{ profile, groupGeneration: 7 }]);
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now);
    const accountUsageStore = createProviderAccountUsageStore();
    const onQuotaLifecycleTransition = vi.fn();
    const publishedUsage: QualifiedProviderAccountUsageWriteArgs['write'][] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
        getConnectedServiceCredentialSealed: vi.fn(async () => null),
      } satisfies QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now,
      randomBytes: (length) => new Uint8Array(length),
      accountUsageStore,
      onQuotaLifecycleTransition,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts,
        listGroupQuotaTargets,
        readQuota: async () => null,
        writeProviderAccountUsage: async ({ write }) => {
          publishedUsage.push(QualifiedProviderAccountUsageWriteV4Schema.parse(write));
          return { success: true };
        },
      },
    });

    const probe = await coordinator.probeGroupQuotaSnapshots({
      serviceId: `${service.pluginId}/${service.localId}`,
      groupId: 'team',
      profileIds: ['backup'],
    });
    expect(probe).toEqual({
      status: 'complete',
      requestedProfileCount: 1,
      completedProfileCount: 1,
      readProfileCount: 1,
    });
    expect(listGroupQuotaTargets).toHaveBeenCalledWith({
      service,
      groupId: 'team',
      accountIds: ['backup'],
      signal: expect.any(AbortSignal),
    });
    expect(listScheduledAccounts).not.toHaveBeenCalled();
    expect(onQuotaLifecycleTransition).not.toHaveBeenCalled();
    expect(await readFile(fixture.marker, 'utf8')).toBe('backup\n');
    expect(publishedUsage).toContainEqual(expect.objectContaining({
      source: { ref: profile.ref, bindingKind: 'account' },
      status: 'unavailable',
      snapshot: expect.objectContaining({ state: 'not_loaded' }),
    }));
    expect(accountUsageStore.resolveBySource({
      serviceId: `${service.pluginId}/${service.localId}`,
      profileId: 'backup',
      bindingKind: 'group_member',
      groupId: 'team',
      groupGeneration: 7,
    })).not.toBeNull();
  });

  it('hydrates a pool from one qualified quota request and one service identity read', async () => {
    const now = 1_000_000;
    const profiles: QualifiedConnectedAccountProfileV4[] = ['primary', 'backup'].map(accountId => ({
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId }, status: 'connected',
      authenticationModeId: 'manual', revisionSemantics: 'revisioned', credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true, configurationRevision: null, scopes: [],
    }));
    const group = buildQualifiedConnectedAccountGroupV4Fixture({ groupId: 'team', activeProfileId: 'primary', memberProfileIds: ['primary', 'backup'] });
    const resolveUsageIdentity = vi.fn(async () => null);
    const scalar = vi.spyOn(axios, 'get').mockResolvedValue({ status: 404 });
    const batch = vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: profiles.map((_profile, index) =>
      JSON.stringify({ index, kind: 'quota', value: { status: 404, body: { error: 'connect_quotas_not_found' } } })).join('\n') });
    const fixture = await createQualifiedQuotaRuntimeFixture(profiles[0]!, now);
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
      credentials: { token: 'happy-token', encryption: null }, now: () => now,
      randomBytes: length => new Uint8Array(length), accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        resolveUsageIdentity, listScheduledAccounts: async () => profiles },
    });
    try {
      await coordinator.hydrateQualifiedGroupQuotaSnapshots({ group, profiles });
      expect({ scalar: scalar.mock.calls.length, batch: batch.mock.calls.length, identity: resolveUsageIdentity.mock.calls.length })
        .toEqual({ scalar: 0, batch: 1, identity: 1 });
      expect(batch.mock.calls[0]?.[1]).toEqual({ queries: profiles.map(({ ref }) => ({ quota: { ref } })) });
    } finally {
      scalar.mockRestore();
      batch.mockRestore();
      coordinator.disposeInBandQuotaPersistence();
    }
  });

  it('withdraws pool usage only on actual typed read refusal and allows an explicit provider probe to recover', async () => {
    const now = 1_000_000;
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId: 'backup' }, status: 'connected',
      authenticationModeId: 'manual', revisionSemantics: 'revisioned',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationReady: true,
      configurationRevision: null, providerIdentity: { accountId: 'provider-backup' }, displayName: 'Backup', scopes: [],
    };
    const recordKey = { providerId: CODEX_QUALIFIED_SERVICE_ID, accountSubjectId: 'provider-backup', subjectKind: 'account' as const, quotaScope: 'account' as const };
    const snapshot: ProviderAccountUsageSnapshotV1 = {
      v: 1, recordKey, recordId: buildProviderAccountUsageRecordId(recordKey), providerId: CODEX_QUALIFIED_SERVICE_ID,
      accountSubject: { kind: 'providerSubject', id: 'provider-backup' }, observedAtMs: now, fetchedAtMs: now, staleAfterMs: 300_000,
      source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data', planLabel: null, accountLabel: null,
      meters: [{ meterId: 'weekly', label: 'Weekly', used: 20, limit: 100, unit: 'count', utilizationPct: 20, remainingPct: 80, resetsAt: null, status: 'ok', details: {} }],
    };
    const group = buildQualifiedConnectedAccountGroupV4Fixture({ groupId: 'team', activeProfileId: 'backup', memberProfileIds: ['backup'] });
    const source = { serviceId: CODEX_QUALIFIED_SERVICE_ID, profileId: 'backup', bindingKind: 'group_member' as const, groupId: 'team', groupGeneration: group.generation };
    const store = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const runtimeSnapshot = projectProviderAccountUsageSnapshotToConnectedServiceQuotaSnapshotV1({ snapshot, source });
    if (!runtimeSnapshot) throw new Error('Expected projected quota control');
    runtimeQuotaSnapshots.recordSnapshot({ ...source, snapshot: runtimeSnapshot, verifiedCredentialFingerprint: 'verified-control' });
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now, { remainingByProfileId: { backup: 55 } });
    let readState: 'accepted' | 'transport' | 'refused' = 'accepted';
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (!String(url).includes('/quotas?')) return { status: 404, data: { error: 'not_found' } };
      if (readState === 'transport') throw new Error('network unavailable');
      if (readState === 'refused') return { status: 409, data: { error: 'ownership_unproven' } };
      return { status: 200, data: { ref: profile.ref,
        sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' }, recordId: snapshot.recordId,
          providerAccountId: 'provider-backup', fetchedAt: now, staleAfterMs: snapshot.staleAfterMs },
        content: { t: 'plain', v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot, ref: profile.ref }) },
        metadata: { fetchedAt: now, staleAfterMs: snapshot.staleAfterMs, status: 'ok' } } };
    });
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain', getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
      credentials: { token: 'happy-token', encryption: null }, now: () => now,
      randomBytes: length => new Uint8Array(length),
      accountUsageStore: store, runtimeQuotaSnapshots,
      qualifiedConnectedAccountRuntime: { resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
        readQuota: readQualifiedConnectedAccountQuotaV4,
        listScheduledAccounts: async () => [profile],
        listGroupQuotaTargets: async () => [{ profile, groupGeneration: group.generation }],
        writeProviderAccountUsage: async () => ({ success: true, source: { status: 'linked' } }),
      },
    });
    try {
      const hydrate = () => coordinator.hydrateQualifiedGroupQuotaSnapshots({ group, profiles: [profile] });
      await hydrate();
      expect(store.resolveBySource(source)?.meters[0]?.utilizationPct).toBe(20);
      const probe = () => coordinator.probeGroupQuotaSnapshots({ serviceId: CODEX_QUALIFIED_SERVICE_ID, groupId: 'team', profileIds: ['backup'] });
      expect(await probe()).toMatchObject({ status: 'complete', completedProfileCount: 1 });
      await hydrate();
      readState = 'transport';
      await hydrate();
      expect(store.resolveBySource(source)?.meters[0]?.utilizationPct).toBe(20);
      expect(runtimeQuotaSnapshots.getSnapshot(source)).not.toBeNull();
      readState = 'refused';
      await expect(readQualifiedConnectedAccountQuotaV4({ token: 'happy-token', ref: profile.ref }))
        .rejects.toMatchObject({ code: 'ownership_unproven', status: 409 });
      await hydrate();
      expect(store.resolveBySource(source)).toBeNull();
      expect(runtimeQuotaSnapshots.getSnapshot(source)).toBeNull();
      expect(store.resolveRecordId(snapshot.recordId)).not.toBeNull();
      expect(await probe())
        .toMatchObject({ status: 'complete', completedProfileCount: 1 });
      expect(store.resolveBySource(source)?.meters[0]?.utilizationPct).toBe(45);
      expect(await readFile(fixture.marker, 'utf8')).toBe('backup\nbackup\n');
    } finally {
      coordinator.disposeInBandQuotaPersistence();
      get.mockRestore();
    }
  });

  it('hydrates a fresh authoritative backup row passively with zero provider work while a stale primary invokes live', async () => {
    // Correction-6 discriminator A: the backup returns a fresh authoritative V4 quota row built
    // through the Protocol projector over an empty local store, the primary row is missing and
    // invokes the provider. The backup must gain its canonical profile plus generation-qualified
    // group_member sources with ZERO backup invoke/write, only the primary emits the live
    // lifecycle edge, and the cold switch evaluation still runs without a false live edge.
    const now = 1_000_000;
    const resetAtMs = now + 600_000;
    const credentialRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
    // providerIdentity is optional: an opened authoritative V4 response already
    // validates the provider identity through sourceResolution.providerAccountId
    // (it must equal the row's activeAccountId), so the backup profile genuinely
    // omits it while the primary keeps its live provider identity.
    const buildProfile = (accountId: string, providerAccountId?: string): QualifiedConnectedAccountProfileV4 => ({
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId },
      status: 'connected',
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned',
      credentialRevision,
      configurationReady: true,
      configurationRevision: null,
      ...(providerAccountId === undefined ? {} : { providerIdentity: { accountId: providerAccountId } }),
      displayName: `${accountId}@example.com`,
      scopes: [],
    });
    const backupProfile = buildProfile('backup');
    const primaryProfile = buildProfile('primary', 'provider-primary');
    const accountUsageStore = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const backupRecordKey: ProviderAccountUsageRecordKeyV1 = {
      providerId: CODEX_QUALIFIED_SERVICE_ID,
      accountSubjectId: 'provider-backup',
      subjectKind: 'account',
      quotaScope: 'account',
    };
    const backupPauSnapshot = {
      v: 1,
      recordKey: backupRecordKey,
      recordId: buildProviderAccountUsageRecordId(backupRecordKey),
      providerId: CODEX_QUALIFIED_SERVICE_ID,
      accountSubject: { kind: 'providerSubject', id: 'provider-backup' },
      observedAtMs: now,
      fetchedAtMs: now,
      staleAfterMs: 300_000,
      source: 'providerHttp',
      confidence: 'confirmed',
      state: 'loaded_data',
      planLabel: 'Pro',
      accountLabel: 'backup@example.com',
      meters: [{
        meterId: 'weekly',
        label: 'Weekly',
        used: 100,
        limit: 100,
        unit: 'count',
        utilizationPct: 100,
        remainingPct: 0,
        resetsAt: resetAtMs,
        status: 'ok',
        details: { limitCategory: 'usage_limit' },
      }],
    } satisfies ProviderAccountUsageSnapshotV1;
    // The fresh authoritative backup row is projected through the canonical Protocol projector,
    // never a hand-rolled codec.
    const backupRow = projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({
      snapshot: backupPauSnapshot,
      ref: backupProfile.ref,
    });
    const freshBackupResponse = {
      ref: backupProfile.ref,
      sourceResolution: {
        source: { ref: backupProfile.ref, bindingKind: 'account' as const },
        recordId: backupPauSnapshot.recordId,
        providerAccountId: backupPauSnapshot.recordKey.accountSubjectId,
        fetchedAt: backupPauSnapshot.fetchedAtMs,
        staleAfterMs: backupPauSnapshot.staleAfterMs,
      },
      content: { t: 'plain' as const, v: backupRow },
      metadata: {
        fetchedAt: backupPauSnapshot.fetchedAtMs,
        staleAfterMs: backupPauSnapshot.staleAfterMs,
        status: 'ok' as const,
      },
    };
    const readQuota = vi.fn(async (input: Readonly<{ ref: QualifiedConnectedAccountProfileV4['ref'] }>) =>
      input.ref.accountId === 'backup' ? freshBackupResponse : null);
    const fixture = await createQualifiedQuotaRuntimeFixture(primaryProfile, now, {
      profiles: [primaryProfile, backupProfile],
      quotaLimitsByProfileId: { primary: [{ id: 'weekly', used: 100, remaining: 0, resetsAtMs: resetAtMs }] },
    });
    const writeProviderAccountUsage = vi.fn<QualifiedProviderAccountUsageWriter>(async () => ({ success: true }));
    const readGroup = vi.fn(async (): Promise<QualifiedConnectedAccountGroupV4> =>
      buildQualifiedConnectedAccountGroupV4Fixture({
        groupId: 'team',
        activeProfileId: 'primary',
        memberProfileIds: ['primary', 'backup'],
      }));
    const onQuotaLifecycleTransition = vi.fn<ConnectedServiceQuotaLifecycleListener>(async () => {});
    const acceptedUsage: import('./ConnectedServiceQuotasCoordinator').ConnectedServiceUsageSnapshotTransition[] = [];
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2 }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      } as unknown as QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now,
      randomBytes: (length) => new Uint8Array(length).fill(7),
      accountUsageStore,
      runtimeQuotaSnapshots,
      onQuotaLifecycleTransition,
      onAccountUsageSnapshotAccepted: (transition) => { acceptedUsage.push(transition); },
      authGroupSwitchCoordinator: { switchBeforeTurn },
      groupSwitchCheckMinIntervalMs: 0,
      groupSwitchCheckJitterMs: 0,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: vi.fn(async () => [backupProfile, primaryProfile]),
        listGroupQuotaTargets: vi.fn(async () => [
          { profile: backupProfile, groupGeneration: 1 },
          { profile: primaryProfile, groupGeneration: 1 },
        ]),
        readGroup,
        readQuota,
        writeProviderAccountUsage,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
      quotaPersistenceMinFreshnessMs: 60_000,
    });
    coordinator.registerSpawnTarget({
      pid: 61,
      sessionId: 'session-q6',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'openai-codex',
          groupId: 'team',
          activeProfileId: 'primary',
          fallbackProfileId: 'backup',
          generation: 1,
        }]),
      },
    });

    await coordinator.tickOnce();

    // The primary (missing/stale row) invoked the provider exactly once; the fresh backup row
    // never triggered a provider invocation or a server rewrite.
    await expect(readFile(fixture.marker, 'utf8')).resolves.toBe('primary\n');
    const source = { ref: primaryProfile.ref, bindingKind: 'account' };
    expect(writeProviderAccountUsage.mock.calls.map(([{ write }]) => write)).toMatchObject([
      { source, payloadMode: 'plain_json_v1', status: 'unavailable' },
      { source, payloadMode: 'plain_json_v1', status: 'ok' },
    ]);
    expect(readQuota).toHaveBeenCalledWith({ token: 'happy-token', ref: backupProfile.ref,
      requestPurpose: 'connected-accounts:quota-qualification', signal: undefined });

    // The backup gained its canonical profile plus generation-qualified group_member sources
    // from the authoritative row alone.
    expect(accountUsageStore.resolveBySource({
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      profileId: 'backup',
      bindingKind: 'group_member',
      groupId: 'team',
      groupGeneration: 1,
    })).not.toBeNull();
    expect(accountUsageStore.resolveBySource({
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      profileId: 'backup',
      bindingKind: 'profile',
    })).not.toBeNull();
    expect(accountUsageStore.listSnapshots()).toHaveLength(2);
    expect(acceptedUsage).toMatchObject([{ phase: 'observed', serviceId: CODEX_QUALIFIED_SERVICE_ID,
      profileId: 'primary', previous: null, snapshot: { accountSubject: { id: 'provider-primary' } } }]);
    expect(acceptedUsage.map(transition => transition.profileId)).toEqual(['primary']);

    // Only the primary emitted the live lifecycle edge; the passive backup hydration and the
    // later cold reconstruction produced no false live edge.
    expect(onQuotaLifecycleTransition).toHaveBeenCalledTimes(1);
    expect(onQuotaLifecycleTransition.mock.calls.map(([edge]) => edge)).toContainEqual(expect.objectContaining({
      phase: 'blocked',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      sessionIds: ['session-q6'],
      resetAtMs,
    }));

    // Both members are exhausted: passive hydration cannot grant switch authority.
    expect(switchBeforeTurn).not.toHaveBeenCalled();
  });

  it('stores a captured predecessor row with historical generation sources and zero post-replacement switch authority', async () => {
    // Correction-6 discriminator B: the pid's group selection generation is replaced while the
    // async quota/group work is in flight. The captured predecessor row may be stored with its
    // historical generation source, but it performs zero lifecycle/switch work afterwards and
    // the final switch list is re-fenced against the registry's current facts.
    const now = 1_000_000;
    const resetAtMs = now + 600_000;
    const credentialRevision = 'csr_0123456789ABCDEFGHJKMNPQRS';
    const primaryProfile: QualifiedConnectedAccountProfileV4 = {
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId: 'primary' },
      status: 'connected',
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned',
      credentialRevision,
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: 'provider-primary' },
      displayName: 'primary@example.com',
      scopes: [],
    };
    const accountUsageStore = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const fixture = await createQualifiedQuotaRuntimeFixture(primaryProfile, now, {
      quotaLimitsByProfileId: { primary: [{ id: 'weekly', used: 100, remaining: 0, resetsAtMs: resetAtMs }] },
    });
    let replaceSelectionForPid71: (() => void) | null = null;
    const writeProviderAccountUsage = vi.fn<QualifiedProviderAccountUsageWriter>(async ({ write }) => {
      // Replace session s1's selection generation while the observed quota write is in flight.
      if (QualifiedProviderAccountUsageWriteV4Schema.parse(write).status === 'ok') replaceSelectionForPid71?.();
      return { success: true };
    });
    const readGroup = vi.fn(async (): Promise<QualifiedConnectedAccountGroupV4> =>
      buildQualifiedConnectedAccountGroupV4Fixture({
        groupId: 'team',
        activeProfileId: 'primary',
        memberProfileIds: ['primary'],
      }));
    const onQuotaLifecycleTransition = vi.fn<ConnectedServiceQuotaLifecycleListener>(async () => {});
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2 }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      } as unknown as QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now,
      randomBytes: (length) => new Uint8Array(length).fill(7),
      accountUsageStore,
      runtimeQuotaSnapshots,
      onQuotaLifecycleTransition,
      authGroupSwitchCoordinator: { switchBeforeTurn },
      groupSwitchCheckMinIntervalMs: 0,
      groupSwitchCheckJitterMs: 0,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: vi.fn(async () => [primaryProfile]),
        listGroupQuotaTargets: vi.fn(async () => [
          { profile: primaryProfile, groupGeneration: 1 },
        ]),
        readGroup,
        readQuota: vi.fn(async () => null),
        writeProviderAccountUsage,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
      quotaPersistenceMinFreshnessMs: 60_000,
    });
    const registerSelection = (pid: number, sessionId: string, generation: number) => {
      coordinator.registerSpawnTarget({
        pid,
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation,
          }]),
        },
      });
    };
    registerSelection(71, 's1', 1);
    registerSelection(72, 's2', 1);
    replaceSelectionForPid71 = () => registerSelection(71, 's1', 2);

    await coordinator.tickOnce();

    // The captured predecessor quota row is stored with its historical generation source.
    expect(accountUsageStore.resolveBySource({
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      profileId: 'primary',
      bindingKind: 'group_member',
      groupId: 'team',
      groupGeneration: 1,
    })).not.toBeNull();
    await expect(readFile(fixture.marker, 'utf8')).resolves.toBe('primary\n');
    expect(writeProviderAccountUsage.mock.calls.map(([{ write }]) => write)).toMatchObject([
      { status: 'unavailable' },
      { status: 'ok' },
    ]);

    // Exactly one live lifecycle edge ran (the still-current s2 target); the replaced s1
    // predecessor acquired no lifecycle or switch authority after its selection changed.
    expect(onQuotaLifecycleTransition).toHaveBeenCalledTimes(1);
    expect(onQuotaLifecycleTransition.mock.calls.map(([edge]) => edge)).toContainEqual(expect.objectContaining({
      phase: 'blocked',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
    }));

    // Only the incumbent exists in current group truth, so neither target can dispatch a soft switch.
    expect(switchBeforeTurn).not.toHaveBeenCalled();
  });

  it('does not run any quota transport for revisioned Bitbucket when its generated peer operation set is empty', async () => {
    const now = 1_000_000;
    const service = {
      pluginId: 'happier.scm.forge.bitbucket',
      localId: 'bitbucket-account',
    } as const;
    const snapshot = {
      status: 'ready' as const,
      features: FeaturesResponseSchema.parse({
        features: {},
        capabilities: {
          connectedServices: {
            credentialDelete: { revisionGuard: true },
          },
        },
      }),
    };
    const getConnectedServiceCredentialPlain = vi.fn(
      async () => null,
    );
    const getConnectedServiceQuotaSnapshotPlain = vi.fn(
      async () => null,
    );
    const acquireConnectedServiceRefreshLease = vi.fn(
      async () => ({
        acquired: true,
        leaseUntil: now + 30_000,
        ownerId: 'owner',
        credentialRevision:
          'csr_0123456789ABCDEFGHJKMNPQRS',
      }),
    );
    const registerProviderAccountUsageSnapshotPlain = vi.fn(
      async () => undefined,
    );
    const invokeWithReceipt = vi.fn();
    const listScheduledAccounts = vi.fn(async () => []);
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode:
          vi.fn(async () => 'plain' as const),
        getConnectedServiceCredentialPlain,
        getConnectedServiceQuotaSnapshotPlain,
        acquireConnectedServiceRefreshLease,
        registerProviderAccountUsageSnapshotPlain,
      } as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: {
          type: 'legacy',
          secret: new Uint8Array(32).fill(9),
        },
      },
      now: () => now,
      randomBytes: (length) =>
        new Uint8Array(length).fill(7),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'revisioned_v2_v3',
        resolveOperationTransport: ({
          operation,
        }: Readonly<{
          operation: BuiltInLegacyConnectedAccountOperation;
        }>) =>
          resolveQualifiedConnectedAccountPeerOperationTransport({
            snapshot,
            serverContract: null,
            service,
            operation,
          }),
        establishedRuntimeOwner: { invokeWithReceipt },
        listScheduledAccounts,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          bitbucket: {
            source: 'connected',
            profileId: 'work',
          },
        },
      },
    });

    await coordinator.tickOnce();

    expect(listScheduledAccounts).not.toHaveBeenCalled();
    expect(getConnectedServiceCredentialPlain).not.toHaveBeenCalled();
    expect(getConnectedServiceQuotaSnapshotPlain).not.toHaveBeenCalled();
    expect(acquireConnectedServiceRefreshLease).not.toHaveBeenCalled();
    expect(invokeWithReceipt).not.toHaveBeenCalled();
    expect(
      registerProviderAccountUsageSnapshotPlain,
    ).not.toHaveBeenCalled();
  });

  it('does not schedule quota polling for an idle scalar binding without a qualified owner', async () => {
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null,
      },
      credentials: { token: 'happy-token', encryption: null },
      now: () => 1_000_000,
      randomBytes: (length) => new Uint8Array(length).fill(7),
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': { source: 'connected', profileId: 'work' },
        },
      },
    });

    await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
  });

  it.each(['settlement_init_unconfigured', 'settlement_init_unconfigured_e2ee', 'inventory_init_unconfigured', 'deadline_idle', 'deadline_notice', 'deadline_unknown', 'deadline_active', 'persistence_timeout', 'persistence_timeout_scheduled', 'persistence_timeout_inventory_wake', 'persistence_timeout_new_refresh', 'persistence_timeout_rotated_credential', 'persistence_timeout_account_switch', 'persistence_timeout_newer_reading', 'persistence_refused', 'persistence_refused_superseded', 'persistence_unchanged_plain', 'persistence_unchanged_e2ee', 'deadline_no_quota', 'deadline_no_quota_needs_reauth', 'deadline_no_quota_summary_conflict_winner', 'deadline_no_quota_summary_conflict_pending', 'deadline_no_quota_summary_conflict_refresh', 'deadline_no_quota_summary_conflict_refusal', 'deadline_no_quota_recovery', 'deadline_fresh', 'deadline_reset', 'deadline_reset_percentage_only', 'deadline_reset_credit_percentage', 'usage_notice_requester', 'completion_observation_plain', 'completion_observation_clockless', 'completion_observation_no_quota', 'completion_observation_e2ee', 'completion_observation_publication_failed', 'completion_observation_settlement_failed', 'settlement_init_plain', 'settlement_init_e2ee', 'settlement_init_existing', 'settlement_init_no_quota', 'settlement_init_stale', 'settlement_init_failed', 'quota_error', 'quota_error_deferred_request', 'quota_error_deferred_request_e2ee', 'quota_error_cold', 'quota_family', 'unusable_spare', 'enumerated', 'enumerated_no_expiry', 'aggregate', 'aggregate_timeout', 'aggregate_network', 'read_failure', 'not_available', 'nothing_to_reset', 'already_consumed', 'manual_selected', 'manual_next', 'manual_not_available', 'manual_missing', 'manual_codex_alias', 'manual_claude_alias', 'manual_stale_basis', 'manual_persistence_failed', 'discovery_inventory', 'discovery_inventory_e2ee', 'discovery_malformed', 'discovery_unavailable', 'discovery_no_facet', 'automatic_target_then_manual', 'automatic_without_context_then_manual', 'automatic_pending_then_manual', 'automatic_pending_then_target', 'manual_distinct', 'manual_same_selector', 'manual_aggregate_selected', 'manual_known_no_effect_error', 'manual_unknown_error', 'manual_predecessor_error', 'manual_timeout_reconciliation', 'manual_reconcile_redeemed', 'manual_reconcile_absent', 'manual_reconcile_refresh_absent', 'manual_reconcile_refresh_late_unknown', 'manual_reconcile_refresh_available', 'manual_reconcile_refresh_expired', 'manual_configured_late_acknowledgement', 'manual_configured_checked_late_acknowledgement', 'manual_configured_terminal_read_acknowledgement', 'automatic_configured_late_after_inventory', 'manual_late_acknowledgement', 'manual_lost_loopback_acknowledgement', 'manual_reset_after_quota_error', 'manual_reset_after_provider_backoff', 'quota_future', 'quota_refresh_marker', 'quota_all_unavailable', 'quota_profile_separator', 'quota_data_key', 'quota_no_provider_identity', 'quota_timeout_configured', 'quota_timeout_absent', 'quota_stale_basis', 'quota_error_network', 'quota_error_network_reset', 'quota_error_idle_network', 'quota_error_idle_network_reconnect', 'quota_error_idle_network_publish', 'quota_error_native', 'quota_error_refresh_marker', 'quota_inventory_retry'] as const)('schedules a qualified account through the plugin quota leaf and canonical V4 usage writer (%s recovery)', async (recoveryMode) => {
    const persistenceTimeout = recoveryMode.startsWith('persistence_timeout');
    const persistenceRefused = recoveryMode.startsWith('persistence_refused');
    const persistenceFailure = persistenceTimeout || persistenceRefused;
    const coldNetwork = recoveryMode.startsWith('quota_error_idle_network');
    const networkReconnect = recoveryMode === 'quota_error_idle_network_reconnect';
    let rejectIdleDiagnostic = recoveryMode === 'quota_error_idle_network_publish';
    const closedDay = Date.UTC(2026, 10, 25);
    const summaryConflict = recoveryMode.startsWith('deadline_no_quota_summary_conflict_');
    const summaryRefusal = recoveryMode === 'deadline_no_quota_summary_conflict_refusal';
    let now = (summaryConflict ? closedDay : 0) + 1_000_000;
    const service = recoveryMode === 'manual_codex_alias'
      ? { pluginId: 'happier.agent.codex', localId: 'openai-codex' }
      : recoveryMode === 'manual_claude_alias'
        ? { pluginId: 'happier.agent.claude', localId: 'claude-subscription' }
        : { pluginId: 'acme.novel.accounts', localId: 'work-cloud' };
    const serviceKey = `${service.pluginId}/${service.localId}` as ConnectedAccountServiceKey;
    const ingressServiceId = recoveryMode === 'manual_codex_alias' ? 'openai-codex'
      : recoveryMode === 'manual_claude_alias' ? 'claude-subscription' : serviceKey;
    const backgroundFreshnessCase = recoveryMode.startsWith('persistence_unchanged_');
    const pollIntervalMs = DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS;
    const unconfiguredRegistration = recoveryMode.includes('init_unconfigured');
    const inventoryRegistration = recoveryMode === 'inventory_init_unconfigured';
    const completionObservationMode = recoveryMode.startsWith('completion_observation_');
    const settlementInitialization = recoveryMode.startsWith('settlement_init_') || completionObservationMode;
    const accountMode = recoveryMode === 'settlement_init_unconfigured_e2ee' || recoveryMode === 'enumerated' || recoveryMode === 'completion_observation_e2ee' || recoveryMode === 'settlement_init_e2ee' || recoveryMode === 'discovery_inventory_e2ee' || recoveryMode === 'persistence_unchanged_e2ee' || recoveryMode === 'quota_data_key' || recoveryMode === 'quota_error_deferred_request_e2ee' ? 'e2ee' as const : 'plain' as const;
    const manual = recoveryMode.startsWith('manual_');
    const reconciliationMode = recoveryMode.startsWith('manual_reconcile_');
    const heldReconciliation = recoveryMode === 'manual_timeout_reconciliation';
    const loopbackMode = recoveryMode.endsWith('_acknowledgement');
    const automaticLateAcknowledgement = recoveryMode === 'automatic_configured_late_after_inventory';
    const terminalErrorDuringCheck = recoveryMode === 'manual_configured_terminal_read_acknowledgement';
    const lateAcknowledgementAfterCheck = recoveryMode === 'manual_configured_checked_late_acknowledgement' || terminalErrorDuringCheck;
    const configuredLateAcknowledgement = recoveryMode === 'manual_configured_late_acknowledgement' || lateAcknowledgementAfterCheck;
    const reconciliationRefresh = recoveryMode.startsWith('manual_reconcile_refresh_');
    const lateUnknownBeforeInventory = recoveryMode === 'manual_reconcile_refresh_late_unknown';
    const refreshReconcilesDebit = reconciliationRefresh || lateAcknowledgementAfterCheck;
    const incompleteDebitInventory = reconciliationRefresh || configuredLateAcknowledgement
      || ['manual_unknown_error', 'manual_predecessor_error', 'manual_distinct', 'manual_same_selector', 'manual_aggregate_selected'].includes(recoveryMode);
    const expectedProviderCreditId = recoveryMode.startsWith('enumerated') || recoveryMode === 'manual_next'
      ? 'earliest'
      : recoveryMode === 'manual_selected' || recoveryMode === 'manual_not_available' ? 'later' : manual || automaticLateAcknowledgement ? 'earliest' : undefined;
    const subscription = {
      status: 'subscribed' as const, renewal: 'off' as const,
      observedAtMs: now - 1_000, staleAfterMs: 60_000,
      currentPeriodEndAtMs: 1_800_000_000_000,
    };
    const failedSubscription = {
      status: 'unavailable' as const, renewal: 'unknown' as const,
      observedAtMs: now, staleAfterMs: 60_000,
      lastRefreshError: { observedAtMs: now, code: 'network' as const },
    };
    const expectedSubscription = accountMode === 'e2ee'
      ? { ...subscription, lastRefreshError: failedSubscription.lastRefreshError }
      : subscription;
    const happyHomeDir = await mkdtemp(join(tmpdir(), 'happier-quota-home-'));
    const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-quota-plugin-'));
    const recoveryInvocationMarker = join(pluginRoot, 'recovery-invoked');
    const recoveryConsumeMarker = join(pluginRoot, 'recovery-consume-attempts');
    const recoveryInventoryReadMarker = join(pluginRoot, 'recovery-inventory-reads');
    const quotaInvocationMarker = join(pluginRoot, 'quota-invoked');
    const automaticRefusalRelease = join(pluginRoot, 'release-automatic-refusal');
    const acknowledgementRelease = join(pluginRoot, 'release-acknowledgement');
    let profile: Extract<QualifiedConnectedAccountProfileV4, { revisionSemantics: 'revisioned' }> = {
      ref: {
        service,
        accountId: recoveryMode === 'quota_profile_separator' ? 'account:a' : 'account-a',
      },
      // Captured r202 profile: saved OAuth account, needs_reauth, retained history.
      status: recoveryMode === 'deadline_no_quota_needs_reauth' ? 'needs_reauth' : 'connected',
      authenticationModeId: unconfiguredRegistration ? 'native-import' : 'manual',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: !unconfiguredRegistration,
      configurationRevision: null,
      ...(unconfiguredRegistration ? { kind: 'oauth' as const, expiresAt: null, providerIdentity: { email: 'account@example.test' } } : recoveryMode === 'quota_no_provider_identity' ? {} : { providerIdentity: { accountId: 'provider-account-a' } }),
      displayName: 'Novel Work',
      scopes: [],
    };
    await mkdir(join(pluginRoot, '.happier-plugin'), { recursive: true });
    await writeFile(join(pluginRoot, '.happier-plugin', 'plugin.json'), JSON.stringify({
      schemaVersion: 2,
      id: profile.ref.service.pluginId,
      version: '1.0.0',
      displayName: 'Novel accounts',
      engines: { happier: '^0.3.0' },
      runtime: { apiVersion: 1 },
      entrypoints: { daemon: './daemon.mjs' },
      hostAccess: { required: [], optional: [] },
      contributes: {
        connectedAccountDescriptors: [{
          id: profile.ref.service.localId,
          title: 'Novel account',
          ...(unconfiguredRegistration ? { usageIdentity: { providerId: 'meta' } } : {}),
          recoveryCredits: recoveryMode === 'discovery_no_facet' ? undefined : { supported: true },
          authentication: {
            defaultModeId: profile.authenticationModeId!,
            modes: [{
              id: profile.authenticationModeId!,
              kind: 'manual',
              ...(unconfiguredRegistration ? { credentialOrigin: 'native_import' } : {}),
              outcomeReconciliation: 'none',
              fields: [{
                id: 'token',
                title: 'Token',
                schema: { type: 'string' },
                secret: true,
              }],
            }],
          },
        }],
      },
    }), 'utf8');
    await writeFile(join(pluginRoot, 'daemon.mjs'), `export function activate(api) {
      let consumed = false;
      let debitStarted = false;
      let consumeAttemptCount = 0;
      const consumedCreditIds = new Set();
      let inventoryReadCount = 0;
      let quotaReadCount = 0;
      let automaticRefusalPending = false;
      api.connectedAccounts.register('${service.localId}', {
        authentication: { modes: { '${profile.authenticationModeId}': { kind: 'manual', async complete() {
          return { status: 'connected', accountId: 'account-a', scopes: [] };
        } } } },
        async refresh() { return { status: 'unavailable' }; },
        async revoke() { return { status: 'remoteUnsupported' }; },
        async status() { return { status: 'connected' }; },
        recoveryCredits: {
          async read() {
            await (await import('node:fs/promises')).writeFile(${JSON.stringify(recoveryInvocationMarker)}, automaticRefusalPending ? 'read-while-refusal-pending' : 'invoked');
            ${recoveryMode === 'discovery_unavailable' ? "throw new Error('Bearer private-provider-secret inventory unavailable');" : ''}
            ${recoveryMode === 'discovery_malformed' ? `return { observedAtMs: ${now}, availableCount: 1, credits: [{ providerCreditId: 'grant-a', status: 'available' }], recoveryCreditDetails: { 'grant-a': { remainingCount: -1, appliesToProviderLimitIds: [] } } };` : ''}
            ${recoveryMode.startsWith('discovery_inventory') ? `return { observedAtMs: ${now}, availableCount: 0, credits: [
              { providerCreditId: 'grant-a', kind: 'usage_limit_reset', status: 'unknown', title: 'Saved reset', providerResetType: 'cedar_ember', expiresAtMs: ${now + 2000} },
              { providerCreditId: 'spent', kind: 'usage_limit_reset', status: 'redeemed', redeemedAtMs: ${now - 100} }
            ], recoveryCreditDetails: { 'grant-a': { remainingCount: 2, appliesToProviderLimitIds: ['five_hour', 'seven_day'], unavailableReason: 'cooldown' }, spent: { remainingCount: 0, appliesToProviderLimitIds: [], unavailableReason: 'consumed' } } };` : ''}
            ${reconciliationMode || lateAcknowledgementAfterCheck ? `await (await import('node:fs/promises')).appendFile(${JSON.stringify(recoveryInventoryReadMarker)}, 'read\\n');` : ''}
            ${recoveryMode === 'manual_reconcile_redeemed' ? `if (consumed) return { observedAtMs: ${now}, availableCount: 1, credits: [
              { providerCreditId: 'earliest', status: 'redeemed' }, { providerCreditId: 'later', status: 'available' },
            ] };` : ''}
            ${recoveryMode === 'manual_reconcile_refresh_absent' || recoveryMode === 'manual_reconcile_refresh_expired' || lateUnknownBeforeInventory ? `if (await (await import('node:fs/promises')).readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') === 'refresh') {
              return { observedAtMs: ${now + (recoveryMode === 'manual_reconcile_refresh_expired' ? 1_500 : 500)}, availableCount: 1,
                credits: [
                  { providerCreditId: 'later', status: 'available', expiresAtMs: ${now + 2000} },
                  ${lateUnknownBeforeInventory ? "{ providerCreditId: 'earliest', status: 'redeemed' }," : ''}
                ] };
            }` : ''}
            ${terminalErrorDuringCheck ? `if (debitStarted) {
              const fs = await import('node:fs/promises');
              const startedWhileOutstanding = await fs.readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') === 'refresh';
              if (startedWhileOutstanding) {
                if (await fs.readFile(${JSON.stringify(quotaInvocationMarker)}, 'utf8').catch(() => '') !== 'read-released') {
                  await fs.writeFile(${JSON.stringify(quotaInvocationMarker)}, 'read-pending');
                  while (await fs.readFile(${JSON.stringify(quotaInvocationMarker)}, 'utf8') !== 'read-released') {
                    await new Promise(resolve => setTimeout(resolve, 10));
                  }
                }
                return { observedAtMs: ${now + 500}, availableCount: 2, credits: [
                  { providerCreditId: 'earliest', status: 'available', expiresAtMs: ${now + 1000} },
                  { providerCreditId: 'later', status: 'available', expiresAtMs: ${now + 2000} },
                ] };
              }
            }` : ''}
            ${automaticLateAcknowledgement ? `if (consumed) return { observedAtMs: ${now}, availableCount: 0, credits: [] };` : ''}
            ${recoveryMode === 'manual_reconcile_absent' ? `if (consumed) return { observedAtMs: ${now}, availableCount: 0, credits: [] };` : ''}
            ${incompleteDebitInventory ? `if (debitStarted${refreshReconcilesDebit ? ` && await (await import('node:fs/promises')).readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') !== 'refresh'` : ''}) {
              return { observedAtMs: ${now}, availableCount: 2,
                credits: [{ providerCreditId: 'later', status: 'available', expiresAtMs: ${now + 2000} }] };
            }` : ''}
            ${recoveryMode === 'read_failure' ? "throw new Error('inventory unavailable');" : ''}
            return { observedAtMs: ${now} + ++inventoryReadCount, availableCount: 3, credits: ${recoveryMode === 'enumerated_no_expiry' ? "[{ providerCreditId: 'earliest', status: 'available', expiresAtMs: null }]" : recoveryMode === 'enumerated' || manual || automaticLateAcknowledgement ? `[
              { providerCreditId: 'expired', status: 'available', expiresAtMs: ${now - 1} },
              { providerCreditId: 'later', status: 'available', expiresAtMs: ${now + 2000} },
              { providerCreditId: 'earliest', status: 'available', expiresAtMs: ${now + 1000} }
            ]${recoveryMode === 'manual_selected' || recoveryMode === 'manual_next' ? `.filter((credit) => credit.providerCreditId !== '${expectedProviderCreditId}' || !consumed)` : ''}` : '[]'} };
          },
          async consume(request, context, options) {
            ${(recoveryMode === 'manual_distinct' || lateAcknowledgementAfterCheck) ? "if (!['earliest', 'later'].includes(request.providerCreditId)) throw new Error('wrong credit');" : `if (request.providerCreditId !== ${JSON.stringify(expectedProviderCreditId) ?? 'undefined'}) throw new Error('wrong credit');`}
            if (consumedCreditIds.has(request.providerCreditId)) throw new Error('duplicate consumption');
            ${lateAcknowledgementAfterCheck ? `if (request.providerCreditId === 'later') {
              await (await import('node:fs/promises')).appendFile(${JSON.stringify(recoveryConsumeMarker)}, 'debit-b\\n');
              consumedCreditIds.add(request.providerCreditId);
              return { status: 'consumed' };
            }` : ''}
            debitStarted = true;
            ${recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset' ? `await (await import('node:fs/promises')).writeFile(${JSON.stringify(recoveryConsumeMarker)}, String(++consumeAttemptCount));` : ''}
            ${reconciliationMode || loopbackMode || automaticLateAcknowledgement || heldReconciliation ? `await (await import('node:fs/promises')).appendFile(${JSON.stringify(recoveryConsumeMarker)}, 'debit\\n');` : ''}
            ${recoveryMode === 'manual_known_no_effect_error' ? "if (++consumeAttemptCount === 1) throw Object.assign(new Error('No debit attempted'), { providerCode: 'limit_time_unknown', recoveryCreditConsumeOutcomeUnknown: false });" : ''}
            ${recoveryMode.startsWith('automatic_pending_') ? `if (request.providerLimitIds?.length === 0) {
              automaticRefusalPending = true;
              const fs = await import('node:fs/promises');
              await fs.writeFile(${JSON.stringify(recoveryInvocationMarker)}, 'refusal-pending');
              while (!options.signal.aborted) {
                if (await fs.readFile(${JSON.stringify(automaticRefusalRelease)}, 'utf8').catch(() => '') === 'release') break;
                await new Promise((resolve) => setTimeout(resolve, 10));
              }
              options.signal.throwIfAborted();
              return { status: 'nothing_to_reset' };
            }` : ''}
            ${recoveryMode.startsWith('automatic_') ? "if (request.providerLimitIds !== undefined && request.providerLimitIds.length === 0) return { status: 'nothing_to_reset' };" : ''}
            ${recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset' || recoveryMode === 'manual_not_available' || recoveryMode === 'manual_reconcile_refresh_available' || recoveryMode === 'manual_reconcile_refresh_expired' || lateAcknowledgementAfterCheck || automaticLateAcknowledgement ? '' : `consumed = true;
            consumedCreditIds.add(request.providerCreditId);`}
            ${loopbackMode || automaticLateAcknowledgement || heldReconciliation ? `const fs = await import('node:fs/promises');
            while (await fs.readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') !== 'release') {
              await new Promise(resolve => setTimeout(resolve, 10));
            }` : ''}
            ${terminalErrorDuringCheck ? `throw Object.assign(new Error('Original provider request ended without an acknowledgement'), { recoveryCreditConsumeOutcomeUnknown: true });` : ''}
            ${lateAcknowledgementAfterCheck || automaticLateAcknowledgement ? `consumed = true; consumedCreditIds.add(request.providerCreditId);` : ''}
            ${automaticLateAcknowledgement ? `await fs.writeFile(${JSON.stringify(recoveryConsumeMarker)}, 'debit\\nacknowledged');` : ''}
            ${recoveryMode === 'manual_unknown_error' || reconciliationMode ? "throw Object.assign(new Error('Response lost after debit'), { recoveryCreditConsumeOutcomeUnknown: true });" : recoveryMode === 'manual_predecessor_error' ? "throw new Error('Response lost after debit');" : ''}
            ${['manual_distinct', 'manual_same_selector', 'manual_aggregate_selected'].includes(recoveryMode) ? "if (request.providerCreditId === 'earliest') await new Promise((resolve, reject) => { options.signal.addEventListener('abort', () => reject(new Error('Provider debit acknowledgement unknown')), { once: true }); });" : ''}
            ${recoveryMode === 'aggregate_network' ? "throw new Error('response lost after debit');" : ''}
            ${recoveryMode === 'aggregate_timeout' ? "await new Promise((resolve, reject) => { options.signal.addEventListener('abort', () => reject(new Error('provider result unknown')), { once: true }); });" : ''}
            ${recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset' || recoveryMode === 'already_consumed' || recoveryMode === 'manual_not_available' ? `return { status: '${recoveryMode === 'manual_not_available' ? 'not_available' : recoveryMode}' };` : ''}
            return { status: 'consumed' };
          }
        },
        ${recoveryMode === 'settlement_init_no_quota' || recoveryMode === 'completion_observation_no_quota' || (recoveryMode.startsWith('deadline_no_quota') && recoveryMode !== 'deadline_no_quota_needs_reauth' && !summaryRefusal) ? '' : `async quota(context, options) {
          ${inventoryRegistration ? `await (await import('node:fs/promises')).writeFile(${JSON.stringify(quotaInvocationMarker)}, 'invoked');` : ''}
          ${settlementInitialization ? `await (await import('node:fs/promises')).writeFile(${JSON.stringify(quotaInvocationMarker)}, 'invoked');
          throw new Error('Connection settlement must not invoke provider quota');` : ''}
          const token = await context.credentials.get('token');
          if (token !== 'novel-token') throw new Error('quota credential unavailable');
          ${persistenceFailure ? `await (await import('node:fs/promises')).appendFile(${JSON.stringify(quotaInvocationMarker)}, 'invoked\\n');` : ''}
          ${recoveryMode.startsWith('quota_timeout_') || recoveryMode === 'quota_stale_basis' ? `const fs = await import('node:fs/promises');
          await fs.writeFile(${JSON.stringify(quotaInvocationMarker)}, 'invoked');
          while ((${recoveryMode === 'quota_timeout_configured'} || !options?.signal?.aborted) && await fs.readFile(${JSON.stringify(automaticRefusalRelease)}, 'utf8').catch(() => '') !== 'release') {
            await new Promise(resolve => setTimeout(resolve, 5));
          }
          options?.signal?.throwIfAborted();` : ''}
          ${heldReconciliation ? `if (debitStarted) {
            const fs = await import('node:fs/promises');
            await fs.writeFile(${JSON.stringify(quotaInvocationMarker)}, 'reconciling');
            while (!options.signal.aborted && await fs.readFile(${JSON.stringify(automaticRefusalRelease)}, 'utf8').catch(() => '') !== 'release') {
              await new Promise(resolve => setTimeout(resolve, 5));
            }
            options.signal.throwIfAborted();
          }` : ''}
          ${recoveryMode === 'quota_error_native' ? "throw Object.assign(new Error('private native failure'), { quotaFetchErrorCode: 'network', providerCode: '-32082' });" : ''}
          ${networkReconnect ? `if (await (await import('node:fs/promises')).readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') !== 'ready') {
            throw Object.assign(new Error('Provider unavailable'), { quotaFetchErrorCode: 'network' });
          }` : coldNetwork || recoveryMode === 'quota_error_network' || recoveryMode === 'quota_error_network_reset'
            ? "throw Object.assign(new Error('Provider unavailable'), { quotaFetchErrorCode: 'network' });" : ''}
          ${recoveryMode.startsWith('quota_error_deferred_request') ? `await (await import('node:fs/promises')).appendFile(${JSON.stringify(quotaInvocationMarker)}, 'invoked\\n');` : ''}
          ${!networkReconnect && recoveryMode.startsWith('quota_error') ? "throw Object.assign(new Error('Bearer private-token must not be published'), { status: 429, retryAfterMs: 120000, quotaFetchErrorCode: 'provider_backoff' });" : ''}
          ${recoveryMode === 'manual_reset_after_quota_error' ? "if (!consumed) throw Object.assign(new Error('Provider temporarily unavailable'), { quotaFetchErrorCode: 'network' });" : ''}
          ${recoveryMode === 'manual_reset_after_provider_backoff' ? "if (!consumed) throw Object.assign(new Error('Provider retry required'), { status: 429, retryAfterMs: 120000, quotaFetchErrorCode: 'provider_backoff' });" : ''}
          ${backgroundFreshnessCase ? "if (++quotaReadCount >= 7) throw Object.assign(new Error('Provider read failed'), { quotaFetchErrorCode: 'network' });" : ''}
          return {
            ${recoveryMode === 'discovery_no_facet' || recoveryMode === 'discovery_unavailable' ? "recoveryCredits: { availableCount: 99, credits: [] }, recoveryCreditDetails: { injected: { remainingCount: 99, appliesToProviderLimitIds: [] } }," : ''}
            observedAtMs: ${inventoryRegistration || persistenceFailure ? 0 : recoveryMode === 'usage_notice_requester' ? '++quotaReadCount === 1 ? 500000 : 600000' : backgroundFreshnessCase ? `${now} + (quotaReadCount - 1) * ${pollIntervalMs}` : refreshReconcilesDebit ? `${now} + (await (await import('node:fs/promises')).readFile(${JSON.stringify(acknowledgementRelease)}, 'utf8').catch(() => '') === 'refresh' ? ${recoveryMode === 'manual_reconcile_refresh_expired' ? 1_500 : 500} : 0)` : summaryRefusal ? closedDay + 86_400_000 + 60_000 : now},
            ${accountMode === 'e2ee' ? `subscription: ${JSON.stringify(failedSubscription)},` : ''}
            limits: [{
              ${recoveryMode === 'quota_all_unavailable' ? "status: 'unavailable'," : ''}
              id: ${JSON.stringify(recoveryMode === 'quota_family' ? 'codex_spark:primary' : 'monthly')},
              ${recoveryMode === 'quota_family' ? "providerLimitId: 'codex_spark'," : ''}
              ${backgroundFreshnessCase ? 'limit: 100,' : ''}
              used: ${backgroundFreshnessCase ? 'quotaReadCount >= 6 ? 30 : 25' : recoveryMode === 'usage_notice_requester' ? 'quotaReadCount === 1 ? 40 : 70' : 'consumed ? 0 : 25'},
              remaining: ${backgroundFreshnessCase ? 'quotaReadCount >= 6 ? 70 : 75' : recoveryMode === 'usage_notice_requester' ? 'quotaReadCount === 1 ? 60 : 30' : 'consumed ? 100 : 75'},
              resetsAtMs: ${recoveryMode === 'usage_notice_requester' ? '1000000, windowDurationMs: 1000000'
                : backgroundFreshnessCase ? `${now + 3_600_000}, windowDurationMs: 4_000_000`
                  : ['deadline_idle', 'deadline_notice', 'deadline_unknown', 'deadline_active'].includes(recoveryMode) ? now + 3_600_000 : now + 60_000}
            }]
          };
        },`}
        async materialize() { return { kind: 'environment', env: {} }; }
      });
    }`, 'utf8');
    const distribution =
      await createLocalPathPluginDistributionIdentity(pluginRoot);
    await writeCommittedLocalPathPluginFixture({
      happyHomeDir,
      pluginId: profile.ref.service.pluginId,
      sourceRootPath: pluginRoot,
      plugin: {
        source: {
          kind: 'path',
          locator: pluginRoot,
          trustPolicy: 'local_trusted',
          installPolicy: 'link',
          resolvedPath: pluginRoot,
          manifestPath: join(
            pluginRoot,
            '.happier-plugin',
            'plugin.json',
          ),
        },
        compatibility: { status: 'unknown', diagnostics: [] },
        install: {
          mode: 'link',
          manifestVersion: '1.0.0',
          installedPath: null,
          trust: createPluginTrustRecord({
            pluginId: profile.ref.service.pluginId,
            distribution,
            approvedAtMs: 1,
          }),
        },
        state: { enabled: true },
      },
    });
    const fixtureContributes = createResolvedContributionRegistry(
      recoveryMode === 'manual_codex_alias' || recoveryMode === 'manual_claude_alias'
        // Project the isolated first-party fixture through the real normalizer;
        // external authoring cannot redeclare a bundled plugin identity.
        ? projectLoadedPluginContributes({ loadResult: await loadInstalledPlugins({ happyHomeDir }), provenance: 'first_party' })
        : await resolvePluginContributes({ happyHomeDir }),
    );
    const fixtureGenerationAuthority = await readCurrentCommittedPluginGenerations(
      resolvePluginStorePaths({ happyHomeDir }),
    );
    if (!fixtureGenerationAuthority) throw new Error('Expected the committed fixture generation');
    const runtimeRegistry =
      await resolveExecutablePluginRuntimeRegistry({
        happyHomeDir,
        // This fixture exercises one installed plugin through the real projection and
        // activation owners using its persisted generation authority.
        contributes: fixtureContributes,
        generationAuthority: fixtureGenerationAuthority,
        accountStorageDependencies: createQuotaFixtureAccountStorageDependencies(),
      });
    const credentials: StoredCredentials = {
      token: recoveryMode === 'usage_notice_requester'
        ? `header.${Buffer.from(JSON.stringify({ sub: 'bob' })).toString('base64url')}.signature` : 'happy-token',
      encryption: recoveryMode === 'usage_notice_requester' || recoveryMode === 'persistence_unchanged_plain' || persistenceFailure ? null : recoveryMode === 'quota_data_key' ? {
        type: 'dataKey', publicKey: tweetnacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(7)).publicKey, machineKey: new Uint8Array(32).fill(7),
      } : {
        type: 'legacy',
        secret: new Uint8Array(32).fill(9),
      },
    };
    const material = resolveCliAccountScopedCryptoMaterial(credentials);
    // An Account that Home hasn't moved to the current write rule writes without its derived content root.
    const admittedWriteMaterial = accountMode === 'e2ee' && credentials.encryption?.type === 'legacy'
      ? { type: 'legacy' as const, secret: credentials.encryption.secret } : undefined;
    const credentialInput = {
      kind: 'credential' as const,
      payload: { v: 1, values: { token: 'novel-token' } },
      randomBytes: (length: number) => new Uint8Array(length),
    };
    let credentialContent: ReturnType<typeof sealQualifiedConnectedAccountContentEnvelope>;
    if (accountMode === 'plain') {
      credentialContent = sealQualifiedConnectedAccountContentEnvelope({ ...credentialInput, accountMode });
    } else {
      if (!material) throw new Error('Expected E2EE quota fixture material');
      credentialContent = sealQualifiedConnectedAccountContentEnvelope({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        ...credentialInput, accountMode, material,
      });
    }
    const readCredential = vi.fn(async () => ({
      ref: profile.ref,
      authenticationModeId: profile.authenticationModeId,
      revisionSemantics: 'revisioned' as const,
      credentialRevision: recoveryMode === 'settlement_init_stale'
        ? 'csr_1123456789ABCDEFGHJKMNPQRS' : profile.credentialRevision,
      configurationRevision: profile.configurationRevision,
      content: credentialContent,
      metadata: settlementInitialization
        ? { scopes: [], displayName: profile.displayName, providerIdentity: profile.providerIdentity }
        : { scopes: [] },
    }));
    let runtimeCurrent = true;
    const establishedRuntimeOwner =
      createQualifiedConnectedAccountEstablishedRuntimeOwner({
        reloadController: {
          async acquireRuntimeRegistry() {
            return {
              registry: runtimeRegistry,
              source: 'active' as const,
              durableRevision: runtimeRegistry.durableRevision ?? -1,
              release: async () => undefined,
            };
          },
          isRuntimeRegistryCurrent(candidate) {
            return runtimeCurrent && candidate === runtimeRegistry;
          },
        },
        credentials,
        getAccountEncryptionMode: vi.fn(async () => accountMode),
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
    const listScheduledAccounts = vi.fn(async (): Promise<readonly QualifiedConnectedAccountProfileV4[]> => {
      if (recoveryMode === 'quota_inventory_retry' && listScheduledAccounts.mock.calls.length === 1) {
        throw new Error('Account inventory transport unavailable');
      }
      return [profile];
    });
    const recordKey: ProviderAccountUsageRecordKeyV1 = {
      providerId: unconfiguredRegistration ? 'meta' : serviceKey, accountSubjectId: unconfiguredRegistration ? buildQualifiedConnectedAccountLocalSubjectId(profile.ref) : 'provider-account-a',
      subjectKind: unconfiguredRegistration ? 'unknown' : 'account', quotaScope: 'account',
    };
    const previous: ProviderAccountUsageSnapshotV1 = {
      v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
      providerId: recordKey.providerId,
      accountSubject: unconfiguredRegistration
        ? { kind: 'provisionalLocalSubject', id: recordKey.accountSubjectId, mergeKey: recordKey.accountSubjectId }
        : { kind: 'providerSubject', id: recordKey.accountSubjectId },
      observedAtMs: now - 70_000, fetchedAtMs: now - 70_000, staleAfterMs: 60_000,
      source: 'providerHttp', confidence: 'confirmed', state: 'loaded_empty', meters: [], subscription,
    };
    if (recoveryMode === 'deadline_fresh' || recoveryMode.startsWith('deadline_reset')) {
      previous.observedAtMs = now;
      previous.fetchedAtMs = now;
      previous.staleAfterMs = 300_000;
      if (recoveryMode.startsWith('deadline_reset')) {
        previous.state = 'loaded_data';
        const credit = recoveryMode === 'deadline_reset_credit_percentage';
        previous.meters = [{ meterId: 'monthly', label: 'Monthly',
          ...(recoveryMode === 'deadline_reset_percentage_only'
            ? { used: null, limit: null, remaining: null }
            : credit ? { used: 100, limit: 100, ...creditAtSpendLimit } : { used: 100, limit: 100, remaining: 0 }),
          utilizationPct: 100, unit: credit ? 'credits' : 'requests', resetsAt: now + 2_000, status: 'ok', details: {} }];
        if (credit) expect(readConnectedServiceQuotaMeterExhaustion(previous.meters[0]!)).toBe(true);
      }
    }
    if (recoveryMode === 'quota_future') {
      previous.observedAtMs = now + 1_000;
      previous.fetchedAtMs = now + 1_000;
      previous.staleAfterMs = 300_000;
    }
    if (recoveryMode === 'quota_refresh_marker' || recoveryMode === 'quota_error_refresh_marker') {
      previous.observedAtMs = now - 1_000;
      previous.fetchedAtMs = now - 1_000;
      previous.staleAfterMs = 300_000;
    }
    if (recoveryMode === 'quota_error' || recoveryMode === 'deadline_no_quota' || recoveryMode === 'deadline_idle') {
      previous.state = 'loaded_data';
      previous.meters = [{ meterId: 'monthly', label: 'Monthly', used: 25, limit: 100, remaining: 75,
        utilizationPct: 25, unit: 'requests', resetsAt: now + 60_000, status: 'ok', details: {} }];
    }
    if (recoveryMode === 'quota_error_network_reset') {
      previous.state = 'loaded_data';
      previous.meters = [{ meterId: 'monthly', label: 'Monthly', used: 100, limit: 100, remaining: 0,
        utilizationPct: 100, unit: 'requests', resetsAt: now + 120_000, status: 'ok', details: {} }];
    }
    const previousSealed = material ? sealProviderAccountUsageSnapshot({ writePolicy: predecessorUsageWritePolicy,
      material,
      snapshot: previous,
      randomBytes: (length) => new Uint8Array(length).fill(3),
    }) : null;
    let committedSourceWrite: QualifiedProviderAccountUsageWriteArgs['write'] | null = null;
    // An explicit Refresh still publishes a typed failure for a retained reading.
    let persistenceRefreshRequestedAt = now;
    let manualRefreshRequested = recoveryMode === 'quota_error'
      || recoveryMode.startsWith('quota_error_deferred_request')
      || recoveryMode === 'quota_error_native'
      || recoveryMode === 'manual_reset_after_quota_error';
    const readQuota = vi.fn(async ({ ref } = { ref: profile.ref }) => {
      if (recoveryMode === 'deadline_no_quota_recovery') {
        if (readQuota.mock.calls.length === 1) throw new Error('Quota source transport unavailable');
        return null;
      }
      const committed = inventoryRegistration || recoveryMode.startsWith('persistence_unchanged_')
        || recoveryMode.startsWith('quota_error_deferred_request') || coldNetwork ? committedSourceWrite : null;
      let snapshot = committed?.snapshot ?? previous;
      if (committed?.sealedPayload) {
        if (!material) throw new Error('Expected fixture opening material');
        const opened = openSealedProviderAccountUsageSnapshot({ material, sealed: committed.sealedPayload });
        if (!opened) throw new Error('Expected readable fixture snapshot');
        snapshot = opened;
      }
      const sealed = committed?.sealedPayload ?? previousSealed;
      return inventoryRegistration && !committed || recoveryMode === 'quota_error_cold' || coldNetwork && !committed || settlementInitialization && recoveryMode !== 'settlement_init_existing' ? null : ({
      ref,
      sourceResolution: {
        source: { ref, bindingKind: 'account' as const },
        recordId: snapshot.recordId, providerAccountId: recordKey.accountSubjectId,
        fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs,
      },
      content: accountMode === 'e2ee' ? {
        t: 'encrypted' as const,
        c: sealed!.ciphertext,
        subscription: sealed!.subscription,
      } : {
        t: 'plain' as const,
        v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({
          snapshot, ref,
        }),
      },
      metadata: { fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs, status: (coldNetwork ? committed?.status : null) ?? 'ok' as const,
        ...(persistenceFailure && recoveryMode !== 'persistence_timeout_scheduled'
          ? { refreshRequestedAt: persistenceRefreshRequestedAt }
          : manualRefreshRequested || recoveryMode === 'quota_refresh_marker' || recoveryMode === 'quota_error_refresh_marker' ? { refreshRequestedAt: now } : {}),
      },
    });
    });
    const writeProviderAccountUsage = vi.fn(async (params: Readonly<{ token: string; write: unknown }>) => {
      if (persistenceFailure && writeProviderAccountUsage.mock.calls.length === 1) {
        if (recoveryMode === 'persistence_refused') throw Object.assign(new Error('Home refused the write'), { response: { status: 403 } });
        if (recoveryMode === 'persistence_refused_superseded') {
          throw Object.assign(new Error('Home rejected the superseded reading'), { response: { status: 409, data: {
            error: CONNECTED_SERVICE_ERROR_CODES.credentialMutationSuperseded,
            reason: 'credential_revision_mismatch',
          } } });
        }
        if (recoveryMode === 'persistence_timeout_inventory_wake') coordinator.invalidateInventory({ services: [service] });
        now += 35_000;
        throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
      }
      const write = QualifiedProviderAccountUsageWriteV4Schema.parse(params.write);
      if (rejectIdleDiagnostic && write.status === 'error') {
        rejectIdleDiagnostic = false;
        throw Object.assign(new Error('Usage Home temporarily unavailable'), { response: { status: 503 } });
      }
      committedSourceWrite = write;
      return { success: true as const };
    });
    // The writer port takes the wire value as `unknown`; read recorded writes through the same schema.
    const usageWrites = () => writeProviderAccountUsage.mock.calls.map(([params]) => QualifiedProviderAccountUsageWriteV4Schema.parse(params.write));
    const activeGroup = QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId: 'group-1' },
      incarnation: 'active-group-lifetime', displayName: 'Active group', activeConnectedAccountId: profile.ref.accountId,
      generation: 4, runtimeStateRevision: 0, policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      state: {}, members: [{ v: 1, connectedAccountId: profile.ref.accountId, priority: 0, enabled: true,
        state: {}, createdAt: now, updatedAt: now }], createdAt: now, updatedAt: now });
    // Production shares the admitted registry between group targeting and quota acquisition.
    const reconcileActivePool = recoveryMode === 'manual_reconcile_absent';
    const groupTargetController = recoveryMode === 'deadline_active' || reconcileActivePool ? createPluginReloadController({
      happyHomeDir, resolveRuntimeRegistry: async () => runtimeRegistry,
    }) : null;
    const groupTargets = groupTargetController ? createDaemonConnectedAccountPurposeBindingRuntime({
      establishedRuntimeOwner, reloadController: groupTargetController, resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      // The canonical group-target owner consumes its HTTP response ports; no
      // group-membership or runtime target decision is mocked.
      qualifiedApi: { listAccountsForServices: async services => ({ services, accounts: [profile] }),
        listAccounts: async () => ({ service, accounts: [profile] }),
        listGroups: async () => ({ groups: [activeGroup] }), readGroup: async () => activeGroup },
    }) : null;
    let quotaPollingAdmitted = !inventoryRegistration;
    let observeOriginalEnd: () => void = () => {};
    const originalProviderEnded = new Promise<void>(resolve => { observeOriginalEnd = resolve; });
    let lateDisposition: ((status: never) => void) | undefined;
    const refreshGroups = new Set<string>();
    const firstGroupRead = createDeferred<void>();
    const heldGroupRead = createDeferred<void>();
    let holdRecoveryGroupRead = false;
    const observeRuntimeInvocation: typeof establishedRuntimeOwner.invokeWithReceipt = input => {
      if (input.operation.kind === 'recoveryCredits.consume') lateDisposition = input.operation.onLateResult;
      const actual = establishedRuntimeOwner.invokeWithReceipt(input);
      // Observe the real provider invocation rather than the coordinator wait which can end earlier.
      if (input.operation.kind === 'recoveryCredits.consume') void actual.then(observeOriginalEnd, observeOriginalEnd);
      return actual;
    };
    const qualifiedConnectedAccountRuntime = {
      resolvePeerClass: () => 'advertised_v4' as const,
      establishedRuntimeOwner: terminalErrorDuringCheck || heldReconciliation || reconcileActivePool || lateUnknownBeforeInventory
        ? { ...establishedRuntimeOwner, invokeWithReceipt: observeRuntimeInvocation } : establishedRuntimeOwner,
      listScheduledAccounts,
      ...(inventoryRegistration || summaryRefusal ? { resolveOperationTransport: (input: { operation: string }) => {
        if (input.operation === 'quota_poll' && (!quotaPollingAdmitted || summaryRefusal)) throw new Error('Provider acquisition is not admitted');
        return { kind: 'v4' as const };
      } } : {}),
      listAccounts: async () => [profile],
      listGroupQuotaTargets: groupTargets?.listGroupQuotaTargets ?? (async ({ groupId }: { groupId: string }) => {
        if (holdRecoveryGroupRead) {
          refreshGroups.add(groupId);
          if (groupId === 'team') {
            firstGroupRead.resolve();
            await heldGroupRead.promise;
          }
        }
        return [
          { profile, groupGeneration: 4 },
          ...(recoveryMode === 'unusable_spare' ? [{ profile: {
            ...profile, ref: { ...profile.ref, accountId: 'dead' }, status: 'needs_reauth' as const,
          }, groupGeneration: 4 }] : []),
        ];
      }),
      readQuota,
      writeProviderAccountUsage,
      ...(unconfiguredRegistration ? { resolveUsageIdentity: async () => ({ providerId: 'meta' }) } : {}),
    } as unknown as QualifiedConnectedAccountQuotaRuntime;
    const accountUsageStore = createProviderAccountUsageStore();
    const api = {
      getAccountEncryptionMode: vi.fn(async () => accountMode),
    };
    const notifications: unknown[] = [];
    const pushDeliveries: Record<string, unknown>[] = [];
    const previousAccountSnapshot = getActiveAccountSettingsSnapshot();
    const notificationSettings = accountSettingsParse({ attentionDeliveryPolicyV1: { v: 1, channels: { expo_push: { enabled: true } } } });
    // Dispatch consumes the published Account catalog, not legacy Settings channels.
    setActiveAccountSettingsSnapshot({
      source: 'network', settings: notificationSettings, settingsVersion: 1,
      loadedAtMs: now, settingsSecretsReadKeys: [],
      notificationChannelCatalog: {
        status: 'ready', revision: 0, diagnostics: [],
        channels: [ExpoPushNotificationChannelRecordV1Schema.parse({
          v: 1, id: 'builtin:expo_push', kind: 'expo_push', topics: {},
        })],
      },
    });
    const quotaDiagnostics: unknown[] = [];
    const acceptedSnapshots: ProviderAccountUsageSnapshotV1[] = [];
    const createCoordinator = (usageStore = accountUsageStore) => createQuotaCoordinatorFixture({
      api: api as unknown as QuotaApi,
      credentials,
      now: () => now,
      randomBytes: (length) => new Uint8Array(length).fill(7),
      accountUsageStore: usageStore,
      qualifiedConnectedAccountRuntime,
      onAccountUsageSnapshotAccepted: async event => { acceptedSnapshots.push(event.snapshot); },
      recordDiagnostic: (event) => { quotaDiagnostics.push(event); },
      quotaPersistenceMinFreshnessMs: 60_000,
      fetchTimeoutMs: recoveryMode === 'quota_timeout_configured' || configuredLateAcknowledgement || automaticLateAcknowledgement || heldReconciliation ? 1_000
        : recoveryMode === 'quota_timeout_absent' || loopbackMode ? undefined : 5_000,
      onAutomaticQuotaResetConsumed: async (event) => {
        notifications.push(event);
        await dispatchConnectedServiceAutomaticQuotaResetNotificationAsync({
          settings: notificationSettings, event, dedupeWindowMs: 0,
          expoPushSender: { sendToAllDevicesAsync: async (_title, _body, data) => { if (data) pushDeliveries.push(data); return true; } },
        });
        // A pending delivery boundary must not hold quota refresh or the result.
        if (recoveryMode === 'enumerated') await new Promise<void>(() => {});
        if (recoveryMode === 'aggregate') throw new Error('Notification delivery failed');
      },
    });
    const coordinator = createCoordinator();

    try {
      if (!summaryConflict && !['usage_notice_requester', 'deadline_no_quota', 'deadline_no_quota_needs_reauth'].includes(recoveryMode)) {
        // These cases control quota and usage I/O independently. Their V4 summary
        // coverage is settled unless a case supplies its own repair fixture.
        const get = vi.spyOn(axios, 'get').mockImplementation(async url => {
          const { pathname } = new URL(String(url));
          // Sealing the settled credential asks Home for the Account's write rule.
          if (settlementInitialization && accountMode === 'e2ee' && pathname === '/v1/account/encryption/currentness') {
            return createAccountEncryptionCurrentnessRequestFixture(credentials)();
          }
          if (pathname !== '/v4/connect/qualified/provider-account-usage/day-summaries') {
            throw new Error('Unexpected quota recovery fixture read');
          }
          return { status: 200, data: { summaries: [], missingDays: [] } };
        });
        onTestFinished(() => get.mockRestore());
      }
      // A running pool Session on this Machine is the only background-polling demand (ruling 2026-11-04 (5)).
      const registerRunningPoolSession = (target: Pick<typeof coordinator, 'registerSpawnTarget'>) => target.registerSpawnTarget({
        pid: 123, sessionId: 'active-group',
        connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
          [serviceKey]: { source: 'connected', selection: 'group', groupId: 'group-1' },
        } }, connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group', serviceId: serviceKey, groupId: 'group-1', activeProfileId: profile.ref.accountId,
          fallbackProfileId: profile.ref.accountId, generation: 4,
        }]) } });
      if (recoveryMode === 'deadline_active' || recoveryMode === 'deadline_fresh'
        || recoveryMode.startsWith('persistence_unchanged_') || reconcileActivePool) registerRunningPoolSession(coordinator);
      if (recoveryMode === 'usage_notice_requester') {
        const { startDaemonConnectedServiceRuntime } = await import('../../startup/startDaemonRuntimeBootstrap');
        const { createRequesterSessionControlRuntimeFixture } = await import('../../testkit/requesterSessionControlRuntimeFixture');
        // The installed plugin, credential admission, accepted-snapshot lifecycle,
        // dispatcher and Artifact writer are real. Only Account HTTP and push
        // delivery are boundaries; active Alice must not become Bob's authority.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(500_000);
        resetServerFeaturesClientForTests();
        let current = true;
        const writes: Array<{ url: string; token: unknown; data: Record<string, unknown> }> = [];
        const pushes: string[] = [];
        const noticeFailures: string[] = [];
        const catalogContent = sealNotificationChannelCatalogContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain' }), mode: 'plain', material: null,
          record: { v: 1, channels: [ExpoPushNotificationChannelRecordV1Schema.parse({ v: 1,
            id: 'bob-push', kind: 'expo_push', topics: { connectedServiceUsage: true } })] } });
        const get = vi.spyOn(axios, 'get').mockImplementation(async (url: string, config) => {
          const { pathname: path, searchParams } = new URL(url);
          if (path.endsWith('/profile')) return { status: 200, data: { id: 'bob' } };
          if (path.endsWith('/currentness')) return { status: 200, data: { mode: 'plain', version: 1,
            signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
          if (path.endsWith('/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
          if (path === '/v2/account/settings') return { status: 200, data: { content: { t: 'plain', v: {
            usageQuotaNotificationsV1: { pace: true } } }, version: 1 } };
          if (path.endsWith('/notification-channels')) return { status: 200, data: { status: 'present',
            revision: 1, content: catalogContent } };
          if (path.endsWith('/qualified/accounts')) return { status: 200, data: { service: profile.ref.service, accounts: [] } };
          if (path.endsWith('/qualified/groups')) return { status: 200, data: { groups: [] } };
          if (path.endsWith('/qualified/quotas')) return { status: 404, data: {} };
          if (path.endsWith('/provider-account-usage/day-summaries') || path.endsWith('/provider-account-usage/history')) {
            expect(config?.headers?.Authorization).toBe(`Bearer ${credentials.token}`);
            const query = JSON.parse(searchParams.get('query')!);
            if (path.endsWith('/day-summaries')) return { status: 200, data: { summaries: [], missingDays: [] } };
            const snapshots = writes.filter(row => row.url.endsWith('/provider-account-usage') && row.data.status === 'ok')
              .map(row => ProviderAccountUsageSnapshotV1Schema.parse(row.data.snapshot));
            const entries = snapshots.map(snapshot => {
              expect(query.recordId).toBe(snapshot.recordId);
              return { id: String(snapshot.fetchedAtMs), observedAtMs: snapshot.fetchedAtMs, record: {
                content: { t: 'plain', v: snapshot },
                metadata: { fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs, status: 'ok' }, sources: [],
              } };
            });
            return { status: 200, data: { entries, nextCursor: null } };
          }
          if (path === '/v1/artifacts') return { status: 200, data: [] };
          // The canonical notice writer checks its private occurrence before creation.
          if (/^\/v1\/artifacts\/[^/]+$/.test(path)) return { status: 404, data: {} };
          throw new Error(`Unexpected requester notice GET ${path}`);
        });
        const post = vi.spyOn(axios, 'post').mockImplementation(async (url, data, config) => {
          if (!isRecord(data)) throw new Error('Expected a quota or Artifact write body');
          writes.push({ url, token: config?.headers?.Authorization, data });
          return { status: 200, data: url.endsWith('/artifacts')
            ? { id: data.id, headerVersion: 1, bodyVersion: 1 } : { success: true } };
        });
        const features = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(
          FeaturesResponseSchema.parse({ features: { connectedServices: { enabled: true, quotas: { enabled: true } } }, capabilities: {} })),
          { status: 200, headers: { 'content-type': 'application/json' } }));
        const push = vi.spyOn(PushNotificationClient.prototype, 'sendToAllDevicesAsync').mockImplementation(async (_title, _body, data) => {
          pushes.push(String(data?.topic)); return true;
        });
        let host: Awaited<ReturnType<typeof createRequesterSessionControlRuntimeFixture>> | null = null;
        const runtimeHolder: { current: Awaited<ReturnType<typeof startDaemonConnectedServiceRuntime>> | null } = { current: null };
        let admitted: Awaited<ReturnType<typeof admitRequesterSessionBootstrap>> = null;
        const channel = await createRequesterCurrentnessSocketHarness();
        try {
          host = await createRequesterSessionControlRuntimeFixture({ happyHomeDir, activeServerDir: happyHomeDir,
            serverId: 'bob-home', serverHttpBaseUrl: 'https://bob-home.test', machineId: 'machine', custodianAccountId: 'alice',
            credentials: { token: 'alice', encryption: null }, connectedServicesMaterializationBaseDir: join(happyHomeDir, 'materialized'),
            registry: new ConnectedServiceRuntimeRegistry(), trackedSessions: new Map(), getRequester: () => null,
            resolveQualifiedConnectedAccountV4Support: () => 'indeterminate' });
          admitted = await admitRequesterSessionBootstrap({ bootstrap: { v: 1, disposition: 'ordinary_requester',
            credentials: { token: credentials.token } }, provenRequest: { request: {} }, boundary: { serverId: 'bob-home', serverHttpBaseUrl: 'https://bob-home.test', happyHomeDir },
            context: { signal: new AbortController().signal, machineAdmission: { actorAccountId: 'bob', custodianAccountId: 'alice',
              machineId: 'machine', installationId: 'installation', role: 'use', encryptionMode: 'plain' },
              verifyMachineAdmissionCurrent: async () => current } });
          if (!admitted) throw new Error('Missing requester admission');
          const operation = admitted.admitted.savedSecretOperationContext;
          await runWithServerHttpBaseUrl('https://bob-home.test', async () => {
            const catalog = await createCliNotificationChannelStore({ credentials, operationContext: operation }).readNotificationChannelCatalog();
            expect(await operation.commitNotificationChannelCatalog({ expectedSettingsVersion: 1, catalog })).toBe(true);
            const runtime = runtimeHolder.current = await startDaemonConnectedServiceRuntime({ api: await ApiClient.create(credentials), credentials,
              accountSettingsSnapshot: operation.readSnapshot, isAccountRuntimeCurrent: async () => current && await operation.isCurrent(),
              runAccountOperation: work => runWithServerHttpBaseUrl('https://bob-home.test', work),
              activeServerDir: happyHomeDir, happyHomeDir, machineId: 'machine', machineIdProvider: () => 'machine', runtimeId: 'runtime',
              logger: { debug: (message, error) => {
                if (message === '[DAEMON RUN] Connected-service usage notification failed (non-fatal)') {
                  noticeFailures.push(error instanceof Error ? error.message : 'unknown_notice_failure');
                }
              }, info: () => {}, warn: () => {} },
              processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0' }, trackedSessionsByKey: new Map(),
              connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
              connectedServiceAuthGroupPreTurnSwitchCoordinator: host!.runtime.connectedServiceAuthGroupPreTurnSwitchCoordinator,
              providerAccountUsageStore: accountUsageStore, connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
              qualifiedConnectedAccountEstablishedRuntimeOwner: establishedRuntimeOwner,
              resolveQualifiedConnectedAccountPeerClass: () => 'advertised_v4', listScheduledQualifiedConnectedAccounts: async () => [profile],
              // Only a member of the running Session's pool is read again when its reading goes stale.
              listQualifiedConnectedAccountGroupQuotaTargets: async () => [{ profile, groupGeneration: 4 }],
            });
            await runtime.connectedServiceQuotasLoopHandle?.stop();
            if (!runtime.connectedServiceQuotasCoordinator) throw new Error('Missing real quota coordinator');
            registerRunningPoolSession(runtime.connectedServiceQuotasCoordinator);
            await runtime.connectedServiceQuotasCoordinator.tickOnce();
            expect(writes.filter(row => row.url.endsWith('/artifacts'))).toEqual([]);
            vi.setSystemTime(600_000);
            await runtime.connectedServiceQuotasCoordinator.tickOnce();
          });
          // Establish live producer acceptance before the deciding delivery assertion;
          // a failed provider/setup path must never masquerade as notification RED.
          expect(accountUsageStore.listSnapshots()[0]?.observedAtMs).toBe(600_000);
          expect(writes.filter(row => row.url.endsWith('/provider-account-usage')).at(-1)?.data)
            .toMatchObject({ snapshot: { observedAtMs: 600_000 } });
          const notices = writes.filter(row => row.url.endsWith('/artifacts'));
          expect(notices, JSON.stringify({ noticeFailures,
            artifactReads: get.mock.calls.map(([url]) => new URL(url).pathname).filter(path => path.startsWith('/v1/artifacts')) })).toHaveLength(1);
          expect(notices[0]).toMatchObject({ url: 'https://bob-home.test/v1/artifacts', token: `Bearer ${credentials.token}` });
          expect(decodePlainArtifactStoredContent(String(notices[0].data.header))).toMatchObject({ kind: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
            notice: { kind: 'pace', evidence: { observedAtMs: 600_000, previousObservedAtMs: 500_000, sampleCount: 2 } } });
          expect(pushes).toEqual(['connected_service_usage']);
          expect(writes.findIndex(row => row.url.endsWith('/provider-account-usage'))).toBeLessThan(writes.findIndex(row => row.url.endsWith('/artifacts')));
          expect(getActiveAccountSettingsSnapshot()?.settings).toBe(notificationSettings);
          current = false;
        } finally {
          await runtimeHolder.current?.connectedServiceQuotasLoopHandle?.stop();
          runtimeHolder.current?.connectedServiceQuotasCoordinator?.disposeInBandQuotaPersistence();
          await host?.dispose();
          await admitted?.cleanupOnFailure();
          await channel.close();
          get.mockRestore(); post.mockRestore(); features.mockRestore(); push.mockRestore(); vi.useRealTimers();
          resetServerFeaturesClientForTests();
        }
        return;
      }
      if (inventoryRegistration) {
        // r1112u has a saved OAuth import, no configuration sidecar/expiry and no usage row.
        // Source registration must not depend on acquiring a provider sample.
        await coordinator.tickOnce();
        expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
        expect(committedSourceWrite).toMatchObject({ source: { ref: profile.ref, bindingKind: 'account' },
          expectedCredentialRevision: profile.credentialRevision, expectedConfigurationRevision: null,
          recordKey, fetchedAt: 0, snapshot: { state: 'not_loaded', meters: [] } });
        await expect(readFile(quotaInvocationMarker)).rejects.toMatchObject({ code: 'ENOENT' });
        await coordinator.tickOnce();
        expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
        // A person's existing Home Refresh can now address this source and wake acquisition.
        manualRefreshRequested = true;
        quotaPollingAdmitted = true;
        coordinator.invalidateInventory({ resetQuotaSchedule: true });
        await coordinator.tickOnce();
        expect(committedSourceWrite).toMatchObject({ recordKey, fetchedAt: now,
          snapshot: { state: 'loaded_data', observedAtMs: now, fetchedAtMs: now,
            meters: [expect.objectContaining({ used: 25, remaining: 75 })] } });
        return;
      }
      if (settlementInitialization) {
        if (recoveryMode === 'settlement_init_failed' || recoveryMode === 'completion_observation_publication_failed') writeProviderAccountUsage.mockRejectedValueOnce(new Error('Home unavailable'));
        const credentialWrites: unknown[] = [];
        const persistence = createQualifiedConnectedAccountDaemonPersistence({
          credentials,
          getAccountEncryptionMode: async () => accountMode,
          readCredential,
          readConfiguration: async () => null,
          mutateCredential: async input => {
            credentialWrites.push(input.mutation);
            if (recoveryMode === 'completion_observation_settlement_failed') throw Object.assign(new Error('Credential rejected'), { code: 'revision_conflict' });
            // Recovering a lost acknowledgement must seed the same committed source.
            if (recoveryMode === 'settlement_init_plain') throw new Error('Credential acknowledgement lost');
            return { success: true, credentialRevision: profile.credentialRevision, configurationRevision: profile.configurationRevision };
          },
          secrets: { admit: async () => {}, has: async () => false, read: async () => null },
          onAccountSettled: async (settled) => {
            await coordinator.initializeQualifiedAccountQuotaSource(settled);
          },
        });
        if (!profile.displayName) throw new Error('Expected the connected quota profile display name');
        const providerClock = recoveryMode === 'completion_observation_clockless' ? 0 : now;
        const completionObservation = { v: 1 as const, providerId: previous.providerId,
          observedAtMs: providerClock, fetchedAtMs: providerClock, source: 'providerHttp' as const, confidence: 'confirmed' as const,
          state: 'loaded_data' as const, meters: [{ meterId: 'monthly', label: 'Monthly', used: 25, remaining: 75, limit: 100,
            unit: 'requests' as const, utilizationPct: 25, resetsAt: null, status: 'ok' as const, details: {} }] };
        const expectedCompletionSnapshot: ProviderAccountUsageSnapshotV1 = { ...completionObservation,
          observedAtMs: now, fetchedAtMs: now, recordId: previous.recordId, recordKey: previous.recordKey, accountSubject: previous.accountSubject,
          staleAfterMs: 2 * 60_000, accountLabel: profile.displayName };
        const settlementRequest = {
          intent: 'connect', service: profile.ref.service, accountId: profile.ref.accountId,
          authenticationModeId: profile.authenticationModeId!,
          expectedCredentialRevision: null, expectedCredentialConfigurationRevision: null,
          expectedConfigurationRevision: 'unconfigured',
          sourceCustody: { kind: 'managed', immutableGenerationId: 'plugin-contract-1', installSource: 'npm' },
          stagedCredentials: { token: 'novel-token' },
          providerIdentity: profile.providerIdentity ? {
            accountId: profile.providerIdentity.accountId ?? undefined,
            ...(profile.providerIdentity.email == null ? {} : { email: profile.providerIdentity.email }),
          } : undefined, displayName: profile.displayName, scopes: [],
          ...(completionObservationMode ? { completionObservation: { snapshot: completionObservation, acquiredAtMs: now } } : {}),
        } satisfies Parameters<typeof persistence.attempts.settlement.settle>[0];
        await expect(persistence.attempts.settlement.settle(settlementRequest)).resolves.toEqual(
          recoveryMode === 'completion_observation_settlement_failed'
            ? { status: 'conflict', code: 'connected_account_settlement_conflict' }
            : { status: 'connected', account: profile.ref });
        // Reading back the saved credential cannot disguise a connection that never wrote it.
        expect(credentialWrites).toHaveLength(1);
        // A swallowed quota error cannot disguise provider entry during connection.
        await expect(readFile(quotaInvocationMarker)).rejects.toMatchObject({ code: 'ENOENT' });
        if (completionObservationMode) {
          expect(JSON.stringify(credentialWrites)).not.toContain('completionObservation');
          if (recoveryMode === 'completion_observation_settlement_failed') {
            expect(writeProviderAccountUsage).not.toHaveBeenCalled();
            expect(accountUsageStore.listSnapshots()).toEqual([]);
            return;
          }
          expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
          const write = usageWrites()[0]!;
          expect(write).toMatchObject({ source: { ref: profile.ref, bindingKind: 'account' },
            expectedCredentialRevision: profile.credentialRevision, expectedConfigurationRevision: profile.configurationRevision,
            status: 'ok', fetchedAt: now });
          const snapshot = write.snapshot ?? (write.sealedPayload
            ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: write.sealedPayload }) : null);
          expect(snapshot).toEqual(expectedCompletionSnapshot);
          expect(readQuota).not.toHaveBeenCalled();
          if (recoveryMode === 'completion_observation_publication_failed') {
            expect(accountUsageStore.listSnapshots()).toEqual([]);
            expect(acceptedSnapshots).toEqual([]);
          } else {
            expect(accountUsageStore.resolveBySource({ serviceId: serviceKey, profileId: profile.ref.accountId, bindingKind: 'profile' })).toEqual(expectedCompletionSnapshot);
            await coordinator.initializeQualifiedAccountQuotaSource({ account: profile.ref,
              credentialRevision: profile.credentialRevision, configurationRevision: profile.configurationRevision, completionObservation: { snapshot: completionObservation, acquiredAtMs: now } });
            expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
            expect(accountUsageStore.listSnapshots()).toEqual([expectedCompletionSnapshot]);
            expect(acceptedSnapshots).toEqual([expectedCompletionSnapshot]);
          }
          return;
        }
        if (['settlement_init_existing', 'settlement_init_no_quota', 'settlement_init_stale'].includes(recoveryMode)) {
          expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        } else {
          expect(writeProviderAccountUsage).toHaveBeenCalledWith(expect.objectContaining({ token: 'happy-token',
            material: admittedWriteMaterial, write: expect.objectContaining({
            source: { ref: profile.ref, bindingKind: 'account' },
            expectedCredentialRevision: profile.credentialRevision, expectedConfigurationRevision: profile.configurationRevision,
            status: 'unavailable', fetchedAt: 0,
          }) }));
          const write = usageWrites()[0]!;
          const snapshot = write.snapshot ?? (write.sealedPayload
            ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: write.sealedPayload }) : null);
          expect(snapshot).toMatchObject({ state: 'not_loaded', fetchedAtMs: 0, meters: [], recordKey });
        }
        expect(listScheduledAccounts).not.toHaveBeenCalled();
        if (recoveryMode === 'settlement_init_failed') {
          expect(committedSourceWrite).toBeNull();
          await coordinator.tickOnce();
          expect(committedSourceWrite).toMatchObject({ status: 'error', fetchedAt: 0,
            snapshot: { state: 'error_last_known_good', meters: [] } });
          await expect(readFile(quotaInvocationMarker, 'utf8')).resolves.toBe('invoked');
        }
        return;
      }
      if (recoveryMode === 'quota_stale_basis') {
        readQuota.mockRejectedValueOnce(new Error('Quota source transport unavailable'));
        await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
        coordinator.invalidateInventory({ resetQuotaSchedule: true });
        const pending = coordinator.tickOnce();
        try {
          await vi.waitFor(async () => expect(await readFile(quotaInvocationMarker, 'utf8')).toBe('invoked'));
          runtimeCurrent = false;
        } finally {
          await writeFile(automaticRefusalRelease, 'release');
          await expect(pending).resolves.toEqual({ nextAutomaticRunAfterMs: null });
        }
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        expect(accountUsageStore.listSnapshots()).toEqual([]);
        return;
      }
      if (recoveryMode.startsWith('quota_timeout_')) {
        let settled = false;
        const pending = coordinator.tickOnce().finally(() => { settled = true; });
        try {
          await vi.waitFor(async () => expect(await readFile(quotaInvocationMarker, 'utf8')).toBe('invoked'));
          await new Promise(resolve => setTimeout(resolve, 1_100));
          expect(settled).toBe(recoveryMode === 'quota_timeout_configured');
        } finally {
          await writeFile(automaticRefusalRelease, 'release');
          await pending;
        }
        expect(accountUsageStore.listSnapshots()).toHaveLength(recoveryMode === 'quota_timeout_configured' ? 0 : 1);
        if (recoveryMode === 'quota_timeout_configured') {
          expect(quotaDiagnostics).toContainEqual(expect.objectContaining({
            event: 'quota_work_suppressed',
            reason: 'quota_fetch_timeout',
          }));
        }
        return;
      }
      if (summaryConflict) {
        const dayEnd = closedDay + 86_400_000;
        now = dayEnd + 10_000;
        const history = Array.from({ length: 201 }, (_, index) => {
          const at = previous.fetchedAtMs + index;
          return { id: `saved-${index}`, observedAtMs: at, record: {
            content: { t: 'plain' as const, v: { ...previous, observedAtMs: at, fetchedAtMs: at } },
            metadata: { fetchedAt: at, staleAfterMs: previous.staleAfterMs, status: 'ok' }, sources: [],
          } };
        });
        const coverage = { observationCount: 200, frontier: { id: history[199]!.id, observedAtMs: history[199]!.observedAtMs } };
        const latest = history[200]!;
        const currentCoverage = { observationCount: history.length, frontier: { id: latest.id, observedAtMs: latest.observedAtMs } };
        const currentDay = { dayStartAtMs: closedDay, coverage: currentCoverage };
        const body = buildProviderAccountUsageDaySummaryV1({ recordId: previous.recordId, dayStartAtMs: closedDay,
          snapshots: history.map(entry => entry.record.content.v), completeDayHistory: true });
        const winner = { dayStartAtMs: closedDay, payload: { v: 1, coverage: currentCoverage, clockBoundsVersion: 1,
          content: { t: 'plain', v: body } } };
        const hasWinner = recoveryMode === 'deadline_no_quota_summary_conflict_winner';
        const refused = summaryRefusal;
        const code = refused ? 'provider_account_usage_storage_mode_mismatch' : 'provider_account_usage_day_summary_conflict';
        const reads: string[] = [];
        let conflicted = false;
        let admitted = false;
        let repair = false;
        const alias = { ...profile, ref: { ...profile.ref, accountId: 'second-alias' },
          credentialRevision: 'csr_qwertyuiopasdfghjklzxcvbnm' };
        if (refused) listScheduledAccounts.mockImplementation(async () => [profile, alias]);
        const warning = vi.spyOn(logger, 'warnLocalFile').mockImplementation(() => {});
        const get = vi.spyOn(credentialAxios, 'get').mockImplementation(async url => {
          const path = new URL(String(url));
          const query = JSON.parse(path.searchParams.get('query')!);
          if (path.pathname.endsWith('/day-summaries')) {
            if (query.includeMissingDays) {
              reads.push('index');
              return { status: 200, data: { summaries: [],
                missingDays: !conflicted ? [{ dayStartAtMs: closedDay, coverage }] : hasWinner || admitted ? [] : [currentDay] } };
            }
            reads.push('readback');
            expect(query).toMatchObject({ recordId: previous.recordId, includeCoverage: true,
              range: { startAtMs: closedDay, endAtMs: dayEnd } });
            return { status: 200, data: hasWinner
              ? { summaries: [winner], missingDays: [] } : { summaries: [], missingDays: [currentDay] } };
          }
          expect(path.pathname).toMatch(/\/history$/);
          expect(query.history.range).toEqual({ startAtMs: closedDay, endAtMs: dayEnd });
          reads.push('history');
          const offset = query.history.cursor
            ? history.findIndex(entry => entry.id === query.history.cursor.id) + 1 : 0;
          const entries = history.slice(offset, offset + query.history.pageSize);
          const last = entries.at(-1)!;
          return { status: 200, data: { entries, nextCursor: offset + entries.length < history.length
            ? { id: last.id, observedAtMs: last.observedAtMs } : null } };
        });
        const put = vi.spyOn(credentialAxios, 'put').mockImplementation(async (_url, payload) => {
          if (conflicted && (recoveryMode === 'deadline_no_quota_summary_conflict_pending' || repair)) {
            expect(ProviderAccountUsageDaySummaryWriteV1Schema.parse(payload).payload.coverage).toEqual(currentCoverage);
            admitted = true;
            return { status: 200, data: { success: true } };
          }
          conflicted = true;
          return { status: 409, data: { error: code } };
        });
        onTestFinished(() => { get.mockRestore(); put.mockRestore(); warning.mockRestore(); });
        const schedule = await coordinator.tickOnce();
        for (let index = 0; index < 3; index++) { now += 60_000; await coordinator.tickOnce(); }
        expect.soft(put).toHaveBeenCalledTimes(1);
        const firstAttempt = ['index', 'history', 'history', 'history'];
        expect.soft(reads).toEqual(refused ? firstAttempt : [...firstAttempt, 'readback']);
        expect.soft(warning).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ operation: 'put', errorCode: code }));
        expect.soft(schedule).toEqual({ nextAutomaticRunAfterMs: null });
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        if (!hasWinner) {
          // The ordinary quota wake discovers a newer head for the same
          // source. Its clocks are not a new summary-write authority.
          previous.fetchedAtMs += 1;
          previous.observedAtMs += 1;
          const beforeWake = readQuota.mock.calls.length;
          coordinator.invalidateInventory({ resetQuotaSchedule: true });
          await coordinator.tickOnce();
          expect(readQuota).toHaveBeenCalledTimes(beforeWake + (refused ? 2 : 1));
          expect(put).toHaveBeenCalledTimes(1);
          expect(reads).toEqual(refused ? firstAttempt : [...firstAttempt, 'readback']);
        }
        if (recoveryMode === 'deadline_no_quota_summary_conflict_refresh') {
          // Passage of time does not reopen the day. The addressed Refresh wake does.
          now = dayEnd + 2 * 86_400_000;
          expect.soft(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
          expect.soft(put).toHaveBeenCalledTimes(1);
          repair = true;
          coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
          expect.soft(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
          expect.soft(admitted).toBe(true);
          expect.soft(put).toHaveBeenCalledTimes(2);
          await coordinator.tickOnce();
          expect.soft(reads).toEqual([...firstAttempt, 'readback', ...firstAttempt]);
        }
        if (refused) {
          // A plain Account's sign-in holds no content key.
          const plainCredentials = { ...credentials, encryption: null };
          const publication = createProviderAccountUsagePersistenceScheduler({
            currentnessRequest: createAccountEncryptionCurrentnessRequestFixture(plainCredentials),
            credentials: plainCredentials, now: () => now, writeQualifiedProviderAccountUsage: writeProviderAccountUsage,
            resolveDaySummaryMaintenance: () => coordinator.usageDaySummaryAdmission.maintain,
          });
          onTestFinished(() => publication.dispose());
          const published = normalizeAcquiredProviderAccountUsageSnapshot({
            ...previous, observedAtMs: now, fetchedAtMs: now,
          }, { kind: 'acquired', acquiredAtMs: now });
          await expect(publication.recordInBandSnapshot(published, { targets: [{
            source: { bindingKind: 'account', ref: alias.ref },
            expectedCredentialRevision: alias.credentialRevision,
            expectedConfigurationRevision: alias.configurationRevision,
          }] })).resolves.toMatchObject({ status: 'enqueued' });
          await publication.flush(5_000);
          expect.soft(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
          expect.soft(put).toHaveBeenCalledTimes(1);
          expect.soft(reads).toEqual(firstAttempt);

          // The fixture's recovery leaf produces a fresh record without going through scheduled staging.
          await expect(coordinator.consumeRecoveryCreditForProfile({
            serviceId: ingressServiceId, profileId: profile.ref.accountId, idempotencyKey: 'fixture-recovery-summary',
          })).resolves.toMatchObject({ ok: true, receipt: { status: 'consumed' } });
          expect.soft(writeProviderAccountUsage).toHaveBeenCalledTimes(2);
          expect.soft(put).toHaveBeenCalledTimes(1);
          expect.soft(reads).toEqual(firstAttempt);
          profile.credentialRevision = 'csr_zyxwvutsrqponmlkjihgfe';
          const at = ++now;
          const revisionB = normalizeAcquiredProviderAccountUsageSnapshot({
            ...previous, observedAtMs: at, fetchedAtMs: at,
          }, { kind: 'acquired', acquiredAtMs: at });
          await expect(publication.recordInBandSnapshot(revisionB, { targets: [{
            source: { bindingKind: 'account', ref: profile.ref },
            expectedCredentialRevision: profile.credentialRevision,
            expectedConfigurationRevision: profile.configurationRevision,
          }] })).resolves.toMatchObject({ status: 'enqueued' });
          await publication.flush(5_000);
          expect(writeProviderAccountUsage).toHaveBeenCalledTimes(3);
          expect(put).toHaveBeenCalledTimes(2);
          expect(reads).toEqual([...firstAttempt, ...firstAttempt]);

          // The scheduler still knows revision A when the Account feed delivers B.
          coordinator.invalidateInventory({ resetQuotaSchedule: true });
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
          expect(put).toHaveBeenCalledTimes(2);
          expect(reads).toEqual([...firstAttempt, ...firstAttempt]);

          profile.credentialRevision = 'csr_mnbvcxzlkjhgfdsapoiuyt';
          coordinator.invalidateInventory({ resetQuotaSchedule: true });
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
          expect(put).toHaveBeenCalledTimes(3);
          expect(reads).toEqual([...firstAttempt, ...firstAttempt, ...firstAttempt]);
        }
        if (recoveryMode === 'deadline_no_quota_summary_conflict_pending') {
          // A fresh daemon admits the durable pending day with the new coverage
          // proof. No quota leaf or new observed head is needed to repair it.
          const restarted = createCoordinator();
          expect(await restarted.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
          expect(admitted).toBe(true);
          expect(put).toHaveBeenCalledTimes(2);
          expect(reads.slice(-4)).toEqual(firstAttempt);
          expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        }
        return;
      }
      if (recoveryMode === 'deadline_no_quota' || recoveryMode === 'deadline_no_quota_needs_reauth') {
        // Saved history must settle without another observation: either no quota
        // leaf exists, or provider credentials need reauthentication. The latter
        // keeps a real quota leaf so accidental provider admission is observable.
        const complete = buildProviderAccountUsageDaySummaryV1({ recordId: previous.recordId,
          dayStartAtMs: 0, snapshots: [previous], completeDayHistory: true });
        const { observedAtRange: _clockBounds, ...legacy } = complete;
        const coverage = { observationCount: 1, frontier: { id: 'saved', observedAtMs: previous.fetchedAtMs } };
        // r202 had zero summaries; missing-day coverage still admitted its retained rows.
        let stored: ReturnType<typeof ProviderAccountUsageDaySummaryWriteV1Schema.parse>['payload'] | undefined =
          recoveryMode === 'deadline_no_quota_needs_reauth' ? undefined : {
            v: 1, coverage, content: { t: 'plain', v: legacy },
          };
        let historyReads = 0;
        const get = vi.spyOn(credentialAxios, 'get').mockImplementation(async url => {
          const query = JSON.parse(new URL(String(url)).searchParams.get('query')!);
          if (String(url).includes('/day-summaries')) {
            expect(query).toMatchObject({ recordId: previous.recordId, includeMissingDays: true, requireClockBounds: true });
            return { status: 200, data: { summaries: stored ? [{ dayStartAtMs: 0, payload: stored }] : [],
              missingDays: stored?.clockBoundsVersion === 1 ? [] : [{ dayStartAtMs: 0, coverage }] } };
          }
          historyReads++;
          return { status: 200, data: { entries: [{ id: 'saved', observedAtMs: previous.fetchedAtMs,
            record: { content: { t: 'plain', v: previous }, metadata: { fetchedAt: previous.fetchedAtMs,
              staleAfterMs: previous.staleAfterMs, status: 'ok' }, sources: [] } }], nextCursor: null } };
        });
        const put = vi.spyOn(credentialAxios, 'put').mockImplementation(async (_url, body) => {
          stored = ProviderAccountUsageDaySummaryWriteV1Schema.parse(body).payload;
          return { status: 200, data: { success: true } };
        });
        onTestFinished(() => { get.mockRestore(); put.mockRestore(); });
        const schedule = await coordinator.tickOnce();
        expect(stored).toMatchObject({ clockBoundsVersion: 1, content: { t: 'plain', v: {
          observedAtRange: { startAtMs: previous.observedAtMs, endAtMs: previous.observedAtMs + 1 },
        } } });
        expect(historyReads).toBe(1);
        expect(put).toHaveBeenCalledTimes(1);
        if (recoveryMode === 'deadline_no_quota_needs_reauth') expect(readCredential).not.toHaveBeenCalled();
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: null });
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        await expect(readFile(quotaInvocationMarker, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
        const settledReads = get.mock.calls.length;
        for (let index = 0; index < 10; index++) { now += 60_000; await coordinator.tickOnce(); }
        expect(get).toHaveBeenCalledTimes(settledReads);
        coordinator.invalidateInventory({ resetQuotaSchedule: true });
        await coordinator.tickOnce();
        expect(historyReads).toBe(1);
        expect(put).toHaveBeenCalledTimes(1);
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        return;
      }
      const schedule = await coordinator.tickOnce();
      manualRefreshRequested = false;
      if (recoveryMode === 'deadline_no_quota_recovery') {
        expect(readQuota).toHaveBeenCalledTimes(1);
        expect(schedule.nextAutomaticRunAfterMs).toBeNull();
        now += 60_000;
        coordinator.invalidateInventory({ resetQuotaSchedule: true });
        const recoveredSchedule = await coordinator.tickOnce();
        const credentialReads = readCredential.mock.calls.length;
        for (let index = 0; index < 10; index++) {
          now += 60_000;
          await coordinator.tickOnce();
        }
        expect(readQuota).toHaveBeenCalledTimes(2);
        expect(readCredential).toHaveBeenCalledTimes(credentialReads);
        expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
        expect(recoveredSchedule).toEqual({ nextAutomaticRunAfterMs: null });
        return;
      }
      if (['deadline_idle', 'deadline_notice', 'deadline_unknown', 'deadline_active'].includes(recoveryMode)) {
        // Ruling 2026-11-04 (5): background quota polling only while a pool Session runs on this
        // Machine; usage-notice preferences (set or unknown) no longer create an idle cadence.
        const polling = recoveryMode === 'deadline_active';
        let hourlyWakes = 0;
        let next = schedule;
        const hourEnd = now + 3_600_000;
        while (!polling && next.nextAutomaticRunAfterMs !== null && now + next.nextAutomaticRunAfterMs <= hourEnd) {
          now += next.nextAutomaticRunAfterMs;
          hourlyWakes++;
          next = await coordinator.tickOnce();
        }
        expect(hourlyWakes).toBe(0);
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: polling ? 60_000 : null });
        if (recoveryMode === 'deadline_idle') {
          // Startup and a reconnect both see the retained healthy reading after its display freshness expires.
          for (let minute = 0; minute < 60; minute++) {
            now += 60_000;
            if (minute === 30) coordinator.invalidateInventory({ resetQuotaSchedule: true });
            await expect(coordinator.tickOnce()).resolves.toEqual({ nextAutomaticRunAfterMs: null });
          }
          expect(readCredential).not.toHaveBeenCalled();
          expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        }
        if (polling) {
          // A polled reading stays current until its scheduled replacement is a whole refresh late,
          // so pool surfaces do not call it old while the next read is still on time.
          const write = usageWrites().at(-1);
          const written = write?.snapshot ?? (write?.sealedPayload
            ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: write.sealedPayload }) : null);
          expect(written).toBeTruthy();
          const nextProbeAt = now + schedule.nextAutomaticRunAfterMs!;
          expect(written!.fetchedAtMs + written!.staleAfterMs - nextProbeAt).toBeGreaterThanOrEqual(60_000);
        }
        const initialCredentialReads = readCredential.mock.calls.length;
        const initialUsageReads = readQuota.mock.calls.length;
        now += 61_000;
        await coordinator.tickOnce();
        if (!polling) {
          expect(readCredential).toHaveBeenCalledTimes(initialCredentialReads);
          expect(readQuota).toHaveBeenCalledTimes(initialUsageReads);
        } else {
          expect(readCredential.mock.calls.length).toBeGreaterThan(initialCredentialReads);
          expect(readQuota.mock.calls.length).toBeGreaterThan(initialUsageReads);
        }
        return;
      }
      if (recoveryMode === 'quota_inventory_retry') {
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: 60_000 });
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        await coordinator.tickOnce();
        expect(writeProviderAccountUsage).toHaveBeenCalledWith(expect.objectContaining({ write: expect.objectContaining({
          source: { ref: profile.ref, bindingKind: 'account' },
          snapshot: expect.objectContaining({ meters: [expect.objectContaining({ used: 25, remaining: 75 })] }),
        }) }));
        return;
      }
      if (persistenceFailure) {
        expect(committedSourceWrite).toBeNull();
        await expect(readFile(quotaInvocationMarker, 'utf8')).resolves.toBe('invoked\n');
        if (persistenceRefused) {
          expect(schedule.nextAutomaticRunAfterMs).toBeNull();
          expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
          return;
        }
        const retrySchedule = recoveryMode === 'persistence_timeout_inventory_wake' ? await coordinator.tickOnce() : schedule;
        expect(retrySchedule.nextAutomaticRunAfterMs).toBeGreaterThanOrEqual(24_000);
        for (let index = 0; index < 10; index++) await coordinator.tickOnce();
        expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
        now += retrySchedule.nextAutomaticRunAfterMs!;
        const freshRequest = recoveryMode === 'persistence_timeout_new_refresh';
        const rotatedCredential = recoveryMode === 'persistence_timeout_rotated_credential';
        if (freshRequest) {
          persistenceRefreshRequestedAt = now;
          coordinator.invalidateInventory({ quotaRefreshOnly: true, quotaRefreshRecordIds: [previous.recordId] });
        }
        if (rotatedCredential) profile = { ...profile, credentialRevision: 'csr_1123456789ABCDEFGHJKMNPQRS' };
        const switchedAccount = recoveryMode === 'persistence_timeout_account_switch';
        if (switchedAccount) profile = { ...profile, ref: { ...profile.ref, accountId: 'other-profile' } };
        if (recoveryMode === 'persistence_timeout_newer_reading') {
          previous.observedAtMs = now;
          previous.fetchedAtMs = now;
        }
        await coordinator.tickOnce();
        if (recoveryMode === 'persistence_timeout_newer_reading') {
          expect(writeProviderAccountUsage).toHaveBeenCalledTimes(1);
          await expect(readFile(quotaInvocationMarker, 'utf8')).resolves.toBe('invoked\n');
          return;
        }
        expect(writeProviderAccountUsage).toHaveBeenCalledTimes(2);
        const reread = freshRequest || rotatedCredential || switchedAccount;
        await expect(readFile(quotaInvocationMarker, 'utf8')).resolves.toBe(reread ? 'invoked\ninvoked\n' : 'invoked\n');
        const [first, second] = usageWrites();
        expect(first!.snapshot!.observedAtMs).toBe(1_000_000);
        expect(second!.snapshot!.observedAtMs).toBe(reread ? now : first!.snapshot!.observedAtMs);
        expect(committedSourceWrite).toMatchObject({
          expectedCredentialRevision: profile.credentialRevision,
          source: { ref: profile.ref, bindingKind: 'account' },
        });
        return;
      }
      if (backgroundFreshnessCase) {
        const open = (write: QualifiedProviderAccountUsageWriteArgs['write']) => {
          if (write.snapshot) return write.snapshot;
          if (!write.sealedPayload || !material) throw new Error('Missing Home quota payload');
          return openSealedProviderAccountUsageSnapshot({ material, sealed: write.sealedPayload });
        };
        const first = open(usageWrites()[0]!);
        if (!first) throw new Error('Expected an accepted initial quota observation');
        const startedAt = first.observedAtMs;
        const lifetimeMs = first.staleAfterMs;
        expect(lifetimeMs).toBe(2 * pollIntervalMs);
        expect(schedule.nextAutomaticRunAfterMs).toBe(pollIntervalMs);
        const admittedPace = (readAt = now) => {
          const accepted = usageWrites().flatMap(write => open(write) ?? []);
          return deriveProviderAccountUsagePace({ snapshot: accepted.at(-1)!, history: accepted, meterId: 'monthly', nowMs: readAt });
        };
        expect(admittedPace()).toMatchObject({ status: 'available' });
        for (let poll = 1; poll <= 4; poll++) {
          now = startedAt + poll * pollIntervalMs;
          expect(admittedPace(now - 1), `comparable pace before poll ${poll}`).toMatchObject({ status: 'available' });
          await coordinator.tickOnce();
          expect(admittedPace(), `comparable pace after poll ${poll}`).toMatchObject({ status: 'available' });
          expect(admittedPace(now + 1), `comparable pace just after poll ${poll}`).toMatchObject({ status: 'available' });
        }
        const flatPollTimes = Array.from({ length: 5 }, (_, poll) => startedAt + poll * pollIntervalMs);
        expect(usageWrites().map(write => write.fetchedAt)).toEqual(flatPollTimes);
        expect(usageWrites().map(write => open(write)?.observedAtMs)).toEqual(flatPollTimes);
        expect(usageWrites().map(write => open(write)?.meters[0]?.used)).toEqual([25, 25, 25, 25, 25]);

        now += pollIntervalMs;
        await coordinator.tickOnce();
        const changed = usageWrites().at(-1)!;
        expect(changed.fetchedAt).toBe(now);
        expect(open(changed)?.meters[0]?.used).toBe(30);

        now += pollIntervalMs;
        await coordinator.tickOnce();
        expect(usageWrites()).toHaveLength(6);
        expect(admittedPace()).toMatchObject({ status: 'available' });
        expect(admittedPace(now + pollIntervalMs - 1)).toMatchObject({ status: 'available' });

        now += pollIntervalMs;
        await coordinator.tickOnce();
        expect(usageWrites()).toHaveLength(6);
        expect(open(usageWrites().at(-1)!)?.observedAtMs).toBe(changed.fetchedAt);
        expect(admittedPace()).toMatchObject({ status: 'unavailable' });
        return;
      }
      if (recoveryMode.startsWith('deadline_')) {
        // A fresh 5-minute reading is replaced one 60 s refresh interval before it goes old.
        const deadline = recoveryMode.startsWith('deadline_reset') ? 2_000 : 240_000;
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: deadline });
        const initialQuotaReads = readQuota.mock.calls.length;
        expect(readCredential).not.toHaveBeenCalled();
        expect(writeProviderAccountUsage).not.toHaveBeenCalled();
        now += deadline - 1;
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 1 });
        expect(readQuota).toHaveBeenCalledTimes(initialQuotaReads);
        expect(readCredential).not.toHaveBeenCalled();
        coordinator.invalidateInventory();
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 1 });
        expect(readQuota).toHaveBeenCalledTimes(initialQuotaReads);
        expect(readCredential).not.toHaveBeenCalled();
        if (recoveryMode === 'deadline_fresh') {
          manualRefreshRequested = true;
          coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
          await coordinator.tickOnce();
          expect(readQuota).toHaveBeenCalledTimes(initialQuotaReads + 1);
          expect(readCredential).toHaveBeenCalled();
          expect(writeProviderAccountUsage).toHaveBeenCalled();
          return;
        }
        now += 1;
        const next = await coordinator.tickOnce();
        expect(next).toEqual({ nextAutomaticRunAfterMs: recoveryMode.startsWith('deadline_reset') ? null : 60_000 });
        expect(readCredential).toHaveBeenCalled();
        expect(writeProviderAccountUsage).toHaveBeenCalled();
        return;
      }

      if (recoveryMode === 'manual_reset_after_provider_backoff') {
        const writeCount = writeProviderAccountUsage.mock.calls.length;
        const credentialReads = readCredential.mock.calls.length;
        coordinator.invalidateInventory({ resetQuotaSchedule: true });
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 120_000 });
        expect(readCredential).toHaveBeenCalledTimes(credentialReads);
        await expect(coordinator.consumeRecoveryCreditForProfile({
          serviceId: ingressServiceId, profileId: 'account-a', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest',
        })).resolves.toMatchObject({ ok: false, errorCode: 'connected_service_quota_recovery_credit_refresh_unavailable', receipt: { status: 'consumed' } });
        expect(writeProviderAccountUsage.mock.calls).toHaveLength(writeCount);
        return;
      }

      if (recoveryMode === 'manual_reset_after_quota_error') {
        expect(usageWrites().at(-1)).toMatchObject({ snapshot: { state: 'error_last_known_good', diagnostics: [{ code: 'network' }] } });
        await expect(coordinator.consumeRecoveryCreditForProfile({
          serviceId: ingressServiceId, profileId: 'account-a', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest',
        })).resolves.toMatchObject({ ok: true, receipt: { status: 'consumed', providerCreditId: 'earliest' } });
        expect(accountUsageStore.listSnapshots()[0]).toMatchObject({ meters: [{ used: 0, remaining: 100 }] });
        return;
      }

      if (['quota_future', 'quota_refresh_marker', 'quota_all_unavailable', 'quota_profile_separator', 'quota_data_key', 'quota_no_provider_identity'].includes(recoveryMode)) {
        const write = usageWrites().at(-1);
        expect(write).toBeDefined();
        const snapshot = write?.snapshot ?? (write?.sealedPayload
          ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: write.sealedPayload }) : null);
        expect(snapshot).toMatchObject({ fetchedAtMs: now, providerId: serviceKey,
          accountLabel: 'Novel Work', meters: [{ meterId: 'monthly', used: 25, remaining: 75 }] });
        expect(write?.source).toEqual({ ref: profile.ref, bindingKind: 'account' });
        expect(write?.status).toBe(recoveryMode === 'quota_all_unavailable' ? 'unavailable' : 'ok');
        if (recoveryMode === 'quota_data_key') {
          expect(write?.payloadMode).toBe('sealed_account_scoped_v1');
          expect(write?.snapshot).toBeUndefined();
        }
        const linked = accountUsageStore.resolveBySource({ serviceId: serviceKey,
          profileId: profile.ref.accountId, bindingKind: 'profile' });
        if (recoveryMode === 'quota_no_provider_identity') expect(linked).toBeNull();
        else expect(linked).toMatchObject({ fetchedAtMs: now });
        return;
      }
      if (recoveryMode === 'quota_error_native') {
        expect(usageWrites().at(-1)).toMatchObject({ status: 'error', snapshot: {
          state: 'error_last_known_good', diagnostics: [{ code: '-32082' }],
        } });
        return;
      }
      if (recoveryMode === 'quota_error_network_reset') {
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: 120_000 });
        const credentialReads = readCredential.mock.calls.length;
        now += 60_000;
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 60_000 });
        expect(readCredential).toHaveBeenCalledTimes(credentialReads);
        now += 60_000;
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
        expect(readCredential).toHaveBeenCalledTimes(credentialReads + 1);
        expect(usageWrites()).toHaveLength(0);
        return;
      }
      if (recoveryMode === 'quota_error_idle_network_publish') {
        expect(committedSourceWrite).toMatchObject({ status: 'unavailable' });
        expect(usageWrites()).toHaveLength(2);
        expect.soft(schedule).toEqual({ nextAutomaticRunAfterMs: pollIntervalMs });
        now += pollIntervalMs;
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
        expect(usageWrites()).toHaveLength(3);
        expect(committedSourceWrite).toMatchObject({ status: 'error',
          snapshot: { diagnostics: [{ kind: 'provider_http', code: 'network' }] } });
        expect(usageWrites().at(-1)?.snapshot?.diagnostics?.[0]).not.toHaveProperty('retryAtMs');
        return;
      }
      if (coldNetwork) {
        expect(usageWrites()).toMatchObject([
          { status: 'unavailable' },
          { status: 'error', snapshot: { diagnostics: [{ kind: 'provider_http', code: 'network' }] } },
        ]);
        expect(usageWrites().at(-1)?.snapshot?.diagnostics?.[0]).not.toHaveProperty('retryAtMs');
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: null });
        const credentialReads = readCredential.mock.calls.length;
        for (let minute = 0; minute < 10; minute++) {
          now += pollIntervalMs;
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
        }
        expect(readCredential).toHaveBeenCalledTimes(credentialReads);
        expect(usageWrites()).toHaveLength(2);
        if (networkReconnect) {
          await writeFile(acknowledgementRelease, 'ready');
          coordinator.invalidateInventory({ resetQuotaSchedule: true });
          await coordinator.tickOnce();
          expect(readCredential).toHaveBeenCalledTimes(credentialReads + 1);
          expect(usageWrites()).toHaveLength(3);
          expect(committedSourceWrite).toMatchObject({ status: 'ok' });
          return;
        }
        manualRefreshRequested = true;
        coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
        await coordinator.tickOnce();
        expect(readCredential).toHaveBeenCalledTimes(credentialReads + 1);
        expect(usageWrites()).toHaveLength(3);
        return;
      }
      if (recoveryMode === 'quota_error_network') {
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: null });
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
        const readsBeforeReplacement = readCredential.mock.calls.length;
        profile.credentialRevision = 'csr_bcdefghijklmnopqrstuvw';
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: null });
        expect(readCredential.mock.calls.length).toBeGreaterThan(readsBeforeReplacement);
        expect(usageWrites()).toHaveLength(0);
        now += 60_000;
        manualRefreshRequested = true;
        coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 60_000 });
        expect(usageWrites()).toMatchObject([{ status: 'error', snapshot: {
          state: 'error_last_known_good', observedAtMs: previous.observedAtMs,
          diagnostics: [{ code: 'network', retryAtMs: now + 60_000 }],
        } }]);
        return;
      }
      if (recoveryMode.startsWith('quota_error')) {
        expect(schedule).toEqual({ nextAutomaticRunAfterMs: 120_000 });
        const writes = usageWrites();
        const lastErrorWrite = writes.at(-1);
        const errorSnapshot = lastErrorWrite?.snapshot ?? (lastErrorWrite?.sealedPayload && material
          ? openSealedProviderAccountUsageSnapshot({ material, sealed: lastErrorWrite.sealedPayload }) : null);
        expect(lastErrorWrite?.status).toBe('error');
        expect(errorSnapshot).toMatchObject({
          state: 'error_last_known_good',
          observedAtMs: recoveryMode === 'quota_error_cold' ? 0 : previous.observedAtMs,
          fetchedAtMs: recoveryMode === 'quota_error_cold' ? 0 : previous.fetchedAtMs,
          meters: recoveryMode === 'quota_error' ? previous.meters : [],
          diagnostics: [{ kind: 'provider_http', code: 'provider_backoff', status: 429,
            observedAtMs: now, retryAtMs: now + 120_000 }],
        });
        expect(JSON.stringify(writes)).not.toContain('private-token');
        if (recoveryMode === 'quota_error_cold') expect(writes[0]).toMatchObject({ status: 'unavailable',
          snapshot: { state: 'not_loaded', meters: [], fetchedAtMs: 0 } });
        const writeCount = writes.length;
        expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 120_000 });
        expect(writeProviderAccountUsage.mock.calls).toHaveLength(writeCount);
        if (recoveryMode.startsWith('quota_error_deferred_request')) {
          const retryAtMs = now + 120_000;
          const providerCalls = await readFile(quotaInvocationMarker, 'utf8');
          now += 1_000;
          manualRefreshRequested = true;
          coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 119_000 });
          expect(writeProviderAccountUsage.mock.calls.length).toBeGreaterThan(writeCount);
          const deferred = usageWrites().at(-1);
          const snapshot = deferred?.snapshot ?? (deferred?.sealedPayload && material
            ? openSealedProviderAccountUsageSnapshot({ material, sealed: deferred.sealedPayload }) : null);
          expect(snapshot).toMatchObject({ state: 'error_last_known_good',
            fetchedAtMs: previous.fetchedAtMs, observedAtMs: previous.observedAtMs,
            diagnostics: [{ code: 'provider_backoff', status: 429, observedAtMs: now, retryAtMs }] });
          expect(await readFile(quotaInvocationMarker, 'utf8')).toBe(providerCalls);
        }
        if (recoveryMode === 'quota_error') {
          const credentialReads = readCredential.mock.calls.length;
          coordinator.invalidateInventory();
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 120_000 });
          expect(readCredential).toHaveBeenCalledTimes(credentialReads);
          profile.status = 'refresh_failed_retryable';
          coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 120_000 });
          expect(readCredential).toHaveBeenCalledTimes(credentialReads);
          profile.credentialRevision = 'csr_bcdefghijklmnopqrstuvw';
          expect(await coordinator.tickOnce()).toEqual({ nextAutomaticRunAfterMs: 120_000 });
          expect(readCredential).toHaveBeenCalledTimes(credentialReads);
        }
        return;
      }

      expect(listScheduledAccounts).toHaveBeenCalledTimes(1);
      expect(readQuota).toHaveBeenCalledWith({
        token: 'happy-token',
        ref: profile.ref,
        requestPurpose: 'connected-accounts:quota-qualification',
        signal: undefined,
      });
      expect(readCredential).toHaveBeenCalled();
      expect(
        runtimeRegistry.activatedPluginIds.has(
          profile.ref.service.pluginId,
        ),
      ).toBe(true);
      expect(writeProviderAccountUsage).toHaveBeenCalledWith(expect.objectContaining({
        token: 'happy-token',
        material: admittedWriteMaterial,
        write: expect.objectContaining({
          source: {
            ref: profile.ref,
            bindingKind: 'account',
          },
          expectedCredentialRevision: profile.credentialRevision,
          expectedConfigurationRevision:
            profile.configurationRevision,
          payloadMode: accountMode === 'e2ee' ? 'sealed_account_scoped_v1' : 'plain_json_v1',
        }),
      }));
      const written = usageWrites()[0];
      if (accountMode === 'e2ee') expect(written?.sealedPayload?.subscription).toBeDefined();
      const writtenSnapshot = written?.snapshot ?? (written?.sealedPayload
        ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: written.sealedPayload })
        : null);
      expect(writtenSnapshot).toEqual(expect.objectContaining({
        providerId: serviceKey,
        subscription: expectedSubscription,
        accountSubject: { kind: 'providerSubject', id: 'provider-account-a' },
        accountLabel: 'Novel Work',
        meters: [expect.objectContaining({ meterId: recoveryMode === 'quota_family' ? 'codex_spark:primary' : 'monthly', used: 25, remaining: 75 })],
      }));
      expect(accountUsageStore.listSnapshots()).toEqual([
        expect.objectContaining({
          providerId:
            serviceKey,
          accountLabel: 'Novel Work',
          subscription: expectedSubscription,
        }),
      ]);
      if (recoveryMode.startsWith('discovery_inventory')) {
        const expectedRecovery = {
          recoveryCredits: { availableCount: 0, credits: [
            { id: 'grant-a', kind: 'usage_limit_reset', status: 'unknown', title: 'Saved reset', providerResetType: 'cedar_ember', expiresAtMs: now + 2000 },
            { id: 'spent', kind: 'usage_limit_reset', status: 'redeemed', redeemedAtMs: now - 100 },
          ] },
          recoveryCreditDetails: {
            'grant-a': { remainingCount: 2, appliesToProviderLimitIds: ['five_hour', 'seven_day'], unavailableReason: 'cooldown' },
            spent: { remainingCount: 0, appliesToProviderLimitIds: [], unavailableReason: 'consumed' },
          },
        };
        expect(writtenSnapshot).toMatchObject(expectedRecovery);
        expect(accountUsageStore.resolveBySource({ serviceId: serviceKey, profileId: 'account-a', bindingKind: 'profile' }))
          .toMatchObject(expectedRecovery);
        return;
      }
      if (recoveryMode === 'discovery_no_facet' || recoveryMode === 'discovery_unavailable' || recoveryMode === 'discovery_malformed') {
        expect(writtenSnapshot).not.toHaveProperty('recoveryCredits');
        expect(writtenSnapshot).not.toHaveProperty('recoveryCreditDetails');
        expect(accountUsageStore.listSnapshots()[0]).not.toHaveProperty('recoveryCredits');
        if (recoveryMode === 'discovery_no_facet') await expect(readFile(recoveryInvocationMarker)).rejects.toMatchObject({ code: 'ENOENT' });
        else await expect(readFile(recoveryInvocationMarker, 'utf8')).resolves.toBe('invoked');
        return;
      }
      if (recoveryMode === 'quota_family' || recoveryMode === 'unusable_spare') {
        const serviceId = serviceKey;
        await expect(coordinator.probeGroupQuotaSnapshots({
          serviceId, groupId: 'team', profileIds: recoveryMode === 'unusable_spare' ? ['dead', 'account-a'] : ['account-a'],
        })).resolves.toMatchObject({ status: 'complete', completedProfileCount: recoveryMode === 'unusable_spare' ? 2 : 1 });
        const snapshot = accountUsageStore.resolveBySource({ serviceId, profileId: 'account-a', bindingKind: 'group_member', groupId: 'team', groupGeneration: 4 });
        if (!snapshot) throw new Error('Expected the probed group quota snapshot');
        const healthyState = projectProviderAccountUsageSnapshotToAuthGroupRuntimeState(snapshot);
        if (!healthyState) throw new Error('Expected usable group quota evidence');
        if (recoveryMode === 'quota_family') {
          expect(snapshot.meters).toMatchObject([{ meterId: 'codex_spark:primary', providerLimitId: 'codex_spark' }]);
          const selection = selectConnectedServiceAuthGroupCandidate({
            nowMs: now, activeProfileId: null,
            policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, strategy: 'least_limited', quotaLimitSelection: { mode: 'selected', providerLimitIds: ['codex_spark'] } },
            members: [{ profileId: 'account-a', priority: 1, createdAtMs: 1, enabled: true }],
            memberStatesByProfileId: new Map([['account-a', healthyState]]),
          });
          expect(selection.selected).toMatchObject({ profileId: 'account-a', leastLimitedScore: 75 });
        } else {
          const current: ConnectedServiceAuthGroupSwitchState = {
            serviceId, groupId: 'team', activeProfileId: 'primary', generation: 4,
            policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, strategy: 'priority', autoSwitch: true },
            members: ['primary', 'dead', 'account-a'].map((profileId, priority) => ({ profileId, priority, createdAtMs: priority, enabled: true })),
            memberStatesByProfileId: new Map([
              ['primary', { credentialHealthStatus: 'connected', quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: now, effectiveRemainingPercent: 0, exhausted: true } }],
              ['dead', { credentialHealthStatus: 'needs_reauth' }],
              ['account-a', { ...healthyState, credentialHealthStatus: 'connected' }],
            ]),
          };
          const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
            leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
            nowMs: () => now,
            loadState: async () => current,
            probeQuotaSnapshotsForGroup: (input) => coordinator.probeGroupQuotaSnapshots(input),
            commitSwitch: async ({ toProfileId }) => ({ ...current, activeProfileId: toProfileId, generation: 5 }),
            applyGeneration: async () => ({ ok: true as const }),
          });
          await expect(switcher.switchBeforeTurn({
            serviceId, groupId: 'team', reason: 'usage_limit', observedProfileId: 'primary', allowCurrentProfileRetry: true,
          })).resolves.toMatchObject({
            status: 'switched', activeProfileId: 'account-a', generation: 5,
            diagnostics: { decisionTrace: { candidates: expect.arrayContaining([
              expect.objectContaining({ profileId: 'primary', decision: 'excluded', exclusionReason: 'quota_exhausted' }),
              expect.objectContaining({ profileId: 'dead', decision: 'excluded', exclusionReason: 'auth_invalid' }),
            ]) } },
          });
          await expect(coordinator.probeGroupQuotaSnapshots({ serviceId, groupId: 'team', profileIds: ['missing'] }))
            .resolves.toMatchObject({ status: 'incomplete', completedProfileCount: 0, reason: 'probe_unavailable' });
        }
        return;
      }
      const request = { serviceId: serviceKey, profileId: 'account-a', groupId: 'team',
        automaticResetContext: { groupId: 'team', providerLimitIds: recoveryMode === 'automatic_target_then_manual' || recoveryMode.startsWith('automatic_pending_') ? [] : ['monthly'], ...(recoveryMode === 'enumerated' ? { sessionId: 'session-a' } : {}) },
      } as const;
      const usageSource = { serviceId: request.serviceId, profileId: request.profileId, groupId: request.groupId };
      const consume = () => manual
        ? coordinator.consumeRecoveryCreditForProfile({ serviceId: ingressServiceId, profileId: request.profileId,
            idempotencyKey: 'manual-selected-reset', ...(recoveryMode === 'manual_selected' || recoveryMode === 'manual_not_available' ? { providerCreditId: 'later' } : recoveryMode === 'manual_missing' ? { providerCreditId: 'missing' } : {}) })
        : coordinator.consumeAvailableRecoveryCreditForProfile(recoveryMode === 'automatic_without_context_then_manual' ? { serviceId: request.serviceId, profileId: request.profileId, groupId: request.groupId } : request);
      if (recoveryMode === 'manual_stale_basis') {
        runtimeCurrent = false;
        await expect(consume()).resolves.toMatchObject({ ok: false });
        expect(accountUsageStore.resolveBySource({ serviceId: serviceKey, profileId: request.profileId, bindingKind: 'profile' }))
          .toMatchObject({ meters: [expect.objectContaining({ used: 25, remaining: 75 })] });
        return;
      }
      if (automaticLateAcknowledgement) {
        try {
          const first = await consume();
          expect(first).toMatchObject({ ok: false, errorCode: 'outcome_unknown', receipt: { providerCreditId: 'earliest', status: 'unknown_after_timeout' } });
          if (!first.receipt) throw new Error('Missing automatic recovery credit receipt');
          expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n');
          await writeFile(acknowledgementRelease, 'release');
          await vi.waitFor(async () => expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\nacknowledged'));
          // The entry uses the coordinator's original key. Current inventory no longer
          // offers the grant, so a replay cannot reach a second provider debit.
          const originalReceipt = first.receipt;
          await vi.waitFor(async () => {
            await expect(coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
              idempotencyKey: originalReceipt.idempotencyKey, providerCreditId: 'earliest',
            })).resolves.toMatchObject({ ok: true, receipt: { ...originalReceipt, status: 'consumed' } });
          });
          expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\nacknowledged');
        } finally {
          await writeFile(acknowledgementRelease, 'release');
        }
        return;
      }
      if (loopbackMode) {
        const env = createEnvKeyScope(['HAPPIER_DAEMON_HTTP_TIMEOUT']);
        env.patch({ HAPPIER_DAEMON_HTTP_TIMEOUT: '10000' });
        onTestFinished(env.restore);
        const oldClientTimeout = new AbortController();
        const realTimeout = AbortSignal.timeout.bind(AbortSignal);
        if (recoveryMode === 'manual_late_acknowledgement') {
          const clock = vi.spyOn(AbortSignal, 'timeout').mockImplementation(delay =>
            delay === 10_000 ? oldClientTimeout.signal : realTimeout(delay));
          onTestFinished(() => clock.mockRestore());
        }
        const { createDaemonControlApp } = await import('@/daemon/controlServer');
        const persistence = await import('@/persistence');
        const app = createDaemonControlApp({ getChildren: () => [], machineId: 'machine', controlToken: 'reset-test-token',
          stopSession: async () => ({ status: 'not_found' }),
          spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
          requestShutdown: () => {}, onHappySessionWebhook: () => {},
          handleConnectedServiceQuotaRecoveryCreditConsume: request => coordinator.consumeRecoveryCreditForProfile(request),
        });
        let socket: Socket | undefined;
        app.addHook('onRequest', (request, _reply, done) => { socket = request.raw.socket; done(); });
        try {
          const address = await app.listen({ host: '127.0.0.1', port: 0 });
          const daemonState = vi.spyOn(persistence, 'readDaemonState').mockResolvedValue({
            pid: process.pid, httpPort: Number(new URL(address).port), controlToken: 'reset-test-token',
            startedAt: Date.now(), startedWithCliVersion: '0.3.0',
          });
          onTestFinished(() => daemonState.mockRestore());
          let invoke: ((raw: unknown) => Promise<unknown>) | undefined;
          registerMachineConnectedServiceQuotaRpcHandlers({ rpcHandlerManager: {
            registerHandler: <TRequest, TResponse>(method: string, handler: RpcHandler<TRequest, TResponse>) => {
              if (method === RPC_METHODS.DAEMON_CONNECTED_SERVICE_QUOTA_RECOVERY_CREDIT_CONSUME) {
                invoke = async raw => await handler(raw as TRequest);
              }
            },
          } });
          if (!invoke) throw new Error('Missing recovery credit RPC');
          const invokeRecoveryCredit = invoke;
          const debit = { serviceId: serviceKey, profileId: request.profileId, idempotencyKey: 'confirmed-reset',
            ...(lateAcknowledgementAfterCheck ? { providerCreditId: 'earliest' } : {}) };
          const pending = invoke(debit);
          await vi.waitFor(async () => expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n'));
          if (recoveryMode === 'manual_late_acknowledgement') {
            oldClientTimeout.abort(new DOMException('The operation timed out', 'TimeoutError'));
            await writeFile(acknowledgementRelease, 'release');
            await expect(pending).resolves.toMatchObject({ ok: true, receipt: {
              status: 'consumed', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest',
            } });
          } else if (configuredLateAcknowledgement) {
            const receipt = { status: 'unknown_after_timeout', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest' };
            await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown', receipt });
            await expect(invoke({ ...debit, idempotencyKey: 'another-confirmation' })).resolves.toMatchObject({ ok: false, receipt });
            if (lateAcknowledgementAfterCheck) {
              const readsAfterAttempt = await readFile(recoveryInventoryReadMarker, 'utf8');
              now += 500;
              await writeFile(acknowledgementRelease, 'refresh');
              manualRefreshRequested = true;
              coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
              const check = coordinator.tickOnce();
              if (terminalErrorDuringCheck) {
                try {
                  await vi.waitFor(async () => expect(await readFile(quotaInvocationMarker, 'utf8')).toBe('read-pending'));
                  await writeFile(acknowledgementRelease, 'release');
                  await originalProviderEnded;
                } finally {
                  await writeFile(quotaInvocationMarker, 'read-released');
                  await check;
                }
              } else await check;
              expect((await readFile(recoveryInventoryReadMarker, 'utf8')).slice(readsAfterAttempt.length)).toBe('read\n');
              expect(usageWrites().at(-1)).toMatchObject({ snapshot: { fetchedAtMs: now,
                recoveryCredits: { credits: expect.arrayContaining([{ id: 'earliest', kind: 'usage_limit_reset',
                  status: 'available', expiresAtMs: now + 500 }]) } } });
              await expect(invoke({ ...debit, idempotencyKey: 'confirmed-grant-b', providerCreditId: 'later' }))
                .resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown', receipt });
              expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n');
              if (terminalErrorDuringCheck) {
                const readsBeforeFreshCheck = await readFile(recoveryInventoryReadMarker, 'utf8');
                now += 1;
                await writeFile(acknowledgementRelease, 'refresh');
                manualRefreshRequested = true;
                coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
                await coordinator.tickOnce();
                expect((await readFile(recoveryInventoryReadMarker, 'utf8')).slice(readsBeforeFreshCheck.length)).toBe('read\n');
                await expect(invoke(debit)).resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown',
                  receipt: { ...receipt, status: 'not_available' } });
                return;
              }
            }
            await writeFile(acknowledgementRelease, 'release');
            await vi.waitFor(async () => {
              await expect(invokeRecoveryCredit(debit)).resolves.toMatchObject({ ok: true, receipt: {
                status: 'consumed', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest',
              } });
            });
          } else {
            if (!socket) throw new Error('Missing issued loopback request');
            socket.destroy();
            await expect(pending).resolves.toMatchObject({ ok: false, errorCode: 'outcome_unknown', receipt: {
              status: 'unknown_after_timeout', idempotencyKey: 'confirmed-reset',
            } });
            await writeFile(acknowledgementRelease, 'release');
            await expect(invoke(debit)).resolves.toMatchObject({ ok: true, receipt: {
              status: 'consumed', idempotencyKey: 'confirmed-reset', providerCreditId: 'earliest',
            } });
          }
          expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n');
        } finally {
          await writeFile(acknowledgementRelease, 'release');
          await app.close();
        }
        return;
      }
      if (heldReconciliation) {
        const debit = { serviceId: serviceKey, profileId: request.profileId,
          providerCreditId: 'earliest', idempotencyKey: 'held-reconciliation' };
        const pending = coordinator.consumeRecoveryCreditForProfile(debit);
        let overlapping: typeof pending | undefined;
        try {
          await vi.waitFor(async () => expect(await readFile(quotaInvocationMarker, 'utf8')).toBe('reconciling'), { timeout: 3_000 });
          overlapping = coordinator.consumeRecoveryCreditForProfile(debit);
          await writeFile(acknowledgementRelease, 'release');
          await originalProviderEnded;
          await vi.waitFor(() => expect(quotaDiagnostics).toContainEqual(expect.objectContaining({
            reason: 'quota_fetch_timeout',
          })), { timeout: 3_000 });
          expect(usageWrites().at(-1)?.snapshot?.state).toBe('error_last_known_good');
          const confirmed = { ok: true, receipt: { status: 'consumed', providerCreditId: 'earliest', idempotencyKey: debit.idempotencyKey } };
          await expect(pending).resolves.toMatchObject(confirmed);
          await expect(overlapping).resolves.toMatchObject(confirmed);
          await expect(coordinator.consumeRecoveryCreditForProfile({ ...debit, providerCreditId: 'missing', idempotencyKey: 'new-request' }))
            .resolves.toMatchObject({ ok: false, receipt: { status: 'not_available', idempotencyKey: 'new-request' } });
          expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n');
        } finally {
          await writeFile(acknowledgementRelease, 'release');
          await writeFile(automaticRefusalRelease, 'release');
          await Promise.allSettled([pending, overlapping]);
        }
        return;
      }
      if (reconciliationMode) {
        const before = (await readFile(recoveryInventoryReadMarker, 'utf8').catch(() => '')).length;
        const first = await consume();
        expect(first).toMatchObject(recoveryMode === 'manual_reconcile_redeemed' || recoveryMode === 'manual_reconcile_absent'
          ? { ok: true, receipt: { status: 'already_consumed', providerCreditId: 'earliest' } }
          : { ok: false, errorCode: 'outcome_unknown', receipt: { status: 'unknown_after_timeout', providerCreditId: 'earliest' } });
        expect((await readFile(recoveryInventoryReadMarker, 'utf8')).slice(before)).toBe('read\nread\n');
        expect(await consume()).toEqual(first);
        if (reconcileActivePool) {
          expect(accountUsageStore.resolveBySource({ serviceId: serviceKey, profileId: request.profileId,
            bindingKind: 'group_member', groupId: 'group-1', groupGeneration: 4 })).toMatchObject({
            meters: [expect.objectContaining({ used: 0 })],
          });
          if (!lateDisposition) throw new Error('Missing the real consume recipient');
          // An out-of-contract JavaScript callback tests whether the coordinator
          // can downgrade a receipt once inventory has settled it.
          Reflect.apply(lateDisposition, undefined, ['unknown_after_timeout']);
          expect(await consume()).toEqual(first);
        }
        if (reconciliationRefresh) {
          if (lateUnknownBeforeInventory) {
            await originalProviderEnded;
            if (!lateDisposition) throw new Error('Missing the real consume recipient');
            // A JavaScript provider can report an uncertain outcome outside the typed callback contract.
            Reflect.apply(lateDisposition, undefined, ['unknown_after_timeout']);
          }
          now += recoveryMode === 'manual_reconcile_refresh_expired' ? 1_500 : 500;
          await writeFile(acknowledgementRelease, 'refresh');
          manualRefreshRequested = true;
          if (recoveryMode === 'manual_reconcile_refresh_absent') {
            // A new daemon has ordinary provider admission but no copy of the issuing daemon’s receipt.
            const restarted = createCoordinator(createProviderAccountUsageStore());
            onTestFinished(() => restarted.disposeInBandQuotaPersistence());
            const readsBeforeRestart = await readFile(recoveryInventoryReadMarker, 'utf8');
            restarted.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
            await restarted.tickOnce();
            expect((await readFile(recoveryInventoryReadMarker, 'utf8')).slice(readsBeforeRestart.length)).toBe('read\n');
            expect(usageWrites().at(-1)).toMatchObject({ snapshot: { fetchedAtMs: now,
              recoveryCredits: { availableCount: 1, credits: [expect.objectContaining({ id: 'later', status: 'available' })] } } });
            await expect(restarted.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
              idempotencyKey: 'manual-selected-reset', providerCreditId: 'earliest',
            })).resolves.toMatchObject({ ok: false, errorCode: 'connected_service_quota_recovery_credit_not_available',
              receipt: { providerCreditId: 'earliest', status: 'not_available' } });
            expect(await consume()).toEqual(first);
          }
          const readsAfterAttempt = await readFile(recoveryInventoryReadMarker, 'utf8');
          coordinator.invalidateInventory({ quotaRefreshRecordIds: [previous.recordId] });
          await coordinator.tickOnce();
          expect((await readFile(recoveryInventoryReadMarker, 'utf8')).slice(readsAfterAttempt.length)).toBe('read\n');
          const confirmed = recoveryMode === 'manual_reconcile_refresh_absent' || lateUnknownBeforeInventory;
          expect(usageWrites().at(-1)).toMatchObject({ snapshot: { fetchedAtMs: now,
            recoveryCredits: {
              availableCount: recoveryMode === 'manual_reconcile_refresh_available' ? 3 : 1,
              ...(lateUnknownBeforeInventory ? { credits: expect.arrayContaining([expect.objectContaining({ id: 'earliest', status: 'redeemed' })]) } : {}),
            } } });
          await expect(consume()).resolves.toMatchObject({ ok: confirmed,
            ...(!confirmed ? { errorCode: 'outcome_unknown' } : {}),
            receipt: { status: confirmed ? 'already_consumed' : 'not_available',
              providerCreditId: 'earliest', idempotencyKey: 'manual-selected-reset' },
          });
          // The profile hold is released. A separate request for a missing grant
          // can reach ordinary admission, which rejects it without another debit.
          await expect(coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
            idempotencyKey: 'new-confirmation', providerCreditId: 'missing' })).resolves.toMatchObject({ ok: false, receipt: {
              status: 'not_available', idempotencyKey: 'new-confirmation', providerCreditId: 'missing',
            } });
        }
        expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('debit\n');
        return;
      }
      if (recoveryMode === 'manual_persistence_failed') {
        writeProviderAccountUsage.mockRejectedValueOnce(new Error('Home unavailable after provider debit'));
        const first = await consume();
        expect(first).toMatchObject({ ok: false, receipt: { idempotencyKey: 'manual-selected-reset', status: 'consumed' } });
        expect(await consume()).toEqual(first);
        return;
      }
      if (recoveryMode.startsWith('automatic_pending_')) {
        const automaticPromise = consume();
        await vi.waitFor(async () => {
          expect(await readFile(recoveryInvocationMarker, 'utf8')).toBe('refusal-pending');
        });
        const secondPromise = recoveryMode === 'automatic_pending_then_manual'
          ? coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
              idempotencyKey: 'concurrent-manual-reset' })
          : coordinator.consumeAvailableRecoveryCreditForProfile({ ...request,
              automaticResetContext: { groupId: 'another-team', providerLimitIds: ['monthly'] } });
        await vi.waitFor(async () => {
          expect(await readFile(recoveryInvocationMarker, 'utf8')).toBe('read-while-refusal-pending');
        });
        await writeFile(automaticRefusalRelease, 'release');
        await expect(automaticPromise).resolves.toMatchObject({ ok: false, receipt: { status: 'nothing_to_reset' } });
        await expect(secondPromise).resolves.toMatchObject({ ok: true, receipt: { status: 'consumed' } });
        return;
      }
      if (recoveryMode.startsWith('automatic_')) {
        const automatic = await consume();
        expect(automatic).toMatchObject({ ok: false, receipt: { status: 'nothing_to_reset' } });
        if (!automatic.receipt) throw new Error('Expected the explicit no-effect receipt');
        await expect(coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
          idempotencyKey: automatic.receipt.idempotencyKey }))
          .resolves.toMatchObject({ ok: true, receipt: { status: 'consumed' } });
        return;
      }
      if (recoveryMode === 'manual_distinct' || recoveryMode === 'manual_same_selector' || recoveryMode === 'manual_aggregate_selected') {
        const firstPromise = coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
          idempotencyKey: 'first-observation', ...(recoveryMode === 'manual_aggregate_selected' ? {} : { providerCreditId: 'earliest' }) });
        // The provider's quota confirms the first debit while its acknowledgement
        // remains pending. The second request therefore genuinely overlaps it.
        await vi.waitFor(async () => {
          await coordinator.probeGroupQuotaSnapshots({ ...usageSource, profileIds: [request.profileId] });
          expect(accountUsageStore.resolveBySource({ ...usageSource, bindingKind: 'group_member', groupGeneration: 4 }))
            .toMatchObject({ meters: [expect.objectContaining({ used: 0 })] });
        });
        const secondPromise = coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
          idempotencyKey: 'second-observation', providerCreditId: recoveryMode === 'manual_distinct' ? 'later' : 'earliest' });
        const [first, second] = await Promise.all([firstPromise, secondPromise]);
        expect(first).toMatchObject({ ok: false, receipt: { providerCreditId: 'earliest', status: 'unknown_after_timeout' } });
        if (recoveryMode === 'manual_distinct') expect(second).toMatchObject({ ok: true, receipt: { providerCreditId: 'later', status: 'consumed' } });
        else expect(second).toEqual(first);
        return;
      }
      if (recoveryMode === 'manual_known_no_effect_error' || recoveryMode === 'manual_unknown_error' || recoveryMode === 'manual_predecessor_error') {
        const first = await consume();
        expect(first.ok).toBe(false);
        if (recoveryMode === 'manual_known_no_effect_error') {
          expect(first).toMatchObject({ errorCode: 'limit_time_unknown', error: 'No debit attempted' });
          expect(first).not.toHaveProperty('receipt');
          await expect(consume()).resolves.toMatchObject({ ok: true, receipt: { status: 'consumed' } });
        } else {
          expect(first).toMatchObject({ receipt: { status: 'unknown_after_timeout' } });
          await expect(coordinator.consumeRecoveryCreditForProfile({ serviceId: serviceKey, profileId: request.profileId,
            idempotencyKey: 'new-observation', providerCreditId: 'later' })).resolves.toEqual(first);
        }
        return;
      }
      if (recoveryMode === 'enumerated_no_expiry') {
        registerRunningPoolSession(coordinator);
        holdRecoveryGroupRead = true;
      }
      const firstPromise = consume();
      if (recoveryMode === 'enumerated_no_expiry') {
        try {
          await Promise.race([firstGroupRead.promise, firstPromise.then(result => {
            throw new Error(`Debit settled before reading group usage: ${result.ok ? 'ok' : result.errorCode}`);
          })]);
          await vi.waitFor(() => expect(refreshGroups).toEqual(new Set(['team', 'group-1'])));
        } finally {
          heldGroupRead.resolve();
        }
      }
      if (recoveryMode === 'aggregate_timeout') {
        // Observe the real plugin's debit through its quota leaf while its consume
        // response remains pending, then advance the canonical quota observation.
        await vi.waitFor(async () => {
          await coordinator.probeGroupQuotaSnapshots({ ...usageSource, profileIds: [request.profileId] });
          expect(accountUsageStore.resolveBySource({ ...usageSource, bindingKind: 'group_member', groupGeneration: 4 }))
            .toMatchObject({ meters: [expect.objectContaining({ used: 0 })] });
        });
        const source = { serviceId: request.serviceId, profileId: request.profileId, bindingKind: 'profile' as const };
        const previous = accountUsageStore.resolveBySource(source);
        if (!previous) throw new Error('Expected canonical quota source');
        accountUsageStore.recordSnapshot({ ...previous, fetchedAtMs: previous.fetchedAtMs + 1, observedAtMs: previous.observedAtMs + 1 }, { sources: [source] });
      }
      const [first, concurrent] = await Promise.all([
        firstPromise,
        consume(),
      ]);
      const ambiguous = recoveryMode === 'aggregate_timeout' || recoveryMode === 'aggregate_network';
      expect(first).toMatchObject(recoveryMode === 'read_failure'
        ? { ok: false }
        : ambiguous
        ? { ok: false, receipt: { status: 'unknown_after_timeout' } }
        : recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset' || recoveryMode === 'manual_not_available' || recoveryMode === 'manual_missing'
        ? { ok: false, receipt: { status: recoveryMode === 'manual_not_available' || recoveryMode === 'manual_missing' ? 'not_available' : recoveryMode } }
        : { ok: true, receipt: { status: recoveryMode === 'already_consumed' ? 'already_consumed' : 'consumed', ...(recoveryMode.startsWith('enumerated') ? { providerCreditId: 'earliest' } : {}) } });
      expect(concurrent).toEqual(first);
      if (recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset') {
        expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('1');
      }
      // Automatic no-effect receipts are deliberately not retained by the consume
      // owner (docs/plugin-platform.md, Connected Account refresh and quota identity).
      // Re-entering must reach the provider again without inventing a prior debit.
      const repeated = await consume();
      if (recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset') {
        expect(repeated).toMatchObject({ ok: false, errorCode: `connected_service_quota_recovery_credit_${recoveryMode}`, receipt: { status: recoveryMode } });
        expect(await readFile(recoveryConsumeMarker, 'utf8')).toBe('2');
      } else {
        expect(repeated).toEqual(first);
      }
      if (manual) expect(first.receipt).toMatchObject({ idempotencyKey: 'manual-selected-reset', providerCreditId: recoveryMode === 'manual_missing' ? 'missing' : expectedProviderCreditId });
      if (manual) expect(accountUsageStore.resolveBySource({ serviceId: request.serviceId, profileId: request.profileId, bindingKind: 'profile' })).toMatchObject({
        meters: [expect.objectContaining(recoveryMode === 'manual_missing' || recoveryMode === 'manual_not_available'
          ? { used: 25, remaining: 75 } : { used: 0, remaining: 100 })],
      });
      expect(notifications).toEqual(recoveryMode.startsWith('enumerated') || recoveryMode === 'aggregate'
        ? [{ ...request.automaticResetContext, serviceId: request.serviceId, profileId: request.profileId, receipt: first.receipt }]
        : []);
      await vi.waitFor(() => expect(pushDeliveries).toEqual(recoveryMode.startsWith('enumerated') || recoveryMode === 'aggregate'
        ? [expect.objectContaining({ serviceId: request.serviceId, groupId: 'team', profileId: 'account-a',
          recoveryReason: 'automatic_quota_reset', issueFingerprint: first.receipt?.idempotencyKey })]
        : []));
      if (ambiguous) {
        const source = { serviceId: request.serviceId, profileId: request.profileId, bindingKind: 'profile' as const };
        const previous = accountUsageStore.resolveBySource(source);
        if (!previous) throw new Error('Expected canonical quota source');
        accountUsageStore.recordSnapshot({ ...previous, fetchedAtMs: previous.fetchedAtMs + 1, observedAtMs: previous.observedAtMs + 1 }, { sources: [source] });
        expect(await coordinator.consumeAvailableRecoveryCreditForProfile(request)).toEqual(first);
      }
      if (recoveryMode === 'read_failure') expect(first).not.toHaveProperty('receipt');
      if (!manual && !ambiguous && recoveryMode !== 'read_failure') {
        expect(accountUsageStore.resolveBySource({ ...usageSource, bindingKind: 'group_member', groupGeneration: 4 })).toMatchObject({
          meters: [expect.objectContaining(recoveryMode === 'not_available' || recoveryMode === 'nothing_to_reset'
            ? { used: 25, remaining: 75 } : { used: 0, remaining: 100 })],
        });
      }
      for (const write of usageWrites()) {
        const snapshot = write.snapshot ?? (write.sealedPayload
          ? openSealedProviderAccountUsageSnapshot({ material: resolveCliAccountScopedCryptoMaterial(requireAccountEncryptionCredentials(credentials)), sealed: write.sealedPayload })
          : null);
        expect(snapshot?.subscription).toEqual(expectedSubscription);
        if (accountMode === 'e2ee') expect(write.sealedPayload?.subscription).toBeDefined();
      }
    } finally {
      clearActiveAccountSettingsSnapshot();
      if (previousAccountSnapshot) setActiveAccountSettingsSnapshot(previousAccountSnapshot);
      await groupTargetController?.shutdown();
      await runtimeRegistry.dispose();
      await Promise.all([
        rm(happyHomeDir, { recursive: true, force: true }),
        rm(pluginRoot, { recursive: true, force: true }),
      ]);
    }
  }, 60_000);

  it('suppresses predictive application for a novel qualified group before switch effects', async () => {
    const now = 1_000_000;
    const resetAtMs = now + 600_000;
    const credentialRevision = 'csr_abcdefghijklmnopqrstuv';
    const novelServiceId = 'acme.plugin/novel-service';
    const novelService = { pluginId: 'acme.plugin', localId: 'novel-service' } as const;
    const buildNovelProfile = (accountId: string): QualifiedConnectedAccountProfileV4 => ({
      ref: { service: novelService, accountId },
      status: 'connected',
      authenticationModeId: 'manual',
      revisionSemantics: 'revisioned',
      credentialRevision,
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: `provider-${accountId}` },
      displayName: `${accountId} novel`,
      scopes: [],
    });
    const primaryProfile = buildNovelProfile('primary');
    const backupProfile = buildNovelProfile('backup');
    const accountUsageStore = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const qualifiedGroup = (): QualifiedConnectedAccountGroupV4 => ({
      v: 1,
      ref: { service: novelService, groupId: 'group-1' },
      incarnation: 'qualified-group-novel',
      displayName: 'Novel',
      activeConnectedAccountId: 'primary',
      generation: 2,
      runtimeStateRevision: 0,
      policy: {
        ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
        autoSwitch: true,
        strategy: 'priority',
        cooldownMs: 500,
        softSwitchRemainingPercent: 15,
      },
      state: { v: 1 },
      members: ['primary', 'backup'].map((connectedAccountId, index) => ({
        v: 1,
        connectedAccountId,
        priority: index,
        enabled: true,
        state: {},
        createdAt: index + 1,
        updatedAt: index + 1,
      })),
      createdAt: 1,
      updatedAt: 2,
    });
    // Backup is written first so the active member's write is the one that settles the
    // group's account-usage evidence and emits the lifecycle edge.
    const listScheduledAccounts = vi.fn(async () => [backupProfile, primaryProfile]);
    const listGroupQuotaTargets = vi.fn(async (input: Readonly<{
      service: { pluginId: string; localId: string };
      groupId: string;
      accountIds?: ReadonlyArray<string>;
      signal: AbortSignal;
    }>) => {
      expect(input.service).toEqual(novelService);
      expect(input.groupId).toBe('group-1');
      // Plan 01H: the group inventory owner supplies actual members; the
      // coordinator does not expand every scheduled service profile first.
      expect(input.accountIds).toBeUndefined();
      expect(input.signal).toBeInstanceOf(AbortSignal);
      return [
        { profile: backupProfile, groupGeneration: 2 },
        { profile: primaryProfile, groupGeneration: 2 },
      ];
    });
    const fixture = await createQualifiedQuotaRuntimeFixture(primaryProfile, now, {
      profiles: [backupProfile, primaryProfile],
      quotaLimitsByProfileId: {
        backup: [{ id: 'monthly', used: 20, remaining: 80, resetsAtMs: resetAtMs }],
        primary: [{ id: 'monthly', used: 100, remaining: 0, resetsAtMs: resetAtMs }],
      },
    });
    const readGroup = vi.fn(async () => qualifiedGroup());
    const readQuota = vi.fn(async () => null);
    const writeProviderAccountUsage = vi.fn(async () => ({ success: true as const }));
    const onQuotaLifecycleTransition = vi.fn<ConnectedServiceQuotaLifecycleListener>(async () => {});
    const switchBeforeTurn = vi.fn(async () => ({ status: 'no_eligible_member' as const, groupExhausted: true }));
    const predictiveSwitchGuard = vi.fn(() => ({ status: 'suppress' as const, reason: 'predictive_soft_switch_restart_required' }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        getConnectedServiceAuthGroup: vi.fn(() => {
          throw new Error('legacy V3 group reader must not be called');
        }),
      } as unknown as QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      accountUsageStore,
      runtimeQuotaSnapshots,
      onQuotaLifecycleTransition,
      authGroupSwitchCoordinator: { switchBeforeTurn },
      predictiveSwitchGuard,
      groupSwitchCheckMinIntervalMs: 0,
      groupSwitchCheckJitterMs: 0,
      recordDiagnostic: (event: unknown) => diagnostics.push(event),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts,
        listGroupQuotaTargets,
        readGroup,
        readQuota,
        writeProviderAccountUsage,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    } as unknown as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      accountUsageStore: typeof accountUsageStore;
      onQuotaLifecycleTransition: typeof onQuotaLifecycleTransition;
    });
    coordinator.registerSpawnTarget({
      pid: 51,
      sessionId: 'session-novel',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'acme.plugin/novel-service': { source: 'connected', selection: 'group', groupId: 'group-1' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'acme.plugin/novel-service',
          groupId: 'group-1',
          activeProfileId: 'primary',
          fallbackProfileId: 'primary',
          generation: 2,
        }]),
      },
    });

    await coordinator.tickOnce();

    // The current qualified group target is resolved through the canonical runtime owner.
    expect(listGroupQuotaTargets).toHaveBeenCalledTimes(1);
    expect(listGroupQuotaTargets).toHaveBeenCalledWith({
      service: novelService,
      groupId: 'group-1',
      signal: expect.any(AbortSignal),
    });
    expect((await readFile(fixture.marker, 'utf8')).trim().split('\n').sort()).toEqual(['backup', 'primary']);

    // Canonical source linkage: the poll-written usage is resolvable under the qualified
    // group_member and profile sources, not just as an unlinked snapshot.
    const primaryRecord = accountUsageStore.resolveBySource({
      serviceId: novelServiceId,
      profileId: 'primary',
      bindingKind: 'group_member',
      groupId: 'group-1',
      groupGeneration: 2,
    });
    expect(primaryRecord).not.toBeNull();
    expect(primaryRecord?.meters[0]).toEqual(expect.objectContaining({ remainingPct: 0 }));
    expect(accountUsageStore.resolveBySource({
      serviceId: novelServiceId,
      profileId: 'backup',
      bindingKind: 'group_member',
      groupId: 'group-1',
      groupGeneration: 2,
    })).not.toBeNull();
    expect(accountUsageStore.resolveBySource({
      serviceId: novelServiceId,
      profileId: 'primary',
      bindingKind: 'profile',
    })).not.toBeNull();

    // The usable backup keeps the group out of exhaustion; its predictive guard still blocks application.
    expect(onQuotaLifecycleTransition).not.toHaveBeenCalled();
    // One live quota observation and one shared final group observation for
    // lifecycle reconstruction and soft-switch eligibility.
    expect(readGroup).toHaveBeenCalledTimes(2);

    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(predictiveSwitchGuard).toHaveBeenCalledWith({
      signal: undefined,
      sessionId: 'session-novel', serviceId: novelServiceId, groupId: 'group-1',
      activeProfileId: 'primary', reason: 'soft_threshold',
    });
    expect(diagnostics).toContainEqual(expect.objectContaining({
      event: 'quota_work_suppressed',
      phase: 'soft_switch',
      reason: 'predictive_soft_switch_restart_required',
    }));

    // No legacy burn lookup and no legacy V3 group read ever happens for the novel service.
  });

  it.each([
    {
      name: 'Codex legacy peer',
      serviceId: 'openai-codex' as const,
      pluginId: 'happier.agent.codex',
      localId: 'openai-codex',
      authenticationModeId: 'oauth',
      peerClass: 'revisioned_v2_v3' as const,
    },
    {
      name: 'Codex indeterminate peer',
      serviceId: 'openai-codex' as const,
      pluginId: 'happier.agent.codex',
      localId: 'openai-codex',
      authenticationModeId: 'oauth',
      peerClass: 'indeterminate' as const,
    },
    {
      name: 'Codex exact v0.2.1 peer',
      serviceId: 'openai-codex' as const,
      pluginId: 'happier.agent.codex',
      localId: 'openai-codex',
      authenticationModeId: 'oauth',
      peerClass: 'exact_v0_2_1' as const,
    },
  ])('leaves scalar discovery and quota acquisition idle for peer class $peerClass ($name)', async ({
    serviceId,
    pluginId,
    localId,
    authenticationModeId,
    peerClass,
  }) => {
    const now = 1_000_000;
    const profileId = 'work';
    const credentialRevision =
      'csr_0123456789ABCDEFGHJKMNPQRS';
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: {
        service: { pluginId, localId },
        accountId: profileId,
      },
      status: 'connected',
      authenticationModeId,
      revisionSemantics: 'revisioned',
      credentialRevision,
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: {
        accountId: `provider-${serviceId}`,
      },
      displayName: `${serviceId} work`,
      scopes: [],
    };
    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId,
      profileId,
      kind: 'oauth',
      expiresAt: now + 60_000,
      oauth: {
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId:
          profile.providerIdentity?.accountId ?? null,
        providerEmail: null,
      },
    });
    const invokeWithReceipt = vi.fn(async () => ({
      result: {
        observedAtMs: now,
        limits: [{
          id: 'weekly',
          used: 20,
          remaining: 80,
          resetsAtMs: now + 60_000,
        }],
      },
      basis: {
        credentialRevision,
        credentialConfigurationRevision: null,
        isCurrent: () => true,
      },
    }));
    const writeProviderAccountUsage = vi.fn(
      async () => ({ success: true as const }),
    );
    const qualifiedConnectedAccountRuntime = {
      resolvePeerClass: () => peerClass,
      establishedRuntimeOwner: { invokeWithReceipt },
      listScheduledAccounts: vi.fn(async () => [profile]),
      readQuota: vi.fn(async () => null),
      writeProviderAccountUsage,
    } as unknown as QualifiedConnectedAccountQuotaRuntime;
    const getConnectedServiceCredentialPlain = vi.fn(
      async () => ({
        content: { t: 'plain' as const, v: record },
        revisionSemantics: 'revisioned' as const,
        credentialRevision,
      }),
    );
    const listConnectedServiceProfiles = vi.fn(async () => ({
      serviceId,
      profiles: [{ profileId, status: 'connected' as const }],
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        listConnectedServiceProfiles,
        getAccountEncryptionMode:
          vi.fn(async () => 'plain' as const),
        getConnectedServiceQuotaSnapshotPlain:
          vi.fn(async () => null),
        getConnectedServiceQuotaSnapshotSealed:
          vi.fn(async () => null),
        getConnectedServiceCredentialPlain,
        getConnectedServiceCredentialSealed:
          vi.fn(async () => null),
      } as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: {
          type: 'legacy',
          secret: new Uint8Array(32).fill(9),
        },
      },
      now: () => now,
      randomBytes: (length) =>
        new Uint8Array(length).fill(7),
      accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime,
      quotaPersistenceMinFreshnessMs: 60_000,
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          [serviceId]: {
            source: 'connected',
            profileId,
          },
        },
      },
    });

    await coordinator.tickOnce();

    expect(listConnectedServiceProfiles).not.toHaveBeenCalled();
    expect(getConnectedServiceCredentialPlain).not.toHaveBeenCalled();
    expect(invokeWithReceipt).not.toHaveBeenCalled();
    expect(writeProviderAccountUsage).not.toHaveBeenCalled();
  });

  it('does not refresh or replace a corrupt retained quota response from Home', async () => {
    const now = 1_000_000;
    const { profile, qualifiedConnectedAccountRuntime } = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex', profileIds: ['work'],
    });
    const quotaResponse = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: { ref: profile.ref, content: { t: 'plain', v: { v: 999 } } },
    });
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now);
    const writeProviderAccountUsage = vi.fn<QualifiedProviderAccountUsageWriter>();
    const store = createProviderAccountUsageStore();
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null,
      },
      credentials: fixture.credentials,
      now: () => now,
      randomBytes,
      accountUsageStore: store,
      qualifiedConnectedAccountRuntime: {
        ...qualifiedConnectedAccountRuntime,
        resolvePeerClass: () => 'advertised_v4',
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: async () => [profile],
        writeProviderAccountUsage,
      },
    });

    await coordinator.tickOnce();

    expect(quotaResponse).toHaveBeenCalledWith(
      expect.stringContaining('/v4/connect/qualified/quotas?'),
      expect.any(Object),
    );
    expect(fixture.readCredential).not.toHaveBeenCalled();
    expect(writeProviderAccountUsage).not.toHaveBeenCalled();
    expect(store.listSnapshots()).toEqual([]);
  });

  it('records request-auth provider backoff in the existing quota binding backoff owner', async () => {
    const recordDiagnostic = vi.fn();
    const getConnectedServiceCredentialPlain = vi.fn(async () => {
      throw new Error('request-auth backoff should suppress credential access');
    });
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
        getConnectedServiceCredentialPlain,
        getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
        getConnectedServiceCredentialSealed: vi.fn(async () => null),
      } as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => 10_000,
      randomBytes: (length: number) => new Uint8Array(length),
      recordDiagnostic,
    });

    expect(coordinator.recordRequestAuthProviderBackoff({
      serviceId: 'openai-codex',
      profileId: 'work',
      groupId: 'team',
      groupGeneration: 7,
      limitCategory: 'rate_limit',
      quotaScope: 'provider',
      retryAfterMs: 2_500,
      resetAtMs: null,
      providerCode: 'provider_rate_limit',
    })).toEqual({
      status: 'recorded',
      consecutiveFailures: 1,
      nextAllowedAtMs: 12_500,
    });
    expect(recordDiagnostic).toHaveBeenCalledWith({
      event: 'quota_work_suppressed',
      phase: 'probe_group',
      reason: 'request_auth_provider_backoff',
      retryAfterMs: 2_500,
      serviceId: 'openai-codex',
      groupId: 'team',
      activeProfileId: 'work',
      decisionTrace: {
        groupGeneration: 7,
        limitCategory: 'rate_limit',
        quotaScope: 'provider',
        providerCode: 'provider_rate_limit',
        nextAllowedAtMs: 12_500,
      },
    });

    await coordinator.probeGroupQuotaSnapshots({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileIds: ['work'],
    });
    expect(getConnectedServiceCredentialPlain).not.toHaveBeenCalled();
  });

  it('reuses the acquisition cadence after consecutive failures without a private delay ladder', () => {
    const coordinator = createQuotaCoordinatorFixture({
      api: {} as QuotaApi,
      credentials: { token: 'happy-token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) } },
      now: () => 10_000,
      randomBytes: (length) => new Uint8Array(length),
      probeIntervalMs: 17_000,
    });
    for (let failure = 1; failure <= 35; failure++) {
      expect(coordinator.recordRequestAuthProviderBackoff({
        serviceId: 'openai-codex', profileId: 'work', groupId: null, groupGeneration: null,
        limitCategory: 'rate_limit', quotaScope: 'provider',
        retryAfterMs: null, resetAtMs: null, providerCode: null,
      })).toMatchObject({ consecutiveFailures: failure, nextAllowedAtMs: 27_000 });
    }
    expect(coordinator.recordRequestAuthProviderBackoff({
      serviceId: 'openai-codex', profileId: 'work', groupId: null, groupGeneration: null,
      limitCategory: 'rate_limit', quotaScope: 'provider',
      retryAfterMs: 2_500, resetAtMs: null, providerCode: null,
    })).toMatchObject({ nextAllowedAtMs: 12_500 });
  });

  it('keeps qualified request-auth provider backoff until absent inventory confirms retirement after its deadline', async () => {
    let now = 10_000;
    const profile = {
      ref: {
        service: {
          pluginId: 'acme.novel.accounts',
          localId: 'subscription',
        },
        accountId: 'primary',
      },
      status: 'connected',
      authenticationModeId: 'manual',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv',
      configurationReady: true,
      configurationRevision: null,
      displayName: 'Primary',
      scopes: [],
    } satisfies QualifiedConnectedAccountProfileV4;
    const listScheduledAccounts = vi.fn(async () => [profile]);
    const fixture = await createQualifiedQuotaRuntimeFixture(profile, now);
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      } as unknown as QuotaApi,
      credentials: fixture.credentials,
      now: () => now,
      randomBytes: (length) => new Uint8Array(length),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts,
      },
    });

    const recordBackoff = () => coordinator.recordQualifiedRequestAuthProviderBackoff({
      account: profile.ref,
      groupId: null,
      groupGeneration: null,
      limitCategory: 'rate_limit',
      quotaScope: 'provider',
      retryAfterMs: 2_500,
      resetAtMs: null,
      providerCode: 'provider_rate_limit',
    });
    expect(recordBackoff()).toEqual({
      status: 'recorded',
      consecutiveFailures: 1,
      nextAllowedAtMs: 12_500,
    });

    await coordinator.tickOnce();

    expect(listScheduledAccounts).toHaveBeenCalledOnce();
    expect(fixture.readCredential).not.toHaveBeenCalled();
    await expect(readFile(fixture.marker)).rejects.toMatchObject({ code: 'ENOENT' });

    listScheduledAccounts.mockResolvedValue([]);
    await coordinator.tickOnce();
    expect(recordBackoff()).toMatchObject({ consecutiveFailures: 2, nextAllowedAtMs: 12_500 });

    now = 12_500;
    listScheduledAccounts.mockRejectedValueOnce(new Error('inventory unavailable'));
    await coordinator.tickOnce();
    expect(recordBackoff()).toMatchObject({ consecutiveFailures: 3, nextAllowedAtMs: 15_000 });

    now = 15_000;
    await coordinator.tickOnce();
    expect(recordBackoff()).toMatchObject({ consecutiveFailures: 1, nextAllowedAtMs: 17_500 });
  });

  it('uses one aggregate probe deadline and starts no later profile work after it expires', async () => {
    vi.useFakeTimers();
    const startedProfileIds: string[] = [];
    const abortedProfileIds: string[] = [];
    const buildProbeProfile = (accountId: string): QualifiedConnectedAccountProfileV4 => ({
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId },
      status: 'connected',
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: `acct-${accountId}` },
      displayName: accountId,
      scopes: [],
    });
    const probeProfiles = ['primary', 'backup'].map(buildProbeProfile);
    const accountUsageStore = createProviderAccountUsageStore();
    const listGroupQuotaTargets = vi.fn(async (input: Readonly<{
      service: { pluginId: string; localId: string };
      groupId: string;
      accountIds: ReadonlyArray<string>;
      signal: AbortSignal;
    }>) => {
      expect(input.service).toEqual(CODEX_QUALIFIED_SERVICE);
      expect(input.groupId).toBe('team');
      expect(new Set(input.accountIds)).toEqual(new Set(['primary', 'backup']));
      return probeProfiles.map((profile) => ({ profile, groupGeneration: 7 }));
    });
    const invokeWithReceipt = vi.fn(async (input: Readonly<{
      account: QualifiedConnectedAccountProfileV4['ref'];
      operation: { kind: string };
      signal?: AbortSignal;
    }>) => {
      expect(input.operation).toEqual({ kind: 'quota' });
      startedProfileIds.push(input.account.accountId);
      return await new Promise<never>((_resolve, reject) => {
        input.signal?.addEventListener('abort', () => {
          abortedProfileIds.push(input.account.accountId);
          reject(input.signal?.reason);
        }, { once: true });
      });
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => Date.now(),
      randomBytes: (length: number) => new Uint8Array(length),
      fetchTimeoutMs: 50,
      runtimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      accountUsageStore,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: { invokeWithReceipt },
        listScheduledAccounts: vi.fn(async () => []),
        listGroupQuotaTargets,
        readQuota: async () => null,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });

    const probe = coordinator.probeGroupQuotaSnapshots({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileIds: ['primary', 'backup'],
    });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(50);

    await expect(probe).resolves.toEqual({
      status: 'incomplete',
      requestedProfileCount: 2,
      completedProfileCount: 0,
      reason: 'deadline_exceeded',
    });
    expect(startedProfileIds).toEqual(['primary', 'backup']);
    expect(abortedProfileIds).toEqual(['primary', 'backup']);
  });

  it('completes a large qualified group probe within one shared deadline using bounded concurrency', async () => {
    const profileIds = Array.from({ length: 13 }, (_, index) => `profile-${index + 1}`);
    const probeProfiles = profileIds.map((accountId): QualifiedConnectedAccountProfileV4 => ({
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId },
      status: 'connected',
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: `acct-${accountId}` },
      displayName: accountId,
      scopes: [],
    }));
    let activeInvocations = 0;
    let maxActiveInvocations = 0;
    const pendingInvocations = new Map<string, () => void>();
    const invokeWithReceipt = vi.fn((input: Readonly<{
      account: QualifiedConnectedAccountProfileV4['ref'];
      signal?: AbortSignal;
    }>) => new Promise((resolve) => {
      activeInvocations += 1;
      maxActiveInvocations = Math.max(maxActiveInvocations, activeInvocations);
      pendingInvocations.set(input.account.accountId, () => {
        pendingInvocations.delete(input.account.accountId);
        activeInvocations -= 1;
        resolve({
          result: {
            observedAtMs: Date.now(),
            limits: [{ id: 'weekly', used: 20, remaining: 80, resetsAtMs: Date.now() + 60_000 }],
          },
          basis: {
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
            credentialConfigurationRevision: null,
            isCurrent: () => !input.signal?.aborted,
          },
        });
      });
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      } as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => 1_000_000,
      randomBytes: (length: number) => new Uint8Array(length),
      fetchTimeoutMs: 60_000,
      accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: { invokeWithReceipt },
        listScheduledAccounts: vi.fn(async () => []),
        listGroupQuotaTargets: vi.fn(async () => probeProfiles.map((profile) => ({
          profile,
          groupGeneration: 7,
        }))),
        readQuota: async () => null,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });

    const probe = coordinator.probeGroupQuotaSnapshots({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileIds,
    });
    await vi.waitFor(() => expect([...pendingInvocations.keys()]).toEqual(profileIds.slice(0, 4)));
    let resolvedInvocationCount = 0;
    while (resolvedInvocationCount < profileIds.length) {
      await vi.waitFor(() => expect(pendingInvocations.size).toBeGreaterThan(0));
      const currentBatch = [...pendingInvocations.values()];
      expect(currentBatch.length).toBeGreaterThan(0);
      resolvedInvocationCount += currentBatch.length;
      currentBatch.forEach((resolve) => resolve());
    }

    await expect(probe).resolves.toEqual({
      status: 'complete',
      requestedProfileCount: 13,
      completedProfileCount: 13,
      readProfileCount: 13,
    });
    expect(invokeWithReceipt).toHaveBeenCalledTimes(13);
    expect(maxActiveInvocations).toBeGreaterThan(1);
    expect(maxActiveInvocations).toBeLessThanOrEqual(4);
  });

  function createJwtWithSub(sub: string, marker: string): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub, marker })).toString('base64url');
    return `${header}.${payload}.signature`;
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });


  it.each([
    [
      'legacy-unfenced',
      {
        revisionSemantics: 'legacy_unfenced' as const,
        credentialRevision: null,
      },
    ],
    ['missing revision semantics', {}],
  ] as const)(
    'keeps %s credentials out of quota fetch and persistence authority',
    async (_case, revisionBoundary) => {
    const now = 1_000_000;
    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId: 'openai-codex',
      profileId: 'work',
      kind: 'oauth',
      expiresAt: now + 60_000,
      oauth: {
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId: 'acct',
        providerEmail: null,
      },
    });
    const registerProviderAccountUsageSnapshotPlain = vi.fn();
    const getConnectedServiceQuotaSnapshotPlain = vi.fn(async () => null);
    const acquireConnectedServiceRefreshLease = vi.fn(async () => ({
      acquired: true,
      leaseUntil: now + 30_000,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        getConnectedServiceQuotaSnapshotPlain,
        getConnectedServiceCredentialPlain: vi.fn(async () => ({
          content: { t: 'plain' as const, v: record },
          ...revisionBoundary,
        })),
        getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
        getConnectedServiceCredentialSealed: vi.fn(async () => null),
        registerProviderAccountUsageSnapshotPlain,
        registerProviderAccountUsageSnapshotSealed: vi.fn(),
        acquireConnectedServiceRefreshLease,
      } as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: {
          type: 'legacy',
          secret: new Uint8Array(32).fill(9),
        },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': {
            source: 'connected',
            profileId: 'work',
          },
        },
      },
    });

    await coordinator.tickOnce();

    expect(registerProviderAccountUsageSnapshotPlain).not.toHaveBeenCalled();
    expect(getConnectedServiceQuotaSnapshotPlain).not.toHaveBeenCalled();
    expect(acquireConnectedServiceRefreshLease).not.toHaveBeenCalled();
    },
  );

  it('defers in-band durable persistence while account mode is unknown', async () => {
    const now = 1_000_000;
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'unknown' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
    });

    const result = await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: null,
        accountLabel: null,
        meters: [],
      },
    });

    expect(result).toEqual({ status: 'enqueued', enqueue: 'accepted' });
    await (coordinator as any).flushInBandQuotaPersistence(100);
  });

  it('suppresses in-band quota snapshots whose embedded service id does not match the write key', async () => {
    const now = 1_000_000;
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
      registerProviderAccountUsageSnapshotPlain: vi.fn(async () => {}),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      runtimeQuotaSnapshots,
    });

    await expect(coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: null,
        accountLabel: null,
        meters: [],
      },
    })).resolves.toEqual({ status: 'suppressed', reason: 'service_id_mismatch' });
    await coordinator.flushInBandQuotaPersistence(1_000);
    expect(runtimeQuotaSnapshots.buildMemberStates({
      serviceId: 'openai-codex',
      groupId: 'group-1',
      capturedAtMs: now,
    }).size).toBe(0);
  });

  it('suppresses unchanged in-band quota snapshots after the cadence window when the material is identical', async () => {
    let now = 1_000_000;
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });
    const firstFetchedAt = now;
    const makeSnapshot = (fetchedAt: number): ConnectedServiceQuotaSnapshotV1 => ({
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'work',
      fetchedAt,
      staleAfterMs: 300_000,
      planLabel: 'pro',
      accountLabel: null,
      meters: [{
        meterId: 'primary',
        label: 'Primary',
        used: 50,
        limit: 100,
        unit: 'requests',
        utilizationPct: 50,
        remainingPct: 50,
        resetsAt: 10_000,
        status: 'ok',
        details: {},
      }],
    });

    await expect(coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: makeSnapshot(firstFetchedAt),
    })).resolves.toEqual({ status: 'enqueued', enqueue: 'accepted' });
    await coordinator.flushInBandQuotaPersistence(1_000);

    now += 6_000;
    await expect(coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: makeSnapshot(firstFetchedAt),
    })).resolves.toEqual({ status: 'suppressed', reason: 'unchanged_fresh' });
    await coordinator.flushInBandQuotaPersistence(1_000);

    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(1);
  });


  it('moves in-band quota persistence to the hydrated account scope after credentials gain a JWT', async () => {
    let now = 1_000_000;
    const credentials: Credentials = {
      token: '',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });
    const makeSnapshot = (fetchedAt: number): ConnectedServiceQuotaSnapshotV1 => ({
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'work',
      fetchedAt,
      staleAfterMs: 300_000,
      planLabel: 'pro',
      accountLabel: null,
      meters: [{
        meterId: 'primary',
        label: 'Primary',
        used: 50,
        limit: 100,
        unit: 'requests',
        utilizationPct: 50,
        remainingPct: 50,
        resetsAt: 10_000,
        status: 'ok',
        details: {},
      }],
    });

    await expect(coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: makeSnapshot(now),
    })).resolves.toEqual({ status: 'enqueued', enqueue: 'accepted' });
    await coordinator.flushInBandQuotaPersistence(1_000);

    credentials.token = createJwtWithSub('quota-account', 'hydrated');
    now += 1_000;

    await expect(coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: makeSnapshot(now),
    })).resolves.toEqual({ status: 'enqueued', enqueue: 'accepted' });
    await coordinator.flushInBandQuotaPersistence(1_000);

    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(2);
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenLastCalledWith(expect.objectContaining({
      write: expect.objectContaining({ payloadMode: 'plain_json_v1' }),
    }));
  });

  it('does not pause same-fingerprint in-band persistence after account mode recovers', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const now = 1_000_000;
    let modeUnavailable = true;
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => {
        if (modeUnavailable) throw new Error('mode unavailable');
        return 'plain' as const;
      }),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      quotaPersistenceMinIntervalMs: 0,
      quotaPersistenceFailureBackoffBaseMs: 10,
      quotaPersistenceFailureBackoffMaxMs: 10,
      quotaPersistenceFailureBackoffJitterRatio: 0,
      quotaPersistenceMaxConsecutiveFailures: 1,
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });
    const snapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'work',
      fetchedAt: now,
      staleAfterMs: 300_000,
      planLabel: 'pro',
      accountLabel: null,
      meters: [],
    };

    await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot,
    });
    const failedFlush = coordinator.flushInBandQuotaPersistence(1);
    await vi.advanceTimersByTimeAsync(1);
    await failedFlush;

    modeUnavailable = false;
    const resumed = await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot,
    });
    expect(resumed.status).toBe('enqueued');
    const recoveryFlush = coordinator.flushInBandQuotaPersistence(100);
    await vi.advanceTimersByTimeAsync(100);
    await recoveryFlush;

    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(1);
  });

  it.each(['ownership_unproven', 'binding_unavailable', 'permission_denied'] as const)('recovers the same legacy in-band material after a typed %s refusal without automatic retries', async (reason) => {
    const now = 1_000_000;
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ status: 404, data: {} });
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({ serviceId: 'openai-codex', profileIds: ['work'] });
    if (reason === 'permission_denied') {
      legacyV4.writeProviderAccountUsage.mockRejectedValueOnce(createHttpStatusError(401, 'Access denied', reason));
    } else {
      legacyV4.writeProviderAccountUsage.mockResolvedValueOnce({ success: true, source: { status: 'skipped', reason } });
    }
    legacyV4.writeProviderAccountUsage.mockResolvedValue({ success: true, source: { status: 'linked' } });
    const serverWorkScheduler = createDaemonServerWorkScheduler({
      budget: createDaemonServerWorkBudget({ maxConcurrentWrites: 1 }), now: () => now,
    });
    const coordinator = createQuotaCoordinatorFixture({
      api: { getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null } satisfies QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now, randomBytes: length => new Uint8Array(length),
      quotaPersistenceMinIntervalMs: 0, serverWorkScheduler,
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });
    const snapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1, serviceId: 'openai-codex', profileId: 'work', fetchedAt: 0,
      staleAfterMs: 300_000, planLabel: null, accountLabel: null,
      meters: [{ meterId: 'weekly', label: 'Weekly', used: 25, limit: 100, remaining: 75,
        unit: 'count', utilizationPct: 25, resetsAt: now + 60_000, status: 'ok', details: {} }],
    };
    const observation = { serviceId: 'openai-codex' as const, profileId: 'work', snapshot };
    try {
      await coordinator.recordInBandQuotaSnapshot({ ...observation, acquiredAtMs: now });
      await coordinator.flushInBandQuotaPersistence(1_000);
      expect(serverWorkScheduler.getSnapshot().purposes.connectedServiceQuotaPersistence.counters)
        .toMatchObject({ written: 0, failed: 1, retried: 0 });
      expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(1);
      expect(await coordinator.recordInBandQuotaSnapshot({ ...observation, acquiredAtMs: now })).toMatchObject({ status: 'enqueued' });
      await coordinator.flushInBandQuotaPersistence(1_000);
      expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(2);
      expect(legacyV4.writeProviderAccountUsage.mock.lastCall?.[0].write).toMatchObject({
        fetchedAt: now, snapshot: { state: 'loaded_data', observedAtMs: now, fetchedAtMs: now },
      });
      expect(await coordinator.recordInBandQuotaSnapshot({ ...observation, acquiredAtMs: now }))
        .toEqual({ status: 'suppressed', reason: 'unchanged_fresh' });
    } finally { coordinator.disposeInBandQuotaPersistence(); get.mockRestore(); }
  });

  it('refreshes account mode at in-band flush time before choosing quota storage mode', async () => {
    const now = 1_000_000;
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    const api = {
      getAccountEncryptionMode: vi.fn()
        .mockResolvedValueOnce('plain' as const)
        .mockResolvedValueOnce('e2ee' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    await expect(resolveConnectedServiceAccountMode(api)).resolves.toBe('plain');

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });

    await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: 'Pro',
        accountLabel: null,
        meters: [],
      },
    });

    await (coordinator as any).flushInBandQuotaPersistence(100);

    expect((api as any).getAccountEncryptionMode).toHaveBeenCalledTimes(2);
    // The e2ee flush seals the PAU payload into the same canonical V4 write DTO.
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(1);
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledWith(expect.objectContaining({
      token: 'happy-token',
      write: expect.objectContaining({
        payloadMode: 'sealed_account_scoped_v1',
        sealedPayload: expect.objectContaining({
          format: 'account_scoped_v1',
          ciphertext: expect.any(String),
        }),
      }),
    }));
  });

  it('does not double-count server-work retries for failed in-band quota writes', async () => {
    const now = 1_000_000;
    const serverWorkScheduler = createDaemonServerWorkScheduler({
      budget: createDaemonServerWorkBudget({ maxConcurrentWrites: 1 }),
      now: () => now,
    });
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    legacyV4.writeProviderAccountUsage.mockRejectedValue(
      createHttpStatusError(503, 'server unavailable'),
    );
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      serverWorkScheduler,
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0]);

    await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: null,
        accountLabel: null,
        meters: [],
      },
    });

    await (coordinator as any).flushInBandQuotaPersistence(100);

    expect(serverWorkScheduler.getSnapshot().purposes.connectedServiceQuotaPersistence.counters).toMatchObject({
      accepted: 1,
      failed: 1,
      retried: 1,
    });
  });

  it('coalesces in-band quota snapshots and writes the latest payload on flush', async () => {
    let now = 1_000_000;
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now + 1,
      randomBytes: (length: number) => randomBytes(length),
      quotaPersistenceMinIntervalMs: 5_000,
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0]);

    expect(await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: null,
        accountLabel: null,
        meters: [],
      },
    })).toEqual({ status: 'enqueued', enqueue: 'accepted' });
    now += 1;
    expect(await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
      serviceId: 'openai-codex',
      profileId: 'work',
      snapshot: {
        v: 1,
        serviceId: 'openai-codex',
        profileId: 'work',
        fetchedAt: now,
        staleAfterMs: 300_000,
        planLabel: 'Pro',
        accountLabel: null,
        meters: [],
      },
    })).toEqual({ status: 'enqueued', enqueue: 'coalesced' });
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(0);
    await coordinator.flushInBandQuotaPersistence(100);
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(1);
    expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledWith(expect.objectContaining({
      token: 'happy-token',
      write: expect.objectContaining({
        payloadMode: 'plain_json_v1',
        snapshot: expect.objectContaining({ fetchedAtMs: now, planLabel: 'Pro' }),
        metadata: expect.objectContaining({ materialFingerprint: expect.any(String) }),
      }),
    }));
  });

  it.each(['empty', 'static', 'opted-in reset', 'opted-in encrypted reset'] as const)(
    'admits quota storage only for inventory work due within an idle minute (%s)', async (scenario) => {
      let now = 1_000_000;
      const resetAt = now + 60_000;
      const optedIn = scenario.startsWith('opted-in');
      const material = scenario === 'opted-in encrypted reset' ? { type: 'legacy' as const, secret: new Uint8Array(32).fill(17) } : null;
      const profile: QualifiedConnectedAccountProfileV4 = {
        ref: { service: { pluginId: 'example.idle-quota', localId: 'account' }, accountId: 'work' },
        kind: 'token', status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_abcdefghijklmnopqrstuv', configurationRevision: null, configurationReady: true,
        providerIdentity: { accountId: 'provider-account' }, scopes: [],
      };
      const fixture = await createQualifiedQuotaRuntimeFixture(profile, now);
      const recordKey = { providerId: buildQualifiedPluginContributionKey(profile.ref.service),
        accountSubjectId: 'provider-account', subjectKind: 'account' as const, quotaScope: 'account' as const };
      const recordId = buildProviderAccountUsageRecordId(recordKey);
      const retained: ProviderAccountUsageSnapshotV1 = {
        v: 1, recordId, recordKey, providerId: recordKey.providerId,
        accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId },
        observedAtMs: now, fetchedAtMs: now, staleAfterMs: 120_000, source: 'providerHttp',
        confidence: 'confirmed', state: 'loaded_data',
        meters: [{ meterId: 'weekly', label: 'Weekly', used: 25, remaining: 75, limit: 100,
          utilizationPct: 25, unit: 'requests', resetsAt: resetAt, status: 'ok', details: {} }],
      };
      const credentials = { ...fixture.credentials, encryption: material };
      const sealed = material ? sealProviderAccountUsageSnapshot({ writePolicy: predecessorUsageWritePolicy,
        material, snapshot: retained, randomBytes }) : null;
      const calls: string[] = [];
      const inventory = createDaemonConnectedAccountPurposeBindingRuntime({
        reloadController: fixture.reloadController, establishedRuntimeOwner: fixture.owner,
        resolveQualifiedConnectedAccountV4Support: () => 'advertised',
        qualifiedApi: {
          listAccounts: (service, signal) => listQualifiedConnectedAccountsV4({ token: fixture.credentials.token, service, signal }),
          listAccountsForServices: (services, signal) => listQualifiedConnectedAccountsV4({ token: fixture.credentials.token, services, signal }),
          listGroups: async () => ({ groups: [] }), readGroup: async () => null,
        },
      });
      const getAccountEncryptionMode = vi.fn(async () => { calls.push('storage'); return material ? 'e2ee' as const : 'plain' as const; });
      const isAccountRuntimeCurrent = vi.fn(async () => { calls.push('runtime'); return true; });
      const readQuota = vi.fn(async () => {
        calls.push('quota');
        return { ref: profile.ref,
          sourceResolution: { source: { ref: profile.ref, bindingKind: 'account' as const }, recordId,
            providerAccountId: recordKey.accountSubjectId, fetchedAt: retained.fetchedAtMs, staleAfterMs: retained.staleAfterMs },
          content: sealed ? { t: 'encrypted' as const, c: sealed.ciphertext, subscription: sealed.subscription }
            : { t: 'plain' as const, v: projectProviderAccountUsageSnapshotToQualifiedConnectedAccountQuotaSnapshotV4({ snapshot: retained, ref: profile.ref }) },
          metadata: { fetchedAt: retained.fetchedAtMs, staleAfterMs: retained.staleAfterMs, status: 'ok' as const } };
      });
      const write = vi.fn(async () => ({ success: true as const }));
      const home = vi.spyOn(axios, 'get').mockImplementation(async url => {
        const path = new URL(String(url)).pathname;
        if (path === '/v4/connect/qualified/accounts') {
          calls.push('inventory');
          return { status: 200, data: { service: profile.ref.service, accounts: scenario === 'empty' ? [] : [profile] } };
        }
        if (path === '/v4/connect/qualified/provider-account-usage/day-summaries') {
          return { status: 200, data: { summaries: [], missingDays: [] } };
        }
        throw new Error(`Unexpected quota read: ${path}`);
      });
      onTestFinished(() => home.mockRestore());
      const quota = createQuotaCoordinatorFixture({
        api: { getAccountEncryptionMode, getConnectedServiceQuotaSnapshotSealed: async () => null,
          getConnectedServiceCredentialSealed: async () => null },
        credentials, now: () => now, randomBytes,
        readUsageQuotaNotifications: () => accountSettingsParse({
          usageQuotaNotificationsV1: { reset: optedIn },
        }).usageQuotaNotificationsV1,
        qualifiedConnectedAccountRuntime: {
          resolvePeerClass: () => 'advertised_v4', establishedRuntimeOwner: fixture.owner,
          listScheduledAccounts: (_service, signal) => inventory.listCoordinatorAccounts(signal, profile.ref.service),
          resolveUsageIdentity: fixture.resolveUsageIdentity, readQuota, writeProviderAccountUsage: write,
        },
      });
      onTestFinished(() => quota.disposeInBandQuotaPersistence());
      const coordinator = createConnectedServiceQuotaLoopCoordinator({ coordinator: quota, isAccountRuntimeCurrent });
      const first = await coordinator.tickOnce();
      expect(first.nextAutomaticRunAfterMs).toBe(optedIn ? 60_000 : null);
      calls.length = 0;
      write.mockClear();
      // An unrelated wake one second into the observed minute must make no currentness/storage reads.
      now += 1_000;
      const wake = await coordinator.tickOnce();
      expect(wake.nextAutomaticRunAfterMs).toBe(optedIn ? 59_000 : null);
      expect.soft(calls).toEqual(['inventory']);
      now = resetAt;
      if (wake.nextAutomaticRunAfterMs !== null) await coordinator.tickOnce();
      expect(calls.slice(-4)).toEqual(optedIn
        ? ['inventory', 'runtime', 'storage', 'quota'] : ['inventory']);
      expect(write).toHaveBeenCalledTimes(optedIn ? 1 : 0);
    },
  );

  it.each(['retry count', 'pending age'] as const)('persists retained account usage when transport recovers beyond the guessed %s cutoff', async (cutoff) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    let nextWriteSucceeds = false;
    const now = 1_000_000;
    const fetchedAt = now;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: {
        type: 'legacy',
        secret: new Uint8Array(32).fill(9),
      },
    };
    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId: 'openai-codex',
      profileId: 'work',
      kind: 'oauth',
      expiresAt: now + 60_000_000,
      oauth: {
        accessToken: 'access',
        refreshToken: 'refresh',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId: 'acct',
        providerEmail: 'user@example.com',
      },
    });
    const legacyV4 = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex',
      profileIds: ['work'],
      providerAccountIdsByProfileId: { work: 'acct' },
    });
    legacyV4.writeProviderAccountUsage.mockImplementation(async () => {
      if (!nextWriteSucceeds) {
        throw createHttpStatusError(503, 'server unavailable');
      }
      return { success: true as const };
    });
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => ({
        content: { t: 'plain' as const, v: record },
        revisionSemantics: 'revisioned' as const,
        credentialRevision:
          'csr_0123456789ABCDEFGHJKMNPQRS',
      })),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now + Date.now(),
      randomBytes: (length: number) => randomBytes(length),
      quotaPersistenceMinIntervalMs: 0,
      quotaPersistenceFailureBackoffBaseMs: cutoff === 'pending age' ? 10 * 60_000 : 10,
      quotaPersistenceFailureBackoffMaxMs: cutoff === 'pending age' ? 10 * 60_000 : 10,
      quotaPersistenceFailureBackoffJitterRatio: 0,
      qualifiedConnectedAccountRuntime: legacyV4.qualifiedConnectedAccountRuntime,
    });
    const snapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'work',
      fetchedAt,
      staleAfterMs: 24 * 60 * 60_000,
      planLabel: 'Pro',
      accountLabel: 'user@example.com',
      meters: [],
    };

    try {
      await coordinator.recordInBandQuotaSnapshot({ acquiredAtMs: now,
        serviceId: 'openai-codex',
        profileId: 'work',
        snapshot,
      });
      await vi.advanceTimersByTimeAsync(cutoff === 'pending age' ? 6 * 60_000 : 40);
      expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(cutoff === 'pending age' ? 1 : 5);

      // Recovery uses retained work without a new observation, producer enqueue or forced flush.
      nextWriteSucceeds = true;
      await vi.advanceTimersByTimeAsync(cutoff === 'pending age' ? 4 * 60_000 : 20);
      expect(legacyV4.writeProviderAccountUsage).toHaveBeenCalledTimes(cutoff === 'pending age' ? 2 : 6);
      expect(legacyV4.writeProviderAccountUsage).toHaveBeenLastCalledWith(expect.objectContaining({
        token: 'happy-token',
        write: expect.objectContaining({
          payloadMode: 'plain_json_v1',
          status: 'ok',
          snapshot: expect.objectContaining({ fetchedAtMs: fetchedAt, planLabel: 'Pro' }),
        }),
      }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry persistence for an older account-usage observation', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: {
        type: 'legacy',
        secret: new Uint8Array(32).fill(9),
      },
    };
    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId: 'openai-codex',
      profileId: 'work',
      kind: 'oauth',
      expiresAt: now + 60_000_000,
      oauth: {
        accessToken: 'access',
        refreshToken: 'refresh',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId: 'acct',
        providerEmail: 'user@example.com',
      },
    });
    const olderSnapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'work',
      fetchedAt: now,
      staleAfterMs: 300_000,
      planLabel: 'Pro',
      accountLabel: 'user@example.com',
      meters: [],
    };
    const accountUsageStore = createProviderAccountUsageStore();
    const newerUsage =
      buildProviderAccountUsageSnapshotFromConnectedServiceQuotaObservation({
        snapshot: {
          ...olderSnapshot,
          fetchedAt: now + 1,
        },
        observedAtMs: now + 1,
        sourceProviderAccountId: 'acct',
      });
    accountUsageStore.recordSnapshot(newerUsage, {
      sources: [{
        serviceId: 'openai-codex',
        profileId: 'work',
        bindingKind: 'profile',
      }],
    });
    const accountUsagePersistence = {
      recordInBandSnapshot: vi.fn(async () => ({
        status: 'enqueued' as const,
        enqueue: 'accepted' as const,
      })),
    };
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
        getConnectedServiceCredentialPlain: vi.fn(async () => ({
          content: { t: 'plain' as const, v: record },
          revisionSemantics: 'revisioned' as const,
          credentialRevision:
            'csr_0123456789ABCDEFGHJKMNPQRS',
        })),
        getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
        getConnectedServiceCredentialSealed: vi.fn(async () => null),
      } as unknown as QuotaApi,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      accountUsageStore,
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': {
            source: 'connected',
            profileId: 'work',
          },
        },
      },
    });

    await coordinator.tickOnce();

    expect(accountUsageStore.listSnapshots()).toEqual([newerUsage]);
    expect(
      accountUsagePersistence.recordInBandSnapshot,
    ).not.toHaveBeenCalled();
  });





  it.each([
    'canonical_usage',
    'unqualified_target',
    'exhausted_candidates',
    'marginal_candidate',
    'above_threshold',
    'forecast_only',
    'stale_cooldown',
    'unavailable_group',
    'unhydrated_usage',
    'shared_cadence',
    'closed_gate',
  ] as const)('evaluates current soft-switch evidence through the canonical selector (%s)', async (scenario) => {
    let now = 1_000_000;
    const accountUsageStore = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    const activeRemaining = scenario === 'forecast_only' ? 40 : scenario === 'above_threshold' || scenario === 'stale_cooldown'
      ? 52
      : scenario === 'exhausted_candidates' || scenario === 'shared_cadence' ? 0 : 5;
    const backupRemaining = scenario === 'exhausted_candidates' || scenario === 'shared_cadence'
      ? 0 : scenario === 'marginal_candidate' ? 10 : 90;
    const profiles = ['active', 'backup'].map((accountId): QualifiedConnectedAccountProfileV4 => ({
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId },
      status: 'connected',
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: `acct_${accountId}` },
      displayName: `${accountId}@example.com`,
      scopes: [],
    }));
    const activeSnapshot = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'active', now, remainingPct: activeRemaining, resetAtMs: now + 600_000,
    });
    if (scenario !== 'unhydrated_usage') {
      for (const [profileId, snapshot] of [
        ['active', activeSnapshot],
        ['backup', buildConnectedGroupProviderAccountUsageSnapshot({
          profileId: 'backup', now, remainingPct: backupRemaining, resetAtMs: now + 600_000,
        })],
      ] as const) {
        accountUsageStore.recordSnapshot(snapshot, buildConnectedGroupProviderAccountUsageObservation({
          profileId,
          ...(scenario === 'unqualified_target' && profileId === 'backup' ? {} : { groupGeneration: 1 }),
        }));
      }
    }
    if (scenario === 'forecast_only') {
      // Real successive observations predict exhaustion while the actual source remains healthy.
      runtimeQuotaSnapshots.recordSnapshot({ serviceId: 'openai-codex', groupId: 'team', profileId: 'active', groupGeneration: 1,
        snapshot: buildQuotaSnapshotFixture({ serviceId: 'openai-codex', profileId: 'active', now: now - 100_000,
          remainingPct: 60, resetsAt: now + 600_000 }) });
    }
    // Deliberately contradictory legacy evidence must not replace canonical account usage.
    runtimeQuotaSnapshots.recordSnapshot({
      serviceId: 'openai-codex', groupId: 'team', profileId: 'active', groupGeneration: 1,
      snapshot: buildQuotaSnapshotFixture({
        serviceId: 'openai-codex', profileId: 'active', now,
        remainingPct: scenario === 'forecast_only' ? activeRemaining : activeRemaining > 15 ? 5 : 90,
        ...(scenario === 'forecast_only' ? { resetsAt: now + 600_000 } : {}),
      }),
    });
    let group = buildQualifiedConnectedAccountGroupV4Fixture({
      ...(scenario === 'stale_cooldown' ? {
        memberStatesByProfileId: {
          active: { cooldownUntilMs: now + 30_000, cooldownStartedAtMs: now - 1_000 },
        },
      } : {}),
    });
    // The group read and commit below model the server transport; the projection and selector stay real.
    const readGroup = vi.fn(async () => {
      if (scenario === 'unavailable_group') throw new Error('group transport unavailable');
      return group;
    });
    const loadState = async (): Promise<ConnectedServiceAuthGroupSwitchState> => {
      const currentGroup = await readGroup();
      const usage = buildConnectedServiceAuthGroupSwitchStateFromAccountUsage({
        group: buildQualifiedConnectedAccountAuthGroupAccountUsageView(currentGroup),
        accountUsageStore,
      });
      return {
        ...buildQualifiedConnectedAccountAuthGroupSwitchState({ group: currentGroup, profiles }),
        ...usage?.state,
        serviceId: CODEX_QUALIFIED_SERVICE_ID,
      };
    };
    const commits: string[] = [];
    const applications: Array<Readonly<{ sessionId?: string; profileId: string | null; generation: number }>> = [];
    const switcher = new ConnectedServiceAuthGroupSwitchCoordinator({
      leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
      nowMs: () => now,
      loadState,
      commitSwitch: async ({ toProfileId, expectedGeneration }) => {
        expect(expectedGeneration).toBe(group.generation);
        commits.push(toProfileId);
        group = { ...group, activeConnectedAccountId: toProfileId, generation: group.generation + 1 };
        return await loadState();
      },
      // Process application is outside the selector's process.
      applyGeneration: async (input) => {
        applications.push({
          sessionId: input.sessionId, profileId: input.activeProfileId, generation: input.generation,
        });
        return { ok: true, mode: 'hot_apply' };
      },
    });
    // Observe the real public outcome without replacing selector behavior.
    const switchBeforeTurn = vi.spyOn(switcher, 'switchBeforeTurn');
    const diagnostics: unknown[] = [];
    const runtimeRegistry = new ConnectedServiceRuntimeRegistry();
    const coordinator = createQuotaCoordinatorFixture({
      api: {} as QuotaApi,
      credentials: { token: 'happy-token', encryption: null },
      now: () => now,
      randomBytes: (length) => new Uint8Array(length),
      runtimeRegistry,
      accountUsageStore,
      runtimeQuotaSnapshots,
      authGroupSwitchCoordinator: switcher,
      groupSwitchCheckMinIntervalMs: scenario === 'shared_cadence' ? 60_000 : 0,
      groupSwitchCheckJitterMs: 0,
      ...(scenario === 'closed_gate' ? {
        // The gate input is the daemon's externally observed server-work health.
        quotaWorkGate: () => ({ status: 'suppressed' as const, reason: 'local_server_storm' }),
      } : {}),
      recordDiagnostic: (event) => { diagnostics.push(event); },
      // This in-band recipe reaches only the qualified group transport, never plugin quota execution.
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4',
        readGroup,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      sessionId: 'spawn-request-session',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group', serviceId: 'openai-codex', groupId: 'team',
          activeProfileId: 'active', fallbackProfileId: 'backup', generation: 1,
        }]),
      },
    });
    coordinator.updateSpawnTargetSessionId({ pid: 123, sessionId: 'canonical-session-1', soleSessionOfProcess: true });
    const sessionId = runtimeRegistry.getByPid(123)?.sessionId;
    expect(sessionId).toBe('canonical-session-1');
    if (!sessionId) throw new Error('Expected the adopted canonical session');
    const change = {
      sessionId,
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'active',
      groupGeneration: 1,
      recordId: activeSnapshot.recordId,
      snapshot: activeSnapshot,
      source: 'in_band' as const,
    };
    await coordinator.handleAccountUsageChanged(change);
    if (scenario === 'exhausted_candidates' || scenario === 'shared_cadence' || scenario === 'unqualified_target') {
      expect(switchBeforeTurn).not.toHaveBeenCalled();
    }


    expect(readGroup).toHaveBeenCalledWith({
      signal: undefined,
      service: CODEX_QUALIFIED_SERVICE, groupId: 'team',
    });
    const suppressed = scenario === 'forecast_only' || scenario === 'above_threshold' || scenario === 'stale_cooldown'
      || scenario === 'unavailable_group' || scenario === 'unhydrated_usage' || scenario === 'closed_gate'
      || scenario === 'exhausted_candidates' || scenario === 'shared_cadence' || scenario === 'unqualified_target' || scenario === 'marginal_candidate';
    const decisions: Awaited<ReturnType<typeof switcher.switchBeforeTurn>>[] = [];
    for (const result of switchBeforeTurn.mock.results) {
      if (result.type !== 'return') throw result.value;
      decisions.push(await result.value);
    }
    const keepsCurrent = scenario === 'unqualified_target';
    expect(decisions).toEqual(suppressed ? [] : [expect.objectContaining({
      status: 'switched', generation: 2,
    })]);
    expect(diagnostics.filter((event) => (
      typeof event === 'object' && event !== null && 'event' in event
      && event.event === 'quota_work_requested' && 'phase' in event && event.phase === 'soft_switch'
    ))).toEqual(suppressed ? [] : [expect.objectContaining({
      sessionId: 'canonical-session-1',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      eligibilityStatus: 'eligible',
      sourceProfileId: 'active',
      sourceRemainingPercent: activeRemaining,
    })]);
    if (suppressed) {
      expect(commits).toEqual([]);
    }
    if (suppressed) {
      expect(applications).toEqual([]);
    }
    if (scenario === 'forecast_only') {
      now += 1;
      const exhausted = buildConnectedGroupProviderAccountUsageSnapshot({ profileId: 'active', now,
        remainingPct: 0, resetAtMs: now + 600_000, groupGeneration: 1 });
      accountUsageStore.recordSnapshot(exhausted, buildConnectedGroupProviderAccountUsageObservation({ profileId: 'active', groupGeneration: 1 }));
      await coordinator.handleAccountUsageChanged({ ...change, snapshot: exhausted, recordId: exhausted.recordId });
      expect(commits).toEqual(['backup']);
      expect(applications).toEqual([{ sessionId: 'canonical-session-1', profileId: 'backup', generation: 2 }]);
    }
    if (keepsCurrent) {
      const backupSource = {
        serviceId: CODEX_QUALIFIED_SERVICE_ID,
        profileId: 'backup',
        bindingKind: 'group_member' as const,
        groupId: 'team',
      };
      expect(accountUsageStore.resolveBySource(backupSource)).toMatchObject({
        meters: [expect.objectContaining({ remainingPct: 90 })],
      });
      expect(accountUsageStore.resolveBySource({ ...backupSource, groupGeneration: 1 })).toBeNull();
      expect(group).toMatchObject({ activeConnectedAccountId: 'active', generation: 1 });
      expect(decisions).toEqual([]);
      expect(applications).toEqual([]);
    }
    if (suppressed) {
      if (scenario !== 'unavailable_group') {
        expect(diagnostics).toContainEqual(expect.objectContaining({
          phase: 'soft_switch',
          reason: scenario === 'closed_gate' ? 'local_server_storm'
            : scenario === 'unhydrated_usage' ? 'soft_switch_target_eligibility_unknown'
              : 'soft_switch_no_meaningfully_better_target',
        }));
      }
    } else {
      if (scenario === 'canonical_usage') {
        expect(commits).toEqual(['backup']);
        expect(group).toMatchObject({ activeConnectedAccountId: 'backup', generation: 2 });
        expect(applications).toEqual([{
          sessionId: 'canonical-session-1', profileId: 'backup', generation: 2,
        }]);
      }
    }
    if (scenario === 'shared_cadence') {
      now += 1_000;
      await coordinator.handleAccountUsageChanged({ ...change, sessionId: 'another-session' });
      expect(switchBeforeTurn.mock.results).toHaveLength(0);
      expect(diagnostics.filter((event) => (
        typeof event === 'object' && event !== null && 'event' in event
        && event.event === 'quota_work_requested' && 'phase' in event && event.phase === 'soft_switch'
      ))).toHaveLength(0);
    }
  });

  it.each(['none', 'group_read', 'request', 'evaluation'] as const)(
    'reactively requests a soft switch only on an explicitly in-band usage change (failure=%s)', async (failure) => {
    const now = 1_000_000;
    const softSwitchEligibility = createSoftSwitchEligibilityFixture({ serviceId: 'openai-codex', now });
    const readGroup = vi.fn(async (input: Parameters<NonNullable<QualifiedConnectedAccountQuotaRuntime['readGroup']>>[0]) => {
      if (failure === 'group_read') throw new Error('synthetic group transport failure secret-placeholder');
      return softSwitchEligibility.qualifiedConnectedAccountRuntime.readGroup!(input);
    });
    const accountUsageStore = createProviderAccountUsageStore();
    // Active member has burned below the soft-switch threshold (15%); backup is healthy → eligible.
    accountUsageStore.recordSnapshot(
      buildConnectedGroupProviderAccountUsageSnapshot({ profileId: 'active', now, remainingPct: 5, groupGeneration: 1 }),
      buildConnectedGroupProviderAccountUsageObservation({ profileId: 'active', groupGeneration: 1 }),
    );
    accountUsageStore.recordSnapshot(
      buildConnectedGroupProviderAccountUsageSnapshot({ profileId: 'backup', now, remainingPct: 90, groupGeneration: 1 }),
      buildConnectedGroupProviderAccountUsageObservation({ profileId: 'backup', groupGeneration: 1 }),
    );
    const switchBeforeTurn = vi.fn(async () => {
      if (failure === 'request') throw new Error('synthetic transport failure secret-placeholder');
      return { status: 'switched' as const, activeProfileId: 'backup', generation: 2 };
    });
    const diagnostics: unknown[] = [];
    // File logging is the OS boundary. Exercise the real coordinator's default
    // diagnostics path, including construction without a supplied observer.
    const diagnosticLog = vi.spyOn(logger, 'infoFile').mockImplementation((message, event) => {
      if (message === '[DAEMON RUN] Connected-service quota diagnostic') diagnostics.push(event);
    });
    onTestFinished(() => diagnosticLog.mockRestore());
    const coordinator = createQuotaCoordinatorFixture({
      api: {} as unknown as QuotaApi,
      credentials: { token: 'happy-token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) } },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      runtimeQuotaSnapshots: softSwitchEligibility.runtimeQuotaSnapshots,
      accountUsageStore,
      qualifiedConnectedAccountRuntime: {
        ...softSwitchEligibility.qualifiedConnectedAccountRuntime,
        readGroup,
      },
      authGroupSwitchCoordinator: { switchBeforeTurn },
      ...(failure === 'evaluation' ? {
        consumeCommittedAuthGroupGeneration: async () => { throw new Error('synthetic session transport failure secret-placeholder'); },
      } : {}),
      groupSwitchCheckMinIntervalMs: 0,
    } satisfies ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      authGroupSwitchCoordinator: { switchBeforeTurn: typeof switchBeforeTurn };
      groupSwitchCheckMinIntervalMs: number;
    });
    coordinator.registerSpawnTarget({
      pid: 123,
      sessionId: 'session-1',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: { 'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' } },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'openai-codex',
          groupId: 'team',
          activeProfileId: 'active',
          fallbackProfileId: 'backup',
          generation: 1,
        }]),
      },
    });

    const change = {
      sessionId: 'session-1',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'active',
      groupGeneration: 1,
      recordId: buildConnectedGroupProviderAccountUsageSnapshot({ profileId: 'active', now, remainingPct: 5, groupGeneration: 1 }).recordId,
      snapshot: buildConnectedGroupProviderAccountUsageSnapshot({ profileId: 'active', now, remainingPct: 5, groupGeneration: 1 }),
    };

    // Poll-sourced change must NOT reactively re-request the switch (the poll runs its own check).
    await coordinator.handleAccountUsageChanged({ ...change, source: 'poll' });
    expect(switchBeforeTurn).not.toHaveBeenCalled();

    // Missing or future source classifications must fail closed instead of inheriting predictive
    // switch authority.
    await coordinator.handleAccountUsageChanged(change);
    expect(switchBeforeTurn).not.toHaveBeenCalled();

    // Genuine in-band change reactively requests the soft switch, closing the poll-latency gap.
    readGroup.mockClear();
    await coordinator.handleAccountUsageChanged({ ...change, source: 'in_band' });
    expect(readGroup).toHaveBeenCalledTimes(1);
    if (failure !== 'none') {
      expect(diagnostics).toContainEqual(expect.objectContaining({
        event: 'quota_work_suppressed', phase: 'soft_switch', reason: `soft_switch_${failure}_failed`,
        sessionId: 'session-1', serviceId: CODEX_QUALIFIED_SERVICE_ID, groupId: 'team',
      }));
      expect(JSON.stringify(diagnostics)).not.toContain('secret-placeholder');
      return;
    }
    expect(switchBeforeTurn).toHaveBeenCalledTimes(1);
    expect(switchBeforeTurn).toHaveBeenCalledWith({
      signal: undefined,
      sessionId: 'session-1',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      reason: 'soft_threshold',
      observedProfileId: 'active',
    });

    // A quota read caused by an already-surfaced hard limit is evidence for the hard-recovery
    // owner, not a second predictive switch request.
    await coordinator.handleAccountUsageChanged({ ...change, source: 'evidence_only' });
    expect(switchBeforeTurn).toHaveBeenCalledTimes(1);
    expect(diagnostics).toContainEqual({
      event: 'quota_work_suppressed',
      phase: 'soft_switch',
      reason: 'post_hard_limit_snapshot_evidence_only',
      sessionId: 'session-1',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      activeProfileId: 'active',
    });
  });

  it('uses canonical group truth when an in-band sibling still reports a predecessor profile', async () => {
    const now = 1_000_000;
    const softSwitchEligibility = createSoftSwitchEligibilityFixture({
      serviceId: 'openai-codex',
      now,
      memberProfileIds: ['stale-predecessor'],
    });
    const accountUsageStore = createProviderAccountUsageStore();
    accountUsageStore.recordSnapshot(
      buildConnectedGroupProviderAccountUsageSnapshot({
        profileId: 'active',
        now,
        remainingPct: 5,
        groupGeneration: 1,
      }),
      buildConnectedGroupProviderAccountUsageObservation({
        profileId: 'active',
        groupGeneration: 1,
      }),
    );
    accountUsageStore.recordSnapshot(
      buildConnectedGroupProviderAccountUsageSnapshot({
        profileId: 'backup',
        now,
        remainingPct: 90,
        groupGeneration: 1,
      }),
      buildConnectedGroupProviderAccountUsageObservation({
        profileId: 'backup',
        groupGeneration: 1,
      }),
    );
    const switchBeforeTurn = vi.fn(async () => ({
      status: 'switched' as const,
      activeProfileId: 'backup',
      generation: 2,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {} as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      runtimeQuotaSnapshots: softSwitchEligibility.runtimeQuotaSnapshots,
      accountUsageStore,
      qualifiedConnectedAccountRuntime: softSwitchEligibility.qualifiedConnectedAccountRuntime,
      authGroupSwitchCoordinator: { switchBeforeTurn },
      groupSwitchCheckMinIntervalMs: 0,
    });

    const staleSnapshot = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'stale-predecessor',
      now,
      remainingPct: 90,
      groupGeneration: 1,
    });
    await coordinator.handleAccountUsageChanged({
      sessionId: 'stale-sibling',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'stale-predecessor',
      groupGeneration: 1,
      recordId: staleSnapshot.recordId,
      snapshot: staleSnapshot,
      source: 'in_band',
    });

    expect(switchBeforeTurn).toHaveBeenCalledOnce();
    expect(switchBeforeTurn).toHaveBeenCalledWith({
      signal: undefined,
      sessionId: 'stale-sibling',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      reason: 'soft_threshold',
      observedProfileId: 'active',
    });
  });

  it('lets the canonical selector evaluate a recovered priority primary while the backup is above threshold', async () => {
    const now = 1_000_000;
    const accountUsageStore = createProviderAccountUsageStore();
    for (const [profileId, remainingPct] of [['primary', 60], ['backup', 80]] as const) {
      recordGroupMemberAccountUsageFixture(accountUsageStore, {
        snapshot: buildConnectedGroupProviderAccountUsageSnapshot({
          profileId,
          now,
          remainingPct,
          groupGeneration: 1,
        }),
        serviceId: CODEX_QUALIFIED_SERVICE_ID,
        groupId: 'team',
        profileId,
        groupGeneration: 1,
      });
    }
    const readGroup = vi.fn(async () => buildQualifiedConnectedAccountGroupV4Fixture({
      activeProfileId: 'backup',
      memberProfileIds: ['primary', 'backup'],
      policy: {
        strategy: 'priority',
        autoRestorePrimaryWhenReset: true,
        softSwitchRemainingPercent: 2,
      },
      memberStatesByProfileId: {
        primary: {
          providerResetsAtMs: now - 1,
          lastFailureKind: 'usage_limit',
          lastObservedAtMs: now - DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2.cooldownMs,
        },
      },
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api: {} as unknown as QuotaApi,
      credentials: {
        token: 'happy-token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
      },
      accountUsageStore,
      qualifiedConnectedAccountRuntime: createLegacyTransportQualifiedRuntimeFixture({ readGroup }),
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
    });
    const resolveSoftSwitchTargetEligibility = (coordinator as unknown as {
      resolveSoftSwitchTargetEligibility(input: Readonly<{
        serviceId: ConnectedAccountServiceKey;
        groupId: string;
      }>): Promise<Readonly<{
        status: string;
        sourceProfileId?: string;
        sourceRemainingPercent?: number;
        sourceThresholdPercent?: number;
        decisionTrace?: unknown;
      }>>;
    }).resolveSoftSwitchTargetEligibility.bind(coordinator);

    await expect(resolveSoftSwitchTargetEligibility({
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
    })).resolves.toEqual({
      status: 'eligible',
      sourceProfileId: 'backup',
      sourceRemainingPercent: 80,
      sourceThresholdPercent: 2,
      decisionTrace: expect.objectContaining({
        activeProfileId: 'backup', selectionBasis: 'primary_restore',
        candidates: expect.arrayContaining([expect.objectContaining({ profileId: 'primary', decision: 'selected' })]),
      }),
    });
  });



  it('hot-applies only sibling sessions proven on the same live provider account after account exhaustion', async () => {
    let now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async ({ sessionId }: { sessionId: string }) => {
      if (sessionId === 'same-account') {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-a',
          accountLabel: null,
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      if (sessionId === 'different-account') {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-b',
          accountLabel: null,
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      return { status: 'inexact' as const, reason: 'runtime_identity_probe_inexact' };
    });
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async ({ agentId }: Readonly<{ agentId?: string | null }>): Promise<SameAccountFanoutStrategy> =>
        agentId === 'codex' ? 'provider_account_id' : 'none',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: (input: Readonly<{ agentId?: string | null }>) => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    const registerGroupSession = (sessionId: string, pid: number) => {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    };
    registerGroupSession('source', 101);
    registerGroupSession('same-account', 102);
    registerGroupSession('different-account', 103);
    registerGroupSession('unknown-account', 104);

    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'active_account_verification',
      proofStrength: 'exact',
      groupGeneration: 4,
    });
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'different-account',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'active_account_verification',
      proofStrength: 'exact',
      groupGeneration: 4,
    });

    // Warm proof is a candidate index, not authority over a later live account mismatch.
    now += 6 * 60_000;
    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).toContainEqual(expect.objectContaining({
      event: 'quota_work_suppressed',
      phase: 'same_account_fanout',
      reason: 'runtime_identity_probe_account_mismatch',
      sessionId: 'different-account',
      expectedProviderAccountId: 'acct-a',
      actualProviderAccountId: 'acct-b',
      expectedProfileId: 'primary',
      actualProfileId: 'primary',
      expectedGroupId: 'team',
      actualGroupId: 'team',
      expectedGroupGeneration: 4,
      actualGroupGeneration: 4,
    }));
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account',
      serviceId: 'happier.agent.codex/openai-codex',
      groupId: 'team',
      expectedProfileId: 'primary',
      expectedGroupGeneration: 4,
      reason: 'same_provider_account_exhausted',
    }));
  });

  it('fans out runtime usage-limit reports through the supplied exact source account after the source session has switched', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async ({ sessionId }: { sessionId: string }) => {
      if (sessionId === 'same-account') {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-source',
          accountLabel: 'source@example.test',
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      return {
        status: 'exact' as const,
        providerAccountId: 'acct-other',
        accountLabel: null,
        profileId: 'primary',
        groupId: 'team',
        groupGeneration: 4,
        observedAtMs: now,
        inProviderTurn: false,
        safeToApply: true,
      };
    });
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    const registerGroupSession = (sessionId: string, pid: number, activeProfileId: string) => {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId,
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    };
    registerGroupSession('source', 201, 'backup');
    registerGroupSession('same-account', 202, 'primary');
    registerGroupSession('different-account', 203, 'primary');

    await expect(recordRuntimeUsageLimitExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      sourceProviderAccountId: 'acct-source',
      sourceAccountLabel: 'source@example.test',
      resetAtMs: null,
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account',
      serviceId: 'happier.agent.codex/openai-codex',
      groupId: 'team',
      expectedProfileId: 'primary',
      expectedGroupGeneration: 4,
      reason: 'same_provider_account_exhausted',
    }));
  });

  it('fans out from an exact indexed same-account identity when no live identity reader is available', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout: null,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
    }) as RuntimeIdentityFanoutCoordinator;
    const registerGroupSession = (sessionId: string, pid: number) => {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    };
    registerGroupSession('source', 251);
    registerGroupSession('same-account', 252);
    registerGroupSession('different-account', 253);
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'different-account',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-b',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_account_fanout_no_live_identity',
    }));
  });

  it('does not fan out from a cached same-account identity without a fresh exact runtime proof', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'inexact' as const,
      reason: 'runtime_identity_probe_inexact',
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;

    for (const [sessionId, pid] of [['source', 301], ['same-account', 302]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 0,
      fanoutRequests: 0,
    });

    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      expectedProfileId: 'primary',
      expectedGroupGeneration: 4,
      reason: 'same_provider_account_exhausted',
    }));
    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).toContainEqual(expect.objectContaining({
      reason: 'runtime_identity_probe_inexact',
    }));
  });

  it('reconciles a same-account sibling again after an unsupported live probe', async () => {
    // Live incident 2026-07-10 18:09: after a daemon restart the in-memory runtime identity index is
    // cold and the live probe frequently cannot answer (busy/unsupported), starving same-account
    // fanout to ZERO. When the probe is UNAVAILABLE/INEXACT (never a verified mismatch), the
    // candidate's PERSISTED materialization identity + persisted credential provider-account id prove
    // same-account membership durably, so the sibling still fans out and the index re-warms.
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'unavailable' as const,
      reason: 'unsupported_session_runtime_method',
    }));
    const readPersistedSessionAccountIdentity = vi.fn(async () => ({
      providerAccountId: 'acct-a',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'primary',
      groupGeneration: 4,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      readPersistedSessionAccountIdentity,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
      readPersistedSessionAccountIdentity: typeof readPersistedSessionAccountIdentity;
    }) as RuntimeIdentityFanoutCoordinator;

    for (const [sessionId, pid] of [['source', 311], ['same-account', 312]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(readPersistedSessionAccountIdentity).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileId: 'primary',
      expectedGroupGeneration: 4,
    }));
    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).toContainEqual(expect.objectContaining({
      reason: 'same_account_fanout_retained_via_persisted_materialization_identity',
    }));
    // A new in-band observation restores the real identity while the same
    // runtime remains registered; an old unsupported answer must not veto it.
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account', serviceId: CODEX_QUALIFIED_SERVICE_ID, groupId: 'team',
      profileId: 'primary', providerAccountId: 'acct-a', accountLabel: null,
      observedAtMs: now + 1, source: 'runtime_quota_snapshot', proofStrength: 'exact', groupGeneration: 4,
    });
    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source', serviceId: 'openai-codex', groupId: 'team',
      exhaustedProfileId: 'primary', providerAccountId: 'acct-a', resetAtMs: null, reason: 'usage_limit',
    })).resolves.toMatchObject({ fanoutCandidates: 1 });
  });

  it('reconciles cold active same-group sibling identity before declaring no same-account fanout target', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async ({ sessionId }: { sessionId: string }) => {
      if (sessionId === 'same-account-cold') {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-a',
          accountLabel: null,
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      if (sessionId === 'different-account-cold') {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-b',
          accountLabel: null,
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      return { status: 'inexact' as const, reason: 'runtime_identity_probe_inexact' };
    });
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    const registerGroupSession = (sessionId: string, pid: number, groupId = 'team') => {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId,
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId,
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    };
    registerGroupSession('source', 501);
    registerGroupSession('same-account-cold', 502);
    registerGroupSession('different-account-cold', 503);
    registerGroupSession('same-account-other-group', 504, 'other-team');

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledTimes(2);
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account-cold',
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      expectedProfileId: 'primary',
      expectedGroupGeneration: 4,
      reason: 'same_provider_account_exhausted',
    }));
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'different-account-cold',
    }));
    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_account_fanout_no_matching_sessions',
    }));
  });

  it('uses exact runtime account proof before rejecting stale expected profile and generation', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 9, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'runtime-primary',
      groupId: 'team',
      groupGeneration: 8,
      observedAtMs: now,
      inProviderTurn: false,
      safeToApply: true,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;

    for (const [sessionId, pid] of [['source', 701], ['stale-sibling', 702]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'stale-primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'stale-primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_account_fanout_candidate_stale_generation',
    }));
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_account_fanout_no_matching_sessions',
    }));
  });

  it('hot-applies a cold sibling only after the host proves its exhausted account identity', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 5, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: true,
      safeToApply: false,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 601], ['busy-sibling', 602]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      event: 'quota_work_deferred',
      phase: 'same_account_fanout',
      reason: 'same_account_fanout_candidate_deferred_until_turn_boundary',
    }));
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_provider_account_exhaustion_restart_required',
    }));
  });

  it('does not let quota fanout defer a committed busy-runtime generation', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'deferred' as const, reason: 'defer_until_turn_boundary' }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: true,
      safeToApply: false,
      safeToDirectLiveApply: true,
      requiresTurnBoundaryForApply: false,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 651], ['busy-sibling', 652]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'unsupported-provider',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      event: 'quota_work_deferred',
      phase: 'same_account_fanout',
      reason: 'same_account_fanout_candidate_deferred_until_turn_boundary',
    }));
  });

  it('does not create a quota-local turn-boundary deferral when provider capability is unavailable', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'deferred' as const, reason: 'defer_until_turn_boundary' }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: true,
      safeToApply: false,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 701], ['busy-sibling', 702]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'turn-boundary-agent',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      event: 'quota_work_deferred',
      phase: 'same_account_fanout',
      reason: 'same_account_fanout_candidate_deferred_until_turn_boundary',
    }));
  });

  it('does not create a quota-local turn-boundary deferral when runtime apply fields are absent', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'deferred' as const, reason: 'defer_until_turn_boundary' }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      strategy: 'provider_account_id' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: true,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 801], ['busy-sibling', 802]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'turn-boundary-agent',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      event: 'quota_work_deferred',
      phase: 'same_account_fanout',
      reason: 'same_account_fanout_candidate_deferred_until_turn_boundary',
    }));
  });

  it('does not re-enter eligibility selection after the source commits a hard-limit generation', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({
      status: 'no_eligible_member' as const,
      generation: 5,
      groupExhausted: true as const,
      retryAtMs: now + 5_000,
      excluded: [
        { profileId: 'backup', reason: 'quota_exhausted', retryAtMs: now + 5_000 },
      ],
    }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      strategy: 'provider_account_id' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: false,
    }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
      recordDiagnostic: (event) => diagnostics.push(event),
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 851], ['idle-sibling', 852]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: now + 5_000,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'group_exhausted_no_eligible_target',
    }));
    expect(diagnostics).not.toContainEqual(expect.objectContaining({
      reason: 'same_provider_account_exhaustion_restart_required',
    }));
  });

  it('emits quota lifecycle transitions from canonical account-usage changes', async () => {
    let now = Date.parse('2026-06-11T10:00:00.000Z');
    const resetAtMs = now + 600_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const accountUsageStore = createProviderAccountUsageStore();
    const primaryBlocked = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'primary',
      now,
      remainingPct: 0,
      resetAtMs,
      groupGeneration: 4,
    });
    const backupBlocked = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'backup',
      now,
      remainingPct: 0,
      resetAtMs,
      groupGeneration: 4,
    });
    accountUsageStore.recordSnapshot(
      primaryBlocked,
      buildConnectedGroupProviderAccountUsageObservation({ profileId: 'primary', groupGeneration: 4 }),
    );
    accountUsageStore.recordSnapshot(
      backupBlocked,
      buildConnectedGroupProviderAccountUsageObservation({ profileId: 'backup', groupGeneration: 4 }),
    );

    const qualifiedGroup = (): QualifiedConnectedAccountGroupV4 => ({
      v: 1,
      ref: {
        service: {
          pluginId: 'happier.agent.codex',
          localId: 'openai-codex',
        },
        groupId: 'team',
      },
      incarnation: 'qualified-group-team',
      displayName: 'Team',
      activeConnectedAccountId: 'primary',
      generation: 4,
      runtimeStateRevision: 0,
      policy: {
        ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
        autoSwitch: true,
        strategy: 'priority',
        cooldownMs: 500,
      },
      state: { v: 1 },
      members: ['primary', 'backup'].map((connectedAccountId, index) => ({
        v: 1,
        connectedAccountId,
        priority: index,
        enabled: true,
        state: {},
        createdAt: index + 1,
        updatedAt: index + 1,
      })),
      createdAt: 1,
      updatedAt: 2,
    });
    const readGroup = vi.fn(async () => qualifiedGroup());
    const api = {
      getConnectedServiceAuthGroup: vi.fn(() => {
        throw new Error('legacy V3 group reader must not be called');
      }),
    } as unknown as QuotaApi;
    const onQuotaLifecycleTransition = vi.fn<ConnectedServiceQuotaLifecycleListener>(async () => {});
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      accountUsageStore,
      onQuotaLifecycleTransition,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: {
          invokeWithReceipt: vi.fn(),
        },
        listScheduledAccounts: vi.fn(async () => []),
        readGroup,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    } as unknown as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      accountUsageStore: typeof accountUsageStore;
      onQuotaLifecycleTransition: typeof onQuotaLifecycleTransition;
    });
    coordinator.registerSpawnTarget({
      pid: 321,
      sessionId: 'session-quota-blocked',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'openai-codex',
          groupId: 'team',
          activeProfileId: 'primary',
          fallbackProfileId: 'primary',
          generation: 4,
        }]),
      },
    });

    await coordinator.handleAccountUsageChanged({
      sessionId: 'session-quota-blocked',
      serviceId: 'happier.agent.codex/openai-codex',
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      recordId: primaryBlocked.recordId,
      snapshot: primaryBlocked,
    });

    expect(onQuotaLifecycleTransition.mock.calls.map(([edge]) => edge)).toContainEqual(expect.objectContaining({
      phase: 'blocked',
      serviceId: 'happier.agent.codex/openai-codex',
      groupId: 'team',
      sessionIds: ['session-quota-blocked'],
      issueFingerprint: 'quota-blocked:happier.agent.codex/openai-codex:team',
      resetAtMs,
    }));
    expect(readGroup).toHaveBeenCalledWith({
      signal: undefined,
      service: {
        pluginId: 'happier.agent.codex',
        localId: 'openai-codex',
      },
      groupId: 'team',
    });

    now += 1_000;
    accountUsageStore.recordSnapshot(
      buildConnectedGroupProviderAccountUsageSnapshot({
        profileId: 'backup',
        now,
        remainingPct: 80,
        groupGeneration: 4,
      }),
      buildConnectedGroupProviderAccountUsageObservation({ profileId: 'backup', groupGeneration: 4 }),
    );
    await coordinator.handleAccountUsageChanged({
      sessionId: 'session-quota-blocked',
      serviceId: 'happier.agent.codex/openai-codex',
      profileId: 'backup',
      groupId: 'team',
      groupGeneration: 4,
      recordId: backupBlocked.recordId,
      snapshot: accountUsageStore.resolveBySource({
        serviceId: 'happier.agent.codex/openai-codex',
        profileId: 'backup',
        bindingKind: 'group_member',
        groupId: 'team',
        groupGeneration: 4,
      }) ?? backupBlocked,
    });

    expect(onQuotaLifecycleTransition.mock.calls.map(([edge]) => edge)).toContainEqual(expect.objectContaining({
      phase: 'recovered',
      serviceId: 'happier.agent.codex/openai-codex',
      groupId: 'team',
      sessionIds: ['session-quota-blocked'],
      issueFingerprint: 'quota-blocked:happier.agent.codex/openai-codex:team',
    }));
  });

  it('keeps a novel qualified service through account-usage lifecycle and soft-switch eligibility without a legacy projection', async () => {
    const now = Date.parse('2026-06-11T10:00:00.000Z');
    const resetAtMs = now + 600_000;
    const novelServiceId = 'acme.plugin/novel-service';
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const accountUsageStore = createProviderAccountUsageStore();
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();
    for (const profileId of ['primary', 'backup']) {
      accountUsageStore.recordSnapshot(
        buildConnectedGroupProviderAccountUsageSnapshot({
          profileId,
          now,
          remainingPct: 0,
          resetAtMs,
          groupGeneration: 2,
        }),
        {
          sources: [{
            serviceId: novelServiceId,
            profileId,
            bindingKind: 'group_member',
            groupId: 'group-1',
            groupGeneration: 2,
          }],
        },
      );
    }

    const qualifiedGroup = (): QualifiedConnectedAccountGroupV4 => ({
      v: 1,
      ref: {
        service: {
          pluginId: 'acme.plugin',
          localId: 'novel-service',
        },
        groupId: 'group-1',
      },
      incarnation: 'qualified-group-novel',
      displayName: 'Novel',
      activeConnectedAccountId: 'primary',
      generation: 2,
      runtimeStateRevision: 0,
      policy: {
        ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
        autoSwitch: true,
        strategy: 'priority',
        cooldownMs: 500,
        softSwitchRemainingPercent: 15,
      },
      state: { v: 1 },
      members: ['primary', 'backup'].map((connectedAccountId, index) => ({
        v: 1,
        connectedAccountId,
        priority: index,
        enabled: true,
        state: {},
        createdAt: index + 1,
        updatedAt: index + 1,
      })),
      createdAt: 1,
      updatedAt: 2,
    });
    const readGroup = vi.fn(async () => qualifiedGroup());
    const api = {
      getConnectedServiceAuthGroup: vi.fn(() => {
        throw new Error('legacy V3 group reader must not be called');
      }),
    } as unknown as QuotaApi;
    const onQuotaLifecycleTransition = vi.fn<ConnectedServiceQuotaLifecycleListener>(async () => {});
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2 }));
    const predictiveSwitchGuard = vi.fn(() => ({ status: 'allow' as const }));
    const diagnostics: unknown[] = [];
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      accountUsageStore,
      onQuotaLifecycleTransition,
      runtimeQuotaSnapshots,
      authGroupSwitchCoordinator: { switchBeforeTurn },
      predictiveSwitchGuard,
      groupSwitchCheckMinIntervalMs: 0,
      groupSwitchCheckJitterMs: 0,
      recordDiagnostic: (event: unknown) => diagnostics.push(event),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: {
          invokeWithReceipt: vi.fn(),
        },
        listScheduledAccounts: vi.fn(async () => []),
        readGroup,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    } as unknown as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      accountUsageStore: typeof accountUsageStore;
      onQuotaLifecycleTransition: typeof onQuotaLifecycleTransition;
    });
    coordinator.registerSpawnTarget({
      pid: 41,
      sessionId: 'session-legacy',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'openai-codex',
          groupId: 'team',
          activeProfileId: 'primary',
          fallbackProfileId: 'primary',
          generation: 4,
        }]),
      },
    });
    coordinator.registerSpawnTarget({
      pid: 42,
      sessionId: 'session-novel',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'acme.plugin/novel-service': { source: 'connected', selection: 'group', groupId: 'group-1' },
        },
      },
      connectedServiceSelectionsEnv: {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
          kind: 'group',
          serviceId: 'acme.plugin/novel-service',
          groupId: 'group-1',
          activeProfileId: 'primary',
          fallbackProfileId: 'primary',
          generation: 2,
        }]),
      },
    });

    // An exhausted novel-service group must not throw even though the service has no
    // legacy scalar projection, and the emitted edge must adopt only sessions bound to
    // the novel qualified key — never the legacy-keyed session.
    const exhaustedPrimary = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'primary',
      now,
      remainingPct: 0,
      resetAtMs,
      groupGeneration: 2,
    });
    await expect(coordinator.handleAccountUsageChanged({
      sessionId: 'session-novel',
      serviceId: novelServiceId,
      groupId: 'group-1',
      profileId: 'primary',
      groupGeneration: 2,
      recordId: exhaustedPrimary.recordId,
      snapshot: exhaustedPrimary,
      source: 'in_band',
    })).resolves.toBeUndefined();
    expect(onQuotaLifecycleTransition).toHaveBeenCalledTimes(1);
    expect(onQuotaLifecycleTransition.mock.calls.map(([edge]) => edge)).toContainEqual(expect.objectContaining({
      phase: 'blocked',
      serviceId: novelServiceId,
      groupId: 'group-1',
      sessionIds: ['session-novel'],
      issueFingerprint: 'quota-blocked:acme.plugin/novel-service:group-1',
    }));

    // Recovery proves the blocked state was recorded and read back under the same
    // canonical qualified key (no lifecycle-state split across identities).
    const recoveredBackup = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'backup',
      now,
      remainingPct: 90,
      resetAtMs,
      groupGeneration: 2,
    });
    accountUsageStore.recordSnapshot(recoveredBackup, {
      sources: [{
        serviceId: novelServiceId,
        profileId: 'backup',
        bindingKind: 'group_member',
        groupId: 'group-1',
        groupGeneration: 2,
      }],
    });
    await coordinator.handleAccountUsageChanged({
      sessionId: 'session-novel',
      serviceId: novelServiceId,
      groupId: 'group-1',
      profileId: 'backup',
      groupGeneration: 2,
      recordId: recoveredBackup.recordId,
      snapshot: recoveredBackup,
      source: 'in_band',
    });

    expect(onQuotaLifecycleTransition).toHaveBeenCalledTimes(2);
    expect(onQuotaLifecycleTransition.mock.calls[1]?.[0]).toEqual(expect.objectContaining({
      phase: 'recovered',
      serviceId: novelServiceId,
      groupId: 'group-1',
      sessionIds: ['session-novel'],
    }));
    expect(readGroup).toHaveBeenCalledWith({
      signal: undefined,
      service: {
        pluginId: 'acme.plugin',
        localId: 'novel-service',
      },
      groupId: 'group-1',
    });

    // Account-usage-based soft switching must be available to external qualified services on the
    // same canonical terms as built-ins: below-threshold account usage on the active member yields
    // eligibility (not `unknown`) even without a legacy projection, the request carries only the
    // canonically-keyed novel session, and no legacy burn snapshot is ever consulted.
    const belowThresholdPrimary = buildConnectedGroupProviderAccountUsageSnapshot({
      profileId: 'primary',
      now,
      remainingPct: 10,
      resetAtMs,
      groupGeneration: 2,
    });
    accountUsageStore.recordSnapshot(belowThresholdPrimary, {
      sources: [{
        serviceId: novelServiceId,
        profileId: 'primary',
        bindingKind: 'group_member',
        groupId: 'group-1',
        groupGeneration: 2,
      }],
    });
    await coordinator.handleAccountUsageChanged({
      sessionId: 'session-novel',
      serviceId: novelServiceId,
      groupId: 'group-1',
      profileId: 'primary',
      groupGeneration: 2,
      recordId: belowThresholdPrimary.recordId,
      snapshot: belowThresholdPrimary,
      source: 'in_band',
    });
    expect(switchBeforeTurn).toHaveBeenCalledWith({
      signal: undefined,
      sessionId: 'session-novel',
      serviceId: novelServiceId,
      groupId: 'group-1',
      reason: 'soft_threshold',
      observedProfileId: 'primary',
    });
    expect(diagnostics).toContainEqual(expect.objectContaining({
      event: 'quota_work_requested',
      phase: 'soft_switch',
      reason: 'soft_switch_requested',
      sessionId: 'session-novel',
      serviceId: novelServiceId,
      groupId: 'group-1',
      activeProfileId: 'primary',
      eligibilityStatus: 'eligible',
      sourceProfileId: 'primary',
    }));
    // No legacy burn snapshot lookup ever happens for a service without a legacy projection.
    expect(predictiveSwitchGuard).toHaveBeenCalledWith({
      signal: undefined,
      sessionId: 'session-novel', serviceId: novelServiceId, groupId: 'group-1',
      activeProfileId: 'primary', reason: 'soft_threshold',
    });
  });

  it.each([
    {
      title:
        'does not mutate persisted member runtime blockers during a pre-turn group quota probe',
      changePeerDuringRuntimeStateRead: false,
      expectedUpdates: 0,
    },
    {
      title:
        'does not update legacy group runtime state after the peer changes during its read',
      changePeerDuringRuntimeStateRead: true,
      expectedUpdates: 0,
    },
  ])('$title', async ({
    changePeerDuringRuntimeStateRead,
    expectedUpdates,
  }) => {
    const now = 1_000_000;
    const resetAtMs = now + 600_000;
    let peerClass:
      | 'revisioned_v2_v3'
      | 'advertised_v4' = 'revisioned_v2_v3';
    let groupReadCount = 0;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId: 'openai-codex',
      profileId: 'primary',
      kind: 'oauth',
      expiresAt: now + 60_000,
      oauth: {
        accessToken: 'access-primary',
        refreshToken: 'refresh-primary',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId: 'acct-primary',
        providerEmail: 'primary@example.test',
      },
    });
    const group = (): ConnectedServiceAuthGroupResponse => ({
      v: 1,
      serviceId: 'openai-codex',
      groupId: 'team',
      displayName: 'Team',
      activeProfileId: 'primary',
      generation: 4,
      runtimeStateRevision: 0,
      policy: ConnectedServiceAuthGroupPolicyV1Schema.parse({ autoSwitch: true }),
      state: { v: 1 },
      members: [{
        v: 1,
        serviceId: 'openai-codex',
        groupId: 'team',
        profileId: 'primary',
        priority: 1,
        enabled: true,
        state: {
          quotaExhaustedUntilMs: resetAtMs,
          authInvalidUntilMs: resetAtMs,
          credentialHealthStatus: 'needs_reauth',
          lastFailureKind: 'auth_expired',
          lastObservedAtMs: now - 10_000,
          providerResetsAtMs: resetAtMs,
        },
        createdAt: 1,
        updatedAt: 2,
      }],
      createdAt: 1,
      updatedAt: 2,
    });
    const updateConnectedServiceAuthGroupRuntimeState = vi.fn(async () => group());
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => ({ content: { t: 'plain' as const, v: record }, revisionSemantics: 'revisioned' as const, credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' })),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
      getConnectedServiceAuthGroup: vi.fn(async () => {
        groupReadCount += 1;
        if (
          changePeerDuringRuntimeStateRead
          && groupReadCount === 2
        ) {
          peerClass = 'advertised_v4';
        }
        return group();
      }),
      updateConnectedServiceAuthGroupRuntimeState,
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      accountUsageStore: createProviderAccountUsageStore(),
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => peerClass,
        resolveOperationTransport: () =>
          peerClass === 'revisioned_v2_v3'
            ? {
                kind: 'legacy' as const,
                peerClass,
                serviceId: 'openai-codex' as const,
              }
            : { kind: 'v4' as const },
        establishedRuntimeOwner: {
          invokeWithReceipt: vi.fn(),
        },
        listScheduledAccounts: vi.fn(async () => []),
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });

    await coordinator.probeGroupQuotaSnapshots({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileIds: ['primary'],
    });

    if (expectedUpdates === 0) {
      expect(
        updateConnectedServiceAuthGroupRuntimeState,
      ).not.toHaveBeenCalled();
    } else {
      expect(
        updateConnectedServiceAuthGroupRuntimeState,
      ).toHaveBeenCalledWith({
        serviceId: 'openai-codex',
        groupId: 'team',
        expectedGeneration: 4,
        expectedRuntimeStateRevision: 0,
        memberStates: [{
          profileId: 'primary',
          state: { providerResetsAtMs: resetAtMs },
        }],
      });
    }
  });

  it('settles auth-invalid qualified group candidates without acquisition or lifecycle events', async () => {
    const now = 1_000_000;
    const { profiles } = createLegacyScalarV4PersistenceRuntime({
      serviceId: 'openai-codex', profileIds: ['primary', 'backup'],
    });
    const invalidProfiles = profiles.map(profile => ({ ...profile, status: 'needs_reauth' as const }));
    const fixture = await createQualifiedQuotaRuntimeFixture(invalidProfiles[0]!, now, { profiles: invalidProfiles });
    const onQuotaLifecycleTransition = vi.fn();
    const readQuota = vi.fn(async () => null);
    const writeProviderAccountUsage = vi.fn<QualifiedProviderAccountUsageWriter>();
    const coordinator = createQuotaCoordinatorFixture({
      api: {
        getAccountEncryptionMode: async () => 'plain',
        getConnectedServiceQuotaSnapshotSealed: async () => null,
        getConnectedServiceCredentialSealed: async () => null,
      },
      credentials: fixture.credentials,
      now: () => now,
      randomBytes,
      accountUsageStore: createProviderAccountUsageStore(),
      onQuotaLifecycleTransition,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4',
        establishedRuntimeOwner: fixture.owner,
        listScheduledAccounts: async () => [],
        listGroupQuotaTargets: async () => invalidProfiles.map(profile => ({ profile, groupGeneration: 4 })),
        readQuota,
        writeProviderAccountUsage,
      },
    });

    await expect(coordinator.probeGroupQuotaSnapshots({
      serviceId: CODEX_QUALIFIED_SERVICE_ID,
      groupId: 'team',
      profileIds: ['primary', 'backup'],
    })).resolves.toEqual({ status: 'complete', requestedProfileCount: 2, completedProfileCount: 2 });
    expect(readQuota).not.toHaveBeenCalled();
    expect(fixture.readCredential).not.toHaveBeenCalled();
    expect(writeProviderAccountUsage).not.toHaveBeenCalled();
    expect(onQuotaLifecycleTransition).not.toHaveBeenCalled();
  });

  it('re-probes sibling runtime account identity before later fanout so stale proof is not reused', async () => {
    let now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => {
      if (now === 1_000_000) {
        return {
          status: 'exact' as const,
          providerAccountId: 'acct-a',
          accountLabel: null,
          profileId: 'primary',
          groupId: 'team',
          groupGeneration: 4,
          observedAtMs: now,
          inProviderTurn: false,
          safeToApply: true,
        };
      }
      return { status: 'inexact' as const, reason: 'runtime_identity_probe_inexact' };
    });
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;

    for (const [sessionId, pid] of [['source', 201], ['same-account', 202]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }
    coordinator.recordRuntimeAccountIdentityFromSnapshot({
      sessionId: 'same-account',
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'primary',
      providerAccountId: 'acct-a',
      accountLabel: null,
      observedAtMs: now,
      source: 'runtime_quota_snapshot',
      proofStrength: 'exact',
      groupGeneration: 4,
    });

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });

    now += 1_000;
    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 0,
      fanoutRequests: 0,
    });
    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledTimes(2);
  });

  it('coalesces same-account fanout across a minute edge while preserving independent groups', async () => {
    let now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async ({ groupId }: { groupId: string }) => ({
      status: 'exact' as const,
      providerAccountId: 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId,
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: false,
      safeToApply: true,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutMinIntervalMs: 60_000,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    const registerGroupSession = (sessionId: string, pid: number, groupId: string) => {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': {
              source: 'connected',
              selection: 'group',
              groupId,
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId,
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    };
    registerGroupSession('source-a', 301, 'team-a');
    registerGroupSession('same-account-a', 302, 'team-a');
    registerGroupSession('source-b', 303, 'team-b');
    registerGroupSession('same-account-b', 304, 'team-b');
    for (const [sessionId, groupId] of [
      ['same-account-a', 'team-a'],
      ['same-account-b', 'team-b'],
    ] as const) {
      coordinator.recordRuntimeAccountIdentityFromSnapshot({
        sessionId,
        serviceId: 'openai-codex',
        groupId,
        profileId: 'primary',
        providerAccountId: 'acct-a',
        accountLabel: null,
        observedAtMs: now,
        source: 'active_account_verification',
        proofStrength: 'exact',
        groupGeneration: 4,
      });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source-a',
      serviceId: 'openai-codex',
      groupId: 'team-a',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: 1_199_999,
      reason: 'usage_limit',
    })).resolves.toMatchObject({ fanoutCandidates: 1 });
    now += 10_000;
    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source-a',
      serviceId: 'openai-codex',
      groupId: 'team-a',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: 1_200_001,
      reason: 'usage_limit',
    })).resolves.toMatchObject({ fanoutCandidates: 0 });
    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source-b',
      serviceId: 'openai-codex',
      groupId: 'team-b',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: 1_200_001,
      reason: 'usage_limit',
    })).resolves.toMatchObject({ fanoutCandidates: 1 });

    expect(switchBeforeTurn).not.toHaveBeenCalled();
  });

  it.each([
    { spawnGeneration: null, unprovenSessionId: 'source', newerGeneration: false },
    { spawnGeneration: 2, unprovenSessionId: 'shared-sibling', newerGeneration: false },
    { spawnGeneration: 2, unprovenSessionId: 'shared-sibling', newerGeneration: true },
  ])('uses applied registry generations after adoption from spawn generation $spawnGeneration and excludes $unprovenSessionId (newer=$newerGeneration)', async ({ spawnGeneration, unprovenSessionId, newerGeneration }) => {
    const now = Date.now();
    const serviceId = 'happier.agent.claude/claude-subscription';
    const runtimeRegistry = new ConnectedServiceRuntimeRegistry();
    const diagnostics: unknown[] = [];
    // Server/process boundaries must remain unused: fanout consumes an existing decision.
    const unexpectedDecision = async (): Promise<never> => { throw new Error('fanout must not decide another generation'); };
    const switching = new ConnectedServiceAuthGroupSwitchCoordinator({
      leases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
      nowMs: () => now, loadState: unexpectedDecision,
      commitSwitch: unexpectedDecision, applyGeneration: unexpectedDecision,
    });
    const coordinator = createQuotaCoordinatorFixture({
      api: { getConnectedServiceQuotaSnapshotSealed: async () => null, getConnectedServiceCredentialSealed: async () => null },
      credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) } },
      now: () => now, randomBytes,
      runtimeRegistry, authGroupSwitchCoordinator: switching,
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: () => 'shared_group_auth_surface',
      // The live provider transport proves the shared credential surface; registry proof
      // must independently exclude unknown/newer applications before asking this boundary.
      readRuntimeAccountIdentityForFanout: async () => ({
        status: 'exact', strategy: 'shared_group_auth_surface', sharedAuthSurfaceId: 'team',
        profileId: 'primary', groupId: 'team', groupGeneration: 4, observedAtMs: now,
      }),
      recordDiagnostic: event => diagnostics.push(event),
    });
    for (const [sessionId, pid] of [['source', 561], ['shared-sibling', 562]] as const) {
      coordinator.registerSpawnTarget({
        pid, sessionId, agentId: 'claude',
        connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
          [serviceId]: { source: 'connected', selection: 'group', groupId: 'team' },
        } },
        connectedServiceSelectionsEnv: spawnGeneration === null ? {} : {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group', serviceId, groupId: 'team', activeProfileId: 'old',
            fallbackProfileId: 'primary', generation: spawnGeneration,
          }]),
        },
      });
      expect(runtimeRegistry.adoptExactGroupApplicationForSession({
        sessionId, serviceId, groupId: 'team', profileId: 'primary', generation: 4,
        credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
      })?.activeBindings[0]).toMatchObject({ profileId: 'primary', groupGeneration: 4 });
    }
    const failure = {
      sourceSessionId: 'source', serviceId, groupId: 'team', exhaustedProfileId: 'primary', resetAtMs: null,
      committedGeneration: buildConnectedServiceAuthGroupCommittedGenerationFact({
        decisionId: 'synthetic-hard-limit', provenance: 'hard_limit',
        decisionCommittedTarget: { serviceId, groupId: 'team', profileId: 'backup', generation: 5 },
      }),
    } as const;
    try {
      await expect(coordinator.recordRuntimeUsageLimitExhaustionAndFanout(failure))
        .resolves.toMatchObject({ fanoutCandidates: 1 });
      if (newerGeneration) {
        runtimeRegistry.adoptExactGroupApplicationForSession({
          sessionId: unprovenSessionId, serviceId, groupId: 'team', profileId: 'primary',
          generation: 6, credentialRevision: 'csr_bbbbbbbbbbbbbbbbbbbbbb',
        });
      } else {
        expect(runtimeRegistry.adoptProviderObservedGroupAccountForSession({
          sessionId: unprovenSessionId, serviceId, groupId: 'team',
          profileId: 'provider-observed-member', observedAtMs: Date.now() + 1,
        })?.activeBindings[0]).toMatchObject({ groupGeneration: null });
      }
      await expect(coordinator.recordRuntimeUsageLimitExhaustionAndFanout(failure))
        .resolves.toMatchObject({ fanoutCandidates: 0 });
      expect(diagnostics).toContainEqual(expect.objectContaining({
        reason: newerGeneration ? 'registry_binding_group_generation_mismatch' : 'registry_binding_missing_group_generation',
      }));
      if (newerGeneration) {
        // A delayed failure retains its captured generation even after both Sessions advance.
        runtimeRegistry.adoptExactGroupApplicationForSession({
          sessionId: 'source', serviceId, groupId: 'team', profileId: 'primary',
          generation: 6, credentialRevision: 'csr_bbbbbbbbbbbbbbbbbbbbbb',
        });
        await expect(coordinator.recordRuntimeUsageLimitExhaustionAndFanout({ ...failure, sourceGroupGeneration: 4 }))
          .resolves.toMatchObject({ fanoutCandidates: 0 });
      }
    } finally {
      coordinator.disposeInBandQuotaPersistence();
    }
  });

  it('fans out shared-auth-surface sessions without requiring provider account id', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({ status: 'switched' as const, activeProfileId: 'backup', generation: 2, mode: 'hot_apply' as const }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      strategy: 'shared_group_auth_surface' as const,
      sharedAuthSurfaceId: 'team',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: false,
      safeToApply: true,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn },
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'shared_group_auth_surface',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 301], ['same-account', 302]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'claude',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'claude-subscription': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'claude-subscription',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
      coordinator.recordRuntimeAccountIdentityFromSnapshot({
        sessionId,
        serviceId: 'happier.agent.claude/claude-subscription',
        groupId: 'team',
        profileId: 'primary',
        providerAccountId: 'acct-claude',
        accountLabel: null,
        observedAtMs: now,
        source: 'runtime_quota_snapshot',
        proofStrength: 'exact',
        groupGeneration: 4,
      });
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'claude-subscription',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: '',
      resetAtMs: null,
      reason: 'usage_limit',
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests: 0,
    });
    expect(readRuntimeAccountIdentityForFanout).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'same-account',
      serviceId: 'happier.agent.claude/claude-subscription',
      groupId: 'team',
      expectedProfileId: 'primary',
      expectedGroupGeneration: 4,
      reason: 'same_provider_account_exhausted',
    }));
  });

  it('commits one hard-limit group decision and applies its immutable generation to every sibling', async () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({
      status: 'switched' as const,
      activeProfileId: 'backup',
      generation: 9,
      mode: 'hot_apply' as const,
    }));
    const sourceCommittedGeneration = buildConnectedServiceAuthGroupCommittedGenerationFact({
      decisionId: 'source-hard-limit-decision',
      provenance: 'hard_limit',
      decisionCommittedTarget: {
        serviceId: 'openai-codex',
        groupId: 'team',
        profileId: 'backup',
        generation: 9,
        credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
      },
    });
    const fallbackApplyCommittedGeneration = vi.fn(async () => ({
      status: 'unexpected_fallback_apply' as const,
      generation: 9,
    }));
    const applyCommittedGeneration = vi.fn(async (input) => ({
      reconciliationDisposition: 'converged' as const,
      errorCode: null,
      providerAdoptedTarget: {
        ...input.committedGeneration.decisionCommittedTarget,
        proof: {
          status: 'verified' as const,
          source: 'test',
          credentialRevision: input.committedGeneration.decisionCommittedTarget.credentialRevision,
        },
      },
    }));
    const clearAdoptedGeneration = vi.fn(async (
      _input: Parameters<
        ConstructorParameters<typeof ConnectedServiceAuthGroupGenerationConsumer>[0]['clearAdoptedGeneration']
      >[0],
    ) => ({ status: 'cleared' as const }));
    const generationConsumer = new ConnectedServiceAuthGroupGenerationConsumer({
      applyCommittedGeneration,
      clearAdoptedGeneration,
      resolveGenerationApplicationScope: vi.fn(async ({ sessionId }) => ({
        status: 'supported' as const,
        scope: 'per_session_runtime' as const,
        ownerId: sessionId,
      })),
      verifySharedGenerationApplication: vi.fn(async () => null),
    });
    const consumptionResults: Array<Awaited<ReturnType<typeof generationConsumer.consume>>> = [];
    const consumeCommittedAuthGroupGeneration = vi.fn(
      async (input: Parameters<typeof generationConsumer.consume>[0]) => {
        const result = await generationConsumer.consume(input);
        consumptionResults.push(result);
        return result;
      },
    );
    const readRuntimeAccountIdentityForFanout = vi.fn(async (input: Readonly<{ sessionId: string }>) => ({
      status: 'exact' as const,
      providerAccountId: input.sessionId === 'sibling-d' ? 'acct-b' : 'acct-a',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: false,
      safeToApply: true,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn, applyCommittedGeneration: fallbackApplyCommittedGeneration },
      consumeCommittedAuthGroupGeneration,
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'provider_account_id',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      authGroupSwitchCoordinator: {
        switchBeforeTurn: typeof switchBeforeTurn;
        applyCommittedGeneration: typeof fallbackApplyCommittedGeneration;
      };
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;

    for (const [sessionId, pid] of [
      ['source', 701],
      ['sibling-a', 702],
      ['sibling-b', 703],
      ['sibling-c', 704],
      ['sibling-d', 705],
    ] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'codex',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'openai-codex',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
      if (sessionId !== 'source') {
        coordinator.recordRuntimeAccountIdentityFromSnapshot({
          sessionId,
          serviceId: 'openai-codex',
          groupId: 'team',
          profileId: 'primary',
          providerAccountId: sessionId === 'sibling-d' ? 'acct-b' : 'acct-a',
          accountLabel: null,
          observedAtMs: now,
          source: 'runtime_quota_snapshot',
          proofStrength: 'exact',
          groupGeneration: 4,
        });
      }
    }

    await expect(recordAccountExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'openai-codex',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      providerAccountId: 'acct-a',
      resetAtMs: null,
      reason: 'usage_limit',
      committedGeneration: sourceCommittedGeneration,
      sourceRequiresConvergence: false,
    })).resolves.toEqual({
      status: 'recorded',
      // Exact provider-account proof scopes exhaustion attribution only. The committed
      // group generation still reaches the fourth group-bound sibling on acct-b.
      fanoutCandidates: 3,
      fanoutRequests: 4,
    });
    expect(switchBeforeTurn).not.toHaveBeenCalled();
    expect(fallbackApplyCommittedGeneration).not.toHaveBeenCalled();
    expect(consumeCommittedAuthGroupGeneration).toHaveBeenCalledOnce();
    const [consumption] = consumeCommittedAuthGroupGeneration.mock.calls[0]!;
    expect(consumption.committedGeneration).toBe(sourceCommittedGeneration);
    expect(consumption).toEqual(expect.objectContaining({
      switchReason: 'automatic_runtime_failure',
      executionAuthority: 'runtime_recovery',
      sessions: [
        expect.objectContaining({ sessionId: 'sibling-a', activity: 'live' }),
        expect.objectContaining({ sessionId: 'sibling-b', activity: 'live' }),
        expect.objectContaining({ sessionId: 'sibling-c', activity: 'live' }),
        expect.objectContaining({ sessionId: 'sibling-d', activity: 'live' }),
      ],
    }));
    expect(consumptionResults).toEqual([expect.objectContaining({
      acknowledgeable: true,
      outcome: 'adopted_current',
      appliedSessionCount: 4,
      restartRequestedSessionCount: 0,
      skippedIdleSessionCount: 0,
      failedSessionCount: 0,
    })]);
    expect(applyCommittedGeneration).toHaveBeenCalledTimes(4);
    expect(applyCommittedGeneration.mock.calls.map(([input]) => input.sessionId).sort()).toEqual([
      'sibling-a',
      'sibling-b',
      'sibling-c',
      'sibling-d',
    ]);
    expect(applyCommittedGeneration.mock.calls.every(
      ([input]) => input.committedGeneration === sourceCommittedGeneration,
    )).toBe(true);
    expect(clearAdoptedGeneration).toHaveBeenCalledTimes(4);
    expect(clearAdoptedGeneration.mock.calls.every(
      ([input]) => input.providerAdoptedTarget.generation === 9,
    )).toBe(true);
  });

  it.each([
    ['adopted_current', 2],
    ['retryable_not_acknowledged', 0],
  ] as const)('reports committed-generation outcome %s without treating false consumption as success', async (outcome, fanoutRequests) => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const switchBeforeTurn = vi.fn(async () => ({
      status: 'switched' as const,
      activeProfileId: 'backup',
      generation: 2,
      credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
      mode: 'hot_apply' as const,
    }));
    const applyCommittedGeneration = vi.fn(async (input: Readonly<{
      activeProfileId: string;
      generation: number;
      credentialRevision?: string | null;
    }>) => ({
      status: 'generation_apply_failed' as const,
      activeProfileId: input.activeProfileId,
      generation: input.generation,
      errorCode: 'proof_unavailable',
    }));
    const consumeCommittedAuthGroupGeneration = vi.fn(async () => ({
      acknowledgeable: outcome === 'adopted_current',
      outcome,
      appliedSessionCount: 1,
    }));
    const readRuntimeAccountIdentityForFanout = vi.fn(async () => ({
      status: 'exact' as const,
      strategy: 'shared_group_auth_surface' as const,
      sharedAuthSurfaceId: 'team',
      accountLabel: null,
      profileId: 'primary',
      groupId: 'team',
      groupGeneration: 4,
      observedAtMs: now,
      inProviderTurn: false,
      safeToApply: true,
    }));
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      authGroupSwitchCoordinator: { switchBeforeTurn, applyCommittedGeneration },
      consumeCommittedAuthGroupGeneration,
      sameAccountFanoutMinIntervalMs: 0,
      sameAccountFanoutStrategyResolver: async (): Promise<SameAccountFanoutStrategy> => 'shared_group_auth_surface',
      readRuntimeAccountIdentityForFanout,
    } as ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0] & {
      sameAccountFanoutMinIntervalMs: number;
      sameAccountFanoutStrategyResolver: () => Promise<SameAccountFanoutStrategy>;
      readRuntimeAccountIdentityForFanout: typeof readRuntimeAccountIdentityForFanout;
    }) as RuntimeIdentityFanoutCoordinator;
    for (const [sessionId, pid] of [['source', 401], ['same-account', 402]] as const) {
      coordinator.registerSpawnTarget({
        pid,
        agentId: 'claude',
        sessionId,
        connectedServicesBindingsRaw: {
          v: 1,
          bindingsByServiceId: {
            'claude-subscription': {
              source: 'connected',
              selection: 'group',
              groupId: 'team',
            },
          },
        },
        connectedServiceSelectionsEnv: {
          [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
            kind: 'group',
            serviceId: 'claude-subscription',
            groupId: 'team',
            activeProfileId: 'primary',
            fallbackProfileId: 'backup',
            generation: 4,
          }]),
        },
      } as Parameters<ConnectedServiceQuotasCoordinator['registerSpawnTarget']>[0] & { agentId: string });
    }

    await expect(recordRuntimeUsageLimitExhaustionAndFanoutForTest(coordinator, {
      sourceSessionId: 'source',
      serviceId: 'claude-subscription',
      groupId: 'team',
      exhaustedProfileId: 'primary',
      resetAtMs: null,
      committedGeneration: hardLimitCommittedGenerationForTest({
        serviceId: 'claude-subscription',
        groupId: 'team',
        credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
      }),
    })).resolves.toEqual({
      status: 'recorded',
      fanoutCandidates: 1,
      fanoutRequests,
    });
    expect(consumeCommittedAuthGroupGeneration).toHaveBeenCalledWith(expect.objectContaining({
      committedGeneration: expect.objectContaining({
        decisionCommittedTarget: expect.objectContaining({
          profileId: 'backup',
          generation: 2,
          credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
        }),
      }),
      executionAuthority: 'runtime_recovery',
      sessions: expect.arrayContaining([
        expect.objectContaining({ sessionId: 'same-account', activity: 'live' }),
        expect.objectContaining({ sessionId: 'source', activity: 'live' }),
      ]),
    }));
    expect(applyCommittedGeneration).not.toHaveBeenCalled();
  });

  it('exposes fresh quota snapshots as central quota_probe_fresh proof without account-adoption proof', () => {
    const now = 1_000_000;
    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;
    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
    });
    const snapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'backup',
      fetchedAt: now - 10_000,
      staleAfterMs: 300_000,
      planLabel: null,
      accountLabel: null,
      meters: [{
        meterId: 'weekly',
        label: 'Weekly',
        used: 10,
        limit: 100,
        unit: 'requests',
        utilizationPct: 10,
        remainingPct: 90,
        resetsAt: now + 300_000,
        status: 'ok',
        details: {},
      }],
    };
    const materialFingerprint = coordinator.computeQuotaSnapshotMaterialFingerprint(snapshot);

    expect(coordinator.resolveQuotaProbeFreshProof({
      serviceId: 'openai-codex',
      profileId: 'backup',
      expectedAppliedIdentity: {
        serviceId: 'openai-codex',
        profileId: 'backup',
        groupId: 'team',
        groupGeneration: 8,
        providerAccountId: 'acct-provider-a',
        materialFingerprint,
      },
      snapshotAppliedIdentity: {
        serviceId: 'openai-codex',
        profileId: 'backup',
        groupId: 'team',
        groupGeneration: 8,
        providerAccountId: 'acct-provider-a',
        materialFingerprint,
      },
      snapshot,
    })).toEqual({
      status: 'proof',
      proofKind: 'quota_probe_fresh',
    });
  });

  it('routes probed group member quota snapshot writes through canonical account usage when available', async () => {
    const now = 1_000_000;
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();

    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };

    const record = buildConnectedServiceCredentialRecord({
      now,
      serviceId: 'openai-codex',
      profileId: 'backup',
      kind: 'oauth',
      expiresAt: now + 60_000,
      oauth: {
        accessToken: 'access',
        refreshToken: 'refresh',
        idToken: null,
        scope: null,
        tokenType: null,
        providerAccountId: 'acct',
        providerEmail: 'user@example.com',
      },
    });

    // Canonical advertised-V4 group owner: the group-member probe resolves its targets through
    // the runtime's listGroupQuotaTargets owner and executes quota reads through the plugin
    // quota leaf (establishedRuntimeOwner). The legacy scalar fetcher stays at the true fetch
    // seam and is never consulted by the probe.
    const backupProfile = {
      ref: { service: CODEX_QUALIFIED_SERVICE, accountId: 'backup' },
      status: 'connected' as const,
      authenticationModeId: 'oauth',
      revisionSemantics: 'revisioned' as const,
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationReady: true,
      configurationRevision: null,
      providerIdentity: { accountId: 'acct' },
      displayName: 'backup@example.com',
      scopes: [],
    } satisfies QualifiedConnectedAccountProfileV4;
    const readGroup = vi.fn(async (): Promise<QualifiedConnectedAccountGroupV4> =>
      buildQualifiedConnectedAccountGroupV4Fixture({
        groupId: 'team',
        activeProfileId: 'primary',
        generation: 4,
        memberProfileIds: ['primary', 'backup'],
      }));
    const listGroupQuotaTargets = vi.fn(async () => [{
      profile: backupProfile,
      groupGeneration: 4,
    }]);
    const invokeWithReceipt = vi.fn(async () => ({
      result: {
        observedAtMs: now,
        limits: [{ id: 'weekly', used: 0, remaining: 100, resetsAtMs: now + 60_000 }],
      },
      basis: {
        credentialRevision: backupProfile.credentialRevision,
        credentialConfigurationRevision: null,
        isCurrent: () => true,
      },
    }));
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => null),
      getConnectedServiceCredentialPlain: vi.fn(async () => ({ content: { t: 'plain' as const, v: record }, revisionSemantics: 'revisioned' as const, credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' })),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const accountUsageStore = createProviderAccountUsageStore();

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      runtimeQuotaSnapshots,
      accountUsageStore,
      qualifiedConnectedAccountRuntime: {
        resolvePeerClass: () => 'advertised_v4' as const,
        establishedRuntimeOwner: { invokeWithReceipt },
        listScheduledAccounts: vi.fn(async () => []),
        listAccounts: vi.fn(async () => [backupProfile]),
        listGroupQuotaTargets,
        readGroup,
        readQuota: async () => null,
      } as unknown as QualifiedConnectedAccountQuotaRuntime,
    });
    const probeGroupQuotaSnapshots = (coordinator as unknown as {
      probeGroupQuotaSnapshots?: (input: Readonly<{
        serviceId: 'openai-codex';
        groupId: string;
        profileIds: readonly string[];
      }>) => Promise<unknown>;
    }).probeGroupQuotaSnapshots?.bind(coordinator);
    expect(typeof probeGroupQuotaSnapshots).toBe('function');
    if (!probeGroupQuotaSnapshots) return;

    await expect(probeGroupQuotaSnapshots({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileIds: ['backup'],
    })).resolves.toEqual({
      status: 'complete',
      requestedProfileCount: 1,
      completedProfileCount: 1,
      readProfileCount: 1,
    });

    // The probe executed through the advertised-V4 runtime owner, not the legacy fetcher.
    expect(listGroupQuotaTargets).toHaveBeenCalledWith(expect.objectContaining({
      service: CODEX_QUALIFIED_SERVICE,
      groupId: 'team',
      accountIds: ['backup'],
    }));
    expect(invokeWithReceipt).toHaveBeenCalledTimes(1);
    expect(invokeWithReceipt).toHaveBeenCalledWith(expect.objectContaining({
      account: backupProfile.ref,
      operation: { kind: 'quota' },
    }));
    // The legacy-keyed runtime snapshot store stays empty; canonical account usage is the owner.
    expect(runtimeQuotaSnapshots.getSnapshot({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'backup',
    })).toBeNull();
    expect(accountUsageStore.resolveBySource({
      serviceId: 'openai-codex',
      profileId: 'backup',
      bindingKind: 'group_member',
      groupId: 'team',
      groupGeneration: 4,
    })).toEqual(expect.objectContaining({
      providerId: CODEX_QUALIFIED_SERVICE_ID,
      accountLabel: 'backup@example.com',
      meters: [expect.objectContaining({
        meterId: 'weekly',
        utilizationPct: 0,
        remainingPct: 100,
        resetsAt: now + 60_000,
        status: 'ok',
      })],
    }));
    expect(accountUsageStore.listSnapshots()).toHaveLength(1);
  });

  it('does not hydrate persisted connected-service quota snapshots for requested group members', async () => {
    const now = 1_000_000;
    const runtimeQuotaSnapshots = new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore();

    const credentials: Credentials = {
      token: 'happy-token',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(9) },
    };

    const snapshot: ConnectedServiceQuotaSnapshotV1 = {
      v: 1,
      serviceId: 'openai-codex',
      profileId: 'backup',
      fetchedAt: now,
      staleAfterMs: 300_000,
      planLabel: 'Pro',
      accountLabel: 'backup@example.com',
      meters: [
        {
          meterId: 'weekly',
          label: 'Weekly',
          used: null,
          limit: null,
          unit: 'unknown',
          utilizationPct: 20,
          remainingPct: 80,
          resetsAt: now + 60_000,
          status: 'ok',
          details: {},
        },
      ],
    };
    const api = {
      getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      getConnectedServiceQuotaSnapshotPlain: vi.fn(async () => ({
        content: { t: 'plain' as const, v: snapshot },
        metadata: {
          fetchedAt: now,
          staleAfterMs: 300_000,
          status: 'ok' as const,
        },
      })),
      getConnectedServiceCredentialPlain: vi.fn(async () => null),
      getConnectedServiceQuotaSnapshotSealed: vi.fn(async () => null),
      getConnectedServiceCredentialSealed: vi.fn(async () => null),
    } as unknown as QuotaApi;

    const coordinator = createQuotaCoordinatorFixture({
      api,
      credentials,
      now: () => now,
      randomBytes: (length: number) => randomBytes(length),
      runtimeQuotaSnapshots,
    });
    const hydratePersistedQuotaSnapshotsForGroup = (coordinator as unknown as {
      hydratePersistedQuotaSnapshotsForGroup?: (input: Readonly<{
        serviceId: 'openai-codex';
        groupId: string;
        profileIds: readonly string[];
      }>) => Promise<void>;
    }).hydratePersistedQuotaSnapshotsForGroup?.bind(coordinator);
    expect(hydratePersistedQuotaSnapshotsForGroup).toBeUndefined();

    expect(runtimeQuotaSnapshots.getSnapshot({
      serviceId: 'openai-codex',
      groupId: 'team',
      profileId: 'backup',
    })).toBeNull();
    expect(api.getConnectedServiceQuotaSnapshotPlain).not.toHaveBeenCalled();
  });
















});
