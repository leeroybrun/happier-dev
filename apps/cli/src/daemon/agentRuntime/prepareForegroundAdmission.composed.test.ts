import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdir, readdir, readFile, readlink, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { lstatSync, readlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { AIBackendProfileSchema, createProviderErrorV1, redactBugReportSensitiveText, ProviderBoundModelRefSchema, projectAgentSessionProviderBindingV1,
  QualifiedConnectedAccountPurposeBindingsV1Schema } from '@happier-dev/protocol';

import { createAgentRuntimeDaemonServiceAuthorityFixture as createTestAuthority } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthority.testkit';
import { authorizeCurrentAgentRuntimeDaemonModelTransition } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { createAgentSessionRunnerFactoryBinding } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { publishAgentRuntimeDaemonServiceAuthority } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { createSessionModelTransitionAuthorizer } from '@/providers/sessions/authorizeSessionModelTransitionTarget';
import { createSessionModelTransitionCoordinator, type AuthorizedSessionModelTransitionTarget } from '@/providers/sessions/sessionModelTransitionCoordinator';
import { configuration } from '@/configuration';
import { consumeProviderBindingLaunchHandoffFromEnvironments } from '@/plugins/runtime/providerBindings/handoff';
import { composeProviderBindingMaterialization, createProviderBindingLaunchMaterializationCleanup } from '@/providers/spawn/compose';
import { FX_STATE_SHARING } from '../../../../../packages/plugins/fx/src/agent/auth/connectedAccount';
import { withForegroundProviderFixture } from './prepareForegroundAdmission.providers.testkit';
import { withRealForegroundAdmissionFixture } from './foregroundAdmission.testkit';
import { bindRawSpawnStartCorrespondence } from '@/session/shared/sessionCreationCorrespondence';
import { buildCommittedLaunchMetadata } from '@/agent/runtime/createSessionMetadata';
import { resolveSessionMessageModel } from '@/session/services/resolveSessionMessageModel';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { refreshActiveProfileCatalog } from '@/settings/profiles/hydrateProfileCatalog';
import { readStoredCredentials } from '@/persistence';
import { ProfileRecordV1Schema } from '@happier-dev/protocol/profiles/profileRecordV1';
import { SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import * as organizationPolicyContract from '@happier-dev/protocol/organizationPolicy/organizationPolicyV1';
import { SessionSpawnNewResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import axios, { AxiosHeaders } from 'axios';
import { ApiClient } from '@/api/api';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { createSessionNotificationContextFixture } from '@/testkit/backends/sessionFixtures';
import { executeSpawnSessionRequest } from '@/daemon/startup/executeSpawnSessionRequest';
import { attemptNativeForkOpen } from '@/session/actions/lifecycle/fork/attemptNativeForkOpen';
import { resolveSessionForkBackendTarget } from '@/session/fork/backendTarget';
import { resolveForkInheritedOverridesFromMetadata } from '@/session/fork/resolveForkInheritedOverridesFromMetadata';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { ConnectedServiceRuntimeRegistry } from '@/daemon/connectedServices/runtimeRegistry/registry';
import { createConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { createSparedHeldAgentCustody } from '@/daemon/processSupervision/sparedHeldAgents';
import { runInHostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { adoptSessionHolderChild, createSessionHolderSocketPath, requireSessionHolderExecutablePath,
  resolveAgentSessionHolderLaunch, SESSION_HOLDER_ADOPT_ENV_KEY, spawnSessionHolderChild,
  stopDetachedLocalSessionHolder } from '@/subprocess/supervision/sessionHolder';
import { buildProviderSpawnErrorResult } from '@/daemon/spawn/buildProviderSpawnErrorResult';
import { resolveAgentCliOverrideEnvKey } from '@happier-dev/cli-common/agents/resolution';
import { FOREGROUND_AGENT_RUNTIME_CLAIM_PATH, ForegroundAgentRuntimeAdmissionResponseV1Schema, ForegroundAgentRuntimeClaimResponseV1Schema } from './foregroundAdmissionContract';
import { createForegroundAdmissionError } from '@/cli/foregroundAdmissionFailure';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { presentProviderCliRefusal } from '@/providers/lifecycle/presentProviderCliRefusal';
import { resolveReleaseRingScopedBasename } from '@/cli/runtime/publicReleaseChannel';
import { createForegroundAgentRuntimeAdmissionOwner } from './foregroundAdmission';
import { createDaemonControlApp } from '../controlServer';
import { admitDaemonForegroundAgentRuntime } from '../controlClient';
import { resolveAgentIsolationMemberCliRuntime } from '@/daemon/agentIsolation/memberCliRuntime';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { readLinuxProcFile } from '@/processes/census/linuxProcfs';
import { resolveDaemonTerminalLaunch } from '@/terminal/pty/launch';
import * as processIdentity from '../processIdentity';
import { resolveSessionRunnerEntrypointIdentityFromProcessCommand } from '../sessionRunnerRuntime/resolveRunnerEntrypointIdentity';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  // An ordinary computer's daemon runs outside the test host's jobs slice.
  return { ...actual, readFile: (...args: Parameters<typeof actual.readFile>) => args[0] === '/proc/self/cgroup'
    ? Promise.resolve('0::/\n') : actual.readFile(...args) };
});

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, lstatSync: vi.fn(fs.lstatSync), readlinkSync: vi.fn(fs.readlinkSync) };
});

const memberCli = resolveAgentIsolationMemberCliRuntime('/fixture/install/cli/current/happier');
const memberCliGeneration = 'a'.repeat(64);
const immutableMemberCli = join(memberCli.root, memberCliGeneration, 'happier');
const memberRequester = {
  serverId: 'fixture-member-home', machineId: 'machine-1', installationId: 'fixture-installation', accountId: 'fixture-member',
};

async function simulatePublishedMemberCli(installed = true) {
  const { lstatSync: stat, readlinkSync: link } = await vi.importActual<typeof import('node:fs')>('node:fs');
  vi.mocked(lstatSync).mockImplementation((path, options) => {
    if (path === '/' || path === '/opt' || path === memberCli.root || path === dirname(immutableMemberCli)) {
      return Object.assign(stat('/'), { uid: 0, mode: 0o40755 });
    }
    if (path === immutableMemberCli && installed) {
      return Object.assign(stat(process.execPath), { uid: 0, mode: 0o100755 });
    }
    return stat(path, options);
  });
  vi.mocked(readlinkSync).mockImplementation((path, options) =>
    path === dirname(memberCli.executable) ? memberCliGeneration : link(path, options));
  return () => {
    vi.mocked(lstatSync).mockImplementation(stat);
    vi.mocked(readlinkSync).mockImplementation(link);
  };
}

function readMemberCliProcess(pid: number, file: string, args: readonly string[]) {
  return processIdentity.readProcessIdentityByPid(pid, { linuxBoundary: {
    readdir, readlink,
    readFile: (path, encoding) => path === `/proc/${pid}/cmdline`
      ? Promise.resolve([file, ...args, ''].join('\0'))
      : readLinuxProcFile(path, encoding),
  } });
}

function launchMemberCli() {
  return resolveDaemonTerminalLaunch({ kind: 'happier_cli', args: ['codex'] }, {
    memberLaunch: {
      memberIdentity: { ...deriveAgentIsolationMemberIdentity({ requester: memberRequester, homeServerIdentityId: 'fixture-member-home' }),
        agentUid: 41001, agentGid: 41001 },
      managedHappierBinaryPath: memberCli.executable,
      runtimeHome: '/member/runtime',
      homeApplicationUrl: 'https://member-home.example.test',
    },
  });
}

afterEach(() => vi.restoreAllMocks());

