import React from 'react';
import { Platform } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';
import { readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { AccountSignIn, LegacySignInsStatus } from '@happier-dev/protocol/auth/accountSignIns';

import { useRelativeTime } from '@/components/sessions/agents/presentation/agentActivityClock';
import { ManagedSectionCount } from '@/components/settings/machines/managed/ManagedSectionCount';
import { SettingAnchor } from '@/components/settings/shell/SettingRow';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemLoadStateRows } from '@/components/ui/lists/ItemLoadStateRows';
import { VirtualizedItemList } from '@/components/ui/lists/VirtualizedItemList';
import { segmentVirtualizedRows } from '@/components/ui/lists/virtualizedRowSegments';
import { useHappyAction } from '@/hooks/ui/useHappyAction';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import type { AccountSettingsScope } from '@/sync/domains/settings/scope/accountSettingsScope';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { useMachineDisplayNamesById, useServerScopedMachineLabel } from '@/sync/store/hooks';
import { t } from '@/text';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';

import { ACCOUNT_SETTINGS } from './accountSettings';
import { describeAccountSignIn } from './accountSignInPresentation';
import { useAccountSignIns, type AccountSignInsLoadFailure } from './useAccountSignIns';

const EMPTY_SIGN_INS: readonly AccountSignIn[] = [];
type SignInList = readonly AccountSignIn[];

/** This device's own glyph from what it runs on. */
const THIS_DEVICE_GLYPH = Platform.OS === 'web' ? 'browsers' : 'device-mobile';
/** Another device's platform is not reported: an app sign-in there gets one neutral app glyph, never a phone or a browser. */
const APP_SIGN_IN_GLYPH = 'squares-four';

const AccountDeviceRow = React.memo(function AccountDeviceRow(props: Readonly<{
    signIn: AccountSignIn;
    machineName?: string;
    disabled?: boolean;
    onLogout: () => void | Promise<void>;
    onSignOut: (id: string, name: string) => Promise<void>;
}>) {
    const { signIn, machineName, onSignOut } = props;
    const { theme } = useUnistyles();
    const { kind, kindName, name: deviceName, method } = describeAccountSignIn(signIn, machineName);
    const name = deviceName ?? kindName;
    // Ages, not dates: when a device was last here is what decides whether to sign it out.
    const lastSeenAge = useRelativeTime(signIn.lastSeenAt ?? signIn.createdAt);
    const signedInAge = useRelativeTime(signIn.createdAt);
    const lastSeen = signIn.lastSeenAt === null ? t('settingsAccount.deviceSignIns.neverSeen')
        : t('settingsAccount.deviceSignIns.lastSeen', { date: lastSeenAge });
    // One age once: a device last seen in the span it signed in says only when it was last seen.
    const signedIn = signIn.lastSeenAt !== null && signedInAge === lastSeenAge ? null : t('settingsAccount.deviceSignIns.signedInAt', { date: signedInAge });
    const [pending, actOnDevice] = useHappyAction(async () => {
        if (signIn.current) await props.onLogout();
        else await onSignOut(signIn.id, name);
    });
    // One verb on every row, this device's included.
    const actionName = t('settingsAccount.deviceSignIns.signOut');
    const title = signIn.current ? t('settingsAccount.deviceSignIns.current', { name }) : name;
    // One row, one control: Sign out. The Machine a CLI runs on is named in the row, not a second way out of it.
    return (
        <Item
            testID={`settings-account-device:${signIn.id}`}
            title={title}
            subtitle={[name === kindName ? null : kindName, method, lastSeen, signedIn, machineName && machineName !== name ? machineName : null].filter(Boolean).join(' · ')}
            subtitleLines={0}
            icon={<Icon name={kind === 'cli' ? 'terminal' : kind === 'accountDirectory' ? 'house' : signIn.current ? THIS_DEVICE_GLYPH : APP_SIGN_IN_GLYPH} size={20} color={theme.colors.text.secondary} />}
            showChevron={false}
            rightElement={(
                <RoundButton
                    testID={`settings-account-device-action:${signIn.id}`}
                    size="small"
                    display="inverted"
                    title={actionName}
                    accessibilityLabel={t('settingsAccount.deviceSignIns.actionLabel', { action: actionName, name })}
                    disabled={props.disabled}
                    loading={pending}
                    onPress={actOnDevice}
                />
            )}
        />
    );
});

function AccountUpgradeBlockingMachineRow({ id, serverId, name }: Readonly<{
    id: string;
    serverId?: string;
    name?: string;
}>) {
    const label = useServerScopedMachineLabel(serverId, serverId ? id : undefined);
    return (
        <Item
            testID={`settings-account-upgrade-blocker:${id}`}
            title={name ?? label ?? getMachineDisplayName({ id, absence: 'unlisted' })}
            subtitle={t('settingsAccount.deviceSignIns.encryptionUpgradeWaitingForMachine')}
            mode="info"
            showChevron={false}
        />
    );
}

