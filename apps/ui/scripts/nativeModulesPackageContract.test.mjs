import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getConfig } from '@expo/config';
import { pnpmPatchAppliesToVersion, readPnpmPatches } from '../tools/postinstall/pnpmPatches.mjs';
import { resolveEasBuildProfileEnv } from '../../../scripts/pipeline/expo/resolve-eas-build-profile-env.mjs';
import { collectWorkspacePackageJsonPaths } from '../../stack/scripts/utils/proc/workspace_package_manifests.mjs';

const execFile = promisify(execFileCallback);

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = dirname(scriptsDir);
const repoRoot = dirname(dirname(appRoot));
const nodeRequire = createRequire(import.meta.url);

async function readJson(path) {
    return JSON.parse(await readFile(path, 'utf-8'));
}

async function readText(path) {
    return readFile(path, 'utf-8');
}

function extractPodspecFileList(podspec, property) {
    const assignment = podspec.match(new RegExp(`^\\s*s\\.${property}\\s*=\\s*([\\s\\S]*?)(?=^\\s*s\\.|^end\\b)`, 'm'));
    assert.ok(assignment, `Expected podspec to assign ${property}`);
    return new Set([...assignment[1].matchAll(/'([^']+)'/g)].map((match) => match[1]));
}

async function pathExists(path) {
    try {
        await access(path);
        return true;
    } catch {
        return false;
    }
}

function extractQuotedEventNames(source) {
    const eventsMatch = source.match(/Events\(([^)]*)\)/s);
    assert.ok(eventsMatch);
    return [...eventsMatch[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort();
}

function extractTerminalNativeTsEventNames(source) {
    const tsEventsMatch = source.match(/TERMINAL_NATIVE_EVENT_NAMES[^=]*=\s*\[([\s\S]*?)\]/);
    assert.ok(tsEventsMatch);
    return [...tsEventsMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]).sort();
}

function normalizeHappierWorkspaceToken(packageName) {
    const raw = String(packageName ?? '').trim();
    return raw.startsWith('@happier-dev/') ? raw.slice('@happier-dev/'.length) : raw;
}

function parseScopeTokens(rawScope) {
    return new Set(
        String(rawScope ?? '')
            .split(/[,\s]+/g)
            .map((token) => token.trim())
            .filter(Boolean),
    );
}

function readOptionalNativeModuleExclusions(config) {
    const plugin = config?.plugins?.find((entry) => Array.isArray(entry) && entry[0] === './plugins/withNativeModuleAutolinking.js');
    assert.ok(plugin, 'Expected the native autolinking prebuild configuration');
    return plugin[1].excludedModules;
}

async function findUiFirstPartyNativeExpoModules() {
    const appPackageJson = await readJson(join(appRoot, 'package.json'));
    const workspacePackageJsonPaths = await collectWorkspacePackageJsonPaths(repoRoot);
    const appDependencies = {
        ...(appPackageJson.dependencies ?? {}),
        ...(appPackageJson.optionalDependencies ?? {}),
    };
    const modules = [];

    for (const packageJsonPath of workspacePackageJsonPaths) {
        const workspacePath = dirname(packageJsonPath).slice(repoRoot.length + 1);
        const expoModuleConfigPath = join(repoRoot, workspacePath, 'expo-module.config.json');
        if (!(await pathExists(packageJsonPath)) || !(await pathExists(expoModuleConfigPath))) continue;

        const packageJson = await readJson(packageJsonPath);
        if (typeof packageJson?.name !== 'string' || !packageJson.name.startsWith('@happier-dev/')) continue;
        if (!Object.prototype.hasOwnProperty.call(appDependencies, packageJson.name)) continue;

        modules.push({
            packageName: packageJson.name,
            workspacePath,
        });
    }

    return modules.sort((a, b) => a.packageName.localeCompare(b.packageName));
}

async function searchAutolinkedModules(platform) {
    const packagePath = nodeRequire.resolve('expo-modules-autolinking/package.json');
    const pkg = await readJson(packagePath);
    const binaryPath = join(dirname(packagePath), pkg.bin['expo-modules-autolinking']);
    const { stdout } = await execFile(process.execPath, [binaryPath, 'search', '--platform', platform, '--json'], {
        cwd: appRoot,
    });

    return JSON.parse(stdout);
}

async function loadAppConfigWithNativeFlags(options) {
    const previousNativeSsh = process.env.HAPPIER_ENABLE_NATIVE_SSH;
    const previousTerminalNative = process.env.HAPPIER_ENABLE_TERMINAL_NATIVE;
    if (options.nativeSsh !== undefined) {
        process.env.HAPPIER_ENABLE_NATIVE_SSH = options.nativeSsh;
    }
    if (options.terminalNative !== undefined) {
        process.env.HAPPIER_ENABLE_TERMINAL_NATIVE = options.terminalNative;
    }
    try {
        const resolved = nodeRequire.resolve(join(appRoot, 'app.config.js'));
        delete nodeRequire.cache[resolved];
        return getConfig(appRoot, { skipSDKVersionRequirement: true, isPublicConfig: true }).exp;
    } finally {
        if (previousNativeSsh === undefined) {
            delete process.env.HAPPIER_ENABLE_NATIVE_SSH;
        } else {
            process.env.HAPPIER_ENABLE_NATIVE_SSH = previousNativeSsh;
        }
        if (previousTerminalNative === undefined) {
            delete process.env.HAPPIER_ENABLE_TERMINAL_NATIVE;
        } else {
            process.env.HAPPIER_ENABLE_TERMINAL_NATIVE = previousTerminalNative;
        }
    }
}

async function loadAppConfigWithNativeSshFlag(value) {
    return loadAppConfigWithNativeFlags({ nativeSsh: value, terminalNative: '1' });
}

test('composer input is autolinked on both native platforms with a new binary runtime', async () => {
    const moduleRoot = join(appRoot, 'modules', 'happier-composer-input');
    const config = await readJson(join(moduleRoot, 'expo-module.config.json'));
    assert.deepEqual(config.platforms.slice().sort(), ['android', 'ios']);
    assert.deepEqual(config.ios.modules, ['HappierComposerInputModule']);
    assert.deepEqual(config.android.modules, ['dev.happier.composerinput.HappierComposerInputModule']);
    const appPackage = await readJson(join(appRoot, 'package.json'));
    assert.notEqual(appPackage.happierExpoRuntimeVersion, '0.3.1-native', 'new composer view requires a new native binary runtime');
    const nativeModuleSources = await Promise.all([
        readText(join(moduleRoot, 'ios', 'HappierComposerInputModule.swift')),
        readText(join(moduleRoot, 'android', 'src', 'main', 'java', 'dev', 'happier', 'composerinput', 'HappierComposerInputModule.kt')),
    ]);
    const jsProps = await readText(join(appRoot, 'sources/components/ui/forms/nativeComposerInput.ts'));
    const expectedEvents = [...jsProps.matchAll(/^\s+(onComposer\w+)\??:/gm)].map((match) => match[1]).sort();
    assert.ok(expectedEvents.includes('onComposerHistoryDiscard'));
    assert.ok(expectedEvents.includes('onComposerPaste'));
    for (const source of nativeModuleSources) {
        assert.deepEqual(extractQuotedEventNames(source), expectedEvents);
        for (const name of ['focus', 'blur', 'setTextAndSelection', 'setSelection', 'offsetAtPoint', 'setDropCaret']) {
            assert.ok(source.includes(`AsyncFunction("${name}")`), `native composer command ${name} is exported`);
        }
    }
    for (const platform of ['ios', 'android']) {
        const modules = await searchAutolinkedModules(platform);
        assert.ok(modules['happier-composer-input'], `composer input must autolink on ${platform}`);
    }
});

test('iOS autolinking compiles the patched notification response owner from source', async () => {
    const { createAutolinkingOptionsLoader } = nodeRequire('expo-modules-autolinking/build/commands/autolinkingOptions');
    const loader = createAutolinkingOptionsLoader({ projectRoot: appRoot });
    const options = await loader.getPlatformOptions('ios');
    assert.ok(options.buildFromSource?.includes('expo-notifications'),
        'precompiled ExpoNotifications would omit the patched live response completion and admission APIs');
});

test('apps/ui fast test lane includes the native modules package contract check', async () => {
    const packageJson = await readJson(join(appRoot, 'package.json'));
    // `scripts.test` is only the Stack executor indirection
    // (`hstack-exec --script=test:local`); the executed lane body — and therefore
    // the file list this contract is about — lives in `scripts['test:local']`.
    // Reading `scripts.test` made this assertion unsatisfiable.
    const testScript = packageJson?.scripts?.['test:local'];

    assert.equal(typeof testScript, 'string');
    assert.match(testScript, /nativeModulesPackageContract\.test\.mjs/);
});

test('React Native carries the upstream Xcode 26 fmt fix and a version-matched Happier patch', async () => {
    const appPackageJson = await readJson(join(appRoot, 'package.json'));
    const installedReactNativePackageJsonPath = nodeRequire.resolve('react-native/package.json');
    const installedReactNativeRoot = dirname(installedReactNativePackageJsonPath);
    const installedReactNativePackageJson = await readJson(installedReactNativePackageJsonPath);
    const reactNativeVersion = appPackageJson.dependencies?.['react-native'];

    assert.equal(installedReactNativePackageJson.version, reactNativeVersion);

    const fmtPodspec = await readText(
        join(installedReactNativeRoot, 'third-party-podspecs', 'fmt.podspec'),
    );
    const follyPodspec = await readText(
        join(installedReactNativeRoot, 'third-party-podspecs', 'RCT-Folly.podspec'),
    );

    assert.match(fmtPodspec, /spec\.version = "12\.1\.0"/);
    assert.match(fmtPodspec, /:tag => "12\.1\.0"/);
    assert.match(follyPodspec, /spec\.dependency "fmt", "12\.1\.0"/);
    const patch = readPnpmPatches(repoRoot).find(
        candidate => candidate.packageName === 'react-native' && pnpmPatchAppliesToVersion(candidate, reactNativeVersion),
    );
    assert.ok(patch && await pathExists(patch.patchFile), 'the Happier React Native patch must track the installed package version');
});

test('React Native Gradle plugin uses the Gradle-9-compatible Foojay resolver', async () => {
    const appPackageJson = await readJson(join(appRoot, 'package.json'));
    const reactNativeVersion = appPackageJson.dependencies?.['react-native'];
    const gradlePluginPackageJsonPath = nodeRequire.resolve('@react-native/gradle-plugin/package.json');
    const gradlePluginPackageJson = await readJson(gradlePluginPackageJsonPath);

    assert.equal(gradlePluginPackageJson.version, reactNativeVersion);
    const settings = await readText(join(dirname(gradlePluginPackageJsonPath), 'settings.gradle.kts'));
    assert.match(settings, /id\("org\.gradle\.toolchains\.foojay-resolver-convention"\)\.version\("1\.0\.0"\)/);
});

test('sherpa-native declares Expo module metadata consistent with sibling native modules', async () => {
    const audioStreamPackageRoot = join(repoRoot, 'packages', 'audio-stream-native');
    const sherpaPackageRoot = join(repoRoot, 'packages', 'sherpa-native');

    const audioStreamPackageJson = await readJson(join(audioStreamPackageRoot, 'package.json'));
    const sherpaPackageJson = await readJson(join(sherpaPackageRoot, 'package.json'));
    const sherpaModuleConfig = await readJson(join(sherpaPackageRoot, 'expo-module.config.json'));
    const sharedExpoNativeFiles = audioStreamPackageJson.files;
    const sherpaSharedFiles = sherpaPackageJson.files.filter((entry) => sharedExpoNativeFiles.includes(entry));
    const sherpaIntentionalExtras = sherpaPackageJson.files.filter((entry) => !sharedExpoNativeFiles.includes(entry));

    assert.deepEqual(
        sherpaSharedFiles,
        sharedExpoNativeFiles,
        'sherpa-native should retain the shared Expo-native package surface used by sibling modules',
    );
    assert.deepEqual(
        sherpaIntentionalExtras,
        ['common', 'scripts'],
        'sherpa-native should only extend the shared Expo-native package surface with its common C++ headers and build scripts',
    );
    assert.deepEqual(sherpaModuleConfig, {
        name: 'HappierSherpaNative',
        platforms: ['ios', 'android'],
        ios: {
            modules: ['HappierSherpaNativeModule'],
        },
        android: {
            modules: ['dev.happier.sherpa.HappierSherpaNativeModule'],
        },
    });
});

test('sherpa-native iOS ASR bridge delegates stream lifetime to the shared registry', async () => {
    const source = await readText(join(
        repoRoot,
        'packages',
        'sherpa-native',
        'ios',
        'HappierSherpaOnlineAsrEngine.mm',
    ));

    assert.doesNotMatch(source, /config\.decoder_config\./);
    assert.doesNotMatch(source, /config\.endpoint_config\./);
    assert.doesNotMatch(source, /wrapper->_/);
    assert.match(source, /^#import "HappierSherpaAsrStreamRegistry\.h"$/m);
    assert.match(
        source,
        /happier_sherpa::AsrStreamRegistry<const SherpaOnnxOnlineRecognizer, const SherpaOnnxOnlineStream>/,
    );
});

test('ssh-native declares Expo module metadata and package surface', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const sshPackageJson = await readJson(join(sshPackageRoot, 'package.json'));
    const sshModuleConfig = await readJson(join(sshPackageRoot, 'expo-module.config.json'));

    assert.equal(sshPackageJson.name, '@happier-dev/ssh-native');
    assert.equal(sshPackageJson.private, true);
    assert.deepEqual(sshPackageJson.files, [
        'src',
        'ios/HappierSshNativeModule.swift',
        'ios/HappierSshNativeBridge.swift',
        'ios/HappierSshNative.podspec',
        'android/build.gradle',
        'android/src',
        'rust/happier-ssh-native/Cargo.toml',
        'rust/happier-ssh-native/Cargo.lock',
        'rust/happier-ssh-native/src',
        'scripts',
        'expo-module.config.json',
        'package.json',
        'README.md',
    ]);
    assert.deepEqual(sshModuleConfig, {
        name: 'HappierSshNative',
        platforms: ['ios', 'android'],
        ios: {
            modules: ['HappierSshNativeModule'],
        },
        android: {
            modules: ['dev.happier.ssh.HappierSshNativeModule'],
        },
    });
});

test('ssh-native ships the selected russh core instead of platform-split SSH engines', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidBuildGradle = await readText(join(sshPackageRoot, 'android', 'build.gradle'));
    const iosPodspec = await readText(join(sshPackageRoot, 'ios', 'HappierSshNative.podspec'));
    const rustCargoToml = await readText(join(
        sshPackageRoot,
        'rust',
        'happier-ssh-native',
        'Cargo.toml',
    ));

    assert.doesNotMatch(androidBuildGradle, /jsch/i);
    assert.doesNotMatch(iosPodspec, /NMSSH/);
    assert.match(rustCargoToml, /russh/);
    assert.match(rustCargoToml, /aws-lc-rs/);
});

