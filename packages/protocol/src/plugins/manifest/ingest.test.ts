import { describe, expect, it } from 'vitest';

import {
  ingestPluginManifestV2,
  resolvePluginManifestSetReferencesV2,
  validatePublicPluginManifestPolicy,
} from './ingest.js';
import {
  PLUGIN_HOST_ACCESS_CAPABILITY_CATALOG_V2,
  PluginManifestHostAccessV2Schema,
} from './v2.js';
import {
  PLUGIN_CONTRIBUTION_CATALOG_V2,
} from '../contributions/catalog.js';
import {
  MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1,
  PLUGIN_DECLARATIVE_DOCUMENT_CONTENT_TYPE_V1,
} from '../contributions/ui/declarativeDocument.js';
import {
  COMPOSER_CONTROL_STATE_CONTENT_TYPE_V1,
  ComposerControlStateV1Schema,
  MAX_COMPOSER_CONTROL_STATE_RESOURCE_BYTES_V1,
} from '../ui/composer.js';
import { MAX_COMPOSER_ATTACHMENT_INSTANCES_V1 } from '../../runtime/input/composerAttachmentV1.js';
import {
  PluginEventAutomationHistoryGapResetActionInputV1JsonSchema,
  PluginEventAutomationHistoryGapResetActionResultV1JsonSchema,
} from '../../automations/automationEventV1.js';
import { createPluginEventAutomationSetupResultV1JsonSchema } from '../../automations/automationEventSetupResultV1.js';
import { projectAutomationEligibleEventsCatalogV1 } from '../../daemon/automationEligibleEvents.js';

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 2,
    id: 'com.acme.fixture',
    version: '1.0.0',
    displayName: 'Fixture',
    engines: { happier: '^1.0.0' },
    runtime: { apiVersion: 1 },
    entrypoints: { daemon: './dist/plugin.js' },
    hostAccess: { required: [], optional: [] },
    contributes: {},
    ...overrides,
  };
}

describe('machine CLI Connected Account references', () => {
  it.each(['authentication', 'connectedAccountLaunch'] as const)('resolves %s through the connected-account family', field => {
    const declaration = field === 'authentication' ? { authentication: {
      status: { args: ['status'], signedOutExitCodes: [] }, loginLaunches: [],
      connectedServices: [{ pluginId: 'com.acme.fixture', localId: 'account' }],
    } } : { connectedAccountLaunch: { purpose: 'cli', service: 'account', environmentKey: 'CLI_TOKEN' } };
    const tool = { id: 'cli', title: 'CLI', executableNames: ['cli'], ...declaration };
    expect(ingestPluginManifestV2(manifest({ contributes: { systemTools: [tool],
      connectedAccountDescriptors: [connectedAccountDescriptor('account')] } })).ok).toBe(true);
    expect(ingestPluginManifestV2(manifest({ contributes: { systemTools: [tool] } })))
      .toMatchObject({ ok: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })]) });
    expect(ingestPluginManifestV2(manifest({ contributes: { systemTools: [tool, { id: 'account', title: 'Wrong family', executableNames: ['other'] }] } })))
      .toMatchObject({ ok: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_manifest_wrong_family_reference' })]) });
  });
});

describe('qualified same-plugin connected-account references', () => {
  const service = { pluginId: 'com.acme.fixture', localId: 'account' };
  const declarations = {
    systemTools: [{ id: 'cli', title: 'CLI', executableNames: ['cli'],
      connectedAccountLaunch: { purpose: 'cli', service, environmentKey: 'CLI_TOKEN' } }],
    agents: [{ id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions',
      capabilities: { surfaces: ['terminal'], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      connectedAccounts: [{ purpose: 'login', service, required: true }] }],
    scmHostingProviders: [{ id: 'forge', title: 'Forge', kind: 'custom', capabilities: ['detect'], authService: service }],
  };

  it.each(['systemTools', 'agents', 'scmHostingProviders'] as const)('resolves a declared service for %s', family => {
    const input = manifest({ contributes: {
      [family]: declarations[family],
      connectedAccountDescriptors: [connectedAccountDescriptor(service.localId)],
    } });
    const result = ingestPluginManifestV2(input);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(resolvePluginManifestSetReferencesV2([result.manifest])).toMatchObject({ ok: true });
  });
});

describe('optional connected-account reference admission', () => {
  it('admits a native sandbox declaration through the strict Session-primary manifest reader', () => {
    const declaration = ingestPluginManifestV2(manifest({ contributes: { agents: [{
      id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions',
      capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true }, nativeSandbox: { off: true } },
    }] } }));
    expect(declaration).toMatchObject({ ok: true, manifest: { contributes: { agents: [{ capabilities: { nativeSandbox: { off: true } } }] } } });
  });
  it('reports optional missing services without refusing the manifest reference set', () => {
    const declaration = ingestPluginManifestV2(manifest({ contributes: { agents: [{
      id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions',
      capabilities: { surfaces: ['terminal'], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      connectedAccounts: [{ purpose: 'missing', service: { pluginId: 'com.acme.absent', localId: 'account' }, required: false }],
    }] } }));
    expect(declaration.ok).toBe(true);
    if (!declaration.ok) throw new Error('Invalid fixture');
    expect(resolvePluginManifestSetReferencesV2([declaration.manifest])).toMatchObject({
      ok: true, unavailableReferences: [{ code: 'plugin_optional_reference_unavailable',
        reason: 'plugin_manifest_dangling_reference', pluginId: 'com.acme.fixture', contributionId: 'consumer' }],
    });
  });
  it('preserves a known excluded source cause when withdrawing an optional reference', () => {
    const input = manifest({ contributes: { agents: [{
      id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions',
      capabilities: { surfaces: ['terminal'], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      connectedAccounts: [{ purpose: 'missing', service: { pluginId: 'com.acme.absent', localId: 'account' }, required: false }],
    }] } });
    const declaration = ingestPluginManifestV2(input);
    if (!declaration.ok) throw new Error('Invalid fixture');
    const cause = { pluginId: 'com.acme.absent', code: 'plugin_manifest_invalid' };
    const resolution = resolvePluginManifestSetReferencesV2([declaration.manifest], undefined, { unavailablePlugins: [cause] });
    expect(resolution).toMatchObject({ ok: true, unavailablePlugins: [cause], unavailableReferences: [{ unavailableSource: cause }] });
    const loaded = ingestPluginManifestV2(input, { mode: 'load', referenceManifests: [], unavailablePlugins: [cause] });
    expect(loaded).toMatchObject({ ok: true, manifest: { contributes: { agents: [{ id: 'consumer', connectedAccounts: [] }] } },
      diagnostics: [{ code: 'plugin_optional_reference_unavailable', unavailableSource: cause }] });
    expect(resolvePluginManifestSetReferencesV2([declaration.manifest])).toMatchObject({
      ok: true, unavailablePlugins: [{ pluginId: 'com.acme.absent', code: 'plugin_source_missing' }],
    });
  });
  it.each(['local', 'foreign'] as const)('withdraws only absent optional %s accounts and retains the Agent', (target) => {
    const service = (localId: string) => target === 'local' ? localId : { pluginId: 'com.acme.absent', localId };
    const input = manifest({ contributes: {
      connectedAccountDescriptors: [connectedAccountDescriptor('present')],
      agents: [{ id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions', capabilities: { surfaces: ['terminal'], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
        connectedAccounts: [
          { purpose: 'missing-one', service: service('missing-one') },
          { purpose: 'present', service: 'present', required: true },
          { purpose: 'missing-two', service: service('missing-two'), required: false },
        ] }],
    } });
    const result = ingestPluginManifestV2(input, { mode: 'load', referenceManifests: [] });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { agents: [{ id: 'consumer',
      connectedAccounts: [{ purpose: 'present', service: 'present', required: true }] }] } },
      diagnostics: [
        { code: 'plugin_optional_reference_unavailable', contributionId: 'consumer', reason: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'agents', 0, 'connectedAccounts', 2, 'service'] },
        { code: 'plugin_optional_reference_unavailable', contributionId: 'consumer', reason: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'agents', 0, 'connectedAccounts', 0, 'service'] },
      ] });
    expect(input).toMatchObject({ contributes: { agents: [{ connectedAccounts: [{ purpose: 'missing-one' }, { purpose: 'present' }, { purpose: 'missing-two' }] }] } });
  });

  it('withdraws the Agent for an absent explicitly required account', () => {
    const result = ingestPluginManifestV2(manifest({ contributes: { agents: [{
      id: 'consumer', title: 'Consumer', runtime: { kind: 'custom' }, primary: 'sessions', capabilities: { surfaces: ['terminal'], sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      connectedAccounts: [{ purpose: 'missing', service: { pluginId: 'com.acme.absent', localId: 'account' }, required: true }],
    }] } }), { mode: 'load', referenceManifests: [] });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { agents: [] } },
      diagnostics: [{ code: 'plugin_contribution_skipped', reason: 'plugin_manifest_dangling_reference' }] });
  });
});

describe('strict author, tolerant load', () => {
  const good = { id: 'healthy', title: 'Healthy', scopes: ['session'], surfaces: ['cli'],
    execution: { target: 'daemon' }, placementBindings: ['primary'], dangerLevel: 'safe' };

  it('loads stored empty retired families silently without admitting retired registrations', () => {
    const input = manifest({ contributes: { actions: [good], tools: [], commands: [] } });
    expect(ingestPluginManifestV2(input).ok).toBe(false);
    const result = ingestPluginManifestV2(input, { mode: 'load' });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { actions: [good] } } });
    if (!result.ok) throw new Error('Stored manifest must be readable');
    expect(result.diagnostics ?? []).toEqual([]);
    expect(result.manifest.contributes).not.toHaveProperty('tools');
    expect(result.manifest.contributes).not.toHaveProperty('commands');
    expect(input.contributes).toMatchObject({ tools: [], commands: [] });
  });

  it('reports and skips nonempty or malformed retired families while retaining Actions', () => {
    for (const retired of [[{ id: 'retired' }], null, {}]) {
      const result = ingestPluginManifestV2(manifest({ contributes: {
        actions: [good], tools: retired, commands: retired,
      } }), { mode: 'load' });
      expect(result).toMatchObject({ ok: true, manifest: { contributes: { actions: [good] } },
        diagnostics: [
          expect.objectContaining({ code: 'plugin_contribution_skipped', path: ['contributes', 'tools'] }),
          expect.objectContaining({ code: 'plugin_contribution_skipped', path: ['contributes', 'commands'] }),
        ] });
      if (!result.ok) throw new Error('Healthy contributions must be admitted');
      expect(result.manifest.contributes).not.toHaveProperty('tools');
      expect(result.manifest.contributes).not.toHaveProperty('commands');
    }
  });

  it('skips a bad contribution and its dependants while retaining healthy siblings', () => {
    const input = manifest({ contributes: { actions: [good, { ...good, id: 'bad', dangerLevel: 'future' }],
      resources: [{ id: 'broken', kind: 'config', source: 'dynamic', scope: 'future', contentType: 'application/json' }] } });
    expect(ingestPluginManifestV2(input).ok).toBe(false);
    const result = ingestPluginManifestV2(input, { mode: 'load' });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { actions: [good], resources: [] } },
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_contribution_skipped' })]) });
  });

  it('skips whole contributions with unknown fields or kinds without opening the envelope', () => {
    const input = manifest({ contributes: { actions: [good,
      { ...good, id: 'unknown-field', futureRestriction: { enabled: true } },
      { ...good, id: 'unknown-nested-field', execution: { target: 'daemon', futureRestriction: true } }],
      futureFamily: [{ id: 'future' }], ui: { futureFamily: [] },
      mcp: { servers: [{ id: 'mcp-healthy', title: 'MCP', kind: 'dynamic' }], futureFamily: [] } } });
    expect(ingestPluginManifestV2(input).ok).toBe(false);
    expect(ingestPluginManifestV2(input, { mode: 'load' })).toMatchObject({ ok: true,
      manifest: { contributes: { actions: [good], mcp: { servers: [{ id: 'mcp-healthy' }] } } },
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_contribution_skipped' })]) });
    expect(ingestPluginManifestV2({ ...input, futureEnvelope: true }, { mode: 'load' }).ok).toBe(false);
    expect(ingestPluginManifestV2({ ...input, id: '' }, { mode: 'load' }).ok).toBe(false);
  });

  it('settles same-plugin reference invalidation at contribution granularity', () => {
    const result = ingestPluginManifestV2(manifest({ contributes: { actions: [good],
      ui: { views: [{ id: 'broken-view', container: 'appPage', target: { kind: 'app' }, renderer: 'missing' }] } } }), { mode: 'load' });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { actions: [good], ui: { views: [] } } },
      diagnostics: [expect.objectContaining({ code: 'plugin_contribution_skipped' })] });
  });
});

