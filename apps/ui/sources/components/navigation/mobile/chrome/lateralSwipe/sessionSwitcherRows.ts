/**
 * What a switcher row shows, read once when the switcher opens.
 *
 * The bar's gesture lives in chrome mounted on every route, so rows are never subscriptions:
 * one imperative read of the store per open, for exactly the rows the switcher will paint
 * (the same reasoning the old lateral readout recorded). Classification is delegated to the
 * canonical owners — `sessionDisplayTitle`, `getSessionStatus`, the retained transcript reader and
 * the draft repository — so a row says exactly what the session list says.
 */

import { readSessionRowPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import { prepareUserTextMessageBody, readableMessageText } from '@/components/sessions/transcript/messageDisplayText';
import type { Message } from '@happier-dev/session-core/messages';

import type { IconName } from '@/components/ui/icons/Icon';
import { readStoredSessionMessagesForAddress } from '@/sync/domains/messages/readStoredSessionMessagesForAddress';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { resolveSessionListRenderableMeaningfulActivityAt } from '@/sync/domains/session/listing/sessionListRenderableSorting';
import type { SessionListRowStateByServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { buildServerScopedSessionKey } from '@/sync/domains/session/navigation/sessionNavigationOrder';
import type { SessionSwitcherEntry, SessionSwitcherSection } from '@/sync/domains/session/navigation/sessionSwitcherOrder';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import type { SessionRecordingVisibility } from '@/sync/domains/session/listing/recordingPrivacy';
import { readSessionRecordingVisibility } from '@/sync/store/sessionRecordingVisibility';
import { getExistingSessionDraftProjection } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import type { SessionListRenderableSession } from '@/sync/domains/session/listing/sessionListRenderable';
import type { Session } from '@/sync/domains/state/storageTypes';
import { projectSessionDisplayNameSource } from '@/sync/store/hooks';
import { sessionDisplayTitle } from '@/utils/sessions/sessionDisplayTitle';
import { getSessionStatus, readUnreadSessionName } from '@/utils/sessions/sessionUtils';
import { formatShortRelativeTimeAt } from '@/utils/time/formatShortRelativeTime';

export type SessionSwitcherRowTone = 'working' | 'attention' | 'failed' | 'offline' | 'quiet';

export type SessionSwitcherRowTarget =
    | Readonly<{ kind: 'session'; sessionId: string; serverId: string | null; tabId: string | null }>
    | Readonly<{ kind: 'tab'; tabId: string }>;

export type SessionSwitcherRow = Readonly<{
    key: string;
    section: SessionSwitcherSection;
    target: SessionSwitcherRowTarget;
    title: string;
    /** Session rows: the agent identity the catalog renders (neutral mark when unknown). */
    agentId: string | null;
    machineId: string | null;
    serverId: string | null;
    /** Non-session tab rows: the destination's icon. */
    icon: IconName | null;
    status: Readonly<{ text: string; tone: SessionSwitcherRowTone }> | null;
    timeLabel: string;
    /** The last thing said in the session, when its transcript is retained on this device. */
    excerpt: string | null;
    /** The person's unsent words in the composer. */
    draft: string | null;
    unavailable: boolean;
}>;

/** An open tab that is not a session, as the workspace owner presents it. */
export type SessionSwitcherTabPresentation = Readonly<{
    tabId: string;
    title: string;
    icon: IconName | null;
    unavailable: boolean;
    session: SessionAddress | null;
    /** Where the tab lives, when its title does not say (`usePhoneWorkspaceTabs`). */
    context?: string | null;
}>;

type RowsState = Readonly<{
    sessions?: Readonly<Record<string, Session>> | null;
    sessionMessages?: Record<string, unknown>;
    sessionListRowsByServerId?: SessionListRowStateByServerId | null;
}>;

/**
 * Session keys are opaque (`sessionAddressKey`: never parse them), so the switcher resolves a key
 * by building keys forward from the addresses this device knows: every session-list row of every
 * Home, plus any extra addresses the caller holds (the current session, the captured list).
 */
type CachedServerAddressIndex = Readonly<{
    serverId: string;
    map: Map<string, SessionAddress>;
}>;

const serverRowsAddressIndexCache = new WeakMap<object, CachedServerAddressIndex>();
const EMPTY_ADDRESS_INDEX: ReadonlyMap<string, SessionAddress> = new Map();

function readCachedServerAddressMap(serverId: string, rows: Record<string, unknown>): Map<string, SessionAddress> {
    const cached = serverRowsAddressIndexCache.get(rows);
    if (cached && cached.serverId === serverId) {
        return cached.map;
    }
    const map = new Map<string, SessionAddress>();
    for (const sessionId of Object.keys(rows)) {
        map.set(buildServerScopedSessionKey(sessionId, serverId), { serverId, sessionId });
    }
    serverRowsAddressIndexCache.set(rows, { serverId, map });
    return map;
}

class LayeredSessionSwitcherAddressIndex implements ReadonlyMap<string, SessionAddress> {
    private readonly layers: readonly ReadonlyMap<string, SessionAddress>[];
    private cachedSize: number | null = null;

    constructor(layers: readonly ReadonlyMap<string, SessionAddress>[]) {
        this.layers = layers;
    }

    get size(): number {
        if (this.cachedSize !== null) return this.cachedSize;
        if (this.layers.length === 0) return (this.cachedSize = 0);
        if (this.layers.length === 1) return (this.cachedSize = this.layers[0]!.size);
        let count = this.layers[0]!.size;
        for (let layerIndex = 1; layerIndex < this.layers.length; layerIndex += 1) {
            const layer = this.layers[layerIndex]!;
            for (const key of layer.keys()) {
                let shadowed = false;
                for (let prev = 0; prev < layerIndex; prev += 1) {
                    if (this.layers[prev]!.has(key)) {
                        shadowed = true;
                        break;
                    }
                }
                if (!shadowed) count += 1;
            }
        }
        this.cachedSize = count;
        return count;
    }

    has(key: string): boolean {
        for (let i = this.layers.length - 1; i >= 0; i -= 1) {
            if (this.layers[i]!.has(key)) return true;
        }
        return false;
    }

    get(key: string): SessionAddress | undefined {
        for (let i = this.layers.length - 1; i >= 0; i -= 1) {
            const value = this.layers[i]!.get(key);
            if (value !== undefined) return value;
        }
        return undefined;
    }

    *entries(): MapIterator<[string, SessionAddress]> {
        if (this.layers.length === 1) {
            yield* this.layers[0]!.entries();
            return;
        }
        const seen = new Set<string>();
        for (let layerIndex = 0; layerIndex < this.layers.length; layerIndex += 1) {
            const layer = this.layers[layerIndex]!;
            for (const [key, value] of layer.entries()) {
                if (seen.has(key)) continue;
                seen.add(key);
                let resolved = value;
                for (let later = this.layers.length - 1; later > layerIndex; later -= 1) {
                    const override = this.layers[later]!.get(key);
                    if (override !== undefined) {
                        resolved = override;
                        break;
                    }
                }
                yield [key, resolved];
            }
        }
    }

    *keys(): MapIterator<string> {
        for (const [key] of this.entries()) yield key;
    }

    *values(): MapIterator<SessionAddress> {
        for (const [, value] of this.entries()) yield value;
    }

    [Symbol.iterator](): MapIterator<[string, SessionAddress]> {
        return this.entries();
    }

    forEach(callbackfn: (value: SessionAddress, key: string, map: ReadonlyMap<string, SessionAddress>) => void, thisArg?: unknown): void {
        for (const [key, value] of this.entries()) {
            callbackfn.call(thisArg, value, key, this);
        }
    }
}

export function buildSessionSwitcherAddressIndex(
    state: RowsState,
    extra: readonly SessionAddress[],
): ReadonlyMap<string, SessionAddress> {
    const layers: ReadonlyMap<string, SessionAddress>[] = [];
    const rowsByServer = state.sessionListRowsByServerId;
    if (rowsByServer) {
        for (const serverId in rowsByServer) {
            if (!Object.prototype.hasOwnProperty.call(rowsByServer, serverId)) continue;
            const rows = rowsByServer[serverId];
            if (!rows || typeof rows !== "object") continue;
            const serverMap = readCachedServerAddressMap(serverId, rows as Record<string, unknown>);
            if (serverMap.size > 0) layers.push(serverMap);
        }
    }
    if (extra.length > 0) {
        const extraMap = new Map<string, SessionAddress>();
        for (let i = 0; i < extra.length; i += 1) {
            const address = extra[i]!;
            extraMap.set(buildServerScopedSessionKey(address.sessionId, address.serverId), address);
        }
        if (extraMap.size > 0) layers.push(extraMap);
    }
    if (layers.length === 0) return EMPTY_ADDRESS_INDEX;
    if (layers.length === 1) return layers[0]!;
    return new LayeredSessionSwitcherAddressIndex(layers);
}

function readSession(state: RowsState, address: SessionAddress): Readonly<{ record: Session | SessionListRenderableSession; hydrated?: Session }> | null {
    const row = state.sessionListRowsByServerId?.[address.serverId]?.[address.sessionId];
    if (row) return { record: row };
    const live = state.sessions?.[address.sessionId];
    // A bare-id record from another Home must not stand in for this one.
    if (live && (live.serverId === undefined || live.serverId === address.serverId)) return { record: live, hydrated: live };
    return null;
}

function toneOf(status: Pick<ReturnType<typeof getSessionStatus>, 'bucket' | 'tone'>): SessionSwitcherRowTone {
    if (status.tone === 'danger') return 'failed';
    if (status.tone === 'attention') return 'attention';
    if (status.bucket === 'working') return 'working';
    if (status.bucket === 'offline') return 'offline';
    return 'quiet';
}

function readExcerpt(state: RowsState, address: SessionAddress): string | null {
    const messages = readStoredSessionMessagesForAddress(state as never, address) as ReadonlyArray<Message | undefined>;
    // The last thing said, by either side; tool calls are not "said".
    for (let index = messages.length - 1, seen = 0; index >= 0 && seen < 8; index -= 1, seen += 1) {
        const message = messages[index];
        const said = message?.kind === 'user-text' ? prepareUserTextMessageBody(message).text
            : message?.kind === 'agent-text' ? readableMessageText(message.text) : null;
        const text = said?.replace(/\s+/g, ' ').trim();
        if (text) return text;
    }
    return null;
}

export function readSessionSwitcherRows(params: Readonly<{
    entries: readonly SessionSwitcherEntry[];
    state: RowsState;
    addressByKey: ReadonlyMap<string, SessionAddress>;
    tabsById: ReadonlyMap<string, SessionSwitcherTabPresentation>;
    draftScope: ServerAccountScope | null;
    nowMs: number;
    isSessionVisible?: SessionRecordingVisibility;
}>): SessionSwitcherRow[] {
    const rows: SessionSwitcherRow[] = [];
    const isSessionVisible = params.isSessionVisible ?? readSessionRecordingVisibility();
    for (const entry of params.entries) {
        const tab = entry.tabId ? params.tabsById.get(entry.tabId) ?? null : null;
        const address = entry.sessionKey ? params.addressByKey.get(entry.sessionKey) ?? tab?.session ?? null : tab?.session ?? null;
        if (address) {
            if (!isSessionVisible(address)) continue;
            const source = readSession(params.state, address);
            const session = source?.record;
            const status = session ? getSessionStatus(session as never, params.nowMs) : null;
            const activityAt = session ? resolveSessionListRenderableMeaningfulActivityAt(session) : 0;
            const draft = params.draftScope && params.draftScope.serverId === address.serverId
                ? getExistingSessionDraftProjection(params.draftScope, address.sessionId)
                : null;
            rows.push({
                key: entry.key,
                section: entry.section,
                target: { kind: 'session', sessionId: address.sessionId, serverId: address.serverId, tabId: entry.tabId },
                title: source
                    ? sessionDisplayTitle(projectSessionDisplayNameSource(source.record, address.serverId, source.hydrated), address.serverId)
                    : tab?.title ?? readUnreadSessionName(),
                agentId: session ? readSessionRowPresentationAgentId(session) : null,
                machineId: session ? resolveSessionMachineId(session.metadata as never) : null,
                serverId: address.serverId,
                icon: null,
                status: status && status.shouldShowStatus ? { text: status.statusText, tone: toneOf(status) } : null,
                timeLabel: activityAt > 0 ? formatShortRelativeTimeAt(activityAt, params.nowMs) : '',
                excerpt: readExcerpt(params.state, address),
                draft: draft?.listed && draft.preview ? draft.preview : null,
                unavailable: tab?.unavailable ?? false,
            });
            continue;
        }
        if (!tab || !entry.tabId) continue;
        rows.push({
            key: entry.key,
            section: entry.section,
            target: { kind: 'tab', tabId: entry.tabId },
            title: tab.title,
            agentId: null,
            machineId: null,
            serverId: null,
            icon: tab.icon,
            status: tab.context ? { text: tab.context, tone: tab.unavailable ? 'offline' : 'quiet' } : null,
            timeLabel: '',
            excerpt: null,
            draft: null,
            unavailable: tab.unavailable,
        });
    }
    return rows;
}
