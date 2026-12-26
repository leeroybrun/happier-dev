import { deriveVoiceCredentialBindingIdentityV1, resolveVoiceCredentialOperationAuthorization } from '@happier-dev/protocol/plugins/contributions/voice';
import { materializeRecipientOperationRequestV1FromOperation } from '@happier-dev/protocol/plugins/recipientContractV1';
import type { RecipientOperationV1, VoiceCredentialAccessPhase, VoiceCredentialBindingIdentityV1, VoiceCredentialOperationAuthorization, VoiceCredentialOperationSelectedSource, VoiceProviderContribution } from '@happier-dev/protocol';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk';
import { CredentialRequestRedirectError } from '@happier-dev/cli-common/homeTarget';
import { acceptsRecipientOperationResponseContentType, hasExactPluginHttpCredentialScope, projectRecipientOperationCredentialHeaders, projectRecipientOperationResponseBody } from '@happier-dev/cli-common/plugins/http';
import type {
    PluginContributionRef } from '@happier-dev/plugin-sdk';
import type {
    HttpService,
    PluginFetchCredentialBinding,
} from '@happier-dev/plugin-sdk/http';
import type { VoiceAccountOperationService } from '@happier-dev/plugin-sdk/voice';

import type { VoiceCredentialResolver } from '@/daemon/voice/credentials/resolver';
import type { ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import type {
    StablePluginHttpCredentialBindingHost,
} from './service';

type VoiceProviderDeclaration = Readonly<{
    pluginId: string;
    identity: PluginContributionRef;
    definition: VoiceProviderContribution;
    provenance?: 'first_party' | 'external';
    source?: Readonly<{ kind: string }>;
    sourceSpec?: Readonly<{ kind: string; locator: string; trustPolicy?: string }>;
}>;

type VoiceAccountOperationResponse = Awaited<ReturnType<
    Parameters<StablePluginHttpCredentialBindingHost['request']>[0]['execute']
>>;

type VoiceAccountOperationExecute = Parameters<
    StablePluginHttpCredentialBindingHost['request']
>[0]['execute'];

/**
 * Invocation-scoped currentness and cancellation truth for one mediated Voice
 * Account operation. The plugin-fetch seam projects it from the invocation
 * seed; the daemon speech seam projects it from the runtime lease. Neither
 * owns a second decision about whether the contributor generation is still
 * the admitted one.
 */
type VoiceAccountOperationAuthority = Readonly<{
    isCurrent(): boolean;
    isCredentialCurrent(): boolean;
    isCancelled(): boolean;
}>;

/**
 * The credential-access phases in which a contribution kind may reach a
 * host-mediated Account operation. Client conversation runtimes disclose
 * mediated access across their settings, prepare and connection phases;
 * daemon speech runtimes use settings for declared settings actions and
 * speech for batch audio operations. The manifest still decides which
 * operations are projected into those phases.
 */
const ADMITTED_OPERATION_PHASES_BY_KIND: Readonly<Record<
    VoiceProviderContribution['kind'],
    readonly VoiceCredentialAccessPhase[]
>> = Object.freeze({
    conversation: Object.freeze<VoiceCredentialAccessPhase[]>(['settings', 'prepare', 'connection']),
    speech: Object.freeze<VoiceCredentialAccessPhase[]>(['settings', 'speech']),
});

/**
 * Whether a contribution declares at least one host-mediated operation its own
 * kind may reach, using the same phase admission the authorization owner
 * applies per operation. Hosts use it to decide whether to build a mediated
 * service at all; it never authorizes a particular operation.
 */
export function declaresAdmittedMediatedOperations(
    contribution: VoiceProviderContribution,
    phase?: VoiceCredentialAccessPhase,
): boolean {
    const credentials = contribution.credentials;
    if (!credentials?.hostMediated) return false;
    const admittedPhases = ADMITTED_OPERATION_PHASES_BY_KIND[contribution.kind];
    const declaredOperationIds = new Set(
        credentials.hostMediated.operations.map((operation) => operation.id),
    );
    return credentials.sources.some((source) => source.operationProjections?.some((projection) => (
        declaredOperationIds.has(projection.operation)
        && admittedPhases.includes(projection.phase)
        && (phase === undefined || projection.phase === phase)
    )) === true);
}

function unauthorized(): PluginError {
    return new PluginError({
        code: 'plugin_fetch_voice_account_operation_unauthorized',
        message: 'The Voice account operation is not authorized for this invocation',
    });
}

function phaseAuthorityUnavailable(): PluginError {
    return new PluginError({
        code: 'plugin_fetch_voice_account_operation_phase_authority_unavailable',
        message: 'The Voice account operation has no host-owned phase authority',
    });
}

function credentialUnavailable(): PluginError {
    return new PluginError({
        code: 'plugin_voice_credential_unavailable',
        message: 'The required Voice account credential is unavailable',
    });
}

function cancelled(): PluginError {
    return new PluginError({
        code: 'plugin_fetch_voice_account_operation_cancelled',
        message: 'The Voice account operation was cancelled',
    });
}

function retired(): PluginError {
    return new PluginError({
        code: 'plugin_final_generation_retired',
        message: 'Plugin generation is no longer current',
    });
}

function assertCurrent(authority: VoiceAccountOperationAuthority): void {
    if (!authority.isCurrent()) throw retired();
    assertActive(authority);
}

function assertActive(authority: VoiceAccountOperationAuthority): void {
    if (authority.isCancelled()) throw cancelled();
    if (!authority.isCredentialCurrent()) throw credentialUnavailable();
}

function seedAuthority(input: Readonly<{
    seed: Parameters<StablePluginHttpCredentialBindingHost['request']>[0]['seed'];
    signal: AbortSignal | undefined;
}>): VoiceAccountOperationAuthority {
    return Object.freeze({
        isCurrent: () => input.seed.isOccurrenceCurrent(),
        isCredentialCurrent: () => true,
        isCancelled: () => input.seed.signal.aborted || input.signal?.aborted === true,
    });
}

function findVoiceProviderDeclaration(
    declarations: readonly VoiceProviderDeclaration[],
    ref: PluginContributionRef,
): VoiceProviderDeclaration | null {
    const matching = declarations.filter((candidate) => (
        candidate.pluginId === ref.pluginId
        && candidate.identity.pluginId === ref.pluginId
        && candidate.identity.localId === ref.localId
        && candidate.definition.id === ref.localId
    ));
    return matching.length === 1 ? matching[0]! : null;
}

function selectedOperationSource(
    credentialResolver: VoiceCredentialResolver,
    identity: VoiceCredentialBindingIdentityV1,
): Readonly<{
    authorizationSource: VoiceCredentialOperationSelectedSource;
    selection: NonNullable<ReturnType<VoiceCredentialResolver['resolveSelectedSource']>>;
}> {
    let selection: ReturnType<VoiceCredentialResolver['resolveSelectedSource']>;
    try {
        selection = credentialResolver.resolveSelectedSource(identity);
    } catch {
        throw unauthorized();
    }
    if (!selection || selection.kind === 'none') throw credentialUnavailable();
    if (selection.kind === 'savedSecret') {
        return Object.freeze({
            authorizationSource: Object.freeze({ kind: 'savedSecret' as const }),
            selection,
        });
    }
    const service = selection.target.kind === 'account'
        ? selection.target.account.service
        : selection.target.service;
    return Object.freeze({
        authorizationSource: Object.freeze({
            kind: 'connectedAccount' as const,
            service: Object.freeze({ ...service }),
        }),
        selection,
    });
}

function hasHeader(
    headers: Readonly<Record<string, string>> | undefined,
    name: string,
): boolean {
    const normalized = name.toLowerCase();
    return Object.keys(headers ?? {}).some((candidate) => candidate.toLowerCase() === normalized);
}

function hasExactHeaders(
    actual: Readonly<Record<string, string>> | undefined,
    expected: Readonly<Record<string, string>>,
): boolean {
    const normalize = (headers: Readonly<Record<string, string>> | undefined) => Object.entries(headers ?? {})
        .map(([name, value]) => [name.toLowerCase(), value] as const)
        .sort(([left], [right]) => left.localeCompare(right));
    return JSON.stringify(normalize(actual)) === JSON.stringify(normalize(expected));
}

function hasExactBody(actual: Uint8Array | undefined, expected: Uint8Array | null): boolean {
    if (expected === null) return actual === undefined || actual.byteLength === 0;
    if (!actual || actual.byteLength !== expected.byteLength) return false;
    return expected.every((byte, index) => actual[index] === byte);
}

function normalizedContentType(headers: Readonly<Record<string, string>>): string | null {
    const value = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1];
    return typeof value === 'string' ? value.split(';', 1)[0]!.trim().toLowerCase() : null;
}

