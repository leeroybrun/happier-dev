import { createServer } from 'node:http';
import { setImmediate } from 'node:timers/promises';
import type { AddressInfo } from 'node:net';
import axios from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { createAccountScopedCryptoMaterialSnapshotV1 } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import type { AutomationEventDeclarationReleaseV1, PluginMachineMaterializationRefV1 } from '@happier-dev/protocol';
import { encodeBase64, encrypt } from '@/api/encryption';
import { admitProviderSessionFollowSource } from '@/session/external/admitProviderSessionFollowSource';
import { createSessionNotificationContextFixture } from '@/testkit/backends/sessionFixtures';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { createAutomationEventAdoptedDefinitionSetHostV1 } from '@/plugins/runtime/automations/automationEventAdoptedDefinitionSetHost';
import { readProjectAccountRowsObservation } from '@/workspaces/projectAccountRows';
import { projectAccountRowsReadHttpResponse } from '@/workspaces/projectAccountRows.testkit';
import { acquireRequesterAccountEncryptionCurrentness, peekObservedAccountEncryptionCurrentness } from './accountEncryptionCurrentnessObservation';
import { runWithServerHttpBaseUrl } from './serverHttpBaseUrl';
import { ACP_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { NOTIFICATION_CHANNELS_ROUTE_V1 } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { PROFILE_ROWS_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { PROFILE_TRANSFER_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { PROVIDER_CONNECTIONS_ROWS_ROUTE_V1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { createCliAcpCatalogStore } from '@/agent/acp/catalog/acpCatalogStore';
import { createCliProviderConnectionsStore } from '@/providers/settings/catalogStore';
import { createCliMcpServerStore } from '@/settings/mcp/mcpServerStore';
import { createCliNotificationChannelStore } from '@/settings/notifications/notificationChannelStore';
import { createCliProfileStore } from '@/settings/profiles/profileStore';
import { resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';

/**
 * P03 R3: read-only consumers borrow the held Account encryption observation.
 * HTTP is the only boundary; the real observation, socket channel and readers run.
 */
async function heldObservationFixture() {
    const channel = await createRequesterCurrentnessSocketHarness();
    const secret = new Uint8Array(32).fill(9);
    const accountId = 'r3-read-consumer-account';
    const token = `header.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const fingerprint = convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(
        createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } }).contentPublicKeyFingerprint);
    let currentness: AccountEncryptionCurrentnessResponse = { mode: 'e2ee', version: 1, signingKeyFingerprint: 'signing-current',
        contentKeyFingerprint: fingerprint, updatedAt: 1 };
    const modeReads = { currentness: 0, mode: 0 };
    const sessionId = 'running-terminal-session';
    const rawSession = {
        ...createSessionNotificationContextFixture(sessionId),
        encryptionMode: 'e2ee' as const,
        dataEncryptionKey: null,
        metadata: encodeBase64(encrypt(secret, 'legacy', { machineId: 'machine', flavor: 'claude' })),
    };
    let sessionReadsWhileDisconnected = 0;
    const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', chunk => chunks.push(chunk));
        request.on('end', () => {
            const reply = (status: number, body: unknown) => {
                response.statusCode = status;
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify(body));
            };
            const url = request.url ?? '';
            if (url === '/v1/account/encryption/currentness') { modeReads.currentness++; return reply(200, currentness); }
            if (url === '/v1/account/encryption') { modeReads.mode++; return reply(200, { mode: currentness.mode, updatedAt: currentness.updatedAt }); }
            if (request.method === 'GET') {
                if (url === `/v2/sessions/${sessionId}`) {
                    if (!channel.clients.some(client => client.connected)) {
                        sessionReadsWhileDisconnected++;
                        return reply(503, { error: 'offline' });
                    }
                    return reply(200, { session: rawSession });
                }
                if ([ACP_CATALOG_ROWS_ROUTE_V1, MCP_SERVER_CATALOG_ROWS_ROUTE_V1, NOTIFICATION_CHANNELS_ROUTE_V1,
                    PROVIDER_CONNECTIONS_ROWS_ROUTE_V1].some(route => url === route)) {
                    return reply(200, { status: 'deleted', revision: 1 });
                }
                if (url === PROFILE_ROWS_ROUTE_V1) return reply(200, {
                    status: 'listed', rows: [], nextCursor: null, complete: true, referenceGuardRevision: 'absent',
                    transferControl: { status: 'absent' }, diagnostics: [],
                });
                if (url === PROFILE_TRANSFER_ROUTE_V1) return reply(200, { status: 'absent' });
                if (url === PROFILE_ROWS_ROUTE_V1 + '/reference-guard') return reply(200, { status: 'ready', revision: 'absent' });
                if (url === '/v2/account/settings') return reply(200, { content: null, version: 0 });
            }
            if (url.startsWith('/v1/account/project-rows')) {
                const result = projectAccountRowsReadHttpResponse([], url, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
                return reply(result.status, result.data);
            }
            return reply(404, { error: 'not_found' });
        });
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const holder = acquireRequesterAccountEncryptionCurrentness({ accountId, token, serverBaseUrl: base });
    await holder.read();
    return {
        base, accountId, channel, sessionId,
        sessionReadsWhileDisconnected: () => sessionReadsWhileDisconnected,
        credentials: { token, encryption: { type: 'legacy' as const, secret } },
        modeReads: () => ({ ...modeReads }),
        subscribeWitness: holder.subscribeWitness,
        setCurrentness: (change: Pick<AccountEncryptionCurrentnessResponse, 'version' | 'updatedAt'>) => {
            currentness = { ...currentness, ...change };
        },
        async close() {
            await holder.dispose();
            await channel.close();
            server.closeAllConnections();
            await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        },
    };
}

let close: (() => Promise<void>) | null = null;
afterEach(async () => { await close?.(); close = null; });

it('peeks the held Account encryption mode for its exact bearer without making a network read', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    const scope = { token: fixture.credentials.token, serverBaseUrl: fixture.base };
    const before = fixture.modeReads();
    expect(peekObservedAccountEncryptionCurrentness(scope)).toMatchObject({ mode: 'e2ee' });
    expect(peekObservedAccountEncryptionCurrentness({ ...scope, token: `${scope.token}-different-credential` })).toBeNull();
    expect(fixture.modeReads()).toEqual(before);
    await fixture.close();
    close = null;
    expect(peekObservedAccountEncryptionCurrentness(scope)).toBeNull();
});

it('reconciles an installed encryption witness subscriber after reconnect without a Session read or push', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    const observed: (AccountEncryptionCurrentnessResponse | null)[] = [];
    const release = fixture.subscribeWitness(witness => { observed.push(witness); });
    const http = vi.spyOn(axios, 'get');
    try {
        expect(observed.at(-1)).toMatchObject({ version: 1, updatedAt: 1 });
        const before = fixture.modeReads();
        await fixture.channel.disconnect();
        expect(observed.at(-1)).toBeNull();
        fixture.setCurrentness({ version: 2, updatedAt: 2 });

        // The user-scoped connection carries future pushes, but sends no initial witness on reconnect.
        await fixture.channel.reconnect();
        await expect.poll(() => observed.at(-1)).toMatchObject({ version: 2, updatedAt: 2 });
        expect(fixture.modeReads()).toEqual({ currentness: before.currentness + 1, mode: before.mode });

        release();
        await fixture.channel.disconnect();
        http.mockClear();
        await fixture.channel.reconnect();
        expect(http.mock.calls.map(([url]) => url)).not.toContain(`${fixture.base}/v1/account/encryption/currentness`);
    } finally { release(); http.mockRestore(); }
});

it('admits a waiting native terminal follow when the Account channel reconnects', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    await fixture.channel.disconnect();
    const request = {
        credentials: fixture.credentials,
        sessionId: fixture.sessionId,
        agentId: 'claude',
        machineId: 'machine',
        remoteSessionId: '33333333-3333-3333-3333-333333333333',
        source: { kind: 'claudeConfig' },
        signal: new AbortController().signal,
        waitForAccountReconnect: true,
    } as const;
    let settled = false;
    const follow = runWithServerHttpBaseUrl(fixture.base, () => admitProviderSessionFollowSource(request));
    void follow.finally(() => { settled = true; });
    await setImmediate();
    expect(settled).toBe(false);
    await fixture.channel.reconnect();
    await expect(follow).resolves.toMatchObject({ ok: true, session: { remoteSessionId: request.remoteSessionId } });
    expect(fixture.sessionReadsWhileDisconnected()).toBe(0);
});

it('refreshes an adopted Automation definition set 21 times without an Account mode HTTP read', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    const caller = { pluginId: 'com.acme.github', machineId: 'machine-current', materializationId: 'materialization-current' } as const satisfies PluginMachineMaterializationRefV1;
    const eventDeclarationRelease = { release: { pluginId: caller.pluginId, version: '1.0.0' },
        archiveDigestSha256: `sha256:${'a'.repeat(64)}` } as const satisfies AutomationEventDeclarationReleaseV1;
    const owner = createAutomationEventAdoptedDefinitionSetHostV1({
        credentials: fixture.credentials, caller, occurrenceId: 'occurrence-current',
        sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-current', installSource: 'archive' },
        transport: { kind: 'checkpointedPull' }, occurrenceSignal: new AbortController().signal,
        isOccurrenceCurrent: () => true, revalidateCallerMaterialization: async () => true, revalidateCallerOccurrence: async () => true,
        readStoredDefinitions: async () => ({ kind: 'page', revision: '7', eventDeclarationRelease, definitions: [], nextCursor: null }),
    });
    const before = fixture.modeReads();
    for (let index = 0; index < 21; index += 1) {
        await expect(runWithServerHttpBaseUrl(fixture.base, () => owner.refresh())).resolves.toMatchObject({ revision: '7' });
    }
    const after = fixture.modeReads();
    expect({ currentness: after.currentness - before.currentness, mode: after.mode - before.mode }).toEqual({ currentness: 0, mode: 0 });
});

it('reads Project rows for attribution 10 times without an Account mode HTTP read', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    const before = fixture.modeReads();
    for (let index = 0; index < 10; index += 1) {
        await runWithServerHttpBaseUrl(fixture.base, () => readProjectAccountRowsObservation({
            credentials: fixture.credentials, serverId: 'home-r3', selection: { kinds: ['workspace-ref'] },
        }));
    }
    const after = fixture.modeReads();
    expect({ currentness: after.currentness - before.currentness, mode: after.mode - before.mode }).toEqual({ currentness: 0, mode: 0 });
});

it('publishes catalog reads with held identity and without an Account mode HTTP read', async () => {
    const fixture = await heldObservationFixture();
    close = fixture.close;
    const { base, credentials } = fixture;
    try {
        await runWithServerHttpBaseUrl(base, async () => {
            setActiveAccountSettingsSnapshot({ source: 'network', settings: accountSettingsParse({}), rawSettings: {},
                settingsVersion: 0, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey: resolveAccountSettingsScopeKey(credentials) });
            const noop = async () => {};
            const reads = {
                acp: () => createCliAcpCatalogStore({ credentials }).readCatalog(),
                mcp: () => createCliMcpServerStore({ credentials }).readCatalog(noop),
                notifications: () => createCliNotificationChannelStore({ credentials }).readNotificationChannelCatalog(noop),
                providers: () => createCliProviderConnectionsStore({ credentials }).readCatalog({ onReadyBeforeCleanup: noop }),
                profiles: () => createCliProfileStore({ credentials }).readProfileCatalog(),
            };
            const counts: Record<string, number> = {};
            for (const [catalog, read] of Object.entries(reads)) {
                const before = fixture.modeReads().currentness;
                await expect(read()).resolves.toMatchObject({ status: 'ready' });
                counts[catalog] = fixture.modeReads().currentness - before;
            }
            expect(counts).toEqual({ acp: 0, mcp: 0, notifications: 0, providers: 0, profiles: 0 });
        });
    } finally {
        resetActiveAccountSettingsSnapshotForTests();
    }
});
