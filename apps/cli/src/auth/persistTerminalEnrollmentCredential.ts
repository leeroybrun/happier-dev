import { readMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import type { DeploymentAppMachineBindingV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { MachineAdminAccessFieldV1, type MachineAdminAccessV1 } from '@happier-dev/protocol/machines/adminAccessV1';
import type { MachineInstallationIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import tweetnacl from 'tweetnacl';
import type { MachineEnrollmentCorrelationV1, ManagedEnrollmentMachineMetadataV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { readMachineRolesV1 } from '@happier-dev/protocol/machines/roles/machineRolesV1';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { matchesRotatedTerminalProvisioningCurrentness } from '@happier-dev/protocol/crypto/terminalProvisioningV2';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';

import { ApiClient } from '@/api/api';
import axios from '@/api/client/credentialAxios';
import { resolveConnectedServicesServerApiTimeoutMs } from '@/api/client/connectedServicesServerApiTimeout';
import { serializeAxiosErrorForLog } from '@/api/client/serializeAxiosErrorForLog';
import { readCliAccountRecoveryContentHistory } from '@/auth/readCliAccountRecoveryContentHistory';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readAuthenticatedHomeServerIdentityId } from '@/features/authenticatedHomeServerIdentity';
import { logger } from '@/ui/logger';
import { fetchAccountEncryptionCurrentnessFromServer } from '@/api/client/accountEncryptionCurrentness';
import { configuration } from '@/configuration';
import { ensureMachineRegistered } from '@/api/machine/ensureMachineRegistered';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { initialMachineMetadata } from '@/daemon/machine/metadata';
import { writeAppliedMachineRoles } from '@/daemon/roles/machineRolesRuntime';
import {
  prepareCredentialsTokenOnlyForServerId,
  readStoredCredentialCustodyForServerId,
  saveHttpHomeIdentityId,
  writeCredentialsDataKey,
  writeCredentialsTokenOnly,
  writeRotatedTerminalCredentials,
  type StoredCredentials,
} from '@/persistence';
import type { OpenTerminalProvisioningResponseResult } from '@/auth/terminalProvisioningResponse';
import { ensureMachineIdForCredentials } from '@/ui/auth';
import { retryHomeOperation, type HomeOperationRetry } from '@/api/client/retryHomeOperation';
import { renewStoredCredentialsForServerId } from '@/auth/refreshStoredCredentials';

type TerminalEnrollmentCredentialInput = Readonly<{
  token: string;
  opened: OpenTerminalProvisioningResponseResult;
  previousAccountId?: string | null;
  runtimeOrigin?: string;
  /** Home the person signs in to without a connection descriptor; a plain http address remembers it. */
  httpHomeIdentityId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}>;

type TerminalEnrollmentCredential = Readonly<{
  credentials: StoredCredentials;
  encryptionType: 'dataKey' | 'tokenOnly';
}>;

export async function persistTerminalEnrollmentCredential(
  params: TerminalEnrollmentCredentialInput,
): Promise<TerminalEnrollmentCredential> {
  const prepared = await prepareTerminalEnrollmentCredential(params);
  return { encryptionType: prepared.encryptionType, credentials: await prepared.persist() };
}

export async function prepareTerminalEnrollmentCredential(
  params: TerminalEnrollmentCredentialInput,
): Promise<TerminalEnrollmentCredential & Readonly<{ persist: () => Promise<StoredCredentials> }>> {
  let prepared = createTerminalEnrollmentCredential(params);
  let { encryption } = prepared.credentials;
  const serverId = configuration.activeServerId;
  if (encryption?.type === 'rotatedContent') {
    // OOB authentication establishes the approver; this exact claimed Home
    // establishes which Account content root and locator the requester may keep.
    if (!params.runtimeOrigin) throw new PairingContentRelinkRequiredError();
    const currentness = await fetchAccountEncryptionCurrentnessFromServer({
      token: params.token, serverBaseUrl: params.runtimeOrigin,
      allowCredentialRecovery: false, signal: params.signal,
    });
    if (currentness.mode !== 'e2ee' || !await matchesRotatedTerminalProvisioningCurrentness(encryption, currentness)) {
      throw new PairingContentRelinkRequiredError();
    }
    const legacyContentKey = await readPairedOriginalContentKey({ ...params, runtimeOrigin: params.runtimeOrigin, encryption,
      rotatedContentKeyFingerprint: currentness.rotatedContentKeyFingerprint });
    if (legacyContentKey) {
      encryption = { ...encryption, legacyContentKey };
      prepared = { ...prepared, credentials: { ...prepared.credentials, encryption } };
    }
  }
  params.signal?.throwIfAborted();
  // Saving itself never stops for a cancel: a caller may already have moved the Machine to this sign-in at the Home.
  return { ...prepared, persist: async () => {
    if (serverId !== configuration.activeServerId) throw new Error('Terminal enrollment Home selection changed');
    if (encryption?.type === 'dataKey') {
      await writeCredentialsDataKey({ ...encryption, token: params.token });
    } else if (encryption?.type === 'rotatedContent') {
      await writeRotatedTerminalCredentials(params.token, encryption);
    } else {
      await writeCredentialsTokenOnly({ token: params.token }, { previousAccountId: params.previousAccountId });
    }
    const credentials = await readStoredCredentialCustodyForServerId(serverId);
    if (!credentials || credentials.token !== params.token) throw new Error('Stored credential changed during terminal enrollment');
    if (params.httpHomeIdentityId && params.runtimeOrigin) {
      await saveHttpHomeIdentityId({ serverId, serverUrl: params.runtimeOrigin, homeServerIdentityId: params.httpHomeIdentityId, replace: true });
    }
    return await renewStoredCredentialsForServerId(serverId, {
      ...(params.runtimeOrigin ? { serverHttpBaseUrl: params.runtimeOrigin } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.timeoutMs === undefined ? {} : { timeoutMs: params.timeoutMs }),
    }) ?? credentials;
  } };
}

/**
 * The Account's original content key from its signed history, as a recovery-key sign-in keeps it. Pairing goes on
 * without it: the current root opens everything newer, and readers of older content ask the history again.
 */
async function readPairedOriginalContentKey(input: Readonly<{
  token: string;
  runtimeOrigin: string;
  httpHomeIdentityId?: string;
  encryption: Extract<StoredCredentials['encryption'], { type: 'rotatedContent' }>;
  rotatedContentKeyFingerprint: string | null | undefined;
  signal?: AbortSignal;
  timeoutMs?: number;
}>): Promise<Uint8Array | null> {
  const { token, runtimeOrigin, encryption, signal } = input;
  // A Home that never answers must not hold up the pairing.
  const timeoutMs = Math.min(input.timeoutMs ?? Infinity, resolveConnectedServicesServerApiTimeoutMs());
  try {
    const accountId = readAccountIdFromToken(token);
    const homeId = input.httpHomeIdentityId
      ?? await readAuthenticatedHomeServerIdentityId({ serverUrl: runtimeOrigin, token, signal, timeoutMs });
    if (!accountId || !homeId) return null;
    const history = await readCliAccountRecoveryContentHistory({
      homeId, accountId, locator: encryption.recoveryLocator, contentRoot: encryption.contentRoot,
      read: async (path, body) => (await axios.post<unknown>(runtimeOrigin.replace(/\/$/u, '') + path, body, {
        headers: { Authorization: `Bearer ${token}` }, timeout: timeoutMs, ...(signal ? { signal } : {}),
      })).data,
    });
    if (!history) return null;
    if (computeAccountEncryptionMigrateKeyFingerprintV1(decodeBase64(history.accountXWingPublicKey, 'base64url'))
      === input.rotatedContentKeyFingerprint) return history.legacyContentKey;
    history.legacyContentKey.fill(0);
    return null;
  } catch (error) {
    signal?.throwIfAborted();
    logger.debug('[auth] The paired sign-in was saved without the Account\'s original content key', serializeAxiosErrorForLog(error));
    return null;
  }
}

function createTerminalEnrollmentCredential(params: TerminalEnrollmentCredentialInput): TerminalEnrollmentCredential {
  if (params.opened.type === 'rotatedContent') {
    const { contentRoot, recoveryLocator } = params.opened;
    return {
      credentials: { token: params.token, encryption: { type: 'rotatedContent', contentRoot, recoveryLocator } },
      encryptionType: 'dataKey',
    };
  }
  if (params.opened.type === 'dataKey') {
    const machineKey = params.opened.key;
    const publicKey = tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey;
    return {
      credentials: {
        token: params.token,
        encryption: { type: 'dataKey', publicKey, machineKey, contentRoot: params.opened.contentRoot },
      },
      encryptionType: 'dataKey',
    };
  }

  if (params.opened.type === 'restricted') {
    throw Object.assign(new Error('The Restricted Machine sign-in requires a verified installation binding.'), {
      code: 'restricted_machine_claim_unverified',
    });
  }

  return {
    credentials: { token: params.token, encryption: null },
    encryptionType: 'tokenOnly',
  };
}

/**
 * Registers the Machine before saving its bearer: a managed enrollment the Home must still admit, or a computer paired
 * again, whose working sign-in stays stored until the Home has moved the Machine to the new one.
 */
export async function registerAndPersistTerminalEnrollmentCredential(params: Readonly<{
  token: string;
  opened: OpenTerminalProvisioningResponseResult;
  runtimeOrigin: string;
  httpHomeIdentityId?: string;
  managedEnrollment?: MachineEnrollmentCorrelationV1;
  approvedRePairInstallation?: MachineInstallationIdentityV1;
  initialAdminAccess?: MachineAdminAccessV1;
  pairingMachineId?: string;
  machineDisplayName?: string;
  initialMachineMetadata?: ManagedEnrollmentMachineMetadataV1;
  deploymentAppBinding?: DeploymentAppMachineBindingV1;
  homeRetry: HomeOperationRetry;
  assertCurrent(): void;
}>): Promise<Readonly<{ machineId: string; encryptionType: 'dataKey' | 'tokenOnly' }>> {
  params.assertCurrent();
  // Machine registration updates lastTokenSub. Capture the predecessor's scope
  // first so a tokenless historical key can never be rebound to a new Account.
  const previousAccountId = (await readMachineRegistration()).accountId ?? null;
  params.assertCurrent();
  const prepared = await prepareTerminalEnrollmentCredential({ ...params, previousAccountId,
    ...(params.homeRetry.signal ? { signal: params.homeRetry.signal } : {}),
    timeoutMs: Math.max(1, params.homeRetry.deadlineMs - Date.now()),
  });
  const credentials = prepared.encryptionType === 'tokenOnly'
    ? await prepareCredentialsTokenOnlyForServerId(configuration.activeServerId, { token: params.token }, { previousAccountId })
    : prepared.credentials;
  params.assertCurrent();
  const machineId = await registerTerminalEnrollmentMachine(credentials, params.runtimeOrigin, params.managedEnrollment,
    params.homeRetry, { machineDisplayName: params.machineDisplayName, deploymentAppBinding: params.deploymentAppBinding,
      enrollmentMetadata: params.initialMachineMetadata, pairingMachineId: params.pairingMachineId,
      initialAdminAccess: params.initialAdminAccess, approvedRePairInstallation: params.approvedRePairInstallation });
  // Once the Home has moved a re-paired Machine its previous sign-in is over, so the new one is saved before stopping.
  const replacesWorkingSignIn = params.approvedRePairInstallation !== undefined;
  if (!replacesWorkingSignIn) params.assertCurrent();
  await prepared.persist();
  if (replacesWorkingSignIn) params.assertCurrent();
  return { machineId, encryptionType: prepared.encryptionType };
}

export async function registerTerminalEnrollmentMachine(
  credentials: StoredCredentials,
  runtimeOrigin: string,
  managedEnrollment?: MachineEnrollmentCorrelationV1,
  homeRetry?: HomeOperationRetry,
  metadata: Readonly<{
    machineDisplayName?: string;
    deploymentAppBinding?: DeploymentAppMachineBindingV1;
    enrollmentMetadata?: ManagedEnrollmentMachineMetadataV1;
    pairingMachineId?: string;
    initialAdminAccess?: MachineAdminAccessV1;
    approvedRePairInstallation?: MachineInstallationIdentityV1;
  }> = {},
): Promise<string> {
  const { machineDisplayName, deploymentAppBinding, enrollmentMetadata, pairingMachineId, initialAdminAccess,
    approvedRePairInstallation } = metadata;
  const register = async () => await runWithServerHttpBaseUrl(runtimeOrigin, async () => {
    // Managed admission retains the Machine ID offered by this installation.
    const { machineId } = await ensureMachineIdForCredentials(credentials, { initialMachineId: pairingMachineId });
    const api = await ApiClient.create(credentials);
    const registered = await ensureMachineRegistered({
      api,
      machineId,
      metadata: { ...initialMachineMetadata, ...enrollmentMetadata,
        ...(machineDisplayName === undefined ? {} : { displayName: machineDisplayName }),
        ...(deploymentAppBinding === undefined ? {} : { deploymentApp: deploymentAppBinding }),
        ...(initialAdminAccess === undefined ? {} : { [MachineAdminAccessFieldV1.field]: initialAdminAccess }),
      },
      caller: 'auth.wait',
      // Other computers send this one nothing until its key is confirmed, and its daemon starts only later.
      publishInstallationKeySelfBinding: true,
      ...(managedEnrollment ? { managedEnrollment } : {}),
      ...(approvedRePairInstallation ? { approvedRePairInstallation } : {}),
    });
    if (enrollmentMetadata?.rolesV1) {
      // Startup applies this snapshot before the Machine can read Home or activate roles.
      // Registration is create-only: an existing Machine's explicit policy wins.
      const roles = readMachineRolesV1(registered.machine.metadata);
      if (roles.status !== 'ready' || roles.source !== 'stored') throw new Error('Machine roles unavailable at enrollment');
      await writeAppliedMachineRoles(configuration.activeServerId, registered.machineId, roles.policy.active);
    }
    return registered.machineId;
  });
  return await (homeRetry ? retryHomeOperation(homeRetry, register) : register());
}
