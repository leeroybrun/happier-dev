import * as React from 'react';
import { useNavigation, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { TeamInvitationTokenV1Schema, type TeamInvitationPostAuthContinuationV1 } from '@happier-dev/protocol/teams';

import { t } from '@/text';

import {
    isTeamInvitationTargetBindingValidBeforeResolution,
    usePortableHomeLinkTarget,
} from './teamJoinTarget';
import { TeamAuthEntrySurface } from '@/components/teams/entry/TeamAuthEntrySurface';
import type { TeamAuthEntrySelection } from '@/components/teams/entry/TeamAuthEntrySurface';
import { UnauthenticatedRouteShell } from '@/components/onboarding/unauthShell';
import { UnauthenticatedRouteStep, type AuthRouteStepAction } from '@/components/onboarding/ui/AuthRouteStepFrame';
import { projectTeamAuthSelection } from '@/components/teams/entry/teamAuthAction';
import { teamSignInReturnPath } from '@/components/teams/entry/teamSignInHome';
import { HomeAuthenticationFlow } from '@/components/account/auth/HomeAuthenticationFlow';
import { TeamAuthenticationStep } from '@/components/teams/entry/TeamAuthenticationStep';
import { useExactHomeDestination } from '@/components/account/auth/useExactHomeDestination';
import { getCurrentAuth } from '@/auth/context/currentAuth';
import { useServerCredentialAccountScopeResolution } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { areServerProfileIdentifiersEquivalent, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { teamDetailPath, teamSetupPath } from '@/components/settings/teams/teamsRoutes';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { ConnectFamilyHead } from '@/components/connectFamily/ConnectFamilyHead';
import { parseToken } from '@/utils/auth/parseToken';
import { HomeCredentialUnreadableCard } from '@/components/sessions/access/UnboundSessionHomeScopeCard';
import { TeamJoinedContent } from './TeamJoinedContent';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { openAddHome } from '@/components/homes/add/openAddHome';
import { createHomeCertificateRepairAction } from '@/components/homes/add/homeCertificateRepairAction';
import { describeHomeCertificateFailure } from '@/components/homes/add/homeClientCertificatePresentation';

function accountIdFromToken(token: string): string | null {
    try {
        return parseToken(token) || null;
    } catch {
        return null;
    }
}

/** A terminal answer about the link or its Home, read as one step of the Team join route under the family picture. */
function TeamJoinStateStep(props: Readonly<{
    stepId: string;
    testID: string;
    title: string;
    subtitle: string;
    onBack: () => void;
    primary?: AuthRouteStepAction;
    secondary?: AuthRouteStepAction;
}>) {
    return (
        <UnauthenticatedRouteStep
            shellTestID="team-join-shell"
            planet="team"
            stepId={props.stepId}
            testID={props.testID}
            title={props.title}
            subtitle={props.subtitle}
            onBack={props.onBack}
            primary={props.primary}
            secondary={props.secondary}
            mark={<ConnectFamilyHead end="team" phase="problem" />}
            status
        />
    );
}

function TeamJoinStateShell(props: Readonly<{
    children: React.ReactNode;
    stepId: string;
    onBack: () => void;
}>) {
    return <UnauthenticatedRouteShell testID="team-join-shell" planet="team" stepId={props.stepId} onBack={props.onBack}>{props.children}</UnauthenticatedRouteShell>;
}

/**
 * Accepting a Team invitation.
 *
 * The bearer arrives in the route path and may only ever be sent to the Home the
 * link itself named. Child 05 §8 forbids substituting a chooser, the focused
 * Home, or the application origin when that Home cannot be resolved, because
 * previewing a bearer against a Home is what tells that Home the secret.
 */
export const TeamJoinScreen = React.memo(function TeamJoinScreen(props: Readonly<{
    /** The link's non-secret portable Home carrier, passed through unread by the route. */
    homeTarget?: string | null;
}> & (
    | Readonly<{
        token: string;
        targetBinding?: string | null;
        postAuthContinuation?: never;
    }>
    | Readonly<{ token?: never; postAuthContinuation: TeamInvitationPostAuthContinuationV1 }>
)) {
    const navigation = useNavigation();
    const router = useRouter();
    // Exact-Home focus may replace the workspace's Account binding. Keep the
    // dispatcher from the current committed render; the old one must retain
    // its scope/lifecycle guards and cannot enter the replacement workspace.
    const routerRef = React.useRef(router);
    React.useLayoutEffect(() => { routerRef.current = router; }, [router]);
    /**
     * `/join/<token>` is a cold-start deep link more often than not, so there
     * is frequently nothing behind it. Every exit goes through the one safe
     * back owner, which falls back to the root instead of a no-op `back`.
     */
    const exit = React.useCallback(() => {
        safeRouterBack({ router, navigation, fallbackHref: '/' });
    }, [navigation, router]);
    const [selection, setSelection] = React.useState<TeamAuthEntrySelection | null>(null);
    /**
     * Before an email-bound invitation mutates anything, the person may choose
     * to use another Account on the same Home. The screen then stops presenting
     * the current Account's scope and asks that Home for authentication methods
     * again. Nothing is signed out and the focused Home is untouched, so their
     * existing access elsewhere survives a cancelled recovery.
     */
    const [recoveringIdentity, setRecoveringIdentity] = React.useState(false);
    const [completedAdmission, setCompletedAdmission] = React.useState<Readonly<{
        outcome: 'joined';
        teamId: string;
        teamName: string;
        /** The Account the authentication produced; `null` when its token does not name one. */
        accountId: string | null;
    }> | null>(null);
    const useCurrentAccount = React.useCallback(() => {
        setSelection(null);
        setRecoveringIdentity(false);
    }, []);
    /**
     * Admission committed on the Home the link named, which is not necessarily the
     * Home this device is focused on. Opening the Team before that focus moves
     * would render the previously focused Home's Teams route and read as the join
     * having done nothing. This is the same arrival every committed capability
     * link uses, so it keeps its one focus/blocked/retry owner; retry re-runs only
     * the focus and this exact Team route — never the admission.
     *
     * The Account refresh is read through the canonical non-React accessor: a
     * capability route mounts this screen directly and it owns no Account state of
     * its own, exactly as the Personal Home bootstrap runtime does.
     */
    const destination = useExactHomeDestination({
        refreshAuth: React.useCallback(async () => {
            await getCurrentAuth()?.refreshFromActiveServer();
        }, []),
    });
    const openTeamOnExactHome = React.useCallback((
        serverId: string,
        teamId: string,
        page: 'team' | 'setup' = 'team',
    ) => destination.continueToHome(serverId, () => {
        routerRef.current.replace((page === 'setup' ? teamSetupPath : teamDetailPath)({
            serverId: resolveServerProfileScopeIdForIdentifier(serverId),
            teamId,
        }));
    }), [destination.continueToHome]);

    React.useEffect(() => {
        navigation?.setOptions?.({ title: t('teams.title') });
    }, [navigation]);

    const tokenParse = TeamInvitationTokenV1Schema.safeParse(props.token);
    const targetBinding = 'targetBinding' in props ? props.targetBinding : null;
    const targetBindingValid = React.useMemo(() => (
        props.postAuthContinuation
            ? true
            : isTeamInvitationTargetBindingValidBeforeResolution({
                token: props.token,
                carrier: props.homeTarget,
                binding: targetBinding,
            })
    ), [props.homeTarget, props.postAuthContinuation, props.token, targetBinding]);
    // Credential resolution updates this screen asynchronously. The link owner
    // keeps the resolved Home stable so nested exact-Home requests are not
    // retired merely because that credential state caused a parent render. A
    // current link for an unsaved Home acquires it here, in place, so this
    // mounted invitation and its in-memory bearer simply carry on.
    const target = usePortableHomeLinkTarget(targetBindingValid ? props.homeTarget : null);
    const scopeResolution = useServerCredentialAccountScopeResolution(
        target.kind === 'resolved' ? target.serverId : null,
    );

    if ((!tokenParse.success || !targetBindingValid) && !props.postAuthContinuation) {
        return (
            <TeamJoinStateStep
                stepId="invalid"
                testID="team-join-invalid"
                title={t('teams.join.invalidTitle')}
                subtitle={t('teams.join.askForNew')}
                onBack={exit}
            />
        );
    }

    // Two different unusable-target states with two different remedies. An
    // unresolvable or ambiguous carrier is terminal for this device — asking a
    // Home would be a guess about where the secret goes. A Home this device has
    // simply not adopted is ordinary on a first device, and the existing Homes
    // acquisition flow is the real next step; the invitation stays valid while
    // the person completes it, so reopening this link afterwards continues here.
    if (target.kind === 'unresolved' || target.kind === 'ambiguous') {
        return (
            <TeamJoinStateStep
                stepId={`target-${target.kind}`}
                testID={target.kind === 'ambiguous' ? 'team-join-ambiguous-home' : 'team-join-unresolved-home'}
                title={t('teams.join.unresolvedHomeTitle')}
                subtitle={t('teams.join.unresolvedHomeBody')}
                onBack={exit}
            />
        );
    }

    // A current link carries the Home's own descriptor, so the first device can
    // acquire it without leaving this invitation. Nothing is asked of any Home
    // until that acquisition has proven the descriptor's stable identity.
    // An address only an earlier link gave waits too, until this device knows whether it is signed in there.
    const addressFromEarlierLink = target.kind === 'resolved' && target.addressFromEarlierLink === true;
    if (target.kind === 'acquiring' || (addressFromEarlierLink && scopeResolution.kind === 'resolving')) {
        return (
            <TeamJoinStateShell stepId="acquiring" onBack={exit}>
                <SurfaceStateCard
                    testID="team-join-acquiring-home"
                    kind="loading"
                    title={t('common.loading')}
                    accessibilitySemantics="status"
                />
            </TeamJoinStateShell>
        );
    }

    if (target.kind === 'acquisition_failed') {
        const repair = target.certificateRepair;
        const problem = repair ? describeHomeCertificateFailure(repair.failure.code) : null;
        const repairAction = createHomeCertificateRepairAction(repair, 'team-join-use-client-certificate');
        return (
            <TeamJoinStateStep
                stepId="acquisition-failed"
                testID="team-join-unreachable-home"
                title={problem?.title ?? t('teams.join.unknownHomeTitle')}
                subtitle={repair ? `${repair.address}\n${problem?.body ?? t('teams.join.unknownHomeBody')}` : `${target.canonicalServerUrl}\n${t('teams.join.unknownHomeBody')}`}
                onBack={exit}
                primary={repairAction ?? { testID: 'team-join-retry-home', label: t('common.retry'), onPress: target.retry }}
                secondary={{ testID: 'team-join-add-home', label: t('server.addServerTitle'), onPress: () => openAddHome(router) }}
            />
        );
    }

    // Nor may the invitation go to an address only an earlier link gave.
    const addressUnknown = target.kind === 'unknown_home'
        || (addressFromEarlierLink && scopeResolution.kind === 'signed_out');
    if (addressUnknown || scopeResolution.kind === 'unknown_home') {
        return (
            <TeamJoinStateStep
                stepId={addressUnknown ? 'unknown-home' : 'scope-unknown-home'}
                testID="team-join-unknown-home"
                title={t('teams.join.unknownHomeTitle')}
                subtitle={t('teams.join.unknownHomeBody')}
                onBack={exit}
                primary={{ testID: 'team-join-add-home', label: t('server.addServerTitle'), onPress: () => openAddHome(router) }}
            />
        );
    }

    // This device could not read its saved credential for the Home. Whether an
    // Account is saved here is unknown, so offering sign-in could replace a
    // credential that still exists; the invitation stays valid for later.
    if (scopeResolution.kind === 'unavailable' && target.kind === 'resolved') {
        return (
            <TeamJoinStateShell stepId="credential-unavailable" onBack={exit}>
                <HomeCredentialUnreadableCard
                    serverId={target.serverId}
                    testID="team-join-home-unavailable"
                    reason={t('homeGovernance.credentialUnreadableInviteBody')}
                    secondaryAction={{ label: t('common.back'), onPress: exit }}
                />
            </TeamJoinStateShell>
        );
    }

    // Membership is already committed; only reaching its Home is left. A device
    // that cannot get there keeps a visible retry instead of being dropped onto
    // whichever Home it was looking at before.
    if (destination.state.kind !== 'idle') {
        const destinationState = destination.state;
        return destinationState.kind === 'focusing'
            ? (
                <TeamJoinStateShell stepId="destination-focusing" onBack={exit}>
                    <SurfaceStateCard
                        testID="team-join-destination-home"
                        kind="loading"
                        title={t('common.loading')}
                        accessibilitySemantics="status"
                    />
                </TeamJoinStateShell>
            )
            : (
                <TeamJoinStateShell stepId="destination-unavailable" onBack={exit}>
                    <SurfaceStateCard replacesContent
                        testID="team-join-destination-home"
                        kind="unavailable"
                        title={t('teams.join.offlineTitle')}
                        reason={t('settingsAccount.nativePassword.serverUnavailable')}
                        action={{ label: t('common.retry'), onPress: destinationState.retry }}
                        secondaryAction={{ label: t('common.back'), onPress: exit }}
                        accessibilitySemantics="alert"
                    />
                </TeamJoinStateShell>
            );
    }

    if (completedAdmission) {
        return (
            <TeamJoinStateShell stepId="admission-complete" onBack={exit}>
                <TeamJoinedContent
                    result={completedAdmission}
                    teamName={completedAdmission.teamName}
                    accountScope={completedAdmission.accountId ? {
                        serverId: resolveServerProfileScopeIdForIdentifier(target.serverId),
                        accountId: completedAdmission.accountId,
                    } : null}
                    onOpenTeam={() => openTeamOnExactHome(target.serverId, completedAdmission.teamId)}
                    setupContinuation={{
                        label: t('teams.join.setUpForTeam', { team: completedAdmission.teamName }),
                        onContinue: () => openTeamOnExactHome(target.serverId, completedAdmission.teamId, 'setup'),
                    }}
                />
            </TeamJoinStateShell>
        );
    }

    const selected = selection ? projectTeamAuthSelection(selection) : null;
    const matchingScope = !recoveringIdentity && scopeResolution.kind === 'bound'
        ? scopeResolution.scope
        : null;
    if (props.postAuthContinuation && !matchingScope && scopeResolution.kind !== 'resolving') {
        return (
            <TeamJoinStateShell stepId="post-auth-account-unavailable" onBack={exit}>
                <SurfaceStateCard replacesContent
                    testID="team-join-post-auth-account-unavailable"
                    kind="unavailable"
                    title={t('teams.join.inactiveTitle')}
                    reason={t('teams.join.askForNew')}
                    action={{ label: t('common.back'), onPress: exit }}
                    accessibilitySemantics="status"
                />
            </TeamJoinStateShell>
        );
    }
    if (selection && selected && tokenParse.success) {
        // Credential adoption publishes resolving/bound before this flow's
        // completion callback. The selected flow owns that continuation until
        // it completes or the person leaves; scope publication must not unmount
        // it and abort a fresh Account's already-committed Team admission.
        // Generic OAuth/mTLS pending custody must never retain the invitation
        // bearer. Recovery lands on the exact Team/Home entry; without a valid
        // server-held purpose-bound continuation, admission fails closed.
        // The Team sign-in return URL has one constructor. Spelling it a second
        // time here is how the two would eventually disagree about the carrier
        // an external round trip must come back with.
        const returnTo = teamSignInReturnPath({
            teamId: selection.teamId,
            carrier: props.homeTarget,
        });
        return (
            <TeamAuthenticationStep selection={selection} onBack={() => setSelection(null)}>
                <HomeAuthenticationFlow
                    target={target.target}
                    actions={[selected]}
                    openChosenAction
                    returnTo={returnTo}
                    teamAdmission={{
                        teamId: selection.teamId,
                        invitationToken: tokenParse.data,
                        origin: selection.action.origin,
                        accountSelection: recoveringIdentity ? 'another' : 'current',
                    }}
                    nativeAdmission={{ kind: 'team_invitation', token: tokenParse.data }}
                    invitationEmailVerificationRequired={selection.invitationEmailVerificationRequired === true}
                    onAuthenticated={(authenticatedHome) => {
                        // A completed membership can go straight to the Team. A
                        // paid-seat request or a sign-in returns to this bearer's
                        // entry once the exact Home's saved credential resolves.
                        if (selected.execution.kind !== 'mtls'
                            && authenticatedHome.teamId === selection.teamId) {
                            const admission = {
                                outcome: 'joined',
                                teamId: authenticatedHome.teamId,
                                teamName: selection.teamName,
                                accountId: accountIdFromToken(authenticatedHome.credentials.token),
                            } as const;
                            // Off-Home auth stores the credential without publishing it into
                            // the focused Account. Reach its existing profile owner before
                            // asking for a name; focus retry never repeats admission.
                            if (!areServerProfileIdentifiersEquivalent(target.serverId, getActiveServerSnapshot().serverId)) {
                                void destination.continueToHome(target.serverId, () => setCompletedAdmission(admission));
                            } else {
                                setCompletedAdmission(admission);
                            }
                            return;
                        }
                        setSelection(null);
                        setRecoveringIdentity(false);
                    }}
                    onBack={() => setSelection(null)}
                />
            </TeamAuthenticationStep>
        );
    }

    return (
        <TeamAuthEntrySurface
            invitation={props.postAuthContinuation
                ? { continuation: props.postAuthContinuation, accountScope: matchingScope ?? undefined }
                : { token: tokenParse.success ? tokenParse.data : '', accountScope: matchingScope ?? undefined }}
            accountScopeResolving={scopeResolution.kind === 'resolving'}
            target={target.target}
            onBack={exit}
            onUseCurrentAccount={recoveringIdentity ? useCurrentAccount : undefined}
            // This pre-acceptance choice re-opens authentication for the same
            // Home. It never consumes the invitation, signs anything out, or
            // changes which Home is focused.
            onRecoverIdentity={recoveringIdentity ? undefined : () => setRecoveringIdentity(true)}
            onSelectAction={(next) => setSelection(next)}
            onAdmissionComplete={(result) => openTeamOnExactHome(target.serverId, result.teamId)}
            onSetupTeam={(result) => openTeamOnExactHome(target.serverId, result.teamId, 'setup')}
        />
    );
});
