/// <reference lib="dom" />

import {
    decodeBase64, decodePlainArtifactStoredContent, isPlainArtifactStoredContent,
    openPublicShareDataKeyV1, openSessionDataKeyBundle,
    readStoredContentPublicShareSecretV1, StoredContentPublicShareReadResponseV1Schema,
    ArtifactBlobReferenceV1Schema, artifactHtmlBundleFromBodyV1, isArtifactHtmlHeaderV1,
    readSessionDataKeyBundleV0, openAesGcmPayloadWebCrypto, type ArtifactHtmlBundleV1,
    WidgetDefinitionV1StoredSchema, getWidgetSharedInputIssuesV1, isWidgetDefinitionPubliclyRenderableV1, readWidgetDefinitionNetworkOverrideV1, type WidgetDefinitionV1,
    type PublicShareReviewOpenV1,
} from "@happier-dev/protocol/sharing/public-viewer";
import { openArtifactSealedHeaderV1 } from '@happier-dev/protocol/artifacts/artifactSealedForV1';
import { createPublicShareReviewClient, PUBLIC_SHARE_GUEST_SECRET_HEADER } from './publicShareReviewClient';
import { mountPublicShareReviewPanel, PUBLIC_SHARE_UNAVAILABLE_COPY } from './publicShareReviewPanel';
import { createMarkdownReviewAnchorsV1 } from './markdownReviewAnchors';
import { renderArtifactHtmlViewer } from './artifactHtmlViewer';
import { StoredContentPublicShareVisualReadResponseV1Schema } from '@happier-dev/protocol/sharing/public-viewer';
import { isSessionSurfaceItemIdentityCorrespondingV1, SessionSurfaceItemV1StoredSchema, type SessionSurfaceItemV1 } from '@happier-dev/protocol/sessions/board/item';
import { readSessionTranscriptSurfaceItemReferencesV1, type SessionTranscriptSurfaceItemReferenceInputV1 } from '@happier-dev/protocol/sessions/messages/transcriptObservationV1';
import type { SessionMessageRole } from '@happier-dev/protocol/sessions/messages/sessionMessageRole';
import { readWorkflowDefinitionTitleV1 } from '@happier-dev/protocol/workflows/workflowDefinitionTitleV1';
import { readPublicSessionVisualMessages } from './publicSessionVisuals';
import type { UiSurfaceNetworkRequestV1 } from '@happier-dev/protocol/plugins/contributions/ui/hostedHtmlCapabilitiesV1';
import { projectInlineReferenceLabelsV1 } from '@happier-dev/protocol/sessions/messages/sessionInputReferenceProjectionV1';
import { compareTranscriptMessagesOldestFirst, readMessageDisplayText, type Message, type TranscriptOrderFields } from '@happier-dev/session-core/messages';
import { readPublishedSessionTranscript } from '@happier-dev/session-core/transcript';
import { normalizeToolCallForRendering, resolveToolRowPresentation, type ToolStatusIndicatorKind } from '@happier-dev/session-core/tools';
import type { ArtifactReadOnlyViewerInputV1, ArtifactReadOnlyViewerV1 } from '@happier-dev/plugin-sdk/ui';

export type PublicSessionVisualResult = { status: 'ready'; item: SessionSurfaceItemV1; networkOff: boolean }
    | { status: 'unavailable' | 'invalid_content' | 'network_error' };
export type PublicSessionOpenedMessage = Readonly<{
    id: string; publishedSessionId: string; seq: number; localId: string | null; createdAt: number; raw: unknown;
    reference: SessionTranscriptSurfaceItemReferenceInputV1 | null;
    messageRole?: SessionMessageRole;
    loadVisual?: (referenceIndex?: number, signal?: AbortSignal) => Promise<PublicSessionVisualResult>;
}>;

export type PublicShareViewerResult =
    | { status: "ready"; title: string; text: string; mime?: string; networkOff?: boolean; messages?: readonly PublicSessionOpenedMessage[]; html?: ArtifactHtmlBundleV1; widgetDefinition?: WidgetDefinitionV1; binary?: { bytes: Uint8Array; mime: string }; artifact?: { kind: string; header: ArtifactReadOnlyViewerInputV1['header']; body: ArtifactReadOnlyViewerInputV1['body'] }; revision?: number; encrypted?: boolean; review?: PublicShareViewerReview; nextBeforeSeq: number | null; messagesAccessToken: string | null }
    | { status: "invalid_link" | "unavailable" | "invalid_content" | "consent_required" | "network_error" | "rate_limited" | "metadata_privacy_upgrade_required" };

/** What an admitted Artifact link says about guest comments, with what this visit needs to take part. */
export type PublicShareViewerReview = Readonly<{ open: PublicShareReviewOpenV1; lookupId: string; fragmentSecret: string; guestSecret: string; consent: boolean }>;

