/**
 * Learning shows deploy takeaways and the Home's Always-On offer for scheduled work.
 */
import { useSeoWords } from './useSeoWords.js';
import { ENGLISH_WORDS, type SeoWords } from './words.js';
import { useState, type ReactNode } from 'react';
import {
  Button,
  Action,
  Item,
  ItemGroup,
  Stack,
  Toggle,
  Text,
  formatMinorAmount,
  resolveAlwaysOnOffer,
  useAlwaysOnPriceUnit,
  useExecutePluginAction,
  usePluginHostApi,
  type AlwaysOnOffer,
  usePluginTranslation,
} from '@happier-dev/plugin-ui';
import type { useSeoSitePlacement } from './SiteMove.js';
import type { learnDeployImpact } from '../deployLearning.js';
import { HOSTED_DEPLOY_LEARNING_WORKFLOW, readHostedDeployLearning, readHostedDeployLearningSchedules,
  type HostedDeployLearningResult } from '../hostedDeployLearningRead.js';
import type { Site } from '../sites.js';
import { SEO_ACTION_IDS, SEO_PLUGIN_ID } from '../seoActionIds.js';
import { useSeoRead } from './useSeoRead.js';

export type SeoLearningTemplate = Readonly<{
  id: 'seo-deploy-impact-learning' | 'social-weekly-learning';
  title: string;
  line: string;
  enabled: boolean;
  /** Null when the Social plugin that owns this template is not installed. */
  available: boolean;
}>;

export type SeoLearningResult =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'noEligibleDeploys' }>
  | Readonly<{
      kind: 'written';
      changedPages: number;
      insufficientSample: boolean;
      artifactId?: string;
    }>;

/** Team seats from the Home's published plan catalog, as "$24 a seat"; null when the Home sells no Team seat. */
export function teamSeatLine(
  teams:
    | Readonly<{
        seatPrices: readonly Readonly<{
          interval: string;
          amountMinor: number;
          currency: string;
        }>[];
      }>
    | null
    | undefined,
  { text, locale }: SeoWords = ENGLISH_WORDS,
): string | null {
  const seat = teams?.seatPrices.find((price) => price.interval === 'month');
  return seat
    ? text('plugins.seo.ui.onATeamItComes', 'On a Team it comes with every seat, {price} a seat.', { price: formatMinorAmount(seat.amountMinor, seat.currency, locale) })
    : null;
}

/**
 * The plan prices come from the Home's catalog through `resolveAlwaysOnOffer`.
 */
function AlwaysOnNote(
  props: Readonly<{ offer: Exclude<AlwaysOnOffer, { kind: 'unavailable' }>; seatLine: string | null; machineName: string }>,
) {
  const text = usePluginTranslation();
  const unit = useAlwaysOnPriceUnit();
  const { offer } = props;
  const title = offer.kind === 'hosted' ? text('plugins.seo.ui.alwaysOnOn', 'Always-On on {homeName}', { homeName: offer.homeName }) : text('plugins.seo.ui.alwaysOnOnYourHome', 'Always-On on your Home');
  const hosted = offer.kind === 'hosted' ? offer : null;
  const offerLine = !hosted
    ? text('plugins.seo.ui.yourHomeRunsAlwaysOn', 'Your Home runs Always-On on your own server. Scheduled work that supports it keeps running while your machines sleep.')
    : hosted.status === 'active'
      ? text('plugins.seo.ui.alwaysOnIsActiveOn', 'Always-On is active on this Account. Scheduled work that supports it keeps running while your machines sleep.')
      : hosted.price
        ? text('plugins.seo.ui.alwaysOnIsIncludedIn', 'Always-On is included in {plan} at {price}. It keeps supported scheduled work running while your machines sleep.', {
            plan: hosted.planName ?? text('plugins.seo.ui.aPaidPlan', 'a paid plan'), price: `${hosted.price.amount}${unit}` })
        : text('plugins.seo.ui.alwaysOnIsIncludedInIt', 'Always-On is included in {plan}. It keeps supported scheduled work running while your machines sleep.', {
            plan: hosted.planName ?? text('plugins.seo.ui.aPaidPlan', 'a paid plan') });
  return (
    <ItemGroup
      title={title}
      description={text('plugins.seo.ui.runAReviewNowOn', 'Run a review now on {machine}, or schedule reviews in Cloud for a site stored there.', { machine: props.machineName })}
      testID="seo-learning-always-on"
    >
      <Stack gap="xsmall">
        <Text variant="meta" tone="secondary" value={offerLine} />
        {hosted?.status === 'available' && props.seatLine ? (
          <Text variant="meta" tone="secondary" value={props.seatLine} testID="seo-learning-seat-line" />
        ) : null}
      </Stack>
    </ItemGroup>
  );
}

