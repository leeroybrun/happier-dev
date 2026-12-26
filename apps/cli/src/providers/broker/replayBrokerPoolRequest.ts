import type { ManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';

const exhaustedAccountByResponse = new WeakMap<ManagedServiceResponse, string>();

/** Carry the request-auth result between broker owners, outside the provider response. */
export function markBrokerAccountExhausted(response: ManagedServiceResponse, accountId: string): void {
    exhaustedAccountByResponse.set(response, accountId);
}

export function readBrokerExhaustedAccount(response: ManagedServiceResponse): string | undefined {
    return exhaustedAccountByResponse.get(response);
}

export type BrokerPoolRequestAttempt<T> = Readonly<{
    result: T;
    refusal?: Readonly<{ memberKey: string; discard?(): Promise<void> }>;
}>;

/** Retry a buffered refusal before the first byte is returned to the caller. */
export async function replayBrokerPoolRequest<T>(
    initial: BrokerPoolRequestAttempt<T>,
    next: (refused: ReadonlySet<string>) => Promise<BrokerPoolRequestAttempt<T> | null>,
    signal?: AbortSignal,
): Promise<T> {
    const refused = new Set<string>();
    let attempt = initial;
    while (attempt.refusal && !signal?.aborted) {
        const { memberKey, discard } = attempt.refusal;
        refused.add(memberKey);
        const replacement = await next(refused).catch(async error => {
            await discard?.().catch(() => undefined);
            throw error;
        });
        if (!replacement) break;
        await discard?.().catch(() => undefined);
        attempt = replacement;
    }
    return attempt.result;
}
