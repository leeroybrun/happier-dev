import { randomBytes, randomUUID } from 'node:crypto';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import {
  formatRecoveryKey,
  parseRecoveryKey,
} from '@happier-dev/protocol/auth/recoveryKey';
import { sealProviderAccountUsageSnapshot } from '@happier-dev/protocol/connect/accountUsage';
import { sealConnectedServiceCredentialCiphertext } from '@happier-dev/protocol/connect/connectedServiceCipher';
import { ConnectedServiceQuotaGetResultV1Schema } from '@happier-dev/protocol/connect/providerAccountUsageHistory';
import { QualifiedConnectedAccountCredentialMutationSuccessV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import {
  AccountPqEnrollmentMutationResponseV1Schema,
  enrollAccountFromRecoverySecretV1,
} from '@happier-dev/protocol/crypto/accountPqEnrollment';
import {
  admitAccountWritePolicy,
  deriveAccountMachineKeyFromRecoverySecret,
} from '@happier-dev/protocol/crypto/accountScopedCipher';
import {
  projectSessionDisplayV1,
  sealSessionOwnerDisplayEnvelopeV1,
  sealSessionSharedDisplayEnvelopeV1Sync,
} from '@happier-dev/protocol/sessions/metadata/sessionDisplayEnvelopesV1';
import {
  encodeSessionOwnerMetadataEnvelopeV1,
  sealSessionOwnerMetadataEnvelopeV1,
} from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';

import { installRestoreRouteCommonModuleMocks } from '@/__tests__/routes/(app)/restore/restoreRouteTestHelpers';
import type { AccountContinuationIntent } from '@happier-dev/cli-common/accountService';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import {
  installLocalStorageMock,
  installWebLockManagerMock,
} from '@/auth/storage/tokenStorage.web.testHelpers';
import {
  configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
  installDisconnectedServerSocketBoundary,
} from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createBrowserResponse } from '@/dev/testkit/fixtures/browserResponse';
import { installPasswordKdfWorkerBoundary } from '@/dev/testkit/mocks/passwordKdfWorker';

import {
  createProviderAccountUsageRecordKey,
  createUsageSnapshot,
} from '../../../../../server/sources/app/api/routes/connect/providerAccountUsageTestkit';
import { registerApiRoutes } from '../../../../../server/sources/app/api/api';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { createHomeConnectionDescriptorContinuityStoreForServer } from '../../../../../server/sources/app/features/homeConnectionDescriptorContinuity';
import { auth as serverAuth } from '../../../../../server/sources/app/auth/auth';
import { db } from '../../../../../server/sources/storage/db';
import {
  createLightSqliteHarness,
  type LightSqliteHarness,
} from '../../../../../server/sources/testkit/lightSqliteHarness';

