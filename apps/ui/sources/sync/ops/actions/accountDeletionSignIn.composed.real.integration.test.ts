import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ACCOUNT_ERASURE_PREVIEW_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountErasureReview';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { registerAccountErasureRoute } from '../../../../../server/sources/app/api/routes/auth/registerAccountErasureRoute';
import { registerAuthPingRoute } from '../../../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { changesRoutes } from '../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { resolveLegacyServiceAccountTokenIdentityFields } from '../../../../../server/sources/app/api/routes/connect/qualifiedConnectedAccounts/identity';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { machinesRoutes } from '../../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { getOrCreateServerIdentityId } from '../../../../../server/sources/app/serverIdentity/serverIdentity';
import { auth } from '../../../../../server/sources/app/auth/auth';
import { db } from '../../../../../server/sources/storage/db';
import { normalizeActionExecuteResult } from '../../../../../cli/src/cli/commands/session/shared/normalizeActionExecuteResult';
import { withConfiguredDaemonTestHome } from '../../../../../cli/src/daemon/testkit/fakeDaemonLifecycle.testkit';
import { decodeStoredCredentials, encodeStoredCredentials } from '../../../../../cli/src/persistence';
import { createCliAccountLifecycleAction } from '../../../../../cli/src/session/actions/cliActionDeps/accountLifecycle';
import { createCliActionExecutorFromCredentials } from '../../../../../cli/src/session/actions/createCliActionExecutorFromCredentials';
import * as machineRpc from '../../../../../cli/src/session/transport/rpc/machineRpc';
import type { AuthContextType } from '@/auth/context/AuthContext';
import { getCurrentAuth, setCurrentAuth } from '@/auth/context/currentAuth';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { decideApprovalAsInbox } from '@/dev/testkit/harness/approvalInbox';
import { setRuntimeFetch } from '@/utils/system/runtimeFetch';

let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let serverUrl: string;
let homeId: string;
beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'happier-account-deletion-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '' } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    app.decorate('disconnectAccountSockets', () => undefined);
    registerAuthPingRoute(app); featuresRoutes(app); accountRoutes(app); changesRoutes(app); artifactsRoutes(app); machinesRoutes(app);
    registerAccountErasureRoute(app);
    homeId = await getOrCreateServerIdentityId();
    serverUrl = await app.listen({ host: '127.0.0.1', port: 0 });
}, 180_000);
afterAll(async () => { await app?.close(); await database?.close(); });
afterEach(() => { vi.restoreAllMocks(); });

/** `terminal` is a paired CLI, `account` a recovery-key CLI sign-in. `unbound` is an `account` sign-in no Machine uses. */
type CliSignIn = 'terminal' | 'account' | 'unbound';

/**
 * The Home's sign-in issuer, guards, preview, deletion and rows are real, and so are the CLI's deletion, request and refusal text.
 * The Machine's answer to a revoke call is the process boundary. Account, Machine, binding and connected-account rows are written here.
 */
