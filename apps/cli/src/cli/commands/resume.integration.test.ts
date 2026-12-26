import { buildSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  deriveBoxPublicKeyFromSeed,
  sealEncryptedDataKeyEnvelopeV1,
} from '@happier-dev/protocol';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { resolveRequestedSessionDirectory } from '@/agent/runtime/resolveRequestedSessionDirectory';
import type { SessionAttachSecret } from '@/agent/runtime/sessionAttach';
import { partitionProviderSessionArgs } from '@/cli/providerSessionArgPartition';
import { SESSION_MACHINE_ID, startSessionCommandHome } from './session/run/sessionCommandHome.testkit';

const { mockIo } = vi.hoisted(() => ({ mockIo: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: mockIo }));

describe('happier resume command (integration)', () => {
  const originalServerUrl = process.env.HAPPIER_SERVER_URL;
  const originalWebappUrl = process.env.HAPPIER_WEBAPP_URL;
  const originalHomeDir = process.env.HAPPIER_HOME_DIR;
  const originalAttachFile = process.env.HAPPIER_SESSION_ATTACH_FILE;
  const originalAccountSettingsMode = process.env.HAPPIER_ACCOUNT_SETTINGS_MODE;
  let server: Server | null = null;
  let serverUrl = '';
  let happyHomeDir = '';
  let sessionDirectory = '';
  let requestCount = 0;
  let lastAuthHeader: string | null = null;

  beforeEach(async () => {
    requestCount = 0;
    lastAuthHeader = null;
    happyHomeDir = await mkdtemp(join(tmpdir(), 'happier-cli-resume-'));
    sessionDirectory = await mkdtemp(join(tmpdir(), 'happier-cli-resume-session-dir-'));
    process.env.HAPPIER_ACCOUNT_SETTINGS_MODE = 'never';

    const sessionId = 'sess_integration_123';
    const dek = new Uint8Array(32).fill(3);
    const machineKeySeed = new Uint8Array(32).fill(8);
    const recipientPublicKey = deriveBoxPublicKeyFromSeed(machineKeySeed);
    const envelope = sealEncryptedDataKeyEnvelopeV1({
      purpose: 'session',
      suite: 'legacy',
      dataKey: dek,
      recipientPublicKey,
      randomBytes: (length) => new Uint8Array(length).fill(5),
    });

    const { encodeBase64, encryptWithDataKey } = await import('@/api/encryption');
    const metadataCiphertext = encodeBase64(
      encryptWithDataKey(
        {
          path: sessionDirectory,
          machineId: 'resume-machine',
          flavor: 'claude',
          claudeSessionId: 'claude_vendor_session_1',
        },
        dek,
      ),
      'base64',
    );

    const dataEncryptionKeyBase64 = encodeBase64(envelope, 'base64');

    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
      if (req.method === 'GET' && url.pathname === `/v2/sessions/${sessionId}`) {
        requestCount += 1;
        lastAuthHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : null;

        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            session: {
              id: sessionId,
              seq: 1,
              createdAt: 1,
              updatedAt: 2,
              active: false,
              activeAt: 0,
              metadata: metadataCiphertext,
              metadataVersion: 0,
              agentState: null,
              agentStateVersion: 0,
              pendingCount: 0,
              pendingVersion: 0,
              dataEncryptionKey: dataEncryptionKeyBase64,
              share: null,
            },
          }),
        );
        return;
      }

      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to resolve resume integration test server address');
    }

    serverUrl = `http://127.0.0.1:${address.port}`;
    process.env.HAPPIER_SERVER_URL = serverUrl;
    process.env.HAPPIER_WEBAPP_URL = 'http://127.0.0.1:3000';
    process.env.HAPPIER_HOME_DIR = happyHomeDir;

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    server = null;

    if (happyHomeDir) {
      await rm(happyHomeDir, { recursive: true, force: true });
    }
    if (sessionDirectory) {
      await rm(sessionDirectory, { recursive: true, force: true });
    }

    if (originalServerUrl === undefined) delete process.env.HAPPIER_SERVER_URL;
    else process.env.HAPPIER_SERVER_URL = originalServerUrl;
    if (originalWebappUrl === undefined) delete process.env.HAPPIER_WEBAPP_URL;
    else process.env.HAPPIER_WEBAPP_URL = originalWebappUrl;
    if (originalHomeDir === undefined) delete process.env.HAPPIER_HOME_DIR;
    else process.env.HAPPIER_HOME_DIR = originalHomeDir;
    if (originalAttachFile === undefined) delete process.env.HAPPIER_SESSION_ATTACH_FILE;
    else process.env.HAPPIER_SESSION_ATTACH_FILE = originalAttachFile;
    if (originalAccountSettingsMode === undefined) delete process.env.HAPPIER_ACCOUNT_SETTINGS_MODE;
    else process.env.HAPPIER_ACCOUNT_SETTINGS_MODE = originalAccountSettingsMode;

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();
  });

  it('reopens the saved directory from a different launcher directory and passes the encrypted attach file', async () => {
    const { handleResumeCommand } = await import('./resume');
    const { readSessionAttachFromFile } = await import('@/agent/runtime/sessionAttach');

    const token = 'token_test';
    const machineKeySeed = new Uint8Array(32).fill(8);

    let observedAgentId: string | null = null;
    let observedArgs: string[] | null = null;
    let observedAttach: SessionAttachSecret | null = null;
    let observedChdir: string | null = null;
    let observedCwdRealpath: string | null = null;
    let observedAttachEnv: string | undefined;
    const previousCwd = process.cwd();

    try {
      await handleResumeCommand(['sess_integration_123'], {
        getAccountEncryptionCurrentnessFn: async () => createAccountEncryptionCurrentnessFixture(),
        readCredentialsFn: async () => ({
          token,
          encryption: {
            type: 'dataKey',
            publicKey: deriveBoxPublicKeyFromSeed(machineKeySeed),
            machineKey: machineKeySeed,
          },
        }),
        resolveAgentHandlerFn: async (agentId) => {
          observedAgentId = agentId;
          return async (context) => {
            observedArgs = context.args;
            observedCwdRealpath = await realpath(process.cwd());
            observedAttachEnv = process.env.HAPPIER_SESSION_ATTACH_FILE;
            const parsed = partitionProviderSessionArgs({ args: context.args, providerSubcommand: agentId });
            const launchDirectory = resolveRequestedSessionDirectory({
              requestedDirectory: parsed.directory,
              env: { HAPPIER_STACK_INVOKED_CWD: previousCwd },
            });
            expect(launchDirectory).toBe(sessionDirectory);
            const attach = await readSessionAttachFromFile(context.directSessionLaunch!.sessionAttachFilePath!);
            expect(attach).not.toBeNull();
            observedAttach = attach;
          };
        },
        chdirFn: (nextDir) => {
          observedChdir = nextDir;
          process.chdir(nextDir);
        },
      });
    } finally {
      process.chdir(previousCwd);
    }

    expect(requestCount).toBe(1);
    expect(lastAuthHeader).toBe(`Bearer ${token}`);
    expect(observedChdir).toBe(sessionDirectory);
    // The agent handler runs inside the session directory, and the attach secret travels as a file, never via env.
    expect(observedCwdRealpath).toBe(await realpath(sessionDirectory));
    expect(observedAttachEnv).toBe(originalAttachFile);
    expect(observedAgentId).toBe('claude');
    expect(observedArgs).toEqual([
      'claude',
      '--existing-session',
      'sess_integration_123',
      '--resume',
      'claude_vendor_session_1',
      `--cd=${sessionDirectory}`,
      '--started-by',
      'terminal',
    ]);
    if (!observedAttach) {
      throw new Error('Expected attach payload to be present');
    }
    expect(observedAttach).toEqual({ encryptionMode: 'e2ee', encryptionVariant: 'dataKey', encryptionKey: new Uint8Array(32).fill(3) });
    expect(process.env.HAPPIER_SESSION_ATTACH_FILE).toBeUndefined();
    // The attach file is removed once the agent handler returns.
    expect(await readdir(join(happyHomeDir, 'tmp', 'session-attach')).catch(() => [])).toEqual([]);
  });
});

