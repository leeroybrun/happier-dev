import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleActionInputSchemasV1, RoleActionOutputSchemasV1 } from '@happier-dev/protocol/prompts/roles/roleActionsV1';
import { projectSessionSharedMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { readSessionRolesV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { isRoleActionIdV1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { Metadata } from '@happier-dev/session-core/state';

import { createPlainSessionByIdResponseFixture, createSessionAccessFixture, createSessionFixture, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { serveSessionActionHome } from '@/dev/testkit/harness/sessionActionHome';
import { createPromptLibraryCatalogBoundary } from '@/dev/testkit/harness/promptLibraryCatalogBoundary';
import { createSessionReadBatchHttpBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createArtifactListHttpResponse } from '@/dev/testkit/harness/artifactStoreBoundary';
import { parseDecryptedSessionMetadata } from '@/sync/engine/sessions/parsePlainSessionPayload';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/** Observe remote Session RPC effects beneath the real Action, catalog and policy owners. */
const shared = vi.hoisted(() => ({
    rpc: vi.fn(),
    calls: [] as Array<{ method: string; payload: unknown; serverId: string; sessionId: string }>,
    /** Writes the host refuses (a typed `{ ok: false }`), for the keep-the-draft contract. */
    refused: new Set<string>(),
    alerts: [] as unknown[][],
    /** Session metadata writes reaching the socket transport (the Approval reviewer's write path). */
    metadataUpdates: [] as unknown[],
}));

// The platform is a host boundary: keyboard-only reveal is a web contract.
vi.mock('react-native', async () => {
    return vi.importActual<typeof import('@/dev/reactNativeStub')>('@/dev/reactNativeStub');
});

// The modal host is the presentation boundary: a refused write is reported there.
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { alertAsync: async (...args) => { shared.alerts.push(args); } } }).module;
});

vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc', async importOriginal => {
    const { createServerScopedSessionRpcModuleMock } = await import('@/dev/testkit/mocks/serverScopedRpc');
    shared.rpc.mockImplementation(async ({ method, payload, serverId, sessionId }: Parameters<typeof import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc')['sessionRpcWithServerScope']>[0]) => {
            if (!serverId) throw new Error('Session RPC requires its exact Home');
            if (!isRoleActionIdV1(method)) throw new Error(`Unexpected Session RPC: ${method}`);
            const input = RoleActionInputSchemasV1[method].parse(payload);
            shared.calls.push({ method, payload: input, serverId, sessionId });
            if (shared.refused.has(method)) return { ok: false, errorCode: 'action_failed', error: 'refused' };
            return RoleActionOutputSchemasV1[method].parse({ updated: true });
    });
    return createServerScopedSessionRpcModuleMock({ importOriginal, overrides: { sessionRpcWithServerScope: shared.rpc } });
});

// The Session metadata socket emit is the transport boundary under the real Action and metadata writer.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/emitSessionMetadataUpdateWithServerScope', () => ({
    emitSessionMetadataUpdateWithServerScope: async (params: any) => {
        if (shared.refused.has('metadata')) throw new Error('refused');
        shared.metadataUpdates.push(params);
        const session = Object.values((await import('@/sync/domains/state/storageStore')).storage.getState().sessions).find((candidate: any) => candidate.id === params.sessionId) as any;
        return { result: 'success', metadataLayoutVersion: 1, version: (session?.metadataVersion ?? 0) + 1, agentStateVersion: (session?.agentStateVersion ?? 0) + 1 };
    },
}));

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    // Counted copy keeps its count so a summary can be read back ("roles.session.countChanged:2").
    return createTextModuleMock({
        translate: (key: string, params?: Record<string, unknown>) => (
            params && 'count' in params ? `${key}:${String(params.count)}` : key
        ),
    });
});

