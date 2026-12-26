import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { answerExternalActionAccountForHome } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { projectArtifactBoundaryReadRow } from '@/dev/testkit/harness/artifactStoreBoundary';
import { act, renderHook } from '@/dev/testkit/hooks/renderHook';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1, createDeploymentTargetLinkHeaderV1 } from '@happier-dev/deployments/testing/v1';
import { createDeploymentEnvironmentHeaderV1, createDeploymentReceiptHeaderV1 } from '@happier-dev/protocol/testing/deploymentHeaderFixturesV1';
import { createDeploymentVariableBindingV1 } from '@happier-dev/deployment-protocol/testing/v1';

function createOpenedReceiptHeaderV1(overrides?: Parameters<typeof createDeploymentReceiptHeaderV1>[0]) {
  const header = createDeploymentReceiptHeaderV1(overrides);
  return { ...header, contentArtifactId: header.contentArtifactId ?? 'artifact-receipt' };
}
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol/v1';
import { DeploymentOwnServerContentV1Schema, DeploymentPlatformContentV1Schema, DeploymentEnvironmentCollectionV1Schema } from '@happier-dev/deployments/contracts/v1';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { encodeBase64 } from '@/encryption/base64';
import { createSealingLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createDeploymentReadControllerV1 } from '@happier-dev/deployments';
import { buildDeploymentAccountChangeV1, DEPLOYMENT_RECEIPTS_READ_BATCH_HTTP_PATH_V1, DeploymentDomainPageSuccessV1Schema, DeploymentEnvironmentListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentDomainHeaderV1Schema } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import * as storedAppInput from '@happier-dev/protocol/deployments/storedAppInputV1';
import { DATABASE_PLUGIN_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1,
    databaseActionLocalIdV1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { databaseActionMetadata } from '@happier-dev/plugin-sdk/actions';
import { type DatabaseDescriptorV1 } from '@happier-dev/plugin-sdk/database';
import { PluginProjectedActionV2Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { EMPTY_PLUGIN_UI_PROJECTION } from '@/sync/domains/plugins/ui/projection';
import { publishCommittedAppShellPluginUiProjection } from '@/components/appShell/plugins/committedPluginUiProjection';

import { installHostResourceWatchSocket } from './resourceWatchSocket.testFixture';

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);

async function addDeploymentArtifactHome(input: Readonly<{
    name: string;
    serverUrl: string;
    serverIdentityId: string;
    accountId: string;
    mode: 'plain' | 'e2ee';
}>) {
    const { mode, accountId, serverIdentityId, ...home } = input;
    if (mode === 'plain') return homes.addHome({ ...home, serverIdentityId, accountId, accountEncryptionMode: mode });
    const secret = new Uint8Array(32).fill(11);
    const token = `e30.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.signature`;
    const serverId = await homes.addHome({ ...home, serverIdentityId, accountId, accountEncryptionMode: mode,
        credentials: { token, secret: encodeBase64(secret, 'base64url') } });
    homes.answer(serverId, '/v1/account/encryption/currentness', {
        body: await createSealingLegacyAccountEncryptionCurrentnessFixture({ accountId, homeId: serverIdentityId, secret }),
    });
    return serverId;
}

const { createDeploymentReadTransport } = await import('./deploymentReadTransport');
const { createFrontDoorUiActionExecutor } = await import('@/sync/ops/actions/frontDoorRuntimeActionExecutor');
const { useDeploymentEnvironmentChecks, useDeploymentDataServicePage } = await import('./useDeploymentReads');
const { createPluginDeploymentCollectionHostReadStore } = await import('@/components/plugins/surfaces/pluginDeploymentCollectionHostRead');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { getStorage } = await import('@/sync/domains/state/storageStore');

/** The page's rows, whichever typed read returned them. */
const pageItems = (result: unknown) => (result as Readonly<{ value: Readonly<{ items: readonly unknown[] }> }>).value.items;

describe('deployment scoped read transport', () => {
    beforeEach(async () => { await homes.reset(); });
    afterEach(() => standardCleanup());

    it.each(['plain', 'e2ee'] as const)('opens one %s exact receipt Artifact across metadata-only updates and honors fresh Home refusals', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Receipt progress', serverUrl: 'https://receipt-versions.test',
            serverIdentityId: 'srv_receipt_versions', accountId: 'owner', mode });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        const fixture = createDeploymentReceiptDetailV1();
        const artifactId = fixture.deployment.contentArtifactId!;
        await account.createArtifactDocument({ artifactId, header: { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title: 'Build' },
            body: JSON.stringify(fixture.content) });
        let deployment = { ...fixture.deployment, state: 'running' as const, settledAtMs: undefined };
        let denied = false;
        const path = `/v1/deployments/receipts/${deployment.id}`;
        homes.answer(serverId, path, { select: () => ({ body: denied
            ? { ok: false, error: 'deployment_content_unavailable' } : { ok: true, deployment, cancellable: deployment.revision === 1 } }) });
        const transport = createDeploymentReadTransport(account.accountLifetime);
        const scope = account.accountLifetime.scope;
        const options = { signal: new AbortController().signal };
        const read = () => transport.readReceipt(scope, deployment.environmentId, deployment.id, options);
        const requestsTo = (target: string) => homes.requests.filter(({ path }) => path.split('?')[0] === target).length;
        const artifactRequests = () => requestsTo(`/v1/artifacts/${artifactId}`) + requestsTo('/v1/artifacts/read');
        try {
            const before = artifactRequests();
            expect(await read()).toMatchObject({ ok: true, value: { content: fixture.content, deployment: { revision: 1 } } });
            for (const revision of [2, 3, 4]) {
                deployment = { ...deployment, revision };
                expect(await read()).toMatchObject({ ok: true, value: { cancellable: false, deployment: { revision },
                    content: fixture.content } });
            }
            expect(requestsTo(path)).toBe(4);
            expect(artifactRequests() - before).toBe(1);

            deployment = { ...deployment, revision: 5, contentBodyVersion: deployment.contentBodyVersion! + 1 };
            expect(await read()).toMatchObject({ ok: false, failure: { code: 'deployment_conflict' } });
            expect(artifactRequests() - before).toBe(2);
            denied = true;
            // Refused is final; a Home that cannot be reached may be asked again, so a page keeps what it shows.
            expect(await read()).toMatchObject({ ok: false, failure: { code: 'deployment_content_unavailable', retryable: false } });
            expect(artifactRequests() - before).toBe(2);
            homes.answer(serverId, path, { select: () => { throw Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }); } });
            expect(await read()).toMatchObject({ ok: false, failure: { code: 'home_unreachable', retryable: true } });
        } finally { account.dispose(); }
    });

    it('opens the empty Apps collection without Artifact or authoring requests after Action admission', async () => {
        const serverId = await homes.addHome({ name: 'Empty deployments', serverUrl: 'https://empty-deployments.test',
            serverIdentityId: 'srv_empty_deployments', accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const scope = { serverId, accountId: 'account-owner' };
        homes.answer(serverId, '/v1/deployments/environments', { body: { ok: true, items: [], nextCursor: null,
            coverage: 'complete', totalCount: 0 } });
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const controller = createDeploymentReadControllerV1({ scope, transport: createDeploymentReadTransport(lifetime) });
        const before = homes.requests.length;
        const lease = controller.acquireCollection({}, { mounted: true, visible: true, focused: true });
        try {
            await lease.refresh();
            expect(lease.getSnapshot().value).toMatchObject({ items: [], totalCount: 0 });
            expect(homes.requests.slice(before).map(request => new URL(request.path, 'https://home.invalid').pathname).sort())
                .toEqual(['/v1/account/encryption/currentness', '/v1/deployments/environments', '/v2/account/settings']);
        } finally { lease.release(); controller.retire(); }
    });

    it.each(['plain', 'e2ee'] as const)('opens %s Environment and Backup subject names from private headers on the addressed Home', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Subject names', serverUrl: 'https://subject-names.test',
            serverIdentityId: 'srv_subject_names', accountId: 'account-owner', mode });
        const details = ['first', 'second'].map(id => createDeploymentEnvironmentDetailV1({
            environment: createDeploymentEnvironmentHeaderV1({ id, serverId: 'srv_subject_names', contentArtifactId: `subject-${id}` }),
        }));
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            for (const detail of details) await account.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Private staging' }, body: JSON.stringify(detail.content) });
        } finally { account.dispose(); }
        const root = '/v1/deployments/environments';
        const metadata = [...details.map(detail => detail.environment), {
            ...details[0]!.environment, id: 'unreadable', contentArtifactId: 'missing-private-header', name: 'Never use metadata title',
        }];
        const environmentReadIds: string[][] = [];
        homes.answer(serverId, root, { select: (_input, request) => {
            const ids = new URL(request.url).searchParams.getAll('environmentIds');
            environmentReadIds.push(ids);
            return ids.length > 0
                ? { body: { ok: true, items: metadata.filter(environment => ids.includes(environment.id)),
                    nextCursor: null, coverage: 'complete' } }
                : { body: { ok: true, items: metadata, nextCursor: 'next', coverage: 'partial' } };
        } });
        homes.answer(serverId, `${root}/first`, { status: 403 });
        await homes.addHome({ name: 'Focused foreign Home', serverUrl: 'https://foreign-subject-names.test', accountId: 'foreign-owner', active: true });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' },
            isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const { readAutomationSubjectPickerActionPage, readAutomationSubjectPickerSelection } = await import('@/sync/domains/workflows/automationSubjectPicker');
        for (const kind of ['environment', 'backup'] as const) {
            const before = homes.requests.length;
            const page = await readAutomationSubjectPickerActionPage({ lifetime, kind: { kind } });
            expect(page).toMatchObject({ items: details.map(detail => ({ label: 'Private staging', subject: {
                kind, serverId: detail.environment.serverId, environmentId: detail.environment.id,
            } })), nextCursor: 'next', coverage: 'partial' });
            const reads = homes.requests.slice(before);
            expect(reads.filter(request => request.path === '/v1/artifacts/read').map(request => request.input))
                .toEqual([{ artifactIds: metadata.map(environment => environment.contentArtifactId), projection: 'headers' }]);
            expect(reads.every(request => request.serverId === serverId)).toBe(true);
            const exactBefore = homes.requests.length;
            const exactMetadataBefore = environmentReadIds.length;
            expect(await readAutomationSubjectPickerSelection({ lifetime,
                subject: { kind, serverId, environmentId: 'first' } })).toMatchObject({
                label: 'Private staging', subject: { kind, serverId, environmentId: 'first' },
            });
            const exact = homes.requests.slice(exactBefore);
            expect(exact.filter(request => request.path.startsWith(root)).map(request => request.path.split('?')[0]))
                .toEqual([root]);
            expect(environmentReadIds.slice(exactMetadataBefore)).toEqual([['first']]);
            expect(exact.filter(request => request.path === '/v1/artifacts/read').map(request => request.input))
                .toEqual([{ artifactIds: [details[0]!.environment.contentArtifactId], projection: 'headers' }]);
        }
        const beforeForeign = homes.requests.length;
        await expect(readAutomationSubjectPickerSelection({ lifetime,
            subject: { kind: 'environment', serverId: 'foreign-subject-names.test', environmentId: 'first' },
        })).rejects.toMatchObject({ code: 'action_account_scope_changed' });
        expect(homes.requests).toHaveLength(beforeForeign);
    });

    it('reads runtime links for the visible Account Database page as one exact Environment set', async () => {
        const serverId = await homes.addHome({ name: 'Database page', serverUrl: 'https://database-page.test',
            serverIdentityId: 'srv_database_page', accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const scope = { serverId, accountId: 'account-owner' };
        const environments = ['first-db', 'second-db'].map(id => createDeploymentEnvironmentHeaderV1({ id, serverId,
            runtimeTargetLinkId: `target-${id}`, contentArtifactId: `artifact-${id}` }));
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        const artifacts = [];
        try {
            for (const environment of environments) {
                const detail = createDeploymentEnvironmentDetailV1({ environment });
                const content = { ...detail.content, template: {
                    templateRef: { sourceId: 'catalog', itemId: 'postgres', version: '1', ref: { kind: 'version', version: '1' } },
                    definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` }, services: ['database'],
                    data: [{ service: 'database', engine: 'postgres' }] } };
                await writer.createArtifactDocument({ artifactId: environment.contentArtifactId,
                    header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: environment.id }, body: JSON.stringify(content) });
                const stored = homes.artifacts(serverId).read(environment.contentArtifactId);
                if (!stored) throw new Error('Expected the fixture Artifact');
                artifacts.push(projectArtifactBoundaryReadRow(stored));
            }
        } finally { writer.dispose(); }
        const path = '/v1/deployments/environments';
        const links = environments.map(environment => createDeploymentTargetLinkHeaderV1({ id: environment.runtimeTargetLinkId!,
            environmentId: environment.id, state: 'configured', activeDeploymentId: undefined }));
        homes.answer(serverId, '/v1/deployments/data-services', { body: { ok: true,
            items: environments.map(environment => ({ environment })), artifacts, nextCursor: null } });
        homes.answer(serverId, path, { body: { ok: true, items: environments, runtimeTargetLinks: links, nextCursor: null } });
        for (const [index, environment] of environments.entries()) {
            homes.answer(serverId, `${path}/${environment.id}`, { body: { ok: true, environment, targetLinks: [links[index]] } });
        }
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const transport = createDeploymentReadTransport(lifetime);
        const signal = new AbortController().signal;
        const beforeBrowse = homes.requests.length;
        const browseOptions: Parameters<NonNullable<typeof transport.listDataServicePage>>[1] & { operationalFacts: false } = { operationalFacts: false };
        const browse = await transport.listDataServicePage!(scope, browseOptions, { signal });
        expect(browse).toMatchObject({ ok: true, value: { items: environments.map(environment => ({ environment,
            content: { template: { data: [{ service: 'database', engine: 'postgres' }] } } })) } });
        expect(homes.requests.slice(beforeBrowse).filter(request => request.path.startsWith(path))).toHaveLength(0);
        const before = homes.requests.length;
        const result = await transport.listDataServicePage!(scope, {}, { signal });
        const metadata = homes.requests.slice(before).filter(request => request.path.startsWith(path))
            .map(request => new URL(request.path, 'https://home.invalid'));
        expect(metadata.map(url => url.pathname)).toEqual([path]);
        expect(metadata[0]?.searchParams.getAll('environmentIds')).toEqual(environments.map(environment => environment.id));
        expect(result).toMatchObject({ ok: true, value: { items: environments.map(environment => ({ environment,
            databaseSizes: [{ service: 'database', size: { status: 'unavailable', reason: 'active_deployment_required' } }] })) } });
    });

    it('resolves Automations for the exact authored Database before its first deployment', async () => {
        const serverId = await homes.addHome({ name: 'Undeployed Database', serverUrl: 'https://undeployed-db.test',
            serverIdentityId: 'srv_undeployed_db', accountId: 'account-owner', currentAccount: true, active: true });
        const scope = { serverId, accountId: 'account-owner' };
        const { environment, content } = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({
            serverId, controllerMachineId: 'offline-controller', runtimeTargetLinkId: 'unused-runtime-link' }) });
        const selected = { ...content, bindings: [createDeploymentVariableBindingV1({ name: 'DB_NAME', phase: 'runtime',
            source: { kind: 'value', value: 'fixture-db' } })],
            template: { templateRef: { sourceId: 'catalog', itemId: 'postgres', version: '1', ref: { kind: 'version', version: '1' } },
                definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                services: ['database'], data: [{ service: 'database', engine: 'postgres', variables: { database: 'DB_NAME' } }] } };
        homes.answer(serverId, `/v1/deployments/environments/${environment.id}`, {
            body: { ok: true, environment, targetLinks: [] } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try { await writer.createArtifactDocument({ artifactId: environment.contentArtifactId,
            header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Database' }, body: JSON.stringify(selected) }); }
        finally { writer.dispose(); }
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const start = homes.requests.length;
        const result = await createDeploymentReadTransport(lifetime).listDataServicePage!(scope,
            { environmentId: environment.id }, { signal: new AbortController().signal });
        expect(result).toMatchObject({ ok: true, value: { items: [{ databaseSubjects: {
            database: { ok: true, subject: { kind: 'database', serverId, target: {
                kind: 'environment', environmentId: environment.id, service: 'database' } } },
        }, databaseSizes: [{ service: 'database', size: { status: 'unavailable', reason: 'active_deployment_required' } }] }] } });
        expect(homes.requests.slice(start).some(request => /\/v1\/actions\/(action.invoke|deployments.data.size)/.test(request.path))).toBe(false);
        // Home has no deployment receipt for this authored database. Preserve the
        // declared service as neverDeployed so the database page offers Deploy
        // instead of claiming it was removed; genuinely absent databases still
        // resolve to null.
        homes.answer(serverId, `/v1/deployments/environments/${environment.id}/deployments`, {
            body: { ok: true, items: [], nextCursor: null },
        });
        const direct = await createDeploymentReadTransport(lifetime).listDataServicePage!(scope,
            { environmentId: environment.id, database: 'database' }, { signal: new AbortController().signal });
        expect(direct).toMatchObject({ ok: true, value: { items: [{ selected: {
            address: { kind: 'selfHosted', data: { service: 'database' }, neverDeployed: true },
        } }] } });
        const absent = await createDeploymentReadTransport(lifetime).listDataServicePage!(scope,
            { environmentId: environment.id, database: 'removed-database' }, { signal: new AbortController().signal });
        expect(absent).toMatchObject({ ok: true, value: { items: [{ selected: { address: null } }] } });

        homes.answer(serverId, `/v1/deployments/environments/${environment.id}/deployments`, {
            body: { ok: true, items: [createDeploymentReceiptHeaderV1({ environmentId: environment.id, state: 'succeeded' })],
                nextCursor: null },
        });
        const previousDeployment = await createDeploymentReadTransport(lifetime).listDataServicePage!(scope,
            { environmentId: environment.id, database: 'database' }, { signal: new AbortController().signal });
        expect(previousDeployment).toMatchObject({ ok: true, value: { items: [{
            selected: { address: { kind: 'selfHosted', data: { service: 'database' } } },
        }] } });
        expect(previousDeployment.ok && previousDeployment.value.items[0]?.selected?.address?.kind === 'selfHosted'
            ? previousDeployment.value.items[0].selected.address.neverDeployed : undefined).toBeUndefined();
    });

    it('recovers the serving Database Automation subject from the exact receipt when discovery fails', async () => {
        const serverId = await homes.addHome({ name: 'Serving Database', serverUrl: 'https://serving-db.test',
            serverIdentityId: 'srv_serving_db', accountId: 'account-owner', currentAccount: true, active: true });
        const scope = { serverId, accountId: 'account-owner' };
        const { environment, content } = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({
            serverId, controllerMachineId: 'offline-controller', runtimeTargetLinkId: 'runtime-link' }) });
        const binding = (value: string) => createDeploymentVariableBindingV1({ name: 'DB_NAME', phase: 'runtime',
            source: { kind: 'value', value } });
        const selected = { ...content, bindings: [binding('next-draft-db')],
            template: { templateRef: { sourceId: 'catalog', itemId: 'postgres', version: '1', ref: { kind: 'version', version: '1' } },
                definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                services: ['database'], data: [{ service: 'database', engine: 'postgres', variables: { database: 'DB_NAME' } }] } };
        const receipt = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
            id: 'serving-receipt', environmentId: environment.id, targetLinkId: 'runtime-link',
            contentArtifactId: 'serving-receipt-artifact', state: 'succeeded',
        }) });
        const targetLink = createDeploymentTargetLinkHeaderV1({ id: receipt.deployment.targetLinkId, environmentId: environment.id,
            activeDeploymentId: receipt.deployment.id });
        const receiptContent = DeploymentOwnServerContentV1Schema.parse({ ...receipt.content, ownServer: {
            approvedInputBasis: { v: 1, environmentId: environment.id, environmentRevision: 1,
                targetLinkId: targetLink.id, targetLinkRevision: 1, sourceIntent: receipt.content.sourceIntent,
                manifestFingerprint: 'manifest', configInputDigests: [], physicalProjectName: 'project', toolVersion: '2.40.1',
                services: ['database'], profiles: [], members: [{ machineId: 'machine-a', installationId: 'installation-a' }],
                bindings: [binding('serving-db')], images: [] },
        } });
        homes.answer(serverId, `/v1/deployments/environments/${environment.id}`, {
            body: { ok: true, environment, targetLinks: [targetLink] } });
        const receiptPath = `/v1/deployments/receipts/${receipt.deployment.id}`;
        homes.answer(serverId, receiptPath, { body: { ok: true, deployment: receipt.deployment, cancellable: false } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try {
            await writer.createArtifactDocument({ artifactId: environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Database' }, body: JSON.stringify(selected) });
            await writer.createArtifactDocument({ artifactId: receipt.deployment.contentArtifactId,
                header: { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title: 'Serving Database', steps: receiptContent.steps },
                body: JSON.stringify(receiptContent) });
        } finally { writer.dispose(); }
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const before = homes.requests.length;
        const result = await createDeploymentReadTransport(lifetime).listDataServicePage!(scope,
            { environmentId: environment.id }, { signal: new AbortController().signal });
        expect(result).toMatchObject({ ok: true, value: { items: [{ databaseSubjects: {
            database: { ok: true, subject: { kind: 'database', serverId, target: {
                kind: 'environment', environmentId: environment.id, service: 'database' } } },
        } }] } });
        const reads = homes.requests.slice(before);
        const receiptPaths = reads.filter(request => request.path.includes('/receipts/'))
            .map(request => new URL(request.path, 'https://home.invalid').pathname);
        expect([...new Set(receiptPaths)]).toEqual([receiptPath]);
    });

    it.each(['deployment_service', 'managed_deployment', 'deployment_service_disabled', 'selected_environment', 'selected_environment_refused',
        'selected_environment_cold', 'parallel_sizes', 'parallel_selected_database'] as const)('reads %s database size and only discovers Workbench subjects for a selected Environment', async kind => {
        const parallelSizes = kind === 'parallel_sizes';
        const parallelSelected = kind === 'parallel_selected_database';
        const disabled = kind === 'deployment_service_disabled';
        const nativeKind = kind !== 'managed_deployment';
        const cold = kind === 'selected_environment_cold';
        const exactEnvironment = kind === 'selected_environment' || kind === 'selected_environment_refused' || cold || parallelSelected;
        const subjectReadRefused = kind === 'selected_environment_refused';
        // QA-B E14: the native PostgreSQL template names its service database and its database happier.
        const service = exactEnvironment ? 'database' : 'postgres';
        const databaseName = exactEnvironment ? 'happier' : 'receipt-database';
        const serverIdentityId = 'srv_database_size';
        const serverId = await homes.addHome({ name: 'Database size', serverUrl: 'https://database-size.test',
            serverIdentityId, accountId: 'account-owner', currentAccount: true, active: false });
        await homes.addHome({ name: 'Other Account', serverUrl: 'https://other-database-size.test',
            accountId: 'other-account', currentAccount: true, active: true });
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId,
            controllerMachineId: 'controller', runtimeTargetLinkId: 'runtime-link' }) });
        const content = { ...detail.content, template: {
            templateRef: { sourceId: 'catalog', itemId: 'postgres', version: '1', ref: { kind: 'version' as const, version: '1' } },
            definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` }, services: [service],
            data: kind === 'managed_deployment' ? [] : [{ service, engine: 'postgres' as const }] } };
        if (parallelSizes) {
            content.template.services.push('analytics');
            content.template.data.push({ service: 'analytics', engine: 'postgres' });
        }
        const environmentRef = { serverId, projectSourceId: detail.environment.projectSourceId, environmentId: detail.environment.id };
        const runtimeLink = createDeploymentTargetLinkHeaderV1({ id: 'runtime-link', environmentId: detail.environment.id,
            activeDeploymentId: 'serving-receipt', machines: ['member'],
            members: [{ machineId: 'member', installationId: 'member-installation', state: 'active' }] });
        const runtimeMember = runtimeLink.members[0]!;
        const native: DatabaseDescriptorV1 = { target: { kind: 'deployment_service', environment: environmentRef,
            targetLinkId: 'runtime-link', deploymentId: 'serving-receipt', serviceId: service, database: databaseName },
            engine: 'postgresql', label: 'Postgres', origin: { label: 'Active deployment' }, capabilities: [],
            placement: { serverId, accountId: 'account-owner', machineId: runtimeMember.machineId, installationId: runtimeMember.installationId },
            automationSubject: { ok: true, subject: { kind: 'database', serverId,
                target: { kind: 'environment', environmentId: detail.environment.id, service } } } };
        const nativeWithoutSubject: DatabaseDescriptorV1 = (({ automationSubject: _automationSubject, ...descriptor }) => descriptor)(native);
        const managed = (database: string): DatabaseDescriptorV1 => ({ ...native,
            target: { kind: 'managed_deployment', environment: environmentRef, targetLinkId: 'managed-link',
                contribution: { pluginId: 'provider', contributionId: 'data' }, platformProjectId: 'provider-project', branchId: 'branch', database },
            automationSubject: { ok: true, subject: { kind: 'database', serverId, target: { kind: 'managed_deployment',
                environmentId: detail.environment.id, targetLinkId: 'managed-link' } } } });
        // A native deployment_service descriptor from an older daemon may omit the optional projection field. The
        // transport still owns enough canonical target data to project the native subject deterministically.
        const selected = exactEnvironment ? nativeWithoutSubject : nativeKind ? native : managed('first-database');
        const targets = nativeKind ? [selected] : [selected, managed('second-database')];
        homes.answer(serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: { ok: true,
            environment: detail.environment, targetLinks: [runtimeLink] } });
        homes.answer(serverId, '/v1/deployments/environments', { body: { ok: true,
            items: [detail.environment], runtimeTargetLinks: [runtimeLink], nextCursor: null } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try { await writer.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
            header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Database' }, body: JSON.stringify(content) }); }
        finally { writer.dispose(); }
        const stored = homes.artifacts(serverId).read(detail.environment.contentArtifactId);
        if (!stored) throw new Error('Expected the Account Environment Artifact');
        // The selected Environment is not on the first Account page. Its own read must not depend on that page.
        const inventory = nativeKind ? [{ environment: detail.environment }] : ['managed-a', 'managed-b', 'managed-c']
            .map((id, index) => ({ environment: { ...detail.environment, id,
                projectSourceId: index === 1 ? 'another-project' : detail.environment.projectSourceId } }));
        const projectSources = [
            { id: 'another-project', name: 'Second Project' },
            { id: detail.environment.projectSourceId, name: 'Saved Project name' },
        ];
        homes.answer(serverId, '/v1/deployments/data-services', { body: { ok: true, items: exactEnvironment ? [] : inventory,
            ...(kind === 'deployment_service_disabled' ? {} : { projectSources }),
            artifacts: [projectArtifactBoundaryReadRow(stored)], nextCursor: null } });
        const listLocalId = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION,
            actionsById: Object.fromEntries([DATABASE_TARGETS_LIST_ACTION_ID_V1].map(id => {
                const localId = databaseActionLocalIdV1(id);
                const metadata = databaseActionMetadata[id];
                const machineId = 'controller';
                return [`${DATABASE_PLUGIN_ID_V1}/${localId}`, { ...PluginProjectedActionV2Schema.parse({
                    title: metadata.title, dangerLevel: metadata.dangerLevel, readOnly: metadata.readOnly,
                    placementBindings: metadata.placementBindings,
                    ...('confirmation' in metadata ? { confirmation: metadata.confirmation } : {}),
                    ...('confirmationWhen' in metadata ? { confirmationWhen: metadata.confirmationWhen } : {}),
                    id: localId, pluginId: DATABASE_PLUGIN_ID_V1,
                    scopes: ['global', 'machine'], surfaces: ['ui'], execution: { target: 'daemon' },
                    occurrenceId: `database:${localId}`, available: true }),
                    hostOrigin: { serverId, machineId, interactionEnabled: true, phase: 'current',
                        executionOrigin: { serverIdentityId, materializationRef: {
                            machineId, pluginId: DATABASE_PLUGIN_ID_V1, materializationId: 'database-materialization' } } } }];
            })) };
        const withdraw = publishCommittedAppShellPluginUiProjection(() => disabled || cold ? EMPTY_PLUGIN_UI_PROJECTION : projection);
        const machineRpc = cold ? vi.spyOn(await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc'), 'machineRpcWithServerScope')
            .mockImplementation(async (request) => {
                expect(request).toMatchObject({ machineId: 'controller', method: RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE });
                const { hostOrigin, ...declaration } = Object.values(projection.actionsById)[0]!;
                return { protocolVersion: 1, projection: { v: 2, generation: 1, actionsById: {
                    [`${DATABASE_PLUGIN_ID_V1}/${listLocalId}`]: { ...declaration, executionOrigin: hostOrigin.executionOrigin },
                } } } as never;
            }) : null;
        const invocations: unknown[] = [];
        const sizeInputs: unknown[] = [];
        const workbenchInputs: unknown[] = [];
        const actionsMaySettle = createDeferred<void>();
        await answerExternalActionAccountForHome(homes, serverId, { actionId: 'action.invoke', tokenEpoch: 0,
            machineId: 'controller', installationId: 'controller-installation',
            additionalMachines: [{ machineId: runtimeMember.machineId, installationId: runtimeMember.installationId }],
            failure: () => subjectReadRefused ? { errorCode: 'target_unavailable', error: 'Target unavailable' } : null,
            execute: async (value, context) => {
                invocations.push(context.envelope);
                workbenchInputs.push(value);
                if (parallelSelected) await actionsMaySettle.promise;
                expect(context.requesterAccountContext.token).toBe(writer.credentials.token);
                const input = value as { action: { localId: string } };
                expect(input.action.localId).toBe(listLocalId);
                return { targets, completeness: { complete: true } };
            } });
        await answerExternalActionAccountForHome(homes, serverId, { actionId: 'deployments.data.size', tokenEpoch: 0,
            machineId: runtimeMember.machineId, installationId: runtimeMember.installationId,
            additionalMachines: [{ machineId: 'controller', installationId: 'controller-installation' }],
            execute: async (value, context) => {
                invocations.push(context.envelope);
                sizeInputs.push(value);
                if (parallelSelected || parallelSizes) {
                    await actionsMaySettle.promise;
                    if ((value as { service: string }).service === 'analytics') return {
                        ok: false, error: 'machine_unavailable', role: 'target',
                        machineIds: [runtimeMember.machineId], nextActions: ['start'],
                    };
                }
                return { ok: true, size: { service, deploymentId: 'serving-receipt',
                    size: { status: 'available', bytes: 4096, measurement: 'database_bytes', observedAtMs: 1 },
                    growth: { status: 'unavailable', reason: 'previous_sample_required' } } };
            } });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' },
            isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const transport = createDeploymentReadTransport(lifetime);
        const controller = exactEnvironment && !parallelSelected ? createDeploymentReadControllerV1({ scope: lifetime.scope, transport }) : null;
        const accountPage = controller?.acquireDataServicePage({}, { mounted: true, visible: true, focused: true });
        await accountPage?.refresh();
        const beforeExactRead = homes.requests.filter(request => request.path === '/v1/actions/action.invoke').length;
        const exactRead = controller ? await renderHook(() => useDeploymentDataServicePage(controller,
            { mounted: true, visible: true, focused: true }, { environmentId: detail.environment.id })) : null;
        try {
            if (parallelSelected) {
                const read = transport.listDataServicePage!(lifetime.scope, {
                    environmentId: detail.environment.id, database: service,
                }, { signal: new AbortController().signal });
                try {
                    // Neither Action may depend on the other response.
                    await vi.waitFor(() => expect([sizeInputs.length, workbenchInputs.length]).toEqual([1, 1]));
                } finally {
                    actionsMaySettle.resolve();
                    expect(await read).toMatchObject({ ok: true, value: { items: [{
                        databaseSizes: [{ service, size: { status: 'available' } }],
                        workbenchTarget: { ok: true, value: selected },
                    }] } });
                    expect([sizeInputs.length, workbenchInputs.length]).toEqual([1, 1]);
                }
                return;
            }
            if (parallelSizes) {
                const controller = createDeploymentReadControllerV1({ scope: lifetime.scope, transport });
                const lease = controller.acquireDataServicePage({}, { mounted: true, visible: true, focused: true });
                const read = lease.refresh();
                try {
                    try {
                        // Both actions must start while the admitted page is visible and neither has settled.
                        await vi.waitFor(() => expect(sizeInputs).toHaveLength(2));
                        expect(lease.getSnapshot()).toMatchObject({ status: 'ready', value: { items: [{
                            environment: { id: detail.environment.id },
                            content: { template: { data: [{ service }, { service: 'analytics' }] } },
                        }] } });
                        expect(lease.getSnapshot().value?.items[0]?.databaseSizes).toBeUndefined();
                    } finally {
                        actionsMaySettle.resolve();
                        await read;
                    }
                    expect(lease.getSnapshot()).toMatchObject({ status: 'ready', value: { items: [{ databaseSizes: [
                        { service, size: { status: 'available' } },
                        { service: 'analytics', size: { status: 'unavailable', reason: 'machine_unavailable' } },
                    ] }] } });
                    expect(sizeInputs).toHaveLength(2);
                } finally {
                    lease.release();
                    controller.retire();
                }
                return;
            }
            if (exactRead) await vi.waitFor(() => expect(exactRead.getCurrent().snapshot.status).toBe('ready'));
            const page = exactRead ? { ok: true as const, value: exactRead.getCurrent().snapshot.value! }
                : await transport.listDataServicePage!(lifetime.scope, {}, { signal: new AbortController().signal });
            if (exactRead) {
                expect(beforeExactRead).toBe(0);
                expect(page).toMatchObject({ ok: true, value: { items: [{ environment: { id: detail.environment.id } }],
                    hasNextPage: false, hasPreviousPage: false } });
                expect(homes.requests.filter(request => new URL(request.path, 'https://home.invalid').pathname === '/v1/deployments/data-services')).toHaveLength(1);
            }
            if (nativeKind) {
                expect(page, JSON.stringify({ page, sizeInputs })).toMatchObject({ ok: true, value: { items: [{ databaseSizes: [{ service,
                    deploymentId: 'serving-receipt', size: { status: 'available', bytes: 4096 } }] }] } });
                expect(sizeInputs).toMatchObject([{ environmentId: detail.environment.id, expectedRevision: detail.environment.revision,
                    service, targetLinkId: 'runtime-link', deploymentId: 'serving-receipt',
                    machineId: runtimeMember.machineId, installationId: runtimeMember.installationId }]);
                if (subjectReadRefused) expect(page).toMatchObject({ ok: true, value: { coverage: 'partial', items: [{
                    databaseSubjects: {}, databaseSubjectFailure: { code: 'target_unavailable' },
                }] } });
                else if (exactEnvironment) expect(page).toMatchObject({ ok: true, value: { items: [{ databaseSubjects: {
                    [service]: { ok: true, subject: { kind: 'database', serverId,
                        target: { kind: 'environment', environmentId: detail.environment.id, service } } },
                } }] } });
                expect(invocations).toHaveLength(exactEnvironment ? 2 : 1);
                expect(invocations).toContainEqual(expect.objectContaining({
                    target: expect.objectContaining({ kind: 'machine', machineId: runtimeMember.machineId }),
                    input: expect.objectContaining({ service }),
                }));
                if (exactEnvironment) expect(invocations).toContainEqual(expect.objectContaining({
                    target: expect.objectContaining({ kind: 'machine', machineId: 'controller' }),
                    input: expect.objectContaining({ action: expect.objectContaining({ pluginId: DATABASE_PLUGIN_ID_V1, localId: listLocalId }) }),
                }));
            } else {
                expect(page).toMatchObject({ ok: true, value: { items: inventory.map(({ environment }) => ({
                    environment: { id: environment.id }, databaseSizes: [],
                })) } });
            }
            if (!exactEnvironment) {
                expect(page).toMatchObject({ ok: true, value: { items: inventory.map(({ environment }) => ({
                    projectSourceName: disabled ? null : projectSources.find(source => source.id === environment.projectSourceId)?.name,
                })) } });
                expect(homes.requests.filter(request => new URL(request.path, 'https://home.invalid').pathname
                    === '/v1/deployments/data-services')).toHaveLength(1);
                expect(homes.requests.filter(request => request.path.startsWith('/v1/projects/sources'))).toHaveLength(0);
            }
            const workbenchRequests = homes.requests.filter(request => request.path === '/v1/actions/action.invoke');
            expect(workbenchRequests).toHaveLength(exactEnvironment ? 1 : 0);
            if (exactEnvironment) expect(workbenchRequests[0]?.serverId).toBe(serverId);
            if (machineRpc) expect(machineRpc).toHaveBeenCalledTimes(1);
        } finally { await exactRead?.unmount(); accountPage?.release(); controller?.retire(); withdraw(); machineRpc?.mockRestore(); }
    });

    it('reuses warm environmentDetail, emits onAdmittedPage shell without speculative workbenchTarget before slow reads, and skips duplicate environment GET on deployments.data.size', async () => {
        const serverId = await homes.addHome({ name: 'Warm Database', serverUrl: 'https://warm-db.test',
            serverIdentityId: 'srv_warm_db', accountId: 'account-owner', currentAccount: true, active: true });
        const scope = { serverId, accountId: 'account-owner' };
        const controllerMachineId = 'controller-machine';
        const installationId = 'controller-installation';
        const targetLink = createDeploymentTargetLinkHeaderV1({ id: 'runtime-link', environmentId: 'env-warm',
            activeDeploymentId: 'serving-receipt', machines: [controllerMachineId],
            members: [{ machineId: controllerMachineId, installationId, state: 'active' }] });
        const base = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({
            id: 'env-warm', serverId, controllerMachineId, runtimeTargetLinkId: targetLink.id }), targetLinks: [{ targetLink }] });
        const content = { ...base.content, bindings: [createDeploymentVariableBindingV1({ name: 'POSTGRES_DB', phase: 'runtime',
            source: { kind: 'value', value: 'draft-only' } })],
            template: { templateRef: { sourceId: 'catalog', itemId: 'postgres', version: '17', ref: { kind: 'version' as const, version: '17' } },
                definition: { kind: 'stored' as const, contentRevision: 1, composeDigest: `sha256:${'a'.repeat(64)}` },
                services: ['database'], data: [{ service: 'database', engine: 'postgres' as const, variables: { database: 'POSTGRES_DB' } }] } };
        const warmDetail = { ...base, content, runtimeTargetLink: targetLink, builtInUrls: null, memberVersions: {}, secretRevisions: [] };
        const slowSize = createDeferred<void>();
        const slowTargets = createDeferred<void>();
        await answerExternalActionAccountForHome(homes, serverId, { actionId: 'deployments.data.size', tokenEpoch: 0,
            machineId: controllerMachineId, installationId,
            execute: async value => {
                await slowSize.promise;
                return { ok: true, size: { service: (value as { service: string }).service, deploymentId: 'serving-receipt',
                    size: { status: 'available', bytes: 8192, measurement: 'database_bytes', observedAtMs: 1 },
                    growth: { status: 'unavailable', reason: 'previous_sample_required' } } };
            } });
        await answerExternalActionAccountForHome(homes, serverId, { actionId: 'action.invoke', tokenEpoch: 0,
            machineId: controllerMachineId, installationId,
            execute: async () => {
                await slowTargets.promise;
                return { targets: [{ target: { kind: 'deployment_service', environment: { serverId, projectSourceId: base.environment.projectSourceId,
                    environmentId: base.environment.id }, deploymentId: 'serving-receipt', targetLinkId: targetLink.id, serviceId: 'database', database: 'happier' },
                    label: 'happier', engine: 'postgresql', origin: { label: content.name }, capabilities: [],
                    placement: { serverId, accountId: 'account-owner', machineId: controllerMachineId, installationId } }],
                    completeness: { complete: true } };
            } });
        const listLocalId = databaseActionLocalIdV1(DATABASE_TARGETS_LIST_ACTION_ID_V1);
        const metadata = databaseActionMetadata[DATABASE_TARGETS_LIST_ACTION_ID_V1];
        const withdrawProjection = publishCommittedAppShellPluginUiProjection(() => ({
            ...EMPTY_PLUGIN_UI_PROJECTION,
            actionsById: {
                [`${DATABASE_PLUGIN_ID_V1}/${listLocalId}`]: {
                    ...PluginProjectedActionV2Schema.parse({
                        title: metadata.title, dangerLevel: metadata.dangerLevel, readOnly: metadata.readOnly,
                        placementBindings: metadata.placementBindings,
                        ...('confirmation' in metadata ? { confirmation: metadata.confirmation } : {}),
                        ...('confirmationWhen' in metadata ? { confirmationWhen: metadata.confirmationWhen } : {}),
                        id: listLocalId, pluginId: DATABASE_PLUGIN_ID_V1,
                        scopes: ['global', 'machine'], surfaces: ['ui'], execution: { target: 'daemon' },
                        occurrenceId: `database:${listLocalId}`, available: true,
                    }),
                    hostOrigin: {
                        serverId, machineId: controllerMachineId, interactionEnabled: true, phase: 'current',
                        executionOrigin: {
                            serverIdentityId: 'srv_warm_db',
                            materializationRef: { machineId: controllerMachineId, pluginId: DATABASE_PLUGIN_ID_V1, materializationId: 'database-materialization' },
                        },
                    },
                },
            },
        }));
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const transport = createDeploymentReadTransport(lifetime);
        const before = homes.requests.length;
        const admittedPages: Array<{ items: Array<Record<string, unknown>> }> = [];
        const pending = transport.listDataServicePage!(scope, { environmentId: base.environment.id, database: 'database' }, {
            signal: new AbortController().signal,
            environmentDetail: warmDetail,
            onAdmittedPage: page => { admittedPages.push(page as unknown as { items: Array<Record<string, unknown>> }); },
        });
        try {
            await vi.waitFor(() => expect(admittedPages).toHaveLength(1));
            expect(admittedPages[0]).toMatchObject({
                items: [{
                    selected: {
                        detail: { environment: { id: base.environment.id } },
                        address: { kind: 'selfHosted', data: { service: 'database', engine: 'postgres' } },
                    },
                }],
            });
            expect(admittedPages[0].items[0]?.workbenchTarget).toBeUndefined();
            expect(admittedPages[0].items[0]?.databaseSubjects).toBeUndefined();
            expect(admittedPages[0].items[0]?.databaseSizes).toBeUndefined();
            slowSize.resolve(undefined);
            slowTargets.resolve(undefined);
            const settled = await pending;
            expect(settled, JSON.stringify({ settled, reqs: homes.requests.slice(before).map(r => `${r.method} ${r.path}`) })).toMatchObject({ ok: true, value: { items: [{
                databaseSizes: [{ service: 'database', size: { status: 'available', bytes: 8192 } }],
                workbenchTarget: {
                    ok: true,
                    value: {
                        target: { kind: 'deployment_service', serviceId: 'database', database: 'happier', deploymentId: 'serving-receipt' },
                        placement: { serverId, accountId: 'account-owner', machineId: controllerMachineId, installationId },
                    },
                },
            }] } });
            const envGets = homes.requests.slice(before).filter(request =>
                request.method === 'GET' && new URL(request.path, 'https://home.invalid').pathname === `/v1/deployments/environments/${base.environment.id}`);
            expect(envGets).toHaveLength(0);
        } finally {
            withdrawProjection();
            slowSize.resolve(undefined);
            slowTargets.resolve(undefined);
            await pending.catch(() => {});
        }
    });

    it.each(['plain', 'e2ee'] as const)('projects %s live addresses from the serving receipt and current Domains in one batch, including latest commit facts', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Live address', serverUrl: 'https://live-address.test',
            serverIdentityId: 'srv_live_address', accountId: 'account-owner', mode });
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId }) });
        const active = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
            id: 'serving-old', contentArtifactId: 'serving-artifact', state: 'succeeded' }) });
        active.content.commitSubject = 'Older serving commit';
        const actor = { actorKind: 'agent', sessionId: 'deploy-session', onBehalfOf: { serverId, accountId: 'account-owner' } };
        Object.assign(active.content, { actor });
        const latest = createDeploymentReceiptHeaderV1({ id: 'latest-failed', contentArtifactId: 'failed-artifact',
            state: 'failed', requestedByAccountId: 'latest-requester' });
        const withoutSubject = { ...latest, contentArtifactId: 'without-commit-subject' };
        const unreadable = { ...latest, contentArtifactId: 'unreadable-latest-body' };
        const runtime = createDeploymentTargetLinkHeaderV1({ activeDeploymentId: active.deployment.id });
        const domain = DeploymentDomainHeaderV1Schema.parse({ v: 1, id: 'current-domain', environmentId: detail.environment.id,
            targetLinkId: runtime.id, revision: 1, state: 'active', contentArtifactId: 'current-domain-artifact',
            contentHeaderVersion: 1, contentBodyVersion: 1, createdByAccountId: 'account-owner', createdAtMs: 1000, updatedAtMs: 1000 });
        const platform = createDeploymentReceiptDetailV1({ deployment: createOpenedReceiptHeaderV1({
            id: 'platform-serving', contentArtifactId: 'platform-artifact', state: 'succeeded' }),
            content: DeploymentPlatformContentV1Schema.parse({ sourceIntent: { kind: 'repository', projectSourceId: 'source-app',
                sourceRevision: 1, sha: 'b'.repeat(40) }, commitSubject: 'Repair worker startup',
                sourceMethod: 'gitIntegration', machines: [], images: [], machineResults: [], steps: [],
                platform: { credentialPrincipal: { kind: 'account', accountId: 'account-owner', purpose: {
                    consumer: { pluginId: 'happier.deployment-vercel', localId: 'targets-inspect-v1' }, purpose: 'deploy.manage' },
                    target: { kind: 'account', account: { service: { pluginId: 'happier.machine-vercel', localId: 'vercel' }, accountId: 'connected' } } },
                    providerIdentity: { providerAccountId: 'team', providerResourceId: 'project', providerEnvironment: 'production' },
                    providerEnvironment: { kind: 'native', selection: { kind: 'production' } }, targetLinkRevision: 1,
                    observation: { v: 1, state: 'succeeded', observedAtMs: 1000, urls: ['https://platform.example.test/'] } } }) });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try {
            for (const [id, kind, title, body] of [
                [detail.environment.contentArtifactId, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, 'App', detail.content],
                [active.deployment.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Serving revision', active.content],
                [latest.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Failed revision', platform.content],
                [withoutSubject.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Uncaptured commit', { ...platform.content, commitSubject: undefined }],
                [unreadable.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Readable receipt header', {}],
                [platform.deployment.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Platform revision', platform.content],
                [domain.contentArtifactId, 'deployment-domain.v1', 'Current Domain', { hostname: 'app.example.test',
                    target: { service: 'app', containerPort: 3000 } }],
            ] as const) await writer.createArtifactDocument({ artifactId: id ?? undefined, header: { kind, title }, body: JSON.stringify(body) });
        } finally { writer.dispose(); }
        const root = '/v1/deployments/environments';
        const base = DeploymentEnvironmentListResultV1Schema.parse({ ok: true, items: [detail.environment],
            currentDeployments: [latest], runtimeTargetLinks: [runtime], nextCursor: null });
        const respond = (overrides: object = {}) => homes.answer(serverId, root, { body: { ...base,
            servingDeployments: [active.deployment], liveAddressDomains: [domain], totalCount: 1, ...overrides } });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' },
            isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const transport = createDeploymentReadTransport(lifetime);
        const options = { signal: new AbortController().signal };
        const building = { ...platform.deployment, state: 'running' as const };
        homes.answer(serverId, `/v1/deployments/receipts/${building.id}`, {
            body: { ok: true, deployment: building, cancellable: true },
        });
        expect(await transport.readReceipt(lifetime.scope, building.environmentId, building.id, options))
            .toMatchObject({ ok: true, value: { cancellable: false } });
        const readItem = async () => {
            const page = await transport.listEnvironments(lifetime.scope, { includeTotal: true }, options);
            expect(page.ok, JSON.stringify(page)).toBe(true);
            if (!page.ok) throw new Error(page.failure.code);
            return DeploymentEnvironmentCollectionV1Schema.parse(page.value).items[0]!;
        };
        respond();
        const counted = await transport.listEnvironments(lifetime.scope, { includeTotal: true }, options);
        expect(counted).toMatchObject({ ok: true, value: { totalCount: 1 } });
        const before = homes.requests.length;
        expect(await readItem()).toMatchObject({ liveAddress: 'https://app.example.test/', currentDeployment: {
            id: latest.id, commitSubject: 'Repair worker startup', requestedByAccountId: 'latest-requester',
            source: { kind: 'repository', sha: 'b'.repeat(40), subject: 'Repair worker startup' },
        } });
        const reads = homes.requests.slice(before);
        const contentReadPaths = reads.map(request => request.path.split('?')[0])
            .filter(path => path === root || path === '/v1/artifacts/read');
        expect(contentReadPaths).toEqual([root]);
        expect(reads.filter(request => request.path.startsWith(`${root}/`))).toEqual([]);

        // The PR preview shares the detail's ready decision. An address that needs attention
        // remains useful in Home, but it cannot make a PR preview read as deployed.
        const previewQuery = { previewPullRequestIds: ['42'],
            previewRepository: { kind: 'github' as const, deployment: 'https://github.com', repository: 'owner/app' } };
        respond({ liveAddressDomains: [{ ...domain, state: 'warning' }] });
        expect(await readItem()).toHaveProperty('liveAddress', 'https://app.example.test/');
        expect(await transport.listEnvironments(lifetime.scope, previewQuery, options)).toMatchObject({
            ok: true, value: { items: [{ liveAddress: null }] },
        });
        respond();
        expect(await transport.listEnvironments(lifetime.scope, previewQuery, options)).toMatchObject({
            ok: true, value: { items: [{ liveAddress: 'https://app.example.test/' }] },
        });
        respond({ items: [], currentDeployments: [], runtimeTargetLinks: [], servingDeployments: [], liveAddressDomains: [],
            coverage: 'complete', nativePreviewAvailable: true });
        const nativeQuery = { ...previewQuery, includeNativePreviewAvailability: true as const };
        const providerOnly = await transport.listEnvironments(lifetime.scope, nativeQuery, options);
        expect(providerOnly).toMatchObject({ ok: true, value: { items: [], nativePreviewAvailable: true } });
        if (!providerOnly.ok) throw new Error(providerOnly.failure.code);
        expect(DeploymentEnvironmentCollectionV1Schema.parse(providerOnly.value).nativePreviewAvailable).toBe(true);
        homes.answer(serverId, root, { select: (_input, request) => {
            const later = new URL(request.url).searchParams.has('cursor');
            return { body: { ok: true, items: [], currentDeployments: [], runtimeTargetLinks: [], coverage: 'complete',
                ...(later ? { nativePreviewAvailable: true } : {}), nextCursor: later ? null : 'native-later' } };
        } });
        const previewController = createDeploymentReadControllerV1({ scope: lifetime.scope, transport });
        const previewLease = previewController.acquireCollection({ ...nativeQuery, allPages: true },
            { mounted: true, visible: true, focused: true });
        try {
            await previewLease.refresh();
            expect(previewLease.getSnapshot()).toMatchObject({ status: 'ready', value: {
                items: [], coverage: 'complete', nativePreviewAvailable: true, hasNextPage: false,
            } });
        } finally { previewLease.release(); previewController.retire(); }
        const legacyOptions: (string | null)[] = [];
        homes.answer(serverId, root, { select: (_input, request) => {
            const option = new URL(request.url).searchParams.get('includeNativePreviewAvailability');
            legacyOptions.push(option);
            return option === 'true' ? { status: 400, body: { ok: false, error: 'deployment_invalid' } }
                : { body: base };
        } });
        expect(await transport.listEnvironments(lifetime.scope, nativeQuery, options))
            .toMatchObject({ ok: true, value: { items: [{ environment: { id: detail.environment.id } }] } });
        expect(legacyOptions).toEqual(['true', null]);
        const nativePreviews = [{ environmentId: 'native-env', targetLinkId: 'native-link', result: { v: 1, kind: 'batch',
            results: [{ key: '42', result: { v: 1, kind: 'matched', providerDeploymentId: 'native-preview', url: 'https://review.example.test/' } }],
        } }];
        const findPreview = { pullRequests: [{ key: '42', pullRequestNumber: 42, headBranch: 'feature', headSha: 'b'.repeat(40) }] };
        const retainedPreview = createDeploymentEnvironmentHeaderV1({ ...detail.environment,
            purpose: 'preview', previewPullRequestId: '42', previewRepositoryId: 'preview-repo',
            previewTemplateEnvironmentId: 'preview-template', previewTargetLinkId: runtime.id });
        const nativePages: Array<[string | null, string | null]> = [];
        homes.answer(serverId, root, { select: (_input, request) => {
            const params = new URL(request.url).searchParams;
            nativePages.push([params.get('projection'), params.get('findPreview')]);
            return params.has('cursor') ? { body: { ...base, items: [retainedPreview] } } : { body: { ...base,
                items: [], currentDeployments: [], runtimeTargetLinks: [], servingDeployments: [], liveAddressDomains: [],
                nativePreviews, nextCursor: 'second' } };
        } });
        const keyedCollection = createDeploymentReadControllerV1({ scope: lifetime.scope, transport });
        const keyed = keyedCollection.acquireCollection({ ...previewQuery, findPreview, allPages: true },
            { mounted: true, visible: true, focused: true });
        try {
            await keyed.refresh();
            expect(nativePages).toEqual([['findPreview', JSON.stringify(findPreview)], [null, null]]);
            expect(keyed.getSnapshot()).toMatchObject({ status: 'ready', value: {
                nativePreviews, items: [{ environment: { id: retainedPreview.id, purpose: 'preview', previewPullRequestId: '42' } }],
            } });
        } finally { keyed.release(); keyedCollection.retire(); }
        respond({ currentDeployments: [active.deployment] });
        const servingBody = JSON.stringify(active.content);
        const parse = vi.spyOn(JSON, 'parse');
        let bodyParses: number;
        try {
            expect(await readItem()).toMatchObject({ liveAddress: 'https://app.example.test/',
                currentDeployment: { id: active.deployment.id, commitSubject: 'Older serving commit', actor } });
            bodyParses = parse.mock.calls.filter(([value]) => value === servingBody).length;
        } finally { parse.mockRestore(); }
        expect(bodyParses).toBe(1);
        respond({ currentDeployments: [active.deployment],
            servingDeployments: [{ ...active.deployment, contentBodyVersion: 2 }] });
        const mismatchedVersion = await readItem();
        expect(mismatchedVersion.currentDeployment).toMatchObject({ commitSubject: 'Older serving commit' });
        expect(mismatchedVersion).not.toHaveProperty('liveAddress');
        respond();
        const controller = createDeploymentReadControllerV1({ scope: lifetime.scope, transport });
        const collection = controller.acquireCollection({}, { mounted: true, visible: true, focused: true });
        try {
            await collection.refresh();
            expect(collection.getSnapshot().value?.items[0]).toHaveProperty('liveAddress', 'https://app.example.test/');
            expect(collection.getSnapshot().value?.items[0]?.currentDeployment).toMatchObject({
                commitSubject: 'Repair worker startup', requestedByAccountId: 'latest-requester',
                source: { kind: 'repository', sha: 'b'.repeat(40), subject: 'Repair worker startup' },
            });
            respond({ liveAddressDomains: [] });
            controller.invalidate({ environmentId: detail.environment.id });
            await collection.refresh();
            expect(collection.getSnapshot().value?.items[0]).toHaveProperty('liveAddress', null);
        } finally { collection.release(); controller.retire(); }
        respond({ currentDeployments: [withoutSubject] });
        expect((await readItem()).currentDeployment).toMatchObject({ commitSubject: null,
            requestedByAccountId: 'latest-requester', source: { kind: 'repository', sha: 'b'.repeat(40) } });
        respond({ currentDeployments: [unreadable] });
        const unavailable = (await readItem()).currentDeployment;
        expect(unavailable).toMatchObject({ title: 'Readable receipt header', requestedByAccountId: 'latest-requester' });
        expect(unavailable).not.toHaveProperty('commitSubject');
        expect(unavailable).not.toHaveProperty('source');
        respond({ servingDeployments: [{ ...active.deployment, contentArtifactId: 'missing-serving-content' }] });
        expect(await readItem()).not.toHaveProperty('liveAddress');
        respond({ liveAddressDomains: [{ ...domain, contentArtifactId: 'missing-domain-content' }] });
        expect(await readItem()).not.toHaveProperty('liveAddress');
        respond({ coverage: 'partial' });
        expect(await readItem()).toHaveProperty('liveAddress', 'https://app.example.test/');
        respond({ coverage: 'partial', liveAddressDomains: [] });
        expect(await readItem()).not.toHaveProperty('liveAddress');
        respond({ servingDeployments: [platform.deployment], liveAddressDomains: [],
            runtimeTargetLinks: [{ ...runtime, activeDeploymentId: platform.deployment.id }], coverage: 'partial' });
        expect(await readItem()).toHaveProperty('liveAddress', 'https://platform.example.test/');
        respond({ servingDeployments: [{ ...platform.deployment, state: 'failed' }], liveAddressDomains: [],
            runtimeTargetLinks: [{ ...runtime, activeDeploymentId: platform.deployment.id }] });
        expect(await readItem()).toHaveProperty('liveAddress', null);
        // After a same-Machine Reinstall or Fleet resize, the successor runtime link inherits
        // activeDeploymentId while the retained serving receipt still names the predecessor link.
        respond({
            items: [{ ...detail.environment, runtimeTargetLinkId: 'successor-target' }],
            runtimeTargetLinks: [{ ...runtime, id: 'successor-target', predecessorTargetLinkId: runtime.id, activeDeploymentId: active.deployment.id }],
        });
        expect(await readItem()).toHaveProperty('liveAddress', 'https://app.example.test/');
        respond({
            items: [{ ...detail.environment, runtimeTargetLinkId: 'unrelated-target' }],
            runtimeTargetLinks: [{ ...runtime, id: 'unrelated-target', predecessorTargetLinkId: undefined, activeDeploymentId: active.deployment.id }],
        });
        expect(await transport.listEnvironments(lifetime.scope, { includeTotal: true }, options))
            .toMatchObject({ ok: false, failure: { code: 'invalid_response' } });
        homes.answer(serverId, root, { body: base });
        expect(await readItem()).not.toHaveProperty('liveAddress');
        const uncounted = await transport.listEnvironments(lifetime.scope, {}, options);
        expect(uncounted.ok).toBe(true);
        if (uncounted.ok) expect(uncounted.value).not.toHaveProperty('totalCount');
        respond();
        const beforeExact = homes.requests.length;
        const exact = await transport.listEnvironments(lifetime.scope, { environmentIds: [detail.environment.id] }, options);
        expect(exact.ok).toBe(true);
        expect(pageItems(exact)[0]).not.toHaveProperty('liveAddress');
        const exactReads = homes.requests.slice(beforeExact);
        expect(exactReads.filter(request => request.path === '/v1/artifacts/read')).toEqual([]);
        expect(exactReads.filter(request => request.path.startsWith(root)).map(request =>
            new URL(request.path, 'https://live-address.test').searchParams.get('includeArtifacts'))).toEqual(['true']);
    });

    it.each(['plain', 'e2ee'] as const)('opens %s Account Domain labels from the bundled page without detail fanout', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Domain labels', serverUrl: 'https://domain-labels.test',
            serverIdentityId: 'srv_domain_labels', accountId: 'account-owner', mode });
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId }) });
        const domain = { v: 1, id: 'domain-label', environmentId: detail.environment.id, targetLinkId: detail.targetLinks[0]!.targetLink.id,
            revision: 1, state: 'active', contentArtifactId: 'domain-label-artifact', contentHeaderVersion: 1, contentBodyVersion: 1,
            createdByAccountId: 'account-owner', createdAtMs: 1000, updatedAtMs: 1000 };
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            await account.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Private Environment title' }, body: JSON.stringify(detail.content) });
            await account.createArtifactDocument({ artifactId: domain.contentArtifactId,
                header: { kind: 'deployment-domain.v1', title: 'Application domain' }, body: JSON.stringify({ hostname: 'app.test',
                    target: { service: 'app', containerPort: 80 }, healthCheck: { path: '/', expectStatus: 200 } }) });
        } finally { account.dispose(); }
        const artifacts = [detail.environment.contentArtifactId, domain.contentArtifactId].map(id => {
            const stored = homes.artifacts(serverId).read(id);
            if (!stored) throw new Error('The Account writer did not create the page Artifact');
            return projectArtifactBoundaryReadRow(stored);
        });
        const response = DeploymentDomainPageSuccessV1Schema.parse({ ok: true, items: [{ domain, environment: detail.environment }],
            projectSources: [{ id: detail.environment.projectSourceId, name: 'Saved Project name' }], artifacts, nextCursor: null });
        homes.answer(serverId, '/v1/deployments/domains', { body: response });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' },
            isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const before = homes.requests.length;
        const page = await createDeploymentReadTransport(lifetime).listDomainPage!(lifetime.scope, {}, { signal: new AbortController().signal });
        expect(page).toMatchObject({ ok: true, value: { items: [{ title: 'Application domain', environmentTitle: 'Private Environment title',
            projectSourceName: 'Saved Project name', environment: detail.environment }], nextCursor: null } });
        const paths = homes.requests.slice(before).map(request => request.path.split('?')[0]);
        expect(paths.filter(path => path.startsWith('/v1/deployments/'))).toEqual(['/v1/deployments/domains']);
        expect(paths).not.toContain('/v1/artifacts/read');
    });

    it('reads admitted collector Domain bodies in one batch, without opening unrelated captures', async () => {
        const serverId = await homes.addHome({ name: 'Collector Domains', serverUrl: 'https://collector-domains.test',
            accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const app = { environmentId: 'environment', targetLinkId: 'link', deploymentId: 'collector-deployment',
            controller: { machineId: 'controller', installationId: 'installed' } };
        const machineId = 'collector-child';
        const makeDomain = (id: string, installationId: string) => {
            const content = { contentArtifactId: `private-${id}`, contentHeaderVersion: 1, contentBodyVersion: 1 };
            const placement = { serverId, accountId: 'account-owner', environmentId: app.environmentId,
                targetLinkId: app.targetLinkId, domainId: id, machineId: app.controller.machineId,
                installationId, actionOperationId: 'operation', requestId: 'request', nativeServer: 'private' };
            return DeploymentDomainHeaderV1Schema.parse({ v: 1, id, environmentId: app.environmentId,
                targetLinkId: app.targetLinkId, revision: 1, state: 'active', ...content, contentArtifactId: `summary-${id}`,
                createdByAccountId: 'account-owner', createdAtMs: 1, updatedAtMs: 1, placements: [
                    { placement, desired: true, listener: 'privateOrigin', content,
                        telemetryCollector: { machineId, deploymentId: app.deploymentId } },
                    { placement: { ...placement, nativeServer: 'https' }, desired: true, listener: 'public', content },
                ] });
        };
        const domains = [makeDomain('first', 'installed'), makeDomain('other', 'replaced'), makeDomain('second', 'installed')];
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try {
            for (const domain of domains) await writer.createArtifactDocument({ artifactId: `private-${domain.id}`,
                header: { kind: 'deployment-domain.v1', title: domain.id },
                body: JSON.stringify({ hostname: `${domain.id}.test`, target: { kind: 'telemetry' } }) });
        } finally { writer.dispose(); }
        homes.answer(serverId, `/v1/deployments/environments/${app.environmentId}/domains`, { body: {
            ok: true, environmentId: app.environmentId, revision: 1, domains, nextCursor: null,
        } });
        const scope = { serverId, accountId: 'account-owner' };
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const before = homes.requests.length;
        const result = await createDeploymentReadTransport(lifetime).listPublicCollectorDomains(scope,
            { serverId, machineId, app }, { signal: new AbortController().signal });
        expect(result).toMatchObject({ ok: true, value: { app, items: [
            { domainId: 'first', endpoint: 'https://first.test/' }, { domainId: 'second', endpoint: 'https://second.test/' },
        ], nextCursor: null } });
        const reads = homes.requests.slice(before).filter(request => request.path.startsWith('/v1/artifacts'));
        expect(reads.map(request => ({ path: request.path, input: request.input }))).toEqual([
            { path: '/v1/artifacts/read', input: { artifactIds: ['private-first', 'private-second'] } },
        ]);
    });

    it.each(['plain', 'e2ee'] as const)('reads %s Activity through the existing mode-aware receipt transport', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Activity', serverUrl: 'https://activity-deployments.test',
            serverIdentityId: 'srv_activity_deployments', accountId: 'account-owner', mode });
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId }) });
        const receipt = createDeploymentReceiptDetailV1();
        Object.assign(receipt.content, { actor: { actorKind: 'agent', sessionId: 'claude-session', onBehalfOf: { serverId: 'home', accountId: 'ana' } } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            await account.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: detail.content.name }, body: JSON.stringify(detail.content) });
            await account.createArtifactDocument({ artifactId: receipt.deployment.contentArtifactId,
                header: { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title: 'Deploy', steps: receipt.content.steps }, body: JSON.stringify(receipt.content) });
        } finally { account.dispose(); }
        const root = '/v1/deployments/environments';
        homes.answer(serverId, root, { body: { ok: true, items: [detail.environment], nextCursor: null } });
        homes.answer(serverId, `${root}/${detail.environment.id}`, { body: { ok: true, environment: detail.environment,
            targetLinks: detail.targetLinks.map(item => item.targetLink) } });
        homes.answer(serverId, `POST ${DEPLOYMENT_RECEIPTS_READ_BATCH_HTTP_PATH_V1}`, {
            select: input => {
                expect(input).toMatchObject({ environmentIds: [detail.environment.id], actorAccountId: 'account-owner',
                    requestedAtFromMs: 1000, requestedAtToMs: 2000 });
                return { body: { ok: true, results: [
                    { environmentId: detail.environment.id, items: [receipt.deployment], nextCursor: null },
                ] } };
            },
        });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' },
            isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const { readDeploymentActivityPage } = await import('./deploymentActivityRead');
        const page = await readDeploymentActivityPage(lifetime, { limit: 10, projectSourceId: detail.environment.projectSourceId,
            kind: 'receipt', actorAccountId: 'account-owner', requestedAtFromMs: 1000, requestedAtToMs: 2000 }, [],
            { signal: new AbortController().signal });
        expect(page.unavailableSources).toEqual([]);
        expect(page).toMatchObject({ coverage: 'complete', nextCursor: null,
            items: [{ kind: 'receipt', receipt: { id: receipt.deployment.id,
                actor: { actorKind: 'agent', sessionId: 'claude-session', onBehalfOf: { serverId: 'home', accountId: 'ana' } } } }] });
    });

    it.each(['plain', 'e2ee'] as const)('opens the exact %s protected pending request without blanking the Environment', async mode => {
        const homeId = 'srv_pending_deployments';
        const serverId = await addDeploymentArtifactHome({ name: 'Pending request', serverUrl: 'https://pending-deployments.test',
            serverIdentityId: homeId, accountId: 'account-owner', mode });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const { DeploymentPendingDeployIntentV1Schema } = await import('@happier-dev/protocol/deployments/storedAppInputV1');
        const { ArtifactEncryption } = await import('@/sync/encryption/artifactEncryption');
        const account = await captureLazyActionAccountContext(serverId);
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId: homeId }) });
        try {
            await account.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: detail.content.name }, body: JSON.stringify(detail.content) });
            const intent = DeploymentPendingDeployIntentV1Schema.parse({ sourceIntent: { kind: 'repository',
                projectSourceId: detail.environment.projectSourceId, sourceRevision: 1, sha: 'b'.repeat(40) },
                requestKey: 'latest-request', targetLinkId: detail.environment.runtimeTargetLinkId, actionOperationId: 'latest-operation' });
            const resource = await account.readArtifactPublicLinkResource(detail.environment.contentArtifactId);
            if (!resource) throw new Error('Missing fixture resource');
            const pendingDeploy = mode === 'plain' ? { t: 'plain', v: intent } : { t: 'encrypted',
                c: await new ArtifactEncryption(resource.dataKey!).encryptHeader(intent) };
            const pendingAdmission = { requesterAccountId: 'account-owner', serverId: homeId, requestKey: intent.requestKey,
                actionOperationId: intent.actionOperationId, controller: { machineId: 'machine-a', installationId: 'installation-a' }, environmentRevision: 1 };
            const secretScope = { status: 'ready', reason: 'secret_scope_current', requiredGrantCount: 2, missingGrantCount: 0 };
            const answer = (pending: unknown, admission: unknown = pendingAdmission) => homes.answer(serverId, `/v1/deployments/environments/${detail.environment.id}`,
                { body: { ok: true, environment: detail.environment, targetLinks: detail.targetLinks.map(row => row.targetLink), pendingDeploy: pending, pendingAdmission: admission ?? undefined, secretScope } });
            answer(pendingDeploy);
            const transport = createDeploymentReadTransport(account.accountLifetime);
            const controller = createDeploymentReadControllerV1({ scope: { ...account.accountLifetime.scope, serverId: homeId }, transport });
            const lease = controller.acquireEnvironment(detail.environment.id, { mounted: true, visible: true, focused: true });
            const before = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
            try {
                await lease.refresh();
                const snapshot = lease.getSnapshot();
                expect(snapshot.failure).toBeNull();
                expect(snapshot).toMatchObject({ status: 'ready', value: { content: detail.content, secretScope,
                    pendingDeployment: { status: 'ready', intent, admission: pendingAdmission } } });
                expect(homes.requests.filter(request => request.path === '/v1/artifacts/read').length - before).toBe(1);
                answer(mode === 'plain' ? { t: 'encrypted', c: 'wrong-mode' } : { t: 'plain', v: intent });
                await lease.refresh();
                expect(lease.getSnapshot()).toMatchObject({ status: 'ready', value: { content: detail.content,
                    pendingDeployment: { status: 'unavailable', reason: 'deployment_content_unavailable' } } });
                answer(pendingDeploy, { ...pendingAdmission, actionOperationId: 'other-operation' });
                await lease.refresh();
                expect(lease.getSnapshot()).toMatchObject({ status: 'ready', value: { content: detail.content,
                    pendingDeployment: { status: 'unavailable', reason: 'deployment_conflict' } } });
                answer(pendingDeploy, null);
                await lease.refresh();
                expect(lease.getSnapshot()).toMatchObject({ status: 'ready', value: { content: detail.content,
                    pendingDeployment: { status: 'unavailable', reason: 'operation_unavailable' } } });
                answer(undefined);
                await lease.refresh();
                expect(lease.getSnapshot().value).not.toHaveProperty('pendingDeployment');
            } finally { lease.release(); controller.retire(); }
        } finally { account.dispose(); }
    });

    it('opens only requested data-link choices through one Artifact batch and retains their saved titles', async () => {
        const serverId = await homes.addHome({ name: 'Data choices', serverUrl: 'https://data-choices.test', accountId: 'alice' });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        const targetLink = createDeploymentTargetLinkHeaderV1({ role: 'data', targetKind: 'database', machines: [], members: [],
            source: { kind: 'plugin', contribution: { pluginId: 'com.example.database', localId: 'database' } } });
        const content = { providerIdentity: { providerAccountId: 'team', providerResourceId: 'internal-project-id', providerEnvironment: 'main' },
            providerEnvironment: { kind: 'native' as const, selection: { branchId: 'main' } },
            credentialPrincipal: { kind: 'account' as const, accountId: 'alice',
                purpose: { consumer: { pluginId: 'com.example.database', localId: 'projects-link' }, purpose: 'database' },
                target: { kind: 'account' as const, account: { service: { pluginId: 'com.example.database', localId: 'database' },
                    accountId: 'database-token' } } } };
        try {
            await account.createArtifactDocument({ artifactId: targetLink.contentArtifactId,
                header: { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: 'Customer database' }, body: JSON.stringify(content) });
            const before = homes.requests.length;
            const transport = createDeploymentReadTransport(account.accountLifetime);
            expect(await transport.readTargetLinks(account.accountLifetime.scope, [targetLink],
                { signal: new AbortController().signal })).toEqual({ ok: true,
                value: [{ targetLink, title: 'Customer database', content }] });
            expect(homes.requests.slice(before).filter(request => request.path === '/v1/artifacts/read').map(request => request.input))
                .toEqual([{ artifactIds: [targetLink.contentArtifactId] }]);
            expect(homes.requests.slice(before).filter(request => request.path.startsWith('/v1/deployments'))).toEqual([]);
        } finally { account.dispose(); }
    });

    it('opens the exact tombstoned detached database for cleanup and excludes a removed neighbor', async () => {
        const serverId = await homes.addHome({ name: 'Detached database', serverUrl: 'https://detached-database.test',
            accountId: 'alice', accountEncryptionMode: 'plain' });
        const base = createDeploymentEnvironmentHeaderV1({ serverId, owner: { kind: 'account', accountId: 'alice' } });
        const { runtimeTargetLinkId: _runtime, ...environment } = base;
        const detail = createDeploymentEnvironmentDetailV1({ environment, targetLinks: [] });
        const service = { pluginId: 'com.example.database', localId: 'database' };
        const detached = createDeploymentTargetLinkHeaderV1({
            id: 'detached-data', environmentId: environment.id, role: 'data', targetKind: 'database',
            source: { kind: 'plugin', contribution: service }, machines: [], members: [],
            state: 'detached', deletedAtMs: 2000, detachedAtMs: 2000, updatedAtMs: 2000,
        });
        const removed = createDeploymentTargetLinkHeaderV1({
            ...detached, id: 'removed-data', contentArtifactId: 'removed-data-artifact',
            state: 'configured', detachedAtMs: undefined,
        });
        const content = {
            providerIdentity: { providerAccountId: 'team', providerResourceId: 'project', providerEnvironment: 'main' },
            providerEnvironment: { kind: 'native', selection: { branchId: 'main' } },
            credentialPrincipal: { kind: 'account', accountId: 'alice',
                purpose: { consumer: { ...service, localId: 'projects-link' }, purpose: 'database' },
                target: { kind: 'account', account: { service, accountId: 'database-token' } } },
        };
        const path = `/v1/deployments/environments/${environment.id}`;
        homes.answer(serverId, path, { body: { ok: true, environment, targetLinks: [removed, detached] } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            await account.createArtifactDocument({ artifactId: environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Detached database' },
                body: JSON.stringify(detail.content) });
            await account.createArtifactDocument({ artifactId: detached.contentArtifactId,
                header: { kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, title: 'Detached link' },
                body: JSON.stringify(content) });
            const transport = createDeploymentReadTransport(account.accountLifetime);
            const options = { signal: new AbortController().signal };
            const start = homes.requests.length;
            if (!transport.listDataServicePage) throw new Error('Data Service page transport unavailable');
            const opened = await transport.listDataServicePage(account.accountLifetime.scope,
                { environmentId: environment.id, database: detached.id }, options);
            expect(opened).toMatchObject({ ok: true, value: { items: [{ selected: {
                address: { kind: 'detached', link: { targetLink: detached, content } },
            } }] } });
            const requests = homes.requests.slice(start);
            expect(requests.filter(request => request.path.split('?')[0] === path)).toHaveLength(1);
            expect(requests.filter(request => request.path === '/v1/artifacts/read').map(request => request.input))
                .toEqual([{ artifactIds: [environment.contentArtifactId, detached.contentArtifactId] }]);
            expect(requests.some(request => /\/v1\/actions\/(action.invoke|deployments.data.size)/.test(request.path))).toBe(false);

            const missing = await transport.listDataServicePage(account.accountLifetime.scope,
                { environmentId: environment.id, database: removed.id }, options);
            expect(missing).toMatchObject({ ok: true, value: { items: [{ selected: { address: null } }] } });
        } finally { account.dispose(); }
    });

    it('skips local checkout for a controllerless repository environment even when upload was requested', async () => {
        const { prepareDeploymentSourceCheckout } = await import('./prepareDeploymentSourceCheckout');
        const serverId = await homes.addHome({ name: 'Hosted deployment', serverUrl: 'https://hosted-deployment.test', accountId: 'alice' });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            await expect(prepareDeploymentSourceCheckout(account.accountLifetime, {
                content: { definition: { kind: 'repository', ref: 'main' } },
                environment: { controllerMachineId: null, runtimeTargetLinkId: 'hosted-target' },
                targetLinks: [{ targetLink: { id: 'hosted-target', source: { kind: 'plugin' } } }],
            }, async () => { throw new Error('Hosted deploy must not acquire a local checkout source'); }, 'upload')).resolves.toBeUndefined();
        } finally { account.dispose(); }
    });

    it('keeps a later preview page in an all-pages receipt observation and does no hidden or unrelated receipt reads', async () => {
        const serverId = await homes.addHome({ name: 'Preview pages', serverUrl: 'https://preview-pages.test', accountId: 'alice', active: false });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        const controllerMachine = createMachineFixture({ id: 'preview-controller', active: true, presenceProtocolVersion: 1 });
        const secondController = createMachineFixture({ id: 'preview-second-controller', active: true, presenceProtocolVersion: 1 });
        const machineScope = { sourceServerId: serverId, sourceAccountId: 'alice' };
        const foreignScope = { sourceServerId: 'preview-foreign-home', sourceAccountId: 'other' };
        getStorage().getState().applyMachines([controllerMachine, secondController], true, machineScope);
        getStorage().getState().markMachineListSettled(serverId);
        getStorage().getState().applyMachines([controllerMachine], true, foreignScope);
        getStorage().getState().markMachineListSettled(foreignScope.sourceServerId);
        const rows = ['first', 'later', 'hosted'].map(id => {
            const environment = createDeploymentEnvironmentHeaderV1({ id, serverId, contentArtifactId: `${id}-content`,
                controllerMachineId: id === 'hosted' ? null : id === 'first' ? controllerMachine.id : secondController.id,
                ...(id === 'hosted' ? { buildMachineId: undefined } : {}),
                owner: { kind: 'account', accountId: 'alice' } });
            const deployment = createOpenedReceiptHeaderV1({ id: `${id}-receipt`, environmentId: id,
                contentArtifactId: `${id}-receipt-content`, state: 'running' });
            return { environment, deployment };
        });
        for (const { environment, deployment } of rows) {
            await account.createArtifactDocument({ artifactId: environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: environment.id }, body: JSON.stringify(createDeploymentEnvironmentDetailV1({ environment }).content) });
            await account.createArtifactDocument({ artifactId: deployment.contentArtifactId,
                header: { kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title: deployment.id }, body: JSON.stringify(createDeploymentReceiptDetailV1({ deployment }).content) });
        }
        homes.answer(serverId, '/v1/deployments/environments', { select: (_body, request) => {
            const later = new URL(request.url).searchParams.has('cursor');
            const page = later ? rows.slice(1) : rows.slice(0, 1);
            return { body: { ok: true, items: page.map(row => row.environment), currentDeployments: page.map(row => row.deployment),
                coverage: 'complete', nextCursor: later ? null : 'later' } };
        } });
        const store = createPluginDeploymentCollectionHostReadStore({ lifetime: account.accountLifetime });
        const entry = store.getEntry({ hostRead: 'deployments.environments.list', input: { serverId } });
        let release = entry.subscribe(() => {}, true);
        const value = () => JSON.parse(new TextDecoder().decode(entry.getSnapshot().value?.bytes)) as {
            items: { environment: { id: string }; currentDeployment: { state: string } | null }[];
            controllerAvailability: { machineId: string; state: string }[];
            coverage?: 'complete' | 'partial';
            hasNextPage: boolean;
        };
        const push = (environmentId: string, deploymentId: string) => publishHomeAccountChange(serverId,
            [buildDeploymentAccountChangeV1({ environmentId, deploymentId, revision: 2 }).entityId], { changeKinds: ['account'] });
        const reads = () => homes.requests.filter(request => request.path.split('?')[0] === '/v1/deployments/environments').length;
        try {
            await entry.refresh();
            expect(value()).toMatchObject({ coverage: 'complete', hasNextPage: false });
            expect(value().items.map(row => row.environment.id)).toEqual(['first', 'later', 'hosted']);
            const presence = vi.spyOn(await import('@/sync/domains/machines/reachability/machinePresence'), 'resolveMachinePresence');
            const rename = (scope: typeof machineScope, displayName: string) => {
                const row = getStorage().getState().machineRecordsByServerId[scope.sourceServerId]![controllerMachine.id]!;
                getStorage().getState().applyMachines([{ ...row, metadataVersion: row.metadataVersion + 1,
                    metadata: { ...row.metadata!, displayName } }], false, scope);
            };
            try {
                rename(machineScope, 'Renamed controller');
                const local = presence.mock.calls.length;
                presence.mockClear();
                rename(foreignScope, 'Foreign controller');
                expect({ local, foreign: presence.mock.calls.length }).toEqual({ local: 1, foreign: 0 });
            } finally { presence.mockRestore(); }
            const before = reads();
            push('unrelated', 'unrelated-receipt');
            expect(reads()).toBe(before);
            rows[1]!.deployment = { ...rows[1]!.deployment, state: 'succeeded', revision: 2 };
            push('later', 'later-receipt');
            await vi.waitFor(() => expect(value().items[1]?.currentDeployment?.state).toBe('succeeded'));
            expect(reads()).toBe(before + 2);
            const onlineDigest = entry.getSnapshot().value?.digest;
            expect(value().controllerAvailability).toEqual([{ machineId: controllerMachine.id, state: 'available' },
                { machineId: secondController.id, state: 'available' }]);
            getStorage().getState().applyMachineActivityUpdates([{ id: controllerMachine.id, active: false, activeAt: 2 }], machineScope);
            await vi.waitFor(() => expect(entry.getSnapshot().value?.digest).not.toBe(onlineDigest));
            const pausedDigest = entry.getSnapshot().value?.digest;
            expect(value().controllerAvailability).toEqual([{ machineId: controllerMachine.id, state: 'paused' },
                { machineId: secondController.id, state: 'available' }]);
            expect(reads()).toBe(before + 2);
            getStorage().getState().applyMachineActivityUpdates([{ id: controllerMachine.id, active: true, activeAt: 3 }], machineScope);
            await vi.waitFor(() => expect(entry.getSnapshot().value?.digest).toBe(onlineDigest));
            getStorage().getState().applyMachineActivityUpdates([{ id: controllerMachine.id, active: true, activeAt: 4 }], machineScope);
            expect(entry.getSnapshot().value?.digest).toBe(onlineDigest);
            release();
            release = () => {};
            const hiddenReads = reads();
            getStorage().getState().applyMachineActivityUpdates([{ id: controllerMachine.id, active: false, activeAt: 5 }], machineScope);
            expect(entry.getSnapshot().value?.digest).not.toBe(pausedDigest);
            push('later', 'later-receipt');
            expect(reads()).toBe(hiddenReads);
        } finally { release(); store.dispose(); account.dispose(); }
    });

    it.each(['live', 'finite after watch refusal', 'denied after watch refusal'] as const)(
        'consumes the selected native Service Resource for Checks (%s)', async observation => {
        const serverIdentityId = 'srv_environment_health';
        const serverId = await homes.addHome({ name: 'Environment health', serverUrl: 'https://environment-health.test',
            serverIdentityId, accountId: 'account', currentAccount: true, active: false });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account' }, isCurrent: () => true,
            onRetire: () => ({ dispose() {} }) };
        const base = createDeploymentEnvironmentDetailV1();
        const targetLink = createDeploymentTargetLinkHeaderV1({ environmentId: base.environment.id,
            machines: ['machine'],
            members: [{ machineId: 'machine', installationId: 'installation', state: 'active' }] });
        const detail = { ...base, environment: { ...base.environment, serverId, runtimeTargetLinkId: targetLink.id },
            targetLinks: [{ targetLink }], runtimeTargetLink: targetLink, memberVersions: {}, secretRevisions: [] };
        let state: 'down' | 'up' = 'down';
        let installationId = 'installation';
        let denied = observation === 'denied after watch refusal';
        const value = () => ({ kind: 'snapshot', services: [{ serviceId: 'app/web', name: 'Web', authority: 'project',
            lifecyclePurpose: 'deployment', generation: 'generation', state: state === 'up' ? 'healthy' : 'unhealthy',
            environmentId: detail.environment.id, capabilities: { start: true, stop: true, restart: true, logs: true, accounting: false },
            health: { status: state, freshness: 'current', observedAtMs: state === 'up' ? 200 : 100,
                ...(state === 'down' ? { reason: 'not_ready' } : {}) },
            deployment: { deploymentId: 'current', installationId, service: { kind: 'deployment',
                machineId: 'machine', environmentId: detail.environment.id, environmentInstanceId: 'app', composeService: 'web', serviceId: 'app/web' } },
        }] });
        const content = () => { const bytes = Buffer.from(JSON.stringify(value())); return { bytesBase64: bytes.toString('base64'),
            digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` }; };
        const machine = { ...createPlainMachineRowFixture({ id: 'machine', accountId: 'account' }), installationId: 'installation' };
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async input => ({ body:
            await createMachineReadBatchResponseFixture(input, () => machine).json() }) });
        const actionId = 'machines.services.list';
        const actionPath = `/v1/actions/${actionId}`;
        homes.answer(serverId, `${actionPath}/execution-authorization`, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            return { body: { v: 1, token: 'home-health-proof', binding: { serverIdentityId, accountId: 'account',
                authentication: { kind: 'account', tokenEpoch: 0 }, actionId, requestId: envelope.requestId,
                target: { kind: 'machine', machineId: 'machine' }, machineId: 'machine', installationId: 'installation',
                custodianAccountId: 'account', accountEncryptionMode: 'plain',
                requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
        } });
        const methods: string[] = [];
        homes.answer(serverId, actionPath, { select: body => {
            const envelope = ExternalActionRequestEnvelopeV1Schema.parse((body as { envelope: unknown }).envelope);
            const continuation = envelope.resourceContinuation;
            if (continuation?.method !== RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) {
                throw new Error('Expected the existing Services Resource read');
            }
            expect(envelope.input).toMatchObject({ environmentId: detail.environment.id });
            methods.push(continuation.method);
            const result = denied
                ? { ok: false, code: 'deployment_access_denied', reason: 'unavailable' }
                : { ok: true, resource: continuation.params.resource, contentType: 'application/json', ...content() };
            return { body: { v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result } } };
        } });
        let invalidate: ((digest: string) => void) | undefined;
        const disconnect = vi.fn();
        const socket = installHostResourceWatchSocket({
            actionId, digest: () => content().digest,
            ...(observation !== 'live' ? { openFailure: 'admission_unavailable' } : {}),
            onOpen: watch => { invalidate = watch.invalidate; },
            onDisconnect: disconnect,
        });
        const transport = createDeploymentReadTransport(lifetime);
        homes.answer(serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: {
            ok: true, environment: detail.environment, targetLinks: [targetLink],
        } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        await writer.createArtifactDocument({ artifactId: detail.environment.contentArtifactId,
            header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Health' }, body: JSON.stringify(detail.content) });
        writer.dispose();
        const controller = createDeploymentReadControllerV1({ scope: lifetime.scope, transport });
        const hook = await renderHook(() => useDeploymentEnvironmentChecks(controller, detail.environment.id,
            { mounted: true, visible: true, focused: true }));
        const feed = () => hook.getCurrent().feed;
        try {
            if (observation === 'denied after watch refusal') {
                await vi.waitFor(() => expect(hook.getCurrent().result).toEqual({
                    status: 'denied', reason: 'deployment_access_denied', items: [],
                }));
                expect(methods).toEqual([RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ]);
                return;
            }
            await vi.waitFor(() => expect(feed()).toMatchObject({ status: 'ready', environmentId: detail.environment.id,
                members: [{ machineId: 'machine', services: [{ serviceId: 'app/web', composeService: 'web',
                    state: 'down', observedAt: 100, reason: 'not_ready', cause: {
                        kind: 'service', state: 'unhealthy', machineId: 'machine', serviceId: 'app/web', name: 'Web',
                    } }] }] }));
            await vi.waitFor(() => expect(hook.getCurrent().result).toMatchObject({ status: 'ready', items: [{
                machineId: 'machine', services: [{ serviceId: 'app/web', state: 'down' }],
            }] }));
            if (observation === 'finite after watch refusal') {
                expect(methods).toEqual([RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ]);
                expect(socket).toHaveBeenCalledTimes(1);
                return;
            }
            const reads = homes.requests.length;
            await act(async () => controller.invalidate(Array.from({ length: 100 }, (_, i) => ({ environmentId: `peer-${i}`, deploymentId: `receipt-${i}` }))));
            expect(homes.requests).toHaveLength(reads);
            expect(methods.filter(method => method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ)).toHaveLength(1);
            await vi.waitFor(() => expect(invalidate).toBeTypeOf('function'));
            state = 'up';
            invalidate?.(content().digest);
            await vi.waitFor(() => expect(feed()?.members[0]?.services[0]).toMatchObject({ state: 'up', observedAt: 200, reason: null }));
            expect(feed()?.members[0]?.services[0]?.cause).toBeUndefined();
            await vi.waitFor(() => expect(hook.getCurrent().result).toMatchObject({ status: 'ready', items: [{ services: [{ state: 'up', observedAt: 200 }] }] }));
            expect(methods.filter(method => method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ)).toHaveLength(2);
            installationId = 'replacement-installation';
            invalidate?.(content().digest);
            await vi.waitFor(() => expect(feed()).toMatchObject({ status: 'unavailable', members: [{
                machineId: 'machine', installationId: 'installation', status: 'unavailable', services: [],
                failure: { code: 'target_mismatch' },
            }] }));
            await vi.waitFor(() => expect(hook.getCurrent().result).toMatchObject({ status: 'unavailable', reason: 'target_mismatch' }));
            expect(methods.filter(method => method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ)).toHaveLength(3);
            installationId = 'installation';
            invalidate?.(content().digest);
            await vi.waitFor(() => expect(hook.getCurrent().result).toMatchObject({
                status: 'ready', items: [{ services: [{ serviceId: 'app/web', state: 'up' }] }],
            }));
            denied = true;
            state = 'down';
            invalidate?.(content().digest);
            await vi.waitFor(() => expect(feed()).toMatchObject({ status: 'unavailable', members: [{
                failure: { code: 'deployment_access_denied' },
                services: [],
            }] }));
            await vi.waitFor(() => expect(hook.getCurrent().result).toEqual({ status: 'denied', reason: 'deployment_access_denied', items: [] }));
            expect(methods.filter(method => method === RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ)).toHaveLength(5);
            expect(socket).toHaveBeenCalledTimes(1);
        } finally {
            await hook.unmount();
            controller.retire();
            await flushHookEffects();
            socket.mockRestore();
        }
        expect(disconnect).toHaveBeenCalledTimes(1);
        expect(homes.requests.some(request => request.path.includes('deployments.health'))).toBe(false);
    });

    it('rejects a supplied empty exact-ID Action vector before deployment networking; internal empty demand makes no HTTP request', async () => {
        const serverId = await homes.addHome({ name: 'Exact empty query', serverUrl: 'https://empty-deployments.test', accountId: 'alice' });
        const execute = createFrontDoorUiActionExecutor(undefined, { serverId, expectedAccountId: 'alice' });
        const before = homes.requests.length;
        await expect(execute('deployments.environments.list', { serverId, environmentIds: [] }))
            .rejects.toMatchObject({ code: 'invalid_parameters' });
        expect(homes.requests.slice(before).filter(request => request.path.startsWith('/v1/deployments')
            || request.path.startsWith('/v1/artifacts'))).toEqual([]);
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            const transport = createDeploymentReadTransport(account.accountLifetime);
            const beforeInternalEmpty = homes.requests.length;
            expect(await transport.listEnvironments(account.accountLifetime.scope, { environmentIds: [] },
                { signal: new AbortController().signal })).toEqual({ ok: true, value: { items: [], nextCursor: null } });
            expect(homes.requests.slice(beforeInternalEmpty)).toEqual([]);
        } finally { account.dispose(); }
    });

    it.each(['plain', 'e2ee'] as const)('projects %s Environment headers and batches visible history facts', async mode => {
        const serverId = await addDeploymentArtifactHome({ name: 'Deployments', serverUrl: 'https://deployments-ui.test',
            serverIdentityId: 'srv_deployments_ui', accountId: 'account-owner', mode });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'account-owner' }, isCurrent: () => true,
            onRetire: () => ({ dispose() {} }) };
        const detail = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({ serverId }) });
        detail.content.backup = { configRevision: 1, destinationRef: { pluginId: 'example.storage', localId: 'open' },
            occurrenceId: 'destination', config: { bucket: 'recovery' }, credentialBindings: [],
            sources: [{ kind: 'dump', sourceId: 'database', service: 'db', consistency: 'logical' }],
            ownership: { environmentId: detail.environment.id, prefix: 'backups' }, retention: { kind: 'keepEverything' } };
        // An App installed from a catalog keeps its private template provenance; the collection carries only the
        // listing pointer, so Installed draws the App's own mark (J50, QA-SHELL-1114).
        const templateDefinition = detail.content.definition.kind === 'folder'
            ? { kind: 'repository' as const, ref: 'main' }
            : detail.content.definition;
        detail.content.template = { templateRef: { sourceId: 'apps', itemId: 'postgres', version: '1',
            ref: { kind: 'content', digest: `sha256:${'a'.repeat(64)}` } }, definition: templateDefinition, services: ['web'] };
        const receiptDetail = createDeploymentReceiptDetailV1();
        receiptDetail.deployment.state = 'running';
        receiptDetail.content.steps = [{ id: 'source', label: 'Source', state: 'succeeded' }];
        receiptDetail.content.machineResults = [{ machineId: receiptDetail.content.machines[0]!, installationId: 'installation',
            steps: [], activation: 'pending', health: 'unknown', incumbentStopped: true }];
        const environmentHeader = detail.environment;
        const intendedPlatform = { pluginId: 'happier.deploy.railway', localId: 'railway' };
        const unlinked = createDeploymentEnvironmentHeaderV1({ ...environmentHeader, id: 'unlinked',
            contentArtifactId: 'unlinked-artifact', runtimeTargetLinkId: undefined });
        const targetHeader = detail.targetLinks[0]!.targetLink;
        // Retained custody has no body consumer on the selected Environment page.
        // Leave those Artifacts absent so an accidental body read also fails closed.
        const retainedLinks = Array.from({ length: 100 }, (_, index) => createDeploymentTargetLinkHeaderV1({
            id: `retained-${index}`, contentArtifactId: `retained-artifact-${index}`,
        }));
        const targetLinks = [...retainedLinks, targetHeader];
        const receiptHeader = receiptDetail.deployment;
        const otherReceipt = createDeploymentReceiptHeaderV1({ id: 'deployment-b', contentArtifactId: 'artifact-deployment-b' });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await captureLazyActionAccountContext(serverId);
        try {
            for (const [artifactId, kind, title, content] of [[environmentHeader.contentArtifactId, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, detail.content.name, detail.content],
                [unlinked.contentArtifactId, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, detail.content.name,
                    { ...detail.content, intendedPlatform, definition: { kind: 'repository', ref: 'main', railpack: {} } }],
                [targetHeader.contentArtifactId, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, '', detail.targetLinks[0]!.content],
                [receiptHeader.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Exact revision A', receiptDetail.content],
                [otherReceipt.contentArtifactId, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, 'Exact revision B', receiptDetail.content]] as const) {
                await writer.createArtifactDocument({ artifactId: artifactId ?? undefined, header: { kind, title,
                    ...(artifactId === receiptHeader.contentArtifactId ? { steps: receiptDetail.content.steps } : {}) }, body: JSON.stringify(content) });
            }
        } finally { writer.dispose(); }
        const artifactRequests = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
        const root = '/v1/deployments/environments';
        const projectSources = [{ id: environmentHeader.projectSourceId, name: 'Saved Project, not a checkout folder' }];
        const runtimeTargetLink = { ...targetHeader, activeDeploymentId: receiptHeader.id };
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader], currentDeployments: [receiptHeader],
            projectSources, runtimeTargetLinks: [runtimeTargetLink], nextCursor: null } });
        const controllerAvailability = { machineId: environmentHeader.controllerMachineId, state: 'paused' };
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true, environment: environmentHeader,
            targetLinks, controller: controllerAvailability } });
        homes.answer(serverId, `${root}/${environmentHeader.id}/deployments`, { body: { ok: true, items: [receiptHeader, otherReceipt], nextCursor: null } });
        homes.answer(serverId, `/v1/deployments/receipts/${receiptHeader.id}`, { body: { ok: true, deployment: receiptHeader, cancellable: false } });
        const transport = createDeploymentReadTransport(lifetime);
        const scope = { ...lifetime.scope, projectSourceId: environmentHeader.projectSourceId };
        const options = { signal: new AbortController().signal };
        expect(await transport.listEnvironments(scope, {}, options)).toMatchObject({ ok: true,
            value: { items: [{ environment: environmentHeader, title: detail.content.name,
                backupConfigured: true, catalogTemplate: detail.content.template.templateRef,
                projectSourceName: projectSources[0]!.name, liveVersionTitle: 'Exact revision A',
                currentDeployment: { ...receiptHeader, title: 'Exact revision A', steps: receiptDetail.content.steps } }] } });
        const exactHeaderQuery = { environmentIds: [environmentHeader.id], machineId: undefined };
        const beforeExactHeaders = homes.requests.length;
        expect(await transport.listEnvironments(scope, exactHeaderQuery, options)).toMatchObject({ ok: true,
            value: { items: [{ environment: environmentHeader, title: detail.content.name,
                catalogTemplate: detail.content.template.templateRef }] } });
        const exactHeaderRequests = homes.requests.slice(beforeExactHeaders);
        const exactList = exactHeaderRequests.find(request => request.path.split('?')[0] === root);
        expect(new URLSearchParams(exactList?.path.split('?')[1]).getAll('environmentIds')).toEqual([environmentHeader.id]);
        expect(new URLSearchParams(exactList?.path.split('?')[1]).get('includeArtifacts')).toBe('true');
        expect(exactHeaderRequests.filter(request => request.path === '/v1/artifacts/read')).toEqual([]);
        expect(exactHeaderRequests.filter(request => request.path.includes('/deployments/receipts/')
            || request.path === `${root}/${environmentHeader.id}/deployments`)).toEqual([]);
        const unexpectedEnvironment = createDeploymentEnvironmentHeaderV1({ ...environmentHeader,
            id: 'not-a-requested-owner', contentArtifactId: 'unrequested-owner-content' });
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader, unexpectedEnvironment], nextCursor: null } });
        const beforeWrongPage = homes.requests.length;
        expect(await transport.listEnvironments(scope, exactHeaderQuery, options)).toMatchObject({ ok: false,
            failure: { code: 'invalid_response', retryable: false } });
        expect(homes.requests.slice(beforeWrongPage).filter(request => request.path === '/v1/artifacts/read')).toEqual([]);
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader], currentDeployments: [receiptHeader], nextCursor: null } });
        expect(await transport.listHistory(scope, environmentHeader.id, {}, options)).toMatchObject({ ok: true,
            value: { items: [{ ...receiptHeader, title: 'aaaaaaa', steps: receiptDetail.content.steps },
                { ...otherReceipt, title: 'aaaaaaa', steps: receiptDetail.content.steps }] } });
        const collectionReads = homes.requests.filter(request => request.path === '/v1/artifacts/read').slice(artifactRequests);
        expect(collectionReads.map(request => request.input))
            .toEqual([{ artifactIds: [receiptHeader.contentArtifactId, otherReceipt.contentArtifactId] }]);
        const controller = createDeploymentReadControllerV1({ scope, transport });
        const demand = { mounted: true, visible: true, focused: true };
        const collection = controller.acquireCollection({}, demand);
        const history = controller.acquireHistory(environmentHeader.id, {}, demand);
        try {
            await Promise.all([collection.refresh(), history.refresh()]);
            expect(collection.getSnapshot().value?.items[0]?.currentDeployment).toEqual({ ...receiptHeader,
                title: 'Exact revision A', steps: receiptDetail.content.steps,
                source: { kind: 'repository', sha: 'a'.repeat(40) }, commitSubject: null });
            expect(collection.getSnapshot().value?.items[0]).toHaveProperty('backupConfigured', true);
            expect(history.getSnapshot().value?.items[0]?.title).toBe('aaaaaaa');
        } finally { collection.release(); history.release(); controller.retire(); }
        homes.answer(serverId, root, { body: { ok: true, items: [unlinked], runtimeTargetLinks: [], nextCursor: null } });
        const beforeUnlinked = homes.requests.length;
        expect(await transport.listEnvironments(scope, {}, options)).toMatchObject({ ok: true,
            value: { items: [{ environment: unlinked, intendedPlatform, runtimeTargetLink: null, railpack: true }] } });
        expect(homes.requests.slice(beforeUnlinked).filter(request => request.path === '/v1/artifacts/read')).toEqual([]);
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader], currentDeployments: [receiptHeader], nextCursor: null } });
        // A saved trigger's Environment is named from the list the person can read, even when its detail is refused
        // to them (a view-only Team member; DESIGN-ACCEPT-7 reach note).
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: false, error: 'deployment_content_unavailable' } });
        expect(await transport.readEnvironmentNames(scope, { environmentId: environmentHeader.id }, options)).toMatchObject({
            ok: true, value: { items: [{ id: environmentHeader.id, name: detail.content.name }] } });
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true, environment: environmentHeader,
            targetLinks, controller: controllerAvailability } });
        const beforeDetail = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
        expect(await transport.readEnvironment(scope, environmentHeader.id, options)).toEqual({ ok: true, value: {
            environment: environmentHeader, content: detail.content, targetLinks: targetLinks.map(targetLink => ({ targetLink })),
            controller: controllerAvailability,
        } });
        expect(homes.requests.filter(request => request.path === '/v1/artifacts/read').slice(beforeDetail).map(request => request.input))
            .toEqual([{ artifactIds: [environmentHeader.contentArtifactId] }]);
        const retired = createDeploymentTargetLinkHeaderV1({
            id: 'erased-target-content', environmentId: environmentHeader.id, contentArtifactId: null, deletedAtMs: 2000,
        });
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true, environment: environmentHeader,
            targetLinks: [targetHeader, retired], controller: controllerAvailability } });
        expect(await transport.readEnvironment(scope, environmentHeader.id, options)).toMatchObject({
            ok: true, value: { content: detail.content, targetLinks: [{ targetLink: targetHeader }, { targetLink: retired }] },
        });
        const retiredEnvironment = { ...environmentHeader, contentArtifactId: null, deletedAtMs: 2000 };
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true, environment: retiredEnvironment,
            targetLinks: [retired] } });
        expect(await transport.readEnvironment(scope, environmentHeader.id, options)).toEqual({
            ok: true, value: { environment: retiredEnvironment, content: null, targetLinks: [{ targetLink: retired }] },
        });
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true, environment: environmentHeader,
            targetLinks, controller: controllerAvailability } });
        // The account-erasure refusal names where a blocking Environment runs: a host target has no platform name, and its
        // raw kind ("ownServer") is never offered as one.
        expect(targetHeader.targetKind).toBe('ownServer');
        const identity = await transport.readEnvironmentTargetIdentity(scope, environmentHeader.id, targetHeader.id, options);
        expect(identity).toMatchObject({ ok: true, value: { name: detail.content.name } });
        expect(identity.ok && identity.value).not.toHaveProperty('platform');
        const exactArtifactPath = `/v1/artifacts/${receiptHeader.contentArtifactId}`;
        const exactArtifactReads = (after: number) => homes.requests.slice(after).filter(request =>
            request.path === exactArtifactPath || (request.path === '/v1/artifacts/read'
                && JSON.stringify(request.input) === JSON.stringify({ artifactIds: [receiptHeader.contentArtifactId] })));
        const beforeExactReceipt = homes.requests.length;
        expect(await transport.readReceipt(scope, environmentHeader.id, receiptHeader.id, options))
            .toEqual({ ok: true, value: { ...receiptDetail, cancellable: false,
                collectionReceipt: { ...receiptHeader, title: 'Exact revision A', steps: receiptDetail.content.steps,
                    source: { kind: 'repository', sha: 'a'.repeat(40) }, commitSubject: null },
                cancellationConsequence: { kind: 'service-down-until-rollback' } } });
        expect(exactArtifactReads(beforeExactReceipt)).toHaveLength(0);
        homes.answer(serverId, `/v1/deployments/receipts/${receiptHeader.id}`,
            { body: { ok: false, error: 'deployment_content_unavailable' } });
        const beforeRefusal = homes.requests.length;
        expect(await transport.readReceipt(scope, environmentHeader.id, receiptHeader.id, options))
            .toMatchObject({ ok: false, failure: { code: 'deployment_content_unavailable' } });
        expect(exactArtifactReads(beforeRefusal)).toHaveLength(0);
        homes.answer(serverId, `/v1/deployments/receipts/${receiptHeader.id}`, { body: { ok: true,
            deployment: { ...receiptHeader, contentBodyVersion: 2 }, cancellable: false } });
        const beforeChangedReceipt = homes.requests.length;
        expect(await transport.readReceipt(scope, environmentHeader.id, receiptHeader.id, options))
            .toMatchObject({ ok: false, failure: { code: 'deployment_conflict' } });
        expect(exactArtifactReads(beforeChangedReceipt)).toHaveLength(1);
        const headerOnly = { ...receiptHeader, state: 'running' as const, contentArtifactId: null };
        homes.answer(serverId, `/v1/deployments/receipts/${receiptHeader.id}`,
            { body: { ok: true, deployment: headerOnly, cancellable: true } });
        expect(await transport.readReceipt(scope, environmentHeader.id, receiptHeader.id, options))
            .toEqual({ ok: true, value: { deployment: headerOnly, content: null, cancellable: true } });
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader], currentDeployments: [otherReceipt],
            projectSources, runtimeTargetLinks: [runtimeTargetLink], nextCursor: null } });
        expect(await transport.listEnvironments(scope, {}, options)).toMatchObject({ ok: true,
            value: { items: [{ projectSourceName: projectSources[0]!.name, liveVersionTitle: null,
                currentDeployment: { id: otherReceipt.id, title: 'Exact revision B', steps: null } }] } });
        homes.answer(serverId, `${root}/${environmentHeader.id}`, { body: { ok: true,
            environment: { ...environmentHeader, contentBodyVersion: 2 }, targetLinks: [targetHeader] } });
        expect(await transport.readEnvironment(scope, environmentHeader.id, options)).toMatchObject({ ok: false,
            failure: { code: 'deployment_conflict', retryable: false } });

        // One missing or malformed Artifact must not blank valid siblings.
        const badEnvironment = createDeploymentEnvironmentHeaderV1({ ...environmentHeader,
            id: 'bad-environment', contentArtifactId: 'missing-environment-artifact' });
        const staleEnvironment = createDeploymentEnvironmentHeaderV1({ ...environmentHeader,
            id: 'stale-environment', contentArtifactId: otherReceipt.contentArtifactId ?? undefined });
        const badReceipt = createDeploymentReceiptHeaderV1({ id: 'bad-receipt', contentArtifactId: 'missing-receipt-artifact' });
        homes.answer(serverId, root, { body: { ok: true, items: [badEnvironment, environmentHeader, staleEnvironment],
            currentDeployments: [badReceipt], nextCursor: 'next-environment-page' } });
        const beforePartial = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
        const partial = await transport.listEnvironments(scope, {}, options);
        expect(partial).toMatchObject({ ok: true, value: {
            items: [{ environment: environmentHeader, currentDeployment: null }], coverage: 'partial', nextCursor: 'next-environment-page',
        } });
        expect(pageItems(partial)).toHaveLength(1);
        expect(homes.requests.filter(request => request.path === '/v1/artifacts/read').slice(beforePartial)).toEqual([]);
        const sharedEnvironment = createDeploymentEnvironmentHeaderV1({ ...environmentHeader, id: 'shared-environment' });
        homes.answer(serverId, root, { body: { ok: true, items: [environmentHeader, sharedEnvironment], nextCursor: null } });
        const beforeShared = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
        const shared = await transport.listEnvironments(scope, {}, options);
        expect(shared).toMatchObject({ ok: true, value: { items: [
            { environment: environmentHeader }, { environment: sharedEnvironment },
        ] } });
        expect(homes.requests.filter(request => request.path === '/v1/artifacts/read').slice(beforeShared)).toEqual([]);
        const historyPath = `${root}/${environmentHeader.id}/deployments`;
        const historyPage = { body: { ok: true,
            items: [badReceipt, receiptHeader, { ...otherReceipt, contentBodyVersion: 2 }], nextCursor: 'next-history-page' } };
        homes.answer(serverId, historyPath, historyPage);
        const partialHistory = await transport.listHistory(scope, environmentHeader.id, {}, options);
        expect(partialHistory).toMatchObject({ ok: true, value: { items: [{ id: receiptHeader.id }], coverage: 'partial', nextCursor: 'next-history-page' } });
        expect(pageItems(partialHistory)).toHaveLength(1);
        homes.answer(serverId, historyPath, { body: { ok: true,
            items: [receiptHeader, { ...otherReceipt, environmentId: 'foreign-environment' }], nextCursor: null } });
        const beforeInvalidHistory = homes.requests.filter(request => request.path === '/v1/artifacts/read').length;
        expect(await transport.listHistory(scope, environmentHeader.id, {}, options)).toMatchObject({
            ok: false, failure: { code: 'deployment_invalid', retryable: false },
        });
        expect(homes.requests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(beforeInvalidHistory);
        homes.answer(serverId, historyPath, historyPage);
        const domain = { v: 1, id: 'valid-domain', environmentId: environmentHeader.id, targetLinkId: targetHeader.id,
            revision: 1, state: 'active', contentArtifactId: 'domain-artifact', contentHeaderVersion: 1, contentBodyVersion: 1,
            createdByAccountId: 'account-owner', createdAtMs: 1000, updatedAtMs: 1000 };
        const domainWriter = await captureLazyActionAccountContext(serverId);
        try {
            await domainWriter.createArtifactDocument({ artifactId: domain.contentArtifactId,
                header: { kind: 'deployment-domain.v1', title: 'Application' }, body: JSON.stringify({ hostname: 'app.test',
                    target: { service: 'app', containerPort: 80 }, healthCheck: { path: '/', expectStatus: 200 } }) });
        } finally { domainWriter.dispose(); }
        homes.answer(serverId, `${root}/${environmentHeader.id}/domains`, { body: { ok: true, environmentId: environmentHeader.id,
            revision: 1, domains: [{ ...domain, id: 'missing-domain', contentArtifactId: 'missing-domain-artifact' }, domain,
                { ...domain, id: 'stale-domain', contentArtifactId: receiptHeader.contentArtifactId }], nextCursor: 'next-domain-page' } });
        const partialDomains = await transport.listDomains!(scope, environmentHeader.id, {}, options);
        expect(partialDomains).toMatchObject({ ok: true, value: { items: [{ domain: { id: domain.id } }], coverage: 'partial', nextCursor: 'next-domain-page' } });
        expect(pageItems(partialDomains)).toHaveLength(1);
        const unconfigured = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({
            serverId, id: 'unconfigured', contentArtifactId: 'unconfigured-content' }) });
        unconfigured.content.previewTemplate = { v: 1, enabled: true, forkPreviews: 'off',
            repository: { kind: 'github', deployment: 'https://github.com', repository: 'acme/app' },
            runtimeTargetLinkId: unconfigured.environment.runtimeTargetLinkId!, domain: null, bindingBlueprints: [], data: [] };
        const notNeeded = createDeploymentEnvironmentDetailV1({ environment: createDeploymentEnvironmentHeaderV1({
            serverId, id: 'not-needed', contentArtifactId: 'not-needed-content' }) });
        notNeeded.content.backup = { notNeeded: true };
        for (const candidate of [unconfigured, notNeeded]) {
            candidate.content.definition = { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}`,
                document: candidate === unconfigured ? 'services:\n  postgres:\n    image: postgres:17\n'
                    : 'services:\n  app:\n    image: shop:1\n  postgres:\n    image: postgres:17\n',
                profiles: [], services: [] };
            const baseTemplate = detail.content.template;
            if (!baseTemplate || typeof baseTemplate !== 'object') throw new Error('Expected template');
            candidate.content.template = { ...baseTemplate, definition: { kind: 'stored',
                contentRevision: candidate.content.definition.contentRevision, composeDigest: candidate.content.definition.composeDigest },
                services: candidate === unconfigured ? ['postgres'] : ['app', 'postgres'],
                data: [{ engine: 'postgres', service: 'postgres' }] };
        }
        const configurationWriter = await captureLazyActionAccountContext(serverId);
        try {
            for (const candidate of [unconfigured, notNeeded]) await configurationWriter.createArtifactDocument({
                artifactId: candidate.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: candidate.content.name },
                body: JSON.stringify(candidate.content),
            });
        } finally { configurationWriter.dispose(); }
        // No receipts or backup history exist for this page. Configured membership is independent of runs.
        const candidateRuntimeLinks = [unconfigured, notNeeded].map(candidate => ({ ...candidate.targetLinks[0]!.targetLink,
            environmentId: candidate.environment.id }));
        homes.answer(serverId, root, { body: { ok: true,
            items: [environmentHeader, unconfigured.environment, notNeeded.environment], runtimeTargetLinks: candidateRuntimeLinks, nextCursor: null } });
        const beforeMembership = homes.requests.length;
        const parseCompose = vi.spyOn(storedAppInput, 'parseDeploymentComposeSourceV1');
        try {
            const page = await transport.listEnvironments(scope, {}, options);
            expect(page).toMatchObject({ ok: true, value: { items: [
                { environment: environmentHeader, backupConfigured: true, previewTemplateConfigured: false },
                { environment: unconfigured.environment, backupConfigured: false, previewTemplateConfigured: true },
                { environment: notNeeded.environment, backupConfigured: false, previewTemplateConfigured: false },
            ] } });
            expect(parseCompose).not.toHaveBeenCalled();
            for (const item of pageItems(page)) expect(item).not.toHaveProperty('databaseMoveCandidate');
        } finally { parseCompose.mockRestore(); }
        const membershipRequests = homes.requests.slice(beforeMembership);
        expect(membershipRequests.filter(request => request.path.split('?')[0] === root)).toHaveLength(1);
        expect(membershipRequests.filter(request => request.path === '/v1/artifacts/read')).toEqual([]);
        expect(membershipRequests.filter(request => request.path.includes('/backups')
            || request.path.startsWith(`${root}/`))).toEqual([]);
        const beforeMove = homes.requests.length;
        const parseMoveCompose = vi.spyOn(storedAppInput, 'parseDeploymentComposeSourceV1');
        try {
            const movePage = await transport.listEnvironments(scope, { includeDatabaseMoveCandidates: true }, options);
            expect(pageItems(movePage).slice(1)).toMatchObject([
                { environment: unconfigured.environment, databaseMoveCandidate: true },
                { environment: notNeeded.environment, databaseMoveCandidate: false },
            ]);
            expect(parseMoveCompose).toHaveBeenCalledTimes(2);
        } finally { parseMoveCompose.mockRestore(); }
        const movePaths = homes.requests.slice(beforeMove)
            .map(request => new URL(request.path, 'https://deployments-ui.test'))
            .filter(path => path.pathname.startsWith('/v1/deployments/') || path.pathname.startsWith('/v1/artifacts/'));
        expect(movePaths.map(path => path.pathname)).toEqual([root]);
        expect(movePaths[0]?.searchParams.get('includeArtifacts')).toBe('true');
        expect(movePaths[0]?.searchParams.has('includeDatabaseMoveCandidates')).toBe(false);
        for (const candidate of [unconfigured, notNeeded]) {
            homes.answer(serverId, `${root}/${candidate.environment.id}`, { body: { ok: true,
                environment: candidate.environment, targetLinks: [candidateRuntimeLinks.find(link => link.environmentId === candidate.environment.id)!] } });
            const parseSelectedCompose = vi.spyOn(storedAppInput, 'parseDeploymentComposeSourceV1');
            try {
                expect(await transport.readEnvironment(scope, candidate.environment.id, options)).toMatchObject({ ok: true });
                expect(parseSelectedCompose).not.toHaveBeenCalled();
            } finally { parseSelectedCompose.mockRestore(); }
        }
        homes.answer(serverId, root, { body: { ok: false, error: 'deployment_content_unavailable' } });
        expect(await transport.listEnvironments(scope, {}, options)).toMatchObject({ ok: false,
            failure: { code: 'deployment_content_unavailable' } });
        homes.answer(serverId, '/v1/artifacts/read', { status: 503, body: { error: 'artifact_content_unavailable' } });
        expect(await transport.listHistory(scope, environmentHeader.id, {}, options)).toMatchObject({ ok: false,
            failure: { code: 'artifact_content_unavailable' } });
        expect(await transport.listDomains!(scope, environmentHeader.id, {}, options)).toMatchObject({ ok: false,
            failure: { code: 'artifact_content_unavailable' } });
        homes.answer(serverId, root, { body: { ok: false, error: 'deployment_access_denied' } });
        expect(await transport.listEnvironments(scope, {}, options)).toMatchObject({ ok: false,
            failure: { code: 'deployment_access_denied' } });
    });

    it('rejects a retired or foreign Account before any deployment read', async () => {
        const serverId = await homes.addHome({ name: 'Retired', serverUrl: 'https://retired-deployments.test', accountId: 'alice' });
        const lifetime: ServerAccountScopeLifetime = { scope: { serverId, accountId: 'alice' }, isCurrent: () => false,
            onRetire: () => ({ dispose() {} }) };
        const transport = createDeploymentReadTransport(lifetime);
        expect(await transport.readEnvironment({ ...lifetime.scope, projectSourceId: 'source' }, 'environment',
            { signal: new AbortController().signal })).toMatchObject({ ok: false, failure: { code: 'action_account_scope_changed' } });
        expect(homes.requests.filter(request => request.path.startsWith('/v1/deployments'))).toHaveLength(0);
    });

    it('discovers Activity environments header-only without fetching or decrypting environment artifacts', async () => {
        const serverId = await homes.addHome({ name: 'Activity header-only', serverUrl: 'https://activity-headers.test',
            serverIdentityId: 'srv_activity_headers', accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const environment = createDeploymentEnvironmentHeaderV1({ serverId: 'srv_activity_headers' });
        homes.answer(serverId, '/v1/deployments/environments', { body: {
            ok: true, items: [environment], nextCursor: null, coverage: 'complete',
        } });
        homes.answer(serverId, `/v1/deployments/environments/${environment.id}/deployments`, { body: {
            ok: true, items: [], nextCursor: null, coverage: 'complete',
        } });
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        const { readDeploymentActivityPage } = await import('./deploymentActivityRead');
        const account = await captureLazyActionAccountContext(serverId);
        try {
            const before = homes.requests.length;
            const page = await readDeploymentActivityPage(account.accountLifetime, { limit: 10 }, [], {});
            expect(page.items).toEqual([]);
            const artifactReads = homes.requests.slice(before).filter(request => request.path.startsWith('/v1/artifacts'));
            expect(artifactReads).toEqual([]);
        } finally { account.dispose(); }
    });

    it('coalesces admitted collector Domain reads into one account.readArtifactContents call', async () => {
        const serverId = await homes.addHome({ name: 'Coalesced collector Domains', serverUrl: 'https://coalesced-collector.test',
            accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const app = { environmentId: 'environment', targetLinkId: 'link', deploymentId: 'collector-deployment',
            controller: { machineId: 'controller', installationId: 'installed' } };
        const machineId = 'collector-child';
        const makeDomain = (id: string, installationId: string) => {
            const content = { contentArtifactId: `private-${id}`, contentHeaderVersion: 1, contentBodyVersion: 1 };
            const placement = { serverId, accountId: 'account-owner', environmentId: app.environmentId,
                targetLinkId: app.targetLinkId, domainId: id, machineId: app.controller.machineId,
                installationId, actionOperationId: 'operation', requestId: 'request', nativeServer: 'private' };
            return DeploymentDomainHeaderV1Schema.parse({ v: 1, id, environmentId: app.environmentId,
                targetLinkId: app.targetLinkId, revision: 1, state: 'active', ...content, contentArtifactId: `summary-${id}`,
                createdByAccountId: 'account-owner', createdAtMs: 1, updatedAtMs: 1, placements: [
                    { placement, desired: true, listener: 'privateOrigin', content,
                        telemetryCollector: { machineId, deploymentId: app.deploymentId } },
                    { placement: { ...placement, nativeServer: 'https' }, desired: true, listener: 'public', content },
                ] });
        };
        const domains = [makeDomain('first', 'installed'), makeDomain('other', 'replaced'), makeDomain('second', 'installed')];
        const actionAccountContext = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await actionAccountContext.captureLazyActionAccountContext(serverId);
        try {
            for (const domain of domains) await writer.createArtifactDocument({ artifactId: `private-${domain.id}`,
                header: { kind: 'deployment-domain.v1', title: domain.id },
                body: JSON.stringify({ hostname: `${domain.id}.test`, target: { kind: 'telemetry' } }) });
        } finally { writer.dispose(); }
        homes.answer(serverId, `/v1/deployments/environments/${app.environmentId}/domains`, { body: {
            ok: true, environmentId: app.environmentId, revision: 1, domains, nextCursor: null,
        } });
        const readBatchCalls: string[][] = [];
        const originalCapture = actionAccountContext.captureLazyActionAccountContext;
        const captureSpy = vi.spyOn(actionAccountContext, 'captureLazyActionAccountContext').mockImplementation(async (...args) => {
            const ctx = await originalCapture(...args);
            const originalRead = ctx.readArtifactContents;
            return {
                ...ctx,
                readArtifactContents: (ids, opts) => {
                    readBatchCalls.push([...ids]);
                    return originalRead(ids, opts);
                },
            };
        });
        try {
            const scope = { serverId, accountId: 'account-owner' };
            const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
            const result = await createDeploymentReadTransport(lifetime).listPublicCollectorDomains(scope,
                { serverId, machineId, app }, { signal: new AbortController().signal });
            expect(result).toMatchObject({ ok: true, value: { items: [
                { domainId: 'first', endpoint: 'https://first.test/' }, { domainId: 'second', endpoint: 'https://second.test/' },
            ] } });
            expect(readBatchCalls).toEqual([['private-first', 'private-second']]);
        } finally { captureSpy.mockRestore(); }
    });

    it('pre-filters database move candidates synchronously and evaluates actual candidates in parallel', async () => {
        const serverId = await homes.addHome({ name: 'Parallel move candidates', serverUrl: 'https://parallel-move.test',
            accountId: 'account-owner', accountEncryptionMode: 'plain' });
        const scope = { serverId, accountId: 'account-owner' };
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const postgresCompose = 'services:\n  db:\n    image: postgres:17\n';
        const makeStoredPostgres = (id: string) => {
            const detail = createDeploymentEnvironmentDetailV1({
                environment: createDeploymentEnvironmentHeaderV1({ id, serverId, contentArtifactId: `artifact-${id}`, runtimeTargetLinkId: `link-${id}` }),
                targetLinks: [{ targetLink: createDeploymentTargetLinkHeaderV1({ id: `link-${id}`, environmentId: id, targetKind: 'ownServer' }) }],
            });
            detail.content.definition = { kind: 'stored', document: postgresCompose, contentRevision: 1,
                composeDigest: `sha256:${createHash('sha256').update(postgresCompose).digest('hex')}`, services: ['db'], profiles: [] };
            detail.content.template = {
                templateRef: { sourceId: 'apps', itemId: 'postgresql', version: '17', ref: { kind: 'content', digest: `sha256:${'b'.repeat(64)}` } },
                services: ['db'],
                definition: { kind: 'stored', contentRevision: 1, composeDigest: `sha256:${'b'.repeat(64)}` },
                data: [{ engine: 'postgres', service: 'db', logicalBackup: { adapter: 'postgres-v1', database: 'app' } }],
            };
            return detail;
        };
        const candidateA = makeStoredPostgres('env-move-a');
        const candidateB = makeStoredPostgres('env-move-b');
        const nonCandidate = createDeploymentEnvironmentDetailV1({
            environment: createDeploymentEnvironmentHeaderV1({ id: 'env-repo', serverId, contentArtifactId: 'artifact-env-repo', runtimeTargetLinkId: 'link-env-repo' }),
            targetLinks: [{ targetLink: createDeploymentTargetLinkHeaderV1({ id: 'link-env-repo', environmentId: 'env-repo', targetKind: 'ownServer' }) }],
        });
        const actionAccountContext = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await actionAccountContext.captureLazyActionAccountContext(serverId);
        try {
            for (const entry of [nonCandidate, candidateA, candidateB]) {
                await writer.createArtifactDocument({
                    artifactId: entry.environment.contentArtifactId,
                    header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: entry.content.name },
                    body: JSON.stringify(entry.content),
                });
            }
        } finally { writer.dispose(); }
        homes.answer(serverId, '/v1/deployments/environments', { body: {
            ok: true,
            items: [nonCandidate.environment, candidateA.environment, candidateB.environment],
            runtimeTargetLinks: [nonCandidate, candidateA, candidateB].map(entry => entry.targetLinks[0]!.targetLink),
            nextCursor: null,
        } });
        const firstGate = createDeferred<Record<string, unknown>>();
        let started = 0;
        let activeCalls = 0;
        let maxConcurrent = 0;
        const originalParse = storedAppInput.parseDeploymentComposeSourceV1;
        const parseSpy = vi.spyOn(storedAppInput, 'parseDeploymentComposeSourceV1').mockImplementation(async document => {
            started += 1;
            activeCalls += 1;
            maxConcurrent = Math.max(maxConcurrent, activeCalls);
            try {
                if (started === 1) return await firstGate.promise;
                return await originalParse(document);
            } finally {
                activeCalls -= 1;
            }
        });
        try {
            const pending = createDeploymentReadTransport(lifetime).listEnvironments(
                scope, { includeDatabaseMoveCandidates: true }, { signal: new AbortController().signal },
            );
            await vi.waitFor(() => expect(started).toBeGreaterThanOrEqual(1), { timeout: 5_000 });
            await Promise.resolve();
            const startedWhileFirstHeld = started;
            firstGate.resolve(await originalParse(postgresCompose));
            const result = await pending;
            expect(result).toMatchObject({ ok: true, value: { items: [
                { environment: nonCandidate.environment, databaseMoveCandidate: false },
                { environment: candidateA.environment, databaseMoveCandidate: true },
                { environment: candidateB.environment, databaseMoveCandidate: true },
            ] } });
            expect(parseSpy).toHaveBeenCalledTimes(2);
            expect(startedWhileFirstHeld).toBe(2);
            expect(maxConcurrent).toBe(2);
        } finally { parseSpy.mockRestore(); }
    });

    it('opens readEnvironment in 1 HTTP request when Home returns inline artifacts and falls back cleanly when omitted', async () => {
        const serverId = await homes.addHome({ name: 'Env inline artifacts', serverUrl: 'https://env-inline.test',
            accountId: 'account-env-inline', accountEncryptionMode: 'plain' });
        const scope = { serverId, accountId: 'account-env-inline' };
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const detail = createDeploymentEnvironmentDetailV1({
            environment: createDeploymentEnvironmentHeaderV1({ id: 'env-inline', serverId, contentArtifactId: 'artifact-env-inline' }),
            targetLinks: [],
        });
        const actionAccountContext = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await actionAccountContext.captureLazyActionAccountContext(serverId);
        try {
            await writer.createArtifactDocument({
                artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: detail.content.name },
                body: JSON.stringify(detail.content),
            });
        } finally { writer.dispose(); }
        const stored = homes.artifacts(serverId).read(detail.environment.contentArtifactId);
        if (!stored) throw new Error('expected stored environment artifact');
        const transport = createDeploymentReadTransport(lifetime);
        const options = { signal: new AbortController().signal };

        // 1) New Home returns inline artifacts -> 1 HTTP request total, 0 /v1/artifacts/read calls.
        homes.answer(serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: {
            ok: true,
            environment: detail.environment,
            targetLinks: [],
            artifacts: [projectArtifactBoundaryReadRow(stored)],
        } });
        const beforeInline = homes.requests.length;
        const inlineResult = await transport.readEnvironment(scope, detail.environment.id, options);
        expect(inlineResult).toEqual({ ok: true, value: {
            environment: detail.environment,
            content: detail.content,
            targetLinks: [],
        } });
        const isDeploymentOrArtifact = (request: Readonly<{ path: string }>) =>
            request.path.startsWith('/v1/deployments/') || request.path.startsWith('/v1/artifacts');
        const inlineRequests = homes.requests.slice(beforeInline).filter(isDeploymentOrArtifact);
        const envRequest = inlineRequests.find(request => request.path.startsWith(`/v1/deployments/environments/${detail.environment.id}`));
        expect(new URL(envRequest?.path ?? '', 'https://env-inline.test').searchParams.get('includeArtifacts')).toBe('true');
        expect(inlineRequests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(0);
        expect(inlineRequests).toHaveLength(1);

        // 2) Older Home omits artifacts -> falls back cleanly to /v1/artifacts/read (2 HTTP requests total).
        homes.answer(serverId, `/v1/deployments/environments/${detail.environment.id}`, { body: {
            ok: true,
            environment: detail.environment,
            targetLinks: [],
        } });
        const beforeFallback = homes.requests.length;
        const fallbackResult = await transport.readEnvironment(scope, detail.environment.id, options);
        expect(fallbackResult).toEqual({ ok: true, value: {
            environment: detail.environment,
            content: detail.content,
            targetLinks: [],
        } });
        const fallbackRequests = homes.requests.slice(beforeFallback).filter(isDeploymentOrArtifact);
        expect(fallbackRequests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(1);
        expect(fallbackRequests).toHaveLength(2);
    });

    it('retries readEnvironment without includeArtifacts when an older Home rejects it with 400 deployment_invalid, and never retries 403/404/500', async () => {
        const serverId = await homes.addHome({ name: 'Older Home env fallback', serverUrl: 'https://older-home-env.test',
            accountId: 'account-older-home', accountEncryptionMode: 'plain' });
        const scope = { serverId, accountId: 'account-older-home' };
        const lifetime: ServerAccountScopeLifetime = { scope, isCurrent: () => true, onRetire: () => ({ dispose() {} }) };
        const detail = createDeploymentEnvironmentDetailV1({
            environment: createDeploymentEnvironmentHeaderV1({ id: 'env-older-home', serverId, contentArtifactId: 'artifact-env-older-home' }),
            targetLinks: [],
        });
        const actionAccountContext = await import('@/sync/ops/actions/actionAccountContext');
        const writer = await actionAccountContext.captureLazyActionAccountContext(serverId);
        try {
            await writer.createArtifactDocument({
                artifactId: detail.environment.contentArtifactId,
                header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: detail.content.name },
                body: JSON.stringify(detail.content),
            });
        } finally { writer.dispose(); }
        const transport = createDeploymentReadTransport(lifetime);
        const options = { signal: new AbortController().signal };
        const envPath = `/v1/deployments/environments/${detail.environment.id}`;
        const isDeploymentOrArtifact = (request: Readonly<{ path: string }>) =>
            request.path.startsWith('/v1/deployments/') || request.path.startsWith('/v1/artifacts');

        // 1) Older Home rejects ?includeArtifacts=true with 400 deployment_invalid (unrecognized_keys) -> retries once without includeArtifacts and opens artifact via /v1/artifacts/read.
        homes.answer(serverId, envPath, { select: (_input, request) => {
            if (new URL(request.url).searchParams.get('includeArtifacts') === 'true') {
                return {
                    status: 400,
                    body: {
                        ok: false,
                        error: 'deployment_invalid',
                        diagnostic: { step: 'target_link.environment_read', field: '$input', rule: 'unrecognized_keys' },
                    },
                };
            }
            return { body: { ok: true, environment: detail.environment, targetLinks: [] } };
        } });
        const beforeRetry = homes.requests.length;
        const retried = await transport.readEnvironment(scope, detail.environment.id, options);
        expect(retried).toEqual({ ok: true, value: {
            environment: detail.environment,
            content: detail.content,
            targetLinks: [],
        } });
        const retryRequests = homes.requests.slice(beforeRetry).filter(isDeploymentOrArtifact);
        const envGets = retryRequests.filter(request => request.path.startsWith(envPath));
        expect(envGets.map(request => new URL(request.path, 'https://older-home-env.test').searchParams.get('includeArtifacts')))
            .toEqual(['true', null]);
        expect(retryRequests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(1);

        // 2) Non-deployment_invalid failures (403, 404, 500) must NEVER retry and must preserve the typed failure.
        for (const [status, error, expectedCode] of [
            [403, 'deployment_access_denied', 'deployment_access_denied'],
            [404, 'deployment_unavailable', 'deployment_unavailable'],
            [500, 'internal_error', 'home_unknown'],
        ] as const) {
            homes.answer(serverId, envPath, { status, body: { ok: false, error } });
            const beforeError = homes.requests.length;
            const failed = await transport.readEnvironment(scope, detail.environment.id, options);
            expect(failed).toMatchObject({ ok: false, failure: { code: expectedCode } });
            const errorGets = homes.requests.slice(beforeError).filter(request => request.path.startsWith(envPath));
            expect(errorGets).toHaveLength(1);
        }
    });
});
