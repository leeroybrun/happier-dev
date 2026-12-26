import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { transform } from 'esbuild';

const require = createRequire(import.meta.url);
const packageDir = path.dirname(require.resolve('react-native-worklets/package.json'));

const entries = [
    'src/runLoop/uiRuntime/requestAnimationFrame.ts',
    'lib/module/runLoop/uiRuntime/requestAnimationFrame.js',
];

async function bootUiRuntime(entry) {
    const source = await readFile(path.join(packageDir, entry), 'utf8');
    const { code } = await transform(source, { loader: entry.endsWith('.ts') ? 'ts' : 'js', format: 'cjs', sourcefile: entry });
    const nativeFrames = [];
    const microtasks = [];
    let requested = 0;
    // Worklets 0.13 uses Hermes' native microtask queue and the JSI frame scheduler.
    const globals = vm.createContext({
        module: { exports: {} },
        __nativeRequestAnimationFrame(callback) {
            requested += 1;
            nativeFrames.push(callback);
        },
        queueMicrotask(callback) {
            microtasks.push(callback);
        },
        __drainMicrotasks() {
            while (microtasks.length > 0) microtasks.shift()();
        },
    });
    vm.runInContext(code, globals, { filename: entry });
    globals.module.exports.setupRequestAnimationFrame();
    let now = 0;
    return {
        globals,
        requested: () => requested,
        // One vsync: run the frames requested before it.
        vsync() {
            now += 16;
            const due = nativeFrames.splice(0);
            for (const frame of due) frame(now);
            return due.length;
        },
    };
}

for (const entry of entries) {
    test(`${entry}: the UI runtime requests native frames only for queued work`, async () => {
        const runtime = await bootUiRuntime(entry);
        const { globals } = runtime;
        assert.equal(runtime.requested(), 0, 'an idle UI runtime requests no native frame');

        // A shared-value write over JSI (no animation running) queues its mapper run as a microtask
        // outside any frame or flush: one frame applies it, then the runtime is idle again.
        let mapped = 0;
        globals.queueMicrotask(() => { mapped += 1; });
        globals.queueMicrotask(() => { mapped += 1; });
        assert.equal(runtime.requested(), 1, 'microtasks queued outside a frame request one frame');
        assert.equal(runtime.vsync(), 1);
        assert.equal(mapped, 2, 'the frame drains the queued microtasks');
        assert.equal(runtime.vsync(), 0, 'nothing queued, no next frame');
        assert.equal(runtime.requested(), 1);

        // A chain of three callbacks takes three frames; a microtask queued inside a frame runs in
        // that frame without another request.
        let steps = 0;
        let inFrameMicrotask = 0;
        const step = () => {
            steps += 1;
            globals.queueMicrotask(() => { inFrameMicrotask += 1; });
            if (steps < 3) globals.requestAnimationFrame(step);
        };
        globals.requestAnimationFrame(step);
        while (runtime.vsync() > 0) {
            assert.equal(inFrameMicrotask, steps, 'a microtask queued in a frame runs in that frame');
        }
        assert.equal(steps, 3);
        assert.equal(runtime.requested(), 4, 'one request per frame of the chain');

        // A throwing callback does not stop the loop for work still queued.
        globals.requestAnimationFrame(() => {
            globals.requestAnimationFrame(() => { steps += 1; });
            throw new Error('callback failure');
        });
        assert.throws(() => runtime.vsync(), /callback failure/);
        assert.equal(runtime.vsync(), 1, 'the queued callback still gets its frame');
        assert.equal(steps, 4);
        assert.equal(runtime.vsync(), 0);
    });
}
