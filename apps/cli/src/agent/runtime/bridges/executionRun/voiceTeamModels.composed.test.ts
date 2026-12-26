import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { convertBackendTargetRefV2ToV1, readBackendTargetRefV2, type TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol';
import { ProviderModelBindingSourceV1Schema } from '@happier-dev/protocol/providers/binding-compatibility';
import { ExecutionRunTurnStreamStartRequestSchema } from '@happier-dev/protocol/execution/runs/streaming';
import { ExecutionRunStartRequestSchema } from '@happier-dev/protocol/execution/runs/startRequest';
import { getVoiceActionFunctionTool } from '@happier-dev/protocol/voice/actions';
import { formatVoiceToolResultsFollowUp, VOICE_TOOL_RESULT_INSTRUCTIONS_PREFIX } from '@happier-dev/protocol/voice/toolResultsChannel';
import { createManagedRunLaunchFixture } from '@/providers/lifecycle/managedRunLaunch.testkit';
import { resolveProviderSourceFacts } from '@/providers/registry/sourceFacts';
import { openSessionTeamCredentialProviderBinding } from '@/providers/broker/sessionTeamCredentialProviderBinding';
import { PROVIDER_BROKER_ENDPOINT_PATH_HEADER, PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH } from '@/providers/broker/providerBrokerPrivateProtocol';
import { resolveCliEngineRegistry } from '@/agent/runtime/registry/engineRegistry';
import { VoiceAgentManager } from '@/agent/voice/agent/VoiceAgentManager';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import type { ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import { createExecutionRunRuntime } from './runtime/create';
import { startVoiceAgentTurnStream, readVoiceAgentTurnStream } from './voiceAgentTurnStreams';
import { startExecutionRun } from './startExecutionRun';
import { projectRetainedExecutionRunState } from './retainedState';
import type { ExecutionRunState } from './executionRunTypes';

describe('Voice Team model launch composition', () => {
  it('streams and cancels Broker chat turns while retaining the independent commit binding', async () => {
    const worker = await createManagedRunLaunchFixture({ readUpstreamAnswer: true,
      catalogModels: [{ id: 'model-a' }, { id: 'model-b' }] });
    const directBodies: Record<string, unknown>[] = [];
    const finishFirstResponse = Promise.withResolvers<void>();
    const interruptedResponseClosed = Promise.withResolvers<boolean>();
    const endpoint = createServer(async (request, response) => {
      if (request.url === PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH) {
        response.writeHead(204, { [PROVIDER_BROKER_ENDPOINT_PATH_HEADER]: '/v1' });
        response.end();
      } else {
        let body = '';
        for await (const chunk of request) body += String(chunk);
        const input: unknown = JSON.parse(body);
        if (!input || typeof input !== 'object' || !('model' in input)) {
          response.writeHead(400).end();
          return;
        }
        if ('stream' in input && input.stream === true) {
          directBodies.push(input);
          const event = (value: object) => `data: ${JSON.stringify(value)}\n\n`;
          const tool = { type: 'function_call', call_id: 'call_1', name: getVoiceActionFunctionTool().name,
            arguments: JSON.stringify({ t: 'listSessions', args: {} }) };
          response.writeHead(200, { 'content-type': 'text/event-stream' });
          if (directBodies.length === 1) {
            response.write(event({ type: 'response.output_text.delta', delta: 'Let me check. One moment.' }));
            await finishFirstResponse.promise;
            response.end(event({ type: 'response.completed', response: { output: [tool] } }));
          } else if (directBodies.length === 3) {
            response.once('close', () => interruptedResponseClosed.resolve(response.writableEnded));
            response.write(event({ type: 'response.output_text.delta', delta: 'An interrupted sentence. One moment.' }));
          } else {
            const text = directBodies.length === 2 ? 'There are two sessions.' : 'Welcome back.';
            response.end(event({ type: 'response.output_text.delta', delta: text })
              + event({ type: 'response.completed', response: { output: [
                { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
              ] } }));
          }
          return;
        }
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ output_text: `Answer from ${input.model}` }));
      }
    });
    await new Promise<void>(resolve => endpoint.listen(0, '127.0.0.1', resolve));
    const address = endpoint.address();
    if (!address || typeof address === 'string') throw new Error('Expected broker listener');
    const backendTarget = convertBackendTargetRefV2ToV1(readBackendTargetRefV2({ kind: 'backend', backendId: worker.agentId }));
    const source = resolveProviderSourceFacts(worker.record);
    const template = source.endpointTemplates[0]!;
    const chat: TeamCredentialProviderModelSelectionV1 = { kind: 'team_credential_provider_model',
      resourceId: 'chat-resource', teamId: 'team', expectedResourceRevision: 3,
      agentTargetKey: worker.agentTargetKey, modelId: 'model-a', deliveryMode: 'brokered' };
    const commit: TeamCredentialProviderModelSelectionV1 = { ...chat, resourceId: 'commit-resource', modelId: 'model-b' };
    const application = { agentTargetKey: worker.agentTargetKey,
      implementationIdentity: { pluginId: 'acme.managed-run', localId: 'gateway' },
      endpointTemplateId: template.id, protocol: template.protocol };
    const rows = [chat, commit].map(selection => ({ selection, descriptor: { id: selection.modelId, name: 'Team model', ...(selection === chat ? { capabilities: { imageInput: 'supported' as const } } : {}) },
      sourceRevision: 'source-v1', availability: 'available' as const, application,
      sourceFacts: ProviderModelBindingSourceV1Schema.parse({ endpoint: { id: template.id, protocol: template.protocol, capabilities: template.capabilities },
        credential: source.credential, compatibilityOverrides: source.compatibilityOverrides }) }));
    const opened: Array<{ resourceId: string; modelId: string }> = [];
    const runs = new Map<string, ExecutionRunState>();
    const controllers = new Map<string, ExecutionRunController>();
    let instructions = 'Original Voice instructions.';
    const instructionsTarget = { serverId: 'home', sessionId: 'parent' };
    const manager = new VoiceAgentManager({
      createRuntime: () => { throw new Error('Expected launch-bound factory'); },
      resolvePromptPreparation: async () => ({
        systemAppendBlocks: [instructions],
        memoryRecallGuidanceEnabled: false,
        disabledActionIds: [],
        preparedInstructionsFor: instructionsTarget,
      }),
    });
    try {
      const engineRegistry = await resolveCliEngineRegistry({ runtimeRegistry: worker.lease.registry });
      const session = createMutableApiSessionClientFixture({ sessionId: 'parent', metadata: createTestMetadata({ path: worker.happyHomeDir }),
        overrides: { enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: true }),
          enqueueUserTextMessageCommitted: async () => ({ persisted: true, delivered: true }) } });
      const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[Voice Team fixture]' });
      permissionHandler.setPermissionMode('read-only');
      const createRuntime: Parameters<typeof startExecutionRun>[0]['createRuntime'] = options => createExecutionRunRuntime({
       launchAuthority: 'installed_account',
        ...options, backendTarget, engineRegistry, scope: 'session_owned', cwd: worker.happyHomeDir,
        happierSessionId: 'parent',
        sessionInteractionHost: { session, machineId: worker.machineId, permissionHandler,
          prepareRunTeamCredentialProviderBinding: async () => null },
        happyHomeDir: worker.happyHomeDir, machineId: worker.machineId,
        resolveProvidersFeatureEnabled: () => true, resolveAccountSettingsSnapshot: async () => worker.snapshot,
        prepareRunTeamCredentialProviderBinding: async input => {
          const selection = input.selection;
          if (!selection) throw new Error('Explicit Voice role selection was lost');
          opened.push({ resourceId: selection.resourceId, modelId: selection.modelId });
          return openSessionTeamCredentialProviderBinding({
            sessionId: 'parent', consumer: { kind: 'execution_run', executionRunId: input.runId },
            machineId: worker.machineId, agentId: worker.agentId, agentTargetKey: selection.agentTargetKey,
            modelId: selection.modelId, binding: { v: 1, slot: { kind: 'provider_model' },
              resourceId: selection.resourceId, expectedResourceRevision: selection.expectedResourceRevision,
              deliveryMode: selection.deliveryMode, teamId: selection.teamId },
            lease: worker.lease, materializationBaseDir: worker.happyHomeDir,
            signal: new AbortController().signal,
            // Home and the machine carrier are network boundaries. The real
            // selection admission, adapter and native Agent remain composed.
            readCatalog: async () => rows,
            openBroker: async request => ({ ok: true, authority: { payload: {
              v: 1, grantId: 'grant', aud: 'happier-provider-broker-route-v1', issuedAt: 1, expiresAt: 2,
              teamId: 'team', resourceId: request.resourceId, sourceRevision: 'source-v1',
              brokerPlacementFingerprint: 'c'.repeat(64), initiatorTokenEpoch: 0,
              initiator: { accountId: 'member', machineId: worker.machineId, endpointId: 'a'.repeat(64) },
              target: { custodianAccountId: 'owner', machineId: 'broker', endpointId: 'b'.repeat(64) },
              consumer: request.consumer, application,
            }, signature: { alg: 'Ed25519', keyId: 'home', valueBase64Url: 'A'.repeat(86) } },
              target: { custodianAccountId: 'owner', brokerMachineId: 'broker', endpointId: 'b'.repeat(64),
                endpointRevision: 1, endpoint: { endpointId: 'b'.repeat(64) } } }),
            openTunnel: async () => ({ localPort: address.port, localCapability: 'c'.repeat(64), observedPath: 'relay',
              retire: async () => {}, close: async () => {} }),
          });
        },
      });
      const request = ExecutionRunStartRequestSchema.parse({ intent: 'voice_agent', backendTarget,
          chatModelId: chat.modelId, commitModelId: commit.modelId,
          teamCredentialModel: chat, intentInput: { commitTeamCredentialModel: commit }, connectedServices: null,
          permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'streaming',
          bootstrapMode: 'none', commitIsolation: false });
      const started = await startExecutionRun({
        params: { ...request, sessionId: 'parent',
          backendTarget: convertBackendTargetRefV2ToV1(readBackendTargetRefV2(request.backendTarget)) },
        parentProvider: worker.agentId, sendAcp: async () => {}, streamedTranscriptSession: null, createRuntime,
        getNowMs: () => 1, budgetRegistry: null, runs, controllers, enqueueMarkerWrite: async () => {},
        writeActivityMarker: async () => {}, finishRun: async (id, patch) => {
          const run = runs.get(id);
          if (run) runs.set(id, { ...run, ...patch });
        }, executeBoundedRun: async () => {},
        send: async () => ({ ok: true }), voiceAgentManager: manager,
      });
      expect(runs.get(started.runId)?.error).toBeUndefined();
      expect(opened).toEqual([{ resourceId: 'chat-resource', modelId: 'model-a' }]);
      expect(started.voiceImageDestination).toBe('model-a');
      const voiceAgentId = started.runId;
      const readSettledTurn = async (streamId: string) => {
        const read = (cursor: number) => manager.readTurnStream({ voiceAgentId, streamId, cursor, waitForEvents: true });
        let result = await read(0);
        while (!result.done) {
          const next = await read(result.nextCursor);
          result = { ...next, events: [...result.events, ...next.events] };
        }
        return result;
      };
      const base64 = Buffer.from([137, 80, 78, 71, 0, 255]).toString('base64');
      const bridge = {
        runId: voiceAgentId, runs, controllers, voiceAgentManager: manager, transcriptWriter: null,
        writeActivityMarker: async () => {}, getNowMs: () => 1,
      };
      const stream = await startVoiceAgentTurnStream({
        ...bridge,
        params: ExecutionRunTurnStreamStartRequestSchema.parse({
          runId: voiceAgentId,
          message: 'How many sessions are there?',
          images: [{ kind: 'image', mimeType: 'image/png', base64 }],
        }),
      });
      if (!stream.ok) throw new Error(stream.error);
      const readFirstTurn = (cursor: number) => readVoiceAgentTurnStream({
        ...bridge, params: { streamId: stream.streamId, cursor, waitForEvents: true },
      });
      let cursor: number;
      try {
        const firstRead = await readFirstTurn(0);
        expect(firstRead).toMatchObject({ ok: true, done: false,
          events: [{ t: 'voice_output', output: { kind: 'speech_segment', text: 'Let me check.' } }] });
        if (!firstRead.ok) throw new Error(firstRead.error);
        cursor = firstRead.nextCursor;
        expect(directBodies[0]).toMatchObject({ input: expect.arrayContaining([{
          role: 'user',
          content: [
            { type: 'input_text', text: expect.stringContaining('How many sessions are there?') },
            { type: 'input_image', image_url: `data:image/png;base64,${base64}`, detail: 'auto' },
          ],
        }]) });
      } finally {
        finishFirstResponse.resolve();
      }
      const subsequentEvents = [];
      while (true) {
        const next = await readFirstTurn(cursor);
        if (!next.ok) throw new Error(next.error);
        subsequentEvents.push(...next.events);
        if (next.done) break;
        cursor = next.nextCursor;
      }
      expect(subsequentEvents).toEqual(expect.arrayContaining([
        { t: 'voice_output', output: expect.objectContaining({ kind: 'side_effect', action: { t: 'listSessions', args: {} } }) },
      ]));
      instructions = 'Updated Voice instructions.';
      const instruction = `${VOICE_TOOL_RESULT_INSTRUCTIONS_PREFIX} Report the actual outcome.`;
      const followUp = await manager.startTurnStream({ voiceAgentId, userText: [formatVoiceToolResultsFollowUp({
        toolResults: [{ t: 'listSessions', args: {}, result: { count: 2 } }],
      }), instruction].join('\n') });
      const followUpRead = await readSettledTurn(followUp.streamId);
      expect(followUpRead).toMatchObject({ events: expect.arrayContaining([
        { t: 'voice_output', output: expect.objectContaining({ kind: 'turn_final', text: 'There are two sessions.' }) },
      ]) });
      expect(followUpRead).not.toHaveProperty('preparedInstructionsFor');
      expect(directBodies).toHaveLength(2);
      expect(directBodies[1]).toMatchObject({ input: expect.arrayContaining([
        { type: 'function_call_output', call_id: 'call_1', output: '{"count":2}' },
        { role: 'user', content: instruction },
      ]) });
      expect(JSON.stringify(directBodies[1])).not.toContain(instructions);
      expect(JSON.stringify(directBodies[1])).not.toContain(base64);
      const interrupted = await manager.startTurnStream({ voiceAgentId, userText: 'A cancelled question' });
      const partial = await manager.readTurnStream({ voiceAgentId, streamId: interrupted.streamId, cursor: 0, waitForEvents: true });
      expect(partial).toMatchObject({ done: false, events: [{ t: 'voice_output', output: { kind: 'speech_segment', text: 'An interrupted sentence.' } }] });
      const interruptedTerminal = manager.readTurnStream({ voiceAgentId, streamId: interrupted.streamId, cursor: partial.nextCursor, waitForEvents: true });
      await expect(manager.cancelTurnStream({ voiceAgentId, streamId: interrupted.streamId })).resolves.toEqual({ ok: true });
      await expect(interruptedTerminal).resolves.toMatchObject({ done: true, terminalEvent: { t: 'voice_output', output: { kind: 'turn_cancelled' } } });
      await expect(interruptedResponseClosed.promise).resolves.toBe(false);

      const recovered = await manager.startTurnStream({ voiceAgentId, userText: 'A new question' });
      await expect(readSettledTurn(recovered.streamId)).resolves
        .toMatchObject({ preparedInstructionsFor: instructionsTarget,
          terminalEvent: { t: 'voice_output', output: { kind: 'turn_final', text: 'Welcome back.' } } });
      expect(JSON.stringify(directBodies[3])).toContain(instructions);
      expect(JSON.stringify(directBodies[3])).not.toContain('A cancelled question');
      expect(JSON.stringify(directBodies[3])).not.toContain('An interrupted sentence.');
      expect(await manager.commit({ voiceAgentId: started.runId })).toMatchObject({ commitText: 'Answer from model-b' });
      expect(opened).toEqual([{ resourceId: 'chat-resource', modelId: 'model-a' },
        { resourceId: 'commit-resource', modelId: 'model-b' }]);
      const resumeHandle = manager.getResumeHandle(started.runId);
      expect(JSON.stringify(resumeHandle)).not.toContain(base64);
      expect(JSON.stringify(directBodies[3])).not.toContain(base64);
      await manager.stop({ voiceAgentId: started.runId });
      const retained = projectRetainedExecutionRunState({ ...runs.get(started.runId)!, status: 'cancelled', resumeHandle });
      expect(retained.voiceAgentConfig).toMatchObject({ chatTeamCredentialModel: chat, commitTeamCredentialModel: commit });
    } finally {
      endpoint.closeAllConnections();
      await manager.dispose();
      await worker.cleanup();
      await new Promise<void>((resolve, reject) => endpoint.close(error => error ? reject(error) : resolve()));
    }
  });
});
