import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AgentSessionRuntimeContext, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

import { createAgentNativeHomeReadService } from '@/agent/runtime/nativeHomeFileService';
import { withRealForegroundAdmissionFixture } from '@/daemon/agentRuntime/foregroundAdmission.testkit';
import { createClaudeForegroundConnectedAccountFixture } from '@/daemon/agentRuntime/prepareForegroundAdmission.codexConnectedServices.testkit';
import { projectManifestAgentContribution } from '@/plugins/projection/registry/projectManifestAgentContribution';
import { buildRecoveryIntentFromUsageLimitIssue } from '@/session/usageLimitRecoveryControls/buildUsageLimitRecoveryIntent';
import { withTempDir } from '@/testkit/fs/tempDir';
import {
  createEventsFixture,
  createPluginContextFixture,
  createSdkExecFixture,
  createTerminalHostFixture,
} from '../../../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit';
import { createClaudeAgentSdkTurnOperations } from '../../../../../../../packages/plugins/claude/src/agent/runtime/remote/sdk/session';
import { createClaudeNativeSessionRuntimeFromOperations } from '../../../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime';
import { AGENT_STATE_SHARING_DESCRIPTOR } from '../../../../../../../packages/plugins/claude/src/agent/definition';
import { CLAUDE_CODE_NATIVE_AUTH_PROVENANCE_FILE_NAME } from '../../../../../../../packages/plugins/claude/src/agent/auth/services/native/provenance';
import { classifyPrimarySessionRuntimeIssue } from './classifyPrimarySessionRuntimeIssue';
import { createNativeAgentSessionOperations, resolveNativeAgentSessionNativeHomeService } from '../../registry/engineRegistry/nativeAgentSession';
import { createSessionTurnLifecycle } from '../turn/lifecycle';

