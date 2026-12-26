import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import type { ActionRequiredAuthority } from '@happier-dev/protocol/actions/metadata';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import axios from '@/api/client/credentialAxios';
import tweetnacl from 'tweetnacl';
import { sealTerminalProvisioningV3Response, type TerminalProvisioningV2Response } from '@happier-dev/protocol/crypto/terminalProvisioningV2';
import { normalizeServerIdentityIdCapability } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import { createHomeCredentialDestinationV1, isHomeCredentialDestinationAllowedV1 } from '@happier-dev/protocol/auth/accountDirectory';
import type { HomeConnectionDescriptorV1, HomeCredentialDestinationV1 } from '@happier-dev/protocol';
import type { ResolvedHomeTarget } from '@happier-dev/cli-common/homeTarget';
import { buildTerminalConnectLinks } from '@happier-dev/cli-common/links';
import { isPresentUserApprovalRefusal, PresentUserApprovalRequiredError } from '@happier-dev/cli-common/homeEnrollment';

import { AccountEncryptionCurrentnessUnavailableError, fetchAccountEncryptionCurrentnessFromServer } from '@/api/client/connectedServiceCredentialApi';
import { AccountRecipientKeyUnavailableResponseSchema, type AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readStoredCredentials, readStoredCredentialsForServerId, type StoredCredentials } from '@/persistence';
import { getServerProfile } from '@/server/serverProfiles';
import { acquireTerminalAuthEnrollmentRuntime } from '@/auth/terminalAuthEnrollmentRuntime';
import { readTerminalAuthHomeIdentity, readTerminalAuthRequestStatus, verifyTerminalAuthEnrollmentRuntime, type TerminalAuthEnrollmentRuntime } from '@/auth/terminalAuthEnrollmentClient';
import { readHttpStatus, readServerRefusalCode } from '@/api/client/httpStatusError';
import { retryHomeOperation, TERMINAL_AUTH_POLL_INTERVAL_MS } from '@/api/client/retryHomeOperation';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { configuration } from '@/configuration';
import { ManagedMachineControllerError } from '@/machines/managed/controllerErrors';
import { readSavedCliHomeProfile } from '@/server/homeTarget';
import {
  fetchServerFeaturesSnapshot,
  observeServerFeaturesSnapshot,
} from '@/features/serverFeaturesClient';
import { resolveTerminalProvisioningMaterial } from '@/auth/terminalProvisioningMaterial';

export class TokenOnlyTerminalApprovalUpgradeRequiredError extends Error {
  readonly code = 'TOKEN_ONLY_TERMINAL_APPROVAL_UPGRADE_REQUIRED' as const;

  constructor() {
    super(
      'Token-only CLI-to-remote pairing requires a newer terminal approval protocol. '
      + 'Upgrade both CLIs when support is available, or approve from a device with Account encryption material.',
    );
    this.name = 'TokenOnlyTerminalApprovalUpgradeRequiredError';
  }
}

export class TerminalPairingContextInvalidError extends Error {
  readonly code = 'TERMINAL_PAIRING_CONTEXT_INVALID' as const;

  constructor() {
    super(
      'The terminal pairing authentication context is malformed. '
      + 'Run `happier auth request --json` on the remote machine and approve the new request.',
    );
    this.name = 'TerminalPairingContextInvalidError';
  }
}

export class TerminalPairingContextExpiredError extends Error {
  readonly code = 'TERMINAL_PAIRING_CONTEXT_EXPIRED' as const;

  constructor() {
    super(
      'The terminal pairing authentication context has expired. '
      + 'Run `happier auth request --json` on the remote machine and approve the new request.',
    );
    this.name = 'TerminalPairingContextExpiredError';
  }
}

export class TerminalPairingContextRequiredError extends Error {
  readonly code = 'TERMINAL_PAIRING_CONTEXT_REQUIRED' as const;

  constructor() {
    super(
      'Authenticated terminal pairing requires a v3 pairing context from the remote requester. '
      + 'Upgrade the remote CLI, then run `happier auth request --json` on the remote machine and approve the new request.',
    );
    this.name = 'TerminalPairingContextRequiredError';
  }
}

export class TerminalProvisioningMaterialInvalidError extends Error {
  readonly code = 'TERMINAL_PROVISIONING_MATERIAL_INVALID' as const;

