import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type {
    HomeAdmissionModeV1,
    HomeAuthenticationOptionsV1,
    HomeAuthenticationPolicyV1,
} from '@happier-dev/protocol/home/governance';

import { homeSignInMethodTitle } from '@/components/account/auth/homeAuthenticationActionPresentation';
import { useNavigation, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useUnsavedDraftNavigationGuard } from '@/utils/navigation/useUnsavedDraftNavigationGuard';
import { SettingAnchor } from '@/components/settings/shell/SettingRow';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Switch } from '@/components/ui/forms/Switch';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { SectionButtonRow } from '@/components/ui/lists/SectionButtonRow';
import { SegmentedChoiceItem } from '@/components/ui/lists/SegmentedChoiceItem';
import { Modal } from '@/modal';
import { setHomeAuthenticationPolicies } from '@/sync/ops/home/homeGovernanceOperations';
import { resolveHomeDisplayAddress } from '@/components/settings/server/homeDisplayName';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { t } from '@/text';

import { HomeCertificateAccountCreationRow } from '../signInProviders/certificate/HomeCertificateAccountCreationRow';
import { homeCompanySignInHref, homeSignInPlatformForKeys, homeSignInPlatformHref, homeSignInPlatformMark } from '../signInProviders/homeSignInPlatforms';
import { readUnchosenAccountModes } from './homeAccountModes';
import { HomeDeploymentFixedNote } from './HomeDeploymentFixedNote';
import type { HomeAdministrationContext } from './homeAdministrationContext';
import { HOME_AUTHENTICATION_SETTINGS } from './homeAuthenticationSettings';
import {
    homeAccountModeLabel,
    homeAdmissionModeLabel,
    homeGovernanceFailureNotice,
    homeStoragePolicyLabel,
    type HomeStoragePolicy,
} from './homeGovernanceLabels';
import { HomeConsequenceNotice } from './HomeConsequenceNotice';
import { HomeRevealOnAppear } from './HomeRevealOnAppear';

type AccountMode = 'plain' | 'e2ee';
type StoragePolicy = HomeStoragePolicy;
type AuthenticationMethod = HomeAuthenticationOptionsV1['methods'][number];

const ADMISSION_CHOICES: readonly HomeAdmissionModeV1[] = ['self_service', 'invitation_only', 'closed'];
const STORAGE_CHOICES: readonly StoragePolicy[] = ['required_e2ee', 'optional', 'plaintext_only'];
type AccountModeSet = 'e2ee' | 'both' | 'plain';
const ACCOUNT_MODE_SETS: readonly AccountModeSet[] = ['e2ee', 'both', 'plain'];
const ACCOUNT_MODE_SET_MODES: Readonly<Record<AccountModeSet, readonly AccountMode[]>> = {
    e2ee: ['e2ee'],
    both: ['e2ee', 'plain'],
    plain: ['plain'],
};

/**
 * The Home's stored sign-in document as an editable value.
 *
 * `null` means the document leaves that field to the deployment. It is kept
 * apart from what applies right now (the options' effective answers), so a save
 * never persists a deployment or default value as if the owner had chosen it.
 */
type SignInPolicyDraft = Readonly<{
    enabledMethodIds: readonly string[] | null;
    permittedAccountModes: readonly AccountMode[] | null;
    recommendedProvisioningMode: AccountMode | null;
    admission: HomeAdmissionModeV1 | null;
    signInServiceDisabled: boolean;
    anonymousSignup: boolean | null;
    storagePolicy: StoragePolicy | null;
}>;

const INHERITED_DRAFT: SignInPolicyDraft = Object.freeze({
    enabledMethodIds: null,
    permittedAccountModes: null,
    recommendedProvisioningMode: null,
    admission: null,
    signInServiceDisabled: false,
    anonymousSignup: null,
    storagePolicy: null,
});

function draftFromProjection(context: HomeAdministrationContext): SignInPolicyDraft | null {
    const authentication = context.projection.policy.authentication;
    if (authentication.status === 'unreadable') return null;
    if (authentication.status === 'inherited') return INHERITED_DRAFT;
    return {
        enabledMethodIds: authentication.enabledMethodIds,
        permittedAccountModes: authentication.permittedAccountModes,
        recommendedProvisioningMode: authentication.recommendedProvisioningMode,
        admission: authentication.admission,
        signInServiceDisabled: authentication.signInServiceDisabled,
        anonymousSignup: authentication.anonymousSignup ?? null,
        storagePolicy: authentication.storagePolicy ?? null,
    };
}