test('ssh-native bridges cancellation into the selected Rust core', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidBridge = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeBridge.kt',
    ));
    const iosBridge = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeBridge.swift'));
    const rustLib = await readText(join(
        sshPackageRoot,
        'rust',
        'happier-ssh-native',
        'src',
        'lib.rs',
    ));

    assert.doesNotMatch(androidBridge, /fun cancelRequest\(requestId: String\) \{\s*\}/);
    assert.doesNotMatch(iosBridge, /func cancelRequest\(requestId: String\) \{\s*\}/);
    assert.doesNotMatch(androidBridge, /contains\(requestId\)/);
    assert.doesNotMatch(iosBridge, /contains\(requestId\)/);
    assert.match(rustLib, /happier_ssh_native_cancel_request_json/);
});

test('ssh-native Android Rust build script resolves the NDK host tag per build host', async () => {
    const script = await readText(join(
        repoRoot,
        'packages',
        'ssh-native',
        'scripts',
        'build-rust-android.sh',
    ));

    assert.doesNotMatch(script, /^HOST_TAG="darwin-x86_64"/m);
    assert.match(script, /uname -s/);
    assert.match(script, /linux-x86_64/);
    assert.match(script, /darwin-x86_64/);
});

test('ssh-native iOS Rust build script exports every Swift bridge FFI symbol', async () => {
    const script = await readText(join(
        repoRoot,
        'packages',
        'ssh-native',
        'scripts',
        'build-rust-ios.sh',
    ));

    assert.match(script, /happier_ssh_native_exec_json/);
    assert.match(script, /happier_ssh_native_stdout_callback/);
    assert.match(script, /happier_ssh_native_exec_json_streaming/);
    assert.match(script, /happier_ssh_native_start_loopback_tunnel_json/);
    assert.match(script, /happier_ssh_native_stop_loopback_tunnel_json/);
    assert.match(script, /happier_ssh_native_cancel_request_json/);
    assert.match(script, /happier_ssh_native_free_string/);
});

test('ssh-native iOS Rust build script gives simulator and device libraries the same binary name', async () => {
    const script = await readText(join(
        repoRoot,
        'packages',
        'ssh-native',
        'scripts',
        'build-rust-ios.sh',
    ));

    assert.doesNotMatch(script, /libhappier_ssh_native_sim\.a/);
    assert.match(script, /SIM_UNIVERSAL=.*libhappier_ssh_native\.a/);
});

test('ssh-native native bridges emit progress events, host-key prompts, and auth prompts', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidBridge = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeBridge.kt',
    ));
    const iosBridge = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeBridge.swift'));

    assert.match(androidBridge, /sendEvent\("progress"/);
    assert.match(androidBridge, /"hostKeyPrompt"/);
    assert.match(androidBridge, /"authPrompt"/);
    assert.match(androidBridge, /module\.sendEvent\(eventName/);
    assert.match(androidBridge, /respondToAuthPrompt/);
    assert.match(iosBridge, /sendEvent\("progress"/);
    assert.match(iosBridge, /"hostKeyPrompt"/);
    assert.match(iosBridge, /"authPrompt"/);
    assert.match(iosBridge, /module\.sendEvent\(eventName/);
    assert.match(iosBridge, /respondToAuthPrompt/);
});

test('ssh-native iOS runs blocking Rust SSH work off the Expo async function queue', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const iosModule = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeModule.swift'));
    const iosBridge = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeBridge.swift'));

    assert.match(iosModule, /AsyncFunction\("exec"\)\s*\{[^}]*async throws/s);
    assert.match(iosModule, /AsyncFunction\("startLoopbackTunnel"\)\s*\{[^}]*async throws/s);
    assert.match(iosModule, /HappierSshNativeBridge\.execAsync/);
    assert.match(iosModule, /HappierSshNativeBridge\.startLoopbackTunnelAsync/);
    assert.match(iosBridge, /DispatchQueue\(\s*label:\s*"dev\.happier\.ssh-native\.rust-work"/s);
    assert.match(iosBridge, /withCheckedThrowingContinuation/);
});

test('ssh-native Android runs blocking Rust SSH work off the Expo async function queue', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidModule = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeModule.kt',
    ));
    const androidBridge = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeBridge.kt',
    ));

    assert.match(androidModule, /SuspendBody/);
    assert.match(androidModule, /Dispatchers\.IO/);
    assert.match(androidModule, /withContext\(Dispatchers\.IO\)/);
    assert.match(androidBridge, /CompletableFuture/);
});