const navigation = vi.hoisted(() => ({
  dismissTo: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));
installTokenStorageWebPlatformMocks();
installRestoreRouteCommonModuleMocks({
  router: async () =>
    (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({
      router: navigation,
    }).module,
});
installDisconnectedServerSocketBoundary();

const { renderScreen } = await import('@/dev/testkit');
const { initializeAuthRouteRuntimeForTests } =
  await import('@/dev/testkit/harness/authRouteRuntimeHarness');
await initializeAuthRouteRuntimeForTests();
const { installRealActionExecutorModuleLoader } =
  await import('@/dev/testkit/harness/actionHomesHttpHarness');
const { restoreServerAccountForTest } =
  await import('@/dev/testkit/harness/serverAccountConnectionHarness');
const { AuthProvider, useAuth } = await import('@/auth/context/AuthContext');
const { accountDirectoryAuthClient, createVerifiedAccountServiceAuthority } =
  await import('@/auth/accountDirectory/accountDirectoryAuthClient');
const { authenticateSelectedAccountServiceWithKey } =
  await import('@/auth/accountDirectory/accountDirectoryKeyAuth');
const { authGetTokenAtEndpoint } = await import('@/auth/flows/getToken');
const { resolveHomeAuthenticationTarget } =
  await import('@/auth/flows/resolveHomeAuthenticationTarget');
const { withPasswordRecoveryEnvelope } =
  await import('@/auth/password/recoverPasswordEnvelopeSecret');
const { TokenStorage } = await import('@/auth/storage/tokenStorage');
const { prepareAccountRecoveryKeyRotation } =
  await import('@/components/settings/account/prepareAccountRecoveryKeyRotation');
const { encodeBase64 } = await import('@/encryption/base64');
const { enrollAccountPassword, prepareE2eeAccountPasswordEnroll } =
  await import('@/sync/api/auth/accountSecurity');
const { resetServerFeaturesClientForTests } =
  await import('@/sync/api/capabilities/serverFeaturesClient');
const { resolveAccountScopedCryptoMaterialFromCredentials } =
  await import('@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials');
const { adoptHomeProfile, setActiveServerId } =
  await import('@/sync/domains/server/serverProfiles');
const { storage } = await import('@/sync/domains/state/storage');
const { createServerFetchAtEndpoint } = await import('@/sync/http/client');
const { completeAccountServicePostAuth } =
  await import('@/sync/ops/accountDirectory/completeAccountServicePostAuth');
const { createFrontDoorActionExecute } =
  await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
const { getSyncSingleton } = await import('@/sync/runtime/getSyncSingleton');
const { disconnectActiveServerConnection } =
  await import('@/sync/runtime/orchestration/connectionManager');
const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
const RestoreScreen = (await import('@/app/(app)/restore/manual')).default;
const { AccountDirectoryKeyLoginForm } =
  await import('./AccountDirectoryKeyLoginForm');
const { AccountServiceContinuation } =
  await import('./AccountServiceContinuation');
const { completeEmailPasswordAuthentication } =
  await import('./emailPassword/completeEmailPasswordAuthentication');
const { E2eePasswordRecoveryScreen } =
  await import('./emailPassword/E2eePasswordRecoveryScreen');
const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
const { EmailPasswordAuthPanel } =
  await import('./emailPassword/EmailPasswordAuthPanel');

const homeUrl = 'https://rotated-sign-in.test';
const homeId = 'srv_rotated_sign_in';
const password = 'a genuinely long account password';
const replacementPassword = 'another genuinely long account password';
const oldSessionTitle = 'Session from before the key was replaced';
// Below the lane's 120 s test timeout, so a stopped sign-in reports what the Home answered.
const integrationTimeout = 60_000;
const refusals: string[] = [];

let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let disposeExecutor: (() => void) | undefined;
let disposeDevice: (() => void) | undefined;
let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;

beforeAll(async () => {
  database = await createLightSqliteHarness({
    tempDirPrefix: 'happier-rotated-sign-in-',
    initAuth: true,
    initEncrypt: true,
    initFiles: true,
    env: {
      AUTH_REQUIRED_LOGIN_PROVIDERS: '',
      AUTH_ANONYMOUS_SIGNUP_ENABLED: '1',
      HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED: '1',
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee',
      HAPPIER_PUBLIC_SERVER_URL: homeUrl,
      HAPPIER_CANONICAL_SERVER_URL: homeUrl,
      HAPPIER_SERVER_IDENTITY_ID: homeId,
    },
  });
  app = createAuthenticatedTestApp({ authentication: 'real' });
  // Every route a Home serves, wired as startServer does, so no reader meets a route only this test lacks.
  registerApiRoutes(app, {
    homeConnectionDescriptorContinuityStore: createHomeConnectionDescriptorContinuityStoreForServer(process.env),
  });
  await app.ready();
  disposeExecutor = await installRealActionExecutorModuleLoader();
});

afterEach(async () => {
  await screen?.unmount();
  screen = undefined;
  await disconnectActiveServerConnection();
  disposeDevice?.();
  disposeDevice = undefined;
});
afterAll(async () => {
  disposeExecutor?.();
  await app?.close();
  await database?.close();
});

// Only HTTP and device storage are adapted: routes, proofs, SQLite, Auth and Sync are the real ones.
const requestRealHome: NonNullable<
  Parameters<typeof setRuntimeFetch>[0]
> = async (input, init) => {
  init?.signal?.throwIfAborted();
  const url = new URL(String(input));
  if (url.origin !== homeUrl)
    return Response.json({ error: 'unavailable' }, { status: 503 });
  const result = await app.inject({
    method: (init?.method ?? 'GET') as
      | 'GET'
      | 'HEAD'
      | 'POST'
      | 'PATCH'
      | 'PUT'
      | 'DELETE',
    url: url.pathname + url.search,
    headers: Object.fromEntries(new Headers(init?.headers)),
    ...(init?.body ? { payload: String(init.body) } : {}),
  });
  if (result.statusCode >= 400) refusals.push(`${init?.method ?? 'GET'} ${url.pathname} ${result.statusCode} ${result.body.slice(0, 200)}`);
  init?.signal?.throwIfAborted();
  const headers = new Headers();
  for (const [name, value] of Object.entries(result.headers)) {
    for (const field of Array.isArray(value) ? value : [value])
      if (field !== undefined) headers.append(name, String(field));
  }
  return createBrowserResponse(
    new Uint8Array(result.rawPayload),
    result.statusCode,
    headers,
  );
};

/** A device that has never seen this Account: empty storage, with only the Home saved. */
async function openNewDevice() {
  disposeDevice?.();
  const localStorage = installLocalStorageMock();
  const locks = installWebLockManagerMock();
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { origin: homeUrl, hostname: new URL(homeUrl).hostname },
  }));
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: () => ({ id: '', textContent: '' }),
    head: { appendChild: () => {} },
  });
  installPasswordKdfWorkerBoundary();
  disposeDevice = () => {
    locks.restore();
    localStorage.restore();
    vi.unstubAllGlobals();
  };
  resetServerFeaturesClientForTests();
  setRuntimeFetch(requestRealHome);
  const home = await adoptHomeProfile({
    descriptor: {
      v: 1,
      homeServerIdentityId: homeId,
      canonicalServerUrl: homeUrl,
      revision: 1,
      endpoints: [{ kind: 'https', url: homeUrl }],
    },
    source: 'manual',
    descriptorAuthority: 'current_connection_observation',
  });
  await setActiveServerId(home.id, { scope: 'device' });
  expect(
    await TokenStorage.getCredentialsForServerUrl(homeUrl, {
      serverId: homeId,
    }),
  ).toBeNull();
}