type VoiceAccountOperationResponseDiagnostic = Readonly<{
    operationPurpose: string;
    status: number;
    contentType: 'declared' | 'missing' | 'undeclared';
    responseBodyBytes: number;
    finalUrlMatches: boolean;
    responseContractMatches: boolean;
    bodyPolicyAccepted: boolean | null;
}>;

type VoiceAccountResponseDiagnosticRecorder = (
    seed: Parameters<StablePluginHttpCredentialBindingHost['request']>[0]['seed'],
    diagnostic: VoiceAccountOperationResponseDiagnostic,
) => void;

function responseContractDiagnostic(input: Readonly<{
    operationPurpose: string;
    responseContract: RecipientOperationV1['response'];
    expectedFinalUrl: string;
    response: VoiceAccountOperationResponse;
    bodyPolicyAccepted: boolean | null;
}>): VoiceAccountOperationResponseDiagnostic {
    const contentType = normalizedContentType(input.response.headers);
    const contentTypeClassification = contentType === null
        ? 'missing'
        : input.responseContract.contentTypes.includes(contentType)
            ? 'declared'
            : 'undeclared';
    const finalUrlMatches = input.response.finalUrl === input.expectedFinalUrl;
    return Object.freeze({
        operationPurpose: input.operationPurpose,
        status: input.response.status,
        contentType: contentTypeClassification,
        responseBodyBytes: input.response.body.byteLength,
        finalUrlMatches,
        responseContractMatches: input.response.status >= 200
            && input.response.status < 300
            && finalUrlMatches
            && acceptsRecipientOperationResponseContentType(input.responseContract, contentType),
        bodyPolicyAccepted: input.bodyPolicyAccepted,
    });
}

