// @happier-test-preparation source
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { createTempFixture } from '../../stack/scripts/testkit/core/temp_fixture.mjs';
import { prepareLocaleAssets } from './prepareLocaleAssets.mjs';

const uiRoot = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(join(uiRoot, 'package.json'));

test('browser locale demand and portal preload work without script unsafe-eval', async t => {
    const fixture = await createTempFixture(t, { prefix: 'happier-csp-executable-assets-' });
    const uiPackageDir = fixture.path('apps/ui');
    const put = async (path, contents) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, contents); };
    await put(fixture.path('package.json'), '{"private":true,"type":"module"}');
    await put(join(uiPackageDir, 'package.json'), '{"name":"@fixture/ui","type":"module"}');
    await put(join(uiPackageDir, 'sources/text/_all.ts'), "export const SUPPORTED_LANGUAGE_CODES = ['en', 'fr', 'de'];");
    await put(join(uiPackageDir, 'sources/text/translations/fr.ts'), "export const fr = { greeting: ({name}) => `Bonjour ${name}` };");
    await put(join(uiPackageDir, 'sources/text/bundledPluginTranslations/fr.generated.ts'), "export const BUNDLED_PLUGIN_TRANSLATIONS = { 'fixture.count': '{count} éléments' };");
    await put(join(uiPackageDir, 'sources/text/translations/de.ts'), "export const de = { greeting: ({name}) => `Hallo ${name}` };");
    await put(join(uiPackageDir, 'sources/text/bundledPluginTranslations/de.generated.ts'), 'export const BUNDLED_PLUGIN_TRANSLATIONS = {};');
    const prepared = await prepareLocaleAssets({ uiPackageDir });
    const assetPaths = new Map(prepared.assetPaths.map(path => [basename(path), path]));
    const entryFile = fixture.path('entry.js');
    await put(entryFile, `
            import { loadLocaleBundle } from ${JSON.stringify(join(uiRoot, 'sources/text/localeBundleLoaders'))};
            import { preloadReactDOM } from ${JSON.stringify(join(uiRoot, 'sources/utils/web/reactDomCjs'))};
            import { createElement } from 'react';
            import { createRoot } from 'react-dom/client';
            async function run(task) {
                document.getElementById('result').textContent = '';
                try { document.getElementById('result').textContent = JSON.stringify(await task()); }
                catch (error) { document.getElementById('result').textContent = JSON.stringify({ error: error.message }); }
            }
            document.getElementById('load-locale').onclick = () => run(async () => {
                const bundle = await loadLocaleBundle('fr');
                return { greeting: bundle.host.greeting({ name: 'Ada' }), count: bundle.plugins['fixture.count'] };
            });
            document.getElementById('load-portal').onclick = () => run(async () => {
                const dom = await preloadReactDOM();
                createRoot(document.getElementById('root')).render(dom.createPortal(createElement('span', { id: 'portal-child' }, 'portal ready'), document.getElementById('portal')));
                return { portal: true };
            });
            document.getElementById('load-retry').onclick = () => run(async () => ({ greeting: (await loadLocaleBundle('de')).host.greeting({name:'Ada'}) }));`);
    const assetBoundary = fixture.path('expoAsset.js');
    await put(assetBoundary, 'export const Asset = { fromModule: uri => ({ uri, downloadAsync: async () => {} }) };');
    const assetModules = new Map();
    for (const assetPath of prepared.assetPaths) {
        const modulePath = fixture.path(`${basename(assetPath)}.js`);
        await put(modulePath, `module.exports = ${JSON.stringify(`/locale/${basename(assetPath)}`)};`);
        assetModules.set(assetPath, modulePath);
    }
    const config = await require('metro').loadConfig({ cwd: uiRoot, config: join(uiRoot, 'metro.config.js') });
    config.watchFolders = [...config.watchFolders, fixture.root];
    config.maxWorkers = 2;
    config.reporter = { update() {} };
    const originalResolve = config.resolver.resolveRequest;
    config.resolver.resolveRequest = (context, name, platform) => {
        // Expo Asset and the asset registry are packaging/network boundaries; owner logic stays real.
        if (name === 'expo-asset') return { type: 'sourceFile', filePath: assetBoundary };
        if (name.endsWith('/localeAssets.generated') || name === './localeAssets.generated') return { type: 'sourceFile', filePath: prepared.webOutputPath };
        const assetModule = assetModules.get(resolve(dirname(context.originModulePath), name));
        if (assetModule) return { type: 'sourceFile', filePath: assetModule };
        return originalResolve ? originalResolve(context, name, platform) : context.resolveRequest(context, name, platform);
    };
    const Server = require('metro/private/Server').default;
    const metro = new Server(config, { watch: false });
    let compiled;
    try { compiled = await metro.build({ ...Server.DEFAULT_BUNDLE_OPTIONS, entryFile, platform: 'web', dev: false, minify: false, lazy: false }); }
    finally { await metro.end(); }
    const reads = [];
    let unavailable = true;
    const unavailableName = [...(await readFile(prepared.webOutputPath, 'utf8')).matchAll(/"de": require\("([^"]+)"\)/g)][0][1];
    const server = createServer(async (request, response) => {
        response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'");
        if (request.url === '/app.js') {
            response.setHeader('Content-Type', 'application/javascript'); response.end(compiled.code);
        } else if (request.url?.startsWith('/locale/')) {
            reads.push(request.url);
            const name = basename(new URL(request.url, 'http://localhost').pathname);
            const path = assetPaths.get(name);
            response.setHeader('Content-Type', 'application/javascript');
            const refused = unavailable && name === basename(unavailableName);
            response.writeHead(refused ? 503 : path ? 200 : 404); response.end(!refused && path ? await readFile(path) : '');
        } else {
            response.setHeader('Content-Type', 'text/html');
            response.end('<!doctype html><div id="root"></div><div id="portal"></div><button id="load-portal">Portal</button><button id="load-locale">Locale</button><button id="load-retry">Retry</button><output id="result"></output><script src="/app.js"></script>');
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await chromium.launch({ executablePath: process.env.HAPPIER_TEST_CHROMIUM_PATH, env: { ...process.env, TMPDIR: '/tmp' } });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const violations = [];
    await page.exposeFunction('recordCspViolation', policy => violations.push(policy));
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => window.recordCspViolation(event.violatedDirective)));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    assert.equal(reads.length, 0, 'startup acquires no unselected locale bytes');
    await page.locator('#load-portal').click();
    await page.waitForFunction(() => document.getElementById('result').textContent.length > 0);
    assert.deepEqual(JSON.parse(await page.locator('#result').textContent()), { portal: true });
    await page.locator('#portal > #portal-child').waitFor();
    await page.locator('#load-locale').click();
    await page.waitForFunction(() => document.getElementById('result').textContent.length > 0);
    const copy = JSON.parse(await page.locator('#result').textContent());
    assert.deepEqual(copy, { greeting: 'Bonjour Ada', count: '{count} éléments' });
    assert.equal(reads.length, 1, 'selecting one locale acquires only its executable copy');
    await page.locator('#load-retry').click();
    await page.waitForFunction(() => document.getElementById('result').textContent.length > 0);
    assert.equal(typeof JSON.parse(await page.locator('#result').textContent()).error, 'string');
    const failedRequests = reads.slice(1).map(path => new URL(path, 'http://localhost'));
    assert.deepEqual(failedRequests.map(url => url.searchParams.get('happierLocaleRetry')), [null, '1'],
        'one acquisition may retry once under a fresh module URL');
    unavailable = false;
    await page.locator('#load-retry').click();
    await page.waitForFunction(() => document.getElementById('result').textContent.length > 0);
    assert.deepEqual(JSON.parse(await page.locator('#result').textContent()), { greeting: 'Hallo Ada' });
    assert.deepEqual(reads.slice(3).map(path => new URL(path, 'http://localhost').searchParams.get('happierLocaleRetry')), ['2'],
        'a later acquisition can recover without revisiting either failed module URL');
    assert.deepEqual(violations, []);
});
