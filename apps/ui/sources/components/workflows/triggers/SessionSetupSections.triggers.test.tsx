import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeWorkflowIngress} from '@happier-dev/protocol/workflows/workflowValidationV1';
import {
  AutomationDefinitionCreateRequestSchema,
  AutomationDefinitionDetailSchema,
  AutomationDefinitionDetailsRequestSchema,
  AutomationDefinitionDetailsResponseSchema,
  AutomationDefinitionListResponseSchema,
  AutomationDefinitionReconcileRequestSchema,
  type AutomationDefinitionDetail} from '@happier-dev/protocol/automations/automationApiV3';
import {
  AutomationStoredWorkflowDefinitionRecipeV2Schema,
  AutomationStoredWorkflowDefinitionV2Schema} from '@happier-dev/protocol/automations/automationWorkflowRecipeV2';
import {
  WorkflowTriggerSetV1Schema,
  WorkflowAttachedTriggerV1Schema,
  type WorkflowAttachedTriggerV1,
  type WorkflowTriggerSetV1,
} from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import {
  WorkflowDefinitionListResultV1Schema,
  WorkflowRunAutomationSummariesRequestV1Schema,
  WorkflowRunAutomationSummariesResultV1Schema} from '@happier-dev/protocol/workflows/actionsV1';
import { DaemonContributionRegistryProjectionDescribeResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';

import { createDeferred, createSessionFixture, flushHookEffects, renderHook, renderScreen } from '@/dev/testkit';
import { createMachineFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainSessionByIdResponseFixture, createSessionAccessFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createWorkflowAutomationTriggerDetailFixture } from '@/dev/testkit/harness/workflowAutomationHttpBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { installWorkflowActionHttpBoundary } from '@/dev/testkit/fixtures/workflowActionHttpBoundary';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { getStorage } from '@/sync/domains/state/storage';
import { useSessionViewShellSession } from '@/components/sessions/shell/sessionViewStableSession';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { ItemList } from '@/components/ui/lists/ItemList';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import { UniversalSearchRuntimeProvider } from '@/components/appShell/search/UniversalSearchRuntimeContext';
import { WORKFLOW_STARTER_EXAMPLES_V1, materializeWorkflowStarterExample } from '@happier-dev/protocol/workflows/builtins/examples';
import { countStoreNotifications, countTransportRequests } from '@/dev/testkit/performance/counts';
import { workflowRunListWindowStoreKey } from '@/sync/store/domains/workflowRuns';
import { isMachineOnline } from '@/utils/sessions/machineUtils';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routeParams = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));
// The route is a boundary: "When this turn finishes…" arrives as deep-link params.
vi.mock('expo-router', async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  const mock = createExpoRouterMock({ params: {} });
  return {
    ...mock.module,
    useLocalSearchParams: () => routeParams.current,
    useGlobalSearchParams: () => routeParams.current,
  };
});

vi.mock('react-native-unistyles', async () => {
  const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
  return createUnistylesMock();
});

vi.mock('@/text', async () => {
  const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
  return createTextModuleMock();
});

// Account discovery observes an authenticated, connected Home; Socket.IO is the boundary.
vi.mock('socket.io-client', async (importOriginal) => (await import('@/dev/testkit/harness/serverAccountConnectionHarness'))
  .createSocketIoClientBoundary(importOriginal));
const emptyWorkflowProjection = DaemonContributionRegistryProjectionDescribeResponseSchema.parse({
  protocolVersion: 1, projection: { v: 2, generation: 1, agentsById: {}, familiesById: {} },
});
const configureWorkflowSocket: Parameters<typeof installDisconnectedServerSocketBoundary>[0] = socket => {
  configureConnectedServerSocketBoundary(socket);
  const emitWithAck = socket.emitWithAck.bind(socket);
  vi.spyOn(socket, 'emitWithAck').mockImplementation(async (event: string, payload: SocketRpcRequestPayload) => {
    if (event === SOCKET_RPC_EVENTS.CALL
      && payload.method === `machine-a:${RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE}`) {
      return { ok: true, result: emptyWorkflowProjection };
    }
    return emitWithAck(event, payload);
  });
};
installDisconnectedServerSocketBoundary(configureWorkflowSocket);

const { SessionHabitsSection, SessionSetupSections } =
  await import('@/components/sessions/work/SessionSetupSections');
const { SessionWorkComingUp } = await import('@/components/sessions/work/SessionWorkComingUp');
const { SessionAutomationsPane } = await import('@/components/sessions/panes/SessionAutomationsPane');

function SessionInfoSetup(props: Readonly<{ sessionId: string; offlineStatedAbove?: boolean }>) {
  const session = useSessionViewShellSession(props.sessionId, home.serverId);
  const habits = session ? <SessionHabitsSection sessionId={session.id} serverId={home.serverId}
    {...(props.offlineStatedAbove ? { offlineStatedAbove: true } : {})} /> : null;
  return <InjectedAuthProvider credentials={workflowHttp?.credentials ?? null}><UniversalSearchRuntimeProvider value={searchRuntime}>
    <AppPaneProvider><ItemList>{session ? <SessionSetupSections session={session} serverId={home.serverId} /> : null}
      {habits}
    </ItemList></AppPaneProvider>
  </UniversalSearchRuntimeProvider></InjectedAuthProvider>;
}
const searchRuntime = { open: () => {}, buildCommands: () => [] };

function SessionAutomationsTestPane(props: Readonly<{ onRender?: React.ProfilerOnRenderCallback }>) {
  const pane = <SessionAutomationsPane sessionId="session-1" serverId={home.serverId} />;
  return <InjectedAuthProvider credentials={workflowHttp.credentials}>
    <AppPaneProvider>
      {props.onRender ? <React.Profiler id="session-automations" onRender={props.onRender}>{pane}</React.Profiler> : pane}
    </AppPaneProvider>
  </InjectedAuthProvider>;
}

const inline = normalizeWorkflowIngress({
  version: 1,
  defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.test', localId: 'test' } } },
  blocks: ['Summarize overnight CI'],
});
if (inline.kind !== 'parsed')
  throw new Error('fixture definition must normalize');
const definition = inline.definition;

function lifecycleTrigger(id: string, enabled: boolean) {
  return {
    id,
    revision: 1,
    enabled,
    createdAt: 1,
    updatedAt: 1,
    kind: 'sessionLifecycle',
    triggerDefinitionEnvelope: 'opened-definition',
    subject: { kind: 'session', serverId: 'portable-home', sessionId: 'session-1' },
    events: ['parentTurnCompleted'],
    policy: { kind: 'everyMatch' },
    remainingOccurrences: null,
    status: { state: 'waiting', runId: null },
  };
}

function triggerSet(
  triggers: ReturnType<typeof lifecycleTrigger>[],
): WorkflowTriggerSetV1 {
  return WorkflowTriggerSetV1Schema.parse({
    automationId: 'set-1',
    revision: 4,
    enabled: true,
    health: 'available',
    target: {
      kind: 'inline',
      definition,
    },
    triggers,
  });
}

// HTTP is the boundary. The real Account Action owner opens this canonical
// Automation recipe and projects the trigger sets consumed by the Work host.
let rows: AutomationDefinitionDetail[] = [];
let failAutomationReads = false;
let failRunReads = false;
let holdAutomationRead: ((scopeSessionId?: string) => Promise<void>) | undefined;
let finishRunRead: (() => Promise<void>) | undefined;
let workflowInventoryReads = 0;
let fixtureAccountId = 'account-a';
let fixtureHome = 0;
let fixtureSession: ReturnType<typeof createSessionFixture>;
let workflowInventory = WorkflowDefinitionListResultV1Schema.parse({ definitions: [] });
let runListInputs: unknown[] = [];
let subjectQueries: unknown[] = [];
const contextAttachmentsBySession = new Map<string, WorkflowAttachedTriggerV1[]>();

/** The Home returns direct Session attachments and inherited all-Session Account habits. */
function attachedTo(sessionId: string) {
  return rows.flatMap(row => row.triggers.filter(trigger => row.scopeSessionId === sessionId
    || (row.scopeSessionId === null && trigger.kind === 'sessionLifecycle' && trigger.subjectKind === undefined)).map(trigger => ({
    automationId: row.id, triggerId: trigger.id, workflowDefinitionId: row.workflowDefinitionId,
    relation: row.scopeSessionId === sessionId ? 'direct' as const : 'context' as const,
    enabled: row.enabled && trigger.enabled, revision: trigger.revision,
    summary: trigger.kind === 'schedule'
      ? { kind: 'schedule' as const, schedule: trigger.schedule, remainingOccurrences: null }
      : { kind: 'sessionLifecycle' as const, events: ['parentTurnCompleted' as const] },
    setUpBy: { accountId: fixtureAccountId, displayName: 'Owner' },
  })));
}
const automationHttp = vi.fn(async (url: URL, init?: RequestInit): Promise<Response> => {
  const method = init?.method ?? 'GET';
  const body = url.pathname === '/v3/automations/query' && method === 'POST' ? JSON.parse(String(init?.body)) : null;
  await holdAutomationRead?.(body?.scopeSessionId);
  if (body !== null && 'subject' in body) {
    if (failAutomationReads) return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
    subjectQueries.push(body.subject);
    return Response.json(AutomationDefinitionListResponseSchema.parse({ automations: [],
      attached: [...attachedTo(body.subject.sessionId), ...(contextAttachmentsBySession.get(body.subject.sessionId) ?? [])],
      nextCursor: null, skippedNotSharedCount: 0 }));
  }
  const detailQuery = body === null ? null : AutomationDefinitionDetailsRequestSchema.parse(body);
  if ((method === 'GET' || detailQuery !== null) && failAutomationReads) return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
  if (detailQuery) {
    const selected = rows.filter(row => detailQuery.scopeSessionId ? row.scopeSessionId === detailQuery.scopeSessionId
      : detailQuery.scope === 'account_inline' ? row.scopeSessionId === null : true);
    return Response.json(AutomationDefinitionDetailsResponseSchema.parse({ automations: selected, nextCursor: null }));
  }
  if (url.pathname === '/v3/automations' && method === 'GET') {
    const scope = url.searchParams.get('scopeSessionId');
    const selected = rows.filter(row => scope ? row.scopeSessionId === scope
      : url.searchParams.get('scope') === 'account_inline' ? row.scopeSessionId === null : true);
    return Response.json(AutomationDefinitionListResponseSchema.parse({ automations: selected.map(row => {
      const { executionRecipe: _recipe, templateCiphertext: _template, ...summary } = row;
      return { ...summary, triggers: row.triggers.map(({ triggerDefinitionEnvelope: _envelope, ...trigger }) => trigger) };
    }), nextCursor: null }));
  }
  if (url.pathname === '/v3/automations' && method === 'POST') {
    const input = AutomationDefinitionCreateRequestSchema.parse(JSON.parse(String(init?.body)));
    const staleTurn = input.triggers.some(({ trigger }) => trigger.kind === 'sessionLifecycle'
      && trigger.policy.kind === 'currentTurn'
      && trigger.policy.sourceTurnId !== fixtureSession.latestTurnId);
    if (staleTurn) return Response.json({ error: 'sourceTurnNotCurrent' }, { status: 400 });
    const row = AutomationDefinitionDetailSchema.parse({ id: input.automationId, name: input.name,
      description: input.description ?? null, enabled: input.enabled, workflowDefinitionId: input.workflowDefinitionId ?? null,
      scopeSessionId: input.scopeSessionId ?? null, targetType: null, existingSessionId: null,
      templateVersion: input.executionRecipe!.templateVersion, lastRunAt: null, createdAt: 1, updatedAt: 1,
      executionRecipe: input.executionRecipe, assignments: input.assignments?.map(assignment => ({ ...assignment,
        enabled: assignment.enabled ?? true, priority: assignment.priority ?? 0, updatedAt: 1 })) ?? [],
      triggers: input.triggers.map(row => createWorkflowAutomationTriggerDetailFixture(input.automationId, row)),
    });
    rows = [...rows, row];
    return Response.json(row);
  }
  const id = decodeURIComponent(url.pathname.slice('/v3/automations/'.length));
  const row = rows.find(candidate => candidate.id === id);
  if (!row) return Response.json({ error: 'not_found' }, { status: 404 });
  if (method === 'PUT') {
    const input = AutomationDefinitionReconcileRequestSchema.parse(JSON.parse(String(init?.body)));
    const updated = AutomationDefinitionDetailSchema.parse({ ...row, templateVersion: row.templateVersion + 1,
      enabled: input.enabled ?? row.enabled, executionRecipe: input.executionRecipe ?? row.executionRecipe,
      triggers: row.triggers.map(trigger => {
        const patch = input.triggers.find(item => item.kind === 'existing' && item.triggerId === trigger.id);
        return patch?.kind === 'existing' ? { ...trigger, enabled: patch.enabled ?? trigger.enabled } : trigger;
      }),
    });
    rows = rows.map(candidate => candidate.id === id ? updated : candidate);
    return Response.json(updated);
  }
  return Response.json(row);
});