export type SeoLearningProps = Readonly<{
  templates?: readonly SeoLearningTemplate[];
  onToggle?: (id: SeoLearningTemplate['id'], enabled: boolean) => void;
  reviewAction?: ReactNode;
  offer: AlwaysOnOffer;
  seatLine: string | null;
  machineName: string;
  takeaways: Readonly<{ title: string; onOpen: () => void }> | null;
  result: SeoLearningResult;
}>;

export function SeoLearning(props: SeoLearningProps) {
  const text = usePluginTranslation();
  const { result } = props;
  return (
    <Stack gap="large" testID="seo-learning">
      {props.templates?.length ? <ItemGroup
        title={text('plugins.seo.ui.lookBackReviews', 'Look-back reviews')}
        description={text('plugins.seo.ui.twoOptionalReviewsThatWrite', 'Two optional reviews that write down what worked. Nothing runs until you turn one on.')}
      >
        {props.templates.map((template) => (
          <Item
            key={template.id}
            title={template.title}
            subtitle={
              template.available ? template.line : text('plugins.seo.ui.needsTheSocialPlugin', 'Needs the Social plugin.')
            }
            accessory={
              <Toggle label={template.title} value={template.enabled} disabled={!template.available} onChange={(enabled) => props.onToggle?.(template.id, enabled)} testID={`seo-learning-${template.id}`} />
            }
          />
        ))}
      </ItemGroup> : null}
      {props.offer.kind !== 'unavailable' ? (
        <AlwaysOnNote offer={props.offer} seatLine={props.seatLine} machineName={props.machineName} />
      ) : null}
      <ItemGroup
        title={text('plugins.seo.ui.deployImpact', 'Deploy impact')}
        description={text('plugins.seo.ui.pagesChanged14To28', 'Pages changed 14 to 28 days ago, compared over like-for-like windows.')}
        testID="seo-learning-result"
      >
        {props.reviewAction}
        {result.kind === 'none' ? (
          props.takeaways ? null : <Text variant="meta" tone="secondary" value={text('plugins.seo.ui.noRunYet', 'No run yet.')} />
        ) : result.kind === 'noEligibleDeploys' ? (
          <Text
            variant="meta"
            tone="secondary"
            value={text('plugins.seo.ui.noDeployIsOldEnough', 'No deploy is old enough to compare yet.')}
          />
        ) : (
          <Stack gap="xsmall">
            <Text
              variant="label"
              value={
                result.insufficientSample
                  ? text('plugins.seo.ui.tooFewSamplesYet', 'Too few samples yet')
                  : text('plugins.seo.ui.changedPagesCompared', '{count} changed pages compared', { count: result.changedPages })
              }
            />
            {result.insufficientSample ? (
              <Text
                variant="meta"
                tone="secondary"
                value={text('plugins.seo.ui.pagesChangedButTooFew', "{count} pages changed, but too few searches or visits came in to conclude anything. A dash is a signal that wasn't measured, never a zero.", { count: result.changedPages })}
              />
            ) : null}
          </Stack>
        )}
        {props.takeaways ? (
          <Item
            title={props.takeaways.title}
            subtitle={text('plugins.seo.ui.editableTakeawaysForYourProject', 'Editable takeaways for your Project Sessions')}
            accessory={
              <Button
                title={text('plugins.seo.ui.open2', 'Open')}
                variant="secondary"
                size="small"
                onPress={props.takeaways.onOpen}
              />
            }
          />
        ) : null}
      </ItemGroup>
    </Stack>
  );
}

