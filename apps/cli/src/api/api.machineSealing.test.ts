import fastify from 'fastify';
import axios from 'axios';
import tweetnacl from 'tweetnacl';
import { expect, it, onTestFinished, vi } from 'vitest';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { acquireRequesterAccountEncryptionCurrentness } from './client/accountEncryptionCurrentnessObservation';
import { runWithServerHttpBaseUrl } from './client/serverHttpBaseUrl';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { CURRENT_HOME_CAPABILITIES } from '@/testkit/backends/currentHomeCapabilities';
import { encodeBase64, encrypt } from './encryption';
import { deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { decodeEncryptedDataKeyEnvelopeV1Base64, openEncryptedDataKeyEnvelopeV1, readEncryptedDataKeyEnvelopeV1Tag,
  sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_SELF_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { deriveBoxPublicKeyFromSeed } from '@happier-dev/protocol/crypto/boxBundle';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { sealMachineInstallationKeySelfBindingV1, verifyMachineInstallationKeySelfBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { randomBytes } from 'node:crypto';
import { ApiClient } from './api';
import { createInstalledMachineKeyAdmission } from './machine/installedMachineKey';
import { readHttpStatus } from './client/httpStatusError';
import { consumeMachineReplacementCandidateAfterRegistration, readMachineReplacementCandidateForActiveServer,
  recordMachineReplacementCandidateForActiveServer } from '@/daemon/machineIdentity/machineReplacementCandidates';
import { logger } from '@/ui/logger';
import { configuration, reloadConfiguration } from '@/configuration';
import { addServerProfile, adoptServerProfileHomeConnectionDescriptor } from '@/server/serverProfiles';
import { createArtifactOwnerRecipientFixture } from './artifacts/accountArtifactStore.testkit';
import { updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { readOrCreateInstallationIdentity } from '@/daemon/identity/store';
import { upgradeOwnMachineContentRoot } from '@/daemon/identity/upgradeMachineContentRoot';
import { preparePendingMachineContentRootDeliveryV1 } from '@happier-dev/protocol/machines/identity/contentRootUpgradeCryptoV1';
import { MachineContentRootUpgradeOperationV1Schema, type MachineContentRootUpgradeSlotV1 } from '@happier-dev/protocol/machines/identity/contentRootUpgradeV1';
import { computeAccountPqEnrollmentPredecessorInstallationId, createAccountPqEnrollmentSigningInput,
  createAccountPqPossessionSigningInput } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { deriveEd25519KeyPair, signEd25519Message } from '@happier-dev/protocol/crypto/ed25519';
import { computeMachineInstallationKeyFingerprintV1 } from '@happier-dev/protocol/machines/identity/installationKeySchemas';
import { createTwiceReplacedRecoveryAccount } from '@/testkit/auth/rotatedRecoveryAccount';
import { readRecipientMachineExecutorKeyPin } from './externalActionExecutionAuthorization';
import { readPublishedMachineRow } from './machine/readPublishedMachineRow';
import { createTempDir, removeTempDir } from '@/testkit/fs/tempDir';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { registerTerminalEnrollmentMachine } from '@/auth/persistTerminalEnrollmentCredential';
import { ensureMachineRegistered } from '@/api/machine/ensureMachineRegistered';
import { initializeBackendApiContext } from '@/agent/runtime/initializeBackendApiContext';
import { projectSafeAuthError } from '@/cli/commands/auth/errorDiagnostic';
import { commitMachineContentRootToCredentials, readStoredCredentialCustodyForServerId, writeCredentialsDataKey, type StoredCredentials } from '@/persistence';

type SessionBirth = { tag: string; dataEncryptionKey: string; sharedMetadata: { ciphertext: string };
  ownerMetadata: Parameters<typeof createSessionRecordFixture>[0]['ownerMetadata'] };

async function fixture(initialMode: 'plain' | 'e2ee' = 'e2ee') {
  const app = fastify();
  const channel = await createRequesterCurrentnessSocketHarness();
  const accountId = 'machine-sealing-owner';
  const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
  const secret = new Uint8Array(32).fill(17);
  const homeId = 'srv_machine_sealing';
  let mode = initialMode;
  let revoked = false;
  let modeReads = 0;
  let identityReads = 0;
  let writes = 0;
  let registered = true;
  let enrolled = false;
  let machineReplacement: unknown;
  let registrationBody: unknown;
  let registrationRefusal: { error: string; reason: string; status: number } | undefined;
  let afterMachine = () => {};
  let features: { status: number; body: unknown } = { status: 404, body: {} };
  app.get('/v1/features', async (_request, reply) => reply.code(features.status).send(features.body));
  app.get('/v1/features/authenticated', async (_request, reply) => reply.code(features.status).send(features.body));
  const metadata = { host: 'private-host', homeDir: '/home/owner', platform: 'linux', happyCliVersion: 'test', happyHomeDir: '/home/owner/.happier' };
  const row = { id: 'machine', storageMode: initialMode,
    metadata: initialMode === 'plain' ? encodePlainMachineStoredContent(metadata) : encodeBase64(encrypt(secret, 'legacy', metadata)),
    metadataVersion: 1, daemonState: null, daemonStateVersion: 0,
    dataEncryptionKey: initialMode === 'plain' ? MACHINE_PLAIN_DATA_KEY_MARKER : null, contentPublicKeyFingerprint: null as string | null };
  app.get<{ Querystring: { recipient?: string } }>('/v1/account/encryption/currentness', async request => {
    identityReads++;
    // Once the Account enrolled, the Home answers every read with its signed recipient.
    if (mode === 'e2ee' && enrolled) {
      return createAccountEncryptionCurrentnessFixture({ mode, pqEnrollmentAvailable: true, accountScopedWriteV2At: null, ...accountRecipient });
    }
    if (mode === 'e2ee' && request.query.recipient === 'seal') {
      return createAccountEncryptionCurrentnessFixture({ mode, recipientEnvelopeReadiness: { status: 'unavailable', reason: 'encryption_setup_required' } });
    }
    return createAccountEncryptionCurrentnessFixture({ mode });
  });
  app.get('/v1/account/encryption', async (_request, reply) => {
    modeReads++;
    return revoked ? reply.code(401).send({ error: 'unauthorized' }) : { mode, updatedAt: 1 };
  });
  let profileRefused = false;
  app.get('/v1/account/profile', async (_request, reply) =>
    profileRefused ? reply.code(403).send({ error: 'credential_scope_denied' }) : { id: accountId });
  app.get('/v1/machines/machine', async (_request, reply) => {
    afterMachine();
    return registered ? { machine: row } : reply.code(404).send({ error: 'not-found' });
  });
  app.post('/v1/machines', async (request, reply) => {
    registrationBody = request.body; writes++;
    if (registrationRefusal) return reply.code(registrationRefusal.status).send({
      error: registrationRefusal.error,
      reason: registrationRefusal.reason,
    });
    if (!registered) {
      const { metadata, dataEncryptionKey, contentPublicKeyFingerprint } = request.body as { metadata?: unknown; dataEncryptionKey?: unknown; contentPublicKeyFingerprint?: string };
      if (typeof metadata !== 'string' || (dataEncryptionKey != null && typeof dataEncryptionKey !== 'string')) {
        return reply.code(400).send({ error: 'invalid-params' });
      }
      row.metadata = metadata;
      row.dataEncryptionKey = dataEncryptionKey ?? null;
      row.contentPublicKeyFingerprint = contentPublicKeyFingerprint ?? null;
      registered = true;
    }
    return { machine: row, ...((request.body as { rePairSignIn?: unknown }).rePairSignIn === true ? { machineSignInRePair: true } : {}),
      ...(machineReplacement === undefined ? {} : { machineReplacement }) };
  });
  // The Home only stores what the computer and the person's device send here.
  const rootUpgrade: { enrollment?: unknown; slot: MachineContentRootUpgradeSlotV1 | null } = { slot: null };
  app.get('/v1/machines/machine/content-root-upgrade', async () => rootUpgrade);
  app.post('/v1/machines/machine/content-root-upgrade', async request => {
    const operation = MachineContentRootUpgradeOperationV1Schema.parse(request.body);
    if (operation.op === 'request') rootUpgrade.slot = { phase: 'pending', request: operation };
    return operation.op === 'acknowledge' ? await answerAcknowledgement() : { phase: 'pending' };
  });
  let answerAcknowledgement = async () => ({ phase: 'pending' });
  let answerSessionBirth = async (_birth: SessionBirth): Promise<{ status: number; body: unknown }> => ({ status: 404, body: {} });
  app.post<{ Body: SessionBirth }>('/v1/sessions', async (request, reply) => {
    const answer = await answerSessionBirth(request.body);
    return reply.code(answer.status).send(answer.body);
  });
  // An encrypted transition seals to the Account's own signed X-Wing recipient.
  const accountRecipient = await createArtifactOwnerRecipientFixture({ homeId, accountId, accountSecret: secret });
  app.get('/v1/machines/machine/content-key/transition', async () => ({ machine: row, accountRecipient }));
  app.post('/v1/machines/machine/content-key/transition', async () => {
    writes++;
    return { kind: 'refused', code: 'machine_unavailable' };
  });
  const serverBaseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
  const holder = acquireRequesterAccountEncryptionCurrentness({ accountId, token, serverBaseUrl });
  onTestFinished(async () => { await holder.dispose(); await channel.close(); await app.close(); });
  await holder.read();
  const api = await ApiClient.create({ token, encryption: initialMode === 'plain' ? null : { type: 'legacy', secret } });
  return {
    api, metadata, channel, rootUpgrade, serverBaseUrl, accountId, secret, token, homeId,
    xWingPublicKey: Buffer.from(accountRecipient.signedXWingRecipient.binding.xWingDraft11Pk, 'base64url'),
    enroll() { enrolled = true; rootUpgrade.enrollment = accountRecipient.signedXWingRecipient; },
    answerAcknowledgement(answer: typeof answerAcknowledgement) { answerAcknowledgement = answer; },
    answerSessionBirth(answer: typeof answerSessionBirth) { answerSessionBirth = answer; },
    /** Saves the fixture Home as the active profile, so an unscoped transition knows its Home identity. */
    async useHomeProfile(tellsItsAddress = true) {
      const home = await createTempDir('happier-machine-sealing-home-');
      const env = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_ACTIVE_SERVER_ID', 'HAPPIER_SERVER_URL', 'HAPPIER_WEBAPP_URL']);
      onTestFinished(async () => { env.restore(); reloadConfiguration(); await removeTempDir(home); });
      env.patch({ HAPPIER_HOME_DIR: home, HAPPIER_ACTIVE_SERVER_ID: undefined, HAPPIER_SERVER_URL: undefined, HAPPIER_WEBAPP_URL: undefined });
      reloadConfiguration();
      const profile = await addServerProfile({ name: 'sealing home', serverUrl: serverBaseUrl, webappUrl: serverBaseUrl, use: true });
      if (tellsItsAddress) await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: profile.id, observation: 'exact', descriptor: {
        v: 1, homeServerIdentityId: homeId, canonicalServerUrl: serverBaseUrl, revision: 1, endpoints: [{ kind: 'https', url: serverBaseUrl }],
      } });
      reloadConfiguration();
    },
    run: <T>(action: () => T) => runWithServerHttpBaseUrl(serverBaseUrl, action),
    afterMachine(action: () => void) { afterMachine = action; },
    replacement(value: unknown) { machineReplacement = value; },
    markUnregistered() { registered = false; },
    refuseProfile() { profileRefused = true; },
    registration: () => registrationBody,
    publish(value: Record<string, unknown>) { Object.assign(row, value); },
    answerFeatures(status: number, capabilities: Record<string, unknown> = {}) {
      features = { status, body: { features: {}, capabilities: { serverIdentity: { serverIdentityId: homeId }, ...capabilities } } };
    },
    refuseRegistration(reason: string, status = 400, error = 'invalid-params') { registrationRefusal = { error, reason, status }; },
    change(change: 'mode' | 'epoch') { if (change === 'mode') mode = initialMode === 'plain' ? 'e2ee' : 'plain'; else revoked = true; },
    counts: () => ({ modeReads, identityReads, writes }),
  };
}

it.each([
  { home: 'names itself and declares nothing newer', status: 200, capabilities: {}, older: true },
  { home: 'is current', status: 200, older: false,
    capabilities: { accountStoredContentCompatibility: { v: 1, currentProtocolVersion: 4, minimumProtocolVersion: 2, declarationTransport: 'http-header-and-socket-auth-v1' } } },
  { home: 'answers with an error', status: 503, capabilities: {}, older: false },
])('says that the Home is older only when the Home that refused the registration $home', async ({ status, capabilities, older }) => {
  const f = await fixture();
  f.markUnregistered();
  // What Home 0.2.29 answers to a 0.3 installation proof.
  f.refuseRegistration('installation_proof_invalid');
  f.answerFeatures(status, capabilities);
  const refusal = await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata })).catch((error: unknown) => error);
  expect(readHttpStatus(refusal)).toBe(400);
  if (older) expect(refusal).toMatchObject({ code: 'home_too_old', message: 'This Home is older than this Happier. Update the Home first, then try again.' });
  else expect(refusal).not.toMatchObject({ code: 'home_too_old' });
});