function recordResponseDiagnosticBestEffort(
    record: ((diagnostic: VoiceAccountOperationResponseDiagnostic) => void) | undefined,
    diagnostic: VoiceAccountOperationResponseDiagnostic,
): void {
    if (!record) return;
    try {
        record(diagnostic);
    } catch {
        // Host diagnostics must not change the mediated provider operation.
    }
}

function sanitizeFailure(error: unknown, authority: VoiceAccountOperationAuthority): PluginError | CredentialRequestRedirectError {
    if (!authority.isCurrent()) return retired();
    if (authority.isCancelled()) return cancelled();
    if (!authority.isCredentialCurrent()) return credentialUnavailable();
    if (error instanceof CredentialRequestRedirectError) return error;
    const code = error instanceof Error ? (error as Error & { code?: unknown }).code : null;
    if (isPluginError(error) && error.code === 'plugin_voice_credential_access_unavailable') return error;
    if (code === 'credential_unavailable'
        || code === 'plugin_voice_credential_unavailable'
        || code === 'plugin_host_access_resource_not_selected'
        || code === 'plugin_connected_account_binding_out_of_scope') {
        return credentialUnavailable();
    }
    return new PluginError({
        code: 'plugin_fetch_voice_account_operation_failed',
        message: 'The Voice account operation failed',
    });
}

type AuthorizedVoiceAccountOperation = Readonly<{
    declaration: VoiceProviderDeclaration;
    operation: RecipientOperationV1;
    materialized: ReturnType<typeof materializeRecipientOperationRequestV1FromOperation>;
    credentialIdentity: VoiceCredentialBindingIdentityV1;
    selectedSource: ReturnType<typeof selectedOperationSource>;
    credentialAuthorization: VoiceCredentialOperationAuthorization;
    phase: VoiceCredentialAccessPhase;
}>;

/**
 * One authorization owner for every host-mediated Voice Account operation.
 *
 * It resolves the exact declaration, the declared operation, the phase that
 * contribution kind may use it in, the declared origin, the persisted
 * selection identity. Both the
 * plugin-fetch seam and the daemon speech seam consume this decision; neither
 * re-derives any part of it.
 */
