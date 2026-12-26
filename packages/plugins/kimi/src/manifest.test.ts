import {
  derivePluginDaemonContributionRegistrationRights,
  ingestPluginManifestV2,
} from '@happier-dev/protocol';
import { describe, expect, it } from 'vitest';

import { serializeCanonicalPluginManifest } from '../../../../apps/cli/src/plugins/manifest/serialize.js';

import { PLUGIN_MANIFEST } from './manifest.js';

describe('Kimi plugin manifest', () => {
  it('declares the Kimi runtime with ACP continuation support', () => {
    const result = ingestPluginManifestV2(PLUGIN_MANIFEST);
    expect(result).toMatchObject({ ok: true });
    expect(ingestPluginManifestV2(JSON.stringify(PLUGIN_MANIFEST))).toEqual(result);
    expect(PLUGIN_MANIFEST).toHaveProperty('entrypoints.daemon', './.happier-plugin-build/daemon.js');
    expect(PLUGIN_MANIFEST.contributes.agents).toEqual([
      expect.objectContaining({
        id: 'kimi',
        runtime: expect.objectContaining({ kind: 'custom' }),
        primary: 'sessions',
        capabilities: expect.objectContaining({
          surfaces: ['terminal', 'externalSessions'],
          sessions: expect.objectContaining({
            open: ['create', 'resume', 'fork'],
            delivery: ['newTurn', 'followUp'],
            cancel: true,
            configuration: true,
          }),
          tools: { delivery: 'native_mcp' },
        }),
      }),
    ]);
  });

  it('declares one native history source for the custom ACP runtime', () => {
    const agent = PLUGIN_MANIFEST.contributes.agents[0];
    expect(agent.capabilities.surfaces).toContain('externalSessions');
    expect(agent.surfaces?.externalSession).toEqual({
      sources: [{
        sourceKind: 'kimiCodeHome',
        contentSearch: true,
        schema: { fields: [
          { kind: 'literal', name: 'kind', value: 'kimiCodeHome' },
          { kind: 'string', name: 'homeDir', nullish: true },
          { kind: 'string', name: 'sessionDirectory', nullish: true },
        ] },
        key: { segments: [{ kind: 'literal', value: 'kimiCodeHome' }] },
        instances: [{ kind: 'default', constants: {} }],
      }],
    });
    expect(agent).toMatchObject({ primary: 'sessions', runtime: { kind: 'custom' } });
    expect(agent.capabilities.sessions?.open).toContain('resume');
  });

  it('requires its plugin-authored native reader registration', () => {
    expect(derivePluginDaemonContributionRegistrationRights(
      PLUGIN_MANIFEST.contributes as unknown as Readonly<Record<string, unknown>>,
    )).toContainEqual(expect.objectContaining({
      family: 'agents',
      localId: 'kimi',
      requiredFields: expect.arrayContaining(['factory', 'externalSessions']),
    }));
  });

  it('declares the custom runtime entrypoint without legacy Python settings', () => {
    const agent = PLUGIN_MANIFEST.contributes.agents[0];
    expect(agent.runtime).toMatchObject({
      kind: 'custom',
      permissionModeMapping: {
        default: 'default',
        'safe-yolo': ['yolo', 'default'],
        yolo: ['auto', 'default'],
      },
    });
    expect(agent).not.toHaveProperty('cliSessionCommand');
    expect(PLUGIN_MANIFEST.contributes).not.toHaveProperty('hooks');
    expect(PLUGIN_MANIFEST.contributes.settings ?? []).toEqual([]);
    expect(PLUGIN_MANIFEST.hostAccess.required).toContainEqual(expect.objectContaining({
      id: 'kimi-process',
      capability: 'process',
      scope: expect.objectContaining({ executables: [{ kind: 'systemTool', id: 'kimi-cli' }] }),
    }));
  });

  it('installs and authenticates through the current Kimi Code vendor contract', () => {
    const agent = PLUGIN_MANIFEST.contributes.agents[0];
    expect(agent?.cli).toMatchObject({
      displayName: 'Kimi Code CLI',
      executable: { binaryName: 'kimi', sourcePreference: 'system-first' },
      install: {
        managed: null,
        guideUrl: 'https://moonshotai.github.io/kimi-code/docs/en/reference/kimi-command.html',
        docsUrl: 'https://moonshotai.github.io/kimi-code/',
      },
      auth: {
        support: 'login_terminal',
        loginLaunches: [{ kind: 'primary', args: ['login'] }],
      },
    });
    expect(JSON.stringify(agent?.cli?.install)).toContain('code.kimi.com/kimi-code/install.sh');
    expect(JSON.stringify(agent?.cli?.install)).toContain('code.kimi.com/kimi-code/install.ps1');
  });

  it('resolves only the current Kimi Code executable', () => {
    // The retired Python `kimi-cli` binary must not be launchable as Kimi Code:
    // it negotiates a different ACP capability set, so resolving it would give a
    // session that fails one control at a time instead of an obviously wrong
    // install. `kimi-cli` remains only a session flavor alias.
    const systemTool = PLUGIN_MANIFEST.contributes.systemTools
      .find((tool) => tool.id === 'kimi-cli');
    expect(systemTool?.executableNames).toEqual(['kimi']);
    expect(PLUGIN_MANIFEST.contributes.agents[0]?.cli?.executable)
      .toMatchObject({ systemCommandResolutionStrategy: 'path-first' });
  });

  it('declares capability-based readiness so selection never orders by semver', () => {
    // Retired `kimi-cli` releases sort above current Kimi Code releases, and a
    // legacy install may own the `kimi` name while answering `kimi acp` without
    // the `migrate` command surface. The readiness declaration below is the
    // provider-owned data the generic system-tool resolution owner consumes:
    // fingerprints plus command surface decide, versions are never read.
    const systemTool = PLUGIN_MANIFEST.contributes.systemTools
      .find((tool) => tool.id === 'kimi-cli');
    expect(systemTool?.readiness).toMatchObject({
      acpProbeArgs: ['acp'],
      currentFingerprint: {
        loadSession: true,
        sessionCapabilities: ['list', 'resume', 'close', 'delete', 'fork'],
        mcpHttp: true,
        mcpSse: true,
      },
      legacyFingerprint: {
        loadSession: true,
        sessionCapabilities: ['list', 'resume'],
        absentSessionCapabilities: ['close', 'delete', 'fork'],
        mcpHttp: true,
        mcpSse: false,
      },
      commandSurfaceArgs: ['migrate', '--help'],
      legacyExecutableNames: ['kimi-cli'],
    });
    expect(systemTool?.readiness?.legacyGuidance).toContain('kimi migrate');
    expect(systemTool?.readiness).not.toHaveProperty('minimumVersion');
  });

  it('preserves native MCP delivery and the executable set through the package manifest round trip', () => {
    const source = ingestPluginManifestV2(PLUGIN_MANIFEST);
    if (!source.ok) throw new Error(JSON.stringify(source.diagnostics));
    const published = ingestPluginManifestV2(serializeCanonicalPluginManifest(source.manifest));
    if (!published.ok) throw new Error(JSON.stringify(published.diagnostics));

    const publishedAgent = published.manifest.contributes.agents?.[0];
    expect(publishedAgent).toMatchObject({
      capabilities: { tools: { delivery: 'native_mcp' } },
      runtime: { kind: 'custom' },
    });
    expect(published.manifest.contributes.systemTools?.find((tool) => tool.id === 'kimi-cli')?.executableNames)
      .toEqual(['kimi']);
  });
});
