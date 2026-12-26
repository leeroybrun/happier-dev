import { createHash, randomUUID } from 'node:crypto';

import type { PluginContributionRef } from '@happier-dev/plugin-sdk';
import type { PendingConnectedAccountAttemptTransaction } from '@/api/client/connectedAccountAttemptTransactionApi';
import { QualifiedConnectedAccountCredentialConflictError } from '@/api/client/qualifiedConnectedAccountApi';
import { PluginJsonValueV2Schema } from '@happier-dev/protocol/plugins/contributions/jsonSchema';
import { resolvePluginLocalizedStringV2Text } from '@happier-dev/protocol/plugins/contributions/public-types';
import { connectedAccountSourceCustodyV1Equal } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type {
    ConnectedAccountAttemptResponse,
    ConnectedAccountControlTarget as ConnectedAccountDaemonControlTarget,
    ConnectedAccountDaemonCommand,
    ConnectedAccountDaemonControlCommand,
    ConnectedAccountDaemonControlResponse,
    ConnectedAccountPeerOperationTransport,
    BuiltInLegacyConnectedAccountOperation,
    PluginConnectedAccountAuthenticationModeV2,
    PluginJsonValueV2,
    QualifiedConnectedAccountRef,
    QualifiedConnectedAccountProfileV4,
} from '@happier-dev/protocol';

import type { PluginReloadController } from '@/plugins/runtime/reload/controller';
import { logger } from '@/ui/logger';
import type { ConnectedAccountSourceCustodyV1 } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import {
    ConnectedAccountRuntimeInvocationNotStartedError,
    type ConnectedAccountRuntimeLease,
    type ConnectedAccountPortableRuntimeLease,
} from '@/plugins/runtime/connectedAccounts/contributionRegistry';
import {
    createConnectedAccountAuthenticationAttemptOwner,
    executeConnectedAccountAuthenticationCommand,
    projectConnectedAccountFailure,
    type ConnectedAccountAttemptProviderInvocation,
} from '@happier-dev/cli-common/connectedAccounts';
import {
    createConnectedAccountConfigurationOwner,
    type ConnectedAccountConfigurationOwner,
    type ConnectedAccountConfigurationTarget,
} from '@happier-dev/cli-common/connectedAccounts';
import {
    revokeQualifiedConnectedAccount,
} from './revokeQualifiedConnectedAccount';
import type { QualifiedConnectedAccountEstablishedRuntimeOwner } from './qualifiedConnectedAccountEstablishedRuntimeOwner';
import {
    revokeRevisionedLegacyConnectedAccount,
} from './revokeRevisionedLegacyConnectedAccount';

export type {
    ConnectedAccountAttemptResponse,
    ConnectedAccountControlTarget as ConnectedAccountDaemonControlTarget,
    ConnectedAccountDaemonCommand,
    ConnectedAccountDaemonControlCommand,
    ConnectedAccountDaemonControlResponse,
} from '@happier-dev/protocol';

type AttemptOwnerParams = Parameters<
    typeof createConnectedAccountAuthenticationAttemptOwner
>[0];
type ConfigurationOwnerParams = Parameters<
    typeof createConnectedAccountConfigurationOwner
>[0];
type RevisionedLegacyRevocationInput = Parameters<
    typeof revokeRevisionedLegacyConnectedAccount
>[0];

function sameService(
    left: PluginContributionRef,
    right: PluginContributionRef,
): boolean {
    return left.pluginId === right.pluginId && left.localId === right.localId;
}

function safeLogCode(value: unknown): string | null {
    return typeof value === 'string' && /^[a-z][a-z0-9_]{0,127}$/u.test(value)
        ? value
        : null;
}

function safeDiagnosticCode(value: unknown): string | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, 'code');
    return descriptor && 'value' in descriptor ? safeLogCode(descriptor.value) : null;
}

function attemptCorrelationHash(attemptId: string | null): string | null {
    return attemptId === null ? null : createHash('sha256')
        .update('happier.connected-account.attempt-log.v1\0')
        .update(attemptId)
        .digest('hex')
        .slice(0, 24);
}

function logAuthenticationAttempt(input: Readonly<{
    operation: string;
    service: PluginContributionRef | null;
    attemptId: string | null;
    status: ConnectedAccountAttemptResponse['status'];
    code: unknown;
    diagnostic: unknown;
    settlementPhase: string;
}>): void {
    logger.info('[DAEMON RUN] Connected Account authentication attempt', {
        operation: input.operation,
        serviceId: input.service
            ? `${input.service.pluginId}/${input.service.localId}` : null,
        attemptCorrelationHash: attemptCorrelationHash(input.attemptId),
        status: input.status,
        code: safeLogCode(input.code),
        diagnosticCode: safeDiagnosticCode(input.diagnostic),
        settlementPhase: input.settlementPhase,
    });
}