export function SeoSiteLearning({ site, machineName, connectedAccount, placement }: Readonly<{
  site: Site;
  machineName: string;
  placement: Pick<ReturnType<typeof useSeoSitePlacement>, 'read' | 'retry'>;
  connectedAccount: NonNullable<Parameters<typeof learnDeployImpact>[0]['connectedAccount']> | null;
}>) {
  const words = useSeoWords();
  const { text } = words;
  const { id: siteId, latestLearningArtifactId, workspaceTarget, gscProperty, environmentId, conversionGoalEvent } = site;
  const host = usePluginHostApi();
  const [manualResult, setManualResult] = useState<SeoLearningResult>({ kind: 'none' });
  const [schedulesRead, retrySchedules] = useSeoRead(
    signal => readHostedDeployLearningSchedules(new Set([siteId]),
      (input, options) => host.executeAction('workflow.trigger.list', input, options), signal),
    [host, siteId], true,
  );
  const schedules = schedulesRead.kind === 'ready' ? schedulesRead.value : null;
  const savedSchedule = schedules?.find(({ set }) => set.enabled)?.set ?? schedules?.[0]?.set;
  const [hostedRead, retryHostedRead] = useSeoRead(
    schedules ? async signal => (await readHostedDeployLearning(schedules,
      {
        listRuns: (input, options) => host.executeAction('workflow.run.list', input, options),
        getRun: (input, options) => host.executeAction('workflow.run.get', input, options),
        listArtifacts: (input, options) => host.executeAction('artifact.list', input, options),
      }, signal,
      new Map([[siteId, latestLearningArtifactId]]))).get(siteId) : null,
    [host, siteId, schedules, latestLearningArtifactId], true,
  );
  const { read: placementRead, retry: retryPlacement } = placement;
  const [choosingCadence, setChoosingCadence] = useState(false);
  const [cadence, setCadence] = useState<'biweekly' | 'monthly' | null>(null);
  const addSchedule = useExecutePluginAction('workflow.trigger.add');
  const updateSchedule = useExecutePluginAction('workflow.trigger.update');
  const pendingSchedule = addSchedule.execution.status === 'pending' || updateSchedule.execution.status === 'pending';
  const scheduleFailure = addSchedule.execution.status === 'error' || addSchedule.execution.status === 'outcomeUnknown'
    ? addSchedule.execution : updateSchedule.execution.status === 'error' || updateSchedule.execution.status === 'outcomeUnknown'
      ? updateSchedule.execution : null;

  const workflow = HOSTED_DEPLOY_LEARNING_WORKFLOW;
  const conversionGoal = environmentId && conversionGoalEvent ? { environmentId, event: conversionGoalEvent } : undefined;
  // The Home cannot read the private Site settings, so its schedule carries what the report needs from them.
  const cloudGrowth = { jobKind: 'workflow_template' as const, workflow, siteId, ...(gscProperty ? { gscProperty } : {}),
    ...(conversionGoal ? { conversionGoal } : {}) };

  async function enableSchedule() {
    if (!cadence) return;
    const saved = await addSchedule.execute({
      workflow, ...(workspaceTarget ? { project: workspaceTarget } : {}), inputs: { siteId }, cloudGrowth,
      trigger: { kind: 'schedule', enabled: true, schedule: cadence === 'biweekly'
        ? { kind: 'interval', everyMs: 14 * 86_400_000, scheduleExpr: null, timezone: null }
        : { kind: 'cron', scheduleExpr: '0 0 1 * *', everyMs: null, timezone: 'UTC' } },
    });
    if (saved.status === 'success') {
      setChoosingCadence(false);
      setCadence(null);
      retrySchedules();
    }
  }

  async function setScheduleEnabled(enabled: boolean) {
    if (!savedSchedule) return;
    const saved = await updateSchedule.execute({ automationId: savedSchedule.automationId, expectedRevision: savedSchedule.revision,
      patch: { enabled, ...(enabled ? { cloudGrowth } : {}) } });
    if (saved.status === 'success') retrySchedules();
  }
  const [planRead] = useSeoRead(
    signal => host.executeAction('account.plan.get', {}, { signal }) as Promise<
      Parameters<typeof resolveAlwaysOnOffer>[0]['plan']
    >,
    [host],
  );
  const plan = planRead.kind === 'ready' ? planRead.value : null;
  const offer = resolveAlwaysOnOffer({ plan, homeName: text('plugins.seo.ui.yourHome', 'your Home') });
  const review = useExecutePluginAction({ pluginId: SEO_PLUGIN_ID, localId: SEO_ACTION_IDS.deployLearning });

  async function runReview() {
    const outcome = await review.execute({ siteId, connectedAccount });
    if (outcome.status !== 'success') return;
    const value = outcome.result as Awaited<ReturnType<typeof learnDeployImpact>>;
    if ('status' in value && value.status === 'written') {
      setManualResult({ kind: 'written', changedPages: value.changedPages, insufficientSample: value.insufficientSample,
        artifactId: value.artifactId });
    } else if ('status' in value && value.status === 'no_eligible_deploys') {
      setManualResult({ kind: 'noEligibleDeploys' });
    }
  }

  const hostedResult: HostedDeployLearningResult | undefined = hostedRead.kind === 'ready' ? hostedRead.value : undefined;
  const result: SeoLearningResult = manualResult.kind !== 'none' ? manualResult
    : hostedResult?.status === 'written' ? { ...hostedResult, kind: 'written' }
      : hostedResult?.status === 'no_eligible_deploys' ? { kind: 'noEligibleDeploys' } : { kind: 'none' };
  const artifactId = (result.kind === 'written' ? result.artifactId : undefined) ?? latestLearningArtifactId;
  return (
    <SeoLearning
      offer={offer}
      seatLine={teamSeatLine(plan?.offers?.teams, words)}
      machineName={machineName}
      result={result}
      takeaways={artifactId ? {
        title: text('plugins.seo.ui.deployTakeaways', 'Deploy takeaways'),
        onOpen: async () => {
          try { await host.openResource({ kind: 'artifact', artifactId }); }
          catch { await host.notify(text('plugins.seo.ui.deployTakeawaysCouldNotBe', 'Deploy takeaways could not be opened.'), { severity: 'error' }); }
        },
      } : null}
      reviewAction={
        <Stack gap="small" align="flex-start">
          <Button title={text('plugins.seo.ui.runDeployReview', 'Run deploy review')} onPress={runReview} busy={review.execution.status === 'pending'} />
          {savedSchedule ? <Toggle label={text('plugins.seo.ui.deployImpactLearning', 'Deploy impact learning')} value={savedSchedule.enabled}
            disabled={pendingSchedule} onChange={setScheduleEnabled} /> : null}
          {schedules && !savedSchedule && placementRead.kind === 'ready' && placementRead.value.placement?.placement.kind === 'cloud'
            ? choosingCadence ? <Stack gap="small" align="flex-start">
              <Button title={text('plugins.seo.ui.everyTwoWeeks', 'Every two weeks')} variant={cadence === 'biweekly' ? 'primary' : 'secondary'}
                onPress={() => setCadence('biweekly')} disabled={pendingSchedule} />
              <Button title={text('plugins.seo.ui.monthlyOnTheFirst', 'Monthly on the first')} variant={cadence === 'monthly' ? 'primary' : 'secondary'}
                onPress={() => setCadence('monthly')} disabled={pendingSchedule} />
              <Button title={text('plugins.seo.ui.enableDeployReviews', 'Enable deploy reviews')} onPress={enableSchedule} disabled={!cadence} busy={pendingSchedule} />
            </Stack> : <Button title={text('plugins.seo.ui.scheduleDeployReviews', 'Schedule deploy reviews')} variant="secondary" onPress={() => setChoosingCadence(true)} /> : null}
          {conversionGoal && (savedSchedule || choosingCadence) ? <Text variant="meta" tone="secondary"
            value={text('plugins.seo.ui.toCountConversionsYourHome', "To count conversions, your Home can read this Site's Analytics environment and goal event. If you change the goal, turn deploy reviews off and on.")} /> : null}
          {schedulesRead.kind === 'failed' ? <Action.Failure layout="centered" execution={schedulesRead.failure} onRetry={retrySchedules} /> : null}
          {schedules && !savedSchedule && placementRead.kind === 'failed'
            ? <Action.Failure layout="centered" execution={placementRead.failure} onRetry={retryPlacement} /> : null}
          {scheduleFailure ? <Action.Failure layout="centered" execution={scheduleFailure} /> : null}
          {hostedRead.kind === 'failed' ? <Action.Failure layout="centered" execution={hostedRead.failure} onRetry={retryHostedRead} /> : null}
          {review.execution.status === 'error' || review.execution.status === 'outcomeUnknown'
            ? <Action.Failure layout="centered" execution={review.execution} />
            : null}
        </Stack>
      }
    />
  );
}
