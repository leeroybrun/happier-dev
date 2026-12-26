import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';
import type { RoleSourceInventoryV1 } from './accountRoleActions.js';
import { BUILT_IN_ROLES_V1 } from './builtInRolesV1.js';
import { RoleArtifactV1Schema, RoleEngineV1Schema } from './roleArtifactV1.js';
import { RoleInstructionsV1Schema } from './roleInstructionsV1.js';
import { listRolesLeftOutV1, RoleLeftOutV1Schema, type RoleLeftOutV1 } from './roleLeftOutV1.js';
import type { AccountRoleOverridesReadV1 } from './roleOverrideRecordV1.js';
import { RoleInstructionsOverrideV1Schema } from './rolesV1.js';

const InstructionTextV1Schema = lazyZodSchema(() => RoleInstructionsV1Schema.check(z.refine(
  instructions => instructions.every(entry => entry.kind === 'inline'), 'Roles for another computer carry no library document')));
const EngineV1Schema = lazyZodSchema(() => z.strictObject(z.pick(RoleEngineV1Schema, {
  agentTargetKey: true, modelId: true, effort: true, providerConnectionId: true,
}).shape));
/** The fields that travel. A field added to Roles later doesn't, until it is named here. */
const TravellingRoleV1Schema = lazyZodSchema(() => z.strictObject({
  ...z.pick(RoleArtifactV1Schema, { name: true, runsAs: true, workspaceWrites: true, secondOpinion: true,
    canDelegateToOtherRoles: true, enabled: true }).shape,
  instructions: InstructionTextV1Schema, engine: z.optional(EngineV1Schema),
}));
const TravellingRoleChangeV1Schema = lazyZodSchema(() => z.strictObject({
  ...z.pick(RoleInstructionsOverrideV1Schema, { roleId: true, runsAs: true, workspaceWrites: true, secondOpinion: true,
    canDelegateToOtherRoles: true }).shape,
  instructionsOverride: z.optional(InstructionTextV1Schema), engine: z.optional(EngineV1Schema),
}));

const UnreadV1Schema = lazyZodSchema(() => z.strictObject({ status: z.literal('unavailable') }));
const roleIdSchema = () => z.string().check(z.minLength(1));
/**
 * The Roles a person's start takes to another person's computer, which can't open their Account. Each part either
 * holds what could be read of it or says that it could not be read; "not read" never means "none".
 */
export const RequesterRolesV1Schema = lazyZodSchema(() => z.strictObject({
  changes: z.discriminatedUnion('status', [UnreadV1Schema,
    z.strictObject({ status: z.literal('ready'), overrides: z.record(roleIdSchema(), TravellingRoleChangeV1Schema) })]),
  own: z.discriminatedUnion('status', [UnreadV1Schema,
    z.strictObject({ status: z.literal('ready'), entries: z.array(z.strictObject({ roleId: roleIdSchema(), role: TravellingRoleV1Schema })) })]),
  leftOut: z.array(RoleLeftOutV1Schema),
}));
export type RequesterRolesV1 = Readonly<z.infer<typeof RequesterRolesV1Schema>>;

type Fields = Readonly<Record<string, unknown>>;

function pickFields(schema: Readonly<{ shape: Fields }>, value: Fields): Fields {
  return Object.fromEntries(Object.keys(schema.shape).flatMap(key => value[key] === undefined ? [] : [[key, value[key]]]));
}

function copyFields(schema: Readonly<{ shape: Fields }>, value: Fields & Readonly<{ engine?: Fields | undefined }>): Fields {
  return { ...pickFields(schema, value), ...(value.engine ? { engine: pickFields(EngineV1Schema, value.engine) } : {}) };
}

function readLeftOutReason(roleId: string, instructions: z.infer<typeof RoleInstructionsV1Schema> | undefined,
  engine: z.infer<typeof RoleEngineV1Schema> | undefined, workflowRoleIds: ReadonlySet<string> | undefined): RoleLeftOutV1['reason'] | undefined {
  if (roleId.startsWith('plugin:')) return 'plugin';
  if (instructions?.some(entry => entry.kind !== 'inline')) return 'library_document';
  // Only a named Workflow Role can use the Provider grant that travels with the Workflow.
  return engine?.providerConnectionId && !workflowRoleIds?.has(roleId) ? 'provider_connection' : undefined;
}

