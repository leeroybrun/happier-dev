import React from 'react';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { CREW_ARTIFACT_KIND_V1, deriveArtifactStoredKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { buildCrewArtifactHeaderV1 } from '@happier-dev/protocol/sessions/crews/crewArtifactV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { act, renderScreen, standardCleanup } from '@/dev/testkit';
import { installRealActionExecutorModuleLoader, serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { createLockedArtifactHttpHandler } from '@/dev/testkit/harness/lockedArtifactBoundary';

import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { t } from '@/text';

import { CrewDetailScreen } from './CrewDetailScreen';

vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
afterEach(standardCleanup);

it('discards an in-progress Crew edit when the same detail id opens on another Home', async () => {
    onTestFinished(await installRealActionExecutorModuleLoader());
    const crewId = 'delivery';
    const oldCrew = { name: 'Previous Crew', members: [] };
    const newCrew = { name: 'Current Crew', members: [] };
    const artifactStore = (accountId: string, crew: typeof oldCrew) => {
        const boundary = createArtifactStoreBoundary({ ownerAccountId: () => accountId, encryptionMode: 'plain' });
        boundary.replaceStoredRow({
            id: crewId, ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
            dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, header: encodePlainArtifactStoredContent(buildCrewArtifactHeaderV1(crew)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(crew) }),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        });
        return boundary;
    };
    const previous = artifactStore('previous-account', oldCrew);
    const current = artifactStore('current-account', newCrew);
    const served = await serveActionHomes({
        homes: [
            { key: 'current', serverUrl: 'https://crew-editor-current.test', accountId: 'current-account', currentAccount: true },
            { key: 'previous', serverUrl: 'https://crew-editor-previous.test', accountId: 'previous-account', currentAccount: true },
        ],
        route: request => (request.home === 'previous' ? previous : current).handle(request.path, {
            method: request.method, ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
        }) ?? undefined,
    });
    onTestFinished(served.dispose);
    const screen = await renderScreen(<CrewDetailScreen serverId={served.homes.previous!.id} crewId={crewId} />);
    const name = () => screen.findByTestId('crew.name');
    await vi.waitFor(() => expect(name()?.props.value).toBe(oldCrew.name));
    await act(async () => name()?.props.onChangeText('Unsaved previous draft'));
    expect(name()?.props.value).toBe('Unsaved previous draft');
    const pendingBlur = name()?.props.onBlur;
    expect(typeof pendingBlur).toBe('function');

    await screen.update(<CrewDetailScreen serverId={served.homes.current!.id} crewId={crewId} />);
    await vi.waitFor(() => expect(name()?.props.value).toBe(newCrew.name));
    await act(async () => { await pendingBlur(); });
    expect(name()?.props.value).toBe(newCrew.name);
    const crewWrites = () => served.requests.filter(request => request.method === 'POST' && request.path === `/v1/artifacts/${crewId}`);
    expect(crewWrites()).toEqual([]);

    await act(async () => {
        name()?.props.onChangeText('Saved on the current Home');
    });
    await act(async () => name()?.props.onBlur());
    await vi.waitFor(() => expect(crewWrites().map(request => [request.home, request.accountId])).toEqual([['current', 'current-account']]));
    await vi.waitFor(() => expect(current.readPlainBody(crewId)).toBe(JSON.stringify({ ...newCrew, name: 'Saved on the current Home' })));
    expect(previous.readPlainBody(crewId)).toBe(JSON.stringify(oldCrew));
});


it('rereads an open Crew after its own or a coarse wake, and skips a different Crew', async () => {
    onTestFinished(await installRealActionExecutorModuleLoader());
    const accountId = 'owner';
    const crewId = 'delivery';
    const otherCrewId = 'release';
    const boundary = createArtifactStoreBoundary({ ownerAccountId: () => accountId, encryptionMode: 'plain' });
    const kind = deriveArtifactStoredKindV1({ kind: CREW_ARTIFACT_KIND_V1 });
    const putCrew = (id: string, name: string, revision: number) => {
        const crew = { name, members: [] };
        boundary.replaceStoredRow({
            id, ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
            dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, kindHint: kind,
            header: encodePlainArtifactStoredContent(buildCrewArtifactHeaderV1(crew)),
            body: encodePlainArtifactStoredContent({ body: JSON.stringify(crew) }),
            headerVersion: revision, bodyVersion: revision, seq: revision, createdAt: 1, updatedAt: revision,
        });
    };
    putCrew(crewId, 'Delivery', 1);
    putCrew(otherCrewId, 'Release', 1);
    const served = await serveActionHomes({
        homes: [{ key: 'current', serverUrl: 'https://crew-detail-wake.test', accountId, currentAccount: true }],
        route: request => boundary.handle(request.path, {
            method: request.method, ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
        }) ?? undefined,
    });
    onTestFinished(served.dispose);
    const { id: serverId } = served.homes.current!;
    const screen = await renderScreen(<CrewDetailScreen serverId={serverId} crewId={crewId} />);
    const name = () => screen.findByTestId('crew.name')?.props.value;
    const detailReads = () => served.requests.filter(request =>
        request.method === 'GET' && request.path === `/v1/artifacts/${crewId}`).length;
    const wake = async (changedId: string) => {
        await act(async () => {
            publishHomeAccountChange(serverId, [changedId], {
                changeKinds: ['artifact'], artifactKinds: [kind], feedPageConsumed: true,
            });
        });
    };

    await vi.waitFor(() => expect(name()).toBe('Delivery'));
    expect(detailReads()).toBe(1);

    putCrew(otherCrewId, 'Release elsewhere', 2);
    await wake(otherCrewId);
    expect(detailReads()).toBe(1);

    putCrew(crewId, 'Delivery elsewhere', 2);
    await wake(crewId);
    await vi.waitFor(() => expect(name()).toBe('Delivery elsewhere'));
    expect(detailReads()).toBe(2);

    putCrew(crewId, 'Delivery recovered', 3);
    await act(async () => { publishHomeAccountChange(serverId, undefined, { source: 'snapshot' }); });
    await vi.waitFor(() => expect(name()).toBe('Delivery recovered'));
    expect(detailReads()).toBe(3);
});

it('says why an Account with Home-managed storage cannot open a Team Crew, and opens it when the Home serves it', async () => {
    onTestFinished(await installRealActionExecutorModuleLoader());
    const accountId = 'new-member';
    const crewId = 'delivery';
    const kind = deriveArtifactStoredKindV1({ kind: CREW_ARTIFACT_KIND_V1 });
    const crew = { name: 'Delivery', members: [] };
    const boundary = createArtifactStoreBoundary({ ownerAccountId: () => accountId, encryptionMode: 'plain' });
    boundary.replaceStoredRow({
        id: crewId, ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
        dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, kindHint: kind,
        header: encodePlainArtifactStoredContent(buildCrewArtifactHeaderV1(crew)),
        body: encodePlainArtifactStoredContent({ body: JSON.stringify(crew) }),
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
    });
    let locked: ReturnType<typeof createLockedArtifactHttpHandler> | null = createLockedArtifactHttpHandler({ id: crewId, kindHint: CREW_ARTIFACT_KIND_V1 });
    const served = await serveActionHomes({
        homes: [{ key: 'current', serverUrl: 'https://crew-waiting-for-key.test', accountId, currentAccount: true }],
        route: request => {
            const init = { method: request.method, ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}) };
            return locked?.handle(request.path, init) ?? boundary.handle(request.path, init) ?? undefined;
        },
    });
    onTestFinished(served.dispose);
    const { id: serverId } = served.homes.current!;
    const screen = await renderScreen(<CrewDetailScreen serverId={serverId} crewId={crewId} />);

    await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainTitle')));
    expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.plainBody'));

    locked = null;
    await act(async () => { publishHomeAccountChange(serverId, [crewId], { changeKinds: ['artifact'] }); });
    await vi.waitFor(() => expect(screen.findByTestId('crew.name')?.props.value).toBe('Delivery'));
    expect(screen.getTextContent()).not.toContain(t('artifacts.browser.locked.plainTitle'));
});
