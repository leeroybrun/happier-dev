import '@/testkit/http/vendorNetworkGuard';
import type {
    AgentExecutionRunEvent, AgentExecutionRunRuntimeContextV1, AgentSessionRuntimeContext, AgentSessionRuntimeEvent,
} from '@happier-dev/plugin-sdk/agents/runtime';
import {
    QualifiedConnectedAccountProfileV4Schema, SPAWN_SESSION_ERROR_CODES, resolveSessionRuntimeIssueSignInRecovery,
} from '@happier-dev/protocol';
import { describe, expect, it, vi } from 'vitest';

import { createExecutionRunDiagnosticError, projectExecutionRunError } from '@/agent/runtime/bridges/executionRun/errors';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { createDaemonControlApp } from '@/daemon/controlServer';
import { createSessionRunnerRespawnManager } from '@/daemon/processSupervision/sessionRunnerRespawn';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { getResolvedContributionRegistry } from '@/plugins/projection/registry/builtIn/snapshot';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { answerLatestTurnInputsRead, createTurnInputFixture } from '@/testkit/backends/latestTurnInputs';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';

import { openFiniteAgentConversation } from '../../../../../../packages/plugin-sdk/src/testing/agentExecutionRunContract.test-support.js';
import { createDetachedClaudeExec, createEventsFixture, createPluginContextFixture, createSdkExecFixture, createTerminalHostFixture } from '../../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit.js';
import { createClaudeAgentRuntime, createClaudeNativeSessionRuntimeFromOperations } from '../../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime.js';
import { createClaudeAgentSdkTurnOperations } from '../../../../../../packages/plugins/claude/src/agent/runtime/remote/sdk/session.js';
import { HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_ENV_KEY, HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY,
    serializeConnectedServiceChildSelectionValues } from '../connectedServiceChildEnvironment';
import { createConnectedServiceContinuationHandler } from '../continuation/switchRecovery';
import { GENERIC_CONTINUATION_RESUME_PROMPT } from '../continuation/continuationResumePrompt';
import { createDaemonConnectedAccountPurposeBindingRuntime } from '../purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import { createBuiltInQualifiedRefreshHarness } from '../refresh/ConnectedServiceRefreshCoordinator.qualifiedRefresh.testkit';
import { resolveQualifiedPurposeBindingSnapshotForAgentSpawn } from '../requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { ConnectedServiceRuntimeRegistry } from '../runtimeRegistry/registry';
import { prepareConnectedServiceRuntimeCredentialRecovery, readConnectedServiceRuntimeAuthFailureSourceBinding } from './handleConnectedServiceRuntimeAuthFailure';
import {
    applyAuthorizedRuntimeAuthFailureSourceBinding, authorizeConnectedServiceRuntimeAuthFailureSource,
    handleConnectedServiceRuntimeAuthFailureForSession,
} from './handleConnectedServiceRuntimeAuthFailureForSession';
import { RuntimeAuthRecoveryScheduler } from './RuntimeAuthRecoveryScheduler';
import { readConnectedServiceRuntimeFailureFromDiagnostic } from './sanitizeConnectedServiceRuntimeFailureClassification';

const home = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('axios', async importOriginal => {
    const axios = await importOriginal<typeof import('axios')>();
    return { ...axios, default: Object.assign(axios.default, home) };
});

const serviceId = 'happier.agent.claude/claude-subscription';
const selection = { kind: 'profile', serviceId, profileId: 'claude-member' } as const;
const cwd = '/tmp/claude-diagnostics';
const revoked = 'Please run /login · API Error: 401 OAuth access token has been revoked.';
const revokedAssistant = { type: 'assistant', isApiErrorMessage: true, message: { role: 'assistant', content: [
    { type: 'text', text: revoked },
] } };

