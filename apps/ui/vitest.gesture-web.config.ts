import { createRequire } from 'node:module';
import { mergeConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import base, { GESTURE_WEB_INTEGRATION_INCLUDE_GLOB } from './vitest.config';

const requirePackageDependency = createRequire(new URL('./package.json', import.meta.url));

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Exercise the shipped web recognizer, not the callback-recording native test adapter.
const config = mergeConfig(base, {
    resolve: {
        extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.js', '.jsx', '.json'],
        alias: [
            { find: /^react-native-gesture-handler$/, replacement: requirePackageDependency.resolve('react-native-gesture-handler/src/index.ts') },
            { find: /^react-native$/, replacement: requirePackageDependency.resolve('react-native-web/dist/index.js') },
        ],
    },
    test: {
        environment: 'jsdom',
        setupFiles: [resolve('./sources/dev/testkit/runtime/gestureWebSetup.ts')],
        server: { deps: { inline: [/react-native-gesture-handler/, /react-native-web/] } },
    },
});

// Vite merges arrays, so replace (rather than append to) the ordinary suite inventory.
config.test!.include = [GESTURE_WEB_INTEGRATION_INCLUDE_GLOB];
config.test!.exclude = [];
export default config;
