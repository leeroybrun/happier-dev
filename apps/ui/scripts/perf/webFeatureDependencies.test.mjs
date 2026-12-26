// @happier-test-preparation source
// Probes authored graphs with installed tooling; no workspace dist/publication inputs.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const require = createRequire(import.meta.url);
const metro = require('metro-resolver');
const metroConfig = require('../../metro.config.js');

// Use Metro's real extension/platform ordering and the app's authored config.
// These filesystem adapters replace Metro's indexed filesystem, not its resolver.
const packages = new Map();
function getPackageForModule(file) {
    const directory = dirname(file);
    if (!packages.has(directory)) {
        const packagePath = join(directory, 'package.json');
        try {
            packages.set(directory, { rootPath: directory, packageJson: JSON.parse(readFileSync(packagePath, 'utf8')) });
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            const parent = dirname(directory);
            packages.set(directory, parent === directory ? null : getPackageForModule(join(parent, '_')));
        }
    }
    const info = packages.get(directory);
    return info && { ...info, packageRelativePath: relative(info.rootPath, file) };
}

function resolveUiSource(originModulePath, modulePath, platform) {
    const path = modulePath.startsWith('@/')
        ? join(repoRoot, 'apps/ui/sources', modulePath.slice(2)) : modulePath;
    try {
        return metro.resolve({
            originModulePath,
            sourceExts: metroConfig.resolver.sourceExts,
            assetExts: new Set(metroConfig.resolver.assetExts),
            mainFields: metroConfig.resolver.resolverMainFields,
            preferNativePlatform: platform !== 'web',
            getPackageForModule,
            getPackage: file => JSON.parse(readFileSync(file, 'utf8')),
            doesFileExist: existsSync,
            fileSystemLookup(file) {
                try {
                    const stat = statSync(file);
                    return { exists: true, type: stat.isDirectory() ? 'd' : 'f', realPath: realpathSync(file) };
                } catch (error) {
                    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
                    return { exists: false };
                }
            },
            resolveAsset: () => null,
        }, path, platform);
    } catch (error) {
        if (error instanceof metro.FailedToResolvePathError) return null;
        throw error;
    }
}

test('hosted HTML keeps the guest bootstrap outside its static entry graph', async () => {
    const entry = 'apps/ui/sources/components/plugins/hostedWeb/buildHostedHtmlDocument.ts';
    const { metafile } = await build({
        absWorkingDir: repoRoot, entryPoints: [entry], bundle: true, splitting: true,
        format: 'esm', platform: 'browser', conditions: ['happier-source'],
        alias: { 'react-native': 'react-native-web' }, loader: { '.ttf': 'file' },
        outdir: '.hosted-html-dependency-probe', write: false, metafile: true, logLevel: 'silent',
    });
    const outputs = metafile.outputs;
    const required = new Set();
    const visit = file => {
        if (required.has(file)) return;
        required.add(file);
        for (const edge of outputs[file].imports) if (!edge.external && edge.kind !== 'dynamic-import') visit(edge.path);
    };
    visit(Object.keys(outputs).find(file => outputs[file].entryPoint === entry));
    const isBootstrap = file => file.endsWith('/hostedWeb/guestBootstrap.generated.ts');
    assert.ok(Object.keys(metafile.inputs).some(isBootstrap), 'hosted demand must retain the real guest bootstrap');
    assert.deepEqual([...required].flatMap(file => Object.keys(outputs[file].inputs)).filter(isBootstrap), [],
        'importing the document builder must not download the guest runtime');
});

test('Account and usage presentation contracts do not download the bundled model-price snapshot', async () => {
    const { metafile } = await build({
        absWorkingDir: repoRoot,
        entryPoints: [
            'packages/protocol/src/account/settings/accountSettings.ts',
            'packages/protocol/src/usage/usageAnalyticsContracts.ts',
            'packages/protocol/src/usage/usageAggregation.ts',
        ],
        bundle: true,
        format: 'esm',
        platform: 'browser',
        conditions: ['happier-source'],
        outdir: '.price-contract-probe',
        write: false,
        metafile: true,
        logLevel: 'silent',
    });
    const snapshots = Object.keys(metafile.inputs).filter(file => file.endsWith('/usageModelPriceSnapshot.ts'));
    assert.deepEqual(snapshots, [], 'settings validation and witnessed cost presentation must not load optional pricing data');
});

