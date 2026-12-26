import * as React from 'react';
import type { ScrollViewProps } from 'react-native';

import { deriveArtifactCoarseKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import type { ResourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import type { PluginCollectionContractRefV1 } from '@happier-dev/protocol/plugins/data/collectionContractRefV1';
import {
  TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1,
  type TeamSharedResourceCollectionRefV1,
  type TeamSharedResourceSummaryRowV1,
} from '@happier-dev/protocol/teams/teamShareableResourceKindV1';

import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { artifactViewRoute } from '@/components/artifacts/artifactBrowserModel';
import { presentLockedArtifact } from '@/components/artifacts/presentLockedArtifact';
import { canCreateTeamOwnedArtifact } from '@/components/artifacts/owner/useArtifactOwnerChoices';
import { useTeamSharedArtifacts } from '@/components/artifacts/useTeamSharedArtifacts';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { showNewApprovalProfile } from '@/components/settings/actions/profile/NewApprovalProfileModal';
import { executeActionPolicyWrite } from '@/components/settings/actions/useActionPolicyWriter';
import { showBotTemplateDraftNew } from '@/components/sessions/bots/templates/botTemplateDraftDestination';
import { buildBotTemplateEditorRoute } from '@/components/sessions/bots/templates/botTemplateEditorDestination';
import { reviewRowFact, ReviewRowFactText } from '@/components/reviews/list/reviewRowFact';
import { workflowReferenceHeaderTitle } from '@/components/workflows/presentation/workflowReferenceHeaderTitles';
import { buildDiscussionRouteHref } from '@/components/discussions/discussionRoutes';
import { useTeamSharedDiscussions } from '@/components/discussions/useTeamSharedDiscussions';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { projectSourceRoute } from '@/components/projects/sources/projectSourceNavigation';
import { useProjectSources } from '@/components/projects/sources/useProjectSources';
import { buildCredentialsSecretRoute } from '@/components/settings/connectedServices/collection/connectedServicesCollectionRoutes';
import {
  machinePoolCollectionHref,
  machinePresetCollectionHref,
} from '@/components/settings/machines/collection/machineCollectionModel';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Icon } from '@/components/ui/icons/Icon';
import type { IconName } from '@/components/ui/icons/iconRegistry.generated';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemLoadStateRows } from '@/components/ui/lists/ItemLoadStateRows';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useTeamSharedCollectionRowOpener, useTeamSharedCollections } from '@/hooks/teams/useTeamSharedCollections';
import { useTeamSharedMachinePools } from '@/hooks/teams/useTeamSharedMachinePools';
import { useTeamSharedMachinePresets } from '@/hooks/teams/useTeamSharedMachinePresets';
import { useTeamSharedMachines } from '@/hooks/teams/useTeamSharedMachines';
import { useTeamSharedSavedSecrets } from '@/hooks/teams/useTeamSharedSavedSecrets';
import { useTeamSharedResourcesSummary } from '@/hooks/teams/useTeamSharedResourcesSummary';
import { usePluginAccountAvailabilityReader } from '@/sync/domains/plugins/availability/projection';
import type { TeamAddress } from '@/sync/domains/teams/teamAddress';
import { getApprovalProfileCatalogRows } from '@/sync/engine/settings/approvalProfileCatalog';
import { createWorkflowDefinitionRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { getTeamSharedResourcesSummarySnapshot, subscribeTeamsSnapshots } from '@/sync/store/teams/teamsSnapshots';
import { formatShortRelativeTimeAt } from '@/utils/time/formatShortRelativeTime';
import { useViewportClass } from '@/utils/platform/useViewportClass';
import { t } from '@/text';

import { TeamSection, TeamSectionPageHeader } from '../TeamSection';
import type { TeamSectionContext } from '../teamSectionContext';
import { teamReadFailureLabel } from '../teamMutationPresentation';
import { teamArtifactCreatePath } from '../teamsRoutes';
import { useTeamReadFailureAction } from '../useTeamReadFailureAction';
import {
  TEAM_SHARED_KIND_PRESENTATION,
  TEAM_SHARED_LIST_KINDS,
  TEAM_SHARED_PAGE_SIZE as PAGE_SIZE,
  readExactTeamSharedKind,
  type TeamSharedListKind,
} from './teamSharedKindPresentation';

type KindRow = Readonly<{
  key: string;
  title: string | undefined;
  subtitle?: React.ReactNode;
  /** Its key hasn't reached this Account yet. */
  locked?: true;
  detail?: string;
  href: string | null;
  /** Opens a record whose owner is not a route (a plugin's declared reader). */
  onOpen?: () => void;
}>;
type KindListState = Readonly<{
  rows: readonly KindRow[];
  loading: boolean;
  failure: Parameters<typeof teamReadFailureLabel>[0] | string | null;
  failedContinuation?: true;
  hasMore: boolean;
  loadMore?: () => unknown;
  reload?: () => void | Promise<unknown>;
}>;

type PresetScrollContinuation = React.RefObject<(() => Promise<void>) | null>;

export function useTeamSharedPresetScroll(enabled: boolean) {
  const continuation = React.useRef<(() => Promise<void>) | null>(null);
  const scrollTop = React.useRef(0);
  const onScroll = React.useCallback<NonNullable<ScrollViewProps['onScroll']>>((event) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    const previousTop = scrollTop.current;
    const top = contentOffset.y;
    scrollTop.current = top;
    const height = layoutMeasurement.height;
    if (top > previousTop && height > 0 && contentSize.height > height && Math.ceil(top + height) >= contentSize.height) {
      void continuation.current?.();
    }
  }, []);
  return { continuation, listScroll: enabled ? { onScroll, scrollEventThrottle: 16 } : undefined };
}

