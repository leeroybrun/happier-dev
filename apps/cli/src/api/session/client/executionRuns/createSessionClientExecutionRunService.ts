import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { RpcLocalActionContext } from '@/api/rpc/types';
import type { HappyMcpExecutionRunService } from '@/mcp/startHappyServer';
import {
    executeExecutionRunAction,
    getExecutionRun,
    listExecutionRuns,
    sendExecutionRunMessage,
    startExecutionRun,
    stopExecutionRun,
    waitForExecutionRun,
} from '@/session/services/executionRuns';
import { normalizeExecutionRunWaitTimeoutMs } from '@/session/services/executionRunWaitTiming';
import type { SessionStoredContentCryptoContext } from '@/session/transport/encryption/sessionEncryptionContext';
import { ExecutionRunGetResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ExecutionRunWaitConditionSchema } from '@happier-dev/protocol/execution/runs/waitForTerminal';

function readUnknownRecordProperty(value: unknown, key: string): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    return (value as Record<string, unknown>)[key];
}

export function createSessionClientExecutionRunService(
    params: Readonly<{
        token: string;
        serverUrl?: string;
        sessionId: string;
        getStoredContentCryptoContext: () => SessionStoredContentCryptoContext;
        invokeWait?: (request: unknown, signal?: AbortSignal, localActionContext?: RpcLocalActionContext) => Promise<unknown>;
    }>,
): HappyMcpExecutionRunService {
    const serverUrl = params.serverUrl ?? resolveServerHttpBaseUrl();
    const readExecutionRunServiceContext = (): Readonly<{
        token: string;
        sessionId: string;
        authorityCeiling: 'account_automation';
    }> & SessionStoredContentCryptoContext => {
        return {
            token: params.token,
            sessionId: params.sessionId,
            ...params.getStoredContentCryptoContext(),
            // This service runs host/Agent work, including automatic approval reviews.
            authorityCeiling: 'account_automation',
        };
    };

    return {
        start: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => startExecutionRun({
                localActionContext: undefined,
                ...readExecutionRunServiceContext(),
                request,
            })),
        list: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => listExecutionRuns({
                ...readExecutionRunServiceContext(),
                request,
            })),
        get: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => getExecutionRun({
                ...readExecutionRunServiceContext(),
                request,
            })),
        send: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => sendExecutionRunMessage({
                localActionContext: undefined,
                ...readExecutionRunServiceContext(),
                request,
            })),
        stop: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => stopExecutionRun({
                ...readExecutionRunServiceContext(),
                request,
            })),
        action: async (request: unknown) =>
            await runWithServerHttpBaseUrl(serverUrl, async () => executeExecutionRunAction({
                localActionContext: undefined,
                ...readExecutionRunServiceContext(),
                request,
            })),
        wait: async (request: unknown, options?: Parameters<NonNullable<HappyMcpExecutionRunService['wait']>>[1]) => {
            const rawTimeoutSeconds = readUnknownRecordProperty(request, 'timeoutSeconds');
            const condition = readUnknownRecordProperty(request, 'condition');
            const after = readUnknownRecordProperty(request, 'after');

            const invokeWait = params.invokeWait;
            return await runWithServerHttpBaseUrl(serverUrl, async () => waitForExecutionRun({
                ...readExecutionRunServiceContext(),
                invokeWait: invokeWait && (options?.localActionContext
                    ? (input, signal) => invokeWait(input, signal, options.localActionContext)
                    : invokeWait),
                runId: String(readUnknownRecordProperty(request, 'runId') ?? ''),
                timeoutMs: normalizeExecutionRunWaitTimeoutMs(rawTimeoutSeconds),
                ...(condition === undefined ? {} : { condition: ExecutionRunWaitConditionSchema.parse(condition) }),
                ...(after === undefined ? {} : { after: ExecutionRunGetResponseSchema.parse(after) }),
                ...(options?.signal ? { signal: options.signal } : {}),
                ...(options?.onSnapshot ? { onSnapshot: options.onSnapshot } : {}),
            }));
        },
    } as const;
}