test('ssh-native package excludes generated build artifacts from pack surfaces', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const npmIgnore = await readText(join(sshPackageRoot, '.npmignore'));

    assert.match(npmIgnore, /^rust\/happier-ssh-native\/target$/m);
    assert.match(npmIgnore, /^ios\/vendor$/m);
    assert.match(npmIgnore, /^android\/build$/m);
});

test('ssh-native Rust tunnel keeps accepting clients when one direct-tcpip channel fails', async () => {
    const tunnelSource = await readText(join(
        repoRoot,
        'packages',
        'ssh-native',
        'rust',
        'happier-ssh-native',
        'src',
        'tunnel.rs',
    ));

    assert.doesNotMatch(tunnelSource, /channel_open_direct_tcpip\([\s\S]*?\)\.await\?/);
    assert.match(tunnelSource, /continue/);
});

test('ssh-native native bridges use a stable host-key-untrusted code when host trust prompts time out', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidBridge = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeBridge.kt',
    ));
    const iosBridge = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeBridge.swift'));

    assert.match(androidBridge, /"host-key-untrusted"/);
    assert.match(androidBridge, /"SSH host key trust prompt timed out\."/);
    assert.match(iosBridge, /"host-key-untrusted"/);
    assert.match(iosBridge, /"SSH host key trust prompt timed out\."/);
});

test('ssh-native native bridges distinguish rejected host-key prompts from untrusted timeouts', async () => {
    const sshPackageRoot = join(repoRoot, 'packages', 'ssh-native');
    const androidBridge = await readText(join(
        sshPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'ssh',
        'HappierSshNativeBridge.kt',
    ));
    const iosBridge = await readText(join(sshPackageRoot, 'ios', 'HappierSshNativeBridge.swift'));

    assert.match(androidBridge, /NativeSshException\("host-key-rejected",\s*"SSH host key trust was declined\."/);
    assert.match(iosBridge, /nativeSshError\(code:\s*"host-key-rejected",\s*message:\s*"SSH host key trust was declined\."/);
});

test('HAPPIER_ENABLE_NATIVE_SSH controls Expo autolinking exclusion for ssh-native', async () => {
    const disabledConfig = await loadAppConfigWithNativeSshFlag('0');
    assert.deepEqual(
        readOptionalNativeModuleExclusions(disabledConfig),
        ['@happier-dev/ssh-native'],
    );

    const enabledConfig = await loadAppConfigWithNativeSshFlag('1');
    assert.deepEqual(readOptionalNativeModuleExclusions(enabledConfig), []);
});

test('terminal-native declares Expo module metadata and gated package surface', async () => {
    const terminalPackageRoot = join(repoRoot, 'packages', 'terminal-native');

    assert.equal(
        await pathExists(join(terminalPackageRoot, 'package.json')),
        true,
        'terminal-native package must exist before it is added to app package manifests',
    );

    const terminalPackageJson = await readJson(join(terminalPackageRoot, 'package.json'));
    const terminalModuleConfig = await readJson(join(terminalPackageRoot, 'expo-module.config.json'));

    assert.equal(terminalPackageJson.name, '@happier-dev/terminal-native');
    assert.equal(terminalPackageJson.private, true);
    assert.equal(
        terminalPackageJson.scripts['build:ghosttykit:ios'],
        'node scripts/buildGhosttyKitIos.mjs',
    );
    assert.deepEqual(terminalPackageJson.files, [
        'native-renderers.json',
        'device-evidence-capture-authorities.json',
        'src',
        'ios/HappierTerminalNativeModule.swift',
        'ios/GhosttyRuntime.swift',
        'ios/GhosttySurfaceBridge.swift',
        'ios/GhosttySurfaceView.swift',
        'ios/GhosttyInput.swift',
        'ios/GhosttyLinks.swift',
        'ios/GhosttyAccessibility.swift',
        'ios/HappierTerminalNative.podspec',
        'ios/Resources',
        'ios/namespaceGhosttyWuffs.sh',
        'ios/Vendor/README.md',
        'ios/Vendor/NOTICE.md',
        'ios/Vendor/LICENSE-libghostty-spm.txt',
        'android/build.gradle',
        'android/consumer-rules.pro',
        'android/src',
        'android/termux/adapter-src',
        'android/termux/NOTICE.md',
        'android/termux/distribution',
        'scripts',
        'expo-module.config.json',
        'package.json',
        'README.md',
    ]);
    assert.deepEqual(terminalModuleConfig, {
        name: 'HappierTerminalNative',
        platforms: ['ios', 'android'],
        ios: {
            modules: ['HappierTerminalNativeModule'],
        },
        android: {
            modules: ['dev.happier.terminal.HappierTerminalNativeModule'],
        },
    });
    assert.equal(await pathExists(join(terminalPackageRoot, 'scripts', 'buildGhosttyKitIos.mjs')), true);
    const androidModule = await readText(join(
        terminalPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'HappierTerminalNativeModule.kt',
    ));
    const androidView = await readText(join(
        terminalPackageRoot,
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxView.kt',
    ));
    assert.match(androidModule, /View\(TermuxView::class\)/);
    assert.match(androidModule, /Name\("HappierTerminalNativeView"\)/);
    assert.match(androidModule, /Prop\("surfaceId"\)/);
    assert.match(androidView, /class TermuxView\([^)]*appContext: AppContext[^)]*\)\s*:\s*ExpoView\(context,\s*appContext\)/);
    for (const relativePath of [
        'ios/GhosttyRuntime.swift',
        'ios/GhosttySurfaceBridge.swift',
        'ios/GhosttySurfaceView.swift',
        'ios/GhosttyInput.swift',
        'ios/GhosttyLinks.swift',
        'ios/GhosttyAccessibility.swift',
        'ios/Vendor/NOTICE.md',
        'ios/Vendor/LICENSE-libghostty-spm.txt',
        'android/src/main/java/dev/happier/terminal/TermuxView.kt',
        'android/src/main/java/dev/happier/terminal/TermuxBridge.kt',
        'android/src/main/java/dev/happier/terminal/TermuxInput.kt',
        'android/src/main/java/dev/happier/terminal/TermuxSelection.kt',
        'android/src/main/java/dev/happier/terminal/TermuxAccessibility.kt',
    ]) {
        assert.equal(await pathExists(join(terminalPackageRoot, relativePath)), true, relativePath);
    }
});

test('terminal-native package excludes materialized native inputs while retaining adapter and license assets', async () => {
    const terminalPackageRoot = join(repoRoot, 'packages', 'terminal-native');
    const { stdout } = await execFile('npm', ['pack', '--dry-run', '--json'], {
        cwd: terminalPackageRoot,
        maxBuffer: 16 * 1024 * 1024,
    });
    const [pack] = JSON.parse(stdout);
    const paths = new Set(pack.files.map((entry) => entry.path));

    assert.equal(
        [...paths].some((path) => path.startsWith('android/termux/vendor/')),
        false,
        'ignored Termux source must be materialized during native prebuild, not redistributed in the workspace tarball',
    );
    assert.equal(
        [...paths].some((path) => path.includes('GhosttyKit.xcframework')),
        false,
        'the pinned Ghostty binary must be materialized during native prebuild, not redistributed in the workspace tarball',
    );
    assert.ok([...paths].some((path) => path.startsWith('android/termux/adapter-src/')));
    assert.ok(paths.has('android/termux/distribution/LICENSE-APACHE-2.0.txt'));
    assert.ok(paths.has('android/termux/distribution/NOTICE.txt'));
});

