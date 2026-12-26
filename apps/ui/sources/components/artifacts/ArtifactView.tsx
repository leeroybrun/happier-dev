import * as React from 'react';
import { PANE_TEXT_INSET_PX } from '@/components/ui/layout/headerBand';
import { resolvePressTriggerAnchor } from '@/components/ui/popover/resolvePointerMenuAnchor';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { usePublishCurrentUiContext } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import type { CurrentUiContextMountedEnrichment } from '@/components/appShell/currentUiContext/currentUiContextModel';
import { Redirect, useRouter, type Href } from '@/components/appShell/workspace/destinationRoute';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Icon } from '@/components/ui/icons/Icon';
import { PageHeader, type PageHeaderMetaFact } from '@/components/ui/layout/PageHeader';
import { PageHeaderCountAction, PageHeaderMenu, type PageHeaderMenuAction } from '@/components/ui/layout/PageHeaderEntityParts';
import { NavigationChromeTitle } from '@/components/ui/layout/navigationTitleChrome';
import { ItemList } from '@/components/ui/lists/ItemList';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { BareSectionContent } from '@/components/ui/lists/BareSectionContent';
import { formatRelativeTimeShort } from '@/utils/time/formatShortRelativeTime';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { PaneLoadingFallback } from '@/components/ui/panels/PaneLoadingFallback';
import { Text } from '@/components/ui/text/Text';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { t } from '@/text';
import { selectActiveServerAccountScopeForServer } from '@/sync/domains/scope/activeServerAccountScope';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { artifactEditRoute } from './artifactViewRoute';
import { ArtifactBodyReadFailure } from './ArtifactBodyReadFailure';
import { ArtifactNotFound } from './ArtifactNotFound';

