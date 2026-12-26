import '@/testkit/http/vendorNetworkGuard';
import type {
    AgentExecutionRunEvent, AgentExecutionRunRuntimeContextV1, AgentSessionRuntimeContext, AgentSessionRuntimeEvent,
} from '@happier-dev/plugin-sdk/agents/runtime';
import { SPAWN_SESSION_ERROR_CODES, resolveSessionRuntimeIssueSignInRecovery } from '@happier-dev/protocol';
import { describe, expect, it, vi } from 'vitest';

import { createExecutionRunDiagnosticError, projectExecutionRunError } from '@/agent/runtime/bridges/executionRun/errors';

import { openFiniteAgentConversation } from '../../../../../../packages/plugin-sdk/src/testing/agentExecutionRunContract.test-support.js';
import { createDetachedClaudeExec, createEventsFixture, createPluginContextFixture, createSdkExecFixture, createTerminalHostFixture } from '../../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit.js';
import { createClaudeAgentRuntime, createClaudeNativeSessionRuntimeFromOperations } from '../../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime.js';
import { createClaudeAgentSdkTurnOperations } from '../../../../../../packages/plugins/claude/src/agent/runtime/remote/sdk/session.js';
import { createBuiltInQualifiedRefreshHarness } from '../refresh/ConnectedServiceRefreshCoordinator.qualifiedRefresh.testkit';
import { prepareConnectedServiceRuntimeCredentialRecovery } from './handleConnectedServiceRuntimeAuthFailure';
import { readConnectedServiceRuntimeFailureFromDiagnostic } from './sanitizeConnectedServiceRuntimeFailureClassification';

const serviceId = 'happier.agent.claude/claude-subscription';
const selection = { kind: 'profile', serviceId, profileId: 'claude-member' } as const;
const cwd = '/tmp/claude-diagnostics';
const revoked = 'Please run /login · API Error: 401 OAuth access token has been revoked.';
const revokedAssistant = { type: 'assistant', isApiErrorMessage: true, message: { role: 'assistant', content: [
    { type: 'text', text: revoked },
] } };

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
