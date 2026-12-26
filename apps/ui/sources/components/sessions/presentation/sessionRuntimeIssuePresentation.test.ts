import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ProviderBrokerAdmissionFailureCodeV1Schema } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { ExecutionRunError } from '@happier-dev/protocol/execution/runs/responseSchemas';
import {
    AGENT_STARTUP_FAILURE_PREVIEWS,
    REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS,
    SESSION_PREPARATION_FAILURE_PREVIEWS,
    type SessionRuntimeIssueV1,
} from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

import { resolveSessionStartFailureNotice } from '@/components/sessions/startFailure/sessionStartFailureNotice';
import { resolveSessionSpawnNewResultFailureMessage } from '@/sync/ops/actions/sessionSpawnNewAction';
import { SUPPORTED_LANGUAGE_CODES, preloadTranslations, setPreferredLanguageFromSettings, t } from '@/text';

import { describeSessionLastTurnFailure, isSessionNativeConversationUnreachable, presentExecutionRunFailure, presentExecutionRunFailureSummary, presentExecutionRunResultFailure, presentSessionActivationFailure, presentSessionRuntimeIssue, presentSessionStartupFailureCause } from './sessionRuntimeIssuePresentation';
import { SESSION_MODEL_TRANSITION_FAILURE_STATUSES, formatSessionModelTransitionFailureCode } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { getPendingMessageVisualState, pendingMessageStatesBlockedReason, resolveSessionDeliveryFailure } from '@/components/sessions/pending/pendingMessageVisualState';
import { resolvePendingActivationBanner } from '@/components/sessions/pending/resolvePendingActivationBanner';
import { shouldShowAbortButtonForSessionState } from '@/utils/sessions/sessionUtils';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { describeKnownWorkflowRunFailure } from '@/components/workflows/presentation/workflowProblemPresentation';
import { resourceStateLabel } from '@/components/settings/teams/credentials/readinessPresentation';
import { projectMachineActionRpcFailure } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';

const KNOWN_CODE = 'native_agent_privileged_effect_authority_unavailable';

it.each([
    { exitCode: 23, signal: null, observed: '23' },
    { exitCode: null, signal: 15, observed: '15' },
])('shows the observed process outcome in a reloaded Plan result ($observed)', ({ observed, ...outcome }) => {
    const error = {
        code: 'project_setup_step_failed',
        finiteCommandFailure: { kind: 'finiteCommand', phase: 'setup', step: 0, ...outcome },
    } as const;
    expect(presentExecutionRunResultFailure({ status: 'failed', error })).toContain(observed);
});

it.each(['claude_billing_error', 'pi_provider_session_error'])('says that the provider wants credit for an HTTP 402 of %s', async (code) => {
    await useLanguage('en');
    const presented = presentSessionRuntimeIssue({ v: 1, scope: 'primary_session', status: 'failed', code, source: 'agent_session_error', occurredAt: 1,
        sanitizedPreview: 'Provider session failed', failureCause: { phase: 'turn', failureReason: 'unclassified_provider_error', httpStatus: 402 } });
    expect(presented.summary).toBe(t('session.runtimeFailure.providerCreditRequired'));
});

it.each([
    ['too many requests', { failureReason: 'rate_limit', httpStatus: 429 }, 'session.providerEndpointFailure.rateLimited'],
    ['a flagged message', { failureReason: 'unclassified_provider_error', providerErrorCode: 'CyberPolicy' }, 'session.runtimeFailure.contentFlagged'],
    ['a request the plan or region does not allow', { failureReason: 'unclassified_provider_error', httpStatus: 403 }, 'session.runtimeFailure.providerRefused'],
    ['an ended plan', { failureReason: 'plan', httpStatus: 403 }, 'session.runtimeFailure.providerPlanEnded'],
] as const)('says in every language that the provider refused %s', async (_, cause, key) => {
    const refused = issue({ code: 'test_agent_turn_failed', source: 'agent_session_error', sanitizedPreview: 'Provider session failed',
        failureCause: { phase: 'turn', ...cause } });
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        expect(presentSessionRuntimeIssue(refused)).toMatchObject({ summary: t(key), unexplained: false });
        // The same status from elsewhere says nothing about the provider's plan.
        expect(presentSessionRuntimeIssue({ ...refused, source: 'unknown' }).summary).not.toBe(t(key));
    }
});

it('localizes a definite input refusal in the Session transcript and detached Run send', async () => {
    const runtimeIssue = issue({ code: 'test_agent_refused_request', source: 'agent_session_error', inputRejected: true,
        sanitizedPreview: 'This message was not accepted. Change it, then send again.' });
    const runFailure = projectMachineActionRpcFailure({
        ok: false, errorCode: runtimeIssue.code, error: 'The attached file is not supported.',
        failureCause: { phase: 'execution.run.send', errorClass: 'Error', errorCode: null, httpStatus: 400,
            nativeErrorReason: 'provider_rejected_before_acceptance' },
    });
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        const copy = t('session.runtimeFailure.inputRejected');
        expect(presentSessionRuntimeIssue(runtimeIssue).transcriptSummary).toBe(copy);
        expect(resolveActionExecutionErrorMessage(runFailure, 'Unknown failure')).toBe(copy);
    }
});

it('localizes a message stopped before the Agent read it in the Session transcript and detached Run send', async () => {
    const runtimeIssue = issue({ code: 'input_stopped_before_read', source: 'agent_session_error', sanitizedPreview: 'Not sent: the turn was stopped' });
    const runFailure = projectMachineActionRpcFailure({ ok: false, errorCode: runtimeIssue.code, error: 'Not sent: the turn was stopped' });
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        const copy = t('session.runtimeFailure.inputStopped');
        expect(copy).not.toBe(t('session.runtimeFailure.inputRejected'));
        expect(presentSessionRuntimeIssue(runtimeIssue).transcriptSummary).toBe(copy);
        expect(resolveActionExecutionErrorMessage(runFailure, 'Unknown failure')).toBe(copy);
    }
});

it('gives a Droid Session and Run the same sign-in recovery when opening the conversation was refused', async () => {
    await useLanguage('en');
    const failureCause = { phase: 'authentication', failureReason: 'authentication_required', providerErrorCode: -32000 } as const;
    const runtimeIssueV1 = issue({ code: 'provider_endpoint_auth_required', agentId: 'droid', source: 'auth_error',
        sanitizedPreview: 'Sign in to Factory Droid or choose a Factory Droid account.',
        failureCause: { ...failureCause, providerErrorMessage: 'Authentication required:' } });
    const spawn = { type: 'error', code: 'spawn_failed', retryable: false, launchError: {
        kind: 'launch_error', code: 'provider_endpoint_auth_required',
        message: 'Agent native Session construction failed: -32000', failureCause,
    } } as const;
    const run = { code: 'execution_run_failed', runtimeIssueV1 };
    const recovery = t('session.agentAuthRequired.message', { agent: 'Factory Droid' });
    expect([
        resolveSessionSpawnNewResultFailureMessage(spawn, undefined, 'details', undefined, 'droid'),
        presentExecutionRunFailure(run)?.message,
        presentExecutionRunFailureSummary(run).summary,
    ]).toEqual([recovery, recovery, recovery]);
});

