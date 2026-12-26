import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { authGetTokenAtEndpoint } from '@/auth/flows/getToken';
import { installTokenStorageWebPlatformMocks } from '@/auth/storage/tokenStorage.testHelpers';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { createBrowserResponse } from '@/dev/testkit/fixtures/browserResponse';
import { encodeBase64 } from '@/encryption/base64';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';

import { accountRoutes } from '../../../../server/sources/app/api/routes/account/accountRoutes';
import { authRoutes } from '../../../../server/sources/app/api/routes/auth/authRoutes';
import { getOrCreateServerIdentityId } from '../../../../server/sources/app/serverIdentity/serverIdentity';
import { featuresRoutes } from '../../../../server/sources/app/api/routes/features/featuresRoutes';
import { createAuthenticatedTestApp } from '../../../../server/sources/app/api/testkit/sqliteFastify';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../server/sources/testkit/lightSqliteHarness';
import { resolveScopedAccountEncryption } from './scopedAccountEncryption';

installTokenStorageWebPlatformMocks();

const homeUrl = 'https://unchanged-account-encryption.test';
const currentnessPath = '/v1/account/encryption/currentness';
let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let locks: ReturnType<typeof installWebLockManagerMock>;

beforeAll(async () => {
    locks = installWebLockManagerMock();
    database = await createLightSqliteHarness({
        tempDirPrefix: 'happier-unchanged-account-encryption-', initAuth: true, initEncrypt: true, initFiles: true,
        env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '', AUTH_ANONYMOUS_SIGNUP_ENABLED: '1', HAPPIER_PUBLIC_SERVER_URL: homeUrl,
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee' },
    });
    await getOrCreateServerIdentityId();
    app = createAuthenticatedTestApp({ authentication: 'real' });
    authRoutes(app);
    accountRoutes(app);
    featuresRoutes(app);
    await app.ready();
});

afterAll(async () => {
    resetRuntimeFetch();
    invalidateAccountEncryptionModeCache();
    await app?.close();
    await database?.close();
    locks?.restore();
});

it('keeps the Account keys open when the Home answers that nothing changed', async () => {
    const currentnessAnswers: { status: number; bytes: number }[] = [];
    // Only the wire is adapted. The Home's own route decides between 200 and 304.
    setRuntimeFetch(async (input, init) => {
        const url = new URL(String(input));
        const answer = await app.inject({
            method: (init?.method ?? 'GET') as 'GET' | 'POST',
            url: url.pathname + url.search,
            headers: Object.fromEntries(new Headers(init?.headers)),
            ...(init?.body ? { payload: String(init.body) } : {}),
        });
        if (url.pathname === currentnessPath) {
            currentnessAnswers.push({ status: answer.statusCode, bytes: answer.rawPayload.length });
        }
        const headers = new Headers();
        for (const [name, value] of Object.entries(answer.headers)) {
            for (const field of Array.isArray(value) ? value : [value]) {
                if (field !== undefined) headers.append(name, String(field));
            }
        }
        return createBrowserResponse(new Uint8Array(answer.rawPayload), answer.statusCode, headers);
    });
    const secret = randomBytes(32);
    const home = await upsertServerProfile({ serverUrl: homeUrl });
    const { token } = await authGetTokenAtEndpoint({ endpointUrl: homeUrl, serverId: home.id, secret });
    const credentials = { token, secret: encodeBase64(secret, 'base64url') };
    const resolve = () => resolveScopedAccountEncryption({ serverId: home.id, serverUrl: homeUrl, credentials });

    const encryption = await resolve();
    if (!encryption) throw new Error('Expected the Account encryption keys');
    expect(currentnessAnswers.map(answer => answer.status)).toEqual([200]);

    invalidateAccountEncryptionModeCache({ serverId: home.id });
    const revalidated = await resolve();

    expect(currentnessAnswers).toEqual([{ status: 200, bytes: expect.any(Number) }, { status: 304, bytes: 0 }]);
    expect(revalidated === encryption).toBe(true);
});