/**
 * `roleIds` limits a Workflow to the person's own Roles it names; a Session's Agent may pick any. Changes to built-in
 * Roles always go along: a built-in Workflow names such Roles only on the other computer. One id is the Role of a Session
 * that starts without its person's sign-in: that Role alone, with its change.
 */
export function projectRequesterRolesV1(input: Readonly<{
  overrides?: AccountRoleOverridesReadV1;
  inventory?: RoleSourceInventoryV1;
  roleIds?: ReadonlySet<string> | string;
}>): RequesterRolesV1 {
  const { roleIds } = input;
  const workflowRoleIds = typeof roleIds === 'string' ? undefined : roleIds;
  const wanted = (roleId: string) => typeof roleIds === 'string' ? roleId === roleIds
    : !roleIds || roleIds.has(roleId) || Object.hasOwn(BUILT_IN_ROLES_V1, roleId);
  // One Role that can't be read doesn't hold back the others.
  const own = input.inventory
    ? input.inventory.entries.filter(entry => wanted(entry.roleId) && !Object.hasOwn(BUILT_IN_ROLES_V1, entry.roleId)) : undefined;
  const names = new Map<string, string>([...Object.entries(BUILT_IN_ROLES_V1), ...(own ?? []).map(entry => [entry.roleId, entry.role] as const)]
    .map(([roleId, role]) => [roleId, role.name]));
  const leftOut = new Map<string, RoleLeftOutV1>();
  const travels = (roleId: string, instructions: Parameters<typeof readLeftOutReason>[1], engine: Parameters<typeof readLeftOutReason>[2]) => {
    const reason = readLeftOutReason(roleId, instructions, engine, workflowRoleIds);
    if (reason && !leftOut.has(roleId)) leftOut.set(roleId, { roleId, name: names.get(roleId) ?? roleId, reason });
    return !reason;
  };
  for (const entry of listRolesLeftOutV1(input.inventory)) if (wanted(entry.roleId)) leftOut.set(entry.roleId, entry);
  const overrides = input.overrides?.status === 'ready' ? Object.entries(input.overrides.overrides).filter(([roleId, change]) =>
    wanted(roleId) && travels(roleId, change.instructionsOverride, change.engine)) : undefined;
  const entries = own?.filter(({ roleId, role }) => travels(roleId, role.instructions, role.engine));
  return RequesterRolesV1Schema.parse({
    changes: overrides ? { status: 'ready', overrides: Object.fromEntries(overrides.map(([roleId, change]) =>
      [roleId, copyFields(TravellingRoleChangeV1Schema, change)])) } : { status: 'unavailable' },
    own: entries ? { status: 'ready', entries: entries.map(({ roleId, role }) => ({ roleId, role: copyFields(TravellingRoleV1Schema, role) })) }
      : { status: 'unavailable' },
    leftOut: [...leftOut.values()],
  });
}

/** Every Role these say something about: what the person has, or why it stayed behind. */
export function listRequesterRoleIdsV1({ changes, own, leftOut }: RequesterRolesV1): readonly string[] {
  return [...new Set([...(changes.status === 'ready' ? Object.keys(changes.overrides) : []),
    ...(own.status === 'ready' ? own.entries : []).map(entry => entry.roleId), ...leftOut.map(entry => entry.roleId)])];
}

export function readRequesterRoleOverridesV1(roles: RequesterRolesV1 | undefined): AccountRoleOverridesReadV1 {
  return roles?.changes.status === 'ready' ? { status: 'ready', overrides: roles.changes.overrides }
    : { status: 'unavailable', reason: 'source-unavailable' };
}

export function readRequesterRoleSourcesV1(roles: RequesterRolesV1 | undefined): RoleSourceInventoryV1 {
  return { status: roles?.own.status === 'ready' ? 'ready' : 'partial', diagnostics: [], leftOut: roles?.leftOut ?? [],
    entries: roles?.own.status === 'ready'
      ? roles.own.entries.map(entry => ({ ...entry, shared: false, viewOnly: false, migratedFromV0_2: false })) : [] };
}

/** The Role layers a held Workflow or its save-time check may resolve. */
export function readRequesterWorkflowRoleSelectionV1(roles: RequesterRolesV1 | undefined) {
  const overrides = readRequesterRoleOverridesV1(roles);
  if (overrides.status !== 'ready') return undefined;
  return { roleSourceInventory: readRequesterRoleSourcesV1(roles), settingsOverrides: overrides.overrides };
}
