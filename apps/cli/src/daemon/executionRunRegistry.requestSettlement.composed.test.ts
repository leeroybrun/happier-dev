import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { buildRunScopedExecutionPermissionRequestId } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { SessionMetadataTuplePatchV1Schema, SessionMetadataTuplePatchSuccessV1Schema } from '@happier-dev/protocol';
import axios from 'axios';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { reloadConfiguration } from '@/configuration';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { createAccountEncryptionCurrentnessFixture, createPlainSessionFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import {
  gcExecutionRunMarkers, readExecutionRunMarker, readRetainedExecutionRunRecord,
  reconcileRetainedExecutionRunRecord, retainExecutionRunState,
} from './executionRunRegistry';

vi.mock('axios');

function createOwnerRow(session: ReturnType<typeof createPlainSessionFixture>) {
  const tuple = buildSessionMetadataEnvelopeFields({
    writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }),
    credentials: { token: 'tok', encryption: null }, accountEncryptionMode: 'plain',
    metadata: session.metadata, agentState: session.agentState, storedContentMode: 'plain',
  });
  return createSessionRecordFixture({
    id: session.id, metadataLayoutVersion: 1, metadata: tuple.sharedMetadata.ciphertext,
    metadataVersion: session.metadataVersion, ownerMetadata: tuple.ownerMetadata,
    agentState: tuple.agentState, agentStateVersion: session.agentStateVersion, encryptionMode: 'plain', share: null,
  });
}

describe('lost Execution Run request settlement', () => {
  const sweep = (nowMs: number) => gcExecutionRunMarkers({
    nowMs, terminalTtlMs: 100, isPidAlive: () => true, isPidSafeHappyProcess: () => true,
    sessionRequestCredentials: { token: 'tok', encryption: null },
  });
  const runningDelegate = (sessionId: string, runId: string) => ({
    runId, callId: 'call', sidechainId: 'side', sessionId, depth: 0,
    intent: 'delegate', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, backendId: 'codex', instructions: 'Delegate',
    permissionMode: 'default', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
    status: 'running', startedAtMs: 1,
  } as const);

  function serveSession(row: ReturnType<typeof createSessionRecordFixture>, currentness = createAccountEncryptionCurrentnessFixture()) {
    const readSession = vi.fn(() => ({ status: 200, data: { session: row } }));
    vi.mocked(axios.get).mockImplementation(async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/auth/ping') return { status: 200, data: {} };
      if (path === '/v1/account/encryption/currentness') return { status: 200, data: currentness };
      if (path === `/v2/sessions/${row.id}`) return readSession();
      return { status: 404, data: {} };
    });
    vi.mocked(axios.patch).mockImplementation(async (_url, body) => {
      const patch = SessionMetadataTuplePatchV1Schema.parse(body);
      if (patch.mode !== 'owner') throw new Error('Expected existing layout-1 owner tuple patch');
      const target = patch;
      row.metadataLayoutVersion = 1;
      row.metadata = target.sharedMetadata.ciphertext;
      row.ownerMetadata = target.ownerMetadata;
      row.metadataVersion += 1;
      if (target.agentState) {
        row.agentState = target.agentState.ciphertext;
        row.agentStateVersion = (row.agentStateVersion ?? 0) + 1;
      }
      return { status: 200, data: SessionMetadataTuplePatchSuccessV1Schema.parse({
        success: true, metadataLayoutVersion: 1, sharedMetadata: { version: row.metadataVersion },
        agentState: { version: row.agentStateVersion },
      }) };
    });
    return readSession;
  }

  it('retires a lost Run’s saved approval and question without a Session host or touching its sibling', async () => {
    const home = await mkdtemp(join(tmpdir(), 'happier-request-host-loss-'));
    vi.stubEnv('HAPPIER_HOME_DIR', home);
    reloadConfiguration();
    try {
      const sessionId = 'c111111111111111111111111';
      const runId = 'lost-run';
      const requestId = (id: string, providerRequestId: string) => buildRunScopedExecutionPermissionRequestId({
        runId: id, controllerOccurrenceId: 'original-controller', providerRequestId,
      });
      const approval = requestId(runId, 'approval');
      const question = requestId(runId, 'question');
      const sibling = requestId('live-sibling', 'approval');
      const row = createOwnerRow(createPlainSessionFixture({ id: sessionId, agentState: { requests: {
        [approval]: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: 1 },
        [question]: { tool: 'AskUserQuestion', arguments: { questions: [] }, createdAt: 1 },
        [sibling]: { tool: 'Bash', arguments: { command: 'pwd' }, createdAt: 1 },
      } } }));
      const readSession = serveSession(row);
      const lostRun = runningDelegate(sessionId, runId);
      await retainExecutionRunState(lostRun);
      await retainExecutionRunState({ ...lostRun, runId: 'live-sibling' });
      // An offline reader can project host loss before the daemon obtains access to the persisted Session.
      const recovery = await reconcileRetainedExecutionRunRecord(runId, { nowMs: 2, isPidAlive: () => false });
      expect(recovery).toMatchObject({ state: { status: 'failed', error: { code: 'execution_run_host_lost' } } });

      await sweep(3);
      expect(JSON.parse(row.agentState ?? '{}')).toMatchObject({
        completedRequests: { [approval]: { status: 'canceled' }, [question]: { status: 'canceled' } },
      });
      expect(Object.keys(JSON.parse(row.agentState ?? '{}').requests)).toEqual([sibling]);
      await sweep(4);
      expect(readSession).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      reloadConfiguration();
      await rm(home, { recursive: true, force: true });
    }
  });

  it('retries a failed Session read within retention and expires the Run even if Home stays unavailable', async () => {
    const home = await mkdtemp(join(tmpdir(), 'happier-request-host-loss-'));
    vi.stubEnv('HAPPIER_HOME_DIR', home);
    reloadConfiguration();
    try {
      const sessionId = 'c222222222222222222222222';
      const runId = 'lost-run-home-unavailable';
      const readSession = serveSession(createOwnerRow(createPlainSessionFixture({ id: sessionId })));
      readSession.mockImplementation(() => { throw new Error('Home is unavailable'); });
      await retainExecutionRunState(runningDelegate(sessionId, runId));
      await reconcileRetainedExecutionRunRecord(runId, { nowMs: 2, isPidAlive: () => false });

      await sweep(3);
      await sweep(102);
      expect(readSession).toHaveBeenCalledTimes(2);
      expect(await readExecutionRunMarker(runId)).toMatchObject({ status: 'failed' });
      await expect(sweep(103)).resolves.toEqual({ removedRunIds: [runId] });
      expect(readSession).toHaveBeenCalledTimes(2);
      expect(await readExecutionRunMarker(runId)).toBeNull();
      expect(await readRetainedExecutionRunRecord(runId)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      reloadConfiguration();
      await rm(home, { recursive: true, force: true });
    }
  });
});
