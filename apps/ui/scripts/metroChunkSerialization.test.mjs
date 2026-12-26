import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { analyzeBitSetGraph, computeBitSetChunkPlan } = require('@expo/metro-config/build/serializer/chunking/computeBitSetChunks');
const { graphToSerialAssetsAsync } = require('@expo/metro-config/build/serializer/serializeChunks');

function makeModule(name, dependencies = [], script = false) {
    const modulePath = `/serializer-fixture/${name}.js`;
    const source = script ? 'globalThis.serializerRuntime = true;' : '__d(function(global, require, importDefault, importAll, module, exports, dependencies) { exports.value = 1; });';
    return {
        path: modulePath,
        dependencies: new Map(dependencies.map(([name, asyncType = null], index) => [String(index), {
            absolutePath: name === null ? null : `/serializer-fixture/${name}.js`,
            data: { name: name ?? 'optional', data: { asyncType, isOptional: name === null } },
        }])),
        output: [{ type: script ? 'js/script' : 'js/module', data: { code: source, lineCount: 1, map: [] } }],
        getSource: () => Buffer.from(source),
    };
}

function makeGraph(modules, dependencies = new Map(modules.map(module => [module.path, module]))) {
    return { dependencies, transformOptions: { platform: 'web', dev: false, customTransformOptions: { baseUrl: '/app' } } };
}

function makeOptions(splitChunks = true) {
    const ids = new Map();
    return {
        projectRoot: '/serializer-fixture', serverRoot: '/serializer-fixture',
        dev: false, runModule: true, modulesOnly: false, includeAsyncPaths: false,
        processModuleFilter: () => true, shouldAddToIgnoreList: () => false,
        createModuleId: modulePath => {
            if (!ids.has(modulePath)) ids.set(modulePath, ids.size);
            return ids.get(modulePath);
        },
        getRunModuleStatement: id => `__r(${JSON.stringify(id)});`,
        serializerOptions: { splitChunks, exporting: true, includeSourceMaps: true },
        sourceMapUrl: 'https://example.invalid/index.js.map',
    };
}

test('a dependency path deeper than the default call stack still builds a chunk plan', () => {
    const depth = 40000;
    const modules = Array.from({ length: depth }, (_, i) => makeModule(`chain-${i}`, i + 1 < depth ? [[`chain-${i + 1}`]] : []));
    const plan = computeBitSetChunkPlan([modules[0]], makeGraph(modules), { isLazyBundle: false });
    assert.equal(plan.chunks.length, 1);
    assert.equal(plan.chunks[0].modules.size, depth);
});

test('chunk entry discovery visits only reachable graph edges at export scale', () => {
    let lookups = 0;
    class IndexedDependencies extends Map {
        [Symbol.iterator]() { assert.fail('discovery scanned the entire export graph'); }
        entries() { assert.fail('discovery scanned the entire export graph'); }
        keys() { assert.fail('discovery scanned the entire export graph'); }
        values() { assert.fail('discovery scanned the entire export graph'); }
        get(key) {
            lookups += 1;
            return super.get(key);
        }
    }

    const asyncCount = 1405;
    const modules = [makeModule('index', Array.from({ length: asyncCount }, (_, i) => [`route-${i}`, 'async']))];
    for (let i = 0; i < asyncCount; i += 1) modules.push(makeModule(`route-${i}`, [['shared-async', 'async']]));
    modules.push(makeModule('shared-async'));
    while (modules.length < 20520) modules.push(makeModule(`unrelated-${modules.length}`));
    const graph = makeGraph(modules, new IndexedDependencies(modules.map(module => [module.path, module])));
    const analysis = analyzeBitSetGraph([modules[0]], graph, { isLazyBundle: false });
    assert.equal(analysis.entryPoints.length, asyncCount + 2);
    assert.equal(analysis.dependentEntriesByModule.size, asyncCount + 2);
    assert.ok(lookups <= 1 + 2 * asyncCount, `discovery looked up ${lookups} modules across ${2 * asyncCount} reachable edges`);
});

test('granular export reuses one shared file and emits an isolated worker with source maps', async () => {
    const modules = [
        makeModule('index', [['a', 'async'], ['b', 'async'], ['c', 'async'], ['worker', 'worker'], [null]]),
        makeModule('a', [['ab'], ['b', 'async']]),
        makeModule('b', [['ab'], ['bc'], ['a', 'async']]),
        makeModule('c', [['bc']]),
        makeModule('ab', [['cycle']]),
        makeModule('cycle', [['ab']]),
        makeModule('bc'),
        makeModule('worker', [['worker-only']]),
        makeModule('worker-only'),
    ];
    const graph = makeGraph(modules);
    const pre = [makeModule('runtime', [], true)];
    const serialize = () => graphToSerialAssetsAsync({}, {
        includeSourceMaps: true, splitChunks: true, chunkingStrategy: 'granular',
    }, modules[0].path, pre, graph, makeOptions());
    const exported = await serialize();
    assert.deepEqual(await serialize(), exported);

    const js = exported.artifacts.filter(artifact => artifact.type === 'js');
    const entry = js.find(artifact => artifact.metadata.entryChunks);
    assert.ok(entry);
    const shared = js.find(artifact => artifact.metadata.modulePaths?.includes(modules[4].path));
    assert.ok(shared);
    assert.deepEqual(shared.metadata.modulePaths, [modules[4].path, modules[6].path, modules[5].path]);
    for (const route of modules.slice(1, 4)) {
        const requiredFiles = entry.metadata.entryChunks[route.path];
        assert.ok(requiredFiles.includes(shared.filename), route.path);
        assert.ok(requiredFiles.every(filename => js.some(artifact => artifact.filename === filename)), route.path);
    }
    const worker = js.find(artifact => artifact.metadata.modulePaths?.includes(modules[7].path));
    assert.ok(worker);
    assert.deepEqual(new Set(worker.metadata.modulePaths), new Set(modules.slice(7).map(module => module.path)));
    assert.ok(Object.values(entry.metadata.entryChunks).every(files => !files.includes(worker.filename)));
    const maps = exported.artifacts.filter(artifact => artifact.type === 'map');
    assert.ok(maps.some(artifact => artifact.filename === `${entry.filename}.map`));
    assert.ok(maps.some(artifact => artifact.filename === `${worker.filename}.map`));
});
