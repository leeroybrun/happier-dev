import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import nacl from 'tweetnacl';
import { deriveAccountMachineKeyFromRecoverySecret, FeaturesResponseSchema, projectSessionAccessCapabilitiesV1, sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol';
import { SessionMessagesPageV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { encodeBase64, encrypt } from '@/api/encryption';

import { createCurrentSessionProjectionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { createTempDir, removeTempDir } from '@/testkit/fs/tempDir';

type PlainTranscriptRow = Readonly<{
  seq: number;
  createdAt: number;
  content: {
    t: 'plain';
    v: unknown;
  };
}>;

function createPlainSessionRow(sessionId: string, seq: number, metadata: { flavor: string; path: string }) {
  return {
    id: sessionId,
    seq,
    createdAt: 1,
    updatedAt: 2,
    active: false,
    activeAt: 0,
    archivedAt: null,
    encryptionMode: 'plain',
    metadata: JSON.stringify(metadata),
    metadataVersion: 0,
    agentState: null,
    agentStateVersion: 0,
    pendingCount: 0,
    pendingVersion: 0,
    dataEncryptionKey: null,
    share: null,
  };
}

function createVoiceTurnRow(params: Readonly<{
  seq: number;
  createdAt: number;
  role: 'user' | 'agent';
  transcriptText: unknown;
  turnRole: 'user' | 'assistant';
  epoch?: number;
}>): PlainTranscriptRow {
  return {
    seq: params.seq,
    createdAt: params.createdAt,
    content: {
      t: 'plain',
      v: {
        role: params.role,
        content: params.transcriptText,
        meta: {
          happier: {
            kind: 'voice_agent_turn.v1',
            payload: {
              v: 1,
              epoch: params.epoch ?? 7,
              role: params.turnRole,
              voiceAgentId: 'voice-agent-1',
              ts: params.createdAt,
            },
          },
        },
      },
    },
  };
}

function createLegacySynopsisRow(params: Readonly<{
  seq: number;
  synopsis: string;
  updatedAtMs: number;
}>): PlainTranscriptRow {
  return {
    seq: params.seq,
    createdAt: params.updatedAtMs,
    content: {
      t: 'plain',
      v: {
        role: 'agent',
        content: { type: 'text', text: '[memory]' },
        meta: {
          happier: {
            kind: 'session_synopsis.v1',
            payload: {
              v: 1,
              seqTo: params.seq,
              updatedAtMs: params.updatedAtMs,
              synopsis: params.synopsis,
            },
          },
        },
      },
    },
  };
}

describe('hydrateVoiceReplayDialogFromTranscript (integration)', () => {
  let server: Server | null = null;
  let happyHomeDir = '';
  const envKeys = ['HAPPIER_SERVER_URL', 'HAPPIER_WEBAPP_URL', 'HAPPIER_HOME_DIR', 'HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED'];
  let envScope = createEnvKeyScope(envKeys);

  beforeEach(async () => {
    envScope = createEnvKeyScope(envKeys);
    happyHomeDir = await createTempDir('happier-cli-voice-replay-hydrate-');
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    server = null;

    if (happyHomeDir) {
      await removeTempDir(happyHomeDir);
    }
    envScope.restore();

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();
  });

  async function serveVoiceReplaySource(params: Readonly<{
    sessionId: string;
    rows: readonly PlainTranscriptRow[];
    systemRecordStatus?: number;
    systemRecordSynopsis?: string | null;
    onSystemRecordRequest?: () => void;
    encryptionMode?: 'plain' | 'e2ee';
    teamReader?: boolean;
    sourceAgent?: string;
  }>) {
    const secret = new Uint8Array(32).fill(1);
    const sessionKey = new Uint8Array(32).fill(23);
    const encrypted = params.encryptionMode === 'e2ee';
    const metadata = { flavor: params.sourceAgent ?? 'voice', path: '/tmp' };
    const sessionRow = {
      ...createPlainSessionRow(params.sessionId, params.rows.length, metadata),
      ...(encrypted ? {
        encryptionMode: 'e2ee',
        metadata: encodeBase64(encrypt(sessionKey, 'dataKey', metadata)),
        dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({
          purpose: 'session',
          suite: 'legacy',
          dataKey: sessionKey,
          recipientPublicKey: nacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(secret)).publicKey,
          randomBytes: (length) => new Uint8Array(length).fill(5),
        })),
      } : {}),
    };
    const rows = encrypted
      ? params.rows.map((row) => ({ ...row, content: { t: 'encrypted', c: encodeBase64(encrypt(sessionKey, 'dataKey', row.content.v)) } }))
      : params.rows;

    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);

      if (params.teamReader && req.method === 'GET' && url.pathname === '/v1/features') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(FeaturesResponseSchema.parse({ features: { sharing: { session: { enabled: true } } } })));
        return;
      }

      if (req.method === 'GET' && url.pathname === `/v2/sessions/${params.sessionId}`) {
        res.setHeader('content-type', 'application/json');
        if (params.teamReader && url.searchParams.get('accessProjectionVersion') !== '1') {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Session not found' }));
          return;
        }
        const session = params.teamReader ? createCurrentSessionProjectionRecordFixture({
          ...sessionRow,
          encryptionMode: encrypted ? 'e2ee' : 'plain',
          effectiveAccess: {
            v: 1,
            level: 'view',
            sources: [{ kind: 'team', teamId: 'team-1', requiredByTeamPolicy: false }],
            capabilities: projectSessionAccessCapabilitiesV1({
              owner: false, grants: [{ accessLevel: 'view', canApprovePermissions: false }],
            }),
          },
        }) : sessionRow;
        res.end(JSON.stringify({ session }));
        return;
      }

      if (req.method === 'GET' && url.pathname === `/v2/sessions/${params.sessionId}/system-records/latest`) {
        params.onSystemRecordRequest?.();
        res.statusCode = params.systemRecordStatus ?? 200;
        res.setHeader('content-type', 'application/json');
        if (res.statusCode !== 200) {
          res.end(JSON.stringify({ error: 'optional synopsis unavailable' }));
          return;
        }
        res.end(JSON.stringify({
          record: params.systemRecordSynopsis
            ? {
                id: 'rec_voice_synopsis',
                sessionId: params.sessionId,
                namespace: 'memory',
                kind: 'synopsis.v1',
                localId: 'memory:synopsis:v1:voice',
                content: {
                  t: 'plain',
                  v: {
                    v: 1,
                    seqTo: 999,
                    updatedAtMs: 9999,
                    synopsis: params.systemRecordSynopsis,
                  },
                },
                createdAt: '2026-05-19T00:00:00.000Z',
                updatedAt: '2026-05-19T00:00:00.000Z',
              }
            : null,
        }));
        return;
      }

      if (req.method === 'GET' && url.pathname === `/v1/sessions/${params.sessionId}/messages`) {
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(SessionMessagesPageV1Schema.parse({
          messages: rows.map(row => ({ id: `voice-message-${row.seq}`, ...row })),
          hasMore: false,
          nextBeforeSeq: null,
          nextAfterSeq: null,
        })));
        return;
      }

      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Failed to resolve voice replay hydrate server address');

    envScope.patch({
      HAPPIER_SERVER_URL: `http://127.0.0.1:${address.port}`,
      HAPPIER_WEBAPP_URL: 'http://127.0.0.1:3000',
      HAPPIER_HOME_DIR: happyHomeDir,
    });
    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();

    return { token: 't', encryption: { type: 'legacy' as const, secret } };
  }

  async function serveAndHydrate(params: Parameters<typeof serveVoiceReplaySource>[0]) {
    const credentials = await serveVoiceReplaySource(params);
    const { hydrateVoiceReplayDialogFromTranscript } = await import('./hydrateVoiceReplayDialogFromTranscript');
    return hydrateVoiceReplayDialogFromTranscript({
      credentials,
      previousSessionId: params.sessionId,
      transcriptEpoch: 7,
      limit: 50,
    });
  }

  it('replays a previous Voice Session visible to the reader through a Team', async () => {
    const result = await serveAndHydrate({
      sessionId: 'team-voice-session',
      teamReader: true,
      rows: [
        createVoiceTurnRow({
          seq: 1,
          createdAt: 1000,
          role: 'user',
          transcriptText: { type: 'text', text: 'Team Voice history' },
          turnRole: 'user',
        }),
      ],
    });

    expect(result?.dialog).toEqual([{ role: 'User', createdAt: 1000, text: 'Team Voice history' }]);
  });

  it('prefers the latest memory synopsis system record over legacy transcript synopsis artifacts', async () => {
    const result = await serveAndHydrate({
      sessionId: 'sess_voice_synopsis_system_record',
      systemRecordSynopsis: 'SYSTEM_RECORD_SYNOPSIS',
      rows: [
        createVoiceTurnRow({
          seq: 1,
          createdAt: 1000,
          role: 'user',
          transcriptText: { type: 'text', text: 'old user turn' },
          turnRole: 'user',
        }),
        createLegacySynopsisRow({
          seq: 2,
          synopsis: 'LEGACY_TRANSCRIPT_SYNOPSIS',
          updatedAtMs: 5000,
        }),
      ],
    });

    expect(result).not.toBeNull();
    expect(result?.synopsisText).toBe('SYSTEM_RECORD_SYNOPSIS');
  });

  it.each(['plain', 'e2ee'] as const)('uses the %s Voice Session Agent on an Auto summary cost tie', async (encryptionMode) => {
    const sessionId = 'voice-summary-source';
    const sourceAgent = 'test.replay/z-source';
    const sourceModel = { agentTargetKey: `agent:${sourceAgent}`, providerConnectionId: null, modelId: 'balanced' };
    envScope.patch({ HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED: '1' });
    const credentials = await serveVoiceReplaySource({
      sessionId,
      encryptionMode,
      sourceAgent,
      rows: [createVoiceTurnRow({
        seq: 1,
        createdAt: 1000,
        role: 'user',
        transcriptText: { type: 'text', text: 'Continue the plan' },
        turnRole: 'user',
      })],
    });
    const { resolveReplaySeedDraft } = await import('./resolveReplaySeedDraft');
    const started: unknown[] = [];
    const result = await resolveReplaySeedDraft({
      credentials,
      cwd: '/tmp',
      source: { kind: 'voice_session.v1', previousSessionId: sessionId, transcriptEpoch: 7 },
      strategy: 'summary_plus_recent',
      recentMessagesCount: 2,
      maxSeedChars: 4_000,
      candidateLimit: 50,
      summaryRunner: { v: 1, mode: 'auto', permissionMode: 'no_tools' },
      summaryExecution: { deps: {
        readCandidates: async () => ({ unavailableAgents: [], candidates: [
          { modelSelection: { ...sourceModel, agentTargetKey: 'agent:test.replay/a-default' }, title: 'Default', costTier: 'low', noTools: true },
          { modelSelection: sourceModel, title: 'Source', costTier: 'low', noTools: true },
        ] }),
        executeStart: async (request) => {
          started.push(request);
          return { ok: true, result: { runId: 'replay-summary', wait: { ok: true, status: 'succeeded', result: { latestToolResult: 'Continue the plan' } } } };
        },
      } },
    });

    expect(result).toMatchObject({ status: 'seeded', summaryText: 'Continue the plan' });
    expect(started).toEqual([expect.objectContaining({ modelSelection: sourceModel })]);
  });

  it('falls back to transcript synopsis when optional memory synopsis lookup is unauthorized', async () => {
    let systemRecordRequests = 0;

    const result = await serveAndHydrate({
      sessionId: 'sess_voice_synopsis_unauthorized',
      systemRecordStatus: 401,
      onSystemRecordRequest: () => {
        systemRecordRequests += 1;
      },
      rows: [
        createVoiceTurnRow({
          seq: 1,
          createdAt: 1000,
          role: 'user',
          transcriptText: { type: 'text', text: 'old user turn' },
          turnRole: 'user',
        }),
        createLegacySynopsisRow({
          seq: 2,
          synopsis: 'TRANSCRIPT_SYNOPSIS_FALLBACK',
          updatedAtMs: 5000,
        }),
      ],
    });

    expect(systemRecordRequests).toBe(1);
    expect(result).not.toBeNull();
    expect(result?.synopsisText).toBe('TRANSCRIPT_SYNOPSIS_FALLBACK');
  });

  it.each(['plain', 'e2ee'] as const)('hydrates %s ACP assistant voice turns through the semantic transcript extractor', async (encryptionMode) => {
    const result = await serveAndHydrate({
      sessionId: 'sess_voice_acp_assistant',
      encryptionMode,
      systemRecordSynopsis: null,
      rows: [
        createVoiceTurnRow({
          seq: 1,
          createdAt: 1000,
          role: 'agent',
          transcriptText: {
            type: 'acp',
            agentId: 'codex',
            data: {
              type: 'agent_message',
              message: 'ACP assistant voice turn',
            },
          },
          turnRole: 'assistant',
        }),
      ],
    });

    expect(result).not.toBeNull();
    expect(result?.dialog).toEqual([
      {
        role: 'Assistant',
        createdAt: 1000,
        text: 'ACP assistant voice turn',
      },
    ]);
  });
});
