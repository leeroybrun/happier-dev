import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import renderer, { act } from 'react-test-renderer';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions';

import { SessionWorkStateContent } from './SessionWorkStateContent';
import { SessionWorkStatePopover } from './SessionWorkStatePopover';
import { groupWorkByState, projectWork, type WorkReportSessionSource } from '@/components/sessions/work/workProjection';
import { readSessionWorkStatusFacts } from '@/components/work/status/sessionWorkStatusFacts';
import { createSessionListRenderableSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const confirm = vi.hoisted(() => vi.fn());
const alert = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn(() => 'modal'));

vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({
    spies: { alert, confirm, show },
}).module);

vi.mock('@/text', async () => (await import('@/dev/testkit/mocks/text')).installTextModuleMock({
    translate: (key, params) => {
        if (key === 'session.workState.goal.budgetProgress' && params?.used && params?.budget) {
            return `${params.used} / ${params.budget}`;
        }
        if (key === 'session.workState.goal.tokensSuffix' && params?.count != null) {
            return `${params.count} tokens`;
        }
        return `${key}:${params?.title ?? ''}`;
    },
})());

vi.mock('@/components/ui/popover', async () => ({
    ...await import('@/components/ui/popover/modalAwareFloatingPopoverPortalOptions'),
    Popover: (props: any) => React.createElement('Popover', props, props.open ? (
        typeof props.children === 'function' ? props.children({ maxHeight: 360 }) : props.children
    ) : null),
}));

vi.mock('@/components/ui/overlays/FloatingOverlay', () => ({
    FloatingOverlay: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('FloatingOverlay', props, props.children),
}));

vi.mock('@/components/ui/text/Text', () => ({
    Text: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('Text', props, props.children),
    TextInput: (props: Record<string, unknown>) => React.createElement('TextInput', props, null),
}));

vi.mock('@/components/sessions/agentInput/components/AgentInputContentPopover', () => ({
    AgentInputContentPopover: (props: Record<string, unknown> & {
        content: () => React.ReactNode;
        onRequestClose: () => void | Promise<void>;
    }) => React.createElement(
        'AgentInputContentPopover',
        { testID: props.testID, onRequestClose: props.onRequestClose, header: props.header },
        props.content(),
    ),
}));

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).installReactNativeWebMock({
    View: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('View', props, props.children),
    Pressable: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('Pressable', props, props.children),
    ScrollView: (props: Record<string, unknown> & { children?: React.ReactNode }) =>
        React.createElement('ScrollView', props, props.children),
})());

vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).installUnistylesMock()());

const WORK_NOW = Date.now();

function workReport(sessionId: string, title: string, turn: 'in_progress' | 'completed' | 'needs_you'): WorkReportSessionSource {
    return {
        sessionId,
        managerSessionId: 'lead',
        title,
        agentId: 'claude',
        facts: [],
        atMs: WORK_NOW,
        statusFacts: readSessionWorkStatusFacts(createSessionListRenderableSessionFixture({
            id: sessionId,
            active: true,
            activeAt: WORK_NOW,
            ...(turn === 'needs_you'
                ? { latestTurnStatus: undefined, updatedAt: WORK_NOW, hasPendingPermissionRequests: true, pendingRequestObservedAt: WORK_NOW }
                : { latestTurnStatus: turn, latestTurnStatusObservedAt: WORK_NOW }),
        }), WORK_NOW),
        stalled: false,
        archived: false,
    };
}

function collectText(value: unknown): string {
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (!value || typeof value !== 'object') return '';
    if (Array.isArray(value)) return value.map(collectText).join(' ');
    const record = value as { children?: unknown };
    return collectText(record.children);
}

/**
 * Pause/Resume, Complete, and Clear live in the goal header's `⋯` overflow menu (U-5). The menu
 * items (which keep the `session-goal-*-button` testIDs) mount only once the menu is opened, so
 * behavior assertions targeting those ids must open the menu first.
 */
function openGoalActionsMenu(tree: renderer.ReactTestRenderer | undefined): void {
    act(() => {
        tree?.root.findByProps({ testID: 'session-goal-actions-overflow' }).props.onPress();
    });
}

