// @happier-test-preparation source
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

import { prepareSourcePluginUiInventory } from '../../stack/scripts/build/build_source_web_ui.mjs';
import { withPatchedProcessEnv } from '../../stack/scripts/testkit/core/env_scope.mjs';
import { createTempFixture } from '../../stack/scripts/testkit/core/temp_fixture.mjs';
import { inspectMetroInstalledDependencies } from './inspectMetroInstalledDependencies.mjs';

const require = createRequire(import.meta.url);
const uiRoot = dirname(import.meta.dirname);
const workspaceRoot = join(uiRoot, '../..');
const Metro = require('metro/private/Server').default;
const run = promisify(execFile);

async function buildDesignArtifact(fixture) {
    // Load the authored manifest with the source runner. Keep its TS hooks out
    // of Metro and Expo's separate Node host, as in a real source export.
    const bundlePath = fixture.path('studio.json');
    await run(process.execPath, [
        '--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs',
        '--input-type=module', '-e', `
            import assert from 'node:assert/strict';
            import { readFile, writeFile } from 'node:fs/promises';
            import { join } from 'node:path';
            import { PLUGIN_MANIFEST } from './packages/plugins/design/src/manifest.ts';
            import { DESIGN_STUDIO_ID } from './packages/plugins/design/src/ui/designPage.ts';
            import { createPricingWork } from './packages/plugins/design/src/testkit/pricingWork.ts';
            import { createSurfaceContextFixture } from './packages/plugin-sdk/src/ui/surfaceContext.fixture.ts';
            import { ArtifactDocumentV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
            import { buildUniversalPluginUiArtifacts } from './packages/plugin-sdk/src/ui/build/buildUniversalUiArtifacts.ts';
            import { createHostedWebAssetNativePolicyTableV1, deriveGeneratedHostedWebAssetPolicyV1 } from '@happier-dev/protocol/plugins/ui';
            const [manifestPath, outputDir, bundlePath, workPath] = process.argv.slice(1);
            await writeFile(manifestPath, JSON.stringify(PLUGIN_MANIFEST));
            const { artifactsRoot, manifest } = await buildUniversalPluginUiArtifacts('./packages/plugins/design', manifestPath, {
                outputDir, exportConditions: ['happier-source', 'import', 'default'],
            });
            const studio = manifest.entries.find(entry => entry.artifactId === 'design-page' && entry.tier === 'hostedWeb');
            assert.ok(studio);
            const policy = deriveGeneratedHostedWebAssetPolicyV1(studio);
            assert.ok(policy);
            const result = createHostedWebAssetNativePolicyTableV1({ ...policy, requestPath: '/' });
            assert.ok(result.ok);
            const routes = new Map(result.table.routes.flatMap(({ outcome }) => outcome.kind === 'content'
                ? [[outcome.resourceId, outcome.contentType.split(';', 1)[0].trim()]] : []));
            const files = Object.fromEntries(await Promise.all(result.resourceBindings.map(async ({ relativePath, resourceId }) => [
                relativePath.slice(policy.assetRootId.length + 1), {
                    mime: routes.get(resourceId),
                    contentBase64: (await readFile(join(artifactsRoot, relativePath))).toString('base64'),
                },
            ])));
            await writeFile(bundlePath, JSON.stringify({
                v: 1, entrypoint: policy.entryPath.slice(policy.assetRootId.length + 1), files,
            }));
            const work = createPricingWork();
            const authorPlugin = { id: PLUGIN_MANIFEST.id, version: PLUGIN_MANIFEST.version };
            const destination = { pluginId: authorPlugin.id, localId: DESIGN_STUDIO_ID };
            const surface = createSurfaceContextFixture({
                mount: { kind: 'destination', container: 'appPage', destination },
                target: { kind: 'app' },
                accountScope: { serverId: 'home', accountId: 'owner' },
                targetedContributions: undefined,
            });
            const body = JSON.stringify(work);
            const artifact = ArtifactDocumentV1Schema.parse({
                artifactId: 'pricing-work',
                header: { kind: work.kind, title: 'Pricing page refresh' },
                ownerAccountId: 'owner', access: 'view', publicAudience: 'none', body,
                storedSizeBytes: Buffer.byteLength(body),
                revision: { headerVersion: 1, bodyVersion: 1 }, seq: 1, createdAt: 1, updatedAt: 1,
            });
            await writeFile(workPath, JSON.stringify({ authorPlugin, surface, artifact }));
        `, fixture.path('design.json'), fixture.path('artifacts'), bundlePath, fixture.path('work.json'),
    ], { cwd: workspaceRoot });
    return readFile(bundlePath);
}

