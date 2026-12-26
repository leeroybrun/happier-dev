import * as React from 'react';
import { ACCOUNT_BLOCK_GAUGE_LABEL_FORMATTER } from '@/components/settings/connectedServices/account/accountBlockFormatters';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { formatResetCountdown, readResetCountdownWakeAtMs } from '@/sync/domains/connectedServices/formatResetCountdown';
import { formatMoment } from '@/utils/datetime/formatMoment';

const ALWAYS_FOCUSED = Object.freeze({ get: () => true, subscribe: () => () => {} });
import { HappierDisclosureToggle } from '@happier-dev/plugin-ui/presentation';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { DisclosedCodeText, useCoreDisclosureToggleBinding } from '@/components/ui/lists/DisclosureCaret';
import { hasSessionUsageLimitResetElapsed, presentSessionRuntimeIssue, presentSessionStartupFailureCause, type SessionActivationFailureRecovery } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { WarningActionBanner } from '@/components/sessions/shell/view/WarningActionBanner';
import { nowServerMs } from '@/sync/runtime/time';
import { t } from '@/text';
import { useHostActivelyViewed as useViewed } from '@/utils/runtime/useHostActivelyViewed';
import type { SessionUsageLimitRecoveryBannerPresentation } from './sessionUsageLimitRecoveryPresentation';
import { useUsageLimitAccountLabel } from './useUsageLimitAccountLabel';

type Props = React.ComponentProps<typeof WarningActionBanner> & Readonly<{
    temporaryThrottle?: SessionUsageLimitRecoveryBannerPresentation['temporaryThrottle'];
    quotaRetryAtMs?: number | null;
    /** The limit's reset from its presentation; null says the provider gave none, absent says nothing. */
    resetAtMs?: number | null;
    /** The surface's focus, followed by subscription; the countdown ticks only while focused. Absent means focused. */
    surfaceFocus?: Readonly<{ get: () => boolean; subscribe: (listener: () => void) => () => void }>;
    runtimeIssue?: SessionRuntimeIssueV1 | null;
    /** Opens the account picker. */
    onUseAnotherAccount?: () => void;
    /** Moves the limited pool to its next usable account. */
    onSwitchAccountNow?: () => void;
    onManagePool?: () => void;
    hasPinnedPool?: boolean;
    accountRecoveryIsPrimary?: boolean;
    /** The Session waits for the reset; Check now stays offered beside whatever else the card ranks. */
    waiting?: boolean;
    /** The Session presenter's recovery for input blocked behind this limit; the card offers it, not a second line. */
    deliveryRecovery?: SessionActivationFailureRecovery | null;
    /** The limited account's name, said with its reset in the description. */
    accountLabel?: string | null;
}>;