import {
    classifyArtifactBrowserKind,
    classifyArtifactViewKind,
    isArtifactTextDocument,
    readArtifactCodeLanguage,
    readArtifactProvenance,
    isArtifactReaderRoute,
    opensInArtifactView,
    resolveArtifactOpenRoute,
} from './artifactBrowserModel';
import { artifactKindFact } from './artifactKindPresentation';
import { presentLockedArtifact } from './presentLockedArtifact';
import { ArtifactProvenanceLabel, readArtifactProvenanceFallback } from './ArtifactProvenance';
import { useArtifactOperations } from './useArtifactOperations';
import { useArtifactNetworkEditor } from './useArtifactNetworkEditor';
import { isArtifactKindRefused, readArtifactKindRefusalHeader, readArtifactSignInTeamId, useArtifactBody } from './useArtifactBody';
import { ArtifactBodyActionsProvider, useArtifactBodyActionsHost, type ArtifactBodyActions } from './artifactBodyActions';
import { ArtifactBody } from './ArtifactBody';
import { TeamSignInRequiredCard } from '@/components/teams/entry/TeamSignInRequiredCard';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { useDocCollaboration, type DocCollaboration } from './useDocCollaboration';
import { isReviewArtifact, ReviewDetailHost } from '@/components/reviews/detail/ReviewDetailHost';
import { ReviewDetailState } from '@/components/reviews/detail/ReviewDetailView';
import type { PluginReviewPageSelection } from '@/components/plugins/pages/pluginPageRoute';
import { ArtifactPassageThreadCardPlaceholder } from './ArtifactPassageThreadCard';
import { clearDocReturn, peekDocReturn, trackDocScroll } from './docThreadReturn';
import { HomeReachabilityGate, useActiveHomeUnavailable } from '@/components/navigation/connectionStatus/HomeReachabilityGate';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { MODAL_AWARE_FLOATING_POPOVER_PORTAL_OPTIONS, Popover } from '@/components/ui/popover';
import type { ScrollView, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * One artifact, read: in the browser's details pane (`pane`: the pane band carries the title) or as
 * its own page (`page`: the entity header). Edit, History, Share and ⋯ Delete act on it; Share is the
 * one document share sheet for every ordinary kind.
 */
export function ArtifactView(props: Readonly<{
    artifactId: string;
    /** The store's artifact for `artifactId` (`null` when it is not, or no longer, there). */
    artifact: DecryptedArtifact | null;
    presentation: 'pane' | 'page';
    onDeleted?: () => void;
    lifetime?: ServerAccountScopeLifetime;
    /** Opened at this passage thread (`artifactViewRoute(…, { thread })`): its passage is marked and its card brought beside it. */
    focusThreadId?: string;
    pluginPageSelection?: PluginReviewPageSelection | null;
}>): React.ReactElement {
    const directReview = Boolean(props.artifact?.isDecrypted && isReviewArtifact(props.artifact));
    // Once an unknown Artifact enters through ArtifactKindView, keep it mounted for this id so
    // publishing its opened row to the store does not unmount it and drop openedReviewContent.
    const entryRef = React.useRef<Readonly<{ artifactId: string; kindView: boolean }>>({
        artifactId: props.artifactId,
        kindView: !directReview,
    });
    if (entryRef.current.artifactId !== props.artifactId) {
        entryRef.current = { artifactId: props.artifactId, kindView: !directReview };
    }
    // Retained browser selections can bypass the click-time destination check.
    // Delegate before mounting any Document reader, including for a cached body.
    if (props.artifact && !opensInArtifactView(props.artifact)) {
        return <Redirect href={resolveArtifactOpenRoute(props.artifact) as Href} />;
    }
    if (!entryRef.current.kindView && directReview && props.artifact) {
        return <ReviewDetailHost artifact={props.artifact} focusThreadId={props.focusThreadId}
            pluginPageSelection={props.pluginPageSelection} onDeleted={props.onDeleted} />;
    }
    return <ArtifactKindView {...props} />;
}

/**
 * Open unknown kinds through the Artifact reader; known Reviews enter their own owner above.
 * Every other kind reads as a Document.
 */
function ArtifactKindView(props: React.ComponentProps<typeof ArtifactView>): React.ReactElement {
    const body = useArtifactBody(props.artifactId, props.artifact, { readPolicy: 'addressed', lifetime: props.lifetime });
    const artifact = body.result?.artifact ?? props.artifact;
    const signInTeamId = readArtifactSignInTeamId(body);
    const activeScope = useActiveServerAccountScope();
    const activeServerId = activeScope?.serverId ?? null;
    // An opened Review stays on screen while its next revision is read: closing it would cancel what the person just
    // started there, such as a new round, and drop the tab they are on.
    const readerScope = props.lifetime?.scope ?? activeScope;
    const reviewKey = JSON.stringify([readerScope?.serverId, readerScope?.accountId, props.artifactId]);
    const openedReviewRef = React.useRef<Readonly<{ key: string; artifact: DecryptedArtifact;
        content: NonNullable<typeof body.result>['openedReviewContent'] }> | null>(null);
    if (body.state === 'ready' && artifact?.isDecrypted && isReviewArtifact(artifact)) {
        openedReviewRef.current = { key: reviewKey, artifact, content: body.result?.openedReviewContent };
    } else if (body.state !== 'loading' || openedReviewRef.current?.key !== reviewKey) {
        openedReviewRef.current = null;
    }
    const openedReview = openedReviewRef.current;
    if (signInTeamId) {
        const card = <TeamSignInRequiredCard testID="artifact:teamSignInRequired" teamId={signInTeamId}
            serverId={props.lifetime?.scope.serverId ?? activeServerId} />;
        return props.presentation === 'page'
            ? <><NavigationChromeTitle title={t('artifacts.kind')} pageTitle={t('teams.entry.ssoRequiredTitle')} />{card}</> : card;
    }
    if (props.lifetime) {
        const serverId = props.lifetime.scope.serverId;
        // A kind this reader refuses (an approval) still opens on its own page there.
        const refusedHeader = readArtifactKindRefusalHeader(body);
        const opened = refusedHeader ? { id: props.artifactId, header: refusedHeader } : artifact?.isDecrypted ? artifact : null;
        const href = opened && resolveArtifactOpenRoute(opened, serverId);
        if (href && !isArtifactReaderRoute(href, props.artifactId, serverId)) return <Redirect href={href as Href} />;
    }
    if (openedReview) {
        return <ReviewDetailHost artifact={openedReview.artifact} openedContent={openedReview.content} bodyState="ready" onRetry={body.retry}
            addressedScope={props.lifetime?.scope} focusThreadId={props.focusThreadId} pluginPageSelection={props.pluginPageSelection} onDeleted={props.onDeleted} />;
    }
    if (artifact && artifact.isDecrypted !== false && isReviewArtifact(artifact)) {
        // The Artifact read owns opening failures; a kind reader starts only after that read settles.
        return <>
            <NavigationChromeTitle title={artifact.title || t('detailsSurface.review.title')} />
            {body.state === 'loading' ? <ReviewDetailState kind="loading" />
                : body.state === 'missing' ? <ReviewDetailState kind="missing" reason={t('reviewWalkthrough.detail.unreadable')} />
                : <ArtifactBodyReadFailure
                failure={body.failure} onRetry={body.retry} testID="review-detail:failed"
                title={t('reviewWalkthrough.detail.failedTitle')} replacesContent />}
        </>;
    }
    return <ArtifactDocumentView {...props} body={body} />;
}

function ArtifactDocumentView(props: React.ComponentProps<typeof ArtifactView> & Readonly<{
    body: ReturnType<typeof useArtifactBody>;
}>): React.ReactElement {
    const { body } = props;
    const artifact = isArtifactKindRefused(body) ? null : body.result?.artifact ?? props.artifact;
    const [bodyActions, publishBodyActions] = useArtifactBodyActionsHost();
    // Deleting the row retires its toolbar, not this destination's pending operation.
    const addressedScope = props.lifetime?.scope;
    const operations = useArtifactOperations(artifact, props.onDeleted, addressedScope);
    // Membership is an independent authenticated read: the known Artifact identity starts it
    // beside the body read, while prose-dependent thread placement waits for opened content.
    const collaboration = useDocCollaboration(artifact, operations.canEdit, addressedScope, body.state === 'loading');
    const activeScope = useActiveServerAccountScope();
    const scope = addressedScope ?? activeScope;
    // The full page is the foreground reader. The collection owns context while its preview sits beside the list.
    const opened = props.presentation === 'page' && body.state === 'ready' && artifact?.isDecrypted ? artifact : null;
    const artifactId = opened?.id;
    const title = opened?.title;
    const sourceServerId = opened?.sourceServerId;
    const mountedContext = React.useMemo<CurrentUiContextMountedEnrichment | null>(() => {
        if (!artifactId) return null;
        const recordScope = addressedScope ?? (sourceServerId ? selectActiveServerAccountScopeForServer(activeScope, sourceServerId) : activeScope);
        if (!recordScope) return null;
        return {
            recordRef: { kind: 'artifact', id: artifactId },
            recordScope,
            entity: { kind: 'artifact', label: title || t('artifacts.untitled') },
        };
    }, [activeScope, addressedScope, artifactId, sourceServerId, title]);
    usePublishCurrentUiContext(mountedContext);
    const menuKey = collaboration && scope ? JSON.stringify([scope.serverId, scope.accountId, props.artifactId]) : null;
    const [threadMenu, setThreadMenu] = React.useState<Readonly<{ key: string | null; open: boolean }>>({ key: null, open: false });
    const onThreadMenuOpenChange = React.useCallback((open: boolean) => setThreadMenu({ key: menuKey, open }), [menuKey]);
    const openThreadList = React.useCallback(() => onThreadMenuOpenChange(true), [onThreadMenuOpenChange]);
    const threadMenuOpen = menuKey !== null && threadMenu.key === menuKey && threadMenu.open;
    // Preserve the former conditional menu's unmount lifetime after lifting its
    // single open state to the Doc owner; a later Doc must not inherit it.
    React.useEffect(() => {
        setThreadMenu(current => current.key === menuKey ? current : { key: menuKey, open: false });
    }, [menuKey]);
    // Opened at a passage (a Discussion's quote): the Doc's own thread focus marks it once its thread is placed.
    const focusThreadId = props.focusThreadId;
    const onFocusThread = collaboration?.margin.onFocus;
    const focusPlaced = Boolean(focusThreadId && collaboration?.margin.passages.some(passage => passage.id === focusThreadId));
    const focusedOnOpen = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (!focusThreadId || !focusPlaced || !onFocusThread || focusedOnOpen.current === focusThreadId) return;
        focusedOnOpen.current = focusThreadId;
        onFocusThread(focusThreadId);
    }, [focusPlaced, focusThreadId, onFocusThread]);
    // Without thread cards the comments column says where its threads are: coming, none yet, or unavailable.
    const columnStatus = collaboration && collaboration.margin.passages.length === 0 ? collaboration.commentCountStatus : null;
    const hasLockedGuestComments = collaboration?.hasLockedGuestComments ?? false;
    const margin = React.useMemo(() => collaboration ? {
        ...collaboration.margin,
        onOpenThreadList: openThreadList,
        idle: columnStatus === null ? null : <DocCommentsColumnState status={columnStatus} locked={hasLockedGuestComments} />,
    } : undefined, [collaboration?.margin, columnStatus, hasLockedGuestComments, openThreadList]);
    const styles = stylesheet;
    // Back from a passage's thread lands where the reader was (lab K1-Ap/Rp).
    const scroller = React.useRef<ScrollView>(null);
    const [restoreTo] = React.useState(() => peekDocReturn(props.artifactId));
    const restored = React.useRef(restoreTo === null);
    React.useEffect(() => clearDocReturn(props.artifactId), [props.artifactId]);
    const onScroll = React.useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
        trackDocScroll(props.artifactId, event.nativeEvent.contentOffset.y);
    }, [props.artifactId]);
    const onContentSizeChange = React.useCallback((_width: number, height: number) => {
        if (restored.current || restoreTo === null || height < restoreTo) return;
        restored.current = true;
        scroller.current?.scrollTo({ y: restoreTo, animated: false });
    }, [restoreTo]);
    // A Doc's page always takes the wide column: the body keeps its reading measure on the left and its
    // comments column stands beside it from the first frame, so nothing moves when threads arrive (lab K1-A/R).
    const docColumn = collaboration !== null;

    const failure = body.state === 'failed' ? <ArtifactBodyReadFailure failure={body.failure} onRetry={body.retry} /> : null;
    // A state standing in for the page names the phone header itself (its route title is only the parent's "Artifacts"):
    // leave the header title empty while the Artifact is unknown, then name the Artifact once it settles, so the header never
    // repeats the state the body says (G3b). A pane leaves its host's title.
    // A settled state also names its desktop tab, which has no row or census to name a cold link (the tab's
    // missing-Artifact title, "Artifact not found", or its kind).
    const titled = (title: string | null, node: React.ReactElement, pageTitle?: string) => props.presentation === 'page'
        ? <><NavigationChromeTitle title={title} pageTitle={pageTitle} />{node}</> : node;
    if (artifact === null || body.state === 'missing') {
        if (body.state === 'loading') return titled(null, <PaneLoadingFallback testID="artifact:bodyLoading" />);
        if (failure) return titled(t('artifacts.kind'), failure, t('artifacts.kind'));
        return titled(t('artifacts.kind'),
            <ArtifactNotFound testID="artifact:notFound" ownPage={props.presentation === 'page'} />,
            t('artifacts.notFound'),
        );
    }
    if (artifact.isDecrypted === false) {
        const locked = presentLockedArtifact(artifact);
        return titled(t('artifacts.kind'),
            <SurfaceStateCard
                testID="artifact:locked"
                kind="warning"
                title={locked.title}
                reason={locked.body ?? null}
                {...(operations.canManage ? { secondaryAction: { label: t('artifacts.delete'), testID: 'artifact:locked:delete',
                    busy: operations.deleting, onPress: () => operations.remove() } } : {})}
            />,
        );
    }

    const content = failure ?? (body.state === 'loading' ? (
        <PaneLoadingFallback testID="artifact:bodyLoading" />
    ) : (
        <ArtifactBodyActionsProvider value={publishBodyActions}>
            <ArtifactBody artifact={body.result?.artifact ?? artifact} prepared={body.result} onRetry={body.retry} margin={margin} lifetime={props.lifetime} />
        </ArtifactBodyActionsProvider>
    ));

    const unreachable = <DocHomeUnreachable serverId={addressedScope?.serverId} />;
    if (props.presentation === 'pane') {
        return (
            <ItemList testID="artifact:pane">
                <View style={styles.paneColumn}>
                    <ArtifactFacts artifact={artifact} collaboration={collaboration} />
                    <ArtifactActions artifact={artifact} presentation="pane" operations={operations} collaboration={collaboration}
                        threadMenuOpen={threadMenuOpen} onThreadMenuOpenChange={onThreadMenuOpenChange}
                        addressedScope={addressedScope} bodyActions={bodyActions} />
                    <View style={styles.paneRule} />
                    {unreachable}
                    {content}
                </View>
            </ItemList>
        );
    }
    return (
        <ItemList testID="artifact:page" ref={scroller} pageColumn={docColumn ? 'wide' : 'reading'}
            onScroll={onScroll} scrollEventThrottle={64} onContentSizeChange={onContentSizeChange}>
            <ArtifactPageHeader artifact={artifact} collaboration={collaboration} openThreadList={openThreadList} />
            <ItemGroup surface="none">
                {/* The title keeps the whole column; the artifact's operations sit under its facts, as in the pane. */}
                <ArtifactActions artifact={artifact} presentation="page" operations={operations} collaboration={collaboration}
                    threadMenuOpen={threadMenuOpen} onThreadMenuOpenChange={onThreadMenuOpenChange}
                        addressedScope={addressedScope} bodyActions={bodyActions} />
                <View style={styles.paneRule} />
                {unreachable}
                <BareSectionContent>{content}</BareSectionContent>
            </ItemGroup>
        </ItemList>
    );
}

