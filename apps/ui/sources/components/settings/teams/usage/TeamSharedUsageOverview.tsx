import * as React from 'react';
import { changeTeamUsageBudgetsV1, type TeamUsageBudgetChangeV1, type TeamUsageBudgetV1 } from '@happier-dev/protocol/teams/teamUsageBudgetV1';

import { useRouter } from '@/components/appShell/workspace/destinationRoute';

import { UsageFilterBar, usageTokensCostMetricOptions } from '@/components/settings/usage/UsageFilterBar';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemLoadStateRows } from '@/components/ui/lists/ItemLoadStateRows';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useTeamMembersRoster } from '@/hooks/teams/useTeamMembersRoster';
import { isTeamActionApprovalPendingError } from '@/sync/ops/teams/teamActionClient';
import { setTeamPolicy } from '@/sync/ops/teams/teamOperations';
import { readTeamSharedUsageNames, type TeamSharedUsageNames } from '@/sync/ops/teams/teamUsageNames';
import {
  readTeamSharedUsageMonth,
  resolveTeamSharedUsageMonthRange,
  TEAM_SHARED_USAGE_PERIODS,
  teamSharedUsageMemberNamesReader,
  teamSharedUsageMemberReader,
  type TeamSharedUsagePeriod,
  type TeamSharedUsageRead,
} from '@/sync/ops/teams/teamUsageSharingOperations';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { useTeamPlanRead, type TeamPlanRead } from '../plan/useTeamPlanRead';
import { teamMutationFailureLabel } from '../teamMutationPresentation';
import { TeamReadFailureRows } from '../TeamReadFailureRows';
import type { TeamSectionContext } from '../teamSectionContext';
import { teamUsageSharingPath } from '../teamsRoutes';
import { sharesProjectNames, type TeamSharedUsageMetric } from './teamSharedUsageModel';
import { sharesSessionTitles, TeamSharedUsageMemberDetail } from './TeamSharedUsageNames';
import { TeamSharedUsageMembers, TeamSharedUsageView } from './TeamSharedUsageView';
import { TeamUsageBudgets } from './TeamUsageBudgets';
import type { TeamUsagePeople } from './teamUsagePeople';

const NO_SCOPE_FILTERS: readonly never[] = [];
const NO_COST_BASES: readonly never[] = [];
const keepCostBasis = () => {};

/**
 * The top of Team › Usage: what members share of their own usage, for the Team's owners and admins. The Home cuts each
 * answer to the member's choice, so nothing here hides anything; a person who shares nothing arrives without numbers.
 */
export function TeamSharedUsageOverview(props: Readonly<{
  context: TeamSectionContext;
  read: TeamPlanRead<TeamSharedUsageRead>;
  period: TeamSharedUsagePeriod;
  onPeriodChange: (period: TeamSharedUsagePeriod) => void;
}>) {
  const { context, read, period, onPeriodChange } = props;
  const router = useRouter();
  const [metric, setMetric] = React.useState<TeamSharedUsageMetric>('cost');
  const roster = useTeamMembersRoster({ scope: context.scope, address: context.address, filter: 'all', enabled: context.team.capabilities.viewRoster });
  // A Team wake announces a changed choice, not a colleague's new usage: coming back to the page asks again.
  const { reload } = read;
  const kept = read.value !== null;
  React.useEffect(() => { if (kept) reload(); }, [reload]);
  // Keep the earlier period while the new one loads, until a Team wake invalidates it.
  const earlierRef = React.useRef<Readonly<{ period: TeamSharedUsagePeriod; value: TeamSharedUsageRead | null }>>({ period, value: null });
  if (read.unconfirmed) earlierRef.current = { period, value: null };
  else if (read.value) earlierRef.current = { period, value: read.value };
  else if (read.failure || earlierRef.current.period === period) earlierRef.current = { period, value: null };
  const shown = read.value ?? earlierRef.current.value;
  // Every member is a row here, so the roster is read to its end: at once for the names that stand while the numbers wait.
  const { hasMore, status, loadMore } = roster;
  const unnamed = !shown || shown.members.some((member) => !roster.rows.some((row) => row.accountId === member.accountId));
  React.useEffect(() => {
    // A failed page waits for the next refresh instead of being asked again at once.
    if (unnamed && hasMore && status === 'ready') fireAndForget(loadMore(), { tag: 'TeamSharedUsageOverview.roster' });
  }, [unnamed, hasMore, status, loadMore, roster.rows]);
  const people = { roster: roster.rows, viewerAccountId: context.scope.accountId };
  const names = useTeamPlanRead(context, readTeamSharedUsageNames, shown?.members.some(sharesProjectNames) ?? false, true);
  const retryNames = !names.value && names.failure ? { onRetryNames: names.reload } : {};

  // A Home from before the budgets answers none at all, and would refuse one.
  const budgets = shown?.budgets
    ? <TeamSharedUsageBudgets {...people} context={context} read={read} shown={shown} budgets={shown.budgets} names={names.value} /> : null;

  if (shown && !shown.members.some((member) => member.usage)) {
    return (
      <>
      <ItemGroup testID="team-shared-usage-empty-section" title={t('teams.usage.shared.totalTitle')}>
        <SurfaceStateCard
          testID="team-shared-usage-empty"
          kind="empty"
          title={t('teams.usage.shared.emptyTitle')}
          reason={t('teams.usage.shared.emptyBody', { page: t('teams.usage.shared.ownTitle') })}
          {...(context.team.viewerRole ? { action: {
            label: t('teams.usage.shared.emptyAction'),
            onPress: () => router.push(teamUsageSharingPath(context.address)),
            testID: 'team-shared-usage-empty-choose',
          } } : {})}
        />
      </ItemGroup>
      {budgets}
      </>
    );
  }
  return (
    <>
      <ItemGroup surface="none">
        <UsageFilterBar
          testID="team-shared-usage-filters"
          period={{ relative: period }}
          periods={TEAM_SHARED_USAGE_PERIODS}
          onPeriodChange={(next) => { const offered = TEAM_SHARED_USAGE_PERIODS.find((option) => option === next); if (offered) onPeriodChange(offered); }}
          costBasis="auto"
          costBasisOptions={NO_COST_BASES}
          costBasisPending={false}
          onCostBasisChange={keepCostBasis}
          coverageIncomplete={false}
          scopeFilters={NO_SCOPE_FILTERS}
          metricOptions={usageTokensCostMetricOptions()}
          metric={metric}
          onMetricChange={setMetric}
        />
      </ItemGroup>
      {shown ? (
        <TeamSharedUsageView {...people} read={shown} metric={metric} names={names.value} {...retryNames} replacing={shown !== read.value} budgets={budgets}
          renderMemberDetail={(member) => (
            <TeamSharedUsageOpenedMember {...people} {...retryNames} context={context} member={member} period={period} names={names.value} metric={metric} />
          )} />
      ) : (
        <>
          <ItemGroup testID="team-shared-usage-total" title={t('teams.usage.shared.totalTitle')} description={t('teams.usage.shared.totalDescription')}>
            {read.failure
              ? <TeamReadFailureRows testID="team-shared-usage-load" failure={read.failure} onRetry={read.reload} address={context.address} serverId={context.address.serverId} />
              : <ItemLoadStateRows testID="team-shared-usage-load" rows={3} state={{ kind: 'loading' }} />}
          </ItemGroup>
          {read.failure ? null : (
            <ItemGroup title={t('teams.tabs.members')} description={t('teams.usage.shared.membersDescription')}>
              <TeamSharedUsageMembers {...people} members={null} metric={metric} />
            </ItemGroup>
          )}
        </>
      )}
    </>
  );
}

