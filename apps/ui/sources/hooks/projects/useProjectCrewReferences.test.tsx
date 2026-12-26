import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import 'fake-indexeddb/auto';

import { buildCrewArtifactHeaderV1 } from '@happier-dev/protocol/sessions';

import { createSecretSettingsTestHarness } from '@/components/settings/secrets/secretSettingsTestHarness';
import { renderHook } from '@/dev/testkit';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { createArtifactReadBatchHttpResponse, createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { t } from '@/text';
import { pushRuntimeFetchOverlay } from '@/utils/system/runtimeFetch';

import { useLockedPresetReference, useProjectCrewReferences } from './useProjectCrewReferences';

afterEach(standardCleanup);
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
installDisconnectedServerSocketBoundary();

describe('useProjectCrewReferences', () => {
    it('keeps one read and one answer while its caller passes an equal new scope object on each render', async () => {
        const account = await createSecretSettingsTestHarness();
        onTestFinished(() => account.dispose());
        const crew = { name: 'Web crew', members: [] };
        account.artifacts.replaceStoredRow(createPlainArtifactHttpFixture({ id: 'crew-web', title: crew.name,
            sourceServerId: account.scope.serverId, ownerAccountId: account.scope.accountId, access: 'owner', isDecrypted: true,
            rawHeader: buildCrewArtifactHeaderV1(crew), body: JSON.stringify(crew), headerVersion: 1, bodyVersion: 1, seq: 1,
            createdAt: 0, updatedAt: 0 }, account.scope.accountId));
        let renders = 0;
        const ids = ['crew-web'];
        const hook = await renderHook((scope: ServerAccountScope) => {
            renders += 1;
            return useProjectCrewReferences(scope, ids);
        }, { initialProps: { ...account.scope } });
        await vi.waitFor(() => expect(hook.getCurrent().get('crew-web')).toMatchObject({ kind: 'ready', title: 'Web crew' }));
        const settled = hook.getCurrent();
        renders = 0;
        for (let pass = 0; pass < 3; pass += 1) await hook.rerender({ ...account.scope });
        await new Promise(resolve => setTimeout(resolve, 50));
        // Before: each equal scope object made a new loader, a new header read and a second render with a new Map.
        expect([renders, hook.getCurrent() === settled]).toEqual([3, true]);
    });

    it('says a Crew whose key is on its way is waiting for access, not unavailable', async () => {
        const account = await createSecretSettingsTestHarness({ mode: 'e2ee' });
        onTestFinished(() => account.dispose());
        const stored = createPlainArtifactHttpFixture({ id: 'crew-locked', title: 'Hidden crew',
            sourceServerId: account.scope.serverId, ownerAccountId: 'manager', access: 'view', isDecrypted: true,
            rawHeader: { kind: 'crew.v1' }, body: '{}', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 0, updatedAt: 0 }, 'manager');
        const { header: _header, body: _body, dataEncryptionKey: _key, provenance: _provenance, ...facts } = stored;
        const restoreFetch = pushRuntimeFetchOverlay(next => async (input, init) => {
            if (new URL(String(input)).pathname !== '/v1/artifacts/read') return await next(input, init);
            return createArtifactReadBatchHttpResponse(JSON.parse(String(init?.body)), artifactId => ({ artifactId, ok: true, recipientCensus: null,
                artifact: { ...facts, encryptionMode: 'e2ee', availability: { kind: 'locked', reason: 'encryption_material_unavailable' } } }));
        });
        onTestFinished(restoreFetch);
        const ids = ['crew-locked'];
        const hook = await renderHook(() => useProjectCrewReferences(account.scope, ids));
        await vi.waitFor(() => expect(hook.getCurrent().get('crew-locked')).toMatchObject({ kind: 'locked',
            title: t('artifacts.browser.locked.title'), hint: t('artifacts.browser.locked.hint') }));
        expect(JSON.stringify([...hook.getCurrent().values()])).not.toContain('Hidden crew');
    });

    it('says a Preset missing by its own name may be the locked one, whose name nobody can read yet', async () => {
        const account = await createSecretSettingsTestHarness({ mode: 'e2ee' });
        onTestFinished(() => account.dispose());
        const locked = { id: 'artifact-of-the-preset', kind: 'other', kindHint: 'launch-profile.v1', ownerAccountId: 'manager', access: 'view',
            encryptionMode: 'e2ee', publicAudience: 'none', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 0, updatedAt: 0,
            availability: { kind: 'locked', reason: 'encryption_material_unavailable' } };
        let shared = true;
        const restoreFetch = pushRuntimeFetchOverlay(next => async (input, init) => {
            const { pathname } = new URL(String(input));
            if (pathname === '/v1/artifacts') return Response.json({ items: shared ? [locked] : [], hasUnclassified: false,
                coverage: { status: 'complete', unclassifiedCount: 0 } });
            if (pathname !== '/v1/artifacts/read') return await next(input, init);
            return createArtifactReadBatchHttpResponse(JSON.parse(String(init?.body)), artifactId => ({ artifactId, ok: true, recipientCensus: null, artifact: locked }));
        });
        onTestFinished(restoreFetch);
        const hook = await renderHook(() => useLockedPresetReference(account.scope, true));
        await vi.waitFor(() => expect(hook.getCurrent()).toMatchObject({ title: t('artifacts.browser.locked.title'), hint: t('artifacts.browser.locked.hint') }));
        // No locked Preset at all: the missing one isn't shared, and nothing says to wait for it.
        shared = false;
        const other = await renderHook(() => useProjectCrewReferences(account.scope, ['launch-profile.v1']));
        await vi.waitFor(() => expect(other.getCurrent().get('launch-profile.v1')).toMatchObject({ kind: 'unavailable' }));
    });
});
