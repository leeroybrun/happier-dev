import { describe, expect, it, vi } from 'vitest';

import {
    applyConnectedAccountRequestAuthRecovery,
    refreshExpiredConnectedAccountRequestAuthReplacement,
    type ConnectedAccountRequestAuthRecoveryInput,
} from './ConnectedAccountRequestAuthRecovery';

const resolved = {
    account: {
        service: {
            pluginId: 'happier.agent.codex',
            localId: 'openai-codex',
        },
        accountId: 'primary',
    },
    group: {
        groupId: 'fallbacks',
        generation: 7,
    },
    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
} as const;

function recoveryInput(
    overrides: Partial<ConnectedAccountRequestAuthRecoveryInput> = {},
): ConnectedAccountRequestAuthRecoveryInput {
    return {
        resolved,
        failure: {
            class: 'quota',
            evidence: {
                httpStatus: 429,
                retryAfterMs: 1_000,
                limitCategory: 'rate_limit',
                quotaScope: 'account',
                evidenceSource: { kind: 'structured' },
            },
        },
        refreshCredential: vi.fn(async () => false),
        switchAfterClassifiedFailure: vi.fn(async () => ({ status: 'switched' })),
        recordTemporaryRetry: vi.fn(async () => ({ status: 'recorded' as const })),
        ...overrides,
    };
}