function readFacts(artifact: DecryptedArtifact, collaboration: DocCollaboration | null,
    openThreadList?: () => void): readonly PageHeaderMetaFact[] {
    const kind = artifactKindFact(classifyArtifactViewKind(artifact), readArtifactCodeLanguage(artifact));
    const audience = collaboration?.audience ?? null;
    // A Doc with collaboration leads with the version being read and ends with who it reaches (K1-R);
    // a fact that is not known yet is left out rather than guessed.
    const lead: PageHeaderMetaFact = collaboration && collaboration.version !== null
        ? { key: 'version', text: t('artifacts.browser.facts.version', { n: collaboration.version }), icon: kind.icon }
        : { key: 'kind', text: kind.label, icon: kind.icon };
    // Open suggestions on the version being read, beside it (lab K1-A "Revision 14 · 1 suggestion"). Pressing it
    // shows the suggestion with Accept and Decline: beside its passage, or on a phone, its thread.
    const suggestions = collaboration?.suggestionCount ?? 0;
    const suggestionsText = t('artifacts.browser.facts.suggestions', { count: suggestions });
    return [
        lead,
        ...(suggestions > 0 && collaboration ? [{ key: 'suggestions', text: suggestionsText, testID: 'artifact:facts.suggestions',
            accessibilityLabel: suggestionsText,
            ...(openThreadList ? { onPress: () => collaboration.openSuggestions(openThreadList) } : {}) }] : []),
        // Who accepted the edit that made this version is said once, on its thread's receipt (with Undo) and in History.
        { key: 'edited', text: t('artifacts.browser.facts.edited', { age: formatRelativeTimeShort(artifact.updatedAt, Date.now()) }) },
        ...(audience === null ? [] : [audience.shared
            ? { key: 'audience', icon: 'users' as const, text: audience.team
                ? t('artifacts.browser.facts.sharedWithTeam', { team: audience.team })
                : t('artifacts.browser.facts.shared') }
            : { key: 'audience', icon: 'lock' as const, text: t('artifacts.browser.facts.onlyYou') }]),
    ];
}