export type AccountDevicesSectionViewProps = Readonly<{
    signIns: SignInList | null;
    legacySignIns: LegacySignInsStatus;
    onSignOutLegacy: () => Promise<void>;
    machineNames?: Readonly<Record<string, string>>;
    upgradeBlockingMachineIds?: readonly string[];
    loadFailure?: AccountSignInsLoadFailure | null;
    homeServerIds?: readonly string[];
    onRetry?: () => Promise<void>;
    addDevice?: React.ReactNode;
    onRelink?: () => void;
    disabled?: boolean;
    onLogout: () => void | Promise<void>;
    onSignOut: (id: string, name: string) => Promise<void>;
}>;

/**
 * One list cell of the Devices sheet. An Account can hold hundreds of sign-ins, so the sheet is cut into segments the
 * page's virtualized list mounts near the viewport; `ItemGroup virtualizedSegment` joins them into one sheet. The size
 * is a cell's weight for the list, not a limit: every device stays in the list.
 */
const DEVICE_SEGMENT_SIZE = 12;
type AccountDevicesSegment = Readonly<{ key: string; signIns: SignInList; first: boolean; last: boolean }>;
/** No device yet (reading, refused, none recorded): one cell holds the section head and its state rows. */
const ONLY_SEGMENT: readonly AccountDevicesSegment[] = Object.freeze([{ key: 'devices:0', signIns: EMPTY_SIGN_INS, first: true, last: true }]);

function projectAccountDevicesSegments(signIns: SignInList | null): readonly AccountDevicesSegment[] {
    const segments = segmentVirtualizedRows(signIns ?? EMPTY_SIGN_INS, DEVICE_SEGMENT_SIZE);
    return segments.length === 0 ? ONLY_SEGMENT
        : segments.map((segment, index) => ({ key: `devices:${index}`, signIns: segment.items, first: segment.first, last: segment.last }));
}

const AccountDevicesSegmentView = React.memo(function AccountDevicesSegmentView(props: Readonly<{
    segment: AccountDevicesSegment;
    view: AccountDevicesSectionViewProps;
}>) {
    const { segment, view } = props;
    const { signIns, legacySignIns, loadFailure, homeServerIds, onRetry } = view;
    const failureCode = readActionErrorCodeV1(loadFailure?.cause);
    const refusal = failureCode === 'present_user_required' ? t('errors.permissionDenied')
        : failureCode === 'action_home_signed_out' ? t('connectionStatus.summary.signInAgain')
            : null;
    const { theme } = useUnistyles();
    const [signingOutLegacy, signOutLegacy] = useHappyAction(view.onSignOutLegacy);
    const legacyTitle = t('settingsAccount.deviceSignIns.legacyTitle');
    const signOutLabel = t('settingsAccount.deviceSignIns.signOut');
    const group = (
        <ItemGroup
            title={segment.first ? t(ACCOUNT_SETTINGS.settings.devices.titleKey) : undefined}
            // Glance: how many devices hold a sign-in, the quiet count every counted section uses.
            titleAccessory={segment.first && signIns && signIns.length > 0
                ? <ManagedSectionCount count={signIns.length} testID="settings-account-devices.count" /> : undefined}
            description={segment.first ? t('settingsAccount.deviceSignIns.description') : undefined}
            action={segment.first ? view.addDevice : undefined}
            virtualizedSegment={{ first: segment.first, last: segment.last }}
        >
            {segment.first && view.onRelink ? (
                <Item
                    testID="settings-account-device-relink"
                    title={t('status.encryptedRepairNeeded')}
                    subtitle={t('connect.signInShowQr')}
                    icon={<Icon name="qr-code" size={20} color={theme.colors.text.secondary} />}
                    onPress={view.onRelink}
                />
            ) : null}
            {segment.first ? view.upgradeBlockingMachineIds?.map(id => (
                <AccountUpgradeBlockingMachineRow
                    key={id}
                    id={id}
                    serverId={homeServerIds?.[0]}
                    name={view.machineNames?.[id]}
                />
            )) : null}
            {segment.signIns.map(signIn => (
                <AccountDeviceRow
                    key={signIn.id}
                    signIn={signIn}
                    machineName={signIn.machineId ? view.machineNames?.[signIn.machineId] : undefined}
                    disabled={view.disabled}
                    onLogout={view.onLogout}
                    onSignOut={view.onSignOut}
                />
            ))}
            {segment.last && legacySignIns !== 'none' ? (
                <Item
                    testID="settings-account-legacy-sign-ins"
                    title={legacyTitle}
                    subtitle={t(legacySignIns === 'sign_in_required'
                        ? 'settingsAccount.deviceSignIns.legacySignInRequired'
                        : 'settingsAccount.deviceSignIns.legacyDescription')}
                    subtitleLines={0}
                    // Older sign-ins are a time, not a device: the history glyph, never a phone's.
                    icon={<Icon name="clock-counter-clockwise" size={20} color={theme.colors.text.secondary} />}
                    showChevron={false}
                    rightElement={legacySignIns === 'possible' && (
                        <RoundButton
                            testID="settings-account-legacy-sign-out"
                            size="small"
                            display="inverted"
                            title={signOutLabel}
                            accessibilityLabel={t('settingsAccount.deviceSignIns.actionLabel', { action: signOutLabel, name: legacyTitle })}
                            disabled={view.disabled}
                            loading={signingOutLegacy}
                            onPress={signOutLegacy}
                        />
                    )}
                />
            ) : null}
            {!segment.last ? null : loadFailure ? (
                <ItemLoadStateRows testID="settings-account-devices-unavailable" state={{
                    kind: 'failed',
                    reason: refusal ?? resolveActionExecutionErrorMessage(loadFailure.cause,
                        t('settingsAccount.deviceSignIns.loadFailed'), { closedCodesOnly: true }),
                    ...(refusal ? {} : { onRetry, homeServerIds }),
                }} />
            ) : signIns === null ? (
                <ItemLoadStateRows
                    testID="settings-account-devices-loading"
                    state={{ kind: 'loading' }}
                    rows={2}
                    lines={2}
                    accessibilityLabel={t('settingsAccount.devices')}
                />
            ) : signIns.length === 0 && legacySignIns === 'none' ? (
                <Item title={t('settingsAccount.deviceSignIns.noRecordedDevices')} mode="info" showChevron={false} />
            ) : null}
        </ItemGroup>
    );
    // Settings search reveals the section at its head.
    return segment.first ? <SettingAnchor setting={ACCOUNT_SETTINGS.settings.devices}>{group}</SettingAnchor> : group;
});