test('terminal-native records native renderer supply-chain gates', async () => {
    const terminalPackageRoot = join(repoRoot, 'packages', 'terminal-native');
    const rendererPolicy = await readJson(join(terminalPackageRoot, 'native-renderers.json'));
    const capturePolicy = await readJson(join(terminalPackageRoot, 'device-evidence-capture-authorities.json'));

    assert.equal(capturePolicy.schemaVersion, 2);
    assert.deepEqual(
        capturePolicy.authorities,
        [{
            id: 'internal-term-device-qa-20260828',
            publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA7JZJEjjvoppVHW56WRjm2ijp5QsHrwqnJmrCt7T43Rg=\n-----END PUBLIC KEY-----\n',
            validFrom: '2026-08-28T11:30:00Z',
            validUntil: '2026-08-30T23:59:59Z',
            scopes: [
                {
                    rendererId: 'ios-ghosttykit',
                    allowedBuildIds: ['term-build-7cb8c64aca34fdab2bea0a578dc93371'],
                },
                {
                    rendererId: 'android-termux',
                    allowedBuildIds: ['term-build-ecffc9a49b0c94353ec83ba1ea982357'],
                },
            ],
        }],
        'capture authority must remain bounded to the approved internal-QA builds and validity window',
    );
    assert.equal(rendererPolicy.iosGhostty.renderer, 'ios-ghosttykit');
    assert.equal(rendererPolicy.iosGhostty.integration, 'expo-module-libghostty-spm-vendored-xcframework');
    assert.equal(rendererPolicy.iosGhostty.artifact.path, 'ios/Vendor/GhosttyKit.xcframework');
    assert.equal(rendererPolicy.iosGhostty.artifact.source, 'libghostty-spm');
    assert.deepEqual(rendererPolicy.iosGhostty.artifact.requiredSlices, [
        'ios-arm64',
        'ios-arm64_x86_64-simulator',
    ]);
    assert.equal(rendererPolicy.iosGhostty.artifact.upstreamRelease, 'storage.1.2.4');
    assert.equal(
        rendererPolicy.iosGhostty.artifact.upstreamZipSha256,
        'f1484a5411559bf4a5b665b82a5bb91cb8a3ca2065467dc15202fb191d7a5c9d',
    );
    assert.equal(rendererPolicy.iosGhostty.upstream.observedCommit, 'c069f05e0a4ef50143e943e954ed75e52e947009');
    assert.equal(rendererPolicy.iosGhostty.upstream.observedPackageVersion, '1.2.4');
    assert.deepEqual(rendererPolicy.iosGhostty.artifact.linkCompatibility, {
        reactNativeSkiaWuffsIsolation: 'required',
        reactNativeQuickBase64SimdutfIsolation: 'required',
        buildPhase: 'ios/namespaceGhosttyWuffs.sh',
        reason: "Ghostty bundles Wuffs 0.4 and simdutf, while React Native Skia links Wuffs 0.3 and react-native-quick-base64 links simdutf 8.2.0; both pairs export overlapping symbols, so Ghostty's copies are made private before the final app link.",
    });
    assert.deepEqual(rendererPolicy.iosGhostty.license, {
        kind: 'MIT',
        bundledPath: 'ios/Vendor/LICENSE-libghostty-spm.txt',
        noticePath: 'ios/Vendor/NOTICE.md',
        sourceUrl: 'https://raw.githubusercontent.com/Lakr233/libghostty-spm/c069f05e0a4ef50143e943e954ed75e52e947009/LICENSE',
    });
    assert.equal(rendererPolicy.iosGhostty.referenceImplementations.libghosttySpm.referenceOnly, false);
    assert.ok(rendererPolicy.iosGhostty.gates.includes('pinned-libghostty-spm-version'));
    assert.ok(rendererPolicy.iosGhostty.gates.includes('checksum-pinned-artifact'));
	assert.ok(rendererPolicy.iosGhostty.gates.includes('react-native-skia-wuffs-isolation'));
	assert.ok(rendererPolicy.iosGhostty.gates.includes('custom-accessibility-model-or-webview-accessible-fallback'));

	assert.equal(rendererPolicy.androidTermux.renderer, 'android-termux');
	assert.equal(rendererPolicy.androidTermux.integration, 'expo-module-termux-emulator-renderer-remote-session');
	assert.match(rendererPolicy.androidTermux.upstream.observedCommit, /^[a-f0-9]{40}$/);
	assert.equal(rendererPolicy.androidTermux.license.kind, 'Apache-2.0');
	assert.equal(rendererPolicy.androidTermux.license.scope, 'terminal-view-and-terminal-emulator-exception-only');
	assert.equal(rendererPolicy.androidTermux.license.fullTermuxAppLicense, 'GPL-3.0-only');
	assert.equal(rendererPolicy.androidTermux.license.bundleFullTermuxApp, false);
	assert.equal(rendererPolicy.androidTermux.license.redistributionLicensePath, 'android/termux/distribution/LICENSE-APACHE-2.0.txt');
	assert.equal(rendererPolicy.androidTermux.license.redistributionLicenseSha256, 'a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2');
	assert.equal(rendererPolicy.androidTermux.license.redistributionNoticePath, 'android/termux/distribution/NOTICE.txt');
	assert.equal(rendererPolicy.androidTermux.license.redistributionNoticeSha256, '7b620f17bed368d6ffe6736b523aae0dcee22dd56fe5f40428811b64b71d6b9a');
    assert.equal(rendererPolicy.androidTermux.interactionModel.kind, 'happier-owned-remote-session-adapter');
    assert.deepEqual(rendererPolicy.androidTermux.interactionModel.uses, [
        'TerminalEmulator',
        'TerminalRenderer',
    ]);
    assert.equal(rendererPolicy.androidTermux.interactionModel.doesNotEmbed, 'process-backed Termux TerminalView widget');
    assert.ok(rendererPolicy.androidTermux.interactionModel.implementedInAdapter.includes('ime-commit-text'));
    assert.ok(rendererPolicy.androidTermux.interactionModel.implementedInAdapter.includes('hardware-key-escape-mapping'));
    assert.ok(rendererPolicy.androidTermux.interactionModel.implementedInAdapter.includes('mouse-tracking-and-scrollback'));
    assert.ok(rendererPolicy.androidTermux.interactionModel.implementedInAdapter.includes('long-press-drag-range-selection'));
    assert.ok(rendererPolicy.androidTermux.interactionModel.implementedInAdapter.includes('selected-range-rendering-and-copy'));
    assert.equal(rendererPolicy.androidTermux.interactionModel.remainingGaps.includes('selection-handles'), false);
    assert.ok(rendererPolicy.androidTermux.interactionModel.completedDeviceQa.includes('localized-accessibility-summary-and-actions'));
    assert.ok(rendererPolicy.androidTermux.interactionModel.completedDeviceQa.includes('renderer-crash-event'));
    assert.deepEqual(rendererPolicy.androidTermux.interactionModel.remainingGaps, []);
    assert.deepEqual(rendererPolicy.androidTermux.interactionModel.requiresDeviceQa, []);
    assert.equal(rendererPolicy.androidTermux.gates.includes('legal-product-approval'), false);
    assert.match(rendererPolicy.androidTermux.complianceBoundary.releaseSemantics, /no separate legal-approval build flag/);
    assert.ok(rendererPolicy.androidTermux.gates.includes('custom-accessibility-model-or-webview-accessible-fallback'));
});

test('terminal-native iOS runtime reports precise fail-closed availability reasons', async () => {
    const ghosttyRuntime = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'GhosttyRuntime.swift',
    ));

    assert.match(ghosttyRuntime, /"reason":\s*reason/);
    assert.match(ghosttyRuntime, /reason:\s*"artifact-missing"/);
    assert.match(ghosttyRuntime, /reason:\s*"package-proof-unaccepted"/);
    assert.match(ghosttyRuntime, /HAPPIER_TERMINAL_NATIVE_IOS_PACKAGE_PROOF_ACCEPTED/);
    assert.match(ghosttyRuntime, /HAPPIER_TERMINAL_NATIVE_IOS_CRASH_FALLBACK_PROVEN/);
    assert.match(ghosttyRuntime, /HAPPIER_TERMINAL_NATIVE_IOS_ACCESSIBILITY_NATIVE/);
    assert.match(ghosttyRuntime, /state:\s*\.available/);
    assert.match(ghosttyRuntime, /return "fallback-required"/);
    assert.doesNotMatch(ghosttyRuntime, /GhosttyKit is linked, but the host-managed Happier surface bridge is still proof-gated/);
});

test('terminal-native iOS Ghostty bridge is compiled only behind linked-artifact guards', async () => {
    const bridgeSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'GhosttySurfaceBridge.swift',
    ));

    assert.match(bridgeSource, /#if HAPPIER_TERMINAL_NATIVE_HAS_GHOSTTY/);
    assert.match(bridgeSource, /import libghostty/);
    assert.match(bridgeSource, /ghostty_surface_new/);
    assert.match(bridgeSource, /ghostty_surface_write_buffer/);
    assert.match(bridgeSource, /ghostty_surface_receive_buffer_cb/);
    assert.match(bridgeSource, /ghostty_surface_receive_resize_cb/);
    assert.match(bridgeSource, /let nextByteOffset = byteOffset \+ Int64\(bytes\.count\)/);
    assert.match(bridgeSource, /emitWriteAck\(nextByteOffset\)/);
});

test('terminal-native iOS Ghostty view owns text, delete, and pointer routing into Ghostty', async () => {
    const viewSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'GhosttySurfaceView.swift',
    ));
    const bridgeSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'GhosttySurfaceBridge.swift',
    ));

    assert.match(viewSource, /final class GhosttySurfaceView: ExpoView, UITextInput, UITextInputTraits/);
    assert.match(viewSource, /func insertText\(_ text: String\)/);
    assert.match(viewSource, /func deleteBackward\(\)/);
    assert.match(viewSource, /override func touchesBegan\(_ touches: Set<UITouch>, with event: UIEvent\?\)/);
    assert.match(viewSource, /override func touchesMoved\(_ touches: Set<UITouch>, with event: UIEvent\?\)/);
    assert.match(viewSource, /override func touchesEnded\(_ touches: Set<UITouch>, with event: UIEvent\?\)/);
    assert.match(viewSource, /submitText\(text\)/);
    assert.match(viewSource, /deleteBackward\(\)/);
    assert.match(viewSource, /handleTouch\(touch, phase:/);

    assert.match(bridgeSource, /func submitText\(_ text: String\) -> Bool/);
    assert.match(bridgeSource, /ghostty_surface_text/);
    assert.match(bridgeSource, /func deleteBackward\(\) -> Bool/);
    assert.match(bridgeSource, /func handleTouch\(_ touch: UITouch, phase: UITouch\.Phase\)/);
    assert.match(bridgeSource, /ghostty_surface_mouse_pos/);
    assert.match(bridgeSource, /ghostty_surface_mouse_button/);
});

