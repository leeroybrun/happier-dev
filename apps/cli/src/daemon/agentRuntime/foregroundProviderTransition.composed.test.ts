import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { z } from 'zod/mini';
import { resolveAgentCliOverrideEnvKey } from '@happier-dev/cli-common/agents/resolution';

import {
  authorizeCurrentAgentRuntimeDaemonModelTransition,
  dispatchCurrentRunnerDaemonPluginService,
} from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { prepareRunnerProviderBindingReplacement } from '@/agent/runtime/session/process/runnerDaemonPluginServices';
import { configuration } from '@/configuration';
import { readCredentials } from '@/persistence';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { writeExecutableShim } from '@/testkit/fs/executableShim';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { registerExternalSessionIdentity } from '../sessions/onHappySessionWebhook';
import { reattachTrackedSessionsFromMarkers } from '../sessions/reattachFromMarkers';
import type { TrackedSessionMap } from '../sessions/sessionTrackingKey';
import { createRequesterSessionControlRuntimeFixture } from '../testkit/requesterSessionControlRuntimeFixture';
import { createForegroundAgentRuntimeAdmissionOwner } from './foregroundAdmission';
import { withForegroundProviderFixture } from './prepareForegroundAdmission.providers.testkit';
import { promoteForegroundDaemonServiceAuthority } from './promoteForegroundDaemonServiceAuthority';
import type { AgentRuntimeDaemonServiceAuthorityExpectedInput } from './sessionBridgeAuthorization';