it.each(['renewed before answer', 'renewed after tool and text', 'refused after renewal', 'stopped during renewed refusal', 'invalid_grant', 'setup token', 'unavailable', 'projection_pending'] as const)('settles a directly selected Claude Session: %s', async outcome => {
    const registry = new ConnectedServiceRuntimeRegistry();
    const setupToken = outcome === 'setup token' ? 'stand-in-claude-setup-token' : undefined;
    const resumes = !setupToken && outcome !== 'invalid_grant' && outcome !== 'unavailable';
    const sessionId = 'c123456789012345678901234';
    const providerSessionId = 'c1234567-8901-4234-8901-234567890123';
    let materializedAccessToken: string | undefined;
    let applyRenewedCredential: () => Promise<void>;
    const bindings = { v: 2, bindingsByServiceId: {
        [serviceId]: { source: 'connected', selection: 'profile', profileId: selection.profileId },
    } } as const;
    const snapshot = resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
        agentId: 'claude', bindings, contributions: getResolvedContributionRegistry(),
    })!;
    const harness = await createBuiltInQualifiedRefreshHarness({
        serviceId: 'claude-subscription', primaryAccountId: selection.profileId, runtimeRegistry: registry,
        processEnv: {},
        ...(setupToken ? { setupToken } : {}),
        registerSessionTranscriptSecrets: async ({ values }) => {
            materializedAccessToken = values.find(value => value === 'access-renewed');
        },
        onAuthUpdated: async ({ affectedTargets }) => {
            if (affectedTargets.some(target => target.sessionId === sessionId)) await applyRenewedCredential();
        },
        ...(resumes ? {
            controller: pluginReloadController,
            createPurposeRuntime({ controller, establishedRuntimeOwner, readCredential }) {
                const service = { pluginId: 'happier.agent.claude', localId: 'claude-subscription' };
                const listAccounts = async () => {
                    const credential = await readCredential();
                    return { service, accounts: [QualifiedConnectedAccountProfileV4Schema.parse({
                        ref: { service, accountId: selection.profileId }, status: 'connected',
                        authenticationModeId: credential.authenticationModeId, revisionSemantics: 'revisioned',
                        credentialRevision: credential.credentialRevision, configurationReady: true,
                        configurationRevision: null, kind: 'oauth', expiresAt: null, scopes: [],
                        providerIdentity: { accountId: 'work' },
                    })] };
                };
                return createDaemonConnectedAccountPurposeBindingRuntime({
                    establishedRuntimeOwner, reloadController: controller,
                    resolveQualifiedConnectedAccountV4Support: () => 'advertised',
                    qualifiedApi: {
                        listAccounts,
                        listAccountsForServices: async services => ({ services, accounts: (await listAccounts()).accounts }),
                        listGroups: async () => ({ groups: [] }),
                        readGroup: async () => null,
                    },
                    store: {
                        read: async () => ({ v: 1, bindings: [...snapshot.bindings] }),
                        update: async () => { throw new Error('Unexpected purpose binding write'); },
                        subscribe: () => ({ dispose() {} }),
                    },
                });
            },
        } : {}),
    });
    const sdk = createSdkExecFixture();
    const base = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { exec: sdk.service });
    const ctx = { ...base, agentRuntime: { ...base.agentRuntime, nativeHome: { readFiles: async () => ({}) } } };
    const launchEnv = {
        [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: serializeConnectedServiceChildSelectionValues([
            { ...selection, credentialRevision: harness.firstRevision },
        ])!,
        [HAPPIER_CONNECTED_SERVICE_MATERIALIZED_ENV_KEYS_ENV_KEY]: JSON.stringify(['CLAUDE_CODE_OAUTH_TOKEN']),
        CLAUDE_CODE_OAUTH_TOKEN: setupToken ?? 'access-old',
    };
    const purposeLease = harness.purposeRuntime?.activateSessionPurposeBindings({
        sessionId, purposes: snapshot.purposes, bindings: snapshot.bindings,
    });
    const tracked = { trackingKey: legacyPidSessionTrackingKey(710), startedBy: 'daemon' as const,
        pid: 710, happySessionId: sessionId, spawnOptions: { directory: cwd, connectedServices: bindings, environmentVariables: launchEnv } };
    registry.registerTarget({ pid: tracked.pid, sessionId, agentId: 'claude', materializationKey: sessionId,
        connectedServicesBindingsRaw: bindings, connectedServiceSelectionsEnv: launchEnv,
        exactPurposeBindingSubjectId: purposeLease?.subjectId });
    const openRuntime = (environment: Record<string, string>, resume: boolean) =>
        createClaudeNativeSessionRuntimeFromOperations(createClaudeAgentSdkTurnOperations({
            ctx, directory: cwd, launchEnv: environment, happierSessionId: sessionId, permissionMode: 'default',
            initialProviderSessionId: resume ? providerSessionId : null, publishSdkMessages: true,
        }), resume ? { kind: 'resume', sessionId, cwd, providerSessionId } : { kind: 'create', sessionId, cwd }, {
            session: { services: { activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) } } },
        } as unknown as AgentSessionRuntimeContext);
    const renewAtProvider = vi.fn(async (_url: string, request?: RequestInit) => {
        expect(request?.method).toBe('POST');
        if (outcome === 'unavailable') return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
        return outcome === 'invalid_grant'
            ? Response.json({ error: 'invalid_grant' }, { status: 400 })
            : Response.json({ access_token: 'access-renewed', refresh_token: 'refresh-renewed', expires_in: 3600,
                scope: 'user:inference user:profile user:sessions:claude_code',
                account: { uuid: 'work' }, organization: { uuid: 'stand-in-organization' } });
    });
    vi.stubGlobal('fetch', renewAtProvider);
    const events: AgentSessionRuntimeEvent[] = [];
    const record = (event: AgentSessionRuntimeEvent) => events.push(event);
    const runtime = openRuntime(launchEnv, false);
    const subscription = runtime.watch(record);
    let renewedRuntime: ReturnType<typeof openRuntime> | undefined;
    let renewedSubscription: ReturnType<typeof runtime.watch> | undefined;
    applyRenewedCredential = async () => {
        if (renewedRuntime) return;
        const { credentialRevision } = await harness.readCredential();
        expect(credentialRevision).not.toBe(harness.firstRevision);
        expect(materializedAccessToken).toBe('access-renewed');
        const renewedEnv = {
            ...launchEnv,
            CLAUDE_CODE_OAUTH_TOKEN: materializedAccessToken!,
            [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: serializeConnectedServiceChildSelectionValues([
                { ...selection, credentialRevision },
            ])!,
        };
        registry.updateTarget({ pid: tracked.pid, sessionId, connectedServiceSelectionsEnv: renewedEnv });
        renewedRuntime = openRuntime(renewedEnv, true);
        renewedSubscription = renewedRuntime.watch(record);
    };
    const prompt = { text: 'Continue the original request.' };
    const inputRow = createTurnInputFixture({ content: { t: 'plain', v: { role: 'user', content: { type: 'text', ...prompt } } } });
    const rawSession = createSessionRecordFixture({ id: sessionId, active: true, encryptionMode: 'plain',
        metadata: JSON.stringify({ machineId: 'stand-in-machine' }), latestTurnId: 'original-turn', latestTurnStatus: 'failed',
        latestTurnStatusObservedAt: 100 });
    let failurePublished = outcome !== 'projection_pending';
    home.get.mockReset().mockImplementation(async (url: string) => {
        const turnRead = answerLatestTurnInputsRead(url, sessionId, 'original-turn', [inputRow]);
        if (turnRead) return turnRead;
        if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
            mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
            recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
        } };
        if (url.includes('/messages/by-local-id/')) throw Object.assign(new Error('Not found'), {
            isAxiosError: true, response: { status: 404, data: { error: 'Message not found' } },
        });
        if (url.includes(`/v2/sessions/${sessionId}`)) return { status: 200, data: {
            session: { ...rawSession, latestTurnStatus: failurePublished ? 'failed' : 'in_progress' },
        } };
        throw new Error(`Unexpected Home read: ${url}`);
    });
    home.post.mockReset().mockImplementation(async (_url, body) => {
        expect(renewedRuntime).toBeDefined();
        await expect(renewedRuntime!.send({ inputIds: [body.localId], input: { text: body.content.v.content.text },
            delivery: { kind: 'newTurn', turnId: 'continuation-turn' } })).resolves.toMatchObject({ status: 'admitted' });
        return { status: 200, data: { didWrite: true, terminal: false } };
    });
    const scheduler = new RuntimeAuthRecoveryScheduler({
        nowMs: () => 120,
        recover: async () => { throw new Error('Expected the direct recovery report to settle in-band'); },
    });
    const continueAfterRuntimeAuthSwitch = createConnectedServiceContinuationHandler({
        credentials: { token: 'stand-in-home-token', encryption: null },
        interruptedOriginId: 'refused-request', resumePromptMode: 'standard',
        resolveInterruption: () => 'provider_failed_turn',
        runtimeAuthRecovery: { armedAtMs: 120,
            isCurrent: () => scheduler.read(sessionId)?.status !== 'cancelled',
            readActiveTurnId: () => 'original-turn' },
    });
    try {
        await expect(runtime.send({ inputIds: ['input'], input: prompt,
            delivery: { kind: 'newTurn', turnId: 'original-turn' } })).resolves.toMatchObject({ status: 'admitted' });
        await vi.waitFor(() => expect(sdk.spawnClient).toHaveBeenCalledOnce());
        await sdk.emit({ type: 'system', subtype: 'init', session_id: providerSessionId });
        if (outcome === 'renewed after tool and text' || outcome === 'refused after renewal') {
            await sdk.emit({ type: 'stream_event', event: {
                type: 'content_block_delta', delta: { type: 'text_delta', text: 'Reading the file.' },
            } });
            await sdk.emit({ type: 'assistant', uuid: 'first-answer', message: { role: 'assistant', content: [
                { type: 'text', text: 'Reading the file.' },
                { type: 'tool_use', id: 'toolu_read_1', name: 'Read', input: { file_path: 'README.md' } },
            ] } });
            await sdk.emit({ type: 'user', uuid: 'first-tool-result', message: { role: 'user', content: [
                { type: 'tool_result', tool_use_id: 'toolu_read_1', content: 'README contents' },
            ] } });
            await vi.waitFor(() => expect(events).toEqual(expect.arrayContaining([
                expect.objectContaining({ kind: 'message-delta', text: 'Reading the file.' }),
                expect.objectContaining({ kind: 'tool-call', toolCallId: 'toolu_read_1' }),
                expect.objectContaining({ kind: 'tool-result', toolCallId: 'toolu_read_1' }),
            ])));
        }
        await sdk.emit({ ...revokedAssistant, error: 'authentication_failed', api_error_status: 401 });
        const failure = () => events.find(event => event.kind === 'turn-failed');
        await vi.waitFor(() => expect(failure()).toBeDefined());
        const classification = readConnectedServiceRuntimeFailureFromDiagnostic(failure()?.diagnostic);
        expect(classification).toMatchObject({ kind: 'auth_expired', groupId: null, profileId: selection.profileId,
            expectedCredentialRevision: harness.firstRevision });
        const publishedIssue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', agentId: 'claude', error: failure()?.diagnostic });
        expect(resolveSessionRuntimeIssueSignInRecovery(publishedIssue, 'stand-in-machine')).toBeNull();
        const source = {
            getChildren: () => [tracked], sessionId,
            resolveRegisteredRuntimeAuthFailureSource: async () =>
                readConnectedServiceRuntimeAuthFailureSourceBinding(registry.getBySessionId(sessionId)!, serviceId),
        };
        const recover = async (recoveryInvocationSource: 'daemon_report' | 'scheduler_retry', report = classification) => {
            if (!report) throw new Error('Expected the SDK to report a connected service refusal');
            const sourceAuthorization = await authorizeConnectedServiceRuntimeAuthFailureSource({ ...source, classification: report });
            const bound = applyAuthorizedRuntimeAuthFailureSourceBinding(report, sourceAuthorization);
            const observed = sourceAuthorization.status === 'authorized'
                ? scheduler.classifyDirectSignInRefusal(sessionId, bound)
                : bound;
            if (recoveryInvocationSource === 'daemon_report') {
                await scheduler.beginClassifiedFailure({
                    sessionId, classification: observed, reportId: `runtime-auth-report:${observed.expectedCredentialRevision}`,
                });
            }
            const attempt = scheduler.read(sessionId);
            const result = await handleConnectedServiceRuntimeAuthFailureForSession({
                ...source, classification: observed, sourceAuthorization, switchCoordinator: null, recoveryInvocationSource,
                refreshConnectedServiceCredentialForRuntimeAuthFailure: async request => {
                    const refresh = await harness.coordinator.refreshConnectedServiceCredentialForRuntimeAuthFailure({
                        ...request, serviceId: 'claude-subscription',
                    });
                    if (attempt && refresh.status === 'refreshed' && refresh.credentialRevision) {
                        await scheduler.recordDirectSignInRenewal(attempt, refresh.credentialRevision);
                    }
                    return refresh;
                },
                continueAfterRuntimeAuthSwitch,
            });
            if (attempt) {
                await scheduler.settleResultByKey({ ...attempt, result, classificationFailureKind: observed.kind, classificationResetsAtMs: null });
                if (result.status === 'credential_refreshed') {
                    await scheduler.markAwaitingProviderOutcomeProofByKey({ ...attempt, result });
                }
            }
            return result;
        };
        if (outcome === 'projection_pending') {
            await expect(recover('daemon_report')).rejects.toMatchObject({ code: 'connected_service_continuation_turn_projection_pending' });
            expect(home.post).not.toHaveBeenCalled();
            failurePublished = true;
        }
        const result = await recover(outcome === 'projection_pending' ? 'scheduler_retry' : 'daemon_report');
        expect(renewAtProvider).toHaveBeenCalledTimes(setupToken ? 0 : 1);
        if (outcome === 'invalid_grant' || setupToken) {
            expect(result).toMatchObject({ status: 'recovery_action_required', action: { kind: 'reconnect_profile', profileId: selection.profileId } });
            expect(home.post).not.toHaveBeenCalled();
            expect(harness.mutateCredential).not.toHaveBeenCalled();
        } else if (outcome === 'unavailable') {
            expect(result).toMatchObject({ status: 'recovery_handler_failed',
                uxDiagnostic: { code: 'connected_service_credential_refresh_unavailable', retryable: true } });
            expect(home.post).not.toHaveBeenCalled();
            expect(harness.mutateCredential).not.toHaveBeenCalled();
        } else {
            expect(result).toMatchObject({ status: 'credential_refreshed', profileId: selection.profileId, groupId: null });
            expect(home.post).toHaveBeenCalledOnce();
            expect(home.post.mock.calls[0]?.[1]).toMatchObject({
                content: { t: 'plain', v: { content: { type: 'text', text: GENERIC_CONTINUATION_RESUME_PROMPT } } },
            });
            expect(harness.mutateCredential).toHaveBeenCalledOnce();
            expect(sdk.spawnClient).toHaveBeenCalledTimes(2);
            expect(sdk.spawnClient.mock.calls[1]?.[0].launch.env).toMatchObject({ CLAUDE_CODE_OAUTH_TOKEN: 'access-renewed' });
            expect(sdk.processes[1]?.written).toEqual(expect.arrayContaining([
                expect.objectContaining({ type: 'user', message: { role: 'user', content: expect.anything() } }),
            ]));
            const userInputs = sdk.written.filter(record => record && typeof record === 'object' && Reflect.get(record, 'type') === 'user');
            expect(userInputs).toHaveLength(2);
            expect(JSON.stringify(userInputs[0])).toContain(prompt.text);
            expect(JSON.stringify(userInputs[1])).toContain(GENERIC_CONTINUATION_RESUME_PROMPT);
            expect(JSON.stringify(userInputs[1])).not.toContain(prompt.text);
            if (outcome === 'refused after renewal' || outcome === 'stopped during renewed refusal') {
                await sdk.processes[1]!.emit({ ...revokedAssistant, error: 'authentication_failed', api_error_status: 401 });
                const renewedFailure = () => events.find(event => event.kind === 'turn-failed' && event.turnId === 'continuation-turn');
                await vi.waitFor(() => expect(renewedFailure()).toBeDefined());
                const report = readConnectedServiceRuntimeFailureFromDiagnostic(renewedFailure()?.diagnostic);
                expect(report).toMatchObject({ kind: 'auth_expired', expectedCredentialRevision: harness.secondRevision });
                if (outcome === 'stopped during renewed refusal') {
                    const authorizationStarted = Promise.withResolvers<void>();
                    const releaseAuthorization = Promise.withResolvers<void>();
                    const respawn = createSessionRunnerRespawnManager({
                        enabled: true, maxRestarts: null, baseDelayMs: 100, maxDelayMs: 100, jitterMs: 0,
                        isSessionAlreadyRunning: () => true, spawnSession: async () => { throw new Error('unexpected respawn'); },
                    });
                    const interruptedAttempt = scheduler.read(sessionId);
                    const app = createDaemonControlApp({
                        getChildren: () => [tracked], machineId: 'stand-in-machine', controlToken: 'token',
                        prepareAutomaticResumeAdmission: respawn.prepareAutomaticResumeAdmission,
                        stopSession: async () => {
                            respawn.markStopRequested(sessionId, { reason: 'daemon_stop_session', requestedAtMs: 121 });
                            await scheduler.cancel({ sessionId });
                            return { status: 'not_found' };
                        },
                        spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
                        requestShutdown: () => {}, onHappySessionWebhook: () => {}, runtimeAuthRecoveryScheduler: scheduler,
                        authorizeConnectedServiceRuntimeAuthFailure: async ({ classification }) => {
                            const authorized = await authorizeConnectedServiceRuntimeAuthFailureSource({ ...source, classification });
                            authorizationStarted.resolve();
                            await releaseAuthorization.promise;
                            return authorized;
                        },
                        handleConnectedServiceRuntimeAuthFailure: ({ classification }) => recover('daemon_report', classification),
                    });
                    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload,
                        headers: { 'x-happier-daemon-token': 'token' } });
                    const reportPath = '/connected-service-runtime-auth/failure';
                    const refused = post(reportPath, { reportId: 'runtime-auth-report:renewed-refusal', sessionId, classification: report });
                    try {
                        await authorizationStarted.promise;
                        expect((await post('/stop-session', { sessionId })).statusCode).toBe(200);
                        releaseAuthorization.resolve();
                        for (const response of [await refused, await post(reportPath, {
                            reportId: 'runtime-auth-report:after-stop', sessionId, classification: report,
                        })]) {
                            expect(response.json()).toMatchObject({ ok: true, result: { status: 'recovery_superseded' } });
                        }
                        expect(scheduler.readForSession(sessionId)).toEqual([
                            expect.objectContaining({ attemptId: interruptedAttempt?.attemptId, status: 'cancelled' }),
                        ]);
                    } finally {
                        releaseAuthorization.resolve();
                        await refused;
                        await app.close();
                    }
                } else {
                    await expect(recover('daemon_report', report)).resolves.toMatchObject({
                        status: 'recovery_action_required', action: { kind: 'reconnect_profile', profileId: selection.profileId },
                    });
                }
                expect(renewAtProvider).toHaveBeenCalledOnce();
                expect(home.post).toHaveBeenCalledOnce();
                return;
            }
            await sdk.processes[1]!.emit({ type: 'result', subtype: 'success', is_error: false, session_id: providerSessionId, result: 'Done' });
            await vi.waitFor(() => expect(events.filter(event => event.kind === 'turn-complete')).toEqual([
                expect.objectContaining({ turnId: 'continuation-turn' }),
            ]));
        }
    } finally {
        scheduler.dispose();
        subscription.dispose();
        renewedSubscription?.dispose();
        try { await Promise.all([runtime.dispose(), renewedRuntime?.dispose()]); }
        finally {
            vi.unstubAllGlobals();
            purposeLease?.dispose();
            await harness.dispose();
        }
    }
});

