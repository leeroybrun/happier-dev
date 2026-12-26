import {
    SavedSecretResourceMaterialsResponseV1Schema, savedSecretMaterialsPredecessorReadV1,
    type SavedSecretResourceMaterialV1,
    type SavedSecretCatalogEntryV1,
} from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { createSavedSecretComputerV1, maySendSavedSecretToComputerV1, type SavedSecretComputerV1 } from '@happier-dev/protocol/account/settings/savedSecretComputerV1';
import { TEAM_MEMBERS_LIST_HTTP_PATH_V1, TeamMembersPageV1Schema } from '@happier-dev/protocol/teams/membership';
import { formatSharedSavedSecretRefV1, parseSavedSecretRefV1, type SavedSecretOperationAdmissionFailureReasonV1, type SharedSavedSecretReferenceSelectionV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { buildSavedSecretResourceMaterialReadPartsV1, SAVED_SECRET_RESOURCE_MATERIALS_ROUTE_V1,
    SHARED_SAVED_SECRET_ACTION_PATHS_V1, SharedHostedCredentialListOutputV1Schema, SharedSavedSecretListOutputV1Schema,
    type SharedHostedCredentialListInputV1, type SharedSavedSecretListInputV1,
} from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';

import type { RestrictedStartSecretRevisionsV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import type { QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { requestHomeDomain, type HomeDomainFailure } from '@/sync/api/home/homeServerActionTransport';
import { homeDomainFailureCode } from '@/sync/api/home/homeDomainActions';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { AccountEncryptionMaterialUnavailableError, createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { resolveCurrentAccountScopedCryptoMaterialSnapshot } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { materializeSavedSecretResources } from '@/sync/engine/settings/materializeSavedSecretResources';
import { captureAccountEncryptionCurrentness, fetchAccountEncryptionIdentity } from '@/sync/api/account/apiAccountEncryptionMode';
import { readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { installedSecretSourceDeclarations, withSavedSecretProviderLabels } from './savedSecretCatalogPresentation';

function catalogProviderDeclarations(scope: ServerAccountScope) {
    return installedSecretSourceDeclarations(readPluginAccountAvailability(scope).readInstalledPlugins());
}

import type { SavedSecretResourceMaterialSelectionV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import type { SavedSecret } from '@/sync/domains/settings/savedSecretTypes';
import type { HostedWorkerSecretConsentV1, SavedSecretResourceContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';

export type SavedSecretCatalogReadResult =
    | Readonly<{ ok: true; resources: readonly SavedSecretResourceMaterialV1[] }>
    | Readonly<{ ok: false; failure: HomeDomainFailure }>;

/**
 * Catalog presentation requests metadata only; material reads retain their admitted owner below. A Home credential
 * picker selects the owner-only hosted worker consents, so only it asks the Home for them.
 */
export async function readSavedSecretCatalogMetadataInContext(
    context: Pick<LazyActionAccountContext, 'serverId' | 'accountId' | 'request' | 'assertCurrent'>,
    signal?: AbortSignal,
    selection?: Pick<SharedSavedSecretListInputV1, 'includeHostedWorkerConsents' | 'automationScopesResourceId' | 'sharedWithTeamId'>,
): Promise<Readonly<{ ok: true; resources: ReturnType<typeof SharedSavedSecretListOutputV1Schema.parse>['resources'] }>
    | Readonly<{ ok: false; failure: HomeDomainFailure }>> {
    const query = new URLSearchParams();
    if (selection?.includeHostedWorkerConsents) query.set('includeHostedWorkerConsents', 'true');
    if (selection?.automationScopesResourceId) query.set('automationScopesResourceId', selection.automationScopesResourceId);
    if (selection?.sharedWithTeamId) query.set('sharedWithTeamId', selection.sharedWithTeamId);
    const encoded = query.toString();
    const result = await requestHomeDomain({
        scope: { serverId: context.serverId, accountId: context.accountId },
        path: `/v1/account/saved-secrets/resources${encoded ? `?${encoded}` : ''}`, effect: 'read', method: 'GET',
        input: undefined, schema: SharedSavedSecretListOutputV1Schema, signal, requestAuthority: context,
    });
    return result.ok ? { ok: true, resources: withSavedSecretProviderLabels(result.value.resources.map(entry => ({ entry })),
        catalogProviderDeclarations({ serverId: context.serverId, accountId: context.accountId })).map(resource => resource.entry) }
        : { ok: false, failure: result.failure };
}

/** One saved secret the Home may use for a consented purpose, pinned to the revision that consent was read at. */
export type HostedWorkerSecretChoice = Readonly<{ resourceId: string; revision: number; name: string }>;

/**
 * The person's own saved secrets their Home may read for one hosted worker purpose (`always_on`/`api_deploy` for a
 * platform deploy). Consents are owner-only metadata the Home discloses on request; recipients never see them.
 */
export async function readHostedWorkerSecretChoices(
    scope: ServerAccountScope,
    consent: HostedWorkerSecretConsentV1,
    signal?: AbortSignal,
): Promise<Readonly<{ ok: true; choices: readonly HostedWorkerSecretChoice[] }> | Readonly<{ ok: false; failure: HomeDomainFailure }>> {
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const context = await captureLazyActionAccountContext(scope.serverId, signal, undefined, scope);
    try {
        const read = await readSavedSecretCatalogMetadataInContext(context, signal, { includeHostedWorkerConsents: true });
        if (!read.ok) return read;
        return { ok: true, choices: read.resources.flatMap(entry => {
            if (entry.relationship !== 'owner' || entry.materialStatus !== 'ready' || entry.revision === null || entry.name === null
                || !entry.hostedWorkerConsents?.some(granted => granted.service === consent.service && granted.purpose === consent.purpose)) return [];
            const ref = parseSavedSecretRefV1(entry.ref);
            return ref.kind === 'shared_resource' ? [{ resourceId: ref.resourceId, revision: entry.revision, name: entry.name }] : [];
        }) };
    } finally {
        context.dispose();
    }
}

/** The same consented secrets as {@link readHostedWorkerSecretChoices}, for one connected account: links to it, and standalone tokens. */
export async function readHostedWorkerAccountSecretChoices(
    scope: ServerAccountScope,
    purpose: HostedWorkerSecretConsentV1['purpose'],
    ref: QualifiedConnectedAccountRef,
    signal?: AbortSignal,
): Promise<Readonly<{ ok: true; choices: readonly (HostedWorkerSecretChoice & Readonly<{ linked: boolean }>)[] }>
    | Readonly<{ ok: false; failure: HomeDomainFailure }>> {
    const read = await requestHomeDomain({
        scope, path: SHARED_SAVED_SECRET_ACTION_PATHS_V1['secrets.shared.hostedCredentials.list'], effect: 'read', method: 'POST',
        input: { purpose, ref } satisfies SharedHostedCredentialListInputV1, schema: SharedHostedCredentialListOutputV1Schema, signal,
    });
    return read.ok ? { ok: true, choices: read.value.resources.map(({ resourceId, revision, displayName, source }) =>
        ({ resourceId, revision, name: displayName, linked: source === 'qualified_connected_account' })) } : read;
}

export async function readSavedSecretCatalog(
    scope: ServerAccountScope,
    signal?: AbortSignal,
    /** Envelope repair only: opens this Account's own envelope sealed for a recovery key it has replaced. */
    predecessor?: 'read',
): Promise<SavedSecretCatalogReadResult> {
    const result = await requestHomeDomain({
        scope,
        path: SAVED_SECRET_RESOURCE_MATERIALS_ROUTE_V1,
        ...(predecessor ? { preference: savedSecretMaterialsPredecessorReadV1 } : {}),
        effect: 'read',
        method: 'GET',
        input: undefined,
        schema: SavedSecretResourceMaterialsResponseV1Schema,
        signal,
    });
    return result.ok
        ? { ok: true, resources: withSavedSecretProviderLabels(result.value.resources, catalogProviderDeclarations(scope)) }
        : { ok: false, failure: result.failure };
}

/** Profile and resource transactions borrow their exact admitted Account lifetime. */
export async function readSavedSecretCatalogInContext(
    context: Pick<LazyActionAccountContext, 'serverId' | 'accountId' | 'request' | 'assertCurrent'>,
    signal?: AbortSignal,
    selection?: SavedSecretResourceMaterialSelectionV1,
    predecessor?: 'read',
): Promise<SavedSecretCatalogReadResult> {
    const resources: SavedSecretResourceMaterialV1[] = [];
    for (const { query } of buildSavedSecretResourceMaterialReadPartsV1(selection)) {
        const result = await requestHomeDomain({
            scope: { serverId: context.serverId, accountId: context.accountId },
            path: `${SAVED_SECRET_RESOURCE_MATERIALS_ROUTE_V1}${query ? `?${query}` : ''}`, effect: 'read', method: 'GET',
            input: undefined, schema: SavedSecretResourceMaterialsResponseV1Schema, signal,
            requestAuthority: context,
            ...(predecessor ? { preference: savedSecretMaterialsPredecessorReadV1 } : {}),
        });
        if (!result.ok) return { ok: false, failure: result.failure };
        for (const resource of result.value.resources) resources.push(resource);
    }
    return { ok: true, resources };
}

export type SavedSecretReferenceReadResult =
    | Readonly<{ ok: true; value: string; revision: number }>
    | Readonly<{ ok: false; reason: 'unavailable' | 'changed'; failure?: HomeDomainFailure; diagnosticCode?: string }>;

type SavedSecretReferenceMaterial = Readonly<{ value: string; revision: number; name: string; kind: SavedSecret['kind'] }>;

type SavedSecretReferenceAccountContext = Pick<LazyActionAccountContext,
    'serverId' | 'accountId' | 'request' | 'assertCurrent' | 'credentials'> & Partial<Pick<LazyActionAccountContext, 'resolveAccountEncryption'>>;

/**
 * Why the capture refused. A reference decision is this owner's own answer about one Saved Secret;
 * a Home failure is the Home's refusal of the catalog read (sign-in, scope, transport) and keeps its own cause.
 */
export type SavedSecretReferenceCaptureCause =
    | Readonly<{ kind: 'reference'; reason: Extract<SavedSecretOperationAdmissionFailureReasonV1, 'reference_missing' | 'reference_unavailable'> }>
    | Readonly<{ kind: 'home'; failure: HomeDomainFailure }>;

export class SavedSecretReferenceCaptureError extends Error {
    /** The Home's own code, so a consumer that reads codes presents the Home's refusal, not a missing key. */
    readonly code?: string;
    constructor(readonly refusal: SavedSecretReferenceCaptureCause) {
        super(refusal.kind === 'home' ? homeDomainFailureCode(refusal.failure) : 'saved-secret-unavailable');
        this.name = 'SavedSecretReferenceCaptureError';
        if (refusal.kind === 'home') this.code = this.message;
    }
}

const referenceRefusal = (reason: 'reference_missing' | 'reference_unavailable') =>
    new SavedSecretReferenceCaptureError({ kind: 'reference', reason });

export type SavedSecretReferenceRevisionProof = Readonly<{ resourceId: string; expectedRevision: number }>;

/** Domain row writers share the captured resource-use owner; pending transaction proofs never require a pre-existing row. */
export async function captureSavedSecretReferenceRevisionsInContext(
    context: SavedSecretReferenceAccountContext,
    input: Readonly<{
        references: readonly string[];
        savedSecretRevisions?: readonly SavedSecretReferenceRevisionProof[];
        selectedSecrets?: readonly SharedSavedSecretReferenceSelectionV1[];
        pendingResourceIds?: readonly string[];
        signal?: AbortSignal;
    }>,
): Promise<Readonly<{
    referencedSavedSecretIds: string[];
    savedSecretRevisions: SavedSecretReferenceRevisionProof[];
}>> {
    input.signal?.throwIfAborted();
    context.assertCurrent();
    const references = [...new Set(input.references)];
    const resourceIds = references.map(reference => {
        let parsed: ReturnType<typeof parseSavedSecretRefV1>;
        try { parsed = parseSavedSecretRefV1(reference); }
        catch { throw referenceRefusal('reference_missing'); }
        if (parsed.kind !== 'shared_resource') throw referenceRefusal('reference_missing');
        return parsed.resourceId;
    });
    const pendingIds = new Set(input.pendingResourceIds ?? []);
    const selections = new Map<string, number>();
    for (const selection of input.selectedSecrets ?? []) {
        if (!references.includes(selection.ref) || selections.has(selection.ref) && selections.get(selection.ref) !== selection.resourceRevision) {
            throw referenceRefusal('reference_unavailable');
        }
        selections.set(selection.ref, selection.resourceRevision);
    }
    if (input.savedSecretRevisions !== undefined) {
        const proofs = new Map(input.savedSecretRevisions.map(proof => [proof.resourceId, proof]));
        if (proofs.size !== input.savedSecretRevisions.length
            || resourceIds.some(id => !proofs.has(id))
            || input.savedSecretRevisions.some(proof => !Number.isSafeInteger(proof.expectedRevision)
                || proof.expectedRevision < 0 || (pendingIds.has(proof.resourceId) && proof.expectedRevision !== 1))) {
            throw referenceRefusal('reference_unavailable');
        }
        context.assertCurrent();
        return { referencedSavedSecretIds: references, savedSecretRevisions: resourceIds.map((id, index) => ({
            resourceId: id, expectedRevision: selections.get(references[index]!) ?? proofs.get(id)!.expectedRevision,
        })) };
    }
    const existingRefs = references.filter((_, index) => !pendingIds.has(resourceIds[index]!));
    const read = existingRefs.length ? await readSavedSecretCatalogMetadataInContext(context, input.signal)
        : { ok: true as const, resources: [] };
    if (!read.ok) throw new SavedSecretReferenceCaptureError({ kind: 'home', failure: read.failure });
    const entries = new Map(read.resources.flatMap(entry => 'ref' in entry ? [[entry.ref, entry] as const] : []));
    if (existingRefs.some(ref => { const entry = entries.get(ref); return !entry || !entry.capabilities.use
        || entry.materialStatus !== 'ready' || entry.revision === null; })) throw referenceRefusal('reference_unavailable');
    const savedSecretRevisions = resourceIds.map((resourceId, index) => ({ resourceId,
        expectedRevision: pendingIds.has(resourceId) ? 1 : selections.get(references[index]!) ?? entries.get(references[index]!)!.revision! }));
    context.assertCurrent();
    return { referencedSavedSecretIds: references, savedSecretRevisions };
}

/** Opens only the requested resource under the admitted Account, never a picker snapshot. */
export async function readSavedSecretReferenceInContext(
    context: SavedSecretReferenceAccountContext,
    reference: string,
    signal?: AbortSignal,
    admission?: Omit<SavedSecretContentsAdmission, 'requireExternalSource'>,
): Promise<SavedSecretReferenceReadResult> {
    const read = await readSavedSecretReferencesInContext(context, [reference], signal, admission);
    if (!read.ok) return read;
    const material = read.values.get(reference)!;
    return { ok: true, value: material.value, revision: material.revision };
}

/** One per start or request: it asks the Home at most once whether that computer's owner is in a Team. */
export function createSavedSecretComputerInContext(context: SavedSecretReferenceAccountContext, custodianAccountId: string,
    signal?: AbortSignal): SavedSecretComputerV1 {
    return createSavedSecretComputerV1({ accountId: context.accountId, custodianAccountId, listTeamMembers: async input => {
        const result = await requestHomeDomain({ scope: { serverId: context.serverId, accountId: context.accountId },
            path: TEAM_MEMBERS_LIST_HTTP_PATH_V1, effect: 'read', method: 'POST', input, schema: TeamMembersPageV1Schema, signal,
            requestAuthority: context });
        return result.ok ? result.value : null;
    } });
}

/** The values of the secrets that can be read now. `sendable`: it may go to `computer`. */
export async function readSavedSecretValuesInContext(
    context: SavedSecretReferenceAccountContext,
    references: readonly string[],
    computer: SavedSecretComputerV1 | undefined,
    signal?: AbortSignal,
): Promise<ReadonlyMap<string, Readonly<{ value: string; sendable: boolean }>>> {
    return new Map((await Promise.all(references.map(async ref => {
        const read = await readSavedSecretContentsInContext(context, [ref], signal);
        const secret = read.ok ? read.contents.get(ref) : undefined;
        return secret?.content.v === 1 ? [[ref, { value: secret.content.value,
            sendable: await maySendSavedSecretToComputerV1(secret.entry, computer) }] as const] : [];
    }))).flat());
}

/** A reviewed copy needs source metadata as well as material, under the same exact-use admission. */
export async function readSavedSecretMaterialInContext(
    context: SavedSecretReferenceAccountContext,
    reference: string,
    options: Readonly<{ expectedRevision: number; signal?: AbortSignal }>,
): Promise<Readonly<{ ok: true }> & SavedSecretReferenceMaterial | Extract<SavedSecretReferenceReadResult, { ok: false }>> {
    const read = await readSavedSecretReferencesInContext(context, [reference], options.signal,
        { expectedRevision: options.expectedRevision });
    return read.ok ? { ok: true, ...read.values.get(reference)! } : read;
}

export async function readSavedSecretReferencesInContext(
    context: SavedSecretReferenceAccountContext,
    references: readonly string[],
    signal?: AbortSignal,
    admission?: Omit<SavedSecretContentsAdmission, 'requireExternalSource'>,
): Promise<Readonly<{ ok: true; values: ReadonlyMap<string, SavedSecretReferenceMaterial> }>
    | Extract<SavedSecretReferenceReadResult, { ok: false }>> {
    const read = await readSavedSecretContentsInContext(context, references, signal, admission);
    if (!read.ok) return read;
    const values = new Map<string, SavedSecretReferenceMaterial>();
    for (const [ref, { content, revision }] of read.contents) {
        if (content.v !== 1) return { ok: false, reason: 'unavailable' };
        values.set(ref, { value: content.value, revision, name: content.name, kind: content.kind });
    }
    return { ok: true, values };
}

/** Pins the readable scalar defaults selected for one restricted Start. */
export async function readSelectedSavedSecretRevisionsInContext(
    context: SavedSecretReferenceAccountContext,
    resourceIds: readonly string[],
    signal?: AbortSignal,
): Promise<RestrictedStartSecretRevisionsV1> {
    if (resourceIds.length === 0) return new Map();
    const references = new Map(resourceIds.map(id => [formatSharedSavedSecretRefV1(id), id]));
    const read = await readSelectedSavedSecretContentsInContext(context, [...references.keys()], signal);
    const revisions = new Map<string, number | 'linked_to_vault'>();
    if (read.ok) {
        for (const [ref, material] of read.contents) {
            revisions.set(references.get(ref)!, material.content.v === 1 ? material.revision : 'linked_to_vault');
        }
    }
    return revisions;
}

type SavedSecretContentsAdmission = Readonly<{
    expectedRevision: number;
    requireManage?: boolean;
    requireExternalSource?: true;
    predecessor?: 'read';
    isCurrent?: () => boolean;
}>;

type SavedSecretContentsReadResult = Readonly<{ ok: true; contents: ReadonlyMap<string, Readonly<{
    content: SavedSecretResourceContentV1;
    revision: number;
    entry: SavedSecretCatalogEntryV1;
}>> }> | Extract<SavedSecretReferenceReadResult, { ok: false }>;

/** Scalar and native consumers open the same admitted content and project their own supported form. */
export function readSavedSecretContentsInContext(
    context: SavedSecretReferenceAccountContext,
    references: readonly string[],
    signal?: AbortSignal,
    admission?: SavedSecretContentsAdmission,
): Promise<SavedSecretContentsReadResult> {
    return readSavedSecretContents(context, references, signal, { selection: 'all', admission });
}

/** Returns the readable rows among the explicitly selected references. */
export function readSelectedSavedSecretContentsInContext(
    context: SavedSecretReferenceAccountContext,
    references: readonly string[],
    signal?: AbortSignal,
): Promise<SavedSecretContentsReadResult> {
    return references.length === 0 ? Promise.resolve({ ok: true, contents: new Map() })
        : readSavedSecretContents(context, references, signal, { selection: 'readable' });
}

async function readSavedSecretContents(
    context: SavedSecretReferenceAccountContext,
    references: readonly string[],
    signal: AbortSignal | undefined,
    options: Readonly<{ selection: 'all'; admission: SavedSecretContentsAdmission | undefined }>
        | Readonly<{ selection: 'readable' }>,
): Promise<SavedSecretContentsReadResult> {
    const requireAll = options.selection === 'all';
    const admission = options.selection === 'all' ? options.admission : undefined;
    const assertCurrent = () => {
        signal?.throwIfAborted();
        context.assertCurrent();
        if (admission?.isCurrent?.() === false) throw new Error('saved-secret-read-retired');
    };
    let transportWithdrawn = false;
    const currentness = captureAccountEncryptionCurrentness(context.serverId, () => { transportWithdrawn = true; });
    const assertDisclosureCurrent = () => {
        assertCurrent();
        if (transportWithdrawn || !currentness.isCurrent()) throw new Error('saved-secret-account-identity-withdrawn');
    };
    try {
        assertCurrent();
        const parsedRef = references.length === 1 ? parseSavedSecretRefV1(references[0]!) : null;
        if (admission && parsedRef?.kind !== 'shared_resource') return { ok: false, reason: 'unavailable' };
        // Only the selected batch is transferred; any non-shared reference stays unavailable below.
        const selectedResourceIds = references.flatMap(reference => {
            const parsed = parseSavedSecretRefV1(reference);
            return parsed.kind === 'shared_resource' ? [parsed.resourceId] : [];
        });
        const result = await readSavedSecretCatalogInContext(context, signal,
            parsedRef?.kind === 'shared_resource' ? { resourceId: parsedRef.resourceId,
                ...(admission ? { expectedRevision: admission.expectedRevision,
                    ...(admission.requireManage ? { requireManage: true } : {}) } : {}) }
                : selectedResourceIds.length > 0 ? { resourceIds: selectedResourceIds } : undefined, admission?.predecessor);
        assertCurrent();
        if (!result.ok) return { ok: false, reason: result.failure.kind === 'conflict' ? 'changed' : 'unavailable', failure: result.failure };
        const selectedRefs = new Set(references);
        let resources = result.resources.filter((row): row is Extract<SavedSecretResourceMaterialV1, { resourceId: string }> =>
            'resourceId' in row && selectedRefs.has(row.entry.ref));
        if (requireAll && resources.length !== references.length) return { ok: false, reason: 'unavailable' };
        const blocked = resources.find(resource => resource.entry.materialStatus !== 'ready');
        if (requireAll && blocked) return { ok: false, reason: 'unavailable', diagnosticCode: blocked.entry.materialStatus };
        const readable = resources.filter(resource => resource.entry.materialStatus === 'ready'
            && resource.entry.capabilities.use && resource.entry.revision !== null);
        if (requireAll && readable.length !== resources.length) return { ok: false, reason: 'unavailable' };
        resources = readable;
        if (!requireAll && resources.length === 0) return { ok: true, contents: new Map() };
        if (admission && resources.some(resource => resource.entry.revision !== admission.expectedRevision)) return { ok: false, reason: 'changed' };
        if (admission?.requireManage && resources.some(resource => !resource.entry.capabilities.manageAccess)) return { ok: false, reason: 'unavailable' };
        if (admission?.requireExternalSource && resources.some(resource => resource.entry.storage?.kind !== 'external')) {
            return { ok: false, reason: 'unavailable' };
        }

        // A selected resource was authorized by this Home. Borrow one current Account identity
        // for its finite disclosure and retire it on a same-Home key, mode or transport change.
        assertDisclosureCurrent();
        const accountIdentity = await fetchAccountEncryptionIdentity(context.credentials, {
            request: context.request, signal, usage: 'identity',
        });
        assertDisclosureCurrent();
        // Resource protection is independent of Account Settings protection. Only encrypted
        // resources require this Account's verified recipient-envelope material.
        let needsAccountEncryption = resources.some(resource => resource.encryptionMode === 'e2ee');
        // A recovered Action Account already owns a cipher tied to the current recipient.
        // The detached reader can still open credentials that prove their predecessor binding.
        const resolveRotatedEncryption = accountIdentity.rotatedContentKeyFingerprint ? context.resolveAccountEncryption : undefined;
        if (needsAccountEncryption && !resolveRotatedEncryption && !resolveCurrentAccountScopedCryptoMaterialSnapshot({
            credentials: context.credentials, accountCurrentness: accountIdentity,
        })) {
            if (requireAll) return { ok: false, reason: 'unavailable', diagnosticCode: 'credential_unavailable' };
            resources = resources.filter(resource => resource.encryptionMode !== 'e2ee');
            needsAccountEncryption = false;
        }
        const encryption = needsAccountEncryption
            ? resolveRotatedEncryption
                ? (await resolveRotatedEncryption(signal, accountIdentity)).encryption
                : await createEncryptionFromAuthCredentials(context.credentials)
            : null;
        assertDisclosureCurrent();

        const opened = await materializeSavedSecretResources({
            resources,
            isCurrent: () => { try { assertDisclosureCurrent(); return true; } catch { return false; } },
            decryptDataKeyEnvelope: async (encryptedDataKey, dataKeyPurpose) => encryption
                ? encryption.decryptEncryptionKey(encryptedDataKey, { serverId: context.serverId, accountId: context.accountId,
                    dataKeyPurpose, workClass: 'interactive', signal })
                : null,
        });
        assertDisclosureCurrent();
        const contents = new Map<string, Readonly<{ content: SavedSecretResourceContentV1; revision: number; entry: SavedSecretCatalogEntryV1 }>>();
        const openedEntries = new Map(opened.entries.map(row => [row.ref, row]));
        for (const resource of resources) {
            const content = opened.contents.get(resource.entry.ref);
            const entry = openedEntries.get(resource.entry.ref);
            if (!content || entry?.materialStatus !== 'ready' || !entry.capabilities.use) {
                if (!requireAll) continue;
                const diagnosticCode = opened.materialErrors[resource.entry.ref]?.code;
                return { ok: false, reason: 'unavailable', ...(diagnosticCode ? { diagnosticCode } : {}) };
            }
            contents.set(resource.entry.ref, { content, revision: resource.entry.revision!, entry });
        }
        return { ok: true, contents };
    } catch (error) {
        if (signal?.aborted) return { ok: false, reason: 'unavailable' };
        try { assertCurrent(); }
        catch { return { ok: false, reason: 'changed' }; }
        return { ok: false, reason: 'unavailable',
            ...(error instanceof AccountEncryptionMaterialUnavailableError ? { diagnosticCode: 'credential_unavailable' } : {}) };
    } finally {
        currentness.dispose();
    }
}
