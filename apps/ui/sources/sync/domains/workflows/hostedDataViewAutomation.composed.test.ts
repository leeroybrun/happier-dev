import { expect, it, onTestFinished } from 'vitest';
import { encodeAnalyticsViewArtifact, SAVED_DATABASE_QUERY_READ_ACTION_V1, SavedDatabaseQueryReadResultV1Schema } from '@happier-dev/database-protocol/v1';
import { DatabaseOperationResultV1Schema } from '@happier-dev/plugin-sdk/database';
import { ActionInvokeInputSchema } from '@happier-dev/protocol/actions/actionInvokeInput';
import { resolveExternalActionTargetFromInputV1 } from '@happier-dev/protocol/actions/externalActionTargetSelectors';
import { ACTION_INVOKE_ACTION_ID_V1, WORKFLOW_ANOMALY_BACKTEST_ACTION_ID_V1, WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ANALYTICS_VIEW_ACTION_IDS } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { PluginPortableReleaseManifestV1Schema } from '@happier-dev/protocol/plugins/availability';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { WorkflowAnomalyBacktestResultV1Schema } from '@happier-dev/protocol/workflows/workflowAnomalyBacktestV1';
import { WorkflowHostedSeriesConditionV1Schema } from '@happier-dev/protocol/workflows/workflowReferenceV1';
import { runViewStatement } from '../../../../../../packages/plugins/analytics-views/src/viewAccountActions';
import { manifest as authoredManifest } from '../../../../../../packages/plugins/analytics-views/src/manifest';
import { activateAccount } from '../../../../../../packages/plugins/analytics-views/src/viewAuthoringRuntime';
import { createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createProviderSettingsAccountHarness } from '@/dev/testkit/harness/providerSettingsHarness';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import type { PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';

const account = createProviderSettingsAccountHarness();
const { callWorkflowAction } = await import('./callWorkflowAction');
const { readHostedDataViewBacktestInput } = await import('./hostedDataViewAutomation');

it('backtests a saved hourly database View using the Machine that serves its preview', async () => {
    const machineId = 'database-machine';
    const serverIdentityId = 'srv_data_view';
    await account.restore({ serverIdentityId, currentAccount: true,
        machines: [createMachineFixture({ id: machineId, active: true, activeAt: Date.now() })],
        features: createRootLayoutFeaturesResponse({
            capabilities: { serverIdentity: { serverIdentityId } },
            features: { plugins: {
                enabled: true, ui: { enabled: true, hostedWeb: { enabled: true }, reactNativeBundles: { enabled: true } },
            } },
        }),
    });
    onTestFinished(() => account.reset());
    const [{ captureActiveServerAccountScopeLifetime }, { publishCommittedAppShellPluginUiProjection },
        { createPluginUiClientExecutableRegistrationIndex, createPluginUiClientExecutableComposition, publishAddressedAccountExecutables },
        { resolvePluginUiClientExecutablePlatform }, { EMPTY_PLUGIN_UI_PROJECTION }, { resolveCurrentContributedAction }] = await Promise.all([
        import('@/sync/domains/scope/activeServerAccountScope'),
        import('@/components/appShell/plugins/committedPluginUiProjection'),
        import('@/components/plugins/reactNative/clientExecutableContributions'),
        import('@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness'),
        import('@/sync/domains/plugins/ui/projection'),
        import('@/components/appShell/currentUiContext/contributedActionInvocation'),
    ]);
    const accountLifetime = captureActiveServerAccountScopeLifetime()!;
    const { scope } = accountLifetime;
    const signal = new AbortController().signal;
    const manifest = PluginPortableReleaseManifestV1Schema.parse(authoredManifest);
    const pluginId = manifest.id;
    const accountOrigin = { ...scope, custodyId: 'data-view-account', sourceCustody: {
        kind: 'bundled_first_party' as const,
        packagedRuntime: { kind: 'source_declaration' as const, packageName: '@happier-dev/plugins-analytics-views' },
    } };
    const series = manifest.contributes.actions!.find(action => action.id === WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1.localId)!;
    if (series.execution.target !== 'account') throw new Error('Expected the authored Account Action');
    const registrationIndex = createPluginUiClientExecutableRegistrationIndex();
    const composition = createPluginUiClientExecutableComposition({ registrationIndex });
    const registration = registrationIndex.createScope({ pluginId, pluginVersion: manifest.version, contributes: manifest.contributes,
        target: { realm: 'account', ...series.execution.account, platform: resolvePluginUiClientExecutablePlatform() },
        executionOrigin: null, occurrenceId: accountOrigin.custodyId, lifecycle: { signal, isCurrent: accountLifetime.isCurrent },
        authority: { kind: 'account', ...accountOrigin }, accountLifetime });
    onTestFinished(() => registration.unwind());
    await activateAccount(registration.api);
    registration.commit();
    onTestFinished(publishAddressedAccountExecutables(scope, composition));

    const projectAction = (identity: { pluginId: string; localId: string }, occurrenceId: string) => ({
        id: identity.localId, pluginId: identity.pluginId, occurrenceId, title: identity.localId, available: true,
        scopes: ['global' as const], surfaces: ['ui' as const, 'plugin' as const], placementBindings: [], dangerLevel: 'safe' as const,
        authorization: { generation: { targetGeneration: occurrenceId, desiredGeneration: occurrenceId, appliedGeneration: occurrenceId },
            resourceSelections: [], scopedGrants: [], serviceAvailability: [], operatingSystemAuthorization: [] },
    });
    const daemonAction = (identity: { pluginId: string; localId: string }) => {
        const executionOrigin = { serverIdentityId, sourceRef: { machineId, pluginId: identity.pluginId, sourceCustody: {
            kind: 'development' as const, registeredRootId: identity.pluginId,
        } } };
        return { ...projectAction(identity, identity.pluginId), execution: { target: 'daemon' as const }, executionOrigin,
            hostOrigin: { ...scope, machineId, phase: 'current' as const, interactionEnabled: true, executionOrigin } };
    };
    const preview = { pluginId, localId: ANALYTICS_VIEW_ACTION_IDS.read };
    const readSeries = { pluginId, localId: series.id };
    const projection: PluginUiProjectionModel = { ...EMPTY_PLUGIN_UI_PROJECTION, actionsById: {
        [buildQualifiedPluginContributionKey(readSeries)]: { ...projectAction(readSeries, accountOrigin.custodyId),
            execution: series.execution, hostAccountOrigin: accountOrigin, accountActionDeclaration: series },
        [buildQualifiedPluginContributionKey(preview)]: daemonAction(preview),
        [buildQualifiedPluginContributionKey(SAVED_DATABASE_QUERY_READ_ACTION_V1)]: daemonAction(SAVED_DATABASE_QUERY_READ_ACTION_V1),
        [buildQualifiedPluginContributionKey(runViewStatement)]: daemonAction(runViewStatement),
    } };
    onTestFinished(publishCommittedAppShellPluginUiProjection(() => projection));
    expect(resolveCurrentContributedAction(() => projection, readSeries)?.kind).toBe('account');
    expect(resolveCurrentContributedAction(() => projection, preview)).toMatchObject({ kind: 'machine', origin: { machineId } });

    const artifactId = 'hourly-sales-view';
    const queryRef = { ownerAccountId: scope.accountId, rowId: 'sales-query', revision: 1 };
    const artifact = encodeAnalyticsViewArtifact({ title: 'Hourly sales', source: { kind: 'database-query', savedQuery: queryRef },
        presentation: { kind: 'table', series: { periodColumn: 'period', measureColumn: 'sales', granularity: 'hour' } } });
    account.home.artifacts(scope.serverId).replaceStoredRow(createPlainArtifactHttpFixture({ ...artifact, id: artifactId,
        sourceServerId: scope.serverId, title: 'Hourly sales', isDecrypted: true, ownerAccountId: scope.accountId,
        access: 'owner', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 }, scope.accountId));
    const previewTo = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    const period = previewTo - 3_600_000;
    const invokes: ReturnType<typeof ActionInvokeInputSchema.parse>[] = [];
    await answerExternalActionAccountForHome(account.home, scope.serverId, {
        actionId: ACTION_INVOKE_ACTION_ID_V1, machineId, tokenEpoch: 0, requesterInvocation: 'optional',
        execute(value, { target }) {
            const invocation = ActionInvokeInputSchema.parse(value);
            expect(target.machineId).toBe(machineId);
            invokes.push(invocation);
            switch (buildQualifiedPluginContributionKey(invocation.action)) {
                case buildQualifiedPluginContributionKey(SAVED_DATABASE_QUERY_READ_ACTION_V1):
                    return SavedDatabaseQueryReadResultV1Schema.parse({
                        ...queryRef, queryId: queryRef.rowId, label: 'Hourly sales',
                        connectionRef: { ownerAccountId: scope.accountId, connectionId: 'sales-db' },
                        parameters: [], visibility: 'private', status: 'verified', access: 'owner', contentDigest: 'a'.repeat(64),
                    });
                case buildQualifiedPluginContributionKey(runViewStatement):
                    return DatabaseOperationResultV1Schema.parse({ ok: true, operation: 'statement.run', results: [{
                        columns: [
                            { name: 'period', nativeType: 'timestamp with time zone', semanticType: 'temporal' },
                            { name: 'sales', nativeType: 'bigint', semanticType: 'integer' },
                        ],
                        rows: [{ cells: [
                            { type: 'temporal', nativeType: 'timestamp with time zone', value: new Date(period).toISOString() },
                            { type: 'integer', value: '12' },
                        ] }],
                        completeness: { complete: true },
                    }] });
                default: throw new Error('Unexpected database Action ' + buildQualifiedPluginContributionKey(invocation.action));
            }
        },
    });
    const condition = WorkflowHostedSeriesConditionV1Schema.parse({
        kind: 'threshold', seasonality: 'none', direction: 'above', threshold: 10, cooldownMs: 0,
        series: { kind: 'result', producer: { blockId: 'read-series' } },
    });
    const actionId = WORKFLOW_ANOMALY_BACKTEST_ACTION_ID_V1;
    const actionInput = { ...await readHostedDataViewBacktestInput(artifactId, condition, { accountLifetime, signal }), previewTo };
    await expect(callWorkflowAction({ actionId, input: actionInput, accountLifetime, signal,
        context: { externalActionTarget: resolveExternalActionTargetFromInputV1(actionId, actionInput) },
        parseResult: WorkflowAnomalyBacktestResultV1Schema.parse,
    })).resolves.toMatchObject({ kind: 'available', source: { periods: [{ period: { from: period, to: previewTo }, value: 12 }] } });
    expect(invokes).toEqual([
        expect.objectContaining({ action: SAVED_DATABASE_QUERY_READ_ACTION_V1, input: queryRef }),
        expect.objectContaining({ action: runViewStatement, input: expect.objectContaining({ savedQuery: queryRef }) }),
    ]);
});