/**
 * The Account page as one virtualized page list: the sections above Devices are its header, the Devices sheet its
 * rows, the sections below its footer. Settings and the development specimen render the same list.
 */
export function AccountDevicesPageList(props: AccountDevicesSectionViewProps & Readonly<{
    header?: React.ReactElement | null;
    footer?: React.ReactElement | null;
    style?: React.ComponentProps<typeof VirtualizedItemList>['style'];
}>) {
    const { header = null, footer = null, style, signIns, legacySignIns, onSignOutLegacy, machineNames, upgradeBlockingMachineIds, loadFailure, homeServerIds,
        onRetry, addDevice, onRelink, disabled, onLogout, onSignOut } = props;
    const data = React.useMemo(() => projectAccountDevicesSegments(signIns), [signIns]);
    const onLogoutEvent = useEventCallback(onLogout);
    // Every cell reads the section's facts (the count, callbacks, load state): they reach mounted cells through extraData.
    const viewFacts = React.useMemo<AccountDevicesSectionViewProps>(() => ({ signIns, legacySignIns, onSignOutLegacy, machineNames, upgradeBlockingMachineIds,
        loadFailure, homeServerIds, onRetry, addDevice, onRelink, disabled, onLogout: onLogoutEvent, onSignOut }), [signIns, legacySignIns, onSignOutLegacy,
        machineNames, upgradeBlockingMachineIds, loadFailure, homeServerIds, onRetry, addDevice, onRelink, disabled, onLogoutEvent, onSignOut]);
    const renderItem = React.useCallback(({ item }: Readonly<{ item: AccountDevicesSegment }>) => (
        <AccountDevicesSegmentView segment={item} view={viewFacts} />
    ), [viewFacts]);
    return (
        <VirtualizedItemList
            testID="settings-account-list"
            style={style}
            data={data}
            keyExtractor={keyOfSegment}
            renderItem={renderItem}
            extraData={viewFacts}
            ListHeaderComponent={header}
            ListFooterComponent={footer}
            estimatedItemSize={DEVICE_SEGMENT_SIZE * 64}
        />
    );
}

const keyOfSegment = (segment: AccountDevicesSegment) => segment.key;

export function AccountDevicesSection({ scope, addDevice, onRelink, onLogout, header, footer, style }: Readonly<{
    scope: AccountSettingsScope | null;
    addDevice: React.ReactNode;
    onRelink?: () => void;
    onLogout: () => Promise<void>;
    header: React.ReactElement;
    footer: React.ReactElement;
    style?: React.ComponentProps<typeof VirtualizedItemList>['style'];
}>) {
    const { signIns, legacySignIns, upgradeBlockingMachineIds, loadFailure, ready, refresh, signOut } = useAccountSignIns(scope);
    const serverId = scope?.serverId;
    const homeServerIds = React.useMemo(() => serverId ? [serverId] : undefined, [serverId]);
    const machineIds = React.useMemo(() => (signIns ?? EMPTY_SIGN_INS).map(row => row.machineId ?? undefined), [signIns]);
    const machineNames = useMachineDisplayNamesById(machineIds, { serverId });
    const onSignOutLegacy = React.useCallback(() => signOut(null, t('settingsAccount.deviceSignIns.legacyTitle')), [signOut]);

    return (
        <AccountDevicesPageList
            header={header}
            footer={footer}
            style={style}
            signIns={signIns}
            legacySignIns={legacySignIns}
            onSignOutLegacy={onSignOutLegacy}
            machineNames={machineNames}
            upgradeBlockingMachineIds={upgradeBlockingMachineIds}
            loadFailure={loadFailure}
            onRetry={refresh}
            homeServerIds={homeServerIds}
            addDevice={addDevice}
            onRelink={onRelink}
            disabled={!ready}
            onLogout={onLogout}
            onSignOut={signOut}
        />
    );
}