interface ViewerInput {
    location: Pick<Location, "pathname" | "hash" | "origin">;
    fetch: typeof fetch;
    consent?: boolean;
    beforeSeq?: number;
    messagesAccessToken?: string | null;
    /** This device's guest secret for a link (see `readPublicShareGuestSecret`); sent on the content read too. */
    guestSecret?: (lookupId: string) => string;
}

function record(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function readPublicSessionTranscriptText(messages: readonly PublicSessionOpenedMessage[]): string {
    return readPublishedSessionTranscript(messages).messages.flatMap(message => {
        if (message.kind === 'user-text' || message.kind === 'agent-text') return [readMessageDisplayText(message)];
        if (message.kind === 'tool-call') return [resolveToolRowPresentation(normalizeToolCallForRendering(message.tool)).title];
        return [];
    }).join('\n\n');
}

export async function loadPublicShareViewerContent(input: ViewerInput): Promise<PublicShareViewerResult> {
    const secret = readStoredContentPublicShareSecretV1(input.location.hash);
    const match = /^\/s\/([^/]+)\/?$/.exec(input.location.pathname);
    if (!secret || !match) return { status: "invalid_link" };
    let lookupId: string;
    try { lookupId = decodeURIComponent(match[1]); } catch { return { status: "invalid_link" }; }
    const url = new URL(`/v1/public-shares/${encodeURIComponent(lookupId)}/content`, input.location.origin);
    if (input.consent) url.searchParams.set("consent", "true");
    if (input.beforeSeq !== undefined) url.searchParams.set("beforeSeq", String(input.beforeSeq));
    const guestSecret = input.guestSecret?.(lookupId);
    const headers: Record<string, string> = {
        ...(input.messagesAccessToken ? { "x-public-share-messages-access-token": input.messagesAccessToken } : {}),
        ...(guestSecret ? { [PUBLIC_SHARE_GUEST_SECRET_HEADER]: guestSecret } : {}),
    };
    let response: Response;
    try {
        response = await input.fetch(url.toString(), {
            credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
            ...(Object.keys(headers).length > 0 ? { headers } : {}),
        });
    } catch { return { status: "network_error" }; }
    if (response.status === 503) return { status: "network_error" };
    if (response.status === 429) return { status: "rate_limited" };
    let raw: unknown;
    try { raw = await response.json(); } catch { return { status: response.ok ? "invalid_content" : "unavailable" }; }
    if (!response.ok) {
        if (response.status === 409 && record(raw)?.code === "metadata_privacy_upgrade_required") return { status: "metadata_privacy_upgrade_required" };
        if (response.status === 403 && record(raw)?.requiresConsent === true) return { status: "consent_required" };
        return { status: "unavailable" };
    }
    const parsed = StoredContentPublicShareReadResponseV1Schema.safeParse(raw);
    if (!parsed.success || parsed.data.keyDerivation !== "fragment_v1") return { status: "invalid_content" };
    const share = parsed.data;
    const key = share.encryptionMode === "e2ee" && share.encryptedDataKey
        ? openPublicShareDataKeyV1({ encryptedDataKey: share.encryptedDataKey, secret }) : null;
    if (share.encryptionMode === "e2ee" && !key) return { status: "invalid_link" };
    const open = async (encoded: string): Promise<unknown> => {
        if (share.encryptionMode === "plain") {
            if (!isPlainArtifactStoredContent(encoded)) throw new Error("Content mode mismatch");
            return decodePlainArtifactStoredContent(encoded);
        }
        const opened = await openSessionDataKeyBundle(decodeBase64(encoded), key!);
        if (opened.status !== "authenticated") throw new Error("Content authentication failed");
        return opened.value;
    };
    try {
        if (share.content.kind === "artifact") {
            const stored = record(await open(share.content.header));
            const header = share.encryptionMode === 'plain' ? stored : openArtifactSealedHeaderV1(stored, share.subject.id)?.header;
            const body = record(await open(share.content.body));
            if (!header || !body) return { status: "invalid_content" };
            const review = share.review && guestSecret ? {
                open: share.review, lookupId, fragmentSecret: secret, guestSecret, consent: input.consent === true,
            } satisfies PublicShareViewerReview : undefined;
            const artifactAccess = {
                networkOff: share.networkOff,
                encrypted: share.encryptionMode === 'e2ee',
                revision: share.content.bodyVersion,
                ...(review ? { review } : {}),
            };
            if (header.kind === 'widget-definition.v1') {
                if (header.v !== 1 || typeof body.body !== 'string') return { status: 'invalid_content' };
                const stored: unknown = JSON.parse(body.body);
                const definition = WidgetDefinitionV1StoredSchema.parse(stored);
                if (definition.id !== share.subject.id || getWidgetSharedInputIssuesV1({ id: definition.id,
                    definition: { kind: 'inline', definition: stored } }).length > 0) return { status: 'invalid_content' };
                return { status: 'ready', title: definition.name, text: '', widgetDefinition: definition, ...artifactAccess,
                    nextBeforeSeq: null, messagesAccessToken: null };
            }
            let html: ArtifactHtmlBundleV1 | undefined;
            let binary: { bytes: Uint8Array; mime: string } | undefined;
            if (body.body !== null && typeof body.body !== 'string') {
                const reference = ArtifactBlobReferenceV1Schema.parse(body.body);
                const blob = share.content.blob;
                if (!blob || blob.blobId !== reference.blobId || (share.encryptionMode === 'plain') !== (blob.content.t === 'plain')) throw new Error('Artifact blob mode mismatch');
                let bytes: Uint8Array;
                if (blob.content.t === 'plain') bytes = decodeBase64(blob.content.v);
                else {
                    const parts = readSessionDataKeyBundleV0(decodeBase64(blob.content.c));
                    if (parts.status !== 'ready' || !key) throw new Error('Artifact blob unavailable');
                    bytes = await openAesGcmPayloadWebCrypto(parts.payload, key);
                }
                const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
                const hash = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
                if (bytes.byteLength !== reference.sizeBytes || hash !== reference.sha256) throw new Error('Artifact blob integrity mismatch');
                if (isArtifactHtmlHeaderV1(header)) html = artifactHtmlBundleFromBodyV1(bytes, reference.mime, 'stored');
                else binary = { bytes, mime: reference.mime };
            } else if (isArtifactHtmlHeaderV1(header)) {
                if (typeof body.body !== 'string') return { status: 'invalid_content' };
                html = artifactHtmlBundleFromBodyV1(body.body, typeof header.mime === 'string' ? header.mime : 'text/html', 'stored');
            }
            const text = typeof body.body === 'string' ? body.body : '';
            const title = readWorkflowDefinitionTitleV1(header) ?? (typeof header.title === 'string' ? header.title : 'Shared Artifact');
            return { status: "ready", title, ...artifactAccess,
                text, ...(typeof header.mime === 'string' ? { mime: header.mime } : {}), ...(html ? { html } : {}), ...(binary ? { binary } : {}),
                ...(typeof header.kind === 'string' && !html ? { artifact: { kind: header.kind, header,
                    body: binary ? { kind: 'binary', ...binary } : typeof body.body === 'string' ? { kind: 'text', text } : null } } : {}),
                nextBeforeSeq: null, messagesAccessToken: null };
        }
        const messages = await Promise.all(share.content.messages.map(async (message): Promise<PublicSessionOpenedMessage> => {
            if ((share.encryptionMode === 'plain') !== (message.content.t === 'plain')) throw new Error('Content mode mismatch');
            const raw = message.content.t === 'plain' ? message.content.v : await open(message.content.c);
            const reference = message.surfaceItemReference ?? null;
            const references = readSessionTranscriptSurfaceItemReferencesV1(reference);
            const loadVisual = references && share.messagesAccessToken ? async (referenceIndex?: number, signal?: AbortSignal): Promise<PublicSessionVisualResult> => {
                const index = referenceIndex ?? 0;
                const selected = references[index];
                if (!Number.isInteger(index) || index < 0 || !selected) return { status: 'unavailable' };
                const visualUrl = new URL(`/v1/public-shares/${encodeURIComponent(lookupId)}/visual/${encodeURIComponent(message.id)}`, input.location.origin);
                if (referenceIndex !== undefined) visualUrl.searchParams.set('referenceIndex', String(index));
                if (input.consent) visualUrl.searchParams.set('consent', 'true');
                let response: Response;
                try { response = await input.fetch(visualUrl.toString(), { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
                    headers: { 'x-public-share-messages-access-token': share.messagesAccessToken! }, ...(signal ? { signal } : {}) }); }
                catch { return { status: 'network_error' }; }
                if (!response.ok) return { status: response.status === 503 ? 'network_error' : 'unavailable' };
                try {
                    const visual = StoredContentPublicShareVisualReadResponseV1Schema.parse(await response.json());
                    if (visual.messageId !== message.id || visual.encryptionMode !== share.encryptionMode
                        || visual.reference.itemId !== selected.itemId || visual.reference.itemRevision !== selected.itemRevision
                        || visual.reference.sourceAddress.serverId !== selected.sourceAddress.serverId
                        || visual.reference.sourceAddress.sessionId !== selected.sourceAddress.sessionId
                        || ('sourceItemId' in selected && (!('sourceItemId' in visual.reference)
                            || visual.reference.sourceItemId !== selected.sourceItemId
                            || visual.reference.sourceItemRevision !== selected.sourceItemRevision))) return { status: 'invalid_content' };
                    const content = visual.record.content;
                    const value = content.t === 'plain' ? content.v : await open(content.c);
                    const item = SessionSurfaceItemV1StoredSchema.parse(value);
                    if (!isSessionSurfaceItemIdentityCorrespondingV1(selected.itemId, item)) return { status: 'invalid_content' };
                    if (item.destination !== 'transcript' && item.destination !== 'both') return { status: 'unavailable' };
                    return { status: 'ready', item, networkOff: visual.networkOff };
                } catch { return { status: 'invalid_content' }; }
            } : undefined;
            return { id: message.id, publishedSessionId: share.subject.id, seq: message.seq, localId: message.localId ?? null, createdAt: message.createdAt,
                raw, reference, ...(message.messageRole ? { messageRole: message.messageRole } : {}), ...(loadVisual ? { loadVisual } : {}) };
        }));
        messages.sort((a, b) => a.seq - b.seq);
        let cachedText: string | undefined;
        return {
            status: "ready",
            title: "Shared Session",
            encrypted: share.encryptionMode === 'e2ee',
            messages,
            get text() { return (cachedText ??= readPublicSessionTranscriptText(messages)); },
            nextBeforeSeq: share.content.hasMore ? share.content.nextBeforeSeq : null,
            messagesAccessToken: share.messagesAccessToken ?? null,
        };
    } catch { return { status: "invalid_content" }; }
}

const binaryObjectUrls = new WeakMap<HTMLElement, string>();
const artifactPresentations = new WeakMap<HTMLElement, { controller: AbortController; dispose?: () => void }>();
const widgetPresentations = new WeakMap<HTMLElement, { active: boolean; dispose?: () => void }>();
type SessionVisualRow = { body: HTMLElement; source: PublicSessionOpenedMessage; referenceIndex: number;
    loading: boolean; loaded: boolean; visible: boolean; result?: PublicSessionVisualResult;
    request?: AbortController; dispose?: () => void; observer?: IntersectionObserver };
type SessionMessageRow = { element: HTMLElement; body: HTMLElement; visuals: Map<string, SessionVisualRow> };
type SessionPresentation = { active: boolean; rows: Map<string, SessionMessageRow> };
const sessionPresentations = new WeakMap<HTMLElement, SessionPresentation>();

/** A public copy has no installed-plugin runtime or authenticated Resource/Action bridge. */
async function mountPublicWidgetDefinition(root: HTMLElement, definition: WidgetDefinitionV1, options: Readonly<{
    networkOff?: boolean; networkOverride?: UiSurfaceNetworkRequestV1;
}> = {}): Promise<() => void> {
    if (!isWidgetDefinitionPubliclyRenderableV1(definition)) {
        root.setAttribute('data-public-widget-state', 'unavailable');
        root.textContent = 'This live widget needs an available viewer connection in Happier. The author’s credentials are never used by this public link.';
        return () => root.replaceChildren();
    }
    if (definition.body.kind === 'html') {
        renderArtifactHtmlViewer(root, definition.body.source, definition.name, {
            requestedCapabilities: options.networkOverride ?? readWidgetDefinitionNetworkOverrideV1(definition) ?? { network: 'none' },
            networkOff: options.networkOff,
        });
        return () => root.replaceChildren();
    }
    const { mountPublicSessionDeclarative } = await import('./publicDeclarativeViewer');
    root.replaceChildren();
    return mountPublicSessionDeclarative(root, definition.body.document);
}

/** Release opened bytes when their DOM presentation is replaced or the link changes. */
export function disposePublicShareViewerContent(root: HTMLElement): void {
    const artifact = artifactPresentations.get(root);
    if (artifact) {
        artifactPresentations.delete(root);
        artifact.controller.abort();
        artifact.dispose?.();
    }
    const widget = widgetPresentations.get(root);
    if (widget) {
        widget.active = false;
        widget.dispose?.();
        widgetPresentations.delete(root);
    }
    const url = binaryObjectUrls.get(root);
    if (url) URL.revokeObjectURL(url);
    binaryObjectUrls.delete(root);
    const presentation = sessionPresentations.get(root);
    if (presentation) {
        presentation.active = false;
        for (const row of presentation.rows.values()) for (const visual of row.visuals.values()) {
            visual.observer?.disconnect(); visual.request?.abort(); visual.dispose?.();
        }
        sessionPresentations.delete(root);
    }
}

const toolStatusLabels: Readonly<Record<ToolStatusIndicatorKind, string>> = {
    permission_blocked: 'Permission denied', permission_pending: 'Waiting for permission',
    running: 'Running', completed: 'Completed', stopped: 'Stopped', error: 'Failed', none: 'Unavailable',
};

function renderTranscriptMessage(document: Document, message: Message, renderText: PublicShareViewerRenderOptions['renderText']): HTMLElement {
    const element = document.createElement('section');
    element.setAttribute('data-message-id', message.realID ?? message.id);
    element.setAttribute('data-message-kind', message.kind);
    if (message.kind === 'user-text' || message.kind === 'agent-text') {
        const text = renderOpenedText(document, projectInlineReferenceLabelsV1(readMessageDisplayText(message)), renderText);
        if (message.kind === 'agent-text' && message.isThinking) {
            // Folded as in the app, so a reader never takes a draft thought for the reply.
            const thinking = document.createElement('details');
            const summary = document.createElement('summary');
            summary.textContent = 'Thinking';
            thinking.append(summary, text);
            element.append(thinking);
        } else element.append(text);
        return element;
    }
    if (message.kind === 'tool-call') {
        const tool = normalizeToolCallForRendering(message.tool);
        const presentation = resolveToolRowPresentation(tool);
        const heading = document.createElement('h2');
        heading.textContent = presentation.title;
        const status = document.createElement('p');
        status.textContent = toolStatusLabels[presentation.statusKind];
        element.setAttribute('data-tool-status', presentation.statusKind);
        element.append(heading, status);
        return element;
    }
    // A lifecycle event has no words for a reader; the row only keeps its place in the transcript.
    element.hidden = true;
    return element;
}

function renderSessionMessages(root: HTMLElement, messages: readonly PublicSessionOpenedMessage[], head: HTMLElement, action: (() => void) | undefined,
    options: PublicShareViewerRenderOptions): void {
    const document = root.ownerDocument;
    let presentation = sessionPresentations.get(root);
    if (!presentation) { presentation = { active: true, rows: new Map() }; sessionPresentations.set(root, presentation); }
    const current = presentation;
    const visible = readPublicSessionVisualMessages(messages);
    const rowsByElement = new Map<HTMLElement, TranscriptOrderFields>();
    for (const message of readPublishedSessionTranscript(messages).messages) {
        const stableId = message.realID ?? message.id;
        let row = current.rows.get(stableId);
        if (!row) {
            const element = renderTranscriptMessage(document, message, options.renderText);
            const body = document.createElement('div');
            body.setAttribute('aria-live', 'polite');
            element.append(body);
            row = { element, body, visuals: new Map() };
            current.rows.set(stableId, row);
        }
        rowsByElement.set(row.element, message);
    }
    for (const message of messages) {
        const visuals = visible.get(message.id);
        if (!visuals?.length) continue;
        let row = current.rows.get(message.id);
        if (!row) {
            const element = document.createElement('section');
            element.setAttribute('data-message-id', message.id);
            const body = document.createElement('div');
            body.setAttribute('aria-live', 'polite');
            element.append(body);
            row = { element, body, visuals: new Map() };
            current.rows.set(message.id, row);
        }
        if (!rowsByElement.has(row.element)) rowsByElement.set(row.element, message);
        for (const visual of visuals) {
            const key = visual.status === 'available' ? `available:${visual.referenceIndex}` : `not_copied:${visual.sourceKey}`;
            let saved = row.visuals.get(key);
            if (!saved) {
                const body = row.visuals.size === 0 ? row.body : document.createElement('div');
                body.setAttribute('aria-live', 'polite');
                if (row.visuals.size > 0) row.element.append(body);
                saved = { body, source: message, referenceIndex: visual.status === 'available' ? visual.referenceIndex : 0,
                    loading: false, loaded: false, visible: typeof globalThis.IntersectionObserver !== 'function' };
                row.visuals.set(key, saved);
            }
            const target = saved;
            if (visual.status === 'not_copied') {
                target.body.setAttribute('data-public-visual-state', 'not_copied');
                target.body.textContent = 'This visual was not copied into this shared Session.';
            }
            if (visual.status === 'available' && !target.observer && !target.loaded && !target.loading && target.body.childNodes.length === 0) {
                const releaseBody = (): void => {
                    const height = target.body.getBoundingClientRect().height;
                    if (height > 0) target.body.style.minHeight = `${height}px`;
                    target.request?.abort();
                    target.request = undefined;
                    target.dispose?.();
                    target.dispose = undefined;
                    target.loading = false;
                    target.loaded = false;
                    target.body.replaceChildren();
                };
                const open = async (): Promise<void> => {
                    if (target.loading || target.loaded || !target.visible || !current.active || !target.source.loadVisual) return;
                    const request = new AbortController();
                    target.request = request;
                    const isRequested = () => current.active && target.visible && target.request === request && !request.signal.aborted;
                    target.loading = true;
                    target.body.replaceChildren();
                    target.body.textContent = 'Opening visual…';
                    const result = target.result ?? await target.source.loadVisual(target.referenceIndex, request.signal);
                    if (!isRequested()) return;
                    target.result = result;
                    target.loading = false;
                    target.loaded = true;
                    if (result.status !== 'ready') {
                        target.body.textContent = result.status === 'network_error' ? 'This visual could not be reached.'
                            : result.status === 'invalid_content' ? 'This visual could not be opened.' : 'This visual is no longer available in this shared Session.';
                        if (result.status === 'network_error') offerOpen('Try again', true);
                        return;
                    }
                    const { item } = result;
                    const heading = document.createElement('h2');
                    heading.textContent = item.title;
                    const surface = document.createElement('div');
                    target.body.replaceChildren(heading, surface);
                    if (item.snapshot) {
                        const provenance = document.createElement('p');
                        provenance.textContent = `Snapshot · As of ${item.snapshot.asOf}${item.snapshot.provenance.length ? ' · ' + item.snapshot.provenance.map(entry => entry.label).join(' · ') : ''}`;
                        target.body.append(provenance);
                    }
                    if (item.source.kind === 'declarative') {
                        try {
                            const { mountPublicSessionDeclarative } = await import('./publicDeclarativeViewer');
                            if (isRequested()) target.dispose = mountPublicSessionDeclarative(surface, item.source.document);
                        } catch { if (isRequested()) surface.textContent = 'This visual could not be displayed.'; }
                    } else if (item.source.kind === 'hostedHtml') {
                        try { renderArtifactHtmlViewer(surface, item.source.source, item.title, {
                            requestedCapabilities: item.source.requestedCapabilities ?? { network: 'none' },
                            networkOff: result.networkOff,
                        }); }
                        catch { surface.textContent = 'This HTML visual could not be displayed.'; }
                    } else if (item.source.kind === 'widget' && item.source.instance.definition.kind === 'inline') {
                        try {
                            const dispose = await mountPublicWidgetDefinition(surface, item.source.instance.definition.definition, {
                                networkOff: result.networkOff, networkOverride: item.source.instance.networkOverride,
                            });
                            if (isRequested()) target.dispose = dispose;
                            else dispose();
                        } catch { if (isRequested()) surface.textContent = 'This visual could not be displayed.'; }
                    } else {
                        surface.textContent = item.source.kind === 'widget'
                            ? 'This live widget needs an available viewer connection in Happier. The author’s credentials are never used by this public link.'
                            : 'This walkthrough requires the Session’s Changed files view in Happier.';
                    }
                };
                const offerOpen = (label: string, retry = false): void => {
                    const button = document.createElement('button');
                    button.type = 'button'; button.textContent = label;
                    button.setAttribute('aria-label', `${label} attached to message ${message.seq}`);
                    button.addEventListener('click', () => {
                        target.visible = true;
                        if (retry) { target.result = undefined; target.loaded = false; }
                        void open();
                    }, { once: true });
                    target.body.append(button);
                };
                offerOpen('Open visual');
                if (typeof globalThis.IntersectionObserver === 'function') {
                    target.observer = new IntersectionObserver(entries => {
                        const next = entries.some(entry => entry.isIntersecting);
                        if (target.visible === next) return;
                        target.visible = next;
                        if (next) void open();
                        else releaseBody();
                    });
                    target.observer.observe(target.body);
                }
            }
        }
    }
    const elements = [...rowsByElement.entries()]
        .sort(([, left], [, right]) => compareTranscriptMessagesOldestFirst(left, right))
        .map(([element]) => element);
    const children = [head, ...elements];
    if (action) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = 'Load earlier messages';
        button.addEventListener('click', action);
        children.push(button);
    }
    if (options.newerMessagesControl) children.push(options.newerMessagesControl);
    const retained = new Set<Node>(children);
    for (const child of Array.from(root.childNodes)) {
        if (!retained.has(child)) root.removeChild(child);
    }
    for (const [index, child] of children.entries()) {
        const next = root.childNodes[index];
        if (next !== child) root.insertBefore(child, next ?? null);
    }
}

