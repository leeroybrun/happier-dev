import type { CrewRecipientChoicesV1 } from '../../account/settings/accountSettings.js';
import type { ActionExecuteFailure } from '../../actions/actionExecutionResult.js';
import type { ArtifactRevisionV1 } from '../../artifacts/artifactRevisionV1.js';
import type { AiLaunchProfile } from '../../profiles/read.js';
import { getProfileDefaultBackendTarget } from '../../profiles/profileCompatibility.js';
import { isLaunchProfileV2 } from '../../profiles/read.js';
import type { LaunchProfileV2 } from '../../profiles/v2/schema.js';
import { BUILT_IN_ROLES_V1 } from '../../prompts/roles/builtInRolesV1.js';
import type { RoleEngineV1 } from '../../prompts/roles/roleArtifactV1.js';
import { createRoleLeftOutFailureV1, type RoleLeftOutV1 } from '../../prompts/roles/roleLeftOutV1.js';
import type { ResolvedRoleV1, ResolvedRolesSnapshotV1 } from '../../prompts/roles/rolesV1.js';
import {
  inheritSessionCrewV1, readSessionCrewRowTitleV1, resolveSessionCrewRowStartKindV1, selectSessionCrewRowsV1,
  type SessionCrewRosterV1, type SessionCrewSourceV1, type SessionRolesV1, type StartedCrewRowV1,
} from '../../prompts/roles/sessionRolesSnapshot.js';
import { mergeSessionCapabilitySelectionsV1, setSessionCapabilitySelectionItemV1,
  type SessionCapabilitySelectionV1 } from '../../reach/sessionCapabilitySelectionV1.js';
import type { SessionStartRowV1 } from '../creation/resolveSessionStartV1.js';
import type { ManagedDefaultDecision } from '../../teams/managedDefaults.js';
import type { CrewArtifactV1, CrewRowPresetUnavailableV1Schema, CrewRowV1 } from './crewArtifactV1.js';
import type { z } from '../../zodRuntimePolicy.js';

type OpenedCrewV1 = Readonly<{ ok: true; crew: CrewArtifactV1; revision: ArtifactRevisionV1 }>;
type OpenedPresetV1 = Readonly<{ ok: true; preset: AiLaunchProfile }>;
type CrewStartDocumentsV1 = Readonly<{
  ok: true;
  role?: ResolvedRoleV1;
  row?: SessionStartRowV1;
  rowPreset?: LaunchProfileV2;
  crew?: SessionCrewRosterV1;
  startedCrewRow?: StartedCrewRowV1;
  /** Neither the row's Setup nor its Role names an Agent: it runs like the Session it starts in, on its model and accounts. */
  takesSessionAgent?: true;
}>;

export type DefaultSubagentsListV1 = Readonly<{
  crewId: string;
  source: Exclude<SessionCrewSourceV1, { kind: 'crew' | 'session_edit' }>;
}>;

/** Project the target-independent managed winner and the requester's Account fallback. */
export function projectDefaultSubagentsListV1(
  managed: ManagedDefaultDecision<string>,
  readAccountCrewId: () => string | null | undefined,
  names: Readonly<{ project?: string; team?: string }>,
): DefaultSubagentsListV1 | undefined {
  if (managed.value !== undefined) {
    const { source } = managed;
    if (source === 'personal-project' || source === 'project') {
      return { crewId: managed.value, source: { kind: source === 'personal-project' ? 'project_personal' : 'project',
        ...(names.project ? { name: names.project } : {}) } };
    }
    if (source === 'member' || source === 'group' || source === 'team' || source === 'home') {
      return { crewId: managed.value, source: { kind: source, ...(source === 'team' && names.team ? { name: names.team } : {}) } };
    }
  }
  const accountCrewId = readAccountCrewId();
  return accountCrewId ? { crewId: accountCrewId, source: { kind: 'account' } } : undefined;
}

/** A row uses the Preset's Setup without selecting a different Role or Crew. */
export function isCrewRowPresetEligibleV1(preset: AiLaunchProfile, roleId: string | undefined): preset is LaunchProfileV2 {
  if (!isLaunchProfileV2(preset) || preset.enabled === false) return false;
  return preset.startsAs === undefined || (preset.startsAs.kind === 'role' && preset.startsAs.roleId === roleId);
}

