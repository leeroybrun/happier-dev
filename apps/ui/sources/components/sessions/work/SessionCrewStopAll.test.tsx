import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { snapshotSessionRolesAtSpawnV1, type SessionCrewRowV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';

import { renderScreen, standardCleanup } from '@/dev/testkit';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { storage } from '@/sync/domains/state/storage';
import type { Session } from '@/sync/domains/state/storageTypes';
import { t } from '@/text';

import { projectSessionCrewTree } from './projectSessionCrewTree';
import { SessionCrewTree } from './SessionCrewTree';
import type { WorkItem } from './workProjection';

const boundary = vi.hoisted(() => ({ stop: vi.fn(), confirm: vi.fn(), alert: vi.fn() }));
vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({
    spies: { confirm: boundary.confirm, alert: boundary.alert } }).module);
// The call that leaves for the Home. Which Sessions are asked, and what their answers become, stay real.
vi.mock('@/components/sessions/actions/sessionActionExecution', () => ({ executeSessionLifecycleAction: boundary.stop }));

type Bucket = 'working' | 'needsYou' | 'recent';
type Agent = Readonly<{ id: string; bucket: Bucket; parent?: string; run?: true; session?: Partial<Session> }>;

const item = ({ id, bucket, parent, run }: Agent): WorkItem => ({
    key: id, kind: run ? 'background_run' : 'session', parentKey: parent ?? null, title: `Session ${id}`, agentId: null, level: 0, facts: [], progress: null,
    status: { state: bucket, bucket: bucket === 'needsYou' ? 'needs_you' : bucket === 'working' ? 'working' : 'finished', tone: 'neutral', attentionType: null, word: bucket },
    open: run ? { kind: 'agent_activity', entryId: id, subagentId: null, runId: id } : { kind: 'session', sessionId: id },
});

const initial = storage.getState();
beforeEach(() => {
    boundary.stop.mockReset().mockResolvedValue({ success: true });
    boundary.confirm.mockReset().mockResolvedValue(true);
    boundary.alert.mockReset();
});
afterEach(() => { storage.setState(initial, true); standardCleanup(); });

async function renderCrew(agents: readonly Agent[], lead: Partial<Session> = {}, branchRowId?: string) {
    const sessions = [{ id: 'lead', session: lead }, ...agents.filter(agent => !agent.run)];
    storage.setState({ sessions: Object.fromEntries(sessions.map(({ id, session }) =>
        [id, createSessionFixture({ id, serverId: 'home', active: true, ...session })])) });
    const rows: SessionCrewRowV1[] = agents.filter(agent => !agent.parent)
        .map(({ id }) => ({ rowId: `row-${id}`, as: 'session', label: id[0]!.toUpperCase() + id.slice(1), job: 'Do the work' }));
    const of = (bucket: Bucket) => agents.filter(agent => agent.bucket === bucket).map(item);
    const groups = { needsYou: of('needsYou'), working: of('working'), recent: of('recent'), archived: [] };
    const tree = projectSessionCrewTree({ rows, groups, rowIdByItemKey: new Map(rows.map(row => [row.rowId.slice(4), row.rowId])) });
    const screen = await renderScreen(<SessionCrewTree inner={tree.roots} groups={groups} title="Ship 3.0" sessionId="lead" serverId="home" presented reportsRead
        roles={snapshotSessionRolesAtSpawnV1({ roles: {}, crew: { source: { kind: 'account' }, rows, ...(branchRowId ? { branchRowId } : {}) } })}
        onOpenItem={() => {}} readRun={() => null} renderArchivedAction={() => null} />);
    return { screen, control: () => screen.findHostByTestId('session-crew-stop-all'),
        press: () => act(async () => { screen.pressByTestId('session-crew-stop-all'); }) };
}
const stopped = () => boundary.stop.mock.calls.map(([action, id, options]) => [action, id, options]);
const guest = { access: createSessionFixture({ accessLevel: 'edit' }).access };