function documentFromDraft(draft: SignInPolicyDraft): HomeAuthenticationPolicyV1 {
    return {
        v: 1,
        ...(draft.enabledMethodIds ? { enabledMethodIds: [...draft.enabledMethodIds] } : {}),
        ...(draft.permittedAccountModes ? { permittedAccountModes: [...draft.permittedAccountModes] } : {}),
        ...(draft.recommendedProvisioningMode ? { recommendedProvisioningMode: draft.recommendedProvisioningMode } : {}),
        ...(draft.admission ? { admission: draft.admission } : {}),
        ...(draft.anonymousSignup !== null ? { anonymousSignup: draft.anonymousSignup } : {}),
        ...(draft.storagePolicy ? { storagePolicy: draft.storagePolicy } : {}),
        signInService: draft.signInServiceDisabled ? { mode: 'disabled' } : null,
    };
}

/** What an unavailable method needs first, on the row that leads to its setup. */
function setUpFirstLabel(platform: NonNullable<ReturnType<typeof homeSignInPlatformForKeys>>): string {
    switch (platform) {
        case 'github': return t('homeGovernance.signInPolicy.needsGithubApp');
        case 'workos': return t('homeGovernance.signInPolicy.needsWorkos');
        case 'certificate': return t('homeGovernance.signInPolicy.needsCertificateSetup');
    }
}

/** Whether the Home currently offers a method, read from its own action decisions. */
function methodEffectivelyOn(method: AuthenticationMethod): boolean {
    return method.actions.some((action) => (action.id === 'login' || action.id === 'provision')
        && (action.enabled || (action.reason !== undefined && action.reason !== 'method_not_enabled')));
}

/**
 * A method's switch: a deployment lock or a missing prerequisite answers first,
 * then the stored list, then what the Home offers today. A method that lacks its
 * prerequisite reads as the stored list has it, so one left on can be turned off.
 */
function methodOn(method: AuthenticationMethod, draft: SignInPolicyDraft): boolean {
    if (method.unavailable) return draft.enabledMethodIds?.includes(method.id) === true;
    if (method.fixedBy) return methodEffectivelyOn(method);
    return draft.enabledMethodIds ? draft.enabledMethodIds.includes(method.id) : methodEffectivelyOn(method);
}

function methodRowsFor(options: HomeAuthenticationOptionsV1, draft: SignInPolicyDraft): readonly AuthenticationMethod[] {
    const offered = new Set(options.methods.map((method) => method.id));
    // A stored method the deployment no longer lists stays visible so it can be removed.
    const retained = (draft.enabledMethodIds ?? [])
        .filter((id) => !offered.has(id))
        .map((id): AuthenticationMethod => ({ id, displayName: id, actions: [] }));
    return [...options.methods, ...retained];
}

function onMethodIds(rows: readonly AuthenticationMethod[], draft: SignInPolicyDraft, offered: ReadonlySet<string>): string[] {
    return rows
        .filter((method) => (offered.has(method.id) ? methodOn(method, draft) : draft.enabledMethodIds?.includes(method.id) === true))
        .map((method) => method.id);
}

function accountModesView(draft: SignInPolicyDraft, options: HomeAuthenticationOptionsV1): readonly AccountMode[] {
    return draft.permittedAccountModes ?? readUnchosenAccountModes(options);
}

function anonymousSignupView(draft: SignInPolicyDraft, options: HomeAuthenticationOptionsV1): boolean {
    if (options.anonymousSignup?.fixedBy) return options.anonymousSignup.enabled;
    return draft.anonymousSignup ?? options.anonymousSignup?.enabled ?? false;
}

function storagePolicyView(draft: SignInPolicyDraft, options: HomeAuthenticationOptionsV1): StoragePolicy | null {
    const storage = options.storagePolicy;
    if (!storage) return draft.storagePolicy;
    if (storage.fixedBy) return storage.running;
    return draft.storagePolicy ?? storage.pending ?? storage.running;
}

