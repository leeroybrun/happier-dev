import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { getConfig } = require('expo/config');
const { withPlugins } = require('expo/config-plugins');
const xcode = require('xcode');
const appRoot = fileURLToPath(new URL('../../', import.meta.url));

// Run the configured widget plugins against Expo's template project in a disposable iOS tree.
async function configuredWidgetTarget(t) {
    const projectRoot = await mkdtemp(join(tmpdir(), 'happier-expo-widget-project-'));
    t.after(() => rm(projectRoot, { recursive: true, force: true }));
    const platformProjectRoot = join(projectRoot, 'ios');
    const widgetSourceRoot = join(projectRoot, 'widgets/native');
    await mkdir(platformProjectRoot, { recursive: true });
    await mkdir(widgetSourceRoot, { recursive: true });
    await copyFile(new URL('./fixtures/iosPodDeploymentTargetFloor/Podfile', import.meta.url), join(platformProjectRoot, 'Podfile'));
    await copyFile(join(appRoot, 'widgets/native/LiveActivity.xcstrings'), join(widgetSourceRoot, 'LiveActivity.xcstrings'));

    const { exp } = getConfig(appRoot);
    const buildProperties = exp.plugins.find(entry => Array.isArray(entry) && entry[0] === 'expo-build-properties');
    const widgets = exp.plugins.find(entry => Array.isArray(entry) && entry[0] === 'expo-widgets');
    assert.ok(buildProperties && widgets, 'The app config must include the build properties and widget plugins');
    const [, options] = widgets;
    const { liveActivity } = options;
    const widgetAssets = Object.fromEntries(
        Object.entries(liveActivity.svgAssets).map(([name, file]) => [name, resolve(appRoot, file)]),
    );
    const downstreamPlugins = exp.plugins.filter(entry =>
        entry === './plugins/withLiveActivityStrings.js' || entry === './plugins/withWidgetAccentColor.js');
    const config = withPlugins({ ...exp, _internal: { projectRoot } }, [
        [require.resolve('expo-build-properties/app.plugin.js'), buildProperties[1]],
        [require.resolve('expo-widgets/app.plugin.js'), {
            ...options,
            liveActivity: {
                ...liveActivity,
                sourceFiles: liveActivity.sourceFiles.map(file => resolve(appRoot, file)),
                svgAssets: widgetAssets,
            },
        }],
        ...downstreamPlugins.map(plugin => resolve(appRoot, plugin)),
    ]);
    const request = {
        projectRoot, platformProjectRoot, projectName: 'HelloWorld',
        platform: 'ios', introspect: false,
    };
    const properties = await config.mods.ios.podfileProperties({
        ...config, modRawConfig: config, modResults: {},
        modRequest: { ...request, modName: 'podfileProperties' },
    });
    await config.mods.ios.dangerous({
        ...config, modRawConfig: config, modResults: {},
        modRequest: { ...request, modName: 'dangerous' },
    });
    const project = xcode.project(fileURLToPath(new URL('./fixtures/expo55/project.pbxproj', import.meta.url)));
    project.parseSync();
    const result = await config.mods.ios.xcodeproj({
        ...config, modRawConfig: config, modResults: project,
        modRequest: { ...request, modName: 'xcodeproj' },
    });
    const configurations = Object.values(result.modResults.pbxXCBuildConfigurationSection())
        .filter(value => typeof value === 'object' && value.buildSettings?.INFOPLIST_FILE === 'ExpoWidgetsTarget/Info.plist');
    return { platformProjectRoot, properties, configurations };
}

test('configured widget target can import pods compiled at the canonical deployment floor', async (t) => {
    // No target-generation or floor decisions are mocked.
    const { properties, configurations } = await configuredWidgetTarget(t);
    assert.ok(configurations.length > 0, 'The real widget plugin must generate its target');
    assert.deepEqual(
        [...new Set(configurations.map(value => value.buildSettings.IPHONEOS_DEPLOYMENT_TARGET.replaceAll('"', '')))],
        [properties.modResults['ios.deploymentTarget']],
    );
});

test('the widget extension names an ink accent colour, so the configuration picker is not system blue', async (t) => {
    const { platformProjectRoot, configurations } = await configuredWidgetTarget(t);
    assert.ok(configurations.length > 0, 'The real widget plugin must generate its target');
    assert.deepEqual(
        [...new Set(configurations.map(value => value.buildSettings.ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME))],
        ['AccentColor'],
    );
    const colorSet = join(platformProjectRoot, 'ExpoWidgetsTarget/LiveActivityAssets.xcassets/AccentColor.colorset/Contents.json');
    const { colors } = JSON.parse(await readFile(colorSet, 'utf8'));
    assert.deepEqual(colors.map(({ appearances, color }) => [appearances?.[0]?.value ?? 'any', color.components.red]),
        [['any', '0x00'], ['dark', '0xFF']]);
});