it('shows a background Run its known start refusal, and the closed line only without one', async () => {
    await useLanguage('en');
    const reason = 'Your plan does not include this model.';
    const refused = issue({ code: 'provider_request_rejected', source: 'agent_session_error', inputRejected: true,
        sanitizedPreview: 'This message was not accepted. Change it, then send again.' });
    const { inputRejected: _refused, ...known } = refused;
    const started = { ...known, sanitizedPreview: 'Provider session failed', failureCause: { phase: 'thread_open' as const,
        code: 'agent_startup_rpc_rejected' as const, failureReason: 'unclassified_provider_error' as const, providerErrorCode: -32000,
        providerErrorMessage: `${reason} Bearer fake-vendor-secret-token` } };
    const run = { code: 'provider_request_rejected', runtimeIssueV1: started };
    for (const shown of [presentExecutionRunFailure(run)?.message, presentExecutionRunFailureSummary(run).summary]) {
        expect(shown).toContain(reason);
        expect(shown).not.toContain('fake-vendor-secret-token');
    }
    expect(presentExecutionRunFailureSummary({ code: refused.code, runtimeIssueV1: refused }).summary)
        .toBe(t('session.runtimeFailure.inputRejected'));
    const explained = { ...refused, failureCause: { phase: 'turn_start' as const, code: 'provider_request_rejected' as const,
        failureReason: 'unclassified_provider_error' as const, providerErrorMessage: reason } };
    expect(presentExecutionRunFailureSummary({ code: refused.code, runtimeIssueV1: explained }).summary)
        .toBe(`${t('session.runtimeFailure.inputRejected')} ${reason}`);
});

it('shows the Agent’s own reason for a failed Run turn instead of a line that only says it failed', async () => {
    await useLanguage('en');
    const reason = 'test/model does not support tools';
    const failed = issue({ code: 'acp_turn_failed', source: 'agent_session_error', sanitizedPreview: 'Provider session failed' });
    const failureCause = { phase: 'turn' as const, failureReason: 'unclassified_provider_error' as const, providerErrorMessage: reason };
    const run = { code: 'acp_turn_failed', runtimeIssueV1: { ...failed, failureCause } };
    for (const runtimeIssueV1 of [run.runtimeIssueV1, { ...failed, failureCause: { ...failureCause, httpStatus: 403 } }]) {
        expect(presentExecutionRunFailure({ ...run, runtimeIssueV1 })?.message).toBe(reason);
        expect(presentExecutionRunFailureSummary({ ...run, runtimeIssueV1 }).summary).toBe(reason);
    }
    const { providerErrorMessage: _reason, ...unexplained } = failureCause;
    expect(presentExecutionRunFailureSummary({ ...run, runtimeIssueV1: { ...failed, failureCause: unexplained } }).summary)
        .toBe(t('errors.agentStoppedWithError'));
});

it('says that the organization blocks the Agent of a refused start', () => {
    expect(presentSessionStartupFailureCause('organization_policy_plugin_blocked')).toBe(t('organizationPolicy.pluginBlocked'));
});

it('explains the settled Run’s typed Team credential policy refusal', async () => {
    await useLanguage('en');
    const error: ExecutionRunError = {
        code: 'session_team_credential_binding_rejected',
        details: { reason: 'team_context_required' },
    };

    expect(presentExecutionRunFailureSummary(error).summary).toMatch(/Team work only.*choose another model/i);
    expect(presentExecutionRunFailureSummary({ ...error, runtimeIssueV1: {
        v: 1, scope: 'primary_session', status: 'failed', occurredAt: 1, source: 'dependency_failure', code: 'unknown',
    } }).summary).toBe(presentExecutionRunFailureSummary(error).summary);
    expect(presentExecutionRunFailureSummary({ code: 'resource_forbidden', details: error.details }).summary)
        .toBe(presentExecutionRunFailureSummary({ code: 'resource_forbidden' }).summary);
});

it.each([
    ['agent_isolation_unavailable', /isolation/i],
    ['ACP_CATALOG_UNAVAILABLE', /couldn’t load.*agent catalog/i],
] as const)('explains reviewer startup refusal %s in the Run and reviewer presenters', async (code, explanation) => {
    await useLanguage('en');
    expect(presentSessionStartupFailureCause(code)).toMatch(explanation);
    expect(presentExecutionRunFailureSummary({ code }).summary).toMatch(explanation);
});

it('uses the localized Team limit when a shared pool refuses a Session start', async () => {
    await useLanguage('en');
    const code = 'team_credential_usage_limit';
    expect(presentSessionStartupFailureCause(code)).toBe(t('teams.credentials.limits.reached'));
    expect(presentSessionStartupFailureCause('spawn_failed', undefined, {
        code, phase: 'authentication', failureReason: 'unknown',
    })).toBe(t('teams.credentials.limits.reached'));
});

it('names the Agent somebody set up themselves that the Run’s computer doesn’t have', async () => {
    const error = { code: 'own_agent_unavailable_on_machine' };
    const summaries = new Set<string>();
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        const { summary } = presentExecutionRunFailureSummary(error, 'My Agent');
        expect(summary).toContain('My Agent');
        expect(presentExecutionRunFailure(error, 'My Agent')?.message).toBe(summary);
        // The Run's card in the conversation knows only the id the Agent was saved under.
        expect(presentExecutionRunResultFailure({ status: 'failed', backendId: 'my-agent', error })).toContain('my-agent');
        summaries.add(summary);
        // A Workflow step keeps the code and the raw message only.
        const step = describeKnownWorkflowRunFailure(error.code)?.message;
        expect(step).toBeTruthy();
        expect(step).not.toContain(error.code);
    }
    expect(summaries.size).toBe(SUPPORTED_LANGUAGE_CODES.length);
});

it('names the refused tool of a Run that ended there, and says so without the name where only the code is known', async () => {
    const error = { code: 'execution_run_tool_refused', refusedTool: { name: 'Write', readOnly: true } };
    const summaries = new Set<string>();
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        const { summary } = presentExecutionRunFailureSummary(error);
        expect(summary).toContain('Write');
        expect(presentExecutionRunFailure({ ...error, refusedTool: { name: 'Write', readOnly: false } })?.message).not.toBe(summary);
        summaries.add(summary);
        // A Workflow step keeps the code and the raw message only.
        const step = describeKnownWorkflowRunFailure(error.code)?.message;
        expect(step).toBeTruthy();
        expect(step).not.toContain(error.code);
    }
    expect(summaries.size).toBe(SUPPORTED_LANGUAGE_CODES.length);
    await useLanguage('en');
    expect(presentExecutionRunFailureSummary(error).summary).toMatch(/read-only.*Write.*refused/i);
});

it.each([
    ['execution_run_target_unavailable', /Machine/], ['execution_run_protocol_unsupported', /Machine/], ['invalid_output', /answer/],
    ['execution_run_contribution_snapshot_unavailable', /stop the session.*send a message/],
    ['execution_run_host_lost', /service stopped or was updated.*output may be partial.*resume/i],
    ['provider_inactivity_timeout', /agent stopped responding.*try again/i],
    ['execution_run_budget_exceeded', /used.*budget.*start a new run/i],
    ['execution_run_output_limit_exceeded', /output limit.*shorter answer/i],
    ['execution_run_provider_state_missing', /saved conversation.*start a new run/i],
] as const)(
    'says why a Run failed (%s) in words, keeping the code out of the line', async (code, words) => {
    for (const language of SUPPORTED_LANGUAGE_CODES) {
        await useLanguage(language);
        const { summary } = presentExecutionRunFailureSummary({ code });
        expect(summary).not.toContain(code);
        expect(summary).not.toBe(t('runs.runDetails.failedWithoutCause'));
    }
    await useLanguage('en');
    expect(presentExecutionRunFailureSummary({ code }).summary).toMatch(words);
});

const ENGLISH_PREVIEW = SESSION_PREPARATION_FAILURE_PREVIEWS[KNOWN_CODE];
const CLOSED_CODES = [
    'SOURCE_RUNTIME_RELOAD_REQUIRED',
    ...Object.keys(SESSION_PREPARATION_FAILURE_PREVIEWS),
    ...ProviderBrokerAdmissionFailureCodeV1Schema.options,
    ...Object.keys(AGENT_STARTUP_FAILURE_PREVIEWS),
    ...Object.keys(REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS),
];

function issue(overrides: Partial<SessionRuntimeIssueV1>): SessionRuntimeIssueV1 {
    return {
        v: 1,
        scope: 'primary_session',
        status: 'failed',
        code: KNOWN_CODE,
        source: 'dependency_failure',
        occurredAt: 1_700_000_000_000,
        sanitizedPreview: ENGLISH_PREVIEW,
        ...overrides,
    };
}

