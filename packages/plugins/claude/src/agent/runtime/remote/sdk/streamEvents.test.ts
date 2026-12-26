import { describe, expect, it } from 'vitest';
import { extractToolResultBlocksFromSdkMessage } from './streamEvents.js';

import {
    hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence,
    hasClaudeAgentSdkRuntimeAuthFailureEvidence,
    readClaudeAgentSdkResultFailure,
    readClaudeAgentSdkResultText,
} from './index.js';

describe('Claude remote SDK stream event helpers', () => {
    it.each([
        [{ type: 'text', text: 'body', citations: [{ source: 'file.txt' }] }],
        [{ type: 'text', text: 'body' }, { type: 'resource', uri: 'file:///report.txt' }],
    ])('retains SDK tool-result block facts before comparing native text', (...content) => {
        const native = { stdout: 'body', backgroundTaskId: 'job-1' };
        expect(extractToolResultBlocksFromSdkMessage({ type: 'user', toolUseResult: native,
            message: { content: [{ type: 'tool_result', tool_use_id: 'call', content }] },
        })).toEqual([{ toolUseId: 'call', output: { content, tool_use_result: native } }]);
    });

    it('keeps plain SDK text blocks as strings and exact native bodies once', () => {
        const message = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'call',
            content: [{ type: 'text', text: 'bo' }, { type: 'text', text: 'dy' }] }] } };
        expect(extractToolResultBlocksFromSdkMessage(message)).toEqual([{ toolUseId: 'call', output: 'body' }]);
        const native = { stdout: 'body', stderr: '', backgroundTaskId: 'job-1' };
        expect(extractToolResultBlocksFromSdkMessage({ ...message, toolUseResult: native }))
            .toEqual([{ toolUseId: 'call', output: native }]);
    });

    it('normalizes result text and redacted failure detail', () => {
        expect(readClaudeAgentSdkResultText({
            type: 'result',
            result: '  complete  ',
        })).toBe('complete');

        const failure = readClaudeAgentSdkResultFailure({
            type: 'result',
            subtype: 'error_during_execution',
            errors: [
                'first failure',
                { message: 'second failure: api_key=sk-ant-secret-value' },
            ],
            result: 'final failure',
        });
        expect(failure).toMatch(/^error_during_execution: /);
        expect(failure).toContain('first failure');
        expect(failure).toContain('second failure');
        expect(failure).toContain('final failure');
        expect(failure).not.toContain('sk-ant-secret-value');
        expect(readClaudeAgentSdkResultFailure({
            type: 'result',
            subtype: 'success',
            errors: ['ignored'],
        })).toBeNull();
    });

    it('never treats sidechain/subagent-scoped auth failures as parent runtime-auth evidence', () => {
        // Incident 2026-06-12 (cmq8y3nlx): a background subagent hit a transient 401 and its
        // transcript message was classified as parent auth evidence, SIGTERMing the healthy
        // parent runner. Subagent-scoped failures are never parent auth evidence.
        const incidentMessage = {
            type: 'assistant',
            isApiErrorMessage: true,
            apiErrorStatus: 401,
            error: 'authentication_failed',
            message: {
                content: [{ type: 'text', text: 'Please run /login · API Error: 401 Invalid authentication credentials' }],
            },
        };

        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            ...incidentMessage,
            isSidechain: true,
        })).toBe(false);
        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            ...incidentMessage,
            parent_tool_use_id: 'toolu_abc123',
        })).toBe(false);
        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            ...incidentMessage,
            parentToolUseId: 'toolu_abc123',
        })).toBe(false);

        // The same evidence scoped to the parent session still routes to auth recovery.
        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence(incidentMessage)).toBe(true);
        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            ...incidentMessage,
            isSidechain: false,
            parent_tool_use_id: null,
        })).toBe(true);

        expect(hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence({
            ...incidentMessage,
            isSidechain: true,
        })).toBe(false);
        expect(hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence({
            ...incidentMessage,
            isSidechain: true,
            message: {
                content: [{ type: 'text', text: 'Please run /login · API Error: 401 OAuth access token has been revoked.' }],
            },
        })).toBe(true);
        expect(hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence({
            type: 'assistant',
            isSidechain: true,
            message: {
                content: [{ type: 'text', text: 'Please run /login · API Error: 401 OAuth access token has been revoked.' }],
            },
        })).toBe(false);
        expect(hasClaudeAgentSdkDefinitiveSubagentRuntimeAuthFailureEvidence({
            type: 'assistant',
            isSidechain: true,
            message: {
                content: [{ type: 'text', text: 'The logs mention: API Error: 401 OAuth access token has been revoked.' }],
            },
        })).toBe(false);
    });

    it('keeps provider-owned Claude SDK 401 retries out of runtime auth evidence', () => {
        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            type: 'system',
            subtype: 'api_error',
            attempt: 1,
            max_retries: 11,
            retry_delay_ms: 1_000,
            error_status: 401,
            error: 'Connection error.',
        })).toBe(false);

        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            type: 'system',
            subtype: 'api_error',
            attempt: 11,
            max_retries: 11,
            retry_delay_ms: 1_000,
            error_status: 401,
            error: 'Connection error.',
        })).toBe(true);

        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            type: 'result',
            subtype: 'error_during_execution',
            error: {
                type: 'authentication_error',
                message: 'invalid oauth token',
            },
        })).toBe(false);

        expect(hasClaudeAgentSdkRuntimeAuthFailureEvidence({
            type: 'result',
            subtype: 'error_during_execution',
            error: {
                type: 'rate_limit_error',
                message: 'slow down',
            },
        })).toBe(false);
    });
});