async function withConnectedAccount(signIn: CliSignIn, run: (journey: Readonly<{
    accountId: string; token: string; appToken: string; credentials: NonNullable<ReturnType<typeof decodeStoredCredentials>>;
    revoke: { calls: () => number };
    accountRows: () => Promise<Readonly<{ accounts: number; connected: number }>>;
    deleteInCli: () => Promise<ReturnType<typeof normalizeActionExecuteResult>>;
}>) => Promise<void>) {
    const account = await db.account.create({ data: { encryptionMode: 'plain', name: 'Ada' } });
    const machine = await db.machine.create({ data: { id: randomUUID(), accountId: account.id, installationId: randomUUID(),
        metadata: encodePlainMachineStoredContent({ host: 'studio', platform: 'linux', happyCliVersion: 'test',
            homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
        dataEncryptionKey: new Uint8Array(Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')) } });
    await db.serviceAccountToken.create({ data: { accountId: account.id, vendor: 'antigravity', profileId: 'work',
        ...resolveLegacyServiceAccountTokenIdentityFields({ serviceId: 'antigravity', profileId: 'work', credentialKind: 'oauth' }),
        token: Buffer.from('sealed-fixture'), metadata: { v: 2, format: 'account_scoped_v1', kind: 'oauth',
            credentialRevision: 'csr_1123456789ABCDEFGHJKMNPQRS', providerEmail: 'ada@example.test' } } });
    const token = await auth.createToken(account.id, undefined, signIn === 'terminal'
        ? { kind: 'terminal', authority: 'account_automation', signIn: 'new' }
        : { kind: 'account', authority: 'present_user', signIn: 'new' });
    if (signIn !== 'unbound') {
        const signInId = (await auth.verifyToken(token))?.signIn?.id;
        if (!signInId) throw new Error('The CLI must have a recorded sign-in');
        await db.machine.update({ where: { id: machine.id }, data: { signInId } });
    }
    const credentials = decodeStoredCredentials(encodeStoredCredentials({ encryption: null, token }));
    if (!credentials) throw new Error('The CLI must use a stored sign-in');
    const accountRows = async () => ({ accounts: await db.account.count({ where: { id: account.id } }),
        connected: await db.serviceAccountToken.count({ where: { accountId: account.id } }) });
    const rpc = vi.spyOn(machineRpc, 'callMachineRpc').mockImplementation(async call => {
        // The provider is asked while the Account still exists.
        expect(await accountRows()).toEqual({ accounts: 1, connected: 1 });
        return { status: 'remoteOnly', remoteStatus: 'remoteRevoked',
            account: (call.request as { command: { account: unknown } }).command.account };
    });
    await withConfiguredDaemonTestHome({ prefix: 'happier-account-deletion-cli-', env: { HAPPIER_SERVER_URL: serverUrl, HAPPIER_WEBAPP_URL: serverUrl } }, async () => {
        await run({ accountId: account.id, token, credentials, accountRows, revoke: { calls: () => rpc.mock.calls.length },
            appToken: await auth.createToken(account.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' }),
            deleteInCli: async () => normalizeActionExecuteResult(await createCliAccountLifecycleAction({ credentials, serverId: homeId,
                serverHttpBaseUrl: () => serverUrl, retireLocalSignIn: async () => undefined })({ actionId: 'account.delete',
                input: { serverId: homeId, accountId: account.id },
                context: { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' } } }) as never) });
    });
}

const readErasureBlocked = async (token: string) => {
    const response = await fetch(`${serverUrl}${ACCOUNT_ERASURE_PREVIEW_HTTP_PATH_V1}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
    return (await response.json() as { erasureBlocked?: boolean }).erasureBlocked;
};

describe('deleting an Account that has a connected OAuth account', () => {
    it.each(['terminal', 'account'] as const)('keeps the provider connection when a Machine-bound CLI (%s) is refused', async signIn => {
        await withConnectedAccount(signIn, async ({ token, appToken, accountRows, revoke, deleteInCli }) => {
            const refusal = await deleteInCli();
            expect(revoke.calls()).toBe(0);
            expect(await accountRows()).toEqual({ accounts: 1, connected: 1 });
            expect(refusal).toMatchObject({ ok: false, errorCode: 'present_user_required', effectAttempted: false,
                errorMessage: expect.stringContaining('Open Settings → Account → Delete account in the Happier app') });
            expect(JSON.stringify(refusal)).not.toContain('manualRevokeNotice');
            expect(await readErasureBlocked(token)).toBe(true);
            expect(await readErasureBlocked(appToken)).toBe(false);
        });
    });

    it('revokes the provider connection, then deletes, from a CLI sign-in no Machine uses', async () => {
        await withConnectedAccount('unbound', async ({ accountRows, revoke, deleteInCli }) => {
            expect(await deleteInCli()).toEqual({ ok: true, data: { status: 'deleted', unconfirmedExternalSteps: [] } });
            expect(revoke.calls()).toBe(1);
            expect(await accountRows()).toEqual({ accounts: 0, connected: 0 });
        });
    });

    it.each(['terminal', 'account'] as const)('still lets a Machine-bound CLI (%s) ask, and the person deletes by approving in the app', async signIn => {
        await withConnectedAccount(signIn, async ({ accountId, appToken, credentials, accountRows }) => {
            const homes = await serveActionHomes({ homes: [{ key: 'home', serverUrl, accountId, serverIdentityId: homeId, credentials: { token: appToken } }],
                route: request => fetch(request.url, { method: request.method, headers: request.headers,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) });
            const previousAuth = getCurrentAuth();
            try {
                setRuntimeFetch((input, init) => fetch(input, init));
                const offered = await createCliActionExecutorFromCredentials({ credentials, readCredentials: async () => credentials,
                    externalActionClient: true, serverId: homeId, serverIdentityId: homeId, serverApiUrl: serverUrl })
                    .execute('account.delete', { serverId: homeId, accountId }, { surface: 'cli', authority: 'present_user',
                        actionRequestId: randomUUID(), runtimeAccountId: accountId, serverId: homeId, serverIdentityId: homeId });
                if (!offered.ok) throw new Error(`The CLI request was refused: ${JSON.stringify(offered)}`);
                const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(offered.result);
                expect(await accountRows()).toEqual({ accounts: 1, connected: 1 });
                // The mounted Auth provider owns local sign-out; the deletion it wraps is real.
                const logout: AuthContextType['logout'] = async options => { await options?.beforeMutation?.(); return { kind: 'completed' }; };
                setCurrentAuth({ logout } as AuthContextType);
                await decideApprovalAsInbox(homes.homes.home!.id, artifactId, 'approve');
                expect(await accountRows()).toEqual({ accounts: 0, connected: 0 });
            } finally { setCurrentAuth(previousAuth); await homes.dispose(); }
        });
    // The first case loads the app's executor, which the approval harness imports lazily: 119.3 s on a cold nl1 worker, 1-13 s once loaded.
    }, 300_000);
});