const renewsByKind = {
    authentication_failed: true,
    oauth_org_not_allowed: false,
    account_on_hold: false,
    verification_required: false,
    billing_error: false,
    rate_limit: false,
    overloaded: false,
    invalid_request: false,
    model_not_found: false,
    server_error: false,
    unknown: false,
    max_output_tokens: false,
    cloud_credential_error: false,
};

const cases: ReadonlyArray<{
    title: string;
    renews: boolean;
    frame: object;
    trailingResult?: object;
}> = [
    ...Object.entries(renewsByKind).map(([error, renews]) => ({
        title: error, renews,
        frame: { type: 'assistant', error, isApiErrorMessage: true, message: { role: 'assistant', content: error === 'max_output_tokens'
            ? [{ type: 'text', text: "API Error: Claude's response exceeded the 32000 output token maximum." }]
            : [] } },
    })),
    {
        title: 'HTTP 401', renews: true,
        frame: { type: 'assistant', isApiErrorMessage: true, api_error_status: 401,
            message: { role: 'assistant', content: [] } },
    },
    {
        title: 'the recorded OAuth revocation sentence', renews: true,
        frame: revokedAssistant,
    },
    {
        title: 'a revoked subscription reported by both native frames', renews: true,
        frame: revokedAssistant,
        trailingResult: { type: 'result', subtype: 'success', is_error: true, result: revoked },
    },
    {
        title: 'a result about a /login URL', renews: false,
        frame: { type: 'result', subtype: 'error_during_execution', is_error: true,
            errors: ['Failed to fetch https://github.com/login'] },
    },
    {
        title: 'the recorded failed result with SDK success subtype', renews: true,
        frame: { type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' },
    },
    {
        title: 'a nested tool failure with its own status and revoked token', renews: false,
        frame: { type: 'result', subtype: 'error_during_execution', is_error: true,
            errors: [{ message: 'MCP tool failed', details: { status: 401, message: 'OAuth access token has been revoked.' } }] },
    },
];

describe.each(['session', 'run'] as const)('Claude SDK %s credential recovery', kind => {
    it.each(cases)('renews=$renews for $title', async ({ frame, renews, trailingResult }) => {
        const sdk = createSdkExecFixture();
        const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { exec: sdk.service });
        const sessionId = 'claude-session';
        const runId = 'claude-run';
        const signal = new AbortController().signal;
        const launchEnv = { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([selection]) };
        const events: Array<AgentSessionRuntimeEvent | AgentExecutionRunEvent> = [];
        const executions = createClaudeAgentRuntime({ plugin: { id: 'happier.agent.claude', version: '0.0.0' },
            agent: { id: 'claude' }, signal });
        const runtime = kind === 'session'
            ? createClaudeNativeSessionRuntimeFromOperations(createClaudeAgentSdkTurnOperations({
                ctx, directory: cwd, launchEnv, happierSessionId: sessionId, permissionMode: 'default',
            }), { kind: 'create', sessionId, cwd }, {
                session: { services: { activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) } } },
            } as unknown as AgentSessionRuntimeContext)
            : await openFiniteAgentConversation(executions.sessions.open, {
                kind: 'create', runId, cwd, profile: { pluginId: 'happier.agent.claude', localId: 'default' },
                input: { text: 'prompt' }, localInputId: 'input',
                launchEnvironment: { values: launchEnv, unset: [] },
            }, {
                services: { exec: createDetachedClaudeExec(sdk), logger: ctx.logger, settings: ctx.settings, storage: ctx.storage },
                signal, executionRun: { id: runId, services: {} },
            } as unknown as AgentExecutionRunRuntimeContextV1);
        const refreshHarness = trailingResult ? await createBuiltInQualifiedRefreshHarness({
            serviceId: 'claude-subscription', primaryAccountId: selection.profileId,
        }) : undefined;
        const renewAtProvider = vi.fn(async (_url: string, request?: RequestInit) => {
            expect(request?.method).toBe('POST');
            return Response.json({
                access_token: 'access-renewed', refresh_token: 'refresh-renewed', expires_in: 3600,
                scope: 'user:inference user:profile user:sessions:claude_code',
                account: { uuid: 'work' }, organization: { uuid: 'stand-in-organization' },
            });
        });
        if (refreshHarness) vi.stubGlobal('fetch', renewAtProvider);
        const refresh = vi.fn(async () => refreshHarness
            ? refreshHarness.coordinator.refreshConnectedServiceCredentialForRuntimeAuthFailure({
                serviceId: 'claude-subscription', profileId: selection.profileId,
                refusedCredential: { credentialRevision: refreshHarness.firstRevision, accessTokenFingerprint: null },
            })
            : { status: 'refreshed' });
        const recoveries: Promise<unknown>[] = [];
        runtime.watch(event => {
            events.push(event);
            if (event.kind !== 'turn-failed' && event.kind !== 'run-failed') return;
            const classification = readConnectedServiceRuntimeFailureFromDiagnostic(event.diagnostic);
            if (!classification) return;
            recoveries.push(prepareConnectedServiceRuntimeCredentialRecovery({
                scope: kind === 'session' ? { kind, sessionId } : { kind, runId },
                classification, activeProfileId: selection.profileId, refresh, onRefreshed: async () => undefined,
            }));
        });
        try {
            if (kind === 'session') {
                await expect(runtime.send({ inputIds: ['input'], input: { text: 'prompt' },
                    delivery: { kind: 'newTurn', turnId: 'turn' } })).resolves.toMatchObject({ status: 'admitted' });
            }
            await vi.waitFor(() => expect(sdk.spawnClient).toHaveBeenCalledOnce());
            if (trailingResult) await Promise.all([sdk.emit(frame), sdk.emit(trailingResult)]);
            else await sdk.emit(frame);
            const failed = () => events.find(event => event.kind === (kind === 'session' ? 'turn-failed' : 'run-failed'));
            await vi.waitFor(() => expect(failed()).toBeDefined());
            const terminal = failed();
            if (terminal?.kind !== 'turn-failed' && terminal?.kind !== 'run-failed') throw new Error('Expected failure diagnostic');
            if (!terminal.diagnostic) throw new Error('Expected failure diagnostic');
            const details = terminal.diagnostic.details;
            if (renews) {
                expect(terminal.diagnostic.code).toBe('provider_endpoint_auth_required');
                expect(details).toMatchObject({ source: 'auth_error', runtimeAuthClassification: { kind: 'auth_expired' } });
                const projected = projectExecutionRunError(createExecutionRunDiagnosticError(terminal.diagnostic, 100, 'claude'));
                expect(projected.code).toBe(SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT);
                expect(resolveSessionRuntimeIssueSignInRecovery(projected.runtimeIssueV1, 'machine-test'))
                    .toEqual({ kind: 'agent_sign_in', agentId: 'claude', machineId: 'machine-test' });
            }
            else {
                expect(details).not.toMatchObject({ source: 'auth_error' });
                expect(details).not.toMatchObject({ runtimeAuthClassification: { kind: 'auth_expired' } });
            }
            const settled = await Promise.all(recoveries);
            expect(refresh).toHaveBeenCalledTimes(renews ? 1 : 0);
            if (refreshHarness) {
                expect(settled).toEqual([{ status: 'prepared', result: undefined }]);
                expect(renewAtProvider).toHaveBeenCalledOnce();
                expect(refreshHarness.mutateCredential).toHaveBeenCalledOnce();
                expect(await refreshHarness.readCredential()).toMatchObject({ credentialRevision: refreshHarness.secondRevision });
            }
        } finally {
            try { await runtime.dispose(); }
            finally {
                if (refreshHarness) {
                    vi.unstubAllGlobals();
                    await refreshHarness.dispose();
                }
            }
        }
    });
});
