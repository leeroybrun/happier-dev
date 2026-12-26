import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import axios from 'axios';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';

import {
  API_TOKEN_FULL_GRANT_V1,
  ACCOUNT_API_TOKENS_LIST_HTTP_PATH_V1,
  FeaturesResponseSchema,
  SessionAgentSpawnPolicyV1Schema,
  SessionInputAdmissionResultV1Schema,
  sealSessionOwnerMetadataEnvelopeV1,
  signExternalActionApprovalInputV1,
  ApprovalRequestV2Schema,
  AccountProfileSchema,
  ApprovalExecutionOriginV1Schema,
  ExternalActionExecutionAuthorizationV1Schema,
  type ApprovalExecutionOriginV1,
  type ApprovalRequestV2,
} from '@happier-dev/protocol';
import { buildApprovalExecutionOriginV1, createActionExecutor, type ActionExecutorDeps } from '@happier-dev/protocol/actions/actionExecutor';
import { APPROVED_ASK_REPLAY_VERIFY_HEADER_V1 } from '@happier-dev/protocol/actions/externalActionApi';
import { DISCUSSION_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/discussions/idsV1';
import { DiscussionCreateInputV1Schema } from '@happier-dev/protocol/discussions/actions';
import { projectApprovalExecutionForObservation } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { decideApprovalRequestTransition } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { createActionAutomationHttpPortV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { SessionActionRpcOriginV1Schema } from '@happier-dev/protocol/socketRpc';
import { PrivateLabelReadV1Schema } from '@happier-dev/protocol/crypto/privateLabelV1';

import { verifyExternalActionExecutionAuthorizationCurrent } from '@/api/externalActionExecutionAuthorization';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createDaemonApprovalExecutionOriginCurrentness, createDaemonApprovalExecutionOriginCurrentnessFromCredentials, createDaemonExternalActionTargetResolver } from './daemonExternalActionTargetResolver';

const origin: ApprovalExecutionOriginV1 = {
  v: 1,
  authority: 'account_automation',
  surface: 'api',
  caller: { kind: 'host' },
  serverId: 'home-1',
  accountId: 'account-1',
  principalId: 'account-1',
  credentialId: '11111111-1111-4111-8111-111111111111',
  sessionId: 'session-1',
  target: { kind: 'session', sessionId: 'session-1' },
  actionId: 'session.message.send',
  requestId: 'request-1',
};

describe('daemon approval execution-origin currentness', () => {
  it('keeps ordinary Workflow Canvas approval on its original Account with both retry IDs omitted', async () => {
    const actionId = DISCUSSION_CREATE_ACTION_ID_V1;
    const runId = 'canvas-run';
    const accountId = 'requester-account';
    const machineId = 'shared-machine';
    const input = DiscussionCreateInputV1Schema.parse({
      title: 'Review the canvas',
      anchor: { kind: 'canvas', canvas: {
        ref: { serverId: 'home', artifactId: 'canvas-artifact' },
        revision: { headerVersion: 1, bodyVersion: 2 },
      } },
      firstMessage: { content: { v: 1, parts: [{ t: 'text', text: 'Can we review this?' }] } },
    });
    const origin = ApprovalExecutionOriginV1Schema.parse(buildApprovalExecutionOriginV1({
      actionId, input, targetSessionId: null,
      context: { surface: 'agent', authority: 'account_automation', serverId: 'home', serverIdentityId: 'home',
        runtimeAccountId: accountId, defaultSessionMachineId: machineId, actionRequestId: `${runId}/create/0`,
        callerPermissionMode: 'default', actionCaller: { kind: 'workflowRun', runId,
          authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } } },
    }));
    const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'system' }, actionId, actionArgs: input, summary: 'Create a Canvas Discussion',
      executionOriginV1: origin, approval: { flow: 'deferred', result: 'required' } });
    const check = (installedAccountId: string) => createDaemonApprovalExecutionOriginCurrentness({
      accountId: installedAccountId, machineId, serverId: 'home',
      resolveCurrentMachineExecutionOriginContext: async () => ({ machineId, serverIdentityId: 'home' }),
      resolveTarget: async ({ target }) => target ?? null,
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      resolveCurrentSessionAgentSpawnPolicyV1: async () => SessionAgentSpawnPolicyV1Schema.parse({}),
    });
    const stale: string[] = [];
    const publish = vi.fn();
    const replay = { origin, request, onVerifiedCanvasDiscussionReplay: publish, reportStale: (reason: string) => stale.push(reason) };

    expect(await check('installed-custodian-account')(replay)).toBe(false);
    expect(stale).toEqual(['account_changed']);
    const admitted = await check(accountId)(replay);
    expect({ admitted, stale }).toEqual({ admitted: true, stale: ['account_changed'] });
    expect(publish).not.toHaveBeenCalled();
  });

  it('authenticates the retained publisher identity with the original signed plugin permission request', async () => {
    const keys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(47));
    const actionId = 'plugins.permissions.grants.request';
    const target = { kind: 'machine' as const, machineId: 'machine-1' };
    const actionArgs = { pluginId: 'acme.voice', capability: 'reviews.comments.write.direct',
      targetScope: { kind: 'account' }, subject: { kind: 'general' },
      requester: { kind: 'plugin', pluginId: 'acme.voice' }, reason: 'Reach the declared service' };
    const materialization = { pluginId: 'acme.voice', machineId: target.machineId, materializationId: 'admitted-install' };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-plugin-invocation-proof', binding: {
      serverIdentityId: 'home-1', accountId: 'account-1', custodianAccountId: 'account-1', machineId: target.machineId,
      installationId: 'installation-1', authentication: { kind: 'account', tokenEpoch: 1 }, actionId: 'action.invoke',
      requestId: 'plugin-invocation', requestEnvelopeDigest: 'a'.repeat(43), target,
    } });
    const executionOrigin = buildApprovalExecutionOriginV1({ actionId, input: actionArgs, targetSessionId: null, context: {
      surface: 'plugin', authority: 'account_automation', serverId: 'profile', serverIdentityId: 'home-1',
      runtimeAccountId: 'account-1', actionRequestId: authorization.binding.requestId, externalActionTarget: target,
      externalActionExecutionAuthorization: authorization,
      actionCaller: { kind: 'plugin', pluginId: materialization.pluginId, contributionLocalId: 'voice',
        sourceCustody: { kind: 'development', registeredRootId: 'voice-root' }, materialization },
      signExternalActionApprovalInput: ({ input, target: signedTarget }) => signExternalActionApprovalInputV1({
        authorizationToken: authorization.token, actionId, input, target: signedTarget, privateKey: keys.secretKey }),
    } });
    if (!executionOrigin) throw new Error('Expected the signed plugin approval origin');
    const verify = vi.fn(async (_args: object) => true);
    const currentness = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1', machineId: target.machineId, serverId: 'profile',
      resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: target.machineId, serverIdentityId: 'home-1' }),
      resolveTarget: async () => target, isAccountCurrent: async () => true, listAccountApiTokens: async () => ({ tokens: [] }),
      externalActionMachinePublicKey: keys.publicKey, isPluginInstalled: async () => true,
      verifyExternalExecutionAuthorization: verify,
    });
    await expect(currentness({ origin: executionOrigin, actionInput: actionArgs })).resolves.toBe(true);
    // Running work continues with its input and no stored Ask, so it is not a replay.
    expect(verify.mock.lastCall?.[0]).not.toHaveProperty('approvedAskReplay');
    // The same origin with its stored request is the replay of an Ask, which Home admits again.
    const request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'system' }, actionId, actionArgs, summary: 'Request a permission', executionOriginV1: executionOrigin,
      approval: { flow: 'deferred', result: 'required' } });
    await expect(currentness({ origin: executionOrigin, request })).resolves.toBe(true);
    expect(verify.mock.lastCall?.[0]).toHaveProperty('approvedAskReplay', true);
    await expect(currentness({ origin: { ...executionOrigin, pluginPermissionGrantCallerMaterializationV1: {
      ...materialization, materializationId: 'replacement-install',
    } }, actionInput: actionArgs })).resolves.toBe(false);
  });

  it.each([
    ['account_changed', { accountId: 'other-account' }],
    ['home_changed', { serverIdentityId: 'other-home' }],
    ['machine_changed', { machineId: 'other-machine' }],
  ] as const)('names the refusing %s fact without disclosing origin values', async (reason, changed) => {
    const currentness = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1', machineId: 'machine-1', serverId: 'profile',
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: 'machine-1' }),
      resolveTarget: async () => ({ kind: 'machine', machineId: 'machine-1' }),
      isAccountCurrent: async () => true, listAccountApiTokens: async () => ({ tokens: [] }),
    });
    const reasons: string[] = [];
    expect(await currentness({ origin: { v: 1, surface: 'ui', authority: 'present_user', caller: { kind: 'host' },
      actionId: 'session.spawn_new', requestId: 'request', serverId: 'profile', serverIdentityId: 'home-1',
      accountId: 'account-1', machineId: 'machine-1', ...changed }, reportStale: value => reasons.push(value) })).toBe(false);
    expect(reasons).toEqual([reason]);
  });
  it.each([
    { source: 'controller', locallyTracked: false, homeCurrent: true, staleReason: null },
    { source: 'receiver', locallyTracked: true, homeCurrent: true, staleReason: null },
    // The Agent's Session has stopped since it asked; Home still accepts the request it was allowed to make.
    { source: 'receiver', locallyTracked: false, homeCurrent: true, staleReason: null },
    { source: 'controller', locallyTracked: false, homeCurrent: false, staleReason: 'credential_changed', authorizationRefusal: 'effect_family' },
    // A bare 403 names no refusal of Home's, so the person's approval stays usable.
    { source: 'controller', locallyTracked: false, homeCurrent: false, staleReason: 'credential_changed', keepsApproval: true },
    { source: 'controller', locallyTracked: false, homeCurrent: false, staleReason: 'session_changed', authorizationRefusal: 'source_before_principal' },
    { source: 'controller', locallyTracked: false, homeCurrent: false, staleReason: 'session_changed', authorizationRefusal: 'source_after_principal' },
    { source: 'controller', locallyTracked: false, homeCurrent: false, staleReason: null, authorizationRefusal: 'authorization_token' },
  ])('replays an approved terminal list from $source (local=$locallyTracked, Home=$homeCurrent, refusal=$authorizationRefusal)', async ({
    source, locallyTracked, homeCurrent, staleReason, authorizationRefusal, keepsApproval,
  }) => {
    const keys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(91));
    const actionId = 'machines.terminal.list';
    const target = { kind: 'machine' as const, machineId: 'receiver' };
    const actionArgs = { serverId: 'home-1', machineId: target.machineId };
    const caller = { kind: 'session' as const, sessionId: 'source-session', starterDepth: 0, turnDepth: 0 };
    const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1, caller, sourceTurnId: 'source-turn',
      requestId: 'terminal-list', callerPermissionMode: 'yolo' });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-terminal-list-proof', binding: {
      serverIdentityId: 'home-1', accountId: 'account-1', custodianAccountId: 'account-1', machineId: target.machineId,
      installationId: 'receiver-installation', authentication: { kind: 'account', tokenEpoch: 1 }, actionId,
      requestId: sessionActionOrigin.requestId, requestEnvelopeDigest: 'a'.repeat(43), target, sessionActionOrigin,
      sessionActionSource: { machineId: source, installationId: `${source}-installation` },
    } });
    const executionOrigin = buildApprovalExecutionOriginV1({ actionId, input: actionArgs, targetSessionId: null, context: {
      surface: 'agent', authority: 'account_automation', actionCaller: caller, serverId: 'profile', serverIdentityId: 'home-1',
      runtimeAccountId: 'account-1', actionRequestId: sessionActionOrigin.requestId, externalActionTarget: target,
      externalActionExecutionAuthorization: authorization, callerPermissionMode: sessionActionOrigin.callerPermissionMode,
      sessionInputSource: { sourceSessionId: caller.sessionId, sourceTurnId: sessionActionOrigin.sourceTurnId, via: 'action' },
      signExternalActionApprovalInput: ({ input, target: signedTarget }) => signExternalActionApprovalInputV1({
        authorizationToken: authorization.token, actionId, input, target: signedTarget, privateKey: keys.secretKey }),
    } });
    let request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'system' }, actionId, actionArgs, summary: 'List terminals', executionOriginV1: executionOrigin,
      approval: { flow: 'deferred', result: 'required' } });
    const currentness = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1', machineId: target.machineId, serverId: 'profile', externalActionMachinePublicKey: keys.publicKey,
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: target.machineId }),
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'receiver-token', encryption: null } }),
      isAccountCurrent: async () => true, listAccountApiTokens: async () => ({ tokens: [] }),
      isSessionCallerCurrent: async ({ caller: candidate }) => locallyTracked && candidate.sessionId === caller.sessionId,
      resolveCurrentPermissionMode: async () => 'yolo',
      resolveCurrentSessionAgentSpawnPolicyV1: async () => SessionAgentSpawnPolicyV1Schema.parse({}),
      verifyExternalExecutionAuthorization: args => verifyExternalActionExecutionAuthorizationCurrent({ ...args,
        privateKey: keys.secretKey, installationId: 'receiver-installation', serverHttpBaseUrl: 'https://home.example' }),
    });
    const terminalList = { ok: true, terminals: [] };
    const terminalRead = vi.fn(async () => terminalList);
    const shared = { approvalsGet: async () => request,
      approvalsUpdate: async ({ request: value }: Parameters<NonNullable<ActionExecutorDeps['approvalsUpdate']>>[0]) => {
        const transition = decideApprovalRequestTransition(request, value);
        if (!transition.ok) return transition;
        request = ApprovalRequestV2Schema.parse(value);
        return { ok: true as const };
      },
      sessionSendMessage: async ({ localId }: Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0]) =>
        SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId }),
    };
    const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), ...shared,
      isApprovalExecutionOriginCurrent: currentness,
      machineTerminalAction: terminalRead,
    });
    const decider = createActionExecutor({ ...shared,
      approvalRequestApprovedReplay: async ({ artifactId, decision, context, onReplayDispatched }) => {
        onReplayDispatched?.();
        // The App leaves a deferred Ask open and forwards the person's decision for the daemon to record.
        if (decision) return executor.execute('approval.request.decide', { artifactId, decision }, context);
        return executor.replayApprovedApprovalRequest({ artifactId, callerAuthority: 'present_user' });
      },
    });
    // Home HTTP, Machine transport, live Session and terminal reads, and Artifact storage are boundaries.
    const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
      expect(url).toBe(`https://home.example/v1/actions/${actionId}/execution-authorization/verify`);
      expect(body).toMatchObject({ binding: authorization.binding });
      expect(config?.headers).toMatchObject({ [APPROVED_ASK_REPLAY_VERIFY_HEADER_V1]: '1' });
      if (authorizationRefusal === 'effect_family') return { status: 403, data: { error: 'credential_scope_denied', authorizationRefusal } };
      if (authorizationRefusal) return { status: 401, data: { error: 'invalid_token', authorizationRefusal } };
      return { status: homeCurrent ? 200 : 403, data: homeCurrent ? { ok: true } : {} };
    });
    try {
      const result = await decider.execute('approval.request.decide', { artifactId: 'terminal-list-approval', decision: 'approve' },
        { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, runtimeAccountId: 'account-1',
          serverId: 'profile', serverIdentityId: 'home-1' });
      if (staleReason || authorizationRefusal) {
        const failure = staleReason ? { errorCode: 'approval_stale', details: { reason: staleReason } }
          : { errorCode: 'invalid_token' };
        if (keepsApproval) {
          expect(result).toMatchObject({ ok: false, effectAttempted: false, ...failure });
          expect(request).toMatchObject({ status: 'approved', actionArgs });
          expect(request.execution).toBeUndefined();
          expect(terminalRead).not.toHaveBeenCalled();
          return;
        }
        expect(request, JSON.stringify(result)).toMatchObject({ status: 'failed',
          execution: { ok: false, effectAttempted: false, ...failure } });
        expect(projectApprovalExecutionForObservation(request)).toMatchObject({
          ok: false, effectAttempted: false, ...failure,
        });
        expect(terminalRead).not.toHaveBeenCalled();
      } else {
        expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed' } });
        expect(terminalRead).toHaveBeenCalledWith(expect.objectContaining({ actionId, input: actionArgs }));
      }
    } finally {
      post.mockRestore();
    }
  });

  it.each((['ui', 'session', 'external'] as const).flatMap(kind => [
    { kind, widening: false }, { kind, widening: true },
  ]))('executes only an admitted signed $kind narrowed process subset (widening: $widening)', async ({ kind, widening }) => {
    const keys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
    const actionId = 'machines.processes.stop' as const;
    const target = { kind: 'session' as const, sessionId: 'session-1' };
    const process = { ref: 'process-one', expect: { level: 'proven' as const,
      owner: { kind: 'session' as const, sessionId: 'session-1' } } };
    const actionArgs = { machineId: 'machine-1', targets: [process, { ...process, ref: 'process-two' }] };
    const narrowedInput = { ...actionArgs, targets: [{ ...process, ...(widening ? { ref: 'process-added' } : {}) }] };
    const caller = { kind: 'session' as const, sessionId: 'session-1', starterDepth: 0, turnDepth: 0 };
    const sessionActionOrigin = SessionActionRpcOriginV1Schema.parse({ v: 1, caller,
      sourceTurnId: 'turn-1', callerPermissionMode: 'yolo', requestId: 'narrowed-choice' });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-narrowing-proof', binding: {
      serverIdentityId: 'home-1', accountId: 'account-1', custodianAccountId: 'account-1', installationId: 'installation-1',
      machineId: 'machine-1', actionId, requestId: 'narrowed-choice', requestEnvelopeDigest: 'a'.repeat(43), target,
      ...(kind === 'external'
        ? { principalId: 'account-1', credentialId: '11111111-1111-4111-8111-111111111111', grant: API_TOKEN_FULL_GRANT_V1 }
        : { authentication: { kind: 'account', tokenEpoch: 7 }, ...(kind === 'session'
          ? { sessionActionOrigin, sessionActionSource: { machineId: 'machine-1', installationId: 'installation-1' } } : {}) }),
    } });
    const executionOrigin = buildApprovalExecutionOriginV1({ actionId, input: actionArgs, targetSessionId: target.sessionId, context: {
      surface: kind === 'ui' ? 'ui' : kind === 'session' ? 'agent' : 'api',
      authority: kind === 'ui' ? 'present_user' : 'account_automation',
      actionCaller: kind === 'session' ? caller : { kind: 'host' }, serverId: 'profile', serverIdentityId: 'home-1',
      runtimeAccountId: 'account-1', actionRequestId: 'narrowed-choice', externalActionTarget: target,
      externalActionExecutionAuthorization: authorization,
      ...(kind === 'external' ? { externalActionCredential: { accountId: 'account-1', principalId: 'account-1',
        credentialId: '11111111-1111-4111-8111-111111111111', grant: API_TOKEN_FULL_GRANT_V1 } } : {}),
      ...(kind === 'session' ? { callerPermissionMode: 'yolo',
        sessionInputSource: { sourceSessionId: caller.sessionId, sourceTurnId: 'turn-1', via: 'action' } } : {}),
      signExternalActionApprovalInput: ({ input, target: signedTarget }) => signExternalActionApprovalInputV1({
        authorizationToken: authorization.token, actionId, input, target: signedTarget, privateKey: keys.secretKey }),
    } });
    expect(executionOrigin).not.toBeNull();
    if (!executionOrigin) throw new Error('Canonical signed approval origin was unavailable');
    let request = ApprovalRequestV2Schema.parse({ v: 2, status: 'open', createdAtMs: 1, updatedAtMs: 1,
      createdBy: { surface: 'system' }, actionId, actionArgs, summary: 'Stop selected work', executionOriginV1: executionOrigin,
      approval: { flow: 'deferred', result: 'required' } });
    const originIsCurrent = createDaemonApprovalExecutionOriginCurrentness({ accountId: 'account-1', machineId: 'machine-1', serverId: 'profile',
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: 'machine-1' }),
      resolveTarget: async () => target, isAccountCurrent: async () => true, listAccountApiTokens: async () => ({ tokens: [] }),
      externalActionMachinePublicKey: keys.publicKey,
      // Home authorization/Session permission reads and the native driver are external boundaries;
      // signature verification, catalog, decision transition and Action replay all remain real.
      verifyExternalExecutionAuthorization: async () => true, isSessionCallerCurrent: async () => true,
      resolveCurrentPermissionMode: async () => 'yolo',
      resolveCurrentSessionAgentSpawnPolicyV1: async () => SessionAgentSpawnPolicyV1Schema.parse({}),
    });
    expect(await originIsCurrent({ origin: executionOrigin, request })).toBe(true);
    const effects: unknown[] = [];
    const approved: unknown[] = [];
    const publications: string[] = [];
    const executor = createActionExecutor({ ...createUnavailableActionTransportDeps(), approvalsGet: async () => request,
      approvalsUpdate: async ({ request: value }) => {
        const transition = decideApprovalRequestTransition(request, value);
        if (!transition.ok) return transition;
        request = ApprovalRequestV2Schema.parse(value);
        if (request.status === 'approved') approved.push(request);
        return { ok: true };
      },
      isApprovalExecutionOriginCurrent: originIsCurrent,
      // The Account index and Session input delivery are network boundaries;
      // real automation selection and approval settlement consume their answers.
      actionAutomations: createActionAutomationHttpPortV1({ accountId: 'account-1',
        request: async () => ({ v: 1, rows: [] }),
      }),
      sessionSendMessage: async ({ sessionId, localId }) => {
        publications.push(sessionId);
        return SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId });
      },
      machineProcessesAction: async ({ input }) => {
        effects.push(input);
        return { status: 'ended', outcomes: [{ ref: process.ref, outcome: 'ended', freedBytes: 4096 }] };
      },
    });
    const result = await executor.execute('approval.request.decide', { artifactId: 'signed-choice', decision: 'approve', narrowedInput },
      { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
        runtimeAccountId: 'account-1', serverId: 'profile', serverIdentityId: 'home-1' });
    if (widening) {
      expect(result).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      expect(effects).toEqual([]);
      expect(request.status).toBe('open');
      expect(request.actionArgs).toEqual(actionArgs);
      expect(publications).toEqual([]);
      return;
    }
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { status: 'executed' } });
    expect(effects).toEqual([narrowedInput]);
    expect(publications).toEqual(kind === 'session' ? [caller.sessionId] : []);
    expect(approved).toEqual([expect.objectContaining({ actionArgs, executionOriginV1: executionOrigin,
      decision: expect.objectContaining({ authority: 'present_user', narrowedInput }) })]);
    // Settled history drops operands the Action declares no projection for (ddbce367980).
    expect(request).toMatchObject({ status: 'executed', actionArgs: null });
  });
  it('rechecks signed ordinary Account approval without requiring descriptive PAT fields', async () => {
    const keys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(19));
    const target = { kind: 'machine' as const, machineId: 'machine-1' };
    const actionArgs = { homeId: 'home-1', managedId: 'managed', expectedIntentRevision: 0 };
    const authorization = { v: 1 as const, token: 'ordinary-home-proof', binding: {
      accountId: 'account-1', authentication: { kind: 'account' as const, tokenEpoch: 7 },
      serverIdentityId: 'home-1', machineId: 'machine-1', custodianAccountId: 'account-1', installationId: 'installation-1',
      actionId: 'machines.managed.bootstrap.retry', requestId: 'retry', requestEnvelopeDigest: 'a'.repeat(43), target,
    } };
    const accountOrigin: ApprovalExecutionOriginV1 = { v: 1, authority: 'present_user', surface: 'ui',
      caller: { kind: 'host' }, serverId: 'profile', serverIdentityId: 'home-1', accountId: 'account-1', machineId: 'machine-1',
      actionId: 'machines.managed.bootstrap.retry', requestId: 'retry', target,
      externalActionExecutionAuthorization: authorization,
      externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token,
        actionId: 'machines.managed.bootstrap.retry', input: actionArgs, target, privateKey: keys.secretKey }),
    };
    const request: ApprovalRequestV2 = { v: 2, status: 'approved', createdAtMs: 1, updatedAtMs: 2,
      createdBy: { surface: 'system' }, actionId: accountOrigin.actionId, actionArgs, summary: 'approval',
      decision: { kind: 'approve', decidedAtMs: 2 }, executionOriginV1: accountOrigin };
    let current = true;
    // Home verification is the external currentness boundary. The signed
    // input and replay origin owner are exercised directly, without a PAT.
    const check = createDaemonApprovalExecutionOriginCurrentness({ accountId: 'account-1', machineId: 'machine-1', serverId: 'profile',
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: 'machine-1' }),
      resolveTarget: async () => target, isAccountCurrent: async () => true, listAccountApiTokens: async () => { throw new Error('Unexpected PAT lookup'); },
      externalActionMachinePublicKey: keys.publicKey, verifyExternalExecutionAuthorization: async () => current,
    });
    expect(await check({ origin: accountOrigin, request })).toBe(true);
    expect(await check({ origin: accountOrigin, request: { ...request, actionArgs: { ...actionArgs, expectedIntentRevision: 1 } } })).toBe(false);
    current = false;
    expect(await check({ origin: accountOrigin, request })).toBe(false);
  });
  it('rechecks layout-1 private permission and locality using Account mode, independently of Session mode', async () => {
    const sessionId = 'c111111111111111111111111';
    const secret = new Uint8Array(32).fill(7);
    const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`,
      encryption: { type: 'legacy' as const, secret } };
    const ownerEnvelope = (permissionMode?: string) => sealSessionOwnerMetadataEnvelopeV1({
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
      material: credentials.encryption, randomBytes: (length) => new Uint8Array(length).fill(3),
      ownerMetadata: { v: 1, workspace: { path: '/owner/repo', machineId: 'machine-1' }, runtime: permissionMode ? { permissionMode } : {} },
    });
    let rawSession = createSessionRecordFixture({ id: sessionId, encryptionMode: 'plain', metadataLayoutVersion: 1, share: null,
      metadata: JSON.stringify({ v: 1, agentPresentation: { agentId: 'codex' } }), ownerMetadata: ownerEnvelope('default') });
    const serverApiUrl = 'https://approval-owner-mode.test';
    // Only the HTTP boundaries are replaced. Identity, Account currentness,
    // Session transport, envelope opening and permission policy remain real.
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      if (String(url).endsWith('/v1/account/profile')) return { status: 200, data: AccountProfileSchema.parse({ id: 'account-1' }) };
      if (String(url).endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'e2ee', version: 1, signingKeyFingerprint: 'a'.repeat(64), contentKeyFingerprint: 'b'.repeat(64), updatedAt: 1 } };
      if (String(url).includes('/v2/sessions/')) return { status: 200, data: { session: rawSession } };
      throw new Error(`Unexpected HTTP request: ${String(url)}`);
    });
    const featureBody = JSON.stringify(FeaturesResponseSchema.parse({ features: {},
      capabilities: { serverIdentity: { serverIdentityId: 'srv_approval_owner_mode' } } }));
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(featureBody, { status: 200 }));
    const request = vi.spyOn(axios, 'request').mockImplementation(async (config) => {
      if (config.method === 'POST' && String(config.url).endsWith(ACCOUNT_API_TOKENS_LIST_HTTP_PATH_V1)) return { status: 200, data: { tokens: [] } };
      throw new Error(`Unexpected HTTP request: ${String(config.url)}`);
    });
    try {
      const transport = await runWithServerHttpBaseUrl(serverApiUrl, () => resolveSessionTransportContext({ reason: 'session-action', credentials, idOrPrefix: sessionId }));
      expect(transport.ok).toBe(true);
      if (!transport.ok) throw new Error(transport.code);
      expect(tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: transport.accountEncryptionCurrentness.mode,
        rawSession: transport.rawSession })).toMatchObject({ machineId: 'machine-1', permissionMode: 'default' });
      const check = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({ credentials, serverApiUrl,
        machineId: 'machine-1', serverId: 'home-1', isSessionCallerCurrent: () => true });
      expect(check).toBeDefined();
      const sessionOrigin: ApprovalExecutionOriginV1 = { v: 1, authority: 'account_automation', surface: 'agent',
        caller: { kind: 'session', sessionId, starterDepth: 0, turnDepth: 0 }, serverId: 'home-1', accountId: 'account-1', machineId: 'machine-1',
        actionId: 'workflow.trigger.add', requestId: 'private-permission-request', callerPermissionMode: 'default' };
      await expect(check!({ origin: sessionOrigin })).resolves.toBe(true);
      const retiredDecisionRequesterCheck = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({ credentials,
        serverApiUrl, machineId: 'machine-1', serverId: 'home-1', isSessionCallerCurrent: () => true,
        ...{ isRequesterCurrent: async () => false },
      });
      // The reviewer invocation only supplies decision custody. Its lifetime is
      // independent of the immutable approval origin being revalidated here.
      await expect(retiredDecisionRequesterCheck!({ origin: sessionOrigin })).resolves.toBe(true);
      const target = { kind: 'session' as const, sessionId };
      const resolveTarget = createDaemonExternalActionTargetResolver({ credentials, serverApiUrl });
      await expect(resolveTarget({ actionId: 'session.open', target, currentMachineId: 'machine-1' })).resolves.toEqual(target);
      rawSession = { ...rawSession, ownerMetadata: ownerEnvelope() };
      await expect(check!({ origin: sessionOrigin })).resolves.toBe(true);
      rawSession = { ...rawSession, ownerMetadata: ownerEnvelope('read-only') };
      await expect(check!({ origin: sessionOrigin })).resolves.toBe(false);
      rawSession = { ...rawSession, id: 'c222222222222222222222222', ownerMetadata: ownerEnvelope('default') };
      await expect(check!({ origin: sessionOrigin })).resolves.toBe(false);
      await expect(resolveTarget({ actionId: 'session.open', target, currentMachineId: 'machine-1' }))
        .rejects.toMatchObject({ code: 'session_detail_invalid_response', schema: 'v2_session_detail',
          issues: [expect.objectContaining({ path: ['session', 'id'] })] });
      rawSession = { ...rawSession, id: sessionId, ownerMetadata: { t: 'plain', v: { v: 1,
        workspace: { path: '/wrong-mode', machineId: 'machine-1' }, runtime: { permissionMode: 'default' } } } };
      await expect(check!({ origin: sessionOrigin })).resolves.toBe(false);
      await expect(resolveTarget({ actionId: 'session.open', target, currentMachineId: 'machine-1' })).resolves.toBeNull();
    } finally { get.mockRestore(); request.mockRestore(); fetch.mockRestore(); }
  });
  it('requires the Session caller owner to prove currentness independently of its effect target', async () => {
    const sessionOrigin = { ...origin, surface: 'agent' as const,
      caller: { kind: 'session' as const, sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 },
      accountId: 'account-1', principalId: undefined, credentialId: undefined,
      callerPermissionMode: 'default' as const,
    };
    let currentMode = 'default';
    const shared = {
      accountId: 'account-1', machineId: 'machine-1', serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: 'machine-1' }),
      resolveTarget: async () => origin.target ?? null,
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      resolveCurrentPermissionMode: async () => currentMode,
    };
    const unavailable = createDaemonApprovalExecutionOriginCurrentness(shared);
    await expect(unavailable({ origin: sessionOrigin })).resolves.toBe(false);
    let callerIsCurrent = true;
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({ ...shared,
      isSessionCallerCurrent: async ({ caller }: { caller: { kind: 'session'; sessionId: string } }) => {
        expect(caller).toEqual({ kind: 'session', sessionId: 'caller-session', starterDepth: 0, turnDepth: 0 });
        return callerIsCurrent;
      },
    });
    await expect(isCurrent({ origin: sessionOrigin })).resolves.toBe(true);
    currentMode = 'read-only';
    await expect(isCurrent({ origin: sessionOrigin })).resolves.toBe(false);
    currentMode = 'default';
    callerIsCurrent = false;
    await expect(isCurrent({ origin: sessionOrigin })).resolves.toBe(false);
  });
  it('binds an unsigned origin to its current local Home profile without conflating it with the cryptographic Home id', async () => {
    const resolveCurrentMachineExecutionOriginContext = vi.fn(async () => ({
      serverIdentityId: 'srv-cryptographic-home', machineId: 'machine-1',
    }));
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext,
      resolveTarget: async () => origin.target ?? null,
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({
        tokens: [{
          tokenId: origin.credentialId!,
          label: PrivateLabelReadV1Schema.parse({ content: { t: 'plain', v: 'automation' }, recipientEnvelope: null }),
          displayPrefix: 'hap_v1_11111111',
          createdAt: '2026-01-01T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: null,
          hasEncryptionAccess: false,
          hasUnattendedTeamAccess: false,
          grant: API_TOKEN_FULL_GRANT_V1,
          parentTokenId: null,
          activeChildCount: 0,
          embedConfig: null,
        }],
      }),
    });

    const localOrigin: ApprovalExecutionOriginV1 = { ...origin, surface: 'cli' };
    await expect(isCurrent({ origin: localOrigin })).resolves.toBe(true);
    await expect(isCurrent({ origin: { ...localOrigin, serverId: 'other-profile' } })).resolves.toBe(false);
  });

  it('accepts a different current-device routing profile only for the same cryptographic Home identity', async () => {
    const keyPair = tweetnacl.sign.keyPair();
    const actionArgs = { sessionId: 'session-1', message: 'approved exact input' };
    const authorization = {
      v: 1 as const,
      token: 'opaque-home-authorization',
      binding: {
        serverIdentityId: 'srv-cryptographic-home',
        accountId: 'account-1',
        custodianAccountId: 'account-1',
        installationId: 'installation-1',
        principalId: 'principal-1',
        credentialId: '11111111-1111-4111-8111-111111111111',
        grant: API_TOKEN_FULL_GRANT_V1,
        machineId: 'machine-1',
        actionId: 'approval.request.create',
        requestId: 'request-1',
        requestEnvelopeDigest: 'A'.repeat(43),
        target: { kind: 'machine' as const, machineId: 'machine-1' },
      },
    };
    const externalOrigin = ApprovalExecutionOriginV1Schema.parse({
      ...origin,
      serverId: 'creator-local-profile-id',
      serverIdentityId: authorization.binding.serverIdentityId,
      principalId: authorization.binding.principalId,
      machineId: 'machine-1',
      externalActionExecutionAuthorization: authorization,
      externalActionInputSignature: signExternalActionApprovalInputV1({
        authorizationToken: authorization.token,
        actionId: origin.actionId,
        target: origin.target!,
        input: actionArgs,
        privateKey: keyPair.secretKey,
      }),
    });
    const request: ApprovalRequestV2 = {
      v: 2,
      status: 'approved',
      createdAtMs: 1,
      updatedAtMs: 2,
      createdBy: { surface: 'system' },
      executionOriginV1: externalOrigin,
      actionId: externalOrigin.actionId,
      actionArgs,
      summary: 'approval',
      decision: { kind: 'approve', decidedAtMs: 2 },
    };
    const verifyExternalExecutionAuthorization = vi.fn(async () => true);
    const resolveCurrentMachineExecutionOriginContext = vi.fn(async () => ({
      serverIdentityId: 'srv-cryptographic-home', machineId: 'machine-1',
    }));
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'current-device-profile-id',
      resolveCurrentMachineExecutionOriginContext,
      resolveTarget: async () => origin.target ?? null,
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [{
        tokenId: authorization.binding.credentialId,
        label: PrivateLabelReadV1Schema.parse({ content: { t: 'plain', v: 'automation' }, recipientEnvelope: null }),
        displayPrefix: 'hap_v1_11111111',
        createdAt: '2026-09-01T00:00:00.000Z',
        lastUsedAt: null,
        expiresAt: null,
        hasEncryptionAccess: false,
        hasUnattendedTeamAccess: false,
        grant: API_TOKEN_FULL_GRANT_V1,
        parentTokenId: null,
        activeChildCount: 0,
        embedConfig: null,
      }] }),
      externalActionMachinePublicKey: keyPair.publicKey,
      verifyExternalExecutionAuthorization,
    });

    await expect(isCurrent({ origin: externalOrigin, request })).resolves.toBe(true);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledOnce();

    resolveCurrentMachineExecutionOriginContext.mockResolvedValueOnce({
      serverIdentityId: 'srv-wrong-home', machineId: 'machine-1',
    });
    await expect(isCurrent({ origin: externalOrigin, request })).resolves.toBe(false);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledOnce();
  });

  it('replays an external approval only through its signed exact input, target, and Home currentness proof', async () => {
    const keyPair = tweetnacl.sign.keyPair();
    const actionArgs = { sessionId: 'session-1', message: 'approved exact input' };
    const authorization = {
      v: 1 as const,
      token: 'opaque-home-authorization',
      binding: {
        serverIdentityId: 'home-1',
        accountId: 'account-1',
        custodianAccountId: 'account-1',
        installationId: 'installation-1',
        principalId: 'principal-1',
        credentialId: '11111111-1111-4111-8111-111111111111',
        grant: API_TOKEN_FULL_GRANT_V1,
        machineId: 'machine-1',
        actionId: 'approval.request.create',
        requestId: 'request-1',
        requestEnvelopeDigest: 'A'.repeat(43),
        target: { kind: 'machine' as const, machineId: 'machine-1' },
      },
    };
    const externalOrigin: ApprovalExecutionOriginV1 = {
      ...origin,
      serverIdentityId: authorization.binding.serverIdentityId,
      principalId: authorization.binding.principalId,
      machineId: 'machine-1',
      externalActionExecutionAuthorization: authorization,
      externalActionInputSignature: signExternalActionApprovalInputV1({
        authorizationToken: authorization.token,
        actionId: origin.actionId,
        target: origin.target!,
        input: actionArgs,
        privateKey: keyPair.secretKey,
      }),
    };
    const request: ApprovalRequestV2 = {
      v: 2,
      status: 'approved',
      createdAtMs: 1,
      updatedAtMs: 2,
      createdBy: { surface: 'system' },
      executionOriginV1: externalOrigin,
      actionId: externalOrigin.actionId,
      actionArgs,
      summary: 'approval',
      decision: { kind: 'approve', decidedAtMs: 2 },
    };
    const resolveCurrentMachineExecutionOriginContext = vi.fn(async () => ({
      serverIdentityId: 'home-1', machineId: 'machine-1',
    }));
    const resolveTarget = vi.fn();
    const listAccountApiTokens = vi.fn();
    const verifyExternalExecutionAuthorization = vi.fn(async () => true);
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext,
      resolveTarget,
      isAccountCurrent: async () => true,
      listAccountApiTokens,
      externalActionMachinePublicKey: keyPair.publicKey,
      verifyExternalExecutionAuthorization,
    });

    await expect(isCurrent({ origin: externalOrigin, request })).resolves.toBe(true);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledWith({
      authorization,
      approvedAskReplay: true,
      effectActionId: 'session.message.send',
      target: { kind: 'session', sessionId: 'session-1' },
    });
    expect(resolveCurrentMachineExecutionOriginContext).toHaveBeenCalledOnce();
    expect(resolveTarget).not.toHaveBeenCalled();
    expect(listAccountApiTokens).not.toHaveBeenCalled();

    await expect(isCurrent({
      origin: externalOrigin,
      request: { ...request, actionArgs: { ...actionArgs, message: 'substituted' } },
    })).resolves.toBe(false);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledTimes(1);

    // Home refuses the marked verification because the requester lost the role it asked with: the stale result carries
    // that typed cause. An untyped refusal carries none.
    const refuse = (failure: ActionExecuteFailure & { errorCode: 'credential_scope_denied' | 'action_forbidden' }) => vi.fn(async () => {
      throw new SignedHomeAuthorizationHttpError(403, failure, undefined);
    });
    const staleWith = async (verify: ReturnType<typeof refuse>) => {
      const reports: Array<readonly [string, unknown]> = [];
      const current = createDaemonApprovalExecutionOriginCurrentness({
        accountId: 'account-1', machineId: 'machine-1', serverId: 'home-1', resolveCurrentMachineExecutionOriginContext,
        resolveTarget, isAccountCurrent: async () => true, listAccountApiTokens, externalActionMachinePublicKey: keyPair.publicKey,
        verifyExternalExecutionAuthorization: verify as never,
      });
      await expect(current({ origin: externalOrigin, request, reportStale: (reason: string, cause?: unknown) => { reports.push([reason, cause]); } }))
        .resolves.toBe(false);
      return reports;
    };
    const cause = { phase: 'home.authorization.signed_request', errorClass: 'Error', errorCode: 'credential_scope_denied', httpStatus: 403 };
    expect(await staleWith(refuse({ ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied', failureCause: cause } as never)))
      .toEqual([['credential_changed', cause]]);
    // An untyped refusal is not a stale approval: it keeps its own failure and reports no cause.
    const untyped = refuse({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' } as never);
    const reports: unknown[] = [];
    await expect(createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1', machineId: 'machine-1', serverId: 'home-1', resolveCurrentMachineExecutionOriginContext,
      resolveTarget, isAccountCurrent: async () => true, listAccountApiTokens, externalActionMachinePublicKey: keyPair.publicKey,
      verifyExternalExecutionAuthorization: untyped as never,
    })({ origin: externalOrigin, request, reportStale: (...args: unknown[]) => { reports.push(args); } })).rejects.toMatchObject({ errorCode: 'action_forbidden' });
    expect(reports).toEqual([]);
  });

  it('refuses an approved secret share whose recipients, keys or revision differ from the reviewed ones', async () => {
    const keyPair = tweetnacl.sign.keyPair();
    const actionId = 'secrets.shared.grants.set';
    const target = { kind: 'machine' as const, machineId: 'machine-1' };
    const actionArgs = { resourceId: 'secret-1', expectedRevision: 1, accountGrants: ['approved'], teamGrants: [], groupGrants: [],
      keyEnvelopes: [{ recipientAccountId: 'approved', encryptedDataKey: 'sealed', recipientContentPublicKeyFingerprint: 'key' }] };
    const authorization = { v: 1 as const, token: 'opaque-home-authorization', binding: {
      serverIdentityId: 'home-1', accountId: 'account-1', custodianAccountId: 'account-1', installationId: 'installation-1',
      principalId: 'principal-1', credentialId: '11111111-1111-4111-8111-111111111111', grant: API_TOKEN_FULL_GRANT_V1,
      machineId: 'machine-1', actionId, requestId: 'request-1', requestEnvelopeDigest: 'A'.repeat(43), target,
    } };
    const { sessionId: _sessionId, ...accountOrigin } = origin;
    const shareOrigin: ApprovalExecutionOriginV1 = { ...accountOrigin, actionId, target, serverIdentityId: 'home-1',
      principalId: 'principal-1', machineId: 'machine-1', externalActionExecutionAuthorization: authorization,
      externalActionInputSignature: signExternalActionApprovalInputV1({ authorizationToken: authorization.token, actionId, target,
        input: actionArgs, privateKey: keyPair.secretKey }) };
    const request: ApprovalRequestV2 = { v: 2, status: 'approved', createdAtMs: 1, updatedAtMs: 2, createdBy: { surface: 'system' },
      executionOriginV1: shareOrigin, actionId, actionArgs, summary: 'share', decision: { kind: 'approve', decidedAtMs: 2 } };
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({ accountId: 'account-1', machineId: 'machine-1', serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home-1', machineId: 'machine-1' }),
      resolveTarget: vi.fn(), isAccountCurrent: async () => true, listAccountApiTokens: vi.fn(),
      externalActionMachinePublicKey: keyPair.publicKey, verifyExternalExecutionAuthorization: async () => true });
    await expect(isCurrent({ origin: shareOrigin, request })).resolves.toBe(true);
    for (const changed of [{ accountGrants: ['approved', 'added'] }, { expectedRevision: 2 },
      { keyEnvelopes: [{ ...actionArgs.keyEnvelopes[0]!, recipientAccountId: 'added' }] }]) {
      await expect(isCurrent({ origin: shareOrigin, request: { ...request, actionArgs: { ...actionArgs, ...changed } } })).resolves.toBe(false);
    }
  });

  it('keeps nested contributed PAT approval replay bound to its signed effect across a plugin update', async () => {
    const keyPair = tweetnacl.sign.keyPair();
    const actionArgs = { v: 1, teamId: 'team-1', membershipId: 'membership-1' };
    const target = { kind: 'machine' as const, machineId: 'machine-1' };
    const authorization = {
      v: 1 as const,
      token: 'opaque-compound-action-authorization',
      binding: {
        serverIdentityId: 'home-1',
        accountId: 'account-1',
        custodianAccountId: 'account-1',
        installationId: 'installation-1',
        principalId: 'account-1',
        credentialId: '11111111-1111-4111-8111-111111111111',
        grant: { ...API_TOKEN_FULL_GRANT_V1, actions: { families: [], ids: ['acme.external/actions/archive-member'] } },
        machineId: 'machine-1',
        actionId: 'action.invoke',
        requestId: 'request-plugin-1',
        requestEnvelopeDigest: 'A'.repeat(43),
        target,
      },
    };
    const externalPluginOrigin: ApprovalExecutionOriginV1 = {
      v: 1,
      authority: 'account_automation',
      surface: 'api',
      caller: {
        kind: 'plugin',
        pluginId: 'acme.external',
        contributionLocalId: 'archive-member',
        sourceCustody: { kind: 'development', registeredRootId: 'external-root' },
      },
      serverId: 'home-1',
      serverIdentityId: 'home-1',
      accountId: 'account-1',
      principalId: 'account-1',
      credentialId: authorization.binding.credentialId,
      machineId: 'machine-1',
      target,
      actionId: 'teams.members.remove',
      requestId: authorization.binding.requestId,
      externalActionExecutionAuthorization: authorization,
      externalActionInputSignature: signExternalActionApprovalInputV1({
        authorizationToken: authorization.token,
        actionId: 'teams.members.remove',
        target,
        input: actionArgs,
        privateKey: keyPair.secretKey,
      }),
    };
    const request: ApprovalRequestV2 = {
      v: 2,
      status: 'approved',
      createdAtMs: 1,
      updatedAtMs: 2,
      // Descriptive `createdBy` uses the display surfaces the canonical schema
      // admits ('api' maps to 'system'); `requestedSurface` must equal the
      // immutable execution-origin surface.
      createdBy: {
        surface: 'system',
        pluginId: 'acme.external',
        contributionLocalId: 'archive-member',
      },
      requestedSurface: 'api',
      executionOriginV1: externalPluginOrigin,
      actionId: externalPluginOrigin.actionId,
      actionArgs,
      summary: 'approval',
      decision: { kind: 'approve', decidedAtMs: 2 },
    };
    const verifyExternalExecutionAuthorization = vi.fn(async () => true);
    let installed = true;
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => target,
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [{
        tokenId: authorization.binding.credentialId,
        label: PrivateLabelReadV1Schema.parse({ content: { t: 'plain', v: 'automation' }, recipientEnvelope: null }),
        displayPrefix: 'hap_v1_11111111',
        createdAt: '2026-09-01T00:00:00.000Z',
        lastUsedAt: null,
        expiresAt: null,
        hasEncryptionAccess: false,
        hasUnattendedTeamAccess: false,
        grant: API_TOKEN_FULL_GRANT_V1,
        parentTokenId: null,
        activeChildCount: 0,
        embedConfig: null,
      }] }),
      externalActionMachinePublicKey: keyPair.publicKey,
      verifyExternalExecutionAuthorization,
      isPluginInstalled: () => installed,
    });

    await expect(isCurrent({ origin: externalPluginOrigin, request })).resolves.toBe(true);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledOnce();

    // A genuine plugin update keeps the person's approval of this exact Action and input
    // (ruling 2026-11-02): the origin names generation 'external-root'; whatever generation
    // is installed now (none here), the signed effect still executes.
    await expect(isCurrent({ origin: externalPluginOrigin, request })).resolves.toBe(true);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledTimes(2);
    // Uninstalling the plugin is the person's revocation: the next execution is refused, typed.
    installed = false;
    const staleReasons: string[] = [];
    await expect(isCurrent({ origin: externalPluginOrigin, request, reportStale: reason => { staleReasons.push(reason); } }))
      .resolves.toBe(false);
    expect(staleReasons).toEqual(['plugin_source_changed']);
    installed = true;

    await expect(isCurrent({
      origin: {
        ...externalPluginOrigin,
        externalActionExecutionAuthorization: undefined,
        externalActionInputSignature: undefined,
      },
      request,
    })).resolves.toBe(false);
    expect(verifyExternalExecutionAuthorization).toHaveBeenCalledTimes(2);
  });

  it('rejects a legacy external-PAT approval origin without the complete signed invocation binding', async () => {
    const resolveCurrentMachineExecutionOriginContext = vi.fn(async () => ({
      serverIdentityId: 'home-1', machineId: 'machine-1',
    }));
    const resolveTarget = vi.fn(async () => origin.target ?? null);
    const listAccountApiTokens = vi.fn(async () => ({
      tokens: [{
        tokenId: origin.credentialId!,
        label: PrivateLabelReadV1Schema.parse({ content: { t: 'plain', v: 'automation' }, recipientEnvelope: null }),
        displayPrefix: 'hap_v1_11111111',
        createdAt: '2026-09-01T00:00:00.000Z',
        lastUsedAt: null,
        expiresAt: null,
        hasEncryptionAccess: false,
        hasUnattendedTeamAccess: false,
        grant: API_TOKEN_FULL_GRANT_V1,
        parentTokenId: null,
        activeChildCount: 0,
        embedConfig: null,
      }],
    }));
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext,
      resolveTarget,
      isAccountCurrent: async () => true,
      listAccountApiTokens,
    });

    await expect(isCurrent({ origin })).resolves.toBe(false);
    expect(resolveCurrentMachineExecutionOriginContext).not.toHaveBeenCalled();
    expect(resolveTarget).not.toHaveBeenCalled();
    expect(listAccountApiTokens).not.toHaveBeenCalled();
  });

  it('fails closed when any current owner is unavailable or the PAT is expired', async () => {
    const listAccountApiTokens = vi.fn(async () => ({
      tokens: [{
        tokenId: origin.credentialId!,
        label: PrivateLabelReadV1Schema.parse({ content: { t: 'plain', v: 'expired' }, recipientEnvelope: null }),
        displayPrefix: 'hap_v1_11111111',
        createdAt: '2026-08-01T00:00:00.000Z',
        lastUsedAt: null,
        expiresAt: '2026-09-01T00:00:00.000Z',
        hasEncryptionAccess: false,
        hasUnattendedTeamAccess: false,
        grant: API_TOKEN_FULL_GRANT_V1,
        parentTokenId: null,
        activeChildCount: 0,
        embedConfig: null,
      }],
    }));
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      now: () => Date.parse('2026-09-08T00:00:00.000Z'),
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'session', sessionId: 'session-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens,
    });

    await expect(isCurrent({ origin })).resolves.toBe(false);
    listAccountApiTokens.mockRejectedValueOnce(new Error('unavailable'));
    await expect(isCurrent({ origin })).resolves.toBe(false);
  });

  it('requires an authenticated current Account owner even for a host machine origin without a PAT', async () => {
    const isAccountCurrent = vi.fn(async () => true);
    const listAccountApiTokens = vi.fn(async (): Promise<{ tokens: [] }> => { throw new Error('token_management_denied'); });
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'machine', machineId: 'machine-1' }),
      isAccountCurrent,
      listAccountApiTokens,
    });
    const hostMachineOrigin: ApprovalExecutionOriginV1 = {
      ...origin,
      surface: 'ui', authority: 'present_user',
      principalId: undefined,
      credentialId: undefined,
      sessionId: undefined,
      machineId: 'machine-1',
      target: { kind: 'machine', machineId: 'machine-1' },
    };

    await expect(isCurrent({ origin: hostMachineOrigin })).resolves.toBe(true);
    expect(listAccountApiTokens).not.toHaveBeenCalled();
    isAccountCurrent.mockResolvedValueOnce(false);
    await expect(isCurrent({ origin: hostMachineOrigin })).resolves.toBe(false);
    isAccountCurrent.mockRejectedValueOnce(new Error('account_disabled'));
    await expect(isCurrent({ origin: hostMachineOrigin })).resolves.toBe(false);
  });

  it('keeps a plugin caller\'s approval across a genuine plugin update and refuses it after uninstall', async () => {
    let installed = true;
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'machine', machineId: 'machine-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      isPluginInstalled: () => installed,
    });
    const pluginOrigin: ApprovalExecutionOriginV1 = {
      v: 1,
      authority: 'account_automation',
      surface: 'plugin',
      caller: {
        kind: 'plugin',
        pluginId: 'acme.notes',
        contributionLocalId: 'save-note',
        sourceCustody: { kind: 'development', registeredRootId: 'notes-root' },
      },
      serverId: 'home-1',
      accountId: 'account-1',
      machineId: 'machine-1',
      target: { kind: 'machine', machineId: 'machine-1' },
      actionId: 'session.message.send',
      requestId: 'request-plugin-1',
    };

    // Approved under generation 'notes-root'; executed while another generation (or none) is
    // installed (ruling 2026-11-02). Account, Machine and target currentness still decide.
    await expect(isCurrent({ origin: pluginOrigin })).resolves.toBe(true);
    await expect(isCurrent({ origin: { ...pluginOrigin, machineId: 'machine-2' } })).resolves.toBe(false);
    // Uninstall is the person's revocation (orchestrator ruling 2026-11-14): refused, typed.
    installed = false;
    const staleReasons: string[] = [];
    await expect(isCurrent({ origin: pluginOrigin, reportStale: reason => { staleReasons.push(reason); } })).resolves.toBe(false);
    expect(staleReasons).toEqual(['plugin_source_changed']);
  });

  it('rejects an Automation approval after its canonical worker occurrence is no longer current', async () => {
    const isAutomationRunCurrent = vi.fn(async () => true);
    const additionalOwners = { isAutomationRunCurrent };
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'machine', machineId: 'machine-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      ...additionalOwners,
    });
    const automationOrigin: ApprovalExecutionOriginV1 = {
      v: 1,
      authority: 'account_automation',
      surface: 'agent',
      caller: {
        kind: 'automationRun',
        runId: 'automation-run-1',
        automationId: 'automation-1',
        cause: { kind: 'manual', invokedAt: 1 },
      },
      serverId: 'home-1',
      accountId: 'account-1',
      machineId: 'machine-1',
      runId: 'automation-run-1',
      target: { kind: 'machine', machineId: 'machine-1' },
      actionId: 'session.message.send',
      requestId: 'request-automation-1',
    };

    await expect(isCurrent({ origin: automationOrigin })).resolves.toBe(true);
    expect(isAutomationRunCurrent).toHaveBeenCalledWith({
      kind: 'automationRun',
      runId: 'automation-run-1',
      automationId: 'automation-1',
      cause: { kind: 'manual', invokedAt: 1 },
    });
    isAutomationRunCurrent.mockResolvedValueOnce(false);
    await expect(isCurrent({ origin: automationOrigin })).resolves.toBe(false);
  });

  it('replays an admitted Workflow principal without a second authority reader', async () => {
    const authorization = {
      admittedPermissionCeiling: 'safe-yolo' as const,
      principal: {
        kind: 'api' as const,
        accountId: 'account-1',
        principalId: 'principal-1',
        credentialId: 'credential-1',
      },
    };
    const workflowOrigin: ApprovalExecutionOriginV1 = {
      v: 1,
      authority: 'account_automation',
      surface: 'agent',
      caller: { kind: 'workflowRun', runId: 'workflow-run-1', authorization },
      serverId: 'home-1',
      accountId: 'account-1',
      machineId: 'machine-1',
      runId: 'workflow-run-1',
      // Every Workflow step stamps its admitted ceiling as caller permission
      // (`daemonRuntime.ts` `buildActionContext`); a Run has no Session mode.
      callerPermissionMode: authorization.admittedPermissionCeiling,
      target: { kind: 'machine', machineId: 'machine-1' },
      actionId: 'session.message.send',
      requestId: 'request-workflow-1',
    };
    const baseOwners = {
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'machine' as const, machineId: 'machine-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens: async (): Promise<never> => { throw new Error('Admitted Workflow replay must not read the token inventory'); },
    };

    // SEC-FOLLOWUP-1107 #6: the accepted Run owns admission; replay retains it.
    await expect(createDaemonApprovalExecutionOriginCurrentness(baseOwners)({ origin: workflowOrigin }))
      .resolves.toBe(true);
  });

  it('rejects replay when current Session or Run permission no longer admits the captured effective mode', async () => {
    const resolveCurrentPermissionMode = vi.fn(async (): Promise<string | null> => 'yolo');
    const additionalOwners = { resolveCurrentPermissionMode };
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'session', sessionId: 'session-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      ...additionalOwners,
    });
    const permissionOrigin: ApprovalExecutionOriginV1 = {
      ...origin,
      principalId: undefined,
      credentialId: undefined,
      callerPermissionMode: 'yolo',
      causalPermissionAuthority: {
        kind: 'admittedSessionInputV1',
        admittedPermissionCeiling: 'safe-yolo',
      },
    };

    await expect(isCurrent({ origin: permissionOrigin })).resolves.toBe(true);
    resolveCurrentPermissionMode.mockResolvedValueOnce('read-only');
    await expect(isCurrent({ origin: permissionOrigin })).resolves.toBe(false);
    resolveCurrentPermissionMode.mockResolvedValueOnce(null);
    await expect(isCurrent({ origin: permissionOrigin })).resolves.toBe(false);

    resolveCurrentPermissionMode.mockResolvedValueOnce('yolo');
    await expect(isCurrent({
      origin: {
        ...permissionOrigin,
        callerPermissionMode: 'safe-yolo',
        causalPermissionAuthority: undefined,
      },
    })).resolves.toBe(true);
    resolveCurrentPermissionMode.mockResolvedValueOnce('read-only');
    await expect(isCurrent({
      origin: {
        ...permissionOrigin,
        callerPermissionMode: 'safe-yolo',
        causalPermissionAuthority: undefined,
      },
    })).resolves.toBe(false);
  });

  it('fails Agent spawn replay closed when its captured policy is absent or newly narrowed', async () => {
    const approvedPolicy = SessionAgentSpawnPolicyV1Schema.parse({});
    const resolveCurrentSessionAgentSpawnPolicyV1 = vi.fn(async () => approvedPolicy);
    const isCurrent = createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account-1',
      machineId: 'machine-1',
      serverId: 'home-1',
      resolveCurrentMachineExecutionOriginContext: async () => ({
        serverIdentityId: 'home-1', machineId: 'machine-1',
      }),
      resolveTarget: async () => ({ kind: 'session', sessionId: 'session-1' }),
      isAccountCurrent: async () => true,
      listAccountApiTokens: async () => ({ tokens: [] }),
      resolveCurrentSessionAgentSpawnPolicyV1,
    });
    const spawnOrigin: ApprovalExecutionOriginV1 = {
      ...origin,
      surface: 'agent',
      principalId: undefined,
      credentialId: undefined,
      actionId: 'session.spawn_new',
    };

    await expect(isCurrent({ origin: spawnOrigin })).resolves.toBe(false);
    await expect(isCurrent({
      origin: { ...spawnOrigin, sessionAgentSpawnPolicyV1: approvedPolicy },
    })).resolves.toBe(true);
    resolveCurrentSessionAgentSpawnPolicyV1.mockResolvedValueOnce({
      ...approvedPolicy,
      allowEnvironmentVariables: false,
    });
    await expect(isCurrent({
      origin: { ...spawnOrigin, sessionAgentSpawnPolicyV1: approvedPolicy },
    })).resolves.toBe(false);
    // Which Machines the Agent may reach is Home's own rule, checked when the spawn arrives there (a406e279f0e).
  });
});