test('small UI protocol consumers do not load unrelated Action and Usage catalogs', async () => {
    const consumer = ts.createSourceFile('isUserFacingSession.ts', readFileSync(join(repoRoot,
        'apps/ui/sources/sync/domains/session/listing/isUserFacingSession.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    const markerImport = consumer.statements.find(node => ts.isImportDeclaration(node)
        && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)
        && node.importClause.namedBindings.elements.some(element => element.name.text === 'isHiddenSystemSession'));
    assert.ok(markerImport, 'session listing retains its canonical marker reader');
    const history = ts.createSourceFile('voiceTranscriptHistorySession.ts', readFileSync(join(repoRoot,
        'apps/ui/sources/voice/persistence/voiceTranscriptHistorySession.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    const historyImports = history.statements.filter(node => ts.isImportDeclaration(node)
        && node.moduleSpecifier.text.startsWith('@happier-dev/protocol/'));
    assert.ok(historyImports.length, 'voice history retains its canonical marker contracts');
    const narrowImports = [
        ['sync/api/automations/apiAutomations.ts', 'automationOccurrenceRequest'],
        ['sync/domains/state/warmCachePersistence.ts', 'SessionOwnerDisplayV1Schema'],
        ['desktop/window/appWindowBoot.ts', 'SessionOpenDestinationSchema'],
    ].map(([file, symbol]) => {
        const source = ts.createSourceFile(file, readFileSync(join(repoRoot, 'apps/ui/sources', file), 'utf8'),
            ts.ScriptTarget.Latest, true);
        const declaration = source.statements.find(node => ts.isImportDeclaration(node)
            && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)
            && node.importClause.namedBindings.elements.some(element => element.name.text === symbol));
        assert.ok(declaration, `${file} retains its canonical ${symbol} reader`);
        return declaration.getText(source);
    });
    const { metafile, outputFiles } = await build({
        absWorkingDir: repoRoot,
        entryPoints: [
            'apps/ui/sources/components/screenCapture/disclosure/captureDisclosureRule.ts',
            'apps/ui/sources/components/machines/services/machineServicesListProjection.ts',
            'packages/cli-common/src/sessionMetadata/updateSessionMetadataTupleWithRetry.ts',
            'packages/cli-common/src/machines/managed/setupApply.ts',
            'packages/cli-common/src/machines/managed/enrollmentIsolation.ts',
            'packages/deployment-protocol/src/index.ts',
            'packages/deployment-protocol/src/testing/v1.ts',
        ],
        bundle: true, format: 'esm', platform: 'browser', conditions: ['happier-source'],
        outdir: '.ui-protocol-consumer-probe', write: false, metafile: true, logLevel: 'silent',
        // Probe the listing's real Protocol import without traversing its unrelated UI/native asset graph.
        stdin: { contents: [markerImport.getText(consumer), ...historyImports.map(node => node.getText(history)), ...narrowImports,
            'export { automationOccurrenceRequest, SessionOwnerDisplayV1Schema, SessionOpenDestinationSchema, isHiddenSystemSession, buildSystemSessionMetadataV1, readSystemSessionMetadataFromMetadata, VOICE_TRANSCRIPT_HISTORY_SYSTEM_SESSION_KEY, VOICE_TRANSCRIPT_HISTORY_SYSTEM_SESSION_TAG };'].join('\n'),
            resolveDir: repoRoot, sourcefile: 'session-list-marker-import.ts', loader: 'ts' },
    });
    const modules = Object.keys(metafile.inputs);
    const unrelated = modules.filter(file => /\/protocol\/src\/(?:index|sessions\/index|actions\/index|usage\/usageModelPriceSnapshot|actions\/actionExecutor)\.ts$/.test('/' + file));
    console.log(JSON.stringify({ entry: 'small UI and shared protocol consumers', modules: modules.length,
        bytes: outputFiles.reduce((sum, file) => sum + file.contents.byteLength, 0), unrelated }));
    assert.deepEqual(unrelated, [], 'small consumers must not pull the root Protocol barrel and closed catalogs into their initial graph');
    assert.ok(modules.some(file => file.endsWith('/protocol/src/sessions/media/imageMarksV1.ts')),
        'the demanded annotation contract remains in the compiled graph');
    assert.ok(modules.some(file => file.endsWith('/protocol/src/actions/specs/machine/services.ts')),
        'the demanded service contract remains in the compiled graph');
});

for (const [feature, entry, dependency] of [
    ['voice', 'packages/plugins/elevenlabs/src/ui/voice/runtime/conversationHandle.ts', /\/node_modules\/(?:@elevenlabs\/client|livekit-client)\//],
]) {
    test(`${feature} adapter keeps its browser SDK outside the static entry graph`, async () => {
        const { metafile } = await build({
            absWorkingDir: repoRoot,
            entryPoints: [entry],
            bundle: true,
            splitting: true,
            format: 'esm',
            platform: 'browser',
            outdir: '.feature-dependency-probe',
            write: false,
            metafile: true,
            // Native platform code is a system boundary, not part of this
            // browser-SDK demand contract; its Flow syntax is not esbuild TS.
            external: ['@happier-dev/plugin-sdk/*', 'react-native'],
            logLevel: 'silent',
        });
        const outputs = metafile.outputs;
        const entryOutput = Object.keys(outputs).find((file) => outputs[file].entryPoint === entry);
        assert.ok(entryOutput, 'the real adapter must produce an entry output');
        const required = new Set();
        const visit = (file) => {
            if (required.has(file)) return;
            required.add(file);
            for (const edge of outputs[file].imports) {
                if (!edge.external && edge.kind !== 'dynamic-import') visit(edge.path);
            }
        };
        visit(entryOutput);
        const matchesSdk = (file) => dependency.test('/' + file.replaceAll('\\', '/'));
        assert.ok(Object.keys(metafile.inputs).some(matchesSdk), 'the async graph must retain the real browser SDK');
        const eager = [...required].flatMap((file) => Object.keys(outputs[file].inputs)).filter(matchesSdk);
        console.log(JSON.stringify({ feature, eagerSdkModules: eager.length }));
        assert.deepEqual(eager, [], 'importing the adapter must not require downloading its browser SDK');
    });
}

test('web billing uses hosted checkout and never reaches a RevenueCat browser SDK', () => {
    // The purchases adapter, the engine that selects it and the checkout flow are the web billing entries.
    const { graph } = collectUiWebGraph([
        'apps/ui/sources/sync/domains/purchases/index.ts',
        'apps/ui/sources/sync/domains/purchases/purchaseFlow.ts',
        'apps/ui/sources/sync/engine/purchases/syncPurchases.ts',
    ]);
    const files = [...graph.keys()];
    assert.ok(files.some(file => file.endsWith('/domains/purchases/revenueCat.web.ts')),
        'the web graph retains its hosted-checkout adapter');
    const importsBrowserSdk = file => /['"]@revenuecat\/purchases-js(?:\/[^'"]*)?['"]/.test(readFileSync(file, 'utf8'));
    const offenders = files.filter(importsBrowserSdk).map(file => relative(repoRoot, file));
    console.log(JSON.stringify({ feature: 'billing', webBillingModules: files.length, browserSdkImporters: offenders.length }));
    assert.deepEqual(offenders, [], 'web billing, static or dynamic, must not import the RevenueCat browser SDK');
});

const sourceRoot = join(repoRoot, 'apps/ui/sources');
const emittedImportsByFile = new Map();
const resolvedEdgesByPlatform = new Map();

function collectEmittedImports(file) {
    if (!emittedImportsByFile.has(file)) {
        const imports = [];
        const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
            fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
        });
        const source = ts.createSourceFile(file + '.js', outputText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
        const inspect = node => {
            let specifier;
            let dynamic = false;
            if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
            else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
                specifier = node.arguments[0];
                dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
            }
            if (specifier && ts.isStringLiteral(specifier)) imports.push({ path: specifier.text, dynamic });
            ts.forEachChild(node, inspect);
        };
        inspect(source);
        emittedImportsByFile.set(file, imports);
    }
    return emittedImportsByFile.get(file);
}

function collectUiWebGraph(entries, platform = 'web') {
    // The test inputs are read-only and the same modules are reachable from many entry points.
    if (!resolvedEdgesByPlatform.has(platform)) resolvedEdgesByPlatform.set(platform, new Map());
    const resolvedEdges = resolvedEdgesByPlatform.get(platform);
    const graph = new Map();
    const visitSource = file => {
        if (graph.has(file)) return;
        if (!resolvedEdges.has(file)) {
            const edges = [];
            for (const { path, dynamic } of collectEmittedImports(file)) {
                const base = path.startsWith('@/') ? join(sourceRoot, path.slice(2))
                    : path.startsWith('.') ? resolve(dirname(file), path) : null;
                if (!base?.startsWith(sourceRoot)) continue;
                const resolved = resolveUiSource(file, base, platform);
                if (resolved?.type === 'sourceFile' && /\.[cm]?[jt]sx?$/.test(resolved.filePath)) {
                    edges.push({ file: resolved.filePath, dynamic });
                }
            }
            resolvedEdges.set(file, edges);
        }
        const edges = resolvedEdges.get(file);
        graph.set(file, edges);
        for (const edge of edges) visitSource(edge.file);
    };
    entries.forEach(file => visitSource(join(repoRoot, file)));
    const required = new Set();
    const visit = file => {
        if (required.has(file)) return;
        required.add(file);
        for (const edge of graph.get(file)) if (!edge.dynamic) visit(edge.file);
    };
    entries.forEach(file => visit(join(repoRoot, file)));
    return { graph, required };
}

test('mounted native Action approval summaries do not import their preview Card', () => {
    const entry = 'apps/ui/sources/components/approvals/useActionApprovalContinuation.ts';
    const { graph } = collectUiWebGraph([entry], 'ios');
    const cards = graph.get(join(repoRoot, entry)).filter(edge => !edge.dynamic
        && edge.file.endsWith('/approvals/ApprovalPreviewCard.tsx'));
    console.log(JSON.stringify({ feature: 'native approval summary read', eagerPreviewCardEdges: cards.length }));
    assert.deepEqual(cards, [], 'summary reads use the presentation owner without acquiring the preview UI');
});


test('web clipboard controls do not load native Action approval or execution', () => {
    const origin = join(repoRoot, 'apps/ui/sources/components/ui/lists/Item.tsx');
    const entry = resolveUiSource(origin, '@/hooks/ui/useClipboardWrite', 'web');
    assert.equal(entry?.type, 'sourceFile');
    const { required } = collectUiWebGraph([relative(repoRoot, entry.filePath)]);
    const actionModules = [...required].filter(file => /\/(?:components\/approvals|sync\/ops\/actions)\//.test(file));
    console.log(JSON.stringify({ feature: 'web clipboard', staticUiModules: required.size, nativeActionModules: actionModules.length }));
    assert.deepEqual(actionModules, [], 'web copy must retain the click-stack clipboard path without native Action custody');
    const nativeEntry = resolveUiSource(origin, '@/hooks/ui/useClipboardWrite', 'ios');
    assert.equal(nativeEntry?.type, 'sourceFile');
    assert.equal(nativeEntry.filePath, join(repoRoot, 'apps/ui/sources/hooks/ui/useClipboardWrite.ts'),
        'native controls retain the mounted Account and approval owner');
});

test('session presentation consumers share one demand boundary instead of eagerly importing the transcript', async () => {
    const entries = [
        'components/workspaceCockpit/session/SessionCockpitSurfaceScreen.tsx',
        'components/sessions/panes/SessionInPane.tsx',
        'components/sessions/shell/SessionDestinationBody.tsx',
        'components/sessions/shell/embedded/EmbeddedSessionProvider.tsx',
    ].map(file => `apps/ui/sources/${file}`);
    // Inspect emitted value imports, not TS type references. The final Metro export
    // remains the download-size oracle; this focused graph check needs no native SDK.
    const { graph, required } = collectUiWebGraph(entries);
    const isTranscript = file => file.endsWith('/components/sessions/shell/SessionView.tsx');
    assert.ok([...graph.keys()].some(isTranscript), 'demand must retain the real session implementation');
    const eager = [...required].filter(isTranscript);
    assert.deepEqual(eager, [], 'unopened session presentation must not download the transcript implementation');
    const demandEdges = [...graph.values()].flat().filter(edge => isTranscript(edge.file));
    assert.equal(demandEdges.length, 1, 'all consumers must share one implementation demand edge');
    console.log(JSON.stringify({ feature: 'session', eagerTranscriptModules: eager.length }));
});


test('Home keeps unopened panes, fixtures and builtin widget bodies outside its static UI graph', () => {
    const { graph, required } = collectUiWebGraph([
        'apps/ui/index.ts',
        'apps/ui/sources/app/_layout.tsx',
        'apps/ui/sources/app/(app)/_layout.tsx',
        'apps/ui/sources/app/(app)/index.tsx',
    ]);
    const closed = [
        '/components/appShell/panes/PaneTabDestination.tsx',
        '/components/projects/widgets/ProjectBuiltinWidgetBody.tsx',
        '/components/settings/usage/widgets/UsageWidgetBody.tsx',
        '/components/sessions/panes/SessionDetailsPanel.tsx',
    ];
    for (const suffix of closed) {
        assert.ok([...graph.keys()].some(file => file.endsWith(suffix)), `demand retains ${suffix}`);
        assert.deepEqual([...required].filter(file => file.endsWith(suffix)), [], `Home must not download unopened ${suffix}`);
    }
    assert.deepEqual([...graph.keys()].filter(file => file.endsWith('/dev/testkit/harness/useVoiceSurfaceE2eFixtureComposition.ts')), [],
        'Home must not retain a test fixture, including through a dynamic import');
    console.log(JSON.stringify({ feature: 'Home', requiredUiModules: required.size, closedBodies: closed.length }));
});

test('native pane and builtin widget hosts keep their bodies synchronous', () => {
    const hosts = [
        'components/appShell/panes/PaneTabDestination',
        'components/projects/widgets/ProjectBuiltinWidgetBody',
        'components/settings/usage/widgets/UsageWidgetBody',
        'components/sessions/panes/SessionDetailsPanel',
    ].map(host => [host + 'Host', host + '.tsx']);
    for (const platform of ['ios', 'android']) {
        for (const [host, implementation] of hosts) {
            const origin = join(repoRoot, 'apps/ui/index.ts');
            const body = join(repoRoot, 'apps/ui/sources', implementation);
            const resolved = resolveUiSource(origin, join(repoRoot, 'apps/ui/sources', host), platform);
            assert.equal(resolved?.type, 'sourceFile');
            const { outputText } = ts.transpileModule(readFileSync(resolved.filePath, 'utf8'), {
                fileName: resolved.filePath, compilerOptions: { module: ts.ModuleKind.ESNext },
            });
            const source = ts.createSourceFile('host.js', outputText, ts.ScriptTarget.Latest, true);
            const targets = source.statements.filter(node => ts.isExportDeclaration(node) && node.moduleSpecifier)
                .map(node => resolveUiSource(resolved.filePath, node.moduleSpecifier.text, platform)?.filePath);
            assert.ok(targets.includes(body), `${platform} ${host} must synchronously export its incumbent body`);
        }
    }
});


for (const platform of ['web', 'ios', 'android']) test(`${platform === 'web' ? 'collection presentation' : 'private presentation owner'} defers presentation bodies (${platform})`, () => {
    const entry = platform === 'web'
        ? 'apps/ui/sources/components/ui/lists/collection/CoreCollectionScope.tsx'
        : 'apps/ui/sources/components/plugins/surfaces/pluginUiPrivateContent.tsx';
    const { graph, required } = collectUiWebGraph([entry], platform);
    const content = [
        '/plugins/surfaces/PluginUiMarkdown.tsx',
        '/ui/code/diff/DiffViewer.tsx',
        '/ui/code/diff/prose/ProseDiffViewer.tsx',
    ];
    if (platform === 'web') content.push('/ui/media/stage/MediaStage.tsx');
    const matchesContent = (file, suffix) => file.replace(/\.(?:web|ios|android|native)(?=\.[^.]+$)/, '').endsWith(suffix);
    const eager = [...required].filter(file => content.some(suffix => matchesContent(file, suffix)));
    console.log(JSON.stringify({ feature: 'collection presentation', platform, entry, staticUiModules: required.size,
        staticUiSourceBytes: [...required].reduce((sum, file) => sum + statSync(file).size, 0),
        eagerPresenters: eager.map(file => relative(repoRoot, file)) }));
    // Native navigation already reaches the diff bodies independently (the approved simplicity review).
    // Preserve demand at this owner without asserting that it controls those other native entry paths.
    const owner = join(repoRoot, 'apps/ui/sources/components/plugins/surfaces/pluginUiPrivateContent.tsx');
    for (const suffix of ['/plugins/surfaces/PluginUiMarkdown.tsx',
        '/plugins/surfaces/PluginUiPrivateDiffViewer.tsx', '/ui/code/diff/prose/ProseDiffViewer.tsx']) {
        const edges = graph.get(owner).filter(edge => matchesContent(edge.file, suffix));
        assert.equal(edges.length, 1, `one canonical renderer boundary: ${suffix}`);
        assert.ok(edges[0].dynamic, `rich renderer stays on demand at its owner: ${suffix}`);
    }
    assert.deepEqual(platform === 'web' ? eager : eager.filter(file => matchesContent(file,
        '/plugins/surfaces/PluginUiMarkdown.tsx')), [], 'the scope excludes rich bodies not reached independently');
    // These bodies can also have independent callers. Check the private presenter's own edges.
    for (const suffix of ['/ui/code/blocks/CodeBlockView.tsx', '/plugins/surfaces/PluginVoicePresence.tsx',
        '/plugins/surfaces/PluginDictationButton.tsx']) {
        const edges = graph.get(owner).filter(edge => matchesContent(edge.file, suffix));
        assert.ok(edges.length > 0 && edges.every(edge => edge.dynamic), `presenter stays on demand at its owner: ${suffix}`);
    }
    for (const suffix of content) assert.ok([...graph.keys()].some(file => matchesContent(file, suffix)),
        `real presentation demand must retain ${suffix}`);
});

test('media and task sharing stay on demand on every platform', () => {
    for (const platform of ['ios', 'android', null]) {
        const edges = [];
        for (const [host, body] of [
            ['components/ui/media/stage/MediaStageHost', './MediaStage'],
            ['components/sharing/tasks/showTaskShareSheet', './TaskShareSheet'],
        ]) {
            const origin = join(repoRoot, 'apps/ui/index.ts');
            const resolved = resolveUiSource(origin, join(repoRoot, 'apps/ui/sources', host), platform);
            assert.equal(resolved?.type, 'sourceFile');
            const { outputText } = ts.transpileModule(readFileSync(resolved.filePath, 'utf8'), {
                fileName: resolved.filePath, compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
            });
            const source = ts.createSourceFile(resolved.filePath + '.js', outputText, ts.ScriptTarget.Latest, true);
            const inspect = node => {
                if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
                    && node.moduleSpecifier?.text === body) edges.push({ host, dynamic: false });
                if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
                    && node.arguments[0]?.text === body) edges.push({ host, dynamic: true });
                ts.forEachChild(node, inspect);
            };
            inspect(source);
        }
        const eager = edges.filter(edge => !edge.dynamic);
        console.log(JSON.stringify({ feature: 'media and task-share hosts', platform: platform ?? 'default',
            eagerBodyModules: eager.length }));
        assert.deepEqual(eager, [], `${platform ?? 'default'} keeps both bodies on demand`);
        assert.deepEqual(edges.map(edge => edge.host), [
            'components/ui/media/stage/MediaStageHost', 'components/sharing/tasks/showTaskShareSheet',
        ]);
    }
    const entries = [
        'apps/ui/sources/components/plugins/surfaces/usePluginUiMediaStage.ts',
        'apps/ui/sources/components/plugins/surfaces/pluginUiPrivatePresentationHost.tsx',
    ];
    const bodies = [
        '/ui/media/stage/MediaStage.tsx',
        '/sharing/tasks/useTaskShareController.ts',
    ];
    const { graph, required } = collectUiWebGraph(entries);
    const eager = [...required].filter(file => bodies.some(suffix => file.endsWith(suffix)));
    console.log(JSON.stringify({ feature: 'media and task-share openers', eagerBodyModules: eager.length }));
    assert.deepEqual(eager.map(file => relative(repoRoot, file)), [], 'unopened media and task sharing remain deferred');
    for (const suffix of bodies) assert.ok([...graph.keys()].some(file => file.endsWith(suffix)),
        `real presentation demand must retain ${suffix}`);
});