export interface PublicShareViewerRenderOptions {
    delivery?: 'main-origin' | 'isolated-origin';
    newerMessagesControl?: HTMLElement;
    /** Where this Home's app opens, for a viewer that can hand its content over. */
    appUrl?: string;
    /** Opened text as escaped reading HTML, as the app presents it; absent, it shows as written. */
    renderText?: (text: string, document?: Readonly<{ title: string; mime: unknown }>) => string;
    loadArtifactViewer?: (kind: string) => Promise<ArtifactReadOnlyViewerV1> | undefined;
    /** The browser services guest comments use; absent, a link's comments are not offered. */
    review?: Readonly<{ fetch: typeof fetch; origin: string; storage: Pick<Storage, 'getItem' | 'setItem'> | null;
        randomBytes: (length: number) => Uint8Array }>;
}

/** Opened text in the reading column. */
function renderOpenedText(document: Document, text: string, renderText: PublicShareViewerRenderOptions['renderText'],
    source?: Readonly<{ title: string; mime: unknown }>): HTMLElement {
    const element = document.createElement(renderText ? 'div' : 'pre');
    if (renderText) {
        element.setAttribute('data-public-share-prose', '');
        element.innerHTML = renderText(text, source);
    } else {
        element.textContent = text;
    }
    return element;
}

