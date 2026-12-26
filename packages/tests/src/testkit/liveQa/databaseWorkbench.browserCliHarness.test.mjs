// Workbench QA runs this after changing browser/CLI replay: node --conditions=happier-source --import ./packages/cli-common/registerSourceRuntime.mjs --test packages/tests/src/testkit/liveQa/databaseWorkbench.browserCliHarness.test.mjs
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { recordStackRuntimeServerActivation, writeStackRuntimeStateFile } from '../../../../../apps/stack/scripts/utils/stack/runtime_state.mjs';
import { attestDatabaseWorkbenchRuntime, createDatabaseWorkbenchAccountFixture, databaseWorkbenchConfiguration, readDatabaseWorkbenchDaemonCapture, retireDatabaseWorkbenchEnvironment, withDatabaseWorkbenchAccount } from './databaseWorkbench.browserCliHarness.mjs';

const stackName = 'dbw-replay-attestation';
const expected = 'a'.repeat(40);
const replacement = 'b'.repeat(40);
const homeId = 'srv_dbw_replay_attestation';
const asset = '/entry.bundle?platform=web';
const appSource = 'export const fixture = true;';
const sri = 'sha256-' + createHash('sha256').update(appSource).digest('base64');

async function writeCapture(baseDir, component, revision, source) {
    const bundle = join(baseDir, 'bundle-' + component + '-' + revision[0]);
    const runtimeDir = join(bundle, 'apps', component);
    const entrypoint = join(runtimeDir, 'sources', 'main.mjs');
    const record = {
        identity: component + '-' + revision[0],
        entrypoint,
        cliDir: runtimeDir,
        serverDir: runtimeDir,
        // This capture only imports Node builtins, so its retained package inventory is empty.
        runtimeDependencyClosure: { captured: true, packageFiles: [] },
        sourceCapture: { inputIdentity: revision[0].repeat(64), capturedAt: new Date().toISOString(), revision },
    };
    await mkdir(dirname(entrypoint), { recursive: true });
    await writeFile(entrypoint, source);
    await writeFile(join(bundle, 'source-bundle.json'), JSON.stringify(record));
    await mkdir(join(baseDir, 'source-runtime'), { recursive: true });
    await writeFile(join(baseDir, 'source-runtime', 'selected-' + component + '.json'), JSON.stringify({ entrypoint }));
    return record;
}