function answer(sets: readonly WorkflowTriggerSetV1[]) {
  failAutomationReads = false;
  rows = sets.map(set => AutomationDefinitionDetailSchema.parse({ id: set.automationId, name: 'Session habit',
    description: null, enabled: set.enabled, workflowDefinitionId: set.target?.kind === 'workflow' ? set.target.ref : null,
    scopeSessionId: set.scopeSessionId ?? 'session-1',
    targetType: null, existingSessionId: null, templateVersion: set.revision, lastRunAt: null, createdAt: 1, updatedAt: 1,
    assignments: [{ machineId: 'machine-a', enabled: true, priority: 0, updatedAt: 1 }],
    executionRecipe: AutomationStoredWorkflowDefinitionRecipeV2Schema.parse({ v: 2, templateVersion: set.revision,
      workflow: { t: 'plain', v: AutomationStoredWorkflowDefinitionV2Schema.parse({ workspace: { directory: '/repo' },
        executionTarget: { kind: 'session' },
        ...(set.target?.kind === 'workflow' ? {} : { inlineDefinition: set.target?.kind === 'inline' ? set.target.definition : definition }) }) }, triggerEvidence: null }), triggers: set.triggers.map(trigger => trigger.kind === 'sessionLifecycle'
        ? createWorkflowAutomationTriggerDetailFixture(set.automationId, { triggerId: trigger.id, trigger: {
            kind: trigger.kind, enabled: trigger.enabled, ...(trigger.subject === undefined ? {} : { subject: trigger.subject }),
            events: trigger.events, policy: trigger.policy,
        } }, trigger.revision) : trigger),
  }));
}

async function settle() {
  await flushHookEffects();
}

let home: ReturnType<typeof import('@/sync/domains/server/serverRuntime')['getActiveServerSnapshot']>;
let singleton: Awaited<ReturnType<typeof loadSyncSingletonForTests>>;
let workflowHttp: Awaited<ReturnType<typeof installWorkflowActionHttpBoundary>>;
let machineRow: ReturnType<typeof createPlainMachineRowFixture>;
let previousState = getStorage().getState();
function resetTriggerSets() {
  const state = getStorage().getState();
  if (!('resetWorkflowTriggerSets' in state) || typeof state.resetWorkflowTriggerSets !== 'function') {
    throw new Error('The real Automation store must provide resetWorkflowTriggerSets');
  }
  state.resetWorkflowTriggerSets();
}
beforeEach(async () => {
  previousState = getStorage().getState();
  fixtureAccountId = 'account-a';
  workflowInventory = WorkflowDefinitionListResultV1Schema.parse({ definitions: [] });
  // Account admission and read caches outlive the restored React store.
  singleton = await loadSyncSingletonForTests();
  const homeNumber = ++fixtureHome;
  const runtime = await import('@/sync/domains/server/serverRuntime');
  const profile = await runtime.upsertServerProfileOnly({ serverUrl: `https://session-habits-${homeNumber}.test` });
  const { setServerProfileIdentityForUrl } = await import('@/sync/domains/server/serverProfiles');
  expect(await setServerProfileIdentityForUrl(profile.serverUrl, `srv_session_habit_home_${homeNumber}`)).not.toBeNull();
  await runtime.setActiveServer({ serverId: profile.id });
  home = runtime.getActiveServerSnapshot();
  resetTriggerSets();
  rows = [];
  failAutomationReads = false;
  failRunReads = false;
  holdAutomationRead = undefined;
  finishRunRead = undefined;
  automationHttp.mockClear();
  runListInputs = [];
  subjectQueries = [];
  contextAttachmentsBySession.clear();
  machineRow = createPlainMachineRowFixture({ id: 'machine-a', accountId: fixtureAccountId,
    machine: createMachineFixture({ id: 'machine-a', activeAt: Date.now(), accessClass: 'full' }) });
  fixtureSession = createSessionFixture({ id: 'session-1', serverId: home.serverId, active: true,
    metadata: { machineId: 'machine-a', path: '/repo', host: 'tester.local' } });
  workflowHttp = await installWorkflowActionHttpBoundary({ accountId: () => fixtureAccountId, automationDefinitions: automationHttp,
    machineRows: () => [machineRow],
    sessionRows: accountId => accountId === fixtureAccountId ? [createPlainSessionByIdResponseFixture(fixtureSession).session] : [],
    fixtureResponse: async (actionId, input) => {
      if (actionId === 'workflow.definition.list') {
        workflowInventoryReads += 1;
        return { ok: true, result: workflowInventory };
      }
      if (actionId === 'workflow.run.list') {
        runListInputs.push(input);
        await finishRunRead?.();
        if (failRunReads) return { ok: false, error: 'temporarily_unavailable', errorCode: 'target_unavailable' };
        return { ok: true, result: { runs: [], metadataByRunId: {} } };
      }
      if (actionId === 'workflow.run.summaries') {
        const request = WorkflowRunAutomationSummariesRequestV1Schema.parse(input);
        return { ok: true, result: WorkflowRunAutomationSummariesResultV1Schema.parse({
          automationSummaries: request.automationIds.map(automationId => ({ automationId, lastRun: null })),
          remainingAutomationIds: [],
        }) };
      }
      throw new Error(`Unexpected fixture Action ${actionId}`);
    } });
  workflowHttp.prime();
  await (await import('@/sync/runtime/orchestration/connectionManager')).restoreConnectionToActiveServer(workflowHttp.credentials);
  const { sync } = await import('@/sync/sync');
  expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
  await sync.resumeSync('server-reachable');
  await seedSessionMachine(true);
});

async function switchWorkflowAccount(accountId: string) {
  fixtureAccountId = accountId;
  await workflowHttp.refreshAccount();
  const { sync } = await import('@/sync/sync');
  expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
  await vi.waitFor(() => {
    expect(getStorage().getState().profileScope?.accountId).toBe(accountId);
    expect(getStorage().getState().isDataReady).toBe(true);
  });
  await seedSessionMachine(true);
}
afterEach(async () => {
  await standardCleanup();
  installDisconnectedServerSocketBoundary(configureWorkflowSocket);
  resetTriggerSets();
  await workflowHttp?.dispose();
  singleton.dispose();
  (await import('@/sync/domains/state/disclosureUiState')).sessionInfoDisclosuresState.remove('writesHere');
  getStorage().setState(previousState, true);
  routeParams.current = {};
});

async function seedSessionMachine(machineActive: boolean) {
  const previous = getStorage().getState().machines['machine-a'];
  const observedAt = Math.max(Date.now(), (previous?.activeAt ?? 0) + 1);
  machineRow = { ...createPlainMachineRowFixture({ id: 'machine-a', accountId: fixtureAccountId,
    machine: createMachineFixture({ id: 'machine-a', activeAt: observedAt, accessClass: 'full' }) }),
    presenceProtocolVersion: 1, active: machineActive, activeAt: observedAt, updatedAt: observedAt };
  await act(async () => { await (await import('@/sync/sync')).sync.refreshMachines(); });
  const machine = getStorage().getState().machines['machine-a'];
  if (!machine?.metadata) throw new Error('The Home census must publish the Session Machine');
  expect(isMachineOnline(machine)).toBe(machineActive);
  act(() => {
    getStorage().getState().applySessions([fixtureSession]);
  });
  return machine;
}

const ROW = 'subject-triggers:set-1:trig-1';

it('saves and reuses one Session-lifetime weekly upkeep automation from the Suggestions switch', async () => {
  const store = getStorage();
  const session = store.getState().sessions['session-1']!;
  const bot = { ...session, metadata: { ...session.metadata!, bot: { kind: 'bot' as const } } };
  act(() => store.getState().applySessions([bot]));
  const screen = await renderScreen(<InjectedAuthProvider credentials={workflowHttp.credentials}>
    <AppPaneProvider><SessionAutomationsPane sessionId={bot.id} serverId={home.serverId} /></AppPaneProvider>
  </InjectedAuthProvider>);
  const control = () => screen.findAllByProps({ testID: 'session-automations-suggestions' })
    .find(node => typeof node.props.onValueChange === 'function' && typeof node.props.value === 'boolean');
  await vi.waitFor(() => expect(control()?.props.disabled).toBe(false));
  expect(control()?.props.value).toBe(false);
  await act(async () => { await control()!.props.onValueChange(true); });
  await vi.waitFor(() => expect(control()?.props.value).toBe(true));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ scopeSessionId: bot.id, triggers: [{ kind: 'schedule', enabled: true }] });
  await act(async () => { await control()!.props.onValueChange(false); });
  await vi.waitFor(() => expect(control()?.props.value).toBe(false));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.triggers[0]?.enabled).toBe(false);
});

