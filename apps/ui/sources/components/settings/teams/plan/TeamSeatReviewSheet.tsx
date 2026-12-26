import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { HappierRadioChoiceList } from '@happier-dev/plugin-ui/presentation';
import type { TeamRoleV1, TeamSeatsV1 } from '@happier-dev/protocol/teams';
import type { AccountDisplayProfileV1 } from '@happier-dev/protocol';

import { usePluginUiTheme } from '@/components/plugins/surfaces/pluginUiThemeProjection';
import { Avatar } from '@/components/ui/avatar/Avatar';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Text } from '@/components/ui/text/Text';
import { Modal, type CustomModalInjectedProps } from '@/modal';
import { resolveAccountDisplayName } from '@/sync/domains/account/formatAccountDisplayName';
import { ModalCardFooterActions } from '@/modal/components/card/ModalCardFooterActions';
import { useIsBottomSheet } from '@/modal/components/card/sheetDragDismiss';
import type { HomeDomainFailure } from '@/sync/api/home/homeServerActionTransport';
import { supportsHostedCheckout } from '@/sync/domains/purchases/purchaseFlow';
import { decideTeamSeatRequest, readTeamSeats } from '@/sync/ops/teams/teamSeatOperations';
import { isTeamActionApprovalPendingError } from '@/sync/ops/teams/teamActionClient';
import { reactivateTeamMember, setTeamMemberRole } from '@/sync/ops/teams/teamMemberOperations';
import { getPreferredLanguage, t } from '@/text';
import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';

import { teamRoleDescription, teamRoleLabel } from '../teamLabels';
import { teamMutationFailureLabel } from '../teamMutationPresentation';
import type { TeamSectionContext } from '../teamSectionContext';
import { readTeamSeatCost, TeamSeatReceipt } from './TeamSeatReceipt';
import { useTeamPlanRead } from './useTeamPlanRead';

type SeatedRole = Exclude<TeamRoleV1, 'guest'>;

/** Who the sheet is about: a queued request to approve, a guest to give a seat to, or a suspended person to bring back. */
export type TeamSeatReviewSubject =
  | Readonly<{
      kind: 'request';
      requestId: string;
      requestedRole: TeamRoleV1;
      name: string;
      accountId: string;
      avatarUrl: string | null;
      askedAt: string;
      status?: TeamSeatsV1['pendingRequests'][number]['status'];
    }>
  | Readonly<{
      kind: 'guest';
      membershipId: string;
      /** The role already chosen on the member's page. */
      role?: SeatedRole;
      name: string;
      accountId: string;
      avatarUrl: string | null;
      joinedAt: number;
    }>
  | Readonly<{
      kind: 'suspended';
      membershipId: string;
      name: string;
      accountId: string;
      avatarUrl: string | null;
      joinedAt: number;
    }>;

/** A queued request names its person from the profile its read returned. */
export function seatRequestSubject(
  request: Readonly<{ requestId: string; accountId: string; requestedRole: TeamRoleV1; askedAt: string;
    status?: TeamSeatsV1['pendingRequests'][number]['status'] }>,
  profile: AccountDisplayProfileV1 | null,
  viewerAccountId: string,
): TeamSeatReviewSubject {
  return {
    kind: 'request',
    requestId: request.requestId,
    requestedRole: request.requestedRole,
    name: resolveAccountDisplayName({ profile, accountId: request.accountId, viewerAccountId }).name,
    accountId: request.accountId,
    avatarUrl: profile?.avatarUrl ?? null,
    askedAt: request.askedAt,
    status: request.status,
  };
}

export type TeamSeatReviewProps = Readonly<{
  context: TeamSectionContext;
  subject: TeamSeatReviewSubject;
  /** The billing owner's read: the receipt says what one more seated person costs now and on the next bill. */
  seats: TeamSeatsV1;
  onDecided?: () => void;
}>;

type Phase =
  | Readonly<{ kind: 'choose' }>
  | Readonly<{ kind: 'busy' }>
  | Readonly<{ kind: 'adding' }>
  | Readonly<{ kind: 'done' }>
  | Readonly<{ kind: 'declined' }>;

/**
 * Give a seat (lab `ts2Give-A/R/P/D`): the flow sheet for an owner's yes. A queued request approves as asked; a guest
 * chooses a seated role, or stays a guest; a suspended person comes back as they were. The receipt says what one more
 * seat costs from the next bill, the primary names the charge, and the answer stays in the sheet: added, still being
 * added by billing, or declined.
 */
