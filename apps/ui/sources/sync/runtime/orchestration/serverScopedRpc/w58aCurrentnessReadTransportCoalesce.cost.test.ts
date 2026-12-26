import { afterEach, describe, expect, it } from 'vitest';

import { createDeferred, standardCleanup } from '@/dev/testkit';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createPlainSessionCurrentProjectionRecordFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createSessionReadBatchHttpBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import {
    fetchAccountEncryptionIdentity,
    invalidateAccountEncryptionModeCache,
} from '@/sync/api/account/apiAccountEncryptionMode';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { refreshSessionListProjection, type SessionReadInFlightEntry } from '@/sync/engine/sessions/listProjectionRead';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import {
    createServerRequestForExplicitServerScope,
    runWithServerRequestAuthorityForServerAccountScope,
} from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { createOperationAccountCurrentnessSource } from '@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope';
import { readSessionSnapshotsForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { captureUiUsageQueryAccountContext } from '@/sync/api/account/usageQueryResource';

let home: Awaited<ReturnType<typeof serveAccountHomes>> | undefined;

afterEach(async () => {
    standardCleanup();
    invalidateAccountEncryptionModeCache();
    retireActiveServerAccountScopeLifetime();
    await home?.dispose();
    home = undefined;
});

describe('W58-A readTransport currentness coalescing cost contract', () => {
    it('coalesces readSessionSnapshotsForAuthority and refreshSessionListProjection with concurrent readTransport identity reads (2 -> 1 HTTP GET)', async () => {
        let snapBatchServed = createDeferred<void>();
        const boundary = createSessionReadBatchHttpBoundary(async (request) => {
            if (request.path === '/v2/sessions/s-snap') {
                snapBatchServed.resolve();
                return Response.json({
                    session: createPlainSessionCurrentProjectionRecordFixture({ id: 's-snap', metadataVersion: 1 }),
                });
            }
            if (request.path === '/v2/sessions/s-list') {
                return Response.json({
                    session: createPlainSessionCurrentProjectionRecordFixture({ id: 's-list', metadataVersion: 1 }),
                });
            }
            return undefined;
        });

        home = await serveAccountHomes({
            homes: [{ key: 'a', serverUrl: 'https://w58a-read-transport-coalesce.test', accountId: 'account-a' }],
            route: (request) => boundary.handle(request),
        });

        const server = home.homes.a!;
        publishAppliedActiveServerSnapshot({ serverId: server.id, serverUrl: server.serverUrl, generation: 0 });
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const credentials = (await TokenStorage.getCredentialsForServerUrl(server.serverUrl))!;
        const context = captureUiUsageQueryAccountContext(credentials)!;

        // Explicit request with NO bound socket observation (simulating cold boot / background Home / post-withdrawal)
        // while keeping the canonical authority.readTransport attached.
        const rawRequest = createServerRequestForExplicitServerScope({
            serverUrl: server.serverUrl,
            token: credentials.token,
            serverId: server.id,
            credentials,
        });

        // 1) readSessionSnapshotsForAuthority + concurrent fetchAccountEncryptionIdentity sharing authority.readTransport
        await runWithServerRequestAuthorityForServerAccountScope(
            { scope: context.accountLifetime.scope, activeRequest: rawRequest },
            async (authority) => {
                expect(authority.readTransport).toBeDefined();
                const readTransport = authority.readTransport!;
                invalidateAccountEncryptionModeCache({ serverId: server.id, reason: 'transport-withdrawal' });

                const gate = createDeferred<void>();
                snapBatchServed = createDeferred<void>();
                let currentnessCalls = 0;
                const gatedReadTransport: typeof readTransport = {
                    ...readTransport,
                    read: async (path, init, options, consume) => {
                        if (path === '/v1/account/encryption/currentness') {
                            currentnessCalls += 1;
                            await gate.promise;
                            return await consume(Response.json(createPlainAccountEncryptionCurrentnessFixture()));
                        }
                        return await readTransport.read(path, init, options, consume);
                    },
                };
                const gatedAuthority: typeof authority = {
                    ...authority,
                    readTransport: gatedReadTransport,
                    request: async (path, init, options) => {
                        if (path === '/v1/account/encryption/currentness') {
                            currentnessCalls += 1;
                            await gate.promise;
                            return Response.json(createPlainAccountEncryptionCurrentnessFixture());
                        }
                        return await rawRequest(path, init, options);
                    },
                };

                const pIdentity = fetchAccountEncryptionIdentity(credentials, {
                    readTransport: gatedReadTransport,
                    usage: 'identity',
                });
                const pSnapshots = readSessionSnapshotsForAuthority({
                    authority: gatedAuthority,
                    sessionIds: ['s-snap'],
                    includeTurns: false,
                });

                // Hold the currentness gate until the batch read completes and snapshot opening reaches currentness.read().
                await snapBatchServed.promise;
                await new Promise((resolve) => setTimeout(resolve, 25));
                gate.resolve();

                const [identity, snapshots] = await Promise.all([pIdentity, pSnapshots]);
                expect(identity.mode).toBe('plain');
                expect(snapshots.get('s-snap')?.ok).toBe(true);
                expect(currentnessCalls).toBe(1);
            },
        );

        // 2) refreshSessionListProjection + concurrent fetchAccountEncryptionIdentity sharing readTransport
        await runWithServerRequestAuthorityForServerAccountScope(
            { scope: context.accountLifetime.scope, activeRequest: rawRequest },
            async (authority) => {
                expect(authority.readTransport).toBeDefined();
                const readTransport = authority.readTransport!;
                invalidateAccountEncryptionModeCache({ serverId: server.id, reason: 'transport-withdrawal' });

                const gate = createDeferred<void>();
                let currentnessCalls = 0;
                const gatedReadTransport: typeof readTransport = {
                    ...readTransport,
                    read: async (path, init, options, consume) => {
                        if (path === '/v1/account/encryption/currentness') {
                            currentnessCalls += 1;
                            await gate.promise;
                            return await consume(Response.json(createPlainAccountEncryptionCurrentnessFixture()));
                        }
                        return await readTransport.read(path, init, options, consume);
                    },
                };
                const gatedAuthority: typeof authority = {
                    ...authority,
                    readTransport: gatedReadTransport,
                    request: async (path, init, options) => {
                        if (path === '/v1/account/encryption/currentness') {
                            currentnessCalls += 1;
                            await gate.promise;
                            return Response.json(createPlainAccountEncryptionCurrentnessFixture());
                        }
                        return await rawRequest(path, init, options);
                    },
                };

                const pendingReads = new Map<string, SessionReadInFlightEntry>();
                const currentness = createOperationAccountCurrentnessSource({
                    credentials, request: gatedAuthority.request, readTransport: gatedReadTransport, serverId: server.id,
                });
                const projectionStartedCurrentness = createDeferred<void>();
                const pIdentity = fetchAccountEncryptionIdentity(credentials, {
                    readTransport: gatedReadTransport,
                    usage: 'identity',
                });
                const pProjection = refreshSessionListProjection({
                    serverId: server.id,
                    sessionId: 's-list',
                    accountId: 'account-a',
                    pendingReads,
                    currentnessSource: {
                        ...currentness,
                        read: () => {
                            const pending = currentness.read();
                            projectionStartedCurrentness.resolve();
                            return pending;
                        },
                    },
                    isScopeCurrent: () => true,
                    read: {
                        authority: gatedAuthority,
                        activeReadTransport: gatedReadTransport,
                        activeCredentials: credentials,
                        activeEncryption: authority.context.encryption,
                        activeRequest: gatedAuthority.request,
                        sessionDataKeys: new Map(),
                        sessionDataKeyEnvelopes: new Map(),
                        applySessions: () => {},
                    },
                    retireSession: () => {},
                    deferHydration: () => {},
                });

                try {
                    const joined = await Promise.race([
                        projectionStartedCurrentness.promise.then(() => true),
                        pProjection.then(() => false),
                    ]);
                    gate.resolve();
                    await Promise.all([pIdentity, pProjection]);
                    expect(joined).toBe(true);
                    expect(currentnessCalls).toBe(1);
                } finally {
                    gate.resolve();
                    currentness.dispose();
                }
            },
        );
    });
});