installDisconnectedServerSocketBoundary();
const { SessionApprovalReviewerRow } = await import('./SessionApprovalReviewerRow');
const { roleActions } = await import('@/sync/ops/roles/roleActions');
const { SessionNotesSection } = await import('./SessionNotesSection');
const { useSessionWorkMenuActions } = await import('../sessionWorkMenuActions');
const { SessionHandsOffRow } = await import('@/components/roles/session/sessionRole');
const { storage } = await import('@/sync/domains/state/storageStore');
const { getAppliedActiveServerSnapshot, isAppliedActiveServerRuntimeAvailable, publishAppliedActiveServerSnapshot } = await import('@/sync/runtime/orchestration/appliedActiveServerRuntime');
const { retireActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
const { disconnectActiveServerConnection } = await import('@/sync/runtime/orchestration/connectionManager');
let previousState = storage.getState();
let previousSnapshot = getAppliedActiveServerSnapshot();
let previousAvailable = isAppliedActiveServerRuntimeAvailable();
let connection: Awaited<ReturnType<typeof serveSessionActionHome>> | undefined;

function setMetadata(metadata: Partial<Metadata> | null, metadataLayoutVersion = 1) {
    const sessionMetadata = metadata ? { path: '/repo', host: 'test-machine', ...metadata } : null;
    const sharedMetadata = sessionMetadata ? parseDecryptedSessionMetadata(projectSessionSharedMetadataV1({ metadata: sessionMetadata }), 1) : null;
    storage.setState({ sessions: {
        lead: createSessionFixture({ id: 'lead', serverId: connection!.serverId, metadataLayoutVersion,
            metadata: metadataLayoutVersion === 0 ? sessionMetadata : sharedMetadata,
            ...(metadataLayoutVersion === 1 ? { ownerMetadataView: sessionMetadata } : {}) }),
        worker: createSessionFixture({ id: 'worker', serverId: connection!.serverId, metadataLayoutVersion,
            metadata: metadataLayoutVersion === 0 ? sessionMetadata : sharedMetadata,
            ...(metadataLayoutVersion === 1 ? { ownerMetadataView: sessionMetadata } : {}) }),
    } });
}

/** The composite that declared a testID (not the host it painted), for reading its declared props. */
function declared(screen: { findAll: (predicate: (node: any) => boolean) => any[] }, testID: string, prop: string) {
    return screen.findAll((node: any) => node.props?.testID === testID && node.props?.[prop] !== undefined)[0] ?? null;
}

/** The Crew rows of the last Session metadata write. */
function savedCrewRows() {
    const update = shared.metadataUpdates.at(-1) as { patch: { ownerMetadata: { v: unknown } } } | undefined;
    return readSessionRolesV1(update?.patch.ownerMetadata.v)?.crew?.rows;
}

function writes() {
    return shared.calls.map(({ method, payload }) => ({ actionId: method, input: payload }));
}

async function prepareRolesHome() {
    previousState = storage.getState();
    previousSnapshot = getAppliedActiveServerSnapshot();
    previousAvailable = isAppliedActiveServerRuntimeAvailable();
    const promptCatalog = createPromptLibraryCatalogBoundary();
    // Session reads (the Approval reviewer's metadata write reads its latest tuple) take the batch wire.
    const sessionReads = createSessionReadBatchHttpBoundary(async request => {
        const path = request.path;
        if (path === '/v1/artifacts') return createArtifactListHttpResponse(request.url, []);
        // List and exact reads must describe the same Home. An empty list
        // authoritatively withdraws these seeded Sessions during Action catch-up.
        if (path === '/v2/sessions' || path === '/v2/sessions/active') {
            return Response.json({ sessions: Object.values(storage.getState().sessions)
                .map(session => createPlainSessionByIdResponseFixture(session).session),
                nextCursor: null, hasNext: false });
        }
        if (path.startsWith('/v2/sessions/')) {
            const session = storage.getState().sessions[decodeURIComponent(path.slice('/v2/sessions/'.length))];
            if (session) return Response.json(createPlainSessionByIdResponseFixture(session));
        }
        return await promptCatalog.handle(path, { method: request.method,
            body: request.body === undefined ? undefined : JSON.stringify(request.body) }) ?? undefined;
    });
    const activeConnection = await serveSessionActionHome({
        homes: [{ key: 'roles', serverUrl: 'https://session-roles.test', accountId: 'account-1', currentAccount: true }],
        route: request => sessionReads.handle(request),
    });
    connection = activeConnection;
    await activeConnection.restoreActiveConnection();
    await act(async () => {
        shared.calls = [];
        shared.refused = new Set();
        shared.alerts = [];
        shared.metadataUpdates = [];
        setMetadata({ work: { sessionRolesV1: {
            roleId: 'orchestrator',
            overrides: {
                builder: { roleId: 'builder', engine: { agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: 'codex' }), modelId: 'session-model' } },
                orchestrator: { roleId: 'orchestrator', workspaceWrites: 'deny' },
            },
            sessionRoles: {},
            notes: 'Keep the ledger backfill inside the API session.',
        } } });
    });
}