it('publishes the registered installation key in the first encrypted Machine row', async () => {
  const f = await fixture();
  f.markUnregistered();
  const machine = await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }));
  expect(f.registration()).toMatchObject({ installationPublicKey: expect.any(String) });
  expect(machine.metadata).toMatchObject({ ...f.metadata,
    installationPublicKey: (f.registration() as { installationPublicKey: string }).installationPublicKey });
});

it.each([
  { home: 'whose address this computer saved', tellsItsAddress: true },
  { home: 'that tells no address of its own', tellsItsAddress: false },
])('binds the current recipient published by own Machine registration at a Home $home', async ({ tellsItsAddress }) => {
  const f = await fixture();
  await f.useHomeProfile(tellsItsAddress);
  f.answerFeatures(200);
  f.markUnregistered();
  await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata, publishInstallationKeySelfBinding: true }));

  expect(f.registration()).toMatchObject({ installationId: expect.any(String), installationPublicKey: expect.any(String),
    installationXWingPublicKey: expect.any(String), installationKeySelfBindingV1: expect.any(String) });
  const registration = f.registration() as {
    installationId: string; installationPublicKey: string; installationXWingPublicKey: string; installationKeySelfBindingV1: string;
  };
  const expected = { homeId: f.homeId, accountId: f.accountId, machineId: 'machine', installationId: registration.installationId,
    installationPublicKey: Buffer.from(registration.installationPublicKey, 'base64url'),
    installationXWingPublicKey: Buffer.from(registration.installationXWingPublicKey, 'base64url') };
  const binding = registration.installationKeySelfBindingV1;
  const contentRoot = deriveAccountContentRootV2(f.secret);
  const { publicKey: otherRecipient } = await createXWingDraft11Recipient(randomBytes(32));
  const differentRecipient = { ...expected, installationXWingPublicKey: otherRecipient };
  expect(verifyMachineInstallationKeySelfBindingV1({ binding, expected, contentRoot })).toBe(true);
  expect(verifyMachineInstallationKeySelfBindingV1({ binding, expected: differentRecipient, contentRoot })).toBe(false);
});

