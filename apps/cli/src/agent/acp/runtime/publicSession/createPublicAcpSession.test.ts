import { isJsonObject } from '@happier-dev/protocol/json/strictJsonValue';
import { openFiniteConversationFixture } from '../../../../../../../packages/plugin-sdk/src/testing/finiteConversationFixture.js';
import { createFiniteAcpRunFixture } from '../../testkit/createFiniteAcpRunFixture';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { RequestError } from '@agentclientprotocol/sdk/unstable';
import { WebSocketServer } from 'ws';

import type {
  AgentAcpModel,
  AgentAcpRuntimeDefinition,
  AgentAcpRuntimeOptions,
  AgentExecutionRunEvent,
  AgentExecutionRunOpenRequest,
  AgentExecutionRunConversationEventV1,
  AgentSessionOpenRequest,
  AgentSessionRuntimeEvent,
  AgentSessionRuntimeContext,
  AgentRuntimeFactory,
} from '@happier-dev/plugin-sdk/agents/runtime';
import type { ExecService } from '@happier-dev/plugin-sdk/exec';
import { AgentSessionRuntimeEventSchema, type AgentConversationOpener } from '@happier-dev/plugin-sdk/agents/runtime';
import { createAgentLaunchObserver, type AgentLaunchObserverBoundaries } from '@happier-dev/plugin-sdk/testing';
import { createCodexAgentRuntime } from '../../../../../../../packages/plugins/codex/src/agent/runtime/engine';
import { prepareSessionMcpLocalTransport } from '@/mcp/runtime/sessionMcpLocalTransport';
import { createOhMyPiAgentRuntime } from '../../../../../../../packages/plugins/ohmypi/src/agent/runtime/engine';
import { PLUGIN_MANIFEST as OH_MY_PI_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/ohmypi/src/manifest';
import { createStablePluginExecService } from '@/plugins/runtime/invocation/services/exec';
import type { AgentAcpTerminalEvidence, AgentExecutionRunRuntimeContextV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import { createGeminiAgentRuntime } from '../../../../../../../packages/plugins/gemini/src/agent/runtime/factory';
import { createCustomAcpAgentRuntime } from '../../../../../../../packages/plugins/custom-acp/src/agent/runtime/factory';
import { createKiloAgentRuntime } from '../../../../../../../packages/plugins/kilo/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as KILO_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/kilo/src/manifest';
import { KILO_ACP_RUNTIME_DEFINITION } from '../../../../../../../packages/plugins/kilo/src/agent/acp/definition';
import { createDroidAgentRuntime } from '../../../../../../../packages/plugins/droid/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as DROID_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/droid/src/manifest';
import { createFxAgentRuntime } from '../../../../../../../packages/plugins/fx/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as FX_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/fx/src/manifest';
import { createCopilotAgentRuntime } from '../../../../../../../packages/plugins/copilot/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as COPILOT_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/copilot/src/manifest';
import { createAuggieAgentRuntime } from '../../../../../../../packages/plugins/auggie/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as AUGGIE_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/auggie/src/manifest';
import { createQwenAgentRuntime } from '../../../../../../../packages/plugins/qwen/src/agent/factory';
import { PLUGIN_MANIFEST as QWEN_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/qwen/src/manifest';
import { createKimiAgentRuntime } from '../../../../../../../packages/plugins/kimi/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as KIMI_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/kimi/src/manifest';
import { createCodeBuddyAgentRuntime } from '../../../../../../../packages/plugins/codebuddy/src/agent/runtime/factory';
import { PLUGIN_MANIFEST as CODEBUDDY_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/codebuddy/src/manifest';
import { PLUGIN_MANIFEST as CURSOR_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/cursor/src/manifest';
import { createCursorAgentRuntime } from '../../../../../../../packages/plugins/cursor/src/agent/runtime/engine';
import { createGrokAgentRuntime } from '../../../../../../../packages/plugins/grok/src/agent/runtime/factory';
import { createAntigravityAgentRuntime } from '../../../../../../../packages/plugins/antigravity/src/agent/runtime/factory';
import { createKiroAgentRuntime } from '../../../../../../../packages/plugins/kiro/src/agent/runtime/factory';
import { createOpenCodeAgentRuntime } from '../../../../../../../packages/plugins/opencode/src/agent/runtime/nativeRuntime';
import { assertAgentExecutionRunConversationContract } from '../../../../../../../packages/plugin-sdk/src/testing/agentExecutionRunContract.test-support.js';
import { BUNDLED_FIRST_PARTY_AGENT_REGISTRATION_BINDINGS } from '@/plugins/projection/registry/sources/generatedBundledPlugins';
import { projectCodeBuddyTerminalEvidence } from '../../../../../../../packages/plugins/codebuddy/src/agent/acp/failures';
import { FX_SESSION_UPDATES } from '../../../../../../../packages/plugins/fx/src/agent/acp/sessionUpdates';
import { PLUGIN_MANIFEST as GEMINI_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/gemini/src/manifest';
import { createGeminiConnectedServiceRuntimeAuthAdapter } from '../../../../../../../packages/plugins/gemini/src/agent/connectedServices/runtimeAuthAdapter';
import { handleGrokPromptComplete, GROK_PROMPT_COMPLETE_METHOD } from '../../../../../../../packages/plugins/grok/src/agent/acp/completion';
import { PLUGIN_MANIFEST as GROK_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/grok/src/manifest';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { PluginAgentContributionV2Schema } from '@happier-dev/protocol';
import { readSubAgentToolSidechainId } from '@happier-dev/protocol/tools/v2';
import { normalizeRawMessages } from '@happier-dev/session-core/raw';
import { createReducer, reducer } from '@happier-dev/session-core/reducer';
import { deriveSubAgentSidechainSubagents } from '@happier-dev/session-core/transcript';
import { applyAcpBackendUpsertV1 } from '@happier-dev/protocol/acp/catalog/catalogMutationsV1';
import { openAcpCatalogContentV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import {
  AgentRuntimeJsonValueV1Schema,
  AgentSessionConfigurationSnapshotV1Schema,
  AgentSessionProviderCheckpointMaxJsonBytesV1,
  readAttachmentEnvelopeLocalImagePaths,
  readHappierStructuredInputV1FromMeta,
} from '@happier-dev/protocol/runtime';
import type {
  HostSessionApprovalRequest as PluginSessionApprovalRequest,
  HostSessionApprovalResult as PluginSessionApprovalResult,
} from '@/agent/runtime/state/currentSessionUiTypes';

import { TestInteractions } from '@/agent/acp/testkit/interactionsFixture';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { createFxConfigOptionsFixture } from '@/agent/acp/testkit/fxConfigOptionsFixture';
import { createAcpExecutionRunRuntimeContextFixture, createAcpSessionRuntimeContextFixture } from '@/agent/acp/testkit/runtimeContextFixture';
import { readAgentSessionCapabilities } from '@/plugins/projection/registry/agentContributionDefinition';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { createAcpRequestFailureLogRecord } from '@/agent/acp/withRetry';
import { requestAcpHistoryExtension } from '@/agent/acp/history/acpHistoryExtensionMethods';
import { createAcpToolIdentity } from '@/agent/acp/toolCalls';
import { SHARED_RAW_ACP_TOOL_TRANSITIONS } from '@/agent/acp/toolCalls/testing/rawTransitionFixture';
import { createNativeAgentSessionPublications } from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionPublications';
import { createNativeAgentExecutionRunContextLeaseFactory, createNativeAgentExecutionRunHostRuntime } from '@/agent/runtime/bridges/executionRun/nativeAgentExecutionRun';
import {
  createExternalContributionFixtures,
  createLease,
  createNativeAgentRuntimeSessionPlanFixture,
  createNativeSessionClientTestPort,
  createSessionHostServiceOwners,
} from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { createSessionRuntimeModesPublisher } from '@/agent/runtime/controls/sessionRuntimeModesPublisher';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { evaluateNativeForkEligibility, readAcpSessionModeIntentFromMetadata } from '@happier-dev/agents';
import { createAgentSessionTurnInvariant } from '@happier-dev/agent-session-host/agentSessionTurnInvariant';
import { AGENT_SESSION_RUNTIME_LIMITS_CANDIDATE_V1 } from '@happier-dev/protocol/runtime/agentSessionLimitsV1';
import { createRuntimeFailureTranscriptProjector } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import type { ACPMessageData } from '@/api/session/sessionMessageTypes';
import { buildAcpAgentMessageEnvelope } from '@/api/session/acpMessageEnvelope';
import { TranscriptRawAgentContentV1Schema } from '@happier-dev/protocol/sessions/messages/transcriptRawRecordV1';
import { withTempDir } from '@/testkit/fs/tempDir';
import { waitForCondition } from '@/testkit/async/waitFor';
import { buildAcpModelSuffixOptionControls } from '../definition/modelSuffixOption';
import { resolveAntigravityLaunch } from '../../../../../../../packages/plugins/antigravity/src/agent/runtime/factory';
import { projectConfiguredAcpLaunchFacts } from '@/agent/acp/catalog/configured/admittedConfiguredAcpLaunch';
import { configuredAcpRuntimeConfiguration } from '@/agent/acp/runtime/definition/configured';
import { resolveConfiguredAcpBackendFromAccountSettings } from '@/agent/acp/catalog/configured/resolveBackend';
import { createHostDeclarativeAcpAgentRuntimeFactory } from '@/plugins/runtime/runner/createHostDeclarativeAcpAgentRuntimeFactory';
import { ingestBundledPluginManifest, readBundledPluginManifestInput } from '@/plugins/projection/registry/builtIn/manifestFile';
import { BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS } from '@/plugins/projection/registry/sources/generatedBundledPluginManifests';
import { PLUGIN_MANIFEST as ANTIGRAVITY_PLUGIN_MANIFEST } from '../../../../../../../packages/plugins/antigravity/src/manifest';
import { QWEN_ACP_RUNTIME_DEFINITION } from '../../../../../../../packages/plugins/qwen/src/agent/acp/definition';
import { GROK_ACP_RUNTIME_DEFINITION } from '../../../../../../../packages/plugins/grok/src/agent/acp/definition';
import { GROK_ACP_HISTORY } from '../../../../../../../packages/plugins/grok/src/agent/acp/historyControls';
import { normalizePluginDeclarativeAcpRuntime } from '../definition/plugin';
import { readSessionStartupFailurePreview } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

import {
  createPublicAcpExecutionRunConversation,
  createPublicAcpSession,
  createPublicAcpSessionFromAwaitableAdapter,
  type PublicAcpComposerDependencies,
} from './createPublicAcpSession';

const OPAQUE_HISTORY_FORK_PROVIDER_SESSION_ID = '  provider\nses/AB+cd==  ';
const PLAN_REVIEW_BODY = '# Plan\n\n1. Preserve the existing configuration.';
const KIMI_PLAN_REVIEW_OPTIONS = [
  { optionId: 'plan_approve', kind: 'allow_once', name: 'Approve' },
  { optionId: 'plan_revise', kind: 'reject_once', name: 'Revise' },
  { optionId: 'plan_reject_and_exit', kind: 'reject_once', name: 'Reject and Exit' },
] as const;
// CodeBuddy Code 2.192.0, dist/codebuddy-headless.js, ACP handleToolApproval.
const CODEBUDDY_PLAN_REVIEW_OPTIONS = [
  { optionId: 'allow_always', kind: 'allow_always', name: 'Always allow' },
  { optionId: 'allow', kind: 'allow_once', name: 'Allow' },
  { optionId: 'reject', kind: 'reject_once', name: 'Keep planning' },
  { optionId: 'reject_and_exit_plan', kind: 'reject_once', name: 'Exit plan mode' },
] as const;

type ApprovalRequester = (
  request: PluginSessionApprovalRequest,
  options?: { signal?: AbortSignal },
) => Promise<PluginSessionApprovalResult>;

function createApprovalRequestMock() {
  let nextRequestId = 1;
  return vi.fn<ApprovalRequester>(async request => {
    const choice = request.nativeChoices?.choices.find(candidate => candidate.decision === 'approved');
    return {
      requestId: `test-approval-${nextRequestId++}`,
      kind: 'approval',
      status: 'approved',
      ...(choice && request.nativeChoices ? { nativeChoice: {
        requirementId: request.nativeChoices.requirementId, choiceId: choice.id,
      } } : {}),
    };
  });
}

const STEERING_FIXTURE_DEFINITION: AgentAcpRuntimeDefinition = {
  acceptsVerifiedImageInput: true,
  mcp: { policy: 'drop' },
  delivery: {
    steer: {
      method: 'acme/steer',
      buildParams: ({ providerSessionId, inputIds, input, content }) => ({
        sessionId: providerSessionId,
        inputId: inputIds[0],
        text: input.text,
        content: [...content],
      }),
      isAccepted: (response) => response !== null && typeof response === 'object'
        && Reflect.get(response, 'status') === 'injected',
    },
  },
};

const PROMPT_STEERING_FIXTURE_DEFINITION: AgentAcpRuntimeDefinition = {
  delivery: { steerByPrompt: true },
  mcp: { policy: 'drop' },
};

function writePublicComposerAgent(dir: string): string {
  return writeAcpTestAgentScript({
    dir,
    fileName: 'public-composer-agent.mjs',
    source: `
      import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const decoder = new TextDecoder();
      if (process.argv[2] === 'session' && process.argv[3] === 'fork') {
        const [idFlag, source, jsonFlag] = process.argv.slice(4);
        const retained = JSON.parse(readFileSync(join(process.cwd(), 'native-session.json'), 'utf8'));
        if (idFlag !== '--id' || source !== retained.id || jsonFlag !== '--json') {
          console.log(JSON.stringify({ kind: 'session', error: 'record not found', code: 'SessionNotFound' }));
          process.exit(1);
        }
        writeFileSync(join(process.cwd(), 'native-fork.json'), JSON.stringify({
          id: 'provider-forked', previousInput: retained.previousInput,
        }));
        console.log(JSON.stringify({ kind: 'session_fork', source_id: source, fork_id: 'provider-forked' }));
        process.exit(0);
      }
      if (process.argv[2] === '--fork' && process.argv[4] === '--mode' && process.argv[5] === 'rpc') {
        const source = process.argv[3];
        const retained = JSON.parse(readFileSync(join(process.cwd(), 'native-session.json'), 'utf8'));
        if (source !== retained.id) {
          console.error("No session found matching '" + source + "'");
          process.exit(1);
        }
        let pending = '';
        process.stdin.on('data', chunk => {
          pending += chunk;
          const end = pending.indexOf('\\n');
          if (end < 0) return;
          const request = JSON.parse(pending.slice(0, end));
          pending = pending.slice(end + 1);
          if (request.type !== 'get_state' || typeof request.id !== 'string') process.exit(1);
          writeFileSync(join(process.cwd(), 'native-fork.json'), JSON.stringify({
            id: 'provider-forked', previousInput: retained.previousInput,
          }));
          console.log(JSON.stringify({ type: 'response', command: 'get_state', id: 'unrelated', success: true, data: { sessionId: 'unrelated' } }));
          console.log(JSON.stringify({ type: 'response', command: 'get_state', id: request.id, success: true, data: { sessionId: 'provider-forked' } }));
        });
      } else if (process.argv[2] === '--headless' && process.argv[3] === '--stdio') {
        let pending = Buffer.alloc(0);
        process.stdin.on('data', chunk => {
          pending = Buffer.concat([pending, chunk]);
          const boundary = pending.indexOf('\\r\\n\\r\\n');
          if (boundary < 0) return;
          const length = Number(pending.subarray(0, boundary).toString().slice('Content-Length: '.length));
          if (pending.length < boundary + 4 + length) return;
          const request = JSON.parse(pending.subarray(boundary + 4, boundary + 4 + length).toString());
          pending = pending.subarray(boundary + 4 + length);
          const retained = JSON.parse(readFileSync(join(process.cwd(), 'native-session.json'), 'utf8'));
          if (request.method !== 'sessions.fork' || request.params.sessionId !== retained.id || 'toEventId' in request.params) {
            process.exit(1);
          }
          writeFileSync(join(process.cwd(), 'native-fork.json'), JSON.stringify({
            id: 'provider-forked', previousInput: retained.previousInput,
          }));
          const wire = JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { sessionId: 'provider-forked' } });
          process.stdout.write('Content-Length: '+Buffer.byteLength(wire)+'\\r\\n\\r\\n'+wire);
        });
      } else {
      let buffer = '';
      const scenario = process.env.PUBLIC_ACP_SCENARIO || 'completed';
      const kimiJournal = scenario === 'bundled-retained-kimi'
        ? join(process.env.KIMI_CODE_HOME, 'sessions', 'fixture-workspace', 'provider-created', 'agents', 'main')
        : null;
      const capturedStandardToolUpdates = ${JSON.stringify(SHARED_RAW_ACP_TOOL_TRANSITIONS.filter(fixture => fixture.expected.toolName === 'write_file').flatMap(fixture => fixture.updates))};
      if (process.env.PUBLIC_ACP_ENV_CAPTURE) {
        writeFileSync(process.env.PUBLIC_ACP_ENV_CAPTURE, JSON.stringify({
          baseUrl: process.env.AGY_ACP_CCPA_BASE_URL ?? null,
          project: process.env.agy_acp_ccpa_project ?? null,
          toolValue: process.env.PUBLIC_ACP_USER_TOOL_VALUE ?? null,
        }));
      }
      if (scenario === 'launch-argv') {
        writeFileSync(process.env.PUBLIC_ACP_MEDIA_PATH, JSON.stringify(process.argv.slice(2)));
      }
      if (scenario.startsWith('gemini-overlay')) {
        const cliHome = process.env.GEMINI_CLI_HOME;
        const settingsPath = cliHome && join(cliHome, '.gemini', 'settings.json');
        writeFileSync(process.env.GEMINI_CAPTURE, JSON.stringify({
          home: process.env.HOME ?? null,
          cliHome: cliHome ?? null,
          xdgHome: process.env.XDG_CONFIG_HOME ?? null,
          settings: settingsPath && existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')) : null,
          authExists: Boolean(cliHome && existsSync(join(cliHome, '.gemini', 'oauth_creds.json'))),
          dropped: process.env.DROP_ME ?? null,
          vertex: process.env.GOOGLE_GENAI_USE_VERTEXAI ?? null,
        }));
      }
      if (scenario.startsWith('native-mcp-overlay')) {
        const configRoot = process.env.XDG_CONFIG_HOME;
        const configPath = configRoot && join(configRoot, 'fixture-agent', 'mcp_config.json');
        writeFileSync(process.env.NATIVE_MCP_CAPTURE, JSON.stringify({
          configRoot: configRoot ?? null,
          config: configPath && existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : null,
          linkedSetting: configRoot && existsSync(join(configRoot, 'fixture-agent', 'settings.json'))
            ? readFileSync(join(configRoot, 'fixture-agent', 'settings.json'), 'utf8')
            : null,
          dropped: process.env.DROP_ME ?? null,
        }));
      }
      let extensionPrompt = null;
      let extensionSession = null;
      let permissionPrompt = null;
      let permissionSession = null;
      let planReviewCancelled = false;
      let modeClearRejected = false;
      let delayedPrompt = null;
      let cancelledPrompt = null;
      let successorPrompt = null;
      let cancelSuccessorPromptCount = 0;
      let openedMcpServers = null;
      let selectedModel = null;
      let selectedMode = null;
      let authenticated = false;
      let initializeMetadata = null;
      let newSessionMetadata = null;
      let selectedModelRequest = null;
      let initialModelSelected = false;
      let historyPromptCount = 0;
      let retainedPromptCount = 0;
      let retainedPreviousInput = null;
      let nativeOpenMethod = null;
      let recoveryPromptCount = 0;
      let permissionAfterSteerPromptCount = 0;
      let steeringPromptCount = 0;
      let historyForkedOnThisConnection = false;
      let historyLoadedOnThisConnection = false;
      const lifecycleMethods = [];
      const selectedOptions = {};
      // FX 0.0.14 session/new capture, 2026-10-27; E-fx-live-probe.md §3.
      let configCatalog = ${JSON.stringify(createFxConfigOptionsFixture())};
      const cursorConfigOptions = () => [
        { id: 'model', name: 'Model', category: 'model', type: 'select',
          currentValue: selectedModel ?? 'default',
          options: [{ value: 'default', name: 'Auto' }, { value: 'gpt-6-luna', name: 'Luna' }] },
        ...(selectedModel === 'gpt-6-luna' ? [{
          id: 'reasoning', name: 'Reasoning', category: 'thought_level', type: 'select',
          currentValue: selectedOptions.reasoning ?? 'medium',
          options: [{ value: 'none', name: 'None' }, { value: 'low', name: 'Low' }, { value: 'medium', name: 'Medium' }],
        }] : []),
      ];
      const grokConfigOptions = () => [
        { id: 'model', name: 'Model', category: 'model', type: 'select',
          currentValue: 'grok-4.7', options: [{ value: 'grok-4.7', name: 'Grok 4.7' }] },
        { id: 'reasoning_effort', name: 'Reasoning effort', category: 'thought_level', type: 'select',
          currentValue: selectedOptions.reasoning_effort ?? 'high',
          options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
      ];
      const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
      // This scripted ACP producer supports these concrete modes for the raw-policy scenario.
      // Advertisement and setter admission share the producer's catalog.
      const inputPolicyModes = ['bypass', 'plan', 'ask'];
      let loadedQwenForkSource;
      const geminiApprovalModes = ['default', 'autoEdit', 'yolo', 'plan'];
      const modeState = () => ({ currentModeId: 'default', availableModes: [
        { id: 'default', name: 'Default' }, { id: 'autoEdit', name: 'Auto edit' }, { id: 'yolo', name: 'YOLO' },
      ] });
      // Droid always offers its modes; Happier doesn't start it without its asking one.
      const offersAskingMode = ['bundled-retained-droid', 'retained-native-fork', 'sidechain-droid-task-result'].includes(scenario);
      let answering;
      const ok = (id, result) => {
        if (offersAskingMode && ['session/new', 'session/load', 'session/resume', 'session/fork'].includes(answering)) {
          result = { ...result, modes: { currentModeId: 'auto', availableModes: ['auto', 'normal'].map(id => ({ id, name: id })) } };
        }
        // A successful config setter returns the complete current catalog.
        // An empty catalog would withdraw reviewDepth before the next update.
        if (scenario === 'configuration-update' && result.configOptions) {
          result.configOptions = [
            { id: 'model', name: 'Model', type: 'select', currentValue: selectedModel,
              options: [{ value: 'model-initial', name: 'Initial' }, { value: 'model-next', name: 'Next' }] },
            { id: 'reviewDepth', name: 'Review depth', type: 'select', currentValue: selectedOptions.reviewDepth ?? 'brief',
              options: [{ value: 'brief', name: 'Brief' }, { value: 'thorough', name: 'Thorough' }] },
          ];
        }
        if (result.sessionId && scenario === 'grok-native-controls') result.configOptions = grokConfigOptions();
        if (result.sessionId && scenario === 'cursor-scoped-reasoning') result.configOptions = cursorConfigOptions();
        if (result.sessionId && scenario === 'config-catalog') {
          result.configOptions = configCatalog;
          send({ jsonrpc: '2.0', method: 'session/update', params: {
            sessionId: result.sessionId, update: { sessionUpdate: 'available_commands_update', availableCommands: [] },
          } });
        }
        if (result.sessionId && scenario === 'configuration-update-input-policy') {
          result.modes = { currentModeId: inputPolicyModes[0],
            availableModes: inputPolicyModes.map(id => ({ id, name: id })) };
        }
        if (result.sessionId && scenario === 'configuration-update-gemini') {
          selectedMode = 'default';
          result.modes = { currentModeId: selectedMode, availableModes: geminiApprovalModes.map(id => ({ id, name: id })) };
        }
        if (result.sessionId && scenario.startsWith('configuration-update-candidates-')) {
          const ids = scenario.endsWith('legacy') ? ['legacy', 'ask']
            : scenario.endsWith('both') ? ['legacy', 'ask', 'preferred', 'unrestricted']
              : scenario.endsWith('unmatched') ? ['unrestricted']
                : ['preferred', 'ask', 'unrestricted'];
          result.modes = { currentModeId: ids[0], availableModes: ids.map(id => ({ id, name: id })) };
        }
        if (scenario === 'mode-publication') {
          if (result.protocolVersion) result.agentCapabilities = { loadSession: true };
          if (result.sessionId) result.modes = modeState();
        }
        if (scenario.startsWith('kimi-workflow-')) {
          if (result.protocolVersion) result.agentInfo = { name: 'kimi', version: scenario.slice('kimi-workflow-'.length) };
          if (result.sessionId) result.modes = { currentModeId: 'default', availableModes: [
            { id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' },
            ...(scenario.endsWith('unknown') ? [] : [{ id: 'yolo', name: 'YOLO' }, { id: 'auto', name: 'Auto' }]),
          ] };
        }
        if (result.sessionId && scenario === 'kimi-plan-review') result.modes = modeState();
        if (result.sessionId && scenario === 'bundled-retained-kimi') {
          result.modes = { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] };
        }
        if (result.sessionId && scenario.startsWith('model-observation-')) {
          if (scenario === 'model-observation-empty') result.models = { currentModelId: 'current', availableModels: [] };
          if (scenario === 'model-observation-config') result.configOptions = [{ id: 'model', name: 'Model', type: 'select', currentValue: 'current', options: [] }];
          if (scenario === 'model-observation-current') result.models = { currentModelId: 'current', availableModels: [{ modelId: 'current', name: 'Current' }, { modelId: 'next', name: 'Next' }] };
        }
        send({ jsonrpc: '2.0', id, result });
      };
      const update = (sessionId, text) => send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text },
          },
        },
      });
      const updateRaw = (sessionId, update) => send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId, update },
      });
      const userUpdate = (sessionId, text, meta) => send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId,
          update: {
            sessionUpdate: 'user_message_chunk',
            content: { type: 'text', text },
            ...(meta === undefined ? {} : { _meta: meta }),
          },
        },
      });
      process.stdin.on('data', (chunk) => {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const request = JSON.parse(line);
          answering = request.method;
          if (scenario === 'sidechain-permission') {
            if (request.method === undefined && request.id === 'replay-permission-1') {
              writeFileSync(join(process.env.REPLAY_PERMISSION_EVIDENCE, 'permission-reply.json'), JSON.stringify(request.result));
              continue;
            }
            if (request.params?.sessionId === 'provider-child' && (request.method === 'session/cancel' || request.method === 'session/close')) {
              writeFileSync(join(process.env.REPLAY_PERMISSION_EVIDENCE, request.method === 'session/cancel' ? 'child-cancel.json' : 'child-close.json'), JSON.stringify(request.params));
            }
          }
          if (request.method === undefined && request.id === 'extension-1' && extensionPrompt !== null) {
            if (scenario !== 'extension-completion-delayed-stream') {
              update(extensionSession, JSON.stringify(request.result));
            }
            if (
              scenario === 'extension-completion'
              || scenario === 'extension-completion-delayed-stream'
            ) {
              const promptRequestId = extensionPrompt;
              setTimeout(() => ok(promptRequestId, { stopReason: 'end_turn' }), 100);
            } else if (
              scenario !== 'extension-completion-stranded'
              && scenario !== 'cancel-successor'
            ) {
              ok(extensionPrompt, { stopReason: 'end_turn' });
            }
            extensionPrompt = null;
          } else if (
            request.method === undefined
            && request.id === 'extension-2'
            && successorPrompt !== null
          ) {
            const promptRequestId = successorPrompt;
            successorPrompt = null;
            setTimeout(() => ok(promptRequestId, { stopReason: 'end_turn' }), 100);
          } else if (request.method === '_cognition.ai/subagent/cancel' && scenario.startsWith('sidechain-devin')) {
            writeFileSync(join(process.cwd(), 'devin-stop.json'), JSON.stringify(request.params));
            ok(request.id, {});
          } else if (request.method === 'session/cancel' && scenario.endsWith('-plan-review')) {
            planReviewCancelled = true;
          } else if (request.method === undefined && permissionPrompt !== null
            && request.id === (scenario === 'retained-run-permission' ? 'retained-permission-' + retainedPromptCount : 'permission-1')) {
            if (scenario === 'retained-run-permission') {
              appendFileSync(process.env.PUBLIC_ACP_MEDIA_PATH + '.permissions', JSON.stringify(request.result) + '\\n');
            } else {
              update(permissionSession, JSON.stringify(scenario.endsWith('-plan-review')
                ? { ...request.result, planReviewCancelled } : request.result));
            }
            ok(permissionPrompt, { stopReason: planReviewCancelled ? 'cancelled' : 'end_turn' });
            if (scenario === 'permission-after-steer' && delayedPrompt !== null) {
              ok(delayedPrompt, { stopReason: 'end_turn' });
              delayedPrompt = null;
            }
            permissionPrompt = null;
          } else if (request.method === 'initialize') {
            if (scenario === 'gemini-overlay-fail' || scenario === 'native-mcp-overlay-fail') {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'fixture initialization rejected' } });
              continue;
            }
            lifecycleMethods.push('initialize');
            initializeMetadata = request.params.clientCapabilities?._meta ?? null;
            if (scenario.startsWith('sidechain-devin')) {
              writeFileSync(join(process.cwd(), 'devin-initialize.json'), JSON.stringify(initializeMetadata));
            }
            ok(request.id, {
              protocolVersion: 1,
              ...(scenario.startsWith('agy-api-key-') ? {
                agentInfo: { name: 'agy', version: scenario === 'agy-api-key-old-peer' ? '1.5.11' : '1.5.18' },
              } : {}),
              ...(scenario.startsWith('standard-fork-metadata-') ? {
                agentInfo: { name: 'fixture-acp', version: scenario.endsWith('-legacy') ? '2.0.0' : '2.1.0' },
              } : {}),
              ...(scenario.startsWith('qwen-rewind') || scenario === 'f05-qwen-lookup-error' ? {
                agentInfo: { name: 'qwen-code', version: scenario === 'qwen-rewind-legacy' ? '0.27.3' : '0.29.7' },
              } : {}),
              agentCapabilities: scenario.startsWith('sidechain-devin')
                ? { _meta: { 'cognition.ai/subagentControl': true } }
                : scenario.startsWith('declared-steer')
                ? { _meta: { acme: { steering: scenario !== 'declared-steer-unavailable' } } }
                : scenario === 'media' || scenario === 'structured-steer'
                ? { promptCapabilities: { image: true } }
                : scenario === 'capabilities' || scenario === 'cursor-terminal-output'
                  ? {
                      loadSession: true,
                      sessionCapabilities: { list: {}, fork: {}, close: {}, delete: {} },
                    }
                  : scenario === 'session-open-capabilities' || scenario === 'retained-native-fork'
                    || scenario.startsWith('standard-fork-metadata-')
                    ? {
                        loadSession: true,
                        sessionCapabilities: { fork: {} },
                      }
                    : scenario === 'retained-copilot-native-fork'
                      ? { loadSession: true, sessionCapabilities: { close: {}, list: {}, resume: {} } }
                    : scenario === 'kimi-native-reopen' || scenario === 'retained-qwen-native-fork' || scenario === 'retained-fx-native-fork' || scenario === 'retained-auggie-native-fork'
                      ? { loadSession: true, sessionCapabilities: { resume: {} } }
                    : scenario.startsWith('history-fork')
                      || scenario.startsWith('agy-api-key-')
                      || scenario === 'resume-replay'
                      || scenario.startsWith('configuration-update')
                      || scenario.startsWith('sidechain-')
                      || scenario.startsWith('resume-extension-notification')
                      ? scenario === 'sidechain-permission'
                        ? { loadSession: true, sessionCapabilities: { close: {} } }
                        : { loadSession: true }
                      : {},
              _meta: scenario === 'auth-dynamic'
                ? { defaultAuthMethodId: 'cursor_login', providerOnly: 'bounded' }
                : scenario === 'auth-dynamic-large'
                  ? { payload: 'x'.repeat(17_000) }
                  : undefined,
              authMethods: scenario.startsWith('agy-select-') || scenario.startsWith('agy-api-key-')
                ? [{ id: 'oauth-personal', name: 'Google OAuth' }, { id: 'gemini-api-key', name: 'Gemini key' }]
                : scenario === 'bundled-retained-grok' || scenario.startsWith('grok-quota-') ? [{ id: 'cached_token', name: 'Grok login' }]
                : scenario.startsWith('agy-quota-') || scenario.startsWith('agy-auth-')
                ? [{ id: 'oauth-personal', name: 'Google OAuth' }]
                : scenario === 'auth-missing'
                  ? [{ id: 'different_login', name: 'Different login' }]
                : scenario === 'auth' || scenario === 'auth-missing' || scenario === 'auth-dynamic' || scenario === 'auth-dynamic-large'
                  || scenario === 'bundled-retained-cursor'
                  ? [{ id: 'cursor_login', name: 'Cursor login' }]
                  : [],
            });
          } else if (request.method === 'authenticate') {
            lifecycleMethods.push('authenticate');
            authenticated = (scenario.startsWith('agy-select-') && scenario !== 'agy-select-missing'
              && request.params.methodId === (scenario === 'agy-select-key' ? 'gemini-api-key' : 'oauth-personal'))
              || request.params.methodId === 'cursor_login'
              || ((scenario.startsWith('agy-quota-') || scenario.startsWith('agy-auth-')) && request.params.methodId === 'oauth-personal')
              || (scenario.startsWith('agy-api-key-') && request.params.methodId === 'gemini-api-key');
            if (scenario === 'auth-dynamic') {
              initializeMetadata = {
                client: initializeMetadata,
                authenticate: request.params._meta ?? null,
              };
            }
            ok(request.id, {});
          } else if (request.method === 'session/new') {
            if (scenario === 'codebuddy-startup-auth') {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32000, message: 'Authentication required', data: { category: 'auth' },
              } });
              continue;
            }
            if (scenario === 'codex-skill-acp') {
              writeFileSync(process.env.PUBLIC_ACP_MEDIA_PATH, JSON.stringify({
                argv: process.argv.slice(2), env: { HOME: process.env.HOME }, acpSessionNew: request.params,
              }));
            }
            if (scenario.startsWith('agy-auth-')) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: scenario === 'agy-auth-wrong-code' ? -32603 : -32000,
                message: 'token=provider-secret-value',
                data: { reason: scenario === 'agy-auth-required' ? null : 'onboarding_failed',
                  token: 'provider-secret-value', nested: { authorization: 'Bearer nested-secret-value' } },
              } });
              continue;
            }

            lifecycleMethods.push('session/new');
            newSessionMetadata = request.params._meta ?? null;
            if ((scenario === 'auth' || scenario.startsWith('agy-quota-') || scenario.startsWith('agy-select-') || scenario.startsWith('agy-api-key-')) && !authenticated) {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'auth required' } });
              continue;
            }
            openedMcpServers = request.params.mcpServers;
            if (kimiJournal) {
              mkdirSync(kimiJournal, { recursive: true });
              writeFileSync(join(process.env.KIMI_CODE_HOME, 'session_index.jsonl'), JSON.stringify({
                sessionId: 'provider-created', workDir: request.params.cwd, sessionDir: join(kimiJournal, '..', '..'),
              }) + '\\n');
              writeFileSync(join(kimiJournal, 'wire.jsonl'), JSON.stringify({ type: 'metadata', protocol_version: '1.5' }) + '\\n');
            }
            if (scenario === 'fx-session-updates') {
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'provider-created',
                update: { sessionUpdate: 'session_info_update', _meta: { fx: { modelResponseRecovery: {
                  state: 'active', attempt: 99, cause: 'rate_limit',
                } } } } } });
            }
            ok(request.id, scenario === 'provider-models' || scenario === 'provider-models-context'
              ? {
                  sessionId: 'provider-created',
                  models: {
                    currentModelId: 'provider-current',
                    availableModels: [
                      {
                        modelId: 'provider-current',
                        name: 'Provider current',
                        ...(scenario === 'provider-models-context'
                          ? { contextWindowTokens: 200000 }
                          : {}),
                        _meta: {
                          supportsReasoningEffort: true,
                          reasoningEffort: 'high',
                          reasoningEfforts: [
                            { value: 'low', label: 'Low Effort' },
                            { value: 'medium', label: 'Medium Effort' },
                            { value: 'high', label: 'High Effort' },
                          ],
                        },
                      },
                      { modelId: 'stale-host', name: 'Stale host' },
                    ],
                  },
                }
              : scenario === 'projected-config-models'
                ? {
                    sessionId: 'provider-created',
                    configOptions: [{
                      id: 'model',
                      name: 'Model',
                      type: 'select',
                      currentValue: 'model-a',
                      options: [
                        { value: 'model-a', name: 'Model A' },
                        { value: 'model-b', name: 'Model B' },
                      ],
                    }],
                  }
              : scenario === 'projected-config-model-options'
                ? {
                    sessionId: 'provider-created',
                    configOptions: [{
                      id: 'model',
                      name: 'Model',
                      type: 'select',
                      currentValue: 'gpt-high',
                      options: [
                        { value: 'gpt-low', name: 'GPT Low' },
                        { value: 'gpt-high', name: 'GPT High' },
                        { value: 'gpt-low-priority', name: 'GPT Low Fast' },
                        { value: 'gpt-high-priority', name: 'GPT High Fast' },
                      ],
                    }],
                  }
              : { sessionId: 'provider-created' });
          } else if (request.method === 'session/set_model') {
            selectedModelRequest = request.params;
            if (
              scenario.startsWith('history-fork')
              && !historyLoadedOnThisConnection
            ) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32000,
                message: 'history fork model applied before the forked session was loaded',
              } });
              continue;
            }
            if (scenario === 'history-fork-provider-models-initial') {
              if (request.params._meta?.reasoningEffort === undefined) {
                initialModelSelected = true;
              } else if (!initialModelSelected) {
                send({ jsonrpc: '2.0', id: request.id, error: {
                  code: -32000,
                  message: 'reasoning effort applied before initial model',
                } });
                continue;
              }
            }
            if (scenario === 'provider-models' && request.params._meta?.reasoningEffort === 'low') {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'effort rejected' } });
            } else if (
              scenario === 'provider-models'
              || scenario === 'history-fork-provider-models-initial'
            ) {
              ok(request.id, { _meta: { model: { Ok: request.params.modelId } } });
            } else {
              ok(request.id, {});
            }
          } else if (request.method === 'session/set_config_option') {
            if (scenario === 'grok-native-controls') {
              const { configId, value } = request.params;
              const option = grokConfigOptions().find(option => option.id === configId);
              if (!option?.options.some(choice => choice.value === value)) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'Unavailable control' } });
                continue;
              }
              selectedOptions[configId] = value;
              ok(request.id, { configOptions: grokConfigOptions() });
              continue;
            }
            if (scenario === 'cursor-scoped-reasoning') {
              const { configId, value } = request.params;
              const option = cursorConfigOptions().find(option => option.id === configId);
              if (!option?.options.some(choice => choice.value === value)) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'Unavailable control' } });
                continue;
              }
              if (configId === 'model') selectedModel = value;
              else selectedOptions[configId] = value;
              ok(request.id, { configOptions: cursorConfigOptions() });
              continue;
            }
            if (scenario === 'config-catalog') {
              if (request.params.configId === 'provider' && request.params.value === 'gateway') {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32600,
                  message: 'fx needs access to Vercel AI Gateway. Run fx login to sign in, fx setup to use an API key, or set AI_GATEWAY_API_KEY.' } });
                continue;
              }
              if (request.params.configId === 'provider' && request.params.value === 'codex') {
                configCatalog = ${JSON.stringify(createFxConfigOptionsFixture())};
              }
              configCatalog = configCatalog.map(option => ({ ...option,
                currentValue: option.id === request.params.configId ? request.params.value : option.currentValue,
                ...(option.id === 'effort' && request.params.configId === 'model'
                  ? { options: option.options.filter(choice => request.params.value !== 'gpt-6-luna' || choice.value !== 'ultra') } : {}),
              }));
              ok(request.id, { configOptions: configCatalog });
              continue;
            }
            selectedOptions[request.params.configId] = request.params.value;
            if (request.params.configId === 'model') selectedModel = request.params.value;
            ok(request.id, scenario === 'projected-config-models'
              ? {
                  configOptions: [{
                    id: 'model',
                    name: 'Model',
                    type: 'select',
                    currentValue: selectedModel,
                    options: [
                      { value: 'model-a', name: 'Model A' },
                      { value: 'model-b', name: 'Model B' },
                    ],
                  }],
                }
              : scenario === 'projected-config-model-options'
                ? {
                    configOptions: [{
                      id: 'model',
                      name: 'Model',
                      type: 'select',
                      currentValue: selectedModel,
                      options: [
                        { value: 'gpt-low', name: 'GPT Low' },
                        { value: 'gpt-high', name: 'GPT High' },
                        { value: 'gpt-low-priority', name: 'GPT Low Fast' },
                        { value: 'gpt-high-priority', name: 'GPT High Fast' },
                      ],
                    }],
                  }
              : { configOptions: [] });
          } else if (request.method === 'session/set_mode') {
            if (scenario === 'resume-replay') {
              update(request.params.sessionId, 'live answer after load');
            }
            const advertisedModes = scenario === 'configuration-update-input-policy' ? inputPolicyModes
              : scenario === 'configuration-update-gemini' ? geminiApprovalModes : undefined;
            if (advertisedModes && !advertisedModes.includes(request.params.modeId)) {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'mode not advertised' } });
              continue;
            }
            if (scenario === 'configuration-update-clear-retry' && request.params.modeId === 'ask' && !modeClearRejected) {
              modeClearRejected = true;
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'mode clear rejected once' } });
              continue;
            }
            if (scenario === 'configuration-update-concurrent' && request.params.modeId === 'slow-old') {
              setTimeout(() => {
                selectedMode = request.params.modeId;
                ok(request.id, {});
              }, 100);
            } else {
              selectedMode = request.params.modeId;
              ok(request.id, {});
            }
          } else if (scenario === 'kimi-native-reopen' && ['session/load', 'session/resume'].includes(request.method)) {
            const retained = JSON.parse(readFileSync(join(request.params.cwd, 'native-session.json'), 'utf8'));
            if (request.params.sessionId !== retained.id) {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'Unknown native session' } });
              continue;
            }
            nativeOpenMethod = request.method;
            retainedPreviousInput = retained.previousInput;
            if (nativeOpenMethod === 'session/load') userUpdate(retained.id, retainedPreviousInput);
            ok(request.id, { modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] } });
          } else if (request.method === 'session/load' || (scenario === 'retained-qwen-native-fork' || scenario === 'retained-fx-native-fork' || scenario === 'retained-auggie-native-fork' || scenario === 'retained-copilot-native-fork') && request.method === 'session/resume') {
            if (scenario === 'retained-qwen-native-fork') {
              if (!loadedQwenForkSource) {
                const retained = JSON.parse(readFileSync(join(request.params.cwd, 'native-session.json'), 'utf8'));
                if (request.params.sessionId !== retained.id) {
                  send({ jsonrpc: '2.0', id: request.id, error: { code: -32004, message: 'Unknown source session' } });
                  continue;
                }
                loadedQwenForkSource = retained;
                update(retained.id, 'parent replay must not become a new child message');
              } else {
                const child = JSON.parse(readFileSync(join(request.params.cwd, 'native-fork.json'), 'utf8'));
                if (request.params.sessionId !== child.id) {
                  send({ jsonrpc: '2.0', id: request.id, error: { code: -32004, message: 'Unknown child session' } });
                  continue;
                }
              }
            }
            if (scenario === 'retained-fx-native-fork' || scenario === 'retained-auggie-native-fork') {
              const child = JSON.parse(readFileSync(join(request.params.cwd, 'native-fork.json'), 'utf8'));
              if (request.method !== 'session/resume' || request.params.sessionId !== child.id) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32004, message: 'Unknown child session' } });
                continue;
              }
            }
            if (scenario === 'retained-copilot-native-fork') {
              const child = JSON.parse(readFileSync(join(request.params.cwd, 'native-fork.json'), 'utf8'));
              if (request.method !== 'session/load' || request.params.sessionId !== child.id) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32004, message: 'Unknown child session' } });
                continue;
              }
              update(child.id, 'parent replay must not become a new child message');
            }
            if (scenario.startsWith('history-fork') && (
              request.params.sessionId !== 'provider-history-forked'
              || !historyForkedOnThisConnection
            )) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32000,
                message: 'history fork was not created on this ACP connection',
              } });
              continue;
            }
            if (scenario.startsWith('history-fork')) {
              historyLoadedOnThisConnection = true;
              update(request.params.sessionId, 'history fork replay must stay provider-local');
            }
            if (scenario.startsWith('sidechain-') && scenario !== 'sidechain-empty') {
              update(request.params.sessionId, 'child replay output');
            }
            if (scenario === 'resume-replay') {
              userUpdate(request.params.sessionId, 'replayed user message');
              update(request.params.sessionId, 'replayed assistant message');
            }
            if (scenario.startsWith('resume-extension-notification')) {
              send({
                jsonrpc: '2.0',
                method: 'x.ai/session/update',
                params: {
                  sessionId: request.params.sessionId,
                  update: { sessionUpdate: 'goal_updated', goal_id: 'goal-1', objective: 'Ship' },
                },
              });
              send({
                jsonrpc: '2.0',
                method: 'x.ai/session/update',
                params: {
                  sessionId: 'foreign-session',
                  update: { sessionUpdate: 'goal_updated', goal_id: 'foreign-goal', objective: 'Ignore' },
                },
              });
              if (scenario === 'resume-extension-notification-failed') {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'resume rejected' } });
                continue;
              }
              if (scenario === 'resume-extension-notification-delayed') {
                setTimeout(() => ok(request.id, {}), 100);
                continue;
              }
            }
            ok(request.id, scenario === 'mode-publication' || scenario === 'resume-replay' ? { modes: modeState() } : {});
            if (scenario === 'sidechain-permission') {
              // Deliberately out of the pinned native replay contract. Wait for
              // the real persistence boundary so the backend has adopted the load.
              const probe = setInterval(() => {
                if (!existsSync(join(process.env.REPLAY_PERMISSION_EVIDENCE, 'import-admitted'))) return;
                clearInterval(probe);
                send({ jsonrpc: '2.0', id: 'replay-permission-1', method: 'session/request_permission', params: {
                  sessionId: request.params.sessionId,
                  toolCall: { toolCallId: 'replay-unexpected-tool', kind: 'execute', toolName: 'Bash', rawInput: { command: 'pwd' } },
                  options: [
                    { optionId: 'allow-once', kind: 'allow_once', name: 'Allow once' },
                    { optionId: 'reject-once', kind: 'reject_once', name: 'Deny' },
                  ],
                } });
              }, 10);
            }
          } else if (scenario === 'retained-qwen-native-fork' && request.method === 'qwen/control/session/branch') {
            if (!loadedQwenForkSource || request.params.sessionId !== loadedQwenForkSource.id) {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32004, message: 'Source session must be loaded' } });
              continue;
            }
            writeFileSync(join(process.cwd(), 'native-fork.json'), JSON.stringify({
              id: 'provider-forked', previousInput: loadedQwenForkSource.previousInput,
            }));
            ok(request.id, { newSessionId: 'provider-forked' });
          } else if (request.method === 'session/fork') {
            if (scenario.startsWith('standard-fork-metadata-')) {
              writeFileSync(join(process.cwd(), 'standard-fork-request.json'), JSON.stringify(request.params));
              if (request.params._meta?.fixture?.through !== 'native-message-2') {
                send({ jsonrpc: '2.0', id: request.id, error: {
                  code: -32602, message: 'Unknown fork target', data: { kind: 'target_missing' },
                } });
                continue;
              }
            }
            if (scenario === 'retained-native-fork') {
              const retained = JSON.parse(readFileSync(join(request.params.cwd, 'native-session.json'), 'utf8'));
              if (request.params.sessionId !== retained.id) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'Unknown source session' } });
                continue;
              }
              writeFileSync(join(request.params.cwd, 'native-fork.json'), JSON.stringify({
                id: 'provider-forked', previousInput: retained.previousInput,
              }));
            }
            ok(request.id, { sessionId: 'provider-forked' });
          } else if (request.method === 'session/list') {
            ok(request.id, {
              sessions: [{
                sessionId: ' provider\\nsession ',
                cwd: request.params.cwd,
                title: 'Provider session',
                updatedAt: '2026-09-13T08:30:00.000Z',
              }],
              nextCursor: request.params.cursor === ' page\\n1 ' ? ' page\\n2 ' : null,
            });
          } else if (request.method === 'session/close' || request.method === 'session/delete') {
            lifecycleMethods.push({ method: request.method, sessionId: request.params.sessionId });
            ok(request.id, {});
          } else if (
            request.method === 'x.ai/session/fork'
            && scenario === 'history-fork-legacy'
          ) {
            send({ jsonrpc: '2.0', id: request.id, error: {
              code: -32601,
              message: '"Method not found": x.ai/session/fork',
              data: { method: 'x.ai/session/fork' },
            } });
          } else if (
            request.method === 'x.ai/session/fork'
            || request.method === '_x.ai/session/fork'
          ) {
            const expected = scenario === 'history-fork-exact'
              ? {
                  sourceSessionId: 'provider-parent',
                  sourceCwd: '/source-workspace',
                  newCwd: request.params.newCwd,
                  targetPromptIndex: 42,
                }
              : {
                  sourceSessionId: 'provider-parent',
                  sourceCwd: '/source-workspace',
                  newCwd: request.params.newCwd,
                };
            if (JSON.stringify(request.params) !== JSON.stringify(expected)) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32602,
                message: 'invalid Grok fork params: ' + JSON.stringify(request.params),
              } });
              continue;
            }
            historyForkedOnThisConnection = true;
            ok(request.id, scenario === 'history-fork-provider-models-initial'
              ? {
                  newSessionId: 'provider-history-forked',
                  models: {
                    currentModelId: 'provider-current',
                    availableModels: [{
                      modelId: 'provider-current',
                      name: 'Provider current',
                      _meta: {
                        supportsReasoningEffort: true,
                        reasoningEffort: 'high',
                        reasoningEfforts: [
                          { value: 'low', label: 'Low Effort' },
                          { value: 'high', label: 'High Effort' },
                        ],
                      },
                    }],
                  },
                }
              : { newSessionId: 'provider-history-forked' });
          } else if (scenario.startsWith('f05-') && (
            request.method.includes('/rewind') || request.method.startsWith('qwen/status/session/')
          )) {
            appendFileSync(join(process.cwd(), 'f05-requests.jsonl'), JSON.stringify(request.method) + '\\n');
            const missing = () => send({ jsonrpc: '2.0', id: request.id, error: {
              code: -32601, message: 'Method not found',
            } });
            const lookupFailure = () => send({ jsonrpc: '2.0', id: request.id, error: {
              code: -32003, message: 'Fixture lookup refused', data: { token: 'private-provider-token' },
            } });
            if (request.method === 'qwen/status/session/message_groups') {
              ok(request.id, { snapshot: 'qwen-groups', groups: [{ id: 'user-2', recordIds: ['reply-2'] }] });
            } else if (request.method === 'qwen/status/session/turn_index') {
              lookupFailure();
            } else if (request.method === 'x.ai/rewind/points') {
              if (scenario === 'f05-grok-lookup-error') lookupFailure();
              else if (scenario === 'f05-grok-current') ok(request.id, {});
              else missing();
            } else if (request.method === '_x.ai/rewind/points') {
              if (scenario === 'f05-grok-unsupported') missing();
              else ok(request.id, {});
            } else {
              ok(request.id, { success: true });
            }
          } else if (scenario === 'qwen-rewind' && request.method === 'qwen/status/session/message_groups') {
            ok(request.id, { snapshot: 'qwen-groups', groups: [
              { id: 'user-1', recordIds: ['user-1', 'reply-1'] },
              { id: 'user-2', recordIds: ['user-2', 'reply-2'] },
            ] });
          } else if (scenario === 'qwen-rewind' && request.method === 'qwen/status/session/turn_index') {
            ok(request.id, { v: 1, sessionId: 'provider-created', snapshot: 'qwen-turns', totalTurns: 2, start: 0, turns: [
              { ordinal: 0, turnId: 'user-1', kind: 'prompt', historyPromptId: 'provider-created########7' },
              { ordinal: 1, turnId: 'user-2', kind: 'prompt', historyPromptId: 'provider-created########42' },
            ] });
          } else if (scenario === 'qwen-rewind' && request.method === 'qwen/control/session/rewind') {
            const { sessionId, promptId, rewindFiles } = request.params;
            if (sessionId !== 'provider-created' || promptId !== 'provider-created########42' || rewindFiles !== true) {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32602, message: 'invalid rewind target' } });
              continue;
            }
            retainedPreviousInput = 'first user input';
            ok(request.id, { success: true, filesChanged: ['restored.txt'], filesFailed: ['unrestored.txt'] });
          } else if (request.method === 'x.ai/rewind/execute') {
            const expected = {
              sessionId: 'provider-created',
              targetPromptIndex: 42,
              mode: 'conversation_only',
            };
            if (JSON.stringify(request.params) !== JSON.stringify(expected)) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32602,
                message: 'invalid Grok rewind params: ' + JSON.stringify(request.params),
              } });
              continue;
            }
            ok(request.id, { success: true });
          } else if (request.method === 'session/prompt') {
            const sessionId = request.params.sessionId;
            if (scenario === 'malformed-publication') {
              update(sessionId, 'accepted output');
              continue;
            }
            if (scenario === 'config-catalog') {
              const withdraw = request.params.prompt.some(block => block.type === 'text' && block.text === 'withdraw catalog');
              configCatalog = withdraw ? [] : configCatalog.map(option => option.id === 'fast' ? { ...option, currentValue: 'false' } : option);
              updateRaw(sessionId, { sessionUpdate: 'config_option_update', configOptions: configCatalog });
              updateRaw(sessionId, { sessionUpdate: 'available_commands_update', availableCommands: withdraw ? [] : [{ name: 'review', description: 'Review changes' }] });
              ok(request.id, { stopReason: 'end_turn' });
              continue;
            }
            if (scenario === 'opencode-quota-error' || scenario === 'opencode-generation-error') {
              // OpenCode v1.19.0 acp/service.ts:839-892 and acp/error.ts:86-93:
              // completed generation failures become session/prompt internal errors, without output.
              // The generic failure message was captured on agent-qa-providers r1103f.
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32603,
                message: 'Internal error: ' + (scenario === 'opencode-quota-error'
                  ? 'Free usage limit reached' : 'Cannot connect to API: Unable to connect. Is the computer able to access the url?'),
                data: { service: 'session', errorName: 'APIError' },
              } });
            } else if (scenario === 'grok-quota-request' || scenario === 'grok-quota-notification') {
              const legacy = scenario === 'grok-quota-notification';
              send({ jsonrpc: '2.0', method: '_x.ai/session/prompt_complete', params: {
                sessionId, promptId: request.params._meta?.promptId, stopReason: 'rate_limit',
                agentResult: legacy ? { retryAfterMs: 120000, token: 'private-provider-token' } : null,
              } });
              if (legacy) ok(request.id, { stopReason: 'end_turn' });
              else send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32003,
                message: 'Rate limited',
                data: {
                  message: 'API error (status 429 Too Many Requests): subscription:free-usage-exhausted: You have used all your free usage.',
                  token: 'private-provider-token',
                },
              } });
            } else if (scenario.startsWith('provider-limit-request-')) {
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: -32603, message: 'Fixture provider rejection',
                data: { status: 429, token: 'private-provider-token',
                  ...(scenario.endsWith('retry') ? { retryAfterMs: 120000 } : { resetAt: 1900000000000 }),
                },
              } });
            } else if (scenario.startsWith('gemini-request-error-')) {
              // Gemini CLI v0.60.0 acpSession.ts:453-457 (also v0.8.2 zedIntegration.ts:300-305)
              // emits numeric ACP RequestError(429), not a provider-message quota parser.
              send({ jsonrpc: '2.0', id: request.id, error: {
                code: Number(scenario.slice('gemini-request-error-'.length)),
                message: 'Fixture provider rejection', data: { token: 'private-provider-token' },
              } });
              const countPath = process.env.PUBLIC_ACP_PROMPT_COUNT_PATH;
              if (countPath) writeFileSync(countPath, String((existsSync(countPath) ? Number(readFileSync(countPath, 'utf8')) : 0) + 1));
            } else if (scenario === 'sidechain-kilo' || scenario === 'sidechain-kilo-legacy') {
              // Kilo v7.8.40 ACP encodes task as think and exposes the child ID on completion.
              const rawInput = { prompt: 'Check the README', description: 'Check the README', subagent_type: 'explore' };
              updateRaw(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'call_kilo123', title: 'Check the README', kind: 'think', status: 'pending', rawInput });
              updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'call_kilo123', title: 'Check the README', kind: 'think', status: 'in_progress', rawInput });
              const rawOutput = scenario === 'sidechain-kilo-legacy'
                ? { output: 'child fallback output\\n\\n<task_metadata>\\nsession_id: provider-child\\n</task_metadata>' }
                : { output: 'child fallback output', metadata: { sessionId: 'provider-child' } };
              updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'call_kilo123', status: 'completed', rawOutput });
              update(sessionId, 'parent output');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.startsWith('sidechain-devin')) {
              const parentId = request.params.sessionId;
              const parentFinishesFirst = scenario === 'sidechain-devin-background';
              for (const agentId of ['devin-child-one', 'devin-child-two']) {
                updateRaw(parentId, { sessionUpdate: 'tool_call_update', toolCallId: agentId,
                  _meta: { 'cognition.ai/subagent_started': { agentId, title: agentId, task: 'Read one line' } } });
                updateRaw(parentId, { sessionUpdate: 'agent_message_chunk',
                  content: { type: 'text', text: 'live ' + agentId },
                  _meta: { 'cognition.ai/subagent_context': { parentAgentId: agentId } } });
              }
              updateRaw(parentId, { sessionUpdate: 'tool_call', title: 'Read README',
                toolCallId: 'devin-read', kind: 'read', status: 'pending', rawInput: { path: 'README.md' },
                _meta: { 'cognition.ai/subagent_context': { parentAgentId: 'devin-child-one' } } });
              updateRaw(parentId, { sessionUpdate: 'tool_call_update', toolCallId: 'devin-read', status: 'completed', rawOutput: 'First line' });
              updateRaw(parentId, { sessionUpdate: 'tool_call', toolCallId: 'foreign', title: 'Uncorrelated note',
                kind: 'other', status: 'in_progress', rawInput: { prompt: 'Not a child' },
                toolMetadata: { nativeSubagent: { kind: 'launch' } } });
              const finishParent = () => {
                update(parentId, 'Devin parent done');
                ok(request.id, { stopReason: 'end_turn' });
              };
              if (parentFinishesFirst) finishParent();
              const complete = setInterval(() => {
                if (!existsSync(join(process.cwd(), 'devin-release'))) return;
                clearInterval(complete);
                if (parentFinishesFirst) {
                  const context = { 'cognition.ai/subagent_context': { parentAgentId: 'devin-child-two' } };
                  updateRaw(parentId, { sessionUpdate: 'agent_message_chunk',
                    content: { type: 'text', text: 'Child still working after parent' }, _meta: context });
                  updateRaw(parentId, { sessionUpdate: 'tool_call', title: 'Read second line', toolCallId: 'devin-read-late',
                    kind: 'read', status: 'pending', rawInput: { path: 'README.md' }, _meta: context });
                  updateRaw(parentId, { sessionUpdate: 'tool_call_update', toolCallId: 'devin-read-late',
                    status: 'completed', rawOutput: 'Second line', _meta: context });
                  updateRaw(parentId, { sessionUpdate: 'tool_call', title: 'Uncorrelated late tool', toolCallId: 'devin-read-foreign',
                    kind: 'read', status: 'pending', rawInput: { path: 'README.md' },
                    _meta: { 'cognition.ai/subagent_context': { parentAgentId: 'unknown-child' } } });
                }
                for (const agentId of ['devin-child-one', 'devin-child-two']) {
                  updateRaw(parentId, { sessionUpdate: 'tool_call_update', toolCallId: agentId,
                    _meta: { 'cognition.ai/subagent_completed': {
                      agentId, success: agentId === 'devin-child-two', summary: agentId === 'devin-child-one' ? 'Stopped' : 'Sibling done',
                    } } });
                }
                if (!parentFinishesFirst) finishParent();
              }, 10);
            } else if (scenario === 'sidechain-droid-task-result') {
              const callId = 'factory-task-one';
              const task = { sessionUpdate: 'tool_call_update', toolCallId: callId, name: 'Task' };
              updateRaw(sessionId, { ...task, sessionUpdate: 'tool_call', title: 'Run marker child', kind: 'other',
                status: 'pending', rawInput: { description: 'Report marker', prompt: 'Report FACTORY_CHILD_RESULT', subagent_type: 'qa-marker' } });
              updateRaw(sessionId, { ...task, _meta: { subagent_session_info: { session_id: 'factory-native-child', message_start_index: 0 } } });
              updateRaw(sessionId, { ...task, status: 'in_progress', rawOutput: { text: 'Child running' } });
              updateRaw(sessionId, { ...task, status: 'completed', content: [] });
              updateRaw(sessionId, { ...task, status: 'completed', rawOutput: { text: 'FACTORY_CHILD_RESULT' },
                content: [{ type: 'content', content: { type: 'text', text: 'FACTORY_CHILD_RESULT' } }] });
              update(sessionId, 'Factory parent finished');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'sidechain-structured-child-observations') {
              const callId = 'delegation-batch';
              updateRaw(sessionId, { sessionUpdate: 'tool_call', toolCallId: callId, title: 'Delegate work', kind: 'other', status: 'pending', rawInput: { delegate: true } });
              updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'completed',
                rawOutput: { children: [{ id: 'alternate', status: 'running' }, { id: 'scout', status: 'running', text: 'scout started' }] } });
              update(sessionId, 'parent finished');
              ok(request.id, { stopReason: 'end_turn' });
              const release = setInterval(() => {
                if (!existsSync(process.env.PUBLIC_ACP_CHILD_REPORT_TRIGGER)) return;
                clearInterval(release);
                updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'unreleased-call', status: 'completed',
                  rawOutput: { children: [{ id: 'foreign', status: 'completed', text: 'foreign child' }] } });
                updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: callId, status: 'completed',
                  rawOutput: { children: [{ id: 'scout', status: 'completed', text: 'scout finished' }, { id: 'alternate', status: 'failed', text: 'alternate failed' }] } });
              }, 10);
            } else if (scenario.startsWith('sidechain-')) {
              updateRaw(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'child-launch', title: scenario.slice('sidechain-'.length), kind: 'other', status: 'in_progress', rawInput: { prompt: 'child work' } });
              updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'child-launch', status: 'completed', rawOutput: { output: 'child fallback output', metadata: { sessionId: 'provider-child' } } });
              update(sessionId, 'parent output');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.startsWith('model-observation-')) {
              send({ jsonrpc: '2.0', method: 'session/update', params: {
                sessionId, update: { sessionUpdate: 'config_option_update', configOptions: [{ id: 'model', name: 'Model', type: 'select', currentValue: 'next', options: [] }] },
              } });
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'retained-native-fork' || scenario === 'retained-qwen-native-fork' || scenario === 'retained-fx-native-fork' || scenario === 'retained-copilot-native-fork' || scenario === 'retained-auggie-native-fork') {
              const child = JSON.parse(readFileSync(join(request.params.cwd ?? process.cwd(), 'native-fork.json'), 'utf8'));
              if (sessionId !== child.id) {
                send({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'Unknown fork child' } });
                continue;
              }
              update(sessionId, child.previousInput);
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'request-transform') {
              const text = request.params.prompt?.find((block) => block?.type === 'text')?.text;
              update(sessionId, typeof text === 'string' ? text : 'missing transformed prompt');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.startsWith('agy-api-key-')) {
              // Observed agy 1.5.18 output: provider refusal as assistant text plus end_turn.
              const failure = '⚠ agent executor error: generating and executing: Error 400, Message: API key not valid. Please pass a valid API key., Status: INVALID_ARGUMENT, Details: [map[reason:API_KEY_INVALID]]';
              userUpdate(sessionId, failure);
              if (scenario === 'agy-api-key-quoted') update(sessionId, 'The diagnostic says: ' + failure);
              else if (scenario === 'agy-api-key-code') update(sessionId, '\u0060\u0060\u0060' + failure + '\u0060\u0060\u0060');
              else if (scenario === 'agy-api-key-user-only') update(sessionId, 'Here is the requested example.');
              else if (scenario === 'agy-api-key-whole') update(sessionId, failure);
              else { update(sessionId, failure.slice(0, 17)); update(sessionId, failure.slice(17)); }
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'terminal-evidence-meta') {
              update(sessionId, 'Quota exceeded');
              ok(request.id, { stopReason: 'refusal', _meta: { 'vendor.example/errorMessage': { code: 14001, cycleEnd: '2026-12-01T00:00:00Z' } } });
            } else if (scenario === 'terminal-refusal-bare') {
              update(sessionId, 'Quota exceeded');
              ok(request.id, { stopReason: 'refusal' });
            } else if (scenario === 'terminal-output-failure') {
              update(sessionId, 'Provider failure');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.startsWith('transient-failure-')) {
              // The Agent answers, then a transient failure ends the prompt; a continuation answers it.
              globalThis.transientPrompts = (globalThis.transientPrompts ?? 0) + 1;
              const text = request.params.prompt?.find((block) => block?.type === 'text')?.text;
              if (globalThis.transientPrompts === 1 || scenario === 'transient-failure-repeated') {
                update(sessionId, 'first part');
                update(sessionId, '\\n⚠ transient\\n');
              } else {
                update(sessionId, '[' + text + ']');
              }
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'terminal-evidence-error') {
              send({ jsonrpc: '2.0', id: request.id, error: { code: -32603, message: 'Internal error',
                data: { 'vendor.example/errorKind': 'quota_exhausted', 'vendor.example/retryAfterSeconds': 120 } } });
            } else if (scenario.startsWith('agy-quota-')) {
              const quota = 'Usage Limit Reached\\n\\nYou have reached your current quota for this period.';
              userUpdate(sessionId, quota);
              if (scenario === 'agy-quota-refused') {
                update(sessionId, 'I cannot help with that request.');
                ok(request.id, { stopReason: 'refusal' });
              } else if (scenario === 'agy-quota-quoted') {
                update(sessionId, 'The diagnostic says: ' + quota);
                ok(request.id, { stopReason: 'end_turn' });
              } else {
                update(sessionId, 'Earlier assistant output.');
                if (scenario === 'agy-quota-chunked') {
                  updateRaw(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'before-quota', title: 'Read file', kind: 'read', status: 'in_progress', rawInput: { path: 'README.md' } });
                  updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'before-quota', status: 'completed', rawOutput: { text: 'contents' } });
                  update(sessionId, quota.slice(0, 15));
                  update(sessionId, quota.slice(15));
                } else update(sessionId, quota);
                ok(request.id, { stopReason: 'end_turn' });
              }
            } else if (scenario === 'kimi-native-reopen') {
              update(sessionId, JSON.stringify({ nativeOpenMethod, retainedPreviousInput, prompt: request.params.prompt }));
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'cursor-terminal-output') {
              const input = request.params.prompt?.find(block => block?.type === 'text')?.text;
              if (input === 'cancelled') {
                delayedPrompt = request.id;
                updateRaw(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } });
              } else {
                if (input === 'text') update(sessionId, 'Cursor reply');
                if (input === 'billing' || input === 'billing-followed-by-text') {
                  update(sessionId, '\\n\\nAdd a payment method to continue');
                  if (input === 'billing-followed-by-text') update(sessionId, ' is the notice shown in the example.');
                }
                if (input === 'tools' || input === 'text') {
                  updateRaw(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'native-read-' + input, title: 'Read file', kind: 'read', status: 'in_progress', rawInput: { path: 'file.txt' } });
                  updateRaw(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'native-read-' + input, status: 'completed', rawOutput: { text: 'tool output' } });
                }
                ok(request.id, { stopReason: input === 'refused' ? 'refusal' : input === 'limited' ? 'max_tokens' : 'end_turn' });
              }
            } else if (scenario === 'retained-conversation' || scenario === 'launch-argv' || scenario.startsWith('bundled-retained-')) {
              const nativeTurn = retainedPromptCount;
              retainedPromptCount += 1;
              const text = JSON.stringify({ turn: retainedPromptCount, previousInput: retainedPreviousInput,
                nativePolicy: process.env.KILO_PERMISSION ? JSON.parse(process.env.KILO_PERMISSION) : undefined });
              if (kimiJournal) {
                const records = [
                  { type: 'turn.prompt', agentId: 'main', turnId: nativeTurn, origin: { kind: 'user' } },
                  { type: 'context.append_loop_event', agentId: 'main', event: { type: 'content.part', turnId: String(nativeTurn), part: { type: 'text', text } } },
                  { type: 'turn.ended', agentId: 'main', turnId: nativeTurn, reason: 'completed' },
                ];
                appendFileSync(join(kimiJournal, 'wire.jsonl'), records.map(record => JSON.stringify(record) + '\\n').join(''));
              }
              update(sessionId, text);
              retainedPreviousInput = request.params.prompt?.find(block => block?.type === 'text')?.text;
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'completed') {
              update(sessionId, 'hello from ACP');
              setTimeout(() => ok(request.id, { stopReason: 'end_turn' }), 100);
            } else if (scenario === 'qwen-rewind') {
              historyPromptCount += 1;
              if (historyPromptCount === 3) update(sessionId, retainedPreviousInput);
              retainedPreviousInput = 'turn ' + historyPromptCount;
              ok(request.id, { stopReason: 'end_turn', _meta: { 'qwen.branchPoint': {
                assistantRecordUuid: 'reply-' + historyPromptCount,
                checkpointUuid: 'checkpoint-' + historyPromptCount,
              } } });
            } else if (scenario === 'history-prompts') {
              historyPromptCount += 1;
              userUpdate(
                sessionId,
                'history prompt ' + historyPromptCount,
                { promptIndex: historyPromptCount === 1 ? 7 : 42 },
              );
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'history-ambiguous') {
              userUpdate(sessionId, 'first coordinate', { promptIndex: 7 });
              userUpdate(sessionId, 'conflicting coordinate', { promptIndex: 42 });
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'media' || scenario === 'media-override') {
              update(sessionId, JSON.stringify({
                prompt: request.params.prompt,
                promptId: request.params._meta?.promptId ?? null,
              }));
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'refused') {
              ok(request.id, { stopReason: 'refusal' });
            } else if (scenario === 'max_tokens' || scenario === 'max_turn_requests') {
              update(sessionId, 'incomplete ACP output');
              ok(request.id, { stopReason: scenario });
            } else if (scenario === 'unknown-stop-reason') {
              ok(request.id, { stopReason: 'future_stop', usage: {
                inputTokens: 17, outputTokens: 7, cacheReadTokens: 5, cacheWriteTokens: 2, reasoningTokens: 3,
              } });
            } else if (scenario === 'prompt-rejected-before-effect' || scenario === 'prompt-connection-rejected' || scenario === 'prompt-long-rejected') {
              send({
                jsonrpc: '2.0',
                id: request.id,
                error: scenario !== 'prompt-rejected-before-effect'
                  ? { code: -32603, message: scenario === 'prompt-long-rejected'
                      ? 'Cannot connect to API ' + 'x'.repeat(9_000)
                      : 'Cannot connect to API Authorization: Bearer private-api-token',
                      data: { service: 'session', errorName: 'APIError', secret: 'private-error-data' } }
                  : { code: -32602, message: 'prompt rejected before effect' },
              });
            } else if (scenario.startsWith('prompt-recovery-')) {
              recoveryPromptCount += 1;
              if (recoveryPromptCount === 1) {
                if (scenario === 'prompt-recovery-refused') {
                  ok(request.id, { stopReason: 'refusal' });
                } else {
                  if (scenario === 'prompt-recovery-after-output') update(sessionId, 'output before provider failure');
                  send({ jsonrpc: '2.0', id: request.id, error: {
                    code: scenario === 'prompt-recovery-before-effect' ? -32602 : -32603,
                    message: 'provider unavailable',
                  } });
                }
              } else {
                // ACP does not require a user-message echo. Stream the entire reply
                // before returning the successor prompt's request-scoped response.
                update(sessionId, 'recovered reply');
                ok(request.id, { stopReason: 'end_turn' });
              }
            } else if (scenario === 'prompt-rejected-after-update') {
              update(sessionId, 'provider output before rejected response');
              send({
                jsonrpc: '2.0',
                id: request.id,
                error: { code: -32603, message: 'prompt response lost after output' },
              });
            } else if (scenario === 'prompt-effect-unobserved') {
              process.exit(17);
            } else if (scenario === 'exit' || scenario === 'exit-zero') {
              ok(request.id, {});
              setTimeout(() => process.exit(scenario === 'exit-zero' ? 0 : 17), 10);
            } else if (
              scenario === 'extension'
              || scenario === 'extension-completion'
              || scenario === 'extension-completion-stranded'
              || scenario === 'extension-completion-delayed-stream'
            ) {
              extensionPrompt = request.id;
              extensionSession = sessionId;
              const submitCompletion = () => send({
                jsonrpc: '2.0',
                id: 'extension-1',
                method: 'acme/echo',
                params: scenario === 'extension-completion'
                  || scenario === 'extension-completion-stranded'
                  || scenario === 'extension-completion-delayed-stream'
                  ? {
                      providerSessionId: sessionId,
                      promptId: request.params._meta?.promptId ?? null,
                  }
                  : { value: 'hello extension' },
              });
              if (scenario === 'extension-completion-delayed-stream') {
                updateRaw(sessionId, {
                  sessionUpdate: 'agent_thought_chunk',
                  content: { type: 'text', text: 'checking' },
                });
                setTimeout(() => {
                  update(sessionId, 'assistant before prompt response');
                  updateRaw(sessionId, {
                    sessionUpdate: 'tool_call',
                    toolCallId: 'pre-response-tool',
                    title: 'Read file',
                    kind: 'read',
                    status: 'in_progress',
                    rawInput: { path: '/workspace/README.md' },
                  });
                  updateRaw(sessionId, {
                    sessionUpdate: 'tool_call_update',
                    toolCallId: 'pre-response-tool',
                    kind: 'read',
                    status: 'completed',
                    rawOutput: { text: 'contents' },
                  });
                  update(sessionId, 'assistant after tool');
                  submitCompletion();
                }, 60);
              } else {
                submitCompletion();
              }
            } else if (scenario === 'cancel-successor') {
              cancelSuccessorPromptCount += 1;
              update(sessionId, cancelSuccessorPromptCount === 1 ? 'first turn active' : 'successor active');
              if (cancelSuccessorPromptCount === 1) {
                cancelledPrompt = request.id;
                extensionPrompt = request.id;
                extensionSession = sessionId;
                send({
                  jsonrpc: '2.0',
                  id: 'extension-1',
                  method: 'acme/echo',
                  params: {
                    providerSessionId: sessionId,
                    promptId: request.params._meta?.promptId ?? null,
                  },
                });
              } else {
                successorPrompt = request.id;
                if (cancelledPrompt !== null) {
                  ok(cancelledPrompt, { stopReason: 'end_turn', _meta: {
                    usage: { inputTokens: 22040, outputTokens: 41, totalTokens: 22081 },
                  } });
                  cancelledPrompt = null;
                  send({
                    jsonrpc: '2.0',
                    id: 'extension-2',
                    method: 'acme/old_response_released',
                    params: {},
                  });
                }
              }
            } else if (scenario.startsWith('declared-steer')) {
              if (!request.params._meta?.acme?.steer) {
                if (delayedPrompt !== null) {
                  update(sessionId, 'missing steer opt-in');
                  ok(request.id, { stopReason: 'end_turn' });
                  continue;
                }
                delayedPrompt = request.id;
                update(sessionId, 'primary active');
                continue;
              }
              if (scenario !== 'declared-steer-dropped') {
                updateRaw(sessionId, {
                  sessionUpdate: 'user_message_chunk', messageId: 'steer-echo',
                  content: { type: 'text', text: request.params.prompt[0].text },
                  _meta: { acme: { steering: { requestId: request.id } } },
                });
                update(sessionId, 'steered');
              }
              ok(delayedPrompt, { stopReason: 'end_turn' });
              delayedPrompt = null;
              ok(request.id, { stopReason: 'end_turn', _meta: { acme: {
                steering: scenario === 'declared-steer-dropped' ? 'dropped' : 'absorbed',
              } } });
            } else if (scenario === 'late-invalid-steer' || scenario === 'refused-steer'
              || scenario === 'empty-steer' || scenario === 'renewed-idle-after-steer' || scenario === 'unknown-stop-steer') {
              if (delayedPrompt === null) {
                delayedPrompt = request.id;
                update(sessionId, 'primary active');
                continue;
              }
              if (scenario === 'late-invalid-steer') {
                ok(delayedPrompt, { stopReason: 'end_turn' });
                setTimeout(() => send({ jsonrpc: '2.0', id: request.id, error: {
                  code: -32602, message: 'invalid steer',
                } }), 50);
                continue;
              }
              if (scenario === 'renewed-idle-after-steer') {
                ok(delayedPrompt, {});
                update(sessionId, 'initial idle output');
                setTimeout(() => {
                  update(sessionId, 'fresh output');
                  ok(request.id, {});
                  setTimeout(() => update(sessionId, 'output during the renewed quiet period'), 40);
                }, 180);
                continue;
              }
              if (scenario === 'empty-steer') {
                ok(delayedPrompt, {});
                update(sessionId, 'primary output before idle');
                setTimeout(() => ok(request.id, {}), 250);
                continue;
              }
              ok(request.id, { stopReason: scenario === 'unknown-stop-steer' ? 'unknown_stop' : 'refusal' });
              setTimeout(() => {
                update(sessionId, 'primary still active');
                ok(delayedPrompt, { stopReason: 'end_turn' });
              }, 50);
            } else if (scenario === 'invalid-steers-then-permission') {
              if (delayedPrompt === null) {
                delayedPrompt = request.id;
                update(sessionId, 'primary active');
                continue;
              }
              if (permissionPrompt === null) {
                permissionPrompt = request.id;
                continue;
              }
              for (const id of [permissionPrompt, request.id]) {
                send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'invalid steer' } });
              }
              permissionPrompt = null;
            } else if (scenario === 'permission-after-steer') {
              permissionAfterSteerPromptCount += 1;
              if (permissionAfterSteerPromptCount === 1) {
                delayedPrompt = request.id;
                continue;
              }
              permissionPrompt = request.id;
              permissionSession = sessionId;
              send({
                jsonrpc: '2.0',
                id: 'permission-1',
                method: 'session/request_permission',
                params: {
                  sessionId,
                  toolCall: {
                    toolCallId: 'tool-call-after-steer',
                    kind: 'execute',
                    toolName: 'Bash',
                    rawInput: { command: 'pwd' },
                  },
                  options: [
                    { optionId: 'allow-once', kind: 'allow_once', name: 'Allow once' },
                    { optionId: 'allow-session', kind: 'allow_always', name: 'Allow for session' },
                    { optionId: 'reject-once', kind: 'reject_once', name: 'Deny' },
                  ],
                },
              });
            } else if (scenario === 'structured-steer') {
              permissionAfterSteerPromptCount += 1;
              if (permissionAfterSteerPromptCount === 1) {
                delayedPrompt = request.id;
                continue;
              }
              update(sessionId, JSON.stringify(request.params.prompt));
              ok(request.id, { stopReason: 'end_turn' });
              setTimeout(() => {
                update(sessionId, 'primary output after the steer answered');
                ok(delayedPrompt, { stopReason: 'cancelled' });
              }, 50);
            } else if (scenario === 'runtime-observations') {
              updateRaw(sessionId, {
                sessionUpdate: 'agent_thought_chunk',
                content: { type: 'text', text: 'reasoning trace' },
              });
              updateRaw(sessionId, {
                sessionUpdate: 'usage_update',
                used: 21,
                size: 200000,
              });
              update(sessionId, 'final answer');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'provider-steer') {
              steeringPromptCount += 1;
              if (steeringPromptCount === 1) {
                delayedPrompt = request.id;
                update(sessionId, 'primary active');
                continue;
              }
              update(sessionId, 'wrong concurrent session prompt');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.endsWith('-plan-review')) {
              permissionPrompt = request.id;
              permissionSession = sessionId;
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: {
                sessionUpdate: 'tool_call', toolCallId: 'review', title: 'ExitPlanMode',
                kind: 'other', status: 'in_progress', rawInput: {},
              } } });
              send({ jsonrpc: '2.0', id: 'permission-1', method: 'session/request_permission', params: {
                sessionId,
                toolCall: scenario === 'codebuddy-plan-review'
                  ? { toolCallId: 'review', rawInput: {}, _meta: {
                    'codebuddy.ai/toolName': 'ExitPlanMode', 'codebuddy.ai/plan': ${JSON.stringify(PLAN_REVIEW_BODY)},
                  } }
                  : { toolCallId: 'review', title: 'ExitPlanMode', content: [
                    { type: 'content', content: { type: 'text', text: ${JSON.stringify(PLAN_REVIEW_BODY)} } },
                    { type: 'content', content: { type: 'text', text: 'Requesting approval to review the plan' } },
                  ] },
                options: scenario === 'codebuddy-plan-review'
                  ? ${JSON.stringify(CODEBUDDY_PLAN_REVIEW_OPTIONS)} : ${JSON.stringify(KIMI_PLAN_REVIEW_OPTIONS)},
              } });
            } else if (scenario === 'permission' || scenario === 'retained-run-permission') {
              permissionPrompt = request.id;
              permissionSession = sessionId;
              if (scenario === 'retained-run-permission') {
                retainedPromptCount += 1;
                appendFileSync(process.env.PUBLIC_ACP_MEDIA_PATH, request.params.prompt[0].text + '\\n');
              }
              send({
                jsonrpc: '2.0',
                id: scenario === 'retained-run-permission' ? 'retained-permission-' + retainedPromptCount : 'permission-1',
                method: 'session/request_permission',
                params: {
                  sessionId,
                  toolCall: scenario === 'retained-run-permission' ? {
                    toolCallId: 'permission-' + retainedPromptCount,
                    ...JSON.parse(process.env.PUBLIC_ACP_RUN_TOOL),
                  } : {
                    toolCallId: 'tool-call-1',
                    kind: 'execute',
                    toolName: 'Bash',
                    rawInput: { command: 'pwd' },
                  },
                  options: [
                    { optionId: 'allow-once', kind: 'allow_once', name: 'Allow once' },
                    { optionId: 'allow-session', kind: 'allow_always', name: 'Allow for session' },
                    { optionId: 'reject-once', kind: 'reject_once', name: 'Deny' },
                  ],
                },
              });
            } else if (scenario === 'cancel-before-ack') {
              delayedPrompt = request.id;
            } else if (scenario === 'fx-recovery-before-ack') {
              delayedPrompt = request.id;
              for (const [updateSessionId, attempt] of [['foreign-session', 99], [sessionId, 1]]) {
                send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: updateSessionId,
                  update: { sessionUpdate: 'session_info_update', _meta: { fx: { modelResponseRecovery: {
                    state: 'waiting', attempt, cause: 'rate_limited',
                  } } } } } });
              }
            } else if (scenario === 'vb4') {
              update(sessionId, JSON.stringify({
                auth: process.env.AUGMENT_SESSION_AUTH || null,
                keep: process.env.KEEP_ME || null,
                dropped: process.env.DROP_ME || null,
                mcpServers: openedMcpServers,
                selectedModel,
              }));
              send({
                jsonrpc: '2.0',
                method: 'session/update',
                params: {
                  sessionId,
                  update: {
                    sessionUpdate: 'tool_call',
                    toolCallId: 'index-workspace-1',
                    title: 'Unknown tool',
                    kind: 'other',
                    rawInput: { locations: ['/workspace'] },
                  },
                },
              });
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'mode-publication') {
              updateRaw(sessionId, { sessionUpdate: 'current_mode_update', currentModeId: 'yolo' });
              update(sessionId, JSON.stringify({ selectedMode }));
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario.startsWith('kimi-workflow-')) {
              update(sessionId, JSON.stringify({ selectedMode }));
              if (selectedMode === 'plan') {
                selectedMode = 'default';
                updateRaw(sessionId, { sessionUpdate: 'current_mode_update', currentModeId: 'default' });
              }
              ok(request.id, { stopReason: 'end_turn' });
            } else if (
              scenario.startsWith('configuration-update')
              || scenario === 'projected-config-models'
            ) {
              update(sessionId, JSON.stringify({ selectedMode, selectedModel, selectedOptions }));
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'grok-native-controls') {
              update(sessionId, selectedOptions.reasoning_effort ?? 'high');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'auth' || scenario === 'auth-dynamic') {
              update(sessionId, JSON.stringify({ lifecycleMethods, initializeMetadata, newSessionMetadata }));
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'captured-standard-tool-name') {
              for (const raw of capturedStandardToolUpdates) updateRaw(sessionId, raw);
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'plugin-session-updates' || scenario === 'fx-session-updates') {
              // Generic plugin codec contract; native vectors and provenance
              // belong to the plugin's own source tests.
              for (const recovery of [
                { state: 'active', kind: 'retry', attempt: 2, delaySeconds: 3, cause: 'rate_limit' },
                { state: 'paused', kind: 'terminal_provider_error', requiredAction: 'retry' },
                { state: 'recovered', kind: 'retry' },
                { state: 'failed', kind: 'terminal_provider_error' },
                null,
              ]) send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId,
                update: { sessionUpdate: 'session_info_update', _meta: scenario === 'fx-session-updates'
                  ? { fx: { modelResponseRecovery: recovery } } : { example: { recovery } } } } });
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId,
                update: { sessionUpdate: 'tool_call', toolCallId: 'opaque-call',
                  title: 'search', kind: 'other', status: 'pending', rawInput: {} } } });
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId,
                update: { sessionUpdate: 'tool_call_update', toolCallId: 'opaque-call', status: 'completed', rawOutput: 'found' } } });
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId,
                update: { sessionUpdate: 'tool_call_update', toolCallId: 'opaque-call', name: 'lookup',
                  _meta: { example: { toolCall: { internal: false, mcp: { server: 'docs', tool: 'lookup' } } } } } } });
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'ohmypi-retry-notifications' || scenario === 'ohmypi-retry-before-ack') {
              for (const [method, params] of [
                ['_omp/retry/start', { sessionId: 'foreign-session', attempt: 10, delayMs: 2000, maxAttempts: 10 }],
                ['_omp/retry/start', { sessionId, attempt: 0, delayMs: 2000, maxAttempts: 3 }],
                ['_omp/retry/start', { sessionId, attempt: 2, delayMs: 2000, maxAttempts: 3,
                  errorMessage: 'synthetic native diagnostic' }],
              ]) send({ jsonrpc: '2.0', method, params });
              if (scenario === 'ohmypi-retry-before-ack') {
                delayedPrompt = request.id;
                continue;
              }
              send({ jsonrpc: '2.0', method: '_omp/retry/end', params: { sessionId, attempt: 2, success: true } });
              update(sessionId, 'OK');
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'tool-hooks') {
              send({
                jsonrpc: '2.0',
                method: 'session/update',
                params: {
                  sessionId,
                  update: {
                    sessionUpdate: 'tool_call',
                    toolCallId: 'cursor-tool-1',
                    title: 'Unknown tool',
                    kind: 'other',
                    status: 'in_progress',
                    content: [{ type: 'diff', path: '/workspace/file.ts', oldText: 'dirty-old', newText: 'dirty-new' }],
                  },
                },
              });
              send({
                jsonrpc: '2.0',
                method: 'session/update',
                params: {
                  sessionId,
                  update: {
                    sessionUpdate: 'tool_call_update',
                    toolCallId: 'cursor-tool-1',
                    kind: 'other',
                    status: 'completed',
                    content: [{ type: 'diff', path: '/workspace/file.ts', oldText: 'dirty-old', newText: 'dirty-new' }],
                  },
                },
              });
              ok(request.id, { stopReason: 'end_turn' });
            } else if (scenario === 'generated-media' || scenario === 'generated-media-stale') {
              const terminalUpdate = {
                jsonrpc: '2.0',
                method: 'session/update',
                params: {
                  sessionId,
                  update: {
                    sessionUpdate: 'tool_call_update',
                    toolCallId: 'generated-image-1',
                    kind: 'image',
                    status: 'completed',
                    rawOutput: {
                      type: 'ImageGen',
                      path: process.env.PUBLIC_ACP_MEDIA_PATH,
                      filename: 'generated.png',
                      session_folder: 'generated',
                    },
                  },
                },
              };
              if (scenario === 'generated-media-stale') {
                update(sessionId, 'generation started');
                setTimeout(() => {
                  send(terminalUpdate);
                  ok(request.id, { stopReason: 'end_turn' });
                }, 100);
              } else {
                send(terminalUpdate);
                send(terminalUpdate);
                ok(request.id, { stopReason: 'end_turn' });
              }
            } else if (scenario.startsWith('history-fork')) {
              if (
                !historyLoadedOnThisConnection
                || sessionId !== 'provider-history-forked'
              ) {
                send({
                  jsonrpc: '2.0',
                  id: request.id,
                  error: {
                    code: -32000,
                    message: 'history fork successor prompt reached an unloaded provider session',
                  },
                });
                continue;
              }
              update(sessionId, 'history fork successor complete');
              ok(request.id, { stopReason: 'end_turn' });
            } else {
              ok(request.id, {});
            }
          } else if (request.method === 'acme/malformed_publication') {
            ok(request.id, {});
            updateRaw(request.params.sessionId, {
              sessionUpdate: 'tool_call',
              toolCallId: 'x'.repeat(${AGENT_SESSION_RUNTIME_LIMITS_CANDIDATE_V1.providerIdMaxCodeUnits + 1}),
              title: 'Read', kind: 'read', status: 'in_progress', rawInput: { path: 'file.ts' },
            });
          } else if (request.method === 'acme/probe_permission') {
            permissionPrompt = request.id;
            permissionSession = request.params.sessionId;
            send({ jsonrpc: '2.0', id: 'permission-1', method: 'session/request_permission', params: {
              sessionId: permissionSession,
              toolCall: { toolCallId: 'ongoing-turn-tool', kind: 'execute', toolName: 'Bash', rawInput: { command: 'pwd' } },
              options: [{ optionId: 'allow-once', kind: 'allow_once', name: 'Allow once' }],
            } });
          } else if (request.method === 'acme/steer') {
            if (request.params.content) update(request.params.sessionId, JSON.stringify(request.params.content));
            update(
              request.params.sessionId,
              'interjected=' + request.params.text + ';id=' + request.params.inputId,
            );
            ok(request.id, { status: 'injected' });
            if (delayedPrompt !== null) {
              ok(delayedPrompt, { stopReason: 'end_turn' });
              delayedPrompt = null;
            }
          } else if (request.method === 'session/cancel') {
            if (delayedPrompt !== null) {
              ok(delayedPrompt, { stopReason: 'cancelled' });
              delayedPrompt = null;
            }
            if (request.id !== undefined) ok(request.id, {});
          } else if (request.id !== undefined) {
            ok(request.id, {});
          }
        }
      });
      }
    `,
  });
}

function createFixture(
  dir: string,
  scenario: string,
): Readonly<{
  dependencies: PublicAcpComposerDependencies;
  options: Readonly<{
    transport: Extract<AgentAcpRuntimeOptions['transport'], { kind: 'stdio' }>;
  }>;
  resolve: Mock;
  requestInteraction: ReturnType<typeof createApprovalRequestMock>;
  registerMediaSourceRoot: Mock;
  publishGeneratedMedia: Mock;
  disposeMediaSourceRoot: Mock;
  setCurrent(value: boolean): void;
  readModes(): ReturnType<ReturnType<typeof createNativeAgentSessionPublications>['modesSource']['read']>;
  readModels(): ReturnType<Parameters<PublicAcpComposerDependencies['models']['bind']>[0]['read']>;
  readModelPublications(): ReadonlyArray<
    ReturnType<Parameters<PublicAcpComposerDependencies['models']['bind']>[0]['read']>
  >;
}> {
  const scriptPath = writePublicComposerAgent(dir);
  const mediaPath = path.join(dir, 'generated', 'generated.png');
  const resolve = vi.fn(async () => ({
    toolId: 'fixture-acp',
    launch: {
      kind: 'binary',
      executablePath: process.execPath,
      args: [scriptPath],
      env: {
        PUBLIC_ACP_SCENARIO: scenario,
        PUBLIC_ACP_MEDIA_PATH: mediaPath,
      },
    },
  }));
  const requestInteraction = createApprovalRequestMock();
  let current = true;
  const signal = new AbortController().signal;
  const publications = createNativeAgentSessionPublications({
    agentId: 'acme-agent', session: null, signal, isCurrent: () => current, supportsInFlightSteer: false,
  });
  const publishGeneratedMedia = vi.fn(async () => ({ status: 'published' as const }));
  const disposeMediaSourceRoot = vi.fn();
  const registerMediaSourceRoot = vi.fn(async () => Object.freeze({
    publishGenerated: publishGeneratedMedia,
    dispose: disposeMediaSourceRoot,
  }));
  let publishedModels: ReturnType<Parameters<PublicAcpComposerDependencies['models']['bind']>[0]['read']> = {
    models: null,
  };
  const modelPublications: Array<typeof publishedModels> = [];
  return {
    resolve,
    requestInteraction,
    registerMediaSourceRoot,
    publishGeneratedMedia,
    disposeMediaSourceRoot,
    setCurrent: (value) => { current = value; },
    readModes: () => publications.modesSource.read(),
    readModels: () => publishedModels,
    readModelPublications: () => modelPublications,
    dependencies: {
      pluginId: 'acme.plugin',
      agentId: 'acme-agent',
      signal,
      isCurrent: () => current,
      modes: publications.services.modes,
      systemTools: { resolve },
      interactions: new TestInteractions((request, options) => {
        if (request.kind !== 'approval') throw new Error(`Unexpected ${request.kind} interaction`);
        return requestInteraction(request, options);
      }),
      media: Object.freeze({ registerSourceRoot: registerMediaSourceRoot }),
      models: Object.freeze({
        bind(source) {
          const apply = (snapshot: typeof publishedModels) => {
            publishedModels = snapshot;
            modelPublications.push(snapshot);
          };
          apply(source.read());
          const subscription = source.subscribe(apply);
          return Object.freeze({ dispose: () => subscription.dispose() });
        },
      }),
    },
    options: {
      transport: {
        kind: 'stdio',
        executable: { kind: 'systemTool', id: 'fixture-acp' },
        timeouts: { initializeMs: 2_000, idleMs: 20 },
      },
    },
  };
}

async function collectUntil(
  events: AgentSessionRuntimeEvent[],
  kind: AgentSessionRuntimeEvent['kind'],
): Promise<void> {
  await waitForCondition(
    () => events.some((event) => event.kind === kind),
    { timeoutMs: 5_000, intervalMs: 10, label: `public ACP event ${kind}` },
  );
}

function createHistoryDefinition(): AgentAcpRuntimeDefinition {
  const readPromptIndex = (value: unknown): number | null => (
    Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : null
  );
  const readCheckpoint = (value: unknown): number | null => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const checkpoint = value as Readonly<Record<string, unknown>>;
    return checkpoint.kind === 'grok_prompt_index'
      ? readPromptIndex(checkpoint.promptIndex)
      : null;
  };
  return {
    mcp: { policy: 'drop' },
    history: {
      projectUserMessageProviderCheckpoint(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
        const meta = (input as Readonly<Record<string, unknown>>)._meta;
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
        const promptIndex = readPromptIndex((meta as Readonly<Record<string, unknown>>).promptIndex);
        return promptIndex === null
          ? null
          : { kind: 'grok_prompt_index', promptIndex };
      },
      fork: {
        methods: ['x.ai/session/fork', '_x.ai/session/fork'],
        buildParams({
          sourceProviderSessionId,
          sourceCwd,
          newCwd,
          providerCheckpoint,
        }) {
          const promptIndex = providerCheckpoint === undefined
            ? null
            : readCheckpoint(providerCheckpoint);
          if (providerCheckpoint !== undefined && promptIndex === null) {
            throw new Error('exact history fork requires a provider checkpoint');
          }
          return {
            sourceSessionId: sourceProviderSessionId,
            sourceCwd,
            newCwd,
            ...(promptIndex === null ? {} : { targetPromptIndex: promptIndex }),
          };
        },
        readProviderSessionId(response) {
          if (!response || typeof response !== 'object' || Array.isArray(response)) return null;
          const value = (response as Readonly<Record<string, unknown>>).newSessionId;
          return typeof value === 'string' ? value : null;
        },
      },
      createConversationRollback(session) {
        return {
          async rollback(request, options) {
            const target = request.affectedTurns.find((turn) => turn.turnId === request.target.turnId);
            const promptIndex = readCheckpoint(target?.providerCheckpoint);
            if (promptIndex === null || session.getProviderSessionId() !== request.providerSessionId) {
              return {
                status: 'rejected',
                retryable: false,
                diagnostic: { code: 'history_checkpoint_unavailable', severity: 'error' },
              };
            }
            await session.requestExtension(['x.ai/rewind/execute'], {
              sessionId: request.providerSessionId,
              targetPromptIndex: promptIndex,
              mode: 'conversation_only',
            }, { signal: options?.signal });
            return { status: 'applied' };
          },
          async reconcile() {
            return {
              status: 'outcomeUnknown',
              diagnostic: { code: 'history_reconciliation_unavailable', severity: 'error' },
            };
          },
        };
      },
    },
  };
}

describe('createPublicAcpSession', () => {
  it.skipIf(process.platform !== 'linux').each(['create', 'resume', 'executionRun'] as const)(
    'refuses a missing Oh My Pi provider extension before starting the real %s ACP launch', async kind => {
      await withTempDir('omp-member-provider-', async dir => {
        const fixture = createFixture(dir, 'default');
        const resolved = await fixture.resolve();
        fixture.resolve.mockResolvedValue({ ...resolved, toolId: 'ohmypi-cli' });
        const mcp = await prepareSessionMcpLocalTransport({ agentUid: process.getuid!(), runtimeRoot: dir });
        const controller = new AbortController();
        const exec = createStablePluginExecService({ signal: controller.signal, isOccurrenceCurrent: () => true,
          resolveExecutable: async () => ({ command: process.execPath }), resolvePath: async () => dir,
          requesterIdentity: { kind: 'isolated', separationRequired: false, requester: {
            serverId: 'home', accountId: 'owner', machineId: 'team-machine', installationId: 'installation' } },
          agentIsolation: { read: () => ({ enabled: true,
            status: { kind: 'effective', platform: 'linux', agentUser: 'happier-agent' }, workspaceRoots: [dir],
            localTransport: { agentUid: 2402, agentGid: 2402 },
            launch: { managedHappierBinaryPath: '/nonexistent/happier', runtimeHome: path.join(dir, 'native-runtime'),
              selectedEnvironmentKeys: [], selectedMaterials: [], sessionMcpContext: mcp.localContext } }) },
        });
        const dependencies = { ...fixture.dependencies, exec };
        const connectedAccounts = { getBinding: async () => null, materialize: async () => { throw new Error('No selected account'); },
          watch: (_purpose: unknown, listener: (event: { kind: 'resync'; authorityChanged: boolean }) => void) => {
            queueMicrotask(() => listener({ kind: 'resync', authorityChanged: false })); return { dispose() {} };
          } };
        // Connected Account observation and the executable resolver are system boundaries.
        // The actual OMP factory, ACP composer and native finalizer remain real.
        const context = { signal: controller.signal, services: { connectedAccounts }, protocols: { acp: {
          open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) => createPublicAcpSession(request, options, dependencies),
          openExecutionRunConversationV1: (request: AgentExecutionRunOpenRequest, options: AgentAcpRuntimeOptions) => createPublicAcpExecutionRunConversation(request, options, dependencies),
        } } } as unknown as AgentSessionRuntimeContext & AgentExecutionRunRuntimeContextV1;
        const runtime = await createOhMyPiAgentRuntime({ plugin: { id: 'happier.agent.ohmypi', version: '0.0.0' },
          agent: { id: 'ohmypi' }, signal: controller.signal });
        const providerBinding = { connectionId: 'gateway', upstream: { protocol: 'openai-responses',
          normalizedUrl: 'http://127.0.0.1:7777/v1', credential: 'apiKey' as const },
          model: { id: 'selected-model', name: 'Selected' }, materialization: { v: 1 as const, kind: 'configFile' as const,
            rootPath: dir, relativePaths: ['provider.mjs'] } };
        // `provider.mjs` is declared but never written: a readable one is copied into the isolated launch.
        try {
          if (!runtime.sessions) throw new Error('ACP runtime has no Session surface');
          const opening = kind === 'executionRun'
            ? runtime.sessions.open({ kind: 'create', runId: 'member-run', cwd: dir,
              profile: { pluginId: 'happier.agent.ohmypi', localId: 'default' }, input: { text: 'Run once' }, providerBinding }, context)
            : runtime.sessions.open({ ...(kind === 'resume' ? { kind: 'resume', providerSessionId: 'native' } as const : { kind: 'create' } as const),
              sessionId: 'member-session', cwd: dir, providerBinding }, context);
          await expect(opening).rejects.toMatchObject({ code: 'agent_launch_required_file_unavailable' });
        } finally { controller.abort(); await mcp.retire(); }
      });
    });

  it('preserves the captured standard tool name across sparse updates in public events', async () => {
    await withTempDir('happier-public-acp-standard-tool-', async dir => {
      const fixture = createFixture(dir, 'captured-standard-tool-name');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'standard-tool', cwd: dir },
        fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['input'], input: { text: 'probe' }, delivery: { kind: 'newTurn', turnId: 'turn' } });
        await collectUntil(events, 'turn-complete');
        expect(events.filter(event => event.kind === 'tool-call').at(-1)).toMatchObject({
          toolName: 'write_file', input: { path: 'probe-ok.txt', content: 'ok', _acp: { name: 'write_file' } },
        });
        expect(events.filter(event => event.kind === 'tool-result')).toMatchObject([{ toolCallId: '<T1>' }]);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });
  it('projects plugin ACP update diagnostics and MCP identity without changing turn lifecycle', async () => {
    await withTempDir('happier-public-acp-plugin-updates-', async dir => {
      const fixture = createFixture(dir, 'plugin-session-updates');
      const diagnostics: unknown[] = [];
      const definition = {
        mcp: { policy: 'drop' as const },
        sessionUpdates: {
          project(update: JsonValue) {
            if (!update || typeof update !== 'object' || Array.isArray(update)) return null;
            const input = update as Readonly<Record<string, JsonValue>>;
            const meta = input._meta;
            if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
            const native = (meta as Readonly<Record<string, JsonValue>>).example;
            if (!native || typeof native !== 'object' || Array.isArray(native)) return null;
            const extension = native as Readonly<Record<string, JsonValue>>;
            if (input.sessionUpdate === 'session_info_update') {
              return { diagnostic: { code: 'provider_recovery', severity: 'info' as const,
                message: 'Provider recovery', details: extension.recovery ?? null } };
            }
            return { toolMetadata: { internal: false, mcp: { server: 'docs', tool: 'lookup' } } };
          },
        },
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'plugin-updates', cwd: dir },
        { ...fixture.options, definition }, { ...fixture.dependencies,
          transcripts: { async publishSessionEvent(event: unknown) { diagnostics.push(event); return { status: 'custodied' as const }; } } });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['plugin-input'], input: { text: 'probe' }, delivery: { kind: 'newTurn', turnId: 'plugin-turn' } });
        await collectUntil(events, 'turn-complete');
        await session.drainPendingPublications();
        expect(diagnostics).toHaveLength(5);
        expect(diagnostics[0]).toMatchObject({ type: 'message', diagnostic: { details: { state: 'active', attempt: 2, delaySeconds: 3 } } });
        expect(events.filter(event => event.kind === 'tool-call').at(-1)).toMatchObject({ toolName: 'mcp__docs__lookup', input: { _acp: { mcp: { server: 'docs', tool: 'lookup' }, internal: false } } });
        const results = events.filter(event => event.kind === 'tool-result');
        expect(results).toHaveLength(2);
        expect(new Set(results.map(event => event.toolCallId)).size).toBe(1);
        expect(events.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
        expect(events.filter(event => event.kind === 'turn-failed')).toEqual([]);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });
  it('projects FX native recovery through the real ACP transport after turn admission', async () => {
    await withTempDir('happier-public-acp-fx-retry-', async dir => {
      const fixture = createFixture(dir, 'fx-session-updates');
      const diagnostics: unknown[] = [];
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'fx-retry', cwd: dir },
        { ...fixture.options, definition: { mcp: { policy: 'drop' }, sessionUpdates: FX_SESSION_UPDATES } },
        { ...fixture.dependencies, transcripts: { async publishSessionEvent(event: unknown) {
          diagnostics.push(event); return { status: 'custodied' as const };
        } } });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(AgentSessionRuntimeEventSchema.parse(event)); });
      try {
        await session.drainPendingPublications();
        expect(diagnostics).toContainEqual(expect.objectContaining({
          diagnostic: expect.objectContaining({ details: expect.objectContaining({ attempt: 99 }) }),
        }));
        expect(events.filter(event => event.kind === 'turn-progress')).toEqual([]);
        await session.send({ inputIds: ['fx-input'], input: { text: 'probe' },
          delivery: { kind: 'newTurn', turnId: 'fx-turn' } });
        await collectUntil(events, 'turn-complete');
        expect(events.filter(event => event.kind === 'turn-progress')
          .map(event => ({ turnId: event.turnId, retry: event.retry ?? null }))).toEqual([
          { turnId: 'fx-turn', retry: { attempt: 2, reason: 'rate_limited' } },
          { turnId: 'fx-turn', retry: null },
          { turnId: 'fx-turn', retry: null },
        ]);
        expect(events.findIndex(event => event.kind === 'turn-start'))
          .toBeLessThan(events.findIndex(event => event.kind === 'turn-progress'));
        expect(events.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
        expect(events.filter(event => event.kind === 'turn-failed' || event.kind === 'turn-cancelled')).toEqual([]);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('starts an FX turn from its first live recovery update and settles it when stopped', async () => {
    await withTempDir('happier-public-acp-fx-pending-recovery-', async dir => {
      const fixture = createFixture(dir, 'fx-recovery-before-ack');
      const diagnostics: unknown[] = [];
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'fx-retry', cwd: dir },
        { ...fixture.options, definition: { mcp: { policy: 'drop' }, sessionUpdates: FX_SESSION_UPDATES } },
        { ...fixture.dependencies, transcripts: { async publishSessionEvent(event: unknown) {
          diagnostics.push(event); return { status: 'custodied' as const };
        } } });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(AgentSessionRuntimeEventSchema.parse(event)); });
      try {
        await session.send({ inputIds: ['fx-input'], input: { text: 'probe' },
          delivery: { kind: 'newTurn', turnId: 'fx-turn' } });
        await waitForCondition(() => diagnostics.some(event => expect.objectContaining({
          diagnostic: expect.objectContaining({ code: 'provider_retry', details: expect.objectContaining({ attempt: 1 }) }),
        }).asymmetricMatch(event)), { timeoutMs: 5_000, intervalMs: 10, label: 'native FX recovery diagnostic' });
        await collectUntil(events, 'turn-progress');
        expect(events.filter(event => event.kind === 'input-accepted' || event.kind.startsWith('turn-'))).toEqual([
          expect.objectContaining({ kind: 'input-accepted', inputIds: ['fx-input'] }),
          expect.objectContaining({ kind: 'turn-start', turnId: 'fx-turn' }),
          expect.objectContaining({ kind: 'turn-progress', turnId: 'fx-turn', retry: { attempt: 1, reason: 'rate_limited' } }),
        ]);
        await expect(session.cancel?.({ turnId: 'fx-turn', reason: 'user' }))
          .resolves.toEqual({ status: 'requested', turnId: 'fx-turn' });
        await collectUntil(events, 'turn-cancelled');
        expect(events.filter(event => event.kind === 'turn-cancelled' || event.kind === 'turn-complete' || event.kind === 'turn-failed'))
          .toEqual([expect.objectContaining({ kind: 'turn-cancelled', turnId: 'fx-turn', cause: 'user' })]);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it.each(['ohmypi-retry-notifications', 'ohmypi-retry-before-ack'] as const)(
    'projects Oh My Pi retry notices for the active ACP Session without exposing native diagnostics (%s)', async scenario => {
    await withTempDir('happier-public-acp-ohmypi-retry-', async dir => {
      const fixture = createFixture(dir, scenario);
      const { signal } = fixture.dependencies;
      const pluginId = OH_MY_PI_PLUGIN_MANIFEST.id;
      const sessionId = 'ohmypi-retry';
      const agent = PluginAgentContributionV2Schema.parse(OH_MY_PI_PLUGIN_MANIFEST.contributes.agents?.[0]);
      const runtime = await createOhMyPiAgentRuntime({ plugin: { id: pluginId, version: '0.0.0' },
        agent: { id: agent.id }, signal });
      const services = createUnavailablePluginServices();
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        services: { ...services, connectedAccounts: { ...services.connectedAccounts,
          getBinding: async () => null,
          watch(_purpose, listener) {
            queueMicrotask(() => listener({ kind: 'resync', authorityChanged: false }));
            return { dispose() {} };
          },
        } },
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, { ...options, transport: fixture.options.transport },
            { ...fixture.dependencies, agentId: agent.id, pluginId }),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, fixture.dependencies),
        } },
      });
      try {
        const session = await runtime.sessions!.open({ kind: 'create', sessionId, cwd: dir }, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => { events.push(AgentSessionRuntimeEventSchema.parse(event)); });
        try {
          await session.send({ inputIds: ['retry-input'], input: { text: 'probe' },
            delivery: { kind: 'newTurn', turnId: 'retry-turn' } });
          if (scenario === 'ohmypi-retry-before-ack') {
            await collectUntil(events, 'turn-progress');
            expect(events.filter(event => event.kind === 'input-accepted' || event.kind.startsWith('turn-'))).toEqual([
              expect.objectContaining({ kind: 'input-accepted', inputIds: ['retry-input'] }),
              expect.objectContaining({ kind: 'turn-start', turnId: 'retry-turn' }),
              expect.objectContaining({ kind: 'turn-progress', turnId: 'retry-turn', retry: { attempt: 2, reason: 'unknown' } }),
            ]);
            await expect(session.cancel?.({ turnId: 'retry-turn', reason: 'user' }))
              .resolves.toEqual({ status: 'requested', turnId: 'retry-turn' });
            await collectUntil(events, 'turn-cancelled');
            expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-cancelled', turnId: 'retry-turn', cause: 'user' }));
            expect(JSON.stringify(events)).not.toContain('synthetic native diagnostic');
            return;
          }
          await collectUntil(events, 'turn-complete');
          expect(events.filter(event => event.kind === 'message-delta')).toMatchObject([{ text: 'OK' }]);
          expect(events.filter(event => event.kind === 'turn-progress')
            .map(event => ({ turnId: event.turnId, retry: event.retry ?? null }))).toEqual([
            { turnId: 'retry-turn', retry: { attempt: 2, reason: 'unknown' } },
            { turnId: 'retry-turn', retry: null },
          ]);
          expect(events.findIndex(event => event.kind === 'turn-start'))
            .toBeLessThan(events.findIndex(event => event.kind === 'turn-progress'));
          expect(JSON.stringify(events)).not.toContain('synthetic native diagnostic');
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it('rejects a valid unsupported MCP policy update without treating the SDK carrier as malformed', async () => {
    await withTempDir('happier-public-acp-mcp-update-', async dir => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'mcp-update', cwd: dir },
        fixture.options, fixture.dependencies);
      try {
        if (!session.updateConfiguration) throw new Error('Expected the ACP configuration update boundary');
        await expect(session.updateConfiguration({
          mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {},
          mcpToolPolicy: { docs: { unlisted: 'ask', tools: { read_page: 'off' } } },
        })).resolves.toMatchObject({ status: 'rejected', diagnostic: { code: 'acp_mcp_tool_policy_update_unsupported' } });
        await expect(session.updateConfiguration({
          mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {},
          providerBinding: { connectionId: 'fixture-provider', model: { id: 'fixture-model', name: 'Fixture model' },
            upstream: { protocol: 'openai_chat_completions', normalizedUrl: 'https://example.test/v1', credential: 'none' },
            materialization: { v: 1, kind: 'spawnEnv' } },
        })).resolves.toMatchObject({ status: 'rejected', diagnostic: { code: 'acp_provider_binding_update_unsupported' } });
      } finally { await session.dispose(); }
    });
  });

  it.each(['agy-auth-setup', 'agy-auth-required', 'agy-auth-wrong-code'])('retains the declared authentication setup category through the real composer (%s)', async scenario => {
    await withTempDir('public-acp-auth-diagnostic-', async dir => {
      const fixture = createFixture(dir, scenario);
      // Provider-declared setup-failure match (the shape the retired Antigravity server used).
      const definition = { auth: { methodId: 'oauth-personal', setupFailure: { requestErrorCode: -32000, dataReason: 'onboarding_failed' } },
        mcp: { policy: 'pass_through' as const } };
      const failure = await createPublicAcpSession({ kind: 'create', sessionId: 'auth-diagnostic', cwd: dir },
        { ...fixture.options, definition }, { ...fixture.dependencies, agentId: 'antigravity' })
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      const record = createAcpRequestFailureLogRecord({ operation: 'NewSession', error: failure });
      expect(record).toEqual({ operation: 'NewSession', failureKind: 'provider_rejection',
        requestErrorCode: scenario === 'agy-auth-wrong-code' ? -32603 : -32000,
        ...(scenario === 'agy-auth-setup' ? { authenticationSetupFailure: true } : {}),
      });
      expect((failure as Error & { data?: unknown }).data).toEqual({});
      const safeOutput = JSON.stringify({ record, message: (failure as Error).message, data: (failure as Error & { data?: unknown }).data });
      expect(safeOutput).not.toContain('onboarding_failed');
      expect(safeOutput).not.toContain('provider-secret-value');
      expect(safeOutput).not.toContain('nested-secret-value');
    });
  });

  it('refuses a selected Antigravity account before opening a session on an older peer', async () => {
    await withTempDir('happier-antigravity-old-peer-', async dir => {
      const fixture = createFixture(dir, 'agy-api-key-old-peer');
      const launch = resolveAntigravityLaunch({ launchEnvironment: { values: { GEMINI_API_KEY: 'fixture-key', GEMINI_HOME: dir,
        HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_JSON: '["GEMINI_API_KEY","GEMINI_HOME"]' }, unset: [] } });
      const error = await createPublicAcpSession({ kind: 'create', sessionId: 'old-antigravity-peer', cwd: dir }, {
        ...fixture.options, definition: launch.options.definition,
      }, fixture.dependencies).then(() => null, (failure: unknown) => failure);
      expect(error).toMatchObject({ code: 'agent_cli_update_required' });
      expect(classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error, startupPhase: 'client_start' })).toMatchObject({
        source: 'dependency_failure', code: 'agent_cli_update_required',
        sanitizedPreview: expect.stringMatching(/1\.5\.16 or newer.*found 1\.5\.11.*`agy update`/u),
      });
    });
  });

  it.each(['whole', 'create', 'resume', 'execution', 'quoted', 'code', 'user-only'] as const)(
    'classifies Antigravity invalid-key native output without completing a failed turn (%s)', async kind => {
      await withTempDir('happier-antigravity-invalid-key-', async dir => {
        const fixture = createFixture(dir, `agy-api-key-${kind}`);
        const launch = resolveAntigravityLaunch({ launchEnvironment: { values: { GEMINI_API_KEY: 'fixture-invalid-key', GEMINI_HOME: dir,
          HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_JSON: '["GEMINI_API_KEY","GEMINI_HOME"]' }, unset: [] } });
        const options = { ...fixture.options, definition: launch.options.definition };
        const nativeRefusal = '⚠ agent executor error: generating and executing: Error 400, Message: API key not valid. Please pass a valid API key., Status: INVALID_ARGUMENT, Details: [map[reason:API_KEY_INVALID]]';
        const failureCause = { phase: 'turn', failureReason: 'authentication_required',
          providerErrorMessage: 'API key not valid. Please pass a valid API key.' };
        if (kind === 'execution') {
          const run = await createFiniteAcpRunFixture({ kind: 'create', runId: 'invalid-key-run', cwd: dir,
            profile: { pluginId: 'happier.agent.antigravity', localId: 'antigravity' },
            localInputId: 'invalid-key-input', input: { text: 'hello' },
          }, options, fixture.dependencies);
          const events: AgentExecutionRunEvent[] = [];
          const subscription = run.watch(event => events.push(event));
          try {
            await expect.poll(() => events.some(event => event.kind === 'run-failed' || event.kind === 'run-complete')).toBe(true);
            expect(events).toContainEqual(expect.objectContaining({ kind: 'run-failed', diagnostic: expect.objectContaining({
              code: 'acp_turn_failed', details: expect.objectContaining({ failureCause }),
            }) }));
            expect(events.some(event => event.kind === 'run-complete')).toBe(false);
          } finally { subscription.dispose(); await run.dispose(); }
          return;
        }
        const session = await createPublicAcpSession(kind === 'resume'
          ? { kind: 'resume', sessionId: 'invalid-key-session', providerSessionId: 'native-session', cwd: dir }
          : { kind: 'create', sessionId: 'invalid-key-session', cwd: dir }, options, fixture.dependencies);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(event));
        try {
          await session.send({ inputIds: ['invalid-key-input'], input: { text: 'hello' }, delivery: { kind: 'newTurn', turnId: 'invalid-key-turn' } });
          await expect.poll(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete')).toBe(true);
          const failure = events.find(event => event.kind === 'turn-failed');
          if (kind === 'quoted' || kind === 'code' || kind === 'user-only') {
            expect(failure).toBeUndefined();
            expect(events.some(event => event.kind === 'turn-complete')).toBe(true);
          } else {
            expect(failure).toMatchObject({ diagnostic: { code: 'acp_turn_failed', details: { failureCause } } });
            expect(events.some(event => event.kind === 'turn-complete')).toBe(false);
            expect(events.filter(event => event.kind === 'message-delta' && event.channel === 'assistant')
              .map(event => event.kind === 'message-delta' ? event.text : '').join('')).toBe(nativeRefusal);
            if (failure?.kind !== 'turn-failed') throw new Error('Missing native failure');
            expect(classifyPrimarySessionRuntimeIssue({ provider: 'antigravity', cause: 'session_error', error: failure.diagnostic }))
              .toMatchObject({ status: 'failed', failureCause });
          }
        } finally { subscription.dispose(); await session.dispose(); }
      });
    },
  );

  it.each(['agy-quota-chunked', 'agy-quota-prior-text', 'agy-quota-quoted', 'agy-quota-refused'])('keeps ordinary assistant text separate from account quota evidence (%s)', async scenario => {
    await withTempDir('happier-public-quota-diagnostic-', async dir => {
      const fixture = createFixture(dir, scenario);
      const diagnostic = 'Usage Limit Reached\n\nYou have reached your current quota for this period.';
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'quota-wording', cwd: dir,
        launchEnvironment: { unset: [], values: { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([{
          kind: 'group', serviceId: 'happier.agent.antigravity/antigravity-account',
          groupId: 'selected-pool', activeProfileId: 'selected-profile', generation: 4,
          credentialRevision: 'csr_abcdefghijklmnopqrstuv', policy: null,
        }]) } },
      }, { ...fixture.options, definition: { auth: { methodId: 'oauth-personal' }, mcp: { policy: 'pass_through' } } }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['quota-input'], input: { text: 'continue' }, delivery: { kind: 'newTurn', turnId: 'quota-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete'),
          { timeoutMs: 5000, intervalMs: 10, label: 'quota terminal outcome' });
        const failure = events.find(event => event.kind === 'turn-failed');
        if (scenario === 'agy-quota-refused') {
          expect(failure).toMatchObject({ diagnostic: { code: 'acp_turn_refused' } });
        } else {
          expect(failure).toBeUndefined();
          expect(events.some(event => event.kind === 'turn-complete')).toBe(true);
          const assistantText = events.filter(event => event.kind === 'message-delta' && event.channel === 'assistant')
            .map(event => event.kind === 'message-delta' ? event.text : '').join('');
          expect(assistantText).toContain(diagnostic);
        }
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('preserves the typed CodeBuddy startup authentication refusal', async () => {
    await withTempDir('happier-public-codebuddy-auth-', async dir => {
      const fixture = createFixture(dir, 'codebuddy-startup-auth');
      const definition = { mcp: { policy: 'pass_through' as const }, sessionUpdates: {
        project: () => null,
        projectTerminalEvidence: (evidence: AgentAcpTerminalEvidence) =>
          projectCodeBuddyTerminalEvidence(evidence, { connectedAccount: false }),
      } };
      await expect(createPublicAcpSession({ kind: 'create', sessionId: 'codebuddy-auth', cwd: dir },
        { ...fixture.options, definition }, fixture.dependencies)).rejects.toMatchObject({
        diagnostic: { code: 'provider_endpoint_auth_required', details: {
          source: 'auth_error', failureCause: { phase: 'authentication', providerErrorCode: -32000 },
        } },
      });
    });
  });

  it.each(['terminal-evidence-meta', 'terminal-evidence-error'] as const)('lets the Agent project native terminal evidence before the host discards it (%s)', async scenario => {
    await withTempDir('happier-public-terminal-evidence-', async dir => {
      const fixture = createFixture(dir, scenario);
      const seen: unknown[] = [];
      const definition = { mcp: { policy: 'pass_through' as const }, sessionUpdates: {
        project: () => null,
        projectTerminalEvidence: (evidence: AgentAcpTerminalEvidence) => {
          seen.push(evidence);
          return { code: 'provider_usage_limit', severity: 'error' as const, message: 'Vendor quota exhausted',
            details: { v: 1, source: 'usage_limit', usageLimit: { v: 1, resetAtMs: null, retryAfterMs: 120_000,
              quotaScope: 'account', recoverability: 'wait', limitCategory: 'usage_limit' } } };
        },
      } };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'terminal-evidence', cwd: dir },
        { ...fixture.options, definition }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['evidence-input'], input: { text: 'go' }, delivery: { kind: 'newTurn', turnId: 'evidence-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete'),
          { timeoutMs: 5000, intervalMs: 10, label: 'terminal evidence outcome' });
        expect(events.find(event => event.kind === 'turn-failed')).toMatchObject({ diagnostic: { code: 'provider_usage_limit',
          details: { usageLimit: { quotaScope: 'account', retryAfterMs: 120_000 } } } });
        expect(seen).toContainEqual(scenario === 'terminal-evidence-meta'
          ? { kind: 'prompt_response', stopReason: 'refusal', meta: { 'vendor.example/errorMessage': { code: 14001, cycleEnd: '2026-12-01T00:00:00Z' } } }
          : expect.objectContaining({ kind: 'request_error', code: -32603,
            data: { 'vendor.example/errorKind': 'quota_exhausted', 'vendor.example/retryAfterSeconds': 120 } }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('gives the Agent a refusal without `_meta` and the native session id of the turn it projects', async () => {
    await withTempDir('happier-public-terminal-refusal-', async dir => {
      const fixture = createFixture(dir, 'terminal-refusal-bare');
      const seen: unknown[] = [];
      const definition = { mcp: { policy: 'pass_through' as const }, sessionUpdates: {
        project: () => null,
        projectOutputDiagnostic: (text: string, turn?: Readonly<{ providerSessionId: string | null }>) => {
          seen.push({ output: text.length > 0, turn });
          return null;
        },
        projectTerminalEvidence: (evidence: AgentAcpTerminalEvidence, turn?: Readonly<{ providerSessionId: string | null }>) => {
          seen.push({ evidence, turn });
          return evidence.kind === 'prompt_response' && evidence.stopReason === 'refusal'
            ? { code: 'provider_usage_limit', severity: 'error' as const, message: 'Quota exhausted',
              details: { v: 1, source: 'usage_limit', usageLimit: { v: 1, resetAtMs: null, retryAfterMs: null,
                quotaScope: 'account', recoverability: 'wait', limitCategory: 'usage_limit' } } }
            : null;
        },
      } };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'terminal-refusal', cwd: dir },
        { ...fixture.options, definition }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['refusal-input'], input: { text: 'go' }, delivery: { kind: 'newTurn', turnId: 'refusal-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete'),
          { timeoutMs: 5000, intervalMs: 10, label: 'refusal outcome' });
        expect(events.find(event => event.kind === 'turn-failed')).toMatchObject({ diagnostic: { code: 'provider_usage_limit' } });
        const providerSessionId = session.getProviderSessionId?.() ?? null;
        expect(providerSessionId).toEqual(expect.any(String));
        expect(seen).toContainEqual({ evidence: { kind: 'prompt_response', stopReason: 'refusal', meta: null }, turn: { providerSessionId } });
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('gives the output projection the native session id of the turn it projects', async () => {
    await withTempDir('happier-public-output-turn-', async dir => {
      const fixture = createFixture(dir, 'terminal-output-failure');
      const turns: unknown[] = [];
      const definition = { mcp: { policy: 'pass_through' as const }, sessionUpdates: {
        project: () => null,
        projectOutputDiagnostic: (_text: string, turn?: Readonly<{ providerSessionId: string | null }>) => {
          turns.push(turn);
          return { code: 'acp_turn_failed', severity: 'error' as const, message: 'Provider failure' };
        },
      } };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'output-turn', cwd: dir },
        { ...fixture.options, definition }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['output-input'], input: { text: 'go' }, delivery: { kind: 'newTurn', turnId: 'output-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete'),
          { timeoutMs: 5000, intervalMs: 10, label: 'output outcome' });
        expect(turns).toEqual([{ providerSessionId: session.getProviderSessionId?.(), turnText: 'Provider failure', stopReason: 'end_turn' }]);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it.each(['continued', 'repeated'] as const)('continues a turn once after a transient failure the Agent marks continuable (%s)', async (mode) => {
    await withTempDir('happier-public-transient-continuation-', async dir => {
      const fixture = createFixture(dir, `transient-failure-${mode}`);
      const projected: string[] = [];
      const definition = { mcp: { policy: 'pass_through' as const }, sessionUpdates: {
        project: () => null,
        projectOutputDiagnostic: (text: string, turn?: Readonly<{ providerSessionId: string | null; turnText?: string }>) => {
          projected.push(turn?.turnText ?? '');
          return /⚠ transient\s*$/u.test(text)
            ? { code: 'acp_turn_failed', severity: 'error' as const, message: 'transient', details: {
              turnFailureContinuation: (turn?.turnText ?? '').startsWith('first part') } }
            : null;
        },
      } };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: `transient-${mode}`, cwd: dir },
        { ...fixture.options, definition }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['transient-input'], input: { text: 'go' }, delivery: { kind: 'newTurn', turnId: 'transient-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete'),
          { timeoutMs: 5000, intervalMs: 10, label: 'transient outcome' });
        expect(events.filter(event => event.kind === 'turn-progress' && event.retry))
          .toEqual([expect.objectContaining({ retry: { attempt: 1, reason: 'server_error' } })]);
        const text = events.flatMap(event => event.kind === 'message-delta' ? [event.text] : []).join('');
        if (mode === 'continued') {
          expect(text).toContain('[Continue where you left off]');
          expect(events.some(event => event.kind === 'turn-complete')).toBe(true);
          expect(events.some(event => event.kind === 'turn-failed')).toBe(false);
        } else {
          // A continuation that fails the same way fails the turn; Happier never continues twice.
          expect(events.find(event => event.kind === 'turn-failed')).toMatchObject({ diagnostic: { code: 'acp_turn_failed' } });
        }
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it.each(['session', 'retained', 'finite'] as const)(
    'classifies Cursor ACP terminal output through the real %s path', async scope => {
      await withTempDir('happier-cursor-terminal-output-', async dir => {
        const fixture = createFixture(dir, 'cursor-terminal-output');
        const { signal } = fixture.dependencies;
        const pluginId = CURSOR_PLUGIN_MANIFEST.id;
        const agent = PluginAgentContributionV2Schema.parse(CURSOR_PLUGIN_MANIFEST.contributes.agents?.[0]);
        const runtime = await createCursorAgentRuntime({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: agent.id }, signal });
        const sessions = runtime.sessions!;
        const unavailable = createUnavailablePluginServices();
        const services = { ...unavailable, settings: { ...unavailable.settings,
          forScope(scope: Parameters<typeof unavailable.settings.forScope>[0]) {
            return { ...unavailable.settings.forScope(scope), async get() { return null; } };
          },
        } };
        const dependencies = { ...fixture.dependencies, pluginId, agentId: agent.id };
        const protocols = { acp: {
          open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) =>
            createPublicAcpSession(request, { ...options, transport: fixture.options.transport }, dependencies),
          openExecutionRunConversationV1: (request: AgentExecutionRunOpenRequest, options: AgentAcpRuntimeOptions) =>
            createPublicAcpExecutionRunConversation(request, { ...options, transport: fixture.options.transport }, dependencies),
        } };
        const launchEnvironment = { values: { CURSOR_API_KEY: 'fixture-cursor-key' }, unset: [] };
        const request = { kind: 'create' as const, cwd: dir, runId: 'cursor-run', profile: { pluginId, localId: agent.id }, launchEnvironment };
        const detached = createAcpExecutionRunRuntimeContextFixture({ pluginId, agentId: agent.id,
          executionRunId: request.runId, directory: dir, signal, services, protocols });
        const open = (input: string) => sessions.open({ ...request, input: { text: input } }, detached.context);
        try {
          if (scope === 'finite') {
            for (const [input, expected] of [
              ['text', 'run-complete'], ['empty', 'cursor_empty_provider_response'], ['limited', 'acp_turn_failed'],
              ['billing', 'cursor_payment_method_required'],
            ] as const) {
              const run = await openFiniteConversationFixture({
                request: { ...request, input: { text: input } }, open: () => open(input),
              });
              const events: AgentExecutionRunEvent[] = [];
              const watch = run.watch(event => events.push(event));
              try {
                await vi.waitFor(() => expect(events.find(event => event.kind === 'run-complete' || event.kind === 'run-failed'))
                  .toMatchObject(expected === 'run-complete' ? { kind: expected } : { kind: 'run-failed', diagnostic: { code: expected } }));
                if (input === 'text') expect(events).toContainEqual(expect.objectContaining({ kind: 'output-delta', text: 'Cursor reply' }));
                if (input === 'billing') expect(events.some(event => event.kind === 'output-delta')).toBe(false);
                if (input === 'limited') expect(events.find(event => event.kind === 'run-failed'))
                  .toMatchObject({ diagnostic: { details: { stopReason: 'max_tokens' } } });
              } finally { watch.dispose(); await run.dispose(); }
            }
            return;
          }
          const sessionId = 'cursor-session';
          const attached = scope === 'session' ? createAcpSessionRuntimeContextFixture({
            agent, pluginId, sessionId, directory: dir, signal, services, protocols,
          }) : null;
          try {
            const session = attached ? await sessions.open({ kind: 'create', sessionId, cwd: dir, launchEnvironment }, attached.context) : null;
            const conversation = session ?? await open('initial input belongs to the host');
            const events: AgentExecutionRunConversationEventV1[] = [];
            const watch = conversation.watch((event: AgentExecutionRunConversationEventV1) => events.push(event));
            try {
              if (session) expect(session.runtimeCapabilities?.sessionCapabilities).toMatchObject({
                sessionListing: 'supported',
                sessionFork: { conversation: 'supported', protocol: 'acp' },
              });
              for (const [input, expected] of [
                ['text', 'turn-complete'], ['empty', 'cursor_empty_provider_response'], ['tools', 'cursor_empty_provider_response'],
                ['limited', 'acp_turn_failed'], ['cancelled', 'turn-cancelled'], ['refused', 'acp_turn_refused'],
                ['billing', 'cursor_payment_method_required'], ['billing-followed-by-text', 'turn-complete'],
              ] as const) {
                const turnId = `cursor-${input}`;
                await expect(conversation.send({ inputIds: [turnId], input: { text: input },
                  delivery: { kind: 'newTurn', turnId },
                })).resolves.toMatchObject({ status: 'admitted' });
                if (input === 'cancelled') {
                  await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-start', turnId })));
                  await expect(conversation.cancel?.({ turnId, reason: 'user' })).resolves.toMatchObject({ status: 'requested', turnId });
                }
                await vi.waitFor(() => expect(events.find(event => 'turnId' in event && event.turnId === turnId
                  && (event.kind === 'turn-complete' || event.kind === 'turn-failed' || event.kind === 'turn-cancelled')))
                  .toMatchObject(expected === 'turn-complete' ? { kind: expected } : expected === 'turn-cancelled'
                    ? { kind: expected, cause: 'user' } : { kind: 'turn-failed', diagnostic: { code: expected } }));
                if (input === 'text') expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'Cursor reply', turnId }));
                if (input === 'billing' || input === 'billing-followed-by-text') {
                  const assistantText = events.flatMap(event => event.kind === 'message-delta' && event.turnId === turnId
                    && event.channel === 'assistant' ? [event.text] : []).join('');
                  if (input === 'billing-followed-by-text') {
                    expect(assistantText.trim()).toBe('Add a payment method to continue is the notice shown in the example.');
                  } else {
                    expect(assistantText).toBe('');
                    const failure = events.find(event => event.kind === 'turn-failed' && event.turnId === turnId);
                    if (failure?.kind !== 'turn-failed') throw new Error('Expected the billing refusal');
                    expect(failure.diagnostic.details).toMatchObject({ runtimeAuthClassification: {
                      kind: 'plan', quotaScope: 'account', serviceId: 'happier.agent.cursor/cursor-account',
                    } });
                    const issue = classifyPrimarySessionRuntimeIssue({ provider: 'cursor', cause: 'session_error', error: failure.diagnostic });
                    expect(issue).toMatchObject({ code: 'cursor_payment_method_required', status: 'failed', usageLimit: {
                      quotaScope: 'account', action: { kind: 'open_url', labelKey: 'cursor_billing', url: 'https://cursor.com/dashboard' },
                    } });
                  }
                }
                if (input === 'text' || input === 'tools') {
                  const call = events.find(event => event.kind === 'tool-call' && event.turnId === turnId);
                  expect(call).toMatchObject({ kind: 'tool-call' });
                  expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-result',
                    toolCallId: call?.kind === 'tool-call' ? call.toolCallId : undefined, turnId }));
                }
              }
            } finally { watch.dispose(); await conversation.dispose(); }
          } finally { await attached?.dispose(); }
        } finally { await detached.dispose(); }
      });
    },
  );

  it.each(['completed', 'prompt-effect-unobserved', 'max_tokens', 'max_turn_requests'] as const)('projects witnessed ACP consumption through an Execution Run without creating a Session identity (%s)', async scenario => {
    await withTempDir('happier-public-acp-execution-run-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const request: AgentExecutionRunOpenRequest = {
        kind: 'create',
        runId: 'execution-run-1',
        cwd: dir,
        profile: { pluginId: 'acme.plugin', localId: 'acme-agent' },
        localInputId: 'execution-input-1',
        input: { text: 'hello' },
      };
      const run = await openFiniteConversationFixture({
        request,
        open: () => createPublicAcpExecutionRunConversation(request, fixture.options, fixture.dependencies),
        readCheckpointId: event => event.kind === 'provider-session-id' ? event.providerSessionId : null,
      });
      const events: AgentExecutionRunEvent[] = [];
      const subscription = run.watch((event) => { events.push(event); });
      try {
        await vi.waitFor(() => {
          expect(
            events.some((event) => event.kind === (scenario === 'completed' ? 'run-complete' : 'run-failed')),
            JSON.stringify(events),
          ).toBe(true);
        });
        expect(events.map((event) => event.kind)).toContain('checkpoint');
        if (scenario === 'completed') {
          expect(events).toContainEqual(expect.objectContaining({ kind: 'output-delta', text: 'hello from ACP' }));
          expect(events.some(event => event.kind === 'run-failed')).toBe(false);
          await expect(run.send({ text: 'A finite Run cannot accept another turn' })).resolves.toMatchObject({ status: 'unavailable' });
        } else if (scenario === 'prompt-effect-unobserved') {
          expect(events).toContainEqual(expect.objectContaining({
            kind: 'run-failed', diagnostic: expect.objectContaining({ code: 'acp_input_custody_unknown' }),
          }));
        } else {
          expect(events).toContainEqual(expect.objectContaining({ kind: 'output-delta', text: 'incomplete ACP output' }));
          expect(events).toContainEqual(expect.objectContaining({
            kind: 'run-failed', diagnostic: expect.objectContaining({
              code: 'acp_turn_failed', details: expect.objectContaining({ stopReason: scenario }),
            }),
          }));
          expect(events.some(event => event.kind === 'run-complete')).toBe(false);
        }
        expect(events.every((event) => event.runId === 'execution-run-1')).toBe(true);
        expect(events.every((event) => !('sessionId' in event))).toBe(true);
      } finally {
        subscription.dispose();
        await run.dispose();
      }
    });
  });

  it.each(['configured', 'codex', 'declarative', 'kilo', 'gemini'] as const)('keeps a %s detached ACP conversation usable across completed turns', async (agent) => {
    await withTempDir('happier-public-acp-retained-run-', async (dir) => {
      const fixture = createFixture(dir, 'retained-conversation');
      const agentId = agent === 'configured' ? 'custom-acp' : agent === 'declarative' ? 'acme-agent' : agent;
      const pluginId = agent === 'declarative' ? 'acme.plugin' : `happier.agent.${agentId}`;
      const runtime = agent === 'configured' ? createCustomAcpAgentRuntime()
        : agent === 'codex' ? await createCodexAgentRuntime({} as Parameters<typeof createCodexAgentRuntime>[0])
        : agent === 'kilo' ? await createKiloAgentRuntime({} as Parameters<typeof createKiloAgentRuntime>[0])
        : agent === 'gemini' ? await createGeminiAgentRuntime({} as Parameters<typeof createGeminiAgentRuntime>[0])
        : await createHostDeclarativeAcpAgentRuntimeFactory({ ...fixture.options, definition: { mcp: { policy: 'pass_through' } } })({} as Parameters<typeof createCodexAgentRuntime>[0]);
      const factory = (runtime.sessions?.open as AgentConversationOpener | undefined);
      if (!factory) throw new Error(`Missing Run conversation opener for ${pluginId}`);
      const unavailableServices = createUnavailablePluginServices();
      const runHelp: ExecService['run'] = async () => ({
        termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
        stdout: new TextEncoder().encode('--acp'), stderr: new Uint8Array(),
        stdoutTruncated: false, stderrTruncated: false,
      });
      const runFixture = createAcpExecutionRunRuntimeContextFixture({
        pluginId, agentId, executionRunId: 'retained-acp',
        directory: dir, signal: fixture.dependencies.signal,
        services: { ...unavailableServices, exec: { ...unavailableServices.exec, run: runHelp, readEnvironment: () => ({}) } },
        protocols: { acp: {
          open: async () => { throw new Error('Detached Run cannot open a Happier Session'); },
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, {
            ...options, transport: { ...fixture.options.transport,
              ...(options.transport.kind === 'stdio' && options.transport.env ? { env: options.transport.env } : {}),
            },
          }, fixture.dependencies),
        } },
      });
      const { context } = runFixture;
      const permissionIntent = agent === 'kilo' ? 'read-only' : 'default';
      const request = { kind: 'create' as const, runId: context.executionRun.id,
        cwd: dir, profile: { pluginId, localId: 'default' },
        launchEnvironment: { values: { HAPPIER_CODEX_BACKEND_MODE: 'acp', ...(agent === 'gemini'
          ? { HOME: dir, GEMINI_CLI_HOME: dir, GEMINI_API_KEY: 'fixture-gemini-key' } : {}) }, unset: [] },
        configuration: AgentSessionConfigurationSnapshotV1Schema.parse({
          mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: permissionIntent, updatedAtMs: 0 }, options: {},
        }),
        input: { text: 'initial input belongs to the host' },
      };
      const conversation = await factory(request, context);
      const events: AgentExecutionRunConversationEventV1[] = [];
      const subscription = conversation.watch(event => events.push(event));
      try {
        expect(events.some(event => event.kind === 'turn-start' || event.kind === 'turn-complete')).toBe(false);
        for (const [index, turnId] of ['turn-1', 'turn-2', 'turn-3'].entries()) {
          await expect(conversation.send({ inputIds: [turnId], input: { text: turnId },
            delivery: { kind: 'newTurn', turnId },
          }, agent === 'kilo' ? { permissionIntent } : undefined)).resolves.toMatchObject({ status: 'admitted' });
          await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId })));
          const output = events.filter(event => event.kind === 'message-delta' && event.turnId === turnId)
            .map(event => event.kind === 'message-delta' ? event.text : '').join('');
          expect(JSON.parse(output)).toMatchObject({ turn: index + 1, previousInput: index === 0 ? null : `turn-${index}`,
            ...(agent === 'kilo' ? { nativePolicy: { '*': 'deny', read: 'allow', write: 'deny', bash: 'deny' } } : {}),
          });
        }
        expect(events.filter(event => event.kind === 'turn-complete')).toHaveLength(3);
        expect(events.every(event => !('sessionId' in event))).toBe(true);
        if (agent === 'kilo') {
          await expect(conversation.send({ inputIds: ['changed-input'], input: { text: 'cannot change launch-only policy' },
            delivery: { kind: 'newTurn', turnId: 'changed-turn' },
          }, { permissionIntent: 'yolo' })).resolves.toMatchObject({ status: 'unsupported' });
          expect(events.some(event => 'turnId' in event && event.turnId === 'changed-turn')).toBe(false);
        }
        const laterEvents: AgentExecutionRunConversationEventV1[] = [];
        const laterSubscription = conversation.watch(event => laterEvents.push(event));
        laterSubscription.dispose();
        expect(laterEvents.some(event => event.kind === 'turn-complete')).toBe(false);
        const olderHostContext = { ...context, protocols: { acp: {
          ...context.protocols.acp, openExecutionRunConversationV1: undefined,
        } } };
        await expect(Promise.resolve().then(() => factory(request, olderHostContext)))
          .rejects.toMatchObject({ code: 'execution_run_protocol_unsupported' });
        if (agent === 'kilo') {
          await conversation.dispose();
          const unsafeLaunches: readonly Pick<AgentExecutionRunOpenRequest, 'launchEnvironment' | 'configuration'>[] = [
            { launchEnvironment: { values: { KILO_PERMISSION: '{"*":"allow"}' }, unset: [] } },
            { launchEnvironment: { values: {}, unset: ['KILO_PERMISSION'] } },
            { configuration: { ...request.configuration, mode: { value: 'yolo', updatedAtMs: 1 } } },
          ];
          for (const unsafeLaunch of unsafeLaunches) {
            const overridden = await factory({ ...request, ...unsafeLaunch }, context);
            const overriddenEvents: AgentExecutionRunConversationEventV1[] = [];
            const overriddenWatch = overridden.watch(event => overriddenEvents.push(event));
            try {
              await expect(overridden.send({ inputIds: ['overridden-input'], input: { text: 'must not prompt' },
                delivery: { kind: 'newTurn', turnId: 'overridden-turn' },
              }, { permissionIntent })).resolves.toMatchObject({ status: 'unsupported' });
              expect(overriddenEvents.some(event => 'turnId' in event && event.turnId === 'overridden-turn')).toBe(false);
            } finally { overriddenWatch.dispose(); await overridden.dispose(); }
          }
        }
      } finally { subscription.dispose(); await conversation.dispose(); await runFixture.dispose(); }
    });
  });

  const bundledAcpFactories: Readonly<Partial<Record<string, AgentRuntimeFactory>>> = {
    antigravity: createAntigravityAgentRuntime,
    auggie: createAuggieAgentRuntime,
    codebuddy: createCodeBuddyAgentRuntime,
    codex: createCodexAgentRuntime,
    copilot: createCopilotAgentRuntime,
    cursor: createCursorAgentRuntime,
    'custom-acp': createCustomAcpAgentRuntime,
    droid: createDroidAgentRuntime,
    fx: createFxAgentRuntime,
    gemini: createGeminiAgentRuntime,
    grok: createGrokAgentRuntime,
    kilo: createKiloAgentRuntime,
    kimi: createKimiAgentRuntime,
    kiro: createKiroAgentRuntime,
    ohmypi: createOhMyPiAgentRuntime,
    opencode: createOpenCodeAgentRuntime,
    qwen: createQwenAgentRuntime,
  };
  // These adapters run the same contract with their process protocols in their own suites.
  const nativeContractFixtures = new Set(['claude', 'muse', 'pi']);
  const bundledAcpAdapters = BUNDLED_FIRST_PARTY_AGENT_REGISTRATION_BINDINGS.flatMap(binding => {
    const { pluginId, localId } = binding.identity;
    if (binding.registrationFamily !== 'agents' || nativeContractFixtures.has(localId)) return [];
    const locator = BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS.find(plugin => plugin.pluginId === pluginId);
    if (!locator) throw new Error(`Missing bundled locator for ${pluginId}`);
    const bundled = ingestBundledPluginManifest(locator, readBundledPluginManifestInput(locator));
    if (!bundled.ok) throw new Error(`Bundled ${pluginId} manifest was refused`);
    const agent = bundled.manifest.contributes.agents?.find(agent => agent.id === localId);
    if (!agent) throw new Error(`Missing Agent declaration for ${pluginId}/${localId}`);
    return 'primary' in agent && agent.primary === 'sessions' ? [{ pluginId, localId, declaration: agent.runtime }] : [];
  });

  it.each(bundledAcpAdapters)(
    'runs finite and retained conversations through the bundled $localId ACP adapter',
    async ({ pluginId, localId, declaration }) => {
      await withTempDir('happier-bundled-acp-run-contract-', async dir => {
        const fixture = createFixture(dir, `bundled-retained-${localId}`);
        let factory = bundledAcpFactories[localId];
        if (!factory) {
          if (declaration.kind !== 'acp') throw new Error(`Missing bundled conversation fixture for ${pluginId}/${localId}`);
          factory = createHostDeclarativeAcpAgentRuntimeFactory(
            normalizePluginDeclarativeAcpRuntime(declaration),
          );
        }
        const { signal } = fixture.dependencies;
        const unavailable = createUnavailablePluginServices();
        const services = {
          ...unavailable,
          exec: {
            ...unavailable.exec, readEnvironment: () => ({}),
            async run() {
              return { termination: { observed: { kind: 'exit' as const, exitCode: 0 }, requestedBy: { kind: 'none' as const } },
                stdout: new TextEncoder().encode('--acp'), stderr: new Uint8Array(), stdoutTruncated: false, stderrTruncated: false };
            },
          },
          connectedAccounts: {
            ...unavailable.connectedAccounts,
            async getBinding() { return null; },
            watch(_purpose, listener) {
              queueMicrotask(() => { void listener({ kind: 'resync', authorityChanged: false }); });
              return { dispose() {} };
            },
          } satisfies typeof unavailable.connectedAccounts,
          settings: {
            ...unavailable.settings,
            forScope(scope) {
              return { ...unavailable.settings.forScope(scope), async get() { return null; } };
            },
          } satisfies typeof unavailable.settings,
        };
        const runtime = await factory({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: localId }, signal });
        const open = (runtime.sessions?.open as AgentConversationOpener | undefined);
        if (!open) throw new Error(`Missing Run conversation opener for ${pluginId}`);
        const runContexts: Array<ReturnType<typeof createAcpExecutionRunRuntimeContextFixture>> = [];
        try {
          const observations = new Map<string, { turn: number; input: string }>();
          await assertAgentExecutionRunConversationContract(async request => {
            const runContext = createAcpExecutionRunRuntimeContextFixture({ pluginId, agentId: localId,
              executionRunId: request.runId, directory: dir, signal, services,
              protocols: { acp: {
                async open() { throw new Error('Detached ACP conversation cannot open a Happier Session'); },
                openExecutionRunConversationV1: (prepared, options) => createPublicAcpExecutionRunConversation(prepared, {
                  ...options, transport: { ...fixture.options.transport,
                    ...(options.transport.kind === 'stdio' && options.transport.env ? { env: options.transport.env } : {}),
                  },
                }, fixture.dependencies),
              } },
            });
            runContexts.push(runContext);
            return open(request, runContext.context);
          }, kind => ({
            signal,
            request: { kind: 'create', runId: `${localId}-${kind}`, cwd: dir,
              profile: { pluginId, localId }, input: { text: 'first input' },
              launchEnvironment: { values: { HOME: dir, GEMINI_CLI_HOME: dir,
                ...(localId === 'gemini' ? { GEMINI_API_KEY: 'test-key' } : {}),
                ...(localId === 'kimi' ? { KIMI_CODE_HOME: path.join(dir, kind) } : {}),
                HAPPIER_CODEX_BACKEND_MODE: 'acp', HAPPIER_OPENCODE_BACKEND_MODE: 'acp' }, unset: [] },
              configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
                permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {} },
            },
          }), ({ kind, input, output }) => {
            const previous = observations.get(kind);
            const turn = (previous?.turn ?? 0) + 1;
            expect(JSON.parse(output)).toMatchObject({ turn, previousInput: previous?.input ?? null });
            observations.set(kind, { turn, input });
          });
        } finally {
          await Promise.all(runContexts.map(context => context.dispose()));
        }
      });
    },
  );

  it.each(['mapped', 'unmapped', 'default'] as const)('enforces raw ACP input policy before native prompts despite an explicit wider mode (%s)', async (mapping) => {
    await withTempDir('happier-public-acp-input-policy-', async dir => {
      const fixture = createFixture(dir, mapping === 'default' ? 'retained-conversation' : 'configuration-update-input-policy');
      const authored = applyAcpBackendUpsertV1({ settings: undefined, nowMs: 1, backend: {
        id: 'raw-policy', name: 'raw-policy', title: 'Raw policy',
        launch: { kind: 'command', command: 'fixture-agent', args: [] },
        runtime: { permissionModeMapping: {
          default: null, yolo: 'bypass', plan: 'plan', 'safe-yolo': 'smart', 'read-only': mapping === 'mapped' ? ['missing', 'ask'] : null,
        } },
      } });
      expect(authored).toMatchObject({ ok: true });
      if (!authored.ok) throw new Error('Configured runtime declaration must be authorable');
      const opened = openAcpCatalogContentV1({ mode: 'plain', material: null,
        // Persisted Account content is JSON, not the author's optional undefined fields.
        content: { t: 'plain', v: JSON.parse(JSON.stringify({ v: 1, definitions: [authored.backend] })) },
      });
      expect(opened).toMatchObject({ status: 'opened' });
      if (opened.status !== 'opened') throw new Error('Configured runtime declaration must survive stored ingress');
      const backend = resolveConfiguredAcpBackendFromAccountSettings({}, 'raw-policy', {
        status: 'ready', revision: 1, record: opened.record,
      });
      if (!backend) throw new Error('Configured ACP definition must resolve');
      const runtimeOptions = { ...fixture.options, definition: configuredAcpRuntimeConfiguration(backend) };
      if (mapping === 'default') {
        const pluginId = 'acme.plugin';
        const agentId = 'raw-policy';
        const runId = 'raw-policy-retained';
        const runtime = await createHostDeclarativeAcpAgentRuntimeFactory(runtimeOptions)({
          plugin: { id: pluginId, version: '0.0.0' }, agent: { id: agentId }, signal: fixture.dependencies.signal,
        });
        const host = createNativeAgentExecutionRunHostRuntime({ runtime, openRun: (runtime.sessions?.open as AgentConversationOpener | undefined),
          supportsResume: false, generationSignal: fixture.dependencies.signal,
          lease: { pluginId, pluginVersion: '0.0.0', agentId: `${pluginId}/${agentId}`, localAgentId: agentId,
            occurrenceId: runId, isCurrent: () => true },
          options: { cwd: dir, runId, scope: 'detached', backendId: `${pluginId}/${agentId}`, permissionMode: 'default',
            start: { intent: 'delegate', runClass: 'long_lived', retentionPolicy: 'resumable' } },
          createExecutionRunContext: ({ services, signal }) => createAcpExecutionRunRuntimeContextFixture({
            pluginId, agentId, executionRunId: runId, directory: dir, signal, services,
            protocols: { acp: {
              async open() { throw new Error('Detached ACP conversation cannot open a Happier Session'); },
              openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options,
                { ...fixture.dependencies, signal }),
            } },
          }),
        });
        const replies: string[] = [];
        const unsubscribe = host.subscribeMessages(message => {
          if (message.type === 'model-output' && message.textDelta) replies.push(message.textDelta);
        });
        try {
          await host.provisionRuntime({ initialPrompt: 'first input' });
          await host.waitForTurnCompletion?.();
          expect(JSON.parse(replies.splice(0).join(''))).toMatchObject({ turn: 1, previousInput: null });
          await host.deliverInput(runId, { text: 'second input' }, { localId: 'follow-up' });
          await host.waitForTurnCompletion?.();
          expect(JSON.parse(replies.join(''))).toMatchObject({ turn: 2, previousInput: 'first input' });
        } finally { unsubscribe?.(); await host.dispose(); }
        return;
      }
      const conversation = await createPublicAcpExecutionRunConversation({ kind: 'create', runId: 'raw-policy', cwd: dir,
        profile: { pluginId: 'acme.plugin', localId: 'default' }, input: { text: 'host owns this input' },
        configuration: { mode: { value: 'bypass', updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: 'yolo', updatedAtMs: 1 }, options: {} },
      }, runtimeOptions, fixture.dependencies);
      const events: AgentExecutionRunConversationEventV1[] = [];
      conversation.watch(event => events.push(event));
      try {
        const defaultTurn = 'default-under-bypass';
        await expect(conversation.send({
          inputIds: [defaultTurn], input: { text: 'must not prompt in bypass mode' },
          delivery: { kind: 'newTurn', turnId: defaultTurn },
        }, { permissionIntent: 'default' })).resolves.toMatchObject({
          status: 'unsupported', diagnostic: { code: 'execution_run_permission_intent_unsupported' },
        });
        expect(events.some(event => 'turnId' in event && event.turnId === defaultTurn)).toBe(false);

        for (const [index, permissionIntent] of (['plan', 'read-only'] as const).entries()) {
          const turnId = `policy-${index}`;
          const result = await conversation.send({ inputIds: [turnId], input: { text: 'report configuration' },
            delivery: { kind: 'newTurn', turnId },
          }, { permissionIntent });
          if (mapping === 'unmapped' && permissionIntent === 'read-only') {
            expect(result).toMatchObject({ status: 'unsupported' });
            expect(events.some(event => 'turnId' in event && event.turnId === turnId)).toBe(false);
          } else {
            expect(result).toMatchObject({ status: 'admitted' });
            await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId })));
            expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId,
              text: JSON.stringify({ selectedMode: permissionIntent === 'plan' ? 'plan' : 'ask', selectedModel: null, selectedOptions: {} }),
            }));
          }
        }
      } finally { await conversation.dispose(); }
    });
  });

  it.each([
    { agentId: 'auggie', manifest: AUGGIE_PLUGIN_MANIFEST, factory: createAuggieAgentRuntime,
      permissionMode: 'read_only', launchIntent: 'read-only', differentIntent: 'plan', nativeChoice: 'reject-once',
      tool: { kind: 'edit', toolName: 'Edit', title: 'str-replace-editor', rawInput: { filePath: 'notes.txt', oldText: 'old', newText: 'new' } } },
    { agentId: 'copilot', manifest: COPILOT_PLUGIN_MANIFEST, factory: createCopilotAgentRuntime,
      permissionMode: 'read_only', launchIntent: 'read-only', differentIntent: 'plan', nativeChoice: 'reject-once',
      tool: { kind: 'edit', toolName: 'Write', title: 'Write', rawInput: { path: 'scratch.txt', content: 'fixture' } } },
  ] as const)('preserves the Run permission across retained $agentId ACP prompts', async ({
    agentId, manifest, factory, permissionMode, launchIntent, differentIntent, nativeChoice, tool,
  }) => {
    await withTempDir('happier-retained-acp-permission-', async dir => {
      const pluginId = manifest.id;
      const runId = `${agentId}-retained-permission`;
      const start = { intent: 'delegate', runClass: 'long_lived', retentionPolicy: 'resumable', ioMode: 'streaming' } as const;
      const auditPath = path.join(dir, 'prompts.txt');
      const scriptPath = writePublicComposerAgent(dir);
      const { signal } = new AbortController();
      const lease = { pluginId, pluginVersion: manifest.version, agentId: `${pluginId}/${agentId}`,
        localAgentId: agentId, occurrenceId: runId, isCurrent: () => true };
      const runtime = await factory({ plugin: { id: pluginId, version: manifest.version }, agent: { id: agentId }, signal });
      const unavailable = createUnavailablePluginServices();
      const services = { ...unavailable,
        connectedAccounts: { ...unavailable.connectedAccounts, async getBinding() { return null; } },
        exec: createStablePluginExecService({
          signal, isOccurrenceCurrent: lease.isCurrent, inheritedEnvironment: {},
          requesterIdentity: { kind: 'isolated', separationRequired: false,
            requester: { serverId: 'test-home', accountId: 'test-requester', machineId: 'test-machine', installationId: 'test-installation' } },
          resolveExecutable: async () => ({ command: process.execPath, args: [scriptPath] }),
          resolvePath: async () => dir,
          prepareAgentNativeLaunch: async () => undefined,
        }),
      };
      const host = createNativeAgentExecutionRunHostRuntime({
        runtime, openRun: (runtime.sessions?.open as AgentConversationOpener | undefined),
        supportsResume: false, lease, generationSignal: signal,
        options: { cwd: dir, runId, scope: 'detached', backendId: lease.agentId, permissionMode, start },
        services: Promise.resolve(services),
        createExecutionRunContext: createNativeAgentExecutionRunContextLeaseFactory({
          lease, runId, start, permissionMode, controllerOccurrenceId: runId,
          callId: `${runId}-call`, sidechainId: `${runId}-sidechain`, runtimeRegistry: null,
          directory: dir, machineId: 'test-machine', accountSettings: null,
          // Substitute the ACP executable and leave the host's runtime and
          // permission exchange with the real child process intact.
          resolveAcpHostLaunch: async () => ({ command: process.execPath, args: [scriptPath],
            env: { HOME: dir, PUBLIC_ACP_SCENARIO: 'retained-run-permission', PUBLIC_ACP_MEDIA_PATH: auditPath,
              PUBLIC_ACP_RUN_TOOL: JSON.stringify(tool) },
            unsetEnv: [], timeouts: {} }),
        }),
      });
      const replyPath = auditPath + '.permissions';
      try {
        await host.provisionRuntime();
        for (const [index, text] of ['first input', 'second input'].entries()) {
          await expect(host.deliverInput(runId, { text }, {
            localId: 'message-' + index,
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: launchIntent },
          })).resolves.toMatchObject({ status: 'admitted' });
          // A denied write is refused to the Agent, which then ends the turn itself without a word.
          const completion = host.waitForTurnCompletion!().then(
            () => ({ status: 'complete' }), error => ({ status: 'cancelled', error }),
          );
          await vi.waitFor(() => {
            const answers = readFileSync(replyPath, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
            expect(answers).toHaveLength(index + 1);
            expect(answers[index]).toMatchObject({ outcome: { outcome: 'selected', optionId: nativeChoice } });
          });
          await expect(completion).resolves.toMatchObject({ status: 'cancelled',
            error: { executionRunErrorCode: 'execution_run_tool_refused', refusedTool: { name: tool.kind, readOnly: true } } });
          // Both attempts still reached the same retained ACP child.

        }
        await expect(host.deliverInput(runId, { text: 'refused input' }, {
          localId: 'refused',
          causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: differentIntent },
        })).resolves.toMatchObject({
          status: 'unsupported', diagnostic: { code: 'execution_run_permission_intent_unsupported' },
        });
        expect(readFileSync(auditPath, 'utf8').trimEnd().split('\n')).toEqual(['first input', 'second input']);
      } finally { await host.dispose(); }
    });
  });

  it.each(['launch-applied', 'only-requested'] as const)('reuses the unmapped ACP launch permission across retained inputs (%s)', async (enforcement) => {
    await withTempDir('happier-public-acp-retained-policy-', async dir => {
      await mkdir(path.join(dir, 'generated'), { recursive: true });
      const fixture = createFixture(dir, 'launch-argv');
      const conversation = await createPublicAcpExecutionRunConversation({
        kind: 'create', runId: 'launch-policy', cwd: dir,
        profile: { pluginId: 'acme.plugin', localId: 'default' }, input: { text: 'host owns this input' },
        configuration: { mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 1 }, options: {} },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, ...(enforcement === 'launch-applied' ? {
        permissionModeArgv: { flag: '--approval-mode', map: { 'safe-yolo': 'auto-edit' } },
      } : {}) } }, fixture.dependencies);
      const events: AgentExecutionRunConversationEventV1[] = [];
      const subscription = conversation.watch(event => events.push(event));
      try {
        expect(JSON.parse(readFileSync(path.join(dir, 'generated', 'generated.png'), 'utf8')))
          .toEqual(enforcement === 'launch-applied' ? ['--approval-mode', 'auto-edit'] : []);
        for (const [index, turnId] of ['first', 'follow-up'].entries()) {
          const result = await conversation.send({ inputIds: [turnId], input: { text: turnId },
            delivery: { kind: 'newTurn', turnId },
          }, { permissionIntent: 'safe-yolo' });
          expect(result).toMatchObject({ status: 'admitted' });
          await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId })));
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId,
            text: JSON.stringify({ turn: index + 1, previousInput: index === 0 ? null : 'first' }),
          }));
        }
        for (const permissionIntent of ['default', 'read-only'] as const) {
          const turnId = `unsupported-${permissionIntent}`;
          await expect(conversation.send({ inputIds: [turnId], input: { text: 'must not prompt' },
            delivery: { kind: 'newTurn', turnId },
          }, { permissionIntent })).resolves.toMatchObject({
            status: 'unsupported', diagnostic: { code: 'execution_run_permission_intent_unsupported' },
          });
          expect(events.some(event => 'turnId' in event && event.turnId === turnId)).toBe(false);
        }
      } finally { subscription.dispose(); await conversation.dispose(); }
    });
  });

  it('refuses the unmapped ACP launch permission after applying a native plan mode', async () => {
    await withTempDir('happier-public-acp-changed-policy-', async dir => {
      const fixture = createFixture(dir, 'configuration-update-input-policy');
      const conversation = await createPublicAcpExecutionRunConversation({
        kind: 'create', runId: 'changed-policy', cwd: dir,
        profile: { pluginId: 'acme.plugin', localId: 'default' }, input: { text: 'host owns this input' },
        configuration: { mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 1 }, options: {} },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, permissionModeMapping: { plan: 'plan' } } }, fixture.dependencies);
      const events: AgentExecutionRunConversationEventV1[] = [];
      const subscription = conversation.watch(event => events.push(event));
      try {
        await expect(conversation.send({ inputIds: ['start'], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'start' },
        }, { permissionIntent: 'safe-yolo' })).resolves.toMatchObject({ status: 'admitted' });
        await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'start' })));
        await expect(conversation.send({ inputIds: ['plan'], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'plan' },
        }, { permissionIntent: 'plan' })).resolves.toMatchObject({ status: 'admitted' });
        await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'plan' })));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId: 'plan',
          text: JSON.stringify({ selectedMode: 'plan', selectedModel: null, selectedOptions: {} }),
        }));
        await expect(conversation.send({ inputIds: ['restore'], input: { text: 'must not prompt' },
          delivery: { kind: 'newTurn', turnId: 'restore' },
        }, { permissionIntent: 'safe-yolo' })).resolves.toMatchObject({
          status: 'unsupported', diagnostic: { code: 'execution_run_permission_intent_unsupported' },
        });
        expect(events.some(event => 'turnId' in event && event.turnId === 'restore')).toBe(false);
      } finally { subscription.dispose(); await conversation.dispose(); }
    });
  });

  it.each([false, true])('removes selected-purpose mixed-case keys after ACP launch overlays while native launches retain them (host resolved=%s)', async (hostResolved) => {
    await withTempDir('happier-public-acp-environment-unset-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const nativeValues = Object.freeze({
        AGY_ACP_CCPA_BASE_URL: 'https://native.example',
        agy_acp_ccpa_project: 'native-project',
        PUBLIC_ACP_USER_TOOL_VALUE: 'user-tool',
      });
      fixture.resolve.mockResolvedValue({
        toolId: 'fixture-acp',
        launch: {
          kind: 'binary', executablePath: process.execPath,
          args: [path.join(dir, 'public-composer-agent.mjs')], env: nativeValues,
        },
      });
      for (const connected of [true, false]) {
        const capturePath = path.join(dir, `environment-${connected}.json`);
        const session = await createPublicAcpSession({
          kind: 'create', sessionId: `environment-${connected}`, cwd: dir,
          launchEnvironment: {
            values: { PUBLIC_ACP_ENV_CAPTURE: capturePath },
            unset: connected ? ['AGY_ACP_CCPA_BASE_URL', 'AGY_ACP_CCPA_PROJECT'] : [],
          },
        }, fixture.options, {
          ...fixture.dependencies,
          ...(hostResolved ? { resolveHostLaunch: async () => ({
            command: process.execPath,
            args: [path.join(dir, 'public-composer-agent.mjs')],
            env: nativeValues, unsetEnv: [], timeouts: {},
          }) } : {}),
        });
        try {
          expect(JSON.parse(readFileSync(capturePath, 'utf8'))).toEqual({
            baseUrl: connected ? null : nativeValues.AGY_ACP_CCPA_BASE_URL,
            project: connected ? null : nativeValues.agy_acp_ccpa_project,
            toolValue: nativeValues.PUBLIC_ACP_USER_TOOL_VALUE,
          });
        } finally {
          await session.dispose();
        }
      }
    });
  });

  it('uses the host-owned launch resolver for Account-configured ACP without invoking public system-tool resolution', async () => {
    await withTempDir('happier-public-acp-host-launch-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const resolveHostLaunch = vi.fn(async () => ({
        command: process.execPath,
        args: [path.join(dir, 'public-composer-agent.mjs')],
        env: {
          PUBLIC_ACP_SCENARIO: 'completed',
          PUBLIC_ACP_MEDIA_PATH: path.join(dir, 'generated', 'generated.png'),
          HOST_ONLY_VALUE: 'kept',
        },
        unsetEnv: ['REMOVED_VALUE'],
        timeouts: { initializeMs: 2_000, idleMs: 20 },
      }));
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-configured-acp',
        cwd: dir,
        launchEnvironment: {
          values: {
            HOST_ONLY_VALUE: 'overridden',
            REQUEST_VALUE: 'present',
          },
          unset: ['REMOVED_VALUE'],
        },
      }, fixture.options, {
        ...fixture.dependencies,
        resolveHostLaunch,
      });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-host-configured'],
          input: { text: 'hello' },
          delivery: { kind: 'newTurn', turnId: 'turn-host-configured' },
        });
        await collectUntil(events, 'turn-complete');
        expect(resolveHostLaunch).toHaveBeenCalledWith(expect.objectContaining({
          cwd: dir,
          launchEnvironment: expect.objectContaining({
            values: expect.objectContaining({ REQUEST_VALUE: 'present' }),
          }),
        }));
        expect(fixture.resolve).not.toHaveBeenCalled();
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('exposes negotiated list, close, and delete through the public ACP runtime', async () => {
    await withTempDir('happier-public-acp-lifecycle-', async (dir) => {
      const fixture = createFixture(dir, 'capabilities');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-lifecycle', cwd: dir,
      }, fixture.options, fixture.dependencies);
      try {
        await expect(session.listSessions({ cwd: dir, cursor: ' page\n1 ' }))
          .resolves.toEqual({
            sessions: [{
              sessionId: ' provider\nsession ',
              cwd: dir,
              title: 'Provider session',
              updatedAt: '2026-09-13T08:30:00.000Z',
            }],
            nextCursor: ' page\n2 ',
          });
        await expect(session.closeSession(' provider\nsession ')).resolves.toBeUndefined();
        await expect(session.deleteSession(' provider\nsession ')).resolves.toBeUndefined();
      } finally {
        await session.dispose();
      }
    });
  });

  it('fails closed when ACP does not advertise optional listing or fork capabilities', async () => {
    await withTempDir('happier-public-acp-capabilities-closed-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-capabilities-closed', cwd: dir,
      }, fixture.options, fixture.dependencies);
      try {
        expect(session.runtimeCapabilities?.sessionCapabilities).toMatchObject({
          sessionListing: 'unsupported',
          sessionFork: {
            conversation: 'unsupported',
            fromMessage: 'unsupported',
          },
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('projects ACP reasoning and usage observations through the canonical runtime event stream', async () => {
    await withTempDir('happier-public-acp-runtime-observations-', async (dir) => {
      const fixture = createFixture(dir, 'runtime-observations');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-runtime-observations', cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-runtime-observations'],
          input: { text: 'observe' },
          delivery: { kind: 'newTurn', turnId: 'turn-runtime-observations' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-runtime-observations',
          channel: 'reasoning',
          text: 'reasoning trace',
        }));
        const usage = events.find((event) => event.kind === 'usage-observed');
        expect(usage).toMatchObject({
          kind: 'usage-observed',
          turnId: 'turn-runtime-observations',
          source: 'acp-usage-update',
          scope: 'session_cumulative',
          context: expect.objectContaining({
            usedTokens: 21,
            windowTokens: 200_000,
            source: 'provider_turn',
          }),
        });
        expect(usage).not.toHaveProperty('tokens');
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('transforms the raw ACP session/prompt request at the provider dispatch boundary', async () => {
    await withTempDir('happier-public-acp-request-transform-', async (dir) => {
      const fixture = createFixture(dir, 'request-transform');
      const transformAgentRequest = vi.fn(async (payload: Readonly<Record<string, unknown>>) => {
        const request = payload.request as Readonly<Record<string, unknown>>;
        const prompt = request.prompt as readonly Readonly<Record<string, unknown>>[];
        const text = prompt.find((block) => block.type === 'text')?.text;
        return text === 'invalid transform source'
          ? { ...payload, request: { ...request, prompt: 'invalid' } }
          : {
              ...payload,
              request: {
                ...request,
                prompt: [{ type: 'text', text: 'transformed by plugin hook' }],
              },
            };
      });
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-request-transform',
        cwd: dir,
      }, fixture.options, {
        ...fixture.dependencies,
        transformAgentRequest,
      } satisfies PublicAcpComposerDependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-request-transform'],
          input: { text: 'original prompt' },
          delivery: { kind: 'newTurn', turnId: 'turn-request-transform' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');

        expect(transformAgentRequest).toHaveBeenCalledWith(expect.objectContaining({
          sessionId: 'host-request-transform',
          agentId: 'acme-agent',
          runtimeFamily: 'acpSession',
          method: 'session/prompt',
          request: expect.objectContaining({
            sessionId: 'provider-created',
            prompt: [{ type: 'text', text: 'original prompt' }],
          }),
          timestampMs: expect.any(Number),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-request-transform',
          text: 'transformed by plugin hook',
        }));

        await expect(session.send({
          inputIds: ['input-invalid-request-transform'],
          input: { text: 'invalid transform source' },
          delivery: { kind: 'newTurn', turnId: 'turn-invalid-request-transform' },
        })).resolves.toEqual({ status: 'admitted' });
        await waitForCondition(
          () => events.filter((event) => event.kind === 'turn-complete').length === 2,
          { timeoutMs: 5_000, intervalMs: 10, label: 'second public ACP turn completion' },
        );

        expect(transformAgentRequest).toHaveBeenCalledTimes(2);
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-invalid-request-transform',
          text: 'invalid transform source',
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('settles real non-detached ACP disposal through native descendant discovery', async () => {
    await withTempDir('happier-public-acp-process-census-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-process-census',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const outcome = await Promise.race([
        Promise.resolve(session.dispose()).then(() => 'disposed' as const),
        new Promise<'timedOut'>((resolve) => {
          setTimeout(() => resolve('timedOut'), 3_000);
        }),
      ]);

      expect(outcome).toBe('disposed');
    });
  }, 20_000);

  it('launches a declared managed-dependency ACP transport and releases its executable lease', async () => {
    await withTempDir('happier-public-acp-managed-dependency-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const release = vi.fn();
      const resolveManagedDependency = vi.fn(async () => ({
        command: process.execPath,
        args: [writePublicComposerAgent(dir)],
        release,
      }));
      const dependencies = {
        ...fixture.dependencies,
        managedDependencies: { resolve: resolveManagedDependency },
      } satisfies PublicAcpComposerDependencies;

      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-managed-dependency',
        cwd: dir,
      }, {
        ...fixture.options,
        transport: {
          ...fixture.options.transport,
          executable: { kind: 'managedDependency', id: 'codex-acp' },
        },
      }, dependencies);
      expect(resolveManagedDependency).toHaveBeenCalledWith({
        pluginId: fixture.dependencies.pluginId,
        dependencyId: 'codex-acp',
        signal: fixture.dependencies.signal,
      });
      expect(fixture.resolve).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();

      await session.dispose();
      await session.dispose();
      expect(release).toHaveBeenCalledOnce();
    });
  });

  it('passes the stdio preferred path through the canonical system-tool resolver', async () => {
    await withTempDir('happier-public-acp-preferred-path-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-preferred-path',
        cwd: dir,
      }, {
        ...fixture.options,
        transport: {
          ...fixture.options.transport,
          preferredPath: '/opt/cursor-agent',
        },
      }, fixture.dependencies);
      try {
        expect(fixture.resolve).toHaveBeenCalledWith({
          toolId: 'fixture-acp',
          purpose: 'agent-acp:acme-agent',
          cwd: dir,
          preferredPath: '/opt/cursor-agent',
          signal: fixture.dependencies.signal,
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it.each([1, 9])('projects all %i images from one terminal provider output through the existing session media service exactly once', async (imageCount) => {
    await withTempDir('happier-public-acp-generated-media-', async (dir) => {
      const fixture = createFixture(dir, 'generated-media');
      const mediaPath = path.join(dir, 'generated', 'generated.png');
      const mediaPaths = Array.from({ length: imageCount }, (_, index) => path.join(dir, 'generated', `generated-${index}.png`));
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-generated-media',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          generatedMedia: {
            projectTerminalOutput({ rawOutput }) {
              if (
                typeof rawOutput !== 'object'
                || rawOutput === null
                || Array.isArray(rawOutput)
              ) {
                return null;
              }
              const output = rawOutput as Readonly<Record<string, unknown>>;
              if (output.type !== 'ImageGen' || output.path !== mediaPath) return null;
              return mediaPaths.map(imagePath => ({ rootPath: path.dirname(mediaPath), path: imagePath }));
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-generated-media'],
          input: { text: 'generate' },
          delivery: { kind: 'newTurn', turnId: 'turn-generated-media' },
        });
        await collectUntil(events, 'turn-complete');
        await waitForCondition(
          () => fixture.publishGeneratedMedia.mock.calls.length === imageCount,
          { timeoutMs: 2_000, intervalMs: 10, label: 'generated media publication' },
        );

        expect(fixture.registerMediaSourceRoot).toHaveBeenCalledTimes(imageCount);
        expect(fixture.registerMediaSourceRoot).toHaveBeenCalledWith({
          rootPath: path.dirname(mediaPath),
        });
        expect(fixture.publishGeneratedMedia.mock.calls.map(([input]) => input.path)).toEqual(mediaPaths);
        expect(fixture.publishGeneratedMedia.mock.calls.every(([input]) => input.toolCallId === 'generated-image-1')).toBe(true);
        expect(fixture.disposeMediaSourceRoot).toHaveBeenCalledTimes(imageCount);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('rejects a late terminal media result after the native generation becomes stale', async () => {
    await withTempDir('happier-public-acp-generated-media-stale-', async (dir) => {
      const fixture = createFixture(dir, 'generated-media-stale');
      const mediaPath = path.join(dir, 'generated', 'generated.png');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-generated-media-stale',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          generatedMedia: {
            projectTerminalOutput: () => [{
              rootPath: path.dirname(mediaPath),
              path: mediaPath,
            }],
          },
        },
      }, fixture.dependencies);
      try {
        const sending = session.send({
          inputIds: ['input-generated-media-stale'],
          input: { text: 'generate' },
          delivery: { kind: 'newTurn', turnId: 'turn-generated-media-stale' },
        });
        fixture.setCurrent(false);
        await sending;
        await new Promise((resolve) => setTimeout(resolve, 250));

        expect(fixture.registerMediaSourceRoot).not.toHaveBeenCalled();
        expect(fixture.publishGeneratedMedia).not.toHaveBeenCalled();
      } finally {
        await session.dispose();
      }
    });
  });

  it('rejects a projected path outside its claimed source root before registration', async () => {
    await withTempDir('happier-public-acp-generated-media-root-', async (dir) => {
      const fixture = createFixture(dir, 'generated-media');
      const mediaPath = path.join(dir, 'generated', 'generated.png');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-generated-media-wrong-root',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          generatedMedia: {
            projectTerminalOutput: () => [{
              rootPath: path.join(dir, 'untrusted-root'),
              path: mediaPath,
            }],
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-generated-media-wrong-root'],
          input: { text: 'generate' },
          delivery: { kind: 'newTurn', turnId: 'turn-generated-media-wrong-root' },
        });
        await collectUntil(events, 'turn-complete');
        await session.dispose();

        expect(fixture.registerMediaSourceRoot).not.toHaveBeenCalled();
        expect(fixture.publishGeneratedMedia).not.toHaveBeenCalled();
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('refuses hands-off before launching an ACP Agent with provider-owned filesystem access', async () => {
    await withTempDir('happier-public-acp-hands-off-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      await expect(createPublicAcpSession({
        kind: 'create', sessionId: 'hands-off', cwd: dir,
        configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'yolo', updatedAtMs: 0 }, options: {}, workspaceWrites: 'deny' },
      }, fixture.options, fixture.dependencies)).rejects.toMatchObject({ code: 'role_policy_unenforceable' });
    });
  });

  it.each([
    ['a chosen tool list in full access', 'yolo', ['Read'], undefined, false],
    ['a chosen tool list where the Agent approves edits itself', 'safe-yolo', ['Read'], { 'safe-yolo': 'auto-edit' }, false],
    ['a chosen tool list where the Agent still asks', 'safe-yolo', ['Read'], undefined, true],
    ['a chosen tool list in the default mode', null, ['Read'], undefined, true],
    // How Happier's own text tasks and Workflow decisions arrive, whatever the mode of their step.
    ['Read only without tools', 'read-only', [], undefined, true],
    ['full access without tools', 'yolo', [], undefined, false],
  ] as const)('starts an ACP Agent only under limits it keeps: %s', async (_case, intent, allowedTools, permissionModeMapping, starts) => {
    await withTempDir('happier-public-acp-tool-list-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      const opening = createPublicAcpSession({
        kind: 'create', sessionId: 'tool-list', cwd: dir,
        configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: intent, updatedAtMs: 0 }, options: {}, allowedTools: [...allowedTools], unlistedTools: 'deny' },
      }, { ...fixture.options, ...(permissionModeMapping ? { definition: { mcp: { policy: 'drop' as const }, permissionModeMapping } } : {}) },
      fixture.dependencies);
      if (starts) await (await opening).dispose();
      else await expect(opening).rejects.toMatchObject({ code: 'agent_tool_list_unsupported', retryable: false,
        message: readSessionStartupFailurePreview('agent_tool_list_unsupported') });
    });
  });

  it('keeps a chosen tool list when a running Session is switched to full access', async () => {
    await withTempDir('happier-public-acp-tool-list-switch-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'tool-list-switch', cwd: dir,
        configuration: { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {}, allowedTools: ['Read'], unlistedTools: 'deny' },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, permissionModeMapping: { default: null, yolo: 'plan' } } },
      fixture.dependencies);
      try {
        await expect(session.updateConfiguration?.({
          mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'yolo', updatedAtMs: 1 }, options: {},
        })).resolves.toMatchObject({ status: 'rejected', diagnostic: { code: 'agent_tool_list_unsupported' } });
      } finally { await session.dispose(); }
    });
  });

  it.each(['empty', 'config', 'current'])('preserves catalog observation semantics for %s through ACP transport', async (kind) => {
    await withTempDir('happier-public-acp-observation-', async (dir) => {
      const fixture = createFixture(dir, `model-observation-${kind}`);
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'model-observation', cwd: dir }, {
        ...fixture.options, definition: { mcp: { policy: 'drop' }, modelConfigOptionId: 'model' },
      }, fixture.dependencies);
      try {
        if (kind === 'empty' || kind === 'config') {
          expect(fixture.readModels()).toMatchObject({ currentModelId: 'current', models: [], observedAt: expect.any(Number) });
          expect(fixture.readModels().observedAt).toBeGreaterThan(0);
        } else {
          const observedAt = fixture.readModels().observedAt ?? 0;
          await session.send({ inputIds: ['observation-input'], input: { text: 'continue' }, delivery: { kind: 'newTurn', turnId: 'observation-turn' } });
          await vi.waitFor(() => expect(fixture.readModels().currentModelId).toBe('next'));
          expect(fixture.readModels().observedAt).toBeGreaterThanOrEqual(observedAt);
          expect(fixture.readModels().models).toEqual([]);
        }
      } finally { await session.dispose(); }
    });
  });

  it.each(['create', 'resume'] as const)('publishes negotiated modes and initial selection before the first prompt on %s, then retires the source', async (kind) => {
    await withTempDir('happier-public-acp-modes-', async (dir) => {
      const fixture = createFixture(dir, 'mode-publication');
      const identity = kind === 'resume'
        ? { kind, providerSessionId: 'provider-resume' }
        : { kind };
      const session = await createPublicAcpSession({
        ...identity, sessionId: 'host-modes', cwd: dir,
        configuration: {
          mode: { value: 'autoEdit', updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 }, options: {},
        },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' } } }, fixture.dependencies);
      try {
        expect(fixture.readModes()).toMatchObject({
          currentModeId: 'autoEdit', observedAt: expect.any(Number),
          modes: [{ id: 'default', name: 'Default' }, { id: 'autoEdit', name: 'Auto edit' }, { id: 'yolo', name: 'YOLO' }],
        });
        expect(fixture.readModes().observedAt).toBeGreaterThan(0);
        await session.send({ inputIds: ['mode-input'], input: { text: 'continue' }, delivery: { kind: 'newTurn', turnId: 'mode-turn' } });
        await vi.waitFor(() => expect(fixture.readModes().currentModeId).toBe('yolo'));
      } finally { await session.dispose(); }
      expect(fixture.readModes()).toEqual({ modes: null });
    });
  });

  it('continues a native Kimi conversation without replaying its history into an existing Happier transcript', async () => {
    await withTempDir('happier-public-kimi-reopen-', async dir => {
      const fixture = createFixture(dir, 'kimi-native-reopen');
      const { signal } = fixture.dependencies;
      const pluginId = KIMI_PLUGIN_MANIFEST.id;
      const sessionId = 'happier-session';
      const providerSessionId = 'native-kimi-session';
      const retainedPreviousInput = 'The project codename is Juniper.';
      await writeFile(path.join(dir, 'native-session.json'), JSON.stringify({
        id: providerSessionId, previousInput: retainedPreviousInput,
      }));
      const runtime = await createKimiAgentRuntime({
        plugin: { id: pluginId, version: '0.0.0' }, agent: { id: 'kimi' }, signal,
      });
      const agent = PluginAgentContributionV2Schema.parse(KIMI_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'kimi'));
      const dependencies = { ...fixture.dependencies, agentId: 'kimi', pluginId };
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        protocols: { acp: {
          // Substitute the ACP process. This fixture has no Kimi wire journal.
          open: (request, options) => createPublicAcpSession(request, {
            ...options, transport: fixture.options.transport, providerTurnSource: undefined,
          }, dependencies),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, dependencies),
        } },
      });
      try {
        const session = await runtime.sessions!.open({ kind: 'resume', sessionId, cwd: dir, providerSessionId }, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(event));
        try {
          const text = 'What is the project codename?';
          await session.send({ inputIds: ['follow-up'], input: { text }, delivery: { kind: 'newTurn', turnId: 'follow-up' } });
          await collectUntil(events, 'turn-complete');
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: JSON.stringify({
            nativeOpenMethod: 'session/resume', retainedPreviousInput, prompt: [{ type: 'text', text }],
          }) }));
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it.each(['2.9.0', '2.8.1', 'unknown'])('applies the verified Kimi workflow and clears only completed intent (%s)', async (version) => {
    await withTempDir('happier-public-kimi-workflow-', async dir => {
      const fixture = createFixture(dir, `kimi-workflow-${version}`);
      const { signal } = fixture.dependencies;
      const pluginId = KIMI_PLUGIN_MANIFEST.id;
      const sessionId = 'kimi-workflow';
      const factory = await createKimiAgentRuntime({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: 'kimi' }, signal });
      const agent = PluginAgentContributionV2Schema.parse(KIMI_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'kimi'));
      let metadata = createTestMetadata({
        sessionModesV2: { v: 2, agentId: 'kimi', currentModeId: 'plan', updatedAt: 9,
          availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] },
      });
      const sessionMetadata = {
        getMetadataSnapshot: () => metadata,
        updateAgentState: vi.fn(),
        updateMetadataAsCurrentPublisher: (updater: (value: typeof metadata) => typeof metadata) => { metadata = updater(metadata); },
      };
      const publications = createNativeAgentSessionPublications({
        agentId: 'kimi', signal, isCurrent: () => true, supportsInFlightSteer: false,
        session: sessionMetadata,
      });
      const publisher = createSessionRuntimeModesPublisher({ agentId: 'kimi', session: sessionMetadata, source: publications.modesSource });
      const dependencies = { ...fixture.dependencies, agentId: 'kimi', pluginId, modes: publications.services.modes };
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        protocols: { acp: {
          // The process fixture speaks ACP and has no Kimi journal on disk.
          open: (request, options) => createPublicAcpSession(request, {
            ...options, transport: fixture.options.transport, providerTurnSource: undefined,
          }, dependencies),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, dependencies),
        } },
      });
      const configuration = { mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
        permissionIntent: { value: 'safe-yolo' as const, updatedAtMs: 1 }, options: {} };
      try {
        const session = await factory.sessions!.open({ kind: 'create', sessionId, cwd: dir, configuration }, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(event));
        try {
          if (!session.updateConfiguration) throw new Error('Expected the ACP configuration update boundary');
          const supported = version === '2.9.0';
          const safeApprovalMode = version === 'unknown' ? 'default' : 'yolo';
          const sendAndObserveMode = async (id: string, selectedMode: string) => {
            events.length = 0;
            await session.send({ inputIds: [id], input: { text: 'Observe native mode' },
              delivery: { kind: 'newTurn', turnId: id } });
            await collectUntil(events, 'turn-complete');
            expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta',
              text: JSON.stringify({ selectedMode }),
            }));
          };
          await publisher.flush();
          expect(metadata.sessionModesV2).toMatchObject(supported
            ? { currentModeId: safeApprovalMode, availableModes: [{ id: 'default' }, { id: 'plan' }] }
            : { currentModeId: safeApprovalMode, availableModes: [{ id: 'default' }] });
          await sendAndObserveMode('safe-approval', safeApprovalMode);
          await expect(session.updateConfiguration({ ...configuration, mode: { value: 'auto', updatedAtMs: 2 } }))
            .resolves.toMatchObject({ status: 'rejected' });
          await session.updateConfiguration({ ...configuration, options: { mode: { value: 'auto', updatedAtMs: 3 } } });
          await sendAndObserveMode('raw-config-cannot-elevate', safeApprovalMode);
          if (supported) {
            metadata = { ...metadata, sessionModeOverrideV1: { v: 1, modeId: 'plan', updatedAt: 10 } };
            const plan = { ...configuration, mode: { value: 'plan', updatedAtMs: 10 } };
            await expect(session.updateConfiguration(plan)).resolves.toMatchObject({ status: 'applied' });
            const unattendedPlan = { ...plan, permissionIntent: { value: 'yolo' as const, updatedAtMs: 11 } };
            await expect(session.updateConfiguration(unattendedPlan)).resolves.toMatchObject({ status: 'applied' });
            await sendAndObserveMode('plan', 'plan');
            expect(readAcpSessionModeIntentFromMetadata(metadata)?.modeId).toBeNull();
            await sendAndObserveMode('restored-approval', 'auto');
            await expect(session.updateConfiguration({ ...unattendedPlan, mode: { value: 'plan', updatedAtMs: 20 } }))
              .resolves.toMatchObject({ status: 'applied' });
            expect(publications.modesSource.read().currentModeId).toBe('plan');
            await expect(session.updateConfiguration({ ...unattendedPlan, mode: { value: null, updatedAtMs: 21 } }))
              .resolves.toMatchObject({ status: 'applied' });
            await sendAndObserveMode('cleared-plan', 'auto');
          }
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await publisher.stopAndDrain(); publications.dispose(); await context.dispose(); }
    });
  });

  it('applies the same negotiated Kimi workflow inside an Execution Run', async () => {
    await withTempDir('happier-public-kimi-run-workflow-', async dir => {
      const fixture = createFixture(dir, 'kimi-workflow-2.9.0');
      const { signal } = fixture.dependencies;
      const pluginId = KIMI_PLUGIN_MANIFEST.id;
      const runId = 'kimi-workflow-run';
      const factory = await createKimiAgentRuntime({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: 'kimi' }, signal });
      const context = createAcpExecutionRunRuntimeContextFixture({ pluginId, agentId: 'kimi', executionRunId: runId,
        directory: dir, signal, protocols: { acp: {
          open: async () => { throw new Error('An Execution Run has no Session'); },
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, {
            ...options, transport: fixture.options.transport, providerTurnSource: undefined,
          }, { ...fixture.dependencies, agentId: 'kimi', pluginId }),
        } },
      });
      try {
        const open = factory.sessions?.open as AgentConversationOpener;
        const request: AgentExecutionRunOpenRequest = { kind: 'create', runId, cwd: dir,
          profile: { pluginId, localId: 'default' }, input: { text: 'Plan' }, configuration: {
            mode: { value: 'plan', updatedAtMs: 10 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
          },
        };
        const run = await openFiniteConversationFixture({ request, open: () => open(request, context.context) });
        const events: AgentExecutionRunEvent[] = [];
        const subscription = run.watch(event => events.push(event));
        try {
          await vi.waitFor(() => expect(events.some(event => event.kind === 'run-complete')).toBe(true));
          expect(events).toContainEqual(expect.objectContaining({ kind: 'output-delta', text: '{"selectedMode":"plan"}' }));
        } finally { subscription.dispose(); await run.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it('applies standalone ACP configuration before the requested model and its scoped options on creation', async () => {
    await withTempDir('happier-public-acp-config-order-', async (dir) => {
      const fixture = createFixture(dir, 'config-catalog');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-config-order', cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 0 }, model: { value: 'gpt-6-luna', updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 0 }, options: {
            provider: { value: 'codex', updatedAtMs: 1 }, fast: { value: 'true', updatedAtMs: 1 },
          },
        },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, modelConfigOptionId: 'model' } }, fixture.dependencies);
      try {
        expect(fixture.readModels()).toMatchObject({ currentModelId: 'gpt-6-luna', models: expect.arrayContaining([
          expect.objectContaining({ id: 'gpt-6-luna', modelOptions: expect.arrayContaining([
            expect.objectContaining({ id: 'fast', currentValue: 'true' }),
          ]) }),
        ]) });
      } finally { await session.dispose(); }
    });
  });

  it('applies reasoning first advertised by the selected ACP model before the first turn and can switch it live', async () => {
    await withTempDir('happier-public-acp-cursor-scoped-reasoning-', async dir => {
      const fixture = createFixture(dir, 'cursor-scoped-reasoning');
      const configuration = {
        mode: { value: null, updatedAtMs: 0 }, model: { value: 'gpt-6-luna', updatedAtMs: 1, selectionSource: 'explicit' as const },
        permissionIntent: { value: null, updatedAtMs: 0 }, options: {
          reasoning: { value: 'none', updatedAtMs: 1 },
          unavailable: { value: 'ignored', updatedAtMs: 1 },
        },
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-cursor-scoped-reasoning', cwd: dir,
        configuration,
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, modelConfigOptionId: 'model' } }, fixture.dependencies);
      const expectEffort = (effort: string) => expect(fixture.readModels()).toMatchObject({
        currentModelId: 'gpt-6-luna',
        models: expect.arrayContaining([expect.objectContaining({ id: 'gpt-6-luna',
          modelOptions: expect.arrayContaining([expect.objectContaining({ id: 'reasoning', currentValue: effort })]),
        })]),
      });
      try {
        expectEffort('none');
        await expect(session.updateConfiguration!({ ...configuration, options: {
          reasoning: { value: 'low', updatedAtMs: 2 },
        } })).resolves.toMatchObject({ status: 'applied', changed: ['options.reasoning'] });
        expectEffort('low');
      } finally { await session.dispose(); }
    });
  });

  it('delivers live Grok effort through the advertised ACP option on the next prompt', async () => {
    await withTempDir('happier-public-acp-grok-effort-', async dir => {
      const fixture = createFixture(dir, 'grok-native-controls');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-grok-effort', cwd: dir }, {
        ...fixture.options,
        definition: { mcp: { policy: 'drop' }, models: GROK_ACP_RUNTIME_DEFINITION.models },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        expect(fixture.readModels()).toMatchObject({
          currentModelId: 'grok-4.7',
          models: [expect.objectContaining({ modelOptions: [expect.objectContaining({
            id: 'reasoning_effort', currentValue: 'high',
          })] })],
        });
        await expect(session.updateConfiguration!({
          mode: { value: null, updatedAtMs: 0 },
          model: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: null, updatedAtMs: 0 },
          options: { reasoning_effort: { value: 'low', updatedAtMs: 1 } },
        })).resolves.toMatchObject({ status: 'applied', changed: ['options.reasoning_effort'] });
        await session.send({ inputIds: ['grok-effort'], input: { text: 'report applied effort' },
          delivery: { kind: 'newTurn', turnId: 'grok-effort' } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'low' }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('publishes full ACP configuration catalogs, setter responses, notification refresh and live commands', async () => {
    await withTempDir('happier-public-acp-config-catalog-', async (dir) => {
      const fixture = createFixture(dir, 'config-catalog');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-config-catalog', cwd: dir }, {
        ...fixture.options, definition: { mcp: { policy: 'drop' }, modelConfigOptionId: 'model' },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      const configEvents = () => events.filter(event => event.kind === 'config-options');
      const update = (model: string | null, options: Record<string, { value: string; updatedAtMs: number }>, at: number) => session.updateConfiguration!({
        mode: { value: null, updatedAtMs: 0 }, model: { value: model, updatedAtMs: at },
        permissionIntent: { value: null, updatedAtMs: 0 }, options,
      });
      try {
        await vi.waitFor(() => expect(configEvents().at(-1)).toMatchObject({ modelConfigOptionId: 'model', configOptions: createFxConfigOptionsFixture() }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'available-commands', commands: [] }));
        expect(fixture.readModels()).toMatchObject({ currentModelId: 'gpt-6.1-sol', models: expect.arrayContaining([
          expect.objectContaining({ id: 'gpt-6.1-sol', modelOptions: expect.arrayContaining([
            expect.objectContaining({ id: 'effort' }), expect.objectContaining({ id: 'fast', currentValue: 'false' }),
          ]) }),
        ]) });

        await expect(update('gpt-6-luna', {}, 1)).resolves.toMatchObject({ status: 'applied' });
        await vi.waitFor(() => expect(configEvents().at(-1)).toMatchObject({ configOptions: expect.arrayContaining([
          expect.objectContaining({ id: 'model', currentValue: 'gpt-6-luna' }),
          expect.objectContaining({ id: 'effort', options: createFxConfigOptionsFixture().find(option => option.id === 'effort')!.options.filter(choice => choice.value !== 'ultra') }),
        ]) }));
        await expect(update('gpt-6-luna', { fast: { value: 'true', updatedAtMs: 2 } }, 1)).resolves.toMatchObject({ status: 'applied' });
        await vi.waitFor(() => expect(configEvents().at(-1)).toMatchObject({ configOptions: expect.arrayContaining([
          expect.objectContaining({ id: 'fast', currentValue: 'true' }),
        ]) }));
        const lastGood = configEvents().at(-1);
        await expect(update('gpt-6-luna', { provider: { value: 'gateway', updatedAtMs: 3 } }, 1)).resolves.toMatchObject({
          status: 'rejected', diagnostic: { code: 'acp_configuration_update_failed', message: expect.stringContaining('Vercel AI Gateway') },
        });
        expect(configEvents().at(-1)).toBe(lastGood);
        expect(fixture.readModels().currentModelId).toBe('gpt-6-luna');

        await session.send({ inputIds: ['config-refresh'], input: { text: 'refresh' }, delivery: { kind: 'newTurn', turnId: 'config-refresh' } });
        await collectUntil(events, 'turn-complete');
        expect(configEvents().at(-1)).toMatchObject({ configOptions: expect.arrayContaining([
          expect.objectContaining({ id: 'fast', currentValue: 'false' }),
        ]) });
        expect(events).toContainEqual(expect.objectContaining({ kind: 'available-commands', commands: [{ name: 'review', description: 'Review changes' }] }));
        await session.send({ inputIds: ['config-withdraw'], input: { text: 'withdraw catalog' }, delivery: { kind: 'newTurn', turnId: 'config-withdraw' } });
        await vi.waitFor(() => expect(configEvents().at(-1)).toMatchObject({ configOptions: [] }));
        expect(configEvents().at(-1)).not.toHaveProperty('modelConfigOptionId');
        expect(fixture.readModels()).toMatchObject({ models: [], currentModelId: 'gpt-6-luna' });
        await vi.waitFor(() => expect(events.filter(event => event.kind === 'available-commands').at(-1)).toMatchObject({ commands: [] }));
        expect(events.every(event => AgentSessionRuntimeEventSchema.safeParse(event).success)).toBe(true);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('publishes provider-authoritative models and model-scoped options without a requested selection', async () => {
    await withTempDir('happier-public-acp-models-', async (dir) => {
      const fixture = createFixture(dir, 'provider-models');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-provider-models',
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 1 },
          model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: {},
        },
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          models: {
            projectModel(rawModel, normalizedModel) {
              const metadata = (rawModel as { _meta?: {
                reasoningEffort?: string;
                reasoningEfforts?: Array<{ value: string; label: string }>;
              } })._meta;
              if (!metadata?.reasoningEffort || !metadata.reasoningEfforts) return normalizedModel;
              return {
                ...normalizedModel,
                modelOptions: [{
                  id: 'reasoning_effort',
                  name: 'Reasoning effort',
                  type: 'select',
                  currentValue: metadata.reasoningEffort,
                  options: metadata.reasoningEfforts.map((option) => ({
                    value: option.value,
                    name: option.label.replace(/ Effort$/u, ''),
                  })),
                }],
              };
            },
            projectUpdate({ configId, value, currentModel }) {
              if (configId !== 'reasoning_effort' || typeof value !== 'string') return undefined;
              return { modelId: currentModel.id, requestMeta: { reasoningEffort: value } };
            },
            projectSetModelResponse({ response, requestedModelId, requestMeta, targetModel }) {
              const acknowledged = (response as { _meta?: { model?: { Ok?: unknown } } })?._meta?.model?.Ok;
              const effort = requestMeta?.reasoningEffort;
              if (acknowledged !== requestedModelId || typeof effort !== 'string') return null;
              return {
                ...targetModel,
                modelOptions: targetModel.modelOptions?.map((option) => option.id === 'reasoning_effort'
                  ? { ...option, currentValue: effort }
                  : option),
              };
            },
          },
        },
      }, fixture.dependencies);
      try {
        expect(fixture.readModels()).toEqual({
          observedAt: expect.any(Number),
          currentModelId: 'provider-current',
          currentModelEvidence: 'provider_observed',
          models: [
            {
              id: 'provider-current',
              name: 'Provider current',
              modelOptions: [{
                id: 'reasoning_effort',
                name: 'Reasoning effort',
                type: 'select',
                currentValue: 'high',
                options: [
                  { value: 'low', name: 'Low' },
                  { value: 'medium', name: 'Medium' },
                  { value: 'high', name: 'High' },
                ],
              }],
            },
            { id: 'stale-host', name: 'Stale host' },
          ],
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('preserves the provider model context window in the host model snapshot', async () => {
    await withTempDir('happier-public-acp-model-context-', async (dir) => {
      const fixture = createFixture(dir, 'provider-models-context');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-provider-model-context', cwd: dir,
      }, fixture.options, fixture.dependencies);
      try {
        expect(fixture.readModels()).toEqual({
          observedAt: expect.any(Number),
          currentModelId: 'provider-current',
          currentModelEvidence: 'provider_observed',
          models: [
            {
              id: 'provider-current',
              name: 'Provider current',
              contextWindowTokens: 200_000,
            },
            { id: 'stale-host', name: 'Stale host' },
          ],
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('applies inherited fork model options after the model without publishing the provider default first', async () => {
    await withTempDir('happier-public-acp-initial-fork-options-', async (dir) => {
      const fixture = createFixture(dir, 'history-fork-provider-models-initial');
      const session = await createPublicAcpSession({
        kind: 'fork',
        sessionId: 'host-provider-models-fork',
        cwd: dir,
        source: {
          sessionId: 'host-parent',
          providerSessionId: 'provider-parent',
          cwd: '/source-workspace',
        },
        configuration: {
          mode: { value: null, updatedAtMs: 1 },
          model: { value: 'provider-current', updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: { reasoning_effort: { value: 'low', updatedAtMs: 1 } },
        },
      }, {
        ...fixture.options,
        definition: {
          ...createHistoryDefinition(),
          models: {
            projectModel(rawModel, normalizedModel) {
              const metadata = (rawModel as { _meta?: {
                reasoningEffort?: string;
                reasoningEfforts?: Array<{ value: string; label: string }>;
              } })._meta;
              if (!metadata?.reasoningEffort || !metadata.reasoningEfforts) return normalizedModel;
              return {
                ...normalizedModel,
                modelOptions: [{
                  id: 'reasoning_effort',
                  name: 'Reasoning effort',
                  type: 'select',
                  currentValue: metadata.reasoningEffort,
                  options: metadata.reasoningEfforts.map((option) => ({
                    value: option.value,
                    name: option.label.replace(/ Effort$/u, ''),
                  })),
                }],
              };
            },
            projectUpdate({ configId, value, currentModel }) {
              if (configId !== 'reasoning_effort' || typeof value !== 'string') return undefined;
              return { modelId: currentModel.id, requestMeta: { reasoningEffort: value } };
            },
            projectSetModelResponse({ response, requestedModelId, requestMeta, targetModel }) {
              const acknowledged = (response as { _meta?: { model?: { Ok?: unknown } } })?._meta?.model?.Ok;
              if (acknowledged !== requestedModelId) return null;
              const effort = requestMeta?.reasoningEffort;
              if (effort === undefined) return targetModel;
              if (typeof effort !== 'string') return null;
              return {
                ...targetModel,
                modelOptions: targetModel.modelOptions?.map((option) => option.id === 'reasoning_effort'
                  ? { ...option, currentValue: effort }
                  : option),
              };
            },
          },
        },
      }, fixture.dependencies);
      try {
        expect(fixture.readModels()).toEqual({
          observedAt: expect.any(Number),
          currentModelId: 'provider-current',
          currentModelEvidence: 'provider_observed',
          models: [{
            id: 'provider-current',
            name: 'Provider current',
            modelOptions: [{
              id: 'reasoning_effort',
              name: 'Reasoning effort',
              type: 'select',
              currentValue: 'low',
              options: [
                { value: 'low', name: 'Low' },
                { value: 'high', name: 'High' },
              ],
            }],
          }],
        });
        expect(
          fixture.readModelPublications().filter((publication) => publication.models !== null),
        ).toEqual([fixture.readModels()]);
      } finally {
        await session.dispose();
      }
    });
  });

  it('composes multiple projected model options before applying initial execution configuration', async () => {
    await withTempDir('happier-public-acp-projected-model-options-', async (dir) => {
      const fixture = createFixture(dir, 'projected-config-model-options');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-projected-model-options',
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 1 },
          model: { value: 'gpt', updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: {
            reasoning_effort: { value: 'low', updatedAtMs: 1 },
            service_tier: { value: 'priority', updatedAtMs: 1 },
          },
        },
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          modelConfigOptionId: 'model',
          models: buildAcpModelSuffixOptionControls({
            id: 'reasoning_effort',
            name: 'Reasoning effort',
            values: [
              { value: 'low', name: 'Low' },
              { value: 'high', name: 'High' },
            ],
            trailingOption: {
              id: 'service_tier',
              name: 'Speed',
              defaultValue: { value: 'standard', name: 'Standard' },
              values: [{ segment: 'priority', value: 'priority', name: 'Fast' }],
            },
          }),
        },
      }, fixture.dependencies);
      try {
        expect(fixture.readModels()).toMatchObject({
          currentModelId: 'gpt',
          models: [{
            id: 'gpt',
            modelOptions: [
              { id: 'reasoning_effort', currentValue: 'low' },
              { id: 'service_tier', currentValue: 'priority' },
            ],
          }],
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('awaits the private ACP adapter before publishing one complete provider model snapshot', async () => {
    await withTempDir('happier-public-acp-awaitable-models-', async (dir) => {
      const fixture = createFixture(dir, 'provider-models');
      const projectionOrder: string[] = [];
      const session = await createPublicAcpSessionFromAwaitableAdapter({
        kind: 'create',
        sessionId: 'host-awaitable-provider-models',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies, {
        async projectModel(rawModel, normalizedModel) {
          await Promise.resolve();
          projectionOrder.push(normalizedModel.id);
          const metadata = (rawModel as { _meta?: { reasoningEffort?: string } })._meta;
          return metadata?.reasoningEffort
            ? {
                ...normalizedModel,
                modelOptions: [{
                  id: 'reasoning_effort',
                  name: 'Reasoning effort',
                  type: 'select',
                  currentValue: metadata.reasoningEffort,
                }],
              }
            : normalizedModel;
        },
      });
      try {
        expect(projectionOrder).toEqual(['provider-current', 'stale-host']);
        expect(fixture.readModels()).toEqual({
          observedAt: expect.any(Number),
          currentModelId: 'provider-current',
          currentModelEvidence: 'provider_observed',
          models: [
            {
              id: 'provider-current',
              name: 'Provider current',
              modelOptions: [{
                id: 'reasoning_effort',
                name: 'Reasoning effort',
                type: 'select',
                currentValue: 'high',
              }],
            },
            { id: 'stale-host', name: 'Stale host' },
          ],
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('applies a projected active-model option through one provider set-model request without optimistic publication', async () => {
    await withTempDir('happier-public-acp-model-update-', async (dir) => {
      const observedClock = vi.spyOn(Date, 'now').mockReturnValue(100);
      const fixture = createFixture(dir, 'provider-models');
      const projectModel = (
        rawModel: unknown,
        normalizedModel: AgentAcpModel,
      ) => {
        const metadata = (rawModel as {
          _meta?: { reasoningEffort?: string; reasoningEfforts?: Array<{ value: string; label: string }> };
        })._meta;
        if (!metadata?.reasoningEffort || !metadata.reasoningEfforts) return normalizedModel;
        return {
          ...normalizedModel,
          modelOptions: [{
            id: 'reasoning_effort', name: 'Reasoning effort', type: 'select',
            currentValue: metadata.reasoningEffort,
            options: metadata.reasoningEfforts.map((option) => ({
              value: option.value, name: option.label.replace(/ Effort$/u, ''),
            })),
          }],
        };
      };
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-provider-model-update', cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 1 },
          model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: { reasoning_effort: { value: 'high', updatedAtMs: 1 } },
        },
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          models: {
            projectModel,
            projectUpdate({ configId, value, currentModel }) {
              if (configId !== 'reasoning_effort' || typeof value !== 'string') return undefined;
              return { modelId: currentModel.id, requestMeta: { reasoningEffort: value } };
            },
            projectSetModelResponse({ response, requestedModelId, requestMeta, targetModel }) {
              const acknowledged = (response as { _meta?: { model?: { Ok?: unknown } } })?._meta?.model?.Ok;
              const effort = requestMeta?.reasoningEffort;
              if (acknowledged !== requestedModelId || typeof effort !== 'string') return null;
              return {
                ...targetModel,
                modelOptions: targetModel.modelOptions?.map((option) => option.id === 'reasoning_effort'
                  ? { ...option, currentValue: effort }
                  : option),
              };
            },
          },
        },
      }, fixture.dependencies);
      try {
        const initial = fixture.readModels();
        observedClock.mockReturnValue(200);

        await expect(session.updateConfiguration?.({
          mode: { value: null, updatedAtMs: 1 },
          model: { value: 'provider-current', updatedAtMs: 2 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: { reasoning_effort: { value: 'medium', updatedAtMs: 2 } },
        })).resolves.toEqual({
          status: 'applied',
          changed: ['model', 'options.reasoning_effort'],
        });
        expect(fixture.readModels()).toMatchObject({
          currentModelId: 'provider-current',
          models: [expect.objectContaining({
            id: 'provider-current',
            modelOptions: [expect.objectContaining({
              id: 'reasoning_effort', currentValue: 'medium',
            })],
          }), { id: 'stale-host', name: 'Stale host' }],
        });
        expect(fixture.readModels()).not.toEqual(initial);
        const afterApplied = fixture.readModels();
        expect(afterApplied.observedAt).toBe(initial.observedAt);

        await expect(session.updateConfiguration?.({
          mode: { value: null, updatedAtMs: 1 },
          model: { value: 'provider-current', updatedAtMs: 2 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: { reasoning_effort: { value: 'low', updatedAtMs: 3 } },
        })).resolves.toMatchObject({ status: 'rejected' });
        expect(fixture.readModels()).toEqual(afterApplied);
      } finally {
        observedClock.mockRestore();
        await session.dispose();
      }
    });
  });

  it('orders initialize, advertised-method verification, authentication, and session creation with closed metadata', async () => {
    await withTempDir('happier-public-acp-auth-', async (dir) => {
      const fixture = createFixture(dir, 'auth');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-auth', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          auth: { methodId: 'cursor_login' },
          parameterizedModelPicker: true,
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-auth'],
          input: { text: 'report lifecycle' },
          delivery: { kind: 'newTurn', turnId: 'turn-auth' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            lifecycleMethods: ['initialize', 'authenticate', 'session/new'],
            initializeMetadata: { parameterizedModelPicker: true },
            newSessionMetadata: { parameterizedModelPicker: true },
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('fails before authentication/session creation when the requested auth method is not advertised', async () => {
    await withTempDir('happier-public-acp-auth-missing-', async (dir) => {
      const fixture = createFixture(dir, 'auth-missing');
      await expect(createPublicAcpSession({
        kind: 'create', sessionId: 'host-auth-missing', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          auth: { methodId: 'cursor_login' },
          parameterizedModelPicker: true,
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies)).rejects.toThrow(/does not advertise auth method 'cursor_login'/i);
    });
  });

  it('selects authentication after initialize from bounded advertised ids and metadata', async () => {
    await withTempDir('happier-public-acp-auth-dynamic-', async (dir) => {
      const fixture = createFixture(dir, 'auth-dynamic');
      const selections: unknown[] = [];
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-auth-dynamic', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          auth: {
            selectMethod(context) {
              selections.push(context);
              return { methodId: 'cursor_login', metadata: { selectedBy: 'plugin' } };
            },
          },
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-auth-dynamic'],
          input: { text: 'report lifecycle' },
          delivery: { kind: 'newTurn', turnId: 'turn-auth-dynamic' },
        });
        await collectUntil(events, 'turn-complete');
        expect(selections).toEqual([{
          advertisedMethodIds: ['cursor_login'],
          initializeMetadata: { defaultAuthMethodId: 'cursor_login', providerOnly: 'bounded' },
          // The fixture peer omits agentInfo.version.
          agentVersion: null,
        }]);
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            lifecycleMethods: ['initialize', 'authenticate', 'session/new'],
            initializeMetadata: {
              client: null,
              authenticate: { selectedBy: 'plugin' },
            },
            newSessionMetadata: null,
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('revalidates a dynamic auth selection and rejects an unadvertised method before resume', async () => {
    await withTempDir('happier-public-acp-auth-dynamic-rejected-', async (dir) => {
      const fixture = createFixture(dir, 'auth-dynamic');
      await expect(createPublicAcpSession({
        kind: 'resume',
        sessionId: 'host-auth-dynamic-rejected',
        providerSessionId: 'provider-resume',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          auth: { selectMethod: () => ({ methodId: 'not-advertised' }) },
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies)).rejects.toThrow(/does not advertise auth method 'not-advertised'/i);
    });
  });

  it('does not expose oversized initialize metadata to the authentication selector', async () => {
    await withTempDir('happier-public-acp-auth-dynamic-bounded-', async (dir) => {
      const fixture = createFixture(dir, 'auth-dynamic-large');
      let observedMetadata: unknown = 'not-called';
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-auth-dynamic-bounded', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          auth: {
            selectMethod(context) {
              observedMetadata = context.initializeMetadata;
              return { methodId: 'cursor_login' };
            },
          },
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies);
      try {
        expect(observedMetadata).toBeNull();
      } finally {
        await session.dispose();
      }
    });
  });

  it('sanitizes tool content before canonical parsing and resolves the stable public tool name', async () => {
    await withTempDir('happier-public-acp-tool-hooks-', async (dir) => {
      const fixture = createFixture(dir, 'tool-hooks');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-tool-hooks', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          sanitizeToolUpdateContent: (update) => ({
            ...update,
            content: [{ type: 'diff', path: '/workspace/file.ts', oldText: 'clean-old', newText: 'clean-new' }],
          }),
          toolNameResolver: ({ input }) => (
            typeof input._acp === 'object' && input._acp !== null ? 'CursorEdit' : null
          ),
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-tool-hooks'],
          input: { text: 'edit' },
          delivery: { kind: 'newTurn', turnId: 'turn-tool-hooks' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-call',
          toolCallId: 'cursor-tool-1',
          toolName: 'CursorEdit',
          input: expect.objectContaining({
            _acp: expect.objectContaining({
              content: [{ type: 'diff', path: '/workspace/file.ts', oldText: 'clean-old', newText: 'clean-new' }],
            }),
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('keeps standard ACP tool content unchanged when no sanitizer is configured', async () => {
    await withTempDir('happier-public-acp-tool-standard-', async (dir) => {
      const fixture = createFixture(dir, 'tool-hooks');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-tool-standard', cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-tool-standard'],
          input: { text: 'edit' },
          delivery: { kind: 'newTurn', turnId: 'turn-tool-standard' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-call',
          toolCallId: 'cursor-tool-1',
          input: expect.objectContaining({
            _acp: expect.objectContaining({
              content: [{ type: 'diff', path: '/workspace/file.ts', oldText: 'dirty-old', newText: 'dirty-new' }],
            }),
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { fail: false },
    { fail: true },
  ])('delivers declared native Session MCP config through real ACP launch (failure=$fail)', async ({ fail }) => {
    await withTempDir('happier-public-acp-native-mcp-', async (dir) => {
      const sourceHome = path.join(dir, 'source');
      const sourceConfigRoot = path.join(sourceHome, '.config');
      const sourceAgentDir = path.join(sourceConfigRoot, 'fixture-agent');
      await mkdir(sourceAgentDir, { recursive: true });
      const originalConfig = { version: 3, mcpServers: { userTool: { command: 'user-tool' } } };
      await writeFile(path.join(sourceAgentDir, 'mcp_config.json'), JSON.stringify(originalConfig));
      await writeFile(path.join(sourceAgentDir, 'settings.json'), 'user-settings');
      const capturePath = path.join(dir, 'native-mcp-launch.json');
      const fixture = createFixture(dir, fail ? 'native-mcp-overlay-fail' : 'native-mcp-overlay');
      if (fixture.options.transport.kind !== 'stdio') {
        throw new Error('Expected the public ACP fixture to use stdio transport');
      }
      const options = {
        ...fixture.options,
        definition: {
          mcp: {
            policy: 'drop' as const,
            nativeSessionConfig: {
              configRootEnvKey: { posix: 'XDG_CONFIG_HOME', win32: 'APPDATA' },
              homeRelativeConfigRoot: { posix: ['.config'], win32: ['AppData', 'Roaming'] },
              directory: 'fixture-agent',
              fileName: 'mcp_config.json',
              serversKey: 'mcpServers',
              serverEntryConstants: { transport: 'stdio' },
            },
          },
        },
      } satisfies AgentAcpRuntimeOptions;
      const opening = createPublicAcpSession({
        kind: 'create',
        sessionId: 'native-mcp-overlay',
        cwd: dir,
        mcpServers: { happier: { command: '/opt/happier-mcp', args: ['bridge'] } },
        launchEnvironment: {
          values: {
            HOME: sourceHome,
            XDG_CONFIG_HOME: sourceConfigRoot,
            NATIVE_MCP_CAPTURE: capturePath,
          },
          unset: ['DROP_ME'],
        },
      }, options, fixture.dependencies);

      const readCapture = () => JSON.parse(readFileSync(capturePath, 'utf8')) as Readonly<{
        configRoot: string | null;
        config: Readonly<{ version: number; mcpServers: Readonly<Record<string, unknown>> }> | null;
        linkedSetting: string | null;
        dropped: string | null;
      }>;

      if (fail) {
        await expect(opening).rejects.toThrow('fixture initialization rejected');
        const capture = readCapture();
        expect(capture.configRoot).toBeTruthy();
        expect(existsSync(capture.configRoot!)).toBe(false);
      } else {
        const session = await opening;
        const capture = readCapture();
        try {
          expect(capture.configRoot).toBeTruthy();
          expect(capture.configRoot).not.toBe(sourceConfigRoot);
          expect(capture.dropped).toBeNull();
          expect(capture.linkedSetting).toBe('user-settings');
          expect(capture.config).toEqual({
            version: 3,
            mcpServers: {
              userTool: { command: 'user-tool', env: { XDG_CONFIG_HOME: sourceConfigRoot } },
              happier: {
                command: '/opt/happier-mcp',
                args: ['bridge'],
                env: { XDG_CONFIG_HOME: sourceConfigRoot },
                transport: 'stdio',
              },
            },
          });
        } finally {
          await session.dispose();
          await session.dispose();
        }
        expect(existsSync(capture.configRoot!)).toBe(false);
      }
      expect(JSON.parse(readFileSync(path.join(sourceAgentDir, 'mcp_config.json'), 'utf8')))
        .toEqual(originalConfig);
    });
  });

  it.each([
    { unset: [], fail: false },
    { unset: ['HOME'], fail: false },
    { unset: ['GEMINI_CLI_HOME', 'XDG_CONFIG_HOME'], fail: false },
    { unset: [], fail: true },
  ])('keeps Gemini native home isolation through real ACP launch ($unset, failure=$fail)', async ({ unset, fail }) => {
    await withTempDir('happier-public-acp-gemini-', async (dir) => {
      const sourceHome = path.join(dir, 'source');
      const sourceSettings = path.join(sourceHome, '.gemini', 'settings.json');
      await mkdir(path.dirname(sourceSettings), { recursive: true });
      const originalSettings = { theme: 'dark', mcpServers: { unwanted: { command: 'unwanted-mcp' } } };
      await writeFile(sourceSettings, JSON.stringify(originalSettings));
      await writeFile(path.join(sourceHome, '.gemini', 'oauth_creds.json'), '{"fixture":true}');
      const capturePath = path.join(dir, 'launch.json');
      const fixture = createFixture(dir, fail ? 'gemini-overlay-fail' : 'gemini-overlay');
      const resolved = await fixture.resolve();
      fixture.resolve.mockResolvedValue({
        ...resolved,
        toolId: 'gemini-cli',
        launch: { ...resolved.launch, env: { ...resolved.launch.env, DROP_ME: 'remove-this' } },
      });
      let shapedHome: string | undefined;
      // The help command is an OS boundary; factory, shaping, composer and ACP subprocess remain real.
      const run: ExecService['run'] = async (request) => {
        shapedHome = request.env?.GEMINI_CLI_HOME;
        return {
          termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
          stdout: new TextEncoder().encode('--acp'), stderr: new Uint8Array(),
          stdoutTruncated: false, stderrTruncated: false,
        };
      };
      const signal = new AbortController().signal;
      const runtime = await createGeminiAgentRuntime({
        plugin: { id: 'gemini', version: '0.0.0' }, agent: { id: 'gemini' }, signal,
      });
      // This fixture supplies only capabilities the native factory consumes, with the real host composer.
      const context = {
        signal,
        services: { exec: { run, readEnvironment: () => ({}) } },
        protocols: { acp: { open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) =>
          createPublicAcpSession(request, options, fixture.dependencies) } },
      } as unknown as AgentSessionRuntimeContext;
      if (!runtime.sessions) throw new Error('Gemini must expose sessions');
      const values: Record<string, string> = {
        HOME: sourceHome, GEMINI_CLI_HOME: sourceHome, XDG_CONFIG_HOME: path.join(sourceHome, '.config'),
        HAPPIER_GEMINI_ACP_AUTH_METHOD: 'vertex-ai', GOOGLE_CLOUD_PROJECT: 'fixture-project',
        GOOGLE_CLOUD_LOCATION: 'fixture-location', GEMINI_CAPTURE: capturePath,
      };
      for (const key of unset) delete values[key];
      const opening = runtime.sessions.open({
        kind: 'create', sessionId: 'gemini-overlay', cwd: dir,
        launchEnvironment: {
          values,
          unset: [...unset, 'DROP_ME', 'GOOGLE_GENAI_USE_VERTEXAI'],
        },
      }, context);
      if (fail) {
        await expect(opening).rejects.toThrow('fixture initialization rejected');
        expect(shapedHome).toBeTruthy();
        expect(existsSync(shapedHome!)).toBe(false);
      } else {
        const session = await opening;
        try {
          expect(shapedHome).toBeTruthy();
          expect(shapedHome).not.toBe(sourceHome);
          expect(JSON.parse(readFileSync(capturePath, 'utf8'))).toEqual({
            home: shapedHome, cliHome: shapedHome, xdgHome: path.join(shapedHome!, '.config'),
            settings: { theme: 'dark' }, authExists: false, dropped: null, vertex: '1',
          });
          expect(existsSync(shapedHome!)).toBe(true);
        } finally {
          await session.dispose();
          await session.dispose();
        }
        expect(existsSync(shapedHome!)).toBe(false);
      }
      expect(JSON.parse(readFileSync(sourceSettings, 'utf8'))).toEqual(originalSettings);
    });
  });

  it('keeps the first Gemini turn on the opened runtime when the admitted permission matches launch', async () => {
    await withTempDir('happier-gemini-first-turn-', async dir => {
      const fixture = createFixture(dir, 'completed');
      const { launch } = await fixture.resolve();
      const pluginId = GEMINI_PLUGIN_MANIFEST.id;
      const agent = PluginAgentContributionV2Schema.parse(GEMINI_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'gemini'));
      if (!('primary' in agent) || agent.primary !== 'sessions') throw new Error('Expected the Gemini Session Agent');
      const lease = { ...createLease(agent.id), pluginId };
      const runtime = await createGeminiAgentRuntime({
        plugin: { id: pluginId, version: GEMINI_PLUGIN_MANIFEST.version }, agent: { id: agent.id }, signal: lease.retirementSignal,
      });
      const services = createUnavailablePluginServices();
      const base = createExternalContributionFixtures(agent.id);
      const bundledSource = { pluginId, provenance: 'first_party', source: { kind: 'bundled' } } as const;
      const plan = await createNativeAgentRuntimeSessionPlanFixture({
        backend: { ...base.backend, ...bundledSource },
        agent: { ...base.agent, ...bundledSource, richDefinition: {
          provenance: 'first_party', definition: { ...base.agent.richDefinition.definition, capabilities: agent.capabilities },
        } },
        runtime, lease,
        createSessionHostServiceOwners: createSessionHostServiceOwners,
        createInvocationServices: async ({ signal }) => ({ ...services, exec: createStablePluginExecService({
          signal, isOccurrenceCurrent: () => true, inheritedEnvironment: {},
          resolveExecutable: async () => ({ command: process.execPath, args: ['-e', 'process.stdout.write("--acp")', '--'] }),
          resolvePath: async () => dir, prepareAgentNativeLaunch: async () => undefined,
        }) }),
        resolveAcpHostLaunch: () => ({
          command: launch.executablePath, args: launch.args, env: launch.env, unsetEnv: [], timeouts: {},
        }),
        sessionInput: buildPluginSessionBindingInput({
          credentials: { token: 'test-token', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
          directory: dir, backendTarget: { kind: 'backend', backendId: agent.id }, permissionMode: 'read-only',
          environmentVariables: { HOME: dir, GEMINI_CLI_HOME: dir, GEMINI_API_KEY: 'fixture-gemini-key' },
        }),
      });
      const { operations } = await plan.config.createSessionRuntime({
        directory: dir, metadata: {}, machineId: 'machine-1', session: createNativeSessionClientTestPort('gemini-first-turn'),
        transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
        getPermissionMode: () => 'read-only', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
      } as never);
      const events: unknown[] = [];
      const unsubscribe = operations.subscribeRuntimeEvents(event => events.push(event));
      try {
        await expect(operations.updateSessionRuntimeConfig({ permissionMode: 'read-only' }))
          .resolves.toEqual({ status: 'applied', timing: 'current_window' });
        await operations.sendTurnPrompt('first Gemini input', { localId: 'gemini-input', turnId: 'gemini-turn' });
        await operations.waitForTurnCompletion();
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'gemini-turn' }));
      } finally {
        unsubscribe();
        await operations.resetOrDisposeRuntime();
      }
    });
  });

  it('applies Gemini approval and Plan changes to the opened ACP Session', async () => {
    await withTempDir('happier-gemini-approval-modes-', async dir => {
      const fixture = createFixture(dir, 'configuration-update-gemini');
      const resolved = await fixture.resolve();
      fixture.resolve.mockResolvedValue({ ...resolved, toolId: 'gemini-cli' });
      const { signal } = fixture.dependencies;
      const runtime = await createGeminiAgentRuntime({
        plugin: { id: GEMINI_PLUGIN_MANIFEST.id, version: GEMINI_PLUGIN_MANIFEST.version }, agent: { id: 'gemini' }, signal,
      });
      if (!runtime.sessions) throw new Error('Gemini must expose sessions');
      const run: ExecService['run'] = async () => ({
        termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
        stdout: new TextEncoder().encode('--acp'), stderr: new Uint8Array(),
        stdoutTruncated: false, stderrTruncated: false,
      });
      const context = {
        signal,
        services: { exec: { run, readEnvironment: () => ({}) } },
        protocols: { acp: { open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) =>
          createPublicAcpSession(request, options, { ...fixture.dependencies, agentId: 'gemini' }) } },
      } as unknown as AgentSessionRuntimeContext;
      const session = await runtime.sessions.open({
        kind: 'create', sessionId: 'gemini-approval-modes', cwd: dir,
        launchEnvironment: { values: { HOME: dir, GEMINI_CLI_HOME: dir, GEMINI_API_KEY: 'fixture-gemini-key' }, unset: [] },
      }, context);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(event));
      try {
        const changes = [
          { permissionIntent: 'safe-yolo', modeId: null, nativeMode: 'autoEdit' },
          { permissionIntent: 'safe-yolo', modeId: 'plan', nativeMode: 'plan' },
          { permissionIntent: 'default', modeId: null, nativeMode: 'default' },
        ] as const;
        for (const [index, { permissionIntent, modeId, nativeMode }] of changes.entries()) {
          const updatedAtMs = index + 1;
          await expect(session.updateConfiguration?.({
            mode: { value: modeId, updatedAtMs }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: permissionIntent, updatedAtMs }, options: {},
          })).resolves.toMatchObject({ status: 'applied' });
          events.length = 0;
          await session.send({ inputIds: [`gemini-${index}`], input: { text: 'report approval mode' },
            delivery: { kind: 'newTurn', turnId: `gemini-turn-${index}` } });
          await collectUntil(events, 'turn-complete');
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta',
            text: JSON.stringify({ selectedMode: nativeMode, selectedModel: null, selectedOptions: {} }),
          }));
        }
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { policy: 'canonical', override: undefined },
    { policy: 'authored override', override: '{"*":"allow"}' },
  ])('checks Kilo first-turn read-only policy against the $policy launch', async ({ override }) => {
    await withTempDir('happier-kilo-first-turn-', async dir => {
      const fixture = createFixture(dir, 'completed');
      const { launch } = await fixture.resolve();
      const pluginId = KILO_PLUGIN_MANIFEST.id;
      const agent = PluginAgentContributionV2Schema.parse(KILO_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'kilo'));
      if (!('primary' in agent) || agent.primary !== 'sessions') throw new Error('Expected the Kilo Session Agent');
      const lease = { ...createLease(agent.id), pluginId };
      const runtime = await createKiloAgentRuntime({
        plugin: { id: pluginId, version: KILO_PLUGIN_MANIFEST.version }, agent: { id: agent.id }, signal: lease.retirementSignal,
      });
      const services = createUnavailablePluginServices();
      const base = createExternalContributionFixtures(agent.id);
      const bundledSource = { pluginId, provenance: 'first_party', source: { kind: 'bundled' } } as const;
      const plan = await createNativeAgentRuntimeSessionPlanFixture({
        backend: { ...base.backend, ...bundledSource },
        agent: { ...base.agent, ...bundledSource, richDefinition: {
          provenance: 'first_party', definition: { ...base.agent.richDefinition.definition, capabilities: agent.capabilities },
        } },
        runtime, lease,
        createSessionHostServiceOwners: createSessionHostServiceOwners,
        createInvocationServices: async ({ signal }) => ({ ...services, exec: createStablePluginExecService({
          signal, isOccurrenceCurrent: () => true, inheritedEnvironment: {},
          resolveExecutable: async () => { throw new Error('Unexpected managed executable'); },
          resolvePath: async () => dir, prepareAgentNativeLaunch: async () => undefined,
          systemTools: { resolve: async request => ({
            grantId: 'kilo-acp-fixture', toolId: request.toolId, displayName: 'Kilo ACP process fixture',
            source: 'system', executablePath: launch.executablePath,
            launch: { ...launch, kind: 'binary' },
          }) },
        }) }),
        sessionInput: buildPluginSessionBindingInput({
          credentials: { token: 'test-token', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
          directory: dir, backendTarget: { kind: 'backend', backendId: agent.id }, permissionMode: 'read-only',
          environmentVariables: { HOME: dir, ...(override ? { KILO_PERMISSION: override } : {}) },
        }),
      });
      const { operations } = await plan.config.createSessionRuntime({
        directory: dir, metadata: {}, machineId: 'machine-1', session: createNativeSessionClientTestPort('kilo-first-turn'),
        transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {},
        getPermissionMode: () => 'read-only', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
      } as never);
      const events: unknown[] = [];
      const unsubscribe = operations.subscribeRuntimeEvents(event => events.push(event));
      try {
        const sameIntentAt = Date.now() + 1;
        vi.setSystemTime(sameIntentAt);
        const sameIntent = await operations.updateSessionRuntimeConfig({ permissionMode: 'read-only' });
        if (override) {
          expect(sameIntent).toMatchObject({
            status: 'unsupported', diagnostic: { code: 'kilo_launch_permission_intent_unverified' },
          });
          return;
        }
        expect(sameIntent).toEqual({ status: 'applied', timing: 'current_window' });
        // Separate configuration revisions even when both requests finish in one clock tick.
        vi.setSystemTime(sameIntentAt + 1);
        await expect(operations.updateSessionRuntimeConfig({ permissionMode: 'yolo' }))
          .resolves.toMatchObject({ status: 'unsupported', diagnostic: { code: 'acp_permission_intent_update_requires_provider_restart' } });
        vi.useRealTimers();
        await operations.sendTurnPrompt('first Kilo input', { localId: 'kilo-input', turnId: 'kilo-turn' });
        await operations.waitForTurnCompletion();
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'kilo-turn' }));
      } finally {
        vi.useRealTimers();
        unsubscribe();
        await operations.resetOrDisposeRuntime();
      }
    });
  });

  it.each([
    { scope: 'session', requestErrorCode: 429 },
    { scope: 'run', requestErrorCode: 429 },
    { scope: 'session', requestErrorCode: -32603 },
  ] as const)('classifies Gemini numeric ACP failures through its native $scope codec ($requestErrorCode)', async ({ scope, requestErrorCode }) => {
    await withTempDir('happier-gemini-native-failure-', async dir => {
      const fixture = createFixture(dir, `gemini-request-error-${requestErrorCode}`);
      const promptCountPath = path.join(dir, 'prompt-count');
      const resolved = await fixture.resolve();
      fixture.resolve.mockResolvedValue({ ...resolved, toolId: 'gemini-cli' });
      const signal = new AbortController().signal;
      const runHelp: ExecService['run'] = async () => ({
        termination: { observed: { kind: 'exit', exitCode: 0 }, requestedBy: { kind: 'none' } },
        stdout: new TextEncoder().encode('--acp'), stderr: new Uint8Array(),
        stdoutTruncated: false, stderrTruncated: false,
      });
      const factory = await createGeminiAgentRuntime({
        plugin: { id: 'happier.agent.gemini', version: '0.0.0' }, agent: { id: 'gemini' }, signal,
      });
      // Only OS help and the ACP subprocess are external fakes; the native factory and composer are real.
      const protocols = { acp: {
          open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) => createPublicAcpSession(request, options, fixture.dependencies),
          openExecutionRunConversationV1: (request: Parameters<typeof createPublicAcpExecutionRunConversation>[0], options: AgentAcpRuntimeOptions) => createPublicAcpExecutionRunConversation(request, options, fixture.dependencies),
      } };
      const unavailableServices = createUnavailablePluginServices();
      const services = { ...unavailableServices, exec: { ...unavailableServices.exec, run: runHelp, readEnvironment: () => ({}) } };
      const sessions = factory.sessions;
      if (!sessions) throw new Error('Expected Gemini native Session');
      const opened = await (async () => {
        if (scope === 'session') {
          const agent = PluginAgentContributionV2Schema.parse(GEMINI_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'gemini'));
          const contextFixture = createAcpSessionRuntimeContextFixture({ agent, pluginId: 'happier.agent.gemini',
            sessionId: 'gemini-failure', directory: dir, signal, services, protocols });
          try {
            const session = await sessions.open({ kind: 'create', sessionId: 'gemini-failure', cwd: dir,
              launchEnvironment: { values: { HOME: dir, GEMINI_CLI_HOME: dir, GEMINI_API_KEY: 'fixture-gemini-key', PUBLIC_ACP_PROMPT_COUNT_PATH: promptCountPath }, unset: [] } }, contextFixture.context);
            return { native: session, session, disposeContext: () => contextFixture.dispose() };
          } catch (error) { await contextFixture.dispose(); throw error; }
        }
        const runs = (sessions?.open as AgentConversationOpener | undefined);
        if (!runs) throw new Error('Expected Gemini native Run');
        const contextFixture = createAcpExecutionRunRuntimeContextFixture({ pluginId: 'happier.agent.gemini', agentId: 'gemini',
          executionRunId: 'gemini-failure', directory: dir, signal, services, protocols });
        try {
          const request: AgentExecutionRunOpenRequest = { kind: 'create', runId: 'gemini-failure', cwd: dir,
            profile: { pluginId: 'happier.agent.gemini', localId: 'gemini' },
            input: { text: 'hello' }, localInputId: 'gemini-input',
            launchEnvironment: { values: { HOME: dir, GEMINI_CLI_HOME: dir, GEMINI_API_KEY: 'fixture-gemini-key', PUBLIC_ACP_PROMPT_COUNT_PATH: promptCountPath }, unset: [] } };
          const native = await openFiniteConversationFixture({ request, open: () => runs(request, contextFixture.context) });
          return { native, session: null, disposeContext: () => contextFixture.dispose() };
        } catch (error) { await contextFixture.dispose(); throw error; }
      })();
      const native = opened.native;
      const events: Array<AgentSessionRuntimeEvent | AgentExecutionRunEvent> = [];
      const subscription = native.watch(event => { events.push(event); });
      try {
        if (opened.session) {
          await opened.session.send({ inputIds: ['gemini-input'], input: { text: 'hello' }, delivery: { kind: 'newTurn', turnId: 'gemini-turn' } });
        }
        await waitForCondition(() => events.some(event => event.kind === 'input-rejected' || event.kind === 'turn-failed' || event.kind === 'run-failed'),
          { timeoutMs: 5000, intervalMs: 10, label: 'Gemini native numeric failure' });
        const failure = events.find(event => event.kind === 'input-rejected' || event.kind === 'turn-failed' || event.kind === 'run-failed');
        if (!failure || !('diagnostic' in failure) || !failure.diagnostic) throw new Error('Expected native failed diagnostic');
        expect(failure.diagnostic).toMatchObject({ code: 'acp_turn_failed', details: { requestErrorCode } });
        expect(failure.diagnostic.details).toMatchObject({ failureCause: {
          phase: 'turn', providerErrorCode: requestErrorCode,
        } });
        expect(readFileSync(promptCountPath, 'utf8')).toBe('1');
        // Provider failures end a turn; only protocol validation rejects input before effect.
        expect(events.some(event => event.kind === 'input-accepted')).toBe(scope === 'session');
        expect(events.some(event => event.kind === 'run-failed')).toBe(scope === 'run');
        expect(events.some(event => event.kind === 'run-complete')).toBe(false);
        expect(JSON.stringify(failure)).not.toContain('private-provider-token');
        const adapter = createGeminiConnectedServiceRuntimeAuthAdapter();
        const classification = adapter.classifyRuntimeAuthFailure({ target: { agentId: 'gemini' }, error: failure.diagnostic,
          selection: { kind: 'group', serviceId: 'happier.agent.gemini/gemini-account', groupId: 'current-group', activeProfileId: 'current-profile', generation: 3,
            credentialRevision: 'csr_abcdefghijklmnopqrstuv' } });
        if (requestErrorCode === 429) {
          expect(failure.diagnostic.details).toMatchObject({ runtimeAuthClassification: {
            kind: 'rate_limit', limitCategory: 'rate_limit', serviceId: 'happier.agent.gemini/gemini-account',
            profileId: null, groupId: null, source: 'structured_provider_error',
          } });
          expect(classification).toMatchObject({ kind: 'rate_limit', serviceId: 'happier.agent.gemini/gemini-account',
            profileId: 'current-profile', groupId: 'current-group', groupGeneration: 3, expectedCredentialRevision: 'csr_abcdefghijklmnopqrstuv' });
        } else {
          expect(failure.diagnostic.details).not.toHaveProperty('runtimeAuthClassification');
          expect(classification).toBeNull();
        }
      } finally {
        subscription.dispose();
        try { await native.dispose(); } finally { await opened.disposeContext(); }
      }
    });
  });

  it('composes VB4 launch environment, model, MCP, and plugin-owned static ACP policy', async () => {
    await withTempDir('happier-public-acp-vb4-', async (dir) => {
      const fixture = createFixture(dir, 'vb4');
      if (fixture.options.transport.kind !== 'stdio') {
        throw new Error('Expected the public ACP fixture to use stdio transport');
      }
      const options = {
        ...fixture.options,
        transport: {
          ...fixture.options.transport,
          env: { DROP_ME: 'transport-value' },
        },
        definition: {
          modelConfigOptionId: 'model',
          mcp: { policy: 'pass_through' },
          timeouts: {
            initMs: 2_000,
            idleMs: 20,
          },
          toolNameInference: {
            patterns: [{ name: 'read', patterns: ['read'], inputFields: ['locations'] }],
            unknownToolNames: ['Unknown tool'],
            investigationToolIdPatterns: ['index'],
            investigationToolKinds: ['investigation'],
          },
          stderrRules: {
            statusErrors: [{ includes: ['unauthorized'], detail: 'Authentication required.' }],
          },
        },
      } as const satisfies AgentAcpRuntimeOptions;
      const dependencies = {
        ...fixture.dependencies,
      };
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-vb4',
        cwd: dir,
        mcpServers: { happier: { command: 'happier-mcp', args: ['serve'] } },
        launchEnvironment: {
          values: {
            AUGMENT_SESSION_AUTH: 'host-authorized-auth',
            KEEP_ME: 'yes',
          },
          unset: ['DROP_ME'],
        },
        configuration: {
          mode: { value: null, updatedAtMs: 10 },
          model: { value: 'model-vb4', updatedAtMs: 11 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: { allowIndexing: { value: true, updatedAtMs: 13 } },
        },
      }, options, dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-vb4'],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'turn-vb4' },
        });
        await collectUntil(events, 'turn-complete');

        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            auth: 'host-authorized-auth',
            keep: 'yes',
            dropped: null,
            mcpServers: [{ name: 'happier', command: 'happier-mcp', args: ['serve'], env: [] }],
            selectedModel: 'model-vb4',
          }),
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-call',
          toolCallId: 'index-workspace-1',
          toolName: 'read',
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('opens the Antigravity ACP transport with its native MCP servers', async () => {
    await withTempDir('happier-public-acp-antigravity-mcp-', async (dir) => {
      const fixture = createFixture(dir, 'vb4');
      const agent = PluginAgentContributionV2Schema.parse(ANTIGRAVITY_PLUGIN_MANIFEST.contributes.agents?.[0]);
      const runtimeOptions = resolveAntigravityLaunch({}).options;
      const resolveSystemTool: PublicAcpComposerDependencies['systemTools']['resolve'] = async request => {
        const fixtureGrant = await fixture.resolve();
        return { ...fixtureGrant, toolId: request.toolId };
      };
      const events: AgentSessionRuntimeEvent[] = [];
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-antigravity-mcp',
        cwd: dir,
        mcpServers: { happier: { command: 'happier-mcp', args: ['serve'] } },
      }, runtimeOptions, {
        ...fixture.dependencies,
        pluginId: ANTIGRAVITY_PLUGIN_MANIFEST.id,
        agentId: 'antigravity',
        systemTools: { resolve: resolveSystemTool },
      });
      const subscription = session.watch((event) => { events.push(event); });

      try {
        await session.send({
          inputIds: ['input-antigravity-mcp'],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'turn-antigravity-mcp' },
        });
        await collectUntil(events, 'turn-complete');

        expect('tools' in agent.capabilities ? agent.capabilities.tools : undefined)
          .toEqual({ delivery: 'native_mcp' });
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            auth: null,
            keep: null,
            dropped: null,
            mcpServers: [{ name: 'happier', command: 'happier-mcp', args: ['serve'], env: [] }],
            selectedModel: null,
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([false, true])('applies newer native configuration fields through the canonical ACP session controls (launch-only enforcement=%s)', async (launchOnly) => {
    await withTempDir('happier-public-acp-configuration-update-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      const options = {
        ...fixture.options,
        definition: {
          modelConfigOptionId: 'model',
          ...(launchOnly ? {
            permissionModeArgv: {
              flag: '--approval-mode',
              map: { default: null, 'read-only': 'ask', 'safe-yolo': 'smart', yolo: 'bypass', plan: 'plan' },
            },
          } : {}),
          mcp: { policy: 'pass_through' },
        },
      } as const satisfies AgentAcpRuntimeOptions;
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-configuration-update',
        cwd: dir,
        configuration: {
          mode: { value: 'default', updatedAtMs: 10 },
          model: { value: 'model-initial', updatedAtMs: 11 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: { reviewDepth: { value: 'brief', updatedAtMs: 13 } },
        },
      }, options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.updateConfiguration?.({
          mode: { value: 'plan', updatedAtMs: 20 },
          model: { value: 'model-next', updatedAtMs: 21 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: { reviewDepth: { value: 'thorough', updatedAtMs: 22 } },
        })).resolves.toEqual({
          status: 'applied',
          changed: ['mode', 'model', 'options.reviewDepth'],
        });
        await expect(session.updateConfiguration?.({
          mode: { value: 'stale-mode', updatedAtMs: 19 },
          model: { value: 'stale-model', updatedAtMs: 20 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: { reviewDepth: { value: 'stale-depth', updatedAtMs: 21 } },
        })).resolves.toEqual({ status: 'applied', changed: [] });
        await expect(session.updateConfiguration?.({
          mode: { value: 'must-not-partially-apply', updatedAtMs: 30 },
          model: { value: 'model-next', updatedAtMs: 21 },
          permissionIntent: { value: 'read-only', updatedAtMs: 31 },
          options: { reviewDepth: { value: 'thorough', updatedAtMs: 22 } },
        })).resolves.toMatchObject({
          status: 'unsupported',
          diagnostic: { code: 'acp_permission_intent_update_requires_provider_restart' },
        });

        await session.send({
          inputIds: ['input-configuration-update'],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'turn-configuration-update' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            selectedMode: 'plan',
            selectedModel: 'model-next',
            selectedOptions: {
              model: 'model-next',
              reviewDepth: 'thorough',
            },
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['absent', 'declined', 'codec'] as const)('rejects an unlisted model independently of native model mapping (resolver=%s)', async resolver => {
    await withTempDir('happier-public-acp-declined-model-', async dir => {
      const fixture = createFixture(dir, 'projected-config-models');
      const configuration = { mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
        permissionIntent: { value: null, updatedAtMs: 1 }, options: {} };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'declined-model', cwd: dir, configuration }, {
        ...fixture.options, definition: { modelConfigOptionId: 'model', mcp: { policy: 'drop' },
          ...(resolver === 'absent' ? {} : { models: { projectModel: (_raw, normalized) => normalized,
            resolveModelUpdate: ({ modelId }) => resolver === 'codec' ? { modelId } : null } }) },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(event));
      try {
        expect(await session.updateConfiguration!({ ...configuration, model: { value: 'unlisted-model', updatedAtMs: 2 } }))
          .toMatchObject({ status: 'rejected', diagnostic: { code: 'acp_model_not_available' } });
        await session.send({ inputIds: ['declined-model'], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'declined-model' } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: JSON.stringify({
          selectedMode: null, selectedModel: null, selectedOptions: {},
        }) }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('composes public model-state projection and provider identity resolution through configuration updates', async () => {
    await withTempDir('happier-public-acp-projected-config-models-', async (dir) => {
      const fixture = createFixture(dir, 'projected-config-models');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-projected-config-models',
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 1 },
          model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: {},
        },
      }, {
        ...fixture.options,
        definition: {
          modelConfigOptionId: 'model',
          mcp: { policy: 'drop' },
          models: {
            projectModel: (_rawModel, normalizedModel) => normalizedModel,
            projectModelState: ({ normalizedModelState }) => ({
              currentModelId: `projected:${normalizedModelState.currentModelId}`,
              availableModels: normalizedModelState.availableModels.map((model) => ({
                ...model,
                id: `projected:${model.id}`,
              })),
            }),
            projectModelId: ({ modelId }) => `projected:${modelId}`,
            resolveModelUpdate: ({ modelId }) => ({
              modelId: modelId.replace(/^projected:/, ''),
            }),
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.updateConfiguration?.({
          mode: { value: null, updatedAtMs: 1 },
          model: { value: 'projected:model-b', updatedAtMs: 2 },
          permissionIntent: { value: null, updatedAtMs: 1 },
          options: {},
        })).resolves.toEqual({ status: 'applied', changed: ['model'] });
        expect(fixture.readModels().currentModelId).toBe('projected:model-b');

        await session.send({
          inputIds: ['input-projected-config-models'],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'turn-projected-config-models' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            selectedMode: null,
            selectedModel: 'model-b',
            selectedOptions: { model: 'model-b' },
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    ['default', null],
    ['read-only', 'ask'],
    ['safe-yolo', 'smart'],
    ['yolo', 'bypass'],
    ['plan', 'plan'],
  ] as const)('maps initial permission intent %s to ACP mode %s before the first prompt', async (permissionIntent, expectedMode) => {
    await withTempDir('happier-public-acp-permission-mode-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: `host-permission-${permissionIntent}`,
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 10 },
          model: { value: null, updatedAtMs: 11 },
          permissionIntent: { value: permissionIntent, updatedAtMs: 12 },
          options: {},
        },
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          permissionModeMapping: {
            default: null,
            'read-only': 'ask',
            'safe-yolo': 'smart',
            yolo: 'bypass',
            plan: 'plan',
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: [`input-${permissionIntent}`],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: `turn-${permissionIntent}` },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({ selectedMode: expectedMode, selectedModel: null, selectedOptions: {} }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });


  it.each([
    ['current', 'safe-yolo', 'preferred'],
    ['legacy', 'safe-yolo', 'legacy'],
    ['both', 'safe-yolo', 'preferred'],
    ['current', 'read-only', 'ask'],
    ['unmatched', 'safe-yolo', null],
  ] as const)('applies advertised permission candidates for %s / %s', async (version, permissionIntent, expectedMode) => {
    await withTempDir('happier-public-acp-permission-candidates-', async dir => {
      const fixture = createFixture(dir, `configuration-update-candidates-${version}`);
      const opening = createPublicAcpSession({
        kind: 'create', sessionId: 'host-permission-candidates', cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 1 }, model: { value: null, updatedAtMs: 1 },
          permissionIntent: { value: permissionIntent, updatedAtMs: 1 }, options: {},
        },
      }, { ...fixture.options, definition: { mcp: { policy: 'drop' }, permissionModeMapping: {
        default: null, 'read-only': 'ask', 'safe-yolo': ['preferred', 'legacy'],
      } } }, fixture.dependencies);
      if (expectedMode === null) {
        const failure = await opening.then(async session => {
          await session.dispose();
          return null;
        }, (error: unknown) => error);
        expect(failure).toMatchObject({ code: 'acp_permission_intent_unsupported',
          message: readSessionStartupFailurePreview('acp_permission_intent_unsupported') });
        return;
      }
      const session = await opening;
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(event));
      try {
        await session.send({ inputIds: ['permission-candidates'], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'permission-candidates' } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta',
          text: JSON.stringify({ selectedMode: expectedMode, selectedModel: null, selectedOptions: {} }),
        }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('applies only declared agent modes over the Antigravity permission mapping', async () => {
    await withTempDir('happier-public-acp-agent-modes-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update');
      // A raw approval mode persisted as a mode override by an earlier build resumes under permissions.
      let configuration: NonNullable<AgentSessionOpenRequest['configuration']> = {
        mode: { value: 'accept-edits', updatedAtMs: 10 },
        model: { value: null, updatedAtMs: 10 },
        permissionIntent: { value: 'safe-yolo', updatedAtMs: 10 },
        options: {},
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-agent-modes', cwd: dir, configuration }, {
        ...fixture.options,
        definition: { mcp: { policy: 'drop' }, permissionModeMapping: { default: null, 'read-only': 'ask', 'safe-yolo': 'smart', plan: 'plan' } },
      }, { ...fixture.dependencies, agentId: 'antigravity' });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      let sequence = 0;
      const expectProviderMode = async (selectedMode: string) => {
        events.length = 0;
        const turnId = `turn-agent-modes-${++sequence}`;
        await session.send({ inputIds: [`input-agent-modes-${sequence}`], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta',
          text: JSON.stringify({ selectedMode, selectedModel: null, selectedOptions: {} }) }));
      };
      try {
        await expectProviderMode('smart');
        configuration = { ...configuration, mode: { value: 'plan', updatedAtMs: 20 } };
        await session.updateConfiguration?.(configuration);
        await expectProviderMode('plan');
        configuration = { ...configuration, mode: { value: 'auto', updatedAtMs: 30 } };
        await session.updateConfiguration?.(configuration);
        await expectProviderMode('smart');
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('returns to the mode the Agent opened with when permissions go back to its default', async () => {
    await withTempDir('happier-public-acp-opened-mode-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update-input-policy');
      let configuration: NonNullable<AgentSessionOpenRequest['configuration']> = {
        mode: { value: 'plan', updatedAtMs: 10 }, model: { value: null, updatedAtMs: 10 },
        permissionIntent: { value: 'default', updatedAtMs: 10 }, options: {},
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-opened-mode', cwd: dir, configuration }, {
        ...fixture.options,
        definition: { mcp: { policy: 'drop' }, permissionModeMapping: { default: null, 'read-only': 'ask', plan: 'plan' } },
      }, { ...fixture.dependencies, agentId: 'codebuddy' });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      let sequence = 0;
      const expectProviderMode = async (selectedMode: string) => {
        events.length = 0;
        const turnId = `turn-opened-mode-${++sequence}`;
        await session.send({ inputIds: [`input-opened-mode-${sequence}`], input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta',
          text: JSON.stringify({ selectedMode, selectedModel: null, selectedOptions: {} }) }));
      };
      try {
        await expectProviderMode('plan');
        // Leaving Plan with Default permissions: the fixture Agent opened in its first mode.
        configuration = { ...configuration, mode: { value: null, updatedAtMs: 20 } };
        await session.updateConfiguration?.(configuration);
        await expectProviderMode('bypass');
        configuration = { ...configuration, permissionIntent: { value: 'read-only', updatedAtMs: 30 } };
        await session.updateConfiguration?.(configuration);
        await expectProviderMode('ask');
        configuration = { ...configuration, permissionIntent: { value: 'default', updatedAtMs: 40 } };
        await session.updateConfiguration?.(configuration);
        await expectProviderMode('bypass');
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['create', 'resume'] as const)('preserves explicit native mode precedence through %s, permission changes, and clear', async (kind) => {
    await withTempDir('happier-public-acp-mode-precedence-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update-clear-retry');
      let configuration: NonNullable<AgentSessionOpenRequest['configuration']> = {
        mode: { value: 'plan', updatedAtMs: 10 },
        model: { value: null, updatedAtMs: 10 },
        permissionIntent: { value: 'safe-yolo', updatedAtMs: 10 },
        options: {},
      };
      const request: AgentSessionOpenRequest = {
        ...(kind === 'create'
          ? { kind, sessionId: 'host-mode-precedence' }
          : { kind, sessionId: 'host-mode-precedence', providerSessionId: 'provider-restored' }),
        cwd: dir,
        configuration,
      };
      const session = await createPublicAcpSession(request, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          permissionModeMapping: {
            default: null, 'read-only': 'ask', 'safe-yolo': 'smart', yolo: 'bypass', plan: 'plan',
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      let sequence = 0;
      const expectProviderMode = async (selectedMode: string) => {
        events.length = 0;
        const turnId = `turn-mode-precedence-${++sequence}`;
        await session.send({
          inputIds: [`input-mode-precedence-${sequence}`],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({ selectedMode, selectedModel: null, selectedOptions: {} }),
        }));
      };
      try {
        await expectProviderMode('plan');
        configuration = {
          ...configuration,
          permissionIntent: { value: 'read-only', updatedAtMs: 20 },
        };
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['permissionIntent'],
        });
        await expectProviderMode('plan');

        configuration = { ...configuration, mode: { value: null, updatedAtMs: 30 } };
        await expect(session.updateConfiguration?.(configuration)).resolves.toMatchObject({
          status: 'rejected', diagnostic: { code: 'acp_configuration_update_failed' },
        });
        await expectProviderMode('plan');
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['mode'],
        });
        await expectProviderMode('ask');

        configuration = { ...configuration, mode: { value: 'review', updatedAtMs: 40 } };
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['mode'],
        });
        await expectProviderMode('review');

        configuration = {
          ...configuration,
          mode: { value: null, updatedAtMs: 35 },
          permissionIntent: { value: 'default', updatedAtMs: 50 },
        };
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['permissionIntent'],
        });
        await expectProviderMode('review');

        configuration = { ...configuration, mode: { value: null, updatedAtMs: 60 } };
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['mode'],
        });
        await expectProviderMode('review');

        configuration = {
          ...configuration,
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 70 },
        };
        await expect(session.updateConfiguration?.(configuration)).resolves.toEqual({
          status: 'applied', changed: ['permissionIntent'],
        });
        await expectProviderMode('smart');
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('launches Qwen with approval-mode enforcement before opening the ACP session', async () => {
    await withTempDir('happier-public-acp-qwen-permission-argv-', async (dir) => {
      await mkdir(path.join(dir, 'generated'), { recursive: true });
      const fixture = createFixture(dir, 'launch-argv');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-qwen-permission-argv',
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 10 },
          model: { value: null, updatedAtMs: 11 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: {},
        },
      }, {
        ...fixture.options,
        definition: QWEN_ACP_RUNTIME_DEFINITION,
      }, fixture.dependencies);
      try {
        const capturePath = path.join(dir, 'generated', 'generated.png');
        await waitForCondition(
          () => existsSync(capturePath),
          { timeoutMs: 5_000, intervalMs: 10, label: 'Qwen launch argv capture' },
        );
        expect(JSON.parse(readFileSync(capturePath, 'utf8'))).toEqual([
          '--approval-mode',
          'auto-edit',
        ]);
      } finally {
        await session.dispose();
      }
    });
  });

  it('fails closed before spawn when declared launch enforcement cannot map the requested permission intent', async () => {
    await withTempDir('happier-public-acp-permission-argv-unmapped-', async (dir) => {
      const fixture = createFixture(dir, 'launch-argv');
      await expect(createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-permission-argv-unmapped',
        cwd: dir,
        configuration: {
          mode: { value: null, updatedAtMs: 10 },
          model: { value: null, updatedAtMs: 11 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 12 },
          options: {},
        },
      }, {
        ...fixture.options,
        definition: {
          mcp: { policy: 'drop' },
          permissionModeArgv: {
            flag: '--approval-mode',
            map: { default: null },
          },
        },
      }, fixture.dependencies)).rejects.toThrow(
        "ACP permission intent 'safe-yolo' has no launch-time enforcement mapping.",
      );
      expect(fixture.resolve).not.toHaveBeenCalled();
    });
  });

  it('serializes overlapping configuration updates so an older provider response cannot win', async () => {
    await withTempDir('happier-public-acp-configuration-concurrent-', async (dir) => {
      const fixture = createFixture(dir, 'configuration-update-concurrent');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-configuration-concurrent',
        cwd: dir,
        configuration: {
          mode: { value: 'default', updatedAtMs: 10 },
          model: { value: null, updatedAtMs: 10 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 10 },
          options: {},
        },
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        const older = session.updateConfiguration?.({
          mode: { value: 'slow-old', updatedAtMs: 20 },
          model: { value: null, updatedAtMs: 10 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 10 },
          options: {},
        });
        const newer = session.updateConfiguration?.({
          mode: { value: 'newest', updatedAtMs: 30 },
          model: { value: null, updatedAtMs: 10 },
          permissionIntent: { value: 'safe-yolo', updatedAtMs: 10 },
          options: {},
        });
        await expect(Promise.all([older, newer])).resolves.toEqual([
          { status: 'applied', changed: ['mode'] },
          { status: 'applied', changed: ['mode'] },
        ]);

        await session.send({
          inputIds: ['input-configuration-concurrent'],
          input: { text: 'report configuration' },
          delivery: { kind: 'newTurn', turnId: 'turn-configuration-concurrent' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            selectedMode: 'newest',
            selectedModel: null,
            selectedOptions: {},
          }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('routes ACP tool approval through the public current-session interaction service', async () => {
    await withTempDir('happier-public-acp-permission-', async (dir) => {
      const fixture = createFixture(dir, 'permission');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-permission',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-permission'],
          input: { text: 'run pwd' },
          delivery: { kind: 'newTurn', turnId: 'turn-permission' },
          verifiedPresentOwner: true,
          causalPermissionAuthority: {
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'read-only',
          },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');

        expect(fixture.requestInteraction).toHaveBeenCalledTimes(1);
        expect(fixture.requestInteraction).toHaveBeenCalledWith({
          kind: 'approval',
          title: 'Allow execute?',
          subject: {
            kind: 'tool',
            name: 'execute',
            input: { command: 'pwd' },
          },
          allowSessionPersistence: true,
          nativeChoices: {
            requirementId: expect.any(String),
            source: 'acp',
            choices: [
              { id: 'allow-once', label: 'Allow once', scope: 'once', decision: 'approved',
                response: { approved: true, decision: 'approved' } },
              { id: 'allow-session', label: 'Allow for session', scope: 'localPersistent', decision: 'approved',
                response: { approved: true, decision: 'approved' } },
              { id: 'reject-once', label: 'Deny', scope: 'once', decision: 'denied',
                response: { approved: false, decision: 'denied' } },
            ],
          },
        }, expect.objectContaining({
          signal: expect.any(AbortSignal),
          permissionContext: {
            turnId: 'turn-permission',
            causalPermissionAuthority: {
              kind: 'admittedSessionInputV1',
              admittedPermissionCeiling: 'read-only',
            },
            followsSessionPolicy: true,
          },
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-permission',
          text: JSON.stringify({ outcome: { outcome: 'selected', optionId: 'allow-once' } }),
        }));
        const toolCalls = events.filter((event) => event.kind === 'tool-call');
        expect(new Set(toolCalls.map((event) => event.toolCallId))).toEqual(new Set(['tool-call-1']));
        for (const event of toolCalls) {
          expect(event).toMatchObject({
            turnId: 'turn-permission',
            toolName: 'execute',
            input: expect.objectContaining({ command: 'pwd' }),
          });
          expect(event.sequence).toBeLessThan(events.find((candidate) => candidate.kind === 'turn-complete')!.sequence);
        }
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { agentId: 'kimi', manifest: KIMI_PLUGIN_MANIFEST, vendorFactory: createKimiAgentRuntime, options: KIMI_PLAN_REVIEW_OPTIONS },
    { agentId: 'codebuddy', manifest: CODEBUDDY_PLUGIN_MANIFEST, vendorFactory: createCodeBuddyAgentRuntime, options: CODEBUDDY_PLAN_REVIEW_OPTIONS },
  ])('answers each $agentId plan-review occurrence with its exact native choice', async ({ agentId, manifest, vendorFactory, options }) => {
    const scenario = `${agentId}-plan-review`;
    await withTempDir(`happier-public-acp-${scenario}-`, async (dir) => {
      const fixture = createFixture(dir, scenario);
      const signal = fixture.dependencies.signal;
      const pluginId = manifest.id;
      const factory = await vendorFactory({
        plugin: { id: pluginId, version: '0.0.0' }, agent: { id: agentId }, signal,
      });
      const agent = PluginAgentContributionV2Schema.parse(manifest.contributes.agents?.find(agent => agent.id === agentId));
      const services = createUnavailablePluginServices();
      const contextFixture = createAcpSessionRuntimeContextFixture({ agent, pluginId,
        sessionId: `host-${scenario}`, directory: dir, signal,
        services: { ...services, connectedAccounts: { ...services.connectedAccounts, async getBinding() { return null; } } },
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, {
            ...options, transport: fixture.options.transport, providerTurnSource: undefined,
          }, { ...fixture.dependencies, agentId, pluginId }),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, fixture.dependencies),
        } },
      });
      try {
        const session = await factory.sessions!.open({ kind: 'create', sessionId: `host-${scenario}`, cwd: dir }, contextFixture.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(event));
        const requirementIds = new Set<string>();
        try {
          for (const option of options) {
            const turnId = `turn-${option.optionId}`;
            fixture.requestInteraction.mockImplementationOnce(async request => {
              const requirementId = request.nativeChoices!.requirementId;
              requirementIds.add(requirementId);
              const nativeChoice = { requirementId, choiceId: option.optionId };
              return option.kind !== 'reject_once'
                ? { requestId: turnId, kind: 'approval', status: 'approved', nativeChoice }
                : { requestId: turnId, kind: 'approval', status: 'declined', nativeChoice };
            });
            await expect(session.send({
              inputIds: [`input-${option.optionId}`],
              input: { text: 'Review the plan' },
              delivery: { kind: 'newTurn', turnId },
              causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
            })).resolves.toEqual({ status: 'admitted' });
            await waitForCondition(() => events.some(event => event.kind === 'turn-complete' && event.turnId === turnId),
              { timeoutMs: 5_000, intervalMs: 10, label: `Plan choice ${option.optionId}` });
            expect(fixture.requestInteraction).toHaveBeenLastCalledWith(expect.objectContaining({
              subject: { kind: 'tool', name: 'ExitPlanMode', input: { plan: PLAN_REVIEW_BODY } },
              allowSessionPersistence: false,
              nativeChoices: { source: 'acp', requirementId: expect.any(String), choices: options.map(choice => ({
                id: choice.optionId, label: choice.name, scope: choice.kind === 'allow_always' ? 'localPersistent' : 'once',
                decision: choice.kind !== 'reject_once' ? 'approved' : 'denied',
                response: { approved: choice.kind !== 'reject_once', decision: choice.kind !== 'reject_once' ? 'approved' : 'denied' },
              })) },
            }), expect.objectContaining({ permissionContext: expect.objectContaining({ turnId }) }));
            expect(events).toContainEqual(expect.objectContaining({
              kind: 'tool-call', turnId, toolName: 'ExitPlanMode',
              input: expect.objectContaining({ plan: PLAN_REVIEW_BODY }),
            }));
            expect(events).toContainEqual(expect.objectContaining({
              kind: 'message-delta', turnId,
              text: JSON.stringify({ outcome: { outcome: 'selected', optionId: option.optionId }, planReviewCancelled: false }),
            }));
          }
          expect(requirementIds.size).toBe(options.length);
        } finally {
          subscription.dispose();
          await session.dispose();
        }
      } finally {
        await contextFixture.dispose();
      }
    });
  });

  it('keeps public turns distinct when ACP reuses a tool-call id', async () => {
    await withTempDir('happier-public-acp-permission-correlation-', async (dir) => {
      const fixture = createFixture(dir, 'permission');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-permission-correlation',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-permission-first'],
          input: { text: 'run pwd first' },
          delivery: { kind: 'newTurn', turnId: 'turn-permission-first' },
          causalPermissionAuthority: {
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'read-only',
          },
        });
        await collectUntil(events, 'turn-complete');

        await session.send({
          inputIds: ['input-permission-second'],
          input: { text: 'run pwd second' },
          delivery: { kind: 'newTurn', turnId: 'turn-permission-second' },
          causalPermissionAuthority: {
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'read-only',
          },
        });
        await waitForCondition(
          () => events.filter((event) => event.kind === 'turn-complete').length === 2,
          { timeoutMs: 5_000, intervalMs: 10, label: 'second correlated ACP permission turn' },
        );

        const completedTurns = events.flatMap((event) => (
          event.kind === 'turn-complete' ? [event.turnId] : []
        ));
        expect(completedTurns).toEqual([
          'turn-permission-first',
          'turn-permission-second',
        ]);
        expect(fixture.requestInteraction).toHaveBeenCalledTimes(2);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('maps create and an official completed turn into one ordered public lifecycle', async () => {
    await withTempDir('happier-public-acp-completed-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-session',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-1'],
          input: { text: 'hello' },
          delivery: { kind: 'newTurn', turnId: 'turn-1' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');

        expect(events.map(event => event.kind)).toEqual([
          'provider-session-id',
          'input-accepted',
          'turn-start',
          'message-delta',
          'turn-complete',
        ]);
        expect(events).toEqual(expect.arrayContaining([
          expect.objectContaining({
            kind: 'provider-session-id',
            providerSessionId: 'provider-created',
          }),
          expect.objectContaining({
            kind: 'input-accepted',
            inputIds: ['input-1'],
          }),
          expect.objectContaining({
            kind: 'message-delta',
            turnId: 'turn-1',
            text: 'hello from ACP',
          }),
        ]));
        const invariant = createAgentSessionTurnInvariant({ sessionId: 'host-session' });
        expect(events.map((event) => invariant.observe(event).status)).toEqual(events.map(() => 'accepted'));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-start', startedBy: 'host' }));
        expect(events.filter((event) => event.kind === 'input-accepted')).toHaveLength(1);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('maps protocol validation rejection before provider effect to input-rejected', async () => {
    await withTempDir('happier-public-acp-prompt-rejected-', async (dir) => {
      const fixture = createFixture(dir, 'prompt-rejected-before-effect');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-prompt-rejected',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-prompt-rejected'],
          input: { text: 'reject this' },
          delivery: { kind: 'newTurn', turnId: 'turn-prompt-rejected' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'input-rejected');

        expect(events).toContainEqual(expect.objectContaining({
          kind: 'input-rejected',
          inputIds: ['input-prompt-rejected'],
          retryable: true,
          diagnostic: expect.objectContaining({
            code: 'acp_input_rejected_before_effect',
            message: 'prompt rejected before effect',
          }),
        }));
        expect(events.some((event) => event.kind === 'input-accepted')).toBe(false);
        expect(events.some((event) => event.kind === 'turn-start')).toBe(false);
        expect(JSON.stringify(events)).not.toMatch(/private-api-token|private-error-data/u);
        const history: Array<{ body: ACPMessageData; meta?: Record<string, unknown> }> = [];
        const project = createRuntimeFailureTranscriptProjector({ provider: 'test-agent', providerName: 'Test Agent', session: {
          sessionId: 'host-prompt-rejected', enqueueAgentMessageCommitted: async (provider, body, options) => {
            TranscriptRawAgentContentV1Schema.parse({ type: 'acp', agentId: provider, data: body });
            history.push({ body, meta: options.meta });
            return { persisted: true, delivered: false };
          },
        } });
        for (const event of events) await project(event);
        expect(history).toMatchObject([{ body: { type: 'message', message: 'Test Agent input rejected: This message was not accepted: prompt rejected before effect. Change it, then send again.' },
          meta: { runtimeIssueCode: 'acp_input_rejected_before_effect', runtimeIssueRequestErrorCode: -32602 } }]);
        expect(JSON.stringify(history[0]!.meta)).not.toContain('prompt rejected before effect');
        expect(history.some(row => row.body.type === 'turn_failed')).toBe(false);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['opencode-quota-error', 'opencode-generation-error', 'prompt-connection-rejected', 'prompt-long-rejected'])(
    'settles a terminal prompt-processing error without output as a failed turn (%s)', async scenario => {
      await withTempDir('happier-public-acp-provider-error-', async dir => {
        const fixture = createFixture(dir, scenario);
        const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-provider-error', cwd: dir },
          fixture.options, fixture.dependencies);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => { events.push(event); });
        try {
          await session.send({ inputIds: ['provider-error-input'], input: { text: 'hello' },
            delivery: { kind: 'newTurn', turnId: 'provider-error-turn' } });
          await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'input-rejected'),
            { timeoutMs: 5000, intervalMs: 10, label: 'terminal prompt error' });
          expect(events.map(event => event.kind)).toEqual([
            'provider-session-id', 'input-accepted', 'turn-start', 'turn-failed',
          ]);
          const failure = events.find(event => event.kind === 'turn-failed');
          if (!failure || failure.kind !== 'turn-failed') throw new Error('Expected a failed provider turn');
          expect(failure.diagnostic).toMatchObject({ code: 'acp_turn_failed', details: { requestErrorCode: -32603 } });
          const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failure.diagnostic });
          if (scenario === 'opencode-quota-error') {
            expect(issue).toMatchObject({ source: 'usage_limit', usageLimit: { limitCategory: 'usage_limit' } });
          } else if (scenario === 'opencode-generation-error') {
            expect(failure.diagnostic.message).toContain('Cannot connect to API: Unable to connect. Is the computer able to access the url?');
            expect(issue.source).not.toBe('usage_limit');
          }
          const invariant = createAgentSessionTurnInvariant({ sessionId: 'host-provider-error' });
          expect(events.map(event => invariant.observe(event).status)).toEqual(events.map(() => 'accepted'));
          const history: ACPMessageData[] = [];
          const project = createRuntimeFailureTranscriptProjector({ provider: 'test-agent', providerName: 'Test Agent', session: {
            sessionId: 'host-provider-error', enqueueAgentMessageCommitted: async (_provider, body) => {
              history.push(body);
              return { persisted: true, delivered: false };
            },
          } });
          for (const event of events) await project(event);
          expect(history).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'turn_failed' })]));
          expect(JSON.stringify({ events, history })).not.toMatch(/private-api-token|private-error-data/u);
        } finally { subscription.dispose(); await session.dispose(); }
      });
    },
  );

  it('settles consumed input before publishing a failed turn after provider output', async () => {
    await withTempDir('happier-public-acp-prompt-ambiguous-', async (dir) => {
      const fixture = createFixture(dir, 'prompt-rejected-after-update');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-prompt-ambiguous',
        cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-prompt-ambiguous'],
          input: { text: 'maybe accepted' },
          delivery: { kind: 'newTurn', turnId: 'turn-prompt-ambiguous' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-failed');

        expect(events.map(event => event.kind)).toEqual([
          'provider-session-id',
          'input-accepted',
          'turn-start',
          'message-delta',
          'turn-failed',
        ]);
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-prompt-ambiguous',
          text: 'provider output before rejected response',
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'input-accepted', inputIds: ['input-prompt-ambiguous'],
          delivery: { kind: 'newTurn', turnId: 'turn-prompt-ambiguous' },
        }));
        expect(events.some((event) => event.kind === 'input-custody-unknown')).toBe(false);
        const invariant = createAgentSessionTurnInvariant({ sessionId: 'host-prompt-ambiguous' });
        expect(events.map((event) => invariant.observe(event).status)).toEqual(events.map(() => 'accepted'));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-start', startedBy: 'host' }));
        const history: ACPMessageData[] = [];
        const project = createRuntimeFailureTranscriptProjector({ provider: 'test-agent', providerName: 'Test Agent', session: {
          sessionId: 'host-prompt-ambiguous', enqueueAgentMessageCommitted: async (provider, body) => {
            TranscriptRawAgentContentV1Schema.parse({ type: 'acp', agentId: provider, data: body });
            history.push(body);
            return { persisted: true, delivered: false };
          },
        } });
        for (const event of events) await project(event);
        expect(history).toContainEqual({ type: 'message', message: 'Test Agent turn failed: prompt response lost after output' });
        expect(history).toContainEqual({ type: 'turn_failed', id: 'turn-prompt-ambiguous' });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['after-output', 'before-effect', 'refused'] as const)('streams a successor reply after a settled prompt failure (%s)', async failurePhase => {
    await withTempDir('happier-public-acp-recovery-', async dir => {
      const fixture = createFixture(dir, `prompt-recovery-${failurePhase}`);
      const sessionId = 'host-prompt-recovery';
      const session = await createPublicAcpSession({ kind: 'create', sessionId, cwd: dir }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const invariant = createAgentSessionTurnInvariant({ sessionId });
      const subscription = session.watch(event => {
        events.push(event);
        expect(invariant.observe(event).status).toBe('accepted');
      });
      try {
        await session.send({ inputIds: ['failed-input'], input: { text: 'first prompt' },
          delivery: { kind: 'newTurn', turnId: 'failed-turn' } });
        await collectUntil(events, failurePhase === 'before-effect' ? 'input-rejected' : 'turn-failed');
        await session.send({ inputIds: ['resend-input'], input: { text: 'resend after recovery' },
          delivery: { kind: 'newTurn', turnId: 'recovered-turn' } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId: 'recovered-turn', text: 'recovered reply' }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'input-accepted', inputIds: ['resend-input'],
          delivery: { kind: 'newTurn', turnId: 'recovered-turn' } }));
        expect(events.filter(event => event.kind === 'input-custody-unknown')).toEqual([]);
        expect(events.filter(event => event.kind === 'turn-complete')).toEqual([
          expect.objectContaining({ turnId: 'recovered-turn' }),
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('preserves unknown input custody without starting a turn when no provider effect is observed', async () => {
    await withTempDir('happier-public-acp-effect-unobserved-', async (dir) => {
      const fixture = createFixture(dir, 'prompt-effect-unobserved');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-effect-unobserved', cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-unobserved'], input: { text: 'unknown effect' },
          delivery: { kind: 'newTurn', turnId: 'turn-unobserved' },
        });
        await collectUntil(events, 'runtime-ended');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'input-custody-unknown', inputIds: ['input-unobserved'],
        }));
        expect(events.some((event) => event.kind === 'input-accepted' || event.kind.startsWith('turn-'))).toBe(false);
        const invariant = createAgentSessionTurnInvariant({ sessionId: 'host-effect-unobserved' });
        expect(events.map((event) => invariant.observe(event).status)).toEqual(events.map(() => 'accepted'));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('fails an admitted ACP turn before ending after a malformed publication', async () => {
    await withTempDir('happier-public-acp-malformed-publication-', async dir => {
      const fixture = createFixture(dir, 'malformed-publication');
      const sessionId = 'host-malformed-publication';
      const session = await createPublicAcpSession({ kind: 'create', sessionId, cwd: dir }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const invariant = createAgentSessionTurnInvariant({ sessionId });
      const observations: string[] = [];
      const subscription = session.watch(event => {
        events.push(event);
        observations.push(invariant.observe(event).status);
      });
      try {
        await session.send({ inputIds: ['malformed-input'], input: { text: 'begin' },
          delivery: { kind: 'newTurn', turnId: 'malformed-turn' } });
        await collectUntil(events, 'message-delta');
        await session.requestExtension('acme/malformed_publication', { sessionId: 'provider-created' });
        await collectUntil(events, 'runtime-ended');
        expect(events.filter(event => event.kind === 'turn-failed' || event.kind === 'runtime-ended')).toMatchObject([
          { kind: 'turn-failed', turnId: 'malformed-turn', diagnostic: { code: 'agent_runtime_event_invalid' } },
          { kind: 'runtime-ended', cause: 'protocolError', diagnostic: { code: 'agent_runtime_event_invalid' } },
        ]);
        expect(events.filter(event => event.kind === 'message-delta')).toMatchObject([{ text: 'accepted output' }]);
        expect(observations.every(status => status === 'accepted')).toBe(true);
        await expect(session.send({ inputIds: ['after-failure'], input: { text: 'must not reach ACP' },
          delivery: { kind: 'newTurn', turnId: 'after-failure' } })).resolves.toMatchObject({
          status: 'unavailable', retryable: false, diagnostic: { code: 'agent_runtime_event_invalid' },
        });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('terminalizes the public ACP producer when its lifecycle listener fails', async () => {
    await withTempDir('happier-public-acp-listener-failure-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-listener-failure', cwd: dir,
      }, fixture.options, fixture.dependencies);
      let observedProviderSession = false;
      session.watch((event) => {
        if (event.kind !== 'provider-session-id') return;
        observedProviderSession = true;
        throw new Error('listener failed');
      });

      try {
        await waitForCondition(
          () => observedProviderSession,
          { timeoutMs: 5_000, intervalMs: 10, label: 'public ACP listener failure' },
        );
        await expect(session.send({
          inputIds: ['input-after-listener-failure'],
          input: { text: 'must not reach ACP' },
          delivery: { kind: 'newTurn', turnId: 'turn-after-listener-failure' },
        })).resolves.toMatchObject({
          status: 'unavailable',
          diagnostic: { code: 'agent_runtime_event_listener_failed' },
          retryable: false,
        });
      } finally {
        await session.dispose();
      }
    });
  });

  it('does not join a blocked lifecycle listener during session disposal', async () => {
    await withTempDir('happier-public-acp-dispose-listener-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-dispose-listener', cwd: dir,
      }, fixture.options, fixture.dependencies);
      let listenerStarted = false;
      let releaseListener!: () => void;
      const listenerHeld = new Promise<void>((resolve) => {
        releaseListener = resolve;
      });
      session.watch(async (event) => {
        if (event.kind !== 'provider-session-id') return;
        listenerStarted = true;
        await listenerHeld;
      });
      await waitForCondition(
        () => listenerStarted,
        { timeoutMs: 5_000, intervalMs: 10, label: 'blocked public ACP listener' },
      );

      const disposal = Promise.resolve(session.dispose());
      const outcome = await Promise.race([
        disposal.then(() => 'disposed' as const),
        new Promise<'timedOut'>((resolve) => {
          setTimeout(() => resolve('timedOut'), 3_000);
        }),
      ]);
      releaseListener();
      await disposal;

      expect(outcome).toBe('disposed');
    });
  });

  it('maps follow-up and in-flight steer delivery without creating a second turn owner', async () => {
    await withTempDir('happier-public-acp-delivery-', async (dir) => {
      const completedFixture = createFixture(dir, 'completed');
      const completed = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-follow-up', cwd: dir,
      }, completedFixture.options, completedFixture.dependencies);
      const completedEvents: AgentSessionRuntimeEvent[] = [];
      const completedSubscription = completed.watch((event) => { completedEvents.push(event); });
      try {
        await completed.send({
          inputIds: ['input-first'],
          input: { text: 'first' },
          delivery: { kind: 'newTurn', turnId: 'turn-first' },
        });
        await collectUntil(completedEvents, 'turn-complete');
        await completed.send({
          inputIds: ['input-follow-up'],
          input: { text: 'follow up' },
          delivery: { kind: 'followUp', turnId: 'turn-follow-up', afterTurnId: 'turn-first' },
        });
        await waitForCondition(
          () => completedEvents.filter((event) => event.kind === 'turn-complete').length === 2,
          { timeoutMs: 5_000, intervalMs: 10, label: 'second public ACP completed turn' },
        );
        expect(completedEvents).toEqual(expect.arrayContaining([
          expect.objectContaining({
            kind: 'input-accepted',
            inputIds: ['input-follow-up'],
            delivery: { kind: 'followUp', turnId: 'turn-follow-up' },
          }),
          expect.objectContaining({
            kind: 'turn-start',
            turnId: 'turn-follow-up',
            causedByTurnId: 'turn-first',
          }),
        ]));
      } finally {
        completedSubscription.dispose();
        await completed.dispose();
      }

      const hangingFixture = createFixture(dir, 'permission-after-steer');
      const hanging = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-steer', cwd: dir,
      }, { ...hangingFixture.options, definition: PROMPT_STEERING_FIXTURE_DEFINITION }, hangingFixture.dependencies);
      const hangingEvents: AgentSessionRuntimeEvent[] = [];
      const hangingSubscription = hanging.watch((event) => { hangingEvents.push(event); });
      try {
        expect(hanging.inFlightSteerSupported).toBe(true);
        await hanging.send({
          inputIds: ['input-primary'],
          input: { text: 'primary' },
          delivery: { kind: 'newTurn', turnId: 'turn-primary' },
          verifiedPresentOwner: true,
          causalPermissionAuthority: {
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'safe-yolo',
          },
        });
        // This input carries no owner proof, so the turn stops following the Session mode.
        await hanging.send({
          inputIds: ['input-steer'],
          input: { text: 'steer' },
          delivery: { kind: 'steer', turnId: 'turn-primary' },
          causalPermissionAuthority: {
            kind: 'admittedSessionInputV1',
            admittedPermissionCeiling: 'read-only',
          },
        });
        await waitForCondition(
          () => hangingEvents.some((event) => (
            event.kind === 'input-accepted' && event.inputIds[0] === 'input-steer'
          )),
          { timeoutMs: 5_000, intervalMs: 10, label: 'public ACP steer acceptance' },
        );
        expect(hangingEvents).toContainEqual(expect.objectContaining({
          kind: 'input-accepted',
          inputIds: ['input-steer'],
          delivery: { kind: 'steer', turnId: 'turn-primary' },
        }));
        expect(hangingFixture.requestInteraction).toHaveBeenCalledWith(expect.objectContaining({
          kind: 'approval',
          allowSessionPersistence: true,
        }), expect.objectContaining({
          signal: expect.any(AbortSignal),
          permissionContext: {
            turnId: 'turn-primary',
            causalPermissionAuthority: {
              kind: 'admittedSessionInputV1',
              admittedPermissionCeiling: 'read-only',
            },
          },
        }));
        await waitForCondition(
          () => hangingEvents.some((event) => event.kind === 'turn-start'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'public ACP primary turn start after steer evidence' },
        );
        expect(hangingEvents.filter((event) => event.kind === 'turn-start')).toHaveLength(1);
        await collectUntil(hangingEvents, 'turn-complete');
      } finally {
        hangingSubscription.dispose();
        await hanging.dispose();
      }
    });
  });

  it.each([
    { scenario: 'late-invalid-steer', disposition: 'input-rejected' },
    { scenario: 'refused-steer', disposition: 'input-custody-unknown' },
    { scenario: 'unknown-stop-steer', disposition: 'input-custody-unknown' },
    { scenario: 'empty-steer', disposition: 'input-custody-unknown' },
    { scenario: 'renewed-idle-after-steer', disposition: 'input-custody-unknown' },
  ] as const)('settles only the $scenario input and completes the primary turn', async ({ scenario, disposition }) => {
    await withTempDir('happier-public-acp-steer-outcome-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const transport = scenario === 'renewed-idle-after-steer'
        ? { ...fixture.options.transport, timeouts: { ...fixture.options.transport.timeouts, idleMs: 120 } }
        : fixture.options.transport;
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-steer-outcome', cwd: dir },
        { transport, definition: PROMPT_STEERING_FIXTURE_DEFINITION }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' } });
        await waitForCondition(() => events.some((event) => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary output before steer' });
        await session.send({ inputIds: ['steer'], input: { text: 'steer' }, delivery: { kind: 'steer', turnId: 'turn-primary' } });
        await waitForCondition(() => events.some((event) => ['turn-complete', 'turn-failed', 'turn-cancelled'].includes(event.kind)),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary terminal event after steer' });
        expect(events).toContainEqual(expect.objectContaining({ kind: disposition, inputIds: ['steer'] }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'turn-primary' }));
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'input-accepted', inputIds: ['steer'] }));
        if (scenario === 'refused-steer' || scenario === 'unknown-stop-steer') {
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'primary still active' }));
        }
        if (scenario === 'renewed-idle-after-steer') {
          expect(events).toContainEqual(expect.objectContaining({
            kind: 'message-delta', text: 'output during the renewed quiet period',
          }));
        }
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([undefined, false, true])('honors the saved Account ACP steering declaration %s', async (supportsInFlightSteer) => {
    await withTempDir('happier-public-configured-acp-steer-', async (dir) => {
      const fixture = createFixture(dir, 'structured-steer');
      const backendId = 'configured-steer';
      const authored = applyAcpBackendUpsertV1({ settings: undefined, nowMs: 1, backend: {
        id: backendId, name: backendId, title: 'Configured ACP steer',
        launch: { kind: 'command', command: 'fixture-agent', args: [] },
        ...(supportsInFlightSteer === undefined ? {} : { capabilities: { supportsInFlightSteer } }),
      } });
      expect(authored).toMatchObject({ ok: true });
      if (!authored.ok) throw new Error('Configured ACP declaration must be authorable');
      const opened = openAcpCatalogContentV1({ mode: 'plain', material: null,
        content: { t: 'plain', v: JSON.parse(JSON.stringify({ v: 1, definitions: [authored.backend] })) },
      });
      if (opened.status !== 'opened') throw new Error('Configured ACP declaration must survive storage');
      const backend = resolveConfiguredAcpBackendFromAccountSettings({}, backendId, {
        status: 'ready', revision: 1, record: opened.record,
      });
      if (!backend) throw new Error('Configured ACP definition must resolve');
      const launchFacts = projectConfiguredAcpLaunchFacts(backendId, backend);
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-configured-steer', cwd: dir },
        { ...fixture.options, definition: configuredAcpRuntimeConfiguration(launchFacts) }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        expect(session.inFlightSteerSupported).toBe(supportsInFlightSteer === true);
        if (!supportsInFlightSteer) return;
        await session.send({ inputIds: ['primary'], input: { text: 'primary' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' } });
        await session.send({ inputIds: ['steer'], input: { text: 'steer' }, delivery: { kind: 'steer', turnId: 'turn-primary' } });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'input-accepted', inputIds: ['steer'] }));
        expect(events.filter((event) => event.kind === 'turn-start')).toHaveLength(1);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('preserves structured content when steering an active ACP turn', async () => {
    await withTempDir('happier-public-acp-structured-steer-', async (dir) => {
      const uploadDir = path.join(dir, '.happier', 'uploads', 'messages', 'steer');
      const uploadPath = path.join(uploadDir, 'image.png');
      const structuredUploadPath = '.happier/uploads/messages/steer/image.png';
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await mkdir(uploadDir, { recursive: true });
      await writeFile(uploadPath, bytes);
      const fixture = createFixture(dir, 'structured-steer');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-structured-steer', cwd: dir,
      }, { ...fixture.options, definition: PROMPT_STEERING_FIXTURE_DEFINITION }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-primary'],
          input: { text: 'primary' },
          delivery: { kind: 'newTurn', turnId: 'turn-primary' },
        });
        await session.send({
          inputIds: ['input-structured-steer'],
          input: {
            text: 'look again',
            structuredInput: {
              v: 1,
              imageInputs: [{
                id: 'steer-image',
                kind: 'localImage',
                path: structuredUploadPath,
                mimeType: 'image/png',
                sha256: createHash('sha256').update(bytes).digest('hex'),
                sizeBytes: bytes.length,
                provenance: { kind: 'sessionAttachmentUpload' },
              }],
            },
          },
          delivery: { kind: 'steer', turnId: 'turn-primary' },
        });
        await waitForCondition(() => events.some((event) => ['turn-complete', 'turn-failed', 'turn-cancelled'].includes(event.kind)),
          { timeoutMs: 5_000, intervalMs: 10, label: 'terminal event after structured steer' });
        expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-complete', turnId: 'turn-primary' }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta', text: 'primary output after the steer answered',
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-primary',
          text: JSON.stringify([
            { type: 'text', text: 'look again' },
            { type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' },
          ]),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['absorbed', 'dropped', 'unavailable'] as const)('honors declared steering capability and %s custody without echoing another user entry', async (outcome) => {
    await withTempDir('happier-public-acp-declared-steer-', async (dir) => {
      const fixture = createFixture(dir, `declared-steer-${outcome}`);
      const steer = {
        method: 'session/prompt',
        buildParams: ({ providerSessionId, content }: { providerSessionId: string; content: readonly JsonValue[] }) => ({
          sessionId: providerSessionId, prompt: [...content], _meta: { acme: { steer: true } },
        }),
        isSupported: (capabilities: JsonValue) => {
          const caps = capabilities as { _meta?: { acme?: { steering?: boolean } } };
          return caps._meta?.acme?.steering === true;
        },
        isAccepted: (response: JsonValue) => (response as { _meta?: { acme?: { steering?: string } } })._meta?.acme?.steering === 'absorbed',
        isRejected: (response: JsonValue) => (response as { _meta?: { acme?: { steering?: string } } })._meta?.acme?.steering === 'dropped',
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-declared-steer', cwd: dir }, {
        ...fixture.options, definition: { mcp: { policy: 'pass_through' }, delivery: { steer } },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' } });
        await waitForCondition(() => events.some(event => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'declared steer primary turn active' });
        const result = await session.send({ inputIds: ['steer'], input: { text: 'Instead reply steered.' }, delivery: { kind: 'steer', turnId: 'turn-primary' } });
        if (outcome === 'unavailable') {
          expect(result).toMatchObject({ status: 'unsupported', retryable: false });
          expect(events.some(event => event.kind === 'input-accepted' && event.inputIds.includes('steer'))).toBe(false);
        } else {
          expect(result.status).toBe('admitted');
          await collectUntil(events, 'turn-complete');
          if (outcome === 'absorbed') {
            await waitForCondition(() => events.some(event => event.kind === 'input-accepted' && event.inputIds.includes('steer')),
              { timeoutMs: 5_000, intervalMs: 10, label: 'declared steer input accepted' });
            expect(events.filter(event => event.kind === 'input-accepted' && event.inputIds.includes('steer'))).toHaveLength(1);
            expect(events.filter(event => event.kind === 'message-delta' && event.text === 'steered')).toHaveLength(1);
          } else {
            await session.drainPendingPublications();
            expect(events).toContainEqual(expect.objectContaining({ kind: 'input-rejected', inputIds: ['steer'], retryable: true }));
            expect(events.some(event => event.kind === 'input-custody-unknown')).toBe(false);
          }
          expect(events.filter(event => event.kind === 'turn-start')).toHaveLength(1);
          expect(events.filter(event => event.kind === 'message-delta' && event.text === 'Instead reply steered.')).toHaveLength(0);
        }
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('keeps a steer pending while the running prompt waits on a provider permission answer', async () => {
    await withTempDir('happier-public-acp-steer-during-permission-', async (dir) => {
      const fixture = createFixture(dir, 'permission');
      let answerApproval!: () => void;
      const approvalAnswered = new Promise<void>((resolve) => { answerApproval = resolve; });
      const approve = fixture.requestInteraction.getMockImplementation()!;
      fixture.requestInteraction.mockImplementationOnce(async (...args) => {
        await approvalAnswered;
        return await approve(...args);
      });
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-steer-permission', cwd: dir },
        { ...fixture.options, definition: PROMPT_STEERING_FIXTURE_DEFINITION }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'run pwd' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' },
          causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' } });
        await waitForCondition(() => fixture.requestInteraction.mock.calls.length === 1,
          { timeoutMs: 5_000, intervalMs: 10, label: 'provider permission request' });
        await expect(session.send({ inputIds: ['steer'], input: { text: 'steer' }, delivery: { kind: 'steer', turnId: 'turn-primary' } }))
          .resolves.toMatchObject({ status: 'rejected', retryable: true, diagnostic: { code: 'native_steer_requires_turn_admission' } });
        answerApproval();
        await collectUntil(events, 'turn-complete');
        await expect(session.send({ inputIds: ['late'], input: { text: 'late' }, delivery: { kind: 'steer', turnId: 'turn-primary' } }))
          .resolves.toMatchObject({ status: 'rejected', retryable: true, diagnostic: { code: 'native_steer_requires_turn_admission' } });
        expect(events.some((event) => event.kind === 'input-accepted' && event.inputIds[0] === 'steer')).toBe(false);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('preserves active input permission authority when steer projection refuses before write', async () => {
    await withTempDir('happier-public-acp-unrepresentable-steer-', async dir => {
      const fixture = createFixture(dir, 'permission-after-steer');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-steer', cwd: dir }, {
        ...fixture.options, definition: { mcp: { policy: 'drop' }, delivery: { steer: {
          method: 'acme/unsupported-steer', buildParams: () => null, isAccepted: () => false,
        } } },
      }, fixture.dependencies);
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' },
          verifiedPresentOwner: true,
          causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' } });
        await expect(session.send({ inputIds: ['unrepresentable'], input: { text: 'steer' }, delivery: { kind: 'steer', turnId: 'turn-primary' },
          causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' } })).resolves.toMatchObject({ status: 'unsupported' });
        await session.requestExtension('acme/probe_permission', { sessionId: session.getProviderSessionId() });
        expect(fixture.requestInteraction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ permissionContext: {
          turnId: 'turn-primary', causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
          followsSessionPolicy: true,
        } }));
      } finally { await session.dispose(); }
    });
  });

  it('restores the original permission authority after overlapping steers are rejected', async () => {
    await withTempDir('happier-public-acp-rejected-steers-', async (dir) => {
      const fixture = createFixture(dir, 'invalid-steers-then-permission');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-steer', cwd: dir },
        { ...fixture.options, definition: PROMPT_STEERING_FIXTURE_DEFINITION }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      const primaryAuthority = { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' } as const;
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' }, delivery: { kind: 'newTurn', turnId: 'turn-primary' },
          verifiedPresentOwner: true, causalPermissionAuthority: primaryAuthority });
        await waitForCondition(() => events.some(event => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary output before steers' });
        for (const inputId of ['first', 'second']) {
          await session.send({ inputIds: [inputId], input: { text: inputId }, delivery: { kind: 'steer', turnId: 'turn-primary' },
            causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'safe-yolo' } });
        }
        await waitForCondition(() => events.filter(event => event.kind === 'input-rejected').length === 2,
          { timeoutMs: 5_000, intervalMs: 10, label: 'both steers rejected before effect' });
        await session.requestExtension('acme/probe_permission', { sessionId: session.getProviderSessionId() });
        expect(fixture.requestInteraction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ permissionContext: {
          turnId: 'turn-primary', causalPermissionAuthority: primaryAuthority, followsSessionPolicy: true,
        } }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('uses a provider steer extension instead of a concurrent session prompt when configured', async () => {
    await withTempDir('happier-public-acp-provider-steer-', async (dir) => {
      const fixture = createFixture(dir, 'provider-steer');
      const structuredUploadPath = '.happier/uploads/messages/steer/image.png';
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await mkdir(path.dirname(path.join(dir, structuredUploadPath)), { recursive: true });
      await writeFile(path.join(dir, structuredUploadPath), bytes);
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-steer-fixture', cwd: dir,
      }, {
        ...fixture.options,
        definition: STEERING_FIXTURE_DEFINITION,
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-primary'],
          input: { text: 'primary' },
          delivery: { kind: 'newTurn', turnId: 'turn-primary' },
        });
        await waitForCondition(
          () => events.some((event) => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary turn active' },
        );

        await session.send({
          inputIds: ['input-steer'],
          input: { text: 'change direction', structuredInput: {
            v: 1,
            imageInputs: [{
              id: 'steer-image', kind: 'localImage', path: structuredUploadPath,
              mimeType: 'image/png', sha256: createHash('sha256').update(bytes).digest('hex'),
              sizeBytes: bytes.length, provenance: { kind: 'sessionAttachmentUpload' },
            }],
          } },
          delivery: { kind: 'steer', turnId: 'turn-primary' },
        });
        await collectUntil(events, 'turn-complete');

        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          channel: 'assistant',
          text: 'interjected=change direction;id=input-steer',
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify([
            { type: 'text', text: 'change direction' },
            { type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' },
          ]),
        }));
        expect(events).not.toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: 'wrong concurrent session prompt',
        }));
        expect(events.filter((event) => event.kind === 'turn-start')).toHaveLength(1);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('refuses provider steer dispatch when host currentness retires during prompt projection', async () => {
    await withTempDir('happier-public-acp-retired-extension-steer-', async (dir) => {
      const fixture = createFixture(dir, 'provider-steer');
      let current = true;
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-steer-fixture', cwd: dir,
      }, { ...fixture.options, definition: STEERING_FIXTURE_DEFINITION }, {
        ...fixture.dependencies, isCurrent: () => current,
      });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' },
          delivery: { kind: 'newTurn', turnId: 'turn-primary' } });
        await waitForCondition(
          () => events.some((event) => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary turn active' },
        );
        const steer = session.send({ inputIds: ['retired-steer'], input: { text: 'change direction' },
          delivery: { kind: 'steer', turnId: 'turn-primary' } });
        current = false;
        await expect(steer).resolves.toMatchObject({
          status: 'unavailable', diagnostic: { code: 'acp_runtime_unavailable' },
        });
      } finally {
        current = true;
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('rejects untrusted images before a provider steer extension can accept the input', async () => {
    await withTempDir('happier-public-acp-untrusted-extension-steer-', async (dir) => {
      const fixture = createFixture(dir, 'provider-steer');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-steer-fixture', cwd: dir,
      }, { ...fixture.options, definition: STEERING_FIXTURE_DEFINITION }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({ inputIds: ['primary'], input: { text: 'primary' },
          delivery: { kind: 'newTurn', turnId: 'turn-primary' } });
        await waitForCondition(
          () => events.some((event) => event.kind === 'message-delta' && event.text === 'primary active'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'primary turn active' },
        );
        await expect(session.send({
          inputIds: ['untrusted'],
          input: { text: 'unsafe image', structuredInput: { v: 1, imageInputs: [{
            id: 'unsafe', kind: 'localImage', path: '/outside/image.png', mimeType: 'image/png',
            provenance: { kind: 'untrusted' },
          }] } },
          delivery: { kind: 'steer', turnId: 'turn-primary' },
        })).resolves.toMatchObject({ status: 'rejected', diagnostic: { code: 'browser_media_unavailable' } });
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'input-accepted', inputIds: ['untrusted'] }));
        await expect(session.send({ inputIds: ['safe-text'], input: { text: 'change direction' },
          delivery: { kind: 'steer', turnId: 'turn-primary' } })).resolves.toMatchObject({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'interjected=change direction;id=safe-text' }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  describe('ordered history-fork extension methods', () => {
    const methods = ['x.ai/session/fork', '_x.ai/session/fork'] as const;
    const params = Object.freeze({
      sourceSessionId: 'provider-parent',
      newCwd: '/target-workspace',
    });

    it('tries the next method only after an exact ACP method-not-found response', async () => {
      const controller = new AbortController();
      const requestExtension = vi.fn(async (
        method: string,
        _params: JsonValue,
        _options: Readonly<{ signal: AbortSignal }>,
      ) => {
        if (method === methods[0]) throw RequestError.methodNotFound(method);
        return { newSessionId: 'provider-history-forked' };
      });

      await expect(requestAcpHistoryExtension({
        methods,
        params,
        options: { signal: controller.signal },
        requestExtension,
      })).resolves.toEqual({ newSessionId: 'provider-history-forked' });

      expect(requestExtension.mock.calls.map(([method]) => method)).toEqual(methods);
      for (const call of requestExtension.mock.calls) {
        expect(call[1]).toBe(params);
        expect(call[2]).toEqual({ signal: controller.signal });
      }
    });

    it.each([
      {
        label: 'a non-method ACP error',
        error: RequestError.invalidParams({ field: 'sourceSessionId' }),
      },
      {
        label: 'a plain object that mimics the method-not-found code',
        error: { code: -32601, message: '"Method not found": x.ai/session/fork' },
      },
      {
        label: 'an untyped method-not-found Error',
        error: new Error('"Method not found": x.ai/session/fork'),
      },
      {
        label: 'a spoofed RequestError name and method-not-found code',
        error: Object.assign(new Error('"Method not found": x.ai/session/fork'), {
          name: 'RequestError',
          code: -32601,
        }),
      },
    ])('stops after $label', async ({ error }) => {
      const requestExtension = vi.fn(async () => {
        throw error;
      });

      await expect(requestAcpHistoryExtension({
        methods,
        params,
        options: { signal: new AbortController().signal },
        requestExtension,
      })).rejects.toBe(error);
      expect(requestExtension).toHaveBeenCalledOnce();
    });

    it('honors cancellation before dispatching a fallback alias', async () => {
      const controller = new AbortController();
      const cancellation = new Error('history fork cancelled');
      const requestExtension = vi.fn(async (method: string) => {
        controller.abort(cancellation);
        throw RequestError.methodNotFound(method);
      });

      await expect(requestAcpHistoryExtension({
        methods,
        params,
        options: { signal: controller.signal },
        requestExtension,
      })).rejects.toBe(cancellation);
      expect(requestExtension).toHaveBeenCalledOnce();
    });

    it('returns the last exact method-not-found error after exhausting aliases', async () => {
      const errors = methods.map((method) => RequestError.methodNotFound(method));
      const requestExtension = vi.fn(async (_method: string) => {
        throw errors[requestExtension.mock.calls.length - 1]!;
      });

      await expect(requestAcpHistoryExtension({
        methods,
        params,
        options: { signal: new AbortController().signal },
        requestExtension,
      })).rejects.toBe(errors[1]);
      expect(requestExtension.mock.calls.map(([method]) => method)).toEqual(methods);
    });

    it('uses the complete declared history-method list until a method succeeds', async () => {
      const declaredMethods = Array.from({ length: 9 }, (_, index) => `x.test/fork-${index}`);
      const requestExtension = vi.fn(async (method: string) => {
        if (method !== declaredMethods.at(-1)) throw RequestError.methodNotFound(method);
        return { newSessionId: 'provider-history-forked' };
      });
      await expect(requestAcpHistoryExtension({ methods: declaredMethods, params, requestExtension }))
        .resolves.toEqual({ newSessionId: 'provider-history-forked' });
      expect(requestExtension.mock.calls.map(([method]) => method)).toEqual(declaredMethods);
    });

    it.each([
      { label: 'empty', methods: [] },
      {
        label: 'malformed',
        methods: ['x.ai/session/fork', 'not-namespaced'],
      },
    ])('rejects an $label method list before dispatch', async ({ methods: invalidMethods }) => {
      const requestExtension = vi.fn(async () => ({}));

      await expect(requestAcpHistoryExtension({
        methods: invalidMethods,
        params,
        options: { signal: new AbortController().signal },
        requestExtension,
      })).rejects.toThrow(/history extension methods/i);
      expect(requestExtension).not.toHaveBeenCalled();
    });
  });

  it.each([
    {
      name: 'resume',
      request: (dir: string): AgentSessionOpenRequest => ({
        kind: 'resume',
        sessionId: 'host-session',
        cwd: dir,
        providerSessionId: 'provider-resumed',
      }),
      providerSessionId: 'provider-resumed',
    },
    {
      name: 'fork',
      request: (dir: string): AgentSessionOpenRequest => ({
        kind: 'fork',
        sessionId: 'host-session',
        cwd: dir,
        source: { sessionId: 'host-parent', providerSessionId: 'provider-parent', cwd: dir },
      }),
      providerSessionId: 'provider-forked',
    },
  ])('maps $name to the mature ACP session operation', async ({ request, providerSessionId }) => {
    await withTempDir('happier-public-acp-open-', async (dir) => {
      const fixture = createFixture(dir, 'session-open-capabilities');
      const session = await createPublicAcpSession(request(dir), fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await collectUntil(events, 'provider-session-id');
        expect(events).toEqual([
          expect.objectContaining({ kind: 'provider-session-id', providerSessionId }),
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { agentId: 'kilo', manifest: KILO_PLUGIN_MANIFEST, createRuntime: createKiloAgentRuntime, scenario: 'retained-native-fork' },
    { agentId: 'droid', manifest: DROID_PLUGIN_MANIFEST, createRuntime: createDroidAgentRuntime, scenario: 'retained-native-fork' },
    { agentId: 'qwen', manifest: QWEN_PLUGIN_MANIFEST, createRuntime: createQwenAgentRuntime, scenario: 'retained-qwen-native-fork' },
    { agentId: 'fx', manifest: FX_PLUGIN_MANIFEST, createRuntime: createFxAgentRuntime, scenario: 'retained-fx-native-fork' },
    { agentId: 'copilot', manifest: COPILOT_PLUGIN_MANIFEST, createRuntime: createCopilotAgentRuntime, scenario: 'retained-copilot-native-fork' },
    { agentId: 'auggie', manifest: AUGGIE_PLUGIN_MANIFEST, createRuntime: createAuggieAgentRuntime, scenario: 'retained-auggie-native-fork' },
  ])('opens a negotiated $agentId fork of a retained session and replies from the child history', async ({ agentId, manifest, createRuntime, scenario }) => {
    await withTempDir('happier-native-acp-fork-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const { signal } = fixture.dependencies;
      const pluginId = manifest.id;
      const agent = PluginAgentContributionV2Schema.parse(manifest.contributes.agents?.find(agent => agent.id === agentId));
      const sessionId = 'happier-child';
      const providerSessionId = '346ea3e6-dc2a-4f37-8f12-20fa663dddfe';
      const previousInput = `Retained ${agentId} marker`;
      await writeFile(path.join(dir, 'native-session.json'), JSON.stringify({ id: providerSessionId, previousInput }));
      const factory = await createRuntime({ plugin: { id: pluginId, version: manifest.version },
        agent: { id: agent.id }, signal });
      if (!factory.sessions) throw new Error(`${agentId} Session factory missing`);
      const services = createUnavailablePluginServices();
      const resolved = await fixture.resolve();
      const exec = agentId === 'fx' || agentId === 'copilot' || agentId === 'auggie' ? createStablePluginExecService({
        signal,
        isOccurrenceCurrent: () => true,
        resolveExecutable: async () => ({ command: resolved.launch.executablePath, args: resolved.launch.args }),
        resolvePath: async () => dir,
      }) : undefined;
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        services: { ...services, connectedAccounts: { ...services.connectedAccounts, async getBinding() { return null; } } },
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, {
            ...options, transport: fixture.options.transport,
            // Reconnect may prefer resume independently of the vendor's exact fork adoption requirement.
            ...(agentId === 'copilot' ? { preferSessionResume: true } : {}),
          }, { ...fixture.dependencies, agentId: agent.id, pluginId, ...(exec ? { exec } : {}) }),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, fixture.dependencies),
        } },
      });
      try {
        expect(evaluateNativeForkEligibility({
          agentId: agent.id, metadata: { flavor: agent.id }, forkPoint: { type: 'latest' },
          sessionCapabilities: readAgentSessionCapabilities(agent),
        })).toEqual({ strategy: 'native', route: 'open', fallback: null });
        const request = {
          kind: 'fork', sessionId, cwd: dir,
          source: { sessionId: 'happier-parent', providerSessionId, cwd: dir },
          configuration: AgentSessionConfigurationSnapshotV1Schema.parse({
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: 'default', updatedAtMs: 0 },
            options: {},
          }),
        } as const;
        if (agentId === 'auggie') {
          await expect(factory.sessions.open({ ...request, source: { ...request.source,
            providerSessionId: '2ceb8af9-21f1-46c6-8ca0-482a757654c1',
          } }, context.context)).rejects.toMatchObject({ code: 'agent_session_fork_unavailable', retryable: false });
          expect(existsSync(path.join(dir, 'native-fork.json'))).toBe(false);
        }
        const session = await factory.sessions.open(request, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(event));
        try {
          expect(session.runtimeCapabilities?.sessionCapabilities?.sessionFork).toMatchObject({
            conversation: 'supported', fromMessage: 'unsupported', protocol: 'acp',
          });
          await session.send({ inputIds: ['fork-turn'], input: { text: 'What marker was retained?' },
            delivery: { kind: 'newTurn', turnId: 'fork-turn' } });
          await collectUntil(events, 'turn-complete');
          expect(events).toContainEqual(expect.objectContaining({ kind: 'provider-session-id', providerSessionId: 'provider-forked' }));
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: previousInput }));
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'provider-session-id', providerSessionId }));
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'parent replay must not become a new child message' }));
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it('reports Codex ACP skill delivery truthfully through the native selector and real composer', async () => {
    await withTempDir('happier-public-acp-codex-skills-', async dir => {
      const home = path.join(dir, 'home');
      for (const root of ['.claude', '.agents', '.codex', '.config/opencode', '.copilot', '.gemini', '.pi', '.qwen']) {
        await mkdir(path.join(home, root), { recursive: true });
        await writeFile(path.join(home, root, 'retained-native-config'), 'preserve native bytes');
      }
      await mkdir(path.join(dir, 'generated'), { recursive: true });
      const observer = createAgentLaunchObserver({ home });
      const boundaries = observer.boundaries as AgentLaunchObserverBoundaries;
      const skills = { pluginRoot: path.join(dir, 'private-plugin'), skillsRoot: path.join(dir, 'private-plugin', 'skills'),
        items: [{ name: 'contract-skill', skillId: 'contract:skill', digest: 'sha256:contract', directory: path.join(dir, 'private-plugin', 'skills', 'contract-skill') }],
        nativeDisables: [{ name: 'contract-native-blocked', path: path.join(home, '.codex', 'skills', 'blocked', 'SKILL.md') }] };
      let baseline: ReturnType<typeof observer.observeLaunch> | undefined;
      for (const withSkills of [false, true, false]) {
        boundaries.reset();
        const fixture = createFixture(dir, 'codex-skill-acp');
        // Only managed executable resolution is replaced; the selector, launch
        // composition, ACP client and subprocess protocol all execute unchanged.
        const dependencies: PublicAcpComposerDependencies = {
          ...fixture.dependencies, pluginId: 'codex', agentId: 'codex',
          managedDependencies: { async resolve(request) {
            expect(request.dependencyId).toBe('codex-acp');
            const resolved = await fixture.resolve();
            return { command: resolved.launch.executablePath, args: resolved.launch.args,
              env: resolved.launch.env, release() {} };
          } },
        };
        const services = createUnavailablePluginServices();
        const context = {
          signal: dependencies.signal, services: { ...services, exec: { ...services.exec, readEnvironment: () => ({}) } },
          protocols: { acp: { open: (request: AgentSessionOpenRequest, options: AgentAcpRuntimeOptions) =>
            createPublicAcpSession(request, options, dependencies) } },
        } as unknown as AgentSessionRuntimeContext;
        const factory = await createCodexAgentRuntime({ plugin: { id: 'codex', version: '0.0.0' },
          agent: { id: 'codex' }, signal: dependencies.signal });
        if (!factory.sessions) throw new Error('Codex Session factory missing');
        const session = await factory.sessions.open({ kind: 'create', sessionId: 'codex-acp-skills', cwd: dir,
          launchEnvironment: { values: { HOME: home, HAPPIER_CODEX_BACKEND_MODE: 'acp' }, unset: [] },
          ...(withSkills ? { skills } : {}) }, context);
        try {
          const captured = JSON.parse(readFileSync(path.join(dir, 'generated', 'generated.png'), 'utf8')) as {
            argv: string[]; env: Record<string, string>; acpSessionNew: unknown;
          };
          boundaries.recordLaunch(captured);
          boundaries.recordAcpSessionNew(captured.acpSessionNew);
          const observed = observer.observeLaunch();
          expect(observed.filesWritten, 'K5: unsupported ACP cannot mutate native HOME').toEqual([]);
          if (withSkills) {
            expect(session.skillsDelivered, 'K10: selectable ACP must expose unsupported delivery').toBe(false);
            expect(await session.refreshSkills?.({ skills })).toEqual({ kind: 'restart_required', reason: 'launch_path_unsupported' });
            expect(JSON.stringify(observed)).not.toContain(skills.pluginRoot);
            expect(JSON.stringify(observed)).not.toContain('contract-native-blocked');
          } else {
            expect(session.skillsDelivered).toBeUndefined();
            expect(session.refreshSkills).toBeUndefined();
          }
          if (baseline) expect(observed).toEqual(baseline);
          else baseline = observed;
        } finally { await session.dispose(); }
      }
    });
  });

  it('projects non-contiguous provider prompt indexes into ordered rollback boundaries and rewinds on the same ACP connection', async () => {
    await withTempDir('happier-public-acp-history-', async (dir) => {
      const fixture = createFixture(dir, 'history-prompts');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-history',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: createHistoryDefinition(),
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        for (const [turnId, inputId] of [['host-turn-7', 'input-7'], ['host-turn-42', 'input-42']] as const) {
          await session.send({
            inputIds: [inputId],
            input: { text: turnId },
            delivery: { kind: 'newTurn', turnId },
          });
          await waitForCondition(
            () => events.some((event) => event.kind === 'turn-complete' && event.turnId === turnId),
            { timeoutMs: 5_000, intervalMs: 10, label: `history turn ${turnId}` },
          );
        }

        expect(events.filter((event) => event.kind === 'turn-rollback-boundary')).toEqual([
          expect.objectContaining({
            turnId: 'host-turn-7',
            providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 7 },
          }),
          expect.objectContaining({
            turnId: 'host-turn-42',
            providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 42 },
          }),
        ]);
        for (const turnId of ['host-turn-7', 'host-turn-42']) {
          const boundaryIndex = events.findIndex((event) => (
            event.kind === 'turn-rollback-boundary' && event.turnId === turnId
          ));
          const completeIndex = events.findIndex((event) => (
            event.kind === 'turn-complete' && event.turnId === turnId
          ));
          expect(boundaryIndex).toBeGreaterThanOrEqual(0);
          expect(completeIndex).toBeGreaterThan(boundaryIndex);
        }

        const rollback = {
          operationId: 'rollback-host-turn-42',
          providerSessionId: 'provider-created',
          target: { kind: 'beforeTurn', turnId: 'host-turn-42' },
          affectedTurns: [{
            turnId: 'host-turn-42',
            providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 42 },
          }],
          runtimeIncarnationId: 'runtime-host-history',
        } as const;
        await expect(session.conversationRollback?.rollback({
          ...rollback,
          mode: 'conversation_and_workspace',
        })).resolves.toMatchObject({
          status: 'rejected',
          diagnostic: { code: 'native_conversation_rollback_mode_unsupported' },
        });
        await expect(session.conversationRollback?.rollback(rollback)).resolves.toEqual({ status: 'applied' });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    {
      scenario: 'f05-qwen-lookup-error',
      requestedMethods: ['qwen/status/session/message_groups', 'qwen/status/session/turn_index'],
      expected: { status: 'unavailable', diagnostic: {
        code: 'acp_rollback_preparation_failed', details: { requestErrorCode: -32003 },
      } },
    },
    {
      scenario: 'f05-grok-lookup-error',
      requestedMethods: ['x.ai/rewind/points'],
      expected: { status: 'unavailable', diagnostic: {
        code: 'acp_rollback_preparation_failed', details: { requestErrorCode: -32003 },
      } },
    },
    {
      scenario: 'f05-grok-current',
      requestedMethods: ['x.ai/rewind/points', 'x.ai/rewind/execute'],
      expected: { status: 'applied' },
    },
    {
      scenario: 'f05-grok-legacy',
      requestedMethods: ['x.ai/rewind/points', '_x.ai/rewind/points', '_x.ai/rewind/execute'],
      expected: { status: 'applied' },
    },
    {
      scenario: 'f05-grok-unsupported',
      requestedMethods: ['x.ai/rewind/points', '_x.ai/rewind/points'],
      expected: { status: 'unavailable', diagnostic: { code: 'acp_rollback_unavailable' } },
    },
  ])('settles ACP rewind preparation over stdio ($scenario)', async ({ scenario, requestedMethods, expected }) => {
    await withTempDir('happier-public-acp-rewind-preparation-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const qwen = scenario === 'f05-qwen-lookup-error';
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-rewind', cwd: dir }, {
        ...fixture.options,
        definition: qwen ? QWEN_ACP_RUNTIME_DEFINITION : { mcp: { policy: 'drop' }, history: GROK_ACP_HISTORY },
      }, fixture.dependencies);
      try {
        const result = await session.conversationRollback?.rollback({
          operationId: 'rewind-preparation',
          providerSessionId: 'provider-created',
          runtimeIncarnationId: 'host-rewind-runtime',
          target: { kind: 'beforeTurn', turnId: 'host-turn' },
          affectedTurns: [{
            turnId: 'host-turn',
            providerCheckpoint: qwen
              ? { assistantRecordUuid: 'reply-2', checkpointUuid: 'point-2' }
              : { kind: 'grok_prompt_index', promptIndex: 42 },
          }],
        });
        expect({
          result,
          methods: readFileSync(path.join(dir, 'f05-requests.jsonl'), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line)),
        }).toMatchObject({ result: expected, methods: requestedMethods });
        expect(JSON.stringify(result)).not.toContain('private-provider-token');
      } finally {
        await session.dispose();
      }
    });
  });

  it('omits Qwen rewind when the negotiated Agent predates exact rewind targets', async () => {
    await withTempDir('happier-public-acp-qwen-rewind-legacy-', async (dir) => {
      const fixture = createFixture(dir, 'qwen-rewind-legacy');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-qwen', cwd: dir }, {
        ...fixture.options,
        definition: QWEN_ACP_RUNTIME_DEFINITION,
      }, fixture.dependencies);
      try {
        expect(session.runtimeCapabilities?.rollbackModes).toEqual([]);
        expect(session.conversationRollback).toBeUndefined();
      } finally {
        await session.dispose();
      }
    });
  });

  it('rewinds Qwen to the exact recorded turn, reports partial file restoration, and continues', async () => {
    await withTempDir('happier-public-acp-qwen-rewind-', async (dir) => {
      const fixture = createFixture(dir, 'qwen-rewind');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-qwen', cwd: dir }, {
        ...fixture.options,
        definition: QWEN_ACP_RUNTIME_DEFINITION,
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      const send = async (turnId: string) => {
        await session.send({ inputIds: [turnId], input: { text: turnId }, delivery: { kind: 'newTurn', turnId } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-complete' && event.turnId === turnId), {
          timeoutMs: 5_000, intervalMs: 10, label: `Qwen turn ${turnId}`,
        });
      };
      try {
        await send('host-first');
        await send('host-second');
        const second = events.find(event => event.kind === 'turn-rollback-boundary' && event.turnId === 'host-second');
        expect(second?.kind).toBe('turn-rollback-boundary');
        if (second?.kind !== 'turn-rollback-boundary') throw new Error('Missing native Qwen rollback boundary');
        await expect(session.conversationRollback?.rollback({
          operationId: 'qwen-rollback',
          target: { kind: 'beforeTurn', turnId: 'host-second' },
          affectedTurns: [{ turnId: 'host-second', providerCheckpoint: second.providerCheckpoint }],
          providerSessionId: 'provider-created',
          runtimeIncarnationId: 'host-qwen-runtime',
          mode: 'conversation_and_workspace',
        })).resolves.toMatchObject({
          status: 'applied',
          effects: {
            restoredScopes: ['conversation'],
            failedScopes: [{ scope: 'workspace', code: 'provider_workspace_restore_failed' }],
          },
        });
        await send('host-after-rewind');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta', turnId: 'host-after-rewind', text: 'first user input',
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { scenario: 'standard-fork-metadata-current', providerMessage: 'native-message-2', outcome: 'opened' },
    { scenario: 'standard-fork-metadata-current', providerMessage: 'missing-message', outcome: 'refused' },
    { scenario: 'standard-fork-metadata-legacy', providerMessage: 'native-message-2', outcome: 'not dispatched' },
  ] as const)('handles a selected standard ACP fork when its result is $outcome', async ({
    scenario, providerMessage, outcome,
  }) => {
    await withTempDir('happier-acp-standard-fork-metadata-', async dir => {
      const fixture = createFixture(dir, scenario);
      const opening = createPublicAcpSession({
        kind: 'fork', sessionId: 'host-child', cwd: dir,
        source: { sessionId: 'host-parent', providerSessionId: 'provider-parent', cwd: dir,
          target: { turnId: 'host-turn-2', providerCheckpoint: providerMessage } },
      }, {
        ...fixture.options,
        definition: { mcp: { policy: 'drop' }, history: { fork: {
          kind: 'standardMetadata',
          minimumAgentVersion: '2.1.0',
          buildTargetMetadata: checkpoint => ({ fixture: { through: checkpoint } }),
          readRejection: error => error.code === -32602 ? 'target_unavailable' : null,
        } } },
      }, fixture.dependencies);
      if (outcome === 'opened') {
        const child = await opening.catch(() => null);
        try { expect(child?.getProviderSessionId()).toBe('provider-forked'); }
        finally { await child?.dispose(); }
      } else {
        await expect(opening).rejects.toMatchObject({
          code: 'agent_session_fork_unavailable',
          data: { effectAttempted: false },
          diagnostic: { code: 'agent_session_fork_unavailable' },
        });
      }
      const forkRequest = path.join(dir, 'standard-fork-request.json');
      if (outcome === 'not dispatched') {
        expect(() => readFileSync(forkRequest, 'utf8')).toThrow(expect.objectContaining({ code: 'ENOENT' }));
      } else {
        expect(JSON.parse(readFileSync(forkRequest, 'utf8'))).toMatchObject({
          sessionId: 'provider-parent', cwd: dir, mcpServers: [], _meta: { fixture: { through: providerMessage } },
        });
      }
    });
  });

  it('fails closed when one provider turn reports conflicting checkpoint coordinates', async () => {
    await withTempDir('happier-public-acp-history-ambiguous-', async (dir) => {
      const fixture = createFixture(dir, 'history-ambiguous');
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-history-ambiguous',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: createHistoryDefinition(),
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-ambiguous'],
          input: { text: 'ambiguous' },
          delivery: { kind: 'newTurn', turnId: 'host-turn-ambiguous' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events.some((event) => event.kind === 'turn-rollback-boundary')).toBe(false);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('fails closed when a provider projects a checkpoint larger than the canonical bound', async () => {
    await withTempDir('happier-public-acp-history-oversized-', async (dir) => {
      const fixture = createFixture(dir, 'history-prompts');
      const historyDefinition = createHistoryDefinition();
      const session = await createPublicAcpSession({
        kind: 'create',
        sessionId: 'host-history-oversized',
        cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          ...historyDefinition,
          history: {
            ...historyDefinition.history!,
            projectUserMessageProviderCheckpoint: () => ({
              payload: 'x'.repeat(AgentSessionProviderCheckpointMaxJsonBytesV1),
            }),
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-oversized'],
          input: { text: 'oversized' },
          delivery: { kind: 'newTurn', turnId: 'host-turn-oversized' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events.some((event) => event.kind === 'turn-rollback-boundary')).toBe(false);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([
    { scenario: 'history-fork', target: undefined },
    { scenario: 'history-fork-legacy', target: undefined },
    {
      scenario: 'history-fork-exact',
      target: {
        turnId: 'host-turn-42',
        providerCheckpoint: { kind: 'grok_prompt_index', promptIndex: 42 },
      },
    },
  ] as const)('opens $scenario through the extension fork and loads it on that same ACP connection', async ({
    scenario,
    target,
  }) => {
    await withTempDir('happier-public-acp-history-fork-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const session = await createPublicAcpSession({
        kind: 'fork',
        sessionId: 'host-history-child',
        cwd: dir,
        source: {
          sessionId: 'host-parent',
          providerSessionId: 'provider-parent',
          cwd: '/source-workspace',
          ...(target ? { target } : {}),
        },
      }, {
        ...fixture.options,
        definition: createHistoryDefinition(),
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await collectUntil(events, 'provider-session-id');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'provider-session-id',
          providerSessionId: 'provider-history-forked',
        }));
        await session.send({
          inputIds: ['history-fork-successor-input'],
          input: { text: 'continue from the fork' },
          delivery: {
            kind: 'newTurn',
            turnId: 'history-fork-successor-turn',
          },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          channel: 'assistant',
          text: 'history fork successor complete',
        }));
        expect(events).not.toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: 'history fork replay must stay provider-local',
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each([['Task', 'Task', 'child replay output'], ['SubAgent', 'SubAgent', 'child replay output'], ['empty', 'SubAgent', 'child fallback output'], ['permission', 'SubAgent', 'child replay output']])('imports %s child replay with sidechain provenance without affecting its parent', async (scenario, toolName, childOutput) => {
    await withTempDir('happier-public-acp-sidechain-', async (dir) => {
      const fixture = createFixture(dir, `sidechain-${scenario}`);
      const imported: Array<{ body: unknown; provenance: unknown }> = [];
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-parent', cwd: dir }, {
        ...fixture.options,
        transport: { ...fixture.options.transport, env: { ...fixture.options.transport.env, REPLAY_PERMISSION_EVIDENCE: dir } },
        definition: { mcp: { policy: 'drop' }, toolNameResolver: () => toolName, sessionUpdates: KILO_ACP_RUNTIME_DEFINITION.sessionUpdates },
      }, {
        ...fixture.dependencies,
        sidechainSession: {
          enqueueAgentMessageCommitted: async (_provider, body, options) => {
            if (scenario === 'permission') {
              await writeFile(path.join(dir, 'import-admitted'), 'admitted');
              await waitForCondition(() => existsSync(path.join(dir, 'permission-reply.json')), { timeoutMs: 5_000, intervalMs: 10, label: 'replay permission withdrawal' });
            }
            imported.push({ body, provenance: options?.provenance });
            return { persisted: true, delivered: false };
          },
        },
      });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => events.push(AgentSessionRuntimeEventSchema.parse(event)));
      try {
        const sent = await session.send({ inputIds: ['parent-input'], delivery: { kind: 'newTurn', turnId: 'parent-turn' }, input: { text: 'work' } });
        expect(sent.status).toBe('admitted');
        await collectUntil(events, 'turn-complete');
        await waitForCondition(() => imported.length > 0, { timeoutMs: 5_000, intervalMs: 10, label: 'ACP child replay import' });
        const firstSidechainId = createAcpToolIdentity({ sessionId: 'host-parent', turnId: 'parent-turn', sidechainId: null, toolCallId: 'child-launch' }).callLocalId;
        expect(imported).toEqual([{ body: { type: 'message', message: childOutput, sidechainId: firstSidechainId }, provenance: { kind: 'non_dependent', source: 'sidechain' } }]);
        expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: 'child-launch', input: expect.objectContaining({ sidechainId: firstSidechainId }) }));
        expect(events.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId: 'parent-turn', text: 'parent output' }));
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'child replay output' }));
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'transcript-message-committed', text: childOutput }));
        expect(session.getProviderSessionId()).toBe('provider-created');
        if (scenario === 'permission') {
          await session.drainPendingPublications();
          expect.soft(existsSync(path.join(dir, 'child-cancel.json'))).toBe(false);
          expect.soft(existsSync(path.join(dir, 'child-close.json'))).toBe(false);
          expect.soft(JSON.parse(readFileSync(path.join(dir, 'permission-reply.json'), 'utf8'))).toEqual({ outcome: { outcome: 'cancelled' } });
          return;
        }
        await session.send({ inputIds: ['second-input'], delivery: { kind: 'newTurn', turnId: 'second-turn' }, input: { text: 'again' } });
        await waitForCondition(() => imported.length === 2, { timeoutMs: 5_000, intervalMs: 10, label: 'reused ACP child launch id' });
        const secondSidechainId = createAcpToolIdentity({ sessionId: 'host-parent', turnId: 'second-turn', sidechainId: null, toolCallId: 'child-launch' }).callLocalId;
        expect(secondSidechainId).not.toBe(firstSidechainId);
        expect(imported[1]?.body).toMatchObject({ sidechainId: secondSidechainId });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['sidechain-kilo', 'sidechain-kilo-legacy'] as const)('imports %s native task replay with safe display output', async scenario => {
    await withTempDir('happier-public-kilo-child-', async dir => {
      const fixture = createFixture(dir, scenario);
      const pluginId = KILO_PLUGIN_MANIFEST.id;
      const { signal } = fixture.dependencies;
      const sessionId = 'host-kilo-parent';
      const imported: unknown[] = [];
      const dependencies = {
        ...fixture.dependencies, agentId: 'kilo', pluginId,
        sidechainSession: {
          enqueueAgentMessageCommitted: async (_provider: string, body: unknown) => {
            imported.push(body);
            return { persisted: true, delivered: false };
          },
        },
      };
      const agent = PluginAgentContributionV2Schema.parse(KILO_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'kilo'));
      const runtime = await createKiloAgentRuntime({
        plugin: { id: pluginId, version: KILO_PLUGIN_MANIFEST.version }, agent: { id: agent.id }, signal,
      });
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, { ...options, transport: fixture.options.transport }, dependencies),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, dependencies),
        } },
      });
      try {
        const session = await runtime.sessions!.open({ kind: 'create', sessionId, cwd: dir,
          configuration: {
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0 },
            permissionIntent: { value: 'default', updatedAtMs: 0 }, options: {},
          },
        }, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
        try {
          const turnId = 'parent-turn';
          await expect(session.send({ inputIds: ['parent-input'], delivery: { kind: 'newTurn', turnId }, input: { text: 'Use Explore to check the README' } })).resolves.toEqual({ status: 'admitted' });
          await collectUntil(events, 'turn-complete');
          const { callLocalId } = createAcpToolIdentity({ sessionId, turnId, sidechainId: null, toolCallId: 'call_kilo123' });
          expect(events.find(event => event.kind === 'tool-call' && event.toolCallId === 'call_kilo123')).toMatchObject({
            input: expect.objectContaining({ sidechainId: callLocalId }),
          });
          await waitForCondition(() => imported.length > 0, { timeoutMs: 5_000, intervalMs: 10, label: 'Kilo child replay import' });
          expect(imported).toEqual([{ type: 'message', message: 'child replay output', sidechainId: callLocalId }]);
          expect(events.find(event => event.kind === 'tool-result' && event.toolCallId === 'call_kilo123')).toMatchObject({
            output: expect.objectContaining({ output: 'child fallback output' }),
          });
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId, text: 'parent output' }));
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId, text: 'child replay output' }));
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it('does not open a child from an unrecognized ACP Task result', async () => {
    await withTempDir('happier-public-acp-unrecognized-child-', async dir => {
      const fixture = createFixture(dir, 'sidechain-Task');
      const imported: unknown[] = [];
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-parent', cwd: dir }, {
        ...fixture.options,
        definition: { mcp: { policy: 'drop' }, toolNameResolver: () => 'Task' },
      }, {
        ...fixture.dependencies,
        sidechainSession: {
          enqueueAgentMessageCommitted: async (_provider, body) => {
            imported.push(body);
            return { persisted: true, delivered: false };
          },
        },
      });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
      try {
        const turnId = 'parent-turn';
        await expect(session.send({ inputIds: ['parent-input'], delivery: { kind: 'newTurn', turnId }, input: { text: 'work' } })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');
        await session.drainPendingPublications();
        expect(imported).toEqual([]);
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId, text: 'parent output' }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it.each(['foreground', 'background'] as const)('inspects and stops an exact %s Devin ACP child', async scope => {
    await withTempDir('happier-public-acp-devin-child-', async dir => {
      const fixture = createFixture(dir, `sidechain-devin-${scope}`);
      const sessionId = 'host-devin-parent';
      const turnId = 'devin-turn';
      const locator = BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS.find(plugin => plugin.pluginId === 'happier.agent.devin')!;
      const bundled = ingestBundledPluginManifest(locator, readBundledPluginManifestInput(locator));
      if (!bundled.ok) throw new Error('Bundled Devin manifest was refused');
      const devin = bundled.manifest.contributes.agents?.find(agent => agent.id === 'devin');
      const declaration = devin && 'runtime' in devin ? devin.runtime : undefined;
      if (declaration?.kind !== 'acp') throw new Error('Bundled Devin ACP runtime missing');
      const runtime = normalizePluginDeclarativeAcpRuntime(declaration);
      const session = await createPublicAcpSession({ kind: 'create', sessionId, cwd: dir }, {
        ...runtime,
        transport: fixture.options.transport,
      }, {
        ...fixture.dependencies,
        sidechainSession: { enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }) },
      });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
      const exactAddress = (toolCallId: string) => createAcpToolIdentity({
        sessionId, turnId, sidechainId: null, toolCallId,
      }).callLocalId;
      try {
        await expect(session.send({ inputIds: ['inspect-devin-child'], delivery: { kind: 'newTurn', turnId },
          input: { text: 'Read one line in a child' } })).resolves.toEqual({ status: 'admitted' });
        await waitForCondition(() => events.some(event => event.kind === 'message-delta' && event.text === 'live devin-child-two'),
          { timeoutMs: 5000, intervalMs: 10, label: 'live Devin child output' });
        const first = exactAddress('devin-child-one');
        const second = exactAddress('devin-child-two');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-call', toolName: 'SubAgent', toolCallId: 'devin-child-one',
          input: expect.objectContaining({ prompt: 'Read one line', sidechainId: first }),
        }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'live devin-child-one', sidechainId: first }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'live devin-child-two', sidechainId: second }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: 'devin-read', sidechainId: first }));
        if (scope === 'foreground') {
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'turn-complete' }));
        } else {
          await collectUntil(events, 'turn-complete');
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'tool-result', toolCallId: 'devin-child-one' }));
        }
        expect(JSON.parse(readFileSync(path.join(dir, 'devin-initialize.json'), 'utf8'))).toMatchObject({
          'cognition.ai/subagentSupport': true,
          'cognition.ai/subagentControl': true,
        });
        const stop = { kind: 'stop' } as const;
        const stopReceipt = path.join(dir, 'devin-stop.json');
        expect(await session.controlNativeSubagent?.({ toolId: exactAddress('foreign'), command: stop })).toEqual({ status: 'not_running' });
        expect(await session.controlNativeSubagent?.({ toolId: 'devin-child-one', command: stop })).toEqual({ status: 'not_running' });
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: 'foreign', toolName: 'SubAgent' }));
        expect(await session.controlNativeSubagent?.({ toolId: first, command: { kind: 'steer', text: 'Do something else' } })).toEqual({ status: 'unsupported' });
        expect(existsSync(stopReceipt)).toBe(false);
        const launch = events.find(event => event.kind === 'tool-call' && event.toolCallId === 'devin-child-one');
        if (launch?.kind !== 'tool-call') throw new Error('Expected the first Devin child launch');
        const { messages } = reducer(createReducer(), normalizeRawMessages([{
          id: 'devin-launch-transcript-row', localId: first, createdAt: 1,
          raw: buildAcpAgentMessageEnvelope({ provider: 'devin', body: {
            type: 'tool-call', callId: launch.toolCallId, name: launch.toolName, input: launch.input, id: first,
          } }),
        }]));
        const [child] = deriveSubAgentSidechainSubagents({ messages });
        expect(child?.capabilities.canStop).toBe(true);
        expect(child?.transcript.toolId).toBe('devin-child-one');
        const toolId = child?.transcript.nativeControlToolId;
        if (!toolId) throw new Error('Expected a Stop operand in the child roster');
        expect(await session.controlNativeSubagent?.({ toolId, command: stop })).toEqual({ status: 'requested' });
        expect(JSON.parse(readFileSync(stopReceipt, 'utf8'))).toEqual({ sessionId: 'provider-created', agentId: 'devin-child-one' });
        await writeFile(path.join(dir, 'devin-release'), '');
        await collectUntil(events, 'turn-complete');
        await waitForCondition(() => events.some(event => event.kind === 'tool-result' && event.toolCallId === 'devin-child-two'),
          { timeoutMs: 5000, intervalMs: 10, label: 'Devin sibling completes' });
        if (scope === 'background') {
          expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId, sidechainId: second,
            text: 'Child still working after parent' }));
          expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-call', turnId, sidechainId: second,
            toolCallId: 'devin-read-late' }));
          expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-result', turnId, sidechainId: second,
            toolCallId: 'devin-read-late', isError: false }));
          expect(events).not.toContainEqual(expect.objectContaining({ kind: 'tool-call', toolCallId: 'devin-read-foreign' }));
        }
        expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-result', toolCallId: 'devin-child-one', isError: true }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-result', toolCallId: 'devin-child-two', isError: false }));
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'Devin parent done' }));
        expect(events.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
        expect(await session.controlNativeSubagent?.({ toolId: first, command: stop })).toEqual({ status: 'not_running' });
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('retains the Factory Task answer on its correlated native child sidechain', async () => {
    await withTempDir('happier-public-acp-factory-child-', async dir => {
      const fixture = createFixture(dir, 'sidechain-droid-task-result');
      const { signal } = fixture.dependencies;
      const pluginId = DROID_PLUGIN_MANIFEST.id;
      const agent = PluginAgentContributionV2Schema.parse(DROID_PLUGIN_MANIFEST.contributes.agents?.find(agent => agent.id === 'droid'));
      const sessionId = 'factory-parent';
      const factory = await createDroidAgentRuntime({ plugin: { id: pluginId, version: DROID_PLUGIN_MANIFEST.version },
        agent: { id: agent.id }, signal });
      const services = createUnavailablePluginServices();
      const { context } = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        services: { ...services, connectedAccounts: { ...services.connectedAccounts, async getBinding() { return null; } } },
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, { ...options, transport: fixture.options.transport }, fixture.dependencies),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, fixture.dependencies),
        } },
      });
      if (!factory.sessions) throw new Error('Droid Session factory missing');
      const session = await factory.sessions.open({ kind: 'create', sessionId, cwd: dir }, context);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
      try {
        await expect(session.send({ inputIds: ['factory-input'], delivery: { kind: 'newTurn', turnId: 'factory-turn' },
          input: { text: 'Delegate to the marker child' } })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');
        const answer = events.find(event => event.kind === 'transcript-message-committed' && event.text === 'FACTORY_CHILD_RESULT');
        expect(answer).toMatchObject({ role: 'assistant', sidechainId: expect.any(String) });
        if (answer?.kind !== 'transcript-message-committed') throw new Error('Factory child answer missing');
        expect(events).toContainEqual(expect.objectContaining({ kind: 'tool-call', toolName: 'SubAgent', toolCallId: answer.sidechainId,
          input: expect.objectContaining({ providerSessionId: 'factory-native-child' }) }));
        expect(events.filter(event => event.kind === 'tool-result' && event.toolCallId === answer.sidechainId)).toEqual([
          expect.objectContaining({ output: { status: 'completed' } }),
        ]);
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', text: 'Factory parent finished' }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('projects separate child work from the admitted ACP call and settles its late results after the parent', async () => {
    await withTempDir('happier-public-acp-child-observations-', async dir => {
      const fixture = createFixture(dir, 'sidechain-structured-child-observations');
      const release = path.join(dir, 'release-child-report');
      const sessionUpdates: NonNullable<AgentAcpRuntimeDefinition['sessionUpdates']> = {
        project: () => null,
        projectToolChildObservations(update: JsonValue, tool: Readonly<{ name: string; input: JsonValue | undefined }>) {
          if (tool.name !== 'Task') return null;
          if (!isJsonObject(update)) return null;
          const output = update.rawOutput;
          if (!isJsonObject(output)) return [];
          if (!Array.isArray(output.children)) return [];
          return output.children.flatMap(child => {
            if (!isJsonObject(child) || typeof child.id !== 'string') return [];
            if (child.status !== 'running' && child.status !== 'completed' && child.status !== 'failed') return [];
            return [{
              child: { id: child.id },
              label: child.id,
              status: child.status,
              ...(typeof child.text === 'string' ? { output: { id: child.status, text: child.text } } : {}),
            }];
          });
        },
      };
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-parent', cwd: dir }, {
        ...fixture.options,
        transport: { ...fixture.options.transport, env: { ...fixture.options.transport.env, PUBLIC_ACP_CHILD_REPORT_TRIGGER: release } },
        definition: { mcp: { policy: 'drop' }, toolNameResolver: () => 'Task', sessionUpdates },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => events.push(AgentSessionRuntimeEventSchema.parse(event)));
      try {
        const turnId = 'parent-turn';
        await expect(session.send({ inputIds: ['parent-input'], delivery: { kind: 'newTurn', turnId }, input: { text: 'Delegate' } }))
          .resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');
        const children = events.filter((event): event is Extract<AgentSessionRuntimeEvent, { kind: 'tool-call' }> =>
          event.kind === 'tool-call' && event.toolName === 'SubAgent');
        expect(children.map(child => child.input)).toEqual([
          expect.objectContaining({ label: 'alternate', sidechainId: expect.any(String) }),
          expect.objectContaining({ label: 'scout', sidechainId: expect.any(String) }),
        ]);
        expect(children[0]?.toolCallId).not.toEqual(children[1]?.toolCallId);
        const parentToolCall = events.find((event): event is Extract<AgentSessionRuntimeEvent, { kind: 'tool-call' }> =>
          event.kind === 'tool-call' && event.toolCallId === 'delegation-batch');
        expect(parentToolCall).toBeDefined();
        expect(readSubAgentToolSidechainId({ id: parentToolCall?.toolCallId, input: parentToolCall?.input }, 'SubAgent')).toBeNull();
        expect(events.findIndex(event => event.kind === 'transcript-message-committed' && event.sidechainId === children[1]?.toolCallId
          && event.text === 'scout started')).toBeGreaterThan(-1);
        expect(events.filter(event => event.kind === 'tool-result').map(event => event.toolCallId)).toEqual(['delegation-batch']);
        await writeFile(release, '');
        await waitForCondition(() => events.filter(event => event.kind === 'tool-result').length >= 3, {
          timeoutMs: 5_000, intervalMs: 10, label: 'late ACP child results',
        });
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-result', toolCallId: children[0]?.toolCallId, isError: true,
        }));
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'tool-result', toolCallId: children[1]?.toolCallId, output: expect.objectContaining({ status: 'completed' }),
        }));
        expect(events.filter(event => event.kind === 'transcript-message-committed')).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: 'assistant', sidechainId: children[0]?.toolCallId, text: 'alternate failed' }),
          expect.objectContaining({ role: 'assistant', sidechainId: children[1]?.toolCallId, text: 'scout finished' }),
        ]));
        expect(events.filter(event => event.kind === 'turn-complete')).toHaveLength(1);
        expect(events).toContainEqual(expect.objectContaining({ kind: 'message-delta', turnId, text: 'parent finished' }));
        expect(events).not.toContainEqual(expect.objectContaining({ kind: 'tool-call', input: expect.objectContaining({ label: 'foreign' }) }));
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('imports captured provider replay through the host transcript owner on fresh-session resume', async () => {
    await withTempDir('happier-public-acp-resume-replay-', async (dir) => {
      const fixture = createFixture(dir, 'resume-replay');
      const imported: Array<Readonly<{
        role: 'user' | 'agent';
        text: string;
        meta?: Readonly<Record<string, unknown>>;
      }>> = [];
      const session = await createPublicAcpSession({
        kind: 'resume',
        sessionId: 'host-resume-replay',
        cwd: dir,
        providerSessionId: 'provider-resume-replay',
      }, { ...fixture.options, initialSessionModeId: 'default' }, {
        ...fixture.dependencies,
        resumeHistorySession: {
          fetchRecentTranscriptTextItemsForAcpImport: async () => [],
          enqueueUserTextMessageCommitted: async (text, options) => {
            imported.push({ role: 'user', text, meta: options.meta });
            return { persisted: true, delivered: false };
          },
          enqueueAgentMessageCommitted: async (_provider, message, options) => {
            if (message.type !== 'message') throw new Error('expected replayed agent message');
            imported.push({ role: 'agent', text: message.message, meta: options?.meta });
            return { persisted: true, delivered: false };
          },
          updateMetadata: async () => undefined,
        },
      });
      try {
        expect(imported).toEqual([
          {
            role: 'user',
            text: 'replayed user message',
            meta: {
              importedFrom: 'acp-history',
              remoteSessionId: 'provider-resume-replay',
            },
          },
          {
            role: 'agent',
            text: 'replayed assistant message',
            meta: {
              importedFrom: 'acp-history',
              remoteSessionId: 'provider-resume-replay',
            },
          },
        ]);
      } finally {
        await session.dispose();
      }
    });
  });

  it.each([false, true])('settles an unknown prompt stop reason through the declared projector when available (%s)', async (withProjector) => {
    await withTempDir('happier-public-acp-unknown-stop-', async (dir) => {
      const fixture = createFixture(dir, 'unknown-stop-reason');
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'unknown-stop', cwd: dir },
        {
          ...fixture.options,
          definition: {
            mcp: { policy: 'drop' },
            usage: {
              projectPromptUsage({ usage }) {
                if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return null;
                return { ...usage, totalTokens: 24 };
              },
            },
            ...(withProjector ? { sessionUpdates: {
              project: () => null,
              projectStopReason: (stopReason: string) => stopReason === 'future_stop' ? 'max_tokens' as const : null,
            } } : {}),
          },
        }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['unknown-input'], input: { text: 'continue' },
          delivery: { kind: 'newTurn', turnId: 'unknown-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-complete'
          || event.kind === 'turn-failed' || event.kind === 'turn-cancelled'),
          { timeoutMs: 5000, intervalMs: 10, label: 'unknown stop terminal' });
        expect(events.filter(event => event.kind === 'turn-complete'
          || event.kind === 'turn-failed' || event.kind === 'turn-cancelled')).toEqual([
          expect.objectContaining(withProjector
            ? { kind: 'turn-failed', turnId: 'unknown-turn', diagnostic: expect.objectContaining({
              code: 'acp_turn_failed', details: expect.objectContaining({
                stopReason: 'max_tokens', failureCause: expect.objectContaining({ providerErrorCode: 'acp_stop_max_tokens' }),
              }),
            }) }
            : { kind: 'turn-cancelled', turnId: 'unknown-turn', cause: 'unknown', diagnostic: {
              code: 'acp_unknown_stop_reason', severity: 'warning', details: { stopReason: 'future_stop' },
            } }),
        ]);
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'usage-observed', source: 'acp-prompt-usage',
          tokens: { total: 24, input: 17, output: 7, cacheRead: 5, cacheWrite: 2, reasoning: 3 },
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('maps official refusal to turn-failed and cancellation to one turn-cancelled terminal', async () => {
    await withTempDir('happier-public-acp-terminals-', async (dir) => {
      const refusedFixture = createFixture(dir, 'refused');
      const refused = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-refused', cwd: dir,
      }, refusedFixture.options, refusedFixture.dependencies);
      const refusedEvents: AgentSessionRuntimeEvent[] = [];
      const refusedSubscription = refused.watch((event) => { refusedEvents.push(event); });
      try {
        await refused.send({
          inputIds: ['input-refused'],
          input: { text: 'refuse' },
          delivery: { kind: 'newTurn', turnId: 'turn-refused' },
        });
        await collectUntil(refusedEvents, 'turn-failed');
        expect(refusedEvents.filter((event) => event.kind === 'turn-failed')).toEqual([
          expect.objectContaining({
            turnId: 'turn-refused',
            diagnostic: expect.objectContaining({ code: 'acp_turn_refused' }),
          }),
        ]);
      } finally {
        refusedSubscription.dispose();
        await refused.dispose();
      }

      const cancelFixture = createFixture(dir, 'hanging');
      const cancelled = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-cancelled', cwd: dir,
      }, cancelFixture.options, cancelFixture.dependencies);
      const cancelledEvents: AgentSessionRuntimeEvent[] = [];
      const cancelledSubscription = cancelled.watch((event) => { cancelledEvents.push(event); });
      try {
        await cancelled.send({
          inputIds: ['input-cancelled'],
          input: { text: 'wait' },
          delivery: { kind: 'newTurn', turnId: 'turn-cancelled' },
        });
        await expect(cancelled.cancel?.({ turnId: 'turn-cancelled', reason: 'user' }))
          .resolves.toEqual({ status: 'requested', turnId: 'turn-cancelled' });
        await collectUntil(cancelledEvents, 'turn-cancelled');
        expect(cancelledEvents.filter((event) => (
          event.kind === 'turn-complete'
          || event.kind === 'turn-failed'
          || event.kind === 'turn-cancelled'
        ))).toEqual([
          expect.objectContaining({ kind: 'turn-cancelled', turnId: 'turn-cancelled', cause: 'user' }),
        ]);
      } finally {
        cancelledSubscription.dispose();
        await cancelled.dispose();
      }
    });
  });

  it('fences a cancelled prompt response and completion evidence while a successor turn completes', async () => {
    await withTempDir('happier-public-acp-cancel-successor-', async (dir) => {
      const fixture = createFixture(dir, 'cancel-successor');
      const events: AgentSessionRuntimeEvent[] = [];
      let submitCancelledTurnEvidence: (() => boolean) | null = null;
      let staleEvidenceAccepted: boolean | null = null;
      let oldResponseObservedForTurn: string | null = null;
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-cancel-successor', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn) throw new Error('Expected the first turn to be active');
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              submitCancelledTurnEvidence = () => context.currentTurn!.submitCompletionEvidence({
                ...evidence,
                outcome: { kind: 'completed' },
              });
              return { observed: true };
            },
            'acme/old_response_released': (_params, context) => {
              oldResponseObservedForTurn = context.currentTurn?.turnId ?? null;
              staleEvidenceAccepted = submitCancelledTurnEvidence?.() ?? null;
              return { observed: true };
            },
          },
        },
      }, fixture.dependencies);
      const subscription = session.watch((event) => { events.push(event); });
      try {
        const sending = session.send({
          inputIds: ['input-cancel-successor-first'],
          input: { text: 'cancel this turn' },
          delivery: { kind: 'newTurn', turnId: 'turn-cancel-successor-first' },
        });
        await waitForCondition(
          () => submitCancelledTurnEvidence !== null,
          { timeoutMs: 5_000, intervalMs: 10, label: 'cancelled turn completion evidence hook' },
        );

        await expect(session.cancel?.({
          turnId: 'turn-cancel-successor-first',
          reason: 'user',
        })).resolves.toEqual({
          status: 'requested',
          turnId: 'turn-cancel-successor-first',
        });
        await expect(sending).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-cancelled');

        await expect(session.send({
          inputIds: ['input-cancel-successor-second'],
          input: { text: 'complete the successor' },
          delivery: { kind: 'newTurn', turnId: 'turn-cancel-successor-second' },
        })).resolves.toEqual({ status: 'admitted' });
        await waitForCondition(
          () => oldResponseObservedForTurn !== null,
          { timeoutMs: 5_000, intervalMs: 10, label: 'stale prompt response release' },
        );

        expect(oldResponseObservedForTurn).toBe('turn-cancel-successor-second');
        expect(staleEvidenceAccepted).toBe(false);
        expect(events.filter(event => event.kind === 'usage-observed')).toEqual([]);
        expect(events.some((event) => (
          event.kind === 'turn-complete'
          && event.turnId === 'turn-cancel-successor-second'
        ))).toBe(false);

        await collectUntil(events, 'turn-complete');
        expect(events.filter((event) => (
          event.kind === 'turn-complete'
          || event.kind === 'turn-failed'
          || event.kind === 'turn-cancelled'
        ))).toEqual([
          expect.objectContaining({
            kind: 'turn-cancelled',
            turnId: 'turn-cancel-successor-first',
            cause: 'user',
          }),
          expect.objectContaining({
            kind: 'turn-complete',
            turnId: 'turn-cancel-successor-second',
          }),
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('preserves exact custody/start/terminal ordering when cancelled before prompt acknowledgement', async () => {
    await withTempDir('happier-public-acp-pre-ack-cancel-', async (dir) => {
      const fixture = createFixture(dir, 'cancel-before-ack');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-pre-ack-cancel', cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        const sending = session.send({
          inputIds: ['input-pre-ack-cancel'],
          input: { text: 'wait' },
          delivery: { kind: 'newTurn', turnId: 'turn-pre-ack-cancel' },
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(events.map(event => event.kind)).toEqual(['provider-session-id']);
        await expect(session.cancel?.({ turnId: 'turn-pre-ack-cancel', reason: 'user' }))
          .resolves.toEqual({ status: 'requested', turnId: 'turn-pre-ack-cancel' });
        await expect(sending).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-cancelled');
        expect(events.map(event => event.kind)).toEqual([
          'provider-session-id',
          'input-accepted',
          'turn-start',
          'turn-cancelled',
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['exit', 'exit-zero'])(
    'orders an unexpected %s process exit after the active failed turn and fences later sends',
    async (scenario) => {
    await withTempDir('happier-public-acp-exit-', async (dir) => {
      const fixture = createFixture(dir, scenario);
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-exit', cwd: dir,
      }, fixture.options, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-exit'],
          input: { text: 'exit' },
          delivery: { kind: 'newTurn', turnId: 'turn-exit' },
        });
        await collectUntil(events, 'runtime-ended');
        const terminalKinds = events.filter((event) => (
          event.kind === 'turn-failed' || event.kind === 'runtime-ended'
        )).map((event) => event.kind);
        expect(terminalKinds).toEqual(['turn-failed', 'runtime-ended']);
        await expect(session.send({
          inputIds: ['input-after-exit'],
          input: { text: 'later' },
          delivery: { kind: 'newTurn', turnId: 'turn-after-exit' },
        })).resolves.toMatchObject({ status: 'unavailable' });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
    },
  );

  it('fails closed for cross-plugin tools and stale generations before spawning', async () => {
    await withTempDir('happier-public-acp-fencing-', async (dir) => {
      const fixture = createFixture(dir, 'completed');
      await expect(createPublicAcpSession({
        kind: 'create', sessionId: 'host-cross-plugin', cwd: dir,
      }, {
        transport: {
          kind: 'stdio',
          executable: {
            kind: 'systemTool',
            id: { pluginId: 'other.plugin', localId: 'fixture-acp' },
          },
        },
      }, fixture.dependencies)).rejects.toThrow(/another plugin's system tool/i);
      expect(fixture.resolve).not.toHaveBeenCalled();

      await expect(createPublicAcpSession({
        kind: 'create', sessionId: 'host-stale', cwd: dir,
      }, fixture.options, { ...fixture.dependencies, isCurrent: () => false }))
        .rejects.toThrow(/no longer current/i);
      expect(fixture.resolve).not.toHaveBeenCalled();
    });
  });

  it('registers only bounded strict-JSON extension methods with the correlated method context', async () => {
    await withTempDir('happier-public-acp-extension-', async (dir) => {
      const fixture = createFixture(dir, 'extension');
      const contexts: Array<{ method: string; requestId?: string; signal: AbortSignal }> = [];
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-extension', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              contexts.push(context);
              return { echoed: params };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-extension'],
          input: { text: 'extension' },
          delivery: { kind: 'newTurn', turnId: 'turn-extension' },
        });
        await collectUntil(events, 'turn-complete');
        expect(contexts).toHaveLength(1);
        expect(contexts[0]).toMatchObject({ method: 'acme/echo', requestId: 'extension-1' });
        expect(contexts[0]?.signal.aborted).toBe(false);
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({ echoed: { value: 'hello extension' } }),
        }));
      } finally {
        subscription.dispose();
        await session.dispose();
      }

      const observedAliasSession = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-extension-observed-alias', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            '_x.ai/echo': () => ({ ok: true }),
          },
        },
      }, fixture.dependencies);
      await observedAliasSession.dispose();

      await expect(createPublicAcpSession({
        kind: 'create', sessionId: 'host-invalid-extension', cwd: dir,
      }, {
        ...fixture.options,
        extensions: { requests: { unnamespaced: () => ({ ok: true }) } },
      }, fixture.dependencies)).rejects.toThrow(/invalid namespaced ACP extension method/i);
    });
  });

  it('commits exact-session extension observations emitted during resume only after the open succeeds', async () => {
    await withTempDir('happier-public-acp-resume-extension-', async (dir) => {
      const createNotificationOptions = (
        fixture: ReturnType<typeof createFixture>,
        observedGoalIds: string[],
      ): AgentAcpRuntimeOptions => ({
        ...fixture.options,
        extensions: {
          notifications: {
            'x.ai/session/update': (params, context) => {
              if (!params || typeof params !== 'object' || Array.isArray(params)) return;
              const notification = params as Readonly<Record<string, unknown>>;
              const update = notification.update;
              if (
                notification.sessionId !== context.providerSessionId
                || !update
                || typeof update !== 'object'
                || Array.isArray(update)
              ) return;
              const goalId = (update as Readonly<Record<string, unknown>>).goal_id;
              if (typeof goalId === 'string') observedGoalIds.push(goalId);
            },
          },
        },
      });

      const successfulFixture = createFixture(dir, 'resume-extension-notification');
      const successfulObservations: string[] = [];
      const session = await createPublicAcpSession({
        kind: 'resume',
        sessionId: 'host-resume-extension',
        providerSessionId: 'provider-resumed',
        cwd: dir,
      }, createNotificationOptions(successfulFixture, successfulObservations), successfulFixture.dependencies);
      expect(successfulObservations).toEqual(['goal-1']);
      await session.dispose();

      const failedFixture = createFixture(dir, 'resume-extension-notification-failed');
      const failedObservations: string[] = [];
      await expect(createPublicAcpSession({
        kind: 'resume',
        sessionId: 'host-resume-extension-failed',
        providerSessionId: 'provider-resumed',
        cwd: dir,
      }, createNotificationOptions(failedFixture, failedObservations), failedFixture.dependencies))
        .rejects.toThrow('resume rejected');
      expect(failedObservations).toEqual([]);

      const abortedFixture = createFixture(dir, 'resume-extension-notification-delayed');
      const abortedObservations: string[] = [];
      const controller = new AbortController();
      const opening = createPublicAcpSession({
        kind: 'resume',
        sessionId: 'host-resume-extension-aborted',
        providerSessionId: 'provider-resumed',
        cwd: dir,
      }, createNotificationOptions(abortedFixture, abortedObservations), {
        ...abortedFixture.dependencies,
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(), 20);
      await expect(opening).rejects.toThrow();
      expect(abortedObservations).toEqual([]);
    });
  });

  it('injects the canonical prompt id and accepts completion evidence only for the current provider session and turn', async () => {
    await withTempDir('happier-public-acp-completion-evidence-', async (dir) => {
      const fixture = createFixture(dir, 'extension-completion');
      const evidenceResults: boolean[] = [];
      let observedContext: Readonly<{ providerSessionId: string; turnId: string }> | null = null;
      let submitAfterSettlement: (() => boolean) | null = null;
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-completion-evidence', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn || !context.providerSessionId) {
                throw new Error('Expected a bound ACP session and active turn');
              }
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              const completedEvidence = { ...evidence, outcome: { kind: 'completed' as const } };
              evidenceResults.push(
                context.currentTurn.submitCompletionEvidence({
                  providerSessionId: 'foreign-session',
                  promptId: evidence.promptId,
                  outcome: { kind: 'completed' },
                }),
                context.currentTurn.submitCompletionEvidence({
                  providerSessionId: evidence.providerSessionId,
                  promptId: 'stale-turn',
                  outcome: { kind: 'completed' },
                }),
                context.currentTurn.submitCompletionEvidence({
                  ...completedEvidence,
                  outcome: { kind: 'future' as never },
                }),
                context.currentTurn.submitCompletionEvidence(completedEvidence),
                context.currentTurn.submitCompletionEvidence(completedEvidence),
              );
              observedContext = {
                providerSessionId: context.providerSessionId,
                turnId: context.currentTurn.turnId,
              };
              submitAfterSettlement = () => context.currentTurn!.submitCompletionEvidence(completedEvidence);
              return { providerSessionId: context.providerSessionId, turnId: context.currentTurn.turnId };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-completion-evidence'],
          input: { text: 'complete through evidence' },
          delivery: { kind: 'newTurn', turnId: 'turn-completion-evidence' },
        });
        await collectUntil(events, 'turn-complete');
        expect(evidenceResults).toEqual([false, false, false, true, false]);
        expect(submitAfterSettlement).not.toBeNull();
        expect((submitAfterSettlement as unknown as () => boolean)()).toBe(false);
        expect(observedContext).toEqual({
          providerSessionId: 'provider-created',
          turnId: 'turn-completion-evidence',
        });
        expect(events.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('releases prompt admission when correlated completion evidence arrives before a stranded prompt RPC', async () => {
    await withTempDir('happier-public-acp-stranded-prompt-evidence-', async (dir) => {
      const fixture = createFixture(dir, 'extension-completion-stranded');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-stranded-prompt-evidence', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn) throw new Error('Expected an active turn');
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              return {
                accepted: context.currentTurn.submitCompletionEvidence({
                  ...evidence,
                  outcome: { kind: 'completed' },
                }),
              };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        const result = await Promise.race([
          session.send({
            inputIds: ['input-stranded-prompt-evidence'],
            input: { text: 'complete despite stranded prompt RPC' },
            delivery: { kind: 'newTurn', turnId: 'turn-stranded-prompt-evidence' },
          }),
          new Promise<'timed-out'>((resolve) => setTimeout(() => resolve('timed-out'), 250)),
        ]);
        expect(result).not.toBe('timed-out');
        await collectUntil(events, 'turn-complete');
        expect(events.filter((event) => event.kind === 'input-accepted')).toHaveLength(1);
        expect(events.filter((event) => event.kind === 'turn-complete')).toHaveLength(1);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('replays a complete provider turn in order when it streams before the prompt response', async () => {
    await withTempDir('happier-public-acp-pre-response-turn-', async (dir) => {
      const fixture = createFixture(dir, 'extension-completion-delayed-stream');
      const evidenceResults: boolean[] = [];
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-pre-response-turn', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn) throw new Error('Expected an active turn');
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              const accepted = context.currentTurn.submitCompletionEvidence({
                ...evidence,
                outcome: { kind: 'completed' },
              });
              evidenceResults.push(accepted);
              return {
                accepted,
              };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-pre-response-turn'],
          input: { text: 'stream the complete turn before acknowledging' },
          delivery: { kind: 'newTurn', turnId: 'turn-pre-response-turn' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');

        expect(evidenceResults).toEqual([true]);
        // Accumulator refinements retain the same durable tool identity.
        const seenToolCalls = new Set<string>();
        const lifecycleEvents = events.filter((event) => {
          if (event.kind !== 'tool-call') return true;
          const identity = `${event.turnId}:${event.toolCallId}`;
          if (seenToolCalls.has(identity)) return false;
          seenToolCalls.add(identity);
          return true;
        });
        const toolCalls = events.filter((event) => event.kind === 'tool-call');
        expect(new Set(toolCalls.map((event) => event.toolCallId))).toEqual(new Set(['pre-response-tool']));
        for (const event of toolCalls) {
          expect(event).toMatchObject({
            turnId: 'turn-pre-response-turn',
            toolName: 'read',
            input: expect.objectContaining({ path: '/workspace/README.md' }),
          });
          expect(event.sequence).toBeLessThan(events.find((candidate) => candidate.kind === 'tool-result')!.sequence);
        }
        expect(lifecycleEvents.map(event => event.kind)).toEqual([
          'provider-session-id',
          'input-accepted',
          'turn-start',
          'message-delta',
          'message-delta',
          'tool-call',
          'tool-result',
          'message-delta',
          'turn-complete',
        ]);
        expect(events.filter((event) => event.kind === 'message-delta' && event.channel === 'reasoning')).toEqual([
          expect.objectContaining({
            turnId: 'turn-pre-response-turn',
            text: 'checking',
          }),
        ]);
        expect(events.filter((event) => event.kind === 'message-delta' && event.channel === 'assistant')).toEqual([
          expect.objectContaining({
            turnId: 'turn-pre-response-turn',
            text: 'assistant before prompt response',
          }),
          expect.objectContaining({
            turnId: 'turn-pre-response-turn',
            text: 'assistant after tool',
          }),
        ]);
        expect(events.filter((event) => (
          event.kind === 'turn-complete'
          || event.kind === 'turn-failed'
          || event.kind === 'turn-cancelled'
        ))).toEqual([
          expect.objectContaining({
            kind: 'turn-complete',
            turnId: 'turn-pre-response-turn',
          }),
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it.each(['completion-retry', 'completion-error-retry', 'request-retry', 'request-reset'] as const)('retains ACP provider limit evidence through canonical Session issue classification (%s)', async failurePath => {
    await withTempDir('happier-public-acp-limit-evidence-', async dir => {
      const fixture = createFixture(dir, failurePath.startsWith('completion') ? 'extension-completion' : 'provider-limit-' + failurePath);
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-limit-evidence', cwd: dir }, {
        ...fixture.options,
        extensions: { requests: { 'acme/echo': (params, context) => {
          const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
          return { accepted: handleGrokPromptComplete({ sessionId: evidence.providerSessionId, promptId: evidence.promptId,
            stopReason: failurePath === 'completion-error-retry' ? 'error' : 'rate_limit',
            agentResult: { retryAfterMs: 120000, ...(failurePath === 'completion-error-retry' ? { status: 429 } : {}), token: 'private-provider-token' },
          }, { ...context, method: GROK_PROMPT_COMPLETE_METHOD }) };
        } } },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['limit-input'], input: { text: 'continue' }, delivery: { kind: 'newTurn', turnId: 'limit-turn' } });
        await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'input-rejected'),
          { timeoutMs: 5000, intervalMs: 10, label: 'provider limit failure' });
        const failure = events.find(event => event.kind === 'turn-failed' || event.kind === 'input-rejected');
        if (!failure || (failure.kind !== 'turn-failed' && failure.kind !== 'input-rejected')) throw new Error('Expected provider failure evidence');
        const issue = classifyPrimarySessionRuntimeIssue({ provider: 'grok', cause: 'session_error', error: failure.diagnostic });
        expect(issue).toMatchObject({ source: 'usage_limit', usageLimit: { limitCategory: 'rate_limit',
          ...(failurePath === 'request-reset' ? { resetAtMs: 1900000000000 } : { resetAtMs: null, retryAfterMs: 120000 }),
        } });
        expect(JSON.stringify(issue)).not.toContain('private-provider-token');
        expect(JSON.stringify(events)).not.toContain('private-provider-token');
        expect(events.some(event => event.kind === 'turn-complete')).toBe(false);
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it.each([
    { source: 'request', limitCategory: 'usage_limit', quotaScope: 'account', retryAfterMs: null },
    { source: 'notification', limitCategory: 'rate_limit', quotaScope: 'unknown', retryAfterMs: 120000 },
  ])('settles Grok quota evidence through its registered ACP runtime ($source)', async ({ source, ...quota }) => {
    await withTempDir('happier-public-acp-grok-quota-', async dir => {
      const fixture = createFixture(dir, `grok-quota-${source}`);
      const { signal } = fixture.dependencies;
      const pluginId = GROK_PLUGIN_MANIFEST.id;
      const agent = PluginAgentContributionV2Schema.parse(GROK_PLUGIN_MANIFEST.contributes.agents?.[0]);
      const runtime = await createGrokAgentRuntime({ plugin: { id: pluginId, version: '0.0.0' }, agent: { id: agent.id }, signal });
      const sessionId = 'host-grok-quota';
      const dependencies = { ...fixture.dependencies, agentId: agent.id, pluginId };
      const context = createAcpSessionRuntimeContextFixture({ agent, pluginId, sessionId, directory: dir, signal,
        protocols: { acp: {
          open: (request, options) => createPublicAcpSession(request, { ...options, transport: fixture.options.transport }, dependencies),
          openExecutionRunConversationV1: (request, options) => createPublicAcpExecutionRunConversation(request, options, dependencies),
        } },
      });
      try {
        const session = await runtime.sessions!.open({
          kind: 'create', sessionId, cwd: dir, launchEnvironment: { values: { HOME: dir }, unset: [] },
        }, context.context);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch(event => { events.push(event); });
        try {
          await session.send({
            inputIds: ['grok-quota-input'], input: { text: 'continue' },
            delivery: { kind: 'newTurn', turnId: 'grok-quota-turn' },
          });
          await waitForCondition(() => events.some(event => event.kind === 'turn-failed' || event.kind === 'turn-complete' || event.kind === 'input-rejected'),
            { timeoutMs: 5000, intervalMs: 10, label: 'Grok ACP prompt settlement' });
          const failures = events.filter(event => event.kind === 'turn-failed' || event.kind === 'input-rejected');
          expect(failures).toHaveLength(1);
          const failure = failures[0]!;
          const issue = classifyPrimarySessionRuntimeIssue({ provider: 'grok', cause: 'session_error', error: failure.diagnostic });
          expect(issue).toMatchObject({ source: 'usage_limit', usageLimit: { ...quota, resetAtMs: null } });
          expect(events.some(event => event.kind === 'turn-complete')).toBe(false);
          expect(JSON.stringify(events)).not.toContain('private-provider-token');
        } finally { subscription.dispose(); await session.dispose(); }
      } finally { await context.dispose(); }
    });
  });

  it.each([false, true])('rejects arbitrary provider payloads and redacts accepted completion messages (diagnostic=%s)', async structured => {
    await withTempDir('happier-public-acp-completion-diagnostic-safety-', async dir => {
      const fixture = createFixture(dir, 'extension-completion');
      const admissions: boolean[] = [];
      const session = await createPublicAcpSession({ kind: 'create', sessionId: 'host-diagnostic-safety', cwd: dir }, {
        ...fixture.options,
        extensions: { requests: { 'acme/echo': (params, context) => {
          if (!context.currentTurn) throw new Error('Expected an active turn');
          const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
          const invalidDiagnostic = { code: 'provider_rate_limit', severity: 'error' as const,
            rawProviderPayload: { token: 'private-provider-token' } };
          admissions.push(context.currentTurn.submitCompletionEvidence({ ...evidence,
            outcome: { kind: 'failed', diagnostic: invalidDiagnostic },
          }));
          return { accepted: context.currentTurn.submitCompletionEvidence({ ...evidence, outcome: {
            kind: 'failed', message: JSON.stringify({ token: 'private-completion-token' }),
            ...(structured ? { diagnostic: { code: 'provider_rate_limit', severity: 'error' as const,
              message: JSON.stringify({ token: 'private-diagnostic-token' }), details: { requestErrorCode: -32000 } } } : {}),
          } }) };
        } } },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => { events.push(event); });
      try {
        await session.send({ inputIds: ['diagnostic-input'], input: { text: 'finish' }, delivery: { kind: 'newTurn', turnId: 'diagnostic-turn' } });
        await collectUntil(events, 'turn-failed');
        expect(admissions).toEqual([false]);
        expect(events.some(event => event.kind === 'turn-complete')).toBe(false);
        expect(JSON.stringify(events)).not.toContain('private-completion-token');
        expect(JSON.stringify(events)).not.toContain('private-diagnostic-token');
        if (structured) expect(events.find(event => event.kind === 'turn-failed')).toMatchObject({
          diagnostic: { code: 'provider_rate_limit', details: { requestErrorCode: -32000 } },
        });
        expect(JSON.stringify(events)).not.toContain('private-provider-token');
      } finally { subscription.dispose(); await session.dispose(); }
    });
  });

  it('projects correlated provider failure evidence as turn-failed rather than successful completion', async () => {
    await withTempDir('happier-public-acp-completion-failure-', async (dir) => {
      const fixture = createFixture(dir, 'extension-completion');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-completion-failure', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn) throw new Error('Expected an active turn');
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              return {
                accepted: context.currentTurn.submitCompletionEvidence({
                  ...evidence,
                  outcome: { kind: 'failed', message: 'provider rate limit' },
                }),
              };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-completion-failure'],
          input: { text: 'fail through evidence' },
          delivery: { kind: 'newTurn', turnId: 'turn-completion-failure' },
        });
        await collectUntil(events, 'turn-failed');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'turn-failed',
          turnId: 'turn-completion-failure',
          diagnostic: expect.objectContaining({
            code: 'acp_turn_failed',
            message: 'provider rate limit',
          }),
        }));
        expect(events.some((event) => event.kind === 'turn-complete')).toBe(false);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('projects only trusted bounded image inputs into declared ACP text-image and image-only prompts', async () => {
    await withTempDir('happier-public-acp-media-', async (dir) => {
      const uploadDir = path.join(dir, '.happier', 'uploads', 'messages', 'message-1');
      const uploadPath = path.join(uploadDir, 'image.png');
      const structuredUploadPath = '.happier/uploads/messages/message-1/image.png';
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await mkdir(uploadDir, { recursive: true });
      await writeFile(uploadPath, bytes);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const uploadedImage = {
        name: 'image.png',
        path: structuredUploadPath,
        mimeType: 'image/png',
        sha256,
        sizeBytes: bytes.length,
      };
      const endUserMessageMeta = {
        happier: {
          kind: 'attachments.v1',
          payload: { attachments: [uploadedImage] },
        },
        happierStructuredInputV1: {
          v: 1,
          imageInputs: [{
            ...uploadedImage,
            type: 'localImage',
            kind: 'image',
            localPath: structuredUploadPath,
            path: structuredUploadPath,
            provenance: { kind: 'sessionAttachmentUpload' },
          }],
        },
      };
      const structuredInput = readHappierStructuredInputV1FromMeta(endUserMessageMeta, {
        allowedLocalImagePaths: readAttachmentEnvelopeLocalImagePaths(endUserMessageMeta),
      });
      expect(structuredInput?.imageInputs).toHaveLength(1);
      const imageInput = structuredInput?.imageInputs?.[0];
      if (!imageInput) throw new Error('Expected the authorized upload to become a structured image input');
      const strictStructuredInput = AgentRuntimeJsonValueV1Schema.parse(structuredInput);
      const fixture = createFixture(dir, 'media');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-media', cwd: dir,
      }, fixture.options, fixture.dependencies);
      expect(session.runtimeCapabilities).toMatchObject({ backend: { session: { media: { acceptsImageInput: { supported: true } } } } });
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await session.send({
          inputIds: ['input-media-text'],
          input: { text: 'look', structuredInput: strictStructuredInput },
          delivery: { kind: 'newTurn', turnId: 'turn-media-text' },
        });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            prompt: [
              { type: 'text', text: 'look' },
              { type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' },
            ],
            promptId: 'turn-media-text',
          }),
        }));

        await session.send({
          inputIds: ['input-media-only'],
          input: { text: '', structuredInput: strictStructuredInput },
          delivery: { kind: 'newTurn', turnId: 'turn-media-only' },
        });
        await waitForCondition(
          () => events.some((event) => event.kind === 'turn-complete' && event.turnId === 'turn-media-only'),
          { timeoutMs: 5_000, intervalMs: 10, label: 'image-only ACP turn completion' },
        );
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-media-only',
          text: JSON.stringify({
            prompt: [{ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' }],
            promptId: 'turn-media-only',
          }),
        }));

        await expect(session.send({
          inputIds: ['input-media-untrusted'],
          input: {
            text: 'untrusted',
            structuredInput: { v: 1, imageInputs: [{ ...imageInput, provenance: { kind: 'untrusted' } }] },
          },
          delivery: { kind: 'newTurn', turnId: 'turn-media-untrusted' },
        })).resolves.toMatchObject({
          status: 'rejected',
          diagnostic: { code: 'browser_media_unavailable' },
        });
        await expect(session.send({
          inputIds: ['input-media-arbitrary-path'],
          input: {
            text: 'arbitrary path',
            structuredInput: AgentRuntimeJsonValueV1Schema.parse({ v: 1, imageInputs: [{ ...imageInput, path: uploadPath }] }),
          },
          delivery: { kind: 'newTurn', turnId: 'turn-media-arbitrary-path' },
        })).resolves.toMatchObject({
          status: 'rejected',
          diagnostic: { code: 'browser_media_unavailable' },
        });
      } finally {
        subscription.dispose();
        await session.dispose();
      }

      const unsupportedFixture = createFixture(dir, 'completed');
      const unsupported = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-media-unsupported', cwd: dir,
      }, unsupportedFixture.options, unsupportedFixture.dependencies);
      expect(unsupported.runtimeCapabilities).toMatchObject({ backend: { session: { media: { acceptsImageInput: { supported: false } } } } });
      try {
        await expect(unsupported.send({
          inputIds: ['input-media-unsupported'],
          input: { text: 'look', structuredInput: strictStructuredInput },
          delivery: { kind: 'newTurn', turnId: 'turn-media-unsupported' },
        })).resolves.toMatchObject({
          status: 'rejected', retryable: false,
          diagnostic: { code: 'browser_media_unavailable' },
        });
      } finally {
        await unsupported.dispose();
      }
    });
  });

  it('allows a provider-declared verified image-input override without weakening trusted media projection', async () => {
    await withTempDir('happier-public-acp-media-override-', async (dir) => {
      const uploadDir = path.join(dir, '.happier', 'uploads', 'messages', 'message-override');
      const uploadPath = path.join(uploadDir, 'image.png');
      const structuredUploadPath = '.happier/uploads/messages/message-override/image.png';
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await mkdir(uploadDir, { recursive: true });
      await writeFile(uploadPath, bytes);
      const imageInput = {
        id: 'image-override',
        kind: 'localImage' as const,
        path: structuredUploadPath,
        mimeType: 'image/png',
        sha256: createHash('sha256').update(bytes).digest('hex'),
        sizeBytes: bytes.length,
        provenance: { kind: 'sessionAttachmentUpload' },
      };
      const fixture = createFixture(dir, 'media-override');
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-media-override', cwd: dir,
      }, {
        ...fixture.options,
        definition: {
          acceptsVerifiedImageInput: true,
          mcp: { policy: 'drop' },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        await expect(session.send({
          inputIds: ['input-media-override'],
          input: { text: 'look', structuredInput: { v: 1, imageInputs: [imageInput] } },
          delivery: { kind: 'newTurn', turnId: 'turn-media-override' },
        })).resolves.toEqual({ status: 'admitted' });
        await collectUntil(events, 'turn-complete');
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          text: JSON.stringify({
            prompt: [
              { type: 'text', text: 'look' },
              { type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' },
            ],
            promptId: 'turn-media-override',
          }),
        }));

        await expect(session.send({
          inputIds: ['input-media-override-image-only'],
          input: { text: '', structuredInput: { v: 1, imageInputs: [imageInput] } },
          delivery: { kind: 'newTurn', turnId: 'turn-media-override-image-only' },
        })).resolves.toEqual({ status: 'admitted' });
        await waitForCondition(
          () => events.some((event) => (
            event.kind === 'turn-complete' && event.turnId === 'turn-media-override-image-only'
          )),
          { timeoutMs: 5_000, intervalMs: 10, label: 'overridden image-only ACP turn completion' },
        );
        expect(events).toContainEqual(expect.objectContaining({
          kind: 'message-delta',
          turnId: 'turn-media-override-image-only',
          text: JSON.stringify({
            prompt: [{ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' }],
            promptId: 'turn-media-override-image-only',
          }),
        }));

        await expect(session.send({
          inputIds: ['input-media-override-untrusted'],
          input: {
            text: 'untrusted',
            structuredInput: { v: 1, imageInputs: [{ ...imageInput, provenance: { kind: 'untrusted' } }] },
          },
          delivery: { kind: 'newTurn', turnId: 'turn-media-override-untrusted' },
        })).resolves.toMatchObject({
          status: 'rejected', diagnostic: { code: 'browser_media_unavailable' },
        });
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('ignores otherwise matching proprietary completion evidence after cancellation', async () => {
    await withTempDir('happier-public-acp-completion-after-cancel-', async (dir) => {
      const fixture = createFixture(dir, 'extension-completion');
      let submitEvidence: (() => boolean) | null = null;
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-completion-after-cancel', cwd: dir,
      }, {
        ...fixture.options,
        extensions: {
          requests: {
            'acme/echo': (params, context) => {
              if (!context.currentTurn) throw new Error('Expected an active turn');
              const evidence = params as Readonly<{ providerSessionId: string; promptId: string }>;
              submitEvidence = () => context.currentTurn!.submitCompletionEvidence({
                ...evidence,
                outcome: { kind: 'completed' },
              });
              return { observed: true };
            },
          },
        },
      }, fixture.dependencies);
      const events: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch((event) => { events.push(event); });
      try {
        const sending = session.send({
          inputIds: ['input-completion-after-cancel'],
          input: { text: 'cancel before evidence' },
          delivery: { kind: 'newTurn', turnId: 'turn-completion-after-cancel' },
        });
        await waitForCondition(
          () => submitEvidence !== null,
          { timeoutMs: 5_000, intervalMs: 10, label: 'completion evidence hook before cancellation' },
        );
        await expect(session.cancel?.({
          turnId: 'turn-completion-after-cancel',
          reason: 'user',
        })).resolves.toMatchObject({ status: 'requested' });
        await expect(sending).resolves.toEqual({ status: 'admitted' });
        expect(submitEvidence).not.toBeNull();
        expect((submitEvidence as unknown as () => boolean)()).toBe(false);
        await collectUntil(events, 'turn-cancelled');
        expect(events.filter((event) => event.kind === 'turn-complete')).toHaveLength(0);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    });
  });

  it('disposes and fences the public session when its generation signal aborts', async () => {
    await withTempDir('happier-public-acp-abort-', async (dir) => {
      const fixture = createFixture(dir, 'hanging');
      const controller = new AbortController();
      const session = await createPublicAcpSession({
        kind: 'create', sessionId: 'host-abort', cwd: dir,
      }, fixture.options, { ...fixture.dependencies, signal: controller.signal });
      await session.send({
        inputIds: ['input-before-abort'],
        input: { text: 'wait' },
        delivery: { kind: 'newTurn', turnId: 'turn-before-abort' },
      });
      controller.abort();
      await waitForCondition(
        async () => (await session.send({
          inputIds: ['input-after-abort'],
          input: { text: 'later' },
          delivery: { kind: 'newTurn', turnId: 'turn-after-abort' },
        })).status === 'unavailable',
        { timeoutMs: 5_000, intervalMs: 10, label: 'aborted public ACP runtime fencing' },
      );
      await expect(session.cancel?.({ turnId: 'turn-before-abort', reason: 'user' }))
        .resolves.toMatchObject({ status: 'unavailable' });
      await session.dispose();
    });
  });

  it.each([
    {
      name: 'preserves a non-blank opaque id byte-exactly',
      forkedProviderSessionId: OPAQUE_HISTORY_FORK_PROVIDER_SESSION_ID,
      accepted: true,
    },
    {
      name: 'rejects a blank-only id',
      forkedProviderSessionId: ' \n\t ',
      accepted: false,
    },
  ] as const)('$name from an extension-backed ACP fork', async ({
    forkedProviderSessionId,
    accepted,
  }) => {
    await withTempDir('happier-public-acp-websocket-history-fork-', async (dir) => {
      const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
      await new Promise<void>((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP WebSocket address');
      const loadedProviderSessionIds: string[] = [];
      server.on('connection', (socket) => {
        socket.on('message', (raw) => {
          const request = JSON.parse(raw.toString()) as Readonly<{
            id?: string | number;
            method?: string;
            params?: Readonly<{ sessionId?: string }>;
          }>;
          const send = (result: unknown) => socket.send(JSON.stringify({
            jsonrpc: '2.0',
            id: request.id,
            result,
          }));
          if (request.method === 'initialize') {
            send({
              protocolVersion: 1,
              agentCapabilities: { loadSession: true },
              authMethods: [],
            });
          } else if (request.method === 'x.ai/session/fork') {
            send({ newSessionId: forkedProviderSessionId });
          } else if (request.method === 'session/load') {
            if (typeof request.params?.sessionId === 'string') {
              loadedProviderSessionIds.push(request.params.sessionId);
            }
            send({});
          } else if (request.id !== undefined) {
            send({});
          }
        });
      });

      const fixture = createFixture(dir, 'completed');
      let session: Awaited<ReturnType<typeof createPublicAcpSession>> | null = null;
      try {
        const opening = createPublicAcpSession({
          kind: 'fork',
          sessionId: 'host-websocket-history-child',
          cwd: dir,
          source: {
            sessionId: 'host-parent',
            providerSessionId: 'provider-parent',
            cwd: '/source-workspace',
          },
        }, {
          transport: {
            kind: 'webSocket',
            url: `ws://127.0.0.1:${address.port}/acp`,
            timeouts: { initializeMs: 2_000, idleMs: 20 },
          },
          definition: createHistoryDefinition(),
        }, fixture.dependencies);
        if (!accepted) {
          await expect(opening).rejects.toThrow(
            'ACP history fork response did not include a valid provider session id',
          );
          expect(loadedProviderSessionIds).toEqual([]);
          return;
        }

        session = await opening;
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch((event) => { events.push(event); });
        try {
          await collectUntil(events, 'provider-session-id');
          expect(loadedProviderSessionIds).toEqual([forkedProviderSessionId]);
          expect(loadedProviderSessionIds).not.toContain(forkedProviderSessionId.trim());
          expect(events).toContainEqual(expect.objectContaining({
            kind: 'provider-session-id',
            providerSessionId: forkedProviderSessionId,
          }));
          expect(events).not.toContainEqual(expect.objectContaining({
            kind: 'provider-session-id',
            providerSessionId: forkedProviderSessionId.trim(),
          }));
        } finally {
          subscription.dispose();
        }
      } finally {
        await session?.dispose();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  it('opens a declared WebSocket ACP endpoint and disposes its owned connection once', async () => {
    await withTempDir('happier-public-acp-websocket-', async (dir) => {
      const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
      await new Promise<void>((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP WebSocket address');
      let closeCount = 0;
      server.on('connection', (socket) => {
        socket.on('close', () => { closeCount += 1; });
        socket.on('message', (raw) => {
          const request = JSON.parse(raw.toString()) as Readonly<{
            id?: string | number;
            method?: string;
            params?: Readonly<{ sessionId?: string }>;
          }>;
          const send = (value: unknown) => socket.send(JSON.stringify(value));
          if (request.method === 'initialize') {
            send({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
          } else if (request.method === 'session/new') {
            send({ jsonrpc: '2.0', id: request.id, result: { sessionId: 'websocket-provider-session' } });
          } else if (request.method === 'session/prompt') {
            send({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: request.params?.sessionId,
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: { type: 'text', text: 'websocket response' },
                },
              },
            });
            send({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn' } });
          } else if (request.id !== undefined) {
            send({ jsonrpc: '2.0', id: request.id, result: {} });
          }
        });
      });

      const fixture = createFixture(dir, 'completed');
      let session: Awaited<ReturnType<typeof createPublicAcpSession>> | null = null;
      try {
        session = await createPublicAcpSession({
          kind: 'create', sessionId: 'host-websocket', cwd: dir,
        }, {
          transport: {
            kind: 'webSocket',
            url: `ws://127.0.0.1:${address.port}/acp`,
            timeouts: { initializeMs: 2_000, idleMs: 20 },
          },
        }, fixture.dependencies);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch((event) => { events.push(event); });
        try {
          await expect(session.send({
            inputIds: ['input-websocket'],
            input: { text: 'hello websocket' },
            delivery: { kind: 'newTurn', turnId: 'turn-websocket' },
          })).resolves.toEqual({ status: 'admitted' });
          await collectUntil(events, 'turn-complete');
          expect(events).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'message-delta', text: 'websocket response' }),
            expect.objectContaining({ kind: 'turn-complete', turnId: 'turn-websocket' }),
          ]));
        } finally {
          subscription.dispose();
        }
        await session.dispose();
        await session.dispose();
        await waitForCondition(
          () => closeCount === 1,
          { timeoutMs: 2_000, intervalMs: 10, label: 'one WebSocket close' },
        );
      } finally {
        await session?.dispose();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  it('preserves unknown custody and ends the runtime when TCP is lost before provider effect', async () => {
    await withTempDir('happier-public-acp-tcp-loss-', async (dir) => {
      const server = createServer((socket) => {
        let buffer = '';
        socket.setEncoding('utf8');
        socket.on('data', (chunk) => {
          buffer += chunk;
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const request = JSON.parse(line) as Readonly<{
              id?: string | number;
              method?: string;
            }>;
            const send = (value: unknown) => socket.write(`${JSON.stringify(value)}\n`);
            if (request.method === 'initialize') {
              send({ jsonrpc: '2.0', id: request.id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
            } else if (request.method === 'session/new') {
              send({ jsonrpc: '2.0', id: request.id, result: { sessionId: 'tcp-provider-session' } });
            } else if (request.method === 'session/prompt') {
              socket.destroy();
            } else if (request.id !== undefined) {
              send({ jsonrpc: '2.0', id: request.id, result: {} });
            }
          }
        });
      });
      await new Promise<void>((resolve, reject) => {
        server.listen(0, '127.0.0.1', resolve);
        server.once('error', reject);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');

      const fixture = createFixture(dir, 'completed');
      let session: Awaited<ReturnType<typeof createPublicAcpSession>> | null = null;
      try {
        session = await createPublicAcpSession({
          kind: 'create', sessionId: 'host-tcp', cwd: dir,
        }, {
          transport: {
            kind: 'tcp',
            host: '127.0.0.1',
            port: address.port,
            timeouts: { initializeMs: 2_000, idleMs: 20 },
          },
        }, fixture.dependencies);
        const events: AgentSessionRuntimeEvent[] = [];
        const subscription = session.watch((event) => { events.push(event); });
        try {
          await expect(session.send({
            inputIds: ['input-tcp-loss'],
            input: { text: 'disconnect now' },
            delivery: { kind: 'newTurn', turnId: 'turn-tcp-loss' },
          })).resolves.toEqual({ status: 'admitted' });
          await collectUntil(events, 'runtime-ended');
          expect(events).toContainEqual(expect.objectContaining({
            kind: 'input-custody-unknown', inputIds: ['input-tcp-loss'],
          }));
          expect(events.some((event) => event.kind === 'input-accepted' || event.kind.startsWith('turn-'))).toBe(false);
          const invariant = createAgentSessionTurnInvariant({ sessionId: 'host-tcp' });
          expect(events.map((event) => invariant.observe(event).status)).toEqual(events.map(() => 'accepted'));
          expect(events.filter((event) => event.kind === 'runtime-ended')).toEqual([
            expect.objectContaining({
              kind: 'runtime-ended',
              cause: 'connectionLost',
              retryable: true,
              diagnostic: expect.objectContaining({ code: 'acp_connection_lost' }),
            }),
          ]);
          await expect(session.send({
            inputIds: ['input-after-tcp-loss'],
            input: { text: 'must not remain pending' },
            delivery: { kind: 'newTurn', turnId: 'turn-after-tcp-loss' },
          })).resolves.toMatchObject({ status: 'unavailable' });
        } finally {
          subscription.dispose();
        }
      } finally {
        await session?.dispose();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
