import type { AgentPluginAccountSettingsSource } from '@/plugins/runtime/agentPluginSettings';
import { isConnectedAccountStatusConsented, resolveConnectedAccountStatusConsentContext } from '@/daemon/connectedServices/consent/connectedAccountStatusConsent';
import { resolveAgentAccountSettingsApplicationContext } from '@/plugins/runtime/agentPluginSettings';
import { notifyProviderAccountSettingsMaterialization } from '@/daemon/lifecycle/providerAccountSettingsMaterializations';
import { randomUUID } from 'node:crypto';
import { PluginAccountSettingsValuesV1Schema } from '@happier-dev/protocol/plugins/settings/accountSettingsV1';
import packageJson from '../../../../package.json' with { type: 'json' };
import type { AgentLaunchMaterialization, AgentLaunchMaterializationTarget } from '@/daemon/agentIsolation/agentLaunchMaterials';
import type { AgentLaunchSelectedMaterial } from '@/daemon/agentIsolation/agentLaunchFrame';
import { AGENT_LAUNCH_NATIVE_HOME_RELATIVE_PATH, resolveAgentLaunchNativeHome } from '@/daemon/agentIsolation/agentLaunchNativeHome';
import type { ConnectedServiceStateSharingDescriptor } from '@/agent/catalog/types';
import { lstat, mkdir, realpath, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import {
  runWithConnectedAccountMaterializationPurposeScope,
  runWithConnectedAccountMaterializationSnapshotReuse,
} from '../establishedAccountRead';
import { sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { resolveConnectedServicesProviderStateSharingPolicyV1 } from '@happier-dev/protocol/account/settings/connected-services';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { isCloudRuntimeDescriptor } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import type { AccountSettings, ConnectedAccountServiceKey, ConnectedServiceCredentialRecordV1, ConnectedServiceId, QualifiedConnectedAccountPurposeBindingV1, RuntimeDescriptorV1 } from '@happier-dev/protocol';
import {
  resolveConnectedAccountRequestAuthCapabilityPath,
} from '@happier-dev/agents/request-auth';
import {
  CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV,
} from '@happier-dev/plugin-sdk/connected-accounts';
import type { AgentSessionConnectedAccountSelection } from '@happier-dev/plugin-sdk/agents/runtime';

import type { CatalogAgentId } from '@/agent/catalog/ids';
import { logger } from '@/utils/logger';
import { resolveHomeDirFromEnvironment } from '@/utils/path/expandHomeDirPath';
import { readRetainedExecutionRunRecords } from '@/daemon/executionRunRegistry';
import type { RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import { readRequesterHomeWithinActionLifetime } from '@/daemon/sessionEncryption/requesterCurrentness';
import { resolveAgentContributionQualifiedId } from '@/plugins/projection/registry/agentRoutingIdentity';
import type { AgentSpawnQualifiedPurposeBindingSnapshot } from '@/daemon/connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from '@/daemon/connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import type { StablePluginConnectedAccountsOwner } from '@/plugins/runtime/invocation/services/connectedAccounts';
import {
  applyConnectedServiceStateSharingDescriptor,
  resolveConnectedServiceNativeHomeRoot,
} from '@/daemon/connectedServices/stateSharing/applyConnectedServiceStateSharingDescriptor';
import { materializeConnectedServiceNativeHomeCredentials, readConnectedServiceNativeHomeCredentialFiles, removeConnectedServiceNativeHomeCredentials } from '@/daemon/connectedServices/stateSharing/materializeConnectedServiceNativeHomeCredentials';
import type {
  ConnectedServiceResolvedSelection,
  ConnectedServiceMaterializedStateObservationBinding,
  ConnectedServicesMaterializationAuthority,
  ConnectedServicesMaterialization,
  ConnectedServicesMaterializationDiagnostic,
} from '@/daemon/connectedServices/materialization/materializer';
import { createBestEffortCleanupDirectory } from '@/daemon/connectedServices/materialization/materializer';
import { settleStoppedConnectedServiceMaterializedHome } from './cleanup/createConnectedServiceMaterializedHomeCleanupScheduler';
import { findRequesterProjectFile } from './findRequesterProjectFile';
import { normalizeMaterializationKeyForPath } from './normalizeMaterializationKeyForPath';
import { resolveMaterializedStoreRoot } from '@/daemon/sessionEncryption/requesterSessionRuntimeDirectories';
import { copyConnectedServiceHomeEntry } from '../stateSharing/connectedServiceHomeEntrySync';
import { readConnectedServiceStateSharingManifest, writeConnectedServiceStateSharingManifest, type TeamCredentialNativeHomeDelivery } from '../stateSharing/connectedServiceStateSharingManifest';
import { importConnectedServiceSessionFiles, withPreparedConnectedServiceSessionImports, type ConnectedServiceSessionFileImportRoot } from '../stateSharing/importConnectedServiceSessionFiles';
import { verifyResumeReachableThroughCatalog } from '../catalogHooks';
import type { ProcessEnvInput } from '@/utils/processEnv/buildScopedProcessEnv';
import {
  HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_ENV_KEY,
  HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY,
  HAPPIER_CONNECTED_SERVICE_TARGET_MATERIALIZED_ROOT_ENV_KEY,
  serializeConnectedServiceMaterializedEnvKeys,
  serializeConnectedServiceChildSelections,
} from '../connectedServiceChildEnvironment';
import { resolveConnectedServiceMaterializedRootDir } from './resolveConnectedServiceMaterializedRootDir';
import { resolveConnectedServiceTargetMaterializedRoot } from './resolveConnectedServiceTargetMaterializedRoot';
import { resolveConnectedServiceNativeHomeTarget, resolveConnectedServiceNativeHomePurposeSelection } from './resolveConnectedServiceNativeHomeTarget';
import { observeConnectedServiceMaterializationPhase, startConnectedServiceMaterializationPhase } from './materializationPhase';
import { ensurePrivateConnectedServiceMaterializedRoot, isCanonicalConnectedServiceMaterializedRoot } from './privateMaterializedRoot';
import { resolveRequesterNativeHomeEnvironment, shareNpmDownloads, supportsConnectedServiceNativeHome } from './requesterNativeHome';
import { assertQualifiedConnectedAccountLaunchUsesProduced, materializeQualifiedConnectedAccountLaunchUses } from './materializeQualifiedConnectedAccountLaunchUses';
import {
  createExactV021ConnectedServiceMaterializationOwner,
  materializeExactV021AgentLaunchProjection,
} from '../compatibility/exactV021ConnectedServiceMaterialization';
import { runSerializedMaterialization, runSerializedMaterializationPromotion } from './rootQueue';
export { runSerializedMaterialization, runSerializedMaterializationPromotion } from './rootQueue';

/** Fold the selected native Provider config into the incumbent member launch material. */
export function projectMemberProviderNativeHome(input: Readonly<{
  descriptor?: ConnectedServiceStateSharingDescriptor | null;
  material: AgentLaunchMaterialization;
  memberNativeConfig?: readonly AgentLaunchSelectedMaterial[];
}>): AgentLaunchMaterialization {
  if (!input.memberNativeConfig?.length) return input.material;
  const nativeHome = resolveAgentLaunchNativeHome(input.material.runtimeHome, input.descriptor, 'provider_binding');
  if (!nativeHome) return input.material;
  const files = new Map(input.material.selectedMaterials.map(file => [file.relativePath, file]));
  for (const file of input.memberNativeConfig) {
    const relativePath = `${AGENT_LAUNCH_NATIVE_HOME_RELATIVE_PATH}/${file.relativePath}`;
    files.set(relativePath, { ...file, relativePath });
  }
  return Object.freeze({ ...input.material,
    environment: Object.freeze({ ...input.material.environment, ...nativeHome.environment }),
    selectedMaterials: Object.freeze([...files.values()]),
  });
}

export class ConnectedServiceMaterializationBlockedError extends Error {
  readonly code = 'connected_service_materialization_blocked';
  readonly diagnostics: readonly ConnectedServicesMaterializationDiagnostic[];

  constructor(diagnostics: readonly ConnectedServicesMaterializationDiagnostic[]) {
    super('Connected service materialization blocked');
    this.name = 'ConnectedServiceMaterializationBlockedError';
    this.diagnostics = diagnostics;
  }
}

const activeMaterializationAttemptByRootDir = new Map<string, string>();

export class ConnectedServiceMaterializationSupersededError extends Error {
  readonly code = 'connected_service_materialization_superseded';

  constructor(rootDir: string) {
    super(`Connected-service materialization for ${rootDir} was superseded by a newer attempt`);
    this.name = 'ConnectedServiceMaterializationSupersededError';
  }
}

function forgetActiveAttemptIfCurrent(rootDir: string, attemptId: string): void {
  if (activeMaterializationAttemptByRootDir.get(rootDir) === attemptId) {
    activeMaterializationAttemptByRootDir.delete(rootDir);
  }
}

function assertActiveAttempt(params: Readonly<{
  rootDir: string;
  attemptId: string;
  cleanupRoot: () => void;
}>): void {
  if (activeMaterializationAttemptByRootDir.get(params.rootDir) === params.attemptId) {
    return;
  }
  params.cleanupRoot();
  throw new ConnectedServiceMaterializationSupersededError(params.rootDir);
}

function rewriteEnvRoot(
  env: Readonly<Record<string, string>>,
  fromRoot: string,
  toRoot: string,
): Record<string, string> {
  const rewritten: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    const rel = relative(fromRoot, value);
    rewritten[key] = rel === ''
      ? toRoot
      : !rel.startsWith('..') && !isAbsolute(rel)
        ? join(toRoot, rel)
        : value;
  }
  return rewritten;
}

function rewritePathRoot(
  value: string,
  fromRoot: string,
  toRoot: string,
): string {
  const rel = relative(fromRoot, value);
  return rel === ''
    ? toRoot
    : !rel.startsWith('..') && !isAbsolute(rel)
      ? join(toRoot, rel)
      : value;
}

type MaterializationArtifactWrite = <T>(write: () => Promise<T>) => Promise<T>;

async function settleAllOrThrowFirst<T>(promises: ReadonlyArray<Promise<T>>): Promise<T[]> {
  const settled = await Promise.allSettled(promises);
  const values: T[] = [];
  let firstRejection: { reason: unknown } | undefined;
  for (const result of settled) {
    if (result.status === 'rejected') {
      if (!firstRejection) firstRejection = { reason: result.reason };
    } else if (!firstRejection) {
      values.push(result.value);
    }
  }
  if (firstRejection) throw firstRejection.reason;
  return values;
}

async function materializeQualifiedConnectedAccountLaunchForSpawn(params: Readonly<{
  agentLaunchTarget?: AgentLaunchMaterializationTarget;
  signal?: AbortSignal;
  retainCleanup?: (cleanup: () => Promise<void>) => Promise<() => void>;
  agentId: CatalogAgentId;
  materializationKey: string;
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  activeServerDir: string;
  rootDir: string;
  probePurpose?: 'probe';
  runtimeDescriptorV1?: RuntimeDescriptorV1;
  vendorResumeId?: string | null;
  candidatePersistedSessionFile?: string | null;
  previousMaterializedRoot?: string | null;
  sessionDirectory?: string | null;
  processEnv?: ProcessEnvInput;
  allowNativeAccountState?: boolean;
  accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
  connectedAccountsOwner?: Parameters<typeof materializeQualifiedConnectedAccountLaunchUses>[0]['connectedAccountsOwner'];
  isAccountRuntimeCurrent?: () => Promise<boolean>;
  accountSettings?: AccountSettings | Readonly<Record<string, unknown>> | null;
  snapshot?: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  requestAuthRequired: boolean;
  legacyV021?: boolean;
  nativeHomeOnly?: boolean;
  recordsByServiceId: ReadonlyMap<ConnectedServiceId, ConnectedServiceCredentialRecordV1>;
  exactPurposeBindingSubjectId?: string;
  purposeBindingSessionId?: string;
  writeArtifacts?: MaterializationArtifactWrite;
  waitForArtifactWrite?: () => Promise<void>;
  registerSecretValues?: (values: readonly string[]) => Promise<void>;
}>): Promise<ConnectedServicesMaterialization> {
  const lease = await observeConnectedServiceMaterializationPhase(params, 'plugin_registry',
    () => acquireAuthoritativePluginRuntimeRegistryLease());
  const signalController = new AbortController();
  const abort = () => signalController.abort(params.signal?.reason);
  params.signal?.addEventListener('abort', abort, { once: true });
  if (params.signal?.aborted) abort();
  const writeArtifacts: MaterializationArtifactWrite = params.writeArtifacts ?? (async write => await write());
  const retainedCredentialFileCleanups: Array<() => void | Promise<void>> = [];
  let cleanupPromise: Promise<void> | undefined;
  const cleanup = (): Promise<void> => cleanupPromise ??= (async () => {
    signalController.abort();
    params.signal?.removeEventListener('abort', abort);
    // File leases must outlive an already-started host write, which may still
    // be creating their protected parent. Never wait for credential transport.
    const failures: unknown[] = [];
    try { await params.waitForArtifactWrite?.(); } catch (error) { failures.push(error); }
    const results = await Promise.allSettled(retainedCredentialFileCleanups.splice(0).map(async dispose => await dispose()));
    failures.push(...results.flatMap(result => result.status === 'rejected' ? [result.reason] : []));
    // A cancelled credential transport may never settle to reach finally.
    // Release this same idempotent lease after its known host resources close.
    try { await lease.release(); } catch (error) { failures.push(error); }
    if (failures.length > 0) throw new AggregateError(failures, 'Connected Account materialization cleanup failed');
  })();

  try {
    if (params.retainCleanup) await params.retainCleanup(cleanup);
    signalController.signal.throwIfAborted();
    const contribution = lease.registry.contributes.agentDefinitionsById.get(
      params.agentId,
    );
    const catalogEntry = lease.registry.acquireAgentCatalogEntry
      ? await lease.registry.acquireAgentCatalogEntry(params.agentId)
      : contribution?.catalogEntry ?? null;
    const snapshot = params.snapshot ?? (params.legacyV021
      ? resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
          agentId: params.agentId,
          bindings: {
            v: 2,
            bindingsByServiceId: Object.fromEntries(
              [...params.recordsByServiceId].map(([serviceId, record]) => [
                serviceId,
                {
                  source: 'connected' as const,
                  selection: 'profile' as const,
                  profileId: record.profileId,
                },
              ]),
            ),
          },
          contributions: lease.registry.contributes,
          catalogEntry,
        })
      : null);
    if (!snapshot && !params.legacyV021 && !params.nativeHomeOnly) {
      throw new Error('Connected Account launch declaration is unavailable');
    }
    const exactV021Owner = params.legacyV021
      ? createExactV021ConnectedServiceMaterializationOwner({
          agentId: params.agentId,
          registry: lease.registry,
          purposeBindings: snapshot?.bindings ?? Object.freeze([]),
          recordsByServiceId: params.recordsByServiceId,
        })
      : null;
    const projectionOnly = exactV021Owner?.projectionOnly === true;
    const connectedAccountsOwner = exactV021Owner
      ?? params.connectedAccountsOwner ?? lease.registry.resolveConnectedAccountPurposeBindingOwner?.();
    if (!connectedAccountsOwner && !params.nativeHomeOnly) {
      throw new Error('Connected Account launch authority is unavailable');
    }
    const identity = contribution?.identity;
    const sessionAccountsByPurposeKey = new Map<string, AgentSessionConnectedAccountSelection>();
    if (!params.legacyV021 && identity && snapshot && isCloudRuntimeDescriptor(params.runtimeDescriptorV1)) {
      // HTTP-only purposes acquire credentials in the admitted runtime. Carry
      // their exact selected identity so the runtime can request that account.
      const agentId = resolveAgentContributionQualifiedId(identity);
      const requestTimePurposeKeys = new Set((snapshot.authorizedPurposes ?? [])
        .filter(({ purpose, materializationKinds }) => materializationKinds?.length === 1
          && materializationKinds[0] === 'httpHeaders'
          && resolveAgentContributionQualifiedId(purpose.consumer) === agentId)
        .map(({ purpose }) => qualifiedPurposeKey(purpose)));
      for (const { purpose, target } of snapshot.bindings) {
        const key = qualifiedPurposeKey(purpose);
        if (target.kind !== 'account' || !requestTimePurposeKeys.has(key)) continue;
        sessionAccountsByPurposeKey.set(key, Object.freeze({
          purpose: purpose.purpose,
          account: Object.freeze({ service: Object.freeze({ ...target.account.service }), accountId: target.account.accountId }),
        }));
      }
    }
    // Every Connected Account materialization of this launch reports what it may write into the
    // Agent's env or runtime home; the launch owner keeps those values out of the transcript.
    const secretValues = new Set<string>();
    const materializeAccount: StablePluginConnectedAccountsOwner['materialize'] = async input => {
      if (!connectedAccountsOwner) throw new Error('Connected Account launch authority is unavailable');
      const materializationSecretValues: string[] = [];
      const materialization = await runWithConnectedAccountMaterializationPurposeScope(
        qualifiedPurposeKey(input.purpose),
        () => connectedAccountsOwner.materialize({ ...input,
          observeMaterializationSecretValues: (values) => {
            for (const value of values) {
              if (value.length === 0) continue;
              secretValues.add(value);
              materializationSecretValues.push(value);
            }
            input.observeMaterializationSecretValues?.(values);
          } }),
      );
      // A live Session's runner holds these values before any file or env carrying them is written.
      if (params.registerSecretValues && materializationSecretValues.length > 0) {
        await params.registerSecretValues(materializationSecretValues);
      }
      // The purpose owner verifies this exact Account before and after producing
      // credentials. A declared target or a native home alone is not such proof.
      if (!params.legacyV021 && input.expectedAccount) {
        const purposeKey = qualifiedPurposeKey(input.purpose);
        const consentContext = resolveConnectedAccountStatusConsentContext(lease.registry.contributes, input.expectedAccount.service);
        // Stamped for consent-declaring services only: their runtime gates verification lookups on it.
        const accountStatusConsented = consentContext?.consent != null && isConnectedAccountStatusConsented({
          context: consentContext,
          accountId: input.expectedAccount.accountId,
          poolMember: (snapshot?.bindings ?? []).some(binding => binding.target.kind === 'group'
            && qualifiedPurposeKey(binding.purpose) === purposeKey),
          accountSettings: params.accountSettings ?? null,
        });
        sessionAccountsByPurposeKey.set(purposeKey, Object.freeze({
          purpose: input.purpose.purpose,
          ...(materialization.usageAccountScope === undefined ? {} : { usageAccountScope: materialization.usageAccountScope }),
          ...(accountStatusConsented ? { accountStatusConsented: true as const } : {}),
          account: Object.freeze({ service: Object.freeze({ ...input.expectedAccount.service }),
            accountId: input.expectedAccount.accountId }),
        }));
      }
      return materialization;
    };
    const currentRuntime = identity
      ? lease.registry.pluginFinalPolicyCurrentRuntimesById?.get(identity.pluginId)
      : null;
    const credentialFileOwner =
      lease.registry.resolveManagedServiceCredentialFileOwner?.();
    const stateSharingDescriptor =
      await catalogEntry?.getConnectedServiceStateSharingDescriptor?.() ?? null;
    const nativeHome = supportsConnectedServiceNativeHome(stateSharingDescriptor, params.allowNativeAccountState === false)
      ? stateSharingDescriptor?.nativeHome
      : undefined;
    const expectedAccountsByPurposeKey = new Map(
      (snapshot?.bindings ?? []).flatMap((binding) => (
        binding.target.kind === 'account'
          ? [[qualifiedPurposeKey(binding.purpose), binding.target.account] as const]
          : []
      )),
    );
    const nativeHomeSelection = stateSharingDescriptor?.nativeHome
      ? resolveConnectedServiceNativeHomePurposeSelection({ nativeHome: stateSharingDescriptor.nativeHome, snapshot })
      : { purposes: [], prepareWithoutFiles: false };
    if (!projectionOnly && stateSharingDescriptor?.providerSupportStatus === 'supported'
      && stateSharingDescriptor.nativeHome && nativeHomeSelection.purposes.length > 0) {
      if (!connectedAccountsOwner) throw new Error('Connected Account launch authority is unavailable');
      const owner = connectedAccountsOwner;
      const bindingEntries = await Promise.all(
        nativeHomeSelection.purposes.map(async (scope) => {
          const purposeKey = qualifiedPurposeKey(scope.purpose);
          const binding = await observeConnectedServiceMaterializationPhase(params, 'binding_read', () => readRequesterHomeWithinActionLifetime(() => owner.getBinding({
            purpose: scope.purpose,
            serviceRefs: scope.serviceRefs,
            requireSelected: true,
            ...(params.exactPurposeBindingSubjectId
              ? { exactPurposeBindingSubjectId: params.exactPurposeBindingSubjectId } : {}),
            ...(params.purposeBindingSessionId ? { sessionId: params.purposeBindingSessionId } : {}),
            signal: signalController.signal,
          }), params.signal));
          return { purposeKey, binding };
        }),
      );
      signalController.signal.throwIfAborted();
      for (const { purposeKey, binding } of bindingEntries) {
        if (!binding) {
          const error = new Error('Connected Account native-home binding is unavailable');
          logger.infoFile('[CONNECTED ACCOUNT] Native-home binding rejected', {
            phase: 'binding_read', agentId: params.agentId, purposeKey,
            sessionId: params.purposeBindingSessionId,
            materializationKey: params.materializationKey, error,
          });
          throw error;
        }
        const expected = expectedAccountsByPurposeKey.get(purposeKey);
        if (expected && !sameQualifiedConnectedAccountRef(expected, binding.account)) {
          throw new Error('Connected Account native-home binding changed');
        }
        expectedAccountsByPurposeKey.set(purposeKey, Object.freeze({
          service: Object.freeze({ ...binding.account.service }), accountId: binding.account.accountId,
        }));
      }
    }
    let memberAccountSettingsApplication: import('@/daemon/agentIsolation/agentLaunchFrame').AgentLaunchAccountSettingsApplication | undefined;
    return await runWithConnectedAccountMaterializationSnapshotReuse(async (): Promise<ConnectedServicesMaterialization> => {
    const launchEnvironment: Awaited<ReturnType<typeof materializeQualifiedConnectedAccountLaunchUses>> = snapshot && connectedAccountsOwner && !projectionOnly
      ? await observeConnectedServiceMaterializationPhase(params, 'launch_credentials', () => materializeQualifiedConnectedAccountLaunchUses({
        connectedAccountsOwner: {
          getBinding: input => connectedAccountsOwner.getBinding(input),
          materialize: materializeAccount,
        },
        credentialFileOwner,
        snapshot,
        processEnvironment: params.processEnv,
        ...(params.exactPurposeBindingSubjectId
          ? { exactPurposeBindingSubjectId: params.exactPurposeBindingSubjectId }
          : {}),
        ...(params.purposeBindingSessionId
          ? { sessionId: params.purposeBindingSessionId }
          : {}),
        signal: signalController.signal,
        agentLaunchTarget: params.agentLaunchTarget,
        deferToNativeHome: nativeHome !== undefined,
        writeArtifacts,
        expectedAccountsByPurposeKey,
        ...(identity && currentRuntime
          ? {
              credentialFileScope: Object.freeze({
                occurrenceId: currentRuntime.occurrenceId,
                pluginId: identity.pluginId,
                contributionQualifiedId: resolveAgentContributionQualifiedId({
                  pluginId: identity.pluginId,
                  localId: identity.localId,
                }),
                operationId: params.materializationKey,
              }),
              retainCredentialFileCleanup(cleanupLease: Readonly<{
                dispose(): void | Promise<void>;
              }>) {
                retainedCredentialFileCleanups.push(() => cleanupLease.dispose());
              },
            }
          : {}),
      }))
      : Object.freeze({ env: Object.freeze({}), unsetEnvKeys: Object.freeze([]), producedPurposeKeys: Object.freeze([]) });

    signalController.signal.throwIfAborted();
    const producedPurposeKeys = new Set(launchEnvironment.producedPurposeKeys);
    const env: Record<string, string> = { ...launchEnvironment.env };
    const agentSelectedMaterials: AgentLaunchSelectedMaterial[] = [
      ...(launchEnvironment.agentLaunchMaterials?.selectedMaterials ?? []),
    ];
    const agentEnvironment: Record<string, string> = { ...(launchEnvironment.agentLaunchMaterials?.environment ?? {}) };
    if (params.requestAuthRequired) {
      env[CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV] =
        resolveConnectedAccountRequestAuthCapabilityPath(params.rootDir);
    }
    const diagnostics: ConnectedServicesMaterializationDiagnostic[] = [];
    let materializedStateObservationBinding: ConnectedServiceMaterializedStateObservationBinding | undefined;
    let modelContextWindows: Readonly<Record<string, number>> | undefined;
    const mergeSharedStateFile = await catalogEntry?.getConnectedServiceSharedStateFileMerge?.() ?? undefined;
    // The operation directory only becomes a native home when the Agent's
    // native-home projection uses it. Keep the exact v0.2.1 layout intact.
    let targetMaterializedRoot: string | null = params.legacyV021 ? params.rootDir : null;
    // Requester isolation is separate from sharing state with the Machine's native Agent.
    if (params.nativeHomeOnly && !nativeHome) {
      throw new Error('agent_native_home_unavailable');
    }
    if (stateSharingDescriptor && nativeHome) {
      const homesRoot = join(params.activeServerDir, 'daemon', 'connected-services', 'homes');
      const homesRootIsOwned = await isCanonicalConnectedServiceMaterializedRoot({
        baseDir: params.activeServerDir, rootDir: homesRoot, allowMissing: true,
      });
      const durableTarget = resolveConnectedServiceNativeHomeTarget({
        agentId: params.agentId, activeServerDir: params.activeServerDir,
        nativeHome, snapshot, expectedAccountsByPurposeKey, probePurpose: params.probePurpose,
      });
      if (durableTarget) {
        if (!homesRootIsOwned || !await isCanonicalConnectedServiceMaterializedRoot({
          baseDir: homesRoot, rootDir: durableTarget, allowMissing: true,
        })) throw new Error('connected_service_materialization_root_unsafe');
      }
      const nativeRoot = durableTarget ?? params.rootDir;
      // Another person's launch never reads this computer's native login, so it
      // always gets its own home, even when its sign-in is only an environment key.
      const requesterOwnedHome = params.allowNativeAccountState === false;
      const durableNativeHome = nativeRoot !== params.rootDir;
      // A Session's own home stays; the accounts in it are chosen anew at every start.
      const dropUnselectedAccounts = async (selected: Readonly<Record<string, Uint8Array>> = {}) => {
        if (durableNativeHome || params.rootDir !== params.previousMaterializedRoot) return;
        await writeArtifacts(() => removeConnectedServiceNativeHomeCredentials({
          targetRoot: nativeRoot,
          declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries.filter(entry => !Object.hasOwn(selected, entry)),
        }));
      };
      const prepareNativeHome = async (
        existingManifest: Awaited<ReturnType<typeof readConnectedServiceStateSharingManifest>>,
        configInputFileIds?: readonly string[],
      ) => {
        signalController.signal.throwIfAborted();
        const allowNativeState = params.allowNativeAccountState !== false;
        const sourceEnvironment = Object.freeze(Object.fromEntries(
          Object.entries(allowNativeState ? params.processEnv ?? process.env : {}).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        ));
        const policy = resolveConnectedServicesProviderStateSharingPolicyV1(
          (params.accountSettings as Readonly<Record<string, unknown>> | null | undefined)
            ?.connectedServicesProviderStateSharingSettingsV1,
          params.agentId,
        );
        if (!allowNativeState && !params.previousMaterializedRoot) {
          throw new Error('Requester materialized home identity unavailable');
        }
        const sourceRoots = new Set<string>();
        if (params.probePurpose !== 'probe') {
          if (params.previousMaterializedRoot) sourceRoots.add(params.previousMaterializedRoot);
          if (durableNativeHome) sourceRoots.add(nativeRoot);
          const priorHomeDeclaration = nativeHome.runtimeDescriptorHome;
          const runtimeDescriptor = params.runtimeDescriptorV1;
          if (priorHomeDeclaration && runtimeDescriptor?.agentId === params.agentId
            && runtimeDescriptor.agent[priorHomeDeclaration.scopeField] === priorHomeDeclaration.scopeValue) {
            const previousHome = runtimeDescriptor.agent[priorHomeDeclaration.pathField];
            if (homesRootIsOwned && typeof previousHome === 'string' && isAbsolute(previousHome)
              && await isCanonicalConnectedServiceMaterializedRoot({ baseDir: homesRoot, rootDir: previousHome })) {
              sourceRoots.add(previousHome);
            }
          }
        }
        const nativeSourceRoot = allowNativeState ? resolveConnectedServiceNativeHomeRoot({
          nativeHome, sourceEnvironment, homeDir: resolveHomeDirFromEnvironment(sourceEnvironment),
        }) : params.previousMaterializedRoot!;
        const applyAccountSettings = catalogEntry?.applyAccountSettings;
        let accountSettingsContext = applyAccountSettings ? await (() => {
          if (!identity) throw new Error('Agent Account settings identity is unavailable');
          return resolveAgentAccountSettingsApplicationContext({
            registry: lease.registry, identity, source: params.accountPluginSettingsSource,
            allowNativeAccountState: allowNativeState, signal: signalController.signal,
          });
        })() : undefined;
        if (applyAccountSettings && catalogEntry?.resolveAccountSettingsApplication) {
          const pluginSettings = await catalogEntry.resolveAccountSettingsApplication(accountSettingsContext);
          accountSettingsContext = { pluginSettings };
          if (params.agentLaunchTarget && identity && pluginSettings?.account) {
            const declaration = lease.registry.contributes.pluginDeclarations?.find(plugin => plugin.pluginId === identity.pluginId);
            if (declaration?.sourceSpec.kind === 'bundled') memberAccountSettingsApplication = {
              pluginId: identity.pluginId, localAgentId: identity.localId,
              pluginVersion: declaration.manifest.version, cliVersion: packageJson.version,
              account: PluginAccountSettingsValuesV1Schema.parse({ v: 1, values: pluginSettings.account }).values,
            };
            else logger.warn('[PLUGIN RUNTIME] Optional member Account settings require the matching bundled Agent; application skipped');
          }
        }
        const effectiveStateMode = allowNativeState && params.probePurpose !== 'probe' ? policy.stateMode : 'isolated';
        const privateStatePaths = stateSharingDescriptor.state.entries.map(entry => entry.path);
        const isolatedImportRoots: ConnectedServiceSessionFileImportRoot[] | null =
          durableNativeHome && effectiveStateMode !== 'shared' ? [] : null;
        if (isolatedImportRoots) {
          const resumeIds = new Set(params.vendorResumeId ? [params.vendorResumeId] : []);
          const borrowedEntries = await Promise.all(stateSharingDescriptor.state.entries.map(async entry => {
            try { return (await lstat(join(nativeRoot, entry.path))).isSymbolicLink(); }
            catch (error) { if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false; throw error; }
          }));
          const hasBorrowedState = borrowedEntries.some(Boolean);
          if (hasBorrowedState) {
            let complete = true;
            const records = await readRetainedExecutionRunRecords(() => { complete = false; });
            // Unknown retained custody cannot authorize detaching its source.
            if (!complete) throw new Error('retained_conversation_inventory_unavailable');
            const retained = records.find(record => record.state.runId === params.materializationKey);
            // The home transition owns preservation for every caller, including
            // an ordinary Session with no Run at its materialization key.
            const owner = params.requesterWorkAttributionV1 ?? retained?.requesterWorkAttributionV1;
            const sessionId = params.purposeBindingSessionId ?? retained?.state.sessionId;
            for (const record of records) {
              if (record.state.retentionPolicy !== 'resumable' || record.state.backendId !== params.agentId
                || record.state.resumeHandle?.kind !== 'provider_session.v1') continue;
              const candidateOwner = record.requesterWorkAttributionV1;
              const sameAccount = Boolean(owner && candidateOwner
                && owner.serverId === candidateOwner.serverId && owner.accountId === candidateOwner.accountId);
              const sameSession = Boolean(sessionId && record.state.sessionId === sessionId);
              if (owner && ((!sameSession && !sameAccount) || (candidateOwner && !sameAccount))) continue;
              const bindings = record.state.launch?.connectedServicesSelection;
              if (bindings) {
                const retainedSnapshot = resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
                  agentId: params.agentId, bindings, contributions: lease.registry.contributes, catalogEntry,
                });
                if (resolveConnectedServiceNativeHomeTarget({
                  agentId: params.agentId, activeServerDir: params.activeServerDir, nativeHome,
                  snapshot: retainedSnapshot, expectedAccountsByPurposeKey,
                }) !== nativeRoot) continue;
              } else if (!sameSession) continue;
              // Without this home's requester identity, do not sever a link
              // that may still be the only reachable state of a retained Run.
              if (!owner && !sameSession) throw new Error('retained_conversation_owner_unavailable');
              resumeIds.add(record.state.resumeHandle.providerSessionId);
            }
          }
          const selectedFilesByRoot = new Map<string, { includePaths: Set<string>; sqliteSnapshotPaths: Set<string> }>();
          for (const sourceRoot of sourceRoots) {
            // An already-private durable home owns these files in place. Only
            // detaching borrowed state needs rediscovery within that same home.
            if (!hasBorrowedState && resolve(sourceRoot) === resolve(nativeRoot)) continue;
            const accountHome = homesRootIsOwned && await isCanonicalConnectedServiceMaterializedRoot({
              baseDir: homesRoot, rootDir: sourceRoot,
            });
            if (accountHome) {
              // Preserve this home's retained conversations before detaching a
              // borrowed store. An exact sealed identity never grants a whole-store import.
              for (const vendorResumeId of resumeIds) {
                const resumed = await verifyResumeReachableThroughCatalog(params.agentId, {
                  targetMaterializedRoot: sourceRoot,
                  vendorResumeId,
                  ...(vendorResumeId === params.vendorResumeId
                    ? { candidatePersistedSessionFile: params.candidatePersistedSessionFile } : {}),
                  ...(params.runtimeDescriptorV1 ? { runtimeDescriptorV1: params.runtimeDescriptorV1 } : {}),
                });
                if (!resumed?.ok || resumed.proof === 'native_session') continue;
                for (const resolvedPath of new Set([resumed.resolvedPath, ...(resumed.requiredPaths ?? [])])) {
                  for (const entry of stateSharingDescriptor.state.entries) {
                    const declaredRoot = await realpath(join(sourceRoot, entry.path)).catch(() => null);
                    if (!declaredRoot) continue;
                    const resumedPath = relative(declaredRoot, resolvedPath);
                    if (!resumedPath || resumedPath.startsWith('..') || isAbsolute(resumedPath)) continue;
                    const normalizedPath = resumedPath.split(sep).join('/');
                    const rootKey = JSON.stringify([declaredRoot, entry.path]);
                    let selection = selectedFilesByRoot.get(rootKey);
                    if (!selection) {
                      selection = { includePaths: new Set(), sqliteSnapshotPaths: new Set() };
                      selectedFilesByRoot.set(rootKey, selection);
                      isolatedImportRoots.push({
                        sourceRoot: declaredRoot, destinationRoot: join(nativeRoot, entry.path), ...selection,
                        ...(mergeSharedStateFile ? { mergeSharedStateFile: file => mergeSharedStateFile({
                          ...file, entryPath: `${entry.path}/${file.entryPath}`,
                        }) } : {}),
                      });
                    }
                    selection.includePaths.add(normalizedPath);
                    if (resumed.sqliteSnapshotPaths?.includes(resolvedPath)) selection.sqliteSnapshotPaths.add(normalizedPath);
                    break;
                  }
                }
              }
            } else {
              // A legacy Run home belongs to this session, so retain its declared private state.
              isolatedImportRoots.push({ sourceRoot, destinationRoot: nativeRoot, includePaths: privateStatePaths,
                mergeSharedStateFile });
            }
          }
        }
        // Catalog reachability is read preparation, not an artifact write.
        // Cancellation cleanup must not wait for a plugin/catalog lookup.
        return () => withPreparedConnectedServiceSessionImports(isolatedImportRoots, async preparedImportRoots => {
          signalController.signal.throwIfAborted();
          await observeConnectedServiceMaterializationPhase(params, 'native_home_prepare',
            () => ensurePrivateConnectedServiceMaterializedRoot(nativeRoot));
          signalController.signal.throwIfAborted();
          const stateSharing = await observeConnectedServiceMaterializationPhase(params, 'native_home_state', () => applyConnectedServiceStateSharingDescriptor({
            signal: signalController.signal,
            descriptor: stateSharingDescriptor,
            nativeSourceContext: {
              // Foreign requester materialization has no authority over the
              // custodian's native home. Only its already-owned target is reachable.
              sourceRoot: nativeSourceRoot,
              sourceEnv: sourceEnvironment,
            },
            target: {
              targetMaterializedRoot: nativeRoot,
              targetMaterializedEnv: env,
            },
            previousMaterializedRoot: durableNativeHome ? nativeRoot : params.previousMaterializedRoot ?? null,
            existingManifest,
            configInputFileIds,
            configMode: allowNativeState ? policy.configMode : 'isolated',
            requestedStateMode: params.probePurpose === 'probe' || !allowNativeState ? 'isolated' : policy.stateMode,
            effectiveStateMode,
            sessionImportRoots: durableNativeHome && effectiveStateMode === 'shared'
              ? [...sourceRoots].map(sourceRoot => ({
                  sourceRoot, destinationRoot: nativeSourceRoot, includePaths: privateStatePaths,
                })) : undefined,
            mergeSharedStateFile,
            cwd: params.sessionDirectory ?? process.cwd(),
            providerLabel: params.agentId,
          }));
          Object.assign(env, stateSharing.envOverrides, allowNativeState
            ? { [nativeHome.environmentKey]: nativeRoot }
            : resolveRequesterNativeHomeEnvironment(nativeRoot, nativeHome));
          if (!allowNativeState && nativeHome.requesterEnvironment) {
            const { projectFile, npmInstallFolder } = nativeHome.requesterEnvironment;
            const projectPath = projectFile && params.sessionDirectory
              ? await findRequesterProjectFile(params.sessionDirectory, projectFile.names) : null;
            if (projectFile && projectPath) env[projectFile.environmentKey] = projectPath;
            if (npmInstallFolder) await shareNpmDownloads(nativeRoot, npmInstallFolder);
          }
          diagnostics.push(...stateSharing.diagnostics);
          if (identity && currentRuntime && stateSharing.linkedStateEntries.length > 0) {
            const nativeHomeRoot = await realpath(nativeRoot);
            materializedStateObservationBinding = {
              agentId: params.agentId,
              pluginId: identity.pluginId,
              sourceCustody: currentRuntime.sourceCustody,
              nativeHomeRoot,
              entries: stateSharing.linkedStateEntries.map(entry => ({
                ...entry, materializedEntryPath: join(nativeHomeRoot, entry.entryPath),
              })),
            };
          }

          if (preparedImportRoots) {
            signalController.signal.throwIfAborted();
            await observeConnectedServiceMaterializationPhase(params, 'native_home_import', () => importConnectedServiceSessionFiles({
              roots: preparedImportRoots,
            }));
          } else if (params.previousMaterializedRoot && durableNativeHome && params.probePurpose !== 'probe') {
            signalController.signal.throwIfAborted();
            await observeConnectedServiceMaterializationPhase(params, 'native_home_import', async () => {
              for (const entry of stateSharingDescriptor.state.entries) {
                // Real directories are private copies even in shared mode: the
                // predecessor, rather than the native source, holds later writes.
                // Actual shared links remain owned by their native source.
                if (stateSharing.manifest.stateEntries.includes(entry.path) && !entry.requiresRealDirectory) continue;
                const source = join(params.previousMaterializedRoot!, entry.path);
                const sourceStat = await lstat(source).catch((error: unknown) => {
                  if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
                  throw error;
                });
                // Carry this Run's private state through credential replacement.
                // Shared native-account links remain owned by their original home.
                if (sourceStat && !sourceStat.isSymbolicLink()) {
                  await copyConnectedServiceHomeEntry(source, join(nativeRoot, entry.path), { localStateOnly: true });
                }
              }
            });
          }
          signalController.signal.throwIfAborted();
          if (applyAccountSettings) {
            await observeConnectedServiceMaterializationPhase(params, 'native_home_account_settings', () =>
              applyAccountSettings([{ id: 'materialized', directory: nativeRoot }], accountSettingsContext));
          }
          signalController.signal.throwIfAborted();
          await observeConnectedServiceMaterializationPhase(params, 'native_home_manifest',
            () => writeConnectedServiceStateSharingManifest(nativeRoot, stateSharing.manifest, undefined, existingManifest));
          lastPreparedStateSharingManifest = stateSharing.manifest;
          return stateSharing.sourceConfigFiles;
        });
      };
      let lastPreparedStateSharingManifest: Awaited<ReturnType<typeof readConnectedServiceStateSharingManifest>> | undefined;

      const materializeNativeHome = async () => {
        const nativePurposes = (projectionOnly ? [] : snapshot?.fileMaterializationPurposes ?? [])
          .filter(scope => snapshot?.bindings.some(binding =>
            qualifiedPurposeKey(binding.purpose) === qualifiedPurposeKey(scope.purpose)));
        if (nativePurposes.length === 0 && !nativeHomeSelection.prepareWithoutFiles && !params.nativeHomeOnly && !params.agentLaunchTarget && !params.legacyV021 && !projectionOnly
          && !requesterOwnedHome) {
          await dropUnselectedAccounts();
          return;
        }
        const existingHome = await lstat(nativeRoot).catch((error: unknown) => {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
          throw error;
        });
        const emptyManifest: Awaited<ReturnType<typeof readConnectedServiceStateSharingManifest>> = Object.freeze({
          v: 1,
          requestedStateMode: 'isolated',
          effectiveStateMode: 'isolated',
          lastSyncAtMs: 0,
          configEntries: [],
          stateEntries: [],
          sessionFileMappings: [],
          diagnostics: [],
        });
        const [previousManifest, previousCredentials] = existingHome
          ? await Promise.all([
              readConnectedServiceStateSharingManifest(nativeRoot),
              readConnectedServiceNativeHomeCredentialFiles({
                targetRoot: nativeRoot,
                declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries,
              }),
            ])
          : [emptyManifest, Object.freeze({}) as Readonly<Record<string, Uint8Array>>];
        const restoreCredentials = async () => {
          if (durableNativeHome && !existingHome) {
            await createBestEffortCleanupDirectory(nativeRoot, undefined, { failureMode: 'reject' })();
            return;
          }
          const preparedFiles = await readConnectedServiceNativeHomeCredentialFiles({
            targetRoot: nativeRoot,
            declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries,
          });
          await settleAllOrThrowFirst(
            Object.keys(preparedFiles)
              .filter(fileId => !Object.hasOwn(previousCredentials, fileId))
              .map(fileId => rm(join(nativeRoot, fileId))),
          );
          await materializeConnectedServiceNativeHomeCredentials({
            targetRoot: nativeRoot,
            declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries,
            files: previousCredentials,
          });
        };
        const previousEnvironment = { ...env };
        const previousDiagnosticsLength = diagnostics.length;
        const previousObservationBinding = materializedStateObservationBinding;
        try {
          lastPreparedStateSharingManifest = undefined;
          const fileIds = stateSharingDescriptor.authIsolation.secretEntries;
          const applyNativeHome = await prepareNativeHome(previousManifest,
            nativePurposes.length > 0 ? fileIds : undefined);
          const sourceConfigFiles = await writeArtifacts(applyNativeHome);
          const preparedCredentialFiles: Readonly<Record<string, Uint8Array>> = nativePurposes.length > 0
            ? await readConnectedServiceNativeHomeCredentialFiles({
                targetRoot: nativeRoot, declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries,
              })
            : Object.freeze({});
          const nativeHomeFiles: Record<string, Uint8Array> = Object.create(null);
          const isolatedLaunchFiles: Record<string, Uint8Array> = Object.create(null);
          let nativeModelContextWindows: Record<string, number> | undefined;
          const teamCredentialDeliveries: TeamCredentialNativeHomeDelivery[] = [];
          const preparedScopes = nativePurposes.map(scope => {
            if (!connectedAccountsOwner) throw new Error('Connected Account launch authority is unavailable');
            const expectedAccount = expectedAccountsByPurposeKey.get(qualifiedPurposeKey(scope.purpose));
            if (!expectedAccount) {
              const error = new Error('Connected Account native-home binding is unavailable');
              logger.infoFile('[CONNECTED ACCOUNT] Native-home binding rejected', {
                phase: 'expected_account', agentId: params.agentId,
                purposeKey: qualifiedPurposeKey(scope.purpose),
                sessionId: params.purposeBindingSessionId,
                materializationKey: params.materializationKey, error,
              });
              throw error;
            }
            return { scope, expectedAccount };
          });
          const fileRequest = Object.freeze({
            kind: 'files' as const,
            fileIds: Object.freeze([...fileIds]),
          });
          const snapshotFiles = (files: Readonly<Record<string, Uint8Array>>) => Object.freeze(Object.fromEntries(
            Object.entries(files).map(([fileId, contents]) => [fileId, Buffer.from(contents)]),
          ));
          const materializations = await settleAllOrThrowFirst(preparedScopes.map(({ scope, expectedAccount }) =>
            observeConnectedServiceMaterializationPhase({
              agentId: params.agentId, materializationKey: params.materializationKey,
              service: expectedAccount.service,
            }, 'native_home_credentials', async () => materializeAccount({
              purpose: scope.purpose,
              serviceRefs: scope.serviceRefs,
              ...(params.exactPurposeBindingSubjectId
                ? { exactPurposeBindingSubjectId: params.exactPurposeBindingSubjectId }
                : {}),
              ...(params.purposeBindingSessionId
                ? { sessionId: params.purposeBindingSessionId }
                : {}),
              expectedAccount,
              existingFiles: snapshotFiles(preparedCredentialFiles),
              sourceFiles: snapshotFiles(sourceConfigFiles),
              request: fileRequest,
              signal: signalController.signal,
            })),
          ));
          signalController.signal.throwIfAborted();
          for (let i = 0; i < preparedScopes.length; i += 1) {
            const { scope } = preparedScopes[i]!;
            const materialization = materializations[i]!;
            if (materialization.kind !== 'files') {
              throw new Error(
                'Connected Account native-home credential returned the wrong materialization kind',
              );
            }
            if (!Object.entries(materialization.files).some(([fileId, contents]) =>
              stateSharingDescriptor.authIsolation.secretEntries.includes(fileId) && contents.byteLength > 0)) {
              continue;
            }
            producedPurposeKeys.add(qualifiedPurposeKey(scope.purpose));
            if (params.probePurpose === 'probe' && materialization.modelContextWindows) {
              nativeModelContextWindows = Object.assign(nativeModelContextWindows ?? Object.create(null), materialization.modelContextWindows);
            }
            for (const [fileId, contents] of Object.entries(materialization.files)) {
              if (Object.prototype.hasOwnProperty.call(nativeHomeFiles, fileId)) {
                throw new Error(
                  `Connected Account native-home credential '${fileId}' has multiple owners`,
                );
              }
              nativeHomeFiles[fileId] = contents;
              isolatedLaunchFiles[fileId] = materialization.isolatedLaunchFiles?.[fileId] ?? contents;
            }
            const origin = snapshot?.directMaterialOrigins?.find(origin =>
              qualifiedPurposeKey(origin.purpose) === qualifiedPurposeKey(scope.purpose));
            if (origin) teamCredentialDeliveries.push({
              resourceId: origin.resourceId,
              ...(origin.teamId ? { teamId: origin.teamId } : {}),
              credentialPaths: Object.keys(materialization.files).filter(fileId =>
                stateSharingDescriptor.authIsolation.secretEntries.includes(fileId)),
            });
          }
          if (snapshot && !projectionOnly) assertQualifiedConnectedAccountLaunchUsesProduced({
            snapshot, producedPurposeKeys, nativeHomeUses: 'include',
          });
          if (Object.keys(nativeHomeFiles).length === 0 && !nativeHomeSelection.prepareWithoutFiles && !params.nativeHomeOnly && !params.agentLaunchTarget
            && !params.legacyV021 && !projectionOnly && !requesterOwnedHome) {
            await restoreCredentials();
            await dropUnselectedAccounts();
            for (const key of Object.keys(env)) delete env[key];
            Object.assign(env, previousEnvironment);
            diagnostics.length = previousDiagnosticsLength;
            materializedStateObservationBinding = previousObservationBinding;
            return;
          }

          targetMaterializedRoot = nativeRoot;
          await dropUnselectedAccounts(nativeHomeFiles);
          await observeConnectedServiceMaterializationPhase(params, 'native_home_credential_write', () => writeArtifacts(async () => {
            await materializeConnectedServiceNativeHomeCredentials({
              targetRoot: nativeRoot,
              declaredSecretEntries: stateSharingDescriptor.authIsolation.secretEntries,
              files: Object.freeze(nativeHomeFiles),
              existingFiles: preparedCredentialFiles,
            });
            const manifest = lastPreparedStateSharingManifest ?? await readConnectedServiceStateSharingManifest(nativeRoot);
            // Retire untouched Team files before dropping their delivery ownership.
            await removeConnectedServiceNativeHomeCredentials({
              targetRoot: nativeRoot,
              declaredSecretEntries: (previousManifest.teamCredentialDeliveries ?? []).flatMap(delivery =>
                delivery.credentialPaths.filter(fileId => !Object.hasOwn(nativeHomeFiles, fileId))),
            });
            // Every credential admission replaces ownership, including personal
            // sign-in's empty set. Vendor refreshes keep this admission's ownership.
            await writeConnectedServiceStateSharingManifest(nativeRoot, { ...manifest, teamCredentialDeliveries }, undefined, manifest);
          }));
          if (nativeModelContextWindows && Object.keys(nativeModelContextWindows).length > 0) {
            modelContextWindows = Object.freeze(nativeModelContextWindows);
          }
          const agentNativeHome = params.agentLaunchTarget
            && resolveAgentLaunchNativeHome(params.agentLaunchTarget.runtimeHome, stateSharingDescriptor);
          if (agentNativeHome) {
            // File-environment values keep their selected Agent paths when native
            // environment projection adds its separately owned home and state root.
            Object.assign(agentEnvironment, rewriteEnvRoot(env, nativeRoot, agentNativeHome.directory),
              launchEnvironment.agentLaunchMaterials?.environment, agentNativeHome.environment);
            agentSelectedMaterials.push(...Object.entries(isolatedLaunchFiles).map(([fileId, contents]) => Object.freeze({
              relativePath: `${AGENT_LAUNCH_NATIVE_HOME_RELATIVE_PATH}/${fileId}`, contentBase64: Buffer.from(contents).toString('base64'),
            })));
          }
        } catch (error) {
          try { await restoreCredentials(); } catch (cleanupError) {
            throw new AggregateError([error, cleanupError], 'Connected Account native-home materialization and cleanup failed');
          }
          throw error;
        }
      };
      if (durableNativeHome) {
        const entered = startConnectedServiceMaterializationPhase(params, 'native_home_queue');
        await runSerializedMaterialization(nativeRoot, async () => {
          entered('completed');
          // Open a fresh snapshot reuse scope strictly AFTER acquiring native_home_queue
          // so rotation while waiting is always observed.
          return await runWithConnectedAccountMaterializationSnapshotReuse(() => materializeNativeHome());
        }, signalController.signal);
      } else await materializeNativeHome();
    }

    if (params.legacyV021) {
      const legacyProjection = await materializeExactV021AgentLaunchProjection({
        agentId: params.agentId,
        rootDir: params.rootDir,
        recordsByServiceId: params.recordsByServiceId,
        signal: signalController.signal,
      });
      if (!legacyProjection) {
        throw new Error('Exact v0.2.1 Connected Service launch projection is unavailable');
      }
      Object.assign(env, legacyProjection.env);
      for (const value of legacyProjection.secretValues) secretValues.add(value);
    }

    const sourceCustody = identity ? lease.registry.readPluginSourceCustody?.(identity.pluginId) : null;
    const bindingIsCurrent = identity && currentRuntime && sourceCustody
      && lease.registry.isPluginOccurrenceCurrent?.(identity.pluginId, currentRuntime.occurrenceId) === true
      && pluginSourceCustodyV1Equal(currentRuntime.sourceCustody, sourceCustody);
    return {
      env,
      ...(modelContextWindows ? { modelContextWindows } : {}),
      producedConnectedAccountPurposes: [...new Set((snapshot?.bindings ?? [])
        .filter(binding => identity
          && resolveAgentContributionQualifiedId(binding.purpose.consumer) === resolveAgentContributionQualifiedId(identity)
          && producedPurposeKeys.has(qualifiedPurposeKey(binding.purpose)))
        .map(binding => binding.purpose.purpose))],
      ...(params.agentLaunchTarget ? { agentLaunchMaterials: Object.freeze({
        runtimeHome: params.agentLaunchTarget.runtimeHome,
        ...(params.agentLaunchTarget.memberIdentity ? { memberIdentity: params.agentLaunchTarget.memberIdentity } : {}),
        environment: Object.freeze(Object.fromEntries(Object.entries(agentEnvironment)
          .filter(([key]) => !key.startsWith('HAPPIER_')
            || snapshot?.environmentUses?.some(use => use.environmentKey === key)))),
        selectedMaterials: Object.freeze(agentSelectedMaterials),
        ...(memberAccountSettingsApplication ? { accountSettingsApplication: memberAccountSettingsApplication } : {}),
      }) } : {}),
      ...(sessionAccountsByPurposeKey.size > 0
        ? { sessionConnectedAccounts: Object.freeze([...sessionAccountsByPurposeKey.values()]) }
        : {}),
      ...(launchEnvironment.unsetEnvKeys.length > 0 ? { unsetEnvKeys: launchEnvironment.unsetEnvKeys } : {}),
      targetMaterializedRoot,
      requestAuthMaterializedRoot:
        params.requestAuthRequired ? params.rootDir : null,
      ...(bindingIsCurrent && materializedStateObservationBinding ? { materializedStateObservationBinding } : {}),
      cleanupOnFailure: cleanup,
      cleanupOnExit: cleanup,
      diagnostics,
      ...(secretValues.size > 0 ? { secretValues: Object.freeze([...secretValues]) } : {}),
    };
    });
  } catch (error) {
    await cleanup();
    throw error;
  } finally {
    await lease.release();
  }
}