it('names a new computer\'s key when it signs in, before its daemon starts', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  // The sign-in of a computer that is being set up can register it and read little else.
  f.refuseProfile();
  f.markUnregistered();
  const machineId = await registerTerminalEnrollmentMachine({ token: f.token, encryption: { type: 'legacy', secret: f.secret } }, f.serverBaseUrl,
    undefined, undefined, { pairingMachineId: 'machine' });
  const { installationId, installationPublicKey, installationXWingPublicKey, installationKeySelfBindingV1 } = f.registration() as Record<string, string>;
  expect(verifyMachineInstallationKeySelfBindingV1({ binding: installationKeySelfBindingV1, contentRoot: deriveAccountContentRootV2(f.secret),
    expected: { homeId: f.homeId, accountId: f.accountId, machineId, installationId: installationId!,
      installationPublicKey: Buffer.from(installationPublicKey!, 'base64url'),
      installationXWingPublicKey: Buffer.from(installationXWingPublicKey!, 'base64url') } })).toBe(true);
});

it('uses the admitted local root and its raw pin for fresh Full Machine registration before the Home switch', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  f.enroll();
  f.markUnregistered();
  const contentRoot = deriveAccountContentRootV2(f.secret);
  const machineKey = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  const api = await ApiClient.create({ token: f.token, encryption: {
    type: 'dataKey', machineKey, publicKey: deriveBoxPublicKeyFromSeed(machineKey), contentRoot,
  } });
  const registration = f.run(() => api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }));
  await expect(registration).resolves.toMatchObject({ metadata: f.metadata });
  const machine = await registration;
  expect(f.registration()).toMatchObject({ contentPublicKeyFingerprint: computeContentPublicKeyFingerprint(f.xWingPublicKey) });
  const { dataEncryptionKey } = f.registration() as { dataEncryptionKey: string };
  expect(openEncryptedDataKeyEnvelopeV1({ envelope: Buffer.from(dataEncryptionKey, 'base64'),
    purpose: 'machine', contentRoot })).toEqual(machine.encryptionKey);
});