async function useLanguage(language: string): Promise<void> {
    await preloadTranslations(language as never);
    setPreferredLanguageFromSettings(language);
}

describe('describeSessionLastTurnFailure', () => {
    it('names the cause in words when it is known, and never the raw output', () => {
        const issue = { v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 1 } as const;
        expect(describeSessionLastTurnFailure({ ...issue, code: 'provider_endpoint_auth_required', source: 'auth_error', agentId: 'claude' }))
            .toBe('Last turn failed: Claude isn’t signed in');
        expect(describeSessionLastTurnFailure({ ...issue, code: 'agent_session_error', sanitizedPreview: 'Error: ENOENT /tmp/x' }))
            .toBe('Last turn failed');
        expect(describeSessionLastTurnFailure(null)).toBe('Last turn failed');
    });
});

describe('model recovery', () => {
    it.each([
        { code: 'provider_model_not_found' },
        { code: 'codex_app_server_turn_failed', usageLimit: { v: 1 as const, quotaScope: 'model' as const, limitCategory: 'plan_invalid' as const, recoverability: 'manual' as const, resetAtMs: null, retryAfterMs: null } },
        { code: 'team_credential', source: 'team_credential' as const, teamCredential: { v: 1 as const, resourceId: 'removed', reasonCode: 'access_removed' as const } },
    ])('offers the model picker for $code', shape => {
        expect(presentSessionRuntimeIssue({ v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 1000, ...shape }).recoveryAction).toBe('choose_model');
    });
    it.each([
        { code: 'provider_model_not_found' },
        { code: 'opencode_provider_session_error', failureCause: { phase: 'turn' as const, failureReason: 'unknown' as const, providerErrorCode: 'model_not_found' } },
        { code: 'codex_app_server_turn_failed', usageLimit: { v: 1 as const, quotaScope: 'model' as const, limitCategory: 'plan_invalid' as const, recoverability: 'manual' as const, resetAtMs: null, retryAfterMs: null } },
    ])('gives $code a cause-only model sentence in every locale', async shape => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const presented = presentSessionRuntimeIssue(issue(shape));
            expect(presented.summary).toBe(t('session.startFailure.modelUnavailable'));
            expect(presented.unexplained).toBe(false);
        }
        await useLanguage('en');
    });
    it('says in every locale that the Provider lacks the model when a refused start proves it', async () => {
        const code = 'provider_compatibility_unverified';
        const failureCause = { phase: 'client_start', failureReason: 'unknown', actionCause: {
            phase: 'providers.model_list', errorCode: 'provider_model_not_found', errorClass: 'Error', httpStatus: null } } as const;
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            expect(presentSessionStartupFailureCause(code, undefined, failureCause))
                .toBe(`${t('settingsProviders.errors.modelNotFoundTitle')}\n${t('settingsProviders.errors.modelNotFoundDescription')}`);
            expect(t('settingsProviders.errors.modelNotFoundTitle')).not.toBe(t('settingsProviders.errors.notFoundTitle'));
            expect(presentSessionStartupFailureCause(code)).toContain(t('settingsProvidersCollection.machineOutdatedTitle'));
        }
        await useLanguage('en');
    });
    it('retains a distinct cause code but omits one already shown as Error', () => {
        const same = presentSessionRuntimeIssue(issue({ failureCause: { code: KNOWN_CODE, phase: 'turn', failureReason: 'unknown' } }));
        expect(same.technicalLines.filter(line => line.value === KNOWN_CODE)).toHaveLength(1);
        const distinct = presentSessionRuntimeIssue(issue({ failureCause: { code: 'native_cause', phase: 'turn', failureReason: 'unknown' } }));
        expect(distinct.technicalLines).toContainEqual(expect.objectContaining({ value: 'native_cause' }));
    });
    it('presents a numeric provider error code as technical text', () => {
        const presented = presentSessionRuntimeIssue(issue({ failureCause: { phase: 'turn', failureReason: 'rate_limit', providerErrorCode: 429 } }));
        expect(presented.technicalLines).toContainEqual(expect.objectContaining({ key: 'provider-code', value: '429' }));
        expect(presented.technicalLines).not.toContainEqual(expect.objectContaining({ label: t('approvals.failureTechnicalLabels.httpStatus') }));
    });
    it('shows the carried HTTP status separately from the Provider code in model transition details', () => {
        const presented = presentSessionRuntimeIssue(issue({
            code: formatSessionModelTransitionFailureCode('apply_failed'),
            source: 'agent_session_error',
            failureCause: { phase: 'authentication', failureReason: 'authentication_required', providerErrorCode: 'invalid_api_key', httpStatus: 401 },
        }));
        expect(presented.technicalLines).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: t('approvals.failureTechnicalLabels.providerCode'), value: 'invalid_api_key' }),
            expect.objectContaining({ label: t('approvals.failureTechnicalLabels.httpStatus'), value: '401' }),
        ]));
        expect(presented.details?.split('\n')).toContain('401');
    });
    it('offers the same model recovery for startup reconciliation', () => {
        expect(presentSessionRuntimeIssue(issue({ code: 'agent_startup_model_reconciliation_failed',
            failureCause: { phase: 'client_start', failureReason: 'model_selection_required' } })).recoveryAction).toBe('choose_model');
    });
    it('does not turn an account plan refusal into a model repair', () => {
        expect(presentSessionRuntimeIssue({ v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', code: 'codex_app_server_turn_failed', occurredAt: 1000, usageLimit: { v: 1, quotaScope: 'account', limitCategory: 'plan_invalid', recoverability: 'manual', resetAtMs: null, retryAfterMs: null } }).recoveryAction).toBeNull();
    });
});

describe('closed startup-failure recovery copy', () => {
    it('retains the captured OpenCode turn cause and redacts its diagnostic text in both details projections', () => {
        // QUEUE-REPLAY-14-1203/row19-signed-history-28d.jsonl: accepted input, provider 404.
        const presented = presentSessionRuntimeIssue(issue({ code: 'opencode_provider_session_error',
            source: 'agent_session_error', sanitizedPreview: 'Authorization: Bearer private-provider-token',
            failureCause: { phase: 'turn', failureReason: 'unknown', providerErrorCode: 'model_not_found' } }));
        expect(presented.details).toContain('opencode_provider_session_error');
        expect(presented.details).toContain('model_not_found');
        expect(presented.details).toContain('turn');
        expect(presented.technicalLines).toContainEqual(expect.objectContaining({ key: 'phase', value: 'turn' }));
        expect(presented.details).not.toContain('private-provider-token');
        expect(JSON.stringify(presented.technicalLines)).not.toContain('private-provider-token');
    });
    it('explains withdrawn Team model access on a retained runtime issue', async () => {
        await useLanguage('en');
        const code = 'session_team_credential_binding_rejected';
        const presented = presentSessionRuntimeIssue(issue({
            code,
            sanitizedPreview: undefined,
            source: 'team_credential',
            failureCause: { code, phase: 'turn_start', failureReason: 'permission_denied', providerErrorCode: 'access_removed' },
        }));
        expect(presented.summary).toBe(t('session.startFailure.teamCredentialBinding.access_removed'));
    });
    it('explains an archived Team credential from the signed history reasonCode without a binding projection', () => {
        // TURN-CAUSE-LIVE-1204/pi-archive-source-ready-28d-cont3.log:39.
        const archived = issue({ code: 'team_credential', source: 'team_credential',
            teamCredential: { v: 1, resourceId: 'archived-resource', reasonCode: 'access_removed' },
            failureCause: { phase: 'turn', failureReason: 'unknown', providerErrorCode: 'access_removed' } });
        expect(presentSessionRuntimeIssue(archived).summary).toBe(t('session.startFailure.teamCredentialBinding.access_removed'));
    });

    it('shows the requester the conflicting effort sets on a refused Team Session start', () => {
        const code = 'reasoning_effort_not_allowed';
        const failureCause = { phase: 'authentication' as const, failureReason: 'unknown' as const, code,
            actionCause: { phase: 'providers.team_credential.binding', errorClass: 'Error' as const,
                errorCode: code, httpStatus: 403,
                reasoningEffort: { allowedValues: ['minimal'], runnableValues: ['low', 'medium', 'high'] } },
        };
        const message = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false,
            launchError: { kind: 'launch_error', code, message: '', failureCause },
        });
        expect(message).toContain('this Agent can run Low, Medium, High');
        expect(message).toContain('allows only Minimal effort');
    });

    it.each(Object.keys(AGENT_STARTUP_FAILURE_PREVIEWS).filter(code =>
        code.startsWith('plugin_exec_') || code.startsWith('native_adapter_') || code === 'cloud_target_not_found',
    ))('localizes %s without exposing its diagnostic code', async code => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const message = presentSessionStartupFailureCause(code);
            expect(message, `${language}:${code}`).toBeTruthy();
            expect(message).not.toContain('session.startFailure.cause.');
            expect(message).not.toContain(code);
        }
    });
    it.each(Object.keys(REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS))('explains %s through Resume and retained Session status', async code => {
        await useLanguage('en');
        const message = presentSessionStartupFailureCause(code);
        expect(message).toBeTruthy();
        expect(message).not.toContain(code);
        expect(resolveSessionSpawnNewResultFailureMessage({ type: 'error', code: 'spawn_failed', retryable: true,
            launchError: { kind: 'launch_error', code, message: 'PRIVATE_CUSTODY_BODY' } })).toContain(message);
        expect(presentSessionRuntimeIssue(issue({ code, sanitizedPreview: undefined })).message).toBe(message);
    });
    it('says a refused model change as "Couldn\'t switch models" with its cause and next step, never as a start failure', async () => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const messages = SESSION_MODEL_TRANSITION_FAILURE_STATUSES.map((status) => {
                const code = formatSessionModelTransitionFailureCode(status);
                // The Session started and replied before the switch was refused (QA-MATRIX CONT4 CP1).
                const refused = issue({ code, sanitizedPreview: 'Native refusal: native_code; service=peer' });
                const presented = presentSessionRuntimeIssue(refused);
                expect(presented.summary, `${language}:${status}`).toBe(t('session.modelTransitionFailure.title'));
                expect(presented.message, `${language}:${status}`).toContain(t(`session.modelTransitionFailure.cause.${status}`));
                expect(presented.message).not.toContain(status);
                expect(presented.details).toContain('Native refusal');
                expect(presentSessionStartupFailureCause(code)).toBeNull();
                expect(resolveSessionStartFailureNotice({ issue: refused, sessionActive: false })).toBeNull();
                return presented.message;
            });
            expect(new Set(messages).size, language).toBe(messages.length);
        }
        expect(presentSessionRuntimeIssue(issue({ code: 'session_model_transition_owner_unproven' })).summary)
            .not.toBe(t('session.modelTransitionFailure.title'));
    });
    it.each([
        ['agent_own_model_unavailable', 'apply_failed'],
        ['agent_conversation_stays_with_provider', 'unsupported'],
    ] as const)('says %s in its own words, for a refused switch, a Run and a start', async (causeCode, status) => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const cause = t(`session.startFailure.cause.${causeCode}`);
            const refused = issue({ code: formatSessionModelTransitionFailureCode(status), source: 'agent_session_error',
                failureCause: { phase: 'turn_start', failureReason: 'unknown', code: causeCode } });
            expect(presentSessionRuntimeIssue(refused).message, language).toContain(cause);
            expect(presentSessionRuntimeIssue(refused).message, language).not.toContain(t(`session.modelTransitionFailure.cause.${status}`));
            expect(presentSessionRuntimeIssue(refused, { sessionRestart: 'unavailable' }).message, language).toBe(cause);
            expect(presentSessionStartupFailureCause(causeCode), language).toBe(cause);
        }
    });
    it('keeps the reason of a refused switch beside the way on when the Team model cannot come back', async () => {
        const code = formatSessionModelTransitionFailureCode('team_account_not_restored');
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const wayOn = t('session.modelTransitionFailure.cause.team_account_not_restored');
            const reasons = [
                [{ phase: 'turn_start', failureReason: 'unknown', code: 'provider_endpoint_unauthorized' }, t('session.providerEndpointFailure.unauthorized')],
                [{ phase: 'turn_start', failureReason: 'unknown', httpStatus: 402 }, t('session.runtimeFailure.providerCreditRequired')],
            ] as const;
            for (const [failureCause, reason] of reasons) {
                const refused = issue({ code, source: 'agent_session_error', sanitizedPreview: undefined, failureCause });
                const presented = presentSessionRuntimeIssue(refused);
                expect(presented.message, language).toContain(reason);
                expect(presented.message, language).toContain(wayOn);
                // The row draws the whole message, never the reason alone.
                expect(presented.transcriptSummary, language).toBeNull();
            }
        }
    });
    it('says what happened, with no Session advice, where no Session can be restarted', async () => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            for (const status of SESSION_MODEL_TRANSITION_FAILURE_STATUSES) {
                // The failed reviewer of Review 9aed5b68: refused before its first turn (v1-a-leaf-failure.jsonl).
                const refused = issue({ code: formatSessionModelTransitionFailureCode(status), sanitizedPreview: 'Provider session failed',
                    failureCause: { phase: 'turn_start', failureReason: 'unknown' } });
                const presented = presentSessionRuntimeIssue(refused, { sessionRestart: 'unavailable' });
                expect(presented.summary, `${language}:${status}`).toBeTruthy();
                expect(presented.message, `${language}:${status}`).toBe(presented.summary);
                expect(presented.summary).not.toBe(t('session.modelTransitionFailure.title'));
                // "A newer model choice replaced this one." carries no advice, so it stays the same sentence everywhere.
                if (status !== 'superseded') expect(presented.message, `${language}:${status}`)
                    .not.toContain(t(`session.modelTransitionFailure.cause.${status}`));
                // One finished sentence, like the superseded status it sits beside.
                expect(presented.message, `${language}:${status}`).toMatch(/[.。]$/);
                expect(presented.details).toContain(refused.code);
                // A Run has no Session of its own to restart either.
                expect(presentExecutionRunFailure({ code: 'session_input_failed', runtimeIssueV1: refused })?.message).toBe(presented.message);
            }
        }
        await useLanguage('en');
        for (const status of SESSION_MODEL_TRANSITION_FAILURE_STATUSES) {
            const message = presentSessionRuntimeIssue(issue({ code: formatSessionModelTransitionFailureCode(status) }),
                { sessionRestart: 'unavailable' }).message ?? '';
            expect(message, status).not.toMatch(/restart|session/i);
            // Running it again with a model the Agent can't take fails the same way, so only those ask for another model.
            expect(/choose another model/i.test(message), status).toBe(status === 'unsupported' || status === 'restart_required');
        }
    });
    it('explains a server transaction timeout without startup phase facts in every locale', async () => {
        const code = 'database_transaction_timeout';
        for (const unrelatedCode of ['provider_response_invalid', 'runtime_refusal']) {
            expect(presentSessionStartupFailureCause(unrelatedCode)).toBeNull();
        }
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const message = t('session.startFailure.cause.database_transaction_timeout');
            expect(message, language).not.toContain('session.startFailure.');
            const failure = issue({ code, sanitizedPreview: undefined });
            expect(presentSessionRuntimeIssue(failure).message, language).toBe(message);
            expect(resolveSessionStartFailureNotice({ issue: failure, sessionActive: false })?.message, language).toBe(message);
            const outcome = resolveSessionSpawnNewResultFailureMessage({ type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code, message: 'PRIVATE_LAUNCH_BODY' } });
            expect(outcome, language).toContain(message);
            expect(outcome, language).not.toContain('PRIVATE_LAUNCH_BODY');
        }
    });
    it('asks for a model through both durable status and the launch Action, preserving ordinary reconciliation failures', async () => {
        await useLanguage('en');
        const code = 'agent_startup_model_reconciliation_failed';
        const failure = issue({ code, source: 'agent_session_error',
            failureCause: { code, phase: 'client_start', failureReason: 'model_selection_required', retryable: false } });
        // The cause says why it stopped; "Choose a model" stays the action's label, never repeated as the message.
        expect(t('session.startFailure.modelSelectionRequired')).not.toBe(t('newSession.selectModelTitle'));
        expect(presentSessionRuntimeIssue(failure).message).toBe(t('session.startFailure.modelSelectionRequired'));
        expect(resolveSessionStartFailureNotice({ issue: failure, sessionActive: false }))
            .toMatchObject({ message: t('session.startFailure.modelSelectionRequired'), retryable: false });
        const launch = { type: 'error' as const, code: 'spawn_failed' as const, retryable: false,
            launchError: { kind: 'launch_error' as const, code, message: 'Session launch failed', failureCause: failure.failureCause } };
        expect(resolveSessionSpawnNewResultFailureMessage(launch)).toContain(t('session.startFailure.modelSelectionRequired'));
        const invalid = { ...failure, failureCause: { ...failure.failureCause!, failureReason: 'model_selection_invalid' as const } };
        const invalidMessage = t('session.startFailure.cause.agent_startup_model_reconciliation_failed');
        expect(presentSessionRuntimeIssue(invalid)).toMatchObject({ message: invalidMessage, recoveryAction: 'choose_model' });
        expect(resolveSessionStartFailureNotice({ issue: invalid, sessionActive: false }))
            .toMatchObject({ message: invalidMessage, retryable: false });
        expect(resolveSessionSpawnNewResultFailureMessage({
            ...launch, launchError: { ...launch.launchError, failureCause: invalid.failureCause },
        })).toContain(invalidMessage);
        expect(presentSessionRuntimeIssue({ ...failure, failureCause: { phase: 'client_start', failureReason: 'unknown' } }).message)
            .toBe(invalidMessage);
    });
    it('shows the retained safe attachment reason through the existing preparation presentation', async () => {
        await useLanguage('en');
        const failure = issue({ code: 'preparation_pending', sanitizedPreview: 'Prompt context could not be prepared.',
            failureCause: { phase: 'turn_start', failureReason: 'unknown',
                preparationCause: { code: 'triage_account_storage_unavailable', stage: 'dispatch' } } });
        const expected = t('errors.errorWithCode', { message: failure.sanitizedPreview!,
            code: 'triage_account_storage_unavailable' });
        expect(presentSessionRuntimeIssue(failure).message).toBe(expected);
        expect(resolveSessionStartFailureNotice({ issue: failure, sessionActive: false })?.message).toBe(expected);
    });
    it('shows the preparation request identity on the settled Session failure', async () => {
        await useLanguage('en');
        const failure = issue({ code: 'preparation_pending', sanitizedPreview: 'Prompt context could not be prepared.',
            failureCause: { phase: 'turn_start', failureReason: 'unknown', preparationCause: {
                code: 'plugin_action_handler_missing', stage: 'dispatch', requestId: 'preparation-request-132',
            } } });
        expect(presentSessionRuntimeIssue(failure).message).toContain('preparation-request-132');
        expect(resolveSessionStartFailureNotice({ issue: failure, sessionActive: false })?.message).toContain('preparation-request-132');
    });
    it('distinguishes missing machine support from an unsupported Agent API without prescribing account sign-in', async () => {
        await useLanguage('en');
        const missingBridge = issue({ code: 'codex_refresh_free_auth_unsupported', agentId: 'codex',
            failureCause: { phase: 'authentication', failureReason: 'unclassified_provider_error', reason: 'refresh_bridge_unavailable' } });
        const unsupportedApi = issue({ ...missingBridge,
            failureCause: { phase: 'authentication', failureReason: 'unclassified_provider_error', reason: 'experimental_api_unavailable' } });
        const bridgeMessage = presentSessionRuntimeIssue(missingBridge).message;
        const apiMessage = presentSessionRuntimeIssue(unsupportedApi).message;
        expect(bridgeMessage).toMatch(/reconnect.*update.*machine/i);
        expect(apiMessage).toMatch(/update.*agent/i);
        expect(apiMessage).not.toBe(bridgeMessage);
        expect(bridgeMessage).not.toMatch(/sign in/i);
        expect(apiMessage).not.toMatch(/sign in/i);
        expect(resolveSessionStartFailureNotice({ issue: missingBridge, sessionActive: false })?.message).toBe(bridgeMessage);
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const localizedBridge = presentSessionRuntimeIssue(missingBridge).message;
            const localizedApi = presentSessionRuntimeIssue(unsupportedApi).message;
            expect(localizedBridge, language).toBeTruthy();
            expect(localizedApi, language).toBeTruthy();
            expect(localizedBridge, language).not.toContain('session.startFailure.');
            expect(localizedApi, language).not.toContain('session.startFailure.');
            expect(localizedBridge, language).not.toBe(localizedApi);
            if (language !== 'en') {
                expect(localizedBridge, language).not.toBe(bridgeMessage);
                expect(localizedApi, language).not.toBe(apiMessage);
            }
        }
    });
    it('uses the existing broker update-required presentation for Action outcomes and retained issues in every locale', async () => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const code = 'update_required';
            const guidance = resourceStateLabel('update_required');
            const outcome = resolveSessionSpawnNewResultFailureMessage({
                type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code, message: 'private broker diagnostic' },
            });
            expect(outcome).toContain(guidance);
            expect(outcome).toContain(code);
            expect(outcome).not.toContain('private broker diagnostic');
            expect(presentSessionRuntimeIssue(issue({ code })).message).toBe(guidance);
        }
    });
    it('presents the isolation owner refusal with localized setup recovery', async () => {
        await useLanguage('de');
        expect(presentSessionRuntimeIssue(issue({ code: 'agent_isolation_unavailable', sanitizedPreview: undefined })).message)
            .toBe(t('errors.agentIsolationUnavailable'));
    });
    it('keeps source-owner reconnect recovery in the Action outcome as well as the retained issue', async () => {
        await useLanguage('en');
        const code = 'connected_service_credential_reconnect_required';
        const outcome = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false,
            launchError: { kind: 'launch_error', code, message: 'private source diagnostic' },
        });
        expect(outcome).toContain(t('teams.credentials.recovery.ownerHandoff'));
        expect(outcome).toContain(code);
        expect(outcome).not.toContain('private source diagnostic');
        expect(presentSessionRuntimeIssue(issue({ code })).message).toContain(t('teams.credentials.recovery.ownerHandoff'));
    });
    it.each(['provider_catalog_unavailable', 'provider_secret_unavailable', 'provider_rpc_response_invalid', 'provider_model_not_found'])(
        'keeps the canonical %s reason and guidance in the Action outcome', async code => {
            await useLanguage('en');
            const message = resolveSessionSpawnNewResultFailureMessage({
                type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code, message: 'private upstream detail' },
            });
            expect(message).toContain(t(presentProviderError(code).descriptionKey));
            expect(message).toContain(code);
            expect(message).not.toContain('spawn_failed');
            expect(message).not.toContain('private upstream detail');
        },
    );
    it('uses the same choose-model guidance for the Action outcome and retained Team issue', async () => {
        await useLanguage('en');
        const code = 'team_credential_model_selection_required';
        const body = presentSessionRuntimeIssue(issue({ code, sanitizedPreview: undefined })).message;
        expect(body).toBeTruthy();
        // An older Machine still refuses with the second code; both are settled by another model.
        for (const refusal of [code, 'provider_compatibility_unverified']) {
            expect(presentSessionRuntimeIssue(issue({ code: refusal })).recoveryAction).toBe('choose_model');
        }
        const composer = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false,
            launchError: { kind: 'launch_error', code, message: 'private upstream detail' },
        });
        expect(composer).toContain(body!);
        expect(composer).toContain(code);
        expect(composer).not.toContain('private upstream detail');
        expect(composer).not.toContain('spawn_failed');
    });
    beforeAll(async () => {
        await Promise.all(SUPPORTED_LANGUAGE_CODES.map(language => preloadTranslations(language)));
    });
    afterEach(() => setPreferredLanguageFromSettings('en'));

    it('uses the credential owner’s broker recovery guidance in every locale at the composer and retained issue', async () => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const guidance = t('teams.credentials.errors.brokerUnavailable');
            const handoff = t('teams.credentials.recovery.ownerHandoff');
            const composer = resolveSessionSpawnNewResultFailureMessage({
                type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code: 'broker_unavailable', message: 'private broker diagnostic' },
            });
            expect(composer).toContain(guidance);
            expect(composer).toContain(handoff);
            expect(composer).toContain('broker_unavailable');
            expect(composer).not.toContain('spawn_failed');
            expect(composer).not.toContain('private broker diagnostic');
            expect(presentSessionRuntimeIssue(issue({ code: 'broker_unavailable' })).message).toContain(guidance);
        }
    });

    it('directs the person to the Session Machine when Home reports a missing initiator endpoint', async () => {
        const code = 'broker_unavailable';
        const failureCause = { phase: 'authentication' as const, failureReason: 'unknown' as const, actionCause: {
            phase: 'providers.team_credential.broker_admission',
            errorClass: 'Error' as const,
            errorCode: 'initiator_endpoint_missing',
            httpStatus: null,
        } };
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const composer = resolveSessionSpawnNewResultFailureMessage({
                type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code, message: 'private broker diagnostic', failureCause },
            });
            const retained = presentSessionRuntimeIssue(issue({ code, failureCause })).message;
            expect(retained).toBe(t('teams.credentials.errors.brokerInitiatorUnavailable'));
            expect(retained).not.toContain(t('teams.credentials.recovery.ownerHandoff'));
            expect(composer).toContain(retained!);
            expect(composer).not.toContain('private broker diagnostic');
        }
    });

    it.each([
        ['machines_unreachable', 'workspaceSync.error.machinesUnreachable'],
        ['machines_unreachable_no_relay', 'workspaceSync.error.machinesUnreachableNoRelay'],
    ] as const)('says that the two computers cannot connect, not that the broker is away: %s', async (errorCode, key) => {
        await useLanguage('en');
        const failureCause = { phase: 'authentication' as const, failureReason: 'unknown' as const, actionCause: {
            phase: 'providers.team_credential.tunnel_start', errorClass: 'Error' as const, errorCode, httpStatus: null,
            nativeErrorCode: 'transport_timeout',
        } };
        expect(presentSessionRuntimeIssue(issue({ code: 'broker_unavailable', failureCause })).message).toBe(t(key));
    });

    it('presents the signed Team credential incompatibility on Session start and in the retained issue', async () => {
        await useLanguage('en');
        const code = 'broker_unavailable';
        const failureCause = { code, phase: 'authentication' as const, failureReason: 'unknown' as const, actionCause: {
            phase: 'providers.team_credential.readiness', errorClass: 'Error' as const,
            errorCode: code, httpStatus: null, nativeErrorReason: 'incompatible',
        } };
        const composer = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false,
            launchError: { kind: 'launch_error', code, message: 'private broker diagnostic', failureCause },
        });
        const cause = t('settingsProviders.errors.incompatibleTitle');
        expect(composer).toContain(cause);
        expect(presentSessionRuntimeIssue(issue({ code, failureCause })).message).toContain(cause);
        expect(composer).not.toContain(t('teams.credentials.recovery.ownerHandoff'));
    });

    it.each(['daemon_draining', 'daemon_shutting_down'])('presents the %s launch refusal without private upstream prose', async code => {
        await useLanguage('en');
        const message = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: true,
            launchError: { kind: 'launch_error', code, message: 'private upstream diagnostic' },
        });
        expect(message).toContain(code);
        expect(message).not.toContain('private upstream diagnostic');
        const body = presentSessionRuntimeIssue(issue({ code, sanitizedPreview: undefined })).message;
        expect(body).toBeTruthy();
        expect(message).toContain(body!);
    });

    it('presents a stored English cause in the active locale through the Session banner and the composer failure', async () => {
        await useLanguage('fr');
        const stored = issue({});

        const body = presentSessionRuntimeIssue(stored).message;
        expect(body).toBeTruthy();
        expect(body).not.toBe(ENGLISH_PREVIEW);
        expect(resolveSessionStartFailureNotice({ issue: stored, sessionActive: false })?.message).toBe(body);

        const composer = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: true,
            launchError: { kind: 'launch_error', code: KNOWN_CODE, message: 'Runner exited before startup completed' },
        });
        expect(composer).toContain(body!);
        expect(composer).toContain(KNOWN_CODE);
        expect(composer).not.toContain(ENGLISH_PREVIEW);
    });

    it('localizes a known cause even when the stored issue kept no preview', async () => {
        await useLanguage('de');
        const { sanitizedPreview: _stored, ...withoutPreview } = issue({});
        const body = presentSessionRuntimeIssue(withoutPreview as SessionRuntimeIssueV1).message;
        expect(body).toBeTruthy();
        expect(body).not.toBe(ENGLISH_PREVIEW);
    });

    it.each(CLOSED_CODES)('preserves %s at the composer and retained issue in every locale', async code => {
        for (const language of SUPPORTED_LANGUAGE_CODES) {
            await useLanguage(language);
            const body = presentSessionRuntimeIssue(issue({ code, sanitizedPreview: undefined })).message;
            expect(body, `${language}:${code}`).toBeTruthy();
            expect(body).not.toContain('session.startFailure.cause.');
            expect(presentSessionRuntimeIssue(issue({ code })).message).toBe(body);
            if (language !== 'en') {
                expect(body, `${language}:${code}`).not.toBe(
                    (SESSION_PREPARATION_FAILURE_PREVIEWS as Record<string, string>)[code]
                    ?? (AGENT_STARTUP_FAILURE_PREVIEWS as Record<string, string>)[code],
                );
            }
            const message = resolveSessionSpawnNewResultFailureMessage({
                type: 'error', code: 'spawn_failed', retryable: true,
                launchError: { kind: 'launch_error', code, message: 'private native response' },
            });
            if (code === 'SOURCE_RUNTIME_RELOAD_REQUIRED') {
                expect(message).not.toContain(code);
                expect(message).toContain(t('workflows.recovery.reloadSourceRuntime'));
                expect(body).toContain(t('workflows.recovery.reloadSourceRuntime'));
                expect(presentSessionRuntimeIssue(issue({ code })).details).toContain(code);
                expect(resolveSessionStartFailureNotice({ issue: issue({ code }), sessionActive: false })?.message).toContain(
                    t('workflows.recovery.reloadSourceRuntime'),
                );
            } else expect(message).toContain(code);
            expect(message).toContain(body!);
            expect(message).not.toContain('private native response');
            expect(message).not.toContain('spawn_failed');
        }
    });

    it('uses the typed authentication cause for native Provider failures without inferring Agent sign-in', async () => {
        const refused = issue({ code: 'invalid_api_key', source: 'auth_error', agentId: 'pi',
            sanitizedPreview: 'Authentication failed: PRIVATE_PROVIDER_DETAIL',
            failureCause: { phase: 'authentication', failureReason: 'authentication_required', providerErrorCode: 'invalid_api_key' } });
        for (const language of ['en', 'fr']) {
            await useLanguage(language);
            // The same vendor code and prose cannot establish a cause without the producer's typed reason.
            const unknown = presentSessionRuntimeIssue({ ...refused,
                failureCause: { phase: 'authentication', failureReason: 'unknown' } });
            expect(unknown.message).toBe(refused.sanitizedPreview);
            expect(unknown.summary).not.toBe(t('errors.authenticationFailed'));
            const provider = presentProviderError('provider_endpoint_unauthorized');
            expect(presentSessionRuntimeIssue({ ...refused, code: 'provider_endpoint_unauthorized' }).summary)
                .toBe(`${t(provider.titleKey)}\n${t(provider.descriptionKey)}`);
            const presented = presentSessionRuntimeIssue(refused);
            expect(presented).toMatchObject({ summary: t('errors.authenticationFailed'),
                message: t('errors.authenticationFailed') });
            expect(presented.details).toContain('invalid_api_key');
            expect(presented.details).toContain('PRIVATE_PROVIDER_DETAIL');
            expect(presentSessionStartupFailureCause(refused.code, undefined, refused.failureCause))
                .toBe(t('errors.authenticationFailed'));
        }
    });
    it('keeps the stored cause for an unknown code and shows the launch owner’s redacted explanation with its typed code', async () => {
        await useLanguage('fr');
        expect(presentSessionRuntimeIssue(issue({ code: 'agent_session_error', sanitizedPreview: 'Agent session failed' })).message)
            .toBe('Agent session failed');
        expect(presentSessionRuntimeIssue(issue({ code: 'agent_session_error', sanitizedPreview: undefined })).message).toBeNull();
        const unknown = resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: true,
            launchError: { kind: 'launch_error', code: 'daemon_private_cause',
                message: 'Runner could not reach the registry. Bearer fakeBearerValue01' },
        });
        expect(unknown).toContain('Runner could not reach the registry.');
        expect(unknown).toContain('daemon_private_cause');
        expect(unknown).not.toContain('spawn_failed');
        expect(unknown).not.toContain('fakeBearerValue01');
    });
});

