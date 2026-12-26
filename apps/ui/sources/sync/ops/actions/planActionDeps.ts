import { HAPPIER_CLOUD_ORIGIN } from '@happier-dev/cli-common/happierCloud';
import { APP_ICON_LIST_ACTION_ID_V1, APP_ICON_SET_ACTION_ID_V1, SESSION_RETENTION_LEAVING_DISMISS_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import type { ActionExecutorDeps } from '@happier-dev/protocol';
import { BILLING_CHECKOUT_OPEN_ACTION_ID_V1, BILLING_MANAGE_OPEN_ACTION_ID_V1, BILLING_PLAN_CANCEL_ACTION_ID_V1, BILLING_PLAN_CHANGE_ACTION_ID_V1, BILLING_REFRESH_ACTION_ID_V1, BILLING_RESTORE_ACTION_ID_V1, SUPPORTER_CODE_APPLY_ACTION_ID_V1, SUPPORTER_GITHUB_LINK_ACTION_ID_V1 } from '@happier-dev/protocol/actions';
import { projectSupporterCreditsResult } from '@happier-dev/protocol/plans/supporterV1';
import { TEAM_BILLING_CHECKOUT_OPEN_ACTION_ID_V1, TEAM_BILLING_PORTAL_OPEN_ACTION_ID_V1 } from '@happier-dev/protocol/teams';
import { HOSTED_VOICE_PACK_OFFER_PREFIX_V1 } from '@happier-dev/protocol/voice/hostedVoice';

import { fetchAccountSupporter, patchSupporterProfile, PlanSurfaceRequestError, postBillingPlanCancel, postBillingPlanChange, postBillingRefresh, postSupporterLookup, postTeamBillingCheckout, postTeamBillingPortal } from '@/sync/api/account/apiAccountPlan';
import { listLeavingSessions } from '@/sync/api/session/apiSessionLeaving';
import { fetchSupportersWall } from '@/sync/api/supporters/fetchSupportersWall';
import { getAccountPlanEntry, loadAccountPlan } from '@/sync/domains/plans/accountPlanResource';
import { hasSupporterPerks } from '@/sync/domains/plans/supporterPerks';
import { getCachedReadyServerFeatures } from '@/sync/api/capabilities/getReadyServerFeatures';
import {
    applySupporterCode,
    claimGithubSponsorship,
    openBillingManage,
    openHappierVoicePackCheckout,
    openPlanCheckout,
    openSupporterCheckout,
    refreshBilling,
    restorePurchases,
    openBackupVaultCheckout,
    canApplySupporterCode,
    supportsHostedCheckout,
    usesAccountBilling,
} from '@/sync/domains/purchases/purchaseFlow';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual } from '@/sync/domains/scope/serverAccountScope';
import { writeLeavingFootDismissal } from '@/sync/domains/session/retention/leavingFootDismissal';
import { readRefreshedHostedVoiceBalance } from '@/sync/domains/voice/hostedVoiceBalanceResource';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readSessionSnapshotsForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { getSessionName } from '@/utils/sessions/sessionUtils';
import { openExternalUrl } from '@/utils/url/openExternalUrl';

import { withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';

function refusal(errorCode: string) {
    return { ok: false as const, errorCode, error: errorCode };
}

const opened = { opened: true } as const;

type PlanActions = NonNullable<ActionExecutorDeps['planActions']>;

function deviceIconActions(readEntitlement: (refresh: boolean) => Promise<Readonly<{
    supporterPerks: boolean;
    supporterIconsOffered: boolean;
}>>): Pick<PlanActions, typeof APP_ICON_LIST_ACTION_ID_V1 | typeof APP_ICON_SET_ACTION_ID_V1> {
    return {
        [APP_ICON_LIST_ACTION_ID_V1]: async () => {
            const { resolveAppIconHost } = await import('@/components/settings/appearance/appIcon/appIconHost');
            const host = resolveAppIconHost();
            if (!host) return { supported: false, currentIconId: null, icons: [] };
            const { appIconDisplayName, resolveAppIconAvailability } = await import('@/components/settings/appearance/appIcon/appIcons');
            const entitlement = await readEntitlement(true);
            const currentIconId = await host.readCurrentIconId();
            const icons = resolveAppIconAvailability(entitlement).map(({ icon, locked }) => ({ id: icon.id, name: appIconDisplayName(icon.id), locked }));
            return { supported: true, currentIconId, icons };
        },
        [APP_ICON_SET_ACTION_ID_V1]: async ({ input, context }) => {
            const { resolveAppIconHost } = await import('@/components/settings/appearance/appIcon/appIconHost');
            const host = resolveAppIconHost();
            if (!host) return refusal('app_icon_unavailable');
            const { findAppIcon, resolveAppIconAvailability } = await import('@/components/settings/appearance/appIcon/appIcons');
            const icon = findAppIcon(input.iconId);
            if (!icon) return refusal('invalid_parameters');
            const entitlement = await readEntitlement(false);
            const choice = resolveAppIconAvailability(entitlement).find(option => option.icon.id === icon.id);
            if (!choice || choice.locked) return refusal('supporter_required');
            context.signal?.throwIfAborted();
            try {
                await host.apply(icon);
            } catch {
                return refusal('app_icon_change_failed');
            }
            return { iconId: icon.id };
        },
    };
}

const publicActions = {
    'supporter.credits.list': async ({ context }) => projectSupporterCreditsResult(await fetchSupportersWall(context.signal)),
} satisfies PlanActions;

export function createPlanActionDeps(account: LazyActionAccountContext | undefined): PlanActions {
    if (!account) return {
        ...publicActions,
        ...deviceIconActions(async () => ({ supporterPerks: false, supporterIconsOffered: false })),
    };

    const captureFocusedAccount = () => {
        account.assertCurrent();
        const active = captureActiveServerAccountScopeLifetime();
        return active && areServerAccountScopesEqual(active.scope, account.accountLifetime.scope) ? active : null;
    };

    const readFocusedPlan = async (active = captureFocusedAccount()) => {
        if (!active) return null;
        if (!getAccountPlanEntry().data) await loadAccountPlan();
        account.assertCurrent();
        return active.isCurrent() ? getAccountPlanEntry().data : null;
    };

    const openTeamBillingLink = (
        postLink: typeof postTeamBillingCheckout,
        unavailable: string,
        openFailed: string,
    ): NonNullable<PlanActions[typeof TEAM_BILLING_CHECKOUT_OPEN_ACTION_ID_V1]> =>
        ({ input, context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            if (!supportsHostedCheckout()) return refusal(unavailable);
            try {
                const { url, checkoutId } = await postLink(input.teamId, signal, account.request, input.receiptEmail);
                account.assertCurrent();
                if (signal?.aborted) return refusal(unavailable);
                if (!await openExternalUrl(url)) return refusal(openFailed);
                return checkoutId ? { ...opened, checkoutId } : opened;
            } catch (error) {
                if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                throw error;
            }
        });

    return {
        ...publicActions,
        ...deviceIconActions(async refresh => {
            const active = captureFocusedAccount();
            const features = active && getCachedReadyServerFeatures({ serverId: active.scope.serverId });
            const offered = Boolean(features && (readServerEnabledBit(features, 'plans') === true || readServerEnabledBit(features, 'supporter') === true));
            const plan = offered ? (refresh ? await readFocusedPlan(active) : getAccountPlanEntry().data) : null;
            return { supporterPerks: hasSupporterPerks(plan), supporterIconsOffered: offered };
        }),
        [TEAM_BILLING_CHECKOUT_OPEN_ACTION_ID_V1]: openTeamBillingLink(postTeamBillingCheckout, 'checkout_unavailable', 'checkout_open_failed'),
        [TEAM_BILLING_PORTAL_OPEN_ACTION_ID_V1]: openTeamBillingLink(postTeamBillingPortal, 'portal_unavailable', 'portal_open_failed'),
        [BILLING_CHECKOUT_OPEN_ACTION_ID_V1]: ({ input: { offerId, interval, amountMinor, storeProductId, expectedStorePrice }, context }) =>
            withActionAccountRequestSignal(account, context.signal, async (signal) => {
                const active = captureFocusedAccount();
                if (!active) return refusal('checkout_unavailable');
                const { accountId } = account;
                const transport = { request: account.request, signal };
                const fixedPrice = amountMinor === undefined && storeProductId === undefined;
                let result;
                if (offerId.startsWith(HOSTED_VOICE_PACK_OFFER_PREFIX_V1)) {
                    if (interval !== 'once' || !fixedPrice || expectedStorePrice !== undefined) return refusal('checkout_unavailable');
                    result = await openHappierVoicePackCheckout({ offerId, accountId }, transport);
                } else {
                    const offers = (await readFocusedPlan(active))?.offers;
                    if (!offers) return refusal('checkout_unavailable');
                    if (interval === 'month' && fixedPrice && offers.backupVault?.some(offer => offer.offerId === offerId)) {
                        if (expectedStorePrice !== undefined) return refusal('checkout_unavailable');
                        result = await openBackupVaultCheckout({ offerId, accountId }, transport);
                    } else if (offerId === 'supporter' && offers.supporter && interval !== 'year') {
                        if (expectedStorePrice !== undefined) return refusal('checkout_unavailable');
                        try {
                            result = await openSupporterCheckout({
                                offer: offers.supporter, interval: interval === 'month' ? 'monthly' : 'once', accountId, amountMinor, storeProductId,
                            }, transport);
                        } catch (error) {
                            if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                            throw error;
                        }
                    } else {
                        const offer = offers.plans.find(candidate => candidate.id === offerId);
                        if (!offer || interval === 'once' || !fixedPrice) return refusal('checkout_unavailable');
                        result = await openPlanCheckout({ plan: offer, interval, accountId, expectedStorePrice }, transport);
                    }
                }
                if (result === 'opened') return opened;
                if (typeof result === 'object') {
                    if ('kind' in result) return { ...refusal(result.kind), details: { price: result.price } };
                    if ('error' in result) return refusal(result.error);
                    return { ...opened, ...result };
                }
                if (result === 'store_subscription_active' || result === 'polar_subscription_active' || result === 'plan_capacity_reached' || result === 'store_price_changed') return refusal(result);
                return refusal(result === 'unavailable' ? 'checkout_unavailable' : 'checkout_open_failed');
            }),
        [BILLING_PLAN_CHANGE_ACTION_ID_V1]: ({ input, context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            try {
                return await postBillingPlanChange(input, account.request, signal);
            } catch (error) {
                if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                throw error;
            }
        }),
        [BILLING_PLAN_CANCEL_ACTION_ID_V1]: ({ context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            try {
                return await postBillingPlanCancel(account.request, signal);
            } catch (error) {
                if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                throw error;
            }
        }),
        [BILLING_MANAGE_OPEN_ACTION_ID_V1]: async () => {
            const plan = await readFocusedPlan();
            if (!plan) return refusal('plans_unavailable');
            const result = await openBillingManage(plan.offers?.portalUrl ?? null, {
                accountId: account.accountId, source: plan.plan?.source ?? null,
            });
            if (result === 'opened') return opened;
            return refusal(result === 'customer_not_found' ? 'billing_portal_customer_not_found' : 'billing_manage_open_failed');
        },
        [BILLING_RESTORE_ACTION_ID_V1]: ({ context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            if (!await readFocusedPlan()) return refusal('plans_unavailable');
            try {
                const outcome = await restorePurchases(account.accountId, { request: account.request, signal });
                account.assertCurrent();
                return outcome ?? refusal('billing_restore_unavailable');
            } catch (error) {
                if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                throw error;
            }
        }),
        [BILLING_REFRESH_ACTION_ID_V1]: ({ input, context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            if (input.teamId) {
                if (!input.checkoutId) return refusal('invalid_parameters');
                try {
                    const checkoutReceipt = await postBillingRefresh(account.request, signal, { teamId: input.teamId, checkoutId: input.checkoutId });
                    account.assertCurrent();
                    return { ok: true as const, ...(checkoutReceipt ? { checkoutReceipt } : {}) };
                } catch (error) {
                    if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                    throw error;
                }
            }
            const active = captureFocusedAccount();
            if (!active || (!usesAccountBilling() && !await readFocusedPlan(active))) return refusal('plans_unavailable');
            let billing;
            try {
                billing = await refreshBilling(active.isCurrent, { request: account.request, signal }, input.checkoutId);
            } catch (error) {
                if (error instanceof PlanSurfaceRequestError && error.code) return refusal(error.code);
                throw error;
            }
            const voice = input.includeVoiceBalance && !signal?.aborted
                ? await readRefreshedHostedVoiceBalance(active) : undefined;
            account.assertCurrent();
            if (!active.isCurrent()) return refusal('action_account_scope_changed');
            const result = { ok: true as const, ...billing };
            if (voice) {
                if (voice.status === 'ready' && voice.data) return { ...result, voiceBalance: voice.data };
                if (!billing.checkoutReceipt) return refusal(voice.status === 'unavailable' ? 'voice_unavailable' : 'voice_balance_read_failed');
            }
            return result;
        }),
        [SUPPORTER_CODE_APPLY_ACTION_ID_V1]: async ({ input, context }) => {
            // A phone never takes a code, whatever the plan says.
            if (!supportsHostedCheckout()) return refusal('supporter_code_unsupported');
            if (!await readFocusedPlan()) return refusal('supporter_code_failed');
            if (!canApplySupporterCode()) return refusal('supporter_code_unsupported');
            if (context.surface === 'agent') {
                const { showPasteSupporterCodeModal } = await import('@/components/plans/offer/PasteSupporterCodeModal');
                context.signal?.throwIfAborted();
                if (!captureFocusedAccount()) return refusal('action_account_scope_changed');
                showPasteSupporterCodeModal();
                return opened;
            }
            if (!('code' in input)) return refusal('invalid_parameters');
            const result = await applySupporterCode(input.code);
            return result === 'applied' ? { applied: true } : refusal(`supporter_code_${result}`);
        },
        'supporter.profile.get': ({ context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            const current = await fetchAccountSupporter(signal, account.request);
            if (!current.record) return refusal('not_a_supporter');
            const profile = current.record.publicName !== undefined ? current.record
                : await postSupporterLookup(HAPPIER_CLOUD_ORIGIN, current.record.code, signal);
            account.assertCurrent();
            if (!profile) return refusal('not_a_supporter');
            return { publicName: profile.publicName ?? null, publicLink: profile.publicLink ?? null, label: Boolean(profile.githubLogin) };
        }),
        'supporter.profile.update': ({ input: { label, ...profile }, context }) => withActionAccountRequestSignal(account, context.signal, async (signal) => {
            const current = await fetchAccountSupporter(signal, account.request);
            if (!current.record) return refusal('not_a_supporter');
            if (label === true && !current.record.githubLogin) return refusal('github_link_required');
            const code = current.record.publicName === undefined ? current.record.code : undefined;
            account.assertCurrent();
            await patchSupporterProfile({ ...profile, ...(label === false ? { githubLogin: null } : {}) }, {
                cloudOrigin: HAPPIER_CLOUD_ORIGIN, code, signal, request: account.request,
            });
            return { ok: true };
        }),
        [SUPPORTER_GITHUB_LINK_ACTION_ID_V1]: async ({ input }) => {
            if (!await readFocusedPlan()) return refusal('plans_unavailable');
            return await claimGithubSponsorship(account.accountId, input.publishGitHubLogin) ? opened : refusal('github_link_unavailable');
        },
        [SESSION_RETENTION_LEAVING_DISMISS_ACTION_ID_V1]: async ({ input }) => {
            account.assertCurrent();
            writeLeavingFootDismissal(account.serverId, 'through' in input
                ? { leavingThrough: input.through, batchId: input.batchId }
                : { policyStartsAt: input.policyStartsAt });
            return { dismissed: true };
        },
        'session.retention.leaving.list': ({ context }) => withActionAccountRequestSignal(account, context.signal, (signal) =>
            runWithServerRequestAuthorityForServerAccountScope({
                scope: account.accountLifetime.scope,
                activeRequest: account.request,
                signal,
            }, authority => listLeavingSessions({
                request: authority.request,
                signal,
                assertScope: account.assertCurrent,
                readTitles: async sessionIds => {
                    const snapshots = await readSessionSnapshotsForAuthority({
                        authority, sessionIds, includeTurns: false, signal, isCurrent: account.accountLifetime.isCurrent,
                        isHistoricalSessionDemandCurrent: account.accountLifetime.isCurrent,
                    });
                    const titles = new Map<string, string>();
                    for (const [id, snapshot] of snapshots) {
                        if (snapshot.ok) titles.set(id, getSessionName(snapshot.snapshot.session, authority.scope.serverId, { snapshotOnly: true }));
                    }
                    return titles;
                },
            }))),
    };
}
