/// <reference lib="dom" />

import { disposePublicShareViewerContent, loadPublicShareViewerContent, renderPublicShareViewer, type PublicSessionOpenedMessage, type PublicShareViewerRenderOptions } from "./publicShareViewerClient";
import { readPublicShareGuestSecret } from "./publicShareReviewClient";
import { loadArtifactViewer } from 'happier:public-artifact-viewers';
import { renderPublicTextHtml } from '../../../../../../ui/sources/components/artifacts/publicTextHtml';

const root = document.getElementById("public-share-viewer");
if (root) {
    let storage: Storage | null = null;
    try { storage = globalThis.localStorage; } catch { /* Blocked storage: each visit is a new guest. */ }
    const randomBytes = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));
    // Only the trusted shell's origin owner can admit native inline PDF. Missing
    // or malformed delivery metadata keeps active files download-only.
    const renderOptions: PublicShareViewerRenderOptions = {
        delivery: root.getAttribute('data-public-share-delivery') === 'isolated-origin' ? 'isolated-origin' : 'main-origin',
        appUrl: root.getAttribute('data-public-share-app') ?? undefined,
        loadArtifactViewer,
        renderText: renderPublicTextHtml,
        review: { fetch: globalThis.fetch.bind(globalThis), origin: location.origin, storage, randomBytes },
    };
    const guestSecret = (lookupId: string) => readPublicShareGuestSecret(storage, lookupId, randomBytes);
    let consent = false;
    let text = "";
    let messages: readonly PublicSessionOpenedMessage[] = [];
    let token: string | null = null;
    let current: Extract<Awaited<ReturnType<typeof loadPublicShareViewerContent>>, { status: "ready" }> | null = null;
    let paging = false;
    let newerMessagesControl: HTMLElement | undefined;
    const createNewerMessagesControl = () => {
        const control = document.createElement("div");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Show newer messages";
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        button.addEventListener("click", () => { void showNewerMessages(button, status); });
        control.append(button, status);
        return control;
    };
    const paint = (result: NonNullable<typeof current>) => {
        const beforeSeq = result.nextBeforeSeq;
        if (result.messages && token) newerMessagesControl ??= createNewerMessagesControl();
        renderPublicShareViewer(root, result, beforeSeq === null ? undefined : () => { void load(beforeSeq); }, {
            ...renderOptions, newerMessagesControl,
        });
    };
    const load = async (beforeSeq?: number): Promise<void> => {
        if (beforeSeq !== undefined) {
            if (paging) return;
            paging = true;
        }
        const fragment = location.hash;
        const result = await loadPublicShareViewerContent({ location, fetch: globalThis.fetch.bind(globalThis), consent, beforeSeq, messagesAccessToken: token, guestSecret });
        if (location.hash !== fragment) return;
        paging = false;
        const canRetry = result.status === "network_error" || result.status === "rate_limited";
        if (result.status === "ready") {
            token = result.messagesAccessToken ?? token;
            if (result.messages) {
                const byId = new Map((beforeSeq === undefined ? [] : messages).map(message => [message.id, message]));
                for (const message of result.messages) byId.set(message.id, message);
                messages = [...byId.values()].sort((left, right) => left.seq - right.seq);
                current = {
                    status: result.status,
                    title: result.title,
                    encrypted: result.encrypted,
                    text: "",
                    messages,
                    nextBeforeSeq: result.nextBeforeSeq,
                    messagesAccessToken: result.messagesAccessToken,
                };
            } else {
                text = beforeSeq === undefined ? result.text : [result.text, text].filter(Boolean).join("\n\n");
                current = { ...result, text };
            }
            paint(current);
        } else if (canRetry && current && beforeSeq !== undefined) {
            paint(current);
            const notice = root.ownerDocument.createElement("p");
            notice.textContent = result.status === "rate_limited"
                ? "Too many requests for earlier messages. Try again in a moment."
                : "Earlier messages could not be reached. Try again.";
            root.append(notice);
        } else {
            renderPublicShareViewer(root, result, result.status === "consent_required" ? () => { consent = true; void load(); }
                : canRetry ? () => { void load(beforeSeq); } : undefined, renderOptions);
        }
    };
    const showNewerMessages = async (newerButton: HTMLButtonElement, newerStatus: HTMLParagraphElement): Promise<void> => {
        if (paging || !current?.messages || !token) return;
        paging = true;
        newerButton.setAttribute("aria-disabled", "true");
        newerStatus.textContent = "";
        const fragment = location.hash;
        const newestSeq = messages.at(-1)?.seq ?? 0;
        const newer = new Map<string, PublicSessionOpenedMessage>();
        let beforeSeq: number | undefined;
        try {
            do {
                const result = await loadPublicShareViewerContent({ location, fetch: globalThis.fetch.bind(globalThis), consent, beforeSeq, messagesAccessToken: token, guestSecret });
                if (location.hash !== fragment) return;
                if (result.status !== "ready") {
                    if (result.status === "network_error" || result.status === "rate_limited") {
                        newerStatus.textContent = result.status === "network_error" ? "Newer messages could not be reached. Try again."
                            : "Too many requests for newer messages. Try again in a moment.";
                    } else {
                        current = null;
                        renderPublicShareViewer(root, result, undefined, renderOptions);
                    }
                    return;
                }
                for (const message of result.messages ?? []) {
                    if (message.seq > newestSeq) newer.set(message.id, message);
                }
                // Commit only once all pages above the visible high-water mark have arrived.
                beforeSeq = result.nextBeforeSeq !== null && result.nextBeforeSeq > newestSeq ? result.nextBeforeSeq : undefined;
                token = result.messagesAccessToken ?? token;
            } while (beforeSeq !== undefined);
            if (!newer.size) {
                newerStatus.textContent = "No newer messages.";
                return;
            }
            const { scrollX, scrollY } = globalThis;
            messages = [...messages, ...[...newer.values()].sort((left, right) => left.seq - right.seq)];
            current = { ...current, messages };
            paint(current);
            if (globalThis.scrollX !== scrollX || globalThis.scrollY !== scrollY) globalThis.scrollTo(scrollX, scrollY);
        } finally {
            if (location.hash === fragment) {
                paging = false;
                newerButton.setAttribute("aria-disabled", "false");
            }
        }
    };
    globalThis.addEventListener("hashchange", () => {
        disposePublicShareViewerContent(root);
        consent = false;
        text = "";
        messages = [];
        token = null;
        current = null;
        paging = false;
        newerMessagesControl = undefined;
        root.textContent = "Opening shared content…";
        void load();
    });
    void load();
}