const requestFor = (credentials: AuthCredentials | null) =>
  createServerFetchAtEndpoint({
    endpointUrl: homeUrl,
    serverId: homeId,
    credentials,
  });

/** Content a person stored before their Account had post-quantum keys: only the original content key opens it. */
async function storeOlderContent(
  accountId: string,
  credentials: AuthCredentials,
) {
  const writePolicy = admitAccountWritePolicy({
    mode: 'e2ee',
    accountScopedWriteV2At: null,
  });
  const material =
    resolveAccountScopedCryptoMaterialFromCredentials(credentials);

  const ownerMetadata = {
    v: 1 as const,
    workspace: { name: oldSessionTitle, path: '/workspace/older' },
  };
  const sharedMetadata = {
    v: 1 as const,
    summary: { text: 'Shared title', updatedAt: 1 },
  };
  const display = projectSessionDisplayV1({ ownerMetadata, sharedMetadata });
  const shared = sealSessionSharedDisplayEnvelopeV1Sync({
    sessionMode: 'plain',
    display: display.shared,
  });
  const owner = sealSessionOwnerDisplayEnvelopeV1({
    accountMode: 'e2ee',
    display: display.owner!,
    material,
    writePolicy,
    randomBytes,
  });
  if (!shared.ok || !owner.ok)
    throw new Error('Expected Session display envelopes');
  const { id: sessionId } = await db.session.create({
    data: {
      accountId,
      tag: randomUUID(),
      encryptionMode: 'plain',
      metadata: JSON.stringify(sharedMetadata),
      metadataVersion: 1,
      metadataLayoutVersion: 1,
      ownerMetadata: encodeSessionOwnerMetadataEnvelopeV1(
        sealSessionOwnerMetadataEnvelopeV1({
          ownerMetadata,
          material,
          writePolicy,
          randomBytes,
        }),
      ),
      displayProjectionV1: JSON.stringify({
        v: 1,
        metadataLayoutVersion: 1,
        sourceMetadataVersion: 1,
        shared: shared.envelope,
        owner: owner.envelope,
      }),
    },
  });

  const post = async (path: string, value: unknown) => {
    const response = await requestFor(credentials)(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    return (await response.json()) as unknown;
  };
  const connectedAccountId = randomUUID();
  const ref = {
    service: {
      pluginId: 'example.connected-accounts',
      localId: 'novel-service',
    },
    accountId: connectedAccountId,
  };
  const now = Date.now();
  const snapshot = createUsageSnapshot({
    fetchedAt: now - 20,
    recordKey: createProviderAccountUsageRecordKey({
      accountSubjectId: connectedAccountId,
    }),
  });
  const { credentialRevision } =
    QualifiedConnectedAccountCredentialMutationSuccessV4Schema.parse(
      await post('/v4/connect/qualified/credential', {
        ref,
        authenticationModeId: 'api-key',
        expectedCredentialRevision: null,
        content: {
          t: 'encrypted',
          c: sealConnectedServiceCredentialCiphertext({
            writePolicy,
            material,
            randomBytes,
            payload: { token: 'older credential' },
          }),
        },
        metadata: {
          scopes: [],
          providerIdentity: { accountId: connectedAccountId },
        },
      }),
    );
  const source = { ref, bindingKind: 'account' as const };
  await post('/v4/connect/qualified/provider-account-usage', {
    source,
    expectedCredentialRevision: credentialRevision,
    expectedConfigurationRevision: null,
    recordId: snapshot.recordId,
    recordKey: snapshot.recordKey,
    payloadMode: 'sealed_account_scoped_v1',
    status: 'ok',
    sealedPayload: sealProviderAccountUsageSnapshot({
      snapshot,
      material,
      randomBytes,
      writePolicy,
    }),
    fetchedAt: snapshot.fetchedAtMs,
    staleAfterMs: snapshot.staleAfterMs,
  });
  return {
    sessionId,
    observedAtMs: snapshot.observedAtMs,
    usage: {
      source,
      projection: {
        range: { startAtMs: now - 25, endAtMs: now },
        resolution: 'accepted_observations' as const,
      },
    },
  };
}

/** Create an Account, store content, connect a password, then replace the recovery key as Settings does. */
async function createAccountWithReplacedKey() {
  refusals.length = 0;
  await openNewDevice();
  const secret = randomBytes(32);
  const originalContentKey = encodeBase64(
    deriveAccountMachineKeyFromRecoverySecret(secret),
    'base64url',
  );
  const bearer = await authGetTokenAtEndpoint({
    endpointUrl: homeUrl,
    serverId: homeId,
    serverIdentityId: homeId,
    secret,
  });
  const credentials: AuthCredentials = {
    token: bearer.token,
    secret: encodeBase64(secret, 'base64url'),
  };
  const accountId = (await serverAuth.verifyToken(credentials.token))!.userId;
  const request = requestFor(credentials);
  const older = await storeOlderContent(accountId, credentials);
  await enrollAccountFromRecoverySecretV1({
    homeId,
    accountId,
    recoverySecret: secret,
    randomBytes,
    credentialIsCurrent: async () => true,
    mutate: async (body) => {
      const response = await request('/v1/account/encryption', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(response.status, 'signed Account enrollment').toBe(200);
      return AccountPqEnrollmentMutationResponseV1Schema.parse(
        await response.json(),
      );
    },
  });

  // Mail delivery is the one external step: the mailbox is already verified for this Account.
  const email = `${accountId.toLowerCase()}@example.test`;
  await db.accountEmail.create({
    data: { accountId, address: email, normalizedEmail: email },
  });
  await enrollAccountPassword(
    request,
    await prepareE2eeAccountPasswordEnroll(request, {
      accountId,
      email,
      normalizedNativeEmail: email,
      secret,
      newPassword: password,
      expectedAudience: { origin: homeUrl, serverIdentityId: homeId },
    }),
  );

  const replacement = await withPasswordRecoveryEnvelope(
    { request: requestFor(null), readAddress: () => null, email, password },
    async (unlocked) => {
      const prepared = await prepareAccountRecoveryKeyRotation({
        request,
        accountId,
        homeId,
        homeOrigin: homeUrl,
        currentBackup: formatRecoveryKey(unlocked.secret, unlocked.locator),
        password: {
          authKey: unlocked.authKey,
          wrappingKey: unlocked.wrappingKey,
          kdf: unlocked.kdf,
        },
      });
      expect(await prepared.commit()).toBe(true);
      return prepared.backup;
    },
  );
  expect(
    await serverAuth.verifyToken(credentials.token),
    'replacing the key signs every device out',
  ).toBeNull();
  return {
    accountId,
    email,
    newRecoveryKey: replacement,
    originalContentKey,
    older,
  };
}
type ReplacedKeyAccount = Awaited<
  ReturnType<typeof createAccountWithReplacedKey>
>;

const describeScreen = () => JSON.stringify({ text: screen?.getTextContent(), refusals });

async function typeRecoveryKey(recoveryKey: string) {
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(
        screen!.findByTestId('restore-manual-secret-input'),
        describeScreen(),
      ).not.toBeNull();
    },
    { timeout: integrationTimeout },
  );
  await act(async () => {
    screen!.changeTextByTestId('restore-manual-secret-input', recoveryKey);
  });
  await screen!.pressByTestIdAsync('restore-manual-submit');
}