it.each([
  { initialModel: 'provider', agentId: undefined, label: 'config-file Agent' },
  { initialModel: 'default', agentId: undefined, label: 'config-file Agent' },
  { initialModel: 'default', agentId: 'pi', label: 'Pi' },
  { initialModel: 'default', agentId: 'claude', label: 'Claude' },
  { initialModel: 'default', agentId: 'codex', label: 'Codex' },
] as const)('changes Provider models in a terminal Session launched on $initialModel with $label across a daemon restart', { timeout: 60_000 }, async ({ initialModel, agentId }) => {
  await withForegroundProviderFixture({ ...(agentId ? { agentId } : { configFileAgent: true }), additionalProviderConnection: true,
    settings: { version: 1, providerSecretValue: 'selected-terminal-key' } }, async (fixture) => {
    const trackedSessions: TrackedSessionMap = new Map();
    const registry = new ConnectedServiceRuntimeRegistry();
    const credentials = await readCredentials();
    if (!credentials) throw new Error('Foreground fixture credentials unavailable');
    let daemonEnvironment: NodeJS.ProcessEnv | undefined;
    if (agentId === 'claude' || agentId === 'codex') {
      const version = agentId === 'claude' ? '2.1.292' : 'codex-cli 0.147.0';
      const command = await writeExecutableShim({
        dir: fixture.directory,
        fileName: process.platform === 'win32' ? `${agentId}.cmd` : agentId,
        contents: process.platform === 'win32' ? `@echo off\r\necho ${version}\r\n` : `#!/bin/sh\necho '${version}'\n`,
      });
      daemonEnvironment = {
        PATH: fixture.directory, [resolveAgentCliOverrideEnvKey(agentId)]: command,
        CLAUDE_CONFIG_DIR: fixture.directory, CODEX_HOME: fixture.directory,
      };
    }
    const startHost = (tracked: TrackedSessionMap, controller = fixture.runtime.controller) => createRequesterSessionControlRuntimeFixture({
      happyHomeDir: fixture.home,
      activeServerDir: configuration.activeServerDir,
      serverId: configuration.activeServerId,
      serverHttpBaseUrl: configuration.serverUrl,
      machineId: 'machine-1',
      custodianAccountId: 'foreground-account',
      credentials,
      processEnv: daemonEnvironment,
      connectedServicesMaterializationBaseDir: join(fixture.home, 'connected-services'),
      registry,
      trackedSessions: tracked,
      getRequester: () => null,
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      startup: {
        pluginRuntimeController: controller,
        resolveSessionSpawnDirectTargetTransport: undefined,
        resolveCurrentMachineExecutionOriginContext: async () => ({
          machineId: 'machine-1', serverIdentityId: configuration.activeServerId,
        }),
      },
    });
    const providerSelection = fixture.request({ profileId: undefined }).selection?.ref;
    if (!providerSelection || !('providerConnectionId' in providerSelection) || !providerSelection.providerConnectionId) {
      throw new Error('Foreground fixture Provider selection unavailable');
    }
    const provider = { ...providerSelection, providerConnectionId: providerSelection.providerConnectionId };
    const overrides = { profileId: undefined, ...(initialModel === 'default' ? { selection: undefined } : {}) };
    const request = fixture.request(overrides);
    const sessionId = request.sessionId;
    let host = await startHost(trackedSessions);
    let restoredRuntime: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | undefined;
    let authority: AgentRuntimeDaemonServiceAuthorityExpectedInput | undefined;
    const admission = createForegroundAgentRuntimeAdmissionOwner({
      connectedServiceRuntimeRegistry: registry,
      prepare: () => fixture.prepare(overrides),
      getHttpPort: () => host.runtime.controlPort,
      async promoteDaemonServiceAuthority(input) {
        const promoted = await promoteForegroundDaemonServiceAuthority({
          ...input, trackedSessions, happyHomeDir: fixture.home, publicReleaseRing: configuration.publicReleaseRing,
        });
        if (promoted) authority = {
          happyHomeDir: fixture.home, publicReleaseRing: configuration.publicReleaseRing,
          path: input.authorityFilePath, sessionId, runner: input.runner, retainedAgent: input.retainedAgent,
        };
        return promoted;
      },
    });
    try {
      const admitted = await admission.admit(request);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const report = () => registerExternalSessionIdentity({
        trackedSessionsByKey: trackedSessions, pid: request.foregroundPid, sessionId,
        metadata: { path: request.directory, host: 'fixture', startedBy: 'terminal', machineId: 'machine-1' },
      });
      const tracked = await report();
      if (!tracked) throw new Error('Foreground process registration unavailable');
      const { descriptor, admissionFilePath } = admitted.capability;
      const { nativeHomeSourceEnvironmentKey } = admitted.launchPolicy;
      const nativeHome = join(fixture.directory, 'foreground-native-home');
      if (nativeHomeSourceEnvironmentKey) await mkdir(nativeHome);
      const { capability } = z.looseObject({ capability: z.string() }).parse(JSON.parse(await readFile(admissionFilePath, 'utf8')));
      const claimed = await admission.claimEnvironment({
        v: 1, attemptId: request.attemptId, provisionalSessionId: sessionId, canonicalSessionId: sessionId,
        foregroundPid: request.foregroundPid, pluginId: descriptor.pluginId, agentId: descriptor.agentId,
        occurrenceId: descriptor.occurrenceId, sourceCustody: descriptor.sourceCustody, capability,
        foregroundSatisfiedProfileSecretRequirementNames: [],
        ...(nativeHomeSourceEnvironmentKey ? { nativeHomeSourceEnvironmentValue: nativeHome } : {}),
      });
      if (!claimed.ok || !authority) throw new Error('Foreground claim unavailable');
      const expectedAuthority = authority;
      const send = (operation: Parameters<typeof dispatchCurrentRunnerDaemonPluginService>[0]['operation']) =>
        dispatchCurrentRunnerDaemonPluginService({ authority: expectedAuthority, operation });
      await expect(send({ kind: 'plugin_services.prepare_v1', requestId: 'control', invocationId: 'control' }))
        .resolves.toHaveProperty('availability');
      await send({ kind: 'plugin_services.close_v1', requestId: 'close-control', invocationId: 'control' });

      const authorize = async (requestId: string, selection: typeof provider) => {
        await expect(authorizeCurrentAgentRuntimeDaemonModelTransition({ authority: expectedAuthority, requestId, selection }))
          .resolves.toMatchObject({ selection, sessionBindingMetadata: {
            connectionId: selection.providerConnectionId, model: { id: selection.modelId },
          } });
      };
      const open = async (invocationId: string, selection: typeof provider) => {
        const prepared = await prepareRunnerProviderBindingReplacement({
          selection, signal: new AbortController().signal, dispatch: send,
        });
        expect(prepared.handoff.sessionBindingMetadata).toMatchObject({
          connectionId: selection.providerConnectionId, model: { id: selection.modelId },
        });
        if (!agentId) {
          expect(prepared.handoff.materialization.kind).toBe('configFile');
          expect(prepared.environmentOverlay).toContainEqual({ name: 'PROVIDER_KEY', value: 'selected-terminal-key', source: 'provider' });
        }
        await authorize(`running-${invocationId}`, selection);
        return prepared.cleanup;
      };
      const switchProviders = async (prefix: string) => {
        const closeFirst = await open(`${prefix}-first`, provider);
        const secondModel = { ...provider, modelId: 'model-b' };
        await authorize(`${prefix}-another-model`, secondModel);
        const closeSecond = await open(`${prefix}-second`, secondModel);
        await closeFirst();
        const closeOther = await open(`${prefix}-other`, { ...provider, providerConnectionId: fixture.additionalConnectionId });
        await closeSecond();
        await closeOther();
        const closeBack = await open(`${prefix}-back`, provider);
        await closeBack();
      };
      if (initialModel === 'provider') await authorize('original-launch', provider);
      await switchProviders('before');
      const runningModel = { ...provider, modelId: 'model-b' };
      await open('still-running', runningModel);
      expect(await report()).toBe(tracked);
      await host.dispose();

      const reattachedSessions: TrackedSessionMap = new Map();
      await reattachTrackedSessionsFromMarkers({ trackedSessionsByKey: reattachedSessions, credentials });
      expect(reattachedSessions.get(tracked.trackingKey)).toMatchObject({
        startedBy: 'terminal', happySessionId: sessionId, pid: request.foregroundPid,
        runnerAgentInvocationContext: { cwd: request.directory },
      });
      restoredRuntime = await createAdmittedPluginRuntimeFixture({ happyHomeDir: fixture.home,
        runtimeOptions: { contributes: fixture.runtime.registry.contributes } });
      host = await startHost(reattachedSessions, restoredRuntime.controller);
      if (agentId === 'pi') {
        expect(restoredRuntime.registry.agentRuntimesByAgentId.has(agentId)).toBe(false);
      } else {
        await authorize('restored-running', provider);
      }
      expect(reattachedSessions.get(tracked.trackingKey)?.spawnOptions?.modelSelection?.ref).toEqual(runningModel);
      const closeAfterOther = await open('after-other-provider', { ...provider, providerConnectionId: fixture.additionalConnectionId });
      await closeAfterOther();
      await switchProviders('after');
    } finally {
      await admission.dispose();
      await host.dispose();
      await restoredRuntime?.dispose();
    }
  });
});
