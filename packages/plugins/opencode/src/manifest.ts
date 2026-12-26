import { projectAgentCapabilitiesV2FromDefinition } from '@happier-dev/plugin-sdk/agents';
import { definePlugin } from '@happier-dev/plugin-sdk';
import { OPENAI_RESPONSES_BEARER_TRANSPORT_V1 } from '@happier-dev/plugin-sdk/providers';
import type {
  AgentProviderCliAttachDeclarationV1,
  AgentProviderCliAttachTargetV1,
} from '@happier-dev/plugin-sdk/agents/runtime';

import { AGENT_DEFINITION } from './agent/definition.js';
import { detectOpenCodeCliAuthStatus, resolveOpenCodeLoginArgs } from './agent/cli/auth.js';
import { OPENCODE_PREFLIGHT_SESSION_CONTROLS } from './agent/preflight/models.js';
import { readOpenCodeMcpConfigServers } from './agent/mcp/discovery.js';
import {
  OPEN_CODE_CONNECTED_ACCOUNT_DECLARATIONS,
  OPEN_CODE_CONNECTED_ACCOUNT_DESCRIPTORS,
  OPEN_CODE_CONNECTED_ACCOUNT_SERVICE_IDS,
  OPEN_CODE_REQUEST_AUTH_USES,
} from './agent/auth/services/purposes.js';
import { OPEN_CODE_AUTH_SERVICE_SHARING_DESCRIPTOR } from './agent/auth/services/stateSharing.js';
import { verifyOpenCodeResumeReachable } from './agent/auth/services/resumeReachability.js';
import {
  OPENCODE_PROVIDER_BINDING_ADAPTER_V1,
  OPENCODE_PROVIDER_COMPANION_CAPACITY,
  OPENCODE_PROVIDER_OWNED_ENV_KEYS,
} from './agent/providerBinding/adapter.js';
import { resolveOpenCodeSessionRuntimePreferences } from './agent/preferences/session.js';
import { createOpenCodeAgentRuntime } from './agent/runtime/nativeRuntime.js';
import { OPENCODE_CHILD_LAUNCH_ENV_KEYS } from './agent/runtime/server/spawnSpec.js';
import {
  resolveOpenCodeAttachReachability,
  createOpenCodeAttachArgs,
  resolveOpenCodeAttachTarget,
} from './agent/surfaces/sessions/attach/descriptor.js';
import { openCodeExternalSessionsContribution } from './agent/surfaces/sessions/external/contribution.js';
import { openCodeExternalSessionObservationContribution } from './agent/surfaces/sessions/external/observation.js';
import { openCodeExternalSessionTakeoverContribution } from './agent/surfaces/sessions/external/provider.js';
import {
  OPEN_CODE_STABLE_SYSTEM_TOOL_ID,
  OPEN_CODE_SYSTEM_TOOL_ID,
  OPEN_CODE_V2_SYSTEM_TOOL_ID,
  resolveOpenCodeSystemToolId,
} from './agent/systemTool.js';
import { OPENCODE_AGENT_SETTINGS_CONTRIBUTION } from './agentSettings/definition.js';
import { OPEN_CODE_GO_ACCOUNT_ID, OPEN_CODE_GO_ORIGIN, openCodeGoAccountAuthentication, openCodeGoQuotaRuntime } from './agent/usage/goQuota.js';
import { CONNECTED_ACCOUNT_DIRECT_EXPORT_CONTRACT_V1 } from '@happier-dev/plugin-sdk/connected-accounts';

const {
  id: OPENCODE_AGENT_SETTINGS_CONTRIBUTION_ID,
  ...OPENCODE_AGENT_SETTINGS_DECLARATION
} = OPENCODE_AGENT_SETTINGS_CONTRIBUTION;