test('terminal-native Android event payloads match the TypeScript native event contract', async () => {
    const callbacks = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxRemoteSession.kt',
    ));

    assert.doesNotMatch(callbacks, /"base64Bytes"\s+to/);
    assert.match(callbacks, /"data"\s+to/);
    assert.doesNotMatch(callbacks, /"message"\s+to/);
    assert.match(callbacks, /"reason"\s+to/);
    assert.match(callbacks, /"cols"\s+to\s+cols/);
    assert.match(callbacks, /"rows"\s+to\s+rows/);
    assert.match(callbacks, /"state"\s+to\s+"changed"/);
    assert.match(callbacks, /"state"\s+to\s+"cleared"/);
});

test('terminal-native Android surface creation attaches the Expo module event sink', async () => {
    const bridge = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxBridge.kt',
    ));
    const session = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxRemoteSession.kt',
    ));
    const surface = await readText(join(
        repoRoot,
        'apps',
        'ui',
        'sources',
        'components',
        'terminal',
        'native',
        'surface.native.tsx',
    ));

    assert.match(session, /fun attachEventSink\(eventSink: TermuxEventSink\)/);
    assert.match(session, /fun attachEventSink\(eventSink: TermuxEventSink\)\s*\{/);
    assert.match(bridge, /attachEventSink\(eventSink\)/);
    assert.match(bridge, /surfaces\[surfaceId\] = created/);
    assert.match(surface, /const requestNativeSurface = React\.useCallback/);
    assert.match(surface, /const subscriptions = TERMINAL_NATIVE_EVENT_NAMES[\s\S]*requestNativeSurface\(\);/);
    assert.match(surface, /onLayout=\{requestNativeSurface\}/);
});

test('terminal-native Android replays readiness after attaching an event sink to a view-created surface', async () => {
    const view = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxView.kt',
    ));
    const backedSession = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'termux',
        'adapter-src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'termux',
        'TermuxBackedRemoteSession.kt',
    ));
    const attachEventSinkDefinition = backedSession.match(
        /override fun attachEventSink\(eventSink: dev\.happier\.terminal\.TermuxEventSink\) \{[\s\S]*?\n  }\n\n  override fun focus/,
    )?.[0] ?? '';

    assert.match(view, /TermuxBridge\.createSurface\(surfaceId\)/);
    assert.match(attachEventSinkDefinition, /callbacks\.attachEventSink\(eventSink\)/);
    assert.match(attachEventSinkDefinition, /emitSurfaceReady\(\)/);
    assert.ok(
        attachEventSinkDefinition.indexOf('callbacks.attachEventSink(eventSink)')
        < attachEventSinkDefinition.indexOf('emitSurfaceReady()'),
    );
});

test('terminal-native Android surface creation returns per-surface availability on the main queue', async () => {
    const moduleSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'HappierTerminalNativeModule.kt',
    ));
    const createSurfaceDefinition = moduleSource.match(
        /AsyncFunction\("createSurface"\)[\s\S]*?\.runOnQueue\(Queues\.MAIN\)/,
    )?.[0] ?? '';

    assert.match(createSurfaceDefinition, /return@AsyncFunction TermuxBridge\.createSurface\(surfaceId\)\s*\{/);
    assert.match(createSurfaceDefinition, /\.runOnQueue\(Queues\.MAIN\)/);
    assert.doesNotMatch(createSurfaceDefinition, /TermuxBridge\.availability\(\)/);
});

test('terminal-native Android layout-driven renderer resize propagates back to the remote PTY', async () => {
    const backedSession = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'termux',
        'adapter-src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'termux',
        'TermuxBackedRemoteSession.kt',
    ));

    assert.match(backedSession, /if \(nextCols != cols \|\| nextRows != rows\) \{/);
    assert.match(backedSession, /resizeEmulator\(nextCols, nextRows,/);
    assert.match(backedSession, /callbacks\.emitResize\(nextCols, nextRows\)/);
});

test('terminal-native Android view owns IME, hardware key, and pointer routing into the remote PTY input contract', async () => {
    const view = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxView.kt',
    ));
    const bridge = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxBridge.kt',
    ));
    const remoteSession = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxRemoteSession.kt',
    ));

    assert.match(view, /override fun onCheckIsTextEditor\(\): Boolean = true/);
    assert.match(view, /override fun onCreateInputConnection\(outAttrs: EditorInfo\): InputConnection/);
    assert.match(view, /commitText\(text: CharSequence\?, newCursorPosition: Int\)/);
    assert.match(view, /deleteSurroundingText\(leftLength: Int, rightLength: Int\)/);
    assert.match(view, /override fun onKeyDown\(keyCode: Int, event: KeyEvent\): Boolean/);
    assert.match(view, /override fun onGenericMotionEvent\(event: MotionEvent\): Boolean/);
    assert.match(view, /override fun onTouchEvent\(event: MotionEvent\): Boolean/);
    assert.match(view, /InputMethodManager/);
    assert.match(view, /TermuxBridge\.sendTextInput\(surfaceId,/);
    assert.match(view, /TermuxBridge\.sendKeyEvent\(surfaceId, keyCode, event\)/);
    assert.match(view, /TermuxBridge\.handleMotionEvent\(surfaceId, event\)/);

    assert.match(bridge, /fun sendTextInput\(surfaceId: String, text: CharSequence\): Map<String, Any\?>/);
    assert.match(bridge, /fun sendKeyEvent\(surfaceId: String, keyCode: Int, event: KeyEvent\): Boolean/);
    assert.match(bridge, /fun handleMotionEvent\(surfaceId: String, event: MotionEvent\): Boolean/);

    assert.match(remoteSession, /fun sendTextInput\(text: CharSequence\): TermuxWriteResult/);
    assert.match(remoteSession, /fun sendKeyEvent\(keyCode: Int, event: KeyEvent\): Boolean/);
    assert.match(remoteSession, /fun handleMotionEvent\(event: MotionEvent\): Boolean/);
});

test('terminal-native Android Termux-backed adapter uses Termux key, mouse, and scrollback primitives', async () => {
    const backedSession = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'termux',
        'adapter-src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'termux',
        'TermuxBackedRemoteSession.kt',
    ));

    assert.match(backedSession, /import com\.termux\.terminal\.KeyHandler/);
    assert.match(backedSession, /KeyHandler\.getCode\(/);
    assert.match(backedSession, /event\.getUnicodeChar\(/);
    assert.match(backedSession, /emulator\.sendMouseEvent\(/);
    assert.match(backedSession, /emulator\.isMouseTrackingActive/);
    assert.match(backedSession, /emulator\.isAlternateBufferActive/);
    assert.match(backedSession, /getActiveTranscriptRows\(\)/);
    assert.match(backedSession, /activeRenderer\.render\(\s*emulator,\s*canvas,\s*topRow,\s*selectionStartRow,/);
    assert.match(backedSession, /getSelectedText\(/);
    assert.doesNotMatch(backedSession, /android\.util\.Log|println\(|System\.out/);
});

test('terminal-native Android availability gates are actionable and keep accessibility as a renderer-selection policy', async () => {
    const gradle = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'build.gradle',
    ));
    const bridge = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'TermuxBridge.kt',
    ));

    for (const gate of [
        'HAPPIER_TERMINAL_NATIVE_ANDROID_DEPENDENCY_CLOSURE_APPROVED',
        'HAPPIER_TERMINAL_NATIVE_ANDROID_GRADLE_BUILD_PROVEN',
        'HAPPIER_TERMINAL_NATIVE_ANDROID_ABI_SMOKE_PASSED',
        'HAPPIER_TERMINAL_NATIVE_ANDROID_CRASH_FALLBACK_PROVEN',
        'HAPPIER_TERMINAL_NATIVE_ANDROID_ACCESSIBILITY_NATIVE',
    ]) {
        assert.match(gradle, new RegExp(gate));
        assert.match(bridge, new RegExp(gate));
    }

    assert.match(bridge, /accessibility\s*=\s*if\s*\(BuildConfig\.HAPPIER_TERMINAL_NATIVE_ANDROID_ACCESSIBILITY_NATIVE\)/);
    assert.doesNotMatch(bridge, /reason\s*=\s*"accessibility-unproven"/);
});

test('terminal-native Android declared events match the TypeScript event names', async () => {
    const moduleSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'terminal',
        'HappierTerminalNativeModule.kt',
    ));
    const eventsSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'src',
        'events.ts',
    ));

    const androidEvents = extractQuotedEventNames(moduleSource);
    const tsEvents = extractTerminalNativeTsEventNames(eventsSource);

    assert.deepEqual(androidEvents, tsEvents);
});

test('terminal-native iOS declared events match the TypeScript event names', async () => {
    const moduleSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'HappierTerminalNativeModule.swift',
    ));
    const eventsSource = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'src',
        'events.ts',
    ));

    const iosEvents = extractQuotedEventNames(moduleSource);
    const tsEvents = extractTerminalNativeTsEventNames(eventsSource);

    assert.deepEqual(iosEvents, tsEvents);
});