/** Shared through a Group is the one scope worth saying; a direct share is what this page already says. */
function scopeLine(
  scope: ResourceTeamShareScopeV1 | undefined,
): string | undefined {
  return scope === 'group'
    ? t('teams.overview.shared.throughGroup')
    : undefined;
}

/**
 * One kind of thing shared with a Team (plan F §5, lab L12-machines/credentials/documents): the kind's own
 * list Action with the Team filter, one row per record, each opening at its owner, where sharing is managed.
 */
export const TeamSharedKindScreen = React.memo(function TeamSharedKindScreen(
  props: Readonly<{
    serverId: string;
    teamId: string;
  }> & (
    | Readonly<{ kind: TeamSharedListKind }>
    | Readonly<{ kind: typeof TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1; collection: TeamSharedResourceCollectionRefV1 }>
  ),
) {
  const presentation = TEAM_SHARED_KIND_PRESENTATION[props.kind];
  const collection = props.kind === TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1 ? props.collection : null;
  const title = collection?.collectionId ?? t(presentation.title);
  const description = presentation.description ? t(presentation.description) : t('teams.overview.shared.kindDescription');
  const { continuation, listScroll } = useTeamSharedPresetScroll(props.kind === 'machinePresets');
  return (
    <TeamSection
      serverId={props.serverId}
      teamId={props.teamId}
      title={title}
      description={description}
      listScroll={listScroll}
      renderHeader={(context) => <TeamSharedKindHeader context={context} title={title} description={description}
        kind={props.kind} collection={collection} />}
    >
      {(context) => <TeamSharedKindBody context={context} kind={props.kind} collection={collection} presetScrollContinuation={continuation} />}
    </TeamSection>
  );
});

/**
 * The pushed kind page's head, as the overview pane's (lab L12-machinesp): the kind, "N shared with this Team" from the
 * summary owner, and the kind's existing share flow when it has one. Until the count is known it says what the page is.
 */
function TeamSharedKindHeader(props: Readonly<{
  context: TeamSectionContext;
  title: string;
  description: string;
  kind: TeamSharedListKind | typeof TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1;
  collection: TeamSharedResourceCollectionRefV1 | null;
}>) {
  const { context, kind, collection } = props;
  const router = useRouter();
  const presentation = TEAM_SHARED_KIND_PRESENTATION[kind];
  const summary = useTeamSharedResourcesSummary({ scope: context.scope, address: context.address, enabled: !presentation.description });
  const row = summary.kinds.find((candidate) => candidate.kind === TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1
    ? collection !== null && candidate.collection.pluginId === collection.pluginId
      && candidate.collection.collectionId === collection.collectionId
    : candidate.kind === kind);
  return (
    <TeamSectionPageHeader
      title={props.title}
      // The Home counts Docs and files together with Presets, Roles and Skills, which have lists of their own.
      description={!presentation.description && row?.status === 'available' && kind !== 'otherArtifacts' && kind !== 'prompts'
        ? t('teams.overview.summary.credentialsShared', { count: row.count })
        : props.description}
      // Only a kind with a share flow passes actions: an action that renders nothing still gives the phone header an
      // empty "…" menu (export a31cc0dacba, L12-machines-phone-390-light-overflow).
      actions={presentation.share ? (
        <TeamSharedKindShareAction kind={kind} teamName={context.team.name} testID="team-shared-kind-share"
          onOpen={(href) => router.push(href as never)} />
      ) : teamSharedKindCreate(context, kind) ? (
        <TeamSharedKindNewAction context={context} kind={kind} testID="team-shared-kind-new" />
      ) : undefined}
      teamName={context.team.name}
      homeName={context.homeName}
    />
  );
}

