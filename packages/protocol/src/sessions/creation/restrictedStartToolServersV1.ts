import { z } from '../../zodRuntimePolicy.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { parseSavedSecretRefV1 } from '../../account/settings/savedSecretReferenceV1.js';
import { McpRemoteUrlV1Schema } from '../../mcp/remoteUrlV1.js';
import { McpServerCatalogEntryV1Schema, type McpServerCatalogEntryV1, type McpServersSettingsV1 } from '../../mcp/servers/settingsV1.js';
import { isPlainTextSecretV1 } from './restrictedStartAgentV1.js';
import type { SavedSecretReferenceV1 } from '../../profiles/secretReferenceOverlayV1.js';
import { resolveSessionCapabilitiesV1 } from '../../reach/resolveSessionCapabilitiesV1.js';
import type { SessionCapabilitySelectionV1 } from '../../reach/sessionCapabilitySelectionV1.js';
import { listValueRefSecretIdsV1, resolveValueRefPlaintextV1, type ValueRefV1 } from '../../valueRefs/valueRefV1.js';

/** `${NAME}`, also after a word such as Bearer, says where a value comes from. */
const NAMED_VALUE_PATTERN = /^(?:[A-Za-z]+ )?\$\{[A-Za-z_][A-Za-z0-9_]*\}$/u;
const SAVED_SECRET_MARK = 'saved-secret';

function holdsPlainTextKey({ env, remote }: McpServerCatalogEntryV1): boolean {
  if (Object.entries({ ...env, ...remote?.headers }).some(([name, value]) =>
    isPlainTextSecretV1(name, value) && !(value.t === 'literal' && NAMED_VALUE_PATTERN.test(value.v)))) return true;
  if (!remote?.urlTemplate) return false;
  const address = resolveValueRefPlaintextV1(remote.urlTemplate, () => SAVED_SECRET_MARK);
  if (!address || !URL.canParse(address)) return true;
  const url = new URL(address);
  for (const [name, value] of [...url.searchParams]) if (value.includes(SAVED_SECRET_MARK)) url.searchParams.delete(name);
  return !McpRemoteUrlV1Schema.safeParse(url.href).success;
}

function listServerValues({ env, remote }: McpServerCatalogEntryV1): readonly ValueRefV1[] {
  return [...Object.values(env), ...(remote ? [...Object.values(remote.headers), ...(remote.urlTemplate ? [remote.urlTemplate] : [])] : [])];
}

/** The saved secrets this server's own variables, headers and address use. */
export function listToolServerSecretRefsV1(entry: McpServerCatalogEntryV1): readonly string[] {
  return listServerValues(entry).flatMap(listValueRefSecretIdsV1);
}

/** The tool servers this start would use. One without an `entry` can't start there, and the Session says so. */
export const RestrictedStartToolServersV1Schema = lazyZodSchema(() => z.union([z.strictObject({ servers: z.array(z.strictObject({
  id: z.string().check(z.minLength(1)), name: z.string().check(z.minLength(1)),
  entry: z.optional(McpServerCatalogEntryV1Schema.check(z.refine(entry => !holdsPlainTextKey(entry), 'Start values carry no secret value'))),
})).check(z.minLength(1)) }), z.strictObject({ servers: z.tuple([]), unreadable: z.literal(true) })]));
export type RestrictedStartToolServersV1 = Readonly<z.infer<typeof RestrictedStartToolServersV1Schema>>;

/** The names under which the Session is granted those servers' secrets. They never reach the Agent as variables. */
export function listStartToolKeysV1({ servers }: RestrictedStartToolServersV1): readonly Readonly<{ name: string; ref: string }>[] {
  return [...new Set(servers.flatMap(({ entry }) => entry ? listToolServerSecretRefsV1(entry) : []))]
    .map((ref, index) => ({ name: `HAPPIER_SESSION_TOOL_KEY_${index + 1}`, ref }));
}

