import { projectTeamCredentialLaunchReadinessRefusal } from '@/session/services/sessionTeamCredentialReadiness';
import { PluginConnectedAccountAuthenticationV2Schema } from '@happier-dev/protocol';
import { plainShare, plainShareAdmission, recordedShareAdmission, shareEntry } from '@/providers/broker/teamCredentialShareAdmission.testkit';
import { createAccountEncryptionCurrentnessRequestFixture } from '@/testkit/backends/sessionFixtures';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { accountSettingsParse } from '@happier-dev/protocol';
import {
  ExternalActionExecutionAuthorizationV1Schema, EXTERNAL_ACTION_EFFECT_ACTION_HEADER,
  EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER, EXTERNAL_ACTION_RESOLVED_TARGET_HEADER,
} from '@happier-dev/protocol/actions/externalActionApi';
import {
  computeExternalActionRequestEnvelopeDigestV1, decodeExternalActionHttpBodyV1, encodeExternalActionResolvedTargetV1,
  verifyExternalActionMachineRequestV1,
} from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { projectRuntimeIssueForServer } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';
import { createCliActionExecutor } from '@/session/actions/createCliActionExecutor';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { createServer } from 'node:http';
import { connect, createServer as createTcpServer } from 'node:net';
import type { ConnectedServiceAuthGroupMemberStateV1, SessionTurnMutationV1 } from '@happier-dev/protocol';
import { createSessionTurnLifecycle } from '@/agent/runtime/session/turn/lifecycle';
import { buildConnectedServiceAuthGroupObservedFailureMemberState } from '@/daemon/connectedServices/accountGroups/runtimeState/buildConnectedServiceAuthGroupObservedFailureMemberState';
import { createBorrowedPoolWorkerApplication } from './borrowedPoolWorkerApplication';
import { createSessionBrokerApplicationEvidence } from './sessionBrokerApplicationEvidence';
import { CONNECTED_ACCOUNT_EXHAUSTED_HEADER } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import { ConnectedAccountSourceReconnectRequiredError } from '@/daemon/connectedServices/purposeBindings/sourceHealth';
import { once } from 'node:events';
import axios, { AxiosError } from 'axios';
import tweetnacl from 'tweetnacl';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  IROH_MACHINE_ADMISSION_PATH,
  IROH_MACHINE_APPLICATION_CAPABILITY_HEADER,
  IROH_MACHINE_APPLICATION_PORT_HEADER,
  IROH_MACHINE_REMOTE_ENDPOINT_HEADER,
  MACHINE_HTTP_LOCAL_CAPABILITY_HEADER,
} from '@happier-dev/iroh-native/node';
import {
  createProviderBrokerRouteGrantSigningInputV1,
  encodeProviderBrokerAuthorityV1,
  type SignedProviderBrokerRouteGrantV1,
} from '@happier-dev/protocol';
import { createPeerMediationLoopbackApp } from '@/daemon/peer/mediation/loopback/server';
import { createProviderBrokerRouteGrantSigningInputV2, GITHUB_BROKER_WATCHER_V1, type SignedProviderBrokerActionRouteGrantV3,
  type IrohProviderBrokerHandshake, type SignedProviderBrokerModelRouteGrantV1, type SignedProviderBrokerRouteGrantV2,
  type SignedProviderBrokerWatcherRouteGrantV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { AccountSettingsSchema, DEFAULT_PROVIDER_SETTINGS_V1, ProviderConnectionIdSchema,
  ProviderContributionV1Schema, ProviderSettingsV1Schema, splitProviderSettingsV1 } from '@happier-dev/protocol';
import { createProviderManagedRuntimeBindingFingerprintV1 } from '@happier-dev/protocol/providers/contributions';
import { DaemonProviderModelProjectionRequestV1Schema, DaemonProviderModelProjectionResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { startDaemonProviderBrokerRuntimeWithCustody } from './startDaemonProviderBrokerRuntimeWithCustody';
import { PROVIDER_BROKER_PRIVATE_CLOSE_PATH, PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH,
  PROVIDER_BROKER_MODEL_ID_HEADER, PROVIDER_BROKER_ENDPOINT_PATH_HEADER } from './providerBrokerPrivateProtocol';
import { createBrokerProviderRegistry, requestThroughApplicationTarget as requestThroughBrokerApplication } from './providerBroker.testkit';
import { createTeamCredentialQuotaReader } from './teamCredentialQuotaClient';
import { deriveBoxPublicKeyFromEd25519PublicKey, sealBoxBundle } from '@happier-dev/protocol/crypto/boxBundle';
import { createTeamCredentialQuotaContributionReader } from './teamCredentialQuotaRead';
import { createProviderBrokerMachineCarrierTunnelOpen } from '@/daemon/peer/iroh/providerBrokerMachineCarrierTunnelOpen';
import { createProviderBrokerQuotaRouteGrantSigningInputV4, PROVIDER_BROKER_QUOTA_ROUTE_AUDIENCE_V4,
  PROVIDER_BROKER_OPEN_HTTP_PATH_V1, PROVIDER_BROKER_QUOTA_FRESHNESS_HEADER, ProviderBrokerQuotaOpenRequestV4Schema,
  type SignedProviderBrokerQuotaRouteGrantV4 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { buildProviderAccountUsageRecordId, ProviderAccountUsageSnapshotV1Schema } from '@happier-dev/protocol/connect/account-usage-primitives';
import { sealProviderAccountUsageSnapshot } from '@happier-dev/protocol/connect/accountUsage';
import { resolveTeamCredentialBrokerRequestPolicy } from './requestPolicySnapshot';
import { createProviderErrorV1, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import {
  computeTeamCredentialSourceMemberKeyV1,
  TEAM_CREDENTIAL_EXTERNAL_PROVIDER_APPLICATION_HTTP_PATH_V1,
  type TeamCredentialResourceSummaryV1,
} from '@happier-dev/protocol/teams';

import type { ManagedProviderEndpointHttpAccess } from '@/plugins/runtime/invocation/services/managedServicesAdapter';
import { projectConnectedAccountCatalog, projectCurrentConnectedAccountSourceCatalogs, readConnectedAccountModelCatalog } from '@/providers/modelManagement/connectedAccountCatalog';
import type { ProviderSourceModelCatalogRequest, ProviderSourceModelCatalogResult } from '@/providers/modelManagement/sourceCatalog';
import { projectProviderModelSourceStateV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import { logger } from '@/ui/logger';
import type { ManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { createManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { createManagedServicesOwner } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { createManagedServiceProcessSupervisorHost } from '@/plugins/runtime/invocation/services/managedProcessSupervisor';
import { createAccountConnectionBrokerSourceOpen, retireAccountConnectionBrokerSource } from './accountConnectionSource';
import { resolveProviderConnectionForMachine } from '@/providers/registry';
import { projectProviderBrokerApplication } from './applicationProjection';
import { refreshActiveProviderConnectionsCatalog } from '@/providers/settings/hydrate';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { getActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import {
  createConnectedServicesBrokerSourceMemberSelect,
  createConnectedServicesBrokerSourceOpen,
} from './connectedServicesSource';
import { createConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { createPurposeTargetResolver } from '@/daemon/connectedServices/purposeBindings/resolveTarget';
import { QualifiedConnectedAccountGroupV4Schema, QualifiedConnectedAccountProfileV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { createTeamCredentialBrokerWatcherRead } from './teamCredentialBrokerWatcherRead';
import { createTeamCredentialShareAdmission, pickSharedPoolAccount, TeamCredentialShareRefusedError, type TeamCredentialShareAdmission } from './teamCredentialShareAdmission';
import { projectTeamCredentialCatalogModels } from '../../../../server/sources/app/teams/credentials/catalogModels';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { TeamCredentialResourceCatalogEntryV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { projectTeamCredentialShareSourceV1 } from '@happier-dev/protocol/teams/credentials/shareRecordV1';
import {
  createTeamCredentialBrokerSourceOwner,
  type TeamCredentialBrokerOperation,
  type TeamCredentialBrokerSourceOwner,
} from './teamCredentialBrokerSourceOwner';
import {
  createPrivateProviderBrokerStreamLifetime,
  revalidateExternalProviderBrokerAuthorization,
  resolveRunnerCredentialSelectionCurrentness,
  startDaemonProviderBrokerRuntime,
} from './daemonProviderBrokerRuntime';

const predecessorUsageWritePolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null });

const authority = {
  payload: {
    v: 1 as const,
    grantId: 'grant-1',
    aud: 'happier-provider-broker-route-v1' as const,
    issuedAt: 100,
    expiresAt: 200,
    teamId: 'team-1',
    resourceId: 'resource-1',
    sourceRevision: 'source-revision-7',
    brokerPlacementFingerprint: 'c'.repeat(64),
    initiatorTokenEpoch: 0,
    initiator: { accountId: 'worker-account', machineId: 'worker-machine', endpointId: 'a'.repeat(64) },
    target: { custodianAccountId: 'custodian-account', machineId: 'broker-machine', endpointId: 'b'.repeat(64) },
    consumer: { kind: 'session' as const, sessionId: 'session-1' },
    application: {
      agentTargetKey: 'codex',
      implementationIdentity: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' },
      endpointTemplateId: 'cliproxyapi-openai-responses',
      protocol: 'openai-responses' as const,
    },
  },
  signature: { alg: 'Ed25519' as const, keyId: 'home', valueBase64Url: 'A'.repeat(86) },
};

const source = {
  v: 1 as const,
  kind: 'connected_account' as const,
  target: {
    kind: 'account' as const,
    account: {
      service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
      accountId: 'source-account',
    },
  },
  credentialIncarnation: 'credential-row-1',
};

/** A Connected Pool over the same Connected Service as `source`. */
const connectedPoolSource = {
  v: 1 as const,
  kind: 'connected_pool' as const,
  target: { kind: 'group' as const, service: source.target.account.service, groupId: 'pool-1' },
  poolIncarnation: 'pool-incarnation-1',
};

type PoolFixture = Readonly<{ active: string; incarnation?: string; borrowed?: string; strategy?: 'priority' | 'manual';
  members: Readonly<Record<string, Readonly<{ status?: 'connected' | 'needs_reauth'; usedUp?: boolean; resetAtMs?: number; enabled?: boolean; state?: ConnectedServiceAuthGroupMemberStateV1 }>>> }>;

const tokenAuthentication = PluginConnectedAccountAuthenticationV2Schema.parse({ defaultModeId: 'token', modes: [{
  id: 'token', kind: 'manual', outcomeReconciliation: 'none',
  fields: [{ id: 'token', title: 'Token', secret: true, schema: { type: 'string' } }],
}] });

/** The real pool resolver over a pool and its accounts as the owner's Home stores them. */
const resolvePoolFixture = (readPool: () => PoolFixture, leaveSignedOutAccount?: () => Promise<void>) => createPurposeTargetResolver({ available: true,
  leaveSignedOutAccount,
  resolveService: async service => ({ service, authentication: tokenAuthentication }),
  listAccounts: async service => Object.entries(readPool().members).map(([accountId, member]) =>
    QualifiedConnectedAccountProfileV4Schema.parse({ ref: { service, accountId }, status: member.status ?? 'connected',
      authenticationModeId: 'token', revisionSemantics: 'revisioned', credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
      configurationReady: true, configurationRevision: null, kind: 'token', expiresAt: null, scopes: [], providerIdentity: { accountId } })),
  readGroup: async ({ service, groupId }) => {
    const pool = readPool();
    return QualifiedConnectedAccountGroupV4Schema.parse({ v: 1, ref: { service, groupId }, incarnation: pool.incarnation ?? connectedPoolSource.poolIncarnation,
      displayName: 'Pool', policy: { v: 2, strategy: pool.strategy ?? 'priority' },
      activeConnectedAccountId: pool.borrowed ? null : pool.active, activeTeamCredentialMemberKey: pool.borrowed, generation: 1,
      runtimeStateRevision: 0, state: {}, createdAt: 0, updatedAt: 0,
      members: Object.entries(pool.members).map(([connectedAccountId, member], priority) => ({ v: 1, connectedAccountId, priority,
        enabled: member.enabled ?? true, state: member.state ?? (member.usedUp ? { quotaExhaustedUntilMs: Date.now() + 3_600_000,
          ...(member.resetAtMs === undefined ? {} : { providerResetsAtMs: member.resetAtMs, lastFailureKind: 'usage_limit' }) } : {}), createdAt: 0, updatedAt: 0 })) });
  },
});

const gpt5 = { id: 'gpt-5', name: 'GPT-5' };
const gpt5Catalog: Extract<ProviderSourceModelCatalogResult, { status: 'success' }>['catalogs'][number] = {
  application: authority.payload.application, sourceRevision: authority.payload.sourceRevision,
  rows: [{ application: authority.payload.application, descriptor: gpt5, sources: { probe: true, manual: false, static: false },
    confidence: 'probe', compatibility: { ...projectProviderModelSourceStateV1({ endpoint: {
      id: authority.payload.application.endpointTemplateId, protocol: 'openai-responses', capabilities: {
        streaming: 'supported', toolRoundTrips: 'supported', statefulResponses: 'unknown', reasoningControls: 'unknown' } } }, gpt5), confirmed: false },
    endpointHealth: 'not_checked', catalog: { stale: false }, loadState: 'unknown', visibility: 'visible' }],
};

const closeTasks: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closeTasks.splice(0).map((close) => close()));
  resetActiveAccountSettingsSnapshotForTests();
});

it.each([{ region: 'eu', admitted: true }, { region: 'other', admitted: false }])('executes a finite declared Action through its signed private carrier and requester identity ($region)', async ({ region, admitted }) => {
  const { createCanonicalJsonSigningInput } = await import('@happier-dev/protocol/crypto/canonicalJson');
  const key = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(47));
  const payload = { v: 3 as const, grantId: 'finite-grant', aud: 'happier-provider-broker-action-v3' as const,
    issuedAt: 100, expiresAt: 200, teamId: 'team-1', resourceId: 'resource-1', source,
    consumer: { kind: 'action_operation' as const, operationId: 'request-1', actionId: 'example.cloud/actions/options',
      pluginVersion: '1.0.0', purpose: { consumer: { pluginId: 'example.cloud', localId: 'options' }, purpose: 'cloud-api' } },
    inputDigest: computeActionInputApprovalDigestV1('example.cloud/actions/options', { region: 'eu' }),
    declaration: { version: '1.0.0', manifestDigestSha256: `sha256:${'a'.repeat(64)}` as const },
    initiator: authority.payload.initiator, target: authority.payload.target };
  const finiteAuthority = { payload, signature: { alg: 'Ed25519' as const, keyId: 'finite-home',
    valueBase64Url: Buffer.from(tweetnacl.sign.detached(Buffer.from(createCanonicalJsonSigningInput(payload)), key.secretKey)).toString('base64url') } };
  const executed: Array<{ requester: string; input: unknown }> = [];
  const share = shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source });
  const shareAdmission = recordedShareAdmission([share]);
  const input = {
    shareAdmission,
    machineId: 'broker-machine', resolveTrustRoots: () => [{ keyId: 'finite-home', publicKey: Buffer.from(key.publicKey).toString('base64url'), expiresAt: null }], nowMs: () => 150,
    resolveRequestPolicy: async () => { throw new Error('finite Actions do not enter inference'); },
    admitRequest: async () => { throw new Error('finite Actions do not enter inference'); },
    authorizeModelCatalog: async () => { throw new Error('finite Actions do not enter inference'); },
    sourceOwner: createTeamCredentialBrokerSourceOwner({ machineId: 'broker-machine', custody: { retire: async () => true },
      selectConnectedServicesSourceMember: async () => null, openConnectedServicesSource: async () => null, openProviderConnectionSource: async () => null }),
    createRequestId: () => 'unused',
    actionOperations: { admit: async () => ({ ok: true as const }), execute: async (request: { authority: SignedProviderBrokerActionRouteGrantV3; input: unknown; signal: AbortSignal }) => {
      request.signal.throwIfAborted();
      executed.push({ requester: request.authority.payload.initiator.accountId, input: request.input });
      return { ok: true as const, result: { options: ['small'] } };
    } },
  };
  const runtime = await startDaemonProviderBrokerRuntime(input);
  closeTasks.push(runtime.close);
  const handshake = { v: 3, kind: 'provider_broker', authority: finiteAuthority } as const;
  const open = startBrokerAdmission(runtime, 150, handshake, input.resolveTrustRoots);
  const verifySignature = vi.spyOn(tweetnacl.sign.detached, 'verify');
  const target = await (async () => {
    try {
      const opened = await open();
      expect(opened.statusCode).toBe(204);
      const verifiesPerOpen = verifySignature.mock.calls.length;
      const signedByDifferentKey = { ...finiteAuthority, signature: { ...finiteAuthority.signature,
        valueBase64Url: Buffer.from(tweetnacl.sign.detached(Buffer.from(createCanonicalJsonSigningInput(payload)), homeKey.secretKey)).toString('base64url'),
      } };
      const forged = startBrokerAdmission(runtime, 150, { ...handshake, authority: signedByDifferentKey }, input.resolveTrustRoots);
      expect((await forged()).statusCode).toBe(403);
      expect(verifiesPerOpen).toBe(1);
      return opened;
    } finally {
      verifySignature.mockRestore();
    }
  })();
  const body = JSON.stringify({ input: { region } });
  const response = await new Promise<string>((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: target.port });
    const chunks: Buffer[] = [];
    socket.once('connect', () => {
      socket.write(target.localCapability, 'ascii');
      socket.write(['POST /v1/_happier/provider-broker/action HTTP/1.1', 'Host: 127.0.0.1',
        'Connection: keep-alive', 'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`, '', body].join('\r\n'));
      socket.write(['POST /v1/_happier/provider-broker/action HTTP/1.1', 'Host: 127.0.0.1',
        'Connection: close', 'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`, '', body].join('\r\n'));
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk)); socket.once('error', reject);
    socket.once('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
  expect(response).toContain('403 Forbidden');
  if (admitted) {
    expect(response).toContain('200 OK');
    expect(response).toContain('"execution":{"ok":true,"result":{"options":["small"]}}');
    expect(executed).toEqual([{ requester: 'worker-account', input: { region: 'eu' } }]);
    // An admitted Action whose owner has no record of the share.
    shareAdmission.replace([]);
    const refused = await rawRequestThroughApplicationTarget({ ...(await open()), method: 'POST',
      path: '/v1/_happier/provider-broker/action', headers: { 'content-type': 'application/json' }, body });
    expect(refused).toContain('share_again_required');
    expect(executed).toHaveLength(1);
  } else {
    expect(response).not.toContain('200 OK');
    expect(executed).toEqual([]);
  }
});

it('projects sealed PAU through a signed quota carrier for the actual recipient Action and combines Plain windows', async () => {
  const key = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(48));
  const custodianInstallation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(93));
  const roots = [{ keyId: 'quota-home', publicKey: Buffer.from(key.publicKey).toString('base64url'), expiresAt: null }];
  const sealedSources = Buffer.from(sealBoxBundle({ plaintext: Buffer.from(JSON.stringify([{ teamId: 'team-1', resourceId: 'resource-1', source }])),
    recipientPublicKey: deriveBoxPublicKeyFromEd25519PublicKey(custodianInstallation.publicKey),
    randomBytes: length => new Uint8Array(length).fill(13),
  })).toString('base64');
  const payload = { v: 4, grantId: 'quota-grant', aud: PROVIDER_BROKER_QUOTA_ROUTE_AUDIENCE_V4,
    issuedAt: 100, expiresAt: 200, teamId: 'team-1', resourceId: 'resource-1',
    sealedAdmission: Buffer.from('opaque Home admission witness').toString('base64'),
    consumer: { kind: 'quota_read', sessionId: 'actual-recipient-session' }, initiator: authority.payload.initiator, target: authority.payload.target,
  } satisfies SignedProviderBrokerQuotaRouteGrantV4['payload'];
  const signed = { payload, signature: { alg: 'Ed25519', keyId: 'quota-home', valueBase64Url: Buffer.from(tweetnacl.sign.detached(
    Buffer.from(createProviderBrokerQuotaRouteGrantSigningInputV4(payload)), key.secretKey)).toString('base64url'),
  } } satisfies SignedProviderBrokerQuotaRouteGrantV4;
  const usageSource = { ref: source.target.account, bindingKind: 'account' as const };
  const recordKey = { providerId: 'test', accountSubjectId: 'private-provider-account', subjectKind: 'account' as const, quotaScope: 'account' as const };
  const snapshot = ProviderAccountUsageSnapshotV1Schema.parse({ v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey,
    providerId: recordKey.providerId, accountSubject: { kind: 'providerSubject', id: recordKey.accountSubjectId },
    observedAtMs: 125, fetchedAtMs: 125, staleAfterMs: 1000, source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data',
    meters: [{ meterId: 'weekly', label: 'Weekly', used: 82.75, limit: 100, remainingPct: 17.25, utilizationPct: 82.75,
      unit: 'requests', resetsAt: 1_000, windowDurationMs: 1_000, status: 'ok', details: {} }],
  });
  const encryption = { type: 'legacy' as const, secret: new Uint8Array(32).fill(6) };
  const sealed = sealProviderAccountUsageSnapshot({ writePolicy: predecessorUsageWritePolicy, material: encryption, snapshot, randomBytes: length => new Uint8Array(length).fill(4) });
  const currentnessRequest = createAccountEncryptionCurrentnessRequestFixture({ token: 'fixture-custodian', encryption });
  let quotaVisible = true;
  const http = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
    expect(config?.headers).toMatchObject({ Authorization: 'Bearer fixture-custodian' });
    const path = new URL(String(url));
    if (path.pathname === '/v1/account/encryption/currentness') return await currentnessRequest();
    if (path.pathname.endsWith('/sources/resolve')) {
      if (path.searchParams.get('expectedCredentialIncarnation') !== source.credentialIncarnation) return { status: 404, data: {} };
      return { status: 200, data: { source: usageSource, recordId: snapshot.recordId,
        providerAccountId: recordKey.accountSubjectId, fetchedAt: 125, staleAfterMs: 1000 } };
    }
    if (!path.pathname.endsWith('/record')) throw new Error('Unexpected PAU HTTP request');
    // Withdraw while the already admitted request is fetching its quota.
    quotaVisible = false;
    return { status: 200, data: { content: { t: 'encrypted', c: sealed.ciphertext },
      metadata: { fetchedAt: 125, staleAfterMs: 1000, status: 'ok' }, sources: [usageSource],
    } };
  });
  onTestFinished(() => http.mockRestore());
  const inference = async () => { throw new Error('Quota must never open inference'); };
  const runtime = await startDaemonProviderBrokerRuntime({ shareAdmission: plainShareAdmission(), machineId: payload.target.machineId, resolveTrustRoots: () => roots, nowMs: () => 150,
    resolveRequestPolicy: inference, admitRequest: inference, authorizeModelCatalog: inference,
    sourceOwner: createTeamCredentialBrokerSourceOwner({ machineId: payload.target.machineId, custody: { retire: async () => true },
      selectConnectedServicesSourceMember: async () => null, openConnectedServicesSource: async () => null, openProviderConnectionSource: async () => null }),
    quotaRead: createTeamCredentialQuotaContributionReader({ credentials: { token: 'fixture-custodian', encryption },
      admit: async presented => {
        expect(presented).toEqual(signed);
        return quotaVisible ? { ok: true, sealedSources } : { ok: false, reasonCode: 'quota_hidden' };
      },
      shareAdmission: recordedShareAdmission([shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source })]),
      readInstallationPrivateKey: () => custodianInstallation.secretKey,
      now: () => 150 }),
    createRequestId: () => 'unused',
  });
  closeTasks.push(runtime.close);
  const acceptor = createPeerMediationLoopbackApp({ nowMs: () => 150,
    expected: { accountId: payload.target.custodianAccountId, machineId: payload.target.machineId,
      flowKind: 'machine_rpc', routeKind: 'loopback_direct', endpointFingerprint: payload.target.endpointId },
    trustRoots: roots, irohMachineAdmission: { localEndpointId: payload.target.endpointId, role: 'acceptor', allowedFlows: [],
      resolveApplicationTarget: () => null, resolveProviderBrokerApplicationTarget: runtime.resolveProviderBrokerApplicationTarget,
    },
  });
  closeTasks.push(() => acceptor.close());
  let application: { port: number; localCapability: string } | undefined;
  const openTunnel = createProviderBrokerMachineCarrierTunnelOpen({ accountId: payload.initiator.accountId,
    localMachineId: payload.initiator.machineId, nowMs: () => 150, resolveTrustRoots: () => roots,
    // Replace native transport only. Its admission crosses the real HTTP verifier below.
    runtime: { endpoint: { endpointId: payload.initiator.endpointId }, openHttpTunnel: async request => {
      const admission = await acceptor.inject({ method: 'POST', url: IROH_MACHINE_ADMISSION_PATH,
        headers: { [IROH_MACHINE_REMOTE_ENDPOINT_HEADER]: payload.initiator.endpointId },
        payload: await request.handshakeProvider?.() ?? request.handshake,
      });
      expect(admission.statusCode).toBe(204);
      application = { port: Number(admission.headers[IROH_MACHINE_APPLICATION_PORT_HEADER.toLowerCase()]),
        localCapability: String(admission.headers[IROH_MACHINE_APPLICATION_CAPABILITY_HEADER.toLowerCase()]) };
      return { localPort: 43_102, localCapability: 'e'.repeat(64), remoteEndpointId: payload.target.endpointId,
        observedPath: 'direct', close: async () => undefined };
    } },
  });
  const host = { initiatorMachineId: payload.initiator.machineId, openTunnel,
    openBroker: async () => ({ ok: true as const, routes: [{ authority: signed, target: {
      endpoint: { endpointId: payload.target.endpointId }, endpointId: payload.target.endpointId,
      brokerMachineId: payload.target.machineId, custodianAccountId: payload.target.custodianAccountId, endpointRevision: 1,
    } }], plainWindows: [{ meterId: 'weekly', label: 'Weekly', windowDurationMs: 1_000, remainingPct: 80,
      resetsAt: 1_500, observations: 2 }] }),
    fetchImpl: (async (input, init) => {
      if (!application) throw new Error('Expected authenticated quota application');
      expect(new Headers(init?.headers).get(MACHINE_HTTP_LOCAL_CAPABILITY_HEADER)).toBe('e'.repeat(64));
      expect(init?.body).toBeUndefined();
      const freshnessRequested = new Headers(init?.headers).get(PROVIDER_BROKER_QUOTA_FRESHNESS_HEADER);
      const wire = await requestThroughBrokerApplication({ ...application, path: new URL(String(input)).pathname, body: '{}',
        ...(freshnessRequested ? { headers: { [PROVIDER_BROKER_QUOTA_FRESHNESS_HEADER]: freshnessRequested } } : {}) });
      const [head, body] = wire.split('\r\n\r\n');
      const freshness = head?.split('\r\n').find(line => line.toLowerCase().startsWith(`${PROVIDER_BROKER_QUOTA_FRESHNESS_HEADER}:`))
        ?.split(':', 2)[1]?.trim();
      return new Response(body, { status: Number(wire.split(' ')[1]),
        ...(freshness ? { headers: { [PROVIDER_BROKER_QUOTA_FRESHNESS_HEADER]: freshness } } : {}) });
    }) as typeof fetch,
  };
  const homeId = 'quota-action-home';
  const actionId = 'connectedServices.quota.get';
  const sessionId = payload.consumer.sessionId;
  const caller = { kind: 'session' as const, sessionId, starterDepth: 0, turnDepth: 0 };
  const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(58));
  const installationId = 'recipient-host-installation';
  const actionInput = { teamCredential: { resourceId: payload.resourceId } };
  const target = { kind: 'machine' as const, machineId: payload.initiator.machineId };
  const envelope = { v: 1 as const, target, requestId: 'recipient-session-quota', input: actionInput };
  const installedAccountId = 'action-machine-custodian';
  const installed = {
    token: `e30.${Buffer.from(JSON.stringify({ sub: installedAccountId, tokenEpoch: 0,
      provenance: { v: 1, kind: 'account', authority: 'present_user' } })).toString('base64url')}.fixture`,
    encryption: null,
  };
  const authorization = retainVerifiedExternalActionRequester({
    authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-admitted-recipient',
      binding: { accountId: payload.initiator.accountId, custodianAccountId: installedAccountId,
        authentication: { kind: 'account', tokenEpoch: 0 }, accountEncryptionMode: 'e2ee',
        serverIdentityId: homeId, machineId: payload.initiator.machineId, installationId, admittedMachineRole: 'use',
        actionId, requestId: envelope.requestId, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target,
        teamCredentialResourceId: actionInput.teamCredential.resourceId,
        sessionActionOrigin: { v: 1, caller, sourceTurnId: 'current-recipient-turn', callerPermissionMode: 'default', requestId: envelope.requestId },
        sessionActionSource: { machineId: payload.initiator.machineId, installationId },
      },
    }),
    isCurrent: async () => true,
  });
  const adapter = axios.defaults.adapter;
  const nativeFetch = globalThis.fetch;
  onTestFinished(() => { axios.defaults.adapter = adapter; vi.unstubAllGlobals(); });
  vi.stubGlobal('fetch', ((request, init) => new URL(request instanceof Request ? request.url : String(request)).port === '43102'
    ? host.fetchImpl(request, init) : nativeFetch(request, init)) satisfies typeof fetch);
  let denied = false;
  const observed: string[] = [];
  const boundaryErrors: string[] = [];
  axios.defaults.adapter = async config => {
    try {
      const path = new URL(String(config.url)).pathname;
      expect(path).toBe(PROVIDER_BROKER_OPEN_HTTP_PATH_V1);
      const frame = decodeExternalActionHttpBodyV1(JSON.parse(String(config.data)));
      if (!frame) throw new Error('Expected framed signed quota Action');
      const body = ProviderBrokerQuotaOpenRequestV4Schema.parse(frame.body);
      expect(body).toEqual({ v: 4, resourceId: payload.resourceId, initiatorMachineId: payload.initiator.machineId,
        consumer: { kind: 'quota_read', sessionId } });
      expect(config.headers.get('authorization')).toBeUndefined();
      expect(frame.headers[EXTERNAL_ACTION_EFFECT_ACTION_HEADER]).toBe(actionId);
      expect(frame.headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]).toBe(authorization.token);
      expect(frame.headers[EXTERNAL_ACTION_RESOLVED_TARGET_HEADER]).toBe(encodeExternalActionResolvedTargetV1(target));
      expect(verifyExternalActionMachineRequestV1({ authorizationToken: authorization.token, effectActionId: actionId, target,
        installationId, requestId: envelope.requestId, method: 'POST', path, body, publicKey: installation.publicKey,
        signature: frame.headers[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER] ?? '' })).toBe(true);
      observed.push(body.consumer.sessionId!);
      return { status: 200, statusText: 'OK', headers: {}, config,
        data: denied ? { ok: false, reasonCode: 'access_removed' } : await host.openBroker() };
    } catch (error) {
      boundaryErrors.push(String(error));
      throw error;
    }
  };
  const executor = createCliActionExecutor({ token: installed.token, credentials: installed, sessionId, mode: 'plain', ctx: null,
    serverId: homeId, serverIdentityId: homeId, serverHttpBaseUrl: 'https://quota-action.test',
    runtimeActionMachineId: payload.initiator.machineId, externalActionMachineRequestPrivateKey: installation.secretKey,
    externalActionMachineInstallationId: installationId,
    getCurrentSessionMetadata: () => ({ machineId: payload.initiator.machineId, path: '/recipient-workspace' }),
    openTeamCredentialQuotaTunnel: openTunnel, actionsSettingsProvider: createActionSettingsProvider({ accountSettings: accountSettingsParse({}) }),
  });
  const context = { surface: 'agent' as const, authority: 'account_automation' as const, actionCaller: caller,
    actionRequestId: envelope.requestId, externalActionTarget: target, externalActionExecutionAuthorization: authorization,
    defaultSessionId: sessionId, defaultSessionMachineId: payload.initiator.machineId,
  };
  const result = await executor.execute(actionId, actionInput, context);
  expect(result, JSON.stringify({ result, observed, boundaryErrors })).toMatchObject({ ok: true, result: { windows: [{
    meterId: 'weekly', label: 'Weekly', windowDurationMs: 1_000, remainingPct: 59, resetsAt: 1_000,
  }] } });
  await expect(executor.execute(actionId, actionInput, context)).resolves.toMatchObject({ ok: false, errorCode: 'quota_hidden' });
  denied = true;
  await expect(executor.execute(actionId, actionInput, context)).resolves.toMatchObject({ ok: false, errorCode: 'access_removed' });
  expect(observed).toEqual([sessionId, sessionId, sessionId]);

  const other = createTeamCredentialQuotaReader({ ...host, initiatorAccountId: 'other-requester' });
  await expect(other({ resourceId: payload.resourceId, sessionId })).resolves.toEqual({ ok: false, reasonCode: 'resource_forbidden' });

  quotaVisible = true;
  const recipient = createTeamCredentialQuotaReader({
    ...host,
    initiatorAccountId: payload.initiator.accountId,
    openBroker: async () => ({ ...await host.openBroker(), freshness: { capturedAtMs: 130, staleAfterMs: 500 } }),
  });
  await expect(recipient({ resourceId: payload.resourceId, sessionId, includeFreshness: true })).resolves.toMatchObject({
    ok: true, windows: [{ remainingPct: 59 }], freshness: { capturedAtMs: 130, staleAfterMs: 500 },
  });
});

