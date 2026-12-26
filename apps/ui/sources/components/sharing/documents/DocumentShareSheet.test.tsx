import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeferred, flushHookEffects, renderHook, renderScreen } from '@/dev/testkit';
import { AccountProfileSchema} from '@happier-dev/protocol/account/profile';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-key';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, decodePlainArtifactStoredContent, encodePlainArtifactStoredContent} from '@happier-dev/protocol/storage/artifactStoredContent';
import { PluginProjectionV2Schema} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { tryWriteServerEnabledBitInPlace } from '@happier-dev/protocol/features/serverEnabledBit';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { primeServerFeaturesSnapshot, resetServerFeaturesClientForTests } from '@/sync/api/capabilities/serverFeaturesClient';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getStorage } from '@/sync/domains/state/storage';
import { DocumentShareSheet } from './DocumentShareSheet';
import { showDocumentShareSheet } from './showDocumentShareSheet';
import { artifactHtmlBundleFromBodyV1, ARTIFACT_HTML_BUNDLE_MIME_V1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import { hashArtifactBinaryContent } from '@/sync/domains/artifacts/artifactBinaryContent';
import { encodeBase64 } from '@/encryption/base64';
import { useDocumentShareController } from './useDocumentShareController';
import { useApprovalProfileDefault } from '@/hooks/approvals/useApprovalProfileDefault';
import { useProjectDashboardDocument } from '@/components/widgets/area/useProjectDashboardDocument';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { ArtifactAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { deriveAccountPrivateArtifactCreateIdentityV1 } from '@happier-dev/protocol/artifacts/idScope';
import { isWorkflowPublicationHeaderV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { ArtifactSignedInLinkCreateRequestV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { REVIEW_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1, CloudDesignPreviewPublicationUpdateV1Schema,
    StoredContentPublicShareCreateRequestV1Schema, type CloudDesignPreviewPublicationV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { projectBotTemplateArtifactHeaderV1 } from '@happier-dev/protocol/bots/templates/botTemplateV1';
import { useDocumentPublicLinkController } from './useDocumentPublicLinkController';
import { DocumentPublicLinkSection } from './DocumentPublicLinkSection';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';
import { buildWidgetDefinitionArtifactHeaderV1, buildWidgetSurfaceArtifactHeaderV1, buildWidgetSurfaceArtifactIdV1, WIDGET_DEFINITION_ARTIFACT_KIND_V1, WidgetAreaLayoutV1Schema, WidgetAreaLayoutV1StoredSchema, WidgetDefinitionV1Schema, type WidgetDefinitionV1, type WidgetInputBindingsV1 } from '@happier-dev/protocol/widgets';
import { widgetInstalledPackage, widgetProjectionEntry } from '@/dev/testkit/fixtures/pluginWidgetProjectionFixtures';
import { AppShellPluginUiProjectionValueProvider } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { normalizePluginUiProjection } from '@/sync/domains/plugins/ui/projection';
import { NO_TEAM_CAPABILITIES_V1, resolveTeamAdmissionProjectionV1, TeamsPageV1Schema } from '@happier-dev/protocol/teams';
import { resetScopedHomeActionExecutorsForTests } from '@/sync/ops/actions/scopedHomeActionExecutor';
import { t } from '@/text';
import { MEMORY_DOC_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/prompts/library/memoryDocV1';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createArtifactListHttpResponse, createArtifactReadBatchHttpResponse, projectArtifactStoredKind } from '@/dev/testkit/harness/artifactStoreBoundary';
import { deriveArtifactStoredKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { ACCOUNT_DIRECTORY_ME_HTTP_PATH_V1, buildAccountDirectoryLinkHttpPathV1 } from '@happier-dev/protocol/auth/accountDirectory';
import { accountDirectoryAuthCredentials } from '@/auth/storage/tokenStorage';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { ArtifactEncryption } from '@/sync/encryption/artifactEncryption';
import { resolveSelectedAccountServiceEndpoint, setAccountServiceEndpoint } from '@/sync/domains/server/serverProfiles';
import { HAPPIER_CLOUD_ORIGIN } from '@happier-dev/cli-common/happierCloud';
import { useRouter } from 'expo-router';
import { storage } from '@/sync/domains/state/storage';
import { createAccountServiceDesignPreviewPublicationClient } from '@/sync/api/accountDirectory/accountServiceDesignPreviewPublicationClient';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import {
    preparePluginAccountCollectionContractV1,
    PLUGIN_COLLECTION_CONTRACT_HTTP_PATH_V1,
    PLUGIN_COLLECTION_QUERY_HTTP_PATH_V1,
} from '@happier-dev/protocol/plugins/data/collectionsV1';
import { PLUGIN_DATA_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION } from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { recordAccountStoredContentServerRequirements } from '@/sync/http/accountStoredContentCompatibility';

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
installDisconnectedServerSocketBoundary();
vi.mock('expo-file-system', async () =>
    (await import('@/dev/testkit/mocks/expoFileSystem')).createExpoFileSystemFileMock().module);
// The virtualized list is a third-party rendering boundary; the testkit owns it.
vi.mock('@legendapp/list/react-native', async () => {
    const { createLegendListModuleMock } = await import('@/dev/testkit/mocks/legendList');
    return createLegendListModuleMock({ renderItems: true, renderItemLimit: 40 });
});
vi.mock('@/components/ui/accessibility/announceAccessibilityMessage', () => ({ announceAccessibilityMessage: vi.fn() }));
const modal = vi.hoisted(() => ({ alert: vi.fn(), confirm: vi.fn(async () => true) }));
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ renderCustomModals: true, spies: modal }).module;
});

// Load the genuine generic approval presentation after platform boundaries are installed,
// before the sheet harness replaces timers for its debounced controls.
const { useApprovalDecisionHandler } = await import('@/components/tools/shell/approvals/useApprovalDecisionHandler');
await import('@/components/sharing/publicLinkApprovalPreparation');
const { Modal: renderedModalHost, ModalProvider } = await import('@/modal');
const showNetworkConfirmation = vi.mocked(renderedModalHost.show);
const confirmAction = vi.mocked(renderedModalHost.confirm);

/**
 * HTTP is the sheet's boundary: the real Action front door, its policy, the Artifact grant Actions,
 * the document-kind adapters and the Home's account context all run. The fake Home keeps one stored
 * document and its grant list and answers the routes the way the server does.
 */
const host = vi.hoisted(() => ({
    serverId: '',
    /** Grant requests the Home received: `GET`, or the mutation with its body. */
    requests: [] as Array<Readonly<{ method: string; body?: Record<string, unknown> }>>,
    access: 'owner' as import('@happier-dev/protocol/artifacts/artifactAccessV1').ArtifactCallerAccessV1 | null,
    ownerAccountId: 'owner',
    /** Set while a Team owns the document; its rows name no owner Account. */
    teamOwned: null as Readonly<{ owner: Readonly<{ kind: 'team'; teamId: string }>; canManageGrants: boolean; canDelete: boolean }> | null,
    revokeOnRemove: false,
    grants: [] as any[],
    grantStatus: 200,
    grantFailureMethod: null as string | null,
    /** The Home's receipt for a new person predates the key this app then writes; its next roster read has it. */
    receiptPredatesKeys: false,
    grantError: 'not_found',
    grantErrorBody: null as object | null,
    reviewedMissingAudience: undefined as readonly import('@happier-dev/protocol/teams/principal').PrincipalRefV1[] | undefined,
    rejectedReviewAccountId: null as string | null,
    grantGate: null as Promise<void> | null,
    grantReadGate: null as Promise<void> | null,
    document: { header: {} as Record<string, unknown>, body: '' },
    publicShare: null as import('@happier-dev/protocol/sharing/storedContentPublicShareV1').StoredContentPublicShareV1 | null,
    olderWorkflowShare: null as import('@happier-dev/protocol/sharing/storedContentPublicShareV1').StoredContentPublicShareV1 | null,
    publicRequests: [] as Array<Readonly<{ method: string; body?: unknown }>>,
    // The Home keeps a document's signed-in link apart from its guest link: own routes, own row.
    signedInShare: null as import('@happier-dev/protocol/sharing/storedContentPublicShareV1').StoredContentPublicShareV1 | null,
    signedInRequests: [] as Array<Readonly<{ method: string; body?: unknown }>>,
    signedInListError: null as string | null,
    signedInDeleteError: null as string | null,
    publicCreateError: null as string | null,
    publicCreateErrorBody: null as object | null,
    publicListError: null as string | null,
    publicAuditError: null as string | null,
    networkAtPublicCreate: [] as unknown[],
    publicDeleteError: null as string | null,
    publicUpdateError: null as string | null,
    cloudPublication: null as CloudDesignPreviewPublicationV1 | null,
    cloudRequests: [] as Array<Readonly<{ path: string; method: string; accountId: string | null }>>,
    cloudUnreachable: false,
    previewAssociationReads: null as number | null,
    previewAssociationReadGate: null as Promise<void> | null,
    documentUpdates: [] as Array<Readonly<Record<string, unknown>>>,
    documentUpdateGate: null as Promise<void> | null,
    documentUpdateError: null as string | null,
    rewidenAfterNetworkUpdate: false,
    approvalUpdateIds: [] as string[],
    workflowPublications: new Map<string, import('@/sync/domains/artifacts/artifactTypes').Artifact>(),
    artifactRequests: [] as Array<Readonly<{ home: string; method: string; path: string; accountId: string | null }>>,
    approvalArtifacts: new Map<string, import('@/sync/domains/artifacts/artifactTypes').Artifact>(),
    documentVersion: 1,
    binaryHtml: false,
    blobUnavailable: false,
    settings: {} as Record<string, unknown>,
    attachedWorkflows: [] as import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1').WorkflowAttachedTriggerV1[],
    attachedWorkflowPages: [] as import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1').WorkflowAttachedTriggerPageV1[],
    automationQueries: [] as unknown[],
    /** Set while the Home keeps shared folders: what it was asked to create. */
    sharedFolderCreates: null as Array<unknown> | null,
}));

/** A saved Workflow linked to the shared approval profile; its grants reuse the fixture's one roster. */
const LINKED_WORKFLOW_ID = '33333333-3333-4333-8333-333333333333';
const HOME_ENDPOINT = 'https://document-share-sheet.test';
const CLOUD_ENDPOINT = 'https://document-share-focused.test';
const CLOUD_IDENTITY = 'srv_document_share_cloud';
const CLOUD_ACCOUNT = 'cloud-owner';
const CLOUD_PREVIEW_ID = 'e95aec56-6c8d-4c12-92f0-56ed44794850';
const CLOUD_DESTINATION = { endpoint: CLOUD_ENDPOINT, serverIdentityId: CLOUD_IDENTITY, accountId: CLOUD_ACCOUNT };

async function connectCloudAccount(target = { endpoint: CLOUD_ENDPOINT, serverIdentityId: CLOUD_IDENTITY }) {
    const previous = resolveSelectedAccountServiceEndpoint();
    await setAccountServiceEndpoint({ url: target.endpoint, serverIdentityId: target.serverIdentityId, source: 'user' });
    const token = `header.${Buffer.from(JSON.stringify({ sub: CLOUD_ACCOUNT })).toString('base64url')}.signature`;
    await accountDirectoryAuthCredentials.set(target, { token });
    return async () => {
        await accountDirectoryAuthCredentials.remove(target);
        await setAccountServiceEndpoint(previous);
    };
}
const WORKFLOW_DOCUMENT = {
    header: { kind: 'workflow-definition.v1', definitionId: 'wf-1', revision: { headerVersion: 1, bodyVersion: 1 }, metadata: { title: 'Workflow' } },
    body: JSON.stringify({ kind: 'workflow-definition.v1', definition: { version: 1, inputs: [], defaults: {},
        blocks: [{ kind: 'step', id: 'step-1', document: { text: 'Saved prompt', attachments: [], references: [] },
            input: [], result: { kind: 'text' } }] } }),
};
const WORKFLOW_PUBLICATION_ID = deriveAccountPrivateArtifactCreateIdentityV1('owner',
    JSON.stringify(['workflow-publication.v1', 'wf-1']), null).artifactId;
const PROFILE_DOCUMENT = {
    header: { kind: 'launch-profile.v1', profileId: 'deploy', name: 'Deploy' },
    body: JSON.stringify({ kind: 'launch-profile.v1', profile: { v: 2, id: 'deploy', name: 'Deploy', createdAt: 1, updatedAt: 1 }, secretBindings: {} }),
};

function dashboardDocument(bindings: WidgetInputBindingsV1 = {}, authored?: WidgetDefinitionV1) {
    const surface = { serverId: host.serverId, accountId: 'owner', owner: { kind: 'project' as const, projectId: 'project' } };
    const definition = authored ?? WidgetDefinitionV1Schema.parse({ v: 1, id: 'metric', name: 'Metric',
        sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' },
        body: { kind: 'declarative', document: { version: 1, root: { kind: 'text', text: 'Metric' } } },
        inputs: { fields: [
            { path: 'connection', title: 'Connection', widget: 'json' },
            { path: 'label', title: 'Label', widget: 'text' },
        ] }, inputSchema: { type: 'object' }, provenance: { source: { kind: 'authored' } } });
    const layout = WidgetAreaLayoutV1Schema.parse({ v: 1, surface, name: 'Dashboard', items: [{ kind: 'widget', area: 'main', instance: {
            v: 1, id: 'metric', definition: { kind: 'inline', definition }, bindings,
        } }] });
    return { artifactId: buildWidgetSurfaceArtifactIdV1(surface), document: {
        header: buildWidgetSurfaceArtifactHeaderV1(layout),
        body: JSON.stringify(layout),
    } };
}

let servedHome: Awaited<ReturnType<typeof serveActionHomes>> | null = null;
let widgetHomeActive = false;
function binaryBlobId() { return `00000000-0000-4000-8000-${host.documentVersion.toString(16).padStart(12, '0')}`; }
/** The named documents this Home holds, on its exact and its batch read alike. */
const DOCUMENT_IDS = ['wf-1', 'visual', 'profile-1', 'invalid-document', LINKED_WORKFLOW_ID];
function storedArtifact(artifactId: string, document = host.document) {
    const bytes = new TextEncoder().encode(document.body);
    const body = host.binaryHtml ? { blobId: binaryBlobId(), mime: ARTIFACT_HTML_BUNDLE_MIME_V1,
        sizeBytes: bytes.length, sha256: hashArtifactBinaryContent(bytes) } : document.body;
    return { id: artifactId, header: encodePlainArtifactStoredContent(document.header),
        body: encodePlainArtifactStoredContent({ body }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        headerVersion: host.documentVersion, bodyVersion: host.documentVersion, seq: 1, createdAt: 1, updatedAt: 1,
        ownerAccountId: host.ownerAccountId, access: host.access, encryptionMode: 'plain' as const,
        publicAudience: host.publicShare ? 'retained' as const : 'none' as const };
}
function seedWorkflowPublication(share: NonNullable<typeof host.publicShare>) {
    host.publicShare = { ...share, subject: { kind: 'artifact', id: WORKFLOW_PUBLICATION_ID } };
    const header = { ...WORKFLOW_DOCUMENT.header, definitionId: WORKFLOW_PUBLICATION_ID, publication: true };
    host.workflowPublications.set(WORKFLOW_PUBLICATION_ID, { ...storedArtifact(WORKFLOW_PUBLICATION_ID, { ...WORKFLOW_DOCUMENT, header }),
        ...projectArtifactStoredKind(deriveArtifactStoredKindV1(header)), access: 'owner' });
}
async function serveHome(): Promise<void> {
    const teamPage = TeamsPageV1Schema.parse({
        items: [{ id: 'payments', name: 'Payments squad', description: null, logo: null, archivedAt: null,
            counts: { members: 1, suspendedMembers: 0, groups: 0, waitingInvitations: null },
            recovery: null, viewerRole: 'member', capabilities: { ...NO_TEAM_CAPABILITIES_V1, viewTeam: true },
            admission: resolveTeamAdmissionProjectionV1(), policy: { v: 1, sessionCreationPolicy: 'private_default',
                externalSharingPolicy: 'allowed', defaultSessionHistoryAccess: 'from_membership',
                admissionMode: 'invite_only', authenticationPolicy: null } }], nextCursor: null,
    });
    const served = await serveActionHomes({
        homes: [
            { key: 'home', serverUrl: HOME_ENDPOINT, accountId: 'owner', currentAccount: true, settings: host.settings },
            { key: 'focused', serverUrl: CLOUD_ENDPOINT, serverIdentityId: CLOUD_IDENTITY, accountId: 'another-owner' },
        ],
        route: async (request) => {
            if (request.path.startsWith('/v1/artifacts')) host.artifactRequests.push({
                home: request.home, method: request.method, path: request.path, accountId: request.accountId,
            });
            if (request.path === ACCOUNT_DIRECTORY_ME_HTTP_PATH_V1 && request.accountId === CLOUD_ACCOUNT) {
                return Response.json({ v: 1, accountId: CLOUD_ACCOUNT, encryptionMode: 'e2ee',
                    displayName: 'Cloud owner', avatar: null, linkedAuthenticationMethods: [] });
            }
            if (request.home === 'focused' && request.path === ACCOUNT_DIRECTORY_ME_HTTP_PATH_V1) {
                return Response.json({ error: 'invalid_token' }, { status: 401 });
            }
            if (request.home === 'home' && request.method === 'GET'
                && request.path === buildAccountDirectoryLinkHttpPathV1(CLOUD_IDENTITY)) {
                return request.accountId === 'owner'
                    ? Response.json({ v: 1, issuerSubjectId: CLOUD_ACCOUNT })
                    : Response.json({ error: 'directory_link_not_found' }, { status: 404 });
            }
            if (request.home === 'focused' && request.path.startsWith(CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1)) {
                host.cloudRequests.push({ path: request.path + request.url.search, method: request.method, accountId: request.accountId });
                if (host.cloudUnreachable) throw new TypeError('Cloud test transport unreachable');
                if (request.accountId === CLOUD_ACCOUNT && request.method === 'POST'
                    && request.path === CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1) {
                    return Response.json({ error: 'public_share_isolation_unavailable' }, { status: 503 });
                }
                const share = host.cloudPublication?.publicShare;
                const publicationPath = `${CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1}/${share?.subject.id}`;
                const addressedPath = request.method === 'GET' ? publicationPath : `${publicationPath}/${share?.id}`;
                if (request.accountId !== CLOUD_ACCOUNT || !host.cloudPublication || request.path !== addressedPath) {
                    return Response.json({ error: 'public_share_unavailable' }, { status: 404 });
                }
                const previewBodyVersion = request.url.searchParams.get('previewBodyVersion');
                if (request.method === 'GET' && previewBodyVersion !== null
                    && Number(previewBodyVersion) !== host.cloudPublication.bodyVersion) {
                    return Response.json({ error: 'version-mismatch' }, { status: 409 });
                }
                if (request.method === 'PATCH') {
                    const { commentMode } = CloudDesignPreviewPublicationUpdateV1Schema.parse(request.body);
                    host.cloudPublication = { ...host.cloudPublication, publicShare: { ...host.cloudPublication.publicShare,
                        ...(commentMode ? { commentMode } : {}), updatedAt: host.cloudPublication.publicShare.updatedAt + 1 } };
                }
                if (request.method === 'DELETE') {
                    host.cloudPublication = null;
                    return Response.json({ success: true });
                }
                return Response.json(host.cloudPublication);
            }
            // The sheet targets its captured profile scope, not the focused Home's transport.
            if (request.home !== 'home') return undefined;
            if (host.previewAssociationReads !== null) {
                if (request.path === PLUGIN_COLLECTION_QUERY_HTTP_PATH_V1) {
                    host.previewAssociationReads += 1;
                    await host.previewAssociationReadGate;
                    return Response.json({ rows: [], changeCursor: 1 });
                }
                if (request.path === PLUGIN_COLLECTION_CONTRACT_HTTP_PATH_V1) {
                    const { manifest } = await import('@happier-dev/plugins-design');
                    const contribution = manifest.contributes?.accountCollections?.find(row => row.id === 'preview-sources');
                    if (!contribution) throw new Error('Missing Design Preview collection declaration');
                    const { normalized: contract } = preparePluginAccountCollectionContractV1({ pluginId: manifest.id, contribution });
                    return Response.json({ access: 'writable', contract });
                }
            }
            if (request.path === '/v3/automations/query' && request.method === 'POST') {
                host.automationQueries.push(request.body);
                if (request.body && typeof request.body === 'object' && 'details' in request.body && request.body.details === true) {
                    return Response.json({ automations: [], nextCursor: null });
                }
                const page = host.attachedWorkflowPages.shift();
                if (page) return Response.json({ automations: [], ...page });
                return Response.json({ automations: [], attached: host.attachedWorkflows,
                    nextCursor: null, skippedNotSharedCount: 0 });
            }
            if (request.path === '/v1/artifacts/read' && request.method === 'POST') {
                return createArtifactReadBatchHttpResponse(request.body, artifactId => {
                    const stored = host.approvalArtifacts.get(artifactId) ?? host.workflowPublications.get(artifactId);
                    if (stored) return { artifactId, ok: true, artifact: stored, recipientCensus: null };
                    if (host.access !== null && host.document.header.kind === 'approval-profile.v1' && artifactId === 'profile-artifact') {
                        return { artifactId, ok: true, artifact: storedArtifact(artifactId), recipientCensus: null };
                    }
                    const layout = host.document.header.kind === 'widget-area-layout.v1'
                        ? WidgetAreaLayoutV1Schema.safeParse(JSON.parse(host.document.body)) : null;
                    const documentIds = layout?.success ? [buildWidgetSurfaceArtifactIdV1(layout.data.surface)] : DOCUMENT_IDS;
                    return host.access !== null && documentIds.includes(artifactId)
                        ? { artifactId, ok: true, artifact: storedArtifact(artifactId), recipientCensus: null }
                        : { artifactId, ok: false, error: 'artifact_not_found', status: 404, retryable: false };
                });
            }
            if (request.path === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
            if (request.path === '/v1/teams/list') return Response.json(teamPage);
            if (request.path === '/v1/teams/groups/list') return Response.json({ items: [], nextCursor: null });
            if (request.path === '/v1/user/search') return Response.json({ users: [], nextCursor: null });
            if (request.path === '/v1/account/entity-rows/connected-accounts/purposes' && request.method === 'GET') {
                return Response.json({ status: 'present', revision: 1,
                    content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [] } } } });
            }
            if (request.path === '/v1/artifacts' && request.method === 'POST') {
                const input = request.body as import('@/sync/domains/artifacts/artifactTypes').ArtifactCreateRequest;
                const header = decodePlainArtifactStoredContent(input.header);
                const workflowPublication = header !== null && typeof header === 'object' && isWorkflowPublicationHeaderV1(header as Record<string, unknown>);
                if (!workflowPublication && (!header || typeof header !== 'object' || !('kind' in header) || header.kind !== 'approval_request.v1')) {
                    return Response.json({ error: 'unsupported_artifact_kind' }, { status: 400 });
                }
                // A Home keeps the id's scope to itself and says with every row whether a public link reaches it.
                const { idScope: _idScope, ...stored } = input;
                const artifact = { ...stored, ...projectArtifactStoredKind(input.kind), ownerAccountId: 'owner', access: 'owner' as const, encryptionMode: 'plain' as const,
                    publicAudience: 'none' as const, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
                (workflowPublication ? host.workflowPublications : host.approvalArtifacts).set(input.id, artifact);
                return Response.json(artifact);
            }
            if (request.path === '/v1/artifacts' && request.method === 'GET') {
                if (host.document.header.kind === 'approval-profile.v1') {
                    return createArtifactListHttpResponse(request.url, host.access === null ? [] : [{
                        ...storedArtifact('profile-artifact'), access: host.access,
                        ...projectArtifactStoredKind(deriveArtifactStoredKindV1(host.document.header)),
                    }]);
                }
                // The widget catalog enumerates the Home's real inventory, even for inline definitions.
                const layout = WidgetAreaLayoutV1Schema.safeParse(host.document.header.kind === 'widget-area-layout.v1'
                    ? JSON.parse(host.document.body) : null);
                return Response.json(host.access === null || !layout.success ? []
                    : [storedArtifact(buildWidgetSurfaceArtifactIdV1(layout.data.surface))]);
            }
            if (request.path.startsWith('/v1/public-shares') || request.path.startsWith('/v1/artifact-signed-in-links')) {
                const signed = request.path.startsWith('/v1/artifact-signed-in-links');
                (signed ? host.signedInRequests : host.publicRequests).push({ method: request.method, ...(request.body ? { body: request.body } : {}) });
                if (request.path.endsWith('/access-log') && host.publicAuditError) return Response.json({ error: host.publicAuditError }, { status: 403 });
                if (request.path.endsWith('/access-log')) return Response.json({ accessLog: [{ id: 'visit-1',
                    accessedAt: 1780000000000, ipAddress: '192.0.2.1', userAgent: 'Browser' }] });
                if (request.method === 'POST') {
                    if (host.document.header.kind === 'html') {
                        host.networkAtPublicCreate.push(JSON.parse(host.document.body).requestedCapabilities);
                    } else if (host.document.header.kind === 'widget-definition.v1') {
                        host.networkAtPublicCreate.push(JSON.parse(host.document.body).networkOverride);
                    }
                    if (host.publicCreateError || host.publicCreateErrorBody) {
                        return Response.json(host.publicCreateErrorBody ?? { error: host.publicCreateError }, { status: 503 });
                    }
                    const signedInput = signed ? ArtifactSignedInLinkCreateRequestV1Schema.parse(request.body) : null;
                    const input = StoredContentPublicShareCreateRequestV1Schema.parse(signedInput ? {
                        subject: { kind: 'artifact', id: signedInput.artifactId }, lookupId: signedInput.lookupId,
                        keyDerivation: 'fragment_v1',
                    } : request.body);
                    // Like the Home, a Workflow copy mutation commits with its share and reports the copy's new revision.
                    const mutation = input.workflowCopyMutation;
                    const copy = mutation ? host.workflowPublications.get(input.subject.id) : undefined;
                    if (mutation && (copy?.headerVersion !== mutation.expectedHeaderVersion || copy?.bodyVersion !== mutation.expectedBodyVersion)) {
                        return Response.json({ error: 'version_mismatch' }, { status: 409 });
                    }
                    const workflowCopyRevision = copy && mutation
                        ? { headerVersion: copy.headerVersion + 1, bodyVersion: (copy.bodyVersion ?? 0) + 1 } : undefined;
                    if (copy && mutation && workflowCopyRevision) {
                        host.workflowPublications.set(input.subject.id, { ...copy, header: mutation.header, body: mutation.body, ...workflowCopyRevision });
                    }
                    const created = { id: 'share-1', subject: input.subject, expiresAt: input.expiresAt ?? null,
                        maxUses: input.maxUses ?? null, useCount: 0, isConsentRequired: input.isConsentRequired ?? false,
                        networkOff: input.networkOff ?? false, createdAt: 1, updatedAt: 1, keyDerivation: input.keyDerivation,
                        ...(signed ? { audience: 'signed_in' as const } : {}) };
                    if (signed) host.signedInShare = created; else host.publicShare = created;
                    return Response.json({ publicShare: created, viewerOrigin: 'https://document-share-sheet.test',
                        ...(workflowCopyRevision ? { workflowCopyRevision } : {}) });
                }
                if (request.method === 'PATCH') {
                    if (host.publicUpdateError) return Response.json({ error: host.publicUpdateError }, { status: 409 });
                    const { artifactId: _artifactId, ...settings } = request.body as Record<string, unknown>;
                    host.publicShare = { ...host.publicShare!, ...settings, updatedAt: host.publicShare!.updatedAt + 1 };
                    return Response.json({ publicShare: host.publicShare });
                }
                if (request.method === 'DELETE') {
                    const refusal = signed ? host.signedInDeleteError : host.publicDeleteError;
                    if (refusal) return Response.json({ error: refusal }, { status: 403 });
                    if (signed) host.signedInShare = null;
                    else if (host.olderWorkflowShare && request.path === `/v1/public-shares/${host.olderWorkflowShare.id}`) host.olderWorkflowShare = null;
                    else host.publicShare = null;
                    return Response.json({ success: true });
                }
                const refusal = signed ? host.signedInListError : host.publicListError;
                if (refusal) return Response.json({ error: refusal }, { status: 403 });
                const shares = signed ? [host.signedInShare] : [host.publicShare, host.olderWorkflowShare];
                const subjectId = request.url.searchParams.get(signed ? 'artifactId' : 'subjectId');
                return Response.json({ publicShares: shares.filter(share => share?.subject.id === subjectId) });
            }
            if (request.path.endsWith(`/blobs/${binaryBlobId()}`)) return host.blobUnavailable
                ? Response.json({ error: 'content_unavailable' }, { status: 404 }) : Response.json({
                blobId: binaryBlobId(), content: { t: 'plain', v: encodeBase64(new TextEncoder().encode(host.document.body)) },
            });
            if (host.sharedFolderCreates !== null) {
                const folder = { id: 'folder-new', name: 'Launch', parentId: null, projectKey: null, ownerAccountId: 'owner', access: 'owner' };
                if (request.path === '/v1/artifact-folders') {
                    if (request.method === 'GET') return Response.json({ folders: [] });
                    host.sharedFolderCreates.push(request.body);
                    return Response.json(folder);
                }
                if (request.path.endsWith('/folder/preview')) return Response.json({ currentFolderId: null, accessLost: [], accessDowngraded: [] });
                if (request.path.endsWith('/folder')) return Response.json(request.method === 'GET' ? { folder: null } : { folder, prepare: [] });
            }
            const route = /^\/v1\/artifacts\/([^/]+)(\/access\/grants|\/content\/binary)?$/.exec(request.path);
            if (!route) return undefined;
            const artifactId = decodeURIComponent(route[1]!);
            const stored = host.approvalArtifacts.get(artifactId) ?? host.workflowPublications.get(artifactId);
            if (stored && route[2] === '/access/grants') {
                return Response.json({ artifactId, ownerAccountId: stored.ownerAccountId, access: stored.access, grants: [] });
            }
            if (stored && request.method === 'GET') return Response.json(stored);
            if (stored && request.method === 'POST') {
                const update = request.body as import('@/sync/domains/artifacts/artifactTypes').ArtifactUpdateRequest;
                if (update.expectedHeaderVersion !== undefined && update.expectedHeaderVersion !== stored.headerVersion
                    || update.expectedBodyVersion !== undefined && update.expectedBodyVersion !== stored.bodyVersion) {
                    return Response.json({ error: 'version_conflict' }, { status: 409 });
                }
                const next = { ...stored, ...(update.header === undefined ? {} : { header: update.header }),
                    ...(update.body === undefined ? {} : { body: update.body }),
                    // Who saved a body belongs to that body alone; a Home never carries it to the next one.
                    ...(update.body === undefined ? {} : { provenance: update.provenance ?? null }),
                    ...(update.provenanceDataEncryptionKey === undefined ? {} : { provenanceDataEncryptionKey: update.provenanceDataEncryptionKey }),
                    headerVersion: stored.headerVersion + (update.header === undefined ? 0 : 1),
                    bodyVersion: (stored.bodyVersion ?? 0) + (update.body === undefined ? 0 : 1) };
                if (host.workflowPublications.has(artifactId)) host.workflowPublications.set(artifactId, next);
                else {
                    host.approvalArtifacts.set(artifactId, next);
                    host.approvalUpdateIds.push(artifactId);
                }
                return Response.json({ success: true, headerVersion: next.headerVersion, bodyVersion: next.bodyVersion,
                    ...(update.header === undefined ? {} : { header: update.header }),
                    ...(update.body === undefined ? {} : { body: update.body }) });
            }
            // Only the named document fixtures exist before an approval is created. In particular,
            // the real approval owner must observe a miss for its fresh exact-id existence read.
            // Stored layouts may contain additive fields; retain the raw response for private-choice review.
            const layout = host.document.header.kind === 'widget-area-layout.v1'
                ? WidgetAreaLayoutV1StoredSchema.safeParse(JSON.parse(host.document.body)) : null;
            const documentIds = layout?.success ? [buildWidgetSurfaceArtifactIdV1(layout.data.surface)]
                : DOCUMENT_IDS;
            if (!documentIds.includes(artifactId)) return Response.json({ error: 'not_found' }, { status: 404 });
            if (route[2] !== '/access/grants') {
                if (host.access === null) return Response.json({ error: 'not_found' }, { status: 404 });
                if (request.method === 'POST') {
                    const update = request.body as import('@/sync/domains/artifacts/artifactTypes').ArtifactUpdateRequest;
                    host.documentUpdates.push(request.body as Record<string, unknown>);
                    if (host.documentUpdateError) return Response.json({ error: host.documentUpdateError }, { status: 403 });
                    if (host.documentUpdateGate) await host.documentUpdateGate;
                    const header = update.header === undefined ? host.document.header : decodePlainArtifactStoredContent(update.header);
                    const envelope = update.body === undefined ? { body: host.document.body } : decodePlainArtifactStoredContent(update.body);
                    if (!header || typeof header !== 'object' || Array.isArray(header)
                        || !envelope || typeof envelope !== 'object' || !('body' in envelope) || typeof envelope.body !== 'string') {
                        return Response.json({ error: 'invalid_content' }, { status: 400 });
                    }
                    // Opened HTTP fixture metadata is checked above; its extensible keys belong to the stored-content boundary.
                    host.document = { header: header as Record<string, unknown>, body: envelope.body };
                    host.binaryHtml = false;
                    host.documentVersion += 1;
                    const committedVersion = host.documentVersion;
                    if (host.rewidenAfterNetworkUpdate) {
                        host.document = { ...host.document, body: JSON.stringify({ ...JSON.parse(host.document.body),
                            requestedCapabilities: { network: 'open' } }) };
                        host.documentVersion += 1;
                    }
                    return Response.json({ success: true, headerVersion: committedVersion, bodyVersion: committedVersion,
                        ...(update.header === undefined ? {} : { header: update.header }),
                        ...(update.body === undefined ? {} : { body: update.body }) });
                }
                return Response.json(storedArtifact(artifactId));
            }
            if (request.method === 'GET' && host.grantReadGate) await host.grantReadGate;
            const input = request.body as any;
            host.requests.push({ method: request.method, ...(input ? { body: input } : {}) });
            if (host.grantStatus !== 200 && (host.grantFailureMethod === null || request.method === host.grantFailureMethod)) {
                return Response.json(host.grantErrorBody ?? { error: host.grantError }, { status: host.grantStatus });
            }
            if (host.access === null) return Response.json({ error: 'not_found' }, { status: 404 });
            if (request.method === 'PUT' && input.principal.kind === 'account' && input.principal.accountId === host.rejectedReviewAccountId) {
                return Response.json({ error: 'artifact_subject_ineligible' }, { status: 403 });
            }
            if (request.method === 'PUT' && host.grantGate) await host.grantGate;
            const same = (row: any) => JSON.stringify(row.principal) === JSON.stringify(input.principal);
            if (request.method === 'PUT') {
                const display = host.grants.find(same)?.display ?? (input.principal.kind === 'team' ? { name: 'Payments squad' } : { name: 'Someone' });
                host.grants = [...host.grants.filter((row) => !same(row)),
                    { principal: input.principal, accessLevel: input.accessLevel, createdByAccountId: 'owner', createdAt: 1, display,
                        ...(host.receiptPredatesKeys ? { readiness: keyReadiness({ readyCount: 1 }) } : {}) }];
                // The HTTP fixture models the server's next audience review after its acknowledged Account grant.
                host.reviewedMissingAudience = host.reviewedMissingAudience?.filter(principal => JSON.stringify(principal) !== JSON.stringify(input.principal));
            }
            if (request.method === 'DELETE') host.grants = host.grants.filter((row) => !same(row));
            if (request.method === 'DELETE' && host.revokeOnRemove) host.access = null;
            return Response.json({ artifactId, ...(host.teamOwned ?? { ownerAccountId: host.ownerAccountId }), access: host.access, grants: host.access === null ? []
                : request.method === 'PUT' && host.receiptPredatesKeys
                    ? host.grants.map(row => same(row) ? { ...row, readiness: keyReadiness({ pendingCount: 1 }) } : row) : host.grants,
                ...(request.method === 'GET' && request.url.searchParams.has('requestedAudience') && host.reviewedMissingAudience !== undefined
                    ? { missingAudience: host.reviewedMissingAudience } : {}),
                ...(request.method === 'GET' ? {} : { changed: true }) });
        },
    });
    host.serverId = served.homes.home!.id;
    const features = createRootLayoutFeaturesResponse();
    if (!tryWriteServerEnabledBitInPlace(features, 'sharing.public', true)) throw new Error('Unable to enable public sharing');
    if (!tryWriteServerEnabledBitInPlace(features, 'teams', true)) throw new Error('Unable to enable Team directories');
    primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } });
    const sheetScope = { serverId: host.serverId, accountId: 'owner' };
    getStorage().setState({ profileScope: sheetScope, settingsScope: sheetScope });
    servedHome = served;
}