describe('foreground admission composed real Provider authorization seam', () => {
  it.each([
    { agentId: 'ohMyPi', pluginId: 'happier.agent.ohmypi' },
    { agentId: 'pi', pluginId: 'happier.agent.pi' },
  ])('delivers the explicit model to the first message of a raw $agentId Session', async ({ agentId, pluginId }) => {
    await withRealForegroundAdmissionFixture({ runtimeOptions: { pluginIds: [pluginId] } }, async fixture => {
      const backendTarget = { kind: 'backend', backendId: agentId, sourceKind: 'built_in' } as const;
      const selection = { v: 1, updatedAt: 1, ref: {
        agentTargetKey: buildBackendTargetKeyV2(backendTarget), providerConnectionId: null, modelId: 'standin-9',
      } } as const;
      const result = await fixture.prepare({ agentId, backendTarget, selection, sessionBirth: {} });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      const { startRecipe, modelSelection } = result.prepared;
      const sessionCreationCorrespondence = startRecipe ? bindRawSpawnStartCorrespondence({
        execution: { machineId: 'machine-1', directory: { kind: 'path', path: fixture.directory } },
        recipe: startRecipe,
      }) : undefined;
      const metadata = buildCommittedLaunchMetadata({ directory: fixture.directory,
        options: { modelSelection: modelSelection ?? undefined, sessionCreationCorrespondence } });

      expect(resolveSessionMessageModel({ metadata })).toEqual({ modelId: selection.ref.modelId, selection });
    });
  });


  it.skipIf(process.platform !== 'linux')('identifies the installed generation from the member terminal argv read by Linux census', async () => {
    const restore = await simulatePublishedMemberCli();
    try {
      const launch = await launchMemberCli();
      const launched = await readMemberCliProcess(process.pid, launch.file, launch.args);
      expect(resolveSessionRunnerEntrypointIdentityFromProcessCommand(launched?.command))
        .toMatchObject({ status: 'known', comparableId: `version:${memberCliGeneration}` });
      expect(launch).toEqual({
        file: memberCli.executable, args: ['--server-url', 'https://member-home.example.test', 'codex'],
      });
    } finally {
      restore();
    }
  });

  it.skipIf(process.platform !== 'linux').each(['installed pointer', 'non-installed pointer', 'unknown'] as const)(
    'checks the %s member process identity during foreground claim', async entrypoint => {
      await withForegroundProviderFixture({ configFileAgent: true }, async fixture => {
        const request = fixture.request({ selection: undefined });
        const owner = createForegroundAgentRuntimeAdmissionOwner({
          prepare: (input, signal) => fixture.prepare(input, { signal }),
          getHttpPort: () => 43127,
        });
        const app = createDaemonControlApp({
          machineId: request.machineId, controlToken: 'control-token', foregroundAgentRuntimeAdmission: owner,
          getChildren: () => [], stopSession: async () => ({ status: 'not_found' }),
          spawnSession: async () => { throw new Error('Foreground control must not spawn a Session'); },
          requestShutdown: () => undefined, onHappySessionWebhook: () => undefined,
        });
        const restore = await simulatePublishedMemberCli(entrypoint !== 'non-installed pointer');
        try {
          const admitted = await owner.admit(request);
          if (!admitted.ok) throw new Error(admitted.error.code);
          const launch = await launchMemberCli();
          const observed = await readMemberCliProcess(fixture.foregroundPid,
            entrypoint === 'unknown' ? '/usr/bin/unrecognized' : launch.file, launch.args);
          expect(observed?.pid).toBe(fixture.foregroundPid);
          const readProcess = processIdentity.readProcessIdentityByPid;
          const processBoundary = vi.spyOn(processIdentity, 'readProcessIdentityByPid')
            .mockImplementation((pid, deps) => pid === fixture.foregroundPid ? Promise.resolve(observed) : readProcess(pid, deps));
          try {
            const { descriptor, admissionFilePath } = admitted.capability;
            const { capability } = JSON.parse(await readFile(admissionFilePath, 'utf8'));
            const canonicalSessionId = 'canonical-member-session';
            const claim = await app.inject({
              method: 'POST', url: FOREGROUND_AGENT_RUNTIME_CLAIM_PATH,
              headers: { 'x-happier-daemon-token': capability },
              payload: {
                v: 1, attemptId: request.attemptId, provisionalSessionId: request.sessionId,
                canonicalSessionId, foregroundPid: fixture.foregroundPid, capability,
                pluginId: descriptor.pluginId, agentId: descriptor.agentId,
                occurrenceId: descriptor.occurrenceId, sourceCustody: descriptor.sourceCustody,
                foregroundSatisfiedProfileSecretRequirementNames: [],
              },
            });
            expect(claim.statusCode, claim.body).toBe(200);
            const response = ForegroundAgentRuntimeClaimResponseV1Schema.parse(claim.json());
            if (entrypoint === 'installed pointer') {
              expect(response).toMatchObject({ ok: true });
              expect(owner.isSessionCurrent(canonicalSessionId)).toBe(true);
            } else {
              expect(response).toMatchObject({ ok: false, error: {
                code: 'runner_entrypoint_unavailable', failureCause: { phase: 'foreground.claim' },
              } });
              expect(owner.isSessionCurrent(canonicalSessionId)).toBe(false);
              if (response.ok) throw new Error('Expected a foreground claim refusal');
              const presentation = presentProviderCliRefusal(response.error).join('\n');
              expect(presentation).toContain('could not verify the foreground runner executable');
              expect(presentation).not.toContain('Provider binding');
            }
          } finally {
            processBoundary.mockRestore();
          }
        } finally {
          restore();
          await owner.dispose();
          await app.close();
        }
      });
    },
  );

  it('authors a named modern Preset and model without selecting the receiving Machine Agent locally', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const catalog = getActiveAccountSettingsSnapshot()?.profileCatalog;
      const row = catalog?.status === 'ready' && catalog.source === 'destination' ? catalog.records[0]?.record : undefined;
      if (row?.definition.kind !== 'inline') throw new Error('Named Preset fixture unavailable');
      fixture.publishProfileRecord(ProfileRecordV1Schema.parse({
        ...row,
        definition: { kind: 'inline', profile: {
          ...row.definition.profile, preferredAgentTargetKey: 'agent:happier.agent.codex/codex',
        } },
      }), 2);
      const { normalizeSessionCreateSpawnRequest } = await import('@/cli/commands/session/create/normalizeSessionCreateSpawnRequest');
      const authored = await normalizeSessionCreateSpawnRequest({
        directory: fixture.home, profileId: 'Profile', backendTargetKey: null, modelId: 'chosen-model',
      }, {
        activeServerId: configuration.activeServerId,
        defaultAgentId: fixture.agentId,
        readMachineIdForHome: async () => 'machine-1',
        readAgentDefinitions: () => { throw new Error('The receiving Machine owns the Preset Agent decision'); },
        now: () => 50,
      });
      expect(authored.input).not.toHaveProperty('agentTarget');
      expect(authored.input).toMatchObject({
        profileId: 'profile-1', modelSelectionInput: { modelId: 'chosen-model', updatedAt: 50 },
      });
    });
  });

  it('preserves the selected Profile refusal in runner and terminal output', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const response = ForegroundAgentRuntimeAdmissionResponseV1Schema.parse(
        await fixture.prepare({ profileId: 'missing-profile' }),
      );
      expect(response).toMatchObject({ ok: false, error: {
        code: 'provider_agent_runtime_unsupported',
        failureCause: { phase: 'foreground.profile_selection' },
      } });
      if (response.ok || !('v' in response.error)) throw new Error('Expected a Provider refusal');
      expect(createForegroundAdmissionError(response.error).message).toContain('foreground.profile_selection');
      expect(presentProviderCliRefusal(response.error).join('\n')).toContain('foreground.profile_selection');
    });
  });

  it('refuses foreground launch above the target Machine ceiling before requesting Provider features', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const evaluations = vi.spyOn(organizationPolicyContract, 'evaluateOrganizationPolicyLaunchCeiling');
      const fetches = vi.spyOn(globalThis, 'fetch');
      const providerFeatureRequests = () => fetches.mock.calls.filter(([input]) =>
        new URL(input instanceof Request ? input.url : String(input)).pathname === '/v1/features').length;
      const request = { profileId: undefined };
      const blocked = await fixture.prepare(request, { organizationPolicy: { status: 'loaded',
        policy: { schemaVersion: 3, organization: 'Restricted Machine', limits: { permissionCeiling: 'read-only' } } } });
      expect(blocked).toMatchObject({ ok: false });
      expect(ForegroundAgentRuntimeAdmissionResponseV1Schema.parse(blocked)).toMatchObject({ ok: false,
        error: { code: 'permission_exceeds_ceiling', policyPath: 'limits.permissionCeiling' } });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(evaluations).toHaveBeenCalledTimes(1);
      expect(providerFeatureRequests()).toBe(0);
      const permitted = await fixture.prepare(request, { organizationPolicy: { status: 'loaded',
        policy: { schemaVersion: 3, organization: 'Permissive Machine', limits: { permissionCeiling: 'yolo' } } } });
      expect(permitted).toMatchObject({ ok: true });
      if (permitted.ok) await permitted.prepared.cleanup();
      expect(evaluations).toHaveBeenCalledTimes(2);
      expect(providerFeatureRequests()).toBe(1);
    });
  });

  it('refuses direct hosted launches before creating a Session, including a resumed permission newer than the request', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const credentials = await readStoredCredentials();
      if (credentials?.encryption?.type !== 'legacy') throw new Error('Fixture credentials unavailable');
      const evaluations = vi.spyOn(organizationPolicyContract, 'evaluateOrganizationPolicyLaunchCeiling');
      const sessionPosts = vi.spyOn(axios, 'post');
      const common = {
        options: { directory: fixture.directory, machineId: 'machine-1',
          backendTarget: fixture.request().backendTarget, permissionMode: 'yolo' as const,
          connectedServices: { v: 2 as const, bindingsByServiceId: {} } },
        credentials, api: await ApiClient.create(credentials),
        connectedServicesMaterializationBaseDir: join(fixture.home, 'connected-services'),
        connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
        connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
        trackedSessionsByKey: new Map(), spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(),
        spawnWebhookTimeoutByKey: new Map(), spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
        resolveCanonicalTrackedSessionId: () => '', onChildExited: () => {}, processEnv: {},
      };
      const refusals = [
        { limits: { permissionCeiling: 'read-only' as const }, code: 'permission_exceeds_ceiling', policyPath: 'limits.permissionCeiling' },
        { limits: { allowedAgents: ['other-agent'] }, code: 'policy_denied_field', policyPath: 'limits.allowedAgents' },
      ];
      for (const { limits, code, policyPath } of refusals) {
        const result = await executeSpawnSessionRequest({ ...common, organizationPolicy: { status: 'loaded',
          policy: { schemaVersion: 3, organization: 'Restricted Machine', limits } } });
        if (result.type !== 'error') throw new Error('Expected the Machine to refuse the Session launch');
        expect(SessionSpawnNewResultV1Schema.parse(projectSessionSpawnFailure(result))).toMatchObject({
          type: 'error', code, retryable: false, launchError: { code, policyPath },
        });
      }
      const sessionId = 'resumed-profile-session';
      const stored = buildSessionMetadataEnvelopeFields({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        credentials, accountEncryptionMode: 'e2ee', storedContentMode: 'e2ee',
        encryptionKey: credentials.encryption.secret, encryptionVariant: 'legacy', agentState: null,
        metadata: { path: fixture.directory, flavor: 'codex', machineId: 'machine-1',
          profileId: 'profile-1', permissionMode: 'yolo', permissionModeUpdatedAt: 100 },
      });
      const readHome = axios.get;
      const readSession = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        if (new URL(url).pathname !== `/v2/sessions/${sessionId}`) return readHome(url, config);
        return { status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() }, data: { session: {
          ...createSessionNotificationContextFixture(sessionId), encryptionMode: 'e2ee',
          metadataLayoutVersion: stored.metadataLayoutVersion, machineId: 'machine-1',
          metadata: stored.sharedMetadata.ciphertext, ownerMetadata: stored.ownerMetadata, agentState: stored.agentState,
        } } };
      });
      try {
        const resumed = [];
        for (const permissionModeUpdatedAt of [1, 100]) {
          const result = await executeSpawnSessionRequest({ ...common,
            options: { ...common.options, existingSessionId: sessionId, permissionMode: 'read-only', permissionModeUpdatedAt,
              beforeSessionRunnerLaunch: async () => false },
            organizationPolicy: { status: 'loaded', policy: {
              schemaVersion: 3, organization: 'Restricted Machine', limits: { permissionCeiling: 'read-only' },
            } },
          });
          resumed.push({ permissionModeUpdatedAt, result });
        }
        expect(resumed).toMatchObject([1, 100].map(permissionModeUpdatedAt => ({ permissionModeUpdatedAt,
          result: { type: 'error', errorDetail: {
            code: 'permission_exceeds_ceiling', policyPath: 'limits.permissionCeiling',
          } },
        })));
      } finally {
        readSession.mockRestore();
      }
      expect(evaluations).toHaveBeenCalledTimes(4);
      expect(sessionPosts.mock.calls.filter(([url]) => /\/sessions(?:\/|$)/.test(url))).toHaveLength(0);
    });
  });

  it.skipIf(process.platform === 'win32')('reattaches a verified hosted Agent after a Machine policy change and still refuses a cold resume', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const credentials = await readStoredCredentials();
      if (credentials?.encryption?.type !== 'legacy') throw new Error('Fixture credentials unavailable');
      const sessionId = 'held-policy-session';
      const stored = buildSessionMetadataEnvelopeFields({
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
        credentials, accountEncryptionMode: 'e2ee', storedContentMode: 'e2ee',
        encryptionKey: credentials.encryption.secret, encryptionVariant: 'legacy', agentState: null,
        metadata: { path: fixture.directory, flavor: 'codex', machineId: 'machine-1',
          permissionMode: 'yolo', permissionModeUpdatedAt: 100 },
      });
      const readHome = axios.get;
      const readSession = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        if (new URL(url).pathname !== `/v2/sessions/${sessionId}`) return readHome(url, config);
        return { status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() }, data: { session: {
          ...createSessionNotificationContextFixture(sessionId), encryptionMode: 'e2ee',
          metadataLayoutVersion: stored.metadataLayoutVersion, machineId: 'machine-1',
          metadata: stored.sharedMetadata.ciphertext, ownerMetadata: stored.ownerMetadata, agentState: stored.agentState,
        } } };
      });
      const socketPath = createSessionHolderSocketPath();
      const child = spawnSessionHolderChild({ executablePath: requireSessionHolderExecutablePath(),
        socketPath, command: process.execPath, args: ['-e', 'process.stdin.resume()'], role: 'primary' });
      await once(child, 'spawn');
      const held = { role: 'primary' as const, socketPath, holderPid: child.holderPid!, agentPid: child.pid! };
      try {
        expect(await child.request({ op: 'meta', value: { role: 'primary' } })).toMatchObject({ ok: true });
        child.detach();
        const custody = createSparedHeldAgentCustody({
          ownerRemainder: { end: async () => ({ status: 'complete', outcomes: [] }) },
          endTurn: async () => undefined,
        });
        const spared = await custody.spare({ trackingKey: legacyPidSessionTrackingKey(process.pid), pid: process.pid,
          happySessionId: sessionId, startedBy: 'daemon', heldAgentsV1: [held] });
        if (!spared) throw new Error('Custody could not verify the retained holder');
        const adoption = { socketPath: spared.held.socketPath, holderPid: spared.held.holderPid, agentPid: spared.held.agentPid };
        spared.handOff();
        let bindings = QualifiedConnectedAccountPurposeBindingsV1Schema.parse({ v: 1, bindings: [] });
        const unexpectedConnectedAccount = async () => { throw new Error('Native launch selected a connected Account'); };
        const purposeBindings = createConnectedAccountPurposeBindingOwner({
          store: { read: async () => bindings, update: async mutate => { bindings = mutate(bindings); return bindings; },
            subscribe: () => ({ dispose() {} }) },
          selectTarget: unexpectedConnectedAccount, resolveTarget: async () => null,
          materializeAccount: unexpectedConnectedAccount, projectTargetAccounts: unexpectedConnectedAccount,
          assertTargetAccountMaterializable: unexpectedConnectedAccount,
        });
        const evaluations = vi.spyOn(organizationPolicyContract, 'evaluateOrganizationPolicyLaunchCeiling');
        const common = {
          options: { directory: fixture.directory, machineId: 'machine-1', existingSessionId: sessionId,
            backendTarget: fixture.request().backendTarget, permissionMode: 'yolo' as const,
            connectedServices: { v: 2 as const, bindingsByServiceId: {} } },
          credentials, api: await ApiClient.create(credentials),
          organizationPolicy: { status: 'loaded' as const, policy: {
            schemaVersion: 3 as const, organization: 'Restricted Machine', limits: { permissionCeiling: 'read-only' as const },
          } },
          connectedServicesMaterializationBaseDir: join(fixture.home, 'connected-services'),
          connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
          connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
          activateSessionPurposeBindings: purposeBindings.activateSessionPurposeBindings,
          trackedSessionsByKey: new Map(), spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(),
          spawnWebhookTimeoutByKey: new Map(), spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
          resolveCanonicalTrackedSessionId: () => '', onChildExited: () => {},
          processEnv: { [resolveAgentCliOverrideEnvKey(fixture.agentId)]: process.env[resolveAgentCliOverrideEnvKey(fixture.agentId)] },
        };
        for (const existingSessionId of [undefined, sessionId]) {
          const launch = await executeSpawnSessionRequest({ ...common, options: { ...common.options, existingSessionId } });
          expect(launch).toMatchObject({ type: 'error', errorDetail: {
            code: 'permission_exceeds_ceiling', policyPath: 'limits.permissionCeiling',
          } });
          expect(evaluations).toHaveBeenCalledTimes(existingSessionId ? 2 : 1);
        }
        let attachedAgentPid: number | undefined;
        const recovered = await executeSpawnSessionRequest({ ...common, options: { ...common.options,
          adoptSessionHolder: adoption,
          beforeSessionRunnerLaunch: async () => runInHostedSessionScope({
            environment: { [SESSION_HOLDER_ADOPT_ENV_KEY]: JSON.stringify(adoption) },
          }, async () => {
            const launch = resolveAgentSessionHolderLaunch({ role: 'primary' });
            if (launch.kind !== 'adopt') throw new Error('Recovery did not use the retained holder');
            const adopted = adoptSessionHolderChild(launch);
            try {
              await once(adopted, 'spawn');
              attachedAgentPid = adopted.pid;
            } finally {
              adopted.detach();
            }
            return false;
          }),
        } });
        expect({ recovered, attachedAgentPid }).toMatchObject({
          recovered: { type: 'error', errorCode: 'DAEMON_RPC_UNAVAILABLE' }, attachedAgentPid: held.agentPid,
        });
        expect(evaluations).toHaveBeenCalledTimes(2);
      } finally {
        child.detach();
        await stopDetachedLocalSessionHolder(held);
        readSession.mockRestore();
      }
    });
  });

  it('keeps a disappeared hosted holder on the exact adoption path', async () => {
    const adoption = { socketPath: createSessionHolderSocketPath(), holderPid: 2_147_483_647, agentPid: 2_147_483_646 };
    await runInHostedSessionScope({ environment: { [SESSION_HOLDER_ADOPT_ENV_KEY]: JSON.stringify(adoption) } }, async () => {
      const launch = resolveAgentSessionHolderLaunch({ role: 'primary' });
      expect(launch).toMatchObject({ kind: 'adopt', socketPath: adoption.socketPath,
        expected: { holderPid: adoption.holderPid, agentPid: adoption.agentPid } });
      if (launch.kind !== 'adopt') throw new Error('Recovery tried to start another Agent');
      await expect(once(adoptSessionHolderChild(launch), 'spawn')).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });

  it('carries only the safe exception class and code when bootstrap storage fails', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const tmp = join(fixture.home, 'tmp');
      const blockedDirectory = join(tmp, resolveReleaseRingScopedBasename(
        'foreground-agent-runtime-bootstraps', configuration.publicReleaseRing,
      ));
      await mkdir(tmp, { recursive: true });
      await writeFile(blockedDirectory, 'A file blocks creation of this directory');
      const response = ForegroundAgentRuntimeAdmissionResponseV1Schema.parse(
        await fixture.prepare({ profileId: undefined, selection: undefined }),
      );
      expect(response).toMatchObject({ ok: false, error: {
        code: 'provider_agent_runtime_unsupported',
        failureCause: { phase: 'foreground.admission', errorClass: 'Error', errorCode: null },
      } });
      expect(JSON.stringify(response)).not.toContain(fixture.home);
    });
  });

  it.each(['directly', 'sandbox'] as const)('preserves native fork locality under %s Session policy', async kind => {
    await withForegroundProviderFixture({}, async fixture => {
      const result = await fixture.prepare({ profileId: undefined, nativeFork: true }, {
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {
          isolationPolicyV1: { configuredSandboxes: { local: {
            provisioner: { pluginId: 'acme.sandbox', localId: 'sandbox' }, presetId: 'preset' } }, workKinds: {
            sessions: kind === 'directly' ? { kind: 'directly' } : { kind: 'sandbox', configuredSandboxId: 'local', lifecycle: 'fresh' },
            botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' },
          } },
        } }),
      });
      if (kind === 'directly') {
        expect(result).toMatchObject({ ok: true });
      } else {
        const response = ForegroundAgentRuntimeAdmissionResponseV1Schema.parse(result);
        expect(response).toMatchObject({ ok: false, error: { kind: 'launch_error', code: 'target_unavailable' } });
        expect(response).not.toHaveProperty('sessionSpawnRequired');
        expect(await fixture.bootstrapFiles()).toEqual([]);
      }
    });
  });
  it('hands a new policy-Machine start to session.spawn_new before issuing local Agent authority', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const result = await fixture.prepare({ profileId: undefined }, {
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadataVersion: 1, metadata: {
          isolationPolicyV1: { configuredSandboxes: {}, workKinds: {
            sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' },
          } },
        } }),
      });
      expect(result).toMatchObject({ ok: false, sessionSpawnRequired: { machineId: 'machine-1' } });
      expect(ForegroundAgentRuntimeAdmissionResponseV1Schema.safeParse(result).success).toBe(true);
      expect(await fixture.bootstrapFiles()).toEqual([]);
    });
  });
  it('waits for the Machine to connect before it admits the Session birth of a first start', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      const connected = Promise.withResolvers<void>();
      let ready = false;
      const admission = fixture.prepare({ profileId: undefined, selection: undefined, sessionBirth: {} as never }, {
        readMachineMetadataSnapshot: () => ready ? { status: 'ready', metadataVersion: 1, metadata: {} } : { status: 'unavailable' },
        agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }), awaitReadable: () => connected.promise },
      });
      await Promise.resolve();
      ready = true;
      connected.resolve();
      expect(await admission).toMatchObject({ ok: true });
    });
  });
  it.each(['setup_pending', 'off', 'unread'] as const)('answers a fresh foreground Codex start with %s Machine policy while binding is pending', async state => {
    await withForegroundProviderFixture({}, async fixture => {
      const binding = Promise.withResolvers<void>();
      const { machineId, ...request } = fixture.request({ profileId: undefined, selection: undefined });
      const owner = createForegroundAgentRuntimeAdmissionOwner({
        prepare: (admitted, signal) => fixture.prepare(admitted, {
          signal,
          readMachineMetadataSnapshot: () => state === 'unread' ? { status: 'unavailable' } : {
            status: 'ready', metadataVersion: 1, metadata: state === 'off' ? { agentIsolation: { enabled: false } } : {
              agentIsolation: { enabled: true, memberProvisioning: 'linuxUsersV1' },
              isolationPolicyV1: { configuredSandboxes: {}, workKinds: {
                sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' }, automationsWorkflows: { kind: 'directly' },
              } },
            },
          },
          agentIsolation: {
            read: () => state === 'unread'
              ? { enabled: true, status: { kind: 'unavailable', code: 'metadata_unavailable' }, workspaceRoots: [] }
              : state === 'setup_pending'
                ? { enabled: true, memberProvisioning: 'linuxUsersV1',
                  status: { kind: 'unavailable', code: 'provisioning_unavailable' }, workspaceRoots: [] }
                : { enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] },
            awaitReadable: () => binding.promise,
          },
        }),
      });
      const controlToken = 'control-token';
      const app = createDaemonControlApp({
        machineId, controlToken, foregroundAgentRuntimeAdmission: owner,
        getChildren: () => [], stopSession: async () => ({ status: 'not_found' }),
        spawnSession: async () => { throw new Error('Foreground control must not spawn a Session'); },
        requestShutdown: () => undefined, onHappySessionWebhook: () => undefined,
      });
      const originalTimeout = process.env.HAPPIER_DAEMON_HTTP_TIMEOUT;
      delete process.env.HAPPIER_DAEMON_HTTP_TIMEOUT;
      try {
        await app.listen({ host: '127.0.0.1', port: 0 });
        const address = app.server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a TCP control address');
        const response = await admitDaemonForegroundAgentRuntime(request, {
          target: { pid: process.pid, httpPort: address.port, controlToken },
        });
        if (state === 'off') {
          expect(response).toMatchObject({ ok: true });
        } else if (state === 'setup_pending') {
          expect(response).toMatchObject({ ok: false, sessionSpawnRequired: { machineId } });
          expect(await fixture.bootstrapFiles()).toEqual([]);
        } else {
          expect(response).toMatchObject({ ok: false, error: {
            kind: 'launch_error', code: 'target_unavailable',
            agentIsolationRefusal: { reason: 'metadata_unavailable', phase: 'native_execution_preparation' },
          } });
          if (response.ok || !('kind' in response.error)) throw new Error('Expected a foreground launch refusal');
          expect(response).not.toHaveProperty('sessionSpawnRequired');
          expect(response.error.message).toContain('try again');
          expect(createForegroundAdmissionError(response.error).message).toBe(
            `target_unavailable: ${response.error.message}`,
          );
          expect(await fixture.bootstrapFiles()).toEqual([]);
        }
      } finally {
        if (originalTimeout !== undefined) process.env.HAPPIER_DAEMON_HTTP_TIMEOUT = originalTimeout;
        await owner.dispose();
        await app.close();
      }
    });
  });
  it('keeps the missing native CLI cause at the strict foreground admission sink', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      vi.stubEnv(resolveAgentCliOverrideEnvKey('codex'), join(fixture.home, 'missing-agent-cli'));
      vi.stubEnv('PATH', '');
      try {
        const refusal = await fixture.prepare({ profileId: undefined });
        expect(ForegroundAgentRuntimeAdmissionResponseV1Schema.parse(refusal)).toMatchObject({
          ok: false, error: { code: 'agent_cli_missing' },
        });
        expect(await fixture.bootstrapFiles()).toEqual([]);
      } finally { vi.unstubAllEnvs(); }
    });
  });
  it.each([
    ['an admitted start', true],
    ['a native fork of a Session created by 0.2', false],
  ] as const)('refuses %s with a revoked required Profile secret before creating a Session', async (_name, hasReceipt) => {
    const birthAbort = new AbortController();
    await withForegroundProviderFixture({
      settings: { version: 1, profileSecretRef: 'happier:shared-secret:v1:resource-profile-shared' },
      // The test observes the Home's commit. Stop at that boundary if a
      // regression lets the fork through, before starting its Agent runner.
      onSessionBirthCommitted: () => birthAbort.abort(),
    }, async (fixture) => {
      const credentials = await readStoredCredentials();
      if (!credentials) throw new Error('Fixture credentials unavailable');
      const references = hasReceipt ? await (async () => {
        const admitted = await fixture.prepare({ profileRecordRevision: 1 });
        if (!admitted.ok) throw new Error(admitted.error.code);
        const selected = admitted.prepared.startRecipe?.admittedPresetSecretBindingsV1;
        await admitted.prepared.cleanup();
        expect(selected?.bindings).toEqual({ PROFILE_SECRET: { ref: fixture.sharedReference } });
        return selected;
      })() : undefined;
      fixture.publishSharedSecretFailure('reference_forbidden');
      const gets = vi.spyOn(axios, 'get');
      const spawn = async (options: SpawnSessionOptions) => await executeSpawnSessionRequest({
        options: { ...options, machineId: 'machine-1' },
        signal: birthAbort.signal,
        credentials, api: await ApiClient.create(credentials),
        connectedServicesMaterializationBaseDir: join(fixture.home, 'connected-services'),
        connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
        connectedServiceRuntimeRegistry: new ConnectedServiceRuntimeRegistry(),
        trackedSessionsByKey: new Map(), spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(),
        spawnWebhookTimeoutByKey: new Map(), spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
        resolveCanonicalTrackedSessionId: () => '', onChildExited: () => {},
        processEnv: {
          [resolveAgentCliOverrideEnvKey(fixture.agentId)]: process.env[resolveAgentCliOverrideEnvKey(fixture.agentId)],
        },
      });
      const { type: _type, ...expected } = buildProviderSpawnErrorResult(createProviderErrorV1('provider_secret_missing', {
        sourceProfileId: 'profile-1', savedSecretReason: 'reference_forbidden',
      }));
      try {
        if (hasReceipt) {
          const result = await spawn({ directory: fixture.directory, profileId: 'profile-1',
            spawnActionContext: { surface: 'rpc', admittedPresetSecretBindingsV1: references },
            backendTarget: fixture.request().backendTarget, connectedServices: { v: 2, bindingsByServiceId: {} } });
          expect(fixture.sessionBirths).toHaveLength(0);
          expect(result).toEqual({ type: 'error', ...expected });
        } else {
          // A released Session carries the Profile and Codex conversation id in flat metadata.
          const parentMetadata = { flavor: 'codex', codexSessionId: 'provider-session', profileId: 'profile-1',
            machineId: 'machine-1', path: fixture.directory };
          const forkBackendResolution = await resolveSessionForkBackendTarget({ credentials, parentMetadata });
          if (!forkBackendResolution.ok) throw new Error(forkBackendResolution.errorMessage);
          const result = await attemptNativeForkOpen({
            credentials, parentSessionId: 'session-from-0.2', parentMetadata,
            directory: fixture.directory, forkPoint: { type: 'latest' }, effectiveCutoffSeqInclusive: 1,
            spawnNonce: 'fork-from-released-preset', forkBackendResolution,
            inheritedForkOverrides: resolveForkInheritedOverridesFromMetadata(parentMetadata, forkBackendResolution.backendTargetV2),
            signal: birthAbort.signal,
            spawnSession: spawn, stopSession: async () => { throw new Error('The revoked fork has no child to stop'); },
          }).catch(error => {
            if (!birthAbort.signal.aborted) throw error;
          });
          expect({
            sessionBirths: fixture.sessionBirths.length,
            savedSecretReads: gets.mock.calls.filter(([url]) => url.endsWith('/saved-secrets/resources/materials')).length,
          }, `A fork must read the Preset credential and stop before Session creation (${result?.ok === false
            ? result.errorCode : result?.ok === true ? 'success' : 'cancelled after birth'})`).toEqual({
            sessionBirths: 0, savedSecretReads: 1,
          });
          expect(result).toEqual({ ok: false, ...expected, errorCode: 'provider_secret_missing' });
        }
        expect(gets.mock.calls.filter(([url]) => url.endsWith('/saved-secrets/resources/materials'))).toHaveLength(1);
        expect(await fixture.bootstrapFiles()).toEqual([]);
      } finally {
        gets.mockRestore();
      }
    });
  });

  it('admits retained permission and skills from the opened foreground Preset', async () => {
    await withForegroundProviderFixture({}, async fixture => {
      fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
        definition: { kind: 'legacy', profile: { id: 'profile-1', name: 'Retained Preset',
          createdAt: 1, updatedAt: 1, defaultPermissionMode: 'read-only' } },
        convertedSetup: { capabilitySelection: { skills: { forceIncludeSkillIds: ['retained-skill'] } } },
        secretBindings: {},
      }), 1);
      const credentials = await readStoredCredentials();
      if (!credentials) throw new Error('Foreground fixture credentials unavailable');
      expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      const admitted = await fixture.prepare({ profileRecordRevision: 1, selection: undefined, permissionMode: undefined });
      try {
        expect(admitted).toMatchObject({ ok: true, prepared: {
          permissionMode: 'read-only',
          startRecipe: { profileId: 'profile-1', capabilitySelection: { skills: { forceIncludeSkillIds: ['retained-skill'] } } },
        } });
      } finally {
        if (admitted.ok) await admitted.prepared.cleanup();
      }
    });
  });

  it('claims the admitted Saved Secret when the Preset binding changes before launch', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const record = ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
        definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: 'profile-1', name: 'Profile', createdAt: 1, updatedAt: 1,
          envVarRequirements: [{ name: 'PROFILE_SECRET', kind: 'secret', required: true }] } },
        promptStack: [], secretBindings: { PROFILE_SECRET: fixture.sharedReference },
      });
      fixture.publishProfileRecord(record, 1);
      const credentials = await readStoredCredentials();
      if (!credentials) throw new Error('Physical foreground credentials unavailable');
      expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      expect(fixture.runtime.registry.contributes.agentDefinitionsById.get(fixture.agentId))
        .toMatchObject({ id: fixture.agentId, pluginId: fixture.agentPluginId });
      const settingsVersion = getActiveAccountSettingsSnapshot()?.settingsVersion;
      const admitted = await fixture.prepare({ selection: undefined, profileRecordRevision: 1 });
      expect(admitted).toMatchObject({ ok: true });
      if (!admitted.ok) throw new Error(admitted.error.code);
      fixture.publishProfileRecord({ ...record, secretBindings: { PROFILE_SECRET: fixture.ownProfileSecretReference } }, 2);
      // Observe the Home's changed row through the real catalog reader; the
      // HTTP fixture does not publish the Account change carrier itself.
      expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      expect(getActiveAccountSettingsSnapshot()?.settingsVersion).toBe(settingsVersion);
      await expect(admitted.prepared.claim({ canonicalSessionId: 'canonical-session-stale-profile-row', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      })).resolves.toMatchObject({ ok: true, environment: { PROFILE_SECRET: 'shared-profile-plaintext' } });
      await admitted.prepared.cleanup();
    });
  });

  it.each([
    { start: 'a Preset fills its token', agentId: 'copilot', key: 'COPILOT_GITHUB_TOKEN', written: null, typed: false,
      withheld: ['COPILOT_PROVIDER_BASE_URL', 'COPILOT_PROVIDER_API_KEY'] },
    { start: 'its Preset token is typed in the terminal', agentId: 'copilot', key: 'COPILOT_GITHUB_TOKEN', written: null, typed: true,
      withheld: ['COPILOT_PROVIDER_BASE_URL', 'COPILOT_PROVIDER_API_KEY'] },
    { start: 'an older Preset writes its key', agentId: 'claude', key: 'ANTHROPIC_AUTH_TOKEN', written: '${DEEPSEEK_AUTH_TOKEN}', typed: false,
      withheld: ['ANTHROPIC_API_KEY'] },
    { start: 'an older Preset writes only an address', agentId: 'claude', key: 'ANTHROPIC_BASE_URL', written: 'https://gateway.example', typed: false,
      withheld: [] },
    { start: 'nothing is picked', agentId: 'copilot', key: null, written: null, typed: false, withheld: [] },
    { start: 'an older Preset fills its key', agentId: 'pi', key: 'ANTHROPIC_API_KEY', written: null, typed: false, withheld: ['OPENAI_API_KEY'] },
  ] as const)('withholds the sign-ins $agentId reads beside the picked one: $start', async ({ agentId, key, written, typed, withheld }) => {
    await withForegroundProviderFixture({ agentId }, async (fixture) => {
      if (key) {
        fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
          definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({ id: 'profile-1', name: 'Profile',
            ...(written ? { environmentVariables: [{ name: key, value: written }] }
              : { envVarRequirements: [{ name: key, kind: 'secret', required: true }] }) }) },
          promptStack: [], secretBindings: written ? {} : { [key]: fixture.ownProfileSecretReference },
        }), 1);
        const credentials = await readStoredCredentials();
        if (!credentials) throw new Error('Physical foreground credentials unavailable');
        expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      }
      const admitted = await fixture.prepare({ selection: undefined, ...(key ? { profileRecordRevision: 1 } : { profileId: undefined }) });
      if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
      const claimed = await admitted.prepared.claim({ canonicalSessionId: 'canonical-session-sign-in', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: key && typed ? [key] : [],
      });
      if (!claimed.ok) throw new Error(JSON.stringify(claimed.error));
      expect(claimed.unsetEnvironmentVariableNames.filter(name =>
        ['COPILOT_PROVIDER_BASE_URL', 'COPILOT_PROVIDER_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', ...withheld].includes(name)).sort()).toEqual([...withheld].sort());
      if (key) {
        expect(claimed.unsetEnvironmentVariableNames).not.toContain(key);
        expect(claimed.environment[key]).toBe(typed || written ? undefined : 'profile-plaintext');
      }
    });
  });

  it.each([false, true])('starts Claude on a Provider that leaves the name of its Preset key empty (typed in the terminal: %s)', async typed => {
    await withForegroundProviderFixture({ agentId: 'claude' }, async (fixture) => {
      const key = 'ANTHROPIC_API_KEY';
      fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
        definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({ id: 'profile-1', name: 'Profile',
          envVarRequirements: [{ name: key, kind: 'secret', required: true }, { name: 'PROFILE_SECRET', kind: 'secret', required: true }] }) },
        promptStack: [], secretBindings: { [key]: fixture.ownProfileSecretReference, PROFILE_SECRET: fixture.ownProfileSecretReference },
      }), 1);
      const credentials = await readStoredCredentials();
      if (!credentials) throw new Error('Physical foreground credentials unavailable');
      expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      const admitted = await fixture.prepare({ profileRecordRevision: 1 });
      if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
      const claimed = await admitted.prepared.claim({ canonicalSessionId: 'canonical-session-replaced-key', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: typed ? [key] : [] });
      if (!claimed.ok) throw new Error(JSON.stringify(claimed.error));
      // The terminal refuses a start whose named secrets have no value.
      expect(claimed.sensitiveEnvironmentVariableNames).toEqual(['PROFILE_SECRET']);
      expect(claimed.environment).toMatchObject({ PROFILE_SECRET: 'profile-plaintext' });
      expect(claimed.environment).not.toHaveProperty(key);
      expect(claimed.unsetEnvironmentVariableNames).toContain(key);
      await admitted.prepared.cleanup();
    });
  });

  it.each([
    { start: 'its person picked nothing', preset: null, typed: false, guest: false, starts: true },
    { start: 'its Preset key is typed in the terminal', preset: { envVarRequirements: [{ name: 'GEMINI_API_KEY', kind: 'secret', required: true }] },
      typed: true, guest: false, starts: true },
    { start: 'its Preset picks a cloud sign-in and lacks its project', preset: { environmentVariables: [{ name: 'GOOGLE_GENAI_USE_VERTEXAI', value: '1' }] },
      typed: false, guest: false, starts: false },
    { start: 'another person brings no key', preset: null, typed: false, guest: true, starts: false },
  ] as const)('leaves a sign-in only the terminal holds to Gemini, and refuses a start without one: $start', async ({ preset, typed, guest, starts }) => {
    // Another person's start must not run on what the owner exported to this daemon.
    vi.stubEnv('GEMINI_API_KEY', guest ? 'synthetic-owner-key' : undefined);
    onTestFinished(() => { vi.unstubAllEnvs(); });
    await withForegroundProviderFixture({ agentId: 'gemini', ...(guest ? { requesterCustody: true } : {}) }, async (fixture) => {
      if (preset) {
        fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
          definition: { kind: 'legacy', profile: AIBackendProfileSchema.parse({ id: 'profile-1', name: 'Profile', ...preset }) },
          promptStack: [], secretBindings: {},
        }), 1);
        const credentials = await readStoredCredentials();
        if (!credentials) throw new Error('Physical foreground credentials unavailable');
        expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      }
      const admitted = await fixture.prepare({ selection: undefined, ...(preset ? { profileRecordRevision: 1 } : { profileId: undefined }) });
      if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
      const claimed = await admitted.prepared.claim({ canonicalSessionId: guest ? 'session-1' : 'canonical-session-gemini', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: typed ? ['GEMINI_API_KEY'] : [],
      });
      expect(claimed).toMatchObject(starts ? { ok: true }
        : { ok: false, error: { kind: 'launch_error', message: expect.stringMatching(/^Gemini .*GOOGLE_CLOUD_PROJECT/) } });
    });
  });

  it('refreshes a persisted shared Profile binding before creating Session bootstrap effects', async () => {
    await withForegroundProviderFixture({
      settings: { version: 1, profileSecretRef: 'happier:shared-secret:v1:resource-profile-shared' },
      sharedSecretRevision: 5,
    }, async (fixture) => {
      const admitted = await fixture.prepare({
        secretReferenceOverlay: { v: 1, bindings: { PROFILE_SECRET: { ref: fixture.sharedReference, revision: 4 } } },
      });
      expect(admitted).toEqual({
        ok: false,
        error: createProviderErrorV1('provider_binding_changed', { machineId: 'machine-1', sourceProfileId: 'profile-1',
          savedSecretReason: 'reference_stale' }),
      });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(fixture.runtime.registry.activatedPluginIds.has(fixture.agentPluginId)).toBe(false);
    });
  });

  it.each([
    'reference_forbidden',
    'reference_deleted',
    'reference_mode_incompatible',
    'reference_repair_required',
    'reference_corrupt',
  ] as const)('keeps an unusable %s Profile binding a missing-secret refusal', async (reason) => {
    await withForegroundProviderFixture({
      settings: { version: 1, profileSecretRef: 'happier:shared-secret:v1:resource-profile-shared' },
      sharedSecretFailure: reason,
    }, async (fixture) => {
      expect(await fixture.prepare()).toEqual({
        ok: false,
        error: createProviderErrorV1('provider_secret_missing', { machineId: 'machine-1', sourceProfileId: 'profile-1',
          savedSecretReason: reason }),
      });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(fixture.runtime.registry.activatedPluginIds.has(fixture.agentPluginId)).toBe(false);
    });
  });

  it('refreshes shared Saved Secret authorization before creating Session bootstrap effects', async () => {
    await withForegroundProviderFixture({ sharedSecretHttpStatus: 503 }, async (fixture) => {
      const admitted = await fixture.prepare({
        secretReferenceOverlay: { v: 1, bindings: { PROFILE_SECRET: { ref: fixture.sharedReference, revision: 4 } } },
      });
      expect(admitted).toEqual({
        ok: false,
        error: createProviderErrorV1('provider_secret_unavailable', { machineId: 'machine-1', sourceProfileId: 'profile-1',
          savedSecretReason: 'reference_unavailable' }),
      });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(fixture.runtime.registry.activatedPluginIds.has(fixture.agentPluginId)).toBe(false);
    });
  });

  it('finishes an admitted start on the Provider key it was admitted with when the key changes meanwhile', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const admitted = await fixture.prepare();
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      await fixture.publishSettings({
        version: 2, providerSecretValue: 'provider-plaintext-rotated', providerSecretUpdatedAt: 2,
      });
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-stale-provider', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed).toMatchObject({ ok: true, environment: { HAPPIER_CODEX_PROVIDER_API_KEY: 'provider-plaintext' } });
      await admitted.prepared.cleanup();
    });
  });

  it('uses the named Preset Role and birth choices for the invoked foreground Agent', async () => {
    await withForegroundProviderFixture({ configFileAgent: true }, async fixture => {
      const expected = { approvalProfileId: 'profile:review', initialToolCalls: 'hidden',
        codingPromptBehaviorOverrides: { responseOptions: 'disabled' },
        capabilitySelection: { skills: { forceIncludeSkillIds: ['review-checklist'] } },
      };
      fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
        definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: 'profile-1', name: 'Review',
          createdAt: 1, updatedAt: 1, startsAs: { kind: 'role', roleId: 'builder' },
          toolCalls: expected.initialToolCalls, approvalProfileId: expected.approvalProfileId,
          codingPromptBehaviorOverrides: expected.codingPromptBehaviorOverrides,
          capabilitySelection: expected.capabilitySelection,
        } }, secretBindings: {},
      }), 1);
      const credentials = await readStoredCredentials();
      if (!credentials) throw new Error('Foreground fixture credentials unavailable');
      expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      const result = await fixture.prepare({ sessionBirth: {}, selection: undefined });
      try {
        expect(result).toMatchObject({ ok: true, prepared: {
          initialSessionRolesV1: { roleId: 'builder', sessionRoles: { builder: { roleId: 'builder' } } },
          startRecipe: { profileId: 'profile-1', ...expected },
        } });
      } finally {
        if (result.ok) await result.prepared.cleanup();
      }
    });
  });

  it.each(['invocation', 'preset'] as const)('refuses the %s foreground Provider at the gate before Agent bootstrap', async source => {
    await withForegroundProviderFixture({ providersFeatureEnabled: false }, async (fixture) => {
      const preferredModelSelection = fixture.request().selection;
      if (source === 'preset') {
        fixture.publishProfileRecord(ProfileRecordV1Schema.parse({ v: 1, id: 'profile-1', enabled: true,
          definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: 'profile-1', name: 'Profile',
            createdAt: 1, updatedAt: 1, preferredModelSelection } }, secretBindings: {},
        }), 1);
        const credentials = await readStoredCredentials();
        if (!credentials) throw new Error('Foreground fixture credentials unavailable');
        expect(await refreshActiveProfileCatalog({ credentials })).toMatchObject({ status: 'ready', source: 'destination' });
      }
      expect(await fixture.prepare(source === 'preset' ? { selection: undefined } : {})).toEqual({
        ok: false,
        error: createProviderErrorV1('provider_feature_disabled', { connectionId: fixture.connectionId, machineId: 'machine-1' }),
      });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(fixture.runtime.registry.activatedPluginIds.has(fixture.agentPluginId)).toBe(false);
    });
  });

  it('refuses an orphaned previous Provider binding before foreground Agent bootstrap', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const admitted = await fixture.prepare({
        selection: undefined,
        previousBinding: {
          v: 1, connectionId: fixture.connectionId, contributionKey: fixture.contributionKey, connectionRevision: 1,
          protocol: 'openai-responses', materialization: 'engineConfig', adapterBindingKey: 'gateway',
          compatibilityFingerprint: 'compatibility:v1:one', bindingSecurityFingerprint: 'binding-security:v1:one',
          displaySnapshot: { providerName: 'Gateway', connectionName: 'Gateway', connectionRole: 'default', connectionDisplayNameMode: 'automatic' },
        },
      });
      expect(admitted).toEqual({
        ok: false,
        error: createProviderErrorV1('provider_binding_changed', { connectionId: fixture.connectionId, machineId: 'machine-1' }),
      });
      expect(await fixture.bootstrapFiles()).toEqual([]);
      expect(fixture.runtime.registry.activatedPluginIds.has(fixture.agentPluginId)).toBe(false);
    });
  });

  it('claims the admitted Profile after unrelated Settings advance', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const admitted = await fixture.prepare({ selection: undefined });
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      await fixture.publishSettings({ version: 2 });
      await expect(admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-stale-profile', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      })).resolves.toMatchObject({ ok: true, environment: { PROFILE_SECRET: 'profile-plaintext' } });
      await admitted.prepared.cleanup();
    });
  });

  it.each([
    { providerSecretMode: 'plain' as const, requesterCustody: false },
    { providerSecretMode: 'e2ee' as const, requesterCustody: false },
    { providerSecretMode: 'e2ee' as const, requesterCustody: true },
  ])('claims the real Codex binding from a $providerSecretMode Saved Secret with requester custody $requesterCustody', async options => {
    await withForegroundProviderFixture(options, async (fixture) => {
      const admitted = await fixture.prepare();
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: options.requesterCustody ? 'session-1' : 'canonical-session-plaintext', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok, !claimed.ok ? JSON.stringify(claimed.error) : undefined).toBe(true);
      expect(claimed).toMatchObject({
        ok: true,
        environment: { PROFILE_SECRET: 'profile-plaintext', HAPPIER_CODEX_PROVIDER_API_KEY: 'provider-plaintext' },
        invocationContext: { cwd: fixture.directory, environment: {}, providerBindingActive: false },
        sensitiveEnvironmentVariableNames: expect.arrayContaining(['PROFILE_SECRET']),
        transcriptSecretValues: expect.arrayContaining(['provider-plaintext', 'Bearer provider-plaintext']),
      });
      if (!claimed.ok) throw new Error(claimed.error.code);
      const handoff = consumeProviderBindingLaunchHandoffFromEnvironments([{ ...claimed.environment }]);
      expect(handoff?.materialization.kind).toBe('engineConfig');
      expect(claimed.environment).not.toHaveProperty('HAPPIER_AGENT_RUNTIME_DAEMON_BRIDGE_TOKEN_FILE');
      expect(claimed.environment).not.toHaveProperty('HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE');
      expect(claimed.environment).not.toHaveProperty('HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE');
      expect(redactBugReportSensitiveText('value=profile-plaintext')).toBe('value=[REDACTED]');
      await admitted.prepared.cleanup();
      expect(redactBugReportSensitiveText('value=profile-plaintext')).toBe('value=profile-plaintext');
    });
  });

  it('admits the foreground Account once at entry and once when the canonical Session binds', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const observed: Array<string | undefined> = [];
      const admitted = await fixture.prepare({}, { isSessionAccountCurrent: async canonicalSessionId => {
        observed.push(canonicalSessionId);
        return true;
      } });
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      expect(observed).toEqual([undefined]);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-once', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok, !claimed.ok ? JSON.stringify(claimed.error) : undefined).toBe(true);
      expect(observed).toEqual([undefined, 'canonical-session-once']);
      await admitted.prepared.cleanup();
    });
  });

  it('marks the exact Profile-only launch context as having no active Provider binding', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const admitted = await fixture.prepare({ selection: undefined });
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-profile-only', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok, !claimed.ok ? JSON.stringify(claimed.error) : undefined).toBe(true);
      expect(claimed).toMatchObject({
        ok: true, invocationContext: { cwd: fixture.directory, environment: {}, providerBindingActive: false },
      });
      await admitted.prepared.cleanup();
    });
  });

  it('applies canonical Provider auth isolation before foreground Connected Account materialization', async () => {
    await withForegroundProviderFixture({}, async (fixture) => {
      const admitted = await fixture.prepare({
        profileId: undefined, accountSettingsScopeKey: undefined, accountSettingsVersion: undefined,
        connectedServices: { v: 1, bindingsByServiceId: {
          'openai-codex': { source: 'connected', selection: 'profile', profileId: 'must-be-suppressed' },
        } },
      });
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-provider-isolated', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok).toBe(true);
      if (!claimed.ok) throw new Error(claimed.error.code);
      expect(claimed.environment.HAPPIER_CODEX_PROVIDER_API_KEY).toBe('provider-plaintext');
      // The unsatisfied Connected Account reference would otherwise refuse;
      // actual Codex Provider requirements must suppress it before resolution.
      expect(consumeProviderBindingLaunchHandoffFromEnvironments([{ ...claimed.environment }])?.materialization.kind).toBe('engineConfig');
      await admitted.prepared.cleanup();
    });
  });

  it('relinquishes config-file cleanup to retained runner custody before ordinary generation cleanup', async () => {
    await withForegroundProviderFixture({ configFileAgent: true }, async (fixture) => {
      const admitted = await fixture.prepare();
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-retained', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok).toBe(true);
      if (!claimed.ok) throw new Error(claimed.error.code);
      const handoff = consumeProviderBindingLaunchHandoffFromEnvironments([{ ...claimed.environment }]);
      if (handoff?.materialization.kind !== 'configFile') throw new Error('Expected physical config-file Provider handoff');
      expect(claimed.environment.PROVIDER_KEY).toBe('provider-plaintext');
      expect(JSON.parse(await readFile(join(handoff.materialization.rootPath, 'provider.json'), 'utf8'))).toEqual({ endpoint: 'https://1.1.1.1/v1' });
      claimed.authority.transferCleanupOwnership();
      await admitted.prepared.cleanup();
      expect(await stat(handoff.materialization.rootPath)).toBeDefined();
      const retainedCleanup = createProviderBindingLaunchMaterializationCleanup({
        materialization: handoff.materialization, materializationBaseDir: join(configuration.happyHomeDir, 'providers', 'materialized'),
      });
      retainedCleanup?.();
      await expect(stat(handoff.materialization.rootPath)).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });

  it('finds the conversation of a new terminal Session again when its Provider is prepared for the Session itself', async () => {
    await withForegroundProviderFixture({ agentId: 'fx' }, async (fixture) => {
      const admitted = await fixture.prepare({ profileId: undefined });
      if (!admitted.ok) throw new Error(JSON.stringify(admitted.error));
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'session-named-at-claim', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      if (!claimed.ok) throw new Error(claimed.error.code);
      const started = consumeProviderBindingLaunchHandoffFromEnvironments([{ ...claimed.environment }]);
      if (started?.materialization.kind !== 'configFile') throw new Error('Expected a Provider kept in files');
      // The Agent writes its conversation into the home it was started with.
      await mkdir(join(started.materialization.rootPath, '.fx/sessions/first'), { recursive: true });
      await writeFile(join(started.materialization.rootPath, '.fx/sessions/first/events.jsonl'), 'first turn');
      await admitted.prepared.cleanup();
      const prepareAgain = () => composeProviderBindingMaterialization({
        materialization: { v: 1, kind: 'configFile', nativeHome: true, env: [], files: [{ relativePath: '.fx/settings.json', utf8: '{}' }] },
        materializationBaseDir: join(configuration.happyHomeDir, 'providers', 'materialized'), sessionId: 'session-named-at-claim',
        nativeHome: { descriptor: { providerId: 'fx', ...FX_STATE_SHARING }, sourceEnvironment: { HOME: fixture.home }, homeDir: fixture.home },
      });
      const again = await prepareAgain();
      if (again.launchMaterialization.kind !== 'configFile') throw new Error('Expected a Provider kept in files');
      const home = await realpath(again.launchMaterialization.rootPath);
      expect(await readFile(join(again.launchMaterialization.rootPath, '.fx/sessions/first/events.jsonl'), 'utf8')).toBe('first turn');
      again.cleanup?.();
      await expect(stat(again.launchMaterialization.rootPath)).rejects.toMatchObject({ code: 'ENOENT' });
      // The person can delete the home on the Storage page. The Session then starts with a new one.
      await rm(home, { recursive: true });
      (await prepareAgain()).cleanup?.();
    });
  });

  it('publishes exact retained-Agent source custody with managed-dependency retention', async () => {
    await withForegroundProviderFixture({ configFileAgent: true }, async (fixture) => {
      const admitted = await fixture.prepare({ selection: undefined });
      expect(admitted.ok, !admitted.ok ? JSON.stringify(admitted.error) : undefined).toBe(true);
      if (!admitted.ok) throw new Error(admitted.error.code);
      const claimed = await admitted.prepared.claim({
        canonicalSessionId: 'canonical-session-managed-retention', httpPort: 40123,
        foregroundSatisfiedProfileSecretRequirementNames: [],
      });
      expect(claimed.ok).toBe(true);
      if (!claimed.ok) throw new Error(claimed.error.code);
      if (!fixture.runtime.registry.readPluginSourceCustody) throw new Error('Expected admitted runtime source custody reader');
      const sourceCustody = fixture.runtime.registry.readPluginSourceCustody(fixture.agentPluginId);
      expect(sourceCustody?.kind).toBe('managed');
      if (sourceCustody?.kind !== 'managed') throw new Error('Physical authored Agent source is not managed');
      expect(claimed.authority.retainedAgent.sourceCustody).toEqual(sourceCustody);
      expect(claimed.authority.runner.pid).toBe(fixture.foregroundPid);
      expect(claimed.authority.runnerManagedDependencyRetentionV1).toEqual({
        v: 1, sourceCustodies: [], qualifiedDependencyIds: [], sourceCandidates: [],
      });
      const { readAgentRuntimeDaemonServiceAuthority, readLiveRunnerAgentDaemonServiceAuthorityRetainedGenerationIds } =
        await import('./sessionBridgeAuthorization');
      const published = await readAgentRuntimeDaemonServiceAuthority({
        happyHomeDir: fixture.home, publicReleaseRing: configuration.publicReleaseRing,
        path: admitted.prepared.authorization.authorityFilePath, sessionId: 'canonical-session-managed-retention',
        runner: claimed.authority.runner, retainedAgent: claimed.authority.retainedAgent,
      });
      expect(published?.retainedAgent.sourceCustody).toEqual(sourceCustody);
      expect(await readLiveRunnerAgentDaemonServiceAuthorityRetainedGenerationIds({
        happyHomeDir: fixture.home, publicReleaseRing: configuration.publicReleaseRing,
      })).toContain(sourceCustody.immutableGenerationId);
      await admitted.prepared.cleanup();
      expect(await readLiveRunnerAgentDaemonServiceAuthorityRetainedGenerationIds({
        happyHomeDir: fixture.home, publicReleaseRing: configuration.publicReleaseRing,
      })).not.toContain(sourceCustody.immutableGenerationId);
    });
  });

  it.each([
    { model: 'same', confirmed: false }, { model: 'same', confirmed: true },
    { model: 'different', confirmed: false }, { model: 'different', confirmed: true },
  ] as const)('reconciles an admitted Provider metadata selection without another secret acquisition ($model model, confirmed $confirmed)', async ({ model, confirmed }) => {
    await withForegroundProviderFixture({}, async fixture => {
      const admitted = await fixture.prepare({ profileId: undefined });
      if (!admitted.ok) throw new Error(admitted.error.code);
      try {
        const claimed = await admitted.prepared.claim({ canonicalSessionId: 'session-1', httpPort: 40123,
          foregroundSatisfiedProfileSecretRequirementNames: [] });
        if (!claimed.ok) throw new Error(claimed.error.code);
        const handoff = consumeProviderBindingLaunchHandoffFromEnvironments([{ ...claimed.environment }]);
        if (!handoff?.sessionBindingMetadata.runtimeBindingBasis) throw new Error('Expected an admitted Provider binding');
        const metadata = handoff.sessionBindingMetadata;
        const basis = metadata.runtimeBindingBasis!;
        const selection = ProviderBoundModelRefSchema.parse({ agentTargetKey: basis.agentTargetKey,
          providerConnectionId: metadata.connectionId, modelId: metadata.model.id });
        const baseAuthority = await createTestAuthority({ happyHomeDir: fixture.home, runner: {
          pid: 1234, processStartTimeMs: 1_717_171_717_000,
          processCommandHash: 'a'.repeat(64), snapshotIdentity: 'snapshot:runner-a',
        } });
        const authority = { ...baseAuthority, retainedAgent: createAgentSessionRunnerFactoryBinding({
          ...baseAuthority.retainedAgent, pluginId: 'happier.agent.codex', agentId: 'codex', localAgentId: 'codex',
        }) };
        // The daemon HTTP boundary refuses fresh acquisition; the claimed binding,
        // coordinator, authorizer, authority reader and response decoder stay real.
        const requests: string[] = [];
        const server = createServer((request, response) => {
          requests.push(request.url ?? '');
          request.resume();
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ ok: false,
            error: { code: 'provider_secret_missing', message: 'provider_secret_missing' } }));
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a daemon HTTP fixture port');
        await publishAgentRuntimeDaemonServiceAuthority({ ...authority, httpPort: address.port, capability: 'A'.repeat(43) });
        const initialTarget: AuthorizedSessionModelTransitionTarget = {
          selection, policy: 'live', sessionBindingMetadata: metadata, runtimeBindingBasis: basis,
          providerBinding: projectAgentSessionProviderBindingV1({ metadata, materialization: handoff.materialization }),
          revalidateBeforeEffect: async () => true,
        };
        let coordinator: ReturnType<typeof createSessionModelTransitionCoordinator> | undefined;
        const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
          agentId: 'codex', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
          readActiveTarget: () => coordinator?.readActiveTarget() ?? initialTarget,
          authorizeProviderTarget: (input, signal) => authorizeCurrentAgentRuntimeDaemonModelTransition({
            authority, requestId: 'metadata-reconciliation', selection: input.selection, signal, timeoutMs: null }),
        });
        const effects: string[] = [];
        coordinator = createSessionModelTransitionCoordinator({ runId: 'run-1', agentTargetKey: selection.agentTargetKey,
          initialActiveTarget: initialTarget, initialActiveTargetConfirmed: confirmed,
          readModelSelectionIntent: () => null, isCurrentRun: () => true, checkCurrentPublisherAuthority: async () => true,
          authorize, publishIntent: async () => { effects.push('intent'); return { accepted: true, updatedAt: 1 }; },
          applyRuntime: async () => { effects.push('runtime'); return { status: 'applied' }; },
          publishActive: async () => { effects.push('active'); }, revokeActiveSelectionProof: async () => {},
          fencePromptAdmission: async () => {}, clearPromptAdmission: async () => {},
          transferPromptAdmission: async (_epoch, input) => { await input.dispatch(); return { status: 'dispatched', value: undefined }; },
        });
        try {
          const requested = model === 'same' ? selection : { ...selection, modelId: 'different-model' };
          const result = await coordinator.submit(requested, { source: 'metadata', reuseInitialAdmission: true });
          expect(result).toMatchObject(model === 'same'
            ? { ok: true, status: confirmed ? 'already_active' : 'armed', activeSelection: selection }
            : { ok: false, reason: 'provider_secret_missing' });
          expect(requests).toHaveLength(model === 'same' ? 0 : 1);
          expect(effects).toEqual([]);
          expect(coordinator.readActiveTarget()).toEqual(initialTarget);
          expect(await coordinator.readAppliedTarget()).toEqual(confirmed
            ? { status: 'applied', target: initialTarget }
            : { status: 'unavailable', reason: 'runtime_model_unconfirmed' });
        } finally {
          await coordinator.dispose();
          await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        }
      } finally { await admitted.prepared.cleanup(); }
    });
  });
});