/** One daemon start, stored by the Home, then the key another computer of the same Account would accept. */
async function startAndReadPin(f: Awaited<ReturnType<typeof fixture>>, daemon: StoredCredentials, sender: StoredCredentials) {
  const api = await ApiClient.create(daemon);
  await f.run(() => api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata, publishInstallationKeySelfBinding: true }));
  const { installationId, installationPublicKey, installationXWingPublicKey, installationKeySelfBindingV1 } = f.registration() as Record<string, string>;
  const publicKey = Buffer.from(installationPublicKey!, 'base64url');
  f.publish({ installationId, installationPublicKey: publicKey.toString('base64'), installationXWingPublicKey,
    ...(installationKeySelfBindingV1 ? { installationKeySelfBindingV1 } : {}) });
  const pin = await readRecipientMachineExecutorKeyPin({ credentials: sender, machineId: 'machine', serverHttpBaseUrl: f.serverBaseUrl,
    readRow: () => f.run(() => readPublishedMachineRow('machine', sender)), readHomeId: () => f.homeId });
  return { pin, published: { machineId: 'machine', installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(publicKey), installationXWingPublicKey }, installationKeySelfBindingV1 };
}

it('accepts a 0.2 computer for sign-in hand-over once the person\'s own device gave it the Account key and it started again', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  f.markUnregistered();
  const machineKey = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  await writeCredentialsDataKey({ token: f.token, machineKey, publicKey: tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey });
  const stored = async () => {
    const credentials = await readStoredCredentialCustodyForServerId(configuration.activeServerId);
    if (!credentials) throw new Error('Expected the stored credential');
    return credentials;
  };
  const sender: StoredCredentials = { token: f.token, encryption: { type: 'legacy', secret: f.secret } };
  const before = await startAndReadPin(f, await stored(), sender);
  expect(before.installationKeySelfBindingV1).toBeUndefined();
  expect(before.pin).toBeNull();

  const identity = await readOrCreateInstallationIdentity();
  const locator = deriveEd25519KeyPair(f.secret);
  const signingSeed = deriveAccountSigningSeedV2(f.secret);
  const wire = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
  const binding = { v: 1 as const, homeId: f.homeId, accountId: f.accountId, ed25519Pk: wire(locator.publicKey),
    predecessorInstallations: [computeAccountPqEnrollmentPredecessorInstallationId('machine', Buffer.from(identity.publicKey, 'base64url'))],
    mlDsa65Pk: wire(await deriveAccountMlDsa65PublicKey(signingSeed)), xWingDraft11Pk: wire(f.xWingPublicKey) };
  const enrollment = { binding, incumbentSignature: wire(signEd25519Message(createAccountPqEnrollmentSigningInput(binding), locator.secretKey)),
    possessionSignature: wire(await signAccountMlDsa65(createAccountPqPossessionSigningInput(binding), signingSeed, randomBytes)) };
  f.rootUpgrade.enrollment = enrollment;
  const upgrade = async () => upgradeOwnMachineContentRoot({ serverId: configuration.activeServerId, serverHttpBaseUrl: f.serverBaseUrl,
    homeId: f.homeId, credentials: await stored(), signal: new AbortController().signal, installation: { machineId: 'machine', identity } });
  await upgrade();
  const { slot } = f.rootUpgrade;
  if (slot?.phase !== 'pending') throw new Error('Expected the computer to ask');
  // What the App does by itself when it is opened with the recovery key.
  const answer = await preparePendingMachineContentRootDeliveryV1({ homeId: f.homeId, accountId: f.accountId, machineId: 'machine',
    recoverySecret: f.secret, randomBytes: length => new Uint8Array(randomBytes(length)), state: { enrollment, slot } });
  if (!answer) throw new Error('Expected the App to answer');
  f.rootUpgrade.slot = { phase: 'delivered', request: slot.request, sealed: answer.sealed };
  await upgrade();

  const after = await startAndReadPin(f, await stored(), sender);
  expect(after.pin).toEqual(after.published);
});

