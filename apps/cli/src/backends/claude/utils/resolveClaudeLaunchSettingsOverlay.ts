import { chmodSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argvOptionIndices } from '@/cli/commands/shared/argvFlags';
import { countClaudeCliOptionValues } from '../cli/flagArity';
import { findConnectedServiceChildSelection } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { CLAUDE_DEFAULT_CLEANUP_PERIOD_DAYS, readClaudeCleanupPeriodDays } from '../settings/claudeSessionRetentionSettings';
import { readSessionClaudeEndpointEnv } from '../auth/claudeProfileEndpoint';
import { logger } from '@/ui/logger';
import { resolveClaudeMemoryProjectId, resolveClaudeMemoryProjectRoot } from './path';
import { resolveConfiguredClaudeConfigDir } from './resolveConfiguredClaudeConfigDir';

export const CLAUDE_AUTO_CONTINUE_AT_USAGE_LIMIT_ENV_KEY = 'HAPPIER_CLAUDE_AUTO_CONTINUE_AT_USAGE_LIMIT';
export const CLAUDE_NATIVE_CONFIG_DIR_ENV_KEY = 'HAPPIER_CLAUDE_NATIVE_CONFIG_DIR';

/** Claude variables that already move its memory. */
const CLAUDE_MEMORY_LOCATION_ENV_KEYS = ['CLAUDE_COWORK_MEMORY_PATH_OVERRIDE', 'CLAUDE_CODE_REMOTE_MEMORY_DIR', 'CLAUDE_CODE_PROJECT_DIR_NAME'];

function readHomeCleanupPeriodDays(home: string): Readonly<{ days: number | undefined }> | null {
    try {
        const settings: unknown = JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8'));
        if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
        const raw = (settings as Record<string, unknown>).cleanupPeriodDays;
        const days = readClaudeCleanupPeriodDays(raw);
        return raw !== undefined && days === undefined ? null : { days };
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { days: undefined } : null;
    }
}

/** The native `projects` folder that a connected account's home links to, if it does. */
function resolveSharedNativeProjects(env: NodeJS.ProcessEnv): Readonly<{ nativeHome: string; activeHome: string; projectsPath: string }> | null {
    const nativeHome = env[CLAUDE_NATIVE_CONFIG_DIR_ENV_KEY]?.trim();
    if (!nativeHome) return null;
    const activeHome = resolveConfiguredClaudeConfigDir({ env });
    try {
        if (realpathSync(activeHome) === realpathSync(nativeHome)) return null;
        const projectsPath = realpathSync(join(nativeHome, 'projects'));
        return realpathSync(join(activeHome, 'projects')) === projectsPath ? { nativeHome, activeHome, projectsPath } : null;
    } catch {
        // No shared store has been established, so nothing about it may be inferred.
        return null;
    }
}

/** A settings file that exists but cannot be read may select a folder, so it counts as a choice. */
function maySelectMemoryDirectory(settingsPath: string): boolean {
    try {
        const settings: unknown = JSON.parse(readFileSync(settingsPath, 'utf8'));
        return !settings || typeof settings !== 'object' || 'autoMemoryDirectory' in settings;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code !== 'ENOENT';
    }
}

/**
 * Claude asks before every memory edit when its memory path passes through the `projects` link of a
 * connected account, and no allow rule prevents that. Name the same folder by its real path instead.
 */
function resolveSharedNativeMemoryDirectory(env: NodeJS.ProcessEnv, cwd: string | undefined): string | undefined {
    if (!cwd || CLAUDE_MEMORY_LOCATION_ENV_KEYS.some((key) => env[key])) return undefined;
    const shared = resolveSharedNativeProjects(env);
    if (!shared) return undefined;
    try {
        const projectRoot = resolveClaudeMemoryProjectRoot(cwd);
        const settingsPaths = [
            join(shared.activeHome, 'settings.json'),
            join(cwd, '.claude', 'settings.json'),
            join(cwd, '.claude', 'settings.local.json'),
            // From a subfolder or worktree Claude reads the local settings of the main checkout.
            join(projectRoot, '.claude', 'settings.local.json'),
        ];
        if (settingsPaths.some(maySelectMemoryDirectory)) return undefined;
        const projectId = resolveClaudeMemoryProjectId(projectRoot);
        if (projectId) return join(shared.projectsPath, projectId, 'memory');
        logger.warnFile('[claude] Memory folder name is too long to predict; Claude will ask before memory edits');
    } catch (error) {
        logger.warnFile('[claude] Could not resolve the memory folder; Claude will ask before memory edits', error);
    }
    // Without a certain folder name Claude keeps its own path, which only costs the prompt.
    return undefined;
}