async function createMetro(t, fixture, { inventoryPath } = {}) {
    // The standalone guest checks the narrow graph. The App imports optional
    // source packages as well and uses Expo's normal workspace roots.
    const expoEntry = inventoryPath !== undefined;
    withPatchedProcessEnv(t, {
        CI: '1',
        HAPPIER_UI_METRO_NARROW_WATCH_FOLDERS: expoEntry ? null : '1',
        EXPO_NO_METRO_WORKSPACE_ROOT: expoEntry ? null : '1',
        HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY: inventoryPath,
    });
    delete require.cache[require.resolve('../metro.config.js')];
    let metro;
    let config;
    let bundleOptions;
    if (expoEntry) {
        const expo = createRequire(require.resolve('expo/package.json'));
        const cli = createRequire(expo.resolve('@expo/cli/package.json'));
        const { getConfig } = cli('@expo/config');
        const { loadMetroConfigAsync } = cli('./build/src/start/server/metro/instantiateMetro.js');
        const { getMetroDirectBundleOptionsForExpoConfig } = cli('./build/src/start/server/middleware/metroOptions.js');
        const { exp } = getConfig(uiRoot, { skipSDKVersionRequirement: true });
        ({ config } = await loadMetroConfigAsync(uiRoot, { maxWorkers: 2 }, {
            exp, isExporting: false, getMetroBundler: () => metro.getBundler().getBundler(),
        }));
        bundleOptions = getMetroDirectBundleOptionsForExpoConfig(uiRoot, exp, {
            platform: 'web', mode: 'development', mainModuleName: 'index.ts',
        });
    } else {
        config = await require('metro').loadConfig({ cwd: uiRoot, config: join(uiRoot, 'metro.config.js') });
        config.serializer.customSerializer = null;
    }
    config.watchFolders.push(fixture.root);
    config.maxWorkers = 2;
    config.reporter = { update() {} };
    config.cacheStores = [new (require('metro-cache').FileStore)({ root: fixture.path('transforms') })];
    config.fileMapCacheDirectory = fixture.path('filemap');
    await mkdir(config.fileMapCacheDirectory, { recursive: true });
    metro = new Metro(config, { watch: false });
    if (expoEntry) config.server.enhanceMiddleware((_request, _response, next) => next(), metro);
    return { metro, bundleOptions };
}