it('rejects an app page whose column renderer is undeclared', () => {
  const result = ingestPluginManifestV2(manifest({
    contributes: {
      ui: {
        renderers: [{ id: 'page-renderer', kind: 'declarative', root: { kind: 'text', text: 'Page' } }],
        views: [{
          id: 'page', container: 'appPage', target: { kind: 'app' },
          renderer: 'page-renderer', column: { renderer: 'missing-column' },
        }],
      },
    },
  }));
  expect(result).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([expect.objectContaining({
      code: 'plugin_manifest_dangling_reference',
      path: ['contributes', 'ui', 'views', 0, 'column', 'renderer'],
    })]),
  });
});

function serializedManifestWithMetadataDepth(depth: number): string {
  const nested = `${'{"next":'.repeat(depth)}null${'}'.repeat(depth)}`;
  return JSON.stringify(manifest({ metadata: { chain: null } })).replace(
    '"chain":null',
    `"chain":${nested}`,
  );
}

it('admits only declared same-plugin dynamic JSON sidebar counts in a compatible Resource scope', () => {
  const declaration = (target: string, resource: Record<string, unknown> | null, countResourceId = 'count') => manifest({ contributes: {
    resources: resource ? [{ id: 'count', kind: 'config', ...resource }] : [],
    ui: { renderers: [{ id: 'native', kind: 'declarative', root: { kind: 'text', text: 'Issues' } }],
      views: [{ id: 'issues', renderer: 'native', container: 'rightSidebarTab', target: { kind: target }, defaultPlacement: 'auto', countResourceId }] },
  } });
  for (const [target, scope] of [['session', 'session'], ['session', 'global'], ['project', 'surface'], ['app', 'surface'], ['app', 'global']]) {
    const result = ingestPluginManifestV2(declaration(target!, { source: 'dynamic', contentType: 'application/json', scope }));
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  }
  for (const [target, resource] of [
    ['session', null],
    ['project', { source: 'dynamic', contentType: 'application/json', scope: 'session' }],
    ['app', { source: 'dynamic', contentType: 'application/json', scope: 'session' }],
    ['session', { source: 'dynamic', contentType: 'text/plain', scope: 'session' }],
    ['session', { source: 'packaged', path: './count.json', contentType: 'application/json' }],
  ] as const) {
    expect(ingestPluginManifestV2(declaration(target, resource)).ok).toBe(false);
  }
});

it('admits labelled Project page counts only through the declared dynamic JSON Resource owner', () => {
  const declaration = (resource: Record<string, unknown> | null) => manifest({ contributes: {
    resources: resource ? [{ id: 'branch-counts', kind: 'config', ...resource }] : [],
    ui: { renderers: [{ id: 'native', kind: 'declarative', root: { kind: 'text', text: 'Builds' } }],
      views: [{ id: 'builds', renderer: 'native', container: 'appPage', target: { kind: 'project' },
        counts: { resourceId: 'branch-counts', items: [{ field: 'running', label: 'Running' }, { field: 'failed', label: 'Failed' }] } }] },
  } });
  for (const scope of ['global', 'surface']) {
    expect(ingestPluginManifestV2(declaration({ source: 'dynamic', contentType: 'application/json', scope }))).toMatchObject({ ok: true });
  }
  for (const resource of [null, { source: 'dynamic', contentType: 'application/json', scope: 'session' },
    { source: 'dynamic', contentType: 'text/plain', scope: 'surface' },
    { source: 'packaged', contentType: 'application/json', path: './counts.json' }]) {
    const result = ingestPluginManifestV2(declaration(resource));
    expect(result).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([
      expect.objectContaining({ path: ['contributes', 'ui', 'views', 0, 'counts', 'resourceId'] }),
    ]) });
  }
});

function managedDependency(id: string): Record<string, unknown> {
  return {
    id,
    title: 'Managed',
    description: 'Managed executable',
    sources: [{ kind: 'system', executableNames: [id] }],
    executable: id,
  };
}

function connectedAccountDescriptor(id: string): Record<string, unknown> {
  return {
    id,
    title: 'Account',
    authentication: {
      defaultModeId: 'manual',
      modes: [{
        id: 'manual',
        kind: 'manual',
        outcomeReconciliation: 'none',
        fields: [{
          id: 'token',
          title: 'Token',
          schema: { type: 'string' },
          secret: true,
        }],
      }],
    },
  };
}

const AUTOMATION_SOURCE_CONFIG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    repository: { type: 'string', minLength: 1, maxLength: 512 },
  },
  required: ['repository'],
} as const;

function automationSetupResultSchema(): Record<string, unknown> {
  return createPluginEventAutomationSetupResultV1JsonSchema(1, AUTOMATION_SOURCE_CONFIG_SCHEMA);
}

function automationSetupAction(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'arbitrary-source-setup',
    title: 'Set up source',
    scopes: ['global'],
    surfaces: ['plugin'],
    execution: { target: 'daemon' },
    resultSchema: automationSetupResultSchema(),
    dangerLevel: 'safe',
    ...overrides,
  };
}

function historyGapResetAction(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'baseline-history-gap',
    title: 'Resume event source',
    scopes: ['global'],
    surfaces: ['plugin'],
    execution: { target: 'daemon' },
    inputSchema: PluginEventAutomationHistoryGapResetActionInputV1JsonSchema,
    resultSchema: PluginEventAutomationHistoryGapResetActionResultV1JsonSchema,
    dangerLevel: 'writesLocal',
    confirmation: {
      title: {
        key: 'automation.historyGapReset.title',
        fallback: 'Start a new baseline',
      },
      body: {
        key: 'automation.historyGapReset.body',
        fallback: 'Events in the history gap are not replayed.',
      },
    },
    ...overrides,
  };
}

function automationEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'repository-updated',
    kind: 'event',
    title: 'Repository updated',
    // An Automation-eligible Event publishes the payload its filters and
    // mappings are authored against, so the fixture declares one too.
    payloadSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { repository: { type: 'string', minLength: 1, maxLength: 512 } },
      required: ['repository'],
    },
    automation: {
      v: 1,
      eligible: true,
      source: {
        sourceContractVersion: 1,
        supportedObservationTransports: ['checkpointedPull'],
        sourceConfigSchema: AUTOMATION_SOURCE_CONFIG_SCHEMA,
        setupActionRef: {
          pluginId: 'com.acme.fixture',
          localId: 'arbitrary-source-setup',
        },
      },
    },
    ...overrides,
  };
}