export async function materializeConnectedServicesForSpawn(params: Readonly<{
  /** A Provider-only launch still needs the Agent's declared private native home. */
  nativeHomeOnly?: boolean;
  agentLaunchTarget?: AgentLaunchMaterializationTarget;
  signal?: AbortSignal;
  retainCleanup?: (cleanup: () => Promise<void>) => Promise<() => void>;
  agentId: CatalogAgentId;
  materializationKey: string;
  /** This home belongs to the Session in `materializationKey`: kept at exit, removed when that Session is deleted. */
  retainedForSession?: boolean;
  /** Existing admitted requester identity for shared native-home preservation. */
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  probePurpose?: 'probe';
  runtimeDescriptorV1?: RuntimeDescriptorV1;
  vendorResumeId?: string | null;
  candidatePersistedSessionFile?: string | null;
  activeServerDir: string;
  baseDir: string;
  sessionDirectory?: string | null;
  recordsByServiceId: ReadonlyMap<ConnectedServiceId, ConnectedServiceCredentialRecordV1>;
  selectionsByServiceId?: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection>;
  connectedAccountMaterializationAuthority?: ConnectedServicesMaterializationAuthority;
  qualifiedPurposeBindingSnapshot?: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  exactPurposeBindingSubjectId?: string;
  purposeBindingSessionId?: string;
  accountSettings?: AccountSettings | Readonly<Record<string, unknown>> | null;
  processEnv?: ProcessEnvInput;
  allowNativeAccountState?: boolean;
  accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
  connectedAccountsOwner?: Parameters<typeof materializeQualifiedConnectedAccountLaunchUses>[0]['connectedAccountsOwner'];
  isAccountRuntimeCurrent?: () => Promise<boolean>;
  /**
   * Rematerializing a running Session: registers each materialization's secret values with that
   * Session's runner before they are written (register-then-write). A rejection aborts the write.
   */
  registerSecretValues?: (values: readonly string[]) => Promise<void>;
}>): Promise<ConnectedServicesMaterialization | null> {
  const rootDir = resolveConnectedServiceMaterializedRootDir({
    baseDir: params.baseDir,
    agentId: params.agentId,
    materializationKey: params.materializationKey,
  });
  const entered = startConnectedServiceMaterializationPhase(params, 'run_root_queue');
  const materialized = await runSerializedMaterialization(rootDir, async () => {
    entered('completed');
    return await observeConnectedServiceMaterializationPhase(params, 'run_materialization',
      () => materializeConnectedServicesForSpawnUnlocked(params, rootDir));
  }, params.signal);
  // A preference changed while this home was being prepared missed it: the change reached only the
  // homes that existed then. Reconcile this home alone, after every root/home/file lock has been
  // released. The Account controller admits only its own server scope and home store.
  if (materialized?.targetMaterializedRoot && params.probePurpose !== 'probe') {
    await notifyProviderAccountSettingsMaterialization({ activeServerDir: params.activeServerDir,
      materializationBaseDir: params.baseDir, agentId: params.agentId, homeDirectory: materialized.targetMaterializedRoot });
  }
  return materialized;
}