/** The budgets with the month they are for. The page stands without waiting for that month. */
function TeamSharedUsageBudgets(props: TeamUsagePeople & Readonly<{
  context: TeamSectionContext;
  read: TeamPlanRead<TeamSharedUsageRead>;
  shown: TeamSharedUsageRead;
  budgets: readonly TeamUsageBudgetV1[];
  names: TeamSharedUsageNames | null;
}>) {
  const { context, read, shown, budgets, names, ...people } = props;
  const range = resolveTeamSharedUsageMonthRange();
  // The page's own answer serves when it covers exactly this month.
  const pageIsMonth = read.value?.range.startMs === range.startMs && read.value.range.endMs === range.endMs;
  const month = useTeamPlanRead(context, readTeamSharedUsageMonth, budgets.length > 0 && !pageIsMonth && range.endMs > range.startMs, true);
  const { reload } = month;
  const kept = month.value !== null;
  React.useEffect(() => { if (kept) reload(); }, [reload]);
  const save = async (changes: readonly TeamUsageBudgetChangeV1[]): Promise<string | null> => {
    try {
      const outcome = await setTeamPolicy({ scope: context.scope, address: context.address, usageBudgets: [...changes] });
      if (outcome.kind !== 'succeeded') return teamMutationFailureLabel(outcome.failure, 'policy');
      if (read.value) read.accept({ ...read.value, budgets: changeTeamUsageBudgetsV1(budgets, changes) });
      read.reload();
      return null;
    } catch (cause) {
      if (!isTeamActionApprovalPendingError(cause)) return t('teams.errors.generic');
      context.requestApproval(cause.registration);
      return null;
    }
  };
  const members = pageIsMonth ? read.value!.members : month.value?.members ?? null;
  return (
    <TeamUsageBudgets {...people} budgets={budgets} members={shown.members} monthMembers={members} names={names}
      {...(!members && month.failure ? { onRetryMonth: month.reload } : {})}
      {...(context.team.capabilities.managePolicy && context.canMutate ? { onSave: save } : {})} />
  );
}

/** The team's answer holds each member's Projects; only their Sessions are asked for, and only when somebody looks. */
function TeamSharedUsageOpenedMember(props: Omit<React.ComponentProps<typeof TeamSharedUsageMemberDetail>, 'sessions' | 'titles' | 'onRetrySessions'> & Readonly<{
  context: TeamSectionContext;
  period: TeamSharedUsagePeriod;
}>) {
  const { context, period, ...detail } = props;
  const { accountId } = detail.member;
  const wanted = sharesSessionTitles(detail.member);
  const sessions = useTeamPlanRead(context, teamSharedUsageMemberReader(accountId, period), wanted, true);
  const titles = useTeamPlanRead(context, teamSharedUsageMemberNamesReader(accountId), wanted, true);
  const failed = [sessions, titles].filter((read) => !read.value && read.failure);
  return (
    <TeamSharedUsageMemberDetail {...detail} titles={titles.value}
      sessions={sessions.value?.members.find((member) => member.accountId === accountId) ?? null}
      {...(failed.length > 0 ? { onRetrySessions: () => failed.forEach((read) => read.reload()) } : {})} />
  );
}