it('confirms its key again by itself after the recovery key was replaced', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  const account = await createTwiceReplacedRecoveryAccount({ homeId: f.homeId, accountId: f.accountId });
  const dataKey = randomBytes(32);
  const signedInWith = (contentRoot: Uint8Array): StoredCredentials => {
    // The replacement re-wraps the computer's own data key for the new root.
    f.publish({ metadata: encodeBase64(encrypt(dataKey, 'dataKey', f.metadata)), dataEncryptionKey: encodeBase64(
      sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'machine', dataKey, contentRoot, randomBytes })) });
    return { token: f.token, encryption: { type: 'rotatedContent', contentRoot, recoveryLocator: account.locator } };
  };
  const earlier = signedInWith(deriveAccountContentRootV2(account.middle));
  const first = await startAndReadPin(f, earlier, earlier);
  expect(first.pin).toEqual(first.published);

  const current = signedInWith(account.contentRoot);
  await expect(readRecipientMachineExecutorKeyPin({ credentials: current, machineId: 'machine', serverHttpBaseUrl: f.serverBaseUrl,
    readRow: () => f.run(() => readPublishedMachineRow('machine', current)), readHomeId: () => f.homeId })).resolves.toBeNull();
  const restarted = await startAndReadPin(f, current, current);
  expect(restarted.pin).toEqual(restarted.published);
});

it('confirms its key as a Full computer by itself once the person signed in on a computer made Restricted', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  f.markUnregistered();
  const credentials: StoredCredentials = { token: f.token, encryption: { type: 'legacy', secret: f.secret } };
  await startAndReadPin(f, credentials, credentials);
  const made = f.registration() as { installationId: string; installationPublicKey: string; installationXWingPublicKey: string };
  const installationPublicKey = Buffer.from(made.installationPublicKey, 'base64url');
  f.publish({ installationId: made.installationId, installationPublicKey: installationPublicKey.toString('base64'),
    installationXWingPublicKey: made.installationXWingPublicKey, installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({
      contentRoot: deriveAccountContentRootV2(f.secret), randomBytes: length => new Uint8Array(randomBytes(length)), restricted: true,
      target: { homeId: f.homeId, accountId: f.accountId, machineId: 'machine', installationId: made.installationId, installationPublicKey,
        installationXWingPublicKey: Buffer.from(made.installationXWingPublicKey, 'base64url') } }) });

  const started = await startAndReadPin(f, credentials, credentials);
  expect(started.pin).toEqual(started.published);
});

it('requires re-linking when an enrolled Full Machine has no current root at first registration', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  f.enroll();
  f.markUnregistered();
  const machineKey = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  await writeCredentialsDataKey({ token: f.token, machineKey, publicKey: deriveBoxPublicKeyFromSeed(machineKey) });
  const predecessor = await readStoredCredentialCustodyForServerId(configuration.activeServerId);
  if (!predecessor) throw new Error('Expected the stored predecessor credential');
  const api = await ApiClient.create(predecessor);
  const register = () => f.run(() => api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }));

  await expect(register()).rejects.toMatchObject({ code: PAIRING_CONTENT_RELINK_REQUIRED });
  expect(f.counts().writes).toBe(0);

  const contentRoot = deriveAccountContentRootV2(f.secret);
  expect(await commitMachineContentRootToCredentials(configuration.activeServerId, predecessor, contentRoot)).toBe(true);
  // A running daemon keeps the sign-in it started with; the next start uses the saved Account key.
  await expect(register()).rejects.toMatchObject({ code: PAIRING_CONTENT_RELINK_REQUIRED });
  const relinked = await readStoredCredentialCustodyForServerId(configuration.activeServerId);
  if (!relinked) throw new Error('Expected the stored sign-in with the Account key');
  const restarted = await ApiClient.create(relinked);
  const machine = await f.run(() => restarted.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }));
  const { dataEncryptionKey } = f.registration() as { dataEncryptionKey: string };
  expect(openEncryptedDataKeyEnvelopeV1({ envelope: Buffer.from(dataEncryptionKey, 'base64'),
    purpose: 'machine', contentRoot })).toEqual(machine.encryptionKey);
});

it.each([null, 'classical'] as const)('signs the stored %s pin when reconnecting an encrypted Machine', async retainedPin => {
  const f = await fixture();
  f.enroll();
  const contentRoot = deriveAccountContentRootV2(f.secret);
  const machineAccountKey = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  const classicalPin = retainedPin === 'classical'
    ? computeContentPublicKeyFingerprint(deriveBoxPublicKeyFromSeed(machineAccountKey)) : null;
  const dataKey = randomBytes(32);
  const retainedEnvelope = encodeBase64(sealEncryptedDataKeyEnvelopeV1({
    suite: 'self', purpose: 'machine', dataKey, contentRoot, randomBytes,
  }));
  f.publish({ dataEncryptionKey: retainedEnvelope, metadata: encodeBase64(encrypt(dataKey, 'dataKey', f.metadata)),
    contentPublicKeyFingerprint: classicalPin });
  const api = await ApiClient.create({ token: f.token, encryption: {
    type: 'rotatedContent', contentRoot, recoveryLocator: new Uint8Array(32).fill(91),
  } });
  const machine = await f.run(() => api.getOrCreateMachine({ machineId: 'machine', metadata: { ...f.metadata, host: 'new-host' } }));
  expect(machine.metadata).toEqual(f.metadata);
  expect(f.registration()).toMatchObject({ dataEncryptionKey: retainedEnvelope, installationProof: expect.anything() });
  expect((f.registration() as { contentPublicKeyFingerprint?: string }).contentPublicKeyFingerprint ?? null).toBe(classicalPin);
});

