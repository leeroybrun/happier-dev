import { buildTerminalInstallationBindingCandidate } from '@/daemon/machineIdentity/pairedInstallationBinding';
import type { DeploymentAppMachineBindingV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import type { MachineAdminAccessV1 } from '@happier-dev/protocol/machines/adminAccessV1';
import { createHash, randomBytes } from 'node:crypto';
import tweetnacl from 'tweetnacl';
import type { ResolvedHomeTarget } from '@happier-dev/cli-common/homeTarget';
import { MachineEnrollmentCorrelationV1Schema, type ManagedBootstrapRegistrationV1, type MachineEnrollmentCorrelationV1, type ManagedEnrollmentMachineMetadataV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { assertOrganizationPolicyEndpointAllowed } from '@happier-dev/protocol/organizationPolicy/organizationPolicyV1';

import { decodeBase64, encodeBase64 } from '@/api/encryption';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import {
  createTerminalPairingAuthentication,
  applyTerminalAuthRequestExpiry,
  openTerminalProvisioningResponse,
} from '@/auth/terminalProvisioningResponse';
import {
  claimTerminalAuthRequest,
  createTerminalAuthRequest,
  readTerminalAuthRequestStatus,
  resolveAuthenticatedExactHomeConnectionDescriptorObservation,
  verifyTerminalAuthEnrollmentRuntime,
} from '@/auth/terminalAuthEnrollmentClient';
import { acquireTerminalAuthEnrollmentRuntime } from '@/auth/terminalAuthEnrollmentRuntime';
import { acceptSignInHome } from '@/api/client/savedHttpHomeAnswer';
import { completeFullPairing, completeRestrictedPairing, registerAndPersistRestrictedBootstrapEnrollment, verifyHostedPlainBootstrapEnrollment, verifyRestrictedBootstrapEnrollment } from '@/auth/restrictedBootstrapEnrollment';
import {
  persistTerminalEnrollmentCredential,
  registerAndPersistTerminalEnrollmentCredential,
  registerTerminalEnrollmentMachine,
} from '@/auth/persistTerminalEnrollmentCredential';
import {
  fetchServerFeaturesSnapshot,
  observeServerFeaturesSnapshot,
  type CliServerFeaturesSnapshot,
} from '@/features/serverFeaturesClient';
import { retryHomeOperation, REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS } from '@/api/client/retryHomeOperation';
import { configuration } from '@/configuration';
import { sameAccountSignIn } from '@/cloud/decodeJwtPayload';
import { readStoredCredentialCustodyForServerId } from '@/persistence';
import { resolveApprovedMachineSignInRePair } from '@/ui/auth';
import { adoptServerProfileHomeConnectionDescriptor, readExactServerProfileForHomeIdentity, setServerProfileEndpointsById, upsertServerProfileByUrl } from '@/server/serverProfiles';
import { readSavedCliHomeProfile } from '@/server/homeTarget';
import { stopDaemonForNewSignIn } from '@/daemon/stopDaemonForNewSignIn';
import { logger } from '@/ui/logger';
import { runWithServerProfileSelection } from '@/server/serverSelection';

const MAX_PROVISIONING_RESPONSE_B64_CHARS = 4096;

function enrollmentError(code: 'AUTH_ENROLL_REMOTE_CANCELLED' | 'AUTH_ENROLL_REMOTE_TIMEOUT'
  | 'AUTH_ENROLL_REMOTE_REQUEST_EXPIRED' | 'AUTH_ENROLL_REMOTE_CARRIER_UNAVAILABLE' | 'AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH'
  | 'AUTH_ENROLL_REMOTE_INVALID_RESPONSE' | 'AUTH_ENROLL_REMOTE_PAIRING_REQUIRED', message: string): Error & { code: typeof code } {
  return Object.assign(new Error(message), { code });
}

export type RemoteTerminalEnrollmentPairingRequest = Readonly<{
  publicKey: string;
  machineId?: string;
  installationId?: string;
  homeServerIdentityId: string;
  pairing: Readonly<{
    secretB64Url: string;
    createdAtMs: number;
    expiresAtMs: number;
  }>;
  supportsTokenOnly: true;
  pairingRequirement: 'v3';
}>;

export type RemoteTerminalEnrollmentResult = Readonly<{
  success: true;
  homeServerIdentityId: string;
  machineId: string;
  encryptionType: 'dataKey' | 'tokenOnly';
  pairingAuthentication: 'v3' | 'restrictedBootstrap' | 'hostedPlain';
  remoteProfileId: string;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function remainingMs(deadlineMs: number): number {
  return Math.max(1, deadlineMs - Date.now());
}

function throwIfStopped(signal: AbortSignal | undefined, deadlineMs: number): void {
  if (signal?.aborted) {
    throw enrollmentError('AUTH_ENROLL_REMOTE_CANCELLED', 'Remote Home enrollment was cancelled.');
  }
  if (Date.now() >= deadlineMs) {
    throw enrollmentError('AUTH_ENROLL_REMOTE_TIMEOUT', 'Remote Home enrollment timed out.');
  }
}

async function delayWithSignal(ms: number, signal: AbortSignal | undefined): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(finish, ms);
    const onAbort = () => finish(enrollmentError('AUTH_ENROLL_REMOTE_CANCELLED', 'Remote Home enrollment was cancelled.'));
    function finish(error?: Error): void {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    }
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

type RemoteUrlEnrollmentProfile = Readonly<{
  profileId: string;
  /** Publishes the Home's routes on an already saved profile, once the new sign-in has replaced the old one. */
  publishRoutes?: () => Promise<unknown>;
}>;

async function selectRemoteUrlEnrollmentProfile(target: ResolvedHomeTarget, homeServerIdentityId: string, snapshot: CliServerFeaturesSnapshot): Promise<RemoteUrlEnrollmentProfile> {
  const observation = resolveAuthenticatedExactHomeConnectionDescriptorObservation({ snapshot, expectedHomeServerIdentityId: homeServerIdentityId });
  if (observation.kind === 'available') {
    const publishRoutes = async (): Promise<string> => {
      const { profile, outcome } = await adoptServerProfileHomeConnectionDescriptor({
        descriptor: observation.descriptor, suggestedName: 'custom', webappUrl: target.webappUrl, observation: 'exact',
      });
      if (outcome !== 'stale') {
        await setServerProfileEndpointsById({ id: profile.id, serverUrl: profile.serverUrl,
          localServerUrl: target.applicationUrl, webappUrl: profile.webappUrl });
      }
      return profile.id;
    };
    // The entered address reports its own identity. Until enrollment succeeds, a Home already saved under that
    // identity keeps its routes, so its saved sign-in cannot be sent to an address that only claims to be it.
    const saved = await readSavedCliHomeProfile(homeServerIdentityId);
    return saved?.homeConnectionDescriptor?.homeServerIdentityId === homeServerIdentityId
      ? { profileId: saved.id, publishRoutes }
      : { profileId: await publishRoutes() };
  }
  // Without a published descriptor, authenticated identity can select an existing scope but cannot replace its routes.
  if (snapshot.status === 'ready' && snapshot.provenance === 'authenticated') {
    const retained = await readExactServerProfileForHomeIdentity(homeServerIdentityId);
    if (retained) return { profileId: retained.id };
  }
  return { profileId: (await upsertServerProfileByUrl({ name: 'custom', serverUrl: target.canonicalAuthUrl,
    localServerUrl: target.applicationUrl, webappUrl: target.webappUrl })).id };
}

/** A running daemon would send the replaced sign-in to the new routes, so it stops before they are saved. */
async function publishWithoutRunningDaemon(publishRoutes: () => Promise<unknown>, signal?: AbortSignal): Promise<void> {
  const startAgain = await stopDaemonForNewSignIn(signal);
  try {
    await publishRoutes();
  } finally {
    if (!await startAgain()) logger.warn('[AUTH] The daemon did not restart after enrollment. Run: happier daemon start');
  }
}

/**
 * SSH automation's canonical terminal enrollment owner. Ephemeral key, claim,
 * and v3 pairing secrets never leave this process. Only the short-lived v3
 * approval context is emitted, and only the final Home credential is persisted.
 */
export async function runRemoteTerminalEnrollment(params: Readonly<{
  target: ResolvedHomeTarget;
  initialAdminAccess?: MachineAdminAccessV1;
  managedEnrollment?: MachineEnrollmentCorrelationV1;
  bootstrapRegistration?: ManagedBootstrapRegistrationV1;
  machineDisplayName?: string;
  initialMachineMetadata?: ManagedEnrollmentMachineMetadataV1;
  deploymentAppBinding?: DeploymentAppMachineBindingV1;
  signal?: AbortSignal;
  timeoutMs: number;
  pollIntervalMs?: number;
  onPairingRequest(request: RemoteTerminalEnrollmentPairingRequest): Promise<void> | void;
}>): Promise<RemoteTerminalEnrollmentResult> {
  const deadlineMs = Date.now() + Math.max(1, Math.floor(params.timeoutMs));
  const pollIntervalMs = Math.max(1, Math.floor(params.pollIntervalMs ?? REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS));
  const homeRetry = { deadlineMs, pollIntervalMs, signal: params.signal };
  throwIfStopped(params.signal, deadlineMs);
  const managedEnrollment = params.managedEnrollment === undefined ? undefined
    : MachineEnrollmentCorrelationV1Schema.parse(params.managedEnrollment);
  if (managedEnrollment && params.target.homeServerIdentityId !== managedEnrollment.homeId) {
    throw enrollmentError('AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH', 'Managed enrollment does not match the selected Home.');
  }
  const { bootstrapRegistration } = params;
  const bootstrap = bootstrapRegistration ? await (async () => {
    if (!params.target.descriptor || !managedEnrollment || !('managedId' in managedEnrollment)) {
      throw enrollmentError('AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH', 'Bootstrap registration requires the admitted managed Home.');
    }
    if ('kind' in bootstrapRegistration && bootstrapRegistration.kind === 'hosted-plain') {
      return await verifyHostedPlainBootstrapEnrollment({ registration: bootstrapRegistration, enrollment: managedEnrollment });
    }
    return await verifyRestrictedBootstrapEnrollment({ registration: bootstrapRegistration, enrollment: managedEnrollment });
  })() : undefined;
  if (!params.target.descriptor) {
    assertOrganizationPolicyEndpointAllowed(configuration.organizationPolicy, 'home', params.target.canonicalAuthUrl);
  }

  const acquired = await acquireTerminalAuthEnrollmentRuntime(
    params.target.descriptor ?? params.target,
    params.target.preferredTransport,
    params.signal,
  );
  if (!acquired.ok) {
    throw Object.assign(enrollmentError('AUTH_ENROLL_REMOTE_CARRIER_UNAVAILABLE', 'Unable to acquire the selected Home enrollment carrier.'),
      { cause: acquired.error, carrierFailure: acquired.carrierFailure });
  }

  try {
    throwIfStopped(params.signal, deadlineMs);
    const initialSnapshot = acquired.publicFeaturesSnapshot ?? await fetchServerFeaturesSnapshot({
      serverUrl: acquired.runtime.runtimeOrigin,
      timeoutMs: remainingMs(deadlineMs),
      signal: params.signal,
    });
    const verified = verifyTerminalAuthEnrollmentRuntime({
      target: params.target,
      runtime: acquired.runtime,
      snapshot: initialSnapshot,
      phase: 'first_contact',
    });

    if (bootstrap?.kind === 'hosted-plain') {
      const remoteProfileId = configuration.activeServerId;
      const { token, machineId } = bootstrap.registration;
      const stored = await readStoredCredentialCustodyForServerId(remoteProfileId);
      // Home repeats an interrupted bootstrap. A guest that already saved this sign-in keeps it, with its renewal credential.
      const completion = stored && sameAccountSignIn(stored.token, token)
        ? { machineId, encryptionType: 'tokenOnly' as const }
        : await registerAndPersistTerminalEnrollmentCredential({ token, opened: { type: 'tokenOnly', authenticated: true },
          runtimeOrigin: acquired.runtime.runtimeOrigin, managedEnrollment, pairingMachineId: machineId,
          machineDisplayName: params.machineDisplayName, initialMachineMetadata: params.initialMachineMetadata,
          homeRetry, assertCurrent: () => throwIfStopped(params.signal, deadlineMs) });
      return { success: true, homeServerIdentityId: verified.homeServerIdentityId, ...completion,
        pairingAuthentication: 'hostedPlain', remoteProfileId };
    }
    if (bootstrap) {
      const remoteProfileId = configuration.activeServerId;
      const completion = await registerAndPersistRestrictedBootstrapEnrollment({ verified: bootstrap,
        runtimeOrigin: acquired.runtime.runtimeOrigin, serverId: remoteProfileId,
        machineDisplayName: params.machineDisplayName, initialMachineMetadata: params.initialMachineMetadata,
        timeoutMs: () => {
          throwIfStopped(params.signal, deadlineMs);
          return remainingMs(deadlineMs);
        }, signal: params.signal });
      return { success: true, homeServerIdentityId: verified.homeServerIdentityId, ...completion,
        pairingAuthentication: bootstrap.kind === 'restricted-plain' ? 'hostedPlain' : 'restrictedBootstrap', remoteProfileId };
    }

    const secretKey = new Uint8Array(randomBytes(32));
    const keypair = tweetnacl.box.keyPair.fromSecretKey(secretKey);
    const claimSecret = new Uint8Array(randomBytes(32));
    const claimSecretB64Url = Buffer.from(claimSecret).toString('base64url');
    const claimSecretHash = createHash('sha256').update(Buffer.from(claimSecret)).digest('base64url');
    let pairing = createTerminalPairingAuthentication({
      nowMs: Date.now(),
      randomBytes: (length) => new Uint8Array(randomBytes(length)),
    });
    const publicKey = encodeBase64(keypair.publicKey);

    const managedMachineEnrollment = managedEnrollment && 'managedId' in managedEnrollment ? managedEnrollment : undefined;
    const installationBindingCandidate = await buildTerminalInstallationBindingCandidate({
      ...(managedMachineEnrollment ? { supportsRestrictedMachine: true } : {}),
      pairingSecret: pairing.secret, terminalPublicKey: keypair.publicKey, homeServerIdentityId: verified.homeServerIdentityId,
    });
    const response = await createTerminalAuthRequest({
      runtime: acquired.runtime,
      publicKey,
      supportsV2: true,
      claimSecretHash,
      installationBindingCandidate,
      headers: buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
      timeoutMs: remainingMs(deadlineMs),
      signal: params.signal,
    });
    pairing = applyTerminalAuthRequestExpiry(pairing, response);
    await params.onPairingRequest({
      publicKey,
      machineId: installationBindingCandidate.machineId,
      installationId: installationBindingCandidate.installationId,
      homeServerIdentityId: verified.homeServerIdentityId,
      pairing: {
        secretB64Url: Buffer.from(pairing.secret).toString('base64url'),
        createdAtMs: pairing.createdAtMs,
        expiresAtMs: pairing.expiresAtMs,
      },
      supportsTokenOnly: true,
      pairingRequirement: 'v3',
    });

    while (true) {
      throwIfStopped(params.signal, deadlineMs);
      const statusData = await readTerminalAuthRequestStatus({
        runtime: acquired.runtime,
        publicKey,
        headers: buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
        timeoutMs: remainingMs(deadlineMs),
        signal: params.signal,
      });
      const status = isRecord(statusData) ? statusData.status : undefined;
      if (status === 'not_found') {
        throw enrollmentError('AUTH_ENROLL_REMOTE_REQUEST_EXPIRED', 'Remote Home enrollment request expired.');
      }
      if (status !== 'authorized') {
        await delayWithSignal(Math.min(pollIntervalMs, remainingMs(deadlineMs)), params.signal);
        continue;
      }

      const claimData = await claimTerminalAuthRequest({
        runtime: acquired.runtime,
        publicKey,
        claimSecret: claimSecretB64Url,
        headers: buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
        timeoutMs: remainingMs(deadlineMs),
        signal: params.signal,
      });
      if (!isRecord(claimData) || claimData.state !== 'authorized') {
        await delayWithSignal(Math.min(pollIntervalMs, remainingMs(deadlineMs)), params.signal);
        continue;
      }
      const claimedIdentity = typeof claimData.serverIdentityId === 'string'
        ? claimData.serverIdentityId.trim()
        : '';
      if (claimedIdentity !== verified.homeServerIdentityId) {
        throw enrollmentError('AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH', 'Remote Home enrollment response identity does not match the selected Home.');
      }
      const httpHomeIdentityId = params.target.descriptor ? undefined : claimedIdentity;
      // The person signs in to the Home that just identified itself here, so its new sign-in may be sent to it.
      if (httpHomeIdentityId) acceptSignInHome(acquired.runtime.runtimeOrigin);
      const token = typeof claimData.token === 'string' ? claimData.token : '';
      const responseB64 = typeof claimData.response === 'string' ? claimData.response : '';
      if (!token || !responseB64 || responseB64.length > MAX_PROVISIONING_RESPONSE_B64_CHARS) {
        throw enrollmentError('AUTH_ENROLL_REMOTE_INVALID_RESPONSE', 'Remote Home enrollment returned an invalid provisioning response.');
      }
      const opened = openTerminalProvisioningResponse({
        payload: decodeBase64(responseB64),
        terminalSecretKey: keypair.secretKey,
        terminalPublicKey: keypair.publicKey,
        pairing,
        nowMs: Date.now(),
        supportsTokenOnly: true,
        ...(managedMachineEnrollment ? { supportsRestrictedMachine: true } : {}),
      });
      // What this answer signed names its Home, and its sign-in reads nothing there before the computer is registered.
      if (opened.type === 'restricted') {
        if (!managedMachineEnrollment) throw enrollmentError('AUTH_ENROLL_REMOTE_INVALID_RESPONSE', 'Remote Home enrollment returned an unrequested sign-in.');
        const remoteProfileId = configuration.activeServerId;
        const completion = await completeRestrictedPairing({ token, enrollment: managedMachineEnrollment, claimed: claimData,
          candidate: installationBindingCandidate, accountPqBindingDigest: opened.accountPqBindingDigest,
          runtimeOrigin: acquired.runtime.runtimeOrigin, serverId: remoteProfileId,
          machineDisplayName: params.machineDisplayName, initialMachineMetadata: params.initialMachineMetadata,
          timeoutMs: () => {
            throwIfStopped(params.signal, deadlineMs);
            return remainingMs(deadlineMs);
          }, signal: params.signal });
        return { success: true, homeServerIdentityId: verified.homeServerIdentityId, ...completion, pairingAuthentication: 'v3', remoteProfileId };
      }
      const authenticatedSnapshot = await retryHomeOperation(homeRetry, async () => {
        throwIfStopped(params.signal, deadlineMs);
        const authenticatedSnapshot = await observeServerFeaturesSnapshot({
          serverUrl: acquired.runtime.runtimeOrigin,
          token,
          timeoutMs: remainingMs(deadlineMs),
          signal: params.signal,
        });
        const observed = verifyTerminalAuthEnrollmentRuntime({
          target: params.target,
          runtime: acquired.runtime,
          snapshot: authenticatedSnapshot,
          phase: 'post_claim',
        });
        if (observed.homeServerIdentityId !== claimedIdentity) {
          throw enrollmentError('AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH', 'Authenticated Home identity changed during remote enrollment.');
        }
        return authenticatedSnapshot;
      });
      if (opened.type === 'failure') {
        const code = opened.code === 'AUTH_PAIRING_V3_REQUIRED' ? 'AUTH_ENROLL_REMOTE_PAIRING_REQUIRED'
          : opened.code === 'AUTH_REQUEST_EXPIRED' ? 'AUTH_ENROLL_REMOTE_REQUEST_EXPIRED' : 'AUTH_ENROLL_REMOTE_INVALID_RESPONSE';
        throw enrollmentError(code, opened.message);
      }
      return await completeFullPairing({ managedMachine: managedMachineEnrollment !== undefined, token, claimed: claimData,
        homeServerIdentityId: verified.homeServerIdentityId, accountMlDsa65PublicKey: opened.accountMlDsa65PublicKey }, async replacesRestricted => {
        throwIfStopped(params.signal, deadlineMs);
        const complete = async () => {
          throwIfStopped(params.signal, deadlineMs);
          const approvedRePair = managedEnrollment && !replacesRestricted ? null : await resolveApprovedMachineSignInRePair(token);
          if (managedEnrollment || approvedRePair) {
            return await registerAndPersistTerminalEnrollmentCredential({ token, opened,
              runtimeOrigin: acquired.runtime.runtimeOrigin, httpHomeIdentityId, managedEnrollment: approvedRePair ? undefined : managedEnrollment,
              approvedRePairInstallation: approvedRePair?.installation, initialAdminAccess: params.initialAdminAccess,
              pairingMachineId: installationBindingCandidate.machineId,
              machineDisplayName: params.machineDisplayName, initialMachineMetadata: params.initialMachineMetadata, deploymentAppBinding: params.deploymentAppBinding,
              homeRetry,
              assertCurrent: () => throwIfStopped(params.signal, deadlineMs) });
          }
          const persisted = await persistTerminalEnrollmentCredential({ token, opened,
            runtimeOrigin: acquired.runtime.runtimeOrigin, httpHomeIdentityId, signal: params.signal, timeoutMs: remainingMs(deadlineMs) });
          const machineId = await registerTerminalEnrollmentMachine(persisted.credentials, acquired.runtime.runtimeOrigin,
            undefined, homeRetry, { initialAdminAccess: params.initialAdminAccess });
          throwIfStopped(params.signal, deadlineMs);
          return { machineId, encryptionType: persisted.encryptionType };
        };
        const selected: RemoteUrlEnrollmentProfile = params.target.descriptor ? { profileId: configuration.activeServerId }
          : await selectRemoteUrlEnrollmentProfile(params.target, claimedIdentity, authenticatedSnapshot);
        const remoteProfileId = selected.profileId;
        const completion = params.target.descriptor ? await complete() : await runWithServerProfileSelection(remoteProfileId, complete);
        const { publishRoutes } = selected;
        if (publishRoutes) await runWithServerProfileSelection(remoteProfileId, () => publishWithoutRunningDaemon(publishRoutes, params.signal));
        return {
          success: true,
          homeServerIdentityId: verified.homeServerIdentityId,
          ...completion,
          pairingAuthentication: 'v3',
          remoteProfileId,
        };
      });
    }
  } finally {
    await acquired.close();
  }
}