async function materializeConnectedServicesForSpawnUnlocked(params: Readonly<{
  nativeHomeOnly?: boolean;
  agentLaunchTarget?: AgentLaunchMaterializationTarget;
  signal?: AbortSignal;
  retainCleanup?: (cleanup: () => Promise<void>) => Promise<() => void>;
  agentId: CatalogAgentId;
  materializationKey: string;
  retainedForSession?: boolean;
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  probePurpose?: 'probe';
  runtimeDescriptorV1?: RuntimeDescriptorV1;
  vendorResumeId?: string | null;
  candidatePersistedSessionFile?: string | null;
  activeServerDir: string;
  baseDir: string;
  sessionDirectory?: string | null;
  recordsByServiceId: ReadonlyMap<ConnectedServiceId, ConnectedServiceCredentialRecordV1>;
  selectionsByServiceId?: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection>;
  connectedAccountMaterializationAuthority?: ConnectedServicesMaterializationAuthority;
  qualifiedPurposeBindingSnapshot?: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  exactPurposeBindingSubjectId?: string;
  purposeBindingSessionId?: string;
  accountSettings?: AccountSettings | Readonly<Record<string, unknown>> | null;
  processEnv?: ProcessEnvInput;
  allowNativeAccountState?: boolean;
  accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
  connectedAccountsOwner?: Parameters<typeof materializeQualifiedConnectedAccountLaunchUses>[0]['connectedAccountsOwner'];
  isAccountRuntimeCurrent?: () => Promise<boolean>;
}>, rootDir: string): Promise<ConnectedServicesMaterialization | null> {
  // Qualified Agent ids contain '/'; staging has one owned root per attempt.
  const attemptRoot = join(params.baseDir, '.attempts', randomUUID());
  const attemptId = attemptRoot;
  // Only the first start builds the home elsewhere and moves it into place. After that it is the
  // only copy of what the Agent wrote, perhaps still open in a process that outlived its Session.
  let preparedRoot = attemptRoot;
  activeMaterializationAttemptByRootDir.set(rootDir, attemptId);
  const cleanupAttemptRoot = createBestEffortCleanupDirectory(attemptRoot, undefined,
    params.retainCleanup ? { failureMode: 'reject' } : undefined);
  let artifactWrite: Promise<unknown> | undefined;
  let disposed = false;
  let promoted = false;
  const assertOpen = () => {
    params.signal?.throwIfAborted();
    if (disposed) throw new Error('Connected Account materialization cleanup has closed');
  };
  const writeArtifacts: MaterializationArtifactWrite = async write => {
    assertOpen();
    if (params.isAccountRuntimeCurrent && !await observeConnectedServiceMaterializationPhase(
      params, 'artifact_currentness_before', () => params.isAccountRuntimeCurrent!(),
    )) {
      throw new Error('requester_account_context_unavailable');
    }
    const pending = write();
    artifactWrite = pending;
    try {
      const result = await pending;
      assertOpen();
      if (params.isAccountRuntimeCurrent && !await observeConnectedServiceMaterializationPhase(
        params, 'artifact_currentness_after', () => params.isAccountRuntimeCurrent!(),
      )) {
        throw new Error('requester_account_context_unavailable');
      }
      return result;
    } finally {
      if (artifactWrite === pending) artifactWrite = undefined;
    }
  };
  const removeRoot = createBestEffortCleanupDirectory(rootDir, undefined, { failureMode: 'reject' });
  // Resumable native state remains under the existing home reclamation owner, and a start that
  // failed never removes a home it found: that is the only copy of the earlier starts' work.
  const settleRoot = async (failed: boolean): Promise<void> => {
    if (!await isCanonicalConnectedServiceMaterializedRoot({ baseDir: params.baseDir, rootDir })) return;
    await settleStoppedConnectedServiceMaterializedHome({ agentId: params.agentId, materializationKey: params.materializationKey,
      homeRoot: rootDir, identityRoot: join(params.baseDir, normalizeMaterializationKeyForPath(params.materializationKey)), containmentRoot: resolveMaterializedStoreRoot(params.baseDir),
      probe: params.probePurpose === 'probe', retainedForSession: params.retainedForSession || (failed && preparedRoot === rootDir),
      remove: removeRoot });
  };
  if (params.retainCleanup) {
    await params.retainCleanup(async () => {
      disposed = true;
      const failures: unknown[] = [];
      // Only a known host filesystem write is awaited. Credential transport may never settle.
      try { await artifactWrite; } catch (error) { failures.push(error); }
      try { await cleanupAttemptRoot(); } catch (error) { failures.push(error); }
      if (promoted) {
        try { await settleRoot(true); } catch (error) { failures.push(error); }
      }
      forgetActiveAttemptIfCurrent(rootDir, attemptId);
      if (failures.length > 0) throw new AggregateError(failures, 'Connected Account materialization artifact cleanup failed');
    });
  }
  assertOpen();
  // Attempt roots are pre-promotion staging: removal here is observed
  // best-effort and any residue is bounded by the attempt orphan sweep. The
  // promoted-root cleanup below is the custody surface that publishes an
  // awaited receipt.
  const dropAttemptRoot = (): void => {
    void cleanupAttemptRoot().catch(() => undefined);
  };

  const qualifiedAuthority =
    params.connectedAccountMaterializationAuthority?.kind === 'qualified'
      ? params.connectedAccountMaterializationAuthority
      : null;
  const legacyV021Authority =
    params.connectedAccountMaterializationAuthority?.kind === 'legacy_unfenced_one_shot';
  const nativeHomeOnly = params.nativeHomeOnly === true || (params.connectedAccountMaterializationAuthority === undefined
    && params.allowNativeAccountState === false && params.recordsByServiceId.size === 0
    && !params.qualifiedPurposeBindingSnapshot);
  const qualifiedPurposeBindingSnapshot =
    params.qualifiedPurposeBindingSnapshot ?? null;
  const exactPurposeBindingSubjectId =
    params.exactPurposeBindingSubjectId ?? null;
  const purposeBindingSessionId = params.purposeBindingSessionId ?? null;
  if (
    qualifiedAuthority
    && qualifiedPurposeBindingSnapshot
    && !exactPurposeBindingSubjectId
    && !purposeBindingSessionId
  ) {
    dropAttemptRoot();
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
    throw new Error('Connected Account exact launch authority is unavailable');
  }
  const materializer =
    qualifiedAuthority
    && qualifiedPurposeBindingSnapshot
    && (exactPurposeBindingSubjectId || purposeBindingSessionId)
    ? async () => await materializeQualifiedConnectedAccountLaunchForSpawn({
        ...params,
        rootDir: preparedRoot,
        writeArtifacts,
        waitForArtifactWrite: async () => { await artifactWrite; },
        previousMaterializedRoot: rootDir,
        snapshot: qualifiedPurposeBindingSnapshot,
        recordsByServiceId: params.recordsByServiceId,
        ...(exactPurposeBindingSubjectId
          ? { exactPurposeBindingSubjectId }
          : {}),
        ...(purposeBindingSessionId
          ? { purposeBindingSessionId }
          : {}),
        requestAuthRequired:
          qualifiedAuthority.requestAuthPurposeBindings.length > 0,
      })
    : legacyV021Authority
      ? async () => await materializeQualifiedConnectedAccountLaunchForSpawn({
          ...params,
          rootDir: preparedRoot,
          writeArtifacts,
          waitForArtifactWrite: async () => { await artifactWrite; },
          previousMaterializedRoot: rootDir,
          snapshot: qualifiedPurposeBindingSnapshot,
          recordsByServiceId: params.recordsByServiceId,
          requestAuthRequired: false,
          legacyV021: true,
        })
      : nativeHomeOnly
        ? async () => await materializeQualifiedConnectedAccountLaunchForSpawn({ ...params,
            rootDir: preparedRoot, writeArtifacts, waitForArtifactWrite: async () => { await artifactWrite; },
            previousMaterializedRoot: rootDir, nativeHomeOnly: true, requestAuthRequired: false })
        : null;
  if (!materializer) {
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
    return null;
  }

  let materialized: ConnectedServicesMaterialization | null;
  try {
    if (!await isCanonicalConnectedServiceMaterializedRoot({ baseDir: params.baseDir, rootDir, allowMissing: true })
      || !await isCanonicalConnectedServiceMaterializedRoot({ baseDir: params.baseDir, rootDir: attemptRoot, allowMissing: true })) {
      throw new Error('connected_service_materialization_root_unsafe');
    }
    if (await isCanonicalConnectedServiceMaterializedRoot({ baseDir: params.baseDir, rootDir })) preparedRoot = rootDir;
    await observeConnectedServiceMaterializationPhase(params, 'materialization_root_prepare',
      () => writeArtifacts(() => ensurePrivateConnectedServiceMaterializedRoot(preparedRoot)));
    materialized = await materializer();
  } catch (error) {
    dropAttemptRoot();
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
    throw error;
  }
  if (!materialized) {
    dropAttemptRoot();
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
    return null;
  }
  const cleanupMaterialized = async (): Promise<void> => {
    await (materialized?.cleanupOnFailure ?? materialized?.cleanupOnExit)?.();
  };
  const blockingDiagnostics = (materialized.diagnostics ?? [])
    .filter((diagnostic) => diagnostic.severity === 'blocking');
  if (blockingDiagnostics.length > 0) {
    await cleanupMaterialized();
    dropAttemptRoot();
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
    throw new ConnectedServiceMaterializationBlockedError(blockingDiagnostics);
  }

  const materializedEnv = rewriteEnvRoot(materialized.env, attemptRoot, rootDir);
  const explicitTargetMaterializedRoot = typeof materialized.targetMaterializedRoot === 'string'
    && materialized.targetMaterializedRoot.trim().length > 0
    ? rewritePathRoot(materialized.targetMaterializedRoot, attemptRoot, rootDir)
    : null;
  const requestAuthMaterializedRoot =
    typeof materialized.requestAuthMaterializedRoot === 'string'
      && materialized.requestAuthMaterializedRoot.trim().length > 0
      ? rewritePathRoot(
        materialized.requestAuthMaterializedRoot,
        attemptRoot,
        rootDir,
      )
      : null;
  const serializedSelections = serializeConnectedServiceChildSelections(params.selectionsByServiceId);
  const serializedMaterializedEnvKeys = serializeConnectedServiceMaterializedEnvKeys(Object.keys(materializedEnv));
  const targetMaterializedRoot = materialized.targetMaterializedRoot === null ? null : explicitTargetMaterializedRoot
    ?? resolveConnectedServiceTargetMaterializedRoot({
      agentId: params.agentId,
      targetMaterializedEnv: materializedEnv,
    })
    ?? (materialized.cleanupOnFailure ? rootDir : null);
  // Unretained promoted roots are custody: cleanup awaits real removal and
  // surfaces failures alongside credential retirement.
  const runPromotedRootCleanup = async (
    failed: boolean,
    cleanupCredentials: (() => void | Promise<void>) | null | undefined,
  ): Promise<void> => {
    let rootRemovalError: unknown;
    const rootRemoval = settleRoot(failed).catch((error: unknown) => {
      rootRemovalError = error;
    });
    let credentialCleanupError: unknown;
    try {
      await cleanupCredentials?.();
    } catch (error) {
      credentialCleanupError = error;
    }
    await rootRemoval;
    const failures = [rootRemovalError, credentialCleanupError]
      .filter((error) => error !== undefined);
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      throw new AggregateError(
        failures,
        'Connected-service materialized-root and credential cleanup failed',
      );
    }
  };
  try {
    // Final root preparation and promotion form one dependent filesystem
    // publication. Qualify after entering the existing queue and before
    // returning its result, not separately around each permission check.
    await observeConnectedServiceMaterializationPhase(params, 'materialization_promotion', () => runSerializedMaterializationPromotion(rootDir, () => writeArtifacts(async () => {
      assertOpen();
      assertActiveAttempt({ rootDir, attemptId, cleanupRoot: dropAttemptRoot });
      await observeConnectedServiceMaterializationPhase(params, 'materialization_root_finalize', async () => {
        await ensurePrivateConnectedServiceMaterializedRoot(preparedRoot);
        if (targetMaterializedRoot && resolve(targetMaterializedRoot) !== resolve(rootDir)) {
          await ensurePrivateConnectedServiceMaterializedRoot(targetMaterializedRoot);
        }
      });
      assertOpen();
      if (!await isCanonicalConnectedServiceMaterializedRoot({ baseDir: params.baseDir, rootDir, allowMissing: true })) {
        throw new Error('connected_service_materialization_root_unsafe');
      }
      const durableNativeHome = targetMaterializedRoot
        && resolve(targetMaterializedRoot) !== resolve(rootDir);
      if (durableNativeHome) {
        // Native history belongs to the account/group, not this attempt. Keep
        // predecessor private state until native resume continuity is established.
        if (requestAuthMaterializedRoot) {
          await ensurePrivateConnectedServiceMaterializedRoot(rootDir);
          promoted = true;
        }
        await cleanupAttemptRoot();
      } else {
        if (preparedRoot === attemptRoot) {
          const moveIntoPlace = async () => {
            await mkdir(dirname(rootDir), { recursive: true });
            await rename(attemptRoot, rootDir);
          };
          await moveIntoPlace().catch(async (error: unknown) => {
            // Cleanup may remove the still-empty identity folder between these two steps.
            if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
            await moveIntoPlace();
          });
        }
        promoted = true;
      }
      assertActiveAttempt({ rootDir, attemptId, cleanupRoot: dropAttemptRoot });
    }), params.signal));
    assertActiveAttempt({ rootDir, attemptId, cleanupRoot: dropAttemptRoot });

    const cleanupOnFailure = materialized.cleanupOnFailure
      ? async () => {
          await runPromotedRootCleanup(true, materialized.cleanupOnFailure);
        }
      : materialized.cleanupOnFailure;
    const cleanupOnExit = materialized.cleanupOnExit
      ? async () => {
          await runPromotedRootCleanup(false, materialized.cleanupOnExit);
        }
      : materialized.cleanupOnExit;
    const capturedBinding = materialized.materializedStateObservationBinding;
    const promotedNativeHomeRoot = capturedBinding && targetMaterializedRoot ? await realpath(targetMaterializedRoot) : null;
    const materializedStateObservationBinding = capturedBinding && promotedNativeHomeRoot
      ? {
          ...capturedBinding,
          nativeHomeRoot: promotedNativeHomeRoot,
          entries: capturedBinding.entries.map(entry => ({
            ...entry,
            materializedEntryPath: join(promotedNativeHomeRoot, entry.entryPath),
          })),
        }
      : capturedBinding;
    if (
      !serializedSelections
      && !serializedMaterializedEnvKeys
      && !targetMaterializedRoot
      && !requestAuthMaterializedRoot
    ) {
      return {
        ...materialized,
        ...(materializedStateObservationBinding ? { materializedStateObservationBinding } : {}),
        cleanupOnFailure,
        cleanupOnExit,
        env: materializedEnv,
      };
    }

    return {
      ...materialized,
      ...(materializedStateObservationBinding ? { materializedStateObservationBinding } : {}),
      cleanupOnFailure,
      cleanupOnExit,
      targetMaterializedRoot,
      requestAuthMaterializedRoot,
      env: {
        ...materializedEnv,
        ...(targetMaterializedRoot
          ? { [HAPPIER_CONNECTED_SERVICE_TARGET_MATERIALIZED_ROOT_ENV_KEY]: targetMaterializedRoot }
          : null),
        ...(serializedSelections
          ? { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: serializedSelections }
          : null),
        ...(serializedMaterializedEnvKeys
          ? { [HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_ENV_KEY]: serializedMaterializedEnvKeys }
          : null),
      },
    };
  } catch (error) {
    if (promoted) await runPromotedRootCleanup(true, cleanupMaterialized);
    else await cleanupMaterialized();
    dropAttemptRoot();
    throw error;
  } finally {
    forgetActiveAttemptIfCurrent(rootDir, attemptId);
  }
}