describe('resolveRunnerCredentialSelectionCurrentness', () => {
  const application = authority.payload.application;
  const selection = {
    v: 1 as const,
    resourceId: 'resource-1',
    brokerMachineId: 'broker-machine',
    revision: 7,
    application,
    sourceRevision: 'source-revision-7',
  };
  const resource = (overrides: Partial<TeamCredentialResourceSummaryV1> = {}): TeamCredentialResourceSummaryV1 => {
    // Complete summary row carrying the schema's canonical defaults; overrides
    // apply via Object.assign so `Partial` cannot re-widen required-nullable or
    // defaulted output fields back to `undefined`.
    const base: TeamCredentialResourceSummaryV1 = {
      id: 'resource-1',
      teamId: 'team-1',
      custodianAccountId: 'custodian-account',
      sourceOwnerDisplayName: null,
      displayName: { content: { t: 'plain', v: 'Shared Codex' }, recipientEnvelope: null },
      enabled: true,
      revision: 7,
      deliveryPolicy: { preferredAllowedModes: ['brokered'] },
      sessionUsePolicy: 'personal_allowed',
      source,
      sourcePresentation: { kind: 'connected_service', service: source.target.account.service },
      directExportSupport: 'unsupported',
      activeUsageLimitCount: 0,
      requestPolicy: null,
      brokerPlacement: { kind: 'machine', machineId: 'broker-machine' },
      allMembersAllowedRoutes: null,
      groupGrants: [],
      memberGrants: [],
      readiness: { kind: 'available' },
      recoveryAction: null,
      brokerPresentation: {
        selectedTarget: null,
        eligibleTargets: [],
        selectedPool: null,
        eligiblePools: [],
      },
      capabilities: {
        manageAudience: false,
        managePolicy: false,
        manageLimits: false,
        updateBrokerPlacement: false, updateDeliveryPolicy: false,
        narrowDisclosure: false,
        widenDisclosure: false,
        refreshDirectMaterial: false,
        disable: false,
        enable: false,
        delete: false,
      },
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    };
    return Object.assign(base, overrides);
  };

  it('preserves confirmed source reconnect from the selected broker eligibility response', async () => {
    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine', selection, modelId: 'gpt-5',
      signal: new AbortController().signal, readResource: async () => resource(),
      resolveEligibility: async () => ({ status: 'unavailable', reason: 'connected_service_credential_reconnect_required' }),
    })).resolves.toEqual({ kind: 'source_unavailable', reason: 'connected_service_credential_reconnect_required' });
  });

  it('retains Home source health with no extra eligibility read and lets the next explicit read recover', async () => {
    const reconnect = { kind: 'source_unavailable' as const, reason: 'connected_service_credential_reconnect_required' as const };
    const readResource = vi.fn(async () => resource({ readiness: reconnect }));
    const resolveEligibility = vi.fn(async () => ({ status: 'eligible' as const }));
    const input = { registeredMachineId: 'broker-machine', selection, modelId: 'gpt-5',
      signal: new AbortController().signal, readResource, resolveEligibility };
    expect(await resolveRunnerCredentialSelectionCurrentness(input)).toEqual(reconnect);
    expect(readResource).toHaveBeenCalledTimes(1);
    expect(resolveEligibility).not.toHaveBeenCalled();
    readResource.mockResolvedValue(resource());
    expect(await resolveRunnerCredentialSelectionCurrentness(input)).toEqual({ kind: 'available' });
    expect(readResource).toHaveBeenCalledTimes(2);
    expect(resolveEligibility).toHaveBeenCalledTimes(1);
  });

  it('accepts a Pool-frozen exact Machine only when that selected daemon is currently eligible', async () => {
    const resolveEligibility = vi.fn(async () => ({ status: 'eligible' as const }));

    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine_pool', poolId: 'pool-1' } }),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'available' });

    expect(resolveEligibility).toHaveBeenCalledWith({
      machineId: 'broker-machine',
      teamId: 'team-1',
      resourceId: 'resource-1',
      expectedResourceRevision: 7,
      source,
      application,
      modelId: 'gpt-5',
      sourceRevision: 'source-revision-7',
    }, expect.any(AbortSignal));
  });

  it('does not let another eligible Pool member mask an unavailable selected daemon', async () => {
    const resolveEligibility = vi.fn(async (request: Readonly<{ machineId: string }>) => request.machineId === 'other-pool-member'
      ? { status: 'eligible' as const }
      : { status: 'unavailable' as const, reason: 'model_unavailable' as const });

    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine_pool', poolId: 'pool-1' } }),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'broker_unavailable', reason: 'model_unavailable' });

    expect(resolveEligibility).toHaveBeenCalledOnce();
    expect(resolveEligibility).toHaveBeenCalledWith(
      expect.objectContaining({ machineId: 'broker-machine' }),
      expect.any(AbortSignal),
    );
  });

  it('preserves ordinary exact-Machine readiness through the same exact eligibility owner', async () => {
    const resolveEligibility = vi.fn(async () => ({ status: 'eligible' as const }));
    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource(),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'available' });
    expect(resolveEligibility).toHaveBeenCalledWith(
      expect.objectContaining({ machineId: 'broker-machine', modelId: 'gpt-5' }),
      expect.any(AbortSignal),
    );
  });

  it('denies a frozen selection that is not this daemon or the resource exact placement', async () => {
    const resolveEligibility = vi.fn(async () => ({ status: 'eligible' as const }));
    const signal = new AbortController().signal;

    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'other-machine',
      selection,
      modelId: 'gpt-5',
      signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine_pool', poolId: 'pool-1' } }),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'source_unavailable' });
    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine', machineId: 'different-machine' } }),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'source_unavailable' });

    expect(resolveEligibility).not.toHaveBeenCalled();
  });

  it('fails closed for a malformed selected-daemon eligibility response', async () => {
    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine_pool', poolId: 'pool-1' } }),
      resolveEligibility: async () => ({ status: 'eligible', extra: true }),
    })).resolves.toEqual({ kind: 'source_unavailable' });
  });

  it.each([
    ['missing placement', { brokerPlacement: null }],
    ['disabled resource', { enabled: false }],
    ['stale resource revision', { revision: 8 }],
    ['missing source', { source: null }],
  ] satisfies ReadonlyArray<readonly [string, Partial<TeamCredentialResourceSummaryV1>]>)('fails closed for %s before local source work', async (_name, overrides) => {
    const resolveEligibility = vi.fn(async () => ({ status: 'eligible' as const }));
    await expect(resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource(overrides),
      resolveEligibility,
    })).resolves.toEqual({ kind: 'source_unavailable' });
    expect(resolveEligibility).not.toHaveBeenCalled();
  });

  it('distinguishes an unsupported application from stale source/model currentness', async () => {
    const base = {
      registeredMachineId: 'broker-machine',
      selection,
      modelId: 'gpt-5',
      signal: new AbortController().signal,
      readResource: async () => resource({ brokerPlacement: { kind: 'machine_pool', poolId: 'pool-1' } }),
    } as const;
    await expect(resolveRunnerCredentialSelectionCurrentness({
      ...base,
      resolveEligibility: async () => ({ status: 'unavailable', reason: 'application_unavailable' }),
    })).resolves.toEqual({ kind: 'update_required' });
    await expect(resolveRunnerCredentialSelectionCurrentness({
      ...base,
      resolveEligibility: async () => ({ status: 'unavailable', reason: 'source_changed' }),
    })).resolves.toEqual({ kind: 'source_unavailable' });
  });
});