test('terminal-native podspec links GhosttyKit only when the XCFramework artifact exists', async () => {
    const podspec = await readText(join(
        repoRoot,
        'packages',
        'terminal-native',
        'ios',
        'HappierTerminalNative.podspec',
    ));

    assert.match(podspec, /Vendor\/GhosttyKit\.xcframework/);
    assert.match(podspec, /s\.source_files\s*=\s*'\*\.{h,m,mm,swift}'/);
    assert.doesNotMatch(podspec, /s\.source_files\s*=\s*'\*\*\/\*\.{h,m,mm,swift}'/);
    assert.match(podspec, /File\.exist\?\(ghostty_framework_path\)/);
    assert.match(podspec, /s\.vendored_frameworks\s*=\s*'Vendor\/GhosttyKit\.xcframework'/);
    assert.match(podspec, /s\.libraries\s*=\s*'c\+\+'/);
    assert.match(podspec, /namespaceGhosttyWuffs\.sh/);
    assert.match(podspec, /PODS_XCFRAMEWORKS_BUILD_DIR/);
    assert.match(podspec, /execution_position\s*=>\s*:after_compile/);
    assert.match(podspec, /HAPPIER_TERMINAL_NATIVE_HAS_GHOSTTY/);

    // The build phase exists; packages/terminal-native/scripts/probes.test.mjs proves on macOS that it makes
    // Ghostty's Wuffs and simdutf symbols private on every Apple slice of the pinned archive.
    await readText(join(repoRoot, 'packages', 'terminal-native', 'ios', 'namespaceGhosttyWuffs.sh'));
});

test('terminal-native is registered as a workspace and UI dependency', async () => {
    const workspacePackageJsonPaths = await collectWorkspacePackageJsonPaths(repoRoot);
    const appPackageJson = await readJson(join(appRoot, 'package.json'));

    assert.ok(workspacePackageJsonPaths.includes(join(repoRoot, 'packages/terminal-native/package.json')));
    assert.equal(appPackageJson.dependencies['@happier-dev/terminal-native'], '0.0.0');
});

test('HAPPIER_ENABLE_TERMINAL_NATIVE controls Expo autolinking exclusion for terminal-native', async () => {
    const disabledConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: '0' });
    assert.deepEqual(
        readOptionalNativeModuleExclusions(disabledConfig),
        ['@happier-dev/terminal-native'],
    );

    const enabledConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: '1' });
    assert.deepEqual(readOptionalNativeModuleExclusions(enabledConfig), []);

    const nonExactConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: 'true' });
    assert.deepEqual(
        readOptionalNativeModuleExclusions(nonExactConfig),
        ['@happier-dev/terminal-native'],
        'Terminal native inputs must activate only for the exact approved value HAPPIER_ENABLE_TERMINAL_NATIVE=1.',
    );
});

test('only exact terminal-native opt-in registers the universal native build-input prebuild materializer', async () => {
    const disabledConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: '0' });
    const nonExactConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: 'true' });
    const enabledConfig = await loadAppConfigWithNativeFlags({ nativeSsh: '1', terminalNative: '1' });
    const pluginPath = './plugins/withTerminalNativeBuildInputs.js';
    const pluginNames = (config) => (config?.plugins ?? []).map((plugin) => Array.isArray(plugin) ? plugin[0] : plugin);

    assert.equal(pluginNames(disabledConfig).includes(pluginPath), false);
    assert.equal(pluginNames(nonExactConfig).includes(pluginPath), false);
    assert.equal(pluginNames(enabledConfig).filter((name) => name === pluginPath).length, 1);
    assert.equal(pluginNames(enabledConfig).some((name) => name === './plugins/withTerminalNativeGhosttyKit.js'), false);
});

test('EAS build install scopes include active first-party native Expo modules', async () => {
    const easJson = await readJson(join(appRoot, 'eas.json'));
    const nativeModules = await findUiFirstPartyNativeExpoModules();
    assert.ok(nativeModules.length > 0, 'Expected apps/ui to depend on first-party native Expo modules');

    for (const profileId of Object.keys(easJson?.build ?? {})) {
        const env = resolveEasBuildProfileEnv({ easJsonPath: join(appRoot, 'eas.json'), profileId });
        const config = await loadAppConfigWithNativeFlags({
            nativeSsh: env.HAPPIER_ENABLE_NATIVE_SSH,
            terminalNative: env.HAPPIER_ENABLE_TERMINAL_NATIVE,
        });
        const excluded = new Set(readOptionalNativeModuleExclusions(config));
        const requiredNativeModules = nativeModules.filter((nativeModule) => !excluded.has(nativeModule.packageName));
        const scopeTokens = parseScopeTokens(env.HAPPIER_INSTALL_SCOPE);

        for (const nativeModule of requiredNativeModules) {
            const scopeToken = normalizeHappierWorkspaceToken(nativeModule.packageName);
            assert.ok(
                scopeTokens.has(scopeToken),
                `Expected EAS profile ${profileId} HAPPIER_INSTALL_SCOPE to include ${scopeToken}`,
            );
        }
    }
});

test('EAS native installs include build tooling and skip the server-only Redis binary', async () => {
    const easJsonPath = join(appRoot, 'eas.json');
    const easJson = await readJson(easJsonPath);

    for (const profileId of Object.keys(easJson?.build ?? {})) {
        const env = resolveEasBuildProfileEnv({ easJsonPath, profileId });
        assert.equal(
            env.REDISMS_DISABLE_POSTINSTALL,
            '1',
            `Expected EAS profile ${profileId} to avoid installing the server-only Redis test binary`,
        );
        assert.equal(env.npm_config_production, 'false', `Expected EAS profile ${profileId} to install workspace build tooling`);
    }
});

test('iroh-native is composed into the UI and every EAS native install scope', async () => {
    const uiPackageJson = await readJson(join(appRoot, 'package.json'));
    assert.equal(uiPackageJson.dependencies?.['@happier-dev/iroh-native'], '0.0.0');

    const easJsonPath = join(appRoot, 'eas.json');
    const easJson = await readJson(easJsonPath);
    for (const profileId of Object.keys(easJson?.build ?? {})) {
        const env = resolveEasBuildProfileEnv({ easJsonPath, profileId });
        assert.ok(
            parseScopeTokens(env.HAPPIER_INSTALL_SCOPE).has('iroh-native'),
            `Expected EAS profile ${profileId} HAPPIER_INSTALL_SCOPE to include iroh-native`,
        );
    }
});

test('Expo Widgets native bundle declares Babel runtime at the UI dependency boundary', async () => {
    const uiPackageJson = await readJson(join(appRoot, 'package.json'));
    assert.match(
        String(uiPackageJson.dependencies?.['@babel/runtime'] ?? ''),
        /^7\./,
        'The generated Expo Widgets bundle imports @babel/runtime directly; it must be installed as an app dependency rather than relying on Expo tooling transitivity.',
    );
});

test('Expo autolinking discovers iroh-native on iOS and Android', async () => {
    for (const platform of ['ios', 'android']) {
        const autolinkedModules = await searchAutolinkedModules(platform);
        const entry = autolinkedModules['@happier-dev/iroh-native'];
        assert.equal(typeof entry, 'object', `Expected iroh-native in ${platform} autolinking output`);
        assert.equal(entry?.path, join(repoRoot, 'packages', 'iroh-native'));
        assert.deepEqual(entry?.config, {
            name: 'HappierIrohNative',
            platforms: ['ios', 'android'],
            ios: { modules: ['HappierIrohNativeModule'] },
            android: { modules: ['dev.happier.iroh.HappierIrohNativeModule'] },
        });
    }
});