/** Where it came from: a real source, or who shared it; nothing when it is simply the viewer's own. */
function showsProvenanceChip(artifact: DecryptedArtifact, collaboration: DocCollaboration | null): boolean {
    // A Doc's audience line already says whose it is and who has it; the fallback chip would repeat it.
    return readArtifactProvenance(artifact) !== null || (collaboration === null && readArtifactProvenanceFallback(artifact) !== null);
}

function ArtifactProvenanceChip(props: Readonly<{ artifact: DecryptedArtifact; collaboration: DocCollaboration | null }>) {
    if (!showsProvenanceChip(props.artifact, props.collaboration)) return null;
    return (
        <ArtifactProvenanceLabel
            provenance={readArtifactProvenance(props.artifact)}
            fallback={readArtifactProvenanceFallback(props.artifact) ?? ''}
            presentation="chip"
            testID="artifact:provenance"
        />
    );
}

/** The pane's identity line: where it came from, then its kind and age (the pane band holds the title). */
function ArtifactFacts(props: Readonly<{ artifact: DecryptedArtifact; collaboration: DocCollaboration | null }>) {
    const styles = stylesheet;
    const facts = readFacts(props.artifact, props.collaboration);
    return (
        <View style={styles.facts}>
            <ArtifactProvenanceChip artifact={props.artifact} collaboration={props.collaboration} />
            <Text style={styles.factLine}>{facts.map((fact) => fact.text).join(' · ')}</Text>
        </View>
    );
}

