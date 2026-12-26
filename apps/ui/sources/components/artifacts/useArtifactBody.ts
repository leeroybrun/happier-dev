import * as React from 'react';
import { readSignInTeamId } from '@/components/teams/entry/teamAuthenticationFailure';
import { resolveFileViewerKind } from '@/scm/utils/filePresentation';
import { isArtifactHtmlHeaderV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import { isAddressedArtifactReadAllowedV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';

import { readArtifactOwnerKey } from '@/sync/domains/artifacts/artifactOwnerAccess';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { isArtifactWakeAwaitingClassifiedFeed, subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { storage, useActiveServerAccountScopeLifetime } from '@/sync/domains/state/storage';
import { sync, retainArtifactBodies } from '@/sync/sync';
import type { ArtifactViewRead } from '@/sync/engine/artifacts/syncArtifacts';

export type ArtifactBodyState = 'ready' | 'loading' | 'missing' | 'failed';

/** The Home holds it but never opens this kind by address; its own page is the only way in. */
export function isArtifactKindRefused(body: Readonly<{ state: ArtifactBodyState; failure?: unknown }>): boolean {
    return body.state === 'failed' && typeof body.failure === 'object' && body.failure !== null
        && 'code' in body.failure && body.failure.code === 'artifact_kind_internal';
}

/** The Team that owns it only accepts another sign-in from this person; the failure names that Team. */
export function readArtifactSignInTeamId(body: Readonly<{ state: ArtifactBodyState; failure?: unknown }>): string | null {
    const failure = body.state === 'failed' && typeof body.failure === 'object' && body.failure !== null ? body.failure : {};
    return 'code' in failure && failure.code === 'team_authentication_required' && 'details' in failure ? readSignInTeamId(failure.details) : null;
}

/** The refused kind's header, when its Home opened the row for this person: it names the kind's own page there. */
export function readArtifactKindRefusalHeader(body: Readonly<{ state: ArtifactBodyState; failure?: unknown }>): DecryptedArtifact['header'] {
    if (!isArtifactKindRefused(body)) return null;
    return (body.failure as Readonly<{ kindHeader?: DecryptedArtifact['header'] }>).kindHeader ?? null;
}

/** A preview's opened row and content come from one finite authenticated operation, not the global store. */
export function useArtifactBody(artifactId: string, artifact: DecryptedArtifact | null, options?: Readonly<{
    readMissing?: boolean; readPolicy?: 'addressed'; lifetime?: ServerAccountScopeLifetime;
}>): Readonly<{
    state: ArtifactBodyState; result: ArtifactViewRead | null; failure?: unknown; retry: () => void;
}> {
    const activeLifetime = useActiveServerAccountScopeLifetime();
    const addressedLifetime = options?.lifetime;
    const lifetime = addressedLifetime ?? activeLifetime;
    const retentionId = !addressedLifetime && artifactId && (artifact !== null || options?.readMissing !== false) ? artifactId : null;
    React.useEffect(() => {
        if (retentionId && lifetime) return retainArtifactBodies([retentionId], lifetime);
    }, [retentionId, lifetime]);
    // Opening an exact reference must not depend on Account inventory hydration.
    // Inactive consumers (for example an unmounted widget scope) explicitly opt out.
    // Inventory uses current keys. An exact open can recover an older shared body.
    const needsBody = artifact === null ? options?.readMissing !== false
        : artifact.isDecrypted ? artifact.body === undefined : artifact.availability.reason === 'decryption_failed';
    // A content-only socket row has no HTTP owner/grant authority. Complete bytes
    // still need that exact authenticated projection before a consumer admits them.
    const needsAuthority = artifact !== null && artifact.isDecrypted !== false
        && (readArtifactOwnerKey(artifact) === undefined || artifact.access === undefined);
    const requiresPreview = artifact !== null && artifact.isDecrypted !== false
        && (isArtifactHtmlHeaderV1(artifact.rawHeader ?? artifact.header)
            || (artifact.body !== null && typeof artifact.body === 'object'
                && resolveFileViewerKind({ path: artifact.title ?? '', mimeType: artifact.body.mime }).previewable));
    const readPolicy = options?.readPolicy;
    const cachedReadRefused = readPolicy === 'addressed' && artifact !== null && artifact.isDecrypted
        && !needsBody && !needsAuthority && !isAddressedArtifactReadAllowedV1({
            header: artifact.rawHeader ?? artifact.header ?? {}, body: artifact.body, access: artifact.access,
        });
    const requiresRead = !cachedReadRefused && (needsBody || needsAuthority || requiresPreview);
    const [read, setRead] = React.useState<Readonly<{ state: ArtifactBodyState; result: ArtifactViewRead | null; failure?: unknown }>>({
        state: requiresRead ? 'loading' : 'ready', result: null,
    });
    const [attempt, setAttempt] = React.useState(0);
    React.useEffect(() => {
        if (!addressedLifetime) return;
        return subscribeHomeAccountChange(event => {
            if (isArtifactWakeAwaitingClassifiedFeed(event)) return;
            if (event.changeKinds && !event.changeKinds.includes('artifact')) return;
            if (event.entityIds && !event.entityIds.includes(artifactId)) return;
            setAttempt(value => value + 1);
        }, { serverIds: [addressedLifetime.scope.serverId] });
    }, [addressedLifetime, artifactId]);
    // The first inventory head fills in an unknown opening revision; it is not
    // a second open. A deletion or a genuinely superseding revision is.
    const sourceRef = React.useRef({ artifactId, artifact });
    const previous = sourceRef.current;
    if (previous.artifactId !== artifactId || (previous.artifact !== null && (artifact === null
        || previous.artifact.headerVersion !== artifact.headerVersion
        || previous.artifact.bodyVersion !== artifact.bodyVersion
        || previous.artifact.isDecrypted !== artifact.isDecrypted))) {
        sourceRef.current = { artifactId, artifact };
    } else {
        previous.artifact = artifact;
    }
    const source = sourceRef.current;
    const completed = React.useRef<Readonly<{ source: typeof source; attempt: number; lifetime: typeof lifetime }> | null>(null);
    React.useEffect(() => {
        if (completed.current?.source === source && completed.current.attempt === attempt && completed.current.lifetime === lifetime) return;
        completed.current = null;
        if (!requiresRead) { setRead({ state: 'ready', result: null }); return; }
        const controller = new AbortController();
        const retirement = addressedLifetime?.onRetire(() => controller.abort());
        setRead({ state: 'loading', result: null });
        const readView = async () => {
            if (readPolicy !== 'addressed') return sync.fetchArtifactForView(artifactId, { signal: controller.signal });
            if (!lifetime) throw new Error('Artifact Account scope is unavailable');
            const { readArtifactViewThroughAction } = await import('@/sync/ops/actions/defaultActionExecutor');
            controller.signal.throwIfAborted();
            return readArtifactViewThroughAction(artifactId, lifetime.scope, controller.signal);
        };
        void readView().then((full) => {
            if (controller.signal.aborted) return;
            if (full) {
                // Acknowledge this operation before publishing its own row, so
                // synchronous store consumers cannot turn that result into a read.
                completed.current = { source, attempt, lifetime };
                if (!addressedLifetime) {
                    source.artifact = full.artifact;
                    storage.getState().updateArtifact(full.artifact);
                }
            }
            setRead({ state: full ? 'ready' : 'missing', result: full });
        }, failure => { if (!controller.signal.aborted) setRead({ state: 'failed', result: null, failure }); });
        return () => { controller.abort(); retirement?.dispose(); };
    }, [addressedLifetime, artifactId, source, requiresRead, readPolicy, attempt, lifetime]);
    const current = completed.current?.source === source && completed.current.attempt === attempt && completed.current.lifetime === lifetime;
    const retry = React.useCallback(() => setAttempt((value) => value + 1), []);
    if (cachedReadRefused) return { state: 'failed', result: null, failure: { code: 'artifact_kind_internal' }, retry };
    return { state: requiresRead && !current && read.state === 'ready' ? 'loading' : read.state,
        result: current ? read.result : null, failure: read.failure, retry };
}
