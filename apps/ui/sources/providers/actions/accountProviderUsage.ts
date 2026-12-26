import { DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS } from '@happier-dev/protocol/connect/account-usage-primitives';
import { QualifiedConnectedAccountMaterialError } from '@happier-dev/cli-common/connectedAccounts/materialError';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ProviderUsageParseResultV1Schema } from '@happier-dev/protocol/providers/contributions/v1';
import { parseProviderContributionIdentityV1 } from '@happier-dev/protocol/providers/contribution-identity';
import { collectProviderCatalogPages, mergeSupplementalProviderCatalog, parseProviderCatalogResponse,
    resolveProviderCatalogFormatParser } from '@happier-dev/protocol/providers/catalog/response';
import { renderProviderCredentialDestinationV1 } from '@happier-dev/protocol/providers/credentials/v1';
import { createProviderErrorV1, ProviderErrorV1Schema, type ProviderErrorCodeV1 } from '@happier-dev/protocol/providers/errors';
import { classifyProviderProbeHttpStatus, readProviderProbeRetryAfterMs,
    validateProviderProbeResponseMetadata } from '@happier-dev/protocol/providers/safety/response';
import { isAccountProviderHttpUrlV1 } from '@happier-dev/protocol/providers/connections/accountProviderActionV1';
import { containsProviderRegisteredSensitiveValue } from '@happier-dev/protocol/providers/sensitive-value-redaction';
import type { AccountProviderUsageReadV1, AccountProviderProbeReadV1,
    AccountProviderHttpRequestV1 } from '@happier-dev/protocol/providers/connections/accountProviderActionV1';
import type { ProviderUsageObservationV1 } from '@happier-dev/protocol/providers/acquireProviderConnectionUsageV1';
import { resolvePluginUiAccountProviderParsers } from '@/components/plugins/reactNative/clientExecutableContributions';
import { createPluginSurfaceAccountNetworkServices } from '@/components/plugins/surfaces/pluginSurfaceAccountNetworkServices';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { resolvePluginUiClientExecutablePlatform } from '@/sync/domains/plugins/ui/projection';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createUiConnectedAccountAuthenticationHost } from '@/sync/ops/connectedAccounts/connectedAccountAuthenticationHost';
import { mergeAbortSignals, throwIfAborted } from '@/utils/runtime/abortSignals';
import { isAbortError } from '@/sync/http/abortError';

type Parsers = Awaited<ReturnType<typeof resolvePluginUiAccountProviderParsers>>;
type ReadJson = (path: string) => Promise<Readonly<{ input: unknown; compatibilityDiagnostic: boolean }>>;