it('stops the lead and every member that works, each once, after one confirmation', async () => {
    const crew = await renderCrew([{ id: 'builder', bucket: 'needsYou' }, { id: 'writer', bucket: 'working' }]);
    expect(crew.screen.getTextContent()).toContain(t('crews.stopAll', { count: 3 }));
    await crew.press();
    expect(boundary.confirm).toHaveBeenCalledWith(t('crews.stopAll', { count: 3 }), t('crews.stopAllWithLead', { count: 2 }), expect.objectContaining({ destructive: true }));
    expect(stopped()).toEqual(['lead', 'builder', 'writer'].map(id => ['session.stop', id, { serverId: 'home' }]));
    expect(boundary.alert).not.toHaveBeenCalled();
});

it('does not call a member the lead in its own list', async () => {
    const crew = await renderCrew([{ id: 'tester', bucket: 'working' }], {}, 'row-builder');
    await crew.press();
    expect(boundary.confirm.mock.calls[0]![1]).toBe(t('crews.stopAllWithMember', { name: 'Ship 3.0', count: 1 }));
});

it('stops nothing when the person cancels', async () => {
    boundary.confirm.mockResolvedValue(false);
    const crew = await renderCrew([{ id: 'builder', bucket: 'working' }]);
    await crew.press();
    expect(boundary.stop).not.toHaveBeenCalled();
});

it('counts only who works, and is gone when only the lead does', async () => {
    const two = await renderCrew([{ id: 'builder', bucket: 'recent' }, { id: 'writer', bucket: 'working' }]);
    expect(two.screen.getTextContent()).toContain(t('crews.stopAll', { count: 2 }));
    await two.press();
    expect(stopped().map(([, id]) => id)).toEqual(['lead', 'writer']);
    await two.screen.unmount();
    const none = await renderCrew([{ id: 'builder', bucket: 'recent' }]);
    expect(none.control()).toBeNull();
});

it('takes a quiet member along when its own members work, so it cannot start them again', async () => {
    const crew = await renderCrew([{ id: 'builder', bucket: 'recent' }, { id: 'tester', bucket: 'working', parent: 'builder' }]);
    await crew.press();
    expect(stopped().map(([, id]) => id)).toEqual(['lead', 'builder', 'tester']);
});

it('counts a member that runs inside the lead, which ends with the lead', async () => {
    const crew = await renderCrew([{ id: 'builder', bucket: 'working', run: true }, { id: 'writer', bucket: 'working', run: true }]);
    expect(crew.screen.getTextContent()).toContain(t('crews.stopAll', { count: 3 }));
    await crew.press();
    expect(stopped().map(([, id]) => id)).toEqual(['lead']);
});

it('offers a guest only what they may stop, and says who goes on', async () => {
    const none = await renderCrew([{ id: 'builder', bucket: 'working', session: guest }, { id: 'writer', bucket: 'working' }], guest);
    expect(none.control()).toBeNull();
    await none.screen.unmount();
    const own = await renderCrew([{ id: 'builder', bucket: 'working', session: guest }, { id: 'writer', bucket: 'working' }, { id: 'scout', bucket: 'working' }], guest);
    expect(own.screen.getTextContent()).toContain(t('crews.stopSome', { count: 2 }));
    await own.press();
    const message = String(boundary.confirm.mock.calls[0]![1]);
    expect(message).toContain('Ship 3.0');
    expect(message).toContain('Builder');
    expect(message).not.toContain('Writer');
    expect(stopped().map(([, id]) => id)).toEqual(['writer', 'scout']);
});

it('names the one that could not be stopped, and why', async () => {
    boundary.stop.mockImplementation(async (_action: string, id: string) => id === 'writer' ? { success: false, message: 'The computer refused.' } : { success: true });
    const crew = await renderCrew([{ id: 'builder', bucket: 'working' }, { id: 'writer', bucket: 'working' }]);
    await crew.press();
    expect(boundary.stop).toHaveBeenCalledTimes(3);
    expect(boundary.alert).toHaveBeenCalledWith(t('crews.stopFailed'), 'Writer: The computer refused.');
});
