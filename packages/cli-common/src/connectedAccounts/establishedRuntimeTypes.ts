import type { ConnectedAccountConnectionTestResult } from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';
export type { ConnectedAccountConnectionTestResult } from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';
import type { RequestAuthFactsV1 } from '@happier-dev/protocol/connect/connected-account-request-auth';
import type { ConnectedAccountMaterializationRequest } from '@happier-dev/protocol/connect/connected-account-purposes';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type { ConnectedServiceCredentialRevisionV1, ConnectedServiceQuotaRecoveryCreditsV1, ConnectedServiceQuotaRecoveryCreditDetailsByIdV1, ConnectedServiceQuotaRecoveryCreditV1 } from '@happier-dev/protocol/connect/connected-service-schemas';
import type { ProviderAccountSubscriptionV1 } from '@happier-dev/protocol/connect/accountSubscription';
import type { ConnectedServiceCredentialKind } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import type { PluginDiagnosticData } from '../plugins/errors.js';
import type { JsonValue } from '../plugins/registration/contracts.js';
import type { QualifiedConnectedAccountProfileV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import type { ConnectedAccountCredentialStore, ConnectedAccountProviderIdentity, ConnectedAccountRuntimeConfiguration } from './authenticationTypes.js';
import type { OpenGitHubChannelRepositoryCredential } from '@happier-dev/protocol/identity/githubApps';

/** Realm-neutral output; the provider runtime owns credential formatting. */
export type ConnectedAccountMaterialization = Readonly<{
    /** Scope positively established by the service from this credential revision.
     * Omission or unknown never establishes personal usage eligibility. */
    usageAccountScope?: 'personal' | 'workspace' | 'unknown';
    /**
     * Secret strings this materialization delivers that the stored credential does not hold under a
     * declared secret key (a token inside a stored JSON value). The host registers them with the
     * Session transcript redactor together with the credential's own secret values.
     */
    secretValues?: readonly string[];
}> & (
    | Readonly<{ kind: 'httpHeaders'; headers: Readonly<Record<string, string>>; facts?: RequestAuthFactsV1; expiresAt?: number }>
    | Readonly<{ kind: 'environment'; env: Readonly<Record<string, string>> }>
    | Readonly<{
        kind: 'files';
        files: Readonly<Record<string, Uint8Array>>;
        /** Alternate bytes for the same declared files when the Agent receives an isolated native home. */
        isolatedLaunchFiles?: Readonly<Record<string, Uint8Array>>;
        /** Model limits established for this exact native configuration, keyed by its native model IDs. */
        modelContextWindows?: Readonly<Record<string, number>>;
    }>
);
export type ConnectedAccountHealthResult =
    | Readonly<{ status: 'connected' | 'expired' | 'reconnectRequired' | 'unavailable'; credentialKind?: ConnectedServiceCredentialKind; expiresAt?: number; providerIdentity?: ConnectedAccountProviderIdentity; displayName?: string; scopes?: readonly string[]; diagnostic?: PluginDiagnosticData }>
    | Readonly<{ status: 'rejected'; diagnostic: PluginDiagnosticData }>;
export type ConnectedAccountScopeChangeRequest = Readonly<{
    values: Readonly<Record<string, JsonValue>>;
    selection?: QualifiedConnectedAccountProfileV4['scopeSelection'];
}>;
export type ConnectedAccountScopeChangeResult =
    | Readonly<{ status: 'accepted'; values: Readonly<Record<string, JsonValue>>; selectedScopeId: string; organizationId?: string; displayName?: string }>
    | Readonly<{ status: 'refused'; diagnostic: PluginDiagnosticData }>;
export type ConnectedAccountEstablishedReadContext = Readonly<{
    account: QualifiedConnectedAccountRef;
    configuration: ConnectedAccountRuntimeConfiguration;
    credentials: Pick<ConnectedAccountCredentialStore, 'get'>;
    signal: AbortSignal;
    invokedAtMs: number;
}>;
export type ConnectedAccountRuntimeQuotaBase = Readonly<{
    observedAtMs: number;
    providerOrganizationId?: string;
    planLabel?: string | null;
    subscription?: ProviderAccountSubscriptionV1;
    limits: readonly unknown[];
}>;
type ConnectedAccountRecoveryCreditConsumeStatus = 'consumed' | 'already_consumed' | 'not_available' | 'nothing_to_reset';

type ConnectedAccountRuntimeMaterializationOptions = Readonly<{
    signal?: AbortSignal;
    /** Host snapshot of declared files in the selected native home. Missing files have no entry. */
    existingFiles?: Readonly<Record<string, Uint8Array>>;
    /** Fresh source files prepared for the selected producer. */
    sourceFiles?: Readonly<Record<string, Uint8Array>>;
    /** Admitted credential revision for native files, when the source has one. */
    credentialRevision?: ConnectedServiceCredentialRevisionV1;
}>;

/** The host supplies its existing context and quota projection; no SDK dependency flows back into this owner. */
export interface ConnectedAccountEstablishedRuntime<Context extends object, TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> {
    readonly recoveryCredits?: Readonly<{
        read(context: Context, options?: Readonly<{ signal?: AbortSignal; providerLimitIds?: readonly string[] }>): Promise<Readonly<{
            observedAtMs: number; availableCount: number; recoveryCreditDetails?: ConnectedServiceQuotaRecoveryCreditDetailsByIdV1;
            credits: readonly (Readonly<{ providerCreditId: string; status: ConnectedServiceQuotaRecoveryCreditV1['status'] }>
                & Partial<Pick<ConnectedServiceQuotaRecoveryCreditV1, 'kind' | 'title' | 'description' | 'providerResetType' | 'appliesToProviderLimitId' | 'grantedAtMs' | 'expiresAtMs' | 'redeemStartedAtMs' | 'redeemedAtMs'>>)[];
        }>>;
        consume(request: Readonly<{ idempotencyKey: string; providerCreditId?: string; providerLimitIds?: readonly string[] }>, context: Context,
            options?: Readonly<{ signal?: AbortSignal }>): Promise<Readonly<{ status: ConnectedAccountRecoveryCreditConsumeStatus }>>;
    }>;
    enrichCredentialContext?(context: Context & Readonly<{ operation: Readonly<{ operationId: string; configurationRevision: string }>; stagedCredentials: ConnectedAccountCredentialStore }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<ConnectedAccountHealthResult | Readonly<{ status: 'outcomeUnknown'; diagnostic: PluginDiagnosticData }>>;
    refresh(context: Context & Readonly<{ operation: Readonly<{ operationId: string; configurationRevision: string }>; stagedCredentials: ConnectedAccountCredentialStore }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<ConnectedAccountHealthResult | Readonly<{ status: 'outcomeUnknown'; diagnostic: PluginDiagnosticData }>>;
    revoke(context: Context, options?: Readonly<{ signal?: AbortSignal }>): Promise<Readonly<{ status: 'remoteRevoked' | 'remoteUnsupported'; diagnostic?: PluginDiagnosticData }> | Readonly<{ status: 'outcomeUnknown'; diagnostic: PluginDiagnosticData }>>;
    testConnection?(context: Context, options?: Readonly<{ signal?: AbortSignal }>): Promise<ConnectedAccountConnectionTestResult>;
    prepareScopeChange?(request: ConnectedAccountScopeChangeRequest, context: Context): Promise<ConnectedAccountScopeChangeResult>;
    status(context: Context, options?: Readonly<{ signal?: AbortSignal }>): Promise<ConnectedAccountHealthResult>;
    quota?(context: Context, options?: Readonly<{ signal?: AbortSignal }>): Promise<TQuota>;
    materialize(request: ConnectedAccountMaterializationRequest, context: Context, options?: ConnectedAccountRuntimeMaterializationOptions): Promise<ConnectedAccountMaterialization>;
}
export type ConnectedAccountRuntimeEstablishedOperation =
    | Readonly<{ kind: 'refresh'; operationId: string; stagedCredentials: ConnectedAccountCredentialStore }>
    | Readonly<{ kind: 'enrichCredentialContext'; operationId: string; stagedCredentials: ConnectedAccountCredentialStore }>
    | Readonly<{ kind: 'testConnection' }>
    | Readonly<{ kind: 'prepareScopeChange'; request: ConnectedAccountScopeChangeRequest }>
    | Readonly<{ kind: 'status' }>
    | Readonly<{ kind: 'quota' }>
    | Readonly<{ kind: 'recoveryCredits.read'; providerLimitIds?: readonly string[] }>
    | Readonly<{ kind: 'revoke' }>
    | Readonly<{
        kind: 'recoveryCredits.consume';
        request: Readonly<{ idempotencyKey: string; providerCreditId?: string; providerLimitIds?: readonly string[] }>;
        /** Private to the admitted host. Preserve the debit result after the operation stops waiting. */
        onLateResult?: (status: ConnectedAccountRecoveryCreditConsumeStatus) => void;
    }>
    | Readonly<{
        kind: 'materialize'; request: ConnectedAccountMaterializationRequest;
        existingFiles?: Readonly<Record<string, Uint8Array>>;
        sourceFiles?: Readonly<Record<string, Uint8Array>>;
        openGitHubChannelRepositoryCredential?: OpenGitHubChannelRepositoryCredential;
    }>;
export type ConnectedAccountRuntimeEstablishedTarget = Readonly<{
    account: QualifiedConnectedAccountRef; expectedCredentialRevision: string; expectedRuntimeConfigurationRevision: string;
}>;
export type ConnectedAccountRuntimeEstablishedInvocation<TOperation extends ConnectedAccountRuntimeEstablishedOperation = ConnectedAccountRuntimeEstablishedOperation> = Readonly<{
    target: ConnectedAccountRuntimeEstablishedTarget; operation: TOperation;
    /** Host-only owner classification; absent for callers without an admitted configuration pair. */
    readCredentialRedactionValue?(key: string, value: string | null): string | null;
    context: Pick<ConnectedAccountEstablishedReadContext, 'account' | 'configuration' | 'credentials'>;
    isConfigurationCurrent(configuration: ConnectedAccountRuntimeConfiguration): boolean | Promise<boolean>;
    configurationRevocationSignal?(configuration: ConnectedAccountRuntimeConfiguration): AbortSignal | undefined;
    isCredentialRevisionCurrent(): boolean | Promise<boolean>;
    assertProviderCallAllowed?: () => void;
    signal?: AbortSignal;
}>;
export type ConnectedAccountRuntimeEstablishedResult<TOperation extends ConnectedAccountRuntimeEstablishedOperation, TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> =
    TOperation['kind'] extends 'recoveryCredits.read' ? Awaited<ReturnType<NonNullable<ConnectedAccountEstablishedRuntime<object, TQuota>['recoveryCredits']>['read']>> | null
    : TOperation['kind'] extends 'recoveryCredits.consume' ? Awaited<ReturnType<NonNullable<ConnectedAccountEstablishedRuntime<object, TQuota>['recoveryCredits']>['consume']>> | null
    : TOperation['kind'] extends 'refresh' | 'enrichCredentialContext' ? Awaited<ReturnType<ConnectedAccountEstablishedRuntime<object, TQuota>['refresh']>>
    : TOperation['kind'] extends 'testConnection' ? ConnectedAccountConnectionTestResult
    : TOperation['kind'] extends 'prepareScopeChange' ? ConnectedAccountScopeChangeResult
    : TOperation['kind'] extends 'status' ? ConnectedAccountHealthResult
    : TOperation['kind'] extends 'quota' ? (TQuota & Readonly<{ recoveryCredits?: ConnectedServiceQuotaRecoveryCreditsV1; recoveryCreditDetails?: ConnectedServiceQuotaRecoveryCreditDetailsByIdV1 }>) | null
    : TOperation['kind'] extends 'revoke' ? Awaited<ReturnType<ConnectedAccountEstablishedRuntime<object, TQuota>['revoke']>>
    : ConnectedAccountMaterialization;
export type ConnectedAccountEstablishedRuntimeInvoker<TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase> = Readonly<{
    invokeEstablished<TOperation extends ConnectedAccountRuntimeEstablishedOperation>(input: ConnectedAccountRuntimeEstablishedInvocation<TOperation>): Promise<ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>>;
}>;
