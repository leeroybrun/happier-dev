import { describe, expect, it, vi } from 'vitest';

import { createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { t } from '@/text';
import { buildVoiceTranscriptHistorySessionMetadata } from '@/voice/persistence/voiceTranscriptHistorySession';

import { resolveSessionViewExternalControlFooter } from './resolveSessionViewExternalControlFooter';
import { resolveSessionViewRuntimeDisplayState } from './resolveSessionViewRuntimeDisplayState';

type RuntimeInput = Parameters<typeof resolveSessionViewRuntimeDisplayState>[0];

// The external control row's Importing state, from the reader's own request before the daemon publishes an
// operation: the one fact both the row and the not-resumable notice read (C7).
const importingFooter = resolveSessionViewExternalControlFooter({
    externalSessionLink: { machineId: 'machine-1' },
    externalSessionRuntimePresentation: null,
    externalSessionIdentity: { agentLabel: 'Muse', machineLabel: 'NLDW4' },
    takeoverRequired: true,
    materializeNeeded: true,
    hasWriteAccess: true,
    externalSessionRuntime: { status: null },
    externalSessionTakeover: {
        takeoverInFlight: null,
        takeoverPreflightInFlight: false,
        requestTakeoverPreflight: vi.fn(),
    },
    externalSessionMaterialize: { materializeInFlight: true, requestMaterialize: vi.fn() },
    isHiddenSystemSessionSession: false,
});

function resolveRuntime(overrides: Partial<RuntimeInput>) {
    return resolveSessionViewRuntimeDisplayState({
        session: createSessionFixture({ id: `runtime-display-${Math.random()}`, active: false }),
        isSessionActive: false,
        isResumable: false,
        isMachineReachable: true,
        machineReachability: 'reachable',
        allowInputWhileInactive: false,
        externalOperationBlocksNewOperation: false,
        externalControlFooter: null,
        providerName: 'Muse',
        machineName: 'NLDW4',
        machineAccessRemoved: false,
        machineListing: 'listed',
        ...overrides,
    });
}

function resolveNotice(overrides: Partial<RuntimeInput>) {
    return resolveRuntime(overrides).bottomNotice;
}

describe('resolveSessionViewRuntimeDisplayState not-resumable notice', () => {
    it('updates the displayed launch state when metadata changes before activity changes', () => {
        const session = createSessionFixture({ id: 'launch-runtime-display', active: false,
            metadata: { path: '/repo', host: 'host', lifecycleState: 'running' } });
        const opening = resolveRuntime({ session, isResumable: true });
        expect(opening.inactiveUi.inactiveStatusTextKey).toBe('session.inactiveResumable');
        const startingSession = { ...session, metadata: { path: '/repo', host: 'host', lifecycleState: 'starting' } };
        const starting = resolveRuntime({ session: startingSession, isResumable: true });
        expect(starting.inactiveUi.inactiveStatusTextKey).toBe('newSession.startingSession');
        expect(starting.bottomNotice).toBeNull();
        const offline = resolveRuntime({ session: startingSession, isResumable: true,
            isMachineReachable: false, machineReachability: 'unreachable' });
        expect(offline.bottomNotice).toMatchObject({ title: t('session.machineOfflineNoticeTitle') });
        expect(resolveRuntime({ session, isResumable: true }).inactiveUi.inactiveStatusTextKey)
            .toBe('session.inactiveResumable');
    });

    it('says that Voice ended under a kept Voice conversation, instead of asking an Agent to restore it', () => {
        const kept = { id: 'voice-history-display', active: false };
        const metadata = { path: '/repo', host: 'host' };
        expect(resolveNotice({ session: createSessionFixture({ ...kept, metadata: { ...metadata, ...buildVoiceTranscriptHistorySessionMetadata() } }) }))
            .toEqual({ title: t('voicePresence.ended'), body: '' });
        // A Session with split details says only in the owner's part that it is a Voice conversation.
        expect(resolveNotice({ session: createSessionFixture({ ...kept, metadata, metadataLayoutVersion: 1,
            ownerMetadataView: { ...metadata, ...buildVoiceTranscriptHistorySessionMetadata() } }) }))
            .toEqual({ title: t('voicePresence.ended'), body: '' });
        expect(resolveNotice({ session: createSessionFixture({ ...kept, metadata }) }))
            .toMatchObject({ title: t('session.inactiveNotResumableNoticeTitle') });
    });

    it('shows the shared access-withdrawal reason in the existing transcript notice', () => {
        const session = createSessionFixture({
            id: 'withdrawn-runtime-display', active: false,
            metadata: { path: '/repo', host: 'host', lifecycleState: 'stopped', lifecycleStateReason: 'machine_access_withdrawn' },
        });
        // One message per state: the title names it, the body says which Machine, by name.
        expect(resolveNotice({ session, machineAccessRemoved: true })).toEqual({
            title: t('session.accessWithdrawn'), body: t('session.accessWithdrawnBody', { machine: 'NLDW4' }),
        });
        expect(t('session.accessWithdrawnBody', { machine: 'NLDW4' })).toContain('NLDW4');
        expect(resolveNotice({ session: { ...session, metadata: { ...session.metadata!, lifecycleStateReason: undefined } } }))
            .not.toEqual(expect.objectContaining({ title: t('session.accessWithdrawn') }));
    });

    it('uses the Home lifecycle reason when a deleted Machine can no longer publish', () => {
        const session = createSessionFixture({ active: false, lifecycleStateReason: 'machine_deleted' });
        expect(resolveNotice({ session, isMachineReachable: false, machineReachability: 'unreachable' }))
            .toEqual(expect.objectContaining({ title: 'Machine deleted' }));
    });

    it.each(['OpenCode', 'Muse'])('says that the computer is gone, not that %s lacks support, when no end was recorded', (providerName) => {
        const session = createSessionFixture({ id: 'gone-computer', active: false });
        expect(resolveNotice({ session, providerName, machineListing: 'missing', machineReachability: 'unknown' })).toEqual({
            title: t('session.inactiveNotResumableNoticeTitle'), body: t('session.machineNoLongerAvailable') });
        // While the list is still being read nothing is known to be wrong yet.
        expect(resolveNotice({ session, providerName, machineListing: 'unread', machineReachability: 'unknown' })).toBeNull();
        // Access is back: only then is the Agent's own support the reason.
        expect(resolveNotice({ session, providerName })?.body)
            .toBe(t('session.inactiveNotResumableNoticeBody', { provider: providerName }));
    });

    it('names removed access, not missing Agent support, when only the Home could record the end', () => {
        const session = createSessionFixture({ active: false, lifecycleStateReason: 'machine_access_withdrawn' });
        expect(resolveNotice({ session, isResumable: false, machineAccessRemoved: true })).toEqual({
            title: t('session.accessWithdrawn'), body: t('session.accessWithdrawnBody', { machine: 'NLDW4' }),
        });
        // Access is back: the record alone says nothing any more, and the message box is there.
        const back = resolveRuntime({ session, isResumable: true, machineAccessRemoved: false });
        expect(back.bottomNotice).toBeNull();
        expect(back.inactiveUi).toMatchObject({ shouldShowInput: true, inactiveStatusTextKey: 'session.inactiveResumable' });
    });

    it('reads the deletion reason only from the Home lifecycle projection', () => {
        const session = createSessionFixture({ active: false,
            metadata: { path: '/repo', host: 'host', lifecycleState: 'stopped', lifecycleStateReason: 'machine_deleted' },
        });
        expect(resolveNotice({ session })).toEqual(expect.objectContaining({
            title: t('session.inactiveNotResumableNoticeTitle'),
        }));
        expect(resolveNotice({ session: { ...session, metadata: null, lifecycleStateReason: 'machine_deleted' } }))
            .toEqual(expect.objectContaining({ title: t('session.machineDeleted') }));
    });

    it('shows the Embed read-only notice while an active Session has an open question', () => {
        const session = createSessionFixture({ active: true, pendingUserActionRequestCount: 1,
            access: createSessionAccessFixture('view', { approveRuntimePermissions: true }) });
        expect(resolveNotice({ session, isSessionActive: true, embeddedReadOnlyNotice: 'readOnly' }))
            .toEqual({ title: t('session.sharing.viewOnlyMode'), body: '' });
    });

    it('says a stopped Session can only be read, to a person who can read but not write in it', () => {
        const withAccess = (accessLevel: 'view' | 'edit'): ReturnType<typeof createSessionFixture> => createSessionFixture({
            active: false,
            accessLevel,
            access: createSessionAccessFixture(accessLevel, { approveRuntimePermissions: false }),
        });
        // A recipient holds no owner facts, so whether the Session can resume is unknown to them.
        const reader = resolveRuntime({ session: withAccess('view'), isResumable: null });
        expect(reader.inactiveUi.shouldShowInput).toBe(false);
        expect(reader.bottomNotice).toEqual({ title: t('session.sharing.viewOnlyMode'), body: '' });
        expect(resolveNotice({ session: withAccess('edit'), isResumable: null })).toBeNull();
    });

    it('yields to the external control row whenever that row speaks the way forward', () => {
        expect(importingFooter).not.toBeNull();
        expect(resolveNotice({ externalControlFooter: importingFooter })).toBeNull();
    });

    it('yields to a pending operation card even when the row is withheld', () => {
        expect(resolveNotice({ externalOperationBlocksNewOperation: true })).toBeNull();
    });

    it('speaks alone when neither the row nor an operation offers a way forward', () => {
        expect(resolveNotice({})).not.toBeNull();
    });
});
