import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';
import { ACCOUNT_ERASURE_CONFIRMATION_V1, ACCOUNT_ERASURE_HTTP_PATH_V1 } from '@happier-dev/protocol/auth/accountErasure';
import { formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { MarketplaceIndexSourceSnapshotV1Schema } from '@happier-dev/protocol/marketplace';
import { DEFAULT_CURATED_MARKETPLACE_SOURCE_URL } from '@happier-dev/protocol/marketplace/marketplaceSourceRegistryV1';
import { HAPPIER_PICKS_SOURCE_ID } from '@happier-dev/protocol/registries';
import { OpenProjectInputV1Schema, OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { ProjectsListOutputV1Schema } from '@happier-dev/protocol/projects/projectListProjectionV1';
import { createTestAccountRecoveryAuth, createTestAuth, type TestSigningAuth } from '../auth';
import { startTestDaemon } from '../daemon/daemon';
import { fetchMachineIdentities } from '../machineIdentity';
import { runCliJson } from '../uiE2e/cliJson';
import { fillSecretField } from '../uiE2e/fillSecretField';

const { values } = parseArgs({ options: {
    'bed-url': { type: 'string' }, 'home-url': { type: 'string' }, 'home-id': { type: 'string' },
    'app-sha': { type: 'string' }, 'check-config': { type: 'boolean' },
} });
const app = new URL(values['bed-url'] ?? '').origin;
const home = new URL(values['home-url'] ?? '').origin;
const serverId = values['home-id'] ?? '';
const appSha = values['app-sha'] ?? '';
assert.match(serverId, /^srv_[A-Za-z0-9_-]+$/);
assert.match(appSha, /^[a-f0-9]{40}$/i);

const catalogUrl = DEFAULT_CURATED_MARKETPLACE_SOURCE_URL;
const label = 'QA repository suggestion';
const catalog = MarketplaceIndexSourceSnapshotV1Schema.parse({
    source: { id: HAPPIER_PICKS_SOURCE_ID, title: 'QA held Project editorial fixture', kind: 'curated', sourceUrl: catalogUrl },
    freshness: { state: 'fresh', fetchedAtMs: Date.now() }, entries: [], diagnostics: [], discovery: {
    items: [{ id: 'check-repository', title: label, reference: { type: 'registryItem', kind: 'app',
        sourceId: 'builtin:compose-catalog', itemId: 'uptime-kuma', version: 'c8fcfc5cb405fae365adeaa89f5955916aa64118' } }],
    categories: [], jobs: [], suggestions: [{ item: 'check-repository', because: { kind: 'repository', hostingKind: 'github' } }],
} });

async function replay() {
    process.umask(0o077);
    const root = await mkdtemp(join(tmpdir(), 'qa-store-project-suggestion-'));
    const cliHomeDir = join(root, 'cli');
    const checkout = join(root, 'checkout');
    const repository = `qa-store/fixture-${randomUUID().slice(0, 8)}`;
    const profilePath = '/v1/account/profile';
    const env: NodeJS.ProcessEnv = { ...process.env, HAPPIER_SERVER_URL: home, HAPPIER_WEBAPP_URL: app, HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1' };
    delete env.HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID;
    const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : {};
    const cli = (args: string[], stdin?: string) => runCliJson({
        testDir: root, cliHomeDir, serverUrl: home, webappUrl: app, env, args: [...args, '--json'], stdin,
        label: randomUUID(), timeoutMs: null, acceptedExitCodes: [1, 2], launchOptions: { preferSourceEntrypoint: true },
    });
    const note = (step: string, facts: Record<string, unknown> = {}) => console.log(JSON.stringify({ journey: 'store-project-suggestion', appSha, step, ...facts }));
    const action = async (id: string, input: unknown, approve = false): Promise<unknown> => {
        const reply = await cli(['actions', 'invoke', id, '--input-json', JSON.stringify(input),
            ...(id.startsWith('projects.') ? ['--server-id', serverId] : []), ...(id === 'projects.open' ? ['--wait'] : []),
            ...(approve ? ['--yes'] : [])]);
        const data = record(reply.data);
        const outcome = record(record(data.execution).result ?? data.result ?? data);
        if (!reply.ok) {
            const code = record(reply.error).code;
            note('Action refused', { id, code: typeof code === 'string' && /^[a-z][a-z0-9_]+$/.test(code) ? code : null });
        }
        assert(reply.ok && outcome.ok !== false);
        if (outcome.kind !== 'approval_request_created') return outcome;
        assert(approve && typeof outcome.artifactId === 'string');
        const { artifactId } = outcome;
        const request = record(record(await action('approval.request.get', { artifactId })).request);
        assert.equal(request.actionId, id);
        await action('approval.request.decide', { artifactId, decision: 'approve' });
        const settled = record(await action('approval.request.get', { artifactId }));
        const execution = record(record(settled.request).execution ?? settled.execution);
        assert.equal(execution.ok, true);
        return execution.result;
    };
    let auth: TestSigningAuth | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    let daemon: Awaited<ReturnType<typeof startTestDaemon>> | undefined;
    let step = 'create the signed disposable Account';
    try {
        const features = await fetch(new URL('/v1/features', home), { redirect: 'error' });
        assert.equal(features.status, 200);
        assert.equal((await features.json()).homeConnectionDescriptor?.homeServerIdentityId, serverId);
        auth = await createTestAuth(home, { allowPlain: true });
        const recovery = formatRecoveryKey(auth.accountSigningSeed);
        await writeFile(join(root, 'recovery'), recovery, { mode: 0o600 });
        step = 'obtain the Account recovery credential';
        auth = await createTestAccountRecoveryAuth(home, auth);
        step = 'verify the recovered Account profile';
        const profile = await fetch(new URL(profilePath, home), { headers: { Authorization: `Bearer ${auth.token}` }, redirect: 'error' });
        assert.equal(profile.status, 200);
        const accountId = (await profile.json()).id;
        assert.equal(typeof accountId, 'string');
        step = 'authenticate the CLI for signed Project actions';
        assert((await cli(['auth', 'login', '--secrets-json-stdin'], JSON.stringify({ v: 1, secrets: { recoveryKey: recovery } }))).ok);
        step = 'wait for enrolled daemon Machine control';
        daemon = await startTestDaemon({ testDir: root, happyHomeDir: cliHomeDir, requireMachineControlReady: true, env });
        const machines = await fetchMachineIdentities({ baseUrl: home, token: auth.token });
        assert.equal(machines.length, 1);
        const machineId = machines[0].id;

        step = 'attach the owned checkout and read its repository fact from signed Projects';
        await mkdir(checkout);
        const localGit = (args: string[]) => execFileSync('git', ['-C', checkout, ...args], { stdio: 'ignore' });
        localGit(['init', '--quiet']);
        localGit(['remote', 'add', 'origin', `https://github.com/${repository}.git`]);
        localGit(['-c', 'user.name=Store QA', '-c', 'user.email=store-qa@example.invalid', '-c', 'commit.gpgsign=false',
            '-c', 'core.hooksPath=/dev/null', 'commit', '--allow-empty', '--quiet', '-m', 'Fixture checkout']);
        const openRequest = OpenProjectInputV1Schema.parse({ serverId, machineId,
            source: { kind: 'folder', path: checkout }, materialization: { kind: 'attach' } });
        const opened = OpenProjectResultV1Schema.parse(await action('projects.open', openRequest, true));
        note('signed attach result', { kind: opened.kind });
        assert(opened.kind === 'opened');
        const workspaceId = opened.workspace.workspaceId;
        const projects = async () => ProjectsListOutputV1Schema.parse(await action('projects.list', { serverId, machineId, includeUnlisted: true }));
        const signed = (await projects()).items.find(row => row.rootPath === checkout && row.machineId === machineId);
        assert(signed?.forge?.kind === 'github' && signed.forge.repository === repository);
        note('signed producer', { project: signed.project, workspaceId, machineId });

        step = 'launch Chromium on the shared App';
        browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
        page.setDefaultTimeout(65_000);
        const visible = (id: string) => page.getByTestId(id).filter({ visible: true }).first();
        const open = (path: string) => {
            const url = new URL(path, app);
            url.searchParams.set('happier_hmr', '0');
            return page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
        };
        let catalogReads = 0;
        await page.route(catalogUrl, route => {
            catalogReads++;
            return route.fulfill({ json: catalog, headers: { 'Access-Control-Allow-Origin': '*' } });
        });
        step = 'load the shared App welcome route';
        await open(`/?${new URLSearchParams({ server: home })}`);
        step = 'open recovery from the welcome route';
        await visible('welcome-scan-existing-home').click({ timeout: 120_000 });
        step = 'open the manual recovery field';
        const manual = visible('restore-open-manual');
        const recoveryInput = visible('restore-manual-secret-input');
        await manual.or(recoveryInput).first().waitFor();
        if (await manual.isVisible()) await manual.click();
        step = 'submit recovery and verify the exact signed profile';
        await fillSecretField(recoveryInput, recovery, 'the recovery key');
        const profileRead = page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.origin === home && url.pathname === profilePath
                && response.request().method() === 'GET' && response.status() === 200;
        }, { timeout: 90_000 });
        void profileRead.catch(() => {});
        await visible('restore-manual-submit').click();
        await profileRead;
        step = 'verify the exact signed Account in native Settings';
        await open('/settings/account');
        await visible('settings-account-id').getByText(accountId, { exact: true }).waitFor();
        step = 'read the controlled editorial item in ordinary Discover';
        await open('/plugins?view=discover');
        const scopeChip = visible('store.projectScope');
        const shelf = page.getByTestId(/^store\.discover\.suggestions(?:\.|$)/).filter({ visible: true }).first();
        const suggestion = visible('store.discover.suggestions.check-repository.row');
        const editorialItem = page.getByText(label, { exact: true }).filter({ visible: true }).first();
        const discoverBoundaries = async () => ({
            path: new URL(page.url()).pathname,
            catalogReads,
            discoverVisible: await visible('store.discover').isVisible(),
            scopeVisible: await scopeChip.isVisible(),
            shelfVisible: await shelf.isVisible(),
            itemVisible: await editorialItem.isVisible(),
            unavailable: await visible('store.discover.unavailable').isVisible(),
            featuredVisible: await visible('store.discover.featured').isVisible(),
            directoryVisible: await visible('store.discover.directory').isVisible(),
            editorialTextVisible: await page.getByText(label, { exact: true }).filter({ visible: true }).first().isVisible(),
        });
        try {
            step = 'read the Project scope control in ordinary Discover';
            await scopeChip.waitFor();
        } finally {
            note('ordinary Discover boundaries', await discoverBoundaries());
        }
        await shelf.waitFor({ state: 'hidden' });
        step = 'open the mounted Store Project picker';
        await scopeChip.click();
        const choices = page.getByTestId(/^store\.projectPicker:store-projects:option:/).filter({ visible: true });
        const exactChoice = choices.and(page.locator(`[data-testid*="${signed.project.projectKey}"]`)).first();
        step = 'choose the exact signed checkout from the native Project picker';
        try {
            await exactChoice.click();
        } finally {
            note('Project picker boundaries', { pickerVisible: await visible('store.projectPicker').isVisible(),
                choiceCount: await choices.count(), exactChoice: await exactChoice.count() });
        }
        step = 'confirm the selected Project using the native Store route';
        await page.waitForURL(url => {
            const project = url.searchParams.get('project');
            return project !== null && JSON.parse(project).projectKey === signed.project.projectKey;
        });
        const projectUrl = `/plugins?${new URLSearchParams({ view: 'discover',
            project: new URL(page.url()).searchParams.get('project')! })}`;
        step = 'read the controlled editorial item beside the actual Project fact';
        try {
            await suggestion.getByText(label, { exact: true }).waitFor();
            await suggestion.getByText(repository, { exact: false }).waitFor();
            assert(catalogReads > 0);
        } finally {
            note('scoped Discover boundaries', { ...await discoverBoundaries(),
                scopeHint: (await scopeChip.textContent())?.trim().slice(0, 100),
                loadedProjectParam: new URL(page.url()).searchParams.has('project') });
        }
        step = 'clear the selected Project in the native picker';
        const allProjects = visible('store.projectPicker:store-projects:option:all');
        await scopeChip.click();
        await allProjects.click();
        try {
            await scopeChip.filter({ hasText: /All projects/i }).waitFor();
            await visible('store.discover.directory').waitFor();
            await shelf.waitFor({ state: 'hidden' });
        } finally {
            note('cleared Discover boundaries', { ...await discoverBoundaries(),
                scopeHint: (await scopeChip.textContent())?.trim().slice(0, 100),
                loadedProjectParam: new URL(page.url()).searchParams.has('project') });
        }

        step = 'choose the exact Project again and reopen its explained suggestion';
        await scopeChip.click();
        await exactChoice.click();
        await suggestion.getByText(repository, { exact: false }).waitFor();

        step = 'withdraw the accepted workspace and reopen that same Project scope';
        await action('projects.workspace.forget', { serverId, workspaceId }, true);
        assert(!(await projects()).items.some(row => row.rootPath === checkout));
        await scopeChip.filter({ hasText: /All projects/i }).waitFor();
        await shelf.waitFor({ state: 'hidden' });
        step = 'reopen the stale Project URL and confirm the way back';
        await open(projectUrl);
        await scopeChip.filter({ hasText: /All projects/i }).waitFor();
        await shelf.waitFor({ state: 'hidden' });
        await page.goBack({ waitUntil: 'domcontentloaded' });
        await scopeChip.waitFor();
        note('passed', { machineId, workspaceId, catalogReads });
    } catch (error) {
        const authStatus = error instanceof Error ? /^(?:Account (?:challenge|login) failed \((\d{3})\)|Failed to create test auth token \(status=(\d{3})\))$/.exec(error.message) : null;
        note('stopped', { phase: step, errorType: error instanceof Error ? error.name : 'unknown',
            ...(authStatus && { authStatus: Number(authStatus[1] ?? authStatus[2]) }) });
        process.exitCode = 1;
    } finally {
        const cleanup: [string, () => Promise<unknown>][] = [
            ['close Chromium', async () => browser?.close()], ['stop the disposable daemon', async () => daemon?.stop()],
        ];
        if (auth) cleanup.push(['erase the disposable Account', async () => {
            assert(auth);
            const headers = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };
            const erase = () => fetch(new URL(ACCOUNT_ERASURE_HTTP_PATH_V1, home), { method: 'POST', headers,
                body: JSON.stringify({ confirmation: ACCOUNT_ERASURE_CONFIRMATION_V1 }), redirect: 'error' });
            let result = await erase();
            if (result.status === 401 || result.status === 403) {
                await result.body?.cancel();
                auth = await createTestAccountRecoveryAuth(home, auth, 'ml-dsa-65');
                headers.Authorization = `Bearer ${auth.token}`;
                result = await erase();
            }
            assert.equal(result.status, 200);
            assert.equal((await fetch(new URL(profilePath, home), { headers, redirect: 'error' })).status, 401);
        }]);
        let cleaned = true;
        for (const [label, close] of cleanup) {
            try { await close(); note(label); } catch { cleaned = false; note('cleanup failed', { label }); }
        }
        if (cleaned) await rm(root, { recursive: true, force: true });
        else { note('private fixture retained', { root }); process.exitCode = 1; }
    }
}

if (values['check-config']) console.log(`Store held Project suggestion config OK for App ${appSha}`);
else await replay();