async function signInAtHomeWithKey(account: ReplacedKeyAccount) {
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <RestoreScreen />
    </AuthProvider>,
  );
  await typeRecoveryKey(account.newRecoveryKey);
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(
        navigation.dismissTo,
        describeScreen(),
      ).toHaveBeenCalledWith('/');
    },
    { timeout: integrationTimeout },
  );
}

async function signInAtHomeWithPassword(account: ReplacedKeyAccount) {
  const target = resolveHomeAuthenticationTarget({
    kind: 'saved_profile',
    profileRef: homeId,
  })!;
  const completed = vi.fn();
  const HomePasswordSignIn = () => {
    const auth = useAuth();
    return (
      <EmailPasswordAuthPanel
        target={target}
        recoveryTarget={homeId}
        action="login"
        mode="keyed"
        onBack={() => {}}
        onAuthenticated={async (outcome) => {
          await completeEmailPasswordAuthentication({
            outcome,
            target: { serverUrl: homeUrl, serverId: target.serverId },
            loginWithCredentials: auth.loginWithCredentials,
            onCompleted: completed,
          });
        }}
      />
    );
  };
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <HomePasswordSignIn />
    </AuthProvider>,
  );
  await act(async () => {
    screen!.changeTextByTestId('email-password-email', account.email);
  });
  await act(async () => {
    screen!.changeTextByTestId('email-password-password', password);
  });
  await screen.pressByTestIdAsync('email-password-submit');
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(completed, describeScreen()).toHaveBeenCalled();
    },
    { timeout: integrationTimeout },
  );
}