async function requestThroughApplicationTarget(input: Readonly<{
  port: number;
  localCapability: string;
}>): Promise<string> {
  const body = JSON.stringify({ model: 'gpt-5', input: 'hello' });
  const request = [
    'POST /v1/responses HTTP/1.1',
    'Host: 127.0.0.1',
    `Authorization: Bearer ${encodeProviderBrokerAuthorityV1(authority)}`,
    'Connection: close',
    'Content-Type: application/json',
    `Content-Length: ${Buffer.byteLength(body)}`,
    '',
    body,
  ].join('\r\n');

  return await new Promise<string>((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: input.port });
    const chunks: Buffer[] = [];
    socket.once('connect', () => {
      socket.write(input.localCapability, 'ascii');
      // Keep the response half open. The client requested `Connection: close`,
      // so the application owns closing only after the streamed result lands.
      socket.write(request, 'utf8');
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.once('error', reject);
    socket.once('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function requestThroughExternalApplicationTarget(input: Readonly<{
  port: number;
  localCapability: string;
  body: unknown;
}>): Promise<string> {
  const body = JSON.stringify(input.body);
  const request = [
    `POST ${TEAM_CREDENTIAL_EXTERNAL_PROVIDER_APPLICATION_HTTP_PATH_V1} HTTP/1.1`,
    'Host: 127.0.0.1',
    'Connection: close',
    'Content-Type: application/json',
    `Content-Length: ${Buffer.byteLength(body)}`,
    '',
    body,
  ].join('\r\n');

  return await new Promise<string>((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: input.port });
    const chunks: Buffer[] = [];
    socket.once('connect', () => {
      socket.write(input.localCapability, 'ascii');
      socket.write(request, 'utf8');
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.once('error', reject);
    socket.once('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

describe('revalidateExternalProviderBrokerAuthorization', () => {
  it('keeps transient Home refusals distinct from operation authority loss', () => {
    expect(revalidateExternalProviderBrokerAuthorization({ ok: true })).toBe(true);
    expect(() => revalidateExternalProviderBrokerAuthorization({ ok: false, reasonCode: 'resource_forbidden' }))
      .toThrow(expect.objectContaining({ failure: { ok: false, reasonCode: 'resource_forbidden' } }));
    for (const reasonCode of ['session_not_active', 'operation_not_current',
      'execution_run_not_found', 'execution_run_terminal'] as const) {
      expect(revalidateExternalProviderBrokerAuthorization({ ok: false, reasonCode })).toBe(false);
    }
    for (const reasonCode of ['resource_unavailable', 'resource_changed'] as const) {
      expect(() => revalidateExternalProviderBrokerAuthorization({ ok: false, reasonCode }))
        .toThrow('external broker authority unavailable');
    }
  });
});

describe('startDaemonProviderBrokerRuntime', () => {
  it('records one failed terminal fact when source acquisition is lost after external admission', async () => {
    const binding = {
      v: 1 as const,
      kind: 'external_api_key' as const,
      teamId: 'team-1',
      resourceId: 'resource-1',
      requestId: 'request-1',
      externalApiKeyId: '550e8400-e29b-41d4-a716-446655440000',
      operationId: '550e8400-e29b-41d4-a716-446655440001',
      brokerPlacementFingerprint: 'c'.repeat(64),
      assignedAccountId: 'worker-account',
      assignedTeamMembershipId: 'membership-1',
    };
    const recordExternalTerminalUsage = vi.fn(async () => ({
      ok: true as const,
      usageEventId: 'terminal-usage-1',
      created: true,
    }));
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission: plainShareAdmission(), machineId: 'broker-machine',
      resolveTrustRoots: () => [],
      nowMs: () => 150,
      resolveRequestPolicy: vi.fn(),
      admitRequest: vi.fn(),
      authorizeModelCatalog: vi.fn(),
      resolveExternalRequestPolicy: async () => ({
        kind: 'application' as const,
        resourceRevision: 7,
        policy: null,
        modelCatalog: {
          models: [{ id: 'gpt-5' }],
          resolveModel: (modelId: string) => ({ id: modelId }),
        },
        application: authority.payload.application,
      }),
      admitExternalRequest: async () => ({
        ok: true as const,
        resourceId: 'resource-1',
        resourceRevision: 7,
        brokerMachineId: 'broker-machine',
        source,
        operation: {
          kind: 'external_api_key' as const,
          externalApiKeyId: binding.externalApiKeyId,
          operationId: binding.operationId,
          assignedAccountId: binding.assignedAccountId,
          assignedTeamMembershipId: binding.assignedTeamMembershipId,
        },
        usageEventId: 'admission-usage-1',
        quotaVisible: true,
        terminalRequestId: `external:${binding.externalApiKeyId}:${binding.requestId}`,
      }),
      recordExternalTerminalUsage,
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        machineId: 'broker-machine',
        custody: { retire: async () => true },
        selectConnectedServicesSourceMember: async () => null,
        openConnectedServicesSource: async () => null,
        openProviderConnectionSource: async () => null,
      }),
      createRequestId: () => 'unused',
    });
    closeTasks.push(runtime.close);
    const target = await runtime.resolveExternalProviderBrokerApplicationTarget({ binding });
    if (!target) throw new Error('external target unavailable');

    const response = await requestThroughExternalApplicationTarget({
      ...target,
      body: {
        v: 1,
        requestId: binding.requestId,
        teamId: binding.teamId,
        resourceId: binding.resourceId,
        caller: {
          kind: 'external_api_key',
          keyId: binding.externalApiKeyId,
          assignedAccountId: binding.assignedAccountId,
          assignedTeamMembershipId: binding.assignedTeamMembershipId,
        },
        route: 'responses',
        method: 'POST',
        pathAndQuery: '/v1/responses',
        headers: { 'content-type': 'application/json' },
        bodyBase64: Buffer.from('{"model":"gpt-5","input":"hello"}').toString('base64'),
      },
    });

    expect(response).toContain('HTTP/1.1 403 Forbidden');
    expect(recordExternalTerminalUsage).toHaveBeenCalledOnce();
    expect(recordExternalTerminalUsage).toHaveBeenCalledWith({
      v: 1,
      admissionUsageEventId: 'admission-usage-1',
      requestId: `external:${binding.externalApiKeyId}:${binding.requestId}`,
      brokerMachineId: 'broker-machine',
      completedAtMs: 150,
      outcome: 'failed',
      measurement: 'unavailable',
      actualModelId: null,
      tokens: null,
    });
  });

  it.each([
    ['resource_unavailable', false],
    ['resource_forbidden', true],
  ] as const)('retires retained external custody only for known authority loss: %s', async (reasonCode, retires) => {
    const binding = {
      v: 1 as const,
      kind: 'external_api_key' as const,
      teamId: 'team-1',
      resourceId: 'resource-1',
      requestId: 'request-revoked',
      externalApiKeyId: '550e8400-e29b-41d4-a716-446655440000',
      operationId: '550e8400-e29b-41d4-a716-446655440001',
      brokerPlacementFingerprint: 'c'.repeat(64),
      assignedAccountId: 'worker-account',
      assignedTeamMembershipId: 'membership-1',
    };
    const retireExternalApiKey = vi.fn(async () => true);
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission: plainShareAdmission(), machineId: 'broker-machine',
      resolveTrustRoots: () => [],
      nowMs: () => 150,
      resolveRequestPolicy: vi.fn(),
      admitRequest: vi.fn(),
      authorizeModelCatalog: vi.fn(),
      resolveExternalRequestPolicy: async () => ({
        kind: 'application' as const,
        resourceRevision: 7,
        policy: null,
        modelCatalog: {
          models: [{ id: 'gpt-5' }],
          resolveModel: (modelId: string) => ({ id: modelId }),
        },
        application: authority.payload.application,
      }),
      admitExternalRequest: async () => ({
        ok: false as const,
        reasonCode,
      }),
      recordExternalTerminalUsage: vi.fn(),
      retireExternalApiKey,
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        selectConnectedServicesSourceMember: async () => null,
        custody: { retire: async () => true },
        machineId: 'broker-machine',
        openConnectedServicesSource: async () => null,
        openProviderConnectionSource: async () => null,
      }),
      createRequestId: () => 'unused',
    });
    closeTasks.push(runtime.close);
    const target = await runtime.resolveExternalProviderBrokerApplicationTarget({ binding });
    if (!target) throw new Error('external target unavailable');

    const response = await requestThroughExternalApplicationTarget({
      ...target,
      body: {
        v: 1,
        requestId: binding.requestId,
        teamId: binding.teamId,
        resourceId: binding.resourceId,
        caller: {
          kind: 'external_api_key',
          keyId: binding.externalApiKeyId,
          assignedAccountId: binding.assignedAccountId,
          assignedTeamMembershipId: binding.assignedTeamMembershipId,
        },
        route: 'responses',
        method: 'POST',
        pathAndQuery: '/v1/responses',
        headers: { 'content-type': 'application/json' },
        bodyBase64: Buffer.from('{"model":"gpt-5","input":"hello"}').toString('base64'),
      },
    });

    expect(response).toContain('HTTP/1.1 403 Forbidden');
    if (retires) {
      expect(retireExternalApiKey).toHaveBeenCalledWith({
        externalApiKeyId: binding.externalApiKeyId,
        operationId: binding.operationId,
        application: authority.payload.application,
      });
    } else {
      expect(retireExternalApiKey).not.toHaveBeenCalled();
    }
  });

  it.each([
    { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, protocol: 'openai-responses', endpointTemplateId: 'cliproxyapi-openai-responses', purpose: 'openai-upstream', modelId: 'gpt-5' },
    { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, protocol: 'anthropic', endpointTemplateId: 'cliproxyapi-anthropic', purpose: 'openai-upstream', modelId: 'gpt-5' },
    { service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' }, protocol: 'openai-responses', endpointTemplateId: 'cliproxyapi-openai-responses', purpose: 'anthropic-upstream', modelId: 'claude-sonnet-4-5' },
  ] as const)('streams $purpose through signed $protocol admission and exact source custody', async ({ service, protocol, endpointTemplateId, purpose, modelId }) => {
    const authority = signedAuthority({ ...signedAuthority().payload,
      grantId: protocol === 'openai-responses' ? '7c2293f5-4cec-4c92-94dd-a57349acd7ab' : signedAuthority().payload.grantId,
      application: { ...signedAuthority().payload.application, endpointTemplateId, protocol },
    });
    const source = { v: 1 as const, kind: 'connected_account' as const,
      target: { kind: 'account' as const, account: { service, accountId: 'source-account' } },
      credentialIncarnation: 'credential-row-1',
    };
    const upstream = createServer((request, response) => {
      expect(request.headers.authorization).toBeUndefined();
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"ok":true}');
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    closeTasks.push(async () => await new Promise<void>((resolve) => upstream.close(() => resolve())));
    const address = upstream.address();
    if (!address || typeof address === 'string') throw new Error('upstream unavailable');

    const access: ManagedProviderEndpointHttpAccess = {
      endpointUrl: () => `http://127.0.0.1:${address.port}${protocol === 'anthropic' ? '/' : '/v1'}`,
      request: async (request) => {
        const response = await fetch(`http://127.0.0.1:${address.port}${request.pathAndQuery}`, {
          method: request.method,
          headers: request.headers,
          body: request.body,
          // The genuine fetch boundary accepts the same native signal; its
          // installed overload uses a legacy global AbortSignal declaration.
          signal: request.signal as NonNullable<Parameters<typeof fetch>[1]>['signal'],
        });
        return {
          ok: response.ok,
          status: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body: response.body,
        };
      },
    };
    const dispatchOrder: string[] = [];
    const cleanup = vi.fn(async () => {});
    const unusedBoundary = (): never => { throw new Error('Unexpected effect boundary'); };
    const bindingOwner = createConnectedAccountPurposeBindingOwner({
      store: { read: async () => ({ v: 1, bindings: [] }), update: unusedBoundary, subscribe: () => ({ dispose() {} }) },
      selectTarget: unusedBoundary,
      resolveTarget: async () => ({ displayName: 'Account 1', account: source.target.account }),
      materializeAccount: unusedBoundary,
      projectTargetAccounts: unusedBoundary,
      assertTargetAccountMaterializable: unusedBoundary,
    });
    const resolveBindingIntentSelection = vi.fn(bindingOwner.resolveBindingIntentSelection);
    const custody: ManagedProviderExplicitStartCustody = Object.freeze({
      acquire: vi.fn(async () => {
        dispatchOrder.push('source-selection');
        return { access, isCurrent: () => true, cleanup };
      }),
      retire: vi.fn(async () => true),
      retireExternalApiKey: vi.fn(async () => true),
      revalidateRetainedClaims: vi.fn(async () => 0),
      retireAll: vi.fn(async () => 0),
    });
    const openConnectedServicesSource = createConnectedServicesBrokerSourceOpen({
      withRegistry: async (read) => await read(createBrokerProviderRegistry()),
      resolveBindingIntentSelection,
      custody,
    });
    const sourceOwner = createTeamCredentialBrokerSourceOwner({
      selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect({
        withRegistry: async (read) => await read(createBrokerProviderRegistry()),
        resolveBindingIntentSelection,
      }),
      custody: { retire: async () => true },
      machineId: 'broker-machine',
      openConnectedServicesSource,
      openProviderConnectionSource: async () => null,
    });
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission: plainShareAdmission(), machineId: 'broker-machine',
      resolveTrustRoots: () => homeTrustRoots,
      nowMs: () => 150,
      resolveRequestPolicy: async () => {
        dispatchOrder.push('policy');
        return {
          resourceRevision: 7,
          sourceRevision: 'source-revision-7',
          application: authority.payload.application,
          policy: null,
          modelCatalog: {
            models: [{ id: modelId }],
            resolveModel: (modelId: string) => ({ id: modelId }),
          },
          source,
        };
      },
      admitRequest: async (admission) => {
        dispatchOrder.push('usage-admission');
        expect(admission.sourceMemberKey).toBe(computeTeamCredentialSourceMemberKeyV1({
          kind: 'connected_account',
          service: source.target.account.service,
          connectedAccountId: source.target.account.accountId,
        }));
        return { ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source, operation: authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true };
      },
      authorizeModelCatalog: async () => {
        dispatchOrder.push('metadata-admission');
        return { ok: true as const, requestPolicySnapshot: { resourceRevision: 7, source, policy: null } };
      },
      sourceOwner,
      createRequestId: () => 'request-1',
    });
    closeTasks.push(runtime.close);

    const admit = startBrokerAdmission(runtime, 150, { v: 1, kind: 'provider_broker', authority });
    const openTarget = async () => {
      const target = await admit();
      expect(target.statusCode).toBe(204);
      return target;
    };
    const metadataTarget = await openTarget();
    if (!metadataTarget) throw new Error('metadata target unavailable');
    const phaseLog = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
    const metadata = await rawRequestThroughApplicationTarget({ ...metadataTarget, method: 'GET',
      path: PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH, headers: { [PROVIDER_BROKER_MODEL_ID_HEADER]: modelId } });
    expect(metadata).toContain('HTTP/1.1 204 No Content');
    expect(metadata).toContain(`${PROVIDER_BROKER_ENDPOINT_PATH_HEADER}: ${protocol === 'anthropic' ? '/' : '/v1'}`);
    expect(dispatchOrder).toEqual(['metadata-admission', 'policy', 'source-selection']);
    const phases = phaseLog.mock.calls.flatMap(([label, value]) => label === '[provider-broker-application]'
      && value && typeof value === 'object' && 'phase' in value ? [value as Record<string, unknown>] : []);
    expect(phases).toHaveLength(6);
    for (const [phase, count] of [['request_policy', 1], ['model_catalog_authorization', 1], ['source_open', 1]] as const) {
      const matching = phases.filter(row => row.phase === phase);
      expect(matching.filter(row => row.status === 'started'), phase).toHaveLength(count);
      expect(matching.filter(row => row.status === 'completed'), phase).toHaveLength(count);
    }
    for (const row of phases) {
      expect(row).toMatchObject({ brokerRequestId: 'request-1', consumerId: authority.payload.consumer.kind === 'session'
        ? authority.payload.consumer.sessionId : authority.payload.consumer.executionRunId, durationMs: expect.any(Number),
        ...(protocol === 'openai-responses' ? { grantId: authority.payload.grantId } : {}) });
      expect(Object.keys(row).sort()).toEqual(['stage', 'phase', 'brokerRequestId', 'consumerId', 'status', 'durationMs',
        ...(protocol === 'openai-responses' ? ['grantId'] : [])].sort());
    }
    const sourcePhases = phaseLog.mock.calls.flatMap(([label, value]) => label === '[CONNECTED ACCOUNT] Materialization phase'
      && value && typeof value === 'object' ? [value as Record<string, unknown>] : [])
      .filter(row => row.materializationKey === 'request-1');
    const sourceScopes = sourcePhases.filter(row => row.phase === 'materialization_invoke' && !row.parentPhaseId);
    expect(sourceScopes).toEqual([
      expect.objectContaining({ agentId: authority.payload.application.agentTargetKey,
        materializationKey: 'request-1', status: 'started', phaseId: expect.any(String) }),
      expect.objectContaining({ agentId: authority.payload.application.agentTargetKey,
        materializationKey: 'request-1', status: 'completed', phaseId: expect.any(String), durationMs: expect.any(Number) }),
    ]);
    expect(sourceScopes[1]?.phaseId).toBe(sourceScopes[0]?.phaseId);
    for (const phase of ['group_selection', 'materialization_invoke']) {
      const children = sourcePhases.filter(row => row.phase === phase && row.parentPhaseId === sourceScopes[0]?.phaseId);
      expect(children.some(row => row.status === 'completed'), phase).toBe(true);
      for (const start of children.filter(row => row.status === 'started')) {
        expect(sourcePhases.filter(row => row.phaseId === start.phaseId)).toEqual([
          start, expect.objectContaining({ status: 'completed', durationMs: expect.any(Number) }),
        ]);
      }
    }
    for (const row of sourcePhases) {
      expect(Object.keys(row).sort()).toEqual(['agentId', 'materializationKey', 'phase', 'phaseId', 'status', 'durationMs',
        ...(row.parentPhaseId ? ['parentPhaseId'] : [])].sort());
    }
    phaseLog.mockRestore();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce());
    dispatchOrder.length = 0;
    const target = await openTarget();
    expect(target).not.toBeNull();
    const response = await rawRequestThroughApplicationTarget({ ...target!, method: 'POST',
      path: protocol === 'anthropic' ? '/v1/messages' : '/v1/responses',
      body: JSON.stringify({ model: modelId, ...(protocol === 'anthropic'
        ? { messages: [{ role: 'user', content: 'hello' }], max_tokens: 10 }
        : { input: 'hello' }) }),
    });
    expect(response).toContain('HTTP/1.1 200 OK');
    expect(response).toContain('{"ok":true}');
    expect(dispatchOrder).toEqual(['usage-admission', 'source-selection']);
    expect(resolveBindingIntentSelection).toHaveBeenCalledWith(expect.objectContaining({
      target: source.target,
      purpose: expect.objectContaining({ purpose }),
    }));
    expect(custody.acquire).toHaveBeenCalledWith(expect.objectContaining({
      operationClaim: { kind: 'providerBroker', operation: authority.payload.consumer },
    }));
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(2));
  });

  it('keeps the public refusal when a borrowed source names a different Broker Machine', async () => {
    const sourceOwner = createTeamCredentialBrokerSourceOwner({
      machineId: 'different-broker-machine',
      custody: { retire: async () => true },
      selectConnectedServicesSourceMember: async () => null,
      openConnectedServicesSource: async () => null,
      openProviderConnectionSource: async () => null,
    });
    const lifetime = createPrivateProviderBrokerStreamLifetime({
      sourceOwner, application: authority.payload.application, operation: authority.payload.consumer,
      borrowedPoolRequest: true,
    });
    try {
      await expect(lifetime.acquireSource({
        share: plainShare(source), resourceId: 'resource-1', brokerMachineId: 'broker-machine',
        operation: authority.payload.consumer, expectedResourceRevision: 7,
        application: authority.payload.application, modelId: 'gpt-5', sourceRevision: authority.payload.sourceRevision,
      })).resolves.toMatchObject({ ok: false, reasonCode: 'broker_unavailable' });
    } finally { await lifetime.close(); }
  });

  it('reuses one exact source projection for the application-stream lifetime', async () => {
    const cleanup = vi.fn(async () => {});
    const openConnectedServicesSource = vi.fn(async () => ({
      projection: {
        access: { endpointUrl: () => 'http://127.0.0.1:1/v1', request: vi.fn() },
        isCurrent: () => true,
        cleanup,
      },
      retire: vi.fn(async () => {}),
      sourceMember: { kind: 'connected_account' as const, service: source.target.account.service, connectedAccountId: source.target.account.accountId },
    }));
    const lifetime = createPrivateProviderBrokerStreamLifetime({
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        selectConnectedServicesSourceMember: async () => null,
        machineId: 'broker-machine',
        custody: { retire: async () => true },
        openConnectedServicesSource,
        openProviderConnectionSource: async () => null,
      }),
      application: authority.payload.application,
      operation: authority.payload.consumer,
    });
    const admitted = {
      resourceId: 'resource-1',
      brokerMachineId: 'broker-machine',
      source,
      operation: authority.payload.consumer,
      usageEventId: 'usage-1',
      quotaVisible: true,
    };
    const acquireInput = {
      share: plainShare(admitted.source),
      resourceId: admitted.resourceId,
      brokerMachineId: admitted.brokerMachineId,
      operation: admitted.operation,
      expectedResourceRevision: 7,
      application: authority.payload.application,
      modelId: 'gpt-5',
      sourceRevision: authority.payload.sourceRevision,
    };

    const first = await lifetime.acquireSource(acquireInput);
    const second = await lifetime.acquireSource(acquireInput);
    expect(first).toBe(second);
    expect(openConnectedServicesSource).toHaveBeenCalledOnce();
    expect(openConnectedServicesSource).toHaveBeenCalledWith(expect.objectContaining({
      operation: { kind: 'session', sessionId: 'session-1' },
    }));
    await lifetime.close();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('re-enters the canonical Pool source owner and switches before the next admission uses a source', async () => {
    const poolSource = {
      v: 1 as const,
      kind: 'connected_pool' as const,
      target: {
        kind: 'group' as const,
        service: source.target.account.service,
        groupId: 'pool-1',
      },
      poolIncarnation: 'pool-incarnation-1',
    };
    const requestA = vi.fn(async () => ({
      ok: true as const,
      status: 200,
      statusText: 'OK',
      headers: Object.freeze({}),
      body: null,
    }));
    const requestB = vi.fn(async () => ({
      ok: true as const,
      status: 200,
      statusText: 'OK',
      headers: Object.freeze({}),
      body: null,
    }));
    const accessA: ManagedProviderEndpointHttpAccess = Object.freeze({
      endpointUrl: () => 'http://127.0.0.1:41001/v1',
      request: requestA,
    });
    const accessB: ManagedProviderEndpointHttpAccess = Object.freeze({
      endpointUrl: () => 'http://127.0.0.1:41002/v1',
      request: requestB,
    });
    const cleanupA = vi.fn(async () => {});
    const retireA = vi.fn(async () => {});
    const cleanupB = vi.fn(async () => {});
    const retireB = vi.fn(async () => {});
    const retireOperation = vi.fn(async () => {});
    const ownerAcquire = vi.fn<TeamCredentialBrokerSourceOwner['acquire']>()
      .mockResolvedValueOnce({
        ok: true,
        sourceMemberKey: 'connected-account:A',
        projection: { access: accessA, isCurrent: () => true, cleanup: cleanupA },
        retire: retireA,
      })
      .mockResolvedValueOnce({
        ok: true,
        sourceMemberKey: 'connected-account:B',
        projection: { access: accessB, isCurrent: () => true, cleanup: cleanupB },
        retire: retireB,
      });
    const lifetime = createPrivateProviderBrokerStreamLifetime({
      sourceOwner: Object.freeze({
        selectSourceMember: async () => null,
        acquire: ownerAcquire,
        retireOperation,
      }),
      application: authority.payload.application,
      operation: authority.payload.consumer,
    });
    const acquireInput = {
      share: plainShare(poolSource),
      resourceId: 'resource-1',
      brokerMachineId: 'broker-machine',
      operation: authority.payload.consumer,
      expectedResourceRevision: 7,
      application: authority.payload.application,
      modelId: 'gpt-5',
      sourceRevision: authority.payload.sourceRevision,
    };

    const first = await lifetime.acquireSource(acquireInput);
    expect(first).toEqual({
      access: accessA,
      sourceMemberKey: 'connected-account:A',
    });
    if (!first || 'reasonCode' in first) throw new Error('Expected first Pool source');
    await first?.access.request({
      pathAndQuery: '/v1/responses',
      method: 'POST',
      body: undefined,
      timeoutMs: 1_000,
    });
    const second = await lifetime.acquireSource(acquireInput);
    expect(second).toEqual({
      access: accessB,
      sourceMemberKey: 'connected-account:B',
    });
    if (!second || 'reasonCode' in second) throw new Error('Expected replacement Pool source');
    expect(ownerAcquire).toHaveBeenCalledTimes(2);
    expect(retireA).not.toHaveBeenCalled();
    expect(cleanupA).toHaveBeenCalledOnce();
    expect(retireB).not.toHaveBeenCalled();
    await second?.access.request({
      pathAndQuery: '/v1/responses',
      method: 'POST',
      body: undefined,
      timeoutMs: 1_000,
    });
    expect(requestA).toHaveBeenCalledOnce();
    expect(requestB).toHaveBeenCalledOnce();

    // Closing the stream releases only its joined view of B. The Session's
    // operation is not this stream's to end.
    await lifetime.close();
    expect(cleanupB).toHaveBeenCalledOnce();
    expect(retireB).not.toHaveBeenCalled();
    expect(retireOperation).not.toHaveBeenCalled();
  });

  it('keeps one Session operation across its streams and retires it only on the explicit close', async () => {
    // One Session, several live HTTP connections: an Agent's client pool opens
    // a second connection for a concurrent request and reopens one between
    // turns. Each is its own broker stream over the same signed authority.
    const custodyRetire = vi.fn(async () => true);
    const opened: Array<Readonly<{ cleanup: ReturnType<typeof vi.fn>; retire: ReturnType<typeof vi.fn> }>> = [];
    const request = vi.fn(async () => ({
      ok: true as const,
      status: 200,
      statusText: 'OK',
      headers: Object.freeze({}),
      body: null,
    }));
    const sourceOwner = createTeamCredentialBrokerSourceOwner({
      selectConnectedServicesSourceMember: async () => null,
      machineId: 'broker-machine',
      custody: { retire: custodyRetire },
      openConnectedServicesSource: async () => {
        const join = { cleanup: vi.fn(async () => {}), retire: vi.fn(async () => {}) };
        opened.push(join);
        return {
          projection: {
            access: { endpointUrl: () => 'http://127.0.0.1:1/v1', request },
            isCurrent: () => true,
            cleanup: join.cleanup,
          },
          retire: join.retire,
          sourceMember: {
            kind: 'connected_account' as const,
            service: source.target.account.service,
            connectedAccountId: source.target.account.accountId,
          },
        };
      },
      openProviderConnectionSource: async () => null,
    });
    const newStream = () => createPrivateProviderBrokerStreamLifetime({
      sourceOwner,
      application: authority.payload.application,
      operation: authority.payload.consumer,
    });
    const acquireInput = {
      share: plainShare(source),
      resourceId: 'resource-1',
      brokerMachineId: 'broker-machine',
      operation: authority.payload.consumer,
      expectedResourceRevision: 7,
      application: authority.payload.application,
      modelId: 'gpt-5',
      sourceRevision: authority.payload.sourceRevision,
    };

    const first = newStream();
    const second = newStream();
    expect(await first.acquireSource(acquireInput)).not.toBeNull();
    const secondAccess = await second.acquireSource(acquireInput);
    expect(secondAccess).not.toBeNull();
    if (!secondAccess || 'reasonCode' in secondAccess) throw new Error('Expected surviving stream source');

    await first.close();
    expect(opened[0]?.cleanup).toHaveBeenCalledOnce();
    expect(opened[0]?.retire).not.toHaveBeenCalled();
    expect(custodyRetire).not.toHaveBeenCalled();
    // The surviving connection still reaches the gateway.
    await expect(secondAccess?.access.request({
      pathAndQuery: '/v1/responses',
      method: 'POST',
      body: undefined,
      timeoutMs: 1_000,
    })).resolves.toMatchObject({ ok: true });
    // So does a connection opened after that close.
    const third = newStream();
    expect(await third.acquireSource(acquireInput)).not.toBeNull();
    expect(custodyRetire).not.toHaveBeenCalled();

    // The authorized explicit close arrives on its own stream, which has
    // acquired nothing, and ends the operation the authority names.
    const closer = newStream();
    await closer.retire();
    expect(custodyRetire).toHaveBeenCalledWith({
      identity: authority.payload.application.implementationIdentity,
      operationClaim: { kind: 'providerBroker', operation: authority.payload.consumer },
    });
    await second.close();
    await third.close();
  });

  it('coalesces concurrent stream close callers until source cleanup finishes', async () => {
    let releaseCleanup!: () => void;
    const cleanup = vi.fn(async () => await new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    }));
    const retire = vi.fn(async () => {});
    const lifetime = createPrivateProviderBrokerStreamLifetime({
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        selectConnectedServicesSourceMember: async () => null,
        machineId: 'broker-machine',
        custody: { retire: async () => true },
        openConnectedServicesSource: async () => ({
          projection: {
            access: { endpointUrl: () => 'http://127.0.0.1:1/v1', request: vi.fn() },
            isCurrent: () => true,
            cleanup,
          },
          retire,
          sourceMember: { kind: 'connected_account' as const, service: source.target.account.service, connectedAccountId: source.target.account.accountId },
        }),
        openProviderConnectionSource: async () => null,
      }),
      application: authority.payload.application,
      operation: authority.payload.consumer,
    });
    const acquired = await lifetime.acquireSource({
      share: plainShare(source),
      resourceId: 'resource-1',
      brokerMachineId: 'broker-machine',
      operation: authority.payload.consumer,
      expectedResourceRevision: 7,
      application: authority.payload.application,
      modelId: 'gpt-5',
      sourceRevision: authority.payload.sourceRevision,
    });
    expect(acquired).not.toBeNull();

    const firstClose = lifetime.close();
    let concurrentSettled = false;
    const concurrentClose = lifetime.close().then(() => { concurrentSettled = true; });
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(concurrentSettled).toBe(false);
    releaseCleanup();
    await Promise.all([firstClose, concurrentClose]);
    await lifetime.close();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(retire).not.toHaveBeenCalled();
  });

});

