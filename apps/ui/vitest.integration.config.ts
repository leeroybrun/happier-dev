import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import tsconfigPaths from 'vite-tsconfig-paths';

import baseConfig, { GESTURE_WEB_INTEGRATION_INCLUDE_GLOB } from './vitest.config';
import { serverWorkspacePackageSourcesPlugin } from '../server/vitestWorkspacePackageResolution';
import { resolveVitestFeatureTestExcludeGlobs } from '../../scripts/testing/featureTestGating';

const requirePackageDependency = createRequire(new URL('./package.json', import.meta.url));

const packageRoot = fileURLToPath(new URL('.', import.meta.url));
const resolve = (...paths: string[]) => resolvePath(packageRoot, ...paths);

const base = baseConfig as any;
const integrationAliases = Array.isArray(base.resolve?.alias)
    ? [
        // The Expo TypeScript project maps React's public entries to declarations.
        // Resolve those entries to the installed runtime before applying project paths.
        ...['react', 'react/jsx-runtime', 'react/jsx-dev-runtime'].map((specifier) => ({
            find: specifier === 'react' ? /^react$/ : specifier,
            replacement: requirePackageDependency.resolve(specifier),
        })),
        {
            // tsconfigPaths otherwise routes this runtime import to the compiler-only
            // declaration mapping in tsconfig.json. Exercise the installed web entry.
            find: /^react-native-unistyles$/,
            replacement: resolvePath(dirname(requirePackageDependency.resolve('react-native-unistyles/package.json')), 'lib/module/index.js'),
        },
        ...base.resolve.alias.filter((entry: unknown) => (
            !entry
            || typeof entry !== 'object'
            || !('find' in entry)
            || (entry as { find?: unknown }).find !== '@'
        )),
    ]
    : base.resolve?.alias;

/**
 * Harnesses that must run against Legend's NATIVE build.
 *
 * `@legendapp/list/react-native` publishes conditional exports whose `react-native` condition is
 * only selected by Metro. Under Node/Vite resolution the subpath falls through to
 * `./react-native.web.mjs`, so anything importing the package specifier here silently mounts the
 * DOM implementation. Selecting the build is a whole-run resolution decision - one Vite server
 * cannot hand the web harnesses the web artifact and the native harnesses the native one - so this
 * config disowns the native glob and `vitest.legend-native.config.ts` owns it instead.
 */
export const NATIVE_LEGEND_INTEGRATION_INCLUDE_GLOB = 'sources/**/*.native.real.integration.test.{ts,tsx}';

/**
 * Harnesses that must run the SHIPPED native path: the native build AND `Platform.OS === 'ios'`
 * AND New Architecture ON. Owned by `vitest.legend-fabric.config.ts`.
 *
 * Declared here, next to the glob it deliberately overlaps, because both lane configs need it and
 * importing it across them would make the two configs cyclic. Note the overlap is intentional: this
 * pattern also matches `NATIVE_LEGEND_INTEGRATION_INCLUDE_GLOB`, so the exclusion already written
 * below keeps these files out of the web-resolving run, and the native lane excludes them too.
 */
export const SHIPPED_NATIVE_LEGEND_INCLUDE_GLOB = 'sources/**/*.fabric.native.real.integration.test.{ts,tsx}';

export default defineConfig({
    // The same JSX transform as the unit lane: published TSX icon leaves omit React imports.
    esbuild: base.esbuild,
    define: base.define,
    optimizeDeps: base.optimizeDeps,
    plugins: [
        ...(base.plugins ?? []),
        serverWorkspacePackageSourcesPlugin,
        // This real composed lane intentionally imports the production server
        // grant route and CLI admission verifier. Resolve each app's `@/`
        // imports against its own project, as the existing server integration
        // runner already does for cross-app source tests.
        tsconfigPaths({
            projects: [
                resolve('./tsconfig.vitest.json'),
                resolve('../server/tsconfig.json'),
                resolve('../cli/tsconfig.vitest.json'),
            ],
        }),
    ],
    test: {
        ...(base.test ?? {}),
        server: {
            ...(base.test?.server ?? {}),
            deps: {
                ...(base.test?.server?.deps ?? {}),
                // The native applied-source guard imports Legend's native ESM artifact directly;
                // inline it so Vite can route its react-native imports through the node-safe alias.
                inline: [
                    ...(base.test?.server?.deps?.inline ?? []),
                    /@legendapp\/list/,
                ],
            },
        },
        // Integration tests are relatively few but heavy. Running them in a single thread is
        // more stable than the default multi-process fork pool under long-running SCM tests.
        pool: 'threads',
        maxWorkers: 1,
        fileParallelism: false,
        include: [
            'sources/**/*.integration.test.{ts,tsx}',
            'sources/**/*.real.integration.test.{ts,tsx}',
            'sources/**/*.integration.spec.{ts,tsx}',
            'sources/**/*.e2e.test.{ts,tsx}',
        ],
        exclude: [
            ...resolveVitestFeatureTestExcludeGlobs(),
            // Owned by `vitest.legend-native.config.ts` (see the glob's docs above). Left in this
            // run, a native harness that imports the package specifier resolves Legend's web build
            // and fails in `commitLayoutEffects` with `target.addEventListener is not a function` -
            // a resolution error wearing a red badge.
            NATIVE_LEGEND_INTEGRATION_INCLUDE_GLOB,
            // The real web recognizer needs the jsdom and platform aliases in the gesture lane.
            GESTURE_WEB_INTEGRATION_INCLUDE_GLOB,
            // Its dedicated lane prepares the real daemon's native launch prerequisites.
            'sources/sync/ops/actions/ownFullCloudBotCopyE2ee.composed.real.integration.test.ts',
        ],
        testTimeout: 120_000,
        hookTimeout: 120_000,
    },
    resolve: {
        ...(base.resolve ?? {}),
        // `vite-tsconfig-paths` above owns each app's broad `@/` mapping in
        // this cross-app lane; preserve every narrower platform/test alias.
        alias: integrationAliases,
    },
});
