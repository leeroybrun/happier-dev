import * as React from 'react';

import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { listNewSessionDraftProjections, subscribeSessionDraftList, type NewSessionDraftProjection } from '@/sync/ops/sessionDrafts/sessionDraftRepository';

const EMPTY_DRAFTS: readonly NewSessionDraftProjection[] = Object.freeze([]);

export function useNewSessionDraftProjections(scope: ServerAccountScope | null): readonly NewSessionDraftProjection[] {
    const subscribe = React.useCallback((listener: () => void) => (
        scope ? subscribeSessionDraftList(scope, listener) : () => undefined
    ), [scope]);
    const getSnapshot = React.useCallback(() => scope ? listNewSessionDraftProjections(scope) : EMPTY_DRAFTS, [scope]);
    return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
