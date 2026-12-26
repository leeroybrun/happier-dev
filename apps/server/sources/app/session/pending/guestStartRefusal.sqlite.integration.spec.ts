import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol/machines/machineStoredContent';
import { SessionPendingRequesterBootstrapResponseV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { createSessionMachineAccessKeyInTx } from '@/app/accessKeys/sessionMachineAccessKeyMutations';
import { machineUpdateHandler } from '@/app/api/socket/machineUpdateHandler';
import { VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY } from '@/app/api/socket/machineSocketInstallationProof';
import { createFakeSocket, getSocketHandler } from '@/app/api/testkit/socketHarness';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { setEligibleMachineAccessGrantInTx } from '@/testkit/machineAccessGrant.testkit';
import { mapPendingActivationFailureDetails } from './pendingActivationAuthorization';
import { enqueuePendingMessage } from './pendingMessageService';

describe('a computer says that it cannot start a guest Session', () => {
    const homeId = 'srv_01234567890123456789012345678901';
    let harness: LightSqliteHarness;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-guest-start-refusal-', initAuth: false,
            env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_SERVER_IDENTITY_ID: homeId } });
    }, 120_000);
    afterAll(async () => { await harness?.close(); });

    const account = () => db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });

    async function computer(ownerId: string, guestId?: string) {
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: ownerId, installationId: randomUUID(),
            metadata: encodePlainMachineStoredContent({ host: 'host', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
            dataEncryptionKey: new Uint8Array(Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] } }, operationProtocolCapabilitiesRevision: 1 } });
        if (guestId) expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: ownerId, machineId: machine.id,
            principal: { kind: 'account', accountId: guestId }, level: 'view' }))).toMatchObject({ kind: 'saved' });
        return { id: machine.id, installationId: machine.installationId! };
    }

    /** A stopped Session that ran on this computer before. */
    async function stoppedSession(personId: string, place: Readonly<{ id: string; installationId: string }>, ran = true) {
        const session = await db.session.create({ data: { accountId: personId, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
        expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: personId, sessionId: session.id,
            machineId: place.id, data: 'private-key-ciphertext' }))).toMatchObject({ ok: true });
        if (ran) await recordComputer(session.id, personId, place, 1n);
        return session.id;
    }

    /** What the Home records of a Session's computer: named at a signed birth, counted up by each runner that connects. */
    const recordComputer = (sessionId: string, personId: string, place: Readonly<{ id: string; installationId: string }>, runners: bigint) =>
        db.session.update({ where: { id: sessionId }, data: { publisherGeneration: runners, runtimeMachineTarget: { homeId, accountId: personId,
            sessionId, machineId: place.id, installationId: place.installationId } } });

    async function send(personId: string, sessionId: string, machineId: string) {
        const requestId = randomUUID();
        expect(await enqueuePendingMessage({ actorUserId: personId, authentication: createPresentUserSessionAccessAuthentication(), sessionId,
            localId: requestId, targetMachineId: machineId, requestedAction: { v: 1, kind: 'send_now' },
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'private-prompt' } } } })).toMatchObject({ ok: true });
        const { pendingActivationRequestedAt } = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
        return { sessionId, requestId, requestedAt: pendingActivationRequestedAt!.getTime() };
    }

    async function ask(ownerId: string, place: Readonly<{ id: string; installationId: string }>, request: object) {
        const socket = createFakeSocket({
            data: { clientType: 'machine-scoped', machineId: place.id, authAuthority: 'present_user',
                [VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY]: place.installationId } });
        // The proven socket is the system boundary; admission and storage remain real.
        machineUpdateHandler(ownerId, socket as unknown as Socket, {
            operationSocketBatchLimits: { ok: true, limits: { maxItems: 200, maxSerializedBytes: 524_288 } } });
        let answer: unknown;
        await getSocketHandler(socket, 'session-pending-requester-bootstrap-v1')({ v: 1, ...request }, (value: unknown) => { answer = value; });
        return answer;
    }
    const waiting = { operation: 'list_waiting_starts' };
    const refuse = (start: object) => ({ operation: 'refuse_start', ...start });
    const refused = { v: 1, ok: false };

    async function state({ sessionId, requestId }: Readonly<{ sessionId: string; requestId: string }>) {
        const session = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
        const message = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId, localId: requestId } } });
        return { start: session.pendingActivationStatus, message: message.status, delivery: message.deliveryState, reason: message.deliveryBlockedReason };
    }
    const stillWaiting = { start: 'waiting', message: 'queued', delivery: null, reason: null };
    it('only accepts the current waiting start for a stopped Session', async () => {
        const [owner, guest] = [await account(), await account()];
        const place = await computer(owner.id, guest.id);
        const sessionId = await stoppedSession(guest.id, place);
        const first = await send(guest.id, sessionId, place.id);
        const list = await ask(owner.id, place, waiting);
        expect(list).toEqual({ v: 1, ok: true, waitingStarts: [{ ...first, accountId: guest.id }] });
        expect(await ask(owner.id, place, refuse({ ...first, requestId: randomUUID() }))).toEqual(refused);
        expect(await ask(owner.id, place, refuse({ ...first, requestedAt: first.requestedAt - 1 }))).toEqual(refused);
        expect(await state(first)).toEqual(stillWaiting);
    });

    it('neither names nor ends a start that is not meant for exactly this computer', async () => {
        const [owner, guest] = [await account(), await account()];
        const [place, other] = [await computer(owner.id, guest.id), await computer(owner.id, guest.id)];
        const start = await send(guest.id, await stoppedSession(guest.id, place), place.id);
        for (const asking of [other, { ...place, installationId: randomUUID() }, { ...other, installationId: place.installationId }]) {
            expect(await ask(owner.id, asking, waiting)).not.toMatchObject({ waitingStarts: [expect.anything()] });
            expect(await ask(owner.id, asking, refuse(start))).toEqual(refused);
        }
        expect(await ask(owner.id, other, refuse({ ...start, machineId: place.id }))).toEqual(refused);
        expect(await state(start)).toEqual(stillWaiting);
    });

    it.each(['restricted', 'full'] as const)('reports missing local start with %s access without affecting another Session', async accessClass => {
        const [owner, guest] = [await account(), await account()];
        const place = await computer(owner.id, guest.id);
        const sessionId = await stoppedSession(guest.id, place);
        const otherSessionId = await stoppedSession(guest.id, place);
        expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId: place.id,
            principal: { kind: 'account', accountId: guest.id }, level: 'view', accessClass }))).toMatchObject({ kind: 'saved' });
        const first = await send(guest.id, sessionId, place.id);
        const second = await send(guest.id, sessionId, place.id);
        const other = await send(guest.id, otherSessionId, place.id);
        const reported = SessionPendingRequesterBootstrapResponseV1Schema.parse(await ask(owner.id, place, waiting));
        const current = 'waitingStarts' in reported && reported.waitingStarts.find(start => start.sessionId === sessionId);
        if (!current) throw new Error('Expected the waiting start for the stopped Session');
        const { requestId, requestedAt } = current;
        expect(await ask(owner.id, place, refuse({ requestId, requestedAt, sessionId: otherSessionId }))).toEqual(refused);
        expect(await state(other)).toEqual(stillWaiting);
        const reportedMissing = await ask(owner.id, place, refuse({ requestId, requestedAt, sessionId }));
        if (accessClass === 'full') {
            expect(await state(first)).toEqual(stillWaiting);
            expect(await state(second)).toEqual(stillWaiting);
            return;
        }
        expect(await state(current)).toEqual({ start: 'failed', message: 'queued', delivery: 'blocked', reason: 'session_input_target_unavailable' });
        expect(reportedMissing).toEqual({ v: 1, ok: true });
        const projection = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
        expect(mapPendingActivationFailureDetails(projection)).toEqual({ reason: 'identity-unavailable' });
        const retained = await db.sessionPendingMessage.findUniqueOrThrow({ where: { sessionId_localId: { sessionId, localId: requestId } } });
        expect(retained.content).toEqual({ t: 'plain', v: { role: 'user', content: { type: 'text', text: 'private-prompt' } } });
        await db.session.update({ where: { id: sessionId }, data: { active: true, publisherGeneration: { increment: 1 } } });
        const retry = await send(guest.id, sessionId, place.id);
        expect(await ask(owner.id, place, refuse(current))).toEqual(refused);
        expect(await state(retry)).toMatchObject({ message: 'queued', delivery: null, reason: null });
    });

    it('leaves a first start that is still on its way, and a moved Session that has not started here yet, alone', async () => {
        const [owner, guest] = [await account(), await account()];
        const [place, former] = [await computer(owner.id, guest.id), await computer(owner.id, guest.id)];
        const born = await send(guest.id, await stoppedSession(guest.id, place, false), place.id);
        await recordComputer(born.sessionId, guest.id, place, 0n);
        const moved = await send(guest.id, await stoppedSession(guest.id, place, false), place.id);
        await recordComputer(moved.sessionId, guest.id, former, 1n);
        expect(await ask(owner.id, place, waiting)).toEqual({ v: 1, ok: true, waitingStarts: [] });
        for (const start of [born, moved]) {
            expect(await ask(owner.id, place, refuse(start))).toEqual(refused);
            expect(await state(start)).toEqual(stillWaiting);
        }
    });

    it("leaves the owner's own Session, a running one and one that never ran here alone", async () => {
        const [owner, guest] = [await account(), await account()];
        const place = await computer(owner.id, guest.id);
        const own = await send(owner.id, await stoppedSession(owner.id, place), place.id);
        const unborn = await send(guest.id, await stoppedSession(guest.id, place, false), place.id);
        const running = await send(guest.id, await stoppedSession(guest.id, place), place.id);
        await db.session.update({ where: { id: running.sessionId }, data: { active: true } });
        expect(await ask(owner.id, place, waiting)).toEqual({ v: 1, ok: true, waitingStarts: [] });
        for (const start of [own, unborn, running]) {
            expect(await ask(owner.id, place, refuse(start))).toEqual(refused);
            expect(await state(start)).toEqual(stillWaiting);
        }
    });
});