type NewActionProps = Readonly<{
  context: TeamSectionContext;
  kind: TeamSharedKindListKey;
  testID: string;
}>;

type TeamSharedKindListKey = TeamSharedListKind | typeof TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1;

function teamSharedKindCreate(context: TeamSectionContext, kind: TeamSharedKindListKey) {
  return context.canMutate && canCreateTeamOwnedArtifact(context.team)
    ? TEAM_SHARED_KIND_PRESENTATION[kind].create
    : undefined;
}

/** The kinds this viewer can create for the Team. */
export function creatableTeamSharedKinds(context: TeamSectionContext): readonly TeamSharedListKind[] {
  return TEAM_SHARED_LIST_KINDS.filter(kind => teamSharedKindCreate(context, kind) !== undefined);
}

/** Starts a new item of a kind for this Team: in its editor, or in the dialog a kind without one begins with. */
function useTeamSharedKindStart(context: TeamSectionContext) {
  const router = useRouter();
  const execution = useMountedActionExecution(context.scope);
  const { execute, ready } = execution;
  const isReady = (kind: TeamSharedKindListKey) => TEAM_SHARED_KIND_PRESENTATION[kind].create !== 'approvalProfile' || ready;
  const start = (kind: TeamSharedKindListKey) => {
    const create = teamSharedKindCreate(context, kind);
    if (!create) return;
    if (create === 'approvalProfile') {
      showNewApprovalProfile({
        scope: context.scope,
        profileRows: getApprovalProfileCatalogRows(context.scope),
        ownerChoice: { serverId: context.address.serverId, selected: { kind: 'team', teamId: context.address.teamId } },
        write: (input) => executeActionPolicyWrite(execute, input),
        onCreated: () => undefined,
      });
    } else if (create === 'botTemplate') {
      showBotTemplateDraftNew(context.scope, { kind: 'team', teamId: context.address.teamId }, execution, (draft) => {
        router.pushRetainingCurrent(buildBotTemplateEditorRoute(draft));
      });
    } else {
      router.pushRetainingCurrent(teamArtifactCreatePath(create.href, context.address) as never);
    }
  };
  return { isReady, start };
}

export function TeamSharedKindNewAction(props: NewActionProps) {
  return teamSharedKindCreate(props.context, props.kind) ? <TeamSharedKindNewButton {...props} /> : null;
}

function TeamSharedKindNewButton({ context, kind, testID }: NewActionProps) {
  const { isReady, start } = useTeamSharedKindStart(context);
  return <SectionActionButton testID={testID} icon="plus" disabled={!isReady(kind)}
    title={t(TEAM_SHARED_KIND_PRESENTATION[kind].create === 'botTemplate' ? 'botTemplates.createTemplate' : 'common.create')}
    onPress={() => start(kind)} />;
}

/** The overview's New: every kind this viewer can create for the Team, as the Members page's "Add member" opens its ways. */
export function TeamSharedNewMenu({ context, kinds, testID }: Readonly<{
  context: TeamSectionContext;
  kinds: readonly TeamSharedListKind[];
  testID: string;
}>) {
  const [open, setOpen] = React.useState(false);
  const { isReady, start } = useTeamSharedKindStart(context);
  return (
    <DropdownMenu
      testID={`${testID}-menu`}
      open={open}
      onOpenChange={setOpen}
      items={kinds.map((kind) => ({
        id: kind,
        testID: `${testID}:${kind}`,
        title: t(TEAM_SHARED_KIND_PRESENTATION[kind].title),
        icon: <Icon name={TEAM_SHARED_KIND_PRESENTATION[kind].icon} />,
        disabled: !isReady(kind),
      }))}
      onSelect={(id) => start(id as TeamSharedListKind)}
      placement="bottom"
      popoverAnchorAlign="end"
      matchTriggerWidth={false}
      showCategoryTitles={false}
      popoverPortalWebTarget="body"
      popoverAccessibilityLabel={t('common.create')}
      trigger={({ toggle }) => (
        <SectionActionButton testID={testID} icon="plus" title={t('common.create')} expanded={open} onPress={toggle} />
      )}
    />
  );
}