function authorizeVoiceAccountOperation(input: Readonly<{
    declarations: readonly VoiceProviderDeclaration[];
    provider: PluginContributionRef;
    kind: VoiceProviderContribution['kind'];
    phase: VoiceCredentialAccessPhase;
    credentialResolver: VoiceCredentialResolver;
    operationId: string;
    parameters: unknown;
}>): AuthorizedVoiceAccountOperation {
    const declaration = findVoiceProviderDeclaration(input.declarations, input.provider);
    if (!declaration || declaration.definition.kind !== input.kind) throw unauthorized();
    const credentials = declaration.definition.credentials;
    const operation = credentials?.hostMediated?.operations.find(
        (candidate) => candidate.id === input.operationId,
    );
    if (!credentials || !operation) throw unauthorized();
    let materialized: ReturnType<typeof materializeRecipientOperationRequestV1FromOperation>;
    try {
        materialized = materializeRecipientOperationRequestV1FromOperation({
            operation,
            parameters: input.parameters,
        });
    } catch {
        throw unauthorized();
    }
    if (!hasExactPluginHttpCredentialScope({ url: materialized.url, method: materialized.method,
        issued: operation.request })) throw unauthorized();
    // The persisted selection identity (contribution, slot and purpose)
    // is projected from manifest truth so the credential resolver can
    // consult the Account-owned source selection for this exact target.
    let credentialIdentity: ReturnType<typeof deriveVoiceCredentialBindingIdentityV1>;
    try {
        credentialIdentity = deriveVoiceCredentialBindingIdentityV1({
            pluginId: declaration.pluginId,
            contribution: declaration.definition,
        });
    } catch {
        throw unauthorized();
    }
    if (!credentialIdentity || credentialIdentity.credentialSlotId !== operation.credentialSlotId) {
        throw unauthorized();
    }
    const selectedSource = selectedOperationSource(input.credentialResolver, credentialIdentity);
    const credentialAuthorization = resolveVoiceCredentialOperationAuthorization({
        pluginId: declaration.pluginId,
        contributionId: declaration.identity.localId,
        contribution: declaration.definition,
        selectedSource: selectedSource.authorizationSource,
        phase: input.phase,
        operationId: operation.id,
    });
    if (!credentialAuthorization) throw unauthorized();
    return Object.freeze({
        declaration,
        operation,
        materialized,
        credentialIdentity,
        selectedSource,
        credentialAuthorization,
        phase: input.phase,
    });
}

/**
 * Resolves the Account-selected secret for one authorized operation, injects
 * it only for the exact declared request, and returns provider material only
 * after the declared response contract holds. The secret never reaches the
 * caller.
 */
