import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushHookEffects, renderScreen } from '@/dev/testkit';
import { SessionAccessEditor } from './SessionAccessEditor';
import { HistoricalSessionSharingError } from '@/sync/api/session/sessionAccessHttpFailure';
import { presentSessionAccessFailure } from './presentSessionAccessFailure';
import { createSessionAccessQuery } from './sessionAccessQuery';
import type { SessionAccessCandidateRowModel, SessionAccessEditorActions, SessionAccessEditorModel, SessionAccessGrantRowModel } from './sessionAccessEditorTypes';
import { createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { installBrowserClipboardBoundary } from '@/dev/testkit/harness/browserClipboardBoundary';
import { t } from '@/text';

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock();
});
// The virtualized list is a third-party rendering boundary; the testkit owns it.
vi.mock('@legendapp/list/react-native', async () => {
    const { createLegendListModuleMock } = await import('@/dev/testkit/mocks/legendList');
    return createLegendListModuleMock({ renderItems: true, renderItemLimit: 20 });
});
// The platform screen-reader live region is a genuine OS/DOM boundary.
// The platform clipboard is an OS boundary.
const clipboard = vi.hoisted(() => ({ written: [] as string[] }));
vi.mock('expo-clipboard', () => ({ setStringAsync: async (value: string) => { clipboard.written.push(value); } }));
const announceAccessibilityMessage = vi.fn();
vi.mock('@/components/ui/accessibility/announceAccessibilityMessage', () => ({
    announceAccessibilityMessage: (message: string) => announceAccessibilityMessage(message),
}));

const alice: SessionAccessGrantRowModel = {
    grant: { kind: 'account', accountId: 'alice' },
    principal: { ref: { kind: 'account', accountId: 'alice' }, key: 'account:alice', displayName: 'Alice', accessibilityLabel: 'Alice, Account' },
    level: { kind: 'editable', value: 'edit', options: ['view', 'edit'] },
    permissionDelegation: { kind: 'editable', value: true },
    removal: { kind: 'allowed' },
    requiredByTeamPolicy: false,
    operation: { kind: 'idle' },
};
const team: SessionAccessGrantRowModel = {
    ...alice,
    grant: { kind: 'team', teamId: 'acme' },
    principal: { ref: { kind: 'team', teamId: 'acme' }, key: 'team:acme', displayName: 'Acme', accessibilityLabel: 'Acme, Team' },
    level: { kind: 'locked', value: 'view', reason: { code: 'required_by_team_policy', message: 'Team policy requires this access.' } },
    permissionDelegation: { kind: 'hidden' },
    removal: { kind: 'blocked', reason: { code: 'required_by_team_policy', message: 'Team policy requires this access.' } },
    requiredByTeamPolicy: true,
};
function model(overrides: Partial<SessionAccessEditorModel> = {}): SessionAccessEditorModel {
    return {
        revision: 1, accessMode: 'editable', content: { phase: 'ready', hasLastAcknowledgedSnapshot: true }, owner: null,
        grants: [alice, team], directory: { sections: [] },
        summary: { label: 'Custom access', accessibilityLabel: 'Session access', requiredByTeamPolicy: true }, ...overrides,
    };
}
function actions(): SessionAccessEditorActions {
    return { setQuery: vi.fn(), retryContent: vi.fn(), retryDirectory: vi.fn(), loadMore: vi.fn(), addPrincipal: vi.fn(), retryMutation: vi.fn(), setAccessLevel: vi.fn(), setPermissionDelegation: vi.fn(), requestRemove: vi.fn(), confirmRemove: vi.fn(), cancelRemove: vi.fn(), explain: vi.fn(), setContext: vi.fn(), confirmContext: vi.fn(), cancelContext: vi.fn(), clearAccess: vi.fn(), prepareAccess: vi.fn(), toggleAllRecipients: vi.fn(), loadMoreRecipients: vi.fn() };
}
/** The status row the list builds for `model.content.issue`, addressed by its canonical option id. */
const ISSUE_ROW_TEST_ID = 'session-access-editor:list:session-access:option:issue';