it.each(['content_public_key_mismatch', 'content_public_key_fingerprint_mismatch'])(
  'preserves a reachable registration content refusal as its typed reason (%s)', async reason => {
    const f = await fixture('plain');
    f.refuseRegistration(reason);
    await expect(f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata })))
      .rejects.toMatchObject({ name: 'MachineContentPublicKeyMismatchError', machineId: 'machine', reason });
  },
);

it.each([403, 409])('tells a restored predecessor how to re-pair and settles its registration retry (HTTP %i)', async status => {
  const f = await fixture();
  f.refuseRegistration('machine_registration_sign_in_required', status);
  const { readMachineRegistrationTerminalFailure } = await import('@/daemon/machineRegistrationRetryPolicy');
  const error = await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }))
    .catch((cause: unknown) => cause);
  expect(error).toMatchObject({
    name: 'MachineSignInRePairRequiredError',
    message: expect.stringContaining('happier auth login --force --keep-machine-id'),
  });
  expect(readMachineRegistrationTerminalFailure(error)).toMatchObject({ message: expect.stringContaining('happier auth login --force --keep-machine-id') });
});

it('stops login and a foreground start with the re-pair step when the Home keeps the Machine on another sign-in', async () => {
  const f = await fixture();
  f.refuseRegistration('machine_registration_sign_in_required', 403);
  const homeDir = await createTempDir('happier-machine-re-pair-callers-');
  const env = createEnvKeyScope(['HAPPIER_HOME_DIR']);
  env.patch({ HAPPIER_HOME_DIR: homeDir });
  reloadConfiguration();
  onTestFinished(async () => { env.restore(); reloadConfiguration(); await removeTempDir(homeDir); });
  await updateMachineRegistration(() => ({ machineId: 'machine' }));

  // `auth login` registers through ensureMachineRegistered and prints the safe projection of its error.
  const login = await f.run(() => ensureMachineRegistered({ api: f.api, machineId: 'machine', metadata: f.metadata, caller: 'auth.login' }))
    .catch((cause: unknown) => cause);
  expect(projectSafeAuthError(login).message).toContain('happier auth login --force --keep-machine-id');
  // A foreground start with no daemon registers with its stored credential and keeps the same typed cause.
  await expect(f.run(() => initializeBackendApiContext({
    credentials: { token: f.token, encryption: { type: 'legacy', secret: f.secret } }, machineMetadata: f.metadata,
  }))).rejects.toMatchObject({ name: 'MachineSignInRePairRequiredError',
    message: expect.stringContaining('happier auth login --force --keep-machine-id') });
});

it('directs a Machine away from retrying a retired Account recipient and into re-pair', async () => {
  const f = await fixture();
  f.markUnregistered();
  f.refuseRegistration('encryption_inconsistent', 409, 'recipient_key_unavailable');
  const { readMachineRegistrationTerminalFailure } = await import('@/daemon/machineRegistrationRetryPolicy');
  const error = await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }))
    .catch((cause: unknown) => cause);
  expect(error).toMatchObject({
    name: 'MachineSignInRePairRequiredError',
    message: expect.stringContaining('happier auth login --force --keep-machine-id'),
  });
  expect(readMachineRegistrationTerminalFailure(error)).toMatchObject({ message: expect.stringContaining('happier auth login --force --keep-machine-id') });
});

it('keeps ordinary Machine opening on the connected observed identity', async () => {
  const f = await fixture('plain');
  for (let i = 0; i < 2; i++) await expect(f.run(() => f.api.getMachine('machine'))).resolves.toMatchObject({ metadata: f.metadata });
  expect(f.counts()).toEqual({ identityReads: 1, modeReads: 0, writes: 0 });
});

it('preserves the receipt-owned deployed App association when opening Machine content', async () => {
  const f = await fixture('plain');
  const deploymentApp = { environmentId: 'collector-environment', deploymentId: 'collector-deployment',
    targetLinkId: 'collector-link', controller: { machineId: 'collector-host', installationId: 'collector-installation' } };
  f.publish({ deploymentApp });
  await expect(f.run(() => f.api.getMachine('machine'))).resolves.toMatchObject({ deploymentApp });
});

it('opens a selected foreign collector with the recipient envelope and refuses its custodian envelope', async () => {
  const f = await fixture('e2ee');
  const recipientSecret = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  const recipientPublicKey = deriveBoxPublicKeyFromSeed(recipientSecret);
  const dataKey = randomBytes(32);
  const seal = (publicKey: Uint8Array) => encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey,
    recipientPublicKey: publicKey, randomBytes: size => new Uint8Array(randomBytes(size)) }));
  const custodianEnvelope = seal(deriveBoxPublicKeyFromSeed(randomBytes(32)));
  f.publish({ metadata: encodeBase64(encrypt(dataKey, 'dataKey', f.metadata)), dataEncryptionKey: seal(recipientPublicKey),
    access: { custodian: { accountId: 'other-account', displayName: 'Collector owner' }, role: 'use', resourceMode: 'e2ee', accessState: 'ready' },
    keyBasis: { dataEncryptionKey: custodianEnvelope, metadataVersion: 1, daemonStateVersion: 0 } });
  await expect(f.run(() => f.api.getMachine('machine'))).resolves.toMatchObject({ metadata: f.metadata });
  f.publish({ dataEncryptionKey: custodianEnvelope });
  await expect(f.run(() => f.api.getMachine('machine'))).rejects.toMatchObject({ code: 'machine_content_key_unavailable' });
});