it('shows an off Session-lifetime inline schedule in Automations and turns on the saved trigger', async () => {
  const { addWorkflowTrigger } = await import('@/sync/domains/workflows/workflowTriggerActions');
  const target = { kind: 'inline', definition: { ...definition,
    defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } } } } as const;
  const schedule = { kind: 'cron', scheduleExpr: '0 9 * * 1', everyMs: null, timezone: 'UTC' } as const;
  const write = await addWorkflowTrigger({ target, lifetimeSession: { sessionId: 'session-1' },
    trigger: { kind: 'schedule', enabled: false, schedule } });
  expect(write.set).toMatchObject({ scopeSessionId: 'session-1', enabled: true,
    destinations: { usesOriginSession: true, targetSessionIds: ['session-1'] },
    triggers: [{ id: write.triggerId, enabled: false }] });

  const screen = await renderScreen(<SessionAutomationsTestPane />);
  const switchId = `subject-triggers:${write.set.automationId}:${write.triggerId}-switch`;
  const control = () => screen.findByTestId(switchId);
  await vi.waitFor(() => expect(control()?.props).toMatchObject({ value: false, disabled: false }));
  await act(async () => { control()!.props.onValueChange(true); });
  await vi.waitFor(() => expect(rows).toMatchObject([{ id: write.set.automationId, scopeSessionId: 'session-1', enabled: true,
    triggers: [{ id: write.triggerId, enabled: true, schedule }] }]));
  await vi.waitFor(() => expect(control()?.props.value).toBe(true));
});

it('names an inline Session-lifetime reminder by what it runs in Automations and Work, and never calls an unread one gone', async () => {
  const { addWorkflowTrigger } = await import('@/sync/domains/workflows/workflowTriggerActions');
  const [step] = definition.blocks;
  if (step?.kind !== 'step') throw new Error('fixture definition must start with a step');
  // The subject read returns list-safe attachments only (no sets): the row's name comes from the
  // Session's loaded sets, the same target the session list's Scheduled row names.
  const target = { kind: 'inline', definition: { ...definition, blocks: [{ ...step, name: 'Cut 65 spec reminder' }],
    defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } } } } as const;
  const write = await addWorkflowTrigger({ target, lifetimeSession: { sessionId: 'session-1' },
    trigger: { kind: 'schedule', enabled: false, schedule: { kind: 'cron', scheduleExpr: '0 9 * * 0', everyMs: null, timezone: 'UTC' } } });
  contextAttachmentsBySession.set('session-1', [WorkflowAttachedTriggerV1Schema.parse({ automationId: 'unreadable', triggerId: 'gone',
    workflowDefinitionId: null, relation: 'direct', enabled: true, revision: 1,
    summary: { kind: 'sessionLifecycle', events: ['parentTurnCompleted'] },
    setUpBy: { accountId: 'account-a', displayName: 'Owner' } })]);

  const screen = await renderScreen(<SessionAutomationsTestPane />);
  await vi.waitFor(() => expect(screen.findByTestId(`subject-triggers:${write.set.automationId}:${write.triggerId}-switch`)).not.toBeNull());
  await vi.waitFor(() => expect(screen.getTextContent()).toContain('Cut 65 spec reminder'));
  expect(screen.getTextContent()).not.toContain('workflows.triggers.row.workflowUnavailable');
});

it('names an inline automation in Work by the prompt it sends', async () => {
  const { addWorkflowTrigger } = await import('@/sync/domains/workflows/workflowTriggerActions');
  const [step] = definition.blocks;
  if (step?.kind !== 'step') throw new Error('fixture definition must start with a step');
  const { name: _name, ...unnamed } = step;
  const write = await addWorkflowTrigger({ target: { kind: 'inline', definition: { ...definition,
    blocks: [{ ...unnamed, document: { ...step.document, text: 'Reread your last change' } }],
    defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } } } },
  lifetimeSession: { sessionId: 'session-1' }, trigger: { kind: 'schedule', enabled: true,
    schedule: { kind: 'cron', scheduleExpr: '0 9 * * 0', everyMs: null, timezone: 'UTC' } } });
  const screen = await renderScreen(<InjectedAuthProvider credentials={workflowHttp.credentials}>
    <AppPaneProvider><ItemList><SessionWorkComingUp sessionId="session-1" serverId={home.serverId} /></ItemList></AppPaneProvider>
  </InjectedAuthProvider>);
  await vi.waitFor(() => expect(screen.findByTestId(`session-work-coming-up:${write.set.automationId}`)).not.toBeNull());
  expect(screen.getTextContent()).toContain('Reread your last change');
  expect(screen.getTextContent()).not.toContain('workflows.triggers.row.workflowUnavailable');
});

const automationDraftArgs = { lifetimeSession: { sessionId: 'session-1' }, target: { kind: 'inline', definition: {
  ...definition, defaults: { ...definition.defaults, conversation: { kind: 'origin_session' } },
} }, trigger: { kind: 'schedule', enabled: false, schedule: {
  kind: 'cron', scheduleExpr: '0 9 * * 1', everyMs: null, timezone: 'UTC',
} } } as const;

/** The approved `workflow.trigger.add` result as the transcript delivers it: its saved snapshot is the off draft. */
async function renderAutomationDraftCard(saved: unknown) {
  const { WORKFLOW_TRIGGER_ADD_ACTION_ID } = await import('@happier-dev/protocol/actions/workflowTriggerActionIds');
  const { ApprovalRequestV2Schema } = await import('@happier-dev/protocol/approvals/approvalRequestV1');
  const { buildApprovalDecisionResult } = await import('@happier-dev/protocol/actions/executor/approvalResults');
  const { buildTrustedHostSessionInputAdmissionV1, SESSION_MESSAGE_PROVENANCE_META_KEY, withSessionInputAuthorityV1 } =
    await import('@happier-dev/protocol/sessions/messages/sessionInputAdmission');
  const { MessageView } = await import('@/components/sessions/transcript/MessageView');
  const { AppSessionTranscriptSourceProvider } = await import('@/components/sessions/transcript/source/appSessionTranscriptSource');
  const sessionId = 'session-1';
  const serverId = home.serverId;
  const actionId = WORKFLOW_TRIGGER_ADD_ACTION_ID;
  const artifactId = 'approve-qa-reminder';
  const actionArgs = automationDraftArgs;
  const settled = ApprovalRequestV2Schema.parse({
    v: 2, status: 'executed', createdAtMs: 1, updatedAtMs: 3, createdBy: { surface: 'agent', sessionId },
    requestedSurface: 'agent', actionId, summary: 'Add a QA reminder', actionArgs,
    executionOriginV1: { v: 1, authority: 'account_automation', surface: 'agent', actionId,
      caller: { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 }, serverId, requestId: artifactId },
    decision: { kind: 'approve', decidedAtMs: 2 }, execution: { ok: true, executedAtMs: 3, result: saved },
  });
  const observed = buildApprovalDecisionResult(settled);
  if (!observed.ok) throw new Error('Expected a delivered decision result');
  const { provenance, request } = buildTrustedHostSessionInputAdmissionV1('mcp');
  const message = {
    kind: 'user-text' as const, id: 'automation-approval-result', localId: `approval-result:${artifactId}`, createdAt: 4,
    text: JSON.stringify({ artifactId, actionId, ...observed.result as object }),
    meta: {
      ...withSessionInputAuthorityV1({}, { ...request, permission: { admittedPermissionCeiling: 'read-only' } }),
      [SESSION_MESSAGE_PROVENANCE_META_KEY]: provenance,
    },
  };
  return renderScreen(<InjectedAuthProvider credentials={workflowHttp.credentials}>
    <AppPaneProvider><AppSessionTranscriptSourceProvider sessionId={sessionId} serverId={serverId}>
      <MessageView sessionId={sessionId} serverId={serverId} metadata={null} message={message} />
    </AppSessionTranscriptSourceProvider></AppPaneProvider>
  </InjectedAuthProvider>);
}

it('renders the saved off Automation card with Turn on for the approved Action result', async () => {
  const { addWorkflowTrigger } = await import('@/sync/domains/workflows/workflowTriggerActions');
  const saved = await addWorkflowTrigger(automationDraftArgs);
  const screen = await renderAutomationDraftCard(saved);
  await vi.waitFor(() => expect(screen.findByTestId('transcript-automation-draft-enable')).not.toBeNull());
  expect(screen.getTextContent()).toContain('botTemplates.automationDraftProposed');
  expect(screen.getTextContent()).toContain('botTemplates.automationDraftOff');
  expect(screen.getTextContent()).not.toContain('message.approvalResult');
  await screen.pressByTestIdAsync('transcript-automation-draft-enable');
  await vi.waitFor(() => expect(rows[0]?.triggers[0]).toMatchObject({ id: saved.triggerId, enabled: true }));
  await vi.waitFor(() => expect(screen.getTextContent()).toContain('common.done'));
});

it('after a reload, the Automation card reads the persisted trigger state the Session already loaded', async () => {
  const { addWorkflowTrigger, listWorkflowTriggerPage, writeAccountTriggerEnabled } =
    await import('@/sync/domains/workflows/workflowTriggerActions');
  const saved = await addWorkflowTrigger(automationDraftArgs);
  await writeAccountTriggerEnabled(saved.set, saved.triggerId!, true);
  // A reload: the store starts empty and the Session's own read (Automations pane, Scheduled) hydrates it.
  resetTriggerSets();
  const requestsBeforeCard = automationHttp.mock.calls.length;
  await listWorkflowTriggerPage({ lifetimeSession: { sessionId: 'session-1' } });
  const hydratedRequests = automationHttp.mock.calls.length;
  expect(hydratedRequests).toBeGreaterThan(requestsBeforeCard);

  const screen = await renderAutomationDraftCard(saved);
  await vi.waitFor(() => expect(screen.getTextContent()).toContain('common.done'));
  expect(screen.findByTestId('transcript-automation-draft-enable')).toBeNull();
  expect(screen.getTextContent()).not.toContain('botTemplates.automationDraftProposed');
  expect(screen.getTextContent()).not.toContain('botTemplates.automationDraftOffUntilOn');
  // The card consumes the loaded projection; it never reads the trigger again itself.
  expect(automationHttp.mock.calls.length).toBe(hydratedRequests);

  // Turned off elsewhere (the Automations switch): the same card says off and offers Turn on again.
  const current = getStorage().getState().workflowTriggerSetsById[saved.set.automationId]!;
  await act(async () => { await writeAccountTriggerEnabled(current, saved.triggerId!, false); });
  await vi.waitFor(() => expect(screen.findByTestId('transcript-automation-draft-enable')).not.toBeNull());
  expect(screen.getTextContent()).toContain('botTemplates.automationDraftProposed');
});