// The clock subscription belongs to this leaf; a tick never rerenders SessionView or its transcript.
export function SessionUsageLimitRecoveryBanner({ temporaryThrottle, quotaRetryAtMs = null, resetAtMs, surfaceFocus = ALWAYS_FOCUSED, runtimeIssue, onUseAnotherAccount, onSwitchAccountNow, onManagePool, hasPinnedPool, accountRecoveryIsPrimary, waiting, deliveryRecovery, accountLabel, ...props }: Props) {
    const issue = presentSessionRuntimeIssue(runtimeIssue);
    // The title owns the limit; a cause line only adds a localized cause, never the runtime's generic preview.
    const localizedCause = !temporaryThrottle && runtimeIssue && runtimeIssue.failureCause?.code !== 'usage_limit'
        ? presentSessionStartupFailureCause(runtimeIssue.code, runtimeIssue) : null;
    const accountRecoveryLabel = issue.recovery
        ?? (hasPinnedPool || onManagePool || deliveryRecovery === 'choose_account'
            ? t('session.pendingActivation.actions.chooseAccount') : null);
    const usageLimit = runtimeIssue?.usageLimit;
    const switchPool = usageLimit?.recoverability === 'switch_account' && usageLimit.connectedService?.groupId && !hasPinnedPool && !onManagePool
        ? onSwitchAccountNow : undefined;
    const disclosure = useCoreDisclosureToggleBinding();
    const [detailsOpen, setDetailsOpen] = React.useState(false);
    const viewed = useViewed();
    const focused = React.useSyncExternalStore(surfaceFocus.subscribe, surfaceFocus.get, surfaceFocus.get);
    const overloadDeadline = temporaryThrottle?.nextCheckAtMs ?? null;
    const deadline = overloadDeadline ?? quotaRetryAtMs;
    const serverOffsetMs = nowServerMs() - Date.now();
    const resetDeadline = resetAtMs ?? null;
    const readNextWake = React.useCallback((localNowMs: number) => {
        const nowMs = localNowMs + serverOffsetMs;
        const resetWake = resetDeadline !== null && !hasSessionUsageLimitResetElapsed(resetDeadline, nowMs) ? resetDeadline : null;
        if (deadline === null || deadline <= nowMs) return resetWake === null ? null : resetWake - serverOffsetMs;
        const retryWake = overloadDeadline !== null
            ? nowMs + ((deadline - nowMs) % 1_000 || 1_000)
            : readResetCountdownWakeAtMs(nowMs, deadline);
        const nextWake = retryWake === null ? resetWake : resetWake === null ? retryWake : Math.min(retryWake, resetWake);
        return nextWake === null ? null : nextWake - serverOffsetMs;
    }, [deadline, overloadDeadline, resetDeadline, serverOffsetMs]);
    const localNowMs = useSessionListRuntimeDeadlineNowMs(readNextWake,
        viewed && focused && readNextWake(Date.now()) !== null);
    const nowMs = localNowMs + serverOffsetMs;
    const resetElapsed = hasSessionUsageLimitResetElapsed(resetDeadline, nowMs);
    const details = [
        resetDeadline !== null && resetElapsed
            ? t('session.usageLimitRecovery.banner.resetAt', { time: formatMoment(resetDeadline, nowMs) }) : null,
        issue.details,
    ].filter(Boolean).join('\n');
    const seconds = overloadDeadline === null ? 0 : Math.max(0, Math.ceil((overloadDeadline - nowMs) / 1_000));
    const attempt = (temporaryThrottle?.attemptCount ?? 0) + (overloadDeadline !== null ? 1 : 0);
    const quotaDuration = quotaRetryAtMs !== null && quotaRetryAtMs > nowMs
        ? formatResetCountdown(nowMs, quotaRetryAtMs, ACCOUNT_BLOCK_GAUGE_LABEL_FORMATTER)
        : null;
    const retryBody = quotaRetryAtMs !== null && quotaDuration !== null
        ? t('session.usageLimitRecovery.banner.retryAt', { time: formatMoment(quotaRetryAtMs, nowMs), duration: quotaDuration })
        : props.body;
    const accountCopy = !accountLabel ? null
        : temporaryThrottle?.kind === 'rate_limit' ? t('session.usageLimitRecovery.banner.accountRateLimited', { account: accountLabel })
        : temporaryThrottle ? accountLabel
        : t('session.usageLimitRecovery.banner.accountReached', { account: accountLabel });
    const accountLine = [accountCopy,
        resetAtMs === undefined || resetElapsed ? null : resetAtMs === null ? t('usage.board.plans.resetNotGiven')
            : t('usage.board.plans.capacityResets', { time: formatMoment(resetAtMs, nowMs) })]
        .filter(Boolean).join(' · ');
    const body = [localizedCause !== props.title ? localizedCause : null,
        // Without an account the reset starts the line, so it starts with a capital.
        accountLabel ? accountLine : accountLine.charAt(0).toLocaleUpperCase() + accountLine.slice(1), retryBody].filter(Boolean).join('\n');
    // One primary and one secondary: the account recovery when offered, else the first recovery the caller
    // ranked. A running wait adds a quieter Check now. The quiet Hide is the composer banner's own dismissal, not a recovery.
    const onAccountAction = switchPool ?? onUseAnotherAccount;
    const accountAction = accountRecoveryLabel && onAccountAction && !accountRecoveryIsPrimary ? {
        key: 'use-another-account', label: accountRecoveryLabel, accessibilityLabel: accountRecoveryLabel,
        testID: `${props.testID}-switch-account`, disabled: props.disabled, onPress: onAccountAction,
    } : null;
    const callerActions = props.secondaryActions ?? [];
    const recoveryActions = callerActions.filter(action => action.key !== 'hide');
    // Beside a pool switch the wait is the other way on; a second switch would only repeat the first.
    const waitAction = recoveryActions.find(action => action.key === 'enable');
    const recoveryAction = waitAction ?? accountAction ?? (onManagePool ? undefined : recoveryActions[0]);
    const checkNow = waiting ? recoveryActions.find(action => action.key === 'check_now') : undefined;
    const secondaryActions = [...callerActions.filter(action => action.key === 'hide'),
        ...(checkNow && checkNow !== recoveryAction ? [{ ...checkNow, variant: 'quiet' as const }] : []),
        ...(onManagePool ? [{ key: 'manage-pool', label: t('multiProviderPools.manage'), accessibilityLabel: t('multiProviderPools.manage'),
            testID: `${props.testID}-manage-pool`, onPress: onManagePool }] : []),
        ...(recoveryAction ? [recoveryAction] : [])];
    return <WarningActionBanner
        {...props}
        content={<>{props.content}{details ? <>
            <HappierDisclosureToggle testID={`${props.testID}-details-toggle`} label={t('common.details')}
                open={detailsOpen} onPress={() => setDetailsOpen(open => !open)}
                caret={disclosure.renderCaret(detailsOpen)} renderLabel={disclosure.renderLabel} focusColor={disclosure.focusColor} />
            {detailsOpen ? <DisclosedCodeText testID={`${props.testID}-details-code`}>{details}</DisclosedCodeText> : null}
        </> : null}</>}
        onActionPress={accountRecoveryIsPrimary && !switchPool && onUseAnotherAccount ? onUseAnotherAccount : props.onActionPress}
        secondaryActions={secondaryActions}
        title={props.title && overloadDeadline !== null && seconds > 0
            ? t('session.usageLimitRecovery.retryCountdown', { title: props.title, seconds, attempt })
            : props.title}
        body={temporaryThrottle && seconds === 0 && attempt > 0
            ? `${body} · ${t('session.usageLimitRecovery.overloadAttempt', { attempt })}`
            : body}
    />;
}

/**
 * The card as the Session mounts it: the limited account is named by the shared target presenter here,
 * in the leaf that exists only while the card shows.
 */
export function SessionUsageLimitRecoveryCard({ serverId, viewerOwnsSession, ...props }: Omit<Props, 'accountLabel'> & Readonly<{
    serverId: string | null | undefined;
    viewerOwnsSession: boolean;
}>) {
    const accountLabel = useUsageLimitAccountLabel(props.runtimeIssue, serverId, viewerOwnsSession);
    return <SessionUsageLimitRecoveryBanner {...props} accountLabel={accountLabel} />;
}