const keyReadiness = (counts: Readonly<{ readyCount?: number; pendingCount?: number }>) => ({ readyCount: 0, pendingCount: 0, ...counts,
    unavailableCounts: { plain_account: 0, encryption_setup_required: 0, encryption_inconsistent: 0 } });
const ana = { principal: { kind: 'account', accountId: 'ana' }, accessLevel: 'edit', createdByAccountId: 'owner', createdAt: 1,
    display: { name: 'Ana Silva', username: 'ana' } };
const studio = { principal: { kind: 'team', teamId: 'studio' }, accessLevel: 'view', createdByAccountId: 'owner', createdAt: 2,
    display: { name: 'Studio' } };

function renderedTestIds(screen: Awaited<ReturnType<typeof renderScreen>>, prefix: string): string[] {
    // A pressable renders more than one host node carrying its testID; keep each id once, in render order.
    return [...new Set(screen.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith(prefix)
        && typeof node.type === 'string').map((node) => node.props.testID as string))];
}

async function settle() {
    await flushHookEffects({ runOnlyPendingTimers: true });
    await flushHookEffects();
}

async function activateWidgetHome(inputApproval: 'default' | 'waived' = 'default') {
    vi.useRealTimers();
    if (inputApproval === 'waived') {
        // These mutation cases exercise a person's persisted UI policy waiver, not an executor bypass.
        host.settings.actionsSettingsV1 = { v: 1, actions: {}, approvalWaivedSurfaces: {
            'widgets.item.inputs.reset': ['ui'],
            'widgets.item.inputs.set': ['ui'],
        } };
    }
    if (!servedHome) throw new Error('Expected the served Home fixture');
    servedHome.replaceAccountSettings('home', { settings: host.settings, version: 2 });
    await loadSyncSingletonForTests();
    const { setActiveServer } = await import('@/sync/domains/server/serverRuntime');
    const { TokenStorage } = await import('@/auth/storage/tokenStorage');
    const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
    await setActiveServer({ serverId: host.serverId });
    const credentials = await TokenStorage.getCredentialsForServerUrl('https://document-share-sheet.test');
    if (!credentials) throw new Error('Expected the widget Home credential fixture');
    await restoreConnectionToActiveServer(credentials);
    widgetHomeActive = true;
    const scope = { serverId: host.serverId, accountId: 'owner' };
    getStorage().setState({ profile: AccountProfileSchema.parse({ id: 'owner' }), profileScope: scope, settingsScope: scope });
    const { settingsParse } = await import('@/sync/domains/settings/settings');
    getStorage().getState().applySettingsForScope(scope, settingsParse(host.settings), 1);
    vi.useFakeTimers();
}

async function readStoredApproval(artifactId: string) {
    const stored = host.approvalArtifacts.get(artifactId);
    const content = stored?.body ? decodePlainArtifactStoredContent(stored.body) : null;
    if (!content || typeof content !== 'object' || !('body' in content) || typeof content.body !== 'string') {
        throw new Error('Expected the persisted approval request content');
    }
    const { ApprovalRequestV2Schema} = await import('@happier-dev/protocol/approvals/approvalRequestV1');
    return ApprovalRequestV2Schema.parse(JSON.parse(content.body));
}