async function discoverService() {
  const discovered =
    await accountDirectoryAuthClient.discoverAuthenticationMethods({
      endpointUrl: homeUrl,
      expectedServerIdentityId: homeId,
    });
  if (discovered.kind !== 'supported_account_service')
    throw new Error(
      `Expected an Account Service: ${JSON.stringify(discovered.kind)}`,
    );
  return createVerifiedAccountServiceAuthority(discovered);
}
const enterOwnHome: AccountContinuationIntent = {
  kind: 'enter',
  target: { kind: 'automatic' },
};

async function expectHomeEntered(onResult: ReturnType<typeof vi.fn>) {
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(
        onResult.mock.lastCall?.[0],
        JSON.stringify({ result: onResult.mock.lastCall?.[0], refusals }),
      ).toMatchObject({ kind: 'home_entered', homeServerIdentityId: homeId });
    },
    { timeout: integrationTimeout },
  );
}

async function signInAtServiceWithKey(account: ReplacedKeyAccount) {
  const onResult = vi.fn();
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <AccountDirectoryKeyLoginForm
        service={await discoverService()}
        serviceName="Service"
        intent={enterOwnHome}
        onBack={() => {}}
        onResult={onResult}
      />
    </AuthProvider>,
  );
  await typeRecoveryKey(account.newRecoveryKey);
  await expectHomeEntered(onResult);
}