function sameDraft(a: SignInPolicyDraft, b: SignInPolicyDraft): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/** The Home's typed refusals of a save that turns a method off: said at that method's row. */
const METHOD_WITHDRAWAL_REFUSALS: ReadonlySet<string> = new Set([
    'account_would_lose_all_login_routes',
    'home_policy_certificate_required_by_team',
]);

type MethodRefusal = Readonly<{ methodId: string; title: string; body: string }>;

function problemActionsDescription(method: AuthenticationMethod): string | undefined {
    const lines = method.actions
        .filter((action) => !action.enabled && action.reason !== undefined && action.reason !== 'method_not_enabled')
        .map((action) => {
            const label = action.id === 'login' ? t('homeGovernance.authActionLogin')
                : action.id === 'provision' ? t('homeGovernance.authActionProvision')
                    : t('homeGovernance.authActionConnect');
            const reason = action.reason === 'provisioning_not_enabled' ? t('homeGovernance.authReasonProvisioningNotEnabled')
                : action.reason === 'account_mode_unavailable' ? t('homeGovernance.authReasonAccountModeUnavailable')
                    : t('homeGovernance.authReasonEmailDeliveryUnavailable');
            return `${label}: ${reason}`;
        });
    return lines.length > 0 ? lines.join('\n') : undefined;
}

function admissionDescription(admission: HomeAdmissionModeV1 | null): string {
    switch (admission) {
        case 'self_service': return t('homeGovernance.signInPolicy.admissionAnyoneDescription');
        case 'invitation_only': return t('homeGovernance.signInPolicy.admissionInvitationDescription');
        case 'closed': return t('homeGovernance.signInPolicy.admissionNobodyDescription');
        case null: return t('homeGovernance.authInherited');
    }
}

function storagePolicyDescription(policy: StoragePolicy): string {
    switch (policy) {
        case 'required_e2ee': return t('homeGovernance.signInPolicy.storageRequiredDescription');
        case 'optional': return t('homeGovernance.signInPolicy.storageOptionalDescription');
        case 'plaintext_only': return t('homeGovernance.signInPolicy.storagePlaintextDescription');
    }
}

function accountModeSetOf(modes: readonly AccountMode[]): AccountModeSet {
    const e2ee = modes.includes('e2ee');
    const plain = modes.includes('plain');
    return e2ee && plain ? 'both' : plain ? 'plain' : 'e2ee';
}

function accountModeSetLabel(set: AccountModeSet): string {
    switch (set) {
        case 'e2ee': return t('homeGovernance.signInPolicy.accountTypesE2ee');
        case 'both': return t('homeGovernance.signInPolicy.accountTypesBoth');
        case 'plain': return t('homeGovernance.signInPolicy.accountTypesPlain');
    }
}

function accountModeSetDescription(set: AccountModeSet): string {
    switch (set) {
        case 'e2ee': return t('homeGovernance.signInPolicy.accountTypesE2eeDescription');
        case 'both': return t('homeGovernance.signInPolicy.accountTypesBothDescription');
        case 'plain': return t('homeGovernance.signInPolicy.accountTypesPlainDescription');
    }
}

/**
 * Sign-in methods, who can create an account, and encryption, edited as one
 * draft of the Home's sign-in document and saved in one revision-guarded write
 * (plan `2026-09-26-home-owner-console` §3.4, lab `hcPolicies-A`).
 *
 * The Home decides in both directions inside the deployment's locks: a row the
 * deployment fixes is shown read-only with its key, a method the deployment
 * cannot run says what it lacks. Before a save lets anyone create an account, the
 * Home asks once and the same document is sent again confirmed; any other save is
 * applied straight away.
 */