function assertNotAborted(signal: AbortSignal | undefined): void {
    if (!signal?.aborted) return;
    throw signal.reason instanceof Error
        ? signal.reason
        : new Error('Connected-account daemon control was aborted');
}

function projectConfigurationControlView(
    view: Awaited<
        ReturnType<ConnectedAccountConfigurationOwner['inspect']>
    >,
) {
    const values: Record<string, PluginJsonValueV2> = {};
    for (const [fieldId, value] of Object.entries(view.values)) {
        values[fieldId] = PluginJsonValueV2Schema.parse(value);
    }
    return Object.freeze({
        status: view.status,
        revision: view.revision,
        configuredSecretFieldIds: view.configuredSecretFieldIds,
        missingFieldIds: view.missingFieldIds,
        values: Object.freeze(values),
    });
}

export type ConnectedAccountDaemonPersistence = Readonly<{
    profiles: Readonly<{
        list(
            service: PluginContributionRef,
        ): Promise<readonly QualifiedConnectedAccountProfileV4[]>;
    }>;
    configuration: Omit<ConfigurationOwnerParams, 'isRuntimeCurrent'>;
    attempts: Pick<
        AttemptOwnerParams,
        'accounts' | 'oauth' | 'settlement'
    > & Partial<Pick<AttemptOwnerParams, 'deviceTransactions' | 'lateEvidence' | 'attemptAddresses' | 'readHomeWebappUrl'>>
      & Readonly<{
          listPending?(service: PluginContributionRef): Promise<readonly PendingConnectedAccountAttemptTransaction[]>;
          assertAuthenticationActionAllowed?(input: Readonly<{
              intent: 'connect' | 'reconnect';
              service: PluginContributionRef;
              authenticationModeId?: string;
              authenticationModeCardinality?: 'single' | 'multiple';
              configurationState?: 'unconfigured' | 'configured';
          }>): void | Promise<void>;
      }>;
}>;

export type ConnectedAccountDaemonRuntime = Readonly<{
    execute(
        command: ConnectedAccountDaemonCommand,
        options?: Readonly<{ signal?: AbortSignal }>,
    ): Promise<ConnectedAccountAttemptResponse>;
    control(
        command: ConnectedAccountDaemonControlCommand,
        options?: Readonly<{ signal?: AbortSignal }>,
    ): Promise<ConnectedAccountDaemonControlResponse>;
}>;

export type ConnectedAccountConfigurationConsequence = Readonly<{
    accounts: readonly QualifiedConnectedAccountRef[];
    authenticationModeId: string;
    configurationScope: 'service' | 'account';
    behavior: 'refresh' | 'reconnect';
    scopeChanged?: true;
    runtimeConfigurationRevision: string;
}>;

export function createConnectedAccountDaemonConfigurationOwner(params: Readonly<{
    reloadController: Pick<PluginReloadController, 'tryAcquireRuntimeRegistry'>;
    persistence: ConnectedAccountDaemonPersistence['configuration'];
}>): ConnectedAccountConfigurationOwner {
    const isPluginRuntimeCurrent = async (input: Readonly<{
        pluginId: string;
        occurrenceId: string;
        sourceCustody: ConnectedAccountSourceCustodyV1;
    }>): Promise<boolean> => {
        const lease = params.reloadController.tryAcquireRuntimeRegistry();
        if (!lease) return false;
        try {
            // Currentness is a host fact the cold projection already carries; asking it
            // must not boot the plugin whose currentness is in question.
            const entry = lease.registry.connectedAccountContributions?.list()
                .find((candidate) => candidate.ref.pluginId === input.pluginId);
            if (!entry) return false;
            return entry.occurrenceId === input.occurrenceId
                && connectedAccountSourceCustodyV1Equal(entry.sourceCustody, input.sourceCustody)
                && entry.isCurrent();
        } catch {
            return false;
        } finally {
            await lease.release();
        }
    };
    return createConnectedAccountConfigurationOwner({
        ...params.persistence,
        isRuntimeCurrent: isPluginRuntimeCurrent,
    });
}

function configurationConsequenceError(
    code: string,
    message: string,
): Error & Readonly<{ code: string; controlStatus: 'conflict' }> {
    return Object.assign(new Error(message), {
        code,
        controlStatus: 'conflict' as const,
    });
}