  constructor() {
    super(
      'Stored account encryption material is inconsistent; refusing to provision pairing material. '
      + 'Re-authenticate with `happier auth login` to restore consistent credentials.',
    );
    this.name = 'TerminalProvisioningMaterialInvalidError';
  }
}

export class TerminalAuthenticationEvidenceUnavailableError extends Error {
  readonly code = 'CREDENTIAL_AUTHENTICATION_EVIDENCE_UNAVAILABLE' as const;

  constructor() {
    super(
      'This signed-in credential has no current authentication evidence to authorize for unattended Team access. '
      + 'Re-authenticate with the required method, then approve the terminal request again.',
    );
    this.name = 'TerminalAuthenticationEvidenceUnavailableError';
  }
}

function readApprovalResponseBody(error: unknown): unknown {
  const response = typeof error === 'object' && error !== null && 'response' in error ? error.response : undefined;
  return typeof response === 'object' && response !== null && 'data' in response ? response.data : undefined;
}

/**
 * Unvalidated v3 pairing context as received from the remote requester's
 * `auth request --json` envelope. The approval owner below is the single
 * validator; callers forward it verbatim and must not parse or drop it.
 */
export type TerminalPairingAuthentication = Readonly<{
  secret: Uint8Array;
  createdAtMs: number;
  expiresAtMs: number;
}>;

function decodePairingSecret(raw: string): Uint8Array {
  try {
    const decoded = Buffer.from(raw, 'base64url');
    if (decoded.length === 32 && decoded.toString('base64url') === raw) {
      return new Uint8Array(decoded);
    }
  } catch {
    // fall through to the typed invalid-context error
  }
  throw new TerminalPairingContextInvalidError();
}

function parseTerminalPairingAuthentication(
  pairing: unknown,
  nowMs: number,
): TerminalPairingAuthentication {
  if (!pairing || typeof pairing !== 'object' || Array.isArray(pairing)) {
    throw new TerminalPairingContextInvalidError();
  }
  // Untrusted remote JSON boundary: narrow once here, then validate strictly.
  const pairingRecord = pairing as Record<string, unknown>;
  const expectedKeys = ['createdAtMs', 'expiresAtMs', 'secretB64Url'];
  const actualKeys = Object.keys(pairingRecord).sort();
  if (
    actualKeys.length !== expectedKeys.length
    || actualKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new TerminalPairingContextInvalidError();
  }
  const { secretB64Url, createdAtMs, expiresAtMs } = pairingRecord;
  if (typeof secretB64Url !== 'string') {
    throw new TerminalPairingContextInvalidError();
  }
  if (typeof createdAtMs !== 'number' || !Number.isSafeInteger(createdAtMs)) {
    throw new TerminalPairingContextInvalidError();
  }
  if (typeof expiresAtMs !== 'number' || !Number.isSafeInteger(expiresAtMs)) {
    throw new TerminalPairingContextInvalidError();
  }
  if (createdAtMs < 0 || expiresAtMs <= createdAtMs) {
    throw new TerminalPairingContextInvalidError();
  }
  if (nowMs > expiresAtMs) {
    throw new TerminalPairingContextExpiredError();
  }
  return {
    secret: decodePairingSecret(secretB64Url),
    createdAtMs,
    expiresAtMs,
  };
}

function decodePublicKey(value: string): Uint8Array {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error('Missing public key');
  const tryBase64 = (enc: BufferEncoding): Uint8Array | null => {
    try {
      const buf = Buffer.from(raw, enc);
      if (buf.length !== tweetnacl.box.publicKeyLength) return null;
      return new Uint8Array(buf);
    } catch {
      return null;
    }
  };
  return tryBase64('base64') ?? tryBase64('base64url') ?? (() => {
    throw new Error('Invalid public key (expected base64 or base64url encoded 32-byte key)');
  })();
}

function encodePublicKeyBase64(pk: Uint8Array): string {
  return Buffer.from(pk).toString('base64');
}

/**
 * The material kind actually sealed, always matching the canonical
 * `TerminalProvisioningV2Response` discriminant — never a caller-supplied flag.
 */
export type SealedProvisioningResponseKind = TerminalProvisioningV2Response['type'];