describe('a usage-limit failure, said once', () => {
    it('summarizes as the limit itself, keeping provider advice for Details', async () => {
        await useLanguage('en');
        const quota = issue({ code: 'usage_limit', source: 'usage_limit',
            sanitizedPreview: 'Codex usage limit reached. Try another connected account or try again after your limit resets.',
            usageLimit: { v: 1, resetAtMs: null, retryAfterMs: null, quotaScope: 'account', recoverability: 'wait' } });
        const presented = presentSessionRuntimeIssue(quota);
        expect(presented.summary).toBe(t('session.usageLimitRecovery.banner.title'));
        expect(presented.details).toContain('Try another connected account');
    });

    it('says that the free models ran out and where to sign in or add a key', async () => {
        await useLanguage('en');
        // What OpenCode answered on a computer without any key.
        const free = issue({ code: 'usage_limit', source: 'usage_limit', agentId: 'opencode', sanitizedPreview: 'Usage limit reached',
            failureCause: { phase: 'turn', failureReason: 'rate_limit', httpStatus: 429, providerErrorCode: 'FreeUsageLimitError' },
            usageLimit: { v: 1, resetAtMs: null, retryAfterMs: 4_157_000, quotaScope: 'unknown', recoverability: 'wait' } });
        const expected = t('session.runtimeFailure.freeModelsLimit', { agent: 'OpenCode' });
        expect(expected).toContain('OpenCode');
        expect(presentSessionRuntimeIssue(free).summary).toBe(expected);
        const run = { code: 'usage_limit', runtimeIssueV1: free } as const;
        expect(presentExecutionRunFailure(run)?.message).toBe(expected);
        expect(presentExecutionRunFailureSummary(run)?.summary).toBe(expected);
    });

    it('says a reset later today as a time, the way the usage page does, never with its year', async () => {
        await useLanguage('en');
        const resetAtMs = Date.now() + 2 * 60 * 60 * 1000;
        const presented = presentSessionRuntimeIssue(issue({ code: 'usage_limit', source: 'usage_limit',
            usageLimit: { v: 1, resetAtMs, retryAfterMs: null, quotaScope: 'account', recoverability: 'wait' } }));
        expect(presented.reset).not.toBeNull();
        expect(presented.reset).not.toContain(String(new Date(resetAtMs).getFullYear()));
    });
});