describe('Claude SDK quota failure through the primary runtime issue owner', () => {
  it('attributes measured exhaustion and recovery to the materialized single-profile credential', async () => {
    const account = await createClaudeForegroundConnectedAccountFixture();
    const sessionId = 'single-profile-quota';
    const turnId = 'single-profile-turn';
    const resetAtMs = Math.floor(Date.now() / 1000) * 1000 + 60_000;
    try {
      await withRealForegroundAdmissionFixture({ runtimeOptions: account.runtimeOptions }, async fixture => {
        const admission = await fixture.prepare({
          agentId: 'claude', backendTarget: { kind: 'backend', backendId: 'claude', sourceKind: 'built_in' },
          connectedServices: account.connectedServices,
        }, await account.dependenciesFor(fixture.runtime.registry, fixture.directory));
        if (!admission.ok) throw new Error(admission.error.code);
        const claimed = await admission.prepared.claim({
          canonicalSessionId: sessionId, httpPort: 40123, foregroundSatisfiedProfileSecretRequirementNames: [],
        });
        if (!claimed.ok) throw new Error(claimed.error.code);
        const root = claimed.environment.CLAUDE_CONFIG_DIR;
        if (!root) throw new Error('Claude native home was not prepared');
        const nativeHome = createAgentNativeHomeReadService({
          root, declaredFileIds: AGENT_STATE_SHARING_DESCRIPTOR.authIsolation.secretEntries,
        });
        if (!nativeHome) throw new Error('Claude native home is unreadable');

        const exec = createSdkExecFixture();
        const base = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { exec: exec.service });
        const ctx = { ...base, agentRuntime: { ...base.agentRuntime, nativeHome } };
        const directory = fixture.directory;
        const launchEnv = claimed.environment;
        const operations = createClaudeAgentSdkTurnOperations({
          ctx, directory, launchEnv, happierSessionId: sessionId, permissionMode: 'default',
        });
        const native = createClaudeNativeSessionRuntimeFromOperations(operations, { kind: 'create', sessionId,
          cwd: directory, launchEnvironment: { values: launchEnv, unset: [] } }, {
          services: { exec: exec.service }, session: { services: {
            activeInput: { bind: () => ({ dispose() {} }), publishStatus() {} }, models: { bind: () => ({ dispose() {} }) },
          } },
        } as unknown as AgentSessionRuntimeContext);
        const failures: Extract<AgentSessionRuntimeEvent, { kind: 'turn-failed' }>[] = [];
        native.watch(event => { if (event.kind === 'turn-failed') failures.push(event); });
        try {
          await expect(native.send({ inputIds: ['single-profile-input'], input: { text: 'prompt' },
            delivery: { kind: 'newTurn', turnId } })).resolves.toEqual({ status: 'admitted' });
          await exec.emit({ type: 'rate_limit_event', rate_limit_info: {
            status: 'rejected', rateLimitType: 'five_hour', resetsAt: resetAtMs / 1000,
            overageStatus: 'rejected', overageDisabledReason: 'org_level_disabled', isUsingOverage: false,
            unifiedWindows: { five_hour: { utilization: 1, resetsAt: resetAtMs / 1000 } },
          } });
          await exec.emit({ type: 'result', subtype: 'success', is_error: true,
            session_id: 'native-single-profile', api_error_status: 429, result: "You've hit your session limit",
          });
          await vi.waitFor(() => expect(failures).toHaveLength(1));
          const failure = failures[0]!;
          const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', provider: 'claude',
            occurredAt: Date.now(), error: failure.diagnostic });
          const intent = buildRecoveryIntentFromUsageLimitIssue({ issue, connectedServices: account.connectedServices });
          const serviceId = 'happier.agent.claude/claude-subscription';
          expect({ diagnostic: failure.diagnostic, issue, intent }).toMatchObject({
            diagnostic: { details: { runtimeAuthClassification: { profileId: 'work', groupId: null,
              expectedCredentialRevision: account.revision, sourceProviderAccountId: 'work-account',
              sourceProviderOrganizationId: 'work-org' } } },
            issue: { code: 'usage_limit', usageLimit: {
              connectedService: { serviceId, profileId: 'work', groupId: null }, resetAtMs, effectiveMeterId: 'five_hour',
              allWindows: [{ meterId: 'five_hour', remainingPct: 0, resetAtMs }],
            } },
            intent: { status: 'waiting', resetAtMs, selectedAuth: { kind: 'profile', serviceId, profileId: 'work' } },
          });
        } finally { await native.dispose('session_closed'); }
      });
    } finally {
      await account.cleanup();
      vi.restoreAllMocks();
    }
  });

  it.each(['selected home', 'selected home and config source'] as const)(
    'carries the issued profile and measured SDK window into the durable failed turn with %s',
    async homeLayout => withTempDir('happier-claude-measured-quota-', async cwd => {
        const exec = createSdkExecFixture();
        const base = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { exec: exec.service });
        const revision = 'csr_abcdefghijklmnopqrstuv';
        const sessionId = 'measured-quota-session';
        const turnId = 'measured-quota-turn';
        const serviceId = 'happier.agent.claude/claude-subscription';
        const selectedHome = join(cwd, 'selected-home');
        const configSource = join(cwd, 'config-source');
        await mkdir(selectedHome);
        await mkdir(configSource);
        await writeFile(join(selectedHome, CLAUDE_CODE_NATIVE_AUTH_PROVENANCE_FILE_NAME), JSON.stringify({
          v: 1, serviceId: 'claude-subscription', credentialProfileId: 'issued-profile',
          credentialFingerprint: `sha256:${'a'.repeat(64)}`, credentialRevision: revision,
        }));
        const launchEnv = {
          CLAUDE_CONFIG_DIR: selectedHome,
          ...(homeLayout === 'selected home and config source' ? { HAPPIER_CLAUDE_NATIVE_CONFIG_DIR: configSource } : {}),
          HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([
            { kind: 'profile', serviceId, profileId: 'issued-profile', credentialRevision: revision },
          ]),
        };
        const agent = projectManifestAgentContribution({
          definition: { id: 'claude', title: 'Claude', runtime: { kind: 'custom' }, primary: 'sessions',
            capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: false } } },
          pluginId: 'happier.agent.claude', provenance: 'external', source: { kind: 'package' },
        });
        const nativeHome = await resolveNativeAgentSessionNativeHomeService({
          agent: { ...agent, catalogEntry: {
            getConnectedServiceStateSharingDescriptor: async () => ({ providerId: 'claude', ...AGENT_STATE_SHARING_DESCRIPTOR }),
          } },
          sourceEnvironment: launchEnv,
        });
        if (!nativeHome) throw new Error('Claude native home is unreadable');
        const ctx = { ...base, agentRuntime: { ...base.agentRuntime, nativeHome } };
        const context = { services: { exec: exec.service }, session: { services: {
          activeInput: { bind: () => ({ dispose() {} }), publishStatus() {} }, models: { bind: () => ({ dispose() {} }) },
        } } } as unknown as AgentSessionRuntimeContext;
        const native = createClaudeNativeSessionRuntimeFromOperations(createClaudeAgentSdkTurnOperations({
          ctx, directory: cwd, launchEnv, happierSessionId: sessionId, permissionMode: 'default',
          enableFileCheckpointing: true,
        }), { kind: 'create', sessionId, cwd, launchEnvironment: { values: launchEnv, unset: [] } }, context);
        const host = createNativeAgentSessionOperations(native, sessionId, undefined, undefined, undefined, undefined, undefined, {
          context, cwd, connectedAccounts: [], capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
          cancellation: { declared: false }, configuration: { declared: false }, compaction: { capability: null },
        });
        const durableIssues: SessionRuntimeIssueV1[] = [];
        const lifecycle = createSessionTurnLifecycle({ agentId: 'claude', session: {
          sessionId,
          enqueueSessionTurnMutation(mutation) {
            if (mutation.action === 'fail') durableIssues.push(mutation.issue);
          },
        } });
        const rawFailures: Extract<AgentSessionRuntimeEvent, { kind: 'turn-failed' }>[] = [];
        const nativeTerminals: string[] = [];
        const nativeSubscription = native.watch(event => {
          if (event.kind === 'turn-rollback-boundary' || event.kind === 'turn-failed') nativeTerminals.push(event.kind);
          if (event.kind === 'turn-failed') rawFailures.push(event);
        });
        const unsubscribe = host.subscribeRuntimeEvents(event => lifecycle.observeRuntimeEvent(event));
        const resetAtMs = Math.floor(Date.now() / 1000) * 1000 + 60_000;
        const expectedWindow = { meterId: 'five_hour', remainingPct: 0, resetAtMs };
        try {
          await host.sendTurnPrompt('prompt', { localId: 'measured-quota-input', turnId });
          await exec.emit({ type: 'rate_limit_event', rate_limit_info: {
            status: 'rejected', rateLimitType: 'five_hour',
            unifiedWindows: { five_hour: { utilization: 1, resetsAt: resetAtMs / 1000 } },
          } });
          await exec.emit({ type: 'result', subtype: 'error_during_execution', is_error: true,
            session_id: 'native-measured-quota', apiErrorStatus: 429, error: 'rate_limit_error', errors: ['Usage limit reached'],
            quotaLimits: { providerLimitId: 'five_hour', utilization: 100, resetAtMs },
          });
          await vi.waitFor(() => expect(nativeTerminals).toEqual(['turn-rollback-boundary', 'turn-failed']));
          await vi.waitFor(() => expect(durableIssues).toHaveLength(1));
          expect(rawFailures).toMatchObject([{ diagnostic: { details: {
            runtimeAuthClassification: { serviceId, profileId: 'issued-profile', expectedCredentialRevision: revision },
            usageLimit: { effectiveMeterId: 'five_hour', allWindows: [expectedWindow] },
          } } }]);
          expect(durableIssues).toMatchObject([{ source: 'usage_limit', usageLimit: {
            connectedService: { serviceId, profileId: 'issued-profile', groupId: null },
            resetAtMs, effectiveMeterId: 'five_hour', allWindows: [expectedWindow],
          } }]);
          expect(buildRecoveryIntentFromUsageLimitIssue({ issue: durableIssues[0]! })).toMatchObject({
            status: 'waiting', resetAtMs, nextCheckAtMs: resetAtMs,
            selectedAuth: { kind: 'profile', serviceId, profileId: 'issued-profile' },
          });
        } finally {
          unsubscribe();
          nativeSubscription.dispose();
          lifecycle.dispose();
          await host.resetOrDisposeRuntime('session_closed');
        }
    }),
  );

  it.each([
    { entry: 'short-throttle', text: 'Too many requests', resetAtMs: null },
    { entry: 'assistant', text: "You've hit your weekly limit · resets Nov 9, 4pm (Europe/Amsterdam)", resetAtMs: Date.parse('2026-11-09T15:00:00Z') },
    { entry: 'result', text: "You've hit your weekly limit · resets Nov 9, 4pm (Europe/Amsterdam)", resetAtMs: Date.parse('2026-11-09T15:00:00Z') },
    { entry: 'result', text: 'Usage limit reached · resets sometime (Unknown/Zone)', resetAtMs: null },
    { entry: 'result', text: 'Usage limit reached', resetAtMs: null },
  ] as const)('carries the $entry failure and honest reset for $text', async ({ entry, text, resetAtMs }) => {
    const groupId = entry === 'assistant' ? null : 'issued-pool';
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-07T09:00:00Z'));
    const exec = createSdkExecFixture();
    const base = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { exec: exec.service });
    // Native-home reads and the SDK process are genuine system boundaries. Keep
    // the request identity, event codecs, auth adapter and host classifier real.
    const ctx = { ...base, agentRuntime: { ...base.agentRuntime, nativeHome: {
      async readFiles() {
        return {
          '.claude.json': new TextEncoder().encode(JSON.stringify({ oauthAccount: { accountUuid: 'issued-account' } })),
          '.happier-claude-connected-service-home.json': new TextEncoder().encode(JSON.stringify({
            v: 1, serviceId: 'claude-subscription', credentialProfileId: 'issued-profile', credentialCreatedAt: 1,
            ...(groupId ? { groupId, generation: 4 } : {}), credentialRevision: 'csr_abcdefghijklmnopqrstuv',
          })),
        };
      },
    } } };
    const launchEnv = { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([groupId ? {
      kind: 'group', serviceId: 'claude-subscription', groupId: 'issued-pool', activeProfileId: 'issued-profile',
      fallbackProfileId: 'issued-profile', generation: 4, credentialRevision: 'csr_abcdefghijklmnopqrstuv',
    } : { kind: 'profile', serviceId: 'claude-subscription', profileId: 'issued-profile',
      credentialRevision: 'csr_abcdefghijklmnopqrstuv' }]) };
    const operations = createClaudeAgentSdkTurnOperations({ ctx, directory: '/tmp/claude-quota-issue', launchEnv,
      happierSessionId: 'quota-session', permissionMode: 'default' });
    // The host's lifecycle ports are outside the native plugin under test.
    const context = { services: { exec: exec.service }, session: { services: {
      activeInput: { bind: () => ({ dispose() {} }), publishStatus() {} }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext;
    const native = createClaudeNativeSessionRuntimeFromOperations(operations, { kind: 'create', sessionId: 'quota-session',
      cwd: '/tmp/claude-quota-issue', launchEnvironment: { values: launchEnv, unset: [] } }, context);
    const host = createNativeAgentSessionOperations(native, 'quota-session', undefined, undefined, undefined, undefined, undefined, {
      context, cwd: '/tmp/claude-quota-issue', connectedAccounts: [],
      capabilities: { open: ['create'], delivery: ['newTurn'], cancel: false },
      cancellation: { declared: false }, configuration: { declared: false }, compaction: { capability: null },
    });
    const events: AgentSessionRuntimeEvent[] = [];
    // Public lifecycle subscribers receive the real host's sanitized projection.
    host.subscribeRuntimeEvents(event => events.push(event));
    try {
      await host.sendTurnPrompt('prompt', { localId: 'quota-input', turnId: 'quota-turn' });
      await vi.waitFor(() => expect(exec.spawnClient).toHaveBeenCalledOnce());
      if (entry === 'short-throttle') {
        await exec.emit({ type: 'assistant', error: 'rate_limit', is_api_error_message: true,
          api_error_type: 'rate_limit_error', api_error_status: 429, headers: { 'Retry-After': '35' },
          session_id: 'native-quota',
          message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text }] } });
      } else if (entry === 'assistant') {
        // Q2 native transcript: be82cee5-ec9d-4c1f-b92e-913600215c7a,
        // 2026-11-07T14:46:42.636Z (non-error content and identities redacted).
        await exec.emit({ type: 'assistant', error: 'rate_limit', apiErrorStatus: 429, isApiErrorMessage: true,
          timestamp: '2026-11-07T14:46:42.636Z', uuid: '23f755cf-5859-4de0-8788-34684a91b07b',
          sessionId: 'be82cee5-ec9d-4c1f-b92e-913600215c7a',
          message: { role: 'assistant', model: '<synthetic>', stop_reason: 'stop_sequence', content: [{ type: 'text', text }] } });
      }
      await exec.emit({ type: 'result', subtype: 'error_during_execution', is_error: true,
        session_id: 'native-quota', errors: [entry === 'assistant' ? 'Execution failed' : text] });
      await vi.waitFor(() => expect(events.some(event => event.kind === 'turn-failed')).toBe(true));
      const failure = events.find(event => event.kind === 'turn-failed');
      if (failure?.kind !== 'turn-failed') throw new Error('Missing native failure');
      const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', provider: 'claude',
        occurredAt: Date.now(), error: failure.diagnostic });
      if (entry === 'short-throttle') {
        expect(issue).toMatchObject({ source: 'agent_status_error', temporaryThrottle: {
          v: 1, retryAfterMs: 35_000, recoverability: 'retry',
        } });
        return;
      }
      expect(issue).not.toHaveProperty('temporaryThrottle');
      expect(issue).toMatchObject({ code: 'usage_limit', source: 'usage_limit', agentId: 'claude', usageLimit: {
        v: 1, resetAtMs, quotaScope: 'account', recoverability: groupId ? 'switch_account' : 'wait',
        connectedService: { serviceId: 'happier.agent.claude/claude-subscription', profileId: 'issued-profile', groupId },
      } });
    } finally {
      await host.resetOrDisposeRuntime('session_closed');
      clock.mockRestore();
    }
  });
});