function resolveSharedNativeTranscriptRetention(env: NodeJS.ProcessEnv, proposedDays: number | undefined): number | undefined {
    const shared = resolveSharedNativeProjects(env);
    if (!shared) return undefined;
    const { nativeHome, activeHome } = shared;
    try {
        if (realpathSync(join(activeHome, 'settings.json')) === realpathSync(join(nativeHome, 'settings.json'))) return undefined;
    } catch { /* A missing settings file is a distinct settings source. */ }
    const native = readHomeCleanupPeriodDays(nativeHome);
    const active = readHomeCleanupPeriodDays(activeHome);
    if (!native || !active) return undefined;
    const launchDays = proposedDays ?? active.days ?? CLAUDE_DEFAULT_CLEANUP_PERIOD_DAYS;
    // Either settings home can retain transcripts in their shared store.
    const sharedDays = Math.max(launchDays, native.days ?? launchDays, active.days ?? launchDays);
    return sharedDays > launchDays ? sharedDays : undefined;
}

/**
 * In the terminal Claude asks before it uses ANTHROPIC_API_KEY, but uses a token at once. The key was already chosen
 * with the profile, so it goes as the token and in its own header, as Claude sends the key of a helper command.
 */
function projectTerminalEndpointEnv(endpoint: Record<string, string>): Record<string, string> {
    const key = endpoint.ANTHROPIC_API_KEY;
    return !key ? endpoint : {
        ...endpoint,
        ANTHROPIC_API_KEY: '',
        ANTHROPIC_AUTH_TOKEN: endpoint.ANTHROPIC_AUTH_TOKEN || key,
        ANTHROPIC_CUSTOM_HEADERS: [endpoint.ANTHROPIC_CUSTOM_HEADERS, `x-api-key: ${key}`].filter(Boolean).join('\n'),
    };
}

function chmodPrivateFileIfSupported(path: string): void {
    if (process.platform === 'win32') return;
    try {
        chmodSync(path, 0o600);
    } catch {
        // Best-effort hardening; write mode still applies on first creation.
    }
}

export function buildClaudePermissionModeLaunchSettings(
    permissionMode: string | undefined,
): Readonly<Record<string, unknown>> {
    // Claude Code treats bypass mode selection and acknowledgement as distinct inputs. Happier's
    // yolo selection is the user's explicit bypass choice, so carry it through Claude's trusted
    // per-launch settings tier. Never put this in project settings (Claude intentionally ignores
    // it there to prevent an untrusted repository from suppressing the safety confirmation).
    return permissionMode === 'bypassPermissions'
        ? { skipDangerousModePermissionPrompt: true }
        : {};
}

/**
 * Resolve Claude's single `--settings` overlay without mutating the generated base settings.
 *
 * Claude keeps only the first `--settings` value. When launch-only settings are needed, merge
 * them into a private sibling file so every launch path presents one authoritative overlay.
 * Keys listed in `unsafeInlineKeys` are omitted from the argv fallback if the sibling cannot be
 * written (the unified-terminal statusline command contains a path to a private secret file).
 */