describe('canonical plugin manifest ingestion', () => {
  it('keeps public semantic policy separate from broad internal manifest ingestion', () => {
    const admitted = ingestPluginManifestV2(manifest({
      hostAccess: {
        required: [{ id: 'terminal', capability: 'terminal', reason: 'Open terminal', scope: { operations: ['open'] } }],
        optional: [],
      },
    }));
    expect(admitted).toMatchObject({ ok: true });
    if (!admitted.ok) return;
    expect(validatePublicPluginManifestPolicy(admitted.manifest)).toEqual([]);

    const deferred = ingestPluginManifestV2(manifest({
      hostAccess: {
        required: [{ id: 'browser', capability: 'browser', reason: 'Open browser', scope: { operations: ['read'] } }],
        optional: [],
      },
    }));
    expect(deferred).toMatchObject({ ok: true });
    if (!deferred.ok) return;
    expect(validatePublicPluginManifestPolicy(deferred.manifest)).toEqual([
      expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['hostAccess', 'required', 0, 'capability'],
      }),
    ]);
  });

  it('admits an Event Automation setup Action only through its exact qualified same-plugin declaration', () => {
    const parsed = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [automationSetupAction()],
        events: [automationEvent()],
      },
    }));

    expect(parsed).toMatchObject({ ok: true });
    if (!parsed.ok) return;
    expect(resolvePluginManifestSetReferencesV2([parsed.manifest])).toEqual({ ok: true });
  });

  it('admits a readonly setup preview alongside the exact Save result and rejects a weakened Save branch', () => {
    const preview = { type: 'object', additionalProperties: false, properties: {
      mode: { type: 'string', const: 'preview' }, sourceConfig: AUTOMATION_SOURCE_CONFIG_SCHEMA,
    }, required: ['mode', 'sourceConfig'] };
    const readOnly = { op: 'eq', path: 'mode', value: 'preview' };
    const parse = (save: unknown, readonly: unknown = readOnly, previewResult: unknown = preview) => ingestPluginManifestV2(manifest({
      contributes: { actions: [automationSetupAction({ readOnly: readonly, resultSchema: { oneOf: [save, previewResult] } })],
        events: [automationEvent()] },
    }));
    expect(parse(automationSetupResultSchema())).toMatchObject({ ok: true });
    expect(parse({ ...automationSetupResultSchema(), required: ['v'] })).toMatchObject({ ok: false });
    expect(parse(automationSetupResultSchema(), false)).toMatchObject({ ok: false });
    expect(parse(automationSetupResultSchema(), readOnly, { ...preview, required: ['sourceConfig'] })).toMatchObject({ ok: false });
  });

  it('rejects an Automation-eligible Event without its setup Action binding', () => {
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        actions: [automationSetupAction()],
        events: [automationEvent({
          automation: {
            v: 1,
            eligible: true,
            source: {
              sourceContractVersion: 1,
              supportedObservationTransports: ['checkpointedPull'],
              sourceConfigSchema: AUTOMATION_SOURCE_CONFIG_SCHEMA,
            },
          },
        })],
      },
    }))).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: expect.arrayContaining(['automation', 'source', 'setupActionRef']),
        }),
      ]),
    });
  });

  it('rejects dangling, cross-plugin, wrong-family, non-plugin, and noncanonical Event Automation setup bindings', () => {
    const cases: readonly Readonly<{
      name: string;
      contributes: Record<string, unknown>;
      code: 'plugin_manifest_dangling_reference' | 'plugin_manifest_wrong_family_reference' | 'plugin_manifest_invalid';
    }>[] = [
      {
        name: 'dangling Action',
        contributes: { events: [automationEvent()] },
        code: 'plugin_manifest_dangling_reference',
      },
      {
        name: 'cross-plugin Action',
        contributes: {
          actions: [automationSetupAction()],
          events: [automationEvent({
            automation: {
              v: 1,
              eligible: true,
              source: {
                sourceContractVersion: 1,
                supportedObservationTransports: ['checkpointedPull'],
                sourceConfigSchema: AUTOMATION_SOURCE_CONFIG_SCHEMA,
                setupActionRef: { pluginId: 'com.acme.other', localId: 'arbitrary-source-setup' },
              },
            },
          })],
        },
        code: 'plugin_manifest_dangling_reference',
      },
      {
        name: 'wrong-family Action',
        contributes: {
          resources: [{
            id: 'arbitrary-source-setup',
            kind: 'asset',
            path: 'source-setup.txt',
            contentType: 'text/plain',
          }],
          events: [automationEvent()],
        },
        code: 'plugin_manifest_wrong_family_reference',
      },
      {
        name: 'non-plugin Action',
        contributes: {
          actions: [automationSetupAction({
            surfaces: ['ui'],
            placementBindings: ['toolbar'],
          })],
          events: [automationEvent()],
        },
        code: 'plugin_manifest_invalid',
      },
      {
        name: 'noncanonical result schema',
        contributes: {
          actions: [automationSetupAction({ resultSchema: { type: 'object' } })],
          events: [automationEvent()],
        },
        code: 'plugin_manifest_invalid',
      },
    ];

    for (const testCase of cases) {
      expect(ingestPluginManifestV2(manifest({ contributes: testCase.contributes }))).toEqual({
        ok: false,
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: testCase.code,
            path: ['contributes', 'events', 0, 'automation', 'source', 'setupActionRef'],
          }),
        ]),
      });
    }
  });

  it('admits a history-gap recovery Action only through its exact same-plugin Action contract', () => {
    const recoveryEvent = automationEvent({
      automation: {
        v: 1,
        eligible: true,
        source: {
          sourceContractVersion: 1,
          supportedObservationTransports: ['checkpointedPull'],
          sourceConfigSchema: AUTOMATION_SOURCE_CONFIG_SCHEMA,
          setupActionRef: {
            pluginId: 'com.acme.fixture',
            localId: 'arbitrary-source-setup',
          },
          historyGapResetActionRef: {
            pluginId: 'com.acme.fixture',
            localId: 'baseline-history-gap',
          },
        },
      },
    });
    const accepted = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [automationSetupAction(), historyGapResetAction()],
        events: [recoveryEvent],
      },
    }));
    expect(accepted).toMatchObject({ ok: true });
    if (accepted.ok) expect(resolvePluginManifestSetReferencesV2([accepted.manifest])).toEqual({ ok: true });

    const cases: readonly Readonly<{
      name: string;
      contributes: Record<string, unknown>;
      code: 'plugin_manifest_dangling_reference' | 'plugin_manifest_wrong_family_reference' | 'plugin_manifest_invalid';
    }>[] = [
      {
        name: 'dangling Action',
        contributes: { actions: [automationSetupAction()], events: [recoveryEvent] },
        code: 'plugin_manifest_dangling_reference',
      },
      {
        name: 'wrong-family Action',
        contributes: {
          actions: [automationSetupAction()],
          resources: [{
            id: 'baseline-history-gap',
            kind: 'asset',
            path: 'baseline.txt',
            contentType: 'text/plain',
          }],
          events: [recoveryEvent],
        },
        code: 'plugin_manifest_wrong_family_reference',
      },
      {
        name: 'non-plugin Action',
        contributes: {
          actions: [
            automationSetupAction(),
            historyGapResetAction({ surfaces: ['ui'], placementBindings: ['toolbar'] }),
          ],
          events: [recoveryEvent],
        },
        code: 'plugin_manifest_invalid',
      },
      {
        name: 'noncanonical input schema',
        contributes: {
          actions: [automationSetupAction(), historyGapResetAction({ inputSchema: { type: 'object' } })],
          events: [recoveryEvent],
        },
        code: 'plugin_manifest_invalid',
      },
      {
        name: 'noncanonical result schema',
        contributes: {
          actions: [automationSetupAction(), historyGapResetAction({ resultSchema: { type: 'object' } })],
          events: [recoveryEvent],
        },
        code: 'plugin_manifest_invalid',
      },
    ];

    for (const testCase of cases) {
      expect(ingestPluginManifestV2(manifest({ contributes: testCase.contributes }))).toEqual({
        ok: false,
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            code: testCase.code,
            path: ['contributes', 'events', 0, 'automation', 'source', 'historyGapResetActionRef'],
          }),
        ]),
      });
    }
  });

  it('admits only a same-plugin declared webhook for a durable Event Automation source', () => {
    const sourceConfigSchema = AUTOMATION_SOURCE_CONFIG_SCHEMA;
    const webhook = {
      id: 'repository-webhook',
      title: 'Repository webhook',
      verifier: { kind: 'github_hmac_sha256_v1', routing: 'providerInstallation' },
      handlerAction: { localId: 'arbitrary-source-setup' },
    };
    const durableEvent = automationEvent({
      automation: {
        v: 1,
        eligible: true,
        source: {
          sourceContractVersion: 1,
          supportedObservationTransports: ['durablePush'],
          sourceConfigSchema,
          setupActionRef: {
            pluginId: 'com.acme.fixture',
            localId: 'arbitrary-source-setup',
          },
          webhookContributionRef: {
            pluginId: 'com.acme.fixture',
            localId: 'repository-webhook',
          },
        },
      },
    });
    const accepted = ingestPluginManifestV2(manifest({
      contributes: { actions: [automationSetupAction({ resultSchema: createPluginEventAutomationSetupResultV1JsonSchema(1, sourceConfigSchema) })], webhooks: [webhook], events: [durableEvent] },
    }));
    expect(accepted).toMatchObject({ ok: true });
    if (accepted.ok) {
      expect(resolvePluginManifestSetReferencesV2([accepted.manifest])).toEqual({ ok: true });
      const event = accepted.manifest.contributes.events[0]!;
      if (event.kind !== 'event' || !event.automation) throw new Error('Expected normalized Automation Event');
      const identity = { pluginId: accepted.manifest.id, localId: event.id };
      const projected = projectAutomationEligibleEventsCatalogV1([{
        event: { id: event.id, identity, occurrenceId: 'occurrence-1',
          sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-1', installSource: 'archive' },
          title: 'Repository updated', description: null, automation: event.automation },
        setupAction: { id: 'arbitrary-source-setup', identity: { ...identity, localId: 'arbitrary-source-setup' },
          occurrenceId: 'occurrence-1', title: 'Set up source', description: null,
          inputSchema: { type: 'object' }, inputHints: null },
      }]);
      expect(projected[0]?.event.automation.source).toMatchObject({ supportedObservationTransports: ['durablePush'],
        webhookContributionRef: { pluginId: 'com.acme.fixture', localId: 'repository-webhook' } });
    }

    const wrongFamily = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [
          automationSetupAction(),
          automationSetupAction({ id: 'repository-webhook' }),
        ],
        events: [durableEvent],
      },
    }));
    expect(wrongFamily).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin_manifest_wrong_family_reference',
          path: ['contributes', 'events', 0, 'automation', 'source', 'webhookContributionRef'],
        }),
      ]),
    });
  });

  it('covers a voice model-pack origin through a declared HTTPS host-suffix family', () => {
    const voiceModelPack = (host: string) => ({
      id: 'english-small',
      schemaVersion: 1,
      executionHosts: ['daemon'],
      manifest: {
        schemaVersion: 1,
        kind: 'stt_sherpa',
        model: 'acme-english-small',
        version: '1.0.0',
        runtime: {
          family: 'sherpa_zipformer_streaming',
          artifacts: {
            encoder: { type: 'file', path: 'encoder.onnx' },
            decoder: { type: 'file', path: 'decoder.onnx' },
            joiner: { type: 'file', path: 'joiner.onnx' },
            tokens: { type: 'file', path: 'tokens.txt' },
          },
          abiVersion: 1,
          minHostVersion: '1.2.0',
          platforms: ['linux'],
          architectures: ['x64'],
        },
        provenance: { source: `https://${host}/english-small`, publisher: 'Acme Speech' },
        license: {
          id: 'Apache-2.0',
          title: 'Apache License 2.0',
          url: `https://${host}/license`,
          requiresAcceptance: false,
        },
        files: ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'].map((path, index) => ({
          path,
          url: `https://${host}/english-small/${path}`,
          sha256: String(index + 1).repeat(64),
          sizeBytes: 1024,
        })),
      },
    });
    const withPackHost = (host: string, family = 'modelPacks') => manifest({
      hostAccess: {
        required: [{
          id: 'model-downloads',
          capability: 'network',
          reason: 'Download the declared voice model pack',
          scope: { targets: [{ kind: 'httpsHostSuffix', hostSuffix: 'example.test' }] },
        }],
        optional: [],
      },
      contributes: { [family]: [voiceModelPack(host)] },
    });

    expect(ingestPluginManifestV2(withPackHost('models.example.test'))).toMatchObject({ ok: true });
    expect(ingestPluginManifestV2(withPackHost('models.example.test.evil.example'))).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'plugin_manifest_dangling_reference' }),
      ]),
    });

    const stored = withPackHost('models.example.test', 'voiceModelPacks');
    expect(ingestPluginManifestV2(stored)).toMatchObject({ ok: false });
    expect(ingestPluginManifestV2(stored, { mode: 'load' })).toMatchObject({
      ok: true,
      manifest: { contributes: { modelPacks: [voiceModelPack('models.example.test')] } },
    });
  });

  it('admits a transcript activity only through its same-plugin bounded dynamic Resource profile', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{
          id: 'cancel-import',
          title: 'Cancel import',
          scopes: ['session'],
          surfaces: ['ui'],
          placementBindings: ['rowAction'],
          dangerLevel: 'safe',
          execution: { target: 'daemon' },
        }],
        resources: [{
          id: 'import-progress',
          source: 'dynamic',
          kind: 'config',
          contentType: 'application/vnd.happier.transcript-activity+json;v=1',
          maxBytes: 65_536,
          scope: 'session',
        }],
        transcriptActivities: [{
          id: 'import-progress-card',
          resourceId: 'import-progress',
          actions: ['cancel-import'],
        }],
      },
    }));

    expect(result).toMatchObject({
      ok: true,
      manifest: {
        contributes: {
          transcriptActivities: [{
            id: 'import-progress-card',
            resourceId: 'import-progress',
            actions: ['cancel-import'],
          }],
        },
      },
    });
  });

  it('rejects a transcript activity backed by a global dynamic Resource', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{
          id: 'import-progress',
          source: 'dynamic',
          kind: 'config',
          contentType: 'application/vnd.happier.transcript-activity+json;v=1',
          maxBytes: 65_536,
          scope: 'global',
        }],
        transcriptActivities: [{
          id: 'import-progress-card',
          resourceId: 'import-progress',
        }],
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'transcriptActivities', 0, 'resourceId'],
      })],
    });
  });

  it('admits a Resource-backed declarative Session-info section', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{
          id: 'open-details',
          title: 'Open details',
          scopes: ['session'],
          surfaces: ['ui'],
          placementBindings: ['rowAction'],
          dangerLevel: 'safe',
          execution: { target: 'daemon' },
        }],
        resources: [{
          id: 'session-overview',
          source: 'dynamic',
          kind: 'config',
          contentType: PLUGIN_DECLARATIVE_DOCUMENT_CONTENT_TYPE_V1,
          maxBytes: 65_536,
          scope: 'session',
        }],
        sessionInfoSections: [{
          id: 'overview',
          resourceId: 'session-overview',
          actions: ['open-details'],
        }],
      },
    }));

    expect(result).toMatchObject({
      ok: true,
      manifest: { contributes: { sessionInfoSections: [{
        id: 'overview',
        resourceId: 'session-overview',
        actions: ['open-details'],
      }] } },
    });
  });

  it('rejects a Session-info section backed by a non-declarative Resource', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{
          id: 'session-overview',
          source: 'dynamic',
          kind: 'config',
          contentType: 'application/json',
          maxBytes: 65_536,
          scope: 'session',
        }],
        sessionInfoSections: [{ id: 'overview', resourceId: 'session-overview' }],
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'sessionInfoSections', 0, 'resourceId'],
      })],
    });
  });

  describe('composer control state Resource admission', () => {
    function composerControlManifest(resource: Record<string, unknown>): Record<string, unknown> {
      return manifest({
        contributes: {
          actions: [{
            id: 'open-picker',
            title: 'Open picker',
            scopes: ['session'],
            surfaces: ['ui'],
            placementBindings: ['rowAction'],
            dangerLevel: 'safe',
            execution: { target: 'daemon' },
          }],
          resources: [resource],
          composerControls: [{
            id: 'model-control',
            label: 'Model',
            icon: 'settings',
            state: { resource: 'control-state' },
            interaction: { kind: 'action', action: 'open-picker' },
          }],
        },
      });
    }

    it('admits a bounded, exactly typed dynamic Resource', () => {
      const result = ingestPluginManifestV2(composerControlManifest({
        id: 'control-state',
        source: 'dynamic',
        kind: 'config',
        contentType: COMPOSER_CONTROL_STATE_CONTENT_TYPE_V1,
        maxBytes: MAX_COMPOSER_CONTROL_STATE_RESOURCE_BYTES_V1,
        scope: 'session',
      }));

      expect(result).toMatchObject({ ok: true });
    });

    it('rejects a composer control state Resource that omits maxBytes', () => {
      const result = ingestPluginManifestV2(composerControlManifest({
        id: 'control-state',
        source: 'dynamic',
        kind: 'config',
        contentType: COMPOSER_CONTROL_STATE_CONTENT_TYPE_V1,
        scope: 'session',
      }));

      expect(result).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['contributes', 'composerControls', 0, 'state', 'resource'],
        })],
      });
    });

    it('rejects a composer control state Resource above the purpose-specific ceiling', () => {
      const result = ingestPluginManifestV2(composerControlManifest({
        id: 'control-state',
        source: 'dynamic',
        kind: 'config',
        contentType: COMPOSER_CONTROL_STATE_CONTENT_TYPE_V1,
        maxBytes: MAX_COMPOSER_CONTROL_STATE_RESOURCE_BYTES_V1 + 1,
        scope: 'session',
      }));

      expect(result).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['contributes', 'composerControls', 0, 'state', 'resource'],
        })],
      });
    });

    it('rejects a composer control state Resource that is not the exact V1 content type', () => {
      const result = ingestPluginManifestV2(composerControlManifest({
        id: 'control-state',
        source: 'dynamic',
        kind: 'config',
        contentType: 'application/json',
        maxBytes: MAX_COMPOSER_CONTROL_STATE_RESOURCE_BYTES_V1,
        scope: 'session',
      }));

      expect(result).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['contributes', 'composerControls', 0, 'state', 'resource'],
        })],
      });
    });

    it('rejects a packaged Resource bound as composer control state', () => {
      const result = ingestPluginManifestV2(composerControlManifest({
        id: 'control-state',
        source: 'packaged',
        kind: 'config',
        path: './state.json',
        contentType: COMPOSER_CONTROL_STATE_CONTENT_TYPE_V1,
      }));

      expect(result).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['contributes', 'composerControls', 0, 'state', 'resource'],
        })],
      });
    });

    it('bounds the ceiling above the largest natural schema-valid control state document', () => {
      const astral = '\u{1F600}'.repeat(128);
      const largest = {
        visible: true,
        enabled: true,
        selected: true,
        count: Number.MAX_SAFE_INTEGER,
        icon: 'settings',
        label: astral,
        accessibilityLabel: `${astral}${astral}`,
        unavailableReason: `${astral}${astral}`,
        selectedChoiceIds: Array.from(
          { length: MAX_COMPOSER_ATTACHMENT_INSTANCES_V1 },
          (_unused, index) => `${astral.slice(0, 250)}${index}`,
        ),
      };
      expect(ComposerControlStateV1Schema.safeParse(largest).success).toBe(true);
      expect(new TextEncoder().encode(JSON.stringify(largest)).byteLength)
        .toBeLessThanOrEqual(MAX_COMPOSER_CONTROL_STATE_RESOURCE_BYTES_V1);
    });
  });

  it('requires every packaged Action to declare its execution target', () => {
    const actionWithoutExecution = {
      id: 'summarize',
      title: 'Summarize',
      scopes: ['session'],
      surfaces: ['cli'],
      dangerLevel: 'safe',
    };
    const ingested = ingestPluginManifestV2(manifest({
      contributes: { actions: [actionWithoutExecution] },
    }));

    expect(ingested).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'plugin_manifest_invalid' }),
      ]),
    });

    // A declared target remains strict: host is private to canonical host
    // ActionSpecs, client requires its exact artifact tuple, and daemon cannot
    // carry client-only fields.
    for (const execution of [
      { target: 'host' },
      { target: 'client' },
      { target: 'daemon', client: { artifactId: 'a', exportName: 'a' } },
    ]) {
      expect(ingestPluginManifestV2(manifest({
        contributes: { actions: [{ ...actionWithoutExecution, execution }] },
      })).ok).toBe(false);
    }
  });

  it('accepts target entrypoints/hostAccess and rejects retired manifest owners', () => {
    const target = manifest({
      entrypoints: { daemon: './dist/plugin.js', development: './src/plugin.ts' },
      activation: { events: [{ kind: 'startup' }] },
      hostAccess: { required: [], optional: [] },
    });
    expect(ingestPluginManifestV2(target).ok).toBe(true);

    for (const retired of [
      { uses: [] },
      { declares: { capabilities: [] } },
      { permissions: { required: [] } },
      { source: { kind: 'path', path: '/tmp/plugin' } },
      { activationEvents: ['startup'] },
      { activation: { events: ['startup'] } },
      { entrypoints: { main: './dist/plugin.js' } },
    ]) {
      expect(ingestPluginManifestV2({ ...target, ...retired })).toEqual({
        ok: false,
        diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_manifest_invalid' })]),
      });
    }
  });

  it('enforces exact semver ranges and every strict host-access branch', () => {
    const required = [
      { id: 'network', capability: 'network', reason: 'Network', scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }], methods: ['GET'] } },
      { id: 'network-client', capability: 'network.client', reason: 'Client realtime', scope: { targets: [{ kind: 'connectedAccountOrigin', service: 'account' }], transports: ['websocket'] } },
      { id: 'filesystem', capability: 'filesystem', reason: 'Files', scope: { locations: [{ root: 'workspace', pathPrefix: 'src' }], access: ['read'] } },
      { id: 'process', capability: 'process', reason: 'Process', scope: { executables: [{ kind: 'systemTool', id: 'tool' }], envKeys: ['PATH'] } },
      { id: 'environment', capability: 'environment', reason: 'Environment', scope: { keys: ['HAPPIER_PROFILE'] } },
      { id: 'accounts', capability: 'connectedAccounts', reason: 'Accounts', scope: { serviceRefs: ['account'], operations: ['use'] } },
      { id: 'sessions', capability: 'sessions', reason: 'Sessions', scope: { access: ['read'] } },
      { id: 'terminal', capability: 'terminal', reason: 'Terminal', scope: { operations: ['open'] } },
      { id: 'browser', capability: 'browser', reason: 'Browser', scope: { operations: ['read'], origins: ['http://localhost:3000'] } },
      { id: 'clipboard', capability: 'clipboard', reason: 'Clipboard', scope: { access: ['write'] } },
      { id: 'links', capability: 'externalLinks', reason: 'Links', scope: { origins: ['https://example.test'] } },
      { id: 'storage', capability: 'storage.account', reason: 'Storage', scope: { enabled: true } },
      { id: 'mcp', capability: 'mcp', reason: 'MCP', scope: { serverRefs: ['server'], operations: ['callTools'] } },
    ];
    expect(ingestPluginManifestV2(manifest({
      hostAccess: { required },
      contributes: {
        connectedAccountDescriptors: [connectedAccountDescriptor('account')],
        systemTools: [{ id: 'tool', title: 'Tool', executableNames: ['tool'] }],
        mcp: { servers: [{ id: 'server', title: 'Server', kind: 'dynamic' }] },
      },
    })).ok).toBe(true);
    expect(ingestPluginManifestV2(manifest({ engines: { happier: 'banana1.2.3' } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ engines: { happier: '*' } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ version: '1.0.0-01' })).ok).toBe(false);
    expect(required).toHaveLength(13);
    expect(PLUGIN_HOST_ACCESS_CAPABILITY_CATALOG_V2.map((entry) => entry.capability)).toEqual(required.map((entry) => entry.capability));
    expect(PLUGIN_HOST_ACCESS_CAPABILITY_CATALOG_V2.map((entry) => [
      entry.capability,
      entry.authorizationClass,
    ])).toEqual([
      ['network', 'cooperativeDisclosure'],
      ['network.client', 'cooperativeDisclosure'],
      ['filesystem', 'cooperativeDisclosure'],
      ['process', 'cooperativeDisclosure'],
      ['environment', 'cooperativeDisclosure'],
      ['connectedAccounts', 'hostResourceSelection'],
      ['sessions', 'hostResourceSelection'],
      ['terminal', 'presentIntentOrOs'],
      ['browser', 'presentIntentOrOs'],
      ['clipboard', 'presentIntentOrOs'],
      ['externalLinks', 'presentIntentOrOs'],
      ['storage.account', 'hostResourceSelection'],
      ['mcp', 'hostResourceSelection'],
    ]);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ ...required[0], scope: { targets: [{ kind: 'fixedOrigin', origin: 'ftp://example.test' }] } }] } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ ...required[0], scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://user:pass@example.test' }] } }] } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ ...required[0], scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }, { kind: 'fixedOrigin', origin: 'https://example.test' }] } }] } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ id: 'intercept', capability: 'network.intercept', reason: 'Intercept', scope: { origins: ['https://example.test/path'] } }] } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ id: 'bad-env', capability: 'environment', reason: 'Bad', scope: { keys: ['*'] } }] } })).ok).toBe(false);
    expect(ingestPluginManifestV2(manifest({ hostAccess: { required: [{ id: 'bare-process', capability: 'process', reason: 'Bad', scope: { executables: ['tool'] } }] } })).ok).toBe(false);
  });

  it('allows only independently selectable host-owned resources in optional host access', () => {
    const requests = [
      { id: 'network', capability: 'network', reason: 'Network', scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }] } },
      { id: 'network-client', capability: 'network.client', reason: 'Client realtime', scope: { targets: [{ kind: 'connectedAccountOrigin', service: 'account' }], transports: ['websocket'] } },
      { id: 'filesystem', capability: 'filesystem', reason: 'Files', scope: { locations: [{ root: 'workspace' }], access: ['read'] } },
      { id: 'process', capability: 'process', reason: 'Process', scope: { executables: [{ kind: 'systemTool', id: 'tool' }] } },
      { id: 'environment', capability: 'environment', reason: 'Environment', scope: { keys: ['HAPPIER_PROFILE'] } },
      { id: 'accounts', capability: 'connectedAccounts', reason: 'Accounts', scope: { serviceRefs: ['account'], operations: ['use'] } },
      { id: 'sessions', capability: 'sessions', reason: 'Sessions', scope: { access: ['read'] } },
      { id: 'terminal', capability: 'terminal', reason: 'Terminal', scope: { operations: ['open'] } },
      { id: 'browser', capability: 'browser', reason: 'Browser', scope: { operations: ['read'] } },
      { id: 'clipboard', capability: 'clipboard', reason: 'Clipboard', scope: { access: ['write'] } },
      { id: 'links', capability: 'externalLinks', reason: 'Links', scope: { origins: ['https://example.test'] } },
      { id: 'storage', capability: 'storage.account', reason: 'Storage', scope: { enabled: true } },
      { id: 'mcp', capability: 'mcp', reason: 'MCP', scope: { serverRefs: ['server'], operations: ['callTools'] } },
    ];
    const selectableCapabilities = new Set(['connectedAccounts', 'sessions', 'storage.account', 'mcp']);
    const selectable = requests.filter((request) => selectableCapabilities.has(request.capability));
    const disclosureOnly = requests.filter((request) => !selectableCapabilities.has(request.capability));

    expect(PluginManifestHostAccessV2Schema.safeParse({ required: requests, optional: [] }).success).toBe(true);
    expect(PluginManifestHostAccessV2Schema.safeParse({ required: [], optional: selectable }).success).toBe(true);
    for (const request of disclosureOnly) {
      expect(PluginManifestHostAccessV2Schema.safeParse({ required: [], optional: [request] }).success).toBe(false);
    }
  });

  it('rejects removed contribution-family owners instead of silently preserving them', () => {
    for (const family of [
      'uiDescriptors', 'uiTranslations', 'surfacePlacements', 'hostedWeb', 'embeddedWebBundles',
      'reactNativeBundles', 'uiArtifacts', 'agentSettings', 'lifecycleHandlers',
    ]) {
      const result = ingestPluginManifestV2(manifest({ contributes: { [family]: [] } }));
      expect(result).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({ path: ['contributes', family] })],
      });
    }
  });

  it('produces the same normalized record from UTF-8 bytes and a bundled object', () => {
    const input = manifest();
    const fromBytes = ingestPluginManifestV2(Buffer.from(JSON.stringify(input), 'utf8'));
    const fromObject = ingestPluginManifestV2(input);

    expect(fromBytes).toEqual(fromObject);
    expect(fromBytes.ok).toBe(true);
  });

  it('rejects malformed UTF-8 at the canonical byte-ingress owner', () => {
    const bytes = Buffer.concat([
      Buffer.from('{"schemaVersion":2,"id":"com.acme.plugin","version":"1.0.0","displayName":"'),
      Buffer.from([0xff]),
      Buffer.from('","engines":{"happier":"^0.3.0"},"runtime":{"apiVersion":1},"contributes":{}}'),
    ]);

    expect(ingestPluginManifestV2(bytes)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
  });

  it('materializes every catalog family default when contributes is omitted', () => {
    const input = manifest();
    delete input.contributes;
    const result = ingestPluginManifestV2(input);
    expect(result).toEqual({ ok: true, manifest: expect.any(Object) });
    if (result.ok) {
      for (const entry of PLUGIN_CONTRIBUTION_CATALOG_V2) {
        expect(entry.readEntries(result.manifest.contributes as Readonly<Record<string, unknown>>), entry.manifestKey).toEqual([]);
      }
    }
  });

  it('rejects non-JSON objects without traversing accessors or dropping symbol fields', () => {
    const cyclic = manifest();
    cyclic.self = cyclic;
    expect(ingestPluginManifestV2(cyclic)).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
    expect(ingestPluginManifestV2({ ...manifest(), value: 1n })).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
    for (const value of [undefined, () => undefined, Symbol('invalid'), Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(ingestPluginManifestV2({ ...manifest(), metadata: { invalid: value } })).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid_json',
          message: expect.stringContaining('value.metadata.invalid must contain'),
        })],
      });
    }

    const accessorMetadata = {};
    Object.defineProperty(accessorMetadata, 'derived', {
      enumerable: true,
      get: () => 'not plain JSON',
    });
    const symbolMetadata = { ordinary: 'preserved' };
    Object.defineProperty(symbolMetadata, Symbol('hidden'), {
      enumerable: true,
      value: 'not JSON',
    });
    for (const metadata of [accessorMetadata, symbolMetadata]) {
      expect(ingestPluginManifestV2(manifest({ metadata }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
      });
    }
  });

  it('reports the strict JSON path and reason for nested executable schema members without running accessors', () => {
    let reads = 0;
    const schema = Object.defineProperty({}, 'parse', {
      enumerable: true,
      get() { reads += 1; return () => null; },
    });
    const result = ingestPluginManifestV2(manifest({
      contributes: { actions: [{ input: { schema } }] },
    }));
    expect(result).toMatchObject({
      ok: false,
      diagnostics: [{
        code: 'plugin_manifest_invalid_json',
        message: expect.stringContaining('value.contributes.actions[0].input.schema.parse must be an enumerable data property'),
      }],
    });
    expect(reads).toBe(0);
  });

  it('accepts non-enumerable symbol-keyed host brands that JSON output cannot carry', () => {
    const brand = Symbol.for('happier.test.manifestBrand.v1');
    const nested = { ordinary: 'preserved' };
    Object.defineProperty(nested, brand, { value: { refs: [] }, enumerable: false });
    const brandedList: unknown[] = ['first'];
    Object.defineProperty(brandedList, brand, { value: 'sidecar', enumerable: false });
    const input = manifest({ metadata: { nested, brandedList } });
    Object.defineProperty(input, brand, { value: 'sidecar', enumerable: false });

    const result = ingestPluginManifestV2(input);

    expect(result).toEqual({
      ok: true,
      manifest: expect.objectContaining({
        metadata: { nested: { ordinary: 'preserved' }, brandedList: ['first'] },
      }),
    });
  });

  it('preserves an own __proto__ metadata data property without changing its prototype', () => {
    const metadata = Object.defineProperty({ ordinary: 'preserved' }, '__proto__', {
      value: { inert: true },
      enumerable: true,
    });

    const result = ingestPluginManifestV2(manifest({ metadata }));

    expect(result).toEqual({ ok: true, manifest: expect.any(Object) });
    if (!result.ok) return;
    expect(Object.getPrototypeOf(result.manifest.metadata)).toBe(Object.prototype);
    expect(Object.hasOwn(result.manifest.metadata!, '__proto__')).toBe(true);
    expect(result.manifest.metadata?.__proto__).toEqual({ inert: true });
    expect((Object.getPrototypeOf(result.manifest.metadata) as { inert?: unknown }).inert).toBeUndefined();
  });

  it('still rejects an enumerable symbol key on a nested manifest array', () => {
    const brandedList: unknown[] = ['first'];
    Object.defineProperty(brandedList, Symbol('visible'), { value: 'lost', enumerable: true });

    expect(ingestPluginManifestV2(manifest({ metadata: { brandedList } }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
  });

  it('rejects an object with a non-enumerable own toJSON without invoking it', () => {
    const input = manifest();
    let calls = 0;
    Object.defineProperty(input, 'toJSON', {
      enumerable: false,
      value: () => {
        calls += 1;
        return manifest();
      },
    });

    const result = ingestPluginManifestV2(input);

    expect(calls).toBe(0);
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
  });

  it('rejects an array with a non-enumerable own toJSON without invoking it', () => {
    const input: unknown[] = [];
    let calls = 0;
    Object.defineProperty(input, 'toJSON', {
      enumerable: false,
      value: () => {
        calls += 1;
        return manifest();
      },
    });

    const result = ingestPluginManifestV2(input);

    expect(calls).toBe(0);
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
  });

  it('rejects an array with an inherited toJSON without invoking it', () => {
    const input: unknown[] = [];
    let calls = 0;
    Object.setPrototypeOf(input, {
      toJSON: () => {
        calls += 1;
        return manifest();
      },
    });

    const result = ingestPluginManifestV2(input);

    expect(calls).toBe(0);
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid_json' })],
    });
  });

  it('does not confuse an author-controlled ok key with an internal decode result', () => {
    expect(ingestPluginManifestV2({ ...manifest(), ok: false })).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid', path: ['ok'] })],
    });
  });

  it('accepts shared acyclic JSON subobjects with byte parity to serialization', () => {
    const shared = { note: 'shared' };
    const input = manifest({ metadata: { left: shared, right: shared } });
    expect(ingestPluginManifestV2(input)).toEqual(ingestPluginManifestV2(JSON.stringify(input)));
    expect(ingestPluginManifestV2(input).ok).toBe(true);
  });

  it('returns a typed invalid diagnostic instead of throwing on deeply nested metadata', () => {
    let result: ReturnType<typeof ingestPluginManifestV2> | undefined;
    expect(() => {
      result = ingestPluginManifestV2(serializedManifestWithMetadataDepth(5_000));
    }).not.toThrow();
    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid' })],
    });
  });

  it('rejects unknown manifest and contribution-family fields with paths', () => {
    const root = ingestPluginManifestV2(manifest({ futureBehavior: true }));
    const family = ingestPluginManifestV2(manifest({ contributes: { futureFamily: [] } }));

    expect(root).toEqual({ ok: false, diagnostics: [expect.objectContaining({ path: ['futureBehavior'] })] });
    expect(family).toEqual({ ok: false, diagnostics: [expect.objectContaining({ path: ['contributes', 'futureFamily'] })] });
  });

  it('rejects duplicate local ids across contribution families', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{ id: 'shared', kind: 'asset', path: 'shared.txt', contentType: 'text/plain' }],
        actions: [{ id: 'shared', title: 'Shared', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' } }],
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_duplicate_contribution_id' })],
    });
  });

  it('rejects duplicate local ids within one contribution family at the declaring path', () => {
    const renderer = { id: 'panel-renderer', kind: 'declarative', root: { kind: 'text', text: 'Panel' } };
    const result = ingestPluginManifestV2(manifest({
      contributes: { ui: { renderers: [renderer, { ...renderer, root: { kind: 'text', text: 'Other' } }] } },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_duplicate_contribution_id',
        path: ['contributes', 'ui', 'renderers', 1, 'id'],
      })],
    });
  });

  describe('Settings field identity', () => {
    const settings = (id: string, scope: 'account' | 'daemon', fields: readonly Record<string, unknown>[]) => ({
      id, title: id, target: { kind: 'plugin' }, scope, fields,
    });
    const field = (id: string, extra: Record<string, unknown> = {}) => ({
      id, title: id, schema: { type: 'string' }, ...extra,
    });

    it('scopes non-secret field ids to their persistence scope', () => {
      expect(ingestPluginManifestV2(manifest({
        contributes: {
          settings: [
            settings('account-settings', 'account', [field('shared')]),
            settings('daemon-settings', 'daemon', [field('shared')]),
          ],
        },
      }))).toMatchObject({ ok: true });
    });

    it('rejects a same-scope field id at the declaring contribution path', () => {
      expect(ingestPluginManifestV2(manifest({
        contributes: {
          settings: [
            settings('one', 'account', [field('other'), field('shared')]),
            settings('two', 'account', [field('shared')]),
          ],
        },
      }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_duplicate_contribution_id',
          path: ['contributes', 'settings', 1, 'fields', 0, 'id'],
        })],
      });
    });

    it('keeps secret ids plugin-global across Settings scopes and direct secrets', () => {
      expect(ingestPluginManifestV2(manifest({
        contributes: {
          settings: [
            settings('account-settings', 'account', [field('shared')]),
            settings('daemon-settings', 'daemon', [field('shared', { secret: { custody: 'daemon' } })]),
          ],
        },
      }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_duplicate_contribution_id',
          path: ['contributes', 'settings', 1, 'fields', 0, 'id'],
        })],
      });

      expect(ingestPluginManifestV2(manifest({
        secrets: [{ id: 'credential' }],
        contributes: {
          settings: [settings('daemon-settings', 'daemon', [field('credential')])],
        },
      }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_duplicate_contribution_id',
          path: ['secrets', 0, 'id'],
        })],
      });
    });
  });

  it('does not place translation locales in the contribution local-id namespace', () => {
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{ id: 'en', kind: 'asset', path: 'en.json', contentType: 'application/json' }],
        ui: { translations: [{ locale: 'en', resourceId: 'en' }] },
      },
    })).ok).toBe(true);
  });

  it('admits translation references only to same-plugin packaged JSON assets', () => {
    const resource = { id: 'copy-en', kind: 'asset', path: 'assets/i18n/en.json', contentType: 'application/json' };
    const withTranslations = (resources: unknown[], translations: unknown[] = [{ locale: 'en', resourceId: 'copy-en' }]) => manifest({
      contributes: { resources, ui: { translations } },
    });
    expect(ingestPluginManifestV2(withTranslations([resource])).ok).toBe(true);
    expect(ingestPluginManifestV2(withTranslations([], [{ locale: 'en', messages: { title: 'Title' } }])).ok).toBe(true);
    expect(ingestPluginManifestV2(withTranslations([resource], [{ locale: 'en', resourceId: 'missing' }]))).toMatchObject({
      ok: false, diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })]),
    });
    for (const invalid of [
      { ...resource, kind: 'template' },
      { ...resource, contentType: 'text/plain' },
      { id: resource.id, source: 'dynamic', kind: 'asset', contentType: 'application/json' },
      ...['../en.json', '/en.json', 'C:\\en.json', 'assets/../../en.json', 'assets\\..\\en.json'].map(path => ({ ...resource, path })),
    ]) {
      expect(ingestPluginManifestV2(withTranslations([invalid])).ok, JSON.stringify(invalid)).toBe(false);
    }
  });

  it('enforces the catalog local-id grammar for every identified family', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: { resources: [{ id: 'legacy.dotted', kind: 'asset', path: 'asset.txt', contentType: 'text/plain' }] },
    }));
    expect(result).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([expect.objectContaining({
        code: 'plugin_manifest_invalid_contribution_id',
        path: ['contributes', 'resources', 0, 'id'],
      })]),
    });
  });

  it('admits only a same-plugin packaged PNG asset as an optional brand icon', () => {
    const valid = manifest({
      brand: { iconResourceId: 'brand-icon', monochrome: true },
      contributes: {
        resources: [{
          id: 'brand-icon',
          kind: 'asset',
          path: 'assets/brand.png',
          contentType: 'image/png',
        }],
      },
    });

    expect(ingestPluginManifestV2(valid)).toEqual({
      ok: true,
      manifest: expect.objectContaining({ brand: { iconResourceId: 'brand-icon', monochrome: true } }),
    });

    expect(ingestPluginManifestV2(manifest({
      brand: { iconResourceId: 'brand-icon' },
      contributes: { resources: [] },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['brand', 'iconResourceId'],
      })],
    });

    for (const resource of [
      { id: 'brand-icon', source: 'dynamic', kind: 'asset', contentType: 'image/png' },
      { id: 'brand-icon', kind: 'prompt', path: 'assets/brand.png', contentType: 'image/png' },
      { id: 'brand-icon', kind: 'asset', path: 'assets/brand.svg', contentType: 'image/svg+xml' },
    ]) {
      expect(ingestPluginManifestV2(manifest({
        brand: { iconResourceId: 'brand-icon' },
        contributes: { resources: [resource] },
      }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['brand', 'iconResourceId'],
        })],
      });
    }

    expect(ingestPluginManifestV2(manifest({
      brand: { iconResourceId: { pluginId: 'other.plugin', localId: 'brand-icon' } },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ path: ['brand', 'iconResourceId'] })],
    });
  });

  it('rejects dangling and wrong-family references', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        browserTargets: [{ id: 'target', title: 'Target', url: 'https://example.test' }],
        browserActions: [{ id: 'launch', title: 'Launch', action: 'missing', target: 'target' }],
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })],
    });

    const uiRenderer = {
      id: 'declared-renderer',
      kind: 'declarative',
      root: { kind: 'text', text: 'Declared' },
    };
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: {
          renderers: [uiRenderer],
          views: [{
            id: 'view',
            container: 'appPage',
            target: { kind: 'app' },
            renderer: 'missing-renderer',
          }],
        },
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'ui', 'views', 0, 'renderer'],
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: {
          renderers: [uiRenderer],
          settingsPages: [{
            id: 'settings-page',
            group: { kind: 'plugin', localId: 'declared-renderer' },
            title: 'Settings',
            renderer: 'declared-renderer',
          }],
        },
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_wrong_family_reference',
        path: ['contributes', 'ui', 'settingsPages', 0, 'group', 'localId'],
      })],
    });
  });

  it('validates Agent inline component surface ids against one same-plugin inline view', () => {
    const agent = {
      id: 'acme-agent',
      title: 'Acme Agent',
      runtime: { kind: 'custom' },
      primary: 'sessions',
      capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      ui: {
        components: {
          slots: [{ id: 'launch', slot: 'sessionSubagents.launchCards', surfaceId: 'agent-details' }],
        },
      },
    };
    const renderer = { id: 'agent-renderer', kind: 'declarative', root: { kind: 'text', text: 'Agent' } };
    const view = {
      id: 'agent-details',
      renderer: 'agent-renderer',
      container: 'sessionSubagentDetails',
      target: { kind: 'session' },
    };

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        agents: [{
          ...agent,
          ui: {
            components: {
              slots: [{
                id: 'indexing',
                slot: 'newSession.agentInputExtraActionChips',
                chip: {
                  kind: 'booleanOption',
                  optionStateKey: 'allowIndexing',
                  iconName: 'magnifying-glass',
                  onLabelKey: 'acme.chip.on',
                  offLabelKey: 'acme.chip.off',
                },
              }],
            },
          },
        }],
      },
    })).ok).toBe(true);

    expect(ingestPluginManifestV2(manifest({
      contributes: { agents: [agent], ui: { renderers: [renderer], views: [view] } },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'agents', 0, 'ui', 'components', 'slots', 0, 'surfaceId'],
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        agents: [{
          ...agent,
          ui: { components: { slots: [{ id: 'launch', slot: 'sessionSubagents.launchCards', surfaceId: 'agent-launch' }] } },
        }],
        ui: { renderers: [renderer], views: [{ ...view, id: 'agent-launch', container: 'sessionSubagentLaunch' }] },
      },
    })).ok).toBe(true);

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        agents: [agent],
        ui: { renderers: [renderer], views: [] },
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'agents', 0, 'ui', 'components', 'slots', 0, 'surfaceId'],
      })],
    });
  });

  it('validates every qualified Agent UI setting reference against the exact Agent scope', () => {
    const agent = {
      id: 'acme-agent',
      title: 'Acme Agent',
      runtime: { kind: 'custom' },
      primary: 'sessions',
      capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
      ui: {
        behavior: {
          resume: {
            experimentSwitches: [{
              id: 'resume',
              settingKey: { scope: 'daemon', localId: 'shared' },
            }],
          },
        },
      },
    };
    const settings = {
      id: 'acme-agent-settings',
      title: 'Agent settings',
      target: { kind: 'agent', agent: 'acme-agent' },
      scope: 'account',
      fields: [{ id: 'shared', title: 'Shared', schema: { type: 'boolean' } }],
    };

    expect(ingestPluginManifestV2(manifest({ contributes: { agents: [agent], settings: [settings] } }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_wrong_scope_agent_setting_reference',
        path: ['contributes', 'agents', 0, 'ui', 'behavior', 'resume', 'experimentSwitches', 0, 'settingKey'],
        message: expect.stringContaining("scope 'daemon'"),
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        agents: [agent],
        settings: [{ ...settings, scope: 'daemon', fields: [{ id: 'other', title: 'Other', schema: { type: 'boolean' } }] }],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_missing_agent_setting_reference',
        path: ['contributes', 'agents', 0, 'ui', 'behavior', 'resume', 'experimentSwitches', 0, 'settingKey'],
      })],
    });
  });

  it('does not treat host-owned Agent chips as inline surface references', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        agents: [{
          id: 'acme-agent',
          title: 'Acme Agent',
          runtime: { kind: 'custom' },
          primary: 'sessions',
          capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } },
          ui: {
            components: {
              slots: [{
                id: 'allow-indexing',
                slot: 'newSession.agentInputExtraActionChips',
                chip: {
                  kind: 'booleanOption',
                  optionStateKey: 'allowIndexing',
                  iconName: 'magnifying-glass',
                  onLabelKey: 'acme.indexing.on',
                  offLabelKey: 'acme.indexing.off',
                },
              }],
            },
          },
        }],
      },
    }));

    expect(result.ok).toBe(true);
  });

  it('resolves Composer control attachment references through the canonical manifest catalog', () => {
    const dangling = ingestPluginManifestV2(manifest({
      contributes: {
        composerControls: [{
          id: 'issue-control',
          label: 'Issue',
          icon: 'error',
          interaction: {
            kind: 'attachmentPicker',
            attachment: 'missing-issue',
            presentation: 'popover',
            layout: 'content',
          },
        }],
      },
    }));
    expect(dangling).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'composerControls', 0, 'interaction', 'attachment'],
      })],
    });

    const wrongFamily = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{
          id: 'issue',
          title: 'Issue',
          scopes: ['session'],
          surfaces: ['plugin'],
          dangerLevel: 'safe',
          execution: { target: 'daemon' },
        }],
        composerControls: [{
          id: 'issue-control',
          label: 'Issue',
          icon: 'error',
          interaction: {
            kind: 'attachmentPicker',
            attachment: 'issue',
            presentation: 'popover',
            layout: 'content',
          },
        }],
      },
    }));
    expect(wrongFamily).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_wrong_family_reference',
        path: ['contributes', 'composerControls', 0, 'interaction', 'attachment'],
      })],
    });
  });

  it('rejects declarative item and collection command references at their exact authored paths', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{
          id: 'not-a-destination',
          title: 'Action only',
          scopes: ['session'],
          surfaces: ['ui'],
          placementBindings: ['rowAction'],
          dangerLevel: 'safe',
          execution: { target: 'daemon' },
        }],
        ui: {
          renderers: [{
            id: 'task-list',
            kind: 'declarative',
            root: {
              kind: 'stack',
              children: [{
                kind: 'item',
                title: 'Item',
                action: 'missing-item-action',
              }, {
                kind: 'collectionList',
                source: { collectionId: 'tasks', uiQueryId: 'open-tasks' },
                projection: { titleField: { field: 'title', kind: 'string' } },
                primaryCommand: { kind: 'action', action: 'missing-primary-action' },
                secondaryCommands: [
                  { kind: 'action', action: 'missing-secondary-action' },
                  { kind: 'openSurface', destination: 'not-a-destination' },
                ],
              }],
            },
          }],
        },
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 0, 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 1, 'primaryCommand', 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 1, 'secondaryCommands', 0, 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_wrong_family_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 1, 'secondaryCommands', 1, 'destination'],
        }),
      ]),
    });
  });

  it('resolves exact qualified openSurface destinations for Session/page chrome and collection commands', () => {
    const provider = ingestPluginManifestV2(manifest({
      id: 'com.acme.provider',
      contributes: {
        ui: {
          renderers: [{
            id: 'provider-renderer',
            kind: 'declarative',
            root: { kind: 'text', text: 'Provider repair' },
          }],
          views: [{
            id: 'repair-view',
            container: 'appPage',
            target: { kind: 'app' },
            renderer: 'provider-renderer',
          }],
          settingsPages: [{
            id: 'repair-settings',
            group: { kind: 'host', id: 'general' },
            title: 'Repair settings',
            renderer: 'provider-renderer',
          }],
        },
      },
    }));
    const caller = ingestPluginManifestV2(manifest({
      id: 'com.acme.caller',
      contributes: {
        sessionHeaderActions: [{
          id: 'open-provider',
          title: 'Open provider',
          command: {
            kind: 'openSurface',
            destination: { pluginId: 'com.acme.provider', localId: 'repair-view' },
          },
        }],
        ui: {
          renderers: [{
            id: 'caller-renderer',
            kind: 'declarative',
            root: {
              kind: 'collectionList',
              source: { collectionId: 'tasks', uiQueryId: 'open-tasks' },
              projection: { titleField: { field: 'title', kind: 'string' } },
              primaryCommand: {
                kind: 'openSurface',
                destination: { pluginId: 'com.acme.provider', localId: 'repair-view' },
              },
            },
          }],
          views: [{
            id: 'caller-page',
            container: 'appPage',
            target: { kind: 'app' },
            renderer: 'caller-renderer',
            headerActions: [{
              id: 'open-settings',
              title: 'Open settings',
              command: {
                kind: 'openSurface',
                destination: { pluginId: 'com.acme.provider', localId: 'repair-settings' },
              },
            }],
          }],
        },
      },
    }));

    expect(provider.ok).toBe(true);
    expect(caller.ok).toBe(true);
    if (!provider.ok || !caller.ok) return;

    expect(resolvePluginManifestSetReferencesV2([provider.manifest, caller.manifest])).toEqual({ ok: true });
    expect(resolvePluginManifestSetReferencesV2([caller.manifest])).toEqual({
      ok: false,
      unavailablePlugins: [{ pluginId: 'com.acme.provider', code: 'plugin_source_missing' }],
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'sessionHeaderActions', 0, 'command', 'destination'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'views', 0, 'headerActions', 0, 'command', 'destination'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'primaryCommand', 'destination'],
        }),
      ]),
    });
  });

  it('rejects qualified cross-plugin declarative Actions while preserving exact openSurface destinations', () => {
    const provider = ingestPluginManifestV2(manifest({
      id: 'com.acme.provider',
      contributes: {
        actions: [{
          id: 'repair',
          title: 'Repair',
          scopes: ['session'],
          surfaces: ['ui'],
          placementBindings: ['rowAction'],
          dangerLevel: 'safe',
          execution: { target: 'daemon' },
        }],
        ui: {
          renderers: [{
            id: 'provider-renderer',
            kind: 'declarative',
            root: { kind: 'text', text: 'Provider repair' },
          }],
          views: [{
            id: 'repair-view',
            container: 'appPage',
            target: { kind: 'app' },
            renderer: 'provider-renderer',
          }],
        },
      },
    }));
    const openSurfaceCaller = ingestPluginManifestV2(manifest({
      id: 'com.acme.open-caller',
      contributes: {
        ui: {
          renderers: [{
            id: 'caller-renderer',
            kind: 'declarative',
            root: {
              kind: 'collectionList',
              source: { collectionId: 'tasks', uiQueryId: 'open-tasks' },
              projection: { titleField: { field: 'title', kind: 'string' } },
              primaryCommand: {
                kind: 'openSurface',
                destination: { pluginId: 'com.acme.provider', localId: 'repair-view' },
              },
            },
          }],
        },
      },
    }));
    const actionCaller = ingestPluginManifestV2(manifest({
      id: 'com.acme.action-caller',
      contributes: {
        ui: {
          renderers: [{
            id: 'caller-renderer',
            kind: 'declarative',
            root: {
              kind: 'stack',
              children: [{
                kind: 'action',
                action: { pluginId: 'com.acme.provider', localId: 'repair' },
                label: 'Repair',
              }, {
                kind: 'item',
                title: 'Repair item',
                action: { pluginId: 'com.acme.provider', localId: 'repair' },
              }, {
                kind: 'collectionList',
                source: { collectionId: 'tasks', uiQueryId: 'open-tasks' },
                projection: { titleField: { field: 'title', kind: 'string' } },
                primaryCommand: {
                  kind: 'action',
                  action: { pluginId: 'com.acme.provider', localId: 'repair' },
                },
                secondaryCommands: [{
                  kind: 'action',
                  action: { pluginId: 'com.acme.provider', localId: 'repair' },
                }],
              }],
            },
          }],
        },
      },
    }));

    expect(provider.ok).toBe(true);
    expect(openSurfaceCaller.ok).toBe(true);
    if (provider.ok && openSurfaceCaller.ok) {
      expect(resolvePluginManifestSetReferencesV2([provider.manifest, openSurfaceCaller.manifest])).toEqual({ ok: true });
    }
    expect(actionCaller).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 0, 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 1, 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 2, 'primaryCommand', 'action'],
        }),
        expect.objectContaining({
          code: 'plugin_manifest_dangling_reference',
          path: ['contributes', 'ui', 'renderers', 0, 'root', 'children', 2, 'secondaryCommands', 0, 'action'],
        }),
      ]),
    });
  });

  it('binds an openable-content viewer to one same-plugin direct UI view', () => {
    const renderer = {
      id: 'viewer-renderer',
      kind: 'declarative',
      root: { kind: 'text', text: 'Viewer' },
    };
    const view = {
      id: 'viewer-view',
      container: 'detailsTab',
      target: { kind: 'session' },
      renderer: 'viewer-renderer',
      title: 'Viewer',
    };
    const viewer = {
      id: 'viewer',
      destination: 'viewer-view',
      contentClasses: ['text'],
      mimeTypes: ['text/plain'],
    };

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: { renderers: [renderer], views: [view] },
        openableContentViewers: [viewer],
      },
    }))).toEqual({ ok: true, manifest: expect.any(Object) });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: { renderers: [renderer], views: [{ ...view, instancePolicy: 'multiple' }] },
        openableContentViewers: [viewer],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'openableContentViewers', 0, 'destination'],
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: {
          renderers: [renderer],
          views: [{
            id: 'viewer-view',
            container: 'sessionSubagentLaunch',
            target: { kind: 'session' },
            renderer: 'viewer-renderer',
          }],
        },
        openableContentViewers: [viewer],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'openableContentViewers', 0, 'destination'],
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: { renderers: [renderer], views: [view] },
        openableContentViewers: [{ ...viewer, destination: 'missing-view' }],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'openableContentViewers', 0, 'destination'],
      })],
    });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ui: { renderers: [renderer], views: [view] },
        openableContentViewers: [{ ...viewer, destination: 'viewer-renderer' }],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_wrong_family_reference',
        path: ['contributes', 'openableContentViewers', 0, 'destination'],
      })],
    });
  });

  it('binds a declarative document source to the canonical local Resource family', () => {
    const renderer = {
      id: 'live-panel',
      kind: 'declarative',
      root: { kind: 'text', text: 'Static first paint' },
      documentSource: { kind: 'resource', resourceId: 'live-document' },
    };
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{
          id: 'live-document',
          source: 'dynamic',
          kind: 'config',
          contentType: PLUGIN_DECLARATIVE_DOCUMENT_CONTENT_TYPE_V1,
          maxBytes: MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1,
        }],
        ui: { renderers: [renderer] },
      },
    }))).toEqual({ ok: true, manifest: expect.any(Object) });

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{
          id: 'live-document', title: 'Not a Resource', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' },
        }],
        ui: { renderers: [renderer] },
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_wrong_family_reference',
        path: ['contributes', 'ui', 'renderers', 0, 'documentSource', 'resourceId'],
      })],
    });
  });

  it('requires a declarative document Resource to declare a UI-thread byte ceiling', () => {
    const renderer = {
      id: 'live-panel',
      kind: 'declarative',
      root: { kind: 'text', text: 'Static first paint' },
      documentSource: { kind: 'resource', resourceId: 'live-document' },
    };
    const withMaxBytes = (maxBytes?: number) => manifest({
      contributes: {
        resources: [{
          id: 'live-document',
          source: 'dynamic',
          kind: 'config',
          contentType: PLUGIN_DECLARATIVE_DOCUMENT_CONTENT_TYPE_V1,
          ...(maxBytes === undefined ? {} : { maxBytes }),
        }],
        ui: { renderers: [renderer] },
      },
    });

    // Independent literal: the ceiling is a product bound derived from the
    // approved 256 KiB aggregate string/key budget, not whatever the constant
    // happens to say, so a silent widening fails here.
    expect(MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1).toBe(512 * 1024);
    expect(ingestPluginManifestV2(withMaxBytes())).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'ui', 'renderers', 0, 'documentSource', 'resourceId'],
      })],
    });
    expect(ingestPluginManifestV2(
      withMaxBytes(MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1 + 1),
    )).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'ui', 'renderers', 0, 'documentSource', 'resourceId'],
      })],
    });
    expect(ingestPluginManifestV2(
      withMaxBytes(MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1),
    )).toEqual({ ok: true, manifest: expect.any(Object) });
  });

  it('rejects a packaged Resource as a live declarative document source', () => {
    const renderer = {
      id: 'live-panel',
      kind: 'declarative',
      root: { kind: 'text', text: 'Static first paint' },
      documentSource: { kind: 'resource', resourceId: 'packaged-document' },
    };

    expect(ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{
          id: 'packaged-document',
          kind: 'config',
          path: './document.json',
          contentType: 'application/json',
        }],
        ui: { renderers: [renderer] },
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'ui', 'renderers', 0, 'documentSource', 'resourceId'],
      })],
    });
  });

  it('rejects a dynamic document Resource whose declared content type is not the exact V1 document type', () => {
    for (const contentType of [
      'application/json',
      `${PLUGIN_DECLARATIVE_DOCUMENT_CONTENT_TYPE_V1};charset=utf-8`,
      'Application/vnd.happier.declarative-document+json;version=1',
    ]) {
      expect(ingestPluginManifestV2(manifest({
        contributes: {
          resources: [{
            id: 'live-document',
            source: 'dynamic',
            kind: 'config',
            contentType,
            maxBytes: MAX_PLUGIN_DECLARATIVE_DOCUMENT_RESOURCE_BYTES_V1,
          }],
          ui: {
            renderers: [{
              id: 'live-panel',
              kind: 'declarative',
              root: { kind: 'text', text: 'Static first paint' },
              documentSource: { kind: 'resource', resourceId: 'live-document' },
            }],
          },
        },
      }))).toEqual({
        ok: false,
        diagnostics: [expect.objectContaining({
          code: 'plugin_manifest_invalid',
          path: ['contributes', 'ui', 'renderers', 0, 'documentSource', 'resourceId'],
        })],
      });
    }
  });

  it('normalizes named tools and CLI paths on the declared Action', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        actions: [{ id: 'summarize', title: 'Summarize', scopes: ['session'], surfaces: ['cli', 'agent', 'mcp'],
          placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' },
          tool: { name: 'summarize' }, cli: { path: ['summarize'] } }],
      },
    }));

    expect(result).toEqual({ ok: true, manifest: expect.any(Object) });
  });

  it('resolves action hostAccess request ids against the manifest disclosure owner', () => {
    const allowed = ingestPluginManifestV2(manifest({
      hostAccess: { required: [{ id: 'api', capability: 'network', reason: 'API', scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }] } }] },
      contributes: { actions: [{ id: 'run', title: 'Run', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' }, hostAccess: ['api'] }] },
    }));
    expect(allowed.ok).toBe(true);
    expect(ingestPluginManifestV2(manifest({
      hostAccess: { required: [{ id: 'api', capability: 'network', reason: 'API', scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }] } }] },
      contributes: { actions: [{ id: 'run', title: 'Run', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' }, hostAccess: ['api', 'api'] }] },
    })).ok).toBe(false);

    const dangling = ingestPluginManifestV2(manifest({
      contributes: { actions: [{ id: 'run', title: 'Run', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' }, hostAccess: ['missing'] }] },
    }));
    expect(dangling).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_dangling_reference', path: ['contributes', 'actions', 0, 'hostAccess', 0] })],
    });
  });

  it('resolves hook hostAccess request ids against the same manifest disclosure owner', () => {
    const hook = {
      id: 'before-agent-request',
      on: 'agent.request.before',
      category: 'decision',
      scope: 'agent',
      executionKind: 'decide',
    };
    const request = {
      id: 'account',
      capability: 'connectedAccounts',
      reason: 'Use a selected account',
      scope: {
        serviceRefs: [{ pluginId: 'acme.accounts', localId: 'primary' }],
        operations: ['use'],
      },
    };

    expect(ingestPluginManifestV2(manifest({
      hostAccess: { required: [request], optional: [] },
      contributes: { hooks: [{ ...hook, hostAccess: ['account'] }] },
    })).ok).toBe(true);
    expect(ingestPluginManifestV2(manifest({
      contributes: { hooks: [{ ...hook, hostAccess: ['missing'] }] },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'hooks', 0, 'hostAccess', 0],
      })],
    });
  });

  it('allows dynamic Resources to reference only Account storage HostAccess requests', () => {
    const resource = {
      id: 'account-status',
      source: 'dynamic',
      kind: 'config',
      contentType: 'application/json',
    };
    const accountStorage = {
      id: 'account-storage',
      capability: 'storage.account',
      reason: 'Persist Account-scoped Resource state',
      scope: { enabled: true },
    };

    expect(ingestPluginManifestV2(manifest({
      hostAccess: { required: [accountStorage], optional: [] },
      contributes: { resources: [{ ...resource, hostAccess: ['account-storage'] }] },
    })).ok).toBe(true);
    expect(ingestPluginManifestV2(manifest({
      contributes: { resources: [{ ...resource, hostAccess: ['missing'] }] },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'resources', 0, 'hostAccess', 0],
      })],
    });

    const wrongCapability = ingestPluginManifestV2(manifest({
      hostAccess: {
        required: [{
          id: 'api',
          capability: 'network',
          reason: 'Call an API',
          scope: { targets: [{ kind: 'fixedOrigin', origin: 'https://example.test' }] },
        }],
        optional: [],
      },
      contributes: { resources: [{ ...resource, hostAccess: ['api'] }] },
    }));
    expect(wrongCapability).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({
        code: 'plugin_manifest_invalid',
        path: ['contributes', 'resources', 0, 'hostAccess', 0],
      })],
    });
  });

  it('rejects a browser action reference that resolves to the wrong family', () => {
    const result = ingestPluginManifestV2(manifest({
      contributes: {
        resources: [{ id: 'not-an-action', kind: 'asset', path: 'asset.txt', contentType: 'text/plain' }],
        browserTargets: [{ id: 'target', title: 'Target', url: 'https://example.test' }],
        browserActions: [{ id: 'launch', title: 'Launch', action: 'not-an-action', target: 'target' }],
      },
    }));

    expect(result).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_wrong_family_reference' })],
    });
  });

  it('resolves structured cross-plugin references against the complete manifest set', () => {
    const owner = ingestPluginManifestV2(manifest({
      id: 'com.acme.actions',
      contributes: { actions: [{ id: 'run', title: 'Run', scopes: ['session'], surfaces: ['cli'], placementBindings: ['primary'], dangerLevel: 'safe', execution: { target: 'daemon' } }] },
    }));
    const consumer = ingestPluginManifestV2(manifest({
      id: 'com.acme.browser',
      contributes: {
        browserTargets: [{ id: 'target', title: 'Target', url: 'https://example.test' }],
        browserActions: [{ id: 'launch', title: 'Launch', action: { pluginId: 'com.acme.actions', localId: 'run' }, target: 'target' }],
      },
    }));
    expect(owner.ok).toBe(true);
    expect(consumer.ok).toBe(true);
    if (!owner.ok || !consumer.ok) return;
    expect(resolvePluginManifestSetReferencesV2([owner.manifest, consumer.manifest])).toEqual({ ok: true });
    expect(resolvePluginManifestSetReferencesV2([consumer.manifest])).toEqual({
      ok: false,
      unavailablePlugins: [{ pluginId: 'com.acme.actions', code: 'plugin_source_missing' }],
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })],
    });

    const wrongOwner = ingestPluginManifestV2(manifest({
      id: 'com.acme.actions',
      contributes: { resources: [{ id: 'run', kind: 'asset', path: 'run.txt', contentType: 'text/plain' }] },
    }));
    expect(wrongOwner.ok).toBe(true);
    if (wrongOwner.ok) expect(resolvePluginManifestSetReferencesV2([wrongOwner.manifest, consumer.manifest])).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_wrong_family_reference' })],
    });
  });

  it('validates host-access contribution references by family', () => {
    const contributes = {
      connectedAccountDescriptors: [connectedAccountDescriptor('account')],
      scmHostingProviders: [{ id: 'scm', title: 'SCM', kind: 'github', capabilities: ['detect'] }],
      systemTools: [{ id: 'tool', title: 'Tool', executableNames: ['tool'] }],
      managedDependencies: [managedDependency('managed')],
      mcp: {
        servers: [{ id: 'server', title: 'Server', kind: 'dynamic' }],
        discoverySources: [{ id: 'discovery', title: 'Discovery', loadedInHappierSessions: true }],
      },
    };
    const required = [
      { id: 'account-origin', capability: 'network', reason: 'Account', scope: { targets: [{ kind: 'connectedAccountOrigin', service: 'account' }] } },
      { id: 'scm-origin', capability: 'network', reason: 'SCM', scope: { targets: [{ kind: 'scmProviderOrigin', provider: 'scm' }] } },
      { id: 'tool', capability: 'process', reason: 'Tool', scope: { executables: [{ kind: 'systemTool', id: 'tool' }] } },
      { id: 'managed', capability: 'process', reason: 'Managed', scope: { executables: [{ kind: 'managedDependency', id: 'managed' }] } },
      { id: 'accounts', capability: 'connectedAccounts', reason: 'Accounts', scope: { serviceRefs: ['account'], operations: ['use'] } },
      {
        id: 'mcp',
        capability: 'mcp',
        reason: 'MCP',
        scope: {
          serverRefs: ['server'],
          discoverySourceRefs: ['discovery'],
          operations: ['callTools', 'discover'],
        },
      },
    ];
    expect(ingestPluginManifestV2(manifest({ contributes, hostAccess: { required } })).ok).toBe(true);

    for (const request of required) {
      const dangling = JSON.parse(JSON.stringify(request)) as Record<string, unknown>;
      const serialized = JSON.stringify(dangling).replace(/"(account|scm|tool|managed|server|discovery)"/g, '"missing"');
      const expectedDiagnostics = request.capability === 'mcp'
        ? [
            expect.objectContaining({
              code: 'plugin_manifest_dangling_reference',
              path: ['hostAccess', 'required', 0, 'scope', 'serverRefs', 0],
            }),
            expect.objectContaining({
              code: 'plugin_manifest_dangling_reference',
              path: ['hostAccess', 'required', 0, 'scope', 'discoverySourceRefs', 0],
            }),
          ]
        : [expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })];
      expect(ingestPluginManifestV2(manifest({ contributes, hostAccess: { required: [JSON.parse(serialized)] } }))).toEqual({
        ok: false,
        diagnostics: expectedDiagnostics,
      });
    }

    const wrongFamily = ingestPluginManifestV2(manifest({
      contributes: { ...contributes, resources: [{ id: 'wrong', kind: 'asset', path: 'wrong.txt', contentType: 'text/plain' }] },
      hostAccess: { required: [{ id: 'wrong', capability: 'process', reason: 'Wrong', scope: { executables: [{ kind: 'systemTool', id: 'wrong' }] } }] },
    }));
    expect(wrongFamily).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_wrong_family_reference' })],
    });

    const wrongMcpFamilyCases = [{
      id: 'wrong-server-family',
      scope: { serverRefs: ['discovery'], operations: ['listTools'] },
      paths: [['serverRefs', 0]],
    }, {
      id: 'wrong-discovery-family',
      scope: { discoverySourceRefs: ['server'], operations: ['discover'] },
      paths: [['discoverySourceRefs', 0]],
    }, {
      id: 'unrelated-mcp-family',
      scope: {
        serverRefs: ['asset'],
        discoverySourceRefs: ['asset'],
        operations: ['listTools', 'discover'],
      },
      paths: [['serverRefs', 0], ['discoverySourceRefs', 0]],
    }] as const;
    for (const testCase of wrongMcpFamilyCases) {
      const result = ingestPluginManifestV2(manifest({
        contributes: {
          ...contributes,
          resources: [{ id: 'asset', kind: 'asset', path: 'asset.txt', contentType: 'text/plain' }],
        },
        hostAccess: { required: [{
          id: testCase.id,
          capability: 'mcp',
          reason: 'Wrong MCP family',
          scope: testCase.scope,
        }] },
      }));
      expect(result).toEqual({
        ok: false,
        diagnostics: testCase.paths.map(([field, index]) => expect.objectContaining({
          code: 'plugin_manifest_wrong_family_reference',
          path: ['hostAccess', 'required', 0, 'scope', field, index],
        })),
      });
    }
  });

  it('validates managed Provider dependency and Connected Account references at manifest ingestion', () => {
    const provider = {
      v: 1,
      id: 'gateway',
      name: 'Gateway',
      kind: 'local',
      endpointTemplates: [{
        id: 'responses',
        protocol: 'openai-responses',
        baseUrl: 'http://127.0.0.1:3000',
        capabilities: {
          streaming: 'unknown', toolRoundTrips: 'unknown',
          statefulResponses: 'unknown', reasoningControls: 'unknown',
        },
      }],
      catalog: { source: 'manual', manualModelPolicy: 'allowed' },
      connectedAccounts: [{
        purpose: 'upstream',
        service: 'account',
        materializationKinds: ['httpHeaders'],
      }],
      managedRuntime: {
        kind: 'managed',
        dependencies: ['runtime'],
        endpointTemplateIds: ['responses'],
      },
    };
    const contributes = {
      providers: [provider],
      managedDependencies: [managedDependency('runtime')],
      connectedAccountDescriptors: [connectedAccountDescriptor('account')],
    };
    expect(ingestPluginManifestV2(manifest({ contributes })).ok).toBe(true);
    const optional = ingestPluginManifestV2(manifest({ contributes: {
      ...contributes, providers: [{ ...provider, connectedAccounts: [{ ...provider.connectedAccounts[0],
          service: { pluginId: 'com.acme.absent', localId: 'account' }, required: false }] }],
    } }), { mode: 'load', referenceManifests: [] });
    expect(optional).toMatchObject({ ok: true, manifest: { contributes: { providers: [{ id: 'gateway',
      connectedAccounts: [] }] } }, diagnostics: [{
        code: 'plugin_optional_reference_unavailable', contributionId: 'gateway', reason: 'plugin_manifest_dangling_reference',
        path: ['contributes', 'providers', 0, 'connectedAccounts', 0, 'service'],
      }] });
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ...contributes,
        providers: [{
          ...provider,
          managedRuntime: { ...provider.managedRuntime, dependencies: ['account'] },
        }],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_wrong_family_reference' })],
    });
    expect(ingestPluginManifestV2(manifest({
      contributes: {
        ...contributes,
        providers: [{
          ...provider,
          connectedAccounts: [{
            ...provider.connectedAccounts[0],
            service: 'missing',
          }],
        }],
      },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_dangling_reference' })],
    });
  });

  it('rejects public connected-account host adapter selection at manifest ingestion', () => {
    const descriptor = {
      ...connectedAccountDescriptor('account'),
      hostAdapter: 'githubOAuth',
    };

    expect(ingestPluginManifestV2(manifest({
      contributes: { connectedAccountDescriptors: [descriptor] },
    }))).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: 'plugin_manifest_invalid' })],
    });
  });

  it('resolves structured cross-plugin host-access references as one manifest batch', () => {
    const owner = ingestPluginManifestV2(manifest({
      id: 'com.acme.host-owner',
      contributes: {
        connectedAccountDescriptors: [connectedAccountDescriptor('account')],
        scmHostingProviders: [{ id: 'scm', title: 'SCM', kind: 'github', capabilities: ['detect'] }],
        systemTools: [{ id: 'tool', title: 'Tool', executableNames: ['tool'] }],
        managedDependencies: [managedDependency('managed')],
        mcp: {
          servers: [{ id: 'server', title: 'Server', kind: 'dynamic' }],
          discoverySources: [{ id: 'discovery', title: 'Discovery', loadedInHappierSessions: true }],
        },
      },
    }));
    const ref = (localId: string) => ({ pluginId: 'com.acme.host-owner', localId });
    const consumer = ingestPluginManifestV2(manifest({
      id: 'com.acme.host-consumer',
      hostAccess: { required: [
        { id: 'account', capability: 'network', reason: 'Account', scope: { targets: [{ kind: 'connectedAccountOrigin', service: ref('account') }] } },
        { id: 'scm', capability: 'network', reason: 'SCM', scope: { targets: [{ kind: 'scmProviderOrigin', provider: ref('scm') }] } },
        { id: 'tool', capability: 'process', reason: 'Tool', scope: { executables: [{ kind: 'systemTool', id: ref('tool') }] } },
        { id: 'managed', capability: 'process', reason: 'Managed', scope: { executables: [{ kind: 'managedDependency', id: ref('managed') }] } },
        { id: 'accounts', capability: 'connectedAccounts', reason: 'Accounts', scope: { serviceRefs: [ref('account')], operations: ['use'] } },
        {
          id: 'mcp',
          capability: 'mcp',
          reason: 'MCP',
          scope: {
            serverRefs: [ref('server')],
            discoverySourceRefs: [ref('discovery')],
            operations: ['callTools', 'discover'],
          },
        },
      ] },
    }));
    expect(owner.ok).toBe(true);
    expect(consumer.ok).toBe(true);
    if (!owner.ok || !consumer.ok) return;
    expect(resolvePluginManifestSetReferencesV2([owner.manifest, consumer.manifest])).toEqual({ ok: true });
    expect(resolvePluginManifestSetReferencesV2([consumer.manifest])).toEqual({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'plugin_manifest_dangling_reference', path: expect.arrayContaining(['hostAccess']) }),
      ]),
    });
  });

});