test('replay rejects a healthy same-route Home replacement before enrolling an Account', { skip: process.platform !== 'linux' }, async t => {
    const storage = await mkdtemp(join(tmpdir(), 'dbw-replay-attestation-'));
    const previousStorage = process.env.HAPPIER_STACK_STORAGE_DIR;
    process.env.HAPPIER_STACK_STORAGE_DIR = storage;
    const baseDir = join(storage, stackName);
    const envPath = join(baseDir, 'env');
    const statePath = join(baseDir, 'stack.runtime.json');
    const enrollmentLog = join(storage, 'enrollment');
    const signers = join(storage, 'dbw-qa-signers');
    let child;
    async function stopHome() {
        if (!child || child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, 'exit');
        child.kill();
        await exited;
    }
    t.after(async () => {
        await stopHome();
        if (previousStorage === undefined) delete process.env.HAPPIER_STACK_STORAGE_DIR;
        else process.env.HAPPIER_STACK_STORAGE_DIR = previousStorage;
        await rm(storage, { recursive: true, force: true });
    });
    let port = 0;
    async function startHome(revision) {
        const bundle = await writeCapture(baseDir, 'server', revision, `
            import { appendFileSync, existsSync, readdirSync } from 'node:fs';
            import { createServer } from 'node:http';
            import { join } from 'node:path';
            const server = createServer((request, response) => {
                if (request.url === '/') response.end('<script src="${asset}"></script>');
                else if (request.url === ${JSON.stringify(asset)}) response.end(${JSON.stringify(appSource)});
                else if (request.url === '/health' || request.url === '/healthz') response.end(${JSON.stringify(revision)});
                else if (request.url === '/v1/features') response.end(${JSON.stringify(JSON.stringify({ capabilities: {
                    serverIdentity: { serverIdentityId: homeId },
                } }))});
                else {
                    if (request.method === 'POST') {
                        const signers = ${JSON.stringify(signers)};
                        const retained = existsSync(signers) && readdirSync(signers).some(signer =>
                            existsSync(join(signers, signer, 'recovery.json')));
                        appendFileSync(${JSON.stringify(enrollmentLog)}, request.url + ':' + retained + '\\n');
                        if (request.url === '/v1/auth/challenge') {
                            response.setHeader('content-type', 'application/json');
                            response.end(JSON.stringify({
                                challengeId: 'workbench-fixture', nonce: 'fixture-nonce',
                                issuedAt: '2026-12-22T00:00:00.000Z', expiresAt: '2026-12-22T00:01:00.000Z',
                                audience: { origin: 'http://' + request.headers.host },
                            }));
                            return;
                        }
                    }
                    response.writeHead(502);
                    response.end('{}');
                }
            });
            server.listen(Number(process.argv[2]), '127.0.0.1', () => process.send(server.address().port));
        `);
        const env = { ...process.env, HAPPIER_STACK_STACK: stackName, HAPPIER_STACK_ENV_FILE: envPath };
        delete env.HAPPIER_STACK_PROCESS_KIND;
        child = fork(bundle.entrypoint, [String(port)], {
            cwd: bundle.serverDir,
            env,
            execArgv: [],
        });
        [port] = await once(child, 'message');
        const origin = 'http://127.0.0.1:' + port;
        await writeFile(envPath, 'HAPPIER_STACK_SERVER_PORT=' + port + '\nHAPPIER_CANONICAL_SERVER_URL=' + origin + '\n');
        await writeStackRuntimeStateFile(statePath, { stackName, script: 'dev.mjs', ownerPid: child.pid, ports: { server: port } });
        await recordStackRuntimeServerActivation(statePath, { listenerPid: child.pid, wrapperPid: child.pid, stablePort: port });
        return { origin, bundle };
    }

    const { origin, bundle } = await startHome(expected);
    const daemon = join(storage, 'daemon');
    await writeCapture(daemon, 'daemon', expected, 'export {};');
    const savedStackInfo = join(storage, 'stack-info.json');
    await writeFile(savedStackInfo, JSON.stringify({
        urls: { canonicalServerUrl: origin },
        runtime: {
            sourceRuntimeIdentities: { server: { loaded: bundle.identity, selected: bundle.identity } },
            sourceReload: { status: 'ready', sourceCaptures: { server: bundle.sourceCapture } },
        },
    }));
    const config = { app: origin, home: origin, values: {
        'home-stack': stackName,
        'home-stack-info': savedStackInfo,
        'home-id': homeId,
        'loaded-sha': expected,
        'daemon-stack': daemon,
        'app-asset': asset,
        'app-asset-sri': sri,
    } };
    assert.equal(await attestDatabaseWorkbenchRuntime(config), homeId);
    await t.test('retains present-user recovery before an uncertain Workbench enrolment', async () => {
        await assert.rejects(withDatabaseWorkbenchAccount(config, () => assert.fail('Unexpected replay')),
            /Failed to create test auth token \(status=502\)/);
        assert.equal(await readFile(enrollmentLog, 'utf8'), '/v1/auth/challenge:true\n/v1/auth:true\n',
            'recovery custody must already exist when Home receives Account provisioning');
        const [signer, ...others] = await readdir(signers);
        assert.ok(signer, 'uncertain provisioning must preserve the fixture signer directory');
        assert.deepEqual(others, []);
        const locator = join(signers, signer, 'recovery.json');
        assert.equal((await stat(locator)).mode & 0o077, 0, 'only the fixture owner may read recovery custody');
        const held = JSON.parse(await readFile(locator, 'utf8'));
        assert.ok(held.home === origin && typeof held.recoveryKey === 'string' && !held.accountId,
            'recovery custody remembers the exact Home without claiming an unconfirmed Account');
    });
    await assert.rejects(attestDatabaseWorkbenchRuntime({
        ...config, values: { ...config.values, 'app-asset-sri': 'sha256-' + 'A'.repeat(43) + '=' },
    }), /App entry script content mismatch/);

    await t.test('rejects a missing hashed App script before enrolling an Account', async assetTest => {
        const hashedAsset = '/entry-' + 'c'.repeat(32) + '.js';
        let assetStatus = 404;
        let assetRequests = 0;
        const app = createServer((request, response) => {
            if (request.url === '/') {
                response.end(`<script src="${hashedAsset}"></script>`);
            } else if (request.url === hashedAsset) {
                assetRequests += 1;
                response.writeHead(assetStatus);
                response.end(assetStatus === 200 ? appSource : 'missing');
            } else {
                response.writeHead(404);
                response.end();
            }
        });
        app.listen(0, '127.0.0.1');
        assetTest.after(() => new Promise(resolve => app.close(resolve)));
        await once(app, 'listening');
        const hashedConfig = {
            ...config,
            app: 'http://127.0.0.1:' + app.address().port,
            values: { ...config.values, 'app-asset': hashedAsset, 'app-asset-sri': undefined },
        };

        await writeFile(enrollmentLog, '');
        await assert.rejects(withDatabaseWorkbenchAccount(hashedConfig, () => assert.fail('Unexpected replay')),
            /Expected the attached App entry script/);
        assert.equal(assetRequests, 1);
        assert.equal(await readFile(enrollmentLog, 'utf8'), '');

        assetStatus = 200;
        assert.equal(await attestDatabaseWorkbenchRuntime(hashedConfig), homeId);
        assert.equal(assetRequests, 2);
    });

    await stopHome();
    assert.equal((await startHome(replacement)).origin, origin);
    assert.equal(await (await fetch(origin + '/health')).text(), replacement);
    assert.equal((await (await fetch(origin + '/v1/features')).json()).capabilities.serverIdentity.serverIdentityId, homeId);
    await writeFile(enrollmentLog, '');
    await assert.rejects(withDatabaseWorkbenchAccount(config, () => assert.fail('Unexpected replay')), /Home loaded source mismatch/);
    // A selected capture can also outlive its listener. The live process must match it.
    await writeFile(join(baseDir, 'source-runtime', 'selected-server.json'), JSON.stringify({ entrypoint: bundle.entrypoint }));
    await assert.rejects(withDatabaseWorkbenchAccount(config, () => assert.fail('Unexpected replay')), /Home loaded source mismatch/);
    assert.equal(await readFile(enrollmentLog, 'utf8'), '');
});