function terminalAnswerContext(recipientPublicKey: Uint8Array, pairing: TerminalPairingAuthentication) {
  return {
    terminalEphemeralPublicKey: recipientPublicKey,
    pairingSecret: pairing.secret,
    createdAtMs: pairing.createdAtMs,
    expiresAtMs: pairing.expiresAtMs,
    randomBytes: (length: number) => new Uint8Array(randomBytes(length)),
  } as const;
}

async function sealProvisioningMaterial(params: Readonly<{
  recipientPublicKey: Uint8Array;
  creds: StoredCredentials;
  currentness: AccountEncryptionCurrentnessResponse;
  pairing: TerminalPairingAuthentication;
  supportsTokenOnly: boolean;
}>): Promise<Readonly<{ kind: SealedProvisioningResponseKind; response: string }>> {
  const v3Context = terminalAnswerContext(params.recipientPublicKey, params.pairing);

  // The authenticated Account mode selects the material; requester support is admission only.
  let material: TerminalProvisioningV2Response;
  try {
    material = await resolveTerminalProvisioningMaterial(params.creds, params.currentness);
  } catch (error) {
    if (error instanceof PairingContentRelinkRequiredError) throw error;
    throw new TerminalProvisioningMaterialInvalidError();
  }

  if (material.type === 'tokenOnly' && !params.supportsTokenOnly) {
    throw new TokenOnlyTerminalApprovalUpgradeRequiredError();
  }

  try {
    return {
      kind: material.type,
      response: Buffer.from(sealTerminalProvisioningV3Response(v3Context, material)).toString('base64'),
    };
  } finally {
    if (material.type === 'rotatedContent' && params.creds.encryption?.type === 'legacy') {
      material.contentRoot.fill(0);
    }
  }
}

async function waitForTerminalPhoneApproval(input: Readonly<{
  runtime: TerminalAuthEnrollmentRuntime;
  publicKey: string;
  expiresAtMs: number;
  signal?: AbortSignal;
}>): Promise<void> {
  const lifetime = { deadlineMs: input.expiresAtMs, pollIntervalMs: TERMINAL_AUTH_POLL_INTERVAL_MS, signal: input.signal };
  while (true) {
    const data = await retryHomeOperation(lifetime, async () => {
      const remaining = input.expiresAtMs - Date.now();
      if (remaining <= 0) throw new TerminalPairingContextExpiredError();
      return await readTerminalAuthRequestStatus({ ...input, timeoutMs: remaining });
    });
    if (typeof data !== 'object' || data === null || !('status' in data)) {
      throw new Error('The Home returned an invalid terminal approval status.');
    }
    if (data.status === 'authorized') return;
    if (data.status === 'not_found') throw new TerminalPairingContextExpiredError();
    if (data.status !== 'pending') throw new Error('The Home returned an invalid terminal approval status.');
    await delay(Math.min(lifetime.pollIntervalMs, Math.max(0, input.expiresAtMs - Date.now())), undefined, { signal: input.signal });
  }
}

