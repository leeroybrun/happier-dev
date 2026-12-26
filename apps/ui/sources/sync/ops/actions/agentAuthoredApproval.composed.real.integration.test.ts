import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { normalizeActionsSettingsV1, setActionApprovalOverride } from '@happier-dev/protocol/actions/actionSettings';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { accountRoutes } from '../../../../../server/sources/app/api/routes/account/accountRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { registerAuthPingRoute } from '../../../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { changesRoutes } from '../../../../../server/sources/app/api/routes/changes/changesRoutes';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { getOrCreateServerIdentityId } from '../../../../../server/sources/app/serverIdentity/serverIdentity';
import { db } from '../../../../../server/sources/storage/db';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createAgentApprovalRequest, decideApprovalAsInbox, runActionAsAgentDocument } from '@/dev/testkit/harness/approvalInbox';
import { storage } from '@/sync/domains/state/storage';
import { setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { captureLazyActionAccountContext } from './actionAccountContext';
import { createDefaultActionExecutor } from './defaultActionExecutor';

vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock().module;
});

let database: LightSqliteHarness;
let app: ReturnType<typeof createAuthenticatedTestApp>;
let serverUrl: string;
beforeAll(async () => {
    database = await createLightSqliteHarness({ tempDirPrefix: 'happier-agent-document-approval-', initAuth: true, initEncrypt: true,
        env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', AUTH_REQUIRED_LOGIN_PROVIDERS: '' } });
    app = createAuthenticatedTestApp({ authentication: 'real' });
    registerAuthPingRoute(app); featuresRoutes(app); accountRoutes(app); changesRoutes(app); artifactsRoutes(app);
    serverUrl = await app.listen({ host: '127.0.0.1', port: 0 });
}, 180_000);
afterAll(async () => { await app?.close(); await database?.close(); });

// The Home listens for real: its sign-in check, routes, SQLite rows, saved Action policy and the approved effect are its own.
it.each(['html', 'board_button'] as const)('keeps an approval on the Home open when %s answers it, and runs it once for the person', async (document) => {
    const account = await db.account.create({ data: { encryptionMode: 'plain', name: 'Ada' } });
    const homes = await serveActionHomes({ homes: [{ key: 'home', serverUrl, accountId: account.id,
        serverIdentityId: await getOrCreateServerIdentityId(),
        credentials: { token: await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' }) } }],
        route: request => fetch(request.url, { method: request.method, headers: request.headers,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) });
    const serverId = homes.homes.home!.id;
    try {
        // The fixture supplied native storage and the first connection; from here every request reaches the real Home.
        setRuntimeFetch((input, init) => fetch(input, init));
        // The person switches approval decisions in the app to Ask, then to Allowed, through the app's Settings writer.
        const person = await captureLazyActionAccountContext(serverId);
        try {
            for (const approvalRequired of [true, false]) {
                await person.mutateRawSettings(raw => ({ ...raw, actionsSettingsV1: setActionApprovalOverride({
                    settings: normalizeActionsSettingsV1(raw.actionsSettingsV1), actionId: 'approval.request.decide', surface: 'ui', approvalRequired }) }));
            }
        } finally { person.dispose(); }
        await homes.restoreActiveConnection();
        await vi.waitFor(() => expect(storage.getState().settings.actionsSettingsV1)
            .toMatchObject({ approvalWaivedSurfaces: { 'approval.request.decide': ['ui'] } }), { timeout: 20_000 });

        const artifactId = await createAgentApprovalRequest({ serverId, actionId: 'account.name.set',
            actionInput: { name: 'Captain' }, actionRequestId: `rename-${account.id}`, defaultSessionId: 's1' });
        const read = () => createDefaultActionExecutor().execute('approval.request.get', { artifactId }, { surface: 'ui', serverId });
        const name = async () => (await db.account.findUniqueOrThrow({ where: { id: account.id } })).name;
        const before = await db.artifact.findUniqueOrThrow({ where: { id: artifactId } });

        for (const decision of ['approve', 'reject'] as const) {
            expect(await runActionAsAgentDocument({ document, serverId, accountId: account.id, sessionId: 's1',
                actionId: 'approval.request.decide', actionInput: { artifactId, decision } }))
                .toEqual(expect.stringContaining('present_user_required'));
        }
        expect(await read()).toMatchObject({ ok: true, result: { request: { status: 'open' } } });
        expect(await db.artifact.findUniqueOrThrow({ where: { id: artifactId } })).toEqual(before);
        expect(await name()).toBe('Ada');

        expect(await decideApprovalAsInbox(serverId, artifactId, 'approve'))
            .toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
        expect(await read()).toMatchObject({ ok: true, result: { request: { status: 'executed', decision: { kind: 'approve' } } } });
        expect(await name()).toBe('Captain');
    } finally {
        await homes.dispose();
    }
});