function ArtifactPageHeader(props: Readonly<{ artifact: DecryptedArtifact; collaboration: DocCollaboration | null; openThreadList: () => void }>) {
    return (
        <PageHeader
            testID="artifact:header"
            title={props.artifact.title || t('artifacts.untitled')}
            alwaysShowTitle
            meta={readFacts(props.artifact, props.collaboration, props.openThreadList)}
            details={!showsProvenanceChip(props.artifact, props.collaboration) ? undefined : (
                <View style={stylesheet.headerDetails}>
                    <ArtifactProvenanceChip artifact={props.artifact} collaboration={props.collaboration} />
                </View>
            )}
        />
    );
}

/** Edit and History quiet, Share bordered, rare operations (Delete) behind ⋯ — in the pane and on the page. */
function ArtifactActions(props: Readonly<{ artifact: DecryptedArtifact; presentation: 'pane' | 'page'; operations: ReturnType<typeof useArtifactOperations>; collaboration: DocCollaboration | null;
    threadMenuOpen: boolean; onThreadMenuOpenChange: (open: boolean) => void;
    /** A file body's View full screen and Download, quiet beside History. */
    bodyActions: ArtifactBodyActions | null; addressedScope?: ServerAccountScope }>) {
    const { theme } = useUnistyles();
    const router = useRouter();
    const styles = stylesheet;
    const { artifact } = props;
    const { canEdit, canManage, canShare, deleting, remove, history, share } = props.operations;
    const anchorRef = React.useRef<View>(null);
    const network = useArtifactNetworkEditor(artifact, canEdit, anchorRef, props.addressedScope);
    const menu: PageHeaderMenuAction[] = [
        // What a saved HTML page may reach is changed here, as on its Board card (UD1028-03).
        ...(network.available ? [{ id: 'network', title: t('sessionBoard.item.actions.network'), loading: network.opening,
            testID: 'artifact:networkAction', onSelect: network.open }] : []),
        ...(canManage ? [{ id: 'delete', title: t('artifacts.delete'), destructive: true, loading: deleting, testID: 'artifact:delete',
            onSelect: async () => { await remove(); } }] : []),
    ];
    return (
        <View ref={anchorRef} collapsable={false} style={[styles.actions, props.presentation === 'pane' ? styles.paneActions : null]} testID="artifact:actions">
            {/* Only a text document opens the text editor; a saved widget or a dashboard is edited where it lives. */}
            {canEdit && (!props.addressedScope || opensInArtifactView(artifact)) && classifyArtifactBrowserKind(artifact) !== 'widget' && isArtifactTextDocument(artifact) && (artifact.body === undefined || artifact.body === null || typeof artifact.body === 'string') ? (
                <RoundButton
                    testID="artifact:edit"
                    size="small"
                    display="inverted"
                    title={t('artifacts.browser.actions.edit')}
                    leading={<Icon name="pencil-simple" size={14} color={theme.colors.text.secondary} />}
                    textStyle={{ color: theme.colors.text.secondary }}
                    onPress={() => router.push(artifactEditRoute(artifact.id, props.addressedScope?.serverId) as never)}
                />
            ) : null}
            {props.collaboration ? <ArtifactThreadsMenu collaboration={props.collaboration} open={props.threadMenuOpen} onOpenChange={props.onThreadMenuOpenChange} /> : null}
            <RoundButton
                testID="artifact:history"
                size="small"
                display="inverted"
                title={t('artifacts.browser.actions.history')}
                leading={<Icon name="clock-counter-clockwise" size={14} color={theme.colors.text.secondary} />}
                textStyle={{ color: theme.colors.text.secondary }}
                onPress={() => history(props.collaboration?.acceptedVersions)}
            />
            {props.bodyActions?.openFullScreen ? (
                <RoundButton
                    testID="artifact:fullScreen"
                    size="small"
                    display="inverted"
                    title={t('files.viewer.viewFullScreen')}
                    leading={<Icon name="arrows-out" size={14} color={theme.colors.text.secondary} />}
                    textStyle={{ color: theme.colors.text.secondary }}
                    onPress={props.bodyActions.openFullScreen}
                />
            ) : null}
            {props.bodyActions ? (
                <RoundButton
                    testID="artifact:download"
                    size="small"
                    display="inverted"
                    title={t('files.repositoryTree.actions.download')}
                    leading={<Icon name="download" size={14} color={theme.colors.text.secondary} />}
                    textStyle={{ color: theme.colors.text.secondary }}
                    loading={props.bodyActions.downloading}
                    onPress={props.bodyActions.download}
                />
            ) : null}
            {canShare ? (
                <RoundButton
                    testID="artifact:share"
                    size="small"
                    display="secondary"
                    title={t('artifacts.browser.actions.share')}
                    leading={<Icon name="share" size={14} color={theme.colors.text.primary} />}
                    onPress={(event) => share(resolvePressTriggerAnchor(event))}
                />
            ) : null}
            {menu.length > 0 ? <PageHeaderMenu testID="artifact:more" actions={menu} /> : null}
            {network.panel}
        </View>
    );
}