async function signInAtServiceWithPassword(account: ReplacedKeyAccount) {
  const onResult = vi.fn();
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <AccountDirectoryKeyLoginForm
        service={await discoverService()}
        serviceName="Service"
        mode="password"
        password={{ login: null, view: 'sign_in' }}
        intent={enterOwnHome}
        onBack={() => {}}
        onResult={onResult}
      />
    </AuthProvider>,
  );
  await act(async () => {
    screen!.changeTextByTestId('account-service-password-email', account.email);
  });
  await act(async () => {
    screen!.changeTextByTestId('account-service-password-password', password);
  });
  await screen.pressByTestIdAsync('account-service-password-submit');
  await expectHomeEntered(onResult);
}

/** A service sign-in that holds no key (for example through a provider) asks for the recovery key to open the Home. */
async function signInAtServiceThenEnterKey(account: ReplacedKeyAccount) {
  const parsed = parseRecoveryKey(account.newRecoveryKey);
  if (!parsed.ok) throw new Error('Expected the replacement recovery key');
  const service = await discoverService();
  const outcome = await authenticateSelectedAccountServiceWithKey({
    service,
    secret: parsed.bytes,
    locator: parsed.locator,
  });
  if (outcome.kind !== 'authenticated')
    throw new Error(`Expected a service session: ${outcome.kind}`);
  outcome.session.takeKeyAuthSecret()?.fill(0);
  const input = {
    service,
    session: outcome.session,
    credentialTokenDigest: outcome.credentialTokenDigest,
    intent: enterOwnHome,
  };
  const asked = await completeAccountServicePostAuth(input);
  expect(asked, JSON.stringify({ asked, refusals })).toMatchObject({
    kind: 'home_material_required',
    reason: 'missing_material',
  });
  const onResult = vi.fn();
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <AccountServiceContinuation
        input={input}
        result={asked}
        onResult={onResult}
        onBack={() => {}}
      />
    </AuthProvider>,
  );
  await typeRecoveryKey(account.newRecoveryKey);
  await expectHomeEntered(onResult);
}

async function recoverPasswordWithKey(account: ReplacedKeyAccount) {
  screen = await renderScreen(
    <AuthProvider initialCredentials={null}>
      <E2eePasswordRecoveryScreen homeTarget={homeId} />
    </AuthProvider>,
  );
  await typeRecoveryKey(account.newRecoveryKey);
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(
        screen!.findByTestId('e2ee-password-recovery-password'),
        describeScreen(),
      ).not.toBeNull();
    },
    { timeout: integrationTimeout },
  );
  await act(async () => {
    screen!.changeTextByTestId(
      'e2ee-password-recovery-password',
      replacementPassword,
    );
  });
  await act(async () => {
    screen!.changeTextByTestId(
      'e2ee-password-recovery-confirm',
      replacementPassword,
    );
  });
  await act(async () => {
    await screen!.findAllByType(RoundButton).find(button => button.props.title === 'settingsAccount.nativePassword.setNewPassword')!.props.action();
  });
  await vi.waitFor(
    async () => {
      await act(async () => {});
      expect(
        await TokenStorage.getCredentialsForServerUrl(homeUrl, {
          serverId: homeId,
        }),
        describeScreen(),
      ).not.toBeNull();
    },
    { timeout: integrationTimeout },
  );
}

const shownSessionTitle = (account: ReplacedKeyAccount) =>
  storage.getState().sessionListRowsByServerId[homeId]?.[
    account.older.sessionId
  ]?.metadata?.name;