/** Finite Provider reads share the same exact Account registration and Saved Secret network ports. */
export function createUiAccountProviderUsage(account: LazyActionAccountContext) {
    async function read<T>(request: AccountProviderHttpRequestV1, run: (ports: Readonly<{
        parsers: Parsers;
        readJson: ReadJson;
        verifyProjection(value: unknown): void;
        credentialRevision?: string;
    }>) => Promise<T>): Promise<T> {
        const fail = (code: ProviderErrorCodeV1, retryAfterMs?: number): never => {
            throw createProviderErrorV1(code, { connectionId: request.connectionId,
                ...(retryAfterMs === undefined ? {} : { retryAfterMs }) });
        };
        if (!isAccountProviderHttpUrlV1(request.endpointUrl)) return fail('provider_endpoint_unavailable');
        const contribution = request.contributionKey === null ? null : parseProviderContributionIdentityV1(request.contributionKey);
        let parsers: Parsers = null;
        if (request.contributionKey !== null) {
            if (!contribution) return fail('provider_contribution_unavailable');
            const availability = readPluginAccountAvailability(account.accountLifetime.scope);
            const admitted = await availability.ensureCurrentAccountExecution(contribution.identity.pluginId);
            if (admitted.kind === 'unavailable') return fail('provider_contribution_unavailable');
            const provider = availability.readAccountUiProjection()?.accountProviderParsersById?.[contribution.canonicalKey];
            if (provider) {
                parsers = await resolvePluginUiAccountProviderParsers({ provider,
                    platform: resolvePluginUiClientExecutablePlatform(), signal: request.signal });
                if (!parsers) return fail('provider_contribution_unavailable');
            }
        }
        const registration = parsers?.registration;
        const lifetime = mergeAbortSignals([request.signal, registration?.lifecycle.signal]);
        const signal = lifetime.signal ?? new AbortController().signal;
        const network = createPluginSurfaceAccountNetworkServices({ pluginId: contribution?.identity.pluginId ?? null,
            accountLifetime: account.accountLifetime, signal,
            isCurrent: registration?.lifecycle.isCurrent ?? account.accountLifetime.isCurrent });
        try {
            const headers = new Headers(request.publicHeaders);
            let credentials;
            let credentialRevision: string | undefined;
            try {
                credentials = await Promise.all(request.credentials.map(async ({ savedSecretId, destination }) =>
                    renderProviderCredentialDestinationV1(await network.secrets.readSavedSecret(savedSecretId), destination)));
            } catch (error) {
                throwIfAborted(signal);
                throw createProviderErrorV1('provider_secret_unavailable', { connectionId: request.connectionId }, error);
            }
            if (request.connectedAccount) {
                const { account: ref, materialization, acceptedCredentialKinds } = request.connectedAccount;
                let material;
                try {
                    material = await createUiConnectedAccountAuthenticationHost(account, signal).materialize({
                        account: ref, request: materialization, acceptedCredentialKinds, signal,
                        registerRawForRedaction: network.registerRawForRedaction,
                        credentialRevisionBasis: { expectedCredentialRevision: null,
                            captureCredentialRevision: revision => { credentialRevision = revision; } },
                    });
                } catch (error) {
                    throwIfAborted(signal);
                    if (error instanceof QualifiedConnectedAccountMaterialError && error.code === 'credential_snapshot_unavailable') {
                        throw createProviderErrorV1('provider_materialization_failed', {
                            connectionId: request.connectionId,
                            failureCause: projectActionFailureCauseV1(error, 'providers.usage.refresh', { allowUnknownErrorCode: true }),
                        });
                    }
                    return fail('provider_credential_transport_unavailable');
                }
                if (material.kind !== 'httpHeaders') return fail('provider_credential_transport_unavailable');
                for (const name of materialization.headerNames) {
                    const value = material.headers[name];
                    if (!value) return fail('provider_credential_transport_unavailable');
                    credentials.push({ kind: 'httpHeader', name, value });
                }
                for (const name of materialization.queryParameterNames ?? []) {
                    const value = material.facts?.[name];
                    if (typeof value !== 'string' || value.length === 0) return fail('provider_credential_transport_unavailable');
                    credentials.push({ kind: 'queryParam', name, value });
                }
            }
            for (const credential of credentials) {
                if (credential.kind === 'httpHeader') headers.set(credential.name, credential.value);
            }
            const readJson: ReadJson = async path => {
                const url = new URL(path, request.endpointUrl);
                for (const credential of credentials) {
                    if (credential.kind !== 'httpHeader') url.searchParams.set(credential.name, credential.value);
                }
                let response;
                try {
                    response = await network.http.request({ url: url.toString(), method: 'GET', redirect: 'error',
                        headers: Object.fromEntries(headers.entries()) }, { signal });
                } catch {
                    throwIfAborted(signal);
                    return fail('provider_endpoint_unreachable');
                }
                account.assertCurrent();
                const error = classifyProviderProbeHttpStatus(response.status, { credentialSent: credentials.length > 0 });
                if (error) {
                    const retryAfterMs = error === 'provider_endpoint_rate_limited'
                        ? readProviderProbeRetryAfterMs(response.headers['retry-after'], Date.now()) : undefined;
                    throw createProviderErrorV1(error, { connectionId: request.connectionId,
                        failureCause: { phase: 'providers.probe.request', errorClass: 'Error', errorCode: error, httpStatus: response.status },
                        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
                    });
                }
                try {
                    const metadata = validateProviderProbeResponseMetadata({ contentType: response.headers['content-type'], contentEncoding: undefined });
                    const input: unknown = JSON.parse(new TextDecoder().decode(response.body));
                    return { input, compatibilityDiagnostic: metadata.compatibilityDiagnostic };
                } catch { return fail('provider_probe_response_invalid'); }
            };
            return await run({ parsers, readJson, credentialRevision, verifyProjection(value) {
                const projected = JSON.stringify(value);
                if (network.redactDiagnosticText(projected) !== projected
                    || containsProviderRegisteredSensitiveValue(projected, Object.values(request.publicHeaders).filter(Boolean))) {
                    fail('provider_probe_response_invalid');
                }
            } });
        } finally { network.dispose(); lifetime.dispose(); }
    }
    const invalid = (connectionId: string) => createProviderErrorV1('provider_probe_response_invalid', { connectionId });
    const typedOrInvalid = (error: unknown, request: AccountProviderHttpRequestV1) => {
        request.signal?.throwIfAborted();
        account.assertCurrent();
        const typed = ProviderErrorV1Schema.safeParse(error);
        if (typed.success) return typed.data;
        if (isAbortError(error)) throw error;
        return invalid(request.connectionId);
    };
    return {
        staleAfterMs: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS,
        async read(request: AccountProviderUsageReadV1): Promise<ProviderUsageObservationV1> {
            try {
                return await read(request, async ({ parsers, readJson, verifyProjection, credentialRevision }) => {
                    const { source, contributionKey } = request;
                    const parse = parsers?.usageParsers?.[source.parser];
                    if (!parse) throw createProviderErrorV1('provider_contribution_unavailable', { connectionId: request.connectionId });
                    const { input } = await readJson(source.path);
                    const result = ProviderUsageParseResultV1Schema.parse(parse(input));
                    verifyProjection(result);
                    return { status: 'observed', subject: { contributionKey, connectionId: request.connectionId,
                        sourceId: source.id, endpointUrl: request.endpointUrl,
                        credentialIds: request.credentials.map(credential => credential.savedSecretId),
                        ...(request.connectedAccount ? { account: request.connectedAccount.account, credentialRevision } : {}),
                    }, meters: result.meters };
                });
            } catch (error) { return { status: 'error', error: typedOrInvalid(error, request) }; }
        },
        async probe(request: AccountProviderProbeReadV1) {
            try {
                return await read(request, async ({ parsers, readJson, verifyProjection }) => {
                    const readCatalog = async (probe: AccountProviderProbeReadV1['primary']) => {
                        if (!resolveProviderCatalogFormatParser(probe.parser, parsers?.catalogParsers)) {
                            throw createProviderErrorV1('provider_contribution_unavailable', { connectionId: request.connectionId });
                        }
                        const readPage = async (path: string) => {
                            const json = await readJson(path);
                            const value = parseProviderCatalogResponse(probe.parser, json.input, parsers?.catalogParsers);
                            verifyProjection(value);
                            return { value, finalUrl: new URL(path, request.endpointUrl).href,
                                compatibilityDiagnostic: json.compatibilityDiagnostic };
                        };
                        return (await collectProviderCatalogPages({ requestUrl: new URL(probe.path, request.endpointUrl).href,
                            first: await readPage(probe.path), readPage,
                            invalidResponse: () => new TypeError('Invalid Provider catalog page'),
                        })).catalog;
                    };
                    let catalog = await readCatalog(request.primary);
                    for (const supplement of request.supplements) {
                        try { catalog = mergeSupplementalProviderCatalog(catalog, await readCatalog(supplement)); }
                        catch (error) {
                            const failure = typedOrInvalid(error, request);
                            if (failure.code !== 'provider_endpoint_unauthorized' && failure.code !== 'provider_endpoint_auth_required') throw failure;
                        }
                    }
                    return { status: 'success' as const, models: catalog.models };
                });
            } catch (error) { return { status: 'error' as const, error: typedOrInvalid(error, request) }; }
        },
    };
}