type PublicShareHeader = Readonly<{ head: HTMLElement; slot: HTMLElement; describe: (kind?: string) => void }>;

function renderPublicShareHeader(document: Document, title: HTMLElement, result: Readonly<{ revision?: number; encrypted?: boolean }>): PublicShareHeader {
    // One calm header: product, title and what it is, room for the viewer's one action, and an encryption line
    // only when this link really is end-to-end encrypted.
    const head = document.createElement('header');
    head.setAttribute('data-public-share-head', '');
    const brand = document.createElement('span');
    brand.setAttribute('data-public-share-brand', '');
    brand.textContent = 'Happier';
    const name = document.createElement('div');
    name.setAttribute('data-public-share-title', '');
    const subtitle = document.createElement('p');
    name.append(title, subtitle);
    const slot = document.createElement('div');
    slot.setAttribute('data-public-share-slot', '');
    head.append(brand, name, slot);
    if (result.encrypted) {
        const encryption = document.createElement('span');
        encryption.setAttribute('data-public-share-encryption', '');
        encryption.textContent = 'End-to-end encrypted';
        head.append(encryption);
    }
    const describe = (kind?: string) => {
        // A preview is its own frozen copy: the copy's number isn't the version its owner sees, so only its kind is named.
        subtitle.textContent = kind ?? (result.revision === undefined ? '' : `Revision ${result.revision}`);
    };
    describe();
    return { head, slot, describe };
}

