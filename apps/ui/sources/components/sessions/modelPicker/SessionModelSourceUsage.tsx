import * as React from 'react';
import { formatPercent } from '@happier-dev/protocol/usage/usageFormatting';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { formatProviderUsageAmount } from '@/components/settings/providers/ProviderConnectionUsageSection';
import { ProviderErrorItems } from '@/components/settings/providers/ProviderErrorItems';
import { Icon } from '@/components/ui/icons/Icon';
import { SurfaceAsOfLabel } from '@/components/ui/surfaces/SurfaceAsOfLabel';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import type { useProviderConnectionUsageForSource } from '@/providers/hooks/useProviderConnectionUsageForSource';
import { selectProviderConnectionUsageSummaryMeter } from '@/sync/domains/connectedServices/accountUsage/presentProviderConnectionUsage';
import { t } from '@/text';
import { formatResetAtTime } from '@/utils/time/formatResetAtTime';

type SourceUsage = ReturnType<typeof useProviderConnectionUsageForSource>;

/**
 * The browsed source's one balance or allowance, under its name: what is left, when it was read, and the
 * way to the connection's page, where the meters and their bars live. The pane's refresh re-reads it.
 * Never repeated per model.
 */
export const SessionModelSourceUsage = React.memo(function SessionModelSourceUsage(props: Readonly<{
    usage: Pick<SourceUsage, 'supported' | 'presentation' | 'refreshing' | 'failed' | 'pendingApproval'>
        & Partial<Pick<SourceUsage, 'browserMachineRequired'>>;
    onOpenApproval: (() => void) | null;
    onOpenConnection: () => void;
    comparisonLabel?: string;
}>) {
    const { theme } = useUnistyles();
    const { usage } = props;
    if (!usage.supported) return null;
    const { presentation } = usage;
    const meter = selectProviderConnectionUsageSummaryMeter(presentation);
    const failure = presentation.connectionError ?? presentation.sourceErrors[0]?.error
        ?? (usage.failed ? { code: 'usage_refresh_failed' } : null);
    const testID = 'model-picker-source-usage';
    const detailsLabel = t('common.details');
    return (
        <View testID={testID} style={styles.root}>
            {props.comparisonLabel ? <Text style={styles.sourceName}>{props.comparisonLabel}</Text> : null}
            <View testID={`${testID}:line`} style={styles.line}>
                {usage.browserMachineRequired ? (
                    <SurfaceStateCard size="line" kind="unavailable"
                        title={t('settingsProvidersCollection.usage.browserMachineRequired')} />
                ) : null}
                {!meter && failure ? (
                    // Nothing else to say about the source: the failure leads the line, and Details stays beside it.
                    <View style={styles.failureInLine}>
                        <ProviderErrorItems presentation="line" error={failure} />
                    </View>
                ) : null}
                {meter ? (
                    <Text testID={`${testID}:meter`} numberOfLines={1} style={styles.fact}>
                        {meter.label}{' '}
                        <Text style={[
                            styles.amount,
                            meter.tone === 'warning' ? styles.amountWarning : null,
                            meter.tone === 'danger' ? styles.amountDanger : null,
                        ]}>
                            {formatProviderUsageAmount(meter.amount, meter.unit, meter.currency)
                                ?? (meter.remainingPct === null ? null
                                    : t('connectedServices.quota.remaining', { percent: formatPercent(meter.remainingPct) }))}
                        </Text>
                    </Text>
                ) : !failure && usage.refreshing && !props.onOpenApproval ? (
                    <SurfaceStateCard testID={`${testID}:refreshing`} size="line" kind="loading" title={t('connectedServices.quota.refreshing')} />
                ) : null}
                {presentation.fetchedAt !== null ? <SurfaceAsOfLabel at={presentation.fetchedAt} testID={`${testID}:as-of`} /> : null}
                <HappierPressable
                    testID={`${testID}:details`}
                    accessibilityRole="link"
                    accessibilityLabel={props.comparisonLabel ? `${detailsLabel}, ${props.comparisonLabel}` : detailsLabel}
                    onPress={props.onOpenConnection}
                    style={styles.details}
                >
                    <Text style={styles.detailsText}>{detailsLabel}</Text>
                    <Icon name="caret-right" size={12} color={theme.colors.text.secondary} />
                </HappierPressable>
            </View>
            {meter?.resetAtMs != null ? (
                <Text testID={`${testID}:reset`} style={styles.fact}>
                    {t('settingsOverview.usageResets', { time: formatResetAtTime(meter.resetAtMs) })}
                </Text>
            ) : null}
            {usage.refreshing && props.onOpenApproval ? (
                <ActionApprovalPendingNotice
                    testID={`${testID}:approval`}
                    presentation="line"
                    message={t('settingsProvidersCollection.approvalPendingTitle')}
                    openLabel={t('settingsProvidersCollection.openApproval')}
                    onOpenApproval={props.onOpenApproval}
                />
            ) : null}
            {meter && failure ? (
                // The pane's refresh is the one retry; a failure only a key can fix leads to the connection.
                <ProviderErrorItems
                    presentation="line"
                    error={failure}
                    reviewConnection={props.onOpenConnection}
                    configureSecret={props.onOpenConnection}
                />
            ) : null}
        </View>
    );
});

const styles = StyleSheet.create((theme) => ({
    root: {
        gap: theme.space.s4,
    },
    sourceName: {
        ...Typography.variant('meta', 'medium'),
        color: theme.colors.text.primary,
    },
    line: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s8,
    },
    fact: {
        ...Typography.variant('meta'),
        color: theme.colors.text.secondary,
        flexShrink: 1,
    },
    amount: {
        ...Typography.variant('meta', 'medium'),
        color: theme.colors.text.primary,
        fontVariant: ['tabular-nums'],
    },
    amountWarning: {
        color: theme.colors.state.warning.textForeground,
    },
    amountDanger: {
        color: theme.colors.state.danger.textForeground,
    },
    failureInLine: {
        flexShrink: 1,
        minWidth: 0,
    },
    details: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space.s2,
        marginLeft: 'auto',
    },
    detailsText: {
        ...Typography.variant('meta'),
        color: theme.colors.text.secondary,
    },
}));