it.each([undefined, 'installation_id_mismatch', 'untrusted replacement detail'] as const)(
  'keeps a replacement candidate and surfaces a typed skipped reason (%s)', async reason => {
    const f = await fixture('plain');
    const warning = vi.spyOn(logger, 'warnLocalFile');
    onTestFinished(async () => {
      warning.mockRestore();
      await consumeMachineReplacementCandidateAfterRegistration({ accountId: f.accountId, didRegister: true,
        replacesMachineId: 'machine-old' });
    });
    await recordMachineReplacementCandidateForActiveServer({ accountId: f.accountId, machineId: 'machine-old',
      replacementReason: 'reauth', now: 123 });
    if (reason !== undefined) f.replacement({ status: 'skipped', replacesMachineId: 'machine-old', reason });

    await expect(f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata })))
      .resolves.toMatchObject({ id: 'machine', encryptionMode: 'plain', metadata: f.metadata });
    expect(f.counts().writes).toBe(1);
    expect(f.registration()).toMatchObject({ replacesMachineId: 'machine-old', replacementReason: 'reauth' });
    await expect(readMachineReplacementCandidateForActiveServer({ accountId: f.accountId }))
      .resolves.toEqual({ machineId: 'machine-old', replacementReason: 'reauth', createdAt: 123 });
    if (reason === 'installation_id_mismatch') expect(warning).toHaveBeenCalledWith('[API] Machine replacement skipped', {
      code: 'machine_replacement_skipped', phase: 'machine_registration', reason,
    });
    else expect(warning).not.toHaveBeenCalledWith('[API] Machine replacement skipped', expect.anything());
  },
);

it('keeps final Machine transition authority on the captured request transport', async () => {
  const f = await fixture();
  f.afterMachine(() => f.change('mode'));
  const paths: string[] = [];
  const result: unknown = await runWithServerHttpBaseUrl('http://unrelated-home.invalid', () => f.api.prepareMachineContentKey('machine', {
    serverHttpBaseUrl: f.serverBaseUrl, serverIdentityId: f.homeId,
    request: async request => {
      paths.push(`${request.method} ${request.path}`);
      return axios.request({ method: request.method, url: `${f.serverBaseUrl}${request.path}`, data: request.body,
        headers: { 'X-Captured-Authority': 'signed' }, signal: request.signal });
    },
  })).catch((error: unknown) => error);
  expect(result).toMatchObject({ code: 'machine_content_key_unavailable' });
  expect(f.counts()).toEqual({ identityReads: 1, modeReads: 1, writes: 0 });
  expect(paths).toEqual(['GET /v1/machines/machine', 'GET /v1/machines/machine/content-key/transition', 'GET /v1/account/encryption']);
});

it.each([
  ['registration', 'plain', 'mode'], ['registration', 'e2ee', 'mode'], ['registration', 'e2ee', 'epoch'],
  ['transition', 'e2ee', 'mode'], ['transition', 'e2ee', 'epoch'],
] as const)('freshly refuses Machine %s from %s after committed %s before socket delivery', async (operation, mode, change) => {
  const f = await fixture(mode);
  if (operation === 'transition') await f.useHomeProfile();
  f.afterMachine(() => f.change(change));
  const result: unknown = await f.run(() => operation === 'registration'
    ? f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata })
    : f.api.prepareMachineContentKey('machine')).catch((error: unknown) => error);
  expect(f.channel.clients.every(client => client.connected)).toBe(true);
  expect(f.counts().writes).toBe(0);
  if (operation === 'registration' && change === 'epoch') expect(readHttpStatus(result)).toBe(401);
  else expect(result).toMatchObject({ code: 'machine_content_key_unavailable' });
  // Only the identity read can carry the person's own statement that encryption was turned off, so a refused Plain asks it once.
  expect(f.counts()).toEqual({ identityReads: mode === 'e2ee' && change === 'mode' ? 2 : 1, modeReads: 1, writes: 0 });
});

it('preserves a sign-in conflict as a terminal typed re-pair refusal', async () => {
  const f = await fixture('plain');
  f.refuseRegistration('machine_registration_sign_in_conflict', 409);
  const { readMachineRegistrationTerminalFailure } = await import('@/daemon/machineRegistrationRetryPolicy');
  const error = await f.run(() => f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata }))
    .catch((cause: unknown) => cause);
  expect(error).toMatchObject({ name: 'MachineSignInRePairRequiredError', code: 'machine_registration_sign_in_conflict' });
  expect(projectSafeAuthError(error)).toMatchObject({ code: 'machine_registration_sign_in_conflict' });
  expect(readMachineRegistrationTerminalFailure(error)).not.toBeNull();
  expect(f.counts().writes).toBe(1);
});

it('puts a new Machine\'s key on this computer\'s record at registration and keeps it when the sign-in is paired again', async () => {
  const f = await fixture();
  await f.useHomeProfile();
  f.enroll();
  f.markUnregistered();
  await f.run(async () => {
    const registered = await f.api.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata });
    if (registered.encryptionMode !== 'e2ee') throw new Error('Expected an encrypted Machine');
    const replaceKey = vi.fn(async () => registered);
    const admit = (machine: typeof registered) => createInstalledMachineKeyAdmission({ activeServerDir: configuration.activeServerDir,
      accountId: f.accountId, machineId: 'machine', isOwnAccountKey: () => false, replaceKey }).admit(machine);
    // Pairing again gives this computer a new sign-in of the same Account.
    const pairedToken = `header.${Buffer.from(JSON.stringify({ sub: f.accountId, sid: 'home-device-sign-in' })).toString('base64url')}.signature`;
    const pairedApi = await ApiClient.create({ token: pairedToken, encryption: { type: 'legacy', secret: f.secret } });
    const paired = await pairedApi.getOrCreateMachine({ machineId: 'machine', metadata: f.metadata, rePairInstallation: await readOrCreateInstallationIdentity() });
    if (paired.encryptionMode !== 'e2ee') throw new Error('Expected an encrypted Machine');
    expect(f.registration()).toMatchObject({ rePairSignIn: true });
    await admit(paired as typeof registered);
    expect(replaceKey).not.toHaveBeenCalled();
    // The record holds the registered key, so any other key is replaced.
    await admit({ ...registered, encryptionKey: new Uint8Array(32).fill(3) });
    expect(replaceKey).toHaveBeenCalledTimes(1);
  });
});