function mountReviewPanel(
    root: HTMLElement,
    head: HTMLElement,
    surface: HTMLElement,
    encrypted: boolean,
    reviewed: PublicShareViewerReview,
    reviewOptions: NonNullable<PublicShareViewerRenderOptions['review']>,
    controller: AbortController,
): ArtifactReadOnlyViewerInputV1['review'] {
    const document = root.ownerDocument;
    const layout = document.createElement('div');
    layout.setAttribute('data-public-share-review', '');
    const panel = document.createElement('aside');
    layout.append(surface, panel);
    root.replaceChildren(head, layout);
    return mountPublicShareReviewPanel(panel, {
        client: createPublicShareReviewClient({
            ...reviewOptions,
            lookupId: reviewed.lookupId,
            guestSecret: reviewed.guestSecret,
            fragmentSecret: reviewed.fragmentSecret,
            consent: reviewed.consent,
            encrypted,
            review: reviewed.open,
        }),
        review: reviewed.open,
        encrypted,
        storage: reviewOptions.storage,
        signal: controller.signal,
    });
}

function appendOpenApp(slot: HTMLElement, appUrl: string | undefined): void {
    if (!appUrl) return;
    const open = slot.ownerDocument.createElement('a');
    open.href = appUrl;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = 'Open Happier';
    slot.append(open);
}