test('native receipt opener does not import unopened detail UI or Action executors', () => {
    const { graph, required } = collectUiWebGraph([
        'apps/ui/sources/components/inbox/actionOperations/openActionOperationDetail.ts',
    ], 'ios');
    const detail = file => file.endsWith('/actionOperations/ActionOperationDetailModal.tsx');
    assert.ok([...graph.keys()].some(detail), 'opening a receipt retains its real detail body');
    const eagerBodies = [...required].filter(file => detail(file) || file.endsWith('/sync/ops/actions/defaultActionExecutor.ts'));
    console.log(JSON.stringify({ feature: 'native receipt opener', staticUiModules: required.size, eagerBodies: eagerBodies.length }));
    assert.deepEqual(eagerBodies, [], 'mounting native controls must not acquire unopened receipt detail UI');
});

test('Settings presentation declarations are reachable only on demand', () => {
    const entries = [
        'apps/ui/sources/components/appShell/commandPalette/CommandPaletteProvider.tsx',
        'apps/ui/sources/components/appShell/search/UniversalSearchController.tsx',
        'apps/ui/sources/components/settings/catalog/runtime/useResolvedSettingsPageCatalog.ts',
        'apps/ui/sources/sync/ops/actions/defaultActionExecutor.ts',
    ];
    const { graph, required } = collectUiWebGraph(entries);
    const presentation = join(repoRoot, 'apps/ui/sources/components/settings/catalog/settingsPageDeclarations.ts');
    const eagerEdges = [...required].flatMap(file => graph.get(file)
        .filter(edge => edge.file === presentation && !edge.dynamic)
        .map(() => relative(repoRoot, file)));
    console.log(JSON.stringify({ feature: 'Settings presentation', staticUiModules: required.size, eagerPresentationEdges: eagerEdges }));
    assert.ok(graph.has(presentation), 'Settings presentation stays reachable on demand');
    assert.deepEqual(eagerEdges, []);
});

test('plain Changes defers the shared Walkthrough presentation on web and native', () => {
    const entries = [
        'reviews/ReviewChangesHost.tsx',
        'sessions/files/views/SessionScmReviewDetailsView.tsx',
        'sessions/files/views/SessionCapturedScmReviewDetailsView.tsx',
        'projects/panes/details/views/WorkspaceScmReviewDetailsView.tsx',
    ].map(file => `apps/ui/sources/components/${file}`);
    const isPresentation = file => file.endsWith('/walkthrough/ScmWalkthroughView.tsx');
    for (const platform of ['web', 'ios']) {
        const { graph, required } = collectUiWebGraph(entries, platform);
        const eager = [...required].filter(isPresentation).length;
        const demand = [...graph.values()].flat().filter(edge => edge.dynamic && isPresentation(edge.file)).length;
        console.log(JSON.stringify({ feature: 'Changes Walkthrough', platform, eager, demand }));
        assert.equal(eager, 0);
        assert.equal(demand, 1);
    }
});