describe('SessionWorkStatePopover', () => {
    beforeEach(() => {
        alert.mockReset();
        confirm.mockReset();
    });

    it('names each worker that needs you and each running worker, and opens Work from a row (lab S2)', async () => {
        const openWork = vi.fn();
        const groups = groupWorkByState(projectWork({
            sessionId: 'lead',
            reportSessions: [
                workReport('smoke', 'Smoke test on Pixel 8', 'needs_you'),
                workReport('shots', 'Store screenshots for 0.3', 'in_progress'),
                workReport('build', 'Build iOS 0.3.0-rc.2', 'completed'),
            ],
            agentEntries: [],
            workflowHeadlineRuns: [],
            managedRuns: [],
            ownTriggerRunIds: new Set(),
            describeAgentStatus: () => 'Running',
            describeProgress: ({ completed, total }) => `${completed} of ${total}`,
        }));
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover open anchorRef={{ current: null }}
                snapshot={null} onRequestClose={() => {}}
                work={{ needsYou: groups.needsYou, running: groups.working, onOpenWork: openWork }} />);
        });
        const needsYou = tree!.root.findByProps({ testID: 'session-work-state-needs-you' });
        const running = tree!.root.findByProps({ testID: 'session-work-state-running-workers' });
        const rowKeys = (section: renderer.ReactTestInstance) => section
            .findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('session-work-row:'))
            .map((node) => node.props.testID as string);
        expect(new Set(rowKeys(needsYou))).toEqual(new Set(['session-work-row:session:smoke']));
        expect(new Set(rowKeys(running))).toEqual(new Set(['session-work-row:session:shots']));
        // Settled work is not listed here: Work keeps it.
        expect(tree!.root.findAllByProps({ testID: 'session-work-row:session:build' })).toHaveLength(0);
        // Listed workers are content: the popover never also says there is nothing here.
        expect(tree!.root.findAllByProps({ testID: 'session-work-state-empty' })).toHaveLength(0);
        expect(tree?.root.findAllByProps({ testID: 'session-work-state-bot-header' })).toHaveLength(0);
        await act(async () => running.findByProps({ testID: 'session-work-row:session:shots' }).props.onPress());
        expect(openWork).toHaveBeenCalledOnce();
        await act(async () => tree?.unmount());
    });

    it('leads to a running setup and its output', async () => {
        const openWork = vi.fn();
        const close = vi.fn();
        show.mockClear();
        const snapshot: ActionOperationSnapshotV1 = {
            version: 1, operationId: 'start', revision: 1, actionId: 'session.spawn_new', state: 'running',
            scope: { accountId: 'account', machineId: 'machine' }, title: 'Create Session', createdAt: 1, startedAt: 1, cancellation: 'supported',
            domainRef: { kind: 'projectCommand', purpose: 'setup', serverId: 'home', machineId: 'machine', workspaceRefId: 'workspace',
                cwd: '/repo', destinationSessionId: 'lead', terminalId: 'terminal' },
        };
        const projection = projectWork({
            sessionId: 'lead', serverId: 'home', accountId: 'account',
            reportSessions: [], agentEntries: [], workflowHeadlineRuns: [], managedRuns: [], ownTriggerRunIds: new Set(),
            actionOperations: [{ serverId: 'home', snapshot, observation: 'available', isUnavailableProjection: false }],
            describeAgentStatus: () => 'Running',
            describeProgress: ({ completed, total }) => `${completed} of ${total}`,
        });
        // The line that opens this popover counts the setup.
        expect(projection.summary.outstanding).toBe(1);
        const groups = groupWorkByState(projection);
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover open anchorRef={{ current: null }}
                snapshot={null} onRequestClose={close}
                work={{ needsYou: groups.needsYou, running: groups.working, onOpenWork: openWork }} />);
        });
        const row = tree!.root.findByProps({ testID: `session-work-row:${projection.projectCommands[0]!.key}` });
        await act(async () => row.props.onPress());
        expect(show).toHaveBeenCalledWith(expect.objectContaining({
            props: expect.objectContaining({ serverId: 'home', operationId: 'start' }),
        }));
        expect(close).toHaveBeenCalledOnce();
        expect(openWork).not.toHaveBeenCalled();
        await act(async () => tree?.unmount());
    });

    it('hosts the Bot identity and actions inside the work state popover', async () => {
        const togglePause = vi.fn();
        const openWork = vi.fn();
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover open anchorRef={{ current: null }}
                snapshot={null} onRequestClose={() => {}}
                {...{ bot: { name: 'Patch reviewer', purpose: 'Reviews changes', paused: true,
                    onTogglePause: togglePause, onOpenWork: openWork } }} />);
        });
        // One identity row leads the popover: name and purpose on it, never a second card or a repeated title band.
        expect(tree?.root.findByProps({ testID: 'session-work-state-popover-surface' }).props.header)
            .toMatchObject({ title: 'Patch reviewer', placement: 'label' });
        const header = tree!.root.findByProps({ testID: 'session-work-state-bot-header' });
        expect(header.findAll((node) => node.props.children === 'Patch reviewer')).not.toHaveLength(0);
        expect(header.findAll((node) => node.props.children === 'Reviews changes')).not.toHaveLength(0);
        await act(async () => {
            tree?.root.findAllByProps({ testID: 'session-work-state-bot-toggle-pause' })[0]?.props.onPress();
            tree?.root.findAllByProps({ testID: 'session-work-state-bot-open-work' })[0]?.props.onPress();
        });
        expect(togglePause).toHaveBeenCalledOnce();
        expect(openWork).toHaveBeenCalledOnce();
        await act(async () => tree?.unmount());
    });

    it('marks the primary pending work-state item as selected in the grouped snapshot list', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'opencode',
                    updatedAt: 10,
                    primaryItemId: 'todo:pending',
                    items: [
                        { id: 'todo:pending', kind: 'todo', origin: 'vendor', status: 'pending', title: 'Draft implementation', updatedAt: 8 },
                        { id: 'todo:done', kind: 'todo', origin: 'vendor', status: 'complete', title: 'Read plan', updatedAt: 7 },
                    ],
                }}
                editableGoal={false}
                onRequestClose={vi.fn()}
            />);
        });

        const pendingRow = tree?.root.findByProps({ testID: 'session-work-state-item-todo-pending' });
        const doneGroup = tree?.root.findByProps({ testID: 'session-work-state-group-done' });

        expect(pendingRow?.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
        expect(doneGroup).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('renders work-state todos with the same checklist semantics as transcript todos', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'opencode',
                    updatedAt: 10,
                    primaryItemId: 'todo:active',
                    items: [
                        { id: 'todo:done', kind: 'todo', origin: 'vendor', status: 'complete', title: 'Read plan', updatedAt: 7 },
                        { id: 'todo:active', kind: 'todo', origin: 'vendor', status: 'active', title: 'Run focused tests', updatedAt: 9 },
                        { id: 'todo:pending', kind: 'todo', origin: 'vendor', status: 'pending', title: 'Draft implementation', updatedAt: 8 },
                    ],
                }}
                editableGoal={false}
                onRequestClose={vi.fn()}
            />);
        });

        const text = collectText(tree?.toJSON());
        expect(text).toContain('☑ Read plan');
        expect(text).toContain('☐ Run focused tests');
        expect(text).toContain('☐ Draft implementation');

        act(() => tree?.unmount());
    });

    it('keeps dirty goal edits when outside close is cancelled', async () => {
        confirm.mockResolvedValueOnce(false);
        const onRequestClose = vi.fn();
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        const editButton = tree?.root.findByProps({ testID: 'session-goal-edit-button' });
        await act(async () => {
            await editButton?.props.onPress();
        });
        const input = tree?.root.findByProps({ testID: 'session-goal-objective-input' });
        const popover = tree?.root.findByProps({ testID: 'session-work-state-popover-surface' });
        act(() => {
            input?.props.onChangeText('Ship better goals');
        });
        await act(async () => {
            await popover?.props.onRequestClose();
        });

        expect(confirm).toHaveBeenCalled();
        expect(onRequestClose).not.toHaveBeenCalled();

        act(() => tree?.unmount());
    });

    it('keeps an existing goal in read mode until the user edits it', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(() => tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toThrow();
        openGoalActionsMenu(tree);
        expect(tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();
        const editButton = tree?.root.findByProps({ testID: 'session-goal-edit-button' });
        await act(async () => {
            await editButton?.props.onPress();
        });
        expect(tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toBeTruthy();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-edit-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-goal-cancel-edit-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('does not duplicate an editable goal in the grouped work-state list', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                        { id: 'todo:active', kind: 'todo', origin: 'vendor', status: 'active', title: 'Run focused tests', updatedAt: 9 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(() => tree?.root.findByProps({ testID: 'session-work-state-item-goal-codex' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-work-state-item-todo-active' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('hides the empty goal creation form in the status popover before a goal exists', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={null}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(() => tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-save-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toThrow();

        act(() => tree?.unmount());
    });

    it('keeps the AgentInput goal-chip content as the set-first-goal affordance', async () => {
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                requestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' })).toBeTruthy();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toThrow();

        act(() => tree?.unmount());
    });

    it('renders the set-first-goal form as creation-only: no usage metrics, budget collapsed, cancel available', async () => {
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                requestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        // The confusing pre-goal usage cards are gone: no time/tokens metadata before a goal exists.
        expect(() => tree?.root.findByProps({ testID: 'session-goal-usage-meta' })).toThrow();
        // Budget is a collapsed optional disclosure, not a competing primary control.
        expect(tree?.root.findByProps({ testID: 'session-goal-budget-disclosure' })).toBeTruthy();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-budget-input' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-goal-cancel-button' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('hides the budget editor on the chip Set-goal form when a restricted provider profile is supplied (QA-CHIP-2)', async () => {
        // No goal item (set-first-goal form). WITHOUT a profile → Codex full surface → budget disclosure.
        let codexTree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            codexTree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                requestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });
        expect(codexTree?.root.findByProps({ testID: 'session-goal-budget-disclosure' })).toBeTruthy();
        act(() => codexTree?.unmount());

        // WITH the Claude restricted profile → no budget editor on the same set-goal form.
        let claudeTree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            claudeTree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                goalActionCapabilityProfile={{ canEdit: true, canStop: false, canClear: true, canConfigureBudget: false }}
                requestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });
        expect(() => claudeTree?.root.findByProps({ testID: 'session-goal-budget-disclosure' })).toThrow();
        expect(() => claudeTree?.root.findByProps({ testID: 'session-goal-budget-input' })).toThrow();
        act(() => claudeTree?.unmount());
    });

    it('routes the set-first-goal Cancel through the dirty-close guard when a draft was typed (U-1)', async () => {
        confirm.mockResolvedValueOnce(false);
        const requestClose = vi.fn();
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                requestClose={requestClose}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Draft objective');
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-cancel-button' }).props.onPress();
        });

        // A typed-but-unsaved draft must prompt the discard confirm; declining keeps the surface open.
        expect(confirm).toHaveBeenCalled();
        expect(requestClose).not.toHaveBeenCalled();

        act(() => tree?.unmount());
    });

    it('closes the set-first-goal form directly on Cancel when no draft was typed (U-1)', async () => {
        const requestClose = vi.fn();
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStateContent
                snapshot={null}
                editableGoal
                requestClose={requestClose}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-cancel-button' }).props.onPress();
        });

        // Nothing typed → not dirty → close directly with no discard prompt.
        expect(confirm).not.toHaveBeenCalled();
        expect(requestClose).toHaveBeenCalledTimes(1);

        act(() => tree?.unmount());
    });

    it('separates the goal from workflows only when the workflow section has content', async () => {
        const props = {
            open: true,
            anchorRef: { current: null },
            snapshot: {
                v: 1,
                backendId: 'claude',
                updatedAt: 10,
                primaryItemId: 'goal:1',
                items: [{ id: 'goal:1', kind: 'goal', origin: 'vendor', status: 'active', title: 'Review the work', updatedAt: 10 }],
            },
            editableGoal: true,
            onSetGoal: async () => ({ ok: true }),
            workflowActivity: { headline: null, activeRuns: [], runDetailById: new Map(), loadedRunsById: new Map() },
            managedWorkflowRuns: {
                phase: 'loaded',
                runs: [],
                attentionRunIds: new Set<string>(),
                refreshFailed: false,
                retry: () => {},
            },
            onOpenManagedWorkflowRun: () => {},
            onRequestClose: () => {},
        } satisfies React.ComponentProps<typeof SessionWorkStatePopover>;

        let tree!: renderer.ReactTestRenderer;
        await act(async () => { tree = renderer.create(<SessionWorkStatePopover {...props} />); });
        try {
            expect(collectText(tree.toJSON())).toContain('Review the work');
            expect(tree.root.findAllByProps({ testID: 'session-work-state-divider-workflow' })).toHaveLength(0);

            await act(async () => {
                tree.update(<SessionWorkStatePopover {...props}
                    managedWorkflowRuns={{ ...props.managedWorkflowRuns, refreshFailed: true }} />);
            });
            expect(tree.root.findAllByProps({ testID: 'session-work-state-divider-workflow' }).length).toBeGreaterThan(0);
            expect(tree.root.findAllByProps({ testID: 'session-managed-workflows-error' }).length).toBeGreaterThan(0);
        } finally {
            await act(async () => tree.unmount());
        }
    });

    it('never renders the empty set-goal form in the work-state popover, even with only non-goal items (U-17)', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'claude',
                    updatedAt: 10,
                    primaryItemId: 'task:active',
                    items: [
                        { id: 'task:active', kind: 'task', origin: 'vendor', status: 'active', title: 'Run focused tests', updatedAt: 10 },
                        { id: 'todo:pending', kind: 'todo', origin: 'vendor', status: 'pending', title: 'Draft implementation', updatedAt: 9 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        // The set-goal form belongs only to the goal chip. With no goal item the work-state popover
        // must render its task list but NEVER the empty creation form (no input, no set/cancel button).
        expect(() => tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-save-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-cancel-button' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-work-state-item-task-active' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('renders the muted empty placeholder when there is no goal, no workflow, and no tasks (F3/U-15)', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'claude',
                    updatedAt: 10,
                    primaryItemId: null,
                    items: [],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(tree?.root.findByProps({ testID: 'session-work-state-empty' })).toBeTruthy();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-actions-overflow' })).toThrow();

        act(() => tree?.unmount());
    });

    it('keeps the AgentInput goal-chip set-first-goal affordance even when a task is primary', async () => {
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStateContent
                snapshot={{
                    v: 1,
                    backendId: 'claude',
                    updatedAt: 10,
                    primaryItemId: 'task:active',
                    items: [
                        { id: 'task:active', kind: 'task', origin: 'vendor', status: 'active', title: 'Run focused tests', updatedAt: 10 },
                    ],
                }}
                editableGoal
                requestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(tree?.root.findByProps({ testID: 'session-goal-objective-input' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-work-state-item-task-active' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it.each([true, false])('names the goal state once: the card drops it when the badge already says it (R4, badge says it: %s)', async anchorNamesGoalStatus => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                anchorNamesGoalStatus={anchorNamesGoalStatus}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'blocked', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        const text = collectText(tree?.toJSON());
        if (anchorNamesGoalStatus) expect(text).not.toContain('session.workState.goal.statusBlocked:');
        else expect(text).toContain('session.workState.goal.statusBlocked:');
        expect(text).toContain('session.workState.goal.title:');

        act(() => tree?.unmount());
    });

    it('shows complete goals as complete and hides pause controls', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'complete', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        expect(collectText(tree?.toJSON())).toContain('session.workState.goal.statusComplete:');
        openGoalActionsMenu(tree);
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-edit-button' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('removes an exhausted budget before resuming a budget-limited goal', async () => {
        confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        {
                            id: 'goal:codex',
                            kind: 'goal',
                            origin: 'vendor',
                            status: 'blocked',
                            statusReason: 'budgetLimited',
                            title: 'Ship goals',
                            tokenBudget: 1_000,
                            tokensUsed: 1_000,
                            updatedAt: 10,
                        },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        expect(collectText(tree?.toJSON())).toContain('session.workState.goal.statusBudgetLimited:');
        openGoalActionsMenu(tree);
        const resumeButton = tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' });
        expect(collectText(tree?.toJSON())).toContain('session.workState.goal.resume:');
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-edit-button' })).toBeTruthy();

        await act(async () => {
            await resumeButton?.props.onPress();
        });

        expect(onSetGoal).not.toHaveBeenCalled();

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' }).props.onPress();
        });

        expect(confirm).toHaveBeenLastCalledWith(
            'session.workState.goal.statusBudgetLimited:',
            'session.workState.goal.budgetReachedBody:',
            {
                cancelText: 'common.cancel:',
                confirmText: 'session.workState.goal.removeBudgetAndResume:',
            },
        );
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(onSetGoal).toHaveBeenCalledWith({ status: 'active', tokenBudget: null }, expect.any(AbortSignal));

        act(() => tree?.unmount());
    });

    it.each(['blocked', 'usageLimited'] as const)('resumes a %s goal without changing its budget', async (statusReason) => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [{
                        id: 'goal:codex',
                        kind: 'goal',
                        origin: 'vendor',
                        status: 'blocked',
                        statusReason,
                        title: 'Ship goals',
                        updatedAt: 10,
                    }],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        openGoalActionsMenu(tree);
        const resumeButton = tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' });
        expect(collectText(tree?.toJSON())).toContain('session.workState.goal.resume:');

        await act(async () => {
            await resumeButton?.props.onPress();
        });

        expect(confirm).not.toHaveBeenCalled();
        expect(onSetGoal).toHaveBeenCalledWith({ status: 'active' }, expect.any(AbortSignal));

        act(() => tree?.unmount());
    });

    it('reactivates complete goals when saving an edit', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'complete', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Ship goals again');
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress();
        });

        expect(onSetGoal).toHaveBeenCalledWith({
            objective: 'Ship goals again',
            status: 'active',
            resumeInactiveWithInitialGoal: false,
        }, expect.any(AbortSignal));

        act(() => tree?.unmount());
    });

    it('closes immediately when an edit resolves to the unchanged goal (no confirmation will arrive)', async () => {
        // Re-submitting the same objective is a no-op: the CLI goal source dedupes and never
        // republishes, so waiting for a work-state confirmation would strand the popover in
        // "setting goal…" for the full timeout. Treat "no change needed" as immediate success.
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });
        const onRequestClose = vi.fn();

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'claude',
                    updatedAt: 10,
                    primaryItemId: 'goal:claude',
                    items: [
                        {
                            id: 'goal:claude',
                            kind: 'goal',
                            origin: 'vendor',
                            status: 'active',
                            title: 'Ship goals',
                            updatedAt: 10,
                            goalCapabilities: { canEdit: true, canClear: true },
                        },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        // Edit to the SAME objective (trimmed-equal) and save.
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Ship goals  ');
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress();
        });

        // The mutation still dispatches (the runtime may re-inject), but the popover must NOT
        // be left pending: it closes immediately rather than awaiting a confirmation that the
        // source's no-churn dedupe will never deliver.
        expect(onSetGoal).toHaveBeenCalled();
        expect(onRequestClose).toHaveBeenCalled();
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending' })).toHaveLength(0);

        act(() => tree?.unmount());
    });

    it('marks active goals complete from the popover without changing the objective', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-complete-button' }).props.onPress();
        });

        expect(onSetGoal).toHaveBeenCalledWith({ status: 'complete' }, expect.any(AbortSignal));

        act(() => tree?.unmount());
    });

    it('validates token budget edits before saving', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10, tokenBudget: 1000, tokensUsed: 250 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-budget-input' }).props.onChangeText('0');
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress();
        });

        expect(onSetGoal).not.toHaveBeenCalled();
        expect(tree?.root.findByProps({ testID: 'session-goal-budget-error' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('renders goal budget progress with the shared token usage ring', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        {
                            id: 'goal:codex',
                            kind: 'goal',
                            origin: 'vendor',
                            status: 'active',
                            title: 'Ship goals',
                            updatedAt: 10,
                            tokenBudget: 1000,
                            tokensUsed: 250,
                        },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        const budgetMeta = collectText(tree?.root.findByProps({ testID: 'session-goal-usage-meta' }).props.children);
        expect(budgetMeta).toMatch(/250 \/ 1k/i);
        expect(budgetMeta).toContain('25%');
        expect(tree?.root.findByProps({ testID: 'session-goal-budget-meter' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('shows the no-budget state when a goal has no token budget', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        {
                            id: 'goal:codex',
                            kind: 'goal',
                            origin: 'vendor',
                            status: 'active',
                            title: 'Ship goals',
                            updatedAt: 10,
                            tokensUsed: 250,
                        },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        const noBudgetMeta = collectText(tree?.root.findByProps({ testID: 'session-goal-usage-meta' }).props.children);
        expect(noBudgetMeta).toContain('250 tokens');
        expect(() => tree?.root.findByProps({ testID: 'session-goal-budget-meter' })).toThrow();

        act(() => tree?.unmount());
    });

    it('requires clear confirmation before invoking the goal clear mutation', async () => {
        confirm.mockResolvedValueOnce(false);
        const anchorRef = { current: null } as React.RefObject<any>;
        const onClearGoal = vi.fn().mockResolvedValue({ ok: true });
        const onRequestClose = vi.fn();

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={vi.fn()}
                onClearGoal={onClearGoal}
            />);
        });

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-clear-button' }).props.onPress();
        });

        // U-2: confirm is asked BEFORE the popover closes; declining keeps the popover open so the
        // user is not stranded with a dismissed surface after backing out of the destructive prompt.
        expect(confirm).toHaveBeenCalled();
        expect(onRequestClose).not.toHaveBeenCalled();
        expect(onClearGoal).not.toHaveBeenCalled();

        act(() => tree?.unmount());
    });

    it.each(['success', 'refusal', 'rejection'] as const)('settles the goal clear after confirmation is accepted (%s)', async (outcome) => {
        confirm.mockResolvedValueOnce(true);
        const anchorRef = { current: null } as React.RefObject<any>;
        const onClearGoal = outcome === 'rejection'
            ? vi.fn().mockRejectedValue(new Error('session_goal_control_remote_unavailable'))
            : vi.fn().mockResolvedValue(outcome === 'success'
                ? { ok: true }
                : { ok: false, error: 'session_goal_control_remote_unavailable' });
        const onRequestClose = vi.fn();

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={vi.fn()}
                onClearGoal={onClearGoal}
            />);
        });

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-clear-button' }).props.onPress();
        });

        // Keep the caller mounted until acknowledgement, then close before reporting a refusal.
        expect(onClearGoal).toHaveBeenCalledTimes(1);
        expect(onRequestClose).toHaveBeenCalledTimes(1);
        expect(confirm.mock.invocationCallOrder[0]).toBeLessThan(onRequestClose.mock.invocationCallOrder[0]);
        if (outcome === 'success') {
            expect(alert).not.toHaveBeenCalled();
        } else {
            expect(alert).toHaveBeenCalledWith('session.workState.notReadyTitle:', 'session.workState.notReadyMessage:');
            expect(onRequestClose.mock.invocationCallOrder[0]).toBeLessThan(alert.mock.invocationCallOrder[0]);
        }

        act(() => tree?.unmount());
    });

    it('retires Clear on dismissal without a false failure or closing a reopened editor', async () => {
        confirm.mockResolvedValueOnce(true);
        const result = createDeferred<{ ok: true }>();
        const onClearGoal = vi.fn((_signal?: AbortSignal) => result.promise);
        const props = {
            anchorRef: { current: null } as React.RefObject<null>,
            snapshot: { v: 1 as const, backendId: 'codex', updatedAt: 10, primaryItemId: 'goal:codex',
                items: [{ id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const,
                    status: 'active' as const, title: 'Ship goals', updatedAt: 10 }] },
            editableGoal: true,
            onRequestClose: vi.fn(),
            onClearGoal,
        };
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => { tree = renderer.create(<SessionWorkStatePopover {...props} open />); });
        openGoalActionsMenu(tree);
        await act(async () => { tree?.root.findByProps({ testID: 'session-goal-clear-button' }).props.onPress(); });
        const signal = onClearGoal.mock.calls[0]?.[0];
        expect(signal?.aborted).toBe(false);
        expect(props.onRequestClose).not.toHaveBeenCalled();
        await act(async () => { await tree?.root.findByProps({ testID: 'session-work-state-popover-surface' }).props.onRequestClose(); });
        expect(signal?.aborted).toBe(true);
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open={false} />); });
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open />); });
        await act(async () => { result.resolve({ ok: true }); });
        expect(props.onRequestClose).toHaveBeenCalledOnce();
        expect(alert).not.toHaveBeenCalled();
        act(() => tree?.unmount());
    });

    it.each(['result', 'rejection'] as const)('closes the popover before showing a goal mutation error alert (%s)', async (failure) => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onRequestClose = vi.fn();
        const onSetGoal = failure === 'result'
            ? vi.fn().mockResolvedValue({ ok: false, error: 'session_goal_control_remote_unavailable' })
            : vi.fn().mockRejectedValue(new Error('session_goal_control_remote_unavailable'));

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' }).props.onPress();
        });

        expect(alert).toHaveBeenCalledWith(
            'session.workState.notReadyTitle:',
            'session.workState.notReadyMessage:',
        );
        expect(onRequestClose).toHaveBeenCalledTimes(1);
        expect(onRequestClose.mock.invocationCallOrder[0]).toBeLessThan(alert.mock.invocationCallOrder[0]);

        act(() => tree?.unmount());
    });

    it('keeps popover content flexible for narrow viewports', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        const popover = tree?.root.findByProps({ testID: 'session-work-state-popover' });
        expect(popover?.props.style).toEqual(expect.objectContaining({
            minWidth: 0,
            maxWidth: '100%',
        }));

        act(() => tree?.unmount());
    });

    it('exposes only edit and clear for a Claude goal carrying { canEdit, canClear } capabilities', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'claude',
                    updatedAt: 10,
                    primaryItemId: 'goal:claude',
                    items: [
                        {
                            id: 'goal:claude',
                            kind: 'goal',
                            origin: 'vendor',
                            status: 'active',
                            title: 'Ship goals',
                            updatedAt: 10,
                            goalCapabilities: { canEdit: true, canClear: true },
                        },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        // Claude does not publish canStop → no pause/resume/complete and no token-budget editor.
        openGoalActionsMenu(tree);
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-edit-button' })).toBeTruthy();

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        expect(() => tree?.root.findByProps({ testID: 'session-goal-budget-disclosure' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-budget-input' })).toThrow();

        act(() => tree?.unmount());
    });

    it('keeps Codex goals (no capabilities) on the full control surface', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        openGoalActionsMenu(tree);
        expect(tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        expect(tree?.root.findByProps({ testID: 'session-goal-budget-disclosure' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('keeps the destructive goal actions behind the ⋯ overflow menu, not inline (F1/U-5)', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={vi.fn()}
                onClearGoal={vi.fn()}
            />);
        });

        // U-5: Pause/Resume, Complete, and Clear live behind the overflow affordance — they must NOT be
        // rendered inline on the header. Only the ⋯ menu button and the inline Edit affordance are present
        // before the menu opens; the destructive actions mount only after it is opened.
        expect(tree?.root.findByProps({ testID: 'session-goal-actions-overflow' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-edit-button' })).toBeTruthy();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toThrow();
        expect(() => tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toThrow();

        openGoalActionsMenu(tree);
        expect(tree?.root.findByProps({ testID: 'session-goal-pause-resume-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-complete-button' })).toBeTruthy();
        expect(tree?.root.findByProps({ testID: 'session-goal-clear-button' })).toBeTruthy();

        act(() => tree?.unmount());
    });

    it('drops a dismissed goal confirmation when the same popover is reopened', async () => {
        const props = {
            anchorRef: { current: null } as React.RefObject<null>,
            snapshot: {
                v: 1 as const,
                backendId: 'codex',
                updatedAt: 10,
                primaryItemId: 'goal:codex',
                items: [{ id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const,
                    status: 'active' as const, title: 'Ship goals', updatedAt: 10 }],
            },
            editableGoal: true,
            onRequestClose: vi.fn(),
            onSetGoal: vi.fn().mockResolvedValue({ ok: true }),
        };
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => { tree = renderer.create(<SessionWorkStatePopover {...props} open />); });
        openGoalActionsMenu(tree);
        await act(async () => {
            tree?.root.findByProps({ testID: 'session-goal-complete-button' }).props.onPress();
        });
        expect(tree?.root.findByProps({ testID: 'session-goal-pending' })).toBeTruthy();
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-work-state-popover-surface' }).props.onRequestClose();
        });
        expect(props.onRequestClose).toHaveBeenCalledOnce();
        expect(confirm).not.toHaveBeenCalled();
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open={false} />); });
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open />); });
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending' })).toHaveLength(0);
        await act(async () => { tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress(); });
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.disabled).toBe(false);
        act(() => tree?.unmount());
    });

    it.each(['success', 'failure'] as const)('ignores a late %s from a dismissed goal mutation', async (outcome) => {
        const result = createDeferred<{ ok: true } | { ok: false; error: string }>();
        const props = {
            anchorRef: { current: null } as React.RefObject<null>,
            snapshot: {
                v: 1 as const,
                backendId: 'codex',
                updatedAt: 10,
                primaryItemId: 'goal:codex',
                items: [{ id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const,
                    status: 'active' as const, title: 'Ship goals', updatedAt: 10 }],
            },
            editableGoal: true,
            onRequestClose: vi.fn(),
            onSetGoal: vi.fn(() => result.promise),
        };
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => { tree = renderer.create(<SessionWorkStatePopover {...props} open />); });
        openGoalActionsMenu(tree);
        await act(async () => {
            tree?.root.findByProps({ testID: 'session-goal-complete-button' }).props.onPress();
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-work-state-popover-surface' }).props.onRequestClose();
        });
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open={false} />); });
        await act(async () => { tree?.update(<SessionWorkStatePopover {...props} open />); });
        await act(async () => {
            result.resolve(outcome === 'success' ? { ok: true } : { ok: false, error: 'RPC failed' });
        });
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending' })).toHaveLength(0);
        expect(props.onRequestClose).toHaveBeenCalledOnce();
        expect(alert).not.toHaveBeenCalled();
        // Cancellation is about this editor's wait; a later native publication still wins.
        if (outcome === 'success') {
            const snapshot = { ...props.snapshot, updatedAt: 11,
                items: props.snapshot.items.map(item => ({ ...item, title: 'Authoritative native goal', updatedAt: 11 })) };
            await act(async () => { tree?.update(<SessionWorkStatePopover {...props} snapshot={snapshot} open />); });
            expect(collectText(tree?.toJSON())).toContain('Authoritative native goal');
        }
        act(() => tree?.unmount());
    });

    it.each(['awaiting acknowledgement', 'awaiting confirmation'] as const)('lets the set-first-goal Cancel dismiss while %s, and reopens editable without the old request closing it', async (stage) => {
        const result = createDeferred<{ ok: true }>();
        const requestClose = vi.fn();
        const onSetGoal = vi.fn((_request: unknown, _signal?: AbortSignal) => result.promise);
        const props = { snapshot: null, editableGoal: true, requestClose, onSetGoal, onClearGoal: vi.fn() };
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => { tree = renderer.create(<SessionWorkStateContent {...props} open />); });
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Ship goals');
        });
        await act(async () => { tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress(); });
        const signal = onSetGoal.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        if (stage === 'awaiting confirmation') {
            await act(async () => { result.resolve({ ok: true }); });
            expect(tree?.root.findByProps({ testID: 'session-goal-pending' })).toBeTruthy();
        }

        // Busy or pending: the one existing Cancel stays usable and dismisses without a discard prompt.
        expect(tree?.root.findByProps({ testID: 'session-goal-cancel-button' }).props.disabled).toBeFalsy();
        await act(async () => { await tree?.root.findByProps({ testID: 'session-goal-cancel-button' }).props.onPress(); });
        expect(requestClose).toHaveBeenCalledTimes(1);
        expect(confirm).not.toHaveBeenCalled();
        expect(signal?.aborted).toBe(true);

        await act(async () => { tree?.update(<SessionWorkStateContent {...props} open={false} />); });
        await act(async () => { tree?.update(<SessionWorkStateContent {...props} open />); });
        if (stage === 'awaiting acknowledgement') {
            await act(async () => { result.resolve({ ok: true }); });
        }
        // The reopened control is editable, shows no stale wait state, and the old request cannot dismiss it.
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending' })).toHaveLength(0);
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending-slow' })).toHaveLength(0);
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Ship goals again');
        });
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.disabled).toBe(false);
        expect(tree?.root.findByProps({ testID: 'session-goal-cancel-button' }).props.disabled).toBeFalsy();
        expect(requestClose).toHaveBeenCalledTimes(1);
        expect(alert).not.toHaveBeenCalled();
        act(() => tree?.unmount());
    });

    it.each(['awaiting acknowledgement', 'awaiting confirmation'] as const)('lets the edit-existing-goal Cancel dismiss while %s, never claiming rollback', async (stage) => {
        const result = createDeferred<{ ok: true }>();
        const requestClose = vi.fn();
        const onSetGoal = vi.fn((_request: unknown, _signal?: AbortSignal) => result.promise);
        const snapshot = {
            v: 1 as const,
            backendId: 'codex',
            updatedAt: 10,
            primaryItemId: 'goal:codex',
            items: [{ id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const,
                status: 'active' as const, title: 'Ship goals', updatedAt: 10 }],
        };
        const props = { snapshot, editableGoal: true, requestClose, onSetGoal, onClearGoal: vi.fn() };
        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => { tree = renderer.create(<SessionWorkStateContent {...props} open />); });
        await act(async () => { tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress(); });
        act(() => {
            tree?.root.findByProps({ testID: 'session-goal-objective-input' }).props.onChangeText('Ship goals faster');
        });
        await act(async () => { tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress(); });
        const signal = onSetGoal.mock.calls[0]?.[1];
        expect(signal?.aborted).toBe(false);
        if (stage === 'awaiting confirmation') {
            await act(async () => { result.resolve({ ok: true }); });
            expect(tree?.root.findByProps({ testID: 'session-goal-pending' })).toBeTruthy();
        }

        // Busy or pending: the Save is held, but Cancel stays usable and dismisses without a discard prompt.
        expect(tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.disabled).toBe(true);
        expect(tree?.root.findByProps({ testID: 'session-goal-cancel-edit-button' }).props.disabled).toBeFalsy();
        await act(async () => { await tree?.root.findByProps({ testID: 'session-goal-cancel-edit-button' }).props.onPress(); });
        expect(requestClose).toHaveBeenCalledTimes(1);
        expect(confirm).not.toHaveBeenCalled();
        expect(signal?.aborted).toBe(true);

        await act(async () => { tree?.update(<SessionWorkStateContent {...props} open={false} />); });
        await act(async () => { tree?.update(<SessionWorkStateContent {...props} open />); });
        if (stage === 'awaiting acknowledgement') {
            await act(async () => { result.resolve({ ok: true }); });
        }
        // The reopened control shows the authoritative goal, no stale wait, and the old request cannot dismiss it.
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending' })).toHaveLength(0);
        expect(tree?.root.findAllByProps({ testID: 'session-goal-pending-slow' })).toHaveLength(0);
        expect(collectText(tree?.toJSON())).toContain('Ship goals');
        expect(collectText(tree?.toJSON())).not.toContain('Ship goals faster');
        expect(tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.disabled).toBeFalsy();
        expect(requestClose).toHaveBeenCalledTimes(1);
        expect(alert).not.toHaveBeenCalled();
        act(() => tree?.unmount());
    });

    it.each(['before', 'after'] as const)('settles when work-state confirmation arrives %s the mutation acknowledgement', async (confirmationOrder) => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const result = createDeferred<{ ok: true }>();
        const onSetGoal = vi.fn(() => result.promise);
        const onRequestClose = vi.fn();

        const activeSnapshot = {
            v: 1 as const,
            backendId: 'codex',
            updatedAt: 10,
            primaryItemId: 'goal:codex',
            items: [
                { id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const, status: 'active' as const, title: 'Ship goals', updatedAt: 10 },
            ],
        };

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={activeSnapshot}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        openGoalActionsMenu(tree);
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-complete-button' }).props.onPress();
        });

        if (confirmationOrder === 'after') {
            await act(async () => { result.resolve({ ok: true }); });
            const pending = tree?.root.findByProps({ testID: 'session-goal-pending' });
            expect(pending).toBeTruthy();
            expect(pending!.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar'))
                .toHaveLength(1);
        }
        expect(onRequestClose).not.toHaveBeenCalled();

        // The native work-state now reflects the change → confirmation closes the popover.
        await act(async () => {
            tree?.update(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    ...activeSnapshot,
                    updatedAt: 11,
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'complete', title: 'Ship goals', updatedAt: 11 },
                    ],
                }}
                editableGoal
                onRequestClose={onRequestClose}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        if (confirmationOrder === 'before') {
            expect(onRequestClose).not.toHaveBeenCalled();
            await act(async () => { result.resolve({ ok: true }); });
        }

        expect(onRequestClose).toHaveBeenCalledTimes(1);
        expect(() => tree?.root.findByProps({ testID: 'session-goal-pending' })).toThrow();

        act(() => tree?.unmount());
    });

    it('softens a slow confirmation to a non-error "still waiting" note and keeps the pending row, then auto-resolves', async () => {
        // G-5: the /goal inject is frequently queued behind an in-flight turn, so the confirmation is
        // legitimately delayed. After the window we must NOT tear down the pending state or shout an
        // error — keep waiting under a softened note and resolve the instant confirmation lands.
        vi.useFakeTimers();
        try {
            const anchorRef = { current: null } as React.RefObject<any>;
            const onSetGoal = vi.fn().mockResolvedValue({ ok: true });
            const onRequestClose = vi.fn();

            const activeSnapshot = {
                v: 1 as const,
                backendId: 'codex',
                updatedAt: 10,
                primaryItemId: 'goal:codex',
                items: [
                    { id: 'goal:codex', kind: 'goal' as const, origin: 'vendor' as const, status: 'active' as const, title: 'Ship goals', updatedAt: 10 },
                ],
            };

            let tree: renderer.ReactTestRenderer | undefined;
            await act(async () => {
                tree = renderer.create(<SessionWorkStatePopover
                    open
                    anchorRef={anchorRef}
                    snapshot={activeSnapshot}
                    editableGoal
                    onRequestClose={onRequestClose}
                    onSetGoal={onSetGoal}
                    onClearGoal={vi.fn()}
                />);
            });

            openGoalActionsMenu(tree);
            await act(async () => {
                await tree?.root.findByProps({ testID: 'session-goal-complete-button' }).props.onPress();
            });
            expect(tree?.root.findByProps({ testID: 'session-goal-pending' })).toBeTruthy();
            expect(() => tree?.root.findByProps({ testID: 'session-goal-pending-slow' })).toThrow();

            await act(async () => {
                vi.advanceTimersByTime(12_000);
            });

            // Pending row stays; a softened non-error note appears; no error row; popover stays open.
            expect(tree?.root.findByProps({ testID: 'session-goal-pending' })).toBeTruthy();
            expect(tree?.root.findByProps({ testID: 'session-goal-pending-slow' })).toBeTruthy();
            expect(() => tree?.root.findByProps({ testID: 'session-goal-pending-error' })).toThrow();
            expect(onRequestClose).not.toHaveBeenCalled();

            // Confirmation finally lands → both the pending and the softened note clear, popover closes.
            await act(async () => {
                tree?.update(<SessionWorkStatePopover
                    open
                    anchorRef={anchorRef}
                    snapshot={{
                        ...activeSnapshot,
                        updatedAt: 11,
                        items: [
                            { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'complete', title: 'Ship goals', updatedAt: 11 },
                        ],
                    }}
                    editableGoal
                    onRequestClose={onRequestClose}
                    onSetGoal={onSetGoal}
                    onClearGoal={vi.fn()}
                />);
            });

            expect(onRequestClose).toHaveBeenCalledTimes(1);
            expect(() => tree?.root.findByProps({ testID: 'session-goal-pending' })).toThrow();
            expect(() => tree?.root.findByProps({ testID: 'session-goal-pending-slow' })).toThrow();

            act(() => tree?.unmount());
        } finally {
            vi.useRealTimers();
        }
    });

    it('clears an existing token budget when no limit is selected', async () => {
        const anchorRef = { current: null } as React.RefObject<any>;
        const onSetGoal = vi.fn().mockResolvedValue({ ok: true });

        let tree: renderer.ReactTestRenderer | undefined;
        await act(async () => {
            tree = renderer.create(<SessionWorkStatePopover
                open
                anchorRef={anchorRef}
                snapshot={{
                    v: 1,
                    backendId: 'codex',
                    updatedAt: 10,
                    primaryItemId: 'goal:codex',
                    items: [
                        { id: 'goal:codex', kind: 'goal', origin: 'vendor', status: 'active', title: 'Ship goals', updatedAt: 10, tokenBudget: 1000, tokensUsed: 250 },
                    ],
                }}
                editableGoal
                onRequestClose={vi.fn()}
                onSetGoal={onSetGoal}
                onClearGoal={vi.fn()}
            />);
        });

        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-edit-button' }).props.onPress();
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-budget-remove-button' }).props.onPress();
        });
        await act(async () => {
            await tree?.root.findByProps({ testID: 'session-goal-save-button' }).props.onPress();
        });

        expect(onSetGoal).toHaveBeenCalledWith({
            objective: 'Ship goals',
            tokenBudget: null,
            resumeInactiveWithInitialGoal: false,
        }, expect.any(AbortSignal));

        act(() => tree?.unmount());
    });
});