test('attests separately observed DBW sources without accepting a mismatched App, Home or daemon', async t => {
    const daemon = await mkdtemp(join(tmpdir(), 'dbw-replay-mixed-daemon-'));
    t.after(() => rm(daemon, { recursive: true, force: true }));
    const appRevision = 'c'.repeat(40);
    const daemonCapture = await writeCapture(daemon, 'daemon', replacement, 'export {};');
    let enrollments = 0;
    async function listen(handler) {
        const server = createServer(handler);
        t.after(() => new Promise(resolve => server.close(resolve)));
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        return 'http://127.0.0.1:' + server.address().port;
    }
    const app = await listen((request, response) => {
        if (request.url === '/') response.end(`<script src="${asset}"></script>`);
        else if (request.url === asset) response.end(appSource);
        else response.writeHead(404).end();
    });
    const home = await listen((request, response) => {
        if (request.url === '/health') response.end();
        else if (request.url === '/v1/features') response.end(JSON.stringify({ capabilities: { serverIdentity: { serverIdentityId: homeId } } }));
        else {
            if (request.method === 'POST') enrollments += 1;
            response.writeHead(409).end('{}');
        }
    });
    const observation = { operation: 'paired-home-loaded', label: 'dbw-mixed', app, home, homeId,
        source: expected, homeBundle: 'a'.repeat(16), ownedListenerPid: process.pid };
    const args = [
        `--bed-url=${app.replace('http:', 'https:')}`,
        `--home-url=${home.replace('http:', 'https:')}`,
        `--home-id=${homeId}`, '--home-stack=app-seat-dbw-mixed', `--daemon-stack=${daemon}`,
        `--app-asset=${asset}`, `--app-asset-sri=${sri}`, `--loaded-sha=${appRevision}`,
        `--home-observation=${JSON.stringify(observation)}`,
    ];
    const { values } = databaseWorkbenchConfiguration({}, [...args, `--home-loaded-sha=${expected}`, `--daemon-loaded-sha=${replacement}`]);
    const mixed = { app, home, values };
    const legacy = { app, home, values: databaseWorkbenchConfiguration({}, args).values };
    assert.equal(await attestDatabaseWorkbenchRuntime(mixed), homeId);
    assert.equal((await readDatabaseWorkbenchDaemonCapture(values)).entrypoint, daemonCapture.entrypoint);
    await assert.rejects(attestDatabaseWorkbenchRuntime(legacy), /Observed Home source mismatch/);
    await assert.rejects(withDatabaseWorkbenchAccount(legacy, () => assert.fail('Unexpected replay')), /Daemon selected source mismatch/);
    await assert.rejects(attestDatabaseWorkbenchRuntime({
        ...mixed, values: { ...values, 'app-asset-sri': 'sha256-' + 'A'.repeat(43) + '=' },
    }), /App entry script content mismatch/);
    await assert.rejects(withDatabaseWorkbenchAccount({
        ...mixed, values: { ...values, 'home-observation': JSON.stringify({ ...observation, app: home }) },
    }, () => assert.fail('Unexpected replay')), /Observed App route mismatch/);
    assert.equal(enrollments, 0);
});