it.each([
  { when: 'already running', running: true, confirmed: true },
  { when: 'not started yet', running: false, confirmed: true },
  { when: 'refused', running: false, confirmed: false },
])("a new Account's first start waits for this computer's key confirmation ($when)", async ({ running, confirmed }) => {
  const f = await fixture();
  await f.useHomeProfile();
  f.answerFeatures(200, { ...CURRENT_HOME_CAPABILITIES,
    encryption: { storagePolicy: 'optional', allowAccountOptOut: true, defaultAccountMode: 'e2ee' } });
  const claims = { sub: f.accountId, sid: 'first-sign-in', provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } };
  const token = `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
  const machineKey = deriveAccountMachineKeyFromRecoverySecret(f.secret);
  await writeCredentialsDataKey({ token, machineKey, publicKey: deriveBoxPublicKeyFromSeed(machineKey),
    contentRoot: deriveAccountContentRootV2(f.secret) });
  const credentials = await readStoredCredentialCustodyForServerId(configuration.activeServerId);
  if (!credentials) throw new Error('Expected the stored credential');
  await readOrCreateInstallationIdentity();
  await updateMachineRegistration(current => ({ ...current, machineId: 'machine', accountId: f.accountId, confirmedByServer: true }));
  const api = await ApiClient.create(credentials);
  api.setLocalMachineId('machine');
  const machine = await f.run(() => api.machineSyncClient({ id: 'machine', encryptionMode: 'e2ee', encryptionKey: machineKey,
    encryptionVariant: 'dataKey', metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 },
  undefined, { resolveCurrentServerIdentityId: () => f.homeId }));

  // The Home's rules for a new Session key, and its one row per creation tag.
  let ready = false;
  let acknowledgements = 0;
  const rows = new Map<string, unknown>();
  const births: Array<{ tag: string; format: number | null; answer: string }> = [];
  const acknowledged = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const refusedOnce = Promise.withResolvers<void>();
  f.answerAcknowledgement(async () => {
    acknowledgements++;
    acknowledged.resolve();
    await release.promise;
    ready = confirmed;
    return { phase: ready ? 'ready' : 'pending' };
  });
  f.answerSessionBirth(async birth => {
    const envelope = decodeEncryptedDataKeyEnvelopeV1Base64(birth.dataEncryptionKey);
    const format = envelope && readEncryptedDataKeyEnvelopeV1Tag(envelope);
    const answer = format !== ENCRYPTED_DATA_KEY_SELF_TAG ? 'older format' : ready ? 'created' : 'not confirmed';
    births.push({ tag: birth.tag, format, answer });
    if (answer === 'older format') {
      // The Account enrolls between this start's read and its request.
      f.enroll();
      if (running) void f.run(() => machine.confirmOwnContentRoot());
      return { status: 409, body: { error: 'Session metadata privacy upgrade required', code: 'metadata_privacy_upgrade_required' } };
    }
    if (answer === 'not confirmed') {
      refusedOnce.resolve();
      return { status: 409, body: { error: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } };
    }
    const session = createSessionRecordFixture({ id: 'first-session', encryptionMode: 'e2ee', metadataLayoutVersion: 1,
      metadata: birth.sharedMetadata.ciphertext, ownerMetadata: birth.ownerMetadata, dataEncryptionKey: birth.dataEncryptionKey });
    rows.set(birth.tag, session);
    return { status: 200, body: { created: true, session, machineAccessBindingCommittedFor: 'machine' } };
  });

  const start = f.run(() => api.getOrCreateSession({ tag: 'first-start', metadata: { path: '/work', host: 'private-host',
    homeDir: '/home/owner', happyHomeDir: '/home/owner/.happier', happyLibDir: '/lib', happyToolsDir: '/tools' }, state: null })).then(session => session?.id, (error: unknown) => error);
  await Promise.race([start, Promise.all([acknowledged.promise, refusedOnce.promise])]);
  expect(rows.size).toBe(0);
  release.resolve();

  const outcome = await start;
  if (confirmed) expect(outcome).toBe('first-session');
  else expect(outcome).toMatchObject({ code: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE });
  expect(births).toEqual([
    { tag: 'first-start', format: ENCRYPTED_DATA_KEY_LEGACY_TAG, answer: 'older format' },
    { tag: 'first-start', format: ENCRYPTED_DATA_KEY_SELF_TAG, answer: 'not confirmed' },
    { tag: 'first-start', format: ENCRYPTED_DATA_KEY_SELF_TAG, answer: confirmed ? 'created' : 'not confirmed' },
  ]);
  expect(rows.size).toBe(confirmed ? 1 : 0);
  expect(acknowledgements).toBe(1);
});
