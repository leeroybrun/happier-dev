import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionPermissionMode } from '@happier-dev/protocol/sessions/metadata/sessionPermissionModes';
import { APPROVAL_PROFILE_ARTIFACT_KIND_V1 as PROFILE_KIND } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SessionPersonChoicesV1Schema } from '@happier-dev/protocol/sessions/control/sessionPersonChoicesV1';

import { createHydratedPlainMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { settingsParse } from '@/sync/domains/settings/settings';
import { storage } from '@/sync/domains/state/storage';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';

// The Home's two answers: the person's saved Settings, and the call to their Session on the other computer.
const home = vi.hoisted(() => ({ version: 1, off: [] as string[], calls: [] as { sessionId: string; method: string; payload: unknown }[],
    reachable: true, approvalOff: false, hold: null as Promise<void> | null }));
vi.mock('@/sync/ops/actions/actionAccountContext', () => ({
    captureLazyActionAccountContext: async () => ({ accountId: 'alice', accountLifetime: lifetime(), assertCurrent: () => {}, readArtifactContents: async ([id]: string[]) => [{
        status: 'fulfilled', value: { artifactId: id, access: 'owner', revision: { headerVersion: 1, bodyVersion: 1 },
            header: { kind: PROFILE_KIND, name: 'Saved profile' },
            body: JSON.stringify({ kind: PROFILE_KIND, profile: { name: 'Saved profile', description: 'Private description',
                actions: { 'session.fork': { enabled: !home.approvalOff } } } }) },
    }], dispose: () => {}, readRawSettingsSnapshot: async () => ({ version: home.version,
        raw: { actionsSettingsV1: { v: 1, actions: Object.fromEntries(home.off.map(id => [id, { enabled: false, disabledSurfaces: [], approvalRequiredSurfaces: [] }])),
            machineApprovalProfiles: { 'own-computer': 'careful' } } } }) }),
}));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc', () => ({
    sessionRpcWithServerAccountScope: async ({ sessionId, method, payload }: { sessionId: string; method: string; payload: unknown }) => {
        home.calls.push({ sessionId, method, payload });
        await home.hold;
        if (!home.reachable) throw new Error('unreachable');
        return { ok: true };
    },
}));

const { observeActionChoicesElsewhere, tellSessionElsewhere } = await import('./tellSessionsElsewhere');

const access = { custodian: { accountId: 'bob', displayName: 'Bob' }, role: 'use', resourceMode: 'plain', accessState: 'ready', sessionStart: 'scoped' } as const;
let serverNumber = 0;
let serverId = '';
const lifetime = (): ServerAccountScopeLifetime => ({ scope: { serverId, accountId: 'alice' }, isCurrent: () => true, onRetire: () => ({ dispose() {} }) });

function put(sessionId: string, over: { mode?: SessionPermissionMode; at?: number; active?: boolean; role?: 'owner' | 'recipient'; encryptionMode?: 'e2ee' | 'plain'; machineId?: string; approvalProfileId?: string } = {}) {
    const metadata = { path: '/repo', host: 'host', machineId: over.machineId ?? 'machine-bob',
        ...(over.approvalProfileId ? { approvalProfileId: over.approvalProfileId } : {}),
        ...(over.mode ? { permissionMode: over.mode, permissionModeUpdatedAt: over.at ?? 10 } : {}) };
    storage.setState(state => ({ sessions: { ...state.sessions, [sessionId]: { ...createSessionFixture({ id: sessionId, metadata }), serverId,
        active: over.active ?? true, encryptionMode: over.encryptionMode ?? 'e2ee', metadataLayoutVersion: 1, ownerMetadataView: metadata,
        access: over.role === 'recipient' ? { role: 'recipient' } : { role: 'owner' } } as never } }));
}
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
const sent = () => home.calls.map(call => {
    expect(call.method).toBe(SESSION_RPC_METHODS.SESSION_PERSON_CHOICES_FOLLOW_V1);
    return SessionPersonChoicesV1Schema.parse(call.payload);
});
const saveSettings = () => storage.setState({ settings: settingsParse({}), settingsVersion: home.version });

beforeEach(() => {
    serverNumber += 1;
    serverId = `server-${serverNumber}`;
    Object.assign(home, { version: 1, off: [], calls: [], reachable: true, hold: null, approvalOff: false });
    storage.setState({ sessions: {}, machineListByServerId: { [serverId]: [
        createHydratedPlainMachineFixture({ id: 'machine-bob', accountId: 'bob', machine: { access } }),
        createHydratedPlainMachineFixture({ id: 'machine-own', accountId: 'alice' }),
    ] } });
});