export function TeamSeatReviewSheet(
  props: TeamSeatReviewProps & CustomModalInjectedProps,
) {
  const { context, subject, onClose, setChrome, onDecided } = props;
  const { theme } = useUnistyles();
  const pluginTheme = usePluginUiTheme(theme);
  const phoneSheet = useIsBottomSheet();
  const locale = getPreferredLanguage();
  const [role, setRole] = React.useState<SeatedRole | 'guest'>(
    (subject.kind === 'guest' ? subject.role : undefined) ?? 'member',
  );
  const [phase, setPhase] = React.useState<Phase>({ kind: 'choose' });
  const [failure, setFailure] = React.useState<HomeDomainFailure<string> | null>(null);
  const cost = readTeamSeatCost(props.seats, locale);
  const { seats, monthlyIncrease, renewsAgain } = cost;
  const request = subject.kind === 'request';
  const { value: currentSeats, reload: reloadSeats } = useTeamPlanRead(context, readTeamSeats, request);
  const currentRequest = request
    ? currentSeats?.pendingRequests.find((item) => item.id === subject.requestId)
    : undefined;
  const recovering = request && (currentRequest?.status ?? subject.status) === 'pending_confirmation';
  const reviewEnded = request && currentSeats !== null && !currentRequest;
  const message = failure && !(recovering && failure.code === 'provider_unavailable')
    ? teamMutationFailureLabel(failure, 'seat')
    : null;
  const suspended = subject.kind === 'suspended';
  const charges = subject.kind !== 'guest' || role !== 'guest';

  React.useEffect(() => {
    if (reviewEnded && (phase.kind === 'choose' || phase.kind === 'adding')) onClose();
  }, [onClose, phase.kind, reviewEnded]);

  const finish = React.useCallback(
    (status: 'confirmed' | 'pending_confirmation' | 'cancelled') => {
      onDecided?.();
      setPhase({
        kind:
          status === 'confirmed'
            ? 'done'
            : status === 'pending_confirmation'
              ? 'adding'
              : 'declined',
      });
    },
    [onDecided],
  );

  // The Home's refusal stays beside the choice in the Team's own failure words; declining the approval says nothing.
  const refused = React.useCallback((failure: HomeDomainFailure<string>) => {
    setPhase({ kind: 'choose' });
    setFailure(failure);
  }, []);

  const decide = React.useCallback(
    async (requestId: string, decision: 'approve' | 'reject') => {
      const outcome = await decideTeamSeatRequest({
        scope: context.scope,
        address: context.address,
        requestId,
        decision,
      });
      if (outcome.kind === 'succeeded') return finish(outcome.value);
      if (outcome.kind === 'approvalPending') return onClose();
      refused(outcome.failure);
      if (outcome.failure.code === 'provider_unavailable') reloadSeats();
    },
    [context.address, context.scope, finish, onClose, refused, reloadSeats],
  );

  const confirm = React.useCallback(async () => {
    if (phase.kind !== 'choose' || reviewEnded) return;
    if (!charges) return onClose();
    setFailure(null);
    setPhase({ kind: 'busy' });
    if (subject.kind === 'request') return decide(subject.requestId, 'approve');
    // Giving a seat is the guest's new role, or the suspended person's return; a hosted Team queues it, and this
    // owner's yes is the approval.
    const target = { scope: context.scope, address: context.address, membershipId: subject.membershipId };
    let changed: Awaited<ReturnType<typeof setTeamMemberRole>>;
    try {
      changed = subject.kind === 'suspended'
        ? await reactivateTeamMember(target)
        : await setTeamMemberRole({ ...target, role });
    } catch (cause) {
      if (!isTeamActionApprovalPendingError(cause)) throw cause;
      // The person asked to be asked first; the seat then waits for this owner on the Seats page.
      context.requestApproval(cause.registration);
      return onClose();
    }
    if (changed.kind === 'seatPending')
      return decide(changed.requestId, 'approve');
    if (changed.kind === 'succeeded') return finish('confirmed');
    refused(changed.failure);
  }, [
    charges,
    context,
    decide,
    finish,
    onClose,
    phase.kind,
    refused,
    reviewEnded,
    role,
    subject,
  ]);

  const decline = React.useCallback(async () => {
    if (subject.kind !== 'request' || phase.kind !== 'choose' || reviewEnded) return onClose();
    setFailure(null);
    setPhase({ kind: 'busy' });
    await decide(subject.requestId, 'reject');
  }, [decide, onClose, phase.kind, reviewEnded, subject]);

  const settled =
    phase.kind === 'adding' ||
    phase.kind === 'done' ||
    phase.kind === 'declined';
  const title =
    phase.kind === 'done'
      ? t('teams.billing.doneTitle', { name: subject.name })
      : phase.kind === 'adding'
        ? t('teams.billing.addingTitle')
        : phase.kind === 'declined'
          ? t('teams.billing.declinedTitle')
          : request
            ? t('teams.billing.reviewTitle', { name: subject.name })
            : suspended
              ? t('teams.members.reactivateTitle', { name: subject.name })
              : t('teams.billing.giveTitle', { name: subject.name });
  const subtitle = recovering
    ? phase.kind === 'declined' ? t('teams.billing.declinedLead')
      : phase.kind === 'done' ? undefined : t('teams.billing.requestAdding')
    : phase.kind === 'done'
      ? t('teams.billing.doneLead', { team: context.team.name, count: seats })
      : phase.kind === 'adding'
        ? t('teams.billing.addingLead', {
            team: context.team.name,
            count: seats,
          })
        : phase.kind === 'declined'
          ? t('teams.billing.declinedLead')
          : request
            ? t('teams.billing.reviewLead')
            : suspended
              ? t('teams.billing.suspendedSeatSub')
              : t('teams.billing.giveLead');
  const primaryTitle = recovering ? t('common.retry') : !charges
    ? t('common.done')
    : request
      ? t('teams.billing.approve', { price: monthlyIncrease ?? '' })
      : suspended
        ? [t('teams.members.reactivate'), monthlyIncrease ? `+${t('teams.billing.perMonthShort', { price: monthlyIncrease })}` : null]
          .filter(Boolean).join(' · ')
        : t('teams.billing.give', { price: monthlyIncrease ?? '' });

  const note = React.useMemo(
    () => (
      <Text
        variant="meta"
        style={styles.secondary}
        testID="team-seat-review-note"
      >
        {t('teams.billing.billedMonthly')}
      </Text>
    ),
    [],
  );
  React.useEffect(() => {
    setChrome?.({
      kind: 'card',
      header: 'question',
      title,
      subtitle,
      testID: 'team-seat-review',
      scrollHost: 'bounded',
      phonePresentation: 'sheet',
      dimensions: { size: 'md' },
      footer: settled ? (
        <ModalCardFooterActions>
          <RoundButton
            size="small"
            title={t('common.done')}
            onPress={onClose}
            testID="team-seat-review-done"
          />
        </ModalCardFooterActions>
      ) : (
        <ModalCardFooterActions
          {...(phoneSheet || !charges || recovering ? {} : { lead: note })}
        >
          <RoundButton
            size="small"
            display="inverted"
            title={
              request ? t('teams.billing.decline') : t('teams.billing.notNow')
            }
            disabled={phase.kind === 'busy'}
            onPress={() => void decline()}
            testID="team-seat-review-decline"
          />
          <RoundButton
            size="small"
            testID="team-seat-review-confirm"
            title={primaryTitle}
            loading={phase.kind === 'busy'}
            onPress={() => void confirm()}
          />
        </ModalCardFooterActions>
      ),
    });
  }, [
    charges,
    confirm,
    decline,
    note,
    onClose,
    phase.kind,
    phoneSheet,
    primaryTitle,
    recovering,
    request,
    setChrome,
    settled,
    subtitle,
    title,
  ]);

  const receipt = <TeamSeatReceipt cost={cost} testID="team-seat-review-receipt" />;
  const when = formatWithCachedDateTimeFormatter(
    subject.kind === 'request' ? Date.parse(subject.askedAt) : subject.joinedAt,
    locale,
    { day: 'numeric', month: 'short' },
  );
  if (settled) {
    return (
      <View style={styles.body} testID="team-seat-review-result">
        {phase.kind === 'declined' ? null : receipt}
      </View>
    );
  }
  return (
    <View style={styles.body} testID="team-seat-review-body">
      <View style={styles.who} testID="team-seat-review-who">
        <Avatar
          id={subject.accountId}
          size={28}
          imageUrl={subject.avatarUrl}
        />
        <View style={styles.whoText}>
          <Text variant="label" emphasis="medium" style={styles.name} testID="team-seat-review-name">
            {subject.name}
          </Text>
          <Text variant="meta" style={styles.secondary}>
            {subject.kind === 'request'
              ? t('teams.billing.askedOn', {
                  role: seatRequestRoleWords(subject.requestedRole),
                  date: when,
                })
              : subject.kind === 'suspended'
                ? t('teams.members.joined', { when })
                : t('teams.billing.guestSince', { date: when })}
          </Text>
        </View>
      </View>
      {subject.kind === 'guest' ? (
        <HappierRadioChoiceList<SeatedRole | 'guest'>
          presentation="rows"
          theme={pluginTheme}
          accessibilityLabel={t('teams.billing.roleLabel')}
          testIDPrefix="team-seat-review-role"
          value={role}
          onChange={setRole}
          disabled={phase.kind === 'busy'}
          options={[
            ...(subject.role === 'owner' ? [{
              id: 'owner' as const,
              title: teamRoleLabel('owner'),
              description: teamRoleDescription('owner'),
              trailing: monthlyIncrease ? `+${monthlyIncrease}` : undefined,
              trailingUnit: t('teams.billing.perMonthUnit'),
              ...(role === 'owner' ? { detail: receipt } : {}),
            }] : []),
            {
              id: 'member',
              title: t('teams.billing.roleMember'),
              description: t('teams.billing.roleMemberSub'),
              trailing: monthlyIncrease ? `+${monthlyIncrease}` : undefined,
              trailingUnit: t('teams.billing.perMonthUnit'),
              ...(role === 'member' ? { detail: receipt } : {}),
            },
            {
              id: 'admin',
              title: t('teams.billing.roleAdmin'),
              description: t('teams.billing.roleAdminSub', {
                team: context.team.name,
              }),
              trailing: monthlyIncrease ? `+${monthlyIncrease}` : undefined,
              trailingUnit: t('teams.billing.perMonthUnit'),
              ...(role === 'admin' ? { detail: receipt } : {}),
            },
            {
              id: 'guest',
              title: t('teams.billing.keepGuest'),
              description: t('teams.billing.keepGuestSub'),
              tag: t('teams.billing.now'),
              trailing: t('teams.billing.free'),
            },
          ]}
        />
      ) : (
        receipt
      )}
      {renewsAgain && charges ? (
        <Text variant="meta" style={styles.secondary} testID="team-seat-review-renews">
          {t('planSurface.renewsAgain')}
        </Text>
      ) : null}
      {message ? (
        <Text
          variant="body"
          style={styles.error}
          testID="team-seat-review-message"
        >
          {message}
        </Text>
      ) : null}
      {phoneSheet && charges ? note : null}
    </View>
  );
}