async function rawRequestThroughApplicationTarget(input: Readonly<{
  port: number;
  localCapability: string;
  method: 'DELETE' | 'POST' | 'GET';
  path: string;
  body?: string;
  headers?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
  /** Resolves only when the target ends the stream, also when the client would keep it. */
  connection?: 'close' | 'keep-alive';
}>): Promise<string> {
  const request = [
    `${input.method} ${input.path} HTTP/1.1`,
    'Host: 127.0.0.1',
    `Connection: ${input.connection ?? 'close'}`,
    ...Object.entries(input.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
    ...(input.body === undefined
      ? ['Content-Length: 0']
      : ['Content-Type: application/json', `Content-Length: ${Buffer.byteLength(input.body)}`]),
    '',
    input.body ?? '',
  ].join('\r\n');
  return await new Promise<string>((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: input.port });
    const abort = () => socket.destroy();
    input.signal?.addEventListener('abort', abort, { once: true });
    if (input.signal?.aborted) abort();
    const chunks: Buffer[] = [];
    socket.once('connect', () => {
      socket.write(input.localCapability, 'ascii');
      socket.write(request, 'utf8');
    });
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.once('error', reject);
    socket.once('close', () => {
      input.signal?.removeEventListener('abort', abort);
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

/** Takes one complete HTTP/1.1 response off the front of `buffer`, framed by
 * Content-Length or chunked encoding, or returns null while it is partial. */
function takeHttpResponse(buffer: Buffer): Readonly<{ response: string; rest: Buffer }> | null {
  const headerEnd = buffer.indexOf('\r\n\r\n');
  if (headerEnd < 0) return null;
  const head = buffer.subarray(0, headerEnd).toString('latin1');
  const bodyStart = headerEnd + 4;
  const contentLength = /\r\ncontent-length:\s*(\d+)/iu.exec(head);
  let end = bodyStart;
  if (contentLength) {
    end = bodyStart + Number(contentLength[1]);
    if (buffer.length < end) return null;
  } else if (/\r\ntransfer-encoding:\s*chunked/iu.test(head)) {
    const terminator = buffer.indexOf('\r\n0\r\n\r\n', headerEnd);
    if (terminator < 0) return null;
    end = terminator + '\r\n0\r\n\r\n'.length;
  }
  return { response: buffer.subarray(0, end).toString('utf8'), rest: buffer.subarray(end) };
}

/** Sequential requests on one application stream: each is written only after
 * the previous response has fully arrived, and the socket stays open between
 * them. `before` runs between responses, e.g. to edit Home state. */
async function keepAliveRequestsThroughApplicationTarget(input: Readonly<{
  port: number;
  localCapability: string;
  steps: ReadonlyArray<Readonly<{ method?: 'GET' | 'POST'; path: string; body: string; headers?: Readonly<Record<string, string>>; before?: () => void }>>;
}>): Promise<string[]> {
  const socket = connect({ host: '127.0.0.1', port: input.port });
  await once(socket, 'connect');
  socket.write(input.localCapability, 'ascii');
  let buffer: Buffer = Buffer.alloc(0);
  let waiting: (() => void) | null = null;
  let closed = false;
  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    waiting?.();
  });
  socket.once('close', () => {
    closed = true;
    waiting?.();
  });
  const nextResponse = async (): Promise<string> => {
    for (;;) {
      const taken = takeHttpResponse(buffer);
      if (taken) {
        buffer = taken.rest;
        return taken.response;
      }
      if (closed) throw new Error('application stream closed before a complete response');
      await new Promise<void>((resolve) => { waiting = resolve; });
      waiting = null;
    }
  };
  const responses: string[] = [];
  try {
    for (const [index, step] of input.steps.entries()) {
      step.before?.();
      socket.write([
        `${step.method ?? 'POST'} ${step.path} HTTP/1.1`,
        'Host: 127.0.0.1',
        `Connection: ${index === input.steps.length - 1 ? 'close' : 'keep-alive'}`,
        'Content-Type: application/json',
        `Content-Length: ${Buffer.byteLength(step.body)}`,
        ...Object.entries(step.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
        '',
        step.body,
      ].join('\r\n'), 'utf8');
      responses.push(await nextResponse());
    }
  } finally {
    socket.destroy();
  }
  return responses;
}

const keptStreamRun = { kind: 'execution_run' as const, executionRunId: 'kept-stream-run' };

const homeKey = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
const homeTrustRoots = [{ keyId: 'home', publicKey: Buffer.from(homeKey.publicKey).toString('base64url') }];
const signBrokerAuthority = <Payload extends SignedProviderBrokerRouteGrantV1['payload']>(payload: Payload) => ({
  payload,
  signature: {
    alg: 'Ed25519' as const,
    keyId: 'home',
    valueBase64Url: Buffer.from(tweetnacl.sign.detached(
      Buffer.from(createProviderBrokerRouteGrantSigningInputV1(payload)),
      homeKey.secretKey,
    )).toString('base64url'),
  },
});
const signedAuthority = (payload: SignedProviderBrokerModelRouteGrantV1['payload'] = authority.payload) =>
  signBrokerAuthority(payload);

/** The target's real machine/1 admission route in front of the real broker
 * runtime; each call admits one new carrier stream. */
function startBrokerAdmission(
  runtime: Awaited<ReturnType<typeof startDaemonProviderBrokerRuntime>>,
  nowMs: number | (() => number),
  handshake?: IrohProviderBrokerHandshake,
  resolveTrustRoots?: () => typeof homeTrustRoots,
) {
  const admission = createPeerMediationLoopbackApp({
    nowMs: typeof nowMs === 'number' ? () => nowMs : nowMs,
    expected: {
      accountId: 'custodian-account',
      machineId: 'broker-machine',
      flowKind: 'bounded_transfer',
      routeKind: 'loopback_direct',
      endpointFingerprint: 'unused',
    },
    trustRoots: homeTrustRoots,
    irohMachineAdmission: {
      localEndpointId: authority.payload.target.endpointId,
      role: 'acceptor',
      allowedFlows: [],
      resolveTrustRoots,
      resolveApplicationTarget: () => null,
      resolveProviderBrokerApplicationTarget: runtime.resolveProviderBrokerApplicationTarget,
    },
  });
  closeTasks.push(async () => { await admission.close(); });
  return async (remoteEndpointId: string = authority.payload.initiator.endpointId) => {
    const response = await admission.inject({
      method: 'POST',
      url: IROH_MACHINE_ADMISSION_PATH,
      headers: { [IROH_MACHINE_REMOTE_ENDPOINT_HEADER]: remoteEndpointId },
      payload: handshake ?? { v: 1, kind: 'provider_broker', authority: signedAuthority() },
    });
    return {
      statusCode: response.statusCode,
      port: Number(response.headers[IROH_MACHINE_APPLICATION_PORT_HEADER.toLowerCase()]),
      localCapability: String(response.headers[IROH_MACHINE_APPLICATION_CAPABILITY_HEADER.toLowerCase()]),
    };
  };
}

it('serves only finite GitHub watcher reads through the signed machine/1 broker path', async () => {
  const { GITHUB_CHECKS_QUERY } = await import('../../../../../packages/plugins/scm-github/src/triage/checksQuery');
  const refuseModelPath = (): never => { throw new Error('Unexpected model or local default access'); };
  const github = GITHUB_BROKER_WATCHER_V1;
  const githubAccount = { service: github.service, accountId: 'custodian-github' };
  const source = { v: 1, kind: 'connected_account', target: { kind: 'account', account: githubAccount }, credentialIncarnation: 'github-row' } as const;
  const purpose = { consumer: { pluginId: github.service.pluginId, localId: github.attemptActionId }, purpose: github.purposeId };
  const grant: SignedProviderBrokerWatcherRouteGrantV1 = signBrokerAuthority({
    v: 1, scope: 'automation_event_watcher', grantId: 'watcher-grant', aud: authority.payload.aud,
    teamId: authority.payload.teamId, resourceId: authority.payload.resourceId,
    initiator: authority.payload.initiator, target: authority.payload.target, issuedAt: 100, expiresAt: 200,
    resourceRevision: 7, source, activationBinding: 'f'.repeat(64), consumer: { occurrenceId: 'active-watcher', purpose },
  });
  const bindingOwner = createConnectedAccountPurposeBindingOwner({
    store: { read: refuseModelPath, update: refuseModelPath, subscribe: () => ({ dispose() {} }) },
    selectTarget: refuseModelPath,
    async resolveTarget(target) {
      if (target.kind !== 'account' || target.account.accountId !== githubAccount.accountId) return null;
      return { displayName: 'Custodian GitHub', account: githubAccount };
    },
    async materializeAccount({ account, request }) {
      expect(account).toEqual(githubAccount);
      expect(request).toEqual({ kind: 'httpHeaders', origin: 'https://api.github.com', headerNames: ['authorization'] });
      return { kind: 'httpHeaders', headers: { Authorization: 'Bearer custodian-fixture-only' } };
    },
    projectTargetAccounts: refuseModelPath,
    assertTargetAccountMaterializable: async () => {},
  });
  const upstream: string[] = [];
  const previewPullRequestPath = '/repos/acme/widgets/pulls/42';
  let observedPullRequestId = 1278945;
  const graphQlBodies: unknown[] = [];
  let upstreamStarted!: () => void;
  const waitingForUpstream = new Promise<void>(resolve => { upstreamStarted = resolve; });
  let upstreamCancelled!: () => void;
  const waitingForCancellation = new Promise<void>(resolve => { upstreamCancelled = resolve; });
  let nowMs = 150;
  let shared = true;
  const shareAdmission = createTeamCredentialShareAdmission({ read: async () => ({ mode: 'e2ee', shares: {
    v: 1, kind: 'team_credential_shares', shares: shared ? [{ statement: { v: 1, teamIds: [grant.payload.teamId] },
      resourceId: grant.payload.resourceId, source: projectTeamCredentialShareSourceV1(source), routes: ['brokered'],
      unencryptedRecipients: false }] : [] } }) });
  const runtime = await startDaemonProviderBrokerRuntime({
    machineId: 'broker-machine', resolveTrustRoots: () => homeTrustRoots, nowMs: () => nowMs, shareAdmission,
    resolveRequestPolicy: refuseModelPath, admitRequest: refuseModelPath, authorizeModelCatalog: refuseModelPath,
    sourceOwner: createTeamCredentialBrokerSourceOwner({ machineId: 'broker-machine',
      custody: { retire: async () => true }, selectConnectedServicesSourceMember: refuseModelPath,
      openConnectedServicesSource: refuseModelPath, openProviderConnectionSource: refuseModelPath }),
    createRequestId: (() => { let id = 0; return () => 'watcher-read-' + ++id; })(),
    watcherReads: createTeamCredentialBrokerWatcherRead({
      purposeBindings: { ...bindingOwner, owner: bindingOwner },
      httpAdapter: {
        openWebSocket: refuseModelPath,
        async request(request, options) {
          const headers = new Headers(request.headers);
          expect(headers.get('authorization')).toBe('Bearer custodian-fixture-only');
          expect(headers.get('cookie')).toBeNull();
          if (request.url === 'https://api.github.com/graphql') {
            expect(request.method).toBe('POST');
            expect(headers.get('content-type')).toBe('application/json');
            graphQlBodies.push(JSON.parse(new TextDecoder().decode(request.body)));
            return { finalUrl: request.url, status: 200, headers: {},
              body: new TextEncoder().encode('{"data":{"repository":null}}') };
          }
          if (request.url.endsWith('/pending_deployments')) {
            upstreamStarted();
            const signal = options?.signal;
            if (!signal) throw new Error('The read must be cancellable');
            return await new Promise((_, reject) => signal.addEventListener('abort', () => {
              upstreamCancelled();
              reject(signal.reason);
            }, { once: true }));
          }
          if (request.url === `https://api.github.com${previewPullRequestPath}`) {
            return { finalUrl: request.url, status: 200, headers: {},
              body: new TextEncoder().encode(JSON.stringify({ id: observedPullRequestId, number: 42 })) };
          }
          upstream.push(request.url);
          const conditional = headers.get('if-none-match') === '"timeline-version"';
          return { finalUrl: request.url, status: conditional ? 304 : 200,
            headers: { etag: '"timeline-version"', 'x-poll-interval': '60', authorization: 'Bearer custodian-fixture-only' },
            body: conditional ? new Uint8Array() : new TextEncoder().encode('[{"id":"101"}]') };
        },
      },
    }),
  });
  closeTasks.push(runtime.close);
  const admit = startBrokerAdmission(runtime, () => nowMs, { v: 1, kind: 'provider_broker', authority: grant });
  const target = await admit();
  expect(target).toMatchObject({ statusCode: 204, port: expect.any(Number) });
  expect((await admit('d'.repeat(64))).statusCode).toBe(403);
  const otherResource = signBrokerAuthority({ ...grant.payload, resourceId: 'other-resource' });
  const headers = { authorization: `Bearer ${encodeProviderBrokerAuthorityV1(grant)}`, cookie: 'worker-cookie' };
  const path = '/v1/repos/acme/widgets/events?per_page=100';
  const initial = await rawRequestThroughApplicationTarget({ ...target, method: 'GET', path, headers });
  expect(initial).toMatch(/^HTTP\/1\.1 200/);
  expect(initial).toContain('[{"id":"101"}]');
  expect(initial).toMatch(/x-poll-interval: 60/i);
  expect(initial).not.toContain('custodian-fixture-only');
  const conditional = await rawRequestThroughApplicationTarget({ ...(await admit()), method: 'GET', path,
    headers: { ...headers, 'if-none-match': '"timeline-version"' } });
  expect(conditional).toMatch(/^HTTP\/1\.1 304/);
  expect(conditional).toMatch(/etag: "timeline-version"/i);
  for (const denied of [
    { method: 'GET', path, headers: { authorization: `Bearer ${encodeProviderBrokerAuthorityV1(otherResource)}` } },
    { method: 'GET', path: '/v1//other.invalid/repos/acme/widgets/events', headers },
    { method: 'GET', path: '/v1/repos/acme/widgets/contents', headers },
    { method: 'POST', path, headers },
  ] as const) {
    expect(await rawRequestThroughApplicationTarget({ ...(await admit()), ...denied })).toMatch(/^HTTP\/1\.1 403/);
  }
  expect(upstream).toEqual(Array(2).fill('https://api.github.com/repos/acme/widgets/events?per_page=100'));
  const previewGrant = signBrokerAuthority({ ...grant.payload, preview: {
    pullRequestId: String(observedPullRequestId), pullRequestPath: previewPullRequestPath,
  } });
  const admitPreview = startBrokerAdmission(runtime, () => nowMs, { v: 1, kind: 'provider_broker', authority: previewGrant });
  const previewHeaders = { authorization: `Bearer ${encodeProviderBrokerAuthorityV1(previewGrant)}` };
  const previewPath = `/v1${previewPullRequestPath}`;
  expect(await rawRequestThroughApplicationTarget({ ...(await admit()), method: 'GET', path: previewPath, headers }))
    .toMatch(/^HTTP\/1\.1 403/);
  expect(await rawRequestThroughApplicationTarget({ ...(await admitPreview()), method: 'GET', path, headers: previewHeaders }))
    .toMatch(/^HTTP\/1\.1 403/);
  expect(await rawRequestThroughApplicationTarget({ ...(await admitPreview()), method: 'GET', path, headers }))
    .toMatch(/^HTTP\/1\.1 403/);
  expect(await rawRequestThroughApplicationTarget({ ...(await admitPreview()), method: 'GET', path: previewPath, headers: previewHeaders }))
    .toMatch(/^HTTP\/1\.1 200/);
  observedPullRequestId += 1;
  const substituted = await rawRequestThroughApplicationTarget({ ...(await admitPreview()), method: 'GET', path: previewPath, headers: previewHeaders });
  expect(substituted).toMatch(/^HTTP\/1\.1 403/);
  expect(substituted).not.toContain(String(observedPullRequestId));
  const renewed = signBrokerAuthority({ ...grant.payload, grantId: 'renewed-watcher-grant', issuedAt: 200, expiresAt: 300 });
  const forged = { ...renewed, signature: grant.signature };
  const otherActivation = signBrokerAuthority({ ...renewed.payload, activationBinding: 'a'.repeat(64) });
  const withBearer = (signed: SignedProviderBrokerWatcherRouteGrantV1) => ({ authorization: `Bearer ${encodeProviderBrokerAuthorityV1(signed)}` });
  const responses = await keepAliveRequestsThroughApplicationTarget({ ...(await admit()), steps: [
    { method: 'GET', path, body: '', headers },
    { method: 'GET', path, body: '', headers: withBearer(renewed), before: () => { nowMs = 200; } },
    { method: 'GET', path, body: '', headers: withBearer(forged) },
    { method: 'GET', path, body: '', headers: withBearer(otherActivation) },
    { method: 'GET', path, body: '', headers },
  ] });
  expect(responses.map(response => /^HTTP\/1\.1 (\d+)/u.exec(response)?.[1])).toEqual(['200', '200', '403', '403', '403']);
  nowMs = 150;
  const checks = { query: GITHUB_CHECKS_QUERY, variables: {
    owner: 'acme', name: 'widgets', number: 42, cursor: null, includeSummary: false, includeOutput: false,
  } };
  for (const denied of [
    { ...checks, query: `${GITHUB_CHECKS_QUERY}\nquery Viewer { viewer { login } }` },
    { ...checks, query: 'mutation { unknown }' },
    { ...checks, operationName: 'Checks' },
    { ...checks, variables: { ...checks.variables, includeOutput: true } },
    { ...checks, variables: { ...checks.variables, includeSummary: true } },
    { ...checks, variables: { ...checks.variables, number: 0 } },
    { ...checks, variables: { ...checks.variables, cursor: { value: 'next' } } },
    { ...checks, variables: { ...checks.variables, extra: true } },
  ]) {
    expect(await rawRequestThroughApplicationTarget({ ...(await admit()), method: 'POST', path: '/v1/graphql',
      headers, body: JSON.stringify(denied) })).toMatch(/^HTTP\/1\.1 403/);
  }
  const continuation = { ...checks, variables: { ...checks.variables, cursor: 'opaque-next-page' } };
  for (const body of [checks, continuation]) {
    const response = await rawRequestThroughApplicationTarget({ ...(await admit()), method: 'POST', path: '/v1/graphql',
      headers, body: JSON.stringify(body) });
    expect(response).toMatch(/^HTTP\/1\.1 200/);
    expect(response).toContain('{"data":{"repository":null}}');
  }
  expect(graphQlBodies).toEqual([checks, continuation]);
  const cancellation = new AbortController();
  const pending = rawRequestThroughApplicationTarget({ ...(await admit()), method: 'GET',
    path: '/v1/repos/acme/widgets/actions/runs/501/pending_deployments', headers, signal: cancellation.signal });
  await waitingForUpstream;
  cancellation.abort();
  await pending;
  await waitingForCancellation;
  // Every watcher read checks the owner's record, on an open connection too.
  const readsBeforeEnd = upstream.length;
  const ended = await keepAliveRequestsThroughApplicationTarget({ ...(await admit()), steps: [
    { method: 'GET', path, body: '', headers },
    { method: 'GET', path, body: '', headers, before: () => { shared = false; shareAdmission.invalidate(); } },
  ] });
  expect(ended.map(response => /^HTTP\/1\.1 (\d+)/u.exec(response)?.[1])).toEqual(['200', '403']);
  expect(ended[1]).toContain('share_again_required');
  expect(upstream).toHaveLength(readsBeforeEnd + 1);
  nowMs = 200;
  expect((await admit()).statusCode).toBe(403);
});

describe('Provider-broker release after grant expiry (machine/1 admission + broker runtime)', () => {
  it.each(['resource_test', 'private'] as const)('retains a failed exact source open through the %s application response', async (ingress) => {
    const diagnostics = vi.spyOn(logger, 'warnLocalFile');
    closeTasks.push(async () => { diagnostics.mockRestore(); });
    const unused = (): never => { throw new Error('Source refusal reached a Provider effect'); };
    const custody = createManagedProviderExplicitStartCustody({ machineId: 'broker-machine', happyHomeDir: '/unreached-source' });
    const bindings = createConnectedAccountPurposeBindingOwner({
      store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
      selectTarget: unused, resolveTarget: async () => null,
      materializeAccount: unused, projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
    });
    const sourceOwner = createTeamCredentialBrokerSourceOwner({
      machineId: 'broker-machine', custody,
      selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect({
        withRegistry: async read => await read(createBrokerProviderRegistry()), resolveBindingIntentSelection: bindings.resolveBindingIntentSelection,
      }),
      openConnectedServicesSource: createConnectedServicesBrokerSourceOpen({
        withRegistry: async read => await read(createBrokerProviderRegistry()), resolveBindingIntentSelection: bindings.resolveBindingIntentSelection, custody,
      }),
      openProviderConnectionSource: unused,
    });
    const binding = { v: 1 as const, kind: 'resource_test' as const, teamId: 'team-1', resourceId: 'resource-1',
      actorAccountId: 'custodian-account', requestId: 'source-refusal', expectedResourceRevision: 7,
      application: authority.payload.application, source };
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission: plainShareAdmission(), machineId: 'broker-machine', resolveTrustRoots: () => homeTrustRoots, nowMs: () => 150,
      createRequestId: () => 'source-refusal', resolveRequestPolicy: async () => ({ resourceRevision: 7,
        sourceRevision: authority.payload.sourceRevision, application: binding.application, source, policy: null,
        modelCatalog: { models: [{ id: 'gpt-5' }], resolveModel: id => ({ id: id }) } }),
      admitRequest: unused, authorizeModelCatalog: async () => ({ ok: true,
        requestPolicySnapshot: { resourceRevision: 7, source, policy: null } }),
      resolveResourceTestRequestPolicy: async () => ({ resourceRevision: 7, application: binding.application, policy: null,
        modelCatalog: { models: [{ id: 'gpt-5' }], resolveModel: id => ({ id: id }) } }),
      admitResourceTestRequest: async () => ({ ok: true, resourceId: binding.resourceId, resourceRevision: 7,
        brokerMachineId: 'broker-machine', source, operation: { kind: 'resource_test', actorAccountId: binding.actorAccountId },
        usageEventId: null, quotaVisible: true }),
      sourceOwner,
    });
    closeTasks.push(runtime.close);
    // Relay authorization is the already-authenticated transport boundary;
    // the real relay/route composition separately verifies its signature.
    const target = ingress === 'private' ? await startBrokerAdmission(runtime, 150)()
      : await runtime.resolveExternalProviderBrokerApplicationTarget({ binding, relayAuthorization: {
      payload: { v: 2, grantId: 'test-grant', accountId: 'custodian-account', targetMachineId: 'broker-machine',
        flowKind: 'provider_broker', routeKind: 'server_relay', tunnelId: 'test-tunnel', relaySocketId: 'test-relay',
        providerBroker: binding, capProfileId: 'server-relay-v1', maxFrameBytes: 65_536, maxIdleMs: 10_000,
        maxDurationMs: 30_000, iat: 100, exp: 200, aud: 'happier-tcp-tunnel-relay-authorization' },
      signature: { alg: 'Ed25519', keyId: 'home', valueBase64Url: 'AA' },
    } });
    if (!target) throw new Error('Resource-test application target absent');
    const response = ingress === 'private' ? await rawRequestThroughApplicationTarget({ ...target, method: 'GET',
      path: PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH, headers: { [PROVIDER_BROKER_MODEL_ID_HEADER]: 'gpt-5' } })
      : await rawRequestThroughApplicationTarget({ ...target, method: 'POST',
      path: TEAM_CREDENTIAL_EXTERNAL_PROVIDER_APPLICATION_HTTP_PATH_V1,
      body: JSON.stringify({ v: 1, kind: 'resource_test', teamId: binding.teamId, resourceId: binding.resourceId,
        requestId: binding.requestId, route: 'responses', method: 'POST', pathAndQuery: '/v1/responses',
        bodyBase64: Buffer.from(JSON.stringify({ model: 'gpt-5', input: 'hello' })).toString('base64') }),
    });
    expect(response).toContain('HTTP/1.1 403');
    const code = ingress === 'private' ? 'resource_unavailable' : 'source_unavailable';
    expect(response).toContain(`x-happier-provider-broker-error-code: ${code}`);
    expect(diagnostics).toHaveBeenCalledWith('[provider-broker-application]', expect.objectContaining({
      stage: 'application_response', code, sourceOpenFailureReason: 'source_selection_unavailable',
    }));
    expect(response).toContain('source_selection_unavailable');
  });

  it.each(['unavailable', 'cancelled'] as const)('admits the personal carrier before private source acquisition (%s Home read)', async outcome => {
    const payload: SignedProviderBrokerRouteGrantV2['payload'] = {
      v: 2, grantId: 'personal-request', aud: 'happier-provider-broker-route-v2', issuedAt: 100, expiresAt: 200,
      homeId: 'home-1', accountId: 'custodian-account', initiatorTokenEpoch: 0,
      source: { kind: 'account_connection', connectionId: ProviderConnectionIdSchema.parse('personal-gateway'),
        expectedConnectionSecurityFingerprint: 'connection-security:v1:test',
        expectedManagedRuntimeBindingFingerprint: 'managed-runtime-binding:v1:test' },
      initiator: { ...authority.payload.initiator, accountId: 'custodian-account' },
      target: authority.payload.target, consumer: authority.payload.consumer, application: authority.payload.application,
    };
    const signed: SignedProviderBrokerRouteGrantV2 = { payload, signature: { alg: 'Ed25519', keyId: 'home',
      valueBase64Url: Buffer.from(tweetnacl.sign.detached(Buffer.from(createProviderBrokerRouteGrantSigningInputV2(payload)), homeKey.secretKey)).toString('base64url') } };
    let catalogReads = 0;
    let homeReadStarted!: (signal: AbortSignal) => void;
    const homeRead = new Promise<AbortSignal>(resolve => { homeReadStarted = resolve; });
    const open = createAccountConnectionBrokerSourceOpen({
      homeId: 'home-1', accountId: 'custodian-account', machineId: 'broker-machine',
      expectedAccountSettingsScopeKey: 'unavailable-source',
      custody: createManagedProviderExplicitStartCustody({ machineId: 'broker-machine', happyHomeDir: '/unreached-source' }),
      withRegistry: async read => await read(createBrokerProviderRegistry()),
      // Private Account storage and Home HTTP are system boundaries. An
      // unavailable catalog must refuse HTTP metadata without closing QUIC.
      getAccountSettingsSnapshot: () => {
        catalogReads++;
        return outcome === 'unavailable' ? null : { source: 'cache', scopeKey: 'unavailable-source',
          settings: AccountSettingsSchema.parse({}), settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [] };
      },
      resolveBindingIntent: async () => { throw new Error('unavailable source resolved credentials'); },
      projectModels: async () => { throw new Error('unavailable source projected models'); },
      admitConsumer: async (_authority, signal) => {
        if (outcome === 'unavailable') return true;
        if (!signal) throw new Error('Home read lacks its stream lifetime');
        homeReadStarted(signal);
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          signal.throwIfAborted();
        });
        return true;
      },
    });
    const runtime = await startDaemonProviderBrokerRuntime({ shareAdmission: plainShareAdmission(), machineId: 'broker-machine', resolveTrustRoots: () => homeTrustRoots,
      nowMs: () => 150, createRequestId: () => 'request-1', resolveRequestPolicy: async () => null,
      admitRequest: async () => ({ ok: false, reasonCode: 'resource_unavailable' }),
      authorizeModelCatalog: async () => ({ ok: false, reasonCode: 'resource_unavailable' }),
      sourceOwner: createTeamCredentialBrokerSourceOwner({ machineId: 'broker-machine', custody: { retire: async () => false },
        selectConnectedServicesSourceMember: async () => null, openConnectedServicesSource: async () => null, openProviderConnectionSource: async () => null }),
      accountConnection: { homeId: 'home-1', accountId: 'custodian-account', open, retire: async () => {} },
    });
    closeTasks.push(runtime.close);
    const admit = startBrokerAdmission(runtime, 150, { v: 2, kind: 'provider_broker', authority: signed });
    expect((await admit('c'.repeat(64))).statusCode).toBe(403);
    expect(catalogReads).toBe(0);
    const stream = await admit();
    expect(stream.statusCode).toBe(204);
    expect(catalogReads).toBe(0);
    const caller = new AbortController();
    const pending = rawRequestThroughApplicationTarget({ ...stream, method: 'GET', path: PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH, signal: caller.signal });
    if (outcome === 'cancelled') {
      const homeSignal = await homeRead;
      expect(homeSignal.aborted).toBe(false);
      caller.abort();
      await vi.waitFor(() => expect(homeSignal.aborted).toBe(true));
      expect(await pending).toBe('');
    } else {
      const metadata = await pending;
      expect(metadata).toContain('HTTP/1.1 403');
      expect(metadata).toContain('resource_unavailable');
      expect(metadata).not.toContain(PROVIDER_BROKER_ENDPOINT_PATH_HEADER);
    }
    expect(catalogReads).toBe(1);
  });

  it.each([{ label: 'expired', nowMs: 60_000 }, { label: 'current release-only', nowMs: 150 }])('admits $label personal authority only to release its own connection consumer', async ({ nowMs }) => {
    const payload: SignedProviderBrokerRouteGrantV2['payload'] = {
      v: 2, grantId: 'personal-release', aud: 'happier-provider-broker-route-v2', issuedAt: 100, expiresAt: 200,
      homeId: 'home-1', accountId: 'custodian-account', initiatorTokenEpoch: 0,
      source: { kind: 'account_connection', connectionId: ProviderConnectionIdSchema.parse('personal-gateway'),
        expectedConnectionSecurityFingerprint: 'connection-security:v1:test',
        expectedManagedRuntimeBindingFingerprint: 'managed-runtime-binding:v1:test' },
      initiator: { ...authority.payload.initiator, accountId: 'custodian-account' },
      target: authority.payload.target, consumer: authority.payload.consumer, application: authority.payload.application,
    };
    const signed: SignedProviderBrokerRouteGrantV2 = { payload, signature: { alg: 'Ed25519', keyId: 'home',
      valueBase64Url: Buffer.from(tweetnacl.sign.detached(Buffer.from(createProviderBrokerRouteGrantSigningInputV2(payload)), homeKey.secretKey)).toString('base64url') } };
    let retired = false;
    let catalogReads = 0;
    const openAccountSource = createAccountConnectionBrokerSourceOpen({
      homeId: 'home-1', accountId: 'custodian-account', machineId: 'broker-machine',
      expectedAccountSettingsScopeKey: 'unreached-release-source',
      custody: createManagedProviderExplicitStartCustody({ machineId: 'broker-machine', happyHomeDir: '/unreached-release-source' }),
      withRegistry: async read => await read(createBrokerProviderRegistry()),
      // Account settings storage and Machine model RPC are genuine external
      // boundaries. Retirement must not even read the catalog, let alone
      // acquire a source through the real canonical opener.
      getAccountSettingsSnapshot: () => { catalogReads++; return null; },
      resolveBindingIntent: async () => { throw new Error('release resolved a credential'); },
      projectModels: async () => { throw new Error('release projected models'); },
      admitConsumer: async () => { throw new Error('release sought fresh Home admission'); },
    });
    const runtime = await startDaemonProviderBrokerRuntime({ shareAdmission: plainShareAdmission(), machineId: 'broker-machine', resolveTrustRoots: () => homeTrustRoots,
      nowMs: () => nowMs, createRequestId: () => 'request-1', resolveRequestPolicy: async () => null,
      admitRequest: async () => ({ ok: false, reasonCode: 'resource_unavailable' }), authorizeModelCatalog: async () => ({ ok: false, reasonCode: 'resource_unavailable' }),
      sourceOwner: createTeamCredentialBrokerSourceOwner({ machineId: 'broker-machine', custody: { retire: async () => false },
        selectConnectedServicesSourceMember: async () => null, openConnectedServicesSource: async () => null, openProviderConnectionSource: async () => null }),
      accountConnection: { homeId: 'home-1', accountId: 'custodian-account',
        open: openAccountSource,
        retire: async () => { retired = true; } },
    });
    closeTasks.push(runtime.close);
    const handshake = { v: 2 as const, kind: 'provider_broker' as const, authority: signed, intent: 'release' as const };
    const admit = startBrokerAdmission(runtime, nowMs, handshake);
    const target = await admit();
    expect(target.statusCode).toBe(204);
    const inference = await rawRequestThroughApplicationTarget({ ...target, method: 'POST', path: '/v1/responses', body: '{}' });
    expect(inference).toContain('HTTP/1.1 403');
    expect(retired).toBe(false);
    expect((await admit('c'.repeat(64))).statusCode).toBe(403);
    const tampered = startBrokerAdmission(runtime, nowMs, { ...handshake, authority: {
      ...signed, payload: { ...payload, source: { ...payload.source, connectionId: ProviderConnectionIdSchema.parse('foreign-connection') } },
    } });
    expect((await tampered()).statusCode).toBe(403);
    expect(retired).toBe(false);
    const releaseStream = await admit();
    expect(releaseStream.statusCode).toBe(204);
    const response = await rawRequestThroughApplicationTarget({ ...releaseStream, method: 'DELETE', path: PROVIDER_BROKER_PRIVATE_CLOSE_PATH });
    expect(response).toContain('HTTP/1.1 204');
    expect(retired).toBe(true);
    expect(catalogReads).toBe(0);
  });
  async function startTarget(nowMs: number) {
    const custodyRetire = vi.fn(async () => true);
    const openConnectedServicesSource = vi.fn(async () => null);
    const resolveRequestPolicy = vi.fn(async () => null);
    const admitRequest = vi.fn();
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission: plainShareAdmission(), machineId: 'broker-machine',
      resolveTrustRoots: () => homeTrustRoots,
      nowMs: () => nowMs,
      resolveRequestPolicy,
      admitRequest,
      authorizeModelCatalog: vi.fn(),
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        machineId: 'broker-machine',
        custody: { retire: custodyRetire },
        selectConnectedServicesSourceMember: async () => null,
        openConnectedServicesSource,
        openProviderConnectionSource: async () => null,
      }),
      createRequestId: () => 'request-1',
    });
    closeTasks.push(runtime.close);
    const admitStream = startBrokerAdmission(runtime, nowMs);
    return { admitStream, custodyRetire, openConnectedServicesSource, resolveRequestPolicy, admitRequest };
  }

  it('retires the exact Session claim over a stream whose original grant has expired', async () => {
    // Long-lived Session: it ends well after its initial handshake TTL.
    const target = await startTarget(authority.payload.expiresAt + 60_000);

    const stream = await target.admitStream();
    expect(stream.statusCode).toBe(204);
    const released = await rawRequestThroughApplicationTarget({
      ...stream,
      method: 'DELETE',
      path: PROVIDER_BROKER_PRIVATE_CLOSE_PATH,
    });

    expect(released).toContain('HTTP/1.1 204');
    expect(target.custodyRetire).toHaveBeenCalledOnce();
    expect(target.custodyRetire).toHaveBeenCalledWith({
      identity: authority.payload.application.implementationIdentity,
      operationClaim: { kind: 'providerBroker', operation: authority.payload.consumer },
    });
  });

  it('admits no release stream for an expired authority presented from another transport endpoint', async () => {
    const target = await startTarget(authority.payload.expiresAt + 60_000);

    const stream = await target.admitStream('c'.repeat(64));

    expect(stream.statusCode).not.toBe(204);
    expect(target.custodyRetire).not.toHaveBeenCalled();
  });

  it('refuses inference on an expired-grant stream before policy, admission or source custody', async () => {
    const target = await startTarget(authority.payload.expiresAt + 60_000);

    const stream = await target.admitStream();
    expect(stream.statusCode).toBe(204);
    const inference = await rawRequestThroughApplicationTarget({
      ...stream,
      method: 'POST',
      path: '/v1/responses',
      body: JSON.stringify({ model: 'gpt-5', input: 'hello' }),
    });

    expect(inference).toContain('HTTP/1.1 403');
    expect(inference).toContain('grant_expired');
    expect(target.resolveRequestPolicy).not.toHaveBeenCalled();
    expect(target.admitRequest).not.toHaveBeenCalled();
    expect(target.openConnectedServicesSource).not.toHaveBeenCalled();
    expect(target.custodyRetire).not.toHaveBeenCalled();
  });

  it('keeps a current grant stream on the ordinary per-request path', async () => {
    const target = await startTarget(authority.payload.issuedAt + 50);

    const stream = await target.admitStream();
    expect(stream.statusCode).toBe(204);
    const inference = await rawRequestThroughApplicationTarget({
      ...stream,
      method: 'POST',
      path: '/v1/responses',
      body: JSON.stringify({ model: 'gpt-5', input: 'hello' }),
    });

    // The ordinary path reaches current request policy (here: unavailable).
    expect(inference).toContain('HTTP/1.1 403');
    expect(inference).not.toContain('grant_expired');
    expect(target.resolveRequestPolicy).toHaveBeenCalledOnce();
  });
});