/** The kind's existing share flow ("Share a source with Acme"), from the kind presentation owner; none when it has none. */
export function TeamSharedKindShareAction(props: Readonly<{
  kind: TeamSharedKindListKey | TeamSharedResourceSummaryRowV1['kind'];
  teamName: string;
  testID: string;
  onOpen: (href: string) => void;
}>) {
  const share = TEAM_SHARED_KIND_PRESENTATION[props.kind].share;
  if (!share) return null;
  return (
    <SectionActionButton
      testID={props.testID}
      icon="plus"
      title={t(share.title, { team: props.teamName })}
      onPress={() => props.onOpen(share.href)}
    />
  );
}

/**
 * The list of one shared kind, without its page: the kind's own page above draws it, and on a wide layout the Team
 * overview shows it in its details pane beside the overview (plan F §6, lab L12-documents).
 */
export function TeamSharedKindBody(props: Readonly<{
  context: TeamSectionContext;
  kind: TeamSharedListKind | typeof TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1;
  collection: TeamSharedResourceCollectionRefV1 | null;
  presetScrollContinuation: PresetScrollContinuation;
  besideOverview?: boolean;
}>) {
  const { icon } = TEAM_SHARED_KIND_PRESENTATION[props.kind];
  if (props.kind === TEAM_SHAREABLE_COLLECTION_RESOURCE_KIND_V1) {
    return props.collection ? <CollectionList context={props.context} icon={icon} collection={props.collection} /> : null;
  }
  return <TeamSharedKindList context={props.context} kind={props.kind} icon={icon}
    presetScrollContinuation={props.presetScrollContinuation} besideOverview={props.besideOverview} />;
}

function TeamSharedKindList(
  props: Readonly<{
    context: TeamSectionContext;
    kind: TeamSharedListKind;
    icon: IconName;
    presetScrollContinuation: PresetScrollContinuation;
    besideOverview?: boolean;
  }>,
) {
  const { context, kind } = props;
  switch (kind) {
    case 'machines':
      return <MachinesList context={context} icon={props.icon} />;
    case 'machinePools':
      return <MachinePoolsList context={context} icon={props.icon} />;
    case 'machinePresets':
      return <MachinePresetsList context={context} icon={props.icon}
        scrollContinuation={props.presetScrollContinuation} besideOverview={props.besideOverview} />;
    case 'projectSources':
      return <ProjectSourcesList context={context} icon={props.icon} />;
    case 'discussions':
      return <DiscussionsList context={context} icon={props.icon} />;
    case 'savedSecrets':
      return <SavedSecretsList context={context} icon={props.icon} />;
    default: {
      const artifact = TEAM_SHARED_KIND_PRESENTATION[kind].artifact;
      return artifact ? <ArtifactsList context={context} icon={props.icon} artifact={artifact} /> : null;
    }
  }
}

type ListProps = Readonly<{ context: TeamSectionContext; icon: IconName }>;

function CollectionList({ context, icon, collection }: ListProps & Readonly<{ collection: TeamSharedResourceCollectionRefV1 }>) {
  const reader = usePluginAccountAvailabilityReader(context.scope, collection.pluginId, { exact: true });
  const contract = reader?.readCurrentCollectionContract(collection);
  if (contract?.kind === 'available') {
    return <CollectionRows context={context} icon={icon} collectionRef={contract.ref} sharedRowDestination={contract.sharedRowDestination} />;
  }
  if (!contract || contract.code === 'account_availability_not_loaded') {
    return <KindList address={context.address} icon={icon} state={{ rows: [], loading: true, failure: null, hasMore: false }} />;
  }
  return <SurfaceStateCard testID="team-shared-collection-unavailable" kind="unavailable" size="line" title={t('common.unavailable')} />;
}

/**
 * A contributed Collection's rows. Each opens at the reader its plugin declares for shared rows; a row says
 * Unavailable when there is no such reader here, or the reader refused it.
 */
