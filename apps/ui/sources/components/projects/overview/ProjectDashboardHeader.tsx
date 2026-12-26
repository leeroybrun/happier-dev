import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { buildWidgetSurfaceArtifactIdV1, type WidgetAreaLayoutSummaryV1 } from '@happier-dev/protocol/widgets';

import { showDocumentShareSheet } from '@/components/sharing/documents/showDocumentShareSheet';
import type { ShareSheetAnchor } from '@/components/sharing/presentShareSheet';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Modal } from '@/modal';
import { projectWorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { t } from '@/text';

import { useProjectSources } from '../sources/useProjectSources';
import { formatProjectSourceAddress } from '../sources/projectSourceAddress';
import { readSourceTeamId } from '../sources/ProjectSourcesRail';
import {
  WidgetAreaLayoutBar,
  type WidgetAreaLayoutActions,
  type WidgetAreaLayoutLabels,
  type WidgetAreaLayoutOption,
} from '@/components/widgets/area/WidgetAreaLayoutBar';
import { useDeviceType } from '@/utils/platform/responsive';
import { confirmDashboardDelete } from './confirmDashboardDelete';
import { isWidgetAreaLayoutOutcomeUnknown, useProjectDashboards } from './useProjectDashboards';
import type { ProjectAttachedDashboardSelection } from '../detail/projectRouteState';
import type { ProjectAttachedDashboardRead } from '@/components/widgets/area/useProjectWidgetAreaBinding';

/** A Project calls its named layouts dashboards. */
const DASHBOARD_LABELS: WidgetAreaLayoutLabels = {
  get list() { return t('projects.dashboard.label'); },
  current: (name) => t('projects.dashboard.current', { name }),
  get create() { return t('projects.dashboard.create'); },
  get createEllipsis() { return t('projects.dashboard.createEllipsis'); },
  get defaultLayout() { return t('projects.dashboard.default'); },
  actions: (name) => t('projects.dashboard.actions', { name }),
  get rename() { return t('projects.dashboard.rename'); },
  moveBefore: (name) => t('projects.dashboard.moveBefore', { name }),
  moveAfter: (name) => t('projects.dashboard.moveAfter', { name }),
  get delete() { return t('projects.dashboard.delete'); },
  get deleteLabel() { return t('projects.dashboard.deleteLabel'); },
};

/** The route's dashboard id for a summary: omitted for the default Overview (its stable identity). */
export function projectDashboardRouteId(
  dashboard: WidgetAreaLayoutSummaryV1,
): string | null {
  return dashboard.surface.owner.kind === 'project'
    ? (dashboard.surface.owner.layoutId ?? null)
    : null;
}

/**
 * The Overview's dashboard header (12s3): the bar bound to the canonical dashboard Actions and the
 * route's selection, plus the one place an unconfirmed delete says so (lab `p-overview` STATES D4).
 * Switching is route navigation only; it writes no layout and grants nothing.
 */
export const ProjectDashboardHeader = React.memo(function ProjectDashboardHeader(
  props: Readonly<{
    workspaceRef: WorkspaceRefV1;
    activeRootPath: string;
    activeWorktreeId?: string | null;
    projectName: string;
    /** The route's selected named dashboard; null is the default Overview. */
    layoutId: string | null;
    attachedDashboard?: ProjectAttachedDashboardSelection;
    sharedDashboard?: ProjectAttachedDashboardRead;
  }>,
) {
  const serverId = props.workspaceRef.serverId;
  const projectKey = React.useMemo(
    () => projectWorkspaceRefV1(props.workspaceRef).projectKey,
    [props.workspaceRef, serverId],
  );
  // The mounted area owns selection; this bar sends its canonical Action only.
    const phone = useDeviceType() === 'phone';
    const dashboards = useProjectDashboards({
      serverId: serverId,
      projectKey,
    });
    const { lifetime } = dashboards;
    const scope = lifetime?.scope ?? null;
    const destination = React.useMemo(() => ({}), [scope?.accountId, scope?.serverId, projectKey,
      props.workspaceRef.id, props.workspaceRef.serverId, props.workspaceRef.machineId,
      props.activeRootPath, props.activeWorktreeId, props.layoutId,
      props.attachedDashboard?.sourceId, props.attachedDashboard?.artifactId]);
    const currentDestination = React.useRef(destination);
    currentDestination.current = destination;
    const mounted = React.useRef(true);
    React.useEffect(() => {
      mounted.current = true;
      return () => { mounted.current = false; };
    }, []);
    const captureDestination = React.useCallback(() => {
      if (!lifetime?.isCurrent()) return null;
      const isCurrent = () => mounted.current && currentDestination.current === destination && lifetime.isCurrent();
      return isCurrent() ? { isCurrent } : null;
    }, [destination, lifetime]);
    const [unconfirmedDelete, setUnconfirmedDelete] = React.useState<
      Readonly<{ name: string; destination: object }> | null
    >(null);
    // A refused create, rename, move or delete changed nothing: the one notice owner (the dashboards
    // hook) says why and offers Retry, which repeats the exact request (a rename re-asks with the
    // name that was typed). Only a delete that got no answer is reported here, as possibly done.
    const [sourcesDemanded, setSourcesDemanded] = React.useState(false);
    const sources = useProjectSources(
      scope ?? { serverId: serverId, accountId: '' },
      { enabled: sourcesDemanded && scope !== null, lifetime },
    );
    const list = dashboards.state.dashboards;
    const selected = props.attachedDashboard ? null :
      list.find(
        (entry) => projectDashboardRouteId(entry) === props.layoutId,
      ) ??
      null;
    const unavailableId = !props.attachedDashboard && props.layoutId !== null && scope && projectKey ? buildWidgetSurfaceArtifactIdV1({
      ...scope, owner: { kind: 'project', projectId: projectKey, layoutId: props.layoutId },
    }) : null;

    // The default Overview is always an entry, even before the inventory answers: nothing jumps on arrival.
  // A preset this viewer has made their own carries the quiet dot (lab wgsaved R).
  const options = React.useMemo((): readonly WidgetAreaLayoutOption[] => [
    ...(list.length > 0
      ? list.map((entry) => ({ id: entry.artifactId, name: entry.name, isDefault: entry.isDefault, ...(entry.isEdited ? { edited: true } : {}) }))
      : [{ id: 'default', name: t('projects.pages.overview'), isDefault: true }]),
    // Until the inventory answers, the routed dashboard is unknown, not unavailable: it keeps its tab, pending.
    ...(!selected && unavailableId ? [dashboards.state.status === 'loading'
      ? { id: unavailableId, name: t('common.loading') }
      : { id: unavailableId, name: t('projects.dashboard.unavailable'), unavailable: true }] : []),
    ...(props.attachedDashboard && !list.some(entry => entry.artifactId === props.attachedDashboard?.artifactId)
      ? [{ id: props.attachedDashboard.artifactId, name: props.sharedDashboard?.name ?? t('projects.dashboard.unavailable'),
          ...(props.sharedDashboard ? {} : { unavailable: true }) }] : []),
  ], [list, selected, unavailableId, dashboards.state.status, props.attachedDashboard?.artifactId, props.sharedDashboard]);

  const select = React.useCallback(
      async (artifactId: string) => {
        const captured = captureDestination();
        if (!captured) return;
        const entry = list.find(
          (candidate) => candidate.artifactId === artifactId,
        );
        if (entry) await dashboards.select(entry);
      },
      [captureDestination, dashboards, list],
    );

    const create = React.useCallback(async (draft?: string): Promise<void> => {
      const captured = captureDestination();
      if (!captured) return;
      const name = (
        await Modal.prompt(
          t('projects.dashboard.create'),
          t('projects.dashboard.createBody', { project: props.projectName }),
          {
            ...(draft ? { defaultValue: draft } : {}),
            placeholder: t('projects.dashboard.namePlaceholder'),
            confirmText: t('common.create'),
          },
        )
      )?.trim();
      if (!name || !captured.isCurrent()) return;
      const outcome = await dashboards.create(name, undefined, () => { void create(name); });
      if (outcome.ok && outcome.dashboard && captured.isCurrent()) await dashboards.select(outcome.dashboard);
    }, [captureDestination, dashboards, props.projectName]);

    const shared = props.attachedDashboard && props.sharedDashboard?.artifactId === props.attachedDashboard.artifactId
      ? props.sharedDashboard : null;
    const actions = React.useMemo((): WidgetAreaLayoutActions | null => {
      if (!scope) return null;
      // An attached shared dashboard offers only what this viewer's own access to that document admits:
      // edit renames it in place, owner/admin also share it. Its owner's inventory (attach, order,
      // delete) is never this viewer's to change.
      if (shared) {
        const canEdit = shared.access !== 'view';
        const canShare = shared.access === 'owner' || shared.access === 'admin';
        if (!canEdit) return null;
        const renameShared = async (draft?: string): Promise<void> => {
          const captured = captureDestination();
          if (!captured) return;
          const name = (await Modal.prompt(t('projects.dashboard.renameTitle'), undefined, {
            defaultValue: draft ?? shared.name, placeholder: t('projects.dashboard.namePlaceholder'), confirmText: t('common.rename'),
          }))?.trim();
          if (!name || name === shared.name || !captured.isCurrent()) return;
          await dashboards.rename(shared, name, () => { void renameShared(name); });
        };
        return {
          ...(canShare ? { share: (anchor?: ShareSheetAnchor) => {
            if (!captureDestination()) return;
            showDocumentShareSheet({ kind: 'widget-area-layout.v1', artifactId: shared.artifactId, name: shared.name,
              ...(shared.access === 'owner' && projectKey ? { projectKey } : {}),
              subtitle: `${t('projects.dashboard.label')} · ${props.projectName}`, ...(anchor ? { anchor } : {}) });
          } } : {}),
          rename: () => renameShared(),
        };
      }
      if (!selected) return null;
      const at = list.indexOf(selected);
      const previous = at > 0 ? list[at - 1] : null;
      const next = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
      const teamSources = sources.state.rows.filter(
        (source) =>
          readSourceTeamId(source) !== null,
      );
      return {
        share: async (anchor?: ShareSheetAnchor) => {
          const captured = captureDestination();
          if (!captured) return;
          const outcome = await dashboards.prepareToShare(selected);
          if (!captured.isCurrent()) return;
          if (!outcome.ok) return;
          if (outcome.approvalPending || !outcome.dashboard) return;
          showDocumentShareSheet({
            kind: 'widget-area-layout.v1',
            artifactId: outcome.dashboard.artifactId,
            name: outcome.dashboard.name,
            ...(projectKey ? { projectKey } : {}),
            subtitle: `${t('projects.dashboard.label')} · ${props.projectName}`,
            ...(anchor ? { anchor } : {}),
          });
        },
        attach: {
          header: t('projects.dashboard.attachHeaderAny'),
          sources: teamSources.map((source) => ({
            id: source.id,
            name: source.name,
            address: source.repository ? formatProjectSourceAddress(source.repository) : source.name,
            attached: (source.attachments ?? []).some(
              (attachment) =>
                attachment.purpose === 'dashboard' &&
                attachment.ref.artifactId === selected.artifactId,
            ),
          })),
          onToggle: (sourceId) => {
            if (!captureDestination()) return;
            const source = teamSources.find(
              (candidate) => candidate.id === sourceId,
            );
            if (!source) return;
            const attached = (source.attachments ?? []).some(
              (attachment) =>
                attachment.purpose === 'dashboard' &&
                attachment.ref.artifactId === selected.artifactId,
            );
            const ref = {
              kind: 'doc' as const,
              artifactId: selected.artifactId,
            };
            void sources.controller.updateSource({
                attachment: attached
                  ? { kind: 'detach', purpose: 'dashboard', ref }
                  : {
                      kind: 'attach',
                      attachment: { purpose: 'dashboard', ref },
                    },
              }, source);
          },
          onDemand: () => setSourcesDemanded(true),
        },
        rename: () => {
          const rename = async (draft?: string): Promise<void> => {
            const captured = captureDestination();
            if (!captured) return;
            const name = (
              await Modal.prompt(t('projects.dashboard.renameTitle'), undefined, {
                defaultValue: draft ?? selected.name,
                placeholder: t('projects.dashboard.namePlaceholder'),
                confirmText: t('common.rename'),
              })
            )?.trim();
            if (!name || name === selected.name || !captured.isCurrent()) return;
            await dashboards.rename(selected, name, () => { void rename(name); });
          };
          return rename();
        },
        ...(previous
          ? {
              moveBefore: {
                name: previous.name,
                onPress: () => {
                  const move = async (): Promise<void> => {
                    const captured = captureDestination();
                    if (!captured) return;
                    if (!captured.isCurrent()) return;
                    await dashboards.reorder(selected, { anchorId: previous.artifactId, placement: 'before' }, () => { void move(); });
                  };
                  void move();
                },
              },
            }
          : {}),
        ...(next
          ? {
              moveAfter: {
                name: next.name,
                onPress: () => {
                  const move = async (): Promise<void> => {
                    const captured = captureDestination();
                    if (!captured) return;
                    if (!captured.isCurrent()) return;
                    await dashboards.reorder(selected, { anchorId: next.artifactId, placement: 'after' }, () => { void move(); });
                  };
                  void move();
                },
              },
            }
          : {}),
        delete: selected.isDefault
          ? { disabledReason: t('projects.dashboard.defaultProtected') }
          : {
              onPress: async () => {
                const captured = captureDestination();
                if (!captured) return;
                await deleteSelected();
              },
            },
      };
      async function deleteSelected(): Promise<void> {
                if (!selected) return;
                const captured = captureDestination();
                if (!captured) return;
                // The person confirms this dashboard by name, for the original request and for Retry.
                if (!await confirmDashboardDelete(selected.name) || !captured.isCurrent()) return;
                const outcome = await dashboards.remove(selected, () => { void deleteSelected(); }, true);
                if (!captured.isCurrent()) return;
                if (outcome.ok && outcome.approvalPending) return;
                if (!outcome.ok) {
                  // A refusal the Home answered changed nothing and was already said, with Retry; only a
                  // request that got no answer may have deleted it.
                  if (isWidgetAreaLayoutOutcomeUnknown(outcome.errorCode)) setUnconfirmedDelete({ name: selected.name, destination });
                  return;
                }
                setUnconfirmedDelete(null);
      }
    }, [
      captureDestination,
      destination,
      dashboards,
      list,
      props,
      scope,
      selected,
      sources.controller,
      sources.state.rows,
      shared,
    ]);

    return (
      <View style={styles.header}>
        <WidgetAreaLayoutBar
          // A phone has no top tab naming the page, so the dashboard's name does.
          // Elsewhere the Project's tab already names the page: a dashboard's name is one section of it, never a second page title.
          heading={phone ? 'page' : 'section'}
          layouts={options}
          labels={DASHBOARD_LABELS}
          selectedId={props.attachedDashboard?.artifactId ?? selected?.artifactId ?? unavailableId ?? 'default'}
          onSelect={select}
          onCreate={
            scope
              ? () => {
                  void create();
                }
              : null
          }
          actions={actions}
          readFailure={dashboards.readFailure}
          testID="project-dashboards"
        />
        {unconfirmedDelete?.destination === destination ? (
          <AttentionBanner
            testID="project-dashboards.deleteUnknown"
            placement="inline"
            title={t('projects.dashboard.deleteUnknown', {
              name: unconfirmedDelete.name,
            })}
            description={t('projects.dashboard.deleteUnknownBody')}
            action={{
              label: t('projects.dashboard.check'),
              onPress: () => {
                setUnconfirmedDelete(null);
                void dashboards.reload();
              },
            }}
          />
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create(() => ({
  header: { gap: 12, minWidth: 0 },
}));