describe('Provider-broker admission precedes source custody (machine/1 admission + broker runtime)', () => {
  const brokerResource: TeamCredentialResourceSummaryV1 = {
    id: 'resource-1', teamId: 'team-1', custodianAccountId: 'custodian-account',
    sourceOwnerDisplayName: null,
    displayName: { content: { t: 'plain', v: 'Shared Codex' }, recipientEnvelope: null }, enabled: true, revision: 7,
    deliveryPolicy: { preferredAllowedModes: ['brokered'] }, sessionUsePolicy: 'personal_allowed',
    source,
    sourcePresentation: { kind: 'connected_service', service: source.target.account.service },
    directExportSupport: 'unsupported', activeUsageLimitCount: 0,
    requestPolicy: { allowedProtocolKinds: null, allowedModelIds: ['gpt-5'], reasoningEffort: null },
    brokerPlacement: { kind: 'machine', machineId: 'broker-machine' },
    allMembersAllowedRoutes: null,
    groupGrants: [], memberGrants: [], readiness: { kind: 'available' }, recoveryAction: null,
    brokerPresentation: { selectedTarget: null, eligibleTargets: [], selectedPool: null, eligiblePools: [] },
    capabilities: {
      manageAudience: false, managePolicy: false, manageLimits: false, updateBrokerPlacement: false, updateDeliveryPolicy: false,
      narrowDisclosure: false, widenDisclosure: false, refreshDirectMaterial: false,
      disable: false, enable: false, delete: false,
    },
    createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
  };

  async function startRetainedTarget(personal = false, personalCatalogError?: ProviderErrorV1) {
    type Consumer = SignedProviderBrokerModelRouteGrantV1['payload']['consumer'];
    const diagnostics = vi.spyOn(logger, 'warnLocalFile');
    closeTasks.push(async () => { diagnostics.mockRestore(); });
    const unused = (): never => { throw new Error('Unexpected effect boundary'); };
    const managed = createManagedServicesOwner({
      processSupervisorHost: createManagedServiceProcessSupervisorHost({ custodyOwner: 'daemon' }),
      dependencies: unused,
      resolveScope: scope => scope,
    });
    const operationKey = (operation: TeamCredentialBrokerOperation) => JSON.stringify({ kind: 'providerBroker', operation });
    const claim = (operation: TeamCredentialBrokerOperation) => ({
      operationId: operationKey(operation),
      pluginId: authority.payload.application.implementationIdentity.pluginId,
      contributionQualifiedId: `${authority.payload.application.implementationIdentity.pluginId}/providers/${authority.payload.application.implementationIdentity.localId}`,
    });
    const consumers = new Map<string, boolean>();
    const homeReads: string[] = [];
    const streamChecks: string[] = [];
    const children = new Map<string, { current: boolean; starts: number; cleanupAttempts: number; cleanupFailures: number }>();
    let endConsumerOnRequest = false;
    let failCleanupOnRequest = false;
    let homeUnavailable = false;
    let onChildRetired = () => {};
    let resourceRevision = brokerResource.revision;
    let activeJobFingerprint = authority.payload.brokerPlacementFingerprint;
    let issuedJobFingerprint = activeJobFingerprint;
    let catalogRevision = authority.payload.sourceRevision;
    let catalogReads = 0;
    let requestPolicyRefreshes = 0;
    let sourceProjectionReads = 0;
    let homeAdmissions = 0;
    let catalogAuthorizations = 0;
    let resourceReads = 0;
    let trustRootsAvailable = true;
    let trustRootReads = 0;
    // The provider's raw catalog is the effect boundary. Both the request
    // policy and source adapter consume their real production owners below.
    const readRawCatalog = (): ProviderSourceModelCatalogResult => ({
      status: 'success', catalogs: [{ application: authority.payload.application, sourceRevision: catalogRevision,
        rows: [{ id: 'gpt-5', name: 'GPT' }, { id: 'denied-model', name: 'Denied' }].map(descriptor => ({
          application: authority.payload.application, descriptor,
          sources: { manual: false, static: true, probe: false }, confidence: 'verified_static',
          compatibility: { result: { status: 'verified', selectedProtocol: 'openai-responses',
            evidence: { sourceUrls: ['https://example.test'], verifiedAt: '2026-10-09' } },
            compatibilityFingerprint: 'compatibility:v1:retained', confirmed: false },
          endpointHealth: 'not_checked', catalog: { stale: false }, loadState: 'unknown', visibility: 'visible' })),
      }],
    });
    // The source custody port uses the real managed semantic/join owner. The
    // already-authorized child process and Home HTTP are the effect boundaries.
    const custody: ManagedProviderExplicitStartCustody = {
      async acquire(input) {
        const operation = input.operationClaim.operation;
        const key = operationKey(operation);
        const joined = await managed.runManagedProviderExplicitStart({
          ...claim(operation), occurrenceId: 'provider-occurrence', purposeBindingsEqualityKey: 'exact-connected-account',
          lifecycleKind: 'providerBroker', signal: input.signal, isCurrent: input.isAuthorizationCurrent,
          ...(input.revalidateRetainedCurrentness ? { revalidateRetainedCurrentness: input.revalidateRetainedCurrentness } : {}),
          establish: async () => {
            const child = { current: true, starts: (children.get(key)?.starts ?? 0) + 1, cleanupAttempts: 0, cleanupFailures: 0 };
            children.set(key, child);
            return { status: 'running', projection: {
              access: { endpointUrl: () => 'http://127.0.0.1:43120/v1', request: async () => {
                if (!child.current) throw new Error('Retired child reached');
                if (endConsumerOnRequest) consumers.set(key, false);
                if (failCleanupOnRequest) child.cleanupFailures = 1;
                return { ok: true, status: 200, statusText: 'OK', headers: {}, body: null };
              } },
              isCurrent: () => child.current,
              cleanup: async () => {
                child.cleanupAttempts++;
                if (child.cleanupFailures > 0) { child.cleanupFailures--; throw new Error('Child cleanup unavailable'); }
                child.current = false;
                onChildRetired();
              },
            } };
          },
        });
        return joined.status === 'established' ? joined.value.projection : null;
      },
      retire: async input => await managed.retireManagedProviderExplicitStart(claim(input.operationClaim.operation)),
      retireExternalApiKey: unused,
      revalidateRetainedClaims: async (signal, selector, invalidation) => {
        if (selector) streamChecks.push(operationKey(selector.operationClaim.operation));
        return await managed.revalidateManagedProviderExplicitStarts(
          signal, selector ? claim(selector.operationClaim.operation) : undefined, invalidation,
        );
      },
      retireAll: async () => await managed.retireManagedProviderExplicitStarts('providerBroker'),
    };
    closeTasks.push(async () => { await custody.retireAll(); });
    const bindings = createConnectedAccountPurposeBindingOwner({
      store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
      selectTarget: unused, resolveTarget: async () => ({ displayName: 'Account', account: source.target.account }),
      materializeAccount: unused, projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
    });
    const sourceOwner = createTeamCredentialBrokerSourceOwner({
      machineId: 'broker-machine', custody,
      selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect({
        withRegistry: async read => await read(createBrokerProviderRegistry()), resolveBindingIntentSelection: bindings.resolveBindingIntentSelection,
      }),
      openConnectedServicesSource: createConnectedServicesBrokerSourceOpen({
        withRegistry: async read => await read(createBrokerProviderRegistry()),
        resolveBindingIntentSelection: bindings.resolveBindingIntentSelection, custody,
        readModelProjection: async () => { sourceProjectionReads++; return readRawCatalog(); },
      }),
      openProviderConnectionSource: unused,
    });
    let personalAuthority: SignedProviderBrokerRouteGrantV2 | null = null;
    let personalOpenFailure: unknown;
    const personalConnection = personal ? (() => {
      const base = createBrokerProviderRegistry();
      const registry = { providersByContributionKey: new Map([...base.providersByContributionKey].map(([key, contribution]) => [key, {
        ...contribution, definition: ProviderContributionV1Schema.parse({ ...contribution.definition,
          connectedAccounts: [],
          managedRuntime: { ...contribution.definition.managedRuntime, sharing: 'connectionMachine',  } }),
      }])) };
      const connectionId = ProviderConnectionIdSchema.parse('personal-retained-source');
      const initial = ProviderSettingsV1Schema.parse({ ...DEFAULT_PROVIDER_SETTINGS_V1, connections: [{
        v: 1, id: connectionId, source: { kind: 'contribution', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' },
        deployment: { kind: 'managedLocal' }, role: 'default', displayName: 'Gateway', displayNameMode: 'automatic',
        revision: 1, createdAt: 1, updatedAt: 1, gatewayPlacement: { kind: 'machine', machineId: 'broker-machine' },
      }] });
      const resolve = (settings: typeof initial) => resolveProviderConnectionForMachine({ connectionId,
        machineId: 'broker-machine', providerSettings: settings, registry, dnsEvidenceByEndpointUrl: new Map() });
      const resolved = resolve(initial);
      if (resolved.status !== 'resolved') throw new Error('Personal source unresolved');
      const settings = ProviderSettingsV1Schema.parse({ ...initial, machineGrants: [{ v: 1, connectionId,
        machineId: 'broker-machine', connectionSecurityFingerprint: resolved.record.connectionSecurityFingerprint,
        endpointSetFingerprint: resolved.record.endpointSetFingerprint, confirmedAt: 1 }] });
      const admitted = resolve(settings);
      if (admitted.status !== 'resolved' || admitted.record.deployment.kind !== 'managedLocal') throw new Error('Personal source unavailable');
      const application = projectProviderBrokerApplication({ connection: admitted.record,
        agentTargetKey: 'agent:happier.agent.codex/codex', protocol: authority.payload.application.protocol });
      if (!application) throw new Error('Personal application unavailable');
      const { catalog, defaults } = splitProviderSettingsV1(settings);
      const credentials = { token: 'retained-personal-catalog', encryption: null };
      const scopeKey = resolveAccountSettingsScopeKey(credentials);
      setActiveAccountSettingsSnapshot({ source: 'cache', scopeKey, settingsVersion: 1,
        loadedAtMs: 1, settingsSecretsReadKeys: [], savedSecretResources: [], savedSecretCatalogState: 'ready',
        settings: AccountSettingsSchema.parse({ providerDefaultModelSelectionsByAgentTargetKeyV1: defaults }),
        providerConnectionsCatalog: { status: 'ready', revision: 1, catalog } });
      let readCatalog = async () => catalog;
      // Home HTTP is the boundary; refresh, loading publication, and source
      // revalidation all run through their production owners.
      const catalogHttp = vi.spyOn(axios, 'get').mockImplementation(async url => {
        const path = new URL(String(url)).pathname;
        if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
          mode: 'plain', version: 1, settingsVersion: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 } };
        if (path === '/v1/account/entity-rows/provider-connections') return { status: 200, data: {
          status: 'present', revision: 2, content: { t: 'plain', v: await readCatalog() } } };
        throw new Error(`Unexpected personal catalog HTTP boundary: ${path}`);
      });
      closeTasks.push(async () => { catalogHttp.mockRestore(); });
      const payload: SignedProviderBrokerRouteGrantV2['payload'] = { v: 2, grantId: 'personal-retained-grant',
        aud: 'happier-provider-broker-route-v2', issuedAt: 100, expiresAt: 200, homeId: 'home-1', accountId: 'custodian-account',
        initiatorTokenEpoch: 0, initiator: { ...authority.payload.initiator, accountId: 'custodian-account' },
        target: authority.payload.target, consumer: authority.payload.consumer, application,
        source: { kind: 'account_connection', connectionId,
          expectedConnectionSecurityFingerprint: admitted.record.connectionSecurityFingerprint,
          expectedManagedRuntimeBindingFingerprint: createProviderManagedRuntimeBindingFingerprintV1({
            implementationIdentity: admitted.record.deployment.implementationIdentity,
            managedRuntime: admitted.record.deployment.managedRuntime, purposeBindings: { v: 1, bindings: [] },
          }) },
      };
      personalAuthority = { payload, signature: { alg: 'Ed25519', keyId: 'home', valueBase64Url: Buffer.from(tweetnacl.sign.detached(
        Buffer.from(createProviderBrokerRouteGrantSigningInputV2(payload)), homeKey.secretKey,
      )).toString('base64url') } };
      const open = createAccountConnectionBrokerSourceOpen({ homeId: 'home-1', accountId: 'custodian-account',
        machineId: 'broker-machine', expectedAccountSettingsScopeKey: scopeKey, custody,
        withRegistry: async read => await read(registry),
        getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
        resolveBindingIntent: unused,
        admitConsumer: async signed => {
          const key = operationKey(signed.payload.consumer);
          homeReads.push(key);
          return revalidateExternalProviderBrokerAuthorization(consumers.get(key) === true
            ? { ok: true } : { ok: false, reasonCode: 'resource_forbidden' });
        },
        projectModels: async () => personalCatalogError ? { status: 'error', error: personalCatalogError }
          : DaemonProviderModelProjectionResponseV1Schema.parse({ status: 'success', agentTargetKey: application.agentTargetKey,
          groups: [{ connectionId, providerName: 'Gateway', connectionName: 'Gateway', connectionRole: 'default',
            connectionDisplayNameMode: 'automatic', connectionRevision: 1,
            sourceAuthority: { provider: { identity: application.implementationIdentity, definitionRevision: 1 },
              connectionSecurityFingerprint: admitted.record.connectionSecurityFingerprint }, authorization: { authorized: true },
            modelLoadAction: 'descriptor_absent', manualModelPolicy: 'allowed', supportsFreeformModelIds: false,
            suppressedConnectedServiceIds: [], rows: [{ ref: { agentTargetKey: application.agentTargetKey, providerConnectionId: connectionId, modelId: 'gpt-5' },
              descriptor: { id: 'gpt-5', name: 'GPT' }, application, sources: { manual: false, static: false, probe: true }, confidence: 'probe',
              compatibility: { result: { status: 'verified', selectedProtocol: application.protocol,
                evidence: { sourceUrls: ['https://example.test'], verifiedAt: '2026-10-09' } },
                compatibilityFingerprint: 'compatibility:v1:retained', confirmed: false },
              endpointHealth: 'not_checked', catalog: { stale: false }, loadState: 'unknown', visibility: 'visible' }] }],
        }),
      });
      return { homeId: 'home-1', accountId: 'custodian-account',
        refreshCatalog: (read: typeof readCatalog = async () => catalog) => {
          readCatalog = read;
          return refreshActiveProviderConnectionsCatalog({ credentials }, { afterChange: true });
        },
        removeConnection: () => splitProviderSettingsV1(DEFAULT_PROVIDER_SETTINGS_V1).catalog,
        open: async (request: Parameters<typeof open>[0]) => {
          try { return await open(request); } catch (error) { personalOpenFailure = error; throw error; }
        },
        retire: async ({ authority: signed }: { authority: SignedProviderBrokerRouteGrantV2 }) => await retireAccountConnectionBrokerSource({
          homeId: 'home-1', accountId: 'custodian-account', machineId: 'broker-machine', custody, authority: signed,
        }),
      };
    })() : null;
    const shareAdmission = plainShareAdmission();
    const runtimeInput = {
      shareAdmission,
      machineId: 'broker-machine', resolveTrustRoots: () => { trustRootReads++; return trustRootsAvailable ? homeTrustRoots : []; }, nowMs: () => 150,
      createRequestId: () => 'retained-request',
      ...(personalConnection ? { accountConnection: personalConnection } : {}),
      resolveRequestPolicy: async ({ authority: signed, request, authorizedResource }: Parameters<Parameters<typeof startDaemonProviderBrokerRuntime>[0]['resolveRequestPolicy']>[0]) => await resolveTeamCredentialBrokerRequestPolicy({
        machineId: 'broker-machine', authority: signed, signal: request.signal ?? new AbortController().signal, shareAdmission,
        ...(authorizedResource ? { authorizedResource } : {}),
        readResource: async () => { resourceReads++; return { ...brokerResource, revision: resourceRevision }; },
        readSourceModelCatalogs: async ({ refreshPolicy }) => {
          catalogReads++;
          if (refreshPolicy !== 'current_only') requestPolicyRefreshes++;
          return readRawCatalog();
        },
      }),
      admitRequest: async (request: Parameters<Parameters<typeof startDaemonProviderBrokerRuntime>[0]['admitRequest']>[0]) => {
        homeAdmissions++;
        if (request.authority.payload.brokerPlacementFingerprint !== activeJobFingerprint
          || request.expectedResourceRevision !== resourceRevision) {
          return { ok: false as const, reasonCode: 'resource_changed' as const };
        }
        return { ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source,
          operation: request.authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true };
      },
      authorizeModelCatalog: async (request: Parameters<Parameters<typeof startDaemonProviderBrokerRuntime>[0]['authorizeModelCatalog']>[0]) => {
        catalogAuthorizations++;
        if (request.authorization.kind !== 'private'
          || request.authorization.authority.payload.brokerPlacementFingerprint !== activeJobFingerprint) {
          return { ok: false as const, reasonCode: 'operation_not_current' as const };
        }
        return { ok: true as const, ...(request.expectedResourceRevision === undefined
          ? { requestPolicySnapshot: { resourceRevision, source, policy: brokerResource.requestPolicy } } : {}) };
      }, sourceOwner,
    };
    const runtime = await startDaemonProviderBrokerRuntimeWithCustody({
      runtime: runtimeInput, custody,
      apiMachine: { onManagedProviderRetainedCurrentnessInvalidation: () => () => {} },
    });
    closeTasks.push(runtime.close);
    let streamGrantId = 0;
    const streamHandshake = (consumer: Consumer = authority.payload.consumer, expired = false) => {
      const occurrence = consumer.kind === 'execution_run' ? { executionRunOccurrenceId: 'run-occurrence-1' } : {};
      if (personalAuthority) {
        const payload = { ...personalAuthority.payload, consumer, ...occurrence, ...(expired ? { expiresAt: 149 } : {}) };
        const signed: SignedProviderBrokerRouteGrantV2 = { payload, signature: { alg: 'Ed25519', keyId: 'home',
          valueBase64Url: Buffer.from(tweetnacl.sign.detached(
            Buffer.from(createProviderBrokerRouteGrantSigningInputV2(payload)), homeKey.secretKey,
          )).toString('base64url') } };
        return { v: 2 as const, kind: 'provider_broker' as const, authority: signed };
      }
      const signed = signedAuthority({ ...authority.payload, grantId: `retained-grant-${++streamGrantId}`,
        consumer, ...occurrence, brokerPlacementFingerprint: issuedJobFingerprint });
      return { v: 1 as const, kind: 'provider_broker' as const, authority: signed };
    };
    const admitStream = async (consumer: Consumer = authority.payload.consumer, expired = false) => {
      const key = operationKey(consumer);
      if (!consumers.has(key)) consumers.set(key, true);
      return await startBrokerAdmission(runtime, 150, streamHandshake(consumer, expired), runtimeInput.resolveTrustRoots)();
    };
    /** Only a Run keeps its stream between requests; a Session's ends after each answer. */
    const requestsOnOneStream = async (steps: Parameters<typeof keepAliveRequestsThroughApplicationTarget>[0]['steps']) => {
      const target = await admitStream(keptStreamRun);
      expect(target.statusCode).toBe(204);
      return await keepAliveRequestsThroughApplicationTarget({ ...target, steps });
    };
    const infer = async (consumer: Consumer = authority.payload.consumer, expectedResponse = 'HTTP/1.1 200') => {
      const key = operationKey(consumer);
      if (!consumers.has(key)) consumers.set(key, true);
      const target = await admitStream(consumer);
      expect(target.statusCode).toBe(204);
      const response = await rawRequestThroughApplicationTarget({ ...target, method: 'POST', path: '/v1/responses',
        body: JSON.stringify({ model: 'gpt-5', input: 'hello' }) });
      expect(response, JSON.stringify(diagnostics.mock.calls) + String(personalOpenFailure)).toContain(expectedResponse);
      return target;
    };
    const openInferenceStream = async () => {
      consumers.set(operationKey(authority.payload.consumer), true);
      const target = await admitStream();
      expect(target.statusCode).toBe(204);
      const socket = connect({ host: '127.0.0.1', port: target.port });
      closeTasks.push(async () => { socket.destroy(); });
      await once(socket, 'connect');
      let buffer: Buffer = Buffer.alloc(0);
      const response = new Promise<string>((resolve, reject) => {
        socket.once('error', reject);
        socket.on('data', (chunk: Buffer) => {
          buffer = Buffer.concat([buffer, chunk]);
          const parsed = takeHttpResponse(buffer);
          if (parsed) resolve(parsed.response);
        });
      });
      const body = JSON.stringify({ model: 'gpt-5', input: 'hello' });
      socket.write(target.localCapability, 'ascii');
      socket.write(['POST /v1/responses HTTP/1.1', 'Host: 127.0.0.1', 'Connection: keep-alive',
        'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`, '', body].join('\r\n'), 'utf8');
      expect(await response).toContain('HTTP/1.1 200');
    };
    const closeUnusedStream = async (consumer: Consumer = authority.payload.consumer, expired = false) => {
      const target = await admitStream(consumer, expired);
      expect(target.statusCode).toBe(204);
      const socket = connect({ host: '127.0.0.1', port: target.port });
      closeTasks.push(async () => { socket.destroy(); });
      await once(socket, 'connect');
      const closed = once(socket, 'close');
      // Authenticate the admitted transport, then close it before any HTTP
      // request can select or acquire a source.
      socket.end(target.localCapability, 'ascii');
      await closed;
    };
    return {
      custody, homeReads, streamChecks, infer, admitStream, openInferenceStream, closeUnusedStream, closeRuntime: runtime.close,
      personalConnection,
      child: (consumer: Consumer = authority.payload.consumer) => children.get(operationKey(consumer))!,
      endConsumer: (consumer: Consumer = authority.payload.consumer) => consumers.set(operationKey(consumer), false),
      endOnRequest: () => { endConsumerOnRequest = true; },
      setHomeUnavailable: (unavailable: boolean) => { homeUnavailable = unavailable; },
      failCleanupOnRequest: () => { failCleanupOnRequest = true; },
      onChildRetired: (callback: () => void) => { onChildRetired = callback; },
      key: operationKey,
      changeCatalogRevision: (revision: string) => { catalogRevision = revision; },
      advanceAdmittedJob: (revision: number, fingerprint: string) => {
        resourceRevision = revision; activeJobFingerprint = fingerprint; issuedJobFingerprint = fingerprint;
      },
      catalogReads: () => catalogReads,
      requestPolicyRefreshes: () => requestPolicyRefreshes,
      sourceProjectionReads: () => sourceProjectionReads,
      homeAdmissions: () => homeAdmissions,
      catalogAuthorizations: () => catalogAuthorizations,
      resourceReads: () => resourceReads,
      trustRootReads: () => trustRootReads,
      withdrawTrustRoots: () => { trustRootsAvailable = false; },
      requestsOnOneStream,
    };
  }

  describe('retained consumer admission through signed private acquisition', () => {
    it('admits a personal source for its first stream and refuses a fresh stream after withdrawal', async () => {
      const target = await startRetainedTarget(true);
      await target.openInferenceStream();
      expect(target.homeReads).toEqual([target.key(authority.payload.consumer)]);
      expect(target.child()).toMatchObject({ starts: 1, current: true });

      target.endConsumer();
      const stream = await target.admitStream();
      expect(stream.statusCode).toBe(204);
      const response = await rawRequestThroughApplicationTarget({ ...stream, method: 'POST', path: '/v1/responses',
        body: JSON.stringify({ model: 'gpt-5', input: 'withdrawn' }) });
      expect(response).toContain('HTTP/1.1 403');
      expect(target.child().starts).toBe(1);
    });

    it('finishes admitted personal inference and refuses the next request on the same stream', async () => {
      const target = await startRetainedTarget(true);
      const stream = await target.admitStream();
      expect(stream.statusCode).toBe(204);
      const socket = connect({ host: '127.0.0.1', port: stream.port });
      closeTasks.push(async () => { socket.destroy(); });
      await once(socket, 'connect');
      let buffer: Buffer = Buffer.alloc(0);
      let waiting: ((response: string) => void) | null = null;
      socket.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        const parsed = takeHttpResponse(buffer);
        if (parsed && waiting) {
          buffer = parsed.rest;
          const resolve = waiting;
          waiting = null;
          resolve(parsed.response);
        }
      });
      const send = async (input: string) => {
        const response = new Promise<string>(resolve => { waiting = resolve; });
        const body = JSON.stringify({ model: 'gpt-5', input });
        socket.write(['POST /v1/responses HTTP/1.1', 'Host: 127.0.0.1', 'Connection: keep-alive',
          'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`, '', body].join('\r\n'), 'utf8');
        return await response;
      };
      socket.write(stream.localCapability, 'ascii');
      target.endOnRequest();
      expect(await send('admitted')).toContain('HTTP/1.1 200');
      const refused = await send('ended');
      expect(refused).toContain('HTTP/1.1 403');
      expect(refused).toContain('"code":"resource_forbidden"');
      // Refusing the next request leaves the physical claim for an in-flight
      // response; its explicit owner release retires it.
      expect(target.child()).toMatchObject({ starts: 1, current: true });
      await target.custody.retire({ identity: authority.payload.application.implementationIdentity,
        operationClaim: { kind: 'providerBroker', operation: authority.payload.consumer } });
      expect(target.child()).toMatchObject({ starts: 1, current: false });
    });

    it('admits fresh Team policy after resource withdrawal while an older stream keeps its snapshot', async () => {
      const target = await startRetainedTarget();
      const request = { path: '/v1/responses', body: JSON.stringify({ model: 'gpt-5', input: 'hello' }) };
      const [original, withdrawn] = await target.requestsOnOneStream([request,
        { ...request, before: () => target.advanceAdmittedJob(8, 'd'.repeat(64)) }]);
      expect(original).toContain('HTTP/1.1 200');
      expect(withdrawn).toContain('HTTP/1.1 403');
      // The source opens with the models its policy was admitted with.
      expect(target.sourceProjectionReads()).toBe(0);
      await target.infer();
      expect(target.catalogReads()).toBe(2);
      target.changeCatalogRevision('later-provider-publication');
      await target.infer();
      expect(target.catalogReads()).toBe(2);
      expect(target.child()).toMatchObject({ starts: 1, current: true });
    });

    it('resolves the signed private endpoint in one Home round trip on a cold Start', async () => {
      const target = await startRetainedTarget();
      const stream = await target.admitStream();
      expect(stream.statusCode).toBe(204);
      const response = await rawRequestThroughApplicationTarget({ ...stream, method: 'GET',
        path: PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH, headers: { [PROVIDER_BROKER_MODEL_ID_HEADER]: 'gpt-5' } });
      expect(response).toContain('HTTP/1.1 204');
      expect(target.catalogAuthorizations()).toBe(1);
      expect(target.resourceReads()).toBe(0);
      expect(target.homeAdmissions()).toBe(0);
      expect(target.catalogReads() + target.sourceProjectionReads()).toBe(1);
      await target.infer();
      expect(target.catalogReads() + target.sourceProjectionReads()).toBe(1);
      expect(target.homeAdmissions()).toBe(1);
    });

    it('lists only admitted Codex models in the Responses envelope after source publication changes', async () => {
      const target = await startRetainedTarget();
      const request = { method: 'GET' as const, path: '/v1/models', body: '' };
      const responses = await target.requestsOnOneStream([request,
        { ...request, before: () => target.changeCatalogRevision('later-provider-publication') }]);
      for (const response of responses) {
        expect(response).toContain('HTTP/1.1 200');
        expect(response).toContain('"models":[{"slug":"gpt-5","display_name":"GPT","supported_reasoning_levels":[]}]');
        expect(response).not.toContain('denied-model');
      }
      expect(target.catalogReads()).toBe(1);
      expect(target.requestPolicyRefreshes()).toBe(0);
      expect(target.catalogAuthorizations()).toBe(2);
    });

    it('lists admitted Team models after a metadata-only stream reconnect without starting custody', async () => {
      const target = await startRetainedTarget();
      const firstStream = await target.admitStream();
      expect(firstStream.statusCode).toBe(204);
      expect(await rawRequestThroughApplicationTarget({ ...firstStream, method: 'GET', path: '/v1/models' }))
        .toContain('HTTP/1.1 200');
      expect(target.child()).toBeUndefined();
      expect(target.catalogReads()).toBe(1);
      target.changeCatalogRevision('later-provider-publication');
      const nextStream = await target.admitStream();
      expect(nextStream.statusCode).toBe(204);
      expect(await rawRequestThroughApplicationTarget({ ...nextStream, method: 'GET', path: '/v1/models' }))
        .toContain('HTTP/1.1 200');
      expect(target.catalogReads()).toBe(1);
      expect(target.catalogAuthorizations()).toBe(2);
      expect(target.child()).toBeUndefined();
    });

    it('trusts the carrier-verified Team grant for later requests on its admitted stream', async () => {
      const target = await startRetainedTarget();
      const request = { path: '/v1/responses', body: JSON.stringify({ model: 'gpt-5', input: 'hello' }) };
      const verifySignature = vi.spyOn(tweetnacl.sign.detached, 'verify');
      onTestFinished(() => { verifySignature.mockRestore(); });
      let readsAtAdmission = 0;
      const responses = await target.requestsOnOneStream([request, { ...request, before: () => {
        readsAtAdmission = target.trustRootReads(); target.withdrawTrustRoots();
      } }]);
      for (const response of responses) expect(response).toContain('HTTP/1.1 200');
      expect(readsAtAdmission).toBe(1);
      expect(target.trustRootReads()).toBe(readsAtAdmission);
      expect(verifySignature).toHaveBeenCalledTimes(1);
      expect((await target.admitStream()).statusCode).toBe(403);
    });

    it('reuses an admitted Run source catalog when another stream carries the same signed job', async () => {
      const target = await startRetainedTarget();
      const run = { kind: 'execution_run' as const, executionRunId: 'retained-run' };
      await target.infer(run);
      expect(target.catalogReads()).toBe(1);
      target.changeCatalogRevision('later-provider-publication');
      await target.infer(run);
      expect(target.catalogReads()).toBe(1);
      expect(target.sourceProjectionReads()).toBe(0);
      expect(target.homeAdmissions()).toBe(2);
      expect(target.child(run)).toMatchObject({ starts: 1, current: true });
    });

    it('keeps an admitted Team Session through a Home wake and stream close until exact retirement', async () => {
      const target = await startRetainedTarget();
      await target.infer();
      expect(target.child()).toMatchObject({ current: true, starts: 1 });
      target.endConsumer();
      expect(await target.custody.revalidateRetainedClaims(undefined, undefined, { facts: ['teams'] })).toBe(0);
      await target.closeUnusedStream();
      expect(target.child()).toMatchObject({ current: true, cleanupAttempts: 0 });
      expect(target.homeReads).toEqual([]);
      await target.custody.retire({ identity: authority.payload.application.implementationIdentity,
        operationClaim: { kind: 'providerBroker', operation: authority.payload.consumer } });
      expect(target.child()).toMatchObject({ current: false, cleanupAttempts: 1 });
    });

    it.each([false, true])('settles active streams before retiring daemon custody (personal=%s)', async personal => {
      const target = await startRetainedTarget(personal);
      await target.openInferenceStream();
      expect(target.homeReads).toHaveLength(personal ? 1 : 0);
      const readsBeforeStop = target.homeReads.length;
      await target.closeRuntime();
      expect(target.homeReads).toHaveLength(readsBeforeStop);
      expect(target.streamChecks).toEqual([]);
      expect(target.child()).toMatchObject({ current: false, cleanupAttempts: 1 });
    });
  });

  async function startTarget(
    admitRequest: Parameters<typeof startDaemonProviderBrokerRuntime>[0]['admitRequest'],
    options: Readonly<{
      resourceRevision?: () => number;
      sourceRevision?: () => string;
      application?: SignedProviderBrokerModelRouteGrantV1['payload']['application'];
      /** The resource's current request policy, as the Home serves it now. */
      requestPolicy?: () => TeamCredentialResourceSummaryV1['requestPolicy'];
      providerRequest?: ManagedProviderEndpointHttpAccess['request'];
      /** Credential acquisition at the source transport needs a reconnect. */
      sourceReconnectRequired?: () => boolean;
      sourceCustodyUnavailable?: boolean;
      /** `after` names the pool's own account that is used until the pool moves on to the borrowed one. */
      borrowed?: Readonly<{ memberKey: string; endpointUrl: string; after?: string }>;
      shareAdmission?: TeamCredentialShareAdmission;
      catalogError?: ProviderErrorV1;
      sourceError?: ProviderErrorV1;
      sourceCatalogError?: ProviderErrorV1;
      /** The custodian's own model list, as the policy and the source opening read it now. */
      readCatalog?: (request?: ProviderSourceModelCatalogRequest) => ProviderSourceModelCatalogResult | Promise<ProviderSourceModelCatalogResult>;
      /** A Connected Pool source; the selector reads the Pool's current member. */
      pool?: Readonly<{ source: typeof connectedPoolSource; currentMember: () => string }>;
      /** The whole pool, read through the real resolver instead of one named member. */
      poolAccounts?: () => PoolFixture;
      leaveSignedOutAccount?: () => Promise<void>;
    }> = {},
  ) {
    const brokerSource = options.poolAccounts ? connectedPoolSource : options.pool?.source ?? source;
    const borrowed = options.borrowed;
    const unused = (): never => { throw new Error('Refused source reached an effect boundary'); };
    // The Home's current resource revision, read by the daemon's request
    // policy and source-currentness owners exactly as production does.
    const resourceRevision = options.resourceRevision ?? (() => 7);
    let upstreamHits = 0;
    const upstream = createServer((_request, response) => {
      upstreamHits += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"ok":true}');
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    closeTasks.push(async () => await new Promise<void>((resolve) => upstream.close(() => resolve())));
    const address = upstream.address();
    if (!address || typeof address === 'string') throw new Error('upstream unavailable');
    const access: ManagedProviderEndpointHttpAccess = {
      endpointUrl: () => `http://127.0.0.1:${address.port}/v1`,
      request: options.providerRequest ?? (async (request) => {
        if (options.sourceReconnectRequired?.()) throw new ConnectedAccountSourceReconnectRequiredError();
        const response = await fetch(`http://127.0.0.1:${address.port}${request.pathAndQuery}`, {
          method: request.method,
          body: request.body,
          // Preserve the native signal across the legacy fetch type boundary.
          signal: request.signal as NonNullable<Parameters<typeof fetch>[1]>['signal'],
        });
        return {
          ok: response.ok,
          status: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body: response.body,
        };
      }),
    };
    const order: string[] = [];
    // The managed Provider process host is the system boundary: starting or
    // joining it is the effect under test; retiring it ends the claim.
    const custody: ManagedProviderExplicitStartCustody = Object.freeze({
      acquire: vi.fn(async () => {
        order.push('source-custody');
        if (options.sourceCustodyUnavailable) return null;
        return { access, isCurrent: () => true, cleanup: async () => {} };
      }),
      retire: vi.fn(async () => true),
      retireExternalApiKey: vi.fn(async () => true),
      revalidateRetainedClaims: vi.fn(async () => 0),
      retireAll: vi.fn(async () => 0),
    });
    const resolveBindingIntentSelection = options.sourceError
      ? createConnectedAccountPurposeBindingOwner({
        store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
        // Account metadata is read across the custodian's Home boundary;
        // binding resolution and the broker's error adapters remain real.
        resolveTarget: async () => { throw options.sourceError; },
        selectTarget: unused, materializeAccount: unused, projectTargetAccounts: unused,
        assertTargetAccountMaterializable: unused,
      }).resolveBindingIntentSelection
      : vi.fn(async ({ purpose, target }) => {
      const account = target.kind === 'account' ? target.account : source.target.account;
      return {
        binding: { purpose, target },
        resolved: { displayName: 'Account 1', account },
        isCurrent: async () => true,
      };
    });
    const pool = options.pool;
    const poolResolver = options.poolAccounts ? resolvePoolFixture(options.poolAccounts, options.leaveSignedOutAccount)
      : pool ? resolvePoolFixture(() => {
        const active = pool.currentMember();
        return { active, incarnation: pool.source.poolIncarnation, members: { [active]: {} } };
      }) : undefined;
    const readBrokerSelection: ReturnType<typeof resolvePoolFixture>['readBrokerSelection'] = async (...request) => {
      if (borrowed && (!borrowed.after || pool?.currentMember() !== borrowed.after)) return { borrowedMemberKey: borrowed.memberKey };
      return await poolResolver?.readBrokerSelection(...request) ?? null;
    };
    const poolSelection = !options.sourceError && (poolResolver || borrowed) ? { readBrokerSelection } : {};
    const shareAdmission = options.shareAdmission ?? plainShareAdmission();
    const runtime = await startDaemonProviderBrokerRuntime({
      shareAdmission, machineId: 'broker-machine',
      resolveTrustRoots: () => homeTrustRoots,
      nowMs: () => 150,
      resolveRequestPolicy: options.catalogError || options.readCatalog ? async ({ authority, request, authorizedResource, poolRetry }) => await resolveTeamCredentialBrokerRequestPolicy({
        authority, machineId: 'broker-machine', signal: request.signal ?? new AbortController().signal, shareAdmission, authorizedResource, poolRetry,
        readResource: async () => ({ ...brokerResource, source: brokerSource, revision: 2 }),
        readSourceModelCatalogs: async request => options.readCatalog?.(request) ?? { status: 'error', error: options.catalogError! },
      }) : async () => ({
        resourceRevision: resourceRevision(),
        sourceRevision: options.sourceRevision?.() ?? 'source-revision-7',
        application: authority.payload.application,
        policy: options.requestPolicy?.() ?? null,
        modelCatalog: {
          models: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }],
          resolveModel: (modelId: string) => ({ id: modelId }),
        },
        source: brokerSource,
        ...(borrowed ? { borrowedEndpointUrl: borrowed.endpointUrl } : {}),
      }),
      admitRequest: async (request) => {
        order.push('home-admission');
        return await admitRequest(request);
      },
      authorizeModelCatalog: async () => ({ ok: true as const,
        requestPolicySnapshot: { resourceRevision: resourceRevision(), source: brokerSource, policy: options.requestPolicy?.() ?? null },
      }),
      sourceOwner: createTeamCredentialBrokerSourceOwner({
        machineId: 'broker-machine',
        custody,
        selectConnectedServicesSourceMember: createConnectedServicesBrokerSourceMemberSelect({
          withRegistry: async (read) => await read(createBrokerProviderRegistry()),
          ...poolSelection,
          resolveBindingIntentSelection,
        }),
        openConnectedServicesSource: createConnectedServicesBrokerSourceOpen({
          withRegistry: async (read) => await read(createBrokerProviderRegistry()),
          ...poolSelection,
          resolveBindingIntentSelection,
          custody,
          ...(options.readCatalog ? { readModelProjection: async request => options.readCatalog!(request) } : {}),
          ...(options.sourceCatalogError ? { readModelProjection: async () => ({ status: 'error' as const, error: options.sourceCatalogError! }) } : {}),
        }),
        openProviderConnectionSource: async () => null,
      }),
      createRequestId: () => `request-${order.length}`,
    });
    closeTasks.push(runtime.close);
    const admitStream = startBrokerAdmission(runtime, 150, borrowed || options.sourceRevision
      ? { v: 1, kind: 'provider_broker', authority: signedAuthority({ ...authority.payload,
        ...(borrowed ? { connectedPool: true } : {}), sourceRevision: options.sourceRevision?.() ?? authority.payload.sourceRevision,
        application: options.application ?? authority.payload.application }) }
      : undefined);
    const readEndpoint = async () => await rawRequestThroughApplicationTarget({
      ...await admitStream(), method: 'GET', path: PROVIDER_BROKER_PRIVATE_ENDPOINT_PATH,
      headers: { [PROVIDER_BROKER_MODEL_ID_HEADER]: 'gpt-5' },
    });
    const infer = async (connection?: 'keep-alive') => {
      const stream = await admitStream();
      expect(stream.statusCode).toBe(204);
      return await rawRequestThroughApplicationTarget({
        ...stream,
        ...(connection ? { connection } : {}),
        method: 'POST',
        path: '/v1/responses',
        body: JSON.stringify({ model: 'gpt-5', input: 'hello' }),
      });
    };
    /** Several sequential HTTP requests on ONE admitted application stream,
     * the way a Run's keep-alive connection reaches the target. */
    const inferOnOneStream = async (steps: ReadonlyArray<Readonly<{ before?: () => void; model?: string }>>) => {
      const stream = await startBrokerAdmission(runtime, 150, { v: 1, kind: 'provider_broker', authority: signedAuthority({
        ...authority.payload, consumer: keptStreamRun, executionRunOccurrenceId: 'kept-stream-occurrence' }) })();
      expect(stream.statusCode).toBe(204);
      return await keepAliveRequestsThroughApplicationTarget({
        ...stream,
        steps: steps.map((step) => ({
          ...(step.before ? { before: step.before } : {}),
          path: '/v1/responses',
          body: JSON.stringify({ model: step.model ?? 'gpt-5', input: 'hello' }),
        })),
      });
    };
    const admitPoolStream = (grant: SignedProviderBrokerModelRouteGrantV1) => startBrokerAdmission(runtime, 150,
      { v: 1, kind: 'provider_broker', authority: grant })();
    return { readEndpoint, infer, inferOnOneStream, admitPoolStream, custody, order, upstreamHits: () => upstreamHits };
  }

  const admittedFor = (request: Readonly<{ sourceMemberKey: string; authority: SignedProviderBrokerModelRouteGrantV1 }>) => {
    expect(request.sourceMemberKey).toBe(computeTeamCredentialSourceMemberKeyV1({
      kind: 'connected_account',
      service: source.target.account.service,
      connectedAccountId: source.target.account.accountId,
    }));
    return {
      ok: true as const,
      resourceId: 'resource-1',
      brokerMachineId: 'broker-machine',
      source,
      operation: request.authority.payload.consumer,
      usageEventId: 'usage-1',
      quotaVisible: true,
    };
  };

  it.each(['home_admission', 'upstream_forward'] as const)(
    'attributes an unexpected %s failure to the exact broker request without disclosing content',
    async (phase) => {
      const diagnostics = vi.spyOn(logger, 'warnLocalFile').mockImplementation(() => {});
      const failure = new AxiosError('private URL/header/body/credential', 'ECONNABORTED');
      const target = await startTarget(async (request) => {
        if (phase === 'home_admission') throw failure;
        return admittedFor(request);
      }, phase === 'upstream_forward' ? { providerRequest: async () => { throw failure; } } : {});
      try {
        const response = await target.infer();
        expect(response).toContain('HTTP/1.1 503');
        expect(response).toContain('broker_unavailable');
        expect(diagnostics).toHaveBeenCalledWith('[provider-broker-application]', expect.objectContaining({
          stage: 'handler', code: 'exception', phase, brokerRequestId: 'request-0',
          errorName: 'AxiosError', errorCode: 'ECONNABORTED',
        }));
        expect(JSON.stringify(diagnostics.mock.calls)).not.toContain('private');
        expect(response).not.toContain('private');
        // A failed request never tries another source. Home refusal cannot
        // materialize even the selected source; upstream failure keeps it.
        expect(target.order).toEqual(phase === 'home_admission'
          ? ['home-admission'] : ['home-admission', 'source-custody']);
        expect(target.upstreamHits()).toBe(0);
      } finally {
        diagnostics.mockRestore();
      }
    },
  );

  it('refuses a request revoked after open before any managed source start', async () => {
    const target = await startTarget(async () => ({ ok: false as const, reasonCode: 'resource_forbidden' as const }));

    const response = await target.infer();

    expect(response).toContain('HTTP/1.1 403');
    expect(target.order).toEqual(['home-admission']);
    expect(target.custody.acquire).not.toHaveBeenCalled();
  });

  it('preserves a typed pool member selection refusal before admission or source effects', async () => {
    const target = await startTarget(async request => admittedFor(request), {
      sourceError: createProviderErrorV1('provider_endpoint_rate_limited'),
      pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
    });
    expect(await target.infer()).toContain('provider_endpoint_rate_limited');
    expect(target.order).toEqual([]);
    expect(target.upstreamHits()).toBe(0);
  });

  it('preserves the personal source catalog refusal through the actual Account request handler', async () => {
    const target = await startRetainedTarget(true, createProviderErrorV1('provider_endpoint_rate_limited'));
    await target.infer(undefined, 'provider_endpoint_rate_limited');
    expect(target.homeReads).toHaveLength(1);
    expect(target.child()).toBeUndefined();
  });

  it('relays the underlying account usage_limit response unchanged with one admission', async () => {
    const target = await startTarget(async request => ({ ...admittedFor(request), source: connectedPoolSource }), {
      providerRequest: async () => ({ ok: false, status: 429, statusText: 'Too Many Requests',
        headers: { 'content-type': 'application/json' },
        body: new Response(JSON.stringify({ error: { code: 'usage_limit', message: 'Usage limit reached' } })).body }),
      pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
    });
    const response = await target.infer();
    expect(response).toContain('HTTP/1.1 429');
    expect(response).toContain('"code":"usage_limit"');
    expect(target.order).toEqual(['home-admission', 'source-custody']);
  });

  it.each([{ status: 429, code: 'usage_limit_reached', resetKnown: true },
    { status: 402, code: 'insufficient_quota', resetKnown: false }])(
    'replays a refused pool request ($status) and reports when every account is exhausted', async ({ status, code, resetKnown }) => {
    const members = ['account-a', 'account-b', 'account-c'];
    let current = 0;
    let working = 'account-c';
    const resets = new Map<string, number>();
    const poolReset = Date.now() + 3_600_000;
    const admittedMembers: string[] = [];
    const bodies: string[] = [];
    const reply = (replyStatus: number, body: object) => ({ ok: replyStatus < 400, status: replyStatus, statusText: '',
      headers: { 'content-type': 'application/json' }, body: Response.json(body).body });
    // The gateway reports the used-up account and the pool moves on, before the refusal reaches the broker.
    const target = await startTarget(async request => {
      admittedMembers.push(request.sourceMemberKey);
      return { ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source: connectedPoolSource,
        operation: request.authority.payload.consumer, usageEventId: `usage-${admittedMembers.length}`, quotaVisible: true };
    }, {
      poolAccounts: () => ({ active: members[current]!, members: Object.fromEntries(members.map(account => [
        account, { usedUp: resets.has(account), resetAtMs: resets.get(account) },
      ])) }),
      // Only the first account's models were ever read on this computer.
      readCatalog: () => current === 0 ? { status: 'success', catalogs: [gpt5Catalog] }
        : { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable') },
      providerRequest: async request => {
        bodies.push(new TextDecoder().decode(request.body as Uint8Array));
        const account = members[current]!;
        if (account === working) return reply(200, { answered: account });
        if (working === 'none' && resetKnown) resets.set(account, poolReset + current * 60_000);
        if (current < members.length - 1) current += 1;
        const refusal = reply(status, { error: { code, refused: account } });
        return { ...refusal, headers: { ...refusal.headers, [CONNECTED_ACCOUNT_EXHAUSTED_HEADER]: account } };
      },
    });
    const answered = await target.infer();
    expect(answered).toContain('200 OK');
    expect(answered).toContain('"answered":"account-c"');
    expect(answered).not.toContain('refused');
    expect(new Set(admittedMembers).size).toBe(3);
    expect(bodies).toEqual(Array(3).fill(JSON.stringify({ model: 'gpt-5', input: 'hello' })));

    // All used up: the member sees a safe refusal, and no account is asked twice.
    current = 0; working = 'none'; admittedMembers.length = 0;
    const usedUp = await target.infer();
    expect(usedUp).toContain('team_credential_usage_limit');
    for (const account of members) expect(usedUp).not.toContain(account);
    if (resetKnown) {
      expect(usedUp).toContain(new Date(poolReset).toISOString());
      expect(usedUp).not.toContain(new Date(poolReset + 60_000).toISOString());
    } else {
      expect(usedUp).not.toContain('resetsAtUtc');
    }
    expect(admittedMembers).toHaveLength(3);
  });

  it.each([{ status: 429, code: 'throttle' }, { status: 402, code: 'in_flight_budget' }, { status: 503, code: 'upstream_unavailable' }])(
    'returns an unclassified $status unchanged even if the active account has moved', async ({ status, code }) => {
      let current = 'account-a';
      const target = await startTarget(async request => ({ ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
        source: connectedPoolSource, operation: request.authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true }), {
        pool: { source: connectedPoolSource, currentMember: () => current },
        providerRequest: async () => {
          current = 'account-b';
          return { ok: false, status, statusText: '', headers: { 'content-type': 'application/json' },
            body: Response.json({ error: { code, message: 'Retry the original request' } }).body };
        },
      });
      const response = await target.infer();
      expect(response).toContain(`HTTP/1.1 ${status}`);
      expect(response).toContain(JSON.stringify({ error: { code, message: 'Retry the original request' } }));
      expect(target.order).toEqual(['home-admission', 'source-custody']);
    });

  it.each(['returned', 'thrown'] as const)('preserves the %s Team refusal when Home refuses the replacement account', async refusal => {
    let current = 'account-a';
    const resetsAtUtc = '2026-10-12T00:00:00.000Z';
    let admissions = 0;
    let sends = 0;
    const target = await startTarget(async request => {
      if (++admissions === 2) {
        if (refusal === 'thrown') throw new TeamCredentialShareRefusedError('resource-1', 'source_not_shared');
        return { ok: false, reasonCode: 'team_credential_usage_limit',
          usageLimit: { metric: 'inference_requests', remaining: '0', resetsAtUtc } };
      }
      return { ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
        source: connectedPoolSource, operation: request.authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true };
    }, {
      pool: { source: connectedPoolSource, currentMember: () => current },
      providerRequest: async () => {
        sends += 1;
        current = 'account-b';
        return { ok: false, status: 402, statusText: '', headers: {
          'content-type': 'application/json', [CONNECTED_ACCOUNT_EXHAUSTED_HEADER]: 'account-a',
        }, body: Response.json({ error: { code: 403, message: 'private account allowance' } }).body };
      },
    });
    const response = await target.infer();
    expect(response).toContain(refusal === 'thrown' ? 'share_again_required' : 'team_credential_usage_limit');
    if (refusal === 'returned') expect(response).toContain(resetsAtUtc);
    expect(response).not.toContain('private account allowance');
    expect(admissions).toBe(2);
    expect(sends).toBe(1);
  });

  it('does not ask Home for a borrowed account a refused request can no longer reach', async () => {
    let current = 'account-a';
    const target = await startTarget(async () => ({ ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
      source: connectedPoolSource, operation: authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true }), {
      pool: { source: connectedPoolSource, currentMember: () => current },
      borrowed: { memberKey: 'opaque-member', endpointUrl: 'http://127.0.0.1:8317/v1', after: 'account-a' },
      providerRequest: async () => {
        current = 'borrowed';
        return { ok: false, status: 429, statusText: '',
          headers: { 'content-type': 'application/json', [CONNECTED_ACCOUNT_EXHAUSTED_HEADER]: 'account-a' },
          body: Response.json({ error: { code: 'usage_limit_reached' } }).body };
      },
    });
    expect(await target.infer()).toContain('resource_unavailable');
    expect(target.order.filter(step => step === 'home-admission')).toHaveLength(1);
  });

  it('preserves the admitted source catalog refusal without materializing or repeating admission', async () => {
    const target = await startTarget(async request => ({ ...admittedFor(request), source: connectedPoolSource }), {
      sourceCatalogError: createProviderErrorV1('provider_endpoint_rate_limited'),
      pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
    });
    expect(await target.infer()).toContain('provider_endpoint_rate_limited');
    expect(target.order).toEqual(['home-admission']);
    expect(target.upstreamHits()).toBe(0);
  });

  it.each(['provider_incompatible_with_agent', 'provider_endpoint_rate_limited'] as const)(
    'preserves the custodian catalog refusal %s for a different Account using its shared pool', async code => {
      const target = await startTarget(async request => admittedFor(request), {
        catalogError: createProviderErrorV1(code),
        pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
      });
      const response = await target.infer();
      expect(response).toContain(code);
      expect(response).not.toContain('resource_unavailable');
      expect(target.order).toEqual([]);
      expect(target.upstreamHits()).toBe(0);
    });

  it('preserves the typed pool source custody refusal after Home admission', async () => {
    const target = await startTarget(async request => ({ ...admittedFor(request), source: connectedPoolSource }), {
      sourceCustodyUnavailable: true,
      pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
    });
    const response = await target.infer();
    expect(response).toContain('x-happier-provider-broker-error-code: source_unavailable');
    expect(target.upstreamHits()).toBe(0);
  });

  it.each([
    ['nobody shared the account', []],
    ['the account was shared with another Team', [shareEntry({ teamId: 'team-2', resourceId: 'resource-1', source })]],
    ['another account was shared', [shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source: { ...source,
      target: { ...source.target, account: { ...source.target.account, accountId: 'other-account' } } } })]],
    ['only direct delivery was shared', [shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source, routes: ['direct'] })]],
  ])('opens nothing for a model request when %s', async (_name, entries) => {
    const target = await startTarget(async request => admittedFor(request), { shareAdmission: recordedShareAdmission(entries) });
    expect(await target.infer()).toMatch(/^HTTP\/1\.1 403[^]*share_again_required/u);
    expect(await target.readEndpoint()).toContain('share_again_required');
    expect(target.order).toEqual([]);
    expect(target.upstreamHits()).toBe(0);
  });

  it('refuses requests to a Pool recreated under the same ID', async () => {
    let incarnation = connectedPoolSource.poolIncarnation;
    const target = await startTarget(async request => ({
      ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source: connectedPoolSource,
      operation: request.authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true,
    }), { poolAccounts: () => ({ active: 'first', members: { first: {} }, incarnation }) });
    expect(await target.infer()).toContain('200 OK');
    expect(target.upstreamHits()).toBe(1);

    incarnation = 'pool-incarnation-2';
    expect(await target.infer()).toContain('resource_unavailable');
    expect(target.upstreamHits()).toBe(1);
  });

  describe('a pool whose record names some of its accounts', () => {
    const memberKey = (connectedAccountId: string) => computeTeamCredentialSourceMemberKeyV1({ kind: 'connected_account',
      service: connectedPoolSource.target.service, connectedAccountId });
    const startSharedPool = async (readPool: () => PoolFixture, shared: readonly string[],
      providerRequest?: ManagedProviderEndpointHttpAccess['request'], leaveSignedOutAccount?: () => Promise<void>) => {
      const used: string[] = [];
      const target = await startTarget(async request => {
        used.push(request.sourceMemberKey);
        return { ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source: connectedPoolSource,
          operation: request.authority.payload.consumer, usageEventId: `usage-${used.length}`, quotaVisible: true };
      }, { poolAccounts: readPool, leaveSignedOutAccount, ...(providerRequest ? { providerRequest } : {}),
        shareAdmission: recordedShareAdmission([shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source: connectedPoolSource,
          poolAccountIds: shared })]) });
      return { ...target, used };
    };
    const reply = (status: number, body: object) => ({ ok: status < 400, status, statusText: '',
      headers: { 'content-type': 'application/json' }, body: Response.json(body).body });

    it.each([
      { initialActive: 'added-later', finalActive: 'added-later', observesSecond: false, fallback: 'unused' },
      { initialActive: 'added-later', finalActive: 'second', observesSecond: false, fallback: 'unused' },
      { initialActive: 'second', finalActive: 'second', observesSecond: true, fallback: 'unused' },
      { initialActive: 'first', finalActive: 'added-later', observesSecond: true, fallback: 'runnable' },
      { initialActive: 'first', finalActive: 'added-later', observesSecond: true, fallback: 'missing_model' },
      { initialActive: 'first', finalActive: 'second', observesSecond: true, fallback: 'pool_exhausted' },
      { initialActive: 'first', finalActive: 'second', observesSecond: true, fallback: 'member_disabled' },
      { initialActive: 'first', finalActive: 'second', observesSecond: true, fallback: 'member_exhausted' },
      { initialActive: 'first', finalActive: 'elsewhere', observesSecond: true, fallback: 'plain_borrowed_active' },
      { initialActive: 'first', finalActive: 'second', observesSecond: true, fallback: 'pool_recreated' },
      { initialActive: 'unreadable', finalActive: 'unreadable', observesSecond: false, fallback: 'unused' },
    ])('uses the signed Pool catalog with active members $initialActive then $finalActive and a $fallback fallback', async ({
      initialActive, finalActive, observesSecond, fallback,
    }) => {
      let active = 'first';
      let firstEnabled = true;
      let incarnation = connectedPoolSource.poolIncarnation;
      const membershipChange = fallback === 'member_disabled' || fallback === 'member_exhausted'
        || fallback === 'pool_recreated' || fallback === 'plain_borrowed_active';
      let firstUsedUp = false;
      let secondUsedUp = fallback === 'pool_exhausted';
      const poolReset = Date.now() + 3_600_000;
      let toppedUp = false;
      let inferenceCalls = 0;
      const quotaReads: string[] = [];
      const readPool = () => ({ active, incarnation, ...(active === 'elsewhere' ? { borrowed: active } : {}),
        members: { first: { enabled: firstEnabled, usedUp: firstUsedUp, resetAtMs: poolReset },
          second: { usedUp: secondUsedUp, resetAtMs: poolReset + 60_000 }, 'added-later': {}, unreadable: {} } });
      const resolver = resolvePoolFixture(readPool);
      const unused = (): never => { throw new Error('Unexpected credential effect'); };
      const bindingOwner = createConnectedAccountPurposeBindingOwner({
        store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
        resolveTarget: resolver, selectTarget: unused, materializeAccount: unused,
        projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
        probeIdlePoolQuota: async ({ profileIds }) => {
          quotaReads.push(...profileIds);
          if (!toppedUp || !profileIds.includes('second')) return false;
          secondUsedUp = false;
          return true;
        },
      });
      const observed: string[] = [];
      let coldAlternateReads = 0;
      const read = async (request?: ProviderSourceModelCatalogRequest) => {
        const catalog = await readConnectedAccountModelCatalog({
          ...request,
          request: { machineId: 'broker-machine', connectedAccountTarget: connectedPoolSource.target,
            application: authority.payload.application, agentTargetKey: authority.payload.application.agentTargetKey,
            refreshPolicy: request?.refreshPolicy },
          registry: createBrokerProviderRegistry(), resolveSelection: bindingOwner.resolveBindingIntentSelection,
          readBrokerSelection: resolver.readBrokerSelection,
          observeModels: async ({ account, currentOnly, acquireIfMissing }) => {
            if (fallback === 'member_exhausted' && firstUsedUp && account.accountId === 'second') {
              if (currentOnly || !acquireIfMissing) throw new Error('No observed model list');
              coldAlternateReads += 1;
            }
            if (account.accountId === 'unreadable') throw new Error('The list could not be read');
            observed.push(account.accountId);
            const offersModel = account.accountId === 'first'
              || (account.accountId === 'second' && (fallback === 'runnable' || membershipChange || toppedUp));
            return { source: 'dynamic', models: [offersModel ? gpt5 : { id: 'later-model', name: 'Later' }], stale: false };
          },
        });
        if (request && !membershipChange) active = finalActive;
        return projectCurrentConnectedAccountSourceCatalogs(catalog.groups, Boolean(request?.pickPoolAccount));
      };
      const { catalogs: [expected] } = await read();
      expect(expected.rows.map(row => row.descriptor.id)).toEqual(['gpt-5']);
      active = initialActive;
      const admitted: string[] = [];
      const target = await startTarget(async request => {
        admitted.push(request.sourceMemberKey);
        return { ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source: connectedPoolSource,
          operation: request.authority.payload.consumer, usageEventId: `usage-${admitted.length}`, quotaVisible: true };
      }, { poolAccounts: readPool, sourceRevision: () => expected.sourceRevision,
        readCatalog: read,
        ...(fallback === 'unused' || membershipChange ? {} : { providerRequest: async () => {
          inferenceCalls += 1;
          if (toppedUp || admitted.at(-1) !== memberKey('first')) return reply(200, { ok: true });
          firstUsedUp = fallback === 'pool_exhausted';
          const refusal = reply(429, { error: { code: 'usage_limit_reached' } });
          return { ...refusal, headers: { ...refusal.headers, [CONNECTED_ACCOUNT_EXHAUSTED_HEADER]: 'first' } };
        } }),
        shareAdmission: fallback === 'plain_borrowed_active' ? plainShareAdmission() : recordedShareAdmission([shareEntry({ teamId: 'team-1', resourceId: 'resource-1',
          source: connectedPoolSource, poolAccountIds: fallback === 'pool_exhausted' ? ['first', 'second'] : ['first', 'second', 'unreadable'] })]) });
      const response = await target.infer();
      if (fallback === 'pool_exhausted') {
        expect(response).toContain('team_credential_usage_limit');
        expect(inferenceCalls).toBe(1);
        expect(quotaReads).toEqual([]);
        toppedUp = true;
        expect(await target.infer()).toContain('200 OK');
        expect([...quotaReads].sort()).toEqual(['first', 'second']);
        expect(inferenceCalls).toBe(2);
        expect(response).toContain(new Date(poolReset).toISOString());
      } else {
        expect(response).toContain(fallback === 'missing_model' ? 'resource_unavailable' : '200 OK');
      }
      if (fallback === 'unused') {
        expect(await target.infer()).toContain('200 OK');
        expect(await target.readEndpoint()).toMatch(/^HTTP\/1\.1 2/u);
      }
      if (membershipChange) {
        firstUsedUp = fallback === 'member_exhausted';
        firstEnabled = firstUsedUp;
        active = finalActive;
        if (fallback === 'pool_recreated') incarnation = 'new-pool-incarnation';
        expect(await target.infer()).toContain(fallback === 'pool_recreated' ? 'resource_unavailable' : '200 OK');
        expect(target.upstreamHits()).toBe(fallback === 'pool_recreated' ? 1 : 2);
        if (fallback === 'member_exhausted') expect(coldAlternateReads).toBe(1);
      }
      expect(admitted).toEqual([
        memberKey('first'),
        ...(fallback === 'runnable' || (membershipChange && fallback !== 'pool_recreated') || fallback === 'pool_exhausted'
          ? [memberKey('second')] : fallback === 'unused' ? [memberKey('first')] : []),
      ]);
      expect(observed.length).toBeGreaterThan(1);
      expect(new Set(observed)).toEqual(new Set(observesSecond && fallback !== 'pool_recreated' ? ['first', 'second'] : ['first']));
      expect(active).toBe(finalActive);
    });

    it.each(['plain', 'e2ee'] as const)('projects the Team model from a usable alternate account for a %s owner', async mode => {
      let secondEnabled = true;
      let usedUp = false;
      const resetAtMs = Date.now() + 3_600_000;
      const readPool = () => ({ active: 'first', members: { first: { usedUp, resetAtMs },
        'added-later': { usedUp, resetAtMs }, second: { enabled: secondEnabled, usedUp, resetAtMs } } });
      const resolver = resolvePoolFixture(readPool);
      const unused = (): never => { throw new Error('Unexpected credential effect'); };
      const bindingOwner = createConnectedAccountPurposeBindingOwner({
        store: { read: unused, update: unused, subscribe: () => ({ dispose() {} }) },
        resolveTarget: resolver, selectTarget: unused, materializeAccount: unused,
        projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
      });
      const shareAdmission = mode === 'plain' ? plainShareAdmission() : recordedShareAdmission([
        shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source: connectedPoolSource, poolAccountIds: ['first', 'second'] }),
      ]);
      const application = { ...authority.payload.application,
        agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: 'codex', sourceKind: 'built_in' }) };
      const observed: string[] = [];
      const registry = createBrokerProviderRegistry();
      const observeModels = async ({ account }: { account: typeof source.target.account }) => {
        observed.push(account.accountId);
        return { source: 'dynamic' as const, stale: false,
          models: account.accountId === 'first' ? [{ id: 'active-only', name: 'Active only' }]
            : account.accountId === 'added-later' ? [{ id: 'private-model', name: 'Private model' }] : [gpt5] };
      };
      const readOffer = (brokerModelId: string) => projectTeamCredentialCatalogModels({
        // The Home's Machine transport hands its real request to the custodian.
        forwardRpcForUser: async ({ params }) => {
          const request = DaemonProviderModelProjectionRequestV1Schema.parse(params);
          if (!request.connectedPoolShare) throw new Error('Missing pool share');
          const { teamId, resourceId, modelId, sourceRevision } = request.connectedPoolShare;
          const share = await shareAdmission.admit({ teamId, resourceId, source: connectedPoolSource, route: 'brokered' });
          const projected = await projectConnectedAccountCatalog({ request, registry, observeModels,
            readBrokerSelection: resolver.readBrokerSelection, resolveSelection: bindingOwner.resolveBindingIntentSelection,
            pickPoolAccount: pickSharedPoolAccount(share, { modelId, sourceRevision, reportQuotaExhaustion: true }), poolModel: { modelId, sourceRevision } });
          return { ok: true, result: projected.error ? { status: 'error', error: projected.error,
            ...('teamCredentialReadiness' in projected ? { teamCredentialReadiness: projected.teamCredentialReadiness } : {}) }
            : { status: 'success', agentTargetKey: application.agentTargetKey, groups: projected.groups } };
        },
      }, {
        ok: true, brokerModel: { resourceId: 'resource-1', modelId: brokerModelId }, page: { nextCursor: null, resources: [TeamCredentialResourceCatalogEntryV1Schema.parse({
          id: 'resource-1', teamId: 'team-1', resourceRevision: 7, displayName: null,
          readiness: { kind: 'available' }, mayBroker: true, mayReceiveDirect: false, recoveryAction: null,
          directMaterialState: 'never_delivered', sessionUsePolicy: 'personal_allowed', providerModels: [],
          sourcePresentation: { kind: 'connected_service', service: connectedPoolSource.target.service },
        })] }, brokerReadinessRequests: [], unavailableNativeResourceIds: new Set(), projectionRequests: [{
          resourceId: 'resource-1', teamId: 'team-1', resourceRevision: 7, custodianAccountId: 'custodian',
          brokerMachineId: 'broker-machine', brokerPoolId: null, source: connectedPoolSource,
          allowedModelIds: null, deliveryMode: 'brokered', directMaterialReferences: [],
        }], brokerReadiness: { presenceByAccount: new Map(), poolSnapshots: new Map(), unavailable: new Map() },
      }, application);
      const offer = (await readOffer('gpt-5')).resources[0]!.providerModels[0]!;
      expect(offer).toMatchObject({ selection: { modelId: 'gpt-5' }, availability: 'available' });
      expect(observed).toEqual(mode === 'plain' ? ['first', 'added-later', 'second'] : ['first', 'second']);
      observed.length = 0;
      const admitted: string[] = [];
      const target = await startTarget(async request => {
        admitted.push(request.sourceMemberKey);
        return { ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine', source: connectedPoolSource,
          operation: request.authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true };
      }, { poolAccounts: readPool, sourceRevision: () => offer.sourceRevision, application: offer.application, shareAdmission, readCatalog: async request => {
        const catalog = await readConnectedAccountModelCatalog({ ...request, registry, observeModels,
          request: { machineId: 'broker-machine', connectedAccountTarget: connectedPoolSource.target, application,
            agentTargetKey: application.agentTargetKey },
          resolveSelection: bindingOwner.resolveBindingIntentSelection, readBrokerSelection: resolver.readBrokerSelection });
        return catalog.error ? { status: 'error', error: catalog.error }
          : projectCurrentConnectedAccountSourceCatalogs(catalog.groups, Boolean(request?.pickPoolAccount));
      } });
      expect(await target.infer()).toContain('200 OK');
      expect(admitted).toEqual([memberKey('second')]);
      expect((await resolver(connectedPoolSource.target, new AbortController().signal))?.account.accountId).toBe('first');

      if (mode === 'e2ee') {
        observed.length = 0;
        expect((await readOffer('private-model')).resources[0]).toMatchObject({ providerModels: [],
          deliveryUnavailableReason: 'provider_model_not_found' });
        expect(observed).toEqual(['first', 'second']);
      }
      usedUp = true;
      const spent = (await readOffer('gpt-5')).resources[0]!;
      expect(spent.providerModels).toEqual([]);
      expect(spent.readiness).toEqual({ kind: 'limit_reached', resetsAtUtc: new Date(resetAtMs).toISOString() });
      expect(projectTeamCredentialLaunchReadinessRefusal(spent, 'brokered', 'readiness')).toMatchObject({ code: 'team_credential_usage_limit' });
      usedUp = false;
      secondEnabled = false;
      expect(await target.infer()).not.toContain('200 OK');
      expect(admitted).toEqual([memberKey('second')]);
    });

    it.each(['priority', 'manual'] as const)('serves a shared account while the pool (%s) uses one added later', async strategy => {
      const target = await startSharedPool(() => ({ strategy, active: 'added-later',
        members: { 'added-later': {}, 'signed-out': { status: 'needs_reauth' }, 'used-up': { usedUp: true }, good: {} } }),
      ['signed-out', 'used-up', 'good']);
      expect(await target.infer()).toContain('HTTP/1.1 200');
      expect(target.used).toEqual([memberKey('good')]);
      expect(await target.readEndpoint()).toMatch(/^HTTP\/1\.1 2/u);
    });

    it('keeps the pool account in use while it is a shared one', async () => {
      const target = await startSharedPool(() => ({ active: 'second', members: { first: {}, second: {}, 'added-later': {} } }), ['first', 'second']);
      expect(await target.infer()).toContain('HTTP/1.1 200');
      expect(target.used).toEqual([memberKey('second')]);
    });

    const exhaustedFirstAccount = () => {
      const refusal = reply(429, { error: { code: 'usage_limit_reached' } });
      return { ...refusal, headers: { ...refusal.headers, [CONNECTED_ACCOUNT_EXHAUSTED_HEADER]: 'first' } };
    };

    it('goes on to the next shared account when one reaches its limit and the pool moves to one added later', async () => {
      let active = 'first';
      const target = await startSharedPool(() => ({ active, members: { first: {}, 'added-later': {}, second: {} } }), ['first', 'second'],
        async () => {
          if (active !== 'first') return reply(200, { answered: true });
          active = 'added-later';
          return exhaustedFirstAccount();
        });
      expect(await target.infer()).toContain('200 OK');
      expect(target.used).toEqual([memberKey('first'), memberKey('second')]);
    });

    it('returns a safe refusal when the only shared account is exhausted and the pool moves to one added later', async () => {
      let active = 'first';
      const target = await startSharedPool(() => ({ active, members: { first: {}, 'added-later': {} } }), ['first'], async () => {
        active = 'added-later';
        return exhaustedFirstAccount();
      });
      expect(await target.infer()).toContain('team_credential_usage_limit');
      expect(target.used).toEqual([memberKey('first')]);
    });

    it('serves a named account while the pool uses a borrowed account', async () => {
      const target = await startSharedPool(() => ({ active: 'borrowed', borrowed: 'borrowed', members: { first: {} } }), ['first']);
      expect(await target.readEndpoint()).toMatch(/^HTTP\/1\.1 2/u);
      expect(await target.infer()).toContain('200 OK');
      expect(target.used).toEqual([memberKey('first')]);
    });

    it('goes on to the next named account when the pool moves to a borrowed account', async () => {
      let borrowed: string | undefined;
      const target = await startSharedPool(() => ({ active: 'first', borrowed, members: { first: {}, second: {} } }),
        ['first', 'second'], async () => {
          if (borrowed) return reply(200, { answered: true });
          borrowed = 'borrowed';
          return exhaustedFirstAccount();
        });
      expect(await target.infer()).toContain('200 OK');
      expect(target.used).toEqual([memberKey('first'), memberKey('second')]);
    });

    it('refuses a share without starting the owner’s sign-in recovery', async () => {
      let active = 'added-later';
      const target = await startSharedPool(() => ({ active,
        members: { 'added-later': { status: 'needs_reauth' }, 'another-account': {}, 'signed-out': { status: 'needs_reauth' } },
      }), ['signed-out'], undefined, async () => { active = 'another-account'; });
      expect(await target.infer()).toContain('share_again_required');
      expect(target.used).toEqual([]);
      expect(active).toBe('added-later');
    });

    it.each(['confirmed_reset', 'retry_only'] as const)('saves the member’s pool refusal from the owner’s observed %s', async scenario => {
      const observedAtMs = Date.now();
      const earliestReset = observedAtMs + 3_600_000;
      const observedState = (deadlineMs: number) => {
        const observation = scenario === 'confirmed_reset'
          ? { resetsAtMs: deadlineMs } : { retryAfterMs: deadlineMs - observedAtMs };
        return buildConnectedServiceAuthGroupObservedFailureMemberState({
          existing: {}, reason: 'usage_limit', ...observation, cooldownMs: 60_000, planType: null, observedAtMs,
        });
      };
      const target = await startSharedPool(() => ({ active: 'private-active',
        members: { 'private-active': { state: observedState(earliestReset + 60_000) },
          'private-alternate': { state: observedState(earliestReset) },
          'unshared-account': { state: observedState(earliestReset - 60_000) } } }), ['private-active', 'private-alternate']);
      const grant = signedAuthority({ ...authority.payload, connectedPool: true });
      const { statusCode, port, localCapability } = await target.admitPoolStream(grant);
      expect(statusCode).toBe(204);
      // Stand in for the native carrier's TCP hop. The owner writes the real
      // HTTP refusal, and the member worker reads it from the stream.
      const carrier = createTcpServer(socket => {
        const owner = connect({ port, host: '127.0.0.1' });
        owner.on('error', () => socket.destroy());
        socket.on('error', () => owner.destroy());
        socket.on('close', () => owner.destroy());
        owner.write(localCapability, 'ascii');
        socket.pipe(owner).pipe(socket);
      });
      carrier.listen(0, '127.0.0.1');
      await once(carrier, 'listening');
      closeTasks.push(async () => await new Promise<void>(resolve => carrier.close(() => resolve())));
      const localAddress = carrier.address();
      if (!localAddress || typeof localAddress === 'string') throw new Error('Missing local carrier address');
      const { application, consumer, initiator, sourceRevision, resourceId, target: brokerTarget } = grant.payload;
      const sessionId = 'session-1';
      const turnId = 'refused-turn';
      const evidence = createSessionBrokerApplicationEvidence({ sessionId, pid: process.pid,
        readActiveTurnId: () => turnId, isCurrent: () => true });
      const unexpected = () => { throw new Error('Unexpected borrowed account open'); };
      const worker = createBorrowedPoolWorkerApplication({
        pool: { ok: true, authority: grant, target: { ...brokerTarget, brokerMachineId: brokerTarget.machineId,
          endpointRevision: 1, endpoint: { endpointId: brokerTarget.endpointId } } },
        poolRequest: { v: 1, resourceId, expectedResourceRevision: 7, application, consumer, sourceRevision,
          initiatorMachineId: initiator.machineId, modelId: 'gpt-5' },
        tunnel: { localPort: localAddress.port, localCapability: 'worker-capability', observedPath: 'direct',
          close: async () => {}, retire: async () => {} },
        openBroker: unexpected, openTunnel: unexpected, beginRequest: evidence.beginRequest,
      });
      closeTasks.push(worker.cleanup);
      const mutations: SessionTurnMutationV1[] = [];
      const lifecycle = createSessionTurnLifecycle({ agentId: 'claude',
        session: { sessionId, enqueueSessionTurnMutation: async mutation => { mutations.push(mutation); } },
        readTeamCredentialFailureEvidence: evidence.readFailureEvidence });
      closeTasks.push(async () => lifecycle.dispose());
      lifecycle.observeRuntimeEvent({ sequence: 0, sessionId, emittedAtMs: observedAtMs,
        kind: 'turn-start', turnId, startedBy: 'host' });
      await expect(worker.request({ method: 'POST', pathAndQuery: '/v1/responses', headers: { 'content-type': 'application/json' },
        body: Buffer.from(JSON.stringify({ model: 'gpt-5', input: 'hello' })), signal: new AbortController().signal }))
        .resolves.toMatchObject({ ok: false, reasonCode: 'team_credential_usage_limit' });
      lifecycle.observeRuntimeEvent({ sequence: 1, sessionId, emittedAtMs: observedAtMs + 1,
        kind: 'turn-failed', turnId, diagnostic: { code: 'agent_session_error', severity: 'error' } });
      await lifecycle.drainAcceptedLifecycle();
      const failure = mutations.find(mutation => mutation.action === 'fail');
      if (failure?.action !== 'fail') throw new Error('Missing failed Session turn');
      const saved = projectRuntimeIssueForServer(failure.issue);
      expect(saved.teamCredential).toEqual({ v: 1, resourceId, reasonCode: 'team_credential_usage_limit',
        ...(scenario === 'confirmed_reset' ? { usageLimit: { resetsAtUtc: new Date(earliestReset).toISOString() } } : {}) });
      expect(JSON.stringify(saved)).not.toMatch(/private-active|private-alternate|unshared-account/);
      expect(target.used).toEqual([]);
      expect(target.upstreamHits()).toBe(0);
    });

    it('refuses repeat turns on a known spent plain pool before reaching the vendor', async () => {
      const target = await startTarget(async () => { throw new Error('Unexpected Home admission for a known spent pool'); }, {
        poolAccounts: () => ({ active: 'first', members: { first: { usedUp: true }, second: { usedUp: true } } }),
        shareAdmission: plainShareAdmission(),
      });
      for (const _ of [1, 2]) {
        const answer = await target.infer();
        expect(answer).toContain('team_credential_usage_limit');
        const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: new Error(answer) });
        expect(issue.sanitizedPreview).toBe('Usage limit reached.');
        expect(issue.teamCredential?.usageLimit).toBeUndefined();
      }
      expect(target.upstreamHits()).toBe(0);
    });

    it('asks for a new share when no shared account works', async () => {
      const target = await startSharedPool(() => ({ active: 'added-later',
        members: { 'added-later': {}, 'signed-out': { status: 'needs_reauth' } } }), ['signed-out']);
      expect(await target.infer()).toContain('share_again_required');
      expect(target.used).toEqual([]);
      expect(target.upstreamHits()).toBe(0);
    });

    it('reads for a watcher with the shared account', async () => {
      const refused = (): never => { throw new Error('Unexpected access'); };
      const github = GITHUB_BROKER_WATCHER_V1;
      const watched = { ...connectedPoolSource, target: { ...connectedPoolSource.target, service: github.service } };
      const accounts: string[] = [];
      const bindingOwner = createConnectedAccountPurposeBindingOwner({
        store: { read: refused, update: refused, subscribe: () => ({ dispose() {} }) }, selectTarget: refused,
        resolveTarget: resolvePoolFixture(() => ({ active: 'added-later', members: { 'added-later': {}, good: {} } })),
        materializeAccount: async ({ account }) => {
          accounts.push(account.accountId);
          return { kind: 'httpHeaders', headers: { Authorization: 'Bearer fixture-only' } };
        },
        projectTargetAccounts: refused, assertTargetAccountMaterializable: async () => {},
      });
      const share = await recordedShareAdmission([shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source: watched,
        poolAccountIds: ['good'] })]).admit({ teamId: 'team-1', resourceId: 'resource-1', source: watched, route: 'brokered' });
      const read = createTeamCredentialBrokerWatcherRead({ purposeBindings: { ...bindingOwner, owner: bindingOwner },
        httpAdapter: { openWebSocket: refused, request: async request => ({ finalUrl: request.url, status: 200, headers: {},
          body: new TextEncoder().encode('[]') }) } });
      const grant = signBrokerAuthority({ v: 1 as const, scope: 'automation_event_watcher' as const, grantId: 'watcher-grant',
        aud: authority.payload.aud, teamId: 'team-1', resourceId: 'resource-1', initiator: authority.payload.initiator,
        target: authority.payload.target, issuedAt: 100, expiresAt: 200, resourceRevision: 7, source: watched,
        activationBinding: 'f'.repeat(64), consumer: { occurrenceId: 'active-watcher', purpose: {
          consumer: { pluginId: github.service.pluginId, localId: github.attemptActionId }, purpose: github.purposeId } } });
      expect(await read({ authority: grant, source: share, requestId: 'read-1',
        request: { method: 'GET', pathAndQuery: '/v1/repos/acme/widgets/events' } })).toMatchObject({ ok: true });
      expect(accounts).toEqual(['good']);
    });
  });

  it('leaves a borrowed pool account to the record of the person it belongs to', async () => {
    const poolShare = recordedShareAdmission([shareEntry({ teamId: 'team-1', resourceId: 'resource-1', source: connectedPoolSource,
      poolAccountIds: [source.target.account.accountId] })]);
    // The pool's owner opens nothing for the borrowed account; the member goes on to its real owner.
    const pool = await startTarget(async () => ({ ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
      source: connectedPoolSource, operation: authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: true }), {
      pool: { source: connectedPoolSource, currentMember: () => source.target.account.accountId },
      borrowed: { memberKey: 'opaque-member', endpointUrl: 'http://127.0.0.1:8317/v1' } });
    expect(await pool.infer()).toMatch(/^HTTP\/1\.1 2/u);
    expect(pool.order).toEqual(['home-admission']);
    const realOwner = await startTarget(async request => admittedFor(request), { shareAdmission: recordedShareAdmission([]) });
    expect(await realOwner.infer()).toContain('share_again_required');
    expect(realOwner.upstreamHits()).toBe(0);
    const ownAccount = await startTarget(async () => ({ ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
      source: connectedPoolSource, operation: authority.payload.consumer, usageEventId: 'usage-2', quotaVisible: true }), {
      pool: { source: connectedPoolSource, currentMember: () => source.target.account.accountId }, shareAdmission: poolShare });
    expect(await ownAccount.infer()).toContain('HTTP/1.1 200');
  });

  it('opens endpoint metadata for a borrowed active pool and admits inference without local custody', async () => {
    const target = await startTarget(async request => {
      expect(request.sourceMemberKey).toBe('opaque-member');
      return { ok: true, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
        source: connectedPoolSource, operation: authority.payload.consumer, usageEventId: 'opaque-home-admission', quotaVisible: false };
    }, {
      borrowed: { memberKey: 'opaque-member', endpointUrl: 'http://127.0.0.1:8317/v1' },
      pool: { source: connectedPoolSource, currentMember: () => { throw new Error('Unowned Account lookup'); } },
      sourceCustodyUnavailable: true,
    });
    const metadata = await target.readEndpoint();
    expect(metadata).toContain('HTTP/1.1 204');
    expect(metadata).toContain(`${PROVIDER_BROKER_ENDPOINT_PATH_HEADER}: /v1`);
    expect(metadata).not.toContain('8317');
    expect(target.order).toEqual([]);
    const inference = await target.infer();
    expect(inference).toContain('HTTP/1.1 204');
    expect(inference).toContain('opaque-home-admission');
    expect(inference).not.toContain('opaque-member');
    expect(target.upstreamHits()).toBe(0);
    expect(target.order).toEqual(['home-admission']);
  });

  it('preserves the custodian reconnect refusal after one Home admission per request', async () => {
    // The Home's per-request admission does not re-read source sign-in
    // health; the broker's own source owner produces the typed refusal that
    // the in-turn failure history presents.
    let reconnect = false;
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>(async (request) => admittedFor(request));
    const target = await startTarget(admitRequest, { sourceReconnectRequired: () => reconnect });

    expect(await target.infer()).toContain('HTTP/1.1 200 OK');
    reconnect = true;
    const refused = await target.infer();

    expect(refused).not.toContain('HTTP/1.1 200');
    expect(refused).toContain('connected_service_credential_reconnect_required');
    expect(admitRequest).toHaveBeenCalledTimes(2);
    expect(target.upstreamHits()).toBe(1);
  });

  it('refuses an inactive job without aborting its retained physical claim', async () => {
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>()
      .mockImplementationOnce(async (request) => admittedFor(request))
      .mockImplementationOnce(async () => ({
        ok: false as const,
        reasonCode: 'team_credential_usage_limit' as const,
      }))
      .mockImplementationOnce(async () => ({ ok: false as const, reasonCode: 'resource_forbidden' as const }));
    const target = await startTarget(admitRequest);

    const first = await target.infer();
    expect(first).toContain('HTTP/1.1 200 OK');
    expect(target.order).toEqual(['home-admission', 'source-custody']);

    const limited = await target.infer();
    expect(limited).toContain('HTTP/1.1 403');
    expect(target.custody.retire).not.toHaveBeenCalled();

    const revoked = await target.infer();
    expect(revoked).toContain('HTTP/1.1 403');
    expect(target.custody.acquire).toHaveBeenCalledOnce();
    expect(target.custody.retire).not.toHaveBeenCalled();
  });

  it('ends a Session stream after its whole answer and serves the next stream from the same gateway', async () => {
    const target = await startTarget(async request => admittedFor(request));
    for (const _request of ['first', 'second']) {
      const answer = await target.infer('keep-alive');
      expect(answer).toContain('HTTP/1.1 200 OK');
      expect(answer).toMatch(/connection: close/iu);
      expect(answer).toMatch(/\r\n0\r\n\r\n$/u);
    }
    expect(target.upstreamHits()).toBe(2);
    expect(target.custody.retire).not.toHaveBeenCalled();
  });

  it('keeps a signed Run stream serving after its source catalog publication changes', async () => {
    let catalogRevision = 'source-revision-7';
    const target = await startTarget(async request => admittedFor(request), {
      sourceRevision: () => catalogRevision,
    });
    const [first, second] = await target.inferOnOneStream([
      {},
      { before: () => { catalogRevision = 'new-source-publication'; } },
    ]);
    expect(first).toContain('HTTP/1.1 200 OK');
    expect(second).toContain('HTTP/1.1 200 OK');
    expect(target.upstreamHits()).toBe(2);
    expect(target.custody.acquire).toHaveBeenCalledOnce();
  });

  it('refuses the next request after a resource revision makes the admitted job inactive', async () => {
    let resourceRevision = 7;
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>(async request => resourceRevision === 7
      ? admittedFor(request)
      : { ok: false as const, reasonCode: 'resource_forbidden' as const });
    const target = await startTarget(admitRequest, { resourceRevision: () => resourceRevision });

    const [first, second] = await target.inferOnOneStream([
      {},
      { before: () => { resourceRevision = 8; } },
    ]);

    expect(first).toContain('HTTP/1.1 200 OK');
    expect(second).toContain('HTTP/1.1 403');
    // The broker keeps the admitted revision for this stream and Home alone
    // decides that its job is no longer active.
    expect(admitRequest.mock.calls.map(([request]) => request.expectedResourceRevision)).toEqual([7, 7]);
    expect(target.upstreamHits()).toBe(1);
    expect(target.custody.acquire).toHaveBeenCalledOnce();
    expect(target.custody.retire).not.toHaveBeenCalled();
  });

  it('serves admitted models while the job is active and refuses all models after resource withdrawal', async () => {
    let resourceRevision = 7;
    let allowedModelIds = ['gpt-5', 'gpt-5-mini'];
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>(async request => resourceRevision === 7
      ? admittedFor(request)
      : { ok: false as const, reasonCode: 'resource_forbidden' as const });
    const target = await startTarget(admitRequest, {
      resourceRevision: () => resourceRevision,
      requestPolicy: () => ({ allowedProtocolKinds: null, allowedModelIds, reasoningEffort: null }),
    });

    const responses = await target.inferOnOneStream([
      { model: 'gpt-5' },
      { model: 'gpt-5-mini' },
      // The custodian changes policy and revision; the old job is inactive.
      { model: 'gpt-5-mini', before: () => { resourceRevision = 8; allowedModelIds = ['gpt-5']; } },
      { model: 'gpt-5' },
    ]);

    expect(responses[0]).toContain('HTTP/1.1 200 OK');
    expect(responses[1]).toContain('HTTP/1.1 200 OK');
    expect(responses[2]).toContain('HTTP/1.1 403');
    expect(responses[2]).toContain('resource_forbidden');
    expect(responses[3]).toContain('HTTP/1.1 403');
    expect(admitRequest.mock.calls.map(([request]) => [request.requestFacts.modelId, request.expectedResourceRevision]))
      .toEqual([['gpt-5', 7], ['gpt-5-mini', 7], ['gpt-5-mini', 7], ['gpt-5', 7]]);
    expect(target.upstreamHits()).toBe(2);
    // One operation, one joined source projection, nothing retired.
    expect(target.custody.acquire).toHaveBeenCalledOnce();
    expect(target.custody.retire).not.toHaveBeenCalled();
  });

  it('reuses the current Pool custody on one stream after each request is admitted', async () => {
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>()
      .mockImplementationOnce(async request => ({ ...admittedFor(request), source: connectedPoolSource }))
      .mockImplementationOnce(async request => ({ ...admittedFor(request), source: connectedPoolSource }))
      .mockImplementationOnce(async () => ({ ok: false as const, reasonCode: 'resource_forbidden' as const }));
    const target = await startTarget(admitRequest, {
      pool: { source: connectedPoolSource, currentMember: () => 'source-account' },
    });

    const [first, second, refused] = await target.inferOnOneStream([{}, {}, {}]);

    expect(first).toContain('HTTP/1.1 200 OK');
    expect(second).toContain('HTTP/1.1 200 OK');
    expect(refused).toContain('HTTP/1.1 403');
    expect(admitRequest).toHaveBeenCalledTimes(3);
    expect(target.upstreamHits()).toBe(2);
    expect(target.custody.acquire).toHaveBeenCalledOnce();
  });

  it('forwards a Pool request with the member the Home admitted when the Pool rotates before acquisition', async () => {
    let poolMember = 'account-a';
    const admitted: string[] = [];
    const target = await startTarget(async (request) => {
      admitted.push(request.sourceMemberKey);
      // The Pool switches members (a usage limit) after the Home admitted A.
      poolMember = 'account-b';
      return { ok: true as const, resourceId: 'resource-1', brokerMachineId: 'broker-machine',
        source: connectedPoolSource, operation: authority.payload.consumer, usageEventId: 'usage-1', quotaVisible: false };
    }, { pool: { source: connectedPoolSource, currentMember: () => poolMember } });

    const response = await target.infer();

    expect(response).toContain('HTTP/1.1 200 OK');
    expect(admitted).toEqual([computeTeamCredentialSourceMemberKeyV1({
      kind: 'connected_account', service: source.target.account.service, connectedAccountId: 'account-a',
    })]);
    expect(target.upstreamHits()).toBe(1);
    // Custody materializes exactly the admitted member, never the rotated one.
    const acquired = JSON.stringify(vi.mocked(target.custody.acquire).mock.calls.map(([input]) => input.purposeBindings));
    expect(acquired).toContain('account-a');
    expect(acquired).not.toContain('account-b');
  });

  it('refuses the second request on one keep-alive stream when Home refuses it, with one upstream hit', async () => {
    const admitRequest = vi.fn<Parameters<typeof startTarget>[0]>()
      .mockImplementationOnce(async (request) => admittedFor(request))
      .mockImplementationOnce(async () => ({ ok: false as const, reasonCode: 'resource_forbidden' as const }));
    const target = await startTarget(admitRequest);

    const [first, second] = await target.inferOnOneStream([{}, {}]);

    expect(first).toContain('HTTP/1.1 200 OK');
    expect(second).toContain('HTTP/1.1 403');
    expect(second).toContain('resource_forbidden');
    // The existing stream's second request was admitted online, not reused.
    expect(admitRequest).toHaveBeenCalledTimes(2);
    expect(target.upstreamHits()).toBe(1);
    // The refused request reached no source custody. The Home writes a
    // UsageEvent only inside an admitted response (proven against the real
    // Home in providerBrokerAdmission.sqlite.integration.spec.ts), so the
    // refusal is the "no second usage" fact at this boundary.
    expect(target.order).toEqual(['home-admission', 'source-custody', 'home-admission']);
  });
});
