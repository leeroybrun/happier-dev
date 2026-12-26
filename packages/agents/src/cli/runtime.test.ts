import { describe, expect, it } from 'vitest';

import * as agentCliRuntimeModule from './runtime.js';
import { getProviderCliManualInstallSummaryLines } from './providerCliInstallGuidance.js';
import { BUNDLED_AGENT_DEFINITIONS_BY_ID } from '../generated/bundledAgentDefinitions.js';
import { AGENT_IDS } from '../types.js';
import { LEGACY_CONFIGURED_BACKEND_SENTINEL_ID } from '../compat/legacyConfiguredBackend.js';
import {
  CANONICAL_AGENT_CLI_RUNTIME_SPECS,
  getAgentCliRuntimeSpec as readAgentCliRuntimeSpec,
  getAgentCliSetupRecommendedIds,
  getAgentCliSetupSupportedIds,
  type AgentCliRuntimeSpec,
  AGENT_CLI_RUNTIME_SPECS,
} from './runtime.js';
import * as legacyCustomAcpCompat from '../compat/customAcp.js';
import { getAgentCliRuntimeSpecForLookupId } from './runtimeLookup.js';

function getAgentCliRuntimeSpec(id: AgentCliRuntimeSpec['id']): AgentCliRuntimeSpec {
  const spec = readAgentCliRuntimeSpec(id);
  if (!spec) throw new Error(`Expected native CLI metadata for ${id}`);
  return spec;
}