describe('a Session whose Agent account refused queued input: one message and one next action', () => {
    const failed = { requestId: 'first-input', requestedAt: 200, status: 'failed' as const, failureCode: 'runtime_start_failed' as const };
    const reconnect = { reason: 'spawn-rejected' as const, spawnErrorCode: 'SPAWN_VALIDATION_FAILED' as const,
        runtimeReason: 'connected_service_credential_reconnect_required' as const };
    const blockedFirstInput = { id: 'row-1', localId: 'first-input', createdAt: 10, updatedAt: 10, text: 'hello', rawRecord: {},
        messageRole: 'user' as const, source: 'server_pending' as const,
        pendingDeliveryStatus: 'blocked' as const, pendingDeliveryBlockedReason: 'runtime_config_blocked' as const };

    it('recognizes both native-loss arrivals without treating failed inspection as permanent loss', () => {
        const detail = { kind: 'connected_service_resume_unreachable' as const,
            continuityErrorCode: 'provider_session_state_unavailable_for_resume' as const,
            failurePhase: 'continuity' as const, agentId: 'claude' as const,
            uxDiagnostic: { code: 'provider_session_state_unavailable_for_resume' as const,
                failurePhase: 'continuity' as const, source: 'spawn_resume' as const, retryable: false,
                suggestedActions: ['start_fresh_under_selected_account' as const] } };
        expect(isSessionNativeConversationUnreachable({ ...detail, reason: 'resume_reachability_check_failed' })).toBe(false);
        expect(isSessionNativeConversationUnreachable({ ...detail, reason: 'claude_session_file_not_found' })).toBe(false);
        expect(isSessionNativeConversationUnreachable({ ...detail, reason: 'codex_continuation_unreachable' })).toBe(true);
        expect(isSessionNativeConversationUnreachable({ kind: 'launch_error', code: 'codex_continuation_unreachable', message: 'Native conversation gone' })).toBe(true);
        expect(isSessionNativeConversationUnreachable({ kind: 'launch_error', code: 'SESSION_WEBHOOK_TIMEOUT', message: 'Startup pending' })).toBe(false);
    });

    it('keeps a non-retryable native continuation refusal distinct from a failed wake or temporary provider outage', async () => {
        await useLanguage('en');
        const session = { activeAt: 300, active: false, pendingActivationAuthorization: null,
            lastRuntimeIssue: issue({ code: 'codex_continuation_unreachable', source: 'agent_session_error',
                failureCause: { phase: 'thread_open', failureReason: 'unclassified_provider_error', retryable: false } }) };
        const blocked = { ...blockedFirstInput, pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance' as const };
        expect(resolveSessionDeliveryFailure([blocked], session, false)).toEqual({
            message: t('workflows.problem.conversationUnavailable'), recovery: 'new_session' });
        const visual = getPendingMessageVisualState(blocked, { session });
        expect(pendingMessageStatesBlockedReason(visual)).toBe(false);
        expect(resolveSessionDeliveryFailure([blocked], { ...session, active: true }, false)).toBeNull();
        expect(resolveSessionDeliveryFailure([blocked], { ...session, lastRuntimeIssue: issue({ code: 'provider_unavailable' }) }, false)).toBeNull();
        expect(resolveSessionDeliveryFailure([{ ...blocked, pendingDeliveryStatus: 'server_queued' }], session, false)).toBeNull();
    });

    it('offers account recovery only for credential or pool refusals', async () => {
        await useLanguage('en');
        expect(presentSessionActivationFailure(reconnect)).toEqual({
            message: t('connectedServices.diagnostics.title.connected_service_credential_reconnect_required'),
            detail: t('connectedServices.diagnostics.body.connected_service_credential_reconnect_required'),
            recovery: 'sign_in_again',
        });
        expect(presentSessionActivationFailure({ ...reconnect, runtimeReason: 'no_eligible_member' })).toMatchObject({
            message: t('connectedServices.diagnostics.title.no_eligible_group_member'), recovery: 'choose_account' });
        expect(presentSessionActivationFailure({ reason: 'takeover-required' })).toEqual({
            message: t('session.pendingMessages.admissionRejected.takeoverRequired'), recovery: null });
        expect(presentSessionActivationFailure(null)).toEqual({
            message: t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked'), recovery: null });
        expect(presentSessionActivationFailure({ reason: 'spawn-rejected', runtimeReason: 'transport_unavailable' }))
            .toMatchObject({ recovery: null });
    });

    it.each([
        ['provider_machine_grant_stale', 'review_connection'], ['provider_account_grant_stale', 'review_connection'],
        ['provider_not_enabled_on_machine', 'review_connection'], ['provider_connection_disabled', 'review_connection'],
        ['provider_model_not_found', 'choose_model'], ['provider_connection_not_found', 'choose_model'],
    ] as const)('says why %s holds a message and leads to the step that answers it', async (runtimeReason, recovery) => {
        await useLanguage('en');
        const presented = presentSessionActivationFailure({ reason: 'spawn-rejected', runtimeReason });
        expect(presented.recovery).toBe(recovery);
        expect(presented.message).not.toBe(t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked'));
        const session = { activeAt: 100, active: false, pendingActivationAuthorization: failed,
            pendingActivationFailureDetails: { ...reconnect, runtimeReason } };
        expect(resolveSessionDeliveryFailure([blockedFirstInput], session, false)).toEqual(presented);
    });

    it('says why a refused model change holds a message, never its raw code', async () => {
        await useLanguage('en');
        const code = formatSessionModelTransitionFailureCode('reconciliation_required');
        const presented = presentSessionActivationFailure(null, issue({ code }));
        expect(presented).toEqual({ message: t('session.modelTransitionFailure.cause.reconciliation_required'), recovery: 'restart' });
        expect(presented.message).not.toContain(code);
        // A restart can't answer these, so none is offered.
        for (const status of ['unsupported', 'owner_unavailable'] as const) {
            expect(presentSessionActivationFailure(null, issue({ code: formatSessionModelTransitionFailureCode(status) })).recovery).toBeNull();
        }
    });

    it('is said once: the Session-level answer carries the typed cause and the blocked row paints no notice', async () => {
        await useLanguage('en');
        const session = { activeAt: 100, pendingActivationAuthorization: failed, pendingActivationFailureDetails: reconnect };
        expect(resolveSessionDeliveryFailure([blockedFirstInput], session, false)).toEqual(presentSessionActivationFailure(reconnect));
        const row = getPendingMessageVisualState(blockedFirstInput, { session });
        expect(row.deliveryBlockedPresentation?.message).toBeUndefined();
        expect(pendingMessageStatesBlockedReason(row)).toBe(false);
        expect(resolvePendingActivationBanner({ authorization: failed, activeAt: 100, active: false, machineReachable: true,
            canWrite: true, pendingMessages: [blockedFirstInput] })).not.toHaveProperty('titleKey');
    });

    it('says that a stopped Session\'s Agent conversation is gone and offers a new Session', async () => {
        await useLanguage('en');
        const session = { activeAt: 100, active: false, pendingActivationAuthorization: failed,
            pendingActivationFailureDetails: { ...reconnect, runtimeReason: 'codex_continuation_unreachable' as const } };
        expect(resolveSessionDeliveryFailure([blockedFirstInput], session, false)).toEqual({
            message: t('workflows.problem.conversationUnavailable'), recovery: 'new_session' });
        expect(pendingMessageStatesBlockedReason(getPendingMessageVisualState(blockedFirstInput, { session }))).toBe(false);
    });

    it('says that a stopped Session\'s saved secret is gone and offers a new Session', async () => {
        await useLanguage('en');
        const session = { activeAt: 100, active: false, pendingActivationAuthorization: failed,
            pendingActivationFailureDetails: { reason: 'spawn-rejected' as const, runtimeReason: 'saved_secret_unavailable' as const } };
        const failure = resolveSessionDeliveryFailure([blockedFirstInput], session, false);
        expect(failure?.message).toMatch(/saved secret.*start a new session/i);
        expect(failure?.recovery).toBe('new_session');
    });

    it.each([
        { details: { reason: 'spawn-rejected', spawnErrorCode: 'agent_signed_out' },
            message: () => t('session.collaboration.readiness.cause.agentSignIn', { agent: t('newSession.wizardSection.agent') }) },
        { details: { reason: 'spawn-rejected', spawnErrorCode: 'agent_cli_missing' },
            message: () => t('session.collaboration.readiness.cause.agentNotInstalled', { agent: t('newSession.wizardSection.agent') }) },
        { details: { ...reconnect, runtimeReason: 'agent_isolation_unavailable' }, message: () => t('errors.agentIsolationUnavailable') },
        { details: { ...reconnect, runtimeReason: 'plugin_disabled' }, message: () => t('session.startFailure.cause.plugin_disabled') },
        { details: { reason: 'spawn-rejected', spawnErrorCode: 'backend_disabled' },
            message: () => t('session.startFailure.cause.backend_disabled') },
        // Without words of its own a cause keeps the general sentence.
        { details: { reason: 'spawn-rejected', spawnErrorCode: 'SPAWN_VALIDATION_FAILED' },
            message: () => t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked') },
    ] as const)('says why the stopped Session did not start ($details)', async ({ details, message }) => {
        await useLanguage('en');
        const session = { activeAt: 100, active: false, pendingActivationAuthorization: failed, pendingActivationFailureDetails: details };
        expect(resolveSessionDeliveryFailure([blockedFirstInput], session, false)).toEqual({ message: message(), recovery: null });
    });

    it('never blames an untyped delivery refusal on the Session\'s earlier failure', async () => {
        await useLanguage('en');
        const session = { activeAt: 100, active: false, pendingActivationAuthorization: null, pendingActivationFailureDetails: null,
            lastRuntimeIssue: issue({ code: 'claude_rate_limit', source: 'agent_session_error',
                sanitizedPreview: "You've hit your weekly limit · resets Nov 9, 4pm (Europe/Amsterdam)" }) };
        const blocked = { id: 'row-2', localId: 'other-input', createdAt: 10, updatedAt: 10, text: 'hi', rawRecord: {},
            messageRole: 'user' as const, source: 'server_pending' as const,
            pendingDeliveryStatus: 'blocked' as const, pendingDeliveryBlockedReason: 'runtime_config_blocked' as const };
        // The refusal is decided by the wake's own spawn result, which can refuse for many causes.
        expect(resolveSessionDeliveryFailure([blocked], session, false)?.message)
            .toBe(t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked'));
    });

    it('offers no Stop while nothing runs and the person must recover blocked input', () => {
        expect(shouldShowAbortButtonForSessionState('action_required', 'blocked_input')).toBe(false);
        expect(shouldShowAbortButtonForSessionState('action_required', 'request')).toBe(true);
        expect(shouldShowAbortButtonForSessionState('thinking')).toBe(true);
    });
});

describe('unexplained runtime failure summary', () => {
    it('says a failure with no known cause plainly and keeps the raw Agent text in Details only', () => {
        const raw = 'Claude Agent SDK process exited before emitting a result (exitCode=1): Error: Invalid MCP configuration: MCP config file not found: /tmp/happier-1000/happier-claude-mcp-config-28V9LT/payload.json';
        const presented = presentSessionRuntimeIssue(issue({ code: 'agent_session_error', source: 'agent_session_error', sanitizedPreview: raw }));
        expect(presented.summary).toBe(t('errors.agentStoppedWithError'));
        expect(presented.summary).not.toContain('/tmp/');
        expect(presented.details).toContain(raw);
    });

    it('says that the Home refused to create the Session only for that refusal', () => {
        const refused = (code: string) => presentSessionRuntimeIssue(issue({ code, source: 'unknown', sanitizedPreview: code,
            failureCause: { phase: 'client_start', failureReason: 'unknown', code, httpStatus: 400 } }));
        const sentence = t('session.startFailure.cause.home_refused_session_request');
        expect(refused('home_refused_session_request')).toMatchObject({ summary: sentence, unexplained: false });
        for (const other of ['invalid-params', 'another-invalid-parameter', 'SPAWN_FAILED', 'database_transaction_timeout']) {
            expect(refused(other).summary).not.toBe(sentence);
        }
    });
});