export function createConnectedAccountDaemonRuntime(params: Readonly<{
    reloadController: PluginReloadController;
    persistence: ConnectedAccountDaemonPersistence;
    configurationOwner?: ConnectedAccountConfigurationOwner;
    resolvePeerOperationTransport?(input: Readonly<{
        service: PluginContributionRef;
        operation: BuiltInLegacyConnectedAccountOperation;
    }>): ConnectedAccountPeerOperationTransport;
    configurationConsequences: Readonly<{
        assertAvailable(): Promise<void>;
        prepareScopeChange?: NonNullable<Parameters<ConnectedAccountConfigurationOwner['replaceForControl']>[0]['prepareScopeChange']>;
        apply(input: Omit<ConnectedAccountConfigurationConsequence, 'accounts'> & Readonly<{
            account: QualifiedConnectedAccountRef;
        }>): Promise<void>;
    }>;
    createAttemptId?: () => string;
    createAccountId?: () => string;
    now?: () => number;
    resolveExecutionMachine?: AttemptOwnerParams['resolveExecutionMachine'];
    revocation: Pick<
        Parameters<typeof revokeQualifiedConnectedAccount>[0],
        | 'token'
        | 'establishedRuntimeOwner'
        | 'deleteCredential'
        | 'resolveV4Support'
        | 'resolveRemovalReviewSupport'
        | 'cleanupAccountHomes'
    > & Readonly<{
        /** Revocation reads revisions and receipts; Test connection invokes the same established owner. */
        establishedRuntimeOwner: Pick<QualifiedConnectedAccountEstablishedRuntimeOwner,
            'invoke' | 'invokeWithReceipt' | 'readCredentialRevision'>;
        legacyCredentialApi?: RevisionedLegacyRevocationInput['api'];
    }>;
}>): ConnectedAccountDaemonRuntime & Readonly<{ dispose(): void }> {
    const configuration = params.configurationOwner
        ?? createConnectedAccountDaemonConfigurationOwner({
            reloadController: params.reloadController,
            persistence: params.persistence.configuration,
        });
    const runtime: AttemptOwnerParams['runtime'] = Object.freeze({
        async admit(input) {
            let registryLease = await params.reloadController.acquireRuntimeRegistry();
            let retained = false;
            try {
                let contribution: ConnectedAccountRuntimeLease | ConnectedAccountPortableRuntimeLease | null | undefined;
                try {
                    contribution = await registryLease.registry.resolveConnectedAccountRuntime?.(input.service);
                } catch (error) {
                    if (
                        !(error instanceof ConnectedAccountRuntimeInvocationNotStartedError)
                        || params.reloadController.isRuntimeRegistryCurrent(registryLease.registry)
                    ) throw error;
                    // Lazy activation yielded across publication, before a provider
                    // callback existed. Refresh from the existing current pointer.
                    await registryLease.release();
                    registryLease = await params.reloadController.acquireRuntimeRegistry();
                    contribution = await registryLease.registry.resolveConnectedAccountRuntime?.(input.service);
                }
                if (!contribution) {
                    throw new Error('Connected-account service runtime is unavailable');
                }
                const descriptor = contribution.descriptor.authentication.modes
                    .find((candidate) => candidate.id === input.modeId);
                if (!descriptor) {
                    throw new Error('Connected-account authentication mode is unavailable');
                }
                const invoker = registryLease.registry.connectedAccountRuntimeInvoker;
                const capturedRegistryLease = registryLease;
                let activeInvocations = 0;
                let releaseRequested = false;
                let releasePromise: Promise<void> | null = null;
                const releaseRegistry = () => {
                    releasePromise ??= capturedRegistryLease.release();
                    return releasePromise;
                };
                const runtimeCustody = Object.freeze({
                    async invoke(invocation: ConnectedAccountAttemptProviderInvocation) {
                        if (!invoker) throw new Error('Connected-account host runtime invoker is unavailable');
                        activeInvocations += 1;
                        try {
                            return await invoker.invokeAuthentication({
                                ...invocation,
                                lease: contribution,
                                configurationRevocationSignal: configuration.currentnessSignal,
                            });
                        } finally {
                            activeInvocations -= 1;
                            if (releaseRequested && activeInvocations === 0) await releaseRegistry();
                        }
                    },
                    async release() {
                        releaseRequested = true;
                        // Cancellation completes locally while entered callbacks keep
                        // their existing registry custody until they leave.
                        if (activeInvocations === 0) await releaseRegistry();
                    },
                });
                retained = true;
                return Object.freeze({
                    service: contribution.ref,
                    descriptor,
                    serviceName: resolvePluginLocalizedStringV2Text(contribution.descriptor.title),
                    authenticationModeCardinality:
                        contribution.descriptor.authentication.modes.length
                            === 1
                            ? 'single' as const
                            : 'multiple' as const,
                    occurrenceId: contribution.occurrenceId,
                    sourceCustody: contribution.sourceCustody,
                    runtimeCustody,
                });
            } finally {
                if (!retained) await registryLease.release();
            }
        },
        async isCurrent(admission) {
            const registryLease = params.reloadController.tryAcquireRuntimeRegistry();
            if (!registryLease) return false;
            try {
                // A currentness question is answered from the cold projection: the executable
                // runtime is resolved by `invoke`, which is the call that needs it.
                const contribution =
                    registryLease.registry.connectedAccountContributions?.describe(
                        admission.service,
                    ) ?? null;
                return Boolean(
                    contribution
                    && contribution.occurrenceId === admission.occurrenceId
                    && connectedAccountSourceCustodyV1Equal(
                        contribution.sourceCustody,
                        admission.sourceCustody,
                    )
                    && contribution.isCurrent(),
                );
            } catch {
                return false;
            } finally {
                await registryLease.release();
            }
        },
        async invoke(input: ConnectedAccountAttemptProviderInvocation) {
            if (!input.admission.runtimeCustody) throw new Error('Connected-account runtime custody is unavailable');
            return await input.admission.runtimeCustody.invoke(input);
        },
    });
    const attempts = createConnectedAccountAuthenticationAttemptOwner({
        createAttemptId: params.createAttemptId ?? (() => `caa_${randomUUID()}`),
        createAccountId: params.createAccountId ?? (() => `ca_${randomUUID()}`),
        createSavedSecretResourceId: randomUUID,
        readSelectedSecrets: async (selections, signal) => {
            const secrets = params.persistence.configuration.secrets;
            await secrets.admit?.(Object.values(selections).map(selection => selection.ref), { signal });
            return Object.fromEntries(await Promise.all(Object.entries(selections).map(async ([fieldId, selection]) => {
                const value = await secrets.read(selection.ref, { signal });
                if (value === null) throw new Error('connected_account_credential_secret_unavailable');
                return [fieldId, value];
            })));
        },
        now: params.now ?? Date.now,
        resolveExecutionMachine: params.resolveExecutionMachine,
        onBackgroundTransition: ({ response, service, settlementPhase }) => {
            logAuthenticationAttempt({
                operation: 'beginProviderFlow',
                service,
                attemptId: 'attemptId' in response ? response.attemptId ?? null : null,
                status: response.status,
                code: 'code' in response ? response.code : null,
                diagnostic: 'diagnostic' in response ? response.diagnostic : null,
                settlementPhase,
            });
        },
        accounts: params.persistence.attempts.accounts,
        configuration,
        runtime,
        oauth: params.persistence.attempts.oauth,
        attemptAddresses: params.persistence.attempts.attemptAddresses,
        ...(params.persistence.attempts.deviceTransactions
            ? { deviceTransactions: params.persistence.attempts.deviceTransactions }
            : {}),
        ...(params.persistence.attempts.lateEvidence
            ? { lateEvidence: params.persistence.attempts.lateEvidence }
            : {}),
        ...(params.persistence.attempts.readHomeWebappUrl
            ? { readHomeWebappUrl: params.persistence.attempts.readHomeWebappUrl }
            : {}),
        ...(params.persistence.attempts.assertAuthenticationActionAllowed
            ? {
                assertEffectfulOperationAllowed: ({
                    intent,
                    service,
                    authenticationModeId,
                    authenticationModeCardinality,
                    configurationState,
                }) => params.persistence.attempts
                    .assertAuthenticationActionAllowed?.({
                        intent,
                        service,
                        authenticationModeId,
                        ...(authenticationModeCardinality
                            ? { authenticationModeCardinality }
                            : {}),
                        configurationState,
                    }),
            }
            : {}),
        settlement: params.persistence.attempts.settlement,
    });

    type ControlBasis = Readonly<{
        target: ConnectedAccountConfigurationTarget;
        mode: PluginConnectedAccountAuthenticationModeV2;
        occurrenceId: string;
        sourceCustody: ConnectedAccountSourceCustodyV1;
    }>;

    async function resolveControlBasis(
        target: ConnectedAccountDaemonControlTarget,
    ): Promise<ControlBasis | null> {
        if (target.kind === 'attempt') {
            return await attempts.resolveConfigurationControlTarget({
                attemptId: target.attemptId,
            });
        }
        let service: PluginContributionRef;
        let modeId: string;
        let normalizedTarget: ConnectedAccountConfigurationTarget;
        if (target.kind === 'account') {
            const exact = await params.persistence.attempts.accounts.readExact(
                target.account,
            );
            if (
                !exact
                || !sameQualifiedConnectedAccountRef(exact.account, target.account)
            ) {
                return null;
            }
            service = exact.account.service;
            modeId = exact.authenticationModeId;
            normalizedTarget = Object.freeze({
                kind: 'account',
                account: exact.account,
                modeId,
            });
        } else {
            service = target.service;
            modeId = target.modeId;
            normalizedTarget = Object.freeze({
                kind: 'service',
                service: Object.freeze({ ...target.service }),
                modeId,
            });
        }
        const lease = await params.reloadController.acquireRuntimeRegistry();
        try {
            if (!params.reloadController.isRuntimeRegistryCurrent(lease.registry)) {
                return null;
            }
            // A control basis is an authentication-mode descriptor plus the runtime
            // identity to fence on. Both are cold facts the contribution projection
            // already holds, and `readConfiguration` never reaches the plugin at all —
            // so resolving the executable runtime here would boot a plugin to answer a
            // question about stored configuration.
            const contribution =
                lease.registry.connectedAccountContributions?.describe(service)
                ?? null;
            if (
                !contribution
                || !contribution.isCurrent()
                || !sameService(contribution.ref, service)
            ) {
                return null;
            }
            const mode = contribution.descriptor.authentication.modes.find(
                (candidate) => candidate.id === modeId,
            );
            if (!mode) return null;
            return Object.freeze({
                target: normalizedTarget,
                mode,
                occurrenceId: contribution.occurrenceId,
                sourceCustody: contribution.sourceCustody,
            });
        } finally {
            await lease.release();
        }
    }

    async function resolveConsequenceAccounts(
        basis: ControlBasis,
    ): Promise<readonly QualifiedConnectedAccountRef[]> {
        if (basis.target.kind === 'attempt') return Object.freeze([]);
        if (basis.target.kind === 'service') {
            const target = basis.target;
            const profiles = await params.persistence.profiles.list(
                target.service,
            );
            return Object.freeze(profiles
                .filter((profile) =>
                    sameService(profile.ref.service, target.service)
                    && profile.authenticationModeId === basis.mode.id)
                .map((profile) => Object.freeze({
                    service: Object.freeze({ ...profile.ref.service }),
                    accountId: profile.ref.accountId,
                })));
        }
        const exact = await params.persistence.attempts.accounts.readExact(
            basis.target.account,
        );
        if (
            !exact
            || !sameQualifiedConnectedAccountRef(exact.account, basis.target.account)
            || exact.authenticationModeId !== basis.mode.id
        ) {
            throw configurationConsequenceError(
                'connected_account_configuration_consequence_stale',
                'Connected-account configuration consequence target changed after commit',
            );
        }
        return Object.freeze([Object.freeze({
            service: Object.freeze({ ...exact.account.service }),
            accountId: exact.account.accountId,
        })]);
    }

    return Object.freeze({
        dispose() {
            attempts.dispose();
        },
        async control(command, options) {
            try {
                assertNotAborted(options?.signal);
                if (command.operation === 'listPendingAttempts') {
                    if (!params.persistence.attempts.listPending) {
                        throw Object.assign(new Error('Connected-account discovery is unavailable'), {
                            code: 'connected_account_attempt_discovery_unavailable',
                        });
                    }
                    const pending = await params.persistence.attempts.listPending(command.service);
                    assertNotAborted(options?.signal);
                    return Object.freeze({ status: 'pendingAttempts' as const,
                        attempts: await attempts.selectResumableAttempts(pending) });
                }
                if (command.operation === 'describeService') {
                    const operationTransport = command.requiredOperation
                        ? params.resolvePeerOperationTransport?.({
                            service: command.service,
                            operation: command.requiredOperation,
                        })
                        : undefined;
                    if (
                        command.requiredOperation
                        && operationTransport === undefined
                    ) {
                        throw Object.assign(
                            new Error(
                                'Connected-account peer operation admission is unavailable',
                            ),
                            {
                                code:
                                    'connected_account_peer_operation_admission_unavailable',
                            },
                        );
                    }
                    const lease =
                        await params.reloadController.acquireRuntimeRegistry();
                    try {
                        if (
                            !params.reloadController.isRuntimeRegistryCurrent(
                                lease.registry,
                            )
                        ) {
                            return {
                                status: 'unavailable' as const,
                                code: 'connected_account_runtime_generation_changed',
                            };
                        }
                        // Discovery answers from the descriptor. Booting the plugin to
                        // describe it is what couples Settings and offline inspection to
                        // runtime activation; the cold projection carries the descriptor,
                        // the generation identity and the currentness closure.
                        const contribution =
                            lease.registry.connectedAccountContributions?.describe(
                                command.service, { reportUnavailable: true },
                            ) ?? null;
                        if (
                            !contribution
                            || !sameService(contribution.ref, command.service)
                        ) {
                            return {
                                status: 'unavailable' as const,
                                code: 'connected_account_service_unavailable',
                            };
                        }
                        // A retired generation is a currentness fact, not an absent
                        // service. The executable path reported these apart by throwing;
                        // the cold path must keep them apart without activating.
                        if (!contribution.isCurrent()) {
                            return {
                                status: 'unavailable' as const,
                                code: 'connected_account_runtime_generation_changed',
                            };
                        }
                        if (
                            command.requiredOperation === 'quota_refresh'
                            && operationTransport?.kind === 'v4'
                        ) {
                            // Explicit Refresh admission needs the executable quota
                            // fact; ordinary descriptor discovery stays cold.
                            const quotaRuntime =
                                await lease.registry.resolveConnectedAccountRuntime?.(
                                    command.service,
                                ) ?? null;
                            assertNotAborted(options?.signal);
                            if (
                                !params.reloadController.isRuntimeRegistryCurrent(lease.registry)
                                || !contribution.isCurrent()
                                || quotaRuntime && !quotaRuntime.isCurrent()
                            ) {
                                return {
                                    status: 'unavailable' as const,
                                    code: 'connected_account_runtime_generation_changed',
                                };
                            }
                            if (!quotaRuntime || !sameService(quotaRuntime.ref, command.service)) {
                                return {
                                    status: 'unavailable' as const,
                                    code: 'connected_account_service_unavailable',
                                };
                            }
                            if (!('quota' in quotaRuntime.runtime) || !quotaRuntime.runtime.quota) {
                                return {
                                    status: 'unavailable' as const,
                                    code: 'connected_account_v4_operation_unsupported',
                                };
                            }
                        }
                        const accounts =
                            operationTransport?.kind === 'legacy'
                                ? Object.freeze([])
                                : await params.persistence.profiles.list(
                                    command.service,
                                );
                        assertNotAborted(options?.signal);
                        if (
                            !params.reloadController.isRuntimeRegistryCurrent(
                                lease.registry,
                            )
                            || !contribution.isCurrent()
                        ) {
                            return {
                                status: 'conflict' as const,
                                code: 'connected_account_runtime_generation_changed',
                            };
                        }
                        return Object.freeze({
                            status: 'described' as const,
                            service: Object.freeze({ ...contribution.ref }),
                            descriptor: contribution.descriptor,
                            occurrenceId: contribution.occurrenceId,
                            sourceCustody: contribution.sourceCustody,
                            accounts: Object.freeze([...accounts]),
                            ...(operationTransport
                                ? { operationTransport }
                                : {}),
                        });
                    } finally {
                        await lease.release();
                    }
                }
                if (command.operation === 'testConnection') {
                    return Object.freeze({ status: 'connectionTested' as const,
                        result: await params.revocation.establishedRuntimeOwner.invoke({ account: command.account,
                            operation: { kind: 'testConnection' }, ...(options?.signal ? { signal: options.signal } : {}) }) });
                }
                if (command.operation === 'revokeAccount') {
                    const operationTransport =
                        params.resolvePeerOperationTransport?.({
                            service: command.account.service,
                            operation: 'credential_delete',
                        });
                    let result:
                        | Awaited<
                            ReturnType<typeof revokeQualifiedConnectedAccount>
                        >
                        | Awaited<
                            ReturnType<
                                typeof revokeRevisionedLegacyConnectedAccount
                            >
                        >;
                    if (
                        operationTransport?.kind === 'legacy'
                        && operationTransport.peerClass
                            === 'revisioned_v2_v3'
                    ) {
                        if (command.remoteOnlyForErasure) {
                            // Legacy revoke deletes Home custody without an upstream callback.
                            // Erasure owns that deletion, so report manual revocation instead.
                            return Object.freeze({ status: 'remoteOnly' as const,
                                account: command.account, remoteStatus: 'remoteUnsupported' as const });
                        }
                        if (!command.emergencyRevoke && (command.expectedCredentialRevision !== undefined || command.managedResourceDispositions?.length)) {
                            return Object.freeze({ status: 'unavailable' as const, code: 'connected_account_legacy_operation_unsupported' });
                        }
                        const legacyCredentialApi =
                            params.revocation.legacyCredentialApi;
                        if (!legacyCredentialApi) {
                            throw Object.assign(
                                new Error(
                                    'Revisioned legacy Connected Account revocation is unavailable',
                                ),
                                {
                                    code:
                                        'connected_account_daemon_runtime_unavailable',
                                },
                            );
                        }
                        const legacyResult =
                            await revokeRevisionedLegacyConnectedAccount({
                                account: command.account,
                                serviceId: operationTransport.serviceId,
                                cleanupGroupReferences:
                                    command.emergencyRevoke || command.cleanupGroupReferences,
                                api: legacyCredentialApi,
                                resolvePeerOperationTransport: () => {
                                    const current =
                                        params.resolvePeerOperationTransport?.({
                                            service:
                                                command.account.service,
                                            operation: 'credential_delete',
                                        });
                                    if (current) return current;
                                    throw Object.assign(
                                        new Error(
                                            'Connected-account peer operation admission is unavailable',
                                        ),
                                        {
                                            code:
                                                'connected_account_peer_operation_admission_unavailable',
                                        },
                                    );
                                },
                            });
                        // This legacy owner only deletes local credential custody;
                        // it never issues a provider callback or receives new query fields.
                        result = command.emergencyRevoke
                            ? Object.freeze({ ...legacyResult, remoteStatus: 'remoteNotAttempted' as const })
                            : legacyResult;
                        if (result.status === 'deleted') await params.revocation.cleanupAccountHomes?.(command.account);
                    } else {
                        result = await revokeQualifiedConnectedAccount({
                            ...params.revocation,
                            account: command.account,
                            ...(command.expectedCredentialRevision === undefined ? {} : { expectedCredentialRevision: command.expectedCredentialRevision }),
                            cleanupGroupReferences:
                                command.cleanupGroupReferences,
                            ...(command.emergencyRevoke === undefined ? {} : { emergencyRevoke: command.emergencyRevoke }),
                            ...(command.remoteOnlyForErasure === undefined ? {} : {
                                remoteOnlyForErasure: command.remoteOnlyForErasure,
                            }),
                            ...(command.managedResourceDispositions === undefined ? {} : {
                                managedResourceDispositions: command.managedResourceDispositions,
                            }),
                            ...(options?.signal
                                ? { signal: options.signal }
                                : {}),
                        });
                    }
                    // The revocation has settled at its canonical owner. A
                    // caller detaching now cannot undo the credential delete,
                    // so the committed outcome is reported rather than
                    // reclassified as an unavailable control result.
                    return result.status === 'remote_only'
                        ? Object.freeze({ status: 'remoteOnly' as const, account: command.account,
                            remoteStatus: result.remoteStatus })
                        : result.status === 'deleted'
                        ? Object.freeze({
                            status: 'revoked' as const,
                            account: command.account,
                            remoteStatus: result.remoteStatus,
                        })
                        : Object.freeze({
                            status: 'outcomeUnknown' as const,
                            account: command.account,
                        });
                }
                const basis = await resolveControlBasis(command.target);
                assertNotAborted(options?.signal);
                if (!basis) {
                    return {
                        status: 'unavailable' as const,
                        code: 'connected_account_configuration_target_unavailable',
                    };
                }
                if (command.operation === 'readConfiguration') {
                    const view = await configuration.inspect(basis);
                    assertNotAborted(options?.signal);
                    return Object.freeze({
                        status: 'configuration' as const,
                        ...basis,
                        mode: view.mode,
                        configuration:
                            projectConfigurationControlView(view),
                    });
                }
                if (basis.target.kind !== 'attempt') {
                    await params.configurationConsequences.assertAvailable();
                    assertNotAborted(options?.signal);
                }
                const replacement = await configuration.replaceForControl({
                    ...basis,
                    expectedRevision: command.expectedRevision,
                    values: command.values,
                    secretValues: command.secretValues,
                    ...(params.configurationConsequences.prepareScopeChange ? {
                        prepareScopeChange: input => params.configurationConsequences.prepareScopeChange!(input, options?.signal),
                    } : {}),
                });
                if (replacement.status !== 'committed') {
                    assertNotAborted(options?.signal);
                    return replacement;
                }
                // Past this point the configuration mutation is committed at
                // its canonical owner. Caller cancellation is authoritative
                // only before commit; the required post-commit consequence and
                // the settled result must still be produced.
                if (!await configuration.isCurrent(replacement.snapshot)) {
                    return Object.freeze({
                        status: 'conflict' as const,
                        code: 'connected_account_configuration_consequence_stale',
                    });
                }
                const accounts = await resolveConsequenceAccounts(basis);
                if (!await configuration.isCurrent(replacement.snapshot)) {
                    return Object.freeze({
                        status: 'conflict' as const,
                        code: 'connected_account_configuration_consequence_stale',
                    });
                }
                if (accounts.length > 0 && basis.target.kind !== 'attempt') {
                    const descriptor = basis.mode.configuration;
                    if (!descriptor) {
                        return Object.freeze({
                            status: 'unavailable' as const,
                            code: 'connected_account_configuration_consequence_unavailable',
                        });
                    }
                    const sharedConsequence = Object.freeze({
                        authenticationModeId: basis.mode.id,
                        configurationScope: basis.target.kind === 'service'
                            ? 'service' as const
                            : 'account' as const,
                        behavior: descriptor.changeBehavior,
                        ...(replacement.scopeChanged ? { scopeChanged: true as const } : {}),
                        runtimeConfigurationRevision:
                            replacement.snapshot.revision,
                    });
                    const settlements = await Promise.allSettled(
                        accounts.map(async (account) => {
                            await params.configurationConsequences.apply(
                                Object.freeze({
                                    ...sharedConsequence,
                                    account,
                                }),
                            );
                        }),
                    );
                    const failures = settlements
                        .filter((
                            settlement,
                        ): settlement is PromiseRejectedResult =>
                            settlement.status === 'rejected')
                        .map((settlement) => settlement.reason);
                    if (failures.length > 0) {
                        const stale = failures.some((failure) =>
                            failure
                            && typeof failure === 'object'
                            && 'code' in failure
                            && failure.code
                                === 'connected_account_configuration_consequence_stale');
                        throw Object.assign(
                            new AggregateError(
                                failures,
                                'One or more Connected Account configuration consequences did not settle',
                            ),
                            {
                                code: stale
                                    ? 'connected_account_configuration_consequence_stale'
                                    : 'connected_account_configuration_consequence_unavailable',
                            },
                        );
                    }
                    if (!await configuration.isCurrent(replacement.snapshot)) {
                        return Object.freeze({
                            status: 'conflict' as const,
                            code: 'connected_account_configuration_consequence_stale',
                        });
                    }
                }
                if (!await configuration.isCurrent(replacement.snapshot)) {
                    return Object.freeze({
                        status: 'conflict' as const,
                        code: 'connected_account_configuration_consequence_stale',
                    });
                }
                return Object.freeze({
                    status: 'configurationCommitted' as const,
                    ...basis,
                    mode: replacement.configuration.mode,
                    configuration:
                        projectConfigurationControlView(replacement.configuration),
                });
            } catch (error) {
                if (command.operation === 'revokeAccount'
                    && error instanceof QualifiedConnectedAccountCredentialConflictError
                    && error.code === 'managed_resources_review_required' && error.resources) {
                    return Object.freeze({ status: 'removalReviewRequired' as const, account: command.account,
                        resources: Object.freeze([...error.resources]) });
                }
                const { code, diagnostic } = projectConnectedAccountFailure(error, {
                    code: { fallback: 'connected_account_control_unavailable' }, phase: 'connected_account.control' });
                const controlStatus = (
                    error
                    && typeof error === 'object'
                    && 'controlStatus' in error
                    && error.controlStatus === 'conflict'
                ) || code === 'connected_account_configuration_consequence_stale'
                    ? 'conflict' as const
                    : 'unavailable' as const;
                return Object.freeze(controlStatus === 'unavailable' && diagnostic
                    ? { status: controlStatus, code, diagnostic } : { status: controlStatus, code });
            }
        },
        async execute(command, options) {
            const attemptId = 'attemptId' in command ? command.attemptId : null;
            const before = attemptId ? attempts.inspectObservability(attemptId) : null;
            const directService = command.operation === 'beginConnect'
                ? command.service
                : command.operation === 'beginReconnect'
                    ? command.account.service
                    : null;
            const report = (input: Readonly<{
                status: ConnectedAccountAttemptResponse['status'];
                attemptId: string | null;
                code: unknown;
                diagnostic: unknown;
            }>) => {
                const context = input.attemptId
                    ? attempts.inspectObservability(input.attemptId) ?? before
                    : before;
                const service = context?.service ?? directService;
                logAuthenticationAttempt({
                    operation: command.operation,
                    service,
                    attemptId: input.attemptId,
                    status: input.status,
                    code: safeLogCode(input.code),
                    diagnostic: input.diagnostic,
                    settlementPhase: context?.settlementPhase ?? 'notPrepared',
                });
            };
            try {
            const response = await executeConnectedAccountAuthenticationCommand({ attempts, command,
                ...(options?.signal ? { signal: options.signal } : {}),
                ...(params.persistence.attempts.assertAuthenticationActionAllowed
                    ? { assertBeginAllowed: params.persistence.attempts.assertAuthenticationActionAllowed } : {}),
            });
            report({
                status: response.status,
                attemptId: 'attemptId' in response ? response.attemptId ?? attemptId : attemptId,
                code: 'code' in response ? response.code : null,
                diagnostic: 'diagnostic' in response ? response.diagnostic : null,
            });
            return response;
            } catch (error) {
                const { code, diagnostic } = projectConnectedAccountFailure(error, {
                    code: { fallback: 'connected_account_attempt_unavailable' }, phase: 'connected_account.authentication' });
                report({ status: 'unavailable', attemptId, code, diagnostic: diagnostic ?? null });
                throw error;
            }
        },
    });
}

export function createUnavailableConnectedAccountDaemonPersistence():
ConnectedAccountDaemonPersistence {
    return Object.freeze({
        profiles: Object.freeze({
            list: async () => Object.freeze([]),
        }),
        configuration: Object.freeze({
            read: async () => null,
            replace: async () => Object.freeze({
                status: 'unavailable' as const,
                code: 'connected_account_configuration_persistence_unavailable',
            }),
            destroyAttempt: async () => undefined,
            secrets: Object.freeze({
                admit: async () => undefined,
                has: async () => false,
                read: async () => null,
            }),
        }),
        attempts: Object.freeze({
            accounts: Object.freeze({
                readExact: async () => null,
            }),
            oauth: Object.freeze({
                create: async () => {
                    throw new Error('Connected-account OAuth transaction owner is unavailable');
                },
            }),
            settlement: Object.freeze({
                settle: async () => Object.freeze({
                    status: 'unavailable' as const,
                    code: 'connected_account_persistence_unavailable',
                }),
            }),
        }),
    });
}