describe('AGENT_CLI_RUNTIME_SPECS', () => {
  it('uses directly spawnable Windows PowerShell executables for every vendor recipe', () => {
    for (const providerId of AGENT_IDS) {
      for (const command of readAgentCliRuntimeSpec(providerId)?.manualInstallRecipes?.win32 ?? []) {
        if (command.args.includes('-Command')) {
          expect(command.cmd, providerId).toBe('powershell.exe');
        }
      }
    }
  });

  it('projects the official Cursor install recipes and copyable Windows guidance', () => {
    const cursor = getAgentCliRuntimeSpec('cursor');
    expect(cursor.knownEnvironmentBinDirs).toContainEqual({ envVar: 'LOCALAPPDATA', relativeDir: 'cursor-agent' });
    expect(cursor.nativeUpdate).toEqual({ args: ['update', '--channel', 'cursor'],
      installPaths: ['.local/share/cursor-agent', 'AppData/Local/cursor-agent'] });
    expect(cursor.manualInstallRecipes?.win32?.[0]).toEqual({
      cmd: 'powershell.exe',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "irm 'https://cursor.com/install?win32=true' | iex"],
    });
    for (const platform of ['darwin', 'linux'] as const) {
      expect(cursor.manualInstallRecipes?.[platform]?.[0]).toEqual({
        cmd: 'bash', args: ['-lc', 'curl -fsSL https://cursor.com/install | bash'],
      });
    }
    expect(getProviderCliManualInstallSummaryLines('cursor')).toContain(
      "  Windows (PowerShell): irm 'https://cursor.com/install?win32=true' | iex",
    );
  });

  it('uses the explicit unified stable Grok channel for fresh installs and existing vendor installs', () => {
    const grok = getAgentCliRuntimeSpec('grok');
    for (const platform of ['darwin', 'linux'] as const) {
      expect(grok.manualInstallRecipes?.[platform]?.[0]?.args.at(-1)).toMatch(
        /https:\/\/x\.ai\/cli\/unified\/install\.sh.*GROK_CHANNEL=stable/,
      );
    }
    expect(grok.manualInstallRecipes?.win32?.[0]?.args.at(-1)).toMatch(
      /GROK_CHANNEL = 'stable'.*https:\/\/x\.ai\/cli\/unified\/install\.ps1/,
    );
    expect(grok.nativeUpdate).toEqual({ recipe: true, installPaths: ['.grok'] });
  });

  it('does not invent native CLI facts when an Agent has no declared executable', () => {
    expect(agentCliRuntimeModule.projectAgentCliRuntimeSpec('codex', undefined)).toBeNull();
  });

  it('projects canonical runtime specs from bundled native CLI metadata', () => {
    for (const providerId of AGENT_IDS) {
      if (!BUNDLED_AGENT_DEFINITIONS_BY_ID[providerId].cli) {
        expect(readAgentCliRuntimeSpec(providerId)).toBeNull();
        expect(getAgentCliSetupSupportedIds()).not.toContain(providerId);
        continue;
      }
      expect(BUNDLED_AGENT_DEFINITIONS_BY_ID[providerId]).not.toHaveProperty('agentCliRuntime');
      expect(getAgentCliRuntimeSpec(providerId).id).toBe(providerId);
    }
  });

  it('marks backend CLIs as system-first by default', () => {
    expect(getAgentCliRuntimeSpec('codex').sourcePreferenceDefault).toBe('system-first');
    expect(getAgentCliRuntimeSpec('gemini').sourcePreferenceDefault).toBe('system-first');
    expect(getAgentCliRuntimeSpec('claude').sourcePreferenceDefault).toBe('system-first');
  });

  it('declares managed binary sources for binary-backed CLIs', () => {
    expect(getAgentCliRuntimeSpec('codex')).toMatchObject({
      sourcePreferenceDefault: 'system-first',
      managedInstall: {
        kind: 'github_release_binary',
        binaryName: 'codex',
        githubRepo: 'openai/codex',
        assetNameByPlatform: {
          win32: {
            x64: 'codex-package-x86_64-pc-windows-msvc.tar.gz',
          },
        },
        archiveEntriesByPlatform: {
          win32: [
            { archivePath: 'bin/codex.exe', destinationPath: 'bin/codex.exe' },
            { archivePath: 'bin/codex-code-mode-host.exe', destinationPath: 'bin/codex-code-mode-host.exe' },
            {
              archivePath: 'codex-resources/codex-command-runner.exe',
              destinationPath: 'codex-resources/codex-command-runner.exe',
            },
            {
              archivePath: 'codex-resources/codex-windows-sandbox-setup.exe',
              destinationPath: 'codex-resources/codex-windows-sandbox-setup.exe',
            },
          ],
        },
        archiveExtractionLimits: {
          maxFileBytes: 384 * 1024 * 1024,
        },
      },
    });
    const codexManagedInstall = getAgentCliRuntimeSpec('codex').managedInstall;
    expect(codexManagedInstall?.kind).toBe('github_release_binary');
    if (codexManagedInstall?.kind !== 'github_release_binary') return;
    const archiveExtractionLimits = codexManagedInstall.archiveExtractionLimits;
    expect(archiveExtractionLimits).toBeDefined();
    if (!archiveExtractionLimits) return;
    expect(archiveExtractionLimits.maxFileBytes).toBeGreaterThan(378_520_880);
    expect(archiveExtractionLimits).not.toHaveProperty('maxExpandedBytes');
    expect(getAgentCliRuntimeSpec('ohMyPi')).toMatchObject({
      sourcePreferenceDefault: 'system-first',
      managedInstall: {
        kind: 'github_release_binary',
        binaryName: 'omp',
        githubRepo: 'can1357/oh-my-pi',
      },
    });
  });

  it('declares managed package sources for package-backed CLIs', () => {
    expect(getAgentCliRuntimeSpec('opencode')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@opencode/cli',
        binaryName: 'opencode',
        allowBuild: true,
      },
    });
    expect(getAgentCliRuntimeSpec('gemini')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@google/gemini-cli',
        binaryName: 'gemini',
      },
    });
    expect(getAgentCliRuntimeSpec('qwen')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@qwen-code/qwen-code',
        binaryName: 'qwen',
      },
    });
  });

  it('keeps vendor-recipe providers without managed installation metadata', () => {
    expect(getAgentCliRuntimeSpec('claude')).toMatchObject({
      title: 'Claude Code CLI',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
      manualInstallRecipes: {
        darwin: [expect.objectContaining({ cmd: 'bash' })],
      },
      acceptsJavaScriptFileOverride: true,
      installGuideUrl: 'https://code.claude.com/docs/en/setup',
    });
    expect(getAgentCliRuntimeSpec('ohMyPi')).toMatchObject({
      acceptsJavaScriptFileOverride: true,
    });
    expect(getAgentCliRuntimeSpec('qwen')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@qwen-code/qwen-code',
        binaryName: 'qwen',
      },
      manualInstallKind: 'command',
      manualInstallRecipes: null,
    });
  });

  it('keeps upstream manual install hints on the runtime catalog for vendor-recipe providers', () => {
    expect(JSON.stringify(getAgentCliRuntimeSpec('claude'))).toContain('claude.ai/install.sh');
    expect(JSON.stringify(getAgentCliRuntimeSpec('kimi'))).toContain('code.kimi.com/kimi-code/install.sh');
  });

  it('declares Cursor as a system-first vendor CLI with cursor-agent as the primary binary', () => {
    const cursor = (AGENT_CLI_RUNTIME_SPECS as Readonly<Record<string, AgentCliRuntimeSpec>>).cursor;

    expect(cursor).toEqual(expect.objectContaining({
      id: 'cursor',
      title: 'Cursor Agent CLI',
      binaryName: 'cursor-agent',
      knownUserBinDirSuffixes: ['.local/bin'],
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'vendor_recipe',
      acceptsJavaScriptFileOverride: false,
      installGuideUrl: 'https://cursor.com/docs/cli/installation',
      docsUrl: 'https://cursor.com/docs/cli',
    }));
  });

  it('keeps provider-specific setup guide links on the runtime catalog when they differ from general docs', () => {
    expect(getAgentCliRuntimeSpec('claude').installGuideUrl).toBe('https://code.claude.com/docs/en/setup');
    expect(getAgentCliRuntimeSpec('opencode').installGuideUrl).toBe('https://dev.opencode.ai/v2/docs/');
    expect(getAgentCliRuntimeSpec('kimi').installGuideUrl).toBe('https://moonshotai.github.io/kimi-code/docs/en/reference/kimi-command.html');
    expect(getAgentCliRuntimeSpec('qwen').installGuideUrl).toBe('https://qwenlm.github.io/qwen-code-docs/');
    expect(getAgentCliRuntimeSpec('ohMyPi').installGuideUrl).toBe('https://github.com/can1357/oh-my-pi#via-bun-recommended');
    expect(getAgentCliRuntimeSpec('pi').installGuideUrl).toBe('https://github.com/badlogic/pi-mono');
    expect(getAgentCliRuntimeSpec('codex').installGuideUrl).toBeNull();
  });

  it('captures vendor-specific user bin directories on the runtime catalog', () => {
    expect(getAgentCliRuntimeSpec('claude')).toMatchObject({
      knownUserBinDirSuffixes: ['.local/bin'],
      systemCommandResolutionStrategy: 'known-user-first-runnable',
    });
    expect(getAgentCliRuntimeSpec('kimi')).toMatchObject({
      knownUserBinDirSuffixes: ['.local/bin', '.kimi-code/bin'],
    });
    expect(getAgentCliRuntimeSpec('opencode')).toMatchObject({
      knownUserBinDirSuffixes: ['.opencode/bin', '.local/bin', 'AppData/Roaming/npm'],
    });
    expect(getAgentCliRuntimeSpec('ohMyPi')).toMatchObject({
      knownUserBinDirSuffixes: ['.bun/bin'],
    });
    expect(getAgentCliRuntimeSpec('codex').knownUserBinDirSuffixes).toBeNull();
    expect(getAgentCliRuntimeSpec('codex')).not.toHaveProperty('systemCommandResolutionStrategy');
  });

  it('keeps manual-install metadata only when the provider intentionally exposes user-facing guidance', () => {
    expect(getAgentCliRuntimeSpec('codex').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('gemini').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('auggie').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('kilo').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('pi').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('copilot').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('qwen').manualInstallRecipes).toBeNull();
    expect(getAgentCliRuntimeSpec('ohMyPi')).toMatchObject({
      manualInstallKind: 'vendor_recipe',
      manualInstallRecipes: {
        darwin: [expect.objectContaining({ cmd: 'bun' })],
        linux: [expect.objectContaining({ cmd: 'bun' })],
        win32: [expect.objectContaining({ cmd: 'bun' })],
      },
    });
    expect(getAgentCliRuntimeSpec('opencode')).toMatchObject({
      managedInstall: {
        kind: 'managed_package',
        packageName: '@opencode/cli',
        binaryName: 'opencode',
        allowBuild: true,
      },
      manualInstallKind: 'command',
      manualInstallRecipes: null,
    });
  });

  it('keeps the shared agent CLI runtime artifact map canonical-only', () => {
    expect(Object.keys(AGENT_CLI_RUNTIME_SPECS).sort()).toEqual([...AGENT_IDS].sort());
  });

  it('keeps customAcp out of the canonical agent CLI runtime specs while preserving explicit compat lookup', () => {
    expect(Object.keys(CANONICAL_AGENT_CLI_RUNTIME_SPECS).sort()).toEqual(
      [...AGENT_IDS].filter((agentId) => agentId !== LEGACY_CONFIGURED_BACKEND_SENTINEL_ID).sort(),
    );
    expect(CANONICAL_AGENT_CLI_RUNTIME_SPECS).not.toHaveProperty(LEGACY_CONFIGURED_BACKEND_SENTINEL_ID);
    expect('LEGACY_CUSTOM_ACP_AGENT_CLI_RUNTIME_SPEC' in agentCliRuntimeModule).toBe(false);
    expect(legacyCustomAcpCompat.getLegacyCustomAcpAgentCliRuntimeSpec()).toMatchObject({
      id: LEGACY_CONFIGURED_BACKEND_SENTINEL_ID,
      title: 'Custom ACP',
      binaryName: 'custom-acp',
      sourcePreferenceDefault: 'system-first',
      managedInstall: null,
      manualInstallKind: 'none',
      acceptsJavaScriptFileOverride: false,
      docsUrl: null,
    });
    expect(getAgentCliRuntimeSpecForLookupId(LEGACY_CONFIGURED_BACKEND_SENTINEL_ID)).toEqual(
      legacyCustomAcpCompat.getLegacyCustomAcpAgentCliRuntimeSpec(),
    );
    expect(getAgentCliRuntimeSpecForLookupId('codex')).toEqual(getAgentCliRuntimeSpec('codex'));
  });

  it('derives the setup-supported provider list from installable runtime specs', () => {
    expect(getAgentCliSetupSupportedIds()).toEqual([
      'claude',
      'codex',
      'opencode',
      'antigravity',
      'gemini',
      'grok',
      'auggie',
      'qwen',
      'kimi',
      'kilo',
      'kiro',
      'devin',
      'fx',
      'droid',
      'codebuddy',
      'cursor',
      'ohMyPi',
      'pi',
      'copilot',
      'coderabbit',
      'deepsec',
      'muse',
    ]);
    expect(getAgentCliSetupSupportedIds()).not.toContain('customAcp');
  });

  it('derives the recommended setup provider list as an ordered subset of the supported providers', () => {
    const recommendedFromRuntimeSpecs = getAgentCliSetupSupportedIds()
      .map((providerId) => ({
        providerId,
        order: getAgentCliRuntimeSpec(providerId).setupRecommendation?.order,
      }))
      .filter((entry): entry is { providerId: AgentCliRuntimeSpec['id']; order: number } =>
        typeof entry.order === 'number',
      )
      .sort((left, right) => left.order - right.order)
      .map((entry) => entry.providerId);

    expect(getAgentCliSetupRecommendedIds()).toEqual([
      'claude',
      'codex',
      'gemini',
      'opencode',
    ]);
    expect(getAgentCliSetupRecommendedIds()).toEqual(recommendedFromRuntimeSpecs);
    expect(getAgentCliSetupRecommendedIds().every((providerId) =>
      getAgentCliSetupSupportedIds().includes(providerId),
    )).toBe(true);
  });
});
