import type { ArtifactBodyV1, ArtifactBlobWriteV1, ArtifactBodyEnvelopeV1, ArtifactRevisionProvenanceV1 } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import type { ArtifactOrganizationHeaderV1 } from '@happier-dev/protocol/artifacts/artifactOrganizationV1';
import type { ArtifactPublicAudienceV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import type { ArtifactCallerAccessV1, ArtifactHttpLockedListItemV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import type { ArtifactRecipientKeyEnvelopeInputV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import type { ResourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import type { ArtifactHtmlBundleV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import type { CoordinationMessageRefV1 } from '@happier-dev/protocol/discussions/messageRefs';
import type { ArtifactCoarseKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import type { ApprovalArtifactStateV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import type { ArtifactIdScopeV1 } from '@happier-dev/protocol';
import type { ReviewMetadataWriteV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';

/** Authorized opened bytes for the opaque local frame. */
export type ArtifactHtmlPreview = Readonly<{ bundle: ArtifactHtmlBundleV1 }>;

export type ArtifactBodyInput = ArtifactBodyV1 | null | Readonly<{ bytes: Uint8Array; mime: string }>;

/**
 * Encrypted artifact from API
 */
export interface Artifact {
    kind?: ArtifactCoarseKindV1 | null;
    /** Omitted means legacy; explicit null is classified with no exact discriminator. */
    kindHint?: string | null;
    id: string;
    /** Authenticated sharing and ownership projection from HTTP. A Team-owned row names its Team in `owner` and has no owner Account. */
    ownerAccountId?: string;
    owner?: ArtifactOwnerV1;
    canManageGrants?: boolean;
    canDelete?: boolean;
    ownerDisplayName?: string | null;
    access: ArtifactCallerAccessV1;
    encryptionMode: 'plain' | 'e2ee';
    publicAudience?: ArtifactPublicAudienceV1;
    sharedTeamIds?: readonly string[];
    sharedWithTeamScope?: ResourceTeamShareScopeV1;
    header: string;  // Base64 encoded encrypted JSON { "title": string | null }
    headerVersion: number;
    body?: string;  // Base64 encoded encrypted JSON { "body": string | null } - only in full fetch
    bodyVersion?: number;  // Current head revision, also projected by header-only HTTP lists
    hasBinaryBody?: true;
    storedSizeBytes?: number;
    dataEncryptionKey: string;  // Base64 encoded encryption key (encrypted with user key)
    provenance?: string | null;
    provenanceDataEncryptionKey?: string | null;
    /** The one Account the Home saw write this content. Exact reads only. */
    bodyWrittenBy?: string;
    seq: number;
    createdAt: number;
    updatedAt: number;
}

/** Team discovery can retain an admitted row without disclosing unavailable content or key envelopes. */
export type ArtifactLockedListItem = ArtifactHttpLockedListItemV1;

export type ArtifactListItem = Artifact | ArtifactLockedListItem;

/**
 * Decrypted artifact header
 */
export interface ArtifactHeader extends ArtifactOrganizationHeaderV1 {
    /**
     * Optional version for header payloads that include structured metadata.
     * Legacy artifacts may omit this value.
     */
    v?: number;

    /**
     * Optional kind discriminator for filtering artifacts without fetching bodies.
     * Legacy artifacts may omit this value.
     */
    kind?: string;

    title: string | null;
    sessions?: string[];  // Optional array of session IDs linked to this artifact
    draft?: boolean;      // Optional draft flag - hides artifact from visible list when true

    /**
     * Passthrough metadata (prompt kinds, approval status, tags, etc).
     * Consumers must treat unknown keys as optional.
     */
    [key: string]: unknown;
}

/**
 * Decrypted artifact body
 */
export type ArtifactBody = ArtifactBodyEnvelopeV1;

export type ArtifactLockedReason =
    | 'encryption_material_unavailable'
    /** Home admits this Account to the row but holds no key for it, so the row's kind is still known. */
    | 'key_not_held'
    /** As above, and this Account uses Home-managed storage, so nobody can pass it a key. */
    | 'plain_account'
    /** A question of this person's Run on another computer whose key their own devices don't derive. */
    | 'question_not_confirmed'
    | 'decryption_failed'
    | 'invalid_stored_content';

export interface DecryptedArtifactBase {
    /** In-memory Home of an authenticated read, never a private header's profile alias or persisted authority. */
    sourceServerId?: string;
    /** Server-visible coarse kind; absence retains unknown classification across warm reloads. */
    kind?: ArtifactCoarseKindV1 | null;
    kindHint?: string | null;
    /** HTTP grant projection; content-only socket events do not carry authority. */
    access?: ArtifactCallerAccessV1;
    ownerAccountId?: string;
    owner?: ArtifactOwnerV1;
    canManageGrants?: boolean;
    canDelete?: boolean;
    ownerDisplayName?: string | null;
    sharedTeamIds?: readonly string[];
    /** Authenticated exact-read exposure; missing/socket/list facts never establish privacy. */
    publicAudience?: ArtifactPublicAudienceV1;
    id: string;
    header?: ArtifactHeader | null;
    /** Exact opened storage metadata; presentation defaults must never be repersisted. */
    rawHeader?: Readonly<Record<string, unknown>> | null;
    title: string | null;
    sessions?: string[];  // Optional array of session IDs linked to this artifact
    draft?: boolean;      // Optional draft flag - hides artifact from visible list when true
    body?: ArtifactBodyV1 | null;  // Only loaded when viewing full artifact
    provenance?: ArtifactRevisionProvenanceV1;
    /** The one Account the Home saw write this content. Exact reads only. */
    bodyWrittenBy?: string;
    /** The exact open-approval revision failed body admission before the body was evicted. */
    evictedOpenApprovalAdmission?: 'unreadable' | 'superseded_header_facts';
    headerVersion: number;
    bodyVersion?: number;
    storedSizeBytes?: number;
    seq: number;
    createdAt: number;
    updatedAt: number;
    /**
     * Internal storage discriminator used by the sync owner for socket/update decoding.
     * It is derived from the persisted data-key marker, never from the current account mode.
     */
    storageMode?: 'plain' | 'e2ee';
    /** In-memory validator for the exact opened Review revision. Home re-admits it on every use. */
    reviewContentValidator?: Readonly<{ tag: string; headerVersion: number; bodyVersion: number }>;
    /** Exact HTTP key envelopes used to open this row; never persisted or inferred from a cached key. */
    storageIdentity?: Readonly<{
        contentKeyEnvelope: string;
        provenanceKeyEnvelope: string | null;
        /** Exact stored header behind this opened projection; in-memory only. */
        header?: string;
    }>;
}

/**
 * Artifact view state for UI consumers.
 *
 * Readable artifacts keep the historical optional `availability` field so existing
 * fixtures remain lightweight. Unreadable retained E2EE rows must use the explicit
 * locked branch; they are data that the current client cannot open, not missing rows.
 */
export type DecryptedArtifact =
    | (DecryptedArtifactBase & Readonly<{
        isDecrypted: true;
        availability?: Readonly<{ kind: 'available' }>;
    }>)
    | (DecryptedArtifactBase & Readonly<{
        isDecrypted: false;
        availability: Readonly<{
            kind: 'locked';
            reason: ArtifactLockedReason;
        }>;
        storageMode: 'plain' | 'e2ee';
        header?: null;
        rawHeader?: null;
        title: null;
        sessions?: undefined;
        draft?: undefined;
        body?: undefined;
    }>);

/**
 * Request to create a new artifact
 */
export interface ArtifactCreateRequest {
    owner?: ArtifactOwnerV1;
    recipientKeyEnvelopes?: ArtifactRecipientKeyEnvelopeInputV1[];
    reviewMetadata?: ReviewMetadataWriteV1;
    idScope?: ArtifactIdScopeV1;
    approvalState?: ApprovalArtifactStateV1 | null;
    approvalSessionId?: string | null;
    /** Stored write hint (legacy coarse or tagged exact), not the served Artifact.kind projection. */
    kind?: string;
    memoryDecisionSource?: CoordinationMessageRefV1;
    id: string;  // UUID generated client-side
    header: string;  // Base64 encoded encrypted header
    body: string;  // Base64 encoded encrypted body
    dataEncryptionKey: string;  // Base64 encoded encryption key (encrypted with user key)
    provenance?: string | null;
    provenanceDataEncryptionKey?: string | null;
    expectedOwnerContentPublicKeyFingerprint?: string;
    blob?: ArtifactBlobWriteV1;
}

/**
 * Request to update an existing artifact
 */
export interface ArtifactUpdateRequest {
    reviewMetadata?: ReviewMetadataWriteV1;
    approvalInputCustody?: import('@happier-dev/protocol/approvals/approvalInputCustody').ApprovalInputCustody;
    transcriptVisualPublication?: import('@happier-dev/protocol/sessions/messages/transcriptObservationV1').ApprovalTranscriptVisualPublicationV1;
    approvalState?: ApprovalArtifactStateV1 | null;
    approvalSessionId?: string | null;
    /** Stored write hint; served rows project coarse kind and separate kindHint. */
    kind?: string;
    memoryDecisionSource?: CoordinationMessageRefV1;
    provenance?: string | null;
    provenanceDataEncryptionKey?: string | null;
    expectedOwnerContentPublicKeyFingerprint?: string;
    /** Explicit null deliberately clears an existing binary head; omission is an ordinary write. */
    blob?: ArtifactBlobWriteV1 | null;
    header?: string;  // Base64 encoded encrypted header
    expectedHeaderVersion?: number;
    updateOperationId?: string;
    /** Full header-only CAS basis. Legacy per-field versions are omitted for this operation. */
    expectedMetadataRevision?: import('@happier-dev/protocol/artifacts/artifactRevisionV1').ArtifactRevisionV1;
    body?: string;  // Base64 encoded encrypted body
    expectedBodyVersion?: number;
}

/**
 * Response from update operation
 */
export type ArtifactUpdateResponse = 
    | {
        success: true;
        headerVersion?: number;
        bodyVersion?: number;
        approvalProfileConnectionsNeedUpdate?: boolean;
    }
    | {
        success: false;
        error: 'version-mismatch';
        currentHeaderVersion?: number;
        currentBodyVersion?: number;
        currentHeader?: string;
        currentBody?: string;
    };