export type RestrictedStartToolServersInputV1 = Readonly<{
  machineId: string;
  /** Null when the picked Agent isn't one this device knows. */
  agentId: string | null;
  agentAcceptsUserMcp: boolean;
  /** Their Home gives the Session on that Machine the person's sign-in. Without it no server starts there, so only the names go along. */
  canStart: boolean;
  /** Null when the person's list can't be read now. */
  readCatalog(): Promise<McpServersSettingsV1 | null>;
}>;

/**
 * The person's own rules and choice, applied on their device. An unreadable list is reported as a whole.
 * A server whose sign-in or key can't come along is only named.
 */
export async function prepareRestrictedStartToolServersV1(tools: RestrictedStartToolServersInputV1, start: Readonly<{
  selection: SessionCapabilitySelectionV1;
  directory: string | null;
  projectKey: string | null;
  /** The secrets this start already brings: one Session holds one version of each. */
  selectedSecrets: readonly SavedSecretReferenceV1[];
  readSavedSecretRevisions(resourceIds: readonly string[]): Promise<ReadonlyMap<string, number | 'linked_to_vault'>>;
  readSavedSecretValues(refs: readonly string[]): Promise<ReadonlyMap<string, Readonly<{ sendable: boolean }>>>;
}>): Promise<Readonly<{ mcp: RestrictedStartToolServersV1; secrets: Readonly<Record<string, SavedSecretReferenceV1>> }> | undefined> {
  const { selection } = start;
  if (!tools.agentAcceptsUserMcp || tools.agentId === null) return undefined;
  if (selection.mcp?.managedServersEnabled === false && !selection.mcp.forceIncludeServerIds.length) return undefined;
  const catalog = await tools.readCatalog().catch(() => null);
  if (!catalog) return { mcp: { servers: [], unreadable: true }, secrets: {} };
  const selected = resolveSessionCapabilitiesV1({ mcp: catalog, skills: null, selection, agentAcceptsUserMcp: true, context: {
    machineId: tools.machineId, machinePlatform: null, projectKey: start.projectKey, agentId: tools.agentId, directory: start.directory },
  }).mcp.items.filter(item => item.selected);
  if (selected.length === 0) return undefined;
  const startable = !tools.canStart ? [] : selected.flatMap(({ effectiveConfig }) => {
    const { configOverrides: _overrides, origin: _origin, toolsSnapshot: _tools, description: _description, ...entry } = effectiveConfig;
    // A browser sign-in stays in the person's Account.
    return entry.remote?.auth || holdsPlainTextKey(entry) ? [] : [entry];
  });
  const resourceIds = new Map(startable.flatMap(listToolServerSecretRefsV1).flatMap(ref => {
    const parsed = parseSavedSecretRefV1(ref);
    return parsed.kind === 'shared_resource' ? [[ref, parsed.resourceId] as const] : [];
  }));
  const [values, revisions] = resourceIds.size === 0 ? [] : await Promise.all([
    start.readSavedSecretValues([...resourceIds.keys()]).catch(() => null),
    start.readSavedSecretRevisions([...resourceIds.values()]).catch(() => null)]);
  const readRevision = (ref: string) => {
    if (!values?.get(ref)?.sendable) return undefined;
    const revision = start.selectedSecrets.find(secret => secret.ref === ref)?.revision ?? revisions?.get(resourceIds.get(ref)!);
    return revision === 'linked_to_vault' ? undefined : revision;
  };
  const entries = new Map(startable.filter(entry => listToolServerSecretRefsV1(entry).every(ref => readRevision(ref) !== undefined))
    .map(entry => [entry.id, entry]));
  const mcp = { servers: selected.map(({ id, name }) => ({ id, name, ...(entries.has(id) ? { entry: entries.get(id)! } : {}) })) };
  return { mcp, secrets: Object.fromEntries(listStartToolKeysV1(mcp).map(({ name, ref }) => [name, { ref, revision: readRevision(ref)! }])) };
}