/**
 * The comment count, and the Doc's threads behind it: each names its passage, then who started it and
 * what they wrote, so two threads on one passage read apart. Replies and a changed passage stand at the
 * right. Choosing one shows it beside its passage, or opens it.
 */
function ArtifactThreadsMenu(props: Readonly<{ collaboration: DocCollaboration; open: boolean; onOpenChange: (open: boolean) => void }>) {
    const { theme } = useUnistyles();
    const { collaboration, open, onOpenChange: setOpen } = props;
    const items = React.useMemo(() => [...collaboration.threads.map((thread) => {
        const comment = thread.preview ? `${thread.author}: ${thread.preview}` : thread.author;
        const changed = thread.changed ? t('artifacts.browser.passage.changed') : null;
        const replies = thread.replies > 0 ? t('artifacts.browser.passage.threadReplies', { n: thread.replies }) : null;
        return {
            id: thread.id,
            testID: `artifact:comments.thread:${thread.id}`,
            // A guest's comment on the whole Doc marks no words: it leads with what was written.
            title: thread.quote || comment,
            subtitle: thread.quote ? comment : undefined,
            subtitleLines: 1,
            accessibilityLabel: [thread.quote, comment, changed, replies].filter(Boolean).join(', '),
            ...(changed || replies ? { rightElement: (
                <View style={stylesheet.threadMeta}>
                    {changed ? (
                        <Text variant="meta" emphasis="medium" numberOfLines={1} style={{ color: theme.colors.state.warning.textForeground }}>
                            {changed}
                        </Text>
                    ) : null}
                    {replies ? <Text variant="meta" numberOfLines={1} style={stylesheet.threadReplies}>{replies}</Text> : null}
                </View>
            ) } : {}),
        };
    }), ...collaboration.unreadableThreadIds.map(id => ({
        id, testID: `artifact:comments.thread:${id}`, title: t('session.collaboration.discussion.contentUnavailable'), disabled: true,
    })), ...((collaboration.threads.length > 0 || collaboration.unreadableThreadIds.length > 0) && collaboration.hasLockedGuestComments ? [{
        id: 'locked', testID: 'artifact:comments.locked', title: t('artifacts.browser.passage.threadsTitle'),
        subtitle: t('artifacts.browser.passage.commentsLocked'), subtitleLines: 3, disabled: true,
    }] : [])], [collaboration.hasLockedGuestComments, collaboration.threads, collaboration.unreadableThreadIds, theme.colors.state.warning.textForeground]);
    const count = collaboration.openCommentCount;
    const countStatus = collaboration.commentCountStatus;
    const anchorRef = React.useRef<View>(null);
    const sheetThreadId = collaboration.sheetThreadId;
    return (
        <>
        <View ref={anchorRef} collapsable={false}>
        <DropdownMenu
            testID="artifact:comments.menu"
            open={open}
            onOpenChange={setOpen}
            items={items}
            allowEmptySelection
            // Beside the body the comments column already says there are none; the list only says it where no column shows.
            emptyLabel={countStatus === 'ready' && count === 0 && !collaboration.marginShown
                ? <DocCommentsColumnState status="ready" locked={collaboration.hasLockedGuestComments} /> : null}
            onSelect={(id) => {
                setOpen(false);
                collaboration.selectThread(id);
            }}
            placement="bottom"
            // A body tap far down the Doc opens this list too: a phone's anchored panel flips above the tap when below is short.
            popoverAccessibilityLabel={t('artifacts.browser.passage.threadsTitle')}
            // A phone lists the Doc's threads in the shared bottom sheet over the Doc (lab L8-STp).
            popoverPhonePresentation="sheet"
            popoverAnchorAlign="start"
            matchTriggerWidth={false}
            showCategoryTitles={false}
            popoverPortalWebTarget="body"
            trigger={({ toggle }) => (
                <PageHeaderCountAction testID="artifact:comments" count={count} icon="chat-circle"
                    accessibilityLabel={countStatus === 'loading'
                        ? t('artifacts.browser.passage.threadsTitle')
                        : countStatus === 'unavailable'
                            ? t('artifacts.browser.passage.countUnavailable')
                            : t('artifacts.browser.passage.count', { count: count ?? 0 })}
                    disabled={countStatus !== 'ready' || (items.length === 0 && (count !== 0 || collaboration.marginShown))}
                    onPress={toggle}
                />
            )}
        />
        </View>
        {/* Without a margin, a chosen thread's card comes up over the Doc: the same card as beside the passage. */}
        {sheetThreadId ? (
            <Popover
                open
                anchorRef={anchorRef}
                placement="bottom"
                maxWidthCap={420}
                phonePresentation="sheet"
                accessibilityLabel={t('artifacts.browser.passage.threadsTitle')}
                onRequestClose={collaboration.closeThreadSheet}
                backdrop={{ enabled: false }}
                portal={MODAL_AWARE_FLOATING_POPOVER_PORTAL_OPTIONS}
            >
                {() => <View style={stylesheet.threadSheet}>{collaboration.margin.renderCard(sheetThreadId)}</View>}
            </Popover>
        ) : null}
        </>
    );
}