describe('SessionAccessEditor', () => {
    beforeEach(() => announceAccessibilityMessage.mockClear());
    afterEach(() => vi.useRealTimers());
    it('reveals Link for initial and later public-link handoffs without losing the mounted editor', async () => {
        const publicLink = { stateLabel: 'Off', renderContent: () => <React.Fragment>Link editor</React.Fragment> };
        const intent = actions();
        const access = model();
        const screen = await renderScreen(<SessionAccessEditor model={access} actions={intent} presentation="full"
            publicLink={publicLink} openRowRequest={{ key: 'public-link' }} />);
        expect(screen.findByTestId('session-access-pane:link')).not.toBeNull();
        await screen.pressByTestIdAsync('session-access-tab:people');
        await screen.update(<SessionAccessEditor model={access} actions={intent} presentation="full"
            publicLink={publicLink} openRowRequest={{ key: 'public-link' }} />);
        expect(screen.findByTestId('session-access-pane:people')?.props.style).toMatchObject({ display: 'none' });
    });
    it.each(['full', 'compact'] as const)('says who can read what the Agent answers without opening Details (%s)', async (presentation) => {
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={actions()} presentation={presentation} />);
        expect(screen.getTextContent()).toContain(t('session.access.agentAnswersNotice'));
        expect(screen.getTextContent()).not.toContain(t('session.access.steeringScopeNotice'));
    });
    it('offers one independent-copy pointer only for an existing Bot the person can steer', async () => {
        const bot = createSessionFixture({ metadata: { path: '/garden', host: 'home', bot: { kind: 'bot' } } });
        const source = { session: bot, serverId: 'home' };
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={actions()} presentation="compact" templateSource={source} />);
        expect(screen.findByTestId('session-access-give-bot-copy')).not.toBeNull();
        expect(screen.findByTestId('session-access-grant-account:alice')).not.toBeNull();
        await screen.update(<SessionAccessEditor model={model()} actions={actions()} presentation="full"
            templateSource={{ ...source, session: { ...bot, access: createSessionAccessFixture('view') } }} />);
        expect(screen.findByTestId('session-access-give-bot-copy')).toBeNull();
        await screen.update(<SessionAccessEditor model={model()} actions={actions()} presentation="full" />);
        expect(screen.findByTestId('session-access-give-bot-copy')).toBeNull();
    });
    it('adds different principal kinds without closing and preserves source-ranked results', async () => {
        vi.useFakeTimers();
        const intent = actions();
        const close = vi.fn();
        const candidate = (kind: 'account' | 'group'): SessionAccessCandidateRowModel => ({
            principal: kind === 'account'
                ? { ref: { kind, accountId: 'bob' }, key: 'account:bob', displayName: 'Same name', accessibilityLabel: 'Bob, Account' }
                : { ref: { kind, teamId: 'acme', groupId: 'dev' }, key: 'group:acme:dev', displayName: 'Same name', accessibilityLabel: 'Developers, Acme Group' },
            addition: { kind: 'allowed' }, operation: { kind: 'idle' },
        });
        const people = candidate('account');
        const group = candidate('group');
        const directory = { sections: ([people, group]).map((row) => ({
            kind: row.principal.ref.kind, title: row.principal.ref.kind, candidates: [row], status: 'idle' as const,
            cursor: null, hasMore: false, loadingMore: false,
            resolverKey: `home-one:${row.principal.ref.kind}`, resolveCandidates: async () => [row],
        })) };
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory })} query={createSessionAccessQuery('provider-ranked-query')} actions={intent} presentation="full" onRequestClose={close} />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        expect(screen.findByTestId('session-access-candidate-account:bob')).not.toBeNull();
        await screen.pressByTestIdAsync('session-access-candidate-account:bob');
        await screen.pressByTestIdAsync('session-access-browse:group');
        await flushHookEffects({ runOnlyPendingTimers: true });
        await screen.pressByTestIdAsync('session-access-candidate-group:acme:dev');
        expect(intent.addPrincipal).toHaveBeenNthCalledWith(1, people.principal.ref);
        expect(intent.addPrincipal).toHaveBeenNthCalledWith(2, group.principal.ref);
        expect(close).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('session-access-editor:list:header:leading:back-chip');
        expect(screen.findByTestId('session-access-grant-account:alice')).not.toBeNull();
    });
    it('offers level choices in one order whatever order the Home returned them in', async () => {
        const unordered = { ...alice, level: { kind: 'editable' as const, value: 'edit' as const, options: ['admin', 'view', 'edit'] as const } };
        const screen = await renderScreen(<SessionAccessEditor model={model({ grants: [unordered] })} actions={actions()} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        const rendered = [...new Set(screen.findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string'
            && node.props.testID.startsWith('session-access-level:account:alice:')).map((node) => node.props.testID as string))];
        expect(rendered).toEqual(['session-access-level:account:alice:view', 'session-access-level:account:alice:edit',
            'session-access-level:account:alice:admin']);
    });
    it('says what each Session level allows in the open recipient row', async () => {
        const offered = { ...alice, level: { kind: 'editable' as const, value: 'view' as const, options: ['view', 'edit', 'admin'] as const } };
        const screen = await renderScreen(<SessionAccessEditor model={model({ grants: [offered] })} actions={actions()} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        for (const level of ['view', 'edit', 'admin'] as const) {
            expect(screen.getTextContent()).toContain(` — ${t(`session.access.levelHelp.${level}`)}`);
        }
    });
    it('copies the Session link the host supplies and offers nothing to copy without one', async () => {
        installBrowserClipboardBoundary(async value => { clipboard.written.push(value); });
        clipboard.written = [];
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={actions()} presentation="full" linkPath="/session/s-1" />);
        await screen.pressByTestIdAsync('session-access-help');
        expect(screen.getTextContent()).not.toContain('People need access to this Project to open its Dashboard.');
        await screen.pressByTestIdAsync('session-access-copy-link');
        await flushHookEffects();
        expect(clipboard.written).toHaveLength(1);
        expect(clipboard.written[0]!.endsWith('/session/s-1')).toBe(true);
        await screen.update(<SessionAccessEditor model={model()} actions={actions()} presentation="full" />);
        expect(screen.findByTestId('session-access-copy-link')).toBeNull();
    });
    it('offers a row-local retry for an outcome-unknown mutation and preserves its subject', async () => {
        const intent = actions();
        const failed = { ...alice, operation: { kind: 'error' as const, error: { code: 'outcome_unknown', message: 'Could not confirm the change.', retryable: true } } };
        const screen = await renderScreen(<SessionAccessEditor model={model({ grants: [failed] })} actions={intent} presentation="full" />);

        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        await screen.pressByTestIdAsync('session-access-retry:account:alice');

        expect(intent.retryMutation).toHaveBeenCalledWith(failed.grant);
    });
    it.each(['compact', 'full'] as const)('renders the same truthful inspection-only access projection in %s', async (presentation) => {
        const screen = await renderScreen(<SessionAccessEditor model={model({
            accessMode: 'read_only',
            grants: [],
            viewerAccess: {
                level: 'edit',
                levelLabel: 'Edit',
                sourceLabels: ['Team access'],
                accessibilityLabel: 'Your access: Edit. Team access',
            },
        })} actions={actions()} presentation={presentation} />);

        const row = screen.findByTestId('session-access-viewer-access');
        expect(row).not.toBeNull();
        const text = screen.getTextContent();
        // The shared list primitive owns section-title casing, so the contract
        // here is the projected content, not how ItemGroup renders its heading.
        expect(text.toLowerCase()).toContain('your access');
        expect(text).toContain('Edit');
        expect(text).toContain('Team access');
        // Self access is a truthful summary, never the manager-only roster.
        expect(text).not.toContain('Alice');
    });
    it('pages only the browsed directory through the canonical list footer', async () => {
        vi.useFakeTimers();
        const intent = actions();
        const query = createSessionAccessQuery('acme');
        const directory = { sections: [{
            kind: 'group' as const, title: 'Groups', candidates: [], status: 'idle' as const,
            cursor: 'group-page-two', hasMore: true, loadingMore: false,
        }] };
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory })} query={query} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-browse:group');
        await flushHookEffects({ runOnlyPendingTimers: true });
        await screen.pressByTestIdAsync('session-access-editor:list:pagination:more');
        expect(intent.loadMore).toHaveBeenCalledWith('group');
        expect(intent.addPrincipal).not.toHaveBeenCalled();
        await screen.update(<SessionAccessEditor model={model({ revision: 2, directory: { ...directory, sections: [{ ...directory.sections[0], loadingMore: true }] } })} query={query} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-editor:list:pagination:loading')).not.toBeNull();
    });
    it('routes a failed directory footer through the directory retry owner', async () => {
        vi.useFakeTimers();
        const intent = actions();
        const directory = { sections: [{
            kind: 'group' as const, title: 'Groups', candidates: [], status: 'error' as const,
            error: { code: 'session_access_directory_failed', message: 'Unavailable', retryable: true },
            cursor: 'group-retry', hasMore: true, loadingMore: false,
        }] };
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory })} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-browse:group');
        await flushHookEffects({ runOnlyPendingTimers: true });
        await screen.pressByTestIdAsync('session-access-editor:list:pagination:retry');
        expect(intent.retryDirectory).toHaveBeenCalledWith('group');
        expect(intent.loadMore).not.toHaveBeenCalled();
    });
    it('says once why Teams cannot answer, with no Retry or Browse, and keeps Retry for a failure that can recover', async () => {
        vi.useFakeTimers();
        const intent = actions();
        const people = {
            kind: 'account' as const, title: 'People', candidates: [], status: 'idle' as const,
            cursor: null, hasMore: false, loadingMore: false, resolverKey: 'people', resolveCandidates: async () => [],
        };
        const failed = (kind: 'team' | 'group', retryable: boolean) => ({
            kind, title: kind, candidates: [], status: 'error' as const, resolved: true,
            error: { code: 'team_forbidden', message: 'Teams need a newer sign-in.', retryable },
            cursor: null, hasMore: true, loadingMore: false, resolverKey: kind, resolveCandidates: async () => [],
        });
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory: { sections: [people, failed('group', false), failed('team', false)] } })}
            actions={intent} presentation="compact" />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        // One cause, said once, with the Teams whose read it was; the Groups (found through the Teams) do not repeat it.
        expect(screen.getTextContent()).toContain('Teams need a newer sign-in.');
        expect(screen.findByTestId('session-access-directory-refusal:team')).not.toBeNull();
        expect(screen.findByTestId('session-access-directory-refusal:group')).toBeNull();
        for (const kind of ['team', 'group']) {
            expect(screen.findByTestId(`session-access-directory-retry:${kind}`)).toBeNull();
            expect(screen.findByTestId(`session-access-browse:${kind}`)).toBeNull();
        }
        // Sharing with a person stays available beside the refusal.
        expect(screen.findByTestId('session-access-browse:account')).not.toBeNull();

        await screen.update(<SessionAccessEditor model={model({ revision: 2, directory: { sections: [people, failed('group', true)] } })}
            actions={intent} presentation="compact" />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        await screen.pressByTestIdAsync('session-access-directory-retry:group');
        expect(intent.retryDirectory).toHaveBeenCalledWith('group');
        expect(screen.findByTestId('session-access-browse:group')).not.toBeNull();

        // One outage fails several directories: its one Retry asks all of them again.
        vi.mocked(intent.retryDirectory).mockClear();
        await screen.update(<SessionAccessEditor model={model({ revision: 3, directory: { sections: [people, failed('group', true), failed('team', true)] } })}
            actions={intent} presentation="compact" />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        expect(screen.findByTestId('session-access-directory-retry:group')).toBeNull();
        await screen.pressByTestIdAsync('session-access-directory-retry:team');
        expect(vi.mocked(intent.retryDirectory).mock.calls.map(([kind]) => kind).sort()).toEqual(['group', 'team']);
    });
    it('shows the full recovery instruction when adding a person to an older encrypted session fails', async () => {
        vi.useFakeTimers();
        const error = presentSessionAccessFailure(new HistoricalSessionSharingError());
        const person: SessionAccessCandidateRowModel = {
            principal: { ref: { kind: 'account', accountId: 'bob' }, key: 'account:bob', displayName: 'Bob',
                secondaryLabel: '@bob', accessibilityLabel: 'Bob, Account' },
            addition: { kind: 'allowed' }, operation: { kind: 'error', error },
        };
        const directory = { sections: [{
            kind: 'account' as const, title: 'People', candidates: [person], status: 'idle' as const, resolved: true,
            cursor: null, hasMore: false, loadingMore: false, resolverKey: 'people', resolveCandidates: async () => [person],
        }] };
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory })} actions={actions()}
            query={createSessionAccessQuery('bob')} presentation="full" />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        const subtitle = screen.findByTestId('session-access-candidate-account:bob')?.find(
            node => typeof node.type === 'string' && typeof node.props.children === 'string' && node.props.children.includes(error.message),
        );
        expect(subtitle).toBeTruthy();
        expect(subtitle!.props.numberOfLines).toBeUndefined();
    });
    it('says under a Team row which sign-in it needs and offers the way there instead of Add', async () => {
        vi.useFakeTimers();
        const intent = actions();
        const signIn = vi.fn();
        const willow: SessionAccessCandidateRowModel = {
            principal: { ref: { kind: 'team', teamId: 'willow' }, key: 'team:willow', displayName: 'Willow Design Studio', accessibilityLabel: 'Willow Design Studio, Team' },
            addition: { kind: 'allowed' },
            operation: { kind: 'error', error: { code: 'session_access_authentication_required',
                message: 'Willow Design Studio needs you signed in with Recovery key.', retryable: false,
                action: { label: 'Sign in to this Team', onPress: signIn } } },
        };
        const directory = { sections: [{
            kind: 'team' as const, title: 'Teams', candidates: [willow], status: 'idle' as const, resolved: true,
            cursor: null, hasMore: false, loadingMore: false, resolverKey: 'teams', resolveCandidates: async () => [willow],
        }] };
        const screen = await renderScreen(<SessionAccessEditor model={model({ directory })} actions={intent} presentation="compact" />);
        await flushHookEffects({ runOnlyPendingTimers: true });
        expect(screen.getTextContent()).toContain('Willow Design Studio needs you signed in with Recovery key.');
        expect(screen.findByTestId('session-access-add:team:willow')).toBeNull();
        await screen.pressByTestIdAsync('session-access-candidate-action:team:willow');
        expect(signIn).toHaveBeenCalledTimes(1);
        expect(intent.addPrincipal).not.toHaveBeenCalled();
    });
    it.each(['compact', 'full'] as const)('keeps acknowledged principals during search and failed refresh in %s', async (presentation) => {
        const intent = actions();
        const issue = { code: 'unavailable', message: 'Unavailable', retryable: true };
        const screen = await renderScreen(<SessionAccessEditor model={model({ content: { phase: 'error', hasLastAcknowledgedSnapshot: true, issue } })} actions={intent} presentation={presentation} />);
        expect(screen.findByTestId('session-access-grant-account:alice')).not.toBeNull();
        expect(screen.findByTestId('session-access-grant-team:acme')).not.toBeNull();
        expect(screen.findByTestId('session-access-editor:list:body')?.props.role).toBe('grid');

        // The recovery is the canonical refresh, and it is reachable rather than
        // decorative; a settled failure offers no retry that cannot succeed.
        await screen.pressByTestIdAsync(ISSUE_ROW_TEST_ID);
        expect(intent.retryContent).toHaveBeenCalledTimes(1);

        await screen.update(<SessionAccessEditor model={model({ revision: 2, content: { phase: 'error', hasLastAcknowledgedSnapshot: true, issue: { ...issue, retryable: false } } })} actions={intent} presentation={presentation} />);
        await screen.pressByTestIdAsync(ISSUE_ROW_TEST_ID);
        expect(intent.retryContent).toHaveBeenCalledTimes(1);
    });
    it('changes only the selected principal and keeps removal as two explicit intents', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={intent} presentation="compact" />);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        await screen.pressByTestIdAsync('session-access-level:account:alice:view');
        expect(intent.setAccessLevel).toHaveBeenCalledWith(alice.grant, 'view');
        expect(intent.setPermissionDelegation).not.toHaveBeenCalled();
        await screen.pressByTestIdAsync('session-access-remove:account:alice');
        expect(intent.requestRemove).toHaveBeenCalledWith(alice.grant);
        expect(intent.confirmRemove).not.toHaveBeenCalled();
        await screen.update(<SessionAccessEditor model={model({ revision: 2, grants: [{ ...alice, removal: { kind: 'confirming', consequences: [] } }, team] })} actions={intent} presentation="compact" />);
        await screen.pressByTestIdAsync('session-access-remove-confirm:account:alice');
        expect(intent.confirmRemove).toHaveBeenCalledWith(alice.grant);
    });
    it('offers the anchored composer editor a route into the full Collaboration surface', async () => {
        const intent = actions();
        const openFullSurface = vi.fn();
        const screen = await renderScreen(
            <SessionAccessEditor model={model()} query={createSessionAccessQuery('unrelated search')} actions={intent} presentation="compact" onOpenFullSurface={openFullSurface} />,
        );
        await screen.pressByTestIdAsync('session-access-open-collaboration');
        expect(openFullSurface).toHaveBeenCalledTimes(1);
        // The destination mounts its own controller, so what the person already
        // typed here is the one thing the handoff has to carry.
        expect(openFullSurface).toHaveBeenLastCalledWith({ query: 'unrelated search' });
        // The full surface is already the Collaboration destination, so it must
        // never offer to open itself.
        await screen.update(<SessionAccessEditor model={model({ revision: 2 })} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-open-collaboration')).toBeNull();
    });
    it('tags the person who is responsible for the Session in the access list', async () => {
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={actions()} presentation="full" responsibleAccountId="alice" />);
        expect(screen.getTextContent()).toContain('Responsible');
        await screen.update(<SessionAccessEditor model={model()} actions={actions()} presentation="full" responsibleAccountId={null} />);
        expect(screen.getTextContent()).not.toContain('Responsible');
    });
    it('explains a policy lock and exposes no read-only mutations', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-level:team:acme');
        expect(intent.explain).toHaveBeenCalledWith(team.level.kind === 'locked' ? team.level.reason : undefined);
        expect(intent.requestRemove).not.toHaveBeenCalled();
        await screen.update(<SessionAccessEditor model={model({ accessMode: 'read_only' })} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        expect(screen.findByTestId('session-access-level:account:alice:view')).toBeNull();
        expect(screen.findByTestId('session-access-remove:account:alice')).toBeNull();
    });
    it('links to a waiting approval and still lets somebody else be changed or removed', async () => {
        const intent = { ...actions(), openPendingApproval: vi.fn() };
        const screen = await renderScreen(<SessionAccessEditor model={model({
            pendingApproval: { artifactId: 'approval-1', serverId: 'home-one' },
        })} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-approval');
        expect(intent.openPendingApproval).toHaveBeenCalledTimes(1);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        expect(screen.findByTestId('session-access-level:account:alice:view')).not.toBeNull();
        expect(screen.findByTestId('session-access-remove:account:alice')).not.toBeNull();
    });
    it('offers the owner of a historical Session an explicit update for sharing', async () => {
        const intent = { ...actions(), updateHistoricalLayout: vi.fn() };
        const screen = await renderScreen(<SessionAccessEditor model={model({
            historicalLayout: { updating: false },
        })} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-historical-layout-update');
        expect(intent.updateHistoricalLayout).toHaveBeenCalledTimes(1);
    });
    it('keeps a required primary-Team context non-removable while still showing other Team choices', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model({ context: {
            primaryTeamId: 'acme',
            options: [
                { teamId: null, label: 'Private', blockedReason: { code: 'session_access_team_policy_required', message: 'Required by Team policy' } },
                { teamId: 'acme', label: 'Acme' },
                { teamId: 'design', label: 'Design' },
            ],
        } })} actions={intent} presentation="full" />);
        expect(screen.getTextContent()).toContain('Primary Team');
        expect(screen.findByTestId('session-access-context-personal')).toBeNull();
        await screen.pressByTestIdAsync('session-access-context');
        await screen.pressByTestIdAsync('session-access-context-personal');
        expect(intent.setContext).not.toHaveBeenCalled();
        expect(intent.explain).toHaveBeenCalledWith(expect.objectContaining({ code: 'session_access_team_policy_required' }));
        await screen.pressByTestIdAsync('session-access-context-design');
        expect(intent.setContext).toHaveBeenCalledWith('design');
    });
    it('says once, under the session context it belongs to, why this session cannot be shared further', async () => {
        const intent = actions();
        const archived = { code: 'session_access_context_team_archived', message: 'Product Reliability is archived.' };
        const screen = await renderScreen(<SessionAccessEditor model={model({
            context: { primaryTeamId: 'reliability', unavailableReason: archived, options: [
                { teamId: null, label: 'Private' },
                { teamId: 'reliability', label: 'Product Reliability', blockedReason: archived },
            ] },
            notice: { message: archived.message, reason: archived },
        })} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-context')?.props.accessibilityLabel ?? screen.getTextContent()).toContain('Product Reliability');
        expect(screen.getTextContent().split('Product Reliability is archived.').length - 1).toBe(1);
        await screen.pressByTestIdAsync('session-access-context-reason');
        expect(intent.explain).toHaveBeenCalledWith(archived);
    });
    it.each([
        ['archived', 'session_access_external_sharing_disabled', 'Harbor Freight Collective is archived.'],
        ['no longer available', 'session_access_context_policy_unavailable', 'Harbor Freight Collective is no longer available as a primary Team.'],
    ] as const)('says once, with the list open, why a primary Team that is %s cannot be chosen', async (_state, code, message) => {
        // The controller hands the option and the context equal reasons as separate objects.
        const screen = await renderScreen(<SessionAccessEditor model={model({
            context: { primaryTeamId: 'harbor', unavailableReason: { code, message }, options: [
                { teamId: null, label: 'No primary Team' },
                { teamId: 'harbor', label: 'Harbor Freight Collective', blockedReason: { code, message } },
            ] },
        })} actions={actions()} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-context');
        expect(screen.findByTestId('session-access-context-harbor')).not.toBeNull();
        expect(screen.getTextContent().split(message).length - 1).toBe(1);
    });
    it('renders context consequences and requires an explicit confirmation', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model({ context: {
            primaryTeamId: null,
            options: [{ teamId: null, label: 'Private' }, { teamId: 'acme', label: 'Acme' }],
            confirmation: {
                teamId: 'acme',
                label: 'Acme',
                consequences: ['Adds the Team policy access floor.', 'External sharing is disabled for this Team.'],
            },
        } })} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-editor:list:session-access:option:context-consequence:0')).not.toBeNull();
        expect(screen.findByTestId('session-access-editor:list:session-access:option:context-consequence:1')).not.toBeNull();
        await screen.pressByTestIdAsync('session-access-context-confirm');
        expect(intent.confirmContext).toHaveBeenCalledTimes(1);
        await screen.pressByTestIdAsync('session-access-context-cancel');
        expect(intent.cancelContext).toHaveBeenCalledTimes(1);
    });
    it('keeps the reviewed target visibly busy and prevents duplicate confirmation while saving', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model({ context: {
            primaryTeamId: null,
            options: [{ teamId: null, label: 'Private' }, { teamId: 'acme', label: 'Acme' }],
            operation: 'saving',
            confirmation: {
                teamId: 'acme',
                label: 'Acme',
                consequences: ['Adds the Team policy access floor.'],
            },
        } })} actions={intent} presentation="compact" />);

        await screen.pressByTestIdAsync('session-access-context');

        expect(screen.findByTestId('session-access-context-acme')?.props.accessibilityState)
            .toEqual(expect.objectContaining({ disabled: true, busy: true }));
        expect(screen.findByTestId('session-access-context-confirm')?.props.accessibilityState)
            .toEqual(expect.objectContaining({ disabled: true }));
        expect(screen.findByTestId('session-access-context-cancel')?.props.accessibilityState)
            .toEqual(expect.objectContaining({ disabled: true }));
    });
    it('keeps a blocked creation draft recoverable through the mounted editor', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor
            model={model({ accessMode: 'read_only', notice: { message: 'Choose Private to continue.', action: 'clear_access' } })}
            actions={intent}
            presentation="compact"
        />);
        await screen.pressByTestIdAsync('session-access-clear-draft');
        expect(intent.clearAccess).toHaveBeenCalledTimes(1);
    });
    it('exposes the Session aggregate, its preparation action, and the explicit all-people view', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor
            model={model({ encryption: {
                statusKey: 'needs_attention',
                summaryLabel: '4 prepared · 2 pending',
                accessibilityLabel: 'Encrypted access: 4 prepared · 2 pending',
                actionLabel: 'Prepare now',
                showAllLabel: 'Show all people',
                recipientsView: 'exceptions',
            } })}
            actions={intent}
            presentation="full"
        />);
        expect(screen.findByTestId('session-access-encryption-summary')).toBeTruthy();
        await screen.pressByTestIdAsync('session-access-prepare');
        await screen.pressByTestIdAsync('session-access-show-all-recipients');
        expect(intent.prepareAccess).toHaveBeenCalledTimes(1);
        expect(intent.toggleAllRecipients).toHaveBeenCalledTimes(1);
    });

    it('attaches a known direct recipient state to its grant with one preparation control', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model({ encryption: {
            statusKey: 'needs_attention', summaryLabel: '1 pending', accessibilityLabel: 'Encrypted access: 1 pending',
            actionLabel: 'Prepare now', showAllLabel: 'Show all people', recipientsView: 'exceptions',
            recipients: { rows: [{ recipientAccountId: 'alice', state: 'pending', label: 'Alice',
                stateLabel: 'Encrypted access pending', accessibilityLabel: 'Alice: Encrypted access pending', actionLabel: 'Prepare now' }],
                hasMore: false, loading: false },
        } })} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-recipient-alice')).toBeNull();
        expect(screen.findByTestId('session-access-prepare')).toBeNull();
        const grant = screen.findByTestId('session-access-grant-account:alice');
        expect(grant).not.toBeNull();
        expect(screen.getTextContent()).toContain('Encrypted access pending');
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        await screen.pressByTestIdAsync('session-access-reprepare-alice');
        expect(intent.prepareAccess).toHaveBeenCalledWith('alice');
        await screen.pressByTestIdAsync('session-access-show-all-recipients');
        expect(intent.toggleAllRecipients).toHaveBeenCalledTimes(1);
    });

    it('offers the share on the row of a person the Session was never shared with, and only there', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model({ grants: [team], encryption: {
            statusKey: 'needs_attention', summaryLabel: '2 pending', accessibilityLabel: 'Encrypted access: 2 pending',
            actionLabel: 'Prepare now', showAllLabel: 'Show all people', recipientsView: 'exceptions',
            recipients: { rows: [
                { recipientAccountId: 'bo', state: 'not_shared', label: 'Bo', stateLabel: 'Waiting for you to share', accessibilityLabel: 'Bo: Waiting for you to share', actionLabel: 'Share with Bo' },
                { recipientAccountId: 'cy', state: 'pending', label: 'Cy', stateLabel: 'Encrypted access pending', accessibilityLabel: 'Cy: Encrypted access pending', actionLabel: 'Prepare now' },
            ], hasMore: false, loading: false },
        } })} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-recipient-cy')).toBeNull();
        await screen.pressByTestIdAsync('session-access-reprepare-bo');
        expect(intent.prepareAccess).toHaveBeenCalledWith('bo');
    });

    it.each([
        { audience: 'a Team recipient with no direct grant', grants: [team], hasMore: false, directGrant: false },
        { audience: 'a partial recipient page', grants: [alice], hasMore: true, directGrant: true },
    ])('keeps audience preparation reachable for $audience while its diagnostic is folded', async ({ grants, hasMore, directGrant }) => {
        const intent = actions();
        const accessModel = model({ grants, encryption: {
            statusKey: 'needs_attention', summaryLabel: '1 pending', accessibilityLabel: 'Encrypted access: 1 pending',
            actionLabel: 'Prepare now', showAllLabel: 'Show all people', recipientsView: 'exceptions',
            recipients: { rows: [{ recipientAccountId: 'alice', state: 'pending', label: 'Alice',
                stateLabel: 'Encrypted access pending', accessibilityLabel: 'Alice: Encrypted access pending', actionLabel: 'Prepare now' }],
                hasMore, loading: false },
        } });
        const screen = await renderScreen(<SessionAccessEditor model={accessModel} actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-recipient-alice')).toBeNull();
        await screen.pressByTestIdAsync('session-access-prepare');
        expect(intent.prepareAccess).toHaveBeenCalledWith();
        expect(screen.findByTestId('session-access-reprepare-alice')).toBeNull();
        await screen.pressByTestIdAsync('session-access-show-all-recipients');
        expect(intent.toggleAllRecipients).toHaveBeenCalledTimes(1);
        await screen.update(<SessionAccessEditor model={{ ...accessModel,
            encryption: { ...accessModel.encryption!, recipientsView: 'all', showAllLabel: 'Hide people' } }}
            actions={intent} presentation="full" />);
        expect(screen.findByTestId('session-access-recipient-alice')).not.toBeNull();
        expect(screen.findByTestId('session-access-grant-account:alice') !== null).toBe(directGrant);
    });

    it('announces the material preparation transitions and stays silent through progress', async () => {
        const intent = actions();
        const preparing = (preparedCount: number) => model({ encryption: {
            statusKey: 'preparing' as const,
            summaryLabel: 'Preparing encrypted access…',
            accessibilityLabel: `Preparing encrypted access… ${preparedCount} of 3`,
            progressLabel: `Preparing encrypted access… ${preparedCount} of 3`,
            showAllLabel: 'Show all people',
            recipientsView: 'exceptions' as const,
        } });
        const screen = await renderScreen(<SessionAccessEditor
            model={preparing(1)} actions={intent} presentation="full" />);
        expect(announceAccessibilityMessage).not.toHaveBeenCalled();

        // Committed-count ticks are not a transition.
        await screen.update(<SessionAccessEditor model={preparing(2)} actions={intent} presentation="full" />);
        expect(announceAccessibilityMessage).not.toHaveBeenCalled();

        await screen.update(<SessionAccessEditor model={model({ encryption: {
            statusKey: 'ready',
            summaryLabel: 'Encrypted access prepared',
            accessibilityLabel: 'Encrypted access prepared',
            announcement: 'Encrypted access preparation complete.',
            showAllLabel: 'Show all people',
            recipientsView: 'exceptions',
        } })} actions={intent} presentation="full" />);
        expect(announceAccessibilityMessage).toHaveBeenCalledTimes(1);
        expect(announceAccessibilityMessage).toHaveBeenCalledWith('Encrypted access preparation complete.');
        // Everybody can read it: nothing to report, and the list per person stays reachable.
        expect(screen.findByTestId('session-access-encryption-summary')).toBeNull();
        await screen.pressByTestIdAsync('session-access-show-all-recipients');
        expect(intent.toggleAllRecipients).toHaveBeenCalledTimes(1);

        // A later page of the same settled state announces nothing more.
        await screen.update(<SessionAccessEditor model={model({ encryption: {
            statusKey: 'ready',
            summaryLabel: 'Encrypted access prepared',
            accessibilityLabel: 'Encrypted access prepared',
            announcement: 'Encrypted access preparation complete.',
            showAllLabel: 'Hide people',
            recipientsView: 'all',
            recipients: { rows: [], hasMore: false, loading: false },
        } })} actions={intent} presentation="full" />);
        expect(announceAccessibilityMessage).toHaveBeenCalledTimes(1);
        expect(screen.findByTestId('session-access-encryption-summary')).not.toBeNull();
    });

    it('pages the diagnostic and lets a manager reprepare structurally prepared recipients', async () => {
        const intent = actions();
        const diagnostic = model({ encryption: {
                statusKey: 'needs_attention',
                summaryLabel: '4 prepared · 2 pending',
                accessibilityLabel: 'Encrypted access: 4 prepared · 2 pending',
                showAllLabel: 'Hide people',
                recipientsView: 'all',
                recipients: {
                    rows: [{
                        recipientAccountId: 'account-pending', state: 'pending',
                        label: 'Ada Lovelace', stateLabel: 'Encrypted access pending',
                        accessibilityLabel: 'Ada Lovelace: Encrypted access pending',
                        actionLabel: 'Prepare now',
                    }, {
                        recipientAccountId: 'account-ready', state: 'prepared',
                        label: 'Grace Hopper', stateLabel: 'Encrypted access prepared',
                        accessibilityLabel: 'Grace Hopper: Encrypted access prepared',
                    }],
                    hasMore: true,
                    loading: false,
                },
            } });
        const render = (value: SessionAccessEditorModel) => <SessionAccessEditor
            model={value}
            actions={intent}
            presentation="full"
        />;
        const screen = await renderScreen(render(diagnostic));
        expect(screen.findByTestId('session-access-recipient-account-pending')).toBeTruthy();
        const prepare = screen.findByTestId('session-access-reprepare-account-pending')!;
        // Disabled is inherited by assistive technology: an enabled child cannot override it.
        for (let node: typeof prepare | null = prepare; node; node = node.parent) {
            expect(node.props['aria-disabled']).not.toBe(true);
            expect(node.props.accessibilityState?.disabled).not.toBe(true);
        }
        await screen.update(render({ ...diagnostic, encryption: {
            ...diagnostic.encryption!, progressLabel: 'Preparing encrypted access',
        } }));
        const busyButton = screen.root.findAll((node) => typeof node.type === 'string'
            && node.props.testID === 'session-access-reprepare-account-pending').at(-1)!;
        expect(busyButton.props.accessibilityState.disabled).toBe(true);
        await screen.update(render(diagnostic));
        // The row model decides the affordance: this fixture gives the delivered row none.
        await screen.pressByTestIdAsync('session-access-reprepare-account-pending');
        expect(intent.prepareAccess).toHaveBeenCalledWith('account-pending');
        expect(screen.findByTestId('session-access-reprepare-account-ready')).toBeNull();
        await screen.pressByTestIdAsync('session-access-recipients-more');
        expect(intent.loadMoreRecipients).toHaveBeenCalledTimes(1);
    });

    it('marks a retained roster stale while the Home is unreachable instead of reading as current', async () => {
        const screen = await renderScreen(<SessionAccessEditor
            model={model({ content: {
                phase: 'error',
                hasLastAcknowledgedSnapshot: true,
                issue: { code: 'session_access_failed', message: 'Something went wrong', retryable: true },
            } })}
            actions={actions()}
            presentation="full"
        />);

        // Last-good rows stay (never an authoritative empty roster), but they must not
        // read as the current answer — the same de-emphasis presence already uses.
        expect(screen.findByTestId('session-access-grant-account:alice')).toBeTruthy();
        // The shared list primitive owns section-title casing, so the contract is the
        // projected content, not how ItemGroup renders its heading.
        expect(screen.getTextContent().toLowerCase()).toContain('may be out of date');
    });

    it('gives every principal row its identity visual without adding a second accessible name', async () => {
        vi.useFakeTimers();
        const aliceWithAvatar: SessionAccessGrantRowModel = {
            ...alice,
            principal: { ...alice.principal, avatar: { id: 'alice', imageUrl: 'https://cdn.example/alice.png' } },
        };
        const candidate: SessionAccessCandidateRowModel = {
            principal: { ref: { kind: 'group', teamId: 'acme', groupId: 'dev' }, key: 'group:acme:dev',
                displayName: 'Developers', accessibilityLabel: 'Developers, Acme Group' },
            addition: { kind: 'allowed' }, operation: { kind: 'idle' },
        };
        const directory = { sections: [{
            kind: 'group' as const, title: 'Groups', candidates: [candidate], status: 'idle' as const,
            cursor: null, hasMore: false, loadingMore: false,
            resolverKey: 'home-one:group', resolveCandidates: async () => [candidate],
        }] };
        const screen = await renderScreen(<SessionAccessEditor model={model({
            owner: { principal: { ref: { kind: 'account', accountId: 'owner' }, key: 'account:owner',
                displayName: 'Owner', accessibilityLabel: 'Owner, Account', avatar: { id: 'owner' } } },
            grants: [aliceWithAvatar, team], directory,
        })} actions={actions()} presentation="full" />);
        await flushHookEffects({ runOnlyPendingTimers: true });

        for (const key of ['account:owner', 'account:alice', 'team:acme']) {
            const visual = screen.findByTestId(`session-access-principal-visual:${key}`);
            expect(visual).not.toBeNull();
            // The row's own accessibilityLabel stays the single accessible name.
            expect(visual?.props.accessibilityElementsHidden).toBe(true);
        }
        await screen.pressByTestIdAsync('session-access-browse:group');
        await flushHookEffects({ runOnlyPendingTimers: true });
        expect(screen.findByTestId('session-access-principal-visual:group:acme:dev')?.props.accessibilityElementsHidden).toBe(true);
    });

    it('moves selection off an acknowledged removal and announces it, never on an ordinary row mutation', async () => {
        const intent = actions();
        const screen = await renderScreen(<SessionAccessEditor model={model()} actions={intent} presentation="full" />);
        await screen.pressByTestIdAsync('session-access-grant-account:alice');
        expect(screen.findByTestId('session-access-remove:account:alice')).not.toBeNull();

        // An acknowledged level change republishes the same row: the open body and
        // the selection anchor must survive it untouched.
        await screen.update(<SessionAccessEditor actions={intent} presentation="full" model={model({
            revision: 2,
            grants: [{ ...alice, level: { kind: 'editable', value: 'view', options: alice.level.kind === 'editable' ? alice.level.options : [] } }, team],
        })} />);
        expect(announceAccessibilityMessage).not.toHaveBeenCalled();
        expect(screen.findByTestId('session-access-remove:account:alice')).not.toBeNull();

        await screen.update(<SessionAccessEditor model={model({ revision: 3, grants: [team] })} actions={intent} presentation="full" />);
        expect(announceAccessibilityMessage).toHaveBeenCalledWith(expect.stringContaining('Alice'));
        // Selection moved to the next remaining grant, so that row's body is the open one.
        expect(screen.findByTestId('session-access-remove-reason:team:acme')).not.toBeNull();
        expect(screen.findByTestId('session-access-remove:account:alice')).toBeNull();
    });
});
