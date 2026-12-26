import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { buildShikiWorker } from './buildShikiWorker.mjs';

test('emitted Shiki web worker bundles Oniguruma WASM without grammars or themes and highlights real code', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'happier-shiki-worker-'));
    const uiDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const require = createRequire(join(uiDir, 'package.json'));
    try {
        const built = await buildShikiWorker({
            uiDirectory: uiDir,
            outputFile: join(directory, 'happier-shiki-worker.js'),
        });
        assert.ok(built.bytes > 0, 'emitted worker bundle must be non-empty');
        assert.deepEqual(
            built.inputPaths.filter((p) => /@shikijs\/(?:langs|themes)\//.test(p)),
            [],
            'worker bundle must not inline Shiki language grammars or built-in themes',
        );

        const replies = [];
        let nextReply = Promise.withResolvers();
        const context = {
            TextEncoder,
            TextDecoder,
            Uint8Array,
            Uint16Array,
            Uint32Array,
            Int32Array,
            Float64Array,
            ArrayBuffer,
            DataView,
            WebAssembly,
            Blob,
            DecompressionStream,
            Response,
            URL,
            atob,
            btoa,
            performance,
            setTimeout,
            clearTimeout,
            queueMicrotask,
            console,
            postMessage: (message) => {
                const reply = structuredClone(message);
                replies.push(reply);
                nextReply.resolve(reply);
            },
        };
        context.self = context;
        context.globalThis = context;
        runInNewContext(await readFile(built.outputFile, 'utf8'), context);

        const tsGrammar = (await import(pathToFileURL(require.resolve('@shikijs/langs/typescript')).href)).default;
        const theme = {
            name: 'happier-test-light',
            type: 'light',
            fg: '#24292f',
            bg: '#ffffff',
            settings: [
                { settings: { foreground: '#24292f', background: '#ffffff' } },
                { scope: ['keyword', 'storage.type'], settings: { foreground: '#123456' } },
                { scope: ['constant.numeric'], settings: { foreground: '#0550ae' } },
            ],
        };

        context.onmessage({
            data: {
                id: 1,
                type: 'tokenizeLines',
                languageId: 'typescript',
                themeId: theme.name,
                code: 'const answer = 42;',
                lineCount: 1,
                theme,
                grammars: tsGrammar,
            },
        });
        const tokens = await nextReply.promise;

        assert.equal(replies.length, 1);
        assert.equal(tokens.ok, true, tokens.error);
        assert.equal(replies[0].id, 1);
        assert.equal(replies[0].tokensByLine[0].map((t) => t.text).join(''), 'const answer = 42;');
        assert.equal(replies[0].tokensByLine[0].find((t) => t.text === 'const')?.color, '#123456');

        nextReply = Promise.withResolvers();
        context.onmessage({
            data: {
                id: 2,
                type: 'tokenizeScopeLines',
                languageId: 'typescript',
                themeId: theme.name,
                lines: ['export class Box {', '  read(): void {}', '}'],
            },
        });
        const scope = await nextReply.promise;

        assert.equal(replies.length, 2);
        assert.equal(scope.ok, true, scope.error);
        assert.equal(replies[1].scopeLines[0].find((t) => t.text === 'Box')?.column, 13);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