/** The Doc stays readable from what the app already holds; one quiet line says why nothing new arrives. */
function DocHomeUnreachable({ serverId }: Readonly<{ serverId?: string }>) {
    const unavailable = useActiveHomeUnavailable();
    if (!unavailable) return null;
    return <View style={stylesheet.unreachable}><HomeReachabilityGate variant="line" relevantServerIds={serverId ? [serverId] : undefined}>{null}</HomeReachabilityGate></View>;
}

/** The comments column without thread cards (lab L8 ST loading / none): coming, none yet, or unavailable. */
function DocCommentsColumnState(props: Readonly<{ status: DocCollaboration['commentCountStatus']; locked: boolean }>) {
    const { theme } = useUnistyles();
    if (props.status === 'loading') return <ArtifactPassageThreadCardPlaceholder />;
    if (props.status === 'ready' && !props.locked) return <NoCommentsYet />;
    return (
        <View style={stylesheet.noComments} testID={props.status === 'ready' ? 'artifact:comments.locked' : 'artifact:comments.unavailable'}>
            <Icon name="chat-circle" size={20} color={theme.colors.text.tertiary} />
            <Text variant="meta" style={stylesheet.noCommentsHint}>{props.status === 'ready' ? t('artifacts.browser.passage.commentsLocked')
                : t('artifacts.browser.passage.commentsUnavailable')}</Text>
        </View>
    );
}

