// @vitest-environment jsdom

import { createServer } from 'node:net';
import { act, cloneElement, isValidElement, Profiler, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DatabaseOperationResultV1Schema, DatabaseTargetsListInputV1Schema, type DatabaseFilterV1 } from '@happier-dev/plugin-sdk/database';
import { describe, expect, it, vi } from 'vitest';
import { createDeferred } from '../../../../../../apps/cli/src/testkit/async/deferred.js';
import {
    DATABASE_ACCESS_READ_ACTION_ID_V1,
    DATABASE_ACCESS_SET_ACTION_ID_V1,
    DATABASE_CELL_READ_ACTION_ID_V1,
    DATABASE_DESCRIBE_ACTION_ID_V1,
    DATABASE_RELATIONS_LIST_ACTION_ID_V1,
    DATABASE_ROWS_READ_ACTION_ID_V1,
    DATABASE_SCHEMAS_LIST_ACTION_ID_V1,
    DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1,
    DATABASE_STATEMENT_RUN_ACTION_ID_V1,
    DATABASE_STATS_READ_ACTION_ID_V1,
    DATABASE_STRUCTURE_READ_ACTION_ID_V1,
    DATABASE_TARGETS_CONNECT_ACTION_ID_V1,
    DATABASE_TARGETS_FORGET_ACTION_ID_V1,
    DATABASE_TARGETS_LIST_ACTION_ID_V1,
    UI_DATABASE_DRAFT_READ_ACTION_ID_V1,
    UI_DATABASE_HISTORY_CLEAR_ACTION_ID_V1,
    UI_DATABASE_NAVIGATE_ACTION_ID_V1,
    UI_DATABASE_OPEN_ACTION_ID_V1,
} from '@happier-dev/database-protocol';
import { databaseActionLocalIdV1, type PluginClientActionHandler } from '@happier-dev/plugin-sdk/actions';
import { readAutomationDatabaseSubjectV1 } from '@happier-dev/plugin-sdk/automations';
import { DATABASE_READ_ACCESS_ATTACH_ACTION_ID_V1, DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1, type DatabaseDescriptorV1 } from '@happier-dev/plugin-sdk/database';
import { TEAM_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/teams/actionIdsV1';
import { NO_TEAM_CAPABILITIES_V1 } from '@happier-dev/protocol/teams/capabilities';
import { TeamsPageV1Schema } from '@happier-dev/protocol/teams/projections';
import { createDatabaseDescriptorV1Fixture } from '@happier-dev/database-protocol/testing/v1';
import { createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import {
  DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1, DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1,
  DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1,
  DATABASE_CONNECTION_SHARED_SECRET_ID, DATABASE_CONNECTION_SHARED_SECRET_PURPOSE, DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1,
} from '../../actionIdsDatabaseConnections.js';
import { createMemoryDaemonStorageFixture } from '../../daemonStorage.testkit.js';
import { createWorkbenchAccountCollectionFixture, resolveWorkbenchAccountCollectionFixture } from '../../accountCollections.testkit.js';
import { databaseConnections } from '../../databaseConnections.js';
import type { PluginAccountStorageScope } from '@happier-dev/plugin-sdk/storage';
import { DATABASE_CONNECTION_RESOURCE_ID_V1 } from '../../resources.js';
import { buildActionExecuteResultFromRecordedApprovalExecution } from '@happier-dev/protocol/actions/actionExecutor';
import { createTargetActionApprovalDecision } from '@happier-dev/protocol/actions/targetActionApprovalDecision';
import { TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { admitTargetActionApprovalTransition } from '@happier-dev/protocol/approvals/targetActionApprovalRequestTransition';
import { PluginUiActionControlExecutionV1Schema } from '@happier-dev/protocol/plugins/ui/actionControl';
import { decryptWithDataKeyResult, encryptWithDataKey } from '../../../../../../apps/cli/src/api/encryption';
import { projectContributedActionFailure } from '../../../../../../apps/cli/src/plugins/runtime/invocation/actions/contributedActionFailure';
import { settleTargetActionExecution } from '../../../../../../apps/cli/src/session/actions/approvals/targetActionSettlement';
import type { JsonValue, PluginEphemeralSharedScope } from '@happier-dev/plugin-sdk';
import { createPluginDeviceStorageFixture } from '../../../../../../apps/ui/sources/dev/testkit/fixtures/pluginDeviceStorageFixture';
import { computeSha256HexDigest, createCanonicalJsonSigningInput, isPluginError, PluginError } from '@happier-dev/plugin-sdk';
import {
  createPluginUiActionControlTestHost,
  createPluginClientTestkit,
  createPluginTestkit,
  createPluginUiTestkit,
  createSurfaceContextFixture,
  type PluginUiTestkit,
  type PluginUiTestkitExecuteActionInput,
  type PluginUiTestkitHostHandlers,
} from '@happier-dev/plugin-sdk/testing';
import { encodeBase64, formatSharedSavedSecretRefV1, projectNativeJsonValueForTransport } from '@happier-dev/plugin-sdk/protocol';
import { createPluginUiRnwSemanticSurfaceAdapter } from '@happier-dev/plugin-ui/testing';
import { HappierPageChromeProvider } from '@happier-dev/plugin-ui/presentation';
import { Button, SelectionTiles, defineUiSurface } from '@happier-dev/plugin-ui';
import * as collectionComponents from '@happier-dev/plugin-ui/components';
import type { SavedSecretChoiceListProps } from '@happier-dev/plugin-ui/components';
import { PluginUiHostPresentationScope, type PluginUiPresentationHost } from '@happier-dev/plugin-ui/advanced';
import { HappierUiEnvironmentProvider, projectHappierUiEnvironment } from '@happier-dev/plugin-ui/environment';
import { RelationData } from './RelationData.js';
import { RelationStructure } from './RelationStructure.js';
import * as relationDataComponents from './RelationData.js';
import { renderSurface as renderPanel } from './DatabasesPanel.js';
import * as workbenchPageComponents from './WorkbenchPage.js';
import { activate, openWorkbenchPage, renderSurface as renderPage } from './WorkbenchPage.js';
import type { PluginUiHostApi, RenderContext } from '@happier-dev/plugin-sdk/ui';
import { useDatabaseConsoleEditor, useDatabasePaneState, useWorkbenchDraft, WorkbenchProvider } from '../hooks.js';
import type { WorkbenchChange } from '../models.js';
import type { WorkbenchInstance } from '../workbench.js';
import { DatabaseConsole } from './DatabaseConsole.js';
import { StagedReview } from './StagedChanges.js';
import { databaseTargetKey, WORKBENCH_DISPLAY_PAGE_ROWS, useMountedWorkbenchAddress, useWorkbenchMount } from './mount.js';
import { CONSOLE_RESULT_PAGE_ROWS } from './pageSize.js';
import { WorkbenchRailList } from './WorkbenchRail.js';
import * as workbenchRailComponents from './WorkbenchRail.js';
import { TableDirectory } from './TableDirectory.js';
import { InsightsPane } from './insights/InsightsPane.js';
import * as insightsComponents from './insights/InsightsPane.js';
import { RelationHeader } from './RelationHeader.js';
import { RowFilters } from './RowFilters.js';
import { NewRow } from './NewRow.js';
import { renderSurface as renderRail } from './DatabaseRailTab.js';
import { ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID, WORKBENCH_PAGE_ARTIFACT_ID, WORKBENCH_PAGE_VIEW_ID } from './views.js';
import { encodeWorkbenchPageSubPath, encodeWorkbenchRootSubPath, encodeWorkbenchSubPath } from './subPath.js';
import { PLUGIN_MANIFEST, plugin } from '../../manifest.js';
import { computerOwnerEngines } from '../../computerFiles.testkit.js';

/**
 * The app's phone sheet at the host boundary: the host draws the content as its bottom sheet and pins the footer the
 * Popover requested under it, as the app's floating sheet does.
 */
function phoneSheet(input: Parameters<PluginUiPresentationHost['renderPopover']>[0], maxHeight: number) {
  return <>
    {input.content({ presentation: 'sheet', maxHeight, requestClose: input.onRequestClose })}
    {input.sheet?.footer == null ? null
      : <div role="group" aria-label={`${input.sheet.title} footer`}>{input.sheet.footer}</div>}
  </>;
}

/** The controls the phone sheet titled `title` pins under its content, in reading order. */
function sheetFooterButtons(title: string) {
  const footer = document.querySelector(`[role="group"][aria-label="${title} footer"]`);
  return Array.from(footer?.querySelectorAll('button, [role="button"]') ?? [],
    button => button.getAttribute('aria-label') ?? button.textContent);
}

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function billingDatabase(): DatabaseDescriptorV1 {
  const descriptor = createDatabaseDescriptorV1Fixture();
  return {
    ...descriptor,
    label: 'billing_dev',
    origin: { label: 'web' },
    target:
      descriptor.target.kind === 'worktree'
        ? {
            ...descriptor.target,
            source: {
              kind: 'service',
              serviceId: 'web',
              variable: 'DATABASE_URL',
            },
          }
        : descriptor.target,
    access: { canRead: true, canWrite: false },
  };
}

it('opens a mount-bound SQLite file when the workspace host admits its Machine', async () => {
  const descriptor = billingDatabase();
  if (descriptor.target.kind !== 'worktree') throw new Error('Expected a worktree database');
  const target = { ...descriptor.target, source: { kind: 'sqlite_file' as const, path: 'fixture.sqlite', readOnly: true as const } };
  const connected = { ...descriptor, engine: 'sqlite' as const, label: 'fixture.sqlite', target,
    access: { canRead: true, canWrite: false, reason: 'database_editing_off' as const } };
  const databaseWorkbench = {
    openableSqliteTarget: target,
    activityResource() { throw new Error('The preview did not open Activity'); },
    lastLook() { throw new Error('The preview did not open a statistics comparison'); },
  };
  const daemon = daemonAnswers([connected]);
  const connection = connectionResourceHandlers(connected);
  let ready = false;
  const watchResource = vi.fn(async () => {
    if (!ready) throw new PluginError({ code: 'plugin_resource_transport_unavailable' });
    return connection.watchResource();
  });
  const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
    pluginId: 'happier.database', localId: 'sqlite-project-file' }, container: 'detailsTab' },
    target: { kind: 'project', projectKey: target.projectKey },
    machineConnectionPending: true, machineExecutionReady: false });
  const page = await createPluginUiTestkit({
    identity: { instanceId: 'sqlite-file-details', mountNonce: 'sqlite-file-details' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' },
    launchInput: { kind: 'workspaceFile', handle: 'workspaceFile_selected' },
    surfaceContext,
    surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
      renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
      databaseWorkbench,
    }}>{renderPage(context)}</PluginUiHostPresentationScope>,
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: { ...connection, watchResource, executeAction: daemon },
  });
  try {
    await settle(20);
    expect(await page.queryByRole('button', { name: 'Try again' })).toBeUndefined();
    ready = true;
    await page.updateSurface({ ...surfaceContext, machineConnectionPending: false, machineExecutionReady: true });
    await page.findByRole('button', { name: 'invoices' });
    expect(watchResource).toHaveBeenCalledTimes(1);
    expect(await page.queryByText('Open a database from Dev servers')).toBeUndefined();
  } finally { await page.dispose(); }
});
const descriptor = billingDatabase();
const scope =
  descriptor.target.kind === 'worktree'
    ? {
        kind: 'worktree' as const,
        accountId: descriptor.target.accountId,
        installationId: descriptor.target.installationId,
        projectKey: descriptor.target.projectKey,
        workspace: descriptor.target.workspace,
      }
    : (() => {
        throw new Error('fixture is a worktree target');
      })();
const invoices = { schema: 'public', name: 'invoices' };
const savedDatabasePath = `target/${encodeBase64(new TextEncoder().encode(createCanonicalJsonSigningInput(projectNativeJsonValueForTransport(descriptor.target))), 'base64url')}`;

function renderWindowWorkbench(context: RenderContext, readBackLocation: () => string | undefined) {
  return <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
    renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
    pageChrome: { showsTitle: false, showsBack: false, renderBack: null },
    databaseWorkbench: {
      readBackLocation,
      activityResource() { throw new Error('The table did not open Activity'); },
      lastLook() { throw new Error('The table did not open a statistics comparison'); },
    },
  }}>{renderPage(context)}</PluginUiHostPresentationScope>;
}

/** The mounted Resource transport supplies the selected connection's admitted snapshot. */
function connectionResourceHandlers(connected = descriptor) {
  const text = JSON.stringify({ descriptor: connected, ownWriteRevision: 0, relationRevisions: [] });
  const digest = `sha256:${computeSha256HexDigest(text)}`;
  return {
    readResource: async () => ({ contentType: 'application/json', digest, bytes: new TextEncoder().encode(text) }),
    watchResource: async () => ({ digest }),
    deviceState: () => ({ status: 'ready' as const, value: null }),
    notify: () => {},
    setUnsavedChanges: async () => {},
  };
}

it.each(['owner', 'guest'] as const)('opens the mounted Environment Console as %s with admitted connection demand', async viewer => {
  const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
    deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
  const connected: DatabaseDescriptorV1 = { ...descriptor, target, access: viewer === 'owner'
    ? { canRead: true, canWrite: true }
    : { canRead: true, canWrite: false, reason: 'database_not_an_editor' } };
  const registration = await createPluginClientTestkit({ manifest: PLUGIN_MANIFEST, activate,
    target: { artifactId: WORKBENCH_PAGE_ARTIFACT_ID, exportName: 'activate', platform: 'web' } });
  const actionId = databaseActionLocalIdV1(UI_DATABASE_OPEN_ACTION_ID_V1);
  const open = registration.registration('actions', actionId);
  if (!open) throw new Error('Workbench open Action was not registered');
  let navigation: { view: unknown; subPath: string | undefined } | undefined;
  const daemon = daemonAnswers([connected]);
  const executeAction: NonNullable<PluginUiTestkitHostHandlers['executeAction']> = async request => {
    if (request.action === databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1)) {
      expect(request.input).toEqual({ operation: 'describe', target });
      return projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor: connected });
    }
    return daemon(request);
  };
  const run = vi.fn(async () => ({ ok: true as const, result: { ok: true, operation: 'statement.run', results: [] } }));
  const control = createPluginUiActionControlTestHost(run);
  const resource = connectionResourceHandlers(connected);
  const watchResource = vi.fn(resource.watchResource);
  const sql = 'select 42';
  const page = await createPluginUiTestkit({
    identity: { instanceId: `environment-console-${viewer}`, mountNonce: `environment-console-${viewer}` },
    authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
    subPath: encodeWorkbenchSubPath({ mode: 'console' }, target),
    surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database',
      localId: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' },
      target: { kind: 'deploymentEnvironment', ...target.environment, controllerMachineId: 'owner-machine' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: { ...resource, executeAction, watchResource, actionControl: control.handler,
      openSurface: ({ view, subPath }) => { navigation = { view, subPath }; },
      deviceState: request => ({ status: 'ready', value: request.operation === 'read' && request.key?.includes('database-console')
        ? { sql, history: [] } : null }),
    },
  });
  try {
    const { hostApi, plugin, signal } = page.context;
    const place = { mode: 'console' } as const;
    const outcome = await open({ descriptor: connected, place }, {
      plugin, signal, invocationSurface: 'agent', ephemeralSharedScope: null,
      contribution: { id: actionId, qualifiedId: `${plugin.id}/${actionId}` },
      ui: { ...hostApi, context: async options => {
        const scope = await hostApi.context(options);
        return { accountScope: scope.accountScope, targetedContributions: scope.targetedContributions ?? null };
      } },
    });
    expect(outcome).toMatchObject({ status: 'opened' });
    expect(navigation).toMatchObject({ view: { localId: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID },
      subPath: expect.stringMatching(/^target\//u) });
    await settle(20);
    expect(await page.queryByRole('radio', { name: 'Read' })).toBeTruthy();
    expect(watchResource).toHaveBeenCalledOnce();
    await act(async () => control.press('Run'));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ input: {
      operation: 'statement.run', target, mode: 'read', statement: { sql, parameters: [] },
      subscriptionId: expect.any(String), demand: { rows: CONSOLE_RESULT_PAGE_ROWS },
    } }));
    const write = await page.getByRole('radio', { name: viewer === 'owner' ? 'Write'
      : 'Write, Only this Environment’s database editors can make changes.' });
    if (viewer === 'owner') {
      await page.press(write);
      await act(async () => control.press('Run'));
      expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ input: {
        operation: 'statement.run', target, mode: 'write', executionMode: 'transaction', statements: [{ sql, parameters: [] }],
      } }));
    } else {
      expect(write.state?.disabled).toBe(true);
    }
  } finally { await page.dispose(); }
});

it('says an empty schema has no tables instead of leaving its name bare', async () => {
  const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
    deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'app' } as const;
  const connected: DatabaseDescriptorV1 = { ...descriptor, target, label: 'app' };
  const daemon = daemonAnswers([connected]);
  const executeAction = vi.fn((request: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
    if (request.action === databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) {
      return Promise.resolve({ ok: true, operation: 'relations.list', relations: [], completeness: { complete: true } });
    }
    return daemon(request);
  });
  const page = await createPluginUiTestkit({
    identity: { instanceId: 'environment-empty-schema', mountNonce: 'environment-empty-schema' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
    subPath: encodeWorkbenchSubPath(undefined, target),
    surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database',
      localId: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' },
      target: { kind: 'deploymentEnvironment', ...target.environment, controllerMachineId: 'owner-machine' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: { ...connectionResourceHandlers(connected), executeAction },
  });
  try {
    await settle(20);
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1),
    }));
    expect(await page.queryByText('No tables in this schema')).toBeTruthy();
  } finally { await page.dispose(); }
});

it.each(['postgresql', 'mysql', 'sqlite', 'clickhouse'] as const)('reads a %s Console result one page at a time and keeps the page when the next one fails', async engine => {
  const target = { kind: 'connection', ownerAccountId: 'owner', connectionId: 'contributed' } as const;
  const selected: DatabaseDescriptorV1 = { ...descriptor, target, engine,
    access: { canRead: true, canWrite: false }, capabilities: [{ operation: 'statement.run', available: true }] };
  const sql = "SELECT number, 'a;b' FROM numbers(51)";
  const firstDemand = { rows: CONSOLE_RESULT_PAGE_ROWS };
  const secondDemand = { ...firstDemand, window: { kind: 'rows' as const, offset: CONSOLE_RESULT_PAGE_ROWS } };
  let refuseNext = true;
  const dispatched = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
    const later = (request.input as { demand?: { window?: unknown } })?.demand?.window !== undefined;
    if (later && refuseNext) {
      refuseNext = false;
      return { ok: true, result: { ok: false, status: 'failed', code: 'database_engine_error',
        cause: { source: 'engine', code: '395', message: 'Page unavailable' } } };
    }
    const result = DatabaseOperationResultV1Schema.parse({ ok: true, operation: 'statement.run', results: [{
      columns: [{ name: 'value', nativeType: 'UInt64', semanticType: 'integer' }],
      rows: [{ cells: [{ type: 'integer', value: later ? '201' : '101' }] }],
      completeness: later ? { complete: true } : { complete: false, reason: 'page', continuation: {
        kind: 'rerun', snapshot: false, input: 'original', demand: secondDemand,
      } },
    }] });
    return { ok: true, result: projectNativeJsonValueForTransport(result) };
  });
  const control = createPluginUiActionControlTestHost(dispatched);
  const page = await createPluginUiTestkit({
    identity: { instanceId: 'contributed-console', mountNonce: 'contributed-console' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
    subPath: encodeWorkbenchSubPath({ mode: 'console' }, target),
    surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database',
      localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: { ...connectionResourceHandlers(selected), executeAction: daemonAnswers([selected]), actionControl: control.handler,
      deviceState: request => ({ status: 'ready', value: request.operation === 'read' && request.key?.includes('database-console')
        ? { sql, history: [] } : null }),
    },
  });
  try {
    await settle(20);
    await act(async () => control.press('Run'));
    const action = databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1);
    const input = { operation: 'statement.run', target, mode: 'read', statement: { sql, parameters: [] }, subscriptionId: expect.any(String) };
    expect(dispatched).toHaveBeenNthCalledWith(1, expect.objectContaining({ action, input: { ...input, demand: firstDemand } }));
    expect(await page.getByText('101')).toBeTruthy();
    await act(async () => control.press('Next page'));
    expect(dispatched).toHaveBeenNthCalledWith(2, expect.objectContaining({ action, input: { ...input, demand: secondDemand } }));
    expect(await page.getByText('Page unavailable')).toBeTruthy();
    expect(await page.getByText('101')).toBeTruthy();
    await act(async () => control.press('Next page'));
    expect(dispatched).toHaveBeenNthCalledWith(3, expect.objectContaining({ action, input: { ...input, demand: secondDemand } }));
    expect(await page.getByText('201')).toBeTruthy();
    expect(await page.queryByText('101')).toBeUndefined();
    // The last page says where it stands, never that these are all the rows or the first ones.
    expect(document.body.textContent).toContain('Showing 1001–1001');
  } finally { await page.dispose(); }
});

it('shows provider estimates and billed cost and reports when waiting stops', async () => {
  const target = { kind: 'connection', ownerAccountId: 'owner', connectionId: 'priced' } as const;
  const selected: DatabaseDescriptorV1 = { ...descriptor, target, engine: 'bigquery',
    access: { canRead: true, canWrite: false }, capabilities: [{ operation: 'statement.run', available: true, pricing: 'provider_bytes' }] };
  const sql = 'SELECT 42 AS value';
  const estimatedBytes = '17179869184';
  const billedBytes = '21474836480';
  const estimatedUsd = 0.09765625;
  const preview = 'provider-issued-preview';
  const cancellation = 'BigQuery accepted the cancellation request. The job may still be running.';
  let runs = 0;
  const pendingExecution = createDeferred<AbortSignal>();
  const finishCancellation = createDeferred<void>();
  const dispatched = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
    const pricing = (request.input as { pricing?: { kind?: string } })?.pricing;
    if (pricing?.kind === 'estimate') return { ok: true, result: {
      ok: true, operation: 'statement.run', results: [], cost: { estimatedBytes, estimatedUsd, preview },
    } };
    if (++runs === 1) return { ok: true, result: { ok: true, operation: 'statement.run', cost: {
      estimatedBytes, billedBytes, billedUsd: 0.1220703125,
    }, results: [{ columns: [{ name: 'value', nativeType: 'INT64', semanticType: 'integer' }],
      rows: [{ cells: [{ type: 'integer', value: '42' }] }], completeness: { complete: true } }] } };
    pendingExecution.resolve(request.signal);
    if (!request.signal.aborted) {
      const stop = () => finishCancellation.resolve();
      request.signal.addEventListener('abort', stop, { once: true });
      try { await finishCancellation.promise; }
      finally { request.signal.removeEventListener('abort', stop); }
    }
    return { ok: true, result: { ok: false, status: 'cancelled', code: 'database_cancelled', reason: cancellation } };
  });
  const control = createPluginUiActionControlTestHost(dispatched);
  const page = await createPluginUiTestkit({
    identity: { instanceId: 'priced-console', mountNonce: 'priced-console' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
    subPath: encodeWorkbenchSubPath({ mode: 'console' }, target),
    surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database',
      localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    handlers: { ...connectionResourceHandlers(selected), executeAction: daemonAnswers([selected]), actionControl: control.handler,
      deviceState: request => ({ status: 'ready', value: request.operation === 'read' && request.key?.includes('database-console')
        ? { sql, history: [] } : null }),
    },
  });
  try {
    await settle(20);
    expect(control.presentation('Estimate bytes')).toBeDefined();
    await act(async () => control.press('Estimate bytes'));
    expect(await page.getByText('Estimated bytes: ' + estimatedBytes)).toBeTruthy();
    expect(await page.getByText('Estimated cost: $0.0977')).toBeTruthy();
    expect(document.querySelector('input[aria-label="Maximum billed bytes"]')).toBeNull();
    await act(async () => control.press('Run'));
    const action = databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1);
    expect(dispatched).toHaveBeenNthCalledWith(2, expect.objectContaining({ action, input: expect.objectContaining({
      operation: 'statement.run', mode: 'read', target,
    }) }));
    expect(await page.getByText('Billed bytes: ' + billedBytes)).toBeTruthy();
    expect(await page.getByText('Billed cost: $0.12')).toBeTruthy();
    let run: Promise<void> | undefined;
    await act(async () => {
      run = control.press('Run');
      await pendingExecution.promise;
    });
    const executionSignal = await pendingExecution.promise;
    expect(executionSignal.aborted).toBe(false);
    await page.press(await page.getByRole('button', { name: 'Stop' }));
    expect(executionSignal.aborted).toBe(true);
    await act(async () => { await run; });
    expect(await page.getByText('Stopped waiting. This query may still finish on ' + selected.origin.label + '.')).toBeTruthy();
    expect(await page.queryByText(cancellation)).toBeUndefined();
  } finally {
    finishCancellation.resolve();
    await page.dispose();
  }
});

function createMountedTestScope(): PluginEphemeralSharedScope {
  const entries = new Map<string, { value: unknown; refs: number; dispose(): void }>();
  return {
    acquire<T>(key: string, create: () => { value: T; dispose(): void }) {
      let entry = entries.get(key);
      if (!entry) { entry = { ...create(), refs: 0 }; entries.set(key, entry); }
      entry.refs++;
      return { value: entry.value as T, release() {
        if (--entry.refs === 0) { entry.dispose(); entries.delete(key); }
      } };
    },
  };
}

it.each(['app page', 'Session details'] as const)('addresses one mounted Workbench on the %s and scopes device history clearing', async (placement) => {
  const inDetails = placement === 'Session details';
  const sharedScope = createMountedTestScope();
  const registration = await createPluginClientTestkit({ manifest: PLUGIN_MANIFEST, activate,
    target: { artifactId: WORKBENCH_PAGE_ARTIFACT_ID, exportName: 'activate', platform: 'web' } });
  const navigate = registration.registration('actions', databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1));
  const read = registration.registration('actions', databaseActionLocalIdV1(UI_DATABASE_DRAFT_READ_ACTION_ID_V1));
  const clearHistory = registration.registration('actions', databaseActionLocalIdV1(UI_DATABASE_HISTORY_CLEAR_ACTION_ID_V1));
  expect(navigate).toBeTypeOf('function');
  expect(read).toBeTypeOf('function');
  if (!navigate || !read) throw new Error('Mounted Workbench Actions were not registered');
  const replacePageLocation = vi.fn<NonNullable<PluginUiTestkitHostHandlers['replacePageLocation']>>(async ({ subPath }) => subPath);
  const device = createPluginDeviceStorageFixture();
  const initialConsole = { sql: 'select 42', history: [{ sql: 'select 1' }] };
  const deviceState = vi.fn<NonNullable<PluginUiTestkitHostHandlers['deviceState']>>(request => {
    const result = device.request(request);
    if (request.operation === 'read' && result.status === 'ready' && result.value === null) {
      device.request({ ...request, operation: 'write', value: initialConsole });
      return { status: 'ready', value: initialConsole };
    }
    return result;
  });
  const mountId = 'addressed-workbench';
  const publish = vi.fn<NonNullable<PluginUiTestkitHostHandlers['publishCurrentUiContext']>>();
  const daemon = daemonAnswers([descriptor]);
  const requestRead = vi.fn<(request: PluginUiTestkitExecuteActionInput) => Promise<JsonValue>>()
    .mockRejectedValueOnce(new PluginError({ code: 'database_agent_access_none' }))
    .mockResolvedValue({ setBy: 'machine', agentAccess: 'read', access: { canRead: true, canWrite: false } });
  const page = await createPluginUiTestkit({
    identity: { instanceId: mountId, mountNonce: 'addressed-occurrence' },
    authorPlugin: { id: 'happier.database', version: '0.0.0' },
    ...(inDetails ? { surface: renderRail, launchInput: projectNativeJsonValueForTransport({ scope, descriptor, place: 'overview' }) }
      : { surface: renderPage, subPath: savedDatabasePath }),
    surfaceContext: createSurfaceContextFixture({ mountId, mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: inDetails ? 'database-session-details' : WORKBENCH_PAGE_VIEW_ID },
      container: inDetails ? 'detailsTab' : 'appPage' },
      target: inDetails ? { kind: 'session', sessionId: 'addressed-session' } : { kind: 'app' } }),
    adapter: createPluginUiRnwSemanticSurfaceAdapter({ ephemeralSharedScope: sharedScope }),
    handlers: { ...connectionResourceHandlers(), deviceState, replacePageLocation, publishCurrentUiContext: publish, executeAction: request =>
      request.action === databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1) ? requestRead(request) : daemon(request) },
  });
  const context: Parameters<PluginClientActionHandler>[1] = {
    plugin: page.context.plugin, contribution: { id: 'fixture', qualifiedId: 'happier.database/fixture' },
    invocationSurface: 'agent', signal: new AbortController().signal, ephemeralSharedScope: sharedScope,
    ui: { ...page.context.hostApi, context: async options => {
      const scope = await page.context.hostApi.context(options);
      return { accountScope: scope.accountScope, targetedContributions: scope.targetedContributions ?? null };
    } },
  };
  try {
    if (inDetails) {
      await settle(20);
      expect(await page.getByText('invoices')).toBeTruthy();
    } else await page.findByRole('button', { name: 'invoices' });
    const address = { mountId };
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ enrichment: { detail: { address } } }));
    await expect(navigate({ address: { mountId: 'different-mount' }, mode: 'insights' }, context)).resolves.toEqual({ status: 'unavailable' });
    expect(replacePageLocation).not.toHaveBeenCalled();
    await expect(read({ address, section: 'draft' }, context)).rejects.toMatchObject({ code: 'database_agent_access_none' });
    expect(deviceState).not.toHaveBeenCalled();
    await expect(read({ address, section: 'draft' }, context)).resolves.toEqual({ status: 'ready', sql: 'select 42' });
    await expect(read({ address, section: 'history' }, context)).resolves.toEqual({ status: 'ready', history: [{ sql: 'select 1' }] });
    expect(requestRead).toHaveBeenLastCalledWith(expect.objectContaining({
      action: databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1), input: { target: descriptor.target },
    }));
    expect(clearHistory).toBeTypeOf('function');
    if (!clearHistory) throw new Error('Mounted Workbench history Action was not registered');
    await expect(clearHistory({ address: { mountId: 'different-mount' } }, context))
      .resolves.toEqual({ status: 'unavailable' });
    requestRead.mockRejectedValueOnce(new PluginError({ code: 'database_agent_access_none' }));
    await expect(clearHistory({ address }, context)).rejects.toMatchObject({ code: 'database_agent_access_none' });
    expect(deviceState.mock.calls.filter(([request]) => request.operation !== 'read')).toHaveLength(0);
    await act(async () => {
      await expect(clearHistory({ address }, context)).resolves.toEqual({ status: 'cleared' });
    });
    expect([...device.values.values()]).toEqual([JSON.stringify({ sql: 'select 42', history: [] })]);
    await expect(read({ address, section: 'history' }, context)).resolves.toEqual({ status: 'ready', history: [] });
    await act(async () => {
      await expect(navigate({ address, mode: 'data', relation: invoices,
        filters: { kind: 'null', column: 'number', isNull: false } }, context))
        .resolves.toEqual({ status: 'accepted', mode: 'data', relation: invoices,
          filters: { kind: 'null', column: 'number', isNull: false } });
    });
    if (inDetails) expect(replacePageLocation).not.toHaveBeenCalled();
    else expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({ subPath: expect.stringContaining('data/public/invoices') }));
  } finally {
    await page.dispose();
    await registration.dispose();
  }
  await expect(read({ address: { mountId }, section: 'draft' }, context)).resolves.toEqual({ status: 'unavailable' });
  await expect(clearHistory?.({ address: { mountId } }, context)).resolves.toEqual({ status: 'unavailable' });
});

/** The daemon's Action results for a small Postgres database; the host Action boundary is the only fake. */
function daemonAnswers(targets: readonly DatabaseDescriptorV1[], editableTextReference = false, uniqueNumber = false) {
  return vi.fn(
    async ({ action, input }: PluginUiTestkitExecuteActionInput): Promise<JsonValue> =>
      projectNativeJsonValueForTransport(
        (() => {
          switch (action) {
            case databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1):
              return { targets, completeness: { complete: true } };
            case databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1):
              return {
                ok: true,
                operation: 'schemas.list',
                schemas: [{ name: 'public' }],
                completeness: { complete: true },
              };
            case databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1): {
              const { exactName } = input as { exactName?: string };
              const relations = [
                  { relation: invoices, kind: 'table', estimatedRows: '48210',
                    size: { bytes: '31000000', tableBytes: '18000000', indexBytes: '13000000', measurement: 'table_bytes_estimate' } },
                  {
                    relation: { schema: 'public', name: 'customers' },
                    kind: 'table',
                    estimatedRows: '12040',
                    size: { bytes: '4200000', tableBytes: '2600000', indexBytes: '1600000', measurement: 'table_bytes_estimate' },
                  },
              ];
              return { ok: true, operation: 'relations.list', completeness: { complete: true },
                relations: exactName === undefined ? relations : relations.filter(item => item.relation.name === exactName) };
            }
            case databaseActionLocalIdV1(DATABASE_STRUCTURE_READ_ACTION_ID_V1):
              return {
                ok: true,
                operation: 'relation.structure',
                structure: {
                  relation: invoices, kind: 'table',
                  columns: [
                    {
                      name: 'id',
                      nativeType: 'int8',
                      semanticType: 'integer',
                      nullable: false,
                      generated: false,
                    },
                    {
                      name: 'number',
                      nativeType: 'text',
                      semanticType: 'text',
                      nullable: false,
                      generated: false,
                    },
                    {
                      name: 'status',
                      nativeType: 'invoice_status',
                      semanticType: 'text',
                      nullable: false,
                      generated: false,
                    },
                  ],
                  primaryKey: ['id'],
                  foreignKeys: editableTextReference ? [{ name: 'invoice_customer', columns: ['number'],
                    target: { schema: 'public', name: 'customers' }, targetColumns: ['code'] }] : [],
                  incomingForeignKeys: [{ name: 'invoice_lines_invoice', source: { schema: 'public', name: 'invoice_lines' },
                    sourceColumns: ['invoice_id'], targetColumns: ['id'] }],
                  indexes: uniqueNumber ? [{ name: 'invoices_number_key', unique: true, primary: false, columns: [{ kind: 'column', column: 'number' }] }] : [],
                  capabilities: editableTextReference ? [{ operation: 'edits.apply', available: true }] : [],
                },
              };
            case databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1):
              return {
                ok: true,
                operation: 'rows.read',
                result: {
                  columns: [
                    {
                      name: 'id',
                      nativeType: 'int8',
                      semanticType: 'integer',
                      nullable: false,
                    },
                    {
                      name: 'number',
                      nativeType: 'text',
                      semanticType: 'text',
                      nullable: false,
                    },
                    {
                      name: 'status',
                      nativeType: 'invoice_status',
                      semanticType: 'text',
                      nullable: false,
                    },
                  ],
                  rows: [
                    {
                      ...(editableTextReference ? { identity: { key: [{ column: 'id', value: { type: 'integer', value: '48212' } }] } } : {}),
                      cells: [
                        { type: 'integer', value: '48212' },
                        { type: 'text', value: 'INV-2026-04812' },
                        { type: 'text', value: 'open' },
                      ],
                    },
                  ],
                  estimate: '48210',
                  completeness: { complete: true },
                },
              };
            default:
              throw new Error(`unexpected Action ${String(action)}`);
          }
        })(),
      ),
  );
}


/** The Browse row actions in the header's "…" (lab dbBrowse/grid): their names, or one pressed. */
async function rowActions(fixture: PluginUiTestkit): Promise<readonly (string | undefined)[]> {
  const more = await fixture.queryByRole('button', { name: 'More' });
  if (!more) return [];
  await fixture.press(more);
  const names = (await fixture.queryAllByRole('menuitem')).map(item => item.name);
  // Open, the trigger is another semantic target (expanded), so it is found again to close the menu.
  await fixture.press(await fixture.getByRole('button', { name: 'More' }));
  return names;
}
async function pressRowAction(fixture: PluginUiTestkit, name: 'New row' | 'Export…') {
  await fixture.press(await fixture.findByRole('button', { name: 'More' }));
  await fixture.press(await fixture.findByRole('menuitem', { name }));
}

/** Reads settle through real promises; let them land before asking what is on screen. */
async function settle(rounds = 10) {
    for (let index = 0; index < rounds; index += 1) await act(async () => { await Promise.resolve(); });
}

