import * as React from 'react';
import type { SessionTerminalMemberV1 } from '@happier-dev/protocol/terminal/workspace';
import { Platform, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useUnistyles } from 'react-native-unistyles';

import { useAppPaneScope } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { usePaneDestinationWindowActions } from '@/components/appShell/panes/useOpenPaneDestinationWindow';
import { PANE_SIZING_DEFAULTS } from '@/components/appShell/panes/layout/paneSizing';
import { AgentIcon } from '@/agents/registry/AgentIcon';
import { useSessionMachineDisplayTarget, useSessionMachineTarget } from '@/components/sessions/model/useSessionMachineTarget';
import { parseSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import { useSessionProjectCheckout } from '@/components/sessions/panes/scripts/SessionRightPanelScriptsView';
import { useSessionViewShellSession } from '@/components/sessions/shell/sessionViewStableSession';
import { SessionEmbeddedTerminalPane } from '@/components/sessions/terminal/SessionEmbeddedTerminalPane';
import { buildListedTerminalTarget, nameOwnUnshownTerminal, readShownTerminals, selectOwnUnshownTerminals, useListedMachineTerminals } from '@/components/sessions/terminal/listedMachineTerminals';
import { useOpenTerminalJump } from '@/components/sessions/terminal/jump/useOpenTerminalJump';
import { resolveAttachedTerminalUnavailableMessage, useOpenAttachedSessionTerminal } from '@/components/sessions/terminal/openAttachedSessionTerminal';
import type { SessionTerminalDescriptor } from '@/components/sessions/terminal/presentation/describeSessionTerminal';
import { useSessionTerminalDescribeContext, useSessionTerminalTabDescriptors } from '@/components/sessions/terminal/presentation/useSessionTerminalPresentation';
import { readSessionTerminalWorkspace, selectSessionTerminalWorkspaceHost } from '@/components/sessions/terminal/sessionTerminalWorkspace';
import { useAppPaneContext } from '@/components/appShell/panes/AppPaneProvider';
import { describeScriptFolder, terminalFolderName } from '@/components/sessions/terminal/scriptPlace';
import {
    buildSessionTerminalNewMenuItems,
    buildSessionTerminalPaneMenuItems,
    TERMINAL_MENU_GLYPH_PX,
} from '@/components/sessions/terminal/strip/sessionTerminalMenus';
import { useSessionTerminalTabMenu } from '@/components/sessions/terminal/strip/useSessionTerminalTabMenu';
import { SessionTerminalWorkspaceView } from '@/components/sessions/terminal/strip/SessionTerminalWorkspaceView';
import { useSessionTerminalWorkspace } from '@/components/sessions/terminal/useSessionTerminalWorkspace';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import { useKeyboardShortcutLabels } from '@/keyboard/shortcutLabels';
import { presentTerminalActionFailure } from '@/components/sessions/terminal/terminalActionFailure';
import { getStorage } from '@/sync/domains/state/storage';
import { selectLocalServiceLaunchTargets, useLocalServiceLauncherState } from '@/sync/domains/local/services/launch';
import { getMachineDisplayName } from '@/utils/sessions/machineDisplayNames';
import { useMachinePresenceMembership } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { t } from '@/text';
import { useOpenTerminalUrl } from '@/components/terminal/embedded/useOpenTerminalUrl';
import { useSessionViewerSourceAccountLifetime } from '@/components/sessions/viewer/SessionViewerSourceAccountScope';
import { readExplicitSessionTerminalMachineId } from '@/components/sessions/terminal/useSessionEmbeddedTerminalPty';
import { resolveOptionalSessionScreenTestId, useSessionScreenTestIdsEnabled } from '../../shell/sessionScreenTestIds';

/** A terminal narrower than the session's own minimum content width is too narrow to read; a split stops there. */
const MINIMUM_TERMINAL_WIDTH_PX = PANE_SIZING_DEFAULTS.mainMinPx;

/**
 * The session's bottom pane: its terminal tabs, split and list view (terminal lab B1–B3, A1, L, M,
 * ST). Layout lives in the AppPane terminal workspace; every verb that changes it goes through the
 * `session.terminals.*` Actions, so the strip, the menus, Jump and an agent change it the same way.
 */
export const SessionBottomPanel = React.memo((props: Readonly<{ sessionId: string; scopeId: string; onRequestClose?: () => void }>) => {
    const pane = useAppPaneScope(props.scopeId);
    const openActions = usePaneDestinationWindowActions(props.scopeId, 'bottom');
    const renderTerminals = useAppPaneContext(value => selectSessionTerminalWorkspaceHost(value.state, props.scopeId) === 'bottom');
    const { theme } = useUnistyles();
    const router = useRouter();
    const activeTabId = pane.scopeState?.bottom?.activeTabId ?? null;
    const rawWorkspace = pane.scopeState?.bottom.tabState.terminal;
    const workspace = React.useMemo(() => readSessionTerminalWorkspace(rawWorkspace), [rawWorkspace]);
    const { execute, dispatchResize } = useSessionTerminalWorkspace(props.scopeId);
    const serverId = parseSessionPaneScopeId(props.scopeId)?.address?.serverId ?? null;
    const context = useSessionTerminalDescribeContext(props.sessionId, serverId);
    const tabs = useSessionTerminalTabDescriptors({ sessionId: props.sessionId, scopeId: props.scopeId, workspace, context });
    const machineTarget = useSessionMachineTarget(props.sessionId, serverId);
    const displayTarget = useSessionMachineDisplayTarget(machineTarget ? '' : props.sessionId, serverId);
    const openTerminalUrl = useOpenTerminalUrl(props.scopeId, useSessionViewerSourceAccountLifetime());
    // The side panel shows its Scripts page under the same condition.
    const hasScriptsPage = useSessionProjectCheckout(useSessionViewShellSession(props.sessionId, serverId), serverId) !== null;
    const attach = useOpenAttachedSessionTerminal(props.sessionId, serverId);
    const openJump = useOpenTerminalJump();
    const shortcutLabels = useKeyboardShortcutLabels();
    const requestClose = props.onRequestClose ?? pane.closeBottom;
    const sessionScreenTestIdsEnabled = useSessionScreenTestIdsEnabled();
    const [newMenuOpen, setNewMenuOpen] = React.useState(false);
    const machineMembership = useMachinePresenceMembership(serverId);

    const run = React.useCallback(async (actionId: Parameters<typeof execute>[0], input?: Readonly<Record<string, unknown>>) => {
        const result = await execute(actionId, input);
        if (!result.ok) presentTerminalActionFailure(result);
        return result;
    }, [execute]);

    const glyph = React.useCallback((name: IconName) => <Icon name={name} size={TERMINAL_MENU_GLYPH_PX} color={theme.colors.text.secondary} />, [theme.colors.text.secondary]);
    const agentMark = React.useCallback((agentId: string) => <AgentIcon agentId={agentId} size={TERMINAL_MENU_GLYPH_PX} />, []);

    // The + menu reads package scripts, running terminals and machines only while it is open (lab M).
    const launcherState = useLocalServiceLauncherState({
        machineId: machineTarget?.machineId ?? null,
        serverId,
        sessionId: props.sessionId,
        scope: 'workspace',
        workspaceRoot: machineTarget?.basePath ?? null,
        enabled: newMenuOpen,
    });
    const scripts = React.useMemo(() => (newMenuOpen ? selectLocalServiceLaunchTargets(launcherState)
        .filter((target) => target.source === 'package_script' && target.sourceClass?.kind === 'package_script') : []), [launcherState, newMenuOpen]);
    const terminalMachineId = machineTarget?.machineId ?? null;
    const listed = useListedMachineTerminals({ active: newMenuOpen, machineId: terminalMachineId, serverId });
    const running = React.useMemo(() => selectOwnUnshownTerminals({
        listed, sessionId: props.sessionId, shownTerminals: readShownTerminals(props.sessionId, props.scopeId, workspace.tabs),
    }).map((entry) => ({ entry, title: nameOwnUnshownTerminal(entry, terminalFolderName(entry.cwd) ?? entry.cwd) })), [listed, props.scopeId, props.sessionId, workspace.tabs]);
    const otherMachines = React.useMemo(() => {
        if (!newMenuOpen) return [];
        const machines = (serverId ? getStorage().getState().machineListByServerId?.[serverId] : null) ?? [];
        return machines.filter((machine) => machine.id !== context.sessionMachineId).map((machine) => ({
            id: machine.id,
            name: getMachineDisplayName(machine) ?? machine.id,
            online: machineMembership.selectableMachineIds.includes(machine.id),
            cwd: machine.metadata?.homeDir ?? null,
            lastSeen: null,
        }));
    }, [context.sessionMachineId, machineMembership.selectableMachineIds, newMenuOpen, serverId]);

    const newMenuItems = React.useMemo(() => (newMenuOpen ? buildSessionTerminalNewMenuItems({
        folder: terminalFolderName(machineTarget?.basePath),
        machineName: context.sessionMachineName,
        shellShortcut: shortcutLabels['terminal.newShell'],
        agent: context.agentId && context.agentName ? {
            agentId: context.agentId,
            name: context.agentName,
            available: attach.available,
            unavailableReason: resolveAttachedTerminalUnavailableMessage(attach.unavailableReason, { includeNotAttachable: true }),
        } : null,
        running: running.map(({ entry, title }) => ({
            id: entry.terminalId,
            title,
            subtitle: context.sessionMachineName ? t('terminalWorkspace.placeOnMachine', { cwd: entry.cwd, machine: context.sessionMachineName }) : entry.cwd,
        })),
        scripts: scripts.map((target) => ({
            id: target.id,
            title: target.sourceClass?.kind === 'package_script' ? target.sourceClass.scriptName : target.title,
            command: target.commandPreview ?? null,
            folder: target.sourceClass?.kind === 'package_script' ? describeScriptFolder(target.sourceClass.cwd, machineTarget?.basePath) : null,
        })),
        hasScriptsPage,
        machines: otherMachines,
    }, glyph, agentMark) : []), [agentMark, attach.available, attach.unavailableReason, context, glyph, hasScriptsPage, machineTarget?.basePath, newMenuOpen, otherMachines, running, scripts, shortcutLabels]);

    const openShell = React.useCallback(() => { void run('session.terminals.open', { target: { kind: 'workspace_shell' } }); }, [run]);
    const splitShell = React.useCallback((tabId?: string) => {
        void run('session.terminals.split', { ...(tabId ? { tabId } : {}), target: { kind: 'workspace_shell' } });
    }, [run]);
    const focusTerminal = React.useCallback((terminalId: string) => { void run('session.terminals.focus', { terminalId }); }, [run]);
    const activateTab = React.useCallback((tabId: string) => {
        const tab = workspace.tabs.find((candidate) => candidate.id === tabId);
        if (tab) focusTerminal(tab.focusedTerminalId);
    }, [focusTerminal, workspace.tabs]);

    const onNewMenuSelect = React.useCallback((itemId: string) => {
        if (itemId === 'shell') return openShell();
        if (itemId === 'allScripts') return pane.openRight({ tabId: 'scripts' });
        if (itemId === 'localServices') return pane.openRight({ tabId: 'services' });
        if (itemId === 'agent') {
            const existing = workspace.tabs.flatMap((tab) => tab.terminals).find((terminal) => terminal.target.kind === 'session_attach');
            if (existing) return focusTerminal(existing.id);
            return attach.open();
        }
        if (itemId.startsWith('running:')) {
            const chosen = running.find(({ entry }) => `running:${entry.terminalId}` === itemId);
            if (chosen && terminalMachineId) void run('session.terminals.open', { target: buildListedTerminalTarget(chosen.entry, terminalMachineId, props.sessionId), title: chosen.title });
            return;
        }
        if (itemId.startsWith('script:')) {
            const target = scripts.find((candidate) => `script:${candidate.id}` === itemId);
            if (target?.sourceClass?.kind !== 'package_script') return;
            void run('session.terminals.run_script', {
                machineId: target.machineId, cwd: target.sourceClass.cwd, runTargetId: target.sourceClass.runTargetId, title: target.sourceClass.scriptName,
            });
            return;
        }
        if (itemId.startsWith('machine:')) {
            const machine = otherMachines.find((candidate) => `machine:${candidate.id}` === itemId);
            if (!machine?.cwd) return;
            void run('session.terminals.open', { target: { kind: 'machine_shell', machineId: machine.id, cwd: machine.cwd } });
        }
    }, [attach, focusTerminal, openShell, otherMachines, pane, props.sessionId, run, running, scripts, terminalMachineId, workspace.tabs]);

    const tabMenu = useSessionTerminalTabMenu({ scopeId: props.scopeId, workspace, tabs, run });

    const paneMenuItems = React.useMemo(() => [...buildSessionTerminalPaneMenuItems({
        showList: workspace.showList,
        canJump: openJump !== null,
        jumpShortcut: shortcutLabels['terminal.jump'],
        hideShortcut: shortcutLabels['terminal.toggle'],
        // Terminal settings are the renderer choice, which only native apps offer.
        canOpenSettings: Platform.OS !== 'web',
    }, glyph), ...openActions.presentationItems], [glyph, openActions.presentationItems, openJump, shortcutLabels, workspace.showList]);
    const onPaneMenuSelect = React.useCallback((itemId: string) => {
        if (openActions.select(itemId)) return;
        switch (itemId) {
            case 'jump': return openJump?.({ sessionId: props.sessionId, serverId });
            case 'showList': return void run('session.terminals.list_view', { showList: !workspace.showList });
            case 'hide': return requestClose();
            case 'settings': return router.push('/settings/features' as never);
        }
    }, [openActions, openJump, props.sessionId, requestClose, router, run, serverId, workspace.showList]);

    const renderLeaf = React.useCallback((member: SessionTerminalMemberV1, state: Readonly<{ focused: boolean; descriptor: SessionTerminalDescriptor | null }>) => (
        <SessionEmbeddedTerminalPane
            sessionId={props.sessionId}
            scopeId={props.scopeId}
            currentDockLocation="bottom"
            presentationId={tabMenu.presentationId}
            terminal={member}
            chrome="none"
            title={state.descriptor?.title}
            machineName={member.target.kind === 'machine_shell' || member.target.kind === 'terminal_view'
                ? context.machineName(member.target.machineId) : context.sessionMachineName}
            focused={state.focused}
            onRequestClose={requestClose}
            testIdPrefix={sessionScreenTestIdsEnabled ? `session-bottompanel-terminal-${member.id}` : null}
        />
    ), [context, props.scopeId, props.sessionId, requestClose, sessionScreenTestIdsEnabled, tabMenu.presentationId]);

    return (
        <View
            testID={resolveOptionalSessionScreenTestId(sessionScreenTestIdsEnabled, 'session-bottom-panel-root')}
            style={{ flex: 1, minHeight: 0, minWidth: 0 }}
        >
            {activeTabId === 'terminal' ? (
                <View
                    testID={resolveOptionalSessionScreenTestId(sessionScreenTestIdsEnabled, 'session-bottompanel-surface-terminal')}
                    style={{ flex: 1, minHeight: 0, minWidth: 0 }}
                >
                        <SessionTerminalWorkspaceView
                            scopeId={props.scopeId}
                            renderTerminals={renderTerminals}
                            workspace={workspace}
                            tabs={tabs}
                            renderLeaf={renderLeaf}
                            minimumTerminalWidthPx={MINIMUM_TERMINAL_WIDTH_PX}
                            onActivateTab={activateTab}
                            onFocusTerminal={focusTerminal}
                            onCloseTab={(tabId) => { void run('session.terminals.close_tab', { tabId }); }}
                            onResize={dispatchResize}
                            onNewShell={openShell}
                            newMenuOpen={newMenuOpen}
                            onNewMenuOpenChange={setNewMenuOpen}
                            newMenuItems={newMenuItems}
                            onNewMenuSelect={onNewMenuSelect}
                            canSplit={workspace.activeTabId !== null}
                            onSplit={() => splitShell()}
                            tabMenuItems={tabMenu.items}
                            onTabMenuSelect={tabMenu.select}
                            paneMenuItems={paneMenuItems}
                            onPaneMenuSelect={onPaneMenuSelect}
                            onHide={requestClose}
                            onOpenUrl={(url, terminalId) => {
                                const member = workspace.tabs.flatMap(tab => tab.terminals).find(candidate => candidate.id === terminalId);
                                const machineId = member ? readExplicitSessionTerminalMachineId(member.target)
                                    ?? (machineTarget ?? displayTarget)?.machineId : null;
                                void openTerminalUrl(url, machineId);
                            }}
                            emptyAction={openShell}
                            testIdPrefix={sessionScreenTestIdsEnabled ? 'session-bottompanel-terminals' : undefined}
                        />
                </View>
            ) : null}
        </View>
    );
});
