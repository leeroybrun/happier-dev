import { decodeMachineStoredContent, withMachineContentSelect } from '@/storage/sessionMachineStoredContent';
import { decodeStoredText } from '@/storage/storedContent';
import { isRequesterCustodyMachineRpcMethodV1, readSessionMachineEncryptionRefusal } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { readsAccountContentOnMachineV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { ApiTokenSessionSpawnAdmissionV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { isDeepStrictEqual } from 'node:util';
import type { MachineKeyEnvelope, Prisma } from '@prisma/client';
import { decodeBase64, encodeBase64 } from 'privacy-kit';
import { computeMachineOwnerEnvelopeFingerprintV1 } from '@happier-dev/protocol/machines/machineOwnerEnvelopeFingerprintV1';
import { decodePlainMachineStoredContent, machineStoredContentMatchesAccountMode } from '@happier-dev/protocol/machines/machineStoredContent';
import { decodeSessionDataKeyEnvelopeCursorV1, encodeSessionDataKeyEnvelopeCursorV1 } from '@happier-dev/protocol/sessions/encryption/sessionDataKeyEnvelopes';
import { isMachinePublishedContentSafeV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { parseEncryptedDataKeyEnvelopeV1, readEncryptedDataKeyEnvelopeV1Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_OTHER_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { MACHINE_OWNER_SHARE_REQUIRED, MachineRecipientKeyEnvelopePageQueryV1Schema, type AccessibleMachineAccessV1, type MachineAdmission, type MachineAccessRoleV1, type MachineAccessClassV1, type MachineAccessGrantSetBodyV1, type MachineAccessRefusalV1, type MachineAccessRefusalCode, type MachineAccessGrantRowV1, type MachineAccessGrantsListResultV1, type MachineAccessMutationResultV1, type MachineAccessRecipientCensusResponseV1, type MachineRecipientKeyEnvelopeCommitInputV1, type MachineRecipientKeyEnvelopeCommitResponseV1, type MachineRecipientKeyEnvelopePageQueryV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { type PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { resourceTeamShareScopeV1, type ResourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { readProjectExecutionOutputMachineAdmissionMethodV1, readSessionOperationGetRpcMethodV1, resolveMachineRpcRoutePolicy } from '@happier-dev/protocol/machines/peer/mediation/rpc/routePolicyV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { readRetainedSessionActionRpcMethodV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { isPrivateSessionSpawnRpcMethodV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/governanceV1';
import { isDeploymentActionIdV1, isStoredDeploymentExecutionActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { getActionSpec, SignedRootActionIdSchema, PluginPublicationActionOutputSchemas } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema, isBackgroundRunRequestV1, isScopedSessionStartActionIdV1, RuntimeActionIdV1Schema, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isBrowserRuntimeActionId } from '@happier-dev/protocol/actions/executor/browser';
import { isComputerRuntimeActionId } from '@happier-dev/protocol/actions/executor/computer';
import { requiredMachineRoleForBrowserAction } from '@happier-dev/protocol/actions';
import { NpmRegistryProfileActionOutputSchemasV1 } from '@happier-dev/protocol/actions/npmRegistryProfileActionFamily';
import { isProviderActionIdV1, resolveProviderActionRpcRouteV1 } from '@happier-dev/protocol/providers/providerActionIdsV1';
import { readMachineIrohEndpointAuthorityV1, supportsMachineOperationProtocolCapabilityV1, type MachineIrohEndpointAuthorityV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { inReadSnapshot, type Tx } from '@/storage/inTx';
import { isServerFeatureEnabledForHome } from '@/app/features/catalog/serverFeatureGate';
import { withManagedWakeAvailabilityInTx } from './managed/managedWakeAvailability';
import { persistentMachineWhere } from './machineSelection';
import type { MachineSerializationRow } from './machineSerialization';
import { getActivePrismaRuntime, getDbProviderFromEnv } from '@/storage/db';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { jsonPathEquals } from '@/storage/jsonPathFilter';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { EFFECTIVE_TEAM_MEMBERSHIP_WHERE } from '@/app/teams/memberships/effectiveMembership';
import { projectResourceGrantRows, resolveValidatedResourceGrantPrincipalInTx, resourceGrantArmWheres } from '@/app/teams/resourceGrantAccess';
import { deriveAccountRecipientEnvelopeReadinessFromRow } from '@/app/encryption/accountRecipientEnvelopeReadiness';
import { RECIPIENT_READINESS_SELECT } from '@/app/session/encryption/sessionDataKeyRecipientProjection';
import { resolveAccountDisplayLabelV1, ACCOUNT_DISPLAY_PROFILE_SELECT } from '@/app/account/profile/accountDisplayProfile';
import { acquireAccountChangePublicationLocksInTx, markAccountsChanged } from '@/app/changes/markAccountChanged';
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from '@/app/encryption/accountEncryptionMode';
import { captureMachineAccessImpactsInTx, applyMachineAccessImpactsWithPostStateInTx } from './machineAccessEffects';
import { isMachineOperationSupportedForRequester, type MachineOperationRequesterContext } from './machineOperationSupport';
import { readCurrentAccountResourceRecipientsInTx, type CurrentAccountResourceRecipient } from '@/app/encryption/accountContentKeyAdmission';
import { readExplicitResourceRecipientAccountsInTx, readResourceRecipientEnvelopeRejectionV1 } from '@/app/encryption/savedSecretRecipientEnvelopeCensus';
import { isMachineRecipientWorkPending, readMachineRecipientEnvelope, readMachineAudienceAccountIdsInTx, readMachineAudienceAccountIdsForMachinesInTx, readMachineRecipientWorkInTx, readMachineRecipientWorkSummariesInTx } from './machineRecipientWork';
import { classifyMachineAvailabilityState, readManagedMachineDisconnectedDiagnostic, readMachineOnlineAvailabilityDiagnostic } from './machineStateGuards';
import { MACHINE_PERMISSION_FACTS_SELECT, contributions, readMachineRoleGraphInTx, projectMachineRoles, projectEffectiveMachineAccessClasses, readMachineRoleGraphForMachinesInTx, projectMachineTeamRoles, expandMachineIdsWithManagedGuestsInTx, readManagedGuestEdgesInTx, closeOverManagedGuests, readMachineCustodianRole, requiresDirectMachineContentGrant, buildDirectGrantRoles } from './machineRole';
import type { MachinePermissionFacts } from './machineRole';
import { projectMachineDriveReachDenial, readEffectiveMachineDriveReachInTx, readMachineDriveRefusalInTx, readRestrictedDriveTargetsInTx, type MachineDriveCaller } from './machineDriveReach';
import { MACHINE_RESOURCE_FACTS_SELECT, MACHINE_ACCESS_FACTS_SELECT, buildMachineAdmissionFactsSelect, machineAccessGrantRelationsSelect } from './machineAccessFactsSelect';
export { MACHINE_ACCESS_FACTS_SELECT, buildMachineAdmissionFactsSelect } from './machineAccessFactsSelect';
import { projectTeamGroupNameForRecipient } from '@/app/teams/groups/privateLabels';
import type { SocketRpcMachineAdmissionContextV1 } from '@happier-dev/protocol/machines/machineAccessV1';

type MachineActor = Readonly<{ actorAccountId: string; machineId: string }>;
export interface MachineAccessFacts {
    custodianAccountId: string;
    role: MachineAccessRoleV1;
    encryptionMode: 'plain' | 'e2ee';
    accessState: 'ready' | 'key_pending' | 'refused';
    reason: MachineAccessRefusalCode | null;
    canPrepareKeys: boolean;
    installationId: string | null;
    owned: boolean;
}
const refusal = (code: MachineAccessRefusalCode): MachineAccessRefusalV1 => ({ kind: 'refused', code });

const MACHINE_OPENING_LEAN_MANAGED_RESOURCE_SELECT = {
    select: {
        id: true,
        homeId: true,
        ...MACHINE_RESOURCE_FACTS_SELECT.managedResource.select,
    },
} as const;
const MACHINE_OPENING_ACCESS_SELECT = {
    id: true,
    kind: true,
    accountId: true,
    accessClass: true,
    metadata: true,
    daemonState: true,
    dataEncryptionKey: true,
    installationId: true,
    active: true,
    lastActiveAt: true,
    revokedAt: true,
    replacedAt: true,
    replacedByMachineId: true,
    managedResource: MACHINE_OPENING_LEAN_MANAGED_RESOURCE_SELECT,
    account: MACHINE_RESOURCE_FACTS_SELECT.account,
} as const;
const MACHINE_OPENING_HOST_FACTS_SELECT = {
    ...MACHINE_OPENING_ACCESS_SELECT,
    managedResource: true,
} as const;
const MACHINE_OPENING_API_TOKEN_BOOTSTRAP_SELECT = {
    ...MACHINE_OPENING_ACCESS_SELECT,
    runnerContentKeyBinding: true,
} as const;
const MACHINE_OPENING_BASE_SELECT = {
    ...MACHINE_RESOURCE_FACTS_SELECT,
    managedResource: true,
    runnerContentKeyBinding: true,
    installationPublicKey: true,
    contentPublicKeyFingerprint: true,
    replacedAt: true,
    replacementReason: true,
    replacementSource: true,
    replacementActorUserId: true,
    seq: true,
    presenceTransitions: true,
    createdAt: true,
    updatedAt: true,
    deploymentAppDeploymentId: true,
} as const;
const {
    presenceTransitions: _omitOpeningPresenceTransitions,
    ...MACHINE_OPENING_WITHOUT_PRESENCE_SELECT
} = MACHINE_OPENING_BASE_SELECT;
const {
    deploymentAppDeploymentId: _omitActionBootstrapDeploymentApp,
    ...MACHINE_OPENING_ACTION_BOOTSTRAP_SELECT
} = MACHINE_OPENING_WITHOUT_PRESENCE_SELECT;

const MACHINE_RESOURCE_FACTS_PG_COLUMNS = [
    'id', 'kind', 'accountId', 'accessClass', 'metadata', 'metadataBytes', 'metadataVersion',
    'daemonState', 'daemonStateBytes', 'daemonStateVersion', 'dataEncryptionKey',
    'installationId', 'active', 'lastActiveAt', 'revokedAt', 'replacedByMachineId',
    'operationProtocolCapabilities', 'operationProtocolCapabilitiesRevision',
] as const;
const MACHINE_RESOURCE_FACTS_PG_SELECT_SQL = MACHINE_RESOURCE_FACTS_PG_COLUMNS
    .map(column => `m."${column}"`).join(', ');

type MachineStoredContentBytesFields = Readonly<{
    metadataBytes?: Uint8Array | null;
    daemonStateBytes?: Uint8Array | null;
}>;
type MachineOpeningBaseRow = Omit<Prisma.MachineGetPayload<{ select: typeof MACHINE_OPENING_BASE_SELECT }>, 'presenceTransitions' | 'deploymentAppDeploymentId'>
    & Readonly<{
        presenceTransitions?: string | null;
        deploymentAppDeploymentId?: string | null;
        installationXWingPublicKey?: Uint8Array | null;
        installationXWingKeySignature?: Uint8Array | null;
        installationBinding?: Prisma.JsonValue | null;
        installationKeySelfBindingV1?: Uint8Array | null;
    }>;
type MachineOpeningAccessRow = Prisma.MachineGetPayload<{ select: typeof MACHINE_OPENING_ACCESS_SELECT }>;
type MachineOpeningHostFactsRow = Prisma.MachineGetPayload<{ select: typeof MACHINE_OPENING_HOST_FACTS_SELECT }>;
type MachineOpeningApiTokenBootstrapRow = Prisma.MachineGetPayload<{ select: typeof MACHINE_OPENING_API_TOKEN_BOOTSTRAP_SELECT }>;
type MachineOpeningQueryRow = (MachineOpeningBaseRow | MachineOpeningAccessRow | MachineOpeningHostFactsRow | MachineOpeningApiTokenBootstrapRow) & MachineStoredContentBytesFields;
type MachineOpeningStorageRow = MachineOpeningQueryRow & Pick<MachineAdmissionFacts, 'grants'>;
type MachineOpeningRow = MachineOpeningStorageRow & ReturnType<typeof projectResourceGrantRows<MachineOpeningStorageRow['grants'][number]>>;

async function readFactsInTx(tx: Tx, machineId: string, actorAccountId?: string) {
    const row = await tx.machine.findUnique({ where: { id: machineId },
        select: withMachineContentSelect(actorAccountId === undefined ? MACHINE_ACCESS_FACTS_SELECT : buildMachineAdmissionFactsSelect(actorAccountId)) }).then(decodeMachineStoredContent);
    return row ? { ...row, ...projectResourceGrantRows(row.grants) } : null;
}
type MachineFacts = NonNullable<Awaited<ReturnType<typeof readFactsInTx>>> & MachineStoredContentBytesFields;
type MachineResourceFacts = Prisma.MachineGetPayload<{ select: typeof MACHINE_RESOURCE_FACTS_SELECT }> & MachineStoredContentBytesFields;
export type MachineAdmissionFacts = Prisma.MachineGetPayload<{ select: ReturnType<typeof buildMachineAdmissionFactsSelect> }>;
/** Permission only: current grants/current membership, never key presence or Session history. */
export async function resolveEffectiveMachineRoleInTx(tx: Tx, input: MachineActor): Promise<MachineAccessRoleV1 | null> {
    const roles = await resolveEffectiveMachineAccessForMachinesInTx(tx, { machineIds: [input.machineId], accountIds: [input.actorAccountId] });
    return roles.get(input.machineId)?.get(input.actorAccountId) ?? null;
}

/** Current credential custody for a requester and Machine through active access sources. */
export async function resolveEffectiveMachineAccessClassInTx(tx: Tx, input: MachineActor): Promise<MachineAccessClassV1 | null> {
    return (await resolveEffectiveMachineAccessClassesInTx(tx, [input.machineId], input.actorAccountId)).get(input.machineId) ?? null;
}

/** Only a resolved Full grant can carry Account credentials to an installation. */
export function readRestrictedTargetForAccountCustody(
    effectiveClass: MachineAccessClassV1 | null,
    installationClass?: MachineAccessClassV1 | null,
): true | undefined {
    return effectiveClass !== 'full' || installationClass === 'restricted' ? true : undefined;
}

export const postQuantumAccountSelect = {
    encryptionMode: true, accountScopedWriteV2At: true, pqSigningPublicKey: true,
} as const satisfies Prisma.AccountSelect;

/** An enrolled or rotated E2EE Account, whose content keys another person's installation cannot open. */
export function isPostQuantumAccount(account: Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>): boolean {
    return account.encryptionMode === 'e2ee' && (account.accountScopedWriteV2At !== null || account.pqSigningPublicKey !== null);
}

function readRequesterEncryptionDenial(actorAccountId: string, custodianAccountId: string,
    account: Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>, scopedStart: boolean) {
    const enrolled = isPostQuantumAccount(account);
    const refusal = readSessionMachineEncryptionRefusal({ actorAccountId, custodianAccountId,
        accountEncryptionMode: account.encryptionMode === 'e2ee' ? 'e2ee' : 'plain', enrolled, scopedStart });
    return refusal ? { kind: 'denied' as const, code: refusal.errorCode, ...(enrolled ? {} : { accountUpgradeRequired: true as const }) } : null;
}

/**
 * Placement for the requester's direct Session Start, explicitly reviewed Workflow Start or encrypted background Run.
 * Direct Sessions retain the installed scoped codec. A reviewed Workflow and a background Run can use signed Full placement.
 * A Restricted installation holds no Account keys, so its own custodian starts there like a guest: `scoped`.
 * One that a Run made for itself serves only that Run: `run_only`.
 */
export function readSessionStartOnMachine(input: Readonly<{
    requesterAccountId: string;
    custodianAccountId: string;
    effectiveAccessClass: MachineAccessClassV1 | null;
    installationAccessClass: MachineAccessClassV1 | null | undefined;
    postQuantumRequester: boolean;
    bringsSignIn?: boolean;
    startsWithoutSignIn?: boolean;
    madeForOneRun: boolean;
}>): 'full' | 'scoped' | 'run_only' | undefined {
    if (input.requesterAccountId === input.custodianAccountId) {
        return input.installationAccessClass !== 'restricted' ? undefined : input.madeForOneRun ? 'run_only' : 'scoped';
    }
    // The person's own API key, their Agent or their program isn't the person, so its start brings no sign-in to somebody else's Machine.
    if (input.startsWithoutSignIn) return 'scoped';
    // A reviewed Workflow and a background Run bring their requester's sign-in and, on an encrypted Account, only what that Run needs.
    if (input.bringsSignIn
        && input.effectiveAccessClass === 'full' && input.installationAccessClass === 'full') return 'full';
    return input.effectiveAccessClass === 'restricted' || input.installationAccessClass === 'restricted'
        || input.postQuantumRequester ? 'scoped' : undefined;
}

/**
 * The Restricted Machines among these that a Run made for itself. Their installation is signed for that Run's arm (binding V2);
 * one its person connected or created is signed by a device of theirs, or not at all on a plain Account.
 */
export async function readMachineIdsMadeForOneRunInTx(tx: Tx, machineIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (machineIds.length === 0) return new Set();
    const rows = await tx.machine.findMany({ where: { id: { in: [...machineIds] }, accessClass: 'restricted',
        installationBinding: jsonPathEquals(['v'], 2) }, select: { id: true } });
    return new Set(rows.map(row => row.id));
}

async function readEffectiveMachineAccessClassesInTx(tx: Tx, machineIds: readonly string[], accountIds: readonly string[]) {
    const graph = await readMachineRoleGraphForMachinesInTx(tx, machineIds, accountIds);
    const sources = new Map([...graph].map(([id, row]) => [id, contributions(row)]));
    return projectEffectiveMachineAccessClasses(graph, projectMachineRoles(graph, accountIds, sources), sources);
}

export async function resolveEffectiveMachineAccessClassesInTx(
    tx: Tx, machineIds: readonly string[], actorAccountId: string,
): Promise<Map<string, MachineAccessClassV1>> {
    const classes = await readEffectiveMachineAccessClassesInTx(tx, machineIds, [actorAccountId]);
    return new Map(machineIds.flatMap(id => {
        const accessClass = classes.get(id)?.get(actorAccountId);
        return accessClass ? [[id, accessClass] as const] : [];
    }));
}

/** Ownership is the persisted Machine Account, independent of grants and content keys. */
export async function isMachineOwnedByAccountInTx(tx: Tx, input: MachineActor): Promise<boolean> {
    const machine = await tx.machine.findUnique({ where: { id: input.machineId }, select: { accountId: true } });
    return machine?.accountId === input.actorAccountId;
}

async function machineRolesInTx(tx: Tx, rows: readonly Parameters<typeof readMachineRoleGraphInTx>[1][number][], accountIds: readonly string[]) {
    return projectMachineRoles(await readMachineRoleGraphInTx(tx, rows, accountIds), accountIds);
}

/** What a guest's daemon check compares with the owner's signed share. Stamps are strict, so a computer that
 * doesn't publish this capability gets the stamp it already knows. The owner's own stamp never carries it. */
function projectOwnerShareFacts(row: MachineAdmissionRow, actorAccountId: string, role: MachineAccessRoleV1, encryptionMode: 'plain' | 'e2ee') {
    if (row.accountId === actorAccountId
        || !supportsMachineOperationProtocolCapabilityV1(row.operationProtocolCapabilities, 'ownerShareAdmission')) return {};
    return { ...projectAdmittedDirectTeamIds(row, actorAccountId, role),
        ...(encryptionMode === 'e2ee' ? { metadataVersion: row.metadataVersion } : {}) };
}

function projectAdmittedDirectTeamIds(row: MachineAdmissionRow, actorAccountId: string, role: MachineAccessRoleV1) {
    if (row.kind !== 'persistent' || row.teamGrants.length + row.groupGrants.length === 0) return {};
    const teamIds = new Set<string>();
    for (const contribution of contributions(row)) {
        if (contribution.principal.kind !== 'account' && (role === 'use' || contribution.level === 'admin')
            && contribution.accountIds.includes(actorAccountId)) teamIds.add(contribution.principal.teamId);
    }
    return teamIds.size > 0 ? { admittedTeamIds: [...teamIds].sort() } : {};
}

/** Current grant lookup for work whose Session binding was already admitted.
 * This does not admit a new Machine operation or reopen recipient key material.
 */
export async function projectActiveMachineAdmissionFromFacts(
    tx: Tx, row: MachineAdmissionFacts, actorAccountId: string,
): Promise<SocketRpcMachineAdmissionContextV1 | null> {
    const facts = { ...row, ...projectResourceGrantRows(row.grants) };
    const encryptionMode = resourceMode(facts);
    const role = facts.accountId !== actorAccountId && requiresDirectMachineContentGrant(encryptionMode)
        ? buildDirectGrantRoles(contributions(facts)).get(actorAccountId)
        : (await machineRolesInTx(tx, [facts], [actorAccountId])).get(facts.id)?.get(actorAccountId);
    if (!role || !encryptionMode || !facts.installationId
        || classifyMachineAvailabilityState(facts) !== 'available') return null;
    return { actorAccountId, custodianAccountId: facts.accountId, machineId: facts.id,
        installationId: facts.installationId, role, encryptionMode, ...projectOwnerShareFacts(facts, actorAccountId, role, encryptionMode) };
}

/** The same still-active lookup for admitted work that holds only its Machine binding. */
export async function readActiveMachineAdmissionInTx(tx: Tx, input: MachineActor): Promise<SocketRpcMachineAdmissionContextV1 | null> {
    const row = await readMachineAdmissionFactsInTx(tx, input);
    return row ? projectActiveMachineAdmissionFromFacts(tx, row, input.actorAccountId) : null;
}
function resolveMachineRpcRequiredRole(input: Readonly<{
    method: string; owned: boolean; requiredRole: MachineAccessRoleV1; actionId?: string;
}>): MachineAccessRoleV1 | null {
    const policy = resolveMachineRpcRoutePolicy(input.method).sharedMachineAccess;
    if (policy === 'custodian_only' && !input.owned) return null;
    // Discovery/acquisition and Machine administration can share a transport.
    return policy === 'manage' || input.actionId === 'machines.capabilities.install'
        || input.actionId === 'machines.agents.uninstall' ? 'manage' : input.requiredRole;
}

export async function resolveEffectiveMachineAccessForMachinesInTx(tx: Tx, input: Readonly<{
    machineIds: readonly string[]; accountIds: readonly string[]; rpcMethod?: string;
}>): Promise<Map<string, Map<string, MachineAccessRoleV1 | null>>> {
    const result = new Map<string, Map<string, MachineAccessRoleV1 | null>>();
    const machineIds = [...new Set(input.machineIds)];
    if (machineIds.length === 0) return result;
    const graph = await readMachineRoleGraphForMachinesInTx(tx, machineIds, input.accountIds);
    const roles = projectMachineRoles(graph, input.accountIds);
    for (const machineId of machineIds) {
        const row = graph.get(machineId);
        result.set(machineId, new Map(input.accountIds.map(accountId => {
            const role = roles.get(machineId)?.get(accountId) ?? null;
            const required = input.rpcMethod && row ? resolveMachineRpcRequiredRole({ method: input.rpcMethod,
                owned: row.accountId === accountId, requiredRole: 'use' }) : 'use';
            return [accountId, required !== null && (required !== 'manage' || role === 'manage') ? role : null] as const;
        })));
    }
    return result;
}

/** Workload authority is the explicit Source principal, never a member's personal share. */
export async function resolveMachinePrincipalAccessForMachinesInTx(tx: Tx, input: Readonly<{
    machineIds: readonly string[]; principal: Extract<PrincipalRefV1, { kind: 'account' | 'team' }>;
}>): Promise<Map<string, MachineAccessRoleV1 | null>> {
    const principal = input.principal;
    if (principal.kind === 'account') {
        const access = await resolveEffectiveMachineAccessForMachinesInTx(tx, { machineIds: input.machineIds, accountIds: [principal.accountId] });
        return new Map([...access].map(([id, roles]) => [id, roles.get(principal.accountId) ?? null]));
    }
    const rows: Parameters<typeof readMachineRoleGraphInTx>[1][number][] = [];
    for (const ids of portableQueryChunks({ values: [...new Set(input.machineIds)], bindingsPerValue: 1, fixedBindings: 9 })) {
        const loaded = await tx.machine.findMany({ where: { id: { in: [...ids] } }, select: withMachineContentSelect(MACHINE_PERMISSION_FACTS_SELECT) }).then(decodeMachineStoredContent);
        rows.push(...loaded.map(row => ({ ...row, ...projectResourceGrantRows(row.grants) })));
    }
    const roles = projectMachineTeamRoles(await readMachineRoleGraphInTx(tx, rows, []), principal.teamId);
    return new Map(input.machineIds.map(id => [id, roles.get(id) ?? null]));
}
/** The current structural audience per Machine includes each original custodian, irrespective of key delivery. */
export async function resolveCurrentMachinesRecipientAccountIdsInTx(
    tx: Tx,
    machineIds: readonly string[],
): Promise<ReadonlyMap<string, string[]>> {
    return readMachineAudienceAccountIdsForMachinesInTx(tx, machineIds);
}

/** The current structural audience includes the original custodian, irrespective of key delivery. */
export async function resolveCurrentMachineRecipientAccountIdsInTx(tx: Tx, machineId: string, custodianAccountId?: string): Promise<string[]> {
    if (custodianAccountId !== undefined) {
        return readMachineAudienceAccountIdsInTx(tx, machineId, custodianAccountId);
    }
    return (await resolveCurrentMachinesRecipientAccountIdsInTx(tx, [machineId])).get(machineId) ?? [];
}
export async function listMachineCandidatesInTx(
    tx: Tx,
    actorAccountId: string,
    options: Readonly<{ includeRevokedOwned?: boolean; sharedWithTeamId?: string }> = {},
): Promise<string[]> {
    if (options.sharedWithTeamId) {
        return [...(await listScopedTeamMachineCandidatesInTx(tx, actorAccountId, options.sharedWithTeamId)).keys()];
    }
    const owned = await tx.machine.findMany({
        where: { accountId: actorAccountId, ...(options.includeRevokedOwned ? {} : { revokedAt: null }) },
        select: { id: true },
    });
    const direct = await tx.machineGrant.findMany({
        where: { principalKind: 'account', accountId: actorAccountId },
        select: { machineId: true },
    });
    const memberships = await tx.teamMembership.findMany({
        where: { accountId: actorAccountId },
        select: { teamId: true },
    });
    const groupMemberships = await tx.teamGroupMembership.findMany({
        where: { teamMembership: { accountId: actorAccountId } },
        select: { teamGroupId: true },
    });
    const teams: { machineId: string }[] = [];
    for (const ids of portableQueryChunks({ values: memberships.map(member => member.teamId), bindingsPerValue: 1, fixedBindings: 1 })) {
        teams.push(...await tx.machineGrant.findMany({ where: { principalKind: 'team', teamId: { in: [...ids] } }, select: { machineId: true } }));
    }
    const groups: { machineId: string }[] = [];
    for (const ids of portableQueryChunks({ values: groupMemberships.map(member => member.teamGroupId), bindingsPerValue: 1, fixedBindings: 1 })) {
        groups.push(...await tx.machineGrant.findMany({ where: { principalKind: 'group', teamGroupId: { in: [...ids] } }, select: { machineId: true } }));
    }
    return expandMachineIdsWithManagedGuestsInTx(tx,
        [...owned.map(row => row.id), ...direct.map(row => row.machineId), ...teams.map(row => row.machineId), ...groups.map(row => row.machineId)]);
}

/** Preserve the qualifying grant arms, including inherited controller access, for scoped rows. */
export async function listScopedTeamMachineCandidatesInTx(tx: Tx, actorAccountId: string, teamId: string): Promise<Map<string, ResourceTeamShareScopeV1>> {
    const grants = resourceGrantArmWheres(actorAccountId, teamId);
    // The Team's grants admit nobody below a member. A Machine's own owner sees what they shared here in any role, a Guest too.
    const ownShare = { machine: { accountId: actorAccountId } };
    const ownTeam = { id: teamId, memberships: { some: { ...EFFECTIVE_TEAM_MEMBERSHIP_WHERE, accountId: actorAccountId } } };
    const teams = await tx.machineGrant.findMany({ where: { principalKind: 'team',
        OR: [grants.team, { ...ownShare, team: ownTeam }] }, select: { machineId: true } });
    const groups = await tx.machineGrant.findMany({ where: { principalKind: 'group',
        OR: [grants.group, { ...ownShare, teamGroup: { team: ownTeam } }] }, select: { machineId: true } });
    // One edge read covers both arms; each arm keeps its own closure.
    const teamRoots = teams.map(row => row.machineId);
    const groupRoots = groups.map(row => row.machineId);
    const edges = await readManagedGuestEdgesInTx(tx, [...teamRoots, ...groupRoots]);
    const teamIds = closeOverManagedGuests(teamRoots, edges);
    const groupIds = closeOverManagedGuests(groupRoots, edges);
    const team = new Set(teamIds);
    const group = new Set(groupIds);
    return new Map([...new Set([...teamIds, ...groupIds])].sort().map(id => [id,
        resourceTeamShareScopeV1({ team: team.has(id), group: group.has(id) })!]));
}

/** The Machine list's candidate/role owners, with no content, keys or native probes. */
export async function countScopedTeamMachinesInTx(tx: Tx, params: Readonly<{
    actorAccountId: string; sharedWithTeamId: string;
}>): Promise<Readonly<{ ok: true; count: number }>> {
    const candidates = await listMachineCandidatesInTx(tx, params.actorAccountId, params);
    const roles = await resolveEffectiveMachineAccessForMachinesInTx(tx, {
        machineIds: candidates, accountIds: [params.actorAccountId],
    });
    const machineIds = candidates.filter(id => roles.get(id)?.get(params.actorAccountId));
    let count = 0;
    for (const ids of portableQueryChunks({ values: machineIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        count += await tx.machine.count({ where: { id: { in: [...ids] }, kind: 'persistent', revokedAt: null } });
    }
    return { ok: true, count };
}

function resourceMode(row: Readonly<{ account: Parameters<typeof resolveEffectiveAccountEncryptionModeFromAccountRow>[0] }>): 'plain' | 'e2ee' | null {
    const mode = resolveEffectiveAccountEncryptionModeFromAccountRow(row.account);
    return mode.status === 'ready' ? mode.mode : null;
}
function resolveMachineModeCheckValue(
    text: string | null,
    bytes: Uint8Array | null | undefined,
    mode: 'plain' | 'e2ee',
): string | Uint8Array | undefined {
    if (text === null) return undefined;
    if (!(bytes instanceof Uint8Array)) return text;
    // Bare ciphertext (`text === ''`) decodes via encodeBase64(bytes) -> decodeBase64 === bytes.
    // Inspect the raw stored bytes directly in e2ee mode before any base64/UTF-8/JSON work.
    if (mode === 'e2ee' && text === '') return bytes;
    // Canonical encrypted JSON/workflow shells always start with non-plain base64 bytes ('t','e' -> 0xB5 or 'h','a' -> 0x85).
    if (mode === 'e2ee' && (
        text === '{"t":"encrypted","c":""}'
        || text === 'happier.workflow.v1:'
        || text === '{"t":"encrypted","c":"happier.workflow.v1:"}'
    )) return text;
    return decodeStoredText(text, bytes);
}

export function resourceContentMatchesMode(
    row: Pick<MachineFacts, 'metadata' | 'metadataBytes' | 'daemonState' | 'daemonStateBytes' | 'dataEncryptionKey'>,
    mode: 'plain' | 'e2ee',
): boolean {
    const metadata = resolveMachineModeCheckValue(row.metadata, row.metadataBytes, mode);
    const daemonState = resolveMachineModeCheckValue(row.daemonState, row.daemonStateBytes, mode);
    return metadata !== undefined && machineStoredContentMatchesAccountMode({
        mode, metadata, storedRead: true,
        ...(daemonState === undefined ? {} : { daemonState }),
        dataEncryptionKey: row.dataEncryptionKey,
    }) && (mode === 'plain' || row.dataEncryptionKey === null || parseEncryptedDataKeyEnvelopeV1(row.dataEncryptionKey) !== null);
}
const DAEMON_STATE_PUBLICATION_SELECT = {
    id: true, accountId: true, kind: true, active: true, lastActiveAt: true,
    installationId: true, revokedAt: true, replacedByMachineId: true,
    metadata: true, metadataVersion: true, daemonState: true, daemonStateVersion: true, dataEncryptionKey: true,
    account: { select: { status: true, encryptionMode: true } },
} as const;

/** A publishing daemon must own the Machine. Active custody already grants Manage. */
export async function readDaemonStatePublicationMachineInTx(tx: Tx, input: MachineActor) {
    const machine = await tx.machine.findUnique({
        where: { id: input.machineId, accountId: input.actorAccountId },
        select: withMachineContentSelect(DAEMON_STATE_PUBLICATION_SELECT),
    }).then(decodeMachineStoredContent);
    if (!machine || !machine.installationId || classifyMachineAvailabilityState(machine) !== 'available') return null;
    const encryptionMode = resourceMode(machine);
    if (!encryptionMode || !resourceContentMatchesMode(machine, encryptionMode)) return null;
    if (readMachineCustodianRole(machine, input.actorAccountId)) return { machine, encryptionMode };

    // An Account without direct Manage can still have an inherited role on a managed guest.
    const facts = await readMachineAdmissionFactsInTx(tx, input);
    if (!facts || facts.accountId !== input.actorAccountId) return null;
    const admission = await resolveMachineAdmissionFromFactsInTx(tx, facts, input);
    return admission.kind === 'admitted' ? { machine: facts, encryptionMode: admission.encryptionMode } : null;
}

function safePlainContent(row: Pick<MachineFacts, 'metadata' | 'metadataBytes' | 'daemonState' | 'daemonStateBytes'>): boolean {
    try {
        const metadata = row.metadataBytes instanceof Uint8Array ? decodeStoredText(row.metadata, row.metadataBytes) : row.metadata;
        const daemonState = row.daemonState === null ? null
            : row.daemonStateBytes instanceof Uint8Array ? decodeStoredText(row.daemonState, row.daemonStateBytes) : row.daemonState;
        return isMachinePublishedContentSafeV1({ metadata: decodePlainMachineStoredContent(metadata),
            daemonState: daemonState === null ? null : decodePlainMachineStoredContent(daemonState) });
    } catch { return false; }
}
async function readRecipientAccessMaterialInTx(tx: Tx, actorAccountId: string, machineIds: readonly string[]) {
    const recipient = await tx.account.findUnique({ where: { id: actorAccountId }, select: RECIPIENT_READINESS_SELECT });
    const readiness = recipient ? deriveAccountRecipientEnvelopeReadinessFromRow(recipient) : null;
    const envelopes = new Map<string, MachineKeyEnvelope>();
    if (readiness?.status === 'available' || recipient?.encryptionMode === 'e2ee') {
        // Recipient equality and the portable Prisma OFFSET accompany the ID set.
        for (const ids of portableQueryChunks({ values: machineIds, bindingsPerValue: 1, fixedBindings: 2 })) {
            const rows = await tx.machineKeyEnvelope.findMany({ where: { machineId: { in: [...ids] }, recipientAccountId: actorAccountId } });
            for (const row of rows) envelopes.set(row.machineId, row);
        }
    }
    const recipients = await readMachineEnvelopeRecipientBindingsInTx(tx, [...envelopes.values()]);
    const currentRecipient: CurrentAccountResourceRecipient | undefined = recipients.get(actorAccountId);
    return { recipient, readiness, envelopes, currentRecipient };
}

async function readMachineEnvelopeRecipientBindingsInTx(tx: Tx, envelopes: readonly MachineKeyEnvelope[]) {
    return readCurrentAccountResourceRecipientsInTx(tx, envelopes.flatMap(envelope =>
        readEncryptedDataKeyEnvelopeV1Tag(envelope.encryptedDataKey) === ENCRYPTED_DATA_KEY_OTHER_TAG
            ? [envelope.recipientAccountId] : []));
}

/** Read the existing key tuples for exact admitted Machine/recipient pairs in sets. */
async function readRecipientAccessMaterialsInTx(tx: Tx, targets: readonly MachineActor[]) {
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const materials = new Map<string, Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>>();
    const recipientIds = [...new Set(targets.map(target => target.actorAccountId))];
    const recipients: NonNullable<Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>['recipient']>[] = [];
    if (recipientIds.length > 0 && dialect === 'postgres') {
        const fields = Object.keys(RECIPIENT_READINESS_SELECT).map(field => `"${field}"`).join(', ');
        recipients.push(...await tx.$queryRawUnsafe<typeof recipients>(`SELECT ${fields} FROM "Account" WHERE "id" = ANY($1::text[])`, recipientIds));
    } else for (const ids of portableQueryChunks({ values: recipientIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        recipients.push(...await tx.account.findMany({ where: { id: { in: [...ids] } }, select: RECIPIENT_READINESS_SELECT }));
    }
    for (const recipient of recipients) materials.set(recipient.id, { recipient,
        readiness: deriveAccountRecipientEnvelopeReadinessFromRow(recipient), envelopes: new Map(), currentRecipient: undefined });
    for (const accountId of recipientIds) if (!materials.has(accountId)) materials.set(accountId, { recipient: null, readiness: null, envelopes: new Map(), currentRecipient: undefined });
    const envelopeIds = [...new Map(targets
        .filter(target => {
            const material = materials.get(target.actorAccountId);
            return material?.readiness?.status === 'available' || material?.recipient?.encryptionMode === 'e2ee';
        })
        .map(target => {
            const id = { machineId: target.machineId, recipientAccountId: target.actorAccountId };
            return [JSON.stringify(id), id];
        })).values()];
    const envelopes: MachineKeyEnvelope[] = [];
    if (envelopeIds.length > 0 && dialect === 'postgres') {
        envelopes.push(...await tx.$queryRawUnsafe<MachineKeyEnvelope[]>(
            `SELECT e.* FROM "MachineKeyEnvelope" e
             JOIN jsonb_to_recordset($1::jsonb) AS requested("machineId" text, "recipientAccountId" text)
             ON e."machineId" = requested."machineId" AND e."recipientAccountId" = requested."recipientAccountId"`, JSON.stringify(envelopeIds)));
    } else for (const ids of portableQueryChunks({ values: envelopeIds, bindingsPerValue: 2, fixedBindings: 1 })) {
        envelopes.push(...await tx.machineKeyEnvelope.findMany({ where: { OR: [...ids] } }));
    }
    for (const envelope of envelopes) {
        materials.get(envelope.recipientAccountId)?.envelopes.set(envelope.machineId, envelope);
    }
    const currentRecipients = await readMachineEnvelopeRecipientBindingsInTx(tx, envelopes);
    for (const [id, currentRecipient] of currentRecipients) {
        const material = materials.get(id);
        if (material) material.currentRecipient = currentRecipient;
    }
    return materials;
}

type MachineGrantFacts = Pick<MachinePermissionFacts, 'grants' | 'accountGrants' | 'teamGrants' | 'groupGrants'>;
type MachineAdmissionRow = MachineResourceFacts & MachineGrantFacts;
type MachineAccessFactInput = Pick<MachineResourceFacts,
    'id' | 'kind' | 'accountId' | 'accessClass' | 'installationId' | 'active' | 'lastActiveAt' | 'revokedAt' | 'replacedByMachineId'
    | 'metadata' | 'metadataBytes' | 'daemonState' | 'daemonStateBytes' | 'dataEncryptionKey'
    | 'account' | 'managedResource'> & MachineGrantFacts;

async function accessFromFactsInTx(tx: Tx, row: MachineAccessFactInput, actorAccountId: string,
    material?: Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>,
    resolvedRole?: MachineAccessRoleV1 | null,
    storedContentMatchesByMachine?: Map<MachineAccessFactInput, boolean>,
    directGrantRole?: MachineAccessRoleV1 | null): Promise<MachineAccessFacts | null> {
    let role = resolvedRole === undefined ? (await machineRolesInTx(tx, [row], [actorAccountId])).get(row.id)?.get(actorAccountId) ?? null : resolvedRole;
    if (!role) return null;
    const owned = row.accountId === actorAccountId;
    if (!owned && classifyMachineAvailabilityState(row) !== 'available') return null;
    const encryptionMode = resourceMode(row);
    if (encryptionMode === null) return null;
    if (!owned && requiresDirectMachineContentGrant(encryptionMode)) {
        const directRole = directGrantRole === undefined ? buildDirectGrantRoles(contributions(row)).get(actorAccountId) : directGrantRole;
        if (!directRole) return { custodianAccountId: row.accountId, role, encryptionMode, accessState: 'refused',
            reason: MACHINE_OWNER_SHARE_REQUIRED, canPrepareKeys: false, installationId: row.installationId, owned };
        role = directRole;
    }
    const storedContentMatchesMode = storedContentMatchesByMachine?.get(row) ?? resourceContentMatchesMode(row, encryptionMode);
    storedContentMatchesByMachine?.set(row, storedContentMatchesMode);
    let accessState: MachineAccessFacts['accessState'] = storedContentMatchesMode ? 'ready' : 'refused';
    let reason: MachineAccessRefusalCode | null = accessState === 'refused' ? 'encryption_material_unavailable' : null;
    let canPrepareKeys = false;
    if (accessState === 'ready' && !owned && encryptionMode === 'plain' && !safePlainContent(row)) {
        accessState = 'refused'; reason = 'content_unpublished';
    }
    if (accessState === 'ready' && !owned && encryptionMode === 'e2ee') {
        const { readiness, envelopes, currentRecipient } = material ?? await readRecipientAccessMaterialInTx(tx, actorAccountId, [row.id]);
        if (readiness?.status === 'unavailable' && readiness.reason === 'plain_account') {
            accessState = 'refused'; reason = 'recipient_encryption_incompatible';
        } else {
            const callerKey = row.dataEncryptionKey && readiness
                ? readMachineRecipientEnvelope(envelopes.get(row.id) ?? null, computeMachineOwnerEnvelopeFingerprintV1(row.dataEncryptionKey),
                    () => readiness, currentRecipient, true)
                : null;
            if (callerKey) accessState = 'ready';
            else if (readiness?.status === 'available' || currentRecipient) {
                accessState = 'key_pending'; reason = 'recipient_key_pending'; canPrepareKeys = true;
            } else {
                accessState = 'key_pending'; reason = 'encryption_material_unavailable';
            }
        }
    }
    return { custodianAccountId: row.accountId, role, encryptionMode, accessState, reason, canPrepareKeys,
        installationId: row.installationId, owned };
}

async function accessFromFactsForActorsInTx(tx: Tx, row: MachineFacts, accountIds: readonly string[],
    roles: ReadonlyMap<string, MachineAccessRoleV1 | null> | undefined,
    postSources?: ReturnType<typeof contributions>): Promise<Map<string, MachineAccessFacts | null>> {
    const encryptionMode = resourceMode(row);
    const direct = requiresDirectMachineContentGrant(encryptionMode)
        ? buildDirectGrantRoles(postSources ?? contributions(row)) : undefined;
    const recipients = accountIds.filter(accountId => accountId !== row.accountId && (direct ?? roles)?.get(accountId));
    const contentMatches = new Map<MachineFacts, boolean>();
    if (recipients.length > 0 && classifyMachineAvailabilityState(row) === 'available' && encryptionMode === 'e2ee') {
        contentMatches.set(row, resourceContentMatchesMode(row, 'e2ee'));
    }
    const materials = contentMatches.get(row) === true
        ? await readRecipientAccessMaterialsInTx(tx, recipients.map(actorAccountId => ({ actorAccountId, machineId: row.id })))
        : undefined;
    const states = new Map<string, MachineAccessFacts | null>();
    for (const accountId of accountIds) {
        states.set(accountId, await accessFromFactsInTx(tx, row, accountId, materials?.get(accountId),
            roles?.get(accountId) ?? null, contentMatches, direct ? direct.get(accountId) ?? null : undefined));
    }
    return states;
}

function grantReadiness(states: readonly (MachineAccessFacts | null)[]) {
    return { readiness: states.some(state => state?.accessState === 'refused') ? 'refused' as const
        : states.some(state => state?.accessState === 'key_pending') ? 'key_pending' as const : 'ready' as const,
        canPrepareKeys: states.some(state => state?.canPrepareKeys === true) };
}
/** Share one current Machine/grant graph while keeping recipient readiness actor-specific. */
export async function resolveMachineAccessForActorsInTx(tx: Tx, input: Readonly<{
    machineId: string; actorAccountIds: readonly string[];
}>): Promise<Map<string, MachineAccessFacts | null>> {
    const actorAccountIds = [...new Set(input.actorAccountIds)];
    if (actorAccountIds.length === 0) return new Map();
    const row = await readFactsInTx(tx, input.machineId, actorAccountIds.length === 1 ? actorAccountIds[0] : undefined);
    if (!row) return new Map(actorAccountIds.map(accountId => [accountId, null]));
    const roles = (await machineRolesInTx(tx, [row], actorAccountIds)).get(row.id);
    if (actorAccountIds.length === 1) {
        const [accountId] = actorAccountIds;
        const access = await accessFromFactsInTx(tx, row, accountId, undefined, roles?.get(accountId) ?? null);
        return new Map([[accountId, access]]);
    }
    return accessFromFactsForActorsInTx(tx, row, actorAccountIds, roles);
}
export async function resolveMachineAccessInTx(tx: Tx, input: MachineActor): Promise<MachineAccessFacts | null> {
    const access = await resolveMachineAccessForActorsInTx(tx, { machineId: input.machineId, actorAccountIds: [input.actorAccountId] });
    return access.get(input.actorAccountId) ?? null;
}
export async function resolveMachineAccessFromFactsInTx(
    tx: Tx,
    row: MachineAdmissionFacts | null,
    actorAccountId: string,
): Promise<MachineAccessFacts | null> {
    if (!row) return null;
    const facts = { ...row, ...projectResourceGrantRows(row.grants) };
    const roles = (await machineRolesInTx(tx, [facts], [actorAccountId])).get(facts.id);
    return accessFromFactsInTx(tx, facts, actorAccountId, undefined, roles?.get(actorAccountId) ?? null);
}
export async function resolveMachineAccess(input: MachineActor) { return inReadSnapshot(tx => resolveMachineAccessInTx(tx, input)); }
export async function readAccessibleMachineAccessInTx(tx: Tx, input: MachineActor): Promise<AccessibleMachineAccessV1 | null> {
    const openings = await readAccessibleMachineOpeningsInTx(tx, {
        actorAccountId: input.actorAccountId, machineIds: [input.machineId],
        contentProjection: 'accessOnly', includeManagedWakeAvailability: false,
    });
    return openings.get(input.machineId)?.access ?? null;
}
/** Opening material is caller-specific; the separate C40 Machine write basis owns CAS identity. */
export async function readMachineDataKeyForCallerInTx(tx: Tx, input: MachineActor): Promise<Uint8Array<ArrayBuffer> | null> {
    const openings = await readAccessibleMachineOpeningsInTx(tx, {
        actorAccountId: input.actorAccountId, machineIds: [input.machineId],
        contentProjection: 'accessOnly', includeManagedWakeAvailability: false,
    });
    const opening = openings.get(input.machineId);
    return opening?.access.accessState === 'ready' ? opening.callerDataEncryptionKey : null;
}
export type RequesterStartSelection = Readonly<{
    placement: ReturnType<typeof readSessionStartOnMachine>;
    effectiveAccessClass: MachineAccessClassV1 | null;
    /** The person's API key, Agent or program started it, so their sign-in stays with them. */
    startsWithoutSignIn?: true;
}>;
type RequesterStartAdmission = MachineAdmission & Readonly<{ requesterStart?: RequesterStartSelection }>;

type RequesterStartInput = Readonly<{ kind: 'session'; signIn: 'account' | 'terminal' | 'api_token'; startsWithoutSignIn?: true }>
    | Readonly<{ kind: 'workflow_review'; custodianAccountId: string }>
    /** A background Run request whose sender seals what an encrypted Account's Run needs. */
    | Readonly<{ kind: 'background_run' }>
    /** An Automation's due Run: the computer keeps the sign-in and the sealed Workflow its person saved there. */
    | Readonly<{ kind: 'kept_workflow' }>
    | Readonly<{ kind: 'signed'; custodianAccountId: string; installationId: string; placement: 'full' | 'scoped' }>;

export interface MachineAdmissionInput extends MachineActor, Partial<MachineOperationRequesterContext> {
    /** Provided only by a verified ingress on a new Machine-driving admission. */
    driveCallerMachineId?: MachineDriveCaller;
    requiredRole?: MachineAccessRoleV1;
    requireOnline?: boolean;
    observeOffline?: true;
    retainDisconnectedDiagnostic?: boolean;
    rpcMethod?: string;
    /** Reviewed composite effects retain role custody while checking their actual operation. */
    operationRpcMethod?: string;
    actionId?: string;
    sessionSpawnAdmission?: ApiTokenSessionSpawnAdmissionV1;
    /** Trusted ingress evidence. The effective class for fresh work is decided here. */
    requesterStart?: RequesterStartInput;
    /** Forwarded only by verified signed Action ingress from its public source scope. */
    externalSessionCloud?: true;
    /** The same ingress found the request to ask only for the requester's own notification channels. */
    notificationChannelOptions?: boolean;
}
/** Workflow ownership predates installation identity and published Machine content.
 * Preserve those owned records; shared execution still consumes strict admission.
 * Occurrence preparation owns whether a reversibly replaced assignment is frozen.
 */
export type WorkflowMachineAdmission = Exclude<MachineAdmission, { kind: 'admitted' }>
    | (Omit<Extract<MachineAdmission, { kind: 'admitted' }>, 'installationId'> & {
        installationId: string | null;
        availability: 'available' | 'replaced';
    });
type WorkflowMachineAdmissionInput = MachineActor & Pick<MachineAdmissionInput, 'requesterStart'> & Readonly<{ purpose: 'workflow' }>;
export function resolveMachineAdmissionInTx(tx: Tx, input: MachineAdmissionInput & WorkflowMachineAdmissionInput): Promise<WorkflowMachineAdmission>;
export function resolveMachineAdmissionInTx(
    tx: Tx, input: MachineAdmissionInput & Readonly<{ driveCallerMachineId?: undefined }>,
): Promise<Exclude<RequesterStartAdmission, { kind: 'denied'; code: 'machine_reach_denied' }>>;
export function resolveMachineAdmissionInTx(tx: Tx, input: MachineAdmissionInput): Promise<RequesterStartAdmission>;
export async function resolveMachineAdmissionInTx(tx: Tx, input: MachineAdmissionInput & Readonly<{ purpose?: 'workflow' }>): Promise<RequesterStartAdmission | WorkflowMachineAdmission> {
    const { admissions } = await resolveMachineAdmissionsCoreInTx(tx, { ...input, machineIds: [input.machineId] });
    return admissions.get(input.machineId)!;
}

/** Request-local facts serve namespace selection and the single admission decision. */
export async function readMachineAdmissionFactsInTx(tx: Tx, input: MachineActor): Promise<MachineAdmissionFacts | null> {
    const rows = await readMachineFactsInTx(tx, input.actorAccountId, [input.machineId]);
    return rows.get(input.machineId) ?? null;
}

/** Ownership decides the role without reading unrelated foreign grant graphs. */
async function readMachineFactsInTx(
    tx: Tx,
    actorAccountId: string,
    machineIds: readonly string[],
    decodeContent = true,
): Promise<ReadonlyMap<string, MachineAdmissionFacts & MachineStoredContentBytesFields>> {
    const rows: MachineResourceFacts[] = [];
    for (const ids of portableQueryChunks({ values: [...new Set(machineIds)], bindingsPerValue: 1, fixedBindings: 3 })) {
        const loaded = await tx.machine.findMany({ where: { id: { in: [...ids] } }, select: withMachineContentSelect(MACHINE_RESOURCE_FACTS_SELECT) });
        rows.push(...(decodeContent ? decodeMachineStoredContent(loaded) : loaded));
    }
    const result = new Map<string, MachineAdmissionFacts & MachineStoredContentBytesFields>();
    for (const row of rows) if (row.accountId === actorAccountId) {
        // Account status, mode, content, installation and lifecycle still reach
        // the same admission policy. Grants cannot change an owner's role.
        result.set(row.id, { ...row, grants: [] });
    }
    const foreignIds = rows.filter(row => row.accountId !== actorAccountId).map(row => row.id);
    if (foreignIds.length > 0) {
        if (typeof tx.machineGrant?.findMany === 'function') {
            const grantSelection = machineAccessGrantRelationsSelect(actorAccountId).grants;
            const grantsByMachineId = new Map<string, MachineAdmissionFacts['grants']>();
            for (const ids of portableQueryChunks({ values: foreignIds, bindingsPerValue: 1, fixedBindings: 15 })) {
                const grants = await tx.machineGrant.findMany({
                    where: { ...grantSelection.where, machineId: { in: [...ids] } },
                    select: { ...grantSelection.select, machineId: true },
                });
                for (const grant of grants) {
                    const { machineId, ...grantFacts } = grant;
                    const list = grantsByMachineId.get(machineId);
                    if (list) list.push(grantFacts);
                    else grantsByMachineId.set(machineId, [grantFacts]);
                }
            }
            for (const row of rows) if (row.accountId !== actorAccountId) {
                result.set(row.id, { ...row, grants: grantsByMachineId.get(row.id) ?? [] });
            }
        } else {
            for (const ids of portableQueryChunks({ values: foreignIds, bindingsPerValue: 1, fixedBindings: 15 })) {
                const loadedForeign = await tx.machine.findMany({ where: { id: { in: [...ids] } }, select: withMachineContentSelect(buildMachineAdmissionFactsSelect(actorAccountId)) });
                const foreignRows = decodeContent ? decodeMachineStoredContent(loadedForeign) : loadedForeign;
                for (const row of foreignRows) result.set(row.id, row);
            }
        }
    }
    return result;
}

interface AccessibleMachineOpening<TMachine = MachineOpeningBaseRow> {
    machine: TMachine & Pick<MachineSerializationRow, 'managedWakeAvailability'>;
    access: AccessibleMachineAccessV1;
    owned: boolean;
    callerDataEncryptionKey: Uint8Array<ArrayBuffer> | null;
    accessClass?: MachineAccessClassV1;
    recipientWorkPending?: boolean;
    recipientWorkCursor?: number;
}

function finalizeOpeningMachineContent<T extends Readonly<{
    metadata: string;
    metadataBytes?: Uint8Array | null;
    daemonState: string | null;
    daemonStateBytes?: Uint8Array | null;
}>>(
    row: T,
    decodeMetadata: boolean,
    decodeDaemonState: boolean,
): Omit<T, 'metadataBytes' | 'daemonStateBytes'> {
    if (!('metadataBytes' in row) && !('daemonStateBytes' in row)) return row;
    const { metadataBytes, daemonStateBytes, ...out } = row;
    if (decodeMetadata && metadataBytes instanceof Uint8Array && typeof out.metadata === 'string') {
        (out as { metadata: string }).metadata = decodeStoredText(out.metadata, metadataBytes);
    }
    if (decodeDaemonState && daemonStateBytes instanceof Uint8Array && (typeof out.daemonState === 'string' || out.daemonState === null)) {
        (out as { daemonState: string | null }).daemonState = decodeStoredText(out.daemonState, daemonStateBytes);
    }
    return out;
}

type ReadAccessibleMachineOpeningsCommonInput = Readonly<{
    actorAccountId: string; machineIds: readonly string[];
    includeRecipientWork?: true | 'owned';
    includeManagedWakeAvailability?: false;
    includeInstallationRecipient?: true;
    includeInstallationKeySelfBinding?: true;
    includePresenceTransitions?: boolean;
    includeAccessClass?: boolean;
    compactRevoked?: boolean;
    daemonStateScope?: 'active';
    discovery?: Readonly<{ includeRevoked: boolean; persistentOnly: boolean }>;
    /** Host-verified finite admission; does not waive mode or recipient-envelope readiness. */
    admission?: SocketRpcMachineAdmissionContextV1;
}>;

/** Acquire row material and its opening together; callers never reacquire admitted content. */
/** Caller-openable key from one access derivation: the custodian's envelope or the caller's current recipient envelope. */
function callerDataEncryptionKeyFromFacts(row: Pick<MachineFacts, 'id' | 'dataEncryptionKey'>, facts: MachineAccessFacts,
    material: Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>> | undefined): Uint8Array<ArrayBuffer> | null {
    const key = facts.owned ? row.dataEncryptionKey
        : facts.accessState === 'ready' && facts.encryptionMode === 'e2ee' ? material?.envelopes.get(row.id)?.encryptedDataKey : null;
    return key ? new Uint8Array(key) : null;
}
export function readAccessibleMachineOpeningsInTx(tx: Tx, input: ReadAccessibleMachineOpeningsCommonInput & Readonly<{
    contentProjection: 'accessOnly';
}>): Promise<ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningAccessRow>>>;
export function readAccessibleMachineOpeningsInTx(tx: Tx, input: ReadAccessibleMachineOpeningsCommonInput & Readonly<{
    contentProjection: 'hostFacts';
}>): Promise<ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningHostFactsRow>>>;
export function readAccessibleMachineOpeningsInTx(tx: Tx, input: ReadAccessibleMachineOpeningsCommonInput & Readonly<{
    contentProjection: 'apiTokenBootstrap';
}>): Promise<ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningApiTokenBootstrapRow>>>;
export function readAccessibleMachineOpeningsInTx(tx: Tx, input: ReadAccessibleMachineOpeningsCommonInput & Readonly<{
    contentProjection?: 'full' | 'actionBootstrap' | 'none';
}>): Promise<ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningBaseRow>>>;
export async function readAccessibleMachineOpeningsInTx(tx: Tx, input: ReadAccessibleMachineOpeningsCommonInput & Readonly<{
    contentProjection?: 'full' | 'accessOnly' | 'hostFacts' | 'apiTokenBootstrap' | 'actionBootstrap' | 'none';
}>): Promise<ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningBaseRow | MachineOpeningAccessRow | MachineOpeningHostFactsRow | MachineOpeningApiTokenBootstrapRow>>> {
    const result = new Map<string, AccessibleMachineOpening<MachineOpeningQueryRow>>();
    if (input.machineIds.length === 0) return result;
    const discoveryWhere = input.discovery ? {
        ...(input.discovery.includeRevoked ? {} : { revokedAt: null }),
        ...(input.discovery.persistentOnly ? persistentMachineWhere : {}),
    } : {};
    const projection = input.contentProjection ?? 'full';
    const baseSelect = projection === 'accessOnly'
        ? MACHINE_OPENING_ACCESS_SELECT
        : projection === 'hostFacts'
            ? MACHINE_OPENING_HOST_FACTS_SELECT
            : projection === 'apiTokenBootstrap'
                ? MACHINE_OPENING_API_TOKEN_BOOTSTRAP_SELECT
                : projection === 'actionBootstrap'
                    ? MACHINE_OPENING_ACTION_BOOTSTRAP_SELECT
                    : input.includePresenceTransitions === false
                        ? MACHINE_OPENING_WITHOUT_PRESENCE_SELECT
                        : MACHINE_OPENING_BASE_SELECT;
    // An owner's grants cannot change their role; read base Machine rows first
    // and load grants only for foreign Machines when role resolution is needed.
    const machineSelect = { ...baseSelect,
        ...(projection === 'actionBootstrap' && input.includePresenceTransitions === true ? { presenceTransitions: true } as const : {}),
        ...(input.includeInstallationKeySelfBinding ? { installationKeySelfBindingV1: true } as const : {}),
        ...(input.includeInstallationRecipient ? { installationXWingPublicKey: true, installationXWingKeySignature: true, installationBinding: true } as const : {}) };
    const baseRows: MachineOpeningQueryRow[] = [];
    for (const ids of portableQueryChunks({ values: [...new Set(input.machineIds)], bindingsPerValue: 1,
        fixedBindings: input.discovery?.persistentOnly ? 4 : 3 })) {
        baseRows.push(...await tx.machine.findMany({
            where: { id: { in: [...ids] }, ...discoveryWhere },
            select: withMachineContentSelect(machineSelect),
        }) as unknown as MachineOpeningQueryRow[]);
    }
    const foreignIds = input.admission
        ? []
        : baseRows.filter(row => row.accountId !== input.actorAccountId).map(row => row.id);
    const grantsByMachineId = new Map<string, MachineOpeningStorageRow['grants']>();
    const fallbackForeignById = new Map<string, MachineOpeningStorageRow>();
    if (foreignIds.length > 0) {
        if (typeof tx.machineGrant?.findMany === 'function') {
            const grantSelection = machineAccessGrantRelationsSelect(input.actorAccountId).grants;
            for (const ids of portableQueryChunks({ values: foreignIds, bindingsPerValue: 1, fixedBindings: 15 })) {
                const grants = await tx.machineGrant.findMany({
                    where: { ...grantSelection.where, machineId: { in: [...ids] } },
                    select: { ...grantSelection.select, machineId: true },
                });
                for (const grant of grants) {
                    const { machineId, ...grantFacts } = grant;
                    const list = grantsByMachineId.get(machineId);
                    if (list) list.push(grantFacts);
                    else grantsByMachineId.set(machineId, [grantFacts]);
                }
            }
        } else {
            const actorFacts = buildMachineAdmissionFactsSelect(input.actorAccountId);
            for (const ids of portableQueryChunks({ values: foreignIds, bindingsPerValue: 1,
                fixedBindings: input.discovery?.persistentOnly ? 16 : 15 })) {
                const foreignRows = await tx.machine.findMany({
                    where: { id: { in: [...ids] }, ...discoveryWhere },
                    select: withMachineContentSelect({ ...machineSelect, grants: actorFacts.grants }),
                }) as unknown as MachineOpeningStorageRow[];
                for (const foreignRow of foreignRows) fallbackForeignById.set(foreignRow.id, foreignRow);
            }
        }
    }
    const rows: MachineOpeningRow[] = baseRows.map(baseRow => {
        const storageRow: MachineOpeningStorageRow = fallbackForeignById.get(baseRow.id)
            ?? { ...baseRow, grants: grantsByMachineId.get(baseRow.id) ?? [] };
        return { ...storageRow, ...projectResourceGrantRows(storageRow.grants) };
    });
    const foreignEncryptedIds = rows.filter(row => row.accountId !== input.actorAccountId && resourceMode(row) === 'e2ee').map(row => row.id);
    const material = foreignEncryptedIds.length > 0
        ? await readRecipientAccessMaterialInTx(tx, input.actorAccountId, foreignEncryptedIds) : undefined;
    const graph = input.admission ? undefined : await readMachineRoleGraphInTx(tx, rows, [input.actorAccountId]);
    const sources = graph && input.includeAccessClass
        ? new Map([...graph].map(([id, row]) => [id, contributions(row)]))
        : undefined;
    const roles = graph ? projectMachineRoles(graph, [input.actorAccountId], sources) : undefined;
    const accessClasses = graph && roles && sources
        ? projectEffectiveMachineAccessClasses(graph, roles, sources)
        : undefined;
    for (const row of rows) {
        const admission = input.admission;
        if (admission && (admission.actorAccountId !== input.actorAccountId || admission.machineId !== row.id
            || admission.custodianAccountId !== row.accountId || admission.installationId !== row.installationId
            || admission.encryptionMode !== resourceMode(row))) continue;
        const facts = await accessFromFactsInTx(tx, row, input.actorAccountId, material,
            admission?.role ?? roles?.get(row.id)?.get(input.actorAccountId) ?? null, undefined, admission?.role);
        if (!facts) continue;
        const key = callerDataEncryptionKeyFromFacts(row, facts, material);
        const accessClass = accessClasses?.get(row.id)?.get(input.actorAccountId);
        result.set(row.id, {
            machine: row,
            access: { custodian: { accountId: row.accountId, displayName: resolveAccountDisplayLabelV1(row.account) ?? '' },
                role: facts.role, resourceMode: facts.encryptionMode, accessState: facts.accessState,
                ...(facts.accessState !== 'ready' && facts.reason ? { reason: facts.reason } : {}) },
            owned: facts.owned,
            callerDataEncryptionKey: key,
            ...(accessClass ? { accessClass } : {}),
        });
    }
    if (input.includeManagedWakeAvailability !== false) {
        for (const machine of await withManagedWakeAvailabilityInTx(tx, [...result.values()].map(opening => opening.machine), rows)) {
            const opening = result.get(machine.id);
            if (opening) opening.machine = machine;
        }
    }
    const managed = input.includeRecipientWork ? [...result.values()].filter(opening => (input.includeRecipientWork !== 'owned' || opening.owned)
        && opening.access.role === 'manage'
        && opening.access.resourceMode === 'e2ee' && opening.access.accessState === 'ready'
        && classifyMachineAvailabilityState(opening.machine) === 'available') : [];
    if (managed.length > 0) {
        const recipientWork = await readMachineRecipientWorkSummariesInTx(tx, { actorAccountId: input.actorAccountId,
            ownerFingerprints: new Map(managed.map(({ machine }) => [machine.id, machine.dataEncryptionKey
                ? computeMachineOwnerEnvelopeFingerprintV1(machine.dataEncryptionKey) : null])) });
        for (const opening of managed) {
            const work = recipientWork.get(opening.machine.id);
            opening.recipientWorkPending = work?.pending ?? false;
            opening.recipientWorkCursor = work?.cursor ?? 0;
        }
    }
    const omitAllBodies = projection !== 'full';
    for (const opening of result.values()) {
        const row = opening.machine;
        const compactRevokedRow = input.compactRevoked === true && row.revokedAt !== null && !opening.recipientWorkPending;
        const decodeMetadata = !omitAllBodies && !compactRevokedRow;
        const decodeDaemonState = decodeMetadata
            && !(input.daemonStateScope === 'active' && !row.active && !opening.recipientWorkPending);
        opening.machine = finalizeOpeningMachineContent(row, decodeMetadata, decodeDaemonState);
    }
    return result as ReadonlyMap<string, AccessibleMachineOpening<MachineOpeningBaseRow | MachineOpeningAccessRow | MachineOpeningHostFactsRow | MachineOpeningApiTokenBootstrapRow>>;
}

type MachineAdmissionsInput = Omit<MachineAdmissionInput, 'machineId'> & Readonly<{ machineIds: readonly string[] }>;
/** Mixed-requester placement reads share one graph and recipient-material acquisition. */
export async function resolveMachineTargetAdmissionsInTx(tx: Tx, targets: readonly MachineAdmissionInput[]): Promise<readonly MachineAdmission[]> {
    if (targets.length === 0) return [];
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const machineIds = [...new Set(targets.map(target => target.machineId))];
    const rows: MachineResourceFacts[] = [];
    if (dialect === 'postgres') {
        const accountFields = Object.keys(MACHINE_RESOURCE_FACTS_SELECT.account.select)
            .flatMap(field => [`'${field}'`, `a."${field}"`]).join(', ');
        const managedFields = Object.keys(MACHINE_RESOURCE_FACTS_SELECT.managedResource.select)
            .flatMap(field => [`'${field}'`, `managed."${field}"`]).join(', ');
        rows.push(...await tx.$queryRawUnsafe<MachineResourceFacts[]>(
            `SELECT ${MACHINE_RESOURCE_FACTS_PG_SELECT_SQL}, jsonb_build_object(${accountFields}) AS "account",
             CASE WHEN managed."id" IS NULL THEN NULL ELSE jsonb_build_object(${managedFields}) END AS "managedResource"
             FROM "Machine" m JOIN "Account" a ON a."id" = m."accountId"
             LEFT JOIN "ManagedMachine" managed ON managed."enrolledMachineId" = m."id"
             WHERE m."id" = ANY($1::text[])`, machineIds));
    } else for (const ids of portableQueryChunks({ values: machineIds, bindingsPerValue: 1, fixedBindings: 3 })) {
        rows.push(...await tx.machine.findMany({ where: { id: { in: [...ids] } }, select: withMachineContentSelect(MACHINE_RESOURCE_FACTS_SELECT) }));
    }
    const accountIds = [...new Set(targets.map(target => target.actorAccountId))];
    const graph = await readMachineRoleGraphForMachinesInTx(tx, machineIds, accountIds);
    const roles = projectMachineRoles(graph, accountIds);
    // Encrypted Machines also need the grants themselves, not only the role they lead to.
    const facts = new Map(rows.flatMap(row => {
        const permission = graph.get(row.id);
        return permission ? [[row.id, { ...permission, ...row }] as const] : [];
    }));
    const encrypted = targets.filter(target => {
        const row = facts.get(target.machineId);
        return row && row.accountId !== target.actorAccountId && resourceMode(row) === 'e2ee'
            && roles.get(row.id)?.get(target.actorAccountId);
    });
    const materials = await readRecipientAccessMaterialsInTx(tx, encrypted);
    // The captured Machine content is the same for every requester in this batch.
    const storedContentMatchesByMachine = new Map<MachineAccessFactInput, boolean>();
    const admissions: MachineAdmission[] = [];
    for (const target of targets) admissions.push(await machineAdmissionFromFactsWithRoleInTx(tx, facts.get(target.machineId) ?? null,
        target, roles.get(target.machineId)?.get(target.actorAccountId) ?? null, materials.get(target.actorAccountId), storedContentMatchesByMachine));
    return admissions;
}

export type MachineAdmissionWithIrohEndpoint = Readonly<{
    admission: MachineAdmission;
    irohEndpointAuthority: MachineIrohEndpointAuthorityV1 | null;
}>;

/** Set-oriented default-use admission; point and batch readers share every policy decision. */
export function resolveMachineAdmissionsInTx(tx: Tx, input: MachineAdmissionsInput & Readonly<{ purpose: 'workflow' }>): Promise<ReadonlyMap<string, WorkflowMachineAdmission>>;
export function resolveMachineAdmissionsInTx(tx: Tx, input: MachineAdmissionsInput): Promise<ReadonlyMap<string, MachineAdmission>>;
export async function resolveMachineAdmissionsInTx(tx: Tx, input: MachineAdmissionsInput & Readonly<{ purpose?: 'workflow' }>): Promise<ReadonlyMap<string, RequesterStartAdmission | WorkflowMachineAdmission>> {
    const { admissions } = await resolveMachineAdmissionsCoreInTx(tx, input);
    return admissions;
}

/**
 * Single-pass principal custody + actor admission for a set of Machines.
 * Avoids running `resolveMachinePrincipalAccessForMachinesInTx` and `resolveMachineAdmissionsInTx`
 * as two separate Machine + grant/role-graph query waves.
 */
export async function resolveMachineAdmissionsWithPrincipalAccessInTx(
    tx: Tx,
    input: MachineAdmissionsInput & Readonly<{
        principal: Extract<PrincipalRefV1, { kind: 'account' | 'team' }>;
    }>,
): Promise<Readonly<{
    principalAccess: Map<string, MachineAccessRoleV1 | null>;
    admissions: Map<string, MachineAdmission>;
}>> {
    const machineIds = [...new Set(input.machineIds)];
    if (machineIds.length === 0) {
        return { principalAccess: new Map(), admissions: new Map() };
    }
    const { principal, actorAccountId } = input;
    const sameAccountOwner = principal.kind === 'account' && principal.accountId === actorAccountId;

    let byId: Map<string, MachineFacts>;
    if (sameAccountOwner) {
        const stored = await readMachineFactsInTx(tx, actorAccountId, machineIds, false);
        byId = new Map([...stored].map(([id, row]) => [id, { ...row, ...projectResourceGrantRows(row.grants) }]));
    } else {
        const rows: MachineResourceFacts[] = [];
        for (const ids of portableQueryChunks({ values: machineIds, bindingsPerValue: 1, fixedBindings: 3 })) {
            rows.push(...await tx.machine.findMany({
                where: { id: { in: [...ids] } },
                select: withMachineContentSelect(MACHINE_RESOURCE_FACTS_SELECT),
            }));
        }
        const grantsByMachineId = new Map<string, MachineAdmissionFacts['grants']>();
        const fallbackById = new Map<string, MachineAdmissionFacts & MachineStoredContentBytesFields>();
        const loadedIds = rows.map(row => row.id);
        if (loadedIds.length > 0) {
            if (typeof tx.machineGrant?.findMany === 'function') {
                const grantSelection = machineAccessGrantRelationsSelect().grants;
                for (const ids of portableQueryChunks({ values: loadedIds, bindingsPerValue: 1, fixedBindings: 15 })) {
                    const grants = await tx.machineGrant.findMany({
                        where: { ...grantSelection.where, machineId: { in: [...ids] } },
                        select: { ...grantSelection.select, machineId: true },
                    });
                    for (const grant of grants) {
                        const { machineId, ...grantFacts } = grant;
                        const list = grantsByMachineId.get(machineId);
                        if (list) list.push(grantFacts);
                        else grantsByMachineId.set(machineId, [grantFacts]);
                    }
                }
            } else {
                for (const ids of portableQueryChunks({ values: loadedIds, bindingsPerValue: 1, fixedBindings: 15 })) {
                    const fullRows = await tx.machine.findMany({
                        where: { id: { in: [...ids] } },
                        select: withMachineContentSelect(MACHINE_ACCESS_FACTS_SELECT),
                    });
                    for (const row of fullRows) fallbackById.set(row.id, row);
                }
            }
        }
        byId = new Map(rows.map(row => {
            const fullRow = fallbackById.get(row.id) ?? { ...row, grants: grantsByMachineId.get(row.id) ?? [] };
            return [row.id, { ...fullRow, ...projectResourceGrantRows(fullRow.grants) }] as const;
        }));
    }

    const roleAccountIds = principal.kind === 'account' && principal.accountId !== actorAccountId
        ? [actorAccountId, principal.accountId]
        : [actorAccountId];
    const graph = await readMachineRoleGraphInTx(tx, [...byId.values()], sameAccountOwner ? [actorAccountId] : []);
    const accountRoles = projectMachineRoles(graph, roleAccountIds);

    const principalAccess = principal.kind === 'team'
        ? (() => {
            const teamRoles = projectMachineTeamRoles(graph, principal.teamId);
            return new Map(machineIds.map(id => [id, teamRoles.get(id) ?? null]));
        })()
        : new Map(machineIds.map(id => [id, accountRoles.get(id)?.get(principal.accountId) ?? null]));

    if (machineIds.some(id => !principalAccess.get(id))) {
        return { principalAccess, admissions: new Map() };
    }

    const foreignEncryptedIds = [...byId.values()].filter(row => row.accountId !== actorAccountId
        && accountRoles.get(row.id)?.get(actorAccountId) && resourceMode(row) === 'e2ee').map(row => row.id);
    const material = foreignEncryptedIds.length > 0
        ? await readRecipientAccessMaterialInTx(tx, actorAccountId, foreignEncryptedIds) : undefined;
    const admissions = new Map<string, MachineAdmission>();
    for (const machineId of machineIds) {
        admissions.set(machineId, await machineAdmissionFromFactsWithRoleInTx(
            tx,
            byId.get(machineId) ?? null,
            { ...input, machineId },
            accountRoles.get(machineId)?.get(actorAccountId) ?? null,
            material,
        ));
    }
    return { principalAccess, admissions };
}

/** Batch admission + current Iroh endpoint authority from the same single Machine row read. */
export async function resolveMachineAdmissionsWithIrohEndpointsInTx(
    tx: Tx,
    input: MachineAdmissionsInput,
): Promise<ReadonlyMap<string, MachineAdmissionWithIrohEndpoint>> {
    const { admissions, byId } = await resolveMachineAdmissionsCoreInTx(tx, input);
    const result = new Map<string, MachineAdmissionWithIrohEndpoint>();
    for (const [machineId, admission] of admissions) {
        const row = byId.get(machineId) ?? null;
        const irohEndpointAuthority = row && classifyMachineAvailabilityState(row) === 'available'
            ? readMachineIrohEndpointAuthorityV1({
                capabilities: row.operationProtocolCapabilities,
                revision: row.operationProtocolCapabilitiesRevision,
            })
            : null;
        result.set(machineId, { admission: admission as MachineAdmission, irohEndpointAuthority });
    }
    return result;
}

async function resolveMachineAdmissionsFromFactsByIdInTx(
    tx: Tx,
    byId: ReadonlyMap<string, MachineFacts>,
    machineIds: readonly string[],
    input: MachineAdmissionsInput & Readonly<{ purpose?: 'workflow' }>,
): Promise<Map<string, RequesterStartAdmission | WorkflowMachineAdmission>> {
    const driveCallerMachineId = input.driveCallerMachineId;
    const driveReach = driveCallerMachineId === undefined ? undefined
        : await readEffectiveMachineDriveReachInTx(tx, driveCallerMachineId);
    const restrictedTargets = driveReach && driveCallerMachineId !== undefined
        ? await readRestrictedDriveTargetsInTx(tx, driveReach, driveCallerMachineId, machineIds) : undefined;
    const roles = await machineRolesInTx(tx, [...byId.values()], [input.actorAccountId]);
    const foreignEncryptedIds = [...byId.values()].filter(row => row.accountId !== input.actorAccountId
        && roles.get(row.id)?.get(input.actorAccountId) && resourceMode(row) === 'e2ee').map(row => row.id);
    const material = foreignEncryptedIds.length > 0
        ? await readRecipientAccessMaterialInTx(tx, input.actorAccountId, foreignEncryptedIds) : undefined;
    const admissions = new Map<string, RequesterStartAdmission | WorkflowMachineAdmission>();
    for (const machineId of machineIds) {
        const reachDenial = driveReach && driveCallerMachineId !== undefined
            ? projectMachineDriveReachDenial(driveReach, driveCallerMachineId, machineId, restrictedTargets) : null;
        admissions.set(machineId, reachDenial ?? await machineAdmissionFromFactsWithRoleInTx(tx, byId.get(machineId) ?? null,
            { ...input, machineId }, roles.get(machineId)?.get(input.actorAccountId) ?? null, material));
    }
    return admissions;
}

async function resolveMachineAdmissionsCoreInTx(
    tx: Tx,
    input: MachineAdmissionsInput & Readonly<{ purpose?: 'workflow' }>,
): Promise<Readonly<{
    admissions: Map<string, RequesterStartAdmission | WorkflowMachineAdmission>;
    byId: Map<string, MachineFacts>;
}>> {
    const machineIds = [...new Set(input.machineIds)];
    if (machineIds.length === 0) return { admissions: new Map(), byId: new Map() };
    const stored = await readMachineFactsInTx(tx, input.actorAccountId, machineIds, false);
    const byId = new Map([...stored].map(([id, row]) => [id, { ...row, ...projectResourceGrantRows(row.grants) }]));
    const admissions = await resolveMachineAdmissionsFromFactsByIdInTx(tx, byId, machineIds, input);
    return { admissions, byId };
}

export function resolveMachineAdmissionsFromFactsInTx(tx: Tx, rows: readonly MachineAdmissionFacts[], input: MachineAdmissionsInput & Readonly<{ purpose: 'workflow' }>): Promise<ReadonlyMap<string, WorkflowMachineAdmission>>;
export function resolveMachineAdmissionsFromFactsInTx(tx: Tx, rows: readonly MachineAdmissionFacts[], input: MachineAdmissionsInput): Promise<ReadonlyMap<string, MachineAdmission>>;
export async function resolveMachineAdmissionsFromFactsInTx(tx: Tx, rows: readonly MachineAdmissionFacts[], input: MachineAdmissionsInput & Readonly<{ purpose?: 'workflow' }>): Promise<ReadonlyMap<string, RequesterStartAdmission | WorkflowMachineAdmission>> {
    const machineIds = [...new Set(input.machineIds)];
    if (machineIds.length === 0) return new Map();
    const byId = new Map(rows.map(row => [row.id, { ...row, ...projectResourceGrantRows(row.grants) }] as const));
    return resolveMachineAdmissionsFromFactsByIdInTx(tx, byId, machineIds, input);
}

type MachineAdmissionsForActorsInput = Omit<MachineAdmissionInput, 'actorAccountId'> & Readonly<{
    actorAccountIds: readonly string[];
}>;

/** Share one Machine/grant graph, recipient key read, and PQ account read across multiple actors. */
export function resolveMachineAdmissionsForActorsFromFactsInTx(
    tx: Tx,
    row: MachineAdmissionFacts | null,
    input: MachineAdmissionsForActorsInput & Readonly<{ purpose: 'workflow' }>,
): Promise<ReadonlyMap<string, WorkflowMachineAdmission>>;
export function resolveMachineAdmissionsForActorsFromFactsInTx(
    tx: Tx,
    row: MachineAdmissionFacts | null,
    input: MachineAdmissionsForActorsInput,
): Promise<ReadonlyMap<string, RequesterStartAdmission>>;
export async function resolveMachineAdmissionsForActorsFromFactsInTx(
    tx: Tx,
    row: MachineAdmissionFacts | null,
    input: MachineAdmissionsForActorsInput & Readonly<{ purpose?: 'workflow' }>,
): Promise<ReadonlyMap<string, RequesterStartAdmission | WorkflowMachineAdmission>> {
    const actorAccountIds = [...new Set(input.actorAccountIds)];
    if (actorAccountIds.length === 0) return new Map();
    if (input.driveCallerMachineId !== undefined) {
        const denied = await readMachineDriveRefusalInTx(tx, {
            callerMachineId: input.driveCallerMachineId,
            targetMachineId: input.machineId,
        });
        if (denied) return new Map(actorAccountIds.map(actorAccountId => [actorAccountId, denied]));
    }
    if (!row) {
        return new Map(actorAccountIds.map(actorAccountId => [actorAccountId, { kind: 'denied', code: 'access_denied' }]));
    }
    const facts: MachineFacts = { ...row, ...projectResourceGrantRows(row.grants) };
    const roles = (await machineRolesInTx(tx, [facts], actorAccountIds)).get(facts.id);
    const foreignRoleActors = actorAccountIds.filter(actorAccountId => actorAccountId !== facts.accountId && roles?.get(actorAccountId));
    const storedContentMatchesByMachine = new Map<MachineAccessFactInput, boolean>();
    let materials: Awaited<ReturnType<typeof readRecipientAccessMaterialsInTx>> | undefined;
    let postQuantumAccountsById: Map<string, Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>> | undefined;
    const encryptionMode = resourceMode(facts);
    if (foreignRoleActors.length > 0 && classifyMachineAvailabilityState(facts) === 'available' && encryptionMode !== null) {
        const contentMatches = resourceContentMatchesMode(facts, encryptionMode);
        storedContentMatchesByMachine.set(facts, contentMatches);
        if (contentMatches) {
            if (encryptionMode === 'e2ee') {
                materials = await readRecipientAccessMaterialsInTx(
                    tx,
                    foreignRoleActors.map(actorAccountId => ({ actorAccountId, machineId: facts.id })),
                );
            }
            if (
                facts.installationId
                && (input.purpose === 'workflow'
                    || input.actionId !== undefined
                    || input.rpcMethod !== undefined
                    || input.operationRpcMethod !== undefined
                    || input.requesterStart !== undefined)
            ) {
                postQuantumAccountsById = new Map();
                for (const ids of portableQueryChunks({ values: foreignRoleActors, bindingsPerValue: 1, fixedBindings: 2 })) {
                    const accounts = await tx.account.findMany({
                        where: { id: { in: [...ids] } },
                        select: { id: true, ...postQuantumAccountSelect },
                    });
                    for (const account of accounts) postQuantumAccountsById.set(account.id, account);
                }
            }
        }
    }
    // One read answers for everybody whose kept schedule asks for Full access.
    const accessClassesByActor = input.requesterStart?.kind === 'kept_workflow' && facts.accessClass === 'full'
        && [...postQuantumAccountsById?.values() ?? []].some(isPostQuantumAccount)
        ? (await readEffectiveMachineAccessClassesInTx(tx, [facts.id], foreignRoleActors)).get(facts.id) ?? new Map<string, MachineAccessClassV1>()
        : undefined;
    const admissions = new Map<string, RequesterStartAdmission | WorkflowMachineAdmission>();
    for (const actorAccountId of actorAccountIds) {
        admissions.set(actorAccountId, await machineAdmissionFromFactsWithRoleInTx(
            tx,
            facts,
            { ...input, actorAccountId },
            roles?.get(actorAccountId) ?? null,
            materials?.get(actorAccountId),
            storedContentMatchesByMachine,
            postQuantumAccountsById,
            accessClassesByActor,
        ));
    }
    return admissions;
}

export function resolveMachineAdmissionFromFactsInTx(tx: Tx, row: MachineAdmissionFacts | null, input: WorkflowMachineAdmissionInput): Promise<WorkflowMachineAdmission>;
export function resolveMachineAdmissionFromFactsInTx(tx: Tx, row: MachineAdmissionFacts | null, input: MachineAdmissionInput): Promise<MachineAdmission>;
export async function resolveMachineAdmissionFromFactsInTx(tx: Tx, row: MachineAdmissionFacts | null, input: MachineAdmissionInput & Readonly<{ purpose?: 'workflow' }>): Promise<RequesterStartAdmission | WorkflowMachineAdmission> {
    if (input.driveCallerMachineId !== undefined) {
        const denied = await readMachineDriveRefusalInTx(tx, {
            callerMachineId: input.driveCallerMachineId, targetMachineId: input.machineId,
        });
        if (denied) return denied;
    }
    return machineAdmissionFromFactsWithRoleInTx(tx, row ? { ...row, ...projectResourceGrantRows(row.grants) } : null, input);
}
function machineAdmissionFromFactsWithRoleInTx(tx: Tx, row: MachineAdmissionRow | null,
    input: MachineAdmissionInput & Readonly<{ purpose?: never }>, role?: MachineAccessRoleV1 | null,
    material?: Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>,
    storedContentMatchesByMachine?: Map<MachineAccessFactInput, boolean>,
    postQuantumAccountsById?: ReadonlyMap<string, Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>>,
    accessClassesByActor?: ReadonlyMap<string, MachineAccessClassV1>): Promise<RequesterStartAdmission>;
function machineAdmissionFromFactsWithRoleInTx(tx: Tx, row: MachineAdmissionRow | null,
    input: MachineAdmissionInput & Readonly<{ purpose?: 'workflow' }>, role?: MachineAccessRoleV1 | null,
    material?: Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>,
    storedContentMatchesByMachine?: Map<MachineAccessFactInput, boolean>,
    postQuantumAccountsById?: ReadonlyMap<string, Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>>,
    accessClassesByActor?: ReadonlyMap<string, MachineAccessClassV1>): Promise<RequesterStartAdmission | WorkflowMachineAdmission>;
async function machineAdmissionFromFactsWithRoleInTx(tx: Tx, row: MachineAdmissionRow | null,
    input: MachineAdmissionInput & Readonly<{ purpose?: 'workflow' }>, role?: MachineAccessRoleV1 | null,
    material?: Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>,
    storedContentMatchesByMachine?: Map<MachineAccessFactInput, boolean>,
    postQuantumAccountsById?: ReadonlyMap<string, Prisma.AccountGetPayload<{ select: typeof postQuantumAccountSelect }>>,
    accessClassesByActor?: ReadonlyMap<string, MachineAccessClassV1>): Promise<RequesterStartAdmission | WorkflowMachineAdmission> {
    const access = row && await accessFromFactsInTx(tx, row, input.actorAccountId, material, role, storedContentMatchesByMachine);
    if (!row || !access) return { kind: 'denied', code: 'access_denied' };
    if (input.purpose === 'workflow' && access.owned) {
        const availability = classifyMachineAvailabilityState(row);
        if (availability !== 'available' && availability !== 'replaced') return { kind: 'denied', code: 'machine_unavailable' };
        return { kind: 'admitted', actorAccountId: input.actorAccountId, custodianAccountId: row.accountId,
            machineId: row.id, installationId: row.installationId, role: access.role, encryptionMode: access.encryptionMode,
            availability };
    }
    if (access.accessState === 'refused' && (access.reason === 'encryption_material_unavailable' || access.reason === MACHINE_OWNER_SHARE_REQUIRED)) {
        return { kind: 'denied', code: access.reason };
    }
    const availability = classifyMachineAvailabilityState(row);
    if (availability === 'revoked') return { kind: 'denied', code: 'machine_unavailable',
        diagnostic: { reason: 'machine_revoked', requiredFact: 'machine_registration', remedy: 'register_machine' } };
    if (availability === 'replaced') return { kind: 'denied', code: 'machine_unavailable',
        diagnostic: { reason: 'machine_replaced', requiredFact: 'current_machine', remedy: 'select_current_machine' } };
    if (!row.installationId) return { kind: 'denied', code: 'machine_unavailable',
        diagnostic: { reason: 'machine_installation_missing', requiredFact: 'machine_installation', remedy: 'register_machine' } };
    // A template creates the same requester-owned Session as ordinary New Session.
    // Keep its signed root while consuming the existing spawn role/isolation policy.
    const operationActionId = input.actionId === 'template.instantiate' ? 'session.spawn_new' : input.actionId;
    const spawnSetup = input.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && input.sessionSpawnAdmission?.machineSetupRequested === true;
    let requiredRole = spawnSetup ? 'manage' : input.requiredRole ?? 'use';
    const runtimeAction = RuntimeActionIdV1Schema.safeParse(input.actionId);
    const browserAction = runtimeAction.success && isBrowserRuntimeActionId(runtimeAction.data);
    if (input.actionId && requiredMachineRoleForBrowserAction(input.actionId) === 'manage') requiredRole = 'manage';
    let method = input.rpcMethod;
    // A signed requester own-work Action (its spec declares it: Session create/open/fork/message,
    // the requester's own MCP server Test) is admitted with Use under the owner ruling of
    // 2026-11-23 ~15:10Z; its domain owner and the receiving daemon's placement owner decide
    // whose Session or server it is and where it may run. Its private raw RPC stays custodian-only.
    // Read admission for catalog Actions, including private phases reached only by a verified continuation.
    const operationAction = operationActionId === undefined ? null : ActionIdSchema.safeParse(operationActionId);
    const declaredAdmission = operationAction?.success === true
        ? getActionSpec(operationAction.data).originalExecution?.machineAdmission : undefined;
    if (declaredAdmission === 'custodian_only' && !access.owned) return { kind: 'denied', code: 'custodian_only' };
    const start = input.requesterStart;
    const backgroundRun = start?.kind === 'background_run' && input.actionId !== undefined
        && isBackgroundRunRequestV1(input.actionId) && method === undefined && input.operationRpcMethod === undefined;
    const requesterActionIngress = declaredAdmission === 'requester_own_work' || backgroundRun
        || !method && (declaredAdmission === 'requester_use' || declaredAdmission === 'requester_manage'
            || input.externalSessionCloud === true || input.notificationChannelOptions === true);
    if (!method && declaredAdmission === 'requester_manage') requiredRole = 'manage';
    if (input.actionId && !method) {
        const actionId = SignedRootActionIdSchema.safeParse(input.actionId);
        const spec = actionId.success ? getActionSpec(actionId.data) : null;
        // Session creation/resume uses admitted requester custody at the Action ingress.
        // Its private raw RPC binding remains custodian-only when requested directly.
        // Publication reads/prepare consume the same selected private profile as
        // upload. Reuse its Manage policy for admission, not an RPC binding.
        method = Object.hasOwn(PluginPublicationActionOutputSchemas, input.actionId) ? RPC_METHODS.DAEMON_NPM_REGISTRY_PROFILES_MUTATE
            : Object.hasOwn(NpmRegistryProfileActionOutputSchemasV1, input.actionId)
            ? spec?.sideEffectClass === 'read' ? RPC_METHODS.DAEMON_NPM_REGISTRY_PROFILES_GET
                : RPC_METHODS.DAEMON_NPM_REGISTRY_PROFILES_MUTATE
            : runtimeAction.success && isComputerRuntimeActionId(runtimeAction.data)
            ? RPC_METHODS.DAEMON_COMPUTER_PERSONAL_ACTION_EXECUTE
            : requesterActionIngress ? undefined : isProviderActionIdV1(input.actionId)
            ? resolveProviderActionRpcRouteV1(input.actionId)?.method
            : spec?.bindings?.rpcMethod ?? readProjectExecutionOutputMachineAdmissionMethodV1(input.actionId)
                ?? readSessionOperationGetRpcMethodV1(input.actionId, input.sessionActionOrigin)
                ?? readRetainedSessionActionRpcMethodV1(input.actionId);
        // Runtime Browser Actions use the signed Action executor rather than a
        // raw RPC binding. Its role owner above and the receiver's profile owner
        // govern guest access; absence of a raw binding is not a custody refusal.
        const deploymentRoot = isDeploymentActionIdV1(input.actionId);
        if (!method && !access.owned && !requesterActionIngress && !browserAction && !deploymentRoot) {
            return { kind: 'denied', code: 'unsupported_operation' };
        }
        // A grantee runs deployment roots with Manage. Use keeps only a stored,
        // Manage-approved definition, whose exact contents the receiving host admits.
        if (deploymentRoot && !method && !access.owned && !isStoredDeploymentExecutionActionIdV1(input.actionId)) requiredRole = 'manage';
    }
    // Both the public Action and its native custody transport enter this one
    // admission owner. Inspect the actual child method even when the caller
    // carries an already reviewed role instead of a raw RPC policy.
    const custodyMethod = input.operationRpcMethod ?? method;
    const custodyMethodAction = custodyMethod ? ActionIdSchema.safeParse(custodyMethod) : null;
    const custodyMethodActionId = custodyMethodAction?.success ? custodyMethodAction.data
        : custodyMethod ? resolveMachineRpcRoutePolicy(custodyMethod).actionSpecId : undefined;
    const requesterCustody = input.purpose === 'workflow'
        || [operationActionId, custodyMethodActionId].some(actionId => actionId !== undefined
            && readsAccountContentOnMachineV1(actionId))
        || custodyMethod !== undefined && isRequesterCustodyMachineRpcMethodV1(custodyMethod);
    const directSessionStart = start?.kind === 'session' && isScopedSessionStartActionIdV1(input.actionId) && custodyMethod === undefined;
    const ownRestrictedStart = access.owned && row.accessClass === 'restricted' && directSessionStart;
    const madeForOneRun = ownRestrictedStart && (await readMachineIdsMadeForOneRunInTx(tx, [row.id])).has(row.id);
    // A person's own direct start on a Machine that serves one Run is refused here, before any credential or spawn work.
    if (madeForOneRun) {
        return { kind: 'denied', code: 'unsupported_operation',
            diagnostic: { reason: 'machine_serves_run_only', requiredFact: 'admitted_run', remedy: 'start_from_run' } };
    }
    let requesterStart: RequesterStartAdmission['requesterStart'];
    const signedStart = start?.kind === 'signed' && start.custodianAccountId === row.accountId
        && start.installationId === row.installationId ? start : undefined;
    // An Account sign-in or the person's own API key can be placed on another person's installation; a paired terminal keeps custody checks.
    const startsWithoutSignIn = start?.kind === 'session' && (start.signIn === 'api_token' || start.startsWithoutSignIn === true);
    const accountSessionStart = start?.kind === 'session' && start.signIn === 'account' || startsWithoutSignIn;
    if ((!access.owned || ownRestrictedStart && accountSessionStart)
        && !signedStart && (requesterCustody || accountSessionStart || backgroundRun)) {
        const placedSessionStart = accountSessionStart && directSessionStart;
        const reviewedWorkflow = start?.kind === 'workflow_review' && start.custodianAccountId === row.accountId
            && input.actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
        if (placedSessionStart || reviewedWorkflow || backgroundRun) {
            const effectiveAccessClass = await resolveEffectiveMachineAccessClassInTx(tx, {
                machineId: row.id, actorAccountId: input.actorAccountId,
            });
            const account = postQuantumAccountsById?.get(input.actorAccountId)
                ?? await tx.account.findUniqueOrThrow({ where: { id: input.actorAccountId }, select: postQuantumAccountSelect });
            requesterStart = { effectiveAccessClass, ...(startsWithoutSignIn ? { startsWithoutSignIn } : {}), placement: readSessionStartOnMachine({
                requesterAccountId: input.actorAccountId, custodianAccountId: row.accountId, effectiveAccessClass,
                installationAccessClass: row.accessClass, postQuantumRequester: isPostQuantumAccount(account), bringsSignIn: reviewedWorkflow || backgroundRun, startsWithoutSignIn, madeForOneRun,
            }) };
            const denied = readRequesterEncryptionDenial(input.actorAccountId, row.accountId, account,
                placedSessionStart || requesterStart.placement === 'full');
            if (denied) return denied;
        } else {
            const account = postQuantumAccountsById?.get(input.actorAccountId)
                ?? await tx.account.findUniqueOrThrow({ where: { id: input.actorAccountId }, select: postQuantumAccountSelect });
            // Keeping a schedule there, and its due Runs, bring no Account key: the computer opens only that Workflow.
            const keptWorkflow = input.purpose === 'workflow' ? start?.kind === 'kept_workflow'
                : custodyMethod === RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY;
            const denied = readRequesterEncryptionDenial(input.actorAccountId, row.accountId, account,
                keptWorkflow && isPostQuantumAccount(account) && row.accessClass === 'full'
                && (accessClassesByActor ? accessClassesByActor.get(input.actorAccountId)
                    : await resolveEffectiveMachineAccessClassInTx(tx, { machineId: row.id, actorAccountId: input.actorAccountId })) === 'full');
            // A schedule was saved with Full access, so without it the access it needs has ended.
            if (denied) return start?.kind === 'kept_workflow' && isPostQuantumAccount(account) ? { kind: 'denied', code: 'access_denied' } : denied;
        }
    }
    if (method) {
        const rpcRole = resolveMachineRpcRequiredRole({ method, owned: access.owned, requiredRole, actionId: operationActionId });
        if (rpcRole === null) return { kind: 'denied', code: 'custodian_only' };
        requiredRole = rpcRole;
    }
    if (requiredRole === 'manage' && access.role !== 'manage') return { kind: 'denied', code: 'access_denied', requiredRole,
        ...(spawnSetup ? { diagnostic: { reason: 'machine_setup_requires_manage',
            requiredFact: 'machine_manage_role', remedy: 'request_machine_manage_access' } } : {}) };
    // Grants decide admission; liveness only follows it. A caller refused while the Machine
    // runs keeps that refusal while it is stopped, so "unavailable" never stands in for "refused".
    const onlineDiagnostic = readMachineOnlineAvailabilityDiagnostic(row, input.requireOnline || input.observeOffline);
    const disconnectedDiagnostic = onlineDiagnostic || input.retainDisconnectedDiagnostic
        ? readManagedMachineDisconnectedDiagnostic(row.managedResource?.observation) : undefined;
    if (input.requireOnline && onlineDiagnostic) return { kind: 'denied', code: 'machine_unavailable', diagnostic: disconnectedDiagnostic ?? onlineDiagnostic };
    if (!isMachineOperationSupportedForRequester({ actorAccountId: input.actorAccountId, machine: row,
        rpcMethod: input.operationRpcMethod ?? method, actionId: operationActionId,
        callerAuthority: input.callerAuthority, sessionActionOrigin: input.sessionActionOrigin,
        executionBinding: input.executionBinding })) {
        // A new connection must publish its own capabilities. Until then the
        // missing proof does not identify which version the installation is running.
        const offline = readMachineOnlineAvailabilityDiagnostic(row, true);
        return { kind: 'denied', code: 'machine_unavailable', diagnostic: offline
            ? readManagedMachineDisconnectedDiagnostic(row.managedResource?.observation) ?? offline
            : { reason: 'machine_operation_capability_unconfirmed', requiredFact: 'machine_operation_capability', remedy: 'reconnect_machine' } };
    }
    if (access.accessState === 'refused') return { kind: 'denied', code: access.reason ?? 'recipient_encryption_incompatible' };
    if (access.accessState !== 'ready') return { kind: 'denied', code: 'recipient_key_pending' };
    const admittedDisconnection = input.observeOffline ? disconnectedDiagnostic ?? onlineDiagnostic
        : input.retainDisconnectedDiagnostic ? disconnectedDiagnostic : undefined;
    return { kind: 'admitted', actorAccountId: input.actorAccountId, custodianAccountId: row.accountId,
        machineId: row.id, installationId: row.installationId, role: access.role, encryptionMode: access.encryptionMode,
        ...projectOwnerShareFacts(row, input.actorAccountId, access.role, access.encryptionMode),
        ...(requesterStart ? { requesterStart } : {}),
        ...(input.purpose === 'workflow' ? { availability: 'available' as const } : {}),
        ...(admittedDisconnection ? { disconnectedDiagnostic: admittedDisconnection } : {}) };
}
export async function resolveMachineAdmission(input: MachineAdmissionInput): Promise<MachineAdmission> { return inReadSnapshot(tx => resolveMachineAdmissionInTx(tx, input)); }
/**
 * Whether a denial's code may be shown to the requester. A plain `access_denied`
 * (no grant, a withdrawn grant, or a missing Machine) is returned before any
 * access is found, so it tells a requester nothing. `machine_unavailable` is
 * returned only after the actor's access was found (the Machine could not be
 * used, not "no access"), but its code is withheld here all the same; a
 * withdrawn grant always answers `access_denied`, never `machine_unavailable`.
 * Every other denial follows a found grant and may be shown.
 */
export function isMachineAdmissionDenialAfterAccess(denial: Extract<MachineAdmission, { kind: 'denied' }>): boolean {
    return denial.code === 'access_denied' ? denial.requiredRole === 'manage' : denial.code !== 'machine_unavailable';
}

export async function listMachineAccessGrantsInTx(tx: Tx, input: MachineActor & Readonly<{
    includeAccessClass?: boolean;
    includeGrantAccessClass?: boolean;
    requesterAccountIds?: readonly string[];
}>): Promise<MachineAccessGrantsListResultV1> {
    const row = await readFactsInTx(tx, input.machineId);
    if (!row) return refusal('access_denied');
    const graph = await readMachineRoleGraphInTx(tx, [row], []);
    const graphSources = new Map([...graph].map(([id, machine]) => [id, contributions(machine)]));
    const scoped = input.requesterAccountIds !== undefined;
    const candidates = [...new Set([input.actorAccountId, ...(input.requesterAccountIds ?? [...graph.values()].flatMap(machine =>
        [machine.accountId, ...(graphSources.get(machine.id) ?? []).flatMap(source => source.accountIds)]))])];
    const roles = projectMachineRoles(graph, candidates, graphSources);
    const classes = input.includeAccessClass || input.includeGrantAccessClass
        ? projectEffectiveMachineAccessClasses(graph, roles, graphSources).get(row.id) : undefined;
    const actorRole = roles.get(row.id)?.get(input.actorAccountId) ?? null;
    if (!actorRole) return refusal('access_denied');
    const owned = row.accountId === input.actorAccountId;
    if (!owned && classifyMachineAvailabilityState(row) !== 'available') return refusal('access_denied');
    const encryptionMode = resourceMode(row);
    if (encryptionMode === null) return refusal('access_denied');
    const sources = graphSources.get(row.id) ?? [];
    // Older class-aware clients only have editing controls for Team grants.
    const includeSourceClass = (source: typeof sources[number]) =>
        input.includeGrantAccessClass || (input.includeAccessClass && source.principal.kind === 'team');
    const directContentGrant = requiresDirectMachineContentGrant(encryptionMode);
    const direct = directContentGrant ? buildDirectGrantRoles(sources) : null;
    const canManage = actorRole === 'manage' && (owned || !direct || direct.get(input.actorAccountId) === 'manage');
    const custodian = { accountId: row.accountId, displayName: resolveAccountDisplayLabelV1(row.account) ?? '' };
    // The existing effective audience owns identity disclosure. This is only a
    // safe display projection for the custodian/Manage roster, never Session
    // content or another grant/summary audience decision.
    const currentRequesterAccountIds = canManage
        ? (input.requesterAccountIds ? [...new Set(input.requesterAccountIds)] : candidates)
            .filter(accountId => roles.get(row.id)?.get(accountId) != null)
        : [];
    const rosterRecipients = canManage && !scoped
        ? [...new Set(sources.flatMap(source => source.accountIds))].filter(accountId =>
            accountId !== row.accountId && accountId !== input.actorAccountId)
        : [];
    const storedContentMatches = new Map<MachineAccessFactInput, boolean>([[row, resourceContentMatchesMode(row, encryptionMode)]]);
    const needsEnvelopes = encryptionMode === 'e2ee'
        && storedContentMatches.get(row) === true
        && classifyMachineAvailabilityState(row) === 'available';
    const envelopeAccountIds = needsEnvelopes
        ? [...new Set([...(!owned ? [input.actorAccountId] : []), ...rosterRecipients])]
        : [];
    const allAccountIds = [...new Set([...currentRequesterAccountIds, ...envelopeAccountIds])];
    const currentRequesterAccountIdSet = new Set(currentRequesterAccountIds);
    const currentRequesterDisplayIdentities: Array<{ accountId: string; displayName: string }> | undefined = canManage ? [] : undefined;
    type AccountReadinessRow = NonNullable<Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>['recipient']>;
    const recipientAccountsById = new Map<string, AccountReadinessRow>();
    if (allAccountIds.length > 0) {
        if (envelopeAccountIds.length > 0) {
            const select = { ...ACCOUNT_DISPLAY_PROFILE_SELECT, ...RECIPIENT_READINESS_SELECT } as const;
            for (const ids of portableQueryChunks({ values: allAccountIds, bindingsPerValue: 1 })) {
                const accounts = await tx.account.findMany({ where: { id: { in: [...ids] } }, select });
                for (const account of accounts) {
                    recipientAccountsById.set(account.id, account);
                    if (currentRequesterDisplayIdentities && currentRequesterAccountIdSet.has(account.id)) {
                        currentRequesterDisplayIdentities.push({
                            accountId: account.id,
                            displayName: resolveAccountDisplayLabelV1(account) ?? '',
                        });
                    }
                }
            }
        } else {
            for (const ids of portableQueryChunks({ values: allAccountIds, bindingsPerValue: 1 })) {
                const accounts = await tx.account.findMany({ where: { id: { in: [...ids] } }, select: ACCOUNT_DISPLAY_PROFILE_SELECT });
                for (const account of accounts) {
                    if (currentRequesterDisplayIdentities && currentRequesterAccountIdSet.has(account.id)) {
                        currentRequesterDisplayIdentities.push({
                            accountId: account.id,
                            displayName: resolveAccountDisplayLabelV1(account) ?? '',
                        });
                    }
                }
            }
        }
    }
    const materials = new Map<string, Awaited<ReturnType<typeof readRecipientAccessMaterialInTx>>>();
    const readyEnvelopeAccountIds: string[] = [];
    for (const accountId of envelopeAccountIds) {
        const recipient = recipientAccountsById.get(accountId) ?? null;
        const readiness = recipient ? deriveAccountRecipientEnvelopeReadinessFromRow(recipient) : null;
        materials.set(accountId, { recipient, readiness, envelopes: new Map(), currentRecipient: undefined });
        if (readiness?.status === 'available' || recipient?.encryptionMode === 'e2ee') readyEnvelopeAccountIds.push(accountId);
    }
    const loadedEnvelopes: MachineKeyEnvelope[] = [];
    if (readyEnvelopeAccountIds.length > 0) {
        for (const ids of portableQueryChunks({ values: readyEnvelopeAccountIds, bindingsPerValue: 1, fixedBindings: 2 })) {
            const envelopes = await tx.machineKeyEnvelope.findMany({
                where: { machineId: row.id, recipientAccountId: { in: [...ids] } },
            });
            for (const envelope of envelopes) {
                loadedEnvelopes.push(envelope);
                materials.get(envelope.recipientAccountId)?.envelopes.set(envelope.machineId, envelope);
            }
        }
    }
    const currentRecipients = await readMachineEnvelopeRecipientBindingsInTx(tx, loadedEnvelopes);
    for (const [accountId, currentRecipient] of currentRecipients) {
        const material = materials.get(accountId);
        if (material) material.currentRecipient = currentRecipient;
    }
    const access = await accessFromFactsInTx(tx, row, input.actorAccountId, materials.get(input.actorAccountId), actorRole,
        storedContentMatches, direct ? direct.get(input.actorAccountId) ?? null : undefined);
    if (!access) return refusal('access_denied');
    const effectiveClass = classes?.get(input.actorAccountId) ?? null;
    const sessionStart = classes && readSessionStartOnMachine({ requesterAccountId: input.actorAccountId,
        custodianAccountId: row.accountId, effectiveAccessClass: effectiveClass, installationAccessClass: row.accessClass,
        madeForOneRun: owned && row.accessClass === 'restricted' && (await readMachineIdsMadeForOneRunInTx(tx, [row.id])).has(row.id),
        postQuantumRequester: !owned && effectiveClass !== 'restricted' && isPostQuantumAccount(
            await tx.account.findUniqueOrThrow({ where: { id: input.actorAccountId }, select: postQuantumAccountSelect })) });
    const displayNames = new Map(currentRequesterDisplayIdentities?.map(account => [account.accountId, account.displayName]));
    const projectGroupName = (source: typeof sources[number]) => source.principal.kind === 'group' && source.groupNameSerialized !== undefined
        ? projectTeamGroupNameForRecipient({ serialized: source.groupNameSerialized, recipientAccountId: input.actorAccountId })
        : undefined;
    const grants: MachineAccessGrantRowV1[] = [];
    const rosterStates = new Map<string, MachineAccessFacts | null>();
    for (const accountId of rosterRecipients) {
        rosterStates.set(accountId, await accessFromFactsInTx(tx, row, accountId, materials.get(accountId),
            roles.get(row.id)?.get(accountId) ?? null, storedContentMatches, direct ? direct.get(accountId) ?? null : undefined));
    }
    rosterStates.set(input.actorAccountId, access);
    if (canManage && !scoped) for (const source of sources) {
        const accountIds = source.accountIds.filter(accountId => accountId !== row.accountId);
        const states = accountIds.map(accountId => rosterStates.get(accountId) ?? null);
        const remaining = sources.filter(candidate => candidate !== source);
        const afterRemoval = direct ? buildDirectGrantRoles(remaining)
            : projectMachineRoles(graph, source.accountIds, new Map([[row.id, remaining]])).get(row.id);
        const groupName = projectGroupName(source);
        grants.push({ machineId: row.id, principal: source.principal, level: source.level,
            ...(includeSourceClass(source) ? { accessClass: source.accessClass } : {}), display: {
            name: source.displayName, ...(groupName ? { groupName } : {}),
        },
            readiness: grantReadiness(states).readiness,
            audience: accountIds.map((accountId, index) => ({ accountId, displayName: displayNames.get(accountId) ?? '',
                readiness: states[index]?.accessState ?? 'refused', reason: states[index]?.reason ?? (states[index] ? null : 'machine_unavailable'),
                canPrepareKeys: states[index]?.canPrepareKeys === true,
                ...(classes ? { effectiveAccessClass: classes.get(accountId) } : {}) })),
            removal: { losesAccessAccountIds: source.accountIds.filter(accountId => accountId !== row.accountId && !afterRemoval?.get(accountId)) } });
    }
    return { machineId: row.id, custodian, ...(classes ? { machineAccessClass: row.accessClass } : {}), access: { custodian, role: access.role, resourceMode: access.encryptionMode, accessState: access.accessState,
        ...(classes ? { effectiveAccessClass: classes.get(input.actorAccountId) } : {}),
        ...(sessionStart === 'scoped' || sessionStart === 'run_only' ? { sessionStart } : {}),
        ...(access.accessState !== 'ready' && access.reason ? { reason: access.reason } : {}) },
        canManage, grants, ownDirectGrant: row.accountGrants.some(grant => grant.accountId === input.actorAccountId),
        ...(currentRequesterDisplayIdentities && (!scoped || access.accessState === 'ready') ? { currentRequesterDisplayIdentities } : {}),
        ownAccessSources: scoped ? [] : sources.filter(source => source.accountIds.includes(input.actorAccountId)).map(source => {
            const groupName = projectGroupName(source);
            return { principal: source.principal, displayName: source.displayName, ...(groupName ? { groupName } : {}),
                ...(includeSourceClass(source) ? { accessClass: source.accessClass,
                    selfRestricted: source.selfRestrictedAccounts?.has(input.actorAccountId) ?? false } : {}) };
        }) };
}

async function isManagerFromFactsInTx(tx: Tx, row: MachineFacts, actorAccountId: string): Promise<boolean> {
    const access = await accessFromFactsInTx(tx, row, actorAccountId);
    return access?.role === 'manage' && access.reason !== MACHINE_OWNER_SHARE_REQUIRED
        && resourceContentMatchesMode(row, access.encryptionMode) && classifyMachineAvailabilityState(row) === 'available';
}
async function managerInTx(tx: Tx, input: MachineActor) {
    const row = await readFactsInTx(tx, input.machineId);
    return row && await isManagerFromFactsInTx(tx, row, input.actorAccountId) ? row : null;
}
/** Key-holder Manage for the envelope census and commit: one access derivation, and the caller key comes from its recipient material. */
async function managerAccessInTx(tx: Tx, input: MachineActor, options: Readonly<{ requireCurrentKeyHolder?: boolean }> = {}) {
    const row = await readFactsInTx(tx, input.machineId);
    if (!row) return null;
    const material = row.accountId !== input.actorAccountId && resourceMode(row) === 'e2ee'
        ? await readRecipientAccessMaterialInTx(tx, input.actorAccountId, [row.id]) : undefined;
    const access = await accessFromFactsInTx(tx, row, input.actorAccountId, material);
    return access?.role === 'manage' && resourceContentMatchesMode(row, access.encryptionMode)
        && (!options.requireCurrentKeyHolder || access.accessState === 'ready')
        && classifyMachineAvailabilityState(row) === 'available'
        ? { row, callerDataEncryptionKey: callerDataEncryptionKeyFromFacts(row, access, material) } : null;
}
async function mutationImpactInTx(
    tx: Tx,
    machineId: string,
    accountIds: readonly string[],
    expandedMachineIds?: readonly string[],
) {
    return captureMachineAccessImpactsInTx(tx, {
        machineIds: [machineId],
        accountIds,
        ...(expandedMachineIds ? { expandedMachineIds } : {}),
    });
}
async function publishMutationInTx(tx: Tx, impacts: Awaited<ReturnType<typeof mutationImpactInTx>>) {
    return applyMachineAccessImpactsWithPostStateInTx(tx, { impacts: impacts.values(), grantRosterChanged: true });
}
/** Stabilize Machine content after Account admission and before reading its CAS basis. */
export async function lockMachinePublicationInTx(tx: Tx, machineId: string): Promise<void> {
    // Content Account admission permits peer PostgreSQL Machine writes. MySQL's
    // exclusive Account admission and SQLite's single writer already exclude peers.
    if (resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres')) === 'postgres') {
        await tx.$queryRawUnsafe('SELECT "id" FROM "Machine" WHERE "id" = $1 FOR NO KEY UPDATE', machineId);
    }
}

export type MachineAccessPublicationLockSnapshot = Readonly<{
    expandedMachineIds: readonly string[];
    audienceByMachine: ReadonlyMap<string, readonly string[]>;
}>;

/** Fence existing and prospective recipients before authority, key or grant reads. */
export async function acquireMachineAccessPublicationLocksInTx(
    tx: Tx,
    machineId: string,
    principal?: PrincipalRefV1,
): Promise<MachineAccessPublicationLockSnapshot | undefined> {
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    if (provider === 'sqlite') return undefined;
    const expandedMachineIds = await expandMachineIdsWithManagedGuestsInTx(tx, [machineId]);
    const audienceByMachine = await readMachineAudienceAccountIdsForMachinesInTx(tx, expandedMachineIds);
    const accountIds = [...new Set([...audienceByMachine.values()].flat())];
    if (principal?.kind === 'account') accountIds.push(principal.accountId);
    else if (principal?.kind === 'team') {
        const team = await tx.team.findUnique({ where: { id: principal.teamId },
            select: { memberships: { select: { accountId: true } } } });
        accountIds.push(...team?.memberships.map(member => member.accountId) ?? []);
    } else if (principal?.kind === 'group') {
        const group = await tx.teamGroup.findUnique({ where: { id: principal.groupId },
            select: { memberships: { select: { teamMembership: { select: { accountId: true } } } } } });
        accountIds.push(...group?.memberships.map(member => member.teamMembership.accountId) ?? []);
    }
    const captured = new Set(accountIds);
    await acquireAccountChangePublicationLocksInTx(tx, [...captured], { includeSingleAccount: true });
    await lockMachinePublicationInTx(tx, machineId);
    return { expandedMachineIds, audienceByMachine };
    // Materialization consumes the admitted audience; terminal publication
    // retains its locked CAS checks without repeating recipient discovery.
}
/** Idempotent per-principal grants; Manage can delegate Manage without replacing custody. */
export async function setMachineAccessGrantInTx(tx: Tx, input: MachineActor & MachineAccessGrantSetBodyV1): Promise<MachineAccessMutationResultV1> {
    if ((input.accessClass === 'restricted' || input.restrictSelf === true)
        && !await isServerFeatureEnabledForHome('machines.restrictedChoice', { tx })) return refusal('unsupported_operation');
    const locked = await acquireMachineAccessPublicationLocksInTx(tx, input.machineId, input.principal);
    if (input.restrictSelf !== undefined) {
        const { principal, actorAccountId, machineId, restrictSelf } = input;
        if (input.level !== undefined || input.accessClass !== undefined) return refusal('access_denied');
        const row = await readFactsInTx(tx, machineId, actorAccountId);
        if (!row || row.kind !== 'persistent' || row.accountId === actorAccountId
            || classifyMachineAvailabilityState(row) !== 'available') return refusal('access_denied');
        const source = contributions(row).find(candidate => isDeepStrictEqual(candidate.principal, principal));
        if (!source?.accountIds.includes(actorAccountId)) return refusal('access_denied');
        const selfRestricted = source.selfRestrictedAccounts?.has(actorAccountId) ?? false;
        if (selfRestricted !== restrictSelf) {
            const member = principal.kind === 'team'
                ? row.teamGrants.find(grant => grant.id === source.grantId)?.team.memberships.find(member => member.accountId === actorAccountId)
                : row.groupGrants.find(grant => grant.id === source.grantId)?.teamGroup.memberships
                    .find(({ teamMembership }) => teamMembership.accountId === actorAccountId)?.teamMembership;
            if (principal.kind !== 'account' && !member) return refusal('access_denied');
            const impacts = await mutationImpactInTx(tx, machineId, [actorAccountId], locked?.expandedMachineIds);
            if (member) {
                const restriction = { machineGrantId: source.grantId, teamMembershipId: member.id };
                if (restrictSelf) await tx.machineGrantMemberRestriction.create({ data: restriction });
                else await tx.machineGrantMemberRestriction.deleteMany({ where: restriction });
            } else {
                await tx.machineGrant.update({ where: { id: source.grantId }, data: { accountSelfRestricted: restrictSelf } });
            }
            await publishMutationInTx(tx, impacts);
        }
        const access = await accessFromFactsInTx(tx, row, actorAccountId);
        return { kind: 'saved', grant: { machineId, principal, level: source.level, accessClass: source.accessClass },
            readiness: access?.accessState ?? 'refused', canPrepareKeys: false };
    }
    const { level, accessClass } = input;
    if (level === undefined) return refusal('unsupported_operation');
    const row = await managerInTx(tx, input);
    if (!row) return refusal('access_denied');
    if (row.kind !== 'persistent') return refusal('unsupported_operation');
    const principal = input.principal;
    if (principal.kind === 'account' && principal.accountId === row.accountId) return refusal('custodian_protected');
    const data = { accessLevel: level, createdByAccountId: input.actorAccountId, ...(accessClass === undefined ? {} : { accessClass }) };
    let previous: Readonly<{ accessLevel: string; accessClass: MachineAccessClassV1 }> | null;
    let upsert: () => Promise<unknown>;
    if (principal.kind === 'account') {
        const where = { machineId_accountId: { machineId: row.id, accountId: principal.accountId } };
        previous = row.accountGrants.find(grant => grant.accountId === principal.accountId) ?? null;
        upsert = () => tx.machineGrant.upsert({ where: { ...where, principalKind: 'account' }, create: { principalKind: 'account', machineId: row.id, accountId: principal.accountId, ...data }, update: data });
    } else if (principal.kind === 'team') {
        const where = { machineId_teamId: { machineId: row.id, teamId: principal.teamId } };
        previous = row.teamGrants.find(grant => grant.teamId === principal.teamId) ?? null;
        upsert = () => tx.machineGrant.upsert({ where: { ...where, principalKind: 'team' },
            create: { principalKind: 'team', machineId: row.id, teamId: principal.teamId, ...data }, update: data });
    } else {
        const where = { machineId_teamGroupId: { machineId: row.id, teamGroupId: principal.groupId } };
        previous = row.groupGrants.find(grant => grant.teamGroupId === principal.groupId) ?? null;
        upsert = () => tx.machineGrant.upsert({ where: { ...where, principalKind: 'group' }, create: { principalKind: 'group', machineId: row.id, teamGroupId: principal.groupId, ...data }, update: data });
    }
    const validated = await resolveValidatedResourceGrantPrincipalInTx(tx, { actorAccountId: input.actorAccountId,
        ownerAccountId: row.accountId, principal, hasExistingGrant: previous !== null });
    if (!validated.ok) return refusal(validated.error === 'subject_not_found' ? 'principal_not_found' : 'principal_ineligible');
    let targetAccountIds: string[] = [];
    if (validated.details.kind === 'account') {
        if (resourceMode(row) === 'e2ee') {
            const readiness = deriveAccountRecipientEnvelopeReadinessFromRow(validated.details.account);
            if (readiness.status === 'unavailable' && readiness.reason === 'plain_account') return refusal('recipient_encryption_incompatible');
        }
        targetAccountIds = [validated.details.account.id];
    } else {
        targetAccountIds = [...validated.details.memberAccountIds];
    }
    const changed = previous?.accessLevel !== level || (accessClass !== undefined && previous?.accessClass !== accessClass);
    const published = changed
        ? await (async () => {
            const impacts = await mutationImpactInTx(tx, row.id, [...new Set([row.accountId, ...targetAccountIds])], locked?.expandedMachineIds);
            await upsert();
            return publishMutationInTx(tx, impacts);
        })()
        : null;
    const postSources = published ? (published.sources.get(row.id) ?? []) : contributions(row);
    const source = postSources.find(candidate => isDeepStrictEqual(candidate.principal, principal));
    const recipients = source?.accountIds.filter(id => id !== row.accountId) ?? [];
    const roles = published
        ? published.roles.get(row.id)
        : (recipients.length > 0 ? (await machineRolesInTx(tx, [row], recipients)).get(row.id) : undefined);
    const states = [...(await accessFromFactsForActorsInTx(tx, row, recipients, roles, postSources)).values()];
    return { kind: 'saved', grant: { machineId: row.id, principal, level, ...(accessClass !== undefined ? { accessClass } : {}) },
        ...grantReadiness(states) };
}

/** Direct Leave removes only self's direct tuple; surviving inherited contributions remain. */
export async function removeMachineAccessGrantInTx(tx: Tx, input: MachineActor & Readonly<{ principal: PrincipalRefV1; leave?: boolean }>): Promise<MachineAccessMutationResultV1> {
    const locked = await acquireMachineAccessPublicationLocksInTx(tx, input.machineId, input.principal);
    const row = await readFactsInTx(tx, input.machineId);
    const principal = input.principal;
    const self = principal.kind === 'account' && principal.accountId === input.actorAccountId;
    if (input.leave && !self) return refusal('access_denied');
    // Unknown and not-yours answer alike: a non-manager is refused before any
    // Machine fact, and leaving a Machine one cannot reach is the same no-op
    // whether or not it exists.
    if (!row) return self ? { kind: 'left', effectiveAccess: 'none' } : refusal('access_denied');
    if (!self && !await isManagerFromFactsInTx(tx, row, input.actorAccountId)) return refusal('access_denied');
    if (principal.kind === 'account' && principal.accountId === row.accountId) return refusal('custodian_protected');
    if (principal.kind === 'group') {
        const group = await tx.teamGroup.findUnique({ where: { id: principal.groupId }, select: { teamId: true } });
        if (!group || group.teamId !== principal.teamId) return refusal('principal_not_found');
    }
    const before = locked?.audienceByMachine.get(row.id) ?? await resolveCurrentMachineRecipientAccountIdsInTx(tx, row.id);
    const roleSubjectId = principal.kind === 'account' ? principal.accountId : input.actorAccountId;
    const impacts = await mutationImpactInTx(tx, row.id, [...new Set([...before, roleSubjectId])], locked?.expandedMachineIds);
    const deleted = principal.kind === 'account' ? await tx.machineGrant.deleteMany({ where: { principalKind: 'account', machineId: row.id, accountId: principal.accountId } })
        : principal.kind === 'team' ? await tx.machineGrant.deleteMany({ where: { principalKind: 'team', machineId: row.id, teamId: principal.teamId } })
            : await tx.machineGrant.deleteMany({ where: { principalKind: 'group', machineId: row.id, teamGroupId: principal.groupId } });
    const published = deleted.count ? await publishMutationInTx(tx, impacts) : null;
    const publishedMachineRoles = published?.roles.get(row.id);
    const mode = resourceMode(row);
    const role = roleSubjectId !== row.accountId && requiresDirectMachineContentGrant(mode)
        ? buildDirectGrantRoles(published ? published.sources.get(row.id) ?? [] : contributions(row)).get(roleSubjectId) ?? null
        : publishedMachineRoles?.has(roleSubjectId)
            ? (publishedMachineRoles.get(roleSubjectId) ?? null)
            : ((await machineRolesInTx(tx, [row], [roleSubjectId])).get(row.id)?.get(roleSubjectId) ?? null);
    if (self && role) return { kind: 'inherited_access_remains', role };
    return { kind: self ? 'left' : 'removed', effectiveAccess: role ?? 'none' };
}

/** Current holder worklist; returns caller-openable bytes but never the custodian's private envelope. */
export async function readMachineRecipientCensusInTx(tx: Tx, input: MachineActor & Readonly<{ query?: MachineRecipientKeyEnvelopePageQueryV1 }>): Promise<MachineAccessRecipientCensusResponseV1 | MachineAccessRefusalV1> {
    const admitted = await managerAccessInTx(tx, input, { requireCurrentKeyHolder: true });
    if (!admitted) return refusal('access_denied');
    const { row } = admitted;
    const encryptionMode = resourceMode(row);
    if (encryptionMode === null || !resourceContentMatchesMode(row, encryptionMode)) return refusal('encryption_material_unavailable');
    if (encryptionMode === 'plain' && !safePlainContent(row)) return refusal('content_unpublished');
    const callerKey = encryptionMode === 'plain' ? null : admitted.callerDataEncryptionKey;
    if (encryptionMode === 'e2ee' && (!callerKey || !row.dataEncryptionKey || !parseEncryptedDataKeyEnvelopeV1(row.dataEncryptionKey))) return refusal('encryption_material_unavailable');
    const query = input.query ?? MachineRecipientKeyEnvelopePageQueryV1Schema.parse({});
    const after = query.cursor ? decodeSessionDataKeyEnvelopeCursorV1(query.cursor) : null;
    if (query.cursor && !after) return refusal('unsupported_operation');
    const fingerprint = encryptionMode === 'e2ee' && row.dataEncryptionKey ? computeMachineOwnerEnvelopeFingerprintV1(row.dataEncryptionKey) : null;
    const recipients: MachineAccessRecipientCensusResponseV1['recipients'] = [];
    let nextCursor: string | null = null;
    if (encryptionMode === 'e2ee') {
        const work = await readMachineRecipientWorkInTx(tx, { actorAccountId: input.actorAccountId,
            ownerFingerprints: new Map([[row.id, fingerprint]]) });
        const page = (work.get(row.id)?.recipients ?? []).filter(recipient =>
            (after === null || recipient.recipientAccountId > after)
            && (query.state !== 'action_required' || isMachineRecipientWorkPending(recipient)));
        const bounded = page.slice(0, query.limit);
        const currentRecipients = await readCurrentAccountResourceRecipientsInTx(tx, bounded.map(recipient => recipient.recipientAccountId));
        for (const { current: _current, ...recipient } of bounded) {
            const current = currentRecipients?.get(recipient.recipientAccountId);
            recipients.push(current ? { ...recipient, contentPublicKeyFingerprint: current.recipient.bindingFingerprint,
                signedXWingRecipient: current.signedXWingRecipient, recipientEd25519Pk: current.recipientEd25519Pk } : recipient);
        }
        if (page.length > query.limit) {
            nextCursor = encodeSessionDataKeyEnvelopeCursorV1(recipients[recipients.length - 1]!.recipientAccountId);
        }
    }
    return { machineId: row.id, custodianAccountId: row.accountId, installationId: row.installationId, encryptionMode, machineOwnerEnvelopeFingerprint: fingerprint,
        callerDataEncryptionKey: callerKey ? encodeBase64(callerKey) : null, nextCursor, recipients,
        content: { metadata: row.metadata, metadataVersion: row.metadataVersion, daemonState: row.daemonState, daemonStateVersion: row.daemonStateVersion } };
}
/** The caller has validated every entry and holds the Machine publication lock. */
async function writeMachineRecipientEnvelopesInTx(tx: Tx, machineId: string, fingerprint: string,
    envelopes: readonly Pick<MachineKeyEnvelope, 'recipientAccountId' | 'encryptedDataKey' | 'recipientContentPublicKeyFingerprint'>[],
): Promise<void> {
    const prisma = getActivePrismaRuntime();
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const column = (name: string) => prisma.raw(dialect === 'mysql' ? `\`${name}\`` : `"${name}"`);
    const recipient = column('recipientAccountId');
    const encryptedDataKey = column('encryptedDataKey');
    const recipientFingerprint = column('recipientContentPublicKeyFingerprint');

    // Each existing row needs two CASE arms (four binds) and one IN operand.
    // Inserts have five supplied fields and two timestamp columns.
    for (const batch of portableQueryChunks({ values: envelopes, bindingsPerValue: 7, fixedBindings: 3 })) {
        const existing = new Set((await tx.machineKeyEnvelope.findMany({
            where: { machineId, recipientAccountId: { in: batch.map(entry => entry.recipientAccountId) } },
            select: { recipientAccountId: true },
        })).map(entry => entry.recipientAccountId));
        const inserts = batch.filter(entry => !existing.has(entry.recipientAccountId));
        const updates = batch.filter(entry => existing.has(entry.recipientAccountId));
        if (inserts.length > 0) {
            await tx.machineKeyEnvelope.createMany({
                data: inserts.map(entry => ({ ...entry, machineId, machineOwnerEnvelopeFingerprint: fingerprint })),
            });
        }
        if (updates.length > 0) {
            // Update in place to preserve the tuple's creation time on reseal or replay.
            const keys = updates.map(entry => prisma.sql`WHEN ${entry.recipientAccountId} THEN ${entry.encryptedDataKey}`);
            const bindings = updates.map(entry => prisma.sql`WHEN ${entry.recipientAccountId} THEN ${entry.recipientContentPublicKeyFingerprint}`);
            await tx.$executeRaw(prisma.sql`UPDATE ${column('MachineKeyEnvelope')}
                SET ${encryptedDataKey} = CASE ${recipient} ${prisma.join(keys, ' ')} ELSE ${encryptedDataKey} END,
                    ${recipientFingerprint} = CASE ${recipient} ${prisma.join(bindings, ' ')} ELSE ${recipientFingerprint} END,
                    ${column('machineOwnerEnvelopeFingerprint')} = ${fingerprint},
                    ${column('updatedAt')} = ${new Date()}
                WHERE ${column('machineId')} = ${machineId}
                    AND ${recipient} IN (${prisma.join(updates.map(entry => entry.recipientAccountId))})`);
        }
    }
}

/** Atomic opaque tuple commit after current Manage, holder, whole-blob versions and recipient binding recheck. */
export async function commitMachineRecipientKeyEnvelopesInTx(tx: Tx, input: MachineRecipientKeyEnvelopeCommitInputV1 & Readonly<{ actorAccountId: string }>): Promise<MachineRecipientKeyEnvelopeCommitResponseV1 | MachineAccessRefusalV1> {
    await acquireMachineAccessPublicationLocksInTx(tx, input.machineId);
    const admitted = await managerAccessInTx(tx, input, { requireCurrentKeyHolder: true });
    if (!admitted) return refusal('access_denied');
    const { row } = admitted;
    const encryptionMode = resourceMode(row);
    if (encryptionMode === null || !resourceContentMatchesMode(row, encryptionMode)) return refusal('encryption_material_unavailable');
    if (encryptionMode === 'plain') return refusal('data_key_not_required');
    if (!row.dataEncryptionKey || !parseEncryptedDataKeyEnvelopeV1(row.dataEncryptionKey)) return refusal('encryption_material_unavailable');
    const fingerprint = computeMachineOwnerEnvelopeFingerprintV1(row.dataEncryptionKey);
    const currentBasis = { machineOwnerEnvelopeFingerprint: fingerprint, metadataVersion: row.metadataVersion,
        daemonStateVersion: row.daemonStateVersion };
    const expectedBasis = { machineOwnerEnvelopeFingerprint: input.expectedMachineOwnerEnvelopeFingerprint,
        metadataVersion: input.expectedMetadataVersion, daemonStateVersion: input.expectedDaemonStateVersion };
    if (!isDeepStrictEqual(currentBasis, expectedBasis)) return refusal('machine_key_changed');
    const callerKey = admitted.callerDataEncryptionKey;
    if (!callerKey || !isDeepStrictEqual(callerKey, decodeBase64(input.expectedCallerDataEncryptionKey))) return refusal('recipient_binding_changed');
    const recipientIds = [...new Set(input.recipientKeyEnvelopes.map(envelope => envelope.recipientAccountId))];
    const accounts = await readExplicitResourceRecipientAccountsInTx(tx, recipientIds,
        {});
    const recipientsById = new Map(accounts.map(account => [account.id, account]));
    const roles = requiresDirectMachineContentGrant(encryptionMode)
        ? buildDirectGrantRoles(contributions(row))
        : (await machineRolesInTx(tx, [row], recipientIds)).get(row.id);
    const prepared = input.recipientKeyEnvelopes.map(envelope => ({ ...envelope,
        encryptedDataKey: new Uint8Array(decodeBase64(envelope.encryptedDataKey)) }));
    const requiredTag = ENCRYPTED_DATA_KEY_OTHER_TAG;
    if (prepared.some(envelope => readEncryptedDataKeyEnvelopeV1Tag(envelope.encryptedDataKey) !== requiredTag)) {
        return refusal('invalid_recipient_envelope');
    }
    if (prepared.some(envelope => envelope.recipientAccountId === row.accountId || !roles?.get(envelope.recipientAccountId))) {
        return refusal('access_denied');
    }
    const rejection = readResourceRecipientEnvelopeRejectionV1({ recipientsById, envelopes: prepared.map(envelope => ({
        ...envelope, accountId: envelope.recipientAccountId,
    })) });
    if (rejection) return refusal(rejection === 'malformed_envelope' || rejection === 'duplicate_recipient'
        ? 'invalid_recipient_envelope' : 'recipient_binding_changed');
    await writeMachineRecipientEnvelopesInTx(tx, row.id, fingerprint, prepared);
    await markAccountsChanged(tx, { accountIds: prepared.map(envelope => envelope.recipientAccountId), kind: 'machine', entityId: row.id });
    return { appliedRecipientAccountIds: prepared.map(envelope => envelope.recipientAccountId), skippedRecipientAccountIds: [] };
}