function CollectionRows({ context, icon, collectionRef, sharedRowDestination }: ListProps & Readonly<{
  collectionRef: PluginCollectionContractRefV1;
  sharedRowDestination: string | undefined;
}>) {
  const list = useTeamSharedCollections({
    scope: context.scope,
    address: context.address,
    collectionRef,
    enabled: true,
    pageSize: PAGE_SIZE,
  });
  const open = useTeamSharedCollectionRowOpener({ scope: context.scope, collection: collectionRef, sharedRowDestination });
  const [refused, setRefused] = React.useState<ReadonlySet<string>>(() => new Set());
  const rows = React.useMemo(() => list.rows.map((row): KindRow => {
    const key = JSON.stringify([row.ownerAccountId, row.rowId]);
    const refuse = () => setRefused(current => new Set(current).add(key));
    const unavailable = open === null || refused.has(key);
    return {
      key,
      title: row.rowId,
      subtitle: scopeLine(row.sharedWithTeamScope),
      href: null,
      ...(unavailable ? { detail: t('common.unavailable') } : {
        onOpen: () => { void open(row).then(outcome => { if (!outcome.ok) refuse(); }, refuse); },
      }),
    };
  }), [list.rows, open, refused]);
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function MachinesList({ context, icon }: ListProps) {
  const list = useTeamSharedMachines({
    scope: context.scope,
    address: context.address,
    enabled: true,
  });
  const rows = React.useMemo(
    () =>
      list.rows.map((row): KindRow => ({
        key: row.machineId,
        title: row.label,
        subtitle: scopeLine(row.sharedWithTeamScope),
        href: machinePageHref({
          door: 'settings',
          target: { machineId: row.machineId, serverId: row.serverId },
        }),
      })),
    [list.rows],
  );
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function MachinePoolsList({ context, icon }: ListProps) {
  const list = useTeamSharedMachinePools({
    scope: context.scope,
    address: context.address,
    enabled: true,
  });
  const serverId = context.address.serverId;
  const rows = React.useMemo(
    () =>
      list.rows.map((row): KindRow => ({
        key: row.pool.id,
        title: row.pool.name,
        subtitle: scopeLine(row.sharedWithTeamScope),
        href: machinePoolCollectionHref({ poolId: row.pool.id, serverId }),
      })),
    [list.rows, serverId],
  );
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function MachinePresetsList({ context, icon, scrollContinuation, besideOverview }: ListProps & Readonly<{
  scrollContinuation: PresetScrollContinuation;
  besideOverview?: boolean;
}>) {
  const serverId = context.address.serverId;
  const list = useTeamSharedMachinePresets({ scope: context.scope, address: context.address, onApprovalPending: context.requestApproval });
  // The Overview already presents this Team qualification with its action once the count settles.
  const code = list.error?.code;
  const canShareNotice = besideOverview === true
    && (code === 'team_authentication_required' || code === 'team_authentication_unavailable');
  const subscribe = React.useCallback((notify: () => void) =>
    canShareNotice ? subscribeTeamsSnapshots(notify, { scopes: [context.scope], slices: ['sharedResources'] })
      : () => undefined, [canShareNotice, context.scope]);
  const readNoticeShown = React.useCallback(() => canShareNotice
    && getTeamSharedResourcesSummarySnapshot(context.scope, context.address)?.data?.some(
      (row) => row.kind === 'machinePresets' && row.status === 'unavailable' && row.reason === code,
    ) === true, [canShareNotice, code, context.scope, context.address]);
  const noticeShownBeside = React.useSyncExternalStore(subscribe, readNoticeShown, readNoticeShown);
  const onEndReached = list.hasMore && list.status === 'ready' ? list.loadMore : null;
  React.useLayoutEffect(() => {
    scrollContinuation.current = onEndReached;
    return () => { scrollContinuation.current = null; };
  }, [onEndReached, scrollContinuation]);
  const rows = React.useMemo(
    () =>
      list.rows.map((preset): KindRow => ({
        key: preset.id,
        title: preset.name,
        href: machinePresetCollectionHref({ serverId, presetId: preset.id }),
      })),
    [list.rows, serverId],
  );
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} noticeShownBeside={noticeShownBeside} />;
}

function ProjectSourcesList({ context, icon }: ListProps) {
  const { state, controller } = useProjectSources(context.scope, {
    sharedWithTeamId: context.address.teamId,
    limit: PAGE_SIZE,
    repositoryFacts: false,
  });
  const rows = React.useMemo(
    () =>
      state.rows.map((source): KindRow => ({
        key: source.id,
        title: source.name,
        subtitle: scopeLine(source.sharedWithTeamScope),
        href: projectSourceRoute(source.id, context.address.serverId),
      })),
    [state.rows, context.address.serverId],
  );
  return (
    <KindList
      address={context.address}
      icon={icon}
      state={{
        rows,
        loading: state.status === 'initial' || state.status === 'loading',
        failure:
          state.status === 'refused' || state.status === 'offline'
            ? t('teams.overview.shared.failed')
            : null,
        hasMore: state.coverage.nextCursor !== null,
        loadMore: () => state.coverage.nextCursor ? controller.load(state.query, state.coverage.nextCursor) : undefined,
        reload: state.status === 'offline' ? () => controller.load() : undefined,
      }}
    />
  );
}

function DiscussionsList({ context, icon }: ListProps) {
  const list = useTeamSharedDiscussions({
    scope: context.scope,
    address: context.address,
    enabled: true,
  });
  const serverId = context.address.serverId;
  const rows = React.useMemo(
    () =>
      list.rows.map((row): KindRow => ({
        key: row.id,
        title: row.title ?? t('teams.overview.shared.untitled'),
        subtitle: scopeLine(row.sharedWithTeamScope),
        href: buildDiscussionRouteHref({
          target: {
            kind: 'discussion',
            address: { serverId },
            discussionId: row.id,
          },
        }),
      })),
    [list.rows, serverId],
  );
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function SavedSecretsList({ context, icon }: ListProps) {
  const list = useTeamSharedSavedSecrets({
    scope: context.scope,
    address: context.address,
    enabled: true,
    pageSize: PAGE_SIZE,
  });
  const serverId = context.address.serverId;
  const rows = React.useMemo(
    () =>
      list.rows.map((row, index): KindRow => ({
        key: 'ref' in row ? row.ref : `corrupt:${index}`,
        title:
          ('name' in row ? row.name : null) ??
          t('teams.overview.shared.untitled'),
        subtitle:
          'sharedWithTeamScope' in row
            ? scopeLine(row.sharedWithTeamScope)
            : undefined,
        href: 'ref' in row ? buildCredentialsSecretRoute({ ref: row.ref, serverId, sharedWithTeamId: context.address.teamId }) : null,
      })),
    [list.rows, serverId, context.address.teamId],
  );
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function ArtifactsList({
  context,
  icon,
  artifact,
}: ListProps & Readonly<{ artifact: NonNullable<typeof TEAM_SHARED_KIND_PRESENTATION[TeamSharedKindListKey]['artifact']> }>) {
  const { teamResourceKind: kind, kinds, openedCoarseKind } = artifact;
  const list = useTeamSharedArtifacts({
    scope: context.scope,
    address: context.address,
    teamResourceKind: kind,
    kinds,
    enabled: true,
    pageSize: PAGE_SIZE,
  });
  const serverId = context.address.serverId;
  const phone = useViewportClass() === 'compact';
  const rows = React.useMemo(() => {
    const now = Date.now();
    // Locked rows do not expose the private header fields needed to identify a bundle subtype.
    const matches = kinds === undefined
      // A bucket's own list holds what no exact kind's list shows (an ordinary Doc or file).
      ? list.rows.filter(row => readExactTeamSharedKind(kind, row) === null)
      : openedCoarseKind === undefined ? list.rows : list.rows.filter(row =>
        row.availability?.kind === 'locked' || deriveArtifactCoarseKindV1(row.header) === openedCoarseKind);
    return matches.map((row): KindRow => {
      // A workflow's name is authored in its definition metadata; other kinds carry a header title.
      const authored = kind === 'workflows'
        ? workflowReferenceHeaderTitle(row.header)
        : typeof row.header.title === 'string' ? row.header.title : null;
      const locked = row.availability ? presentLockedArtifact({ availability: { kind: 'locked', reason: row.lockedReason ?? 'key_not_held' }, access: row.access }) : null;
      const title = locked ? locked.title : authored?.trim() ? authored : t('teams.overview.shared.untitled');
      const age = kind === 'reviews' ? formatShortRelativeTimeAt(row.createdAt, now) : null;
      // A phone row has one meta line: the status, then where, then when ("Couldn't finish · 1d"). Wide, the age
      // stands in the row's right-aligned meta column, as the Reviews list's does.
      const meta = [scopeLine(row.sharedWithTeamScope), phone ? age : null].filter(Boolean).join(' · ') || undefined;
      const review = row.review;
      return {
        key: row.artifactId,
        title,
        ...(locked ? { locked: true as const } : {}),
        subtitle: locked ? locked.hint : review && reviewRowFact(review)
          ? <ReviewRowFactText item={review} suffix={meta} />
          : meta,
        ...(age && !phone ? { detail: age } : {}),
        href:
          kind === 'workflows'
            ? createWorkflowDefinitionRoute(row.artifactId, serverId)
            : artifactViewRoute(row.artifactId, { serverId }),
      };
    });
  }, [kind, kinds, list.rows, openedCoarseKind, phone, serverId]);
  return <KindList address={context.address} icon={icon} state={pagedState(list, rows)} />;
}

function pagedState(
  list: Readonly<{
    status: string;
    error: Parameters<typeof teamReadFailureLabel>[0] | null;
    failedContinuation?: true;
    hasMore: boolean;
    loadMore: () => Promise<void>;
    reload: () => Promise<void>;
  }>,
  rows: readonly KindRow[],
): KindListState {
  return {
    rows,
    loading: list.status === 'loading' && rows.length === 0,
    failure: list.error,
    failedContinuation: list.failedContinuation,
    hasMore: list.hasMore,
    loadMore: list.loadMore,
    reload: list.reload,
  };
}

const LOADING_ROWS = 4;

/** The rows of one kind, each opening the record at its owner; loading, empty and failed states said once. */
function KindList(props: Readonly<{ address: TeamAddress; icon: IconName; state: KindListState; noticeShownBeside?: boolean }>) {
  const router = useRouter();
  const presentAction = useTeamReadFailureAction(props.address);
  const { state } = props;
  const { failure } = state;
  const testID = 'team-shared-kind-failed';
  const restart = typeof failure === 'object' && failure?.code === 'invalid_team_cursor';
  const retry = state.failedContinuation && !restart ? state.loadMore : state.reload;
  return (
    <ItemGroup testID="team-shared-kind-list">
      {state.loading ? (
        <ItemLoadStateRows
          testID="team-shared-kind-loading"
          state={{ kind: 'loading' }}
          rows={LOADING_ROWS}
        />
      ) : null}
      {typeof failure === 'string' ? (
        <ItemLoadStateRows
          testID={testID}
          state={{
            kind: 'failed',
            reason: failure,
            onRetry: state.reload,
          }}
        />
      ) : failure && !props.noticeShownBeside ? (
        <SurfaceStateCard
          testID={testID}
          kind="error"
          size="line"
          accessibilitySemantics="alert"
          title={failure.code === 'invalid_request' ? t('homeGovernance.invalidRead') : teamReadFailureLabel(failure)}
          action={retry ? presentAction(failure, {
            testIDPrefix: testID,
            onPress: () => { void retry(); },
            ...(restart ? { reloadsFirstPage: true } : {}),
          }) : undefined}
        />
      ) : null}
      {!state.loading && !state.failure && state.rows.length === 0 ? (
        <SurfaceStateCard
          testID="team-shared-kind-empty"
          kind="empty"
          size="line"
          title={t('teams.overview.shared.kindEmpty')}
        />
      ) : null}
      {state.rows.map((row) => (
        <Item
          key={row.key}
          testID={`team-shared-kind-row:${row.key}`}
          icon={<Icon name={row.locked ? 'lock' : props.icon} />}
          title={row.title}
          subtitle={row.subtitle}
          detail={row.detail}
          mode={row.href || row.onOpen ? 'interactive' : 'info'}
          showChevron={row.href !== null || row.onOpen !== undefined}
          onPress={row.href ? () => router.push(row.href as never) : row.onOpen}
        />
      ))}
      {!state.failure && state.hasMore && state.loadMore ? (
        <Item
          testID="team-shared-kind-more"
          title={t('teams.overview.shared.loadMore')}
          onPress={() => {
            void state.loadMore?.();
          }}
        />
      ) : null}
    </ItemGroup>
  );
}