describe('what a person chooses reaches their Sessions on somebody else\'s computer', () => {
    it('tells the saved permission mode and the saved Off and Ask choices', async () => {
        put('session', { mode: 'yolo' });
        home.off = ['session.fork'];
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        expect(sent()).toMatchObject([{ sessionId: 'session', permissionMode: { mode: 'yolo', updatedAt: 10 },
            actionChoices: { settingsVersion: 1, settings: { actions: { 'session.fork': { enabled: false } } } } }]);
        expect(JSON.stringify(home.calls)).not.toContain('own-computer');
        // The next message repeats the mode, for a Session that started again, but not choices that computer has.
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        expect(sent()[1]).toEqual({ v: 1, sessionId: 'session', permissionMode: { mode: 'yolo', updatedAt: 10 } });
    });

    it.each([
        ['on their own computer', { machineId: 'machine-own' }],
        ['that somebody else owns', { role: 'recipient' }],
        ['that the Home can read', { encryptionMode: 'plain' }],
    ] as const)('tells nothing to a Session %s', async (_name, over) => {
        put('session', { mode: 'yolo', ...over });
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        expect(home.calls).toEqual([]);
    });

    it('waits for a stopped Session to run, and brings a change made meanwhile', async () => {
        put('session', { mode: 'yolo', active: false });
        tellSessionElsewhere(lifetime(), 'session');
        put('session', { mode: 'read-only', at: 20, active: false });
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        expect(home.calls).toEqual([]);
        put('session', { mode: 'read-only', at: 20 });
        await settle();
        expect(sent()).toMatchObject([{ permissionMode: { mode: 'read-only', updatedAt: 20 } }]);
        put('session', { mode: 'read-only', at: 20 });
        await settle();
        expect(home.calls).toHaveLength(1);
    });

    it('sends a saved Approval Profile edit only to the running Session', async () => {
        const approvalProfileId = 'c0d0eac2-f285-4bed-be8d-fc029ace3456';
        put('session', { active: false, approvalProfileId });
        const stop = observeActionChoicesElsewhere(lifetime());
        try {
            home.approvalOff = true;
            publishHomeAccountChange(serverId, [approvalProfileId], { changeKinds: ['artifact'], artifactKinds: [PROFILE_KIND] });
            await settle();
            expect(home.calls).toEqual([]);
            put('session', { approvalProfileId });
            await settle();
            expect(home.calls).toEqual([]);

            home.approvalOff = false;
            publishHomeAccountChange(serverId, [approvalProfileId], { changeKinds: ['artifact'], artifactKinds: [PROFILE_KIND] });
            await settle();
            expect(sent()).toMatchObject([{ sessionId: 'session', approvalProfile: {
                id: approvalProfileId, actions: { 'session.fork': { enabled: true } },
            } }]);
            expect(JSON.stringify(home.calls)).not.toContain('Private description');
        } finally { stop(); }
    });

    it('brings a change made while it was telling', async () => {
        let release = () => {};
        home.hold = new Promise(resolve => { release = resolve; });
        put('session', { mode: 'yolo' });
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        put('session', { mode: 'default', at: 20 });
        tellSessionElsewhere(lifetime(), 'session');
        release();
        await settle();
        expect(sent().map(({ permissionMode }) => permissionMode?.mode)).toEqual(['yolo', 'default']);
    });

    it('leaves it to the next message when that computer can\'t be reached', async () => {
        put('session', { mode: 'read-only' });
        home.reachable = false;
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        put('session', { mode: 'read-only' });
        await settle();
        expect(home.calls).toHaveLength(1);
        home.reachable = true;
        tellSessionElsewhere(lifetime(), 'session');
        await settle();
        expect(sent()[1]).toMatchObject({ permissionMode: { mode: 'read-only' }, actionChoices: { settingsVersion: 1 } });
    });

    it('brings a changed choice to each such computer once the Home has saved it', async () => {
        put('first');
        put('second');
        put('own', { machineId: 'machine-own' });
        const stop = observeActionChoicesElsewhere(lifetime());
        storage.setState({ settings: settingsParse({ actionsSettingsV1: { v: 1, actions: {} } }) });
        await settle();
        expect(home.calls).toEqual([]);
        Object.assign(home, { version: 2, off: ['session.fork'] });
        saveSettings();
        await settle();
        expect(sent()).toMatchObject([{ sessionId: 'first', actionChoices: { settingsVersion: 2, settings: { actions: { 'session.fork': { enabled: false } } } } }]);
        // Another setting changed: that computer already has these choices.
        home.version = 3;
        saveSettings();
        await settle();
        expect(home.calls).toHaveLength(1);
        stop();
    });
});