/** The list shows a Session before its encrypted title is open; wait for the title as a person would. */
async function readSessionTitle(account: ReplacedKeyAccount) {
  await vi
    .waitFor(
      async () => {
        await act(async () => {});
        expect(shownSessionTitle(account)).toBeDefined();
      },
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  return shownSessionTitle(account);
}

/** Reopen the app with exactly what the sign-in saved, and read what the person stored before. */
async function readOlderContent(
  account: ReplacedKeyAccount,
  credentials: AuthCredentials,
) {
  await screen?.unmount();
  screen = undefined;
  const mounted = await restoreServerAccountForTest({
    serverUrl: homeUrl,
    serverIdentityId: homeId,
    credentials,
    configureSocket:
      configureConnectedServerSocketBoundaryWithoutInitialCurrentness,
    request: requestRealHome,
  });
  try {
    await getSyncSingleton().refreshSessions({
      awaitSessionListHydration: true,
    });
    const sessionTitle = await readSessionTitle(account);
    const execute = createFrontDoorActionExecute(undefined, {
      connectedServiceQuotaReadOptions: { includePendingWork: false },
    });
    const usage = await execute(
      'connectedServices.quota.get',
      account.older.usage,
      { surface: 'ui', serverId: homeId, expectedAccountId: account.accountId },
    );
    return {
      sessionTitle,
      usageObservedAtMs: usage.ok
        ? ConnectedServiceQuotaGetResultV1Schema.parse(usage.result).pageFacts
            ?.resetWitness?.observedAtMs
        : usage.errorCode,
    };
  } finally {
    await mounted.dispose();
    setRuntimeFetch(requestRealHome);
  }
}

it.each([
  ['the recovery key at their Home', 'disabled', signInAtHomeWithKey],
  ['a password at their Home', 'disabled', signInAtHomeWithPassword],
  [
    'a forgotten password and the recovery key',
    'disabled',
    recoverPasswordWithKey,
  ],
  [
    'the recovery key on a server that is both Account Service and Home',
    'self',
    signInAtServiceWithKey,
  ],
  [
    'a password on a server that is both Account Service and Home',
    'self',
    signInAtServiceWithPassword,
  ],
  [
    'the recovery key asked for after a keyless Account Service sign-in',
    'self',
    signInAtServiceThenEnterKey,
  ],
] as const)(
  'opens content from before the key was replaced after signing in on another device with %s',
  async (_label, serviceMode, signIn) => {
    database.resetEnv({ HAPPIER_AUTH_SIGN_IN_SERVICE_MODE: serviceMode });
    navigation.dismissTo.mockClear();
    const account = await createAccountWithReplacedKey();
    const accounts = await db.account.count();
    await openNewDevice();

    await signIn(account);

    const saved = await TokenStorage.getCredentialsForServerUrl(homeUrl, {
      serverId: homeId,
    });
    expect(await serverAuth.verifyToken(saved!.token)).toMatchObject({
      userId: account.accountId,
    });
    expect(await db.account.count(), 'no second Account').toBe(accounts);
    // Session titles and usage can also open through the Home's recovery history. Other readers,
    // such as an encryption mode change, have only this saved key.
    expect(saved).toMatchObject({
      legacyContentKey: account.originalContentKey,
    });
    expect(await readOlderContent(account, saved!)).toEqual({
      sessionTitle: oldSessionTitle,
      usageObservedAtMs: account.older.observedAtMs,
    });
  },
);

it('signing in again restores the original content key on a device that saved the new key without it', async () => {
  database.resetEnv({ HAPPIER_AUTH_SIGN_IN_SERVICE_MODE: 'disabled' });
  navigation.dismissTo.mockClear();
  const account = await createAccountWithReplacedKey();
  await openNewDevice();
  await signInAtHomeWithKey(account);
  const { legacyContentKey: _original, ...damaged } =
    (await TokenStorage.getCredentialsForServerUrl(homeUrl, {
      serverId: homeId,
    })) as Extract<AuthCredentials, { secret: string }>;

  navigation.dismissTo.mockClear();
  await openNewDevice();
  await TokenStorage.setCredentialsForServerUrl(
    homeUrl,
    { serverId: homeId },
    damaged,
  );
  await signInAtHomeWithKey(account);
  const repaired = await TokenStorage.getCredentialsForServerUrl(homeUrl, {
    serverId: homeId,
  });
  expect(repaired).toMatchObject({
    legacyContentKey: account.originalContentKey,
  });
  expect(await readOlderContent(account, repaired!)).toEqual({
    sessionTitle: oldSessionTitle,
    usageObservedAtMs: account.older.observedAtMs,
  });
});
