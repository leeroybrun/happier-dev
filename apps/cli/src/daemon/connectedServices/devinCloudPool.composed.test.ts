import axios from 'axios';
import { expect, it, vi } from 'vitest';
import type { AgentSessionRuntimeContext } from '@happier-dev/plugin-sdk/agents/runtime';
import type { HttpService } from '@happier-dev/plugin-sdk/http';
import {
    QualifiedConnectedAccountCredentialSnapshotV4Schema,
    QualifiedConnectedAccountGroupV4Schema,
    QualifiedConnectedAccountListResponseV4Schema,
    QualifiedConnectedAccountRefSchema,
} from '@happier-dev/protocol';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { ConnectedPurposeCatalogV1Schema } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from './accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { ConnectedServiceBindingsV2IngressSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { parseQualifiedConnectedAccountV4StructuredQueryValue } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4QueryCodec';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';

import { captureSessionLaunchControlMetadata, createSessionMetadata } from '@/agent/runtime/createSessionMetadata';
import { HAPPIER_SESSION_CONNECTED_SERVICES_BINDINGS_ENV_KEY } from '@/agent/runtime/sessionConnectedServicesBindingsEnv';
import type { Metadata } from '@/api/types';
import { ConnectedServiceCredentialHttpClient } from '@/api/client/connectedServiceCredentialApi';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createRequesterConnectedAccountPurposeBindingRuntime } from './purposeBindings/createRequesterConnectedAccountPurposeBindingRuntime';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from './requestAuth/prepareConnectedAccountRequestAuthForSpawn';

const service = { pluginId: 'happier.agent.devin', localId: 'devin-cloud-account' };
const serviceKey = buildQualifiedPluginContributionKey(service);
const purpose = { consumer: { pluginId: 'happier.agent.devin', localId: 'devin' }, purpose: 'devin-rest' };
const person = 'fixture-person';
const revision = 'csr_aaaaaaaaaaaaaaaaaaaaaa';
const serverHttpBaseUrl = 'https://devin-cloud-pool.fixture.test';
const token = `e30.${Buffer.from(JSON.stringify({ sub: person })).toString('base64url')}.fixture`;
const credentials = { token, encryption: null, credentialProvenance: 'stored_session' as const };