test('activity notifications uses the installed Expo notifications publication on the app compile classpath', async () => {
    const packagePath = nodeRequire.resolve('expo-notifications/package.json');
    const { version } = await readJson(packagePath);
    const notificationsConfig = await readJson(
        join(dirname(packagePath), 'expo-module.config.json'),
    );
    const publication = notificationsConfig?.android?.publication;
    assert.deepEqual(publication, {
        groupId: 'host.exp.exponent',
        artifactId: 'expo.modules.notifications',
        repository: 'local-maven-repo',
    });

    const gradle = await readText(
        join(appRoot, 'modules', 'happier-activity-notifications', 'android', 'build.gradle'),
    );
    const pom = join(dirname(packagePath), publication.repository, ...publication.groupId.split('.'),
        publication.artifactId, version, `${publication.artifactId}-${version}.pom`);
    assert.ok(await pathExists(pom), 'the installed Expo module must ship the declared Maven artifact');
    const coordinate = `${publication.groupId}:${publication.artifactId}:${version}`;
    assert.match(gradle, new RegExp(`api ['\"]${coordinate.replaceAll('.', '\\.')}['\"]`));
    assert.doesNotMatch(gradle, /project\(['\"]:expo-notifications['\"]\)/);
});

test('iroh-native mobile hosts own installation-scoped secure endpoint identity', async () => {
    const irohPackageRoot = join(repoRoot, 'packages', 'iroh-native');
    const publicTypes = await readText(join(irohPackageRoot, 'src', 'HappierIrohNative.types.ts'));
    assert.doesNotMatch(publicTypes, /endpointSeed|seedBase64/);
    const swift = await readText(join(irohPackageRoot, 'ios', 'HappierIrohNativeModule.swift'));
    assert.match(swift, /kSecClassGenericPassword/);
    assert.match(swift, /kSecAttrSynchronizable[^\n]*kCFBooleanFalse/);
    assert.match(swift, /kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
    assert.match(swift, /SecRandomCopyBytes/);
    assert.match(swift, /dev\.happier\.iroh\.endpoint-identity\.v1/);
    assert.match(swift, /data\.count == 32/);
    assert.doesNotMatch(swift, /SecItemDelete/);

    const kotlin = await readText(join(irohPackageRoot, 'android', 'src', 'main', 'java', 'dev', 'happier', 'iroh', 'HappierIrohNativeModule.kt'));
    assert.match(kotlin, /AndroidKeyStore/);
    assert.match(kotlin, /KeyProperties\.BLOCK_MODE_GCM/);
    assert.match(kotlin, /KeyProperties\.ENCRYPTION_PADDING_NONE/);
    assert.match(kotlin, /MODE_PRIVATE/);
    assert.match(kotlin, /dev\.happier\.iroh\.endpoint-identity\.v1/);
    assert.match(kotlin, /seed\.size != 32/);
    assert.doesNotMatch(kotlin, /deleteEntry\s*\(/);
    assert.doesNotMatch(kotlin, /secretKey\.encoded|getEncoded\s*\(/);

    for (const bridge of [swift, kotlin]) {
        assert.match(bridge, /endpointSeedBase64/);
        assert.doesNotMatch(bridge, /endpointKeyPath\s*[=:]/);
    }
});

test('EAS profiles include terminal-native with validated shared gates and no approval-record flags', async () => {
    const easJsonPath = join(appRoot, 'eas.json');
    const easJson = await readJson(easJsonPath);
    const rendererPolicy = await readJson(join(repoRoot, 'packages', 'terminal-native', 'native-renderers.json'));
    const buildDefaults = rendererPolicy.buildDefaults;

    for (const profileId of Object.keys(easJson?.build ?? {})) {
        const env = resolveEasBuildProfileEnv({ easJsonPath, profileId });
        assert.ok(
            parseScopeTokens(env.HAPPIER_INSTALL_SCOPE).has('terminal-native'),
            `Expected EAS profile ${profileId} to install terminal-native`,
        );
        assert.equal(env.HAPPIER_ENABLE_TERMINAL_NATIVE, '1');
        for (const [gate, value] of Object.entries(buildDefaults.env)) {
            assert.equal(env[gate], value, `EAS profile ${profileId} must inherit validated native gate ${gate}=${value}`);
        }
        assert.equal(env.HAPPIER_TERMINAL_NATIVE_ANDROID_LEGAL_ACCEPTED, undefined);
        assert.equal(env.HAPPIER_TERMINAL_NATIVE_ANDROID_ENGINEERING_QA, undefined);
        assert.equal(env.HAPPIER_TERMINAL_NATIVE_IOS_ACCESSIBILITY_NATIVE, undefined);
    }
});

test('every EAS profile classifies terminal-native crash-injection QA with an explicit internal-only allowlist', async () => {
    const easJsonPath = join(appRoot, 'eas.json');
    const easJson = await readJson(easJsonPath);
    const rendererPolicy = await readJson(join(repoRoot, 'packages', 'terminal-native', 'native-renderers.json'));
    const allowedAppEnvironments = new Set(
        rendererPolicy.engineeringQa.allowedAppEnvironments,
    );
    const expectedByProfile = {
        base: false,
        // The carrier is directly runnable by EAS, so it must classify itself as
        // internal instead of relying on a child profile to supply APP_ENV.
        'internal-native-gates': true,
        internaldev: true,
        'internaldev-dev-client': true,
        'internaldev-native-ssh': true,
        'internaldev-store': true,
        internalpreview: true,
        'internalpreview-apk': true,
        publicdev: false,
        'publicdev-apk': false,
        'publicdev-dev-client': false,
        preview: false,
        'preview-apk': false,
        production: false,
        'production-preview': false,
        'production-apk': false,
        'production-preview-apk': false,
        alpha: false,
        'alpha-apk': false,
        development: true,
        'development-store': true,
        canary: true,
        'canary-apk': true,
    };

    assert.deepEqual(Object.keys(easJson.build).sort(), Object.keys(expectedByProfile).sort());
    for (const [profileId, expectedAllowed] of Object.entries(expectedByProfile)) {
        const env = resolveEasBuildProfileEnv({ easJsonPath, profileId });
        assert.equal(
            allowedAppEnvironments.has(String(env.APP_ENV ?? '').trim().toLowerCase()),
            expectedAllowed,
            `Unexpected terminal-native engineering-QA classification for EAS profile ${profileId}`,
        );
        assert.equal(env.HAPPIER_TERMINAL_NATIVE_ANDROID_LEGAL_ACCEPTED, undefined);
        assert.equal(env.HAPPIER_TERMINAL_NATIVE_ANDROID_ENGINEERING_QA, undefined);
    }
});

test('every EAS profile inherits the exact validated native gates from base', async () => {
    const easJsonPath = join(appRoot, 'eas.json');
    const easJson = await readJson(easJsonPath);
    const rendererPolicy = await readJson(join(repoRoot, 'packages', 'terminal-native', 'native-renderers.json'));
    const buildDefaults = rendererPolicy.buildDefaults;
    const gates = Object.keys(buildDefaults.env);

    assert.equal(buildDefaults.profileId, 'base');
    const baseEnv = resolveEasBuildProfileEnv({ easJsonPath, profileId: 'base' });
    for (const [gate, value] of Object.entries(buildDefaults.env)) {
        assert.equal(baseEnv[gate], value, `base must encode validated native gate ${gate}=${value}`);
    }

    for (const profileId of Object.keys(easJson.build)) {
        const env = resolveEasBuildProfileEnv({ easJsonPath, profileId });
        for (const gate of gates) {
            assert.equal(
                env[gate],
                buildDefaults.env[gate],
                `EAS profile ${profileId} must inherit ${gate}=${buildDefaults.env[gate]}`,
            );
        }
        // iOS stays accessibility fallback-required on every profile: physical
        // VoiceOver/hardware-key proof remains an external hold, so Auto keeps
        // the accessible xterm WebView while a screen reader is active.
        assert.equal(
            env.HAPPIER_TERMINAL_NATIVE_IOS_ACCESSIBILITY_NATIVE,
            undefined,
            `EAS profile ${profileId} must leave iOS accessibility-native unset so active screen readers keep xterm`,
        );
    }
});

test('Expo autolinking discovers sherpa-native alongside audio-stream-native for Android', async () => {
    const autolinkedModules = await searchAutolinkedModules('android');
    const audioStreamEntry = autolinkedModules['@happier-dev/audio-stream-native'];
    const sherpaEntry = autolinkedModules['@happier-dev/sherpa-native'];

    assert.equal(typeof audioStreamEntry, 'object');
    assert.equal(typeof sherpaEntry, 'object');
    assert.equal(audioStreamEntry?.path, join(repoRoot, 'packages', 'audio-stream-native'));
    assert.equal(sherpaEntry?.path, join(repoRoot, 'packages', 'sherpa-native'));
    assert.deepEqual(sherpaEntry?.config, {
        name: 'HappierSherpaNative',
        platforms: ['ios', 'android'],
        ios: {
            modules: ['HappierSherpaNativeModule'],
        },
        android: {
            modules: ['dev.happier.sherpa.HappierSherpaNativeModule'],
        },
    });
});

test('Expo autolinking discovers sherpa-native alongside audio-stream-native for iOS', async () => {
    const autolinkedModules = await searchAutolinkedModules('ios');
    const audioStreamEntry = autolinkedModules['@happier-dev/audio-stream-native'];
    const sherpaEntry = autolinkedModules['@happier-dev/sherpa-native'];

    assert.equal(typeof audioStreamEntry, 'object');
    assert.equal(typeof sherpaEntry, 'object');
    assert.equal(audioStreamEntry?.path, join(repoRoot, 'packages', 'audio-stream-native'));
    assert.equal(sherpaEntry?.path, join(repoRoot, 'packages', 'sherpa-native'));
    assert.deepEqual(sherpaEntry?.config, {
        name: 'HappierSherpaNative',
        platforms: ['ios', 'android'],
        ios: {
            modules: ['HappierSherpaNativeModule'],
        },
        android: {
            modules: ['dev.happier.sherpa.HappierSherpaNativeModule'],
        },
    });
});

test('sherpa-native iOS podspec ships the bundled VAD model and private shared registry headers', async () => {
    const podspec = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'HappierSherpaNative.podspec'));
    const sourceFiles = extractPodspecFileList(podspec, 'source_files');
    const privateHeaders = extractPodspecFileList(podspec, 'private_header_files');
    const sharedRegistryHeaders = [
        'HappierSherpaAsrStreamRegistry.h',
        'HappierSherpaCacheEpoch.h',
        'HappierSherpaOfflineTtsEngineCache.h',
        'HappierSherpaTtsJobRegistry.h',
    ].map((header) => `../common/cpp/${header}`);

    assert.match(
        podspec,
        /resource_bundles\s*=\s*\{\s*'HappierSherpaNativeResources'\s*=>\s*\['\.\.\/android\/src\/main\/assets\/silero_vad_v5\.onnx'\]\s*\}/m,
    );
    assert.match(podspec, /exclude_files\s*=\s*'Tests\/\*\*\/\*'/);
    assert.ok(sourceFiles.has('*.{h,m,mm,swift}'));
    for (const header of sharedRegistryHeaders) {
        assert.ok(sourceFiles.has(header), `${header} must be a pod source`);
        assert.ok(privateHeaders.has(header), `${header} must remain a private pod header`);
    }
    assert.doesNotMatch(podspec, /source_files\s*=\s*'\*\*\/\*\.{h,m,mm,swift}'/);
});

test('sherpa-native iOS Silero VAD wrapper matches the generated Objective-C initializer ABI', async () => {
    const detectorSource = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'SileroVadDetector.swift'));

    assert.match(detectorSource, /HappierSherpaSileroVadDetector\(\s*modelPath:\s*modelPath,\s*sampleRate:\s*sampleRate,\s*minSpeechSec:\s*minSpeechSec,\s*minSilenceSec:\s*minSilenceSec\s*\)/s);
    assert.doesNotMatch(detectorSource, /HappierSherpaSileroVadDetector\([^)]*error:\s*&err/s);
});

test('sherpa-native iOS module delegates TTS and ASR lifecycle to static native owners', async () => {
    const moduleSource = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'HappierSherpaNativeModule.swift'));
    const offlineHeader = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'HappierSherpaOfflineTtsEngine.h'));
    const onlineHeader = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'HappierSherpaOnlineAsrEngine.h'));

    assert.doesNotMatch(offlineHeader, /instancetype\)initWithAssetsDir:/);
    assert.doesNotMatch(onlineHeader, /instancetype\)initWithAssetsDir:/);
    assert.match(offlineHeader, /\+\s*\(BOOL\)prepareAssetsDir:\(NSString \*\)assetsDir/);
    assert.match(offlineHeader, /NS_SWIFT_NAME\(prepare\(assetsDir:frontend:\)\)/);
    assert.match(offlineHeader, /NS_SWIFT_NAME\(synthesizeToWavFile\(atPath:assetsDir:frontend:text:sid:speed:jobId:sampleRate:\)\)/);
    assert.match(onlineHeader, /\+\s*\(BOOL\)createStreamForJob:\(NSString \*\)jobId/);
    assert.match(onlineHeader, /\+\s*\(NSDictionary \*\)pushPcm16Data:\(NSData \*\)pcm16le/);
    assert.match(moduleSource, /try HappierSherpaOfflineTtsEngine\.prepare\(assetsDir: assetsDir, frontend: frontend\)/);
    assert.match(moduleSource, /try HappierSherpaOfflineTtsEngine\.synthesizeToWavFile\(/);
    assert.match(moduleSource, /try HappierSherpaOnlineAsrEngine\.createStream\(forJob: jobId, assetsDir: assetsDir\)/);
    assert.match(moduleSource, /HappierSherpaOnlineAsrEngine\.pushPcm16Data\(/);
    assert.match(moduleSource, /HappierSherpaOnlineAsrEngine\.finishJob\(jobId\)/);
    assert.match(moduleSource, /if let err \{ throw err \}/);
    assert.doesNotMatch(moduleSource, /HappierSherpa(?:OfflineTtsEngine|OnlineAsrEngine)\s*\(/);
    assert.doesNotMatch(moduleSource, /createStreamWithError/);
});

test('sherpa-native iOS module tears down frame-fed VAD detectors without owning capture', async () => {
    const moduleSource = await readText(join(repoRoot, 'packages', 'sherpa-native', 'ios', 'HappierSherpaNativeModule.swift'));

    assert.match(moduleSource, /private lazy var vadDetectors = FrameFedVadDetectorRegistry/);
    assert.match(moduleSource, /private func handleModuleDestroy\(\)/);
    assert.match(moduleSource, /vadDetectors\.cancelAll\(\)/);
    assert.match(moduleSource, /OnDestroy\s*\{\s*self\.handleModuleDestroy\(\)\s*\}/m);
    assert.match(moduleSource, /AsyncFunction\("createVadDetector"\)/);
    assert.match(moduleSource, /AsyncFunction\("pushVadAudioFrame"\)/);
    assert.match(moduleSource, /AsyncFunction\("cancelVadDetector"\)/);
    assert.doesNotMatch(moduleSource, /IosVadSessionRunner|startVadSession|stopVadSession|vadSpeechEnd/);
});

test('happier-composer-input iOS suppresses redundant selection echoes and guards unchanged presentation/layout work', async () => {
    const viewSource = await readText(join(appRoot, 'modules', 'happier-composer-input', 'ios', 'HappierComposerInputView.swift'));
    const textViewSource = await readText(join(appRoot, 'modules', 'happier-composer-input', 'ios', 'HappierComposerInputTextView.swift'));

    const applyControlledProps = viewSource.slice(
        viewSource.indexOf('func applyControlledProps()'),
        viewSource.indexOf('private func applyCaret('),
    );
    assert.match(applyControlledProps, /let documentMutated\s*=/);
    assert.match(applyControlledProps, /if documentMutated\s*\{[^}]*applyCaret\(to: &payload\)\s*onComposerSelection\(payload\)/);
    assert.doesNotMatch(applyControlledProps, /if value != nil \|\| references != nil \{ onComposerSelection/);

    assert.match(textViewSource, /func setTheme\(_ value: \[String: String\]\)\s*\{\s*guard theme != value else \{ return \}/);
    assert.match(textViewSource, /func setTypography\(_ value: \[String: Any\]\)\s*\{\s*if typography\.isEmpty && value\.isEmpty \{ return \}\s*guard !NSDictionary\(dictionary: typography\)\.isEqual\(to: value\) else \{ return \}/);
    assert.match(textViewSource, /func setDecorations\(_ value: \[\[String: Any\]\]\)\s*\{\s*if decorations\.isEmpty && value\.isEmpty \{ return \}\s*guard !NSArray\(array: decorations\)\.isEqual\(to: value\) else \{ return \}/);
    assert.match(textViewSource, /private var placeholderAttributesDirty = true/);
    assert.match(textViewSource, /private var contentMetricsDirty = true/);
    assert.match(textViewSource, /private var accessibilityDirty = true/);
});

test('audio-stream-native avoids iOS JS-thread queue.sync blocking on playback and Android per-frame capture ByteArray churn', async () => {
    const iosSource = await readText(join(repoRoot, 'packages', 'audio-stream-native', 'ios', 'HappierAudioStreamNativeModule.swift'));
    const androidSource = await readText(join(
        repoRoot,
        'packages',
        'audio-stream-native',
        'android',
        'src',
        'main',
        'java',
        'dev',
        'happier',
        'audio',
        'HappierAudioStreamNativeModule.kt',
    ));

    assert.match(iosSource, /private let playbackLock = NSLock\(\)/);
    assert.match(iosSource, /private let playbackStateLock = NSLock\(\)/);
    for (const fnName of ['enqueuePlayback', 'clearPlayback', 'setPlaybackGain', 'getPlaybackCursorMs']) {
        const start = iosSource.indexOf(`Function("${fnName}")`);
        assert.notEqual(start, -1, `Expected iOS sync Function ${fnName}`);
        const nextAsync = iosSource.indexOf('AsyncFunction(', start + 1);
        const nextSync = iosSource.indexOf('Function(', start + 1);
        const endCandidates = [nextAsync, nextSync].filter((idx) => idx > start);
        const end = endCandidates.length > 0 ? Math.min(...endCandidates) : iosSource.length;
        const body = iosSource.slice(start, end);
        assert.doesNotMatch(body, /self\.queue\.sync/, `${fnName} must not block the JS thread on self.queue.sync`);
    }

    assert.doesNotMatch(androidSource, /ByteArrayOutputStream/);
    assert.match(androidSource, /Base64\.encodeToString\(frameBuffer,\s*consumed,\s*frameBytes,\s*Base64\.NO_WRAP\)/);
});

test('iroh-native iOS caches dlsym availability once and offloads blocking Rust FFI off Swift cooperative pool', async () => {
    const iosSource = await readText(join(repoRoot, 'packages', 'iroh-native', 'ios', 'HappierIrohNativeModule.swift'));

    assert.match(iosSource, /private static let isNativeSymbolAvailable: Bool = \{/);
    assert.match(iosSource, /defer \{ dlclose\(handle\) \}/);
    const getAvailabilityStart = iosSource.indexOf('Function("getAvailability")');
    const getAvailabilityEnd = iosSource.indexOf('AsyncFunction("getTunnelStatus")', getAvailabilityStart);
    const getAvailabilityBody = iosSource.slice(getAvailabilityStart, getAvailabilityEnd);
    assert.doesNotMatch(getAvailabilityBody, /dlopen\(/);
    assert.match(getAvailabilityBody, /Self\.isNativeSymbolAvailable/);

    assert.match(iosSource, /private func runBlockingIroh<T>/);
    assert.match(iosSource, /DispatchQueue\.global\(qos: qos\)\.async/);
    for (const op of [
        'getTunnelStatus',
        'createEndpoint',
        'ensureHomeTunnel',
        'releaseHomeTunnel',
        'shutdownEndpoint',
        'startMachineTunnel',
        'startMachineHttpTunnel',
        'stopMachineTunnel',
        'waitMachineTunnelClosed',
    ]) {
        const start = iosSource.indexOf(`AsyncFunction("${op}")`);
        assert.notEqual(start, -1, `Expected AsyncFunction ${op}`);
        const next = iosSource.indexOf('AsyncFunction(', start + 1);
        const body = iosSource.slice(start, next === -1 ? iosSource.indexOf('private enum IrohEndpointIdentityStore') : next);
        assert.match(body, /runBlockingIroh[\s(]/, `${op} must offload blocking Rust FFI via runBlockingIroh`);
    }
});