export function renderPublicShareViewer(root: HTMLElement, result: PublicShareViewerResult, action?: () => void, options: PublicShareViewerRenderOptions = {}): void {
    if (result.status !== 'ready' || !result.messages) disposePublicShareViewerContent(root);
    const document = root.ownerDocument;
    const title = document.createElement("h1");
    let content: HTMLElement;
    if (result.status === "ready") {
        title.textContent = result.title;
        if (result.messages) {
            const { head, slot } = renderPublicShareHeader(document, title, result);
            appendOpenApp(slot, options.appUrl);
            renderSessionMessages(root, result.messages, head, action, options);
            return;
        }
        // Guest comments sit beside any Artifact surface (a sheet under it on phones) while the owner keeps them on.
        const reviewed = result.review && result.review.open.commentMode !== 'off' && options.review ? result.review : null;
        const mountReviewedSurface = (surface: HTMLElement) => {
            const controller = new AbortController();
            const presentation: { controller: AbortController; dispose?: () => void } = { controller };
            artifactPresentations.set(root, presentation);
            const header = renderPublicShareHeader(document, title, result);
            const review = mountReviewPanel(root, header.head, surface, result.encrypted === true, reviewed!, options.review!, controller);
            return { controller, presentation, header, review };
        };
        if (result.widgetDefinition) {
            const definition = result.widgetDefinition;
            const surface = document.createElement('div');
            if (reviewed) {
                surface.setAttribute('data-artifact-viewer', '');
                mountReviewedSurface(surface);
            } else {
                root.replaceChildren(title, surface);
            }
            const presentation: { active: boolean; dispose?: () => void } = { active: true };
            widgetPresentations.set(root, presentation);
            surface.textContent = 'Opening visual…';
            void mountPublicWidgetDefinition(surface, definition, { networkOff: result.networkOff }).then(dispose => {
                if (presentation.active) presentation.dispose = dispose;
                else dispose();
            }).catch(() => { if (presentation.active) surface.textContent = 'This visual could not be displayed.'; });
            return;
        }
        if (result.html) {
            if (reviewed && options.review) {
                const surface = document.createElement('div');
                surface.setAttribute('data-artifact-viewer', '');
                try { renderArtifactHtmlViewer(surface, result.html, result.title, { networkOff: result.networkOff }); }
                catch { renderPublicShareViewer(root, { status: 'invalid_content' }); return; }
                mountReviewedSurface(surface);
                return;
            }
            try { renderArtifactHtmlViewer(root, result.html, result.title, { networkOff: result.networkOff }); }
            catch { renderPublicShareViewer(root, { status: 'invalid_content' }); }
            return;
        }
        if (result.artifact) {
            const { kind, header, body } = result.artifact;
            const viewer = options.loadArtifactViewer?.(kind);
            if (viewer) {
                const surface = document.createElement('div');
                surface.setAttribute('data-artifact-viewer', '');
                const opening = document.createElement('p');
                opening.setAttribute('data-public-share-opening', '');
                opening.textContent = 'Opening preview…';
                surface.append(opening);
                let controller: AbortController;
                let presentation: { controller: AbortController; dispose?: () => void };
                let pageHeader: PublicShareHeader;
                let review: ArtifactReadOnlyViewerInputV1['review'];
                if (reviewed && options.review) {
                    ({ controller, presentation, header: pageHeader, review } = mountReviewedSurface(surface));
                } else {
                    controller = new AbortController();
                    presentation = { controller };
                    artifactPresentations.set(root, presentation);
                    pageHeader = renderPublicShareHeader(document, title, result);
                    root.replaceChildren(pageHeader.head, surface);
                }
                const fallback = () => {
                    if (!controller.signal.aborted) renderPublicShareViewer(root, result, action, { ...options, loadArtifactViewer: undefined });
                };
                void viewer.then(module => {
                    if (controller.signal.aborted) return;
                    pageHeader.describe(module.label);
                    surface.replaceChildren();
                    const dispose = module.mount(surface, { title: result.title, header, body,
                        networkOff: result.networkOff ?? false, signal: controller.signal, ...(review ? { review } : {}),
                        page: { headerSlot: pageHeader.slot, ...(options.appUrl ? { appUrl: options.appUrl } : {}) } });
                    if (dispose) presentation.dispose = dispose;
                    else fallback();
                }).catch(fallback);
                return;
            }
        }
        if (result.binary) {
            // Only inert browser-native formats receive their MIME. SVG, HTML and
            // other active documents are download-only, even if opened in a tab.
            const mime = result.binary.mime.toLowerCase();
            const image = /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp))$/u.test(mime);
            const pdf = mime === 'application/pdf' && options.delivery === 'isolated-origin';
            const url = URL.createObjectURL(new Blob([new Uint8Array(result.binary.bytes)], { type: image || pdf ? mime : 'application/octet-stream' }));
            binaryObjectUrls.set(root, url);
            const download = document.createElement('a');
            download.href = url;
            download.download = result.title;
            download.textContent = 'Download file';
            let bodyNodes: HTMLElement[];
            if (image) {
                const preview = document.createElement('img');
                preview.src = url;
                preview.alt = result.title;
                preview.style.cssText = 'max-width:100%;height:auto';
                bodyNodes = [preview, download];
            } else if (pdf) {
                const preview = document.createElement('object');
                preview.type = 'application/pdf';
                preview.data = url;
                preview.setAttribute('aria-label', result.title);
                preview.style.cssText = 'width:100%;height:80vh';
                preview.textContent = 'Download this PDF to open it if your browser cannot preview it.';
                bodyNodes = [preview, download];
            } else {
                const notice = document.createElement('p');
                notice.textContent = 'Download this file to open it.';
                bodyNodes = [notice, download];
            }
            if (reviewed && options.review) {
                const surface = document.createElement('div');
                surface.setAttribute('data-artifact-viewer', '');
                const reading = document.createElement('div');
                reading.setAttribute('data-public-share-reading', '');
                reading.append(...bodyNodes);
                surface.append(reading);
                mountReviewedSurface(surface);
            } else {
                root.replaceChildren(title, ...bodyNodes);
            }
            return;
        }
        content = result.text
            ? renderOpenedText(document, result.text, options.renderText, { title: result.title, mime: result.mime })
            : Object.assign(document.createElement('p'), { textContent: 'This shared content is empty.' });
        if (reviewed && options.review) {
            const surface = document.createElement('div');
            surface.setAttribute('data-artifact-viewer', '');
            const reading = document.createElement('div');
            reading.setAttribute('data-public-share-reading', '');
            reading.append(content);
            surface.append(reading);
            const { controller, presentation, review } = mountReviewedSurface(surface);
            const anchors = createMarkdownReviewAnchorsV1(content, {
                onPick: review?.pick ? (anchor, label) => review.pick?.(anchor, label) : undefined,
                signal: controller.signal,
            });
            review?.connect(anchors);
            presentation.dispose = () => anchors.dispose();
            return;
        }
    } else {
        title.textContent = "Shared content";
        const copy = {
            invalid_link: "This link is incomplete or its key is incorrect. Ask the owner for the full link.",
            unavailable: `${PUBLIC_SHARE_UNAVAILABLE_COPY} Ask the owner for a new one.`,
            invalid_content: "This content could not be opened. Ask the owner for a new link.",
            consent_required: "Opening this link records a visit with the owner. Continue to view the shared content.",
            network_error: "The shared content could not be reached. Try again.",
            rate_limited: "Too many requests. Try again in a moment.",
            metadata_privacy_upgrade_required: "This link is being updated by its owner. Ask them to open Happier, then try this link again.",
        };
        content = document.createElement('p');
        content.textContent = copy[result.status];
    }
    root.replaceChildren(title, content);
    if (action) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = result.status === "consent_required" ? "Continue" : result.status === "ready" ? "Load earlier messages" : "Try again";
        button.addEventListener("click", action, { once: true });
        root.append(button);
    } else if (result.status !== 'ready') {
        const slot = document.createElement('div');
        slot.setAttribute('data-public-share-slot', '');
        appendOpenApp(slot, options.appUrl);
        root.append(slot);
    }
}