describe('Database workbench surfaces', () => {
  it('connects a database from the Databases page without a checkout and opens it', async () => {
    const connection = {
      ...descriptor, label: 'invoices',
      target: { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'connected' },
    };
    const connects: unknown[] = [];
    const control = createPluginUiActionControlTestHost(async request => {
      connects.push(request);
      return { ok: true, result: projectNativeJsonValueForTransport(connection) };
    });
    const openSurface = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSurface']>>(async () => undefined);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'catalogue-connect', mountNonce: 'catalogue-connect' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        renderSavedSecretChoiceList: input => <Button title="Shop login" onPress={() => input.onSelect?.({ ref: 'secret-shop', resourceRevision: 1 })} />,
      }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      surfaceContext: { ...createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }), accountScope: { serverId: 'server', accountId: scope.accountId } },
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        executeAction: async request => request.action === databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1)
          ? projectNativeJsonValueForTransport({ targets: [], completeness: { complete: true } })
          : { teams: [], queries: [] },
        actionControl: control.handler, openSurface,
      },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('No saved connections')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Connect a database' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Shop login' }));
      await act(async () => control.press('Connect'));
      await settle();
      expect(connects).toEqual([expect.objectContaining({
        input: { scope: { kind: 'machine', serverId: 'server', accountId: scope.accountId }, savedSecretRef: 'secret-shop' } })]);
      expect(openSurface).toHaveBeenCalledOnce();
      expect(await fixture.queryByRole('button', { name: 'Cancel' })).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it.each([false, true])('uses target write access for editable relations (canWrite: %s)', async canWrite => {
    const target = canWrite ? descriptor.target
      : { ...scope, source: { kind: 'sqlite_file' as const, path: 'data/preview.sqlite', readOnly: true as const } };
    const selected: DatabaseDescriptorV1 = { ...descriptor, target, engine: canWrite ? descriptor.engine : 'sqlite',
      access: { canRead: true, canWrite } };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `row-access-${canWrite}`, mountNonce: `row-access-${canWrite}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: selected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true }, overlays: true }),
      handlers: { ...connectionResourceHandlers(selected), executeAction: daemonAnswers([selected], true) },
    });
    try {
      await fixture.findByRole('button', { name: '48212' });
      expect((await rowActions(fixture)).includes('New row')).toBe(canWrite);
      await fixture.press(await fixture.findByRole('button', { name: '48212' }));
      await settle(20);
      expect(Boolean(await fixture.queryByRole('button', { name: 'Delete row' }))).toBe(canWrite);
      expect(Boolean(await fixture.queryByRole('textbox', { name: 'number' }))).toBe(canWrite);
    } finally { await fixture.dispose(); }
  });

  it('opens the referenced relation in Data without subscribing Structure to paging', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const mountId = 'structure-reference';
    const sharedScope = createMountedTestScope();
    const registration = await createPluginClientTestkit({ manifest: PLUGIN_MANIFEST, activate,
      target: { artifactId: WORKBENCH_PAGE_ARTIFACT_ID, exportName: 'activate', platform: 'web' } });
    const navigate = registration.registration('actions', databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1));
    if (!navigate) throw new Error('Mounted Workbench navigation Action was not registered');
    const navigateRef = { address: { mountId }, mode: 'data', relation: { schema: 'public', name: 'customers' } } as const;
    const accepted = { status: 'accepted', mode: navigateRef.mode, relation: navigateRef.relation };
    let mountedContext: RenderContext;
    const actionContext = (invocationSurface: 'ui' | 'agent', signal: AbortSignal): Parameters<PluginClientActionHandler>[1] => {
      const { hostApi, plugin } = mountedContext;
      return {
        plugin, signal, invocationSurface, ephemeralSharedScope: sharedScope,
        contribution: { id: databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1), qualifiedId: UI_DATABASE_NAVIGATE_ACTION_ID_V1 },
        ui: { ...hostApi, context: async options => {
          const current = await hostApi.context(options);
          return { accountScope: current.accountScope, targetedContributions: current.targetedContributions ?? null };
        } },
      };
    };
    const daemon = daemonAnswers([descriptor], true);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action !== databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1)) return daemon(request);
      const result = await navigate(request.input ?? null, actionContext('ui', mountedContext.signal));
      expect(result).toEqual(accepted);
      return result ?? null;
    });
    const commits = vi.fn();
    const mounted: { instance: ReturnType<typeof useWorkbenchMount> } = { instance: null };
    function MountedStructure(context: RenderContext) {
      mountedContext = context;
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, relation: invoices, mode: 'structure', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      useMountedWorkbenchAddress(context, instance, targetKey);
      useEffect(() => { mounted.instance = instance; }, [instance]);
      return instance && <WorkbenchProvider instance={instance}>
        <Profiler id="Structure" onRender={commits}>
          <RelationStructure relation={invoices} />
        </Profiler>
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'structure-reference', mountNonce: 'structure-reference' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedStructure),
      surfaceContext: createSurfaceContextFixture({ mountId }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ ephemeralSharedScope: sharedScope }),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      const reference = await vi.waitFor(async () => {
        const buttons = await fixture.getAllByRole('button');
        // A reference is a navigation row: a button named by where it goes (lab dbBrowse/structure).
        const reference = buttons.find(button => button.name === 'Open customers rows');
        if (!reference) throw new Error('Expected a pressable reference that opens customers rows');
        return reference;
      });
      const { instance } = mounted;
      if (!instance) throw new Error('Expected a mounted Workbench instance');

      commits.mockClear();
      const page = { rows: 50, offset: 50 };
      await act(async () => { await instance.navigate({ page }); });
      expect(instance.local.get('location').page).toEqual(page);
      expect(commits).toHaveBeenCalledTimes(0);

      await fixture.press(reference);
      expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
        action: databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1), input: navigateRef,
      }));
      expect(instance.local.get('location')).toMatchObject({
        relation: { schema: 'public', name: 'customers' }, mode: 'data',
      });
      await act(async () => {
        await instance.navigate({ relation: invoices, mode: 'structure' });
        await expect(navigate(navigateRef, actionContext('agent', mountedContext.signal))).resolves.toEqual(accepted);
      });
      expect(instance.local.get('location')).toMatchObject({ relation: navigateRef.relation, mode: navigateRef.mode });
    } finally { await fixture.dispose(); await registration.dispose(); }
  });

  it('saves the chosen Environment rows on the client and retries a refused Save', async () => {
    const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
    const connected = { ...descriptor, target };
    const daemon = daemonAnswers([connected]);
    const description = 'Élodie, "東京"\nsecond line';
    const executeAction: NonNullable<PluginUiTestkitHostHandlers['executeAction']> = async request => {
      const response = await daemon(request);
      if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return response;
      const result = DatabaseOperationResultV1Schema.parse(response);
      if (!result.ok || result.operation !== 'rows.read') throw new Error('Expected loaded rows');
      return projectNativeJsonValueForTransport({ ...result, result: { ...result.result, rows: [{
        ...result.result.rows[0], cells: [...result.result.rows[0]!.cells.slice(0, 2), { type: 'text', value: description }],
      }, {
        cells: [{ type: 'integer', value: '48213' }, { type: 'text', value: 'INV-2026-04813' }, { type: 'text', value: 'paid' }],
      }] } });
    };
    let refuseSave: () => void = () => { throw new Error('No file reached the client Save Action'); };
    const files: Array<{ name: string; text: string }> = [];
    const control = createPluginUiActionControlTestHost(async ({ input }) => {
      if (!input || typeof input !== 'object' || Array.isArray(input) || !('fileName' in input)
        || !('source' in input) || typeof input.fileName !== 'string') throw new Error('Expected a file save input');
      const { source } = input;
      if (!source || typeof source !== 'object' || Array.isArray(source)
        || !('kind' in source) || source.kind !== 'text' || !('text' in source) || typeof source.text !== 'string') {
        throw new Error('Expected the rows already loaded by Workbench');
      }
      files.push({ name: input.fileName, text: source.text });
      if (files.length === 1) return new Promise(resolve => {
        refuseSave = () => resolve({ ok: false, errorCode: 'file_save_unavailable', error: 'The save destination is unavailable.' });
      });
      return { ok: true, result: { status: files.length === 3 ? 'canceled' : 'saved' } };
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'selected-export', mountNonce: 'selected-export' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: input => input.open ? phoneSheet(input, 240) : null,
          renderActionControl: ({ control: bound, presentation }) =>
            <Button title={presentation.title} disabled={!bound || presentation.disabled}
              onPress={() => { void control.press(presentation.title); }} />,
        }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchSubPath({ mode: 'data', relation: invoices }, target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' },
        target: { kind: 'deploymentEnvironment', ...target.environment, controllerMachineId: 'owner-machine' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction, actionControl: control.handler,
        downloadFile: () => ({ success: false, status: 'failed', errorCode: 'unavailable',
          error: 'This Environment has no ordinary Machine download.' }) },
    });
    try {
      await settle(20);
      await fixture.findByRole('button', { name: '48212' });
      const row = Array.from(document.querySelectorAll<HTMLElement>('[role="option"], [role="row"]'))
        .find((node) => node.textContent?.includes('INV-2026-04812'));
      expect(row).toBeTruthy();
      const rowAction = document.querySelector('[role="button"][aria-label="48212"]');
      await act(async () => { rowAction?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); });
      expect(row?.getAttribute('aria-selected')).toBe('true');
      const toolbar = document.querySelector('[role="toolbar"][aria-label="Selection actions"]');
      if (!toolbar) throw new Error('Expected the selection actions toolbar');
      expect(await fixture.queryByRole('button', { name: 'Export 1 selected…' })).toBeUndefined();
      expect(await fixture.queryByRole('button', { name: 'Done' })).toBeUndefined();
      expect(toolbar?.querySelector('[aria-label="Clear selection"]')).toBeTruthy();
      const exportSelected = toolbar?.querySelector<HTMLElement>('[aria-label="Export selected…"]');
      expect(exportSelected).toBeTruthy();
      await act(async () => { exportSelected?.click(); });
      // One row reads in the singular, in every locale (Visual Check p311).
      expect(await fixture.getByText('1 selected row · every column')).toBeTruthy();
      expect(sheetFooterButtons('Export rows')).toEqual(['Copy', 'Save file…']);
      await fixture.press(await fixture.findByRole('button', { name: 'Save file…' }));
      await settle(20);
      const selectionActionBusy = toolbar.querySelector('[aria-label="Export selected…"]')?.getAttribute('aria-busy');
      await act(async () => refuseSave());
      await settle(20);
      expect(selectionActionBusy).toBe('true');
      expect(toolbar.querySelector('[aria-label="Export selected…"]')?.getAttribute('aria-busy')).not.toBe('true');
      expect(await fixture.getByText('The save destination is unavailable.')).toBeTruthy();
      await fixture.press(await fixture.findByRole('button', { name: 'Save file…' }));
      await settle(20);
      expect(await fixture.queryByText('The save destination is unavailable.')).toBeUndefined();
      expect(files.slice(0, 2)).toEqual(Array.from({ length: 2 }, () => ({ name: 'database-rows.csv',
        text: 'id,number,status\r\n48212,INV-2026-04812,"Élodie, ""東京""\nsecond line"' })));
      await fixture.press(await fixture.findByRole('radio', { name: 'JSON' }));
      await fixture.press(await fixture.findByRole('radio', { name: 'Loaded' }));
      await fixture.press(await fixture.findByRole('button', { name: 'Save file…' }));
      await settle(20);
      expect(await fixture.queryByText('The save destination is unavailable.')).toBeUndefined();
      expect(toolbar.querySelector('[aria-label="Export selected…"]')?.getAttribute('aria-busy')).not.toBe('true');
      const json = files.at(-1);
      expect(json?.name).toBe('database-rows.json');
      expect(JSON.parse(json?.text ?? '')).toMatchObject({ rows: [
        { cells: [{ value: '48212' }, { value: 'INV-2026-04812' }, { value: description }] },
        { cells: [{ value: '48213' }, { value: 'INV-2026-04813' }, { value: 'paid' }] },
      ] });
    } finally { await fixture.dispose(); }
  });

  it.each([
    ['guides a refused managed read through the selected Environment’s provider read recovery', false],
    ['guides a mounted managed read through provider recovery when reconnect is refused', true],
  ] as const)('%s', async (_description, reconnect) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'preview', projectSourceId: 'source' },
      targetLinkId: 'preview-link', contribution: { pluginId: 'happier.deploy.supabase', contributionId: 'postgresql' },
      platformProjectId: 'production-ref', branchId: 'branch:preview-ref', database: 'postgres' } as const;
    const connected = { ...descriptor, target };
    const resources = connectionResourceHandlers(connected);
    let configured = reconnect;
    let refuseReconnect: (() => void) | undefined;
    const watchResource = vi.fn(async () => {
      if (!configured) throw new PluginError({ code: 'read_role_invalid', details: { reason: 'provider_read_available' } });
      return await resources.watchResource();
    });
    const watchMount: PluginUiHostApi['watchResource'] = async (resource, publish, options) => {
      const handle = await mountedHost.watchResource(resource, publish, options);
      if (resource === DATABASE_CONNECTION_RESOURCE_ID_V1) {
        refuseReconnect = () => {
          configured = false;
          publish({ version: 1, subscriptionId: handle.subscriptionId, kind: 'error', code: 'unavailable',
            diagnostics: ['read_role_invalid', 'provider_read_available'] });
        };
      }
      return handle;
    };
    let mountedHost: PluginUiHostApi;
    const databaseWorkbench = {
      activityResource: () => { throw new Error('Unexpected Activity demand'); },
      lastLook: () => { throw new Error('Unexpected Last Look demand'); },
      renderProviderReadSetup: (input: { target: unknown; onConfigured(): void }) => {
        expect(input.target).toEqual(target);
        return <Button title="Use provider read-only access" onPress={() => {
          configured = true;
          input.onConfigured();
        }} />;
      },
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'managed-provider-read', mountNonce: 'managed-provider-read' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => {
        mountedHost = context.hostApi;
        return <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)}
          presentationHost={{ renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null, databaseWorkbench }}>
          {renderPage(reconnect ? { ...context, hostApi: { ...context.hostApi, watchResource: watchMount } } : context)}
        </PluginUiHostPresentationScope>;
      },
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...resources, watchResource, executeAction: daemonAnswers([connected]) },
    });
    try {
      if (reconnect) {
        await fixture.findByRole('button', { name: 'invoices' });
        expect(refuseReconnect).toBeTypeOf('function');
        await act(async () => { refuseReconnect!(); });
      }
      await vi.waitFor(async () => expect(await fixture.queryByText('The saved login could not be verified as read-only.')).toBeTruthy());
      expect(await fixture.queryByRole('button', { name: 'invoices' })).toBeUndefined();
      await fixture.press(await fixture.getByRole('button', { name: 'Use provider read-only access' }));
      await fixture.findByRole('button', { name: 'invoices' });
    } finally { await fixture.dispose(); }
  });

  it('retries a refused own-server read after the host finishes setting up the read login', async () => {
    const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
    const connected = { ...descriptor, target };
    const resources = connectionResourceHandlers(connected);
    let configured = false;
    let finishSetup: (() => void) | undefined;
    const watchResource = vi.fn(async () => {
      if (!configured) throw new PluginError({ code: 'read_role_setup_required' });
      return await resources.watchResource();
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'own-server-read-setup', mountNonce: 'own-server-read-setup' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
          databaseWorkbench: {
          activityResource: () => { throw new Error('Unexpected Activity demand'); },
          lastLook: () => { throw new Error('Unexpected Activity counters'); },
          renderWriteSetup: input => {
            expect(input).toMatchObject({ target, code: 'read_role_setup_required' });
            return <Button title="Set up read-only login" onPress={() => {
              finishSetup = () => { configured = true; input.onConfigured(); };
            }} />;
          },
        } }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...resources, watchResource, executeAction: daemonAnswers([connected]) },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Set up read-only login' }));
      expect(watchResource).toHaveBeenCalledTimes(1);
      expect(finishSetup).toBeDefined();
      await act(async () => { finishSetup?.(); });
      await fixture.findByRole('button', { name: 'invoices' });
      expect(await fixture.queryByText('Set up read-only login')).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it.each([
    ['open', 'stopped'], ['console', 'stopped'], ['data', 'stopped'], ['refresh', 'stopped'],
    ['refresh', 'removed'], ['refresh', 'revoked'],
  ] as const)('offers the recovery control on %s for a %s database (D2)', async (stage, failure) => {
    const target = failure === 'stopped'
      ? { ...scope, source: { kind: 'service', serviceId: 'project-service:billing', variable: 'DATABASE_URL' } } as const
      : { kind: 'connection', ownerAccountId: scope.accountId, connectionId: 'billing-secret' } as const;
    const connected = { ...descriptor, target };
    const resources = connectionResourceHandlers(connected);
    let running = stage !== 'open';
    let readsAvailable = stage === 'refresh';
    let serviceChanged: (() => void) | undefined;
    let observedService = false;
    const refusal = failure === 'stopped'
      ? new PluginError({ code: 'database_service_stopped', message: 'The dev server that provides this database is stopped.' })
      : new PluginError({ code: failure === 'removed' ? 'database_target_unavailable' : 'saved_secret_unavailable' });
    const watchResource = vi.fn(async () => {
      if (!running) throw refusal;
      return await resources.watchResource();
    });
    const daemon = daemonAnswers([connected]);
    const consoleRun = vi.fn(async () => readsAvailable
      ? { ok: true as const, result: { ok: true, operation: 'statement.run', results: [] } }
      : { ok: false as const, errorCode: refusal.code, error: refusal.message });
    const control = createPluginUiActionControlTestHost(consoleRun);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'stopped-service', mountNonce: 'stopped-service' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
          databaseWorkbench: {
            activityResource: () => { throw new Error('Unexpected Activity demand'); },
            lastLook: () => { throw new Error('Unexpected Activity counters'); },
            useWorktreeTargetChanges: (selected, onChanged) => { if (selected) { observedService = true; serviceChanged = onChanged; } },
            renderWorktreeServiceStart: input => {
              expect(input).toEqual(target);
              return <Button title="Start" onPress={() => { running = true; readsAvailable = true; }} />;
            },
          } }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      // A worktree target's address carries no display facts (`encodeWorkbenchPageSubPath`).
      subPath: stage === 'open' ? encodeWorkbenchRootSubPath(target) : encodeWorkbenchSubPath(
        stage === 'console' ? { mode: 'console' } : { mode: 'data', relation: invoices }, target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...resources, watchResource, actionControl: control.handler,
        deviceState: request => ({ status: 'ready', value: request.operation === 'read' && request.key?.includes('database-console')
          ? { sql: 'SELECT id FROM invoices', history: [] } : null }),
        async executeAction(call) {
          if (!readsAvailable && call.action === databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) throw refusal;
          return daemon(call);
        },
      },
    });
    try {
      if (stage === 'refresh') {
        await settle(20);
        expect(await fixture.getByText('48212')).toBeTruthy();
        // A healthy service-backed table observes nothing; the membership watch starts with the stopped refusal.
        expect(observedService).toBe(false);
        readsAvailable = false;
        await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      }
      if (stage === 'console') {
        await settle(20);
        await act(async () => control.press('Run'));
        expect(consoleRun).toHaveBeenCalledTimes(1);
      }
      const recovery = failure === 'stopped' ? 'Start' : 'Try again';
      const title = failure === 'stopped' ? 'The dev server is stopped'
        : failure === 'removed' ? 'The database isn’t answering' : 'The Saved Secret for this database is unavailable';
      const button = await fixture.findByRole('button', { name: recovery });
      expect(observedService).toBe(failure === 'stopped');
      expect(await fixture.getByText(title)).toBeTruthy();
      expect(document.body.textContent).not.toContain(refusal.code);
      expect(document.body.textContent).not.toContain('Something went wrong');
      if (failure !== 'stopped') readsAvailable = true;
      await fixture.press(button);
      // The service's membership change reopens the page; nothing is retried before it runs.
      await act(async () => { serviceChanged?.(); });
      if (stage === 'open') await fixture.findByRole('button', { name: 'invoices' });
      else if (stage === 'console') {
        expect(await fixture.queryByRole('button', { name: recovery })).toBeUndefined();
        expect(consoleRun).toHaveBeenCalledTimes(1);
        await act(async () => control.press('Run'));
        expect(await fixture.getByText('Done')).toBeTruthy();
      } else {
        await settle(20);
        expect(await fixture.getByText('48212')).toBeTruthy();
        expect(await fixture.queryByRole('button', { name: recovery })).toBeUndefined();
      }
    } finally { await fixture.dispose(); }
  });

  it.each(['target_unavailable', 'database_engine_error'] as const)('keeps the mounted rows and rail when Refresh returns %s', async code => {
    const answers = daemonAnswers([descriptor]);
    const refusal = new PluginError({ code });
    let readable = true;
    const executeAction = vi.fn(async (call: PluginUiTestkitExecuteActionInput) => {
      if (!readable && call.action === databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) throw refusal;
      return answers(call);
    });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: code, mountNonce: code },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      subPath: encodeWorkbenchSubPath({ mode: 'data', relation: invoices }, descriptor.target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      expect(await fixture.getByText('48212')).toBeTruthy();
      readable = false;
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'invoices' })).toBeTruthy();
      await fixture.press(await fixture.findByRole('button', { name: 'Details' }));
      expect(await fixture.getByText(code)).toBeTruthy();

      readable = true;
      executeAction.mockClear();
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Try again' })).toBeUndefined();
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(executeAction.mock.calls.map(([call]) => call.action)).toEqual([
        databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1),
      ]);
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it('keeps the mounted database through temporary Machine readmission', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' },
      target: { kind: 'app' }, machineExecutionReady: true });
    const connection = connectionResourceHandlers();
    let reachable = true;
    const watchResource = vi.fn(async () => {
      if (!reachable) throw new PluginError({ code: 'target_unavailable' });
      return connection.watchResource();
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'mounted-readmission', mountNonce: 'same-workbench' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      subPath: encodeWorkbenchSubPath({ mode: 'data', relation: invoices }, descriptor.target),
      surfaceContext,
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connection, watchResource, executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      expect(await fixture.getByText('48212')).toBeTruthy();
      reachable = false;
      await fixture.updateSurface({ ...surfaceContext, machineExecutionReady: false, machineConnectionPending: true });
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'invoices' })).toBeTruthy();
      await fixture.updateSurface({ ...surfaceContext, machineExecutionReady: false, machineConnectionPending: false });
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'invoices' })).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      await fixture.press(await fixture.findByRole('button', { name: 'Details' }));
      expect(await fixture.getByText('target_unavailable')).toBeTruthy();
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'invoices' })).toBeTruthy();
      expect(watchResource).toHaveBeenCalledTimes(2);

      reachable = true;
      await fixture.updateSurface(surfaceContext);
      expect(watchResource).toHaveBeenCalledTimes(2);
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Try again' })).toBeUndefined();
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'invoices' })).toBeTruthy();
      expect(watchResource).toHaveBeenCalledTimes(3);
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it.each(['unavailable', 'stopped'] as const)('keeps the rail mounted and navigable beside a %s database’s state (lab dbFind/offline, D2)', async state => {
    const stopped = state === 'stopped';
    const target = stopped
      ? { ...scope, source: { kind: 'service', serviceId: 'project-service:billing', variable: 'DATABASE_URL' } } as const
      : descriptor.target;
    const display = { engine: 'postgres', label: 'billing_dev', origin: 'web' };
    const watchResource = vi.fn(async (): Promise<{ digest: string }> => {
      throw stopped
        ? new PluginError({ code: 'database_service_stopped', message: 'The dev server that provides this database is stopped.' })
        : new PluginError({ code: 'database_target_unavailable', message: 'Database is offline.' });
    });
    const replacePageLocation = vi.fn<NonNullable<PluginUiTestkitHostHandlers['replacePageLocation']>>(async ({ subPath }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `rail-beside-${state}`, mountNonce: `rail-beside-${state}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
          databaseWorkbench: {
            activityResource: () => { throw new Error('Unexpected Activity demand'); },
            lastLook: () => { throw new Error('Unexpected Activity counters'); },
            useWorktreeTargetChanges: () => {},
            renderWorktreeServiceStart: () => <Button title="Start" onPress={() => {}} />,
          } }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target, display),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), watchResource, replacePageLocation },
    });
    const recovery = stopped ? 'Start' : 'Try again';
    const railRows = () => [...document.querySelectorAll<HTMLElement>('[role="button"]')]
      .filter(row => ['Overview', 'Console', 'Insights'].includes(row.textContent ?? ''));
    try {
      await fixture.findByRole('button', { name: recovery });
      // The rail names the database it is beside and keeps its places, with one Tab stop for its rows.
      expect(document.body.textContent).toContain('billing_devpostgres · web');
      expect(railRows().map(row => row.textContent)).toEqual(['Overview', 'Console', 'Insights']);
      expect(railRows().filter(row => row.tabIndex === 0)).toHaveLength(1);
      const reads = watchResource.mock.calls.length;
      // The place rows are named by their text, which the semantic snapshot does not carry: press the row itself.
      await act(async () => { railRows()[1]!.click(); });
      expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({ subPath: expect.stringMatching(/^target\/[^/]+\/console$/) }));
      await fixture.updatePageLocation(replacePageLocation.mock.calls[0]![0].subPath);
      // The place changes inside the same database: its state and recovery stay, and nothing is read again.
      await fixture.findByRole('button', { name: recovery });
      expect(railRows()).toHaveLength(3);
      expect(watchResource).toHaveBeenCalledTimes(reads);
    } finally { await fixture.dispose(); }
  });

  it.each(['postgresql', 'mysql'])('keeps a running dev server’s refused %s connection local to its database and retries the producer', async scheme => {
    const socket = createServer();
    const port = await new Promise<number>((resolve, reject) => {
      socket.once('error', reject);
      socket.listen(0, '127.0.0.1', () => {
        const address = socket.address();
        if (typeof address !== 'object' || !address) return reject(new Error('Expected a TCP address'));
        resolve(address.port);
      });
    });
    await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));

    const target = { ...scope, source: { kind: 'service', serviceId: 'refused-postgres', variable: 'DATABASE_URL' } } as const;
    const { workspace } = scope;
    if (workspace.kind === 'managed') throw new Error('Expected a local worktree fixture');
    const kit = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: plugin });
    try {
      const launch = await kit.registration('serviceLaunchEnvironments', 'database-discovery')!.prepare({
        workspace: { ...workspace, id: workspace.workspaceId, projectKey: scope.projectKey },
        project: { serverId: workspace.serverId, projectId: scope.projectKey },
        requester: { accountId: scope.accountId, installationId: scope.installationId },
        serviceId: target.source.serviceId,
        physicalRootIdentity: workspace.rootPath,
        executionPlacement: { mode: 'spawn', machineId: workspace.machineId },
        assignedPorts: {},
        async readEnvironment() {
          return { projectedEnvironment: { DATABASE_URL: `${scheme}://fixture@127.0.0.1:${port}/billing` }, provenance: {} };
        },
      });
      if (launch.kind !== 'unchanged') throw new Error('Expected the service launch to retain its database');
      try {
        const unused = () => { throw new Error('This fixture only reads the worktree access level'); };
        const invocation = createTestResourceInvocationContext({
          context: { kind: 'surface', mountInstanceKey: 'database-refused', launchInput: { operation: 'describe', target } },
          databaseEngines: computerOwnerEngines,
          requesterAccount: { accountId: scope.accountId }, authority: 'present_user', agentCaller: false,
          chosenMachine: { machineId: workspace.machineId, installationId: scope.installationId },
          secrets: { async readSavedSecret() { throw new Error('Worktree connection uses the service environment'); } },
          daemonStorage: { async get() { return null; }, set: unused, delete: unused, list: unused },
        });
        const demand = kit.registration('resources', DATABASE_CONNECTION_RESOURCE_ID_V1)!;
        const watchResource = vi.fn(async () => {
          const producer = await demand.createProducer!(invocation);
          try {
            const observation = await producer.observe(() => {}, invocation);
            observation.dispose();
            throw new Error('The stopped database listener accepted a connection');
          } finally { await producer.dispose(); }
        });
        await expect.soft(watchResource()).rejects.toMatchObject({ code: 'database_target_unavailable' });
        const fixture = await createPluginUiTestkit({
          identity: { instanceId: 'database-refused', mountNonce: 'database-refused' },
          authorPlugin: { id: 'happier.database', version: '0.0.0' },
          surface: renderPage,
          subPath: encodeWorkbenchRootSubPath(target),
          surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
            pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
          adapter: createPluginUiRnwSemanticSurfaceAdapter(),
          handlers: { ...connectionResourceHandlers(), watchResource },
        });
        try {
          const retry = await fixture.findByRole('button', { name: 'Try again' });
          expect(document.body.textContent).toContain('running and reachable');
          expect(document.body.textContent).not.toContain('Something went wrong');
          expect(await fixture.queryByRole('button', { name: 'Start' })).toBeUndefined();
          await fixture.press(retry);
          await fixture.findByRole('button', { name: 'Try again' });
          expect(watchResource).toHaveBeenCalledTimes(3);
        } finally { await fixture.dispose(); }
      } finally { await launch.release?.(); }
    } finally { await kit.dispose(); }
  });

  it('isolates Console completion and staged-edit subscriptions from unrelated updates', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const editorCommits = vi.fn();
    const stagedCommits = vi.fn();
    let mounted: WorkbenchInstance | null = null;
    function EditorProbe() {
      useDatabaseConsoleEditor(targetKey);
      useEffect(() => { editorCommits(); });
      return null;
    }
    function StagedProbe({ instance }: Readonly<{ instance: WorkbenchInstance }>) {
      const { counts } = useWorkbenchDraft(instance, { targetKey, relation: invoices });
      useEffect(() => { stagedCommits(counts.removals); });
      return null;
    }
    function MountedWorkbench(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'console', relation: invoices, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      useEffect(() => { mounted = instance; }, [instance]);
      return instance ? <WorkbenchProvider instance={instance}><EditorProbe /><StagedProbe instance={instance} /></WorkbenchProvider> : null;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-location-cost', mountNonce: 'console-location-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(MountedWorkbench), surfaceContext: createSurfaceContextFixture(),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      const instance = mounted as WorkbenchInstance | null;
      if (!instance) throw new Error('Expected the mounted Workbench');
      editorCommits.mockClear();
      await act(async () => { await instance.navigate({ page: { rows: 50, offset: 50 } }); });
      expect(editorCommits).toHaveBeenCalledTimes(0);
      await act(async () => { await instance.navigate({ relation: { schema: 'public', name: 'customers' } }); });
      expect(editorCommits).toHaveBeenCalledTimes(1);
      stagedCommits.mockClear();
      const proposal: WorkbenchChange = { targetKey, relation: { schema: 'public', name: 'customers' },
        rowKey: 'row-1', label: 'row 1', change: { kind: 'delete', key: [{ column: 'id', value: { type: 'integer', value: '1' } }] } };
      await act(async () => instance.drafts.stage(instance.draftKey(proposal), proposal));
      expect(stagedCommits).toHaveBeenCalledTimes(0);
      const visibleProposal = { ...proposal, relation: invoices };
      await act(async () => instance.drafts.stage(instance.draftKey(visibleProposal), visibleProposal));
      expect(stagedCommits.mock.calls).toEqual([[1]]);
    } finally { await fixture.dispose(); }
  });

  it('completes qualified SQL from the held relation catalogue without requesting metadata', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const executeAction = vi.fn(daemonAnswers([descriptor]));
    const mounted: {
      instance?: WorkbenchInstance;
      editor?: ReturnType<typeof useDatabaseConsoleEditor>;
    } = {};
    function EditorProbe({ instance }: Readonly<{ instance: WorkbenchInstance }>) {
      const editor = useDatabaseConsoleEditor(targetKey);
      useEffect(() => { mounted.instance = instance; mounted.editor = editor; });
      return null;
    }
    function MountedWorkbench(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'console', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      return instance ? <WorkbenchProvider instance={instance}><EditorProbe instance={instance} /></WorkbenchProvider> : null;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'held-sql-completions', mountNonce: 'held-sql-completions' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(MountedWorkbench), surfaceContext: createSurfaceContextFixture(),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      const { instance, editor } = mounted;
      if (!instance || !editor?.editorProps.completionSource) throw new Error('Expected the mounted Console editor');
      await act(async () => { await instance.schemaRelations(targetKey, 'public').demand(); });
      const completionSource = editor.editorProps.completionSource;
      async function complete(sql: string) {
        await act(async () => { editor?.editorProps.onChange?.(sql); });
        const position = { offset: sql.length, line: 1, character: sql.length, explicit: true };
        return completionSource.complete(position, new AbortController().signal);
      }
      const before = executeAction.mock.calls.length;
      expect(await complete('SELECT * FROM public.inv')).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'invoices' }),
      ]));
      expect(executeAction).toHaveBeenCalledTimes(before);
      await act(async () => { await instance.structure(targetKey, { schema: 'public', name: 'invoices' }).demand(); });
      const afterStructure = executeAction.mock.calls.length;
      expect(await complete('SELECT * FROM public.invoices WHERE nu')).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'number' }),
      ]));
      expect(executeAction).toHaveBeenCalledTimes(afterStructure);
    } finally { await fixture.dispose(); }
  });

  it('reads an expanded schema once and commits its count alongside its rows', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const answer = daemonAnswers([descriptor]);
    let finishRelations!: () => void;
    const pendingRelations = new Promise<void>(resolve => { finishRelations = resolve; });
    const relationsRequested = vi.fn();
    const commits = vi.fn();
    const executeAction = vi.fn<NonNullable<PluginUiTestkitHostHandlers['executeAction']>>(async request => {
      if (request.action === databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) {
        relationsRequested();
        await pendingRelations;
      }
      return answer(request);
    });
    let subscriptions: (() => number) | undefined;
    function MountedRail(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'overview', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      if (!instance) return null;
      if (!subscriptions) {
        const observed = vi.spyOn(instance.schemaRelations(targetKey, 'public'), 'subscribe');
        subscriptions = () => observed.mock.calls.length;
      }
      return <WorkbenchProvider instance={instance}>
        <Profiler id="rail" onRender={commits}>
          <WorkbenchRailList targetKey={targetKey} header={null} selected={null} onOpen={() => {}} showOverview />
        </Profiler>
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-catalogue-cost', mountNonce: 'rail-catalogue-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedRail),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await vi.waitFor(() => expect(relationsRequested).toHaveBeenCalledTimes(1));
      commits.mockClear();
      await act(async () => finishRelations());
      expect(await fixture.getByText('invoices')).toBeTruthy();
      const reads = executeAction.mock.calls.filter(([request]) => request.action === databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)).length;
      expect({ reads, subscriptions: subscriptions?.() }).toEqual({ reads: 1, subscriptions: 1 });
      expect(commits).toHaveBeenCalledTimes(1);
    } finally { finishRelations(); await fixture.dispose(); }
  });

  it('keeps keyboard focus on a schema disclosure that folds and unfolds its tables', async () => {
    const targetKey = databaseTargetKey(descriptor);
    function MountedRail(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'overview', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      if (!instance) return null;
      return <WorkbenchProvider instance={instance}>
        <WorkbenchRailList targetKey={targetKey} header={null} selected={null} onOpen={() => {}} showOverview />
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-fold-focus', mountNonce: 'rail-fold-focus' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedRail),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: vi.fn(daemonAnswers([descriptor])) },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      const disclosure = document.querySelector<HTMLElement>('[role="button"][aria-label="public"]')!;
      expect(disclosure.getAttribute('aria-expanded')).toBe('true');
      disclosure.focus();
      await act(async () => { disclosure.click(); });
      await settle(5);
      expect(disclosure.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(disclosure);
      await act(async () => { disclosure.click(); });
      await settle(20);
      expect(disclosure.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(disclosure);
      expect(await fixture.getByText('invoices')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each([
    ['rail', DATABASE_SCHEMAS_LIST_ACTION_ID_V1],
    ['rail', DATABASE_RELATIONS_LIST_ACTION_ID_V1],
    ['directory', DATABASE_SCHEMAS_LIST_ACTION_ID_V1],
    ['directory', DATABASE_RELATIONS_LIST_ACTION_ID_V1],
  ] as const)('keeps tables on %s and retries only the failed %s catalogue', async (surface, actionId) => {
    const targetKey = databaseTargetKey(descriptor);
    const refusal = new PluginError({ code: 'database_machine_unavailable', message: 'The database catalogue could not be refreshed.' });
    const base = daemonAnswers([descriptor]);
    const failedAction = databaseActionLocalIdV1(actionId);
    let catalogueError: PluginError | undefined;
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action === failedAction && catalogueError) throw catalogueError;
      return base(request);
    });
    function MountedCatalogue(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'overview', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      if (!instance) return null;
      return <WorkbenchProvider instance={instance}>
        <Button title="Refresh database" onPress={() => instance.refresh(targetKey)} />
        {surface === 'rail' ? (
          <WorkbenchRailList targetKey={targetKey} header={null} selected={null} onOpen={() => {}} showOverview />
        ) : <TableDirectory targetKey={targetKey} />}
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `${surface}-${failedAction}`, mountNonce: 'metadata-refresh-refusal' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedCatalogue),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      catalogueError = refusal;
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh database' }));
      await settle();
      expect(await fixture.getByText('invoices')).toBeTruthy();
      await fixture.press(await fixture.findByRole('button', { name: 'Details' }));
      expect(await fixture.getByText('database_machine_unavailable')).toBeTruthy();
      executeAction.mockClear();
      catalogueError = undefined;
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle();
      expect(await fixture.getByText('invoices')).toBeTruthy();
      expect((await fixture.getAllByRole('button')).map(button => button.name)).not.toContain('Try again');
      expect(executeAction.mock.calls.map(([request]) => request.action)).toEqual([failedAction]);
    } finally { await fixture.dispose(); }
  });

  it('keeps the Overview directory and Insights idle when the row page changes', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const directoryCommits = vi.fn();
    const insightsCommits = vi.fn();
    function MountedOverview(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'overview', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      if (!instance) return null;
      return <WorkbenchProvider instance={instance}>
        <Button title="Change row page" onPress={() => {
          const location = instance.local.get('location');
          instance.local.set('location', { ...location, page: { ...location.page, offset: 50 } });
        }} />
        <Profiler id="directory" onRender={directoryCommits}><TableDirectory targetKey={targetKey} /></Profiler>
        <Profiler id="insights" onRender={insightsCommits}><InsightsPane targetKey={targetKey} /></Profiler>
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'navigation-commits', mountNonce: 'navigation-commits' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(MountedOverview),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      directoryCommits.mockClear();
      insightsCommits.mockClear();
      await fixture.press(await fixture.getByRole('button', { name: 'Change row page' }));
      await settle();
      expect([directoryCommits.mock.calls.length, insightsCommits.mock.calls.length]).toEqual([0, 0]);
    } finally { await fixture.dispose(); }
  });

  it('renders the next row page without redrawing Workbench navigation or Insights', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const renderRail = vi.spyOn(workbenchRailComponents, 'WorkbenchRail');
    const renderMain = vi.spyOn(workbenchPageComponents, 'WorkbenchMain');
    const renderGrid = vi.spyOn(relationDataComponents, 'RelationData');
    const renderInsights = vi.spyOn(insightsComponents, 'InsightsPane');
    const daemon = daemonAnswers([descriptor]);
    const executeAction = vi.fn<NonNullable<PluginUiTestkitHostHandlers['executeAction']>>(async request => {
      const answer = await daemon(request);
      if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return answer;
      const result = DatabaseOperationResultV1Schema.parse(answer);
      if (!result.ok || result.operation !== 'rows.read') throw new Error('Expected rows');
      const input = request.input as Record<string, JsonValue>;
      const { target, relation, columns, order } = input;
      const page = input.page as { continuation?: { offset: number } };
      if (page.continuation) return projectNativeJsonValueForTransport({ ...result, result: { ...result.result, rows: [{
        cells: [{ type: 'integer', value: '48213' }, { type: 'text', value: 'INV-2026-04813' }, { type: 'text', value: 'paid' }],
      }] } });
      return projectNativeJsonValueForTransport({ ...result, result: { ...result.result,
        completeness: { complete: false, reason: 'page', continuation: {
          kind: 'offset', offset: 1, binding: { target, relation, columns, order },
        } },
      } });
    });
    function MountedWorkbench(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'data', relation: invoices, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      if (!instance) return null;
      return <WorkbenchProvider instance={instance}>
        <workbenchRailComponents.WorkbenchRail targetKey={targetKey} />
        <workbenchPageComponents.WorkbenchMain targetKey={targetKey} />
        <insightsComponents.InsightsPane targetKey={targetKey} />
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'relation-paging-renders', mountNonce: 'relation-paging-renders' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedWorkbench),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('48212')).toBeTruthy();
      const renders = { rail: renderRail, main: renderMain, grid: renderGrid, insights: renderInsights };
      const counts = () => Object.fromEntries(Object.entries(renders).map(([name, render]) => [name, render.mock.calls.length]));
      const initial = counts();
      for (const render of Object.values(renders)) render.mockClear();
      executeAction.mockClear();
      await fixture.press(await fixture.getByRole('button', { name: 'Next rows' }));
      await settle();
      expect(await fixture.getByText('48213')).toBeTruthy();
      const paging = counts();
      console.info('Workbench component renders', { initial, paging });
      expect(executeAction.mock.calls.map(([request]) => request.action)).toEqual([
        databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1),
      ]);
      expect(paging).toMatchObject({ rail: 0, main: 0, insights: 0 });
      expect(paging.grid).toBeGreaterThan(0);
    } finally {
      await fixture.dispose();
      renderRail.mockRestore();
      renderMain.mockRestore();
      renderGrid.mockRestore();
      renderInsights.mockRestore();
    }
  });

  it.each([
    { localId: 'database-session-rail', target: { kind: 'session', sessionId: 'session-access' } },
    { localId: 'insights-project-rail', target: { kind: 'project', projectKey: 'project-access' } },
  ] as const)('opens the selected database access from $localId', async ({ localId, target }) => {
    const readAccess = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const daemon = daemonAnswers([descriptor]);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action !== readAccess) return daemon(request);
      return projectNativeJsonValueForTransport({
        setBy: 'machine', agentAccess: 'read', access: descriptor.access,
      });
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: localId, mountNonce: localId },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: input => phoneSheet(input, 240),
        }}
      >{renderRail(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId }, container: 'rightSidebarTab' }, target }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'Choose a database' });
      await fixture.press(await fixture.getByRole('button', { name: 'Read only' }));
      expect(await fixture.getByText('Agents')).toBeTruthy();
      expect(executeAction).toHaveBeenCalledWith(
        expect.objectContaining({ action: readAccess, input: { target: descriptor.target } }),
      );
    } finally { await fixture.dispose(); }
  });

  it('searches all schemas in one paged catalog request on the first keystroke', async () => {
    const base = daemonAnswers([descriptor]);
    const reads: (JsonValue | undefined)[] = [];
    const executeAction = async (request: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      if (request.action === databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1)) {
        return { ok: true, operation: 'schemas.list', schemas: ['public', 'sales', 'internal'].map(name => ({ name })),
          completeness: { complete: true } };
      }
      if (request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) return base(request);
      if (request.input === undefined) throw new Error('Expected relation list input');
      reads.push(request.input);
      const input = request.input as { search?: string; page: { after?: { schema: string; name: string } } };
      if (!input.search) return base(request);
      const first = { schema: 'sales', name: 'invoices' };
      return projectNativeJsonValueForTransport({ ok: true, operation: 'relations.list',
        relations: [{ relation: input.page.after ? { schema: 'warehouse', name: 'invoice_history' } : first, kind: 'table' }],
        completeness: input.page.after ? { complete: true } : { complete: false, reason: 'page', continuation: {
          kind: 'catalog', operation: 'relations.list', target: descriptor.target, search: input.search, after: first,
        } },
      });
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-search-cost', mountNonce: 'rail-search-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
        target: { kind: 'session', sessionId: 'rail-search' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      expect(reads).toHaveLength(1);
      reads.length = 0;
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a table"]');
      expect(input).toBeTruthy();
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'I');
        input!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await vi.waitFor(() => expect(reads).toEqual([expect.objectContaining({ search: 'I', page: { rows: 50 } })]));
      expect(reads[0]).not.toHaveProperty('schema');
      expect(await fixture.getByText('sales')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Next tables' }));
      expect(await fixture.getByText('invoice_history')).toBeTruthy();
      expect(reads[1]).toMatchObject({ search: 'I', page: { after: { schema: 'sales', name: 'invoices' } } });
    } finally { await fixture.dispose(); }
  });

  it('aborts superseded Find a table requests before demanding the next term', async () => {
    const base = daemonAnswers([descriptor]);
    const live = new Set<string>();
    const seen: string[] = [];
    let peak = 0;
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const executeAction: PluginUiTestkitHostHandlers['executeAction'] = async request => {
      const input = request.input as { search?: string } | undefined;
      if (request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1) || !input?.search) return base(request);
      const search = input.search;
      seen.push(search);
      live.add(search);
      peak = Math.max(peak, live.size);
      const abort = () => { live.delete(search); };
      request.signal.addEventListener('abort', abort, { once: true });
      try {
        await waiting;
        request.signal.throwIfAborted();
        return { ok: true, operation: 'relations.list', relations: [{ relation: { schema: 'public', name: search }, kind: 'table' }],
          completeness: { complete: true } };
      } finally {
        live.delete(search);
        request.signal.removeEventListener('abort', abort);
      }
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-search-retire', mountNonce: 'rail-search-retire' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
        target: { kind: 'session', sessionId: 'rail-search-retire' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a table"]')!;
      const type = async (term: string) => {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, term);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
      };
      const name = 'scale_table_99';
      for (let length = 1; length <= name.length; length += 1) await type(name.slice(0, length));
      await vi.waitFor(() => expect(seen).toEqual([name]));
      await type('invoices');
      await vi.waitFor(() => expect(seen).toEqual([name, 'invoices']));
      expect([...live]).toEqual(['invoices']);
      expect(peak).toBe(1);
      await act(async () => release());
      expect(await fixture.getByText('invoices')).toBeTruthy();
    } finally { release(); await fixture.dispose(); }
  });

  it('says when no table matches the search', async () => {
    const base = daemonAnswers([descriptor]);
    const executeAction = async (request: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const input = request.input as { search?: string } | undefined;
      if (request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1) || !input?.search) return base(request);
      return projectNativeJsonValueForTransport({ ok: true, operation: 'relations.list', relations: [], completeness: { complete: true } });
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-search-none', mountNonce: 'rail-search-none' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
        target: { kind: 'session', sessionId: 'rail-search-none' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Find a table"]');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'zzz');
        input!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await vi.waitFor(async () => expect(await fixture.getByText('No table matches “zzz”.')).toBeTruthy());
    } finally { await fixture.dispose(); }
  });

  it.each(['cold', 'warm', 'mysql-warm', 'mysql-locked'])('reads just the selected relation for a %s header', async (cache) => {
    const mysql = cache.startsWith('mysql');
    const selected: DatabaseDescriptorV1 = mysql ? { ...descriptor, engine: 'mysql' } : descriptor;
    const targetKey = databaseTargetKey(descriptor);
    const base = daemonAnswers([selected]);
    const executeAction = vi.fn((request: PluginUiTestkitExecuteActionInput) => {
      const input = request.input as { exactName?: string } | undefined;
      if (!mysql || request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)
          || (input?.exactName && cache === 'mysql-warm')) return base(request);
      return Promise.resolve(projectNativeJsonValueForTransport({ ok: true, operation: 'relations.list',
        relations: [{ relation: invoices, kind: 'table' }], completeness: { complete: true } }));
    });
    function MountedHeader(context: RenderContext) {
      const instance = useWorkbenchMount(context, { scope, descriptor: selected }, {
        targetKey, relation: invoices, mode: 'structure', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      const [show, setShow] = useState(cache === 'cold');
      useEffect(() => {
        if (instance && cache !== 'cold') void instance.schemaRelations(targetKey, invoices.schema).demand().then(() => setShow(true));
      }, [instance]);
      return instance && show && <WorkbenchProvider instance={instance}><RelationHeader targetKey={targetKey} /></WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-header-cost', mountNonce: 'cold-header-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(MountedHeader),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      expect(await fixture.getByText(cache === 'mysql-locked' ? 'Estimates unavailable' : '~48,210 rows')).toBeTruthy();
      const reads = executeAction.mock.calls.filter(([request]) => request.action === databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1));
      expect(reads.map(([request]) => request.input)).toEqual([
        ...(cache === 'cold' ? [] : [expect.objectContaining({ schema: 'public', page: { rows: 50 } })]),
        ...(cache === 'warm' ? [] : [expect.objectContaining({ schema: 'public', exactName: 'invoices', page: { rows: 1 } })]),
      ]);
    } finally { await fixture.dispose(); }
  });

  it('prepares filter operators only when the grid opens its Filter control', async () => {
    const prepareOperator = vi.fn();
    function Filters(context: RenderContext) {
      const environment = projectHappierUiEnvironment(context.surface);
      return <HappierUiEnvironmentProvider environment={{ ...environment, localization: {
        ...environment.localization,
        translate: ((key, fallback, values) => {
          if (key === 'plugins.database.filter.is') prepareOperator();
          return environment.localization.translate(key, fallback, values);
        }) satisfies typeof environment.localization.translate,
      } }}>
        <RowFilters columns={[{ name: 'total', typeLabel: 'numeric', kind: 'number' }]} conditions={undefined} onChange={() => {}} />
      </HappierUiEnvironmentProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'filters-cost', mountNonce: 'filters-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(Filters),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    });
    try {
      const trigger = await fixture.getByRole('button', { name: 'Filter' });
      const closedPreparations = prepareOperator.mock.calls.length;
      expect(closedPreparations).toBe(0);
      await fixture.press(trigger);
      expect(prepareOperator.mock.calls.length).toBeGreaterThan(closedPreparations);
    } finally { await fixture.dispose(); }
  });

  it('opens Filter as one menu of the columns, each named with its type, never a form', async () => {
    const onChange = vi.fn();
    const columns = [
      { name: 'paid_at', typeLabel: 'timestamptz', kind: 'time' },
      { name: 'total', typeLabel: 'numeric', kind: 'number' },
    ] as const;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'filters-menu', mountNonce: 'filters-menu' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(() => <RowFilters columns={columns} conditions={undefined} onChange={onChange} />),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
    });
    try {
      await fixture.press(await fixture.getByRole('button', { name: 'Filter' }));
      // No form: the menu lists the columns, each opening its own typed conditions in the host's submenu (lab
      // dbBrowse/filter); a value field appears only under a comparison.
      expect(await fixture.queryByRole('button', { name: 'Add filter' })).toBeUndefined();
      expect(await fixture.findByRole('menuitem', { name: 'paid_at · timestamptz' })).toBeTruthy();
      expect(await fixture.findByRole('menuitem', { name: 'total · numeric' })).toBeTruthy();
      expect(onChange).not.toHaveBeenCalled();
    } finally { await fixture.dispose(); }
  });

  it('applies the declared enum values a person checks together, including the empty string, and says them on one token', async () => {
    const onChange = vi.fn<(next: DatabaseFilterV1 | undefined) => void>();
    const equal = (value: string): DatabaseFilterV1 => ({ kind: 'comparison', column: 'status', operator: 'eq', value: { type: 'text', value } });
    function Filters() {
      const [conditions, setConditions] = useState<DatabaseFilterV1 | undefined>();
      return <RowFilters columns={columns} conditions={conditions} onChange={next => { onChange(next); setConditions(next); }} />;
    }
    const columns = [{ name: 'status', typeLabel: 'invoice_status', kind: 'text', allowedValues: ['open', '', 'uncollectible'] }] as const;
    const observeMenu = vi.fn<PluginUiPresentationHost['renderPopover']>(() => null);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'enum-filter', mountNonce: 'enum-filter' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{ renderCodeBlock: () => null, renderIcon: () => null,
          renderMarkdown: () => null, renderPopover: observeMenu }}>
        <Filters />
      </PluginUiHostPresentationScope>),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    });
    const valueStep = () => {
      const menu = [...observeMenu.mock.calls].reverse().find(([input]) => input.open)?.[0].menu;
      const step = menu?.items?.find(item => item.label === 'status')?.submenu?.items.find(item => item.label === 'is…')?.submenu;
      if (!menu || !step) throw new Error('Expected the shared enum value step');
      return { items: step.items, select: async (label: string) => {
        const item = step.items.find(choice => choice.label === label);
        if (!item) throw new Error(`Missing ${label}`);
        await act(async () => menu.onSelect(item.id));
      } };
    };
    try {
      await fixture.press(await fixture.getByRole('button', { name: 'Filter' }));
      expect(valueStep().items.map(item => [item.label, item.disabled === true])).toEqual([
        ['open', false], ['Empty string', false], ['uncollectible', false], ['Add filter', true]]);
      await valueStep().select('uncollectible');
      await valueStep().select('open');
      await valueStep().select('Empty string');
      await valueStep().select('open');
      expect(onChange).not.toHaveBeenCalled();
      // The host closes the menu first, then hands over the row that ended it.
      const apply = valueStep().items.find(item => item.label === 'Add filter')!;
      const { menu, onRequestClose } = observeMenu.mock.lastCall![0];
      await act(async () => onRequestClose());
      await act(async () => menu!.onSelect(apply.id));
      expect(onChange).toHaveBeenLastCalledWith({ kind: 'or', filters: [equal(''), equal('uncollectible')] });
      expect(document.body.textContent).toContain('Empty string, uncollectible');

      await fixture.press(await fixture.getByRole('button', { name: 'Filter' }));
      await valueStep().select('open');
      await valueStep().select('Add filter');
      expect(onChange).toHaveBeenLastCalledWith({ kind: 'and', filters: [
        { kind: 'or', filters: [equal(''), equal('uncollectible')] }, equal('open')] });
    } finally { await fixture.dispose(); }
  });

  it('applies and removes grid filters through the same addressed Action an agent calls', async () => {
    const mountId = 'grid-filter-navigation';
    const sharedScope = createMountedTestScope();
    const registration = await createPluginClientTestkit({ manifest: PLUGIN_MANIFEST, activate,
      target: { artifactId: WORKBENCH_PAGE_ARTIFACT_ID, exportName: 'activate', platform: 'web' } });
    const action = databaseActionLocalIdV1(UI_DATABASE_NAVIGATE_ACTION_ID_V1);
    const navigate = registration.registration('actions', action);
    if (!navigate) throw new Error('Mounted Workbench navigation Action was not registered');
    let mounted: RenderContext | undefined;
    const invoke = (input: Parameters<PluginClientActionHandler>[0], invocationSurface: 'ui' | 'agent') => {
      if (!mounted) throw new Error('Workbench page was not mounted');
      const { hostApi, plugin, signal } = mounted;
      return navigate(input, {
        plugin, signal, invocationSurface, ephemeralSharedScope: sharedScope,
        contribution: { id: action, qualifiedId: UI_DATABASE_NAVIGATE_ACTION_ID_V1 },
        ui: { ...hostApi, context: async options => {
          const current = await hostApi.context(options);
          return { accountScope: current.accountScope, targetedContributions: current.targetedContributions ?? null };
        } },
      });
    };
    const daemon = daemonAnswers([descriptor]);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => (
      request.action === action ? (await invoke(request.input ?? null, 'ui')) ?? null : daemon(request)
    ));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: mountId, mountNonce: mountId },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => {
        mounted = context;
        return renderPage(context);
      },
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mountId, mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ ephemeralSharedScope: sharedScope, overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      const filters = { kind: 'comparison', column: 'number', operator: 'eq', value: { type: 'text', value: 'INV-2026-04812' } };
      const place = { mode: 'data', relation: { schema: 'public', name: 'invoices' } };
      await fixture.findByRole('button', { name: 'Filter' });
      await act(async () => {
        await expect(invoke({ address: { mountId }, ...place, filters }, 'agent'))
          .resolves.toEqual({ status: 'accepted', ...place, filters });
      });
      await fixture.press(await fixture.findByRole('button', { name: 'Remove number filter' }));
      expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
        action, input: { address: { mountId }, ...place },
      }));
      expect(await fixture.queryByRole('button', { name: 'Remove number filter' })).toBeUndefined();
    } finally { await fixture.dispose(); await registration.dispose(); }
  });

  it('prepares the insert form only when the grid opens New row', async () => {
    const prepareForm = vi.fn();
    function InsertForm(context: RenderContext) {
      const targetKey = databaseTargetKey(descriptor);
      const relation = { schema: 'public', name: 'invoices' };
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'data', relation, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      const environment = projectHappierUiEnvironment(context.surface);
      return instance && <WorkbenchProvider instance={instance}>
        <HappierUiEnvironmentProvider environment={{ ...environment, localization: {
          ...environment.localization,
          translate: ((key, fallback, values) => {
            if (key === 'plugins.database.row.stage') prepareForm();
            return environment.localization.translate(key, fallback, values);
          }) satisfies typeof environment.localization.translate,
        } }}>
          <NewRow targetKey={targetKey} relation={relation} columns={[]} />
        </HappierUiEnvironmentProvider>
      </WorkbenchProvider>;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'insert-cost', mountNonce: 'insert-cost' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: defineUiSurface(InsertForm),
      surfaceContext: createSurfaceContextFixture(), adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
    });
    try {
      const trigger = await fixture.getByRole('button', { name: 'New row' });
      const closedPreparations = prepareForm.mock.calls.length;
      expect(closedPreparations).toBe(0);
      await fixture.press(trigger);
      expect(await fixture.getByRole('button', { name: 'Stage row' })).toBeTruthy();
      expect(prepareForm.mock.calls.length).toBeGreaterThan(closedPreparations);
    } finally { await fixture.dispose(); }
  });

  it.each(['rail', 'directory'])('reaches later catalogue pages from the %s', async (surface) => {
    const base = daemonAnswers([descriptor]);
    const after = { schema: 'public', name: 'first_table' };
    const reads: (typeof after | undefined)[] = [];
    const executeAction = async (request: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      if (request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) return base(request);
      // This fixture is the daemon Action boundary; the real host has already admitted its input.
      const input = request.input as { page: { after?: typeof after } };
      reads.push(input.page.after);
      return projectNativeJsonValueForTransport({ ok: true, operation: 'relations.list',
        relations: [{ relation: { schema: 'public', name: input.page.after ? 'later_table' : 'first_table' }, kind: 'table', estimatedRows: '2' }],
        completeness: input.page.after ? { complete: true } : { complete: false, reason: 'page', continuation: {
          kind: 'catalog', operation: 'relations.list', target: descriptor.target, schema: 'public', after } } });
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `paging-${surface}`, mountNonce: `paging-${surface}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope, ...(surface === 'directory' ? { descriptor, place: 'overview' } : {}) }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: surface === 'directory' ? 'database-session-details' : 'database-session-rail' }, container: surface === 'directory' ? 'detailsTab' : 'rightSidebarTab' }, target: { kind: 'session', sessionId: 'paging' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('first_table')).toBeTruthy();
      expect(reads).toEqual([undefined]);
      await fixture.press(await fixture.getByRole('button', { name: 'Next tables' }));
      await settle(20);
      expect(await fixture.getByText('later_table')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Previous tables' }));
      await settle(20);
      expect(await fixture.getByText('first_table')).toBeTruthy();
      expect(reads).toEqual([undefined, after]);
    } finally { await fixture.dispose(); }
  });

  it.each(['describe', 'catalogue'] as const)('discloses a managed %s refusal and retries the selected database', async (read) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      targetLinkId: 'link', database: 'postgres', contribution: { pluginId: 'happier.deploy.supabase', contributionId: 'database' },
      platformProjectId: 'project', branchId: 'branch' } as const;
    const managed = { ...descriptor, target } satisfies DatabaseDescriptorV1;
    const path = encodeWorkbenchRootSubPath(target);
    const code = 'provider_http_429';
    const base = daemonAnswers([managed]);
    let allowRead = false;
    let refused = false;
    const executeAction = async (request: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const action = read === 'describe' ? DATABASE_DESCRIBE_ACTION_ID_V1 : DATABASE_RELATIONS_LIST_ACTION_ID_V1;
      if (request.action === databaseActionLocalIdV1(action)) {
        expect(request.input).toMatchObject(read === 'describe' ? { target } : { target, schema: 'public' });
        if (!allowRead) {
          refused = true;
          return { ok: false, status: 'failed', code, reason: 'The provider refused the read.',
            cause: { source: 'platform', code: '429', message: 'The provider is throttling catalogue reads.' } };
        }
        if (read === 'describe') return projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor: managed });
      }
      return base(request);
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'catalogue-refusal', mountNonce: 'catalogue-refusal' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage, subPath: path,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(managed),
        ...(read === 'describe' ? {
          async watchResource() { throw new PluginError({ code: 'plugin_resource_transport_unavailable' }); },
        } : {}),
        executeAction,
      },
    });
    try {
      await settle(20);
      expect(refused).toBe(true);
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(await fixture.getByText(code)).toBeTruthy();
      expect(await fixture.getByText('The provider is throttling catalogue reads.')).toBeTruthy();
      allowRead = true;
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('selects only Console when the location carries the last table and reuses the opened target', async () => {
    const executeAction = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-rail', mountNonce: 'console-rail' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage, subPath: `${savedDatabasePath}/console/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      // The test host lays out narrow but keeps the desktop rail mounted.
      expect(document.querySelector('[role="button"][aria-label="invoices"]')).toBeTruthy();
      const current = [...document.querySelectorAll('[role="button"][aria-current="page"]')];
      expect(current.map(row => row.getAttribute('aria-label') ?? row.textContent)).toEqual(['Console']);
      expect(executeAction.mock.calls.map(([request]) => request.action))
        .not.toContain(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1));
    } finally { await fixture.dispose(); }
  });

  it('tells a starting Agents level from a saved one, and can save "asks first" over it', async () => {
    const readAccess = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const setAccess = databaseActionLocalIdV1(DATABASE_ACCESS_SET_ACTION_ID_V1);
    const daemon = daemonAnswers([descriptor]);
    const write = vi.fn(async (_request: Parameters<Parameters<typeof createPluginUiActionControlTestHost>[0]>[0]) =>
      ({ ok: true as const, result: { ok: true, agentAccess: 'readWriteAsk' } }));
    const control = createPluginUiActionControlTestHost(write);
    const watch = connectionResourceHandlers();
    let readResource = watch.readResource;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'default-access', mountNonce: 'default-access' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => (
        <PluginUiHostPresentationScope
          environment={projectHappierUiEnvironment(context.surface)}
          presentationHost={{
            renderCodeBlock: () => null,
            renderIcon: () => null,
            renderMarkdown: () => null,
            renderActionControl: ({ control: bound, presentation }) =>
              <Button title={presentation.title} disabled={!bound || presentation.disabled} onPress={() => control.press(presentation.title)} />,
            renderPopover: input => phoneSheet(input, 240),
          }}
        >
          {renderPage(context)}
        </PluginUiHostPresentationScope>
      ),
      subPath: savedDatabasePath,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...watch, readResource: () => readResource(), actionControl: control.handler,
        executeAction: async (request: PluginUiTestkitExecuteActionInput) => request.action === readAccess
          ? projectNativeJsonValueForTransport({ setBy: 'machine', agentAccess: 'readWriteAsk', agentAccessIsDefault: true, access: descriptor.access })
          : daemon(request) },
    });
    const agentsField = async () => (await fixture.getAllByRole('button')).find(target => target.name?.startsWith('Agents'))!;
    try {
      await settle(20);
      await act(async () => fixture.press(await fixture.getByRole('button', { name: 'Read only' })));
      await settle(20);
      expect((await agentsField()).name).toBe('Agents: Read and write (your approval rules)');
      await act(async () => fixture.press(await agentsField()));
      await act(async () => fixture.press(await fixture.getByRole('menuitemradio', { name: 'Read and write (asks first)' })));
      await act(async () => fixture.press(await fixture.getByRole('button', { name: 'Save' })));
      expect(write.mock.calls[0]?.[0]).toMatchObject({ action: setAccess, input: { target: descriptor.target, agentAccess: 'readWriteAsk' } });
      const text = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [], worktreeAgentAccess: 'readWriteAsk' });
      const digest = `sha256:${computeSha256HexDigest(text)}`;
      readResource = async () => ({ digest, contentType: 'application/json', bytes: new TextEncoder().encode(text) });
      await act(async () => fixture.invalidateResource(DATABASE_CONNECTION_RESOURCE_ID_V1, digest));
      await settle(20);
      expect((await agentsField()).name).toBe('Agents: Read and write (asks first)');
      expect(await fixture.queryByRole('button', { name: 'Save' })).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it('displays the watched machine policy even when a Worktree Save returns an older level', async () => {
    const readAccess = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const setAccess = databaseActionLocalIdV1(DATABASE_ACCESS_SET_ACTION_ID_V1);
    const daemon = daemonAnswers([descriptor]);
    const agentAccess = 'readWriteAsk';
    const watch = connectionResourceHandlers();
    let readResource = watch.readResource;
    let startSave!: () => void;
    let finishSave!: () => void;
    const saveStarted = new Promise<void>(resolve => { startSave = resolve; });
    const saveReply = new Promise<void>(resolve => { finishSave = resolve; });
    let reviewedInput: JsonValue | undefined;
    const write = vi.fn(async (request: Parameters<Parameters<typeof createPluginUiActionControlTestHost>[0]>[0]) => {
      expect(request).toMatchObject({ action: setAccess, input: { target: descriptor.target, agentAccess: 'none' } });
      expect(reviewedInput).toEqual(request.input);
      startSave();
      await saveReply;
      return { ok: true as const, result: { ok: true, agentAccess: 'none' } };
    });
    const control = createPluginUiActionControlTestHost(write);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action !== readAccess) return daemon(request);
      return projectNativeJsonValueForTransport({
        setBy: 'machine', agentAccess, access: descriptor.access,
      });
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'read-access', mountNonce: 'read-access' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => (
        <PluginUiHostPresentationScope
          environment={projectHappierUiEnvironment(context.surface)}
          presentationHost={{
            renderCodeBlock: () => null,
            renderIcon: () => null,
            renderMarkdown: () => null,
            renderActionControl: ({ control: bound, presentation, reviewedInput: input }) =>
              <Button title={presentation.title} disabled={!bound || presentation.disabled} onPress={() => {
                reviewedInput = input;
                return control.press(presentation.title);
              }} />,
            renderPopover: input => phoneSheet(input, 240),
          }}
        >
          {renderPage(context)}
        </PluginUiHostPresentationScope>
      ),
      subPath: savedDatabasePath,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...watch, readResource: () => readResource(), executeAction, actionControl: control.handler },
    });
    const reads = () => executeAction.mock.calls.map(([call]) => call).filter(call => call.action === readAccess);
    try {
      await settle(20);
      expect(reads()).toHaveLength(0);
      await act(async () => fixture.press(await fixture.getByRole('button', { name: 'Read only' })));
      await settle(20);
      expect(reads()).toMatchObject([{ input: { target: descriptor.target } }]);
      // The agent level is one titled field select, the shared choice control for four long options, showing the
      // saved level; no second line repeats it.
      const agentsField = async () => (await fixture.getAllByRole('button')).find(target => target.name?.startsWith('Agents'));
      const agents = await agentsField();
      expect(agents, 'Expected the Agents field select').toBeDefined();
      expect(agents!.name).toContain('Read and write (asks first)');
      expect(await fixture.queryByText('Agents can read and ask before writing.')).toBeUndefined();
      // At rest the sheet shows no bare disabled Save; Save and Cancel arrive with a chosen level (review D-6b).
      expect(await fixture.queryByRole('button', { name: 'Save' })).toBeUndefined();
      await act(async () => fixture.press(agents!));
      await act(async () => fixture.press(await fixture.getByRole('menuitemradio', { name: 'None' })));
      expect(write).not.toHaveBeenCalled();
      expect(await fixture.getByRole('button', { name: 'Cancel' })).toBeTruthy();
      const save = await fixture.getByRole('button', { name: 'Save' });
      let pressing!: ReturnType<typeof fixture.press>;
      await act(async () => { pressing = fixture.press(save); await saveStarted; });
      const text = JSON.stringify({ descriptor, ownWriteRevision: 0, relationRevisions: [], worktreeAgentAccess: 'read' });
      const digest = `sha256:${computeSha256HexDigest(text)}`;
      readResource = async () => ({ digest, contentType: 'application/json', bytes: new TextEncoder().encode(text) });
      await act(async () => fixture.invalidateResource(DATABASE_CONNECTION_RESOURCE_ID_V1, digest));
      await settle(20);
      await act(async () => { finishSave(); await pressing; });
      expect((await agentsField())!.name).toBe('Agents: Read');
      expect(write).toHaveBeenCalledTimes(1);
      expect(reads()).toHaveLength(1);
    } finally {
      finishSave();
      await fixture.dispose();
    }
  });

  it.each(['view', 'edit'] as const)('shows shared connection policy without owner controls for a %s grant', async grant => {
    const target = { kind: 'connection', ownerAccountId: 'owner', connectionId: 'shared' } as const;
    const connected = { ...descriptor, target };
    const localId = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const daemon = daemonAnswers([connected]);
    const { collection } = createWorkbenchAccountCollectionFixture({ definition: databaseConnections, pluginId: plugin.manifest.id });
    const recipientCollection = { ...collection, sharing: { ...collection.sharing,
      async get({ ownerAccountId, rowId }: Parameters<typeof collection.sharing.get>[0]) {
        expect({ ownerAccountId, rowId }).toEqual({ ownerAccountId: target.ownerAccountId, rowId: target.connectionId });
        return {
          ownerAccountId, rowId, revision: 1, access: grant,
          value: { ownerAccountId, connectionId: rowId, label: connected.label, engine: connected.engine,
            placement: 'machine' as const, savedSecretRef: 'fixture-secret-ref', agentAccess: 'read' as const },
        };
      },
    } };
    const account: PluginAccountStorageScope = {
      get kv(): never { throw new Error('Expected the connection Collection'); },
      collection(declaration) { return resolveWorkbenchAccountCollectionFixture(declaration, databaseConnections, recipientCollection); },
    };
    const host = await createPluginTestkit({ manifest: plugin.manifest, module: plugin,
      services: { storage: { ...createMemoryDaemonStorageFixture().storage, account } },
    });
    const readAccess = vi.fn((input: JsonValue) => host.invokeAction(localId, input, {
      requesterAccount: { accountId: 'recipient' }, authority: 'present_user', agentCaller: false, surface: 'ui',
    }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'recipient-access', mountNonce: 'recipient-access' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
        renderPopover: input => phoneSheet(input, 240),
      }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(connected), executeAction: request =>
        request.action === localId ? readAccess(request.input ?? null) : daemon(request) },
    });
    try {
      await act(async () => fixture.press(await fixture.getByRole('button', { name: 'Read only' })));
      await settle(20);
      expect(readAccess).toHaveBeenCalledWith({ target });
      await expect(readAccess.mock.results[0]?.value).resolves.toMatchObject({ agentAccess: 'read', access: { canRead: true, canWrite: grant === 'edit' } });
      expect((await fixture.getAllByRole('button')).find(button => button.name?.startsWith('Agents'))).toBeUndefined();
      expect(await fixture.queryByRole('button', { name: 'Save' })).toBeUndefined();
      expect(await fixture.getByText('Agent access is managed by the connection owner.')).toBeTruthy();
    } finally { await fixture.dispose(); await host.dispose(); }
  });

  it('follows selected Environment access in the header and Console after a Home wake', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
    const connected = { ...descriptor, target, access: { canRead: true, canWrite: true } };
    const connection = connectionResourceHandlers(connected);
    const watchResource = vi.fn(connection.watchResource);
    const readResource = vi.fn(connection.readResource);
    const commits = vi.fn();
    const control = createPluginUiActionControlTestHost(async () => { throw new Error('Unexpected Console run'); });
    const readAccess = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const daemon = daemonAnswers([connected]);
    let refused = false;
    let allowed = false;
    const refusalCode = 'deployment_target_role_unavailable';
    const refusalMessage = 'The Environment’s database reader is unavailable.';
    const unexpected = async (): Promise<never> => { throw new Error('Unexpected database request'); };
    const host = await createPluginTestkit({ manifest: plugin.manifest, module: plugin,
      services: { deploymentDatabases: { listTargets: unexpected, resolve: unexpected,
        async admit(input, access) {
          expect(input).toEqual({ operation: 'describe', target });
          expect(access).toBe('read');
          if (refused) throw new PluginError({ code: refusalCode, message: refusalMessage });
          return { environment: { serverId: 'home', environmentId: 'template', revision: 2 },
            access: allowed ? { canRead: true, canWrite: true }
              : { canRead: true, canWrite: false, reason: 'database_not_an_editor' } };
        },
      } },
    });
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action !== readAccess) return daemon(request);
      return host.invokeAction(readAccess, request.input ?? null);
    });
    let publish: (() => void) | undefined;
    const databaseWorkbench = {
      activityResource: () => { throw new Error('Unexpected Activity demand'); },
      lastLook: () => { throw new Error('Unexpected Last Look demand'); },
      useEnvironmentViewerAccess: () => ({ canRead: true, canWrite: true }),
      renderEnvironmentAccessObserver: ({ onChanged }: { onChanged: () => void }) => {
        publish = onChanged;
        return null;
      },
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'environment-access', mountNonce: 'environment-access' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <Profiler id="Workbench" onRender={commits}><PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, databaseWorkbench,
          renderPopover: input => phoneSheet(input, 240),
        }}>{renderPage(context)}</PluginUiHostPresentationScope></Profiler>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connection, executeAction, watchResource, readResource, actionControl: control.handler },
    });
    try {
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Can edit' })).toBeTruthy();
      expect(watchResource).toHaveBeenCalledTimes(1);
      expect(readResource).toHaveBeenCalledTimes(1);
      const statsRead = databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1);
      expect(executeAction.mock.calls.map(([request]) => request.action).sort()).toEqual([
        databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1),
        databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1),
        statsRead,
        statsRead,
      ].sort());
      expect(executeAction.mock.calls.filter(([request]) => request.action === statsRead)).toEqual(expect.arrayContaining([
        [expect.objectContaining({ input: expect.objectContaining({ request: expect.objectContaining({ group: 'size' }) }) })],
        [expect.objectContaining({ input: expect.objectContaining({ request: expect.objectContaining({ group: 'statements' }) }) })],
      ]));
      const reads = () => executeAction.mock.calls.filter(([request]) => request.action === readAccess);
      expect(reads()).toHaveLength(0);
      await fixture.press(await fixture.getByRole('button', { name: 'Can edit' }));
      expect(publish).toBeTypeOf('function');
      expect(await fixture.getByText('Only this Environment’s database editors can make changes.')).toBeTruthy();
      expect(reads()).toHaveLength(1);
      commits.mockClear();
      vi.useFakeTimers();
      act(() => { vi.advanceTimersByTime(60_000); });
      vi.useRealTimers();
      await settle();
      expect(executeAction).toHaveBeenCalledTimes(5);
      expect(watchResource).toHaveBeenCalledTimes(1);
      expect(readResource).toHaveBeenCalledTimes(1);
      expect(commits).not.toHaveBeenCalled();
      refused = true;
      await act(async () => { publish?.(); });
      await settle(20);
      expect(reads()).toHaveLength(2);
      expect(document.body.textContent).toContain(refusalMessage);
      expect(await fixture.getByRole('button', { name: 'Access unavailable' })).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain(refusalCode);
      refused = false;
      allowed = true;
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle(20);
      expect(await fixture.getByRole('button', { name: 'Can edit' })).toBeTruthy();
      await fixture.updatePageLocation(`${encodeWorkbenchRootSubPath(target)}/data/public/invoices`);
      await fixture.findByRole('button', { name: '48212' });
      await fixture.updatePageLocation(`${encodeWorkbenchRootSubPath(target)}/console`);
      await fixture.press(await fixture.getByRole('radio', { name: 'Write' }));
      expect(control.presentation('Run')).toMatchObject({ disabled: false });
      refused = true;
      await act(async () => { publish?.(); });
      await settle(20);
      expect(control.presentation('Run')).toMatchObject({ disabled: true });
      expect(await fixture.getByRole('button', { name: 'Access unavailable' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
      await fixture.dispose();
      await host.dispose();
      width.mockRestore();
    }
  });

  it('reopens a saved database when the person retries its failed connection read', async () => {
    const connection = connectionResourceHandlers();
    const watchResource = vi.fn(connection.watchResource)
      .mockRejectedValueOnce(new PluginError({ code: 'connection_unavailable', message: 'Connection unavailable' }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'linked-retry', mountNonce: 'linked-retry' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage, subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connection, watchResource, executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('Connection unavailable')).toBeTruthy();
      expect(document.body.textContent).not.toContain('Create read-only login');
      expect(watchResource).toHaveBeenCalledTimes(1);
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await settle(20);
      expect(await fixture.getByRole('button', { name: '48212' })).toBeTruthy();
      expect(watchResource).toHaveBeenCalledTimes(2);
    } finally { await fixture.dispose(); }
  });

  it('reopens the mounted connection after creating a read-only login from Rows', async () => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.supabase', contributionId: 'postgresql' },
      platformProjectId: 'project', branchId: 'branch', database: 'postgres' } as const;
    const connected = { ...descriptor, target };
    const resources = connectionResourceHandlers(connected);
    const daemon = daemonAnswers([connected]);
    const create = databaseActionLocalIdV1(DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1);
    const rows = databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1);
    const allowRows = createDeferred<void>();
    let configured = false;
    const staleSubscriptions = new Set<string>();
    const control = createPluginUiActionControlTestHost(async ({ action }) => {
      expect(action).toBe(create);
      configured = true;
      return { ok: true, result: { ok: true, status: 'configured' } };
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'read-setup-mounted-rows', mountNonce: 'read-setup-mounted-rows' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => {
        const hostApi = context.hostApi;
        const watchResource: PluginUiHostApi['watchResource'] = async (...args) => {
          const canRead = configured;
          const handle = await hostApi.watchResource(...args);
          if (!canRead && args[0] === DATABASE_CONNECTION_RESOURCE_ID_V1) staleSubscriptions.add(handle.subscriptionId);
          return handle;
        };
        return <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)}
          presentationHost={{
            renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
            renderActionControl: ({ control: bound, presentation }) => <Button title={presentation.title}
              disabled={!bound || presentation.disabled} onPress={() => control.press(presentation.title)} />,
          }}>
          {renderPage({ ...context, hostApi: { ...hostApi, watchResource } })}
        </PluginUiHostPresentationScope>;
      },
      subPath: encodeWorkbenchSubPath({ mode: 'data', relation: invoices }, target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...resources,
        actionControl: control.handler,
        async executeAction(request) {
          const subscriptionId = (request.input as { subscriptionId?: string }).subscriptionId;
          if (request.action === rows && (!subscriptionId || staleSubscriptions.has(subscriptionId))) {
            return { ok: false, status: 'failed', code: 'read_role_setup_required' };
          }
          if (request.action === rows) await allowRows.promise;
          return daemon(request);
        },
      },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Create read-only login' }));
      expect(configured).toBe(true);
      expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
      allowRows.resolve();
      await fixture.findByRole('button', { name: '48212' });
    } finally {
      allowRows.resolve();
      await fixture.dispose();
    }
  });

  it.each([
    ['postgresql', 'PostgreSQL', 'applied', 'direct'],
    ['mysql', 'MySQL', 'applied', 'direct'],
    ['postgresql', 'PostgreSQL', 'recoverable binding failure', 'direct'],
    ['postgresql', 'PostgreSQL', 'binding failure without a secret', 'direct'],
    ['postgresql', 'PostgreSQL', 'recoverable binding failure', 'browser approval'],
    ['mysql', 'MySQL', 'binding failure without a secret', 'browser approval'],
    ['postgresql', 'PostgreSQL', 'binding failure without a selection', 'direct'],
    ['postgresql', 'PostgreSQL', 'wrapped recoverable binding failure', 'direct'],
  ] as const)('identifies Railway %s (%s) through setup and %s settlement (%s)',
    async (engine, engineName, outcome, approval) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
        targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.railway-data', contributionId: engine },
        platformProjectId: 'project', branchId: 'branch', database: 'railway' } as const;
    const connected = { ...descriptor, target, engine, label: 'Billing',
      origin: { label: 'Railway', environmentName: 'Orders API Production', environment: 'production' as const } };
    // The identity line uses the saved label followed by the rail's facts.
    const identity = `Billing · ${engineName} · Orders API Production`;
    const openSurface = vi.fn<PluginUiHostApi['openSurface']>().mockResolvedValue(undefined);
    await openWorkbenchPage({ openSurface }, connected);
    const [, , options] = openSurface.mock.calls[0]!;
    const { serverId, machineId, installationId } = connected.placement;
    const prefix = `~run-on/${serverId}/${machineId}/${installationId}/`;
    expect(options?.subPath).toEqual(expect.stringContaining(prefix));
    const subPath = options?.subPath?.slice(prefix.length);
    const content = JSON.stringify({ descriptor: connected, ownWriteRevision: 0, relationRevisions: [] });
    const digest = `sha256:${computeSha256HexDigest(content)}`;
    const create = databaseActionLocalIdV1(DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1);
    const attach = databaseActionLocalIdV1(DATABASE_READ_ACCESS_ATTACH_ACTION_ID_V1);
    const savedSecretRef = formatSharedSavedSecretRefV1('billing-reader');
    const resourceRevision = 3;
    const attachTitle = 'Use existing read-only login';
    const hasRecoverySelection = outcome === 'recoverable binding failure' || outcome === 'wrapped recoverable binding failure';
    const bindingFailureMessage = outcome !== 'binding failure without a secret'
      ? 'The database login and its Saved Secret were created, but binding it did not complete. Use the existing read-only login to finish.'
      : 'The database login was created, but its Saved Secret was not saved.';
    let configured = false;
    let approvedFailureRecorded = false;
    const daemon = daemonAnswers([connected]);
    const execute = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async ({ action, input }) => {
      if (action === attach) {
        expect(input).toEqual({ target, savedSecretRef, resourceRevision });
        configured = true;
        return { ok: true, result: { ok: true, status: 'configured' } };
      }
      expect(input).toEqual({ target, mode: 'apply' });
      if (outcome !== 'applied') {
        const failure = { ok: false as const, errorCode: 'database_read_role_binding_failed', error: bindingFailureMessage,
          effectAttempted: true, details: { role: 'happier_read',
            ...(hasRecoverySelection ? { savedSecretRef, resourceRevision } : {}) },
          failureCause: { phase: 'deployment.bindings.prepare.destination', errorClass: 'Error' as const,
            errorCode: 'deployment_conflict', httpStatus: null } };
        const contributedFailure = projectContributedActionFailure({
          errorCode: failure.errorCode, error: failure.error, data: {
            effectAttempted: failure.effectAttempted, failureCause: failure.failureCause, details: failure.details,
          },
        });
        if (approval === 'direct') {
          return PluginUiActionControlExecutionV1Schema.parse(projectNativeJsonValueForTransport(contributedFailure));
        }
        // In-memory required-E2EE Artifact storage and a remote database refusal.
        // Consent, encryption, settlement and recorded-result reading use production owners.
        const dataKey = new Uint8Array(32).fill(23);
        let ciphertext = encryptWithDataKey(TargetActionApprovalRequestV1Schema.parse({
          v: 1, kind: 'plugin_target_action', status: 'open', createdAtMs: 1, updatedAtMs: 1,
          createdBy: { surface: 'system' }, requestedSurface: 'api', qualifiedActionId: DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1,
          input, secretInputPaths: [], replayPlacement: { serverId, machineId },
          executionOriginV1: {
            v: 1, authority: 'account_automation', surface: 'api', caller: { kind: 'host' },
            serverId, machineId, accountId: 'owner', principalId: 'principal',
            credentialId: 'credential', actionId: 'action.invoke', requestId: 'database-apply',
          },
          sourceCustody: { kind: 'bundled_first_party', packagedRuntime: {
            kind: 'source_declaration', packageName: '@happier-dev/plugins-database-workbench',
          } },
          policyFingerprint: 'a'.repeat(64), subjectFingerprint: 'b'.repeat(64), summary: 'Create read-only login',
        }), dataKey);
        const read = async () => {
          const opened = decryptWithDataKeyResult(ciphertext, dataKey);
          if (opened.status !== 'authenticated') throw new Error('Could not open the approval Artifact');
          return TargetActionApprovalRequestV1Schema.parse(opened.value);
        };
        const decide = createTargetActionApprovalDecision({
          now: () => 2,
          read,
          update: async ({ request }) => {
            const admitted = admitTargetActionApprovalTransition(await read(), request);
            if (admitted.ok) ciphertext = encryptWithDataKey(request, dataKey);
            return admitted;
          },
          executeApproved: async ({ request, persist, nextTimestamp }) => {
            const executing = { ...request, status: 'executing' as const, updatedAtMs: nextTimestamp(request) };
            expect(await persist(executing)).toBeNull();
            return settleTargetActionExecution({ request: executing, result: contributedFailure, persist,
              operationCredentialUses: [], executedAtMs: nextTimestamp(executing) });
          },
        });
        expect(await decide({ artifactId: 'database-apply', decision: 'approve',
          context: { surface: 'ui', authority: 'present_user', runtimeAccountId: 'owner' },
        })).toMatchObject({ ok: false, errorCode: failure.errorCode });
        const receipt = await read();
        expect(receipt.execution?.details).toEqual(outcome === 'recoverable binding failure'
          ? { savedSecretRef, resourceRevision } : undefined);
        approvedFailureRecorded = receipt.status === 'failed' && receipt.decision?.authority === 'present_user';
        const recorded = buildActionExecuteResultFromRecordedApprovalExecution(receipt);
        if (!recorded || recorded.ok) throw new Error('Expected an approved database Apply failure receipt');
        return PluginUiActionControlExecutionV1Schema.parse(projectNativeJsonValueForTransport(recorded));
      }
      configured = true;
      return { ok: true, result: { ok: true, status: 'configured' } };
    });
    const control = createPluginUiActionControlTestHost(execute);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'managed-read-setup', mountNonce: 'managed-read-setup' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: ({ code }) => <span>{code}</span>,
          renderIcon: () => null,
          renderMarkdown: () => null,
          renderPopover: () => null,
          ...(outcome === 'applied' ? {} : {
            renderSavedSecretChoiceList: ({ selectedRef }: { selectedRef: string | null }) =>
              <span>{selectedRef === savedSecretRef ? 'Saved read-only URL selected' : 'Choose a saved URL'}</span>,
          }),
          renderActionControl: ({ control: bound, presentation }) =>
            <Button title={presentation.title} disabled={!bound || presentation.disabled}
              onPress={() => control.press(presentation.title)} />,
        }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async watchResource() {
          if (!configured) throw new PluginError({ code: 'read_role_setup_required' });
          return { digest };
        },
        async readResource() { return { contentType: 'application/json', digest, bytes: new TextEncoder().encode(content) }; },
        executeAction: daemon,
        actionControl: control.handler,
      },
    });
    try {
      await settle(20);
      if (outcome === 'applied') {
        expect(document.body.textContent).toContain(identity);
        await fixture.press(await fixture.getByRole('button', { name: attachTitle }));
        expect(await fixture.getByText('Saved secrets are unavailable on this host.')).toBeTruthy();
        await fixture.press(await fixture.getByRole('button', { name: 'Back to setup options' }));
      }
      await fixture.press(await fixture.getByRole('button', { name: 'Create read-only login' }));
      await settle(20);
      // One press creates the login: the page never asks a second time.
      expect(execute.mock.calls.map(([{ action, input }]) => ({ action, input })))
        .toEqual([{ action: create, input: { target, mode: 'apply' } }]);
      expect(daemon.mock.calls.map(([request]) => request.action)).not.toContain(create);
      if (outcome !== 'applied') {
        expect(configured).toBe(false);
        expect(execute.mock.calls.map(([{ action }]) => action)).toEqual([create]);
        if (approval === 'browser approval') {
          await execute.mock.results[0]?.value;
          expect(approvedFailureRecorded).toBe(true);
        }
        if (!hasRecoverySelection) {
          expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
          expect(document.body.textContent).not.toContain('its Saved Secret were created');
          await fixture.press(await fixture.getByRole('button', { name: attachTitle }));
          expect(await fixture.getByText('Choose a saved URL')).toBeTruthy();
          expect(execute.mock.calls).toHaveLength(1);
          return;
        }
        expect(document.body.textContent).toContain('could not finish setting it up');
        expect(await fixture.getByRole('button', { name: 'Details' })).toBeTruthy();
        expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
        expect(await fixture.getAllByRole('button', { name: attachTitle })).toHaveLength(1);
        await fixture.press(await fixture.getByRole('button', { name: attachTitle }));
        expect(await fixture.getByText('Saved read-only URL selected')).toBeTruthy();
        expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
        expect(execute.mock.calls).toHaveLength(1);
        await fixture.press(await fixture.getByRole('button', { name: 'Use this login' }));
        await settle(20);
        expect(execute.mock.calls.map(([{ action }]) => action)).toEqual([create, attach]);
      }
      expect(configured).toBe(true);
      expect(await fixture.findByRole('button', { name: 'invoices' })).toBeTruthy();
      expect(daemon.mock.calls.map(([request]) => request.action))
        .not.toContain(databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1));
    } finally { await fixture.dispose(); }
  });

  it('tells a person who may not set up read-only access whom to ask', async () => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
        targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.railway-data', contributionId: 'postgresql' },
        platformProjectId: 'project', branchId: 'branch', database: 'billing_dev' } as const;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-read-setup-manager', mountNonce: 'page-read-setup-manager' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        renderActionControl: () => null,
        databaseWorkbench: { activityResource: () => { throw new Error('unused'); }, lastLook: () => { throw new Error('Unexpected Last Look demand'); },
          renderReadAccessSetup: ({ askManager }) => askManager } }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(),
        async watchResource() { throw new PluginError({ code: 'read_role_setup_required' }); } },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('Ask an Environment manager to set up read-only access.')).toBeTruthy();
      expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
      expect(await fixture.queryByRole('button', { name: 'Use existing read-only login' })).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it.each(['refused', 'unexpected'] as const)('shows the %s signed Create result without opening the database', async (outcome) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
        targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.railway-data', contributionId: 'postgresql' },
        platformProjectId: 'project', branchId: 'branch', database: 'billing_dev' } as const;
    const create = databaseActionLocalIdV1(DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1);
    const daemon = daemonAnswers([{ ...descriptor, target }]);
    const code = 'database_editing_off';
    const reason = 'Database editing is off for this Environment.';
    const nextStep = 'Ask an Environment manager to turn it on.';
    const presentActionFailure = vi.fn<NonNullable<PluginUiTestkitHostHandlers['presentActionFailure']>>(async ({ failure }) => {
      expect(failure.errorCode).toBe(code);
      return { reason, nextStep, technicalDetails: [{ key: 'code', label: 'Code', value: code }] };
    });
    let editingOff = outcome === 'refused';
    const execute = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => {
      if (editingOff) return { ok: false, errorCode: code, error: code };
      return { ok: true, result: outcome === 'refused' ? { ok: true, status: 'configured' } : null };
    });
    const control = createPluginUiActionControlTestHost(execute);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'managed-read-unverified', mountNonce: 'managed-read-unverified' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null,
          renderIcon: () => null,
          renderMarkdown: () => null,
          renderPopover: () => null,
          renderActionControl: ({ control: bound, presentation }) =>
            <Button title={presentation.title} disabled={!bound || presentation.disabled}
              onPress={() => control.press(presentation.title)} />,
          databaseWorkbench: {
            activityResource: () => { throw new Error('Unexpected Activity demand'); },
            lastLook: () => { throw new Error('Unexpected Last Look demand'); },
            // The host's Environment wake, delivered when a manager turns editing on.
            renderEnvironmentAccessObserver: ({ target: observed, onChanged }) => {
              expect(observed).toEqual(target);
              return <Button title="Environment changed" onPress={onChanged} />;
            },
          },
        }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async watchResource() { throw new PluginError({ code: 'read_role_setup_required' }); },
        executeAction: daemon,
        actionControl: control.handler,
        presentActionFailure,
      },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Create read-only login' }));
      await settle(20);
      expect(execute.mock.calls.map(([{ action, input }]) => ({ action, input })))
        .toEqual([{ action: create, input: { target, mode: 'apply' } }]);
      if (outcome === 'refused') {
        expect(document.body.textContent).toContain(reason);
        expect(await fixture.getByText(nextStep)).toBeTruthy();
        // Editing off is the Environment's policy: a refusal line without a failure's diagnostic disclosure.
        expect(await fixture.queryByRole('button', { name: 'Details' })).toBeUndefined();
        expect(document.body.textContent).not.toContain('Something went wrong');
        expect((await fixture.getByRole('button', { name: 'Use existing read-only login' })).state?.disabled).not.toBe(true);
        // Editing off forbids creating a login, so Create is not offered while the refusal stands.
        expect(await fixture.queryByRole('button', { name: 'Create read-only login' })).toBeUndefined();
        editingOff = false;
        await fixture.press(await fixture.getByRole('button', { name: 'Environment changed' }));
        await settle(5);
        await fixture.press(await fixture.getByRole('button', { name: 'Create read-only login' }));
        await settle(20);
        expect(execute.mock.calls).toHaveLength(2);
        expect(execute.mock.calls[1]?.[0]).toMatchObject({ action: create, input: { target, mode: 'apply' } });
        return;
      } else {
        expect(await fixture.getByText('Could not verify the setup result.')).toBeTruthy();
        expect(presentActionFailure).not.toHaveBeenCalled();
      }
      expect(await fixture.getByRole('button', { name: 'Use existing read-only login' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each(['write_connection_setup_required', 'write_role_setup_required', 'database_unmapped_refusal'] as const)(
    'leads read setup refused with %s through the host write setup, then Create again', async (code) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
        targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.railway-data', contributionId: 'postgresql' },
        platformProjectId: 'project', branchId: 'branch', database: 'billing_dev' } as const;
    const create = databaseActionLocalIdV1(DATABASE_READ_ACCESS_CREATE_ACTION_ID_V1);
    const writeSetup = code !== 'database_unmapped_refusal';
    let configured = false;
    let refusal = code;
    const execute = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => configured
      ? { ok: true as const, result: { ok: true, status: 'configured' } }
      : { ok: false as const, errorCode: refusal, error: refusal });
    const control = createPluginUiActionControlTestHost(execute);
    const renderWriteSetup = vi.fn((input: { onConfigured(): void }) =>
      <Button title="Set up database writes" onPress={() => { configured = true; input.onConfigured(); }} />);
    const presentActionFailure = vi.fn<NonNullable<PluginUiTestkitHostHandlers['presentActionFailure']>>(async () =>
      ({ reason: 'Something went wrong', nextStep: null, technicalDetails: [] }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `read-setup-${code}`, mountNonce: `read-setup-${code}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
          databaseWorkbench: {
            activityResource: () => { throw new Error('Unexpected Activity demand'); },
            lastLook: () => { throw new Error('Unexpected Last Look demand'); },
            renderWriteSetup,
          },
        }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target, { engine: 'postgresql', label: 'Billing Postgres', origin: 'Billing staging' }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async watchResource() { throw new PluginError({ code: 'read_role_setup_required' }); },
        executeAction: daemonAnswers([{ ...descriptor, target }]),
        actionControl: control.handler,
        presentActionFailure,
      },
    });
    try {
      await settle(20);
      // The identity line leads with the label the open carried, not the database's address name.
      expect(document.body.textContent).toContain('Billing Postgres · ');
      expect(document.body.textContent).not.toContain('billing_dev');
      await act(async () => control.press('Create read-only login'));
      await settle(20);
      expect(execute.mock.calls.map(([{ action, input }]) => ({ action, input })))
        .toEqual([{ action: create, input: { target, mode: 'apply' } }]);
      if (!writeSetup) {
        // A code no owner names keeps the generic failure presentation.
        expect(renderWriteSetup).not.toHaveBeenCalled();
        expect(presentActionFailure).toHaveBeenCalled();
        expect(document.body.textContent).toContain('Something went wrong');
        return;
      }
      expect(renderWriteSetup).toHaveBeenLastCalledWith({ target, code, onConfigured: expect.any(Function) });
      expect(document.body.textContent).not.toContain('Something went wrong');
      // While the setup stands it is the way forward; Create would refuse again, so it is not the filled control.
      expect(control.presentation('Create read-only login')?.variant).toBe('secondary');
      const firstSetup = renderWriteSetup.mock.lastCall?.[0];
      if (!firstSetup) throw new Error('Expected the host write setup for the first refusal');
      refusal = code === 'write_connection_setup_required' ? 'write_role_setup_required' : 'write_connection_setup_required';
      await act(async () => control.press('Create read-only login'));
      await settle(20);
      expect(execute).toHaveBeenCalledTimes(2);
      expect(renderWriteSetup).toHaveBeenLastCalledWith({ target, code: refusal, onConfigured: expect.any(Function) });
      await act(async () => firstSetup.onConfigured());
      expect(control.presentation('Create read-only login')?.variant).toBe('secondary');
      await fixture.press(await fixture.getByRole('button', { name: 'Set up database writes' }));
      await settle(5);
      expect(control.presentation('Create read-only login')?.variant).toBe('primary');
      await act(async () => control.press('Create read-only login'));
      await settle(20);
      expect(execute).toHaveBeenCalledTimes(3);
      expect(execute.mock.calls[2]?.[0]).toMatchObject({ action: create, input: { target, mode: 'apply' } });
    } finally { await fixture.dispose(); }
  });

  it('leads to the provider page a refused read-only login names', async () => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
        targetLinkId: 'link', contribution: { pluginId: 'happier.deploy.railway-data', contributionId: 'postgresql' },
        platformProjectId: 'project', branchId: 'branch', database: 'billing_dev' } as const;
    const url = 'https://railway.com/project/project/service/database?environmentId=branch';
    const code = 'database_public_networking_required';
    // The refusal crosses the daemon's own failure projection, as a provider's PluginError does.
    const control = createPluginUiActionControlTestHost(async () => PluginUiActionControlExecutionV1Schema.parse(
      projectNativeJsonValueForTransport(projectContributedActionFailure({ errorCode: code, error: 'Turn on Public Networking.',
        data: { remediation: { kind: 'openUrl', url } } }))));
    const openExternalLink = vi.fn(async () => undefined);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'read-setup-provider-page', mountNonce: 'read-setup-provider-page' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{ renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      subPath: encodeWorkbenchRootSubPath(target),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async watchResource() { throw new PluginError({ code: 'read_role_setup_required' }); },
        executeAction: daemonAnswers([{ ...descriptor, target }]),
        actionControl: control.handler,
        openExternalLink,
      },
    });
    try {
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Open provider page' })).toBeUndefined();
      await act(async () => control.press('Create read-only login'));
      await settle(20);
      expect(document.body.textContent).toContain('Turn on Public Networking.');
      await fixture.press(await fixture.getByRole('button', { name: 'Open provider page' }));
      expect(openExternalLink.mock.calls.map(call => JSON.stringify(call)).join()).toContain(url);
    } finally { await fixture.dispose(); }
  });

  it('opens the Overview directory as the selected page detail', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-overview', mountNonce: 'page-overview' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('~48K rows · 31 MB')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('keeps the Team connection’s shared Saved Secret and links to the retained reference on Remove', async () => {
    const target = { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'shared-url' };
    const shown = { ...descriptor, target };
    const ref = 'happier:shared-secret:v1:reporting-login';
    const openResource = vi.fn<NonNullable<NonNullable<Parameters<typeof createPluginUiTestkit>[0]['handlers']>['openResource']>>();
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => ({ ok: true, result: { ok: true } }));
    const control = createPluginUiActionControlTestHost(write);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-forget-team', mountNonce: 'page-forget-team' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: shown }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(shown), executeAction: async request => {
        if (request.action === DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1) return { sharedSecretRef: ref };
        return daemonAnswers([shown])(request);
      }, actionControl: control.handler, openResource, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Remove connection' }));
      expect(await fixture.getByText('Its Saved Secret stays in Saved Secrets.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Open Saved Secret' }));
      expect(openResource).toHaveBeenCalledExactlyOnceWith({ resource: { kind: 'saved_secret', ref }, signal: expect.any(AbortSignal) });
      await act(async () => control.press('Remove connection'));
      await settle();
      expect(write.mock.calls.map(([request]) => request.action)).toEqual([databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1)]);
      expect(await fixture.getByText('billing_dev is no longer connected')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('lets the owner stop sharing or remove a connection whose login is refused', async () => {
    const target = { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'refused-url' };
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => ({ ok: true, result: { ok: true } }));
    const control = createPluginUiActionControlTestHost(write);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-refused-login', mountNonce: 'page-refused-login' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      subPath: encodeWorkbenchRootSubPath(target, { engine: 'postgresql', label: 'billing_dev', origin: 'connection' }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), watchResource: async () => {
        throw new PluginError({ code: 'database_engine_error', message: 'password authentication failed' });
      }, executeAction: async request => request.action === DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1
        ? { sharedSecretRef: 'happier:shared-secret:v1:refused' } : daemonAnswers([descriptor])(request),
      actionControl: control.handler, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await fixture.findByRole('button', { name: 'Try again' });
      expect(await fixture.queryByRole('button', { name: 'Share with Team' })).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Remove connection' }));
      await act(async () => control.press('Remove connection'));
      await settle();
      expect(write.mock.calls.map(([request]) => request.action)).toEqual([databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1)]);
      expect(await fixture.getByText('billing_dev is no longer connected')).toBeTruthy();
      expect(await fixture.queryByRole('button', { name: 'Try again' })).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it('shares read-only by default, keeps the full-login path, and leads Unshare and Remove to retiring the Team login', async () => {
    const target = { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'team-url' };
    const ref = { ownerAccountId: target.ownerAccountId, connectionId: target.connectionId };
    const shown = { ...descriptor, target };
    const teamLogin = 'happier:shared-secret:v1:team-read-login';
    let shared = false;
    let leftLogin = false;
    const openResource = vi.fn<NonNullable<NonNullable<Parameters<typeof createPluginUiTestkit>[0]['handlers']>['openResource']>>();
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
      shared = request.action !== DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1;
      return shared ? { ok: true, result: { ok: true } }
        : { ok: true, result: { ok: true, sharedSecretRef: teamLogin, teamLogin: { status: 'disabled' } } };
    });
    const control = createPluginUiActionControlTestHost(write);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-team-read-only', mountNonce: 'page-team-read-only' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: shown }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(shown), executeAction: async request => {
        if (request.action === DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1) return {
          engine: 'postgresql', secretId: 'owner-url', teamIds: shared ? ['analytics'] : [], ...(shared || leftLogin ? { teamReadSecretRef: teamLogin } : {}),
        };
        if (request.action === TEAM_LIST_ACTION_ID_V1) return TeamsPageV1Schema.parse({ items: [['analytics', 'Analytics'], ['support', 'Support']].map(([id, name]) => ({ id, name, description: null, logo: null,
          archivedAt: null, recovery: null, viewerRole: 'member', counts: null,
          policy: { v: 1, sessionCreationPolicy: 'private_default', externalSharingPolicy: 'allowed', defaultSessionHistoryAccess: 'from_membership',
            admissionMode: 'invite_only', authenticationPolicy: null, authenticationPolicyStatus: 'available' },
          capabilities: { ...NO_TEAM_CAPABILITIES_V1, viewTeam: true },
          admission: { historyChoice: { admin: 'choice', member: 'choice', guest: 'hidden' } } })), nextCursor: null }) as never;
        if (request.action === 'secrets.list') return { secrets: [{ secretId: 'owner-url', name: 'Reporting', kind: 'other', updatedAt: 4 }] };
        return daemonAnswers([shown])(request);
      }, actionControl: control.handler, openResource, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Share with Team' }));
      await settle();
      expect(control.presentation('Share with Team')).toMatchObject({ disabled: true });
      // Nothing is shared yet, so there is nothing to stop.
      expect(await fixture.queryByRole('button', { name: 'Stop sharing with Team' })).toBeUndefined();
      // The Team is chosen by its name; nobody knows its id.
      await fixture.press(await fixture.getByRole('button', { name: 'Team' }));
      await settle();
      await act(async () => fixture.press(await fixture.getByRole('menuitemradio', { name: 'Analytics' })));
      await settle();
      await act(async () => control.press('Share with Team'));
      await settle();
      expect(write.mock.calls.map(([request]) => [request.action, request.input])).toEqual([[DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1, {
        target: ref, id: DATABASE_CONNECTION_SHARED_SECRET_ID, purpose: DATABASE_CONNECTION_SHARED_SECRET_PURPOSE, audience: { teamGrants: ['analytics'] },
      }]]);
      // Remove names the Team login it leaves behind so the owner can retire it.
      await fixture.press(await fixture.getByRole('button', { name: 'Remove connection' }));
      expect(await fixture.getByText('Delete the Team’s read-only login in Saved Secrets to retire it.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Share with Team' }));
      await settle();
      // A shared connection says with whom. Another Team can join them; it reads with the same login.
      expect(await fixture.getByText('Shared with Analytics')).toBeTruthy();
      expect(await fixture.queryByRole('radio', { name: 'A read-only login, The database makes a new one that can only read, also tables your login creates later.' })).toBeUndefined();
      await fixture.press(await fixture.getByRole('button', { name: 'Team' }));
      await settle();
      expect(await fixture.queryByRole('menuitemradio', { name: 'Analytics' })).toBeUndefined();
      await act(async () => fixture.press(await fixture.getByRole('menuitemradio', { name: 'Support' })));
      await settle();
      await act(async () => control.press('Share with Team'));
      await settle();
      expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ action: DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1,
        input: { audience: { teamGrants: ['analytics', 'support'] } } });
      await fixture.press(await fixture.getByRole('button', { name: 'Share with Team' }));
      await settle();
      await act(async () => control.press('Stop sharing with Team'));
      await settle();
      expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ action: DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1, input: { target: ref } });
      expect(await fixture.getByText('Delete the Team’s read-only login in Saved Secrets to retire it.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Open Saved Secret' }));
      expect(openResource).toHaveBeenCalledExactlyOnceWith({ resource: { kind: 'saved_secret', ref: teamLogin }, signal: expect.any(AbortSignal) });
      // A login that could not be turned off goes to nobody else: the form only offers to stop sharing again.
      leftLogin = true;
      await fixture.press(await fixture.getByRole('button', { name: 'Share with Team' }));
      await settle();
      expect(await fixture.getByText('The Team’s read-only login still works in the database. Stop sharing again once the database is reachable and your login may change roles.')).toBeTruthy();
      expect(await fixture.queryByRole('button', { name: 'Team' })).toBeUndefined();
      expect(control.presentation('Stop sharing with Team')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));
      leftLogin = false;
      // The owner's own login is the other choice, once the read-only share has ended.
      await fixture.press(await fixture.getByRole('button', { name: 'Share with Team' }));
      await fixture.press(await fixture.getByRole('radio', { name: 'My own login, The Team can only look here, but holds your login and keeps it after you stop sharing.' }));
      await settle();
      await act(async () => control.press('Share with Team'));
      await settle();
      expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ action: DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1, input: { audience: { teamGrants: ['support'] } } });
    } finally { await fixture.dispose(); }
  });

  it('says after Remove that a Team login still works and what ends it in the database', async () => {
    const shown = { ...descriptor, target: { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'team-url' } };
    const teamLogin = 'happier:shared-secret:v1:team-read-login';
    const statement = 'ALTER ROLE "happier_reader" NOLOGIN';
    const control = createPluginUiActionControlTestHost(async () => ({ ok: true, result: { ok: true, sharedSecretRef: teamLogin,
      teamLogin: { status: 'not_disabled', code: 'database_team_login_not_disabled', statement } } }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-team-remove', mountNonce: 'page-team-remove' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: ({ code }) => <span>{code}</span>, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        renderActionControl: ({ presentation }) => <Button title={presentation.title} onPress={() => control.press(presentation.title)} />,
      }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: shown }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(shown), executeAction: async request => {
        if (request.action === DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1) return {
          engine: 'postgresql', secretId: 'owner-url', teamIds: [], teamReadSecretRef: teamLogin };
        if (request.action === 'secrets.list') return { secrets: [{ secretId: 'owner-url', name: 'Reporting', kind: 'other', updatedAt: 4 }] };
        return daemonAnswers([shown])(request);
      }, actionControl: control.handler, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Remove connection' }));
      await settle();
      await act(async () => control.press('Remove connection'));
      await settle();
      const sheet = document.querySelector('[data-testid="database-forget"]')?.textContent;
      expect(sheet).toContain('The connection is removed, but the Team’s read-only login still works in the database.');
      expect(sheet).toContain(statement);
      // The connection is gone, so it can't stop sharing again.
      expect(sheet).not.toContain('Stop sharing again');
      // Deleting the Saved Secret alone doesn't end the login in the database.
      expect(sheet).not.toContain('to retire it');
    } finally { await fixture.dispose(); }
  });

  it.each(['private', 'private with secret deletion', 'service'] as const)('removes a %s database with a separate opt-in for Saved Secret deletion', async kind => {
    const forget = databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1);
    const shown = kind !== 'service'
      ? { ...descriptor, target: { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'saved-url' } }
      : descriptor;
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
      if (request.action === 'secrets.delete') {
        expect(request.input).toEqual({ secretId: 'saved-url', expectedUpdatedAt: 4 });
        return { ok: true, result: { deleted: true } };
      }
      expect(request.action).toEqual(forget);
      expect(request.input).toEqual({ target: shown.target });
      return { ok: true, result: { ok: true } };
    });
    const control = createPluginUiActionControlTestHost(write);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `page-forget-${kind}`, mountNonce: `page-forget-${kind}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: shown }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(shown), executeAction: async request => {
        if (request.action === DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1) return { secretId: 'saved-url' };
        if (request.action === 'secrets.list') return { secrets: [{ secretId: 'saved-url', name: 'Reporting', kind: 'other', updatedAt: 4 }] };
        return daemonAnswers([shown])(request);
      }, actionControl: control.handler,
        replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      if (kind === 'service') {
        expect(control.presentation('Remove connection')).toBeUndefined();
        return;
      }
      await fixture.press(await fixture.getByRole('button', { name: 'Remove connection' }));
      // The question opens in a sheet of its own, not below the page's other buttons.
      expect(document.querySelector('[data-testid="database-forget"]')?.textContent).toContain('Also delete saved secret Reporting');
      const option = await fixture.getByRole('checkbox', { name: 'Also delete saved secret Reporting' });
      expect(option.state?.checked).toBe(false);
      if (kind === 'private with secret deletion') await fixture.press(option);
      await act(async () => control.press('Remove connection'));
      await settle();
      expect(write.mock.calls.map(([request]) => request.action)).toEqual([forget]);
      if (kind === 'private with secret deletion') {
        await act(async () => control.press('Delete Reporting'));
        await settle();
        expect(write.mock.calls.map(([request]) => request.action)).toEqual([forget, 'secrets.delete']);
      }
      expect(await fixture.getByText('billing_dev is no longer connected')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('heads the Overview with where the database is, not the engine the rail already says', async () => {
    const located = { ...descriptor, endpointLabel: 'localhost:5432' };
    const executeAction = daemonAnswers([located]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-overview-facts', mountNonce: 'page-overview-facts' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: located }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      // The header says where it is; the found-it row repeats the address under the variable that named it.
      expect(document.body.textContent?.split('localhost:5432')).toHaveLength(3);
      // Where it was found and who may change it read beside the facts (lab dbFind-overview).
      expect(await fixture.getByText('Where Happier found it')).toBeTruthy();
      expect(await fixture.getByText('DATABASE_URL in web')).toBeTruthy();
      expect(await fixture.getByText('Editing from Happier')).toBeTruthy();
      // The section promises agents only when it can say their level (review D-2c); before any access read it doesn't.
      expect(await fixture.getByText('Who can change data here.')).toBeTruthy();
      expect(executeAction.mock.calls.filter(([call]) =>
        call.action === databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1))).toHaveLength(0);
    } finally { await fixture.dispose(); }
  });

  it.each(['overview', 'insights'] as const)('shares held statement and Activity reads starting from %s', async initialPlace => {
    const basis = { bindingKey: 'binding', databaseIdentity: 'billing_dev', selectionKey: 'overview' };
    const retainAutoRefresh = vi.fn<(demand: { intervalMs: number; refreshOnRetain?: boolean }) => void>();
    const presentationHost: PluginUiPresentationHost = {
      renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
      databaseWorkbench: {
        useActivityRefreshIntervalMs: () => 5_000,
        activityResource: source => {
          let snapshot = { value: null as Awaited<ReturnType<typeof source.read>> | null, loading: true, error: null };
          const listeners = new Set<() => void>();
          const refresh = async () => {
            const value = await source.read({ signal: new AbortController().signal });
            snapshot = { value, loading: false, error: null };
            for (const listener of listeners) listener();
          };
          return {
            getSnapshot: () => snapshot,
            subscribe: listener => {
              listeners.add(listener);
              return () => { listeners.delete(listener); };
            },
            retainAutoRefresh: demand => {
              retainAutoRefresh(demand);
              if (demand.refreshOnRetain !== false) void refresh();
              return () => {};
            },
            refresh, invalidate: () => {}, dispose: () => {},
          };
        },
        lastLook: () => ({
          observe: () => ({ comparison: { status: 'unavailable', reason: 'previous_sample_required' }, persistenceError: null }),
        }),
      },
    };
    const answers = daemonAnswers([descriptor]);
    const executeAction = vi.fn(async (input: PluginUiTestkitExecuteActionInput) => {
      if (input.action !== databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)) return answers(input);
      const group = (input.input as { request?: { group?: string } }).request?.group;
      return projectNativeJsonValueForTransport({
        ok: true,
        operation: 'stats.read',
        observation: group === 'size'
          ? { v: 1, observedAtMs: 1, engineId: 'postgresql', scope: { database: 'billing_dev' }, intervalBasis: basis,
              status: 'available', group: 'size', coverage: { status: 'complete' }, completeness: { complete: true },
              data: { bytes: '412000000', measurement: 'database_bytes' } }
          : group === 'activity'
            ? { v: 1, observedAtMs: 1, engineId: 'postgresql', scope: { database: 'billing_dev' }, intervalBasis: basis,
                status: 'available', group: 'activity', coverage: { status: 'complete' },
                completeness: { complete: false, reason: 'page', continuation: { kind: 'stats', offset: WORKBENCH_DISPLAY_PAGE_ROWS } },
                data: Array.from({ length: WORKBENCH_DISPLAY_PAGE_ROWS }, (_, index) => ({
                  key: `idle-${index}`, state: 'idle', blockingKeys: [],
                })) }
            : { v: 1, observedAtMs: 1, engineId: 'postgresql', scope: { database: 'billing_dev' }, intervalBasis: basis,
              status: 'unavailable', group: group ?? 'statements', reason: 'extension_missing' },
      });
    });
    let active = true;
    const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-overview-tiles', mountNonce: 'page-overview-tiles' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={presentationHost}>
          <HappierPageChromeProvider chrome={{ showsBack: true, showsTitle: true }}>
            {renderPage({ ...context, activity: { active } })}
          </HappierPageChromeProvider>
        </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: initialPlace,
      surfaceContext,
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      if (initialPlace === 'insights') {
        const statementReads = () => executeAction.mock.calls.filter(([call]) =>
          call.action === databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)
          && (call.input as { request?: { group?: string } }).request?.group === 'statements');
        expect(statementReads()).toHaveLength(1);
        await fixture.updatePageLocation('overview');
        await fixture.findByRole('group', { name: 'Statement statistics: Off, Needs pg_stat_statements' });
        expect(statementReads()).toHaveLength(1);
        return;
      }
      expect(await fixture.getByRole('group', { name: 'Size: 412 MB' })).toBeTruthy();
      expect(await fixture.getByRole('group', { name: 'Statement statistics: Off, Needs pg_stat_statements' })).toBeTruthy();
      expect(retainAutoRefresh.mock.calls).toEqual([[{ intervalMs: 0 }]]);
      const sampleName = `Other connections sampled: ${WORKBENCH_DISPLAY_PAGE_ROWS}, ${WORKBENCH_DISPLAY_PAGE_ROWS} idle`;
      expect(await fixture.getByRole('group', { name: sampleName })).toBeTruthy();
      const statementSample = executeAction.mock.calls.map(([call]) => call.input)
        .find(input => typeof input === 'object' && input !== null && 'request' in input
          && typeof input.request === 'object' && input.request !== null && 'group' in input.request
          && input.request.group === 'statements');
      const activityReads = () => executeAction.mock.calls.filter(([call]) =>
        call.action === databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)
        && (call.input as { request?: { group?: string } }).request?.group === 'activity');
      expect(activityReads()).toHaveLength(1);
      active = false;
      await act(async () => { await fixture.updateSurface(surfaceContext); });
      active = true;
      await act(async () => { await fixture.updateSurface(surfaceContext); });
      expect(activityReads()).toHaveLength(1);
      expect(await fixture.getByRole('group', { name: sampleName })).toBeTruthy();
      expect(statementSample).toMatchObject({ request: { selection: { page: { rows: WORKBENCH_DISPLAY_PAGE_ROWS } } } });
      await fixture.updatePageLocation('insights');
      await settle();
      // Opening Insights shows Overview's sample at once and reads the current one once.
      expect(executeAction.mock.calls.filter(([call]) =>
        call.action === databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)
        && (call.input as { request?: { group?: string } }).request?.group === 'statements')).toHaveLength(2);
      retainAutoRefresh.mockClear();
      await fixture.press(await fixture.getByRole('tab', { name: 'Activity' }));
      expect(retainAutoRefresh.mock.calls).toEqual([[{ intervalMs: 5_000 }]]);
      expect(activityReads()).toHaveLength(2);
    } finally { await fixture.dispose(); }
  });

  it('waits for a retained Workbench to be shown before loading its catalogue', async () => {
    let active = false;
    const executeAction = vi.fn(daemonAnswers([descriptor]));
    const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'hidden-workbench', mountNonce: 'hidden-workbench' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => renderPage({ ...context, activity: { active } }),
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext, adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    const reads = () => executeAction.mock.calls.filter(([call]) =>
      call.action === databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1));
    try {
      await settle(20);
      expect(reads()).toHaveLength(0);
      active = true;
      await act(async () => { await fixture.updateSurface(surfaceContext); });
      await settle(20);
      expect(reads()).toHaveLength(1);
    } finally { await fixture.dispose(); }
  });

  it('does not read overview statistics on a phone when only the database rail is visible', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    const executeAction = vi.fn(daemonAnswers([descriptor]));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-root-stats', mountNonce: 'phone-root-stats' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      expect(executeAction.mock.calls.filter(([call]) => call.action === databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)))
        .toHaveLength(0);
    } finally {
      await fixture.dispose();
      width.mockRestore();
    }
  });

  it('offers a mounted table row with its database root as the native window Back location', async () => {
    const destinations: Parameters<NonNullable<PluginUiPresentationHost['renderDestinationRow']>>[0][] = [];
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'mounted-table-window-back', mountNonce: 'mounted-table-window-back' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
          renderDestinationRow: input => { destinations.push(input); return input.children; },
        }}
      >
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      const root = encodeWorkbenchPageSubPath(descriptor);
      expect(destinations).toContainEqual(expect.objectContaining({
        destination: WORKBENCH_PAGE_VIEW_ID,
        subPath: `${root}/data/public/invoices`,
        backLocation: root,
      }));
    } finally { await fixture.dispose(); }
  });

  it('names the database in the phone navigation bar while only the rail is visible', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    const published: Array<string | undefined> = [];
    // A phone stack header shows the page title, so the rail leaves the name to it (lab tablesp).
    const phoneChrome = { showsTitle: true, publishTitle: (title: string | undefined) => { published.push(title); } };
    const executeAction = vi.fn(daemonAnswers([descriptor]));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-root-title', mountNonce: 'phone-root-title' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <HappierPageChromeProvider chrome={phoneChrome}>{renderPage(context)}</HappierPageChromeProvider>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await fixture.findByRole('button', { name: 'invoices' });
      await vi.waitFor(() => expect(published.at(-1)).toBe('billing_dev'));
      expect(executeAction.mock.calls.filter(([call]) => call.action === databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1)))
        .toHaveLength(0);
    } finally {
      await fixture.dispose();
      width.mockRestore();
    }
  });

  it('restores the saved database and relation on a cold page and keeps the database in the URL', async () => {
    const executeAction = daemonAnswers([descriptor], true);
    const watchResource = vi.fn(connectionResourceHandlers().watchResource);
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-database', mountNonce: 'cold-database' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true } }),
      handlers: { ...connectionResourceHandlers(), executeAction, watchResource, replacePageLocation },
    });
    try {
      await settle(20);
      expect(await fixture.queryByText('Open a database from Dev servers')).toBeFalsy();
      const row = await fixture.findByRole('button', { name: '48212' });
      expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
        action: databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1),
        input: expect.objectContaining({ target: descriptor.target, relation: invoices }),
      }));
      await act(async () => { await fixture.press(row); });
      await fixture.press(await fixture.findByRole('button', { name: 'Open INV-2026-04812 in customers' }));
      // On a phone the rail is the root (lab tablesp): the host's Back returns to it from any place it opens.
      expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({
        subPath: `${savedDatabasePath}/data/public/customers`, backLocation: savedDatabasePath,
      }));
      expect(watchResource).toHaveBeenCalledTimes(1);
    } finally { await fixture.dispose(); }
  });

  it('writes nothing when the page it opens already has a way back (a place the host pushed)', async () => {
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    // The host's push mounts the place on a screen whose navigation already goes back (phone Back, lab tablesp).
    const pushedChrome = { showsTitle: true, renderBack: () => null };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'pushed-place', mountNonce: 'pushed-place' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <HappierPageChromeProvider chrome={pushedChrome}>{renderPage(context)}</HappierPageChromeProvider>,
      subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await settle(20);
      expect(replacePageLocation).not.toHaveBeenCalled();
      expect(await fixture.findByRole('button', { name: '48212' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('stays on the place a phone stack pushed, whose header draws the way back', async () => {
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    // A phone's native stack header draws Back itself, so the host hands the page no in-band Back control.
    const phoneStackChrome = { showsTitle: true, showsBack: true };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-pushed-place', mountNonce: 'phone-pushed-place' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <HappierPageChromeProvider chrome={phoneStackChrome}>{renderPage(context)}</HappierPageChromeProvider>,
      subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await settle(20);
      expect(replacePageLocation).not.toHaveBeenCalled();
      expect(await fixture.findByRole('button', { name: '48212' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('keeps the addressed table when the compact Window already goes back to its database', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(480);
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'compact-window-table', mountNonce: 'compact-window-table' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => renderWindowWorkbench(context, () => savedDatabasePath),
      subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await fixture.findByRole('button', { name: '48212' });
      expect(replacePageLocation).not.toHaveBeenCalled();
    } finally {
      await fixture.dispose();
      width.mockRestore();
    }
  });

  it('opens a table picked at the root, and writes nothing but that place', async () => {
    const written: string[] = [];
    let deliver: (subPath: string) => Promise<void> = async () => undefined;
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => {
      written.push(subPath);
      // The host settles the location and delivers it back to the page, as the real page route does.
      queueMicrotask(() => { void deliver(subPath); });
      return subPath;
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'root-pick', mountNonce: 'root-pick' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      subPath: savedDatabasePath,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    deliver = (subPath) => fixture.updatePageLocation(subPath);
    try {
      await settle(20);
      expect(written).toEqual([]);
      await fixture.press(await fixture.findByRole('button', { name: 'invoices' }));
      await settle(30);
      expect(written).toEqual([`${savedDatabasePath}/data/public/invoices`]);
      expect(await fixture.findByRole('button', { name: '48212' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each([false, true])('starts Overview size and statements while the catalogue is pending (catalogue failure: %s)', async failCatalogue => {
    const schemas = databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1);
    const relations = databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1);
    const stats = databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1);
    const answers = daemonAnswers([descriptor]);
    let releaseRelations!: () => void;
    const pendingRelations = new Promise<void>(resolve => { releaseRelations = resolve; });
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action === relations) {
        await pendingRelations;
        if (failCatalogue) throw new PluginError({ code: 'database_connection_unavailable' });
      }
      if (request.action === stats) {
        const { request: read } = request.input as { request: { group: string } };
        return { ok: true, operation: 'stats.read',
          observation: { v: 1, status: 'unavailable', group: read.group, engineId: 'postgresql',
            observedAtMs: 1, scope: { database: 'billing_dev' }, reason: 'unsupported_transport' } };
      }
      return answers(request);
    });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'overview-parallel', mountNonce: String(failCatalogue) },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage, subPath: savedDatabasePath,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    const relationReads = () => executeAction.mock.calls.filter(([request]) => request.action === relations);
    const overviewReads = () => executeAction.mock.calls.flatMap(([request]) => {
      if (request.action !== stats) return [];
      const { request: { group } } = request.input as { request: { group: string } };
      return group === 'size' || group === 'statements' ? [group] : [];
    });
    try {
      await settle(20);
      expect(executeAction.mock.calls.filter(([request]) => request.action === schemas)).toHaveLength(1);
      expect(relationReads()).toHaveLength(1);
      expect(overviewReads().sort()).toEqual(['size', 'statements']);
      releaseRelations();
      await settle(20);
      expect(overviewReads().sort()).toEqual(['size', 'statements']);
      expect(relationReads()).toHaveLength(1);
    } finally { releaseRelations(); await fixture.dispose(); width.mockRestore(); }
  });

  it.each(['postgresql', 'sqlite'] as const)('starts the selected %s schema page before the schemas have settled', async engine => {
    const selected = { ...descriptor, engine };
    const schemas = databaseActionLocalIdV1(DATABASE_SCHEMAS_LIST_ACTION_ID_V1);
    const relations = databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1);
    const answers = daemonAnswers([selected]);
    let releaseSchemas!: () => void;
    const pendingSchemas = new Promise<void>(resolve => { releaseSchemas = resolve; });
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action === schemas) await pendingSchemas;
      return answers(request);
    });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-schema', mountNonce: engine },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage, subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(selected), executeAction },
    });
    const relationReads = () => executeAction.mock.calls.filter(([request]) => request.action === relations);
    try {
      await fixture.findByRole('button', { name: '48212' });
      expect(executeAction.mock.calls.filter(([request]) => request.action === schemas)).toHaveLength(1);
      expect(relationReads()).toHaveLength(1);
      expect(relationReads()[0]?.[0].input).toMatchObject({ schema: 'public' });
      expect(relationReads()[0]?.[0].input).not.toHaveProperty('exactName');
      releaseSchemas();
      await fixture.findByRole('button', { name: 'customers' });
      expect(relationReads()).toHaveLength(1);
    } finally { releaseSchemas(); await fixture.dispose(); width.mockRestore(); }
  });

  it('cold-opens a desktop split at the requested table with zero location writes', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-split', mountNonce: 'cold-split' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage, subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await fixture.findByRole('button', { name: '48212' });
      await fixture.findByRole('button', { name: 'customers' });
      expect(replacePageLocation).toHaveBeenCalledTimes(0);
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it.each(['no predecessor', 'another database'] as const)('opens a cold place with %s from its own root, then follows Back', async (predecessor) => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    let deliver: (subPath: string) => Promise<void> = async () => undefined;
    let delivering = false;
    const executeAction = daemonAnswers([descriptor]);
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => {
      if (delivering) queueMicrotask(() => { void deliver(subPath); });
      return subPath;
    });
    const previous = predecessor === 'another database' ? encodeWorkbenchRootSubPath({
      ...scope, source: { kind: 'service', serviceId: 'web', variable: 'ARCHIVE_DATABASE_URL' },
    }) : undefined;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-back', mountNonce: 'cold-back' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => renderWindowWorkbench(context, () => previous),
      subPath: `${savedDatabasePath}/data/public/invoices`,
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction, replacePageLocation },
    });
    deliver = (subPath) => fixture.updatePageLocation(subPath);
    const writes = () => replacePageLocation.mock.calls.map(([request]) => request);
    try {
      await settle(20);
      // A link straight to a place first goes to the database's root; until the page is there, nothing else is written.
      expect(writes()).toEqual([expect.objectContaining({ subPath: savedDatabasePath })]);
      // Once the host delivers the root, the place opens from it as the rail would (lab tablesp), so Back has a step.
      delivering = true;
      await fixture.updatePageLocation(savedDatabasePath);
      await settle(30);
      expect(writes()).toEqual([
        expect.objectContaining({ subPath: savedDatabasePath }),
        expect.objectContaining({ subPath: `${savedDatabasePath}/data/public/invoices`, backLocation: savedDatabasePath }),
      ]);
      expect(await fixture.findByRole('button', { name: '48212' })).toBeTruthy();
      expect(executeAction.mock.calls.map(([call]) => call.action)).not.toContain(
        databaseActionLocalIdV1(DATABASE_STATS_READ_ACTION_ID_V1),
      );
      // The host's Back delivers the root; the page follows it rather than keeping the table, and writes nothing.
      delivering = false;
      await fixture.updatePageLocation(savedDatabasePath);
      await settle(20);
      expect(await fixture.queryByRole('button', { name: '48212' })).toBeUndefined();
      expect(writes()).toHaveLength(2);
      await settle(20);
      expect(await fixture.findByRole('button', { name: 'invoices' })).toBeTruthy();
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it('starts the replacement workbench at the location delivered with its host binding', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-location', mountNonce: 'page-location' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => renderPage({ ...context, hostApi: { ...context.hostApi } }),
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      await fixture.updatePageLocation('data/public/invoices');
      await settle(20);
      expect(await fixture.getByText('48212')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each([
    { provider: 'Railway', engine: 'mysql' as const, environmentName: 'Billing preview', environment: 'preview' as const,
      trust: { endpointTrust: 'encrypted_unverified' as const }, showsNotice: true },
    { provider: 'Neon', engine: 'postgresql' as const, environmentName: 'Billing EU', environment: 'production' as const,
      trust: {}, showsNotice: false },
  ])('reviews staged changes for $provider without executing a database write', async ({ provider, engine, environmentName, environment, trust, showsNotice }) => {
    const target = { kind: 'managed_deployment', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      targetLinkId: 'link', database: 'billing_dev', contribution: { pluginId: `fixture.${provider.toLowerCase()}`, contributionId: engine },
      platformProjectId: 'project', branchId: 'branch' } as const;
    const connected = { ...descriptor, engine, target, origin: { label: provider, environmentName, environment },
      access: { canRead: true, canWrite: true }, ...trust };
    const executeAction = daemonAnswers([connected], true);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'insert-row', mountNonce: 'insert-row' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction },
    });
    try {
      await settle(20);
      executeAction.mockClear();
      // The Browse toolbar has its own test. Reach Review through either placement of New row.
      const inlineNewRow = await fixture.queryByRole('button', { name: 'New row' });
      if (inlineNewRow) await fixture.press(inlineNewRow);
      else await pressRowAction(fixture, 'New row');
      expect(await fixture.getByRole('textbox', { name: 'id' })).toBeTruthy();
      const id = document.querySelector<HTMLInputElement>('input[aria-label="id"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(id, '1201');
        id.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
      expect(await fixture.getByText('New row')).toBeTruthy();
      expect(document.body.textContent).not.toContain('1,201');
      expect(document.body.textContent).toContain('1201');
      // Each staged value reads inline (lab dbEdit-review), never as a unified file diff.
      expect(document.querySelector('[aria-label="id set to 1201"]')).toBeTruthy();
      expect(document.body.textContent).not.toContain('@@');
      // On Production the title is the confirmation (lab dbEdit/production); elsewhere it reviews.
      const reviewTitle = environment === 'production' ? 'Apply 1 change to Production' : 'Review 1 change';
      expect(await fixture.getByRole('heading', { name: reviewTitle })).toBeTruthy();
      expect(document.body.textContent).toContain(`in ${environmentName}`);
      // Production says what Apply does to it, once (lab dbEdit/production); elsewhere nothing is added.
      expect(document.body.textContent?.includes('Customers see the result as soon as it’s applied.')).toBe(environment === 'production');
      // The title says Production once; the description names the database and Environment without repeating it
      // ("These changes go to app in Production on Production" read twice on live).
      expect(document.body.textContent).not.toContain('on Production');
      expect(document.body.textContent).toContain('apply together, or not at all');
      expect(/triggers.*MyISAM/i.test(document.body.textContent ?? '')).toBe(engine === 'mysql');
      const notice = 'The connection is encrypted, but the provider can’t prove this is your database server.';
      if (showsNotice) expect(await fixture.getByText(notice)).toBeTruthy();
      else expect(await fixture.queryByText(notice)).toBeUndefined();
      expect(executeAction).not.toHaveBeenCalled();

      if (engine === 'mysql') {
        await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));
        expect(await fixture.queryByRole('heading', { name: reviewTitle })).toBeUndefined();
        expect(executeAction).not.toHaveBeenCalled();
        await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
        expect(await fixture.getByRole('heading', { name: reviewTitle })).toBeTruthy();
      }
      // A staged new row opens again with what was typed, so a refused value is corrected instead of retyped.
      await fixture.press(await fixture.getByRole('button', { name: 'Edit New row' }));
      const staged = document.querySelector<HTMLInputElement>('input[aria-label="id"]')!;
      expect(staged.value).toBe('1201');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(staged, '1202');
        staged.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await fixture.press(await fixture.getByRole('button', { name: 'Update row' }));
      expect(await fixture.getByRole('heading', { name: reviewTitle })).toBeTruthy();
      expect(document.querySelector('[aria-label="id set to 1202"]')).toBeTruthy();
      expect(document.querySelector('[aria-label="id set to 1201"]')).toBeNull();
      // Take back names the row it takes back.
      await fixture.press(await fixture.getByRole('button', { name: 'Take back New row' }));
      expect(await fixture.findByRole('button', { name: '48212' })).toBeTruthy();
      expect(await fixture.queryByRole('button', { name: 'Review' })).toBeUndefined();
      expect(executeAction).not.toHaveBeenCalled();
    } finally { await fixture.dispose(); }
  });

  it.each([
    { kind: 'deployment_service', hasSetup: true },
    { kind: 'managed_deployment', hasSetup: true },
    { kind: 'managed_deployment', hasSetup: false },
  ] as const)('keeps the reviewed production draft when $kind write setup is required (setup offered: $hasSetup)', async ({ kind, hasSetup }) => {
    const environment = { serverId: 'home', environmentId: 'env', projectSourceId: 'source' } as const;
    const link = { environment, targetLinkId: 'link', database: 'billing_dev' };
    const target = kind === 'deployment_service'
      ? { ...link, kind, deploymentId: 'deployment', serviceId: 'postgres' }
      : { ...link, kind, contribution: { pluginId: 'fixture.database', contributionId: 'postgres' }, platformProjectId: 'project', branchId: 'branch' };
    const connected = { ...descriptor, target, origin: { label: 'Customer production', environment: 'production' as const },
      access: { canRead: true, canWrite: true } };
    const body = JSON.stringify({ descriptor: connected, ownWriteRevision: 0, relationRevisions: [] });
    const digest = `sha256:${computeSha256HexDigest(body)}`;
    const code = kind === 'deployment_service' ? 'write_role_setup_required' : 'write_connection_setup_required';
    const reason = 'The direct write connection needs to be configured.';
    let configured = false;
    const write = vi.fn(async (_request: Parameters<Parameters<typeof createPluginUiActionControlTestHost>[0]>[0]) => configured
      ? { ok: true as const, result: { ok: true, operation: 'edits.apply', status: 'committed', inserted: '1', updated: '0', deleted: '0' } }
      : { ok: false as const, errorCode: code, error: code });
    const control = createPluginUiActionControlTestHost(write);
    const databaseWorkbench = {
      activityResource: () => { throw new Error('Unexpected Activity demand'); },
      lastLook: () => { throw new Error('Unexpected Last Look demand'); },
      renderProductionBackup: () => <Button title="Back up now" onPress={() => {}} />,
      renderWriteSetup: (input: { onConfigured(): void }) => {
        expect(input).toEqual({ target, code, onConfigured: expect.any(Function) });
        return hasSetup ? <Button title="Set up database writes" onPress={() => { configured = true; input.onConfigured(); }} /> : null;
      },
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: kind, mountNonce: kind },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, databaseWorkbench,
          renderPopover: input => input.open ? phoneSheet(input, 10_000) : null,
        }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([connected], true), actionControl: control.handler,
        async presentActionFailure({ failure }) {
          expect(failure.errorCode).toBe(code);
          return { reason, nextStep: null, technicalDetails: [] };
        },
        async watchResource() { return { digest }; },
        async readResource() { return { contentType: 'application/json', digest, bytes: new TextEncoder().encode(body) }; },
      },
    });
    try {
      await settle(20);
      await pressRowAction(fixture, 'New row');
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
      await act(async () => control.press('Apply to Production'));
      expect(await fixture.getByRole('button', { name: 'Back up now' })).toBeTruthy();
      expect(await fixture.getByRole('heading', { name: 'Apply 1 change to Production' })).toBeTruthy();
      expect(write).toHaveBeenCalledTimes(1);
      if (!hasSetup) {
        await settle(20);
        expect(await fixture.getByText(reason)).toBeTruthy();
        expect(document.body.textContent).not.toContain('Something went wrong');
        return;
      }
      const setup = await fixture.getByRole('button', { name: 'Set up database writes' });
      expect(document.body.textContent).not.toContain('Something went wrong');
      // While the setup stands, it is the way forward: Apply would refuse again, so it is not the filled control.
      expect(control.presentation('Apply to Production')?.variant).toBe('secondary');
      await fixture.press(setup);
      await settle(5);
      expect(control.presentation('Apply to Production')?.variant).toBe('primary');
      expect(write).toHaveBeenCalledTimes(1);
      await act(async () => control.press('Apply to Production'));
      expect(write).toHaveBeenCalledTimes(2);
      expect(write.mock.calls[1]?.[0].input).toEqual(write.mock.calls[0]?.[0].input);
    } finally { await fixture.dispose(); }
  });

  it.each([
    { label: 'selected Member', canWrite: true },
    { label: 'unselected Guest', canWrite: false },
  ])('uses held Environment access on a cold relation for the $label', async ({ canWrite }) => {
    const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
    const connected: DatabaseDescriptorV1 = { ...descriptor, target, access: {
      canRead: true, canWrite, ...(canWrite ? {} : { reason: 'database_not_an_editor' }),
    } };
    const executeAction = daemonAnswers([connected], true);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'cold-environment-relation', mountNonce: 'cold-environment-relation' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true }, overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction },
    });
    try {
      const row = await fixture.findByRole('button', { name: '48212' });
      expect((await rowActions(fixture)).includes('New row')).toBe(canWrite);
      if (!canWrite) {
        await fixture.press(row);
        expect(await fixture.getByText('Only this Environment’s database editors can make changes.')).toBeTruthy();
        expect(await fixture.queryByRole('button', { name: 'Delete row' })).toBeUndefined();
      }
      expect(executeAction.mock.calls.map(([request]) => request.action))
        .not.toContain(databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1));
    } finally { await fixture.dispose(); }
  });

  it.each(['database_editing_off', 'database_not_an_editor'] as const)('leads a %s Review refusal with its access recovery until the selected access reply lets the person edit', async code => {
    const environment = { serverId: 'home', environmentId: 'env', projectSourceId: 'source' } as const;
    const target = { kind: 'deployment_service', environment, targetLinkId: 'link', database: 'billing_dev', deploymentId: 'deployment', serviceId: 'postgres' } as const;
    const connected = { ...descriptor, target, origin: { label: 'Staging' }, access: { canRead: true, canWrite: true } };
    const body = JSON.stringify({ descriptor: connected, ownWriteRevision: 0, relationRevisions: [] });
    const digest = `sha256:${computeSha256HexDigest(body)}`;
    const readAccess = databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1);
    const reason = 'Database editing is off for this Environment.';
    let canEdit = false;
    let environmentCanEdit = false;
    let notifyAccessChanged: (() => void) | undefined;
    const policyListeners = new Set<() => void>();
    const subscribe = (listener: () => void) => {
      policyListeners.add(listener);
      return () => { policyListeners.delete(listener); };
    };
    function EnvironmentAccess({ onEditingAllowed }: { onEditingAllowed?: () => void }) {
      const currentCanEdit = useSyncExternalStore(subscribe, () => environmentCanEdit);
      useEffect(() => {
        if (currentCanEdit) onEditingAllowed?.();
      }, [currentCanEdit, onEditingAllowed]);
      return <Button title="Open Environment settings" onPress={() => {}} />;
    }
    const daemon = daemonAnswers([connected], true);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => request.action !== readAccess ? daemon(request)
      : projectNativeJsonValueForTransport({ setBy: 'environment', serverId: 'home', environmentId: 'env', expectedRevision: 2,
        access: canEdit ? { canRead: true, canWrite: true } : { canRead: true, canWrite: false, reason: code } }));
    const write = vi.fn(async (_request: Parameters<Parameters<typeof createPluginUiActionControlTestHost>[0]>[0]) => {
      if (canEdit) return { ok: true as const, result: { ok: true, operation: 'edits.apply', status: 'committed', inserted: '1', updated: '0', deleted: '0' } };
      return { ok: false as const, errorCode: code, error: code };
    });
    const control = createPluginUiActionControlTestHost(write);
    const databaseWorkbench = {
      activityResource: () => { throw new Error('Unexpected Activity demand'); },
      lastLook: () => { throw new Error('Unexpected Last Look demand'); },
      renderEnvironmentAccessObserver: ({ onChanged }: { onChanged: () => void }) => {
        notifyAccessChanged = onChanged;
        return null;
      },
      renderEnvironmentAccessSettings: ({ onEditingAllowed }: { target: unknown; onEditingAllowed?: () => void }) => (
        <EnvironmentAccess onEditingAllowed={onEditingAllowed} />
      ),
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `refusal-${code}`, mountNonce: `refusal-${code}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{ renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, databaseWorkbench,
          renderPopover: input => input.open ? phoneSheet(input, 10_000) : null,
          focusTarget(target) {
            if (!(target instanceof HTMLElement)) return false;
            target.focus();
            return document.activeElement === target;
          } }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction, actionControl: control.handler,
        async presentActionFailure() { return { reason, nextStep: null, technicalDetails: [] }; },
        async watchResource() { return { digest }; },
        async readResource() { return { contentType: 'application/json', digest, bytes: new TextEncoder().encode(body) }; },
      },
    });
    try {
      await settle(20);
      await pressRowAction(fixture, 'New row');
      // Each field shows the column it fills (TRACKING 1360), not only its type.
      expect(await fixture.getByText('number')).toBeDefined();
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
      expect(control.presentation('Apply 1 change')?.variant).toBe('primary');
      await act(async () => control.press('Apply 1 change'));
      await settle(20);
      // The refusal's recovery is the way forward; Apply would refuse again, so it steps back.
      expect(await fixture.getByRole('button', { name: 'Open Environment settings' })).toBeTruthy();
      expect(await fixture.getByText(reason)).toBeTruthy();
      expect(control.presentation('Apply 1 change')?.variant).toBe('secondary');
      expect(control.presentation('Apply 1 change')?.disabled).toBe(true);
      const accessReads = () => executeAction.mock.calls.filter(([request]) => request.action === readAccess).length;
      const readsBeforeSave = accessReads();
      // The settings summary can grant edit while selected access still denies it.
      await act(async () => {
        environmentCanEdit = true;
        for (const listener of policyListeners) listener();
      });
      expect(await fixture.queryByText(reason)).toBeDefined();
      expect(control.presentation('Apply 1 change')?.disabled).toBe(true);
      // The selected Home reply is the recovery signal.
      await act(async () => {
        canEdit = true;
        notifyAccessChanged?.();
      });
      expect(await fixture.queryByText(reason)).toBeUndefined();
      expect(await fixture.queryByRole('button', { name: 'Open Environment settings' })).toBeUndefined();
      expect(control.presentation('Apply 1 change')?.variant).toBe('primary');
      expect(accessReads()).toBe(readsBeforeSave + 1);
      expect(await fixture.getByRole('heading', { name: 'Review 1 change' })).toBeTruthy();
      expect(write).toHaveBeenCalledTimes(1);
      await act(async () => control.press('Apply 1 change'));
      expect(write.mock.calls[1]?.[0].input).toEqual(write.mock.calls[0]?.[0].input);
      expect(await fixture.queryByRole('heading', { name: 'Review 1 change' })).toBeUndefined();
      expect(await fixture.getByText('1 change applied')).toBeTruthy();
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.textContent).toContain('1 change applied');
    } finally { await fixture.dispose(); }
  });

  it.each([
    { unique: true, title: 'INV-2026-04812', subtitle: 'invoices · id 48212' },
    { unique: false, title: 'id 48212', subtitle: null },
  ])('titles an open row by its unique worded value, else by its key (unique number: $unique)', async ({ unique, title, subtitle }) => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `row-title-${unique}`, mountNonce: `row-title-${unique}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true } }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor], true, unique) },
    });
    try {
      await settle(20);
      // The row is spoken by its name and its key wherever a unique worded value names it.
      const row = unique ? 'INV-2026-04812, 48212' : '48212';
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: row })); });
      await settle(20);
      // A status tells no row apart; only a unique worded value or the key names one.
      expect(await fixture.getByRole('heading', { name: title })).toBeTruthy();
      expect((await fixture.getAllByRole('group', { name: 'Details pane' })).length).toBe(1);
      if (subtitle) expect(await fixture.getByText(subtitle)).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('keeps the previous grid visible until the committed Apply readback replaces it', async () => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const daemon = daemonAnswers([writable], true, true);
    let committed = false;
    let readbackStarted = false;
    let finishReadback!: () => void;
    const readback = new Promise<void>(resolve => { finishReadback = resolve; });
    const executeAction = async (call: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const answer = await daemon(call);
      if (!committed || call.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return answer;
      readbackStarted = true;
      await readback;
      return JSON.parse(JSON.stringify(answer).replaceAll('INV-2026-04812', 'INV-2026-04812 committed')) as JsonValue;
    };
    const control = createPluginUiActionControlTestHost(async () => {
      committed = true;
      return { ok: true, result: { ok: true, operation: 'edits.apply', status: 'committed', inserted: '1', updated: '0', deleted: '0' } };
    });
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'apply-kept-rows', mountNonce: 'apply-kept-rows' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true }, overlays: true }),
      handlers: { ...connectionResourceHandlers(writable), executeAction, actionControl: control.handler },
    });
    try {
      await vi.waitFor(async () => expect(await fixture.getByText('INV-2026-04812')).toBeTruthy());
      await pressRowAction(fixture, 'New row');
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
      await act(async () => control.press('Apply 1 change'));
      await vi.waitFor(() => expect(readbackStarted).toBe(true));
      expect(await fixture.queryByText('INV-2026-04812'), 'The grid remains visible during the Apply reread').toBeTruthy();
      await act(async () => finishReadback());
      await vi.waitFor(async () => expect(await fixture.getByText('INV-2026-04812 committed')).toBeTruthy());
      expect(await fixture.queryByText('INV-2026-04812')).toBeUndefined();
    } finally {
      finishReadback();
      await fixture.dispose();
      measured.mockRestore();
    }
  });
  it('names a staged row by its key in review, digits ungrouped as the table shows them', async () => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const collection = vi.spyOn(collectionComponents, 'useHappierCollection');
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'review-key', mountNonce: 'review-key' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true }, overlays: true }),
      handlers: { ...connectionResourceHandlers(writable), executeAction: daemonAnswers([writable], true) },
    });
    try {
      await settle(20);
      const readDataTableSections = () => collection.mock.calls.flatMap(([input], index) => {
        const row = input.items[0];
        const result = collection.mock.results[index];
        return row && typeof row === 'object' && 'rowKey' in row && result?.type === 'return' ? [result.value.sections] : [];
      });
      const baseline = readDataTableSections().at(-1);
      expect(baseline).toBeDefined();
      collection.mockClear();
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: '48212' })); });
      await settle(20);
      const sectionRebuilds = readDataTableSections().filter(sections => sections !== baseline);
      expect(sectionRebuilds).toHaveLength(0);
      await fixture.press(await fixture.getByRole('button', { name: 'Delete row' }));
      await settle(10);
      await fixture.press(await fixture.getByRole('button', { name: 'Review' }));
      await settle(10);
      // The review counts what it applies and names each row by its key (lab dbEdit-review).
      expect(await fixture.getByRole('heading', { name: 'Review 1 change' })).toBeTruthy();
      expect(await fixture.queryByText('id 48,212')).toBeUndefined();
      expect(await fixture.getByText('id 48212')).toBeTruthy();
    } finally { collection.mockRestore(); await fixture.dispose(); }
  });

  it.each([
    { name: 'every match loaded', page: 'complete', says: '1 row matches' },
    { name: 'more matches than loaded', page: 'next', says: 'More than 1 rows match' },
    // A cut value leaves the read incomplete with nothing after it: the number of matches stays unsaid.
    { name: 'a cut value and no next page', page: 'cut', says: 'Showing 1–1' },
  ])('says how many rows a filter matches from what was read, never the table total ($name)', async ({ name, page, says }) => {
    const targetKey = databaseTargetKey(descriptor);
    const relation = { schema: 'public', name: 'invoices' };
    const Rows = defineUiSurface((context: RenderContext) => {
      const workbench = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'data', relation, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
        conditions: { kind: 'comparison', column: 'number', operator: 'eq', value: { type: 'text', value: 'INV-2026-04812' } },
      }, { pageLocation: false });
      return workbench ? <WorkbenchProvider instance={workbench}><RelationData relation={relation} /></WorkbenchProvider> : null;
    });
    const answer = daemonAnswers([descriptor], true, true);
    const executeAction = vi.fn(async (call: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const result = await answer(call) as { result?: object };
      const read = call.input as { target?: JsonValue; columns?: JsonValue; order?: JsonValue; filter?: JsonValue };
      const completeness = page === 'complete' ? { complete: true } : page === 'cut' ? { complete: false, reason: 'response_envelope' }
        : { complete: false, reason: 'page', continuation: { kind: 'offset', offset: 1,
          binding: { target: read.target, relation, columns: read.columns, order: read.order, filter: read.filter } } };
      return projectNativeJsonValueForTransport(call.action === databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1) && result.result
        ? { ...result, result: { ...result.result, completeness } } : result);
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `match-${name}`, mountNonce: `match-${name}` },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: Rows,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext: createSurfaceContextFixture({}), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText(says)).toBeTruthy();
      expect(await fixture.queryByText('48,210 rows · showing 1–1')).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it('reads a staged edit in the phone list: the new value, marked Edited, until it is taken back', async () => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const targetKey = databaseTargetKey(writable);
    const relation = { schema: 'public', name: 'invoices' };
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    let workbench: ReturnType<typeof useWorkbenchMount>;
    const Rows = defineUiSurface((context: RenderContext) => {
      workbench = useWorkbenchMount(context, { scope, descriptor: writable }, {
        targetKey, mode: 'data', relation, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      return workbench ? <WorkbenchProvider instance={workbench}><RelationData relation={relation} /></WorkbenchProvider> : null;
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-staged', mountNonce: 'phone-staged' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: Rows,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }),
      surfaceContext: createSurfaceContextFixture({}), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(writable), executeAction: daemonAnswers([writable], true, true) },
    });
    try {
      await settle(20);
      const opened = await fixture.getByRole('button', { name: 'INV-2026-04812, 48212' });
      expect(opened).toBeTruthy();
      const rowKey = workbench!.page(workbench!.local.get('location')).get().data!.rows[0]!.rowKey;
      const entry = { targetKey, relation, rowKey, label: 'INV-2026-04812', change: {
        kind: 'update' as const, key: [{ column: 'id', value: { type: 'integer' as const, value: '48212' } }],
        original: [{ column: 'number', value: { type: 'text' as const, value: 'INV-2026-04812' } }],
        values: [{ column: 'number', value: { kind: 'value' as const, cell: { type: 'text' as const, value: 'INV-2026-04812-R' } } }],
      } };
      const key = workbench!.draftKey(entry);
      await act(async () => workbench!.drafts.stage(key, entry));
      await settle(5);
      expect(await fixture.getByRole('button', { name: 'INV-2026-04812-R, 48212' })).toBeTruthy();
      expect(await fixture.getByText('Edited')).toBeTruthy();
      await act(async () => workbench!.drafts.takeBack(key));
      await settle(5);
      expect(await fixture.getByRole('button', { name: 'INV-2026-04812, 48212' })).toBeTruthy();
      expect(await fixture.queryByText('Edited')).toBeUndefined();
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it('lists the newest run first in the Console history', async () => {
    const page = await createPluginUiTestkit({
      identity: { instanceId: 'history-order', mountNonce: 'history-order' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]),
        // The device store keeps runs in the order they happened.
        deviceState: () => ({ status: 'ready', value: { sql: '', history: [{ sql: 'SELECT earlier' }, { sql: 'SELECT latest' }] } }) },
    });
    try {
      await settle(20);
      await page.press(await page.getByRole('button', { name: 'History' }));
      const listed = (await page.getAllByRole('menuitem')).map(item => item.name ?? '').filter(name => name.startsWith('SELECT '));
      expect(listed).toEqual(['SELECT latest', 'SELECT earlier']);
    } finally { await page.dispose(); }
  });

  it('keeps the mounted Review window smaller than the staged draft', async () => {
    const targetKey = databaseTargetKey(descriptor);
    const relation = { schema: 'public', name: 'invoices' };
    const rows = 500;
    const Review = defineUiSurface((context: RenderContext) => {
      const instance = useWorkbenchMount(context, { scope, descriptor }, {
        targetKey, mode: 'data', relation, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      useEffect(() => {
        if (!instance) return;
        for (let index = 0; index < rows; index++) {
          const entry = { targetKey, relation, rowKey: String(index), label: `invoice ${index}`,
            change: { kind: 'delete' as const, key: [{ column: 'id', value: { type: 'integer' as const, value: String(index) } }] } };
          instance.drafts.stage(instance.draftKey(entry), entry);
        }
      }, [instance]);
      return instance ? <WorkbenchProvider instance={instance}>
        <StagedReview targetKey={targetKey} relation={relation} onClose={() => {}} />
      </WorkbenchProvider> : null;
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'review-window', mountNonce: 'review-window' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: Review,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      surfaceContext: createSurfaceContextFixture({}), adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await settle(20);
      expect(await fixture.getByRole('heading', { name: `Review ${rows} changes` })).toBeTruthy();
      const mounted = document.querySelectorAll('[data-testid="database-workbench-review-row"]').length;
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThan(rows);
      await fixture.press(await fixture.getByRole('button', { name: 'Take back invoice 0' }));
      expect(await fixture.getByRole('heading', { name: `Review ${rows - 1} changes` })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each([
    { said: 'the constraint', statementIndex: 1, constraint: 'invoice_lines_invoice_id_fkey',
      notice: 'The database refused a change (invoice_lines_invoice_id_fkey). Your changes are kept.' },
    { said: 'no name', statementIndex: 1, constraint: undefined, notice: 'The database refused this change. Your changes are kept.' },
    { said: 'no row', statementIndex: undefined, constraint: undefined, notice: 'The database refused these changes. Your changes are kept.' },
    { said: 'an optimistic conflict', statementIndex: 1, constraint: undefined, conflict: true,
      notice: 'Nothing was applied: someone changed a row after you loaded it. Your changes are kept. Take that change back, or reload this row.' },
  ])('marks the row a refused Apply names, with $said, and keeps every change staged (lab dbEdit/refused)', async ({ statementIndex, constraint, conflict, notice }) => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const targetKey = databaseTargetKey(writable);
    const relation = { schema: 'public', name: 'invoices' };
    const message = 'update or delete on table "invoices" violates a foreign key constraint on table "invoice_lines"';
    const control = createPluginUiActionControlTestHost(async () => ({ ok: true as const, result: conflict
      ? { ok: false, status: 'conflict', code: 'database_edit_conflict', changeIndex: 1, reason: 'row_changed' }
      : { ok: false, status: 'failed', code: 'database_engine_error', cause: {
        source: 'engine', code: '23503', message,
        ...(statementIndex === undefined ? {} : { statementIndex }), ...(constraint ? { constraint } : {}),
      } } }));
    const Review = defineUiSurface((context: RenderContext) => {
      const instance = useWorkbenchMount(context, { scope, descriptor: writable }, {
        targetKey, mode: 'data', relation, sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      useEffect(() => {
        if (!instance) return;
        for (const id of ['0', '1', '2']) {
          const entry = { targetKey, relation, rowKey: id, label: `invoice ${id}`,
            change: { kind: 'delete' as const, key: [{ column: 'id', value: { type: 'integer' as const, value: id } }] } };
          instance.drafts.stage(instance.draftKey(entry), entry);
        }
      }, [instance]);
      return instance ? <WorkbenchProvider instance={instance}>
        <StagedReview targetKey={targetKey} relation={relation} onClose={() => {}} />
      </WorkbenchProvider> : null;
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'refused-row', mountNonce: 'refused-row' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: Review,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }),
      surfaceContext: createSurfaceContextFixture({}),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({
        physicalFocus(target) {
          if (!(target instanceof HTMLElement)) return false;
          target.focus();
          return document.activeElement === target;
        },
      }),
      handlers: { ...connectionResourceHandlers(writable), executeAction: daemonAnswers([writable], true), actionControl: control.handler },
    });
    const marked = () => Array.from(document.querySelectorAll('[data-testid="database-workbench-review-row"]'))
      .filter(row => row.textContent?.includes(notice)).map(row => /invoice \d/u.exec(row.textContent ?? '')?.[0]);
    try {
      await settle(20);
      await act(async () => control.press('Apply 3 changes'));
      await vi.waitFor(() => expect(document.body.textContent).toContain(notice));
      expect(marked()).toEqual(statementIndex === undefined ? [] : ['invoice 1']);
      expect(await fixture.getByRole('heading', { name: 'Review 3 changes' })).toBeTruthy();
      // Said once: one sentence, one Details, with the database's own words behind it.
      expect(document.body.textContent!.split(notice)).toHaveLength(2);
      if (statementIndex !== undefined) {
        const focusedRow = document.activeElement?.closest('[data-testid="database-workbench-review-row"]');
        expect(focusedRow?.textContent, 'Apply brings focus to the marked Review row').toContain('invoice 1');
      }
      if (conflict) {
        expect(control.presentation('Apply 3 changes')?.disabled).toBe(true);
      } else {
        await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
        expect(document.body.textContent, 'Details contains the engine sentence even without an identified row').toContain(message);
      }
      if (statementIndex === undefined) return;
      await fixture.press(await fixture.getByRole('button', { name: 'Take back invoice 1' }));
      expect(await fixture.getByRole('heading', { name: 'Review 2 changes' })).toBeTruthy();
      expect(document.body.textContent).not.toContain(notice);
      expect(control.presentation('Apply 2 changes')?.disabled).toBe(false);
    } finally { await fixture.dispose(); }
  });

  it('edits a number, refuses text that is not one, and says which values are only read', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const daemon = daemonAnswers([writable], true);
    const extra = [{ name: 'amount', nativeType: 'int4', semanticType: 'integer', nullable: true }, { name: 'paid', nativeType: 'bool', semanticType: 'boolean', nullable: false },
      { name: 'attachment', nativeType: 'bytea', semanticType: 'binary', nullable: true }];
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'typed-values', mountNonce: 'typed-values' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true },
        physicalFocus(target) {
          if (!(target instanceof HTMLElement)) return false;
          target.focus();
          return document.activeElement === target;
        },
      }),
      handlers: { ...connectionResourceHandlers(writable), async executeAction(request) {
        if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return daemon(request);
        return projectNativeJsonValueForTransport({ ok: true, operation: 'rows.read', result: {
          columns: [{ name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false }, ...extra],
          rows: [{ identity: { key: [{ column: 'id', value: { type: 'integer', value: '48212' } }] }, cells: [
            { type: 'integer', value: '48212' }, { type: 'integer', value: '49900' }, { type: 'boolean', value: false }, { type: 'binary', encoding: 'base64', value: 'AP8Q' }] }],
          estimate: '1', completeness: { complete: true },
        } });
      } },
    });
    try {
      await settle(20);
      await fixture.getByRole('button', { name: '48212' });
      const row = document.querySelector<HTMLElement>('[role="button"][aria-label="48212"]');
      expect(row).not.toBeNull();
      const key = (key: string) => act(async () => {
        row!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
      await act(async () => { row!.focus(); });
      await key('ArrowRight');
      await key('ArrowRight');
      await key('F2');
      await settle(20);
      const paid = document.querySelector('[role="radiogroup"][aria-label="paid"] [role="radio"][aria-checked="true"]');
      expect(paid).not.toBeNull();
      expect(document.activeElement, 'F2 focuses the selected boolean editor').toBe(paid);
      const field = document.querySelector<HTMLInputElement>('input[aria-label="amount"]')!;
      expect(field.value).toBe('49900');
      const leaveWith = (text: string) => act(async () => {
        field.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.blur();
      });
      await leaveWith('lots');
      expect(await fixture.getByText('Enter a valid int4 value')).toBeTruthy();
      expect(await fixture.queryByRole('button', { name: 'Review' })).toBeUndefined();
      await leaveWith('50000');
      expect(await fixture.queryByText('Enter a valid int4 value')).toBeUndefined();
      await fixture.press(await fixture.getByRole('radio', { name: 'true' }));
      expect(document.querySelector('input[aria-label="id"]')).toBeNull();
      expect(document.body.textContent).toContain('bytea · Read only');
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      await settle(10);
      const review = document.body.textContent ?? '';
      for (const value of ['49,900', '50,000', 'false', 'true']) expect(review).toContain(value);
    } finally { await fixture.dispose(); width.mockRestore(); }
  });
  it('keeps reference navigation beside an editable text foreign-key cell', async () => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'text-reference', mountNonce: 'text-reference' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true } }),
      handlers: { ...connectionResourceHandlers(writable), executeAction: daemonAnswers([writable], true), replacePageLocation },
    });
    try {
      await settle(20);
      // A key names its row: its digits stay ungrouped.
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: '48212' })); });
      await settle(20);
      expect(await fixture.getByRole('textbox', { name: 'number' })).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Open in customers' }));
      await settle(20);
      expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({ subPath: 'data/public/customers' }));
    } finally { await fixture.dispose(); }
  });
  it.each(['text', 'null'] as const)('edits long text and leaves unchanged NULL unstaged (original: %s)', async (original) => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const note = 'Includes 3 add-on seats for the design team (Mara, Jon, Ana) as discussed';
    const daemon = daemonAnswers([writable], true);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'long-text', mountNonce: 'long-text' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true } }),
      handlers: { ...connectionResourceHandlers(writable), async executeAction(request) {
        if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return daemon(request);
        return projectNativeJsonValueForTransport({ ok: true, operation: 'rows.read', result: {
          columns: [
            { name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false },
            { name: 'number', nativeType: 'text', semanticType: 'text', nullable: false },
            { name: 'status', nativeType: 'invoice_status', semanticType: 'text', nullable: false },
          ],
          rows: [{ identity: { key: [{ column: 'id', value: { type: 'integer', value: '48212' } }] }, cells: [
            { type: 'integer', value: '48212' }, { type: 'text', value: 'INV-2026-04812' },
            original === 'null' ? { type: 'null' } : { type: 'text', value: note },
          ] }],
          estimate: '48210', completeness: { complete: true },
        } });
      } },
    });
    try {
      await settle(20);
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: '48212' })); });
      await settle(20);
      if (original === 'null') {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="status"]');
        expect(field?.value).toBe('');
        await act(async () => {
          field!.focus();
          field!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter' }));
        });
        expect(await fixture.queryByRole('button', { name: 'Review' })).toBeUndefined();
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Paid');
          field!.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => {
          field!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter' }));
        });
        expect(await fixture.findByRole('button', { name: 'Review' })).toBeTruthy();
        return;
      }
      const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="status"]');
      expect(field?.value).toBe(note);
      expect(await fixture.queryByRole('button', { name: 'Review' })).toBeUndefined();
      await act(async () => {
        field!.focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, `${note}\nPaid by card.`);
        field!.dispatchEvent(new Event('input', { bubbles: true }));
        field!.blur();
      });
      await settle(10);
      expect(await fixture.findByRole('button', { name: 'Review' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });
  it('stages allowed values in Browse and New row without conflating empty text, NULL and Default', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280);
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const daemon = daemonAnswers([writable], true);
    const quotedValue = "z, 'quoted'";
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'enum-values', mountNonce: 'enum-values' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({
        detailsPane: { available: true }, overlays: true,
        physicalFocus(target) {
          if (!(target instanceof HTMLElement)) return false;
          target.focus();
          return document.activeElement === target;
        },
      }),
      handlers: { ...connectionResourceHandlers(writable), async executeAction(request) {
        if (request.action !== databaseActionLocalIdV1(DATABASE_STRUCTURE_READ_ACTION_ID_V1)) return daemon(request);
        return projectNativeJsonValueForTransport({ ok: true, operation: 'relation.structure', structure: {
          relation: invoices, kind: 'table', primaryKey: ['id'], indexes: [], foreignKeys: [],
          capabilities: [{ operation: 'edits.apply', available: true }],
          columns: [
            { name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false, generated: false },
            { name: 'number', nativeType: 'text', semanticType: 'text', nullable: false, generated: false },
            { name: 'status', nativeType: 'invoice_status', semanticType: 'unknown', nullable: true, generated: false,
              allowedValues: [quotedValue, 'open', ''] },
          ],
        } });
      } },
    });
    try {
      await fixture.findByRole('button', { name: '48212' });
      const row = document.querySelector<HTMLElement>('[role="button"][aria-label="48212"]');
      expect(row).not.toBeNull();
      await act(async () => { row!.focus(); });
      for (const key of ['ArrowRight', 'ArrowRight', 'F2']) {
        await act(async () => {
          row!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        });
      }
      const status = fixture.findByRole('button', { name: 'status: open' });
      await expect(status, 'Browse offers the status: open choices').resolves.toBeDefined();
      const trigger = document.querySelector('[aria-label="status: open"]');
      expect(document.activeElement, 'F2 focuses the allowed values trigger').toBe(trigger);
      await fixture.press(await status);
      expect((await fixture.getAllByRole('menuitemradio')).map(option => option.name)).toEqual([quotedValue, 'open', 'empty', 'SQL NULL']);
      await fixture.press(await fixture.getByRole('menuitemradio', { name: quotedValue }));
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      expect(document.querySelector(`[aria-label="status changed from open to ${quotedValue}"]`)).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));

      await pressRowAction(fixture, 'New row');
      const newRowStatus = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-label="New row"] [role="button"][aria-label="status"]');
      expect(newRowStatus).toHaveLength(1);
      await act(async () => { newRowStatus[0]!.click(); });
      await fixture.press(await fixture.getByRole('menuitemradio', { name: 'empty' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      expect(document.querySelector('[aria-label="status set to empty"]')).toBeTruthy();
    } finally { await fixture.dispose(); width.mockRestore(); }
  });

  it('stages typed NULL over text, empty text over NULL, and a short field on leaving it (U3)', async () => {
    const writable = { ...descriptor, access: { canRead: true, canWrite: true } };
    const daemon = daemonAnswers([writable], true);
    let storedNote = 'Net 30';
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'null-empty', mountNonce: 'null-empty' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: writable }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true }, overlays: true }),
      handlers: { ...connectionResourceHandlers(writable), async executeAction(request) {
        if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return daemon(request);
        return projectNativeJsonValueForTransport({ ok: true, operation: 'rows.read', result: {
          columns: [
            { name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false },
            { name: 'number', nativeType: 'text', semanticType: 'text', nullable: false },
            { name: 'status', nativeType: 'text', semanticType: 'text', nullable: true },
            { name: 'note', nativeType: 'text', semanticType: 'text', nullable: true },
          ],
          rows: [{ identity: { key: [{ column: 'id', value: { type: 'integer', value: '48212' } }] }, cells: [
            { type: 'integer', value: '48212' }, { type: 'text', value: 'INV-2026-04812' },
            { type: 'null' }, { type: 'text', value: storedNote },
          ] }],
          estimate: '1', completeness: { complete: true },
        } });
      } },
    });
    try {
      await settle(20);
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: '48212' })); });
      await settle(20);
      // A NULL value says so in its field; it never reads as an empty string.
      expect(document.querySelector<HTMLInputElement>('input[aria-label="status"]')?.placeholder).toBe('NULL');
      expect(document.querySelector<HTMLInputElement>('input[aria-label="note"]')?.placeholder).not.toBe('NULL');
      // A column that can't hold NULL offers no way to set it.
      expect(await fixture.queryByRole('button', { name: 'Set number to NULL' })).toBeUndefined();
      await fixture.press(await fixture.getByRole('button', { name: 'Set status to empty text' }));
      await fixture.press(await fixture.getByRole('button', { name: 'Set note to NULL' }));
      expect(document.querySelector<HTMLInputElement>('input[aria-label="note"]')?.placeholder).toBe('NULL');
      // A short field stages when focus leaves it (Tab or a click elsewhere), not only on Return.
      const number = document.querySelector<HTMLInputElement>('input[aria-label="number"]')!;
      await act(async () => {
        number.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(number, 'INV-2026-04813 ');
        number.dispatchEvent(new Event('input', { bubbles: true }));
        number.blur();
      });
      await settle(10);
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      expect(document.querySelector('[aria-label="status changed from NULL to empty"]')).toBeTruthy();
      expect(document.querySelector('[aria-label="note changed from Net 30 to NULL"]')).toBeTruthy();
      expect(document.querySelector('[aria-label="number changed from INV-2026-04812 to INV-2026-04813"]')).toBeTruthy();
      // The stored text is kept exactly, its trailing space included (the spoken label normalizes spaces).
      expect([...document.querySelectorAll('[data-testid="database-workbench-review-change"]')].map(node => node.textContent))
        .toContain('numberINV-2026-04812→INV-2026-04813 ');

      await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));
      storedNote = 'Net 45';
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      await settle(20);
      if (!document.querySelector('input[aria-label="note"]')) {
        await fixture.press(await fixture.getByRole('button', { name: '48212' }));
      }
      const note = await vi.waitFor(() => {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="note"]');
        if (!field) throw new Error('The refreshed row detail did not open its short note field');
        return field;
      });
      await act(async () => {
        note.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(note, 'Revised draft');
        note.dispatchEvent(new Event('input', { bubbles: true }));
        note.blur();
      });
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      expect(document.querySelector('[aria-label="note changed from Net 30 to Revised draft"]')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });
  it('keeps New row and Export in the header "…" and Refresh at the toolbar end on a wider page (lab dbBrowse/grid)', async () => {
    const connected = { ...descriptor, access: { canRead: true, canWrite: true } };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'desktop-row-actions', mountNonce: 'desktop-row-actions' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction: daemonAnswers([connected], true) },
    });
    try {
      await fixture.findByRole('button', { name: '48212' });
      // No bordered triggers beside the view and the filter: the two row actions wait in the header's "…".
      expect((await fixture.getAllByRole('button')).filter(button => button.name === 'New row' || button.name === 'Export…')).toHaveLength(0);
      expect(await rowActions(fixture)).toEqual(['New row', 'Export…']);
      // Refresh closes the toolbar, after Filter.
      const buttons = (await fixture.getAllByRole('button')).map(button => button.name);
      expect(buttons.indexOf('Refresh')).toBeGreaterThan(buttons.indexOf('Filter'));
      await pressRowAction(fixture, 'New row');
      expect(await fixture.getByRole('button', { name: 'Stage row' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('folds New row and Export into the phone navigation actions and keeps the toolbar to its view and filter (lab dbBrowse/gridp)', async () => {
    const connected = { ...descriptor, access: { canRead: true, canWrite: true } };
    // A phone stack header shows the title and draws the page's actions in its own band (the host folds them).
    const phoneChrome = { showsTitle: true, publishTitle: () => {},
      renderNavigationActions: (actions: ReactNode) => <div data-testid="phone-navigation-actions">{actions}</div> };
    // The app host offers host-owned controls, so the sheet's Save file… is drawn; this test never presses it.
    const control = createPluginUiActionControlTestHost(async () => { throw new Error('No file is saved here'); });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-row-actions', mountNonce: 'phone-row-actions' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: input => input.open ? phoneSheet(input, 240) : null,
          renderActionControl: ({ presentation }) => <Button title={presentation.title} onPress={() => {}} />,
          useModalCardPhoneSheet: () => true,
        }}><HappierPageChromeProvider chrome={phoneChrome}>{renderPage(context)}</HappierPageChromeProvider></PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction: daemonAnswers([connected], true),
        actionControl: control.handler },
    });
    try {
      const newRow = await fixture.findByRole('button', { name: 'New row' });
      const navigation = document.querySelector('[data-testid="phone-navigation-actions"]');
      expect(navigation?.textContent).toContain('New row');
      expect(navigation?.textContent).toContain('Export…');
      // One way to each: the toolbar no longer draws its own triggers beside the view and the filter.
      expect((await fixture.getAllByRole('button')).filter(button => button.name === 'New row')).toHaveLength(1);
      await fixture.press(newRow);
      expect(await fixture.getByRole('button', { name: 'Stage row' })).toBeTruthy();
      // The header's "…" opens the same Export sheet as the selection bar, its actions pinned under the choices.
      await fixture.press(await fixture.findByRole('button', { name: 'Export…' }));
      expect(await fixture.getByRole('radio', { name: 'CSV' })).toBeTruthy();
      // The shared phone footer stacks them full width, the main action on top (Visual Check p311).
      expect(sheetFooterButtons('Export rows')).toEqual(['Save file…', 'Copy']);
    } finally { await fixture.dispose(); }
  });
  it('keeps the staged row and reads the table before another Apply when settlement is unknown', async () => {
    const connected = { ...descriptor, access: { canRead: true, canWrite: true } };
    const failureCause = { phase: 'action.routing.dispatch', errorClass: 'Error', errorCode: 'timeout', httpStatus: null } as const;
    const errorCode = 'outcome_unknown';
    const requestId = 'staged-apply-request';
    const apply = vi.fn(async () => ({
      ok: false as const, errorCode, error: 'The database did not acknowledge Apply.', effectAttempted: true, requestId, failureCause,
    }));
    const control = createPluginUiActionControlTestHost(apply);
    const read = daemonAnswers([connected], true);
    const rowsAction = databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1);
    let failReadback = false;
    const executeAction = vi.fn((request: Parameters<typeof read>[0]) => {
      if (failReadback && request.action === rowsAction) {
        return { ok: false, status: 'failed', code: 'database_transport_error' };
      }
      return read(request);
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'staged-apply-uncertain', mountNonce: 'staged-apply-uncertain' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(connected), executeAction, actionControl: control.handler,
        async presentActionFailure({ failure }) {
          expect(failure).toMatchObject({ errorCode, requestId, failureCause, effectAttempted: true });
          return { reason: 'The database did not acknowledge Apply.', nextStep: 'Reload the table to inspect the row.', technicalDetails: [] };
        },
      },
    });
    try {
      await pressRowAction(fixture, 'New row');
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      await act(async () => control.press('Apply 1 change'));
      expect(await fixture.getByRole('heading', { name: 'Review 1 change' })).toBeTruthy();
      expect(await fixture.getByRole('button', { name: 'Take back New row' })).toBeTruthy();
      await vi.waitFor(() => expect(document.body.textContent).toContain('The database did not acknowledge Apply.'));
      expect(await fixture.getByText('Reload the table to inspect the row.')).toBeTruthy();
      expect(control.presentation('Apply 1 change')).toBeUndefined();
      failReadback = true;
      await fixture.press(await fixture.getByRole('button', { name: 'Reload table' }));
      await fixture.findByRole('button', { name: 'Try again' });
      expect(control.presentation('Apply 1 change')).toBeUndefined();
      failReadback = false;
      executeAction.mockClear();
      await fixture.press(await fixture.getByRole('button', { name: 'Try again' }));
      await vi.waitFor(() => expect(executeAction.mock.calls.some(([request]) => request.action === rowsAction)).toBe(true));
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      expect(await fixture.getByRole('button', { name: 'Take back New row' })).toBeTruthy();
      expect(control.presentation('Apply 1 change')).toBeUndefined();
      expect(await fixture.getByText('A new row may already have been saved. Check the table, then take it back here. Add it again only if it’s missing.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Take back New row' }));
      await pressRowAction(fixture, 'New row');
      await fixture.press(await fixture.getByRole('button', { name: 'Stage row' }));
      await fixture.press(await fixture.findByRole('button', { name: 'Review' }));
      await vi.waitFor(() => expect(control.presentation('Apply 1 change')?.disabled).toBe(false));
      expect(apply).toHaveBeenCalledTimes(1);
    } finally { await fixture.dispose(); }
  });

  it('names the tables that point at an open row and opens their rows filtered to it', async () => {
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'incoming-reference', mountNonce: 'incoming-reference' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: true } }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await settle(20);
      await act(async () => { await fixture.press(await fixture.getByRole('button', { name: '48212' })); });
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Open invoice_lines rows that point here' }));
      await settle(20);
      expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({ subPath: 'data/public/invoice_lines' }));
    } finally { await fixture.dispose(); }
  });
  it('offers one Referenced by at the footer when one row is on screen', async () => {
    const replacePageLocation = vi.fn(async ({ subPath }: { subPath: string }) => subPath);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'incoming-footer', mountNonce: 'incoming-footer' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'Open invoice_lines rows that point at this row' }));
      await settle(20);
      expect(replacePageLocation).toHaveBeenCalledWith(expect.objectContaining({ subPath: 'data/public/invoice_lines' }));
    } finally { await fixture.dispose(); }
  });
  it('offers write login setup after a refused Console Write and leaves Run to the person', async () => {
    const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
    const connected = { ...descriptor, target, access: { canRead: true, canWrite: true } };
    const sql = 'CREATE TABLE invoices (id integer primary key)';
    let configured = false;
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => configured
      ? { ok: true as const, result: { ok: true, operation: 'statement.run', results: [] } }
      : { ok: false as const, errorCode: 'write_role_setup_required', error: 'Write login required' });
    const control = createPluginUiActionControlTestHost(write);
    const presentActionFailure = vi.fn<NonNullable<PluginUiTestkitHostHandlers['presentActionFailure']>>(async () => (
      { reason: 'This needs Manage on this computer.', nextStep: null, technicalDetails: [] }));
    const databaseWorkbench = {
      activityResource: () => { throw new Error('Unexpected Activity demand'); },
      lastLook: () => { throw new Error('Unexpected Last Look demand'); },
      renderWriteSetup: (input: { target: unknown; code: string; onConfigured(): void }) => {
        if (input.code !== 'write_role_setup_required') return null;
        expect(input).toMatchObject({ target });
        return <Button title="Set up write login" onPress={() => { configured = true; input.onConfigured(); }} />;
      },
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-write-setup', mountNonce: 'console-write-setup' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{ renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: () => null, databaseWorkbench }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(connected), executeAction: daemonAnswers([connected]), actionControl: control.handler,
        presentActionFailure,
        deviceState: request => ({ status: 'ready', value: request.operation === 'read' && request.key?.includes('database-console')
          ? { sql, history: [] } : null }),
      },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('radio', { name: 'Write' }));
      expect(await fixture.queryByRole('button', { name: 'Set up write login' })).toBeUndefined();
      await act(async () => control.press('Run'));
      expect(write.mock.calls[0]?.[0].input).toMatchObject({ target, mode: 'write', statements: [{ sql }] });
      await fixture.press(await fixture.getByRole('button', { name: 'Set up write login' }));
      expect(write).toHaveBeenCalledTimes(1);
      expect(await fixture.queryByRole('button', { name: 'Set up write login' })).toBeUndefined();
      await act(async () => control.press('Run'));
      expect(write.mock.calls[1]?.[0].input).toEqual(write.mock.calls[0]?.[0].input);
      expect(await fixture.getByText('Done')).toBeTruthy();
      // The answer to a write can be lost after the database took it: the person checks before repeating it.
      write.mockResolvedValueOnce({ ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown' });
      await act(async () => control.press('Run'));
      expect(await fixture.getByText('Workbench could not confirm the result, so check what changed in the database before trying again.')).toBeTruthy();
      expect(await fixture.queryByText('Nothing was changed.')).toBeUndefined();
      // Another person's computer refuses the Action itself: the host says which access is missing.
      const failureCause = { phase: 'execution_authorization', errorClass: 'HttpStatusError', errorCode: 'machine_manage_required', httpStatus: 403 } as const;
      write.mockResolvedValueOnce({ ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied', failureCause });
      await act(async () => control.press('Run'));
      await settle(5);
      expect(presentActionFailure.mock.calls.at(-1)?.[0].failure).toMatchObject({ errorCode: 'credential_scope_denied', failureCause });
      expect(await fixture.getByText('This needs Manage on this computer.')).toBeTruthy();
      expect(await fixture.getByText('Nothing was changed.')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it.each([
    ['outside the Environment editors', { kind: 'deployment_service', environment: { serverId: 'home', environmentId: 'env', projectSourceId: 'source' },
      deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' },
    'Write, Only this Environment’s database editors can make changes.'],
    // A connection shared for viewing belongs to no Environment.
    ['of a connection shared with their Team', { kind: 'connection', ownerAccountId: 'teammate', connectionId: 'shop' },
      'Write, You can view this database, but you can’t change it.'],
  ] as const)('explains why Write is unavailable to a Console viewer %s', async (_who, target, reason) => {
    const connected: DatabaseDescriptorV1 = { ...descriptor, target,
      access: { canRead: true, canWrite: false, reason: 'database_not_an_editor' } };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-non-editor', mountNonce: 'console-non-editor' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(connected), executeAction: daemonAnswers([connected]) },
    });
    try {
      await settle(20);
      expect(await fixture.getByRole('radio', { name: reason })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('offers one typed field per placeholder in the Console statement, text by default', async () => {
    const renderParameters = vi.fn();
    const initialSql = 'select number from invoices where customer_id = $1 and status = $2';
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-slots', mountNonce: 'console-slots' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => {
        const environment = projectHappierUiEnvironment(context.surface);
        const page = renderPage(context);
        if (!isValidElement<{ children: ReactNode }>(page)) throw new Error('Expected the mounted Workbench entry');
        return cloneElement(page, undefined, <HappierUiEnvironmentProvider environment={{ ...environment, localization: {
          ...environment.localization,
          translate: (key, fallback, values) => {
            if (key === 'plugins.database.console.parametersLead') renderParameters();
            return environment.localization.translate(key, fallback, values);
          },
        } }}>{page.props.children}</HappierUiEnvironmentProvider>);
      },
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath,
        deviceState: (request: { operation: string; key?: string }) => ({
          status: 'ready',
          value: request.operation === 'read' && request.key?.includes('database-console')
            ? { sql: initialSql, history: [] }
            : null,
        }),
      },
    });
    try {
      await settle(20);
      // Before the first run the answer's place says what fills it, never a blank pane (review D-5b).
      expect(await fixture.getByText('Run a statement to see its rows here.')).toBeTruthy();
      expect(await fixture.getByRole('textbox', { name: 'Value of $1' })).toBeTruthy();
      expect(await fixture.getByRole('textbox', { name: 'Value of $2' })).toBeTruthy();
      // The type is a quiet word qualifying the value, text until the person picks another.
      expect(await fixture.getByRole('button', { name: 'Type of $1: text' })).toBeTruthy();
      const editor = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')!;
      async function editDraft(draft: string) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, draft);
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(editor.value).toBe(draft);
      }
      renderParameters.mockClear();
      for (const suffix of [' ', '  ', '   ']) await editDraft(initialSql + suffix);
      const unchanged = renderParameters.mock.calls.length;
      await editDraft(initialSql + ' and invoice_key = $3');
      expect(await fixture.getByRole('textbox', { name: 'Value of $3' })).toBeTruthy();
      expect({ unchanged, changed: renderParameters.mock.calls.length - unchanged }).toEqual({ unchanged: 0, changed: 1 });
    } finally { await fixture.dispose(); }
  });
  it.each([390, 1440])('discloses and copies only the selected returned Console value at %d px', async width => {
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    const sql = 'SELECT row_id, payload FROM invoices';
    const prefix = 'Console value starts here ';
    const suffix = 'stored Console value ends here  ';
    const otherSuffix = 'other Console row ends here';
    const value = prefix + 'x'.repeat(1024 * 1024) + suffix;
    const other = prefix + 'y'.repeat(1024) + otherSuffix;
    const copied: string[] = [];
    const actions = createPluginUiActionControlTestHost(async request => {
      expect(request.input).toMatchObject({ operation: 'statement.run', mode: 'read', statement: { sql } });
      return { ok: true, result: { ok: true, operation: 'statement.run', results: [{
        columns: [
          { name: 'row_id', nativeType: 'int8', semanticType: 'integer' },
          { name: 'payload', nativeType: 'text', semanticType: 'text' },
        ],
        rows: [
          { cells: [{ type: 'integer', value: '173' }, { type: 'text', value }] },
          { cells: [{ type: 'integer', value: '249' }, { type: 'text', value: other }] },
        ],
        command: 'SELECT',
        durationMs: 42,
        completeness: { complete: true },
      }] } };
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'wide-console-result', mountNonce: 'wide-console-result' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: ({ code }) => <span>{code}</span>,
          renderIcon: () => null,
          renderMarkdown: () => null,
          renderPopover: () => null,
          renderActionControl: ({ control, presentation }) =>
            <Button title={presentation.title} disabled={!control || presentation.disabled}
              onPress={() => actions.press(presentation.title)} />,
        }}>
        {renderPage(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        executeAction: daemonAnswers([descriptor]),
        replacePageLocation: async ({ subPath }) => subPath,
        actionControl: actions.handler,
        deviceState: request => ({ status: 'ready', value: request.key?.includes('database-console') ? { sql, history: [] } : null }),
        writeClipboard: ({ value }) => { copied.push(value); },
      },
    });
    const hasText = (text: string) => document.body.textContent?.includes(text) === true;
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Run' }));
      await vi.waitFor(() => expect(hasText(prefix)).toBe(true));
      expect(hasText(suffix.trimEnd())).toBe(false);
      expect(hasText(otherSuffix)).toBe(false);

      const row = await fixture.queryByRole('button', { name: '173' });
      expect(row, 'a clipped Console result row can be opened').toBeDefined();
      await fixture.press(row!);
      expect(hasText(suffix.trimEnd())).toBe(false);
      expect(hasText(otherSuffix)).toBe(false);

      const disclose = await vi.waitFor(async () => {
        const target = await fixture.queryByRole('button', { name: 'Show full value for payload' });
        expect(target, 'the selected result offers the shared full-value disclosure').toBeDefined();
        return target!;
      });
      await fixture.press(disclose);
      await vi.waitFor(() => expect(hasText(suffix.trimEnd())).toBe(true));
      expect(hasText(otherSuffix)).toBe(false);
      await fixture.press(await fixture.findByRole('button', { name: 'Copy value' }));
      await vi.waitFor(() => expect(copied.length).toBe(1));
      expect(copied[0] === value, 'Copy preserves the exact returned value and trailing spaces').toBe(true);

      await fixture.press(await fixture.findByRole('button', { name: 'Hide full value for payload' }));
      expect(hasText(suffix.trimEnd())).toBe(false);
    } finally {
      await fixture.dispose();
      measured.mockRestore();
    }
  });
  it('lets the Console run bar wrap so Run and Explain stay reachable at large text', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-run-bar', mountNonce: 'console-run-bar' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath,
        deviceState: () => ({ status: 'ready', value: null }),
      },
    });
    try {
      await settle(20);
      // The bar that holds the Read/Write mode is the one that also holds Run and Explain.
      expect(await fixture.getByRole('radio', { name: 'Read' })).toBeTruthy();
      const mode = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(node => node.textContent?.trim() === 'Read');
      // The mode control shares its bar with Run and Explain, so a wrapping ancestor is the run bar.
      let bar = mode?.parentElement ?? null;
      while (bar && bar.style.flexWrap !== 'wrap') bar = bar.parentElement;
      expect(bar).not.toBeNull();
    } finally { await fixture.dispose(); }
  });
  it('opens a wide result row on a phone, so its last column can be read', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    const names = Array.from({ length: 10 }, (_, index) => `field_${index + 1}`);
    const actions = createPluginUiActionControlTestHost(async () => ({ ok: true, result: { ok: true, operation: 'statement.run', results: [{
      columns: names.map(name => ({ name, nativeType: 'text', semanticType: 'text' })),
      rows: [{ cells: names.map((_, index) => ({ type: 'text', value: `value ${index + 1}` })) }],
      command: 'SELECT', completeness: { complete: true } }] } }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-result', mountNonce: 'phone-result' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath,
        actionControl: actions.handler,
        deviceState: request => ({ status: 'ready', value: request.key?.includes('database-console')
          ? { sql: 'SELECT * FROM wide', history: [] } : null }) },
    });
    try {
      await settle(20);
      await act(async () => { await actions.press('Run'); });
      await settle(20);
      expect(document.body.textContent).toContain('value 1');
      expect(document.body.textContent).not.toContain('value 10');
      await fixture.press(await fixture.getByRole('button', { name: 'value 1' }));
      await settle(20);
      expect(document.body.textContent).toContain('field_10');
      expect(document.body.textContent).toContain('value 10');
    } finally { width.mockRestore(); await fixture.dispose(); }
  });
  it('exports a Console result as CSV or JSON and says when it is not the whole result', async () => {
    const sql = 'SELECT code, note FROM coupons';
    const columns = [{ name: 'code', nativeType: 'text', semanticType: 'text' }, { name: 'note', nativeType: 'text', semanticType: 'text' }];
    const row = (code: string, note: string) => ({ cells: [{ type: 'text', value: code }, { type: 'text', value: note }] });
    const answers = [
      { columns, rows: [row('SPRING', 'ten, off'), row('SUMMER', 'free')], completeness: { complete: false, reason: 'page', continuation: {
        kind: 'rerun', snapshot: false, input: 'original',
        demand: { rows: CONSOLE_RESULT_PAGE_ROWS, window: { kind: 'rows', offset: CONSOLE_RESULT_PAGE_ROWS } } } } },
      { columns, rows: [row('WINTER', 'last')], completeness: { complete: true } },
      { columns, rows: [row('ONLY', 'one')], completeness: { complete: true } },
      { columns, rows: [], completeness: { complete: true } },
      { columns: [], rows: [], affectedRows: '3', completeness: { complete: true } },
    ];
    const saved: { fileName: string; source: { text: string } }[] = [];
    const actions = createPluginUiActionControlTestHost(async request => {
      if (request.action === 'files.save') {
        saved.push(request.input as unknown as typeof saved[number]);
        return { ok: true, result: null };
      }
      return { ok: true, result: projectNativeJsonValueForTransport(DatabaseOperationResultV1Schema.parse(
        { ok: true, operation: 'statement.run', results: [answers.shift()] })) };
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-export', mountNonce: 'console-export' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
        renderPopover: input => input.open ? phoneSheet(input, 240) : null,
        renderActionControl: ({ presentation }) => <Button title={presentation.title} onPress={() => {}} />,
      }}>{renderPage(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath,
        actionControl: actions.handler,
        deviceState: request => ({ status: 'ready', value: request.key?.includes('database-console') ? { sql, history: [] } : null }) },
    });
    const press = async (title: string) => { await act(async () => { await actions.press(title); }); await settle(20); };
    const openExport = async () => {
      if (!await fixture.queryByRole('radio', { name: 'CSV' })) await fixture.press(await fixture.getByRole('button', { name: 'Export…' }));
    };
    try {
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Export…' })).toBeFalsy();
      await press('Run');
      await openExport();
      expect(document.body.textContent).toContain('2 loaded · not the whole result');
      expect(document.body.textContent).not.toContain('whole table');
      await press('Save file…');
      expect(saved.at(-1)).toMatchObject({ fileName: 'database-rows.csv', source: { text: 'code,note\r\nSPRING,"ten, off"\r\nSUMMER,free' } });
      await fixture.press(await fixture.getByRole('radio', { name: 'JSON' }));
      await press('Save file…');
      expect(saved.at(-1)!.fileName).toBe('database-rows.json');
      expect(JSON.parse(saved.at(-1)!.source.text)).toMatchObject({ columns,
        rows: [row('SPRING', 'ten, off'), row('SUMMER', 'free')], completeness: { complete: false } });
      // The last page answers "complete", but the rows before it are not in this file.
      await press('Next page');
      await openExport();
      expect(document.body.textContent).toContain('1 loaded · not the whole result');
      await fixture.press(await fixture.getByRole('radio', { name: 'JSON' }));
      await press('Save file…');
      expect(JSON.parse(saved.at(-1)!.source.text)).toMatchObject({ rows: [row('WINTER', 'last')], completeness: { complete: false } });
      await press('Run');
      await openExport();
      expect(document.body.textContent).toContain('1 row · the whole result');
      // Nothing to take along: no rows, or a statement that answers without columns.
      for (const outcome of ['No rows', '3 rows changed']) {
        await press('Run');
        expect(document.body.textContent).toContain(outcome);
        expect(await fixture.queryByRole('button', { name: 'Export…' })).toBeFalsy();
      }
    } finally { await fixture.dispose(); }
  });
  it('opens the scoped History menu from the phone run bar and disables it when cleared', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390);
    const actions = createPluginUiActionControlTestHost(async () => ({ ok: true, result: null }));
    const device = createPluginDeviceStorageFixture();
    const phoneChrome = { showsTitle: true, publishTitle: () => {},
      renderNavigationActions: (actions: ReactNode) => <div data-testid="phone-navigation-actions">{actions}</div> };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'phone-history', mountNonce: 'phone-history' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <HappierPageChromeProvider chrome={phoneChrome}>
        <PluginUiHostPresentationScope
          environment={projectHappierUiEnvironment(context.surface)}
          presentationHost={{
            renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
            renderPopover: input => input.open ? phoneSheet(input, 240) : null,
            renderActionControl: ({ control, presentation }) =>
              <Button title={presentation.title} disabled={!control || presentation.disabled}
                onPress={() => { void actions.press(presentation.title); }} />,
          }}>{renderPage(context)}</PluginUiHostPresentationScope>
      </HappierPageChromeProvider>,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), replacePageLocation: async ({ subPath }) => subPath,
        actionControl: actions.handler,
        confirm: async () => true,
        deviceState: request => {
          if (!request.key?.includes('database-console')) return { status: 'ready', value: null };
          const result = device.request(request);
          if (request.operation === 'read' && result.status === 'ready' && result.value === null) {
            const draft = { sql: '', history: [{ sql: 'SELECT 1 AS first' }] };
            device.request({ ...request, operation: 'write', value: draft });
            return { status: 'ready', value: draft };
          }
          return result;
        } },
    });
    const header = () => document.querySelector('[data-testid="phone-navigation-actions"]')?.textContent ?? '';
    try {
      await settle(20);
      expect(header()).not.toContain('History');
      const actionBar = document.querySelector('[data-testid="database-console-run-bar"]');
      expect(actionBar?.textContent).toContain('History');
      expect(actionBar?.textContent).toContain('Explain');
      expect(actionBar?.textContent).toContain('Run');
      await fixture.press(await fixture.getByRole('button', { name: 'History' }));
      expect(await fixture.findByRole('menuitem', { name: 'SELECT 1 AS first' })).toBeTruthy();
      expect(await fixture.getByRole('group', { name: 'On this device · statements only' })).toBeTruthy();
      await fixture.press(await fixture.getByRole('menuitem', { name: 'Clear history' }));
      await settle(20);
      // Clearing closes the list and the action bar offers no empty menu.
      expect(await fixture.queryByRole('menuitem', { name: 'Clear history' })).toBeUndefined();
      expect(actionBar?.textContent).toContain('No history yet');
      expect(await fixture.queryByRole('button', { name: 'History' })).toBeUndefined();
      expect((await fixture.getByRole('button', { name: 'No history yet' })).state?.disabled).toBe(true);
    } finally { width.mockRestore(); await fixture.dispose(); }
  });
  it('loads the selected statement from a large Console history', async () => {
    const history = Array.from({ length: 500 }, (_, index) => ({ sql: `SELECT ${index + 10_000}` }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'history-window', mountNonce: 'history-window' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'console',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]),
        deviceState: request => ({ status: 'ready', value: request.key?.includes('database-console') ? { sql: '', history } : null }) },
    });
    try {
      await settle(20);
      await fixture.press(await fixture.getByRole('button', { name: 'History' }));
      const first = await fixture.getByRole('menuitem', { name: 'SELECT 10499' });
      await fixture.press(first);
      expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')?.value).toBe(first.name);
      expect(await fixture.queryByRole('menuitem', { name: first.name })).toBeUndefined();
    } finally { await fixture.dispose(); }
  });

  it('clears only the open Environment history after device storage accepts the change', async () => {
    const device = createPluginDeviceStorageFixture();
    const confirm = vi.fn<NonNullable<PluginUiTestkitHostHandlers['confirm']>>()
      .mockResolvedValueOnce(false).mockResolvedValue(true);
    let storageUnavailable = false;
    let dispatched = false;
    const nextStatement = 'SELECT 907';
    const actions = createPluginUiActionControlTestHost(async request => {
      expect(request.input).toMatchObject({ operation: 'statement.run', mode: 'read', statement: { sql: nextStatement } });
      dispatched = true;
      return { ok: true, result: { ok: true, operation: 'statement.run', results: [{
        columns: [{ name: 'code', nativeType: 'int8', semanticType: 'integer' }],
        rows: [{ cells: [{ type: 'integer', value: '907' }] }],
        command: 'SELECT',
        durationMs: 42,
        completeness: { complete: true },
      }] } };
    });
    const open = async (environmentId: string, instanceId: string) => {
      const target = { kind: 'deployment_service', environment: { serverId: 'home', environmentId, projectSourceId: 'source' },
        deploymentId: 'deployment', targetLinkId: 'link', serviceId: 'postgres', database: 'billing_dev' } as const;
      const connected: DatabaseDescriptorV1 = { ...descriptor, target };
      return createPluginUiTestkit({
        identity: { instanceId, mountNonce: instanceId },
        authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
        subPath: encodeWorkbenchSubPath({ mode: 'console' }, target),
        surfaceContext: createSurfaceContextFixture({ mountId: instanceId, mount: { kind: 'destination', destination: {
          pluginId: 'happier.database', localId: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID,
        }, container: 'appPage' }, target: { kind: 'deploymentEnvironment', ...target.environment, controllerMachineId: 'owner-machine' } }),
        adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true, actionBindings: { commit: actions.commit } }),
        handlers: { ...connectionResourceHandlers(connected), executeAction: daemonAnswers([connected]), confirm,
          actionControl: actions.handler,
          deviceState(request) {
            if (!request.key?.includes('database-console')) return { status: 'ready', value: null };
            if (request.operation !== 'read' && storageUnavailable) return { status: 'unavailable', reason: 'storage_unavailable' };
            const result = device.request(request);
            if (request.operation === 'read' && result.status === 'ready' && result.value === null) {
              const draft = { sql: 'SELECT 42', history: [{ sql: `SELECT '${environmentId}'` }] };
              device.request({ ...request, operation: 'write', value: draft });
              return { status: 'ready', value: draft };
            }
            return result;
          },
        },
      });
    };
    const other = await open('env-b', 'history-b');
    try {
      await settle(20);
      await other.press(await other.getByRole('button', { name: 'History' }));
      expect(await other.getByRole('menuitem', { name: "SELECT 'env-b'" })).toBeTruthy();
    } finally { await other.dispose(); }

    const page = await open('env-a', 'history-a');
    try {
      await settle(20);
      await page.press(await page.getByRole('button', { name: 'History' }));
      const clear = async () => {
        await page.press(await page.getByRole('menuitem', { name: 'Clear history' }));
        await settle();
      };
      await clear();
      expect(confirm).toHaveBeenCalledOnce();
      expect(await page.getByRole('menuitem', { name: "SELECT 'env-a'" })).toBeTruthy();

      storageUnavailable = true;
      await clear();
      expect(await page.getByText("Couldn't clear your history. Try again.")).toBeTruthy();
      expect(document.body.textContent).not.toContain('storage_unavailable');
      expect(await page.getByRole('menuitem', { name: "SELECT 'env-a'" })).toBeTruthy();

      storageUnavailable = false;
      await clear();
      expect(await page.queryByRole('menuitem', { name: 'Clear history' })).toBeFalsy();
      expect(await page.queryByRole('button', { name: 'History' })).toBeFalsy();
      expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')?.value).toBe('SELECT 42');
    } finally { await page.dispose(); }

    const reopened = await open('env-a', 'history-a-reloaded');
    try {
      await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')?.value).toBe('SELECT 42'));
      expect(await reopened.queryByRole('button', { name: 'History' })).toBeFalsy();
      const editor = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, nextStatement);
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { await actions.press('Run'); });
      expect(dispatched).toBe(true);
      await settle(20);
      expect(await reopened.getByText('907')).toBeTruthy();
      await reopened.press(await reopened.getByRole('button', { name: 'History' }));
      const historyItems = await reopened.getAllByRole('menuitem');
      expect(historyItems.filter(item => item.name?.startsWith(nextStatement))).toHaveLength(1);
      expect(await reopened.queryByRole('menuitem', { name: "SELECT 'env-a'" })).toBeFalsy();
      await reopened.press(await reopened.getByRole('menuitem', { name: 'Clear history' }));
      await settle(20);
      expect(await reopened.queryByRole('button', { name: 'History' })).toBeFalsy();
    } finally { await reopened.dispose(); }
    const clearedAgain = await open('env-a', 'history-a-cleared-again');
    try {
      await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')?.value).toBe(nextStatement));
      expect(await clearedAgain.queryByRole('button', { name: 'History' })).toBeFalsy();
    } finally { await clearedAgain.dispose(); }
    const otherReopened = await open('env-b', 'history-b-reloaded');
    try {
      await settle(20);
      await otherReopened.press(await otherReopened.getByRole('button', { name: 'History' }));
      expect(await otherReopened.getByRole('menuitem', { name: "SELECT 'env-b'" })).toBeTruthy();
    } finally { await otherReopened.dispose(); }
  });

  it('settles a mounted Console Run and saves it to History', async () => {
    type Control = Parameters<NonNullable<PluginUiTestkitHostHandlers['actionControl']>>[0];
    let run: Control | undefined;
    let explain: Control | undefined;
    let analyze: Control | undefined;
    let switchToReadWhileRunning: (() => Promise<void>) | undefined;
    const connected = { ...descriptor, origin: { label: 'Supabase' }, access: { canRead: true, canWrite: true } };
    const sql = 'SELECT id, customer_id, invoice_key, total FROM invoices';
    const mountId = 'console-run';
    const sharedScope = createMountedTestScope();
    const daemon = daemonAnswers([connected]);
    const renderResult = vi.fn();
    const renderHeader = vi.fn();
    let setSelection: (value: { start: number; end: number }) => void;
    const device = createPluginDeviceStorageFixture();
    let retired = false;
    const deviceState = vi.fn<NonNullable<PluginUiTestkitHostHandlers['deviceState']>>(request => {
      if (!request.key?.includes('database-console')) return { status: 'ready', value: null };
      if (retired) throw new Error('Device storage retired');
      const result = device.request(request);
      if (request.operation === 'read' && result.status === 'ready' && result.value === null) {
        const draft = { sql, history: [] };
        device.request({ ...request, operation: 'write', value: draft });
        return { status: 'ready', value: draft };
      }
      return result;
    });
    const readSaved = (): unknown => JSON.parse([...device.values.values()][0] ?? 'null');
    function MountedConsole(context: RenderContext) {
      const targetKey = databaseTargetKey(connected);
      // Hide this mount before retiring its device-state capability.
      const closing = context.surface.reducedMotion === true;
      useEffect(() => { retired = closing; }, [closing]);
      const instance = useWorkbenchMount(context, closing ? null : { scope, descriptor: connected }, {
        targetKey, mode: 'console', sort: [], columns: [], page: { rows: 50, offset: 0 }, fkTrail: [],
      }, { pageLocation: false });
      useMountedWorkbenchAddress(context, instance, targetKey);
      if (instance) setSelection = instance.console(targetKey).setSelection;
      const environment = projectHappierUiEnvironment(context.surface);
      const measuredEnvironment = { ...environment, localization: {
        ...environment.localization,
        translate: ((key, fallback, values) => {
          if (key === 'plugins.database.console.result') renderResult();
          if (key === 'plugins.database.console.title') renderHeader();
          return environment.localization.translate(key, fallback, values);
        }) satisfies typeof environment.localization.translate,
      } };
      return instance && <WorkbenchProvider instance={instance}>
        <HappierUiEnvironmentProvider environment={measuredEnvironment}>
          <DatabaseConsole targetKey={targetKey} />
        </HappierUiEnvironmentProvider>
      </WorkbenchProvider>;
    }
    const surface = createSurfaceContextFixture({ mountId, mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'console-run', mountNonce: 'console-run' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: defineUiSurface(MountedConsole),
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: connected }), subPath: 'console',
      surfaceContext: surface,
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true, ephemeralSharedScope: sharedScope }),
      handlers: {
        ...connectionResourceHandlers(connected), executeAction: request => request.action === databaseActionLocalIdV1(DATABASE_ACCESS_READ_ACTION_ID_V1)
          ? { setBy: 'machine', agentAccess: 'read', access: { canRead: true, canWrite: true } }
          : daemon(request),
        replacePageLocation: async ({ subPath }) => subPath,
        readMachineDisplayName: async () => ({ status: 'ready', displayName: 'Dev Machine' }),
        deviceState,
        notify: () => {},
        async actionControl(control) {
          const { request } = control;
          if (request.kind === 'bind' && request.presentation.title === 'Run') run = control;
          if (request.kind === 'bind' && request.presentation.title === 'Explain') explain = control;
          if (request.kind === 'bind' && request.presentation.title === 'Analyze') analyze = control;
          if (request.kind !== 'prepared') return;
          if (request.requestId === 'analyze-console') {
            expect(request.preparation?.input).toMatchObject({ mode: 'analyze', accessMode: 'read', statement: { sql } });
            return { ok: true, result: { ok: true, operation: 'statement.explain', format: 'text',
              plan: 'Seq Scan on invoices  (cost=0.00..21.40 rows=1140 width=32) (actual time=0.022..0.036 rows=1 loops=1)\nPlanning Time: 0.151 ms\nExecution Time: 0.065 ms',
              completeness: { complete: true } } };
          }
          if (request.requestId === 'run-invalid-console') {
            expect(request.preparation?.input).toMatchObject({ statement: { sql } });
            return { ok: true, result: { ok: false, status: 'failed', code: 'database_engine_error', cause: {
              source: 'engine', code: '42601', message: 'syntax error at or near "WHERE"', position: 13, statementIndex: 0,
              hint: 'Use the column i.due_at.',
            } } };
          }
          if (request.requestId === 'run-read-refused') {
            expect(request.preparation?.input).toMatchObject({ mode: 'read', statement: { sql: 'INSERT INTO public.invoices SELECT NULL WHERE false' } });
            return { ok: true, result: { ok: false, status: 'failed', code: 'database_engine_error', cause: {
              source: 'engine', code: '25006', message: 'cannot execute INSERT in a read-only transaction', statementIndex: 0,
            } } };
          }
          if (request.requestId === 'run-read-refused') {
            expect(request.preparation?.input).toMatchObject({ mode: 'read', statement: { sql: 'INSERT INTO public.invoices SELECT NULL WHERE false' } });
            return { ok: true, result: { ok: false, status: 'failed', code: 'database_engine_error', cause: {
              source: 'engine', code: '25006', message: 'cannot execute INSERT in a read-only transaction', statementIndex: 0,
            } } };
          }
          const refusedBeforeTheServer = { 'refused-write': 'statement_changes_database',
            'refused-transaction': 'mysql_transaction_control', 'refused-incomplete': 'incomplete_sql_input' }[request.requestId];
          if (refusedBeforeTheServer) {
            return { ok: true, result: { ok: false, status: 'failed', code: 'unsupported_action', reason: refusedBeforeTheServer } };
          }
          if (request.requestId === 'run-unknown-write') {
            expect(request.preparation?.input).toMatchObject({ mode: 'write' });
            await switchToReadWhileRunning?.();
          }
          if (request.requestId === 'run-unknown-console' || request.requestId === 'run-unknown-write') {
            return { ok: true, result: { ok: false, status: 'outcome_unknown', code: 'database_outcome_unknown', cause: {
              source: 'transport', code: 'ECONNRESET', message: 'Connection reset during COMMIT',
            } } };
          }
          if (request.requestId === 'run-stopped-waiting') {
            return { ok: true, result: { ok: false, status: 'outcome_unknown', code: 'database_outcome_unknown', cause: {
              source: 'transport', code: 'database_query_stopped_waiting', message: 'The query may still be running.',
            } } };
          }
          if (request.requestId === 'run-selection') {
            expect(request.preparation?.input).toMatchObject({ statement: { sql: 'SELECT id' } });
            return { ok: true, result: { ok: true, operation: 'statement.run', results: [] } };
          }
          if (request.requestId !== 'run-console') return;
          expect(request.preparation?.input).toMatchObject({ statement: { sql } });
          return { ok: true, result: { ok: true, operation: 'statement.run', results: [{
            columns: ['id', 'customer_id', 'invoice_key', 'total'].map(name => ({ name, nativeType: 'int8', semanticType: 'integer' })),
            rows: [{ cells: ['1001', '2002', '3003', '4004'].map(value => ({ type: 'integer', value })) }],
            command: 'SELECT',
            durationMs: 301.34,
            completeness: { complete: true },
          }] } };
        },
      },
    });
    try {
      await settle(20);
      if (!run) throw new Error('Console did not offer Run');
      expect(await fixture.getByText('runs on Dev Machine')).toBeTruthy();
      expect(run.request).toMatchObject({ action: databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1) });
      expect(explain?.request).toMatchObject({ action: databaseActionLocalIdV1(DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1) });
      expect(analyze?.request).toMatchObject({ action: databaseActionLocalIdV1(DATABASE_STATEMENT_EXPLAIN_ACTION_ID_V1) });
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-console' }); });
      await settle(20);
      expect(await fixture.getByText('1001')).toBeTruthy();
      expect(await fixture.getByText('2002 · 3003 · 4,004')).toBeTruthy();
      // One duration format: no decimals that come and go between runs (DESIGN-ACCEPT-DBW-1214 round 4, 16).
      expect(await fixture.queryByText('1 row · 301 ms')).toBeDefined();
      expect(renderResult).toHaveBeenCalled();
      // An ordinary result retains its resting grid and does not announce a selection when focused by a press.
      const ordinaryResult = await fixture.getByRole('button', { name: '1001' });
      const row = Array.from(document.querySelectorAll<HTMLElement>('[role="row"]'))
        .find(node => node.textContent?.includes('2002 · 3003 · 4,004'));
      expect(row?.getAttribute('aria-selected')).toBe('false');
      await fixture.press(ordinaryResult);
      expect(row?.getAttribute('aria-selected'), 'ordinary Console results stay unselected when pressed').toBe('false');
      renderResult.mockClear();
      renderHeader.mockClear();
      deviceState.mockClear();
      const editor = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')!;
      async function editDraft(draft: string) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, draft);
          editor.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(editor.value).toBe(draft);
      }
      for (const draft of [sql + ' ', sql + '  ', sql + '   ']) await editDraft(draft);
      await vi.waitFor(() => {
        expect(readSaved()).toEqual({ sql: sql + '   ', history: [{ sql, finishedAt: expect.any(Number), rowCount: '1' }] });
      });
      expect({
        writes: deviceState.mock.calls.filter(([request]) => request.operation === 'update').length,
        resultRenders: renderResult.mock.calls.length,
        headerRenders: renderHeader.mock.calls.length,
      }).toEqual({ writes: 1, resultRenders: 0, headerRenders: 0 });
      await editDraft(sql);
      await fixture.press(await fixture.getByRole('button', { name: 'History' }));
      expect(document.body.textContent).toContain(' · 1 row');
      await fixture.press(await fixture.getByRole('button', { name: 'History' }));

      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-invalid-console' }); });
      await settle();
      // A positioned engine error leads with the line it points at (lab dbConsole/error "Line 6: …").
      expect(await fixture.queryByText('Line 1: syntax error at or near "WHERE"')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain('database_engine_error');
      expect(document.body.textContent).toContain('42601');
      expect(document.body.textContent).toContain('Use the column i.due_at.');
      expect(readSaved()).toMatchObject({ history: [
        { sql, finishedAt: expect.any(Number), rowCount: '1' },
        { sql, finishedAt: expect.any(Number), failed: true },
      ] });

      await editDraft('INSERT INTO public.invoices SELECT NULL WHERE false');
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-read-refused' }); });
      await settle();
      expect(await fixture.queryByText('This statement changes the database. Choose Write to run it.')).toBeTruthy();
      if (!document.body.textContent?.includes('25006')) await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain('25006');
      await editDraft(sql);
      for (const [requestId, sentence] of [
        ['refused-write', 'This statement changes the database. Choose Write to run it.'],
        ['refused-transaction', 'The Console runs every statement in a transaction of its own, so this one can’t run here.'],
        ['refused-incomplete', 'This SQL isn’t complete. Look for an open quote or comment.'],
      ] as const) {
        await act(async () => { run?.publish({ kind: 'prepare', requestId }); });
        await settle();
        expect(await fixture.queryByText(sentence), requestId).toBeTruthy();
      }

      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-unknown-console' }); });
      await settle();
      // A lost answer to a read is run again.
      expect(await fixture.queryByText('The connection dropped before the answer came back. Run it again.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain('Connection reset during COMMIT');
      expect(await fixture.queryByText('Nothing was changed.')).toBeFalsy();
      // A lost answer to a write is checked first, also once the Console is back in Read, whenever that happened.
      const runAgain = 'The connection dropped before the answer came back. Run it again.';
      const checkFirst = 'Workbench could not confirm the result, so check what changed in the database before trying again.';
      const choose = async (name: string) => { await fixture.press(await fixture.getByRole('radio', { name })); await settle(); };
      await choose('Write');
      expect(await fixture.queryByText(runAgain), 'a read stays a read').toBeTruthy();
      switchToReadWhileRunning = () => choose('Read');
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-unknown-write' }); });
      await settle(20);
      expect(await fixture.queryByText(checkFirst), 'switched while it ran').toBeTruthy();
      switchToReadWhileRunning = undefined;
      await choose('Write');
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-unknown-write' }); });
      await settle();
      await choose('Read');
      expect(await fixture.queryByText(checkFirst), 'switched afterwards').toBeTruthy();
      expect(await fixture.queryByText(runAgain)).toBeFalsy();
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-stopped-waiting' }); });
      await settle();
      expect(await fixture.getByText('Stopped waiting. This query may still finish on Supabase.')).toBeTruthy();
      expect(await fixture.queryByText('Stopped. Nothing was changed.')).toBeFalsy();

      renderHeader.mockClear();
      for (const at of [2, 4, 6]) await act(async () => setSelection({ start: at, end: at }));
      expect(renderHeader).toHaveBeenCalledTimes(0);
      await act(async () => setSelection({ start: 0, end: 'SELECT id'.length }));
      await act(async () => { run?.publish({ kind: 'prepare', requestId: 'run-selection' }); });
      await settle();
      expect(await fixture.getByText('Done')).toBeTruthy();

      await act(async () => setSelection({ start: 0, end: 0 }));
      await act(async () => { analyze?.publish({ kind: 'prepare', requestId: 'analyze-console' }); });
      await settle(20);
      expect(await fixture.getByText('Seq Scan')).toBeTruthy();

      const lastEdit = 'SELECT 42 AS last_edit';
      await editDraft(lastEdit);
      await fixture.updateSurface({ ...surface, reducedMotion: true });
      expect(readSaved()).toMatchObject({ sql: lastEdit });
      retired = false;
      await fixture.updateSurface({ ...surface, reducedMotion: false });
      await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Code"]')?.value).toBe(lastEdit));
    } finally { await fixture.dispose(); }
  });
  it('replaces the dotenv row in mounted Dev servers when the worktree bindings change', async () => {
    const dotenv: DatabaseDescriptorV1 = {
      ...descriptor,
      label: '.env · DATABASE_URL',
      origin: { label: '.env' },
      target: { ...scope, kind: 'worktree', source: { kind: 'env_file', path: '.env', variable: 'DATABASE_URL' } },
    };
    const beforeStart = daemonAnswers([dotenv]);
    const afterStart = daemonAnswers([descriptor]);
    let running = false;
    let serviceChanged: (() => void) | undefined;
    const databaseWorkbench = {
      useActivityRefreshIntervalMs: () => 0,
      useActivityMachineOffline: () => false,
      activityResource: () => { throw new Error('No database is open'); },
      lastLook: () => { throw new Error('No database is open'); },
      useWorktreeTargetChanges(worktree: typeof scope | null, changed: () => void) {
        useEffect(() => {
          if (!worktree) return;
          serviceChanged = changed;
          return () => { serviceChanged = undefined; };
        }, [worktree, changed]);
      },
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'service-start', mountNonce: 'service-start' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null, databaseWorkbench,
      }}>{renderPanel(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination',
        destination: { pluginId: 'happier.database', localId: 'databases-panel' }, container: 'servicesPanel' },
        target: { kind: 'services' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { executeAction: request => (running ? afterStart : beforeStart)(request) },
    });
    try {
      await settle();
      const buttonNames = async () => (await fixture.getAllByRole('button')).map(button => button.name ?? '').join('\n');
      expect(await buttonNames()).toContain('.env · DATABASE_URL');
      expect(afterStart).not.toHaveBeenCalled();
      await act(async () => {
        running = true;
        serviceChanged?.();
      });
      await settle();
      expect(await buttonNames()).toContain('billing_dev');
      expect(await buttonNames()).not.toContain('.env · DATABASE_URL');
      expect(afterStart).toHaveBeenCalledTimes(1);
    } finally { await fixture.dispose(); }
    expect(serviceChanged).toBeUndefined();
  });

  it.each(['servicesPanel', 'rightSidebarTab'] as const)('keeps discovered databases and exposes Retry when refresh fails on %s', async container => {
    const refusal = new PluginError({ code: 'database_machine_unavailable', message: 'The selected machine could not list databases.' });
    const initial = daemonAnswers([descriptor]);
    const refreshed = daemonAnswers([{ ...descriptor, label: 'Refreshed billing database' }]);
    let catalogue = initial;
    let catalogueError: PluginError | undefined;
    let onBindingsChange: (() => void) | undefined;
    const databaseWorkbench = {
      useActivityRefreshIntervalMs: () => 0,
      useActivityMachineOffline: () => false,
      activityResource: () => { throw new Error('No database activity is open'); },
      lastLook: () => { throw new Error('No database activity is open'); },
      useWorktreeTargetChanges(worktree: typeof scope | null, changed: () => void) {
        useEffect(() => {
          if (!worktree) return;
          onBindingsChange = changed;
          return () => { onBindingsChange = undefined; };
        }, [worktree, changed]);
      },
    };
    const render = container === 'servicesPanel' ? renderPanel : renderRail;
    const targetList = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
    const executeAction = vi.fn(async (request: PluginUiTestkitExecuteActionInput) => {
      if (request.action === targetList && catalogueError) throw catalogueError;
      return catalogue(request);
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: container, mountNonce: 'target-refresh-refusal' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: input => input.open ? phoneSheet(input, 240) : null, databaseWorkbench,
        }}>
        {render(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: container === 'servicesPanel' ? 'databases-panel' : 'database-session-rail',
      }, container }, target: container === 'servicesPanel' ? { kind: 'services' } : { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('billing_dev')).toBeTruthy();
      expect(onBindingsChange).toBeDefined();
      catalogueError = refusal;
      await act(async () => onBindingsChange?.());
      expect(await fixture.getByText('billing_dev')).toBeTruthy();
      await fixture.press(await fixture.findByRole('button', { name: 'Details' }));
      expect(await fixture.getByText('database_machine_unavailable')).toBeTruthy();
      catalogueError = undefined;
      catalogue = refreshed;
      await fixture.press(await fixture.findByRole('button', { name: 'Try again' }));
      await settle();
      expect(await fixture.getByText('Refreshed billing database')).toBeTruthy();
      expect((await fixture.getAllByRole('button')).map(button => button.name)).not.toContain('Try again');
      expect(executeAction.mock.calls.filter(([request]) => request.action === targetList)).toHaveLength(3);
    } finally { await fixture.dispose(); }
  });

  it('lists the checkout’s databases on Dev servers and opens the chosen one in the workbench', async () => {
    const serviceId = 'project-service:b23fd0716317c5857e0d65711ce1c98926fdc5a05b5edd1856ead753c530a445';
    const captured = {
      ...descriptor,
      label: 'capture · DATABASE_URL',
      databaseName: 'capture_db', engineVersion: '16.4',
      origin: { label: 'capture' },
      target: { ...scope, source: { kind: 'service', serviceId, variable: 'DATABASE_URL' } },
    } satisfies DatabaseDescriptorV1;
    const executeAction = daemonAnswers([descriptor, captured]);
    const openSurface = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSurface']>>(async () => {});
    const readMachineDisplayName = vi.fn(async () => ({ status: 'ready' as const, displayName: 'Dev Machine' }));
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'panel', mountNonce: 'panel' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPanel,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({
        mount: {
          kind: 'destination',
          destination: {
            pluginId: 'happier.database',
            localId: 'databases-panel',
          },
          container: 'servicesPanel',
        },
        target: { kind: 'services' },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { executeAction, openSurface, readMachineDisplayName },
    });
    try {
      await settle();
      // Capture has one control owner, the Dev servers capture view: the panel draws no second control set.
      await expect(fixture.queryByText('Local capture')).resolves.toBeUndefined();
      expect(await fixture.getByText('capture · DATABASE_URL')).toBeTruthy();
      expect(document.body.textContent).toContain('PostgreSQL 16.4 · capture_db');
      expect(readMachineDisplayName).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain(serviceId);
      await act(async () => {
        const row = (await fixture.getAllByRole('button')).find(button => button.name?.includes('billing_dev'));
        expect(row).toBeDefined();
        await fixture.press(row!);
      });
      expect(openSurface).toHaveBeenCalledWith(
        expect.objectContaining({
          view: expect.objectContaining({ localId: WORKBENCH_PAGE_VIEW_ID }),
          // The database's root: the Overview beside the rail, and on a phone the rail itself (lab tablesp).
          subPath: `~run-on/home/machine/installation/${encodeWorkbenchRootSubPath(descriptor.target,
            { engine: 'postgresql', label: 'billing_dev', origin: 'web' })}`,
        }),
      );
      expect(openSurface.mock.lastCall?.[0]).not.toHaveProperty('input');
    } finally {
      await fixture.dispose();
    }
  });

  it('says plainly when the checkout’s services name no database', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'empty', mountNonce: 'empty' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPanel,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({
        mount: {
          kind: 'destination',
          destination: {
            pluginId: 'happier.database',
            localId: 'databases-panel',
          },
          container: 'servicesPanel',
        },
        target: { kind: 'services' },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { executeAction: daemonAnswers([]) },
    });
    try {
      expect(await fixture.getByText('No databases found in this checkout’s services')).toBeTruthy();
    } finally {
      await fixture.dispose();
    }
  });

  it.each([
    ['servicesPanel', 'checked'], ['rightSidebarTab', 'checked'],
    ['servicesPanel', 'skipped'], ['rightSidebarTab', 'skipped'],
    ['servicesPanel', 'partial'], ['rightSidebarTab', 'partial'],
    ['servicesPanel', 'legacy'], ['rightSidebarTab', 'legacy'],
  ] as const)('discloses a typed target-list refusal and shows discovery after Retry on %s (%s)', async (container, discovery) => {
    const refusal = new PluginError({ code: 'database_machine_unavailable', message: 'The selected machine could not list databases.' });
    let reachable = false;
    const render = container === 'servicesPanel' ? renderPanel : renderRail;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: container, mountNonce: 'target-list-refusal' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope
        environment={projectHappierUiEnvironment(context.surface)}
        presentationHost={{
          renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null,
          renderPopover: input => input.open ? phoneSheet(input, 240) : null,
        }}>
        {render(context)}
      </PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: container === 'servicesPanel' ? 'databases-panel' : 'database-session-rail',
      }, container }, target: container === 'servicesPanel' ? { kind: 'services' } : { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { executeAction: async (call): Promise<JsonValue> => {
        if (!reachable) throw refusal;
        const input = DatabaseTargetsListInputV1Schema.parse(call.input);
        // A daemon before 0a61e21d9db has a closed input: it refuses the question, never the list.
        if (discovery === 'legacy' && input.include) throw new PluginError({ code: 'invalid_input', message: 'Unrecognized key: "include"' });
        const asked = input.include === 'dotenvDiscovery';
        if (discovery === 'partial') return { targets: [descriptor], dotenvFilesRead: ['.env.local'],
          completeness: { complete: false, reason: 'transport_unproven' }, dotenvUnavailable: [{
            code: 'project_environment_binding_unavailable',
            details: { file: '.env.local', name: 'BROKEN_DATABASE_URL', code: 'unresolved_dotenv_reference' },
          }] };
        if (discovery === 'skipped') return { targets: [], completeness: { complete: true },
          ...(asked ? { dotenvDiscovery: { kind: 'skipped', reason: 'no_declared_config' } } : {}) };
        return { targets: [], dotenvFilesRead: ['.env.local'], completeness: { complete: true },
          ...(asked ? { dotenvDiscovery: { kind: 'checked', missingFiles: ['.env'] } } : {}) };
      } },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Details' }));
      expect(await fixture.getByText('database_machine_unavailable')).toBeTruthy();
      expect(await fixture.getByText(refusal.message)).toBeTruthy();
      reachable = true;
      await fixture.press(await fixture.findByRole('button', { name: 'Try again' }));
      if (discovery === 'partial') {
        expect(await fixture.getByText(descriptor.label)).toBeTruthy();
        await fixture.press(await fixture.findByRole('button', { name: 'Unavailable database bindings, 1' }));
        expect(await fixture.getByText('.env.local · BROKEN_DATABASE_URL')).toBeTruthy();
        expect(await fixture.getByText('project_environment_binding_unavailable')).toBeTruthy();
        expect(await fixture.getByText('unresolved_dotenv_reference')).toBeTruthy();
        return;
      }
      await fixture.press(await fixture.findByRole('button', { name: 'Where Happier looked' }));
      await settle();
      if (discovery === 'skipped') {
        expect(await fixture.getByText('Happier checks .env files only for variables this project’s setup declares as config, and it declares none')).toBeTruthy();
        return;
      }
      expect(await fixture.getByText('.env.local')).toBeTruthy();
      expect(await fixture.getByText('No database address')).toBeTruthy();
      if (discovery === 'checked') {
        expect(await fixture.getByText('.env')).toBeTruthy();
        expect(await fixture.getByText('No file')).toBeTruthy();
      } else {
        expect(await fixture.queryByText('No file')).toBeUndefined();
      }
    } finally { await fixture.dispose(); }
  });

  it.each(['servicesPanel', 'rightSidebarTab'] as const)('connects a Saved Secret to the selected checkout from an empty %s', async (container) => {
    const connect = databaseActionLocalIdV1(DATABASE_TARGETS_CONNECT_ACTION_ID_V1);
    const forget = databaseActionLocalIdV1(DATABASE_TARGETS_FORGET_ACTION_ID_V1);
    const installed = { ...descriptor, target: { kind: 'connection' as const, ownerAccountId: scope.accountId, connectionId: 'saved-url' } };
    let targets: DatabaseDescriptorV1[] = [];
    let ready = false;
    const daemon = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: plugin });
    const operate = vi.fn((request: PluginUiTestkitExecuteActionInput) => daemonAnswers(targets)(request));
    const write = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
      if (request.action === connect) {
        expect(request.input).toEqual({ scope, savedSecretRef: 'saved-url', label: 'Database with a Saved Secret' });
        targets = [installed];
        if (!ready) {
          try {
            await daemon.invokeAction(connect, request.input ?? null, { requesterAccount: { accountId: scope.accountId },
              authority: 'present_user', agentCaller: false });
          } catch (error) {
            if (!isPluginError(error)) throw error;
            return PluginUiActionControlExecutionV1Schema.parse(projectNativeJsonValueForTransport(
              projectContributedActionFailure({ errorCode: error.code, error: error.message, data: error.data }),
            ));
          }
          throw new Error('Connect succeeded without an admitted Machine');
        }
        return { ok: true, result: projectNativeJsonValueForTransport(installed) };
      }
      expect(request).toMatchObject({ action: forget, input: { target: installed.target } });
      expect(request.input).toEqual({ target: installed.target });
      targets = [];
      return { ok: true, result: { ok: true } };
    });
    const control = createPluginUiActionControlTestHost(write);
    const openSurface = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSurface']>>(async () => {});
    const render = container === 'servicesPanel' ? renderPanel : renderRail;
    function SavedKeyPicker(input: SavedSecretChoiceListProps) {
      const select = input.onSelect;
      if (!select) return <Button title="Add a key" onPress={() => input.onConnect?.('new-url')} />;
      return <SelectionTiles accessibilityLabel="Saved key" value={input.selectedRef ?? ''}
        onChange={ref => select({ ref, resourceRevision: 1 })}
        options={[
          { id: 'saved-url', title: 'Saved database URL' },
          { id: 'different-url', title: 'Different database URL' },
        ]} />;
    }
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: container, mountNonce: 'connect-empty' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        renderSavedSecretChoiceList: input => <SavedKeyPicker {...input} />,
      }}>{render(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: container === 'servicesPanel' ? 'databases-panel' : 'database-session-rail',
      }, container },
      target: container === 'servicesPanel' ? { kind: 'services' } : { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: operate, actionControl: control.handler, openSurface },
    });
    try {
      const start = await fixture.findByRole('button', { name: 'Connect a database' });
      if (container === 'servicesPanel') {
        // DBW review R4 #9: adding is the section's own action beside its title, never a button inside the empty sheet.
        let node: Element | null = document.querySelector('[data-testid="database.panel.connect"]');
        expect(node).not.toBeNull();
        while (node && !node.textContent?.includes('Databases this checkout')) node = node.parentElement;
        expect(node?.textContent).not.toContain('No databases found');
      }
      const catalogueReads = () => operate.mock.calls.filter(([request]) =>
        request.action === databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1)).length;
      const readsBeforeCancel = catalogueReads();
      await fixture.press(start);
      await fixture.press(await fixture.getByRole('button', { name: 'Cancel' }));
      expect(catalogueReads()).toBe(readsBeforeCancel);
      await fixture.press(await fixture.findByRole('button', { name: 'Connect a database' }));
      await fixture.press(await fixture.getByRole('radio', { name: 'Saved database URL' }));
      expect((await fixture.getByRole('radio', { name: 'Saved database URL' })).state?.checked).toBe(true);
      expect(await fixture.getByText('Connection name')).toBeTruthy();
      const name = document.querySelector<HTMLInputElement>('input[aria-label="Connection name"]')!;
      expect(name).toBeTruthy();
      expect(control.presentation('Connect')).toMatchObject({ disabled: false, variant: 'primary' });
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Database with a Saved Secret');
        name.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await fixture.press(await fixture.getByRole('radio', { name: 'Different database URL' }));
      expect((await fixture.getByRole('radio', { name: 'Different database URL' })).state?.checked).toBe(true);
      await fixture.press(await fixture.getByRole('radio', { name: 'Saved database URL' }));
      expect((await fixture.getByRole('radio', { name: 'Saved database URL' })).state?.checked).toBe(true);
      expect(name.value).toBe('Database with a Saved Secret');
      await act(async () => control.press('Connect'));
      const failure = await write.mock.results[0]?.value;
      expect(failure).toMatchObject({ ok: false, errorCode: 'database_target_unavailable' });
      if (!failure || failure.ok) throw new Error('Expected the Connect Action to refuse the missing Machine');
      expect(failure.error).not.toBe(failure.errorCode);
      expect(await fixture.getByText(failure.error)).toBeTruthy();
      expect(document.body.textContent).not.toContain('Something went wrong');
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain('database_target_unavailable');
      expect(control.presentation('Try again')).toBeDefined();
      ready = true;
      await act(async () => control.press('Try again'));
      await settle();
      expect(openSurface).toHaveBeenCalledWith(expect.objectContaining({ view: expect.objectContaining({ localId: WORKBENCH_PAGE_VIEW_ID }) }));
      expect(write.mock.calls.map(([request]) => request.action)).toEqual([connect, connect]);
      // A connected database is forgotten from its Overview, never from its row or the rail at rest (DBW ORCH 11-28).
      expect(control.presentation('Forget database')).toBeUndefined();
      expect(operate.mock.calls.some(([request]) => request.action === connect || request.action === forget)).toBe(false);
    } finally {
      await fixture.dispose();
      await daemon.dispose();
    }
  });

  it.each([
    ['e2ee', 'theirs', true], ['e2ee', 'own', false], ['plain', 'theirs', false],
  ] as const)('says who can read the address before connecting (%s Account, %s computer)', async (accountEncryptionMode, computer, said) => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'connect-computer', mountNonce: 'connect-computer' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <PluginUiHostPresentationScope environment={projectHappierUiEnvironment(context.surface)} presentationHost={{
        renderCodeBlock: () => null, renderIcon: () => null, renderMarkdown: () => null, renderPopover: () => null,
        renderSavedSecretChoiceList: () => null,
        databaseWorkbench: {
          activityResource: () => { throw new Error('Unexpected Activity demand'); },
          lastLook: () => { throw new Error('Unexpected Activity counters'); },
          useSomebodyElsesComputer: machineId => computer === 'theirs' && machineId === descriptor.placement.machineId,
        },
      }}>{renderRail(context)}</PluginUiHostPresentationScope>,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ accountEncryptionMode, mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
      target: { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([]) },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Connect a database' }));
      expect(document.body.textContent).toContain('The address stays in your Saved Secrets.');
      expect(document.body.textContent?.includes('This computer’s owner can read it')).toBe(said);
    } finally { await fixture.dispose(); }
  });

  it.each(['servicesPanel', 'rightSidebarTab'] as const)('opens an existing SQLite file from %s', async container => {
    const path = 'data/selected file.sqlite';
    const target = { ...scope, source: { kind: 'sqlite_file' as const, path } };
    const selected: DatabaseDescriptorV1 = { ...descriptor, target, engine: 'sqlite', label: path, origin: { label: path } };
    const describe = databaseActionLocalIdV1(DATABASE_DESCRIBE_ACTION_ID_V1);
    const daemon = await createPluginTestkit({ manifest: PLUGIN_MANIFEST, module: plugin, services: {
      storage: createMemoryDaemonStorageFixture().storage,
      databaseEngines: computerOwnerEngines,
      worktreeEnvironment: {
        async resolveExistingFile() { return undefined; },
        async readDotenv() { return undefined; },
        async listDotenv() { return undefined; },
      },
    } });
    let denied = true;
    const dispatch = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
      expect(request).toMatchObject({ action: describe, input: { operation: 'describe', target } });
      if (denied) {
        try {
          await daemon.invokeAction(describe, request.input ?? null, { requesterAccount: { accountId: scope.accountId },
            chosenMachine: { machineId: selected.placement.machineId, installationId: scope.installationId },
            authority: 'present_user', agentCaller: false });
        } catch (error) {
          if (!isPluginError(error)) throw error;
          return PluginUiActionControlExecutionV1Schema.parse(projectNativeJsonValueForTransport(
            projectContributedActionFailure({ errorCode: error.code, error: error.message, data: error.data }),
          ));
        }
        throw new Error('Describe succeeded without an existing SQLite file');
      }
      return { ok: true, result: projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor: selected }) };
    });
    const control = createPluginUiActionControlTestHost(dispatch);
    const pageLocation = encodeWorkbenchRootSubPath(target, { engine: 'sqlite', label: path, origin: path });
    const { serverId, machineId, installationId } = selected.placement;
    const navigations: string[] = [];
    const openSurface: NonNullable<PluginUiTestkitHostHandlers['openSurface']> = async request => {
      const route = request.subPath;
      expect(request.view).toMatchObject({ localId: WORKBENCH_PAGE_VIEW_ID });
      expect(route).toBe(`~run-on/${serverId}/${machineId}/${installationId}/${pageLocation}`);
      // The app Host does not accept launch input for Machine-qualified Page routes.
      if (request.input !== undefined) throw new PluginError({ code: 'plugin_surface_open_launch_input_unsupported' });
      navigations.push(route!.slice(`~run-on/${serverId}/${machineId}/${installationId}/`.length));
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: container, mountNonce: 'selected-sqlite-file' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: container === 'servicesPanel' ? renderPanel : renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: container === 'servicesPanel' ? 'databases-panel' : 'database-session-rail',
      }, container },
      target: container === 'servicesPanel' ? { kind: 'services' } : { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { executeAction: daemonAnswers([]), actionControl: control.handler, openSurface },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Connect a database' }));
      // What to connect is one visible choice (no mode toggle): a database server or a SQLite file in this checkout.
      expect((await fixture.getByRole('radio', { name: 'A database server, Its address, kept as a Saved Secret' })).state?.checked).toBe(true);
      await fixture.press(await fixture.getByRole('radio', { name: 'A SQLite file, A file in this checkout' }));
      const field = document.querySelector<HTMLInputElement>('input[aria-label="SQLite file path"]')!;
      expect(field).toBeTruthy();
      expect(control.presentation('Open SQLite file')?.disabled).toBe(true);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, path);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => control.press('Open SQLite file'));
      await settle();
      const refusal = await dispatch.mock.results[0]?.value;
      expect(refusal).toMatchObject({ ok: false, errorCode: 'database_target_unavailable' });
      expect(await fixture.getByText('Happier couldn’t find or open that SQLite file in this checkout. Check the path or choose an existing file.')).toBeTruthy();
      await fixture.press(await fixture.getByRole('button', { name: 'Details' }));
      expect(document.body.textContent).toContain('database_target_unavailable');
      expect(navigations).toHaveLength(0);
      dispatch.mockClear();
      denied = false;
      await act(async () => control.press('Open SQLite file'));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(navigations).toHaveLength(1);
      const resource = connectionResourceHandlers(selected);
      const readResource = vi.fn(resource.readResource);
      const executeAction = vi.fn(daemonAnswers([selected]));
      const page = await createPluginUiTestkit({
        identity: { instanceId: `${container}-connected`, mountNonce: 'sqlite-workbench-page' },
        authorPlugin: { id: 'happier.database', version: '0.0.0' },
        surface: renderPage,
        subPath: navigations[0]!,
        surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
          pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
        }, container: 'appPage' }, target: { kind: 'app' } }),
        adapter: createPluginUiRnwSemanticSurfaceAdapter(),
        handlers: { ...resource, readResource, executeAction },
      });
      try {
        await page.findByRole('button', { name: 'invoices' });
        expect(readResource).toHaveBeenCalledTimes(1);
        expect(executeAction.mock.calls.filter(([call]) => call.action === describe)).toHaveLength(0);
      } finally {
        await page.dispose();
      }
    } finally {
      await fixture.dispose();
      await daemon.dispose();
    }
  });

  it.each(['servicesPanel', 'rightSidebarTab'] as const)('picks the SQLite file from the checkout on %s; a dismissal changes nothing and an unavailable checkout says why', async container => {
    const path = 'data/picked.sqlite';
    const target = { ...scope, source: { kind: 'sqlite_file' as const, path } };
    const selected: DatabaseDescriptorV1 = { ...descriptor, target, engine: 'sqlite', label: path, origin: { label: path } };
    const dispatch = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async request => {
      expect(request).toMatchObject({ input: { operation: 'describe', target } });
      return { ok: true, result: projectNativeJsonValueForTransport({ ok: true, operation: 'describe', descriptor: selected }) };
    });
    const control = createPluginUiActionControlTestHost(dispatch);
    const answers = [
      { kind: 'cancelled' as const },
      { kind: 'unavailable' as const, reason: 'checkout_unavailable' as const },
      { kind: 'picked' as const, relativePath: path },
    ];
    const pickWorkspaceFile = vi.fn(async () => answers.shift()!);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: `pick-${container}`, mountNonce: 'picked-sqlite-file' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: container === 'servicesPanel' ? renderPanel : renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: container === 'servicesPanel' ? 'databases-panel' : 'database-session-rail',
      }, container },
      target: container === 'servicesPanel' ? { kind: 'services' } : { kind: 'session', sessionId: 'session' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { executeAction: daemonAnswers([]), actionControl: control.handler, pickWorkspaceFile },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: 'Connect a database' }));
      await fixture.press(await fixture.getByRole('radio', { name: 'A SQLite file, A file in this checkout' }));
      const field = () => document.querySelector<HTMLInputElement>('input[aria-label="SQLite file path"]')!;
      // Typing stays the alternative; the picker fills the same field.
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'typed.sqlite');
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
      const choose = async () => { await fixture.press(await fixture.getByRole('button', { name: 'Choose file…' })); await settle(); };
      // Dismissed: the field keeps what was there, and nothing is called an error.
      await choose();
      expect(field().value).toBe('typed.sqlite');
      expect(await fixture.queryByText('This checkout isn’t available on its Machine right now')).toBeUndefined();
      // An unavailable checkout says its typed reason; the field is unchanged.
      await choose();
      expect(await fixture.queryByText('This checkout isn’t available on its Machine right now')).toBeTruthy();
      expect(field().value).toBe('typed.sqlite');
      // Picked: the checkout-relative path fills the field and opens as typed would.
      await choose();
      expect(field().value).toBe(path);
      expect(await fixture.queryByText('This checkout isn’t available on its Machine right now')).toBeUndefined();
      await act(async () => control.press('Open SQLite file'));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(pickWorkspaceFile).toHaveBeenCalledTimes(3);
    } finally { await fixture.dispose(); }
  });

  it('opens the selected table and Refresh reads its structure and rows once', async () => {
    const executeAction = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page', mountNonce: 'page' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({
        mount: {
          kind: 'destination',
          destination: {
            pluginId: 'happier.database',
            localId: 'database-workbench',
          },
          container: 'appPage',
        },
        target: { kind: 'app' },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        executeAction,
        setUnsavedChanges: async () => {},
        replacePageLocation: async ({ subPath }) => subPath,
      },
    });
    try {
      await settle(20);
      const countReads = (action: string) => executeAction.mock.calls.filter(([call]) => call.action === action).length;
      const rows = databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1);
      const structure = databaseActionLocalIdV1(DATABASE_STRUCTURE_READ_ACTION_ID_V1);
      // The row leads with its key; on a narrow host the columns that drop still speak in a line under it.
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await fixture.getByText('INV-2026-04812 · open')).toBeTruthy();
      expect([countReads(structure), countReads(rows)]).toEqual([1, 1]);
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      await settle(20);
      expect([countReads(structure), countReads(rows)]).toEqual([2, 2]);
    } finally {
      await fixture.dispose();
    }
  });
  it.each(['answer', 'failure'] as const)('shows Refresh running over the held rows until the %s arrives', async outcome => {
    const daemon = daemonAnswers([descriptor]);
    let reading: ReturnType<typeof createDeferred<void>> | undefined;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'refresh-running', mountNonce: outcome },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        executeAction: async request => {
          if (request.action === databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) await reading?.promise;
          return daemon(request);
        },
      },
    });
    const refreshBusy = async () => (await fixture.getByRole('button', { name: 'Refresh' })).state?.busy === true;
    try {
      await settle(20);
      expect(await fixture.getByText('48212')).toBeTruthy();
      expect(await refreshBusy()).toBe(false);
      reading = createDeferred<void>();
      await fixture.press(await fixture.getByRole('button', { name: 'Refresh' }));
      await settle(20);
      expect(await refreshBusy()).toBe(true);
      expect(await fixture.getByText('48212')).toBeTruthy();
      if (outcome === 'answer') reading.resolve();
      else reading.reject(new PluginError({ code: 'target_unavailable' }));
      await settle(20);
      expect(await refreshBusy()).toBe(false);
      expect(await fixture.getByText('48212')).toBeTruthy();
    } finally {
      reading?.resolve();
      await fixture.dispose();
    }
  });
  it('starts fresh pagination after sorting and goes back only within the new order', async () => {
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1440);
    const daemon = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'data-paging', mountNonce: 'data-paging' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        replacePageLocation: async ({ subPath }) => subPath,
        executeAction: async request => {
          const answer = await daemon(request);
          if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return answer;
          const result = DatabaseOperationResultV1Schema.parse(answer);
          if (!result.ok || result.operation !== 'rows.read') throw new Error('Expected rows');
          const input = request.input as Record<string, JsonValue>;
          const { target, relation, columns, order } = input;
          const page = input.page as { continuation?: { offset: number } };
          return projectNativeJsonValueForTransport({ ...result, result: { ...result.result,
            completeness: { complete: false, reason: 'page', continuation: {
              kind: 'offset', offset: (page.continuation?.offset ?? 0) + 1,
              binding: { target, relation, columns, order },
            } },
          } });
        },
      },
    });
    try {
      await settle(20);
      const previous = () => fixture.getByRole('button', { name: 'Previous rows' });
      const next = async () => {
        await fixture.press(await fixture.getByRole('button', { name: 'Next rows' }));
        await settle(20);
      };
      await next();
      await next();
      expect((await previous()).state?.disabled).not.toBe(true);
      await fixture.press(await fixture.getByRole('button', { name: 'number' }));
      await settle(20);
      expect((await previous()).state?.disabled).toBe(true);
      await next();
      await fixture.press(await previous());
      await settle(20);
      expect((await previous()).state?.disabled).toBe(true);
    } finally {
      await fixture.dispose();
      measured.mockRestore();
    }
  });
  it('names a narrow row by the column that tells rows apart, not by its key (lab dbBrowse/gridp)', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'named-rows', mountNonce: 'named-rows' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        // A unique index covers `number`: it names each invoice.
        executeAction: daemonAnswers([descriptor], false, true),
        setUnsavedChanges: async () => {},
        replacePageLocation: async ({ subPath }) => subPath,
      },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('INV-2026-04812')).toBeTruthy();
      expect(await fixture.getByText('open')).toBeTruthy();
      // The perf journey dbw-open-data waits on a Data row.
      expect(document.querySelector('[data-testid^="database-data-row:"]')).not.toBeNull();
      // The key no longer titles the row; it stays in the row's spoken name beside the invoice number.
      expect(await fixture.queryByText('48212')).toBeUndefined();
      expect(await fixture.queryByText('INV-2026-04812 · open')).toBeUndefined();
    } finally {
      await fixture.dispose();
    }
  });
  it.each([390, 1440])('projects large database text only as a Browse preview at %d px', async width => {
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    const daemon = daemonAnswers([descriptor], false, true);
    const prefix = 'large row value ';
    const suffix = 'stored value ends here';
    const value = prefix + 'x'.repeat(1024 * 1024) + suffix;
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'wide-browse-row', mountNonce: 'wide-browse-row' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async executeAction(request) {
          const answer = await daemon(request);
          if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return answer;
          const result = DatabaseOperationResultV1Schema.parse(answer);
          if (!result.ok || result.operation !== 'rows.read') throw new Error('Expected Browse rows');
          const row = result.result.rows[0]!;
          const { cells } = row;
          return projectNativeJsonValueForTransport({
            ...result, result: { ...result.result, rows: [{ ...row, cells: [cells[0]!, { type: 'text', value }, cells[2]!] }] },
          });
        },
      },
    });
    try {
      const row = await vi.waitFor(() => {
        const element = document.querySelector<HTMLElement>('[data-testid^="database-data-row:"]:not([data-testid$=":cell"])');
        expect(element).not.toBeNull();
        return element!;
      });
      const shown = row.textContent ?? '';
      const name = row.getAttribute('aria-label') ?? '';
      expect(shown.includes(prefix)).toBe(true);
      expect(name.includes(prefix)).toBe(true);
      expect(shown.includes(suffix), 'Browse text should end at the preview').toBe(false);
      expect(name.includes(suffix), 'Spoken row name should end at the preview').toBe(false);
    } finally {
      await fixture.dispose();
      measured.mockRestore();
    }
  });
  it.each([
    { editable: false, switchRows: false, size: 1024 * 1024, scenario: 'read-only' },
    { editable: true, switchRows: false, size: 150_000, scenario: 'editable' },
    { editable: true, switchRows: true, size: 150_000, scenario: 'switch rows while editing' },
    { editable: true, switchRows: false, size: 1024 * 1024, scenario: 'too long for a field' },
  ])('keeps large assembled text out of Row Detail before opening it ($scenario)', async ({ editable, switchRows, size, scenario }) => {
    const makeValue = (label: string) => label + ' start ' + 'x'.repeat(size) + ' ' + label + ' end';
    const complete = makeValue('Description');
    const partial = makeValue('Comments');
    const fullComments = partial + ' complete';
    const next = switchRows ? makeValue('Next description') : '';
    const nextKey = [{ column: 'id', value: { type: 'integer', value: '48213' } }];
    const key = [{ column: 'id', value: { type: 'integer', value: '48212' } }];
    const copied = vi.fn((_value: string) => {});
    const readCell = vi.fn(async (_input: unknown) => projectNativeJsonValueForTransport({
      ok: true, operation: 'cell.read', value: { type: 'text', value: fullComments },
      completeness: { complete: true },
    }));
    const target = { ...descriptor, access: { canRead: true, canWrite: editable } };
    const execute = daemonAnswers([target], editable);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'wide-row-detail', mountNonce: 'wide-row-detail' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: target }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(switchRows ? { detailsPane: { available: true } } : undefined),
      handlers: {
        ...connectionResourceHandlers(target),
        writeClipboard: ({ value }) => { copied(value); },
        async executeAction(request) {
          if (request.action === databaseActionLocalIdV1(DATABASE_CELL_READ_ACTION_ID_V1)) return readCell(request.input);
          if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return execute(request);
          return projectNativeJsonValueForTransport({
            ok: true,
            operation: 'rows.read',
            result: {
              columns: [
                { name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false },
                { name: 'description', nativeType: 'text', semanticType: 'text', nullable: scenario === 'too long for a field' },
                { name: 'comments', nativeType: 'text', semanticType: 'text', nullable: false },
              ],
              rows: [{ identity: { key }, cells: [
                { type: 'integer', value: '48212' },
                { type: 'text', value: complete },
                { type: 'partial', valueType: 'text', value: partial, encoding: 'utf8',
                  range: { offset: 0, length: partial.length, total: fullComments.length, unit: 'utf8_bytes' } },
              ] }, ...(switchRows ? [{ identity: { key: nextKey }, cells: [
                { type: 'integer', value: '48213' },
                { type: 'text', value: next },
                { type: 'text', value: 'Second comments' },
              ] }] : [])],
              completeness: { complete: true },
            },
          });
        },
      },
    });
    try {
      await fixture.press(await fixture.findByRole('button', { name: '48212' }));
      const openComments = await fixture.findByRole('button', { name: 'Show full value for comments' });
      const hasDetailsText = (marker: string) => {
        const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
          if (node.textContent?.includes(marker) && !node.parentElement?.closest('[data-testid^="database-data-row:"]')) {
            return true;
          }
        }
        return false;
      };
      const editor = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="description"]');
      expect(editor()).toBeNull();
      expect(hasDetailsText('Description end')).toBe(false);
      expect(hasDetailsText('Comments end')).toBe(false);
      expect(readCell).not.toHaveBeenCalled();

      await fixture.press(await fixture.getByRole('button', { name: 'Show full value for description' }));
      if (scenario === 'too long for a field') {
        // The page would freeze on every keystroke: the value is read and copied here, and the row says why.
        expect(document.querySelectorAll('textarea')).toHaveLength(0);
        expect(document.body.textContent).toContain('Too long to edit here, use the Console');
        await fixture.press(await fixture.getByRole('button', { name: 'Copy value' }));
        expect(copied).toHaveBeenCalledOnce();
        expect(copied.mock.calls[0]?.[0] === complete).toBe(true);
        // Only typing in it is slow, so the row can still clear it.
        await fixture.press(await fixture.getByRole('button', { name: 'Set description to NULL' }));
        expect(await fixture.findByRole('button', { name: 'Review' })).toBeTruthy();
        expect(document.body.textContent).toContain('Edited');
        expect(document.body.textContent).not.toContain('Too long to edit here');
        return;
      } else if (editable) expect(editor()?.value === complete).toBe(true);
      else expect(hasDetailsText('Description end')).toBe(true);
      expect(readCell).not.toHaveBeenCalled();
      expect(hasDetailsText('Comments end')).toBe(false);

      if (switchRows) {
        await fixture.press(await fixture.getByRole('button', { name: '48213' }));
        expect(await fixture.getByRole('heading', { name: 'id 48213' })).toBeTruthy();
        expect(editor() === null, 'The next row must start with its own closed editor').toBe(true);
        await fixture.press(await fixture.getByRole('button', { name: 'Show full value for description' }));
        expect(editor()?.value === next).toBe(true);
        expect(readCell).not.toHaveBeenCalled();
        return;
      }

      await fixture.press(openComments);
      await vi.waitFor(() => expect(hasDetailsText('Comments end complete')).toBe(true));
      expect(readCell).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key, column: 'comments' }));
    } finally { await fixture.dispose(); }
  });
  it.each([false, true])('shows compact row previews and reads only the explicitly opened cell with identity (%s)', async identified => {
    const payload = 'x'.repeat(1_000);
    const notesPreview = 'y'.repeat(120);
    const key = [{ column: 'id', value: { type: 'integer', value: '48212' } }];
    const readCell = vi.fn(async (_input: unknown) => projectNativeJsonValueForTransport({
      ok: true, operation: 'cell.read', value: { type: 'text', value: `${payload}!` }, completeness: { complete: true },
    }));
    const execute = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'partial-row', mountNonce: 'partial-row' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async executeAction(request) {
          if (request.action === databaseActionLocalIdV1(DATABASE_CELL_READ_ACTION_ID_V1)) {
            return readCell(request.input);
          }
          if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return execute(request);
          return projectNativeJsonValueForTransport({
            ok: true,
            operation: 'rows.read',
            result: {
              columns: [
                { name: 'id', nativeType: 'int8', semanticType: 'integer', nullable: false },
                { name: 'number', nativeType: 'text', semanticType: 'text', nullable: false },
                { name: 'status', nativeType: 'text', semanticType: 'text', nullable: false },
                { name: 'notes', nativeType: 'text', semanticType: 'text', nullable: false },
              ],
              rows: [{ ...(identified ? { identity: { key } } : {}), cells: [
                { type: 'integer', value: '48212' },
                { type: 'text', value: 'INV-2026-04812' },
                { type: 'partial', valueType: 'text', value: payload, encoding: 'utf8',
                  range: { offset: 0, length: payload.length, total: payload.length + 1, unit: 'utf8_bytes' } },
                { type: 'partial', valueType: 'text', value: notesPreview, encoding: 'utf8',
                  range: { offset: 0, length: notesPreview.length, total: notesPreview.length + 1, unit: 'utf8_bytes' } },
              ] }],
              completeness: { complete: true },
            },
          });
        },
      },
    });
    try {
      const row = await fixture.findByRole('button', { name: '48212' });
      expect(document.body.textContent).not.toContain(payload);
      expect(readCell).not.toHaveBeenCalled();
      expect(await fixture.getByText('INV-2026-04812')).toBeTruthy();
      await fixture.press(row);
      await settle();
      expect(readCell).not.toHaveBeenCalled();
      expect(await fixture.getByText(`${payload}…`)).toBeTruthy();
      expect(await fixture.getByText(`${notesPreview}…`)).toBeTruthy();
      expect(await fixture.getByText('Partial · 121 B')).toBeTruthy();
      const openStatus = await fixture.queryByRole('button', { name: 'Show full value for status' });
      if (!identified) {
        expect(openStatus).toBeUndefined();
        return;
      }
      expect(openStatus).toBeTruthy();
      await fixture.press(openStatus!);
      await vi.waitFor(async () => expect(await fixture.getByText(`${payload}!`)).toBeTruthy());
      expect(readCell).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key, column: 'status',
        range: expect.objectContaining({ offset: 0, length: payload.length + 1 }),
      }));
      expect(await fixture.getByText(`${notesPreview}…`)).toBeTruthy();
    } finally { await fixture.dispose(); }
  });
  it('says above an unkeyed table\u2019s rows that they cannot be changed and names an open row by its first value (lab dbBrowse/noPk)', async () => {
    const execute = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'unkeyed-rows', mountNonce: 'unkeyed-rows' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
        pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID,
      }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        async executeAction(request) {
          if (request.action !== databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1)) return execute(request);
          // A log table with no primary key: the rows carry no identity.
          return projectNativeJsonValueForTransport({
            ok: true,
            operation: 'rows.read',
            result: {
              columns: [
                { name: 'message', nativeType: 'text', semanticType: 'text', nullable: false },
                { name: 'occurred_at', nativeType: 'text', semanticType: 'text', nullable: false },
              ],
              rows: [{ cells: [{ type: 'text', value: 'Invoice confirmed' }, { type: 'text', value: '2026-12-06' }] }],
              completeness: { complete: true },
            },
          });
        },
      },
    });
    try {
      const row = await fixture.findByRole('button', { name: 'Invoice confirmed' });
      expect(document.body.textContent).toContain('This table has no primary key, so its rows can\u2019t be changed or removed here.');
      await fixture.press(row);
      await vi.waitFor(async () => expect(await fixture.getByRole('heading', { name: 'Invoice confirmed' })).toBeTruthy());
      expect(document.body.textContent).not.toContain('position:');
    } finally { await fixture.dispose(); }
  });
  it('prepares a scoped migration draft from the mounted view definition', async () => {
    const handoff = vi.fn<Parameters<typeof createPluginUiActionControlTestHost>[0]>(async () => ({ ok: true, result: { kind: 'cancelled' } }));
    const execute = createPluginUiActionControlTestHost(handoff);
    const response = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'view', mountNonce: 'migration' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'structure/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        replacePageLocation: async ({ subPath }) => subPath,
        async executeAction(request) {
          const result = await response(request);
          if (request.action !== databaseActionLocalIdV1(DATABASE_STRUCTURE_READ_ACTION_ID_V1)) return result;
          if (!result || typeof result !== 'object' || !('structure' in result)) throw new Error('Missing test structure');
          return { ...result, structure: { ...(result.structure as Record<string, JsonValue>), kind: 'view', viewDefinition: 'SELECT total FROM ledger' } };
        },
        actionControl: execute.handler,
      },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('Rows come from this query. To change what it shows, change the view in a migration.')).toBeTruthy();
      await act(async () => execute.press('Ask an agent to add a migration'));
      const request = handoff.mock.lastCall?.[0];
      expect(request).toMatchObject({ action: 'session.input.handoff', input: {
        delivery: 'compose', sessionChoice: { kind: 'new' },
        newSession: { kind: 'new', seed: { placement: { kind: 'exactTarget', serverId: scope.workspace.serverId,
          machineId: scope.workspace.machineId, directory: scope.workspace.rootPath } } },
        input: { text: expect.stringContaining('["public","invoices"]'), forgeEvidence: { items: [expect.objectContaining({
          text: expect.stringContaining('"kind":"migration"'),
        })] } },
      } });
    } finally { await fixture.dispose(); }
  });
  it('says above a view\u2019s rows why they cannot be edited and leads to its definition (lab dbBrowse/view)', async () => {
    const response = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'view-data', mountNonce: 'view-data' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: {
        ...connectionResourceHandlers(),
        replacePageLocation: async ({ subPath }) => subPath,
        async executeAction(request) {
          const result = await response(request);
          if (request.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) return result;
          return JSON.parse(JSON.stringify(result).replaceAll('"kind":"table"', '"kind":"view"')) as JsonValue;
        },
      },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('A view shows the result of a query, so its rows can\u2019t be edited here. Change the tables it reads instead.')).toBeTruthy();
      expect(await fixture.findByRole('button', { name: 'Show definition' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });
  it('mounts the database\u2019s Automations on the Overview, on the subject its admitted read projected', async () => {
    const automated = { ...descriptor, automationSubject: readAutomationDatabaseSubjectV1(descriptor.placement.serverId, descriptor.target) };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'page-automations', mountNonce: 'page-automations' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor: automated }), subPath: 'overview',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-workbench' }, container: 'appPage' }, target: { kind: 'app' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([automated]), replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      // This test host has no core Automations controller, so the public section says so in its place.
      expect(await fixture.getByText('Automations are unavailable on this host.')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('shows the database Overview as its table directory: biggest first, with data, index and total sizes', async () => {
    const executeAction = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'overview', mountNonce: 'overview' }, authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderRail, launchInput: projectNativeJsonValueForTransport({ scope, descriptor, place: 'overview' }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' }, container: 'detailsTab' },
        target: { kind: 'session', sessionId: 'session-1' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      // D27 #1: the producer's byte figures, never a row read; D27 #2: the estimate is marked approximate.
      // The test host lays out narrow, so each table reads as its name over its estimate and total.
      expect(await fixture.getByText('invoices')).toBeTruthy();
      expect(await fixture.getByText('~48K rows · 31 MB')).toBeTruthy();
      expect(await fixture.getByText('~12K rows · 4.2 MB')).toBeTruthy();
      expect(executeAction.mock.calls.some(([call]) => call.action === databaseActionLocalIdV1(DATABASE_ROWS_READ_ACTION_ID_V1))).toBe(false);
    } finally {
      await fixture.dispose();
    }
  });
  it('reads a table as named rows on a phone and in a narrow Session details pane (lab dbBrowse/gridp)', async () => {
    // DBW-75-VISUAL cut 75: a 280 px list minimum drew a phone's 358 px page as a squeezed grid of keys.
    const phoneHost = createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: false } });
    for (const [width, surface, mount, adapter] of [
      [358, renderPage, { kind: 'destination', destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID },
        container: 'appPage' }, phoneHost],
      [600, renderRail, { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' },
        container: 'detailsTab' }, createPluginUiRnwSemanticSurfaceAdapter()],
    ] as const) {
      const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
      const fixture = await createPluginUiTestkit({
        identity: { instanceId: `named-rows-${width}`, mountNonce: `named-rows-${width}` },
        authorPlugin: { id: 'happier.database', version: '0.0.0' },
        surface,
        ...(width === 600
          ? { launchInput: projectNativeJsonValueForTransport({ scope, descriptor, place: 'data/public/invoices' }) }
          : { launchInput: projectNativeJsonValueForTransport({ scope, descriptor }), subPath: 'data/public/invoices' }),
        surfaceContext: createSurfaceContextFixture({ mount,
          target: width === 600 ? { kind: 'session', sessionId: 'session-details-rows' } : { kind: 'app' } }),
        adapter,
        handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]),
          setUnsavedChanges: async () => {}, replacePageLocation: async ({ subPath }) => subPath },
      });
      try {
        await settle(20);
        // A phone row says its values in one line under its key; a grid would set them in columns.
        expect({ width, line: await fixture.queryByText('INV-2026-04812 · open') }).toEqual({ width, line: expect.anything() });
      } finally {
        await fixture.dispose();
        measured.mockRestore();
      }
    }
  });
  it('keeps a column\'s Null and Default on a phone, where those table columns drop (lab dbBrowse/structurep)', async () => {
    // FA-DESIGN-PARITY 12-05: a phone's Structure rows said only the type, so whether a column may be empty and its
    // default were nowhere on the page.
    const answers = daemonAnswers([descriptor]);
    const executeAction = vi.fn(async (call: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const answer = await answers(call) as { operation?: string; structure?: { columns: Record<string, unknown>[] } };
      if (answer?.operation !== 'relation.structure' || !answer.structure) return answer as JsonValue;
      return projectNativeJsonValueForTransport({ ...answer, structure: { ...answer.structure, columns: [
        ...answer.structure.columns.map(column => (column.name === 'status' ? { ...column, defaultExpression: '\'open\'' } : column)),
        { name: 'paid_at', nativeType: 'timestamptz', semanticType: 'timestamp', nullable: true, generated: false },
      ] } });
    });
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(358);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'structure-phone-facts', mountNonce: 'structure-phone-facts' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderPage,
      launchInput: projectNativeJsonValueForTransport({ scope, descriptor }),
      subPath: 'structure/public/invoices',
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination',
        destination: { pluginId: 'happier.database', localId: WORKBENCH_PAGE_VIEW_ID }, container: 'appPage' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ detailsPane: { available: false } }),
      handlers: { ...connectionResourceHandlers(), executeAction,
        setUnsavedChanges: async () => {}, replacePageLocation: async ({ subPath }) => subPath },
    });
    try {
      await settle(20);
      expect({
        default: await fixture.queryByText('invoice_status · default \'open\''),
        nullable: await fixture.queryByText('timestamptz · nullable'),
      }).toEqual({ default: expect.anything(), nullable: expect.anything() });
    } finally {
      await fixture.dispose();
      measured.mockRestore();
    }
  });
  it('says a database without row estimates or table sizes lists its tables by name, never "biggest first"', async () => {
    // DBW-FINAL-VISUAL cut 74: a SQLite file's Overview promised a size order and estimates it never showed.
    const answers = daemonAnswers([descriptor]);
    const executeAction = vi.fn(async (call: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const answer = await answers(call) as { operation?: string; relations?: { relation: unknown; kind: string }[] };
      if (answer?.operation !== 'relations.list' || !answer.relations) return answer as JsonValue;
      return projectNativeJsonValueForTransport({ ...answer, relations: answer.relations.map(({ relation, kind }) => ({ relation, kind })) });
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'unmeasured', mountNonce: 'unmeasured' }, authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderRail, launchInput: projectNativeJsonValueForTransport({ scope, descriptor, place: 'overview' }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' }, container: 'detailsTab' },
        target: { kind: 'session', sessionId: 'session-unmeasured' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('invoices')).toBeTruthy();
      expect(document.body.textContent).toContain('doesn’t estimate row counts or table sizes');
      expect(document.body.textContent).not.toContain('Biggest first.');
    } finally {
      await fixture.dispose();
    }
  });
  it('keeps the previous Rail rows until the returning database read includes an offscreen change', async () => {
    const other: DatabaseDescriptorV1 = { ...descriptor, label: 'warehouse_dev', target: {
      ...scope, source: { kind: 'service', serviceId: 'warehouse', variable: 'DATABASE_URL' },
    } };
    const watchResource = vi.fn<NonNullable<PluginUiTestkitHostHandlers['watchResource']>>(async () => ({ digest: `sha256:${'a'.repeat(64)}` }));
    const pane = { kind: 'session', sessionId: 'switch-targets', tab: 'database' } as const;
    const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
      target: { kind: pane.kind, sessionId: pane.sessionId } });
    const selection: { set?: ReturnType<typeof useDatabasePaneState>['setPane'] } = {};
    function SelectTarget() {
      const { setPane } = useDatabasePaneState(scope, pane);
      useEffect(() => { selection.set = setPane; }, [setPane]);
      return null;
    }
    const daemon = daemonAnswers([descriptor, other]);
    const otherKey = databaseTargetKey(other);
    let renamedOffscreen = false;
    let rereading = false;
    let finishReadback!: () => void;
    const readback = new Promise<void>(resolve => { finishReadback = resolve; });
    const executeAction = async (call: PluginUiTestkitExecuteActionInput): Promise<JsonValue> => {
      const answer = await daemon(call);
      if (call.action !== databaseActionLocalIdV1(DATABASE_RELATIONS_LIST_ACTION_ID_V1)) return answer;
      const { target } = call.input as { target: DatabaseDescriptorV1['target'] };
      const key = databaseTargetKey({ ...descriptor, target });
      if (key === otherKey) return JSON.parse(JSON.stringify(answer).replaceAll('invoices', 'shipments')) as JsonValue;
      if (!renamedOffscreen) return answer;
      rereading = true;
      await readback;
      return JSON.parse(JSON.stringify(answer).replaceAll('invoices', 'invoices_2027')) as JsonValue;
    };
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail-target-switch', mountNonce: 'rail-target-switch' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: (context) => <><SelectTarget />{renderRail(context)}</>,
      launchInput: projectNativeJsonValueForTransport({ scope }), surfaceContext,
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), watchResource, executeAction },
    });
    const select = async (target: DatabaseDescriptorV1) => {
      expect(selection.set).toBeDefined();
      await act(async () => { selection.set!({ targetKey: databaseTargetKey(target), location: null }); });
    };
    try {
      await vi.waitFor(async () => expect(await fixture.getByText('invoices')).toBeTruthy());
      expect(watchResource).toHaveBeenCalledTimes(1);
      await select(other);
      await vi.waitFor(async () => expect(await fixture.getByText('shipments')).toBeTruthy());
      expect(await fixture.queryByText('invoices')).toBeUndefined();
      expect(watchResource).toHaveBeenCalledTimes(2);
      expect(watchResource.mock.calls[0]?.[0].signal.aborted).toBe(true);
      expect(watchResource.mock.calls[1]?.[0].signal.aborted).toBe(false);
      // The daemon has no admitted A watch to notify during this database write.
      renamedOffscreen = true;
      await select(descriptor);
      await vi.waitFor(() => expect(rereading).toBe(true));
      expect(await fixture.queryByText('invoices'), 'The returning Rail keeps its rows during the reread').toBeTruthy();
      expect(await fixture.queryByText('shipments')).toBeUndefined();
      await act(async () => finishReadback());
      await vi.waitFor(async () => expect(await fixture.getByText('invoices_2027')).toBeTruthy());
      expect(await fixture.queryByText('invoices')).toBeUndefined();
      expect(watchResource).toHaveBeenCalledTimes(3);
      expect(watchResource.mock.calls[1]?.[0].signal.aborted).toBe(true);
      expect(watchResource.mock.calls[2]?.[0].signal.aborted).toBe(false);
    } finally {
      finishReadback();
      await fixture.dispose();
    }
  });

  it('opens a table from the Session rail tab as a details tab at that table', async () => {
    const executeAction = daemonAnswers([descriptor]);
    const openSurface = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSurface']>>(async () => {});
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'rail', mountNonce: 'rail' }, authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderRail, launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
        target: { kind: 'session', sessionId: 'session-1' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction, openSurface },
    });
    try {
      await settle(20);
      // Nothing is open until a press; the list names the tables of the first database.
      expect(openSurface).not.toHaveBeenCalled();
      const invoices = (await fixture.getAllByRole('button')).find(control => control.name?.startsWith('invoices'));
      await act(async () => { await fixture.press(invoices!); });
      expect(openSurface).toHaveBeenCalledWith(expect.objectContaining({
        view: expect.objectContaining({ localId: 'database-session-details' }), instanceKey: expect.any(String),
        input: expect.objectContaining({ place: 'data/public/invoices', descriptor: expect.objectContaining({ label: 'billing_dev' }) }) }));
      expect(openSurface.mock.lastCall?.[0]).not.toHaveProperty('subPath');
    } finally { await fixture.dispose(); }
  });

  it('reopens the Session Rail on the database previously chosen on this device', async () => {
    const other: DatabaseDescriptorV1 = { ...descriptor, label: 'warehouse_dev', target: {
      ...scope, source: { kind: 'service', serviceId: 'warehouse', variable: 'DATABASE_URL' },
    } };
    const pane = { kind: 'session', sessionId: 'device-reopen-targets', tab: 'database' } as const;
    const surfaceContext = createSurfaceContextFixture({ mount: { kind: 'destination', destination: {
      pluginId: 'happier.database', localId: 'database-session-rail' }, container: 'rightSidebarTab' },
      target: { kind: pane.kind, sessionId: pane.sessionId } });
    const selection: { set?: ReturnType<typeof useDatabasePaneState>['setPane'] } = {};
    function ObservePane() {
      const { setPane } = useDatabasePaneState(scope, pane);
      useEffect(() => { selection.set = setPane; }, [setPane]);
      return null;
    }
    const device = new Map<string, JsonValue>();
    const deviceState: NonNullable<PluginUiTestkitHostHandlers['deviceState']> = request => {
      if (request.operation === 'remove' || request.scope !== 'plugin') throw new Error('Expected plugin-scoped device state');
      if (request.operation === 'write') device.set(request.key, request.value);
      return { status: 'ready', value: device.get(request.key) ?? null };
    };
    const mount = (mountNonce: string) => createPluginUiTestkit({
      identity: { instanceId: 'rail-target-reopen', mountNonce },
      authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: context => <><ObservePane />{renderRail(context)}</>,
      launchInput: projectNativeJsonValueForTransport({ scope }), surfaceContext,
      adapter: createPluginUiRnwSemanticSurfaceAdapter({ overlays: true }),
      handlers: { ...connectionResourceHandlers(), deviceState, executeAction: daemonAnswers([descriptor, other]) },
    });
    const original = await mount('first');
    try {
      await vi.waitFor(async () => expect(await original.getByText('billing_dev')).toBeTruthy());
      await original.press(await original.getByRole('button', { name: 'Choose a database' }));
      const choice = (await original.getAllByRole('menuitemradio')).find(item => item.name?.startsWith('warehouse_dev'));
      if (!choice) throw new Error('Expected the warehouse database choice');
      await original.press(choice);
      await vi.waitFor(async () => expect(await original.getByText('warehouse_dev')).toBeTruthy());
    } finally { await original.dispose(); }

    // Drop the module's live pane selection. Only the mounted host's device storage survives.
    selection.set!({ targetKey: null, location: null });
    const reopened = await mount('reopened');
    try {
      await settle(20);
      expect(await reopened.queryByText('warehouse_dev'), 'The reopened rail restores the device choice').toBeTruthy();
      expect(await reopened.queryByText('billing_dev')).toBeUndefined();
    } finally { await reopened.dispose(); }
  });
  it('loads the Project rail catalogue when the remounted host admits its Machine', async () => {
    const action = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
    const answer = daemonAnswers([descriptor]);
    let ready = false;
    const executeAction = vi.fn<NonNullable<PluginUiTestkitHostHandlers['executeAction']>>(async request => {
      if (request.action === action && !ready) {
        throw new PluginError({ code: 'plugin_surface_daemon_unavailable', message: 'Choose where this plugin runs.' });
      }
      return answer(request);
    });
    const surfaceContext = createSurfaceContextFixture({
      mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-project-rail' }, container: 'rightSidebarTab' },
      machineConnectionPending: true,
      machineExecutionReady: false,
    });
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'remounted-rail', mountNonce: 'remounted-rail' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      launchInput: projectNativeJsonValueForTransport({ scope }),
      surfaceContext, adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      ready = true;
      await fixture.updateSurface({ ...surfaceContext, machineConnectionPending: false, machineExecutionReady: true });
      await settle(20);
      expect(await fixture.queryByRole('button', { name: 'Choose a database' })).toBeDefined();
      expect(executeAction.mock.calls.filter(([request]) => request.action === action)).toHaveLength(1);
    } finally {
      await fixture.dispose();
    }
  });

  it.each([390, 1920])('recovers Session Database Details without a launch at %s px', async width => {
    const openSurface = vi.fn<NonNullable<PluginUiTestkitHostHandlers['openSurface']>>(async () => {});
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'remounted-details', mountNonce: 'remounted-details' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      surfaceContext: createSurfaceContextFixture({
        mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' }, container: 'detailsTab' },
        accountScope: { serverId: scope.workspace.serverId, accountId: scope.accountId },
        target: { kind: 'session', sessionId: 'session-1', installationId: scope.installationId,
          project: { kind: 'project', projectKey: scope.projectKey, checkout: {
            id: scope.workspace.workspaceId, serverId: scope.workspace.serverId, machineId: descriptor.placement.machineId,
            rootPath: scope.workspace.rootPath, createdAtMs: 1, label: null, lastOpenedAtMs: null,
          } } },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]), openSurface },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('Choose a table')).toBeTruthy();
      await fixture.press(await fixture.findByRole('button', { name: 'invoices' }));
      expect(openSurface).toHaveBeenCalledWith(expect.objectContaining({
        view: expect.objectContaining({ localId: 'database-session-details' }),
        input: expect.objectContaining({ place: 'data/public/invoices', descriptor: expect.objectContaining({ label: 'billing_dev' }) }),
      }));
    } finally { measured.mockRestore(); await fixture.dispose(); }
  });

  it('recovers Session Insights Details without a launch to its database choice, never the no-checkout line', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'remounted-insights-details', mountNonce: 'remounted-insights-details' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      surfaceContext: createSurfaceContextFixture({
        mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'insights-session-details' }, container: 'detailsTab' },
        accountScope: { serverId: scope.workspace.serverId, accountId: scope.accountId },
        target: { kind: 'session', sessionId: 'session-1', installationId: scope.installationId,
          project: { kind: 'project', projectKey: scope.projectKey, checkout: {
            id: scope.workspace.workspaceId, serverId: scope.workspace.serverId, machineId: descriptor.placement.machineId,
            rootPath: scope.workspace.rootPath, createdAtMs: 1, label: null, lastOpenedAtMs: null,
          } } },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
      handlers: { ...connectionResourceHandlers(), executeAction: daemonAnswers([descriptor]) },
    });
    try {
      await settle(20);
      expect(await fixture.queryByText('Open a project checkout to see its databases.')).toBeFalsy();
      expect(await fixture.findByRole('button', { name: 'Choose a database' })).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('asks for a checkout when Session Database Details has no launch or checkout', async () => {
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'details-without-checkout', mountNonce: 'details-without-checkout' },
      authorPlugin: { id: 'happier.database', version: '0.0.0' }, surface: renderRail,
      surfaceContext: createSurfaceContextFixture({
        mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' }, container: 'detailsTab' },
        target: { kind: 'session', sessionId: 'session-1' },
      }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(),
    });
    try {
      expect(await fixture.getByText('Open a project checkout to see its databases.')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });

  it('renders the details tab the rail opened, at its table', async () => {
    const executeAction = daemonAnswers([descriptor]);
    const fixture = await createPluginUiTestkit({
      identity: { instanceId: 'details', mountNonce: 'details' }, authorPlugin: { id: 'happier.database', version: '0.0.0' },
      surface: renderRail, launchInput: projectNativeJsonValueForTransport({ scope, descriptor, place: 'data/public/invoices' }),
      surfaceContext: createSurfaceContextFixture({ mount: { kind: 'destination', destination: { pluginId: 'happier.database', localId: 'database-session-details' }, container: 'detailsTab' },
        target: { kind: 'session', sessionId: 'session-1' } }),
      adapter: createPluginUiRnwSemanticSurfaceAdapter(), handlers: { ...connectionResourceHandlers(), executeAction },
    });
    try {
      await settle(20);
      expect(await fixture.getByText('48212')).toBeTruthy();
    } finally { await fixture.dispose(); }
  });
});
