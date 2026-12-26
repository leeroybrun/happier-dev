/** Follow the configured backup from Store Installed into native Inventory, Run, Verify and History. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium, type CDPSession, type Response } from '@playwright/test';
import { buildAccountStoredContentCompatibilityHttpHeadersV1, CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION } from '@happier-dev/protocol';
import {
    ACCOUNT_ERASURE_CONFIRMATION_V1,
    ACCOUNT_ERASURE_HTTP_PATH_V1,
    AccountErasureResponseV1Schema,
} from '@happier-dev/protocol/auth/accountErasure';
import { formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import {
    DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1 as configureAction,
    DEPLOYMENT_BACKUP_HISTORY_ACTION_ID_V1 as historyAction,
    DEPLOYMENT_BACKUP_INVENTORY_ACTION_ID_V1 as inventoryAction,
    DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 as restoreAction,
    DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 as runAction,
    DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1 as pruneAction,
    DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1 as verifyAction,
    DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1 as updateAction,
    DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 as getAction,
    DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 as listAction,
} from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentActionOutputSchemasV1, DeploymentReceiptGetResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';

import { DeploymentBackupConfigureInputV1Schema, DeploymentBackupConfigureResultV1Schema } from '@happier-dev/protocol/deployments/deploymentBackupConfigureV1';
import {
    DeploymentBackupInventoryResultV1Schema, DeploymentBackupRunResultV1Schema,
    DeploymentBackupVerifyResultV1Schema, DeploymentBackupPruneInputV1Schema,
    DeploymentBackupPruneResultV1Schema,
} from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import { DeploymentBackupRestorePrepareInputV1Schema, DeploymentBackupRestoreResultV1Schema } from '@happier-dev/protocol/deployments/deploymentBackupRestoreV1';
import {
    ACTION_OPERATION_GET_ACTION_ID_V1, ACTION_OPERATION_LIST_ACTION_ID_V1,
} from '@happier-dev/protocol/actions/operations/actionIdsV1';
import {
    ActionOperationGetV1ResponseSchema, ActionOperationListV1ResponseSchema, readActionOperationTerminalResultV1,
} from '@happier-dev/protocol/actions/operations/v1';
import { DeploymentBackupHistoryResultV1Schema } from '@happier-dev/protocol/deployments/deploymentBackupHistoryV1';
import { createTestAccountRecoveryAuth, createTestAuth, type TestSigningAuth } from '../auth';
import { startTestDaemon } from '../daemon/daemon';
import type { MachineIdentityRow } from '../machineIdentity';
import { readLoggedCommandProcessOutcome } from '../process/spawnProcess';
import { runCliJson } from '../uiE2e/cliJson';
import { fillSecretField } from '../uiE2e/fillSecretField';

type BrowserCensus = {
    start(flow: string): Promise<void>;
    setPhase(phase: string): void;
    stop(): Promise<unknown>;
};

function configuration() {
    const { values } = parseArgs({ options: {
        'bed-url': { type: 'string' }, 'home-url': { type: 'string' }, 'home-id': { type: 'string' },
        'app-sha': { type: 'string' }, 'request-census': { type: 'boolean' }, 'check-config': { type: 'boolean' }, 'check-signed-secret': { type: 'boolean' },
        'restore-check': { type: 'boolean' }, 'restore-settlement': { type: 'boolean' }, 'restore-notice': { type: 'boolean' }, 'offline-check': { type: 'boolean' }, 'denied-check': { type: 'boolean' },
    } });
    const origin = (value: string | undefined) => {
        const url = new URL(value ?? '');
        assert.equal(url.href, url.origin + '/');
        assert(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
        return url.origin;
    };
    const homeId = values['home-id'] ?? '';
    const appSha = values['app-sha'] ?? '';
    assert.match(homeId, /^srv_[A-Za-z0-9_-]+$/);
    assert.match(appSha, /^[a-f0-9]{40}$/i);
    return { app: origin(values['bed-url']), home: origin(values['home-url']), homeId, appSha,
        requestCensus: values['request-census'] === true || values['restore-notice'] === true,
        restoreCheck: values['restore-check'] === true, restoreSettlement: values['restore-settlement'] === true || values['restore-notice'] === true,
        restoreNotice: values['restore-notice'] === true, offlineCheck: values['offline-check'] === true, deniedCheck: values['denied-check'] === true, checkOnly: values['check-config'] === true, checkSignedSecret: values['check-signed-secret'] === true };
}

async function replay(config: ReturnType<typeof configuration>) {
    process.umask(0o077);
    const testDir = await mkdtemp('/tmp/happier-store-restore-settlement-');
    const cliHomeDir = join(testDir, 'cli');
    const env: NodeJS.ProcessEnv = { ...process.env, HAPPIER_SERVER_URL: config.home, HAPPIER_WEBAPP_URL: config.app,
        HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1' };
    delete env.HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID;
    const cleanupFailures: string[] = [];
    let retainFixture = false;
    const name = `qa-store-kuma-${randomUUID().slice(0, 8)}`;
    let machineId: string | undefined;
    let applyAttempted = false;
    let retire: (() => Promise<void>) | undefined;
    let auth: TestSigningAuth | undefined;
    let accountId: string | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    let daemon: Awaited<ReturnType<typeof startTestDaemon>> | undefined;
    let step = 'verify the selected Home identity';
    const recoveryPath = join(testDir, 'recovery');
    let browserCensus: BrowserCensus | undefined;
    let cdp: CDPSession | undefined;
    let restoredInboxNotice = false;
    const cliOperations: Array<{ operation: string; ms: number }> = [];
    const cli = async (args: string[], stdin?: string) => {
        const start = performance.now();
        const operation = args[0] === 'actions' && args[1] === 'invoke' ? args[2] ?? 'actions' : args[0] ?? 'cli';
        try {
            return await runCliJson({
                testDir, cliHomeDir, serverUrl: config.home, webappUrl: config.app, env, args, stdin,
                label: randomUUID(), timeoutMs: null, acceptedExitCodes: [1], launchOptions: { preferSourceEntrypoint: true },
            });
        } finally { cliOperations.push({ operation, ms: Math.round(performance.now() - start) }); }
    };
    const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : {};
    const note = (facts: Record<string, unknown>) => console.log(JSON.stringify({ journey: 'store-configured-backup', appSha: config.appSha, step, ...facts }));
    const invoke = async (id: string, input: unknown, flags: string[] = [], secret?: { name: string; value: string }): Promise<unknown> => {
        const result = await cli(['actions', 'invoke', id, '--request-id', randomUUID(), ...flags,
            ...(secret ? ['--name', secret.name, '--kind', 'apiKey'] : ['--input-json', JSON.stringify(input)]), '--json'], secret?.value);
        const data = record(result.data);
        const output = record(record(data.execution).result ?? data.result ?? result.data);
        note({ action: id, ok: result.ok && output.ok !== false, kind: output.kind, code: record(result.error).code ?? output.error });
        assert(result.ok && output.ok !== false, `Signed ${id} refused`);
        if (output.kind !== 'approval_request_created') return output;
        assert(flags.includes('--yes') && typeof output.artifactId === 'string');
        const request = record(await invoke('approval.request.get', { artifactId: output.artifactId }));
        assert.equal(record(request.request).actionId, id);
        const decision = record(await invoke('approval.request.decide', { artifactId: output.artifactId, decision: 'approve' }));
        const settled = record(await invoke('approval.request.get', { artifactId: output.artifactId }));
        const execution = record(record(settled.request).execution ?? settled.execution ?? record(decision.liveExecution).execution);
        assert.equal(execution.ok, true);
        return execution.result;
    };
    const ownedEnvironment = async () => {
        assert(machineId && accountId);
        const listed = DeploymentActionOutputSchemasV1[listAction].parse(await invoke(listAction, { serverId: config.homeId, machineId }));
        assert(listed.ok);
        const owned = listed.items.filter(row => row.name === name && row.controllerMachineId === machineId
            && row.createdByAccountId === accountId && row.owner?.kind === 'account' && row.owner.accountId === accountId);
        assert(owned.length <= 1);
        return owned[0];
    };
    const readFreshBackupCredential = async () => {
        const schemas = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1;
        const create = await invoke('secrets.create', {}, ['--yes'], { name, value: randomUUID() });
        const list = await invoke('secrets.list', {});
        const created = schemas['secrets.create'].safeParse(create);
        const listed = schemas['secrets.list'].safeParse(list);
        const shape = (value: unknown) => Object.keys(record(value)).sort();
        if (config.checkSignedSecret || !created.success || !listed.success) {
            note({ createFields: shape(create), listFields: shape(list),
                createIssues: created.error?.issues.map(({ path, code }) => ({ path, code })),
                listIssues: listed.error?.issues.map(({ path, code }) => ({ path, code })) });
        }
        assert(created.success && listed.success, 'Signed create and list must return their published shapes');
        const secret = listed.data.secrets.find(entry => entry.secretId === created.data.secretId && entry.secretRef === created.data.secretRef);
        assert(secret, 'The signed list must report the revision of the newly created backup credential');
        return { ref: created.data.secretRef, revision: secret.updatedAt };
    };
    try {
        const features = await fetch(new URL('/v1/features', config.home), { redirect: 'error' });
        note({ status: features.status });
        assert.equal(features.status, 200);
        assert.equal((await features.json()).homeConnectionDescriptor?.homeServerIdentityId, config.homeId);
        step = 'create the disposable Account';
        auth = await createTestAuth(config.home, { allowPlain: true });
        const recovery = formatRecoveryKey(auth.accountSigningSeed);
        await writeFile(recoveryPath, recovery, { mode: 0o600 });
        auth = await createTestAccountRecoveryAuth(config.home, auth);
        step = 'read the disposable Account Profile';
        const ownProfile = await fetch(new URL('/v1/account/profile', config.home), {
            headers: { Authorization: `Bearer ${auth.token}` }, redirect: 'error',
        });
        assert.equal(ownProfile.status, 200);
        accountId = (await ownProfile.json()).id;
        assert(accountId);
        note({ accountId });
        step = 'sign in the source CLI';
        const login = await cli(['auth', 'login', '--secrets-json-stdin', '--json'],
            JSON.stringify({ v: 1, secrets: { recoveryKey: recovery } }));
        assert(login.ok);
        step = 'read the signed credential identity and revision';
        const credential = await readFreshBackupCredential();
        if (config.checkSignedSecret) {
            note({ result: 'signed-create-list-joined' });
            return;
        }
        step = 'enroll the disposable Machine';
        daemon = await startTestDaemon({ testDir, happyHomeDir: cliHomeDir, requireMachineControlReady: true, env });
        step = 'read the enrolled Machine from the signed Home';
        const machineResponse = await fetch(new URL('/v1/machines', config.home), {
            headers: {
                ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION),
                Authorization: `Bearer ${auth.token}`,
            },
            redirect: 'error',
        });
        note({ status: machineResponse.status });
        assert.equal(machineResponse.status, 200);
        const machineResult: MachineIdentityRow[] | { machines: MachineIdentityRow[] } = await machineResponse.json();
        const machines = Array.isArray(machineResult) ? machineResult : machineResult.machines;
        assert.equal(machines.length, 1);
        assert(machines[0].active);
        machineId = machines[0].id;

        step = 'recover that same Account in the Browser';
        browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
        const navigationTimeout = config.restoreNotice ? 180_000 : 90_000;
        page.setDefaultTimeout(config.restoreNotice ? 180_000 : 65_000);
        if (config.requestCensus) {
            const { createJourneyCensus }: {
                createJourneyCensus(options: {
                    cdp: CDPSession;
                    serverOrigin: string;
                    publicOrigins: Record<string, string>;
                    routeTemplates: string[];
                }): Promise<BrowserCensus>;
            } = await import(new URL('../../../../../apps/stack/scripts/perf/journey-census.mjs', import.meta.url).href);
            cdp = await page.context().newCDPSession(page);
            const census = await createJourneyCensus({ cdp, serverOrigin: config.home, publicOrigins: { app: config.app }, routeTemplates: [
                '/v1/features', '/v1/account/profile', '/v1/auth/ping', '/v1/auth/entry',
                '/v1/machines', '/v1/updates', '/v2/changes', '/v1/artifacts', '/v1/artifacts/:id',
                '/v1/actions/deployments.environments.get', '/v1/actions/deployments.environments.list',
                '/v1/actions/deployments.backups.inventory', '/v1/actions/deployments.backups.history',
                '/v1/actions/deployments.backups.restore', '/v1/actions/action.operations.get',
            ] });
            await census.start('store-restore-verify-recover-inbox');
            browserCensus = census;
        }
        const visible = (id: string) => page.getByTestId(id).filter({ visible: true }).first();
        const open = (path: string) => {
            const url = new URL(path, config.app);
            url.searchParams.set('happier_hmr', '0');
            return page.goto(url.href, { waitUntil: 'commit', timeout: navigationTimeout });
        };
        const reads = (response: Response, path: string, status: number) => {
            const url = new URL(response.url());
            return url.origin === config.home && url.pathname === path
                && response.request().method() === 'GET' && response.status() === status;
        };
        await open(`/?${new URLSearchParams({ server: config.home })}`);
        step = 'mount the recovery door for the signed disposable Home';
        await visible('welcome-scan-existing-home').click({ timeout: 120_000 });
        const manual = visible('restore-open-manual');
        const recoveryInput = visible('restore-manual-secret-input');
        await manual.or(recoveryInput).first().waitFor();
        if (await manual.isVisible()) await manual.click();
        await fillSecretField(recoveryInput, recovery, 'the recovery key');
        const signedProfile = page.waitForResponse(response => reads(response, '/v1/account/profile', 200));
        void signedProfile.catch(() => {});
        step = 'submit recovery and receive the signed Profile in the Browser';
        await visible('restore-manual-submit').click();
        await signedProfile;
        step = 'read the exact signed identity in Account Settings';
        await open('/settings/account');
        await visible('settings-account-id').getByText(accountId, { exact: true }).waitFor();

        const control = (id: string) => page.getByTestId(id).and(page.locator('input, textarea'))
            .or(page.getByTestId(id).locator('input, textarea')).filter({ visible: true }).first();
        const prepare = (suffix: string) => visible(`store.app.prepare.${suffix}`);
        const menu = visible('project-deployments.environment.menu');
        const recover = prepare('recover');
        const route = (row: { id: string; projectSourceId: string }) =>
            `/deployments/${encodeURIComponent(row.projectSourceId)}?${new URLSearchParams({
                serverId: config.homeId, deploymentEnvironment: row.id,
            })}`;

        step = 'open the exact pinned App listing';
        await open('/plugins/listing?' + new URLSearchParams({ selection: JSON.stringify({
            type: 'registryItem', kind: 'app', sourceId: 'builtin:compose-catalog', itemId: 'uptime-kuma',
            version: 'c8fcfc5cb405fae365adeaa89f5955916aa64118',
        }) }));
        await visible('store.app.listing.header').getByText('Uptime Kuma', { exact: true }).waitFor();
        await visible('store.app.listing:primary').click();

        step = 'open the mounted preparation form for the pinned App';
        await control('store.app.prepare.environmentName').fill(name);
        const domains = page.locator('input[data-testid^="store.app.prepare.domain."], [data-testid^="store.app.prepare.domain."] input')
            .filter({ visible: true });
        for (const [index, domain] of (await domains.all()).entries()) await domain.fill(`${name}-${index}.example.test`);
        step = 'open the exact Machine selector in the mounted preparation form';
        await prepare('machine').waitFor();
        await prepare('machine.trigger').or(prepare('machine')).first().click();
        step = 'select the exact enrolled disposable Machine';
        const candidate = prepare(`machine-machine-option:${machineId}`);
        await candidate.waitFor();
        assert.equal(await page.getByTestId(/^store\.app\.prepare\.machine-machine-option:/).filter({ visible: true }).count(), 1);
        await candidate.and(page.locator(':not([aria-disabled="true"])')).click();
        step = 'name the new owned Project in the preparation form';
        const project = control('store.app.prepare.project.newName');
        if (!await project.isVisible()) {
            await prepare('project').click();
            await page.getByText('New project', { exact: true }).filter({ visible: true }).first().click();
        }
        await project.fill(name);
        step = 'open the native review and verify the prepared name';
        await prepare('review').click();
        const prepared = prepare('prepared');
        await prepared.waitFor();
        assert((await prepared.innerText()).includes(name));
        await prepare('back').waitFor();

        retire = async () => {
            const row = await ownedEnvironment();
            if (!row) return;
            await page.setViewportSize({ width: 1440, height: 900 });
            await open(route(row));
            await menu.click();
            await visible('project-deployments.environment.menu.delete').click();
            const confirm = visible('project-deployments.disposition.confirm');
            await confirm.waitFor();
            const volumes = page.getByTestId(/^project-deployments\.disposition\.volume\..*\.delete$/).filter({ visible: true });
            for (const volume of await volumes.all()) {
                const id = await volume.getAttribute('data-testid');
                assert(id);
                await volume.click();
                const field = control(id.replace(/\.delete$/, '.confirmation'));
                const expected = await field.getAttribute('placeholder');
                assert(expected);
                await field.fill(expected);
            }
            await confirm.click();
            await page.waitForURL(url => url.searchParams.get('deploymentEnvironment') !== row.id, { timeout: 180_000 });
            assert.equal(await ownedEnvironment(), undefined);
        };
        step = 'confirm Apply and settle the native deploy receipt';
        const terminal = page.waitForResponse(async response => {
            const url = new URL(response.url());
            if (url.origin !== config.home || !url.pathname.startsWith('/v1/deployments/receipts/')
                || response.request().method() !== 'GET' || response.status() !== 200) return false;
            const parsed = DeploymentReceiptGetResultV1Schema.safeParse(await response.json().catch(() => null));
            return parsed.success && parsed.data.ok && parsed.data.deployment.operation === 'deploy'
                && parsed.data.deployment.settledAtMs != null;
        }, { timeout: 180_000 });
        void terminal.catch(() => {});
        void terminal.then(async response => {
            const parsed = DeploymentReceiptGetResultV1Schema.safeParse(await response.json().catch(() => null));
            if (parsed.success && parsed.data.ok) {
                const deployment = parsed.data.deployment;
                note({ result: 'native-deploy-settlement', environmentId: deployment.environmentId,
                    deploymentId: deployment.id, state: deployment.state, revision: deployment.revision });
            }
        }).catch(() => {});
        applyAttempted = true;
        await prepare('confirm').click();
        await menu.or(recover).first().waitFor({ timeout: 150_000 });
        if (await recover.isVisible()) {
            await recover.filter({ hasText: /open environment/i }).waitFor();
            await recover.click();
        }
        await menu.waitFor();
        const receipt = DeploymentReceiptGetResultV1Schema.parse(await (await terminal).json());
        assert(receipt.ok);
        assert.equal(receipt.deployment.state, 'succeeded');
        const row = await ownedEnvironment();
        assert(row);
        assert.equal(receipt.deployment.environmentId, row.id);

        const target = ['--machine-id', machineId];
        const read = async (includeBackupTarget?: true) => {
            const result = DeploymentActionOutputSchemasV1[getAction].parse(await invoke(getAction,
                { serverId: config.homeId, environmentId: row.id, ...(includeBackupTarget ? { includeBackupTarget } : {}) }));
            assert(result.ok);
            assert.equal(result.environment.projectSourceId, row.projectSourceId);
            assert.equal(result.environment.controllerMachineId, machineId);
            assert(result.environment.owner.kind === 'account' && result.environment.owner.accountId === accountId);
            return result;
        };
        step = 'read the exact native App and its allowed backup sources';
        const { environment } = await read();
        const defaults = DeploymentActionOutputSchemasV1[updateAction].parse(await invoke(updateAction, {
            serverId: config.homeId, mode: 'preview', defaultsFor: 'backups', environmentId: row.id,
            expectedRevision: environment.revision, contentArtifactId: environment.contentArtifactId,
            contentHeaderVersion: environment.contentHeaderVersion, contentBodyVersion: environment.contentBodyVersion,
        }, target));
        assert(defaults.ok);
        const source = defaults.backupSourceChoices?.find(item => item.kind === 'volume');
        assert(source, 'The deployed App must expose its real volume source');
        const repository = join(testDir, 'repository');
        await mkdir(repository);
        step = 'initialize the owned local repository through signed Configure';
        const binding = { purpose: 'backupDestination', configKey: 'destination', role: 'repositoryPassword' } as const;
        const configured = DeploymentBackupConfigureResultV1Schema.parse(await invoke(configureAction,
            DeploymentBackupConfigureInputV1Schema.parse({ serverId: config.homeId, environmentId: row.id,
                expectedRevision: environment.revision, intent: 'initializeAndSave', configuration: {
                    configRevision: 1, destinationRef: { pluginId: 'happier.backup.destinations', localId: 'local' },
                    occurrenceId: 'local', config: { path: repository }, credentialBindings: [binding], sources: [source],
                    ownership: { environmentId: row.id, prefix: '' }, retention: { kind: 'keep', last: 1 },
                }, backupBindings: [{ ...binding, source: { kind: 'secret', ref: credential.ref, resourceRevision: credential.revision } }],
            }), [...target, '--yes']));
        note({ configuration: configured.kind, ...(configured.kind === 'tested' ? { test: configured.test.kind } : {}) });
        assert(configured.kind === 'configured');
        assert.equal(configured.environmentId, row.id);
        step = 'read the exact signed Backup configuration and runtime target';
        const recorded = await read(true);
        assert(recorded.backupPolicy && recorded.backupTarget);
        assert.equal(recorded.environment.revision, configured.revision);
        assert.deepEqual(recorded.backupPolicy.sources, [source]);
        assert.equal(recorded.backupTarget.deploymentId, receipt.deployment.id);
        note({ result: 'signed-configuration-readback', environmentId: row.id, configRevision: recorded.backupTarget.configRevision });

        step = 'mount configured Backups in Store Installed before any repository reads';
        const collected: string[] = [];
        page.on('request', request => {
            const url = new URL(request.url());
            if (url.origin === config.home && [historyAction, inventoryAction].some(id => url.pathname.startsWith(`/v1/actions/${id}`))) {
                collected.push(url.pathname);
            }
        });
        await page.setViewportSize({ width: 390, height: 844 });
        await open('/plugins?view=installed');
        await visible('store.installed.search').waitFor();
        const backup = page.getByTestId(/^store\.installed\.section\.configuredBackup\.row\./).filter({ visible: true })
            .and(page.locator(`[data-testid$=":${row.id}"]`));
        await backup.waitFor();
        assert.deepEqual(collected, []);
        note({ result: 'configured-backup-present', installedRepositoryReads: collected.length });
        step = 'follow the exact Installed row to the native deployment settings URL';
        await backup.click();
        await page.waitForURL(url => url.pathname === `/deployments/${row.projectSourceId}`
            && url.searchParams.get('deploymentEnvironment') === row.id
            && url.searchParams.get('deploymentTab') === 'settings' && url.searchParams.get('deploymentSection') === 'backups');
        step = 'confirm the selected backup configuration is visible';
        await visible('project-deployments.environment.settings.backups.sources').waitFor();
        await visible('project-deployments.environment.settings.backups.destination').waitFor();
        if (config.deniedCheck) {
            step = 'confirm the exact Backup is available to its owner';
            const ownerInventory = DeploymentBackupInventoryResultV1Schema.parse(await invoke(inventoryAction, recorded.backupTarget, target));
            assert.equal(ownerInventory.environmentId, row.id);
            assert.equal(ownerInventory.configRevision, recorded.backupTarget.configRevision);
            const ownerBackupUrl = new URL(page.url());
            const visitorDir = join(testDir, 'visitor');
            await mkdir(visitorDir);
            let visitorAuth = await createTestAuth(config.home, { allowPlain: true });
            let visitorErased = false;
            const visitorContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
            try {
                step = 'sign in a separate disposable Account without access to the Backup';
                visitorAuth = await createTestAccountRecoveryAuth(config.home, visitorAuth);
                const visitorRecovery = formatRecoveryKey(visitorAuth.accountSigningSeed);
                await writeFile(join(visitorDir, 'recovery'), visitorRecovery, { mode: 0o600 });
                const profile = await fetch(new URL('/v1/account/profile', config.home), {
                    headers: { Authorization: `Bearer ${visitorAuth.token}` }, redirect: 'error',
                });
                assert.equal(profile.status, 200);
                const { id: visitorId } = await profile.json();
                assert(typeof visitorId === 'string');
                assert.notEqual(visitorId, accountId);
                const visitorCli = (args: string[], stdin?: string) => runCliJson({
                    testDir: visitorDir, cliHomeDir: join(visitorDir, 'cli'), serverUrl: config.home, webappUrl: config.app, env,
                    args: [...args, '--json'], stdin, label: randomUUID(), timeoutMs: null, acceptedExitCodes: [1],
                    launchOptions: { preferSourceEntrypoint: true },
                });
                const signedIn = await visitorCli(['auth', 'login', '--secrets-json-stdin'],
                    JSON.stringify({ v: 1, secrets: { recoveryKey: visitorRecovery } }));
                assert(signedIn.ok);
                step = 'read the signed typed refusal for the known owner Environment';
                const denied = await visitorCli(['actions', 'invoke', getAction, '--request-id', randomUUID(), '--input-json',
                    JSON.stringify({ serverId: config.homeId, environmentId: row.id })]);
                const data = record(denied.data);
                const outcome = record(record(data.execution).result ?? data.result ?? denied.data);
                const refusal = record(denied.error).code ?? outcome.error;
                note({ result: 'signed-other-account-read', ok: denied.ok && outcome.ok !== false, refusal });
                assert(!denied.ok || outcome.ok === false);
                assert(refusal === 'deployment_unavailable' || refusal === 'deployment_access_denied');

                step = 'observe the same refusal and available exit in the different Account browser';
                const visitorPage = await visitorContext.newPage();
                visitorPage.setDefaultTimeout(65_000);
                const visitorVisible = (id: string) => visitorPage.getByTestId(id).filter({ visible: true }).first();
                const openVisitor = (path: string) => {
                    const url = new URL(path, config.app);
                    url.searchParams.set('happier_hmr', '0');
                    return visitorPage.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
                };
                await openVisitor(`/?${new URLSearchParams({ server: config.home })}`);
                await visitorVisible('welcome-scan-existing-home').click({ timeout: 120_000 });
                const manual = visitorVisible('restore-open-manual');
                const input = visitorVisible('restore-manual-secret-input');
                await manual.or(input).first().waitFor();
                if (await manual.isVisible()) await manual.click();
                const visitorSigned = visitorPage.waitForResponse(response => reads(response, '/v1/account/profile', 200));
                void visitorSigned.catch(() => {});
                await fillSecretField(input, visitorRecovery, 'the recovery key');
                await visitorVisible('restore-manual-submit').click();
                await visitorSigned;
                await openVisitor('/settings/account');
                await visitorVisible('settings-account-id').getByText(visitorId, { exact: true }).waitFor();
                const visitorRepoRequests: string[] = [];
                visitorPage.on('request', request => {
                    const url = new URL(request.url());
                    if (url.origin === config.home && [historyAction, inventoryAction].some(id => url.pathname.startsWith(`/v1/actions/${id}`))) {
                        visitorRepoRequests.push(url.pathname);
                    }
                });
                await openVisitor('/plugins?view=installed');
                await visitorVisible('store.installed.search').waitFor();
                await openVisitor(ownerBackupUrl.pathname + ownerBackupUrl.search);
                const error = visitorVisible('project-deployments.sourceUnavailable')
                    .or(visitorVisible('project-deployments.environment.state').getByRole('button', { name: /retry/i })).first();
                await error.waitFor();
                assert.equal(await visitorPage.getByText(name, { exact: true }).filter({ visible: true }).count(), 0);
                assert.equal(await visitorVisible('project-deployments.environment.settings.backups.sources').count(), 0);
                await visitorPage.goBack();
                await visitorPage.waitForURL(url => url.pathname === '/plugins' && url.searchParams.get('view') === 'installed');
                await visitorVisible('store.installed.search').waitFor();
                assert.equal(await visitorPage.locator(`[data-testid$=":${row.id}"]`).filter({ visible: true }).count(), 0);
                assert.deepEqual(visitorRepoRequests, []);
                const ownerAfter = await read(true);
                assert.equal(ownerAfter.backupTarget?.configRevision, recorded.backupTarget.configRevision);
                note({ result: 'denied-backup-no-disclosure', refusal, nativeRefusal: true, backToInstalled: true,
                    visitorRepoReads: visitorRepoRequests.length, ownerConfigRevision: ownerAfter.backupTarget?.configRevision });
            } finally {
                await visitorContext.close().catch(() => cleanupFailures.push('close the visitor browser context'));
                try {
                    const headers = { Authorization: `Bearer ${visitorAuth.token}`, 'Content-Type': 'application/json' };
                    const erase = () => fetch(new URL(ACCOUNT_ERASURE_HTTP_PATH_V1, config.home), {
                        method: 'POST', headers, body: JSON.stringify({ confirmation: ACCOUNT_ERASURE_CONFIRMATION_V1 }), redirect: 'error',
                    });
                    let result = await erase();
                    if (result.status === 401 || result.status === 403) {
                        await result.body?.cancel();
                        visitorAuth = await createTestAccountRecoveryAuth(config.home, visitorAuth, 'ml-dsa-65');
                        headers.Authorization = `Bearer ${visitorAuth.token}`;
                        result = await erase();
                    }
                    const outcome = AccountErasureResponseV1Schema.parse(await result.json());
                    const former = await fetch(new URL('/v1/account/profile', config.home), { headers, redirect: 'error' });
                    note({ result: 'visitor-retirement', status: outcome.status, formerCredential: former.status });
                    assert.equal(result.status, 200);
                    assert.equal(former.status, 401);
                    visitorErased = outcome.status === 'deleted';
                    assert(visitorErased);
                } catch {
                    cleanupFailures.push('confirm terminal visitor erasure');
                }
                if (!visitorErased) retainFixture = true;
            }
            return;
        }
        if (config.offlineCheck) {
            const backToBackups = new URL(page.url());
            const daemonOptions = { testDir, happyHomeDir: cliHomeDir, requireMachineControlReady: true, env };
            const offline = visible('project-deployments.environment.offline');
            step = 'stop the exact disposable daemon and observe its native offline state';
            try {
                await daemon.stop();
                daemon = undefined;
                await offline.waitFor({ timeout: 180_000 });
                assert(await visible('project-deployments.environment.settings.backups.sources').isVisible());
                assert(await visible('project-deployments.environment.settings.backups.destination').isVisible());
                const offlineConfig = await read(true);
                assert.equal(offlineConfig.environment.id, row.id);
                assert.deepEqual(offlineConfig.backupPolicy?.sources, [source]);

                step = 'return to Installed while the exact Machine remains offline';
                const readsBeforeOfflineInstalled = collected.length;
                await page.goBack();
                await page.waitForURL(url => url.pathname === '/plugins' && url.searchParams.get('view') === 'installed');
                await visible('store.installed.search').waitFor();
                await backup.waitFor();
                const offlineInstalledRepositoryReads = collected.length - readsBeforeOfflineInstalled;
                assert.equal(offlineInstalledRepositoryReads, 0);
                await backup.click();
                await page.waitForURL(url => url.pathname === backToBackups.pathname
                    && url.searchParams.get('deploymentEnvironment') === row.id
                    && url.searchParams.get('deploymentSection') === 'backups');
                await offline.waitFor();
                note({ result: 'offline-configured-backup-retained', environmentId: row.id,
                    configRevision: recorded.backupTarget.configRevision, offlineInstalledRepositoryReads });
            } finally {
                if (!daemon) daemon = await startTestDaemon(daemonOptions);
            }
            step = 'verify the same native backup after restarting its own daemon';
            await open(backToBackups.pathname + backToBackups.search);
            await visible('project-deployments.environment.settings.backups.destination').waitFor();
            await offline.waitFor({ state: 'hidden' });
            const inventory = DeploymentBackupInventoryResultV1Schema.parse(await invoke(inventoryAction, recorded.backupTarget, target));
            assert.equal(inventory.environmentId, row.id);
            assert.equal(inventory.configRevision, recorded.backupTarget.configRevision);
            assert.deepEqual(inventory.snapshots, []);
            note({ result: 'configured-backup-reconnected', environmentId: row.id, snapshots: inventory.snapshots.length });
            return;
        }

        step = 'read the owned native repository inventory only after opening Backups';
        const inventory = DeploymentBackupInventoryResultV1Schema.parse(await invoke(inventoryAction, recorded.backupTarget, target));
        assert.equal(inventory.environmentId, row.id);
        assert.equal(inventory.configRevision, configured.configuration.configRevision);
        assert.deepEqual(inventory.snapshots, []);
        note({ result: 'native-backup-opened', snapshots: inventory.snapshots.length });

        step = 'start a native backup for the exact configured volume';
        const run = DeploymentBackupRunResultV1Schema.parse(await invoke(runAction, recorded.backupTarget, [...target, '--yes']));
        const manifest = run.manifests.find(item => item.sourceId === source.sourceId && item.kind === 'volume');
        assert(manifest);
        assert.equal(manifest.environmentId, row.id);
        assert.equal(manifest.configRevision, inventory.configRevision);
        const verificationInput = {
            ...recorded.backupTarget, backupOperationId: run.operationId, snapshotId: manifest.snapshot.snapshotId,
            level: 'manifestReadBack' as const,
        };
        step = 'verify the exact snapshot with an independent native operation';
        const verification = DeploymentBackupVerifyResultV1Schema.parse(await invoke(verifyAction, verificationInput, [...target, '--yes']));
        assert.equal(verification.environmentId, row.id);
        assert.equal(verification.backupOperationId, run.operationId);
        assert.equal(verification.snapshotId, manifest.snapshot.snapshotId);
        assert.notEqual(verification.operationId, run.operationId);
        if (config.restoreCheck || config.restoreSettlement) {
            const backToBackups = new URL(page.url());
            step = 'read the exact verified snapshot from signed inventory';
            const verifiedInventory = DeploymentBackupInventoryResultV1Schema.parse(await invoke(inventoryAction, recorded.backupTarget, target));
            const verified = verifiedInventory.snapshots.find(item => item.snapshot.snapshotId === manifest.snapshot.snapshotId);
            assert(verified?.verification.kind === 'verified');
            assert.equal(verified.verification.backupOperationId, run.operationId);
            assert.equal(verifiedInventory.configRevision, inventory.configRevision);
            note({ result: 'signed-verified-snapshot', snapshotId: manifest.snapshot.snapshotId, runOperationId: run.operationId });

            const restoreSection = 'project-deployments.environment.settings.backups.operations.restore';
            const restore = 'project-deployments.restore';
            const check = visible(`${restore}.check`);
            const refused = visible(`${restore}.refused`);
            const confirm = visible(`${restore}.confirm`);
            const modal = visible(`${restore}.modal`);
            const closeSheet = modal.getByTestId('modal-card-close').filter({ visible: true });
            const cancel = visible(`${restore}.cancel`).or(closeSheet).first();
            const offlineRepository = join(testDir, 'repository-offline');
            if (!config.restoreSettlement) {
                await rename(repository, offlineRepository);
                try {
                    step = 'observe the signed Restore Check result with the exact repository unavailable';
                    const { configRevision: _configRevision, ...restoreTarget } = recorded.backupTarget;
                    const input = DeploymentBackupRestorePrepareInputV1Schema.parse({ ...restoreTarget, mode: 'prepare',
                        source: { kind: 'repository', snapshotId: manifest.snapshot.snapshotId, backupOperationId: run.operationId },
                    });
                    const result = await cli(['actions', 'invoke', restoreAction, '--request-id', randomUUID(), ...target,
                        '--input-json', JSON.stringify(input), '--yes', '--json']);
                    const data = record(result.data);
                    const output = record(record(data.execution).result ?? data.result ?? result.data);
                    const rawCode = record(result.error).code ?? output.errorCode ?? output.error;
                    const code = typeof rawCode === 'string' && /^[a-z][a-z_0-9]{0,80}$/.test(rawCode) ? rawCode : undefined;
                    note({ result: 'signed-restore-check', ok: result.ok && output.ok !== false,
                        kind: output.kind === 'prepared' || output.kind === 'approval_request_created' ? output.kind : undefined, code });
                    assert.equal(result.ok && output.ok !== false, false);
                    assert.equal(code, 'backup_failed');
                } finally {
                    await rename(offlineRepository, repository);
                }

            }

            step = 'reopen exact native Backups and find Restore after backup history changes';
            await open(backToBackups.pathname + backToBackups.search);
            await visible(`project-deployments.environment.settings.backups.history.${run.operationId}`).waitFor();
            const openRestore = visible(restoreSection);
            await openRestore.waitFor();
            note({ result: 'native-restore-control', available: true });
            step = 'open the mounted Backups Restore choice sheet';
            await openRestore.click();
            await visible(restore).waitFor();
            note({ result: 'native-restore-sheet', available: true });
            await cancel.waitFor();
            note({ result: 'native-restore-opened', close: await closeSheet.isVisible(), wayOut: true });
            step = 'find the exact snapshot or a settled native inventory result';
            const choice = visible(`${restore}.choice.${manifest.snapshot.snapshotId}`);
            const choicesFailed = visible(`${restore}.choices.failed`);
            const choicesEmpty = visible(`${restore}.choices.empty`);
            await choice.or(choicesFailed).or(choicesEmpty).first().waitFor();
            note({ result: 'native-restore-choices', exact: await choice.isVisible(), failed: await choicesFailed.isVisible(),
                empty: await choicesEmpty.isVisible(), cancel: await cancel.isVisible() });
            assert(await cancel.isVisible(), 'Restore choices must keep a way out');
            assert(await choice.isVisible(), 'Native choices must include the exact verified snapshot');
            step = 'select the exact verified snapshot and reach Check';
            await choice.click();
            await check.waitFor();
            note({ result: 'native-snapshot-selected', snapshotId: manifest.snapshot.snapshotId, runOperationId: run.operationId });

            if (config.restoreSettlement) {
                step = 'prepare the exact verified snapshot on the disposable Environment';
                await check.click();
                await confirm.waitFor({ timeout: 180_000 });
                await cancel.waitFor();
                const before = await read(true);
                assert.equal(before.environment.id, row.id);
                assert.equal(before.environment.controllerMachineId, machineId);

                let failedRestoreNotice: string | null = null;
                if (config.restoreNotice) {
                    const scope = { serverId: config.homeId, machineId };
                    const beforeConfirm = Date.now();
                    const settled = page.getByTestId(/^project-deployments\.restore\.result\./).filter({ visible: true }).first();
                    const done = visible(`${restore}.done`);
                    step = 'interrupt only the owned repository after native Restore Check';
                    await rename(repository, offlineRepository);
                    try {
                        await confirm.click();
                        await settled.or(refused).or(visible('inbox.request.header')).first().waitFor({ timeout: 180_000 });
                        const resultId = await settled.isVisible() ? await settled.getAttribute('data-testid') : null;
                        const wayOut = await done.or(cancel).or(refused).first().isVisible();
                        note({ result: 'native-restore-failure', resultId, wayOut });
                        assert(wayOut);
                        assert.notEqual(resultId, `${restore}.result.restored`);
                    } finally {
                        await rename(offlineRepository, repository);
                    }
                    step = 'match the Restore failure to its exact signed operation';
                    const list = ActionOperationListV1ResponseSchema.parse(await invoke(ACTION_OPERATION_LIST_ACTION_ID_V1,
                        { ...scope, createdAtFromMs: beforeConfirm }, target));
                    const matches = list.items.filter(operation => operation.actionId === restoreAction);
                    assert.equal(matches.length, 1);
                    const failure = ActionOperationGetV1ResponseSchema.parse(await invoke(ACTION_OPERATION_GET_ACTION_ID_V1,
                        { ...scope, operationId: matches[0].operationId, environmentId: row.id, waitForTerminal: true }, target));
                    assert.equal(failure.kind, 'found');
                    assert.equal(failure.operation.scope.accountId, accountId);
                    assert.equal(failure.operation.scope.machineId, machineId);
                    assert.equal(failure.operation.actionId, restoreAction);
                    const terminal = readActionOperationTerminalResultV1(failure.operation);
                    assert(terminal);
                    const outcome = terminal.ok ? DeploymentBackupRestoreResultV1Schema.parse(terminal.result).kind : failure.operation.error?.errorCode;
                    note({ result: 'signed-native-restore-failure', operationId: failure.operation.operationId, outcome });
                    assert(outcome && outcome !== 'restored' && outcome !== 'prepared');
                    step = 'open the independently retained Restore failure in Inbox';
                    browserCensus?.setPhase('restore-inbox-failure');
                    await open('/inbox?view=updates');
                    const notice = page.getByTestId(/^inbox\.item\.notice:/).filter({
                        visible: true, hasText: `${name}: restore failed`,
                    }).first();
                    await notice.waitFor();
                    failedRestoreNotice = await notice.getAttribute('data-testid');
                    assert(failedRestoreNotice);
                    await notice.click();
                    await visible('inbox.notice.header').getByText(new RegExp(failure.operation.operationId)).waitFor();
                    await visible('inbox.notice.dismiss').waitFor();
                    note({ result: 'restore-failure-notice', noticeId: failedRestoreNotice });
                    step = 'return from the failed Inbox notice to the exact Backups';
                    browserCensus?.setPhase('restore-return-to-backups');
                    await open(backToBackups.pathname + backToBackups.search);
                    await openRestore.waitFor();
                    note({ result: 'backups-after-restore-failure' });
                    step = 'open Restore again from the same Backups';
                    await openRestore.click();
                    await visible(restore).waitFor();
                    await cancel.waitFor();
                    step = 'find the original snapshot after the repository reconnects';
                    await choice.or(choicesFailed).or(choicesEmpty).first().waitFor();
                    note({ result: 'native-reconnect-choices', exact: await choice.isVisible(),
                        failed: await choicesFailed.isVisible(), empty: await choicesEmpty.isVisible(), cancel: await cancel.isVisible() });
                    assert(await cancel.isVisible());
                    assert(await choice.isVisible(), 'Restore recovery must retain the original snapshot');
                    await choice.click();
                    step = 'check the original snapshot again after the repository reconnects';
                    await check.click();
                    await confirm.or(refused).first().waitFor();
                    await cancel.waitFor();
                    note({ result: 'native-reconnect-check', confirm: await confirm.isVisible(), refused: await refused.isVisible(), cancel: true });
                    assert(await confirm.isVisible(), 'Restore recovery must reach Confirm on the original snapshot');
                }

                step = 'confirm and wait for the real native Restore to settle';
                const createdAtFromMs = Date.now();
                await confirm.click();
                const settled = page.getByTestId(/^project-deployments\.restore\.result\./).filter({ visible: true }).first();
                const done = visible(`${restore}.done`);
                await settled.or(refused).or(visible('inbox.request.header')).first().waitFor({ timeout: 180_000 });
                const nativeResultId = await settled.getAttribute('data-testid').catch(() => null);
                note({ result: 'native-restore-settlement', nativeResultId, refused: await refused.isVisible(), wayOut: await done.or(cancel).first().isVisible() });
                assert(await done.or(cancel).first().isVisible());
                assert(nativeResultId);

                step = 'join the mounted result to its exact signed terminal operation';
                const scope = { serverId: config.homeId, machineId };
                const listed = ActionOperationListV1ResponseSchema.parse(await invoke(ACTION_OPERATION_LIST_ACTION_ID_V1,
                    { ...scope, createdAtFromMs }, target));
                const matches = listed.items.filter(operation => operation.actionId === restoreAction);
                assert.equal(matches.length, 1);
                const observed = ActionOperationGetV1ResponseSchema.parse(await invoke(ACTION_OPERATION_GET_ACTION_ID_V1,
                    { ...scope, operationId: matches[0].operationId, environmentId: row.id, waitForTerminal: true }, target));
                assert.equal(observed.kind, 'found');
                assert.equal(observed.operation.actionId, restoreAction);
                assert.equal(observed.operation.scope.accountId, accountId);
                assert.equal(observed.operation.scope.machineId, machineId);
                const terminal = readActionOperationTerminalResultV1(observed.operation);
                assert(terminal?.ok);
                const result = DeploymentBackupRestoreResultV1Schema.parse(terminal.result);
                assert.equal(nativeResultId, `${restore}.result.${result.kind}`);
                assert.equal(result.kind, 'restored');
                assert.equal(result.verified, true);
                await done.click();
                await openRestore.waitFor();
                const history = DeploymentBackupHistoryResultV1Schema.parse(await invoke(historyAction, recorded.backupTarget, target));
                assert.equal(history.lastSuccessfulBackup?.operationId, run.operationId);
                assert.equal(history.lastVerification?.operationId, verification.operationId);
                if (failedRestoreNotice) {
                    step = 'open the same native Restore notice after recovery';
                    browserCensus?.setPhase('restore-inbox-recovered');
                    await open('/inbox?view=updates');
                    const recovered = page.getByTestId(failedRestoreNotice).filter({
                        visible: true, hasText: `${name}: restore recovered`,
                    }).first();
                    await recovered.click();
                    await visible('inbox.notice.header').getByText(new RegExp(observed.operation.operationId)).waitFor();
                    await visible('inbox.notice.dismiss').waitFor();
                    await open(backToBackups.pathname + backToBackups.search);
                    await openRestore.waitFor();
                    restoredInboxNotice = true;
                    note({ result: 'same-restore-notice-recovered', noticeId: failedRestoreNotice });
                }
                note({ result: 'verified-restore-and-return', operationId: observed.operation.operationId, environmentId: row.id,
                    snapshotId: manifest.snapshot.snapshotId, preservedRun: run.operationId, preservedVerify: verification.operationId });
                return;
            }

            await rename(repository, offlineRepository);
            try {
                step = 'observe the completed native Restore Check on the same unavailable repository';
                await check.click();
                const settled = refused.or(confirm).or(visible('inbox.request.header')).or(visible('actions.confirmation-review.decision-approve')).first();
                await settled.waitFor({ timeout: 180_000 });
                note({ result: 'mounted-restore-check', refused: await refused.isVisible(), confirm: await confirm.isVisible(),
                    cancel: await cancel.isVisible() });
                assert(await cancel.isVisible(), 'Restore Check must keep a way out');
                assert(await refused.isVisible(), 'Unavailable repository must show the exact Restore refusal');
                assert.equal(await confirm.isVisible(), false);
            } finally {
                await rename(offlineRepository, repository);
            }

            step = 'retry the same Check after the repository reconnects and Cancel the prepared Restore';
            await check.click();
            await confirm.waitFor({ timeout: 180_000 });
            await cancel.click();
            await visible(restoreSection).waitFor();
            await confirm.waitFor({ state: 'hidden' });
            const history = DeploymentBackupHistoryResultV1Schema.parse(await invoke(historyAction, recorded.backupTarget, target));
            assert.equal(history.lastSuccessfulBackup?.operationId, run.operationId);
            assert.equal(history.lastVerification?.operationId, verification.operationId);
            note({ result: 'restore-review-refusal-and-recovery', snapshotId: manifest.snapshot.snapshotId,
                environmentId: row.id, confirmationCancelled: true });
            return;
        }

        step = 'read the exact completed Run and Verify operations from signed History';
        const history = DeploymentBackupHistoryResultV1Schema.parse(await invoke(historyAction, recorded.backupTarget, target));
        assert.equal(history.history.entries.find(item => item.operationId === run.operationId)?.action, 'backup');
        assert.equal(history.history.entries.find(item => item.operationId === verification.operationId)?.action, 'verify');
        assert.equal(history.lastSuccessfulBackup?.operationId, run.operationId);
        assert.equal(history.lastVerification?.operationId, verification.operationId);

        step = 'temporarily disconnect the disposable repository and capture a native Verify failure';
        const offlineRepository = join(testDir, 'repository-offline');
        await rename(repository, offlineRepository);
        try {
            await assert.rejects(() => invoke(verifyAction, verificationInput, [...target, '--yes']));
        } finally {
            await rename(offlineRepository, repository);
        }
        const readHistory = async () => DeploymentBackupHistoryResultV1Schema.parse(await invoke(historyAction, recorded.backupTarget, target));
        const failed = await readHistory();
        const failure = failed.lastVerification;
        assert(failure?.result === 'failed' && failure.code && failure.step);
        assert.equal(failure.backupOperationId, run.operationId);
        assert.equal(failure.snapshotId, manifest.snapshot.snapshotId);
        assert.equal(failed.lastSuccessfulBackup?.operationId, run.operationId);
        assert.equal(failed.history.entries.find(item => item.operationId === failure.operationId)?.state, 'failed');
        note({ result: 'typed-verification-failure', operationId: failure.operationId, code: failure.code, failureStep: failure.step });
        const backupPage = new URL(page.url());
        const noticeRow = (phase: 'failed' | 'recovered', check: 'verify' | 'prune') => page.getByTestId(/^inbox\.item\.notice:/)
            .filter({ visible: true, hasText: `${name}: backup ${check} ${phase}` }).first();
        const openNotice = async (phase: 'failed' | 'recovered', operationId: string, check: 'verify' | 'prune' = 'verify') => {
            await open('/inbox?view=updates');
            const notice = noticeRow(phase, check);
            await notice.waitFor();
            const key = await notice.getAttribute('data-testid');
            assert(key?.startsWith('inbox.item.notice:'));
            await notice.click();
            await visible('inbox.notice.header').getByText(new RegExp(operationId)).waitFor();
            await visible('inbox.notice.dismiss').waitFor();
            return key;
        };
        step = 'read the failed Verify Account notice in native Inbox Updates';
        const noticeKey = await openNotice('failed', failure.operationId);
        note({ result: 'native-open-verify-notice', noticeKey, failureOperationId: failure.operationId });

        step = 'run a new backup without clearing the separate Verify failure';
        const nextRun = DeploymentBackupRunResultV1Schema.parse(await invoke(runAction, recorded.backupTarget, [...target, '--yes']));
        const nextManifest = nextRun.manifests.find(item => item.sourceId === source.sourceId && item.kind === 'volume');
        assert(nextManifest);
        const afterRun = await readHistory();
        assert.equal(afterRun.lastSuccessfulBackup?.operationId, nextRun.operationId);
        assert.equal(afterRun.lastVerification?.operationId, failure.operationId);
        assert.equal(afterRun.lastVerification?.result, 'failed');
        step = 'confirm a different successful backup left the exact Verify notice open';
        assert.equal(await openNotice('failed', failure.operationId), noticeKey);

        step = 'repair the Verify result with the exact next snapshot, then reopen native Backups';
        const recovered = DeploymentBackupVerifyResultV1Schema.parse(await invoke(verifyAction, {
            ...verificationInput, backupOperationId: nextRun.operationId, snapshotId: nextManifest.snapshot.snapshotId,
        }, [...target, '--yes']));
        const afterVerify = await readHistory();
        assert.equal(afterVerify.lastVerification?.operationId, recovered.operationId);
        assert.equal(afterVerify.lastVerification?.result, 'verified');
        assert.equal(afterVerify.history.entries.find(item => item.operationId === failure.operationId)?.state, 'failed');
        step = 'reopen the same notice with recovered Verify evidence and return to native Backups';
        assert.equal(await openNotice('recovered', recovered.operationId), noticeKey);
        note({ result: 'native-recovered-verify-notice', noticeKey, verifyOperationId: recovered.operationId });
        await open(backupPage.pathname + backupPage.search);
        await visible('project-deployments.environment.settings.backups.sources').waitFor();
        await visible(`project-deployments.environment.settings.backups.history.${nextRun.operationId}`).waitFor();
        step = 'retain a separate signed Prune failure when the owned repository is unavailable';
        const pruneInput = DeploymentBackupPruneInputV1Schema.parse({
            ...recorded.backupTarget, retention: recorded.backupPolicy.retention,
        });
        const previousOperations = new Set(afterVerify.history.entries.map(item => item.operationId));
        await rename(repository, offlineRepository);
        try {
            await assert.rejects(() => invoke(pruneAction, pruneInput, [...target, '--yes']));
        } finally {
            await rename(offlineRepository, repository);
        }
        const afterPruneFailure = await readHistory();
        const pruneFailed = afterPruneFailure.history.entries.find(item =>
            !previousOperations.has(item.operationId) && item.action === 'prune' && item.state === 'failed');
        assert(pruneFailed);
        assert.equal(pruneFailed.code, 'backup_failed');
        note({ result: 'native-prune-refused', operationId: pruneFailed.operationId, code: pruneFailed.code, failureStep: pruneFailed.step });
        assert.equal(afterPruneFailure.lastVerification?.operationId, recovered.operationId);
        assert.equal(afterPruneFailure.lastSuccessfulBackup?.operationId, nextRun.operationId);
        step = 'read the independent Prune failure in native Inbox';
        const pruneNoticeKey = await openNotice('failed', pruneFailed.operationId, 'prune');
        assert.notEqual(pruneNoticeKey, noticeKey);
        step = 'remove only the old disposable snapshot through signed Prune';
        const prune = DeploymentBackupPruneResultV1Schema.parse(await invoke(pruneAction, pruneInput, [...target, '--yes']));
        assert.equal(prune.environmentId, row.id);
        assert.notEqual(manifest.snapshot.snapshotId, nextManifest.snapshot.snapshotId);
        assert.deepEqual(prune.forgottenSnapshotIds, [manifest.snapshot.snapshotId]);
        const afterPrune = await readHistory();
        const pruneSucceeded = afterPrune.history.entries.find(item =>
            !previousOperations.has(item.operationId) && item.action === 'prune' && item.state === 'succeeded');
        assert(pruneSucceeded);
        assert.notEqual(pruneSucceeded.operationId, pruneFailed.operationId);
        assert.equal(afterPrune.history.entries.find(item => item.operationId === pruneFailed.operationId)?.state, 'failed');
        await open(backupPage.pathname + backupPage.search);
        await visible('project-deployments.environment.settings.backups.sources').waitFor();
        step = 'reopen the same Prune notice after independent recovery';
        assert.equal(await openNotice('recovered', pruneSucceeded.operationId, 'prune'), pruneNoticeKey);
        await open(backupPage.pathname + backupPage.search);
        await visible('project-deployments.environment.settings.backups.sources').waitFor();
        await visible(`project-deployments.environment.settings.backups.history.${nextRun.operationId}`).waitFor();
        note({ result: 'prune-history-retained', pruneFailureId: pruneFailed.operationId,
            pruneSuccessId: pruneSucceeded.operationId, forgottenSnapshotCount: prune.forgottenSnapshotIds.length });
        note({ result: 'passed', environmentId: row.id, projectSourceId: row.projectSourceId, machineId,
            configRevision: inventory.configRevision, snapshotsBeforeRun: inventory.snapshots.length, installedRepositoryReads: 0,
            backupOperationId: run.operationId, verificationOperationId: verification.operationId,
            verifyFailureId: failure.operationId, nextBackupOperationId: nextRun.operationId, recoveredVerifyId: recovered.operationId });
    } catch (error) {
        console.error(JSON.stringify({ journey: 'store-configured-backup', result: 'failed', appSha: config.appSha,
            step, errorType: error instanceof Error ? error.name : 'unknown error',
            process: readLoggedCommandProcessOutcome(error) }));
        process.exitCode = 1;
    } finally {
        if (browserCensus) {
            try {
                const requests = await browserCensus.stop();
                note({ result: 'request-profile', restoredInboxNotice, cliOperations, requests });
            } catch (error) {
                note({ result: 'request-profile-failed', errorType: error instanceof Error ? error.name : 'unknown' });
            }
        }
        await cdp?.detach().catch(() => cleanupFailures.push('detach the browser request census'));
        if (applyAttempted) await retire?.().catch(() => cleanupFailures.push('retire the exact owned deployment and Environment'));
        await browser?.close().catch(() => cleanupFailures.push('close the Browser'));
        await daemon?.stop().catch(() => cleanupFailures.push('stop the disposable daemon'));
        let accountErased = !auth;
        if (auth) {
            try {
                const headers = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };
                const erase = () => fetch(new URL(ACCOUNT_ERASURE_HTTP_PATH_V1, config.home), {
                    method: 'POST', headers, body: JSON.stringify({ confirmation: ACCOUNT_ERASURE_CONFIRMATION_V1 }), redirect: 'error',
                });
                let result = await erase();
                if (result.status === 401 || result.status === 403) {
                    await result.body?.cancel();
                    auth = await createTestAccountRecoveryAuth(config.home, auth, 'ml-dsa-65');
                    headers.Authorization = `Bearer ${auth.token}`;
                    result = await erase();
                }
                assert.equal(result.status, 200);
                assert.equal((await fetch(new URL('/v1/account/profile', config.home), { headers, redirect: 'error' })).status, 401);
                const outcome = AccountErasureResponseV1Schema.parse(await result.json());
                accountErased = outcome.status === 'deleted';
                console.log(JSON.stringify({ transition: 'account-retirement', status: outcome.status, formerCredential: 401 }));
                if (!accountErased) cleanupFailures.push('confirm terminal Account erasure');
            } catch {
                cleanupFailures.push('erase or verify the disposable Account');
            }
        }
        if (accountErased && !retainFixture) {
            await rm(testDir, { recursive: true, force: true }).catch(() => cleanupFailures.push('remove the disposable CLI home'));
        } else {
            console.error(`Private fixture retained for cleanup at ${testDir}`);
        }
        for (const failure of cleanupFailures) console.error(`Configured Backup cleanup could not ${failure}`);
        if (cleanupFailures.length > 0) process.exitCode = 1;
    }
}

let config: ReturnType<typeof configuration> | undefined;
try {
    config = configuration();
} catch {
    console.error('Supply a QA bed URL, Home URL, Home ID and the observed full App SHA.');
    process.exitCode = 2;
}
if (config?.checkOnly) console.log('Configured Backup configuration valid. No live operations ran.');
if (config && !config.checkOnly) await replay(config);