export const SignInPolicyEditor = React.memo(function SignInPolicyEditor(
    props: Readonly<{
        context: HomeAdministrationContext;
        /** Saved in Certificate → New accounts. Policies displays it beside admission. */
        certificateAutoProvision?: boolean | null;
    }>,
) {
    const { context, certificateAutoProvision } = props;
    const router = useRouter();
    const options = context.projection.authenticationOptions;
    const homeProfile = getServerProfileById(context.scope.serverId);
    const homeAddress = homeProfile ? resolveHomeDisplayAddress(homeProfile) : context.homeName;
    const committed = draftFromProjection(context);
    const committedKey = committed ? JSON.stringify(committed) : '';
    const [draft, setDraft] = React.useState<SignInPolicyDraft | null>(null);
    const [saving, setSaving] = React.useState(false);
    const [admissionOpen, setAdmissionOpen] = React.useState(false);
    const [askingWidening, setAskingWidening] = React.useState(false);
    const [refusal, setRefusal] = React.useState<MethodRefusal | null>(null);
    const wideningRef = React.useRef<((confirmed: boolean) => void) | null>(null);
    const operationInFlightRef = React.useRef<symbol | null>(null);

    /** Settles the owner's answer to letting anyone create an account, once. */
    const answerWidening = React.useCallback((confirmed: boolean) => {
        const answer = wideningRef.current;
        wideningRef.current = null;
        setAskingWidening(false);
        answer?.(confirmed);
    }, []);
    const selected = draft ?? committed;
    const editable = context.projection.capabilities.manageAuthentication
        && context.mutationsAvailable
        && committed !== null;

    React.useEffect(() => {
        operationInFlightRef.current = null;
        setDraft(null);
        setRefusal(null);
        setSaving(false);
        // A question asked for another Home or Account, or a page that goes away, is a "no".
        return () => answerWidening(false);
    }, [answerWidening, context.scope.serverId, context.scope.accountId]);

    React.useEffect(() => {
        setDraft((current) => (current && JSON.stringify(current) === committedKey ? null : current));
    }, [committedKey]);

    const navigation = useNavigation();
    const dirty = committed !== null && draft !== null && !sameDraft(draft, committed);
    const discard = React.useCallback(() => setDraft(null), []);
    useUnsavedDraftNavigationGuard({ navigation, isDirty: dirty, onDiscard: discard, tag: 'SignInPolicyEditor.beforeRemove' });

    if (!committed || !selected) {
        return (
            <ItemGroup title={t('homeGovernance.signInTitle')} description={t('homeGovernance.authUnreadableDescription')}>
                <Item testID="home-policy-auth-unreadable" title={t('homeGovernance.authUnreadable')} showChevron={false} />
            </ItemGroup>
        );
    }

    const interactive = editable && !saving;
    const offered = new Set(options.methods.map((method) => method.id));
    const methodRows = methodRowsFor(options, selected);
    const onIds = onMethodIds(methodRows, selected, offered);
    const committedOnIds = onMethodIds(methodRows, committed, offered);
    // The last way in is the last method that works: one left on without its prerequisite does not count.
    const workingOnIds = onIds.filter((id) => methodRows.find((method) => method.id === id)?.unavailable === undefined);
    const modes = accountModesView(selected, options);
    const valid = (selected.enabledMethodIds === null || selected.enabledMethodIds.length > 0)
        && modes.length > 0
        && (selected.recommendedProvisioningMode === null || modes.includes(selected.recommendedProvisioningMode));

    const patch = (values: Partial<SignInPolicyDraft>) => {
        setRefusal(null);
        setDraft({ ...selected, ...values });
    };
    const toggleMethod = (method: AuthenticationMethod) => {
        const on = onIds.includes(method.id);
        if (on && method.unavailable === undefined && workingOnIds.length === 1) return;
        patch({ enabledMethodIds: on ? onIds.filter((id) => id !== method.id) : [...onIds, method.id] });
    };

    const save = async () => {
        if (operationInFlightRef.current !== null || !draft || !valid) return;
        const operationIdentity = Symbol('sign-in-policy');
        operationInFlightRef.current = operationIdentity;
        setSaving(true);
        try {
            const outcome = await setHomeAuthenticationPolicies({
                scope: context.scope,
                expectedRevision: context.projection.policy.revision,
                authenticationPolicy: documentFromDraft(draft),
                // The Home asks before anyone may create an account: inline, under that choice.
                confirmWidening: () => new Promise<boolean>((resolve) => {
                    wideningRef.current = resolve;
                    setAskingWidening(true);
                }),
            });
            if (operationInFlightRef.current !== operationIdentity) return;
            if (outcome.kind === 'succeeded') {
                // The Home was re-read before the answer came back; its document is the truth now.
                setDraft(null);
                return;
            }
            if (outcome.kind === 'approval_pending') {
                context.requestApproval?.(outcome.artifactId);
                return;
            }
            // The owner said no: nothing was written and the draft stays theirs.
            if (outcome.failure.code === 'home_policy_widening_unconfirmed') return;
            if (outcome.failure.code === 'home_policy_revision_conflict') {
                await Modal.alertAsync(t('homeGovernance.revisionConflictTitle'), t('homeGovernance.revisionConflictBody'));
                context.refresh();
                return;
            }
            // Turning a method off was refused for a reason that belongs to it (a Team needs it, an Account would
            // be left without a way in): say so at its row and show it on again, as the Home still has it.
            const withdrawn = committedOnIds.filter((id) => !onMethodIds(methodRows, draft, offered).includes(id));
            if (outcome.failure.code !== null && METHOD_WITHDRAWAL_REFUSALS.has(outcome.failure.code) && withdrawn.length > 0) {
                const restored: SignInPolicyDraft = {
                    ...draft,
                    enabledMethodIds: draft.enabledMethodIds
                        ? [...draft.enabledMethodIds, ...withdrawn.filter((id) => !draft.enabledMethodIds?.includes(id))]
                        : null,
                };
                setDraft(sameDraft(restored, committed) ? null : restored);
                const methodId = withdrawn[0]!;
                setRefusal({
                    methodId,
                    title: t('homeGovernance.signInPolicy.withdrawal.staysOn', {
                        method: homeSignInMethodTitle(methodId, methodRows.find((method) => method.id === methodId)?.displayName),
                    }),
                    body: homeGovernanceFailureNotice(outcome.failure).body,
                });
                return;
            }
            // The Home's own verdict, not one generic sentence: a save whose
            // answer was lost must not be reported as a save that did not happen.
            const notice = homeGovernanceFailureNotice(outcome.failure);
            await Modal.alertAsync(notice.title, notice.body);
        } finally {
            if (operationInFlightRef.current === operationIdentity) {
                operationInFlightRef.current = null;
                setSaving(false);
            }
        }
    };

    const readOnlyDescription = context.mutationsAvailable ? t('homeGovernance.policyReadOnly') : undefined;
    const anonymous = options.anonymousSignup;
    const storage = options.storagePolicy;
    const storageSelected = storagePolicyView(selected, options);
    const storagePendingShown = storage !== undefined && storage.fixedBy === null && storageSelected !== null
        && storageSelected !== storage.running;
    const recommendedTab = selected.recommendedProvisioningMode ?? 'inherited';
    const recommendationFits = selected.recommendedProvisioningMode === null || modes.includes(selected.recommendedProvisioningMode);
    const wideningCard = askingWidening ? (
        <HomeConsequenceNotice
            testID="home-policy-auth-widening:admission"
            title={t('homeGovernance.signInPolicy.widening.titleAnyone')}
            lines={[t('homeGovernance.signInPolicy.widening.exposureAnyone'), homeAddress]}
            revealOnAppear
            actions={(
                <View style={styles.formActions}>
                    <RoundButton
                        testID="home-policy-auth-widening-cancel"
                        size="small"
                        display="inverted"
                        title={t('common.cancel')}
                        onPress={() => answerWidening(false)}
                    />
                    <RoundButton
                        testID="home-policy-auth-widening-confirm"
                        size="small"
                        title={t('homeGovernance.signInPolicy.widening.confirmAnyone')}
                        onPress={() => answerWidening(true)}
                    />
                </View>
            )}
        />
    ) : null;

    const refusalCard = (methodId: string) => (refusal?.methodId === methodId ? (
        <HomeConsequenceNotice
            testID={`home-policy-auth-refusal:${methodId}`}
            title={refusal.title}
            lines={[refusal.body]}
            revealOnAppear
        />
    ) : null);

    const companyProviderNames = (context.projection.identityServices?.deploymentOidcProviders ?? [])
        .map((provider) => provider.displayName)
        .join(' · ');

    return (
        <>
            <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.enabledMethodIds}><ItemGroup
                title={t('homeGovernance.signInMethods')}
                description={options.methods.length === 0
                    ? t('homeGovernance.policyEditingUnavailable')
                    : editable
                        ? t('homeGovernance.signInPolicy.methodsDescription')
                        : readOnlyDescription}
            >
                {methodRows.map((method) => {
                    const title = homeSignInMethodTitle(method.id, method.displayName);
                    const on = onIds.includes(method.id);
                    const retained = !offered.has(method.id);
                    // A method without its prerequisite can only go back to how it is saved: off, or on again.
                    const committedOn = committedOnIds.includes(method.id);
                    const locked = method.fixedBy !== undefined || (method.unavailable !== undefined && !on && !committedOn);
                    const canToggle = interactive && !locked && (!retained || on)
                        && !(on && method.unavailable === undefined && workingOnIds.length === 1);
                    const missingKeys = method.fixedBy ? [] : method.unavailable?.requires ?? [];
                    // Keys this Home can set itself lead to the row that sets them (DR-03); only keys
                    // the deployment alone provides are named, as chips.
                    const setUp = missingKeys.length > 0 ? homeSignInPlatformForKeys(missingKeys) : null;
                    if (setUp) {
                        return (
                            <React.Fragment key={method.id}>
                            <Item
                                testID={`home-policy-auth-method:${method.id}`}
                                title={title}
                                icon={homeSignInPlatformMark(setUp)}
                                subtitle={setUpFirstLabel(setUp)}
                                subtitleLines={0}
                                detail={t('homeGovernance.signInPolicy.setUp')}
                                onPress={() => router.push(homeSignInPlatformHref(context.scope.serverId, setUp) as never)}
                                rightElement={on || committedOn ? (
                                    <Switch
                                        testID={`home-policy-auth-method:${method.id}-switch`}
                                        value={on}
                                        disabled={!canToggle}
                                        onValueChange={() => toggleMethod(method)}
                                    />
                                ) : undefined}
                            />
                            {refusalCard(method.id)}
                            </React.Fragment>
                        );
                    }
                    const subtitle = method.fixedBy || missingKeys.length > 0
                        ? undefined
                        : method.unavailable
                            ? t('homeGovernance.signInPolicy.methodUnavailable')
                            : retained
                                ? t('homeGovernance.policyEditingUnavailable')
                                : on ? problemActionsDescription(method)
                                    : method.id === 'mtls' && committedOn ? t('homeGovernance.signInPolicy.withdrawal.certificateStops') : undefined;
                    return (
                        <React.Fragment key={method.id}>
                        <Item
                            testID={`home-policy-auth-method:${method.id}`}
                            title={title}
                            icon={method.id === 'github' ? homeSignInPlatformMark('github') : method.id === 'mtls' ? homeSignInPlatformMark('certificate') : undefined}
                            subtitle={subtitle}
                            subtitleAccessory={method.fixedBy
                                ? <HomeDeploymentFixedNote keys={[method.fixedBy]} testID={`home-policy-auth-method:${method.id}`} />
                                : missingKeys.length > 0
                                    ? <HomeDeploymentFixedNote kind="unavailable" keys={missingKeys} testID={`home-policy-auth-method:${method.id}`} />
                                    : undefined}
                            subtitleLines={0}
                            disabled={!canToggle}
                            onPress={canToggle ? () => toggleMethod(method) : undefined}
                            rightElement={(
                                <Switch
                                    testID={`home-policy-auth-method:${method.id}-switch`}
                                    value={on}
                                    disabled={!canToggle}
                                    onValueChange={() => toggleMethod(method)}
                                />
                            )}
                            showChevron={false}
                        />
                        {refusalCard(method.id)}
                        </React.Fragment>
                    );
                })}
                {options.signInService.canDisable || selected.signInServiceDisabled ? (
                    <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.signInServiceDisabled}><Item
                        testID="home-policy-auth-service"
                        title={t('homeGovernance.signInPolicy.signInService')}
                        subtitle={t('homeGovernance.signInPolicy.signInServiceDescription')}
                        disabled={!interactive || !options.signInService.canDisable}
                        onPress={interactive && options.signInService.canDisable
                            ? () => patch({ signInServiceDisabled: !selected.signInServiceDisabled })
                            : undefined}
                        rightElement={(
                            <Switch
                                testID="home-policy-auth-service-switch"
                                value={!selected.signInServiceDisabled}
                                disabled={!interactive || !options.signInService.canDisable}
                                onValueChange={(on) => patch({ signInServiceDisabled: !on })}
                            />
                        )}
                        showChevron={false}
                    /></SettingAnchor>
                ) : null}
                {/* Company sign-in is set up on its own page; here it is one line that leads there
                    (lab `hcPolicies-R`). The names are the providers this Home's projection already
                    carries (the deployment's); the Home's own are listed on that page. */}
                <Item
                    testID="home-policy-auth-company-sign-in"
                    title={t('homeGovernance.signInProviders.companySignIn')}
                    subtitle={companyProviderNames || t('homeGovernance.signInProviders.companySignInDescription')}
                    subtitleLines={0}
                    onPress={() => router.push(homeCompanySignInHref(context.scope.serverId) as never)}
                />
            </ItemGroup></SettingAnchor>

            <ItemGroup
                title={t('homeGovernance.signInPolicy.admissionTitle')}
                description={editable ? undefined : readOnlyDescription}
            >
                <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.admission}>{selected.admission === null ? (
                    <DropdownMenu
                        testID="home-policy-auth-admission"
                        open={admissionOpen}
                        onOpenChange={setAdmissionOpen}
                        selectedId="inherited"
                        items={[
                            { id: 'inherited', title: t('homeGovernance.authInherited') },
                            ...ADMISSION_CHOICES.map((admission) => ({
                                id: admission,
                                testID: `home-policy-auth-admission:${admission}`,
                                title: homeAdmissionModeLabel(admission),
                                subtitle: admissionDescription(admission),
                            })),
                        ]}
                        itemTrigger={{ title: t('homeGovernance.signInPolicy.newAccounts'), itemProps: { testID: 'home-policy-auth-admission-trigger', disabled: !interactive } }}
                        onSelect={(id) => {
                            setAdmissionOpen(false);
                            if (!interactive) return;
                            const admission = ADMISSION_CHOICES.find((choice) => choice === id);
                            if (admission) patch({ admission });
                        }}
                    />
                ) : <SegmentedChoiceItem<HomeAdmissionModeV1>
                    testID="home-policy-auth-admission"
                    testIDPrefix="home-policy-auth-admission"
                    title={t('homeGovernance.signInPolicy.newAccounts')}
                    subtitle={admissionDescription(selected.admission)}
                    options={ADMISSION_CHOICES.map((admission) => ({
                        id: admission,
                        label: homeAdmissionModeLabel(admission),
                        description: admissionDescription(admission),
                    }))}
                    value={selected.admission}
                    onChange={(admission) => patch({ admission })}
                    disabled={!interactive}
                />}</SettingAnchor>
                {wideningCard}
                {typeof certificateAutoProvision === 'boolean' ? (
                    <HomeCertificateAccountCreationRow
                        serverId={context.scope.serverId}
                        autoProvision={certificateAutoProvision}
                        projection={context.projection}
                        admission={selected.admission}
                    />
                ) : null}
                {anonymous ? (
                    <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.anonymousSignup}><Item
                        testID="home-policy-auth-anonymous"
                        title={t('homeGovernance.signInPolicy.anonymousSignup')}
                        subtitle={anonymous.fixedBy ? undefined : t('homeGovernance.signInPolicy.anonymousSignupDescription')}
                        subtitleAccessory={anonymous.fixedBy
                            ? <HomeDeploymentFixedNote keys={[anonymous.fixedBy]} testID="home-policy-auth-anonymous" />
                            : undefined}
                        disabled={!interactive || anonymous.fixedBy !== null}
                        onPress={interactive && anonymous.fixedBy === null
                            ? () => patch({ anonymousSignup: !anonymousSignupView(selected, options) })
                            : undefined}
                        rightElement={(
                            <Switch
                                testID="home-policy-auth-anonymous-switch"
                                value={anonymousSignupView(selected, options)}
                                disabled={!interactive || anonymous.fixedBy !== null}
                                onValueChange={(on) => patch({ anonymousSignup: on })}
                            />
                        )}
                        showChevron={false}
                    /></SettingAnchor>
                ) : null}
            </ItemGroup>

            <ItemGroup
                title={t('homeGovernance.signInPolicy.encryptionTitle')}
                description={t('homeGovernance.signInPolicy.encryptionDescription')}
            >
                {storage && storageSelected ? (
                    <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.storagePolicy}><SegmentedChoiceItem<StoragePolicy>
                        testID="home-policy-auth-storage"
                        testIDPrefix="home-policy-auth-storage"
                        title={t('homeGovernance.signInPolicy.storagePolicy')}
                        subtitle={storage.fixedBy
                            ? undefined
                            : storagePendingShown
                                ? t('homeGovernance.signInPolicy.storageAppliesAfterRestart', { running: homeStoragePolicyLabel(storage.running) })
                                : storagePolicyDescription(storageSelected)}
                        subtitleAccessory={storage.fixedBy
                            ? <HomeDeploymentFixedNote keys={[storage.fixedBy]} testID="home-policy-auth-storage" />
                            : undefined}
                        subtitleLines={0}
                        options={STORAGE_CHOICES.map((policy) => ({ id: policy, label: homeStoragePolicyLabel(policy) }))}
                        value={storageSelected}
                        onChange={(storagePolicy) => patch({ storagePolicy })}
                        disabled={!interactive || storage.fixedBy !== null}
                    /></SettingAnchor>
                ) : null}
                {/* One decision: which account types this Home allows. "None" is not a choice, so the last
                    type can never be switched off (lab `hcPolicies-A`, "Account modes allowed"). */}
                <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.permittedAccountModes}><SegmentedChoiceItem<AccountModeSet>
                    testID="home-policy-auth-modes"
                    testIDPrefix="home-policy-auth-modes"
                    title={t('homeGovernance.signInPolicy.accountTypes')}
                    subtitle={accountModeSetDescription(accountModeSetOf(modes))}
                    subtitleLines={0}
                    options={ACCOUNT_MODE_SETS.map((set) => ({ id: set, label: accountModeSetLabel(set) }))}
                    value={accountModeSetOf(modes)}
                    onChange={(set) => patch({ permittedAccountModes: [...ACCOUNT_MODE_SET_MODES[set]] })}
                    disabled={!interactive}
                /></SettingAnchor>
                {/* A recommendation chooses between types; with one type allowed it has nothing to choose, unless a
                    stored one no longer fits and must stay reachable to be fixed. */}
                {modes.length > 1 || !recommendationFits ? <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.recommendedProvisioningMode}><SegmentedChoiceItem<AccountMode | 'inherited'>
                    testID="home-policy-auth-recommended"
                    testIDPrefix="home-policy-auth-recommended"
                    title={t('homeGovernance.recommendedMode')}
                    subtitle={t('homeGovernance.recommendedModeDescription')}
                    subtitleLines={0}
                    options={[
                        { id: 'inherited' as const, label: t('homeGovernance.signInPolicy.recommendedInherited') },
                        ...modes.map((mode) => ({
                            id: mode,
                            label: homeAccountModeLabel(mode),
                        })),
                    ]}
                    value={recommendedTab}
                    onChange={(mode) => patch({ recommendedProvisioningMode: mode === 'inherited' ? null : mode })}
                    disabled={!interactive}
                /></SettingAnchor> : null}
            </ItemGroup>

            {/* Save appears with an edit and leaves with it, as on Sign-in providers; a
                pending approval keeps this closing group while it is asked. */}
            {editable && (dirty || saving || context.approvalPending) ? (
                <ItemGroup surface="none">
                    {dirty || saving ? <HomeRevealOnAppear testID="home-policy-auth-save" nearest><SectionButtonRow>
                        <RoundButton
                            testID="home-policy-auth-cancel"
                            size="small"
                            display="inverted"
                            title={t('common.discard')}
                            disabled={!dirty || saving}
                            onPress={discard}
                        />
                        <SettingAnchor setting={HOME_AUTHENTICATION_SETTINGS.settings.saveAuthentication}><RoundButton
                            testID="home-policy-auth-save"
                            size="small"
                            title={t('common.save')}
                            // Waiting on the owner's answer is not a spinner.
                            loading={saving && !askingWidening}
                            disabled={!dirty || !valid || saving}
                            onPress={() => { void save(); }}
                        /></SettingAnchor>
                    </SectionButtonRow></HomeRevealOnAppear> : null}
                    {context.approvalPending ? (
                        <Item testID="home-policy-auth-approval-pending" title={t('connect.waitingForApproval')} showChevron={false} />
                    ) : null}
                </ItemGroup>
            ) : null}
        </>
    );
});

const styles = StyleSheet.create(() => ({
    formActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 8,
    },
}));
