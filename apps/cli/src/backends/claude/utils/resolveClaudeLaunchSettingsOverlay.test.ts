import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createEnvKeyScope } from '@/testkit/env/envScope';
import { resolveClaudeLaunchSettingsOverlayArg } from './resolveClaudeLaunchSettingsOverlay';

describe('Claude pool launch settings', () => {
    const envKeys = ['HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON', 'HAPPIER_CLAUDE_AUTO_CONTINUE_AT_USAGE_LIMIT'] as const;
    let scope = createEnvKeyScope(envKeys);
    const roots: string[] = [];
    afterEach(() => {
        scope.restore();
        scope = createEnvKeyScope(envKeys);
        for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
    });

    it.each(['inline', 'equals', 'file'] as const)('consolidates raw %s settings with the required launch overlay', (form) => {
        const root = mkdtempSync(join(tmpdir(), 'claude-user-settings-'));
        roots.push(root);
        const settingsPath = join(root, 'user.json');
        const base = { env: { KEEP: 'yes' }, cleanupPeriodDays: 1, theme: 'user' };
        const generatedPath = join(root, 'generated.json');
        writeFileSync(generatedPath, JSON.stringify({ theme: 'generated', hooks: { SessionStart: [] } }));
        writeFileSync(settingsPath, JSON.stringify(base));
        const value = form === 'file' ? settingsPath : JSON.stringify(base);
        const args = form === 'equals' ? [`--settings=${value}`, '--verbose'] : ['--settings', value, '--verbose'];
        const overlay = resolveClaudeLaunchSettingsOverlayArg({
            args, env: {}, settingsPath: generatedPath, launchSettings: { cleanupPeriodDays: 365 },
        });
        expect(args).toEqual(['--verbose']);
        expect(JSON.parse(readFileSync(overlay!, 'utf8'))).toEqual({ ...base, hooks: { SessionStart: [] }, cleanupPeriodDays: 365 });
        expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual(base);
    });

    it('consumes only settings options, preserving a settings-shaped provider operand', () => {
        const args = ['--system-prompt', '--settings', '--mcp-config', '{}', '--settings={"theme":"user"}'];
        const overlay = resolveClaudeLaunchSettingsOverlayArg({
            args, env: {}, settingsPath: undefined, launchSettings: {},
        });
        expect(args).toEqual(['--system-prompt', '--settings', '--mcp-config', '{}']);
        expect(JSON.parse(overlay!)).toEqual({ theme: 'user' });
    });

    it('retains required generated allow rules alongside explicit user permissions', () => {
        const root = mkdtempSync(join(tmpdir(), 'claude-user-permissions-')); roots.push(root);
        const generatedPath = join(root, 'generated.json');
        writeFileSync(generatedPath, JSON.stringify({ permissions: { allow: ['mcp__happier__change_title'] } }));
        const args = ['--settings', JSON.stringify({ permissions: { allow: ['Read'], deny: ['Write'], defaultMode: 'acceptEdits' } })];
        const overlay = resolveClaudeLaunchSettingsOverlayArg({ args, env: {}, settingsPath: generatedPath, launchSettings: {} });
        expect(JSON.parse(readFileSync(overlay!, 'utf8')).permissions).toEqual({
            allow: ['mcp__happier__change_title', 'Read'], deny: ['Write'], defaultMode: 'acceptEdits',
        });
    });

    it('reads explicit settings files relative to the actual child working directory', () => {
        const root = mkdtempSync(join(tmpdir(), 'claude-relative-settings-')); roots.push(root);
        writeFileSync(join(root, 'relative-settings.json'), JSON.stringify({ theme: 'session-file' }));
        const overlay = resolveClaudeLaunchSettingsOverlayArg({
            args: ['--settings', 'relative-settings.json'], cwd: root, env: {}, settingsPath: undefined,
            launchSettings: { cleanupPeriodDays: 365 },
        });
        expect(JSON.parse(overlay!)).toEqual({ theme: 'session-file', cleanupPeriodDays: 365 });
    });

    it('keeps an explicit settings file as a file when no launch overlay is required', () => {
        const root = mkdtempSync(join(tmpdir(), 'claude-settings-noop-')); roots.push(root);
        const path = join(root, 'settings.json');
        writeFileSync(path, JSON.stringify({ env: { PRIVATE_FILE_VALUE: 'file-only' } }));
        const args = ['--settings', path];
        expect(resolveClaudeLaunchSettingsOverlayArg({ args, env: {}, settingsPath: undefined, launchSettings: {} })).toBe(path);
        expect(args).toEqual([]);
    });

    it('rejects malformed explicit user settings instead of silently removing the source', () => {
        const args = ['--settings', '{broken'];
        expect(() => resolveClaudeLaunchSettingsOverlayArg({
            args, env: {}, settingsPath: undefined, launchSettings: { cleanupPeriodDays: 365 },
        })).toThrow('Unable to read Claude launch settings');
    });

    it.each([
        { rawDays: 1, nativeDays: 365, activeDays: 7, sameHome: false, expected: 365 },
        { rawDays: 30, nativeDays: 90, activeDays: 365, sameHome: false, expected: 365 },
        { rawDays: 1000, nativeDays: 365, activeDays: 365, sameHome: false, expected: 1000 },
        { rawDays: 1, nativeDays: 365, activeDays: 365, sameHome: true, expected: 1 },
    ])('respects the actual raw retention choice $rawDays (native=$nativeDays, active=$activeDays, same home=$sameHome)', ({ rawDays, nativeDays, activeDays, sameHome, expected }) => {
        const root = mkdtempSync(join(tmpdir(), 'claude-raw-retention-')); roots.push(root);
        const native = join(root, 'native'); const active = sameHome ? native : join(root, 'account');
        mkdirSync(join(native, 'projects'), { recursive: true });
        writeFileSync(join(native, 'settings.json'), JSON.stringify({ cleanupPeriodDays: nativeDays }));
        if (!sameHome) {
            mkdirSync(active);
            symlinkSync(join(native, 'projects'), join(active, 'projects'), process.platform === 'win32' ? 'junction' : 'dir');
            writeFileSync(join(active, 'settings.json'), JSON.stringify({ cleanupPeriodDays: activeDays }));
        }
        const args = ['--settings', JSON.stringify({ cleanupPeriodDays: rawDays })];
        const overlay = resolveClaudeLaunchSettingsOverlayArg({ args, settingsPath: undefined, launchSettings: {},
            env: { CLAUDE_CONFIG_DIR: active, HAPPIER_CLAUDE_NATIVE_CONFIG_DIR: native } });
        expect(JSON.parse(overlay!).cleanupPeriodDays).toBe(expected);
    });

    it.each([
        { nativeDays: 365, activeDays: undefined, shared: true, invalidActive: false, expected: 365 },
        { nativeDays: 365, activeDays: 7, shared: true, invalidActive: false, expected: 365 },
        { nativeDays: 7, activeDays: undefined, shared: true, invalidActive: false, expected: undefined },
        { nativeDays: 7, activeDays: 1, shared: true, invalidActive: false, expected: 7 },
        { nativeDays: 7, activeDays: 365, shared: true, invalidActive: false, expected: undefined },
        { nativeDays: undefined, activeDays: 7, shared: true, invalidActive: false, expected: undefined },
        { nativeDays: undefined, activeDays: undefined, shared: true, invalidActive: false, expected: undefined },
        { nativeDays: 365, activeDays: 7, shared: false, invalidActive: false, expected: undefined },
        { nativeDays: 365, activeDays: undefined, shared: true, invalidActive: true, expected: undefined },
    ])('protects native retention only for the shared transcript store ($nativeDays/$activeDays, shared=$shared, invalid=$invalidActive)', ({ nativeDays, activeDays, shared, invalidActive, expected }) => {
        const root = mkdtempSync(join(tmpdir(), 'happier-claude-retention-overlay-'));
        roots.push(root);
        const nativeHome = join(root, 'custom-native');
        const activeHome = join(root, 'active');
        mkdirSync(join(nativeHome, 'projects'), { recursive: true });
        mkdirSync(activeHome);
        if (shared) symlinkSync(join(nativeHome, 'projects'), join(activeHome, 'projects'), process.platform === 'win32' ? 'junction' : 'dir');
        else mkdirSync(join(activeHome, 'projects'));
        writeFileSync(join(nativeHome, 'settings.json'), JSON.stringify({ cleanupPeriodDays: nativeDays }));
        writeFileSync(join(activeHome, 'settings.json'), invalidActive ? '{' : JSON.stringify({ cleanupPeriodDays: activeDays }));
        const settingsPath = join(root, 'hooks.json');
        const base = JSON.stringify({ permissions: { allow: ['mcp__happier__change_title'] } });
        writeFileSync(settingsPath, base);
        const overlay = resolveClaudeLaunchSettingsOverlayArg({
            env: { CLAUDE_CONFIG_DIR: activeHome, HAPPIER_CLAUDE_NATIVE_CONFIG_DIR: nativeHome },
            settingsPath,
            launchSettings: {},
        });
        expect(JSON.parse(readFileSync(overlay!, 'utf8')).cleanupPeriodDays).toBe(expected);
        expect(readFileSync(settingsPath, 'utf8')).toBe(base);
    });

    /** A connected account's home whose `projects` links to the native one, beside a Git repository with a worktree. */
    const linkedHomes = () => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), 'claude-shared-memory-'))); roots.push(root);
        const native = join(root, 'native'); const active = join(root, 'account');
        mkdirSync(join(native, 'projects'), { recursive: true });
        mkdirSync(active);
        symlinkSync(join(native, 'projects'), join(active, 'projects'), process.platform === 'win32' ? 'junction' : 'dir');
        const repo = join(root, 'my repo'); const worktree = join(root, 'worktree'); const submodule = join(repo, 'module');
        mkdirSync(join(repo, '.git', 'worktrees', 'worktree'), { recursive: true });
        mkdirSync(join(repo, '.git', 'modules', 'module'), { recursive: true });
        mkdirSync(join(repo, 'src')); mkdirSync(worktree); mkdirSync(submodule);
        writeFileSync(join(repo, '.git', 'worktrees', 'worktree', 'commondir'), '../..\n');
        writeFileSync(join(worktree, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'worktree')}\n`);
        writeFileSync(join(submodule, '.git'), 'gitdir: ../.git/modules/module\n');
        const memoryOf = (project: string) => join(native, 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'), 'memory');
        const launch = (cwd: string, args: string[] = [], env: Record<string, string> = {}): Record<string, unknown> => {
            const overlay = resolveClaudeLaunchSettingsOverlayArg({ args, cwd, settingsPath: undefined, launchSettings: {},
                env: { CLAUDE_CONFIG_DIR: active, HAPPIER_CLAUDE_NATIVE_CONFIG_DIR: native, ...env } });
            return overlay ? JSON.parse(overlay) : {};
        };
        return { root, native, active, repo, worktree, submodule, memoryOf, launch };
    };

    it('names the memory folder of a linked account home by its real path, as Claude chooses it', () => {
        const { root, repo, worktree, submodule, memoryOf, launch } = linkedHomes();
        const plain = join(root, 'plain'); mkdirSync(plain);
        const memory = (cwd: string) => launch(cwd).autoMemoryDirectory;
        expect(memory(plain)).toBe(memoryOf(plain));
        expect(memory(repo)).toBe(memoryOf(repo));
        expect(memory(join(repo, 'src'))).toBe(memoryOf(repo));
        expect(memory(worktree)).toBe(memoryOf(repo));
        expect(memory(submodule)).toBe(memoryOf(submodule));
    });

    it('leaves the memory folder to Claude when the home is not linked or another choice exists', () => {
        const { root, native, active, repo, worktree, launch } = linkedHomes();
        expect(launch(repo, [], { CLAUDE_CONFIG_DIR: native })).toEqual({});
        expect(launch(repo, [], { CLAUDE_CODE_REMOTE_MEMORY_DIR: root })).toEqual({});
        expect(launch(join(root, 'missing'))).toEqual({});
        expect(launch(repo, ['--settings', JSON.stringify({ autoMemoryDirectory: '~/notes' })])).toEqual({ autoMemoryDirectory: '~/notes' });
        writeFileSync(join(root, 'private.json'), JSON.stringify({ env: { PRIVATE_FILE_VALUE: 'file-only' } }));
        const args = ['--settings', join(root, 'private.json')];
        expect(resolveClaudeLaunchSettingsOverlayArg({ args, cwd: repo, settingsPath: undefined, launchSettings: {},
            env: { CLAUDE_CONFIG_DIR: active, HAPPIER_CLAUDE_NATIVE_CONFIG_DIR: native } })).toBe(join(root, 'private.json'));
        const long = join(root, 'a'.repeat(100), 'b'.repeat(100)); mkdirSync(long, { recursive: true });
        expect(launch(long)).toEqual({});
        // From a subfolder or worktree Claude reads the local settings of the main checkout.
        mkdirSync(join(repo, '.claude'));
        writeFileSync(join(repo, '.claude', 'settings.local.json'), JSON.stringify({ autoMemoryDirectory: '~/notes' }));
        expect(launch(join(repo, 'src'))).toEqual({});
        expect(launch(worktree)).toEqual({});
        rmSync(join(repo, '.claude'), { recursive: true });
        for (const settings of ['{"autoMemoryDirectory":"~/notes"}', '{"autoMemory\\u0044irectory":"~/notes"}', '{']) {
            writeFileSync(join(active, 'settings.json'), settings);
            expect(launch(repo)).toEqual({});
        }
    });

    const chosen = (env: Record<string, string>) => ({ ...env, HAPPIER_SPAWN_EXPLICIT_ENV_KEYS_JSON: JSON.stringify(Object.keys(env)) });

    it.each([
        { keyName: 'ANTHROPIC_AUTH_TOKEN', interactiveTerminal: false, expected: { ANTHROPIC_AUTH_TOKEN: 'profile-key' } },
        { keyName: 'ANTHROPIC_API_KEY', interactiveTerminal: false, expected: { ANTHROPIC_API_KEY: 'profile-key' } },
        { keyName: 'ANTHROPIC_AUTH_TOKEN', interactiveTerminal: true, expected: { ANTHROPIC_AUTH_TOKEN: 'profile-key' } },
        // Claude asks in the terminal before it uses ANTHROPIC_API_KEY.
        { keyName: 'ANTHROPIC_API_KEY', interactiveTerminal: true, expected: { ANTHROPIC_AUTH_TOKEN: 'profile-key', ANTHROPIC_CUSTOM_HEADERS: 'x-api-key: profile-key' } },
    ])('puts the address and $keyName of the profile before every other sign-in (terminal: $interactiveTerminal)', ({ keyName, interactiveTerminal, expected }) => {
        const root = mkdtempSync(join(tmpdir(), 'claude-profile-endpoint-')); roots.push(root);
        const settingsPath = join(root, 'launch.json');
        writeFileSync(settingsPath, JSON.stringify({ hooks: { SessionStart: [] } }));
        const overlay = resolveClaudeLaunchSettingsOverlayArg({
            args: ['--settings', JSON.stringify({ theme: 'dark', apiKeyHelper: 'echo own', env: { KEEP: 'yes', ANTHROPIC_BASE_URL: 'https://own.example', ANTHROPIC_AUTH_TOKEN: 'own' } })],
            env: { ...chosen({ ANTHROPIC_BASE_URL: 'https://provider.example/anthropic', [keyName]: 'profile-key' }), CLAUDE_CODE_OAUTH_TOKEN: 'own-login' },
            settingsPath, launchSettings: {}, interactiveTerminal,
        });
        if (process.platform !== 'win32') expect(statSync(overlay!).mode & 0o777).toBe(0o600);
        expect(JSON.parse(readFileSync(overlay!, 'utf8'))).toEqual({
            hooks: { SessionStart: [] }, theme: 'dark', apiKeyHelper: '',
            env: {
                KEEP: 'yes', ANTHROPIC_BASE_URL: 'https://provider.example/anthropic',
                ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_OAUTH_TOKEN: '', ANTHROPIC_CUSTOM_HEADERS: '',
                CLAUDE_CODE_OAUTH_TOKEN: '', CLAUDE_CODE_SETUP_TOKEN: '', CLAUDE_CODE_OAUTH_REFRESH_TOKEN: '', CLAUDE_CODE_OAUTH_SCOPES: '',
                CLAUDE_CODE_USE_BEDROCK: '', CLAUDE_CODE_USE_VERTEX: '', CLAUDE_CODE_USE_FOUNDRY: '', CLAUDE_CODE_USE_MANTLE: '', CLAUDE_CODE_USE_ANTHROPIC_AWS: '',
                CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD: '', CLAUDE_CODE_USE_GATEWAY: '', CLAUDE_CODE_USE_GATEWAY_AUTH: '',
                ...expected,
            },
        });
    });

    it('also turns off a switch that a later Claude may bring, but no option that only chooses a tool', () => {
        const root = mkdtempSync(join(tmpdir(), 'claude-profile-endpoint-switch-')); roots.push(root);
        const settingsFile = join(root, 'own.json'); const overlayPath = join(root, 'launch.overlay.json');
        const own = { CLAUDE_CODE_USE_POWERSHELL_TOOL: '1', CLAUDE_CODE_USE_LATER_CLOUD_A: '1' };
        writeFileSync(settingsFile, JSON.stringify({ env: own }));
        const shell = { CLAUDE_CODE_USE_LATER_CLOUD_B: '1', CLAUDE_CODE_USE_NATIVE_FILE_SEARCH: '1' };
        const start = (names: Record<string, string>) => {
            const overlay = resolveClaudeLaunchSettingsOverlayArg({
                args: ['--settings', settingsFile], env: { ...shell, ...chosen(names) }, settingsPath: undefined, overlayPath, launchSettings: {},
            });
            return JSON.parse(readFileSync(overlay!, 'utf8')).env;
        };
        const endpoint = start({ ANTHROPIC_BASE_URL: 'https://provider.example', ANTHROPIC_AUTH_TOKEN: 'profile-key' });
        expect(endpoint).toMatchObject({ CLAUDE_CODE_USE_POWERSHELL_TOOL: '1', CLAUDE_CODE_USE_LATER_CLOUD_A: '', CLAUDE_CODE_USE_LATER_CLOUD_B: '' });
        expect(endpoint).not.toHaveProperty('CLAUDE_CODE_USE_NATIVE_FILE_SEARCH');
        expect(start({ ANTHROPIC_BASE_URL: 'https://provider.example' })).toEqual(own);
    });

    it('never puts the key of the profile on the command line', () => {
        const root = mkdtempSync(join(tmpdir(), 'claude-profile-endpoint-inline-')); roots.push(root);
        const params = {
            env: chosen({ ANTHROPIC_BASE_URL: 'https://provider.example', ANTHROPIC_AUTH_TOKEN: 'profile-key' }),
            settingsPath: undefined, launchSettings: {},
        };
        const inline = resolveClaudeLaunchSettingsOverlayArg(params)!;
        expect(inline).not.toContain('profile-key');
        expect(JSON.parse(inline)).toMatchObject({ apiKeyHelper: '', env: { ANTHROPIC_API_KEY: '' } });
        const overlayPath = join(root, 'launch.overlay.json');
        expect(resolveClaudeLaunchSettingsOverlayArg({ ...params, overlayPath })).toBe(overlayPath);
        expect(JSON.parse(readFileSync(overlayPath, 'utf8')).env.ANTHROPIC_AUTH_TOKEN).toBe('profile-key');
        expect(() => resolveClaudeLaunchSettingsOverlayArg({ ...params, overlayPath: join(root, 'missing', 'x.json') })).toThrow();
    });

    it.each([
        ['a profile with only an address', chosen({ ANTHROPIC_BASE_URL: 'https://router.example' })],
        ['an address from the profile and a key from the shell', { ...chosen({ ANTHROPIC_BASE_URL: 'https://router.example' }), ANTHROPIC_AUTH_TOKEN: 'shell' }],
        ['an address from the profile and the API key of a connected account', {
            ...chosen({ ANTHROPIC_BASE_URL: 'https://router.example', ANTHROPIC_API_KEY: 'account-key' }),
            HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_JSON: JSON.stringify(['ANTHROPIC_API_KEY']),
        }],
        ["Anthropic's own address", chosen({ ANTHROPIC_BASE_URL: 'https://api.anthropic.com', ANTHROPIC_API_KEY: 'key' })],
        ['no profile', { ANTHROPIC_BASE_URL: 'https://router.example', ANTHROPIC_AUTH_TOKEN: 'shell' }],
    ])('leaves the own Claude settings alone for %s', (_name, env) => {
        expect(resolveClaudeLaunchSettingsOverlayArg({ env, settingsPath: '/tmp/launch.json', launchSettings: {} })).toBe('/tmp/launch.json');
        expect(resolveClaudeLaunchSettingsOverlayArg({ env, settingsPath: undefined, launchSettings: {} })).toBeUndefined();
    });

    it.each([
        { kind: 'group', optOut: undefined, expected: false },
        { kind: 'group', optOut: '1', expected: true },
        { kind: 'profile', optOut: '0', expected: undefined },
        { kind: 'native', optOut: '0', expected: undefined },
    ])('merges the $kind usage-limit preference (opt-out $optOut) into one private overlay', ({ kind, optOut, expected }) => {
        scope.patch({
            HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify(kind === 'native' ? [] : [{
                kind, serviceId: 'claude-subscription', profileId: 'work', groupId: 'pool',
                activeProfileId: 'work', fallbackProfileId: 'work', generation: 1,
            }]),
            HAPPIER_CLAUDE_AUTO_CONTINUE_AT_USAGE_LIMIT: optOut,
        });
        const root = mkdtempSync(join(tmpdir(), 'happier-pool-launch-settings-'));
        roots.push(root);
        const settingsPath = join(root, 'launch.json');
        const base = JSON.stringify({ permissions: { allow: ['mcp__happier__change_title'] } });
        writeFileSync(settingsPath, base);
        const overlay = resolveClaudeLaunchSettingsOverlayArg({ settingsPath, launchSettings: { ultracode: true }, env: process.env });
        expect(overlay).toBeTruthy();
        const settings: Record<string, unknown> = JSON.parse(readFileSync(overlay!, 'utf8'));
        expect(settings.autoContinueAtUsageLimit).toBe(expected);
        expect(settings.ultracode).toBe(true);
        expect(settings.permissions).toEqual({ allow: ['mcp__happier__change_title'] });
        expect(readFileSync(settingsPath, 'utf8')).toBe(base);
    });
});