describe('happier resume --background (integration)', () => {
  it.each([
    // Someone else's Machine runs it for this person only with an authorization Home signs for that Machine.
    { where: 'on a Machine shared with this person', machineOwner: 'account-machine-owner', path: '/v1/actions/session.open/execution-authorization',
      read: (request: unknown) => (request as { envelope: unknown }).envelope },
    { where: 'on their own Machine', machineOwner: undefined, path: '/v1/actions/session.open', read: (request: unknown) => request },
    // Its Agent belongs in that sandbox, so this terminal must not run it, asked for or not.
    { where: 'in its sandbox without --background', machineOwner: undefined, path: '/v1/actions/session.open', read: (request: unknown) => request,
      sandbox: { managedId: 'guest', workspaceRoot: '/workspace' } },
    // The conversation lies on the other computer. An encrypted guest's record can't even name it.
    { where: 'on another person\u2019s computer without --background', machineOwner: 'account-machine-owner', path: '/v1/actions/session.open/execution-authorization',
      read: (request: unknown) => (request as { envelope: unknown }).envelope, record: { host: 'their-computer', claudeSessionId: 'vendor-session' } },
    { where: 'on another person\u2019s computer without --background, from a sealed record', machineOwner: 'account-machine-owner',
      path: '/v1/actions/session.open/execution-authorization', read: (request: unknown) => (request as { envelope: unknown }).envelope,
      record: { flavor: undefined, agentPresentation: { agentId: 'claude' } } },
  ])('asks Home to reopen the Session as this person $where', async ({ machineOwner, path, read, sandbox, record }) => {
    const sessionId = 'sess_background_resume';
    const home = await startSessionCommandHome(mockIo, { sessionId, mode: 'plain', ...(machineOwner ? { machineOwner } : {}), ...(record ? { metadata: record } : {}),
      ...(sandbox ? { metadata: { claudeSessionId: 'vendor-session', sessionCreationCorrespondenceV1: buildSessionCreationCorrespondence({
        identity: { callerCreationNamespace: 'user', creationKey: 'sandboxed' },
        recipe: { execution: { machineId: SESSION_MACHINE_ID, directory: { kind: 'path', path: '/tmp' } }, organization: { folderId: null, tagIds: [] },
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, managedTargetPlacement: sandbox },
      }) } } : {}),
      answer: () => ({ ok: false, errorCode: 'FORBIDDEN', error: 'Forbidden' }) });
    try {
      const { handleResumeCommand } = await import('./resume');
      const claims = { sub: 'account-integration-1', session: 'sign-in-1', tokenEpoch: 0,
        provenance: { v: 1, kind: 'account', authority: 'present_user' } };
      const launchForeground = vi.fn(async () => async () => {});
      // This Home refuses, as after a share has ended: its own reason reaches the person and nothing starts here.
      await expect(handleResumeCommand([...(sandbox || record ? [] : ['--background']), sessionId], {
        readCredentialsFn: async () => ({ credentialProvenance: 'stored_session', encryption: null,
          token: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig` }),
        resolveAgentHandlerFn: launchForeground,
        attachDeps: { readActiveMachineIdFn: async () => 'machine-of-this-terminal' },
        chdirFn: () => {},
      })).rejects.toThrow(/credential_scope_denied/u);
      expect(home.actionRequests.map((asked) => asked.path)).toEqual([path]);
      expect(read(home.actionRequests[0]!.request)).toMatchObject({ target: { kind: 'machine', machineId: SESSION_MACHINE_ID },
        input: { sessionId, intent: 'resume' } });
      // The Machine is never asked around Home: there this person may be only a guest.
      expect(home.calls).toEqual([]);
      expect(launchForeground).not.toHaveBeenCalled();
    } finally {
      await home.stop();
    }
  });

  it.each([{ machineName: 'Ada\u2019s Mac mini', says: 'Ada\u2019s Mac mini' }, { machineName: undefined, says: 'their-computer' }])(
    'says where the Session was started again and how to look at it ($says)', async ({ machineName, says }) => {
    const sessionId = 'sess_started_elsewhere';
    const home = await startSessionCommandHome(mockIo, { sessionId, mode: 'plain', ...(machineName ? { machineName } : {}),
      metadata: { host: 'their-computer', claudeSessionId: 'vendor-session' }, actionResult: { status: 'success', sessionId },
      answer: () => ({ ok: false, errorCode: 'FORBIDDEN', error: 'Forbidden' }) });
    const said: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...line) => { said.push(line.join(' ')); });
    try {
      const { handleResumeCommand } = await import('./resume');
      await handleResumeCommand([sessionId], { ...signedIn, attachDeps: { readActiveMachineIdFn: async () => 'machine-of-this-terminal' }, chdirFn: () => {} });
      expect(said.join('\n')).toContain(says);
      expect(said.join('\n')).toContain(`http://127.0.0.1:3000/session/${sessionId}`);
      expect(said.join('\n')).toContain(`happier session send ${sessionId}`);
    } finally { log.mockRestore(); await home.stop(); }
  });

  const present = { sub: 'account-integration-1', session: 'sign-in-1', tokenEpoch: 0,
    provenance: { v: 1, kind: 'account', authority: 'present_user' } };
  const signedIn = { readCredentialsFn: async () => ({ credentialProvenance: 'stored_session' as const, encryption: null,
    token: `e30.${Buffer.from(JSON.stringify(present)).toString('base64url')}.sig` }) };

  it.each([
    { state: 'a plain terminal record', terminal: { mode: 'plain' } },
    { state: 'no terminal record', terminal: undefined },
  ])('explains why an active Session in a user-owned tmux pane cannot be reattached with $state', async ({ terminal }) => {
    const sessionId = 'sess_unmanaged_tmux';
    const home = await startSessionCommandHome(mockIo, {
      sessionId, mode: 'plain', active: true,
      metadata: { flavor: 'opencode', ...(terminal ? { terminal } : {}), startedBy: 'terminal' },
      answer: () => { throw new Error('an unmanaged terminal cannot be attached through the Machine'); },
    });
    vi.stubEnv('TMUX', '/tmp/tmux-1000/qa,123,0');
    const exit = vi.spyOn(process, 'exit').mockImplementation((code) => { throw new Error(`exit:${code}`); });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { handleResumeCommand } = await import('./resume');
      await expect(handleResumeCommand([sessionId], {
        ...signedIn,
        attachDeps: {
          readActiveMachineIdFn: async () => SESSION_MACHINE_ID,
          readTerminalAttachmentInfoFn: async () => null,
        },
      })).rejects.toThrow('exit:1');
      const said = error.mock.calls.flat().join('\n');
      expect(said).toContain('Happier cannot reattach to this session');
      expect(said).toContain('Continue in the Happier app');
      expect(said).toContain('after it stops');
      expect(said).not.toContain('happier daemon start');
      expect(home.actionRequests).toEqual([]);
    } finally {
      error.mockRestore();
      exit.mockRestore();
      vi.unstubAllEnvs();
      await home.stop();
    }
  });

  const archivedHome = (sessionId: string, unarchive?: Readonly<Record<string, unknown>>) => startSessionCommandHome(mockIo, {
    sessionId, mode: 'plain', archived: true, metadata: { claudeSessionId: 'vendor-session' },
    ...(unarchive ? { actions: { 'session.unarchive': { enabledPlacements: [], disabledSurfaces: [], disabledPlacements: [],
      approvalRequiredSurfaces: [], toolExposureModes: {}, ...unarchive } } } : {}),
    answer: () => ({ ok: false, errorCode: 'FORBIDDEN', error: 'Forbidden' }) });

  it('takes an archived Session out of the archive and starts it here', async () => {
    const home = await archivedHome('sess_archived_here');
    try {
      const { handleResumeCommand } = await import('./resume');
      const launched = vi.fn(async () => { expect(home.archived).toBe(false); });
      await handleResumeCommand(['sess_archived_here'], { ...signedIn, resolveAgentHandlerFn: async () => launched, chdirFn: () => {} });
      expect(launched).toHaveBeenCalledTimes(1);
    } finally { await home.stop(); }
  });

  it('takes an archived Session out of the archive before its Machine reopens it', async () => {
    const home = await archivedHome('sess_archived_background');
    try {
      const { handleResumeCommand } = await import('./resume');
      await expect(handleResumeCommand(['--background', 'sess_archived_background'], signedIn)).rejects.toThrow(/credential_scope_denied/u);
      expect(home.archived).toBe(false);
      expect(home.actionRequests.map((asked) => asked.path)).toEqual(['/v1/actions/session.open']);
    } finally { await home.stop(); }
  });

  // Ask writes an approval for the Inbox, which this Home does not keep.
  it.each([
    { saved: 'Off', setting: { disabledSurfaces: ['cli'] }, says: /disabled_by_settings/u },
    { saved: 'Ask', setting: { approvalRequiredSurfaces: ['cli'] }, says: /artifact_create_failed/u },
  ])('leaves an archived Session alone when this person saved $saved for unarchiving', async ({ setting, says }) => {
    const home = await archivedHome('sess_archived_kept', setting);
    try {
      const { handleResumeCommand } = await import('./resume');
      const launched = vi.fn(async () => {});
      const outcome = await handleResumeCommand(['sess_archived_kept'], { ...signedIn, resolveAgentHandlerFn: async () => launched, chdirFn: () => {} })
        .then(() => 'returned', (error: unknown) => String(error));
      expect(outcome).toMatch(says);
      expect(home.archived).toBe(true);
      expect(home.actionRequests).toEqual([]);
      expect(launched).not.toHaveBeenCalled();
    } finally { await home.stop(); }
  });
});
