import * as React from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { z } from 'zod';
import { HAPPIER_FIELD_BOX_METRICS, HAPPIER_PAGE_METRICS } from '@happier-dev/plugin-ui/presentation';
import { ArtifactHeaderMetadataV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { isArtifactHtmlHeaderV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';

import { useNavigation, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { usePublishCurrentUiContext } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import type { CurrentUiContextAgentEditOutcome, CurrentUiContextMountedEnrichment } from '@/components/appShell/currentUiContext/currentUiContextModel';
import { useSideChat } from '@/components/sessions/sideChat/SideChatProvider';
import { getDiffStats } from '@/components/ui/code/model/diff/calculateDiff';
import type { TextEditorHandle } from '@/components/ui/code/editor/codeEditorTypes';
import { MarkdownCodeEditorField } from '@/components/ui/markdown/editor/MarkdownCodeEditorField';
import { PageHeader } from '@/components/ui/layout/PageHeader';
import { ItemList } from '@/components/ui/lists/ItemList';
import { PageContentColumn } from '@/components/ui/lists/PageContentColumn';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Modal } from '@/modal';
import { randomUUID } from '@/platform/randomUUID';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { resolveActionExecutionErrorMessage, resolveActionExecutionFailureTitle } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { useUnsavedChangesBeforeRemoveGuard } from '@/utils/navigation/useUnsavedChangesBeforeRemoveGuard';
import { runUnsavedChangesGuard, type ActiveUnsavedChangesGuard } from '@/utils/navigation/runGuardedNavigation';
import { promptUnsavedChangesAlert } from '@/utils/ui/promptUnsavedChangesAlert';

import { artifactViewRoute } from './artifactBrowserModel';
import { useArtifactActionsClient, type ArtifactQuota } from './artifactActionsClient';
import { ArtifactQuotaNotice } from './ArtifactQuotaNotice';
import { ArtifactView } from './ArtifactView';
import { presentArtifactActionFailure } from './artifactActionFailure';
import { alertActionFailure } from '@/utils/errors/alertActionFailure';

const mountedEditInput = z.strictObject({ expectedText: z.string(), replacement: z.string() });
type AgentEditRecord = Readonly<{ before: string; after: string; state: 'applied' | 'undone'; sessionId: string | null }>;

/**
 * Writing a document: its title edited in the page header, its body below, one Save. A save the
 * server refuses for a budget keeps every edit and names the size and the cap (lab A8p).
 */
export function ArtifactEditor(props: Readonly<{ artifact: DecryptedArtifact | null; mode: 'new' | 'edit'; addressedScope?: ServerAccountScope }>): React.ReactElement {
    const router = useRouter();
    const navigation = useNavigation();
    const { artifact, mode } = props;
    const client = useArtifactActionsClient(props.addressedScope);
    const activeScope = useActiveServerAccountScope();
    const scope = props.addressedScope ?? activeScope;
    // Draft fields, metadata and CAS belong to the same opening read, never a later socket head.
    const [opening] = React.useState(artifact);
    const [title, setTitle] = React.useState(artifact?.title ?? '');
    const titleRef = React.useRef(title);
    titleRef.current = title;
    const [body, setBody] = React.useState(typeof artifact?.body === 'string' ? artifact.body : '');
    const bodyRef = React.useRef(body);
    bodyRef.current = body;
    const [saving, setSaving] = React.useState(false);
    const [quota, setQuota] = React.useState<ArtifactQuota | null>(null);
    const [conflict, setConflict] = React.useState(false);
    const editorRef = React.useRef<TextEditorHandle | null>(null);
    // The last agent edit and whose turn made it; its Undo is the editor's acknowledged inverse.
    const [agentEdit, setAgentEdit] = React.useState<AgentEditRecord | null>(null);
    const agentEditRef = React.useRef(agentEdit);
    agentEditRef.current = agentEdit;
    // Reserve the Artifact ID so a Session about the draft can link to the saved record at birth.
    const [draftId] = React.useState(() => artifact?.id ?? randomUUID());
    const sideChat = useSideChat();
    const canEditText = mode === 'new' || (opening?.isDecrypted === true && typeof opening.body === 'string');
    const contextLabel = title.trim() || t('artifacts.untitled');
    // The command objects stay the same across agent edits, so the ids an agent holds keep working.
    const mountedBase = React.useMemo<CurrentUiContextMountedEnrichment | null>(() => {
        if (!scope || !canEditText) return null;
        const unavailable = () => ({ ok: false as const, code: 'unavailable' as const });
        const refused = (code: 'version_mismatch' | 'unavailable') => code === 'unavailable'
            ? unavailable() : { ok: false as const, code: 'denied' as const, errorCode: code };
        const reference: Readonly<Record<string, string>> = opening ? { artifactId: opening.id } : { draftId };
        return {
            recordRef: opening ? { kind: 'artifact', id: opening.id } : { kind: 'artifact-draft', id: draftId },
            recordScope: scope,
            entity: { kind: 'artifact', label: contextLabel, reference },
            commands: [{
                title: t('sideChat.agentEdit.readDraft'),
                description: 'Read the title and full text the person has in the editor now, including unsaved changes.',
                command: { kind: 'hostLocal', invoke: async ({ signal }) => {
                    await editorRef.current?.flushPendingChange();
                    const editor = editorRef.current;
                    if (!editor || signal.aborted) return unavailable();
                    return { ok: true, result: { title: titleRef.current, text: editor.getValue() } };
                } },
            }, {
                title: t('common.edit'),
                description: 'Replace the whole draft text. Read the draft first: expectedText is its exact current text, replacement is the full new text.',
                command: { kind: 'hostLocal', invoke: async ({ input, signal, context }) => {
                    const edit = mountedEditInput.safeParse(input);
                    if (!edit.success) return { ok: false, code: 'denied', errorCode: 'invalid_parameters' };
                    const editor = editorRef.current;
                    if (!editor?.replaceDocumentIfCurrent || signal.aborted) return unavailable();
                    const effect = await editor.replaceDocumentIfCurrent(edit.data);
                    if (!effect.ok) return refused(effect.code);
                    if (effect.before !== effect.after) {
                        const caller = context.actionCaller;
                        setAgentEdit({ before: effect.before, after: effect.after, state: 'applied',
                            sessionId: caller?.kind === 'session' ? caller.sessionId : null });
                    }
                    return { ok: true };
                } },
            }, {
                title: t('common.undo'),
                command: { kind: 'hostLocal', invoke: async ({ signal }) => {
                    if (signal.aborted) return unavailable();
                    const outcome = await applyAgentEdit('undo');
                    return outcome === 'done' ? { ok: true } : refused(outcome === 'stale' ? 'version_mismatch' : 'unavailable');
                } },
            }],
        };
    }, [canEditText, contextLabel, draftId, opening, scope]);
    // Undo puts the text from before the agent's edit back only while the draft still holds that edit;
    // Redo is the same check the other way round. Either refuses rather than overwrite newer typing.
    const applyAgentEdit = React.useCallback(async (direction: 'undo' | 'redo'): Promise<CurrentUiContextAgentEditOutcome> => {
        const editor = editorRef.current;
        const edit = agentEditRef.current;
        if (!editor?.replaceDocumentIfCurrent || !edit || edit.state !== (direction === 'undo' ? 'applied' : 'undone')) return 'unavailable';
        const effect = await editor.replaceDocumentIfCurrent(direction === 'undo'
            ? { expectedText: edit.after, replacement: edit.before }
            : { expectedText: edit.before, replacement: edit.after });
        if (!effect.ok) return effect.code === 'version_mismatch' ? 'stale' : 'unavailable';
        setAgentEdit(latest => latest === edit ? { ...edit, state: direction === 'undo' ? 'undone' : 'applied' } : latest);
        return 'done';
    }, []);
    const receiptSessionId = agentEdit?.sessionId ?? null;
    const receiptState = agentEdit?.state ?? null;
    const receiptLines = React.useMemo(() => {
        if (!agentEdit) return 0;
        const stats = getDiffStats(agentEdit.before, agentEdit.after);
        return Math.max(stats.additions, stats.deletions);
    }, [agentEdit]);
    const initialFocusRequested = React.useRef(false);
    // Engines boot after the page mounts. Ask once when the active surface can accept focus;
    // a mode switch must not take the cursor back from the title or another control.
    const focusNewDocument = React.useCallback(() => {
        if (mode !== 'new' || initialFocusRequested.current) return;
        initialFocusRequested.current = true;
        editorRef.current?.focus?.();
    }, [mode]);
    const draftChanged = React.useCallback((title: string, body: string) => mode === 'new'
        ? title.trim().length > 0 || body.length > 0
        : title !== (opening?.title ?? '') || body !== (opening?.body ?? ''), [mode, opening]);
    const changed = draftChanged(title, body);
    const isDirtyRef = React.useRef(changed);
    isDirtyRef.current = changed;
    const mountedContext = React.useMemo<CurrentUiContextMountedEnrichment | null>(() => {
        if (!mountedBase || receiptSessionId === null || receiptState === null) return mountedBase;
        return { ...mountedBase, agentEdit: {
            sessionId: receiptSessionId,
            state: receiptState,
            title: t('sideChat.agentEdit.linesChanged', { count: receiptLines }),
            detail: t('sideChat.agentEdit.inYourDraft'),
            undo: () => applyAgentEdit('undo'),
            redo: () => applyAgentEdit('redo'),
        } };
    }, [applyAgentEdit, mountedBase, receiptLines, receiptSessionId, receiptState]);
    usePublishCurrentUiContext(mountedContext);
    const ignoreRef = React.useRef(false);
    const prepareGuard = React.useCallback(async () => {
        await editorRef.current?.flushPendingChange();
        isDirtyRef.current = draftChanged(title, editorRef.current?.getValue() ?? bodyRef.current);
    }, [draftChanged, title]);

    const save = React.useCallback(async () => {
        if (saving) return false;
        setSaving(true);
        setQuota(null);
        try {
            // The editor may still hold a debounced keystroke: save only a confirmed value.
            await editorRef.current?.flushPendingChange();
            const body = editorRef.current?.getValue() ?? bodyRef.current;
            if (!draftChanged(title, body)) return false;
            if (!title.trim() && !body) {
                await Modal.alert(t('common.error'), t('artifacts.emptyFieldsError'));
                return false;
            }
            if (!client || (mode === 'edit' && (!opening?.isDecrypted || !opening.rawHeader || opening.bodyVersion === undefined))) {
                throw new Error('artifact_content_unavailable');
            }
            const header = ArtifactHeaderMetadataV1Schema.parse({ ...(mode === 'edit' ? opening?.rawHeader : {}), title: title.trim() || null });
            const outcome = mode === 'new'
                ? await client.createArtifact({ artifactId: draftId, header, body })
                : await client.updateArtifact({ artifactId: opening!.id, header, body,
                    expectedRevision: { headerVersion: opening!.headerVersion, bodyVersion: opening!.bodyVersion! } });
            if ('approvalId' in outcome) {
                if (scope) router.pushRetainingCurrent(`/inbox/approvals/${encodeURIComponent(outcome.approvalId)}?serverId=${encodeURIComponent(scope.serverId)}` as never);
                return false;
            }
            if (!outcome.ok) {
                if (outcome.failure.quota) { setQuota(outcome.failure.quota); return false; }
                if (outcome.failure.code === 'version_mismatch') { setConflict(true); return false; }
                alertActionFailure(presentArtifactActionFailure(outcome.failure, mode === 'new' ? t('artifacts.createError') : t('artifacts.updateError')));
                return false;
            }
            ignoreRef.current = true;
            isDirtyRef.current = false;
            if (mode === 'new') {
                // The draft a Side Chat was opened for is this document from now on.
                for (const chat of sideChat?.presentation?.read() ?? []) {
                    if (chat.recordRef?.kind !== 'artifact-draft' || chat.recordRef.id !== draftId) continue;
                    void sideChat!.open(chat.address, { kind: 'artifact', id: outcome.value.artifactId });
                }
                router.replace(artifactViewRoute(outcome.value.artifactId) as never);
            } else safeRouterBack({ router, fallbackHref: '/artifacts' });
            return true;
        } catch (failure) {
            await Modal.alert(resolveActionExecutionFailureTitle(failure, t('common.error')),
                resolveActionExecutionErrorMessage(failure, mode === 'new' ? t('artifacts.createError') : t('artifacts.updateError')));
            return false;
        } finally {
            setSaving(false);
        }
    }, [opening, draftChanged, draftId, client, mode, router, saving, scope, sideChat, title]);

    const leave = React.useCallback(() => {
        safeRouterBack({ router, fallbackHref: '/artifacts' });
    }, [router]);
    const requestDecision = React.useCallback(() => promptUnsavedChangesAlert(
        (title, message, buttons) => Modal.alert(title, message, buttons), {
            title: t('common.discardChanges'), message: t('common.unsavedChangesWarning'),
            discardText: t('common.discard'), saveText: t('common.save'), keepEditingText: t('common.keepEditing'),
        }), []);
    const discard = React.useCallback(() => { ignoreRef.current = true; }, []);
    const guard = React.useMemo<ActiveUnsavedChangesGuard>(() => ({
        isDirtyRef, ignoreRef, prepareGuard, requestDecision, onDiscard: discard, onSave: save,
        continueOnSave: false, onHistoryLeave: leave, tag: 'ArtifactEditor.beforeRemove',
    }), [discard, leave, prepareGuard, requestDecision, save]);
    const continueNavigation = React.useCallback((action: unknown) => {
        const dispatch = (navigation as Readonly<{ dispatch?: (action: unknown) => void }>).dispatch;
        if (action && typeof dispatch === 'function') dispatch(action);
        else leave();
    }, [leave, navigation]);
    useUnsavedChangesBeforeRemoveGuard({ ...guard, ignoreRef, isDirty: changed, interceptWhenClean: true,
        enabled: mode !== 'edit' || typeof opening?.body !== 'object' || opening.body === null,
        onContinue: continueNavigation });
    const cancel = React.useCallback(async () => { await runUnsavedChangesGuard(guard, leave); }, [guard, leave]);

    // The source fills the window from its own top down (lab A8p) and scrolls inside, as an editor does.
    const [viewportHeight, setViewportHeight] = React.useState<number | null>(null);
    const [bodyTop, setBodyTop] = React.useState<number | null>(null);
    const measureViewport = React.useCallback((event: LayoutChangeEvent) => setViewportHeight(event.nativeEvent.layout.height), []);
    const measureBodyTop = React.useCallback((event: LayoutChangeEvent) => setBodyTop(event.nativeEvent.layout.y), []);
    const bodyHeight = viewportHeight === null || bodyTop === null ? MIN_BODY_HEIGHT_PX
        : Math.max(MIN_BODY_HEIGHT_PX, viewportHeight - bodyTop - HAPPIER_PAGE_METRICS.pagePaddingBottomPx);
    const bodyFrame = React.useMemo(() => ({ height: bodyHeight }), [bodyHeight]);

    // A direct edit URL must not reinterpret a binary body as an empty Markdown document.
    if (mode === 'edit' && opening?.body !== null && typeof opening?.body === 'object') {
        return <ArtifactView artifactId={opening.id} artifact={opening} presentation="page" />;
    }

    return (
        // The source sits in the column the Doc is read in, so editing never shifts the page sideways.
        <ItemList testID={`artifact-editor:${mode}`} onLayout={measureViewport} pageColumn="wide">
            <PageHeader
                testID="artifact-editor:header"
                title={title || t('artifacts.untitled')}
                alwaysShowTitle
                titleEditor={{
                    value: title,
                    placeholder: t('artifacts.untitled'),
                    accessibilityLabel: t('artifacts.titlePlaceholder'),
                    onChangeText: setTitle,
                    testID: 'artifact-editor:title',
                }}
                primaryAction={{ title: t('artifacts.save'), onPress: save, disabled: !changed, loading: saving, testID: 'artifact-editor:save' }}
                cancelAction={{ title: t('common.cancel'), onPress: cancel, testID: 'artifact-editor:cancel' }}
            />
            {/* A refusal is the page's one notice, in the document's column on the sections' edges (lab A8p). */}
            {conflict ? (
                <AttentionBanner testID="artifact-editor:conflict" tone="warning" announce="alert"
                    title={t('artifacts.browser.conflict.title')} description={t('artifacts.browser.conflict.body')} />
            ) : null}
            {quota ? <ArtifactQuotaNotice testID="artifact-editor:quota" quota={quota} /> : null}
            {/* The source is the page (lab A8p): on the canvas, unframed, filling the window below the header. */}
            <View onLayout={measureBodyTop}>
                <PageContentColumn style={BODY_INSET}>
                    <View style={bodyFrame}>
                        <MarkdownCodeEditorField
                            testID="artifact-editor:body"
                            resetKey={opening?.id ?? 'new'}
                            value={body}
                            placeholder={t('artifacts.bodyPlaceholder')}
                            accessibilityLabel={t('artifacts.bodyLabel')}
                            language={isArtifactHtmlHeaderV1(opening?.rawHeader ?? opening?.header) ? 'html' : 'markdown'}
                            onChange={setBody}
                            editorRef={editorRef}
                            onReady={focusNewDocument}
                            presentation="canvas"
                        />
                    </View>
                </PageContentColumn>
            </View>
        </ItemList>
    );
}

/** The source never draws shorter than a short note (sixteen field lines), even in a short window. */
const MIN_BODY_HEIGHT_PX = 16 * HAPPIER_FIELD_BOX_METRICS.lineHeightPx;
/** The document starts on its title's edge: the page text inset. */
const BODY_INSET = { paddingHorizontal: HAPPIER_PAGE_METRICS.pageTextInsetPx } as const;
