import * as React from 'react';
import type { ProviderUsageSourceV1 } from '@happier-dev/protocol/providers/contributions';
import type { ProviderConnectedAccountUsageSourceV1 } from '@happier-dev/protocol/rpc/providers';
import type { PluginLocalizedStringV2 } from '@happier-dev/protocol/plugins/contributions/public-types';
import type { ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { SavedSecretSlotBindingsV1 } from '@happier-dev/protocol/providers/settings/v1';
import { readSavedSecretSlotBindingIdAtScopeV1, resolveSavedSecretSlotBindingIdV1 } from '@happier-dev/protocol/providers/settings/operationsV1';
import { StyleSheet } from 'react-native-unistyles';

import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import {
  UsageMeterRow,
  UsageMeterStack,
} from '@/components/settings/connectedServices/usage/UsageMeterRow';
import { UsageRefreshAction } from '@/components/settings/connectedServices/usage/UsageRefreshAction';
import { ProviderExternalLinkItem } from '@/components/settings/providers/ProviderExternalLinkItem';
import { ProviderSavedSecretControl } from '@/components/settings/providers/ProviderPageParts';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { SurfaceStateCard, type SurfaceStateAction } from '@/components/ui/surfaces/SurfaceStateCard';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { openExternalUrlWithFeedback } from '@/hooks/ui/useOpenExternalUrl';
import { useProviderActionClient } from '@/providers/actions/useProviderActionClient';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { useProviderConnectionUsage } from '@/providers/hooks/useProviderConnectionUsage';
import {
  isOverdrawnProviderAmount,
  presentProviderConnectionUsage,
  type ProviderConnectionUsagePresentation,
  type ProviderUsageMeterPresentation,
  type ProviderUsageScope,
} from '@/sync/domains/connectedServices/accountUsage/presentProviderConnectionUsage';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { t } from '@/text';
import { formatProviderUsageAmount } from '@/sync/domains/connectedServices/accountUsage/formatProviderUsageAmount';
export { formatProviderUsageAmount } from '@/sync/domains/connectedServices/accountUsage/formatProviderUsageAmount';

const SCOPE_TITLE_KEY = {
  key: 'settingsProvidersCollection.usage.scopeKey',
  account: 'settingsProvidersCollection.usage.scopeAccount',
} as const satisfies Record<ProviderUsageScope, string>;
const SOURCE_FAILED_KEY = {
  key: 'settingsProvidersCollection.usage.keyFailed',
  account: 'settingsProvidersCollection.usage.accountFailed',
} as const satisfies Record<ProviderUsageScope, string>;

/**
 * A Provider connection's Usage section (rendered only when its Provider declares usage sources): what
 * the provider reports (balances, spend, quotas), grouped by whose it is ("This key", "Account"), with the shared
 * usage header (as of, Refresh) and the optional billing key a source asks for. Presented demand
 * acquires once; an unbound billing key shows no account figures, only the field that adds one.
 */
export const ProviderConnectionUsageSection = React.memo(function ProviderConnectionUsageSection(props: Readonly<{
    connectionId: string;
    connectedAccountSource?: ProviderConnectedAccountUsageSourceV1;
    connectedAccountPlanLabel?: string | null;
    identity: string;
    providerName: string;
    websiteUrl?: string;
    keyUrl?: string;
    serverId: string | null;
    scope: ServerAccountScope | null;
    machineId: string | null;
    browserMachineRequired?: boolean;
    sources: readonly ProviderUsageSourceV1[];
    secretBindings: SavedSecretSlotBindingsV1 | undefined;
    active: boolean;
    /** Null while the selected machine belongs to another Account: the field explains why it is off. */
    onChooseBillingKey: ((slotId: string, event?: unknown) => void) | null;
    /** Null when the connection has no API key slot or the selected machine belongs to another Account. */
    onChooseApiKey: ((event?: unknown) => void) | null;
    localizeText?: (value: PluginLocalizedStringV2) => string;
}>) {
    const router = useRouter();
    const { refreshProviderConnectionUsage } = useProviderActionClient(props.serverId);
    const usage = useProviderConnectionUsage({
        scope: props.browserMachineRequired ? null : props.scope,
        connectionId: props.connectionId, connectedAccountSource: props.connectedAccountSource, machineId: props.machineId,
        identity: props.identity, secretBindings: props.secretBindings, active: props.active, invoke: refreshProviderConnectionUsage,
    });
    const { secretBindings, machineId, localizeText } = props;
    const isBillingKeySaved = React.useCallback(
        (slotId: string) => readSavedSecretSlotBindingIdAtScopeV1(secretBindings, null, slotId) !== null,
        [secretBindings],
    );
    const presentation = React.useMemo(() => presentProviderConnectionUsage({
        sources: props.sources,
        connectedAccountPlanLabel: props.connectedAccountPlanLabel,
        isBillingSlotBound: (slotId) => machineId
            ? resolveSavedSecretSlotBindingIdV1(secretBindings, machineId, slotId) !== null
            : isBillingKeySaved(slotId),
        view: usage.view, localizeText,
    }), [props.sources, props.connectedAccountPlanLabel, machineId, secretBindings, isBillingKeySaved, usage.view, localizeText]);
    const approvalHref = usage.pendingApproval?.href ?? null;
    const onOpenApproval = React.useMemo(
        () => approvalHref ? () => router.pushRetainingCurrent(approvalHref as never) : null,
        [approvalHref, router],
    );
    return (
        <ProviderConnectionUsageSectionView
            providerName={props.providerName}
            websiteUrl={props.websiteUrl}
            keyUrl={props.keyUrl}
            presentation={presentation}
            refreshing={usage.refreshing}
            failed={usage.failed}
            refresh={usage.refresh}
            browserMachineRequired={props.browserMachineRequired}
            onOpenApproval={onOpenApproval}
            isBillingKeySaved={isBillingKeySaved}
            onChooseBillingKey={props.onChooseBillingKey}
            onChooseApiKey={props.onChooseApiKey}
        />
    );
});

/** The section itself, from its presentation: the dev specimen renders every state through it. */
export const ProviderConnectionUsageSectionView = React.memo(function ProviderConnectionUsageSectionView(props: Readonly<{
    providerName: string;
    /** Where the person adds credit when the provider reports none left. */
    websiteUrl?: string;
    keyUrl?: string;
    presentation: ProviderConnectionUsagePresentation;
    refreshing: boolean;
    failed: boolean;
    refresh: (() => void) | null;
    browserMachineRequired?: boolean;
    /** Set while a refresh waits for the person's approval. */
    onOpenApproval: (() => void) | null;
    isBillingKeySaved: (slotId: string) => boolean;
    onChooseBillingKey: ((slotId: string, event?: unknown) => void) | null;
    onChooseApiKey: ((event?: unknown) => void) | null;
}>) {
    const styles = stylesheet;
    const { presentation, websiteUrl } = props;
    const spentKeyCap = (meter: ProviderUsageMeterPresentation) => meter.resetsNever === true
        && meter.amount?.kind === 'remainingOfLimit' && meter.amount.remaining <= 0;
    const keyCapReached = presentation.groups.some(group => group.scope === 'key' && group.meters.some(spentKeyCap));
    const creditRequired = presentation.groups.some(group => group.meters.some(meter =>
        isOverdrawnProviderAmount(meter.amount) && (group.scope !== 'key' || !spentKeyCap(meter))));
    const keyUrl = props.keyUrl;
    const keyCapAction = keyUrl ? { label: t('settingsProvidersCollection.usage.manageKey'),
        onPress: () => openExternalUrlWithFeedback(keyUrl) }
        : props.onChooseApiKey ? { label: t('settingsProvidersCollection.replace'), onPress: props.onChooseApiKey } : undefined;
    const testID = 'provider-connection-usage';
    const usageWarningTestID = `${testID}:${keyCapReached ? 'key-cap' : 'credit-required'}`;
    const retry = props.refresh ? { label: t('common.retry'), onPress: props.refresh } : undefined;
    const withTestID = (action: SurfaceStateAction | undefined, id: string) => action ? { ...action, testID: `${id}:action` } : undefined;
    // A stale Account or Machine grant is said once, by the switch that repairs it (Availability or Machines).
    const presentedConnectionError = presentation.connectionError ? presentProviderError(presentation.connectionError) : null;
    const connectionError = presentedConnectionError?.scope ? null : presentedConnectionError;
    // A failure the person fixes by choosing a key (the provider's typed recovery action) leads to that key's
    // picker, the writer its row uses; Retry stays for every other failure, since it cannot supply a key.
    const keyRecovery = (error: ProviderErrorV1, billingSlotId: string | null): SurfaceStateAction | undefined => {
        if (error.action !== 'add_secret' && error.action !== 'replace_secret') return undefined;
        const choose = billingSlotId === null ? props.onChooseApiKey
            : props.onChooseBillingKey ? (event?: unknown) => props.onChooseBillingKey?.(billingSlotId, event) : null;
        return choose ? {
            label: error.action === 'add_secret' ? t('settingsProvidersCollection.addKey') : t('settingsProvidersCollection.replace'),
            onPress: choose,
        } : undefined;
    };
    const sourceFailures = presentation.sourceErrors.map((failure) => ({ failure, recovery: keyRecovery(failure.error, failure.billingSlotId) }));
    // One Retry refreshes every source: it sits on the first failure that no key picker answers.
    const retryOwnerIndex = sourceFailures.findIndex(({ recovery }) => !recovery);
    const connectionRecovery = presentation.connectionError ? keyRecovery(presentation.connectionError, null) : undefined;
    // Without a machine nothing can be checked; the machine section says so once, with its picker. Usage keeps
    // only what needs no machine (a billing key), and stays away when there is none.
    const awaitingMachine = !props.refresh && !presentation.checked && !props.refreshing && !props.failed
        && !connectionError && !presentation.unsupported && !props.browserMachineRequired;
    if (awaitingMachine && presentation.groups.length === 0 && sourceFailures.length === 0 && presentation.billingSlots.length === 0) {
        return null;
    }
    return (
        <ItemGroup
            testID={testID}
            title={t('settings.usage')}
            description={t('settingsProvidersCollection.usage.description', { provider: props.providerName })}
            action={<UsageRefreshAction testID={testID} fetchedAt={presentation.fetchedAt} refresh={props.refresh} refreshing={props.refreshing} />}
        >
            {props.refreshing && props.onOpenApproval ? (
                <ActionApprovalPendingNotice presentation="line" testID={`${testID}:approval`}
                    message={t('settingsProvidersCollection.approvalPendingTitle')}
                    openLabel={t('settingsProvidersCollection.openApproval')}
                    onOpenApproval={props.onOpenApproval} />
            ) : props.refreshing ? (
                <SurfaceStateCard testID={`${testID}:refreshing`} size="line" kind="loading" title={t('connectedServices.quota.refreshing')} />
            ) : null}
            {presentation.groups.map((group) => (
                <SectionContentRow key={group.scope} testID={`${testID}:${group.scope}`}>
                    <Text style={styles.scope}>{t(SCOPE_TITLE_KEY[group.scope])}</Text>
                    <UsageMeterStack>
                        {group.meters.map((meter) => (
                            <UsageMeterRow
                                key={meter.meterId}
                                testID={`${testID}:meter:${meter.meterId}`}
                                label={meter.label}
                                // A window reported only as a share ("5-hour quota") reads as that share, like an account's.
                                amount={meter.amount === null && meter.remainingPct !== null ? undefined
                                    : formatProviderUsageAmount(meter.amount, meter.unit, meter.currency)}
                                remainingPct={meter.remainingPct}
                                resetsAt={meter.resetAtMs ?? null}
                                resetText={meter.resetsNever ? t('settingsProvidersCollection.usage.resetNever') : undefined}
                                tone={meter.tone}
                                estimated={meter.estimated}
                            />
                        ))}
                    </UsageMeterStack>
                </SectionContentRow>
            ))}
            {keyCapReached || creditRequired ? (
                <SurfaceStateCard testID={usageWarningTestID} size="line" kind="warning"
                    title={t(keyCapReached ? 'settingsProvidersCollection.usage.keyCapReached' : 'session.runtimeFailure.providerCreditRequired')}
                    action={withTestID(keyCapReached ? keyCapAction : websiteUrl ? { label: t('settingsProviders.links.providerWebsite'),
                        onPress: () => openExternalUrlWithFeedback(websiteUrl) } : undefined, usageWarningTestID)} />
            ) : null}
            {/* Each failed source says what failed; one Retry refreshes them all. */}
            {sourceFailures.map(({ failure, recovery }, index) => (
                <SurfaceStateCard
                    key={failure.sourceId}
                    testID={`${testID}:error:${failure.sourceId}`}
                    size="line"
                    kind={failure.lastGood ? 'warning' : 'error'}
                    title={t(SOURCE_FAILED_KEY[failure.scope])}
                    reason={t(presentProviderError(failure.error).titleKey)}
                    action={withTestID(recovery ?? (index === retryOwnerIndex ? retry : undefined), `${testID}:error:${failure.sourceId}`)}
                />
            ))}
            {props.browserMachineRequired ? (
                <SurfaceStateCard testID={`${testID}:browser-machine-required`} size="line" kind="unavailable"
                    title={t('settingsProvidersCollection.usage.browserMachineRequired')} />
            ) : connectionError ? (
                <SurfaceStateCard testID={`${testID}:error`} size="line" kind="error"
                    title={t(connectionError.titleKey)} reason={t(connectionError.descriptionKey)} action={withTestID(connectionRecovery ?? retry, `${testID}:error`)} />
            ) : props.failed ? (
                <SurfaceStateCard testID={`${testID}:error`} size="line" kind="error"
                    title={t('settingsProvidersCollection.usage.refreshFailed')} action={withTestID(retry, `${testID}:error`)} />
            ) : presentation.unsupported ? (
                <SurfaceStateCard testID={`${testID}:unsupported`} size="line" kind="empty"
                    title={t('settingsProvidersCollection.usage.unsupported')} />
            ) : !presentation.checked && !props.refreshing && props.refresh ? (
                <SurfaceStateCard testID={`${testID}:not-checked`} size="line" kind="empty"
                    title={t('settingsProvidersCollection.usage.notChecked')} />
            ) : null}
            {presentation.billingSlots.map((slot) => {
                const saved = props.isBillingKeySaved(slot.slotId);
                const rowTestID = `${testID}:billing-key:${slot.slotId}`;
                return (
                    <React.Fragment key={slot.slotId}>
                        <Item
                            testID={rowTestID}
                            title={slot.title ?? t('settingsProvidersCollection.usage.billingKeyTitle')}
                            subtitle={!props.onChooseBillingKey
                                ? t('settingsProviders.local.accountScopeMismatchDescription')
                                : saved
                                    ? t('settingsProvidersCollection.usage.billingKeySaved')
                                    : t('settingsProvidersCollection.usage.billingKeyMissing')}
                            subtitleLines={0}
                            showChevron={false}
                            rightElement={(
                                <ProviderSavedSecretControl
                                    testID={rowTestID}
                                    saved={saved}
                                    disabled={!props.onChooseBillingKey}
                                    onChoose={(event) => props.onChooseBillingKey?.(slot.slotId, event)}
                                />
                            )}
                            rightElementOutsidePressable
                        />
                        {slot.keyUrl && !saved ? (
                            <ProviderExternalLinkItem kind="getApiKey" url={slot.keyUrl}
                                label={t('settingsProvidersCollection.usage.getBillingKey')} />
                        ) : null}
                    </React.Fragment>
                );
            })}
        </ItemGroup>
    );
});

const stylesheet = StyleSheet.create((theme) => ({
  scope: {
    ...Typography.variant('label', 'medium'),
    color: theme.colors.text.primary,
    marginBottom: theme.space.s8,
  },
}));