export async function approveTerminalAuthRequest(params: Readonly<{
  publicKey: string;
  pairing?: unknown;
  supportsTokenOnly?: boolean;
  target?: ResolvedHomeTarget;
  /** Finite admitted Account custody, separate from the ambient terminal sign-in. */
  accountCredentials?: StoredCredentials;
  /** Host-stamped authority when approval is called from an Action. `admitted_acquire` names the guest sign-in that an
   * already admitted acquire covers: nobody is present, and Home decides by this computer's own sign-in alone. */
  invocationAuthority?: ActionRequiredAuthority | 'admitted_acquire';
  /** Explicit operator consent to copy this credential's current qualifying evidence. */
  authorizeUnattendedTeamAccess?: boolean;
  /** The computer whose already admitted acquire this answers with nobody present: Home leaves it to a person who chose Restricted. */
  admittedManagedMachine?: Readonly<{ homeId: string; managedId: string }>;
  /** A computer somebody else manages: an encrypted Account signs it in restricted, without its key. A plain Account has no key. */
  restrictedManagedMachine?: Readonly<{ homeId: string; managedId: string }>;
  presentPhoneApproval?: (link: string) => void;
  submitApproval?: (payload: Readonly<{ publicKey: string; response: string; responseKind: SealedProvisioningResponseKind }>) => Promise<void>;
  signal?: AbortSignal;
}>): Promise<void> {
  params.signal?.throwIfAborted();
  const recipientPk = decodePublicKey(params.publicKey);
  const targetCredentials = params.target
    ? params.accountCredentials ? {
        credentials: params.accountCredentials,
        observedHomeServerIdentityId: null,
        descriptor: params.target.descriptor,
        credentialDestination: params.target.descriptor
          ? createHomeCredentialDestinationV1(params.target.descriptor) : null,
      } : await resolveCredentialsForApprovalTarget(params.target, params.signal)
    : null;
  const creds = params.target ? targetCredentials?.credentials ?? null : params.accountCredentials ?? await readStoredCredentials();
  if (!creds) {
    throw new Error('Not authenticated. Run `happier auth login` first.');
  }
  const pairing = params.pairing === undefined || params.pairing === null
    ? null
    : parseTerminalPairingAuthentication(params.pairing, Date.now());
  if (!pairing) {
    // No unbound writer exists: every current approval seals an authenticated
    // v3 response, so a requester without pairing context cannot be served.
    throw new TerminalPairingContextRequiredError();
  }
  const acquired = params.target?.descriptor
    ? await acquireTerminalAuthEnrollmentRuntime(
        params.target.descriptor,
        params.target.preferredTransport,
        params.signal,
      )
    : null;
  if (acquired && !acquired.ok) {
    throw new Error('Unable to acquire the selected Home enrollment carrier.');
  }
  const runtimeOrigin = acquired?.ok
    ? acquired.runtime.runtimeOrigin
    : params.target?.applicationUrl ?? resolveServerHttpBaseUrl();
  const runtime: TerminalAuthEnrollmentRuntime = acquired?.ok ? acquired.runtime
    : { runtimeOrigin, carrier: 'https', authenticatedCredentialDestination: null };
  const observeApprovalHome = () => observeServerFeaturesSnapshot({
    serverUrl: runtimeOrigin, token: creds.token, signal: params.signal,
    readPresentUserApprovalRefusal: true, timeoutMs: pairing.expiresAtMs - Date.now(),
  });
  try {
    if (acquired?.ok && params.target) {
      const selectedDestination = acquired.runtime.authenticatedCredentialDestination;
      if (!selectedDestination || !targetCredentials?.credentialDestination
        || !isHomeCredentialDestinationAllowedV1(targetCredentials.credentialDestination, selectedDestination)) {
        throw new Error('The selected Home carrier is not authorized by the saved Home descriptor. No approval was sent.');
      }
      const snapshot = await observeApprovalHome();
      if (snapshot.status === 'error' && snapshot.presentUserApprovalRequired) throw new PresentUserApprovalRequiredError();
      verifyTerminalAuthEnrollmentRuntime({ target: params.target, runtime: acquired.runtime, snapshot, phase: 'controller_approval' });
    }
    if (params.target?.authority === 'manual_url' && targetCredentials?.observedHomeServerIdentityId) {
      const authenticatedSnapshot = await observeApprovalHome();
      if (authenticatedSnapshot.status === 'error' && authenticatedSnapshot.presentUserApprovalRequired) throw new PresentUserApprovalRequiredError();
      const authenticatedIdentity = readTerminalAuthHomeIdentity(authenticatedSnapshot);
      if (authenticatedIdentity !== targetCredentials.observedHomeServerIdentityId) {
        throw new Error('The explicit remote Home route changed identity before approval. No approval was sent.');
      }
    }
    const currentness = await fetchAccountEncryptionCurrentnessFromServer({
      token: creds.token, serverBaseUrl: runtimeOrigin, allowCredentialRecovery: false,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    const { restrictedManagedMachine } = params;
    const restricted = restrictedManagedMachine && currentness.mode === 'e2ee' ? await (async () => {
      const accountId = readAccountIdFromToken(creds.token);
      const status = await readTerminalAuthRequestStatus({ runtime,
        publicKey: encodePublicKeyBase64(recipientPk), headers: buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
        timeoutMs: pairing.expiresAtMs - Date.now(), signal: params.signal });
      if (!accountId || !currentness.signedXWingRecipient) throw new ManagedMachineControllerError('controller_pairing_required');
      const { signRestrictedPairingAnswer } = await import('@/machines/managed/enrollmentRestrictedGrant');
      const { accountPqBindingDigest, installationBinding, installationKeySelfBindingV1 } = await signRestrictedPairingAnswer({
        homeId: restrictedManagedMachine.homeId, accountId, credentials: creds, accountBinding: currentness.signedXWingRecipient,
        candidate: status && typeof status === 'object' && 'installationBindingCandidate' in status ? status.installationBindingCandidate : undefined,
        pairingSecret: pairing.secret, terminalPublicKey: recipientPk });
      const response = Buffer.from(sealTerminalProvisioningV3Response(terminalAnswerContext(recipientPk, pairing),
        { type: 'restricted', accountPqBindingDigest })).toString('base64');
      return { kind: 'restricted' as const, response, accessClass: 'restricted' as const, installationBinding,
        admittedManagedMachine: { ...restrictedManagedMachine, installationKeySelfBindingV1 } };
    })() : null;
    const material = restricted ?? await sealProvisioningMaterial({
      recipientPublicKey: recipientPk, creds, currentness,
      pairing, supportsTokenOnly: params.supportsTokenOnly === true,
    });
    params.signal?.throwIfAborted();
    try {
      if (params.submitApproval) {
        await params.submitApproval({ publicKey: encodePublicKeyBase64(recipientPk),
          response: material.response, responseKind: material.kind });
      } else await axios.post(
        `${runtimeOrigin}/v1/auth/response`,
        {
          publicKey: encodePublicKeyBase64(recipientPk),
          response: material.response,
          responseKind: material.kind,
          ...(params.authorizeUnattendedTeamAccess === true
            ? { authorizeUnattendedTeamAccess: true }
            : {}),
          ...(params.admittedManagedMachine ? { admittedManagedMachine: params.admittedManagedMachine } : {}),
          ...(restricted ? { accessClass: restricted.accessClass, installationBinding: restricted.installationBinding,
            admittedManagedMachine: restricted.admittedManagedMachine } : {}),
        },
        {
          headers: {
            ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
            Authorization: `Bearer ${creds.token}`,
            ...(params.invocationAuthority === 'account_automation'
              ? { [AUTHORITY_CEILING_HEADER_V1]: params.invocationAuthority }
              : {}),
          },
          ...(params.signal ? { signal: params.signal } : {}),
        },
      );
    } catch (error) {
      // Parse only the named contract result. Never retain or project the
      // transport response because it can include request/response secrets.
      const responseBody = readApprovalResponseBody(error);
      if (readServerRefusalCode(responseBody) === 'credential_authentication_evidence_unavailable') {
        throw new TerminalAuthenticationEvidenceUnavailableError();
      }
      const status = readHttpStatus(error);
      if (isPresentUserApprovalRefusal(status, responseBody)) throw new PresentUserApprovalRequiredError();
      if (status === 409) {
        const recipientRefusal = AccountRecipientKeyUnavailableResponseSchema.safeParse(responseBody);
        if (recipientRefusal.success && recipientRefusal.data.reason === 'encryption_inconsistent') {
          throw new PairingContentRelinkRequiredError();
        }
      }
      throw error;
    }
  } catch (error) {
    if (!(error instanceof PresentUserApprovalRequiredError)
      && !(error instanceof AccountEncryptionCurrentnessUnavailableError && error.presentUserApprovalRequired)) throw error;
    if (!params.presentPhoneApproval) throw new PresentUserApprovalRequiredError();
    params.signal?.throwIfAborted();

    const currentProfile = params.target ? null : await readSavedCliHomeProfile(configuration.activeServerId);
    const descriptor = params.target?.descriptor ?? targetCredentials?.descriptor
      ?? (currentProfile?.homeConnectionDescriptorAuthority === 'exact' ? currentProfile.homeConnectionDescriptor : null);
    const identity = params.target?.descriptor?.homeServerIdentityId ?? targetCredentials?.observedHomeServerIdentityId
      ?? readTerminalAuthHomeIdentity(await observeServerFeaturesSnapshot({ serverUrl: runtimeOrigin, signal: params.signal }));
    if (!identity || (descriptor && descriptor.homeServerIdentityId !== identity)) throw new PresentUserApprovalRequiredError();
    const webappUrl = params.target?.webappUrl ?? configuration.webappUrl;
    const linkInput = {
      webappUrl,
      publicKeyB64Url: Buffer.from(recipientPk).toString('base64url'),
      supportsTokenOnly: params.supportsTokenOnly,
      pairing: {
        secretB64Url: Buffer.from(pairing.secret).toString('base64url'),
        createdAtMs: pairing.createdAtMs,
        expiresAtMs: pairing.expiresAtMs,
      },
    };
    let link: string;
    if (descriptor) {
      link = buildTerminalConnectLinks({ ...linkInput, homeConnectionDescriptor: descriptor }).mobileUrl;
    } else {
      link = buildTerminalConnectLinks({ ...linkInput, serverIdentityId: identity,
        serverUrl: params.target?.canonicalAuthUrl ?? configuration.publicServerUrl }).mobileUrl;
    }
    params.signal?.throwIfAborted();
    if (Date.now() >= pairing.expiresAtMs) throw new TerminalPairingContextExpiredError();
    params.presentPhoneApproval(link);
    await waitForTerminalPhoneApproval({
      runtime,
      publicKey: encodePublicKeyBase64(recipientPk),
      expiresAtMs: pairing.expiresAtMs,
      signal: params.signal,
    });
  } finally {
    if (acquired?.ok) await acquired.close();
  }
}

async function resolveCredentialsForApprovalTarget(
  target: ResolvedHomeTarget,
  signal?: AbortSignal,
): Promise<Readonly<{
  credentials: StoredCredentials;
  observedHomeServerIdentityId: string | null;
  descriptor: HomeConnectionDescriptorV1 | null;
  credentialDestination: HomeCredentialDestinationV1 | null;
}> | null> {
  signal?.throwIfAborted();
  const profileReferences = [
    target.profileId,
    target.homeServerIdentityId,
    target.applicationUrl,
    target.canonicalAuthUrl,
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  if (target.authority !== 'manual_url') {
    for (const profileReference of profileReferences) {
      try {
        const profile = await getServerProfile(profileReference);
        const observedIdentity = profile.homeConnectionDescriptor?.homeServerIdentityId ?? null;
        if (target.homeServerIdentityId && observedIdentity && observedIdentity !== target.homeServerIdentityId) {
          continue;
        }
        const credentials = await readStoredCredentialsForServerId(profile.id);
        if (credentials) return {
          credentials,
          observedHomeServerIdentityId: null,
          descriptor: profile.homeConnectionDescriptor ?? null,
          credentialDestination: profile.homeConnectionDescriptor
            ? createHomeCredentialDestinationV1(profile.homeConnectionDescriptor) : null,
        };
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('not found')) throw error;
      }
    }
  }

  // Released pair-remote URL flags may name a public route for a saved
  // loopback Home. URL coincidence cannot select that Home's bearer. Observe
  // the stable identity only to locate a candidate. The saved descriptor, never
  // that unauthenticated claim, must authorize the destination before disclosure.
  if (target.authority === 'manual_url') {
    const snapshot = await fetchServerFeaturesSnapshot({
      serverUrl: target.applicationUrl,
      ...(signal ? { signal } : {}),
    });
    const observedHomeServerIdentityId = readTerminalAuthHomeIdentity(snapshot);
    if (!observedHomeServerIdentityId) {
      throw new Error('Unable to verify the explicit remote Home route. No approval was sent.');
    }
    try {
      const profile = await getServerProfile(observedHomeServerIdentityId);
      if (!profile.homeConnectionDescriptor || !isHomeCredentialDestinationAllowedV1(
        createHomeCredentialDestinationV1(profile.homeConnectionDescriptor),
        { kind: 'https', applicationUrl: target.applicationUrl },
      )) {
        throw new Error('The explicit remote Home route is not authorized by the saved Home descriptor. No approval was sent.');
      }
      const credentials = await readStoredCredentialsForServerId(profile.id);
      if (credentials) return {
        credentials, observedHomeServerIdentityId,
        descriptor: profile.homeConnectionDescriptor,
        credentialDestination: createHomeCredentialDestinationV1(profile.homeConnectionDescriptor),
      };
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('not found')) throw error;
    }
    throw new Error('The explicit remote Home route does not match a saved Home. No approval was sent.');
  }
  return null;
}