/** Opens requester-scoped inputs for the existing Session/Run start decision. */
export async function openCrewStartDocumentsV1(
  input: Readonly<{
    kind: CrewRowV1['as'];
    crewId?: string;
    crewRowId?: string;
    roleId?: string;
    parent?: Pick<SessionRolesV1, 'crew'> & { sessionId: string };
    /** A Full encrypted guest's own Session can open only the rows and facts it holds locally. */
    retainedSessionOnly?: true;
    defaultList?: DefaultSubagentsListV1;
    inheritDefaultList?: boolean;
  }>,
  ports: Readonly<{
    roles: ResolvedRolesSnapshotV1;
    rolesLeftOut?: readonly RoleLeftOutV1[];
    /** The Session's own engine, which its Roles snapshot gives to a Role that names no Agent. */
    isSessionEngine?: (engine: RoleEngineV1) => boolean;
    openRole?: (roleId: string) => Promise<Readonly<{ ok: true; role: ResolvedRoleV1 }> | ActionExecuteFailure>;
    openCrew: (crewId: string) => Promise<OpenedCrewV1 | ActionExecuteFailure>;
    readRecipientChoices?: (crewId: string) => Promise<CrewRecipientChoicesV1 | undefined>;
    openPreset: (presetId: string) => Promise<OpenedPresetV1 | ActionExecuteFailure>;
  }>,
): Promise<CrewStartDocumentsV1 | ActionExecuteFailure> {
  const refuse = (errorCode: string, details?: unknown): ActionExecuteFailure => ({
    ok: false, errorCode, error: errorCode, effectAttempted: false, ...(details === undefined ? {} : { details }),
  });
  const { crewId: directCrewId, crewRowId, roleId, parent } = input;
  if (directCrewId && (crewRowId || input.kind !== 'session')) return refuse('invalid_parameters');

  const visible = !directCrewId && (crewRowId || roleId) ? selectSessionCrewRowsV1(parent) : [];
  const matches = crewRowId ? visible.filter(row => row.rowId === crewRowId)
    : roleId ? visible.filter(row => row.roleId === roleId) : [];
  if (matches.length > 1) return refuse('crew_row_ambiguous', { rowIds: matches.map(row => row.rowId) });
  const assignment = matches[0];
  if (crewRowId && !assignment) return refuse('crew_row_unavailable', { crewRowId });
  if (assignment && resolveSessionCrewRowStartKindV1(assignment, crewRowId ? input.retainedSessionOnly : undefined) !== input.kind) {
    return refuse('crew_row_wrong_run_kind', { crewRowId: assignment.rowId });
  }
  const presetUnavailable = ({ presetId, presetName }: Extract<NonNullable<CrewRowV1['setup']>, { kind: 'preset' }>) =>
    refuse('target_unavailable', {
      code: 'target_unavailable', reason: 'profile_unavailable', presetId, presetName,
    } satisfies z.infer<typeof CrewRowPresetUnavailableV1Schema>);
  if (input.retainedSessionOnly && assignment?.setup?.kind === 'preset') return presetUnavailable(assignment.setup);
  if (input.retainedSessionOnly && assignment?.setup?.kind === 'crew') {
    return refuse('crew_content_unavailable', { crewId: assignment.setup.crewId });
  }
  const openRole = async (target: string | undefined) => {
    if (!target) return { ok: true as const, role: undefined };
    const opened = ports.openRole && !input.retainedSessionOnly
      ? await ports.openRole(target) : { ok: true as const, role: ports.roles[target] };
    if (!opened.ok) return { ...opened, effectAttempted: false };
    if (!opened.role?.enabled) {
      const leftOut = ports.rolesLeftOut?.find(entry => entry.roleId === target);
      return leftOut ? createRoleLeftOutFailureV1(leftOut) : refuse('role_target_unavailable', { roleId: target });
    }
    return opened;
  };

  let crew = parent ? inheritSessionCrewV1(parent, { fromSessionId: parent.sessionId,
    rowId: assignment?.rowId, inheritDefaultList: input.inheritDefaultList }) : undefined;
  const launchCrewId = directCrewId ?? (assignment?.setup?.kind === 'crew' ? assignment.setup.crewId : undefined);
  const defaultList = crew ? undefined : input.defaultList;
  const crewId = launchCrewId ?? defaultList?.crewId;
  // Read together and settle in admission order so a missing assignment remains its own refusal.
  const [assignmentRole, crewRead] = await Promise.allSettled([
    openRole(assignment?.roleId),
    crewId ? ports.openCrew(crewId) : undefined,
  ]);
  if (assignmentRole.status === 'rejected') throw assignmentRole.reason;
  if (!assignmentRole.value.ok) return assignmentRole.value;
  if (crewRead.status === 'rejected') throw crewRead.reason;
  const opened = crewRead.value;
  if (opened && !opened.ok) return { ...opened, effectAttempted: false };

  const lead = launchCrewId && opened ? opened.crew.lead : undefined;
  if (launchCrewId && !lead) return refuse('crew_lead_unavailable', { crewId: launchCrewId });
  const launchRow = lead ?? assignment;
  const setup = launchRow?.setup;
  const needs = launchCrewId ? opened?.crew.needs?.mcpServers : undefined;
  const [leadRole, recipientChoices, presetRead] = await Promise.allSettled([
    lead ? openRole(lead.roleId) : assignmentRole.value,
    launchCrewId && needs?.length ? ports.readRecipientChoices?.(launchCrewId) : undefined,
    setup?.kind === 'preset' ? ports.openPreset(setup.presetId) : undefined,
  ]);
  if (leadRole.status === 'rejected') throw leadRole.reason;
  if (!leadRole.value.ok) {
    // The crew's own lead lost its Role: naming the crew says where to repair it.
    const { details } = leadRole.value;
    return lead && leadRole.value.errorCode === 'role_target_unavailable'
      ? { ...leadRole.value, details: { ...(details && typeof details === 'object' ? details : {}), roleId: lead.roleId, crewId: launchCrewId } }
      : leadRole.value;
  }
  const openedRole = leadRole.value.role;
  // The row says how its member runs (checked above); the Role only suggested it. A Role made for a Session names no kind
  // of Run, so it does delegated work and keeps every limit of its own.
  const launchRole: ResolvedRoleV1 | undefined = input.kind === 'subagent' && openedRole?.runsAs.kind === 'session'
    ? { ...openedRole, runsAs: { kind: 'background_run', intent: 'delegate' } } : openedRole;
  if (recipientChoices.status === 'rejected') throw recipientChoices.reason;
  if (presetRead.status === 'rejected') throw presetRead.reason;
  const preset = presetRead.value;
  if (preset && !preset.ok) {
    const { details } = preset;
    if (setup?.kind === 'preset' && preset.errorCode === 'target_unavailable'
      && details && typeof details === 'object' && 'reason' in details && details.reason === 'profile_unavailable') {
      return { ...presetUnavailable(setup), ...(preset.failureCause ? { failureCause: preset.failureCause } : {}) };
    }
    return { ...preset, effectAttempted: false };
  }

  let row: SessionStartRowV1 | undefined;
  let rowPreset: LaunchProfileV2 | undefined;
  if (setup?.kind === 'custom') row = setup.setup;
  if (setup?.kind === 'preset' && preset) {
    if (!isCrewRowPresetEligibleV1(preset.preset, launchRow?.roleId)) {
      return presetUnavailable(setup);
    }
    row = preset.preset;
    rowPreset = preset.preset;
  }

  if (crewId && opened) {
    const { members, name } = opened.crew;
    // The lead and the Agents panel name a member by its Role. A Role this start hasn't opened yet is read once for
    // its name; one that can't be opened refuses when that member starts, not here.
    const names = new Map<string, string>(Object.values(ports.roles).map(role => [role.roleId, role.name]));
    if (launchRole) names.set(launchRole.roleId, launchRole.name);
    for (const [roleId, role] of Object.entries(BUILT_IN_ROLES_V1)) if (!names.has(roleId)) names.set(roleId, role.name);
    const unnamed = new Set(members.flatMap(row => row.label === undefined && row.roleId && !names.has(row.roleId) ? [row.roleId] : []));
    for (const read of await Promise.allSettled([...unnamed].map(openRole))) {
      if (read.status === 'fulfilled' && read.value.ok && read.value.role) names.set(read.value.role.roleId, read.value.role.name);
    }
    crew = {
      source: !launchCrewId && defaultList ? defaultList.source
        : { kind: 'crew', crewId, crewName: name, revision: opened.revision },
      rows: members.map(row => {
        const title = row.roleId && names.get(row.roleId);
        return title ? { ...row, title } : row;
      }),
    };
  }
  let recipientCapabilities: SessionCapabilitySelectionV1 | undefined;
  if (needs?.length && recipientChoices.value) {
    const needKeys = new Set(needs.map(need => need.key));
    for (const { key, serverId } of recipientChoices.value.mcpServers) {
      if (needKeys.has(key)) {
        recipientCapabilities = setSessionCapabilitySelectionItemV1(recipientCapabilities ?? {}, 'mcp_server', serverId, 'on');
      }
    }
  }
  if (recipientCapabilities) {
    row = { ...row, capabilitySelection: mergeSessionCapabilitySelectionsV1(row?.capabilitySelection, recipientCapabilities) };
  }
  const startedFrom = assignment ?? launchRow;
  const startedCrewRow = startedFrom ? {
    rowId: startedFrom.rowId,
    title: readSessionCrewRowTitleV1(assignment ?? { ...startedFrom, title: launchRole?.name }),
    job: startedFrom.job,
    ...(startedFrom.instructions === undefined ? {} : { instructions: startedFrom.instructions }),
  } : undefined;
  const takesSessionAgent = assignment && (!launchRole?.engine || ports.isSessionEngine?.(launchRole.engine)) && !(row && getProfileDefaultBackendTarget(row));
  return { ok: true, role: launchRole, row, rowPreset, crew, startedCrewRow, ...(takesSessionAgent ? { takesSessionAgent } : {}) };
}