async function createGenericArtifactApproval(updateApproval = false) {
    host.settings.actionsSettingsV1 = { v: 1, actions: {
        ...(updateApproval ? { 'artifact.update': { approvalRequiredSurfaces: ['ui'] } } : {}),
    } };
    await activateWidgetHome();
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    const { ActionApprovalRequestCreatedResultSchema } = await import('@happier-dev/protocol/actions/actionExecutionResult');
    const result = await createDefaultActionExecutor().execute('artifact.public_link.create', {
        artifactId: 'visual', isConsentRequired: true,
    }, {
        surface: 'agent', serverId: host.serverId, expectedAccountId: 'owner', actionRequestId: 'original-agent-artifact-share',
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (!result.ok) throw new Error(result.error);
    return ActionApprovalRequestCreatedResultSchema.parse(result.result).artifactId;
}

async function startGenericArtifactDecision(artifactId: string) {
    const approval = await readStoredApproval(artifactId);
    const hook = await renderHook(() => useApprovalDecisionHandler({ id: artifactId, header: null }, approval, '', host.serverId));
    let decision: Promise<boolean> | undefined;
    let failure: unknown;
    let settled: boolean | undefined;
    await act(async () => {
        decision = hook.getCurrent()('approve');
        void decision.then(value => { settled = value; }, error => { failure = error; });
    });
    await waitForHomeGovernance(() => expect(showNetworkConfirmation.mock.calls.length > 0 || failure !== undefined || settled !== undefined).toBe(true));
    if (failure !== undefined) throw failure;
    expect(showNetworkConfirmation.mock.calls.length, JSON.stringify({ approval, settled })).toBeGreaterThan(0);
    const { PublicLinkNetworkConfirmation } = await import('@/components/sharing/PublicLinkNetworkConfirmation');
    type ConfirmationProps = React.ComponentProps<typeof PublicLinkNetworkConfirmation>;
    // The modal host is the external rendering boundary; mount its real component and props.
    const configuration = showNetworkConfirmation.mock.lastCall![0] as {
        component: typeof PublicLinkNetworkConfirmation; props: Omit<ConfirmationProps, 'onClose'>; onRequestClose?: () => void;
    };
    const screen = await renderScreen(React.createElement(configuration.component, { ...configuration.props,
        onClose: () => configuration.onRequestClose?.() }));
    return { hook, screen, decision: decision! };
}

// Render the real confirmation owner and answer its public controls at the presentation boundary.
async function answerNativeReview(decision: 'approve' | 'reject' = 'approve') {
    const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
    const control = `actions.confirmation-review.decision-${decision}`;
    await waitForHomeGovernance(() => expect(screen.findByTestId(control)).not.toBeNull());
    await screen.pressByTestIdAsync(control);
    await settle();
    await screen.unmount();
}

/** Suggestions list once someone starts adding: focus the sheet's search field, then let the list resolve. */
async function startAdding(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const input = screen.find(node => node.props?.testID === 'document-share-search' && typeof node.props.onFocus === 'function');
    await act(async () => { input.props.onFocus(); });
    await settle();
}

/** The closed diagnostic code a failure card carries behind its Details disclosure. */
function diagnosticCodes(screen: Awaited<ReturnType<typeof renderScreen>>, testID: string): unknown[] {
    return [...new Set(screen.findAll(node => node.props.testID === testID && typeof node.props.diagnosticCode === 'string')
        .map(node => node.props.diagnosticCode))];
}

async function openLinkFailureDetails(screen: Awaited<ReturnType<typeof renderScreen>>) {
    const details = screen.find(node => node.props.accessibilityLabel === t('approvals.technicalDetails') && typeof node.props.onPress === 'function');
    await act(async () => { details.props.onPress(); });
}

describe('DocumentShareSheet', () => {
    it('withdraws issued bearer custody on stale access and never recovers it from a later list', async () => {
        const hook = await renderHook(({ enabled, canManage }) => useDocumentPublicLinkController({ artifactId: 'wf-1',
            scope: { serverId: host.serverId, accountId: 'owner' }, enabled, canManage }),
        { initialProps: { enabled: true, canManage: true } });
        await settle();
        await act(async () => { await hook.getCurrent().create(); });
        expect(hook.getCurrent().shareUrl).toMatch(/#k=/);
        const create = hook.getCurrent().create;
        await hook.rerender({ enabled: false, canManage: false });
        expect(hook.getCurrent().shareUrl).toBeNull();
        await expect(create()).rejects.toThrow();
        await hook.rerender({ enabled: true, canManage: true });
        await settle();
        expect(hook.getCurrent().shareUrl).toBeNull();
        expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
    });

    it('starts a new shared folder in the Project the document belongs to', async () => {
        host.sharedFolderCreates = [];
        vi.mocked(renderedModalHost.prompt).mockResolvedValueOnce('Launch');
        try {
            const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" projectKey="project-checkout" />);
            await settle();
            await screen.pressByTestIdAsync('document-shared-folder.create');
            await settle();
            expect(host.sharedFolderCreates).toEqual([{ name: 'Launch', projectKey: 'project-checkout' }]);
        } finally { host.sharedFolderCreates = null; }
    });

    it.each(['admin', 'edit', 'view'] as const)('refuses public-link reads before a held roster settles for %s', async access => {
        const roster = createDeferred<void>();
        host.grantReadGate = roster.promise;
        host.access = access;
        host.ownerAccountId = 'someone-else';
        try {
            const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
            await settle();
            expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
            await act(async () => { roster.resolve(); });
            await settle();
            expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
            expect(screen.findByTestId('document-share-public-link')).toBeNull();
        } finally { roster.resolve(); host.grantReadGate = null; }
    });

    it('loads authorized links while the grant roster is pending without admitting mutations', async () => {
        const roster = createDeferred<void>();
        host.grantReadGate = roster.promise;
        try {
            const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
            await settle();
            expect(host.publicRequests.filter(request => request.method === 'GET')).toHaveLength(1);
            expect(screen.findByTestId('session-public-link-options')).toBeNull();
            expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([]);
            await act(async () => { roster.resolve(); });
            await settle();
            await screen.pressByTestIdAsync('document-share-public-link');
            expect(screen.findByTestId('session-public-link-options')).not.toBeNull();
        } finally { roster.resolve(); host.grantReadGate = null; }
    });

    it('keeps default saves independent of sharing refusal and preserves None versus inheritance', async () => {
        const group = { kind: 'group' as const, teamId: 'payments', groupId: 'release' };
        host.document = { header: { kind: 'approval-profile.v1', name: 'Release' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Release' } }) };
        host.grantStatus = 403;
        host.grantError = 'artifact_access_forbidden';
        await activateWidgetHome();
        const saved: (string | null | undefined)[] = [];
        const hook = await renderHook(() => useApprovalProfileDefault({
            scope: { serverId: host.serverId, accountId: 'owner' }, value: 'previous-profile', audience: [group],
            save: async value => { saved.push(value); },
        }));
        await act(async () => { hook.getCurrent().choose('profile-1'); });
        await waitForHomeGovernance(() => expect(hook.getCurrent().review.issue).toBeDefined());
        let result: Awaited<ReturnType<ReturnType<typeof hook.getCurrent>['submit']>> | undefined;
        await act(async () => { result = await hook.getCurrent().submit('share'); });
        expect(result).toMatchObject({ ok: false, phase: 'sharing', shared: [] });
        expect(saved).toEqual([]);
        await act(async () => { result = await hook.getCurrent().submit('save_only'); });
        expect(result).toEqual({ ok: true, shared: [] });
        expect(saved).toEqual(['profile-1']);
        await act(async () => { hook.getCurrent().choose(null); });
        await act(async () => { await hook.getCurrent().submit('cancel'); });
        expect(saved).toEqual(['profile-1']);
        await act(async () => { hook.getCurrent().choose(null); });
        await act(async () => { await hook.getCurrent().submit('save_only'); });
        await act(async () => { hook.getCurrent().choose(undefined); });
        await act(async () => { await hook.getCurrent().submit('save_only'); });
        expect(saved).toEqual(['profile-1', null, undefined]);
        expect(host.requests.filter(request => request.method === 'PUT')).toEqual([]);
        await hook.unmount();
    });

    it('shares a picked default profile with the reviewed Group before saving, and can instead save without sharing', async () => {
        const group = { kind: 'group' as const, teamId: 'payments', groupId: 'release' };
        host.document = { header: { kind: 'approval-profile.v1', name: 'Release' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Release' } }) };
        host.reviewedMissingAudience = [group];
        await activateWidgetHome();
        const saved: (string | null | undefined)[] = [];
        const hook = await renderHook(() => useApprovalProfileDefault({
            scope: { serverId: host.serverId, accountId: 'owner' }, value: undefined, audience: [group],
            save: async value => {
                expect(host.requests.filter(request => request.method === 'PUT')).toHaveLength(1);
                saved.push(value);
            },
        }));
        await settle();
        expect(host.requests).toEqual([]);
        await act(async () => { hook.getCurrent().choose('profile-1'); });
        await waitForHomeGovernance(() => expect(hook.getCurrent().review.missingAudience).toEqual([group]));
        expect(saved).toEqual([]);
        let result: Awaited<ReturnType<ReturnType<typeof hook.getCurrent>['submit']>> | undefined;
        await act(async () => { result = await hook.getCurrent().submit('share'); });
        expect(result).toEqual({ ok: true, shared: [group] });
        expect(saved).toEqual(['profile-1']);
        expect(host.requests.filter(request => request.method === 'PUT')[0]?.body).toMatchObject({ principal: group, accessLevel: 'view' });
        await act(async () => { hook.getCurrent().choose('another-profile'); });
        await settle();
        await act(async () => { result = await hook.getCurrent().submit('save_only'); });
        expect(result).toEqual({ ok: true, shared: [] });
        expect(saved).toEqual(['profile-1', 'another-profile']);
        await hook.unmount();
    });

    it('returns an admitted grant acknowledgement after selection changes without publishing it into the new review', async () => {
        const reader = { kind: 'account' as const, accountId: 'new-reader' };
        const gate = createDeferred<void>();
        host.grantGate = gate.promise;
        host.reviewedMissingAudience = [reader];
        const hook = await renderHook(({ artifactId }: { artifactId: string }) => useDocumentShareController({ artifactId,
            scope: { serverId: host.serverId, accountId: 'owner' }, requestedAudience: [reader] }),
            { initialProps: { artifactId: 'wf-1' } });
        await settle();
        let pending!: ReturnType<ReturnType<typeof useDocumentShareController>['shareMissingAudience']>;
        await act(async () => { pending = hook.getCurrent().shareMissingAudience(); });
        await waitForHomeGovernance(() => expect(host.requests.filter(request => request.method === 'PUT')).toHaveLength(1));
        await hook.rerender({ artifactId: 'another-workflow' });
        await settle();
        expect(hook.getCurrent().model.grants).not.toContainEqual(expect.objectContaining({ grant: reader }));
        await act(async () => { gate.resolve(); await pending; });
        expect(await pending).toEqual({ ok: true, shared: [reader] });
        expect(hook.getCurrent().model.grants).not.toContainEqual(expect.objectContaining({ grant: reader }));
        await hook.unmount();
    });
    it('refuses a retained Workflow audience review before writes after selection changes', async () => {
        const reader = { kind: 'account' as const, accountId: 'new-reader' };
        host.reviewedMissingAudience = [reader];
        const hook = await renderHook(({ artifactId }: { artifactId: string }) => useDocumentShareController({ artifactId,
            scope: { serverId: host.serverId, accountId: 'owner' }, requestedAudience: [reader] }),
            { initialProps: { artifactId: 'wf-1' } });
        await settle();
        expect(hook.getCurrent().missingAudience).toEqual([reader]);
        const submitOldReview = hook.getCurrent().shareMissingAudience;
        await hook.rerender({ artifactId: 'another-workflow' });
        let outcome: Awaited<ReturnType<typeof submitOldReview>> | undefined;
        await act(async () => { outcome = await submitOldReview(); });
        expect(outcome).toMatchObject({ ok: false, shared: [], error: { code: 'action_account_scope_changed' } });
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([]);
        await hook.unmount();
    });
    it('keeps a closed Workflow audience review idle and refuses a retained review after the selection changes', async () => {
        const reader = { kind: 'account' as const, accountId: 'new-reader' };
        host.reviewedMissingAudience = [reader];
        type Review = Readonly<{ artifactId: string; scope: { serverId: string; accountId: string };
            requestedAudience: readonly typeof reader[] }>;
        const hook = await renderHook(({ review }: { review: Review | null }) => useDocumentShareController(review),
            { initialProps: { review: null as Review | null } });
        await settle();
        expect(host.requests).toEqual([]);
        await hook.rerender({ review: { artifactId: 'wf-1', scope: { serverId: host.serverId, accountId: 'owner' },
            requestedAudience: [reader] } });
        await settle();
        expect(hook.getCurrent().missingAudience).toEqual([reader]);
        const submitOldReview = hook.getCurrent().shareMissingAudience;
        await hook.rerender({ review: null });
        await settle();
        let outcome: Awaited<ReturnType<typeof submitOldReview>> | undefined;
        await act(async () => { outcome = await submitOldReview(); });
        expect(outcome).toMatchObject({ ok: false, shared: [], error: { code: 'action_account_scope_changed' } });
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([]);
        await hook.unmount();
    });
    it('keeps declined sharing read-only and returns the acknowledged partial audience when a reviewed grant fails', async () => {
        const first = { kind: 'account' as const, accountId: 'new-reader' };
        const second = { kind: 'account' as const, accountId: 'declined-reader' };
        host.reviewedMissingAudience = [first, second];
        host.rejectedReviewAccountId = second.accountId;
        const hook = await renderHook(() => useDocumentShareController({ artifactId: 'wf-1',
            scope: { serverId: host.serverId, accountId: 'owner' }, requestedAudience: [{ kind: 'account', accountId: 'ana' }, first, second] }));
        await settle();
        expect(hook.getCurrent().missingAudience).toEqual([first, second]);
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([]);
        let outcome: Awaited<ReturnType<ReturnType<typeof useDocumentShareController>['shareMissingAudience']>> | undefined;
        await act(async () => { outcome = await hook.getCurrent().shareMissingAudience(); });
        await settle();
        expect(outcome).toMatchObject({ ok: false, shared: [first], error: { code: 'artifact_subject_ineligible' } });
        expect(host.requests.filter(request => request.method === 'PUT').map(request => request.body?.principal)).toEqual([first, second]);
        expect(host.grants.some(row => row.principal.accountId === first.accountId)).toBe(true);
        expect(host.grants.some(row => row.principal.accountId === second.accountId)).toBe(false);
        host.reviewedMissingAudience = [second];
        host.rejectedReviewAccountId = null;
        await act(async () => { hook.getCurrent().retryContent(); });
        await settle();
        await act(async () => { outcome = await hook.getCurrent().shareMissingAudience(); });
        expect(outcome).toEqual({ ok: true, shared: [second] });
        expect(hook.getCurrent().missingAudience).toEqual([]);
        expect(host.requests.filter(request => request.method === 'PUT').map(request => request.body?.principal)).toEqual([first, second, second]);
        await hook.unmount();
    });
    it.each([true, false])('follows the Home on who may share a Team-owned document (may share: %s)', async mayShare => {
        host.access = 'admin';
        host.teamOwned = { owner: { kind: 'team', teamId: 'studio' }, canManageGrants: mayShare, canDelete: mayShare };
        try {
            const hook = await renderHook(() => useDocumentShareController({ artifactId: 'wf-1', scope: { serverId: host.serverId, accountId: 'owner' } }));
            await settle();
            const { model, audience } = hook.getCurrent();
            expect(model.editable).toBe(mayShare);
            expect(model.owner).toBeNull();
            expect(audience?.[0]).toEqual({ kind: 'team', teamId: 'studio' });
            const level = model.grants.find(row => row.principal.ref.kind === 'account' && row.principal.ref.accountId === 'ana')?.level;
            expect(level?.kind === 'editable' && level.options.includes('admin')).toBe(mayShare);
            await hook.unmount();
        } finally { host.teamOwned = null; host.access = 'owner'; }
    });
    it.each(['database_transaction_conflict_exhausted', 'database_transaction_timeout'])('keeps %s visible and retries an idempotent grant change', async code => {
        const hook = await renderHook(() => useDocumentShareController({ artifactId: 'wf-1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        host.grantStatus = 503;
        host.grantError = code;
        const principal = { kind: 'account' as const, accountId: 'ana' };
        await React.act(async () => { hook.getCurrent().actions.setAccessLevel(principal, 'view'); });
        await settle();
        const row = () => hook.getCurrent().model.grants.find(row => row.principal.ref.kind === 'account' && row.principal.ref.accountId === 'ana');
        expect(row()?.operation).toMatchObject({ kind: 'error', error: { code, message: t('approvals.transientFailureTitle'), retryable: true } });
        host.grantStatus = 200;
        await React.act(async () => { hook.getCurrent().actions.retryMutation(principal); });
        await settle();
        expect(row()?.level).toMatchObject({ value: 'view' });
        expect(row()?.operation.kind).toBe('idle');
        await hook.unmount();
    });
    it('keeps the Home-confirmed rollback on a refused grant mutation', async () => {
        const execute = createFrontDoorActionExecute();
        const context = { surface: 'ui', authority: 'present_user', serverId: host.serverId, expectedAccountId: 'owner' } as const;
        const changeGrant = () => execute.confirmed('artifact.access.grants.set', {
            artifactId: 'wf-1', principal: { kind: 'account', accountId: 'ana' }, accessLevel: 'view',
        }, context);
        await expect(changeGrant()).resolves.toMatchObject({ ok: true });
        host.grantStatus = 503;
        host.grantErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        await expect(changeGrant()).resolves.toMatchObject({
            ok: false, errorCode: 'database_transaction_timeout', effectAttempted: false,
            failureCause: { phase: 'home.database.transaction', errorCode: 'database_transaction_timeout', httpStatus: 503 },
        });
    });

    it('discloses the Home-confirmed rollback on a refused grant roster and retries the load', async () => {
        host.grantStatus = 503;
        host.grantErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        expect(screen.getTextContent()).toContain(t('approvals.transientFailureTitle'));
        expect(screen.getTextContent()).not.toContain('home.database.transaction');
        await screen.pressByTestIdAsync('document-share-roster-failure-details');
        expect(screen.getTextContent()).toContain('home.database.transaction');
        expect(screen.getTextContent()).toContain(t('approvals.failureTechnicalLabels.effectAttempted'));
        host.grantStatus = 200;
        await screen.pressByTestIdAsync('document-share-editor:list:document-share:option:issue');
        await settle();
        expect(screen.findByTestId('document-share-roster-failure-details')).toBeNull();
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        expect(host.requests.map(request => request.method)).toEqual(['GET', 'GET']);
    });

    it('discloses the Home-confirmed rollback after Add is refused and keeps Add available', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await startAdding(screen);
        await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-add:team:payments')).not.toBeNull());
        host.grantStatus = 503;
        host.grantErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        await screen.pressByTestIdAsync('document-share-add:team:payments');
        await settle();
        expect(screen.getTextContent()).toContain(t('approvals.transientFailureTitle'));
        expect(screen.getTextContent()).not.toContain('home.database.transaction');
        await screen.pressByTestIdAsync('document-share-candidate-failure-details:team:payments');
        expect(screen.getTextContent()).toContain('home.database.transaction');
        expect(screen.getTextContent()).toContain(t('approvals.failureTechnicalLabels.effectAttempted'));
        host.grantStatus = 200;
        await screen.pressByTestIdAsync('document-share-add:team:payments');
        await settle();
        expect(screen.findByTestId('document-share-candidate-failure-details:team:payments')).toBeNull();
        expect(screen.findByTestId('document-share-grant-team:payments')).not.toBeNull();
        expect(host.requests.filter(request => request.method === 'PUT')).toHaveLength(2);
    });

    it('discloses the Home-confirmed rollback on a refused grant row and retries the change', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-level:account:ana');
        host.grantStatus = 503;
        host.grantErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        await screen.pressByTestIdAsync('document-share-level:account:ana:view');
        await settle();
        expect(screen.getTextContent()).toContain(t('approvals.transientFailureTitle'));
        expect(screen.getTextContent()).not.toContain('home.database.transaction');
        await screen.pressByTestIdAsync('document-share-grant-failure-details:account:ana');
        expect(screen.getTextContent()).toContain('home.database.transaction');
        expect(screen.getTextContent()).toContain(t('approvals.failureTechnicalLabels.effectAttempted'));
        host.grantStatus = 200;
        await screen.pressByTestIdAsync('document-share-retry:account:ana');
        await settle();
        expect(screen.findByTestId('document-share-grant-failure-details:account:ana')).toBeNull();
        expect(host.grants.find(grant => grant.principal.kind === 'account' && grant.principal.accountId === 'ana')?.accessLevel).toBe('view');
    });

    it('discloses the Home-confirmed rollback when creating a public link fails', async () => {
        host.publicCreateErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        await screen.pressByTestIdAsync('session-public-link-mutation-error-details-toggle');
        const detail = screen.findByTestId('session-public-link-mutation-error-details-code')?.props.children;
        expect(detail).toContain(`${t('approvals.failureTechnicalLabels.causePhase')}: home.database.transaction`);
        expect(detail).toContain(`${t('approvals.failureTechnicalLabels.effectAttempted')}: false`);
        expect(screen.getTextContent().includes(t('approvals.transientFailureTitle'))).toBe(true);
        expect(host.publicShare).toBeNull();
    });

    beforeEach(async () => {
        host.requests = [];
        host.access = 'owner';
        host.ownerAccountId = 'owner';
        host.revokeOnRemove = false;
        host.grantGate = null;
        host.grants = [ana, studio];
        host.grantStatus = 200;
        host.grantFailureMethod = null;
        host.receiptPredatesKeys = false;
        host.grantError = 'not_found';
        host.grantErrorBody = null;
        host.reviewedMissingAudience = undefined;
        host.rejectedReviewAccountId = null;
        host.document = WORKFLOW_DOCUMENT;
        host.publicShare = null;
        host.olderWorkflowShare = null;
        host.publicRequests = [];
        host.signedInShare = null;
        host.signedInRequests = [];
        host.signedInListError = null;
        host.signedInDeleteError = null;
        host.publicCreateError = null;
        host.publicCreateErrorBody = null;
        host.publicListError = null;
        host.publicAuditError = null;
        host.networkAtPublicCreate = [];
        host.publicDeleteError = null;
        host.publicUpdateError = null;
        host.cloudPublication = null;
        host.cloudRequests = [];
        host.cloudUnreachable = false;
        modal.alert.mockClear();
        confirmAction.mockClear();
        showNetworkConfirmation.mockClear();
        renderedModalHost.hideAll();
        host.documentUpdates = [];
        host.documentUpdateGate = null;
        host.documentUpdateError = null;
        host.rewidenAfterNetworkUpdate = false;
        host.approvalUpdateIds = [];
        host.artifactRequests = [];
        host.approvalArtifacts.clear();
        host.workflowPublications.clear();
        host.documentVersion = 1;
        host.binaryHtml = false;
        host.blobUnavailable = false;
        host.settings = {};
        host.attachedWorkflows = [];
        host.attachedWorkflowPages = [];
        host.automationQueries = [];
        await serveHome();
        vi.useFakeTimers();
    });
    afterEach(async () => {
        vi.useRealTimers();
        if (widgetHomeActive) {
            const { disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
            await disconnectActiveServerConnection();
            widgetHomeActive = false;
        }
        await servedHome?.dispose();
        servedHome = null;
        retireActiveServerAccountScopeLifetime();
        invalidateAccountEncryptionModeCache();
        resetServerFeaturesClientForTests();
        resetScopedHomeActionExecutorsForTests();
        vi.restoreAllMocks();
    });

    it('reads opened approval-profile Artifacts through the public Action without exposing Account settings profiles', async () => {
        host.document = { header: { kind: 'approval-profile.v1', name: 'Reviewed deployment', title: 'Reviewed deployment' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Reviewed deployment', actions: {
                'deployments.deploy': { approvalRequiredSurfaces: ['agent'] },
            } } }) };
        host.settings = { actionsSettingsV1: { v: 1, actions: {}, approvalProfiles: [
            { id: 'custom:legacy', name: 'Legacy settings profile' },
        ] } };
        await activateWidgetHome();
        vi.useRealTimers();
        const { ActionPolicyOutputSchemas } = await import('@happier-dev/protocol/actions/actionPolicyActionFamily');
        const execute = createFrontDoorActionExecute();
        const read = await execute('actions.policy.get', { profiles: true },
            { serverId: host.serverId, surface: 'ui', authority: 'present_user' });
        if (!read.ok) throw new Error(read.errorCode);
        expect(read).toMatchObject({ ok: true });
        const result = ActionPolicyOutputSchemas['actions.policy.get'].parse(read.result);
        expect(result).toMatchObject({ profiles: [{ id: 'profile-artifact', access: 'owner',
            profile: { id: 'profile-artifact', name: 'Reviewed deployment' },
            revision: { headerVersion: 1, bodyVersion: 1 } }] });
        expect('profiles' in result && result.profiles).toHaveLength(1);
        const reads = host.artifactRequests.length;
        const warm = await execute('actions.policy.get', { profiles: true },
            { serverId: host.serverId, surface: 'ui', authority: 'present_user' });
        expect(warm).toMatchObject({ ok: true, result });
        expect(host.artifactRequests).toHaveLength(reads);
    });

    it('offers the sharer’s own shareable linked Workflows only in the opened profile sheet, after a profile grant acknowledgement', async () => {
        host.document = { header: { kind: 'approval-profile.v1', name: 'Release' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Release' } }) };
        host.grants = [];
        await activateWidgetHome();
        vi.useRealTimers();
        const { WorkflowAttachedTriggerV1Schema } = await import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1');
        const workflow = '11111111-1111-4111-8111-111111111111';
        const other = '22222222-2222-4222-8222-222222222222';
        const row = (triggerId: string, ref: string, author: string, access: 'owner' | 'view') => WorkflowAttachedTriggerV1Schema.parse({
            automationId: `linked-${triggerId}`, triggerId, workflowDefinitionId: ref,
            workflowAccess: { ownerAccountId: 'owner', access }, relation: 'direct', enabled: true, revision: 1,
            summary: { kind: 'action', phase: 'before', actionIds: ['deployments.deploy'] },
            setUpBy: { accountId: author, displayName: null },
        });
        host.attachedWorkflows = [row('own', workflow, 'owner', 'owner'), row('duplicate', workflow, 'owner', 'owner'),
            row('someone-else', other, 'another', 'owner'), row('cannot-share', other, 'owner', 'view')];
        const hook = await renderHook(({ opened }) => useDocumentShareController({ artifactId: 'profile-1', kind: 'approval-profile.v1',
            scope: { serverId: host.serverId, accountId: 'owner' }, reviewLinked: opened }), { initialProps: { opened: false } });
        await waitForHomeGovernance(() => expect(hook.getCurrent().loading).toBe(false));
        expect(host.automationQueries).toEqual([]);
        await hook.rerender({ opened: true });
        await waitForHomeGovernance(() => expect(hook.getCurrent().linked?.status).toBe('ready'));
        expect(host.automationQueries).toEqual([expect.objectContaining({ subject: {
            kind: 'approvalProfile', serverId: host.serverId, profileId: 'profile-1',
        } })]);
        expect(hook.getCurrent().linked?.rows.map(row => row.ref)).toEqual([workflow]);
        expect(hook.getCurrent().linked?.audience).toEqual([]);
        const principal = { kind: 'team' as const, teamId: 'studio' };
        await act(async () => hook.getCurrent().actions.addPrincipal(principal));
        await waitForHomeGovernance(() => expect(hook.getCurrent().linked?.audience,
            JSON.stringify({ issue: hook.getCurrent().issue, grants: hook.getCurrent().model.grants, requests: host.requests })).toEqual([principal]));
        await act(async () => hook.getCurrent().linked?.dismiss());
        expect(hook.getCurrent().linked?.audience).toEqual([]);
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([
            { method: 'PUT', body: { artifactId: 'profile-1', principal, accessLevel: 'view' } },
        ]);
        expect(host.automationQueries).toHaveLength(1);
        await hook.unmount();
    });

    it('offers the profile’s linked Workflows to its new recipients in the opened sheet, sharing one only when chosen', async () => {
        host.document = { header: { kind: 'approval-profile.v1', name: 'Release' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Release' } }) };
        host.grants = [];
        await activateWidgetHome();
        vi.useRealTimers();
        const { WorkflowAttachedTriggerV1Schema } = await import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1');
        host.attachedWorkflows = [WorkflowAttachedTriggerV1Schema.parse({
            automationId: 'linked-release', triggerId: 'release-check', workflowDefinitionId: LINKED_WORKFLOW_ID,
            workflowAccess: { ownerAccountId: 'owner', access: 'owner' }, relation: 'direct', enabled: true, revision: 1,
            summary: { kind: 'action', phase: 'before', actionIds: ['deployments.deploy'] },
            setUpBy: { accountId: 'owner', displayName: null },
        })];
        const screen = await renderScreen(<DocumentShareSheet artifactId="profile-1" kind="approval-profile.v1" />);
        await waitForHomeGovernance(() => expect(host.automationQueries).toHaveLength(1));
        // Nobody new has the profile yet, so nothing is offered.
        expect(screen.findByTestId(`document-share-linked-workflow:${LINKED_WORKFLOW_ID}`)).toBeNull();

        const payments = { kind: 'team' as const, teamId: 'payments' };
        // Suggestions list once someone starts adding (real timers here: the Home's Workflow read is live).
        const search = screen.find(node => node.props?.testID === 'document-share-search' && typeof node.props.onFocus === 'function');
        await act(async () => { search.props.onFocus(); });
        await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-candidate-team:payments')).not.toBeNull());
        await screen.pressByTestIdAsync('document-share-candidate-team:payments');
        await waitForHomeGovernance(() => expect(screen.findByTestId(`document-share-linked-workflow:${LINKED_WORKFLOW_ID}`)).not.toBeNull());
        // Offering is not sharing: only the profile grant has been written.
        expect(host.requests.filter(request => request.method === 'PUT')).toEqual([
            { method: 'PUT', body: { artifactId: 'profile-1', principal: payments, accessLevel: 'view' } },
        ]);

        // The Workflow's own grant owner decides who is still missing; Share grants only them "Can use".
        host.reviewedMissingAudience = [payments];
        host.grantStatus = 503;
        host.grantFailureMethod = 'PUT';
        host.grantErrorBody = { error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' };
        const share = `document-share-linked-workflow-share:${LINKED_WORKFLOW_ID}`;
        const failureDetails = `document-share-linked-workflow-failure-details:${LINKED_WORKFLOW_ID}`;
        await screen.pressByTestIdAsync(share);
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(t('approvals.transientFailureTitle')));
        expect(screen.getTextContent()).not.toContain('home.database.transaction');
        await screen.pressByTestIdAsync(failureDetails);
        expect(screen.getTextContent()).toContain('home.database.transaction');

        host.grantStatus = 200;
        await screen.pressByTestIdAsync(share);
        await waitForHomeGovernance(() => expect(screen.findByTestId(share)).toBeNull());
        expect(screen.findByTestId(failureDetails)).toBeNull();
        expect(host.requests.filter(request => request.method === 'PUT')).toEqual([
            { method: 'PUT', body: { artifactId: 'profile-1', principal: payments, accessLevel: 'view' } },
            { method: 'PUT', body: { artifactId: LINKED_WORKFLOW_ID, principal: payments, accessLevel: 'view' } },
            { method: 'PUT', body: { artifactId: LINKED_WORKFLOW_ID, principal: payments, accessLevel: 'view' } },
        ]);

        // Not now withdraws the offer without touching any grant.
        await screen.pressByTestIdAsync('document-share-linked-workflows-dismiss');
        await waitForHomeGovernance(() => expect(screen.findByTestId(`document-share-linked-workflow:${LINKED_WORKFLOW_ID}`)).toBeNull());
        expect(host.requests.filter(request => request.method === 'PUT')).toHaveLength(3);
        await screen.unmount();
    });

    it('keeps linked Workflow paging reachable when the first page has no shareable choices', async () => {
        host.document = { header: { kind: 'approval-profile.v1', name: 'Release' },
            body: JSON.stringify({ kind: 'approval-profile.v1', profile: { name: 'Release' } }) };
        host.grants = [];
        await activateWidgetHome();
        vi.useRealTimers();
        const { WorkflowAttachedTriggerV1Schema } = await import('@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1');
        const row = (triggerId: string, author: string) => WorkflowAttachedTriggerV1Schema.parse({
            automationId: `linked-${triggerId}`, triggerId, workflowDefinitionId: LINKED_WORKFLOW_ID,
            workflowAccess: { ownerAccountId: 'owner', access: 'owner' }, relation: 'direct', enabled: true, revision: 1,
            summary: { kind: 'action', phase: 'before', actionIds: ['deployments.deploy'] },
            setUpBy: { accountId: author, displayName: null },
        });
        host.attachedWorkflowPages = [
            { attached: [row('another-person', 'another')], nextCursor: 'another-person', skippedNotSharedCount: 0 },
            { attached: [row('own', 'owner')], nextCursor: null, skippedNotSharedCount: 0 },
        ];
        const screen = await renderScreen(<DocumentShareSheet artifactId="profile-1" kind="approval-profile.v1" />);
        await waitForHomeGovernance(() => expect(host.automationQueries).toHaveLength(1));
        const search = screen.find(node => node.props?.testID === 'document-share-search' && typeof node.props.onFocus === 'function');
        await act(async () => { search.props.onFocus(); });
        await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-candidate-team:payments')).not.toBeNull());
        await screen.pressByTestIdAsync('document-share-candidate-team:payments');
        await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-linked-workflows-more')).not.toBeNull());
        expect(screen.findByTestId(`document-share-linked-workflow:${LINKED_WORKFLOW_ID}`)).toBeNull();
        // Filtering the loaded rows must not strand the canonical reader's next page or fetch it eagerly.
        expect(host.automationQueries).toHaveLength(1);
        await screen.pressByTestIdAsync('document-share-linked-workflows-more');
        await waitForHomeGovernance(() => expect(screen.findByTestId(`document-share-linked-workflow:${LINKED_WORKFLOW_ID}`)).not.toBeNull());
        expect(host.automationQueries).toEqual([
            expect.not.objectContaining({ cursor: expect.anything() }),
            expect.objectContaining({ cursor: 'another-person' }),
        ]);
        expect(screen.findByTestId('document-share-linked-workflows-more')).toBeNull();
        const payments = { kind: 'team' as const, teamId: 'payments' };
        host.reviewedMissingAudience = [payments];
        await screen.pressByTestIdAsync(`document-share-linked-workflow-share:${LINKED_WORKFLOW_ID}`);
        await waitForHomeGovernance(() => expect(host.requests.filter(request => request.method === 'PUT')).toEqual([
            { method: 'PUT', body: { artifactId: 'profile-1', principal: payments, accessLevel: 'view' } },
            { method: 'PUT', body: { artifactId: LINKED_WORKFLOW_ID, principal: payments, accessLevel: 'view' } },
        ]));
        await screen.unmount();
    });

    it.each(['owner', 'admin', 'edit', 'view'] as const)('reads attached dashboard grants through the sharing reader as %s, with no idle or unrelated reads', async access => {
        await activateWidgetHome();
        const dashboard = dashboardDocument();
        host.document = dashboard.document;
        host.access = access;
        const reference = { artifactId: dashboard.artifactId };
        const hook = await renderHook(() => useProjectDashboardDocument(reference, host.serverId, true));
        await settle();
        await vi.waitFor(() => expect(hook.getCurrent().loaded).toBe(true));
        expect(hook.getCurrent().document?.name).toBe('Dashboard');
        expect(hook.getCurrent().grants).toEqual([ana, studio]);
        expect(host.requests).toEqual([{ method: 'GET' }]);

        await act(async () => {
            publishHomeAccountChange(host.serverId, ['another-dashboard'], { changeKinds: ['artifact'] });
            await vi.advanceTimersByTimeAsync(60_000);
        });
        await hook.rerender();
        expect(host.requests).toEqual([{ method: 'GET' }]);

        host.grants = [studio];
        await act(async () => publishHomeAccountChange(host.serverId, [dashboard.artifactId], { changeKinds: ['artifact'] }));
        await settle();
        expect(hook.getCurrent().grants).toEqual([studio]);
        expect(host.requests).toEqual([{ method: 'GET' }, { method: 'GET' }]);

        host.access = null;
        await act(async () => publishHomeAccountChange(host.serverId, [dashboard.artifactId], { changeKinds: ['artifact'] }));
        await settle();
        expect(hook.getCurrent().document).toBeNull();
        expect(hook.getCurrent().grants).toBeNull();
        await hook.unmount();
    });

    it('does not read grants for an unrequested dashboard, and keeps a readable document when roster admission fails', async () => {
        await activateWidgetHome();
        const dashboard = dashboardDocument();
        host.document = dashboard.document;
        host.access = 'view';
        const reference = { artifactId: dashboard.artifactId };
        const hook = await renderHook(({ grants }) => useProjectDashboardDocument(reference, host.serverId, grants),
            { initialProps: { grants: false } });
        await settle();
        await vi.waitFor(() => expect(hook.getCurrent().loaded).toBe(true));
        expect(hook.getCurrent().document?.name).toBe('Dashboard');
        expect(host.requests).toEqual([]);
        host.grantStatus = 403;
        await hook.rerender({ grants: true });
        await settle();
        expect(hook.getCurrent().document?.name).toBe('Dashboard');
        expect(hook.getCurrent().grants).toBeNull();
        expect(host.requests).toEqual([{ method: 'GET' }]);
        await hook.unmount();
    });

    it('exposes the same admitted dashboard roster to an Agent through the existing grants Action', async () => {
        await activateWidgetHome();
        const dashboard = dashboardDocument();
        host.document = dashboard.document;
        const result = await createFrontDoorActionExecute()('artifact.access.grants.list', { artifactId: dashboard.artifactId },
            { surface: 'mcp', serverId: host.serverId, expectedAccountId: 'owner' });
        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error(result.errorCode);
        expect(ArtifactAccessGrantsListResponseV1Schema.parse(result.result).grants).toEqual([ana, studio]);
        expect(host.requests).toEqual([{ method: 'GET' }]);
    });

    it('keeps people sharing available for a widget layout without offering or loading public links', async () => {
        const dashboard = dashboardDocument();
        host.document = dashboard.document;
        const screen = await renderScreen(<DocumentShareSheet artifactId={dashboard.artifactId} kind="widget-area-layout.v1"
            linkPath={`/artifacts/${dashboard.artifactId}`} />);
        await settle();
        await screen.pressByTestIdAsync('document-share-help');
        expect(screen.getTextContent()).toContain('People need access to this Project to open its Dashboard.');
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        expect(renderedTestIds(screen, 'document-share-public-link')).toEqual([]);
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
        expect(screen.findByTestId('document-share-copy-link')).toBeNull();
        await screen.pressByTestIdAsync('document-share-grant-team:studio');
        await screen.pressByTestIdAsync('document-share-remove:team:studio');
        await settle();
        expect(host.grants).toEqual([ana, studio]);
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([]);
        expect(screen.findByTestId('document-share-remove-confirm:team:studio')).not.toBeNull();
        // The confirmation says what the removal takes away, from the roster it holds (lab p-overview SHARED):
        // Ana's own grant may still cover Studio members, so it never claims everyone loses the dashboard.
        expect(screen.findAllHostsByTestId('document-share-remove-consequence:team:studio').map(node => node.props.children)).toEqual([
            t('shareSheet.removeLosesMembers', { name: 'Studio' }), t('shareSheet.removeKeepsOtherAccess'), t('shareSheet.removeKeepsTheirWork'),
        ]);
        await screen.pressByTestIdAsync('document-share-remove-cancel:team:studio');
        expect(screen.findByTestId('document-share-remove-confirm:team:studio')).toBeNull();
        expect(host.grants).toEqual([ana, studio]);
        await screen.pressByTestIdAsync('document-share-remove:team:studio');
        await screen.pressByTestIdAsync('document-share-remove-confirm:team:studio');
        await settle();
        expect(host.grants).toEqual([ana]);
        expect(host.documentUpdates).toEqual([]);
    });

    it('retains the dashboard roster and failed grant draft when a nested private choice refuses sharing', async () => {
        const dashboard = dashboardDocument({ connection: { kind: 'value', value: {
            nested: [{ service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'private-choice' }],
        } } });
        host.document = dashboard.document;
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        expect({ loading: hook.getCurrent().loading, issue: hook.getCurrent().issue }).toEqual({
            loading: false, issue: undefined,
        });
        expect(hook.getCurrent().privateChoices).toHaveLength(1);
        expect(hook.getCurrent().privateChoices[0]?.letViewersPick).toBeUndefined();
        await React.act(async () => { hook.getCurrent().actions.setAccessLevel({ kind: 'account', accountId: 'ana' }, 'view'); });
        await settle();
        expect(hook.getCurrent().model.grants.find(row => row.principal.key === 'account:ana')).toMatchObject({
            level: { value: 'edit' }, operation: { kind: 'error' },
        });
        expect(host.requests.every(request => request.method === 'GET')).toBe(true);
        expect(host.grants).toEqual([ana, studio]);
        await hook.unmount();
    });

    it('reviews grouped children and additive private group fields before sharing', async () => {
        const dashboard = dashboardDocument({ connection: { kind: 'value', value: {
            service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'child-private',
        } } });
        const layout = WidgetAreaLayoutV1Schema.parse(JSON.parse(dashboard.document.body));
        host.document = { ...dashboard.document, body: JSON.stringify({ ...layout, items: [{
            kind: 'group', id: 'metrics', title: 'Metrics', width: 'full', children: layout.items,
            additive: { service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'group-private' },
        }] }) };
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        expect({ loading: hook.getCurrent().loading, issue: hook.getCurrent().issue }).toEqual({ loading: false, issue: undefined });
        expect(hook.getCurrent().privateChoices).toHaveLength(2);
        expect(hook.getCurrent().privateChoices.map(choice => choice.widget).sort()).toEqual(['Metric', 'Metrics']);
        expect(hook.getCurrent().privateChoices.filter(choice => choice.removeChoice)).toHaveLength(1);
        expect(host.documentUpdates).toEqual([]);
        await hook.unmount();
    });

    it('removes only the reviewed private choice through widget input admission before sharing', async () => {
        await activateWidgetHome('waived');
        const dashboard = dashboardDocument({
            connection: { kind: 'value', value: { nested: [{
                service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'private-choice',
            }] } },
            label: { kind: 'value', value: 'Keep this' },
        });
        host.document = dashboard.document;
        const screen = await renderScreen(<DocumentShareSheet artifactId={dashboard.artifactId} kind="widget-area-layout.v1" />);
        await settle();
        const choices = renderedTestIds(screen, 'document-share-private-choice-');
        expect(choices).toHaveLength(1);
        await screen.pressByTestIdAsync(choices[0]!);
        expect(renderedTestIds(screen, 'document-share-private-viewer:')).toEqual([]);
        const remove = renderedTestIds(screen, 'document-share-private-remove:');
        expect(remove).toHaveLength(1);
        await screen.pressByTestIdAsync(remove[0]!);
        await waitForHomeGovernance(async () => {
            await settle();
            expect(renderedTestIds(screen, 'document-share-private-choice-')).toEqual([]);
        });
        expect([...host.approvalArtifacts.values()]).toEqual([]);
        expect(renderedTestIds(screen, 'document-share-private-choice-')).toEqual([]);
        expect(JSON.parse(host.document.body).items[0].instance.bindings).toEqual({ label: { kind: 'value', value: 'Keep this' } });
        expect(host.documentUpdates).toHaveLength(1);
        await screen.pressByTestIdAsync('document-share-level:account:ana');
        await screen.pressByTestIdAsync('document-share-level:account:ana:view');
        await settle();
        expect(host.grants.find(grant => grant.principal.kind === 'account' && grant.principal.accountId === 'ana')?.accessLevel).toBe('view');
        expect(host.grants.find(grant => grant.principal.kind === 'team' && grant.principal.teamId === 'studio')).toEqual(studio);
        await screen.unmount();
    });

    it('keeps the private choice unchanged when native Ask is rejected and removes it only after approval', async () => {
        host.settings.actionsSettingsV1 = { v: 1, actions: {
            'widgets.item.inputs.reset': { approvalRequiredSurfaces: ['ui'] },
        } };
        await activateWidgetHome();
        const dashboard = dashboardDocument({ connection: { kind: 'value', value: {
            service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'private-choice',
        } } });
        host.document = dashboard.document;
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        await React.act(async () => { hook.getCurrent().privateChoices[0]?.removeChoice?.(); });
        await settle();
        expect(hook.getCurrent().privateChoices).toHaveLength(1);
        expect(host.documentUpdates).toEqual([]);
        expect(host.document).toEqual(dashboard.document);
        expect(host.approvalArtifacts.size).toBe(0);
        await answerNativeReview('reject');
        expect(hook.getCurrent().privateChoices).toHaveLength(1);
        expect(host.documentUpdates).toEqual([]);
        expect(host.document).toEqual(dashboard.document);
        await React.act(async () => { hook.getCurrent().privateChoices[0]?.removeChoice?.(); });
        await answerNativeReview();
        await waitForHomeGovernance(() => expect(hook.getCurrent().privateChoices).toHaveLength(0));
        expect(host.documentUpdates).toHaveLength(1);
        expect(host.approvalArtifacts.size).toBe(0);
        await hook.unmount();
    });

    it('keeps a changed private choice instead of removing it through a stale review action', async () => {
        const selection = (accountId: string): WidgetInputBindingsV1 => ({ connection: { kind: 'value', value: {
            service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId,
        } } });
        const dashboard = dashboardDocument(selection('first-choice'));
        host.document = dashboard.document;
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        const remove = hook.getCurrent().privateChoices[0]?.removeChoice;
        expect(remove).toEqual(expect.any(Function));
        host.document = dashboardDocument(selection('new-choice')).document;
        await React.act(async () => { remove?.(); });
        await settle();
        expect(host.documentUpdates).toEqual([]);
        expect(JSON.parse(host.document.body).items[0].instance.bindings).toEqual(selection('new-choice'));
        expect(hook.getCurrent().privateChoices[0]?.issue).toMatchObject({ code: 'widget_instance_changed' });
        await hook.unmount();
    });

    it('lets viewers pick only a current declared Resource purpose without sharing the author account', async () => {
        const surface = { pluginId: 'com.acme.cloud', localId: 'metric' };
        const consumer = { pluginId: surface.pluginId, localId: 'metrics' };
        const service = { pluginId: surface.pluginId, localId: 'cloud' };
        const definition = WidgetDefinitionV1Schema.parse({ v: 1, id: 'metric', name: 'Metric',
            sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' }, body: { kind: 'installed', surface },
            inputs: { fields: [{ path: 'connection', title: 'Cloud account', widget: 'select', connectedAccountOptions: true },
                { path: 'label', title: 'Label', widget: 'text' }] },
            inputSchema: { type: 'object', properties: { connection: { type: 'object', required: ['service', 'accountId'],
                properties: { service: { type: 'object', properties: { pluginId: { type: 'string' }, localId: { type: 'string' } },
                    required: ['pluginId', 'localId'], additionalProperties: false }, accountId: { type: 'string' } }, additionalProperties: false },
                    label: { type: 'string' } }, additionalProperties: false },
            connectedAccountPurposeBindings: [{ path: 'connection', purpose: 'read', consumer }], provenance: { source: { kind: 'authored' } },
        });
        const dashboard = dashboardDocument({ connection: { kind: 'value', value: { service, accountId: 'private-choice' } },
            label: { kind: 'value', value: 'Keep this' } }, definition);
        host.document = dashboard.document;
        host.grants = [];
        const entry = { ...widgetProjectionEntry({ ...surface, target: 'app', inputs: definition.inputs,
            inputSchema: definition.inputSchema, resources: [consumer], occurrenceId: 'current' }),
            connectedAccountPurposeBindings: definition.connectedAccountPurposeBindings };
        const projection = normalizePluginUiProjection(PluginProjectionV2Schema.parse({ v: 2, generation: 1,
            installedPackagesById: { [surface.pluginId]: { ...widgetInstalledPackage(surface.pluginId, 'Cloud'), occurrenceId: 'current',
                source: { kind: 'local', locator: `/plugins/${surface.pluginId}` } } },
            familiesById: { pluginUi: { family: 'pluginUi', entriesById: { metric: entry } } },
            resourcesById: { [buildQualifiedPluginContributionKey(consumer)]: { id: consumer.localId, pluginId: consumer.pluginId, resourceKind: 'config', scope: 'global',
                connectedAccountPurposes: [{ purpose: 'read', serviceRefs: [service] }] } },
        }));
        const storage = getStorage();
        // Declaration metadata is active-Account owned, unlike captured-Home grant reads.
        await activateWidgetHome('waived');
        storage.setState({ profile: AccountProfileSchema.parse({ id: 'owner' }),
            profileScope: { serverId: host.serverId, accountId: 'owner' }, settingsScope: { serverId: host.serverId, accountId: 'owner' } });
        // Purpose selection is an authenticated Account row, not a Settings field.
        const { readConnectedAccountCatalog } = await import('@/sync/api/account/apiConnectedAccountCatalog');
        const purposeScope = { serverId: host.serverId, accountId: 'owner' };
        const purposeCatalog = await readConnectedAccountCatalog(purposeScope, 'purposes');
        expect(purposeCatalog).toMatchObject({ status: 'ready', record: { key: 'purposes', value: { v: 1, bindings: [] } } });
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }), {
            wrapper: ({ children }) => <AppShellPluginUiProjectionValueProvider value={{ pluginUiProjection: projection,
                pluginBrowserProjection: null, phase: 'current', interactionEnabled: true, machineId: null, serverId: host.serverId,
                platform: 'web', accountLifetime: captureActiveServerAccountScopeLifetime(), clientExecutableActivation: { status: 'ready' }, reloadClientExecutables() {}, reloadConnectedAccountProjection() {} }}>
                {children}
            </AppShellPluginUiProjectionValueProvider>,
        });
        await settle();
        expect(hook.getCurrent().privateChoices[0]?.letViewersPick).toEqual(expect.any(Function));
        await React.act(async () => { hook.getCurrent().privateChoices[0]?.letViewersPick?.(); });
        await waitForHomeGovernance(async () => {
            await settle();
            expect(hook.getCurrent().privateChoices).toEqual([]);
        });
        expect(hook.getCurrent().privateChoices).toEqual([]);
        expect(JSON.parse(host.document.body).items[0].instance.bindings).toEqual({ connection: { kind: 'viewer', purpose: 'read' },
            label: { kind: 'value', value: 'Keep this' } });
        expect(host.documentUpdates).toHaveLength(1);
        expect(await readConnectedAccountCatalog(purposeScope, 'purposes')).toEqual(purposeCatalog);
        await React.act(async () => { hook.getCurrent().actions.addPrincipal({ kind: 'account', accountId: 'ana' }); });
        await settle();
        expect(host.grants).toHaveLength(1);
        expect(host.grants[0]?.principal).toEqual({ kind: 'account', accountId: 'ana' });
        await hook.unmount();
    });

    it('never changes a dashboard when a reader invokes a private-choice repair', async () => {
        const dashboard = dashboardDocument({ connection: { kind: 'value', value: {
            service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'private-choice',
        } } });
        host.document = dashboard.document;
        host.access = 'view';
        const hook = await renderHook(() => useDocumentShareController({ artifactId: dashboard.artifactId,
            kind: 'widget-area-layout.v1', scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        expect(hook.getCurrent().model.editable).toBe(false);
        expect(hook.getCurrent().privateChoices).toHaveLength(1);
        await React.act(async () => { hook.getCurrent().privateChoices[0]?.removeChoice?.(); });
        await settle();
        expect(host.documentUpdates).toEqual([]);
        expect(host.document).toEqual(dashboard.document);
        await hook.unmount();
    });

    it.each(['work-board.v1', 'prompt_doc.v2'])('refuses malformed opened %s content through the Action owner', async kind => {
        host.document = { header: { v: 1, kind, title: 'Unreadable document' }, body: '{' };
        const hook = await renderHook(() => useDocumentShareController({ artifactId: 'invalid-document',
            scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        // Retained grants remain inspectable/revocable; only new sharing requires content admission.
        expect(hook.getCurrent().grants).toHaveLength(2);
        await React.act(async () => { hook.getCurrent().actions.setAccessLevel({ kind: 'account', accountId: 'ana' }, 'view'); });
        await settle();
        const anaRow = hook.getCurrent().model.grants.find(row => row.principal.ref.kind === 'account'
            && row.principal.ref.accountId === 'ana');
        expect(anaRow?.operation).toMatchObject({ kind: 'error' });
        expect(anaRow?.level).toMatchObject({ value: 'edit' });
        expect(host.requests.every(request => request.method === 'GET')).toBe(true);
        expect(host.documentUpdates).toEqual([]);
        await hook.unmount();
    });

    it.each([
        { kind: 'bot_template.v1', kindLabel: 'Owner-defined template', expected: 'Owner-defined template' },
        { kind: null, expected: 'Document' },
        { kind: 'prompt_doc.v2', expected: 'Prompt' },
        { kind: 'workflow-definition.v1', expected: 'Workflow' },
    ])('uses the item owner label when opening $kind sharing', ({ kind, expected, ...identity }) => {
        showDocumentShareSheet({ artifactId: 'item', kind, name: 'Item', subtitle: 'v1.2', ...identity });
        const chrome = vi.mocked(renderedModalHost.show).mock.calls.at(-1)?.[0].chrome;
        expect(chrome?.kind === 'card' ? chrome.subtitle : undefined).toBe(`${expected} · v1.2`);
    });

    it('freezes the saved Workflow into Store review when Community Index is enabled, and offers a catalog file without one', async () => {
        vi.useRealTimers();
        const memberId = 'c0c74514-493d-43e9-9b9d-9f247468a2cb';
        host.approvalArtifacts.set(memberId, {
            ...storedArtifact(memberId, {
                header: { ...WORKFLOW_DOCUMENT.header, definitionId: memberId, metadata: { title: 'Linked steps' } },
                body: JSON.stringify({ kind: 'workflow-definition.v1', definition: { version: 1, defaults: {},
                    blocks: [{ kind: 'step', id: 'linked', document: { text: 'Write linked steps', references: [], attachments: [] } }] } }),
            }),
            access: 'owner',
        });
        host.document = { header: { ...WORKFLOW_DOCUMENT.header, definitionId: LINKED_WORKFLOW_ID }, body: JSON.stringify({
            kind: 'workflow-definition.v1', definition: { version: 1, defaults: { roleId: 'publisher-role' },
                blocks: [{ kind: 'step', id: 'summarize', document: { text: 'Write a summary', references: [], attachments: [] } },
                    { kind: 'workflow', id: 'linked', workflowRef: memberId }] },
        }) };
        const features = createRootLayoutFeaturesResponse();
        expect(tryWriteServerEnabledBitInPlace(features, 'communityIndex', true)).toBe(true);
        expect(tryWriteServerEnabledBitInPlace(features, 'workflows', true)).toBe(true);
        primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } });
        const screen = await renderScreen(<DocumentShareSheet artifactId={LINKED_WORKFLOW_ID} kind="workflow-definition.v1" />);
        await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-publish-to-store')).not.toBeNull());
        await screen.pressByTestIdAsync('document-share-publish-to-store');
        await waitForHomeGovernance(() => {
            expect(modal.alert.mock.lastCall).toBeUndefined();
            expect(vi.mocked(renderedModalHost.show).mock.lastCall?.[0].props).toMatchObject({
                scope: { serverId: host.serverId, accountId: 'owner' },
                publication: { registryKind: 'workflow', payload: { format: 'store-workflow.v1',
                    definition: { defaults: {}, blocks: [{ document: { text: 'Write a summary' } }, { kind: 'workflow' }] },
                    members: [{ title: 'Linked steps', definition: { blocks: [{ document: { text: 'Write linked steps' } }] } }] } },
            });
        });
        const published = JSON.stringify(vi.mocked(renderedModalHost.show).mock.lastCall?.[0].props);
        expect(published).not.toContain('publisher-role');
        expect(published).not.toContain(memberId);
        const disabled = createRootLayoutFeaturesResponse();
        expect(tryWriteServerEnabledBitInPlace(disabled, 'communityIndex', false)).toBe(true);
        await React.act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features: disabled } }));
        // Without an Index there is nowhere to publish; the same review saves a catalog file instead.
        const catalogFile = t('capabilities.store.community.publish.destinationFile');
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(catalogFile));
        await React.act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } }));
        // Prompts are Store-publishable since 20c5107235b; a memory document is not.
        await screen.update(<DocumentShareSheet artifactId={LINKED_WORKFLOW_ID} kind={MEMORY_DOC_ARTIFACT_KIND_V1} />);
        await flushHookEffects();
        expect(screen.findByTestId('document-share-publish-to-store')).toBeNull();
    });

    it('stages a signed-in template link until the reviewed Share is submitted', async () => {
        const submit = vi.fn(async () => {});
        const screen = await renderScreen(<DocumentShareSheet artifactId="released-template" kind="bot_template.v1"
            reviewedSelection={{ onSubmit: submit }} />);
        await settle();
        expect(host.requests).toEqual([]);
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
        await screen.pressByTestIdAsync('document-share-public-link');
        const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { toggle.props.onValueChange(true); });
        expect(submit).not.toHaveBeenCalled();
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
        await screen.pressByTestIdAsync('document-share-submit');
        expect(submit).toHaveBeenCalledWith({ recipients: [], signedInLink: true });
        expect(host.requests).toEqual([]);
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
    });

    it('manages a released template link through signed-in create and revoke without anonymous options', async () => {
        const release = { v: 1 as const, state: 'released' as const, release: { v: 1 as const, version: '1.0.0', releasedAtMs: 1,
            changelog: '', content: { v: 1 as const, identity: { name: 'Garden', description: 'Garden advice' },
                startsAs: { preset: LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'template-preset', name: 'Garden', createdAt: 1, updatedAt: 1 }),
        role: { name: 'Garden', instructions: roleInstructionsFromTextV1('Grow herbs'), runsAs: { kind: 'session' as const },
          workspaceWrites: 'deny' as const, secondOpinion: 'off' as const, enabled: true }, skills: [] }, memoryRules: [],
                needs: { software: [], connectedAccounts: [], mcpServers: [] } } } };
        host.document = { header: projectBotTemplateArtifactHeaderV1(release), body: JSON.stringify(release) };
        host.signedInListError = 'artifact_access_forbidden';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="bot_template.v1" />);
        await settle();
        // A template has no guest link: its signed-in link sits with the people, and there is no Link tab.
        expect(screen.findByTestId('document-share-public-link')).toBeNull();
        await openLinkFailureDetails(screen);
        expect(screen.getTextContent().includes(`${t('browserDiagnostics.host.devtools.fields.requestId')}: `)).toBe(true);
        host.signedInListError = null;
        const retry = screen.find(node => node.props.accessibilityLabel === t('common.retry') && typeof node.props.onPress === 'function');
        await act(async () => { retry.props.onPress(); });
        await settle();
        const toggle = () => screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { await toggle().props.onValueChange(true); });
        await settle();
        const creates = host.signedInRequests.filter(request => request.method === 'POST');
        expect(creates).toHaveLength(1);
        expect(creates[0]?.body).toEqual({ artifactId: 'wf-1', lookupId: expect.any(String) });
        expect(screen.findHostByTestId('document-share-signed-in-link-url')?.props.value).toContain('/share/artifact/');
        host.signedInDeleteError = 'artifact_access_forbidden';
        await act(async () => { await toggle().props.onValueChange(false); });
        await settle();
        expect(host.signedInRequests.filter(request => request.method === 'DELETE')).toHaveLength(0);
        await answerNativeReview();
        expect(host.signedInRequests.filter(request => request.method === 'DELETE')).toHaveLength(1);
        await settle();
        expect(screen.getTextContent().includes(t('errors.permissionDenied'))).toBe(true);
        await openLinkFailureDetails(screen);
        expect(screen.getTextContent().includes(`${t('browserDiagnostics.host.devtools.fields.requestId')}: `)).toBe(true);
        expect(host.signedInShare).not.toBeNull();
        host.signedInDeleteError = null;
        await act(async () => { await toggle().props.onValueChange(false); });
        await answerNativeReview();
        await settle();
        expect(host.signedInShare).toBeNull();
    });

    it('keeps Design Work signed-in access in People and offers a distinct frozen guest link', async () => {
        host.document = { header: { kind: 'design_work.v1', title: 'Garden' }, body: '{}' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_work.v1" />);
        try {
            await settle();
            expect(screen.findByTestId('document-share-pane:link')).toBeNull();
            const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link'
                && typeof node.props.onValueChange === 'function');
            await act(async () => { await toggle.props.onValueChange(true); });
            await settle();
            expect(host.signedInRequests.filter(request => request.method === 'POST')).toMatchObject([
                { body: { artifactId: 'wf-1', lookupId: expect.any(String) } },
            ]);
            expect(host.signedInShare?.audience).toBe('signed_in');
            expect(screen.findByTestId('document-share-pane:link')).toBeNull();
            await screen.pressByTestIdAsync('document-share-public-link');
            expect(screen.findByTestId('document-share-pane:link')).not.toBeNull();
            expect(host.signedInRequests.filter(request => request.method === 'POST')).toHaveLength(1);
        } finally { await screen.unmount(); }
    });

    it('says who a public link lets in instead of counting people', async () => {
        const kind = 'design_preview.v1';
        host.document = { header: { kind, title: 'Garden' }, body: '{}' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={kind} />);
        const audience = t('shareSheet.documents.audience', { people: 2, teams: 1 });
        try {
            await settle();
            expect(screen.getTextContent()).toContain(audience);
            const signedIn = screen.find(node => node.props.testID === 'document-share-signed-in-link'
                && typeof node.props.onValueChange === 'function');
            await act(async () => { await signedIn.props.onValueChange(true); });
            await settle();
            // Whoever holds the signed-in link can open it now, so the sheet stops counting who can.
            expect(screen.getTextContent()).not.toContain(audience);
        } finally { await screen.unmount(); }
        host.signedInShare = null;
        host.publicShare = { id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const open = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={kind} />);
        try {
            await settle();
            expect(open.getTextContent()).toContain(t('shareSheet.documents.anyoneWithPublicLink'));
            expect(open.getTextContent()).not.toContain(audience);
        } finally { await open.unmount(); }
        // A link that could not be read leaves open who can open it, so the sheet claims nothing.
        host.publicListError = 'public_share_forbidden';
        const unread = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={kind} />);
        try {
            await settle();
            expect(unread.getTextContent()).not.toContain(audience);
        } finally { await unread.unmount(); }
    });

    it('shows an expired document link without claiming that anyone with it can open the document', async () => {
        const kind = 'design_preview.v1';
        host.document = { header: { kind, title: 'Garden' }, body: '{}' };
        host.publicShare = { id: 'expired-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: Date.now() - 1, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={kind} />);
        await settle();
        expect(screen.getTextContent()).toContain(t('approvals.status.expired'));
        expect(screen.getTextContent()).toContain(t('shareSheet.documents.audience', { people: 2, teams: 1 }));
        expect(screen.getTextContent()).not.toContain(t('shareSheet.documents.anyoneWithPublicLink'));
        await screen.pressByTestIdAsync('document-share-public-link');
        expect(screen.findByTestId('session-public-link-new')).not.toBeNull();
        expect(screen.findByTestId('session-public-link-turn-off')).not.toBeNull();
    });

    it('offers the connected Cloud Account only when its source Home enables Cloud links and leaves Home selected without publishing', async () => {
        host.document = { header: { kind: 'design_work.v1', title: 'Garden' }, body: '{}' };
        const disconnect = await connectCloudAccount();
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_work.v1" />);
        try {
            await settle();
            await screen.pressByTestIdAsync('document-share-public-link');
            expect(screen.findByTestId('document-share-link-destination:cloud')).toBeNull();
            const features = createRootLayoutFeaturesResponse();
            expect(tryWriteServerEnabledBitInPlace(features, 'sharing.public', true)).toBe(true);
            expect(tryWriteServerEnabledBitInPlace(features, 'happierCloud.hostLinks', true)).toBe(true);
            await act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } }));
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId('document-share-link-destination:cloud')).not.toBeNull();
                expect(screen.findByTestId('document-share-link-destination:home')?.props.accessibilityState.checked).toBe(true);
            });
            await screen.pressByTestIdAsync('document-share-link-destination:cloud');
            expect(screen.findByTestId('document-share-link-destination:cloud')?.props.accessibilityState.checked).toBe(true);
            expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([]);
            expect(host.cloudRequests.filter(request => request.method !== 'GET')).toEqual([]);
            expect(host.artifactRequests.filter(request => request.method === 'POST' && request.path === '/v1/artifacts')).toEqual([]);
            expect(host.documentUpdates).toEqual([]);
        } finally {
            await screen.unmount();
            await disconnect();
        }
    });

    it('reads the Design preview associations once when the Work changes with Cloud selected', async () => {
        host.document = { header: { kind: 'design_work.v1', title: 'Garden' }, body: '{}' };
        // Count real Action dispatches as well as requests. Collection HTTP can coalesce identical
        // requests after both Actions have already entered the expensive scan.
        const previewAction = vi.spyOn(await import('./runDesignPreviewAction'), 'runDesignPreviewAction');
        const previewScans = () => previewAction.mock.calls.filter(([, action]) => action === 'previewList').length;
        const disconnect = await connectCloudAccount();
        host.previewAssociationReads = 0;
        const features = createRootLayoutFeaturesResponse();
        for (const id of ['sharing.public', 'happierCloud.hostLinks'] as const) {
            expect(tryWriteServerEnabledBitInPlace(features, id, true)).toBe(true);
        }
        await act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } }));
        const sheet = (bodyVersion: number) => <DocumentShareSheet artifactId="wf-1" kind="design_work.v1"
            revision={{ headerVersion: 1, bodyVersion }} />;
        let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
        let releaseScan: (() => void) | undefined;
        let disposeDesign: (() => Promise<void>) | undefined;
        try {
            await activateWidgetHome();
            vi.useRealTimers();
            const pluginDataVersion = PLUGIN_DATA_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION.protocolVersion;
            recordAccountStoredContentServerRequirements({ serverUrl: HOME_ENDPOINT, requirements: {
                v: 1, minimumProtocolVersion: pluginDataVersion, currentProtocolVersion: pluginDataVersion,
                declarationTransport: 'http-header-and-socket-auth-v1',
            } });
            const { manifest, activateAccount } = await import('@happier-dev/plugins-design/manifest');
            const { installPortableAccountPluginReleaseForTest } = await import('@/dev/testkit/harness/portableAccountPlugin');
            const accountLifetime = captureActiveServerAccountScopeLifetime();
            if (!accountLifetime) throw new Error('Expected the restored Work Home Account');
            const design = await installPortableAccountPluginReleaseForTest({
                manifest, activate: activateAccount, accountLifetime, publishProjection: true,
            });
            disposeDesign = design.dispose;
            const mounted = await renderScreen(sheet(1));
            screen = mounted;
            await mounted.pressByTestIdAsync('document-share-public-link');
            await waitForHomeGovernance(() => {
                expect(mounted.findByTestId('document-share-link-destination:cloud')).not.toBeNull();
                expect(host.previewAssociationReads).toBe(1);
                expect(mounted.findByTestId('session-public-link-options')).not.toBeNull();
            });
            await mounted.pressByTestIdAsync('document-share-link-destination:cloud');
            await waitForHomeGovernance(() => {
                expect(host.previewAssociationReads).toBe(2);
                expect(mounted.findByTestId('session-public-link-options')).not.toBeNull();
            });
            const beforeEdit = host.previewAssociationReads!;
            const scansBeforeEdit = previewScans();
            host.previewAssociationReadGate = new Promise<void>(resolve => { releaseScan = resolve; });
            await mounted.update(sheet(2));
            await waitForHomeGovernance(() => expect(host.previewAssociationReads).toBeGreaterThan(beforeEdit));
            await mounted.pressByTestIdAsync('document-share-link-destination:home');
            releaseScan?.();
            await waitForHomeGovernance(() => {
                expect(mounted.findByTestId('document-share-link-destination:home')?.props.accessibilityState.checked).toBe(true);
                expect(mounted.findByTestId('session-public-link-retry')).toBeNull();
                expect(mounted.findByTestId('session-public-link-options')).not.toBeNull();
            });
            expect(previewScans() - scansBeforeEdit).toBe(1);
            expect(host.previewAssociationReads! - beforeEdit).toBe(1);
        } finally {
            releaseScan?.();
            previewAction.mockRestore();
            host.previewAssociationReadGate = null;
            await screen?.unmount();
            await disposeDesign?.();
            host.previewAssociationReads = null;
            recordAccountStoredContentServerRequirements({ serverUrl: HOME_ENDPOINT, requirements: undefined });
            await disconnect();
        }
    });

    it('offers to connect Happier Cloud where it would let a person publish or host a link, until the Home or the Account turns suggestions off', async () => {
        const previous = resolveSelectedAccountServiceEndpoint();
        await setAccountServiceEndpoint({ url: HAPPIER_CLOUD_ORIGIN, source: 'user' });
        const serve = async (suggest: boolean) => {
            const features = createRootLayoutFeaturesResponse();
            for (const id of ['sharing.public', 'happierCloud.publishToCommunity', 'happierCloud.hostLinks'] as const) {
                expect(tryWriteServerEnabledBitInPlace(features, id, true)).toBe(true);
            }
            expect(tryWriteServerEnabledBitInPlace(features, 'communityIndex', false)).toBe(true);
            expect(tryWriteServerEnabledBitInPlace(features, 'happierCloud.suggest', suggest)).toBe(true);
            await act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } }));
        };
        const onRequestClose = vi.fn();
        const push = vi.mocked(useRouter().push);
        push.mockClear();
        await serve(true);
        const publish = 'document-share-publish-to-store';
        const catalogFile = t('capabilities.store.community.publish.destinationFile');
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" onRequestClose={onRequestClose} />);
        try {
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId(publish)).not.toBeNull();
                expect(screen.getTextContent()).not.toContain(catalogFile);
            });
            await screen.pressByTestIdAsync(publish);
            expect(onRequestClose).toHaveBeenCalledTimes(1);
            expect(push).toHaveBeenCalledWith('/settings/account');
            await serve(false);
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(catalogFile));
            await serve(true);
            await waitForHomeGovernance(() => {
                expect(screen.findByTestId(publish)).not.toBeNull();
                expect(screen.getTextContent()).not.toContain(catalogFile);
            });
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: { 'happierCloud.suggest': false } }));
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(catalogFile));
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: {} }));

            host.document = { header: { kind: 'design_work.v1', title: 'Garden' }, body: '{}' };
            await screen.update(<DocumentShareSheet key="work" artifactId="wf-1" kind="design_work.v1" onRequestClose={onRequestClose} />);
            await settle();
            await screen.pressByTestIdAsync('document-share-public-link');
            await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-link-connect-cloud')).not.toBeNull());
            const disconnect = await connectCloudAccount();
            try {
                await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-link-destination:cloud')).not.toBeNull());
                expect(screen.findByTestId('document-share-link-connect-cloud')).toBeNull();
            } finally { await disconnect(); }
        } finally {
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: {} }));
            await screen.unmount();
            await setAccountServiceEndpoint(previous);
        }
    });

    it('does not offer a second link destination for the source Home', async () => {
        host.document = { header: { kind: 'design_work.v1', title: 'Garden' }, body: '{}' };
        // The Account Service knows its portable identity before this older saved Home profile does.
        const disconnect = await connectCloudAccount({ endpoint: HOME_ENDPOINT, serverIdentityId: 'srv_source_home_directory' });
        const features = createRootLayoutFeaturesResponse();
        expect(tryWriteServerEnabledBitInPlace(features, 'sharing.public', true)).toBe(true);
        expect(tryWriteServerEnabledBitInPlace(features, 'happierCloud.hostLinks', true)).toBe(true);
        primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_work.v1" />);
        try {
            await settle();
            await screen.pressByTestIdAsync('document-share-public-link');
            await waitForHomeGovernance(() => expect(servedHome?.httpRequests).toContainEqual(
                expect.objectContaining({ home: 'home', path: ACCOUNT_DIRECTORY_ME_HTTP_PATH_V1, accountId: CLOUD_ACCOUNT }),
            ));
            await settle();
            expect(screen.findByTestId('document-share-link-destination:cloud')).toBeNull();
        } finally {
            await screen.unmount();
            await disconnect();
        }
    });

    it('sets comments and revokes the existing Cloud preview with its Cloud Account, surfacing a failed destination request', async () => {
        const disconnect = await connectCloudAccount();
        host.cloudPublication = {
            publicShare: { id: 'existing-cloud-share', subject: { kind: 'artifact', id: CLOUD_PREVIEW_ID }, expiresAt: null, maxUses: null,
                useCount: 0, isConsentRequired: false, networkOff: false, createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', commentMode: 'open' },
            viewerOrigin: CLOUD_ENDPOINT, headerVersion: 2, bodyVersion: 6,
            dataEncryptionKey: 'YQ==', sealedDiscussionKey: null, discussionDataEncryptionKey: null,
        };
        const scope = { serverId: host.serverId, accountId: 'owner' };
        const cloud = { key: CLOUD_ACCOUNT, destination: CLOUD_DESTINATION };
        const hook = await renderHook(() => useDocumentPublicLinkController({ scope, artifactId: CLOUD_PREVIEW_ID, cloud, enabled: true, canManage: true }));
        try {
            await settle();
            expect(hook.getCurrent().publication?.id).toBe('existing-cloud-share');
            expect(hook.getCurrent()).toMatchObject({ publishedVersion: { kind: 'cloud', bodyVersion: 6 } });
            host.cloudUnreachable = true;
            const refused = await hook.getCurrent().updateComments({ commentMode: 'view_only' }).catch(parseActionExecuteFailure);
            expect(refused).toMatchObject({ errorCode: 'cloud_link_destination_outcome_unknown' });
            expect(hook.getCurrent().publication?.commentMode).toBe('open');
            expect(hook.getCurrent()).toMatchObject({ publishedVersion: { kind: 'cloud', bodyVersion: 6 } });
            host.cloudUnreachable = false;
            await act(async () => hook.getCurrent().updateComments({ commentMode: 'view_only' }));
            expect(hook.getCurrent().publication).toMatchObject({ id: 'existing-cloud-share', commentMode: 'view_only' });
            const revoking = hook.getCurrent().remove();
            await answerNativeReview();
            await act(async () => revoking);
            expect(hook.getCurrent().publication).toBeNull();
            expect(hook.getCurrent().publishedVersion).toBeUndefined();
            expect(host.publicRequests).toEqual([]);
            expect(host.cloudRequests.filter(request => request.method !== 'GET')).toEqual(['PATCH', 'PATCH', 'DELETE'].map(method => ({
                path: `${CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1}/${CLOUD_PREVIEW_ID}/existing-cloud-share`, method, accountId: CLOUD_ACCOUNT,
            })));
        } finally {
            await hook.unmount();
            await disconnect();
        }
    });

    it('requests the selected Cloud revision only when the owner opens What guests see', async () => {
        const disconnect = await connectCloudAccount();
        host.cloudPublication = {
            publicShare: { id: 'existing-cloud-share', subject: { kind: 'artifact', id: CLOUD_PREVIEW_ID }, expiresAt: null, maxUses: 1,
                useCount: 0, isConsentRequired: false, networkOff: false, createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' },
            viewerOrigin: CLOUD_ENDPOINT, headerVersion: 2, bodyVersion: 6,
            dataEncryptionKey: 'YQ==', sealedDiscussionKey: null, discussionDataEncryptionKey: null,
        };
        const scope = { serverId: host.serverId, accountId: 'owner' };
        const cloud = { key: CLOUD_ACCOUNT, destination: CLOUD_DESTINATION };
        function PreviewLink() {
            const link = useDocumentPublicLinkController({ scope, artifactId: CLOUD_PREVIEW_ID, cloud, enabled: true, canManage: true });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="design_preview.v1" />;
        }
        const screen = await renderScreen(<PreviewLink />);
        try {
            await settle();
            expect(host.cloudRequests.every(request => !request.path.includes('previewBodyVersion='))).toBe(true);
            expect(screen.getTextContent()).toContain('Frozen at version 6');
            host.cloudPublication = { ...host.cloudPublication!, bodyVersion: 7 };
            await screen.pressByTestIdAsync('document-share-public-link-open-preview');
            await settle();
            expect(host.cloudRequests.filter(request => request.path.includes('previewBodyVersion='))).toEqual([{
                path: `${CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1}/${CLOUD_PREVIEW_ID}?previewBodyVersion=6`,
                method: 'GET', accountId: CLOUD_ACCOUNT,
            }]);
            expect(diagnosticCodes(screen, 'document-share-public-link-preview-failed')).toEqual(['version-mismatch']);
            expect(screen.getTextContent()).toContain('Frozen at version 6');
            expect(host.publicRequests).toEqual([]);
        } finally {
            await screen.unmount();
            await disconnect();
        }
    });

    it('keeps Cloud isolation recovery in the Link card when the source Home setup cannot resolve the refusal', async () => {
        const disconnect = await connectCloudAccount();
        const directory = createAccountServiceDesignPreviewPublicationClient(CLOUD_DESTINATION);
        const scope = { serverId: host.serverId, accountId: 'owner' };
        const cloud = { key: CLOUD_ACCOUNT, destination: CLOUD_DESTINATION };
        function PreparedPreviewLink() {
            const link = useDocumentPublicLinkController({ scope, cloud, artifactId: CLOUD_PREVIEW_ID, enabled: false, canManage: true });
            // Fixture addresses the presentation boundary after source freeze and sealing.
            const create = async () => (await directory.publish({
                artifactId: CLOUD_PREVIEW_ID, lookupId: 'cloud-preview-lookup', header: 'YQ==', body: 'YQ==', dataEncryptionKey: 'YQ==',
                expectedOwnerContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(new Uint8Array(32)),
                encryptedDataKey: 'YQ==', hideGuestEmail: true,
            })).publicShare;
            return <DocumentPublicLinkSection link={{ ...link, loaded: true, create }} idPrefix="" />;
        }
        const screen = await renderScreen(<PreparedPreviewLink />);
        try {
            await screen.pressByTestIdAsync('session-public-link-options-create');
            await settle();
            expect(diagnosticCodes(screen, 'session-public-link-mutation-error')).toContain('public_share_isolation_unavailable');
            expect(host.cloudRequests).toEqual([{ path: CLOUD_DESIGN_PREVIEW_PUBLICATIONS_PATH_V1, method: 'POST', accountId: CLOUD_ACCOUNT }]);
            expect(screen.findByTestId('session-public-link-configure')).toBeNull();
            expect(screen.findByTestId('session-public-link-options-create')).not.toBeNull();
            expect(screen.getTextContent()).not.toContain(t('session.collaboration.pane.linkUnavailable'));
        } finally {
            await screen.unmount();
            await disconnect();
        }
    });

    it('opens the checkout Work in the document link controls without writing an Artifact or grant', async () => {
        const { createPluginSurfaceHostApi } = await import('@/components/plugins/surfaces/createPluginSurfaceHostApi');
        const { createPluginSurfaceLocalHostHandlers } = await import('@/components/plugins/surfaces/pluginSurfaceLocalHostHandlers');
        const { DESIGN_PLUGIN_ID } = await import('@happier-dev/plugins-design/render-actions');
        const scope = { serverId: host.serverId, accountId: 'owner' };
        const surfaceContext = {
            pluginId: DESIGN_PLUGIN_ID, contributionId: 'design-studio', surfaceId: 'checkout-work',
            placement: 'appSurface' as const, platform: 'web' as const, channel: 'internal' as const,
            resourceScope: [], diagnostics: [],
        };
        const built = createPluginSurfaceHostApi({ surfaceContext,
            handlers: createPluginSurfaceLocalHostHandlers({ surfaceContext, deviceScope: scope }) });
        const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
        const repo = { kind: 'design_repo_work', presentation: 'share', name: 'Checkout pricing',
            ref: { kind: 'repo', workspaceId: 'pricing', machineId: 'desktop', path: '.happier/designs/pricing/work.json' },
            repoSaveBasis: { files: {}, manifestHash: 'a'.repeat(64) } } as const;
        try {
            await act(async () => {
                await expect(built.handleRequest({ version: 1, requestId: 'share-checkout', method: 'openResource',
                    payload: repo, surface: surfaceContext })).resolves.toBeNull();
            });
            expect(screen.findByTestId('document-share-public-link-controls')).not.toBeNull();
            expect(renderedModalHost.show).toHaveBeenCalledWith(expect.objectContaining({
                chrome: expect.objectContaining({ title: t('shareSheet.documents.shareTitle', { name: repo.name }) }),
            }));
            expect(host.requests).toEqual([]);
            expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([]);
            expect(host.artifactRequests.filter(request => request.method === 'POST' && request.path === '/v1/artifacts')).toEqual([]);
        } finally {
            built.dispose?.();
            await screen.unmount();
        }
    });

    it('offers the same Cloud connection on the repository Design share entry, until suggestions are off or Cloud hosts the link', async () => {
        const { createPluginSurfaceHostApi } = await import('@/components/plugins/surfaces/createPluginSurfaceHostApi');
        const { createPluginSurfaceLocalHostHandlers } = await import('@/components/plugins/surfaces/pluginSurfaceLocalHostHandlers');
        const { DESIGN_PLUGIN_ID } = await import('@happier-dev/plugins-design/render-actions');
        const previous = resolveSelectedAccountServiceEndpoint();
        await setAccountServiceEndpoint({ url: HAPPIER_CLOUD_ORIGIN, source: 'user' });
        const features = createRootLayoutFeaturesResponse();
        for (const id of ['sharing.public', 'happierCloud.hostLinks', 'happierCloud.suggest'] as const) {
            expect(tryWriteServerEnabledBitInPlace(features, id, true)).toBe(true);
        }
        await act(async () => primeServerFeaturesSnapshot({ serverId: host.serverId, snapshot: { status: 'ready', features } }));
        const push = vi.mocked(useRouter().push);
        push.mockClear();
        const scope = { serverId: host.serverId, accountId: 'owner' };
        const surfaceContext = {
            pluginId: DESIGN_PLUGIN_ID, contributionId: 'design-studio', surfaceId: 'checkout-work',
            placement: 'appSurface' as const, platform: 'web' as const, channel: 'internal' as const,
            resourceScope: [], diagnostics: [],
        };
        const built = createPluginSurfaceHostApi({ surfaceContext,
            handlers: createPluginSurfaceLocalHostHandlers({ surfaceContext, deviceScope: scope }) });
        const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
        const repo = { kind: 'design_repo_work', presentation: 'share', name: 'Checkout pricing',
            ref: { kind: 'repo', workspaceId: 'pricing', machineId: 'desktop', path: '.happier/designs/pricing/work.json' },
            repoSaveBasis: { files: {}, manifestHash: 'a'.repeat(64) } } as const;
        const connect = 'document-share-link-connect-cloud';
        try {
            await act(async () => {
                await expect(built.handleRequest({ version: 1, requestId: 'share-checkout', method: 'openResource',
                    payload: repo, surface: surfaceContext })).resolves.toBeNull();
            });
            await waitForHomeGovernance(() => expect(screen.findByTestId(connect)).not.toBeNull());
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: { 'happierCloud.suggest': false } }));
            await waitForHomeGovernance(() => expect(screen.findByTestId(connect)).toBeNull());
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: {} }));
            await waitForHomeGovernance(() => expect(screen.findByTestId(connect)).not.toBeNull());
            const disconnect = await connectCloudAccount();
            try {
                await waitForHomeGovernance(() => expect(screen.findByTestId('document-share-link-destination:cloud')).not.toBeNull());
                expect(screen.findByTestId(connect)).toBeNull();
            } finally { await disconnect(); }
            await waitForHomeGovernance(() => expect(screen.findByTestId(connect)).not.toBeNull());
            await screen.pressByTestIdAsync(connect);
            expect(push).toHaveBeenCalledWith('/settings/account');
        } finally {
            await act(async () => storage.getState().applySettingsLocal({ featureToggles: {} }));
            built.dispose?.();
            await screen.unmount();
            await setAccountServiceEndpoint(previous);
        }
    });

    it('creates a signed-in link for a Design System and explains that joined people keep access', async () => {
        host.document = { header: { kind: 'design_system.v1', title: 'Garden' }, body: '{}' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_system.v1" />);
        await settle();
        // The same-Home switch sits with the people; what turning it off does is said over the live link.
        expect(screen.getTextContent()).toContain(t('shareSheet.documents.signedInLink.off'));
        const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { await toggle.props.onValueChange(true); });
        await settle();
        expect(screen.getTextContent()).toContain(t('botTemplates.signedInLinkKeepsAccess'));
        expect(host.signedInRequests.filter(request => request.method === 'POST')).toMatchObject([
            { body: { artifactId: 'wf-1', lookupId: expect.any(String) } },
        ]);
        expect(host.signedInShare?.audience).toBe('signed_in');
        expect(screen.findHostByTestId('document-share-signed-in-link-url')?.props.value).toContain('/share/artifact/');
    });

    it('lists a workflow\'s grants with the document labels and the Team-run rule', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        expect(host.requests[0]).toEqual({ method: 'GET' });
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        expect(screen.findByTestId('document-share-grant-team:studio')).not.toBeNull();
        const text = screen.getTextContent();
        expect(text).toContain('Can edit');
        expect(text).toContain('Can use');
        expect(text).not.toContain('Can steer');
        // The sharing rules sit behind the sheet's Details row, never as a legend trailing the list.
        expect(text).not.toContain('The team sees every run');
        await screen.pressByTestIdAsync('document-share-help');
        expect(screen.getTextContent()).toContain('The team sees every run');
    });

    it('shows when a shared document reader needs to finish encryption setup', async () => {
        host.grants = [ana, { ...studio, readiness: {
            readyCount: 1,
            pendingCount: 0,
            unavailableCounts: { plain_account: 0, encryption_setup_required: 1, encryption_inconsistent: 0 },
        } }];
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        try {
            await settle();
            expect(screen.findByTestId('document-share-grant-team:studio')).not.toBeNull();
            expect(screen.getTextContent()).toContain(t('shareSheet.tasks.readiness.setupRequired'));
        } finally {
            await screen.unmount();
        }
    });

    it('counts only people and Teams with somebody who can open the document', async () => {
        const nobody = { readyCount: 0, pendingCount: 0,
            unavailableCounts: { plain_account: 1, encryption_setup_required: 0, encryption_inconsistent: 0 } };
        host.grants = [{ ...ana, readiness: nobody }, studio];
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        try {
            await settle();
            expect(screen.getTextContent()).toContain(t('shareSheet.tasks.readiness.homeManaged'));
            expect(screen.getTextContent()).toContain(t('shareSheet.documents.audience', { people: 1, teams: 1 }));
        } finally {
            await screen.unmount();
        }
    });

    it('names nothing to wait for once this app has passed on the key to a new recipient', async () => {
        host.receiptPredatesKeys = true;
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        try {
            await settle();
            await startAdding(screen);
            await screen.pressByTestIdAsync('document-share-candidate-team:payments');
            await settle();
            expect(screen.findByTestId('document-share-grant-team:payments')).not.toBeNull();
            expect(screen.getTextContent()).not.toContain(t('shareSheet.tasks.readiness.membersKeysPending', { count: 1 }));
        } finally {
            await screen.unmount();
        }
    });

    it('offers view access for deployment links and removes saved edit and admin grants', async () => {
        const kind = DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1;
        host.document = { header: { kind, title: 'Billing database' }, body: '{}' };
        host.grants = [{ ...ana, accessLevel: 'edit' }, { ...studio, accessLevel: 'admin' }];
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={kind} />);
        try {
            await settle();
            expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
            expect(screen.findByTestId('document-share-grant-team:studio')).not.toBeNull();
            for (const key of ['account:ana', 'team:studio']) {
                expect(screen.findByTestId(`document-share-level:${key}`)).toBeNull();
                expect(screen.findByTestId(`document-share-remove:${key}`)).not.toBeNull();
            }
            expect(screen.getTextContent()).not.toContain(t('shareSheet.documents.levels.canEdit'));
            expect(screen.getTextContent()).not.toContain(t('shareSheet.documents.levels.admin'));

            for (const [key, principal] of [['account:ana', ana.principal], ['team:studio', studio.principal]] as const) {
                await screen.pressByTestIdAsync(`document-share-remove:${key}`);
                await screen.pressByTestIdAsync(`document-share-remove-confirm:${key}`);
                await settle();
                expect(host.requests.at(-1)).toEqual({ method: 'DELETE', body: { artifactId: 'wf-1', principal } });
                expect(screen.findByTestId(`document-share-grant-${key}`)).toBeNull();
            }
            await startAdding(screen);
            await screen.pressByTestIdAsync('document-share-candidate-team:payments');
            await settle();
            expect(host.requests.at(-1)).toEqual({ method: 'PUT',
                body: { artifactId: 'wf-1', principal: { kind: 'team', teamId: 'payments' }, accessLevel: 'view' } });
        } finally {
            await screen.unmount();
        }
    });

    it('changes, adds and removes access only through the Artifact grant Actions', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        await screen.pressByTestIdAsync('document-share-level:account:ana');
        // Levels keep one order whatever the adapter or the grant says.
        expect(renderedTestIds(screen, 'document-share-level:account:ana:')).toEqual([
            'document-share-level:account:ana:view', 'document-share-level:account:ana:edit', 'document-share-level:account:ana:admin',
        ]);
        await screen.pressByTestIdAsync('document-share-level:account:ana:admin');
        await settle();
        expect(host.requests.at(-1)).toEqual({ method: 'PUT',
            body: { artifactId: 'wf-1', principal: { kind: 'account', accountId: 'ana' }, accessLevel: 'admin' } });

        await startAdding(screen);
        await screen.pressByTestIdAsync('document-share-candidate-team:payments');
        await settle();
        expect(host.requests.at(-1)).toEqual({ method: 'PUT',
            body: { artifactId: 'wf-1', principal: { kind: 'team', teamId: 'payments' }, accessLevel: 'view' } });
        expect(screen.findByTestId('document-share-grant-team:payments')).not.toBeNull();

        await screen.pressByTestIdAsync('document-share-grant-team:studio');
        await screen.pressByTestIdAsync('document-share-remove:team:studio');
        await screen.pressByTestIdAsync('document-share-remove-confirm:team:studio');
        await settle();
        expect(host.requests.at(-1)).toEqual({ method: 'DELETE',
            body: { artifactId: 'wf-1', principal: { kind: 'team', teamId: 'studio' } } });
        expect(screen.findByTestId('document-share-grant-team:studio')).toBeNull();
    });

    it('protects the required Team access while leaving ordinary grants editable', async () => {
        host.grants = [ana, { ...studio, accessLevel: 'edit', requiredByTeamPolicy: true }];
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind={REVIEW_ARTIFACT_KIND_V1} />);
        await settle();

        await screen.pressByTestIdAsync('document-share-grant-team:studio');
        expect(screen.findByTestId('document-share-remove:team:studio')).toBeNull();
        expect(screen.findByTestId('document-share-remove-reason:team:studio')).not.toBeNull();
        await screen.pressByTestIdAsync('document-share-level:team:studio');
        expect(renderedTestIds(screen, 'document-share-level:team:studio:')).toEqual([
            'document-share-level:team:studio:edit', 'document-share-level:team:studio:admin',
        ]);
        await screen.pressByTestIdAsync('document-share-grant-account:ana');
        expect(screen.findByTestId('document-share-remove:account:ana')).not.toBeNull();
        expect(host.requests.every(request => request.method === 'GET')).toBe(true);
    });

    it('lets an administrator edit, add and remove grants without assigning admin', async () => {
        host.access = 'admin';
        host.ownerAccountId = 'document-owner';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        await startAdding(screen);
        expect(screen.findByTestId('document-share-candidate-team:payments')).not.toBeNull();
        expect(screen.findByTestId('document-share-public-link')).toBeNull();
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
        await screen.pressByTestIdAsync('document-share-level:account:ana');
        expect(renderedTestIds(screen, 'document-share-level:account:ana:')).toEqual([
            'document-share-level:account:ana:view', 'document-share-level:account:ana:edit',
        ]);
        await screen.pressByTestIdAsync('document-share-level:account:ana:view');
        await settle();
        expect(host.requests.at(-1)).toEqual({ method: 'PUT',
            body: { artifactId: 'wf-1', principal: { kind: 'account', accountId: 'ana' }, accessLevel: 'view' } });

        await waitForHomeGovernance(async () => {
            await settle();
            expect(screen.findByTestId('document-share-candidate-team:payments')).not.toBeNull();
        });
        await screen.pressByTestIdAsync('document-share-candidate-team:payments');
        await settle();
        expect(screen.findByTestId('document-share-grant-team:payments')).not.toBeNull();
        await screen.pressByTestIdAsync('document-share-grant-team:studio');
        await screen.pressByTestIdAsync('document-share-remove:team:studio');
        await screen.pressByTestIdAsync('document-share-remove-confirm:team:studio');
        await settle();
        expect(screen.findByTestId('document-share-grant-team:studio')).toBeNull();
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
    });

    it('clears the controller roster after acknowledged self-revocation', async () => {
        host.access = 'admin';
        host.ownerAccountId = 'document-owner';
        host.revokeOnRemove = true;
        const self = { kind: 'account' as const, accountId: 'owner' };
        host.grants = [{ ...ana, principal: self, accessLevel: 'admin' }, studio];
        const hook = await renderHook(() => useDocumentShareController({ artifactId: 'wf-1',
            scope: { serverId: host.serverId, accountId: 'owner' } }));
        await settle();
        expect(hook.getCurrent().grants).toHaveLength(2);

        await act(async () => { hook.getCurrent().actions.confirmRemove(self); });
        expect(host.requests.filter(request => request.method === 'DELETE')).toEqual([]);
        await act(async () => { hook.getCurrent().actions.requestRemove(self); });
        await act(async () => { hook.getCurrent().actions.confirmRemove({ kind: 'team', teamId: 'studio' }); });
        expect(host.requests.filter(request => request.method === 'DELETE')).toEqual([]);
        await act(async () => { hook.getCurrent().actions.cancelRemove(self); });
        await act(async () => { hook.getCurrent().actions.confirmRemove(self); });
        expect(host.requests.filter(request => request.method === 'DELETE')).toEqual([]);
        await act(async () => { hook.getCurrent().actions.requestRemove(self); });
        await act(async () => { hook.getCurrent().actions.confirmRemove(self); });
        await settle();
        expect(host.access).toBeNull();
        expect(hook.getCurrent().grants).toEqual([]);
        expect(hook.getCurrent().model).toMatchObject({ editable: false, stale: false, owner: null, grants: [], directory: { sections: [] } });
        expect(hook.getCurrent().issue).toMatchObject({ code: 'artifact_access_revoked', retryable: false });
        expect(hook.getCurrent().loading).toBe(false);
    });

    it('replaces the sheet controls with an access-lost state after self-revocation', async () => {
        host.access = 'admin';
        host.ownerAccountId = 'document-owner';
        host.revokeOnRemove = true;
        host.grants = [{ ...ana, principal: { kind: 'account', accountId: 'owner' }, accessLevel: 'admin' }, studio];
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-grant-account:owner');
        await screen.pressByTestIdAsync('document-share-remove:account:owner');
        await screen.pressByTestIdAsync('document-share-remove-confirm:account:owner');
        await settle();

        expect(renderedTestIds(screen, 'document-share-grant-')).toEqual([]);
        expect(renderedTestIds(screen, 'document-share-candidate-')).toEqual([]);
        expect(screen.findByTestId('document-share-public-link')).toBeNull();
        expect(screen.findByTestId('document-share-editor:list:document-share:option:issue')).not.toBeNull();
        expect(screen.findByTestId('document-share-editor:list:document-share:option:read-only')).toBeNull();
    });

    it('shows a recipient the roster without any way to change it', async () => {
        host.access = 'edit';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        expect(screen.findByTestId('document-share-candidate-team:payments')).toBeNull();
        await screen.pressByTestIdAsync('document-share-grant-account:ana');
        expect(screen.findByTestId('document-share-remove:account:ana')).toBeNull();
        expect(screen.findByTestId('document-share-level:account:ana:admin')).toBeNull();
        expect(screen.findByTestId('document-share-public-link')).toBeNull();
        expect([...host.publicRequests, ...host.signedInRequests]).toEqual([]);
    });

    it('copies the link that lets people in, and offers no address nobody new can open once that link is no longer known here', async () => {
        const open = () => renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" linkPath="/artifacts/wf-1" />);
        const screen = await open();
        await settle();
        expect(screen.findByTestId('document-share-copy-link')).not.toBeNull();
        const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { await toggle.props.onValueChange(true); });
        await settle();
        expect(screen.findByTestId('document-share-copy-link')).not.toBeNull();
        await screen.unmount();

        const reopened = await open();
        await settle();
        expect(reopened.getTextContent()).toContain(t('shareSheet.documents.signedInLink.on'));
        expect(reopened.findByTestId('document-share-copy-link')).toBeNull();
    });

    it('offers both a guest link and a signed-in link for an ordinary document kind', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        expect(screen.findByTestId('document-share-public-link')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('shareSheet.documents.signedInLink.off'));
        const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { await toggle.props.onValueChange(true); });
        await settle();
        expect(host.signedInRequests.filter(request => request.method === 'POST')).toMatchObject([
            { body: { artifactId: 'wf-1', lookupId: expect.any(String) } },
        ]);
        expect(host.signedInShare?.audience).toBe('signed_in');
        // The two links stay separate choices: turning on one leaves the other off.
        expect(host.publicShare).toBeNull();
    });

    it('offers a signed-in link for a design preview and says joined people keep access after it is turned off', async () => {
        host.document = { header: { kind: 'design_preview.v1', title: 'Review' }, body: '{}' };
        const guestLink = { id: 'guest-share', subject: { kind: 'artifact' as const, id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 1, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' as const };
        host.publicShare = guestLink;
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_preview.v1" />);
        await settle();
        if (!screen.findByTestId('document-share-pane:link')) await screen.pressByTestIdAsync('document-share-public-link');
        // The link is named for what it opens, and one use is one use.
        const linkText = screen.getTextContent();
        expect(linkText).toContain('Read-only design.');
        expect(linkText).toContain('1 use ·');
        expect(linkText).not.toContain('Read-only document');
        const toggle = () => screen.find(node => node.props.testID === 'document-share-signed-in-link' && typeof node.props.onValueChange === 'function');
        await act(async () => { await toggle().props.onValueChange(true); });
        await settle();
        expect(host.signedInShare?.audience).toBe('signed_in');
        // Said while the link is on, before the owner turns it off.
        expect(screen.getTextContent()).toContain(t('botTemplates.signedInLinkKeepsAccess'));
        await act(async () => { await toggle().props.onValueChange(false); });
        await answerNativeReview();
        await settle();
        expect(host.signedInRequests.filter(request => request.method === 'DELETE')).toHaveLength(1);
        expect(host.signedInShare).toBeNull();
        expect(host.publicRequests.filter(request => request.method === 'DELETE')).toEqual([]);
        expect(host.publicShare).toEqual(guestLink);
        // The guest link still opens it, so the row is off without saying that only the people above can.
        expect(screen.getTextContent()).not.toContain(t('shareSheet.documents.signedInLink.off'));
    });

    it('offers the owner link creation in the existing share sheet', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        expect(host.publicRequests).toEqual([{ method: 'GET' }]);
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.findByTestId('session-public-link-options')).not.toBeNull();
    });

    it('shows an existing public link as on before the owner opens its controls', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        expect(screen.findByTestId('document-share-public-link')?.props.accessibilityLabel).toContain('On');
        expect(screen.findByTestId('document-share-public-link-controls')).toBeNull();
    });

    it('opens on People with who can open it, and keeps the link controls on the Link tab', async () => {
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        expect(screen.findByTestId('document-share-tab:people')).not.toBeNull();
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        expect(screen.findByTestId('document-share-summary')).not.toBeNull();
        expect(screen.findByTestId('document-share-pane:link')).toBeNull();
        expect(screen.findByTestId('session-public-link-options')).toBeNull();

        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.findByTestId('session-public-link-options')).not.toBeNull();

        await screen.pressByTestIdAsync('document-share-tab:people');
        await settle();
        expect(screen.findByTestId('document-share-grant-account:ana')).not.toBeNull();
        // The Link pane stays mounted while People shows, so its state survives the switch.
        expect(screen.findByTestId('document-share-pane:link')).not.toBeNull();
    });

    // The Home's public-share routes answer codes outside the Artifact access producer set; only the
    // closed generic cause reaches the owner, never the Home's own string.
    it('presents a refused public-link read through its closed cause only', async () => {
        host.publicListError = 'public_share_forbidden';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(diagnosticCodes(screen, 'session-public-link-retry')).toEqual(['public_share_request_failed']);
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkLoadFailed'));
        expect(screen.getTextContent()).not.toContain('public_share_forbidden');
        host.publicListError = null;
        await screen.pressByTestIdAsync('session-public-link-retry-action');
        await settle();
        expect(screen.findByTestId('session-public-link-retry')).toBeNull();
    });

    it('shows the frozen Home revision of an active Design guest link without recreating it', async () => {
        host.document = { header: { kind: 'design_preview.v1', title: 'Review' }, body: '{}' };
        host.documentVersion = 14;
        host.publicShare = { id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="design_preview.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.findByTestId('document-share-public-link-update-preview')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Frozen at version 14');
        expect(host.publicRequests.map(request => request.method)).toEqual(['GET']);
    });

    it.each(['embedded', 'linked_unsplash'] as const)('updates a link with its own %s photos and no further question', async photos => {
        host.document = { header: { kind: 'design_preview.v1', title: 'Review', unsplashPhotoDelivery: photos }, body: '{}' };
        host.publicShare = { id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const refresh = vi.fn(async () => ({ ok: true as const, result: null }));
        function PreviewLink() {
            const link = useDocumentPublicLinkController({
                scope: { serverId: host.serverId, accountId: 'owner' }, artifactId: 'wf-1', enabled: true, canManage: true,
            });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="design_preview.v1" updatePreview={refresh} />;
        }
        const screen = await renderScreen(<PreviewLink />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link-update-preview');
        await settle();
        expect(refresh).toHaveBeenLastCalledWith(expect.any(Function), photos);
        expect(screen.findByTestId('document-share-public-link-unsplash') !== null).toBe(photos === 'linked_unsplash');
    });

    it('uses the frozen Work revision for the label and private-edit count on Home and Cloud', async () => {
        // The host serves its one Artifact; here it is the frozen Home copy the Work's link points at, stamped by its publish.
        const homeCopy = (version: number, at: number) => ({
            header: { kind: 'design_preview.v1', title: 'Review', unsplashPhotoDelivery: 'embedded', sourceVersion: version, frozenAt: at }, body: '{}' });
        host.document = homeCopy(14, Date.UTC(2026, 11, 14, 9, 30));
        host.documentVersion = 4;
        host.publicShare = { id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const scope = { serverId: host.serverId, accountId: 'owner' };
        // The Design plugin's preview list is the boundary here; its Home time only stands in for a copy without a stamp.
        const subject = { key: 'work-1', list: async () => [{ artifactId: 'wf-1', frozen: { at: Date.UTC(2026, 11, 1, 12, 0) } }],
            prepare: async () => null };
        const refresh = vi.fn(async () => {
            // Stands for the Design publish Action, which writes the newly stamped Home copy.
            const at = Date.UTC(2026, 11, 15, 10, 0);
            host.document = homeCopy(17, at);
            host.documentVersion = 5;
            return { ok: true as const, result: { revision: { headerVersion: 5, bodyVersion: 5 }, frozen: { at, version: 17 } } };
        });
        function WorkLink() {
            const link = useDocumentPublicLinkController({ scope, subject, kind: 'design_preview.v1', enabled: true, canManage: true });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="design_preview.v1" updatePreview={refresh} workVersion={17} />;
        }
        const text = (screen: Awaited<ReturnType<typeof renderScreen>>, id: string) =>
            [...new Set(screen.findAllByTestId(id).flatMap(node => node.findAll(child => typeof child.children[0] === 'string')
                .map(child => child.children.join(''))))].join(' | ');
        const when = (at: number) => formatWithCachedDateTimeFormatter(at, undefined,
            { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        const frozenLine = (version: number, at: number) => t('shareSheet.publicLink.frozenAt', { version, when: when(at) });
        const home = resolveHomeDisplayLabel(getServerProfileById(host.serverId), '');
        const pressUpdate = async (screen: Awaited<ReturnType<typeof renderScreen>>) => {
            await screen.pressByTestIdAsync('document-share-public-link-update-preview');
            await settle();
        };
        let screen = await renderScreen(<WorkLink />);
        try {
            await settle();
            expect(text(screen, 'document-share-public-link-frozen')).toContain(frozenLine(14, Date.UTC(2026, 11, 14, 9, 30)));
            expect(text(screen, 'document-share-public-link-frozen')).toContain(t('shareSheet.publicLink.newerVersions', { count: 3 }));
            expect(text(screen, 'document-share-public-link-served')).toContain(t('shareSheet.publicLink.servedBy', { name: home }));

            await pressUpdate(screen);
            expect(refresh).toHaveBeenCalledTimes(1);
            expect(host.publicRequests.map(request => request.method)).toEqual(['GET']);
            expect(text(screen, 'document-share-public-link-frozen')).toContain(frozenLine(17, Date.UTC(2026, 11, 15, 10, 0)));
            expect(text(screen, 'document-share-public-link-frozen')).not.toContain(t('shareSheet.publicLink.newerVersions', { count: 3 }));

            // Reopening the same link reads the same frozen copy, and the URL stays the one already issued.
            await screen.unmount();
            screen = await renderScreen(<WorkLink />);
            await settle();
            expect(text(screen, 'document-share-public-link-frozen')).toContain(frozenLine(17, Date.UTC(2026, 11, 15, 10, 0)));
            expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([]);
        } finally {
            await screen.unmount();
        }

        const disconnect = await connectCloudAccount();
        // The Cloud Account's own key custody opens the copy Cloud serves; the fixture seals each copy as Cloud holds it.
        const cloudOwner = await createEncryptionFromAuthCredentials({
            token: 'cloud-owner-token', secret: encodeBase64(new Uint8Array(32).fill(23), 'base64url'),
        });
        await accountDirectoryAuthCredentials.set({ endpoint: CLOUD_ENDPOINT, serverIdentityId: CLOUD_IDENTITY },
            { token: `header.${Buffer.from(JSON.stringify({ sub: CLOUD_ACCOUNT })).toString('base64url')}.signature` },
            { retainedContentKey: { publicKey: encodeBase64(cloudOwner.contentDataKey, 'base64'),
                machineKey: encodeBase64(cloudOwner.getContentPrivateKey(), 'base64') } });
        const cloudDataKey = new Uint8Array(32).fill(41);
        const cloudCopy = async (stamp?: Readonly<{ version: number; at: number }>) => ({
            header: await new ArtifactEncryption(cloudDataKey).encryptHeader({ kind: 'design_preview.v1', title: 'Review',
                unsplashPhotoDelivery: 'embedded', ...(stamp ? { sourceVersion: stamp.version, frozenAt: stamp.at } : {}) }),
            dataEncryptionKey: encodeBase64(await cloudOwner.encryptEncryptionKey(cloudDataKey, { suite: 'legacy', purpose: 'artifact' }), 'base64'),
        });
        // Cloud first serves a copy frozen before copies carried their facts.
        host.cloudPublication = {
            publicShare: { id: 'existing-cloud-share', subject: { kind: 'artifact', id: CLOUD_PREVIEW_ID }, expiresAt: null, maxUses: null,
                useCount: 0, isConsentRequired: false, networkOff: false, createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', commentMode: 'open' },
            viewerOrigin: CLOUD_ENDPOINT, headerVersion: 1, bodyVersion: 1, sealedDiscussionKey: null, discussionDataEncryptionKey: null,
            ...await cloudCopy(),
        };
        const cloud = { key: CLOUD_ACCOUNT, destination: CLOUD_DESTINATION };
        // Home facts a Cloud link must never report: the Home preview is already at version 16.
        const cloudSubject = { key: 'work-1-cloud', list: async () => [{ artifactId: CLOUD_PREVIEW_ID,
            frozen: { at: Date.UTC(2026, 11, 14, 9, 30), version: 16 } }], prepare: async () => null };
        const cloudWrites = [{ version: 15, at: Date.UTC(2026, 11, 13, 8, 0) }, null, { version: 17, at: Date.UTC(2026, 11, 15, 10, 0) }];
        const cloudRefresh = vi.fn(async () => {
            const stamp = cloudWrites.shift();
            if (!stamp) {
                return { ok: false as const, code: 'cloud_link_destination_outcome_unknown', reason: 'cloud_link_destination_outcome_unknown',
                    effectAttempted: false };
            }
            // Stands for the Cloud write the real refresh makes; the Cloud server then serves the new copy.
            const bodyVersion = host.cloudPublication!.bodyVersion + 1;
            host.cloudPublication = { ...host.cloudPublication!, bodyVersion, ...await cloudCopy(stamp) };
            return { ok: true as const, result: { publishedVersion: { kind: 'cloud', bodyVersion }, frozen: stamp } };
        });
        function CloudLink() {
            const link = useDocumentPublicLinkController({ scope, subject: cloudSubject, cloud, enabled: true, canManage: true });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="design_preview.v1" updatePreview={cloudRefresh} workVersion={17} />;
        }
        let cloudScreen = await renderScreen(<CloudLink />);
        try {
            await settle();
            // Opening Cloud's sealed copy takes as long as its real decryption does.
            await waitForHomeGovernance(() => expect(text(cloudScreen, 'document-share-public-link-served'))
                .toContain(t('shareSheet.publicLink.servedBy', { name: t('setupOnboarding.relayCloudTitle') })));
            expect(text(cloudScreen, 'document-share-public-link-frozen')).toBe(t('shareSheet.publicLink.frozenAt', { version: 1, when: '' }));

            // The first successful refresh stamps Cloud's copy, and the open sheet shows it without reopening.
            await pressUpdate(cloudScreen);
            expect(text(cloudScreen, 'document-share-public-link-frozen')).toContain(frozenLine(15, Date.UTC(2026, 11, 13, 8, 0)));
            expect(text(cloudScreen, 'document-share-public-link-frozen')).toContain(t('shareSheet.publicLink.newerVersions', { count: 2 }));

            // A refused update leaves Cloud's copy; reopened, the sheet still reports it rather than the Home preview.
            await pressUpdate(cloudScreen);
            await cloudScreen.unmount();
            cloudScreen = await renderScreen(<CloudLink />);
            await settle();
            expect(text(cloudScreen, 'document-share-public-link-frozen')).toContain(frozenLine(15, Date.UTC(2026, 11, 13, 8, 0)));

            await pressUpdate(cloudScreen);
            expect(cloudRefresh).toHaveBeenCalledTimes(3);
            expect(text(cloudScreen, 'document-share-public-link-frozen')).toContain(frozenLine(17, Date.UTC(2026, 11, 15, 10, 0)));
            expect(text(cloudScreen, 'document-share-public-link-frozen')).not.toContain(t('shareSheet.publicLink.newerVersions', { count: 2 }));
        } finally {
            await cloudScreen.unmount();
            await disconnect();
        }
    });

    it('lets the owner inspect the typed refusal when a Design preview update fails', async () => {
        host.publicShare = { id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        function PreviewLink() {
            const link = useDocumentPublicLinkController({
                scope: { serverId: host.serverId, accountId: 'owner' }, artifactId: 'wf-1', enabled: true, canManage: true,
            });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="design_preview.v1"
                updatePreview={async () => ({ ok: false, code: 'database_transaction_timeout', reason: 'database_transaction_timeout',
                    requestId: 'preview-update-request', effectAttempted: false,
                    failureCause: { phase: 'home.database.transaction', errorClass: 'HttpStatusError',
                        errorCode: 'database_transaction_timeout', httpStatus: 503 } })} />;
        }
        const screen = await renderScreen(<PreviewLink />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link-update-preview');
        await settle();
        const choices = modal.alert.mock.lastCall?.[2];
        const details = choices?.find((choice: { text: string }) => choice.text === t('approvals.technicalDetails'));
        expect(details).toBeDefined();
        details?.onPress();
        expect(modal.alert.mock.lastCall?.[1]).toContain('preview-update-request');
        expect(modal.alert.mock.lastCall?.[1]).toContain('home.database.transaction');
        expect(host.publicRequests.map(request => request.method)).toEqual(['GET']);
    });

    it('names the environment values and the steps with fixed values before issuing the Workflow link', async () => {
        host.document = { ...WORKFLOW_DOCUMENT, body: JSON.stringify({ kind: 'workflow-definition.v1', definition: {
            version: 1, inputs: [], defaults: {}, blocks: [
                { kind: 'step', id: 'ship', name: 'Ship', input: [], result: { kind: 'text' },
                document: { text: 'Ship it', references: [], attachments: [] },
                execution: { environmentVariables: { DEPLOY_TOKEN: 'private-value' } } },
                { kind: 'action', id: 'preview', name: 'Preview tools', actionId: 'sessions.spawn.mcp_servers.preview',
                    input: { directory: { kind: 'literal', value: '/publisher/private' } } },
                { kind: 'action', id: 'recipient', name: 'Run on recipient machine', actionId: 'machines.maintenance.set',
                    input: { machineId: { kind: 'input', name: 'recipientMachine' } } },
            ],
        } }) };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        await settle();
        expect(screen.findByTestId('document-share-public-link-environment')).not.toBeNull();
        expect(screen.getTextContent()).toContain('DEPLOY_TOKEN');
        expect(screen.getTextContent()).not.toContain('private-value');
        expect(screen.findByTestId('document-share-public-link-fixed-values')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Preview tools');
        expect(screen.getTextContent()).not.toContain('/publisher/private');
        expect(screen.getTextContent()).not.toContain('Run on recipient machine');

        await screen.pressByTestIdAsync('session-public-link-options-guests-see:everyone');
        await screen.pressByTestIdAsync('session-public-link-options-comments:view_only');
        await settle();
        expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([]);
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(host.publicRequests.filter(request => request.method !== 'GET')).toEqual([
            { method: 'POST', body: expect.objectContaining({ commentMode: 'view_only', commentVisibility: 'everyone' }) }]);
        expect(screen.findByTestId('session-public-link-options')).toBeNull();
    });

    it('sets guest comments and what guests see on the existing link through the update Action', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', commentMode: 'open', commentVisibility: 'own_and_replies' });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link-guests-see:everyone');
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link-comments:view_only');
        await settle();
        expect(host.publicRequests.filter(request => request.method === 'PATCH')).toEqual([
            { method: 'PATCH', body: { artifactId: WORKFLOW_PUBLICATION_ID, commentVisibility: 'everyone' } },
            { method: 'PATCH', body: { artifactId: WORKFLOW_PUBLICATION_ID, commentMode: 'view_only' } },
        ]);
        expect(host.publicShare).toMatchObject({ id: 'existing-share', commentMode: 'view_only', commentVisibility: 'everyone' });
        await screen.pressByTestIdAsync('document-share-public-link-comments:off');
        await settle();
        // With comments off, guests see nothing to choose between.
        expect(screen.findByTestId('document-share-public-link-guests-see')).toBeNull();
    });

    it('explains that a link made before guest comments needs a new link, and keeps comments off', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', commentMode: 'off', commentVisibility: 'own_and_replies' });
        host.publicUpdateError = 'public_share_review_key_required';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link-comments:open');
        await settle();
        expect(screen.findByTestId('document-share-public-link-comments-new-link')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('shareSheet.publicLink.comments.newLinkNeeded'));
        expect(screen.findByTestId('session-public-link-new')).not.toBeNull();
        expect(host.publicShare).toMatchObject({ commentMode: 'off' });
    });

    it('presents a refused access-log read through its closed cause while retaining the public link', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' });
        host.publicAuditError = 'public_share_unavailable';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await screen.pressByTestIdAsync('document-share-public-link-audit');
        await settle();
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkLoadFailed'));
        expect(screen.getTextContent()).not.toContain('public_share_unavailable');
        await openLinkFailureDetails(screen);
        expect(screen.getTextContent().includes(`${t('browserDiagnostics.host.devtools.fields.requestId')}: `)).toBe(true);
        expect(host.publicShare?.id).toBe('existing-share');
    });

    it('says a link turned off elsewhere is gone when its access log is asked for, shows it off, and offers no Retry', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        host.publicShare = null; // turned off on another device while this sheet stays open
        await screen.pressByTestIdAsync('document-share-public-link-audit');
        await settle();
        const text = screen.getTextContent();
        expect(text).toContain(t('shareSheet.publicLink.gone'));
        expect(text).not.toContain(t('session.collaboration.pane.linkLoadFailed'));
        expect(screen.findByTestId('session-public-link-options')).not.toBeNull();
        expect(screen.findByTestId('session-public-link-turn-off')).toBeNull();
        expect(text).not.toContain(t('common.retry'));
    });

    it('turning off a link that is already gone leaves it off without an error', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        host.publicShare = null;
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        await answerNativeReview();
        await settle();
        expect(screen.findByTestId('session-public-link-mutation-error')).toBeNull();
        expect(screen.findByTestId('session-public-link-options')).not.toBeNull();
    });

    it('keeps publication off and reports missing Home isolation without suggesting a blind retry', async () => {
        host.publicCreateError = 'public_share_isolation_unavailable';
        const hook = await renderHook(() => useDocumentPublicLinkController({ artifactId: 'wf-1',
            scope: { serverId: host.serverId, accountId: 'owner' }, enabled: true, canManage: true }));
        await settle();
        const failure = await hook.getCurrent().create({ isConsentRequired: true }).catch((error: unknown) => error);
        expect(failure).toMatchObject({ ok: false, errorCode: 'public_share_isolation_unavailable' });
        expect(hook.getCurrent().presentFailure(failure)).toMatchObject({
            code: 'public_share_isolation_unavailable', retryable: false,
        });
        expect(hook.getCurrent().publication).toBeNull();
        expect(hook.getCurrent().shareUrl).toBeNull();
        expect(host.publicShare).toBeNull();

        expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
    });

    it('withdraws the options after a setup refusal and offers Create again when the row is reopened on a repaired Home', async () => {
        host.publicCreateError = 'public_share_isolation_unavailable';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        // A workflow carries no visuals, so there is no network access to switch off.
        expect(screen.findByTestId('session-public-link-network-off')).toBeNull();
        await screen.pressByTestIdAsync('session-public-link-expiry:30');
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();

        expect(screen.findByTestId('session-public-link-mutation-error')).not.toBeNull();
        expect(screen.findByTestId('session-public-link-options')).toBeNull();
        expect(screen.findByTestId('session-public-link-options-create')).toBeNull();
        expect(screen.findByTestId('session-public-link-create')).toBeNull();
        expect(host.publicShare).toBeNull();
        expect(modal.alert).not.toHaveBeenCalled();
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkUnavailable'));
        await screen.pressByTestIdAsync('session-public-link-mutation-error-details-toggle');
        const detail = screen.findByTestId('session-public-link-mutation-error-details-code')?.props.children;
        expect(detail).toContain(`${t('browserDiagnostics.host.devtools.fields.requestId')}: `);

        // A fresh open owns no remembered refusal: once the Home is set up, Create works again.
        host.publicCreateError = null;
        const reopened = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await reopened.pressByTestIdAsync('document-share-public-link');
        expect(reopened.findByTestId('session-public-link-mutation-error')).toBeNull();
        await reopened.pressByTestIdAsync('session-public-link-expiry:30');
        await reopened.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(reopened.findByTestId('session-public-link-url')).not.toBeNull();
        expect(host.publicShare?.expiresAt).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    });

    it('keeps an older Workflow link visible and revocable after the owner loses its fragment', async () => {
        host.publicShare = { id: 'share-1', subject: { kind: 'artifact', id: 'wf-1' }, expiresAt: null, maxUses: null,
            useCount: 0, isConsentRequired: false, networkOff: false, createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' };
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.findByTestId('document-share-public-link-older')).not.toBeNull();
        expect(screen.findByTestId('document-share-public-link-gone')).toBeNull();
        expect(screen.findByTestId('document-share-public-link-refresh-workflow')).toBeNull();
        expect(screen.findByTestId('session-public-link-new')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkOn'));
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        await answerNativeReview();
        await waitForHomeGovernance(() => expect(host.publicShare).toBeNull());
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
    });

    it('revokes an older Workflow link when its frozen publication is also listed', async () => {
        const older = { id: 'older-workflow-link', subject: { kind: 'artifact' as const, id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false, networkOff: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1' as const };
        seedWorkflowPublication({ ...older, id: 'frozen-workflow-link' });
        host.olderWorkflowShare = older;
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.findByTestId('document-share-public-link-refresh-workflow')).not.toBeNull();
        expect(screen.findByTestId('document-share-public-link-older')).not.toBeNull();
        await screen.pressByTestIdAsync('document-share-public-link-revoke-older');
        await answerNativeReview();
        await waitForHomeGovernance(() => {
            expect(host.olderWorkflowShare).toBeNull();
            expect(screen.findByTestId('document-share-public-link-older')).toBeNull();
        });
        expect(host.publicShare?.id).toBe('frozen-workflow-link');
        expect(screen.findByTestId('document-share-public-link-refresh-workflow')).not.toBeNull();
    });

    it('creates a local fragment link, reads the owner audit and revokes through the canonical Actions', async () => {
        confirmAction.mockClear();
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(confirmAction).not.toHaveBeenCalled();

        // A document's link field names the link; its address is carried by Copy, Open and the QR code.
        expect(String(screen.findByTestId('session-public-link-url')?.props.children)).not.toContain('document-share-sheet.test');
        const readIssuedUrl = async () => {
            await screen.pressByTestIdAsync('session-public-link-qr');
            await settle();
            const qr = await vi.waitFor(() => {
                const node = screen.findAll((candidate) => typeof candidate.props.data === 'string')[0];
                expect(node).toBeDefined();
                return node!;
            });
            const address = qr.props.data as string;
            await screen.pressByTestIdAsync('session-public-link-qr');
            return address;
        };
        const issuedUrl = await readIssuedUrl();
        const url = new URL(issuedUrl);
        expect(url.origin).toBe('https://document-share-sheet.test');
        expect(url.pathname).toMatch(/^\/s\/[A-Za-z0-9_-]+$/);
        expect(url.hash).toMatch(/^#k=[A-Za-z0-9_-]{43}$/);
        const created = host.publicRequests.find((request) => request.method === 'POST')!;
        expect(created.body).toMatchObject({ subject: { kind: 'artifact', id: WORKFLOW_PUBLICATION_ID }, keyDerivation: 'fragment_v1' });
        expect(JSON.stringify(host.publicRequests)).not.toContain(url.hash.slice(3));
        expect(created.body).not.toHaveProperty('encryptedDataKey');
        await screen.pressByTestIdAsync('document-share-grant-account:ana');
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(await readIssuedUrl()).toBe(issuedUrl);
        host.documentVersion = 2;
        host.document = { header: { ...WORKFLOW_DOCUMENT.header, revision: { headerVersion: 2, bodyVersion: 2 } },
            body: WORKFLOW_DOCUMENT.body.replace('Saved prompt', 'Revised prompt') };
        expect(decodePlainArtifactStoredContent(host.workflowPublications.get(WORKFLOW_PUBLICATION_ID)!.body!))
            .toMatchObject({ body: expect.stringContaining('Saved prompt') });
        await screen.pressByTestIdAsync('document-share-public-link-refresh-workflow');
        await vi.waitFor(() => expect(decodePlainArtifactStoredContent(host.workflowPublications.get(WORKFLOW_PUBLICATION_ID)!.body!))
            .toMatchObject({ body: expect.stringContaining('Revised prompt') }));
        expect(await readIssuedUrl()).toBe(issuedUrl);
        await screen.pressByTestIdAsync('document-share-public-link-audit');
        await settle();
        expect(screen.findByTestId('document-share-public-link-visit:visit-1')).not.toBeNull();

        confirmAction.mockClear();
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        expect(host.publicShare).not.toBeNull();
        await answerNativeReview();
        await waitForHomeGovernance(async () => {
            await settle();
            expect(host.publicShare).toBeNull();
        });
        expect(confirmAction).not.toHaveBeenCalled();
        await waitForHomeGovernance(() => expect(host.publicShare).toBeNull());
        await settle();
        expect(screen.findByTestId('session-public-link-url')).toBeNull();
        expect(screen.findByTestId('session-public-link-options')).not.toBeNull();
        expect(host.publicRequests.some(request => request.method === 'DELETE')).toBe(true);
    });

    it.each(['text', 'binary'] as const)('restricts the public link for saved %s HTML without changing the document when issuance fails', async (storage) => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.publicCreateError = 'public_share_failed';
        host.binaryHtml = storage === 'binary';
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        await act(async () => { screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await vi.waitFor(() => expect(host.publicRequests.some(request => request.method === 'POST')).toBe(true));
        await settle();
        expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
        expect(host.documentUpdates).toEqual([]);
        expect(host.publicRequests.find(request => request.method === 'POST')?.body).toMatchObject({ networkOff: true });
        expect(host.publicShare).toBeNull();
        expect(screen.findByTestId('session-public-link-mutation-error')).not.toBeNull();
        expect(JSON.parse(host.document.body).files['index.html']).toBeDefined();
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(2);
        expect(host.documentUpdates).toEqual([]);
    });

    it('refreshes a changed saved network consequence and requires another user confirmation before issuance', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify(artifactHtmlBundleFromBodyV1('<p>Saved visual</p>')) };
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        host.document = { ...host.document, body: JSON.stringify({ ...JSON.parse(host.document.body), requestedCapabilities: { network: 'open' } }) };
        host.documentVersion += 1;
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        expect(screen.findByTestId('session-public-link-mutation-error')).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkNetworkCount', { count: 1, total: 1 }));
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(host.publicShare).not.toBeNull();
        expect(host.networkAtPublicCreate).toEqual([{ network: 'open' }]);
    });

    it('keeps confirmation current across content edits and reordered equivalent network origins', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'),
                requestedCapabilities: { networkOrigins: ['https://one.example.test', 'https://two.example.test'] } }) };
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        host.document = { ...host.document, body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Edited visual</p>'),
            requestedCapabilities: { networkOrigins: ['https://two.example.test', 'https://one.example.test'] } }) };
        host.documentVersion += 1;
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(host.publicShare).not.toBeNull();
        expect(host.documentUpdates).toEqual([]);
        expect(host.networkAtPublicCreate).toEqual([{ networkOrigins: ['https://two.example.test', 'https://one.example.test'] }]);
    });

    it('does not offer issuance as no-network when the saved binary HTML bytes are unavailable', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.binaryHtml = true;
        host.blobUnavailable = true;
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await vi.waitFor(() => expect(screen.findByTestId('session-public-link-retry')).not.toBeNull());
        expect(screen.findByTestId('session-public-link-options-create')).toBeNull();
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        expect(host.documentUpdates).toEqual([]);
    });

    it('can issue a signed-in link when the anonymous preview bytes are unavailable', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.binaryHtml = true;
        host.blobUnavailable = true;
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        const blobReads = () => host.artifactRequests.filter(request => request.method === 'GET'
            && request.path.endsWith(`/blobs/${binaryBlobId()}`)).length;
        try {
            // Both list owners settle on initial open. Only anonymous sharing needs the saved HTML resource.
            await vi.waitFor(() => {
                expect(host.publicRequests.filter(request => request.method === 'GET')).toHaveLength(1);
                expect(host.signedInRequests.filter(request => request.method === 'GET')).toHaveLength(1);
                expect(blobReads()).toBeGreaterThan(0);
            });
            await settle();
            expect(blobReads()).toBe(1);
            const toggle = screen.find(node => node.props.testID === 'document-share-signed-in-link'
                && typeof node.props.onValueChange === 'function');
            await act(async () => { await toggle.props.onValueChange(true); });
            await vi.waitFor(() => expect(host.signedInShare?.audience).toBe('signed_in'));
            expect(host.signedInRequests.filter(request => request.method === 'POST')).toHaveLength(1);
            expect(blobReads()).toBe(1);
            expect(host.publicShare).toBeNull();
            await screen.pressByTestIdAsync('document-share-public-link');
            expect(screen.findByTestId('session-public-link-retry')).not.toBeNull();
            expect(screen.findByTestId('session-public-link-options-create')).toBeNull();
        } finally { await screen.unmount(); }
    });

    it('the Share confirmation restricts the link without invoking the saved-copy update Action', async () => {
        host.settings.actionsSettingsV1 = { v: 1, actions: {
            'artifact.update': { approvalRequiredSurfaces: ['ui'] },
        } };
        await activateWidgetHome();
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        let acknowledge: (() => void) | undefined;
        host.documentUpdateGate = new Promise<void>(resolve => { acknowledge = resolve; });
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        try {
            await settle();
            await screen.pressByTestIdAsync('document-share-public-link');
            await act(async () => { screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
            await screen.pressByTestIdAsync('session-public-link-options-create');
            await vi.waitFor(() => expect(host.publicShare).not.toBeNull());
            expect(host.publicShare?.networkOff).toBe(true);
            expect(host.documentUpdates).toEqual([]);
            expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
            expect(host.approvalArtifacts.size).toBe(0);
            expect(confirmAction).not.toHaveBeenCalled();
        } finally { acknowledge?.(); await screen.unmount(); }
    });

    it('blocks network-on confirmation after saved binary networking becomes unavailable and cannot fake an off preparation', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.binaryHtml = true;
        const { DocumentPublicLinkSection } = await import('./DocumentPublicLinkSection');
        let link: ReturnType<typeof useDocumentPublicLinkController> | undefined;
        function PublicLink() {
            link = useDocumentPublicLinkController({ artifactId: 'visual', kind: 'html',
                scope: { serverId: host.serverId, accountId: 'owner' }, enabled: true, canManage: true });
            return <DocumentPublicLinkSection link={link} idPrefix="" kind="html" />;
        }
        const screen = await renderScreen(<PublicLink />);
        await vi.waitFor(() => expect(screen.findByTestId('session-public-link-options')).not.toBeNull());
        host.documentVersion += 1;
        host.document = { ...host.document,
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Changed saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.blobUnavailable = true;
        await act(async () => { await link!.reload(); });
        await vi.waitFor(() => expect(screen.findHostByTestId('session-public-link-options-create')?.props.accessibilityState).toMatchObject({ disabled: true }));
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        await act(async () => { screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await vi.waitFor(() => expect(screen.findByTestId('session-public-link-mutation-error')).not.toBeNull());
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        expect(host.documentUpdates).toEqual([]);
        expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
    });

    it('generic Artifact approval issues the restricted link once and preserves binary content after refusal', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { networkOrigins: ['https://api.example.test'] } }) };
        host.binaryHtml = true;
        host.publicCreateError = 'public_share_failed';
        const artifactId = await createGenericArtifactApproval();
        expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
        const decision = await startGenericArtifactDecision(artifactId);
        let acknowledge: (() => void) | undefined;
        host.documentUpdateGate = new Promise<void>(resolve => { acknowledge = resolve; });
        try {
            expect(decision.screen.getTextContent()).toContain('https://api.example.test');
            expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
            await act(async () => { decision.screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
            await decision.screen.pressByTestIdAsync('public-link-network-confirm');
            await expect(decision.decision).rejects.toMatchObject({ code: 'public_share_request_failed' });
            expect(host.publicRequests.find(request => request.method === 'POST')?.body).toMatchObject({ networkOff: true });
            expect(host.documentUpdates).toEqual([]);
            expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
            expect(host.publicShare).toBeNull();
            expect((await readStoredApproval(artifactId)).status).not.toBe('open');
            expect([...host.approvalArtifacts.values()]).toHaveLength(1);
            expect(host.approvalUpdateIds.every(id => id === artifactId)).toBe(true);
            expect(host.artifactRequests.filter(request => request.method === 'POST')
                .every(request => request.home === 'home' && request.accountId === 'owner')).toBe(true);
            host.publicCreateError = null;
            showNetworkConfirmation.mockClear();
            // A settled request keeps only its compact receipt (ddbce367980): another press sends the recorded
            // answer again (c5f37089ad2). It asks for no network review and creates nothing.
            const failed = await readStoredApproval(artifactId);
            expect(failed.actionArgs).toBeNull();
            const retry = await renderHook(() => useApprovalDecisionHandler({ id: artifactId, header: null }, failed, '', host.serverId));
            try {
                let handled: boolean | undefined;
                await act(async () => { handled = await retry.getCurrent()('approve'); });
                expect(handled).toBe(true);
                expect(showNetworkConfirmation).not.toHaveBeenCalled();
                expect(host.documentUpdates).toEqual([]);
                expect([...host.approvalArtifacts.values()]).toHaveLength(1);
                expect((await readStoredApproval(artifactId)).status).toBe(failed.status);
                // A failed original approval retains its outcome; another human press cannot reissue it.
                expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
                expect(host.networkAtPublicCreate).toEqual([{ networkOrigins: ['https://api.example.test'] }]);
            } finally { await retry.unmount(); }
        } finally { acknowledge?.(); await decision.screen.unmount(); await decision.hook.unmount(); }
    });

    it('generic Artifact approval refuses an unreviewed widening of the network consequence', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'),
                requestedCapabilities: { network: 'none' } }) };
        const artifactId = await createGenericArtifactApproval();
        const decision = await startGenericArtifactDecision(artifactId);
        try {
            host.document = { ...host.document, body: JSON.stringify({ ...JSON.parse(host.document.body), requestedCapabilities: { network: 'open' } }) };
            host.documentVersion += 1;
            await decision.screen.pressByTestIdAsync('public-link-network-confirm');
            await expect(decision.decision).rejects.toMatchObject({ code: 'approval_stale' });
            expect((await readStoredApproval(artifactId)).status).toBe('open');
            expect(host.publicRequests.some(request => request.method === 'POST')).toBe(false);
            expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
        } finally { await decision.screen.unmount(); await decision.hook.unmount(); }
    });

    it('a waived public-link Action does not acquire an unrelated document-update approval', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        host.settings.actionsSettingsV1 = { v: 1, actions: {
            'artifact.update': { approvalRequiredSurfaces: ['agent'] },
        }, approvalWaivedSurfaces: { 'artifact.public_link.create': ['agent'] } };
        await activateWidgetHome();
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const result = await createDefaultActionExecutor().execute('artifact.public_link.create', {
            artifactId: 'visual', networkOff: true,
        }, { surface: 'agent', serverId: host.serverId, expectedAccountId: 'owner', actionRequestId: 'waived-agent-share' });
        expect(host.approvalArtifacts.size).toBe(0);
        expect(result).toMatchObject({ ok: true, result: { publicShare: { networkOff: true } } });
        expect(host.documentUpdates).toEqual([]);
        expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
        expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
    });

    it('generic Artifact approval restricts the public link and publishes once without a document update', async () => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        const artifactId = await createGenericArtifactApproval(true);
        const decision = await startGenericArtifactDecision(artifactId);
        try {
            await act(async () => { decision.screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
            await decision.screen.pressByTestIdAsync('public-link-network-confirm');
            await expect(decision.decision).resolves.toBe(true);
            expect(host.approvalArtifacts.size).toBe(1);
            expect((await readStoredApproval(artifactId)).status).not.toBe('open');
            expect(host.documentUpdates).toEqual([]);
            expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(1);
            expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
            expect(host.publicShare?.networkOff).toBe(true);
            expect(host.publicShare).not.toBeNull();
            expect(host.approvalUpdateIds.every(id => id === artifactId)).toBe(true);
            expect(confirmAction).not.toHaveBeenCalled();
        } finally { await decision.screen.unmount(); await decision.hook.unmount(); }
    });

    it.each(['cancel', 'refused'] as const)('generic Artifact approval preserves the saved policy and original request when network preparation is %s', async (outcome) => {
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 },
            body: JSON.stringify({ ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'), requestedCapabilities: { network: 'open' } }) };
        const artifactId = await createGenericArtifactApproval();
        const decision = await startGenericArtifactDecision(artifactId);
        try {
            if (outcome === 'cancel') {
                const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
                const cancel = decision.screen.findAllByType(RoundButton).find(button => button.props.title === t('common.cancel'))!;
                await act(async () => { cancel.props.onPress(); });
                await expect(decision.decision).resolves.toBe(true);
                expect(host.documentUpdates).toEqual([]);
            } else {
                host.publicCreateError = 'public_share_failed';
                await act(async () => { decision.screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
                await decision.screen.pressByTestIdAsync('public-link-network-confirm');
                await expect(decision.decision).rejects.toBeInstanceOf(Error);
                expect(host.documentUpdates).toEqual([]);
            }
            if (outcome === 'cancel') {
                expect((await readStoredApproval(artifactId)).status).toBe('open');
                expect(host.approvalUpdateIds).toEqual([]);
            } else {
                expect((await readStoredApproval(artifactId)).status).not.toBe('open');
                expect(host.approvalUpdateIds.every(id => id === artifactId)).toBe(true);
            }
            expect(host.publicRequests.filter(request => request.method === 'POST')).toHaveLength(outcome === 'cancel' ? 0 : 1);
            expect(JSON.parse(host.document.body).requestedCapabilities).toEqual({ network: 'open' });
            expect(host.approvalArtifacts.size).toBe(1);
        } finally { await decision.screen.unmount(); await decision.hook.unmount(); }
    });

    it('offers reading the saved widget Artifact without implying permission to open the widget on a shared Board', async () => {
        const definition = WidgetDefinitionV1Schema.parse({ v: 1, id: 'visual', name: 'Metric',
            sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' },
            body: { kind: 'declarative', document: { version: 1, root: { kind: 'text', text: 'Metric' } } },
            inputs: { fields: [] }, inputSchema: { type: 'object' }, provenance: { source: { kind: 'authored' } } });
        const header = buildWidgetDefinitionArtifactHeaderV1(definition);
        host.document = { header, body: JSON.stringify(definition) };
        const screen = await renderScreen(<DocumentShareSheet artifactId={definition.id} kind={WIDGET_DEFINITION_ARTIFACT_KIND_V1} />);
        await settle();
        await screen.pressByTestIdAsync('document-share-level:team:studio');
        const view = screen.findByTestId('document-share-level:team:studio:view');
        expect(view).not.toBeNull();
        expect(screen.getTextContent()).toContain(t('shareSheet.levels.canView'));
        await screen.pressByTestIdAsync('document-share-help');
        expect(screen.getTextContent()).toContain('Only its owner can open this widget.');
        expect(host.requests.filter(request => request.method !== 'GET')).toEqual([]);
    });

    it.each([false, true])('restricts a saved typed visual public link (additive fields: %s) without changing its definition', async additive => {
        const definition = WidgetDefinitionV1Schema.parse({ v: 1, id: 'visual', name: 'Metric',
            sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' }, networkOverride: { network: 'open' },
            body: { kind: 'declarative', document: { version: 1, root: { kind: 'text', text: 'Metric' } } },
            inputs: { fields: [] }, inputSchema: { type: 'object' }, provenance: { source: { kind: 'authored' } } });
        host.document = { header: buildWidgetDefinitionArtifactHeaderV1(definition), body: JSON.stringify(additive
            ? { ...definition, futureDisplayField: 1, provenance: { ...definition.provenance, futureDisplayField: 1 },
                sizeDeclaration: { ...definition.sizeDeclaration, futureDisplayField: 1 } }
            : definition) };
        const originalBody = host.document.body;
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="widget-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await act(async () => { screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await vi.waitFor(() => expect(host.publicShare).not.toBeNull());
        await settle();
        expect(host.document.body).toBe(originalBody);
        expect(host.documentUpdates).toEqual([]);
        expect(host.publicShare?.networkOff).toBe(true);
    });

    it.each(['root', 'body'] as const)('refuses network-off preparation before washing a private saved definition selection at %s', async position => {
        const definition = WidgetDefinitionV1Schema.parse({ v: 1, id: 'visual', name: 'Private metric',
            sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' }, networkOverride: { network: 'open' },
            body: { kind: 'declarative', document: { version: 1, root: { kind: 'text', text: 'Metric' } } },
            inputs: { fields: [] }, inputSchema: { type: 'object' }, provenance: { source: { kind: 'authored' } } });
        const privateInput = { service: { pluginId: 'com.acme.cloud', localId: 'cloud' }, accountId: 'private-selection' };
        const stored = position === 'root' ? { ...definition, futureInput: privateInput }
            : { ...definition, body: { ...definition.body, futureInput: privateInput } };
        host.document = { header: buildWidgetDefinitionArtifactHeaderV1(definition), body: JSON.stringify(stored) };
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="widget-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await act(async () => { screen.findByTestId('session-public-link-network-off')!.props.onValueChange(true); });
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await vi.waitFor(() => expect(screen.findByTestId('session-public-link-mutation-error')).not.toBeNull());
        expect(host.documentUpdates).toEqual([]);
        expect(host.publicShare).toBeNull();
        expect(JSON.parse(host.document.body)).toEqual(stored);
    });

    it('preserves the saved HTML effective policy when the confirmed link keeps network access', async () => {
        const bundle = { ...artifactHtmlBundleFromBodyV1('<p>Saved visual</p>'),
            requestedCapabilities: { networkOrigins: ['https://api.example.com'] } };
        host.document = { header: { kind: 'html', title: 'Saved visual', mime: ARTIFACT_HTML_BUNDLE_MIME_V1 }, body: JSON.stringify(bundle) };
        const screen = await renderScreen(<DocumentShareSheet artifactId="visual" kind="html" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await settle();
        expect(screen.getTextContent()).toContain(t('session.collaboration.pane.linkNetworkCount', { count: 1, total: 1 }));
        await screen.pressByTestIdAsync('session-public-link-options-create');
        await settle();
        expect(JSON.parse(host.document.body)).toEqual(bundle);
        expect(host.documentUpdates).toEqual([]);
        expect(host.publicShare).not.toBeNull();
    });

    it.each(['ask-first', 'allowed'] as const)('honors explicit %s revoke policy through the current native confirmation owner', async policy => {
        host.settings.actionsSettingsV1 = policy === 'ask-first' ? { v: 1, actions: {
            'artifact.public_link.revoke': { approvalRequiredSurfaces: ['ui'] },
        } } : { v: 1, actions: {}, approvalWaivedSurfaces: { 'artifact.public_link.revoke': ['ui'] } };
        await activateWidgetHome();
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', networkOff: false });
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        confirmAction.mockClear();
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        await settle();
        expect(confirmAction).not.toHaveBeenCalled();
        expect(host.publicShare?.id ?? null).toBe(policy === 'ask-first' ? 'existing-share' : null);
        expect(host.publicRequests.some(request => request.method === 'DELETE')).toBe(policy === 'allowed');
        expect(host.approvalArtifacts.size).toBe(0);
        if (policy === 'ask-first') await answerNativeReview();
        await waitForHomeGovernance(() => expect(host.publicShare).toBeNull());
        expect(host.publicRequests.filter(request => request.method === 'DELETE')).toHaveLength(1);
    });

    it('retains a refused revoke in the shared card and clears it when the next revoke succeeds', async () => {
        seedWorkflowPublication({ id: 'existing-share', subject: { kind: 'artifact', id: 'wf-1' },
            expiresAt: null, maxUses: null, useCount: 0, isConsentRequired: false,
            createdAt: 1, updatedAt: 1, keyDerivation: 'fragment_v1', networkOff: false });
        host.publicDeleteError = 'public_share_forbidden';
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();
        await screen.pressByTestIdAsync('document-share-public-link');
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        await answerNativeReview();
        await settle();
        expect(diagnosticCodes(screen, 'session-public-link-mutation-error')).toEqual(['public_share_request_failed']);
        expect(screen.getTextContent()).not.toContain('public_share_forbidden');
        expect(host.publicShare?.id).toBe('existing-share');
        expect(modal.alert).not.toHaveBeenCalled();
        host.publicDeleteError = null;
        await screen.pressByTestIdAsync('session-public-link-turn-off');
        await answerNativeReview();
        await settle();
        expect(screen.findByTestId('session-public-link-mutation-error')).toBeNull();
        expect(host.publicShare).toBeNull();
    });

    it('tells a profile owner that secret values never travel', async () => {
        host.grants = [];
        host.document = PROFILE_DOCUMENT;
        const screen = await renderScreen(<DocumentShareSheet artifactId="profile-1" kind="launch-profile.v1" />);
        await settle();

        expect(host.requests[0]).toEqual({ method: 'GET' });
        await screen.pressByTestIdAsync('document-share-help');
        expect(screen.getTextContent()).toContain('Presets refer to Saved Secrets; their values never travel.');
    });

    it('keeps the sheet explaining itself when this device cannot reach document sharing', async () => {
        // An older Home without the grant routes.
        host.grantStatus = 404;
        const screen = await renderScreen(<DocumentShareSheet artifactId="wf-1" kind="workflow-definition.v1" />);
        await settle();

        expect(screen.findByTestId('document-share-grant-account:ana')).toBeNull();
        expect(screen.findByTestId('document-share-candidate-team:payments')).toBeNull();
        expect(screen.findByTestId('document-share-editor:list:document-share:option:issue')).not.toBeNull();
    });
});