async function executeVoiceAccountOperation(input: Readonly<{
    authorized: AuthorizedVoiceAccountOperation;
    authority: VoiceAccountOperationAuthority;
    credentialResolver: VoiceCredentialResolver;
    connectedAccounts?: Pick<ConnectedAccountPurposeBindingOwner, 'materialize'>;
    signal: AbortSignal;
    realm?: 'web' | 'ios' | 'android' | 'daemon';
    execute: VoiceAccountOperationExecute;
    recordResponseDiagnostic?: (diagnostic: VoiceAccountOperationResponseDiagnostic) => void;
}>): Promise<VoiceAccountOperationResponse> {
    const {
        operation,
        materialized,
        credentialIdentity,
        selectedSource,
        credentialAuthorization,
    } = input.authorized;
    try {
        const executeWithCredentialHeaders = async (
            headers: Readonly<Record<string, string>>,
            sourceCredentials: readonly string[],
        ): Promise<VoiceAccountOperationResponse> => {
                assertCurrent(input.authority);
                const response = await input.execute(Object.freeze({
                    headers,
                    secretHeaderNames: Object.freeze(Object.keys(headers)),
                }));
                // Finite admitted HTTP completes; Account lifetime is enforced
                // by the credential resolver or the host publishing its result.
                if (input.authority.isCancelled()) throw cancelled();
                const responseDiagnostic = responseContractDiagnostic({
                    operationPurpose: operation.purpose,
                    responseContract: operation.response,
                    expectedFinalUrl: materialized.url,
                    response,
                    bodyPolicyAccepted: null,
                });
                if (!responseDiagnostic.responseContractMatches) {
                    recordResponseDiagnosticBestEffort(
                        input.recordResponseDiagnostic,
                        responseDiagnostic,
                    );
                    throw new PluginError({
                        code: 'plugin_fetch_voice_account_operation_failed',
                        message: 'The Voice account operation failed',
                    });
                }
                const projectedBody = projectRecipientOperationResponseBody(
                    operation.response,
                    response.body,
                    sourceCredentials,
                );
                if (!projectedBody) {
                    recordResponseDiagnosticBestEffort(
                        input.recordResponseDiagnostic,
                        Object.freeze({
                            ...responseDiagnostic,
                            bodyPolicyAccepted: false,
                        }),
                    );
                    const isClientAuth = operation.purpose.startsWith('voice.client-auth');
                    throw new PluginError({
                        code: isClientAuth
                            ? 'plugin_fetch_voice_client_auth_artifact_invalid'
                            : 'plugin_fetch_voice_catalog_artifact_invalid',
                        message: isClientAuth
                            ? 'The Voice provider returned invalid client authentication response material'
                            : 'The Voice provider returned invalid catalog response material',
                    });
                }
                return Object.freeze({
                    status: operation.response.maxBytes === 0 ? response.status : 200,
                    finalUrl: materialized.url,
                    headers: Object.freeze<Record<string, string>>(operation.response.maxBytes === 0 ? {} : {
                        'content-type': 'application/json',
                    }),
                    body: projectedBody,
                });
        };
        if (credentialAuthorization.projection.kind === 'recipientCredential') {
            if (selectedSource.selection.kind !== 'savedSecret') throw unauthorized();
            return await input.credentialResolver.withSecret({
                identity: credentialIdentity,
                operationPurpose: operation.purpose,
                admission: { contribution: input.authorized.declaration.definition,
                    // CLI-hosted speech executes in the daemon. Client RPCs
                    // supply their admitted platform explicitly.
                    operation, phase: input.authorized.phase,
                    realm: input.realm ?? (input.authorized.declaration.definition.kind === 'speech' ? 'daemon' : undefined),
                    signal: input.signal },
                use: async (sourceCredential) => {
                    const credentialValue = operation.request.credential.format === 'bearer'
                        ? `Bearer ${sourceCredential}`
                        : sourceCredential;
                    return await executeWithCredentialHeaders(
                        Object.freeze({ [operation.request.credential.name]: credentialValue }),
                        Object.freeze([sourceCredential, credentialValue]),
                    );
                },
            });
        }
        if (selectedSource.selection.kind !== 'connectedAccount' || !input.connectedAccounts) {
            throw credentialUnavailable();
        }
        const projection = credentialAuthorization.projection;
        const target = selectedSource.selection.target;
        const service = target.kind === 'account' ? target.account.service : target.service;
        const materialization = await input.connectedAccounts.materialize({
            // Selection and binding currentness belong to the credential slot
            // purpose. The distinct recipient operation purpose was consumed
            // above by `resolveVoiceCredentialOperationAuthorization` and is
            // retained in response diagnostics/audit.
            purpose: credentialIdentity.purpose,
            serviceRefs: Object.freeze([service]),
            ...(target.kind === 'account' ? { expectedAccount: target.account } : {}),
            request: projection.request,
            signal: input.signal,
        });
        assertCurrent(input.authority);
        const projected = projectRecipientOperationCredentialHeaders(projection, materialization);
        if (projected.kind !== 'ready') throw projected.kind === 'missing' ? credentialUnavailable() : unauthorized();
        return await executeWithCredentialHeaders(projected.headers, Object.freeze(Object.values(projected.headers)));
    } catch (error) {
        if (isPluginError(error) && (
            error.code === 'plugin_fetch_voice_account_operation_unauthorized'
            || error.code === 'plugin_fetch_voice_client_auth_artifact_invalid'
            || error.code === 'plugin_fetch_voice_catalog_artifact_invalid'
            || error.code === 'plugin_fetch_voice_account_operation_failed'
            || error.code === 'plugin_fetch_redirect_refused'
        )) {
            throw error;
        }
        throw sanitizeFailure(error, input.authority);
    }
}