export const OPENCODE_PLUGIN = definePlugin({
  id: 'happier.agent.opencode',
  version: '0.0.0',
  displayName: 'OpenCode', entrypoints: { daemon: './.happier-plugin-build/daemon.js' },
  hostAccess: {
    required: [{
      id: 'opencode-workspace',
      capability: 'filesystem',
      reason: 'Use the admitted Agent workspace as the OpenCode process working directory.',
      scope: {
        locations: [{ root: 'workspace' }],
        access: ['read'],
      },
    }, {
      id: 'opencode-process',
      capability: 'process',
      reason: 'Run the declared OpenCode CLI executable.',
      scope: {
        executables: [
          { kind: 'systemTool', id: OPEN_CODE_SYSTEM_TOOL_ID },
          { kind: 'systemTool', id: OPEN_CODE_STABLE_SYSTEM_TOOL_ID },
          { kind: 'systemTool', id: OPEN_CODE_V2_SYSTEM_TOOL_ID },
        ],
        envKeys: [
          ...OPENCODE_CHILD_LAUNCH_ENV_KEYS,
          'XDG_DATA_HOME',
          'OPENCODE_PERMISSION',
          'OPENCODE_DISABLE_PRUNE',
          'OPENCODE_SERVER_PASSWORD',
        ],
      },
    }, {
      id: 'opencode-go-usage',
      capability: 'network',
      reason: 'Read allowance for the selected OpenCode Go subscription.',
      scope: { targets: [{ kind: 'fixedOrigin', origin: OPEN_CODE_GO_ORIGIN }], methods: ['GET'] },
    }],
    optional: [],
  },
  connectedAccountDescriptors: {
    [OPEN_CODE_GO_ACCOUNT_ID]: {
      declaration: {
        title: 'OpenCode Go',
        capabilities: ['usage'],
        accountQuota: true,
        authentication: {
          account: { artifactId: 'connected-account-authentication', exportName: 'activate' },
          defaultModeId: 'token',
          modes: [{
            id: 'token', kind: 'manual', title: { key: 'bundledPlugins.opencode.text.opencodeGoApiKey', fallback: 'OpenCode Go API key' }, apiKey: true,
            directExport: { contractVersion: CONNECTED_ACCOUNT_DIRECT_EXPORT_CONTRACT_V1 },
            browserReachability: 'unreachable', outcomeReconciliation: 'none',
            fields: [{ id: 'token', title: { key: 'bundledPlugins.opencode.text.opencodeGoApiKey', fallback: 'OpenCode Go API key' }, secret: true, schema: { type: 'string', minLength: 1 } }],
          }],
        },
      },
      runtime: openCodeGoQuotaRuntime,
      accountRuntime: openCodeGoAccountAuthentication,
    },
  },
  agents: {
    opencode: {
      declaration: {
        title: 'OpenCode',
        runtime: { kind: 'custom' },
        cli: {
          displayName: 'OpenCode CLI',
          executable: {
            binaryName: 'opencode',
            knownUserBinDirSuffixes: ['.opencode/bin', '.local/bin', 'AppData/Roaming/npm'],
            sourcePreference: 'system-first',
          },
          install: {
            managed: {
              kind: 'managed_package',
              packageName: '@opencode/cli',
              binaryName: 'opencode',
              allowBuild: true,
            },
            npmPackageName: 'opencode-ai',
            manual: { kind: 'command' },
            recommendationOrder: 40,
            guideUrl: 'https://dev.opencode.ai/v2/docs/',
            docsUrl: 'https://opencode.ai',
            // https://opencode.ai/docs/cli/ (`opencode upgrade`); the official install script uses
            // INSTALL_DIR=$HOME/.opencode/bin.
            nativeUpdate: {
              args: ['upgrade'],
              installPaths: ['.opencode/bin'],
            },
          },
          auth: {
            support: 'login_terminal',
            nonInteractiveStatusProbe: true,
            loginLaunches: [{ kind: 'primary', args: ['auth', 'login'] }],
          },
        },
        sessionModeDescriptor: AGENT_DEFINITION.sessionModeDescriptor,
        primary: 'sessions',
        catalog: {
          acpRegistryIds: [...AGENT_DEFINITION.acpRegistryIds],
          vendorResume: { support: AGENT_DEFINITION.core.resume.vendorResume },
          agentCliSystemTool: { toolId: OPEN_CODE_SYSTEM_TOOL_ID },
        },
        connectedAccounts: OPEN_CODE_CONNECTED_ACCOUNT_DECLARATIONS.map(row => ({
          ...row,
          materializationKinds: [...row.materializationKinds],
          credentialKinds: [...row.credentialKinds],
        })),
        capabilities: projectAgentCapabilitiesV2FromDefinition(AGENT_DEFINITION.core, {
          skills: { delivery: 'none', nativeDisable: 'unsupported', liveReload: 'unsupported',
            nativeRoots: {
              user: [['.config', 'opencode', 'skills'], ['.claude', 'skills'], ['.agents', 'skills']],
              project: [['.opencode', 'skills'], ['.opencode', 'skill'], ['.claude', 'skills'], ['.agents', 'skills']],
            },
          },
          surfaces: ['externalSessions'],
          sessions: {
            open: ['create', 'resume'],
            startupInstructions: { versions: [1], revisionChanges: 'resume' },
            executionRunContext: { versions: [1] },
            delivery: ['newTurn', 'steer', 'followUp'],
            cancel: true,
            configuration: true,
            workspaceWrites: 'deny',
            // Its local web server is held by the process owner of the computer that starts it.
            sessionTarget: 'unsupported',
            catalog: { active: ['skills'] },
            workStateSources: [{ id: 'opencode-todos', itemKinds: ['todo'] }],
          },
        }),
        providerRequirements: {
          acceptsProtocols: ['openai-responses', 'openai-chat'],
          required: { streaming: true, toolRoundTrips: true },
          credentialSupport: {
            supportsNoAuth: true,
            supportsAdditionalCredentials: OPENCODE_PROVIDER_COMPANION_CAPACITY,
            // The Responses driver (`@ai-sdk/openai`) always renders an
            // Authorization header from its configured key, so OpenCode can only
            // honour a credential-free Provider over Chat Completions
            // (`@ai-sdk/openai-compatible`, which omits the header entirely).
            noAuthProtocols: ['openai-chat'],
            apiKeyTransports: [
              OPENAI_RESPONSES_BEARER_TRANSPORT_V1,
              {
                protocol: 'openai-chat',
                destination: { kind: 'httpHeader', names: 'anyValidated', formats: ['raw', 'bearer'] },
              },
            ],
          },
          authIsolation: {
            suppressConnectedServiceIds: [...OPEN_CODE_CONNECTED_ACCOUNT_SERVICE_IDS],
            ownedEnvKeys: [...OPENCODE_PROVIDER_OWNED_ENV_KEYS],
          },
          materialization: 'spawnEnv',
          applyPolicy: 'restart_session',
          supportsFreeformModelIds: true,
          supportsReasoningEffort: true,
          supportsThinkingControl: true,
        },
        surfaces: { externalSession: {
          sources: [{
            sourceKind: 'opencodeServer',
            contentSearch: true,
            schema: { fields: [
              { name: 'kind', kind: 'literal', value: 'opencodeServer' },
              { name: 'baseUrl', kind: 'unknown', optional: true },
              { name: 'directory', kind: 'unknown', optional: true },
              { name: 'managedEndpoint', kind: 'unknown', optional: true },
            ] },
            key: { segments: [
              { kind: 'literal', value: 'opencodeServer' },
              { kind: 'field', field: 'baseUrl' },
              { kind: 'field', field: 'directory' },
            ] },
            instances: [
              { kind: 'default', constants: { managedEndpoint: true } },
              {
                // OVERRIDE, not an addition: every configured source becomes a
                // supervised attach target, so an admitted operator-configured
                // server must REPLACE the managed default rather than run
                // beside it. The shared materializer keeps the default whenever
                // the setting is absent, blank, or rejected.
                kind: 'agentSettingOverride',
                settingId: 'opencodeServerBaseUrl',
                byServerIdSettingId: 'opencodeServerBaseUrlByServerIdV1',
                field: 'baseUrl',
                normalization: 'httpOrigin',
              },
            ],
          }],
        } },
      },
      factory: createOpenCodeAgentRuntime,
      connectedAccountLaunch: {
        fileEnvironmentUses: OPEN_CODE_CONNECTED_ACCOUNT_DESCRIPTORS.flatMap(row =>
          'fileCredential' in row ? [{ purpose: row.declaration.purpose, ...row.fileCredential }] : []),
        environmentUnsetUses: OPEN_CODE_CONNECTED_ACCOUNT_DESCRIPTORS.flatMap(row =>
          'fileCredential' in row ? [{ purpose: row.declaration.purpose, environmentKey: row.fileCredential.environmentKey }] : []),
        environmentUses: OPEN_CODE_CONNECTED_ACCOUNT_DESCRIPTORS.flatMap(row =>
          row.requestAuthOrigin === null ? row.environmentKeys.map(environmentKey => ({
            purpose: row.declaration.purpose, environmentKey,
          })) : []),
        continuity: { verifyResumeReachable: verifyOpenCodeResumeReachable },
        switchContinuity: {
          continuityMode: 'restart_same_home',
          supportedTransitions: ['native_to_connected', 'connected_to_native', 'connected_to_connected'],
        },
        requestAuthUses: OPEN_CODE_REQUEST_AUTH_USES,
        stateSharingDescriptor: OPEN_CODE_AUTH_SERVICE_SHARING_DESCRIPTOR,
      },
      preflightSessionControls: OPENCODE_PREFLIGHT_SESSION_CONTROLS,
      cliAuth: {
        // The inventory has no view of the selected open or configured model route.
        observesLocalCredentials: true,
        worksWithoutSignIn: true,
        detectAuthStatus: async ({ runDeclaredSystemToolCommand }) =>
          await detectOpenCodeCliAuthStatus({
            runCommand: async args => await runDeclaredSystemToolCommand({
              toolId: OPEN_CODE_SYSTEM_TOOL_ID,
              args,
              timeoutMs: 6_000,
            }),
          }),
        resolveLoginArgs: async ({ args: loginArgs, runDeclaredSystemToolCommand }) =>
          await resolveOpenCodeLoginArgs({
            args: loginArgs,
            runCommand: async args => await runDeclaredSystemToolCommand({ toolId: OPEN_CODE_SYSTEM_TOOL_ID, args, timeoutMs: 6_000 }),
          }),
      },
      cliSessionCommand: {
        sessionRuntimeId: 'opencode',
        accountSettingsAgentId: 'opencode',
        infoCommandPrefixes: [['providers', 'list']],
        buildSessionOptions: (input) => ({
          ok: true,
          options: resolveOpenCodeSessionRuntimePreferences({
            settings: input.pluginSettings.account ?? {},
            environment: input.environment,
          }),
        }),
      },
      providerBinding: OPENCODE_PROVIDER_BINDING_ADAPTER_V1,
      providerCliAttach: ({
        commandToolIds: [
          OPEN_CODE_SYSTEM_TOOL_ID,
          OPEN_CODE_STABLE_SYSTEM_TOOL_ID,
          OPEN_CODE_V2_SYSTEM_TOOL_ID,
        ],
        resolveCommandToolId: ({ accountSettings }: Readonly<{
          accountSettings: Readonly<Record<string, unknown>> | null;
        }>) => resolveOpenCodeSystemToolId(
          accountSettings?.opencodeCliGeneration,
        ),
        cliVersionArgs: ['--version'],
        managedServiceAccess: {
          credentialEnvironmentKey: 'OPENCODE_SERVER_PASSWORD',
          credentialEnvironmentAliases: ['OPENCODE_PASSWORD'],
          resolveTargetBaseUrl: (target: AgentProviderCliAttachTargetV1) => target.baseUrl ?? null,
        },
        resolveTarget: resolveOpenCodeAttachTarget,
        createArgs: createOpenCodeAttachArgs,
        resolveReachability: resolveOpenCodeAttachReachability,
      } as AgentProviderCliAttachDeclarationV1),
      sessionRunnerFactory: {
        module: './agent/runtime/nativeRuntime',
        export: 'createOpenCodeAgentRuntime',
        runtimeApiVersion: 1,
        externalSessionsExport: 'openCodeExternalSessionsContribution',
      },
      externalSessions: openCodeExternalSessionsContribution,
      externalSessionTakeover: openCodeExternalSessionTakeoverContribution,
      externalSessionObservation: openCodeExternalSessionObservationContribution,
    },
  },
  mcp: {
    servers: {},
    discoverySources: {
      config: {
        declaration: { title: 'OpenCode MCP configuration', loadedInHappierSessions: true, metadata: { agentId: 'opencode' } },
        discover: async (input, context) => {
          const detected = await readOpenCodeMcpConfigServers({
            exec: context.services.exec,
            directory: input?.directory ?? null,
          });
          return {
            items: [],
            detectedServers: detected.servers,
            warnings: detected.warnings,
          };
        },
      },
    },
  },
  systemTools: {
    [OPEN_CODE_SYSTEM_TOOL_ID]: {
      title: { key: 'bundledPlugins.opencode.text.opencodeCli', fallback: 'OpenCode CLI' },
      // Released OpenCode V2 publishes both `opencode` and `opencode2` aliases
      // for the same binary. Keep both supported names without inferring an API
      // generation from the alias alone; the explicit setting remains authoritative.
      executableNames: ['opencode', 'opencode2'],
    },
    [OPEN_CODE_STABLE_SYSTEM_TOOL_ID]: {
      title: { key: 'bundledPlugins.opencode.text.opencodeCliStable', fallback: 'OpenCode CLI (stable)' },
      executableNames: ['opencode'],
    },
    [OPEN_CODE_V2_SYSTEM_TOOL_ID]: {
      title: { key: 'bundledPlugins.opencode.text.opencodeCliV2', fallback: 'OpenCode CLI (V2)' },
      executableNames: ['opencode2', 'opencode'],
    },
  },
  settings: {
    [OPENCODE_AGENT_SETTINGS_CONTRIBUTION_ID]: OPENCODE_AGENT_SETTINGS_DECLARATION,
  },
});

export const PLUGIN_MANIFEST = OPENCODE_PLUGIN.manifest;