test('failed signed retirement retains the fixture signer after worker scratch cleanup', async t => {
    const root = await mkdtemp(join(tmpdir(), 'dbw-retirement-'));
    const scratch = join(root, 'job');
    const storage = join(root, 'stack-storage');
    await mkdir(scratch);
    t.after(() => rm(root, { force: true, recursive: true }));
    for (const [key, value] of Object.entries({ TMPDIR: scratch, TMP: scratch, TEMP: scratch, HAPPIER_STACK_STORAGE_DIR: storage })) {
        const previous = process.env[key];
        process.env[key] = value;
        t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    }
    const log = t.mock.method(console, 'error', () => {});
    const accountId = 'disposable-account';
    const environmentId = 'disposable-environment';
    const sourceId = 'disposable-source';
    const linkId = 'disposable-link';
    const machineId = 'disposable-machine';
    const failure = new Error('native teardown unavailable');
    const action = async id => {
        if (id === 'deployments.environments.get') return { environment: { id: environmentId, projectSourceId: sourceId,
            createdByAccountId: accountId, runtimeTargetLinkId: linkId, controllerMachineId: machineId } };
        assert.equal(id, 'deployments.teardown');
        throw failure;
    };
    const fixture = await createDatabaseWorkbenchAccountFixture();
    const signer = join(fixture.cliHome, 'access.key');
    await mkdir(fixture.cliHome, { recursive: true, mode: 0o700 });
    await writeFile(signer, 'disposable signer', { mode: 0o600 });
    await assert.rejects(retireDatabaseWorkbenchEnvironment({ ...fixture, action, accountId, homeId, signed: { machineId } },
        { environmentId, sourceId, linkId }), error => error === failure);
    let erasures = 0;
    const retireAccount = async () => { erasures += 1; };
    assert.equal(await fixture.finish({ accountId, retireAccount }), false);
    assert.equal(erasures, 0);
    const clean = await createDatabaseWorkbenchAccountFixture();
    assert.equal(await clean.finish({ accountId, retireAccount }), true);
    assert.equal(erasures, 1);
    await assert.rejects(readFile(clean.cliHome), { code: 'ENOENT' });
    const browserError = await createDatabaseWorkbenchAccountFixture();
    const retiredSigner = join(browserError.cliHome, 'access.key');
    await writeFile(retiredSigner, 'erased disposable signer', { mode: 0o600 });
    browserError.cleanupFailures.push('close disposable browser');
    assert.equal(await browserError.finish({ accountId, retireAccount }), false);
    assert.equal(erasures, 2);
    await assert.rejects(readFile(retiredSigner), { code: 'ENOENT' });
    assert.ok(log.mock.calls.some(({ arguments: args }) => args.includes('close disposable browser')));
    assert.ok(log.mock.calls.every(({ arguments: args }) => !args.includes(browserError.cliHome)));
    await rm(scratch, { recursive: true });
    assert.equal(await readFile(signer, 'utf8'), 'disposable signer');
    assert.ok(log.mock.calls.some(({ arguments: args }) => args.includes(accountId) && args.includes(fixture.cliHome)));
});
