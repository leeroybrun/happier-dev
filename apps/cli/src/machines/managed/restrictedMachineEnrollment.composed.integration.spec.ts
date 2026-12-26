import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import Fastify from 'fastify';
import rawAxios, { AxiosError } from 'axios';
import { randomBytes } from 'node:crypto';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { ActionFailureCauseV1Schema } from '@happier-dev/protocol/actions/actionFailureCauseV1';
import { createAccountRecoveryRotationPossessionSigningInputV1 } from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { signAccountContentKeyBindingV1 } from '@happier-dev/protocol/crypto/accountContentKeyBindingV1';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { deriveEd25519KeyPair } from '@happier-dev/protocol/crypto/ed25519';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient, deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { deriveManagedRestrictedMachineIdV1, ManagedRestrictedEnrollmentActionV1Schema,
  type ManagedBootstrapRegistrationV1 } from '@happier-dev/protocol/machines/enrollmentV1';
import { readOwnMachineExecutorKeyPinV1, readOwnMachineRecipientV1, sealMachineInstallationKeySelfBindingV1, signMachineInstallationBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { verifyMachineInstallationXWingKeyV1 } from '@happier-dev/protocol/machines/identity/installationXWingKeySignatureV1';
import { decodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { MACHINE_ACCESS_CLASS_READ_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { resolveHomeTargetFromDescriptor } from '@happier-dev/cli-common/homeTarget';
import { MANAGED_ACQUIRE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { PluginAvailabilityActionHttpPathsV1 } from '@happier-dev/protocol/plugins/availability';
import { PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1 } from '@happier-dev/protocol/plugins/installations/manifests';

import axios from '@/api/client/credentialAxios';
import { approveTerminalAuthRequest } from '@/auth/terminalAuthApproval';
import { runRemoteTerminalEnrollment, type RemoteTerminalEnrollmentPairingRequest } from '@/auth/remoteTerminalEnrollment';
import { handleAuthRequest } from '@/cli/commands/auth/request';
import { handleAuthWait } from '@/cli/commands/auth/wait';
import { CURRENT_HOME_CAPABILITIES } from '@/testkit/backends/currentHomeCapabilities';
import { readRestrictedMachineStartup } from '@/api/machine/readRestrictedMachineStartup';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { registerAndPersistRestrictedBootstrapEnrollment, verifyHostedPlainBootstrapEnrollment, verifyRestrictedBootstrapEnrollment } from '@/auth/restrictedBootstrapEnrollment';
import { readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { configuration } from '@/configuration';
import * as installationXWing from '@/daemon/identity/readInstallationXWingPublicKey';
import * as installationStore from '@/daemon/identity/store';
import { readMachineRegistration, updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { resolveMachineRegistrationIdentity } from '@/daemon/machineIdentity/resolveMachineRegistrationIdentity';
import { readConfirmedRestrictedMachineInstallation, recordPairedInstallationBinding } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { readStoredCredentialsForServerId, removeStoredCredentialsForServerId, type StoredCredentials } from '@/persistence';
import { readNamedAccountPluginIntentReads } from '@/plugins/availability/accountReads';
import { createDefaultPluginInstallationPublisherHeader } from '@/plugins/installations/publisherProof';
import { readMachineInstallationRecipientInTx } from '../../../../server/sources/app/encryption/accountContentKeyAdmission';
import { registerAccountEncryptionRoutes } from '../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { authRoutes } from '../../../../server/sources/app/api/routes/auth/authRoutes';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { machinesRoutes } from '../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { enableAuthentication } from '../../../../server/sources/app/api/utils/enableAuthentication';
import { auth } from '../../../../server/sources/app/auth/auth';
import { readMachineIdsMadeForOneRunInTx } from '../../../../server/sources/app/machines/machineAccess';
import { issueRestrictedControllerMachineEnrollmentInTx, issueRestrictedPlainMachineEnrollmentInTx, readRestrictedControllerEnrollmentInTx } from '../../../../server/sources/app/machines/managed/restrictedControllerEnrollment';
import { registerPluginAvailabilityRoutes } from '../../../../server/sources/app/plugins/availability/routes';
import { db } from '../../../../server/sources/storage/db';
import { inTx } from '../../../../server/sources/storage/inTx';
import { createLightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';
import { resolveMachineRegistrationPath } from '@happier-dev/cli-common/firstPartyRuntime/cliMachineRegistration';
import { reconcileManagedMachine } from './reconcile';
import { createReconcileAuthorityHarness } from './reconcileAuthority.testkit';

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const homeId = `srv_${'a'.repeat(32)}`;
const managedId = 'managed-same-account-1';
const requestId = 'acquire-request-1';

async function computer(seedByte: number, installationId: string) {
  const seed = new Uint8Array(32).fill(seedByte);
  const signer = deriveEd25519KeyPair(seed);
  const recipient = await createXWingDraft11Recipient(seed);
  const facts = { installationId, installationEd25519Pk: b64url(signer.publicKey), installationXWingPk: b64url(recipient.publicKey) };
  recipient.secretKey.fill(0);
  return { seed, facts, identity: { version: 1 as const, installationId, publicKey: facts.installationEd25519Pk,
    privateKey: b64url(signer.secretKey), createdAt: 1 } };
}
type Computer = Awaited<ReturnType<typeof computer>>;

/** The code under test runs on one computer at a time; each keeps its own identity. */
function runOn({ seed, facts, identity }: Computer) {
  vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(identity);
  vi.spyOn(installationStore, 'readInstallationIdentityIfExists').mockResolvedValue(identity);
  vi.spyOn(installationStore, 'readOrCreateInstallationIdentity').mockResolvedValue(identity);
  vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(async () => seed.slice());
  vi.spyOn(installationXWing, 'readInstallationXWingPublicKey').mockResolvedValue(facts.installationXWingPk);
}

async function setup(mode: 'e2ee' | 'plain' = 'e2ee') {
  vi.stubEnv('HAPPIER_SERVER_IDENTITY_ID', homeId);
  const harness = await createLightSqliteHarness({ tempDirPrefix: 'restricted-machine-', initAuth: true, initEncrypt: true });
  onTestFinished(() => harness.close());
  onTestFinished(() => removeStoredCredentialsForServerId(configuration.activeServerId));
  const locator = deriveEd25519KeyPair(new Uint8Array(32).fill(16));
  const recoverySecret = new Uint8Array(32).fill(17);
  const signingSeed = deriveAccountSigningSeedV2(recoverySecret);
  const contentRoot = deriveAccountContentRootV2(recoverySecret);
  const mlDsa65 = await deriveAccountMlDsa65PublicKey(signingSeed);
  const xWing = await deriveAccountXWingDraft11PublicKey(contentRoot);
  const { id: accountId } = await db.account.create({ data: { publicKey: Buffer.from(locator.publicKey).toString('hex'),
    encryptionMode: mode, cloudMachineDefaultAccess: 'restricted' } });
  const binding = { v: 2 as const, homeId, accountId, ed25519Pk: b64url(locator.publicKey), mlDsa65Pk: b64url(mlDsa65),
    xWingDraft11Pk: b64url(xWing), previousBindingDigest: b64url(new Uint8Array(32).fill(3)),
    historyDigest: b64url(new Uint8Array(32).fill(4)), expectedPasswordRevision: null, passwordEnvelopeDigest: null };
  const encryptAccount = async () => { await db.account.update({ where: { id: accountId }, data: {
    encryptionMode: 'e2ee',
    pqSigningPublicKey: Buffer.from(mlDsa65), xWingContentPublicKey: Buffer.from(xWing), contentPublicKey: Buffer.from(locator.publicKey),
    contentPublicKeySig: Buffer.from(signAccountContentKeyBindingV1({ accountSigningSecretKey: locator.secretKey, contentPublicKey: locator.publicKey })),
    pqRecoveryRotationProofV1: { binding, possessionSignature: b64url(await signAccountMlDsa65(
      createAccountRecoveryRotationPossessionSigningInputV1(binding), signingSeed, randomBytes)) },
    accountScopedWriteV2At: new Date(),
  } }); };
  if (mode === 'e2ee') await encryptAccount();

  const controller = await computer(23, 'installation-1');
  const guest = await computer(30, 'guest-installation');
  const pairedAs = async (secret: Uint8Array) => (await signMachineInstallationBindingV1({
    payload: { v: 1, homeId, accountId, machineId: 'controller-1', ...controller.facts }, recoverySecret: secret, randomBytes,
    accountMlDsa65Pk: b64url(await deriveAccountMlDsa65PublicKey(deriveAccountSigningSeedV2(secret))) }))!;
  const pairing = await pairedAs(recoverySecret);
  const signed = mode === 'e2ee';
  await updateMachineRegistration(() => ({ machineId: 'controller-1', accountId, ...(signed ? { installationBindingByMachineId: { 'controller-1': pairing } } : {}) }));
  await db.machine.create({ data: { id: 'controller-1', accountId, accessClass: 'full', metadata: '{}', signInId: 'signin-controller-1',
    active: true, installationId: controller.facts.installationId, ...(signed ? { installationBinding: pairing } : {}),
    installationPublicKey: Buffer.from(controller.facts.installationEd25519Pk, 'base64url'),
    installationXWingPublicKey: Buffer.from(controller.facts.installationXWingPk, 'base64url') } });
  await db.managedMachine.create({ data: { id: managedId, homeId, custodianAccountId: accountId, controllerMachineId: 'controller-1',
    controllerInstallationId: controller.facts.installationId, admittedActionRequestId: requestId, admittedInput: {}, presetId: 'preset-1', presetRevision: 1,
    launch: { contentEncryptionMode: 'plain', content: { t: 'plain', v: { v: 1, name: 'Test' } }, recipients: [] },
    intentRevision: 1, allocation: 'bound', creationState: 'active', retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false } });
  return { accountId, binding, contentRoot, controller, guest, pairing, pairedAs, encryptAccount };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** The controller creates the computer; Home's own functions answer it. Stops where the new computer would start. */
async function create(world: Setup, encryption: StoredCredentials['encryption'] = {
  type: 'dataKey', publicKey: new Uint8Array(32), machineKey: new Uint8Array(32), contentRoot: world.contentRoot }) {
  const { accountId, controller, guest, binding } = world;
  const origin = { machineId: 'controller-1', installationId: controller.facts.installationId };
  const readContext = () => inTx(async tx => await readRestrictedControllerEnrollmentInTx(tx,
    await tx.managedMachine.findUniqueOrThrow({ where: { id: managedId } }), requestId, origin));
  let registration: ManagedBootstrapRegistrationV1 | undefined;
  const context = await readContext();
  runOn(controller);
  const transport = await createReconcileAuthorityHarness({ custodianAccountId: accountId, installationKeys: guest.facts, enrollmentContext: context,
    issue: async body => {
      const { restrictedEnrollment } = ManagedRestrictedEnrollmentActionV1Schema.parse(body);
      if (restrictedEnrollment.kind !== 'issue-machine' && restrictedEnrollment.kind !== 'issue-machine-plain') {
        throw new Error('Expected a computer of its own');
      }
      const { token } = await inTx(async tx => {
        const row = await tx.managedMachine.findUniqueOrThrow({ where: { id: managedId } });
        const current = await readRestrictedControllerEnrollmentInTx(tx, row, requestId, origin);
        if (current.kind === 'machine-plain' && restrictedEnrollment.kind === 'issue-machine-plain') {
          return await issueRestrictedPlainMachineEnrollmentInTx(tx, { homeId, accountId, managedId, requestId, installation: restrictedEnrollment.installation });
        }
        if (current.kind !== 'machine' || restrictedEnrollment.kind !== 'issue-machine') throw new Error('Expected a computer of its own');
        return await issueRestrictedControllerMachineEnrollmentInTx(tx, { ...current, ...restrictedEnrollment, row,
          homeId, accountId, requestId, controllerMachineId: origin.machineId });
      });
      registration = restrictedEnrollment.kind === 'issue-machine-plain' ? { kind: 'hosted-plain', managedId, token,
        machineId: deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId: guest.facts.installationId }),
        installationId: guest.facts.installationId, installationEd25519Pk: guest.facts.installationEd25519Pk,
      } : { kind: 'machine', managedId, token, installationId: guest.facts.installationId,
        installationBinding: restrictedEnrollment.installationBinding, accountMlDsa65Pk: binding.mlDsa65Pk, accountXWingPk: binding.xWingDraft11Pk };
      throw Object.assign(new Error('The new computer starts here'), { code: 'test_guest_boundary' });
    } });
  onTestFinished(() => transport.dispose());
  const input = { ...transport.createInput(), credentials: { token: transport.custodianToken, encryption } };
  const failure = await reconcileManagedMachine({ input, client: transport.createClient(), machine: transport.baseMachine,
    action: MANAGED_ACQUIRE_ACTION_ID_V1, options: { requestId, workflowEnrollmentCredentials: input.credentials,
      context: { surface: 'agent', authority: 'account_automation', externalActionExecutionAuthorization: transport.authorization,
        operationOwnerUpdate: { update: () => {} } } } }).then(() => null, (error: unknown) => error);
  return { registration, failure };
}

/** The new computer talks to Home's real registration route. */
async function openHome() {
  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  enableAuthentication(app);
  machinesRoutes(app);
  registerAccountEncryptionRoutes(app);
  authRoutes(app);
  registerPluginAvailabilityRoutes(app);
  featuresRoutes(app);
  await app.ready();
  onTestFinished(() => app.close());
  for (const request of [rawAxios.post, rawAxios.get]) if (vi.isMockFunction(request)) request.mockRestore();
  const previousAdapter = axios.defaults.adapter;
  onTestFinished(() => { axios.defaults.adapter = previousAdapter; });
  axios.defaults.adapter = async config => {
    const { pathname, search } = new URL(axios.getUri(config));
    const response = await app.inject({ method: config.method === 'post' ? 'POST' : 'GET', url: `${pathname}${search}`,
      headers: Object.fromEntries(Object.entries(config.headers).map(([name, value]) => [name, String(value)])),
      ...(config.data === undefined ? {} : { payload: String(config.data) }) });
    const result = { data: response.json(), status: response.statusCode, statusText: '', headers: {}, config };
    if (response.statusCode !== 200) throw new AxiosError(response.body, undefined, config, undefined, result);
    return result;
  };
  return app;
}

/** The computer asks as its daemon does, before it offers an Agent: which of the plugins it names did the person turn off? */
async function expectPluginSwitches(app: Awaited<ReturnType<typeof openHome>>, accountId: string, token: string) {
  // Its person made it, not a Run: it reads whenever it runs.
  expect((await readMachineIdsMadeForOneRunInTx(db, [readRestrictedMachineCredentialScope(token)!.machineId])).size).toBe(0);
  const other = await db.account.create({ data: { publicKey: 'other-person' } });
  const plugin = { writableCollections: [], offlineUiHosting: 'enabled' };
  await db.accountPluginIntent.createMany({ data: [
    { ...plugin, accountId, pluginId: 'happier.agent.codex', enabled: false, projectScope: { kind: 'only', projectKeys: ['private-project'] } },
    { ...plugin, accountId: other.id, pluginId: 'happier.agent.claude', enabled: false },
  ] });
  const pluginIds = ['happier.agent.claude', 'happier.agent.codex'];
  const read = (bearer: string) => readNamedAccountPluginIntentReads({ credentials: { token: bearer, encryption: null }, serverUrl: 'http://localhost', pluginIds });
  // A computer connected by hand carries no enrollment in its sign-in.
  const { managedEnrollment: _made, ...byHand } = readRestrictedMachineCredentialScope(token)!;
  const { signInId } = await db.machine.findUniqueOrThrow({ where: { id: byHand.machineId } });
  const paired = await auth.createToken(accountId, { restrictedMachine: byHand },
    { signIn: { existing: signInId! }, kind: 'restricted_machine', authority: 'account_automation' });
  for (const bearer of [token, paired]) {
    const reads = await read(bearer);
    expect(reads.get('happier.agent.claude')).toMatchObject({ intent: null });
    // Off stays off, and the project it was limited to isn't told.
    expect(reads.get('happier.agent.codex')).toMatchObject({ intent: { enabled: false, projectScope: { kind: 'only', projectKeys: [] } } });
  }
  const url = PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list'];
  const ask = async (body: Readonly<Record<string, unknown>>, signature: string | null) => (await app.inject({ method: 'POST', url, payload: body,
    headers: { authorization: `Bearer ${token}`, ...(signature ? { [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: signature } : {}) } })).statusCode;
  const sign = (body: Readonly<Record<string, unknown>>) => createDefaultPluginInstallationPublisherHeader({ method: 'POST', path: url, body });
  expect(await ask({ pluginIds }, await sign({ pluginIds }))).toBe(200);
  // Not the whole list, and not with a copied sign-in.
  expect(await ask({}, await sign({}))).toBe(403);
  expect(await ask({ pluginIds }, null)).toBe(403);
}

/** The person signs in on that computer with their own sign-in, approved by a device that signs nothing; then its daemon starts. */
async function signInByHand(app: Awaited<ReturnType<typeof openHome>>, { accountId, contentRoot, guest }: Setup, machineId: string) {
  const token = await auth.createToken(accountId, undefined, { kind: 'terminal', authority: 'account_automation', signIn: 'new' });
  await recordPairedInstallationBinding({ binding: undefined, token, homeServerIdentityId: homeId });
  const read = async () => {
    const response = await app.inject({ method: 'GET', url: `/v1/machines/${machineId}`, headers: { authorization: `Bearer ${token}`,
      ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), [MACHINE_ACCESS_CLASS_READ_HEADER_V1]: '1' } });
    return response.json().machine;
  };
  const row = await read();
  const encrypted = row.access?.resourceMode === 'e2ee';
  const register = async (payload: Readonly<Record<string, unknown>>) => {
    const response = await app.inject({ method: 'POST', url: '/v1/machines', payload: { id: machineId, metadata: row.metadata,
      dataEncryptionKey: row.dataEncryptionKey, ...payload },
      headers: { authorization: `Bearer ${token}`, ...buildCurrentAccountStoredContentCompatibilityHttpHeaders() } });
    expect(response.statusCode, response.body).toBe(200);
  };
  const { payload: _signed, ...rePair } = await resolveMachineRegistrationIdentity({ machineId, token, rePairInstallation: guest.identity });
  await register({ ...rePair, rePairSignIn: true });
  const paired = await read();
  const { payload: _again, ...started } = await resolveMachineRegistrationIdentity({ machineId, token });
  await register({ ...started, ...(encrypted ? { installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({ contentRoot,
    randomBytes: length => new Uint8Array(randomBytes(length)), target: { homeId, accountId, machineId, installationId: guest.facts.installationId,
      installationPublicKey: Buffer.from(guest.facts.installationEd25519Pk, 'base64url'),
      installationXWingPublicKey: Buffer.from(guest.facts.installationXWingPk, 'base64url') } }) } : {}) });
  return { paired, started: await read() };
}

/** A sender whose pin names only the computer's Ed25519 key needs this before it seals anything there. */
const expectSignedXWingKey = async (machineId: string, { facts }: Setup['guest']) => {
  const { installationXWingKeySignature } = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
  expect(verifyMachineInstallationXWingKeyV1({ installationId: facts.installationId, installationXWingPublicKey: facts.installationXWingPk,
    installationPublicKey: Buffer.from(facts.installationEd25519Pk, 'base64url'),
    signature: Buffer.from(installationXWingKeySignature ?? []).toString('base64url') })).toBe(true);
};

const readRefusalCause = (failure: unknown) => {
  const cause = failure && typeof failure === 'object' && 'failureCause' in failure ? ActionFailureCauseV1Schema.safeParse(failure.failureCause) : undefined;
  return cause?.success && !('kind' in cause.data) ? { code: cause.data.errorCode } : null;
};

const enrollment = { homeId, managedId, requestId, expectedIntentRevision: 1,
  controller: { machineId: 'controller-1', installationId: 'installation-1' } };

describe('creating a Restricted computer on an encrypted Account', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it('needs no recovery key: the paired computer signs, the new one registers, and the person can trust its keys', async () => {
    const world = await setup();
    const { accountId, contentRoot, guest } = world;
    const { registration, failure } = await create(world);
    if (!registration || !('kind' in registration) || registration.kind !== 'machine') throw new Error('Expected a registration', { cause: failure });
    const machineId = deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId: guest.facts.installationId });
    expect(registration.installationBinding).toMatchObject({ v: 3, machineId, approver: world.pairing });

    // From here on this is the new computer: it holds nothing of the controller.
    runOn(guest);
    await updateMachineRegistration(() => ({}));
    for (const tampered of [
      { registration, enrollment: { ...enrollment, controller: { ...enrollment.controller, machineId: 'controller-2' } } },
      { registration: { ...registration, installationBinding: { ...registration.installationBinding, approverSignature: b64url(new Uint8Array(64)) } }, enrollment },
    ]) {
      await expect(verifyRestrictedBootstrapEnrollment(tampered)).rejects.toMatchObject({ code: 'AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH' });
    }
    const verified = await verifyRestrictedBootstrapEnrollment({ registration, enrollment });

    const app = await openHome();
    await expect(registerAndPersistRestrictedBootstrapEnrollment({ verified, runtimeOrigin: 'http://localhost',
      serverId: configuration.activeServerId, timeoutMs: () => 10_000 })).resolves.toEqual({ machineId, encryptionType: 'tokenOnly' });
    await expectSignedXWingKey(machineId, guest);
    // A restarted computer still finds its signed keys.
    const scope = readRestrictedMachineCredentialScope(registration.token);
    if (!scope) throw new Error('Expected a computer sign-in');
    expect(await readConfirmedRestrictedMachineInstallation({ scope, token: registration.token })).toMatchObject({ accountId, installation: guest.identity });
    await expectPluginSwitches(app, accountId, registration.token);

    const personToken = await auth.createToken(accountId, undefined,
      { kind: 'account', authority: 'present_user', signIn: { origin: 'password', deviceLabel: 'Person' } });
    const { machine } = (await app.inject({ method: 'GET', url: `/v1/machines/${machineId}`, headers: { authorization: `Bearer ${personToken}`,
      ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), [MACHINE_ACCESS_CLASS_READ_HEADER_V1]: '1' } })).json();
    expect(machine).toMatchObject({ id: machineId, accessClass: 'restricted' });
    const published = (row: typeof machine) => ({ homeId, accountId, contentRoot, machine: {
      id: row.id, installationId: row.installationId, installationPublicKey: row.installationPublicKey,
      installationXWingPublicKey: row.installationXWingPublicKey ?? guest.facts.installationXWingPk,
      installationKeySelfBindingV1: row.installationKeySelfBindingV1 } });
    const recognize = (row: typeof machine) => readOwnMachineRecipientV1(published(row));
    expect(recognize(machine)).toEqual({ machineId, installationId: guest.facts.installationId, installationXWingPublicKey: guest.facts.installationXWingPk });
    expect(recognize({ ...machine, id: 'another-computer' })).toBeNull();
    // Its keys are the person's own, but whatever a Home calls it, it never counts as one for their sign-in.
    expect(readOwnMachineExecutorKeyPinV1(published({ ...machine, accessClass: 'full' }))).toBeNull();

    // Then its person signs in on it: from there it is a Full computer, also for their other devices.
    const { paired, started } = await signInByHand(app, world, machineId);
    expect(paired.accessClass).toBe('full');
    expect(await db.machine.findUniqueOrThrow({ where: { id: machineId } })).toMatchObject({ accessClass: 'full', installationBinding: null });
    expect(readOwnMachineExecutorKeyPinV1(published(started))).toMatchObject({ machineId });
  });

  it.each<Readonly<{ reason: string; code: string; change: (world: Setup) => Promise<StoredCredentials['encryption'] | void> }>>([
    { reason: 'the controller was paired without the Account\'s keys', code: 'controller_pairing_required', change: async () => null },
    { reason: 'the controller lost its own pairing', code: 'controller_pairing_required',
      change: async () => { await updateMachineRegistration(() => ({ machineId: 'controller-1' })); } },
    { reason: 'the controller was paired before the Account\'s keys were replaced', code: 'controller_pairing_required',
      change: async world => { const old = await world.pairedAs(new Uint8Array(32).fill(18));
        await updateMachineRegistration(current => ({ ...current, installationBindingByMachineId: { 'controller-1': old } })); } },
    { reason: 'Home knows another pairing for the controller', code: 'controller_pairing_required',
      change: async world => { await db.machine.update({ where: { id: 'controller-1' }, data: {
        installationBinding: await world.pairedAs(new Uint8Array(32).fill(18)) } }); } },
  ])('creates nothing when $reason', async ({ change, code }) => {
    const world = await setup();
    const encryption = await change(world);
    const { registration, failure } = await create(world, ...(encryption === undefined ? [] : [encryption]));
    expect(registration).toBeUndefined();
    // A refusal by Home arrives as the cause of the failed setup.
    expect([failure, readRefusalCause(failure)]).toContainEqual(expect.objectContaining({ code }));
    expect(await db.accountSignIn.count({ where: { accountId: world.accountId } })).toBe(0);
    expect((await db.managedMachine.findUniqueOrThrow({ where: { id: managedId } })).admittedInput).toEqual({});
  });

  it('a Restricted computer cannot create another one', async () => {
    const world = await setup();
    await db.machine.update({ where: { id: 'controller-1' }, data: { accessClass: 'restricted' } });
    await expect(create(world)).rejects.toMatchObject({ code: 'no_trusted_machine_online' });
  });
});

describe('creating a Restricted computer on a plain Account', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  async function createPlain() {
    const world = await setup('plain');
    const { registration, failure } = await create(world, null);
    if (!registration || !('kind' in registration) || registration.kind !== 'hosted-plain') throw new Error('Expected a registration', { cause: failure });
    runOn(world.guest);
    await updateMachineRegistration(() => ({}));
    const verified = await verifyHostedPlainBootstrapEnrollment({ registration, enrollment });
    if (verified.kind !== 'restricted-plain') throw new Error('Expected a Restricted sign-in');
    const register = () => registerAndPersistRestrictedBootstrapEnrollment({ verified, runtimeOrigin: 'http://localhost',
      serverId: configuration.activeServerId, machineDisplayName: 'My cloud computer', timeoutMs: () => 10_000 });
    const scope = readRestrictedMachineCredentialScope(registration.token);
    if (!scope) throw new Error('Expected a computer sign-in');
    const start = () => readRestrictedMachineStartup({ scope, machineId: registration.machineId, credentials: { token: registration.token, encryption: null } });
    return { ...world, registration, register, start };
  }

  it('needs no signature, starts again after a restart, and gets no keys once the Account is encrypted', async () => {
    const { accountId, guest, registration, register, start, encryptAccount } = await createPlain();
    const { machineId } = registration;
    for (const wrong of [
      { registration: { ...registration, machineId: 'another-computer' }, enrollment },
      { registration, enrollment: { ...enrollment, requestId: 'another-request' } },
    ]) {
      await expect(verifyHostedPlainBootstrapEnrollment(wrong)).rejects.toMatchObject({ code: 'AUTH_ENROLL_REMOTE_IDENTITY_MISMATCH' });
    }
    const app = await openHome();
    await expect(register()).resolves.toEqual({ machineId, encryptionType: 'tokenOnly' });
    // An interrupted start repeats itself.
    await expect(register()).resolves.toEqual({ machineId, encryptionType: 'tokenOnly' });
    expect(await db.machine.findUniqueOrThrow({ where: { id: machineId } })).toMatchObject({
      accessClass: 'restricted', installationBinding: null, installationDataEncryptionKey: null });
    await expectSignedXWingKey(machineId, guest);
    const { row, dataKey } = await start();
    expect(dataKey).toBeNull();
    expect(decodePlainMachineStoredContent(row.metadata!)).toMatchObject({ displayName: 'My cloud computer' });

    expect(await inTx(tx => readMachineInstallationRecipientInTx(tx, { machineId }))).toMatchObject({ status: 'available' });
    await expectPluginSwitches(app, accountId, registration.token);

    await encryptAccount();
    await expect(start()).rejects.toMatchObject({ code: 'machine_registration_sign_in_required' });
    expect(await inTx(tx => readMachineInstallationRecipientInTx(tx, { machineId }))).toEqual({ status: 'unavailable', reason: 'installation_unbound' });
  });

  it('becomes Full once its person signs in on it', async () => {
    const world = await createPlain();
    const app = await openHome();
    const { machineId } = await world.register();
    expect((await signInByHand(app, world, machineId)).started.accessClass).toBe('full');
  });

  it('does not register once the Account is encrypted', async () => {
    const { registration, register, encryptAccount } = await createPlain();
    await encryptAccount();
    await openHome();
    await expect(register()).rejects.toMatchObject({ response: { status: 400 } });
    expect(await db.machine.findUnique({ where: { id: registration.machineId } })).toBeNull();
  });

  it('creates nothing when the Home calls an Account plain whose keys this computer holds', async () => {
    const world = await setup('plain');
    const { registration, failure } = await create(world);
    expect(registration).toBeUndefined();
    expect(failure).toMatchObject({ code: 'account_mode_downgrade_unverified' });
    expect(await db.accountSignIn.count({ where: { accountId: world.accountId } })).toBe(0);
  });
});

describe('a computer somebody else makes for a member with an encrypted Account', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it.each([
    { road: 'one command that stays open', buffered: false },
    { road: 'one command to ask and one to wait', buffered: true },
  ])('starts with a restricted sign-in by itself, and stays the same computer once the member gives it full access ($road)', async ({ buffered }) => {
    const world = await setup();
    const { accountId, binding, contentRoot, controller: own, guest } = world;
    const managingPerson = await db.account.create({ data: { publicKey: 'managing-person', encryptionMode: 'plain' } });
    const teamController = { machineId: 'team-controller', installationId: 'team-installation' };
    await db.account.update({ where: { id: accountId }, data: { cloudMachineDefaultAccess: 'full' } });
    await db.managedMachine.update({ where: { id: managedId }, data: { custodianAccountId: managingPerson.id,
      controllerMachineId: teamController.machineId, controllerInstallationId: teamController.installationId, admittedInput: { enrollmentAccountId: accountId } } });
    const app = await openHome();
    const descriptor = { v: 1 as const, homeServerIdentityId: homeId, canonicalServerUrl: 'https://home.example.test', revision: 1,
      endpoints: [{ kind: 'https' as const, url: 'https://home.example.test' }] };
    const target = resolveHomeTargetFromDescriptor({ descriptor, authority: 'trusted_enrollment' });
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
      // Whether a sign-in may read them is the Home's decision.
      const authorization = new Headers(init?.headers).get('authorization');
      if (authorization) {
        const { pathname } = new URL(String(url));
        const answer = await app.inject({ method: 'GET', url: pathname, headers: { authorization } });
        if ([401, 403].includes(answer.statusCode)) return new Response(answer.body, { status: answer.statusCode });
      }
      return new Response(JSON.stringify({ features: {}, homeConnectionDescriptor: descriptor,
        capabilities: { ...CURRENT_HOME_CAPABILITIES, serverIdentity: { serverIdentityId: homeId } } }), { status: 200 });
    }));

    // The member's own computer: paired, encrypted, and signed in as itself.
    const ownToken = await auth.createToken(accountId, undefined, { kind: 'terminal', authority: 'account_automation', signIn: 'new' });
    await db.machine.update({ where: { id: 'controller-1' }, data: { signInId: (await auth.verifyToken(ownToken))!.signIn!.id } });
    const rotated = { type: 'rotatedContent' as const, contentRoot, recoveryLocator: Buffer.from(binding.ed25519Pk, 'base64url') };
    const ownRegistration = await readMachineRegistration();
    const managedMachine = { homeId, managedId };
    let guestRegistration: Awaited<ReturnType<typeof readMachineRegistration>> = {};
    vi.stubEnv('HAPPIER_AUTH_POLL_INTERVAL_MS', '1');
    const readCommandAnswer = async (command: () => Promise<void>) => {
      const lines: string[] = [];
      const pipe = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array, ...rest: unknown[]) => {
        lines.push(String(chunk));
        for (const done of rest) if (typeof done === 'function') done();
        return true;
      });
      try { await command(); } finally { pipe.mockRestore(); }
      return JSON.parse(lines.find(line => line.startsWith('{"kind":"remote_home_enrollment'))!);
    };
    const enrollGuest = async (answer: Omit<Parameters<typeof approveTerminalAuthRequest>[0], 'publicKey' | 'pairing' | 'target'>, signal?: AbortSignal) => {
      runOn(guest);
      await updateMachineRegistration(() => guestRegistration);
      const managedEnrollment = { homeId, managedId, requestId, expectedIntentRevision: 1, controller: teamController };
      const approve = async (request: Pick<RemoteTerminalEnrollmentPairingRequest, 'publicKey' | 'pairing'>) => {
        const waiting = await readMachineRegistration();
        runOn(own);
        await updateMachineRegistration(() => ownRegistration);
        try {
          await approveTerminalAuthRequest({ ...answer, publicKey: request.publicKey, pairing: request.pairing, target, supportsTokenOnly: true });
        } finally {
          runOn(guest);
          await updateMachineRegistration(() => waiting);
        }
      };
      try {
        if (!buffered) {
          return await runRemoteTerminalEnrollment({ target, timeoutMs: 10_000, pollIntervalMs: 1, machineDisplayName: 'Team computer', signal,
            managedEnrollment, onPairingRequest: approve });
        }
        const input = JSON.stringify({ homeTarget: { kind: 'descriptor', descriptor, authority: 'trusted_enrollment' }, managedEnrollment, machineDisplayName: 'Team computer' });
        const request = await readCommandAnswer(() => handleAuthRequest(['--json', '--remote-enrollment', '--home-target-stdin', '--managed-enrollment-stdin',
          '--server-url', descriptor.canonicalServerUrl, '--no-persist'], undefined, Readable.from([input])));
        await approve(request);
        return await readCommandAnswer(() => handleAuthWait(['--json', '--remote-enrollment', '--server', request.remoteProfileId, '--no-persist',
          '--public-key', request.publicKey], signal));
      } finally {
        guestRegistration = await readMachineRegistration();
      }
    };
    const stored = async () => await readStoredCredentialsForServerId(configuration.activeServerId);

    const unattended = { accountCredentials: { token: ownToken, encryption: rotated }, invocationAuthority: 'admitted_acquire' as const, admittedManagedMachine: managedMachine };
    // An answer with the Account key needs the person, whatever they chose for new computers.
    await expect(enrollGuest(unattended)).rejects.toMatchObject({ code: 'present_user_required' });
    expect(await db.machine.count({ where: { accountId } })).toBe(1);

    const first = await enrollGuest({ ...unattended, restrictedManagedMachine: managedMachine });
    expect(first).toMatchObject({ success: true, encryptionType: 'tokenOnly' });
    const { machineId } = first;
    const restricted = (await stored())!;
    expect(restricted.encryption).toBeNull();
    const scope = readRestrictedMachineCredentialScope(restricted.token)!;
    expect(scope).toMatchObject({ homeId, machineId, installationId: guest.facts.installationId });
    expect(await readConfirmedRestrictedMachineInstallation({ scope, token: restricted.token })).toMatchObject({ accountId, installation: guest.identity });
    expect((await readRestrictedMachineStartup({ credentials: restricted, scope, machineId })).dataKey).toHaveLength(32);
    const read = async (token: string) => (await app.inject({ method: 'GET', url: `/v1/machines/${machineId}`, headers: { authorization: `Bearer ${token}`,
      ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), [MACHINE_ACCESS_CLASS_READ_HEADER_V1]: '1' } })).json().machine;
    const row = await read(ownToken);
    // The member's devices recognize its keys, so they can start Sessions there.
    expect(readOwnMachineRecipientV1({ homeId, accountId, contentRoot, machine: { ...row,
      installationXWingPublicKey: row.installationXWingPublicKey ?? guest.facts.installationXWingPk } })).toMatchObject({ machineId });

    // The full sign-in fails to register: the computer keeps working with the one it has.
    const homeAdapter = axios.defaults.adapter;
    if (typeof homeAdapter !== 'function') throw new Error('Expected the Home adapter');
    const full = { accountCredentials: { token: ownToken, encryption: rotated } };
    axios.defaults.adapter = async config => {
      if (config.method === 'post' && String(config.url).endsWith('/v1/machines')) {
        throw new AxiosError('Refused', undefined, config, undefined, { data: { error: 'refused' }, status: 409, statusText: '', headers: {}, config });
      }
      return await homeAdapter(config);
    };
    await expect(enrollGuest(full)).rejects.toThrow();
    axios.defaults.adapter = homeAdapter;
    expect((await stored())?.token).toBe(restricted.token);
    expect((await readRestrictedMachineStartup({ credentials: restricted, scope, machineId })).dataKey).toHaveLength(32);

    // Stopped right after the new answer changed the signed keys, before anything was registered.
    const signedKeys = guestRegistration.installationBindingByMachineId?.[machineId];
    const registrationFile = resolveMachineRegistrationPath(configuration.serversDir, configuration.activeServerId);
    const stopping = new AbortController();
    Object.defineProperty(stopping.signal, 'aborted', { get: () => {
      const written = JSON.parse(readFileSync(registrationFile, 'utf8'));
      return written.machineId === machineId
        && JSON.stringify(written.installationBindingByMachineId?.[machineId]) !== JSON.stringify(signedKeys);
    } });
    stopping.signal.throwIfAborted = () => { if (stopping.signal.aborted) throw Object.assign(new Error('Stopped'), { code: 'AUTH_ENROLL_REMOTE_CANCELLED' }); };
    await expect(enrollGuest(full, stopping.signal)).rejects.toMatchObject({ code: 'AUTH_ENROLL_REMOTE_CANCELLED' });
    expect(guestRegistration.installationBindingByMachineId?.[machineId]).toEqual(signedKeys);
    expect((await readRestrictedMachineStartup({ credentials: restricted, scope, machineId })).dataKey).toHaveLength(32);

    expect(await enrollGuest(full)).toMatchObject({ success: true, machineId, encryptionType: 'dataKey' });
    expect((await stored())?.encryption).toMatchObject({ type: 'rotatedContent' });
    expect(await read((await stored())!.token)).toMatchObject({ id: machineId, accessClass: 'full' });
    expect((await db.managedMachine.findUniqueOrThrow({ where: { id: managedId } })).enrolledMachineId).toBe(machineId);
    expect(await db.machine.count({ where: { accountId } })).toBe(2);
  });
});
