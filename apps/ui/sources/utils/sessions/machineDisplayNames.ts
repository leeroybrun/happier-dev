import { compareCodeUnits } from '@/utils/strings/compareCodeUnits';
import { t } from '@/text';
import { getPreferredLanguage } from '@/text/preferredLanguage';
import { MACHINE_OWNER_SHARE_REQUIRED } from '@happier-dev/protocol/machines/machineAccessV1';
import type { MachineLockedReason } from '@/sync/domains/state/storageTypes';
import { readManagedMachineReadSnapshotBasis } from '@/sync/ops/machines/managedMachineReadBasis';
import { isManagedOpaquePresetMachineV1, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { readMachineName as readPublishedMachineName, resolveMachineDisplayNameParts as resolvePublishedMachineNameParts, type MachineNameMetadata as PublishedMachineNameMetadata } from '@happier-dev/protocol/machines/machineDisplayNames';

/**
 * How the app names machines. `getMachineDisplayName` names one machine, optionally in its inventory;
 * `resolveMachineDisplayNames`
 * names a set shown together and tells same-named machines apart. Every list, picker and detail
 * title reads these, never its own `displayName || host || id`. A machine is never shown by its raw
 * id: without a name or host it is "Unnamed machine", a machine whose details cannot be read is
 * "Locked machine", a machine a list refers to but no longer holds is named by what happened to it
 * (`absence`), and the short id appears only as the suffix that tells such machines apart. Keys,
 * dedupe and agent-facing data use `readMachineName` with their own id fallback.
 */
type MachineNameMetadata = PublishedMachineNameMetadata | null;
type MachineNameAvailability = Readonly<{ kind: string; reason?: string }> | null;
/**
 * Why a referenced machine is not in the inventory: removed (revoked), replaced, a temporary
 * computer, or simply not listed here.
 */
export type MachineAbsence = 'removed' | 'replaced' | 'temporary' | 'unlisted';
type MachineNameInput = Readonly<{
    id?: string | null;
    metadata?: MachineNameMetadata;
    access?: Readonly<{ custodian: Readonly<{ displayName?: string | null }> }>;
    /** The admitted managed resource's human name, before the generated guest host. */
    managedName?: string | null;
    /** The Home's mark on a managed Machine; recipients hold it without the managed record behind `managedName`. */
    managedMachineRef?: Readonly<{ homeId?: string; managedId: string }> | null;
    availability?: MachineNameAvailability;
    absence?: MachineAbsence | null;
}>;

const ABSENT_MACHINE_NAME_KEYS = {
    removed: 'machine.removedMachine',
    replaced: 'machine.replacedMachine',
    temporary: 'newSession.temporaryComputer.title',
    unlisted: 'machine.unlistedMachine',
} as const satisfies Record<MachineAbsence, string>;

const LOCKED_REASON_KEYS = {
    // Sync found no Account key material on this device to open the Machine's key.
    encryption_material_unavailable: 'machine.lockedReason.missingKey',
    // The Machine's key envelope is present but this device could not open it.
    decryption_failed: 'machine.lockedReason.unopenable',
    // A plaintext Machine whose content could not be parsed.
    content_unreadable: 'machine.lockedReason.unreadable',
    recipient_key_pending: 'machines.destinations.pendingKey',
    recipient_access_refused: 'common.unavailable',
    // Shared Plain details are not share-safe yet; only the owner's publication fixes it, never a key.
    content_unpublished: 'machine.lockedReason.unpublished',
    // Reserved to the owner (custodian); Can manage does not include it.
    custodian_only: 'machine.lockedReason.custodianOnly',
    // The owner must update Happier on that machine before shared use works.
    daemon_upgrade_required: 'machine.lockedReason.upgradeRequired',
} as const satisfies Record<Exclude<MachineLockedReason, typeof MACHINE_OWNER_SHARE_REQUIRED>, string>;

/**
 * A machine whose details this device cannot read: sync explicitly projects a locked availability
 * state. `metadata: null` alone is also used while encrypted metadata is still hydrating.
 */
function isMachineLocked(machine: MachineNameInput): boolean {
    return machine.availability?.kind === 'locked';
}

export function isMachineDisplayHydrating(machine: MachineNameInput): boolean {
    return machine.metadata === null && machine.availability === undefined;
}

/**
 * Why this device cannot read a locked machine, as the row's reason line; `null` for a readable one.
 * The wording follows the reason sync recorded when it locked the Machine.
 */
export function describeMachineLockedReason(machine: MachineNameInput | null | undefined): string | null {
    if (!machine || machine.absence || !isMachineLocked(machine)) return null;
    const reason = machine.availability?.reason;
    if (reason === MACHINE_OWNER_SHARE_REQUIRED) {
        return describeMachineOwnerShareRequired(machine.access?.custodian.displayName);
    }
    const key = reason && reason in LOCKED_REASON_KEYS
        ? LOCKED_REASON_KEYS[reason as keyof typeof LOCKED_REASON_KEYS]
        : LOCKED_REASON_KEYS.content_unreadable;
    return t(key);
}

export function readManagedLaunchName(machine: ManagedMachineV1 | undefined): string | undefined {
    if (!machine) return undefined;
    const name = isManagedOpaquePresetMachineV1(machine)
        ? readManagedMachineReadSnapshotBasis(machine)?.launchName
        : machine.launch.name;
    return name?.trim() || undefined;
}

/** Only an opened Machine without a person-set rename can use its managed record's launch name. */
export function readManagedMachineNameReference(machine: MachineNameInput | null | undefined) {
    const ref = machine?.managedMachineRef;
    return ref?.homeId && machine?.metadata && !machine.metadata.displayName?.trim()
        && !machine.absence && !isMachineLocked(machine) ? ref : undefined;
}

export function readManagedNameForEnrollment(
    reference: Readonly<{ homeId?: string; managedId: string }>,
    enrolledMachineId: string,
    managed: ManagedMachineV1 | undefined,
): string | undefined {
    return managed?.id === reference.managedId && managed.archivedAt === undefined && managed.homeId === reference.homeId
        && managed.enrolledMachineId === enrolledMachineId ? readManagedLaunchName(managed) : undefined;
}

/** The name a person gave the machine, else its host; `null` when it has neither or is locked. */
export function readMachineName(machine: MachineNameInput | null | undefined): string | null {
    if (machine && (machine.absence || isMachineLocked(machine))) return null;
    return readPublishedMachineName(machine?.managedName ? { ...machine.metadata,
        displayName: machine.metadata?.displayName?.trim() || machine.managedName } : machine?.metadata);
}

/**
 * A Machine's own name as a person reads it, `null` while it has none to show (locked, absent, unnamed): the
 * name from {@link readMachineName}, told apart from a same-named Machine as the Machine list does (R3-3).
 */
export function readDisplayedMachineName(machine: MachineNameInput | null | undefined, inventory?: readonly MachineNameSource[]): string | null {
    return machine && readMachineName(machine) ? getMachineDisplayName(machine, inventory) : null;
}

/**
 * A shared Machine's name in a phrase that already names its owner ("Runs on Alice's devbox"): the owner is often also
 * the suffix that tells it apart from a same-named Machine, and would then be said twice. Any other suffix stays.
 */
export function readMachineNameBesideOwner(machine: MachineNameInput | null | undefined): string | null {
    if (!machine || !readMachineName(machine)) return null;
    const { name, hint } = getMachineDisplayNameParts(machine);
    const owner = machine.access?.custodian.displayName?.trim();
    return keepHyphenatedNameTogether(formatMachineDisplayNameParts({ name, hint: owner && hint === owner ? null : hint }));
}

/** What a machine whose details cannot be read is called on screen. */
export function lockedMachineName(): string {
    return t('machine.lockedMachine');
}

/**
 * The machine's name as copy uses it inside a sentence ("Can't list processes on {machine}",
 * "Sign in on {machine}"). A machine whose details are locked or still loading has a placeholder
 * title, not a name, so the sentence says "this machine" rather than "Locked machine" or "Loading…".
 * Pass `displayName` when the title was already resolved among sibling machines (same-name
 * disambiguation); otherwise it is the machine's own display name.
 */
export function getMachineSentenceName(
    machine: MachineNameInput | null | undefined,
    displayName?: string,
    inventory?: readonly MachineNameSource[],
): string {
    if (!machine || (!machine.absence && (isMachineLocked(machine) || isMachineDisplayHydrating(machine)))) {
        return t('machine.thisMachineInSentence');
    }
    if (displayName) return keepHyphenatedNameTogether(displayName);
    return keepHyphenatedNameTogether(formatMachinePhraseName(getMachineDisplayNameParts(machine, inventory)));
}

/**
 * A machine's name inside a phrase or sentence ("Claude on Build box (3ca2)"): the suffix that tells a same-named
 * Machine apart goes in brackets, not after a list separator that would read as another fact.
 */
export function formatMachinePhraseName(parts: Readonly<{ name: string; hint: string | null }>): string {
    return parts.hint ? `${parts.name} (${parts.hint})` : parts.name;
}

/**
 * A line may break after a hyphen, which splits a host name like "NLDW3-5-36-33" mid-name. A word
 * joiner (zero width, no glyph) after each hyphen leaves the break opportunity only at the spaces
 * around the name, so a sentence wraps before the name rather than inside it.
 */
export function keepHyphenatedNameTogether(name: string): string {
    return name.replace(/-(?=[^\s-])/g, '-\u2060');
}

/**
 * A machine name kept whole on a line that names two of them ("<session> · <source> → new <machine>"):
 * no break after its hyphens or at its own spaces ("Boat · Node 22"), so the line wraps only between names.
 */
export function keepMachineNameTogether(name: string): string {
    return keepHyphenatedNameTogether(name).replace(/ /g, '\u00a0');
}

/** What an unnamed machine is called on screen. */
export function unnamedMachineName(): string {
    return t('machine.unnamedMachine');
}

export function getMachineDisplayName(machine: MachineNameInput, inventory?: readonly MachineNameSource[]): string;
export function getMachineDisplayName(machine: MachineNameInput | null | undefined, inventory?: readonly MachineNameSource[]): string | null;
export function getMachineDisplayName(machine: MachineNameInput | null | undefined, inventory?: readonly MachineNameSource[]): string | null {
    return machine ? formatMachineDisplayNameParts(getMachineDisplayNameParts(machine, inventory)) : null;
}

/**
 * The same name as {@link getMachineDisplayName}, in the two parts a one-line chip needs: it shortens
 * the name and keeps the telling suffix whole.
 */
export function getMachineDisplayNameParts(machine: MachineNameInput, inventory?: readonly MachineNameSource[]): Readonly<{ name: string; hint: string | null }> {
    const own = { name: machineBaseDisplayName(machine), hint: null };
    if (!machine.id) return own;
    if (machine.absence || isMachineLocked(machine) || isMachineDisplayHydrating(machine)) return own;
    // Qualify just this chip through the same resolver that names its picker.
    if (inventory) return readInventoryMachineNameParts(inventory).get(machine.id) ?? own;
    // Without a caller inventory, the Home lists sync holds tell a same-named Machine apart, so every name a
    // person reads (a chip, Git, Files, a sentence) matches the Machine list (QA-RERUN-1113 R2-4/R3-3).
    const stored = readStoredMachineNameParts(machine.id);
    return stored && stored.name.toLocaleLowerCase() === own.name.toLocaleLowerCase() ? { name: own.name, hint: stored.hint } : own;
}

type MachineNameInventories = Readonly<Record<string, readonly MachineNameSource[] | null | undefined>>;
type MachineNameParts = ReadonlyMap<string, Readonly<{ name: string; hint: string | null }>>;
type InventoryNameParts = Readonly<{ language: ReturnType<typeof getPreferredLanguage>; parts: MachineNameParts }>;
let readMachineNameInventories: (() => MachineNameInventories | null) | null = null;
const namePartsByInventory = new WeakMap<readonly MachineNameSource[], InventoryNameParts>();
const storedNamePartsByInventories = new WeakMap<MachineNameInventories, InventoryNameParts>();

/** A stable name inventory pays for disambiguation once, across all of its label readers. */
function readInventoryMachineNameParts(inventory: readonly MachineNameSource[]): MachineNameParts {
    const language = getPreferredLanguage();
    const cached = namePartsByInventory.get(inventory);
    if (cached?.language === language) return cached.parts;
    const parts = resolveMachineDisplayNameParts(inventory);
    namePartsByInventory.set(inventory, { language, parts });
    return parts;
}

/**
 * Sync registers the Home Machine lists it holds (`machineListByServerId`); names resolve against them when a caller
 * passes no inventory. Registered by the store rather than imported, so this naming owner stays free of the store graph.
 */
export function registerMachineNameInventory(reader: (() => MachineNameInventories | null) | null): void {
    readMachineNameInventories = reader;
}

/** One resolution per published lists object: names stay O(1) per call and change only when a list does. */
function readStoredMachineNameParts(machineId: string): Readonly<{ name: string; hint: string | null }> | null {
    const inventories = readMachineNameInventories?.() ?? null;
    if (!inventories) return null;
    const language = getPreferredLanguage();
    let cached = storedNamePartsByInventories.get(inventories);
    if (cached?.language !== language) {
        const next = new Map<string, Readonly<{ name: string; hint: string | null }>>();
        for (const list of Object.values(inventories)) {
            if (!list?.length) continue;
            for (const [id, value] of readInventoryMachineNameParts(list)) if (value.hint) next.set(id, value);
        }
        cached = { language, parts: next };
        storedNamePartsByInventories.set(inventories, cached);
    }
    return cached.parts.get(machineId) ?? null;
}

/**
 * The machine's name once it has been read (or was read before on this device); `null` while it has none to show yet. A row that
 * names a machine inside a line of facts (a subtitle, a request's source) never prints the
 * "Loading…" placeholder as if it were the name: a machine on another Home or one that is offline may
 * never hydrate, and the placeholder would then sit there for good. The caller falls back to what it
 * knows (the Session's own host) or leaves the machine out.
 */
export function getSettledMachineDisplayName(machine: MachineNameInput | null | undefined, inventory?: readonly MachineNameSource[]): string | null {
    if (!machine || isMachineDisplayNamePending(machine)) return null;
    return getMachineDisplayName(machine, inventory);
}

/**
 * The last name each Machine was shown with on this device, by id: a Machine whose details are hydrating again (a
 * reload, a reconnect, a Home switch) keeps reading as itself instead of a placeholder. A projection of names already
 * shown, so it holds one short string per Machine seen and needs no invalidation beyond a newer readable name.
 */
const lastKnownMachineNames = new Map<string, string>();

function machineBaseDisplayName(machine: MachineNameInput, rememberName = true): string {
    if (machine.absence) return t(ABSENT_MACHINE_NAME_KEYS[machine.absence]);
    if (isMachineLocked(machine)) return lockedMachineName();
    const name = readMachineName(machine);
    if (isMachineDisplayHydrating(machine)) {
        // Still the plain-text fallback (search, the spoken name); a title slot shows the placeholder bar instead
        // (`isMachineDisplayNamePending`), never this word.
        return name ?? (machine.id ? lastKnownMachineNames.get(machine.id) : undefined) ?? t('common.loading');
    }
    // A name opened through managed custody must never enter the device-wide Machine fallback.
    const published = machine.managedName ? readPublishedMachineName(machine.metadata) : name;
    if (rememberName && published && machine.id && lastKnownMachineNames.get(machine.id) !== published) {
        lastKnownMachineNames.set(machine.id, published);
    }
    return name ?? unnamedMachineName();
}

/**
 * Whether a Machine has no name to show yet: its details are hydrating and this device never knew its name. A title
 * slot then holds the quiet placeholder bar (`SkeletonTitle`), never the word "Loading…".
 */
export function isMachineDisplayNamePending(machine: MachineNameInput | null | undefined): boolean {
    if (!machine || machine.absence || isMachineLocked(machine) || !isMachineDisplayHydrating(machine)) return false;
    return !readMachineName(machine) && !(machine.id && lastKnownMachineNames.has(machine.id));
}

/** Only same-name peers can affect a selected label's inventory qualification. */
export function selectMachineDisplayNamePeers(
    machine: MachineNameInput | null | undefined,
    inventory: readonly MachineNameSource[],
): readonly MachineNameSource[] {
    if (!machine?.id || machine.absence || isMachineLocked(machine) || isMachineDisplayHydrating(machine)) return [];
    const listed = inventory.find(candidate => candidate.id === machine.id);
    if (!listed) return [];
    const name = machineBaseDisplayName(listed).toLocaleLowerCase();
    return inventory.filter(candidate => machineBaseDisplayName(candidate).toLocaleLowerCase() === name)
        .sort((left, right) => compareCodeUnits(left.id, right.id));
}

/**
 * The machine a session runs on, as its Info page, header and offline-delete copy name it: the
 * inventory's display name when the machine is listed. A machine the inventory no longer lists, or
 * lists with details that are still locked or loading, keeps the host its own session published (only
 * when it is that session's machine), so the page never names one machine two ways; without that host
 * it reads as its placeholder or as unlisted. It is never named by its raw id.
 */
export function getSessionMachineLabel(input: Readonly<{
    machineId: string;
    machine: MachineNameInput | null | undefined;
    session: Readonly<{ machineId?: string | null; host?: string | null }>;
}>): string {
    const host = input.machineId === input.session.machineId ? input.session.host?.trim() : '';
    const unreadable = Boolean(input.machine && !input.machine.absence
        && (isMachineLocked(input.machine) || isMachineDisplayHydrating(input.machine)));
    if (unreadable && host) return host;
    const listed = getMachineDisplayName(input.machine);
    if (listed) return listed;
    return host || getMachineDisplayName({ id: input.machineId, absence: 'unlisted' });
}

export type MachineNameSource = MachineNameInput & Readonly<{ id: string }>;

/**
 * The names of machines shown together (a list, a picker, the home hub): each machine's
 * `getMachineDisplayName`, and only where two share a name (ignoring case, unnamed machines
 * included), a suffix that tells them apart: the host when it differs from the name and is unique
 * among them, else the shortest unique prefix of the machine id. Presence is not used: it changes,
 * and a name must stay stable.
 */
export function resolveMachineDisplayNames(machines: readonly MachineNameSource[]): ReadonlyMap<string, string> {
    return new Map([...resolveMachineDisplayNameParts(machines)].map(([id, parts]) => [id, formatMachineDisplayNameParts(parts)]));
}

/** Inventory-qualified names for fact lines, omitting Machines whose name is still loading. */
export function resolveSettledMachineDisplayNames(
    machines: readonly MachineNameSource[],
    displayNames: ReadonlyMap<string, string> = resolveMachineDisplayNames(machines),
): ReadonlyMap<string, string> {
    const settled = new Map(displayNames);
    for (const machine of machines) {
        if (isMachineDisplayHydrating(machine)) settled.delete(machine.id);
    }
    return settled;
}

/** A machine's name and telling suffix as the one-string name ("Build box · 3ca2"). */
export function formatMachineDisplayNameParts(parts: Readonly<{ name: string; hint: string | null }>): string {
    return parts.hint ? `${parts.name} · ${parts.hint}` : parts.name;
}

/**
 * The same names as {@link resolveMachineDisplayNames}, kept in their two parts: the machine's own
 * name and the suffix that tells it apart (`null` when its name is already unique). A one-line row
 * shortens the name and keeps the suffix whole.
 */
export function resolveMachineDisplayNameParts(machines: readonly MachineNameSource[]): ReadonlyMap<string, Readonly<{ name: string; hint: string | null }>> {
    return resolvePublishedMachineNameParts(machines.map(machine => readMachineDisplayNameSource(machine)));
}

/** Does a published row replacement affect the names of its inventory peers? */
export function hasSameMachineDisplayNameSource(left: MachineNameSource, right: MachineNameSource): boolean {
    const before = readMachineDisplayNameSource(left, false);
    const after = readMachineDisplayNameSource(right, false);
    return before.id === after.id && before.name === after.name && before.host === after.host
        && before.ownerName === after.ownerName && before.disambiguate === after.disambiguate;
}

function readMachineDisplayNameSource(machine: MachineNameSource, rememberName = true) {
    return {
        // The bare name: the shared resolver computes the suffix from exactly these peers.
        id: machine.id, name: machineBaseDisplayName(machine, rememberName),
        ownerName: machine.access?.custodian.displayName,
        // A managed Machine's host is its provider's generated instance id, not something a person named:
        // same-named managed Machines are told apart by the short id instead, for owners and recipients alike.
        host: machine.absence || isMachineLocked(machine) || machine.managedName || machine.managedMachineRef
            ? null : machine.metadata?.host,
        // An absent machine's null metadata is final, not hydrating: it is told apart by its short id.
        disambiguate: Boolean(machine.absence) || !isMachineDisplayHydrating(machine),
    };
}

export function describeMachineOwnerShareRequired(owner?: string | null): string {
    return t('errors.machineOwnerShareRequired', { owner: owner?.trim() || null });
}