it('keeps a cloud Session on its chosen pool from the start, past a refused account, to the reopening', async () => {
    // What the Home and Devin hold survives the restart; everything opened below doesn't.
    let pool = QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId: 'chosen-pool' }, incarnation: 'chosen-pool-1',
        displayName: 'Devin keys', policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, autoSwitch: true },
        activeConnectedAccountId: 'first-key', generation: 1, runtimeStateRevision: 1, state: {}, createdAt: 1, updatedAt: 1,
        members: ['first-key', 'second-key'].map((connectedAccountId, index) => ({ v: 1, connectedAccountId, priority: index + 1,
            enabled: true, state: {}, createdAt: 1, updatedAt: 1 })) });
    const accepted: { key: string; text: string }[] = [];
    let refusedKey: string | null = null;
    const homeHttp = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        const request = new URL(String(url), serverHttpBaseUrl);
        expect(config?.headers?.Authorization).toBe(`Bearer ${token}`);
        switch (request.pathname) {
            case '/v1/account/encryption':
                return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
            case '/v1/account/encryption/currentness':
                return { status: 200, data: { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
            case '/v4/connect/qualified/configuration':
                return { status: 404, data: null };
            case '/v4/connect/qualified/group':
                return { status: 200, data: { group: pool } };
            case '/v4/connect/qualified/accounts':
                return { status: 200, data: QualifiedConnectedAccountListResponseV4Schema.parse({ service,
                    accounts: ['first-key', 'second-key', 'saved-default'].map(accountId => ({ ref: { service, accountId }, status: 'connected',
                        authenticationModeId: 'token', revisionSemantics: 'revisioned', credentialRevision: revision, configurationReady: true,
                        configurationRevision: null, scopes: [] })) }) };
            case '/v4/connect/qualified/credential': {
                const ref = parseQualifiedConnectedAccountV4StructuredQueryValue(QualifiedConnectedAccountRefSchema, request.searchParams.get('ref'));
                return { status: 200, data: QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({ ref, authenticationModeId: 'token',
                    revisionSemantics: 'revisioned', credentialRevision: revision, configurationRevision: null, metadata: { scopes: [] },
                    content: { t: 'plain', v: { v: 1, values: { token: ref.accountId, organizationId: 'org' } } } }) };
            }
            default:
                throw new Error(`Unexpected Home path ${request.pathname}`);
        }
    });
    const requestDevin: HttpService['request'] = async input => {
        const key = String(input.headers?.authorization).replace(/^Bearer /u, '');
        const reply = (status: number, body: unknown) => ({ status, headers: {}, finalUrl: input.url, body: new TextEncoder().encode(JSON.stringify(body)) });
        if (key === refusedKey) return reply(401, {});
        if (input.method === 'POST') {
            if (!(input.body instanceof Uint8Array)) throw new Error('Expected encoded JSON request body');
            const body = JSON.parse(new TextDecoder().decode(input.body));
            const text = body.prompt ?? body.message;
            if (typeof text !== 'string') throw new Error('Expected a submitted prompt');
            accepted.push({ key, text });
        }
        if (input.url.includes('/messages') && input.method === 'GET') {
            const createdAt = Math.floor(Date.now() / 1000);
            return reply(200, { has_next_page: false, end_cursor: null, items: accepted.flatMap(({ text }, index) => [
                { event_id: `prompt-${index + 1}`, source: 'user', origin: 'api', message: text, created_at: createdAt },
                { event_id: `reply-${index + 1}`, source: 'devin', message: `Reply ${index + 1}`, created_at: createdAt },
            ]) });
        }
        return reply(200, { session_id: 'devin-session', org_id: 'org', url: 'https://app.devin.ai/sessions/devin-session', status: 'running',
            status_detail: 'waiting_for_user', acus_consumed: 0, pull_requests: [] });
    };

    /** One lifetime of the daemon and the Session's process. */
    const openSession = async (bindings: unknown, saved?: Readonly<Pick<Metadata, 'runtimeDescriptorV1'>>) => {
        const operationContext = createInvocationSavedSecretOperationContextV1({ credentials, serverHttpBaseUrl, isCurrent: async () => true,
            snapshot: { settings: accountSettingsParse({}), settingsVersion: 1, loadedAtMs: 1, source: 'network', settingsSecretsReadKeys: [],
                scopeKey: resolveAccountSettingsScopeKeyForToken(token),
                // The person's saved choice for the cloud differs, so falling back to it shows.
                connectedPurposeCatalog: { status: 'ready', revision: 1, record: { key: 'purposes', value: ConnectedPurposeCatalogV1Schema.parse({
                    v: 1, bindings: [{ purpose, target: { kind: 'account', account: { service, accountId: 'saved-default' } } }] }) } } } });
        const runtime = await createAdmittedPluginRuntimeFixture({ runtimeOptions: { pluginIds: [service.pluginId] } });
        const accountApi = new ConnectedServiceCredentialHttpClient(credentials);
        const { purposes } = createRequesterConnectedAccountPurposeBindingRuntime({ operationContext, accountId: person,
            serverId: 'srv_devin_fixture', machineId: 'machine', reloadController: runtime.controller,
            getAccountEncryptionMode: options => accountApi.getAccountEncryptionMode(options), isCurrent: async () => true,
            resolveQualifiedConnectedAccountV4Support: () => 'advertised', allowNativeAccountCredentials: false });
        const registration = runtime.registry.agentRuntimesByAgentId.get('devin');
        const snapshot = resolveQualifiedPurposeBindingSnapshotForAgentSpawn({ agentId: 'devin', contributions: runtime.registry.contributes,
            sessionSource: 'cloud', bindings: ConnectedServiceBindingsV2IngressSchema.parse(bindings) });
        if (!registration || !snapshot) throw new Error('Expected the admitted Devin Cloud declaration');
        const bound = purposes.activatePurposeBindings({ subject: { kind: 'session', sessionId: 'happier-session' }, ...snapshot });
        const signal = new AbortController().signal;
        const services = await runtime.registry.createAgentInvocationServices!({ pluginId: registration.pluginId,
            pluginVersion: registration.pluginVersion, agentId: registration.agentId, occurrenceId: registration.occurrenceId,
            correlationId: 'happier-session', cwd: runtime.happyHomeDir, signal, isOccurrenceCurrent: registration.isCurrent,
            connectedAccountsOwner: purposes.owner, exactPurposeBindingSubjectId: bound.subjectId });
        // The daemon's part: it moves the Home's pool on. startDaemonSessionControlRuntime.runtimeCatalog.integration.test.ts runs the real one.
        const refreshRuntimeAuth = vi.fn(async (_request: unknown) => {
            pool = { ...pool, activeConnectedAccountId: 'second-key', generation: pool.generation + 1 };
            return { status: 'unavailable', reason: 'runtime_auth_adapter_unavailable' };
        });
        const context = { signal, services: { ...services, http: { ...services.http, request: requestDevin } },
            session: { id: 'happier-session', services: { auth: { services: { refreshRuntimeAuth } } } } } as unknown as AgentSessionRuntimeContext;
        const sessions = (await registration.createRuntime({ signal })).sessions;
        const runtimeDescriptorV1 = saved?.runtimeDescriptorV1 ?? sessions?.resolveCloudSourceDescriptor?.({ kind: 'environment', selection: { savedEnvironmentId: 'org/fixture/repo' } });
        if (!sessions || !runtimeDescriptorV1) throw new Error('Expected the Devin Cloud descriptor');
        const session = await sessions.open({ ...(saved ? { kind: 'resume', providerSessionId: 'devin-session' } : { kind: 'create' }), sessionId: 'happier-session',
            cwd: runtime.happyHomeDir, sessionDirectoryKind: 'managed', connectedAccounts: [], runtimeDescriptorV1 }, context);
        return { refreshRuntimeAuth, runtimeDescriptorV1,
            readBinding: () => services.connectedAccounts.getBinding('devin-rest', { signal }),
            send: (id: string) => session.send({ inputIds: [id], input: { text: id }, delivery: { kind: 'newTurn', turnId: id } }),
            read: () => session.readCloudTranscript!({ after: null, signal }),
            async stop() { await session.dispose(); bound.dispose(); await runtime.dispose(); } };
    };

    try {
        // The App's draft sends the pool itself, without one of its accounts.
        const chosen = { v: 2, bindingsByServiceId: { [serviceKey]: { source: 'connected', selection: 'group', groupId: 'chosen-pool' } } };
        const first = await openSession(chosen);
        const metadata = createSessionMetadata({ flavor: 'devin', machineId: 'machine', directory: '/managed', startedBy: 'daemon',
            hostProcessStartTimeMs: 1, runtimeDescriptorV1: first.runtimeDescriptorV1, launchControlMetadata: captureSessionLaunchControlMetadata({
                explicitEnvironment: { [HAPPIER_SESSION_CONNECTED_SERVICES_BINDINGS_ENV_KEY]: JSON.stringify(chosen) }, processEnvironment: {} }),
        } as Parameters<typeof createSessionMetadata>[0]).metadata;
        const savedAtHome = JSON.stringify(metadata);
        try {
            await expect(first.send('message one')).resolves.toEqual({ status: 'admitted' });
            await expect(first.read()).resolves.toMatchObject({ status: 'replay', terminalTurn: { kind: 'turn-complete', turnId: 'message one' },
                events: expect.arrayContaining([expect.objectContaining({ role: 'assistant', text: 'Reply 1' })]) });
            refusedKey = 'first-key';
            await expect(first.send('message lost')).resolves.toMatchObject({ status: 'rejected' });
            expect(first.refreshRuntimeAuth).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ classification: expect.objectContaining({
                kind: 'auth_expired', serviceId: serviceKey, profileId: 'first-key', groupId: 'chosen-pool', groupGeneration: 1 }) }), expect.anything());
            await expect(first.send('message two')).resolves.toEqual({ status: 'admitted' });
        } finally { await first.stop(); }

        const saved = JSON.parse(savedAtHome) as Metadata;
        const reopened = await openSession(saved.connectedServices, saved);
        try {
            await expect(reopened.readBinding()).resolves.toMatchObject({ account: { accountId: 'second-key' }, target: { kind: 'group', displayName: 'Devin keys' } });
            await expect(reopened.send('message three')).resolves.toEqual({ status: 'admitted' });
            await expect(reopened.read()).resolves.toMatchObject({ status: 'replay', terminalTurn: { kind: 'turn-complete', turnId: 'message three' } });
            expect(reopened.refreshRuntimeAuth).not.toHaveBeenCalled();
        } finally { await reopened.stop(); }
        expect(accepted.map(({ key }) => key)).toEqual(['first-key', 'second-key', 'second-key']);
        expect(accepted.map(({ text }) => text)).toEqual(['message one', 'message two', 'message three']);
    } finally { homeHttp.mockRestore(); }
});