describe('ConnectedAccountRequestAuthRecovery', () => {
    it.each(['cancelled', 'retired'] as const)('refuses freshness effects when the requester is %s during the account read', async kind => {
        const controller = new AbortController();
        let current = true;
        await expect(refreshExpiredConnectedAccountRequestAuthReplacement({
            resolved, signal: controller.signal,
            readAccounts: async () => {
                if (kind === 'cancelled') controller.abort();
                else current = false;
                return [];
            },
            refreshCoordinator: { refreshQualifiedConnectedAccountCredentialForSpawnPreflight: async () => {
                throw new Error('Retired requester must not start credential health or refresh effects');
            } },
            assertCurrent() { if (!current) throw new Error('requester_retired'); },
        })).rejects.toThrow(kind === 'cancelled' ? /abort/i : 'requester_retired');
    });
    it('does not assess replacement freshness after the source revision advances again or its account disappears', async () => {
        const profile = {
            ref: resolved.account, status: 'connected' as const, authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned' as const, credentialRevision: 'csr_1123456789ABCDEFGHJKMNPQRS',
            configurationReady: false, configurationRevision: null, kind: null, expiresAt: null,
            displayName: 'primary', scopes: [],
        };
        for (const accounts of [[], [profile]]) {
            await expect(refreshExpiredConnectedAccountRequestAuthReplacement({
                resolved, signal: new AbortController().signal, readAccounts: async () => accounts,
                refreshCoordinator: { refreshQualifiedConnectedAccountCredentialForSpawnPreflight: async () => {
                    throw new Error('A removed or superseded credential must not reach refresh');
                } },
                assertCurrent() {},
            })).resolves.toBeUndefined();
        }
    });
    it('preserves a novel qualified service identity through request-time group recovery', async () => {
        const service = {
            pluginId: 'example.connected-accounts',
            localId: 'service/with/path',
        } as const;
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));

        await expect(applyConnectedAccountRequestAuthRecovery({
            resolved: {
                ...resolved,
                account: {
                    service,
                    accountId: 'primary',
                },
            },
            failure: {
                class: 'quota',
                evidence: {
                    limitCategory: 'usage_limit',
                    quotaScope: 'account',
                    evidenceSource: { kind: 'structured' },
                },
            },
            refreshCredential: vi.fn(async () => false),
            switchAfterClassifiedFailure,
            recordTemporaryRetry: vi.fn(async () => ({ status: 'recorded' as const })),
        } as unknown as ConnectedAccountRequestAuthRecoveryInput)).resolves.toMatchObject({
            effect: 'switch_account',
            decision: {
                action: 'switch_account',
                serviceId: service,
            },
        });
        expect(switchAfterClassifiedFailure).toHaveBeenCalledWith(expect.objectContaining({
            serviceId: service,
            groupId: 'fallbacks',
            observedProfileId: 'primary',
        }));
    });

    it('delegates account-scoped limits to the canonical group-switch application owner', async () => {
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));
        const input = recoveryInput({ switchAfterClassifiedFailure });

        await expect(applyConnectedAccountRequestAuthRecovery(input)).resolves.toMatchObject({
            effect: 'switch_account',
            decision: {
                action: 'switch_account',
                reason: 'rate_limit',
            },
        });
        expect(switchAfterClassifiedFailure).toHaveBeenCalledWith({
            serviceId: resolved.account.service,
            groupId: 'fallbacks',
            observedProfileId: 'primary',
            expectedFailureSource: {
                profileId: 'primary',
                credentialRevision:
                    'csr_0123456789ABCDEFGHJKMNPQRS',
                groupGeneration: 7,
            },
            reason: 'rate_limit',
            retryAfterMs: 1_000,
            limitCategory: 'rate_limit',
            quotaScope: 'account',
        });
    });

    // Codes as the managed runtime reports them from OpenRouter's documented refusals:
    // https://openrouter.ai/docs/api_reference/limits.md#handling-402-errors
    it.each([
        ['openrouter_credits', 402],
        ['openrouter_key_limit', 402],
        ['openrouter_key_limit', 403],
        ['credit_balance_exhausted', 402],
        ['openrouter_free_tier_daily', 429],
        ['insufficient_quota', 429],
    ] as const)('moves the pool on when %s (%i) says the account is used up', async (providerCode, httpStatus) => {
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));
        const recordTemporaryRetry = vi.fn(async () => ({ status: 'recorded' as const }));
        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: { class: 'quota', evidence: { httpStatus, providerCode, resetAtMs: 1_791_763_200_000,
                limitCategory: httpStatus === 429 ? 'rate_limit' : 'usage_limit', quotaScope: 'unknown', evidenceSource: { kind: 'structured' } } },
            switchAfterClassifiedFailure, recordTemporaryRetry,
        }))).resolves.toMatchObject({ effect: 'switch_account', accountExhausted: true });
        expect(switchAfterClassifiedFailure).toHaveBeenCalledWith(expect.objectContaining({
            groupId: 'fallbacks', observedProfileId: 'primary', reason: 'usage_limit',
            limitCategory: 'usage_limit', resetsAtMs: 1_791_763_200_000,
        }));
        expect(recordTemporaryRetry).not.toHaveBeenCalled();
    });

    it.each([
        ['openrouter_in_flight_budget:in_flight_budget_exhausted', 402, 'usage_limit', 8_000, 'temporary_retry'],
        ['openrouter_credits:weight_exceeds_budget', 402, 'usage_limit', undefined, 'none'],
        [undefined, 429, 'rate_limit', undefined, 'temporary_retry'],
    ] as const)('stays on the account for %s (%i)', async (providerCode, httpStatus, limitCategory, retryAfterMs, effect) => {
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));
        const result = await applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: { class: 'quota', evidence: { httpStatus, ...(providerCode ? { providerCode } : {}),
                ...(retryAfterMs ? { retryAfterMs } : {}),
                limitCategory, quotaScope: 'unknown', evidenceSource: { kind: 'structured' } } },
            switchAfterClassifiedFailure,
        }));
        expect(result).toMatchObject({ effect });
        expect(result).not.toHaveProperty('accountExhausted');
        expect(switchAfterClassifiedFailure).not.toHaveBeenCalled();
    });

    it.each(['provider', 'unknown'] as const)(
        'keeps %s-scoped rate limits on the same account without arming session continuation',
        async (quotaScope) => {
            const refreshCredential = vi.fn(async () => false);
            const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));
            const recordTemporaryRetry = vi.fn(async () => ({ status: 'recorded' as const }));

            await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
                failure: {
                    class: 'quota',
                    evidence: {
                        httpStatus: 429,
                        limitCategory: 'rate_limit',
                        quotaScope,
                        evidenceSource: { kind: 'structured' },
                    },
                },
                refreshCredential,
                switchAfterClassifiedFailure,
                recordTemporaryRetry,
            }))).resolves.toMatchObject({
                effect: 'temporary_retry',
                decision: { action: 'temporary_retry' },
            });

            expect(refreshCredential).not.toHaveBeenCalled();
            expect(switchAfterClassifiedFailure).not.toHaveBeenCalled();
            expect(recordTemporaryRetry).toHaveBeenCalledWith({
                service: resolved.account.service,
                accountId: 'primary',
                groupId: 'fallbacks',
                groupGeneration: 7,
                limitCategory: 'rate_limit',
                quotaScope,
                retryAfterMs: null,
                resetAtMs: null,
                providerCode: null,
            });
        },
    );

    it('does not claim that a temporary retry was applied when the backoff owner is unavailable', async () => {
        const recordTemporaryRetry = vi.fn(async () => ({
            status: 'unavailable' as const,
            reason: 'backoff_owner_unavailable' as const,
        }));

        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: {
                class: 'quota',
                evidence: {
                    httpStatus: 429,
                    limitCategory: 'capacity',
                    quotaScope: 'unknown',
                    evidenceSource: { kind: 'structured' },
                },
            },
            recordTemporaryRetry,
        }))).resolves.toMatchObject({
            effect: 'temporary_retry_unavailable',
            decision: { action: 'temporary_retry' },
            temporaryRetry: {
                status: 'unavailable',
                reason: 'backoff_owner_unavailable',
            },
        });
    });

    it('uses the existing credential refresh owner before considering an auth group switch', async () => {
        const refreshCredential = vi.fn(async () => true);
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));

        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: {
                class: 'authentication',
                evidence: {
                    httpStatus: 401,
                    limitCategory: 'auth_invalid',
                    quotaScope: 'unknown',
                    evidenceSource: { kind: 'structured' },
                },
            },
            refreshCredential,
            switchAfterClassifiedFailure,
        }))).resolves.toMatchObject({
            effect: 'refresh',
            decision: { action: 'refresh' },
        });

        expect(refreshCredential).toHaveBeenCalledWith({
            account: resolved.account,
            expectedCredentialRevision:
                'csr_0123456789ABCDEFGHJKMNPQRS',
        });
        expect(switchAfterClassifiedFailure).not.toHaveBeenCalled();
    });

    it('falls through the same policy to group switching only after auth refresh fails', async () => {
        const refreshCredential = vi.fn(async () => false);
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));

        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: {
                class: 'authentication',
                evidence: {
                    httpStatus: 401,
                    limitCategory: 'auth_invalid',
                    quotaScope: 'unknown',
                    evidenceSource: { kind: 'structured' },
                },
            },
            refreshCredential,
            switchAfterClassifiedFailure,
        }))).resolves.toMatchObject({
            effect: 'switch_account',
            decision: {
                action: 'switch_account',
                reason: 'auth_expired',
            },
        });
        expect(refreshCredential).toHaveBeenCalledOnce();
        expect(switchAfterClassifiedFailure).toHaveBeenCalledWith({
            serviceId: resolved.account.service,
            groupId: 'fallbacks',
            observedProfileId: 'primary',
            expectedFailureSource: {
                profileId: 'primary',
                credentialRevision:
                    'csr_0123456789ABCDEFGHJKMNPQRS',
                groupGeneration: 7,
            },
            reason: 'auth_expired',
            limitCategory: 'auth_invalid',
            quotaScope: 'unknown',
        });
    });

    it('maps a canonical stale-source rejection directly to stale request-auth recovery', async () => {
        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            switchAfterClassifiedFailure: vi.fn(async () => ({
                status: 'stale_context' as const,
                generation: 8,
            })),
        }))).resolves.toMatchObject({
            effect: 'stale_context',
            decision: {
                action: 'switch_account',
            },
        });
    });

    it('keeps unknown evidence diagnostic-only', async () => {
        const refreshCredential = vi.fn(async () => false);
        const switchAfterClassifiedFailure = vi.fn(async () => ({ status: 'switched' }));

        await expect(applyConnectedAccountRequestAuthRecovery(recoveryInput({
            failure: {
                class: 'quota',
                evidence: {
                    limitCategory: 'unknown',
                    quotaScope: 'unknown',
                    evidenceSource: { kind: 'structured' },
                },
            },
            refreshCredential,
            switchAfterClassifiedFailure,
        }))).resolves.toMatchObject({
            effect: 'none',
        });
        expect(refreshCredential).not.toHaveBeenCalled();
        expect(switchAfterClassifiedFailure).not.toHaveBeenCalled();
    });
});