it('updates the Automations pause switch when another client pauses the Bot', async () => {
  const store = getStorage();
  const session = store.getState().sessions['session-1']!;
  const bot = { ...session, metadata: { ...session.metadata!, bot: { kind: 'bot' as const } } };
  act(() => store.getState().applySessions([bot]));
  const screen = await renderScreen(<InjectedAuthProvider credentials={workflowHttp.credentials}>
    <AppPaneProvider><SessionAutomationsPane sessionId={bot.id} serverId={home.serverId} /></AppPaneProvider>
  </InjectedAuthProvider>);
  const pauseValue = () => screen.findAllByProps({ testID: 'session-automations-pause' })
    .find(node => typeof node.props.value === 'boolean')?.props.value;
  expect(pauseValue()).toBe(false);
  act(() => store.getState().applySessions([{ ...bot, botPausedAt: Date.now() }]));
  await vi.waitFor(() => expect(pauseValue()).toBe(true));
});

describe('the Session Info page Automations section', () => {
  it('keeps Session Automations accessible while the owner metadata is still loading', async () => {
    const store = getStorage();
    const session = store.getState().sessions['session-1']!;
    act(() => store.getState().applySessions([{ ...session, ownerMetadataView: null }]));

    const screen = await renderScreen(<SessionInfoSetup sessionId={session.id} />);
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
  });

  it('shares the admitted failures with Work even when inherited triggers group into one editor row', async () => {
    const attachment = {
      automationId: 'set-1', workflowDefinitionId: null, relation: 'context', enabled: true, revision: 1,
      summary: { kind: 'sessionLifecycle', events: ['parentTurnCompleted'] },
      setUpBy: { accountId: 'account-a', displayName: 'Owner' },
    };
    const completedAt = '2026-10-01T09:00:00.000Z';
    contextAttachmentsBySession.set('session-1', [
      WorkflowAttachedTriggerV1Schema.parse({ ...attachment, triggerId: 'healthy' }),
      WorkflowAttachedTriggerV1Schema.parse({ ...attachment, triggerId: 'failed', lastRun: {
        id: 'failed-run', state: 'failed', createdAt: completedAt, startedAt: completedAt,
        workflowCustodyState: null, attentionRequired: true, failureUnseen: true, invocationAttentionRequired: false,
      } }),
    ]);
    const openEditor = vi.fn();
    const screen = await renderScreen(<InjectedAuthProvider credentials={workflowHttp.credentials}>
      <AppPaneProvider><ItemList>
        <SessionHabitsSection sessionId="session-1" serverId={home.serverId} onOpenEditor={openEditor} />
        <SessionWorkComingUp sessionId="session-1" serverId={home.serverId} onOpenAutomations={openEditor} />
      </ItemList></AppPaneProvider>
    </InjectedAuthProvider>);
    await vi.waitFor(() => expect(screen.findAllByProps({ testID: 'session-info-automations-summary' })
      .find(node => typeof node.props.detail === 'string')?.props.detail)
      .toContain('sessionWork.comingUp.failedCount(count=1)'));
    const reads = automationHttp.mock.calls.flatMap(([url, init]) => {
      if (url.pathname !== '/v3/automations/query') return [];
      return [JSON.parse(String(init?.body))];
    });
    // Work also reads the Session's own automations once, to name the one that holds its own steps.
    expect(reads.filter(read => 'subject' in read)).toEqual([expect.objectContaining({ subject: expect.objectContaining({ kind: 'session', sessionId: 'session-1' }) })]);
    await screen.pressByTestIdAsync('session-work-coming-up:all');
    expect(openEditor).toHaveBeenCalledOnce();
  });
  it('profiles an empty Session among Account Habits and publishes no work for unchanged read results', async () => {
    const { resetWorkflowLibraryReadsForTests } = await import('@/components/workflows/library/workflowLibraryReads');
    resetWorkflowLibraryReadsForTests();
    // The FIN-REPLAY3 Account census has 62 sets. Keep that admission/projection
    // cardinality while all of these inline workflows belong to other Sessions.
    const unrelatedSets = Array.from({ length: 62 }, (_, index) => WorkflowTriggerSetV1Schema.parse({
      ...triggerSet([{ ...lifecycleTrigger(`unrelated-trigger-${index}`, true), subject: { kind: 'session', serverId: 'portable-home', sessionId: `other-session-${index}` } }]),
      automationId: `unrelated-set-${index}`, scopeSessionId: `other-session-${index}`,
    }));
    answer(unrelatedSets);
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    const transport = countTransportRequests(workflowHttp.request, (url, init) => `${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`);
    setRuntimeFetch(transport.request);
    const publications = countStoreNotifications(getStorage());
    const commits: { phase: string; duration: number }[] = [];
    const screen = await renderScreen(<SessionAutomationsTestPane onRender={(_id, phase, duration) => {
      commits.push({ phase, duration });
    }} />);
    try {
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
      screen.pressByTestId('session-work-writes-here-toggle');
      await vi.waitFor(() => expect(getStorage().getState().workflowTriggerSetIdsByQuery.account_all)
        .toHaveLength(unrelatedSets.length));
      const startup = { commits: commits.length, renderMs: commits.reduce((sum, item) => sum + item.duration, 0),
        publications: publications.read().length,
        triggerPublications: publications.read().filter(keys => keys.includes('workflowTriggerSetsById') || keys.includes('workflowTriggerSetIdsByQuery')).length,
        runPublications: publications.read().filter(keys => keys.includes('workflowRunListWindows')).length };
      const known = getStorage().getState().workflowTriggerSetIdsByQuery.account_all;
      expect(known).toHaveLength(unrelatedSets.length);
      const admitted = known!.map(id => getStorage().getState().workflowTriggerSetsById[id]!);
      // HTTP decodes new objects, even when the admitted facts did not change.
      const repeatedAnswers = Array.from({ length: 10 }, () => admitted.map(set => WorkflowTriggerSetV1Schema.parse(set)));
      // Prime destination window once before measuring unchanged restatements (W8-FIN-01 defers initial read while collapsed).
      act(() => {
        getStorage().getState().applyWorkflowRunListPage({ windowId: workflowRunListWindowStoreKey('destination:session-1', {
          serverId: home.serverId, accountId: 'account-a',
        }), runs: [], metadataByRunId: {}, nextCursor: null, mode: 'replace' });
      });
      publications.reset();
      commits.length = 0;
      for (const sets of repeatedAnswers) {
        act(() => {
          getStorage().getState().applyWorkflowTriggerSetPage({ queryKey: 'account_all', sets });
          getStorage().getState().applyWorkflowRunListPage({ windowId: workflowRunListWindowStoreKey('destination:session-1', {
            serverId: home.serverId, accountId: 'account-a',
          }), runs: [],
            metadataByRunId: {}, nextCursor: null, mode: 'replace' });
        });
      }
      const unchanged = { commits: commits.length,
        publications: publications.read().length,
        triggerPublications: publications.read().filter(keys => keys.includes('workflowTriggerSetsById') || keys.includes('workflowTriggerSetIdsByQuery')).length,
        runPublications: publications.read().filter(keys => keys.includes('workflowRunListWindows')).length };
      console.info('FIN_HABITS_PROFILE', JSON.stringify({ startup, unchanged, transport: transport.read() }));
      expect(unchanged).toEqual({ commits: 0, publications: 0, triggerPublications: 0, runPublications: 0 });
      // The section reads this Session as its selected subject, once.
      expect(subjectQueries).toEqual([{ kind: 'session', serverId: home.serverId, sessionId: 'session-1' }]);
    } finally {
      publications.stop();
      setRuntimeFetch(workflowHttp.request);
    }
  });

  it('keeps the editor loading until its selected trigger read settles', async () => {
    const { resetWorkflowLibraryReadsForTests } = await import('@/components/workflows/library/workflowLibraryReads');
    resetWorkflowLibraryReadsForTests();
    answer([]);
    const held = createDeferred<void>();
    holdAutomationRead = () => held.promise;
    try {
      const screen = await renderScreen(<SessionAutomationsTestPane />);
      await settle();
      expect(screen.findHostByTestId('subject-triggers-read')).not.toBeNull();
      expect(screen.findByTestId('subject-triggers-empty')).toBeNull();
      await act(async () => { held.resolve(); });
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
      expect(screen.findHostByTestId('subject-triggers-read')).toBeNull();
    } finally {
      held.resolve();
      holdAutomationRead = undefined;
    }
  });

  it('paints known Session Automations while the lifetime detail read is pending', async () => {
    const { subject: _subject, ...allSessions } = lifecycleTrigger('account-habit', true);
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), scopeSessionId: null,
      target: { kind: 'workflow', ref: 'builtin:review-and-converge' }, triggers: [allSessions] })]);
    rows = rows.map(row => ({ ...row, scopeSessionId: null }));
    const held = createDeferred<void>();
    const readLifetimeDetails = vi.fn(() => held.promise);
    holdAutomationRead = async (scopeSessionId) => {
      if (scopeSessionId === 'session-1') await readLifetimeDetails();
    };
    try {
      const screen = await renderScreen(<SessionAutomationsTestPane />);
      await vi.waitFor(() => expect(readLifetimeDetails).toHaveBeenCalled());
      await vi.waitFor(() => expect(screen.findHostByTestId('subject-triggers-read-only:set-1:account-habit')).not.toBeNull());
      expect(screen.findByTestId('review-habit:off')?.props.accessibilityState).toMatchObject({ checked: true });
      expect(screen.findByTestId('review-habit:eachTurn')?.props.accessibilityState).toMatchObject({ checked: false });
      expect(Boolean(screen.findHostByTestId('subject-triggers-read'))).toBe(false);
      expect(runListInputs).toHaveLength(0);
      await act(async () => { held.resolve(); });
    } finally {
      held.resolve();
      holdAutomationRead = undefined;
    }
  });

  it('keeps the selected trigger empty state during an expanded destination read', async () => {
    const { resetWorkflowLibraryReadsForTests } = await import('@/components/workflows/library/workflowLibraryReads');
    resetWorkflowLibraryReadsForTests();
    answer([]);
    const held = createDeferred<void>();
    try {
      const screen = await renderScreen(<SessionAutomationsTestPane />);
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
      finishRunRead = () => held.promise;
      screen.pressByTestId('session-work-writes-here-toggle');
      await vi.waitFor(() => expect(runListInputs).toContainEqual(expect.objectContaining({ targetSessionId: 'session-1' })));
      expect(Boolean(screen.findHostByTestId('subject-triggers-read'))).toBe(false);
      expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull();
      expect(screen.findByTestId('session-work-writes-here')).toBeNull();
      await act(async () => { held.resolve(); });
    } finally {
      held.resolve();
      finishRunRead = undefined;
    }
  });

  it('opens the sentence builder once when Work\'s + › Add a trigger lands on Info with its token', async () => {
    const mount = () => <InjectedAuthProvider credentials={workflowHttp?.credentials ?? null}>
      <AppPaneProvider><ItemList><SessionHabitsSection sessionId="session-1" serverId={home.serverId} /></ItemList></AppPaneProvider>
    </InjectedAuthProvider>;
    routeParams.current = { addTrigger: 'press-1' };
    const screen = await renderScreen(mount());
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('workflow-builder')).not.toBeNull());
    // WF-ACCEPT-1118 item 3 (lab round 1116c pop-v): the editor's own sentence on a new draft. No step is preselected
    // ("Add a first step", no separate verb chip), the title names the resource, and the foot is Open in the editor.
    expect(screen.findByTestId('workflow-builder-verb')).toBeNull();
    expect(screen.findByTestId('workflow-builder-sentence-add-step')).not.toBeNull();
    expect(screen.findByTestId('workflow-builder-title')?.props.children).toContain('workflows.sentence.builder.titleFor');
    expect(screen.findByTestId('workflow-builder-open-editor')).not.toBeNull();
    expect(screen.getTextContent()).toContain('workflows.sentence.builder.openInEditor');
    expect(screen.getTextContent()).not.toContain('workflows.sentence.builder.addAnotherStep');
  });

  it('presents concurrent Habit read failures once and retries the section together', async () => {
    failAutomationReads = true;
    failRunReads = true;
    // The Account-wide read is asked only while "Writes here" is open.
    (await import('@/sync/domains/state/disclosureUiState')).sessionInfoDisclosuresState.set('writesHere', true);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    const failureIds = ['subject-triggers-read', 'session-work-writes-here-failed'];
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read-retry')).not.toBeNull());
    expect(failureIds.filter(id => screen.findHostByTestId(id) !== null)).toHaveLength(1);
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    failRunReads = false;
    automationHttp.mockClear();
    subjectQueries = [];
    await screen.pressByTestIdAsync('subject-triggers-read-retry');
    await vi.waitFor(() => expect(screen.findHostByTestId(ROW)).not.toBeNull());
    expect(failureIds.filter(id => screen.findHostByTestId(id) !== null)).toHaveLength(0);
    const queries = automationHttp.mock.calls.flatMap(([url, init]) => {
      if (url.pathname !== '/v3/automations/query') return [];
      const body = JSON.parse(String(init?.body));
      return 'subject' in body ? [] : [AutomationDefinitionDetailsRequestSchema.parse(body)];
    });
    // One press asks every read of the section again. The Account-all Action maps to an unfiltered HTTP query,
    // not a scope enum; Sync's own retry of the failed read can run beside it, so its count isn't the contract.
    expect(queries.filter(query => query.scopeSessionId === undefined && query.scope === undefined)).not.toHaveLength(0);
    expect(queries.filter(query => query.scopeSessionId === 'session-1')).not.toHaveLength(0);
    expect(subjectQueries).toHaveLength(1);
  });

  it('shows an all-Session Account habit as an inherited row without Session mutation controls', async () => {
    const { subject: _subject, ...allSessions } = lifecycleTrigger('account-habit', true);
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), scopeSessionId: null,
      target: { kind: 'workflow', ref: 'builtin:review-and-converge' }, triggers: [allSessions] })]);
    rows = rows.map(row => ({ ...row, scopeSessionId: null }));
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read-only:set-1:account-habit')).not.toBeNull());
    expect(screen.findByTestId('subject-triggers:set-1:account-habit-switch')).toBeNull();
    expect(screen.findByTestId('subject-triggers:set-1:account-habit')).toBeNull();
    const { router } = await import('expo-router');
    screen.pressByTestId('subject-triggers-read-only:set-1:account-habit');
    await vi.waitFor(() => expect(vi.mocked(router.push).mock.calls.at(-1)?.[0]).toEqual({ pathname: '/workflows',
      params: { serverId: home.serverId, trigger: 'set-1', triggerId: 'account-habit' } }));
  });

  it('shows an attached Project habit as inherited without offering Session mutation controls', async () => {
    const projectKey = 'project-context-habits';
    const session = getStorage().getState().sessions['session-1'];
    if (!session) throw new Error('Expected the Session fixture');
    act(() => getStorage().getState().applySessions([{ ...session, projectKey }]));
    const projectHabit = { ...lifecycleTrigger('project-habit', true),
      subject: { kind: 'project', serverId: 'portable-home', projectKey } };
    const unrelated = { ...lifecycleTrigger('unrelated-project-habit', true),
      subject: { kind: 'project', serverId: 'portable-home', projectKey: 'other-project' } };
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), scopeSessionId: null,
      triggers: [projectHabit, unrelated] })]);
    rows = rows.map(row => ({ ...row, scopeSessionId: null }));
    // The server's attached-query response owns this Session-to-Project relation.
    // Both real Project-subject definitions remain in details; only the admitted
    // Project attachment is returned for this Session, never an all-Session row.
    contextAttachmentsBySession.set('session-1', [WorkflowAttachedTriggerV1Schema.parse({ automationId: 'set-1', triggerId: projectHabit.id,
      workflowDefinitionId: null, relation: 'context', enabled: true, revision: projectHabit.revision,
      summary: { kind: 'sessionLifecycle', events: ['parentTurnCompleted'] },
      setUpBy: { accountId: 'account-a', displayName: 'Owner' },
    })]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read-only:set-1:project-habit')).not.toBeNull());
    expect(subjectQueries).toContainEqual(expect.objectContaining({ kind: 'session', sessionId: 'session-1' }));
    expect(screen.findByTestId('subject-triggers-read-only:set-1:unrelated-project-habit')).toBeNull();
    expect(screen.findByTestId('subject-triggers:set-1:project-habit-switch')).toBeNull();
    expect(screen.findByTestId('subject-triggers:set-1:project-habit')).toBeNull();
    expect(automationHttp.mock.calls.filter(([, init]) => init?.method === 'PUT' || init?.method === 'PATCH'
      || init?.method === 'DELETE')).toEqual([]);
  });

  it('reuses a successful forced census after a failed refresh for a later ordinary reader', async () => {
    answer([triggerSet([lifecycleTrigger('cycle', true)])]);
    const { sync } = await import('@/sync/sync');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime) throw new Error('Expected the connected Account lifetime');
    await sync.ensureCompleteFocusedAutomationDetails(lifetime);
    failAutomationReads = true;
    await expect(sync.ensureCompleteFocusedAutomationDetails(lifetime, { forceRefresh: true })).rejects.toBeDefined();
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([lifecycleTrigger('cycle', true)]), revision: 6 })]);
    const censusRequests = () => automationHttp.mock.calls.filter(([url, init]) => {
      if (url.pathname !== '/v3/automations/query') return false;
      const body = JSON.parse(String(init?.body));
      return body.details === true && Object.keys(body).every(key => key === 'limit' || key === 'details');
    }).length;
    const started = createDeferred<void>();
    const gate = createDeferred<void>();
    holdAutomationRead = async () => { started.resolve(); await gate.promise; };
    const before = censusRequests();
    const refreshed = sync.ensureCompleteFocusedAutomationDetails(lifetime, { forceRefresh: true });
    await started.promise;
    const joined = sync.ensureCompleteFocusedAutomationDetails(lifetime);
    gate.resolve();
    const [fresh, ordinary] = await Promise.all([refreshed, joined]);
    expect(fresh?.map(row => `${row.id}@${row.templateVersion}`)).toEqual(['set-1@6']);
    expect(ordinary?.map(row => `${row.id}@${row.templateVersion}`)).toEqual(['set-1@6']);
    expect(censusRequests() - before).toBe(1);
    await sync.ensureCompleteFocusedAutomationDetails(lifetime);
    expect(censusRequests() - before).toBe(1);
  });

  it('keeps destination-only Habit content mounted through a Machine flap and recovers when the Machine returns', async () => {
    const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
    const selection = materializeWorkflowStarterExample(example, {
      session: { serverId: 'portable-home', sessionId: 'session-1', machineId: 'machine-a' },
    });
    if (selection.status !== 'ready') throw new Error('Session-bound example required');
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), scopeSessionId: null,
      target: { kind: 'inline', definition: selection.example.definition },
      triggers: [{ id: 'timer', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
        triggerDefinitionEnvelope: null, kind: 'schedule', nextRunAt: null,
        schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } }],
    })]);
    rows = rows.map(row => ({ ...row, scopeSessionId: null }));
    const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
    sessionInfoDisclosuresState.set('writesHere', true);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findHostByTestId('scheduled-workflow:set-1:timer')).not.toBeNull());
    const row = screen.findHostByTestId('scheduled-workflow:set-1:timer');
    const section = screen.findHostByTestId('subject-triggers');
    const readsBeforeOffline = automationHttp.mock.calls.length;
    await seedSessionMachine(false);
    expect(automationHttp.mock.calls.length).toBe(readsBeforeOffline);
    expect(screen.findHostByTestId('scheduled-workflow:set-1:timer') === row, 'offline keeps the scheduled row').toBe(true);
    failAutomationReads = true;
    const { SubjectTriggersSectionContent } = await import('./SubjectTriggersSection');
    await act(async () => screen.findByType(SubjectTriggersSectionContent).props.automations.read.retry());
    await vi.waitFor(() => expect(screen.findHostByTestId('subject-triggers-read')).not.toBeNull());
    expect(screen.findHostByTestId('scheduled-workflow:set-1:timer') === row, 'failed refresh retains the scheduled content').toBe(true);
    failAutomationReads = false;
    // The Machine's return reads again by itself, without a Retry tap.
    await seedSessionMachine(true);
    await settle();
    await vi.waitFor(() => expect(screen.findHostByTestId('subject-triggers-read')).toBeNull());
    expect(screen.findHostByTestId('subject-triggers') === section).toBe(true);
    expect(screen.findHostByTestId('scheduled-workflow:set-1:timer') === row).toBe(true);
  });

  it('reads workflow options only after a Habit editor opens', async () => {
    // A cold Account scope, independent of editors opened earlier in this file.
    await switchWorkflowAccount('account-habit-cold');
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    workflowInventoryReads = 0;
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId(ROW)).not.toBeNull());
    expect(workflowInventoryReads).toBe(0);
    await screen.pressByTestIdAsync(ROW);
    await vi.waitFor(() => expect(workflowInventoryReads).toBeGreaterThan(0));
  });

  it('reuses loaded workflow options when a Habit editor reopens in the same Account', async () => {
    await switchWorkflowAccount('account-habit-warm');
    const savedWorkflow = { ref: '10000000-0000-4000-8000-000000000001', title: 'Saved follow-up workflow' };
    workflowInventory = WorkflowDefinitionListResultV1Schema.parse({
      definitions: [{
        kind: 'workflow-definition.v1', definitionId: savedWorkflow.ref,
        revision: { headerVersion: 1, bodyVersion: 1 },
        metadata: { title: savedWorkflow.title },
        ownerAccountId: fixtureAccountId, access: 'owner', contentStatus: 'available',
        stepCount: 1, triggers: [], nextRunAt: null,
      }],
    });
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    workflowInventoryReads = 0;
    const { useWorkflowDefinitionLibrary } = await import('../library/workflowLibraryReads');
    const library = await renderHook(() => useWorkflowDefinitionLibrary({ demanded: false }));
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await vi.waitFor(() => expect(screen.findByTestId(ROW)).not.toBeNull());
    await screen.pressByTestIdAsync(ROW);
    await vi.waitFor(() => expect(workflowInventoryReads).toBeGreaterThan(0));
    const { TriggerPopover } = await import('./TriggerPopover');
    const expectSavedWorkflow = () => expect(screen.findByType(TriggerPopover).props.workflowOptions)
      .toContainEqual(expect.objectContaining(savedWorkflow));
    await vi.waitFor(expectSavedWorkflow);
    await vi.waitFor(() => expect(library.getCurrent()).toMatchObject({
      status: 'loaded', loadingMore: false, loadMoreFailed: false,
      definitions: [expect.objectContaining({ definitionId: savedWorkflow.ref })],
    }));
    await act(async () => screen.findByType(TriggerPopover).props.onRequestClose());
    await vi.waitFor(() => expect(screen.findAllByType(TriggerPopover)).toHaveLength(0));

    workflowInventoryReads = 0;
    await screen.pressByTestIdAsync(ROW);
    await vi.waitFor(expectSavedWorkflow);
    await settle();
    expect(workflowInventoryReads).toBe(0);
  });
  it.each(['starts-and-writes', 'account-writes', 'starts-only'] as const)(
    'shows a scheduled Habit exactly once in its owning group (%s), retaining it after a read failure', async (relation) => {
      const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
      const selection = materializeWorkflowStarterExample(example, {
        session: { serverId: 'portable-home', sessionId: relation === 'starts-only' ? 'elsewhere' : 'session-1', machineId: 'machine-a' },
      });
      if (selection.status !== 'ready') throw new Error('Session-bound example required');
      const set = WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]),
        scopeSessionId: relation === 'account-writes' ? null : 'session-1',
        target: { kind: 'inline', definition: selection.example.definition },
        triggers: [{ id: 'timer', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
          triggerDefinitionEnvelope: null, kind: 'schedule', nextRunAt: null,
          schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } }],
      });
      answer([set]);
      // The HTTP producer carries Account scope explicitly, rather than the
      // older helper's default Session scope. Real Actions derive destinations.
      if (relation === 'account-writes') {
        rows = rows.map(row => ({ ...row, scopeSessionId: null }));
        const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
        sessionInfoDisclosuresState.set('writesHere', true);
      }
      const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
      await settle();
      const startsId = 'subject-triggers:set-1:timer';
      const writesId = 'scheduled-workflow:set-1:timer';
      const assertPlacement = () => {
        const starts = screen.findByTestId(startsId);
        const writes = screen.findByTestId(writesId);
        expect(Number(starts !== null) + Number(writes !== null)).toBe(1);
        expect(starts !== null).toBe(relation !== 'account-writes');
        expect(writes !== null).toBe(relation === 'account-writes');
      };
      await vi.waitFor(assertPlacement);
      // A failed refresh must not remove or duplicate last-known content.
      const { useSessionWorkflowContext } = await import('./useSessionWorkflowContext');
      const read = await renderHook(() => useSessionWorkflowContext('session-1', { demanded: true }));
      await vi.waitFor(() => expect(read.getCurrent().status).toBe('ready'));
      const censusRequests = () => automationHttp.mock.calls.filter(([url, init]) => {
        if (url.pathname !== '/v3/automations/query') return false;
        const body = JSON.parse(String(init?.body));
        return body.details === true && body.scopeSessionId === undefined && body.scope === undefined && body.subject === undefined;
      }).length;
      const warmRequests = censusRequests();
      await read.rerender();
      expect(censusRequests() - warmRequests).toBe(0);
      failAutomationReads = true;
      await act(async () => {
        read.getCurrent().retry();
      });
      await vi.waitFor(() => expect(censusRequests() - warmRequests).toBe(1));
      await vi.waitFor(() => expect(read.getCurrent().status).toBe('failed'));
      expect(censusRequests() - warmRequests).toBe(1);
      assertPlacement();
      failAutomationReads = false;
      const failedRequests = censusRequests();
      await act(async () => { read.getCurrent().retry(); });
      await vi.waitFor(() => expect(read.getCurrent().status).toBe('ready'));
      expect(censusRequests() - failedRequests).toBe(1);
      await read.rerender();
      expect(censusRequests() - failedRequests).toBe(1);
      assertPlacement();
    },
  );
  it('keeps ordinary rows usable while the PR-link read is unavailable, with no section-level band', async () => {
    // No Channels Data collection is installed for this Account, so the real
    // PR-link reader refuses independently of the readable Automation rows.
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId(`${ROW}-switch`)?.props.value).toBe(true));
    expect(screen.findByTestId('subject-triggers-read')).toBeNull();
  });
  it('shows an Account schedule held by a Run in the Session it writes to', async () => {
    const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
    const selection = materializeWorkflowStarterExample(example, {
      session: { serverId: 'portable-home', sessionId: 'session-1', machineId: 'machine-a' },
    });
    if (selection.status !== 'ready') throw new Error('Session-bound example required');
    const { createPlainArtifactHttpFixture } = await import('@/dev/testkit/harness/artifactStoreBoundary');
    const definitionId = '11111111-1111-4111-8111-111111111111';
    workflowHttp.artifacts.replaceStoredRow(createPlainArtifactHttpFixture({ id: definitionId, isDecrypted: true, title: 'Held daily summary',
      headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
      rawHeader: { kind: 'workflow-definition.v1', definitionId, revision: { headerVersion: 1, bodyVersion: 1 },
        metadata: { title: 'Held daily summary' } },
      body: JSON.stringify({ kind: 'workflow-definition.v1', definition: selection.example.definition }),
    }, 'account-a'));
    const timer = { id: 'timer', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
      triggerDefinitionEnvelope: null, kind: 'schedule', nextRunAt: Date.now() - 1,
      schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } } as const;
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), triggers: [timer] })]);
    rows = rows.map(row => AutomationDefinitionDetailSchema.parse({ ...row, scopeSessionId: null,
      workflowDefinitionId: definitionId, scheduleHolds: [{ triggerId: timer.id, reason: 'open_occurrence',
        runId: 'prior-run', runState: 'waiting_for_review' }],
      executionRecipe: { ...row.executionRecipe, workflow: { t: 'plain', v: {
        workspace: { directory: '/repo' }, executionTarget: { kind: 'session' },
      } } },
    }));
    const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
    sessionInfoDisclosuresState.set('writesHere', true);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('scheduled-workflow:set-1:timer')).not.toBeNull());
    expect(screen.getTextContent()).toContain('workflows.triggers.row.heldShort');
    expect(screen.findByTestId('subject-triggers:set-1:timer')).toBeNull();
  });
  it('turns one trigger on or off through workflow.trigger.update, never by pausing its Automation', async () => {
    // trig-1 is off at trigger level inside an enabled set; trig-2 shares the set.
    answer([triggerSet([lifecycleTrigger('trig-1', false), lifecycleTrigger('trig-2', true)])]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();

    // The real Session resolver chooses its placement. Account HTTP owns the
    // trigger rows; its list must keep the Session filter and Account token.
    expect(automationHttp.mock.calls.some(([url, init]) => url.pathname === '/v3/automations/query'
      && JSON.parse(String(init?.body)).scopeSessionId === 'session-1'
      && new Headers(init?.headers).get('Authorization')?.startsWith('Bearer '))).toBe(true);
    await vi.waitFor(() => expect(screen.findByTestId(`${ROW}-switch`)).not.toBeNull());
    const offSwitch = screen.findByTestId(`${ROW}-switch`);
    expect(offSwitch?.props.value).toBe(false);
    await act(async () => {
      offSwitch?.props.onValueChange(true);
    });
    await settle();

    await vi.waitFor(() => expect(automationHttp.mock.calls.map(([url, init]) => ({ path: url.pathname, method: init?.method ?? 'GET' })))
      .toContainEqual({ path: '/v3/automations/set-1', method: 'PUT' }));
    await vi.waitFor(() => expect(screen.findByTestId(`${ROW}-switch`)?.props.value).toBe(true));
    const mutation = automationHttp.mock.calls.find(([url, init]) => url.pathname === '/v3/automations/set-1' && init?.method === 'PUT');
    expect(mutation).toBeDefined();
    expect(AutomationDefinitionReconcileRequestSchema.parse(JSON.parse(String(mutation?.[1]?.body)))).toMatchObject({
      expectedTemplateVersion: 4,
      triggers: [{ kind: 'existing', triggerId: 'trig-1', expectedRevision: 1, enabled: true },
        { kind: 'existing', triggerId: 'trig-2', expectedRevision: 1 }],
    });
    expect(rows[0]?.assignments).toEqual([{ machineId: 'machine-a', enabled: true, priority: 0, updatedAt: 1 }]);
    expect(rows[0]?.enabled).toBe(true);
    expect(getStorage().getState().automations['set-1']).toMatchObject({
      enabled: true, triggers: [{ id: 'trig-1', enabled: true }, { id: 'trig-2', enabled: true }],
    });
    expect(screen.findByTestId('subject-triggers:set-1:trig-2-switch')?.props.value).toBe(true);
  });

  it('saves changed inputs of a saved Workflow without sending back what the Home bound to it', async () => {
    const ref = 'builtin:plan-with-a-panel';
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([lifecycleTrigger('trig-1', true)]), target: { kind: 'workflow', ref } })]);
    rows = rows.map(row => {
      const recipe = row.executionRecipe as { workflow: { t: 'plain'; v: Record<string, unknown> } };
      return AutomationDefinitionDetailSchema.parse({ ...row, executionRecipe: { ...recipe, workflow: { t: 'plain',
        v: AutomationStoredWorkflowDefinitionV2Schema.parse({ ...recipe.workflow.v, inputs: { topic: 'before' },
          workflowTarget: { workflowDefinitionId: ref, owner: null } }) } } });
    });
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await vi.waitFor(() => expect(screen.findByTestId(ROW)).not.toBeNull());
    await screen.pressByTestIdAsync(ROW);
    const { TriggerPopover } = await import('./TriggerPopover');
    await vi.waitFor(() => expect(screen.findAllByType(TriggerPopover)).toHaveLength(1), { timeout: 5_000 });
    const popover = screen.findByType(TriggerPopover).props;
    await act(async () => popover.onSubmit(popover.initial, { target: { kind: 'workflow', ref }, trigger: null, inputs: { topic: 'after' } }));
    const write = automationHttp.mock.calls.find(([url, init]) => url.pathname === '/v3/automations/set-1' && init?.method === 'PUT');
    expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({ executionRecipe: { workflow: { t: 'plain', v: { inputs: { topic: 'after' } } } } });
  });

  it('draws the Session trigger that runs the built-in review as "Review my changes", and Off turns that trigger off (U8-R2 SH2)', async () => {
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    // The Session's trigger links the built-in review (a saved workflow), so its recipe holds no inline steps.
    rows = rows.map(row => {
      const recipe = row.executionRecipe as { workflow: { t: 'plain'; v: Record<string, unknown> } };
      const { inlineDefinition: _steps, ...workflow } = recipe.workflow.v;
      return AutomationDefinitionDetailSchema.parse({ ...row, workflowDefinitionId: 'builtin:review-and-converge',
        executionRecipe: { ...recipe, workflow: { t: 'plain', v: workflow } } });
    });
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('review-habit:eachTurn')?.props.accessibilityState).toMatchObject({ checked: true }));
    // The habit is one control, not also a trigger row beside it.
    expect(screen.findByTestId(ROW)).toBeNull();
    expect(screen.findByTestId('review-habit-reviewers')).not.toBeNull();
    const callsBeforeOff = automationHttp.mock.calls.length;
    await screen.pressByTestIdAsync('review-habit:off');
    await settle();
    await vi.waitFor(() => expect(automationHttp.mock.calls.some(([url, init]) => url.pathname === '/v3/automations/set-1'
      && init?.method === 'PUT')).toBe(true));
    const offCalls = automationHttp.mock.calls.slice(callsBeforeOff);
    const writeIndex = offCalls.findIndex(([url, init]) => url.pathname === '/v3/automations/set-1' && init?.method === 'PUT');
    const readsBeforeWrite = offCalls.slice(0, writeIndex);
    expect(readsBeforeWrite.some(([url, init]) => url.pathname === '/v3/automations/set-1' && (init?.method ?? 'GET') === 'GET')).toBe(true);
    expect(readsBeforeWrite.some(([url, init]) => url.pathname === '/v3/automations/query' && init?.method === 'POST'
      && JSON.parse(String(init.body)).scopeSessionId === 'session-1')).toBe(false);
    const mutation = automationHttp.mock.calls.find(([url, init]) => url.pathname === '/v3/automations/set-1' && init?.method === 'PUT');
    expect(AutomationDefinitionReconcileRequestSchema.parse(JSON.parse(String(mutation?.[1]?.body)))).toMatchObject({
      triggers: [{ kind: 'existing', triggerId: 'trig-1', enabled: false }],
    });
    await vi.waitFor(() => expect(screen.findByTestId('review-habit:off')?.props.accessibilityState).toMatchObject({ checked: true }));
    expect(screen.findByTestId('review-habit-reviewers')).toBeNull();
  });

  it('offers "Review my changes" off when no review trigger is set up, and Each turn asks who reviews first', async () => {
    answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('review-habit:off')?.props.accessibilityState).toMatchObject({ checked: true }));
    // An ordinary turn trigger stays an ordinary row.
    expect(screen.findByTestId(ROW)).not.toBeNull();
    await screen.pressByTestIdAsync('review-habit:eachTurn');
    await settle();
    expect(screen.findByTestId('review-habit-reviewer-setup')).not.toBeNull();
    expect(automationHttp.mock.calls.some(([url, init]) => url.pathname === '/v3/automations' && init?.method === 'POST')).toBe(false);
  });

  it('does not offer Each commit without a published Session-bound after-commit producer', async () => {
    const { findActionSpec } = await import('@happier-dev/protocol/actions/actionSpecs');
    const { serializeActionSpec } = await import('@happier-dev/protocol/actions/actionCatalog');
    const { RPC_METHODS } = await import('@happier-dev/protocol/rpc');
    const { buildResourceWorkflowTriggerStartOptions } = await import('./workflowTriggerStarts');
    const { projectWorkflowHostActionSpecs } = await import('../presentation/workflowActionCatalog');
    const commit = findActionSpec(RPC_METHODS.SCM_COMMIT_CREATE);
    if (!commit) throw new Error('The published commit Action must exist');
    // Generic after-Action settlement is live. The Session binder has not published
    // a Session operand for this Action, so it cannot start this Session's habit.
    const published = serializeActionSpec(commit, { includeOutputSchema: false });
    expect(published.automation?.after).toBe(true);
    expect(published.automation?.subjectKinds).not.toContain('session');
    expect(buildResourceWorkflowTriggerStartOptions({
      subject: { kind: 'session', serverId: home.serverId, sessionId: 'session-1' },
      actions: projectWorkflowHostActionSpecs([commit], undefined, 'automation'), events: [], machineId: 'machine-a',
    })).toEqual([]);

    answer([]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await vi.waitFor(() => expect(screen.findByTestId('review-habit:off')?.props.accessibilityState).toMatchObject({ checked: true }));
    expect(screen.findByTestId('review-habit:eachCommit')).toBeNull();
    await screen.pressByTestIdAsync('review-habit:eachTurn');
    await settle();
    expect(screen.findByTestId('review-habit-reviewer-setup')).not.toBeNull();
    expect(screen.findByTestId('review-habit:eachCommit')).toBeNull();
    expect(automationHttp.mock.calls.some(([url, init]) => url.pathname === '/v3/automations' && init?.method === 'POST')).toBe(false);
  });

  it('opens the first automation builder from an empty Automations pane', async () => {
    answer([]);
    const screen = await renderScreen(<SessionAutomationsTestPane />);
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
    await screen.pressByTestIdAsync('subject-triggers-add');
    await vi.waitFor(() => expect(screen.findByTestId('workflow-builder')).not.toBeNull());
  });

  it('draws no "Writes here" heading while nothing writes into this session, loading or loaded', async () => {
    const { resetWorkflowLibraryReadsForTests } = await import('@/components/workflows/library/workflowLibraryReads');
    const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
    resetWorkflowLibraryReadsForTests();
    sessionInfoDisclosuresState.set('writesHere', true);
    const runList: { finish: (() => void) | null } = { finish: null };
    answer([]);
    finishRunRead = () => new Promise<void>((resolve) => { runList.finish = resolve; });
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    // Still reading: a section that may not exist holds no skeleton that later collapses.
    expect(screen.findByTestId('session-work-writes-here')).toBeNull();
    await act(async () => {
      runList.finish?.();
    });
    await settle();
    expect(screen.findByTestId('session-work-writes-here')).toBeNull();
  });

  it('opens "When this turn finishes…" in the sentence builder bound to that exact turn', async () => {
    answer([]);
    routeParams.current = {
      sourceSessionId: 'session-1',
      sourceTurnId: 'turn-7',
      sourceServerId: home.serverId,
      sessionLifecycleEvents: 'parentTurnCompleted',
    };
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('workflow-builder')).not.toBeNull());
    const { router } = await import('expo-router');
    await screen.pressByTestIdAsync('workflow-builder-open-editor');
    const entry = vi.mocked(router.push).mock.calls.at(-1)?.[0];
    if (typeof entry !== 'object' || entry === null || !('params' in entry)) throw new Error('Expected the sentence editor route');
    const { readWorkflowDefinitionDraftSeed } = await import('@/sync/domains/workflows/workflowDefinitionDraftSeed');
    const seed = readWorkflowDefinitionDraftSeed(String(entry.params?.definitionDraftSeedId));
    expect(seed).toMatchObject({ lifetimeSession: { sessionId: 'session-1' }, triggers: { rows: [expect.objectContaining({
      trigger: expect.objectContaining({ kind: 'sessionLifecycle',
        subject: { kind: 'session', serverId: home.serverId, sessionId: 'session-1' },
        policy: { kind: 'currentTurn', sourceTurnId: 'turn-7' } }) })] } });
  });
  it.each(['a new', 'an existing'] as const)('uses the exact Session shortcut and explicitly adopts a newer turn for %s Workflow', async destination => {
    const { buildExactTurnAutomationRouteParams, readExactActiveParentTurn } =
      await import('@/components/automations/sessionLifecycle/exactTurnAutomationPrefill');
    const { createWorkflowDefinition } = await import('@/sync/domains/workflows/workflowDefinitionActions');
    const { createArtifactStoreBoundary } = await import('@/dev/testkit/harness/artifactStoreBoundary');
    const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => fixtureAccountId, encryptionMode: 'plain' });
    setRuntimeFetch(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/sessions/access-grants/list' && init?.method === 'POST') {
        return Response.json({
          visibility: 'complete',
          owner: { kind: 'account', accountId: fixtureAccountId, firstName: null, lastName: null, username: null, avatarUrl: null },
          primaryTeamId: null,
          grants: [],
          effectiveAccess: { v: 1, level: 'owner', sources: [], capabilities: createSessionAccessFixture().capabilities },
        });
      }
      if ((url.pathname === '/v1/artifacts' && init?.method === 'POST')
        || (url.pathname.startsWith('/v1/artifacts/') && artifacts.read(url.pathname.split('/')[3] ?? ''))) {
        const response = await artifacts.handle(url.pathname + url.search, init);
        if (response) return response;
      }
      return workflowHttp.request(input, init);
    });
    const saved = destination === 'an existing' ? await createWorkflowDefinition({
      definitionId: '10000000-0000-4000-8000-000000000002', metadata: { title: 'Follow up on the turn' }, definition,
    }) : null;
    if (saved) {
      workflowInventory = WorkflowDefinitionListResultV1Schema.parse({ definitions: [{
        kind: 'workflow-definition.v1', definitionId: saved.definitionId, revision: saved.revision,
        metadata: { title: 'Follow up on the turn' },
        ownerAccountId: fixtureAccountId, access: 'owner', contentStatus: 'available',
        stepCount: 1, triggers: [], nextRunAt: null,
      }] });
    }
    const publishTurn = async (latestTurnId: string) => {
      fixtureSession = { ...fixtureSession, latestTurnId, latestTurnStatus: 'in_progress' };
      await act(async () => { getStorage().getState().applySessions([fixtureSession]); });
    };
    await publishTurn('turn-a');
    const prefill = readExactActiveParentTurn(getStorage().getState().sessions['session-1']);
    if (!prefill) throw new Error('Expected the Session header to have an exact turn');
    routeParams.current = buildExactTurnAutomationRouteParams(prefill);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await vi.waitFor(() => expect(screen.findByTestId('workflow-builder')).not.toBeNull());

    let saveId = 'workflow-builder-save';
    if (saved) {
      await screen.pressByTestIdAsync('workflow-builder-link-existing');
      const pick = `resource-link-pick:${saved.definitionId}`;
      await vi.waitFor(() => expect(screen.findByTestId(pick)).not.toBeNull());
      await screen.pressByTestIdAsync(pick);
      saveId = 'resource-link-submit';
    } else {
      await screen.pressByTestIdAsync('workflow-builder-sentence-add-step');
      const finish = () => screen.findAll(node => typeof node.props.testID === 'string'
        && node.props.testID.endsWith(':option:workflow-builder-sentence-add-step-menu-finish')
        && typeof node.props.onPress === 'function').at(-1);
      await vi.waitFor(() => expect(finish()).toBeDefined());
      await act(async () => finish()?.props.onPress());
    }
    await vi.waitFor(() => expect(screen.findByTestId(saveId)?.props.disabled).toBe(false));
    await publishTurn('turn-b');

    const attempts = () => automationHttp.mock.calls
      .filter(([url, init]) => url.pathname === '/v3/automations' && init?.method === 'POST')
      .map(([, init]) => AutomationDefinitionCreateRequestSchema.parse(JSON.parse(String(init?.body))));
    await screen.pressByTestIdAsync(saveId);
    await vi.waitFor(() => expect(screen.getTextContent()).toContain('automations.exactTurn.staleBody'));
    expect(attempts()).toHaveLength(1);
    expect(attempts()[0]).toMatchObject({ workflowDefinitionId: expect.any(String), scopeSessionId: 'session-1', triggers: [{ trigger: {
      kind: 'sessionLifecycle', events: ['parentTurnCompleted'], policy: { kind: 'currentTurn', sourceTurnId: 'turn-a' },
    } }] });
    expect(rows).toEqual([]);

    const recoverId = saved ? 'resource-link-use-current-turn' : 'workflow-builder-use-current-turn';
    await screen.pressByTestIdAsync(recoverId);
    expect(attempts()).toHaveLength(1);
    await screen.pressByTestIdAsync(saveId);
    await vi.waitFor(() => expect(rows).toHaveLength(1));
    expect(attempts()).toHaveLength(2);
    expect(attempts()[1]?.workflowDefinitionId).toBe(attempts()[0]?.workflowDefinitionId);
    if (saved) expect(attempts()[1]?.workflowDefinitionId).toBe(saved.definitionId);
    expect(rows[0]?.triggers).toMatchObject([{ kind: 'sessionLifecycle', events: ['parentTurnCompleted'],
      policy: { kind: 'currentTurn', sourceTurnId: 'turn-b' } }]);
    if (saved) {
      const stored = rows[0]!;
      const rowId = `subject-triggers:${stored.id}:${stored.triggers[0]!.id}`;
      await vi.waitFor(() => expect(screen.findByTestId(rowId)?.props.accessibilityLabel)
        .toContain('automations.pluralEditor.lifecyclePolicy.currentTurn'));
    }
  });

  describe('when the session Machine is offline', () => {
    function failReads() {
      failAutomationReads = true;
    }

    it('retains Automation rows without repeating the unavailable starts notice below the Machine notice', async () => {
      const { installSessionActionRpcBoundary } = await import('@/dev/testkit/harness/sessionActionRpcBoundary');
      const { disconnectActiveServerConnection, restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
      const { RPC_ERROR_CODES, RPC_METHODS } = await import('@happier-dev/protocol/rpc');
      await disconnectActiveServerConnection();
      const startsRead = vi.fn();
      installSessionActionRpcBoundary(request => {
        if (!request.method.endsWith(`:${RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE}`)) {
          throw new Error(`Unexpected fixture RPC ${request.method}`);
        }
        startsRead();
        return null;
      }, { transformAcknowledgement: () => ({ ok: false, error: 'Machine unavailable', errorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE }) });
      await restoreConnectionToActiveServer(workflowHttp.credentials);
      await seedSessionMachine(false);
      answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
      const held = createDeferred<void>();
      holdAutomationRead = () => held.promise;
      const host = (offlineStatedAbove = false) => <PluginSurfaceFocusEligibilityProvider active>
        <SessionInfoSetup sessionId="session-1" offlineStatedAbove={offlineStatedAbove} />
      </PluginSurfaceFocusEligibilityProvider>;
      const screen = await renderScreen(host());
      try {
        await settle();
        expect(startsRead).not.toHaveBeenCalled();
        expect(screen.findHostByTestId('subject-triggers-read')).not.toBeNull();
        expect(screen.findByTestId('subject-triggers-starts-offline')).toBeNull();
        await act(async () => { held.resolve(); });
        await vi.waitFor(() => expect(screen.findByTestId(`${ROW}-switch`)?.props.value).toBe(true));
        expect(startsRead).not.toHaveBeenCalled();
        expect(screen.findByTestId('subject-triggers-starts-offline')).toBeNull();
        await screen.update(host(true));
        expect(screen.findByTestId(`${ROW}-switch`)?.props.value).toBe(true);
        expect(screen.findByTestId('subject-triggers-starts-offline')).toBeNull();
      } finally {
        held.resolve();
        holdAutomationRead = undefined;
      }
    });

    it('keeps a settled Habit read failure and its retry visible even when the Machine is offline', async () => {
      await seedSessionMachine(false);
      failReads();
      const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
      await settle();
      // DIAG-HABITS: Machine reachability does not turn a settled Account read failure into loading.
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read-retry')).not.toBeNull());
      expect(screen.findByTestId('subject-triggers-read')).not.toBeNull();
    });

    it('still says a failed read when the Machine is reachable', async () => {
      await seedSessionMachine(true);
      failReads();
      const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
      await settle();
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read')).not.toBeNull());
    });

    it('reads again by itself when the offline Machine returns', async () => {
      await seedSessionMachine(false);
      failReads();
      const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
      await settle();
      await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-read-retry')).not.toBeNull());
      expect(screen.findByTestId(`${ROW}-switch`)).toBeNull();
      answer([triggerSet([lifecycleTrigger('trig-1', true)])]);
      await seedSessionMachine(true);
      await settle();
      await vi.waitFor(() => expect(screen.findByTestId(`${ROW}-switch`)).not.toBeNull());
    });
  });

  it('W4-08: uses deferred Link/Sharing/Deployment controller in SessionSetupSections while Link sheet is closed', async () => {
    answer([]);
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    const { SubjectTriggersSectionContent } = await import('./SubjectTriggersSection');
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
    const contentProps = screen.findByType(SubjectTriggersSectionContent).props;
    // Closed Link sheet defers the 9 Link/Sharing/Deployment hooks to DeferredResourceLinkWorkflowSheet.
    expect(contentProps.automations.link).toBeUndefined();
    expect(contentProps.automations.deferredLink).toBeDefined();
  });

  it('W8-FIN-01: makes 0 destination workflow-storage reads while "Writes here" is collapsed, then loads on expand', async () => {
    const { resetWorkflowLibraryReadsForTests } = await import('@/components/workflows/library/workflowLibraryReads');
    const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
    resetWorkflowLibraryReadsForTests();
    sessionInfoDisclosuresState.remove('writesHere');
    answer([]);

    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());

    // Collapsed by default: 0 destination workflow.run.list reads on Session open.
    expect(runListInputs).toHaveLength(0);
    expect(screen.findByTestId('session-work-writes-here-toggle')).not.toBeNull();

    // Expanding "Writes here" issues the destination read on demand.
    await screen.pressByTestIdAsync('session-work-writes-here-toggle');
    await settle();
    await vi.waitFor(() => expect(runListInputs).toHaveLength(1));
    expect(runListInputs[0]).toMatchObject({ targetSessionId: 'session-1' });

    // Clean up disclosure state.
    sessionInfoDisclosuresState.remove('writesHere');
  });

  it('W8-FIN-02: retains focused account_all census settlement after a component-local binding retires', async () => {
    const { listWorkflowTriggerPage } = await import('@/sync/domains/workflows/workflowTriggerActions');
    const { captureActiveServerAccountScopeLifetime } = await import('@/sync/domains/scope/activeServerAccountScope');
    const activeLifetime = captureActiveServerAccountScopeLifetime();
    if (!activeLifetime) throw new Error('Expected active lifetime');

    // Simulate a component-local useServerCredentialAccountScopeBinding lifetime that retires on unmount.
    let bindingCurrent = true;
    const retireListeners = new Set<() => void>();
    const localBinding = {
      scope: activeLifetime.scope,
      isCurrent: () => bindingCurrent && activeLifetime.isCurrent(),
      onRetire: (listener: () => void) => {
        retireListeners.add(listener);
        return { dispose: () => { retireListeners.delete(listener); } };
      },
    };

    answer([]);
    await listWorkflowTriggerPage({ scope: 'account_all' }, {
      accountLifetime: localBinding,
      retainFocusedSettlement: true,
    });
    expect(getStorage().getState().hasSettledFocusedAccountTriggerRead(activeLifetime)).toBe(true);

    // Component unmounts -> its local binding retires, while the focused Account scope remains current.
    bindingCurrent = false;
    for (const listener of retireListeners) listener();
    retireListeners.clear();

    // Focused Account census must remain settled for other surfaces on the same Account!
    expect(getStorage().getState().hasSettledFocusedAccountTriggerRead(activeLifetime)).toBe(true);
  });

  it('W09: makes 0 account_all automation queries while "Writes here" is collapsed, then loads Account schedules on expand', async () => {
    const { sessionInfoDisclosuresState } = await import('@/sync/domains/state/disclosureUiState');
    sessionInfoDisclosuresState.remove('writesHere');
    const example = WORKFLOW_STARTER_EXAMPLES_V1.find(value => value.key === 'daily-summary-in-session')!;
    const selection = materializeWorkflowStarterExample(example, {
      session: { serverId: 'portable-home', sessionId: 'session-1', machineId: 'machine-a' },
    });
    if (selection.status !== 'ready') throw new Error('Session-bound example required');
    answer([WorkflowTriggerSetV1Schema.parse({ ...triggerSet([]), scopeSessionId: null,
      target: { kind: 'inline', definition: selection.example.definition },
      triggers: [{ id: 'timer', revision: 1, enabled: true, createdAt: 1, updatedAt: 1,
        triggerDefinitionEnvelope: null, kind: 'schedule', nextRunAt: null,
        schedule: { kind: 'interval', everyMs: 60_000, scheduleExpr: null, timezone: null } }],
    })]);
    rows = rows.map(row => ({ ...row, scopeSessionId: null }));
    automationHttp.mockClear();

    const accountAllQueries = () => automationHttp.mock.calls.flatMap(([url, init]) => {
      if (url.pathname !== '/v3/automations/query') return [];
      const body = JSON.parse(String(init?.body));
      if ('subject' in body) return [];
      const parsed = AutomationDefinitionDetailsRequestSchema.parse(body);
      return parsed.scopeSessionId === undefined && parsed.scope === undefined ? [parsed] : [];
    });

    // 1. Collapsed by default: 0 account_all queries; section settles ready; Account schedule hidden.
    const screen = await renderScreen(<SessionInfoSetup sessionId="session-1" />);
    await settle();
    await vi.waitFor(() => expect(screen.findByTestId('subject-triggers-empty')).not.toBeNull());
    expect(accountAllQueries()).toHaveLength(0);
    expect(screen.findByTestId('scheduled-workflow:set-1:timer')).toBeNull();
    expect(screen.findByTestId('session-work-writes-here-toggle')).not.toBeNull();

    // 2. Expanding "Writes here" immediately demands account_all and renders the Account schedule.
    await screen.pressByTestIdAsync('session-work-writes-here-toggle');
    await settle();
    await vi.waitFor(() => expect(accountAllQueries().length).toBeGreaterThanOrEqual(1));
    await vi.waitFor(() => expect(screen.findByTestId('scheduled-workflow:set-1:timer')).not.toBeNull());

    // 3. Collapsing "Writes here" withdraws the expanded presentation.
    await screen.pressByTestIdAsync('session-work-writes-here-toggle');
    await settle();
    expect(screen.findByTestId('scheduled-workflow:set-1:timer')).toBeNull();
    sessionInfoDisclosuresState.remove('writesHere');
  });

});
