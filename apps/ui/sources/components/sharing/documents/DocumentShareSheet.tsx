import { SHARE_SHEET_HOST } from '@/components/sharing/shareSheetHost';
import * as React from 'react';
import { getArtifactKindPolicyV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { DESIGN_PREVIEW_ARTIFACT_KIND_V1, DESIGN_WORK_ARTIFACT_KIND_V1, type DesignPreviewPhotoDeliveryV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { isStoredContentPublicShareActiveV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import type { ArtifactRevisionV1 } from '@happier-dev/protocol/artifacts/artifactRevisionV1';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { t } from '@/text';
import { ShareRowAction, ShareSheet, type SelectionListSectionDescriptor } from '@happier-dev/plugin-ui/components';
import type { ShareSheetActions, ShareSheetModel, ShareSheetPresentation } from '../shareSheetTypes';
import { createDocumentShareAdapter, type DocumentShareKind } from './documentShareAdapter';
import { useDocumentShareController } from './useDocumentShareController';
import { useDocumentPublicLinkController } from './useDocumentPublicLinkController';
import { designRepoPreviewShareSource, designWorkPreviewShareSource, updateDesignPreviewLink, type DesignRepoShareIntent } from './designPreviewShareSubject';
import { DocumentPublicLinkSection } from './DocumentPublicLinkSection';
import { useDocumentSharedFolderSections } from './DocumentSharedFolderSection';
import { DocumentSignedInLinkDetails, useSignedInLinkOperation } from './DocumentSignedInLinkSection';
import { Switch } from '@/components/ui/forms/Switch';
import { useShareGrantRowPresentation } from '@/components/sharing/sharePresentationHost';
import { ReviewedDocumentShareSheet, type ReviewedDocumentShareSelection } from './ReviewedDocumentShareSheet';
import { useLinkedDocumentShareOffer } from './useLinkedDocumentShareOffer';
import { Modal } from '@/modal';
import { Text } from '@/components/ui/text/Text';
import { useStorePublishDestinations } from '@/components/store/publish/useStorePublishDestinations';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { useDesignCloudLinkDestination } from './useDesignCloudLinkDestination';
import { useConnectHappierCloud, useHappierCloudSuggestion } from '@/components/account/auth/useHappierCloudSuggestion';

export type DocumentShareSheetProps = Readonly<{
    artifactId: string;
    kind: DocumentShareKind;
    description?: string;
    /** A saved-copy handoff stays bound to the Account that acknowledged it. */
    scope?: ServerAccountScope;
    /** The document's in-app route for Copy link. */
    linkPath?: string;
    /** The host's existing copy hand-off (for example a workflow's JSON export). */
    onSendCopy?: () => void;
    name?: string;
    presentation?: ShareSheetPresentation;
    onRequestClose?: () => void;
    testID?: string;
    reviewedSelection?: ReviewedDocumentShareSelection;
    /** The revision being shared: a Design Work publishes its frozen guest preview at exactly this one. */
    revision?: ArtifactRevisionV1;
    /** The sharer's own Project the document is linked to: a new shared folder starts there. */
    projectKey?: string;
    /** The item is end-to-end encrypted (its stored data key says so): the summary says it is sealed to each person. */
    sealed?: boolean;
    /** The presenting card's head takes Copy link and the level meanings (see `ShareSheetProps.publishHeaderActions`). */
    publishHeaderActions?: (actions: React.ReactNode) => void;
}>;

const DEFAULT_TEST_ID = 'document-share-editor';
function ScopedDocumentShareSheet(props: DocumentShareSheetProps & Readonly<{ scope: ServerAccountScope }>): React.ReactElement {
    const controller = useDocumentShareController({ artifactId: props.artifactId, kind: props.kind, scope: props.scope,
        reviewLinked: true });
    const linkedDocuments = useLinkedDocumentShareOffer({ scope: props.scope, kind: props.kind, linked: controller.linked,
        grants: controller.model.grants });
    const publicLinkEnabled = useFeatureEnabled('sharing.public', { scopeKind: 'spawn', serverId: props.scope.serverId });
    const sharingPolicy = getArtifactKindPolicyV1(props.kind);
    const { destinations: publishDestinations, loading: publishDestinationsLoading } = useStorePublishDestinations(props.scope, sharingPolicy.storePublishAllowed);
    const freezeRequest = React.useRef<AbortController | null>(null);
    const suggestCloudPublish = useHappierCloudSuggestion(props.scope, 'happierCloud.publishToCommunity');
    // Without an Index the listing can still be saved as a catalog file, unless connecting Happier Cloud would give one.
    const canPublishToStore = sharingPolicy.storePublishAllowed && !publishDestinationsLoading
        && (publishDestinations.length > 0 || !suggestCloudPublish) && controller.model.owner !== null
        && !controller.loading && !controller.issue && !controller.model.stale;
    React.useEffect(() => () => freezeRequest.current?.abort(),
        [canPublishToStore, props.artifactId, props.kind, props.scope.accountId, props.scope.serverId]);
    const suggestCloudLinks = useHappierCloudSuggestion(props.scope, 'happierCloud.hostLinks');
    const connectCloud = useConnectHappierCloud(props.onRequestClose);
    const publishToStore = canPublishToStore ? {
            ...(publishDestinations.length > 0
                ? { label: t('capabilities.store.community.publish.entry'), description: t('shareSheet.documents.publishDescription') }
                : { label: t('capabilities.store.community.publish.destinationFile'),
                    description: t('capabilities.store.community.publish.destinationFileHint') }),
            onOpen: async () => {
                if (freezeRequest.current) return;
                const request = new AbortController();
                freezeRequest.current = request;
                const { signal } = request;
                const fallback = t('capabilities.store.community.publish.errors.invalid_payload');
                try {
                    const [{ freezeArtifactForStore, recordArtifactPublishedAs }, { showStorePublishSheet }] = await Promise.all([
                        import('@/components/store/publish/freezeArtifactForStore'),
                        import('@/components/store/publish/showStorePublishSheet'),
                    ]);
                    const frozen = await freezeArtifactForStore(props.scope, props.artifactId, signal);
                    if (signal.aborted) return;
                    if (!frozen) {
                        Modal.alert(t('common.error'), fallback);
                        return;
                    }
                    showStorePublishSheet({
                        scope: props.scope,
                        name: props.name ?? frozen.name,
                        publication: frozen.publication,
                        destinations: publishDestinations,
                        ...(frozen.publishedAs ? { publishedAs: frozen.publishedAs } : {}),
                        onPublished: frozen.publishedAs
                            ? undefined
                            : (receipt) => recordArtifactPublishedAs(props.scope, props.artifactId, {
                                indexUrl: receipt.indexUrl,
                                listingId: receipt.slug,
                            }),
                    });
                } catch (error) {
                    if (!signal.aborted) Modal.alert(t('common.error'),
                        resolveActionExecutionErrorMessage(parseActionExecuteFailure(error), fallback));
                } finally {
                    freezeRequest.current = null;
                }
            },
        // Nowhere to publish yet: the same row says what would make it work.
        } : suggestCloudPublish && sharingPolicy.storePublishAllowed && publishDestinations.length === 0 && controller.model.owner !== null ? {
            label: t('capabilities.store.community.publish.connectCloud'),
            onOpen: connectCloud,
        } : undefined;
    const workPreview = props.kind === DESIGN_WORK_ARTIFACT_KIND_V1;
    const anonymousKind = workPreview ? DESIGN_PREVIEW_ARTIFACT_KIND_V1 : props.kind;
    const publicLinkAllowed = publicLinkEnabled && getArtifactKindPolicyV1(anonymousKind).publicLinkAllowed;
    const signedInLinkAllowed = sharingPolicy.signedInLinkAllowed;
    const canManageLinks = controller.model.owner !== null && controller.model.editable
        && !controller.loading && !controller.issue && !controller.model.stale;
    const canManagePublicLink = publicLinkAllowed && canManageLinks;
    const signedInRow = signedInLinkAllowed && canManageLinks;
    const { artifactId, scope } = props;
    const workSource = React.useMemo(() => workPreview ? designWorkPreviewShareSource(scope, artifactId, props.revision) : undefined,
        [workPreview, scope.serverId, scope.accountId, artifactId, props.revision]);
    const workSubject = React.useMemo(() => workSource?.(), [workSource]);
    const linkDestination = useDesignCloudLinkDestination(scope, workPreview && canManagePublicLink);
    const cloud = linkDestination.cloud;
    const cloudSubject = React.useMemo(() => cloud ? workSource?.(cloud.destination) : undefined, [cloud, workSource]);
    const cloudSelected = linkDestination.selection === 'cloud';
    const homeLink = useDocumentPublicLinkController({ artifactId, scope, kind: anonymousKind, subject: workSubject,
        enabled: !cloudSelected && publicLinkAllowed && controller.canLoadPublicLink, canManage: canManagePublicLink });
    const cloudLink = useDocumentPublicLinkController({ artifactId, scope, subject: cloudSubject, cloud,
        enabled: cloudSelected && controller.canLoadPublicLink, canManage: cloud !== undefined });
    const publicLink = cloudSelected ? cloudLink : homeLink;
    const signedInLink = useDocumentPublicLinkController({ artifactId, scope, kind: props.kind, audience: 'signed_in',
        enabled: signedInLinkAllowed && controller.canLoadPublicLink, canManage: signedInRow });
    const signedInOperation = useSignedInLinkOperation(!signedInLink.loaded || signedInLink.loading || signedInLink.readOnly);
    const existingPreviewId = publicLink.publication?.subject.id;
    const existingPreviewShareId = publicLink.publication?.id;
    const updatePreview = anonymousKind === DESIGN_PREVIEW_ARTIFACT_KIND_V1 && canManagePublicLink && existingPreviewId && existingPreviewShareId
        ? (isCurrent: () => boolean, photoDelivery: DesignPreviewPhotoDeliveryV1) => updateDesignPreviewLink(scope, existingPreviewId, isCurrent, photoDelivery,
            cloudSelected && cloud ? { destination: cloud.destination, shareId: existingPreviewShareId } : undefined) : undefined;
    const folderSections = useDocumentSharedFolderSections({ scope: props.scope, artifactId: props.artifactId,
        editable: controller.model.editable, ...(props.projectKey ? { projectKey: props.projectKey } : {}) });
    const publicLinkActive = isStoredContentPublicShareActiveV1(publicLink.publication, Date.now());
    const publicLinkState = publicLink.error ? t('common.error')
        : !publicLink.loaded ? t('common.loading')
            : t(publicLinkActive ? 'common.on' : publicLink.publication ? 'approvals.status.expired' : 'common.off');
    // With the signed-in link on, its own row says who can open it; a count of the people above would deny it.
    const linkOpensIt = signedInRow && signedInLink.publication !== null;
    // That link's key is known only here and now. Later the row offers a new link, not an address only members can open.
    const joinLinkUnknown = linkOpensIt && !signedInLink.shareUrl;
    const baseAdapter = createDocumentShareAdapter({
        artifactId: props.artifactId,
        kind: props.kind,
        description: props.description,
        grants: controller.grants,
        grantRows: controller.model.grants,
        privateChoices: controller.privateChoices,
        ...(linkedDocuments.offer ? { linkedDocuments: linkedDocuments.offer } : {}),
        ...(props.linkPath && !joinLinkUnknown ? { linkPath: props.linkPath } : {}),
        ...(props.onSendCopy ? { sendCopy: props.onSendCopy } : {}),
        loading: controller.loading,
        ...(controller.issue ? { issue: controller.issue } : {}),
        ...(controller.notice ? { notice: controller.notice } : {}),
        readOnly: !controller.loading && !controller.issue && !controller.model.editable,
        retryContent: controller.retryContent,
    });
    // Who can open it: the owner and every direct grant with somebody who holds a key, people and Teams (a Team group counts with the Teams).
    const openGrants = controller.grants.filter(grant => !grant.readiness || grant.readiness.readyCount > 0);
    const teamGrants = openGrants.filter(grant => grant.principal.kind !== 'account').length;
    const audienceFact = t('shareSheet.documents.audience', {
        people: (controller.model.owner ? 1 : 0) + openGrants.length - teamGrants, teams: teamGrants });
    const settled = !controller.loading && !controller.issue;
    // The public link adds everyone who holds it, which no count of people covers. Until it is read, nothing is claimed.
    const publicLinkOn = canManagePublicLink && publicLinkActive;
    const publicLinkUnknown = canManagePublicLink && (!publicLink.loaded || Boolean(publicLink.error));
    const accessFact = publicLinkOn ? t(workPreview ? 'shareSheet.documents.guestPreview.emptyBody' : 'shareSheet.documents.anyoneWithPublicLink')
        : linkOpensIt || publicLinkUnknown ? null : audienceFact;
    const shownFolderSections = settled ? folderSections : NO_SECTIONS;
    const adapter = {
        ...baseAdapter,
        ...(publishToStore ? { publishToStore } : {}),
        ...(signedInRow && signedInLink.shareUrl ? { linkUrl: signedInLink.shareUrl } : {}),
        sections: (context: Parameters<NonNullable<typeof baseAdapter.sections>>[0]) => {
            const base = baseAdapter.sections?.(context) ?? {};
            const publication = signedInLink.publication !== null;
            const signedIn: SelectionListSectionDescriptor | null = !signedInRow || context.directoryKind ? null : { kind: 'static', id: 'signed-in-link',
                options: [{ id: 'signed-in-link', testID: `${context.idPrefix}document-share-signed-in-link-row`,
                    label: t('shareSheet.documents.signedInLink.title'), subtitleLines: 2,
                    // A link that could not be read says why, with its details, under the row.
                    subtitle: signedInLink.error ? undefined
                        : signedInLink.pendingApproval ? t('approvals.title')
                        : t(publication ? 'shareSheet.documents.signedInLink.on' : publicLinkOn ? 'common.off' : 'shareSheet.documents.signedInLink.off'),
                    loading: signedInOperation.pending, rightAccessoryOutsidePressable: true,
                    rightAccessory: () => signedInLink.error
                        ? <ShareRowAction useHost={useShareGrantRowPresentation} label={t('common.retry')} endsRow
                            testID={`${context.idPrefix}document-share-signed-in-link-retry`} onPress={signedInLink.reload} />
                        : signedInLink.pendingApproval
                            ? <ShareRowAction useHost={useShareGrantRowPresentation} label={t('common.open')} endsRow
                                testID={`${context.idPrefix}document-share-signed-in-link-approval`} onPress={signedInLink.openPendingApproval} />
                            : <Switch testID={`${context.idPrefix}document-share-signed-in-link`} value={publication}
                                accessibilityLabel={t('shareSheet.documents.signedInLink.title')}
                                disabled={!signedInLink.loaded || signedInLink.loading || signedInLink.readOnly || signedInOperation.pending}
                                onValueChange={enabled => { void signedInOperation.perform(async () => {
                                    if (enabled) await signedInLink.create(); else await signedInLink.remove();
                                }); }} />,
                    ...(publication || signedInOperation.failure || signedInLink.error ? { expandedContentVisibility: 'always' as const, expandedContentInset: 'text' as const,
                    expandedContent: () => <DocumentSignedInLinkDetails value={publication} shareUrl={signedInLink.shareUrl} issue={signedInLink.issue}
                        scope={props.scope} idPrefix={context.idPrefix} operation={signedInOperation}
                        note={t('botTemplates.signedInLinkKeepsAccess')}
                        presentFailure={signedInLink.presentFailure} disabled={!signedInLink.loaded || signedInLink.loading || signedInLink.readOnly}
                        onReplace={async () => { await signedInLink.create(); }} /> } : {}) }] };
            return { ...base,
                ...(signedIn ? { afterAccess: [...base.afterAccess ?? [], signedIn] } : {}),
                ...(shownFolderSections.length && !context.directoryKind
                    ? { trailing: [...base.trailing ?? [], ...shownFolderSections] } : {}) };
        },
        // A sheet with people to manage opens on the People composition (and a guest link's tab); grants apply as made.
        ...(canManagePublicLink || signedInRow ? {
            composition: 'people' as const,
            summary: [
                { icon: props.description ? 'info' as const : 'live' as const, text: props.description ?? t('shareSheet.documents.summary.live') },
                ...(props.sealed ? [{ icon: 'lock' as const, text: t('shareSheet.documents.summary.sealed') }] : []),
                ...(settled && accessFact ? [{ icon: 'users' as const, text: accessFact }] : []),
            ],
        } : {}),
        ...(canManagePublicLink ? { publicLink: {
            placement: 'tab' as const,
            ...(publicLink.loaded && !publicLink.error && publicLink.publication ? { tabDetail: publicLinkState } : {}),
            stateLabel: publicLinkState,
            renderContent: (context: Parameters<NonNullable<typeof baseAdapter.sections>>[0]) => <DocumentPublicLinkSection
                    key={`${publicLink.scopeKey}:${publicLink.publication?.id ?? 'off'}:${publicLink.publication?.updatedAt ?? ''}`}
                    link={publicLink} idPrefix={context.idPrefix} kind={anonymousKind} updatePreview={updatePreview}
                    destination={cloud ? linkDestination : undefined}
                    onConnectCloud={workPreview && suggestCloudLinks && !cloud ? connectCloud : undefined} workVersion={workPreview ? props.revision?.bodyVersion : undefined} />,
        } } : {}),
    };
    return <>
        {linkedDocuments.run}
        <ShareSheet host={SHARE_SHEET_HOST} model={controller.model} actions={controller.actions} adapter={adapter}
            presentation={props.presentation ?? 'full'} onRequestClose={props.onRequestClose} testID={props.testID ?? DEFAULT_TEST_ID}
            {...(props.publishHeaderActions ? { publishHeaderActions: props.publishHeaderActions } : {})} />
    </>;
}

const NO_SECTIONS: readonly SelectionListSectionDescriptor[] = Object.freeze([]);
const noop = () => {};
const UNSCOPED_ACTIONS: ShareSheetActions = {
    setQuery: noop, retryDirectory: noop, loadMore: noop, addPrincipal: noop, retryMutation: noop,
    setAccessLevel: noop, requestRemove: noop, confirmRemove: noop, cancelRemove: noop, explain: noop,
};
const UNSCOPED_MODEL: ShareSheetModel = {
    revision: 0, editable: false, stale: false, owner: null, grants: [], directory: { query: '', sections: [] },
};

type RepoDocumentShareSheetProps = Readonly<{ scope: ServerAccountScope; repo: DesignRepoShareIntent; onRequestClose?: () => void }>;

function RepoDocumentLink({ scope, repo, onRequestClose }: RepoDocumentShareSheetProps): React.ReactElement {
    const enabled = useFeatureEnabled('sharing.public', { scopeKind: 'spawn', serverId: scope.serverId });
    const source = React.useMemo(() => designRepoPreviewShareSource(scope, repo), [scope, repo]);
    const subject = React.useMemo(() => source(), [source]);
    const kind = DESIGN_PREVIEW_ARTIFACT_KIND_V1;
    const linkDestination = useDesignCloudLinkDestination(scope, enabled);
    const suggestCloudLinks = useHappierCloudSuggestion(scope, 'happierCloud.hostLinks');
    const connectCloud = useConnectHappierCloud(onRequestClose);
    const cloud = linkDestination.cloud;
    const cloudSubject = React.useMemo(() => source(cloud?.destination), [source, cloud]);
    const cloudSelected = linkDestination.selection === 'cloud';
    const homeLink = useDocumentPublicLinkController({ scope, kind, subject, enabled: enabled && !cloudSelected, canManage: enabled });
    const cloudLink = useDocumentPublicLinkController({ scope, subject: cloudSubject, cloud,
        enabled: cloudSelected, canManage: cloud !== undefined });
    const link = cloudSelected ? cloudLink : homeLink;
    const previewId = link.publication?.subject.id;
    const existingPreviewShareId = link.publication?.id;
    const updatePreview = previewId && existingPreviewShareId
        ? (isCurrent: () => boolean, photoDelivery: DesignPreviewPhotoDeliveryV1) => updateDesignPreviewLink(scope, previewId, isCurrent, photoDelivery,
            cloudSelected && cloud ? { destination: cloud.destination, shareId: existingPreviewShareId } : undefined) : undefined;
    if (!enabled) return <Text>{t('shareSheet.documents.errors.unavailable')}</Text>;
    return <DocumentPublicLinkSection key={`${link.scopeKey}:${link.publication?.id ?? 'off'}:${link.publication?.updatedAt ?? ''}`}
        link={link} kind={kind} idPrefix="" updatePreview={updatePreview}
        destination={cloud ? linkDestination : undefined} onConnectCloud={suggestCloudLinks && !cloud ? connectCloud : undefined} />;
}

function ArtifactDocumentShareSheet(props: DocumentShareSheetProps): React.ReactElement {
    const activeScope = useActiveServerAccountScope();
    const scope = props.scope ?? activeScope;
    if (scope && props.reviewedSelection) return <ReviewedDocumentShareSheet key={`${scope.serverId}:${scope.accountId}:${props.artifactId}`}
        {...props} scope={scope} reviewedSelection={props.reviewedSelection} />;
    if (scope) return <ScopedDocumentShareSheet key={`${scope.serverId}:${scope.accountId}:${props.artifactId}`} {...props} scope={scope} />;
    const adapter = createDocumentShareAdapter({
        artifactId: props.artifactId,
        kind: props.kind, description: props.description, grants: [], loading: false, readOnly: false, retryContent: noop,
        issue: { code: 'not_authenticated', message: t('shareSheet.documents.errors.unavailable'), retryable: false },
    });
    return <ShareSheet host={SHARE_SHEET_HOST} model={UNSCOPED_MODEL} actions={UNSCOPED_ACTIONS} adapter={adapter}
        presentation={props.presentation ?? 'full'} onRequestClose={props.onRequestClose} testID={props.testID ?? DEFAULT_TEST_ID} />;
}


/** Mount the exact Work or Artifact share surface. A checkout Work grants access through its repository. */
export function DocumentShareSheet(props: DocumentShareSheetProps | RepoDocumentShareSheetProps): React.ReactElement {
    return 'repo' in props ? <RepoDocumentLink {...props} /> : <ArtifactDocumentShareSheet {...props} />;
}
