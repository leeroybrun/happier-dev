import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import { readAuthTokenProvenance, RestrictedMachineCredentialScopeV1Schema } from '@happier-dev/protocol/auth/authToken';
import { loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { ENCRYPTED_DATA_KEY_V1_BYTES, XWING_DRAFT11_PUBLIC_KEY_BYTES } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { type RestrictedArmingDelegationContextV1, verifyHostedRestrictedRunGrantOriginV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { MACHINE_ACCESS_CLASS_READ_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { MachinePublishedRowV1Schema } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { MachinePublishedMetadataV1Schema } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { AccountPqCurrentBindingProofSchema, computeAccountPqBindingDigest } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import { MachineInstallationStoredBindingSchema, selectMachineInstallationBindingPayloadV1, verifyMachineInstallationBindingV1,
  type MachineInstallationPairingCandidateV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { sealMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { decodeCanonicalBase64UrlFixedLength } from '@happier-dev/protocol/machines/peer/mediation/strictBase64Url';
import type { ManagedHostedPlainEnrollmentRegistrationV1, ManagedRestrictedEnrollmentRegistrationV1, ManagedEnrollmentMachineMetadataV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import type { ManagedEnrollmentCorrelationV1 } from '@happier-dev/protocol/machines/managed/actionsV1';

import axios from '@/api/client/credentialAxios';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { requestOriginHeaders } from '@/api/client/requestOrigin';
import { encodeBase64, encrypt } from '@/api/encryption';
import { recordInstalledMachineKey } from '@/api/machine/installedMachineKey';
import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { decodeJwtPayload, readAccountIdFromToken, readAccountSignInIdFromToken } from '@/cloud/decodeJwtPayload';
import { configuration } from '@/configuration';
import { readOrCreateInstallationIdentity } from '@/daemon/identity/store';
import { buildInstallationProofForMachine } from '@/daemon/identity/proof';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { recordPairedInstallationBinding } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { readMachineRegistration, updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { initialMachineMetadata } from '@/daemon/machine/metadata';
import { readStoredCredentialCustodyForServerId, writeStoredCredentialsForServerId } from '@/persistence';
import { logger } from '@/ui/logger';

function mismatch(): never {
  throw Object.assign(new Error('Restricted enrollment does not match the admitted Home and installed guest.'), {
    code: 'AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH',
  });
}

/** Whether Home issued this sign-in for exactly this computer and, when it names one, this enrollment. */
function isRestrictedEnrollmentSignIn(token: string, expected: Readonly<{
  homeId: string; machineId: string; installationId: string; enrollment: ManagedEnrollmentCorrelationV1 | null;
}>): boolean {
  const payload = decodeJwtPayload(token);
  const extras = payload?.extras;
  const scope = RestrictedMachineCredentialScopeV1Schema.safeParse(payload?.restrictedMachine
    ?? (extras && typeof extras === 'object' && 'restrictedMachine' in extras ? extras.restrictedMachine : undefined));
  return readAuthTokenProvenance(payload, { allowLegacyHome: false })?.provenance.kind === 'restricted_machine'
    && Boolean(readAccountSignInIdFromToken(token)) && scope.success && scope.data.homeId === expected.homeId
    && scope.data.machineId === expected.machineId && scope.data.installationId === expected.installationId
    && scope.data.managedEnrollment?.managedId === expected.enrollment?.managedId
    && scope.data.managedEnrollment?.requestId === expected.enrollment?.requestId;
}

/** A plain Account's sign-in goes only to the installation and allocation Home admitted. */
export async function verifyHostedPlainBootstrapEnrollment(input: Readonly<{
  registration: ManagedHostedPlainEnrollmentRegistrationV1;
  enrollment: ManagedEnrollmentCorrelationV1;
}>) {
  const { registration, enrollment } = input;
  const identity = await readOrCreateInstallationIdentity();
  const { token, machineId, installationId, installationEd25519Pk } = registration;
  if (identity.installationId !== installationId || identity.publicKey !== installationEd25519Pk
    || enrollment.managedId !== registration.managedId) mismatch();
  const { homeId } = enrollment;
  const accountId = readAccountIdFromToken(token);
  if (accountId && isRestrictedEnrollmentSignIn(token, { homeId, machineId, installationId, enrollment })) {
    return { kind: 'restricted-plain' as const, registration, enrollment, identity, expected: { v: 1 as const, homeId, accountId, machineId,
      installationId, installationEd25519Pk, installationXWingPk: await readInstallationXWingPublicKey(identity) } };
  }
  if (enrollment.controller || 'resource' in enrollment
    || readAuthTokenProvenance(decodeJwtPayload(registration.token), { allowLegacyHome: false })?.provenance.kind !== 'terminal') mismatch();
  return { kind: 'hosted-plain' as const, registration };
}

/** Validate the private registration against the locally held keys before sending the bearer. */
export async function verifyRestrictedBootstrapEnrollment(input: Readonly<{
  registration: ManagedRestrictedEnrollmentRegistrationV1;
  enrollment: ManagedEnrollmentCorrelationV1;
}>) {
  const { registration, enrollment } = input;
  const { token, installationBinding } = registration;
  const { accountId, homeId, machineId, installationId, installationEd25519Pk, installationXWingPk } = installationBinding;
  const expected = { v: 1 as const, homeId, accountId, machineId, installationId, installationEd25519Pk, installationXWingPk };
  const identity = await readOrCreateInstallationIdentity();
  if (identity.installationId !== installationId
    || identity.publicKey !== installationEd25519Pk || await readInstallationXWingPublicKey(identity) !== installationXWingPk
    || enrollment.homeId !== homeId) mismatch();

  if (readAccountIdFromToken(token) !== accountId
    || !isRestrictedEnrollmentSignIn(token, { homeId, machineId, installationId, enrollment })) mismatch();

  if ('kind' in registration && registration.kind === 'hosted') {
    if (enrollment.controller || 'resource' in enrollment || registration.installationBinding.delegation.delegate.kind !== 'home') mismatch();
    return { kind: 'hosted' as const, registration, enrollment, expected, identity };
  }
  const { accountMlDsa65Pk, accountXWingPk } = registration;
  if (registration.managedId !== enrollment.managedId || registration.installationId !== installationId) mismatch();
  const restrictedRunGrant = 'restrictedRunGrant' in registration ? registration.restrictedRunGrant : undefined;
  // Only the computer that Home names as this one's controller may have signed for it.
  if (installationBinding.v === 3 && (installationBinding.approver.machineId !== enrollment.controller?.machineId
    || installationBinding.approver.installationId !== enrollment.controller.installationId)) mismatch();
  let delegated: RestrictedArmingDelegationContextV1 | undefined;
  if (installationBinding.v === 2) {
    const { delegation } = installationBinding;
    const controller = enrollment.controller;
    const { mlDsa65Pk: _delegateKey, ...delegate } = delegation.delegate;
    if (!restrictedRunGrant || delegate.kind !== 'teamController' || !controller
      || delegate.accountId !== accountId || delegate.machineId !== controller.machineId
      || delegate.installationId !== controller.installationId) mismatch();
    const { v: _version, originProof: _proof, sealedContent: _content, ...runScope } = restrictedRunGrant;
    delegated = { scope: { ...runScope, installationEd25519Pk, installationXWingPk },
      currentArm: { ...delegation, armingDelegation: delegation }, presetId: delegation.presetId, delegate };
  }
  const accountRecipient = decodeCanonicalBase64UrlFixedLength(accountXWingPk, XWING_DRAFT11_PUBLIC_KEY_BYTES);
  if (!accountRecipient || !await verifyMachineInstallationBindingV1({ binding: installationBinding, expected, accountMlDsa65Pk, delegated })) mismatch();
  if (restrictedRunGrant) {
    const { v: _version, originProof, sealedContent, ...runScope } = restrictedRunGrant;
    if (runScope.managedId !== enrollment.managedId || runScope.homeId !== homeId || runScope.accountId !== accountId
      || runScope.machineId !== machineId || runScope.installationId !== installationId
      || runScope.runId !== enrollment.requestId || runScope.automationRunId !== enrollment.requestId
      || !await verifyHostedRestrictedRunGrantOriginV1({ scope: { ...runScope, installationEd25519Pk, installationXWingPk },
        sealedContent, proof: originProof, accountMlDsa65Pk, delegated })) mismatch();
  }
  return { kind: 'direct' as const, registration, enrollment, expected, identity, accountRecipient, restrictedRunGrant, delegated };
}

/**
 * The person's own device answered this computer's sign-in question without an Account key. Its sealed answer
 * names the Account keys, so the signature over this computer counts only against those, whatever Home relays.
 */
export async function verifyRestrictedPairingEnrollment(input: Readonly<{
  token: string;
  enrollment: ManagedEnrollmentCorrelationV1;
  candidate: MachineInstallationPairingCandidateV1;
  accountPqBindingDigest: Uint8Array;
  claimed: Readonly<{ accountPqBinding?: unknown; installationBinding?: unknown }>;
}>) {
  const { token, enrollment } = input;
  const { homeId } = enrollment;
  const accountId = readAccountIdFromToken(token);
  const expected = accountId ? selectMachineInstallationBindingPayloadV1({ candidate: input.candidate, homeId, accountId }) : null;
  const account = AccountPqCurrentBindingProofSchema.safeParse(input.claimed.accountPqBinding);
  const installationBinding = MachineInstallationStoredBindingSchema.safeParse(input.claimed.installationBinding);
  if (!expected || !account.success || !installationBinding.success
    || !Buffer.from(computeAccountPqBindingDigest(account.data.binding)).equals(input.accountPqBindingDigest)
    || !isRestrictedEnrollmentSignIn(token, { homeId, machineId: expected.machineId, installationId: expected.installationId, enrollment: null })) mismatch();
  const { mlDsa65Pk: accountMlDsa65Pk, xWingDraft11Pk } = account.data.binding;
  const accountRecipient = decodeCanonicalBase64UrlFixedLength(xWingDraft11Pk, XWING_DRAFT11_PUBLIC_KEY_BYTES);
  if (!accountRecipient || !await verifyMachineInstallationBindingV1({ binding: installationBinding.data, expected, accountMlDsa65Pk })) mismatch();
  return { kind: 'direct' as const, enrollment, expected, identity: await readOrCreateInstallationIdentity(), accountRecipient,
    registration: { token, installationBinding: installationBinding.data, accountMlDsa65Pk }, restrictedRunGrant: undefined, delegated: undefined };
}

type RestrictedRegistration = Omit<Parameters<typeof registerAndPersistRestrictedBootstrapEnrollment>[0], 'verified'>;

/** Completes a pairing whose answer carried no Account key: what it signed is checked, then registered and saved. */
export async function completeRestrictedPairing(input: Parameters<typeof verifyRestrictedPairingEnrollment>[0] & RestrictedRegistration) {
  return await registerAndPersistRestrictedBootstrapEnrollment({ ...input, verified: await verifyRestrictedPairingEnrollment(input) });
}

/** The restricted sign-in this computer works with now, and the signed keys that belong to it. */
async function readRestrictedSignInToReplace(serverId: string) {
  const stored = await readStoredCredentialCustodyForServerId(serverId);
  const scope = stored ? readRestrictedMachineCredentialScope(stored.token) : undefined;
  if (!stored || !scope) return null;
  const registration = await readMachineRegistration(serverId);
  const binding = registration.installationBindingByMachineId?.[scope.machineId];
  const pin = registration.accountMlDsa65PkByMachineId?.[scope.machineId];
  return {
    restore: async (homeServerIdentityId: string) => {
      const current = await readStoredCredentialCustodyForServerId(serverId);
      if (current?.token !== stored.token) return;
      await recordPairedInstallationBinding({ binding, token: stored.token, homeServerIdentityId,
        ...(pin ? { accountMlDsa65PublicKey: Buffer.from(pin, 'base64url') } : {}) });
    },
  };
}

/**
 * Keeps what a full answer signed and completes the pairing with it. A computer that works with a restricted sign-in
 * keeps that one, and its signed keys, until the full one is registered.
 */
export async function completeFullPairing<T>(input: Readonly<{
  managedMachine: boolean;
  token: string;
  claimed: Readonly<{ installationBinding?: unknown }>;
  homeServerIdentityId: string;
  accountMlDsa65PublicKey?: Uint8Array;
}>, complete: (replacesRestricted: boolean) => Promise<T>): Promise<T> {
  const { token, homeServerIdentityId, accountMlDsa65PublicKey } = input;
  const restrictedSignIn = input.managedMachine ? await readRestrictedSignInToReplace(configuration.activeServerId) : null;
  try {
    await recordPairedInstallationBinding({ binding: input.claimed.installationBinding, token, homeServerIdentityId, accountMlDsa65PublicKey });
    return await complete(restrictedSignIn !== null);
  } catch (error) {
    await restrictedSignIn?.restore(homeServerIdentityId).catch((restoreError: unknown) =>
      logger.warn('[AUTH] Could not put back the signed keys of the sign-in this computer keeps', restoreError));
    throw error;
  }
}

export async function registerAndPersistRestrictedBootstrapEnrollment(input: Readonly<{
  verified: Awaited<ReturnType<typeof verifyRestrictedBootstrapEnrollment | typeof verifyRestrictedPairingEnrollment>>
    | Extract<Awaited<ReturnType<typeof verifyHostedPlainBootstrapEnrollment>>, { kind: 'restricted-plain' }>;
  runtimeOrigin: string;
  serverId: string;
  machineDisplayName?: string;
  initialMachineMetadata?: ManagedEnrollmentMachineMetadataV1;
  timeoutMs(): number;
  signal?: AbortSignal;
}>) {
  const { verified, runtimeOrigin, serverId, signal } = input;
  const { enrollment, expected, identity } = verified;
  const { token } = verified.registration;
  const { accountId, machineId, homeId, installationId, installationXWingPk } = expected;
  const existing = await readStoredCredentialCustodyForServerId(serverId);
  if (existing && (existing.encryption || readAccountSignInIdFromToken(existing.token) !== readAccountSignInIdFromToken(token))) mismatch();
  const headers = { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), [MACHINE_ACCESS_CLASS_READ_HEADER_V1]: '1',
    ...requestOriginHeaders({ owner: 'machine-registration', purpose: 'register-machine', callSite: 'auth/restrictedBootstrapEnrollment' }),
    Authorization: `Bearer ${token}` };
  const url = `${runtimeOrigin}/v1/machines`;
  signal?.throwIfAborted();
  const metadata = MachinePublishedMetadataV1Schema.parse({ ...initialMachineMetadata, ...input.initialMachineMetadata,
    ...(input.machineDisplayName ? { displayName: input.machineDisplayName } : {}) });
  if (verified.kind === 'restricted-plain') {
    const { installationPublicKey, installationProof, installationXWingKeySignature } = buildInstallationProofForMachine({ identity, machineId, token,
      installationXWingPublicKey: installationXWingPk });
    await axios.post(url, { id: machineId, metadata: encodePlainMachineStoredContent(metadata), dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER,
      installationId, installationPublicKey, installationXWingPublicKey: installationXWingPk, installationXWingKeySignature,
      installationProof, managedEnrollment: enrollment },
    { headers, timeout: input.timeoutMs(), signal });
  } else if (verified.kind === 'hosted') {
    // The existing registration endpoint confirms the exact retained Home binding.
    // Metadata and its installation DEK were committed by Home during provisioning; only the
    // computer itself can add the signature that names its X-Wing key.
    const { installationProof, installationXWingKeySignature } = buildInstallationProofForMachine({ identity, machineId, token, installationXWingPublicKey: installationXWingPk });
    await axios.post(url, { id: machineId, installationId, installationBinding: verified.registration.installationBinding, installationProof,
      installationXWingKeySignature, managedEnrollment: enrollment },
      { headers, timeout: input.timeoutMs(), signal });
  } else {
    const { accountRecipient } = verified;
    const { accountMlDsa65Pk, installationBinding } = verified.registration;
    const dataKey = randomBytes(ENCRYPTED_DATA_KEY_V1_BYTES);
    try {
      const installationKey = await sealMachineInstallationDataKeyEnvelopeV1({ dataKey, binding: installationBinding,
        expected, accountMlDsa65Pk, delegated: verified.delegated, scope: { purpose: 'machine' }, randomBytes });
      if (!installationKey) mismatch();
      const dataEncryptionKey = sealEncryptedDataKeyEnvelopeV1({ suite: 'other', purpose: 'machine', dataKey,
        recipientPublicKey: accountRecipient, kem: await loadXWingDraft11(), randomBytes });
      const proof = buildInstallationProofForMachine({ identity, machineId, token,
        contentPublicKeyFingerprint: computeContentPublicKeyFingerprint(accountRecipient), installationXWingPublicKey: installationXWingPk });
      await recordInstalledMachineKey({ activeServerDir: join(configuration.serversDir, serverId), accountId, machineId, key: dataKey });
      await axios.post(url, {
        id: machineId, metadata: encodeBase64(encrypt(dataKey, 'dataKey', metadata)),
        dataEncryptionKey: encodeBase64(dataEncryptionKey), installationDataEncryptionKey: encodeBase64(installationKey),
        installationId, installationPublicKey: proof.installationPublicKey, installationXWingPublicKey: installationXWingPk,
        installationXWingKeySignature: proof.installationXWingKeySignature, installationProof: proof.installationProof, contentPublicKeyFingerprint: proof.contentPublicKeyFingerprint,
        installationBinding, managedEnrollment: enrollment,
      }, { headers, timeout: input.timeoutMs(), signal });
    } finally {
      dataKey.fill(0);
    }
  }
  const { data } = await axios.get(`${url}/${encodeURIComponent(machineId)}`,
    { headers, timeout: input.timeoutMs(), signal });
  const registered = MachinePublishedRowV1Schema.parse(data.machine);
  if (registered.accessClass !== 'restricted' || registered.storageMode !== (verified.kind === 'restricted-plain' ? 'plain' : 'e2ee') || registered.id !== machineId
    || registered.installationId !== installationId
    || registered.installationPublicKey !== Buffer.from(identity.publicKey, 'base64url').toString('base64')) mismatch();
  signal?.throwIfAborted();
  if (verified.kind === 'direct' && !verified.delegated && !await recordPairedInstallationBinding({
    binding: verified.registration.installationBinding, token, homeServerIdentityId: homeId,
    accountMlDsa65PublicKey: Buffer.from(verified.registration.accountMlDsa65Pk, 'base64url'),
  })) mismatch();
  await updateMachineRegistration(current => ({ ...current, machineId, accountId, confirmedByServer: true,
    ...(verified.kind === 'hosted' || (verified.kind === 'direct' && verified.delegated) ? {
      machineIdByAccountId: { ...current.machineIdByAccountId, [accountId]: machineId },
      installationBindingByMachineId: { ...current.installationBindingByMachineId, [machineId]: verified.registration.installationBinding },
      ...(verified.kind === 'direct' ? { accountMlDsa65PkByMachineId: { ...current.accountMlDsa65PkByMachineId,
        [machineId]: verified.registration.accountMlDsa65Pk } } : {}),
    } : {}),
    restrictedRunGrant: verified.kind === 'direct' ? verified.restrictedRunGrant : undefined }), serverId);
  signal?.throwIfAborted();
  await writeStoredCredentialsForServerId(serverId, { token, encryption: null });
  return { machineId, encryptionType: 'tokenOnly' as const };
}