export function resolveClaudeLaunchSettingsOverlayArg(params: Readonly<{
    settingsPath: string | undefined;
    cwd?: string;
    /** Existing launch arguments; settings entries are consumed into the single returned overlay. */
    args?: string[];
    launchSettings: Readonly<Record<string, unknown>>;
    unsafeInlineKeys?: readonly string[] | undefined;
    /** Private file for launch settings that hold a key, when there is no generated base settings file. */
    overlayPath?: string;
    interactiveTerminal?: boolean;
    env: NodeJS.ProcessEnv;
}>): string | undefined {
    const env = params.env;
    const hasPool = (['claude-subscription', 'anthropic'] as const).some((serviceId) =>
        findConnectedServiceChildSelection(env, serviceId)?.kind === 'group');
    const launchSettings = {
        ...params.launchSettings,
        ...(hasPool ? { autoContinueAtUsageLimit: env[CLAUDE_AUTO_CONTINUE_AT_USAGE_LIMIT_ENV_KEY] === '1' } : {}),
    };
    let userSettingsValue: string | undefined;
    const args = params.args;
    if (args) {
        const settingsIndices = new Set<number>();
        for (const index of argvOptionIndices(args, countClaudeCliOptionValues)) {
            const arg = args[index];
            if (arg === '--settings') {
                settingsIndices.add(index);
                if (countClaudeCliOptionValues(args, index) === 1) {
                    userSettingsValue ??= args[index + 1];
                    settingsIndices.add(index + 1);
                }
            } else if (arg.startsWith('--settings=')) {
                userSettingsValue ??= arg.slice('--settings='.length);
                settingsIndices.add(index);
            }
        }
        args.splice(0, args.length, ...args.filter((_, index) => !settingsIndices.has(index)));
    }

    const settingsPath = params.settingsPath ? resolve(params.cwd ?? '.', params.settingsPath) : undefined;
    let base: Record<string, unknown> = {};
    if (settingsPath) {
        try {
            const parsed = JSON.parse(readFileSync(settingsPath, 'utf8')) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                base = { ...base, ...parsed as Record<string, unknown> };
            }
        } catch {
            // Unreadable base settings: fall through to the launch-only overlay. Passing the
            // broken file path would lose the launch settings and the base settings alike.
        }
    }

    if (userSettingsValue !== undefined) {
        try {
            let parsed: unknown;
            try { parsed = JSON.parse(userSettingsValue); }
            catch { parsed = JSON.parse(readFileSync(resolve(params.cwd ?? '.', userSettingsValue), 'utf8')); }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
            const user = parsed as Record<string, unknown>;
            const generatedPermissions = base.permissions;
            const userPermissions = user.permissions;
            base = { ...base, ...user };
            if (generatedPermissions && typeof generatedPermissions === 'object' && !Array.isArray(generatedPermissions)
                && userPermissions && typeof userPermissions === 'object' && !Array.isArray(userPermissions)) {
                const generated = generatedPermissions as Record<string, unknown>;
                const explicit = userPermissions as Record<string, unknown>;
                base.permissions = {
                    ...generated, ...explicit,
                    ...(Array.isArray(generated.allow) && Array.isArray(explicit.allow)
                        ? { allow: [...new Set([...generated.allow, ...explicit.allow])] } : {}),
                };
            }
        } catch {
            throw new Error('Unable to read Claude launch settings');
        }
    }

    const merged: Record<string, unknown> = {
        ...base,
        ...launchSettings,
    };

    const existing = merged.env && typeof merged.env === 'object' && !Array.isArray(merged.env) ? merged.env : {};
    const endpointEnv = readSessionClaudeEndpointEnv(env, existing);
    if (endpointEnv) {
        // The profile's address and key win over the person's own Claude settings, which stay as they are.
        merged.env = { ...existing, ...(params.interactiveTerminal ? projectTerminalEndpointEnv(endpointEnv) : endpointEnv) };
        // Empty turns the person's own helper command off for this start; Claude drops all settings for null.
        merged.apiKeyHelper = '';
    }

    const sharedNativeRetention = resolveSharedNativeTranscriptRetention(env, readClaudeCleanupPeriodDays(merged.cleanupPeriodDays));
    if (sharedNativeRetention !== undefined) merged.cleanupPeriodDays = sharedNativeRetention;
    // Without a private overlay file, adding a key would put the person's settings file on the command line.
    const canAddMemoryDirectory = merged.autoMemoryDirectory === undefined && (userSettingsValue === undefined || settingsPath !== undefined);
    const sharedNativeMemory = canAddMemoryDirectory ? resolveSharedNativeMemoryDirectory(env, params.cwd) : undefined;
    if (sharedNativeMemory !== undefined) merged.autoMemoryDirectory = sharedNativeMemory;
    const sharesNativeStore = sharedNativeRetention !== undefined || sharedNativeMemory !== undefined;
    if (!endpointEnv && !settingsPath && Object.keys(launchSettings).length === 0 && !sharesNativeStore) return userSettingsValue;
    if (!endpointEnv && Object.keys(launchSettings).length === 0 && userSettingsValue === undefined && !sharesNativeStore) return params.settingsPath;

    const overlayPath = settingsPath ? settingsPath.replace(/\.json$/, '.overlay.json')
        : endpointEnv ? params.overlayPath : undefined;
    if (overlayPath) {
        try {
            writeFileSync(overlayPath, JSON.stringify(merged, null, 2), { mode: 0o600 });
            chmodPrivateFileIfSupported(overlayPath);
            return overlayPath;
        } catch (error) {
            if (endpointEnv) throw error;
            // The non-secret launch settings remain safe to pass as inline JSON.
        }
    }

    const inlineSettings = { ...merged };
    for (const key of params.unsafeInlineKeys ?? []) {
        delete inlineSettings[key];
    }
    if (endpointEnv) {
        // A key never goes on the command line; Claude reads it from its environment.
        inlineSettings.env = Object.fromEntries(Object.entries(endpointEnv).filter(([, value]) => value === ''));
    }
    return JSON.stringify(inlineSettings);
}