test('narrow Expo Metro opens the built Design Studio through the hosted HTML loader', async t => {
    const fixture = await createTempFixture(t, { prefix: 'happier-studio-hosted-metro-' });
    const artifact = await buildDesignArtifact(fixture);
    const work = await readFile(fixture.path('work.json'));
    const sandbox = await readFile(join(uiRoot, 'public/mcp-app-sandbox.html'));

    const entryFile = fixture.path('entry.js');
    const loader = join(uiRoot, 'sources/components/plugins/hostedWeb/buildHostedHtmlDocument');
    await writeFile(entryFile, `
        import { buildHostedHtmlDocument } from ${JSON.stringify(loader)};
        import { PLUGIN_UI_HOST_API_BASE_VERSION_V1, PLUGIN_UI_HOST_API_VERSION_V1 } from '@happier-dev/protocol/plugins/ui/client';
        (async () => {
            try {
                const [bundle, { authorPlugin, surface, artifact }] = await Promise.all(
                    ['/studio.json', '/work.json'].map(async url => (await fetch(url)).json()),
                );
                const identity = { instanceId: 'studio-regression', mountNonce: 'studio-regression' };
                const html = await buildHostedHtmlDocument(bundle, { identity, frameOrigin: 'null', hostOrigin: location.origin }, {
                    pluginAuthored: true, generatedArtifactNonce: 'studio-regression',
                });
                let port;
                // Stand in for the authenticated host's context and Artifact service at its wire boundary.
                // The hosted loader, guest bootstrap, opaque iframe, and Design editor all run their real code.
                const context = { surface, activity: { active: true } };
                const version = PLUGIN_UI_HOST_API_VERSION_V1;
                function dispatch({ data }) {
                    const base = { version: 1, identity };
                    const reply = (kind, payload) =>
                        port.postMessage({ ...base, sequence: data.sequence, requestSequence: data.sequence, kind, payload });
                    if (data.kind === 'ready') {
                        port.postMessage({ ...base, sequence: 1, direction: 'hostToFrame', origin: 'null', kind: 'bootstrap',
                            payload: { apiVersion: PLUGIN_UI_HOST_API_BASE_VERSION_V1, wireVersion: 1, identity, authorPlugin,
                                subPath: 'work/' + artifact.artifactId, launchInput: { signedInLink: true } } });
                        reply('ack', { accepted: true, capabilities: { accountData: false } });
                        return;
                    }
                    if (data.kind !== 'hostApi') {
                        reply('ack', { accepted: true });
                        return;
                    }
                    const request = data.payload;
                    const wire = { wireVersion: 1, identity };
                    if (request.kind === 'negotiate') {
                        reply('result', { ...wire, kind: 'negotiated', apiVersion: version, methods: ['context', 'executeAction'] });
                        return;
                    }
                    if (request.kind !== 'request') return;
                    const { method, requestId, payload } = request;
                    if (method === 'context') {
                        reply('result', { ...wire, kind: 'result', method, requestId, result: context });
                    } else if (method === 'executeAction' && payload?.action === 'artifact.get'
                        && payload.input?.artifactId === artifact.artifactId) {
                        reply('result', { ...wire, kind: 'result', method, requestId, result: { artifact } });
                    } else {
                        document.querySelector('#loader-error').textContent = 'Unexpected fixture request: ' + JSON.stringify(request);
                    }
                }
                const frame = document.createElement('iframe');
                frame.id = 'studio';
                frame.sandbox = 'allow-scripts';
                frame.style.cssText = 'border:0;width:100vw;height:100vh';
                frame.src = '/mcp-app-sandbox.html#hostOrigin=' + encodeURIComponent(location.origin);
                addEventListener('message', event => {
                    if (event.source !== frame.contentWindow || event.origin !== 'null') return;
                    if (event.data?.method === 'ui/notifications/sandbox-proxy-ready') {
                        frame.contentWindow.postMessage({
                            jsonrpc: '2.0',
                            method: 'ui/notifications/sandbox-resource-ready',
                            params: { mode: 'hosted-html', sandbox: 'allow-scripts', title: 'Design', html },
                        }, '*');
                    } else if (!port && event.ports[0]) {
                        port = event.ports[0];
                        port.onmessage = dispatch;
                        void dispatch(event);
                    }
                });
                document.body.append(frame);
            } catch (error) {
                document.querySelector('#loader-error').textContent = [error.stack, JSON.stringify(error.issues)].filter(Boolean).join('\\n');
            }
        })();
    `);

    const { metro } = await createMetro(t, fixture);
    let code;
    try {
        ({ code } = await metro.build({ ...Metro.DEFAULT_BUNDLE_OPTIONS, entryFile, platform: 'web', dev: true, minify: false, lazy: false }));
    } finally {
        await metro.end();
    }

    const server = createServer((request, response) => {
        switch (request.url) {
            case '/':
                response.writeHead(200, { 'Content-Type': 'text/html' });
                response.end('<!doctype html><output id="loader-error"></output><script src="/metro.js"></script>');
                break;
            case '/metro.js':
                response.writeHead(200, { 'Content-Type': 'text/javascript' });
                response.end(code);
                break;
            case '/studio.json':
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(artifact);
                break;
            case '/work.json':
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(work);
                break;
            case '/mcp-app-sandbox.html':
                response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "frame-ancestors 'self'" });
                response.end(sandbox);
                break;
            default:
                response.writeHead(404).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await chromium.launch({
        executablePath: process.env.HAPPIER_TEST_CHROMIUM_PATH,
        env: { ...process.env, TMPDIR: '/tmp' },
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push((error.stack ?? error.message).replace(/data:[^\s)]+/gu, '<hosted module>')));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => document.querySelector('#studio') || document.querySelector('#loader-error').textContent);
    assert.equal(await page.locator('#loader-error').textContent(), '');
    const guest = page.frameLocator('#studio').frameLocator('iframe');
    assert.equal(await guest.locator('title').textContent(), 'Design');
    const canvas = guest.getByLabel('Design canvas', { exact: true });
    try {
        await canvas.waitFor({ timeout: 15_000 });
    } catch (error) {
        const status = await guest.locator('#status').textContent();
        const hostError = await page.locator('#loader-error').textContent();
        assert.fail([status, hostError, ...pageErrors, String(error)].filter(Boolean).join('\n'));
    }
    assert.equal(await canvas.getAttribute('data-readonly'), '');
    const sharedStylesheet = guest.locator('#react-native-stylesheet');
    const rules = await sharedStylesheet.evaluate(element => element.sheet?.cssRules.length ?? 0);
    assert.ok(rules > 0, 'React Native Web styles must load and remain readable under the hosted document policy');
});

test('the application Metro graph honors installed private dependency versions', async t => {
    const fixture = await createTempFixture(t, { prefix: 'happier-app-metro-nearest-' });
    const cwd = process.cwd();
    process.chdir(uiRoot);
    t.after(() => process.chdir(cwd));
    const inventoryPath = fixture.path('inventory.js');
    await prepareSourcePluginUiInventory({
        repoDir: workspaceRoot,
        outputDir: fixture.root,
        inventoryPath,
        artifactStoreDir: fixture.path('artifact-store'),
        deferSourceAssetsPublication: true,
        signal: t.signal,
    });
    const { metro, bundleOptions } = await createMetro(t, fixture, { inventoryPath });
    t.after(() => metro.end());
    const splitBundleOptions = require('metro/private/lib/splitBundleOptions').default;
    const { transformOptions, resolverOptions } = splitBundleOptions({
        ...Metro.DEFAULT_BUNDLE_OPTIONS, ...bundleOptions,
    });
    const graph = await metro.getBundler().buildGraphForEntries([join(uiRoot, 'index.ts')], transformOptions, resolverOptions);
    const { privateDependencies } = inspectMetroInstalledDependencies(graph);
    assert.ok(privateDependencies.length > 0, 'the application graph exercises installed private dependencies');
    const mismatches = privateDependencies.flatMap(({ importer, dependency, nearest, selected }) =>
        nearest.path === selected.path ? [] : [
            `${importer.name}@${importer.version} → ${dependency}: expected ${nearest.version} at ${nearest.path}, selected ${selected.version} at ${selected.path}`,
        ],
    );
    assert.deepEqual(mismatches.sort(), []);
});