/** No comments yet: how to start, in the Doc's own words (lab L8 ST none), in its column or the Comments list. */
function NoCommentsYet() {
    const { theme } = useUnistyles();
    const styles = stylesheet;
    return (
        <View style={styles.noComments} testID="artifact:comments.empty">
            <Icon name="chat-circle" size={20} color={theme.colors.text.tertiary} />
            <Text variant="label" emphasis="semiBold" style={styles.noCommentsTitle}>{t('artifacts.browser.passage.noComments')}</Text>
            <Text variant="meta" style={styles.noCommentsHint}>{t('artifacts.browser.passage.noCommentsHint')}</Text>
        </View>
    );
}

const stylesheet = StyleSheet.create((theme) => ({
    // The thread card over the Doc keeps the page's gutters, as the margin keeps the column's.
    threadSheet: { paddingHorizontal: theme.space.s16, paddingBottom: theme.space.s16 },
    unreachable: {
        marginBottom: theme.space.s12,
    },
    threadMeta: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: theme.space.s8 },
    threadReplies: { color: theme.colors.text.tertiary, fontVariant: ['tabular-nums'] },
    noComments: {
        alignSelf: 'stretch',
        alignItems: 'center',
        gap: theme.space.s6,
        paddingHorizontal: theme.space.s20,
        paddingVertical: theme.space.s20,
    },
    noCommentsTitle: {
        color: theme.colors.text.primary,
    },
    noCommentsHint: {
        color: theme.colors.text.secondary,
        textAlign: 'center',
    },
    // The pane's one text edge, the inset its header title uses, so facts, actions and body start under the title (F8).
    paneColumn: {
        paddingHorizontal: PANE_TEXT_INSET_PX,
        paddingTop: theme.space.s4,
        paddingBottom: theme.space.s32,
    },
    facts: {
        gap: theme.space.s8,
    },
    factLine: {
        fontSize: 12.5,
        lineHeight: 17,
        color: theme.colors.text.tertiary,
        fontVariant: ['tabular-nums'],
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: theme.space.s6,
    },
    paneActions: {
        marginTop: 14,
    },
    paneRule: {
        height: 1,
        backgroundColor: theme.colors.border.subtle,
        marginTop: 14,
        marginBottom: theme.space.s16,
    },
    headerDetails: {
        marginTop: theme.space.s10,
    },
}));
