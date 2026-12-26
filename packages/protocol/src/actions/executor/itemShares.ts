import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';
import type { ActionId } from '../actionIds.js';
import type { ActionExecuteFailure } from '../actionExecutionResult.js';
import { SharedSavedSecretCreateInputV1Schema, SharedSavedSecretGrantsSetInputV1Schema, SharedSavedSecretPromoteInputV1Schema,
  type SharedSavedSecretCreateInputV1 } from '../../account/settings/savedSecretResourceActionsV1.js';
import { PROJECT_SOURCE_CREATE_ACTION_ID_V1, PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from '../specs/projectSourcesActionIdsV1.js';
import { ProjectSourceOwnerV1Schema, ProjectSourcesCreateInputV1Schema, ProjectSourcesReadOutputV1Schema, ProjectSourcesUpdateInputV1Schema,
  type ProjectSourcePublicationPatchV1 } from '../../projects/sources/projectSourceV1.js';
import { projectSourceOwnerShareIdV1, projectSourceShareIdV1 } from '../../artifacts/artifactProjectSourceV1.js';
import { newProjectSourceIdV1, type ProjectSourceOwnerV1 } from '../../projects/sources/projectSourceIdentityV1.js';
import { InternalTaskShareInputSchema, InternalTaskUnshareInputSchema, type InternalTaskScope } from '../internalTaskActions.js';
import { DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1 } from '../../deployments/deploymentActionIdsV1.js';
import { chooseEnvironmentDeployersV1, DeploymentEnvironmentPeopleModeV1Schema, DeploymentEnvironmentPrincipalsV1Schema,
  environmentDeployersShareIdV1 } from '../../deployments/deploymentEnvironmentDeployerV1.js';
import { DISCUSSION_ACTION_INPUT_SCHEMAS_V1 } from '../../discussions/actions.js';
import { recordDiscussionParticipantsV1 } from '../../discussions/sealedIdentityV1.js';
import { buildTaskAddressKeyV1 } from '../../todos/taskResourceV1.js';
import { EMPTY_ITEM_SHARE_AUDIENCE_V1, isEmptyItemShareAudienceV1, itemShareAudienceOfV1, narrowItemShareAudienceV1, setItemShareAudiencesV1, type ItemShareAudienceV1, type ItemShareChangeV1, type ItemShareKindV1,
  type ItemSharesV1 } from '../../teams/itemShareRecordV1.js';
import { pressItemShareV1, shareItemEditV1, unshareItemEditV1, type ItemShareEditV1, type ItemShareRecordHost } from '../../teams/itemSharePressV1.js';
import { ArtifactSharedFolderV1Schema, readGainedAccessV1 } from '../../artifacts/artifactSharedFolderV1.js';
import { readArtifactSharesOfActionV1 } from './artifactShares.js';
import { readRecord } from '../../inputs/inputRecords.js';
import { readActionFailureEnvelope } from './actionFailureEnvelope.js';

export { itemShareRecordUnavailableV1, type ItemShareRecordHost } from '../../teams/itemSharePressV1.js';

type ItemShares = ItemShareEditV1 & Readonly<{
  itemKind: ItemShareKindV1;
  /** How this Action's result says that nothing was shared. Omitted for the usual failure envelope. */
  readFailure?: (result: unknown) => ActionExecuteFailure | null;
}>;

/** A Task Action answers with a status. An uncertain one may have reached the Home. */
function readTaskFailure(result: unknown): ActionExecuteFailure | null {
  const { status, reason } = readRecord(result);
  if (status !== 'refused' && status !== 'failed' && status !== 'unavailable' && status !== 'uncertain') return null;
  const errorCode = status === 'uncertain' ? 'outcome_unknown' : typeof reason === 'string' ? reason : status;
  return { ok: false, errorCode, error: errorCode };
}

function readTaskSharesOfAction(actionId: ActionId, input: unknown): ItemShareEditV1 | null {
  const recordId = ({ scope, ownerAccountId = scope.accountId, taskId }: Readonly<{ scope: InternalTaskScope; ownerAccountId?: string; taskId: string }>) => buildTaskAddressKeyV1({ ownerAccountId, taskId });
  if (actionId === 'tasks.internal.share') {
    const share = InternalTaskShareInputSchema.parse(input);
    return shareItemEditV1(recordId(share), share.principal);
  }
  if (actionId === 'tasks.internal.unshare') {
    const share = InternalTaskUnshareInputSchema.parse(input);
    return unshareItemEditV1(recordId(share), share.principal);
  }
  // Sending the keys again chooses nobody, so the record is only read.
  return actionId === 'tasks.internal.prepare' ? { narrow: document => document, widen: document => document, adds: true, preview: true } : null;
}

/** Whom a press on a Discussion names. Sessions and models hold no key of their own, so inviting one records nothing. */
function readDiscussionSharesOfAction(actionId: ActionId, input: unknown): ItemShareEditV1 | null {
  switch (actionId) {
    case 'discussion.create': {
      const { participants } = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      if (!participants?.some(participant => participant.kind === 'account')) return null;
      return { narrow: document => document, adds: true,
        widen: (document, _gained, createdId) => createdId ? recordDiscussionParticipantsV1(document, createdId, participants) : document };
    }
    case 'discussion.invite': {
      const { discussionId, participant } = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      return participant.kind === 'account' ? shareItemEditV1(discussionId, participant) : null;
    }
    case 'discussion.participant.remove': {
      const { discussionId, participant } = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      return participant.kind === 'account' ? unshareItemEditV1(discussionId, participant) : null;
    }
    case 'discussion.access.grants.set': {
      const { discussionId, principal } = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      return shareItemEditV1(discussionId, principal);
    }
    case 'discussion.access.grants.remove': {
      const { discussionId, principal } = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      return unshareItemEditV1(discussionId, principal);
    }
    default: return null;
  }
}

const recordedAudience = (document: ItemSharesV1, id: string) => document.items.find(item => item.id === id)?.audience ?? EMPTY_ITEM_SHARE_AUDIENCE_V1;
/** Replaces the whole audience of each item: whoever is missing leaves before the Home is asked. */
const replaceAudiences = (changes: readonly ItemShareChangeV1[]): ItemShareEditV1 => ({
  adds: changes.some(change => !isEmptyItemShareAudienceV1(change.audience)),
  narrow: document => setItemShareAudiencesV1(document, changes.map(({ id, audience }) =>
    ({ id, audience: narrowItemShareAudienceV1(recordedAudience(document, id), audience) }))),
  widen: document => setItemShareAudiencesV1(document, changes),
});

const projectSourceChanges = (projectSourceId: string, { owner, audience }: ProjectSourcePublicationPatchV1): ItemShareChangeV1[] => [
  ...audience ? [{ id: projectSourceShareIdV1(projectSourceId), audience: itemShareAudienceOfV1(audience.map(grant => grant.principal)) }] : [],
  // A Project never goes back to a person, so naming the person here changes nothing.
  ...owner?.kind === 'team' ? [{ id: projectSourceOwnerShareIdV1(projectSourceId), audience: itemShareAudienceOfV1([owner]) }] : [],
];
const recordsProject = (document: ItemSharesV1, projectSourceId: string) => document.items.some(({ id }) =>
  id === projectSourceShareIdV1(projectSourceId) || id === projectSourceOwnerShareIdV1(projectSourceId));
/** Whom a press on a Project names. Everything that belongs to the Project follows this one choice. */
function readProjectSourceSharesOfAction(actionId: ActionId, input: unknown): ItemShareEditV1 | null {
  if (actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1) {
    const { sourceId, patch } = ProjectSourcesUpdateInputV1Schema.parse(input);
    const changes = projectSourceChanges(sourceId, patch);
    return changes.length ? replaceAudiences(changes) : null;
  }
  if (actionId !== PROJECT_SOURCE_CREATE_ACTION_ID_V1) return null;
  const created = ProjectSourcesCreateInputV1Schema.parse(input);
  const { audience } = created;
  // The Home picks the id, so it doesn't prove which Project belongs to a Team from now on: the content's own name does.
  return audience?.length ? { narrow: document => document, adds: true,
    // If the Home answers with a Project the person already has, that one's entries stay.
    widen: (document, _gained, createdId) => createdId && !recordsProject(document, createdId)
      ? setItemShareAudiencesV1(document, projectSourceChanges(createdId, { audience })) : document } : null;
}

const SavedProjectSourceSchema = lazyZodSchema(() => z.object({ ok: z.literal(true), source: z.object({ id: z.string(), owner: z.optional(ProjectSourceOwnerV1Schema) }) }));
const NewProjectSchema = lazyZodSchema(() => z.object({ owner: ProjectSourceOwnerV1Schema }));
/** The Project that this press created or saved, and whose it is; without an owner it is the person's own. A new one is whose
 * the person said. For an earlier one the Home's word counts, and only when it names an Account. */
function readSavedProject(actionId: ActionId, input: unknown, result: unknown): Readonly<{ id: string; owner?: ProjectSourceOwnerV1 }> | null {
  if (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
    const { mode, preparedEnvironmentId, newProject } = readRecord(input);
    const project = NewProjectSchema.safeParse(newProject).data;
    return project && mode !== 'preview' && typeof preparedEnvironmentId === 'string' && readCreatedId(result) === preparedEnvironmentId
      ? { id: newProjectSourceIdV1(preparedEnvironmentId), owner: project.owner } : null;
  }
  if (actionId !== PROJECT_SOURCE_CREATE_ACTION_ID_V1 && actionId !== PROJECT_SOURCE_UPDATE_ACTION_ID_V1) return null;
  const source = SavedProjectSourceSchema.safeParse(result).data?.source;
  if (!source) return null;
  if (actionId === PROJECT_SOURCE_CREATE_ACTION_ID_V1) {
    const { owner } = ProjectSourcesCreateInputV1Schema.parse(input);
    return owner?.kind === 'team' ? null : { id: source.id, owner };
  }
  return source.owner?.kind === 'account' && source.id === ProjectSourcesUpdateInputV1Schema.parse(input).sourceId ? source : null;
}

/** Notes whose Project it is, once. Without the note the Home's word counts until the next save, so it never stops the press. */
async function recordProjectOwner(project: Readonly<{ id: string; owner?: ProjectSourceOwnerV1 }>, openRecord: () => Promise<ItemShareRecordHost>): Promise<void> {
  try {
    const host = await openRecord();
    if (host.mode !== 'e2ee' || !host.accountId) return;
    const owner = project.owner ?? { kind: 'account' as const, accountId: host.accountId };
    if (owner.kind === 'account' && owner.accountId !== host.accountId) return;
    const id = projectSourceOwnerShareIdV1(project.id);
    await host.store.edit(document => document.items.some(item => item.id === id) ? document
      : setItemShareAudiencesV1(document, [{ id, audience: itemShareAudienceOfV1([owner]) }]));
  } catch { /* The next save writes it. */ }
}


const DeployersChoiceSchema = lazyZodSchema(() => z.object({
  deployerMode: z.optional(DeploymentEnvironmentPeopleModeV1Schema), deployerPrincipals: z.optional(DeploymentEnvironmentPrincipalsV1Schema) }));
/** Whom a press lets deploy an Environment on its owner's computer without the owner there. */
function readEnvironmentDeployersOfAction(actionId: ActionId, input: unknown): ItemShareEditV1 | null {
  if (actionId !== DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 && actionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) return null;
  const { mode, patch, environmentId, preparedEnvironmentId, ...fields } = readRecord(input);
  const created = actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1;
  const choice = DeployersChoiceSchema.parse(created ? fields : readRecord(patch));
  if (mode === 'preview' || !choice.deployerMode && !choice.deployerPrincipals) return null;
  const edit = (document: ItemSharesV1, id: string, narrow: boolean) => {
    const recordId = environmentDeployersShareIdV1(id);
    const before = recordedAudience(document, recordId);
    const next = chooseEnvironmentDeployersV1(before, choice);
    return setItemShareAudiencesV1(document, [{ id: recordId, audience: narrow ? narrowItemShareAudienceV1(before, next) : next }]);
  };
  // Only the id this device prepared: the Home could answer with an Environment that already has its own entry.
  if (created) return choice.deployerMode === 'managers' || typeof preparedEnvironmentId !== 'string' ? null : { adds: true, narrow: document => document,
    widen: (document, _gained, createdId) => createdId === preparedEnvironmentId ? edit(document, preparedEnvironmentId, false) : document };
  if (typeof environmentId !== 'string') return null;
  return { adds: choice.deployerMode !== 'managers', narrow: document => edit(document, environmentId, true), widen: document => edit(document, environmentId, false) };
}

/** A request that waits for approval changed nothing yet. The computer that runs it after the approval records it. */
function readDeploymentFailure(result: unknown): ActionExecuteFailure | null {
  const { ok, error, kind } = readRecord(result);
  if (kind !== undefined) return { ok: false, errorCode: 'approval_required', error: 'approval_required' };
  return readActionFailureEnvelope(result) ?? (ok === false && typeof error === 'string' ? { ok: false, errorCode: error, error } : null);
}

function readProjectSourceFailure(result: unknown): ActionExecuteFailure | null {
  const refused = ProjectSourcesReadOutputV1Schema.safeParse(result).data;
  return readActionFailureEnvelope(result) ?? (refused?.ok === false ? { ok: false, errorCode: refused.error, error: refused.error } : null);
}

const grantsOf = (input: Readonly<{ accountGrants?: string[]; teamGrants?: string[]; groupGrants?: string[] }>): ItemShareAudienceV1 =>
  ({ accountIds: input.accountGrants ?? [], teamIds: input.teamGrants ?? [], groupIds: input.groupGrants ?? [] });
const created = (resources: readonly SharedSavedSecretCreateInputV1[]) => resources.flatMap(resource => {
  const audience = grantsOf(resource);
  return isEmptyItemShareAudienceV1(audience) ? [] : [{ id: resource.resourceId, audience }];
});

/** Whom this Action's own input shares an item with. Null when it shares nothing. */
function readItemSharesOfAction(actionId: ActionId, input: unknown): ItemShares | null {
  const artifact = readArtifactSharesOfActionV1(actionId, input);
  if (artifact) return { itemKind: 'artifact', ...artifact };
  const task = readTaskSharesOfAction(actionId, input);
  if (task) return { itemKind: 'task', readFailure: readTaskFailure, ...task };
  const discussion = readDiscussionSharesOfAction(actionId, input);
  if (discussion) return { itemKind: 'discussion', ...discussion };
  const project = readProjectSourceSharesOfAction(actionId, input);
  if (project) return { itemKind: 'artifact', readFailure: readProjectSourceFailure, ...project };
  const deployers = readEnvironmentDeployersOfAction(actionId, input);
  if (deployers) return { itemKind: 'artifact', readFailure: readDeploymentFailure, ...deployers };
  let changes: readonly ItemShareChangeV1[] = [];
  if (actionId === 'secrets.shared.create') changes = created([SharedSavedSecretCreateInputV1Schema.parse(input)]);
  else if (actionId === 'secrets.shared.promote') {
    const promoted = SharedSavedSecretPromoteInputV1Schema.parse(input);
    changes = created([promoted, ...(promoted.additionalSavedSecretResources ?? [])]);
  } else if (actionId === 'secrets.shared.grants.set') {
    const grants = SharedSavedSecretGrantsSetInputV1Schema.parse(input);
    // A scope-only write names nobody and keeps the audience.
    if (!grants.automationScope) changes = [{ id: grants.resourceId, audience: grantsOf(grants) }];
  }
  return changes.length ? { itemKind: 'saved_secret', ...replaceAudiences(changes) } : null;
}

const CreatedDiscussionSchema = lazyZodSchema(() => z.object({ discussion: z.object({ id: z.string() }) }));
const CreatedProjectSourceSchema = lazyZodSchema(() => z.object({ ok: z.literal(true), source: z.object({ id: z.string() }) }));
const CreatedEnvironmentSchema = lazyZodSchema(() => z.object({ ok: z.literal(true), environmentId: z.string() }));
/** The new folder, Discussion, Project or Environment that this press made. */
const readCreatedId = (result: unknown): string | undefined =>
  ArtifactSharedFolderV1Schema.safeParse(result).data?.id ?? CreatedDiscussionSchema.safeParse(result).data?.discussion.id
    ?? CreatedProjectSourceSchema.safeParse(result).data?.source.id ?? CreatedEnvironmentSchema.safeParse(result).data?.environmentId;

/** An Action that shares an item keeps the sharer's own record through the press owner. Every other Action only runs. */
export async function executeItemShareActionV1<Result>(input: Readonly<{
  actionId: ActionId;
  input: unknown;
  openRecord(itemKind: ItemShareKindV1): Promise<ItemShareRecordHost>;
  callHome(shares?: ItemSharesV1): Promise<Result>;
}>): Promise<Result | ActionExecuteFailure> {
  const shares = readItemSharesOfAction(input.actionId, input.input);
  let shareRecord: ItemShareRecordHost | undefined;
  const result = shares ? await pressItemShareV1(shares, {
    openRecord: async itemKind => {
      shareRecord = await input.openRecord(itemKind);
      return shareRecord;
    },
    callHome: input.callHome,
    readFailure: shares.readFailure ?? readActionFailureEnvelope,
    readAdded: added => ({ gained: readGainedAccessV1(added), createdId: readCreatedId(added) }) }) : await input.callHome();
  const project = readSavedProject(input.actionId, input.input, result);
  if (project) await recordProjectOwner(project, async () =>
    (shares?.itemKind === 'artifact' ? shareRecord : undefined) ?? input.openRecord('artifact'));
  return result;
}
