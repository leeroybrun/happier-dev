import {
    QualifiedConnectedAccountGroupV4Schema,
    QualifiedConnectedAccountGroupActiveAccountV4Schema,
    QualifiedConnectedAccountGroupMemberMutationV4Schema,
    QualifiedConnectedAccountGroupMemberV4Schema,
    QualifiedConnectedAccountGroupRuntimeStatePatchV4Schema,
    buildProviderAccountUsageRecordId,
    buildQualifiedPluginContributionKey,
    QualifiedConnectedAccountListResponseV4Schema,
    type QualifiedConnectedAccountGroupV4,
    type QualifiedConnectedAccountServiceRef,
} from '@happier-dev/protocol';
import { describe, expect, it, vi } from 'vitest';
import { ConnectedServicePoolSelectionGetRequestV1Schema, ConnectedServicePoolSelectionGetResponseV1Schema } from '@happier-dev/protocol/connect/connectedServicePoolSelection';

import { isOwnedQualifiedConnectedAccountGroupMemberV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { QualifiedConnectedAccountGroupConflictError } from '@/api/client/qualifiedConnectedAccountApi';
import { applyConnectedAccountRequestAuthRecovery } from '../requestAuth/ConnectedAccountRequestAuthRecovery';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '../accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from './createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';
import { createProviderAccountUsageStore } from '../accountUsage/store';
import { acknowledgeConnectedServiceLaunchGeneration } from '../resolveConnectedServiceAuthForLaunch';
import { InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry } from '../accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';

const service = {
    pluginId: 'example.connected-accounts',
    localId: 'service/with/path',
} as const;
const primaryCredentialRevision = 'csr_aaaaaaaaaaaaaaaaaaaaaa';
const backupCredentialRevision = 'csr_bbbbbbbbbbbbbbbbbbbbbb';
const replacementCredentialRevision = 'csr_cccccccccccccccccccccc';

function group(input: Readonly<{
    activeConnectedAccountId: string;
    generation: number;
    runtimeStateRevision: number;
    includePrimary?: boolean;
}>): QualifiedConnectedAccountGroupV4 {
    return QualifiedConnectedAccountGroupV4Schema.parse({
        v: 1,
        ref: { service, groupId: 'fallbacks' },
        incarnation: 'qualified-group-row-fallbacks',
        displayName: 'Fallbacks',
        policy: {
            ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
            autoSwitch: true,
        },
        activeConnectedAccountId: input.activeConnectedAccountId,
        generation: input.generation,
        runtimeStateRevision: input.runtimeStateRevision,
        state: {},
        createdAt: 1,
        updatedAt: 1,
        members: [
            ...(input.includePrimary === false ? [] : [{
                v: 1,
                connectedAccountId: 'primary',
                priority: 10,
                enabled: true,
                state: {},
                createdAt: 1,
                updatedAt: 1,
            }]),
            {
                v: 1,
                connectedAccountId: 'backup',
                priority: 20,
                enabled: true,
                state: {},
                createdAt: 2,
                updatedAt: 2,
            },
        ],
    });
}

function accounts(
    input: Readonly<{
        accountService?: QualifiedConnectedAccountServiceRef;
        primaryRevision?: string;
        primaryConfigurationRevision?: string | null;
        includePrimary?: boolean;
    }> = {},
) {
    return QualifiedConnectedAccountListResponseV4Schema.parse({
        service,
        accounts: [
            ...(input.includePrimary === false ? [] : [{
                ref: {
                    service: input.accountService ?? service,
                    accountId: 'primary',
                },
                status: 'connected',
                authenticationModeId: 'oauth',
                revisionSemantics: 'revisioned',
                credentialRevision:
                    input.primaryRevision
                    ?? primaryCredentialRevision,
                configurationReady: true,
                configurationRevision:
                    input.primaryConfigurationRevision === undefined
                        ? 'configuration-primary'
                        : input.primaryConfigurationRevision,
                scopes: [],
            }]),
            {
                ref: {
                    service: input.accountService ?? service,
                    accountId: 'backup',
                },
                status: 'connected',
                authenticationModeId: 'oauth',
                revisionSemantics: 'revisioned',
                credentialRevision: backupCredentialRevision,
                configurationReady: true,
                configurationRevision: null,
                scopes: [],
            },
        ],
    });
}

function resolved() {
    return {
        account: { service, accountId: 'primary' },
        group: { groupId: 'fallbacks', generation: 7 },
        credentialRevision: primaryCredentialRevision,
    } as const;
}

function accountScopedUsageFailure() {
    return {
        class: 'quota',
        evidence: {
            limitCategory: 'usage_limit',
            quotaScope: 'account',
            evidenceSource: { kind: 'structured' },
        },
    } as const;
}

describe('createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator', () => {
    it.each([
        { requestedModel: 'model-b', exhaustedModel: 'model-a', blockedModel: null, selected: 'primary', includeRequestedMeter: true },
        { requestedModel: 'model-a', exhaustedModel: 'model-a', blockedModel: null, selected: null, includeRequestedMeter: true },
        { requestedModel: 'model-b', exhaustedModel: null, blockedModel: null, selected: null, includeRequestedMeter: true },
        { requestedModel: 'model-b', exhaustedModel: 'model-a', blockedModel: 'model-b', selected: null, includeRequestedMeter: true },
        { requestedModel: 'model-b', exhaustedModel: 'model-a', blockedModel: null, selected: 'primary', includeRequestedMeter: false },
    ])('limits quota exhaustion to its model ($exhaustedModel → $requestedModel; entitlement $blockedModel; requested meter $includeRequestedMeter)', async ({ requestedModel, exhaustedModel, blockedModel, selected, includeRequestedMeter }) => {
        const currentGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 0 });
        if (blockedModel) currentGroup.members[0]!.state.modelUnavailableUntilMsByModelId = { [blockedModel]: 100_000 };
        const listed = accounts();
        listed.accounts[1]!.status = 'needs_reauth';
        const store = createProviderAccountUsageStore();
        const recordKey = { providerId: 'example', accountSubjectId: 'primary', subjectKind: 'account' as const, quotaScope: 'account' as const };
        store.recordSnapshot({
            v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
            providerId: 'example', accountSubject: { kind: 'providerSubject', id: 'primary' },
            observedAtMs: 900, fetchedAtMs: 900, staleAfterMs: 60_000,
            source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
            meters: [
                { meterId: 'limited', label: 'Limited allowance', used: 100, limit: 100, unit: 'unknown',
                    remainingPct: 0, utilizationPct: 100, resetsAt: 100_000, status: 'ok',
                    modelId: exhaustedModel, limitScope: exhaustedModel ? 'model' : 'account', details: {} },
                ...(includeRequestedMeter ? [{ meterId: 'model-b', label: 'Other allowance', used: 20, limit: 100, unit: 'unknown',
                    remainingPct: 80, utilizationPct: 20, resetsAt: 100_000, status: 'ok',
                    modelId: 'model-b', limitScope: 'model', details: {} } as const] : []),
            ],
        }, { sources: [{ serviceId: buildQualifiedPluginContributionKey(service), profileId: 'primary',
            bindingKind: 'group_member', groupId: 'fallbacks', groupGeneration: 7 }] });
        const forbiddenEffect = async (): Promise<never> => { throw new Error('Selection read must not change the pool'); };
        // Only Home HTTP responses are substituted. Store, quota projection,
        // account health, coordinator and candidate selection are real owners.
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'fixture', nowMs: () => 1_000, accountUsageStore: store,
            api: { readGroup: async () => currentGroup, listAccounts: async () => listed,
                setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect },
            applyGeneration: acknowledgeConnectedServiceLaunchGeneration,
        });
        const request = ConnectedServicePoolSelectionGetRequestV1Schema.parse({
            machineId: 'machine', group: { service, groupId: 'fallbacks' }, modelId: requestedModel,
        });
        const result = await coordinator.readSelection({ serviceId: request.group.service, groupId: request.group.groupId, modelId: request.modelId });
        expect(result.selection.selected?.profileId ?? null).toBe(selected);
        expect(result.selection.excluded).toContainEqual({ profileId: 'backup', reason: 'auth_invalid' });
        if (selected === null) expect(result.selection.excluded).toContainEqual(expect.objectContaining({ profileId: 'primary', reason: blockedModel ? 'plan_unavailable' : 'quota_exhausted' }));
        if (!includeRequestedMeter) {
            // Pre-turn switching has no model context; the selection read above
            // owns model-specific quota filtering.
            await expect(coordinator.switchBeforeTurn({ serviceId: service, groupId: 'fallbacks',
                observedProfileId: 'primary', reason: 'soft_threshold' }))
                .resolves.toMatchObject({ status: 'no_eligible_member' });
        }
    });

    it('never persists a limiter for an unknown failed member', async () => {
        const updates: unknown[] = [];
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'unknown-member', nowMs: () => 1_000,
            api: { readGroup: async () => group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 }),
                listAccounts: async () => accounts(),
                setActiveAccount: async () => group({ activeConnectedAccountId: 'backup', generation: 8, runtimeStateRevision: 3 }),
                updateRuntimeState: async input => {
                    updates.push(input);
                    return group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 4 });
                },
            },
            applyGeneration: async () => ({ ok: true, mode: 'hot_apply' }),
        });
        await coordinator.switchAfterClassifiedFailure({ serviceId: service, groupId: 'fallbacks',
            reason: 'usage_limit', observedProfileId: null, quotaScope: 'account' });
        expect(updates).toEqual([]);
    });
    it('cancels pre-commit lease waiting without releasing its transaction owner', async () => {
        const leases = new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry();
        const owner = leases.acquire({ serviceId: 'quota-service', groupId: 'fallbacks' });
        const waiter = leases.acquire({ serviceId: 'quota-service', groupId: 'fallbacks' });
        if (owner.kind !== 'owner' || waiter.kind !== 'loser') throw new Error('expected one transaction owner and one waiter');
        const controller = new AbortController();
        const cancelled = new Error('quota loop stopped');
        let settled = false;
        const waiting = waiter.waitForOwner({ ...{ signal: controller.signal } }).catch(error => error)
            .then(result => { settled = true; return result; });
        controller.abort(cancelled);
        try {
            await vi.waitFor(() => expect(settled).toBe(true));
            expect(await waiting).toBe(cancelled);
            expect(leases.acquire({ serviceId: 'quota-service', groupId: 'fallbacks' }).kind).toBe('loser');
        } finally {
            owner.completeResult({ status: 'auto_switch_disabled', generation: 7 });
            owner.finish();
            await waiting;
        }
        const nextOwner = leases.acquire({ serviceId: 'quota-service', groupId: 'fallbacks' });
        expect(nextOwner.kind).toBe('owner');
        if (nextOwner.kind === 'owner') nextOwner.finish();
    });

    it.each(['group', 'accounts'] as const)('cancels pre-commit %s HTTP for a stopped quota tick', async phase => {
        const controller = new AbortController();
        const cancelled = new Error('quota loop stopped');
        let requestSignal: AbortSignal | undefined;
        let requestStarted = false;
        let release: () => void = () => {};
        let settled = false;
        const block = async (signal?: AbortSignal) => {
            requestSignal = signal;
            requestStarted = true;
            await new Promise<void>((resolve, reject) => {
                release = resolve;
                signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
        };
        const forbiddenEffect = async (): Promise<never> => { throw new Error('cancelled read must not switch'); };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'cancellation-account', nowMs: () => 1_000,
            api: {
                // Qualified Home HTTP is the boundary; state loading and selection stay real.
                readGroup: async input => {
                    if (phase === 'group') await block(input.signal);
                    return group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
                },
                listAccounts: async input => { if (phase === 'accounts') await block(input.signal); return accounts(); },
                setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect,
            },
            applyGeneration: forbiddenEffect,
        });
        const switching = coordinator.switchBeforeTurn({ serviceId: service, groupId: 'fallbacks',
            reason: 'soft_threshold', ...{ signal: controller.signal } }).catch(error => error)
            .then(error => { settled = true; return error; });
        await vi.waitFor(() => expect(requestStarted).toBe(true));
        controller.abort(cancelled);
        try {
            await vi.waitFor(() => {
                expect(requestSignal?.aborted).toBe(true);
                expect(settled).toBe(true);
            });
            expect(await switching).toBe(cancelled);
        } finally {
            release();
            await switching;
        }
    });

    it.each(['usage_limit', 'manual'])('selects recovered priority quota from the persisted %s selection provenance', async lastSwitchReason => {
        const base = group({ activeConnectedAccountId: 'backup', generation: 7, runtimeStateRevision: 3 });
        const currentGroup = QualifiedConnectedAccountGroupV4Schema.parse({
            ...base,
            members: [...base.members, { ...base.members[0]!, connectedAccountId: 'exhausted', priority: 5 }],
            policy: { ...base.policy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 0 },
            state: { lastSwitchReason, lastSwitchAt: 400, activeSince: { accountId: 'backup', atMs: 400 } },
        });
        const accountUsageStore = createProviderAccountUsageStore();
        for (const [profileId, remainingPct] of [['exhausted', 0], ['primary', 37], ['backup', 9]] as const) {
            const recordKey = { providerId: 'example', accountSubjectId: profileId, subjectKind: 'subscription' as const, quotaScope: 'account' as const };
            accountUsageStore.recordSnapshot({
                v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey, providerId: 'example',
                accountSubject: { kind: 'providerSubject', id: profileId },
                observedAtMs: 900, fetchedAtMs: 900, staleAfterMs: 60_000, source: 'runtimeSignal',
                confidence: 'confirmed', state: 'loaded_data',
                meters: [{ meterId: 'weekly', label: 'Weekly', used: 100 - remainingPct, limit: 100,
                    unit: 'credits', utilizationPct: 100 - remainingPct, remainingPct, resetsAt: null,
                    status: 'ok', details: { limitCategory: 'usage_limit' } }],
            }, { sources: [{ serviceId: buildQualifiedPluginContributionKey(service), profileId,
                bindingKind: 'group_member', groupId: 'fallbacks', groupGeneration: 7 }] });
        }
        const listed = accounts();
        listed.accounts.push({ ...listed.accounts[0]!, ref: { service, accountId: 'exhausted' } });
        const forbiddenEffect = async () => { throw new Error('selection read must not mutate'); };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'read-token', nowMs: () => 1_000, accountUsageStore,
            api: { readGroup: async () => currentGroup, listAccounts: async () => listed,
                setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect },
            applyGeneration: forbiddenEffect,
        });
        const result = await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks' });
        expect(result.selection.selected?.profileId).toBe(lastSwitchReason === 'usage_limit' ? 'primary' : 'backup');
    });

    it('reads selection from the live group and stored quota without preparing or switching', async () => {
        const activeSince = { accountId: 'primary', atMs: 100 };
        const currentGroup = QualifiedConnectedAccountGroupV4Schema.parse({
            ...group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 }),
            state: { activeSince, lastSwitchAt: activeSince.atMs },
        });
        const accountUsageStore = createProviderAccountUsageStore();
        const recordKey = { providerId: 'example', accountSubjectId: 'backup', subjectKind: 'subscription' as const, quotaScope: 'account' as const };
        accountUsageStore.recordSnapshot({
            v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
            providerId: 'example', accountSubject: { kind: 'providerSubject', id: 'backup' },
            observedAtMs: 900, fetchedAtMs: 900, staleAfterMs: 60_000,
            source: 'runtimeSignal', confidence: 'confirmed', state: 'loaded_data',
            meters: [{ meterId: 'weekly', label: 'Weekly', used: 70, limit: 100, unit: 'credits', utilizationPct: 70, remainingPct: 30, resetsAt: 100_000, status: 'ok', details: { limitCategory: 'usage_limit' } }],
        }, { sources: [{
            serviceId: buildQualifiedPluginContributionKey(service), profileId: 'backup',
            bindingKind: 'group_member', groupId: 'fallbacks', groupGeneration: 7,
        }] });
        const forbiddenEffect = async () => { throw new Error('read must not mutate or refresh'); };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'read-token', nowMs: () => 1_000,
            accountUsageStore,
            api: { readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect },
            applyGeneration: forbiddenEffect, prepareCandidateForSwitch: forbiddenEffect,
            probeQuotaSnapshotsForGroup: forbiddenEffect,
        });
        const result = await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks' });
        expect(result).toMatchObject({
            activeAccountRef: { service, accountId: 'primary' },
            activeSince,
        });
        expect(ConnectedServicePoolSelectionGetResponseV1Schema.parse({ group: currentGroup.ref, ...result })).toEqual({ group: currentGroup.ref, ...result });
        expect(result.observedAtMs).toBe(1_000);
        expect(result.selection.selected?.profileId).toBe('primary');
        expect(result.selection.decisionTrace.orderedEligibleCandidates.map((candidate) => candidate.profileId)).toEqual(['backup', 'primary']);
        expect(result.selection.decisionTrace.orderedEligibleCandidates[0]?.leastLimitedScore).toBe(30);
        expect(result.selection.decisionTrace.sticky).toBe(true);
        expect(currentGroup.activeConnectedAccountId).toBe('primary');
        expect(currentGroup.generation).toBe(7);
        const priority = await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks',
            hypothetical: { strategy: 'priority' } });
        expect(priority.selection.decisionTrace.orderedEligibleCandidates.map(candidate => candidate.profileId)).toEqual(['primary', 'backup']);
        expect(priority.hypothetical).toEqual({ strategy: 'priority', atMs: 1_000 });
        const future = await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks',
            hypothetical: { atMs: 100_001 } });
        expect(future.observedAtMs).toBe(1_000);
        expect(future.hypothetical).toEqual({ strategy: currentGroup.policy.strategy, atMs: 100_001 });
        expect(future.selection.decisionTrace.candidates.every(candidate => candidate.quotaEvidence.status === 'stale_or_missing')).toBe(true);
        expect(future.selection.decisionTrace.orderedEligibleCandidates.every(candidate => candidate.leastLimitedScore === null)).toBe(true);
        expect(await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks' })).toEqual(result);
        expect(currentGroup.generation).toBe(7);
    });

    it.each(['missing-clock', 'mismatched-clock', 'manual-selection'] as const)(
        'reads the persisted active account with truthful selection time for %s',
        async scenario => {
            const activeSince = { accountId: scenario === 'mismatched-clock' ? 'backup' : 'primary', atMs: 100 };
            const base = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
            const currentGroup = QualifiedConnectedAccountGroupV4Schema.parse({
                ...base,
                policy: { ...base.policy, ...(scenario === 'manual-selection' ? { strategy: 'manual' } : {}) },
                // A legacy lastSwitchAt is not an identity-bound current selection time.
                state: { lastSwitchAt: 50, ...(scenario === 'missing-clock' ? {} : { activeSince }) },
            });
            const forbiddenEffect = async () => { throw new Error('read must not mutate or refresh'); };
            const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'read-token', nowMs: () => 1_000,
                api: { readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                    setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect },
                applyGeneration: forbiddenEffect, prepareCandidateForSwitch: forbiddenEffect,
                probeQuotaSnapshotsForGroup: forbiddenEffect,
            });
            const result = await coordinator.readSelection({ serviceId: service, groupId: 'fallbacks' });
            expect(result).toMatchObject({
                activeAccountRef: { service, accountId: 'primary' },
                activeSince: scenario === 'manual-selection' ? activeSince : null,
            });
            expect(ConnectedServicePoolSelectionGetResponseV1Schema.parse({ group: currentGroup.ref, ...result })).toEqual({ group: currentGroup.ref, ...result });
            if (scenario === 'manual-selection') {
                expect(result.selection.selected).toBeNull();
                expect(result.selection.reason).toBe('manual_strategy');
            }
        },
    );

    it('refuses a selection read when captured requester authority retires during hydration', async () => {
        let current = true;
        const currentGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
        const forbiddenEffect = async () => { throw new Error('read must not mutate'); };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'read-token', nowMs: () => 1_000, isCurrent: async () => current,
            api: { readGroup: async () => currentGroup, listAccounts: async () => { current = false; return accounts(); },
                setActiveAccount: forbiddenEffect, updateRuntimeState: forbiddenEffect },
            applyGeneration: forbiddenEffect,
        });
        await expect(coordinator.readSelection({ serviceId: service, groupId: 'fallbacks' })).rejects.toThrow('requester_session_not_current');
    });
    it('does not commit an Account group after requester admission is lost during its read', async () => {
        let current = true;
        let currentGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
        const setActiveAccount = vi.fn(async () => {
            currentGroup = group({ activeConnectedAccountId: 'backup', generation: 8, runtimeStateRevision: 3 });
            return currentGroup;
        });
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'bob-token', nowMs: () => 1_000,
            isCurrent: async () => current,
            api: {
                readGroup: async () => currentGroup,
                listAccounts: async () => { current = false; return accounts(); },
                setActiveAccount,
                updateRuntimeState: async () => currentGroup,
            },
            applyGeneration: async () => ({ ok: true as const, mode: 'spawn_next_turn' as const }),
        });
        await coordinator.switchBeforeTurn({ sessionId: 'bob-session', serviceId: service,
            groupId: 'fallbacks', reason: 'auth_expired', observedProfileId: 'primary' }).catch(() => undefined);
        expect(currentGroup.activeConnectedAccountId).toBe('primary');
        expect(setActiveAccount).not.toHaveBeenCalled();
    });

    it.each([true, false])('PORT-PS-AB selects before disabling the active model-ineligible member (replacement %s)', async usable => {
        const baseGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
        const borrowedMember = {
            v: 1,
            memberKey: 'borrowed-share',
            teamCredential: { teamId: 'upstream-team', resourceId: 'upstream-share' },
            priority: 30,
            enabled: true,
            state: { autoDisabledReason: 'model_not_entitled' },
            createdAt: 3,
            updatedAt: 3,
        } satisfies QualifiedConnectedAccountGroupV4['members'][number];
        let currentGroup = QualifiedConnectedAccountGroupV4Schema.parse({
            ...baseGroup,
            members: [...baseGroup.members, borrowedMember],
            policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, autoSwitch: true, autoDisablePlanInvalidAccounts: true },
        });
        const borrowedBefore = currentGroup.members.at(-1);
        if (!usable) currentGroup = { ...currentGroup, members: currentGroup.members.map(member =>
            isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === 'backup'
            ? { ...member, state: { authInvalidUntilMs: 100_000 } } : member) };
        const effects: string[] = [];
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'server-token', nowMs: () => 1_000,
            api: {
                readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                setActiveAccount: async ({ mutation }) => {
                    const selection = QualifiedConnectedAccountGroupActiveAccountV4Schema.parse(mutation);
                    if (!('connectedAccountId' in selection)) throw new Error('Expected to select an owned member');
                    effects.push('select:' + selection.connectedAccountId);
                    return currentGroup = { ...currentGroup, activeConnectedAccountId: selection.connectedAccountId, generation: currentGroup.generation + 1 };
                },
                updateRuntimeState: async ({ patch }) => {
                    const { memberStates } = QualifiedConnectedAccountGroupRuntimeStatePatchV4Schema.parse(patch).runtimeState;
                    currentGroup = { ...currentGroup, runtimeStateRevision: currentGroup.runtimeStateRevision + 1,
                        members: currentGroup.members.map(member => {
                            if (!isOwnedQualifiedConnectedAccountGroupMemberV4(member)) return member;
                            const change = memberStates.find(change =>
                                'connectedAccountId' in change && change.connectedAccountId === member.connectedAccountId);
                            return change ? { ...member, state: change.state } : member;
                        }) };
                    return currentGroup;
                },
                updateMember: async ({ mutation }) => {
                    const change = QualifiedConnectedAccountGroupMemberMutationV4Schema.parse(mutation);
                    if (!('connectedAccountId' in change)) throw new Error('Expected to disable an owned member');
                    const { connectedAccountId, state } = change;
                    effects.push('disable:' + connectedAccountId);
                    // Simulate the real server fallback: disabling the active member chooses priority, so doing this first is wrong.
                    if (currentGroup.activeConnectedAccountId === connectedAccountId) effects.push('server-fallback');
                    return currentGroup = { ...currentGroup, generation: currentGroup.generation + 1,
                        members: currentGroup.members.map(member =>
                            isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === connectedAccountId
                                ? QualifiedConnectedAccountGroupMemberV4Schema.parse({ ...member, enabled: false, state: state ?? member.state }) : member) };
                },
            },
            applyGeneration: async () => ({ ok: true, mode: 'spawn_next_turn' }),
        });
        await coordinator.switchAfterClassifiedFailure({ serviceId: service, groupId: 'fallbacks', reason: 'plan',
            limitCategory: 'plan_invalid', quotaScope: 'model', providerLimitId: 'gpt-5.6-sol', observedProfileId: 'primary', planType: 'free' });
        expect(effects).toEqual(usable ? ['select:backup', 'disable:primary'] : []);
        expect(currentGroup.activeConnectedAccountId).toBe(usable ? 'backup' : 'primary');
        expect(currentGroup.members.find(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === 'primary')).toMatchObject({
            enabled: !usable, state: { autoDisabledReason: 'model_not_entitled',
                modelUnavailableUntilMsByModelId: { 'gpt-5.6-sol': 1_000 + currentGroup.policy.cooldownMs } },
        });
        expect(currentGroup.members).toContainEqual(borrowedBefore);
    });

    it('PORT-PS-AB still disables an already inactive failed member without invoking server fallback', async () => {
        let currentGroup = group({ activeConnectedAccountId: 'backup', generation: 8, runtimeStateRevision: 3 });
        currentGroup = { ...currentGroup, policy: { ...currentGroup.policy, autoDisablePlanInvalidAccounts: true } };
        const disabled: string[] = [];
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({ token: 'server-token', nowMs: () => 1_000,
            api: { readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                setActiveAccount: async () => { throw new Error('The replacement is already selected'); },
                updateRuntimeState: async () => currentGroup,
                updateMember: async ({ mutation }) => {
                    const change = QualifiedConnectedAccountGroupMemberMutationV4Schema.parse(mutation);
                    if (!('connectedAccountId' in change)) throw new Error('Expected to disable an owned member');
                    const { connectedAccountId, state } = change;
                    expect(connectedAccountId).not.toBe(currentGroup.activeConnectedAccountId);
                    disabled.push(connectedAccountId);
                    return currentGroup = { ...currentGroup, generation: currentGroup.generation + 1,
                        members: currentGroup.members.map(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === connectedAccountId
                            ? QualifiedConnectedAccountGroupMemberV4Schema.parse({ ...member, enabled: false, state: state ?? member.state }) : member) };
                },
            }, applyGeneration: async () => ({ ok: true }),
        });
        await coordinator.switchAfterClassifiedFailure({ serviceId: service, groupId: 'fallbacks', observedProfileId: 'primary',
            reason: 'plan', limitCategory: 'plan_invalid', quotaScope: 'model', providerLimitId: 'restricted-model' });
        expect(disabled).toEqual(['primary']);
        expect(currentGroup.activeConnectedAccountId).toBe('backup');
    });

    it.each(['classified-model', 'live-model'])('PORT-PS-AB observes model eligibility and persists superseded plan evidence (%s)', async model => {
        let currentGroup = group({ activeConnectedAccountId: 'backup', generation: 8, runtimeStateRevision: 3 });
        currentGroup = { ...currentGroup, policy: { ...currentGroup.policy, autoDisablePlanInvalidAccounts: true },
            members: currentGroup.members.map(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === 'backup'
                ? QualifiedConnectedAccountGroupMemberV4Schema.parse({ ...member, state: { modelUnavailableUntilMsByModelId: { [model]: 100_000 } } }) : member) };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({ token: 'server-token', nowMs: () => 1_000,
            resolveRequiredModelIds: () => model === 'live-model' ? [model] : [],
            api: { readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                setActiveAccount: async () => { throw new Error('Observation must not select'); },
                updateRuntimeState: async () => { throw new Error('Inactive plan failure must use the existing member owner'); },
                updateMember: async ({ mutation }) => {
                    const change = QualifiedConnectedAccountGroupMemberMutationV4Schema.parse(mutation);
                    if (!('connectedAccountId' in change)) throw new Error('Expected to disable an owned member');
                    const { connectedAccountId, state } = change;
                    expect(connectedAccountId).toBe('primary');
                    return currentGroup = { ...currentGroup, generation: currentGroup.generation + 1,
                        members: currentGroup.members.map(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === connectedAccountId
                            ? QualifiedConnectedAccountGroupMemberV4Schema.parse({ ...member, enabled: false, state: state ?? member.state }) : member) };
                },
            }, applyGeneration: async () => ({ ok: true }),
        });
        await expect(coordinator.observeCurrentGenerationForRecovery({ serviceId: service, groupId: 'fallbacks', observedProfileId: 'primary',
            modelId: model === 'classified-model' ? model : undefined,
            failure: { reason: 'plan', limitCategory: 'plan_invalid', quotaScope: 'model', providerLimitId: 'classified-model', planType: 'free' },
        })).resolves.toMatchObject({ status: 'no_eligible_member', activeProfileId: 'backup',
            excluded: expect.arrayContaining([expect.objectContaining({ profileId: 'backup', reason: 'plan_unavailable' })]) });
        expect(currentGroup.members.find(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === 'primary')).toMatchObject({ enabled: false,
            state: { autoDisabledReason: 'model_not_entitled', modelUnavailableUntilMsByModelId: { 'classified-model': 1_000 + currentGroup.policy.cooldownMs } } });
    });

    it('PORT-PS-AB consumes live-session model requirements at the qualified owner', async () => {
        let currentGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
        currentGroup = { ...currentGroup, members: currentGroup.members.map(member => isOwnedQualifiedConnectedAccountGroupMemberV4(member) && member.connectedAccountId === 'backup'
            ? { ...member, state: { modelUnavailableUntilMsByModelId: { 'live-model': 100_000 } } } : member) };
        const effects: string[] = [];
        const options = { token: 'server-token', nowMs: () => 1_000, resolveRequiredModelIds: () => ['live-model'],
            api: { readGroup: async () => currentGroup, listAccounts: async () => accounts(),
                setActiveAccount: async () => { effects.push('commit'); return currentGroup; }, updateRuntimeState: async () => currentGroup },
            applyGeneration: async () => ({ ok: true as const }),
        };
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator(options);
        await expect(coordinator.switchAfterClassifiedFailure({ serviceId: service, groupId: 'fallbacks', observedProfileId: 'primary', reason: 'auth_expired' }))
            .resolves.toMatchObject({ status: 'no_eligible_member' });
        expect(effects).toEqual([]);
    });

    it('uses canonical qualified account-usage evidence before choosing a group fallback', async () => {
        const accountUsageStore = createProviderAccountUsageStore();
        const recordKey = { providerId: 'example', accountSubjectId: 'backup', subjectKind: 'subscription' as const, quotaScope: 'account' as const };
        accountUsageStore.recordSnapshot({
            v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
            providerId: 'example', accountSubject: { kind: 'providerSubject', id: 'backup' },
            observedAtMs: 900, fetchedAtMs: 900, staleAfterMs: 60_000,
            source: 'runtimeSignal', confidence: 'confirmed', state: 'loaded_data',
            meters: [{ meterId: 'weekly', label: 'Weekly', used: 100, limit: 100, unit: 'credits', utilizationPct: 100, remainingPct: 0, resetsAt: 100_000, status: 'ok', details: { limitCategory: 'usage_limit' } }],
        }, { sources: [{
            serviceId: buildQualifiedPluginContributionKey(service), profileId: 'backup',
            bindingKind: 'group_member', groupId: 'fallbacks', groupGeneration: 7,
        }] });
        const currentGroup = group({ activeConnectedAccountId: 'primary', generation: 7, runtimeStateRevision: 3 });
        const coordinator = createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
            token: 'server-token', nowMs: () => 1_000,
            accountUsageStore,
            api: {
                readGroup: async () => currentGroup,
                listAccounts: async () => accounts(),
                setActiveAccount: async () => { throw new Error('exhausted account must not be activated'); },
                updateRuntimeState: async () => currentGroup,
            },
            applyGeneration: async () => { throw new Error('exhausted account must not be applied'); },
        });
        await expect(coordinator.switchAfterClassifiedFailure({
            serviceId: service, groupId: 'fallbacks', reason: 'usage_limit', observedProfileId: 'primary',
        })).resolves.toMatchObject({
            status: 'no_eligible_member',
            excluded: expect.arrayContaining([expect.objectContaining({ profileId: 'backup', reason: 'quota_exhausted' })]),
        });
    });

    it.each([
        { generation: 7, failure: accountScopedUsageFailure() },
        { generation: 8, failure: accountScopedUsageFailure() },
        { generation: 7, failure: {
            class: 'quota',
            evidence: {
                limitCategory: 'usage_limit', quotaScope: 'workspace',
                providerCode: 'usage_limit_reached', resetAtMs: 1_798_033_200_000,
                evidenceSource: { kind: 'structured' },
            },
        } as const },
    ])('switches an unchanged $failure.evidence.quotaScope request-auth source at group generation $generation', async ({ generation, failure }) => {
        let currentGroup = group({
            activeConnectedAccountId: 'primary',
            generation,
            runtimeStateRevision: 3,
        });
        const updateRuntimeState = vi.fn(async () => {
            currentGroup = group({ activeConnectedAccountId: 'primary', generation, runtimeStateRevision: 4 });
            return currentGroup;
        });
        const setActiveAccount = vi.fn(async () => {
            currentGroup = group({
                activeConnectedAccountId: 'backup',
                generation: generation + 1,
                runtimeStateRevision: 5,
            });
            return currentGroup;
        });
        const applyGeneration = vi.fn(async () => ({
            ok: true as const,
            mode: 'spawn_next_turn' as const,
        }));
        const coordinator =
            createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'server-token',
                nowMs: () => 1_000,
                api: {
                    readGroup: vi.fn(async () => currentGroup),
                    listAccounts: vi.fn(async () => accounts()),
                    setActiveAccount,
                    updateRuntimeState,
                },
                applyGeneration,
            });

        await expect(applyConnectedAccountRequestAuthRecovery({
            resolved: resolved(),
            failure,
            refreshCredential: vi.fn(async () => false),
            switchAfterClassifiedFailure:
                coordinator.switchAfterClassifiedFailure.bind(coordinator),
            recordTemporaryRetry: vi.fn(async () => ({
                status: 'recorded' as const,
            })),
        })).resolves.toMatchObject({
            effect: 'switch_account',
            decision: {
                action: 'switch_account',
                serviceId: service,
            },
        });

        // The refused Account is remembered, so its pool doesn't come straight back to it.
        const resetAtMs = 'resetAtMs' in failure.evidence ? failure.evidence.resetAtMs : undefined;
        expect(updateRuntimeState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            patch: expect.objectContaining({ runtimeState: { memberStates: [{
                connectedAccountId: 'primary', state: expect.objectContaining({
                    lastFailureKind: 'usage_limit',
                    ...(resetAtMs === undefined ? {} : { quotaExhaustedUntilMs: resetAtMs, providerResetsAtMs: resetAtMs }),
                }),
            }] } }),
        }));
        expect(setActiveAccount).toHaveBeenCalledWith({
            token: 'server-token',
            mutation: {
                group: { service, groupId: 'fallbacks' },
                connectedAccountId: 'backup',
                expectedIncarnation: 'qualified-group-row-fallbacks',
                expectedGeneration: generation,
                expectedRuntimeStateRevision: 4,
                expectedSource: {
                    connectedAccountId: 'primary',
                    credentialRevision: primaryCredentialRevision,
                    configurationRevision: 'configuration-primary',
                },
                overrideRuntimeCooldown: true,
                switchReason: 'usage_limit',
            },
        });
        expect(applyGeneration).toHaveBeenCalledWith({
            serviceId: service,
            groupId: 'fallbacks',
            activeProfileId: 'backup',
            generation: generation + 1,
            credentialRevision: backupCredentialRevision,
            reason: 'usage_limit',
        });
        expect(setActiveAccount).toHaveBeenCalledOnce();
        expect(applyGeneration).toHaveBeenCalledOnce();
    });

    it.each([
        [
            'replacement credential',
            group({
                activeConnectedAccountId: 'primary',
                generation: 7,
                runtimeStateRevision: 3,
            }),
            accounts({
                primaryRevision: replacementCredentialRevision,
            }),
        ],
        [
            'different current group member',
            group({
                activeConnectedAccountId: 'backup',
                generation: 8,
                runtimeStateRevision: 3,
            }),
            accounts(),
        ],
        [
            'removed failed account',
            group({
                activeConnectedAccountId: 'backup',
                generation: 8,
                runtimeStateRevision: 3,
                includePrimary: false,
            }),
            accounts({ includePrimary: false }),
        ],
    ] as const)(
        'ignores request-auth evidence after a %s before any qualified group effect',
        async (_label, currentGroup, currentAccounts) => {
            const updateRuntimeState = vi.fn();
            const setActiveAccount = vi.fn();
            const applyGeneration = vi.fn();
            const coordinator =
                createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                    token: 'server-token',
                    nowMs: () => 1_000,
                    api: {
                        readGroup: vi.fn(async () => currentGroup),
                        listAccounts: vi.fn(async () => currentAccounts),
                        setActiveAccount,
                        updateRuntimeState,
                    },
                    applyGeneration,
                });

            await expect(applyConnectedAccountRequestAuthRecovery({
                resolved: resolved(),
                failure: accountScopedUsageFailure(),
                refreshCredential: vi.fn(async () => false),
                switchAfterClassifiedFailure:
                    coordinator.switchAfterClassifiedFailure.bind(
                        coordinator,
                    ),
                recordTemporaryRetry: vi.fn(async () => ({
                    status: 'recorded' as const,
                })),
            })).resolves.toMatchObject({
                effect: 'stale_context',
                decision: {
                    action: 'switch_account',
                },
            });
            expect(updateRuntimeState).not.toHaveBeenCalled();
            expect(setActiveAccount).not.toHaveBeenCalled();
            expect(applyGeneration).not.toHaveBeenCalled();
        },
    );

    it('revalidates replacement credentials returned after an awaited account read before any effect', async () => {
        const currentGroup = group({
            activeConnectedAccountId: 'primary',
            generation: 7,
            runtimeStateRevision: 3,
        });
        let releaseAccounts!: (
            value: ReturnType<typeof accounts>,
        ) => void;
        const pendingAccounts = new Promise<
            ReturnType<typeof accounts>
        >((resolve) => {
            releaseAccounts = resolve;
        });
        const listAccounts = vi.fn(async () => await pendingAccounts);
        const updateRuntimeState = vi.fn();
        const setActiveAccount = vi.fn();
        const applyGeneration = vi.fn();
        const coordinator =
            createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'server-token',
                nowMs: () => 1_000,
                api: {
                    readGroup: vi.fn(async () => currentGroup),
                    listAccounts,
                    setActiveAccount,
                    updateRuntimeState,
                },
                applyGeneration,
            });

        const recovery =
            applyConnectedAccountRequestAuthRecovery({
                resolved: resolved(),
                failure: accountScopedUsageFailure(),
                refreshCredential: vi.fn(async () => false),
                switchAfterClassifiedFailure:
                    coordinator.switchAfterClassifiedFailure.bind(
                        coordinator,
                    ),
                recordTemporaryRetry: vi.fn(async () => ({
                    status: 'recorded' as const,
                })),
            });
        await vi.waitFor(() => {
            expect(listAccounts).toHaveBeenCalledOnce();
        });
        releaseAccounts(accounts({
            primaryRevision: replacementCredentialRevision,
        }));

        await expect(recovery).resolves.toMatchObject({
            effect: 'stale_context',
        });
        expect(updateRuntimeState).not.toHaveBeenCalled();
        expect(setActiveAccount).not.toHaveBeenCalled();
        expect(applyGeneration).not.toHaveBeenCalled();
    });

    it('does not write failure state when the failed credential is replaced after the initial qualified read', async () => {
        const currentGroup = group({
            activeConnectedAccountId: 'primary',
            generation: 7,
            runtimeStateRevision: 3,
        });
        let currentAccounts = accounts();
        let listCount = 0;
        const listAccounts = vi.fn(async () => {
            listCount += 1;
            const observed = currentAccounts;
            if (listCount === 1) {
                queueMicrotask(() => {
                    currentAccounts = accounts({
                        primaryRevision:
                            replacementCredentialRevision,
                    });
                });
            }
            return observed;
        });
        const updateRuntimeState = vi.fn(async () => currentGroup);
        const setActiveAccount = vi.fn();
        const applyGeneration = vi.fn();
        const coordinator =
            createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'server-token',
                nowMs: () => 1_000,
                api: {
                    readGroup: vi.fn(async () => currentGroup),
                    listAccounts,
                    setActiveAccount,
                    updateRuntimeState,
                },
                applyGeneration,
            });

        await expect(applyConnectedAccountRequestAuthRecovery({
            resolved: resolved(),
            failure: accountScopedUsageFailure(),
            refreshCredential: vi.fn(async () => false),
            switchAfterClassifiedFailure:
                coordinator.switchAfterClassifiedFailure.bind(
                    coordinator,
                ),
            recordTemporaryRetry: vi.fn(async () => ({
                status: 'recorded' as const,
            })),
        })).resolves.toMatchObject({
            effect: 'stale_context',
        });
        expect(updateRuntimeState).not.toHaveBeenCalled();
        expect(setActiveAccount).not.toHaveBeenCalled();
        expect(applyGeneration).not.toHaveBeenCalled();
    });

    it.each([
        ['capacity', 'provider'],
        ['temporary_throttle', 'account'],
    ] as const)(
        'does not switch for %s with %s scope',
        async (limitCategory, quotaScope) => {
            const switchAfterClassifiedFailure = vi.fn();

            await expect(applyConnectedAccountRequestAuthRecovery({
                resolved: resolved(),
                failure: {
                    class: 'quota',
                    evidence: {
                        limitCategory,
                        quotaScope,
                        evidenceSource: { kind: 'structured' },
                    },
                },
                refreshCredential: vi.fn(async () => false),
                switchAfterClassifiedFailure,
                recordTemporaryRetry: vi.fn(async () => ({
                    status: 'recorded' as const,
                })),
            })).resolves.toMatchObject({
                effect: 'temporary_retry',
                decision: { action: 'temporary_retry' },
            });
            expect(switchAfterClassifiedFailure).not.toHaveBeenCalled();
        },
    );

    it('atomically rejects a cross-daemon configuration replacement with the same group generation', async () => {
        let currentGroup = group({
            activeConnectedAccountId: 'primary',
            generation: 7,
            runtimeStateRevision: 3,
        });
        let currentAccounts = accounts();
        const applyGeneration = vi.fn();
        const setActiveAccount = vi.fn(async (input) => {
            currentAccounts = accounts({
                primaryConfigurationRevision:
                    'configuration-replaced-remotely',
            });
            const currentPrimary = currentAccounts.accounts.find(
                (candidate) => candidate.ref.accountId === 'primary',
            );
            if (
                input.mutation.expectedSource.configurationRevision
                !== currentPrimary?.configurationRevision
            ) {
                throw new QualifiedConnectedAccountGroupConflictError({
                    code: 'connect_group_source_revision_conflict',
                });
            }
            throw new Error('stale source unexpectedly committed');
        });
        const coordinator =
            createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'server-token',
                nowMs: () => 1_000,
                api: {
                    readGroup: vi.fn(async () => currentGroup),
                    listAccounts: vi.fn(async () => currentAccounts),
                    setActiveAccount,
                    updateRuntimeState: vi.fn(async () => {
                        currentGroup = QualifiedConnectedAccountGroupV4Schema.parse({
                            ...currentGroup,
                            runtimeStateRevision: 4,
                        });
                        return currentGroup;
                    }),
                },
                applyGeneration,
            });

        await expect(coordinator.switchAfterClassifiedFailure({
            serviceId: service,
            groupId: 'fallbacks',
            observedProfileId: 'primary',
            reason: 'usage_limit',
        })).rejects.toMatchObject({
            code: 'connect_group_source_revision_conflict',
        });
        expect(setActiveAccount).toHaveBeenCalledWith(expect.objectContaining({
            mutation: expect.objectContaining({
                expectedSource: {
                    connectedAccountId: 'primary',
                    credentialRevision: primaryCredentialRevision,
                    configurationRevision: 'configuration-primary',
                },
            }),
        }));
        expect(applyGeneration).not.toHaveBeenCalled();
    });

    it('fails closed on a cross-service account-list response before selecting a candidate', async () => {
        const setActiveAccount = vi.fn();
        const applyGeneration = vi.fn();
        const coordinator =
            createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: 'server-token',
                nowMs: () => 1_000,
                api: {
                    readGroup: vi.fn(async () => group({
                        activeConnectedAccountId: 'primary',
                        generation: 7,
                        runtimeStateRevision: 3,
                    })),
                    listAccounts: vi.fn(async () => accounts({
                        accountService: {
                            pluginId: 'another.plugin',
                            localId: service.localId,
                        },
                    })),
                    setActiveAccount,
                    updateRuntimeState: vi.fn(),
                },
                applyGeneration,
            });

        await expect(coordinator.switchAfterClassifiedFailure({
            serviceId: service,
            groupId: 'fallbacks',
            observedProfileId: 'primary',
            reason: 'usage_limit',
        })).rejects.toThrow(
            'qualified_connected_account_list_service_mismatch',
        );
        expect(setActiveAccount).not.toHaveBeenCalled();
        expect(applyGeneration).not.toHaveBeenCalled();
    });
});
