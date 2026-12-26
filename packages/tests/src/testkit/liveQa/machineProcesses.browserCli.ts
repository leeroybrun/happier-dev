/**
 * Replay Machine Processes against a compatible shared App and Home.
 * Supply --bed-url, --home-url, --home-id and --app-sha. Use --frames
 * to capture both the Machine Overview and Processes pages. Use --board-widget
 * to exercise the separately mounted Using the most widget on a private Board.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';
import {
    ACCOUNT_ERASURE_CONFIRMATION_V1,
    ACCOUNT_ERASURE_HTTP_PATH_V1,
} from '@happier-dev/protocol/auth/accountErasure';
import { formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS } from '@happier-dev/protocol/actions/specs/machineTerminal';
import { MachineProcessesAnswerV1Schema } from '@happier-dev/protocol/machines/processes/machineProcessesV1';
import { WidgetInstanceActionInputSchemasV1, WidgetInstanceActionOutputSchemasV1 } from '@happier-dev/protocol/widgets/actionsV1';

import { createTestAccountRecoveryAuth, createTestAuth, type TestSigningAuth } from '../auth';
import { startTestDaemon } from '../daemon/daemon';
import { fetchMachineIdentities } from '../machineIdentity';
import { runCliJson } from '../uiE2e/cliJson';
import { fillSecretField } from '../uiE2e/fillSecretField';

const { values } = parseArgs({ options: {
    'bed-url': { type: 'string' }, 'home-url': { type: 'string' }, 'home-id': { type: 'string' },
    'app-sha': { type: 'string' }, frames: { type: 'string' }, 'check-config': { type: 'boolean' },
    'board-widget': { type: 'boolean' },
} });

function origin(value: string | undefined) {
    const url = new URL(value ?? '');
    assert.equal(url.href, url.origin + '/');
    assert(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)));
    return url.origin;
}

async function replay() {
    const app = origin(values['bed-url']);
    const home = origin(values['home-url']);
    const serverId = values['home-id'] ?? '';
    const appSha = values['app-sha'] ?? '';
    assert.match(serverId, /^srv_[A-Za-z0-9_-]+$/);
    assert.match(appSha, /^[a-f0-9]{40}$/i);
    if (values['check-config']) return;

    process.umask(0o077);
    const testDir = await mkdtemp(join(tmpdir(), 'happier-machine-processes-'));
    const cliHomeDir = join(testDir, 'cli');
    const env: NodeJS.ProcessEnv = { ...process.env, HAPPIER_SERVER_URL: home, HAPPIER_WEBAPP_URL: app,
        HAPPIER_E2E_PROVIDER_USE_CLI_SOURCE_ENTRYPOINT: '1' };
    delete env.HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID;
    let auth: TestSigningAuth | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    let daemon: Awaited<ReturnType<typeof startTestDaemon>> | undefined;
    let machineId: string | undefined;
    let terminalId: string | undefined;
    let step = 'create and sign in the disposable Account';
    const cli = (args: string[], stdin?: string) => runCliJson({
        testDir, cliHomeDir, serverUrl: home, webappUrl: app, env, args, stdin,
        label: randomUUID(), timeoutMs: null, launchOptions: { preferSourceEntrypoint: true },
    });
    const action = async (id: string, input: Record<string, unknown>, confirm = false) => {
        assert(machineId);
        const result = await cli(['actions', 'invoke', id, '--input-json',
            JSON.stringify({ ...input, serverId, machineId }), ...(confirm ? ['--yes'] : []), '--json']);
        assert(result.ok, `Signed ${id} refused`);
        return result.data;
    };
    const closeTerminal = async () => {
        assert(terminalId);
        const closed = MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS['machines.terminal.close'].parse(
            await action('machines.terminal.close', { terminalId }, true));
        assert(closed.ok);
        terminalId = undefined;
    };
    const census = async () => {
        const answer = MachineProcessesAnswerV1Schema.parse(await action('machines.processes.list', { scope: 'happier', view: 'owners' }));
        assert.equal(answer.machineId, machineId);
        assert.equal(answer.state, 'live');
        return answer;
    };

    try {
        const features = await fetch(new URL('/v1/features', home), { redirect: 'error' });
        assert.equal(features.status, 200);
        assert.equal((await features.json()).homeConnectionDescriptor?.homeServerIdentityId, serverId);
        auth = await createTestAccountRecoveryAuth(home, await createTestAuth(home, { allowPlain: true }));
        const recoveryKey = formatRecoveryKey(auth.accountSigningSeed);
        const signed = await cli(['auth', 'login', '--secrets-json-stdin', '--json'],
            JSON.stringify({ v: 1, secrets: { recoveryKey } }));
        assert(signed.ok);

        step = 'enroll the disposable Machine';
        daemon = await startTestDaemon({ testDir, happyHomeDir: cliHomeDir, requireMachineControlReady: true, env });
        const machines = await fetchMachineIdentities({ baseUrl: home, token: auth.token });
        assert.equal(machines.length, 1);
        machineId = machines[0].id;

        step = 'open a shell on the disposable Machine through signed CLI';
        const opened = MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS['machines.terminal.open'].parse(
            await action('machines.terminal.open', { terminalKey: `qa-process-${randomUUID()}`, cwd: testDir }, true));
        assert(opened.ok && !opened.reused);
        terminalId = opened.terminalId;

        step = 'match the exact terminal to the signed Processes census';
        const selected = (await census()).owners.find(row => row.owner.kind === 'terminal' && row.owner.terminalId === terminalId);
        assert(selected?.root && selected.state === 'running');
        const ownerKey = `o:${selected.rowId}`;

        step = 'recover the same Account in the Browser';
        browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
        page.setDefaultTimeout(65_000);
        const visible = (id: string) => page.getByTestId(id).filter({ visible: true }).first();
        const open = (path: string) => {
            const url = new URL(path, app);
            url.searchParams.set('happier_hmr', '0');
            return page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
        };
        await open(`/?${new URLSearchParams({ server: home })}`);
        await visible('welcome-scan-existing-home').click({ timeout: 120_000 });
        const manual = visible('restore-open-manual');
        const recovery = visible('restore-manual-secret-input');
        await manual.or(recovery).first().waitFor();
        if (await manual.isVisible()) await manual.click();
        await fillSecretField(recovery, recoveryKey, 'the recovery key');
        const signedProfile = page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.origin === home && url.pathname === '/v1/account/profile' && response.status() === 200;
        }, { timeout: 90_000 });
        void signedProfile.catch(() => {});
        await visible('restore-manual-submit').click();
        await signedProfile;

        const machinePath = `/machines/${encodeURIComponent(machineId)}`;
        const machineUrl = (tab: string) => `${machinePath}?${new URLSearchParams({ serverId, tab })}`;
        const rowId = `machine-processes-row-${ownerKey}`;
        const overview = visible('machine-using-the-most');
        const processes = visible('machine-processes');
        const sectionDoor = visible('machine-using-the-most-open');
        const back = visible('machine-page-back').or(page.getByRole('button', { name: 'Back', exact: true })
            .filter({ visible: true })).first();
        if (values.frames) await mkdir(values.frames, { recursive: true });
        const capture = async (surface: string, width: number, theme: string) => {
            if (!values.frames) return;
            await page.mouse.move(0, 0);
            await page.screenshot({ path: join(values.frames, `${surface}-${width}-${theme}.png`) });
        };

        if (values['board-widget']) {
            step = 'create a private Board from the recovered Account';
            const profile = await fetch(new URL('/v1/account/profile', home), {
                headers: { Authorization: `Bearer ${auth.token}` }, redirect: 'error',
            });
            assert.equal(profile.status, 200);
            const { id: accountId } = await profile.json();
            assert(typeof accountId === 'string' && accountId);
            await open('/settings/account');
            await visible('settings-account-id').getByText(accountId, { exact: true }).waitFor();
            await open('/boards');
            await visible('boards-index-empty:new').or(visible('boards-column:empty:new'))
                .or(visible('boards-column:new')).first().click();
            await page.waitForURL(/\/boards\/[\da-f-]{36}(?:\?|$)/i);
            const boardPath = new URL(page.url()).pathname;
            const boardId = boardPath.split('/').at(-1);
            assert(boardId);

            step = 'attach the dedicated widget through its signed Board Action';
            const addAction = 'widgets.item.add';
            const input = WidgetInstanceActionInputSchemasV1[addAction].parse({
                surface: { serverId, accountId, owner: { kind: 'workBoard', boardId } },
                instance: { v: 1, id: randomUUID(), definition: { kind: 'builtin', id: 'machine_top_consumers' },
                    bindings: { machine: { kind: 'value', value: { serverId, machineId } } } },
                size: 'full',
            });
            const added = await cli(['actions', 'invoke', addAction, '--input-json', JSON.stringify(input), '--yes', '--json']);
            const error = added.error;
            const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'unknown';
            assert(added.ok, `Signed widget add refused: ${code}`);
            const saved = WidgetInstanceActionOutputSchemasV1[addAction].parse(added.data);
            assert.deepEqual(saved.instance, input.instance);
            assert.equal(saved.ref.instanceId, input.instance.id);

            step = 'reopen the exact Board and compare the live Widget row with the signed census';
            const widget = visible(`board-widget:${saved.ref.instanceId}`);
            const ownedRow = widget.getByTestId(rowId).filter({ visible: true }).first();
            for (const [width, height] of [[1440, 900], [390, 844]]) {
                await page.setViewportSize({ width, height });
                for (const colorScheme of values.frames ? ['light', 'dark'] as const : ['light'] as const) {
                    await page.emulateMedia({ colorScheme });
                    await open(boardPath);
                    await ownedRow.waitFor();
                    await capture('machine-board-top-consumers', width, colorScheme);
                }
            }
            step = 'open the same native Processes owner from the Widget';
            await ownedRow.click();
            await processes.getByTestId(rowId).filter({ visible: true }).first().waitFor();
            const openedMachine = new URL(page.url());
            assert([machinePath, `/settings${machinePath}`].includes(openedMachine.pathname), 'Widget opened a different Machine');
            assert.equal(openedMachine.searchParams.get('tab'), 'processes');
            assert.equal(openedMachine.searchParams.get('sort'), 'memory');
            step = 'return to the same Board through browser history';
            assert(await page.evaluate(() => window.history.length > 1), 'Browser Back must be available after opening Processes');
            await page.goBack({ waitUntil: 'domcontentloaded' });
            await page.waitForURL(url => url.pathname === boardPath);
            await ownedRow.waitFor();
            console.log(JSON.stringify({ journey: 'machine-board-top-consumers', appSha,
                boardId, machineId, ownerRowId: selected.rowId, result: 'passed' }));
            return;
        }

        step = 'open the exact row from the process widget and capture both surfaces';
        let first = true;
        for (const [width, height] of [[1440, 900], [390, 844]]) {
            await page.setViewportSize({ width, height });
            const themes = values.frames ? ['light', 'dark'] as const : ['light'] as const;
            for (const colorScheme of themes) {
                await page.emulateMedia({ colorScheme });
                await open(machineUrl('overview'));
                const widgetRow = overview.getByTestId(rowId).filter({ visible: true }).first();
                await sectionDoor.scrollIntoViewIfNeeded();
                await widgetRow.waitFor();
                await capture('machine-overview', width, colorScheme);
                if (first) {
                    await widgetRow.click();
                    first = false;
                } else {
                    await sectionDoor.click();
                }
                const row = processes.getByTestId(rowId).filter({ visible: true }).first();
                await row.scrollIntoViewIfNeeded();
                await capture('machine-processes', width, colorScheme);
                const menu = visible(`machine-processes-menu-trigger-${ownerKey}`);
                await menu.click();
                await visible(`machine-processes-menu-${ownerKey}`).waitFor();
                await page.keyboard.press('Escape');
                await row.waitFor();
            }
        }

        step = 'find the phone Back control on Processes';
        await back.waitFor();
        step = 'close the exact owned terminal';
        const closedId = terminalId;
        await closeTerminal();
        const listed = MACHINE_TERMINAL_ACTION_OUTPUT_SCHEMAS['machines.terminal.list'].parse(
            await action('machines.terminal.list', {}));
        assert(listed?.ok);
        const terminal = listed.terminals.find(row => row.terminalId === closedId);
        assert(!terminal || terminal.ended, 'The same terminal is still running after close');

        step = 'observe exit in the live Processes tab';
        const selectedRow = processes.getByTestId(rowId).filter({ visible: true }).first();
        try {
            await selectedRow.waitFor({ state: 'hidden' });
        } catch (error) {
            const retained = (await census()).owners.find(row => row.rowId === selected.rowId);
            console.log(JSON.stringify({ retainedProcessOwner: retained?.state ?? 'absent', terminal: terminal?.ended ? 'ended' : 'absent' }));
            throw error;
        }
        step = 'verify Processes and Back remain after exit';
        await processes.waitFor();
        await back.waitFor();
        const afterExit = (await census()).owners.find(row => row.rowId === selected.rowId);
        assert(afterExit?.state !== 'running');
        console.log(JSON.stringify({ transition: 'processes-terminal-exit', appSha,
            ownerState: afterExit?.state ?? 'absent', terminalState: terminal?.ended ? 'ended' : 'absent' }));
        step = 'open the Machine Overview after exit';
        await open(machineUrl('overview'));
        await sectionDoor.waitFor();
        step = 'observe exit in the Machine Overview process widget';
        await overview.getByTestId(rowId).waitFor({ state: 'hidden' });
        await back.waitFor();
        assert(!(await census()).owners.some(row => row.rowId === selected.rowId && row.state === 'running'));
        console.log(JSON.stringify({ journey: 'machine-processes', appSha, machineId, ownerRowId: selected.rowId, result: 'passed' }));
    } catch (error) {
        console.error(`Machine Processes replay stopped at ${step}`, error instanceof Error ? error.message.split('\n')[0] : '');
        process.exitCode = 1;
    } finally {
        const failures: string[] = [];
        await browser?.close().catch(() => failures.push('close Browser'));
        if (terminalId) await closeTerminal().catch(() => failures.push('close owned terminal'));
        await daemon?.stop().catch(() => failures.push('stop owned daemon'));
        if (auth) {
            const headers = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };
            try {
                const erased = await fetch(new URL(ACCOUNT_ERASURE_HTTP_PATH_V1, home), { method: 'POST', headers,
                    body: JSON.stringify({ confirmation: ACCOUNT_ERASURE_CONFIRMATION_V1 }), redirect: 'error' });
                assert.equal(erased.status, 200);
                assert.equal((await fetch(new URL('/v1/account/profile', home), { headers, redirect: 'error' })).status, 401);
                console.log('Disposable Account erased and former credential refused.');
            } catch {
                failures.push('verify disposable Account erasure');
            }
        }
        await rm(testDir, { recursive: true, force: true }).catch(() => failures.push('remove owned scratch'));
        if (failures.length) {
            console.error(`Machine Processes cleanup still owed: ${failures.join(', ')}`);
            process.exitCode = 1;
        }
    }
}

await replay();