export function createVoiceAccountPluginHttpCredentialBindingHost(params: Readonly<{
    voiceProviders: readonly VoiceProviderDeclaration[];
    credentialResolver: VoiceCredentialResolver;
    /**
     * Bound only by a host Voice lifecycle owner. Generic plugin invocations
     * have no truthful phase and therefore fail closed below.
     */
    phase?: Exclude<VoiceCredentialAccessPhase, 'speech'>;
    realm?: 'web' | 'ios' | 'android' | 'daemon';
    recordResponseDiagnostic?: VoiceAccountResponseDiagnosticRecorder;
}>): StablePluginHttpCredentialBindingHost {
    return Object.freeze({
        async request(input) {
            const authority = seedAuthority(input);
            assertCurrent(authority);
            const binding: PluginFetchCredentialBinding = input.credentialBinding;
            if (
                binding.kind !== 'voiceAccountOperation'
                || binding.provider.pluginId !== input.seed.plugin.id
            ) {
                throw unauthorized();
            }
            if (!params.phase) throw phaseAuthorityUnavailable();
            await params.credentialResolver.prepareForOperation(input.seed.signal).catch(() => {
                assertCurrent(authority);
                throw credentialUnavailable();
            });
            assertCurrent(authority);
            const authorized = authorizeVoiceAccountOperation({
                declarations: params.voiceProviders,
                provider: binding.provider,
                kind: 'conversation',
                phase: params.phase,
                credentialResolver: params.credentialResolver,
                operationId: binding.operation,
                parameters: binding.parameters,
            });
            const materialized = authorized.materialized;
            const operation = authorized.operation;
            const method = input.request.method ?? 'GET';
            if (
                input.seed.surface !== 'ui'
                || materialized.url !== input.request.url
                || !hasExactPluginHttpCredentialScope({ url: input.request.url, method, issued: operation.request })
                || materialized.redirect !== input.request.redirect
                || !hasExactHeaders(input.request.headers, materialized.headers)
                || !hasExactBody(input.request.body, materialized.body)
                || hasHeader(input.request.headers, operation.request.credential.name)
            ) {
                throw unauthorized();
            }
            return await executeVoiceAccountOperation({
                authorized,
                authority,
                credentialResolver: params.credentialResolver,
                signal: input.seed.signal,
                realm: params.realm,
                execute: input.execute,
                ...(params.recordResponseDiagnostic
                    ? {
                        recordResponseDiagnostic: (diagnostic: VoiceAccountOperationResponseDiagnostic) => {
                            params.recordResponseDiagnostic?.(input.seed, diagnostic);
                        },
                    }
                    : {}),
            });
        },
    });
}

/**
 * Invocation-scoped host-mediated Account operations for a runtime that the
 * host itself calls, rather than one issuing its own bounded fetch.
 *
 * It is the same Account-operation owner the plugin-fetch seam uses: the same
 * declaration lookup, phase projection, recipient contract digest, credential
 * selection, currentness, cancellation and response contract. Only the
 * transport differs, because the host — not the contributor — issues the
 * request for these phases.
 */
export function createVoiceAccountOperationService(params: Readonly<{
    voiceProviders: readonly VoiceProviderDeclaration[];
    provider: PluginContributionRef;
    kind: VoiceProviderContribution['kind'];
    /** Exact lifecycle phase owned by the host calling this operation service. */
    phase: VoiceCredentialAccessPhase;
    realm?: 'web' | 'ios' | 'android' | 'daemon';
    credentialResolver: VoiceCredentialResolver;
    connectedAccounts?: Pick<ConnectedAccountPurposeBindingOwner, 'materialize'>;
    isCurrent(): boolean;
    isCredentialCurrent?(): boolean;
    signal: AbortSignal;
    /**
     * Host-owned transport. These phases are ones the host itself calls, so
     * the mediated request never passes through the contributor's own bounded
     * network service or its request policy.
     */
    transport: Pick<HttpService, 'request'>;
    recordResponseDiagnostic?(diagnostic: VoiceAccountOperationResponseDiagnostic): void;
}>): VoiceAccountOperationService {
    return Object.freeze({
        async request(request) {
            const authority: VoiceAccountOperationAuthority = Object.freeze({
                isCurrent: () => params.isCurrent(),
                isCredentialCurrent: () => params.isCredentialCurrent?.() ?? true,
                isCancelled: () => params.signal.aborted || request.signal.aborted,
            });
            assertCurrent(authority);
            await params.credentialResolver.prepareForOperation(request.signal).catch(() => {
                assertCurrent(authority);
                throw credentialUnavailable();
            });
            assertCurrent(authority);
            const authorized = authorizeVoiceAccountOperation({
                declarations: params.voiceProviders,
                provider: params.provider,
                kind: params.kind,
                phase: params.phase,
                credentialResolver: params.credentialResolver,
                operationId: request.operationId,
                parameters: request.parameters,
            });
            const materialized = authorized.materialized;
            return await executeVoiceAccountOperation({
                authorized,
                authority,
                credentialResolver: params.credentialResolver,
                ...(params.connectedAccounts ? { connectedAccounts: params.connectedAccounts } : {}),
                signal: request.signal,
                realm: params.realm,
                execute: async (injection) => await params.transport.request(
                    Object.freeze({
                        url: materialized.url,
                        method: materialized.method,
                        headers: Object.freeze({
                            ...materialized.headers,
                            ...injection.headers,
                        }),
                        ...(materialized.body ? { body: materialized.body } : {}),
                        redirect: materialized.redirect,
                    }),
                    Object.freeze({ signal: request.signal }),
                ),
                ...(params.recordResponseDiagnostic
                    ? { recordResponseDiagnostic: params.recordResponseDiagnostic }
                    : {}),
            });
        },
    });
}
