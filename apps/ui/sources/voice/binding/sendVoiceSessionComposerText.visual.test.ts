import { afterEach, expect, it, vi } from 'vitest';

import type { VoiceMediaInput } from '@happier-dev/protocol/voice/voiceVisualFeatureContract';
import { createSessionFixture } from '@/dev/testkit';
import { getStorage } from '@/sync/domains/state/storage';
import type { VoiceAdapterController } from '@/voice/session/types';
import {
    beginVoiceSessionRuntimePreparation,
    resetVoiceSessionStoreForTests,
    setVoiceSessionSnapshot,
} from '@/voice/session/voiceSessionStore';

import { createVoiceSessionBindingStore } from './voiceConversationBindingStore';
import { sendVoiceSessionComposerText } from './sendVoiceSessionComposerText';

const accountScope = { serverId: 'home', accountId: 'requester' };
const connected = {
    adapterId: 'local_conversation', sessionId: 'voice-home', status: 'connected', mode: 'idle', canStop: true,
} as const;

afterEach(() => resetVoiceSessionStoreForTests());

it('sends typed words when a shared Browser picture is unavailable, and attaches an available shared picture', async () => {
    const preparation = beginVoiceSessionRuntimePreparation({ ...connected, status: 'connecting' },
        { accountScope, conversationScope: null });
    const feature = await preparation.visualFeature;
    if (!feature?.available) throw new Error('Expected the installed visual feature');
    preparation.adopt(connected);
    const binding = {
        adapterId: connected.adapterId, controlSessionId: connected.sessionId, conversationSessionId: 'conversation',
        conversationSessionAddress: { serverId: 'home', sessionId: 'conversation' },
        transcriptMode: 'native_session', targetSessionAddress: null, updatedAt: 1,
    } as const;
    getStorage().getState().applySessions([createSessionFixture({ id: 'conversation', serverId: 'home' })]);
    const store = createVoiceSessionBindingStore();
    store.getState().bind(binding);
    setVoiceSessionSnapshot(connected, binding);

    // The provider and the durable inbox are the boundaries; the picture path between them is real.
    const turns: { text: string; media?: VoiceMediaInput }[] = [];
    const adapter = {
        id: connected.adapterId,
        resolveVisualTurn: () => ({ nativeDestination: 'Voice' }),
        prepareTextTurn: (turn: Parameters<NonNullable<VoiceAdapterController['prepareTextTurn']>>[0]) =>
            async (dispatch: Readonly<{ onAccepted(): Promise<void> }>) => {
                turns.push({ text: turn.text, media: turn.media?.input });
                await dispatch.onAccepted();
            },
    } as unknown as VoiceAdapterController;
    const pendingPort = {
        enqueuePendingMessage: vi.fn(async ({ localId }: { localId: string }) => ({ localId, accepted: true, externalHandoffClaimed: true })),
        blockPendingDelivery: vi.fn(async () => {}),
        markPendingDeliveryHandled: vi.fn(async () => {}),
    } as unknown as NonNullable<Parameters<typeof sendVoiceSessionComposerText>[0]['pendingPort']>;
    const type = (text: string) => sendVoiceSessionComposerText({
        conversationSessionId: 'conversation', text, store, getAdapter: () => adapter, pendingPort,
        visualObservation: { accountScope, label: 'Shared picture' },
    });

    const accountLifetime = { scope: accountScope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
    const surface = new AbortController();
    const row = { key: 'tab', browserSessionId: 'browser', viewId: 'tab', navigationGeneration: 3,
        url: null, title: 'Tab', platform: 'web' as const };
    const picker = feature.mountVoiceBrowserPicker({
        machineId: 'machine', accountLifetime, processingDestination: 'Voice',
        listViews: () => [row], readView: key => key === row.key ? row : null,
    }, surface.signal);
    expect(picker?.disclose({ key: row.key, access: 'see' })?.share()).toBe(true);
    try {
        const observation = feature.readSharedObservation('Shared picture');
        expect(observation).toBeTruthy();
        await expect(type('What is in this tab?')).resolves.toMatchObject({ ok: true, disposition: 'settled' });
        expect(turns).toEqual([{ text: 'What is in this tab?' }]);
        expect(feature.readSharedObservation('Shared picture')).toBeTruthy();
    } finally {
        surface.abort();
    }

    const shared = await feature.reviewComputerShare({
        source: { machineId: 'machine', target: { kind: 'display', displayId: 'display' }, provider: 'cua' },
        access: 'see', processingDestination: 'Voice',
    }, { sourceId: 'screen', signal: new AbortController().signal, accountLifetime }).share();
    if (!('marks' in shared)) throw new Error('Expected the Computer selection');
    const picture = { id: 'held', image: { width: 2, height: 1, scale: 1 }, uri: 'data:image/png;base64,AQID' };
    shared.marks.present(picture);
    shared.marks.update(picture, 'person', [
        { id: 'box', kind: 'rectangle', color: 'red', size: 'm', rect: { x: 0, y: 0, width: 1, height: 1 } },
    ]);
    await expect(type('What did I mark?')).resolves.toMatchObject({ ok: true, disposition: 'settled' });
    expect(turns[1]?.media).toEqual(expect.objectContaining({ text: 'What did I mark?', parts: [
        expect.objectContaining({ kind: 'image', captureId: 'held', marks: expect.objectContaining({
            marks: [expect.objectContaining({ id: 'box' })],
        }) }),
    ] }));

    feature.stopSharing();
    await type('And now?');
    expect(turns).toHaveLength(3);
    expect(turns[2]).toEqual({ text: 'And now?' });
});
