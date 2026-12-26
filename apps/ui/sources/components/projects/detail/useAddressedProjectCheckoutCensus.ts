import * as React from 'react';

import { createUiProjectAccountRowsClient } from '@/sync/api/projects/projectAccountRowsClient';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import type { ProjectAccountRowsSnapshot } from '@/sync/store/domains/projectAccountRows';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';

/** Use the addressed Account's existing row owner without switching the active Home. */
export async function withAddressedProjectCheckoutRows<T>(lifetime: ServerAccountScopeLifetime,
    read: (rows: ReturnType<typeof createUiProjectAccountRowsClient>, signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!lifetime.isCurrent()) throw new Error('project_account_scope_retired');
    const abort = new AbortController();
    const retirement = lifetime.onRetire(() => abort.abort());
    const request = mergeAbortSignals([signal, abort.signal]);
    try {
        const account = await captureLazyActionAccountContext(lifetime.scope.serverId, request.signal, undefined, lifetime.scope);
        try {
            return await read(createUiProjectAccountRowsClient(account), request.signal);
        } finally { account.dispose(); }
    } finally { request.dispose(); retirement.dispose(); }
}

function readAddressedProjectCheckoutCensus(lifetime: ServerAccountScopeLifetime, signal: AbortSignal) {
    return withAddressedProjectCheckoutRows(lifetime, (rows, signal) => rows.read(signal), signal)
        .catch(() => null);
}

/** Finite Home censuses held only for the lifetime of the open reader. */
export function useAddressedProjectCheckoutCensuses(lifetimes: readonly ServerAccountScopeLifetime[]) {
    const reads = React.useRef(new Map<ServerAccountScopeLifetime, AbortController>());
    const [results, setResults] = React.useState<ReadonlyMap<ServerAccountScopeLifetime, ProjectAccountRowsSnapshot | null>>(() => new Map());
    React.useEffect(() => {
        const currentReads = reads.current;
        return () => {
            for (const abort of currentReads.values()) abort.abort();
            currentReads.clear();
        };
    }, []);
    React.useEffect(() => {
        for (const lifetime of lifetimes) {
            if (reads.current.has(lifetime) || !lifetime.isCurrent()) continue;
            const abort = new AbortController();
            reads.current.set(lifetime, abort);
            const retirement = lifetime.onRetire(() => {
                abort.abort();
                reads.current.delete(lifetime);
                setResults(previous => {
                    if (!previous.has(lifetime)) return previous;
                    const next = new Map(previous);
                    next.delete(lifetime);
                    return next;
                });
            });
            abort.signal.addEventListener('abort', () => retirement.dispose(), { once: true });
            void readAddressedProjectCheckoutCensus(lifetime, abort.signal).then(snapshot => {
                if (!abort.signal.aborted) setResults(previous => new Map(previous).set(lifetime, snapshot));
            });
        }
    }, [lifetimes]);
    return results;
}

export function useAddressedProjectCheckoutCensus(lifetime: ServerAccountScopeLifetime | null) {
    const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
    const [result, setResult] = React.useState<{
        lifetime: ServerAccountScopeLifetime;
        attempt: number;
        snapshot: ProjectAccountRowsSnapshot | null;
    } | null>(null);
    React.useEffect(() => {
        if (!lifetime) return;
        const abort = new AbortController();
        const settle = (snapshot: ProjectAccountRowsSnapshot | null) => {
            if (!abort.signal.aborted && lifetime.isCurrent()) setResult({ lifetime, attempt, snapshot });
        };
        void readAddressedProjectCheckoutCensus(lifetime, abort.signal).then(settle);
        return () => abort.abort();
    }, [attempt, lifetime]);
    return { result: result?.lifetime === lifetime && result.attempt === attempt ? result : null, retry };
}