/** "as a member": the role a seat is asked for, as it reads after a name. */
export function seatRequestRoleWords(role: TeamRoleV1): string {
  return role === 'owner'
    ? t('teams.billing.asOwner')
    : role === 'admin'
      ? t('teams.billing.asAdmin')
      : t('teams.billing.asMember');
}

export function renderTeamSeatReviewButton(
  button: Readonly<{ testID: string; title: string; disabled: boolean }>,
  review: TeamSeatReviewProps,
): React.ReactElement | undefined {
  if (!supportsHostedCheckout()) return undefined;
  return (
    <RoundButton
      {...button}
      size="small"
      display="secondary"
      onPress={() => showTeamSeatReview(review)}
    />
  );
}

export function showTeamSeatReview(params: TeamSeatReviewProps): void {
  Modal.show({
    component: TeamSeatReviewSheet,
    webPlacement: 'top',
    chrome: {
      kind: 'card',
      header: 'question',
      phonePresentation: 'sheet',
      scrollHost: 'bounded',
      dimensions: { size: 'md' },
    },
    props: params,
  });
}

const styles = StyleSheet.create((theme) => ({
  body: {
    paddingHorizontal: theme.space.s24,
    gap: theme.space.s20,
  },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.s12,
  },
  whoText: {
    flex: 1,
    gap: theme.space.s2,
  },
  name: {
    color: theme.colors.text.primary,
  },
  secondary: {
    color: theme.colors.text.secondary,
  },
  error: {
    color: theme.colors.state.danger.foreground,
  },
}));