async function disposeRolesHome() {
    standardCleanup();
    if (connection) await disconnectActiveServerConnection();
    await connection?.dispose();
    connection = undefined;
    await act(async () => {
        retireActiveServerAccountScopeLifetime();
        storage.setState(previousState);
        publishAppliedActiveServerSnapshot(previousSnapshot, previousAvailable);
    });
}

describe('Session Role and notes controls', () => {
    beforeEach(prepareRolesHome);
    afterEach(disposeRolesHome);

    it('offers Use defaults and Apply to sessions under it from the Work ⋯ menu', async () => {
        const hook = await renderHook(() => useSessionWorkMenuActions({ sessionId: 'lead', hasReports: true }));
        expect(hook.getCurrent().map((item) => item.id)).toEqual(['roles.useDefaults', 'roles.applyToReports']);
        await act(async () => { hook.getCurrent()[0]!.onPress?.(); });
        await vi.waitFor(() => expect(writes()).toHaveLength(2));
        expect(writes()).toEqual([
            { actionId: 'session.roles.override.clear', input: { sessionId: 'lead', roleId: 'builder' } },
            { actionId: 'session.roles.override.clear', input: { sessionId: 'lead', roleId: 'orchestrator' } },
        ]);
    });

    it('has no ⋯ menu when there is nothing to reset and no sessions under it', async () => {
        setMetadata({ work: { sessionRolesV1: { roleId: 'orchestrator', overrides: {}, sessionRoles: {}, notes: '' } } });
        const hook = await renderHook(() => useSessionWorkMenuActions({ sessionId: 'lead', hasReports: false }));
        expect(hook.getCurrent()).toEqual([]);
    });

    it('lets the user relax hands-off from the Role popover through the override Action', async () => {
        const screen = await renderScreen(<SessionHandsOffRow sessionId="lead" roleId="orchestrator" />);
        const toggle = screen.findByTestId('session-role.handsOff')!
            .findAll((node: any) => typeof node.props?.onValueChange === 'function')[0]!;
        expect(toggle.props.value).toBe(true);
        await act(async () => { await toggle.props.onValueChange(false); });
        expect(writes()).toEqual([{
            actionId: 'session.roles.override.set',
            input: { sessionId: 'lead', roleId: 'orchestrator', workspaceWrites: 'allow' },
        }]);
    });

    it('clamps the notes to three lines and offers More only when they overflow', async () => {
        const screen = await renderScreen(<SessionNotesSection sessionId="lead" />);
        const layout = (testID: string, height: number) => screen.findByTestId(testID)!.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
        expect(screen.findByTestId('session-work-notes.text')!.props.numberOfLines).toBe(3);
        await act(async () => { layout('session-work-notes.text', 60); layout('session-work-notes.measure', 60); });
        expect(screen.findByTestId('session-work-notes.more')).toBeNull();
        await act(async () => { layout('session-work-notes.measure', 100); });
        await act(async () => { screen.findByTestId('session-work-notes.more')!.props.onPress(); });
        expect(screen.findByTestId('session-work-notes.text')!.props.numberOfLines).toBeUndefined();
        expect(screen.findByTestId('session-work-notes.more')).toBeNull();
    });

    it('edits the notes with ✎ and saves them through session.notes.set', async () => {
        const screen = await renderScreen(<SessionNotesSection sessionId="lead" />);
        await act(async () => { screen.findByTestId('session-work-notes.edit')!.props.onPress(); });
        await act(async () => { screen.findByTestId('session-work-notes.field')!.props.onChangeText('Run searches as background runs.'); });
        await act(async () => { screen.findByTestId('session-work-notes.save')!.props.onPress(); });
        expect(writes()).toEqual([{
            actionId: 'session.notes.set',
            input: { sessionId: 'lead', notes: 'Run searches as background runs.' },
        }]);
    });

    it('shows one row that starts the notes when there are none', async () => {
        setMetadata({ work: { sessionRolesV1: { roleId: 'orchestrator', overrides: {}, sessionRoles: {}, notes: '' } } });
        const screen = await renderScreen(<SessionNotesSection sessionId="lead" />);
        expect(screen.findByTestId('session-work-notes.text')).toBeNull();
        await act(async () => { screen.findByTestId('session-work-notes.add')!.props.onPress(); });
        expect(screen.findByTestId('session-work-notes.field')).toBeTruthy();
    });

    describe('Approval reviewer for this session', () => {
        const reviewerState = (screen: Awaited<ReturnType<typeof renderScreen>>) => ({
            subtitle: declared(screen, 'session-approval-reviewer', 'subtitle')!.props.subtitle,
            value: declared(screen, 'session-approval-reviewer', 'value')!.props.value,
        });
        const choose = async (screen: Awaited<ReturnType<typeof renderScreen>>, choice: 'default' | 'on' | 'off') => {
            await screen.pressByTestIdAsync(`session-approval-reviewer:${choice}`);
            await vi.waitFor(() => expect(shared.metadataUpdates).toHaveLength(1));
            // What the write stores (not its compare-and-set precondition).
            return (shared.metadataUpdates[0] as { patch: { ownerMetadata: { v: { runtime?: Record<string, unknown> } } } }).patch.ownerMetadata.v.runtime ?? {};
        };

        it.each([false, true])('follows the Account default (%s) until it is set here', async (accountDefault) => {
            await act(async () => { storage.setState({ settings: { ...storage.getState().settings, approvalReviewerEnabled: accountDefault } }); });
            const screen = await renderScreen(<SessionApprovalReviewerRow sessionId="lead" />);
            expect(reviewerState(screen)).toEqual({ subtitle: 'roles.session.approvalReviewerFollowsDefault', value: 'default' });
        });

        it('reads the session\'s own choice over the Account default', async () => {
            await act(async () => {
                storage.setState({ settings: { ...storage.getState().settings, approvalReviewerEnabled: false } });
                setMetadata({ approvalReviewerEnabled: true, work: { sessionRolesV1: { roleId: 'orchestrator', overrides: {}, sessionRoles: {}, notes: '' } } });
            });
            const screen = await renderScreen(<SessionApprovalReviewerRow sessionId="lead" />);
            expect(reviewerState(screen)).toEqual({ subtitle: 'roles.session.approvalReviewerOverride', value: 'on' });
        });

        it('sets it for this session through session.approval_reviewer.set', async () => {
            shared.metadataUpdates = [];
            const screen = await renderScreen(<SessionApprovalReviewerRow sessionId="lead" />);
            expect(await choose(screen, 'on')).toMatchObject({ approvalReviewerEnabled: true });
            await vi.waitFor(() => {
                expect(Object.hasOwn(storage.getState().sessions, 'lead')).toBe(true);
                expect(storage.getState().sessions.lead.ownerMetadataView).toMatchObject({ approvalReviewerEnabled: true });
            });
            await vi.waitFor(() => expect(reviewerState(screen).value).toBe('on'));
        });

        it('returns a session to the Account default by clearing its own choice', async () => {
            await act(async () => {
                setMetadata({ approvalReviewerEnabled: true, work: { sessionRolesV1: { roleId: 'orchestrator', overrides: {}, sessionRoles: {}, notes: '' } } });
            });
            shared.metadataUpdates = [];
            const screen = await renderScreen(<SessionApprovalReviewerRow sessionId="lead" />);
            // The session stops carrying a value (never a copy of today's default), so later default changes apply.
            expect(await choose(screen, 'default')).not.toHaveProperty('approvalReviewerEnabled');
            await vi.waitFor(() => {
                const metadata = storage.getState().sessions.lead?.ownerMetadataView;
                expect(metadata).toBeTruthy();
                expect(metadata).not.toHaveProperty('approvalReviewerEnabled');
            });
            await vi.waitFor(() => expect(reviewerState(screen)).toEqual({ subtitle: 'roles.session.approvalReviewerFollowsDefault', value: 'default' }));
        });
    });

    it('keeps the notes editor and the draft open when the save is refused', async () => {
        shared.refused.add('session.notes.set');
        const screen = await renderScreen(<SessionNotesSection sessionId="lead" />);
        await act(async () => { screen.findByTestId('session-work-notes.edit')!.props.onPress(); });
        await act(async () => { screen.findByTestId('session-work-notes.field')!.props.onChangeText('Draft the user typed.'); });
        await act(async () => { await screen.findByTestId('session-work-notes.save')!.props.onPress(); });
        await vi.waitFor(() => expect(shared.alerts).toHaveLength(1));
        expect(screen.findByTestId('session-work-notes.field')!.props.value).toBe('Draft the user typed.');
        // Retrying after the host accepts closes the editor.
        shared.refused.clear();
        await act(async () => { await screen.findByTestId('session-work-notes.save')!.props.onPress(); });
        await vi.waitFor(() => expect(screen.findByTestId('session-work-notes.field')).toBeNull());
    });

    it('adds a Subagent to this Session from the panel, and keeps the form when the Session refuses', async () => {
        const { SessionCrewRowSheet } = await import('../SessionCrewRowSheet');
        const onClose = vi.fn();
        const scope = { serverId: connection!.serverId, accountId: storage.getState().settingsScope!.accountId };
        const screen = await renderScreen(<SessionCrewRowSheet sessionId="worker" scope={scope} as="subagent" usedRoleIds={[]}
            onClose={onClose} setChrome={() => {}} />);
        const add = () => screen.findAll(node => node.props.testID === 'session-crew-row.save' && node.props.disabled !== undefined)[0]!.props;
        expect(add().disabled).toBe(true);
        await act(async () => { screen.changeTextByTestId('session-crew-row.name', 'Scout'); });
        await act(async () => { screen.changeTextByTestId('session-crew-row.job', 'Read the diff'); });
        expect(add().disabled).toBe(false);

        shared.refused.add('metadata');
        await screen.pressByTestIdAsync('session-crew-row.save');
        await vi.waitFor(() => expect(shared.alerts).toHaveLength(1));
        expect(onClose).not.toHaveBeenCalled();
        shared.refused.clear();
        await screen.pressByTestIdAsync('session-crew-row.save');
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(savedCrewRows()).toEqual([{ rowId: expect.any(String), as: 'subagent', label: 'Scout', job: 'Read the diff' }]);
    });

    it('changes a row that has not started, or removes it, in this Session', async () => {
        const { SessionCrewRowSheet } = await import('../SessionCrewRowSheet');
        const onClose = vi.fn();
        const scope = { serverId: connection!.serverId, accountId: storage.getState().settingsScope!.accountId };
        const row = { rowId: 'writer', as: 'subagent' as const, roleId: 'scout', title: 'Scout', job: 'Read the diff' };
        setMetadata({ work: { sessionRolesV1: { overrides: {}, sessionRoles: {}, notes: '', crew: { source: { kind: 'account' }, rows: [row] } } } });
        const screen = await renderScreen(<SessionCrewRowSheet sessionId="worker" scope={scope} as="subagent" row={row} usedRoleIds={['scout']}
            onClose={onClose} setChrome={() => {}} />);
        await act(async () => { screen.changeTextByTestId('session-crew-row.job', 'Read the tests'); });
        await screen.pressByTestIdAsync('session-crew-row.save');
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
        expect(savedCrewRows()).toEqual([{ ...row, job: 'Read the tests' }]);
        await screen.pressByTestIdAsync('session-crew-row.remove');
        await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
        expect(savedCrewRows()).toEqual([]);
    });

    it('says on the row, in the Agents panel and in its form, that its Role is gone', async () => {
        const { SessionCrewRowSheet } = await import('../SessionCrewRowSheet');
        const { SessionCrewTree } = await import('../SessionCrewTree');
        const { projectSessionCrewTree } = await import('../projectSessionCrewTree');
        const { snapshotSessionRolesAtSpawnV1 } = await import('@happier-dev/protocol/prompts/roles/sessionRolesSnapshot');
        const { Item } = await import('@/components/ui/lists/Item');
        const { ExpandableItem } = await import('@/components/ui/lists/ExpandableItem');
        const { WorkSection } = await import('../WorkSection');
        const scope = { serverId: connection!.serverId, accountId: storage.getState().settingsScope!.accountId };
        const rows = [
            { rowId: 'critic', as: 'session' as const, roleId: '5d79f0bd-3aff-4148-a3cd-92ca08ab49fc', label: 'Critic', job: 'Attack the change' },
            { rowId: 'builder', as: 'session' as const, roleId: 'builder', label: 'Builder', job: 'Build it' },
        ];
        const onEditRow = vi.fn();
        const groups = { needsYou: [], working: [], recent: [], archived: [] };
        const inner = projectSessionCrewTree({ rows, rowIdByItemKey: new Map(), groups }).roots;
        const panel = await renderScreen(<SessionCrewTree onEditRow={onEditRow} inner={inner} groups={groups} title="Ship it" sessionId="worker" serverId={scope.serverId}
            presented reportsRead roles={snapshotSessionRolesAtSpawnV1({ roles: {}, crew: { source: { kind: 'account' }, rows } })}
            onOpenItem={() => {}} readRun={() => null} renderArchivedAction={() => null} />);
        // The list came from no Crew, so its heading says where it does come from.
        expect(panel.findAllByType(WorkSection)[0]!.props.count).toBe('sessionWork.crewSetup.origins.account');
        await act(async () => { panel.findAllByType(ExpandableItem).find(row => row.props.testID === 'session-crew-pending')!.props.onExpandedChange(true); });
        const row = (rowId: string) => panel.findAllByType(Item).find(item => item.props.testID === `session-crew-pending-row:${rowId}`)!;
        await vi.waitFor(() => expect(panel.getTextContent()).toContain('crews.memberRoleGone'));
        expect(row('builder').props.bottomElement).toBeUndefined();
        await panel.pressByTestIdAsync('session-crew-pending-row:critic.problem.action');
        expect(onEditRow).toHaveBeenCalledWith(rows[0]);
        await panel.unmount();

        const form = await renderScreen(<SessionCrewRowSheet sessionId="worker" scope={scope} as="session" row={rows[0]} usedRoleIds={[]}
            onClose={() => {}} setChrome={() => {}} />);
        await vi.waitFor(() => expect(form.findByTestId('session-crew-row.roleProblem')).not.toBeNull());
        // The Role field names the Role, not the row that lost it.
        expect(declared(form, 'session-crew-row.role', 'selectedLabel')!.props.selectedLabel).toBe('roles.rail.unavailableRole');
    });

    it('does not offer an empty notes form for an unavailable exact-Home Session', async () => {
        const notes = await renderScreen(<SessionNotesSection sessionId="worker" serverId="other-home" />);
        expect(Boolean(notes.findByTestId('session-work-notes.add'))).toBe(false);
        expect(Boolean(notes.findByTestId('session-work-notes.edit'))).toBe(false);
        expect(writes()).toEqual([]);
    });

    it.each(['owner', 'view'] as const)('does not borrow notes from the public carrier for %s access while the owner view is unavailable', async level => {
        const session = storage.getState().sessions.worker;
        await act(async () => { storage.setState({ sessions: { worker: {
            ...session, access: createSessionAccessFixture(level), metadata: session.ownerMetadataView ?? null, ownerMetadataView: null,
        } } }); });
        const notes = await renderScreen(<SessionNotesSection sessionId="worker" serverId={connection!.serverId} />);
        expect(notes.findByTestId('session-work-notes.add')).toBeNull();
        expect(notes.findByTestId('session-work-notes.edit')).toBeNull();
        expect(notes.findByTestId('session-work-notes.text')).toBeNull();
    });
    it('withdraws an open notes editor when its Home changes', async () => {
        const notes = await renderScreen(<SessionNotesSection sessionId="worker" serverId={connection!.serverId} />);
        await act(async () => { notes.findByTestId('session-work-notes.edit')!.props.onPress(); });
        expect(notes.findByTestId('session-work-notes.field')).toBeTruthy();
        await act(async () => { notes.update(<SessionNotesSection sessionId="worker" serverId="home-b" />); });
        expect(notes.findByTestId('session-work-notes.field')).toBeNull();
        expect(notes.findByTestId('session-work-notes.save')).toBeNull();
        expect(writes()).toEqual([]);
    });
});
